export interface RoomGeometryBounds {
    min: readonly number[];
    max: readonly number[];
}

/** The outline encloses the loaded room in place. Its Y origin is the actual geometry's minimum,
 * not the prefab root; this never changes a part's Unity-local pose or its exported transform. */
export function roomDesignBounds(size: readonly number[], geometry: RoomGeometryBounds | null, centre: readonly [number, number] = [0, 0]): RoomGeometryBounds {
    if (size.length !== 3 || size.some(value => !Number.isFinite(value) || value <= 0)) throw Error('Invalid room design size');
    const [cx, cz] = centre;
    if (!geometry) return {min: [cx - size[0] / 2, 0, cz - size[2] / 2], max: [cx + size[0] / 2, size[1], cz + size[2] / 2]};
    if (
        geometry.min.length !== 3 ||
        geometry.max.length !== 3 ||
        geometry.min.some((value, i) => !Number.isFinite(value) || !Number.isFinite(geometry.max[i]) || value > geometry.max[i])
    )
        throw Error('Invalid room geometry bounds');
    return {
        min: [Math.min(cx - size[0] / 2, geometry.min[0]), geometry.min[1], Math.min(cz - size[2] / 2, geometry.min[2])],
        max: [Math.max(cx + size[0] / 2, geometry.max[0]), geometry.max[1], Math.max(cz + size[2] / 2, geometry.max[2])]
    };
}
