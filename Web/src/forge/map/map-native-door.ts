import {isExclusiveNativeBlock} from './map-native-block-use.ts';
import {nextWaveBlockId} from './map-native-ids.ts';
import {copyNativeAuthoredValue, decodeNativeFields} from './map-native-codec.ts';
import {blockFor} from './map-native-lookup.ts';
import {editNativeBlock} from './map-native-document.ts';
import {nativeNumber, nativeObject, nativeObjects} from './map-native-values.ts';
import {type NativeDataBlock, type NativeEditingDocument, type NativeGameData, type NativeGameDocument} from './map-native-types.ts';
import type {MapDoorLockText, MapProject, NativeBlock} from './map-types.ts';
import type {JsonValue} from '../contracts.ts';
import {setBloodDoor} from './map-blood-door.ts';
import {chooseScanSource, clearScanSource, type ScanSourceChoice} from './map-scan-source.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {singleTextResource} from '../text-resource.ts';

function findZone(game: Pick<NativeGameDocument, 'blocks'>, data: NativeGameData, layoutId: number, zoneIndex: number): NativeBlock | undefined {
    return nativeObjects(blockFor(game, data, 'LevelLayout', layoutId)?.Zones).find(zone => nativeNumber(zone.LocalIndex) === zoneIndex);
}

/** 次要 / 附加层的布局：它的 0 号区域是隔离门后面的根区域，入口就是那扇隔离门。 */
export function bulkheadLayout(game: Pick<NativeGameDocument, 'level'>, layoutId: number): boolean {
    const level = game.level;
    return (
        (level.SecondaryLayerEnabled === true && nativeNumber(level.SecondaryLayout) === layoutId) ||
        (level.ThirdLayerEnabled === true && nativeNumber(level.ThirdLayout) === layoutId)
    );
}
/** 这个区域有没有入口门：主层的 0 号区域是出生区域（BuildFromLocalIndex 指向自己），原版没有它的入口门；
 *  次要 / 附加层的 0 号区域从隔离门进入，它的 `ChainedPuzzleToEnter` 就是隔离门上的扫描（原版 24 个层根区域里 8 个带警报扫描）。 */
const hasEntrance = (game: Pick<NativeGameDocument, 'level'>, layoutId: number, zoneIndex: number) => zoneIndex !== 0 || bulkheadLayout(game, layoutId);
function entranceZone(game: Pick<NativeGameDocument, 'blocks' | 'level'>, data: NativeGameData, layoutId: number, zoneIndex: number): NativeBlock {
    const zone = findZone(game, data, layoutId, zoneIndex);
    if (!zone || !hasEntrance(game, layoutId, zoneIndex)) throw Error(t('mapDoorInspector.errors.noEntrance'));
    return zone;
}

function setDoorScan(game: NativeGameDocument, data: NativeGameData, layoutId: number, zoneIndex: number, scanId: number): void {
    entranceZone(game, data, layoutId, zoneIndex);
    if (!Number.isSafeInteger(scanId) || scanId < 0 || (scanId !== 0 && !blockFor(game, data, 'ChainedPuzzle', scanId))) {
        throw Error(t('mapDoorInspector.errors.scanMissing'));
    }
    editNativeBlock(game, data, 'LevelLayout', layoutId, layout => {
        const zone = nativeObjects(layout.Zones).find(candidate => nativeNumber(candidate.LocalIndex) === zoneIndex);
        if (!zone) throw Error(t('mapDoorInspector.errors.zoneMissing'));
        zone.ChainedPuzzleToEnter = scanId;
    });
}

/** 门口扫描换成原版预设或空白自定义（二选一，合同 §4.2.9）：另一边的内容一起清掉。
 *  自定义是一个只归这扇门的空白块（没有轮次，作者逐轮添加），不从任何原版预设复制。 */
