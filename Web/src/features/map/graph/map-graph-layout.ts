/** 结构图的两遍布局：第一遍在每个区里排房间小卡，得出区的内框大小；第二遍把区当作定尺寸的块摆开。
 *  房间落在格子上时按游戏里的平面方位摆（北在上、东在右），再用 elkjs 的重叠消除（SPOrE）推开叠在一起的卡，上下左右的先后不变；
 *  还没有格位的关卡按区内门、区域门排成自上而下的树（elkjs layered）。区卡片抬头的高度由界面量出来再传进第二遍，这里不写死。
 *  elkjs 经 shared/lib/elk-layout.ts 跑在后台线程。连线从哪一面出入由 `routeDoors` 按门在游戏里开的那一面定。 */
import {elkLayout as layout} from '../../../shared/lib/elk-layout.ts';
import {NATIVE_CELL, type RoomSide} from '../../../forge/map/map-room-layout.ts';
import type {GraphRoom, MapGraph} from './map-graph-model.ts';

export const ROOM_W = 176,
    ROOM_H = 40,
    ZONE_PAD = 12,
    ZONE_MIN_W = 232,
    COLUMN_GAP = 160;
export interface ZoneInterior {
    width: number;
    height: number;
    rooms: ReadonlyMap<string, {x: number; y: number}>;
}
export interface ZoneBox {
    x: number;
    y: number;
    width: number;
    height: number;
    /** 长链折成的第几列（从 0 起）；跨列的区域门从右边出、进下一列的左边。 */ column: number;
}

const layered = {'elk.algorithm': 'layered', 'elk.direction': 'DOWN', 'elk.layered.nodePlacement.strategy': 'BRANDES_KOEPF', 'elk.edgeRouting': 'ORTHOGONAL'};
/** 一个游戏格（64 m）在图上折多少像素：横着放得下一张房间卡加间隙，竖着放得下一张卡高加一扇门。 */
const CELL_X = ROOM_W + 28,
    CELL_Y = ROOM_H + 36;
/** 游戏平面坐标 → 图上坐标：x 向右，z（北）向上。 */
const screenOf = ([x, z]: readonly [number, number]) => ({x: (x / NATIVE_CELL) * CELL_X, y: (-z / NATIVE_CELL) * CELL_Y});
interface Block {
    id: string;
    x: number;
    y: number;
    width: number;
    height: number;
}
/** 按初始位置摆好的块里叠在一起的推开（SPOrE），再把左上角挪到 0。 */
async function spread(id: string, blocks: Block[], spacing: number): Promise<Map<string, {x: number; y: number}>> {
    const laid =
        blocks.length > 1
            ? ((
                  await layout({
                      id,
                      layoutOptions: {
                          'elk.algorithm': 'sporeOverlap',
                          'elk.spacing.nodeNode': String(spacing),
                          'elk.padding': '[top=0,left=0,bottom=0,right=0]'
                      },
                      children: blocks.map(block => ({...block}))
                  })
              ).children ?? [])
            : blocks;
    const minX = Math.min(...laid.map(node => node.x ?? 0)),
        minY = Math.min(...laid.map(node => node.y ?? 0));
    return new Map(laid.map(node => [node.id, {x: (node.x ?? 0) - minX, y: (node.y ?? 0) - minY}]));
}
const placedRooms = (rooms: readonly GraphRoom[]) => rooms.filter((room): room is GraphRoom & {at: [number, number]} => !!room.at);

