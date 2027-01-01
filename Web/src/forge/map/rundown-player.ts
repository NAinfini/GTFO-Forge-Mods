import {t} from '../../shared/i18n/i18n.ts';
// 玩家基础数值：原版 PlayerDataBlock 的玩法字段，作为原生直写字段随 Rundown 包导出。
// 游戏里只有一份 PlayerDataBlock（persistentID 1），装了这个包就对它的每一关生效，所以数值存在
// Rundown 文档上（`MapRundown.player`），不在某一关里，天然只有一份。文档只存作者改过的值（键是
// 字段路径，ActionCost 的子字段写成 `StaminaRunCost.baseStaminaCostInCombat`）；导出时拿原版整块
// （`Web/public/data/maps/game/Player.json`，由 `Tools/Models/extract-extra-blocks.py` 从本机
// resources.assets 只读解码）改这些值，整表写成 `GameData_PlayerDataBlock_bin.json`：MTFO 按整表替换。
// 字段拼写已按 `catalog/native/native-schema.json` 的 `types.Player` 核对；晃动、呼吸音效、对话冷却
// 这些表现字段不做。每个字段有基本 / 高级层级（来自可见投影），Vector3 与景深按分量写成 `camPosDefault.x` 这样的路径。
import {assertForgeJson, isRecord, isFiniteNumber, deepCopyForgeJson} from '../json.ts';
import {defineDataResource} from '../lib/data-resource.ts';
import type {PublishedMapControl} from './map-field-projection.ts';
import type {NativeDataFile} from './map-native-types.ts';
import {nativeSingleMax} from '../native-single.ts';
/** 地图原生数据里读玩家块的那一部分。 */
type PlayerData = Readonly<Record<string, NativeDataFile | undefined>>;

type RundownPlayerGroup = 'health' | 'fall' | 'movement' | 'view' | 'items' | 'noAir' | 'ammo' | 'stamina' | 'staminaCost';
/** 界面上写给作者看的单位；数值本身就是原版块里的值，不做换算。开关没有单位；没有写单位的数值是无单位系数。 */
export type RundownPlayerUnit =
    | 'points'
    | 'pointsPerSecond'
    | 'seconds'
    | 'meters'
    | 'metersPerSecond'
    | 'degrees'
    | 'ratio'
    | 'ratioPerSecond'
    | 'multiplier'
    | 'exponent'
    | 'ammo'
    | 'switch';
/** 原版字段的类型：Single、Int32 或 Boolean（按 native-schema `types.Player` 核对）。 */
type RundownPlayerKind = 'number' | 'integer' | 'boolean';
/** `tier` 来自可见投影：基本层是新手一眼会用的少数几项，高级层是原版玩家块的其余字段。 */
export interface RundownPlayerField {
    path: string;
    group: RundownPlayerGroup;
    tier: 'basic' | 'advanced';
    unit?: RundownPlayerUnit;
    kind: RundownPlayerKind;
    min: number;
    max: number;
    warnMin?: number;
    warnMax?: number;
}

/** 编辑入口只来自可见投影；作者能改的字段就是这一份，游戏里看不出效果的字段（如缺氧计时与伤害）不在其中，导出沿用原版值。 */
const rundownPlayerResource = defineDataResource('data/catalogs/map-fields.json', value => {
    const projection = value as {controls: PublishedMapControl[]};
    const fields: readonly RundownPlayerField[] = Object.freeze(
        projection.controls
            .filter(control => control.group.startsWith('player.'))
            .map(
                (control): RundownPlayerField => ({
                    path: control.path!,
                    group: control.group.slice(7) as RundownPlayerGroup,
                    tier: control.tier,
                    ...(control.unit ? {unit: control.unit as RundownPlayerUnit} : {}),
                    kind: control.type === 'boolean' ? 'boolean' : control.integer ? 'integer' : 'number',
                    min: control.min!,
                    max: control.max!,
                    ...(control.warnMin === undefined ? {} : {warnMin: control.warnMin}),
                    ...(control.warnMax === undefined ? {} : {warnMax: control.warnMax})
                })
            )
    );
    return {fields, groups: Object.freeze([...new Set(fields.map(field => field.group))])};
});
export const rundownPlayerFields = (): readonly RundownPlayerField[] => rundownPlayerResource.get().fields;
export type RundownNativePlayerField = Pick<RundownPlayerField, 'path' | 'kind' | 'min' | 'max' | 'warnMin' | 'warnMax'>;
const nativeRanges = {number: [-nativeSingleMax, nativeSingleMax], integer: [-2147483648, 2147483647], boolean: [0, 1]} as const;
const nativeFields = (kind: RundownPlayerKind, warnMin: number, warnMax: number, paths: readonly string[]): RundownNativePlayerField[] => {
    const [min, max] = nativeRanges[kind];
    return paths.map(path => ({path, kind, min, max, ...(kind === 'boolean' ? {} : {warnMin, warnMax})}));
};
/** 持久化接收集合与编辑投影独立。类型按原生 Player / ActionCost 核对，只按原生类型范围拒绝；
 *  原有常见范围保留为不阻断的提示。
 *  ForgePlayer 消费者合同测试逐项核对这份列表。 */
