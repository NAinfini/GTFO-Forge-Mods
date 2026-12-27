import {t as englishErrorText} from '../../shared/i18n/i18n.ts';
import {collectNativeEvents, type NativeEventEntry} from './map-native-event-index.ts';
import {blockFor} from './map-native-lookup.ts';
import {editNativeBlock} from './map-native-document.ts';
import {isNativeBlock, nativeNumber, nativeString} from './map-native-values.ts';
import {nativeDependencies} from './map-native-references.ts';
import type {NativeDataBlock, NativeEditingDocument, NativeGameData, NativeGameDocument} from './map-native-types.ts';
import {copyNativeAuthoredValue, decodeNativeFields} from './map-native-codec.ts';
import {isExclusiveNativeBlock} from './map-native-block-use.ts';
import type {MapProject, NativeBlock, NativeMapProject} from './map-types.ts';
import {chooseScanSource, releaseCustomScan, scanSourceMode, type ScanSourceChoice} from './map-scan-source.ts';
import type {JsonValue} from '../contracts.ts';
import {ownScan, scanViewId} from './map-scan-coverage.ts';

export type SceneScanPlacement = NativeBlock & {
    authorId?: string;
    ChainedPuzzle?: number;
    WorldEventObjectFilter?: string;
    EventsOnScanDone?: NativeBlock[];
    authorPlacement?: {roomId: string; position: [number, number, number]};
};
export type AuthoredSceneScanPlacement = SceneScanPlacement & {authorId: string};
export interface SceneScanRow {
    layoutId: number;
    zoneIndex: number;
    placement: SceneScanPlacement;
}
/** 一个能装扫描的宿主：原版某个预制件里带名字的扫描点，`layoutId`/`zoneIndex`/`zoneId` 是工程里摆着这个预制件的区域。 */
interface SceneScanHost {
    key: string;
    prefab: string;
    filter: string;
    scanId: number;
    layoutId: number;
    zoneIndex: number;
    zoneId: string;
    available: boolean;
}
/** 新装的场景扫描是“原版扫描”：直接引用 `scanId` 这个原版预设，不复制；要自己排轮次就在它的扫描区切到“自定义扫描”。 */
export interface CreateSceneScanOptions {
    layoutId: number;
    zoneIndex: number;
    hostKey: string;
    scanId: number;
}

const blocks = (value: JsonValue | undefined, label = 'native block list'): NativeBlock[] => {
    if (value === undefined) return [];
    if (!Array.isArray(value) || !value.every(isNativeBlock)) throw Error(englishErrorText('authoringMessages.englisherrors.sceneScanData'));
    return value;
};
const numberField = (value: NativeBlock, key: string): number | undefined => nativeNumber(value[key]);
const stringField = (value: NativeBlock, key: string): string | undefined => nativeString(value[key]);

export function sceneScans(game: NativeGameDocument, data: NativeGameData): SceneScanRow[] {
    const rows: SceneScanRow[] = [];
    for (const {id, block} of nativeDependencies(game, data).blocks) {
        if (!Array.isArray(block.Zones)) continue;
        for (const zone of blocks(block.Zones)) {
            const zoneIndex = numberField(zone, 'LocalIndex');
            if (zoneIndex === undefined) continue;
            for (const placement of blocks(zone.WorldEventChainedPuzzleDatas)) rows.push({layoutId: id, zoneIndex, placement});
        }
    }
    return rows;
}

export function sceneScan(game: NativeGameDocument, data: NativeGameData, placementId: string): SceneScanRow {
    const matches = sceneScans(game, data).filter(row => row.placement.authorId === placementId);
    if (matches.length !== 1) throw Error(englishErrorText('authoringMessages.englisherrors.sceneScanMissing'));
    return matches[0];
}

/** 整关能装扫描的宿主：原版关卡里装过扫描的预制件扫描点，落在工程里摆着同一预制件的区域上。
 *  扫描点按名字找，所以这个预制件在整关只能摆一次；名字已经装过扫描的不能再装（`available`）。 */
export function sceneScanHosts(project: NativeMapProject, game: NativeGameDocument, data: NativeGameData): SceneScanHost[] {
    const prefabs = (zoneId: string): string[] => project.rooms.flatMap(room => (room.zoneId === zoneId && room.sourcePrefab ? [room.sourcePrefab] : []));
    const zones = Object.entries(game.bindings?.zones ?? {}).flatMap(([zoneId, binding]) => {
        const layoutId = game.bindings?.layouts[binding.layoutId]?.id;
        return layoutId === undefined ? [] : [{zoneId, layoutId, zoneIndex: binding.index, prefabs: prefabs(zoneId)}];
    });
    const placed = zones.flatMap(zone => zone.prefabs),
        used = new Set(sceneScans(game, data).map(row => row.placement.WorldEventObjectFilter));
    const hosts = new Map<string, SceneScanHost>();
    for (const layout of data.LevelLayout?.Blocks ?? []) {
        for (const zone of blocks(layout.Zones)) {
            const prefab = stringField(zone, 'CustomGeomorph');
            if (!prefab) continue;
            for (const placement of blocks(zone.WorldEventChainedPuzzleDatas)) {
                const scanId = numberField(placement, 'ChainedPuzzle'),
                    filter = stringField(placement, 'WorldEventObjectFilter');
                if (!scanId || !filter) continue;
                for (const target of zones.filter(row => row.prefabs.includes(prefab))) {
                    const key = target.zoneId + '|' + prefab + '|' + filter;
                    if (!hosts.has(key))
                        hosts.set(key, {
                            key,
                            prefab,
                            filter,
                            scanId,
                            layoutId: target.layoutId,
                            zoneIndex: target.zoneIndex,
                            zoneId: target.zoneId,
                            available: placed.filter(candidate => candidate === prefab).length === 1 && !used.has(filter)
                        });
                }
            }
        }
    }
    return [...hosts.values()];
}

