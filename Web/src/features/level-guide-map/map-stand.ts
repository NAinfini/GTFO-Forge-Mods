import type {Act, Track} from './map-journey.ts';
import type {GuideScene} from './map-scene.ts';
import {GUIDE_PASSAGE_WIDTH} from './map-model.ts';
import type {Bounds, Point} from './map-types.ts';

type Region = {box: Bounds; dimension: number; axis?: {origin: Point; x: number; y: number}};
const EPS = 1e-5;
/** 队员肩宽之外的净距（画布单位；每米 8 单位）。编排留出转弯余量。 */
export const PARTY_MIN_GAP = 8;
const PARTY_SLOT_GAP = 12;

/** 两条线性轨迹之间的最小间距，包含两帧之间的相遇。 */
export function partySweepGap(a: Point, b: Point, nextA: Point, nextB: Point): number {
    const x = a.x - b.x,
        y = a.y - b.y,
        dx = nextA.x - nextB.x - x,
        dy = nextA.y - nextB.y - y,
        span = dx * dx + dy * dy;
    const k = span > 0 ? Math.max(0, Math.min(1, -(x * dx + y * dy) / span)) : 0;
    return Math.min(Math.hypot(x, y), Math.hypot(x + dx, y + dy), Math.hypot(x + dx * k, y + dy * k));
}

export type PartySection = {players: number[]; from: number; to: number; starts: Point[]; ends: Point[]};
export type PartyTrackPlan = {
    tracks: Map<number, Track>;
    cohorts: {players: number[]; distances: number[]; lengths: number[]; routes: Map<number, Track>}[];
};

/** 队伍站位找不到足够的合法点；调用方按类型识别，不看文字。 */
export class PartyStandError extends Error {}

/** 地面吸附把多个位置夹到同一点时，共同寻找最近的有间距站位。 */
export function separateParty(
    points: readonly Point[],
    nearest: (point: Point) => Point,
    legal: (point: Point) => boolean,
    fixed: readonly Point[] = []
): Point[] {
    const gap = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
    const fitted = points.map(nearest);
    if (fitted.every((point, index) => [...fixed, ...fitted.slice(index + 1)].every(other => gap(point, other) >= PARTY_SLOT_GAP - EPS))) return fitted;
    const result: Point[] = fixed.slice();
    for (const original of fitted) {
        let selected: Point | undefined;
        for (let radius = 0; radius <= 96 && !selected; radius += PARTY_SLOT_GAP) {
            for (let side = 0; side < (radius ? 32 : 1); side++) {
                const angle = (side * Math.PI) / 16,
                    point = nearest({x: original.x + Math.cos(angle) * radius, y: original.y + Math.sin(angle) * radius});
                if (legal(point) && result.every(other => gap(point, other) >= PARTY_SLOT_GAP - EPS)) {
                    selected = point;
                    break;
                }
            }
        }
        if (!selected) throw new PartyStandError('队伍边界没有足够的合法站位');
        result.push(selected);
    }
    return result.slice(fixed.length);
}
const inStandBox = (point: Point, box: Bounds) =>
    point.x >= box.x - EPS && point.y >= box.y - EPS && point.x <= box.x + box.width + EPS && point.y <= box.y + box.height + EPS;
const dimensionOf = (zone: string) => Number(zone.split('/')[1]);
const slot = (player: number) => ({x: ((player - 1) % 2 ? 1 : -1) * 12.5, y: (player < 3 ? -1 : 1) * 12.5});
export function fitStand(box: Bounds, point: Point, margin = 0): Point {
    const mx = Math.min(margin, box.width / 2),
        my = Math.min(margin, box.height / 2);
    return {x: Math.max(box.x + mx, Math.min(box.x + box.width - mx, point.x)), y: Math.max(box.y + my, Math.min(box.y + box.height - my, point.y))};
}
export const standRadius = (box: Bounds, point: Point, radius: number) =>
    Math.max(0, Math.min(radius, point.x - box.x, box.x + box.width - point.x, point.y - box.y, box.y + box.height - point.y));

