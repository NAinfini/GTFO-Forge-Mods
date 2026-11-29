// Squirrel update in two steps the user starts one by one: the check reads the feed; "download" only copies the newest RELEASES
// line and its .nupkg into a staging folder (Squirrel would unpack a download into the install at once and the launcher would
// start it next time); "install" points Squirrel at that local folder (Update.exe takes a folder as its feed: it only fetches
// over HTTP when the feed is an http(s) URL) and restarts. Nothing changes the installed version before the user's install.
import { app, autoUpdater, ipcMain, net } from 'electron';
import { createHash } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { Edition } from './dataDir';

/** What a check found: `available` (an installed copy can download `version`), `staged` (that version is already downloaded and
 *  waits for the user's install) and `portable` (a newer `version` exists, fetched by hand) carry the version. */
export type UpdateCheck = { state: 'dev' | 'latest' | 'error' } | { state: 'available' | 'staged' | 'portable'; version: string };

export interface UpdaterOptions {
  /** Folder URL holding the newest installer's `RELEASES` and `.nupkg`. */
  feed: string;
  edition: Edition;
  send: (channel: string, ...args: unknown[]) => void;
  log: (message: string) => void;
}

type Release = { line: string; sha1: string; name: string; version: string; size: number };

/** The newest package of a RELEASES text: its line, SHA-1, file name, version and size, from the last line. */
function lastRelease(text: string): Release {
  const line = text
    .replace(/^\uFEFF/, '')
    .trim()
    .split(/\r?\n/)
    .pop()!;
  const [sha1, url, size] = line.split(' ');
  const name = decodeURIComponent(url.split('/').pop()!);
  const version = /-(\d+(?:\.\d+)*)-full\.nupkg$/i.exec(name)?.[1];
  if (!version) throw new Error(`RELEASES: no version in ${name}`);
  return { line, sha1, name, version, size: Number(size) || 0 };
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

/** Registers update:check / update:download / update:restart (before the app is ready) and wires Squirrel's events (once ready). */
export function registerUpdater({ feed, edition, send, log }: UpdaterOptions): { check: () => Promise<UpdateCheck>; download: () => Promise<string>; install: () => Promise<void>; wire: () => void } {
  const updateLog = (message: string) => log(message);
  // The staged download: <userData>/update-staging/ holds the nupkg and, written last, the RELEASES line that names it.
  const staging = () => join(app.getPath('userData'), 'update-staging');
  const clearStaging = (why: string) => {
    updateLog(`staged update removed: ${why}`);
    rmSync(staging(), { recursive: true, force: true });
  };

  /** The staged version when a complete package of the feed's newest version waits there; any other staging is removed with the reason logged. */
  const staged = (latest: string): string | null => {
    if (!existsSync(staging())) return null;
    try {
      const release = lastRelease(readFileSync(join(staging(), 'RELEASES'), 'utf8'));
      const nupkg = readFileSync(join(staging(), release.name));
      if (nupkg.length !== release.size || createHash('sha1').update(nupkg).digest('hex').toUpperCase() !== release.sha1.toUpperCase())
        throw new Error('package size or SHA-1 differs from its RELEASES line');
      if (!newer(release.version, app.getVersion())) throw new Error(`${release.version} is not newer than the running ${app.getVersion()}`);
      if (release.version !== latest) throw new Error(`${release.version} is not the feed's newest, ${latest}`);
      return release.version;
    } catch (e) {
      clearStaging(String(e));
      return null;
    }
  };

  const check = async (): Promise<UpdateCheck> => {
    if (edition === 'dev') return { state: 'dev' };
    try {
      const { version } = await feedPackage(feed);
      if (!newer(version, app.getVersion())) {
        if (existsSync(staging())) clearStaging(`the feed's newest, ${version}, is not newer than the running ${app.getVersion()}`);
        return { state: 'latest' };
      }
      if (edition === 'portable') return { state: 'portable', version };
      return { state: staged(version) ? 'staged' : 'available', version };
    } catch (e) {
      updateLog(`check failed: ${String(e)}`);
      return { state: 'error' };
    }
  };
  ipcMain.handle('update:check', check);

  // The user chose to download: RELEASES and the .nupkg it names go to the staging folder (progress as update:progress), the
  // RELEASES line last, so a folder without it is an unfinished download. Then update:ready names the version. Callers share one
  // running download; the promise gives the version, or rejects after the failure is logged and update:progress -1 is sent.
  let downloading: Promise<string> | null = null;
  const download = (): Promise<string> => {
    if (edition !== 'installed') return Promise.reject(new Error('this edition cannot download an update'));
    return (downloading ??= (async () => {
      let total = 1;
      try {
        const release = await feedPackage(feed);
        total = release.size || 1;
        rmSync(staging(), { recursive: true, force: true });
        mkdirSync(staging(), { recursive: true });
        const file = join(staging(), release.name);
        const response = await net.fetch(`${feed}/${encodeURIComponent(release.name)}`);
        if (!response.ok || !response.body) throw new Error(`${release.name}: HTTP ${response.status}`);
        let received = 0;
        const body = Readable.fromWeb(response.body as never);
        body.on('data', (chunk: Buffer) => send('update:progress', (received += chunk.length), total));
        await pipeline(body, createWriteStream(file));
        if (statSync(file).size !== release.size || createHash('sha1').update(readFileSync(file)).digest('hex').toUpperCase() !== release.sha1.toUpperCase())
          throw new Error(`${release.name}: size or SHA-1 differs from RELEASES`);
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
  ipcMain.handle('update:download', () =>
    download().then(
      () => undefined,
      () => undefined,
    ),
  );

  // The user chose to install: Squirrel reads the staged folder as its feed, and update-downloaded (wire) restarts into it. The
  // promise rejects with Squirrel's error (or when nothing is staged); on success the program quits and it never settles.
  let installFailed: ((e: Error) => void) | null = null;
  const install = (): Promise<void> => {
    if (edition !== 'installed') return Promise.reject(new Error('this edition cannot install an update'));
    return new Promise((_resolve, reject) => {
      installFailed = reject;
      autoUpdater.setFeedURL({ url: staging() });
      autoUpdater.checkForUpdates();
    });
  };
  ipcMain.handle('update:restart', () => install().catch(() => undefined));

  const wire = () => {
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
