import {formatVersion} from '../forge-version.ts';
import type {MapWaveResource, WaveResourceRow} from './map-wave-resources.ts';
import type {NativeEditingDocument} from './map-native-types.ts';
import {restoreWaveHost, waveHostKey, waveMemberCount, type MapWaveAnchor, type MapWaveHost} from './map-wave-data.ts';
import type {NativeBlock} from './map-types.ts';
import type {NativeEventEntry} from './map-native-event-index.ts';
import {nativeNumber, nativeObject} from './map-native-values.ts';

type HostRow = {node: NativeBlock; event?: NativeEventEntry};
/** The same trigger rejection gate used by the checklist and the generated runtime behavior. */
export function waveHostRuntimeReason(host: Pick<MapWaveHost, 'kind' | 'field' | 'alarm'>, rows: readonly HostRow[]): string | undefined {
    if (!rows.length) return 'missing';
    if (host.alarm === true || rows.some(({node}) => node.TriggerAlarm === true || nativeObject(node.EnemyWaveData)?.TriggerAlarm === true)) return 'alarm';
    // A scan has no per-component native carrier. Its runtime action reads the puzzle's native
    // area distance and live component node. Every other converted carrier must match the long
    // native entry's defaults; message/filter semantics stay on an intact native carrier.
    if (
        rows.some(({node}) => {
            const wave = nativeObject(node.EnemyWaveData) ?? node;
            if (host.kind === 'scan' || host.kind === 'chained-puzzle') return false;
            return (
                (nativeNumber(wave.SpawnDelay) ?? 0) !== 0 ||
                (nativeNumber(wave.AreaDistance) ?? 2) !== 2 ||
                (wave.IntelMessage !== undefined && wave.IntelMessage !== 0 && wave.IntelMessage !== '') ||
                (typeof wave.WorldEventObjectFilterSpawnPoint === 'string' && wave.WorldEventObjectFilterSpawnPoint !== '')
            );
        })
    )
        return 'parameters';
    if (host.kind === 'scan' || host.kind === 'chained-puzzle') return;
    if (host.kind === 'objective') return host.field === 'WavesOnGotoWin' ? 'exit' : 'objective';
    if (host.kind === 'reactor' || host.kind === 'scout') return host.kind;
    return 'event';
}

/** Resource ownership and native projection metadata. Runtime hosts execute only through ordinary level plans. */
export interface WaveHostProgram {
    level: string;
    host: MapWaveHost;
    trigger?: {capabilityId: 'forge.trigger.objective.scan_started'; resource: number; scanIndex: number};
    readiness: 'native' | 'runtime-required';
    /** after is set on an entry an earlier entry of the same list starts (the game side owes it a start after a checkpoint restore). */
    steps: {capabilityId: 'forge.action.map.wave_start'; wave: {id: string; revision: string}; after?: MapWaveAnchor}[];
}
export interface WaveResourceDocument {
    schemaVersion: string;
    waves: WaveResourceRow[];
    hosts: WaveHostProgram[];
}

export function waveHostRequiresRuntime(rows: readonly MapWaveResource[]): boolean {
    // An entry started by an earlier entry is always a Forge start (its generated behavior), whatever the host.
    return rows.some(
        row => !row.after && (row.assignment?.host.kind === 'scan' || !row.composition || row.members?.length !== waveMemberCount(row.composition))
    );
}

export function waveHostPrograms(
    resources: readonly MapWaveResource[],
    level: string,
    game: NativeEditingDocument,
    ids: ReadonlyMap<string, number>
): WaveHostProgram[] {
    const groups = new Map<string, MapWaveResource[]>();
    for (const resource of resources)
        if (resource.assignment) {
            const key = waveHostKey(resource.assignment.host);
            groups.set(key, [...(groups.get(key) ?? []), resource]);
        }
    return [...groups.values()].map(rows => {
        rows.sort((a, b) => a.ordinal - b.ordinal);
        const host = restoreWaveHost(game, rows[0].assignment!.host),
            puzzleOwner = rows[0].puzzleOwner ?? rows[0].members?.[0]?.puzzleOwner;
        if (puzzleOwner) host.id = game.bindings.blocks[puzzleOwner].id;
        host.id = ids.get(`${host.type}:${host.id}`) ?? host.id;
        const scan = host.kind === 'scan';
        return {
            level,
            host,
            readiness: waveHostRequiresRuntime(rows) ? 'runtime-required' : 'native',
            ...(scan ? {trigger: {capabilityId: 'forge.trigger.objective.scan_started' as const, resource: host.id, scanIndex: host.scanIndex!}} : {}),
            steps: rows.map(row => ({
                capabilityId: 'forge.action.map.wave_start' as const,
                wave: {id: row.address, revision: row.revision},
                ...(row.after ? {after: {...row.after}} : {})
            }))
        };
    });
}

export function waveResourceDocument(waves: WaveResourceRow[], hosts: WaveHostProgram[]): WaveResourceDocument {
    return {schemaVersion: formatVersion, waves, hosts};
}
export function remapWaveResourceDocument(document: WaveResourceDocument, numberFor: (type: string, id: number) => number): WaveResourceDocument {
    const nativeLevel = (reference: string) => reference.replace(/^[0-9]+:/, value => numberFor('Rundown', Number(value.slice(0, -1))) + ':');
    const nativePair = (row: {settingsId: number; populationId: number}) => ({
        settingsId: numberFor('SurvivalWaveSettings', row.settingsId),
        populationId: numberFor('SurvivalWavePopulation', row.populationId)
    });
    return {
        ...document,
        waves: document.waves.map(row => ({
            ...row,
            level: nativeLevel(row.level),
            ...nativePair(row),
            ...(row.members ? {members: row.members.map(nativePair)} : {})
        })),
        hosts: document.hosts.map(program => ({
            ...program,
            level: nativeLevel(program.level),
            host: {...program.host, id: program.host.type === 'Rundown' ? 0 : numberFor(program.host.type, program.host.id)},
            ...(program.trigger ? {trigger: {...program.trigger, resource: numberFor('ChainedPuzzle', program.trigger.resource)}} : {})
        }))
    };
}
