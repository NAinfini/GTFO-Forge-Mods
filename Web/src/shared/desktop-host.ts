// The local map workshop's host bridge (`window.forgeHost`, FORGE-FRAMEWORK §3.7), as the website's pages see it. The workshop's preload
// (Desktop/workshop/src/preload/preload.ts) implements this type; the website only reads it, and only when it runs inside the workshop.
// `window.forge` stays the page commands' (U-DESIGN).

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
 *  as the settings window's one-click repair): already as shipped, installed now, not installed (the game holds the files open: the
 *  reason in `detail`), or nothing shipped to install from (a development run uses the profile's own copies). */
export type ForgePackagesState = 'current' | 'installed' | 'not-installed' | 'not-shipped';

type InstalledPackage = {ok: true; package: string; profile: string; replaced: boolean};

export type InstallResult =
    | (InstalledPackage & {nativeOnly: true})
    | (InstalledPackage & {nativeOnly: false; forge: ForgePackagesState; forgeDetail?: string; reload: ReloadOutcome | null})
    | {ok: false; code: string; message: string; saved?: string};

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

/** Who the page is signed in as, as the workshop's settings window shows it, or null. */
export type WorkshopAccount = {id: string; name: string} | null;

export interface ForgeHost {
    works: WorkFiles;
    /** The page's site session changed (read, signed in, signed out): the workshop's one sign-in (FORGE-FRAMEWORK §3.7 「登录」), which
     *  its settings window shows. */
    accountChanged(account: WorkshopAccount): void;
    /** Installs the export in the selected profile and hands Forge content to a running game. */
    install(archive: Uint8Array, filename: string, profile: string, dependencies?: readonly string[]): Promise<InstallResult>;
    /** Saves an exported package or backup where the author picks in the system's save dialog (the path, or null when cancelled); without
     *  `ask` (a page command) into the workshop's exports folder, no dialog. */
    saveFile(archive: Uint8Array, filename: string, ask: boolean): Promise<string | null>;
    /** The game profiles on this computer and which have a game running; `profile` is the one chosen in the workshop's settings. */
    reloadProfiles(): Promise<{profile: string | null; profiles: ReloadProfile[]}>;
    /** Opens the workshop's settings window. */
    openSettings(): Promise<void>;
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
/** A page the website leaves out: its old address opens the home page, which offers the workshop (routes/__root.tsx). */
export const siteOmits = (page: string): boolean => !editorsHere() && editorPages.includes(page);
/** The workshop carries the map-making line and the lounge (FORGE-FRAMEWORK §3.7): the level guides are the website's. Their
 *  entries are hidden there and their addresses show one sentence instead of the page. */
export const workshopOmits = (page: string): boolean => inWorkshop() && (page === 'level-guides' || page === 'level-guide-map');
