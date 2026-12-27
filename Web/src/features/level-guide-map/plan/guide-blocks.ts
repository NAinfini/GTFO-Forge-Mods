import type {PlanPoint, PlanSide} from './plan-types.ts';
import type {LayoutZone} from '../../../forge/level-guide/guide-layout.ts';
import type {ReadyGuideTerrain} from '../../../forge/level-guide/guide-terrain.ts';
import {terrainDoorOf} from '../map-terrain-place.ts';

// 攻略方块图的方块布局：每个区一个矩形，位置、方位、相对大小取真实占地外接框；
// 有门相连的两区沿门的真实方向隔一段通道，互不重叠，尽量靠近真实中心（迭代松弛，几十个区在毫秒级）。
// 坐标是米，x 向东，z 向北。各维度分开排，再横向排成一行（维度 0 在最左）。

export interface GuideBox {
    id: string;
    zone: LayoutZone;
    dimension: number;
    cx: number;
    cz: number;
    w: number;
    h: number;
    /** 真实占地外接框 [x0, z0, x1, z1]：真实点按比例映射进方块。 */
    map: readonly [number, number, number, number];
}
export interface GuideDoorBlock {
    id: string;
    from: string;
    to: string;
    side: PlanSide;
    width: 4 | 8;
    /** 两块之间的门口（from 一侧、to 一侧）在方块里 2 m 的点，与两块边线之间的中点（门画在这里）。 */
    mouthFrom: PlanPoint;
    mouthTo: PlanPoint;
    mid: PlanPoint;
}
export interface GuideDimensionFrame {
    dimension: number;
    rect: readonly [number, number, number, number];
}
export interface GuideBlocks {
    boxes: ReadonlyMap<string, GuideBox>;
    doors: ReadonlyMap<string, GuideDoorBlock>;
    dimensions: readonly GuideDimensionFrame[];
    /** 真实世界坐标（Unity x, z）按比例放进某个区的方块（不贴边）。 */
    into: (zone: string, world: readonly [number, number]) => PlanPoint;
    /** 方块里的相对位置 (u, v)。 */
    at: (zone: string, u: number, v: number) => PlanPoint;
}

const GAP = 4,
    DIMENSION_GAP = 48,
    ITERATIONS = 600;
const round = (value: number) => Math.round(value * 100) / 100;
const SIDES: Record<string, PlanSide> = {x1: 'E', 'x-1': 'W', z1: 'N', 'z-1': 'S'};

type Box = {id: string; zone: LayoutZone; cx: number; cz: number; w: number; h: number; ox: number; oz: number; map: [number, number, number, number]};
type Door = {id: string; from: string; to: string; axis: 'x' | 'z'; sign: number; at: [number, number]; width: 4 | 8};

function footprintBox(zone: ReadyGuideTerrain['zones'][number] | undefined): {x0: number; z0: number; x1: number; z1: number; fill: number} | null {
    const rings = zone?.footprint?.rings;
    if (!rings?.length) return null;
    let x0 = Infinity,
        z0 = Infinity,
        x1 = -Infinity,
        z1 = -Infinity,
        area = 0;
    for (const ring of rings) {
        const n = ring.length / 2;
        for (let i = 0; i < n; i++) {
            const ax = ring[i * 2]!,
                az = ring[i * 2 + 1]!,
                bx = ring[((i + 1) % n) * 2]!,
                bz = ring[((i + 1) % n) * 2 + 1]!;
            x0 = Math.min(x0, ax);
            z0 = Math.min(z0, az);
            x1 = Math.max(x1, ax);
            z1 = Math.max(z1, az);
            area += ax * bz - bx * az;
        }
    }
    if (!Number.isFinite(x0) || x1 - x0 < 1 || z1 - z0 < 1) return null;
    return {x0, z0, x1, z1, fill: Math.min(1, Math.abs(area / 2) / ((x1 - x0) * (z1 - z0)))};
}

