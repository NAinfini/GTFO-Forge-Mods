import {deepCopyForgeJson} from '../json.ts';
import type {MapProject, NativeBlock} from './map-types.ts';
import type {NativeGameData} from './map-native-types.ts';
import type {JsonValue} from '../contracts.ts';
import {nativeNumber, nativeObject} from './map-native-values.ts';
import {readNativeFog} from './map-native-fog.ts';
import {validateNativeAuthoring} from './map-native-authoring.ts';
import {dimensionName} from './map-dimensions.ts';
import {t} from '../../shared/i18n/i18n.ts';

/** 3D 预览要画的维度外景：只带原版字段原值，换算成灯光和雾由渲染层做。 */
export interface MapViewEnvironment {
    /** `DimensionData.AmbientIntensity`，1 为常态。 */
    ambient: number;
    /** 户外维度才有太阳；方位角、高度角单位为度，同 `LightAzimuth`、`LightElevation`。 */
    sun: {azimuth: number; elevation: number; intensity: number} | null;
    /** 维度的雾方案（`DimensionFogData` 指向的 `FogSettings`），无雾为 null。 */
    fog: {color: string; density: number; lowDensity: number; height: number; lowRange: number} | null;
}

/** 作者自建维度（「现成场地」与「自己搭」都是）自己数据块里的 `DimensionData`；引用原版维度的返回 undefined。 */
export function authoredDimensionSettings(project: MapProject, dimensionId: string): NativeBlock | undefined {
    const reference = nativeObject(project.native?.dimensions.find(row => row.id === dimensionId)?.fields.DimensionData);
    return nativeObject(project.native?.blocks.find(block => block.id === reference?.id)?.fields.DimensionData);
}

/** 一个维度当前的 `DimensionData`：作者自建维度读自己的数据块，原版维度读游戏数据。 */
export function dimensionSettings(project: MapProject, dimensionId: string, data: NativeGameData): NativeBlock | undefined {
    const row = project.native?.dimensions.find(entry => entry.id === dimensionId);
    if (!row) return undefined;
    if (nativeObject(row.fields.DimensionData)) return authoredDimensionSettings(project, dimensionId);
    return vanillaDimensionSettings(data, nativeNumber(row.fields.DimensionData));
}
const vanillaDimensionSettings = (data: NativeGameData, id: number | undefined) =>
    nativeObject(data.Dimension?.Blocks.find(block => block.persistentID === id)?.DimensionData);

// ---- 天色与天气：原版 `DimensionData` 里决定外景的成员分两组，预设一律从原版维度数据块原样抄，不自己编数值。
// 雾不在这里：维度的雾是 `DimensionFogData` 指向的雾设置，和关卡其它雾同一套（雾设置、雾循环、去雾器）。
// 原版没有风的字段，也没有单独的光色或天空色字段（天空颜色由大气方案和散射参数算出）。

/** 天色：是否露天、太阳方位与高度、光照、大气与云。 */
export const dimensionSkyFields = [
    'IsOutside',
    'LightAzimuth',
    'LightElevation',
    'LightIntensity',
    'AmbientIntensity',
    'ReflectionsIntensity',
    'GodrayRange',
    'GodrayExponent',
    'AtmosphereData',
    'AtmosphereDensity',
    'Exposure',
    'AerialScale',
    'MieScattering',
    'MieG',
    'MultipleScattering',
    'CloudsData',
    'CloudsCoverage',
    'CloudsDensity',
    'CloudsSharpness',
    'CloudsShadowOpacity',
    'CloudsTimescale',
    'CloudsCrawling',
    'CloudsFade'
] as const;
/** 沙暴：开关、遮挡范围、最低雾量，以及空中浮尘的颜色、亮度与扰动。 */
export const dimensionSandstormFields = [
    'Sandstorm',
    'SandstormEdgeA',
    'SandstormEdgeB',
    'SandstormMinFog',
    'DustColor',
    'DustAlphaBoost',
    'DustTurbulence'
] as const;
/** 每个预设对应的原版维度数据块（`Dimension` 的 persistentID）。2 是新建维度的起点（原版生成维度的默认值）。
 *  正午：飞行者竞技场（太阳高 81.4°）；白天：R6A2 沙漠（58.9°）；黄昏：R8 沙漠（14.3°，低日）；昏暗：R8E2 丛林（曝光 0.27、环境亮度 0.045）。
 *  轻沙暴：R7B3 沙漠；强沙暴：R6D1 首领维度。 */
export const dimensionEnvironmentPresets = {
    sky: {indoor: 2, noon: 4, day: 12, dusk: 20, dark: 27},
    sandstorm: {none: 2, light: 16, heavy: 5}
} as const;
export type DimensionEnvironmentGroup = keyof typeof dimensionEnvironmentPresets;
const groupFields: Record<DimensionEnvironmentGroup, readonly string[]> = {sky: dimensionSkyFields, sandstorm: dimensionSandstormFields};

