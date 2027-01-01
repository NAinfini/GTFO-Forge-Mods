import type {MapProject, NativeBlock} from './map-types.ts';
import type {NativeEditingDocument, NativeGameDocument, NativeGameData} from './map-native-types.ts';
import {submitNativeEdit} from './map-native-authoring.ts';
import {blockFor} from './map-native-lookup.ts';
import {collectNativeEvents, type NativeEventEntry} from './map-native-event-index.ts';
import {nativeObject, nativeObjects, nativeString} from './map-native-values.ts';
import {
    eventWaveIds,
    hostWavesNative,
    restoreWaveHost,
    storedWaveAssignments,
    storedWaveHost,
    storedWaveStarts,
    waveAssignment,
    waveStepAnchors,
    waveHostKey,
    waveListNativeRows,
    type MapWaveAssignment,
    type MapWaveHost
} from './map-wave-data.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {isRecord, jsonEqual} from '../json.ts';
import {waveHostRuntimeReason} from './map-wave-program.ts';
import {zoneTitle} from './map-zone-alias.ts';
import {waveLibraryReferenceRoots, waveReferenceClosure, waveReferenceIssueText} from './map-wave-export.ts';
type HostRow = {node: NativeBlock; event?: NativeEventEntry};
const waveHostAuthorKeys = {
    'chained-puzzle': 'mapWaves.host.doorAlarm',
    event: 'mapWaves.host.event',
    reactor: 'mapWaves.host.reactor',
    scout: 'mapWaves.host.scout',
    starting: 'mapWaves.host.starting'
} as const;

/** Read the same authored rows both when closing native starts and when compiling their trigger. */
export function waveHostNativeRows(
    host: MapWaveHost,
    game: NativeEditingDocument,
    data: NativeGameData,
    project?: MapProject
): {node: NativeBlock; event?: NativeEventEntry}[] {
    const root = host.kind === 'scout' ? game.level : blockFor(game, data, host.type, host.id);
    if (!root) throw Error(t('mapProject.wave_host_missing'));
    if (host.kind === 'scan' || host.kind === 'chained-puzzle') return [{node: root}];
    if (host.kind === 'scout') {
        const node = nativeObject(root.Expedition);
        return node ? [{node}] : [];
    }
    if (host.kind === 'event')
        return collectNativeEvents(host.type, host.id, root)
            .filter(entry => (host.effectId ? nativeString(entry.event.authorId)?.startsWith(`fx/${host.effectId}/`) : jsonEqual(entry.path, host.path)))
            .map(event => ({node: event.event, event}));
    const owner = host.kind === 'reactor' ? nativeObjects(root.ReactorWaves)[host.wave ?? -1] : root;
    const rows = nativeObjects(
        owner?.[host.kind === 'reactor' ? 'EnemyWaves' : host.kind === 'starting' ? 'WavesOnElevatorLand' : (host.field ?? 'WavesOnActivate')]
    );
    if (host.kind === 'reactor' || host.kind === 'objective')
        return waveListNativeRows(storedWaveHost(game, host), rows, false, !!project && !!waveAssignment(project, game, host)).map(node => ({node}));
    const prefix = host.kind === 'starting' && host.effectId ? `startup:scheduled:${host.effectId}:` : `wave-host/${waveHostKey(storedWaveHost(game, host))}/`;
    const owned = rows.filter(row => nativeString(row.authorId)?.startsWith(prefix));
    const found = owned.length
        ? owned
        : host.kind === 'starting' && host.effectId
          ? []
          : rows.filter((_, index) => index === (host.kind === 'reactor' ? host.enemy : host.index));
    return found.map(node => ({node}));
}

