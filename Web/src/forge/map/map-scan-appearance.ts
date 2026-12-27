import type {MapScanCoverage, MapScanPlayers, MapScanColor, MapScanShape} from './map-types.ts';
import {finiteSingle} from './map-room-point.ts';
import {isRecord} from '../json.ts';
import {toHex} from '../lib/color-value.ts';
import {t} from '../../shared/i18n/i18n.ts';

/** Native enum, dump.cs 610252. NotSet (0) is a sentinel, not a displayed colour. */
export const scanColorModes = [1, 2, 3, 4, 5, 6] as const;
export const scanShapeKinds = ['circle', 'hexagon', 'square', 'rectangle', 'ellipse', 'heart'] as const;
const scanPlayersValid = (v: unknown): v is MapScanPlayers =>
    isRecord(v) &&
    (v.rule === 'any' || v.rule === 'team'
        ? Object.keys(v).every(k => k === 'rule')
        : v.rule === 'range' &&
          Object.keys(v).every(k => ['rule', 'min', 'max'].includes(k)) &&
          Number.isInteger(v.min) &&
          Number(v.min) >= 1 &&
          Number(v.min) <= 4 &&
          Number.isInteger(v.max) &&
          Number(v.max) >= Number(v.min) &&
          Number(v.max) <= 4);
export const scanColorsValid = (v: unknown): v is MapScanColor[] =>
    Array.isArray(v) &&
    v.length > 0 &&
    v.length <= 6 &&
    v.every(
        (c, i) =>
            isRecord(c) &&
            Object.keys(c).every(k => k === 'mode' || k === 'color') &&
            scanColorModes.includes(c.mode as 1) &&
            v.findIndex(other => other.mode === c.mode) === i &&
            Array.isArray(c.color) &&
            c.color.length === 4 &&
            c.color.every(finiteSingle)
    );
export function scanShapeValid(v: unknown): v is MapScanShape {
    return (
        isRecord(v) &&
        Object.keys(v).every(k => ['kind', 'width', 'depth', 'yaw'].includes(k)) &&
        scanShapeKinds.includes(v.kind as 'circle') &&
        finiteSingle(v.width) &&
        Math.fround(v.width) > 0 &&
        finiteSingle(v.depth) &&
        Math.fround(v.depth) > 0 &&
        finiteSingle(v.yaw) &&
        (!['circle', 'square', 'hexagon', 'heart'].includes(String(v.kind)) || v.width === v.depth) &&
        Math.fround(scanShapeRadius(v as unknown as MapScanShape)) > 0 &&
        Number.isFinite(Math.fround(Math.fround(scanShapeRadius(v as unknown as MapScanShape)) ** 2))
    );
}
/** One outline defines the concave heart's hit area and drawn mesh. Heart is centred at its sampled bounding box. */
export function scanShapeOutline(s: MapScanShape): [number, number][] {
    const w = s.width / 2,
        d = s.depth / 2;
    if (s.kind === 'square' || s.kind === 'rectangle')
        return [
            [-w, -d],
            [w, -d],
            [w, d],
            [-w, d]
        ];
    const count = s.kind === 'hexagon' ? 6 : 96;
    const points = Array.from({length: count}, (_, i): [number, number] => {
        const a = (i * 2 * Math.PI) / count;
        if (s.kind === 'heart') return [16 * Math.sin(a) ** 3, 13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)];
        return [w * Math.cos(a), d * Math.sin(a)];
    });
    if (s.kind === 'heart') {
        const min = Math.min(...points.map(p => p[1])),
            max = Math.max(...points.map(p => p[1]));
        return points.map(([x, z]): [number, number] => [(x * w) / 16, ((z - (min + max) / 2) * s.depth) / (max - min)]).reverse();
    }
    return points;
}
export function scanShapeRadius(s: MapScanShape): number {
    if (s.kind === 'circle' || s.kind === 'ellipse') return Math.max(s.width, s.depth) / 2;
    return Math.max(...scanShapeOutline(s).map(([x, z]) => Math.hypot(x, z)));
}
/** Inspector and viewport edits share the same stored shape/radius invariant. */
export function setScanShape(row: MapScanCoverage, shape: MapScanShape | undefined): void {
    if (shape) {
        row.shape = shape;
        row.coverage = 'radius';
        row.radius = scanShapeRadius(shape);
    } else delete row.shape;
}
export function transformScanAppearance(row: MapScanCoverage, scale: readonly number[] | undefined, yaw: number, radius: number): void {
    if (row.shape) {
        const s = row.shape,
            separate = s.kind === 'rectangle' || s.kind === 'ellipse';
        setScanShape(row, {...s, yaw, width: s.width * Math.abs(scale?.[0] ?? 1), depth: s.depth * Math.abs(scale?.[separate ? 2 : 0] ?? 1)});
    } else if (scale) {
        row.coverage = 'radius';
        row.radius = radius * Math.abs(scale[0]);
    }
}
/** 扫描圈上的文字上限，与模组读取的上限一致。 */
export const scanTextMaximumLength = 200;
/** 模组只读一行、首尾无空白、不带控制字符的文字。 */
export const scanTextValid = (v: unknown): v is string =>
    typeof v === 'string' && !!v && v === v.trim() && v.length <= scanTextMaximumLength && [...v].every(c => c >= ' ' && c !== '\x7f');
export function scanAppearanceProblems(row: MapScanCoverage): string[] {
    const result: string[] = [];
    if (row.text !== undefined && !scanTextValid(row.text)) result.push('text');
    if (row.players !== undefined && !scanPlayersValid(row.players)) result.push('players');
    if (row.colors !== undefined && !scanColorsValid(row.colors)) result.push('colors');
    if (
        row.shape !== undefined &&
        (!scanShapeValid(row.shape) ||
            row.coverage !== 'radius' ||
            !finiteSingle(row.radius) ||
            Math.fround(row.radius) <= 0 ||
            Math.abs(row.radius - scanShapeRadius(row.shape)) > scanShapeRadius(row.shape) * 1e-6)
    )
        result.push('shape');
    return result;
}
export function scanPlayerLabel(players: MapScanPlayers | undefined): string {
    return players?.rule === 'range'
        ? t('mapInspector.scanAppearance.rangeLabel', {min: players.min, max: players.max})
        : t(players?.rule === 'team' ? 'mapInspector.scanAppearance.team' : 'mapInspector.scanAppearance.any');
}
export function scanPreviewColor(row: MapScanCoverage | undefined, defaults?: readonly {mode: number; color: readonly number[]}[]): string | undefined {
    const color =
        row?.colors?.find(c => c.mode === 1)?.color ??
        row?.colors?.find(c => c.mode === 2)?.color ??
        row?.colors?.[0]?.color ??
        defaults?.find(c => c.mode === 1)?.color;
    return color ? toHex(color) : undefined;
}
export const hasScanSettings = (row: MapScanCoverage) =>
    row.coverage !== 'preset' ||
    !!(
        row.route ||
        row.teamSpeeds ||
        row.movement ||
        row.players ||
        row.colors ||
        row.shape ||
        row.position ||
        row.points !== undefined ||
        row.requiredItems ||
        row.reduceSpeed !== undefined ||
        row.text !== undefined
    );
