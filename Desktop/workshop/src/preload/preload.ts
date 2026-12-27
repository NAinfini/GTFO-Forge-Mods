import { ipcRenderer } from 'electron';
import { exposeHostBridge, mountWindowChrome, shellBridge, subscribe } from '../../../shell/preload';
import type { ForgeHost, GameLogView, GameNotes, InstallResult, ReloadProfile, ReportMaterials, WorkFiles, WorkshopAccount } from '../../../../Web/src/shared/desktop-host';

// window.forgeHost: the shell's methods (backend calls, data folder, dialogs, updates, log) plus the workshop's own. The website's pages
// read the part typed in Web/src/shared/desktop-host.ts (ForgeHost); the settings window uses the rest. window.forge stays the page
// commands' (the shell refuses that name).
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

export type LastReload = {
  request: string;
  status: 'committed' | 'refused' | 'failed' | 'leaving';
  code: string;
  detail: string;
  generation?: number;
  written?: string;
  rejoin: { state: string; level: string; detail: string };
};
export interface WorkshopSettingsView {
  site: string;
  profile: string | null;
  dataDir: string;
  cacheDir: string;
  /** Who the page is signed in as (its site session). */
  account: WorkshopAccount;
  edition: 'dev' | 'installed' | 'portable';
  /** The theme of the website's page in the main window. */
  theme: 'dark' | 'light';
  /** The settings switch for the local AI port (takes effect at the next start), the port in use (or the one it will use) and whether it is open now. */
  aiControl: boolean;
  aiPort: number;
  aiRunning: boolean;
  /** The first-run guide is done. */
  onboarded: boolean;
}

const api = {
  ...shellBridge(),
  works,
  install: (archive: Uint8Array, filename: string, profile: string, dependencies?: readonly string[]): Promise<InstallResult> =>
    ipcRenderer.invoke('host:install', archive, filename, profile, dependencies),
  saveFile: (archive: Uint8Array, filename: string, ask: boolean): Promise<string | null> => ipcRenderer.invoke('host:saveFile', archive, filename, ask),
  reloadProfiles: (): Promise<{ profile: string | null; profiles: ReloadProfile[] }> => ipcRenderer.invoke('host:reloadProfiles'),
  settings: (): Promise<WorkshopSettingsView> => ipcRenderer.invoke('settings:get'),
  setSettings: (change: { site?: string; profile?: string | null; aiControl?: boolean; onboarded?: boolean }): Promise<void> => ipcRenderer.invoke('settings:set', change),
  /** The install the user started found nothing newer (the shell's update events). */
  onUpdateNone: (cb: () => void) => subscribe('update:none', cb),
  /** Quits and starts the program again (a setting that is read at start). */
  relaunch: (): Promise<void> => ipcRenderer.invoke('app:relaunch'),
  /** The game's latest answer to a reload request in the chosen profile (BepInEx/forge-reload/result.json), or null. */
  lastReload: (): Promise<LastReload | null> => ipcRenderer.invoke('reload:last'),
  gameLog: (): Promise<GameLogView> => ipcRenderer.invoke('host:gameLog'),
  reportMaterials: (): Promise<ReportMaterials> => ipcRenderer.invoke('host:reportMaterials'),
  onGameNotes: (cb: (notes: GameNotes) => void) => subscribe('game:notes', cb),
  openSettings: (): Promise<void> => ipcRenderer.invoke('settings:open'),
  cacheSize: (): Promise<{ bytes: number; files: number }> => ipcRenderer.invoke('cache:size'),
  clearCache: (): Promise<void> => ipcRenderer.invoke('cache:clear'),
  accountChanged: (account: WorkshopAccount) => ipcRenderer.send('account:changed', account),
  /** The page signed in or out (the settings window follows it). */
  onAccount: (cb: (account: WorkshopAccount) => void) => subscribe('account:changed', cb),
} satisfies ForgeHost & Record<string, unknown>;

export type WorkshopHost = typeof api;
exposeHostBridge('forgeHost', api);
mountWindowChrome();
