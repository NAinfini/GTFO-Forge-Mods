import {defineDataResource} from '../../forge/lib/data-resource.ts';
import type {Act, Carry, Track} from './map-journey.ts';
import {assertGuideScene, type GuideScene} from './map-scene.ts';
import {pathLengths, type Bounds, type Point} from './map-types.ts';
import {fitStand, standFormation, standRadius, standSpace, separateParty, type PartySection} from './map-stand.ts';
import {
    actionSeconds,
    legSeconds,
    primitiveRecipes,
    primitivesOf,
    guidePrimitive,
    spanSeconds,
    CARRY_RATE,
    WALK_SPEED,
    prepareGuideAct,
    presentationSeconds
} from './blocks/library.ts';
import {builtinEnemyPresets} from '../../forge/enemy/enemy-defaults.ts';
import {PLAN_UNITS_PER_METRE} from './map-world.ts';
import type {GuideFloor} from './map-floor.ts';
import {partyTracks, coordinatePartyTokens, NO_FACE, type PartyTokenFrame} from './map-party-tracks.ts';

// 一步动画的时间表：推演（map-journey）给出队员的折线和他们在哪里停下做什么，这里把它换成按秒排的关键帧。
// 换步时算一次；逐帧只按时间在关键帧之间插值，不分配新对象。

/** 队员关键帧：时间、位置、缩放、透明度、朝向（度；NO_FACE 表示不显示朝向）。 */
const TOKEN_STRIDE = 6;
/** 特效关键帧：时间、位置、缩放、透明度、旋转（度）、进度（0–1，扫描圈与充能圈）。 */
const SPRITE_STRIDE = 7;

/** 1× 下钥匙或电池用掉时从队员身上移到门或发电机的时长。 */
const HOP_SECONDS = 0.25;
/** 一步演完后停在终态的秒数（1×），看清结果再进下一步。 */
/** 分头搜找时找到东西的那一刻（占这次搜找的比例）。 */
const FOUND = 0.7;

/** 一次开火的举枪时长（1×，秒）。 */
const SHOOT_SECONDS = 0.3;
/** 近战（1×，秒）：一人敲掉一只小怪、两人围住敲掉一只大怪；队员到位的反应时间有先后（真人不会同时出手）。 */
const MELEE_SMALL = 0.8,
    MELEE_BIG = 1.4,
    REACTION = 0.15;
/** 近战站位（米）：一人站在敌人身前；两人分站两侧。 */
const MELEE_REACH = 1.5,
    PAIR_SIDE = 2.2;
/** 打首领：每名队员两枪之间的间隔（1×，秒），开火先后错开。 */
const BOSS_FIRE = 0.3;
/** 特效的种类：图标（没有像素图的物品、终端、提示……）、圆圈（扫描、警报、波纹、光晕）、射击曳光、文字牌。 */
type SpriteKind = 'icon' | 'ring' | 'tracer' | 'label';
const spritePools: Record<SpriteKind, number> = {icon: 40, ring: 28, tracer: 16, label: 12};

/** 人物画布上的敌人对象，和队员按屏幕纵向一起排序绘制。
 *  关键帧每帧：时间、位置、透明度、朝向（画布角度，度；NO_FACE 时按移动方向）、离地高度（米，图标往上飘）。 */
const FIGURE_STRIDE = 6;
/** 从 t 起播的精灵动作；alert：醒着的敌人用红描边图集。 */
type FigurePose = {t: number; action: string; alert: boolean};
/** name 是敌人种类（站内中文名）。
 *  die：敌人倒下的时刻（之后冒一小团烟再消失）；hits：首领挨枪的时刻，血条按挨过几枪递减；health 是首领的原生生命值上限（不知道时为 null）。 */
type Figure = {
    name: string | null;
    t0: number;
    t1: number;
    keys: Float64Array;
    poses: FigurePose[];
    die: number | null;
    hits: number[] | null;
    health: number | null;
    actionIndex: number;
    waveZone?: string;
    openZones?: readonly string[];
    spawn?: Point;
    spawnParent?: Point;
};
/** 敌人倒下后冒烟的时长（秒）：三帧，一帧约 0.17 秒。 */
const PUFF_SECONDS = 0.5;
/** 队员在动作里的精灵动作窗口；窗口外走动时走路（潜行 / 警报时跑），站着时待机。 */
type PlayerPose = 'melee' | 'shoot' | 'type' | 'pickup';
type PoseWindow = {start: number; end: number; action: PlayerPose};

/** 首领的原生生命值上限（与伤害计算器同一份原生核对过的预设）；没有预设的敌种为 null，血条只按比例画。 */
const presetOf: Record<string, string> = {'big-striker': 'giant'};
const enemyHealth = (name: string) => {
    const family = enemyNames.get().get(name);
    const preset = family && builtinEnemyPresets.find(entry => entry.id === (presetOf[family] ?? family));
    return preset ? preset.hp : null;
};
/** 清睡着的敌人时两人一组围住近战的敌种（大怪与触手一族）；其余一人近战。 */
const PAIR_MELEE = new Set([
    'big-striker',
    'big-shooter',
    'charger',
    'big-charger',
    'big-shadow',
    'nightmare-giant',
    'scout',
    'charger-scout',
    'shadow-scout',
    'zoomer-scout',
    'nightmare-scout'
]);
const pairMelee = (name: string | null) => {
    const family = name ? enemyNames.get().get(name) : undefined;
    return !!family && PAIR_MELEE.has(family);
};
/** 一处最多画几个代表敌人（表现用的代表，不是实际只数）。 */
const REPRESENTATIVES = 5;
/** 首领级敌种：清怪时挂血条集火；波次里出现时一波只画一两只，挨好几枪才倒。 */
const BOSS_FAMILIES = new Set(['tank', 'immortal-tank', 'mother', 'big-mother', 'mega-mother', 'nightmare-giant', 'squid']);
const bossClass = (name: string | null) => {
    const family = name ? enemyNames.get().get(name) : undefined;
    return !!family && BOSS_FAMILIES.has(family);
};
/** 一波里第 index 只代表敌人是什么：按真实波次的敌种（数据只给种类、不给比例）——小怪轮流，大怪每三只里出一只，首领级只出第一只；
 *  整波都是首领级（如坦克波）就全是它。只是画面上的代表，不是实际只数与比例。 */
function waveName(names: readonly string[], index: number): string | null {
    const kinds = [...new Set(names)],
        small = kinds.filter(name => !pairMelee(name) && !bossClass(name)),
        big = kinds.filter(name => pairMelee(name) && !bossClass(name)),
        boss = kinds.filter(bossClass);
    if (!kinds.length) return null;
    if (!small.length && !big.length) return boss[index % boss.length]!;
    if (index === 0 && boss.length) return boss[0]!;
    if (big.length && (!small.length || index % 3 === 2)) return big[Math.floor(index / 3) % big.length]!;
    return small.length ? small[index % small.length]! : big[index % big.length]!;
}
/** 一波画几只代表：整波首领级（坦克波）最多两只（每个来怪方向仍至少一只），其余照给定只数。 */
const waveCount = (names: readonly string[], count: number) => (names.length && names.every(bossClass) ? Math.min(count, 2) : count);
/** 种类按出现次序去重，取前几种作代表（大怪在前）。 */
function representatives(names: readonly string[], limit = REPRESENTATIVES): string[] {
    const unique = [...new Set(names)];
    return [...unique.filter(pairMelee), ...unique.filter(name => !pairMelee(name))].slice(0, limit);
}
/** 文字牌写什么：extracted 撤离完成，optional 可选（路过区域的资源预览），sneak 潜行通过，asleep 休眠的敌人，
 *  alarmOff 关掉警报，round 反应堆轮次，gathered 口袋收集物件数，
 *  names 是敌人种类（站内中文名，显示时按语言换名字）。刷来的怪是什么不写在图上，写在通关流程里。 */
type LabelText = {
    key: 'extracted' | 'optional' | 'sneak' | 'asleep' | 'alarmOff' | 'round' | 'gathered' | 'enemyDirection';
    names?: readonly string[];
    round?: {from: number; to: number; total: number};
    count?: {count: number; total: number};
};
export type Glyph =
    | 'health'
    | 'ammo'
    | 'tool'
    | 'disinfection'
    | 'log'
    | 'keycard'
    | 'power-cell'
    | 'bulkhead-key'
    | 'objective-item'
    | 'elevator'
    | 'extract'
    | 'warp'
    | 'terminal'
    | 'code'
    | 'flask'
    | 'reactor'
    | 'uplink'
    | 'blood'
    | 'threat'
    | 'mine'
    | 'search'
    | 'sleep'
    | 'foam'
    | 'sentry'
    | 'fog'
    | 'lights'
    | 'checkpoint';
/** 动作里走动（站位、分头搜、走到终端）的步速；动作仍受积木的统一上下限约束。 */
const WALK_RATE = 0.9;
/** 按路长算时长的动作（潜行、边打边走）。 */
const spanning = (act: Act) => act.kind === 'sneak' || act.kind === 'alarm';
/** 动作里每名队员的走动都不快过 speed 时，这个动作至少要几秒。 */
function walkSeconds(plan: {tokens: Map<number, TokenFrame[]>}, speed: number) {
    let need = 0;
    for (const frames of plan.tokens.values())
        for (let index = 1; index < frames.length; index++) {
            const a = frames[index - 1]!,
                b = frames[index]!,
                distance = Math.hypot(b[1] - a[1], b[2] - a[2]),
                du = b[0] - a[0];
            if (distance > 1 && du > 0) need = Math.max(need, distance / (du * speed));
        }
    return need;
}
/** 圆圈的画法：scan 扫描圈（带进度，也用作大怪的血条）、alarm 警报红圈、ripple 扩散波纹、glow 实心光晕、hold 守点虚线圈。 */
type RingStyle = 'scan' | 'alarm' | 'ripple' | 'glow' | 'hold';
/** fixed：按屏幕大小画（地图缩得很小时照样看得清）：文字牌、休眠的敌人、大怪与它的血条。文字牌的 rotate 通道是它离锚点往上抬多少（按文字牌大小算）。 */
type Sprite = {
    kind: SpriteKind;
    glyph: Glyph | null;
    style: RingStyle | null;
    text: LabelText | null;
    tone: string;
    fixed: boolean;
    slot: number;
    t0: number;
    t1: number;
    keys: Float64Array;
    /** 分配池位的先后：2 关键反馈（敌人、首领、文字牌、按屏幕画的标记），1 一般，0 装饰波纹。池满时先保证关键的。 */
    priority: number;
};
/** linear：潜行、边打边走这类按路长走的动作，整段匀速（关键帧之间不缓动，不会一顿一顿）。 */
type Phase = {
    start: number;
    end: number;
    at: number;
    jump: number;
    keys: Float64Array;
    linear: boolean;
    moving: boolean;
    zone: string;
    actionIndex?: number;
    departAt?: number;
    arriveAt?: number;
    waits?: [number, number][];
};
type TravelGeometry = {distances: number[]; lengths: number[]; route?: Track; depart: number; arrive: number};
type TravelClock = {distances: number[]; times: number[]; length: number; waits?: [number, number][]};
/** 一段走路：start–end 秒内按实际路长从 from 走到 to。
 *  起点与终点已由统一路线编排给出，逐帧不再另行并回。 */
type Leg = {
    start: number;
    end: number;
    from: number;
    to: number;
    /** 走路速率（1 是跑步速度）：队伍里有人双手搬大件时全队按 CARRY_RATE 护送。 */
    rate: number;
    /** 并回与归位沿合法路线编排；队伍共用每个节点的累计耗时。 */
    travel?: TravelClock;
    coordinated?: boolean;
    route?: Track;
    departAt?: number;
    arriveAt?: number;
};
/** 队伍的状态：潜行或警报不停（边走边打）。lead 是这一队里挂状态牌的那名队员。 */
type PartyMode = 'sneak' | 'alarm';
type PartyStatus = {start: number; end: number; mode: PartyMode; names: readonly string[]; lead: boolean};
/** poses：动作里的精灵动作窗口；shots：开火时刻（枪口闪光）。 */
type Lane = {
    player: number;
    track: Track;
    phases: Phase[];
    legs: Leg[];
    status: PartyStatus[];
    poses: PoseWindow[];
    shots: number[];
    total: number;
    hideFrom: number;
    party?: readonly number[];
};
/** 搬运物挂在队员身上的时段：reveal 起显示，end 时飞到用掉的地方；until 到 back 之间暂时不显示（任务物品不一直挂着）。 */
type CarryPlan = {carry: Carry; reveal: number; end: number | null; until: number; back: number; offsetX: number; offsetY: number};
type TimelineEvent = {t: number; address: string; kind: 'taken' | 'done' | 'pulse'};
/** dropped：池位不够、没能画出来的特效个数（关键反馈与一般特效；正常为 0）。 */
type DoorEvent = {t: number; door: string; change: 'open' | 'unlock' | 'lock'};
export type Timeline = {
    lanes: Lane[];
    sprites: Sprite[];
    figures: Figure[];
    carries: CarryPlan[];
    events: TimelineEvent[];
    doors: DoorEvent[];
    doorsBefore: {open: readonly string[]; unlocked: readonly string[]};
    actions: {index: number; start: number; end: number}[];
    total: number;
    dropped: number;
};

/** 任一时刻门的状态：起始状态加上 t 之前的变化。跳转直接重算，不依赖播放历史。
 * 上锁只改锁定状态，已经打开的门板不会被推回去。 */
function doorStateAt(timeline: Pick<Timeline, 'doors' | 'doorsBefore'>, t: number): {open: Set<string>; locked: Set<string>} {
    const open = new Set(timeline.doorsBefore.open),
        unlocked = new Set(timeline.doorsBefore.unlocked),
        locked = new Set<string>();
    for (const event of timeline.doors) {
        if (event.t > t) break;
        if (event.change === 'open') {
            open.add(event.door);
            unlocked.add(event.door);
            locked.delete(event.door);
        } else if (event.change === 'unlock') {
            unlocked.add(event.door);
            locked.delete(event.door);
        } else {
            unlocked.delete(event.door);
            if (!open.has(event.door)) locked.add(event.door);
        }
    }
    return {open, locked};
}

/** 队员在 t 秒时不在动作里时的位置：按走路段匀速插值；刚做完事时从做事的位置并回路线。写进 out。 */
function walkPoint(lane: Pick<Lane, 'track' | 'legs'>, t: number, distance: number, out: {x: number; y: number}) {
    let leg: Leg | undefined;
    for (const entry of lane.legs) {
        if (t < entry.start) break;
        leg = entry;
    }
    if (!leg || t >= leg.end) {
        const route = leg?.route ?? lane.track;
        pointInto(route.points, route.lengths, leg ? Math.max(distance, leg.to) : distance, out);
        return;
    }
    const k = leg.end > leg.start ? (t - leg.start) / (leg.end - leg.start) : 1;
    const at = leg.travel ? interpolate(leg.travel.times, leg.travel.distances, t - leg.start) : leg.from + (leg.to - leg.from) * k;
    const route = leg.route ?? lane.track;
    pointInto(route.points, route.lengths, at, out);
}

const ease = (value: number) => (value < 0.5 ? 4 * value * value * value : 1 - (-2 * value + 2) ** 3 / 2);

/** 折线上距起点 distance 处的点，写进 out（逐帧调用，不分配）。 */
export function pointInto(points: Point[], lengths: number[], distance: number, out: {x: number; y: number}) {
    if (points.length < 2 || distance <= 0) {
        out.x = points[0]!.x;
        out.y = points[0]!.y;
        return;
    }
    const end = lengths[lengths.length - 1]!;
    if (distance >= end) {
        const last = points[points.length - 1]!;
        out.x = last.x;
        out.y = last.y;
        return;
    }
    let low = 0,
        high = lengths.length - 1;
    while (high - low > 1) {
        const middle = (low + high) >> 1;
        if (lengths[middle]! <= distance) low = middle;
        else high = middle;
    }
    const a = points[low]!,
        b = points[high]!,
        span = lengths[high]! - lengths[low]!,
        ratio = span ? (distance - lengths[low]!) / span : 0;
    out.x = a.x + (b.x - a.x) * ratio;
    out.y = a.y + (b.y - a.y) * ratio;
}
const pointOf = (track: Track, distance: number) => {
    const out = {x: 0, y: 0};
    pointInto(track.points, track.lengths, distance, out);
    return out;
};

/** 关键帧插值：位置与缩放带缓动（linear 时匀速），其余线性。结果写进 out（长度 = stride - 1）。 */
function sample(keys: Float64Array, stride: number, t: number, out: Float64Array, linearMotion = false, jumpHidden = stride === TOKEN_STRIDE) {
    const count = keys.length / stride;
    if (t <= keys[0]!) {
        for (let channel = 1; channel < stride; channel++) out[channel - 1] = keys[channel]!;
        return;
    }
    let index = 0;
    while (index + 1 < count && keys[(index + 1) * stride]! <= t) index++;
    if (index + 1 >= count) {
        const base = index * stride;
        for (let channel = 1; channel < stride; channel++) out[channel - 1] = keys[base + channel]!;
        return;
    }
    const a = index * stride,
        b = a + stride,
        span = keys[b]! - keys[a]!,
        linear = span > 0 ? (t - keys[a]!) / span : 1,
        smooth = linearMotion ? linear : ease(linear);
    // 队员两帧都看不见（跃迁、穿过没有路线的门）时位置直接跳，不在中间滑过去。
    const hiddenJump = jumpHidden && keys[a + 4] === 0 && keys[b + 4] === 0;
    for (let channel = 1; channel < stride; channel++) {
        const from = keys[a + channel]!,
            to = keys[b + channel]!;
        // 朝向没有时不插值，直接跳。
        if (from === NO_FACE || to === NO_FACE) {
            out[channel - 1] = linear < 1 ? from : to;
            continue;
        }
        if ((stride === TOKEN_STRIDE && channel === 5) || (stride === FIGURE_STRIDE && channel === 4)) {
            out[channel - 1] = from + (((to - from + 540) % 360) - 180) * linear;
            continue;
        }
        out[channel - 1] = from + (to - from) * (hiddenJump && channel <= 2 ? (linear < 0.5 ? 0 : 1) : channel <= 3 ? smooth : linear);
    }
}

