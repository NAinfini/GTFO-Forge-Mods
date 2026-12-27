import {isImmutableForgeJson} from '../json.ts';
import {nativeNumber} from './map-native-values.ts';
import {nativeZoneCoordinates} from './map-native-authoring.ts';
import {zoneOrder} from './map-zone-tree.ts';
import type {MapProject, NativeBlock} from './map-types.ts';

/**
 * 区域在游戏里的编号，也就是 HUD、终端和安全门上写的 “ZONE N”。一个区域就是 `LevelLayout.Zones` 的一项：
 * 从进入它的安全门（或出生点）开始，到它子区域的安全门为止。区域没有别的名字，编辑器只显示这个编号。
 *
 * 公式与游戏一致：区域的 `AliasOverride` 不小于 0 时就是它，否则是布局的 `ZoneAliasStart` 加区域的 `LocalIndex`。
 */
export function nativeZoneAlias(layout: NativeBlock | undefined, zone: NativeBlock): number {
    const override = nativeNumber(zone.AliasOverride);
    if (override !== undefined && override >= 0) return override;
    return (nativeNumber(layout?.ZoneAliasStart) ?? 0) + (nativeNumber(zone.LocalIndex) ?? 0);
}

/** 模块布局编译时写进 `LevelLayout.ZoneAliasStart` 的默认起始号（`map-native-rules.ts`）；作者在布局字段里设了就用作者的。 */
export const moduleZoneAliasStart = 1;

/** 区域名前缀：作者打开「自定义区域名前缀」并填了文字时用它，否则是游戏自己的 ZONE。 */
export function nativeZonePrefix(zone: NativeBlock): string {
    const prefix = zone.OverrideAliasPrefix === true && typeof zone.AliasPrefixOverride === 'string' ? zone.AliasPrefixOverride.trim() : '';
    return prefix || 'ZONE';
}

/** 区域的显示名：前缀加编号，默认是游戏里的 “ZONE N”。 */
export const zoneAliasText = (alias: number | undefined, prefix = 'ZONE'): string => prefix + ' ' + (alias ?? '?');
/** 一个原生区域行在游戏里的显示名（编号公式加前缀）。 */
export const nativeZoneName = (layout: NativeBlock | undefined, zone: NativeBlock): string =>
    zoneAliasText(nativeZoneAlias(layout, zone), nativeZonePrefix(zone));

const cache = new WeakMap<MapProject, ReadonlyMap<string, {alias: number; automatic: number}>>();
function zoneNumbers(project: MapProject): ReadonlyMap<string, {alias: number; automatic: number}> {
    // Only a committed (frozen) project is cached: a command batch keeps editing the same draft object, whose numbers change under it.
    const frozen = isImmutableForgeJson(project),
        cached = frozen ? cache.get(project) : undefined;
    if (cached) return cached;
    const numbers = new Map<string, {alias: number; automatic: number}>();
    let coordinates: ReturnType<typeof nativeZoneCoordinates> | undefined;
    try {
        coordinates = nativeZoneCoordinates(project, {moduleOrder: zoneOrder(project)});
    } catch {
        coordinates = undefined;
    }
    if (coordinates)
        for (const zone of project.zones) {
            const row = coordinates.get(zone.id);
            if (!row) continue;
            const layout = project.native?.layouts.find(candidate => candidate.id === zone.layoutId),
                start = {ZoneAliasStart: nativeNumber(layout?.fields.ZoneAliasStart) ?? moduleZoneAliasStart};
            numbers.set(zone.id, {
                alias: nativeZoneAlias(start, {LocalIndex: row.localIndex, AliasOverride: zone.nativeFields.AliasOverride}),
                automatic: nativeZoneAlias(start, {LocalIndex: row.localIndex})
            });
        }
    if (frozen) cache.set(project, numbers);
    return numbers;
}

/**
 * 工程里每个区域在游戏里的编号：区域的显示编号（作者设了就用它），否则是布局起始号（默认 {@link moduleZoneAliasStart}）加区域的 `LocalIndex`。
 * `LocalIndex` 与导出、房间定位符共用 `nativeZoneCoordinates`，由门和连接推出。区域树暂时不成立
 * （父区域缺失或成环）时拿不到编号，调用方显示 “ZONE ?”。
 */
