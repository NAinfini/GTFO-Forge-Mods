import {defineDataResource} from '../../../forge/lib/data-resource.ts';
import type {PlanScanShape} from './playback/plan-script.ts';

// 扫描段的样子只读游戏资源里的原生扫描预设（data/native/scan-facts.json，按 ChainedPuzzleType 编号）：
// 集群的圈数（clusterCount）和每个圈的半径（scanners[0].radius）都是游戏里的真值。

interface Preset {
    clusterCount: number;
    radius: number;
    sustained: boolean;
    moving: boolean;
}
const presets = defineDataResource('data/native/scan-facts.json', value => {
    const rows = (value as {presets?: {id: number; name: string; clusterCount?: number; scanners?: {radius?: number}[]}[]}).presets ?? [];
    return new Map(
        rows.map(row => [
            row.id,
            {
                clusterCount: row.clusterCount ?? 0,
                radius: row.scanners?.[0]?.radius ?? 0,
                sustained: /Sustained/i.test(row.name),
                moving: /Moving/i.test(row.name)
            } satisfies Preset
        ])
    );
});

/** 一段扫描：shape 样子，count 圈数，radius 每个圈的半径（米），sustained 持续扫描，moving 移动扫描。 */
export interface ScanSegment {
    shape: PlanScanShape;
    count: number;
    radius: number;
    sustained: boolean;
    moving: boolean;
}

/** 集群里 6 个圈以上就是散点扫描（很多很多个小圈），2–5 个是几个小圈；单个圈半径不到 1.5 m 是小圈。 */
export function scanSegment(type: number): ScanSegment | null {
    const preset = presets.get().get(type);
    if (!preset || preset.radius <= 0) return null;
    const count = Math.max(1, preset.clusterCount);
    const shape: PlanScanShape = count >= 6 ? 'scatter' : count >= 2 ? 'cluster' : preset.radius < 1.5 ? 'small' : 'big';
    return {shape, count, radius: Math.round(preset.radius * 100) / 100, sustained: preset.sustained, moving: preset.moving};
}
/** 没有扫描构型数据（任务扫描、撤离前的扫描）时画的普通圈。 */
export const PLAIN_SCAN: ScanSegment = {shape: 'plain', count: 1, radius: 2.6, sustained: false, moving: false};