/** 按区域地址与位置定种子的伪随机：同一步每次播放走法一样。 */
function random(seed: string) {
    let state = 2166136261;
    for (let index = 0; index < seed.length; index++) state = Math.imul(state ^ seed.charCodeAt(index), 16777619);
    return () => {
        state = Math.imul(state ^ (state >>> 15), 2246822507);
        state = Math.imul(state ^ (state >>> 13), 3266489909);
        state ^= state >>> 16;
        return (state >>> 0) / 4294967296;
    };
}
const clampInto = (area: Bounds, margin: number, x: number, y: number): Point => {
    const m = Math.min(margin, area.width / 2, area.height / 2);
    return {x: Math.min(area.x + area.width - m, Math.max(area.x + m, x)), y: Math.min(area.y + area.height - m, Math.max(area.y + m, y))};
};
/** 区域内容区里一个点：第 index 名队员往自己那一侧散开，不跑出区域。 */
function spread(rand: () => number, area: Bounds, around: Point, index: number, count: number, reach: number): Point {
    const angle = (index / Math.max(1, count)) * Math.PI * 2 + rand() * 1.2 + 0.4,
        distance = reach * (0.55 + rand() * 0.45);
    return clampInto(area, 18, around.x + Math.cos(angle) * distance, around.y + Math.sin(angle) * distance);
}
const angleTo = (from: Point, to: Point) => (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI;

type TokenFrame = [u: number, x: number, y: number, scale: number, opacity: number, face: number];
/** 从 from 走到 at，在 arrive 到 leave 之间停在那里（朝 face），最后回到 from。 */
const visitFrames = (from: Point, at: Point, arrive: number, leave: number, face = NO_FACE): TokenFrame[] => [
    [0, from.x, from.y, 1, 1, NO_FACE],
    [arrive, at.x, at.y, 1, 1, face],
    [leave, at.x, at.y, 1, 1, face],
    [1, from.x, from.y, 1, 1, NO_FACE]
];
type SpriteFrame = [u: number, x: number, y: number, scale: number, opacity: number, rotate: number, progress: number];
type FigureFrame = [u: number, x: number, y: number, opacity: number, face: number, lift: number];
type PlanFigure = {
    name: string | null;
    frames: FigureFrame[];
    poses: {u: number; action: string; alert: boolean}[];
    die: number | null;
    hits: number[] | null;
    health: number | null;
    waveZone?: string;
    openZones?: readonly string[];
    spawn?: Point;
    spawnParent?: Point;
};
/** seconds：这个动作照它的走位与打法至少要几秒（清怪按代表敌人一只只打完）；时间表据此拉长，仍受积木上限约束。 */
type ActPlan = {
    tokens: Map<number, TokenFrame[]>;
    sprites: {
        kind: SpriteKind;
        glyph: Glyph | null;
        style: RingStyle | null;
        text?: LabelText;
        tone: string;
        frames: SpriteFrame[];
        hold?: boolean;
        fixed?: boolean;
        priority?: number;
    }[];
    figures: PlanFigure[];
    poses: Map<number, {u0: number; u1: number; action: PlayerPose}[]>;
    shots: Map<number, number[]>;
    seconds: number;
};
/** 关键帧序列在 u 处的位置（线性插值）。 */
function tokenAt(frames: readonly TokenFrame[], u: number): Point {
    if (u <= frames[0]![0]) return {x: frames[0]![1], y: frames[0]![2]};
    for (let index = 1; index < frames.length; index++) {
        const b = frames[index]!;
        if (b[0] < u) continue;
        const a = frames[index - 1]!,
            k = b[0] > a[0] ? (u - a[0]) / (b[0] - a[0]) : 1;
        return {x: a[1] + (b[1] - a[1]) * k, y: a[2] + (b[2] - a[2]) * k};
    }
    const last = frames[frames.length - 1]!;
    return {x: last[1], y: last[2]};
}
/** 开火的队员：固定站位，或随时间移动（边走边打、边做事边打）。 */
type Shooters = Map<number, Point> | {players: readonly number[]; at: (player: number, u: number) => Point};

const LOOT_TONE: Record<string, string> = {health: 'health', ammo: 'ammo', tool: 'tool', disinfection: 'disinfection', log: 'log'};
/** 双手搬运的大件（原生 InLevelCarry：任务大件、HSU 转换后的物品、电池）；钥匙、补给是口袋里的小件。 */
export const bigCarry = (carry: Pick<Carry, 'kind'>) => carry.kind === 'objective-item' || carry.kind === 'power-cell';
const CARRY_GLYPH: Record<Carry['kind'], Glyph> = {
    keycard: 'keycard',
    'power-cell': 'power-cell',
    'bulkhead-key': 'bulkhead-key',
    'objective-item': 'objective-item',
    ammo: 'ammo',
    tool: 'tool'
};

/** 一个动作里每名队员怎么动、冒出哪些特效。坐标都来自推演：区域内容区、门前、物品、终端、撤离点。
 *  along 是队员折线上某段距离处的点（潜行沿路一步步挪）。 */
/** 敌人从来怪点跑向队伍的路：沿楼层的门路网走（每扇门的原生路线连着两边区域的内部），只经过已开通的区域；
 *  进到队伍所在的区域后直奔队伍。来怪点不是门时从它所在的区域出发。 */
function enemyPath(
    space: GuideScene['space'],
    zone: string,
    spawn: Point,
    target: Point,
    open?: readonly string[]
): {status: 'ready' | 'missing-route'; points: Point[]} {
    const near = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y) < 1;
    const contains = (bounds: Bounds, point: Point) =>
        point.x >= bounds.x - 1 && point.y >= bounds.y - 1 && point.x <= bounds.x + bounds.width + 1 && point.y <= bounds.y + bounds.height + 1;
    const allowed = (id: string | null): id is string => !!id && (!open || open.includes(id));
    // 队伍所在区域：离目标最近的已开通区域（目标可能在区域内部矩形以外的房间里）。
    const gap = (bounds: Bounds, point: Point) =>
        Math.hypot(Math.max(bounds.x - point.x, 0, point.x - bounds.x - bounds.width), Math.max(bounds.y - point.y, 0, point.y - bounds.y - bounds.height));
    const goal =
        space.zones
            .filter(entry => allowed(entry.id))
            .reduce<{id: string; gap: number} | null>((best, entry) => {
                const value = gap(entry.bounds, target);
                return !best || value < best.gap - 1e-6 || (value <= best.gap + 1e-6 && entry.id === zone) ? {id: entry.id, gap: value} : best;
            }, null)?.id ?? zone;
    const spawnDoor = space.doors.find(door => near(door.point, spawn) && (allowed(door.zone) || allowed(door.parent)));
    const starts = spawnDoor
        ? [spawnDoor.zone, spawnDoor.parent].filter(allowed)
        : [space.zones.find(entry => allowed(entry.id) && contains(entry.bounds, spawn))?.id ?? zone];
    const centerOf = (id: string) => {
        const bounds = space.zones.find(entry => entry.id === id)!.bounds;
        return {x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2};
    };
    /** 门路线按从 from 区域出发的方向排好（路线一端在父区域内部、一端在子区域内部）。 */
    const oriented = (door: GuideScene['space']['doors'][number], from: string) => {
        const path = [...door.path!],
            center = centerOf(from);
        return Math.hypot(path[0]!.x - center.x, path[0]!.y - center.y) <= Math.hypot(path.at(-1)!.x - center.x, path.at(-1)!.y - center.y)
            ? path
            : path.reverse();
    };
    /** 从门口沿门路线往 into 区域走，走到进入该区域内部的第一个点为止。 */
    const enter = (door: GuideScene['space']['doors'][number], into: string): Point[] => {
        if (!door.path || door.path.length < 2) return [];
        const other = door.zone === into ? door.parent : door.zone,
            path = other ? oriented(door, other) : [...door.path];
        const bounds = space.zones.find(entry => entry.id === into)!.bounds,
            doorAt = Math.max(
                0,
                path.findIndex(point => near(point, door.point))
            );
        const points: Point[] = [];
        for (let index = doorAt; index + 1 < path.length; index++) {
            const a = path[index]!,
                b = path[index + 1]!;
            for (let step = 1; step <= 16; step++) {
                const point = {x: a.x + ((b.x - a.x) * step) / 16, y: a.y + ((b.y - a.y) * step) / 16};
                if (contains(bounds, point)) {
                    points.push(point);
                    return points;
                }
            }
            points.push(b);
        }
        return points;
    };
    // 队伍站在区域范围外（门口、通道）时，敌人扑到区域边上为止，不穿出已开通的地面。
    const goalBounds = space.zones.find(entry => entry.id === goal)?.bounds;
    const reach = goalBounds
        ? {
              x: Math.min(Math.max(target.x, goalBounds.x), goalBounds.x + goalBounds.width),
              y: Math.min(Math.max(target.y, goalBounds.y), goalBounds.y + goalBounds.height)
          }
        : target;
    if (starts.includes(goal)) return {status: 'ready', points: [spawn, ...(spawnDoor ? enter(spawnDoor, goal) : []), reach]};
    // 门路网上的广度优先：只走两边都已开通、有原生路线的门。
    const previous = new Map<string, {from: string; door: GuideScene['space']['doors'][number]} | null>(starts.map(id => [id, null]));
    const queue = [...starts];
    while (queue.length && !previous.has(goal)) {
        const current = queue.shift()!;
        for (const door of space.doors) {
            if (!door.path || door.path.length < 2 || door === spawnDoor) continue;
            const next = door.zone === current ? door.parent : door.parent === current ? door.zone : null;
            if (!allowed(next) || previous.has(next)) continue;
            previous.set(next, {from: current, door});
            queue.push(next);
        }
    }
    if (!previous.has(goal)) return {status: 'missing-route', points: [spawn]};
    const hops: {from: string; door: GuideScene['space']['doors'][number]}[] = [];
    for (let at = goal; previous.get(at); at = previous.get(at)!.from) hops.unshift(previous.get(at)!);
    // 先从来怪的门口走进出发区域的内部，再逐扇门穿过；最后一扇门进门后一走进队伍所在区域就直奔队伍，不绕到区域中心。
    const result: Point[] = [spawn];
    if (spawnDoor) result.push(...enter(spawnDoor, hops[0]!.from));
    hops.forEach((hop, index) => {
        const path = oriented(hop.door, hop.from);
        if (index < hops.length - 1) {
            result.push(...path);
            return;
        }
        const doorAt = path.findIndex(point => near(point, hop.door.point));
        result.push(...path.slice(0, (doorAt < 0 ? 0 : doorAt) + 1), ...enter(hop.door, goal));
    });
    result.push(reach);
    return {status: 'ready', points: result.filter((point, index) => !index || !near(point, result[index - 1]!))};
}
/** 路线上走过 k（0–1）那一处的点。 */
const alongRoute = (points: Point[], lengths: number[], k: number) => pointOf({player: 0, points, lengths}, lengths.at(-1)! * Math.max(0, Math.min(1, k)));

