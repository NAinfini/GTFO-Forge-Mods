import {useCallback, useEffect, useMemo, useRef} from 'react';
import {keepPreviousData, useQuery, useQueryClient, type UseQueryResult} from '@tanstack/react-query';
import {getLanguage} from '../../../shared/i18n/i18n.ts';
import {useLanguage} from '../../../shared/i18n/use-language.ts';
import type {EditorProblem} from '../../../shared/editor/problems.tsx';
import {onWorkshopSaved} from '../../../shared/lib/workshop-change.ts';
import {equipmentReferenceKey, type WorkshopEquipmentItem} from '../../../forge/rundown-equipment-reference.ts';
import type {MapRundown} from '../../../forge/map/map-document.ts';
import {settled} from '../../../forge/storage/transaction-settle.ts';
import {mapRundownEquipmentReferences} from '../../../forge/map/map-consumables.ts';
import {loadRundownEquipment, loadRundownEquipmentCatalog} from '../../../shared/storage/rundown-equipment.ts';
import {useMapStore, type MapState} from '../state/map-state.ts';
import {mapConsumableItemIds} from '../../../forge/map/map-item-references.ts';

export {mapEquipmentReferenceReadState, isMapEquipmentField} from './map-equipment-check.ts';
export type {MapEquipmentLibrary, MapEquipmentProblem} from './map-equipment-check.ts';
import {
    collectMapEquipmentProblems,
    presentMapEquipmentProblems,
    type EquipmentProblemFact,
    type MapEquipmentLibrary,
    type MapEquipmentProblem
} from './map-equipment-check.ts';
import {errorMessage} from '../../../forge/json.ts';
const message = (error: unknown) => errorMessage(error);
/** Preserve property presence (including malformed undefined fields) in the small input key.
 * A plain JSON.stringify would alias an invalid loadout extra field with an absent one. */
function equipmentInputKey(value: unknown): string {
    const encode = (value: unknown): unknown => {
        if (value === null || typeof value !== 'object') return [typeof value, String(value)];
        if (Array.isArray(value)) return ['array', Array.from(value, encode)];
        return [
            'object',
            Object.keys(value)
                .sort()
                .map(key => [key, encode((value as Record<string, unknown>)[key])])
        ];
    };
    return JSON.stringify(encode(value));
}
/** The candidate reader consumes references only. Geometry, names, graphs and loadout mode
 * cannot change which local records / locked publications it reads. */
function mapEquipmentReadKey(rundown: MapRundown | undefined | null): string {
    return equipmentInputKey([
        rundown?.weapons ?? [],
        rundown?.expeditions.flatMap(level =>
            level.project.rooms.flatMap(room =>
                (room.fixedItems ?? []).flatMap(item => (item.kind === 'item' && item.reference !== undefined ? [item.reference] : []))
            )
        ) ?? []
    ]);
}
function mapEquipmentInputs(rundown: MapRundown): string {
    return equipmentInputKey([
        rundown.weapons ?? [],
        rundown.loadout,
        rundown.expeditions.map(level => {
            // Reuse the native schema's Item reader, including authored block source IDs. No second
            // field-name convention or behavior-graph scanner may invent additional dependencies.
            let nativeItems: unknown;
            try {
                nativeItems = [...mapConsumableItemIds({...level.project, rooms: []})].sort((a, b) => a - b);
            } catch (error) {
                nativeItems = {error: message(error)};
            }
            return [
                level.id,
                nativeItems,
                level.project.rooms.flatMap(room => {
                    const items = (room.fixedItems ?? []).flatMap(item => (item.kind === 'item' ? [[item.id, item.itemId, item.reference]] : []));
                    return items.length ? [[room.id, items]] : [];
                })
            ];
        })
    ]);
}

/** One editor lifetime, at most four current scope results (whole work, enabled levels and
 * current level). A changed document/read/status/language discards every old scope; a changed
 * equipment input replaces that scope's result. Nothing is persisted or retained by revision. */
