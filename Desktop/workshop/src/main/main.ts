import { app, dialog, ipcMain, Menu, nativeTheme, net, protocol, shell as electronShell, webContents, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron';
import { randomUUID } from 'node:crypto';
import { mkdir, open, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { existsSync, rmSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { join, resolve } from 'node:path';
import squirrelStartup from 'electron-squirrel-startup';
import { createShell, detectEdition, type GameLog } from '../../../shell/index';
import type { ForgePackagesState, GameLogView, InstallResult, ReloadOutcome, ReloadRejection, ReportMaterials, SettingsSection, WorkCommit, RecycleRow } from '../../../../Web/src/shared/desktop-host';
import { trialTeam, type InstalledTrialPackage, type TrialRemoval } from '../../../../Web/src/forge/map/trial-package';
import { redactReport } from '../../../../Web/src/forge/problem-report';
import { canRepair, missingDependencies, profileReady, type ProfileInfo } from '../profile-state';
import { createDesktopState } from './desktopState';
import { createSettings } from './settings';
import { languageOf, say as sayIn, type Word } from './words';
import { askCliAccess, createCliHost, pageCommands } from '../../../shell/cli/host';
import { QUIET_START } from '../../../shell/cli/protocol';
import { SaveRefused, saveTarget } from '../../../shell/saveTarget';
import type { CliAccess } from '../../../shell/cli/server';
import { WORKSHOP_CLI } from './cli';
import { createOfflinePacks } from './resource-store/offlinePacks';
import { createResourceStore } from './resource-store/resourceStore';
import { handleSite, heldByPacks, SITE_ORIGIN, sitePrivileges } from './site';
import { createWorkFiles, fileNameOf } from './works';

// The local map workshop (FORGE-FRAMEWORK §3.7): the website's own build in a window, its saved works as files, its exports installed
// into a game profile, the Forge packages it needs checked and installed by content hash. The shell (Desktop/shell) runs the backend,
// the data folder, updates, dialogs, the debugging port and the log; this file passes it the workshop's settings and keeps the rest.

const edition = detectEdition();
const squirrelRun = edition === 'installed' && squirrelStartup;
if (squirrelRun) app.quit();
// The command line (Desktop/shell/cli): `forge` in a folder that stays put across updates, its client built beside this file.
const cliOptions = { program: WORKSHOP_CLI, edition, client: join(__dirname, 'client.cjs') };
if (squirrelRun) createCliHost({ ...cliOptions, dataDir: () => '' }).installerRun(process.argv[1]);
// One copy at a time: a second start brings the running one forward and quits.
const firstInstance = squirrelRun || app.requestSingleInstanceLock();
if (!firstInstance) app.quit();

protocol.registerSchemesAsPrivileged([sitePrivileges]);

const AI_PORT = 9334; // A development run's debugging port (--ai-control).
const resources = (name: string) => (app.isPackaged ? join(process.resourcesPath, name) : join(app.getAppPath(), name));
const repository = () => resolve(app.getAppPath(), '..', '..');

const OAUTH_ALLOWED_HOSTS = new Set([
  'discord.com',
  'discordapp.com',
  'steamcommunity.com',
  'store.steampowered.com',
  'login.steampowered.com',
  'github.com',
  'accounts.google.com',
  'challenges.cloudflare.com',
]);

function isAllowedOAuthHost(host: string): boolean {
  const lower = host.toLowerCase();
  if (OAUTH_ALLOWED_HOSTS.has(lower)) return true;
  return lower.endsWith('.discord.com') || lower.endsWith('.discordapp.com') || lower.endsWith('.steamcommunity.com') || lower.endsWith('.steampowered.com');
}

function isSiteUrl(url: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'forge-app:' && parsed.hostname === 'site';
  } catch {
    return false;
  }
}

function bootstrap(): void {
  const shell = createShell({
    dataDir: { installedFolder: 'ForgeWorkshop', localFolder: 'WorkshopData', dataMarkers: ['workshop-settings.json', 'works', join('logs', 'app.log')] },
    backend: {
      args: ({ dataDir, formerDirs }) => ['--data-dir', dataDir, ...formerDirs.flatMap((d) => ['--former-data-dir', d]), '--manifest', resources('backend-manifest.json')],
      packagedFile: () => join(process.resourcesPath, 'publish', 'ForgeDesktop.Backend.exe'),
      // The shared desktop backend; this program's packages and methods are in backend-manifest.json.
      dev: () => {
        const project = join(repository(), 'Desktop', 'shell', 'backend');
        return { project, file: join(project, 'bin', 'Debug', 'net10.0', 'win-x64', 'ForgeDesktop.Backend.exe') };
      },
    },
    // A development run only: `--ai-control[=<port>]` (default 9334) opens the debugging port. An AI drives the installed workshop through the
    // command line (cli below).
    aiControl: { envVar: 'FORGE_WORKSHOP_AI_CONTROL', defaultPort: AI_PORT, devOnly: true },
    // The release `ForgeWorkshop-update` of the mirror always holds the newest RELEASES, full and delta packages (Tools/Deployment).
    updateFeed: 'https://github.com/NAinfini/GTFO-Forge-Mods/releases/download/ForgeWorkshop-update',
    installerRun: squirrelRun,
    beforeDataMove: async () => {
      releaseWorks = await works.hold();
      await Promise.all([offlinePacks.closeAll(true), store.pause()]);
    },
    afterDataMove: () => {
      store.resume();
      releaseWorks();
      offlinePacks.resume();
      void offlinePacks.ensureReady().then(dropPacked);
    },
    onUpdateEvent: (channel, received, total) => desktop.updateEvent(channel, received, total),
    // The page reaches the backend, the dialogs, the updater and the data folder only through desktopState.ts.
    isTrustedSender: () => false,
    isAppSender: isSiteUrl,
  });
  const cli = createCliHost({ ...cliOptions, dataDir: shell.dataDir });
  let releaseWorks = () => {};
  const log = shell.log;
  const settings = createSettings(shell.dataDir, log);
  const works = createWorkFiles(shell.dataDir, log, (path) => electronShell.trashItem(path));
  const cacheDir = () => join(shell.dataDir(), 'cache', 'site');
  const offlinePacksDir = () => join(shell.dataDir(), 'offline-packs');
  const store = createResourceStore(cacheDir, log);
  const offlinePacks = createOfflinePacks({
    dir: offlinePacksDir,
    // The site sends the packs only to a request that names the workshop; without the header it answers 404.
    fetchImpl: (url, init) => net.fetch(url, { ...init, headers: { ...(init?.headers as Record<string, string>), 'X-Forge-Workshop': app.getVersion() } }),
    log,
    say: (word, params) => say(word, params),
    onProgress: (event) => {
      desktop.packProgress(event);
      if (event.phase === 'done') void dropPacked();
    },
  });
  /** One copy of a published file on this computer: what an installed pack holds leaves the download cache. */
  const dropPacked = () => store.drop((key) => heldByPacks(key, offlinePacks), desktop.cacheChanged);
  const say = (word: Word, params?: Record<string, string | number>) => sayIn(languageOf(settings.read().language), word, params);
  const desktop = createDesktopState({
    shell,
    settings,
    offlinePacks,
    store,
    cacheDir,
    profiles: gameProfiles,
    runsFrom: (profile) => gameRunning(join(profile, 'BepInEx')),
    command: () => ({ path: cli.path(), instructions: cli.instructions(say('host.title'), '全部命令、写法和做图流程') }),
    say,
  });
  /** The main window's page, whatever it shows; and the same while it shows the workshop. */
  const webPage = () => webContents.getAllWebContents().find((c) => !c.isDestroyed() && /^(forge-app|https):/.test(c.getURL())) ?? null;
  const sitePage = () => webContents.getAllWebContents().find((c) => !c.isDestroyed() && isSiteUrl(c.getURL())) ?? null;
  const send = shell.send;
  const senderUrl = (e: IpcMainInvokeEvent | IpcMainEvent) => e.senderFrame?.url || e.sender.getURL();
  const assertSite = (e: IpcMainInvokeEvent) => {
    const url = senderUrl(e);
    if (!isSiteUrl(url)) {
      log('ipc-denied', { scope: 'site', url });
      throw new Error('Untrusted IPC sender');
    }
  };
  const preload = join(__dirname, 'preload.cjs');
  const siteRoot = () => (app.isPackaged ? join(process.resourcesPath, 'site') : join(repository(), 'dist', 'site'));
  // The program's icon (assets/icon.*, rendered from the brand mark by Tools/Brand/make-logo.ts): a package carries it in its exe, which
  // its windows and title bars then show; a development run names it, or Electron's own icon would stand in.
  const devIcon = (ext: 'ico' | 'png') => (app.isPackaged ? undefined : join(app.getAppPath(), 'assets', `icon.${ext}`));
  /** The title bar in the page's theme and language: the website's chrome colour and amber (--ui-bg-chrome, --ui-accent of ui.css). */
  const barLook = () => {
    const { theme } = settings.read();
    const light = theme === 'light' || (theme === 'system' && !nativeTheme.shouldUseDarkColors);
    return {
      ...(light ? { accent: '#ae6e08', background: '#eaeae6', theme: 'light' as const } : { accent: '#f2a93b', background: '#07090a', theme: 'dark' as const }),
      title: say('host.title'),
      lang: languageOf(settings.read().language),
    };
  };
  /** The page chose a theme or a language: the system's dialogs and menus, the menu bar and the title bar follow it. */
  function applyLook(): void {
    const { theme } = settings.read();
    const source = theme === 'light' || theme === 'system' ? theme : 'dark';
    if (nativeTheme.themeSource !== source) nativeTheme.themeSource = source;
    setMenu();
    shell.setTitleBar(barLook());
  }
  nativeTheme.on('updated', () => shell.setTitleBar(barLook()));
  /** The settings are a page of the workshop (/settings), opened at one of its sections. */
  function openSettings(section: SettingsSection = 'profile'): void {
    const page = sitePage();
    if (page) return page.send('settings:open', section);
    // The window is at a sign-in provider: back to the workshop's own page.
    void webPage()?.loadURL(`${SITE_ORIGIN}/settings#settings-${section}`);
  }

  app.on('second-instance', (_e, argv) => {
    if (argv.includes(QUIET_START)) return; // a command line that started while this one was starting: nothing to bring forward
    const win = shell.window();
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  // Navigation guard + site sign-in bounce (FORGE-FRAMEWORK §3.7 「登录」).
  // - Main window stays on forge-app://site, online site /api/* (OAuth start/callback), and known OAuth providers (with zero forgeHost bridge).
  // - Returning to a non-/api page of the online site bounces back onto forge-app://site; any other https link opens externally.
  function guardNavigation(e: { preventDefault(): void }, url: string, contents: Electron.WebContents): void {
    if (url.startsWith('data:text/html;') && !contents.getURL()) return; // title bar view bootstrap
    let target: URL;
    try {
      target = new URL(url);
    } catch {
      e.preventDefault();
      return;
    }
    if (isSiteUrl(url)) return;
    const onlineOrigin = new URL(settings.read().site).origin;
    if (target.origin === onlineOrigin) {
      if (target.pathname.startsWith('/api/')) return;
      e.preventDefault();
      void contents.loadURL(SITE_ORIGIN + target.pathname + target.search + target.hash);
      return;
    }
    if (target.protocol === 'https:' && isAllowedOAuthHost(target.hostname)) return;
    e.preventDefault();
    if (target.protocol === 'https:') void electronShell.openExternal(url);
  }
  app.on('web-contents-created', (_e, contents) => {
    contents.on('will-navigate', (e, url) => guardNavigation(e, url, contents));
    contents.on('will-redirect', (e, url) => guardNavigation(e, url, contents));
  });

  /** "Download the install package" or a backup: the exported file saved where the author picks (a file to pass on), null when cancelled;
   *  without `ask` (a page command) no dialog: to the file or folder it names, else into the data folder's exports folder. */
  async function saveFile(archive: Uint8Array, filename: string, ask: boolean, to?: string): Promise<string | null> {
    const extension = /\.(forge|glb|ogg|json)$/i.exec(filename)?.[0].toLowerCase() ?? '.zip';
    const name = fileNameOf(filename.replace(/\.(zip|forge|glb|ogg|json)$/i, '')) + extension;
    let path: string | null;
    if (ask) path = await shell.saveDialog(name, /\.forge$/i.test(filename) ? [{ name: 'Forge', extensions: ['forge'] }] : [{ name: 'Mod ZIP', extensions: ['zip'] }]);
    else
      path = await saveTarget(name, join(shell.dataDir(), 'exports'), to).catch((e: unknown) => {
        if (!(e instanceof SaveRefused)) throw e;
        if (e.reason === 'not-absolute') throw new Error(say('host.savePath'));
        throw new Error(e.reason === 'wrong-kind' ? say('host.saveKind', { extension: e.detail }) : say('host.saveTaken', { path: e.detail }));
      });
    if (!path) return null;
    await writeFile(path, archive);
    log('export', `${filename} saved to ${path}`);
    return path;
  }

  /** The profiles on this computer, each with whether a game runs from it. */
  async function gameProfiles(): Promise<{ name: string; path: string; running: boolean }[]> {
    const list = ((await shell.call('profiles.list').catch((e: unknown) => (log('reload', { profiles: e }), []))) as ProfileInfo[]) ?? [];
    return Promise.all(list.map(async (p) => ({ name: p.name, path: p.path, running: await gameRunning(join(p.path, 'BepInEx')) })));
  }

  /** The Forge packages the workshop ships, checked in `profile` (its start-up check, `info`) and installed when missing or different:
   *  the settings page's one-click repair (plugin.install). A game running from the profile holds the DLLs open, so the backend
   *  refuses then; the content package still goes in. A development run ships none and uses the profile's copies. */
  async function ensureForgePackages(profile: string, info: ProfileInfo): Promise<{ forge: ForgePackagesState; forgeDetail?: string }> {
    if (!(info.packages ?? []).some((p) => p.shipped)) {
      log('export', `${profile}: this ${edition} run ships no Forge packages; the profile's own copies are used`);
      return { forge: 'not-shipped' };
    }
    if (!canRepair(info)) return { forge: 'current' };
    try {
      await shell.call('plugin.install', { profile });
      log('export', `${profile}: the shipped Forge packages installed`);
      return { forge: 'installed' };
    } catch (e) {
      const { code, message } = e as { code?: string; message?: string };
      log('export', `${profile}: the shipped Forge packages not installed (${code}): ${message}`);
      return { forge: 'not-installed', forgeDetail: message ?? String(e) };
    }
  }

  /** Installs into the chosen profile (workshop-settings.json), which is the only one an export goes to. */
  async function install(archive: Uint8Array, filename: string, dependencies?: readonly string[]): Promise<InstallResult> {
    const { profile } = settings.read();
    const dir = join(shell.dataDir(), 'exports');
    await mkdir(dir, { recursive: true });
    const zip = join(dir, fileNameOf(filename.replace(/\.zip$/i, '')) + '.zip');
    await writeFile(zip, archive);
    if (!profile) {
      log('export', `no profile chosen; ${zip} kept`);
      return { ok: false, code: 'no-profile', message: say('host.exportNoProfile', { zip }), saved: zip };
    }
    try {
      const info = (await shell.call('profiles.get', { path: profile })) as ProfileInfo;
      if (!info.hasBepInEx) {
        log('export', `${filename} not installed: ${profile} lacks BepInExPack_GTFO; ${zip} kept`);
        return { ok: false, code: 'missing-dependency', message: say('host.exportMissing', { packages: 'BepInExPack_GTFO', zip }), saved: zip };
      }
      const missing = missingDependencies(info, dependencies);
      if (missing.length) {
        const names = missing.map((d) => d.name).join('、');
        log('export', `${filename} not installed: ${profile} lacks ${names}; ${zip} kept`);
        return {
          ok: false,
          code: 'missing-dependency',
          message: say('host.exportMissing', { packages: missing.map((d) => d.package).join(', '), zip }),
          saved: zip,
        };
      }
      const r = (await shell.call('content.install', { zip, profile })) as {
        package: string;
        replaced: boolean;
        nativeOnly: boolean;
        restartRequired: boolean;
        recordHash: string;
      };
      log('export', `${filename} installed into ${profile} as ${r.package}`);
      const installed = { ok: true as const, package: r.package, profile, replaced: r.replaced };
      if (r.nativeOnly) return { ...installed, nativeOnly: true };
      const forge = await ensureForgePackages(profile, info);
      if (r.restartRequired) {
        log('reload', `${r.package}: GameData changed, waiting for restart`);
        return { ...installed, nativeOnly: false, ...forge, reload: null };
      }
      const reload = await handOver(profile, r.package, r.recordHash).catch((e: Error): ReloadOutcome => {
        log('reload', `${r.package}: the hand-off failed: ${e.message}`);
        return { state: 'no-game', reason: 'hand-off-failed', detail: e.message };
      });
      log('reload', { package: r.package, reload });
      readBackGameLog(profile, reload);
      return { ...installed, nativeOnly: false, ...forge, reload };
    } catch (e) {
      const { code, message, detail } = e as { code?: string; message?: string; detail?: string };
      log('export', `${filename} not installed (${code}): ${message}; ${zip} kept`);
      return { ok: false, code: code ?? 'internal', message: say('host.exportFailed', { reason: message ?? String(e), zip }), detail, saved: zip };
    }
  }

  /** The test packages the workshop installed into `profile`: content.list names only folders that hold the workshop's install record. */
  async function trialPackages(profile: string): Promise<InstalledTrialPackage[]> {
    const { packages } = (await shell.call('content.list', { profile })) as { packages: InstalledTrialPackage[] };
    return packages.filter((p) => p.package.startsWith(trialTeam + '-')).map(({ package: id, title, menuMode, menuSlot, modified }) => ({ package: id, title, menuMode, menuSlot, modified }));
  }

  /** Each one goes to the Recycle Bin on its own, so one that cannot (a file open in the game, a file changed by hand) leaves the others removed. */
  async function removeTrialPackages(profile: string, packages: readonly string[]): Promise<TrialRemoval> {
    const installed = new Set((await trialPackages(profile)).map((p) => p.package));
    const result: TrialRemoval = { removed: [], failed: [] };
    for (const id of packages) {
      try {
        if (!installed.has(id)) throw { code: 'not-found', message: 'not a test package the workshop installed here' };
        await shell.call('content.remove', { profile, package: id });
        result.removed.push(id);
        log('export', `${profile}: test package ${id} sent to the Recycle Bin`);
      } catch (e) {
        const { code, message } = e as { code?: string; message?: string };
        result.failed.push({ package: id, code: code ?? 'internal' });
        log('export', `${profile}: test package ${id} not removed (${code}): ${message ?? String(e)}`);
      }
    }
    return result;
  }

  // The hand-off to a running game (FORGE-FRAMEWORK §3.2 I-RELOAD 「工坊与游戏的交接」): content.install has put the package in place with
  // its record `.forge-installed.json` last; the request names the package and the SHA-256 of that record, and the game answers it once in
  // result.json. The game reads only the request, so it is written to a temporary name and renamed into place whole.
  const RELOAD_FOLDER = 'forge-reload';
  const RELOAD_WAIT_MS = 60_000;
  // After a "leaving" answer: the game's own bound on the way back (60 s), the 10 s it allows the lobby to turn clean, and the reload.
  const LEAVE_WAIT_MS = 90_000;
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

  /** True while a game that answers requests runs from this profile: it holds forge-reload/game.lock open without sharing. */
  async function gameRunning(bepinex: string): Promise<boolean> {
    try {
      await (await open(join(bepinex, RELOAD_FOLDER, 'game.lock'), 'r+')).close();
      return false;
    } catch (e) {
      const code = (e as { code?: string }).code;
      return code === 'EBUSY' || code === 'EPERM' || code === 'EACCES';
    }
  }

  async function handOver(profile: string, pkg: string, record: string): Promise<ReloadOutcome> {
    const bepinex = join(profile, 'BepInEx');
    if (!(await gameRunning(bepinex))) return { state: 'no-game', reason: 'not-running', detail: '' };
    const folder = join(bepinex, RELOAD_FOLDER);
    const request = join(folder, 'request.json');
    const id = randomUUID();
    await mkdir(folder, { recursive: true });
    await writeFile(request + '.tmp', JSON.stringify({ format: 'forge.reload-request', formatVersion: 1, id, packages: [{ package: pkg, record }] }, null, 2));
    await rename(request + '.tmp', request);
    log('reload', `request ${id} for ${pkg} written`);
    let leaving = false;
    for (let deadline = Date.now() + RELOAD_WAIT_MS; Date.now() < deadline; ) {
      await sleep(500);
      const result = await readReloadResult(profile);
      if (result?.request !== id) continue;
      // A game in a level answers "leaving" first, goes back to its lobby (ForgeCore SoloDrop.LeaveLimit, 60 s) and then answers again.
      if (result.status !== 'leaving') return outcomeOf(result, pkg, record);
      if (!leaving) {
        leaving = true;
        deadline = Date.now() + LEAVE_WAIT_MS;
        log('reload', `request ${id}: the game is going back to its lobby first`);
      }
    }
    if (leaving) return { state: 'no-game', reason: 'no-answer', detail: '' };
    // Nobody answered (another mode, still starting, an older ForgeEngine): the request is taken back so a later start does not see it.
    await rm(request, { force: true });
    return { state: 'no-game', reason: 'no-answer', detail: '' };
  }

  type ReloadResultFile = {
    request: string;
    status: 'committed' | 'refused' | 'failed' | 'leaving';
    code: string;
    detail: string;
    participant?: string;
    generation?: number;
    digest?: string;
    packages: { package: string; record: string; rejections: ReloadRejection[] }[];
    rejoin: { state: string; level: string; detail: string };
  };

  async function readReloadResult(profile: string | null): Promise<ReloadResultFile | null> {
    if (!profile) return null;
    try {
      const value = JSON.parse(await readFile(join(profile, 'BepInEx', RELOAD_FOLDER, 'result.json'), 'utf8')) as ReloadResultFile & { format?: string };
      return value.format === 'forge.reload-result' ? value : null;
    } catch {
      return null; // no answer yet, or the game is renaming it into place: read again on the next turn
    }
  }

  /** The result as the export reports it; the package's record digest is compared with the one this install wrote. */
  function outcomeOf(result: ReloadResultFile, pkg: string, record: string): ReloadOutcome {
    const own = result.packages.find((row) => row.package === pkg);
    const packages = result.packages.map((row) => ({ ...row, matches: row.record === record }));
    if (result.status === 'committed' && own?.record !== record) return { state: 'refused', code: 'reload-package-mismatch', detail: pkg, packages };
    if (result.status === 'committed') return { state: 'committed', generation: result.generation ?? 0, digest: result.digest ?? '', rejoin: result.rejoin, packages };
    return { state: 'refused', code: result.code, detail: result.detail, participant: result.participant, packages };
  }

  /** After an export into a profile or a hot reload: what BepInEx and the Forge packages said in its game log (the shell's load check, each
   *  finding once per run) goes to the page, which tells the author. A game that took the reload has written its lines by its answer; one
   *  that loads the export at its next start has not, so the log is read again when that start has had time to load the plugins. */
  const LOG_SETTLE_MS = 20_000;
  function readBackGameLog(profile: string, reload: ReloadOutcome): void {
    const read = () =>
      shell.loadCheck(profile, { lines: true }).then(
        (found) => {
          if (found.notes.length || found.lines.length) send('game:notes', { profile, ...found });
        },
        (e: unknown) => log('game log', e),
      );
    void read();
    if (reload.state !== 'committed') setTimeout(() => void read(), LOG_SETTLE_MS);
  }

  /** The game log of the chosen profile for the page's game-log tool, as plugin.gameLog reads it, with BepInEx's verdicts on the Forge packages. */
  async function gameLog(): Promise<GameLogView> {
    const profile = settings.read().profile;
    if (!profile) return { profile: null, reason: 'no-profile' };
    const [game, verdicts] = await Promise.all([
      shell.call('plugin.gameLog', { profile }) as Promise<GameLog>,
      shell.call('plugin.loadCheck', { profile }) as Promise<{ notes: { code: string; detail: string }[] }>,
    ]);
    return { profile, ...game, verdicts: verdicts.notes };
  }

  /** What a problem report carries from this computer (FORGE-FRAMEWORK §3.7): the workshop's version, the Forge mods of the chosen profile
   *  with their DLL hashes, the end of the workshop's own log and the game log. What cannot be read says why. Paths, Steam IDs, this
   *  computer's user name and e-mail addresses are taken out here, before the page sees it; the page takes them out again with the account. */
  const REPORT_APP_LOG_LINES = 200;
  async function reportMaterials(): Promise<ReportMaterials> {
    const scrub = (value: unknown) => redactReport(value, { names: [userInfo().username], homes: [homedir()] });
    const profile = settings.read().profile;
    const unreadable = (e: unknown) => ({ unavailable: (e as { message?: string }).message ?? String(e) });
    const mods = !profile ? { unavailable: say('host.noProfile') } : await shell.call('plugin.mods', { profile }).catch(unreadable);
    const game = !profile ? { unavailable: say('host.noProfile') } : await gameLog().catch(unreadable);
    return scrub({
      workshop: { version: app.getVersion(), edition },
      profile: profile ?? null,
      mods,
      appLog: shell.appLogTail(REPORT_APP_LOG_LINES),
      gameLog: game,
    }) as ReportMaterials;
  }

  function registerIpc(): void {
    // A backend refusal is a plain object, which IPC would turn into "[object Object]": it travels as an Error with its message.
    ipcMain.handle('host:gameLog', (e) => {
      assertSite(e);
      return gameLog().catch((err: unknown) => {
        throw new Error((err as { message?: string }).message ?? String(err));
      });
    });
    ipcMain.handle('host:reportMaterials', (e) => {
      assertSite(e);
      return reportMaterials();
    });
    // Synchronous (the page's editors read an identity while rendering); a refusal travels as data.
    ipcMain.on('identity', (e, op: string, ...args: unknown[]) => {
      try {
        const url = senderUrl(e);
        if (!isSiteUrl(url)) {
          log('ipc-denied', { scope: 'site', url });
          throw new Error('Untrusted IPC sender');
        }
        const [owner, key, content] = args as [{ kind: string; id: string }, string, string];
        const { identities } = works;
        const value =
          op === 'get'
            ? identities.get(owner, key)
            : op === 'set'
              ? identities.set(owner, key, content)
              : op === 'remove'
                ? identities.remove(owner, key)
                : op === 'entries'
                  ? identities.entries()
                  : undefined;
        e.returnValue = { ok: true, value };
      } catch (error) {
        log('works', `identity ${op} failed: ${(error as Error).message}`);
        e.returnValue = { ok: false, message: (error as Error).message };
      }
    });
    ipcMain.handle('recycle:list', (e) => {
      assertSite(e);
      return works.recycle.list();
    });
    ipcMain.handle('recycle:put', (e, row: RecycleRow) => {
      assertSite(e);
      return works.recycle.put(row);
    });
    ipcMain.handle('recycle:remove', (e, trashId: string) => {
      assertSite(e);
      return works.recycle.remove(trashId);
    });
    ipcMain.handle('recycle:purge', (e, trashId: string) => {
      assertSite(e);
      return works.recycle.purge(trashId);
    });
    ipcMain.handle('works:list', (e, kind: string) => {
      assertSite(e);
      return works.list(kind);
    });
    ipcMain.handle('works:readAll', (e, kind: string) => {
      assertSite(e);
      return works.readAll(kind);
    });
    ipcMain.handle('works:commit', (e, commit: WorkCommit) => {
      assertSite(e);
      return works.commit(commit);
    });
    ipcMain.handle('works:read', (e, kind: string, id: string) => {
      assertSite(e);
      return works.read(kind, id);
    });
    ipcMain.handle('works:raw', (e, kind: string, id: string) => {
      assertSite(e);
      return works.raw(kind, id);
    });
    ipcMain.handle('works:write', (e, kind: string, id: string, base: string | null, name: string, card: Record<string, unknown>, text: string) => {
      assertSite(e);
      return works.write(kind, id, base, name, card, text);
    });
    ipcMain.handle('works:remove', (e, kind: string, id: string, base: string | null) => {
      assertSite(e);
      return works.remove(kind, id, base);
    });
    ipcMain.handle('works:restoreRaw', (e, kind: string, raw: string, name: string) => {
      assertSite(e);
      return works.restoreRaw(kind, raw, name);
    });
    ipcMain.handle('host:install', (e, archive: Uint8Array, filename: string, dependencies?: readonly string[]) => {
      assertSite(e);
      return install(archive, filename, dependencies);
    });
    ipcMain.handle('host:saveFile', (e, archive: Uint8Array, filename: string, ask: boolean, to?: string) => {
      assertSite(e);
      return saveFile(archive, filename, ask !== false, to);
    });
    ipcMain.handle('host:trialPackages', (e, profile: string) => {
      assertSite(e);
      return trialPackages(profile).catch((err: unknown) => {
        throw new Error((err as { message?: string }).message ?? String(err));
      });
    });
    ipcMain.handle('host:removeTrialPackages', (e, profile: string, packages: readonly string[]) => {
      assertSite(e);
      return removeTrialPackages(profile, packages).catch((err: unknown) => {
        throw new Error((err as { message?: string }).message ?? String(err));
      });
    });
    ipcMain.on('settings:page', (e) => {
      e.returnValue = isSiteUrl(senderUrl(e)) ? settings.page() : {};
    });
    ipcMain.on('settings:setPage', (e, name: unknown, value: unknown) => {
      try {
        if (!isSiteUrl(senderUrl(e))) throw new Error('Untrusted IPC sender');
        settings.writePage(name, value);
        applyLook();
        e.returnValue = { ok: true };
      } catch (error) {
        log('settings', `${String(name)} not saved: ${(error as Error).message}`);
        e.returnValue = { ok: false, message: (error as Error).message };
      }
    });
    desktop.registerIpc(assertSite);
    ipcMain.handle('reload:last', (e) => {
      assertSite(e);
      return readReloadResult(settings.read().profile);
    });
  }

  /** The command line's permission: the switch in the settings; the first command ever asks the author once. */
  const cliAccess: CliAccess = {
    allowed: () => settings.read().aiControl,
    asked: () => settings.read().aiAsked,
    record: (allowed) => {
      settings.write({ aiControl: allowed, aiAsked: true });
      desktop.changed({ aiControl: allowed });
    },
    ask: () =>
      askCliAccess(shell.window(), { title: say('host.title'), question: say('host.aiQuestion'), detail: say('host.aiQuestionDetail'), allow: say('host.aiAllow'), refuse: say('host.aiRefuse') }),
  };

  function setMenu(): void {
    Menu.setApplicationMenu(
      Menu.buildFromTemplate([
        {
          label: say('host.menu.workshop'),
          submenu: [
            { label: say('host.menu.settings'), accelerator: 'CmdOrCtrl+,', click: () => openSettings() },
            { type: 'separator' },
            { label: say('host.menu.reload'), role: 'reload' },
            ...(edition === 'dev' || shell.aiControlOn ? [{ label: say('host.menu.tools'), role: 'toggleDevTools' as const }] : []),
            { type: 'separator' },
            { label: say('host.menu.quit'), role: 'quit' },
          ],
        },
        {
          label: say('host.menu.edit'),
          submenu: (['undo', 'redo', 'separator', 'cut', 'copy', 'paste', 'delete', 'separator', 'selectAll'] as const).map((role) =>
            role === 'separator' ? { type: role } : { role, label: say(`host.menu.${role}`) },
          ),
        },
        {
          label: say('host.menu.view'),
          submenu: [
            ...(['resetZoom', 'zoomIn', 'zoomOut'] as const).map((role) => ({ role, label: say(`host.menu.${role}`) })),
            { type: 'separator' },
            { role: 'togglefullscreen', label: say('host.menu.fullscreen') },
          ],
        },
      ]),
    );
  }

  /** The profile is checked once per run; when it needs the author, the settings page opens at it, unless a work is already open. */
  async function checkAtStart(): Promise<void> {
    const { profile } = settings.read();
    const show = () => {
      const page = sitePage();
      if (page && ['/map', '/map?'].includes(page.getURL().slice(SITE_ORIGIN.length))) openSettings('profile');
    };
    if (!profile) return;
    for (let tries = 0; tries < 60; tries++) {
      try {
        const info = (await shell.call('profiles.get', { path: profile })) as ProfileInfo;
        if (!profileReady(info, edition)) {
          log('startup check', { profile, info });
          show();
        }
        return;
      } catch (e) {
        if ((e as { code?: string }).code !== 'backend-exited') {
          log('startup check', e);
          return show();
        }
        await new Promise((r) => setTimeout(r, 1000)); // the backend is still starting (a checkout builds it first)
      }
    }
    log('startup check', 'the backend did not start within a minute');
    show();
  }

  // One check of the update feed a few seconds after start. A newer version is only announced: the download, its progress and the install
  // are the settings page's update section, so nothing downloads or restarts by itself. A development run skips it.
  async function checkForUpdate(): Promise<void> {
    if (settings.read().offlineMode) return;
    const found = await desktop.checkUpdate();
    if (found.phase !== 'available' && found.phase !== 'ready' && found.phase !== 'portable') return;
    log('update', `${found.version} is available (${found.phase})`);
    const notice = found.phase === 'ready' ? undefined : found.notice;
    const options = {
      type: 'info' as const,
      buttons: [say('host.updateSee'), say('host.later')],
      defaultId: 0,
      cancelId: 1,
      title: say('host.title'),
      message: notice?.message ?? say(found.phase === 'ready' ? 'host.updateReady' : 'host.updateFound', { version: found.version }),
      detail: notice?.detail,
    };
    const win = shell.window();
    const { response } = win ? await dialog.showMessageBox(win, options) : await dialog.showMessageBox(options);
    if (response === 0) openSettings('update');
  }

  app.on('before-quit', () => {
    void offlinePacks.closeAll(true);
  });
  shell.run({
    registerIpc() {
      handleSite({
        root: siteRoot,
        vendorFallback: () => (app.isPackaged ? null : join(repository(), 'Web', 'public', 'assets', 'vendor')),
        site: () => settings.read().site,
        store,
        packs: offlinePacks,
        offlineMode: () => settings.read().offlineMode,
        log,
      });
      // Also at start: the program may have been closed in between.
      void offlinePacks.ensureReady().then(dropPacked);
      registerIpc();
      // Versions up to 1.0.2 kept a sign-in credential of their own; the site no longer accepts it.
      const formerCredential = join(shell.dataDir(), 'credential.json');
      if (existsSync(formerCredential)) {
        rmSync(formerCredential, { force: true });
        log('login', 'removed credential.json of the former workshop sign-in; sign in on the page (the avatar at the top right)');
      }
      applyLook();
      cli.start({ access: cliAccess, run: pageCommands(sitePage, { global: 'forge', program: WORKSHOP_CLI }, () => say('host.minimized')), log });
      // A start by the command line stays out of the way: no settings page and no update question.
      if (process.argv.includes(QUIET_START)) return;
      void checkAtStart();
      if (edition !== 'dev' && !settings.read().offlineMode) setTimeout(() => void checkForUpdate(), 8000);
    },
    window: {
      browserWindow: {
        width: 1600,
        height: 960,
        minWidth: 1100,
        minHeight: 700,
        backgroundColor: '#15171a',
        title: say('host.title'),
        icon: devIcon('ico'),
        webPreferences: { preload },
      },
      // The website's pages size themselves to the viewport, so the bar is a view of its own above them.
      titleBar: { ...barLook(), icon: devIcon('png'), host: 'view' },
      // Without a game profile (the first run) the settings page comes first: its first step chooses one.
      load: (page) => {
        const { onboarded, profile } = settings.read();
        return page.loadURL(`${SITE_ORIGIN}${(onboarded && profile) || process.argv.includes(QUIET_START) ? '/map' : '/settings'}`);
      },
    },
  });
}

if (firstInstance && !squirrelRun) bootstrap();