export function setDoorScanSource(
    game: NativeEditingDocument,
    data: NativeGameData,
    layoutId: number,
    zoneIndex: number,
    project: MapProject,
    choice: ScanSourceChoice
): void {
    const current = nativeNumber(entranceZone(game, data, layoutId, zoneIndex).ChainedPuzzleToEnter);
    chooseScanSource(project, game, data, current, choice, id => setDoorScan(game, data, layoutId, zoneIndex, id), 'Custom entrance scan');
}
/** 门不再要扫描：自定义块一起删掉。 */
export function clearDoorScan(game: NativeEditingDocument, data: NativeGameData, layoutId: number, zoneIndex: number, project: MapProject): void {
    clearScanSource(project, game, data, nativeNumber(entranceZone(game, data, layoutId, zoneIndex).ChainedPuzzleToEnter), id =>
        setDoorScan(game, data, layoutId, zoneIndex, id)
    );
}
/** 新警报用的敌人：原版警报扫描里用得最多的那一对刷怪节奏与敌人组合（作者之后再改）。 */
function defaultAlarmWave(data: NativeGameData): {settings: number; population: number} {
    const counts = new Map<string, {settings: number; population: number; count: number}>();
    for (const scan of data.ChainedPuzzle?.Blocks ?? []) {
        const settings = nativeNumber(scan.SurvivalWaveSettings),
            population = nativeNumber(scan.SurvivalWavePopulation);
        if (scan.TriggerAlarmOnActivate !== true || !settings || !population) continue;
        const key = settings + ':' + population,
            row = counts.get(key) ?? {settings, population, count: 0};
        row.count++;
        counts.set(key, row);
    }
    const best = [...counts.values()].sort((a, b) => b.count - a.count)[0];
    if (!best) throw Error(t('mapDoorInspector.errors.alarmDefaultsMissing'));
    return {settings: best.settings, population: best.population};
}

