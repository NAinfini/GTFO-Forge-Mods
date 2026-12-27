import {isRecord} from '../../forge/json.ts';

/** Enemy.ModelDatas[].SizeRange is a native x/y pair, not a Min/Max range. */
export function enemyPreviewSize(value: unknown): {min: number; max: number} | null {
    if (!isRecord(value) || typeof value.x !== 'number' || !Number.isFinite(value.x) || typeof value.y !== 'number' || !Number.isFinite(value.y)) return null;
    return {min: value.x, max: value.y};
}