/** 第一遍：每个没折叠的区里，房间按游戏里的方位摆；有房间还没落到格子上就按区内门排成小树。 */
export async function layoutZoneInteriors(graph: MapGraph, collapsed: ReadonlySet<string>): Promise<Map<string, ZoneInterior>> {
    const result = new Map<string, ZoneInterior>();
    await Promise.all(
        graph.zones.map(async zone => {
            if (collapsed.has(zone.id) || !zone.rooms.length) {
                result.set(zone.id, {width: ZONE_MIN_W, height: 0, rooms: new Map()});
                return;
            }
            const placed = placedRooms(zone.rooms);
            if (placed.length === zone.rooms.length) {
                const at = await spread(
                    zone.id,
                    placed.map(room => {
                        const centre = screenOf(room.at);
                        return {id: room.id, x: centre.x - ROOM_W / 2, y: centre.y - ROOM_H / 2, width: ROOM_W, height: ROOM_H};
                    }),
                    14
                );
                const inner = Math.max(...[...at.values()].map(point => point.x)) + ROOM_W,
                    width = Math.max(ZONE_MIN_W, inner + ZONE_PAD * 2),
                    offset = (width - inner) / 2;
                result.set(zone.id, {
                    width,
                    height: Math.max(...[...at.values()].map(point => point.y)) + ROOM_H + ZONE_PAD,
                    rooms: new Map([...at].map(([id, point]) => [id, {x: point.x + offset, y: point.y}]))
                });
                return;
            }
            const laid = await layout({
                id: zone.id,
                layoutOptions: {
                    ...layered,
                    'elk.spacing.nodeNode': '14',
                    'elk.layered.spacing.nodeNodeBetweenLayers': '26',
                    'elk.padding': '[top=0,left=0,bottom=0,right=0]'
                },
                children: zone.rooms.map(room => ({id: room.id, width: ROOM_W, height: ROOM_H})),
                edges: zone.doors.map(door => ({id: door.id, sources: [door.fromRoomId], targets: [door.toRoomId]}))
            });
            const inner = laid.width ?? ROOM_W,
                width = Math.max(ZONE_MIN_W, inner + ZONE_PAD * 2),
                offset = (width - inner) / 2;
            result.set(zone.id, {
                width,
                height: (laid.height ?? 0) + ZONE_PAD,
                rooms: new Map((laid.children ?? []).map(node => [node.id, {x: (node.x ?? 0) + offset, y: node.y ?? 0}]))
            });
        })
    );
    return result;
}

/** 第二遍：区是定尺寸的块（抬头高度 + 内框），按区域门排成树；没有父区的每棵树并排。
 *  树比 columnHeight 高时按层折成多列，从左到右读：每列放满再换下一列，房间卡的字号不变。 */
export async function layoutZones(
    graph: MapGraph,
    interiors: ReadonlyMap<string, ZoneInterior>,
    heads: ReadonlyMap<string, number>,
    columnHeight = Infinity
): Promise<Map<string, ZoneBox>> {
    const size = (id: string) => {
        const inner = interiors.get(id);
        return {width: inner?.width ?? ZONE_MIN_W, height: (heads.get(id) ?? 48) + (inner?.height ?? 0)};
    };
    if (graph.zones.some(zone => zone.rooms.some(room => room.at))) return layoutZonesByPlace(graph, size, heads);
    const laid = await layout({
        id: 'root',
        layoutOptions: {...layered, 'elk.spacing.nodeNode': '48', 'elk.layered.spacing.nodeNodeBetweenLayers': '72', 'elk.spacing.componentComponent': '96'},
        children: graph.zones.map(zone => ({id: zone.id, ...size(zone.id)})),
        edges: graph.zoneDoors.map(door => ({id: door.id, sources: [door.fromZoneId], targets: [door.toZoneId]}))
    });
    const placed = (laid.children ?? []).map(node => ({id: node.id, x: node.x ?? 0, y: node.y ?? 0, ...size(node.id)}));
    // 层 = 离根区隔几道区域门（区域门连成树，和 elk 的分层一致）；一层的上下沿取层里块的最小顶边和最大底边。
    const parent = new Map(graph.zoneDoors.map(door => [door.toZoneId, door.fromZoneId]));
    const depth = (id: string): number => {
        let count = 0;
        for (let at = parent.get(id), seen = new Set([id]); at && !seen.has(at); seen.add(at), at = parent.get(at)) count++;
        return count;
    };
    const depths = new Map(placed.map(box => [box.id, depth(box.id)]));
    const layers = [...new Set(depths.values())]
        .sort((a, b) => a - b)
        .map(level => {
            const boxes = placed.filter(box => depths.get(box.id) === level);
            return {level, top: Math.min(...boxes.map(box => box.y)), bottom: Math.max(...boxes.map(box => box.y + box.height))};
        });
    const columnOf = new Map<number, number>();
    let column = 0,
        start = layers[0]?.top ?? 0;
    for (const layer of layers) {
        if (layer.bottom - start > columnHeight && layer.top > start) {
            column++;
            start = layer.top;
        }
        columnOf.set(layer.level, column);
    }
    const result = new Map<string, ZoneBox>();
    let left = 0;
    for (let index = 0; index <= column; index++) {
        const boxes = placed.filter(box => columnOf.get(depths.get(box.id)!) === index);
        if (!boxes.length) continue;
        const minX = Math.min(...boxes.map(box => box.x)),
            top = Math.min(...boxes.map(box => box.y));
        for (const box of boxes) result.set(box.id, {x: box.x - minX + left, y: box.y - top, width: box.width, height: box.height, column: index});
        left += Math.max(...boxes.map(box => box.x + box.width)) - minX + COLUMN_GAP;
    }
    return result;
}

