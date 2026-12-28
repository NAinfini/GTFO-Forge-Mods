import type {MapProject} from '../../forge/map/map-types.ts';
import type {MapRundown} from '../../forge/map/map-document.ts';
import type {LevelResourceScope, LevelWaveReadState} from './level-resource-problems.ts';
import {awaitWaveResourceRead, type WaveResourceReadOptions} from './resource-wave-cache.ts';
import type {LevelWaveFactsReader} from './level-wave-facts.ts';

export interface LevelResourceSource {
    rundown: MapRundown;
    level: MapRundown['expeditions'][number];
}
interface LevelResourceScopeRead {
    source: LevelResourceSource;
    scope: LevelResourceScope;
    live: boolean;
    current: () => boolean;
    /** 登记这件作品的编辑器的后台线程；没有就在页面线程读。 */
    reader?: LevelWaveFactsReader;
}
type Waves = NonNullable<LevelResourceScope['waves']>;
export interface LevelResourceReadOptions extends WaveResourceReadOptions {
    begin: () => void;
}
type ReadOutcome = {revision: number; state: LevelWaveReadState; waves?: Waves};
type Registration = LevelResourceScopeRead & {
    activeOwners: number;
    revision: number;
    pending: Set<number>;
    outcome?: ReadOutcome;
    /** The editor document's room archive, when the registered document is its archive-bound view. */
    rootLibrary?: MapRundown['roomLibrary'];
};

/** Live ownership belongs to a MapState, never to a level ID alone. Export checks own private
 * cloned projects; looking up their scopes must not register a new live document or retire one. */
