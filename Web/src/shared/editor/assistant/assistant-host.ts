import {useEffect, useRef, useState, useSyncExternalStore} from 'react';
import type {SiteCatalogKind, SitePage, SiteWorkshop} from '../../../forge/assistant/site-assistant-tools.ts';
import type {CatalogEntry, CatalogTagNames} from '../../../forge/lib/catalog-entry.ts';
import {createListeners} from '../../../forge/lib/listeners.ts';
import type {EditorProblem} from '../problems.tsx';
import type {SaveState} from '../document.ts';
import {useEditor, useEditorShellInternals} from '../use-editor.ts';
import type {RecycleBinSource, WorkRemoval} from '../../ui/recycle-bin.tsx';
import type {ShellExports} from '../export-run.ts';
import type {AssistantView} from './assistant-view.ts';
import type {AssistantToolResult, AssistantWorkshop} from './assistant-workshop.ts';

/** What the page offers `window.forge` right now: the open work (an editor's assistant, with the shell's edit hold) and the start page of a
 *  workshop (its works and starting points). Both live as long as the editor or start page is mounted. */
export interface AssistantLink {
    workshop: AssistantWorkshop;
    hold: (group: string | null) => void;
    shell: AssistantShell;
}
/** What every editor shell offers about its open work, the same in every workshop: its newest document, its problems and its history. */
export interface AssistantShell {
    document(): unknown;
    problems(): readonly EditorProblem[];
    undo(): void;
    redo(): void;
    /** 立刻落盘并等它结束，返回落盘后的保存状态：页面脚本的编辑只有存进本机才算完成。 */
    persist(): Promise<SaveState>;
    /** The editor's export dialog: opened on a destination for the author to confirm, or checked and run as the dialog does. */
    exports: ShellExports;
}
export interface StartChoice {
    id: string;
    name: string;
    detail?: string;
    /** Why the stored work cannot be read: it cannot be opened, only deleted (site_delete). */
    unreadable?: string;
}
/** A workshop's works and starting points, read without its page being open. */
export interface AssistantCatalog {
    works(): Promise<readonly StartChoice[]>;
    starts(): Promise<readonly StartChoice[]>;
}
/** The id of the empty starting point. */
export const blankStart = '$blank';
let catalogs: Record<SiteWorkshop, () => Promise<AssistantCatalog>> | null = null;
/** The app wires the workshops in (each loads with its own data, only when asked). */
export const setAssistantCatalogs = (next: typeof catalogs) => {
    catalogs = next;
};
export const assistantCatalog = (workshop: SiteWorkshop) => {
    if (!catalogs) throw Error('The assistant catalogs are not wired');
    return catalogs[workshop]();
};
/** The content catalog site_catalog searches, one kind at a time (`features/content-catalog`). */
type ContentCatalogReader = (kind: SiteCatalogKind, signal?: AbortSignal) => Promise<{entries: CatalogEntry[]; tagNames?: CatalogTagNames}>;
let contentCatalog: (() => Promise<ContentCatalogReader>) | null = null;
/** The app wires the content catalog in (loaded only when asked). */
export const setAssistantContentCatalog = (next: typeof contentCatalog) => {
    contentCatalog = next;
};
/** The manual site_manual reads: with nothing named, what there is; else one topic, example or lesson (null: no such). */
export type ManualReader = (pick: {topic?: string; example?: string; lesson?: string}, signal?: AbortSignal) => Promise<object | null>;
let manual: (() => Promise<ManualReader>) | null = null;
/** The app wires the manual in (loaded only when asked). */
export const setAssistantManual = (next: typeof manual) => {
    manual = next;
};
export const assistantManual = async (): Promise<ManualReader> => {
    if (!manual) throw Error('The assistant manual is not wired');
    return manual();
};
export const assistantContentCatalog = async (kind: SiteCatalogKind, signal?: AbortSignal) => {
    if (!contentCatalog) throw Error('The assistant content catalog is not wired');
    return (await contentCatalog())(kind, signal);
};
export interface AssistantStarter {
    workshop: SiteWorkshop;
    /** A page one level inside the workshop (a Rundown's levels): what it lists replaces the catalog while it is open. */
    nested?: {works(): readonly StartChoice[]; starts(): readonly StartChoice[]};
    /** Runs the start page's own new-work action for the choice; false when it has no such choice. */
    create(id: string, name?: string): boolean;
    /** Runs the start page's own open action for the work; false when there is no such work. */
    open(id: string): boolean;
    /** Runs the start page's own rename action for the listed work; false when it has no such work or cannot rename it. */
    rename?(id: string, name: string): boolean;
    /** Runs the start page's own download of the listed work as a backup file; false when it has no such work or cannot export it; rejects with the reason when the file fails. */
    backup?(id: string): Promise<boolean>;
    /** Runs the start page's own copy of the listed work (the card's copy item); false when it has no such work or no copy; rejects with the reason when the copy fails. */
    duplicate?(id: string): Promise<boolean>;
    /** The start page's own deletion of the listed work (the card's delete item), or null when it has no such work. */
    removal?(id: string): (WorkRemoval & {name: string}) | null;
    /** Runs the start page's own import of a file (the function a file dropped on the page calls); false when the page takes no file. Its failures show as notices. */
    importFile?(file: File): boolean;
    /** The page's recycle bin (the store its recycle bin button opens) and what to refresh after a restore; null when it has none. */
    trash?(): {source: RecycleBinSource; restored: (id: string) => void} | null;
}

