/** 房间 yaw：绕 +Y 的角度（度），任意实数，规范到 [0,360)；0 朝 +Z，90 朝 +X（俯视顺时针）。
 *  与 ForgeMap 的 `RoomYaw` / `DeclaredFootprints.Place` 是同一套规则：两边对同一个 yaw 给出同一组格子。 */
export const normalizeYaw = (degrees: number): number => {
    const value = Math.round((((degrees % 360) + 360) % 360) * 1e6) / 1e6;
    return value >= 360 ? 0 : value;
};
/** 两个 yaw 是否同一朝向（千分之一度内）。 */
export const sameYaw = (a: number, b: number): boolean => {
    const gap = Math.abs(normalizeYaw(a) - normalizeYaw(b));
    return Math.min(gap, 360 - gap) <= 1e-3;
};
/** 朝向向量 (x,z) 的 yaw；千分之一度内的导入噪声并到四分之一转，斜的方向原样保留。 */
export function outwardYaw(x: number, z: number): number {
    const degrees = normalizeYaw((Math.atan2(x, z) * 180) / Math.PI),
        quarter = Math.round(degrees / 90) * 90;
    return normalizeYaw(Math.abs(degrees - quarter) < 1e-3 ? quarter : degrees);
}
const isQuarter = (yaw: number) => Math.abs(yaw / 90 - Math.round(yaw / 90)) * 90 <= 1e-4;
const zero = (value: number) => (value === 0 ? 0 : value);
/** 本地水平点按 yaw 转：90 把前方 (0,1) 转到右方 (1,0)；四分之一转精确。 */
export function turnXZ(x: number, z: number, yaw: number): [number, number] {
    const degrees = normalizeYaw(yaw);
    if (isQuarter(degrees)) {
        const quarter = Math.round(degrees / 90) % 4;
        return (quarter === 0 ? [x, z] : quarter === 1 ? [z, -x] : quarter === 2 ? [-x, -z] : [-z, x]).map(zero) as [number, number];
    }
    const radians = (degrees * Math.PI) / 180,
        c = Math.cos(radians),
        s = Math.sin(radians);
    return [zero(x * c + z * s), zero(z * c - x * s)];
}
/** 本地占地格按 yaw 转到以锚点为原点的格子，转法与点相同（`turnXZ`，90 把 (x,z) 转到 (z,-x)）：四分之一转逐格；其余角度占满每个本地格的旋转后
 *  方块外框盖到的格（45° 时每个本地格约 3×3 格），多出来的格是浪费，不是错误。 */
export function turnFootprint(cells: readonly {x: number; z: number}[], yaw: number): {x: number; z: number}[] {
    const degrees = normalizeYaw(yaw);
    if (isQuarter(degrees))
        return cells.map(({x, z}) => {
            const [tx, tz] = turnXZ(x, z, degrees);
            return {x: tx, z: tz};
        });
    const radians = (degrees * Math.PI) / 180,
        half = (Math.abs(Math.cos(radians)) + Math.abs(Math.sin(radians))) / 2,
        seen = new Set<string>(),
        result: {x: number; z: number}[] = [];
    for (const cell of cells) {
        const [cx, cz] = turnXZ(cell.x, cell.z, degrees);
        for (let x = Math.floor(cx - half - 1); x <= Math.ceil(cx + half + 1); x++)
            for (let z = Math.floor(cz - half - 1); z <= Math.ceil(cz + half + 1); z++) {
                if (Math.min(x + 0.5, cx + half) - Math.max(x - 0.5, cx - half) <= 1e-3 || Math.min(z + 0.5, cz + half) - Math.max(z - 0.5, cz - half) <= 1e-3)
                    continue;
                const key = x + ',' + z;
                if (!seen.has(key)) {
                    seen.add(key);
                    result.push({x: zero(x), z: zero(z)});
                }
            }
    }
    return result.sort((a, b) => a.x - b.x || a.z - b.z);
}
