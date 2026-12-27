import type {PlanFamily, PlanLayer, PlanPoint} from '../plan-types.ts';

// 播放脚本：离线编译好，浏览器只按时间播放。坐标是方块图的米制坐标（x 向东，z 向北）。
// 任意时刻的画面都只由脚本和时刻 t 决定（拖动到哪一帧都对），不在播放中累计状态。

/** 队员姿态：idle 站着；walk 跑；sneak 潜行；run 边打边走；work 操作装置；guard 警戒；hidden 不在场（撤离后、传送中）。 */
export type PlanPose = 'idle' | 'walk' | 'sneak' | 'run' | 'work' | 'guard' | 'hidden';
/** 关键帧：[时刻, x, z, 从这一帧开始的姿态, 朝向（度，北为 0，顺时针，guard / work 用）]。两帧之间直线匀速。 */
export type PlanPlayerKey = readonly [t: number, x: number, z: number, pose: PlanPose, facing?: number];
export interface PlanScriptPlayer {
    player: 1 | 2 | 3 | 4;
    keys: readonly PlanPlayerKey[];
}

/** 搬运物的位置：放在某处 / 在某名队员身上 / 已用掉。 */
export type PlanCarryKey =
    | readonly [t: number, where: 'at', x: number, z: number]
    | readonly [t: number, where: 'player', player: number]
    | readonly [t: number, where: 'gone'];
/** stack：同一个人身上 stack 相同的搬运物合成一个标记，右上角写件数（口袋里的人员 ID 之类）。 */
export interface PlanScriptCarry {
    id: string;
    glyph: string;
    family?: PlanFamily;
    pair?: number;
    heavy?: boolean;
    stack?: string;
    label: string;
    keys: readonly PlanCarryKey[];
}

/**
 * 敌人：一只一个。位置只有所在区（数据不给站位），编译器在区里摆一个示意位置。
 * - sleeper 睡眠群（空心圈），scout 触手（实心点外一圈短刺），charger 醒着会冲的（实心点），
 *   boss 强敌（大菱形），runner 警报 / 血门涌来的敌人（实心点，按 keys 移动）。
 * - keys：[时刻, x, z]，第一帧的时刻就是出现时刻；之间直线移动。有 patrol 时位置由巡逻路线决定，keys 只给出现时刻。
 * - death：被谁、怎么解决（melee 锤子，shot 开枪）。没有 death 的一直在（绕开的区）。
 */
export type PlanEnemyKind = 'sleeper' | 'scout' | 'charger' | 'boss' | 'runner';
/**
 * 巡逻：从出现时刻起沿 points（区块内、避开门口的路点，米）匀速走，speed 米 / 秒。
 * loop 为 true 时首尾相接绕圈，否则在首尾之间来回走。until 之后（被摸近、被解决前）停在那一刻的位置。
 * 伸触手（feelers）和尖叫（screams）的时段里原地停下，巡逻顺延。减少动态时一直站在 until 那一刻的位置（没有 until 就站在第一个路点）。
 * 编译器要知道敌人在某一时刻的位置（摸过去下手的落点）时用 patrolPoint，和播放器同一个公式。
 */
export interface PlanPatrol {
    points: readonly PlanPoint[];
    speed: number;
    loop?: boolean;
    until?: number;
}
export interface PlanScriptEnemy {
    id: string;
    kind: PlanEnemyKind;
    /** 强敌的显示名（官方敌人名表，按界面语言取）：头上血条上方写出来。 */
    name?: string;
    keys: readonly (readonly [t: number, x: number, z: number])[];
    death?: {t: number; by: number; how: 'melee' | 'shot'};
    /** 强敌：每次命中的时刻（血条分段掉）。 */
    hits?: readonly number[];
    patrol?: PlanPatrol;
    /**
     * 触手没有视觉，靠周期性伸出触手感知。每段 [开始时刻, 时长]：原地停下，身边一圈淡淡的脉冲扩散到 feelerReach 米再收回。
     * 只有触手收回（不在这些时段里）时才能下手；玩家跑动也会让它伸触手，这由编译器排进时段。周期性的时段用 feelerWindows 生成。
     */
    feelers?: readonly (readonly [t: number, dur: number])[];
    /** 触手伸出的半径（米），默认 5。 */
    feelerReach?: number;
    /**
     * 尖叫（玩家碰到了触手）：每段 [开始时刻, 时长] 原地停下、无敌，蓝白强光、头顶无敌盾、一圈圈冲击波。
     * 尖叫招来的那波敌人由脚本另给（kind 'runner' 从区边涌入，和警报来怪同一种画法）；death 要排在尖叫结束之后。
     */
    screams?: readonly (readonly [t: number, dur: number])[];
}