function planAct(
    act: Act,
    positions: Map<number, {from: Point; to: Point}>,
    carries: Carry[],
    along: (player: number, distance: number) => Point,
    standBox: Bounds,
    space: GuideScene['space']
): ActPlan {
    const tokens = new Map<number, TokenFrame[]>(),
        sprites: ActPlan['sprites'] = [],
        figures: PlanFigure[] = [];
    const poses: ActPlan['poses'] = new Map(),
        fired: ActPlan['shots'] = new Map();
    let needed = 0;
    // 同一设备/房间重复操作的站位稳定；轮数和行走距离不再让警戒队员换边跑。
    const rand = random(act.zone + '|' + act.kind + '|' + Math.round(act.center.x) + '|' + Math.round(act.center.y));
    const players = act.players,
        count = players.length,
        area = act.area,
        c = act.center;
    const seconds = act.seconds || 1;
    /** 这个动作开始时双手搬着大件（任务大件、电池）的队员：不能用枪（原生搬运物品占用双手），只近战或不出手。 */
    const holding = new Set(
        carries
            .filter(carry => bigCarry(carry) && (carry.start === null || carry.start <= act.at + EPS) && (carry.end === null || carry.end > act.at + EPS))
            .map(carry => carry.carrier)
    );
    /** 队员在 u0–u1 之间用这个精灵动作。 */
    const pose = (player: number, u0: number, u1: number, action: PlayerPose) => {
        if (u1 <= u0) return;
        const list = poses.get(player) ?? [];
        list.push({u0, u1, action});
        poses.set(player, list);
    };
    /** 这一波敌人的种类（站内中文名）；首领另演。 */
    const wave = act.enemies.filter(name => !act.bosses.some(boss => boss.name === name));
    const nameAt = (names: readonly string[], index: number) => (names.length ? names[index % names.length]! : null);
    const enemy = (name: string | null, frames: FigureFrame[], states: PlanFigure['poses'], die: number | null, extra: Partial<PlanFigure> = {}) => {
        const figure: PlanFigure = {name, frames, poses: states, die, hits: null, health: null, ...extra};
        figures.push(figure);
        return figure;
    };
    /** 休眠的敌人：睡着的像素敌人原地不动（没有睡姿的敌种站着），外面一圈虚线是别惊醒它的范围，下方写它们是什么。只画几个代表，不是实际只数。 */
    const sleepers = (spots: readonly Point[], names: readonly string[]) => {
        if (!spots.length) return;
        const kinds = representatives(names);
        spots.slice(0, REPRESENTATIVES).forEach((spot, index) => {
            const face = angleTo(spot, c);
            enemy(
                nameAt(kinds, index),
                [
                    [0, spot.x, spot.y, 0, face, 0],
                    [0.06, spot.x, spot.y, 1, face, 0],
                    [0.94, spot.x, spot.y, 1, face, 0],
                    [1, spot.x, spot.y, 0, face, 0]
                ],
                [{u: 0, action: 'sleep', alert: false}],
                null
            );
            ring(
                'hold',
                'sleep',
                [
                    [0, spot.x, spot.y, 1.3, 0, 0, 1],
                    [0.1, spot.x, spot.y, 1.6, 0.6, 0, 1],
                    [0.9, spot.x, spot.y, 1.6, 0.6, 0, 1],
                    [1, spot.x, spot.y, 1.6, 0, 0, 1]
                ],
                true
            );
        });
        // 写在最下面那只休眠敌人的下方：队伍沿路走过时不被文字牌挡住。
        const bottom = spots.slice(0, REPRESENTATIVES).reduce((best, spot) => (spot.y > best.y ? spot : best));
        label({key: 'asleep', names}, 'sleep', bottom.x, bottom.y, -30, 0, 1);
    };
    const formation = (offsets: Point[]) => standFormation(standBox, c, offsets);
    const reach = Math.min(area.width, area.height) * 0.36 + 20;
    const icon = (glyph: Glyph, tone: string, frames: SpriteFrame[], hold = false, fixed = false, priority = fixed || glyph === 'threat' ? 2 : 1) =>
        sprites.push({kind: 'icon', glyph, style: null, tone, frames, hold, fixed, priority});
    const ring = (style: RingStyle, tone: string, frames: SpriteFrame[], fixed = false, priority = fixed ? 2 : 1) =>
        sprites.push({kind: 'ring', glyph: null, style, tone, frames, fixed, priority});
    const ripple = (x: number, y: number, u: number, length: number, radius: number, style: RingStyle, tone: string) =>
        ring(
            style,
            tone,
            [
                [u, x, y, 0.2, 0.9, 0, 1],
                [u + length, x, y, radius / 10, 0, 0, 1]
            ],
            false,
            0
        );
    /** 文字牌挂在锚点 x,y 上方 lift（按文字牌大小算，地图缩小时跟着文字牌一起放大），从 u0 显示到 u1（前后各淡入淡出一小段）。 */
    const label = (text: LabelText, tone: string, x: number, y: number, lift: number, u0: number, u1: number) =>
        sprites.push({
            kind: 'label',
            glyph: null,
            style: null,
            text,
            tone,
            frames: [
                [u0, x, y, 0.7, 0, lift, 0],
                [u0 + 0.06, x, y, 0.85, 0.92, lift, 0],
                [u1 - 0.06, x, y, 0.85, 0.92, lift, 0],
                [u1, x, y, 0.85, 0, lift, 0]
            ]
        });
    const still = (player: number): TokenFrame[] => {
        const {from} = positions.get(player)!;
        return [
            [0, from.x, from.y, 1, 1, NO_FACE],
            [1, from.x, from.y, 1, 1, NO_FACE]
        ];
    };
    /** 每名队员开火的时刻和打的那个敌人的方向：最后合进他的关键帧，开火前转向那个敌人。 */
    const shots = new Map<number, {u: number; angle: number}[]>();
    /** 一发曳光：从 origin 飞到 target，u 时打中。 */
    const tracer = (shooter: number, origin: Point, target: Point, u: number, lead: number) => {
        if (holding.has(shooter)) return;
        const distance = Math.hypot(target.x - origin.x, target.y - origin.y) || 1,
            angle = angleTo(origin, target),
            streak = Math.min(26, distance * 0.5);
        const hit = {x: target.x - ((target.x - origin.x) / distance) * streak, y: target.y - ((target.y - origin.y) / distance) * streak};
        sprites.push({
            kind: 'tracer',
            glyph: null,
            style: null,
            tone: 'warn',
            frames: [
                [u - lead, origin.x, origin.y, streak, 0, angle, 0],
                [u - lead * 0.85, origin.x, origin.y, streak, 1, angle, 0],
                [u, hit.x, hit.y, streak, 1, angle, 0],
                [u + lead * 0.15, hit.x, hit.y, streak, 0, angle, 0]
            ]
        });
        const list = shots.get(shooter) ?? [];
        list.push({u: u - lead * 1.1, angle});
        shots.set(shooter, list);
        // 开火的那一下：举枪射击的精灵动作（前后各留一小段），枪口闪光记在开火时刻。
        const shot = SHOOT_SECONDS / seconds,
            muzzle = fired.get(shooter) ?? [];
        muzzle.push(u - lead);
        fired.set(shooter, muzzle);
        pose(shooter, u - lead - shot * 0.6, u - lead + shot * 0.4, 'shoot');
    };
    /** 敌人从来怪点（spawns）朝队员（target，可随时间移动）跑过来，在 from–to 之间陆续被开火的队员击倒：像素敌人（醒着的红描边）、曳光、倒下冒烟。
     *  names 是这一波的敌种（按真实波次数据，混合波按出现的种类轮流），敌人只画几个代表，不是实际只数。
     *  fan：血门——敌人都从同一扇门里冲出来，扇形散开。life 是每只敌人从出现到倒下占这一段的多少：
     *  站着打时一半（走得慢，看得清从哪边来）；边走边打的长路上更短，敌人一只接一只地追上来。 */
    const fight = (
        spawns: Point[],
        target: Point | ((u: number) => Point),
        shooters: Shooters,
        from: number,
        to: number,
        enemies: number,
        fan = false,
        life = 0.5,
        names: readonly string[] = wave,
        spawnParent?: Point
    ) => {
        // 每个来怪方向至少一只（方向是真实数据，不能被代表只数截掉）。
        enemies = Math.max(waveCount(names, enemies), spawns.length);
        const span = to - from,
            gunners = (shooters instanceof Map ? [...shooters.keys()] : [...shooters.players]).filter(player => !holding.has(player));
        const originAt = (player: number, u: number) => (shooters instanceof Map ? shooters.get(player)! : shooters.at(player, u));
        if (!spawns.length) return;
        const tags = {waveZone: act.zone, openZones: act.openZones ?? [act.zone], spawnParent};
        for (let index = 0; index < enemies; index++) {
            // 来怪点是真实的门（或区域另一头）：敌人就从那里出现，沿楼层路线扑向队伍，不挪进队伍所在的房间。
            const spawn = spawns[index % spawns.length]!,
                name = waveName(names, index),
                heavy = bossClass(name);
            // 一只接一只地来：出现时刻错开，每只的倒下再加一点随机的反应时间（真人开枪有先后）；首领级挨得久。
            const start = from + span * (index / enemies) * (0.95 - life),
                die = Math.min(to, start + span * life * (heavy ? 1.6 : 0.9 + rand() * 0.2));
            const fade = Math.min(span * 0.1, span * life * 0.2);
            const goal = typeof target === 'function' ? target(die) : target;
            const path = enemyPath(space, act.zone, spawn, goal, act.openZones);
            if (path.status === 'missing-route') {
                // 缺实机门路只报告缺口：敌人站在来怪的门口，不让它穿墙、不伪造接近和击杀。
                enemy(
                    name,
                    [
                        [start, spawn.x, spawn.y, 0, NO_FACE, 0],
                        [start + fade, spawn.x, spawn.y, 1, NO_FACE, 0],
                        [die, spawn.x, spawn.y, 1, NO_FACE, 0],
                        [die + fade, spawn.x, spawn.y, 0, NO_FACE, 0]
                    ],
                    [{u: start, action: 'stand', alert: true}],
                    null,
                    {...tags, spawn}
                );
                if (index < spawns.length) label({key: 'enemyDirection'}, 'muted', spawn.x, spawn.y, 30, start, die);
                continue;
            }
            let route = path.points,
                lengths = pathLengths(route);
            // 跑到离队伍还有一段距离时被打倒；血门的一群在门前扇形散开。
            const total = lengths.at(-1)!,
                reach = Math.max(0, total - Math.max(26, Math.min(90, total * 0.3)));
            let stop = pointOf({player: 0, points: route, lengths}, reach);
            route = [...route.filter((_, at) => lengths[at]! < reach), stop];
            lengths = pathLengths(route);
            if (fan && enemies > 1) {
                const last = route.at(-2) ?? spawn,
                    dx = stop.x - last.x,
                    dy = stop.y - last.y,
                    length = Math.hypot(dx, dy) || 1,
                    side = (index / (enemies - 1) - 0.5) * 48;
                const spread = fitStand(area, {x: stop.x - (dy / length) * side, y: stop.y + (dx / length) * side}, 8);
                if (Math.hypot(spread.x - stop.x, spread.y - stop.y) <= Math.abs(side) + 1) {
                    stop = spread;
                    route[route.length - 1] = stop;
                    lengths = pathLengths(route);
                }
            }
            // 敌人：从刷怪的门冒出来，沿路跑向队伍，被打中时倒下冒烟。
            const appear = start + fade * 0.6,
                frames: FigureFrame[] = [
                    [start, spawn.x, spawn.y, 0, NO_FACE, 0],
                    [appear, spawn.x, spawn.y, 1, NO_FACE, 0]
                ];
            const length = lengths.at(-1)! || 1;
            for (let at = 1; at < route.length; at++)
                frames.push([appear + ((die - appear) * lengths[at]!) / length, route[at]!.x, route[at]!.y, 1, NO_FACE, 0]);
            enemy(name, frames, [{u: start, action: 'walk', alert: true}], gunners.length ? die : null, {...tags, spawn});
            // 没有可开枪队员时仍显示全部来敌方向；不编造开枪或击杀。
            if (!gunners.length) continue;
            // 曳光：一小段亮线从开火的队员飞到这个敌人身上；首领级由几名队员先后各打几枪。
            const volleys = heavy ? Math.min(6, gunners.length * 2) : 1,
                lead = Math.min(span * 0.07, fade * 0.7);
            for (let shot = 0; shot < volleys; shot++) {
                const shooter = gunners[(index + shot) % gunners.length]!,
                    u = volleys > 1 ? appear + (die - appear) * (0.45 + (0.55 * (shot + 1)) / volleys) : die;
                tracer(shooter, originAt(shooter, u), volleys > 1 ? alongRoute(route, lengths, (u - appear) / (die - appear || 1)) : stop, u, lead);
            }
        }
    };
    /** 一组队员在 u 处的中心。 */
    const centerOf = (at: (player: number, u: number) => Point) => (u: number) => {
        let x = 0,
            y = 0;
        for (const player of players) {
            const point = at(player, u);
            x += point.x;
            y += point.y;
        }
        return {x: x / count, y: y / count};
    };
    /** 朝离这里最近的来怪点。 */
    const facing = (at: Point, spawns = act.spawns) => {
        if (!spawns.length) return NO_FACE;
        const target = spawns.reduce((best, spawn) => (Math.hypot(spawn.x - at.x, spawn.y - at.y) < Math.hypot(best.x - at.x, best.y - at.y) ? spawn : best));
        return angleTo(at, target);
    };
    /** 把开火时刻插进队员的关键帧：那一刻转向打的那个敌人（角度取离上一帧最近的一圈，不绕远转）。 */
    const aim = (player: number, frames: TokenFrame[]) => {
        // 插过的开火时刻用掉，再插一遍（途中被追打）时不重复。
        const list = shots.get(player);
        if (!list) return frames;
        shots.delete(player);
        const result = [...frames];
        for (const shot of list.sort((a, b) => a.u - b.u)) {
            let index = result.findIndex(frame => frame[0] > shot.u);
            if (index < 0) index = result.length;
            const prev = result[index - 1];
            if (!prev) continue;
            const next = result[index],
                k = next && next[0] > prev[0] ? (shot.u - prev[0]) / (next[0] - prev[0]) : 0;
            let face = shot.angle;
            if (prev[5] !== NO_FACE) {
                while (face - prev[5] > 180) face -= 360;
                while (face - prev[5] < -180) face += 360;
            }
            result.splice(index, 0, [
                shot.u,
                prev[1] + (next ? (next[1] - prev[1]) * k : 0),
                prev[2] + (next ? (next[2] - prev[2]) * k : 0),
                prev[3],
                prev[4],
                face
            ]);
            if (next && next[5] !== NO_FACE) {
                let after = next[5];
                while (after - face > 180) after -= 360;
                while (after - face < -180) after += 360;
                result[index + 1] = [next[0], next[1], next[2], next[3], next[4], after];
            }
        }
        return result;
    };

    const primitive = primitivesOf(act)[0]!;
    // 原生轮次的同一个终端配方保留读码/启动/提交的操作姿态。
    const recipe = act.kind === 'terminal' ? 'terminal' : act.kind === 'objective' ? 'objective' : primitiveRecipes[primitive];
    switch (recipe) {
        case 'entry': {
            // 电梯落地：队员从落点上方落下（放大、淡入），落地一圈冲击，再走到集合位置。
            // 落地时来一波（数据里有落地波次）：落地后转向来怪的门开火，打完再走。
            const fighting = act.spawns.length > 0,
                k = fighting ? 0.8 / act.seconds : 1;
            icon('elevator', 'accent', [
                [0, c.x, c.y - 56, 1.2, 0, 0, 0],
                [0.15 * k, c.x, c.y - 30, 1.2, 1, 0, 0],
                [0.32 * k, c.x, c.y, 1, 1, 0, 0],
                [0.5 * k, c.x, c.y, 1, 0, 0, 0]
            ]);
            ripple(c.x, c.y, 0.3 * k, 0.35 * k, 64, 'ripple', 'accent');
            const shooters = new Map<number, Point>();
            // 降落是高度变化，不能把平面 y 当高度减掉几十单位。
            // 四人从已编排的电梯落点淡入，再沿合法地面走到集合点。
            players.forEach(player => {
                const {from, to} = positions.get(player)!;
                shooters.set(player, from);
                const face = facing(from);
                tokens.set(player, [
                    [0, from.x, from.y, 1, 0, NO_FACE],
                    [0.3 * k, from.x, from.y, 1, 1, NO_FACE],
                    [0.5 * k, from.x, from.y, 1, 1, face],
                    [0.9, from.x, from.y, 1, 1, face],
                    [1, to.x, to.y, 1, 1, NO_FACE]
                ]);
            });
            if (fighting) {
                fight(act.spawns, c, shooters, 0.5 * k, 0.9, Math.min(5, 2 + act.spawns.length));
                for (const player of players) tokens.set(player, aim(player, tokens.get(player)!));
            }
            break;
        }
        case 'pick-up':
        case 'search':
        case 'collect': {
            // 分头搜箱柜：每人走到自己那一侧的一个资源箱或资源柜前，面朝它做拾取动作；搜到的资源包用像素图标从箱柜上弹出来、往上飘一点再淡掉；
            // 搜到钥匙、电池这类东西的人接着走到图上它的标记处拾起（闪一圈，东西挂到他身上）。做完停在原地，接着走时从这里并回路线。
            // 示意教程可演示箱柜；关卡的箱柜只能取实机坐标。
            const finders = new Map<string, number>();
            for (const id of act.found) {
                const carrier = carries.find(carry => carry.id === id)?.carrier;
                finders.set(id, carrier !== undefined && players.includes(carrier) ? carrier : players[0]!);
            }
            const crates = new Map<number, {box: Point; stand: Point; mark: Point | null}>();
            players.forEach((player, index) => {
                const {from} = positions.get(player)!;
                const id = [...finders].find(([id, finder]) => finder === player && act.foundAt[id])?.[0],
                    mark = id ? act.foundAt[id]! : null;
                // 关卡里只走到采集过的物品；没有箱柜坐标时不能临时生成一个箱柜。
                const box = spread(rand, area, c, index, count, reach),
                    dx = from.x - box.x,
                    dy = from.y - box.y,
                    length = Math.hypot(dx, dy) || 1;
                const stand = clampInto(area, 10, box.x + (dx / length) * 1.2 * PLAN_UNITS_PER_METRE, box.y + (dy / length) * 1.2 * PLAN_UNITS_PER_METRE);
                crates.set(player, {box, stand, mark});
                const face = angleTo(stand, box);
                const frames: TokenFrame[] = [
                    [0, from.x, from.y, 1, 1, NO_FACE],
                    [0.22, stand.x, stand.y, 1, 1, face],
                    [0.56, stand.x, stand.y, 1, 1, face]
                ];
                if (mark) frames.push([0.7, mark.x, mark.y, 1, 1, NO_FACE], [0.9, mark.x, mark.y, 1, 1, NO_FACE]);
                frames.push([1, frames.at(-1)![1], frames.at(-1)![2], 1, 1, NO_FACE]);
                tokens.set(player, frames);
                pose(player, 0.24, 0.56, 'pickup');
                if (mark) pose(player, 0.72, 0.9, 'pickup');
            });
            // 资源包：消毒与日志在它所在的箱柜上弹出图标牌，不转。
            act.loot.forEach((loot, index) => {
                const player = players[index % count]!,
                    box = crates.get(player)!.box,
                    u = 0.3 + 0.22 * (Math.floor(index / count) / Math.max(1, Math.ceil(act.loot.length / count)));
                if (loot === 'disinfection' || loot === 'log')
                    icon(loot, LOOT_TONE[loot]!, [
                        [u, box.x, box.y - 10, 0.4, 0, 0, 0],
                        [u + 0.06, box.x, box.y - 18, 1, 1, 0, 0],
                        [u + 0.24, box.x, box.y - 24, 1, 1, 0, 0],
                        [u + 0.3, box.x, box.y - 26, 1, 0, 0, 0]
                    ]);
            });
            for (const [id, finder] of finders) {
                const carry = carries.find(carry => carry.id === id),
                    crate = crates.get(finder)!,
                    spot = crate.mark ?? crate.box,
                    glyph = carry?.glyph ?? CARRY_GLYPH[carry?.kind ?? 'objective-item'];
                ripple(spot.x, spot.y, FOUND - 0.04, 0.24, 48, 'ripple', 'ok');
                icon(glyph, 'ok', [
                    [FOUND - 0.05, spot.x, spot.y - 6, 0.3, 0, 0, 0],
                    [FOUND, spot.x, spot.y - 18, 1.3, 1, 0, 0],
                    [FOUND + 0.08, spot.x, spot.y - 18, 1, 0, 0, 0]
                ]);
            }
            break;
        }
        case 'supply': {
            // 主线路过的区域里有资源：队伍不停，区域上淡淡地排出这里有哪些资源（资源包用像素图标），外面一圈虚线和「可选」，过一会儿自己淡出。
            const row = Math.min(act.loot.length, 5),
                gap = 30,
                y = c.y + 30,
                first = sprites.length;
            act.loot.slice(0, 10).forEach((loot, index) => {
                const column = index % row,
                    line = Math.floor(index / row);
                const at = clampInto(area, 14, c.x + (column - (row - 1) / 2) * gap, y + line * gap);
                const u = 0.04 + index * 0.03;
                if (loot === 'disinfection' || loot === 'log')
                    icon(loot, LOOT_TONE[loot]!, [
                        [u, at.x, at.y, 0.4, 0, 0, 0],
                        [u + 0.1, at.x, at.y, 0.9, 0.6, 0, 0],
                        [0.82, at.x, at.y, 0.9, 0.6, 0, 0],
                        [1, at.x, at.y, 0.8, 0, 0, 0]
                    ]);
            });
            const lines = Math.ceil(Math.min(10, act.loot.length) / row),
                radius = Math.max((row * gap) / 2 + 18, (lines * gap) / 2 + 18);
            ring('hold', 'muted', [
                [0, c.x, y + ((lines - 1) * gap) / 2, (radius / 10) * 0.8, 0, 0, 1],
                [0.12, c.x, y + ((lines - 1) * gap) / 2, radius / 10, 0.7, 0, 1],
                [0.82, c.x, y + ((lines - 1) * gap) / 2, radius / 10, 0.7, 0, 1],
                [1, c.x, y + ((lines - 1) * gap) / 2, radius / 10, 0, 0, 1]
            ]);
            sprites.push({
                kind: 'label',
                glyph: null,
                style: null,
                text: {key: 'optional'},
                tone: 'muted',
                frames: [
                    [0.08, c.x, y + (lines - 1) * gap + gap / 2 + 16, 0.7, 0, 0, 0],
                    [0.18, c.x, y + (lines - 1) * gap + gap / 2 + 16, 0.85, 0.85, 0, 0],
                    [0.82, c.x, y + (lines - 1) * gap + gap / 2 + 16, 0.85, 0.85, 0, 0],
                    [1, c.x, y + (lines - 1) * gap + gap / 2 + 16, 0.85, 0, 0, 0]
                ]
            });
            // 路过时的资源预览只是提示：池位紧张时最先让出。
            for (const sprite of sprites.slice(first)) sprite.priority = 0;
            break;
        }
        case 'scan':
        case 'blood': {
            // 扫描：全队跟着扫描圈走、站进圈里（集群是一串小圈，各站一个；移动圈带着人走），圈按进度填满。
            // 警报：门前闪红，每一段扫描都有一波敌人从队伍这一侧（来路与这个区域的另一头）涌来，队员转向他们开火，扫描做完警报就停。
            // 血门：扫描（若有）做完门一开，门后的敌人从门里扇形冲出来，队员在门前排成一线顶住。
            // 不停的警报：扫描做完警报照响，队伍不留在原地——接着的路上边走边打（alarm 段）。
            const shapes = act.scan?.shapes ?? [],
                segments = Math.max(1, shapes.length),
                alarm = !!act.scan?.alarm,
                burst = act.burst,
                unending = act.unending && !burst;
            // 路程会延长动作，战斗阶段仍须先开始再结束；最晚 .8 开始使全部关键帧留在 0–1 内。
            const burstFrom = act.kind === 'blood' ? 0.06 : burst ? Math.min(0.8, Math.max(0.4, 1 - 1 / act.seconds)) : 1,
                scanEnd = burst ? burstFrom - 0.04 : 0.9;
            const scanRadius = (shape: string) => (shape === 'team' ? 52 : shape === 'sustained' ? 46 : shape === 'small' ? 24 : shape === 'cluster' ? 20 : 40);
            // 只有一个原生扫描锚点时，所有阶段共用能容纳最小圈的站位；圈型切换不制造往返路线。
            const smallest = Math.min(...(shapes.length ? shapes : ['big']).filter(shape => shape !== 'cluster').map(scanRadius), 40);
            const clusterReach = standRadius(standBox, c, Math.min(52, smallest - 10));
            const clusterCircles = [0, 1, 2].map(index => ({
                x: c.x + Math.cos((index * Math.PI * 2) / 3 + 0.5) * clusterReach,
                y: c.y + Math.sin((index * Math.PI * 2) / 3 + 0.5) * clusterReach
            }));
            const stationCircles = shapes.includes('cluster') ? clusterCircles : [c];
            const scanStations = formation(
                players.map((_, index) => {
                    const circle = stationCircles[index % stationCircles.length]!,
                        angle = (index * Math.PI) / 2 + Math.PI / 4;
                    return {x: circle.x - c.x + Math.cos(angle) * 10, y: circle.y - c.y + Math.sin(angle) * 10};
                })
            );
            // 移动圈只沿输入路径走；没有路径时不臆造第二个世界落点。
            const moving = shapes.includes('moving') && act.scan?.path?.length ? act.scan.path : [c],
                movingLengths = pathLengths(moving),
                movingTotal = movingLengths.at(-1)!;
            const scanRoute = (segment: number) => {
                if (movingTotal <= EPS)
                    return [
                        {at: 0, point: moving[0]!},
                        {at: 1, point: moving[0]!}
                    ];
                const from = (movingTotal * segment) / segments,
                    to = (movingTotal * (segment + 1)) / segments;
                const distances = [from, ...movingLengths.filter(distance => distance > from && distance < to), to];
                return distances.map(distance => ({
                    at: to > from ? (distance - from) / (to - from) : 0,
                    point: pointOf({player: 0, points: moving, lengths: movingLengths}, distance)
                }));
            };
            const frames = new Map<number, TokenFrame[]>(
                players.map(player => {
                    const {from} = positions.get(player)!;
                    return [player, [[0, from.x, from.y, 1, 1, NO_FACE]]];
                })
            );
            for (let segment = 0; segment < segments && act.kind === 'scan'; segment++) {
                // 投影里没有构型的任务扫描（shapes 为空）画一个普通扫描圈。
                const shape = shapes[segment] ?? 'big',
                    u0 = 0.08 + (scanEnd - 0.08) * (segment / segments),
                    u1 = 0.08 + (scanEnd - 0.08) * ((segment + 1) / segments);
                const radius = scanRadius(shape);
                // 数据只给这一处扫描锚点，不伪造下一段或移动圈的世界落点。集群的子圈只调整呈现。
                const center = c,
                    circles: Point[] = shape === 'cluster' ? clusterCircles : [center];
                const route = scanRoute(segment),
                    first = route[0]!.point,
                    last = route.at(-1)!.point;
                for (const circle of circles) {
                    const end = circle,
                        style: RingStyle = alarm ? 'alarm' : 'scan',
                        tone = alarm ? 'danger' : 'info';
                    ring(style, tone, [
                        [u0, circle.x + first.x - c.x, circle.y + first.y - c.y, radius / 10, 0, 0, 0],
                        ...route.map(
                            ({at, point}): SpriteFrame => [
                                u0 + 0.04 + (u1 - u0 - 0.08) * at,
                                circle.x + point.x - c.x,
                                circle.y + point.y - c.y,
                                radius / 10,
                                1,
                                0,
                                at
                            ]
                        ),
                        [u1, end.x + last.x - c.x, end.y + last.y - c.y, (radius / 10) * (shape === 'sustained' ? 1.25 : 1.1), 0, 0, 1]
                    ]);
                }
                const shooters = new Map<number, Point>();
                const stations = scanStations;
                players.forEach((player, index) => {
                    const at = stations[index]!,
                        end = at;
                    const face = alarm ? facing(at) : NO_FACE;
                    if (movingTotal > 0)
                        for (const position of route)
                            frames
                                .get(player)!
                                .push([u0 + 0.04 + (u1 - u0 - 0.08) * position.at, at.x + position.point.x - c.x, at.y + position.point.y - c.y, 1, 1, face]);
                    else frames.get(player)!.push([u0 + 0.04, at.x, at.y, 1, 1, face], [u1 - 0.04, end.x, end.y, 1, 1, face]);
                    shooters.set(player, at);
                });
                // 这一段扫描的那一波：在圈填满之前打完。
                if (alarm) fight(act.spawns, center, shooters, u0 + 0.02, u1 - 0.06, Math.min(4, 1 + act.spawns.length));
            }
            if (alarm) {
                const until = unending ? 0.98 : scanEnd;
                for (let u = 0.06; u < until - 0.2; u += 0.24) ripple(c.x, c.y, u, 0.3, 80, 'alarm', 'danger');
            }
            if (burst) {
                // 门前顶住：队员在门与来路之间排成一线，面朝门。
                const dx = c.x - burst.x,
                    dy = c.y - burst.y,
                    length = Math.hypot(dx, dy) || 1,
                    back = Math.max(110, length);
                const base = {x: burst.x + (dx / length) * back, y: burst.y + (dy / length) * back};
                const shooters = new Map<number, Point>();
                players.forEach((player, index) => {
                    const side = (index - (count - 1) / 2) * 22,
                        at = clampInto(area, 12, base.x - (dy / length) * side, base.y + (dx / length) * side),
                        face = angleTo(at, burst);
                    frames.get(player)!.push([burstFrom + 0.04, at.x, at.y, 1, 1, face], [0.92, at.x, at.y, 1, 1, face]);
                    shooters.set(player, at);
                });
                icon('blood', 'danger', [
                    [burstFrom, burst.x, burst.y, 0.4, 0, 0, 0],
                    [burstFrom + 0.06, burst.x, burst.y, 1.5, 1, 0, 0],
                    [burstFrom + 0.2, burst.x, burst.y, 1, 0, 0, 0]
                ]);
                ripple(burst.x, burst.y, burstFrom + 0.02, 0.22, 60, 'ripple', 'danger');
                fight([burst], base, shooters, burstFrom + 0.06, 0.92, 5, true);
            }
            if (act.mines) {
                // 地雷埋在敌人来的路上：血门在门前，警报在来怪的方向。
                const toward =
                    burst ??
                    (act.spawns.length
                        ? act.spawns.reduce((best, spawn) => (Math.hypot(spawn.x - c.x, spawn.y - c.y) < Math.hypot(best.x - c.x, best.y - c.y) ? spawn : best))
                        : c);
                const mine = {x: c.x + (toward.x - c.x) * 0.4, y: c.y + (toward.y - c.y) * 0.4};
                icon('mine', 'warn', [
                    [0.02, mine.x, mine.y, 0.3, 0, 0, 0],
                    [0.08, mine.x, mine.y, 1, 1, 0, 0],
                    [0.9, mine.x, mine.y, 1, 1, 0, 0],
                    [0.96, mine.x, mine.y, 1, 0, 0, 0]
                ]);
            }
            for (const player of players) {
                const {from} = positions.get(player)!;
                frames.get(player)!.push([1, from.x, from.y, 1, 1, NO_FACE]);
                tokens.set(player, aim(player, frames.get(player)!));
            }
            break;
        }
        case 'terminal': {
            // 终端：一人走到终端前操作（终端闪、提示符闪烁，有指令时冒出代码），其他人在旁边警戒。
            const operator = players[0]!,
                desk = fitStand(standBox, {x: c.x, y: c.y + 26}, 12);
            players.forEach((player, index) => {
                const {from} = positions.get(player)!;
                if (player === operator) {
                    // 操作的人面朝终端打字。
                    tokens.set(player, visitFrames(from, desk, 0.25, 0.85, angleTo(desk, c)));
                    pose(player, 0.27, 0.85, 'type');
                    return;
                }
                tokens.set(player, visitFrames(from, spread(rand, area, desk, index, count, 46), 0.3, 0.85));
            });
            ripple(c.x, c.y, 0.25, 0.3, 46, 'ripple', 'accent');
            ripple(c.x, c.y, 0.55, 0.3, 46, 'ripple', 'accent');
            icon('terminal', 'accent', [
                [0.25, c.x, c.y - 30, 0.5, 0, 0, 0],
                [0.3, c.x, c.y - 30, 1, 1, 0, 0],
                [0.4, c.x, c.y - 30, 1, 0.35, 0, 0],
                [0.5, c.x, c.y - 30, 1, 1, 0, 0],
                [0.6, c.x, c.y - 30, 1, 0.35, 0, 0],
                [0.7, c.x, c.y - 30, 1, 1, 0, 0],
                [0.85, c.x, c.y - 30, 1, 0, 0, 0]
            ]);
            if (act.commands)
                icon('code', 'accent', [
                    [0.45, c.x + 22, c.y - 30, 0.4, 0, 0, 0],
                    [0.55, c.x + 30, c.y - 44, 1, 1, 0, 0],
                    [0.8, c.x + 30, c.y - 50, 1, 0, 0, 0]
                ]);
            // 在这台终端关掉不停的警报：输完指令一圈绿色波纹，挂「关掉警报」。
            if (act.alarmOff) {
                ripple(c.x, c.y, 0.78, 0.2, 80, 'ripple', 'ok');
                label({key: 'alarmOff'}, 'ok', c.x, c.y, 66, 0.5, 1);
            }
            break;
        }
        case 'alarm': {
            // 不停的警报还在响：队伍不停下，比平常慢一点沿路线往前走，边走边转身开火；敌人从刷怪的那一侧一只接一只追上来，被打倒；
            // 来怪的门口亮着来怪标记。「警报不停」的状态牌跟着队伍走（播放器按队伍状态挂）。
            const steps = Math.max(2, Math.ceil(act.jump / 36));
            const at = (player: number, u: number) => along(player, act.at + act.jump * Math.max(0, Math.min(1, u)));
            players.forEach(player => {
                const frames: TokenFrame[] = [];
                for (let index = 0; index <= steps; index++) {
                    const u = index / steps,
                        point = at(player, u);
                    frames.push([u, point.x, point.y, 1, 1, NO_FACE]);
                }
                tokens.set(player, frames);
            });
            const seconds = act.seconds || 1,
                enemies = Math.max(2, Math.min(8, Math.round(seconds * 2.4)));
            fight(act.spawns, centerOf(at), {players, at}, 0.02, 0.98, enemies, false, Math.min(0.5, 1.1 / seconds));
            for (const player of players) tokens.set(player, aim(player, tokens.get(player)!));
            break;
        }
        case 'sneak': {
            // 潜行：照常的步速沿路一直走过去（像素小人用潜行动作），不停、不减速、不开火；路线拐点由时间表补进关键帧，整段匀速。
            // 休眠的敌人是睡着的像素敌人，原地不动，外面一圈虚线是别惊醒它的范围，下方写它们是什么。「潜行通过」的状态牌跟着队伍走。
            players.forEach(player => {
                const a = along(player, act.at),
                    b = along(player, act.at + act.jump);
                tokens.set(player, [
                    [0, a.x, a.y, 1, 1, NO_FACE],
                    [1, b.x, b.y, 1, 1, NO_FACE]
                ]);
            });
            sleepers(act.sleepers, act.enemies);
            break;
        }
        case 'clear': {
            // 清怪（照原型）：区域里写明要清的普通敌群画几只代表（不是实际只数），睡着躺在原地；队员拿锤子一只只敲掉——
            // 小怪一人过去敲，大怪（大壮、大姐、触手一族……）两人一左一右围住一起敲，谁先到谁先上（按到达时间分配），各自出手有先后。
            // 写明要杀的首领（母体、坦克……）：首领像素图挂血条（上限取原生生命值），醒来朝队伍逼近，全队错开先后开枪，
            // 每打中一枪血条掉一格，打空倒下冒烟；母体掉血到三分之二和三分之一时各放一窝崽子扑向队伍，被打掉。打完从站的地方接着走。
            // 潜行里顺手打掉（quiet）：照样一只只近战敲掉，被敲的敌人到死都睡着，其余的不惊醒。
            const speed = WALK_SPEED * WALK_RATE,
                metre = PLAN_UNITS_PER_METRE;
            const travel = (a: Point, b: Point) => {
                const distance = Math.hypot(b.x - a.x, b.y - a.y);
                return distance < 1 ? 0 : Math.max(0.2, distance / speed);
            };
            const at = new Map(players.map(player => [player, positions.get(player)!.from])),
                free = new Map(players.map(player => [player, 0]));
            /** 队员的行程（秒）：[时刻, x, y, 朝向]。 */
            const moves = new Map<number, [number, number, number, number][]>(
                players.map(player => {
                    const from = positions.get(player)!.from;
                    return [player, [[0, from.x, from.y, NO_FACE]]];
                })
            );
            const go = (player: number, leave: number, to: Point, arrive: number, face = NO_FACE) => {
                const list = moves.get(player)!,
                    here = at.get(player)!;
                // 下一个出手位置离脚下不到一米：原地转身出手，不挪半步再挪回来。
                if (Math.hypot(to.x - here.x, to.y - here.y) < metre) to = here;
                if (leave > list.at(-1)![0] + EPS) list.push([leave, here.x, here.y, NO_FACE]);
                list.push([arrive, to.x, to.y, face]);
                at.set(player, to);
            };
            const hold = (player: number, until: number, face: number) => {
                const here = at.get(player)!;
                moves.get(player)!.push([until, here.x, here.y, face]);
                free.set(player, until);
            };
            // 代表敌人：种类按区域写明要清的敌群（大怪在前），最多五只。
            const kinds = representatives(wave),
                smallKinds = kinds.filter(name => !pairMelee(name));
            // 敌人放在队员能站的区域范围里（原生位置贴着区域边缘时往里挪一点），近战的人才能真的贴上去敲。
            const victims = act.victims.slice(0, REPRESENTATIVES).map((spot, index) => ({
                spot: fitStand(area, spot, 12),
                name: index < kinds.length ? kinds[index]! : nameAt(smallKinds.length ? smallKinds : kinds, index)
            }));
            const team = {
                x: [...at.values()].reduce((sum, point) => sum + point.x, 0) / count,
                y: [...at.values()].reduce((sum, point) => sum + point.y, 0) / count
            };
            victims.sort((a, b) => Math.hypot(a.spot.x - team.x, a.spot.y - team.y) - Math.hypot(b.spot.x - team.x, b.spot.y - team.y));
            type Kill = {spot: Point; name: string | null; strike: number; die: number};
            const kills: Kill[] = [];
            for (const victim of victims) {
                const pair = pairMelee(victim.name) && count >= 2,
                    target = victim.spot;
                const ranked = players
                    .map(player => ({player, arrive: free.get(player)! + travel(at.get(player)!, target)}))
                    .sort((a, b) => a.arrive - b.arrive)
                    .slice(0, pair ? 2 : 1);
                const lead = at.get(ranked[0]!.player)!,
                    dx = target.x - lead.x,
                    dy = target.y - lead.y,
                    length = Math.hypot(dx, dy) || 1,
                    ax = dx / length,
                    ay = dy / length;
                const spots = pair
                    ? [-1, 1].map(side =>
                          fitStand(
                              area,
                              {x: target.x - ax * 0.3 * metre - ay * side * PAIR_SIDE * metre, y: target.y - ay * 0.3 * metre + ax * side * PAIR_SIDE * metre},
                              8
                          )
                      )
                    : [fitStand(area, {x: target.x - ax * MELEE_REACH * metre, y: target.y - ay * MELEE_REACH * metre}, 8)];
                const arrivals = ranked.map(({player}, index) => free.get(player)! + travel(at.get(player)!, spots[index]!));
                // 两人围住：先到的人等另一个人到位再一起敲；一人近战：到了就敲。出手各晚一点点。
                const ready = Math.max(...arrivals),
                    swing = pair ? MELEE_BIG : MELEE_SMALL;
                let strike = Infinity,
                    end = 0;
                ranked.forEach(({player}, index) => {
                    const spot = spots[index]!,
                        face = angleTo(spot, target),
                        start = (pair ? ready : arrivals[index]!) + rand() * REACTION;
                    go(player, free.get(player)!, spot, arrivals[index]!, face);
                    if (start > arrivals[index]! + EPS) hold(player, start, face);
                    pose(player, start, start + swing, 'melee');
                    hold(player, start + swing, face);
                    strike = Math.min(strike, start);
                    end = Math.max(end, start + swing);
                });
                kills.push({spot: target, name: victim.name, strike, die: end - swing * 0.12});
            }
            // 没轮到近战的人往前跟一点，站在第一只代表敌人和队伍之间警戒（站进区域里，不贴着门通道的边）。
            if (kills.length)
                for (const player of players)
                    if (moves.get(player)!.length === 1) {
                        const first = kills[0]!.spot,
                            here = at.get(player)!,
                            spot = fitStand(area, {x: here.x + (first.x - here.x) * 0.45, y: here.y + (first.y - here.y) * 0.45}, 12);
                        go(player, 0.1, spot, 0.1 + travel(here, spot), angleTo(spot, first));
                        free.set(player, 0.1 + travel(here, spot));
                    }
            // 首领：一只接一只，近战打完以后（或一开始就）开打。
            type BossFight = {boss: (typeof act.bosses)[number]; awake: number; die: number; end: Point; hits: number[]; shots: {player: number; t: number}[]};
            const bossFights: BossFight[] = [];
            let clock = Math.max(0.15, ...[...free.values()]);
            for (const boss of act.bosses) {
                const awake = clock + (boss.asleep ? 0.35 : 0.1),
                    length = 3.6 + (boss.brood ? 1.8 : 0);
                const crowd = {
                    x: [...at.values()].reduce((sum, point) => sum + point.x, 0) / count,
                    y: [...at.values()].reduce((sum, point) => sum + point.y, 0) / count
                };
                const end = {x: boss.at.x + (crowd.x - boss.at.x) * 0.35, y: boss.at.y + (crowd.y - boss.at.y) * 0.35};
                // 每人开火的先后不同（真人反应有快慢），之后按自己的节奏一枪一枪打；最后一枪打空血条。
                const shots: {player: number; t: number}[] = [];
                players
                    .filter(player => !holding.has(player))
                    .forEach((player, index) => {
                        let t = awake + 0.2 + index * 0.12 + rand() * 0.15;
                        while (t < awake + length) {
                            shots.push({player, t});
                            t += BOSS_FIRE * (0.85 + rand() * 0.3);
                        }
                    });
                shots.sort((a, b) => a.t - b.t);
                const die = shots.at(-1)?.t ?? awake + length;
                for (const player of players) hold(player, die + 0.15, angleTo(at.get(player)!, end));
                bossFights.push({boss, awake, die, end, hits: shots.map(shot => shot.t), shots});
                clock = die + 0.3;
            }
            // 这一段需要的时长：近战与首领都打完再留一点；动作短于此时整段按比例压进动作时长（仍受积木上限约束）。
            needed = Math.max(...[...free.values()], clock, ...kills.map(kill => kill.die + PUFF_SECONDS * 0.6)) + 0.2;
            const span = Math.max(needed, seconds),
                uOf = (time: number) => Math.min(1, time / span);
            for (const player of players) {
                const list = moves.get(player)!;
                tokens.set(player, [
                    ...list.map(([time, x, y, face]): TokenFrame => [uOf(time), x, y, 1, 1, face]),
                    [1, list.at(-1)![1], list.at(-1)![2], 1, 1, list.at(-1)![3]]
                ]);
                for (const window of poses.get(player) ?? []) {
                    window.u0 = uOf(window.u0);
                    window.u1 = uOf(window.u1);
                }
            }
            for (const kill of kills) {
                const face = angleTo(kill.spot, team);
                enemy(
                    kill.name,
                    [
                        [0, kill.spot.x, kill.spot.y, 0, face, 0],
                        [uOf(0.12), kill.spot.x, kill.spot.y, 1, face, 0],
                        [uOf(kill.die), kill.spot.x, kill.spot.y, 1, face, 0]
                    ],
                    act.quiet
                        ? [{u: 0, action: 'sleep', alert: false}]
                        : [
                              {u: 0, action: 'sleep', alert: false},
                              {u: uOf(kill.strike), action: 'stand', alert: true}
                          ],
                    uOf(kill.die)
                );
            }
            for (const fight_ of bossFights) {
                const {boss, awake, die, end} = fight_;
                const route = [boss.at, end],
                    lengths = pathLengths(route),
                    k = (time: number) => Math.max(0, Math.min(1, (time - awake) / (die - awake)));
                const face = angleTo(boss.at, end);
                enemy(
                    boss.name,
                    [
                        [0, boss.at.x, boss.at.y, 0, face, 0],
                        [uOf(0.15), boss.at.x, boss.at.y, 1, face, 0],
                        [uOf(awake), boss.at.x, boss.at.y, 1, face, 0],
                        [uOf(die), end.x, end.y, 1, face, 0]
                    ],
                    boss.asleep
                        ? [
                              {u: 0, action: 'sleep', alert: false},
                              {u: uOf(awake), action: 'walk', alert: true}
                          ]
                        : [{u: 0, action: 'walk', alert: true}],
                    uOf(die),
                    {hits: fight_.hits.map(uOf), health: enemyHealth(boss.name)}
                );
                // 被惊醒：一圈红色波纹。
                if (boss.asleep) ripple(boss.at.x, boss.at.y, uOf(awake), uOf(awake + 0.4) - uOf(awake), 50, 'ripple', 'danger');
                for (const shot of fight_.shots)
                    tracer(shot.player, at.get(shot.player)!, alongRoute(route, lengths, k(shot.t)), uOf(shot.t), Math.min(0.025, uOf(0.08)));
                // 母体：血掉到三分之二、三分之一时各放一窝崽子，从母体身边扑向队伍，被打掉。
                if (boss.brood) {
                    const shooters = new Map(players.map(player => [player, at.get(player)!])),
                        crowd = {
                            x: [...shooters.values()].reduce((sum, point) => sum + point.x, 0) / count,
                            y: [...shooters.values()].reduce((sum, point) => sum + point.y, 0) / count
                        };
                    for (const share of [1 / 3, 2 / 3]) {
                        const time = awake + (die - awake) * share,
                            from = alongRoute(route, lengths, k(time));
                        fight([from], crowd, shooters, uOf(time), uOf(Math.min(die, time + (die - awake) / 3)), 3, true, 0.55, ['崽子'], boss.at);
                    }
                }
            }
            for (const player of players) tokens.set(player, aim(player, tokens.get(player)!));
            break;
        }
        case 'objective': {
            const type = act.objective ?? '';
            const reactor = /^Reactor/.test(type);
            const uplink = /Uplink/.test(type),
                terminal = /Terminal/.test(type) && !uplink,
                hsu = /HSU/.test(type);
            if (reactor) {
                // 启动／预热只演启动。守波、读码和提交由各自的原生阶段动作演。
                icon('reactor', 'info', [
                    [0, c.x, c.y - 48, 0.4, 0, 0, 0],
                    [0.12, c.x, c.y - 48, 1, 1, 0, 0],
                    [0.85, c.x, c.y - 48, 1, 1, 0, 0],
                    [1, c.x, c.y - 48, 1, 0, 0, 0]
                ]);
                ripple(c.x, c.y, 0.2, 0.3, 44, 'glow', 'info');
                const spots = formation(
                    players.map((_, index) => {
                        const angle = (index * Math.PI) / 2 + Math.PI / 4;
                        return {x: Math.cos(angle) * 38, y: Math.sin(angle) * 38};
                    })
                );
                const shooters = new Map<number, Point>();
                players.forEach((player, index) => {
                    const {from} = positions.get(player)!,
                        at = spots[index]!;
                    shooters.set(player, at);
                    tokens.set(player, visitFrames(from, at, 0.2, 0.8));
                });
                if (act.spawns.length) fight(act.spawns, c, shooters, 0.2, 0.85, Math.min(6, 2 + act.spawns.length * 2));
                break;
            }
            // HSU 取样 / 激活：全队围住 HSU 站圈；上行链路：终端发出信号波；终端任务：一人操作。
            const glyph: Glyph = hsu ? 'flask' : uplink ? 'uplink' : terminal ? 'terminal' : 'objective-item';
            ring('scan', uplink ? 'accent' : 'ok', [
                [0.1, c.x, c.y, 3.6, 0, 0, 0],
                [0.15, c.x, c.y, 3.6, 1, 0, 0],
                [0.85, c.x, c.y, 3.6, 1, 0, 1],
                [0.9, c.x, c.y, 4, 0, 0, 1]
            ]);
            if (uplink) for (const u of [0.2, 0.4, 0.6]) ripple(c.x, c.y, u, 0.25, 60, 'ripple', 'accent');
            icon(glyph, uplink || terminal ? 'accent' : 'ok', [
                [0.1, c.x, c.y - 48, 0.4, 0, 0, 0],
                [0.18, c.x, c.y - 48, 1, 1, 0, 0],
                [0.85, c.x, c.y - 48, 1, 1, 0, 0],
                [0.95, c.x, c.y - 56, 1.4, 0, 0, 0]
            ]);
            ripple(c.x, c.y, 0.85, 0.15, 60, 'ripple', 'ok');
            // 任务启动时来一波（数据里有 objective-activate 波次）：围着目标的人转向来怪的门开火；操作的人不停手。
            const shooters = new Map<number, Point>();
            const spots = formation(
                players.map((_, index) => {
                    const angle = (index * Math.PI) / 2 + Math.PI / 4,
                        distance = (terminal || uplink) && index === 0 ? 18 : 28;
                    return {x: Math.cos(angle) * distance, y: Math.sin(angle) * distance};
                })
            );
            players.forEach((player, index) => {
                const {from} = positions.get(player)!,
                    at = spots[index]!,
                    busy = (terminal || uplink) && index === 0;
                const face = busy ? angleTo(at, c) : facing(at);
                if (!busy) shooters.set(player, at);
                else pose(player, 0.17, 0.88, 'type');
                tokens.set(player, visitFrames(from, at, 0.15, 0.88, face));
            });
            if (act.spawns.length) {
                fight(act.spawns, c, shooters, 0.2, 0.85, Math.min(6, 2 + act.spawns.length * 2));
                for (const player of players) tokens.set(player, aim(player, tokens.get(player)!));
            }
            break;
        }
        case 'shoot': {
            const target = act.to ?? act.spawns[0] ?? act.victims[0];
            if (!target) throw new Error('Shoot animation needs an explicit target');
            players.forEach((player, index) => {
                const origin = positions.get(player)!.from;
                tracer(player, origin, target, 0.55 + index * 0.08, 0.08);
                tokens.set(player, aim(player, still(player)));
            });
            break;
        }
        case 'hold': {
            // 守点：全队一起到守位，转向来怪的门，脚下一圈虚线守点圈；敌人从这个区域的门涌来，被守着的人击倒。
            ring('hold', 'warn', [
                [0.05, c.x, c.y, 0.5, 0, 0, 0],
                [0.25, c.x, c.y, 6, 0.9, 0, 1],
                [0.85, c.x, c.y, 6, 0.9, 0, 1],
                [1, c.x, c.y, 6.4, 0, 0, 1]
            ]);
            const shooters = new Map<number, Point>(),
                frames = new Map<number, TokenFrame[]>();
            const spots = formation(
                players.map((_, index) => {
                    const spawn = act.spawns[index % Math.max(1, act.spawns.length)] ?? c,
                        dx = spawn.x - c.x,
                        dy = spawn.y - c.y,
                        length = Math.hypot(dx, dy) || 1,
                        side = (index - (count - 1) / 2) * 16;
                    return {x: (dx / length) * 34 - (dy / length) * side, y: (dy / length) * 34 + (dx / length) * side};
                })
            );
            players.forEach((player, index) => {
                const {from} = positions.get(player)!,
                    spawn = act.spawns[index % Math.max(1, act.spawns.length)] ?? c;
                const at = spots[index]!;
                const face = act.spawns.length ? angleTo(at, spawn) : NO_FACE;
                shooters.set(player, at);
                frames.set(player, visitFrames(from, at, 0.25, 0.85, face));
            });
            // 守得越久来的越多（分头守点时要守到另一队那一轮反应堆打完）。
            fight(act.spawns, c, shooters, 0.3, 0.85, Math.min(8, 2 + act.spawns.length + Math.floor(Math.max(0, act.seconds - 1.5))));
            for (const [player, list] of frames) tokens.set(player, aim(player, list));
            break;
        }
        case 'ambush': {
            // 原生事件刷出的一波（开门、靠近门、终端指令……）：全队在原地转向来怪的方向，敌人扑来被打倒。
            const shooters = new Map<number, Point>(),
                frames = new Map<number, TokenFrame[]>();
            players.forEach((player, index) => {
                const {from} = positions.get(player)!,
                    spawn = act.spawns[index % Math.max(1, act.spawns.length)] ?? c;
                const dx = spawn.x - c.x,
                    dy = spawn.y - c.y,
                    length = Math.hypot(dx, dy) || 1,
                    side = (index - 1.5) * 16;
                const at = clampInto(area, 14, c.x - (dx / length) * 18 - (dy / length) * side, c.y - (dy / length) * 18 + (dx / length) * side);
                const face = act.spawns.length ? angleTo(at, spawn) : NO_FACE;
                shooters.set(player, at);
                frames.set(player, visitFrames(from, at, 0.15, 0.88, face));
            });
            fight(act.spawns, c, shooters, 0.15, 0.85, Math.min(6, 2 + act.spawns.length * 2));
            for (const [player, list] of frames) tokens.set(player, aim(player, list));
            break;
        }
        case 'warp': {
            // 跃迁：在原地旋转缩小消失，在落点放大出现。
            const to = act.to ?? c;
            icon('warp', 'accent', [
                [0, c.x, c.y, 0.4, 0, 0, 0],
                [0.15, c.x, c.y, 1.4, 1, 0, 0],
                [0.45, c.x, c.y, 0.4, 0, 360, 0]
            ]);
            icon('warp', 'accent', [
                [0.5, to.x, to.y, 0.4, 0, 0, 0],
                [0.65, to.x, to.y, 1.4, 1, 180, 0],
                [0.95, to.x, to.y, 0.4, 0, 540, 0]
            ]);
            players.forEach(player => {
                const {from, to: end} = positions.get(player)!;
                tokens.set(player, [
                    [0, from.x, from.y, 1, 1, NO_FACE],
                    [0.42, from.x, from.y, 0.1, 0, NO_FACE],
                    [0.58, end.x, end.y, 0.1, 0, NO_FACE],
                    [1, end.x, end.y, 1, 1, NO_FACE]
                ]);
            });
            break;
        }
        case 'gap': {
            // 穿过没有地形路线的门：队员在这一侧淡出，再在另一侧淡入。不画中间的路。
            players.forEach(player => {
                const {from, to: end} = positions.get(player)!;
                tokens.set(player, [
                    [0, from.x, from.y, 1, 1, NO_FACE],
                    [0.18, from.x, from.y, 0.6, 0, NO_FACE],
                    [0.82, end.x, end.y, 0.6, 0, NO_FACE],
                    [1, end.x, end.y, 1, 1, NO_FACE]
                ]);
            });
            break;
        }
        case 'extract': {
            // 撤离：全队收拢到撤离点；有撤离扫描时站进扫描圈等它填满（拉警报或有追兵时转向来怪的门开火），
            // 然后脉冲一圈，向上离场淡出，撤离点挂上「撤离完成」。
            const base = Math.min(1, 1.3 / act.seconds),
                hold = 1 - base,
                alarm = !!act.scan?.alarm;
            const at = (u: number) => hold + u * base;
            if (act.scan)
                ring(alarm ? 'alarm' : 'scan', alarm ? 'danger' : 'info', [
                    [0.08, c.x, c.y, 4.4, 0, 0, 0],
                    [0.12, c.x, c.y, 4.4, 1, 0, 0],
                    [hold - 0.02, c.x, c.y, 4.4, 1, 0, 1],
                    [hold + 0.02, c.x, c.y, 4.8, 0, 0, 1]
                ]);
            ripple(c.x, c.y, at(0.32), 0.3 * base, 70, 'ripple', 'ok');
            ripple(c.x, c.y, at(0.5), 0.3 * base, 70, 'ripple', 'ok');
            icon('extract', 'ok', [
                [at(0.3), c.x, c.y - 20, 0.4, 0, 0, 0],
                [at(0.4), c.x, c.y - 34, 1.2, 1, 0, 0],
                [at(0.85), c.x, c.y - 70, 1, 0, 0, 0]
            ]);
            sprites.push({
                kind: 'label',
                glyph: null,
                style: null,
                text: {key: 'extracted'},
                tone: 'ok',
                frames: [
                    [at(0.82), c.x + 8, c.y + 38, 0.6, 0, 0, 0],
                    [at(0.95), c.x + 8, c.y + 38, 1, 1, 0, 0]
                ],
                hold: true
            });
            const shooters = new Map<number, Point>();
            const spots = formation(
                players.map((_, index) => ({x: (index % 2 ? 1 : -1) * (act.scan ? 16 : 9), y: (index < 2 ? -1 : 1) * (act.scan ? 16 : 9)}))
            );
            players.forEach((player, index) => {
                const {from} = positions.get(player)!,
                    spot = spots[index]!,
                    dx = spot.x - c.x,
                    dy = spot.y - c.y;
                const face = hold > 0 ? facing(spot) : NO_FACE;
                shooters.set(player, spot);
                tokens.set(player, [
                    [0, from.x, from.y, 1, 1, NO_FACE],
                    ...(hold > 0 ? [[0.1, spot.x, spot.y, 1, 1, face] as TokenFrame, [hold, spot.x, spot.y, 1, 1, face] as TokenFrame] : []),
                    [at(0.32), c.x + dx, c.y + dy, 1, 1, NO_FACE],
                    [at(0.6), c.x + dx, c.y + dy, 1, 1, NO_FACE],
                    [at(0.9), c.x + dx, c.y + dy, 1, 0, NO_FACE],
                    [1, c.x + dx, c.y + dy, 1, 0, NO_FACE]
                ]);
            });
            if (hold > 0 && act.spawns.length) {
                fight(act.spawns, c, shooters, 0.12, hold - 0.02, Math.min(6, 2 + act.spawns.length * 2));
                for (const player of players) tokens.set(player, aim(player, tokens.get(player)!));
            }
            break;
        }
        case 'threat': {
            icon('threat', 'danger', [
                [0, c.x, c.y - 40, 0.4, 0, 0, 0],
                [0.15, c.x, c.y - 46, 1.3, 1, 0, 0],
                [0.7, c.x, c.y - 46, 1, 1, 0, 0],
                [1, c.x, c.y - 50, 1, 0, 0, 0]
            ]);
            break;
        }
        case 'effect': {
            const block = guidePrimitive(primitive);
            if (primitive === 'enemy.sleeping' || primitive === 'enemy.waking' || primitive === 'enemy.scout') {
                const spots = act.sleepers.length ? act.sleepers : act.victims,
                    names = act.enemies.length ? act.enemies : act.sleeping;
                for (const [index, spot] of spots.slice(0, REPRESENTATIVES).entries()) {
                    const sleeping = primitive === 'enemy.sleeping',
                        waking = primitive === 'enemy.waking';
                    const path =
                        act.to && !sleeping ? enemyPath(space, act.zone, spot, act.to, act.openZones) : {status: 'ready' as const, points: [spot, spot]};
                    const route = path.status === 'ready' ? path.points : [spot, spot],
                        lengths = pathLengths(route),
                        length = lengths.at(-1)! || 1;
                    const frames: FigureFrame[] = [
                        [0, spot.x, spot.y, 0, NO_FACE, 0],
                        [0.08, spot.x, spot.y, 1, NO_FACE, 0]
                    ];
                    for (let at = 1; at < route.length; at++) frames.push([0.2 + (0.7 * lengths[at]!) / length, route[at]!.x, route[at]!.y, 1, NO_FACE, 0]);
                    const end = route.at(-1)!;
                    frames.push([1, end.x, end.y, 0, NO_FACE, 0]);
                    enemy(
                        nameAt(names, index),
                        frames,
                        waking
                            ? [
                                  {u: 0, action: 'sleep', alert: false},
                                  {u: 0.2, action: act.to ? 'walk' : 'stand', alert: true}
                              ]
                            : [{u: 0, action: sleeping ? 'sleep' : act.to ? 'walk' : 'stand', alert: false}],
                        null
                    );
                }
            } else if (primitive === 'wave.stop') label({key: 'alarmOff'}, 'ok', c.x, c.y, 30, 0.04, 0.96);
            else
                icon(block.glyph, block.tone, [
                    [0, c.x, c.y, 0.5, 0, 0, 0],
                    [0.1, c.x, c.y, 1, 1, 0, 0],
                    [0.85, c.x, c.y, 1, 1, 0, 1],
                    [1, c.x, c.y, 1, 0, 0, 1]
                ]);
            break;
        }
    }
    if (act.concurrent) {
        for (const player of players) {
            const frames: TokenFrame[] = [];
            for (let index = 0; index <= 8; index++) {
                const u = index / 8,
                    point = along(player, Math.max(0, act.at - act.jump) + act.jump * u);
                frames.push([u, point.x, point.y, 1, 1, NO_FACE]);
            }
            tokens.set(player, frames);
        }
    }
    for (const player of players) if (!tokens.has(player) && act.kind !== 'threat') tokens.set(player, still(player));
    // 任意机制都能拉起波次（包括终端、拾取和设备）；遗漏的方向由同一个交火积木补齐。
    const waveSources = [...act.spawns, ...act.chased].filter(
        (point, index, list) => list.findIndex(other => other.x === point.x && other.y === point.y) === index
    );
    const pendingWaves = waveSources.filter(
        point => !figures.some(figure => figure.spawn && !figure.spawnParent && figure.spawn.x === point.x && figure.spawn.y === point.y)
    );
    if (pendingWaves.length && act.seconds > 0 && tokens.size) {
        const move = {players, at: (player: number, u: number) => tokenAt(tokens.get(player)!, u)};
        fight(pendingWaves, centerOf(move.at), move, 0.04, 0.96, Math.max(2, pendingWaves.length));
        for (const player of players) tokens.set(player, aim(player, tokens.get(player)!));
    }
    // 这里还活着的休眠敌人（交火、搜找……时）：留在原地，不追也不倒下；潜行段自己画。
    if (act.kind !== 'sneak' && act.seconds > 0) sleepers(act.sleepers, act.sleeping);
    // 插电池、插钥匙、放下大件：拾取动作（弯腰）。
    if (act.kind === 'insert' || act.kind === 'set-down') for (const player of players) pose(player, 0.1, 0.9, 'pickup');
    // 攻略写明的防守工具：泡沫糊在这扇门上，哨戒炮架在守点旁，动作一开始就放好，演到动作结束。
    if (act.defense?.length && act.seconds > 0)
        for (const entry of act.defense) {
            const x = entry.at.x + (entry.kind === 'sentry' ? 30 : 0),
                y = entry.at.y + (entry.kind === 'sentry' ? -24 : 0);
            icon(entry.kind, 'warn', [
                [0.04, x, y, 0.4, 0, 0, 0],
                [0.12, x, y, 0.8, 1, 0, 0],
                [0.94, x, y, 0.8, 1, 0, 0],
                [1, x, y, 0.8, 0, 0, 0]
            ]);
        }
    // 原生事件改了雾或灯光：整个区域缓缓扩开一圈（雾偏冷色、灯光偏暖色），图例写明是哪一种。
    if (act.world?.length)
        for (const [index, kind] of act.world.entries())
            ripple(c.x, c.y, 0.1 + index * 0.15, 0.75, Math.max(60, Math.min(area.width, area.height) * 0.6), 'glow', kind === 'fog' ? 'info' : 'warn');
    // 反应堆轮次、口袋收集物件数：写在动作上方 / 下方。刷什么怪不写在图上，写在通关流程里。
    if (act.seconds > 0 || act.kind === 'ambush') {
        if (act.round) label({key: 'round', round: act.round}, 'info', c.x, c.y, 96, 0.04, 0.96);
        const gathered = act.gathered.at(-1);
        if (gathered)
            label(
                {key: 'gathered', count: {count: act.gathered.reduce((sum, entry) => sum + entry.count, 0), total: gathered.total}},
                'ok',
                c.x,
                c.y,
                40,
                0.5,
                0.96
            );
    }
    return {tokens, sprites, figures, poses, shots: fired, seconds: needed};
}

