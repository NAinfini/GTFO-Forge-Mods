// The desktop shell's main-process side: what an Electron app with a background process, a data folder and an update feed shares.
// See README.md.
import { app, ipcMain, shell as electronShell, type BaseWindow, type IpcMainEvent, type IpcMainInvokeEvent, type WebContents } from 'electron';
import { stat } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import { enableAiControl, type AiControlOptions } from './aiControl';
import { appLogTail, createAppLog, limitCaches, logProcessFaults } from './appLog';
import { Backend, type BackendOptions } from './backend';
import { createDataDir, type DataDirOptions, type MoveResult } from './dataDir';
import { registerDialogs } from './dialogs';
import { createLoadCheck } from './loadCheck';
import { registerLocalProtocol, type LocalProtocolOptions } from './protocol';
import { createShellPrefs } from './shellPrefs';
import { createUiSoundPref } from './uiSoundPref';
import { registerUpdater } from './updater';
import { createMainWindow, loadExeIcon, registerWindowControls, restyleTitleBar, sendToWindows, type TitleBarOptions, type WindowOptions } from './window';

export { detectEdition, type DataDir, type DataDirOptions, type Edition, type MoveResult } from './dataDir';
export type { AppLog } from './appLog';
export type { BackendError, BackendOptions } from './backend';
export { forgeFinding, type GameLog, type GameLogLine, type LoadCheck, type LoadNote } from './loadCheck';
export type { UpdateCheck, UpdateNotice } from './updater';
export type { TitleBarOptions } from './window';

export interface ShellOptions {
  dataDir: DataDirOptions;
  /** The background process; its `args` are given the data folder and the folders it was moved out of. */
  backend: Omit<BackendOptions, 'args' | 'edition'> & { args: (data: { dataDir: string; formerDirs: string[] }) => string[] };
  aiControl: AiControlOptions;
  /** Squirrel feed folder URL (RELEASES and .nupkg). */
  updateFeed: string;
  /** The updater's events (update:progress / ready / none / failed), as every window gets them, for the main process. */
  onUpdateEvent?: (channel: string, ...args: unknown[]) => void;
  protocol?: LocalProtocolOptions;
  /** The installer is running the app once to make or remove shortcuts: the data folder is left alone. */
  installerRun?: boolean;
  /** Called before the data folder moves, with the background process already stopped (stop watchers and close open file handles). */
  beforeDataMove?: () => void | Promise<void>;
  /** Called after the data folder move finishes (whether it succeeded or failed), before the background process starts again. */
  afterDataMove?: () => void | Promise<void>;
  /** Predicate that checks whether an IPC sender URL may call privileged shell channels (backend, dialogs, data move, updates, shell open). Defaults to local file/dev/custom-protocol origins. */
  isTrustedSender?: (url: string, sender: WebContents) => boolean;
  /** Predicate for low-privilege app channels (`app:version`, `app:log`). Defaults to `isTrustedSender`. */
  isAppSender?: (url: string, sender: WebContents) => boolean;
}

function isLocalDevOrFile(url: string, allowLoopback: boolean, scheme?: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'file:') return true;
    if (scheme && parsed.protocol === `${scheme}:`) return true;
    if (allowLoopback && (parsed.protocol === 'http:' || parsed.protocol === 'https:') && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')) return true;
    return false;
  } catch {
    return false;
  }
}

/**
 * Sets up everything that has to happen before the app is ready (the debugging port, caches, the protocol's privileges, fault
 * logging) and returns the handles. `run` does the rest once the app is ready.
 */