/** 开枪的最远距离（米）：方块图上一个区的尺度，枪线不跨到够不着的区。编译器与播放器共用。 */
export const SHOT_RANGE = 32;
/**
 * 交火（fight）与强敌战（boss）时段里能被射击的敌人：这一段时间里被枪打死（death.how 为 shot）的那些——它们就是这一步要解决的敌人。
 * 开局就摆在区里、这一段不死的敌人（别的区的强敌、睡着的群）一律不是目标；强敌只在自己的强敌战时段里挨打。
 */
export function engagedIn(enemy: Pick<PlanScriptEnemy, 'kind' | 'death'>, from: number, to: number): boolean {
    return enemy.kind !== 'boss' && enemy.kind !== 'sleeper' && enemy.death?.how === 'shot' && enemy.death.t >= from && enemy.death.t <= to + 0.3;
}

/** 巡逻的敌人在时刻 t 的位置（米），写进 out；still 为 true 时按减少动态取站定的位置。 */
export function patrolPoint(
    enemy: Pick<PlanScriptEnemy, 'keys' | 'patrol' | 'feelers' | 'screams' | 'death'>,
    t: number,
    out: {x: number; y: number},
    still = false
): void {
    const patrol = enemy.patrol!,
        pts = patrol.points,
        start = enemy.keys[0]?.[0] ?? 0;
    const stop = Math.min(patrol.until ?? Infinity, enemy.death?.t ?? Infinity);
    const end = still ? (Number.isFinite(patrol.until ?? Infinity) ? stop : start) : Math.max(start, Math.min(t, stop));
    let moving = end - start;
    for (const list of [enemy.feelers, enemy.screams]) for (const [at, dur] of list ?? []) moving -= Math.max(0, Math.min(end, at + dur) - Math.max(start, at));
    walkPath(pts, !!patrol.loop, Math.max(0, moving) * patrol.speed, out);
}
/** 周期性伸触手的时段：从 from 起每 every 秒伸一次、每次 dur 秒，phase 是第一次距 from 的秒数；只排到 to 为止（开始时刻 < to）。 */
export function feelerWindows(from: number, to: number, every: number, dur: number, phase = 0): [t: number, dur: number][] {
    const out: [number, number][] = [];
    for (let t = from + phase; t < to; t += every) out.push([Math.round(t * 100) / 100, dur]);
    return out;
}
/** 沿折线走 distance 米：loop 绕圈，否则来回。 */
function walkPath(pts: readonly PlanPoint[], loop: boolean, distance: number, out: {x: number; y: number}) {
    if (pts.length === 1 || !pts.length) {
        out.x = pts[0]?.[0] ?? 0;
        out.y = pts[0]?.[1] ?? 0;
        return;
    }
    const count = loop ? pts.length : pts.length - 1;
    let total = 0;
    for (let i = 0; i < count; i++) {
        const a = pts[i]!,
            b = pts[(i + 1) % pts.length]!;
        total += Math.hypot(b[0] - a[0], b[1] - a[1]);
    }
    if (total <= 0) {
        out.x = pts[0]![0];
        out.y = pts[0]![1];
        return;
    }
    let d = distance % (loop ? total : total * 2);
    if (!loop && d > total) d = total * 2 - d;
    for (let i = 0; i < count; i++) {
        const a = pts[i]!,
            b = pts[(i + 1) % pts.length]!,
            len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (d <= len || i === count - 1) {
            const k = len > 0 ? Math.min(1, d / len) : 0;
            out.x = a[0] + (b[0] - a[0]) * k;
            out.y = a[1] + (b[1] - a[1]) * k;
            return;
        }
        d -= len;
    }
}
/** 步骤说明：`planCanvas.step.<key>` 的模板和参数，按界面语言显示。 */
export interface PlanCaption {
    key: string;
    params?: Readonly<Record<string, string | number>>;
}
/** 一段路线：players（1–4）这几个人 t0 出发、t1 到达，沿 points 走（第一个点是出发处，最后一个点是到达处）。 */
export interface PlanRoute {
    t0: number;
    t1: number;
    players: readonly number[];
    points: readonly PlanPoint[];
}
export interface PlanScriptStep {
    key: string;
    number: number;
    t0: number;
    t1: number;
    /** 这一步镜头要框住的范围 [x, z, 宽, 高]（x/z 为左下角）：本步涉及的区、它们的相邻区与本步路线。 */
    frame: readonly [number, number, number, number];
    /** 这一步涉及的方块：这一步进行时描琥珀边。 */
    blocks?: readonly string[];
    /** 这一步的主角：门、钥匙卡、目标、终端、入口 / 撤离的 id。进行时点亮它们，其余压暗。 */
    focus?: readonly string[];
    /** 这一步里每次出发的路线，按出发先后。播放时同一时刻只画一段：从走的人身边画到去处，走过的部分收掉。 */
    routes?: readonly PlanRoute[];
    caption: PlanCaption;
    optional?: boolean;
    layer?: PlanLayer | 'shared';
}
/**
 * 扫描段的样子（按原生扫描预设）：big 一个大圈；small 一个小圈；cluster 几个小圈（集群，圈数 2–5）；
 * scatter 很多很多个小圈（集群，圈数 6 个以上）；plain 数据没给扫描构型（任务扫描），画一个普通圈。
 */