export function listSceneScanHosts(
    project: NativeMapProject,
    game: NativeGameDocument,
    data: NativeGameData,
    layoutId: number,
    zoneIndex: number
): SceneScanHost[] {
    return sceneScanHosts(project, game, data).filter(host => host.layoutId === layoutId && host.zoneIndex === zoneIndex);
}

function cloneScan(game: NativeEditingDocument, data: NativeGameData, scanId: number): NativeBlock & {persistentID: number} {
    const source = blockFor(game, data, 'ChainedPuzzle', scanId);
    if (!source) throw Error(englishErrorText('authoringMessages.englisherrors.scanMissing'));
    let id = 3000000;
    while (blockFor(game, data, 'ChainedPuzzle', id)) id++;
    const decoded = decodeNativeFields(source, 'ChainedPuzzle', game.bindings);
    return {...copyNativeAuthoredValue(decoded), persistentID: id, name: `${typeof source.name === 'string' ? source.name : scanId} · scene copy`};
}

export function createSceneScan(
    project: NativeMapProject,
    game: NativeEditingDocument,
    data: NativeGameData,
    {layoutId, zoneIndex, hostKey, scanId}: CreateSceneScanOptions
): string {
    const host = listSceneScanHosts(project, game, data, layoutId, zoneIndex).find(candidate => candidate.key === hostKey);
    if (!host?.available) throw Error(englishErrorText('authoringMessages.englisherrors.sceneHost'));
    if (scanSourceMode(data, scanId) !== 'vanilla') throw Error(englishErrorText('authoringMessages.englisherrors.scanPreset'));
    const placement: AuthoredSceneScanPlacement = {
        authorId: crypto.randomUUID(),
        ChainedPuzzle: scanId,
        WorldEventObjectFilter: host.filter,
        EventsOnScanDone: []
    };
    editNativeBlock(game, data, 'LevelLayout', layoutId, layout => {
        const zone = blocks(layout.Zones, 'LevelLayout.Zones').find(candidate => numberField(candidate, 'LocalIndex') === zoneIndex);
        if (!zone) throw Error(englishErrorText('authoringMessages.englisherrors.sceneZone'));
        if (zone.WorldEventChainedPuzzleDatas !== undefined && !Array.isArray(zone.WorldEventChainedPuzzleDatas))
            throw Error(englishErrorText('authoringMessages.englisherrors.scenePlacement'));
        const placements = Array.isArray(zone.WorldEventChainedPuzzleDatas) ? zone.WorldEventChainedPuzzleDatas : [];
        zone.WorldEventChainedPuzzleDatas = [...placements, placement];
    });
    return placement.authorId;
}

function copySceneScan(game: NativeEditingDocument, data: NativeGameData, placementId: string): number {
    const {layoutId, zoneIndex, placement} = sceneScan(game, data, placementId);
    const sourceId = placement.ChainedPuzzle;
    if (!sourceId) throw Error(englishErrorText('authoringMessages.englisherrors.scenePresetMissing'));
    const scan = cloneScan(game, data, sourceId);
    (game.blocks.ChainedPuzzle ??= []).push(scan);
    editNativeBlock(game, data, 'LevelLayout', layoutId, layout => {
        const zone = blocks(layout.Zones, 'LevelLayout.Zones').find(candidate => numberField(candidate, 'LocalIndex') === zoneIndex);
        const target = zone && blocks(zone.WorldEventChainedPuzzleDatas).find(row => row.authorId === placementId);
        if (!target) throw Error(englishErrorText('authoringMessages.englisherrors.sceneScanMissing'));
        target.ChainedPuzzle = scan.persistentID;
    });
    return scan.persistentID;
}

function canEditSceneScan(game: NativeGameDocument, data: NativeGameData, placementId: string): boolean {
    const preset = sceneScan(game, data, placementId).placement.ChainedPuzzle;
    return typeof preset === 'number' && isExclusiveNativeBlock(game, data, 'ChainedPuzzle', preset);
}