export function createLevelResourceScopeRegistry(onLiveChange: () => void = () => {}) {
    const owners = new WeakMap<object, Set<Registration>>();
    const projects = new WeakMap<MapProject, Set<Registration>>();
    const documents = new WeakMap<MapRundown, Map<string, Set<Registration>>>();
    // Indexed history is bounded independently of undo depth. Old async consumers retain their
    // own retired token; the indexes need only active owners and the latest stale/private marker.
    const prune = (rows: Set<Registration> | undefined) => {
        if (!rows) return;
        let stale = false,
            privateScope = false;
        for (const row of [...rows].reverse()) {
            if (row.live && row.activeOwners > 0) continue;
            if (row.live) {
                if (stale) rows.delete(row);
                stale = true;
            } else {
                if (privateScope) rows.delete(row);
                privateScope = true;
            }
        }
    };
    const choose = (rows: Iterable<Registration> | undefined): Registration | null => {
        const all = rows ? [...rows].reverse() : [];
        return all.find(row => row.live && row.activeOwners > 0) ?? all.find(row => row.live) ?? all[0] ?? null;
    };
    const remember = (rundown: MapRundown, row: Registration) => {
        let entries = documents.get(rundown);
        if (!entries) {
            entries = new Map();
            documents.set(rundown, entries);
        }
        const rows = entries.get(row.scope.id) ?? new Set<Registration>();
        rows.add(row);
        prune(rows);
        entries.set(row.scope.id, rows);
        const known = projects.get(row.scope.project) ?? new Set<Registration>();
        known.add(row);
        prune(known);
        projects.set(row.scope.project, known);
    };
    const create = (source: LevelResourceSource, live: boolean): Registration => {
        const row: Registration = {
            source,
            scope: {id: source.level.id, project: source.level.project, waveRead: {status: 'loading'}},
            live,
            activeOwners: 0,
            revision: 0,
            pending: new Set(),
            current: () => !row.live || row.activeOwners > 0
        };
        remember(source.rundown, row);
        return row;
    };
    const sameLibrary = (row: Registration, rundown: MapRundown) =>
        row.source.rundown.roomLibrary === rundown.roomLibrary || (row.rootLibrary !== undefined && row.rootLibrary === rundown.roomLibrary);
    const lookup = (project: MapProject): LevelResourceScopeRead | null => choose(projects.get(project));
    const ensure = (rundown: MapRundown, id: string): Registration | null => {
        const level = rundown.expeditions.find(row => row.id === id);
        if (!level) return null;
        const known = choose(documents.get(rundown)?.get(id));
        if (known) return known; // Retired live snapshots stay retired, rather than becoming private.
        const registered = [...(projects.get(level.project) ?? [])].filter(row => row.live);
        const live = choose(registered.filter(row => row.scope.id === id && sameLibrary(row, rundown)));
        if (live) {
            remember(rundown, live);
            return live;
        }
        // Only independent snapshot project objects can become private. An unknown wrapper around
        // a formerly-live object must not revive it after its old marker has been compacted.
        if (registered.length) throw new DOMException('Resource source is no longer registered', 'AbortError');
        return create({rundown, level}, false);
    };
    const retire = (row: Registration) => {
        row.activeOwners--;
        prune(projects.get(row.scope.project));
        prune(documents.get(row.source.rundown)?.get(row.scope.id));
    };
    const publish = (row: Registration) => {
        if (!row.current()) return;
        const outcome = row.outcome;
        const pending = [...row.pending].some(revision => revision > (outcome?.revision ?? 0));
        const state: LevelWaveReadState = pending || !outcome ? {status: 'loading'} : outcome.state;
        const previous = row.scope.waveRead;
        const changed =
            previous?.status !== state.status ||
            (state.status === 'failed' && previous?.status === 'failed' && previous.error !== state.error) ||
            (state.status === 'ready' && row.scope.waves !== outcome?.waves);
        row.scope.waveRead = state;
        if (state.status === 'ready') row.scope.waves = outcome!.waves!;
        if (changed && row.live) onLiveChange();
    };
    return {
        lookup,
        scope: (project: MapProject): LevelResourceScope | null => lookup(project)?.scope ?? null,
        /** `root` is the editor's own document when the registered one is its room-archive-bound view. A level both hold as the
         *  same project object shares one registration. Decoding a room's parts replaces the level in the view alone: the root's
         *  level is still the open document (the shell and the export read it), so it keeps a live registration of its own. */
        register(rundown: MapRundown, owner: object, root?: MapRundown | null, reader?: LevelWaveFactsReader): void {
            const previous = owners.get(owner) ?? new Set<Registration>(),
                next = new Set<Registration>();
            const claim = (rundown: MapRundown, level: LevelResourceSource['level']): Registration => {
                const held = [...previous].find(
                    row => row.current() && row.scope.id === level.id && row.scope.project === level.project && sameLibrary(row, rundown)
                );
                // Two owners of the exact same immutable project/library may share its scope;
                // releasing either owner cannot retire facts still owned by the other.
                const shared = [...(projects.get(level.project) ?? [])].find(
                    row => row.live && row.activeOwners > 0 && row.scope.id === level.id && sameLibrary(row, rundown)
                );
                const row = held ?? shared ?? create({rundown, level}, true);
                if (!held && !next.has(row)) row.activeOwners++;
                row.source = {rundown, level};
                row.reader = reader;
                row.rootLibrary = undefined;
                next.add(row);
                remember(rundown, row);
                return row;
            };
            for (const level of rundown.expeditions) {
                const row = claim(rundown, level),
                    own = root?.expeditions.find(entry => entry.id === level.id);
                if (!root || !own) continue;
                if (own.project !== level.project) claim(root, own);
                else if (root.roomLibrary !== undefined) {
                    row.rootLibrary = root.roomLibrary;
                    remember(root, row);
                }
            }
            for (const row of previous) if (!next.has(row)) retire(row);
            owners.set(owner, next);
        },
        release(owner: object): void {
            for (const row of owners.get(owner) ?? []) retire(row);
            owners.delete(owner);
        },
        async read(
            rundown: MapRundown,
            id: string,
            load: (read: LevelResourceScopeRead, options: LevelResourceReadOptions) => Promise<Waves | undefined>,
            signal?: AbortSignal
        ): Promise<LevelResourceScope | null> {
            signal?.throwIfAborted();
            const row = ensure(rundown, id);
            if (!row) return null;
            if (!row.current()) throw new DOMException('Resource request superseded', 'AbortError');
            let revision: number | undefined;
            const begin = () => {
                signal?.throwIfAborted();
                if (!row.current()) throw new DOMException('Resource request superseded', 'AbortError');
                if (revision !== undefined) return;
                revision = ++row.revision;
                row.pending.add(revision);
                publish(row);
            };
            const options = {signal, current: row.current, begin};
            const settle = (state: LevelWaveReadState, waves?: Waves) => {
                revision ??= ++row.revision;
                if (!row.outcome || revision > row.outcome.revision) row.outcome = {revision, state, waves};
            };
            try {
                const waves = await awaitWaveResourceRead(
                    Promise.resolve().then(() => load(row, options)),
                    options
                );
                signal?.throwIfAborted();
                if (!row.current()) throw new DOMException('Resource request superseded', 'AbortError');
                // A no-reference read does not start or settle a wave enumeration.
                if (waves !== undefined) settle({status: 'ready'}, waves);
                return row.scope;
            } catch (error) {
                // An AbortError from the producer is still a failed observation when this
                // consumer remains live. Only our own signal/registration cancels publication.
                if (!signal?.aborted && row.current()) settle({status: 'failed', error});
                throw error;
            } finally {
                if (revision !== undefined) {
                    row.pending.delete(revision);
                    publish(row);
                }
            }
        }
    };
}