/** 区与区之间留的空：有区域门相连的两区留出门标签的位置（标签横着写，横向要的多），其余只隔开一点。 */
const PLACE_GAP = 40,
    DOOR_GAP_X = 180,
    DOOR_GAP_Y = 56;
/** 已经记过「没有房间位置」的区，同一个区只记一次。 */
const unplacedReported = new Set<string>();

/** 区按房间在游戏里的方位摆（北在上、东在右）：每个区取区里落定房间的平面中心（格为单位），区卡片里房间那一块的中心对准它，
 *  横竖各用一个比例把中心放大到图上——方位只随比例伸缩，不会变。比例取让每对区不重叠的最小值：
 *  主要是左右关系的一对（东西距离大于南北距离）必须横向分开，主要是上下关系的必须竖向分开，正斜对的哪个方向分开都行。
 *  比例不小于区内房间用的格距，图上的区不会比区里的房间挤。还没有房间落位的区放在父区南边一格，同一父区下的往东排开。 */
async function layoutZonesByPlace(
    graph: MapGraph,
    size: (id: string) => {width: number; height: number},
    heads: ReadonlyMap<string, number>
): Promise<Map<string, ZoneBox>> {
    const centre = new Map<string, {x: number; z: number}>();
    for (const zone of graph.zones) {
        const points = placedRooms(zone.rooms).map(room => room.at);
        if (!points.length) continue;
        const xs = points.map(point => point[0]),
            zs = points.map(point => point[1]);
        centre.set(zone.id, {x: (Math.min(...xs) + Math.max(...xs)) / 2 / NATIVE_CELL, z: (Math.min(...zs) + Math.max(...zs)) / 2 / NATIVE_CELL});
    }
    const unplaced = graph.zones.filter(zone => !centre.has(zone.id));
    const fresh = unplaced.filter(zone => !unplacedReported.has(zone.id));
    if (fresh.length) {
        for (const zone of fresh) unplacedReported.add(zone.id);
        console.info(
            `map graph: zones ${fresh.map(zone => zone.title).join(', ')} have no placed room; drawn south of their parent zone instead of by position.`
        );
    }
    const parentOf = new Map(graph.zones.map(zone => [zone.id, zone.parentZoneId]));
    const centreOf = (id: string, seen: Set<string>): {x: number; z: number} => {
        const known = centre.get(id);
        if (known) return known;
        seen.add(id);
        const parent = parentOf.get(id) ?? null,
            base = parent && !seen.has(parent) ? centreOf(parent, seen) : {x: 0, z: 0},
            index = unplaced.filter(zone => zone.parentZoneId === parent).findIndex(zone => zone.id === id);
        const value = {x: base.x + index, z: base.z - 1};
        centre.set(id, value);
        return value;
    };
    const cards = graph.zones.map(zone => {
        const box = size(zone.id),
            head = heads.get(zone.id) ?? 48;
        return {id: zone.id, at: centreOf(zone.id, new Set()), ...box, head, inner: box.height - head};
    });
    const linked = new Set(graph.zoneDoors.flatMap(door => [door.fromZoneId + '\n' + door.toZoneId, door.toZoneId + '\n' + door.fromZoneId]));
    // 每对区：横向分开要的格距比例、竖向分开要的比例（下面那张的抬头在两张之间）。
    type Pair = {ax: number; az: number; needX: number; needY: number};
    const pairs: Pair[] = [];
    let coincident = false;
    for (let i = 0; i < cards.length; i++)
        for (let j = i + 1; j < cards.length; j++) {
            const a = cards[i]!,
                b = cards[j]!;
            const ax = Math.abs(b.at.x - a.at.x),
                az = Math.abs(b.at.z - a.at.z);
            if (ax < 1e-6 && az < 1e-6) {
                coincident = true;
                continue;
            }
            const door = linked.has(a.id + '\n' + b.id),
                [lower, upper] = b.at.z > a.at.z ? [a, b] : [b, a];
            pairs.push({
                ax,
                az,
                needX: (a.width + b.width) / 2 + (door ? DOOR_GAP_X : PLACE_GAP),
                needY: lower.head + lower.inner / 2 + upper.inner / 2 + (door ? DOOR_GAP_Y : PLACE_GAP)
            });
        }
    let sx = CELL_X,
        sy = CELL_Y;
    for (const pair of pairs) {
        if (pair.ax > pair.az + 1e-6) sx = Math.max(sx, pair.needX / pair.ax);
        else if (pair.az > pair.ax + 1e-6) sy = Math.max(sy, pair.needY / pair.az);
    }
    // 正斜对的一对：哪边放大得少就放大哪边；比例只增不减，已经分开的不会再叠上。
    for (const pair of pairs) {
        if (Math.abs(pair.ax - pair.az) > 1e-6 || pair.ax * sx >= pair.needX || pair.az * sy >= pair.needY) continue;
        if (pair.needX / pair.ax / sx <= pair.needY / pair.az / sy) sx = pair.needX / pair.ax;
        else sy = pair.needY / pair.az;
    }
    const blocks = cards.map(card => ({
        id: card.id,
        x: card.at.x * sx - card.width / 2,
        y: -card.at.z * sy - card.head - card.inner / 2,
        width: card.width,
        height: card.height
    }));
    // 中心重合的区（没有房间落位的区碰巧落在别的区上）比例分不开，才推开。
    const at = coincident
        ? await spread('root', blocks, PLACE_GAP)
        : (() => {
              const minX = Math.min(...blocks.map(block => block.x)),
                  minY = Math.min(...blocks.map(block => block.y));
              return new Map(blocks.map(block => [block.id, {x: block.x - minX, y: block.y - minY}]));
          })();
    return new Map(blocks.map(block => [block.id, {...at.get(block.id)!, width: block.width, height: block.height, column: 0}]));
}

