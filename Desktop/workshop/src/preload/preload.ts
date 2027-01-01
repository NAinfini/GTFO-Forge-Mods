import { ipcRenderer } from 'electron';
import { exposeHostBridge, mountWindowChrome, subscribe } from '../../../shell/preload';
import type { DesktopEvent, ForgeHost, GameNotes, PageSettings, SettingsSection, WorkFiles, WorkIdentities, WorkRecycle } from '../../../../Web/src/shared/desktop-host';

// window.forgeHost for the workshop's page (forge-app://site) alone: exactly the ForgeHost contract of Web/src/shared/desktop-host.ts. Any
// other origin (a sign-in provider) gets no bridge. window.forge stays the website's page commands (the shell refuses that name).
const works: WorkFiles = {
  list: (kind) => ipcRenderer.invoke('works:list', kind),
  readAll: (kind) => ipcRenderer.invoke('works:readAll', kind),
  commit: (commit) => ipcRenderer.invoke('works:commit', commit),
  read: (kind, id) => ipcRenderer.invoke('works:read', kind, id),
  raw: (kind, id) => ipcRenderer.invoke('works:raw', kind, id),
  write: (kind, id, base, name, card, text) => ipcRenderer.invoke('works:write', kind, id, base, name, card, text),
  remove: (kind, id, base) => ipcRenderer.invoke('works:remove', kind, id, base),
  restoreRaw: (kind, raw, name) => ipcRenderer.invoke('works:restoreRaw', kind, raw, name),
};

// Synchronous: the editors read an identity while rendering. The main process answers a refusal as data, thrown here.
const identity = <T>(op: string, ...args: unknown[]): T => {
  const reply = ipcRenderer.sendSync('identity', op, ...args) as { ok: true; value: T } | { ok: false; message: string };
  if (!reply.ok) throw new Error(reply.message);
  return reply.value;
};
const identities: WorkIdentities = {
  get: (owner, key) => identity('get', owner, key),
  set: (owner, key, value) => identity('set', owner, key, value),
  remove: (owner, key) => identity('remove', owner, key),
  entries: () => identity('entries'),
};
const recycle: WorkRecycle = {
  list: () => ipcRenderer.invoke('recycle:list'),
  put: (row) => ipcRenderer.invoke('recycle:put', row),
  remove: (trashId) => ipcRenderer.invoke('recycle:remove', trashId),
  purge: (trashId) => ipcRenderer.invoke('recycle:purge', trashId),
};

// The page's settings are read once for this document and kept here; the page is the only one that changes them.
const pageSettings = (): PageSettings => {
  const held = ipcRenderer.sendSync('settings:page') as Record<string, string>;
  const setItem = (name: string, value: string) => {
    const reply = ipcRenderer.sendSync('settings:setPage', name, value) as { ok: true } | { ok: false; message: string };
    if (!reply.ok) throw new Error(reply.message);
    held[name] = value;
  };
  // Versions up to 1.0.x kept them in the page's own storage: they move into the file once.
  for (const name of ['infini-gtfo-theme', 'infini-gtfo-language', 'gtfo-forge-preferences']) {
    const old = localStorage.getItem(name);
    if (old === null) continue;
    try {
      if (!(name in held)) setItem(name, old);
      localStorage.removeItem(name);
    } catch (e) {
      ipcRenderer.send('app:log', 'settings', `${name} stays in the page's storage: ${(e as Error).message}`);
    }
  }
  return { getItem: (name) => held[name] ?? null, setItem };
};

// Electron puts the channel's name in front of what the main process said; the page shows the message as it is.
const ask = <T>(channel: string, ...args: unknown[]): Promise<T> =>
  ipcRenderer.invoke(channel, ...args).catch((e: unknown) => {
    throw new Error(((e as { message?: string })?.message ?? String(e)).replace(/^Error invoking remote method '[^']+': (?:Error: )?/, ''));
  });

let wantedSection: SettingsSection | null = null;
let openSettings: ((section: SettingsSection) => void) | null = null;
ipcRenderer.on('settings:open', (_e, section: SettingsSection) => {
  if (openSettings) openSettings(section);
  else wantedSection = section;
});

const host = (): ForgeHost => ({
  works,
  identities,
  recycle,
  settings: pageSettings(),
  install: (archive, filename, dependencies) => ask('host:install', archive, filename, dependencies),
  saveFile: (archive, filename, askWhere, to) => ask('host:saveFile', archive, filename, askWhere, to),
  desktopState: (remote) => ask('desktop:state', remote),
  chosenProfile: () => ask('desktop:chosenProfile'),
  chooseProfile: (path) => ask('desktop:chooseProfile', path),
  addProfile: () => ask('desktop:addProfile'),
  repairProfile: () => ask('desktop:repairProfile'),
  setOfflineMode: (on) => ask('desktop:setOfflineMode', on),
  setSite: (origin) => ask('desktop:setSite', origin),
  setAiControl: (on) => ask('desktop:setAiControl', on),
  finishWelcome: () => ask('desktop:finishWelcome'),
  offlinePack: (id, action) => ask('desktop:offlinePack', id, action),
  importOfflinePack: () => ask('desktop:importOfflinePack'),
  cacheSize: () => ask('desktop:cacheSize'),
  clearCache: () => ask('desktop:clearCache'),
  openFolder: (folder) => ask('desktop:openFolder', folder),
  moveDataFolder: () => ask('desktop:moveDataFolder'),
  updateState: () => ask('desktop:updateState'),
  checkUpdate: () => ask('desktop:checkUpdate'),
  downloadUpdate: () => ask('desktop:downloadUpdate'),
  installUpdate: () => ask('desktop:installUpdate'),
  onDesktopEvent: (cb) => subscribe<[DesktopEvent]>('desktop:event', cb),
  onOpenSettings: (cb) => {
    openSettings = cb;
    if (wantedSection) cb(wantedSection);
    wantedSection = null;
    return () => {
      if (openSettings === cb) openSettings = null;
    };
  },
  trialPackages: (profile) => ask('host:trialPackages', profile),
  removeTrialPackages: (profile, packages) => ask('host:removeTrialPackages', profile, packages),
  lastReload: () => ask('reload:last'),
  appLog: (kind, detail) => ipcRenderer.send('app:log', kind, detail),
  version: () => ask('app:version'),
  gameLog: () => ask('host:gameLog'),
  reportMaterials: () => ask('host:reportMaterials'),
  onGameNotes: (cb) => subscribe<[GameNotes]>('game:notes', cb),
});

const href = typeof location === 'object' ? location.href : '';
if (href === 'forge-app://site' || href.startsWith('forge-app://site/')) exposeHostBridge('forgeHost', host());
mountWindowChrome();