/** Every mounted editor's link in mount order: the newest answers (a behavior opened on top of a map), and closing it hands the commands back to the one below. */
let links: readonly {order: number; entry: AssistantLink}[] = [],
    mounted = 0,
    starter: AssistantStarter | null = null;
const {subscribe, emit: changed} = createListeners();
export const currentLink = (): AssistantLink | null => links.at(-1)?.entry ?? null;
export const currentStarter = () => starter;

/** The editor shell's half: hands the work's page commands over while the editor is open. */
export function useAssistantLink(workshop: AssistantWorkshop) {
    const {holdEdits, undo, redo, persist, exports} = useEditorShellInternals(),
        context = useEditor();
    const latest = useRef(context);
    latest.current = context;
    const [order] = useState(() => ++mounted);
    useEffect(() => {
        const shell: AssistantShell = {document: () => latest.current.latest(), problems: () => latest.current.problems, undo, redo, persist, exports};
        const entry = {workshop, hold: holdEdits, shell};
        links = [...links, {order, entry}].sort((a, b) => a.order - b.order);
        changed();
        return () => {
            links = links.filter(row => row.entry !== entry);
            changed();
        };
    }, [workshop, holdEdits, undo, redo, persist, exports]);
}

/** A page that is not an editor but has its own tools (the model library, the community, the guides, the tools page): what it is showing and
 *  how its tools run. Lives as long as the page is mounted. */
export interface AssistantPage {
    page: SitePage;
    /** The first lines of a turn on this page: what it shows, ids included. */
    summary(): Promise<string>;
    /** What the page shows as plain data, for forge.read. */
    data(): unknown;
    /** Runs one of this page's tools. Never throws. opens: the tool moved the page to a new work of that workshop, which the turn edits next. */
    run(call: {name: string; input: Record<string, unknown>}, signal: AbortSignal): Promise<AssistantToolResult & {opens?: SiteWorkshop}>;
    /** What the page shows in 3D, for the view tools while no work is open; left out while it shows none. */
    view?: AssistantView;
}
let page: AssistantPage | null = null;
export const currentPage = () => page;
/** The page's half: its tools, while it is mounted. The latest entry answers, so the page may pass a new object every render. */
export function useAssistantPage(entry: AssistantPage) {
    const latest = useRef(entry);
    latest.current = entry;
    const id = entry.page;
    useEffect(() => {
        const own: AssistantPage = {
            page: id,
            summary: () => latest.current.summary(),
            data: () => latest.current.data(),
            run: (call, signal) => latest.current.run(call, signal),
            get view() {
                return latest.current.view;
            }
        };
        page = own;
        changed();
        return () => {
            if (page === own) {
                page = null;
                changed();
            }
        };
    }, [id]);
}
/** The start page's half: the page's own open and new-work actions. */
export function useAssistantStarter(entry: AssistantStarter | null) {
    const latest = useRef(entry);
    latest.current = entry;
    const workshop = entry?.workshop;
    useEffect(() => {
        if (!workshop) return;
        const own: AssistantStarter = {
            workshop,
            ...(latest.current?.nested
                ? {nested: {works: () => latest.current?.nested?.works() ?? [], starts: () => latest.current?.nested?.starts() ?? []}}
                : {}),
            create: (id, name) => latest.current?.create(id, name) ?? false,
            open: id => latest.current?.open(id) ?? false,
            rename: (id, name) => latest.current?.rename?.(id, name) ?? false,
            backup: id => latest.current?.backup?.(id) ?? Promise.resolve(false),
            duplicate: id => latest.current?.duplicate?.(id) ?? Promise.resolve(false),
            removal: id => latest.current?.removal?.(id) ?? null,
            importFile: file => latest.current?.importFile?.(file) ?? false,
            trash: () => latest.current?.trash?.() ?? null
        };
        starter = own;
        changed();
        return () => {
            if (starter === own) {
                starter = null;
                changed();
            }
        };
    }, [workshop]);
}

/** Resolves once `ready` holds (checked now and on every change), or with null after `ms` or when `signal` aborts. */
export function waitFor<T>(ready: () => T | null, ms: number, signal: AbortSignal): Promise<T | null> {
    if (signal.aborted) return Promise.resolve(null);
    return new Promise(resolve => {
        const now = ready();
        if (now !== null) {
            resolve(now);
            return;
        }
        const finish = (value: T | null) => {
            clearTimeout(timer);
            unsubscribe();
            signal.removeEventListener('abort', stop);
            resolve(value);
        };
        const stop = () => finish(null);
        const timer = setTimeout(stop, ms);
        const unsubscribe = subscribe(() => {
            const value = ready();
            if (value !== null) finish(value);
        });
        signal.addEventListener('abort', stop, {once: true});
    });
}