export type PlanScanShape = 'big' | 'small' | 'cluster' | 'scatter' | 'plain';

interface EventBase {
    t: number;
    dur: number;
    step?: string;
}
export type PlanEvent = EventBase &
    (
        | {kind: 'entry'; at: PlanPoint}
        | {
              kind: 'door';
              ref: string;
              change: 'open' | 'unlock' | 'lock';
              style?: 'normal' | 'security' | 'blood';
              /** 解锁的来源（终端、控制器）位置：画一条短线连到门。 */ source?: PlanPoint;
          }
        | {kind: 'alarm'; blocks: readonly string[]; level?: string; waves: number; endless?: boolean}
        | {kind: 'spawn'; at: PlanPoint; toward: PlanPoint}
        | {
              kind: 'scan';
              shape: PlanScanShape;
              /** 每个圈的圆心（集群是几个到很多个；大圈、小圈只有一个）；radius 是每个圈的半径（米，原生预设）。 */
              points: readonly PlanPoint[];
              radius: number;
              /** 每个圈填满的时刻（与 points 一一对应）；没给时整段结束时一起填满。hold 是一个圈从有人站进去到填满的秒数（没给时整段）。 */
              done?: readonly number[];
              hold?: number;
              /** 门上的扫描：门 id；segment / of 是第几段、共几段。 */
              ref?: string;
              alarm?: boolean;
              segment?: number;
              of?: number;
              /** 移动扫描：圈沿这条折线移动。持续扫描（sustained）进度更慢、圈更醒目。 */
              path?: readonly PlanPoint[];
              sustained?: boolean;
          }
        | {kind: 'search'; players: readonly number[]; finder?: number}
        | {kind: 'collect'; players: readonly number[]}
        | {kind: 'supply'; at: PlanPoint}
        /** 发现敌人：区里的敌人亮一下，小队停步。 */
        | {kind: 'spot'; block: string; at: PlanPoint}
        /** 强敌战：区块暗红内发光呼吸、登场与击杀冲击波。 */
        | {kind: 'boss'; block: string; at: PlanPoint; enemy: string}
        /** 交火：区块铺一层呼吸的红、红边发光，交火点上方一块「交火」牌（血门、警报涌怪、打醒着的敌人）。 */
        | {kind: 'fight'; block: string; at: PlanPoint}
        /** 布防（示意）：在 at 一带放炮台、挂雷、封泡沫、标记，朝向 toward。 */
        | {kind: 'setup'; at: PlanPoint; toward: PlanPoint}
        | {kind: 'hold'; at: PlanPoint; toward: PlanPoint; wave?: number; waves?: number}
        | {kind: 'terminal'; at: PlanPoint; player: number; lines: readonly string[]; result?: string; variant?: 'command' | 'log'}
        | {kind: 'reactor'; at: PlanPoint; round: number; of: number; shutdown?: boolean}
        | {kind: 'uplink'; from: PlanPoint; to: PlanPoint; round?: number; of?: number}
        | {kind: 'alarm-off'; at: PlanPoint; radius: number; blocks: readonly string[]}
        | {kind: 'insert'; at: PlanPoint; target?: PlanPoint}
        | {kind: 'deliver'; at: PlanPoint}
        | {kind: 'warp'; at: PlanPoint; phase: 'out' | 'in'}
        | {kind: 'wait'; at: PlanPoint}
        | {kind: 'extract'; at: PlanPoint; radius: number}
    );