function createMapEquipmentChecker(signal?: AbortSignal) {
    type Entry = {inputs: string; facts: EquipmentProblemFact[]};
    const scopes = new Map<string, Entry>();
    let current:
        | {
              documentKey: string;
              version?: object;
              catalog: MapEquipmentLibrary['catalog'];
              items: MapEquipmentLibrary['items'];
              checkedReferences: MapEquipmentLibrary['checkedReferences'];
              loading: boolean;
              error: string;
              language: string;
          }
        | undefined;
    const clear = () => {
        scopes.clear();
        current = undefined;
    };
    signal?.addEventListener('abort', clear, {once: true});
    return {
        clear,
        dispose: () => {
            clear();
            signal?.removeEventListener('abort', clear);
        },
        check(documentKey: string, rundown: MapRundown, library: MapEquipmentLibrary, expeditionId?: string): MapEquipmentProblem[] {
            signal?.throwIfAborted();
            const language = getLanguage();
            if (
                !current ||
                current.documentKey !== documentKey ||
                current.version !== library.version ||
                current.catalog !== library.catalog ||
                current.items !== library.items ||
                current.checkedReferences !== library.checkedReferences ||
                current.loading !== library.loading ||
                current.error !== library.error ||
                current.language !== language
            ) {
                scopes.clear();
                current = {
                    documentKey,
                    version: library.version,
                    catalog: library.catalog,
                    items: library.items,
                    checkedReferences: library.checkedReferences,
                    loading: library.loading,
                    error: library.error,
                    language
                };
            }
            const scope = equipmentInputKey(rundown.expeditions.map(level => level.id)),
                inputs = mapEquipmentInputs(rundown);
            let entry = scopes.get(scope);
            if (!entry || entry.inputs !== inputs) {
                // Never insert a partially computed / thrown result. A retry still runs every check.
                entry = {inputs, facts: collectMapEquipmentProblems(rundown, library)};
                scopes.delete(scope);
                scopes.set(scope, entry);
                if (scopes.size > 4) scopes.delete(scopes.keys().next().value!);
            }
            return presentMapEquipmentProblems(entry.facts, rundown, expeditionId);
        }
    };
}
interface EquipmentRefreshTarget {
    pending: () => boolean;
    read: () => Promise<unknown>;
    current: () => boolean;
}
/** A save during an old read must be followed by a new read. All observers coalesce into one
 * job; more changes during its fresh read queue just one trailing pass. Superseded/closed
 * documents cannot restart their old query after the awaited request settles. */
function createMapEquipmentRefresh() {
    let job: {promise: Promise<void>; reading: boolean; again: boolean; target: EquipmentRefreshTarget} | undefined;
    return (target: EquipmentRefreshTarget): Promise<void> => {
        if (job) {
            job.target = target;
            if (job.reading) job.again = true;
            return job.promise;
        }
        const next = {promise: Promise.resolve(), reading: false, again: false, target};
        job = next;
        next.promise = Promise.resolve()
            .then(async () => {
                if (!next.target.current()) return;
                if (next.target.pending()) await next.target.read();
                while (next.target.current()) {
                    next.reading = true;
                    next.again = false;
                    await next.target.read();
                    if (!next.again) return;
                }
            })
            .finally(() => {
                if (job === next) job = undefined;
            });
        return next.promise;
    };
}
let nextEquipmentSession = 0;
const equipmentSessions = new WeakMap<
    MapState,
    {
        id: number;
        documentKey: string;
        signal: AbortSignal;
        checker: ReturnType<typeof createMapEquipmentChecker>;
        refreshAfterChange: ReturnType<typeof createMapEquipmentRefresh>;
    }
>();
function mapEquipmentSession(state: MapState, documentKey: string) {
    let session = equipmentSessions.get(state);
    if (!session) {
        session = {
            id: ++nextEquipmentSession,
            documentKey,
            signal: state.signal,
            checker: createMapEquipmentChecker(state.signal),
            refreshAfterChange: createMapEquipmentRefresh()
        };
        equipmentSessions.set(state, session);
        const owned = session;
        let opened = state.doc.documentId === documentKey;
        const cleanup = () => {
            owned.checker.dispose();
            stop();
            state.signal.removeEventListener('abort', cleanup);
            if (equipmentSessions.get(state) === owned) equipmentSessions.delete(state);
        };
        const stop = state.doc.subscribe(() => {
            if (state.doc.documentId === owned.documentKey) opened = true;
            else if (opened) cleanup();
        });
        state.signal.addEventListener('abort', cleanup, {once: true});
    }
    if (session.documentKey !== documentKey) {
        session.checker.clear();
        session.documentKey = documentKey;
    }
    return session;
}

/** A current read failure is appended to, rather than substituted for, known reference problems. */
export async function readMapEquipmentLibrary(rundown: MapRundown, signal: AbortSignal, previous?: MapEquipmentLibrary): Promise<MapEquipmentLibrary> {
    const request = {weapons: structuredClone(mapRundownEquipmentReferences(rundown))};
    let catalog = previous?.catalog ?? null;
    try {
        signal.throwIfAborted();
        catalog = await loadRundownEquipmentCatalog(signal);
        const items = await loadRundownEquipment(catalog, request, signal);
        signal.throwIfAborted();
        return {catalog, items, checkedReferences: request.weapons.map(equipmentReferenceKey), loading: false, error: '', version: {}};
    } catch (error) {
        signal.throwIfAborted();
        return {catalog, items: previous?.items ?? [], checkedReferences: previous?.checkedReferences, loading: false, error: message(error), version: {}};
    }
}

