import { app, BrowserWindow, dialog, ipcMain, Menu, protocol, webContents } from 'electron';
import { randomUUID } from 'node:crypto';
import { mkdir, open, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { existsSync, rmSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { join, resolve } from 'node:path';
import squirrelStartup from 'electron-squirrel-startup';
import { createShell, detectEdition, type GameLog } from '../../../shell/index';
import type { ForgePackagesState, GameLogView, InstallResult, ReloadOutcome, ReloadRejection, ReportMaterials, WorkCommit, WorkshopAccount } from '../../../../Web/src/shared/desktop-host';
import { redactReport } from '../../../../Web/src/forge/problem-report';
import { canRepair, missingDependencies, profileReady, type ProfileInfo } from '../profile-state';
import { createSettings, type WorkshopSettings } from './settings';
import { createResourceStore } from './resource-store/resourceStore';
import { handleSite, SITE_ORIGIN, sitePrivileges } from './site';
import { createWorkFiles, fileNameOf } from './works';

// The local map workshop (FORGE-FRAMEWORK §3.7): the website's own build in a window, its saved works as files, its exports installed
// into a game profile, the Forge packages it needs checked and installed by content hash. The shell (Desktop/shell) runs the backend,
// the data folder, updates, dialogs, the debugging port and the log; this file passes it the workshop's settings and keeps the rest.

const edition = detectEdition();
const squirrelRun = edition === 'installed' && squirrelStartup;
if (squirrelRun) app.quit();
// One copy at a time: a second start brings the running one forward and quits.
const firstInstance = squirrelRun || app.requestSingleInstanceLock();
if (!firstInstance) app.quit();

protocol.registerSchemesAsPrivileged([sitePrivileges]);

const AI_PORT = 9334;
const resources = (name: string) => (app.isPackaged ? join(process.resourcesPath, name) : join(app.getAppPath(), name));
const repository = () => resolve(app.getAppPath(), '..', '..');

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
  // `--ai-control[=<port>]` (default 9334), or the settings window's switch: the page's window.forge (the website's page commands) is then reachable over CDP.
  aiControl: {
    envVar: 'FORGE_WORKSHOP_AI_CONTROL',
    defaultPort: AI_PORT,
    setting: (dir) =>
      createSettings(
        () => dir,
        () => {},
      ).read().aiControl,
  },
  // The release `ForgeWorkshop-update` of the mirror always holds the newest RELEASES, full and delta packages (Tools/Deployment).
  updateFeed: 'https://github.com/NAinfini/GTFO-Forge-Mods/releases/download/ForgeWorkshop-update',
  installerRun: squirrelRun,
});
const log = shell.log;
const settings = createSettings(shell.dataDir, log);
const works = createWorkFiles(shell.dataDir, log);
const cacheDir = () => join(shell.dataDir(), 'cache', 'site');
const store = createResourceStore(cacheDir, log);
/** Who the page in the main window is signed in as (its site session, FORGE-FRAMEWORK §3.7 「登录」), as the page last reported it; the
 *  settings window shows it. Null until the page has read its session. */
let account: WorkshopAccount = null;

let settingsWindow: BrowserWindow | null = null;
const send = (channel: string, ...args: unknown[]) => {
  shell.send(channel, ...args);
  if (settingsWindow && !settingsWindow.isDestroyed()) settingsWindow.webContents.send(channel, ...args);
};

const preload = join(__dirname, 'preload.cjs');
const siteRoot = () => (app.isPackaged ? join(process.resourcesPath, 'site') : join(repository(), 'dist', 'site'));
// The program's icon (assets/icon.*, rendered from the brand mark by Tools/Brand/make-logo.ts): a package carries it in its exe, which
// its windows and title bars then show; a development run names it, or Electron's own icon would stand in.
const devIcon = (ext: 'ico' | 'png') => (app.isPackaged ? undefined : join(app.getAppPath(), 'assets', `icon.${ext}`));
// The title bar's look: the website's chrome colour (--ui-bg-chrome, dark theme) and amber, with the program's icon.
const barLook = { accent: '#f2a93b', background: '#07090a', icon: devIcon('png') };
/** The theme the website's page in the main window shows (its data-theme), so the settings window matches it; dark until it answers. */
async function siteTheme(): Promise<'dark' | 'light'> {
  const page = webContents.getAllWebContents().find((c) => !c.isDestroyed() && c.getURL().startsWith(SITE_ORIGIN));
  const theme: unknown = await page?.executeJavaScript('document.documentElement.dataset.theme').catch(() => null);
  return theme === 'light' ? 'light' : 'dark';
}
// Tabler's "settings" outline (MIT), on its 24 x 24 grid.
const GEAR =
  'M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 0 0 2.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 0 0 1.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 0 0-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 0 0-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 0 0-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 0 0-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 0 0 1.066-2.573c-.94-1.543.826-3.31 2.37-2.37c1 .608 2.296.07 2.572-1.065zM9 12a3 3 0 1 0 6 0a3 3 0 0 0-6 0';