const aliasCache = new WeakMap<MapProject, ReadonlyMap<string, number>>();
export function zoneAliases(project: MapProject): ReadonlyMap<string, number> {
    let aliases = aliasCache.get(project);
    if (!aliases) {
        aliases = new Map([...zoneNumbers(project)].map(([id, row]) => [id, row.alias]));
        if (isImmutableForgeJson(project)) aliasCache.set(project, aliases);
    }
    return aliases;
}

/** 某一层、某一维度（0 = 主维度）布局里的区域：游戏事件和目标候选按这两项加区域序号指一个区域。 */
export function zonesIn(project: MapProject, where: {layer: number; dimensionIndex: number}): MapProject['zones'] {
    const native = project.native;
    return project.zones.filter(zone => {
        const layout = native?.layouts.find(row => row.id === zone.layoutId);
        if (!layout || layout.layer !== where.layer) return false;
        const dimension = layout.dimensionId ? native?.dimensions.find(row => row.id === layout.dimensionId)?.index : 0;
        return dimension === where.dimensionIndex;
    });
}
/** 显示编号为 `number` 的区域（给了层和维度时只找那里）：命令按作者在地图上看到的 “ZONE N” 找区域，与编辑器显示同一份编号。
 *  编号被作者改重时可能不止一个。 */
export function zonesNumbered(project: MapProject, number: number, where?: {layer: number; dimensionIndex: number}): MapProject['zones'] {
    const aliases = zoneAliases(project);
    return (where ? zonesIn(project, where) : project.zones).filter(zone => aliases.get(zone.id) === number);
}

/** 不含作者显示编号的自动编号：显示编号输入框用它判断“改回自动”。 */
export const automaticZoneAlias = (project: MapProject, zoneId: string): number | undefined => zoneNumbers(project).get(zoneId)?.automatic;

/** 改一个区域的显示编号（`AliasOverride`）：填自动编号（或 null）就恢复自动。区域面板的编号框与 `zone.setNumber` 共用。 */
export function setZoneNumber(project: MapProject, zoneId: string, value: number | null): void {
    const zone = project.zones.find(row => row.id === zoneId);
    if (!zone) throw Error('Zone ' + zoneId + ' not found');
    if (value === null || value === automaticZoneAlias(project, zoneId)) delete zone.nativeFields.AliasOverride;
    else zone.nativeFields.AliasOverride = value;
}
/** 一层（主维度）布局的起始区号 `ZoneAliasStart`：自动编号从它开始数。填默认值（或 null）就去掉作者的值。 */
export function zoneNumberStart(project: MapProject, layer: number): number {
    const layout = project.native?.layouts.find(row => row.layer === layer && !row.dimensionId);
    return nativeNumber(layout?.fields.ZoneAliasStart) ?? moduleZoneAliasStart;
}
export function setZoneNumberStart(project: MapProject, layer: number, value: number | null): void {
    const layout = project.native?.layouts.find(row => row.layer === layer && !row.dimensionId);
    if (!layout) throw Error('This level has no layer ' + layer);
    if (value === null || value === moduleZoneAliasStart) delete layout.fields.ZoneAliasStart;
    else layout.fields.ZoneAliasStart = value;
}

export const zoneTitle = (project: MapProject, zoneId: string | null | undefined): string => {
    const zone = zoneId ? project.zones.find(row => row.id === zoneId) : undefined;
    return zoneAliasText(zoneId ? zoneNumbers(project).get(zoneId)?.alias : undefined, zone ? nativeZonePrefix(zone.nativeFields) : undefined);
};
/** 编辑器里给作者看的区域名：游戏里的编号后面跟作者起的名字（`zone.rename`），没起名就只是编号。
 *  游戏文字的预览仍用 {@link zoneTitle}：游戏里只显示编号。 */
export const zoneNamedTitle = (project: MapProject, zoneId: string | null | undefined): string => {
    const name = zoneId ? project.zones.find(row => row.id === zoneId)?.name : undefined;
    return zoneTitle(project, zoneId) + (name ? ' · ' + name : '');
};