/** Placeholder rows describe older evidence; an offline-paused refresh is still unfinished. */
function mapEquipmentReadPending(read: Pick<UseQueryResult, 'isFetching' | 'isPending' | 'isPlaceholderData' | 'isPaused'>): boolean {
    return read.isFetching || read.isPending || read.isPlaceholderData || read.isPaused;
}

const emptyEquipmentItems: WorkshopEquipmentItem[] = [];
/** Shared query options keep the read lifetime and its precise reference key in one place. */
function mapEquipmentQueryOptions(
    session: {id: number; signal: AbortSignal},
    documentKey: string,
    rundown: MapRundown | null,
    previous: () => MapEquipmentLibrary | undefined = () => undefined
) {
    return {
        queryKey: ['map-equipment', session.id, documentKey, mapEquipmentReadKey(rundown), getLanguage()] as const,
        queryFn: async ({signal}: {signal: AbortSignal}) => ({
            documentKey,
            ...(await readMapEquipmentLibrary(rundown!, AbortSignal.any([signal, session.signal]), previous()))
        }),
        placeholderData: keepPreviousData,
        networkMode: 'always' as const,
        gcTime: 0,
        staleTime: Infinity,
        refetchOnMount: false as const,
        refetchOnWindowFocus: 'always' as const,
        retry: false as const,
        structuralSharing: false as const
    };
}
// All observers share the same editor-owned candidate read and equipment check. A document edit
// that does not change equipment references no longer starts another library request.
export function useMapEquipmentLibrary(state: MapState, documentKey: string) {
    const [rundown] = useMapStore(state, current => [current.doc.rundown, current.doc.revision] as const);
    const language = useLanguage(),
        session = mapEquipmentSession(state, documentKey);
    const previous = useRef<{documentKey: string; library: MapEquipmentLibrary} | undefined>(undefined);
    const client = useQueryClient(),
        options = mapEquipmentQueryOptions(session, documentKey, rundown, () =>
            previous.current?.documentKey === documentKey ? previous.current.library : undefined
        );
    const query = useQuery({...options, enabled: !!rundown && state.doc.documentId === documentKey && !state.closed});
    const refresh = useCallback(() => query.refetch({cancelRefetch: false}), [query.refetch]);
    const refreshTarget = useRef<EquipmentRefreshTarget>(undefined!);
    refreshTarget.current = {
        pending: () => client.isFetching({queryKey: options.queryKey, exact: true}) > 0,
        read: refresh,
        current: () =>
            !state.closed &&
            equipmentSessions.get(state) === session &&
            !!client.getQueryCache().find({queryKey: options.queryKey, exact: true})?.isActive() &&
            state.doc.documentId === documentKey &&
            mapEquipmentReadKey(state.doc.rundown) === options.queryKey[3] &&
            getLanguage() === language
    };
    useEffect(
        () =>
            onWorkshopSaved(() => {
                void settled(session.refreshAfterChange(refreshTarget.current)); // 读取失败写在 query.error 里，由 library.error 呈现；这里不重复
            }),
        [session]
    );
    const library = useMemo<MapEquipmentLibrary>(() => {
        const data = query.data?.documentKey === documentKey ? query.data : undefined;
        return {
            version: query.error ?? data?.version,
            checkedReferences: data?.checkedReferences,
            catalog: data?.catalog ?? null,
            items: data?.items ?? emptyEquipmentItems,
            loading: mapEquipmentReadPending(query),
            error: query.error ? message(query.error) : (data?.error ?? '')
        };
    }, [documentKey, query.data, query.error, query.isFetching, query.isPending, query.isPlaceholderData, query.isPaused]);
    previous.current = {documentKey, library};
    const checkEquipment = useCallback(
        (rundown: MapRundown, expeditionId?: string, source: MapEquipmentLibrary = library) =>
            session.checker.check(documentKey, rundown, source, expeditionId),
        [session, documentKey, library, language]
    );
    return {library, refresh, checkEquipment};
}

/** Carries the complete already-collected refusal list to the final write-error view. */
export class MapEquipmentValidationError extends Error {
    constructor(readonly problems: readonly EditorProblem[]) {
        super(
            problems
                .filter(row => row.severity === 'blocker')
                .map(row => row.message)
                .join('\n')
        );
        this.name = 'MapEquipmentValidationError';
    }
}
