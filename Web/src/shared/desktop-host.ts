// The local map workshop's host bridge (`window.forgeHost`, FORGE-FRAMEWORK §3.7), as the website's pages see it. The workshop's preload
// (Desktop/workshop/src/preload/preload.ts) implements this type; the website only reads it, and only when it runs inside the workshop.
// `window.forge` stays the page commands' (U-DESIGN).

import type {InstalledTrialPackage, TrialRemoval} from '../forge/map/trial-package.ts';

/** One saved work file, read without parsing the work: the header the workshop wrote (or why the file cannot be read). */
export interface WorkFileRow {
    id: string;
    name: string;
    updatedAt: number;
    /** SHA-256 of the whole file: the base a later write is compared against, so an outside edit is a conflict, not lost. */
    hash: string;
    bytes: number;
    /** What the library card shows, written with the work. */
    card?: Record<string, unknown>;
    /** Why the file is not a readable work file (it is still listed, by its file name). */
    error?: string;
}

export type WorkWriteResult = {ok: true; hash: string; updatedAt: number} | {ok: false; code: 'DOCUMENT_CONFLICT'};

/** One file of a kind with its stored document bytes (`text`), or why it holds none (`error`). */
export interface WorkFileText {
    id: string;
    hash: string;
    text?: string;
    error?: string;
}
/** One file a commit writes or removes. `base` is the file's hash as the caller last read it (null: no file had this id); a base
 *  that no longer matches fails the whole commit. Without `base` the change is a blind write. A removed file goes to the system
 *  Recycle Bin unless `trash` is false (internal rows nobody opens as a work). */
export type WorkChange =
    | {kind: string; id: string; base?: string | null; name: string; card: Record<string, unknown>; text: string}
    | {kind: string; id: string; base?: string | null; remove: true; trash?: boolean};
export interface WorkCommit {
    changes: WorkChange[];
    /** Files the caller read and did not change: still exactly these hashes (null: still absent), or the commit fails. */
    reads: {kind: string; id: string; hash: string | null}[];
}
export type WorkCommitResult = {ok: true; results: {hash: string; updatedAt: number}[]} | {ok: false; code: 'DOCUMENT_CONFLICT'; detail: string};

export interface WorkFiles {
    list(kind: string): Promise<WorkFileRow[]>;
    /** Every file of the kind with its document bytes, unreadable ones included. */
    readAll(kind: string): Promise<WorkFileText[]>;
    /** All changes or none: every base and read is compared first, then the files are replaced together. */
    commit(commit: WorkCommit): Promise<WorkCommitResult>;
    /** The work's stored document bytes exactly as written, with the file's hash; null when no file has this id. `text` is missing
     *  when the file holds no readable document. */
    read(kind: string, id: string): Promise<{hash: string; text?: string; error?: string} | null>;
    /** The whole file as it is (an unreadable work goes to the recycle bin as these bytes). */
    raw(kind: string, id: string): Promise<{hash: string; raw: string; name: string} | null>;
    /** Writes the work only while its file is still `base` (null: no file has this id yet). A changed name renames the file. */
    write(kind: string, id: string, base: string | null, name: string, card: Record<string, unknown>, text: string): Promise<WorkWriteResult>;
    /** Moves the work's file to the system Recycle Bin, only while it is still `base`. */
    remove(kind: string, id: string, base: string | null): Promise<WorkWriteResult>;
    /** Puts a file `raw` returned back under the name it had (a free name when that one is taken). */
    restoreRaw(kind: string, raw: string, name: string): Promise<void>;
}

/** One admission refusal of an installed package as the running game read it (layer content / plan / map, the rows of the offline
 *  package admission). */
export interface ReloadRejection {
    layer: string;
    document: string;
    path: string;
    code: string;
    detail: string;
    /** The author's own id of the refused row as the sidecar wrote it (kind prefix included), when the refusal is about one row. */
    authorId?: string;
}

/** One package the reload request named: the record digest the game read, whether it is the one this install wrote, its refusals. */
export interface ReloadPackage {
    package: string;
    record: string;
    matches: boolean;
    rejections: ReloadRejection[];
}

/** What the running game did with the installed export (FORGE-FRAMEWORK §3.2 I-RELOAD): took it as its next content generation, refused
 *  it with a code (it stays on its current content), or there was no game to ask (it loads the export at its next start). A game in a
 *  level first goes back to its lobby; the outcome is its answer after that. */
export type ReloadOutcome =
    | {state: 'committed'; generation: number; digest: string; rejoin: {state: string; level: string; detail: string}; packages: ReloadPackage[]}
    | {state: 'refused'; code: string; detail: string; participant?: string; packages: ReloadPackage[]}
    | {state: 'no-game'; reason: 'not-running' | 'no-answer' | 'hand-off-failed'; detail: string};

