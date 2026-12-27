import {t} from '../../shared/i18n/i18n.ts';
import {hasFireNoise} from './weapon-fire-noise.ts';
import type {FieldChecks} from './weapon-fields.ts';

/** 热成像镜：把这把枪瞄具的镜片换成游戏自己的热成像画面，高亮色画敌人，低亮色画环境。
 *
 *  块 id 与字段 path 逐字取自 `catalog/authoring/object-fields.json`（`weapon.forge.thermalSight.*`），与模组
 *  `WeaponDefinitionFields.Blocks` 同一份拼写。只有手持的枪有这一项，只改持枪人自己第一人称的镜片。 */
export const thermalSightBlock = 'forge.thermalSight';
export type ThermalSightValues = {Enabled: boolean; HighColor?: string; LowColor?: string};
/** 原版热成像（Sight_10_t 的色带）的两段颜色，作者没选时用它。 */
export const thermalSightDefaults = {HighColor: '#F5607C', LowColor: '#FF0030'} as const;

/** 能显示热成像的瞄具（GearSightPart 编号）：带镜框、有一块平的镜片。这张表来自游戏文件的静态读取。
 *  不在表里的：Sight_20、Sight_21、Sight_24 的准星是悬在空中的立体全息，没有镜片可以显示画面；Sight_Empty 和机械瞄具同样没有。 */
const framedSights: ReadonlySet<number> = new Set([11, 8, 22, 23, 21, 20, 17, 7, 4, 14, 6, 24, 19, 10, 48, 15, 12, 18, 9, 16, 45, 46, 50]);

export const thermalSightFits = (sightPart: string | null | undefined) => {
    const match = /^sight:(\d+)$/.exec(sightPart ?? '');
    return !!match && framedSights.has(Number(match[1]));
};

export const hasThermalSight = hasFireNoise;

const isColor = (value: string | undefined) => value === undefined || /^#[0-9a-f]{6}$/i.test(value);

/** 瞄具不合适只提示：别的都能照常导出，这把枪在游戏里就是普通镜片。 */
export function thermalSightChecks(values: ThermalSightValues | undefined, allowed: boolean, sightPart: string | null | undefined): FieldChecks {
    if (!values) return {errors: [], warnings: []};
    if (!allowed) return {errors: [t('workshop.thermalSight.notGun')], warnings: []};
    if (!isColor(values.HighColor) || !isColor(values.LowColor)) return {errors: [t('workshop.thermalSight.badColor')], warnings: []};
    return {errors: [], warnings: values.Enabled && !thermalSightFits(sightPart) ? [t('workshop.thermalSight.wrongSight')] : []};
}

/** 这把枪在 Forge 武器文档里的 `forge.thermalSight` 块；没开就是 null。 */
export function thermalSightExportBlock(values: ThermalSightValues | undefined) {
    return values?.Enabled
        ? {Enabled: true, HighColor: values.HighColor ?? thermalSightDefaults.HighColor, LowColor: values.LowColor ?? thermalSightDefaults.LowColor}
        : null;
}