export const rundownNativePlayerFields: readonly RundownNativePlayerField[] = Object.freeze([
    ...nativeFields('number', 1, 10000, ['health']),
    ...nativeFields('number', 0, 10000, [
        'healthRegenPerSecond',
        'healthRegenStartDelayAfterDamage',
        'healthRegenDelay',
        'fallDamageMinHeight',
        'fallDamageMaxHeight',
        'fallDamageMin',
        'fallDamageMax',
        'StaminaTimeBeforeResting'
    ]),
    ...nativeFields('number', 0, 1, ['healthRegenRelMax', 'StaminaMinimumCapWhenNotInCombat', 'StaminaMaximumCapWhenInCombat']),
    ...nativeFields('number', 0, 100, [
        'friendlyFireMulti',
        'walkMoveSpeed',
        'runMoveSpeed',
        'airMoveSpeed',
        'crouchMoveSpeed',
        'ladderMoveSpeed',
        'jumpVelInitial'
    ]),
    ...nativeFields('number', 0, 1000, ['jumpVerticalVelocityMax']),
    ...nativeFields('number', 0, 20, ['jumpGravityMulDefault', 'jumpGravityMulButtonReleased', 'jumpGravityMulAfterPeak', 'jumpGravityMulFalling']),
    ...nativeFields('number', 0, 10, [
        'quickStrafeTime',
        'throttleSmoothAcc',
        'throttleSmoothStop',
        'throttleSmoothVertical',
        'walkFootstepLength',
        'runFootstepLength',
        'crouchFootstepLength'
    ]),
    ...nativeFields('number', 0, 60, ['camFovRunDif', 'implantSmallTriggerDelay', 'implantBigTriggerDelay', 'noAirDamageDelay']),
    ...nativeFields('number', 0, 5, ['ChromaticAbberationIntensityMax']),
    ...nativeFields('number', 0, 100, ['smallBatteryConsumtionPerSec', 'mediumBatteryConsumtionPerSec', 'largeBatteryConsumtionPerSec']),
    ...nativeFields('number', 0, 3600, ['noAirTimeToEmpty']),
    ...nativeFields('number', 0, 1, ['noAirDamageRel']),
    ...nativeFields(
        'number',
        -5,
        5,
        ['camPosDefault', 'camPosCrouch'].flatMap(path => ['x', 'y', 'z'].map(axis => path + '.' + axis))
    ),
    ...['DofDefault', 'DofInElevator', 'DofInTerminal'].flatMap(path => [
        ...nativeFields('boolean', 0, 1, [path + '.enabled']),
        ...nativeFields(
            'number',
            0,
            100,
            ['focusDistance', 'aperture', 'focalLength'].map(part => path + '.' + part)
        )
    ]),
    ...nativeFields('integer', 0, 100000, [
        'AmmoStandardInitial',
        'AmmoStandardInitialOnDropin',
        'AmmoStandardMaxCap',
        'AmmoStandardResourcePackMaxCap',
        'AmmoSpecialInitial',
        'AmmoSpecialInitialOnDropin',
        'AmmoSpecialMaxCap',
        'AmmoSpecialResourcePackMaxCap',
        'AmmoClassInitial',
        'AmmoClassInitialOnDropin',
        'AmmoClassMaxCap',
        'AmmoClassResourcePackMaxCap'
    ]),
    ...nativeFields('number', 0, 10, [
        'StaminaRegenRestingInCombat',
        'StaminaRegenNotRestingInCombat',
        'StaminaRegenRestingOutOfCombat',
        'StaminaRegenNotRestingOutOfCombat',
        'StaminaMaximumCapWhenInCombatFallRate',
        'StaminaHighMovespeedModifier',
        'StaminaLowMovespeedModifier',
        'StaminaMoveSpeedCurveExponent',
        'StaminaHighMeleeSpeedModifier',
        'StaminaLowMeleeSpeedModifier',
        'StaminaMeleeSpeedCurveExponent',
        'StaminaHighStrafeSpeedModifier',
        'StaminaLowStrafeSpeedModifier',
        'StaminaStrafeSpeedCurveExponent',
        ...['StaminaJumpCost', 'StaminaSneakCost', 'StaminaWalkCost', 'StaminaRunCost', 'StaminaCrouchEnterCost', 'StaminaQuickStrafeCost'].flatMap(path => [
            path + '.baseStaminaCostInCombat',
            path + '.baseStaminaCostOutOfCombat'
        ])
    ]),
    ...nativeFields('boolean', 0, 1, ['StaminaEnableAffectMoveSpeed', 'StaminaEnableAffectMeleeSpeed', 'StaminaEnableAffectStrafeSpeed'])
]);
const fieldsByPath = new Map(rundownNativePlayerFields.map(field => [field.path, field]));

