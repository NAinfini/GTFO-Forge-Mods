import type {MapScanCoverage} from '../../forge/map/map-types.ts';

export type ScanHandle = 'radius' | 'width' | 'depth' | 'yaw';
export interface ScanHandleChange {
    scale: [number, number, number];
    rotation: [number, number, number];
}

/** Positions and drag math are identical in the plan and the shared 3D viewport. */
export function scanHandles(row: MapScanCoverage, outline: readonly (readonly [number, number])[]): {kind: ScanHandle; point: [number, number]}[] {
    // 没有轮廓就没有可拖的手柄（空数组的 Math.max 是 -Infinity）。
    if (!outline.length) return [];
    const width = Math.max(...outline.map(([x]) => Math.abs(x))),
        depth = Math.max(...outline.map(([, z]) => Math.abs(z)));
    const handles: {kind: ScanHandle; point: [number, number]}[] = [{kind: row.shape ? 'width' : 'radius', point: [width, 0]}];
    if (row.shape?.kind === 'rectangle' || row.shape?.kind === 'ellipse') handles.push({kind: 'depth', point: [0, depth]});
    // A native ring has no authored orientation; preserve its original mesh and radius contract.
    if (row.shape) handles.push({kind: 'yaw', point: [0, -depth - Math.max(width, depth) * 0.3]});
    return handles;
}

/** Pointer vectors are room-local metres, before yaw. Snap matches TransformControls (.1 scale, 15 degrees). */
export function scanHandleChange(
    row: MapScanCoverage,
    handle: ScanHandle,
    start: readonly [number, number],
    end: readonly [number, number],
    radius: number,
    snap: boolean
): ScanHandleChange {
    const yaw = row.shape?.yaw ?? 0,
        cos = Math.cos(yaw),
        sin = Math.sin(yaw);
    const local = ([x, z]: readonly [number, number]): [number, number] => [x * cos - z * sin, x * sin + z * cos];
    const from = local(start),
        to = local(end),
        scale: [number, number, number] = [1, 1, 1];
    let rotation = yaw;
    if (handle === 'yaw') {
        const delta = Math.atan2(end[0], end[1]) - Math.atan2(start[0], start[1]);
        rotation += Math.atan2(Math.sin(delta), Math.cos(delta));
        if (snap) rotation = (Math.round(rotation / (Math.PI / 12)) * Math.PI) / 12;
    } else {
        const depth = handle === 'depth',
            dimension = row.shape?.[depth ? 'depth' : 'width'] ?? radius * 2;
        // 零尺寸拉不出比例：保持原样，不把 NaN／Infinity 交给几何。
        if (!(dimension > 0)) return {scale, rotation: [0, rotation, 0]};
        let ratio = 1 + (2 * (to[depth ? 1 : 0] - from[depth ? 1 : 0])) / dimension;
        if (snap) ratio = Math.round(ratio * 10) / 10;
        if (depth) scale[2] = ratio;
        else {
            scale[0] = ratio;
            if (!row.shape || !['rectangle', 'ellipse'].includes(row.shape.kind)) scale[2] = ratio;
        }
    }
    return {scale, rotation: [0, rotation, 0]};
}
