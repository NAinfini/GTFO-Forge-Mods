import type {MapRoom} from './map-types.ts';
import {createListeners} from '../lib/listeners.ts';

/** Game coordinates (the room prefab root's Unity-local frame), metres. These are render geometry, not native navigation evidence. */
export type GroundTriangle = readonly [number, number, number, number, number, number, number, number, number];
export type GroundBox = readonly [number, number, number, number, number, number];
export interface PlacementGround {
    triangles: GroundTriangle[];
    walls: GroundBox[];
    size?: readonly number[];
    /** The room's centre in the same frame (native footprint centre, else the origin): where new objects land by default. */
    center?: readonly number[];
}
const grounds = new Map<string, PlacementGround>();
let revision = 0;
const listeners = createListeners();
export const placementGroundRevision = () => revision;
export const subscribePlacementGround = listeners.subscribe;
const storedSignature = (room: MapRoom) => JSON.stringify(['stored', room.id, room.reference, room.overrides ?? {}]);
const signature = (room: MapRoom) =>
    JSON.stringify([
        room.id,
        room.reference,
        room.size,
        Array.isArray(room.items) ? room.items.map(p => [p.assetId, p.position, p.rotation, p.scale, p.geometryTransform]) : null
    ]);
/** Returns the floor as it is remembered: the one object every later read of this room gets (what is kept per floor is kept on it). */
export function rememberPlacementGround(room: MapRoom, ground: PlacementGround): PlacementGround {
    const checked = {...ground, size: room.size ?? ground.size};
    grounds.set(signature(room), checked);
    grounds.set(storedSignature(room), checked);
    revision++;
    listeners.emit();
    return checked;
}
/** Forgets every remembered floor. Batch tools call it when they finish, so a process that builds or checks several works does not keep every room's geometry. */
export function releasePlacementGrounds(): void {
    grounds.clear();
}
export function placementGround(room: MapRoom): PlacementGround | null {
    return grounds.get(Array.isArray(room.items) ? signature(room) : storedSignature(room)) ?? null;
}

/** Vertical intersection with the actual triangle; bounding boxes never supply a floor height. */
export function groundHeight(triangle: GroundTriangle, x: number, z: number): number | null {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = triangle;
    const determinant = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(determinant) < 1e-8) return null;
    const a = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / determinant;
    const b = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / determinant,
        c = 1 - a - b;
    return a >= -1e-6 && b >= -1e-6 && c >= -1e-6 ? a * ay + b * by + c * cy : null;
}
function groundWallAt(ground: PlacementGround, p: readonly number[]): boolean {
    return ground.walls.some(
        ([x, y, z, w, h, d]) =>
            p[0]! > x + 0.05 && p[0]! < x + w - 0.05 && p[2]! > z + 0.05 && p[2]! < z + d - 0.05 && p[1]! >= y - 0.05 && p[1]! < y + h - 0.15
    );
}
/** A uniform plan grid over a room's floor triangles, so a point query reads the few triangles near it instead of the whole floor.
 *  Cell lists keep ascending triangle order, so results match a full scan. */
const gridCell = 1,
    gridPad = 1e-3;