/** What the workshop did with the Forge packages it ships during a direct reload (the same check and install
 *  as the settings page's one-click repair): already as shipped, installed now, not installed (the game holds the files open: the
 *  reason in `detail`), or nothing shipped to install from (a development run uses the profile's own copies). */
export type ForgePackagesState = 'current' | 'installed' | 'not-installed' | 'not-shipped';

type InstalledPackage = {ok: true; package: string; profile: string; replaced: boolean};

export type InstallResult =
    | (InstalledPackage & {nativeOnly: true})
    | (InstalledPackage & {nativeOnly: false; forge: ForgePackagesState; forgeDetail?: string; reload: ReloadOutcome | null})
    /** `detail`: what the refusal is about when the page words it itself (mtfo-root-conflict: the folder in the way). */
    | {ok: false; code: string; message: string; detail?: string; saved?: string};

/** One game profile a direct reload can install into, and whether a game runs from it now. */
export interface ReloadProfile {
    name: string;
    path: string;
    running: boolean;
}

/** One kept line of the game's BepInEx/LogOutput.log: every Fatal, Error and Warning line and every line of a Forge source. */
export interface GameLogLine {
    level: string;
    source: string;
    text: string;
}
/** The chosen profile's game log as the workshop's backend reads it (plugin.gameLog), with BepInEx's verdicts on the Forge packages
 *  (plugin.loadCheck); `stale` when the log was written before the last change of the profile's plugins. */
export type GameLogView =
    | {profile: null; reason: 'no-profile'}
    | {
          profile: string;
          log: string;
          exists: boolean;
          written: string | null;
          changed: string | null;
          stale: boolean;
          lines: GameLogLine[];
          verdicts: {code: string; detail: string}[];
      };
/** What the workshop told the page after an export into a profile or a hot reload: BepInEx's refusals of the Forge packages and the
 *  Forge lines that failed, refused or skipped something, each once per run (Desktop/shell/loadCheck.ts). */
export interface GameNotes {
    profile: string;
    notes: {code: string; args: Record<string, string>; detail: string}[];
    lines: GameLogLine[];
}
/** A value the workshop could not read, and why. */
export type Unavailable = {unavailable: string};
/** What a problem report carries from the workshop's side, already redacted there (paths, Steam IDs, the computer's user name, e-mail). */
export interface ReportMaterials {
    workshop: {version: string; edition: string};
    profile: string | null;
    mods: {plugins: string; mods: {guid: string; name: string; version: string; path: string; sha256: string}[]} | Unavailable;
    appLog: {file: string; lines: string[]};
    gameLog: GameLogView | Unavailable;
}

/** The sections of the settings page the workshop's own menu and dialogs open (`/settings#settings-<section>`). */
export type SettingsSection = 'profile' | 'interface' | 'offline' | 'update';

/** The page's own settings (theme, language, preferences) in the workshop's settings file, by the names they have in the browser's
 *  storage (settings-storage.ts). Synchronous, so the first paint already has them. A refused write throws. */
export interface PageSettings {
    getItem(name: string): string | null;
    setItem(name: string, value: string): void;
}

/** One Forge package of a game profile. current: as this workshop ships it; newer: the profile has a later version, which stays; own:
 *  a development run ships none and uses the profile's copy; differs / missing: the repair installs the shipped one. */