export type PlanEventKind = PlanEvent['kind'];

export interface PlanScript {
    duration: number;
    steps: readonly PlanScriptStep[];
    players: readonly PlanScriptPlayer[];
    carries: readonly PlanScriptCarry[];
    events: readonly PlanEvent[];
    enemies?: readonly PlanScriptEnemy[];
    /** 从某时刻起画成「已完成」的场景图标（拿走的钥匙卡、完成的目标）。 */
    marks?: readonly (readonly [t: number, icon: string])[];
}

const poseCodes: Record<PlanPose, number> = {idle: 0, walk: 1, sneak: 2, run: 3, work: 4, guard: 5, hidden: 6};
export const POSE = {idle: 0, walk: 1, sneak: 2, run: 3, work: 4, guard: 5, hidden: 6} as const;

/** 打包后的队员轨迹：每名队员一段 Float64Array，每帧 5 个数 [t, x, z, pose, facing]。 */
export interface PackedTrack {
    player: number;
    data: Float64Array;
    count: number;
}
/** 打包后的敌人：轨迹每帧 3 个数 [t, x, z]。 */
export interface PackedEnemy {
    enemy: PlanScriptEnemy;
    kind: number;
    data: Float64Array;
    count: number;
    appear: number;
    death: number;
    by: number;
    melee: boolean;
    hits: Float64Array;
}
export const ENEMY = {sleeper: 0, scout: 1, charger: 2, boss: 3, runner: 4} as const;
export interface PackedScript {
    script: PlanScript;
    tracks: PackedTrack[];
    events: PlanEvent[];
    eventEnds: Float64Array;
    enemies: PackedEnemy[];
    marks: Float64Array;
    markIcons: string[];
}

export function packScript(script: PlanScript): PackedScript {
    const tracks = script.players.map(row => {
        const keys = [...row.keys].sort((a, b) => a[0] - b[0]),
            data = new Float64Array(Math.max(1, keys.length) * 5);
        keys.forEach((key, index) => {
            data[index * 5] = key[0];
            data[index * 5 + 1] = key[1];
            data[index * 5 + 2] = key[2];
            data[index * 5 + 3] = poseCodes[key[3]];
            data[index * 5 + 4] = key[4] ?? NaN;
        });
        return {player: row.player, data, count: keys.length};
    });
    const events = [...script.events].sort((a, b) => a.t - b.t);
    const enemies = (script.enemies ?? []).map((enemy): PackedEnemy => {
        const keys = [...enemy.keys].sort((a, b) => a[0] - b[0]),
            data = new Float64Array(Math.max(1, keys.length) * 3);
        keys.forEach((key, i) => {
            data[i * 3] = key[0];
            data[i * 3 + 1] = key[1];
            data[i * 3 + 2] = key[2];
        });
        return {
            enemy,
            kind: ENEMY[enemy.kind],
            data,
            count: keys.length,
            appear: keys[0]?.[0] ?? 0,
            death: enemy.death?.t ?? Infinity,
            by: (enemy.death?.by ?? 1) - 1,
            melee: enemy.death?.how === 'melee',
            hits: Float64Array.from(enemy.hits ?? [])
        };
    });
    const marks = [...(script.marks ?? [])].sort((a, b) => a[0] - b[0]);
    return {
        script,
        tracks,
        events,
        eventEnds: Float64Array.from(events, event => event.t + event.dur),
        enemies,
        marks: Float64Array.from(marks, m => m[0]),
        markIcons: marks.map(m => m[1])
    };
}