function openSettings(): void {
  if (settingsWindow && !settingsWindow.isDestroyed()) return void settingsWindow.focus();
  settingsWindow = shell.openWindow(
    { width: 720, height: 860, minWidth: 560, minHeight: 420, parent: shell.window() ?? undefined, title: '工坊设置', icon: devIcon('ico'), backgroundColor: '#0a0d0f', webPreferences: { preload } },
    { ...barLook, title: '工坊设置' },
  );
  settingsWindow.on('closed', () => (settingsWindow = null));
  if (SETTINGS_WINDOW_VITE_DEV_SERVER_URL) void settingsWindow.loadURL(SETTINGS_WINDOW_VITE_DEV_SERVER_URL);
  else void settingsWindow.loadFile(join(__dirname, `../renderer/${SETTINGS_WINDOW_VITE_NAME}/index.html`));
}

app.on('second-instance', () => {
  const win = shell.window();
  if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
  }
});

// Sign-in is the site's own, in the main window (FORGE-FRAMEWORK §3.7 「登录」). Its cookies live in the window's session under the
// online site's own address, where the /api forward (site.ts) reads and writes them, so the sign-in provider's return to the site's
// callback (an /api address, loaded as it is) finds the state cookie the start set and leaves the session cookie there. The callback
// then sends the window to a page of the online site, which is taken back onto the program's pages (forge-app://site), as is any other
// page of the online site the window would open.
function onSiteOrigin(e: { preventDefault(): void }, url: string, contents: Electron.WebContents): void {
  const target = new URL(url);
  if (target.origin !== new URL(settings.read().site).origin || target.pathname.startsWith('/api/')) return;
  e.preventDefault();
  void contents.loadURL(SITE_ORIGIN + target.pathname + target.search + target.hash);
}
app.on('web-contents-created', (_e, contents) => {
  contents.on('will-navigate', (e, url) => onSiteOrigin(e, url, contents));
  contents.on('will-redirect', (e, url) => onSiteOrigin(e, url, contents));
});

/** "Download the install package" or a backup: the exported file saved where the author picks (a file to pass on), null when cancelled;
 *  without `ask` (a page command) into the data folder's exports folder, no dialog. */
async function saveFile(archive: Uint8Array, filename: string, ask: boolean): Promise<string | null> {
  const name = fileNameOf(filename.replace(/\.(zip|forge)$/i, '')) + (/\.forge$/i.test(filename) ? '.forge' : '.zip');
  let path: string | null;
  if (ask) path = await shell.saveDialog(name, /\.forge$/i.test(filename) ? [{ name: 'Forge', extensions: ['forge'] }] : [{ name: 'Mod ZIP', extensions: ['zip'] }]);
  else {
    const dir = join(shell.dataDir(), 'exports');
    await mkdir(dir, { recursive: true });
    path = join(dir, name);
  }
  if (!path) return null;
  await writeFile(path, archive);
  log('export', `${filename} saved to ${path}`);
  return path;
}

/** The profiles a direct reload can install into, each with whether a game runs from it. */
async function reloadProfiles(): Promise<{ profile: string | null; profiles: { name: string; path: string; running: boolean }[] }> {
  const list = ((await shell.call('profiles.list').catch((e: unknown) => (log('reload', { profiles: e }), []))) as ProfileInfo[]) ?? [];
  return { profile: settings.read().profile, profiles: await Promise.all(list.map(async (p) => ({ name: p.name, path: p.path, running: await gameRunning(join(p.path, 'BepInEx')) }))) };
}