export function sceneScanStartFilter(game: NativeGameDocument, data: NativeGameData, placementId: string): string {
    const {placement} = sceneScan(game, data, placementId);
    const preset = placement.ChainedPuzzle,
        filter = placement.WorldEventObjectFilter;
    if (!preset || !blockFor(game, data, 'ChainedPuzzle', preset) || typeof filter !== 'string' || !filter.trim())
        throw Error(englishErrorText('authoringMessages.englisherrors.sceneFilter'));
    return filter;
}

/** 场景扫描换成原版预设或空白自定义（二选一，合同 §4.2.9）：只归它的自定义块和块上的覆盖行一起清掉。
 *  新的自定义扫描圈默认就放在扫描点上（场景扫描就是为这个扫描点装的），作者可以再改成随机。 */
export function setSceneScanSource(
    project: MapProject,
    game: NativeEditingDocument,
    data: NativeGameData,
    placementId: string,
    choice: ScanSourceChoice
): void {
    const {layoutId, zoneIndex, placement} = sceneScan(game, data, placementId);
    const id = chooseScanSource(
        project,
        game,
        data,
        nativeNumber(placement.ChainedPuzzle),
        choice,
        id =>
            editNativeBlock(game, data, 'LevelLayout', layoutId, layout => {
                const zone = blocks(layout.Zones, 'LevelLayout.Zones').find(candidate => numberField(candidate, 'LocalIndex') === zoneIndex);
                const target = zone && blocks(zone.WorldEventChainedPuzzleDatas).find(row => row.authorId === placementId);
                if (!target) throw Error(englishErrorText('authoringMessages.englisherrors.sceneScanMissing'));
                target.ChainedPuzzle = id;
            }),
        'Custom scene scan'
    );
    if (choice.mode === 'custom')
        editNativeBlock(game, data, 'ChainedPuzzle', id, scan => {
            scan.UseRandomPositions = false;
        });
    if (placement.authorPlacement) {
        const puzzle = ownScan(project, game, data, {kind: 'scene', placementId});
        editNativeBlock(game, data, 'ChainedPuzzle', scanViewId(game, puzzle)!, scan => {
            scan.UseRandomPositions = false;
        });
    }
}

export function removeSceneScan(project: MapProject, game: NativeEditingDocument, data: NativeGameData, placementId: string): void {
    const {layoutId, zoneIndex, placement} = sceneScan(game, data, placementId);
    releaseCustomScan(project, game, data, nativeNumber(placement.ChainedPuzzle));
    editNativeBlock(game, data, 'LevelLayout', layoutId, layout => {
        const zone = blocks(layout.Zones, 'LevelLayout.Zones').find(candidate => numberField(candidate, 'LocalIndex') === zoneIndex);
        if (!zone) throw Error(englishErrorText('authoringMessages.englisherrors.sceneZone'));
        zone.WorldEventChainedPuzzleDatas = blocks(zone.WorldEventChainedPuzzleDatas).filter(row => row.authorId !== placementId);
    });
}

/** 换掉扫描完成时的事件：去掉 `drop` 认出的那些，再在末尾接上 `additions`。 */
export function replaceSceneScanEvents(
    game: NativeGameDocument,
    data: NativeGameData,
    placementId: string,
    drop: (event: NativeBlock, index: number) => boolean,
    additions: NativeBlock[]
): void {
    const {layoutId, zoneIndex} = sceneScan(game, data, placementId);
    editNativeBlock(game, data, 'LevelLayout', layoutId, layout => {
        const zone = blocks(layout.Zones, 'LevelLayout.Zones').find(candidate => numberField(candidate, 'LocalIndex') === zoneIndex);
        const target = zone && blocks(zone.WorldEventChainedPuzzleDatas).find(row => row.authorId === placementId);
        if (!target) throw Error(englishErrorText('authoringMessages.englisherrors.sceneScanMissing'));
        const current = blocks(target.EventsOnScanDone, 'scene scan events');
        target.EventsOnScanDone = [...current.filter((event, index) => !drop(event, index)), ...additions];
    });
}

/** 改这个场景扫描用的扫描：和别处共用的扫描先复制一份独立的再改，别处不受影响。 */
export function editSceneScan(game: NativeEditingDocument, data: NativeGameData, placementId: string, update: (scan: NativeDataBlock) => void): void {
    if (!canEditSceneScan(game, data, placementId)) copySceneScan(game, data, placementId);
    const preset = sceneScan(game, data, placementId).placement.ChainedPuzzle;
    if (typeof preset !== 'number') throw Error(englishErrorText('authoringMessages.englisherrors.scenePresetMissing'));
    editNativeBlock(game, data, 'ChainedPuzzle', preset, update);
}

export function sceneScanStartEvents(game: NativeGameDocument, data: NativeGameData, placementId: string): NativeEventEntry[] {
    const filter = sceneScan(game, data, placementId).placement.WorldEventObjectFilter;
    return [{type: 'Rundown', id: 0, block: game.level}, ...nativeDependencies(game, data).blocks]
        .flatMap(({type, id, block}) => collectNativeEvents(type, id, block))
        .filter(entry => entry.kind === 'warden' && entry.event.Type === 22 && entry.event.WorldEventObjectFilter === filter);
}
