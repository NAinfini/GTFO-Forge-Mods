import {t} from '../../shared/i18n/i18n.ts';
import {deepCopyForgeJson} from '../json.ts';
import type {JsonValue} from '../contracts.ts';
import {nativeNumber, nativeObject, nativeObjects} from './map-native-values.ts';
import type {NativeEditingDocument, NativeGameData} from './map-native-types.ts';
import type {MapProject, MapWave, NativeBlock} from './map-types.ts';
import {createWave, nextWaveName, waveForSettingsId, wavesForHost, writeHostWaves, writeNativeWaveList} from './map-waves.ts';
import {eventWaveGroups, storedWaveHost, waveListHosts, waveListNativeRows, type MapWaveHost} from './map-wave-data.ts';
import {blockFor} from './map-native-lookup.ts';
import {editNativeBlock} from './map-native-document.ts';
import {waveHostNativeRows} from './map-wave-hosts.ts';
import {waveHostText} from './map-wave-places.ts';
import {ownScan, scanForHost, scanViewId, type ScanCoverageHost} from './map-scan-coverage.ts';

/** 刷怪处挑波次：每个宿主当前的一串波次（原版带来的一对也立刻看得见），以及把挑的编号写回去（第一次用原版那一对时收进本关波次清单）。
 *  波次面板、警报门与场景扫描、事件与目标表单、增援面板，以及 scan.setWaves 等命令共用。 */
const modeName = (mode: MapWave['mode']) => t('mapWaves.edit.mode.' + mode);
const pointText = (key: string) => t('mapWaves.points.' + key);
/** Imported vanilla pairs are visible immediately, without a write on opening the panel. */
export function wavePickerRows(project: MapProject, game: NativeEditingDocument, data: NativeGameData, host: MapWaveHost): MapWave[] {
    if (host.kind === 'event')
        return eventWaveGroups(waveHostNativeRows(host, game, data, project).map(row => row.node)).map(group => {
            const pair = nativeObject(group[0].EnemyWaveData) ?? group[0],
                settings = nativeNumber(pair.WaveSettings),
                population = nativeNumber(pair.WavePopulation);
            const wave = settings ? waveForSettingsId(game, project, settings) : undefined;
            if (wave) return wave;
            if (!settings || !population) throw Error(pointText('missing'));
            return {
                id: `imported-wave:${settings}:${population}`,
                name: waveHostText(host) + ' · ' + modeName('random'),
                mode: 'random' as const,
                settings: `imported:${settings}`,
                population,
                spawn: {kind: 'default' as const}
            };
        });
    const authored = wavesForHost(project, game, data, host);
    if (authored.length || host.kind === 'scan') return authored;
    return nativeWavePickerRows(
        host,
        waveHostNativeRows(host, game, data, project).map(row => row.node)
    );
}
/** A native row keeps its own pair even when its physical index now matches another saved host. */
export function nativeWavePickerRows(host: MapWaveHost, rows: readonly NativeBlock[]): MapWave[] {
    const keys =
        host.kind === 'scout'
            ? ['ScoutWaveSettings', 'ScoutWavePopulation']
            : host.kind === 'chained-puzzle'
              ? ['SurvivalWaveSettings', 'SurvivalWavePopulation']
              : ['WaveSettings', 'WavePopulation'];
    return rows.flatMap(node => {
        const settings = nativeNumber(node[keys[0]]),
            population = nativeNumber(node[keys[1]]);
        if (!settings || !population) return [];
        return [
            {
                id: `imported-wave:${settings}:${population}`,
                name: waveHostText(host) + ' · ' + modeName('random'),
                mode: 'random' as const,
                settings: `imported:${settings}`,
                population,
                spawn: {kind: 'default' as const}
            }
        ];
    });
}
/** First assignment imports a visible vanilla pair into the named list in that same transaction. */
export function resolveWavePickerIds(
    project: MapProject,
    game: NativeEditingDocument,
    data: NativeGameData,
    shown: readonly MapWave[],
    ids: readonly string[]
): string[] {
    const imported = new Map<string, string>();
    return ids.map(id => {
        if (project.waves?.some(wave => wave.id === id)) return id;
        const seen = imported.get(id);
        if (seen) return seen;
        const wave = shown.find(row => row.id === id);
        if (!wave?.settings.startsWith('imported:')) throw Error(t('map.changedProject'));
        const next = createWave(project, game, data, {
            name: nextWaveName(project, wave.name),
            mode: 'random',
            preset: Number(wave.settings.slice(9)),
            population: wave.population
        });
        imported.set(id, next);
        return next;
    });
}

/** 扫描宿主（门、场景扫描、目标扫描）的整套或第 scanIndex 个扫描挑的波次：第一次改先把这个宿主的扫描复制成本工程独占的一份，
 *  共用预设上已有的清单一起带过来，再写这一处。扫描波次面板与 scan.setWaves 共用。 */