type Side = 'top' | 'right' | 'bottom' | 'left';
interface Point {
    x: number;
    y: number;
}
export interface Rect extends Point {
    width: number;
    height: number;
}
/** 一条门线：折线的各个拐点（第一点在父框边上，最后一点在子框边上）、从哪一面出、进哪一面，与折线的中点（放区内门的门牌）。 */
export interface DoorRoute {
    points: Point[];
    source: Side;
    target: Side;
    mid: Point;
}
/** 一扇门：从父框到子框；`aim` 是框里门真正所在的那张房间卡（区卡片展开时），端点尽量对着它；`obstacles` 是线不该穿过的卡片（含两端自己）。 */
export interface DoorEnds {
    id: string;
    from: {key: string; rect: Rect; aim?: Rect | undefined};
    to: {key: string; rect: Rect; aim?: Rect | undefined};
    side: RoomSide | null;
    obstacles: readonly Rect[];
}
const sides: readonly Side[] = ['top', 'right', 'bottom', 'left'];
const facing: Record<RoomSide, Side> = {forward: 'top', right: 'right', backward: 'bottom', left: 'left'};
const opposite: Record<Side, Side> = {top: 'bottom', bottom: 'top', left: 'right', right: 'left'};
const normal: Record<Side, Point> = {top: {x: 0, y: -1}, bottom: {x: 0, y: 1}, left: {x: -1, y: 0}, right: {x: 1, y: 0}};
const across = (side: Side) => side === 'top' || side === 'bottom';
const centreOfRect = (rect: Rect): Point => ({x: rect.x + rect.width / 2, y: rect.y + rect.height / 2});
/** 框的某一面上沿边坐标为 `along` 的点（不给就取那一面的中点）。 */
const pointOn = (rect: Rect, side: Side, along?: number): Point => {
    const centre = centreOfRect(rect);
    if (across(side)) return {x: along ?? centre.x, y: side === 'top' ? rect.y : rect.y + rect.height};
    return {x: side === 'left' ? rect.x : rect.x + rect.width, y: along ?? centre.y};
};
/** 横平竖直的一段压没压进框里（贴着边走不算）。 */
const crosses = (a: Point, b: Point, rect: Rect) =>
    Math.min(a.x, b.x) < rect.x + rect.width - 1 &&
    Math.max(a.x, b.x) > rect.x + 1 &&
    Math.min(a.y, b.y) < rect.y + rect.height - 1 &&
    Math.max(a.y, b.y) > rect.y + 1;