/** 一名队员的时钟：动作在折线距离 at 处站定 seconds 秒；两个站定动作之间是一段走路（legSeconds 按路长匀速、封顶）。
 *  不占时间的动作（路过的资源预览、首领提示……）不打断走路，按它在这段路上的位置算时刻。跃迁跳过 jump 长的折线。 */
type Clock = {result: {act: Act; start: number; end: number; travel?: TravelClock}[]; legs: Leg[]; t: number; distance: number};
const EPS = 1e-6;
/** 同一语义路程对应一套共同耗时；动作、物件与门事件沿这套时钟定位。 */
function interpolate(xs: readonly number[], ys: readonly number[], value: number): number {
    if (value <= xs[0]!) return ys[0]!;
    if (value >= xs.at(-1)!) return ys.at(-1)!;
    let low = 0,
        high = xs.length - 1;
    while (high - low > 1) {
        const middle = (low + high) >> 1;
        if (xs[middle]! <= value) low = middle;
        else high = middle;
    }
    const span = xs[high]! - xs[low]!;
    return ys[low]! + (ys[high]! - ys[low]!) * (span > EPS ? (value - xs[low]!) / span : 1);
}
const travelClock = (geometry: TravelGeometry, seconds: number): TravelClock => {
    const length = geometry.lengths.at(-1)!,
        times = geometry.lengths.map(value => (length > EPS ? (value / length) * seconds : 0)),
        waits: [number, number][] = [];
    // 共同通行时钟推进、这名队员的规划位置不变：这是门洞/拐角让位，不是采样器停顿。
    for (let i = 1; i < geometry.distances.length; i++) {
        const a = pointOf(geometry.route!, geometry.distances[i - 1]!),
            b = pointOf(geometry.route!, geometry.distances[i]!);
        if (Math.hypot(a.x - b.x, a.y - b.y) <= EPS && times[i]! > times[i - 1]! + EPS) waits.push([times[i - 1]!, times[i]!]);
    }
    return {distances: geometry.distances, times, length, waits};
};
function schedule(
    acts: readonly Act[],
    end: number,
    pace: (from: number, to: number, players: readonly number[]) => number = () => 1,
    movement: (from: number, to: number) => TravelGeometry | undefined = () => undefined
): Clock {
    const result: Clock['result'] = [],
        legs: Leg[] = [];
    let t = 0,
        distance = 0,
        pending: Act[] = [],
        players: readonly number[] = [];
    const walkTo = (to: number) => {
        const from = distance,
            target = Math.max(from, to),
            rate = pace(from, target, players),
            geometry = movement(from, target),
            seconds =
                target - from > EPS
                    ? Math.max(legSeconds(geometry?.lengths.at(-1) ?? target - from, rate), (geometry?.lengths.at(-1) ?? target - from) / (WALK_SPEED * rate))
                    : 0;
        const travel = geometry ? travelClock(geometry, seconds) : undefined;
        if (seconds > 0)
            legs.push({
                start: t,
                end: t + seconds,
                from,
                to: target,
                rate,
                travel,
                route: geometry?.route,
                departAt: geometry && travel ? t + interpolate(travel.distances, travel.times, geometry.depart) : t,
                arriveAt: geometry && travel ? t + interpolate(travel.distances, travel.times, geometry.arrive) : t + seconds
            });
        for (const act of pending) {
            const elapsed = travel
                ? interpolate(travel.distances, travel.times, act.at)
                : target > from
                  ? seconds * Math.max(0, Math.min(1, (act.at - from) / (target - from)))
                  : 0;
            result.push({act, start: t + elapsed, end: t + elapsed});
        }
        pending = [];
        t += seconds;
        distance = target;
    };
    for (const act of acts) {
        if (act.concurrent) continue;
        if (act.seconds <= EPS && act.jump <= EPS) {
            pending.push(act);
            continue;
        }
        players = act.players;
        walkTo(act.at);
        const geometry = spanning(act) ? movement(act.at, act.at + act.jump) : undefined;
        result.push({act, start: t, end: t + act.seconds, travel: geometry ? travelClock(geometry, act.seconds) : undefined});
        t += act.seconds;
        distance = Math.max(distance, act.at + act.jump);
    }
    walkTo(end);
    const clock = {result, legs, t, distance};
    for (const act of acts.filter(act => act.concurrent))
        result.push({act, start: timeOf(clock, Math.max(0, act.at - act.jump), true), end: timeOf(clock, act.at, true)});
    result.sort((a, b) => a.start - b.start);
    return clock;
}
/** 折线上 distance 处的事发生在第几秒；after 时排在那一处的动作之后。 */
function timeOf(clock: Pick<Clock, 'result' | 'legs' | 't'>, distance: number, after: boolean) {
    const here = clock.result.filter(({act}) => !act.concurrent && act.seconds > EPS && Math.abs(act.at - distance) <= EPS);
    if (here.length) return after ? Math.max(...here.map(entry => entry.end)) : Math.min(...here.map(entry => entry.start));
    for (const {act, start, travel} of clock.result) {
        if (act.concurrent || act.seconds <= EPS) continue;
        if (spanning(act) && distance > act.at && distance < act.at + act.jump - EPS)
            return start + (travel ? interpolate(travel.distances, travel.times, distance) : ((distance - act.at) / act.jump) * act.seconds);
    }
    for (const leg of clock.legs)
        if (distance >= leg.from - EPS && distance <= leg.to + EPS)
            return (
                leg.start +
                (leg.travel
                    ? interpolate(leg.travel.distances, leg.travel.times, distance)
                    : (leg.to > leg.from ? (distance - leg.from) / (leg.to - leg.from) : 0) * (leg.end - leg.start))
            );
    let best = 0;
    for (const {act, end} of clock.result) if (!act.concurrent && act.at <= distance + EPS) best = Math.max(best, end);
    return Math.min(best, clock.t);
}
/** 把一步的推演换成时间表：走路按基础动作库的匀速与上下限，站定的动作按各自的时长（guide-primitives）。 */
const timelineCache = new WeakMap<GuideScene, Timeline>();
export function buildTimeline(motion: GuideScene): Timeline {
    assertGuideScene(motion);
    let timeline = timelineCache.get(motion);
    if (!timeline) {
        timeline = compileTimeline(motion);
        timelineCache.set(motion, timeline);
    }
    return timeline;
}
function compileTimeline(motion: GuideScene): Timeline {
    assertGuideScene(motion);
    const lanes: Lane[] = [],
        sprites: Sprite[] = [],
        figures: Figure[] = [];
    const windows = new Map<Act, {index: number; start: number; end: number}>();
    const space = standSpace(motion);
    // 潜行、边打边走按路长和这两个基础动作的速率算时长；同时发生的事按它占的那段路算。
    const acts = motion.acts.map(input => {
        const act = prepareGuideAct(input);
        return {...act, jump: act.concurrent ? Math.min(act.at, Math.max(24, WALK_SPEED * act.seconds)) : act.jump};
    });
    const actsOf = (player: number) => acts.filter(act => act.players.includes(player));
    // 搬大件的人不能跑（原生搬运物品 canMoveQuick=false），走到下一个动作的这一队按步行速度护送他；路段中点在他拿着大件的那一段里才算。
    const big = motion.carries.filter(bigCarry);
    const paceOf = (player: number) => (from: number, to: number, players: readonly number[]) => {
        const middle = (from + to) / 2,
            shared = party.cohorts.filter(entry => entry.players.includes(player) && from >= entry.distances[0]! - EPS && to <= entry.distances.at(-1)! + EPS);
        const team = shared.length ? [...new Set(shared.flatMap(entry => entry.players))] : players.length ? players : [player];
        return big.some(carry => team.includes(carry.carrier) && (carry.start === null || carry.start <= middle) && (carry.end === null || carry.end >= middle))
            ? CARRY_RATE
            : 1;
    };
    const previous = motion.previous ? buildTimeline(motion.previous) : undefined;
    const origins =
        previous &&
        new Map(
            previous.lanes.map(lane => {
                const point = sampleLane(lane, previous.total, {x: 0, y: 0, size: 1, alpha: 1, face: 0, inside: false, phase: -1});
                return [lane.player, {x: point.x, y: point.y}];
            })
        );
    let party = partyTracks(motion, space.tracks, space, undefined, origins),
        tracks = party.tracks;
    const movementOf =
        (player: number) =>
        (from: number, to: number): TravelGeometry | undefined => {
            const cohort = party.cohorts.find(
                entry => entry.players.includes(player) && from >= entry.distances[0]! - EPS && to <= entry.distances.at(-1)! + EPS
            );
            if (to - from <= EPS) return;
            const route = cohort?.routes.get(player) ?? tracks.get(player)!;
            const distances = [from, ...(cohort?.distances ?? route.lengths).filter(value => value > from + EPS && value < to - EPS), to];
            const base = cohort ? interpolate(cohort.distances, cohort.lengths, from) : 0;
            const lengths = cohort ? distances.map(value => interpolate(cohort.distances, cohort.lengths, value) - base) : [0];
            if (!cohort)
                for (let index = 1; index < distances.length; index++) {
                    const a = pointOf(route, distances[index - 1]!),
                        b = pointOf(route, distances[index]!);
                    lengths.push(lengths.at(-1)! + Math.hypot(a.x - b.x, a.y - b.y));
                }
            const origin = pointOf(route, from);
            let depart = from;
            for (const value of distances) {
                const point = pointOf(route, value);
                if (Math.hypot(point.x - origin.x, point.y - origin.y) > EPS) break;
                depart = value;
            }
            const endpoint = pointOf(route, to);
            let arrive = to;
            for (const value of [...distances].reverse()) {
                const point = pointOf(route, value);
                if (Math.hypot(point.x - endpoint.x, point.y - endpoint.y) > EPS) break;
                arrive = value;
            }
            return {distances, lengths, route, depart, arrive};
        };
    for (const act of acts)
        if (spanning(act)) {
            const movement = movementOf(act.players[0]!)(act.at, act.at + act.jump);
            if (movement) act.seconds = spanSeconds(act.kind as 'sneak' | 'alarm', movement.lengths.at(-1)!);
        }
    const planned = new Map<Act, ActPlan>(),
        starts = new Map<Act, number>(),
        emitted = new Set<Act>();
    /** 沿楼层路线插进关键帧之间的路点（不是动作自己的站位）。 */
    const waypoints = new WeakSet<TokenFrame>();
    // 先排好每个动作的走位。动作里的走动（站进扫描圈、分头搜、走到终端……）不快过走路：
    // 放不下时按真实路长延长整个动作及其关联效果，队员保持物理步速。
    const plan = (act: Act) => {
        const actTracks = new Map(
            act.players.map(player => [
                player,
                spanning(act) ? (movementOf(player)(act.at, act.at + act.jump)?.route ?? tracks.get(player)!) : tracks.get(player)!
            ])
        );
        const positions = new Map(
            act.players.map(player => {
                const own = actTracks.get(player)!;
                return [player, {from: pointOf(own, act.at), to: pointOf(own, act.at + act.jump)}];
            })
        );
        const origin = positions.values().next().value?.from ?? act.center;
        const result = planAct(
            act,
            positions,
            motion.carries,
            (player, distance) => pointOf(actTracks.get(player)!, distance),
            space.actionBox(act, origin),
            motion.space
        );
        for (const [player, frames] of result.tokens) {
            const own = actTracks.get(player)!;
            // 等距采样会略过折线拐点；原路点也必须进入潜行、追打的关键帧。
            if (spanning(act))
                for (const frame of frames) {
                    const point = pointOf(own, act.at + act.jump * frame[0]);
                    frame[1] = point.x;
                    frame[2] = point.y;
                }
            if (spanning(act))
                for (const distance of own.lengths) {
                    if (distance <= act.at + EPS || distance >= act.at + act.jump - EPS) continue;
                    const u = (distance - act.at) / act.jump,
                        point = pointOf(own, distance),
                        previous = frames.filter(frame => frame[0] <= u).at(-1)!;
                    frames.push([u, point.x, point.y, previous[3], previous[4], previous[5]]);
                }
            frames.sort((a, b) => a[0] - b[0]);
            if (act.kind === 'warp' || act.kind === 'gap') continue;
            // 做完事不折回出发点：最后一帧若只是回到起点，就停在做事的位置，接着走时从这里并回路线。
            if (!spanning(act) && act.kind !== 'entry' && act.kind !== 'extract' && frames.length >= 3) {
                const first = frames[0]!,
                    last = frames.at(-1)!,
                    before = frames.at(-2)!;
                if (Math.hypot(last[1] - first[1], last[2] - first[2]) < 1 && Math.hypot(before[1] - last[1], before[2] - last[2]) > EPS)
                    frames[frames.length - 1] = [last[0], before[1], before[2], before[3], before[4], before[5]];
            }
            const fitted = frames.map((frame, index): TokenFrame => {
                // 站在出发点上的帧（出发、原地开火转身、做完停在原地）不另行拟合：出发点已在行走路线上拟合过，拟合两次会挪一点再挪回来。
                if (
                    spanning(act) ||
                    (index === 0 && act.kind !== 'entry') ||
                    (index > 0 &&
                        act.kind !== 'extract' &&
                        (act.kind !== 'entry' || index === frames.length - 1) &&
                        Math.hypot(frame[1] - frames[0]![1], frame[2] - frames[0]![2]) < 1)
                )
                    return frame;
                const point = space.actionPoint(act, {x: frame[1], y: frame[2]}, 0, positions.get(player)!.from);
                return [frame[0], point.x, point.y, frame[3], frame[4], frame[5]];
            });
            const routed: TokenFrame[] = [fitted[0]!];
            for (let index = 1; index < fitted.length; index++) {
                const a = fitted[index - 1]!,
                    b = fitted[index]!,
                    path = space.route({x: a[1], y: a[2]}, {x: b[1], y: b[2]}, Number(act.zone.split('/')[1]));
                const lengths = [0];
                for (let at = 1; at < path.length; at++)
                    lengths.push(lengths.at(-1)! + Math.hypot(path[at]!.x - path[at - 1]!.x, path[at]!.y - path[at - 1]!.y));
                for (let at = 1; at < path.length - 1; at++) {
                    const k = lengths[at]! / lengths.at(-1)!,
                        point = path[at]!;
                    const frame: TokenFrame = [
                        a[0] + (b[0] - a[0]) * k,
                        point.x,
                        point.y,
                        a[3] + (b[3] - a[3]) * k,
                        a[4] + (b[4] - a[4]) * k,
                        a[5] === NO_FACE || b[5] === NO_FACE ? a[5] : a[5] + (((b[5] - a[5] + 540) % 360) - 180) * k
                    ];
                    routed.push(frame);
                    waypoints.add(frame);
                }
                routed.push(b);
            }
            result.tokens.set(player, routed);
        }
        // 夹到地面边缘的动作末帧共同拟合；后续行走从这些实际站位出发。
        if (!spanning(act) && act.kind !== 'warp' && act.kind !== 'gap' && act.kind !== 'extract' && act.players.length > 0) {
            const frames = act.players.map(player => result.tokens.get(player)?.at(-1));
            if (frames.every(frame => frame && frame[4] > EPS)) {
                const nearest = (point: Point) => space.nearest(point);
                const legal = (point: Point) => Math.hypot(point.x - nearest(point).x, point.y - nearest(point).y) < EPS;
                const points = separateParty(
                    frames.map(frame => ({x: frame![1], y: frame![2]})),
                    nearest,
                    legal
                );
                frames.forEach((last, index) => {
                    const own = result.tokens.get(act.players[index]!)!,
                        x = last![1],
                        y = last![2],
                        point = points[index]!;
                    for (let at = own.length - 1; at > 0 && Math.hypot(own[at]![1] - x, own[at]![2] - y) < EPS; at--) {
                        own[at]![1] = point.x;
                        own[at]![2] = point.y;
                    }
                });
            }
        }
        for (const sprite of result.sprites)
            if (sprite.kind === 'ring' && !sprite.fixed && (sprite.style === 'scan' || sprite.style === 'alarm'))
                for (const frame of sprite.frames) {
                    frame[3] = standRadius(space.boxAt(act, {x: frame[1], y: frame[2]}), {x: frame[1], y: frame[2]}, frame[3] * 10) / 10;
                }
        return result;
    };
    for (const act of acts) {
        let result = plan(act);
        if (
            act.seconds > 0 &&
            !act.concurrent &&
            !spanning(act) &&
            act.kind !== 'warp' &&
            act.kind !== 'gap' &&
            act.kind !== 'entry' &&
            act.kind !== 'extract'
        ) {
            const need = Math.max(actionSeconds(act, Math.max(act.seconds, result.seconds)), walkSeconds(result, WALK_SPEED * WALK_RATE));
            if (need > act.seconds + EPS) {
                act.seconds = need;
                result = plan(act);
            }
        }
        planned.set(act, result);
    }
    const ends = new Map(motion.tracks.map(track => [track.player, tracks.get(track.player)!.lengths.at(-1)!]));
    // 分头守点：别处那一队在打的反应堆这一轮，守点这一队的交火拉长到那一轮打完（两边同时在打同一波）。
    const rounds = acts.filter(act => act.round && act.waves.length);
    if (rounds.length) {
        const roundEnds = new Map<Act, number>();
        for (const track of motion.tracks)
            for (const {act, end} of schedule(actsOf(track.player), ends.get(track.player)!, paceOf(track.player), movementOf(track.player)).result)
                if (rounds.includes(act)) roundEnds.set(act, end);
        for (const track of motion.tracks)
            for (const {act, start} of schedule(actsOf(track.player), ends.get(track.player)!, paceOf(track.player), movementOf(track.player)).result) {
                if (act.kind !== 'hold' || !act.spawns.length) continue;
                const round = rounds.find(
                    entry => !entry.players.some(player => act.players.includes(player)) && entry.waves.some(id => act.waves.includes(id))
                );
                const end = round && roundEnds.get(round);
                if (end !== undefined && end > start + act.seconds + EPS) {
                    act.seconds = actionSeconds(act, end - start);
                    planned.set(act, plan(act));
                }
            }
    }
    // 做完扫描、终端或清怪后，按实际末帧共同出发；不让四人各自抢同一个并回点。
    const preliminary = new Map(
        [...tracks.values()].map(track => [track.player, schedule(actsOf(track.player), track.lengths.at(-1)!, paceOf(track.player), movementOf(track.player))])
    );
    // 分队的距离坐标各自独立：静止队友的位置必须由共同秒表确定。
    for (const act of acts) {
        if (act.concurrent || act.seconds <= EPS || spanning(act) || act.kind === 'warp' || act.kind === 'gap' || act.kind === 'extract') continue;
        const end = Math.max(...act.players.map(player => preliminary.get(player)!.result.find(entry => entry.act === act)!.end));
        const fixed: Point[] = [];
        for (const track of tracks.values()) {
            if (act.players.includes(track.player)) continue;
            const clock = preliminary.get(track.player)!;
            if (
                clock.legs.some(leg => end >= leg.start - EPS && end < leg.end - EPS) ||
                clock.result.some(entry => !entry.act.concurrent && entry.act.seconds > EPS && end >= entry.start - EPS && end < entry.end - EPS)
            )
                continue;
            const phase = clock.result.filter(entry => !entry.act.concurrent && entry.act.seconds > EPS && entry.end <= end + EPS).at(-1);
            const leg = clock.legs.filter(leg => leg.end <= end + EPS).at(-1),
                frame = phase && planned.get(phase.act)?.tokens.get(track.player)?.at(-1);
            const point = frame && (!leg || phase!.end >= leg.end - EPS) ? {x: frame[1], y: frame[2]} : pointOf(track, leg?.to ?? 0);
            fixed.push(point);
        }
        const tokens = planned.get(act)!.tokens,
            frames = act.players.map(player => tokens.get(player));
        if (!frames.every(frames => frames?.length && frames.at(-1)![4] > EPS)) continue;
        const nearest = (point: Point) => space.nearest(point);
        const legal = (point: Point) => Math.hypot(point.x - nearest(point).x, point.y - nearest(point).y) < EPS;
        const points = separateParty(
            frames.map(frames => {
                const frame = frames!.at(-1)!;
                return {x: frame[1], y: frame[2]};
            }),
            nearest,
            legal,
            fixed
        );
        frames.forEach((frames, index) => {
            const last = frames!.at(-1)!,
                point = points[index]!;
            if (Math.hypot(last[1] - point.x, last[2] - point.y) < EPS) return;
            const x = last[1],
                y = last[2];
            for (let at = frames!.length - 1; at > 0 && Math.hypot(frames![at]![1] - x, frames![at]![2] - y) < EPS; at--) {
                frames![at]![1] = point.x;
                frames![at]![2] = point.y;
            }
            if (frames!.length < 2) return;
            const before = frames!.at(-2)!,
                path = space.route({x: before[1], y: before[2]}, point, Number(act.zone.split('/')[1]));
            const lengths = [0];
            for (let at = 1; at < path.length; at++) lengths.push(lengths.at(-1)! + Math.hypot(path[at]!.x - path[at - 1]!.x, path[at]!.y - path[at - 1]!.y));
            frames!.pop();
            for (let at = 1; at < path.length - 1; at++) {
                const u = lengths[at]! / lengths.at(-1)!,
                    frame: TokenFrame = [before[0] + (last[0] - before[0]) * u, path[at]!.x, path[at]!.y, last[3], last[4], last[5]];
                frames!.push(frame);
                waypoints.add(frame);
            }
            frames!.push(last);
        });
    }
    const sections: PartySection[] = [],
        joined = new Set<string>();
    const sectionKey = (player: number, from: number, to: number) => `${player}/${from}/${to}`;
    for (const track of tracks.values()) {
        const player = track.player,
            cohort = party.cohorts.find(entry => entry.players.includes(player));
        const clock = preliminary.get(player)!;
        for (const leg of clock.legs) {
            if (joined.has(sectionKey(player, leg.from, leg.to))) continue;
            const players = (cohort?.players ?? [player]).filter(other =>
                preliminary
                    .get(other)!
                    .legs.some(
                        entry =>
                            Math.abs(entry.start - leg.start) < EPS &&
                            Math.abs(entry.end - leg.end) < EPS &&
                            Math.abs(entry.from - leg.from) < EPS &&
                            Math.abs(entry.to - leg.to) < EPS
                    )
            );
            const endpoint = (who: number, after: boolean): Point => {
                const own = preliminary.get(who)!,
                    entry = after
                        ? own.result.filter(value => !value.act.concurrent && value.act.seconds > EPS && Math.abs(value.start - leg.end) < EPS)[0]
                        : own.result.filter(value => !value.act.concurrent && value.act.seconds > EPS && Math.abs(value.end - leg.start) < EPS).at(-1);
                const frames = entry && planned.get(entry.act)?.tokens.get(who),
                    frame = after ? frames?.[0] : frames?.at(-1);
                if (!frame) return pointOf(tracks.get(who)!, after ? leg.to : leg.from);
                const point = {x: frame[1], y: frame[2]};
                return point;
            };
            const starts = players.map(who => endpoint(who, false)),
                ends = players.map(who => endpoint(who, true));
            const changes = players.some(
                (who, index) =>
                    Math.hypot(starts[index]!.x - pointOf(tracks.get(who)!, leg.from).x, starts[index]!.y - pointOf(tracks.get(who)!, leg.from).y) > EPS
            );
            if (!changes) continue;
            sections.push({players, from: leg.from, to: leg.to, starts, ends});
            players.forEach(who => joined.add(sectionKey(who, leg.from, leg.to)));
        }
    }
    // 边走边打、潜行同样从上一动作的实际末点起步，不能在补帧时另拉回默认队形。
    for (const act of acts.filter(spanning))
        for (const cohort of party.cohorts) {
            const first = cohort.players.find(player => act.players.includes(player));
            if (first === undefined) continue;
            const entry = preliminary.get(first)!.result.find(entry => entry.act === act)!;
            const players = cohort.players.filter(
                player =>
                    act.players.includes(player) &&
                    preliminary
                        .get(player)!
                        .result.some(other => other.act === act && Math.abs(other.start - entry.start) < EPS && Math.abs(other.end - entry.end) < EPS)
            );
            const starts = players.map(player => {
                const entries = preliminary.get(player)!.result,
                    at = entries.findIndex(other => other.act === act);
                // 尚未并回的移动段可能暂时没有路长，但仍是前一步；同秒开始的后续动作不能倒过来成为它的起点。
                const prior = entries
                    .slice(0, at)
                    .filter(other => !other.act.concurrent && (other.act.seconds > EPS || spanning(other.act)) && Math.abs(other.end - entry.start) < EPS)
                    .at(-1);
                const frame = prior && planned.get(prior.act)?.tokens.get(player)?.at(-1);
                return frame ? {x: frame[1], y: frame[2]} : pointOf(tracks.get(player)!, act.at);
            });
            const ends = players.map(player => pointOf(tracks.get(player)!, act.at + act.jump));
            if (
                players.some(
                    (player, index) =>
                        Math.hypot(starts[index]!.x - pointOf(tracks.get(player)!, act.at).x, starts[index]!.y - pointOf(tracks.get(player)!, act.at).y) > EPS
                )
            )
                sections.push({players, from: act.at, to: act.at + act.jump, starts, ends});
        }
    if (sections.length) {
        const rejoined = partyTracks(motion, tracks, space, sections);
        party = {tracks: party.tracks, cohorts: [...rejoined.cohorts, ...party.cohorts]};
        tracks = party.tracks;
    }
    for (const act of acts.filter(spanning)) {
        const length = Math.max(...act.players.map(player => movementOf(player)(act.at, act.at + act.jump)?.lengths.at(-1) ?? act.jump));
        act.seconds = spanSeconds(act.kind as 'sneak' | 'alarm', length);
        planned.set(act, plan(act));
    }
    const clocks = new Map(
        [...tracks.values()].map(track => [track.player, schedule(actsOf(track.player), track.lengths.at(-1)!, paceOf(track.player), movementOf(track.player))])
    );
    for (const track of tracks.values()) {
        const clock = clocks.get(track.player)!;
        for (const leg of clock.legs) if (joined.has(sectionKey(track.player, leg.from, leg.to))) leg.coordinated = true;
        const {result, legs} = clock,
            phases: Phase[] = [],
            status: PartyStatus[] = [],
            poses: PoseWindow[] = [],
            shots: number[] = [];
        let hideFrom = Infinity;
        let pose: {x: number; y: number; t: number} | null = null;
        for (const {act, start, end, travel} of result) {
            const span = act.concurrent ? Math.max(0.01, end - start) : presentationSeconds(act);
            const time = (u: number) => start + (travel && u >= 0 && u <= 1 ? interpolate(travel.distances, travel.times, act.at + act.jump * u) : u * span);
            starts.set(act, start);
            const window = windows.get(act);
            if (window) {
                window.start = Math.min(window.start, start);
                window.end = Math.max(window.end, end);
            } else windows.set(act, {index: acts.indexOf(act), start, end});
            const plan = planned.get(act)!;
            if (!emitted.has(act)) {
                emitted.add(act);
                for (const entry of plan.sprites) {
                    const keys = new Float64Array(entry.frames.length * SPRITE_STRIDE);
                    entry.frames.forEach((frame, index) => {
                        keys.set(frame, index * SPRITE_STRIDE);
                        keys[index * SPRITE_STRIDE] = time(frame[0]);
                    });
                    sprites.push({
                        kind: entry.kind,
                        glyph: entry.glyph,
                        style: entry.style,
                        text: entry.text ?? null,
                        tone: entry.tone,
                        fixed: !!entry.fixed || entry.kind === 'label',
                        slot: -1,
                        t0: keys[0]!,
                        t1: entry.hold ? Infinity : keys[keys.length - SPRITE_STRIDE]!,
                        keys,
                        priority: entry.priority ?? (entry.kind === 'label' ? 2 : 1)
                    });
                }
                for (const entry of plan.figures) {
                    const keys = new Float64Array(entry.frames.length * FIGURE_STRIDE);
                    entry.frames.forEach((frame, index) => {
                        keys.set(frame, index * FIGURE_STRIDE);
                        keys[index * FIGURE_STRIDE] = time(frame[0]);
                    });
                    const die = entry.die === null ? null : time(entry.die),
                        last = keys[keys.length - FIGURE_STRIDE]!;
                    figures.push({
                        name: entry.name,
                        t0: keys[0]!,
                        t1: die === null ? last : Math.max(last, die + PUFF_SECONDS),
                        keys,
                        poses: entry.poses.map(state => ({t: time(state.u), action: state.action, alert: state.alert})),
                        die,
                        hits: entry.hits?.map(time) ?? null,
                        health: entry.health,
                        actionIndex: acts.indexOf(act),
                        waveZone: entry.waveZone,
                        openZones: entry.openZones,
                        spawn: entry.spawn,
                        spawnParent: entry.spawnParent
                    });
                }
            }
            // 这名队员在动作里的精灵动作窗口与开火时刻。
            if (act.seconds > 0 && !act.concurrent) {
                for (const window of plan.poses.get(track.player) ?? []) poses.push({start: time(window.u0), end: time(window.u1), action: window.action});
                for (const u of plan.shots.get(track.player) ?? []) shots.push(time(u));
            }
            const frames = plan.tokens.get(track.player);
            if (frames && act.seconds > 0 && !act.concurrent) {
                let keys = new Float64Array(frames.length * TOKEN_STRIDE);
                frames.forEach((frame, index) => {
                    keys.set(frame, index * TOKEN_STRIDE);
                    keys[index * TOKEN_STRIDE] = time(frame[0]);
                });
                // 跃迁从实际站位淡出，在完全隐去后换位置；淡出前不回到默认源点。
                if (pose && Math.abs(pose.t - start) < EPS && (act.kind === 'warp' || act.kind === 'gap')) {
                    const x = keys[1]!,
                        y = keys[2]!;
                    for (let at = 0; at < keys.length && Math.hypot(keys[at + 1]! - x, keys[at + 2]! - y) < EPS; at += TOKEN_STRIDE) {
                        keys[at + 1] = pose.x;
                        keys[at + 2] = pose.y;
                    }
                }
                // 紧接着上一个动作开始（中间没走路）：从上一个动作结束时站的地方出发，沿楼层路线走回这个动作的第一个站位，不跳、不穿墙。
                if (pose && Math.abs(pose.t - start) < EPS && keys[4]! > EPS && act.kind !== 'warp' && act.kind !== 'gap') {
                    const first = {x: keys[1]!, y: keys[2]!};
                    if (Math.hypot(first.x - pose.x, first.y - pose.y) <= 1) {
                        keys[1] = pose.x;
                        keys[2] = pose.y;
                    } else if (keys.length > TOKEN_STRIDE) {
                        // 动作的第一个站位只是它假定的出发点；人已经站在上一个动作的终点，就从那里沿楼层路线直接去第二个站位，不先绕回第一个站位再折返。
                        // 第二个站位是动作自己的关键帧：跳过第一段路上插进来的路点（那是从假定出发点过去的路，从这里走会原路折回）。
                        let next = 1;
                        while (next < frames.length - 1 && waypoints.has(frames[next]!)) next++;
                        const second = {x: keys[next * TOKEN_STRIDE + 1]!, y: keys[next * TOKEN_STRIDE + 2]!},
                            path = space.route(pose, second, Number(act.zone.split('/')[1]));
                        const lengths = [0];
                        for (let at = 1; at < path.length; at++)
                            lengths.push(lengths.at(-1)! + Math.hypot(path[at]!.x - path[at - 1]!.x, path[at]!.y - path[at - 1]!.y));
                        const t0 = keys[0]!,
                            t1 = keys[next * TOKEN_STRIDE]!,
                            total = lengths.at(-1)! || 1,
                            inner = Math.max(0, path.length - 2);
                        const head = new Float64Array((1 + inner) * TOKEN_STRIDE);
                        for (let at = 0; at <= inner; at++) {
                            head.set(keys.subarray(0, TOKEN_STRIDE), at * TOKEN_STRIDE);
                            head[at * TOKEN_STRIDE] = t0 + ((t1 - t0) * lengths[at]!) / total;
                            head[at * TOKEN_STRIDE + 1] = path[at]!.x;
                            head[at * TOKEN_STRIDE + 2] = path[at]!.y;
                        }
                        const rest = keys.slice(next * TOKEN_STRIDE);
                        keys = new Float64Array(head.length + rest.length);
                        keys.set(head);
                        keys.set(rest, head.length);
                    } else {
                        const path = space.route(pose, first, Number(act.zone.split('/')[1]));
                        const lengths = [0];
                        for (let at = 1; at < path.length; at++)
                            lengths.push(lengths.at(-1)! + Math.hypot(path[at]!.x - path[at - 1]!.x, path[at]!.y - path[at - 1]!.y));
                        const next = keys.length > TOKEN_STRIDE ? keys[TOKEN_STRIDE]! : end,
                            back = Math.min(legSeconds(lengths.at(-1)!), Math.max(0.05, (next - start) * 0.9));
                        const lead = new Float64Array((path.length - 1) * TOKEN_STRIDE);
                        for (let at = 0; at < path.length - 1; at++) {
                            lead.set(keys.subarray(0, TOKEN_STRIDE), at * TOKEN_STRIDE);
                            lead[at * TOKEN_STRIDE] = start + (back * lengths[at]!) / lengths.at(-1)!;
                            lead[at * TOKEN_STRIDE + 1] = path[at]!.x;
                            lead[at * TOKEN_STRIDE + 2] = path[at]!.y;
                        }
                        const rest = keys.slice();
                        rest[0] = start + back;
                        keys = new Float64Array(lead.length + rest.length);
                        keys.set(lead);
                        keys.set(rest, lead.length);
                    }
                }
                let departAt = start;
                if (spanning(act))
                    for (let index = TOKEN_STRIDE; index < keys.length; index += TOKEN_STRIDE) {
                        if (Math.hypot(keys[index + 1]! - keys[1]!, keys[index + 2]! - keys[2]!) > EPS) break;
                        departAt = keys[index]!;
                    }
                let arriveAt = end;
                if (spanning(act))
                    for (let index = keys.length - TOKEN_STRIDE * 2; index >= 0; index -= TOKEN_STRIDE) {
                        const last = keys.length - TOKEN_STRIDE;
                        if (Math.hypot(keys[index + 1]! - keys[last + 1]!, keys[index + 2]! - keys[last + 2]!) > EPS) break;
                        arriveAt = keys[index]!;
                    }
                phases.push({
                    start,
                    end,
                    at: act.at,
                    jump: act.jump,
                    keys,
                    linear: true,
                    moving: spanning(act),
                    zone: act.zone,
                    actionIndex: acts.indexOf(act),
                    departAt,
                    arriveAt,
                    waits: travel?.waits?.map(([from, to]) => [start + from, start + to])
                });
                const last = keys.length - TOKEN_STRIDE;
                pose = keys[last + 4]! > EPS ? {x: keys[last + 1]!, y: keys[last + 2]!, t: end} : null;
            }
            if (act.kind === 'extract') hideFrom = end;
            // 队伍状态：潜行、或不停的警报响着（边走边打、途中做事被追打、拉响它的那次扫描）；前后两段之间只隔一小会儿时连成一段。
            const mode: PartyMode | null = act.kind === 'sneak' ? 'sneak' : act.kind === 'alarm' || act.chased.length || act.unending ? 'alarm' : null;
            const previous = status.at(-1);
            if (mode && previous && previous.mode === mode && start - previous.end < 0.4) previous.end = Math.max(previous.end, end);
            else if (mode) status.push({start, end, mode, names: act.enemies, lead: track.player === Math.min(...act.players)});
        }
        // 最后一个动作在哪里完成，就停在哪里；不为恢复默认方阵再跑回旧锚点。
        const total = clock.t,
            endpoint = pose && Math.abs(pose.t - clock.t) < EPS && hideFrom === Infinity ? pose : null;
        const stopPoint = endpoint && {x: endpoint.x, y: endpoint.y};
        const finish = stopPoint ? space.route(track.points.at(-1)!, stopPoint, Number(actsOf(track.player).at(-1)?.zone.split('/')[1] ?? 0)).slice(1) : [];
        const stopped = finish.length
            ? {...track, points: [...track.points, ...finish], lengths: [...track.lengths, ...finish.map(() => track.lengths.at(-1)!)]}
            : track;
        lanes.push({
            player: track.player,
            track: stopped,
            phases,
            legs,
            status,
            poses: poses.sort((a, b) => a.start - b.start),
            shots: shots.sort((a, b) => a - b),
            total,
            hideFrom,
            party: [...new Set(party.cohorts.filter(entry => entry.players.includes(track.player)).flatMap(entry => entry.players))]
        });
    }
    // 搬运：拿起在找到的那一刻（或走到那里、做完那一处的事），用掉在那一处的扫描或操作之前。
    const carries: CarryPlan[] = [],
        stacked = new Map<number, number>();
    for (const carry of motion.carries) {
        const acts = actsOf(carry.carrier),
            clock = clocks.get(carry.carrier)!,
            order = stacked.get(carry.carrier) ?? 0;
        stacked.set(carry.carrier, order + 1);
        let reveal = -1;
        if (carry.start !== null) {
            const search = acts.find(act => Math.abs(act.at - carry.start!) <= EPS && act.found.includes(carry.id));
            const pickup =
                search &&
                planned
                    .get(search)
                    ?.poses.get(carry.carrier)
                    ?.filter(pose => pose.action === 'pickup')
                    .at(-1);
            reveal = search
                ? search.concurrent
                    ? timeOf(clock, search.at, true)
                    : starts.get(search)! + search.seconds * (pickup?.u1 ?? FOUND)
                : timeOf(clock, carry.start, true);
        }
        const end = carry.end === null ? null : timeOf(clock, carry.end, false);
        // 钥匙、电池、任务大件一路挂在搬运者身上，直到插进去、交出或放下。
        carries.push({carry, reveal, end, until: Infinity, back: Infinity, offsetX: 15, offsetY: -15 - order * 24});
    }
    const events: TimelineEvent[] = [
        ...motion.pulses.map(pulse => ({
            t: timeOf(clocks.get(pulse.player)!, pulse.at, pulse.after),
            address: pulse.address,
            kind: pulse.done ? ('done' as const) : ('pulse' as const)
        })),
        ...carries.flatMap(plan => (plan.reveal < 0 ? [] : plan.carry.hide.map(address => ({t: plan.reveal, address, kind: 'taken' as const})))),
        ...carries.flatMap(plan =>
            plan.carry.kind === 'power-cell' && plan.end !== null && plan.carry.to
                ? [{t: plan.end, address: 'insertion/' + plan.carry.id, kind: 'done' as const}]
                : []
        )
    ].sort((a, b) => a.t - b.t);
    const doors: DoorEvent[] = motion.doorChanges
        .map(change => ({t: timeOf(clocks.get(change.player)!, change.at, change.after), door: change.door, change: change.change}))
        .sort((a, b) => a.t - b.t);
    const dropped = allocate(sprites);
    sprites.sort((a, b) => a.t0 - b.t0);
    const total = Math.max(
        0,
        ...lanes.map(lane => lane.total),
        ...carries.map(plan => (plan.end === null ? 0 : plan.end + HOP_SECONDS)),
        ...sprites.filter(sprite => sprite.t1 !== Infinity).map(sprite => sprite.t1),
        ...figures.map(figure => figure.t1)
    );
    const timeline = {
        lanes,
        sprites,
        figures: figures.sort((a, b) => a.t0 - b.t0),
        carries,
        events,
        doors,
        doorsBefore: {
            open: [...new Set([...motion.before.doors.open, ...(previous ? doorStateAt(previous, previous.total).open : [])])],
            unlocked: motion.before.doors.unlocked
        },
        actions: [...windows.values()],
        total,
        dropped
    };
    return paceTimeline(coordinateTimeline(timeline, motion, space));
}