/** 空间比四人方阵窄时沿长边排队并压缩间距；其余情况平移站位，不移动动作锚点。 */
export function standFormation(box: Bounds, center: Point, offsets: readonly Point[]): Point[] {
    // 没有来怪方向时，守点推演会给出同一个偏移；仍保留每名队员各自的站位。
    if (offsets.length > 1 && offsets.every(point => close(point, offsets[0]!))) {
        center = {x: center.x + offsets[0]!.x, y: center.y + offsets[0]!.y};
        offsets = offsets.map((_, index) =>
            offsets.length === 2 ? {x: (index - 0.5) * 25, y: 0} : {x: (index % 2 ? 1 : -1) * 12.5, y: (index < 2 ? -1 : 1) * 12.5}
        );
    }
    const xs = offsets.map(point => point.x),
        ys = offsets.map(point => point.y),
        minX = Math.min(...xs),
        maxX = Math.max(...xs),
        minY = Math.min(...ys),
        maxY = Math.max(...ys);
    if (box.width < maxX - minX + 24 || box.height < maxY - minY + 24) {
        const horizontal = box.width >= box.height,
            length = horizontal ? box.width : box.height,
            gap = Math.min(25, Math.max(0, length - 24) / Math.max(1, offsets.length - 1));
        const middle = fitStand(box, center, 12 + (gap * (offsets.length - 1)) / 2);
        return offsets.map((_, index) =>
            fitStand(
                box,
                {
                    x: middle.x + (horizontal ? (index - (offsets.length - 1) / 2) * gap : 0),
                    y: middle.y + (horizontal ? 0 : (index - (offsets.length - 1) / 2) * gap)
                },
                12
            )
        );
    }
    const x = Math.max(box.x + 12 - minX, Math.min(box.x + box.width - 12 - maxX, center.x)),
        y = Math.max(box.y + 12 - minY, Math.min(box.y + box.height - 12 - maxY, center.y));
    return offsets.map(offset => ({x: x + offset.x, y: y + offset.y}));
}

const local = (region: Region, point: Point): Point =>
    region.axis
        ? {
              x: (point.x - region.axis.origin.x) * region.axis.x + (point.y - region.axis.origin.y) * region.axis.y,
              y: -(point.x - region.axis.origin.x) * region.axis.y + (point.y - region.axis.origin.y) * region.axis.x
          }
        : point;
const world = (region: Region, point: Point): Point =>
    region.axis
        ? {
              x: region.axis.origin.x + point.x * region.axis.x - point.y * region.axis.y,
              y: region.axis.origin.y + point.x * region.axis.y + point.y * region.axis.x
          }
        : point;
const contains = (region: Region, point: Point) => inStandBox(local(region, point), region.box);
const corners = (region: Region) =>
    [
        {x: region.box.x, y: region.box.y},
        {x: region.box.x + region.box.width, y: region.box.y},
        {x: region.box.x + region.box.width, y: region.box.y + region.box.height},
        {x: region.box.x, y: region.box.y + region.box.height}
    ].map(point => world(region, point));
const close = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y) < EPS;
/** 两个凸矩形（包括斜向通道）的交集中心。 */
function portal(a: Region, b: Region): Point | null {
    const one = corners(a),
        two = corners(b),
        points = [...one.filter(point => contains(b, point)), ...two.filter(point => contains(a, point))];
    for (let i = 0; i < 4; i++)
        for (let j = 0; j < 4; j++) {
            const p = one[i]!,
                q = two[j]!,
                r = {x: one[(i + 1) % 4]!.x - p.x, y: one[(i + 1) % 4]!.y - p.y},
                s = {x: two[(j + 1) % 4]!.x - q.x, y: two[(j + 1) % 4]!.y - q.y};
            const cross = r.x * s.y - r.y * s.x;
            if (Math.abs(cross) < EPS) continue;
            const t = ((q.x - p.x) * s.y - (q.y - p.y) * s.x) / cross,
                u = ((q.x - p.x) * r.y - (q.y - p.y) * r.x) / cross;
            if (t >= -EPS && t <= 1 + EPS && u >= -EPS && u <= 1 + EPS) points.push({x: p.x + t * r.x, y: p.y + t * r.y});
        }
    return points.length ? {x: points.reduce((sum, p) => sum + p.x, 0) / points.length, y: points.reduce((sum, p) => sum + p.y, 0) / points.length} : null;
}