/** 去掉重复点和一条直线上的中间点。 */
function simplify(points: Point[]): Point[] {
    const out: Point[] = [];
    for (const point of points) {
        const last = out[out.length - 1];
        if (last && Math.abs(last.x - point.x) < 0.5 && Math.abs(last.y - point.y) < 0.5) continue;
        const before = out[out.length - 2];
        if (
            before &&
            last &&
            ((Math.abs(before.x - last.x) < 0.5 && Math.abs(last.x - point.x) < 0.5) || (Math.abs(before.y - last.y) < 0.5 && Math.abs(last.y - point.y) < 0.5))
        )
            out[out.length - 1] = point;
        else out.push(point);
    }
    return out;
}
const STUB = 16,
    CLEAR = 18,
    DETOUR = 240,
    LANE = 12,
    /** 两条平行线离得比这近就算叠在一起。 */
    TOUCH = 9,
    END_INSET = 14,
    END_GAP = 18;
type Segment = [Point, Point];
/** 从 s（出 S 面）到 t（进 T 面）的几条候选折线：先各伸出一小段，再走 L 形或在某条竖道、横道上换向。
 *  竖道、横道取两端的中线和每张卡片外侧留出间隙的那条线。 */
function candidates(s: Point, source: Side, t: Point, target: Side, obstacles: readonly Rect[]): Point[][] {
    const p0 = {x: s.x + normal[source].x * STUB, y: s.y + normal[source].y * STUB},
        p3 = {x: t.x + normal[target].x * STUB, y: t.y + normal[target].y * STUB};
    // 中线两侧各多一条道：中线已经有线走时换到旁边。
    const midX = (p0.x + p3.x) / 2,
        midY = (p0.y + p3.y) / 2;
    const lanes = new Set([midX, midX - LANE, midX + LANE, ...obstacles.flatMap(rect => [rect.x - CLEAR, rect.x + rect.width + CLEAR])]),
        rows = new Set([midY, midY - LANE, midY + LANE, ...obstacles.flatMap(rect => [rect.y - CLEAR, rect.y + rect.height + CLEAR])]);
    const out = [
        [s, p0, {x: p0.x, y: p3.y}, p3, t],
        [s, p0, {x: p3.x, y: p0.y}, p3, t]
    ];
    for (const x of lanes) out.push([s, p0, {x, y: p0.y}, {x, y: p3.y}, p3, t]);
    for (const y of rows) out.push([s, p0, {x: p0.x, y}, {x: p3.x, y}, p3, t]);
    return out.map(simplify);
}
/** 一条折线的代价：长度，压过卡片、拐弯、和已经画好的线叠在一段上都加价。 */
function cost(points: Point[], obstacles: readonly Rect[], drawn: readonly Segment[]): number {
    let total = 0;
    for (let index = 1; index < points.length; index++) {
        const a = points[index - 1]!,
            b = points[index]!;
        total += Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
        for (const rect of obstacles) if (crosses(a, b, rect)) total += 1000;
        for (const [c, d] of drawn) {
            // 同一条竖线或横线上重叠的长度。
            if (Math.abs(a.x - b.x) < 0.5 && Math.abs(c.x - d.x) < 0.5 && Math.abs(a.x - c.x) < TOUCH)
                total += 3 * Math.max(0, Math.min(Math.max(a.y, b.y), Math.max(c.y, d.y)) - Math.max(Math.min(a.y, b.y), Math.min(c.y, d.y)));
            else if (Math.abs(a.y - b.y) < 0.5 && Math.abs(c.y - d.y) < 0.5 && Math.abs(a.y - c.y) < TOUCH)
                total += 3 * Math.max(0, Math.min(Math.max(a.x, b.x), Math.max(c.x, d.x)) - Math.max(Math.min(a.x, b.x), Math.min(c.x, d.x)));
        }
    }
    return total + 40 * Math.max(0, points.length - 2);
}
function best(s: Point, source: Side, t: Point, target: Side, obstacles: readonly Rect[], drawn: readonly Segment[]) {
    let chosen: {points: Point[]; cost: number} | null = null;
    for (const points of candidates(s, source, t, target, obstacles)) {
        const value = cost(points, obstacles, drawn);
        if (!chosen || value < chosen.cost) chosen = {points, cost: value};
    }
    return chosen!;
}
/** 门线：先为每扇门挑出入的两面——门在游戏里开的那一面优先（父框出这一面，子框从对面进），不压卡片、少拐弯、不和别的线叠；
 *  再把落在同一面上的几个端点按各自对着的房间排开，彼此隔开；最后按定下的端点重新走一遍线。 */