/** 同一位置出口供播放器、队形编排和主干断言使用。 */
type TokenSample = {x: number; y: number; size: number; alpha: number; face: number; inside: boolean; phase: number};
const tokenScratch = new Float64Array(TOKEN_STRIDE),
    walkScratch = {x: 0, y: 0};
function sampleLane(lane: Lane, t: number, out: TokenSample): TokenSample {
    out.size = 1;
    out.alpha = 1;
    out.face = NO_FACE;
    out.inside = false;
    out.phase = -1;
    let distance = 0,
        finished: Phase | undefined;
    for (let index = 0; index < lane.phases.length; index++) {
        const phase = lane.phases[index]!;
        if (t < phase.start) break;
        if (t < phase.end) {
            sample(phase.keys, TOKEN_STRIDE, t, tokenScratch, phase.linear);
            out.x = tokenScratch[0]!;
            out.y = tokenScratch[1]!;
            out.size = tokenScratch[2]!;
            out.alpha = tokenScratch[3]!;
            out.face = tokenScratch[4]!;
            out.inside = true;
            out.phase = index;
            break;
        }
        distance = Math.max(distance, phase.at + phase.jump);
        finished = phase;
    }
    if (!out.inside) {
        const walking = lane.legs.some(leg => t >= leg.start && t < leg.end),
            later = finished && lane.legs.some(leg => leg.end > finished.end + EPS && leg.end <= t);
        if (finished && !walking && !later) {
            sample(finished.keys, TOKEN_STRIDE, t, tokenScratch, finished.linear);
            out.x = tokenScratch[0]!;
            out.y = tokenScratch[1]!;
            out.size = tokenScratch[2]!;
            out.alpha = tokenScratch[3]!;
            out.face = tokenScratch[4]!;
        } else {
            walkPoint(lane, t, distance, walkScratch);
            out.x = walkScratch.x;
            out.y = walkScratch.y;
        }
    }

    if (t >= lane.hideFrom) out.alpha = 0;
    return out;
}