export interface ProfilePackage {
    name: string;
    version: string | null;
    shipped: string | null;
    state: 'current' | 'newer' | 'own' | 'differs' | 'missing';
}
export interface ProfileDependency {
    name: string;
    /** Its name in the mod manager. */
    package: string;
    version: string | null;
    ok: boolean;
    optional: boolean;
}
/** The chosen game profile, checked. `missing`: what the mod manager has to install (the repair cannot). */
export interface ChosenProfile {
    name: string;
    path: string;
    running: boolean;
    ready: boolean;
    canRepair: boolean;
    hasBepInEx: boolean;
    /** ForgeEngine is in the profile; without it the profile plays pure MTFO works only. */
    hasForge: boolean;
    packages: ProfilePackage[];
    dependencies: ProfileDependency[];
    missing: string[];
}
export interface PackProgress {
    phase: string;
    received: number;
    total: number;
    bytesPerSecond?: number;
}
export interface OfflinePackState {
    id: string;
    installed: boolean;
    installedBytes: number;
    installedEntries: number;
    updateAvailable: boolean;
    /** Not of the build the installed base pack belongs to: files that changed between the two are missing offline. */
    otherBuild: boolean;
    /** Size of the download; null while the list was not read (offline, or `listError`). */
    downloadBytes: number | null;
    /** Bytes of an unfinished download kept on this computer; a new download goes on from there. */
    partialBytes: number;
    active: PackProgress | null;
    /** Why the last download did not finish. */
    lastError?: string;
}
/** Starts (or goes on with) a download and returns at once; stops it keeping what arrived; drops what arrived; deletes the installed pack. */
export type OfflinePackAction = 'download' | 'pause' | 'discard' | 'delete';
export type DesktopFolder = 'data' | 'cache' | 'packs';
/** What the settings page shows of the workshop, for the page and its commands alike. */
export interface DesktopState {
    version: string;
    edition: 'dev' | 'installed' | 'portable';
    /** The first-run step of the settings page is done. */
    onboarded: boolean;
    /** The website the pages take their data, models and account from. */
    site: string;
    offlineMode: boolean;
    /** The author allows the command line; the command's path and the text to give an AI. */
    aiControl: boolean;
    aiCommand: string;
    aiInstructions: string;
    folders: Record<DesktopFolder, string>;
    profile: ChosenProfile | Unavailable | null;
    profiles: ReloadProfile[];
    offlinePacks: OfflinePackState[];
    /** Why the list of packs could not be read from the site. */
    listError: string | null;
}
export type UpdateState =
    | {phase: 'idle' | 'checking' | 'latest' | 'error' | 'dev'}
    | {phase: 'available' | 'portable'; version: string; notice?: {message: string; detail?: string}}
    | {phase: 'downloading'; version: string; received: number; total: number}
    | {phase: 'ready'; version: string};
/** Something the settings page shows changed, whoever changed it. `state`: the fields of DesktopState that did. */
export type DesktopEvent =
    | {kind: 'state'; change: Partial<DesktopState>}
    | {kind: 'pack'; id: string; active: PackProgress | null; end?: 'done' | 'cancelled' | 'error'}
    /** The downloaded resources take another size now (`cacheSize`). */
    | {kind: 'cache'}
    | {kind: 'update'; update: UpdateState};
export type DataMove =
    | {ok: true; adopted?: boolean; leftover?: string}
    | {ok: false; reason: 'dev' | 'same' | 'nested' | 'notEmpty' | 'failed'; detail?: string};

/** A work's content-package identity, held in the work's own file. Synchronous: the editors build their export draft while
 *  rendering, so every call names the work and only that file is looked at. A refused write throws. */
export interface WorkIdentities {
    get(owner: {kind: string; id: string}, key: string): string | null;
    /** false: no file holds this work yet (not saved); the value is kept until its first write. */
    set(owner: {kind: string; id: string}, key: string, value: string): boolean;
    remove(owner: {kind: string; id: string}, key: string): void;
    /** Every work's identities: a package name belongs to one work. */
    entries(): [key: string, value: string][];
}

/** One row of the workshop's recycle area (<data>/recycle). `payload` is the deleted content as work-file JSON. */
export interface RecycleRow {
    trashId: string;
    kind: string;
    workId: string;
    name: string;
    deletedAt: number;
    payload: string;
}

/** The workshop's one recycle area. A deleted work file moves in beside its row, so a delete leaves exactly one copy. */
export interface WorkRecycle {
    list(): Promise<RecycleRow[]>;
    put(row: RecycleRow): Promise<void>;
    /** The row's content is back in the works, or the delete never happened. */
    remove(trashId: string): Promise<void>;
    /** Out of the recycle area for good: into the system's Recycle Bin. */
    purge(trashId: string): Promise<void>;
}