/** 一个维度：初始方块 → 门约束、不重叠、靠近真实中心，迭代松弛。 */
function solve(boxes: Box[], doors: Door[]) {
    const byId = new Map(boxes.map(box => [box.id, box]));
    for (let iteration = 0; iteration < ITERATIONS; iteration++) {
        for (const d of doors) {
            const a = byId.get(d.from)!,
                b = byId.get(d.to)!;
            if (d.axis === 'x') {
                const want = a.cx + d.sign * (a.w / 2 + GAP + b.w / 2),
                    err = (b.cx - want) / 2;
                a.cx += err;
                b.cx -= err;
                const lo = Math.max(a.cz - a.h / 2, b.cz - b.h / 2),
                    hi = Math.min(a.cz + a.h / 2, b.cz + b.h / 2);
                if (hi - lo < 10) {
                    const pull = (b.cz - a.cz) * 0.05;
                    a.cz += pull;
                    b.cz -= pull;
                }
            } else {
                const want = a.cz + d.sign * (a.h / 2 + GAP + b.h / 2),
                    err = (b.cz - want) / 2;
                a.cz += err;
                b.cz -= err;
                const lo = Math.max(a.cx - a.w / 2, b.cx - b.w / 2),
                    hi = Math.min(a.cx + a.w / 2, b.cx + b.w / 2);
                if (hi - lo < 10) {
                    const pull = (b.cx - a.cx) * 0.05;
                    a.cx += pull;
                    b.cx -= pull;
                }
            }
        }
        separate(boxes);
        for (const box of boxes) {
            box.cx += (box.ox - box.cx) * 0.01;
            box.cz += (box.oz - box.cz) * 0.01;
        }
    }
    // 门约束成环或互相矛盾时，松弛结束后方块仍会互相压住；最后只推开、不再拉回，门通道被拉长也不能让两个区叠在一起。
    for (let pass = 0; pass < ITERATIONS && separate(boxes); pass++);
}
/** 把相交的两块沿相交较浅的轴各推开一半（留出 GAP/2）；返回这一轮是否推过。 */
function separate(boxes: Box[]) {
    let moved = false;
    for (let i = 0; i < boxes.length; i++)
        for (let j = i + 1; j < boxes.length; j++) {
            const a = boxes[i]!,
                b = boxes[j]!,
                px = (a.w + b.w) / 2 + GAP / 2 - Math.abs(a.cx - b.cx),
                pz = (a.h + b.h) / 2 + GAP / 2 - Math.abs(a.cz - b.cz);
            if (px <= 1e-6 || pz <= 1e-6) continue;
            moved = true;
            if (px < pz) {
                const s = Math.sign(b.cx - a.cx) || 1;
                a.cx -= (s * px) / 2;
                b.cx += (s * px) / 2;
            } else {
                const s = Math.sign(b.cz - a.cz) || 1;
                a.cz -= (s * pz) / 2;
                b.cz += (s * pz) / 2;
            }
        }
    return moved;
}