/** The Forge packages the workshop ships, checked in `profile` (its start-up check, `info`) and installed when missing or different:
 *  the settings window's one-click repair (plugin.install). A game running from the profile holds the DLLs open, so the backend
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

async function install(archive: Uint8Array, filename: string, profile: string, dependencies?: readonly string[]): Promise<InstallResult> {
  const dir = join(shell.dataDir(), 'exports');
  await mkdir(dir, { recursive: true });
  const zip = join(dir, fileNameOf(filename.replace(/\.zip$/i, '')) + '.zip');
  await writeFile(zip, archive);
  if (!profile) {
    log('export', `no profile chosen; ${zip} kept`);
    return { ok: false, code: 'no-profile', message: '还没选游戏档案，导出包已存到 ' + zip, saved: zip };
  }
  if (settings.read().profile !== profile) settings.write({ profile });
  try {
    const info = (await shell.call('profiles.get', { path: profile })) as ProfileInfo;
    if (!info.hasBepInEx) {
      log('export', `${filename} not installed: ${profile} lacks BepInExPack_GTFO; ${zip} kept`);
      return { ok: false, code: 'missing-dependency', message: `请在 r2modman 里给这个档案安装 BepInExPack_GTFO。导出包已存到 ${zip}`, saved: zip };
    }
    const missing = missingDependencies(info, dependencies);
    if (missing.length) {
      const names = missing.map((d) => d.name).join('、');
      log('export', `${filename} not installed: ${profile} lacks ${names}; ${zip} kept`);
      return {
        ok: false,
        code: 'missing-dependency',
        message: `请在 r2modman 安装或更新 ${missing.map((d) => d.package).join('、')}。导出包已存到 ${zip}`,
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
    const { code, message } = e as { code?: string; message?: string };
    log('export', `${filename} not installed (${code}): ${message}; ${zip} kept`);
    return { ok: false, code: code ?? 'internal', message: `${message ?? String(e)}（导出包已存到 ${zip}）`, saved: zip };
  }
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
  if (result.status === 'committed' && own?.record !== record) return { state: 'refused', code: 'reload-package-mismatch', detail: `${pkg} 在游戏读到时已不是这次装的版本`, packages };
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
  const mods = !profile ? { unavailable: '工坊设置里还没选游戏档案' } : await shell.call('plugin.mods', { profile }).catch(unreadable);
  const game = !profile ? { unavailable: '工坊设置里还没选游戏档案' } : await gameLog().catch(unreadable);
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
  ipcMain.handle('host:gameLog', () =>
    gameLog().catch((e: unknown) => {
      throw new Error((e as { message?: string }).message ?? String(e));
    }),
  );
  ipcMain.handle('host:reportMaterials', () => reportMaterials());
  ipcMain.handle('works:list', (_e, kind: string) => works.list(kind));
  ipcMain.handle('works:readAll', (_e, kind: string) => works.readAll(kind));
  ipcMain.handle('works:commit', (_e, commit: WorkCommit) => works.commit(commit));
  ipcMain.handle('works:read', (_e, kind: string, id: string) => works.read(kind, id));
  ipcMain.handle('works:raw', (_e, kind: string, id: string) => works.raw(kind, id));
  ipcMain.handle('works:write', (_e, kind: string, id: string, base: string | null, name: string, card: Record<string, unknown>, text: string) => works.write(kind, id, base, name, card, text));
  ipcMain.handle('works:remove', (_e, kind: string, id: string, base: string | null) => works.remove(kind, id, base));
  ipcMain.handle('works:restoreRaw', (_e, kind: string, raw: string, name: string) => works.restoreRaw(kind, raw, name));
  ipcMain.handle('host:install', (_e, archive: Uint8Array, filename: string, profile: string, dependencies?: readonly string[]) => install(archive, filename, profile, dependencies));
  ipcMain.handle('host:saveFile', (_e, archive: Uint8Array, filename: string, ask: boolean) => saveFile(archive, filename, ask !== false));
  ipcMain.handle('host:reloadProfiles', () => reloadProfiles());
  ipcMain.handle('settings:get', async () => ({
    ...settings.read(),
    dataDir: shell.dataDir(),
    cacheDir: cacheDir(),
    account,
    edition,
    theme: await siteTheme(),
    aiPort: shell.aiControlPort ?? AI_PORT,
    aiRunning: shell.aiControlOn,
  }));
  ipcMain.handle('settings:set', (_e, change: Partial<WorkshopSettings>) => settings.write(change));
  ipcMain.handle('app:relaunch', () => {
    app.relaunch();
    app.quit();
  });
  ipcMain.handle('reload:last', () => readReloadResult(settings.read().profile));
  ipcMain.handle('settings:open', () => openSettings());
  ipcMain.handle('cache:size', () => store.size());
  ipcMain.handle('cache:clear', () => store.clear());
  ipcMain.on('account:changed', (_e, value: WorkshopAccount) => {
    account = value;
    if (settingsWindow && !settingsWindow.isDestroyed()) settingsWindow.webContents.send('account:changed', value);
  });
}

function setMenu(): void {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: '工坊',
        submenu: [
          { label: '设置…', accelerator: 'CmdOrCtrl+,', click: () => openSettings() },
          { type: 'separator' },
          { label: '重新载入', role: 'reload' },
          ...(edition === 'dev' || shell.aiControlOn ? [{ label: '开发者工具', role: 'toggleDevTools' as const }] : []),
          { type: 'separator' },
          { label: '退出', role: 'quit' },
        ],
      },
      { label: '编辑', role: 'editMenu' },
      { label: '视图', submenu: [{ role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
    ]),
  );
}

async function checkAtStart(): Promise<void> {
  const { profile, onboarded } = settings.read();
  if (!onboarded || !profile) return openSettings();
  for (let tries = 0; tries < 60; tries++) {
    try {
      const info = (await shell.call('profiles.get', { path: profile })) as ProfileInfo;
      if (!profileReady(info, edition)) {
        log('startup check', { profile, info });
        openSettings();
      }
      return;
    } catch (e) {
      if ((e as { code?: string }).code !== 'backend-exited') {
        log('startup check', e);
        return openSettings();
      }
      await new Promise((r) => setTimeout(r, 1000)); // the backend is still starting (a checkout builds it first)
    }
  }
  log('startup check', 'the backend did not start within a minute');
  openSettings();
}

// One check of the update feed a few seconds after start. A newer version is asked about in a dialog on the main window: download
// (only on the user's yes), then, once downloaded, install (restarts the program); "以后再说" asks no more this run, and the
// settings window keeps its own buttons. Nothing downloads or restarts by itself. A development run skips it.
async function askUpdate(message: string, yes: string, detail?: string): Promise<boolean> {
  const win = shell.window();
  const options = { type: 'question' as const, buttons: [yes, '以后再说'], defaultId: 0, cancelId: 1, title: 'Forge 地图工坊', message, detail };
  const { response } = win ? await dialog.showMessageBox(win, options) : await dialog.showMessageBox(options);
  return response === 0;
}
function tellUpdateFailure(what: string, e: unknown): void {
  log('update', `${what} failed: ${String(e)}`);
  const win = shell.window();
  const options = { type: 'error' as const, title: 'Forge 地图工坊', message: `${what}失败。`, detail: e instanceof Error ? e.message : String(e) };
  void (win ? dialog.showMessageBox(win, options) : dialog.showMessageBox(options));
}
async function installAsked(version: string): Promise<void> {
  if (!(await askUpdate(`新版本 ${version} 已下载好，要安装吗？安装会重启工坊。`, '安装'))) return;
  await shell.installUpdate().catch((e) => tellUpdateFailure('安装更新', e));
}
async function checkForUpdate(): Promise<void> {
  const found = await shell.checkUpdate();
  if (found.state !== 'available' && found.state !== 'staged' && found.state !== 'portable') return;
  log('update', `${found.version} is available (${found.state})`);
  if (found.state === 'portable') {
    const win = shell.window();
    const detail = [found.notice?.detail, '便携版不能自己更新，请下载新版的压缩包。'].filter(Boolean).join('\n\n');
    const options = { type: 'info' as const, buttons: ['好'], title: 'Forge 地图工坊', message: found.notice?.message ?? `Forge 地图工坊有新版本 ${found.version}。`, detail };
    await (win ? dialog.showMessageBox(win, options) : dialog.showMessageBox(options));
  } else if (found.state === 'staged') {
    await installAsked(found.version);
  } else if (await askUpdate(found.notice?.message ?? `Forge 地图工坊有新版本 ${found.version}，要下载吗？`, '下载', found.notice?.detail)) {
    const version = await shell.downloadUpdate().catch((e) => (tellUpdateFailure('下载更新', e), null));
    if (version) await installAsked(version);
  }
}

if (firstInstance && !squirrelRun) {
  shell.run({
    registerIpc() {
      handleSite({
        root: siteRoot,
        site: () => settings.read().site,
        store,
        log,
      });
      registerIpc();
      // Versions up to 1.0.2 kept a sign-in credential of their own; the site no longer accepts it.
      const formerCredential = join(shell.dataDir(), 'credential.json');
      if (existsSync(formerCredential)) {
        rmSync(formerCredential, { force: true });
        log('login', 'removed credential.json of the former workshop sign-in; sign in on the page (the avatar at the top right)');
      }
      setMenu();
      void checkAtStart();
      if (edition !== 'dev') setTimeout(() => void checkForUpdate(), 8000);
    },
    window: {
      browserWindow: {
        width: 1600,
        height: 960,
        minWidth: 1100,
        minHeight: 700,
        backgroundColor: '#15171a',
        title: 'Forge 地图工坊',
        icon: devIcon('ico'),
        webPreferences: { preload },
      },
      // The website's pages size themselves to the viewport, so the bar is a view of its own above them.
      titleBar: { ...barLook, title: 'Forge 地图工坊', host: 'view', actions: [{ label: '工坊设置', icon: GEAR, run: openSettings }] },
      load: (page) => page.loadURL(`${SITE_ORIGIN}/map`),
      onClosed: () => settingsWindow?.destroy(),
    },
  });
}
