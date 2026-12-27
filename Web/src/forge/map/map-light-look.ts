/** 原版灯光块「看起来是什么样」：只按块里每条类别设置的真实数值（颜色、强度、权重、报废几率）生成可读描述与示意，
 *  不看原版名字。 */
import {nativeNumber, nativeObject, nativeObjects} from './map-native-values.ts';
import {toHex} from '../lib/color-value.ts';
import {familyOf, type FogFamily} from './map-fog-look.ts';
import type {NativeBlock} from './map-types.ts';

/** 强度档：0 关、1 暗、2 偏暗、3 标准、4 明亮。 */
export type LightLevel = 0 | 1 | 2 | 3 | 4;
export interface LightLook {
    family: FogFamily;
    level: LightLevel;
    broken: boolean;
    /** 示意条：每条设置一根，颜色、高度（强度）。 */ bars: {color: string; height: number}[];
    color: string;
    brightness: number;
}

const colorOf = (row: NativeBlock) => {
    const c = nativeObject(row.Color);
    return [nativeNumber(c?.r) ?? 0, nativeNumber(c?.g) ?? 0, nativeNumber(c?.b) ?? 0] as const;
};
const css = (rgb: readonly number[]) => toHex(rgb);

export function lightLook(block: NativeBlock): LightLook {
    const rows = nativeObjects(block.LightCategorySettings).filter(row => row.On !== false);
    const weight = (row: NativeBlock) => Math.max(0, nativeNumber(row.Weight) ?? 1) || 1;
    const total = rows.reduce((sum, row) => sum + weight(row), 0) || 1;
    const mix = [0, 1, 2].map(i => rows.reduce((sum, row) => sum + colorOf(row)[i] * weight(row), 0) / total);
    const brightness = rows.reduce((sum, row) => sum + (nativeNumber(row.IntensityMul) ?? 1) * weight(row), 0) / total;
    const level: LightLevel = !rows.length || brightness <= 0 ? 0 : brightness < 0.35 ? 1 : brightness < 0.8 ? 2 : brightness <= 1.2 ? 3 : 4;
    return {
        family: familyOf(mix[0], mix[1], mix[2]),
        level,
        broken: rows.some(row => (nativeNumber(row.ChanceBroken) ?? 0) > 0),
        color: css(mix),
        brightness,
        bars: rows
            .slice(0, 8)
            .map(row => ({color: css(colorOf(row)), height: Math.min(100, Math.max(12, ((nativeNumber(row.IntensityMul) ?? 1) / 1.5) * 100))}))
    };
}
