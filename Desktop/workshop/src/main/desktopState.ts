// What the settings page (and the page's AI commands) read and change outside the page: the game profile and its Forge packages, the
// offline packs, the connection, the command line's permission, the data folder and the update (FORGE-FRAMEWORK §3.7 「设置只有一份」).
// Each value has one owner: workshop-settings.json (settings.ts), the backend, the offline packs or the updater; nothing is kept here
// but the update's progress. Every change tells the page (`desktop:event`), so an open settings page never shows an old value.
import { existsSync } from 'node:fs';
import { app, ipcMain, shell as electronShell, type IpcMainInvokeEvent } from 'electron';
import type { DesktopEvent, DesktopFolder, DesktopState, OfflinePackAction, ReloadProfile, UpdateState } from '../../../../Web/src/shared/desktop-host';
import type { Shell } from '../../../shell/index';
import { canRepair, missingDependencies, packageState, profileReady, type ProfileInfo } from '../profile-state';
import type { OfflinePackProgress, OfflinePacks } from './resource-store/offlinePacks';
import type { ResourceStore } from './resource-store/resourceStore';
import type { Settings } from './settings';
import type { Word } from './words';

export interface DesktopStateOptions {
  shell: Shell;
  settings: Settings;
  offlinePacks: OfflinePacks;
  store: ResourceStore;
  /** The downloaded resources' folder. */
  cacheDir: () => string;
  /** The profiles on this computer, each with whether a game runs from it. */
  profiles: () => Promise<ReloadProfile[]>;
  /** Whether a game runs from this profile. */
  runsFrom: (profile: string) => Promise<boolean>;
  command: () => { path: string; instructions: string };
  say: (word: Word, params?: Record<string, string | number>) => string;
}

const reason = (e: unknown) => (e as { message?: string }).message ?? String(e);

