import type {ReadyGuideTerrain} from '../../forge/level-guide/guide-terrain.ts';
import type {LayoutZone} from '../../forge/level-guide/guide-layout.ts';
import type {Bounds, MapGroup, PlacedDoor, Point, ZoneFrame, ZoneSide} from './map-types.ts';

// 区域与门按实机地形放置的纯计算：攻略文字页也建模型，这里不碰 three，3D 与地形块投影留在 map-terrain.ts。

/** 画布单位 / 米：门图标 46 ≈ 5.8 米，物品格 40 = 5 米。 */
export const TERRAIN_SCALE = 8;
/** 一个原版地形块在画布上的方框：corners 按 prefab 的实机位置与朝向转好。 */
type TerrainPiece = {id: string; zone: string; dimension: number; corners: Point[]};
export type TerrainPlan = {
    terrain: ReadyGuideTerrain;
    origins: ReadonlyMap<number, {x: number; y: number; minX: number; maxZ: number}>;
    project: (dimension: number, x: number, z: number) => Point;
    /** 画布坐标 → Unity 平面坐标（3D 路线用同一份投影还原）。 */
    unproject: (dimension: number, point: Point) => [number, number];
    zones: Map<string, Bounds[]>;
    pieces: TerrainPiece[];
    /** 模型库里没有对应模板的地形块 prefab：不画方框，页面照实报告。 */
    missingPrefabs: string[];
    groups: MapGroup[];
};
export type Plane = readonly [number, number];
export const pairs = (values: readonly number[]) =>
    Array.from({length: values.length / 2}, (_, index) => [values[index * 2]!, values[index * 2 + 1]!] as const);
export const boundsOf = (points: readonly Point[]): Bounds => {
    const x = Math.min(...points.map(point => point.x)),
        y = Math.min(...points.map(point => point.y));
    return {x, y, width: Math.max(...points.map(point => point.x)) - x, height: Math.max(...points.map(point => point.y)) - y};
};
type NativeDoor = ReadyGuideTerrain['doors'][number];
/** 攻略里一扇进区门对应的实机门：有地形路线的按 guideDoor 地址找；没有路线（guideDoor 为 null）的按门两侧的区域找，
 *  只认唯一的一扇安全门。找不到返回 undefined，由调用方决定报错还是只列出。 */
export function terrainDoorOf(terrain: ReadyGuideTerrain, zone: Pick<LayoutZone, 'address' | 'parent' | 'door'>): NativeDoor | undefined {
    if (!zone.door) return undefined;
    const routed = terrain.doors.find(door => door.guideDoor?.address === zone.door!.address);
    if (routed) return routed;
    const sides = [zone.address, ...(zone.parent === null ? [] : [zone.parent])].sort().join('|');
    const pathless = terrain.doors.filter(
        door =>
            door.kind === 'security' &&
            door.guideDoor === null &&
            door.zoneIds
                .filter((side): side is string => side !== null)
                .sort()
                .join('|') === sides
    );
    return pathless.length === 1 ? pathless[0] : undefined;
}
/** 攻略门地址 → 实机门（含没有地形路线的门）。 */
export function terrainDoorByAddress(terrain: ReadyGuideTerrain, zones: readonly LayoutZone[], address: string): NativeDoor | undefined {
    const zone = zones.find(entry => entry.door?.address === address);
    return zone ? terrainDoorOf(terrain, zone) : undefined;
}

/** 原生楼层路线按 0.25 米格栅导出，几百个顶点；按半米容差抽稀（Douglas–Peucker），门所在的顶点永远保留。 */
const ROUTE_TOLERANCE = TERRAIN_SCALE / 2;
function simplifyRoute(points: readonly Point[], keep: Point): Point[] {
    if (points.length < 3) return [...points];
    const pinned = points.reduce(
        (best, point, index) =>
            Math.hypot(point.x - keep.x, point.y - keep.y) < Math.hypot(points[best]!.x - keep.x, points[best]!.y - keep.y) ? index : best,
        0
    );
    const marks = new Uint8Array(points.length);
    marks[0] = 1;
    marks[points.length - 1] = 1;
    marks[pinned] = 1;
    const stack: [number, number][] = [];
    for (let index = 1, from = 0; index < points.length; index++)
        if (marks[index]) {
            stack.push([from, index]);
            from = index;
        }
    while (stack.length) {
        const [from, to] = stack.pop()!,
            a = points[from]!,
            b = points[to]!,
            dx = b.x - a.x,
            dy = b.y - a.y,
            length = Math.hypot(dx, dy);
        let worst = -1,
            distance = ROUTE_TOLERANCE;
        for (let index = from + 1; index < to; index++) {
            const p = points[index]!,
                value = length < 1e-9 ? Math.hypot(p.x - a.x, p.y - a.y) : Math.abs((p.x - a.x) * dy - (p.y - a.y) * dx) / length;
            if (value > distance) {
                distance = value;
                worst = index;
            }
        }
        if (worst >= 0) {
            marks[worst] = 1;
            stack.push([from, worst], [worst, to]);
        }
    }
    return points.filter((_, index) => marks[index]);
}

/** 没有占地的区域的占位框（画布单位）：最小宽度放得下一行五个物品图标，与示意布局一致；高度至少按区域里的物品数。
 *  框围住游戏给出的区域中心和这个区域里有实机位置的物品、点位与门，四周留出标题与说明的边距，让标记落在框内、不压住区域名。 */
const PLACEHOLDER_WIDTH = 264,
    PLACEHOLDER_HEIGHT = 144,
    PLACEHOLDER_MARGIN = 72;
