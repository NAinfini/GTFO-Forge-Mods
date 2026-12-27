import {t} from '../../../shared/i18n/i18n.ts';
import {pairNumber} from './plan-canvas.ts';
import type {PlanBadge, PlanBlock, PlanFamily, PlanIcon, PlanLayer, PlanLine, PlanLink, PlanPoint, PlanScene} from './plan-types.ts';
import type {
    PlanEnemyKind,
    PlanEvent,
    PlanPlayerKey,
    PlanPose,
    PlanRoute,
    PlanScript,
    PlanScriptCarry,
    PlanScriptEnemy,
    PlanScriptStep
} from './playback/plan-script.ts';
import {feelerWindows, patrolPoint} from './playback/plan-script.ts';
import {guideUplinkPointId} from '../../../forge/level-guide/guide-uplink.ts';
import type {ReadyGuideTerrain} from '../../../forge/level-guide/guide-terrain.ts';
import type {LayoutZone} from '../../../forge/level-guide/guide-layout.ts';
import {enemyName} from '../map-format.ts';
import {zoneTitle, zoneWalk} from '../map-model.ts';
import type {Act} from '../map-journey.ts';
import {pairId, type ItemPair} from '../map-pairs.ts';
import type {MapStep} from '../map-steps.ts';
import type {MapModel, Point} from '../map-types.ts';
import {layoutGuideBlocks, type GuideBlocks, type GuideDoorBlock} from './guide-blocks.ts';
import {PLAIN_SCAN, scanSegment, type ScanSegment} from './guide-scans.ts';

// 攻略方块图的正式编译器：真实关卡数据 → 方块图场景（常驻）+ 播放脚本（按时刻画）+ 图例。
// 步骤与动作取自攻略推演（walkthroughSteps：每一步谁去哪、开哪扇门、拿什么、输入什么），这里只把它们放到方块图上并排好时间：
// 空间是方块与门通道（不穿墙），节奏按 artifacts/work/fe-plan/guide-design.md §4 的时间标尺。
// 只画原生数据给出真实位置的东西；敌人只给到区，画在区里的示意位置；不写敌人数量。

export interface GuideLegendEntry {
    glyph: string;
    family: PlanFamily | 'fg';
    textKey: string;
    text?: string;
    pair?: number;
    chip?: 'entry' | 'exit';
}
export interface GuidePlan {
    scene: PlanScene;
    script: PlanScript | null;
    legend: GuideLegendEntry[];
    blocks: GuideBlocks;
    /** 脚本第 i 步对应的攻略步骤键（MapStep.key）。 */
    stepKeys: readonly string[];
    /** 区域第一次到达的顺序。 */
    order: ReadonlyMap<string, number>;
    /** 方块图上的配对号（钥匙卡、电池、隔离钥匙统一编号）。 */
    pairNumbers: ReadonlyMap<string, number>;
    /** 图上对象 → 页面里的对象地址（区、门、物品），点选后右栏显示它的详情。 */
    targets: ReadonlyMap<string, string>;
}

// ---------- 时间标尺（1×，秒） ----------
const T = {
    run: 18,
    sneak: 5,
    revisit: 32,
    stagger: 0.04,
    door: 0.6,
    bloodDoor: 0.3,
    scan: 1.6,
    segment: 1.8,
    setup: 1.4,
    spot: 0.5,
    sleeperFirst: 0.8,
    sleeperEach: 0.35,
    feelerEvery: 4.5,
    feelerOut: 1.6,
    item: 0.5,
    terminalBase: 0.6,
    perChar: 0.028,
    round: 1.6,
    extract: 2.4,
    land: 1.6,
    runner: 9,
    collect: 0.8,
    hold: 2.6,
    objective: 2.2,
    warp: 0.8,
    minStep: 0.8,
    /** 持续警报边走边打：每隔这么久追来一只；强敌战的时长。 */
    chaseEvery: 1.5,
    bossFight: 4.6
};
/** 每一步镜头取景的最小与最大尺寸（米）：最小约三个区宽，看得到周围的区块和局势，不贴近到只剩一个区；超过最大就不带相邻区。 */
const FRAME_MIN = [200, 130] as const,
    FRAME_MAX = [420, 280] as const;
const round = (value: number) => Math.round(value * 100) / 100;
const dist = (a: PlanPoint, b: PlanPoint) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const bearing = (from: PlanPoint, to: PlanPoint) => Math.atan2(to[0] - from[0], to[1] - from[1]);
const deg = (radians: number) => (radians * 180) / Math.PI;
const toward = (from: PlanPoint, to: PlanPoint, distance: number): PlanPoint => {
    const d = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
    return [from[0] + ((to[0] - from[0]) / d) * distance, from[1] + ((to[1] - from[1]) / d) * distance];
};
const polar = (at: PlanPoint, angle: number, distance: number): PlanPoint => [at[0] + Math.sin(angle) * distance, at[1] + Math.cos(angle) * distance];
/** 点到线段的距离。 */
const toSegment = (p: PlanPoint, [a, b]: readonly [PlanPoint, PlanPoint]) => {
    const dx = b[0] - a[0],
        dz = b[1] - a[1],
        len = dx * dx + dz * dz;
    const k = len ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / len)) : 0;
    return dist(p, [a[0] + dx * k, a[1] + dz * k]);
};
/** 0..1 的确定性伪随机。 */
const hash = (...parts: number[]) => {
    let h = 2166136261;
    for (const p of parts) {
        h ^= Math.floor(p * 997);
        h = Math.imul(h, 16777619);
    }
    return ((h >>> 0) % 10000) / 10000;
};
const roman = (value: string | undefined) => /Class\s+([IVX]+)/i.exec(value ?? '')?.[1];
const L = (key: string, values?: Record<string, string | number>) => t('levelGuide.plan.' + key, values);
const layerFill: Record<LayoutZone['layer'], PlanLayer> = {main: 'main', secondary: 'secondary', third: 'overload'};
/** 强敌：区里或波次里的敌人种类（站内中文名）→ 打法（母体产仔、坦克冲撞）。 */
const BOSS: Record<string, 'mother' | 'megaMother' | 'tank'> = {母体: 'mother', 巨型母体: 'megaMother', 超级母体: 'megaMother', 坦克: 'tank', 黑坦克: 'tank'};

interface Foe {
    enemy: PlanScriptEnemy;
    at: PlanPoint;
}
/** 区里的强敌：style 打法，type 站内中文名（显示时换成官方名字）。 */
interface ZoneFoes {
    scouts: Foe[];
    sleepers: Foe[];
    chargers: Foe[];
    bosses: {foe: Foe; style: 'mother' | 'megaMother' | 'tank'; type: string}[];
}
/** 潜行拿东西时，路线与拿取点离触手（巡逻路线加触手半径）至少留这么远（米）。 */
const SCOUT_MARGIN = 2;
/** 常规行走（不是潜行）时，路线离触手探测圈至少留这么远（米，队形最宽 2.2 m）；不够就先近战解决该触手。 */
const SCOUT_PASS = 3;
/** 任务物品按游戏 Item 编号选画布图标（与攻略页 guide-icons 的 objectiveItems 同一套对应）；没列出的用带问号的箱子。 */
const ITEM_GLYPH: Record<number, string> = {
    128: 'Contact',
    129: 'Cpu',
    131: 'BatteryCharging',
    133: 'Fan',
    137: 'Pill',
    141: 'Pill',
    143: 'Pill',
    175: 'Pill',
    138: 'Package',
    154: 'Package',
    176: 'Package',
    147: 'HardDrive',
    148: 'Briefcase',
    149: 'Cylinder',
    169: 'Cylinder',
    150: 'TestTubes',
    151: 'guide-data-sphere',
    181: 'guide-data-sphere',
    153: 'TestTubeDiagonal',
    164: 'Projector',
    166: 'Projector',
    165: 'Cuboid',
    168: 'Cuboid',
    178: 'Cuboid'
};
/** 线段 a→b 离所有触手探测圈（巡逻路线加触手半径）的最小间隙（米）；负数表示进了圈。 */
function scoutGap(a: PlanPoint, b: PlanPoint, scouts: readonly Foe[]): number {
    let gap = Infinity;
    for (const scout of scouts) {
        const reach = scout.enemy.feelerReach ?? 5,
            patrol = scout.enemy.patrol,
            points = patrol?.points ?? [scout.at];
        const path = patrol?.loop && points.length > 1 ? [...points, points[0]!] : points,
            steps = Math.max(1, Math.ceil(dist(a, b)));
        for (let i = 0; i <= steps; i++) {
            const q: PlanPoint = [a[0] + ((b[0] - a[0]) * i) / steps, a[1] + ((b[1] - a[1]) * i) / steps];
            for (let j = 0; j < Math.max(1, path.length - 1); j++) gap = Math.min(gap, toSegment(q, [path[j]!, path[j + 1] ?? path[j]!]) - reach);
        }
    }
    return gap;
}
interface Leg {
    at: PlanPoint;
    tight?: boolean;
    speed: number;
    pose: PlanPose;
}

