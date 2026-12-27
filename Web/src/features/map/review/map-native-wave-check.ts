import {t} from '../../../shared/i18n/i18n.ts';
import {createListeners} from '../../../forge/lib/listeners.ts';
import type {EditorProblem} from '../../../shared/editor/problems.tsx';
import type {MapRundown} from '../../../forge/map/map-document.ts';
import type {NativeGameData, NativeGameCatalog} from '../../../forge/map/map-native-types.ts';
import type {NativeRoomTemplate} from '../../../forge/map/map-types.ts';
import type {MapProblemPresentation} from './map-problem-presentation.ts';
import {errorMessage} from '../../../forge/json.ts';

export interface NativeWaveCheckContext {
    data: NativeGameData;
    catalog?: NativeGameCatalog;
    templates?: NativeRoomTemplate[];
    signal?: AbortSignal;
    packageIdentity?: string;
}

/** Private resource scopes need independent project identities, not copies of their read-only contents. */
export function mapCheckRundown(rundown: MapRundown): MapRundown {
    return {...rundown, expeditions: rundown.expeditions.map(level => ({...level, project: {...level.project}}))};
}

/** One ordinary-check snapshot. The UI invalidates it for navigation, edits, native data or locale changes. */
export interface NativeWaveCheckInput {
    rundown: MapRundown | null;
    /** Exact current shell root bound by MapState, not an equivalent document or a past alias. */
    authoringRundown?: MapRundown | null;
    expeditionId?: string;
    language: string;
    native: {context(): Promise<NativeWaveCheckContext>} | null;
}
export type NativeWaveValidator = (
    rundown: MapRundown,
    data: NativeGameData,
    language: string,
    expeditionId?: string,
    context?: NativeWaveCheckContext
) => Promise<EditorProblem[]>;
export type NativeWaveProblemReader = ((rundown: MapRundown, expeditionId: string) => readonly EditorProblem[]) & {retry: () => void};
export type MapProblemReader = NativeWaveProblemReader & {
    all: (rundown: MapRundown) => readonly EditorProblem[];
    ensure: (rundown: MapRundown, signal: AbortSignal, overrides?: Partial<import('./map-check-task.ts').MapCheckTaskInput>) => Promise<EditorProblem[]>;
};
/** Presentation metadata on existing blockers; export still consumes their original severity. */
export interface MapReadProblem extends EditorProblem, MapProblemPresentation {
    /** The check's code, so a page can find its own rows without reading the id. */
    code?: string;
    readState?: 'loading' | 'failed';
    sourceOnly?: boolean;
    exportOnly?: boolean;
}
export const mapReadState = (problem: EditorProblem) => (problem as MapReadProblem).readState;

/** This holds asynchronous results only. Resource validation stays in the export adapter. */
export class NativeWaveCheck {
    private result?: {input: NativeWaveCheckInput; rows: Map<string, readonly EditorProblem[]>; globals?: readonly EditorProblem[]; current: () => boolean};
    private request = 0;
    private abort: AbortController | undefined;
    private version = 0;
    private listeners = createListeners();
    subscribe = this.listeners.subscribe;
    getSnapshot = () => this.version;
    private emit() {
        this.version++;
        this.listeners.emit();
    }
    problems(input: NativeWaveCheckInput, rundown: MapRundown, expeditionId: string): readonly EditorProblem[] {
        if ((input.rundown === rundown || input.authoringRundown === rundown) && this.result?.input === input && this.result.current()) {
            const rows = this.result.rows.get(expeditionId);
            if (rows) return rows;
        }
        return [this.unavailable(expeditionId, input.language)];
    }
    all(input: NativeWaveCheckInput, rundown: MapRundown): readonly EditorProblem[] {
        const global = this.result?.input === input && this.result.current() ? (this.result.globals ?? []) : [];
        return [...global, ...rundown.expeditions.flatMap(level => this.problems(input, rundown, level.id))];
    }
    private unavailable(id: string, language: string, readState: 'loading' | 'failed' = 'loading', error?: unknown): MapReadProblem {
        const detail = error === undefined ? undefined : errorMessage(error);
        return {
            id: `${id}:wave:data-unavailable`,
            severity: 'blocker',
            readState,
            message: t(readState === 'loading' ? 'mapWaves.check.dataLoading' : 'mapNativeChecks.failed.waves', {}, language),
            ...(detail === undefined ? {} : {diagnostics: [{source: 'check-read', detail}]})
        };
    }
    start(input: NativeWaveCheckInput, validate: NativeWaveValidator, isCurrent: () => boolean): () => void {
        this.abort?.abort();
        const abort = new AbortController();
        this.abort = abort;
        const request = ++this.request;
        let live = true;
        const current = () => live && request === this.request && isCurrent();
        this.result = undefined;
        this.emit();
        const levels = input.rundown?.expeditions.filter(level => input.expeditionId === undefined || level.id === input.expeditionId) ?? [];
        void (async () => {
            try {
                if (!input.native) throw Error(t('mapExport.nativeUnavailable', {}, input.language));
                const context = await input.native.context(),
                    {data} = context;
                if (!current()) return;
                // Resolve package roots once with the full Rundown/archive. Slice only the resulting
                // diagnostics; slicing source levels first loses cross-level behavior dependencies.
                const rows = await validate(input.rundown!, data, input.language, input.expeditionId, {...context, signal: abort.signal});
                const owners = input.rundown!.expeditions.map(level => level.id).sort((a, b) => b.length - a.length);
                const entries = levels.map(
                    level =>
                        [
                            level.id,
                            rows
                                .filter(row => owners.find(id => row.id.startsWith(id + ':')) === level.id)
                                .map(row => (row.id === `${level.id}:wave:data-unavailable` ? {...row, readState: 'failed' as const} : row))
                        ] as const
                );
                if (!current()) return;
                // context() is the native controller's source, never a schema-name index or partial resource cache.
                const latest = await input.native.context();
                if (!current()) return;
                if (latest.data !== data) throw Error(t('mapGameUi.theProjectChangedOpenThisActionAgain', {}, input.language));
                const globals = rows.filter(row => !owners.some(id => row.id.startsWith(id + ':')));
                this.result = {input, rows: new Map(entries), globals, current};
                this.emit();
            } catch (error) {
                // An answer for another revision is dropped, never shown; the check stays loading.
                if (!current() || (error instanceof Error && error.name === 'StaleCheckResult')) return;
                this.result = {input, rows: new Map(levels.map(level => [level.id, [this.unavailable(level.id, input.language, 'failed', error)]])), current};
                this.emit();
            }
        })();
        return () => {
            live = false;
            abort.abort();
        };
    }
}
