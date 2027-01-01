// Squirrel update in two steps the user starts one by one: the check reads the feed; "download" only copies the newest RELEASES
// line and its .nupkg into a staging folder (Squirrel would unpack a download into the install at once and the launcher would
// start it next time); "install" points Squirrel at that local folder (Update.exe takes a folder as its feed: it only fetches
// over HTTP when the feed is an http(s) URL) and restarts. Nothing changes the installed version before the user's install.
import { app, autoUpdater, ipcMain, net, type IpcMainInvokeEvent } from 'electron';
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { Edition } from './dataDir';
import { parseNotice, type UpdateNotice } from './notice';

export type { UpdateNotice };

/** What a check found: `available` (an installed copy can download `version`), `staged` (that version is already downloaded and
 *  waits for the user's install) and `portable` (a newer `version` exists, fetched by hand) carry the version. */
export type UpdateCheck = { state: 'dev' | 'latest' | 'error' } | { state: 'available' | 'staged' | 'portable'; version: string; notice?: UpdateNotice };

export interface UpdaterOptions {
  /** Folder URL holding the newest installer's `RELEASES` and `.nupkg`. */
  feed: string;
  edition: Edition;
  send: (channel: string, ...args: unknown[]) => void;
  log: (message: string) => void;
  assertSender?: (e: IpcMainInvokeEvent) => void;
}

type Release = { line: string; sha1: string; name: string; version: string; size: number };

const SAFE_NUPKG_NAME = /^[A-Za-z0-9._-]+$/;

/** The newest full package of a RELEASES text: its line, SHA-1, file name, version and size, from the last `-full.nupkg` entry. */
function lastRelease(text: string): Release {
  const lines = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i]!;
    const parts = line.split(/\s+/);
    if (parts.length < 3) continue;
    const [sha1, url, size] = parts;
    if (!/^[0-9a-f]{40}$/i.test(sha1!)) continue;
    let name: string;
    try {
      name = decodeURIComponent(url!.split('/').pop() ?? '');
    } catch {
      continue;
    }
    if (!SAFE_NUPKG_NAME.test(name) || name.includes('..')) throw new Error(`RELEASES: unsafe package name ${name}`);
    const version = /-(\d+(?:\.\d+)*)-full\.nupkg$/i.exec(name)?.[1];
    if (!version) continue;
    const parsedSize = Number(size);
    if (!Number.isSafeInteger(parsedSize) || parsedSize <= 0) throw new Error(`RELEASES: invalid size in ${name}`);
    return { line, sha1: sha1!, name, version, size: parsedSize };
  }
  throw new Error('RELEASES: no valid -full.nupkg entry found');
}

/** A feed's `NOTICE.json`: `message` and optional `detail` replace the default question about its update; `next` is the feed of
 *  the line that follows this one (an incompatible new line gets a feed of its own, so a copy of the old line reaches it only
 *  through a version that shows this notice). null when the feed has none. Unknown fields are ignored. */
async function feedNotice(feed: string): Promise<(UpdateNotice & { next?: string }) | null> {
  const r = await net.fetch(`${feed}/NOTICE.json`);
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`NOTICE.json: HTTP ${r.status}`);
  return parseNotice(await r.text());
}

/** The feed this copy updates from (the `next` of its own feed's notice when there is one), its newest package and the notice. */
async function newest(feed: string): Promise<{ source: string; release: Release; notice?: UpdateNotice }> {
  const notice = await feedNotice(feed);
  const source = notice?.next ?? feed;
  const release = await feedPackage(source);
  return { source, release, notice: notice ? { message: notice.message, detail: notice.detail } : undefined };
}

async function feedPackage(feed: string): Promise<Release> {
  const r = await net.fetch(`${feed}/RELEASES`);
  if (!r.ok) throw new Error(`RELEASES: HTTP ${r.status}`);
  return lastRelease(await r.text());
}

/** True when version `a` is above `b`, part by part. */
function newer(a: string, b: string): boolean {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
}

/** Whether `file` has the size and SHA-1 its RELEASES line names; read as a stream, since a package is over 200 MB. */
async function intact(file: string, release: Release): Promise<boolean> {
  if (statSync(file).size !== release.size) return false;
  const hash = createHash('sha1');
  await pipeline(createReadStream(file), hash);
  return hash.digest('hex').toUpperCase() === release.sha1.toUpperCase();
}