/** An unresolved owner remains visible and removable; it cannot be used for native projection. */
export function referenceWaveHost(game: NativeGameDocument, stored: import('./map-wave-data.ts').MapWaveAssignment['host']): MapWaveHost {
    try {
        return restoreWaveHost(game, stored);
    } catch {
        const {owner, ...host} = stored;
        return {...host, id: -1, owner};
    }
}
export function waveHostPresent(host: MapWaveHost, game: NativeGameDocument, data: NativeGameData, project?: MapProject): boolean {
    const root = host.kind === 'scout' ? game.level : blockFor(game, data, host.type, host.id);
    if (!root) return false;
    if (host.kind === 'scan') return Number.isInteger(host.scanIndex) && !!nativeObjects(root.ChainedPuzzle)[host.scanIndex!];
    return waveHostNativeRows(host, game as NativeEditingDocument, data, project).length > 0;
}

/** Takes out the uses of a wave whose door, objective or device is gone, as the wave list's remove button does one by one; returns how many. */
export function removeMissingWaveHosts(project: MapProject, game: NativeGameDocument, data: NativeGameData, waveId: string): number {
    const gone = storedWaveAssignments(project).filter(
            row => row.waves.includes(waveId) && !waveHostPresent(referenceWaveHost(game, row.host), game, data, project)
        ),
        keys = new Set(gone.map(row => waveHostKey(row.host)));
    project.waveHosts = project.waveHosts?.filter(row => !keys.has(waveHostKey(row.host)));
    project.waveStarts = project.waveStarts?.filter(row => !keys.has(waveHostKey(row.host)));
    if (!project.waveHosts?.length) delete project.waveHosts;
    if (!project.waveStarts?.length) delete project.waveStarts;
    return gone.length;
}

/** Scans have no native wave to adopt. Their label uses the existing scan key, never the unreachable adoptName.scan. */
export function waveHostAuthorName(host: MapWaveHost): string {
    if (host.kind === 'scan') return t('mapWaves.host.scan', {n: host.scanIndex! + 1});
    if (host.kind === 'objective') return t(host.field === 'WavesOnGotoWin' ? 'mapWaves.host.exit' : 'mapWaves.host.activate', {round: (host.wave ?? 0) + 1});
    return t(waveHostAuthorKeys[host.kind], {round: (host.wave ?? 0) + 1});
}

/** Commit one native draft and its ordered wave references in the same project transaction.
 * Non-event host lists are authoring inputs; an event's references are only its own native rows.
 */
export function submitWaveEdit(
    _project: MapProject,
    view: NativeEditingDocument,
    draft: NativeEditingDocument,
    data: NativeGameData,
    assigned: MapProject
): MapProject {
    return submitNativeEdit(assigned, view, draft, data);
}