export function createDesktopState({ shell, settings, offlinePacks, store, cacheDir, profiles, runsFrom, command, say }: DesktopStateOptions) {
  const tell = (event: DesktopEvent) => shell.send('desktop:event', event);
  /** Only what changed: reading everything again scans the mod managers' folders, which takes a second or two. */
  const changed = (change: Partial<DesktopState>) => tell({ kind: 'state', change });
  const packErrors = new Map<string, string>();
  /** What the last read of the site's list of packs said. */
  let listError: string | null = null;

  async function readProfile(): Promise<DesktopState['profile']> {
    const path = settings.read().profile;
    if (!path) return null;
    try {
      const [info, running] = await Promise.all([shell.call('profiles.get', { path }) as Promise<ProfileInfo>, runsFrom(path)]);
      return {
        name: info.name,
        path: info.path,
        running,
        ready: profileReady(info, shell.edition),
        canRepair: canRepair(info),
        hasBepInEx: info.hasBepInEx,
        hasForge: !!info.pluginVersion,
        packages: (info.packages ?? []).map((p) => ({ name: p.name, version: p.version, shipped: p.shipped, state: packageState(p, shell.edition) })),
        dependencies: (info.dependencies ?? []).map((d) => ({ name: d.name, package: d.package, version: d.packageVersion ?? d.version, ok: d.ok, optional: d.optional })),
        missing: [...(info.hasBepInEx ? [] : ['BepInExPack_GTFO']), ...missingDependencies(info).map((d) => d.package)],
      };
    } catch (e) {
      return { unavailable: reason(e) };
    }
  }

  async function readPacks(remote: boolean): Promise<Pick<DesktopState, 'offlinePacks' | 'listError'>> {
    const offline = settings.read().offlineMode;
    const { packs, remoteError } = await offlinePacks.status({ fetchRemote: remote && !offline });
    if (offline) listError = null;
    else if (remote) listError = remoteError;
    return {
      offlinePacks: packs.map((p) => ({
        id: p.id,
        installed: p.installed,
        installedBytes: p.installedBytes,
        installedEntries: p.installedEntries,
        updateAvailable: p.updateAvailable,
        otherBuild: p.otherBuild,
        downloadBytes: p.remoteBytes,
        partialBytes: p.partialBytes,
        active: p.active && progress(p.active),
        lastError: packErrors.get(p.id),
      })),
      listError,
    };
  }
  const progress = (p: OfflinePackProgress) => ({ phase: p.phase, received: p.received, total: p.total, bytesPerSecond: p.speedBytesPerSec });
  const profileChanged = async () => changed({ profile: await readProfile() });
  const packsChanged = async () => changed(await readPacks(false));

  /** The profiles the page was last given: choosing one of them needs no second scan. */
  let listed = new Set<string>();
  async function readList(): Promise<ReloadProfile[]> {
    const list = await profiles();
    listed = new Set(list.map((p) => p.path));
    return list;
  }

  async function state(remote: boolean): Promise<DesktopState> {
    const [list, profile] = await Promise.all([readList(), readProfile(), readPacks(remote)]);
    // Read again last: the scan takes a second or two, and what changed meanwhile was already told to the page.
    const packs = await readPacks(false);
    const { site, offlineMode, aiControl, onboarded } = settings.read();
    const { path: aiCommand, instructions: aiInstructions } = command();
    return {
      version: app.getVersion(),
      edition: shell.edition,
      onboarded,
      site,
      offlineMode,
      aiControl,
      aiCommand,
      aiInstructions,
      folders: { data: shell.dataDir(), cache: cacheDir(), packs: offlinePacks.dir() },
      profiles: list,
      profile,
      ...packs,
    };
  }

  /** The chosen profile; null when none is chosen or its folder is gone. */
  function chosenProfile(): string | null {
    const { profile } = settings.read();
    return profile && existsSync(profile) ? profile : null;
  }
  async function chooseProfile(path: string): Promise<void> {
    if (!listed.has(path)) await readList();
    if (!listed.has(path)) throw new Error(say('host.unknownProfile'));
    settings.write({ profile: path });
    await profileChanged();
  }
  /** The author picks a folder; false when cancelled. */
  async function addProfile(): Promise<boolean> {
    const [path] = await shell.openDialog('folder', undefined, 'profile');
    if (!path) return false;
    await shell.call('profiles.add', { path }).catch((e: unknown) => Promise.reject(new Error(reason(e))));
    settings.write({ profile: path });
    changed({ profiles: await readList(), profile: await readProfile() });
    return true;
  }
  async function repairProfile(): Promise<void> {
    const { profile } = settings.read();
    if (!profile) throw new Error(say('host.noProfile'));
    try {
      await shell.call('plugin.install', { profile });
    } catch (e) {
      throw new Error((e as { code?: string }).code === 'game-running' ? say('host.gameRunning') : reason(e));
    } finally {
      await profileChanged();
    }
  }

  /** Back online, the page asks the site for the list again (desktopState(true)). */
  function setOfflineMode(on: boolean): void {
    settings.write({ offlineMode: on });
    changed({ offlineMode: on });
  }
  function setSite(site: string): void {
    settings.write({ site });
    changed({ site: settings.read().site });
  }
  /** Using the switch answers the command line's question too. */
  function setAiControl(on: boolean): void {
    settings.write({ aiControl: on, aiAsked: true });
    changed({ aiControl: on });
  }
  function finishWelcome(): void {
    settings.write({ onboarded: true });
    changed({ onboarded: true });
  }

  async function offlinePack(id: string, action: OfflinePackAction): Promise<void> {
    if (!(await offlinePacks.status({ fetchRemote: false })).packs.some((p) => p.id === id)) throw new Error(say('host.unknownPack', { id }));
    if (action === 'pause') offlinePacks.cancel(id);
    else if (action === 'delete') await offlinePacks.remove(id);
    else if (action === 'discard') await offlinePacks.discardPart(id);
    else {
      if (settings.read().offlineMode) throw new Error(say('host.offlineMode'));
      packErrors.delete(id);
      // The page does not wait for a download of gigabytes: its progress and its end arrive as events.
      void offlinePacks.download(id).catch((e: unknown) => {
        packErrors.set(id, reason(e));
        shell.log('offline', { id, e });
        void packsChanged();
      });
    }
    await packsChanged();
  }
  /** The author picks a .forgepack; false when cancelled. */
  async function importOfflinePack(): Promise<boolean> {
    const [file] = await shell.openDialog('file', [{ name: say('host.packFile'), extensions: ['forgepack'] }], 'offline-pack');
    if (!file) return false;
    await offlinePacks.importLocal(file).finally(packsChanged);
    return true;
  }

  function openFolder(folder: DesktopFolder): void {
    const path = { data: shell.dataDir(), cache: cacheDir(), packs: offlinePacks.dir() }[folder];
    if (path) void electronShell.openPath(path);
  }
  /** The author picks the new folder; null when cancelled. The page reloads after a move: its works and settings are the new folder's. */
  async function moveDataFolder() {
    const [to] = await shell.openDialog('folder', undefined, 'data');
    return to ? shell.moveDataDir(to) : null;
  }

  // ---- update: one state for the start-up question and the settings page; downloading and installing are two clicks of the author ----

  let update: UpdateState = { phase: 'idle' };
  function setUpdate(next: UpdateState): UpdateState {
    update = next;
    tell({ kind: 'update', update });
    return next;
  }
  async function checkUpdate(): Promise<UpdateState> {
    if (update.phase === 'downloading' || update.phase === 'checking') return update;
    setUpdate({ phase: 'checking' });
    const found = await shell.checkUpdate();
    if (found.state === 'staged') return setUpdate({ phase: 'ready', version: found.version });
    if (found.state === 'available' || found.state === 'portable') return setUpdate({ phase: found.state, version: found.version, notice: found.notice });
    return setUpdate({ phase: found.state });
  }
  function downloadUpdate(): void {
    if (update.phase !== 'available') return;
    setUpdate({ phase: 'downloading', version: update.version, received: 0, total: 0 });
    void shell.downloadUpdate().then(
      (version) => setUpdate({ phase: 'ready', version }),
      () => setUpdate({ phase: 'error' }),
    );
  }
  /** Restarts into the downloaded version; rejects when Squirrel cannot install it (it stays downloaded). */
  const installUpdate = (): Promise<void> =>
    shell.installUpdate().catch((e: unknown) => {
      shell.log('update', `install failed: ${reason(e)}`);
      throw new Error(say('host.installFailed'));
    });

  function registerIpc(assertSite: (e: IpcMainInvokeEvent) => void): void {
    const handle = <A extends unknown[]>(channel: string, run: (...args: A) => unknown) =>
      ipcMain.handle(channel, (e, ...args) => {
        assertSite(e);
        return run(...(args as A));
      });
    handle('desktop:state', (remote?: boolean) => state(remote !== false));
    handle('desktop:chosenProfile', chosenProfile);
    handle('desktop:chooseProfile', chooseProfile);
    handle('desktop:addProfile', addProfile);
    handle('desktop:repairProfile', repairProfile);
    handle('desktop:setOfflineMode', (on: boolean) => setOfflineMode(on === true));
    handle('desktop:setSite', setSite);
    handle('desktop:setAiControl', (on: boolean) => setAiControl(on === true));
    handle('desktop:finishWelcome', finishWelcome);
    handle('desktop:offlinePack', offlinePack);
    handle('desktop:importOfflinePack', importOfflinePack);
    handle('desktop:cacheSize', () => store.size());
    handle('desktop:clearCache', () => store.clear());
    handle('desktop:openFolder', openFolder);
    handle('desktop:moveDataFolder', moveDataFolder);
    handle('desktop:updateState', () => update);
    handle('desktop:checkUpdate', checkUpdate);
    handle('desktop:downloadUpdate', downloadUpdate);
    handle('desktop:installUpdate', installUpdate);
  }

  return {
    registerIpc,
    changed,
    checkUpdate,
    /** The offline packs' own progress events. */
    packProgress(event: OfflinePackProgress | { id: string; phase: 'done' | 'cancelled' | 'error'; message?: string }): void {
      if ('received' in event) return tell({ kind: 'pack', id: event.id, active: progress(event) });
      tell({ kind: 'pack', id: event.id, active: null, end: event.phase });
      void packsChanged();
    },
    cacheChanged: () => tell({ kind: 'cache' }),
    /** The updater's events while a download runs. */
    updateEvent(channel: string, received: unknown, total: unknown): void {
      if (channel === 'update:progress' && update.phase === 'downloading' && typeof received === 'number' && received >= 0 && typeof total === 'number') setUpdate({ ...update, received, total });
    },
  };
}