export function assignScanWaves(
    edited: MapProject,
    draft: NativeEditingDocument,
    data: NativeGameData,
    owner: ScanCoverageHost,
    scanIndex: number | null,
    waveIds: readonly string[]
): void {
    const sourceId = scanForHost(draft, data, owner);
    const sourceOwner = sourceId === undefined ? undefined : storedWaveHost(draft, {kind: 'chained-puzzle', type: 'ChainedPuzzle', id: sourceId}).owner;
    const wholeWaves = sourceId === undefined ? [] : wavePickerRows(edited, draft, data, {kind: 'chained-puzzle', type: 'ChainedPuzzle', id: sourceId});
    const inherited = deepCopyForgeJson(
        (edited.waveHosts ?? []).filter(
            row => row.host.type === 'ChainedPuzzle' && row.host.owner === sourceOwner && (row.host.kind === 'chained-puzzle' || row.host.kind === 'scan')
        )
    );
    const id = scanViewId(draft, ownScan(edited, draft, data, owner))!;
    // A shared authored scan can have runtime-only lists with no native pair to
    // infer them from. Copy every list before changing one, keeping the old owner.
    if (id !== sourceId)
        for (const row of inherited) {
            const {owner: _owner, ...host} = row.host;
            writeHostWaves(edited, draft, data, {...host, id}, row.waves);
        }
    const ownedWhole: MapWaveHost = {kind: 'chained-puzzle', type: 'ChainedPuzzle', id};
    // Adding a per-scan wave must not erase the preset's existing whole-chain wave.
    if (scanIndex !== null) {
        const existing = wavePickerRows(edited, draft, data, ownedWhole);
        if (existing.some(wave => wave.settings.startsWith('imported:')))
            writeHostWaves(
                edited,
                draft,
                data,
                ownedWhole,
                resolveWavePickerIds(
                    edited,
                    draft,
                    data,
                    existing,
                    existing.map(wave => wave.id)
                )
            );
    }
    writeHostWaves(
        edited,
        draft,
        data,
        scanIndex === null ? ownedWhole : {kind: 'scan', type: 'ChainedPuzzle', id, scanIndex},
        resolveWavePickerIds(edited, draft, data, scanIndex === null ? wholeWaves : [], waveIds)
    );
}

/** 目标上的一串波次在哪：启动或撤离阶段的列表，或反应堆的第几波（从 0 数）。 */
export type ObjectiveWavePlace = 'WavesOnActivate' | 'WavesOnGotoWin' | {round: number};
const placeRows = (objective: NativeBlock, place: ObjectiveWavePlace): NativeBlock[] =>
    nativeObjects(typeof place === 'string' ? objective[place] : nativeObjects(objective.ReactorWaves)[place.round]?.EnemyWaves);

/** 这一处的主波次串：已有作者清单就是它，否则是第一条原版行；`others` 是不在这一串里的行。 */
export function objectiveWaveList(project: MapProject, game: NativeEditingDocument, data: NativeGameData, objectiveId: number, place: ObjectiveWavePlace) {
    const objective = blockFor(game, data, 'WardenObjective', objectiveId);
    if (!objective) throw Error(t('map.changedProject'));
    const target: MapWaveHost =
        typeof place === 'string'
            ? {kind: 'objective', type: 'WardenObjective', id: objectiveId, field: place}
            : {kind: 'reactor', type: 'WardenObjective', id: objectiveId, wave: place.round};
    const lists = waveListHosts(project, game, target, placeRows(objective, place)),
        selected = lists.find(row => row.authored) ?? lists[0],
        host: MapWaveHost = selected?.host ?? (typeof place === 'string' ? {...target, index: 0} : {...target, enemy: 0}),
        first = selected?.row,
        authored = selected?.authored === true;
    return {
        lists,
        host,
        first,
        authored,
        others: lists.filter(row => row !== selected),
        waves: authored ? wavePickerRows(project, game, data, host) : first ? nativeWavePickerRows(host, [first]) : []
    };
}

/** 改这一处的主波次串：已有作者清单就改清单，原版行第一次改时连行一起收进清单。目标面板与 `objective.setWaves`、`reactorWave.set` 共用。 */
export function assignObjectiveWaves(
    edited: MapProject,
    draft: NativeEditingDocument,
    data: NativeGameData,
    objectiveId: number,
    place: ObjectiveWavePlace,
    waveIds: readonly string[],
    patch: {delay?: number} = {}
): void {
    const {host, first, authored, waves} = objectiveWaveList(edited, draft, data, objectiveId, place);
    editNativeBlock(draft, data, 'WardenObjective', objectiveId, () => {
        const target = {...host, ...(patch.delay !== undefined ? {delay: patch.delay} : {})},
            resolved = resolveWavePickerIds(edited, draft, data, waves, waveIds);
        if (authored) writeHostWaves(edited, draft, data, target, resolved);
        else writeNativeWaveList(edited, draft, data, target, first, resolved);
    });
}

/** 距离、警报、出现时机这些写在这一串展开出来的每一行上（重展开时照第一行抄）。 */
export function setObjectiveWaveRows(
    edited: MapProject,
    draft: NativeEditingDocument,
    data: NativeGameData,
    objectiveId: number,
    place: ObjectiveWavePlace,
    patch: Readonly<Record<string, JsonValue>>
): void {
    const {host, authored} = objectiveWaveList(edited, draft, data, objectiveId, place);
    editNativeBlock(draft, data, 'WardenObjective', objectiveId, objective => {
        const rows = waveListNativeRows(storedWaveHost(draft, host), placeRows(objective, place), !authored, authored);
        if (!rows.length) throw Error(t('map.changedProject'));
        for (const row of rows) Object.assign(row, patch);
    });
}
