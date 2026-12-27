/** 原版雾块「看起来是什么样」：只按块上的真实数值（颜色、浓度、低处加浓、感染、流动）生成可读描述与示意，
 *  不看原版名字（名字常与数值不符，例如名为 green 的块实际是近白色）。 */
import {nativeNumber, nativeObject} from './map-native-values.ts';
import {toHex} from '../lib/color-value.ts';
import type {NativeBlock} from './map-types.ts';

export type FogFamily = 'white' | 'warm' | 'cool' | 'green' | 'sand' | 'blue' | 'red' | 'grey' | 'dark';
export const fogFamilies: readonly FogFamily[] = ['cool', 'white', 'warm', 'green', 'sand', 'blue', 'red', 'grey', 'dark'];
export type FogStrength = 0 | 1 | 2 | 3 | 4;

export interface FogLook {
    color: string;
    family: FogFamily;
    /** 整体浓度档：0 无、1 极淡、2 淡、3 中、4 浓。 */ strength: FogStrength;
    /** 加浓层：up=高处、down=低处；null 是均匀雾。 */ layer: {side: 'down' | 'up'; height: number; strength: 1 | 2 | 3} | null;
    toxic: boolean;
    infection: number;
    fast: boolean;
    /** 示意图的整体不透明度与加浓层不透明度（0–1，对数映射）。 */ base: number;
    boost: number;
}

const clamp = (value: number) => Math.min(1, Math.max(0, value));
/** 浓度是 1e-4 到 4e-2 的量级：按对数映射到 0–1，示意图里淡雾也看得见。 */
const opacity = (density: number) => (density <= 0 ? 0 : clamp((Math.log10(density) + 4.3) / 2.9) * 0.82 + 0.06);

/** 颜色归到哪一族：雾和灯光共用。 */
export function familyOf(r: number, g: number, b: number): FogFamily {
    const max = Math.max(r, g, b),
        min = Math.min(r, g, b),
        s = max <= 0 ? 0 : (max - min) / max;
    let hue = 0;
    if (max !== min) {
        const d = max - min;
        hue = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
        hue *= 60;
    }
    if (max < 0.45) return 'dark';
    if (s < 0.08) return max > 0.8 ? 'white' : 'grey';
    if (s < 0.3 && max > 0.75) return hue >= 140 && hue <= 260 ? 'cool' : 'warm';
    if (hue < 15 || hue >= 330) return 'red';
    if (hue < 65) return 'sand';
    if (hue < 175) return 'green';
    return s < 0.3 ? 'grey' : 'blue';
}

export function fogLook(block: NativeBlock): FogLook {
    const c = nativeObject(block.FogColor),
        r = nativeNumber(c?.r) ?? 0,
        g = nativeNumber(c?.g) ?? 0,
        b = nativeNumber(c?.b) ?? 0;
    const enabled = block.Enabled !== false,
        density = enabled ? Math.max(0, nativeNumber(block.FogDensity) ?? 0) : 0;
    const boost = enabled ? Math.max(0, nativeNumber(block.DensityHeightMaxBoost) ?? 0) : 0,
        range = nativeNumber(block.DensityHeightRange) ?? 0;
    const infection = Math.max(0, nativeNumber(block.Infection) ?? 0),
        speed = nativeNumber(block.DensityNoiseSpeed) ?? 0;
    const strength: FogStrength = density <= 0 ? 0 : density < 0.0004 ? 1 : density < 0.0015 ? 2 : density < 0.008 ? 3 : 4;
    const layer =
        boost > 0 && range !== 0
            ? {
                  side: range < 0 ? ('up' as const) : ('down' as const),
                  height: nativeNumber(block.DensityHeightAltitude) ?? 0,
                  strength: (boost < 0.005 ? 1 : boost < 0.04 ? 2 : 3) as 1 | 2 | 3
              }
            : null;
    return {
        color: toHex([r, g, b]),
        family: familyOf(r, g, b),
        strength,
        layer,
        toxic: infection > 0,
        infection,
        fast: speed >= 0.3,
        base: opacity(density),
        boost: opacity(density + boost)
    };
}