/** 特效分到固定的对象池里，同一个池位同一时刻只放一个。先放关键的（大怪、追兵、状态牌、休眠标记），再放一般特效，最后放装饰性的波纹；
 *  每个池位记下已占用的时段，新特效放进第一个时段不重叠的池位。放不下时这个特效不画，返回放不下的关键与一般特效个数。 */
function allocate(sprites: Sprite[]): number {
    const busy: Record<SpriteKind, [number, number][][]> = {icon: [], ring: [], tracer: [], label: []};
    for (const kind of Object.keys(spritePools) as SpriteKind[]) busy[kind] = Array.from({length: spritePools[kind]}, () => []);
    let dropped = 0;
    for (const sprite of [...sprites].sort((a, b) => b.priority - a.priority || a.t0 - b.t0)) {
        const slots = busy[sprite.kind],
            end = sprite.t1 + 1e-3;
        const slot = slots.findIndex(spans => spans.every(([from, to]) => end <= from || sprite.t0 >= to));
        if (slot < 0) {
            if (sprite.priority >= 1) dropped++;
            continue;
        }
        sprite.slot = slot;
        slots[slot]!.push([sprite.t0, end]);
    }
    return dropped;
}

/** 最终走位一起编排：分队、通行和操作互相看得见，所有通道只沿同一语义时钟伸长。 */
function coordinateTimeline(input: Timeline, motion: GuideScene, space: ReturnType<typeof standSpace>): Timeline {
    if (!input.lanes.length || input.total <= EPS) return input;
    const knots = [
        ...new Set([
            0,
            input.total,
            ...input.actions.flatMap(action => [action.start, action.end]),
            ...input.doors.map(door => door.t),
            ...input.lanes.flatMap(lane => [
                lane.total,
                ...lane.phases.flatMap(phase => Array.from({length: phase.keys.length / TOKEN_STRIDE}, (_, i) => phase.keys[i * TOKEN_STRIDE]!)),
                ...lane.legs.flatMap(leg => [leg.start, leg.end, ...(leg.travel?.times ?? []).map(time => leg.start + time)])
            ])
        ])
    ]
        .filter(time => Number.isFinite(time) && time >= 0 && time <= input.total)
        .sort((a, b) => a - b);
    type Frame = {source: number; time: number; value: PartyTokenFrame};
    const histories = new Map<number, Frame[]>(),
        times = [0],
        sampleAt = (lane: Lane, time: number) => sampleLane(lane, time, {x: 0, y: 0, size: 1, alpha: 1, face: NO_FACE, inside: false, phase: -1});
    const schematic = new Map<number, GuideFloor>();
    const region = (lane: Lane, time: number) => {
        const phase = lane.phases.find(phase => time >= phase.start - EPS && time < phase.end - EPS),
            prior = lane.phases.filter(phase => phase.end <= time + EPS).at(-1),
            current = phase ?? prior;
        const warp = current && motion.acts[current.actionIndex!]?.warp;
        let zone =
            current?.zone ??
            motion.origins.find(origin => origin.player === lane.player)?.spot.zone ??
            motion.groups.find(group => group.players.includes(lane.player))!.to;
        // 跃迁后的行走使用到达维度；一步开始时的来源区域不能永久充当当前位置。
        if (warp) {
            const position = sampleAt(lane, time),
                keys = current!.keys,
                last = keys.length - TOKEN_STRIDE;
            zone =
                !phase || Math.hypot(position.x - keys[last + 1]!, position.y - keys[last + 2]!) <= Math.hypot(position.x - keys[1]!, position.y - keys[2]!)
                    ? warp.to
                    : warp.from;
        }
        const dimension = Number(zone.split('/')[1]) || 0;
        let local = schematic.get(dimension);
        if (!local) {
            local = {
                nearest: space.nearest,
                standable: point => Math.hypot(point.x - space.nearest(point).x, point.y - space.nearest(point).y) < EPS,
                path: (from, to) => space.route(from, to, dimension),
                bridges: []
            };
            schematic.set(dimension, local);
        }
        return {zone, floor: local};
    };
    for (const lane of input.lanes) {
        const point = sampleAt(lane, 0);
        histories.set(lane.player, [{source: 0, time: 0, value: [0, point.x, point.y, point.size, point.alpha, point.face]}]);
    }
    for (let period = 1; period < knots.length; period++) {
        const from = knots[period - 1]!,
            to = knots[period]!,
            duration = to - from;
        const rows = input.lanes.map(lane => ({
            lane,
            start: sampleAt(lane, from),
            end: sampleAt(lane, to),
            actual: histories.get(lane.player)!.at(-1)!.value,
            route: region(lane, (from + to) / 2),
            goal: region(lane, to)
        }));
        const visible = rows.filter(row => row.start.alpha > EPS || row.end.alpha > EPS),
            reserved: Point[] = [],
            targets = new Map<number, Point>();
        // 不动者保留最终编排位置；原始位置已被避让过时，不能在下一帧又吸回去。
        const stationary = (row: (typeof rows)[number]) => Math.hypot(row.start.x - row.end.x, row.start.y - row.end.y) <= EPS;
        for (const row of visible.filter(stationary)) {
            const point = {x: row.actual[1], y: row.actual[2]};
            reserved.push(point);
            targets.set(row.lane.player, point);
        }
        for (const row of visible.filter(row => !stationary(row))) {
            const local = row.goal.floor,
                point = separateParty(
                    [row.end],
                    p => local.nearest(p),
                    p => local.standable(p),
                    reserved
                )[0]!;
            targets.set(row.lane.player, point);
            reserved.push(point);
        }
        const tokens = new Map<number, PartyTokenFrame[]>(),
            zones = new Map<number, string>(),
            regions = new Map<number, GuideFloor>();
        for (const row of visible) {
            const player = row.lane.player,
                target = targets.get(player)!;
            tokens.set(player, [
                [0, row.actual[1], row.actual[2], row.start.size, row.start.alpha, row.start.face],
                [1, target.x, target.y, row.end.size, row.end.alpha, row.end.face]
            ]);
            zones.set(player, row.route.zone);
            regions.set(player, row.route.floor);
        }
        const plan = visible.length
            ? coordinatePartyTokens(tokens, zones, duration, [], regions)
            : {seconds: duration, tokens: new Map<number, PartyTokenFrame[]>()};
        const startTime = times.at(-1)!;
        for (const row of rows) {
            const frames =
                plan.tokens.get(row.lane.player) ??
                ([
                    [0, ...row.actual.slice(1)],
                    [1, row.end.x, row.end.y, row.end.size, row.end.alpha, row.end.face]
                ] as PartyTokenFrame[]);
            for (const value of frames.slice(1))
                histories.get(row.lane.player)!.push({source: from + duration * value[0], time: startTime + plan.seconds * value[0], value});
        }
        times.push(startTime + plan.seconds);
    }
    const timeline = retimeTimeline(input, knots, times);
    const waits = (frames: Frame[]): [number, number][] =>
        frames
            .slice(1)
            .flatMap((frame, i) =>
                Math.hypot(frame.value[1] - frames[i]!.value[1], frame.value[2] - frames[i]!.value[2]) <= EPS && frame.time > frames[i]!.time + EPS
                    ? [[frames[i]!.time, frame.time] as [number, number]]
                    : []
            );
    const semantic = (lane: Lane, time: number) => {
        const leg = lane.legs.find(leg => time >= leg.start && time <= leg.end);
        if (leg)
            return leg.travel
                ? interpolate(leg.travel.times, leg.travel.distances, time - leg.start)
                : leg.from + ((leg.to - leg.from) * (time - leg.start)) / (leg.end - leg.start);
        const phase = lane.phases.find(phase => time >= phase.start && time <= phase.end);
        if (phase) return phase.at + (phase.jump * (time - phase.start)) / (phase.end - phase.start || 1);
        return Math.max(
            0,
            ...lane.legs.filter(leg => leg.end <= time).map(leg => leg.to),
            ...lane.phases.filter(phase => phase.end <= time).map(phase => phase.at + phase.jump)
        );
    };
    return {
        ...timeline,
        lanes: timeline.lanes.map((lane, index) => {
            const original = input.lanes[index]!,
                frames = histories.get(lane.player)!,
                within = (from: number, to: number) => frames.filter(frame => frame.source >= from - EPS && frame.source <= to + EPS);
            const keys = (frames: Frame[]) => Float64Array.from(frames.flatMap(frame => [frame.time, ...frame.value.slice(1)]));
            const track = {
                player: lane.player,
                points: frames.map(frame => ({x: frame.value[1], y: frame.value[2]})),
                lengths: frames.map(frame => semantic(original, frame.source))
            };
            return {
                ...lane,
                track,
                phases: lane.phases.map((phase, i) => {
                    const entries = within(original.phases[i]!.start, original.phases[i]!.end);
                    return {...phase, keys: keys(entries), linear: true, waits: waits(entries)};
                }),
                legs: lane.legs.map((leg, i) => {
                    const before = original.legs[i]!,
                        entries = within(before.start, before.end),
                        points = entries.map(frame => ({x: frame.value[1], y: frame.value[2]})),
                        distances = entries.map(frame => semantic(original, frame.source));
                    const length = points.slice(1).reduce((sum, point, i) => sum + Math.hypot(point.x - points[i]!.x, point.y - points[i]!.y), 0);
                    return {
                        ...leg,
                        route: {player: lane.player, points, lengths: distances},
                        travel: {
                            distances,
                            times: entries.map(frame => frame.time - leg.start),
                            length,
                            waits: waits(entries).map(([from, to]) => [from - leg.start, to - leg.start] as [number, number])
                        }
                    };
                })
            };
        })
    };
}
/** 路线全部确定后，所有通道共用同一个单调时间映射；绕路不能压进旧时长而超速。 */
function paceTimeline(timeline: Timeline): Timeline {
    const knots = [
        ...new Set([
            0,
            timeline.total,
            ...timeline.lanes.flatMap(lane => [
                lane.total,
                ...lane.phases.flatMap(phase => Array.from({length: phase.keys.length / TOKEN_STRIDE}, (_, i) => phase.keys[i * TOKEN_STRIDE]!)),
                ...lane.legs.flatMap(leg => [leg.start, leg.end, ...(leg.travel?.times.map(t => leg.start + t) ?? [])])
            ])
        ])
    ]
        .filter(Number.isFinite)
        .sort((a, b) => a - b);
    const before = {x: 0, y: 0, size: 1, alpha: 1, face: 0, inside: false, phase: -1} as TokenSample,
        after = {...before};
    const times = [knots[0] ?? 0];
    for (let i = 1; i < knots.length; i++) {
        const a = knots[i - 1]!,
            b = knots[i]!,
            mid = (a + b) / 2;
        let span = b - a;
        for (const lane of timeline.lanes) {
            sampleLane(lane, a, before);
            sampleLane(lane, b, after);
            if (before.alpha <= EPS && after.alpha <= EPS) continue;
            const rate = lane.legs.find(leg => mid >= leg.start && mid < leg.end)?.rate ?? WALK_RATE;
            span = Math.max(span, Math.hypot(after.x - before.x, after.y - before.y) / (WALK_SPEED * rate));
        }
        times.push(times.at(-1)! + span);
    }
    if (times.every((value, i) => Math.abs(value - knots[i]!) < EPS)) return timeline;
    return retimeTimeline(timeline, knots, times);
}