export interface ForgeHost {
    works: WorkFiles;
    identities: WorkIdentities;
    recycle: WorkRecycle;
    settings: PageSettings;
    /** Installs the export in the chosen profile and hands Forge content to a running game. */
    install(archive: Uint8Array, filename: string, dependencies?: readonly string[]): Promise<InstallResult>;
    /** Saves an exported package or backup where the author picks in the system's save dialog (the path, or null when cancelled); without
     *  `ask` (a page command) no dialog: to `to` (a file, or a folder that exists or ends with a slash; never over a file already there), else into
     *  the workshop's exports folder. */
    saveFile(archive: Uint8Array, filename: string, ask: boolean, to?: string): Promise<string | null>;
    /** Everything the settings page shows of the workshop. `remote` false: the offline packs' list is not read from the site again. */
    desktopState(remote?: boolean): Promise<DesktopState>;
    /** The path of the chosen profile; null when none is chosen or its folder is gone. */
    chosenProfile(): Promise<string | null>;
    /** Chooses one of `desktopState().profiles` (any other folder is refused); exports, the game log and the reload follow it. */
    chooseProfile(path: string): Promise<void>;
    /** The author picks a profile's folder in the system's dialog, which is then the chosen one; false when cancelled. */
    addProfile(): Promise<boolean>;
    /** The one-click repair: installs the Forge packages the workshop ships into the chosen profile. */
    repairProfile(): Promise<void>;
    setOfflineMode(on: boolean): Promise<void>;
    setSite(origin: string): Promise<void>;
    setAiControl(on: boolean): Promise<void>;
    finishWelcome(): Promise<void>;
    offlinePack(id: string, action: OfflinePackAction): Promise<void>;
    /** The author picks a .forgepack file in the system's dialog; false when cancelled. */
    importOfflinePack(): Promise<boolean>;
    /** What the downloaded resources kept on this computer take. */
    cacheSize(): Promise<{bytes: number; files: number}>;
    clearCache(): Promise<void>;
    openFolder(folder: DesktopFolder): Promise<void>;
    /** The author picks the data folder's new place in the system's dialog; null when cancelled. Reload the page after a move. */
    moveDataFolder(): Promise<DataMove | null>;
    updateState(): Promise<UpdateState>;
    checkUpdate(): Promise<UpdateState>;
    /** Starts the download; its progress arrives as events. */
    downloadUpdate(): Promise<void>;
    /** Restarts the workshop into the downloaded version. */
    installUpdate(): Promise<void>;
    onDesktopEvent(cb: (event: DesktopEvent) => void): () => void;
    /** The menu or a dialog asks for a section of the settings page. One asked before this call is given at once. */
    onOpenSettings(cb: (section: SettingsSection) => void): () => void;
    /** The test packages (`ForgeLocal-…`) the workshop itself installed into the profile: only folders with its install record. */
    trialPackages(profile: string): Promise<InstalledTrialPackage[]>;
    /** Sends these test packages of the profile to the Recycle Bin; anything the workshop did not install there is refused. */
    removeTrialPackages(profile: string, packages: readonly string[]): Promise<TrialRemoval>;
    /** The game's latest answer in the chosen profile (BepInEx/forge-reload/result.json, I-RELOAD), as written; null when there is none. */
    lastReload(): Promise<Record<string, unknown> | null>;
    /** A line in the workshop's log (<data>/logs/app.log). */
    appLog(kind: string, detail: string): void;
    /** The workshop's version. */
    version(): Promise<string>;
    /** The chosen profile's game log, read only (site_gameLog). */
    gameLog(): Promise<GameLogView>;
    /** What a problem report carries from the workshop (site_report), redacted. */
    reportMaterials(): Promise<ReportMaterials>;
    /** After an export into a profile or a hot reload, what the game log said that the author should know; returns the unsubscribe. */
    onGameNotes(cb: (notes: GameNotes) => void): () => void;
}

/** The bridge when this page runs inside the local map workshop, else undefined. */
export const desktopHost = (): ForgeHost | undefined => (globalThis as {forgeHost?: ForgeHost}).forgeHost;
/** Whether this page runs inside the local map workshop. */
export const inWorkshop = (): boolean => desktopHost() !== undefined;
const editorPages: readonly string[] = ['map', 'room-editor', 'enemy-editor', 'workshop', 'logic', 'model-workshop'];
/** Whether the six editors open here: they belong to the local map workshop. The website is the same build and leaves them out;
 *  the development server keeps them, since that is where they are built and tested. */
export const editorsHere = (): boolean => inWorkshop() || Boolean((import.meta as {env?: {DEV?: boolean}}).env?.DEV);
/** A page the website leaves out: its old address opens the home page (routes/__root.tsx). */
export const siteOmits = (page: string): boolean => !editorsHere() && editorPages.includes(page);
/** The workshop carries the map-making line and the lounge (FORGE-FRAMEWORK §3.7): the level guides and the install page are the
 *  website's. Their entries are hidden there; a guide's address shows one sentence instead of the page, the install page's opens the
 *  settings at the game profile, where the workshop installs its own Forge packages (routes/__root.tsx). */
export const workshopOmitted: readonly string[] = ['level-guides', 'level-guide-map', 'install'];
/** The published folders only those pages read; the offline packs leave them out. The rest of `data/level-guides/` stays: the map
 *  editor's room picker reads its level list and terrain. */
export const workshopOmittedData: readonly string[] = ['animation', 'areas', 'arenas', 'layout', 'levels', 'props', 'publication', 'terminal-sessions'].map(
    folder => `data/level-guides/${folder}/`
);
export const workshopOmits = (page: string): boolean => inWorkshop() && workshopOmitted.includes(page);