/** Registers update:check / update:download / update:restart (before the app is ready) and wires Squirrel's events (once ready). */
export function registerUpdater({ feed, edition, send, log, assertSender }: UpdaterOptions): {
  check: () => Promise<UpdateCheck>;
  download: () => Promise<string>;
  install: () => Promise<void>;
  wire: () => void;
} {
  const disabled = !feed.trim();
  const updateLog = (message: string) => log(message);
  let downloading: Promise<string> | null = null;
  // The staged download: <userData>/update-staging/ holds the nupkg and, written last, the RELEASES line that names it.
  const staging = () => join(app.getPath('userData'), 'update-staging');
  const clearStaging = (why: string) => {
    if (downloading) return;
    updateLog(`staged update removed: ${why}`);
    rmSync(staging(), { recursive: true, force: true });
  };

  /** The staged version when a complete package of the feed's newest version waits there; any other staging is removed with the reason logged. */
  const staged = async (latest: string): Promise<string | null> => {
    if (downloading || !existsSync(staging())) return null;
    try {
      const release = lastRelease(readFileSync(join(staging(), 'RELEASES'), 'utf8'));
      if (!(await intact(join(staging(), release.name), release))) throw new Error('package size or SHA-1 differs from its RELEASES line');
      if (!newer(release.version, app.getVersion())) throw new Error(`${release.version} is not newer than the running ${app.getVersion()}`);
      if (release.version !== latest) throw new Error(`${release.version} is not the feed's newest, ${latest}`);
      return release.version;
    } catch (e) {
      clearStaging(String(e));
      return null;
    }
  };

  const check = async (): Promise<UpdateCheck> => {
    if (disabled || edition === 'dev') return { state: 'dev' };
    try {
      const { source, release, notice } = await newest(feed);
      const version = release.version;
      if (source !== feed) updateLog(`the feed's notice moves updates to ${source}`);
      if (!newer(version, app.getVersion())) {
        if (!downloading && existsSync(staging())) clearStaging(`the feed's newest, ${version}, is not newer than the running ${app.getVersion()}`);
        return { state: 'latest' };
      }
      if (edition === 'portable') return { state: 'portable', version, notice };
      return { state: (await staged(version)) ? 'staged' : 'available', version, notice };
    } catch (e) {
      updateLog(`check failed: ${String(e)}`);
      return { state: 'error' };
    }
  };
  ipcMain.handle('update:check', (e) => {
    assertSender?.(e);
    return check();
  });

  // The user chose to download: RELEASES and the .nupkg it names go to the staging folder (progress as update:progress), the
  // RELEASES line last, so a folder without it is an unfinished download. Then update:ready names the version. Callers share one
  // running download; the promise gives the version, or rejects after the failure is logged and update:progress -1 is sent.
  const download = (): Promise<string> => {
    if (disabled || edition !== 'installed') return Promise.reject(new Error('this edition cannot download an update'));
    return (downloading ??= (async () => {
      let total = 1;
      try {
        const { source, release } = await newest(feed);
        total = release.size || 1;
        rmSync(staging(), { recursive: true, force: true });
        mkdirSync(staging(), { recursive: true });
        const file = join(staging(), release.name);
        const response = await net.fetch(`${source}/${encodeURIComponent(release.name)}`);
        if (!response.ok || !response.body) throw new Error(`${release.name}: HTTP ${response.status}`);
        let received = 0;
        const body = Readable.fromWeb(response.body as never);
        body.on('data', (chunk: Buffer) => send('update:progress', (received += chunk.length), total));
        await pipeline(body, createWriteStream(file));
        if (!(await intact(file, release))) throw new Error(`${release.name}: size or SHA-1 differs from RELEASES`);
        writeFileSync(join(staging(), 'RELEASES.tmp'), release.line);
        renameSync(join(staging(), 'RELEASES.tmp'), join(staging(), 'RELEASES'));
        send('update:progress', total, total);
        send('update:ready', release.version);
        return release.version;
      } catch (e) {
        updateLog(`download failed: ${String(e)}`);
        rmSync(staging(), { recursive: true, force: true });
        send('update:progress', -1, total);
        throw e;
      } finally {
        downloading = null;
      }
    })());
  };
  ipcMain.handle('update:download', (e) => {
    assertSender?.(e);
    return download().then(
      () => undefined,
      () => undefined,
    );
  });

  // The user chose to install: Squirrel reads the staged folder as its feed, and update-downloaded (wire) restarts into it. The
  // promise rejects with Squirrel's error (or when nothing is staged); on success the program quits and it never settles.
  let installFailed: ((e: Error) => void) | null = null;
  const install = (): Promise<void> => {
    if (disabled || edition !== 'installed') return Promise.reject(new Error('this edition cannot install an update'));
    return new Promise((_resolve, reject) => {
      installFailed = reject;
      autoUpdater.setFeedURL({ url: staging() });
      autoUpdater.checkForUpdates();
    });
  };
  ipcMain.handle('update:restart', (e) => {
    assertSender?.(e);
    return install().catch(() => undefined);
  });

  const wire = () => {
    if (disabled) return;
    autoUpdater.on('update-downloaded', () => autoUpdater.quitAndInstall());
    autoUpdater.on('update-not-available', () => {
      send('update:none');
      installFailed?.(new Error('no update to install'));
    });
    autoUpdater.on('error', (e) => {
      updateLog(`install failed: ${e.message}`);
      send('update:failed', e.message);
      installFailed?.(e);
    });
  };
  return { check, download, install, wire };
}
