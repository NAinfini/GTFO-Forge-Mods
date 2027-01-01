import {t} from '../../shared/i18n/i18n.ts';
// 区域灯的数据层：区域灯光就是原版 LightSettings 块。选原版块直接写 `nativeFields.LightSettings`；「以此为起点调整」
// 把该块的全部类别设置复制进 `zone.light`，编译时按 `base` 块生成一个本项目自己的块并换上这些设置（见 map-native-rules.ts）。
// 原版数据块在关卡构建期决定，改不了运行中的灯；运行中带过渡地改颜色/亮度是模组动作 `forge.action.presentation.light_color` 的职责。
import type {MapProject, MapZone, NativeBlock} from './map-types.ts';
import {isNativeBlock, nativeBaseLayoutId, nativeNumber, nativeObject, nativeObjects} from './map-native-values.ts';
import type {NativeGameData} from './map-native-types.ts';
import {isRecord, isFiniteNumber, deepCopyForgeJson} from '../json.ts';
import {toHex} from '../lib/color-value.ts';

/** 报废几率是 `LightCategorySetting.ChanceBroken`：这一盏灯在关卡构建时就已经损坏、不亮的概率，0～1。 */
export const zoneLightBrokenChanceRange = Object.freeze({minimum: 0, maximum: 1});
/** `LightCategorySetting.Category`（`LG_Light.LightCategory`）的七个类别。 */
export const zoneLightCategories = Object.freeze([0, 1, 2, 3, 4, 5, 6]);

/** 作者以原版灯光块 `base` 为起点调整过的区域灯光：`rows` 是那个块的 `LightCategorySettings` 全部条目（游戏支持的全部字段）。 */
export interface ZoneLightSpec {
    base: number;
    rows: NativeBlock[];
}
/** 读出来的样子：颜色与亮度是各条设置按权重混合的概览，用于预览与总表。 */
interface ZoneLightDraft extends ZoneLightSpec {
    color: string;
    brightness: number;
}

const unit = (value: unknown) => isFiniteNumber(value) && value >= 0 && value <= 1;
const single = (value: unknown) => isFiniteNumber(value) && value >= 0 && Number.isFinite(Math.fround(value));

function checkRows(value: unknown): NativeBlock[] {
    if (!Array.isArray(value) || !value.length || !value.every(isNativeBlock))
        throw Error(t('authoringMessages.mapZoneLight.invalid_light_category_settings_2e0a52'));
    for (const row of value) {
        const color = nativeObject(row.Color);
        if (
            typeof row.On !== 'boolean' ||
            !zoneLightCategories.includes(Number(row.Category)) ||
            !unit(row.Chance) ||
            !single(row.Weight) ||
            !single(row.IntensityMul) ||
            !color ||
            !['a', 'r', 'g', 'b'].every(key => typeof color[key] === 'number' && Number.isFinite(color[key]))
        )
            throw Error(t('authoringMessages.mapZoneLight.invalid_light_category_settings_2e0a52'));
        if (!unit(row.ChanceBroken))
            throw Error(t('authoringMessages.mapZoneLight.zone_light_broken_chance_must_a86d06', {value1: 0, value2: 1, value3: 0, value4: 1}));
    }
    return value as NativeBlock[];
}

/** 一个区域当前设的调整过的灯光；没设过是 null（该区用 `nativeFields.LightSettings` 指的原版块，或沿用模板区域）。 */
export function zoneLightDraft(zone: MapZone): ZoneLightDraft | null {
    const spec = zone.light;
    if (!spec) return null;
    const rows = checkRows(spec.rows).filter(row => row.On !== false);
    const weight = (row: NativeBlock) => Math.max(0, nativeNumber(row.Weight) ?? 1) || 1,
        total = rows.reduce((sum, row) => sum + weight(row), 0) || 1;
    const mix = (key: 'r' | 'g' | 'b') => rows.reduce((sum, row) => sum + (nativeNumber(nativeObject(row.Color)?.[key]) ?? 0) * weight(row), 0) / total;
    return {
        base: spec.base,
        rows: spec.rows,
        color: toHex([mix('r'), mix('g'), mix('b')]),
        brightness: rows.reduce((sum, row) => sum + (nativeNumber(row.IntensityMul) ?? 1) * weight(row), 0) / total
    };
}