interface TriangleGrid {
    minX: number;
    minZ: number;
    maxX: number;
    maxZ: number;
    columns: number;
    rows: number;
    cells: GroundTriangle[][];
}
const grids = new WeakMap<GroundTriangle[], TriangleGrid>();
function triangleGrid(triangles: GroundTriangle[]): TriangleGrid {
    let grid = grids.get(triangles);
    if (grid) return grid;
    let minX = Infinity,
        minZ = Infinity,
        maxX = -Infinity,
        maxZ = -Infinity;
    for (const t of triangles)
        for (const [x, z] of [
            [t[0], t[2]],
            [t[3], t[5]],
            [t[6], t[8]]
        ] as const) {
            minX = Math.min(minX, x);
            maxX = Math.max(maxX, x);
            minZ = Math.min(minZ, z);
            maxZ = Math.max(maxZ, z);
        }
    if (!triangles.length) {
        minX = minZ = maxX = maxZ = 0;
    }
    const columns = Math.floor((maxX - minX) / gridCell) + 1,
        rows = Math.floor((maxZ - minZ) / gridCell) + 1,
        cells: GroundTriangle[][] = Array.from({length: columns * rows}, () => []);
    for (const t of triangles) {
        const x0 = Math.min(t[0], t[3], t[6]) - gridPad,
            x1 = Math.max(t[0], t[3], t[6]) + gridPad,
            z0 = Math.min(t[2], t[5], t[8]) - gridPad,
            z1 = Math.max(t[2], t[5], t[8]) + gridPad;
        for (let column = Math.max(0, Math.floor((x0 - minX) / gridCell)); column <= Math.min(columns - 1, Math.floor((x1 - minX) / gridCell)); column++)
            for (let row = Math.max(0, Math.floor((z0 - minZ) / gridCell)); row <= Math.min(rows - 1, Math.floor((z1 - minZ) / gridCell)); row++)
                cells[row * columns + column]!.push(t);
    }
    grid = {minX, minZ, maxX, maxZ, columns, rows, cells};
    grids.set(triangles, grid);
    return grid;
}
/** The triangles whose plan footprint can contain (x, z), in the floor's own order. */
function trianglesNear(ground: PlacementGround, x: number, z: number): readonly GroundTriangle[] {
    const grid = triangleGrid(ground.triangles),
        column = Math.floor((x - grid.minX) / gridCell),
        row = Math.floor((z - grid.minZ) / gridCell);
    return column >= 0 && row >= 0 && column < grid.columns && row < grid.rows ? grid.cells[row * grid.columns + column]! : [];
}
/** Inside the floor's own plan extent. Room coordinates are not centred on the origin, so the extent comes from the floor triangles, never from a half-size. */
export function groundContains(ground: PlacementGround, p: readonly number[], radius = 0): boolean {
    const {minX, maxX, minZ, maxZ} = triangleGrid(ground.triangles);
    return p[0]! - radius >= minX - 1e-6 && p[0]! + radius <= maxX + 1e-6 && p[2]! - radius >= minZ - 1e-6 && p[2]! + radius <= maxZ + 1e-6;
}
const inRoom = groundContains;
/** 点离地面多近算站在地面上（米）。 */
const groundTolerance = 0.15;
/** (x, z) 处所有可站的地面高度（在房间范围内、不在墙里），按地面三角形自己的顺序；与查询高度无关，逐高度探测的调用方算一次即可。 */
export function groundHeightsAt(ground: PlacementGround, x: number, z: number): number[] {
    const heights: number[] = [];
    if (!inRoom(ground, [x, 0, z])) return heights;
    for (const triangle of trianglesNear(ground, x, z)) {
        const y = groundHeight(triangle, x, z);
        if (y !== null && !groundWallAt(ground, [x, y, z])) heights.push(y);
    }
    return heights;
}
/** `groundHeightsAt` 里离 `height` 最近的一个（同样近取先出现的）；`below` 只认不高于 `height` 的地面（往下落，不往上吸到顶盖上）。 */
export function nearestGroundHeight(heights: readonly number[], height = 0, below = false): number | null {
    let nearest: number | null = null,
        distance = Infinity;
    for (const y of heights) {
        if (below && y > height + groundTolerance) continue;
        const nextDistance = Math.abs(y - height);
        if (nextDistance < distance) {
            nearest = y;
            distance = nextDistance;
        }
    }
    return nearest;
}
/** `below` 只认不高于 `height` 的地面（往下落，不往上吸到顶盖上）。 */
export function groundPoint(room: MapRoom, ground: PlacementGround, x: number, z: number, height = 0, below = false): [number, number, number] | null {
    const y = nearestGroundHeight(groundHeightsAt(ground, x, z), height, below);
    return y === null ? null : [x, y, z];
}
/** The free floor point nearest `near` (default the room centre); `skip` takes the next ones at least `spacing` apart, so several new objects do not land on one spot. */
export function defaultGroundPoint(
    room: MapRoom,
    ground = placementGround(room),
    skip = 0,
    near: readonly number[] = ground?.center ?? [0, 0, 0]
): [number, number, number] {
    const point = ground ? groundPointNear(ground, skip, near) : null;
    if (!point) throw Error('fixed_floor_missing');
    return point;
}
/** Same as `defaultGroundPoint` on a known ground, null when the floor has no free point. */
export function groundPointNear(ground: PlacementGround, skip = 0, near: readonly number[] = [0, 0, 0], below = false): [number, number, number] | null {
    // 按距离由近到远，取第 skip 个与前面各点平面上相隔 spacing 以上的露天点（地面三角大小不一，按序号跳会落在同一处），不够就取最后一个。
    const picked = freeFloorPoints(ground, near, spacing, below, skip + 1);
    const found = picked.at(-1);
    return found ? [...found] : null;
}
/** The whole free-floor list of each remembered floor, by its arguments (`freeFloorPoints` without a limit). */
const wholeFloorLists = new WeakMap<PlacementGround, Map<string, readonly (readonly [number, number, number])[]>>();
/** 房间地面上的露天点，由近到远离 `near`，两两平面上相隔 `gap` 以上（取够 `limit` 个就停）。地面三角包括机器、箱子的顶面，所以它们底下
 *  压着的那块地板也在候选里：头顶不远处还有一层面的点在机器里或台面下，跳过它（机器顶面本身照常可选）。这些点来自渲染几何，
 *  不是导航网格：作者拿它挑落点，地图视图才是最终核对。 */