export function createShell(options: ShellOptions) {
  const data = createDataDir(options.dataDir);
  const { edition } = data;
  const log = createAppLog(data.dataDir);
  const aiControlPort = enableAiControl(options.aiControl, log, data.dataDir());
  const aiControlOn = aiControlPort !== null;
  limitCaches(log);
  const handleProtocol = options.protocol ? registerLocalProtocol(options.protocol) : undefined;
  logProcessFaults(log);

  let win: BaseWindow | null = null;
  let contents: WebContents | null = null;
  let dialogs: ReturnType<typeof registerDialogs> | null = null;
  let quitting = false;
  // The backend is stopped on purpose while the data folder moves.
  let moving = false;
  let startedAt = 0;
  let crashes = 0;
  // The window can be gone while the app shuts down (the backend exits after it).
  const send = (channel: string, ...args: unknown[]) => {
    if (contents && !contents.isDestroyed()) contents.send(channel, ...args);
  };

  const backend = new Backend(
    { ...options.backend, edition, args: () => options.backend.args({ dataDir: data.dataDir(), formerDirs: data.formerDirs() }) },
    (event, payload) => send('backend:event', event, payload),
    (line) => send('backend:log', line),
    (code) => {
      send('backend:log', `backend exited (${code})`);
      if (quitting || moving) return;
      // Restart, but give up after repeated crashes right after start (shown to the user as "down").
      crashes = Date.now() - startedAt < 10_000 ? crashes + 1 : 0;
      if (crashes >= 3) return send('backend:status', 'down');
      send('backend:status', 'restarting');
      setTimeout(startBackend, 1000);
    },
  );
  const loadCheck = createLoadCheck((method, params) => backend.call(method, params), log);
  const prefs = createShellPrefs(data.dataDir, log);
  const uiSoundPref = createUiSoundPref(prefs);
  function startBackend() {
    startedAt = Date.now();
    // Ready only once the process exists; an exe that is missing never reports ready.
    backend.start(() => send('backend:status', 'ready'));
  }

  const senderUrl = (e: IpcMainInvokeEvent | IpcMainEvent) => e.senderFrame?.url || e.sender.getURL();
  const trustedSender = (e: IpcMainInvokeEvent | IpcMainEvent) => {
    const url = senderUrl(e);
    return options.isTrustedSender ? options.isTrustedSender(url, e.sender) : isLocalDevOrFile(url, edition === 'dev', options.protocol?.scheme);
  };
  const appSender = (e: IpcMainInvokeEvent | IpcMainEvent) => {
    const url = senderUrl(e);
    return options.isAppSender ? options.isAppSender(url, e.sender) : trustedSender(e);
  };
  const assertTrusted = (e: IpcMainInvokeEvent) => {
    if (!trustedSender(e)) {
      log('ipc-denied', { url: senderUrl(e) });
      throw new Error('Untrusted IPC sender');
    }
  };
  const assertApp = (e: IpcMainInvokeEvent) => {
    if (!appSender(e)) {
      log('ipc-denied', { url: senderUrl(e) });
      throw new Error('Untrusted IPC sender');
    }
  };

  /** Moves the data folder; the page saves first and reloads after a move (its open document and paths name the old folder). */
  async function moveDataDir(to: string): Promise<MoveResult | { ok: false; reason: 'dev' }> {
    if (edition === 'dev') return { ok: false, reason: 'dev' };
    if (moving) return { ok: false, reason: 'failed', detail: '数据文件夹正在移动中' };
    moving = true;
    try {
      await backend.stop();
      await options.beforeDataMove?.();
      const r = await data.moveData(to, true).catch((err: Error) => ({ ok: false as const, reason: 'failed' as const, detail: err.message }));
      log('data folder', { to, ...r });
      dialogs?.forget();
      uiSoundPref.forget();
      return r;
    } finally {
      moving = false;
      try {
        await options.afterDataMove?.();
      } catch (err) {
        log('data folder', { afterDataMove: err instanceof Error ? err.message : String(err) });
      }
      startBackend();
    }
  }

  function registerIpc() {
    // IPC turns a rejected plain object into "[object Object]", so backend errors travel as a value and preload rethrows them.
    ipcMain.handle('backend:call', (e, method: string, params: unknown) => {
      assertTrusted(e);
      return backend.call(method, params).then(
        (result) => ({ result }),
        (error: unknown) => ({ error }),
      );
    });
    ipcMain.handle('app:dataDir', (e) => {
      assertTrusted(e);
      return data.dataDir();
    });
    ipcMain.handle('app:edition', (e) => {
      assertTrusted(e);
      return edition;
    });
    ipcMain.handle('app:aiControl', (e) => {
      assertTrusted(e);
      return aiControlOn;
    });
    ipcMain.handle('app:version', (e) => {
      assertApp(e);
      return app.getVersion();
    });
    ipcMain.handle('uiSound:get', (e) => {
      assertApp(e);
      return uiSoundPref.get();
    });
    ipcMain.on('uiSound:getSync', (e) => {
      e.returnValue = appSender(e) ? uiSoundPref.get() : true;
    });
    ipcMain.handle('uiSound:set', (e, enabled: boolean) => {
      assertTrusted(e);
      const next = uiSoundPref.set(enabled);
      sendToWindows('uiSound:changed', next);
      return next;
    });
    ipcMain.handle('game:loadCheck', (e, profile: string, options?: { lines?: boolean }) => {
      assertTrusted(e);
      return loadCheck(profile, options);
    });
    ipcMain.on('app:log', (e, kind: string, detail: string) => {
      if (!appSender(e)) return;
      log(kind, detail);
    });
    dialogs = registerDialogs({ window: () => win, dataDir: data.dataDir, aiControlOn, log, assertSender: assertTrusted });
    ipcMain.handle('data:move', (e, to: string) => {
      assertTrusted(e);
      return moveDataDir(to);
    });
    // A folder opens in Explorer; a file is only shown in its folder, never launched.
    ipcMain.handle('shell:open', async (e, path: string) => {
      assertTrusted(e);
      if (isAbsolute(path) && (await stat(path).catch(() => null))?.isDirectory()) return electronShell.openPath(path);
      electronShell.showItemInFolder(path);
      return '';
    });
    ipcMain.handle('shell:show', (e, path: string) => {
      assertTrusted(e);
      electronShell.showItemInFolder(path);
    });
    registerWindowControls();
  }
  const {
    check: checkUpdate,
    download: downloadUpdate,
    install: installUpdate,
    wire: wireUpdater,
  } = registerUpdater({
    feed: options.updateFeed,
    edition,
    log: (m) => log('update', m),
    assertSender: assertTrusted,
    send: (channel, ...args) => {
      sendToWindows(channel, ...args);
      options.onUpdateEvent?.(channel, ...args);
    },
  });

  app.on('before-quit', () => {
    quitting = true;
    backend.stop();
  });
  app.on('window-all-closed', () => app.quit());

  return {
    edition,
    dataDir: data.dataDir,
    log,
    aiControlOn,
    /** The debugging port that is open (--ai-control, its environment variable or the app's setting), null when none. */
    aiControlPort,
    /** The update check of the page's `checkUpdate`, from the main process (the app's start-up check). */
    checkUpdate,
    /** The page's `downloadUpdate` / `restartToUpdate` from the main process; the promises give the downloaded version / reject with the failure (already logged). */
    downloadUpdate,
    installUpdate,
    send,
    /** A call to the background process from the main process (the renderer uses `call` of the preload bridge). */
    call: (method: string, params?: unknown) => backend.call(method, params),
    /** What BepInEx and the Forge packages said in a profile's game log since the program's last check (loadCheck.ts), the same as the page's `loadCheck`. */
    loadCheck,
    /** The last `count` lines of the program's own log. */
    appLogTail: (count: number) => appLogTail(data.dataDir(), count),
    /** The system's save dialog from the main process, the same one as the renderer's `saveDialog` (remembered folder, --ai-control
     *  preset); null on cancel. Only after `run` registered the IPC. */
    saveDialog: (defaultPath: string, filters: { name: string; extensions: string[] }[]): Promise<string | null> => {
      if (!dialogs) throw new Error('saveDialog before run');
      return dialogs.save(defaultPath, filters);
    },
    /** The system's open dialog from the main process, the same one as the renderer's `openDialog`; empty on cancel. */
    openDialog: (kind: 'folder' | 'files' | 'file', filters?: { name: string; extensions: string[] }[], purpose?: string): Promise<string[]> => {
      if (!dialogs) throw new Error('openDialog before run');
      return dialogs.open(kind, filters, purpose);
    },
    moveDataDir,
    /** Changes the main window's title bar while it is open. */
    setTitleBar: (change: Partial<Omit<TitleBarOptions, 'host'>>) => win && restyleTitleBar(win, change),
    /** The main window, null before `run` opened it. */
    window: () => win,
    /** The page in the main window, null before `run` opened it and after it closed. */
    contents: () => (contents && !contents.isDestroyed() ? contents : null),
    /** `<dataDir>/shell-prefs.json`. */
    prefs,
    /**
     * Once the app is ready: moves a legacy data folder, installs the protocol, registers the shell's IPC, then `registerIpc` (the
     * app's own), starts the background process and opens the main window.
     */
    run(setup: { registerIpc: () => void; window: WindowOptions }) {
      void app.whenReady().then(async () => {
        // Before anything writes into the data folder.
        if (!options.installerRun) await data.moveInstallData((line) => log('data folder', line));
        handleProtocol?.();
        registerIpc();
        setup.registerIpc();
        startBackend();
        await loadExeIcon();
        ({ window: win, contents } = createMainWindow(setup.window, aiControlOn, () => quitting, log));
        wireUpdater();
      });
    },
  };
}

export type Shell = ReturnType<typeof createShell>;
