import type {ReadyGuideTerrain} from '../../forge/level-guide/guide-terrain.ts';

// 3D 视图与布防标注的区域标注点。

/** 平面点所在楼层高度：最近的地形块的高度（实机位姿）；给了区域时只看这个区域的地形块。 */
function floorAt(terrain: ReadyGuideTerrain, dimension: number, x: number, z: number, zone?: string): number {
    let best = Infinity,
        height = 0;
    const own = zone !== undefined && terrain.pieces.some(piece => piece.zoneId === zone);
    for (const piece of terrain.pieces)
        if (piece.dimension === dimension && (!own || piece.zoneId === zone)) {
            const distance = Math.hypot(piece.position[0] - x, piece.position[2] - z);
            if (distance < best) {
                best = distance;
                height = piece.position[1];
            }
        }
    return height;
}
/** 区域的标注点：占地内最大矩形的中心（门的地形路线也从这里出发），落在楼层上。没有占地时是游戏给出的区域中心。 */
export function zoneSpot(terrain: ReadyGuideTerrain, zone: ReadyGuideTerrain['zones'][number]): [number, number, number] {
    if (!zone.footprint) return zone.center;
    const [minX, minZ, maxX, maxZ] = zone.footprint.interior,
        x = (minX + maxX) / 2,
        z = (minZ + maxZ) / 2;
    return [x, floorAt(terrain, zone.dimension, x, z, zone.id), z];
}