/** 当前值正好等于哪个预设；都不等就是 null（作者细调过）。 */
export function dimensionEnvironmentPreset(settings: NativeBlock, data: NativeGameData, group: DimensionEnvironmentGroup): string | null {
    for (const [preset, id] of Object.entries(dimensionEnvironmentPresets[group])) {
        const source = vanillaDimensionSettings(data, id);
        if (source && groupFields[group].every(field => JSON.stringify(source[field]) === JSON.stringify(settings[field]))) return preset;
    }
    return null;
}

/** 写作者自建维度的外景成员。面板、预设和 V1 关卡脚本共用这一个入口；引用原版维度的数据跟游戏走，不可写。 */
export function setDimensionEnvironment(project: MapProject, dimensionId: string, values: Readonly<Record<string, JsonValue | undefined>>): void {
    validateNativeAuthoring(project);
    const settings = authoredDimensionSettings(project, dimensionId);
    if (!settings) throw Error(t('authoringMessages.englisherrors.dimensionMissing'));
    for (const [field, value] of Object.entries(values)) {
        if (value === undefined) continue;
        if (typeof value === 'number' && !Number.isFinite(value)) throw Error(t('authoringMessages.englisherrors.dimensionEnvironmentNumber'));
        settings[field] = deepCopyForgeJson(value);
    }
}

/** 引用原版维度的关卡要改外景时，先把那块原版维度数据原样复制成这一关自己的数据块（场地、事件都照抄，名字沿用编辑器里
 *  这个维度现在的名字，不露出原版数据块名），维度改指向这份副本；之后与自建维度一样可写。已经是自己的数据时不动。 */
export function ownDimensionSettings(project: MapProject, dimensionId: string, data: NativeGameData): void {
    validateNativeAuthoring(project);
    const row = project.native.dimensions.find(entry => entry.id === dimensionId);
    if (!row) throw Error(t('authoringMessages.englisherrors.dimensionMissing'));
    if (nativeObject(row.fields.DimensionData)) return;
    const source = data.Dimension?.Blocks.find(block => block.persistentID === nativeNumber(row.fields.DimensionData));
    if (!source || !nativeObject(source.DimensionData)) throw Error(t('authoringMessages.englisherrors.dimensionMissing'));
    const fields: NativeBlock = deepCopyForgeJson(source),
        layout = project.native.layouts.find(entry => entry.dimensionId === dimensionId),
        blockId = 'dimension-data:' + crypto.randomUUID();
    delete fields.persistentID;
    fields.name = dimensionName(project, dimensionId);
    // 这一关自己搭了这个维度的布局时，副本指向工程里的那份布局（与新建维度同一写法）；静态场地照抄原值。
    if (layout) nativeObject(fields.DimensionData)!.LevelLayoutData = {$ref: 'layout', id: layout.id};
    project.native.blocks.push({id: blockId, type: 'Dimension', ...(layout ? {layoutId: layout.id} : {}), fields});
    row.fields.DimensionData = {$ref: 'block', id: blockId};
}

/** 套一个预设：把那组成员从原版维度数据块原样抄进这个维度。 */
export function applyDimensionEnvironmentPreset(
    project: MapProject,
    dimensionId: string,
    data: NativeGameData,
    group: DimensionEnvironmentGroup,
    preset: string
): void {
    const id = (dimensionEnvironmentPresets[group] as Record<string, number>)[preset],
        source = vanillaDimensionSettings(data, id);
    if (!source) throw Error(t('authoringMessages.englisherrors.dimensionPresetSource'));
    setDimensionEnvironment(project, dimensionId, Object.fromEntries(groupFields[group].map(field => [field, source[field]])));
}

/** 原版开沙暴的维度全是露天的：不露天的维度开沙暴只给提示，不拦导出。 */
export function dimensionsWithIndoorSandstorm(project: MapProject): string[] {
    return (project.native?.dimensions ?? [])
        .filter(row => {
            const settings = authoredDimensionSettings(project, row.id);
            return settings?.Sandstorm === true && settings.IsOutside !== true;
        })
        .map(row => row.id);
}

/** 其他维度的外景；现实维度没有外景，返回 null（预览保持编辑器默认灯光）。 */
export function dimensionPreviewEnvironment(project: MapProject, dimensionId: string | null, data: NativeGameData): MapViewEnvironment | null {
    if (dimensionId === null) return null;
    const settings = dimensionSettings(project, dimensionId, data);
    if (!settings) return null;
    const intensity = nativeNumber(settings.LightIntensity),
        fogId = nativeNumber(settings.DimensionFogData) ?? 0;
    const fogBlock = fogId > 0 ? data.FogSettings?.Blocks.find(block => block.persistentID === fogId) : undefined;
    const fog = fogBlock ? readNativeFog(fogBlock) : null;
    return {
        ambient: Math.max(0, nativeNumber(settings.AmbientIntensity) ?? 1),
        sun:
            settings.IsOutside === true
                ? {
                      azimuth: nativeNumber(settings.LightAzimuth) ?? 0,
                      elevation: nativeNumber(settings.LightElevation) ?? 45,
                      intensity: Math.max(0, intensity ?? 1)
                  }
                : null,
        fog: fog && fog.enabled ? {color: fog.color, density: fog.density, lowDensity: fog.lowDensity, height: fog.height, lowRange: fog.lowRange} : null
    };
}