export type TerrainPlacement = {zones: ZoneFrame[]; doors: Map<string, PlacedDoor>; groups: MapGroup[]; unplaced: LayoutZone[]};
/** 与 placeGuideZones 同形：区域外框、内容区与门都按实机地形放置，后续物品、步骤与动画照常使用。
 *  地形局部缺失时只标出缺口：没有占地的区域不画轮廓，围着游戏给出的区域中心放虚线占位框（placeholder）；
 *  这一维度没有地形范围、连中心也定位不了的区域不上图（unplaced）。没有地形路线的门放在真实位置，link 为 null。 */
export function placeTerrainZones(input: LayoutZone[], plan: TerrainPlan, heights?: ReadonlyMap<string, number>): TerrainPlacement {
    const terrain = plan.terrain,
        exported = new Map(terrain.zones.map(zone => [zone.id, zone]));
    const banded = new Set(plan.groups.map(group => group.dimension));
    const zones: ZoneFrame[] = [],
        unplaced: LayoutZone[] = [];
    for (const zone of input) {
        const native = exported.get(zone.address),
            rooms = plan.zones.get(zone.address);
        if (rooms?.length) {
            const footprint = native?.footprint,
                project = (x: number, z: number) => plan.project(native!.dimension, x, z);
            // 原生 interior 是占地里最大的空旷矩形：区域标题、物品格与动作都放在这里，不会落到墙外。
            const interior = footprint
                ? boundsOf([project(footprint.interior[0], footprint.interior[1]), project(footprint.interior[2], footprint.interior[3])])
                : rooms[0]!;
            const content = interior.width > 1 && interior.height > 1 ? interior : rooms[0]!;
            const outline = footprint?.rings.map(ring => pairs(ring).map(([x, z]) => project(x, z)));
            const bounds = boundsOf(
                [...rooms, content, ...(outline ? [boundsOf(outline.flat())] : [])].flatMap(room => [
                    {x: room.x, y: room.y},
                    {x: room.x + room.width, y: room.y + room.height}
                ])
            );
            zones.push({zone, ...bounds, rooms, contentBounds: content, ...(outline ? {outline} : {})});
            continue;
        }
        if (!native || !banded.has(native.dimension)) {
            unplaced.push(zone);
            continue;
        }
        const known = [
            native.center,
            ...[...terrain.objects, ...terrain.points].filter(row => row.zoneId === zone.address).map(row => row.position),
            ...terrain.doors.filter(row => row.zoneIds.includes(zone.address)).map(row => row.position)
        ];
        const extent = boundsOf(known.map(position => plan.project(native.dimension, position[0], position[2])));
        const width = Math.max(PLACEHOLDER_WIDTH, extent.width + PLACEHOLDER_MARGIN * 2);
        const height = Math.max(PLACEHOLDER_HEIGHT, heights?.get(zone.address) ?? 0, extent.height + PLACEHOLDER_MARGIN * 2);
        const box = {x: extent.x + extent.width / 2 - width / 2, y: extent.y + extent.height / 2 - height / 2, width, height};
        zones.push({zone, ...box, rooms: [box], contentBounds: box, placeholder: true});
    }
    const placed = new Set(zones.map(frame => frame.zone.address));
    const opposite: Record<ZoneSide, ZoneSide> = {left: 'right', right: 'left', top: 'bottom', bottom: 'top'};
    /** 门在子区域哪一边：从门朝子区域的方向。 */
    const sideToward = (point: Point, toward: Point): ZoneSide => {
        const dx = toward.x - point.x,
            dy = toward.y - point.y;
        return Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'left' : 'right') : dy > 0 ? 'top' : 'bottom';
    };
    const doors = new Map<string, PlacedDoor>();
    for (const zone of input) {
        if (!zone.door || !placed.has(zone.address)) continue;
        const native = terrainDoorOf(terrain, zone);
        if (!native) throw Error(`Guide terrain has no door for ${zone.door.address}`);
        const project = (x: number, z: number) => plan.project(zone.dimension, x, z);
        const point = project(native.position[0], native.position[2]);
        let link: Point[] | null = null,
            side: ZoneSide;
        if (native.guideDoor) {
            link = simplifyRoute(
                pairs(native.guideDoor.path).map(([x, z]) => project(x, z)),
                point
            );
            // 从门朝子区域那一段路的方向。
            const at = link.reduce(
                (closest, value, index) =>
                    Math.hypot(value.x - point.x, value.y - point.y) < Math.hypot(link![closest]!.x - point.x, link![closest]!.y - point.y) ? index : closest,
                0
            );
            side = sideToward(point, link.slice(at + 1).find(value => Math.hypot(value.x - point.x, value.y - point.y) >= TERRAIN_SCALE) ?? link.at(-1)!);
        } else {
            // 没有地形路线：门留在真实位置，路线在这里断开，下游不得按区域中心补连线。方向取游戏给出的子区域中心。
            const child = exported.get(zone.address)!;
            side = sideToward(point, project(child.center[0], child.center[2]));
        }
        doors.set(zone.door.address, {
            address: zone.door.address,
            zone: zone.address,
            parent: zone.parent,
            point,
            link,
            side,
            entry: {point, outside: point, side},
            exit: zone.parent === null ? null : {point, outside: point, side: opposite[side]}
        });
    }
    const used = new Set(zones.map(frame => frame.zone.dimension));
    return {zones, doors, groups: plan.groups.filter(group => used.has(group.dimension)), unplaced};
}
