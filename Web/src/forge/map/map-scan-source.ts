import {t as englishErrorText} from '../../shared/i18n/i18n.ts';
/** 扫描宿主的二选一（合同 §4.2.9）：门、场景扫描……每个扫描宿主要么“原版扫描”——整套引用一个原版 ChainedPuzzle
 *  预设，不改它；要么“自定义扫描”——引用本工程自有的一个块，从空白开始逐轮添加，每轮的类型取原版 ChainedPuzzleType。
 *
 *  模式不另存：宿主引用的块在原版数据里就是原版扫描，只在本工程里的就是自定义扫描。两种模式互斥，切换就是换掉
 *  宿主的引用，并把另一边留下的东西清掉（这个宿主独占的自定义块和它的覆盖行）；调用方在同一次编辑里做完，
 *  所以一次切换是撤销栈里的一步。 */
import {blockFor, nativeDataBlock} from './map-native-lookup.ts';
import {type NativeDataBlock, type NativeEditingDocument, type NativeGameData} from './map-native-types.ts';
import {isExclusiveNativeBlock} from './map-native-block-use.ts';
import {nativeDefaultFor, nativeFieldsOf} from './native-schema.ts';
import type {MapProject} from './map-types.ts';

export type ScanSourceMode = 'vanilla' | 'custom';
/** 切到哪一边：原版要带选中的预设；自定义总是一个新的空白块。 */
export type ScanSourceChoice = {mode: 'vanilla'; preset: number} | {mode: 'custom'};

/** 宿主引用的扫描是哪一边；没有扫描（0 或缺省）是 null。原版数据里有这个编号就是原版预设（哪怕本工程曾就地改过它）。 */
export function scanSourceMode(data: NativeGameData, scanId: number | undefined): ScanSourceMode | null {
    if (!scanId) return null;
    return nativeDataBlock(data, 'ChainedPuzzle', scanId) ? 'vanilla' : 'custom';
}

/** 原版全部扫描预设里某个字段最常见的取值（和 `defaultAlarmWave` 同一个做法）：统计原版，不照抄某一个预设。 */
function commonVanillaValue(data: NativeGameData, key: string, where: (block: NativeDataBlock) => boolean = () => true): NativeDataBlock[string] | undefined {
    const counts = new Map<string, {value: NativeDataBlock[string]; count: number}>();
    for (const block of (data.ChainedPuzzle?.Blocks ?? []).filter(where)) {
        const value = block[key];
        if (value === undefined) continue;
        const token = JSON.stringify(value),
            row = counts.get(token) ?? {value, count: 0};
        row.count++;
        counts.set(token, row);
    }
    return [...counts.values()].sort((a, b) => b.count - a.count)[0]?.value;
}
/** 新块里取原版常见值的字段：扫描圈怎么摆、警报刷怪离多远，以及原版普通扫描最常用的警报名。
 *  其余字段取 schema 的中性值（不拉警报、没有敌人、没有声音）。 */
const placementFields = ['UseRandomPositions', 'WantedDistanceFromStartPos', 'WantedDistanceBetweenPuzzleComponents', 'SurvivalWaveAreaDistance'] as const;

/** 在工程里建一个空白的自定义扫描块（没有轮次），返回它的编号。字段清单来自原版 schema，不是手写的表。 */
function createBlankScan(game: NativeEditingDocument, data: NativeGameData, name: string): number {
    let id = 3_000_000;
    while (blockFor(game, data, 'ChainedPuzzle', id)) id++;
    const block: NativeDataBlock = {persistentID: id};
    for (const field of nativeFieldsOf('ChainedPuzzle')) {
        if (field.name === 'persistentID') continue;
        const value = nativeDefaultFor('ChainedPuzzle', field.name);
        if (value !== null) block[field.name] = value as NativeDataBlock[string];
    }
    for (const key of placementFields) {
        const value = commonVanillaValue(data, key);
        if (value !== undefined) block[key] = value;
    }
    const alarmName = commonVanillaValue(
        data,
        'PublicAlarmName',
        row => row.TriggerAlarmOnActivate !== true && typeof row.PublicAlarmName === 'string' && !!row.PublicAlarmName.trim()
    );
    if (alarmName !== undefined) block.PublicAlarmName = alarmName;
    block.name = name;
    block.internalEnabled = true;
    block.ChainedPuzzle = [];
    (game.blocks.ChainedPuzzle ??= []).push(block);
    return id;
}

/** 宿主要换掉引用之前调用：它现在引用的是只归它自己的自定义块时，把块和挂在块上的覆盖行一起删掉。
 *  原版预设和别的宿主也在用的块都不动。必须在改写宿主引用之前调用（独占判定数的是现在的引用）。 */
export function releaseCustomScan(project: MapProject, game: NativeEditingDocument, data: NativeGameData, scanId: number | undefined): void {
    if (scanSourceMode(data, scanId) !== 'custom' || !isExclusiveNativeBlock(game, data, 'ChainedPuzzle', scanId)) return;
    const authorIds = new Set(
        Object.entries(game.bindings.blocks ?? {}).flatMap(([key, row]) => (row.type === 'ChainedPuzzle' && row.id === scanId ? [key] : []))
    );
    authorIds.add(`native:ChainedPuzzle:${scanId}`);
    if (project.waveHosts) project.waveHosts = project.waveHosts.filter(row => row.host.type !== 'ChainedPuzzle' || !authorIds.has(row.host.owner));
    game.blocks.ChainedPuzzle = (game.blocks.ChainedPuzzle ?? []).filter(block => block.persistentID !== scanId);
    if (project.scanCoverage) project.scanCoverage = project.scanCoverage.filter(entry => !authorIds.has(entry.puzzle));
}

/** 按选择给宿主定下扫描：先放掉旧的自定义块，再原版就写预设编号、自定义就建空白块。`assign` 改写宿主自己的引用字段。 */
export function chooseScanSource(
    project: MapProject,
    game: NativeEditingDocument,
    data: NativeGameData,
    current: number | undefined,
    choice: ScanSourceChoice,
    assign: (scanId: number) => void,
    customName: string
): number {
    if (choice.mode === 'vanilla' && scanSourceMode(data, choice.preset) !== 'vanilla')
        throw Error(englishErrorText('authoringMessages.englisherrors.scanPreset'));
    releaseCustomScan(project, game, data, current);
    const id = choice.mode === 'vanilla' ? choice.preset : createBlankScan(game, data, customName);
    assign(id);
    return id;
}

/** 宿主不再要扫描（门可以没有扫描）：放掉自定义块，引用写 0。 */
export function clearScanSource(
    project: MapProject,
    game: NativeEditingDocument,
    data: NativeGameData,
    current: number | undefined,
    assign: (scanId: number) => void
): void {
    releaseCustomScan(project, game, data, current);
    assign(0);
}