/** 写入一个区域调整过的灯光；`null` 清掉它，该区回到原版块引用。
 *
 *  画布是这套灯光的唯一来源：写进画布值时同时丢掉 `nativeFields.LightSettings`，否则收尾的
 *  `applyAuthoredNativeFields` 会把旧的原生引用再盖回来。 */
export function setZoneLight(project: MapProject, zoneId: string, spec: ZoneLightSpec | null): MapProject {
    const zone = project.zones.find(candidate => candidate.id === zoneId);
    if (!zone) throw Error(t('authoringMessages.mapZoneLight.unknown_zone_b8732c') + zoneId);
    if (spec === null) {
        delete zone.light;
        return project;
    }
    if (!isRecord(spec) || Object.keys(spec).some(key => key !== 'base' && key !== 'rows') || !Number.isSafeInteger(spec.base) || spec.base <= 0)
        throw Error(t('authoringMessages.mapZoneLight.invalid_zone_light_specification_498e21'));
    zone.light = {base: spec.base, rows: deepCopyForgeJson(checkRows(spec.rows))};
    delete zone.nativeFields.LightSettings;
    return project;
}

/** 关灯：把某个原版灯光块的全部设置复制成强度 0；开灯就是清掉调整、回到原版块（调用方写 `nativeFields.LightSettings`）。 */
export function darkZoneLight(base: number, block: NativeBlock): ZoneLightSpec {
    return {base, rows: nativeObjects(block.LightCategorySettings).map(row => ({...deepCopyForgeJson(row), IntensityMul: 0}))};
}
/** 区域现在用的原版灯光块：调整过的起点块、选过的原版块，否则模板房间（prefab 是区域第一间生成房间的预制体）在原版布局里的那一块；都没有为 0。 */
export function zoneLightChoice(zone: MapZone, data: NativeGameData | null | undefined, prefab: string | undefined): number {
    const originalZones = nativeObjects(data?.LevelLayout?.Blocks.find(row => row.persistentID === nativeBaseLayoutId)?.Zones);
    const original = originalZones.find(row => row.CustomGeomorph === prefab) ?? originalZones[0];
    return zone.light?.base ?? nativeNumber(zone.nativeFields.LightSettings) ?? nativeNumber(original?.LightSettings) ?? 0;
}
/** 区域灯光直接选一个原版块（0 = 沿用模板房间原有的灯光）：调整过的灯一并清掉。灯光面板的选择与 `zone.setLight` 共用。 */
export function chooseZoneLightPreset(project: MapProject, zoneId: string, id: number): void {
    setZoneLight(project, zoneId, null);
    const zone = project.zones.find(row => row.id === zoneId)!;
    if (id) zone.nativeFields.LightSettings = id;
    else delete zone.nativeFields.LightSettings;
}
/** 批量开关灯：关灯把区域现在的原版块复制成强度 0，开灯清掉调整回到原版块。多选面板与 `zone.setLight` 共用。 */
export function setZoneDark(project: MapProject, zoneId: string, dark: boolean, blocks: readonly NativeBlock[]): void {
    const zone = project.zones.find(row => row.id === zoneId);
    if (!zone) throw Error(t('authoringMessages.mapZoneLight.unknown_zone_b8732c') + zoneId);
    const base = zone.light?.base ?? nativeNumber(zone.nativeFields.LightSettings) ?? 1,
        block = blocks.find(row => row.persistentID === base);
    if (!dark) setZoneLight(project, zoneId, null);
    else if (block) setZoneLight(project, zoneId, darkZoneLight(base, block));
}