export function freeFloorPoints(
    ground: PlacementGround,
    near: readonly number[] = ground.center ?? [0, 0, 0],
    gap = spacing,
    below = false,
    limit = Infinity
): [number, number, number][] {
    // The whole list of a room (no limit) costs seconds on a large room and is asked again for every spread placement and floor read:
    // it is kept per remembered floor (a changed room is a new floor object) and handed out as a copy.
    const key = limit === Infinity ? JSON.stringify([near, gap, below]) : null,
        kept = key === null ? undefined : wholeFloorLists.get(ground)?.get(key);
    if (kept) return kept.map(point => [...point]);
    const away = (p: readonly number[]) => (p[0]! - near[0]!) ** 2 + (p[2]! - near[2]!) ** 2 + Math.abs(p[1]! - near[1]!);
    const centre = (t: GroundTriangle) =>
        [(t[0] + t[3] + t[6]) / 3, (t[1] + t[4] + t[7]) / 3, (t[2] + t[5] + t[8]) / 3].map(n => Math.round(n * 1e6) / 1e6) as [number, number, number];
    // A garden room has two million triangles: only the distances are sorted, and a point is tested against walls and covers when its turn comes.
    const distances = Float64Array.from(ground.triangles, triangle => away(centre(triangle))),
        order = Uint32Array.from(distances, (_, index) => index).sort((a, b) => distances[a]! - distances[b]! || a - b);
    const picked: [number, number, number][] = [],
        taken = new Map<string, (readonly [number, number, number])[]>(),
        cell = (n: number) => Math.floor(n / gap);
    const crowded = (p: readonly number[]) => {
        for (let x = cell(p[0]!) - 1; x <= cell(p[0]!) + 1; x++)
            for (let z = cell(p[2]!) - 1; z <= cell(p[2]!) + 1; z++)
                if (taken.get(x + ',' + z)?.some(q => (q[0] - p[0]!) ** 2 + (q[2] - p[2]!) ** 2 < gap ** 2)) return true;
        return false;
    };
    for (const index of order) {
        const p = centre(ground.triangles[index]!);
        if (!p.some(n => Math.abs(n) > 1e-6) || (below && p[1] > near[1]! + groundTolerance) || crowded(p)) continue;
        if (!inRoom(ground, p) || groundWallAt(ground, p) || covered(ground, p)) continue;
        picked.push(p);
        const key = cell(p[0]) + ',' + cell(p[2]);
        taken.set(key, [...(taken.get(key) ?? []), p]);
        if (picked.length >= limit) break;
    }
    if (key !== null) {
        const lists = wholeFloorLists.get(ground) ?? new Map<string, readonly (readonly [number, number, number])[]>();
        lists.set(
            key,
            picked.map(point => [...point] as const)
        );
        wholeFloorLists.set(ground, lists);
    }
    return picked;
}
/** 依次默认放下的同类物体铺满整间房：第一件在离中心最近的露天点，之后每件取离已放各件最远的露天点（平面距离），不在中心挤成一团。
 *  只在房间的主地面上铺（露天点最多的那一层高度，±0.75 米）：机器顶面和高处走廊也是露天点，最远点不该总落到那里。 */
export function spreadGroundPoint(ground: PlacementGround, taken: readonly (readonly number[])[]): [number, number, number] | null {
    const all = freeFloorPoints(ground),
        levels = new Map<number, number>();
    for (const p of all) levels.set(Math.round(p[1] * 2) / 2, (levels.get(Math.round(p[1] * 2) / 2) ?? 0) + 1);
    const main = [...levels].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0,
        points = all.filter(p => Math.abs(p[1] - main) <= 0.75);
    if (!taken.length) return points[0] ? [...points[0]] : null;
    let best: [number, number, number] | null = null,
        bestDistance = -1;
    for (const p of points) {
        const distance = Math.min(...taken.map(q => (q[0]! - p[0]) ** 2 + (q[2]! - p[2]) ** 2));
        if (distance > bestDistance) {
            best = p;
            bestDistance = distance;
        }
    }
    return best && [...best];
}
/** 依次默认放下的几件之间的平面间距（米）。 */
const spacing = 1.5;
/** 站人要的头顶空间（米）：点上方这么高以内还有一层朝上的面（机器、台面、楼梯），这个点就被盖住了。 */
export const headroom = 2;
function covered(ground: PlacementGround, p: readonly number[]): boolean {
    return groundHeightsAt(ground, p[0]!, p[2]!).some(y => y > p[1]! + groundTolerance && y < p[1]! + headroom);
}
/** A height band over a floor point that must hold no other surface, in metres over the floor. */
export type FloorClearance = readonly [number, number];
/** Where a person stands: no deck, shelf or crate top at head height. A rendered floor surface can lie under a raised slab or inside a prop; nobody stands there. */
export const standingClearance: FloorClearance = [1, 2.5];
/** The floor height nearest y among one plan point's floor heights (`groundHeightsAt`) with no surface in the band over it: a surface in the band
 *  is exactly one the floor search returns for the band's middle height, within half the band. */