/** 门口扫描的四种样子：没有扫描、普通扫描、警报（扫完停刷）、错误警报（扫完仍刷，要在终端上关）。 */
export type DoorScanMode = 'none' | 'scan' | 'alarm' | 'error';
export function doorScanMode(scan: NativeBlock | undefined): DoorScanMode {
    if (!scan) return 'none';
    if (scan.TriggerAlarmOnActivate !== true) return 'scan';
    return scan.DisableSurvivalWaveOnComplete === true ? 'alarm' : 'error';
}
/** 每种扫描方式在原版里用得最多的警报名（普通扫描 "Scan"、警报 "Class IV Alarm"、错误警报 "Class ://ERROR! Alarm"）。 */
export function defaultAlarmName(data: NativeGameData, mode: Exclude<DoorScanMode, 'none'>): string {
    const counts = new Map<string, number>();
    for (const scan of data.ChainedPuzzle?.Blocks ?? []) {
        const name = typeof scan.PublicAlarmName === 'string' ? scan.PublicAlarmName.trim() : '';
        if (name && doorScanMode(scan) === mode) counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
}
/** 把一个自定义扫描改成某种方式（门的扫描和场景扫描共用）：变成警报时还没有敌人就用原版最常见的一对；
 *  原生字符串还是默认名（或未填写）时写入新方式的英文原文；已有作者文字资源保持原样。 */
export function applyScanMode(scan: NativeBlock, data: NativeGameData, mode: Exclude<DoorScanMode, 'none'>): void {
    const defaults = new Set(['', ...(['scan', 'alarm', 'error'] as const).map(row => defaultAlarmName(data, row))]);
    const current = scan.PublicAlarmName;
    if (current == null || (typeof current === 'string' && defaults.has(current.trim())))
        scan.PublicAlarmName = singleTextResource(defaultAlarmName(data, mode), 'English');
    if (mode === 'scan') {
        scan.TriggerAlarmOnActivate = false;
        scan.SurvivalWaveSettings = 0;
        scan.SurvivalWavePopulation = 0;
        return;
    }
    scan.TriggerAlarmOnActivate = true;
    if (!nativeNumber(scan.SurvivalWaveSettings) || !nativeNumber(scan.SurvivalWavePopulation)) {
        const wave = defaultAlarmWave(data);
        scan.SurvivalWaveSettings = wave.settings;
        scan.SurvivalWavePopulation = wave.population;
    }
    scan.DisableSurvivalWaveOnComplete = mode === 'alarm';
}

/** 检查点门的入口仍然是同一扇安全门，只是复位语义不同。 */
export function setDoorCheckpoint(game: NativeGameDocument, data: NativeGameData, layoutId: number, zoneIndex: number, enabled: boolean): void {
    entranceZone(game, data, layoutId, zoneIndex);
    editNativeBlock(game, data, 'LevelLayout', layoutId, layout => {
        const zone = nativeObjects(layout.Zones).find(candidate => nativeNumber(candidate.LocalIndex) === zoneIndex);
        if (!zone) throw Error(t('mapDoorInspector.errors.zoneMissing'));
        zone.IsCheckpointDoor = enabled;
    });
}

/** 血门写在入口区域自己的 `ActiveEnemyWave` 上：门前一组、门后一组与次数。 */
export function setDoorBloodWave(
    game: NativeGameDocument,
    data: NativeGameData,
    layoutId: number,
    zoneIndex: number,
    value: Parameters<typeof setBloodDoor>[1]
): void {
    entranceZone(game, data, layoutId, zoneIndex);
    editNativeBlock(game, data, 'LevelLayout', layoutId, layout => {
        const zone = nativeObjects(layout.Zones).find(candidate => nativeNumber(candidate.LocalIndex) === zoneIndex);
        if (!zone) throw Error(t('mapDoorInspector.errors.zoneMissing'));
        setBloodDoor(zone, value);
    });
}

/** Copy the selected scan and rebind only this entrance before authoring it. */
function copyDoorScan(game: NativeEditingDocument, data: NativeGameData, layoutId: number, zoneIndex: number): number {
    const zone = findZone(game, data, layoutId, zoneIndex);
    const sourceId = nativeNumber(zone?.ChainedPuzzleToEnter);
    const source = sourceId === undefined ? undefined : blockFor(game, data, 'ChainedPuzzle', sourceId);
    if (!source) throw Error(t('mapDoorInspector.errors.selectScan'));
    let id = 3_000_000;
    while (blockFor(game, data, 'ChainedPuzzle', id)) id++;
    const copy: NativeDataBlock = {
        ...copyNativeAuthoredValue(decodeNativeFields(source, 'ChainedPuzzle', game.bindings)),
        persistentID: id,
        name: (source.name ?? 'ChainedPuzzle') + ' · copy'
    };
    if (!hasEntrance(game, layoutId, zoneIndex)) throw Error(t('mapDoorInspector.errors.noEntrance'));
    (game.blocks.ChainedPuzzle ??= []).push(copy);
    setDoorScan(game, data, layoutId, zoneIndex, id);
    return id;
}

/** Count schema-defined references, including authored blocks not currently reachable. */
function canEditDoorScan(game: NativeGameDocument, data: NativeGameData, layoutId: number, zoneIndex: number): boolean {
    const id = nativeNumber(findZone(game, data, layoutId, zoneIndex)?.ChainedPuzzleToEnter);
    return isExclusiveNativeBlock(game, data, 'ChainedPuzzle', id);
}

/** Editing one door must not modify a base/shared scan, wave or population. */
export function editDoorAlarm(
    game: NativeEditingDocument,
    data: NativeGameData,
    layoutId: number,
    zoneIndex: number,
    part: 'scan' | 'wave' | 'population',
    update: (value: NativeDataBlock) => void
): void {
    if (!canEditDoorScan(game, data, layoutId, zoneIndex)) copyDoorScan(game, data, layoutId, zoneIndex);
    const zone = entranceZone(game, data, layoutId, zoneIndex);
    const scanId = nativeNumber(zone.ChainedPuzzleToEnter);
    const scan = scanId === undefined ? undefined : blockFor(game, data, 'ChainedPuzzle', scanId);
    if (!scan) throw Error(t('mapDoorInspector.errors.scanMissing'));
    if (part === 'scan') {
        update(scan);
        return;
    }
    const type = part === 'wave' ? 'SurvivalWaveSettings' : 'SurvivalWavePopulation';
    const sourceId = nativeNumber(scan[type]);
    if (sourceId === undefined) throw Error(t(part === 'wave' ? 'mapDoorInspector.errors.waveMissing' : 'mapDoorInspector.errors.enemiesMissing'));
    const source = blockFor(game, data, type, sourceId);
    if (!source) throw Error(t(part === 'wave' ? 'mapDoorInspector.errors.waveMissing' : 'mapDoorInspector.errors.enemiesMissing'));
    let targetId = sourceId;
    if (!isExclusiveNativeBlock(game, data, type, sourceId)) {
        targetId = nextWaveBlockId(game, data, type === 'SurvivalWavePopulation' ? 'SurvivalWavePopulation' : 'SurvivalWaveSettings');
        const copy: NativeDataBlock = {
            ...copyNativeAuthoredValue(source),
            persistentID: targetId,
            name: (source.name ?? type) + ' · door'
        };
        (game.blocks[type] ??= []).push(copy);
        scan[type] = targetId;
    }
    const target = blockFor(game, data, type, targetId);
    if (!target) throw Error(t(part === 'wave' ? 'mapDoorInspector.errors.waveMissing' : 'mapDoorInspector.errors.enemiesMissing'));
    update(target);
}

/** 门后区域自己的一处原版字段（错误警报的关警报终端、区域里的固定扫描点）：只改这一扇门的入口区域。 */
export function editDoorZone(game: NativeGameDocument, data: NativeGameData, layoutId: number, zoneIndex: number, update: (zone: NativeBlock) => void): void {
    entranceZone(game, data, layoutId, zoneIndex);
    editNativeBlock(game, data, 'LevelLayout', layoutId, layout => {
        const zone = nativeObjects(layout.Zones).find(candidate => nativeNumber(candidate.LocalIndex) === zoneIndex);
        if (!zone) throw Error(t('mapDoorInspector.errors.zoneMissing'));
        update(zone);
    });
}

/** 一扇门在原生数据里的入口：门后区域所在的布局与它的序号。主层出生区域没有入口门，读不出时抛错。门面板与门命令共用。 */
export function doorEntrance(game: NativeEditingDocument, zoneId: string): {layoutId: number; zoneIndex: number} {
    const binding = game.bindings.zones[zoneId];
    const layoutBinding = binding ? game.bindings.layouts[binding.layoutId] : undefined;
    if (!binding || !layoutBinding || (binding.index === 0 && !bulkheadLayout(game, layoutBinding.id)))
        throw Error(t('mapDoorInspector.securityScansRequireAnEntranceBetweenZones'));
    return {layoutId: layoutBinding.id, zoneIndex: binding.index};
} /** 门锁着时的进度提示（`ProgressionPuzzleToEnter.CustomText`），写在门后区域上。门面板与 `door.set` 共用。 */
export function setDoorProgressionText(game: NativeGameDocument, data: NativeGameData, layoutId: number, zoneId: string, text: JsonValue): void {
    editNativeBlock(game, data, 'LevelLayout', layoutId, root => {
        const target = nativeObjects(root.Zones).find(row => row.authorId === zoneId);
        if (!target) throw Error(t('map.changedProject'));
        const puzzle = nativeObject(target.ProgressionPuzzleToEnter) ?? {};
        target.ProgressionPuzzleToEnter = puzzle;
        puzzle.CustomText = text;
    });
}
/** 玩家走到锁死的门前看到的那句话：不写用原版最常用的一句，`terminal` 写明在哪台终端解锁，`custom` 是作者的文字。 */
export function setDoorLockText(project: MapProject, doorId: string, next: MapDoorLockText | undefined): void {
    const door = project.doors.find(item => item.id === doorId);
    if (!door) throw Error(t('map.changedProject'));
    if (next) door.lockText = next;
    else delete door.lockText;
}
