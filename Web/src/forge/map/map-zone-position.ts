import {nativeNumber, nativeObject} from './map-native-values.ts';
import type {JsonValue} from '../contracts.ts';

/** 区域内位置偏好：原版 `ZonePlacementWeights` 的 Start / Middle / End，即区域靠入口的一段、中段和深处。
 *  终端、目标的候选区域和区域补给共用这一份。 */
export type ZonePosition = 'any' | 'start' | 'middle' | 'end';
export type ZoneWeights = {Start: number; Middle: number; End: number};

const presets: Record<ZonePosition, ZoneWeights> = {
    any: {Start: 0, Middle: 0, End: 0},
    start: {Start: 1, Middle: 0, End: 0},
    middle: {Start: 0, Middle: 1, End: 0},
    end: {Start: 0, Middle: 0, End: 1}
};
export const zonePositions = Object.keys(presets) as ZonePosition[];

export function zonePositionWeights(position: ZonePosition): ZoneWeights {
    return {...presets[position]};
}

/** 读原生值里的三项权重，缺省按 0。 */
export function zoneWeights(value: JsonValue | undefined): ZoneWeights {
    const weights = nativeObject(value),
        read = (key: keyof ZoneWeights) => nativeNumber(weights?.[key]) ?? 0;
    return {Start: read('Start'), Middle: read('Middle'), End: read('End')};
}

/** 三项相等为“不限”：原版绝大多数区域的补给和终端都写全 0（缺省同样按 0），“不限”也写回全 0。
 *  只有一项大于 0 为那一段；其余是原数据自带的混合比例，原样保留。 */
export function zonePositionOf(value: JsonValue | undefined): ZonePosition | 'custom' {
    const {Start, Middle, End} = zoneWeights(value);
    if (Start === Middle && Middle === End) return 'any';
    if (Start > 0 && Middle === 0 && End === 0) return 'start';
    if (Middle > 0 && Start === 0 && End === 0) return 'middle';
    if (End > 0 && Start === 0 && Middle === 0) return 'end';
    return 'custom';
}