export function clearFloorHeight(heights: readonly number[], y: number, [low, high]: FloorClearance): number | null {
    const floor = nearestGroundHeight(heights, y);
    if (floor === null) return null;
    const middle = (low + high) / 2,
        over = nearestGroundHeight(heights, floor + middle);
    return over === null || Math.abs(over - floor - middle) > (high - low) / 2 ? floor : null;
}
/** Standing floor on a 1 m plan grid `half` metres each way around `center`: the levels people stand on (each the most common height, to the
 *  centimetre, of a 0.5 m bucket holding at least 12 points; lowest first) with the points of each bucket (`counts`), how many plan points were
 *  probed and how many have standing floor. */
export function standingFloor(
    ground: PlacementGround,
    center: readonly number[],
    half: readonly [number, number] = [31, 31]
): {levels: number[]; counts: number[]; points: number; standing: number} {
    const buckets = new Map<number, number[]>();
    let points = 0,
        standing = 0;
    for (let x = half[0]; x >= -half[0]; x--)
        for (let z = -half[1]; z <= half[1]; z++) {
            points++;
            const seen = new Map<number, number>(),
                column = groundHeightsAt(ground, center[0]! + x, center[2]! + z);
            for (let y = -16; y <= 16; y += 1) {
                const height = clearFloorHeight(column, y, standingClearance);
                if (height !== null) seen.set(Math.round(height * 2) / 2, height);
            }
            if (seen.size) standing++;
            for (const [bucket, height] of seen) buckets.set(bucket, [...(buckets.get(bucket) ?? []), height]);
        }
    const rows = [...buckets.values()]
        .filter(rows => rows.length >= 12)
        .map(rows => {
            const tally = new Map<number, number>();
            for (const height of rows) tally.set(Math.round(height * 100) / 100, (tally.get(Math.round(height * 100) / 100) ?? 0) + 1);
            return [[...tally].sort((a, b) => b[1] - a[1])[0]![0], rows.length] as const;
        })
        .sort((a, b) => a[0] - b[0]);
    return {levels: rows.map(row => row[0]), counts: rows.map(row => row[1]), points, standing};
}
/** A warp target on a floor of 1 m pillar squares (a vanilla dimension site, each square two triangles sharing the diagonal from
 *  vertex 0 to vertex 2). The game takes a pillar's node closest in height without a height limit, so a point is valid when a square
 *  covers it in plan; `nearest` is the node the game would put the player on: the nearest square's centre (the covering one when
 *  valid), at the node height closest to the point. */
export function pillarLanding(ground: PlacementGround, p: readonly number[]): {valid: boolean; nearest: [number, number, number] | null} {
    const valid = trianglesNear(ground, p[0]!, p[2]!).some(t => groundHeight(t, p[0]!, p[2]!) !== null);
    let nearest: [number, number, number] | null = null,
        best = Infinity;
    for (const t of ground.triangles) {
        const centre: [number, number, number] = [(t[0] + t[6]) / 2, (t[1] + t[7]) / 2, (t[2] + t[8]) / 2];
        const distance = Math.hypot(centre[0] - p[0]!, centre[2] - p[2]!) * 1e3 + Math.abs(centre[1] - p[1]!);
        if (distance < best) {
            best = distance;
            nearest = centre;
        }
    }
    return {valid, nearest};
}
/** Shape-only validation still checks room membership; loaded geometry adds floor and wall checks. */
export function fixedGroundProblem(room: MapRoom, p: readonly number[]): string | null {
    if (p.length !== 3 || !p.every(Number.isFinite)) return null;
    const ground = placementGround(room);
    if (!ground) return null;
    if (!inRoom(ground, p)) return 'fixed_position_outside';
    if (groundWallAt(ground, p)) return 'fixed_position_wall';
    if (
        !trianglesNear(ground, p[0]!, p[2]!).some(t => {
            const y = groundHeight(t, p[0]!, p[2]!);
            return y !== null && Math.abs(y - p[1]!) <= groundTolerance;
        })
    )
        return 'fixed_position_floor';
    return null;
}