/** 房间边界来自整图已有空间；必经门仍取推演路线。动画站位与寻路不另造房间或修改对象位置。 */
export function standSpace(motion: GuideScene) {
    const regions: Region[] = [],
        seen = new Set<string>();
    const add = (box: Bounds, dimension: number, axis?: Region['axis']) => {
        const key = [dimension, box.x, box.y, box.width, box.height, ...(axis ? [axis.origin.x, axis.origin.y, axis.x, axis.y] : [])]
            .map(value => value.toFixed(5))
            .join('|');
        if (box.width > EPS && box.height > EPS && !seen.has(key)) {
            seen.add(key);
            regions.push({box, dimension, axis});
        }
    };
    for (const zone of motion.space.zones) add(zone.bounds, dimensionOf(zone.id));
    const half = GUIDE_PASSAGE_WIDTH / 2;
    const passage = (a: Point, b: Point, dimension: number) => {
        if (Math.abs(a.x - b.x) > EPS && Math.abs(a.y - b.y) > EPS) {
            const length = Math.hypot(b.x - a.x, b.y - a.y);
            add({x: -half, y: -half, width: length + 2 * half, height: 2 * half}, dimension, {origin: a, x: (b.x - a.x) / length, y: (b.y - a.y) / length});
        } else
            add(
                {x: Math.min(a.x, b.x) - half, y: Math.min(a.y, b.y) - half, width: Math.abs(a.x - b.x) + 2 * half, height: Math.abs(a.y - b.y) + 2 * half},
                dimension
            );
    };
    // 只认画面已有的房间和门通道。队员偏移后的轨迹不能反过来扩出一条额外通道。
    for (const door of motion.space.doors) {
        const path = door.path;
        if (!path || path.length < 2) continue;
        for (let index = 1; index < path.length; index++)
            if (!close(path[index - 1]!, path[index]!)) passage(path[index - 1]!, path[index]!, dimensionOf(door.zone));
    }
    const forDimension = (dimension: number) => regions.filter(region => region.dimension === dimension);
    const boxAt = (act: Act, point = act.center): Bounds => {
        if (inStandBox(point, act.area)) return act.area;
        const region = forDimension(dimensionOf(act.zone)).find(region => contains(region, point));
        if (!region) return act.area;
        if (!region.axis) return region.box;
        const radius = standRadius(region.box, local(region, point), Infinity) / Math.SQRT2;
        return {x: point.x - radius, y: point.y - radius, width: radius * 2, height: radius * 2};
    };
    const actionPoint = (act: Act, point: Point, margin = 0, origin?: Point) => {
        const boxes = [act.area, boxAt(act)];
        const candidates = boxes.map(box => fitStand(box, point, margin)).filter(point => !origin || reachable(origin, point, dimensionOf(act.zone)));
        if (!candidates.length) return fitStand(boxAt(act, origin!), point, margin);
        return candidates.reduce(
            (best, next) => (Math.hypot(next.x - point.x, next.y - point.y) < Math.hypot(best.x - point.x, best.y - point.y) ? next : best),
            candidates[0]!
        );
    };
    /** 一条直线的区间并集检查，不靠离散采样猜拐角是否合法。 */
    const covered = (a: Point, b: Point, areas: readonly Region[]) => {
        const spans: [number, number][] = [];
        for (const region of areas) {
            const box = region.box,
                from = local(region, a),
                to = local(region, b);
            let low = 0,
                high = 1;
            for (const [axis, min, max] of [
                ['x', box.x, box.x + box.width],
                ['y', box.y, box.y + box.height]
            ] as const) {
                const delta = to[axis] - from[axis];
                if (Math.abs(delta) < EPS) {
                    if (from[axis] < min - EPS || from[axis] > max + EPS) {
                        high = -1;
                        break;
                    }
                    continue;
                }
                const one = (min - from[axis]) / delta,
                    two = (max - from[axis]) / delta;
                low = Math.max(low, Math.min(one, two));
                high = Math.min(high, Math.max(one, two));
            }
            if (low <= high + EPS) spans.push([low, high]);
        }
        let end = 0;
        for (const [from, to] of spans.sort((a, b) => a[0] - b[0])) {
            if (from > end + EPS) return false;
            end = Math.max(end, to);
        }
        return end >= 1 - EPS;
    };
    const links = new Map<number, {to: number; point: Point}[][]>();
    /** 相交矩形的交点是通道口；相邻两段同属一个凸矩形，插值不会穿空白。 */
    const route = (a: Point, b: Point, dimension: number): Point[] => {
        const areas = forDimension(dimension);
        if (covered(a, b, areas)) return [a, b];
        let edges = links.get(dimension);
        if (!edges) {
            edges = areas.map(() => []);
            for (let i = 0; i < areas.length; i++)
                for (let j = i + 1; j < areas.length; j++) {
                    const point = portal(areas[i]!, areas[j]!);
                    if (!point) continue;
                    edges[i]!.push({to: j, point});
                    edges[j]!.push({to: i, point});
                }
            links.set(dimension, edges);
        }
        const queue = areas.flatMap((region, index) => (contains(region, a) ? [index] : [])),
            visited = new Set(queue),
            parents = new Map<number, {from: number; point: Point}>();
        for (let cursor = 0; cursor < queue.length; cursor++) {
            const current = queue[cursor]!;
            if (contains(areas[current]!, b)) {
                const points: Point[] = [b];
                let at = current;
                while (parents.has(at)) {
                    const edge = parents.get(at)!;
                    points.push(edge.point);
                    at = edge.from;
                }
                return [a, ...points.reverse()];
            }
            for (const edge of edges[current]!) {
                if (visited.has(edge.to)) continue;
                visited.add(edge.to);
                parents.set(edge.to, {from: current, point: edge.point});
                queue.push(edge.to);
            }
        }
        return [a, b]; // 上游可选分支的跨维度返程没有合法通道；保留失败输入，由位置闸门报告，不伪造传送。
    };
    const reachable = (a: Point, b: Point, dimension: number) => {
        const areas = forDimension(dimension),
            path = route(a, b, dimension);
        return path.slice(1).every((point, index) => covered(path[index]!, point, areas));
    };
    // 未导出门路时不让扫描站位把已经落在另一侧的队员拉回旧房间；动作只使用当前连通面。
    const actionBox = (act: Act, origin: Point) => {
        const box = boxAt(act);
        return reachable(origin, fitStand(box, act.center), dimensionOf(act.zone)) ? box : boxAt(act, origin);
    };
    const tracks = new Map<number, Track>();
    // 行走站位按整张图的区域空旷矩形拟合（与这一步做了哪些事无关），相邻两步在边界上拟合出同一个点。
    const floors = motion.space.zones;
    for (const track of motion.tracks) {
        const offset = slot(track.player);
        const points = track.points.map(point => {
            const center = {x: point.x - offset.x, y: point.y - offset.y},
                zone = floors.find(zone => inStandBox(center, zone.bounds));
            return zone ? fitStand(zone.bounds, point) : point;
        });
        // 原生门坐标与格栅路点可能只差几百分之一单位；拟合后合并短段，避免同一点的往返抖动。
        for (let index = 1; index + 1 < points.length; index++)
            if (Math.hypot(points[index]!.x - points[index - 1]!.x, points[index]!.y - points[index - 1]!.y) < 0.5) points[index] = points[index - 1]!;
        const routed: Point[] = [points[0]!],
            lengths = [track.lengths[0]!];
        for (let index = 1; index < points.length; index++) {
            const a = points[index - 1]!,
                b = points[index]!,
                from = track.lengths[index - 1]!,
                to = track.lengths[index]!;
            const warp = motion.acts.some(
                act =>
                    (act.kind === 'warp' || act.kind === 'gap') &&
                    act.players.includes(track.player) &&
                    Math.abs(act.at - from) < EPS &&
                    Math.abs(act.jump - (to - from)) < EPS
            );
            const dimension = regions.find(region => contains(region, a))?.dimension,
                path = warp || dimension === undefined ? [a, b] : route(a, b, dimension);
            const arcs = [0];
            for (let at = 1; at < path.length; at++) arcs.push(arcs.at(-1)! + Math.hypot(path[at]!.x - path[at - 1]!.x, path[at]!.y - path[at - 1]!.y));
            for (let at = 1; at < path.length; at++) {
                routed.push(path[at]!);
                lengths.push(from + (to - from) * (arcs.at(-1)! > EPS ? arcs[at]! / arcs.at(-1)! : 1));
            }
        }
        tracks.set(track.player, {...track, points: routed, lengths});
    }
    const nearest = (point: Point): Point => {
        if (regions.some(region => contains(region, point))) return point;
        let best = point,
            distance = Infinity;
        for (const region of regions) {
            const candidate = world(region, fitStand(region.box, local(region, point))),
                d = Math.hypot(candidate.x - point.x, candidate.y - point.y);
            if (d < distance) {
                best = candidate;
                distance = d;
            }
        }
        return best;
    };
    return {tracks, boxAt, actionBox, actionPoint, route, nearest};
}