/** 敌人在时刻 t 的位置，写进 out；still 见 patrolPoint。 */
export function sampleEnemy(enemy: PackedEnemy, t: number, out: {x: number; y: number}, still = false): void {
    if (enemy.enemy.patrol) {
        patrolPoint(enemy.enemy, t, out, still);
        return;
    }
    const d = enemy.data,
        n = enemy.count;
    if (n <= 1 || t <= d[0]!) {
        out.x = d[1]!;
        out.y = d[2]!;
        return;
    }
    if (t >= d[(n - 1) * 3]!) {
        out.x = d[(n - 1) * 3 + 1]!;
        out.y = d[(n - 1) * 3 + 2]!;
        return;
    }
    let i = 0;
    while (i < n - 2 && d[(i + 1) * 3]! <= t) i++;
    const t0 = d[i * 3]!,
        t1 = d[(i + 1) * 3]!,
        k = t1 > t0 ? (t - t0) / (t1 - t0) : 1;
    out.x = d[i * 3 + 1]! + (d[(i + 1) * 3 + 1]! - d[i * 3 + 1]!) * k;
    out.y = d[i * 3 + 2]! + (d[(i + 1) * 3 + 2]! - d[i * 3 + 2]!) * k;
}

/** 采样结果（每名队员一个，复用）。 */
export interface PlayerSample {
    x: number;
    z: number;
    pose: number;
    facing: number;
    speed: number;
    dirX: number;
    dirZ: number;
    /** 这一段关键帧的开始与结束时刻。 */ segStart: number;
    segEnd: number;
    index: number;
}
export const emptySample = (): PlayerSample => ({x: 0, z: 0, pose: 0, facing: NaN, speed: 0, dirX: 0, dirZ: 1, segStart: 0, segEnd: 0, index: 0});

/** 二分找 t 所在的关键帧段；写进 out，不分配。起步与到达各 150 ms 缓动（减少动画时匀速）。 */
export function samplePlayer(track: PackedTrack, t: number, out: PlayerSample, ease: boolean): PlayerSample {
    const d = track.data,
        n = track.count;
    if (n === 0) {
        out.pose = POSE.hidden;
        return out;
    }
    let lo = 0,
        hi = n - 1;
    if (t <= d[0]!) {
        lo = 0;
        hi = 0;
    } else if (t >= d[(n - 1) * 5]!) {
        lo = hi = n - 1;
    } else {
        while (hi - lo > 1) {
            const mid = (lo + hi) >> 1;
            if (d[mid * 5]! <= t) lo = mid;
            else hi = mid;
        }
    }
    const i = lo * 5,
        t0 = d[i]!,
        x0 = d[i + 1]!,
        z0 = d[i + 2]!;
    out.pose = d[i + 3]!;
    out.facing = d[i + 4]!;
    out.index = lo;
    out.segStart = t0;
    if (hi === lo) {
        out.x = x0;
        out.z = z0;
        out.speed = 0;
        out.segEnd = t0;
        return out;
    }
    const j = hi * 5,
        t1 = d[j]!,
        x1 = d[j + 1]!,
        z1 = d[j + 2]!,
        span = t1 - t0,
        dist = Math.hypot(x1 - x0, z1 - z0);
    out.segEnd = t1;
    let k = span > 0 ? (t - t0) / span : 1;
    const moving = dist > 0.01 && out.pose !== POSE.idle && out.pose !== POSE.work && out.pose !== POSE.guard;
    if (moving && ease && span > 0.4) {
        // 匀速段两端加减速：保持总时长不变的梯形速度。
        const a = Math.min(0.15, span / 4) / span,
            b = Math.min(0.15, span / 4) / span,
            v = 1 / (1 - a / 2 - b / 2);
        k = k < a ? (v * k * k) / (2 * a) : k > 1 - b ? 1 - (v * (1 - k) * (1 - k)) / (2 * b) : v * (k - a / 2);
    }
    out.x = x0 + (x1 - x0) * k;
    out.z = z0 + (z1 - z0) * k;
    out.speed = moving && span > 0 ? dist / span : 0;
    if (dist > 0.01) {
        out.dirX = (x1 - x0) / dist;
        out.dirZ = (z1 - z0) / dist;
    }
    return out;
}

export function stepAt(script: PlanScript, t: number): number {
    const steps = script.steps;
    for (let i = steps.length - 1; i >= 0; i--) if (t >= steps[i]!.t0) return i;
    return 0;
}