/** 文档里的玩家基础数值：字段路径 → 作者改过的值（开关是布尔，其余是数字）。 */
export type RundownPlayerValues = Record<string, number | boolean>;

/** 一个值在这个字段上是否合法；不合法返回原因。 */
export function rundownPlayerValueError(field: RundownNativePlayerField, value: unknown): string | null {
    if (field.kind === 'boolean') return typeof value === 'boolean' ? null : 'not a boolean';
    if (typeof value !== 'number') return 'not a number';
    if (!Number.isFinite(value) || !Number.isFinite(Math.fround(value))) return 'not a finite number';
    if (field.kind === 'integer' && (!Number.isInteger(value) || value < -2147483648 || value > 2147483647)) return 'not an Int32';
    if (value < field.min || value > field.max) return `outside ${field.min}–${field.max}`;
    return null;
}

/** 读文档时的唯一校验：未知字段、非数、越界一律拒绝，不丢弃也不截断。 */
export function validateRundownPlayer(value: unknown): RundownPlayerValues | undefined {
    if (value === undefined) return undefined;
    assertForgeJson(value, 'rundown player');
    if (!isRecord(value) || Array.isArray(value)) throw Error(t('authoringMessages.englisherrors.rundownPlayer'));
    for (const [path, raw] of Object.entries(value)) {
        const field = fieldsByPath.get(path);
        if (!field) throw Error(t('authoringMessages.englisherrors.rundownPlayer'));
        const error = rundownPlayerValueError(field, raw);
        if (error) throw Error(t('authoringMessages.englisherrors.rundownPlayer'));
    }
    return value as RundownPlayerValues;
}

const readPath = (block: Record<string, unknown>, path: string): unknown =>
    path.split('.').reduce<unknown>((node, key) => (isRecord(node) ? node[key] : undefined), block);

/** 原版玩家块：游戏只读 persistentID 1 这一块。 */
export function vanillaPlayerBlock(data: PlayerData): Record<string, unknown> | null {
    const block = data.Player?.Blocks.find(row => row.persistentID === 1);
    return block ?? null;
}
/** 字段在原版块里的值；读不到为 undefined。 */
export function vanillaPlayerValue(block: Record<string, unknown> | null, path: string): number | boolean | undefined {
    const value = block ? readPath(block, path) : undefined;
    return typeof value === 'boolean' || isFiniteNumber(value) ? value : undefined;
}

/** 导出的 PlayerDataBlock 整表：原版文件加作者改动（手电耗电也是作者可改的字段）。没有改动时返回 null（不写文件，保持原版）。
 *  原版块缺失或字段不在原版块里就拒绝导出，不凭空补字段。 */
export function exportRundownPlayerFile(player: RundownPlayerValues | undefined, data: PlayerData): NativeDataFile | null {
    const values = validateRundownPlayer(player);
    if (!values || !Object.keys(values).length) return null;
    const source = data.Player;
    if (!source) throw Error(t('authoringMessages.rundownPlayer.vanilla_playerdatablock_data_is_missing_b0e8e1'));
    const file = deepCopyForgeJson(source),
        block = file.Blocks.find(row => row.persistentID === 1);
    if (!block) throw Error(t('authoringMessages.rundownPlayer.vanilla_playerdatablock_is_missing_bb2f31'));
    for (const [path, value] of Object.entries(values)) {
        const keys = path.split('.'),
            last = keys.pop()!;
        const parent = keys.reduce<unknown>((node, key) => (isRecord(node) ? node[key] : undefined), block);
        if (!isRecord(parent) || typeof parent[last] !== typeof value)
            throw Error(
                t('authoringMessages.rundownPlayer.vanilla_playerdatablock_has_no_field_0e4150', {
                    value1: typeof value,
                    value2: path,
                    value3: typeof value,
                    value4: path
                })
            );
        parent[last] = value;
    }
    return file;
}

/** 写一个玩家字段：`null` 删掉（回到原版），等于原版的也不存；不合法就抛错。返回新的整份值，全回到原版时为 `undefined`。
 *  玩家数值页与 `rundown.setPlayer` 共用。 */
export function nextRundownPlayerValues(
    current: RundownPlayerValues | undefined,
    field: RundownNativePlayerField,
    value: number | boolean | null,
    vanilla: Record<string, unknown> | null
): RundownPlayerValues | undefined {
    const next: RundownPlayerValues = {...current};
    if (value === null) delete next[field.path];
    else {
        const error = rundownPlayerValueError(field, value);
        if (error) throw Error(field.path + ': ' + error);
        if (vanillaPlayerValue(vanilla, field.path) === value) delete next[field.path];
        else next[field.path] = value;
    }
    return Object.keys(next).length ? next : undefined;
}