export function routeDoors(doors: readonly DoorEnds[]): Map<string, DoorRoute> {
    const drawn: Segment[] = [];
    const chosen = doors.map(door => {
        const want = door.side ? facing[door.side] : null;
        const a = door.from.rect,
            b = door.to.rect,
            ca = centreOfRect(a),
            cb = centreOfRect(b);
        // 只有两框附近的卡片可能挡路；背对另一框的那一面不用试（游戏里开门的那一面除外）。
        const near = door.obstacles.filter(
            rect =>
                rect.x < Math.max(a.x + a.width, b.x + b.width) + DETOUR &&
                rect.x + rect.width > Math.min(a.x, b.x) - DETOUR &&
                rect.y < Math.max(a.y + a.height, b.y + b.height) + DETOUR &&
                rect.y + rect.height > Math.min(a.y, b.y) - DETOUR
        );
        const facingTo = (side: Side, from: Point, to: Point) => normal[side].x * (to.x - from.x) + normal[side].y * (to.y - from.y) >= 0;
        const sources = sides.filter(side => side === want || facingTo(side, ca, cb)),
            targets = sides.filter(side => (want && side === opposite[want]) || facingTo(side, cb, ca));
        let pick: {source: Side; target: Side; cost: number} | null = null;
        for (const source of sources)
            for (const target of targets) {
                const route = best(pointOn(a, source), source, pointOn(b, target), target, near, drawn);
                const value = route.cost + (want && source !== want ? 300 : 0) + (want && target !== opposite[want] ? 150 : 0);
                if (!pick || value < pick.cost) pick = {source, target, cost: value};
            }
        const route = best(pointOn(a, pick!.source), pick!.source, pointOn(b, pick!.target), pick!.target, near, drawn);
        for (let index = 1; index < route.points.length; index++) drawn.push([route.points[index - 1]!, route.points[index]!]);
        return {door, near, source: pick!.source, target: pick!.target};
    });
    // 同一面上的端点：按对着的房间（或另一端）沿边排开。
    type End = {door: string; end: 's' | 't'; rect: Rect; side: Side; want: number};
    const groups = new Map<string, End[]>();
    const along = (side: Side, point: Point) => (across(side) ? point.x : point.y);
    for (const {door, source, target} of chosen) {
        const ends: [string, End][] = [
            [door.from.key, {door: door.id, end: 's', rect: door.from.rect, side: source, want: along(source, centreOfRect(door.from.aim ?? door.to.rect))}],
            [door.to.key, {door: door.id, end: 't', rect: door.to.rect, side: target, want: along(target, centreOfRect(door.to.aim ?? door.from.rect))}]
        ];
        for (const [key, end] of ends) groups.set(key + '\n' + end.side, [...(groups.get(key + '\n' + end.side) ?? []), end]);
    }
    const anchors = new Map<string, Point>();
    for (const ends of groups.values()) {
        const {rect, side} = ends[0]!;
        const start = (across(side) ? rect.x : rect.y) + END_INSET,
            end = (across(side) ? rect.x + rect.width : rect.y + rect.height) - END_INSET;
        ends.sort((a, b) => a.want - b.want);
        const at = ends.map(row => Math.min(end, Math.max(start, row.want)));
        for (let index = 1; index < at.length; index++) at[index] = Math.max(at[index]!, at[index - 1]! + END_GAP);
        const over = at[at.length - 1]! - end;
        if (over > 0) for (let index = 0; index < at.length; index++) at[index] = at[index]! - over;
        // 一面放不下这么多端点时平均分开。
        if (at[0]! < start) for (let index = 0; index < at.length; index++) at[index] = start + ((end - start) * (index + 1)) / (at.length + 1);
        ends.forEach((row, index) => anchors.set(row.door + '\n' + row.end, pointOn(rect, side, at[index])));
    }
    drawn.length = 0;
    const result = new Map<string, DoorRoute>();
    for (const {door, near, source, target} of chosen) {
        const {points} = best(anchors.get(door.id + '\ns')!, source, anchors.get(door.id + '\nt')!, target, near, drawn);
        for (let index = 1; index < points.length; index++) drawn.push([points[index - 1]!, points[index]!]);
        result.set(door.id, {points, source, target, mid: midpoint(points)});
    }
    return result;
}
/** 折线最长那一段的中点：门牌放在两张卡片之间那段空里，不落在贴着卡片的拐角上。 */
function midpoint(points: readonly Point[]): Point {
    let mid = points[0]!,
        longest = -1;
    for (let index = 1; index < points.length; index++) {
        const a = points[index - 1]!,
            b = points[index]!,
            length = Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
        if (length > longest) {
            longest = length;
            mid = {x: (a.x + b.x) / 2, y: (a.y + b.y) / 2};
        }
    }
    return mid;
}
/** 折线画成 SVG 路径，拐角倒成小圆角。 */
export function roundedPath(points: readonly Point[], radius: number): string {
    let path = `M${points[0]!.x},${points[0]!.y}`;
    for (let index = 1; index < points.length - 1; index++) {
        const a = points[index - 1]!,
            corner = points[index]!,
            b = points[index + 1]!;
        const r = Math.min(radius, (Math.abs(corner.x - a.x) + Math.abs(corner.y - a.y)) / 2, (Math.abs(b.x - corner.x) + Math.abs(b.y - corner.y)) / 2);
        const into = {x: corner.x - Math.sign(corner.x - a.x) * r, y: corner.y - Math.sign(corner.y - a.y) * r},
            out = {x: corner.x + Math.sign(b.x - corner.x) * r, y: corner.y + Math.sign(b.y - corner.y) * r};
        path += ` L${into.x},${into.y} Q${corner.x},${corner.y} ${out.x},${out.y}`;
    }
    const last = points[points.length - 1]!;
    return path + ` L${last.x},${last.y}`;
}