function retimeTimeline(timeline: Timeline, knots: number[], times: number[]): Timeline {
    const time = (value: number) => (value < 0 || !Number.isFinite(value) ? value : interpolate(knots, times, value));
    const keys = (input: Float64Array, stride: number) => {
        const result = input.slice();
        for (let i = 0; i < result.length; i += stride) result[i] = time(result[i]!);
        return result;
    };
    return {
        ...timeline,
        total: time(timeline.total),
        lanes: timeline.lanes.map(lane => ({
            ...lane,
            total: time(lane.total),
            hideFrom: time(lane.hideFrom),
            phases: lane.phases.map(phase => ({
                ...phase,
                start: time(phase.start),
                end: time(phase.end),
                keys: keys(phase.keys, TOKEN_STRIDE),
                departAt: phase.departAt === undefined ? undefined : time(phase.departAt),
                arriveAt: phase.arriveAt === undefined ? undefined : time(phase.arriveAt),
                waits: phase.waits?.map(([from, to]) => [time(from), time(to)])
            })),
            legs: lane.legs.map(leg => ({
                ...leg,
                start: time(leg.start),
                end: time(leg.end),
                departAt: leg.departAt === undefined ? undefined : time(leg.departAt),
                arriveAt: leg.arriveAt === undefined ? undefined : time(leg.arriveAt),
                travel: leg.travel && {
                    ...leg.travel,
                    times: leg.travel.times.map(t => time(leg.start + t) - time(leg.start)),
                    waits: leg.travel.waits?.map(([from, to]) => [time(leg.start + from) - time(leg.start), time(leg.start + to) - time(leg.start)])
                }
            })),
            poses: lane.poses.map(pose => ({...pose, start: time(pose.start), end: time(pose.end)})),
            shots: lane.shots.map(time),
            status: lane.status.map(state => ({...state, start: time(state.start), end: time(state.end)}))
        })),
        sprites: timeline.sprites.map(sprite => ({...sprite, t0: time(sprite.t0), t1: time(sprite.t1), keys: keys(sprite.keys, SPRITE_STRIDE)})),
        figures: timeline.figures.map(figure => ({
            ...figure,
            t0: time(figure.t0),
            t1: time(figure.t1),
            keys: keys(figure.keys, FIGURE_STRIDE),
            die: figure.die === null ? null : time(figure.die),
            hits: figure.hits?.map(time) ?? null,
            poses: figure.poses.map(pose => ({...pose, t: time(pose.t)}))
        })),
        carries: timeline.carries.map(carry => ({
            ...carry,
            reveal: time(carry.reveal),
            end: carry.end === null ? null : time(carry.end),
            until: time(carry.until),
            back: time(carry.back)
        })),
        events: timeline.events.map(event => ({...event, t: time(event.t)})),
        doors: timeline.doors.map(event => ({...event, t: time(event.t)})),
        actions: timeline.actions.map(action => ({...action, start: time(action.start), end: time(action.end)}))
    };
}

const enemyNames = defineDataResource('data/catalogs/map-enemy-names.json', value => {
    const names = value as {families: Record<string, {zh: string; en: string}>};
    return new Map(
        Object.entries(names.families).flatMap(
            ([family, name]) =>
                [
                    [name.zh, family],
                    [name.en, family]
                ] as const
        )
    );
});