export function compileGuidePlan(input: {model: MapModel; terrain: ReadyGuideTerrain; steps: readonly MapStep[]; pairs: readonly ItemPair[]}): GuidePlan {
    const {model, terrain, steps, pairs} = input,
        layout = model.layout,
        plan = model.plan;
    const placed = model.zones.map(zone => zone.zone);
    const blocks = layoutGuideBlocks(terrain, placed);
    const {boxes, doors: doorBlocks} = blocks;
    const has = (zone: string) => boxes.has(zone);
    const name = (zone: string) => {
        const z = model.byAddress.get(zone)?.zone;
        return z ? zoneTitle(z) : '';
    };
    const center = (zone: string): PlanPoint => {
        const b = boxes.get(zone);
        return b ? [b.cx, b.cz] : [0, 0];
    };
    /** 画布坐标（旧攻略图的投影）→ 方块图坐标。 */
    const fromCanvas = (zone: string, point: Point): PlanPoint => {
        const box = boxes.get(zone);
        if (!box || !plan) return center(zone);
        return blocks.into(zone, plan.unproject(box.dimension, point));
    };
    const fromWorld = (zone: string, position: readonly number[]): PlanPoint => blocks.into(zone, [position[0]!, position[2]!]);
    /** 标记的方块图位置：有实机坐标用实机坐标，区域级标记用它在区域里排到的格子。 */
    const chipAt = (chip: {zone: string; point: Point; position?: readonly number[]}): PlanPoint =>
        chip.position ? fromWorld(chip.zone, chip.position) : fromCanvas(chip.zone, chip.point);
    /** 区里的站位：方块中部稍偏下（区号在左上角）。 */
    const stand = (zone: string): PlanPoint => blocks.at(zone, 0.5, 0.42);
    const doorZone = new Map<string, LayoutZone>(layout.zones.flatMap(zone => (zone.door ? [[zone.door.address, zone] as const] : [])));

    // ---------- 配对号：钥匙卡、电池、隔离钥匙统一往下编 ----------
    const pairNumbers = new Map<string, number>();
    pairs.forEach(pair => pairNumbers.set(pairId(pair), pairNumbers.size + 1));
    const doorPairs = new Map<string, ItemPair[]>();
    for (const pair of pairs) if (pair.kind !== 'bulkhead-key') doorPairs.set(pair.door, [...(doorPairs.get(pair.door) ?? []), pair]);

    // ---------- 敌人：数据只给到区，按种类在区里摆示意位置 ----------
    const enemies: PlanScriptEnemy[] = [],
        foes = new Map<string, ZoneFoes>();
    for (const [zone, box] of boxes) {
        const meta = box.zone,
            list: ZoneFoes = {scouts: [], sleepers: [], chargers: [], bosses: []};
        let sleepers = 0,
            chargers = 0,
            scouts = 0;
        for (const group of meta.enemies) {
            const amount = Math.max(0, Math.round(amountOf(group.amount))),
                type = group.types.find(type => BOSS[type]);
            if (!amount) continue;
            if (type) {
                for (let i = 0; i < Math.min(2, amount); i++)
                    list.bosses.push({foe: {enemy: {id: '', kind: 'boss', keys: []}, at: [0, 0]}, style: BOSS[type]!, type});
                continue;
            }
            if (group.group === 'PureDetect' && group.types.some(type => type.includes('触手'))) scouts += amount;
            else if (group.group === 'Detect') chargers += amount;
            else sleepers += amount;
        }
        const make = (kind: PlanEnemyKind, index: number, p: PlanPoint, extra: Partial<PlanScriptEnemy> = {}): Foe => {
            const enemy: PlanScriptEnemy = {id: `${kind}:${meta.zone}:${meta.dimension}:${index}`, kind, keys: [[0, round(p[0]), round(p[1])]], ...extra};
            enemies.push(enemy);
            return {enemy, at: p};
        };
        // 触手在区里巡逻：每只绕一圈路点（区块短边的 35% 为半径，五个点）。v 向上增大，标题条在顶上：路点都在下面三分之二里，不压区名；
        // 离门口至少 6 m、离区里的走法（门口与站位之间的连线）至少 4 m。区太小放不下时先缩小一圈，再放宽走法的限制。
        const low = blocks.at(zone, 0.08, 0.06),
            high = blocks.at(zone, 0.92, 0.66),
            here = stand(zone);
        const mouths = [...doorBlocks.values()]
            .filter(door => door.from === zone || door.to === zone)
            .map(door => (door.from === zone ? door.mouthFrom : door.mouthTo));
        // 小队在门两侧的门口停下（来时在门外侧口，过门后再直线走进里侧 4–6 m）：门两侧口和这两处延伸点都要在触手够不着的地方。
        const approaches = [...doorBlocks.values()]
            .filter(door => door.from === zone || door.to === zone)
            .flatMap(door => {
                const a = door.mouthFrom,
                    b = door.mouthTo;
                return [a, b, toward(a, [2 * a[0] - b[0], 2 * a[1] - b[1]], 6), toward(b, [2 * b[0] - a[0], 2 * b[1] - a[1]], 6)];
            });
        const ways = [here, ...mouths].flatMap((a, i, all) => all.slice(i + 1).map(b => [a, b] as const));
        const inside = (p: PlanPoint): PlanPoint => [Math.max(low[0], Math.min(high[0], p[0])), Math.max(low[1], Math.min(high[1], p[1]))];
        const scoutSpots: [number, number][] = [
            [0.3, 0.32],
            [0.7, 0.42],
            [0.7, 0.18],
            [0.3, 0.56],
            [0.5, 0.12],
            [0.5, 0.42],
            [0.15, 0.45],
            [0.85, 0.35]
        ];
        for (let i = 0; i < Math.min(scouts, scoutSpots.length); i++) {
            const [u, v] = scoutSpots[i]!,
                center = blocks.at(zone, u, v),
                phase = hash(meta.zone, i, 7) * Math.PI * 2,
                short = Math.min(box.w, box.h);
            // 隔几秒停下伸一次触手（周期与相位每只不同）；伸出的半径按区块大小 3–5 m。
            const feelers = feelerWindows(0, 3600, T.feelerEvery, T.feelerOut, round(hash(meta.zone, i, 3) * T.feelerEvery)),
                feelerReach = round(Math.max(3, Math.min(5, short * 0.18)));
            // 巡逻整圈（含路点之间的连线）离门口和进门停下的地方（门内 6 m）都在触手够不着的地方再留 3 m：小队进区时不会撞上。
            const doorways = [...mouths.flatMap(m => [m, toward(m, here, 6)]), ...approaches],
                loopClear = (pts: readonly PlanPoint[]) =>
                    pts.every((p, k) => doorways.every(d => toSegment(d, [p, pts[(k + 1) % pts.length]!]) >= feelerReach + 3));
            let points: PlanPoint[] = [],
                spot = center;
            for (const [share, offRoute] of [
                [0.35, true],
                [0.22, true],
                [0.15, true],
                [0.35, false]
            ] as const) {
                points = [0, 1, 2, 3, 4]
                    .map(k => inside(polar(center, phase + (k * Math.PI * 2) / 5, short * share)))
                    .filter(p => mouths.every(m => dist(p, m) >= 6) && (!offRoute || ways.every(w => toSegment(p, w) >= 4)))
                    .filter((p, k, all) => all.findIndex(q => dist(p, q) < 1.5) === k);
                if (points.length >= 3 && loopClear(points)) break;
            }
            // 区太小、绕不开门口：不巡逻，站在离门口最远、还没被别的触手占的示意位置上。
            if (points.length < 3 || !loopClear(points)) {
                points = [];
                const taken = list.scouts.map(row => row.at),
                    far = (p: PlanPoint) => Math.min(...doorways.map(d => dist(p, d)));
                spot =
                    scoutSpots
                        .map(([a, b]) => blocks.at(zone, a, b))
                        .filter(p => taken.every(q => dist(p, q) > 3))
                        .sort((a, b) => far(b) - far(a))[0] ?? center;
            }
            const scout = make('scout', i, spot, {
                feelers,
                feelerReach,
                ...(points.length >= 2 ? {patrol: {points: points.map(p => [round(p[0]), round(p[1])] as PlanPoint), speed: 1.4, loop: true}} : {})
            });
            list.scouts.push(scout);
        }
        // 睡眠群：一团，点数按规模分 3 / 5 / 8 档（不写数字）。
        const dots = sleepers === 0 ? 0 : sleepers <= 4 ? 3 : sleepers <= 10 ? 5 : 8,
            cluster = blocks.at(zone, 0.6, 0.6);
        for (let i = 0; i < dots; i++) {
            const a = i * 2.4 + hash(meta.zone, i),
                r = i === 0 ? 0 : 1.6 + 1.1 * Math.sqrt(i);
            list.sleepers.push(make('sleeper', i, [cluster[0] + Math.sin(a) * r, cluster[1] + Math.cos(a) * r]));
        }
        const pack = blocks.at(zone, 0.38, 0.28);
        for (let i = 0; i < Math.min(5, chargers); i++) {
            const a = i * 2.1,
                r = i === 0 ? 0 : 2.2;
            list.chargers.push(make('charger', i, [pack[0] + Math.sin(a) * r, pack[1] + Math.cos(a) * r]));
        }
        list.bosses.forEach((row, i) => {
            row.foe = make('boss', i, blocks.at(zone, 0.5 + i * 0.15, 0.55), {name: enemyName(row.type)});
        });
        foes.set(zone, list);
    }
    const kill = (foe: Foe, time: number, by: number, how: 'melee' | 'shot') => {
        if (!foe.enemy.death) (foe.enemy as {death?: PlanScriptEnemy['death']}).death = {t: round(time), by, how};
    };

    // ---------- 队员 ----------
    const keys: PlanPlayerKey[][] = [[], [], [], []];
    const pos: PlanPoint[] = [
            [0, 0],
            [0, 0],
            [0, 0],
            [0, 0]
        ],
        zoneOf: string[] = ['', '', '', ''],
        clock = [0, 0, 0, 0];
    const key = (p: number, time: number, x: number, z: number, pose: PlanPose, facing?: number) => {
        const row = keys[p]!,
            last = row.at(-1),
            tt = Math.max(time, last ? last[0] + 0.01 : 0);
        row.push(facing === undefined ? [round(tt), round(x), round(z), pose] : [round(tt), round(x), round(z), pose, Math.round(facing)]);
        pos[p] = [x, z];
    };
    /** 队形：四人菱形，过门收成 2×2；人少时横排。按前进方向转。 */
    const slot = (index: number, size: number, heading: number, tight: boolean): [number, number] => {
        const four = tight
            ? [
                  [-0.7, 0.7],
                  [0.7, 0.7],
                  [-0.7, -0.7],
                  [0.7, -0.7]
              ]
            : [
                  [0, 2.2],
                  [-2.2, 0],
                  [2.2, 0],
                  [0, -2.2]
              ];
        const [r, f] = size >= 4 ? four[index]! : size === 1 ? [0, 0] : [(index - (size - 1) / 2) * (tight ? 1.2 : 2.4), 0];
        return [r! * Math.cos(heading) + f! * Math.sin(heading), -r! * Math.sin(heading) + f! * Math.cos(heading)];
    };
    const setPose = (players: readonly number[], time: number, pose: PlanPose, facing?: (p: number) => number | undefined) => {
        for (const p of players) {
            const [x, z] = pos[p]!;
            key(p, time, x, z, pose, facing?.(p));
        }
    };
    /** 队员 p 在时刻 t 的位置（按已排好的关键帧插值）。 */
    /** 队员在时刻 t 不在场（传送中、撤离后）。 */
    const hiddenAt = (p: number, t: number): boolean => {
        let pose: PlanPose | undefined;
        for (const k of keys[p]!) {
            if (k[0] > t) break;
            pose = k[3];
        }
        return pose === 'hidden';
    };
    const posAt = (p: number, t: number): PlanPoint => {
        const row = keys[p]!;
        if (!row.length) return pos[p]!;
        if (t <= row[0]![0]) return [row[0]![1], row[0]![2]];
        for (let i = 1; i < row.length; i++) {
            const b = row[i]!;
            if (b[0] >= t) {
                const a = row[i - 1]!,
                    k = b[0] > a[0] ? (t - a[0]) / (b[0] - a[0]) : 1;
                return [a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
            }
        }
        const last = row.at(-1)!;
        return [last[1], last[2]];
    };
    const squadAt = (players: readonly number[], t: number): PlanPoint => {
        let x = 0,
            z = 0;
        for (const p of players) {
            const q = posAt(p, t);
            x += q[0];
            z += q[1];
        }
        return [x / players.length, z / players.length];
    };
    /** 点所在的区（方块）；落在通道里时取最近的方块。 */
    const zoneAtPoint = (p: PlanPoint): string => {
        let best = '',
            gap = Infinity;
        for (const [id, b] of boxes) {
            const dx = Math.max(0, Math.abs(p[0] - b.cx) - b.w / 2),
                dz = Math.max(0, Math.abs(p[1] - b.cz) - b.h / 2),
                d = Math.hypot(dx, dz);
            if (d < gap) {
                gap = d;
                best = id;
            }
        }
        return best;
    };
    /** 把点收进区块里（四边各留 inset 米）。 */
    const clampInto = (zone: string, p: PlanPoint, inset = 1.5): PlanPoint => {
        const b = boxes.get(zone);
        if (!b) return p;
        return [
            Math.max(b.cx - b.w / 2 + inset, Math.min(b.cx + b.w / 2 - inset, p[0])),
            Math.max(b.cz - b.h / 2 + inset, Math.min(b.cz + b.h / 2 - inset, p[1]))
        ];
    };

    // ---------- 步骤状态 ----------
    const events: PlanEvent[] = [],
        marks: [number, string][] = [],
        scriptSteps: PlanScriptStep[] = [],
        stepKeys: string[] = [];
    let currentStep = '',
        stepRoutes: PlanRoute[] = [],
        stepZones = new Set<string>(),
        stepFocus = new Set<string>();
    /** 记一段路线：这几个人 t0 从各自站的地方出发，t1 到达。 */
    const addRoute = (players: readonly number[], t0: number, t1: number, points: readonly PlanPoint[]) => {
        const pts = points.filter((p, i) => i === 0 || dist(p, points[i - 1]!) > 0.5).map(p => [round(p[0]), round(p[1])] as PlanPoint);
        if (pts.length < 2 || t1 - t0 < 0.05) return;
        stepRoutes.push({t0: round(t0), t1: round(t1), players: players.map(p => p + 1), points: pts});
    };
    /** 这一步的主动作（插卡开门、扫描开门、警报门、血门）决定镜头怎么取景；有交火的一步镜头收得更紧。 */
    let stepKind: 'go' | 'keyDoor' | 'scanDoor' | 'alarmDoor' | 'bloodDoor' = 'go';
    /** 持续的警报（拉响后不停刷的波次、开局增援）在这一步里从 from 起一直追着小队：小队边走边打，到这一步结束。 */
    let chase: {from: number; carried?: boolean} | null = null;
    /** 落地动画播完的时刻：之前不开始任何战斗。 */
    let entryEnd = 0;
    /** 已经演过的原生波次（波次身份）：同一波只在第一次出现的动作里演。 */
    const seenWaves = new Set<string>();
    const event = (e: PlanEvent) => {
        events.push({...e, t: round(e.t), dur: round(Math.max(0.05, e.dur)), step: currentStep});
    };
    const order = new Map<string, number>(),
        opened = new Set<string>(),
        unlocked = new Set<string>(),
        cleared = new Set<string>();
    const reach = (zone: string) => {
        if (!order.has(zone) && has(zone)) order.set(zone, order.size + 1);
        stepZones.add(zone);
    };

    // 搬运物：配对物品从它的真实位置开始；找到时跟到队员身上，用掉时消失。
    const carryById = new Map<string, PlanScriptCarry & {keys: PlanScriptCarry['keys'][number][]}>();
    const pairIcon = new Map<string, string>(),
        pairChip = new Map<string, string>(),
        carryPair = new Map<string, ItemPair>();
    const pairGlyph: Record<ItemPair['kind'], string> = {keycard: 'IdCard', 'power-cell': 'BatteryCharging', 'bulkhead-key': 'KeyRound'};
    for (const pair of pairs) {
        const chip =
            pair.kind === 'bulkhead-key'
                ? model.bulkheadMarkers.find(marker => marker.kind === 'key' && pair.keys.includes(marker.index) && has(marker.zone))
                : model.chips.find(
                      entry =>
                          has(entry.zone) &&
                          (pair.kind === 'keycard'
                              ? entry.kind === 'keycard' && entry.keyIdentity?.number === pair.number
                              : entry.kind === 'power-cell' && entry.cellNumbers?.includes(pair.number))
                  );
        if (!chip) continue;
        // 搬运物用推演里的身份（电池 cell/<物品>/<第几块>、隔离钥匙 bulkhead/<序号>），推演的拿起与插入才对得上。
        const cell = pair.kind === 'power-cell' ? model.cellAssignments.find(entry => entry.number === pair.number) : undefined;
        const id = cell ? `cell/${cell.item}/${cell.unit}` : pair.kind === 'bulkhead-key' ? 'bulkhead/' + pair.keys[0] : pairId(pair);
        const at = chipAt(chip),
            number = pairNumbers.get(pairId(pair))!;
        pairIcon.set(id, 'pair:' + id);
        pairChip.set(id, chip.address);
        carryPair.set(id, pair);
        carryById.set(id, {id, glyph: pairGlyph[pair.kind], family: 'weapon', pair: number, label: pairLabel(pair, number), keys: [[0, 'at', at[0], at[1]]]});
    }
    // 没有配对控制器的通用隔离钥匙：同样从它的区域图标开始，谁拿到跟着谁。
    for (const marker of model.bulkheadMarkers) {
        const id = 'bulkhead/' + marker.index;
        if (marker.kind !== 'key' || carryById.has(id) || !has(marker.zone)) continue;
        const at = chipAt(marker);
        pairIcon.set(id, 'pair:' + id);
        pairChip.set(id, marker.address);
        carryById.set(id, {
            id,
            glyph: pairGlyph['bulkhead-key'],
            family: 'weapon',
            label: L('bulkheadKeyIn', {zone: name(marker.zone)}),
            keys: [[0, 'at', at[0], at[1]]]
        });
    }
    function pairLabel(pair: ItemPair, number: number) {
        const door = doorZone.get(pair.door);
        return pair.kind === 'keycard'
            ? L('keycardFor', {pair: pairNumber(number), zone: door ? zoneTitle(door) : ''})
            : pair.kind === 'power-cell'
              ? L('cellFor', {pair: pairNumber(number), zone: door ? zoneTitle(door) : ''})
              : L('bulkheadKey', {pair: pairNumber(number)});
    }
    const takeCarry = (id: string, time: number, player: number) => {
        const carry = carryById.get(id);
        if (!carry || carry.keys.some(k => k[1] === 'player')) return;
        carry.keys.push([round(time), 'player', player + 1]);
        const icon = pairIcon.get(id);
        if (icon) marks.push([round(time), icon]);
    };
    const dropCarry = (id: string, time: number) => {
        const carry = carryById.get(id);
        if (!carry || carry.keys.at(-1)?.[1] === 'gone') return;
        carry.keys.push([round(time), 'gone']);
    };
    const isHeld = (id: string) => {
        const carry = carryById.get(id);
        return !!carry && carry.keys.some(k => k[1] === 'player') && carry.keys.at(-1)?.[1] !== 'gone';
    };

    // 任务物品（人员 ID、数据立方、GLP、货箱……）：地上每个候选位置各有一个图钉；谁路过谁拿起，挂在他身上一路带到交出或撤离。
    // 口袋小件攻略只计数（gathered），这里把每一件拆成一个搬运物；大件取推演给的编号（item/<序号>/<第几件>）。
    const itemSpots = new Map<string, {chip: string; at: PlanPoint}[]>(),
        itemBatch = new Map<string, readonly string[]>(),
        usedSpots = new Set<string>();
    const gatherIds = (act: Act) => act.gathered.flatMap(row => Array.from({length: row.count}, (_, k) => `gather/${row.item}/${row.total - row.count + k}`));
    const foundOf = (act: Act) => [...act.found, ...gatherIds(act)];
    const itemGlyph = (itemIndex: number | undefined) => {
        const id = itemIndex === undefined ? undefined : layout.items[itemIndex]?.item?.id;
        return (id === undefined ? undefined : ITEM_GLYPH[id]) ?? 'guide-unknown-item';
    };
    const insertedAt = new Map<string, string>();
    for (const step of steps)
        for (const carry of step.motion.carries) if (carry.endState === 'inserted' && carry.receiver) insertedAt.set(carry.id, carry.receiver);
    for (const step of steps)
        for (const act of step.motion.acts) {
            const ids = foundOf(act).filter(id => /^(item|gather)\/\d+\/\d+$/.test(id) && !carryById.has(id));
            for (const id of ids) {
                const itemIndex = Number(id.split('/')[1]);
                const spots = model.chips
                    .filter(chip => chip.kind === 'objective-item' && chip.itemIndex === itemIndex && chip.zone === act.zone && has(chip.zone))
                    .map(chip => ({chip: chip.address, at: chipAt(chip)}));
                itemSpots.set(id, spots);
                itemBatch.set(
                    id,
                    ids.filter(other => other.split('/')[1] === String(itemIndex))
                );
                carryById.set(id, {
                    id,
                    glyph: itemGlyph(itemIndex),
                    family: 'guide',
                    heavy: id.startsWith('item/'),
                    stack: id.startsWith('gather/') ? 'gather/' + itemIndex : id,
                    label: L('objectiveIn', {zone: name(act.zone)}),
                    keys: [[0, 'at', ...(spots[0]?.at ?? stand(act.zone))]]
                });
            }
        }

    /** 区域树上从 a 到 b 经过的门（按顺序）。跨维度或没画出来的门返回 null（跃迁、缺占地）。 */
    const doorsBetween = (from: string, to: string): {door: GuideDoorBlock; forward: boolean}[] | null => {
        if (from === to) return [];
        const walk = zoneWalk(model, from, to);
        if (walk.length < 2) return null;
        const list: {door: GuideDoorBlock; forward: boolean}[] = [];
        for (let i = 1; i < walk.length; i++) {
            const a = walk[i - 1]!,
                b = walk[i]!,
                child = model.byAddress.get(b)?.zone.parent === a ? b : a;
            const address = model.byAddress.get(child)?.zone.door?.address,
                door = address ? doorBlocks.get(address) : undefined;
            if (!door) return null;
            list.push({door, forward: door.from === a});
        }
        return list;
    };

    /**
     * 小队（players）沿门通道走到 to 区。target 给了就走到那一点；不给（null）就只是进到这个区：过最后一扇门后在门内几米处停下，
     * 不去区中心——下一个动作从这里直接走向它自己的目标（门、终端、物品、敌人）。方块是矩形，区内两点直线连过去不穿墙。
     * 经过还没开的门：门口收拢、开门（普通门）；是血门就先演血门（开门、敌人涌出、清掉门前与门内的敌群）再过。
     * 持续警报（chase）期间小队边走边打（run）。返回到达时刻。
     */
    const travel = (players: readonly number[], to: string, target: PlanPoint | null, pose: 'walk' | 'sneak' = 'walk'): number => {
        if (!players.length) return 0;
        const lead = players[0]!;
        let time = Math.max(...players.map(p => clock[p]!));
        const from = zoneOf[lead] || to;
        const path = doorsBetween(from, to);
        if (path === null) {
            // 没有门路（跃迁或缺占地）：淡出再在目标处出现。
            const at = target ?? stand(to);
            for (const p of players) {
                key(p, time, pos[p]![0], pos[p]![1], 'hidden');
            }
            time += T.warp;
            players.forEach((p, index) => {
                const [ox, oz] = slot(index, players.length, 0, false);
                key(p, time, at[0] + ox, at[1] + oz, 'idle');
                zoneOf[p] = to;
                clock[p] = time;
            });
            reach(to);
            return time;
        }
        if (!path.length && !target) return time;
        const moving: PlanPose = pose === 'sneak' ? 'sneak' : chase ? 'run' : 'walk';
        let where = pos[lead]!,
            heading = 0;
        let departure = time;
        const legs: Leg[] = [],
            routePoints: PlanPoint[] = [squadAt(players, time)];
        const go = (at: PlanPoint, speed: number, tight = false) => {
            legs.push({at, tight, speed, pose: moving});
        };
        const flush = () => {
            if (!legs.length) return;
            let t = time;
            const timed = legs.map(leg => {
                const d = dist(where, leg.at),
                    h = d > 0.3 ? bearing(where, leg.at) : heading;
                t += Math.max(0.12, d / leg.speed);
                where = leg.at;
                heading = h;
                return {leg, t, h};
            });
            players.forEach((p, index) =>
                timed.forEach(({leg, t: arrive, h}, i) => {
                    const [ox, oz] = slot(index, players.length, h, !!leg.tight);
                    key(p, arrive + index * T.stagger, leg.at[0] + ox, leg.at[1] + oz, i === timed.length - 1 ? 'idle' : leg.pose);
                })
            );
            for (const {leg} of timed) routePoints.push(leg.at);
            time = t + players.length * T.stagger;
            legs.length = 0;
        };
        /** 路上遇到活触手：已走的这一段路线先收尾，近战解决它们，之后从队伍现在的位置画新的一段。 */
        const dealWithScouts = (zone: string) => {
            addRoute(players, departure, time, routePoints);
            for (const p of players) clock[p] = time;
            time = clearZone(zone, players, time, false, true);
            where = pos[lead]!;
            players.forEach(p => key(p, time, pos[p]![0], pos[p]![1], moving));
            departure = time;
            routePoints.length = 0;
            routePoints.push(squadAt(players, time));
        };
        // 起步：先从当前站位出发（多人分散时先收拢到领队处）。
        players.forEach(p => {
            key(p, time, pos[p]![0], pos[p]![1], moving);
        });
        let zone = from;
        path.forEach(({door, forward}, index) => {
            const near = forward ? door.mouthFrom : door.mouthTo,
                far = forward ? door.mouthTo : door.mouthFrom,
                behind = forward ? door.to : door.from;
            const revisit = opened.has(door.id),
                speed = revisit ? T.revisit : pose === 'sneak' ? T.sneak * 2 : T.run;
            go(near, speed);
            let inner: Foe[] = [];
            if (!opened.has(door.id)) {
                flush();
                // 钥匙卡门：拿着卡就先插卡开锁。
                for (const p of players) clock[p] = time;
                time = unlockWith(door, players, time);
                where = pos[lead]!;
                if (doorZone.get(door.id)?.door?.bloodDoor) {
                    // 血门：退到门前几米站好，开门、接住冲出来的敌群，再过门清门内那一组。
                    for (const p of players) clock[p] = time;
                    time = bloodOpen(door, players, time, forward ? door.from : door.to);
                    where = pos[lead]!;
                    inner = bloodInner(door, behind, time);
                    players.forEach(p => key(p, time, pos[p]![0], pos[p]![1], moving));
                } else {
                    openDoor(door, players, time, 'normal');
                    time += T.door;
                }
            }
            go(door.mid, speed, true);
            go(far, speed, true);
            // 最后一扇门、又没给目标：停在门内 6 m（门上的条件角标露在外面）。
            const last = index === path.length - 1 && !target;
            const inward = toward(far, [far[0] + (far[0] - near[0]), far[1] + (far[1] - near[1])], last ? 6 : 4);
            go(inward, speed);
            zone = behind;
            reach(behind);
            // 进了区，下一段要走的路（去目标，或去下一扇门）会进活触手的探测圈：先在门内把它们解决，再接着走。
            const onward = path[index + 1],
                ahead = onward ? (onward.forward ? onward.door.mouthFrom : onward.door.mouthTo) : target;
            if (pose !== 'sneak' && ahead && scoutsInTheWay(behind, inward, ahead)) {
                flush();
                dealWithScouts(behind);
            }
            if (inner.length) {
                flush();
                for (const p of players) clock[p] = time;
                time = fightInner(inner, players, time, behind);
                where = pos[lead]!;
                players.forEach(p => key(p, time, pos[p]![0], pos[p]![1], moving));
            }
        });
        if (target && !path.length && pose !== 'sneak' && scoutsInTheWay(from, pos[lead]!, target)) {
            // 已经在这个区里、去目标的路会进活触手的探测圈：先解决它们。
            dealWithScouts(from);
        }
        if (target) go(target, pose === 'sneak' ? T.sneak * 2 : T.run);
        flush();
        addRoute(players, departure, time, routePoints);
        for (const p of players) {
            zoneOf[p] = to;
            clock[p] = time;
        }
        reach(zone);
        return time;
    };
    /** 开门（含钥匙卡解锁）：门的锁在这里用掉配对物品。 */
    const openDoor = (door: GuideDoorBlock, players: readonly number[], time: number, style: 'normal' | 'security' | 'blood') => {
        if (opened.has(door.id)) return;
        opened.add(door.id);
        stepFocus.add(door.id);
        event({kind: 'door', t: time, dur: style === 'blood' ? T.bloodDoor : T.door, ref: door.id, change: 'open', style});
        void players;
    };
    const unlockWith = (door: GuideDoorBlock, players: readonly number[], time: number): number => {
        if (unlocked.has(door.id)) return time;
        const meta = doorZone.get(door.id)?.door;
        const used = (doorPairs.get(door.id) ?? []).filter(pair => pair.kind === 'keycard');
        if (meta?.lock.kind !== 'keycard' || !used.length) return time;
        // 钥匙卡还没拿到手：不在这里插卡（门由这一步末尾的原生开锁交代），绝不先用后拿。
        if (used.some(pair => !carryById.get(pairId(pair))?.keys.some(k => k[1] === 'player'))) return time;
        unlocked.add(door.id);
        const near = door.from === zoneOf[players[0]!] ? door.mouthFrom : door.mouthTo;
        event({kind: 'insert', t: time, dur: 0.5, at: near, target: door.mid});
        for (const pair of used) dropCarry(pairId(pair), time + 0.3);
        event({kind: 'door', t: time + 0.5, dur: T.door, ref: door.id, change: 'unlock', source: near});
        stepFocus.add(door.id);
        return time + 0.5 + T.door;
    };

    /** 警报来怪：n 只从 origins 跑向 target，被 shooters（在场的队员）里的人打掉。返回最后一只倒下的时刻。 */
    let runnerCount = 0;
    const runners = (
        n: number,
        origins: readonly PlanPoint[],
        target: PlanPoint,
        t0: number,
        span: number,
        via: readonly PlanPoint[] | undefined,
        shooters: readonly number[]
    ): number => {
        let last = t0;
        for (let i = 0; i < n; i++) {
            const origin = origins[i % origins.length]!,
                o = toward(target, origin, Math.min(22, dist(target, origin))),
                start: PlanPoint = [o[0] + (hash(runnerCount, 1) - 0.5) * 4, o[1] + (hash(runnerCount, 2) - 0.5) * 4];
            const lane = ((i % 3) - 1) * 1.3,
                len = Math.max(0.01, dist(start, target)),
                px = (-(target[1] - start[1]) / len) * lane,
                pz = ((target[0] - start[0]) / len) * lane;
            const end = toward(target, start, 4.5 + (i % 2) * 1.5),
                path: PlanPoint[] = [start, ...(via ?? []).map(p => [p[0] + px, p[1] + pz] as PlanPoint), [end[0] + px * 1.8, end[1] + pz * 1.8]];
            const appear = t0 + (span * i) / Math.max(1, n),
                list: [number, number, number][] = [[round(appear), round(start[0]), round(start[1])]];
            let t = appear;
            for (let s = 1; s < path.length; s++) {
                t += dist(path[s - 1]!, path[s]!) / T.runner;
                list.push([round(t), round(path[s]![0]), round(path[s]![1])]);
            }
            // 跑进离小队 16 m 以内才可能被打倒（通道长、来得远的不在射程外倒下）。
            const within = appear + Math.max(0, (t - appear) * T.runner - 16) / T.runner;
            const death = Math.min(t - 0.05, Math.max(within, appear + Math.min(1.6, Math.max(0.7, (t - appear) * 0.85))));
            enemies.push({
                id: `runner:${runnerCount++}`,
                kind: 'runner',
                keys: list,
                death: {t: round(death), by: shooters[i % shooters.length]! + 1, how: 'shot'}
            });
            last = Math.max(last, death);
        }
        return last;
    };
    /** 区里离 target 最远的两个角：来怪的方向（示意）。 */
    const farCorners = (zone: string, target: PlanPoint): PlanPoint[] =>
        [blocks.at(zone, 0.08, 0.08), blocks.at(zone, 0.92, 0.08), blocks.at(zone, 0.08, 0.92), blocks.at(zone, 0.92, 0.92)]
            .sort((a, b) => dist(b, target) - dist(a, target))
            .slice(0, 2)
            .map(p => toward(target, p, Math.min(22, dist(target, p))));
    const guard = (players: readonly number[], time: number, spot: PlanPoint, look: readonly PlanPoint[]) => {
        players.forEach((p, index) => {
            const a = (index * Math.PI) / 2 + Math.PI / 4,
                x = spot[0] + Math.sin(a) * 1.8,
                z = spot[1] + Math.cos(a) * 1.8,
                target = look[index % look.length]!;
            key(p, time, pos[p]![0], pos[p]![1], 'walk');
            key(p, time + 0.3, x, z, 'guard', deg(bearing([x, z], target)));
        });
        return time + 0.3;
    };

    // ---------- 扫描 ----------
    // 一段扫描的样子按原生预设（guide-scans）：大圈全队站进一个圈；小圈一人站进去、其余在旁边警戒；
    // 集群（几个小圈）与散点（很多很多个小圈）在门前一片区域里同时出现，队员分头各站一个，打完一个跑下一个。
    // 圈在区里的摆放是示意（数据不给坐标），圈数与半径是真值。警报扫描期间每段来一波，小队边扫边打。
    const scanSpots = (zone: string, center: PlanPoint, count: number, radius: number, seed: number): PlanPoint[] => {
        // 圈与圈的间距随区的大小放开（摆放本来就是示意）：镜头框住整片区域时，几个圈仍然一眼数得清。
        const box = boxes.get(zone),
            short = box ? Math.min(box.w, box.h) : 40;
        const spread = count >= 6 ? Math.max(12, Math.min(18, short * 0.28)) : Math.max(5 + count * 2, Math.min(14, short * 0.15)),
            list: PlanPoint[] = [];
        // 圈都摆在小队这一侧的区方块里；门在方块外的通道里时，先把中心收进方块，免得圈被压到方块边上排成一条线。
        const middle = box ? clampInto(zone, center, Math.min(spread * 0.6 + radius, Math.min(box.w, box.h) / 2 - 0.5)) : center;
        for (let i = 0; list.length < count && i < count * 6; i++) {
            const k = list.length,
                a = k * 2.39996 + hash(seed, 3) * Math.PI * 2 + Math.floor(i / count) * 0.7,
                r = spread * Math.sqrt((k + 0.6) / count);
            const p = clampInto(zone, polar(middle, a, r), radius + 1.5);
            // 圈与圈之间至少空出 3 m：镜头看整片局面时圈仍然一个个分得开，不糊成一团。
            if (list.every(q => dist(p, q) >= radius * 2 + 3) || i >= count * 5) list.push(p);
        }
        return list;
    };
    let scanSeed = 0;
    const playScan = (
        part: ScanSegment,
        o: {
            ref?: string;
            segment: number;
            of: number;
            alarm: boolean;
            zone: string;
            group: readonly number[];
            t: number;
            spot: PlanPoint;
            origins: readonly PlanPoint[];
        }
    ): number => {
        const {group, zone, spot} = o,
            start = o.t,
            moving: PlanPose = o.alarm ? 'run' : 'walk';
        const base = {
            shape: part.shape,
            radius: part.radius,
            ...(o.ref ? {ref: o.ref} : {}),
            ...(o.alarm ? {alarm: true} : {}),
            ...(o.of > 1 ? {segment: o.segment, of: o.of} : {}),
            ...(part.sustained ? {sustained: true} : {})
        };
        let end: number, points: PlanPoint[], done: number[], path: PlanPoint[] | undefined, fill: number;
        if (part.count > 1) {
            // 集群 / 散点：圈按离队员远近分给各人，每人沿自己那几个圈跑一遍。
            // 很多小圈铺开在区里离门更远的地方，不和门口的小队、门牌、交火牌挤在一起。
            points = scanSpots(
                zone,
                toward(spot, stand(zone), Math.min(part.count >= 6 ? 18 : 7, dist(spot, stand(zone)))),
                part.count,
                part.radius,
                scanSeed++
            );
            done = points.map(() => start);
            const hold = (part.count >= 6 ? 0.8 : 1.1) * (part.sustained ? 1.6 : 1),
                queue = points.map((_, i) => i);
            fill = hold;
            const at = group.map(p => pos[p]!),
                clockOf = group.map(() => start);
            while (queue.length) {
                // 最早空下来的人去离他最近的圈。
                let who = 0;
                for (let g = 1; g < group.length; g++) if (clockOf[g]! < clockOf[who]!) who = g;
                let pick = 0;
                for (let q = 1; q < queue.length; q++) if (dist(at[who]!, points[queue[q]!]!) < dist(at[who]!, points[queue[pick]!]!)) pick = q;
                const index = queue.splice(pick, 1)[0]!,
                    target = points[index]!,
                    p = group[who]!,
                    from = at[who]!;
                const arrive = clockOf[who]! + Math.max(0.25, dist(from, target) / 9);
                key(p, clockOf[who]!, from[0], from[1], moving);
                key(p, arrive, target[0], target[1], o.alarm ? 'guard' : 'idle', o.alarm ? deg(bearing(spot, target)) : undefined);
                done[index] = round(arrive + hold);
                clockOf[who] = arrive + hold;
                at[who] = target;
            }
            end = Math.max(...done) + 0.15;
        } else {
            // 一个圈：大圈全队站进圈里；小圈只站得下一人，其余在圈外警戒。移动扫描的圈沿门前来回走一段，小队跟着。
            points = [spot];
            const dur = part.moving ? 3 : part.sustained ? 3.4 : T.segment,
                inside = part.shape === 'small' ? group.slice(0, 1) : group;
            const arrive = start + Math.max(0.3, Math.max(...group.map(p => dist(pos[p]!, spot))) / T.run);
            group.forEach((p, i) => {
                const into = inside.includes(p),
                    [ox, oz] = into
                        ? slot(i, inside.length, 0, true)
                        : (() => {
                              const a = (i * Math.PI * 2) / group.length;
                              return [Math.sin(a) * (part.radius + 2.4), Math.cos(a) * (part.radius + 2.4)] as [number, number];
                          })();
                key(p, start, pos[p]![0], pos[p]![1], moving);
                key(p, arrive, spot[0] + ox, spot[1] + oz, into ? 'idle' : 'guard', into ? undefined : deg(bearing(spot, [spot[0] + ox, spot[1] + oz])));
            });
            if (part.moving) {
                const side = clampInto(zone, toward(spot, polar(spot, bearing(spot, stand(zone)) + Math.PI / 2, 6), 6), part.radius + 1);
                path = [spot, side, spot];
                group.forEach((p, i) => {
                    const [ox, oz] = slot(i, group.length, 0, true);
                    key(p, arrive + dur / 2, side[0] + ox, side[1] + oz, moving);
                    key(p, arrive + dur, spot[0] + ox, spot[1] + oz, 'idle');
                });
            }
            done = [round(arrive + dur)];
            end = arrive + dur + 0.1;
            fill = dur;
        }
        event({
            kind: 'scan',
            t: start,
            dur: end - start,
            ...base,
            points: points.map(p => [round(p[0]), round(p[1])] as PlanPoint),
            done,
            hold: round(fill),
            ...(path ? {path} : {})
        });
        // 来怪扑向正在扫的那片圈（圈的中心），离分散站圈的队员都在射程里。
        const centre: PlanPoint = [points.reduce((s, p) => s + p[0], 0) / points.length, points.reduce((s, p) => s + p[1], 0) / points.length];
        // 最后一只倒下之前小队不离开（紧接着传送、过门的人还要开枪）。
        const lastDown =
            o.alarm && o.origins.length
                ? runners(part.count >= 6 ? 4 : 3, o.origins, centre, start + 0.3, Math.max(0.6, (end - start) * 0.7), undefined, group)
                : end;
        end = Math.max(end, lastDown + 0.2);
        for (const p of group) clock[p] = end;
        return end;
    };

    // ---------- 血门 ----------
    // 原版血门：开门时门前那一组冲出来（EnemyGroupInfrontOfDoor），门内区域里还有一组到几组（EnemyGroupInArea × 组数）。
    // 演法：退到门前站好 → 开门 → 门前那组从门里冲出、被打光 → 过门 → 门内那组扑上来、被打光 → 继续走。
    /** 开血门、打门前那一组。side 是小队这一侧的区。返回打完的时刻。 */
    const bloodOpen = (door: GuideDoorBlock, group: readonly number[], t: number, side: string): number => {
        const near = mouthOn(door, side),
            back = toward(near, stand(side), Math.min(9, dist(near, stand(side)) * 0.6)),
            face = bearing(back, door.mid);
        if (dist(pos[group[0]!]!, back) > 1.5) {
            group.forEach((p, i) => {
                const [ox, oz] = slot(i, group.length, face, false);
                key(p, t, pos[p]![0], pos[p]![1], 'walk');
                key(p, t + 0.4, back[0] + ox, back[1] + oz, 'guard', deg(face));
            });
            t += 0.4;
        } else setPose(group, t, 'guard', () => deg(face));
        stepFocus.add(door.id);
        if (stepKind === 'go') stepKind = 'bloodDoor';
        openDoor(door, group, t, 'blood');
        const meta = doorZone.get(door.id)?.door?.bloodDoor,
            behind = door.from === side ? door.to : door.from,
            far = mouthOn(door, behind),
            inward = toward(far, stand(behind), 4);
        const surge = Math.min(8, Math.max(3, Math.round(meta?.front ? amountOf(meta.front.amount) : 4)));
        const last = runners(surge, [inward, toward(inward, stand(behind), 4)], back, t + 0.3, 0.8, [far, door.mid, near], group);
        const end = Math.max(t + T.bloodDoor + 0.8 + 1.6, last + 0.4);
        event({kind: 'fight', t, dur: end - t, block: side, at: back});
        setPose(group, end, 'idle');
        for (const p of group) clock[p] = end;
        return end;
    };
    /** 门内那几组：开门那一刻起就在门后区域的里侧（远离门口），等小队过门再扑上来。没有门内敌群时返回空。 */
    const bloodInner = (door: GuideDoorBlock, behind: string, open: number): Foe[] => {
        const meta = doorZone.get(door.id)?.door?.bloodDoor;
        if (!meta?.behind || !has(behind)) return [];
        const total = amountOf(meta.behind.amount) * Math.max(1, meta.behindCount ?? 1),
            count = Math.min(6, Math.max(3, Math.round(total / 2)));
        const far = mouthOn(door, behind),
            deep = stand(behind),
            list: Foe[] = [];
        for (let i = 0; i < count; i++) {
            const along = toward(far, deep, Math.min(16, Math.max(9, dist(far, deep))) + (i % 2) * 3),
                lane = ((i % 3) - 1) * 3.2,
                len = Math.max(0.01, dist(far, along));
            const at = clampInto(behind, [along[0] - ((along[1] - far[1]) / len) * lane, along[1] + ((along[0] - far[0]) / len) * lane]);
            const enemy: PlanScriptEnemy = {id: `blood:${door.id}:${i}`, kind: 'runner', keys: [[round(open), round(at[0]), round(at[1])]]};
            enemies.push(enemy);
            list.push({enemy, at});
        }
        return list;
    };
    /** 门内那组扑向刚过门的小队，被打光。返回打完的时刻。 */
    const fightInner = (inner: readonly Foe[], group: readonly number[], t: number, zone: string): number => {
        const here = squadAt(group, t);
        setPose(group, t, 'guard', p => deg(bearing(pos[p]!, inner[0]!.at)));
        let last = t;
        inner.forEach((foe, i) => {
            const t0 = t + 0.2 + i * 0.16,
                target = toward(here, foe.at, 4.5),
                run = dist(foe.at, target) / T.runner;
            (foe.enemy.keys as [number, number, number][]).push(
                [round(t0), round(foe.at[0]), round(foe.at[1])],
                [round(t0 + run), round(target[0]), round(target[1])]
            );
            const death = Math.min(t0 + run - 0.05, t + 0.7 + i * 0.3);
            kill(foe, death, group[i % group.length]! + 1, 'shot');
            last = Math.max(last, death);
        });
        const end = Math.max(t + 1.2, last + 0.4);
        event({kind: 'fight', t, dur: end - t, block: zone, at: here});
        setPose(group, end, 'idle');
        return end;
    };
    /** 整扇血门（扫描门、警报门同时是血门时扫描完接着演）：开门打门前那组 → 过门 → 打门内那组。返回打完的时刻。 */
    const passBlood = (door: GuideDoorBlock, group: readonly number[], t: number, side: string): number => {
        let end = bloodOpen(door, group, t, side);
        const behind = door.from === side ? door.to : door.from,
            inner = bloodInner(door, behind, end);
        if (!inner.length) return end;
        for (const p of group) clock[p] = end;
        end = travel(group, behind, null);
        for (const p of group) clock[p] = end;
        return fightInner(inner, group, end, behind);
    };

    // ---------- 强敌战 ----------
    // 强敌一眼区别于普通战斗：区块暗红呼吸、头上分段血条随命中一段段掉。它会动：先转向、逼近小队；
    // 母体（巨型母体、超级母体）战中两次生出一串幼体扑向小队；坦克蓄力后朝小队冲撞，被冲的人侧闪。
    // 小队在它一侧散成弧形边打边挪（守住一侧、不全员站桩），击杀时菱形碎裂、冲击波。
    const bossFight = (foe: Foe, name: 'mother' | 'megaMother' | 'tank', zone: string, group: readonly number[], start: number): number => {
        const enemy = foe.enemy as {-readonly [K in keyof PlanScriptEnemy]: PlanScriptEnemy[K]};
        const b0 = foe.at,
            from = bearing(b0, squadAt(group, start)),
            angles = [-0.8, -0.27, 0.27, 0.8],
            R = 12;
        const brood = name === 'mother' || name === 'megaMother',
            tank = name === 'tank';
        // 推到强敌一侧散成弧形站位，枪口对着它（离得远就先跑过去）。
        const spots = group.map((_, i) => clampInto(zone, polar(b0, from + angles[i % 4]!, R)));
        const t0 = start + Math.max(0, Math.max(...group.map((p, i) => dist(pos[p]!, spots[i]!))) / T.run - 0.8);
        let sx = 0,
            sz = 0;
        for (const p of spots) {
            sx += p[0] / spots.length;
            sz += p[1] / spots.length;
        }
        const squad: PlanPoint = [sx, sz];
        group.forEach((p, i) => {
            key(p, start, pos[p]![0], pos[p]![1], 'walk');
            key(p, t0 + 0.8, spots[i]![0], spots[i]![1], 'guard', deg(bearing(spots[i]!, b0)));
        });
        const dur = T.bossFight,
            end = t0 + dur;
        // 强敌：转身逼近 4 m，停下；坦克在中段冲撞一次再退回。
        const step1 = clampInto(zone, toward(b0, squad, 4), 2);
        const path: [number, number, number][] = [
            [round(t0 + 0.5), round(b0[0]), round(b0[1])],
            [round(t0 + 1.6), round(step1[0]), round(step1[1])]
        ];
        let dodger = -1;
        if (tank) {
            dodger = group[1 % group.length]!;
            const hitAt = spots[1 % group.length]!,
                lunge = clampInto(zone, toward(hitAt, step1, 2.5), 2);
            path.push(
                [round(t0 + 2.3), round(step1[0]), round(step1[1])],
                [round(t0 + 2.65), round(lunge[0]), round(lunge[1])],
                [round(t0 + 3.4), round(step1[0]), round(step1[1])]
            );
        } else path.push([round(t0 + 3), round(step1[0] + Math.sin(from + 1.57) * 2), round(step1[1] + Math.cos(from + 1.57) * 2)]);
        enemy.keys = [...enemy.keys.filter(k => k[0] < t0), ...path];
        // 小队边打边挪：每人沿弧线挪一段再停住（坦克冲来时被冲的那人侧闪）。
        group.forEach((p, i) => {
            const side = i % 2 ? 1 : -1,
                move = polar(b0, from + angles[i % 4]! + side * 0.32, R),
                dodge = p === dodger;
            const a = clampInto(zone, move);
            if (dodge) {
                const out = clampInto(zone, polar(b0, from + angles[i % 4]! - side * 0.55, R + 1.5));
                key(p, t0 + 2.2, spots[i]![0], spots[i]![1], 'guard', deg(bearing(spots[i]!, b0)));
                key(p, t0 + 2.55, out[0], out[1], 'run');
                key(p, t0 + 2.8, out[0], out[1], 'guard', deg(bearing(out, b0)));
            } else {
                key(p, t0 + 1.4 + i * 0.15, spots[i]![0], spots[i]![1], 'run');
                key(p, t0 + 2.6 + i * 0.15, a[0], a[1], 'guard', deg(bearing(a, b0)));
            }
        });
        // 生幼体：两串从强敌身上冲向小队，半路被打掉。
        if (brood)
            for (const at of [t0 + 1.5, t0 + 3]) {
                const origin = at < t0 + 1.6 ? b0 : step1;
                runners(name === 'megaMother' ? 4 : 3, [origin], squad, at, 0.6, undefined, group);
            }
        const hits = Array.from({length: 10}, (_, i) => round(t0 + 1 + (i * (dur - 1.4)) / 9)),
            death = round(hits.at(-1)! + 0.25);
        enemy.hits = hits;
        kill(foe, death, group[0]! + 1, 'shot');
        event({kind: 'boss', t: t0, dur: death - t0, block: zone, at: b0, enemy: enemy.id});
        if (brood) event({kind: 'fight', t: t0 + 1.4, dur: Math.max(0.5, end - t0 - 1.4), block: zone, at: step1});
        const after = death + 0.6;
        setPose(group, after, 'idle');
        return after;
    };
    /** 事件刷出的强敌（type 是站内中文名）：从刷怪方向出现在小队所在区里，带官方名字。 */
    let spawnedBosses = 0;
    const spawnBoss = (type: string, zone: string, origin: PlanPoint, at: number): Foe => {
        const p = clampInto(zone, origin, 3),
            enemy: PlanScriptEnemy = {id: `boss:spawn:${spawnedBosses++}`, kind: 'boss', name: enemyName(type), keys: [[round(at), round(p[0]), round(p[1])]]};
        enemies.push(enemy);
        return {enemy, at: p};
    };

    // ---------- 持续警报：边走边打 ----------
    /** 画布坐标点所在的区。 */
    const canvasZone = (point: Point): string | undefined =>
        model.zones.find(frame => point.x >= frame.x && point.x <= frame.x + frame.width && point.y >= frame.y && point.y <= frame.y + frame.height)?.zone
            .address;
    /** 动作给的来怪方向（画布坐标）→ 方块图上的点；画不出来时用区里离小队最远的角。 */
    const spawnOrigins = (act: Act, zone: string, from: PlanPoint): PlanPoint[] => {
        const list = act.spawns.flatMap(point => {
            const z = canvasZone(point);
            return z && has(z) ? [fromCanvas(z, point)] : [];
        });
        return list.length ? list.slice(0, 2).map(p => (dist(p, from) > 22 ? toward(from, p, 22) : p)) : farCorners(zone, from);
    };
    /** 来怪点（可能不止一个）相对 from 的总体方向上的一点；两头来怪互相抵消时取第一个。 */
    const approachPoint = (from: PlanPoint, origins: readonly PlanPoint[]): PlanPoint => {
        let ux = 0,
            uz = 0,
            far = 0;
        for (const o of origins) {
            const d = dist(from, o) || 1;
            ux += (o[0] - from[0]) / d;
            uz += (o[1] - from[1]) / d;
            far = Math.max(far, d);
        }
        const len = Math.hypot(ux, uz);
        return len < 0.3 * origins.length ? origins[0]! : [from[0] + (ux / len) * far, from[1] + (uz / len) * far];
    };
    /**
     * 从 from 到 to，敌人一只一只追着小队来：每只从小队身后（来路方向）、同一个区里冒出来，扑向小队，在几米外被最近的人打掉。
     * 小队不停下来等，走到哪打到哪；停在原地做事时敌人照样来。
     */
    let chaserCount = 0;
    const runChase = (group: readonly number[], from: number, to: number) => {
        if (to - from < 1.2) return;
        const zones = new Set<string>();
        // 这一步里已经在打的时段（警报扫描、血门、强敌战）不再叠追兵。
        const busy = events.filter(e => e.step === currentStep && (e.kind === 'fight' || e.kind === 'boss')).map(e => [e.t, e.t + e.dur] as const);
        for (let ta = from + 0.4; ta < to - 0.9; ta += T.chaseEvery) {
            if (busy.some(([a, b]) => ta + 1.4 >= a && ta <= b)) continue;
            // 每只追着一名在场的队员（小队分头、有人传送或撤离时只追看得见的人），由离它最近的在场队员打掉。
            const td = ta + 1 + hash(chaserCount, 5) * 0.4,
                present = group.filter(p => !hiddenAt(p, ta) && !hiddenAt(p, td));
            if (!present.length) continue;
            const chased = present[chaserCount % present.length]!,
                S = posAt(chased, td),
                before = posAt(chased, Math.max(from, ta - 1.2)),
                zone = zoneAtPoint(S);
            zones.add(zone);
            let dx = S[0] - before[0],
                dz = S[1] - before[1],
                len = Math.hypot(dx, dz);
            if (len < 1) {
                const c = farCorners(zone, S)[chaserCount % 2]!;
                dx = S[0] - c[0];
                dz = S[1] - c[1];
                len = Math.hypot(dx, dz) || 1;
            }
            const lateral = ((chaserCount % 3) - 1) * 4,
                raw: PlanPoint = [S[0] - (dx / len) * 15 - (dz / len) * lateral, S[1] - (dz / len) * 15 + (dx / len) * lateral];
            const start = clampInto(zone, raw),
                end = toward(S, start, Math.min(4.5, dist(S, start) * 0.5));
            let shooter = chased,
                best = Infinity;
            for (const p of present) {
                const at = posAt(p, td),
                    d = dist(at, end);
                if (d < best && zoneAtPoint(at) === zone) {
                    best = d;
                    shooter = p;
                }
            }
            enemies.push({
                id: `chaser:${chaserCount++}`,
                kind: 'runner',
                keys: [
                    [round(ta), round(start[0]), round(start[1])],
                    [round(td + 0.05), round(end[0]), round(end[1])]
                ],
                death: {t: round(td), by: shooter + 1, how: 'shot'}
            });
        }
        if (!zones.size) return;
        const at = squadAt(group, from);
        event({kind: 'fight', t: from, dur: to - from, block: zoneAtPoint(at), at});
        event({kind: 'alarm', t: from, dur: to - from, blocks: [...zones], waves: 1, endless: true});
    };

    /**
     * 小队（team）从 from 出发，近战解决一批敌人（触手与睡着的群，与别的敌人一样）：每个目标交给最先能下手的队员，
     * 他以正常速度走过去、下手，再接着去下一个目标；其余队员同时去别的目标，谁也不为谁站着等。
     * 触手只多一条规矩：它伸出触手时不进探测圈，在圈外等它收回再上前一锤。返回结束时刻与结束位置。
     */
    const meleeHunt = (
        team: readonly number[],
        scouts: readonly Foe[],
        sleepers: readonly Foe[],
        start: number,
        from: PlanPoint
    ): {end: number; where: PlanPoint} => {
        const byDistance = (a: Foe, b: Foe) => dist(a.at, from) - dist(b.at, from);
        const order = [...[...scouts].sort(byDistance), ...[...sleepers].sort(byDistance)];
        const next = team.map(() => start),
            deaths = new Map<Foe, number>();
        for (const q of team) key(q, start, pos[q]![0], pos[q]![1], 'walk');
        interface Plan {
            death: number;
            commit: () => void;
        }
        const spot = {x: 0, y: 0};
        /** 队员的位置 me(u) 在 [from,to] 里有没有撞上这只活着的触手伸出的范围（只看开始时刻早于 before 的那几次）。 */
        const touches = (scout: Foe, me: (u: number) => PlanPoint, from: number, to: number, before = Infinity): boolean => {
            const reach = scout.enemy.feelerReach ?? 5,
                gone = deaths.get(scout) ?? Infinity;
            for (const [t, d] of scout.enemy.feelers ?? []) {
                if (t >= before || t > to || t >= gone) break;
                for (let u = Math.max(t, from); u < Math.min(t + d, to, gone); u += 0.1) {
                    const at = me(u);
                    if (scout.enemy.patrol) patrolPoint(scout.enemy, u, spot);
                    else {
                        spot.x = scout.at[0];
                        spot.y = scout.at[1];
                    }
                    if (Math.hypot(at[0] - spot.x, at[1] - spot.y) < reach + 0.5) return true;
                }
            }
            return false;
        };
        /** 沿 at→to 在 depart 时刻出发、速度 speed，到了以后一直站到 until。 */
        const along =
            (at: PlanPoint, to: PlanPoint, depart: number, speed: number) =>
            (u: number): PlanPoint => {
                const length = dist(at, to);
                if (u <= depart || length < 0.01) return at;
                const k = Math.min(1, ((u - depart) * speed) / length);
                return [at[0] + (to[0] - at[0]) * k, at[1] + (to[1] - at[1]) * k];
            };
        /** 睡着的敌人：远处正常走，最后 8 m 潜行。路上与站位撞上活着的触手的范围时晚一点出发（它们总会先被解决）。 */
        const sleeperPlan = (i: number, foe: Foe, index: number): Plan => {
            const q = team[i]!,
                at = pos[q]!,
                standAt = toward(foe.at, at, 1.3),
                gap = dist(at, standAt),
                sneakLen = Math.min(8, gap),
                pre = toward(standAt, at, sneakLen);
            const walkT = (gap - sneakLen) / T.run,
                travel = walkT + sneakLen / T.sneak;
            let depart = next[i]!,
                arrive = depart + travel,
                death = 0;
            for (;;) {
                arrive = depart + travel;
                death = Math.max(arrive + 0.45, start + T.sleeperFirst + T.sleeperEach * index);
                const walk = along(at, pre, depart, T.run),
                    sneak = along(pre, standAt, depart + walkT, T.sneak);
                const me = (u: number): PlanPoint => (u < depart + walkT ? walk(u) : sneak(u));
                if (!scouts.some(scout => touches(scout, me, next[i]!, death + 0.25)) || depart > start + 120) break;
                depart += 0.5;
            }
            return {
                death,
                commit: () => {
                    key(q, depart, at[0], at[1], 'walk');
                    if (walkT > 0.05) key(q, depart + walkT, pre[0], pre[1], 'sneak');
                    key(q, arrive, standAt[0], standAt[1], 'sneak');
                    key(q, death + 0.25, standAt[0], standAt[1], 'sneak');
                    kill(foe, death, q + 1, 'melee');
                    next[i] = death + 0.25;
                }
            };
        };
        /** 触手：正常速度走到圈外，等它收回触手，走上去一锤。路上、等待时都不进它（和别的活着的触手）伸出的范围。 */
        const scoutPlan = (i: number, foe: Foe): Plan | null => {
            const q = team[i]!,
                at = pos[q]!,
                enemy = foe.enemy as {-readonly [K in keyof PlanScriptEnemy]: PlanScriptEnemy[K]},
                reach = enemy.feelerReach ?? 5,
                patrol = enemy.patrol,
                all = enemy.feelers ?? [];
            const placeAt = (t: number): PlanPoint => {
                const out = {x: 0, y: 0};
                if (patrol) patrolPoint({...enemy, patrol: {...patrol, until: t}}, t, out);
                else {
                    out.x = foe.at[0];
                    out.y = foe.at[1];
                }
                return [out.x, out.y];
            };
            const others = scouts.filter(other => other !== foe);
            for (let delay = 0; delay <= 30; delay += 0.5) {
                const depart = next[i]! + delay;
                for (const [fs, dur] of all) {
                    const fe = fs + dur;
                    if (fe < depart + 0.3) continue;
                    if (fs > depart + 60) break;
                    const target = placeAt(fs),
                        wait = toward(target, at, reach + 1),
                        travel = dist(at, wait) / T.run,
                        arrive = depart + travel;
                    if (fe < arrive) continue;
                    const go = Math.max(fe + 0.15, arrive),
                        strike = toward(target, wait, 1.4),
                        hit = go + Math.max(0.3, dist(wait, strike) / T.run),
                        death = hit + 0.45;
                    const walking = along(at, wait, depart, T.run),
                        me = (u: number): PlanPoint => (u >= go ? strike : walking(u));
                    if (others.some(other => touches(other, me, next[i]!, death + 0.3)) || touches(foe, me, next[i]!, arrive, fs)) continue;
                    return {
                        death,
                        commit: () => {
                            enemy.feelers = all.filter(([t]) => t <= fs);
                            if (patrol) enemy.patrol = {...patrol, until: round(fe)};
                            key(q, depart, at[0], at[1], 'walk');
                            key(q, arrive, wait[0], wait[1], 'walk');
                            key(q, go, wait[0], wait[1], 'guard', deg(bearing(wait, target)));
                            key(q, hit, strike[0], strike[1], 'walk');
                            key(q, death + 0.3, strike[0], strike[1], 'idle');
                            kill(foe, death, q + 1, 'melee');
                            next[i] = death + 0.3;
                        }
                    };
                }
            }
            return null;
        };
        order.forEach((foe, index) => {
            const isScout = foe.enemy.kind === 'scout';
            let best: Plan | null = null;
            team.forEach((_, i) => {
                const plan = isScout ? scoutPlan(i, foe) : sleeperPlan(i, foe, index - scouts.length);
                if (plan && (!best || plan.death < best.death)) best = plan;
            });
            if (!best) throw new Error(`触手 ${foe.enemy.id} 排不进任何一次伸出触手的间隙`);
            const chosen = best as Plan;
            chosen.commit();
            deaths.set(foe, chosen.death);
        });
        // 先下手完的队员不能停在还活着的触手够得着的地方：往来路退到够不着的地方等。
        const lastDeath = Math.max(...deaths.values(), start);
        team.forEach((q, i) => {
            const at = pos[q]!;
            if (next[i]! >= lastDeath || !scouts.some(scout => touches(scout, () => at, next[i]!, lastDeath))) return;
            for (let back = 3; back <= 60; back += 3) {
                const safe = toward(at, from, Math.min(back, dist(at, from))),
                    walk = along(at, safe, next[i]!, T.run);
                if (scouts.some(scout => touches(scout, walk, next[i]!, lastDeath))) continue;
                key(q, next[i]!, at[0], at[1], 'walk');
                key(q, next[i]! + dist(at, safe) / T.run, safe[0], safe[1], 'idle');
                next[i] = next[i]! + dist(at, safe) / T.run;
                return;
            }
        });
        const end = Math.max(...next) + 0.2;
        for (const q of team) key(q, end, pos[q]![0], pos[q]![1], 'idle');
        return {end, where: squadAt(team, end)};
    };

    // ---------- 区内清敌 ----------
    /** scoutsOnly：只近战解决区里还活着的触手（路线要经过它们的探测圈时先解决），区不算清完。 */
    const clearZone = (zone: string, players: readonly number[], start: number, loud = false, scoutsOnly = false): number => {
        if (!scoutsOnly) {
            if (cleared.has(zone)) return start;
            cleared.add(zone);
        }
        const all = foes.get(zone);
        if (!all) return start;
        const found: ZoneFoes = {
            scouts: all.scouts.filter(foe => !foe.enemy.death),
            sleepers: scoutsOnly ? [] : all.sleepers,
            chargers: scoutsOnly ? [] : all.chargers,
            bosses: scoutsOnly ? [] : all.bosses
        };
        if (!found.scouts.length && !found.sleepers.length && !found.chargers.length && !found.bosses.length) return start;
        // 持续警报中、或强敌已经惊醒（loud）：区里已经被惊动，不再潜行、不用锤子，触手和睡着的群一律直接开枪清掉。
        const list: ZoneFoes =
            chase || loud
                ? {scouts: [], sleepers: [], chargers: [...found.scouts, ...found.sleepers, ...found.chargers], bosses: found.bosses}
                : {scouts: [...found.scouts], sleepers: [...found.sleepers], chargers: [...found.chargers], bosses: found.bosses};
        let time = start;
        const here = pos[players[0]!]!;
        event({kind: 'spot', t: time, dur: T.spot, block: zone, at: here});
        setPose(players, time, 'idle');
        time += T.spot;
        let where = here;
        // 触手和睡着的群一样近战解决，不为触手另排一套潜行：见 meleeHunt。
        const hunted = [...list.scouts, ...list.sleepers];
        if (hunted.length) {
            const run = meleeHunt(players, list.scouts, list.sleepers, time, where);
            time = run.end;
            where = run.where;
        }
        if (list.chargers.length) {
            // 醒着的敌人（持续警报中也包括触手与睡着的群）：小队先推到离最近那只 16 m 左右，站定开火；每只冲到射程内才倒下。
            const here0 = squadAt(players, time),
                nearest = [...list.chargers].sort((a, b) => dist(a.at, here0) - dist(b.at, here0))[0]!.at;
            // 散开的人（潜行、守门）先收拢到一起。
            if (dist(here0, nearest) > 18 || players.some(q => dist(pos[q]!, here0) > 6)) {
                const spot = dist(here0, nearest) > 18 ? clampInto(zone, toward(nearest, here0, 16)) : here0,
                    arrive = time + Math.max(0.3, Math.max(...players.map(q => dist(pos[q]!, spot))) / T.run);
                players.forEach((q, i) => {
                    const [ox, oz] = slot(i, players.length, bearing(here0, spot), false);
                    key(q, time, pos[q]![0], pos[q]![1], chase ? 'run' : 'walk');
                    key(q, arrive, spot[0] + ox, spot[1] + oz, 'idle');
                });
                time = arrive;
                where = spot;
            }
            const pack = nearest,
                fightStart = time,
                here = squadAt(players, time);
            setPose(players, time, 'guard', p => deg(bearing(pos[p]!, pack)));
            let last = time;
            list.chargers.forEach((foe, index) => {
                // 巡逻的触手被惊动后不再巡逻：从这一刻的位置冲过来。
                const enemy = foe.enemy as {-readonly [K in keyof PlanScriptEnemy]: PlanScriptEnemy[K]};
                let start = foe.at;
                if (enemy.patrol) {
                    const at = {x: 0, y: 0};
                    patrolPoint(enemy, time, at);
                    start = [at.x, at.y];
                    enemy.keys = [[enemy.keys[0]?.[0] ?? 0, round(start[0]), round(start[1])]];
                    delete enemy.patrol;
                }
                // 冲过来的敌人不再伸触手。
                delete enemy.feelers;
                const target = toward(here, start, 3.5),
                    t0 = time + 0.15 + index * 0.1,
                    run = dist(start, target) / T.runner,
                    inRange = t0 + Math.max(0, dist(start, here) - 20) / T.runner;
                (enemy.keys as [number, number, number][]).push(
                    [round(t0), round(start[0]), round(start[1])],
                    [round(t0 + run), round(target[0]), round(target[1])]
                );
                const death = Math.min(t0 + run - 0.05, Math.max(inRange, time + 0.6 + index * 0.28));
                kill(foe, death, players[index % players.length]! + 1, 'shot');
                last = Math.max(last, death);
            });
            time = Math.max(time + 1.2, last + 0.4);
            event({kind: 'fight', t: fightStart, dur: time - fightStart, block: zone, at: pack});
            setPose(players, time, 'idle');
        }
        if (!scoutsOnly) time = fightBosses(zone, players, time);
        return time;
    };
    /** 活着的触手：这一段直线（a→b）进了它们的探测圈（巡逻路线加触手半径，再留一圈队形的宽度）。 */
    const scoutsInTheWay = (zone: string, a: PlanPoint, b: PlanPoint): boolean => {
        if (cleared.has(zone) || chase) return false;
        const alive = (foes.get(zone)?.scouts ?? []).filter(foe => !foe.enemy.death);
        return alive.length > 0 && scoutGap(a, b, alive) < SCOUT_PASS;
    };
    /** 区里还活着的强敌：一只一只打。 */
    const fightBosses = (zone: string, players: readonly number[], start: number): number => {
        let time = start;
        for (const {foe, style} of foes.get(zone)?.bosses ?? []) if (!foe.enemy.death) time = bossFight(foe, style, zone, players, time);
        return time;
    };

    /** 一人在终端前操作，其余的人围着他朝外站岗（敌人从哪边来就挡哪边）。 */
    const defendAround = (group: readonly number[], operator: number, spot: PlanPoint, t: number) => {
        const guards = group.filter(p => p !== operator);
        guards.forEach((p, k) => {
            const angle = Math.PI / 4 + (k * Math.PI * 2) / guards.length,
                at = polar(spot, angle, 6);
            key(p, t, pos[p]![0], pos[p]![1], 'walk');
            key(p, t + Math.max(0.4, dist(pos[p]!, at) / T.run), at[0], at[1], 'guard', deg(angle));
        });
    };
    /**
     * 运行时随机的验证终端：数据只有候选区。限时连接的验证终端在本轮守点区之一，上行验证词在读码区之一；
     * 候选不足两个区就不是随机，返回空。不写具体位置。
     */
    const verifyCandidates = (act: Act): {zones: string[]; kind: 'verify' | 'word'} | null => {
        const round = act.nativeRound;
        if (!round) return null;
        const native = layout.objectiveRounds?.find(entry => entry.target === round.source),
            entry = native?.rounds[round.round - 1];
        if (!native || !entry || entry.zoneSelection !== 'runtime') return null;
        const kind = native.type === 'TimedTerminalSequence' ? 'verify' : native.type === 'TerminalUplink' ? 'word' : null;
        if (!kind) return null;
        const zones = [...new Set(kind === 'verify' ? entry.guardZones : entry.codeZones)].filter(has);
        return zones.length > 1 ? {zones, kind} : null;
    };
    /** 同一轮的候选区只高亮、只跑一趟。 */
    const verifyTrips = new Set<string>();
    /** 一步里某个动作发生在哪扇门：动作自己写的门，或这一步打开的、在动作所在区一侧的门。 */
    const doorOf = (act: Act, step: MapStep): GuideDoorBlock | undefined => {
        if (act.door && doorBlocks.has(act.door)) return doorBlocks.get(act.door);
        const candidates = [
            ...step.motion.doorChanges.map(change => change.door),
            ...step.targets.filter(target => target.kind === 'door').map(target => target.address)
        ];
        const near = candidates.flatMap(id => {
            const door = doorBlocks.get(id);
            return door && !opened.has(id) && (door.from === act.zone || door.to === act.zone) ? [door] : [];
        });
        // 血门动作找血门，扫描动作找带扫描的门；都没有再取第一扇。
        const fits = (door: GuideDoorBlock) => {
            const meta = doorZone.get(door.id)?.door;
            return act.kind === 'blood' ? !!meta?.bloodDoor : act.kind === 'scan' ? !!meta?.scan : true;
        };
        if (act.kind === 'blood')
            return (
                near.find(fits) ?? [...doorBlocks.values()].find(door => !opened.has(door.id) && (door.from === act.zone || door.to === act.zone) && fits(door))
            );
        return near.find(fits) ?? near[0];
    };
    const mouthOn = (door: GuideDoorBlock, zone: string) => (door.to === zone ? door.mouthTo : door.mouthFrom);

    // ---------- 落地 ----------
    const landing = terrain.points.find(row => row.kind === 'elevatorLanding' && row.zoneId && has(row.zoneId));
    const startZone = has(layout.start) ? layout.start : (landing?.zoneId ?? [...boxes.keys()][0]!);
    const landAt = landing?.zoneId ? fromWorld(landing.zoneId, landing.position) : stand(startZone);
    // 队员站在入口标签下方一点，不压住「入口」字样。
    // 区中心离落点太近时往画面下方（z 减小）站开 8 m，入口牌始终露在外面。
    const muster: PlanPoint = dist(landAt, stand(startZone)) >= 8 ? toward(landAt, stand(startZone), 8) : [landAt[0], landAt[1] - 8];
    for (let p = 0; p < 4; p++) {
        const [ox, oz] = slot(p, 4, 0, false);
        keys[p]!.push([0, round(muster[0] + ox), round(muster[1] + oz), 'idle']);
        pos[p] = [muster[0] + ox, muster[1] + oz];
        zoneOf[p] = startZone;
    }
    order.set(startZone, 1);

    // 撤离点：出口在 exit-geo 的撤离物件；电梯撤离回落点。
    const extraction = layout.extraction;
    const exitObject = extraction?.kind === 'exit-geo' ? terrain.objects.find(row => row.kind === 'extraction' && row.zoneId === extraction.zone) : undefined;
    const exitScan = terrain.points.find(row => row.kind === 'extractionScan' && row.zoneId && has(row.zoneId));
    const exitAt: {zone: string; at: PlanPoint} | null =
        exitObject?.zoneId && has(exitObject.zoneId)
            ? {zone: exitObject.zoneId, at: fromWorld(exitObject.zoneId, exitObject.position)}
            : exitScan?.zoneId
              ? {zone: exitScan.zoneId, at: fromWorld(exitScan.zoneId, exitScan.position)}
              : extraction && has(extraction.zone)
                ? {zone: extraction.zone, at: extraction.zone === startZone ? landAt : stand(extraction.zone)}
                : null;
    const sameSpot = !!exitAt && exitAt.zone === startZone && dist(exitAt.at, landAt) < 8;
    /** 方块图是示意：贴在入口、撤离牌上的终端与装置往外挪到 8 m，牌子上的字不被图标压住。 */
    const clearOfChips = (point: PlanPoint): PlanPoint => {
        for (const chip of [landAt, ...(exitAt ? [exitAt.at] : [])]) {
            const d = dist(point, chip);
            if (d < 8) return d < 0.01 ? [chip[0], chip[1] - 8] : toward(chip, point, 8);
        }
        return point;
    };

    /** 队员去拿物品（钥匙卡、电池……）：走到物品处拿起；物品在别的区就沿门走过去。返回最后一件拿到的时刻。 */
    const pickUp = (ids: readonly string[], group: readonly number[], t: number, step: MapStep, zone: string): number => {
        let end = t;
        ids.forEach((id, index) => {
            const carry = carryById.get(id);
            if (!carry) return;
            const spots = itemSpots.get(id),
                first = carry.keys[0]!;
            let item: PlanPoint = first[1] === 'at' ? [first[2], first[3]] : stand(zone);
            const carrier = step.motion.carries.find(entry => entry.id === id)?.carrier;
            let p = carrier !== undefined ? carrier - 1 : group[index % group.length]!,
                spot: {chip: string; at: PlanPoint} | undefined;
            const where = zoneAtPoint(item);
            const hostile = foes.get(where),
                live = !!hostile && !cleared.has(where) && has(where);
            // 任务物品：路过的人顺手拿——离物品最近（加上手头的活要多久）的那个人去，物品有几个候选位置就拿最近的那一个；两件大件不压在同一个人身上。
            // 区里只有睡着的群、触手时不为一件物品清场：潜行过去拿；触手的探测圈不能进（路线与物品都在圈外），没有这样的拿法才先清掉。
            const quiet = !!spots && live && !hostile!.chargers.length && !hostile!.bosses.length,
                watchers = quiet ? hostile!.scouts.filter(foe => !foe.enemy.death) : [];
            const choose = (safeOnly: boolean): boolean => {
                const open = spots!.filter(row => !usedSpots.has(row.chip)),
                    pool = open.length ? open : spots!,
                    heavy = !!carry.heavy;
                const options = pool.length ? pool : [{chip: '', at: item}];
                let best = Infinity;
                for (const q of group)
                    for (const row of options) {
                        if (safeOnly && scoutGap(pos[q]!, row.at, watchers) < SCOUT_MARGIN) continue;
                        const cost =
                            dist(pos[q]!, row.at) +
                            Math.max(0, clock[q]! - t) * T.run +
                            (heavy &&
                            [...carryById.values()].some(other => other.heavy && other.keys.at(-1)?.[1] === 'player' && other.keys.at(-1)![2] === q + 1)
                                ? 1000
                                : 0);
                        if (cost < best) {
                            best = cost;
                            p = q;
                            spot = row;
                        }
                    }
                return best < Infinity;
            };
            let chosen = !!spots && choose(watchers.length > 0);
            // 物品所在的区还有没清的敌人（触手、睡着的群）：先全队过去清掉，再去拿。
            if (live && !(quiet && chosen)) {
                for (const q of group) clock[q] = Math.max(clock[q]!, t);
                if (zoneOf[group[0]!] !== where) travel(group, where, null);
                t = clearZone(where, group, Math.max(...group.map(q => clock[q]!)));
                for (const q of group) clock[q] = t;
                if (spots) chosen = choose(false);
            }
            const sneaking = quiet && chosen && !cleared.has(where);
            if (chosen && spot?.chip) {
                usedSpots.add(spot.chip);
                item = spot.at;
                carry.keys[0] = [0, 'at', item[0], item[1]];
            }
            let arrive: number;
            const from = pos[p]!,
                back = sneaking && watchers.length > 0 && where === zoneOf[p];
            if (where !== zoneOf[p] && has(where)) {
                clock[p] = Math.max(clock[p]!, t);
                arrive = travel([p], where, item, sneaking ? 'sneak' : 'walk');
            } else {
                const go = Math.max(t, clock[p]!) + 0.3,
                    speed = sneaking ? T.sneak * 2 : T.run;
                arrive = go + Math.max(0.3, dist(from, item) / speed);
                key(p, go, from[0], from[1], sneaking ? 'sneak' : 'walk');
                key(p, arrive, item[0], item[1], 'idle');
                addRoute([p], go, arrive, [from, item]);
            }
            takeCarry(id, arrive + T.item * 0.5, p);
            stepFocus.add(pairIcon.get(id) ?? id);
            if (spots) {
                // 拿走以后地上的图钉淡成空心印子；这一批都拿齐了，同一件东西的其余候选位置一并收起。
                const done = itemBatch.get(id)!.every(isHeld);
                for (const row of done ? spots : spot?.chip ? [spot] : []) {
                    marks.push([round(arrive + T.item * 0.5), 'objective:' + row.chip]);
                }
                if (spot?.chip) stepFocus.add('objective:' + spot.chip);
            }
            let free = arrive + T.item;
            // 触手还在场：原路潜行退回出发的地方（来时的线段在探测圈外，回去的线也一定在圈外）。
            if (back) {
                const home = free + Math.max(0.3, dist(item, from) / (T.sneak * 2));
                key(p, free, item[0], item[1], 'sneak');
                key(p, home, from[0], from[1], 'idle');
                addRoute([p], free, home, [item, from]);
                free = home;
            }
            end = Math.max(end, free);
            clock[p] = free;
        });
        return end;
    };
    // 先查后拿：搜到的物品若这一步或下一步还有 PING / QUERY 终端指令，拿取挪到那条指令之后（终端查位置 → 去拿 → 用）。
    const pingFor = new Map<Act, string[]>(),
        deferred = new Set<string>();
    const isLookup = (act: Act, step: MapStep) =>
        act.kind === 'terminal' && /\b(PING|QUERY)\b/i.test(act.command ?? step.commands.map(command => command.text).join(' '));
    steps.forEach((step, index) =>
        step.motion.acts.forEach((act, at) => {
            if (act.kind !== 'search' && act.kind !== 'pick-up' && act.kind !== 'collect') return;
            const ids = foundOf(act).filter(id => carryById.has(id));
            if (!ids.length) return;
            const next = steps[index + 1];
            const later: [Act, MapStep][] = [
                ...step.motion.acts.slice(at + 1).map(row => [row, step] as [Act, MapStep]),
                ...(next ? next.motion.acts.map(row => [row, next] as [Act, MapStep]) : [])
            ];
            // 配对物品等第一条查询；任务物品只等本区的终端查询（别的区终端查的是别的物品，拿完再回头不合理）。
            for (const id of ids) {
                const own = itemSpots.has(id),
                    at2 = later.findIndex(([row, owner]) => isLookup(row, owner) && (!own || row.zone === act.zone));
                if (at2 < 0) continue;
                const lookup = later[at2]![0];
                // 物品在查之前就要用（去它开的那扇门）的，不挪：先拿先用。
                const pair = carryPair.get(id),
                    door = pair ? doorBlocks.get(pair.door) : undefined;
                if (
                    door &&
                    later
                        .slice(0, at2)
                        .some(
                            ([row]) =>
                                row.door === door.id ||
                                row.zone === doorZone.get(door.id)?.address ||
                                ((row.kind === 'scan' || row.kind === 'blood') && (row.zone === door.from || row.zone === door.to))
                        )
                )
                    continue;
                pingFor.set(lookup, [...(pingFor.get(lookup) ?? []), id]);
                deferred.add(id);
            }
        })
    );
    /** 原生波次的反应：动作第一次带出的波次，刷出强敌就打强敌战，持续波次就转成边走边打，其余打一波。 */
    let waveBosses = new Set<string>();
    const reactToWaves = (act: Act, group: readonly number[]) => {
        const fresh = act.waves.filter(id => !seenWaves.has(id));
        for (const id of act.waves) seenWaves.add(id);
        // 强敌只在它第一次出现在波次敌人里的那个动作演（之后的动作还带着同一波，不再重打）。
        const named = new Set(act.enemies.filter(name => BOSS[name])),
            bosses = fresh.length ? [...named].filter(name => !waveBosses.has(name)) : [];
        if (act.waves.length) waveBosses = named;
        if (!fresh.length) return;
        // 警报扫描、血门、守点自己演来怪；落地增援在 entry 里转成边走边打。只有刷出的强敌要另打。
        if (
            !bosses.length &&
            (act.kind === 'entry' ||
                (act.kind === 'scan' && !!act.scan?.alarm) ||
                act.kind === 'blood' ||
                act.kind === 'alarm' ||
                act.kind === 'hold' ||
                act.kind === 'ambush')
        )
            return;
        const zone = zoneOf[group[0]!]!,
            t = Math.max(entryEnd, ...group.map(p => clock[p]!)),
            here = squadAt(group, t);
        if (bosses.length) {
            let end = t;
            for (const type of bosses) {
                const origin = spawnOrigins(act, zone, here)[0]!,
                    foe = spawnBoss(type, zone, origin, end);
                event({kind: 'spawn', t: end, dur: 1.2, at: foe.at, toward: here});
                end = bossFight(foe, BOSS[type]!, zone, group, end + 0.8);
            }
            for (const p of group) clock[p] = end;
            return;
        }
        if (act.unending) {
            if (!chase) chase = {from: t};
            return;
        }
        const origins = spawnOrigins(act, zone, here);
        for (const o of origins) event({kind: 'spawn', t, dur: 2.4, at: o, toward: here});
        setPose(group, t, 'guard', p => deg(bearing(pos[p]!, origins[0]!)));
        const last = runners(4, origins, here, t + 0.3, 1.8, undefined, group),
            end = Math.max(t + 2.4, last + 0.4);
        event({kind: 'fight', t, dur: end - t, block: zone, at: here});
        setPose(group, end, 'idle');
        for (const p of group) clock[p] = end;
    };

    // ---------- 镜头取景 ----------
    /** 区的相邻区（有门相连）。 */
    const neighbours = new Map<string, Set<string>>();
    for (const door of doorBlocks.values())
        for (const [a, b] of [
            [door.from, door.to],
            [door.to, door.from]
        ] as const) {
            if (!neighbours.has(a)) neighbours.set(a, new Set());
            neighbours.get(a)!.add(b);
        }
    /** 框住这些区和这些点（四周留 6 m，最小 FRAME_MIN）：[x, z, 宽, 高]。 */
    const frameAround = (zones: Iterable<string>, points: readonly PlanPoint[]): [number, number, number, number] | null => {
        let x0 = Infinity,
            z0 = Infinity,
            x1 = -Infinity,
            z1 = -Infinity;
        const grow = (x: number, z: number) => {
            x0 = Math.min(x0, x);
            z0 = Math.min(z0, z);
            x1 = Math.max(x1, x);
            z1 = Math.max(z1, z);
        };
        for (const id of zones) {
            const b = boxes.get(id);
            if (b) {
                grow(b.cx - b.w / 2, b.cz - b.h / 2);
                grow(b.cx + b.w / 2, b.cz + b.h / 2);
            }
        }
        for (const p of points) grow(p[0], p[1]);
        if (!Number.isFinite(x0)) return null;
        const w = Math.max(FRAME_MIN[0], x1 - x0 + 12),
            h = Math.max(FRAME_MIN[1], z1 - z0 + 12),
            cx = (x0 + x1) / 2,
            cz = (z0 + z1) / 2;
        return [round(cx - w / 2), round(cz - h / 2), round(w), round(h)];
    };

    const terminalsUsed = new Map<string, {zone: string; at: PlanPoint}>();
    const objectivesUsed = new Map<string, {zone: string; at: PlanPoint; glyph: string; label: string}>();

    // ---------- 逐步编排 ----------
    let time = 0;
    for (const step of steps) {
        const t0 = time;
        currentStep = step.key;
        stepRoutes = [];
        stepZones = new Set(step.zones.filter(has));
        stepFocus = new Set();
        stepKind = 'go';
        for (let p = 0; p < 4; p++) clock[p] = Math.max(clock[p]!, t0);
        if (chase && Number.isNaN(chase.from)) chase = {from: Math.max(entryEnd, t0), carried: true};
        const all = [0, 1, 2, 3];
        for (const act of step.motion.acts) {
            const players = act.players.map(p => p - 1).filter(p => p >= 0 && p < 4);
            const group = players.length ? players : all;
            if (!has(act.zone) && act.kind !== 'warp') continue;
            const at = (point: Point | null | undefined) => (point ? fromCanvas(act.zone, point) : stand(act.zone));
            // 撤离时才来的波次（完成目标后的增援）：一路追着小队到撤离点。
            if (act.kind === 'extract') reactToWaves(act, group);
            switch (act.kind) {
                case 'entry': {
                    const t = Math.max(...group.map(p => clock[p]!));
                    event({kind: 'entry', t, dur: 1.4, at: landAt});
                    for (const p of group) clock[p] = t + T.land;
                    entryEnd = Math.max(entryEnd, t + T.land);
                    // 落地就有的持续增援：落地动画播完起边走边打。
                    if (act.unending && !chase) chase = {from: entryEnd};
                    break;
                }
                case 'walk':
                case 'arrive':
                case 'stay':
                case 'sneak': {
                    const target = act.destination && has(act.destination) ? act.destination : act.zone;
                    const door = act.door ? doorBlocks.get(act.door) : undefined;
                    // 写明了门：停在这扇门内 6 m（不压住门上的条件角标）；否则只是进到这个区，停在进门处，不去区中心。
                    const spot = door && (door.from === target || door.to === target) ? toward(mouthOn(door, target), stand(target), 6) : null;
                    travel(group, target, spot, act.kind === 'sneak' ? 'sneak' : 'walk');
                    if (door) stepFocus.add(door.id);
                    break;
                }
                case 'threat': {
                    // 第一次走进有活着的强敌的区：这一步没写潜行绕过它，就在这里打（原版里进区很快就会惊醒）。
                    if (step.motion.acts.some(other => other.kind === 'sneak' && other.zone === act.zone)) break;
                    if (!(foes.get(act.zone)?.bosses ?? []).some(row => !row.foe.enemy.death)) break;
                    if (zoneOf[group[0]!] !== act.zone) travel(group, act.zone, null);
                    const t = Math.max(entryEnd, ...group.map(p => clock[p]!)),
                        end = clearZone(act.zone, group, t, true);
                    for (const p of group) clock[p] = end;
                    break;
                }
                case 'clear': {
                    const target = act.zone;
                    if (zoneOf[group[0]!] !== target) travel(group, target, null);
                    const t = Math.max(...group.map(p => clock[p]!)),
                        end = clearZone(target, group, t);
                    for (const p of group) clock[p] = end;
                    break;
                }
                case 'scan':
                case 'blood': {
                    const door = doorOf(act, step);
                    // 血门动作找不到还没开的血门（已经在前面开过）：没有可演的。
                    if (!door && act.kind === 'blood') break;
                    if (!door) {
                        // 不在门上的扫描（任务扫描、撤离前的扫描）：数据不给扫描构型，在动作位置站普通圈。
                        const spot = at(act.center);
                        travel(group, act.zone, spot);
                        let t = Math.max(entryEnd, ...group.map(p => clock[p]!));
                        const start = t,
                            segments = Math.max(1, act.scan?.shapes.length ?? 1),
                            alarm = !!act.scan?.alarm,
                            origins = alarm ? spawnOrigins(act, act.zone, spot) : [];
                        for (let s = 0; s < segments; s++)
                            t = playScan(PLAIN_SCAN, {segment: s + 1, of: segments, alarm, zone: act.zone, group, t, spot, origins});
                        // 警报扫描：站圈期间来怪，边扫边打。
                        if (alarm) {
                            event({kind: 'alarm', t: start, dur: t - start, blocks: [act.zone], waves: segments, ...(act.unending ? {endless: true} : {})});
                            for (const o of origins) event({kind: 'spawn', t: start + 0.2, dur: t - start - 0.2, at: o, toward: spot});
                            event({kind: 'fight', t: start, dur: t - start, block: act.zone, at: spot});
                        }
                        for (const p of group) clock[p] = t;
                        break;
                    }
                    const side = door.from === act.zone || door.to === act.zone ? act.zone : door.from;
                    const near = mouthOn(door, side),
                        back = toward(near, stand(side), Math.min(10, dist(near, stand(side)) * 0.6));
                    const meta = doorZone.get(door.id)?.door,
                        alarm = act.kind === 'scan' && !!act.scan?.alarm,
                        blood = act.kind === 'blood' || (!!meta?.bloodDoor && !opened.has(door.id));
                    if (zoneOf[group[0]!] !== side || dist(pos[group[0]!]!, near) > 4)
                        travel(group, side, alarm || blood ? back : toward(near, stand(side), 5));
                    let t = Math.max(...group.map(p => clock[p]!));
                    t = unlockWith(door, group, t);
                    stepFocus.add(door.id);
                    if (stepKind === 'go') stepKind = alarm ? 'alarmDoor' : blood ? 'bloodDoor' : meta?.lock.kind === 'keycard' ? 'keyDoor' : 'scanDoor';
                    let setupAt = -1,
                        setupT = 0;
                    const scanSpot = toward(near, back, 2.5),
                        origins = alarm ? spawnOrigins(act, side, scanSpot) : [];
                    if (alarm || blood) {
                        // 布防：先放炮台、挂雷、封泡沫、做标记，再开门。设施朝敌人来的方向摆：警报取数据里的来怪方向（没有就是区里离门最远的角），
                        // 血门（没有警报）敌人是从门里冲出来的，朝门摆。
                        const face = origins.length ? approachPoint(back, origins) : door.mid;
                        setupAt = events.length;
                        setupT = t;
                        event({kind: 'setup', t, dur: T.setup, at: back, toward: face});
                        setPose(group, t, 'work', p => deg(bearing(pos[p]!, face)));
                        t += T.setup;
                        setPose(group, t, 'idle');
                    }
                    if (act.kind === 'blood' && !alarm) {
                        t = passBlood(door, group, t, side);
                    } else {
                        // 门上的扫描：按原生组件一段一段演，每段的样子、圈数与半径取原生扫描预设。
                        const parts = (meta?.scan?.components ?? []).map(row => scanSegment(row.type) ?? PLAIN_SCAN),
                            list = parts.length ? parts : [PLAIN_SCAN];
                        const spot = scanSpot,
                            start = t;
                        list.forEach((part, index) => {
                            t = playScan(part, {ref: door.id, segment: index + 1, of: list.length, alarm, zone: side, group, t, spot, origins});
                        });
                        if (alarm) {
                            const level = roman(meta?.scan?.alarmClass);
                            event({
                                kind: 'alarm',
                                t: start,
                                dur: t - start + T.door,
                                blocks: [side],
                                ...(level ? {level} : {}),
                                waves: list.length,
                                ...(act.unending ? {endless: true} : {})
                            });
                            for (const o of origins) event({kind: 'spawn', t: start + 0.2, dur: t - start - 0.2, at: o, toward: spot});
                            event({kind: 'fight', t: start, dur: t - start, block: side, at: spot});
                        }
                        setPose(group, t, 'idle');
                        // 扫描门同时是血门（扫描完才开的血门）：照血门演。
                        t = meta?.bloodDoor && !opened.has(door.id) ? passBlood(door, group, t, side) : (openDoor(door, group, t, 'security'), t + T.door);
                    }
                    // 设施留在场上，直到这扇门开完。
                    if (setupAt >= 0) events[setupAt] = {...events[setupAt]!, dur: round(Math.max(T.setup, t - setupT))} as PlanEvent;
                    for (const p of group) clock[p] = t;
                    break;
                }
                case 'search':
                case 'pick-up': {
                    const t0 = Math.max(...group.map(p => clock[p]!));
                    if (zoneOf[group[0]!] !== act.zone) travel(group, act.zone, null);
                    let t = Math.max(t0, ...group.map(p => clock[p]!));
                    // 要先在终端上 PING / 查到才知道在哪的物品：这里只搜不拿，查到之后再去拿。
                    const found = foundOf(act).filter(id => carryById.has(id) && !deferred.has(id));
                    const searched = t;
                    if (act.kind === 'search')
                        event({kind: 'search', t, dur: 1.2, players: group.map(p => p + 1), ...(found.length ? {finder: group[0]! + 1} : {})});
                    t = pickUp(found, group, t, step, act.zone);
                    t = Math.max(t, searched + (act.kind === 'search' ? 1.2 : 0));
                    for (const p of group) clock[p] = Math.max(clock[p]!, t);
                    break;
                }
                case 'insert':
                case 'set-down': {
                    const spot = clearOfChips(at(act.terminal ?? act.center));
                    travel(group, act.zone, toward(spot, stand(act.zone), 1.6));
                    const t = Math.max(...group.map(p => clock[p]!));
                    event({kind: act.kind === 'insert' ? 'insert' : 'deliver', t, dur: 0.6, at: spot, ...(act.kind === 'insert' ? {target: spot} : {})});
                    for (const id of act.carried ?? []) dropCarry(id, t + 0.4);
                    for (const p of group) clock[p] = t + 0.9;
                    break;
                }
                case 'terminal': {
                    const spot = clearOfChips(at(act.terminal ?? act.center)),
                        front = toward(spot, stand(act.zone), 1.6);
                    travel(group, act.zone, toward(front, stand(act.zone), 2.4));
                    let t = Math.max(...group.map(p => clock[p]!));
                    const user = group[0]!;
                    key(user, t, pos[user]![0], pos[user]![1], 'walk');
                    key(user, t + 0.3, front[0], front[1], 'work', deg(bearing(front, spot)));
                    t += 0.3;
                    defendAround(group, user, spot, t);
                    const native = act.nativeRound ? layout.objectiveRounds?.find(entry => entry.target === act.nativeRound!.source) : undefined,
                        timed = native?.type === 'TimedTerminalSequence' ? native.rounds[act.nativeRound!.round - 1] : undefined;
                    // 限时连接：本轮的验证在运行时随机抽到的另一台终端上输入，位置不在数据里，这台终端只画开始与确认。
                    const typed = timed
                        ? act.commandResults?.map(result => result.text).filter(text => !text.startsWith('VERIFY_TIMED_CONNECTION'))
                        : undefined;
                    const lines = act.command ? [act.command] : typed?.length ? typed : step.commands.slice(0, 2).map(command => command.text);
                    if (!lines.length) lines.push(L('terminalUse'));
                    const typing = Math.min(3.2, T.terminalBase + lines.join('').length * T.perChar);
                    const limit =
                        timed?.verify && timed.confirmation
                            ? L('limitTimed', {verify: timed.verify, confirm: timed.confirmation})
                            : act.nativeRound?.seconds
                              ? L('limit', {seconds: act.nativeRound.seconds})
                              : undefined;
                    // 验证终端（或验证词）在候选区之一：候选区在这一步里一起高亮，终端旁写明。
                    const candidates = verifyCandidates(act),
                        candidateText = candidates
                            ? L(candidates.kind === 'verify' ? 'verifyAt' : 'wordAt', {zones: candidates.zones.map(name).join(' / ')})
                            : undefined;
                    if (candidates) for (const zone of candidates.zones) stepZones.add(zone);
                    const result = [candidateText && (candidates!.kind === 'verify' || act.nativeRound?.phase === 'code') ? candidateText : undefined, limit]
                        .filter(Boolean)
                        .join(' · ');
                    event({
                        kind: 'terminal',
                        t,
                        dur: typing,
                        at: spot,
                        player: user + 1,
                        lines,
                        ...(result ? {result} : act.commandResults?.[0] ? {result: 'OK'} : {}),
                        variant: 'command'
                    });
                    terminalsUsed.set(act.zone + ':' + Math.round(spot[0]) + ':' + Math.round(spot[1]), {zone: act.zone, at: spot});
                    // 配对上行：本轮发送端与接收端之间连一条线（接收端的代码在另一台终端读出）。
                    if (act.uplink) {
                        const from = model.points.get(guideUplinkPointId(act.uplink.generationId, act.uplink.source)),
                            to = model.points.get(guideUplinkPointId(act.uplink.generationId, act.uplink.receiver));
                        if (from && to)
                            event({
                                kind: 'uplink',
                                t,
                                dur: typing,
                                from: at(from),
                                to: at(to),
                                ...(act.nativeRound ? {round: act.nativeRound.round} : {}),
                                ...(act.round ? {of: act.round.total} : {})
                            });
                    }
                    t += typing;
                    for (const p of group) clock[p] = t;
                    // 另一名队员去候选区里离得最近的一个找验证终端（具体哪一台、在区里哪里，数据没有，只走到门内），其余人留下防守；回来后继续。
                    const tripKey = act.nativeRound ? act.nativeRound.source + ':' + act.nativeRound.round : '';
                    const runner = [...group, ...all].find(p => p !== user);
                    if (
                        candidates &&
                        runner !== undefined &&
                        !verifyTrips.has(tripKey) &&
                        (candidates.kind === 'verify' || act.nativeRound?.phase === 'code')
                    ) {
                        verifyTrips.add(tripKey);
                        const reachable = candidates.zones.filter(zone => zone !== act.zone && zoneWalk(model, act.zone, zone).length > 1);
                        // 步骤卡上的「本轮 HUD 终端所在区」已选（没选时是先演示的一处候选）：走那一处；没有这样的选择就走最近的候选区。
                        const target =
                            (candidates.kind === 'verify' ? step.zones.find(zone => reachable.includes(zone)) : undefined) ??
                            reachable.sort((a, b) => zoneWalk(model, act.zone, a).length - zoneWalk(model, act.zone, b).length)[0];
                        if (target) {
                            const guards = all.filter(p => p !== user),
                                angle = Math.PI / 4 + (guards.indexOf(runner) * Math.PI * 2) / guards.length,
                                post = polar(spot, angle, 6);
                            // 先和大家一起到终端这里（在别处就先过来），输入完再出发。
                            if (zoneOf[runner] !== act.zone) travel([runner], act.zone, post);
                            clock[runner] = Math.max(clock[runner]!, t);
                            travel([runner], target, null);
                            const there = clock[runner]!;
                            setPose([runner], there, 'work');
                            key(runner, there + 1.4, pos[runner]![0], pos[runner]![1], 'idle');
                            clock[runner] = there + 1.4;
                            travel([runner], act.zone, post);
                            key(runner, clock[runner]! + 0.3, post[0], post[1], 'guard', deg(angle));
                            clock[runner] = clock[runner]! + 0.3;
                            t = Math.max(t, clock[runner]!);
                            for (const p of group) clock[p] = Math.max(clock[p]!, t);
                        }
                    }
                    // 这条指令查到的物品：查完再去拿。
                    const after = pingFor.get(act);
                    if (after?.length) {
                        for (const id of after) deferred.delete(id);
                        t = pickUp(after, group, t, step, act.zone);
                        for (const p of group) clock[p] = Math.max(clock[p]!, t);
                    }
                    break;
                }
                case 'objective': {
                    const spot = clearOfChips(at(act.terminal ?? act.center)),
                        front = toward(spot, stand(act.zone), 1.8);
                    travel(group, act.zone, toward(front, stand(act.zone), 2));
                    let t = Math.max(...group.map(p => clock[p]!));
                    if (act.round || act.uplink) {
                        setPose([group[0]!], t, 'work', p => deg(bearing(pos[p]!, spot)));
                        defendAround(group, group[0]!, spot, t);
                    } else setPose(group, t, 'work', p => deg(bearing(pos[p]!, spot)));
                    if (act.round) {
                        const rounds = Math.max(1, act.round.to - act.round.from + 1);
                        for (let r = 0; r < rounds; r++) {
                            event({kind: 'reactor', t, dur: T.round, at: spot, round: act.round.from + r, of: act.round.total});
                            t += T.round;
                        }
                    } else if (act.uplink) {
                        event({kind: 'uplink', t, dur: T.round, from: spot, to: landAt});
                        t += T.round;
                    } else {
                        event({
                            kind: 'scan',
                            t,
                            dur: T.objective,
                            shape: 'plain',
                            points: [spot],
                            radius: PLAIN_SCAN.radius,
                            done: [round(t + T.objective)],
                            hold: T.objective
                        });
                        t += T.objective;
                    }
                    const chip = model.chips.find(chip => chip.zone === act.zone && chip.kind === 'objective-item' && chip.objectiveKind);
                    if (chip) {
                        const id = 'objective:' + chip.address;
                        objectivesUsed.set(id, {
                            zone: chip.zone,
                            at: chipAt(chip),
                            glyph: chip.objectiveKind === 'hsu' ? 'Atom' : chip.objectiveKind === 'reactor' ? 'Orbit' : 'Gem',
                            label: L('objectiveIn', {zone: name(chip.zone)})
                        });
                        marks.push([round(t), id]);
                        stepFocus.add(id);
                    }
                    // 搬来的大件插进这里的装置：从搬运者身上拿掉。
                    for (const [id, receiver] of insertedAt)
                        if (isHeld(id) && model.chips.find(entry => entry.address === receiver)?.zone === act.zone) dropCarry(id, t);
                    setPose(group, t, 'idle');
                    for (const p of group) clock[p] = t;
                    break;
                }
                case 'collect': {
                    const t = Math.max(...group.map(p => clock[p]!));
                    if (zoneOf[group[0]!] !== act.zone) travel(group, act.zone, null);
                    const start = Math.max(t, ...group.map(p => clock[p]!));
                    event({kind: 'collect', t: start, dur: T.collect, players: group.map(p => p + 1)});
                    for (const p of group) clock[p] = start + T.collect;
                    // 顺手捡到的配对物品（钥匙卡、电池）：走过去拿起。
                    const found = foundOf(act).filter(id => carryById.has(id) && !deferred.has(id));
                    if (found.length) {
                        const end = pickUp(found, group, start + T.collect, step, act.zone);
                        for (const p of group) clock[p] = Math.max(clock[p]!, end);
                    }
                    break;
                }
                case 'alarm': {
                    // 持续警报：小队不停下来，边往目标推进边打追来的敌人，一直到这一步结束（步末统一排追兵）。
                    if (!chase) chase = {from: Math.max(entryEnd, ...group.map(p => clock[p]!))};
                    break;
                }
                case 'hold':
                case 'ambush': {
                    if (act.kind === 'hold' && !act.spawns.length) break;
                    if (zoneOf[group[0]!] !== act.zone) travel(group, act.zone, null);
                    let t = Math.max(entryEnd, ...group.map(p => clock[p]!));
                    const spot = pos[group[0]!]!,
                        origins = farCorners(act.zone, spot);
                    t = guard(group, t, spot, origins);
                    if (act.kind === 'hold') event({kind: 'hold', t, dur: T.hold, at: spot, toward: origins[0]!});
                    for (const o of origins) event({kind: 'spawn', t, dur: T.hold, at: o, toward: spot});
                    event({kind: 'fight', t, dur: T.hold, block: act.zone, at: spot});
                    runners(act.kind === 'hold' ? 5 : 4, origins, spot, t + 0.2, T.hold * 0.6, undefined, group);
                    t += T.hold;
                    setPose(group, t, 'idle');
                    for (const p of group) clock[p] = t;
                    break;
                }
                case 'warp': {
                    const move = act.warp;
                    if (!move) break;
                    const to = move.to && has(move.to) ? move.to : [...boxes.values()].find(box => box.dimension === move.dimension)?.id;
                    if (!to) break;
                    let t = Math.max(...group.map(p => clock[p]!));
                    event({kind: 'warp', t, dur: T.warp, at: pos[group[0]!]!, phase: 'out'});
                    for (const p of group) key(p, t + T.warp * 0.6, pos[p]![0], pos[p]![1], 'hidden');
                    t += T.warp;
                    const arrive = stand(to);
                    group.forEach((p, i) => {
                        const [ox, oz] = slot(i, group.length, 0, false);
                        key(p, t, arrive[0] + ox, arrive[1] + oz, 'hidden');
                        key(p, t + 0.05, arrive[0] + ox, arrive[1] + oz, 'idle');
                        zoneOf[p] = to;
                    });
                    event({kind: 'warp', t, dur: T.warp, at: arrive, phase: 'in'});
                    reach(to);
                    t += T.warp;
                    for (const p of group) clock[p] = t;
                    break;
                }
                case 'warp-wait': {
                    const t = Math.max(...group.map(p => clock[p]!));
                    event({kind: 'wait', t, dur: 1.2, at: pos[group[0]!]!});
                    for (const p of group) clock[p] = t + 1.2;
                    break;
                }
                case 'extract': {
                    const target = exitAt ?? {zone: act.zone, at: stand(act.zone)};
                    travel(group, target.zone, target.at);
                    const t = Math.max(...group.map(p => clock[p]!));
                    event({kind: 'extract', t, dur: T.extract, at: target.at, radius: 4});
                    stepFocus.add(sameSpot ? 'entry' : 'exit');
                    // 带到撤离点的任务物品在这里交付，标记随之消失。
                    for (const id of carryById.keys()) if (isHeld(id)) dropCarry(id, t + T.extract);
                    group.forEach((p, i) => key(p, t + T.extract + i * 0.1, pos[p]![0], pos[p]![1], 'hidden'));
                    for (const p of group) clock[p] = t + T.extract + 0.6;
                    break;
                }
                default:
                    break;
            }
            if (act.kind !== 'extract') reactToWaves(act, group);
        }
        // 这一步的门变化里还没演到的（终端指令、原生事件开 / 解锁）：在这一步末尾演，连一条短线到来源。
        let end = Math.max(t0 + T.minStep, ...clock);
        // 持续警报：这一步剩下的时间太短（刚在步末拉响）就接到下一步，从下一步一开始边走边打；已经接过一次的至少演出两三只追兵。
        if (chase) {
            if (end - chase.from >= 3 || chase.carried || step === steps.at(-1)) {
                end = Math.max(end, chase.from + 3.4);
                // 这一步动作做完了、警报还在：原地守住，朝来怪的方向打（守点），不是站着发呆。
                const visible = all.filter(p => keys[p]!.at(-1)?.[3] !== 'hidden'),
                    tail = Math.max(chase.from, ...visible.map(p => keys[p]!.at(-1)?.[0] ?? 0));
                if (visible.length && end - tail > 1.5) {
                    const here = squadAt(visible, tail),
                        zone = zoneAtPoint(here),
                        look = farCorners(zone, here)[0]!;
                    setPose(visible, tail, 'guard', p => deg(bearing(pos[p]!, look)));
                    event({kind: 'hold', t: tail, dur: end - tail, at: here, toward: look});
                }
                runChase(all, chase.from, end);
                chase = null;
            } else chase = {from: NaN, carried: true};
        }
        for (const change of step.motion.doorChanges) {
            const door = doorBlocks.get(change.door);
            if (!door) continue;
            if (change.change === 'open' && !opened.has(door.id)) {
                opened.add(door.id);
                event({kind: 'door', t: end, dur: T.door, ref: door.id, change: 'open', style: 'security'});
                stepFocus.add(door.id);
                end += T.door;
            } else if (change.change === 'unlock' && !unlocked.has(door.id)) {
                unlocked.add(door.id);
                event({kind: 'door', t: end, dur: T.door, ref: door.id, change: 'unlock'});
                stepFocus.add(door.id);
                end += T.door;
            }
        }
        for (let p = 0; p < 4; p++) {
            clock[p] = end;
        }
        time = end + 0.4;
        // 镜头看整体局面：本步涉及的区（写明的区、队员到过的区、路线经过的区）加上它们的相邻区，再加路线与动作点；
        // 太大装不下（超过 FRAME_MAX）时去掉相邻区；本步涉及的区（当前区与目标区）无论多大都整块框进来，不切掉。最小 FRAME_MIN，不贴近。
        const touched = new Set([...stepZones].filter(has)),
            spots: PlanPoint[] = [];
        for (const row of keys)
            for (const k of row)
                if (k[0] >= t0 - 0.01 && k[0] <= end + 0.01 && k[3] !== 'hidden') {
                    spots.push([k[1], k[2]]);
                    touched.add(zoneAtPoint([k[1], k[2]]));
                }
        for (const r of stepRoutes)
            for (const p of r.points) {
                spots.push(p);
                touched.add(zoneAtPoint(p));
            }
        for (const e of events) {
            if (e.step !== currentStep) continue;
            for (const p of e.kind === 'scan' ? e.points : 'at' in e ? [e.at] : []) spots.push(p);
        }
        const around = new Set(touched);
        for (const zone of touched) for (const other of neighbours.get(zone) ?? []) around.add(other);
        const visible = all.filter(p => keys[p]!.at(-1)?.[3] !== 'hidden'),
            last = zoneAtPoint(squadAt(visible.length ? visible : all, end));
        const wide = frameAround(around, spots);
        const frame = (wide && wide[2] <= FRAME_MAX[0] && wide[3] <= FRAME_MAX[1] ? wide : null) ??
            frameAround(touched, spots) ??
            frameAround([last], []) ?? [0, 0, FRAME_MIN[0], FRAME_MIN[1]];
        scriptSteps.push({
            key: step.key,
            number: scriptSteps.length + 1,
            t0: round(t0),
            t1: round(end),
            frame,
            blocks: [...stepZones],
            ...(stepFocus.size ? {focus: [...stepFocus]} : {}),
            ...(stepRoutes.length ? {routes: stepRoutes} : {}),
            caption: {key: stepKind, params: {zone: name(step.zones.at(-1) ?? startZone)}},
            layer: step.scope === 'third' ? 'overload' : step.scope === 'shared' ? 'shared' : step.scope
        });
        stepKeys.push(step.key);
    }
    const duration = round(time + 0.8);
    // 伸触手的时段只排到脚本结束。
    for (const enemy of enemies) if (enemy.feelers) (enemy as {feelers?: PlanScriptEnemy['feelers']}).feelers = enemy.feelers.filter(([t]) => t < duration);

    // ---------- 方块图（常驻：区与顺序号、门与条件、入口撤离、条件物品、路线） ----------
    const sceneBlocks: PlanBlock[] = [...boxes.values()].map(box => ({
        id: box.id,
        kind: 'zone',
        x: box.cx,
        z: box.cz,
        w: box.w,
        h: box.h,
        layerFill: layerFill[box.zone.layer],
        label: name(box.id),
        ...(order.has(box.id) ? {order: order.get(box.id)!} : steps.length ? {aside: true} : {})
    }));
    const links: PlanLink[] = [...doorBlocks.values()].map(door => {
        const zone = doorZone.get(door.id),
            meta = zone?.door,
            badges: PlanBadge[] = [];
        const target = zone ? name(zone.address) : '';
        for (const pair of doorPairs.get(door.id) ?? []) {
            const number = pairNumbers.get(pairId(pair))!;
            badges.push({
                glyph: pair.kind === 'keycard' ? 'IdCard' : 'BatteryCharging',
                family: 'weapon',
                pair: number,
                label: pair.kind === 'keycard' ? L('badge.keycard', {pair: pairNumber(number)}) : L('badge.cell', {pair: pairNumber(number)})
            });
        }
        if (meta?.lock.kind === 'keycard' && !badges.some(badge => badge.glyph === 'IdCard'))
            badges.push({glyph: 'IdCard', family: 'weapon', label: L('badge.keycardAny')});
        if (meta?.lock.kind === 'generator' && !badges.some(badge => badge.glyph === 'BatteryCharging'))
            badges.push({glyph: 'PlugZap', family: 'weapon', label: L('badge.generator', {count: meta.lock.cells})});
        if (meta?.lock.kind === 'locked') badges.push({glyph: 'Lock', family: 'map', label: L('badge.locked')});
        if (meta?.scan?.alarm) {
            const level = roman(meta.scan.alarmClass);
            badges.push({glyph: 'Siren', ...(level ? {text: level} : {}), family: 'danger', label: L('badge.alarm', {count: meta.scan.scanCount})});
        }
        if (meta?.bloodDoor) badges.push({glyph: 'Droplet', family: 'danger', label: L('badge.blood')});
        const gate = meta?.gate ?? 'security';
        return {
            id: door.id,
            a: door.from,
            b: door.to,
            at: door.mid,
            width: door.width,
            side: door.side,
            kind: gate === 'apex' ? 'apex' : gate === 'bulkhead' ? 'bulkhead' : 'security',
            state: 'closed',
            badges,
            label: L('door.' + gate, {side: t('planCanvas.side.' + door.side), width: door.width, zone: target})
        };
    });
    const icons: PlanIcon[] = [],
        targets = new Map<string, string>();
    for (const id of boxes.keys()) targets.set(id, id);
    for (const id of doorBlocks.keys()) targets.set(id, id);
    targets.set('entry', startZone);
    if (exitAt) targets.set('exit', exitAt.zone);
    icons.push({
        id: 'entry',
        x: landAt[0],
        z: landAt[1],
        glyph: 'ArrowDownToLine',
        family: 'neutral',
        label: sameSpot ? L('entryExitLabel') : L('entryLabel'),
        chip: {text: sameSpot ? t('planCanvas.legend.entryExit') : t('planCanvas.legend.entry'), tone: 'entry'}
    });
    if (exitAt && !sameSpot)
        icons.push({
            id: 'exit',
            x: exitAt.at[0],
            z: exitAt.at[1],
            glyph: 'LogOut',
            family: 'ok',
            label: L('exitLabel', {zone: name(exitAt.zone)}),
            chip: {text: t('planCanvas.legend.exit'), tone: 'exit'}
        });
    // 地上的图钉：配对物品与隔离钥匙各画一个；任务物品的图钉是下面每个候选位置上的任务目标图标，不另画。
    for (const [id, icon] of pairIcon) {
        const carry = carryById.get(id)!,
            first = carry.keys[0]!;
        if (first[1] !== 'at') continue;
        targets.set(icon, pairChip.get(id)!);
        icons.push({id: icon, x: first[2], z: first[3], glyph: carry.glyph, family: 'weapon', pair: carry.pair, pin: true, label: carry.label});
    }
    // 门锁发电机：采集到原件时在原件位置，否则在它所在区域的格子里（原生门锁只给区域）。
    for (const chip of model.chips) {
        if (chip.kind !== 'generator' || !chip.doorAddress || !has(chip.zone)) continue;
        const door = chip.doorAddress,
            number = (doorPairs.get(door) ?? []).map(pair => pairNumbers.get(pairId(pair))!)[0],
            gate = doorZone.get(door);
        targets.set('generator:' + door, door);
        icons.push({
            id: 'generator:' + door,
            ...xz(chipAt(chip)),
            glyph: 'PlugZap',
            family: 'mechanism',
            ...(number ? {pair: number} : {}),
            label: L('generatorFor', {zone: gate ? name(gate.address) : ''})
        });
    }
    // 任务目标：任务物品与任务装置（HSU、反应堆……），只画有真实位置的。
    for (const chip of model.chips) {
        if (chip.kind !== 'objective-item' || !has(chip.zone)) continue;
        const id = 'objective:' + chip.address,
            used = objectivesUsed.get(id);
        const at = used?.at ?? chipAt(chip);
        targets.set(id, chip.address);
        icons.push({
            id,
            x: at[0],
            z: at[1],
            glyph:
                chip.objectiveKind === 'hsu'
                    ? 'Atom'
                    : chip.objectiveKind === 'reactor'
                      ? 'Orbit'
                      : chip.objectiveKind === 'terminal'
                        ? 'Monitor'
                        : chip.objectiveKind || chip.itemIndex === undefined
                          ? 'Gem'
                          : itemGlyph(chip.itemIndex),
            family: 'guide',
            pin: true,
            label: L(chip.objectiveKind === 'hsu' ? 'hsuIn' : chip.objectiveKind === 'reactor' ? 'reactorIn' : 'objectiveIn', {zone: name(chip.zone)})
        });
    }
    let terminalIndex = 0;
    for (const terminal of terminalsUsed.values()) {
        targets.set('terminal:' + terminalIndex, terminal.zone);
        icons.push({
            id: 'terminal:' + terminalIndex++,
            x: terminal.at[0],
            z: terminal.at[1],
            glyph: 'Monitor',
            family: 'mechanism',
            label: L('terminalIn', {zone: name(terminal.zone)})
        });
    }
    // 路线不画常驻线：播放时只有一条随小队推进逐段画出的路线（走过的变淡），见 plan-playback 的 drawTrail。
    const lines: PlanLine[] = [];
    // 配对连线（平时隐藏，悬停或选中任一端时出现）：钥匙卡 → 它开的门；电池 → 门锁发电机（搬运建议，虚线）；发电机 → 它供电的门。
    const iconIds = new Set(icons.map(icon => icon.id));
    for (const [id, carry] of carryById) {
        const pair = carryPair.get(id);
        if (!pair || !doorBlocks.has(pair.door)) continue;
        const generator = 'generator:' + pair.door,
            toGenerator = pair.kind === 'power-cell' && iconIds.has(generator);
        lines.push({
            id: 'pair:' + id,
            kind: 'relation',
            from: pairIcon.get(id)!,
            to: toGenerator ? generator : pair.door,
            certain: pair.kind !== 'power-cell' && pair.zones.length <= 1,
            pair: carry.pair,
            label: carry.label
        });
    }
    for (const icon of icons)
        if (icon.id.startsWith('generator:')) {
            const door = icon.id.slice('generator:'.length);
            if (doorBlocks.has(door))
                lines.push({
                    id: 'power:' + door,
                    kind: 'relation',
                    from: icon.id,
                    to: door,
                    certain: true,
                    ...(icon.pair ? {pair: icon.pair} : {}),
                    label: icon.label
                });
        }
    // 终端指令 → 它开锁或打开的门：原生终端配置写明的指令文本挂在连线上。
    for (const marker of model.mechanisms) {
        if (marker.kind !== 'terminal' || !has(marker.zone)) continue;
        const controls = marker.terminal.controls.filter(control => control.target && doorBlocks.has(control.target));
        if (!controls.length) continue;
        const id = 'terminal-control:' + marker.address,
            at = fromCanvas(marker.zone, marker.point);
        targets.set(id, marker.zone);
        icons.push({
            id,
            x: at[0],
            z: at[1],
            glyph: 'Monitor',
            family: 'mechanism',
            label: L('terminalIn', {zone: name(marker.zone)}) + ' · ' + [...new Set(controls.map(control => control.command))].join(' / ')
        });
        for (const control of controls)
            lines.push({
                id: id + '/' + control.target,
                kind: 'relation',
                from: id,
                to: control.target!,
                certain: marker.certain && !control.condition,
                label: control.command
            });
    }
    const scene: PlanScene = {blocks: sceneBlocks, links, icons, shapes: [], lines};

    // ---------- 图例：只列这张图上出现的符号 ----------
    const legend: GuideLegendEntry[] = [];
    legend.push({glyph: 'ArrowDownToLine', family: 'fg', textKey: sameSpot ? 'planCanvas.legend.entryExit' : 'planCanvas.legend.entry', chip: 'entry'});
    if (exitAt && !sameSpot) legend.push({glyph: 'LogOut', family: 'ok', textKey: 'planCanvas.legend.exit', chip: 'exit'});
    const badge = (glyph: string) => links.some(link => link.badges?.some(entry => entry.glyph === glyph));
    if (badge('Siren')) legend.push({glyph: 'Siren', family: 'danger', textKey: 'planCanvas.legend.alarmDoor'});
    if (badge('Droplet')) legend.push({glyph: 'Droplet', family: 'danger', textKey: 'planCanvas.legend.bloodDoor'});
    if (badge('IdCard'))
        legend.push({
            glyph: 'IdCard',
            family: 'weapon',
            textKey: 'planCanvas.legend.keycard',
            ...(pairs.some(pair => pair.kind === 'keycard') ? {pair: pairNumbers.get(pairId(pairs.find(pair => pair.kind === 'keycard')!))!} : {})
        });
    if (badge('BatteryCharging') || badge('PlugZap')) legend.push({glyph: 'BatteryCharging', family: 'weapon', textKey: 'levelGuide.plan.legend.cell'});
    if (badge('Lock')) legend.push({glyph: 'Lock', family: 'map', textKey: 'planCanvas.legend.locked'});
    if (icons.some(icon => icon.glyph === 'Gem' && icon.family === 'guide'))
        legend.push({glyph: 'Gem', family: 'guide', textKey: 'planCanvas.legend.objective'});
    // 任务物品：每种一条，写游戏里的物品名。
    const seenItems = new Set<number>();
    for (const chip of model.chips) {
        if (chip.kind !== 'objective-item' || chip.objectiveKind || chip.itemIndex === undefined || !has(chip.zone) || seenItems.has(chip.itemIndex)) continue;
        seenItems.add(chip.itemIndex);
        const glyph = itemGlyph(chip.itemIndex);
        if (!legend.some(entry => entry.glyph === glyph && entry.family === 'guide'))
            legend.push({
                glyph,
                family: 'guide',
                textKey: 'planCanvas.legend.objective',
                ...(layout.items[chip.itemIndex]?.item?.name ? {text: layout.items[chip.itemIndex]!.item!.name} : {})
            });
    }
    if (icons.some(icon => icon.glyph === 'Monitor' && icon.family === 'mechanism'))
        legend.push({glyph: 'Monitor', family: 'mechanism', textKey: 'planCanvas.legend.terminal'});
    const kinds = new Set(enemies.map(enemy => enemy.kind));
    if (kinds.has('sleeper')) legend.push({glyph: 'plan-sleepers', family: 'danger', textKey: 'planCanvas.legend.sleepers'});
    if (kinds.has('scout')) legend.push({glyph: 'plan-scout', family: 'danger', textKey: 'planCanvas.legend.scouts'});
    if (kinds.has('charger')) legend.push({glyph: 'plan-chargers', family: 'danger', textKey: 'planCanvas.legend.chargers'});
    if (kinds.has('boss')) legend.push({glyph: 'plan-diamond', family: 'danger', textKey: 'planCanvas.legend.boss'});

    const script: PlanScript | null = scriptSteps.length
        ? {
              duration,
              steps: scriptSteps,
              players: keys.map((row, p) => ({player: (p + 1) as 1 | 2 | 3 | 4, keys: row})),
              carries: [...carryById.values()],
              events,
              enemies,
              marks
          }
        : null;
    return {scene, script, legend, blocks, stepKeys, order, pairNumbers, targets};
}

const xz = (p: PlanPoint) => ({x: p[0], z: p[1]});
/** 敌人规模：估计值取下限，档位按低 3 / 中 6 / 高 10。 */
const amountOf = (amount: {kind: 'estimate'; min: number} | {kind: 'tier'; tier: 'low' | 'medium' | 'high'}) =>
    amount.kind === 'estimate' ? amount.min : {low: 3, medium: 6, high: 10}[amount.tier];