/** zones：要上图的布局区域（已有实机地形位置的）。 */
export function layoutGuideBlocks(terrain: ReadyGuideTerrain, zones: readonly LayoutZone[]): GuideBlocks {
    const native = new Map(terrain.zones.map(zone => [zone.id, zone]));
    const perDimension = new Map<number, {boxes: Box[]; doors: Door[]}>();
    const all = new Map<string, Box>();
    for (const zone of zones) {
        const exported = native.get(zone.address);
        let box = footprintBox(exported);
        if (!box) {
            // 没有占地：围着游戏给出的区域中心和区里有真实位置的物件画一块 16 m 见方的示意块。
            const points = [
                exported?.center,
                ...terrain.objects.filter(row => row.zoneId === zone.address).map(row => row.position),
                ...terrain.points.filter(row => row.zoneId === zone.address).map(row => row.position)
            ].filter((value): value is NonNullable<typeof value> => !!value);
            if (!points.length) continue;
            const xs = points.map(p => p[0]!),
                zs = points.map(p => p[2]!);
            box = {x0: Math.min(...xs) - 8, z0: Math.min(...zs) - 8, x1: Math.max(...xs) + 8, z1: Math.max(...zs) + 8, fill: 1};
        }
        // 方块 = 外接框四边各收 2 m（相邻区之间留 4 m 画门的通道）；很稀疏的区再按面积收一点。
        const shrink = box.fill < 0.5 ? Math.max(0.8, Math.sqrt(box.fill * 2)) : 1;
        const entry: Box = {
            id: zone.address,
            zone,
            cx: (box.x0 + box.x1) / 2,
            cz: (box.z0 + box.z1) / 2,
            w: Math.max(10, (box.x1 - box.x0) * shrink - 4),
            h: Math.max(10, (box.z1 - box.z0) * shrink - 4),
            ox: (box.x0 + box.x1) / 2,
            oz: (box.z0 + box.z1) / 2,
            map: [box.x0, box.z0, box.x1, box.z1]
        };
        all.set(zone.address, entry);
        const group = perDimension.get(zone.dimension) ?? {boxes: [], doors: []};
        group.boxes.push(entry);
        perDimension.set(zone.dimension, group);
    }
    for (const zone of zones) {
        if (!zone.door || !zone.parent) continue;
        const a = all.get(zone.parent),
            b = all.get(zone.address);
        if (!a || !b || a.zone.dimension !== b.zone.dimension) continue;
        const door = terrainDoorOf(terrain, zone);
        // 门的方向取实机门的朝向与位置；找不到实机门时取两区中心连线（方块图本身就是示意）。
        const position: [number, number] = door ? [door.position[0]!, door.position[2]!] : [(a.ox + b.ox) / 2, (a.oz + b.oz) / 2];
        const facing = door?.facing,
            axis: 'x' | 'z' = facing ? (Math.abs(facing[0]!) >= Math.abs(facing[2]!) ? 'x' : 'z') : Math.abs(b.ox - a.ox) >= Math.abs(b.oz - a.oz) ? 'x' : 'z';
        // 子区在门的哪一侧，三个估计取多数：门离父区中心的方向、子区中心离门的方向、实机门的朝向（门朝父区）。
        // 只看父区中心不可靠：占地外接框会被伸出地形块的网格拉偏（例如 R4D2 电梯区 ZONE 91），门落到中心另一侧，子区就被排到反方向。
        const at = axis === 'x' ? position[0] : position[1],
            sign =
                Math.sign(
                    Math.sign(at - (axis === 'x' ? a.ox : a.oz)) + Math.sign((axis === 'x' ? b.ox : b.oz) - at) - Math.sign(facing?.[axis === 'x' ? 0 : 2] ?? 0)
                ) ||
                Math.sign(axis === 'x' ? b.ox - a.ox : b.oz - a.oz) ||
                1;
        perDimension
            .get(zone.dimension)!
            .doors.push({id: zone.door.address, from: a.id, to: b.id, axis, sign, at: position, width: String(door?.prefab ?? '').includes('8x4') ? 8 : 4});
    }
    const dimensions: GuideDimensionFrame[] = [];
    const doors = new Map<string, GuideDoorBlock>();
    let offset = 0;
    const boxes = new Map<string, GuideBox>();
    const intoBox = (box: Box, world: readonly [number, number]): PlanPoint => {
        const [x0, z0, x1, z1] = box.map;
        const u = Math.min(0.88, Math.max(0.12, (world[0] - x0) / (x1 - x0))),
            v = Math.min(0.88, Math.max(0.12, (world[1] - z0) / (z1 - z0)));
        return [round(box.cx - box.w / 2 + u * box.w), round(box.cz - box.h / 2 + v * box.h)];
    };
    for (const [dimension, group] of [...perDimension].sort((a, b) => a[0] - b[0])) {
        solve(group.boxes, group.doors);
        let x0 = Infinity,
            z0 = Infinity,
            x1 = -Infinity,
            z1 = -Infinity;
        for (const box of group.boxes) {
            x0 = Math.min(x0, box.cx - box.w / 2);
            x1 = Math.max(x1, box.cx + box.w / 2);
            z0 = Math.min(z0, box.cz - box.h / 2);
            z1 = Math.max(z1, box.cz + box.h / 2);
        }
        // 各维度横向排开：维度之间留一段空白。
        const shift = offset - x0;
        for (const box of group.boxes) {
            box.cx = round(box.cx + shift);
            box.cz = round(box.cz);
            box.w = round(box.w);
            box.h = round(box.h);
            boxes.set(box.id, {id: box.id, zone: box.zone, dimension, cx: box.cx, cz: box.cz, w: box.w, h: box.h, map: box.map});
        }
        dimensions.push({dimension, rect: [round(offset), round(z0), round(x1 - x0), round(z1 - z0)]});
        offset += x1 - x0 + DIMENSION_GAP;
        for (const d of group.doors) {
            const a = all.get(d.from)!,
                b = all.get(d.to)!,
                width = d.width === 8 ? 5 : 3;
            if (d.axis === 'x') {
                const lo = Math.max(a.cz - a.h / 2, b.cz - b.h / 2) + width / 2 + 1,
                    hi = Math.min(a.cz + a.h / 2, b.cz + b.h / 2) - width / 2 - 1;
                const want = intoBox(a, d.at)[1],
                    z = lo <= hi ? Math.min(hi, Math.max(lo, want)) : (Math.max(a.cz - a.h / 2, b.cz - b.h / 2) + Math.min(a.cz + a.h / 2, b.cz + b.h / 2)) / 2;
                const xa = a.cx + (d.sign * a.w) / 2,
                    xb = b.cx - (d.sign * b.w) / 2;
                doors.set(d.id, {
                    id: d.id,
                    from: d.from,
                    to: d.to,
                    side: SIDES['x' + d.sign]!,
                    width: d.width,
                    mouthFrom: [round(xa - d.sign * 2), round(z)],
                    mouthTo: [round(xb + d.sign * 2), round(z)],
                    mid: [round((xa + xb) / 2), round(z)]
                });
            } else {
                const lo = Math.max(a.cx - a.w / 2, b.cx - b.w / 2) + width / 2 + 1,
                    hi = Math.min(a.cx + a.w / 2, b.cx + b.w / 2) - width / 2 - 1;
                const want = intoBox(a, d.at)[0],
                    x = lo <= hi ? Math.min(hi, Math.max(lo, want)) : (Math.max(a.cx - a.w / 2, b.cx - b.w / 2) + Math.min(a.cx + a.w / 2, b.cx + b.w / 2)) / 2;
                const za = a.cz + (d.sign * a.h) / 2,
                    zb = b.cz - (d.sign * b.h) / 2;
                doors.set(d.id, {
                    id: d.id,
                    from: d.from,
                    to: d.to,
                    side: SIDES['z' + d.sign]!,
                    width: d.width,
                    mouthFrom: [round(x), round(za - d.sign * 2)],
                    mouthTo: [round(x), round(zb + d.sign * 2)],
                    mid: [round(x), round((za + zb) / 2)]
                });
            }
        }
    }
    return {
        boxes,
        doors,
        dimensions,
        into: (zone, world) => {
            const box = all.get(zone);
            return box ? intoBox(box, world) : [0, 0];
        },
        at: (zone, u, v) => {
            const box = all.get(zone);
            return box ? [round(box.cx - box.w / 2 + u * box.w), round(box.cz - box.h / 2 + v * box.h)] : [0, 0];
        }
    };
}