interface AuthoredWaveUse extends MapWaveAssignment {
    rows: HostRow[];
}
/** Read authored effects without compiling the level. The checklist never reads an event's obsolete uses copy. */
function authoredWaveUses(project: MapProject): AuthoredWaveUse[] {
    const native = project.native;
    if (!native) return [];
    const sources: {type: string; owner: string; root: NativeBlock}[] = [
        {type: 'Rundown', owner: 'level', root: native.levelFields},
        ...native.blocks.map(block => ({type: block.type, owner: block.id, root: block.fields})),
        ...native.layouts.map(layout => ({
            type: 'LevelLayout',
            owner: layout.id,
            root: {...layout.fields, Zones: project.zones.filter(zone => zone.layoutId === layout.id).map(zone => ({...zone.nativeFields, authorId: zone.id}))}
        })),
        ...native.dimensions.map(dimension => ({type: 'Dimension', owner: dimension.id, root: dimension.fields}))
    ];
    const resolve = (settings: NativeBlock[string] | undefined) =>
        isRecord(settings) && settings.$ref === 'block'
            ? project.waves?.find(wave => (wave.mode === 'exact' ? wave.members?.[0] : wave.settings) === settings.id)?.id
            : undefined;
    const uses: AuthoredWaveUse[] = storedWaveAssignments(project).map(assignment => {
        const host = assignment.host,
            root = sources.find(row => row.type === host.type && row.owner === host.owner)?.root;
        if (!root) return {...assignment, rows: []};
        if (host.kind === 'chained-puzzle') return {...assignment, rows: [{node: root}]};
        if (host.kind === 'scan') return {...assignment, rows: nativeObjects(root.ChainedPuzzle)[host.scanIndex!] ? [{node: root}] : []};
        if (host.kind === 'scout') {
            const node = nativeObject(root.Expedition);
            return {...assignment, rows: node ? [{node}] : []};
        }
        const owner = host.kind === 'reactor' ? nativeObjects(root.ReactorWaves)[host.wave ?? -1] : root;
        const rows = nativeObjects(
            owner?.[host.kind === 'reactor' ? 'EnemyWaves' : host.kind === 'starting' ? 'WavesOnElevatorLand' : (host.field ?? 'WavesOnActivate')]
        );
        if (host.kind === 'reactor' || host.kind === 'objective')
            return {...assignment, rows: waveListNativeRows(host, rows, false, true).map(node => ({node}))};
        const prefix = host.kind === 'starting' && host.effectId ? `startup:scheduled:${host.effectId}:` : `wave-host/${waveHostKey(host)}/`;
        const owned = rows.filter(row => nativeString(row.authorId)?.startsWith(prefix));
        return {
            ...assignment,
            rows: (owned.length
                ? owned
                : host.kind === 'starting' && host.effectId
                  ? []
                  : rows.filter((_, index) => index === (host.kind === 'reactor' ? host.enemy : host.index))
            ).map(node => ({node}))
        };
    });
    for (const source of sources) {
        const groups = new Map<string, NativeEventEntry[]>();
        for (const entry of collectNativeEvents(source.type, 0, source.root)) {
            const effect = nativeString(entry.event.authorId)?.match(/^fx\/([^/]+)\/reinforcements\//)?.[1];
            if (!effect && entry.event.Type !== 9) continue;
            const key = effect ?? JSON.stringify(entry.path);
            groups.set(key, [...(groups.get(key) ?? []), entry]);
        }
        for (const entries of groups.values()) {
            const entry = entries[0],
                effectId = nativeString(entry.event.authorId)?.match(/^fx\/([^/]+)\/reinforcements\//)?.[1];
            const waves = effectId
                ? eventWaveIds(
                      entries.map(row => row.event),
                      resolve
                  )
                : [resolve(nativeObject(entry.event.EnemyWaveData)?.WaveSettings)].filter((id): id is string => !!id);
            if (waves.length)
                uses.push({
                    host: {kind: 'event', type: source.type, owner: source.owner, ...(effectId ? {effectId} : {path: entry.path})},
                    waves,
                    rows: entries.map(event => ({node: event.event, event}))
                });
        }
    }
    return uses;
}
export function waveHostLabels(
    project: MapProject,
    host: MapWaveAssignment['host'],
    entry: NativeEventEntry | undefined,
    language: string
): {object: string; trigger: string; layer?: number; terminal?: {zoneId: string; index: number; command: number; name: string}} {
    const key = entry?.collection ?? (host.kind === 'objective' ? (host.field ?? 'WavesOnActivate') : host.kind);
    const trigger = t('mapWaves.trigger.' + key, {n: (host.scanIndex ?? 0) + 1, round: (host.wave ?? 0) + 1}, language);
    if (entry?.zoneId) {
        const zone = project.zones.find(row => row.id === entry.zoneId),
            path = entry.path,
            at = path.indexOf('UniqueCommands');
        if (zone && at >= 0) {
            const index = Number(path[at - 1]),
                command = Number(path[at + 1]),
                placement = String(path[at - 2]);
            const row = nativeObjects(nativeObjects(zone.nativeFields[placement])[index]?.UniqueCommands)[command];
            return {
                object: t('mapWaves.check.terminal', {zone: zoneTitle(project, zone.id), n: index + 1, command: nativeString(row?.Command) ?? ''}, language),
                trigger,
                terminal: {zoneId: zone.id, index, command, name: nativeString(row?.Command) ?? ''}
            };
        }
        return {object: zone ? zoneTitle(project, zone.id) : project.name, trigger};
    }
    const layers = ['MainLayerData', 'SecondaryLayerData', 'ThirdLayerData'];
    const layer = layers.findIndex(
        key =>
            nativeObject(nativeObject(project.native?.levelFields[key])?.ObjectiveData)?.DataBlockId &&
            nativeObject(nativeObject(nativeObject(project.native?.levelFields[key])?.ObjectiveData)?.DataBlockId)?.id === host.owner
    );
    if (layer >= 0)
        return {
            object: t(
                'mapWaves.check.objective',
                {layer: t(['mapNativeChecks.main', 'mapNativeChecks.secondary', 'mapNativeChecks.overload'][layer], {}, language)},
                language
            ),
            trigger,
            layer
        };
    const block = project.native?.blocks.find(row => row.id === host.owner);
    return {object: nativeString(block?.fields.name) ?? t('mapWaves.check.device', {}, language), trigger};
}

/** Every unexportable wave is named before download, with its actual host and trigger. */
export function mapWaveProblems(project: MapProject, language: string, native?: {game: NativeGameDocument; data: NativeGameData}) {
    const uses = authoredWaveUses(project);
    const problems: {
        code: string;
        wave: string;
        where: string;
        host?: MapWaveAssignment['host'];
        entry?: NativeEventEntry;
        context: ReturnType<typeof waveHostLabels>;
        text: string;
    }[] = uses.flatMap(use => {
        const waves = use.waves.flatMap(id => {
            const wave = project.waves?.find(row => row.id === id);
            return wave ? [wave] : [];
        });
        const missing = !use.rows.length,
            context = waveHostLabels(project, use.host, use.rows[0]?.event, language);
        const anchors = waveStepAnchors(storedWaveStarts(project, use.host, use.waves.length), use.waves.length);
        // Entries started by an earlier entry are Forge starts in any host; only host-started entries need a native carrier.
        const runtime = !hostWavesNative(
            {...use.host, id: 0},
            waves.filter((_, index) => !anchors[index])
        );
        let reason = missing ? 'missing' : runtime ? waveHostRuntimeReason(use.host, use.rows) : undefined;
        if (
            runtime &&
            !reason &&
            ['objective', 'event'].includes(use.host.kind) &&
            (use.host.kind === 'objective' || use.rows[0]?.event?.collection === 'EventsOnActivate') &&
            context.layer === undefined
        )
            reason = 'objective';
        if (!reason) return [];
        return [...new Set(waves)].map(wave => ({
            code: missing ? 'wave_host_missing' : 'wave_host_export',
            wave: wave.id,
            where: wave.name,
            host: use.host,
            entry: use.rows[0]?.event,
            context,
            text: t(
                missing ? 'mapWaves.check.missingHost' : 'mapWaves.check.cannotExport',
                {wave: wave.name, host: context.object, trigger: context.trigger, reason: t('mapWaves.hostRuntimeReason.' + reason, {}, language)},
                language
            )
        }));
    });
    if (!native) return problems;
    // Only real native data may close references; an authored project is not a vanilla catalogue.
    for (const wave of project.waves ?? []) {
        const sources = uses.filter(use => use.waves.includes(wave.id));
        for (const use of sources.length ? sources : [undefined]) {
            const entry = use?.rows[0]?.event;
            const context = use ? waveHostLabels(project, use.host, entry, language) : {object: project.name, trigger: t('mapWaves.list.title', {}, language)};
            const name = t('mapWaves.resourceName', {level: project.name, wave: wave.name, where: [context.object, context.trigger].join(' · ')}, language);
            const settings = native.game.bindings?.blocks[wave.settings];
            const roots = waveLibraryReferenceRoots(wave, settings?.type === 'SurvivalWaveSettings' ? settings.id : wave.settings, name);
            for (const issue of waveReferenceClosure(roots, native.game, native.data).issues)
                problems.push({
                    code: 'wave_reference_missing',
                    wave: wave.id,
                    where: wave.name,
                    host: use?.host,
                    entry,
                    context,
                    text: waveReferenceIssueText(issue, language)
                });
        }
    }
    return problems;
}