// ---------- 路线：同一时刻只画一段「要去哪里」 ----------
/** 出发前多久就把这一段的去处画出来（秒）。 */
export const ROUTE_LEAD = 1.2;
const ROUTE_DT = 0.1;
export interface RouteSegment {
    ax: number;
    az: number;
    bx: number;
    bz: number;
    start: number;
    len: number;
}
/** 一段路线和它的推进：reach[i] 是时刻 t0 - ROUTE_LEAD + i·0.1 s 时走的人已经走过的弧长（只往前，不回退）。 */
export interface RouteTrack {
    route: PlanRoute;
    step: number;
    segs: RouteSegment[];
    total: number;
    from: number;
    reach: Float32Array;
}
/** 每一步每一段路线的推进，按走的人的重心沿折线投影求出（创建时算一遍，播放和离线检查共用）。 */
export function routeTracks(packed: PackedScript): RouteTrack[] {
    const sample = emptySample(),
        out: RouteTrack[] = [];
    packed.script.steps.forEach((step, index) => {
        for (const route of step.routes ?? []) {
            const pts = route.points,
                segs: RouteSegment[] = [];
            let total = 0;
            for (let r = 1; r < pts.length; r++) {
                const a = pts[r - 1]!,
                    b = pts[r]!,
                    len = Math.hypot(b[0] - a[0], b[1] - a[1]);
                if (len < 0.01) continue;
                segs.push({ax: a[0], az: a[1], bx: b[0], bz: b[1], start: total, len});
                total += len;
            }
            if (!segs.length) continue;
            const from = route.t0 - ROUTE_LEAD,
                count = Math.max(1, Math.ceil((route.t1 - from) / ROUTE_DT) + 1),
                reach = new Float32Array(count);
            let done = 0;
            for (let s = 0; s < count; s++) {
                const t = from + s * ROUTE_DT;
                let cx = 0,
                    cz = 0,
                    n = 0;
                for (const p of route.players) {
                    const track = packed.tracks[p - 1];
                    if (!track) continue;
                    samplePlayer(track, t, sample, false);
                    if (sample.pose === POSE.hidden) continue;
                    cx += sample.x;
                    cz += sample.z;
                    n++;
                }
                if (n && t >= route.t0) {
                    cx /= n;
                    cz /= n;
                    // 在已走到的位置往前 18 m 之内找离重心最近的一点。
                    let best = Infinity,
                        at = done;
                    for (const seg of segs) {
                        if (seg.start + seg.len < done || seg.start > done + 18) continue;
                        const dx = seg.bx - seg.ax,
                            dz = seg.bz - seg.az,
                            k = Math.max(0, Math.min(1, ((cx - seg.ax) * dx + (cz - seg.az) * dz) / (seg.len * seg.len)));
                        const d = Math.hypot(seg.ax + dx * k - cx, seg.az + dz * k - cz),
                            arc = seg.start + seg.len * k;
                        if (d < best && arc >= done) {
                            best = d;
                            at = arc;
                        }
                    }
                    if (best < 9) done = at;
                }
                reach[s] = done;
            }
            out.push({route, step: index, segs, total, from, reach});
        }
    });
    return out;
}
/**
 * 时刻 t 要画的那一段路线（tracks 的下标，没有时 -1）：只在当前这一步里找，出发前 ROUTE_LEAD 秒到到达为止；
 * 同时有几段（分头走）时取人多的那段，再取先出发的。
 */
export function activeRoute(tracks: readonly RouteTrack[], step: number, t: number): number {
    let best = -1;
    for (let i = 0; i < tracks.length; i++) {
        const row = tracks[i]!;
        if (row.step !== step || t < row.from || t >= row.route.t1) continue;
        const cur = best >= 0 ? tracks[best]! : null;
        if (
            !cur ||
            row.route.players.length > cur.route.players.length ||
            (row.route.players.length === cur.route.players.length && row.route.t0 < cur.route.t0)
        )
            best = i;
    }
    return best;
}
/** 时刻 t 这一段已经走过的弧长：画的是从这里到终点的部分。 */
export function routeWalked(track: RouteTrack, t: number): number {
    return track.reach[Math.max(0, Math.min(track.reach.length - 1, Math.floor((t - track.from) / ROUTE_DT)))]!;
}
/** 弧长 arc 处的点，写进 out。 */
export function routePoint(track: RouteTrack, arc: number, out: {x: number; y: number}): void {
    for (const seg of track.segs) {
        if (arc <= seg.start + seg.len || seg === track.segs.at(-1)) {
            const k = Math.max(0, Math.min(1, (arc - seg.start) / seg.len));
            out.x = seg.ax + (seg.bx - seg.ax) * k;
            out.y = seg.az + (seg.bz - seg.az) * k;
            return;
        }
    }
}
