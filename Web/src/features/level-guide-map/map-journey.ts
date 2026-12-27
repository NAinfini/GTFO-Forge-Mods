import {
    guideUplinkCommandRegistered,
    guideUplinkPointId,
    resolveGuideUplinkPair,
    type GuideUplinkSelection,
    type GuideUplinkChoices
} from '../../forge/level-guide/guide-uplink.ts';
import {layoutItemKey, layoutNeedOf, type LayoutItem, type LayoutWarp, type LayoutZone, type PublicLevelLayout} from '../../forge/level-guide/guide-layout.ts';
import {indexNativeEffects, nativeEffectIdentity, type LayoutEventEffect} from '../../forge/level-guide/guide-effects.ts';
import type {guideActionSequence, GuideStepAction} from '../../forge/level-guide/guide-source.ts';
import type {z} from 'zod';
import {bigCarry, buildTimeline, pointInto} from './map-anim.ts';
import {emptyActFields, guideAction, primitiveSeconds, primitivesOf, waitSeconds, prepareGuideAct, type PrimitiveId} from './blocks/library.ts';
import type {PublicText} from '../../forge/level-guide/guide-public.ts';
import {guidePlayers} from '../../shared/level-guide/guide-players.tsx';
import {generatorAddress, plannedPerZone, zoneWalk} from './map-model.ts';
import {pairId, type ItemPair, type PairKind, type StepPair} from './map-pairs.ts';
import {pathLengths, type Bounds, type MapModel, type MapPath, type Point} from './map-types.ts';
import {journeySceneSpace, type ActKind, type GuideScene, type GuideSceneSpace} from './map-scene.ts';

// 四名队员沿真实门路走完每一步：路线、队员、搬运的钥匙、电池与隔离钥匙都来自同一次推演，地图上画的线就是队员走的路。
// 推演按步骤顺序记住每扇门开没开、谁拿着哪件东西、每台发电机插了几块电池、每台隔离门控制器插没插钥匙：
// 锁着的门只有在之前（或这一步更早）真的拿到钥匙、插够电池、去过控制它的终端之后才能穿过，否则队员停在门前。
// 每一步开始前的世界状态（拿走了哪些东西、哪些门开了、哪些发电机和控制器用过了）随结果一起给出：
// 地图直接按它画，跳到任何一步都和从头播放到那一步一样。

/** 停留位置：区域里（队员站位），或某扇门的门前（门外父区一侧）。 */
export type Spot = {zone: string; door?: string};
/** 攻略声明的补给搬运：这一队从 from 的区域拿弹药 / 工具包，搬到 to 放下（不记录箱体坐标，也不把资源次数当包数）。 */
export type ResourceCarry = {kinds: readonly ('ammo' | 'tool')[]; from: readonly string[]; to: string};
/** 一步里的一队：哪几名队员、走到哪个区域、做什么、搬什么补给。步骤没有分队数据时全队一起走到这一步的终点。 */
export type PartyGroup = {players: number[]; to: string; task: PublicText | null; role?: 'carry' | 'guard' | 'code'; carry?: ResourceCarry | null};
/** 一步里依次到达的位置；随机检查点已由共同的目的地逻辑选出本次要查的一处。 */
export type Waypoint = {kind: 'spot'; spot: Spot; terminal?: string};
/** 一条终端指令的用途：alarm-off 关警报（DEACTIVATE_ALARMS）；verify 反应堆验证；unlock 布局终端配置里开 / 解锁某扇门的指令；
 *  query 查询（PING、QUERY、LIST、READ……）；operate 其他（任务指令等）。 */
export type CommandIntent = 'alarm-off' | 'verify' | 'unlock' | 'query' | 'download' | 'operate';
/** 指令在哪里输入：zones 是能确定的区域（布局终端配置、这一步去的终端、攻略写明的区域）；basis 是依据，none 表示没有能确定的区域。
 *  doors 是 unlock 指令按布局配置开 / 解锁的门。 */
export type StepCommand = {
    text: string;
    verb: string;
    intent: CommandIntent;
    zones: readonly string[];
    doors: readonly string[];
    terminals?: readonly string[];
    basis: 'layout' | 'target' | 'purpose' | 'none';
    problem?: string;
};
/** objectives：这一步要完成的任务目标（objective/<层>），走到它的任务发电机却没有电池可插时记为缺电池。
 *  commands：这一步有终端指令；verify：指令里有反应堆验证（REACTOR_VERIFY）；commandList 是逐条的指令、用途与输入位置。
 *  terminalZones：指令写明要在这些区域的终端输入（走到那里时一人去终端）；anyTerminal：还有在哪台终端都能输的查询指令。 */
export type JourneyStep = {
    waypoints: Waypoint[];
    party: PartyGroup[] | null;
    optional: boolean;
    final: boolean;
    /** 这一步演出的动作（攻略声明）：clear / sneak 在这一步的这个区域按逐区打法交火，不在别的步骤、别的时候演。 */
    actions: readonly GuideStepAction[];
    objectives: string[];
    commands: boolean;
    verify: boolean;
    terminalZones: readonly string[];
    anyTerminal: boolean;
    commandList: readonly StepCommand[];
    /** 可选支路返回其真实分岔位置；仍经同一门路与原生传送调度。 */
    resume?: {player: number; spot: Spot; point: Point}[];
    uplink?: GuideUplinkSelection;
    /** 显式计划路点阶段只在该路点执行，不借经过的设备代做。 */
    sequenceZone?: string;
    sequence?: Omit<z.infer<typeof guideActionSequence>, 'objective'> & {objective: string; receiver?: string};
    deferObjectives?: readonly string[];
    interactions?: readonly {id: string; source: string; filter: string}[];
};
/** 一条路线在一个区域的打法（攻略逐区研究的结论）：approach 是清怪、潜行或两者兼有；kills 是要打掉的原生敌种（Enemy.persistentID），
 *  scope 是整区、路上或首房，condition 是只有路线上发生了这个动作（警报、扫描、进区……，at 是它的门或区域）才打；spared 是放过、照样睡着的敌种。
 *  pending：还没研究出结论，画面上写明这一区打法未核实，不替它决定清怪或绕过。 */
export type ZoneTactic = {
    zone: string;
    pending: boolean;
    approach: readonly ('clear' | 'sneak')[];
    /** names 是这些敌种的站内中文名（动画投影给的原生敌种名）：沿途击杀不改这一区敌群的死活，只按名字演。 */
    kills: readonly {
        ids: readonly number[];
        names: readonly string[];
        scope: 'zone' | 'path' | 'first-room';
        condition: {action: 'alarm' | 'scan' | 'wake' | 'enter-zone' | 'noise'; at: string} | null;
    }[];
    spared: readonly number[];
};
type ZoneKill = ZoneTactic['kills'][number];

/** 一名队员这一步走的折线（画布坐标），lengths 是到每个点的累计长度。 */
export type Track = {player: number; points: Point[]; lengths: number[]};
/** objective-item：任务要搬的大件（货箱、HSU 等，手持大件），拿到后一直挂在搬运者身上，直到插进装置或带到撤离点；
 *  ammo / tool：攻略声明的补给搬运（弹药包、工具包），从来源区搬到目的区放下。口袋里的收集物不是搬运物，只计数。 */
type CarryKind = PairKind | 'objective-item' | 'ammo' | 'tool';
/** 搬运：钥匙、电池或隔离钥匙跟着搬它的队员走。id 是这件东西（钥匙卡按配对，电池与隔离钥匙按每一件），pair 是攻略给它的配对编号（没有配对的没有）；
 *  start / end 是在搬运者折线上的距离（null：步骤开始前就拿着 / 这一步结束时还拿着），用掉时从队员身上移到门、发电机或控制器（to）。
 *  拿起发生在 start 处的搜索之后（找到的那一刻），用掉发生在 end 处的扫描或操作之前。
 *  hide 是拿起那一刻在原处消失的图标（这件东西的最后一份被拿走）。 */
export type Carry = {
    id: string;
    pair?: string;
    kind: CarryKind;
    glyph?: GuideSceneSpace['items'][number]['glyph'];
    color: string;
    carrier: number;
    start: number | null;
    end: number | null;
    to: Point | null;
    endState?: CarryEnd;
    receiver?: string;
    hide: string[];
    origin?: {address: string; zone: string; point: Point};
    /** 交出时所在的区域（end 有值时）。 */
    toZone?: string;
    /** 双手搬的大件最后送到哪里（整条路线上它最后一次交出的地方）：拿在手上的每一步都知道要送去哪。 */
    goal?: CarryGoal;
};
/** set-down 放在地上（之后还可能再拿起）；inserted 插进装置、发电机；delivered 在撤离点交付。 */
type CarryEnd = 'set-down' | 'inserted' | 'delivered';
/** 物品此刻的状态；交出后 at 是它留下的位置（画布坐标）。 */
type SettledItem = {id: string; kind: CarryKind; carrier: number | null; state: 'held' | CarryEnd; at?: Point};
type CarryGoal = {
    point: Point;
    zone: string;
    zoneNumber: number | null;
    kind: 'device' | 'generator' | 'extraction' | 'drop';
    /** 装置的任务物件种类（layout objectiveKind）；发电机的序号（从 0 起）。 */
    objectiveKind?: string;
    generator?: number;
};
/** 这一步打开的门、插上电池的发电机、插上钥匙的控制器、完成的任务目标：走到那里时闪一下；done 时从这一刻起算作完成。
 *  player 是走到那里的那一队里的一名队员（时间按他的折线算），after 表示在那一处的扫描或操作结束之后才发生（开门、完成目标）。 */
export type Pulse = {address: string; at: number; done: boolean; player: number; after: boolean};
/** 门的变化（与 Pulse 同一套时间口径）：open 门板打开（同时解锁）；unlock 只解锁，门仍关着；lock 上锁，不等于把开着的门板关上。
 *  source：route 攻略路线过门，native 原生事件，terminal 终端指令，controller 隔离控制器插钥匙。 */
export type DoorChange = {
    door: string;
    change: 'open' | 'unlock' | 'lock';
    at: number;
    player: number;
    after: boolean;
    source: 'route' | 'native' | 'terminal' | 'controller';
};

/** 队员在一处停下来做的事（单位：1× 下的秒）。
 *  entry 电梯落地；search 分头搜找钥匙、电池、任务物品，找到的人带上它；collect 分头拾取区域里的资源与日志；
 *  scan 开门扫描（alarm 时防守来怪）；blood 血门开门迎敌；terminal 终端操作；objective 任务目标（HSU、反应堆、上行链路……）；
 *  hold 按攻略守点；warp 维度跃迁；extract 撤离；threat 进入有首领的区域（不占时间的提示）；
 *  supply 主线路过的区域里有资源：只在区域上预览有什么（可选），队伍不停下搜。
 *  alarm 不停的警报（扫描完成也不停刷）还没关掉时队伍照常赶路：边走边转身开火，敌人从刷怪的一侧一直追来（一段路，jump 是路长）；
 *  sneak 潜行穿过有休眠敌人的区域：压低身子慢慢走，休眠的敌人留在原地，不开火（一段路，只在这个区域的边界以内）；
 *  clear 攻略要求清掉的区域：大怪醒着，全队边走位边集火，大怪掉血倒下（母体倒下前后放出崽子），清完接着走。
 *  ambush 原生事件刷出的一波（开门、靠近门、终端指令、任务事件……），没有扫描或守点可挂时单独演：敌人从刷怪方向扑来，全队转身开火。
 *  gap 穿过的门没有地形路线：队伍在这一侧淡出，再在另一侧出现（跳过的折线不走、不画）。
 *  alarm 与 sneak 的时长按路长与播放步速在时间表里算。 */
type WarpMove = {
    id: string;
    on: LayoutWarp['on'];
    delay: number;
    from: string;
    to: string;
    dimension: number;
    arrival: 'native-target' | 'target-zone-anchor' | 'dimension-start' | 'flash-return';
    gap: string | null;
    source: string;
    group: number | null;
};
/** 要击杀的大怪：name 是站内中文名，at 是示意位置（数据只有区域，没有坐标），brood 是母体（会放出崽子），asleep 是休眠组（先被惊醒）。 */
type Boss = {name: string; at: Point; brood: boolean; asleep: boolean};
/** 扫描段的形状：team 全队站进一个大圈，big / small 单圈，cluster 一串小圈，sustained 持续站圈，moving 移动圈。按原生 ChainedPuzzle 块名归类。 */
type ScanShape = 'team' | 'big' | 'small' | 'cluster' | 'sustained' | 'moving';
/** 区域里拾取的东西：四种资源包（区域资源数据）与日志（日志资料给出的区域）。 */
type Loot = 'health' | 'ammo' | 'tool' | 'disinfection' | 'log';
/** at 是在这一队折线上的距离；area 是动作所在区域的内容区（分头搜找只在这里面走）；center 是动作的位置（门前、物品、终端、撤离点）。
 *  found 是这次搜到的搬运物（Carry.id），foundAt 是它在图上的标记；spawns 是来怪的方向：警报从队伍这一侧（来路的门、所在区域的另一头）涌来，
 *  守点与反应堆按区域的门；burst 是血门：门后的敌人从这扇门里冲出来；
 *  terminal 是这一步要用的终端位置（反应堆验证、终端指令）；to 是跃迁的落点；jump 是跃迁跳过的折线长度（不走路），潜行时是潜行走过的折线长度。
 *  unending：这里拉起的波次不停刷（警报扫描完成也不停刷，或没有总预算的事件波次）；alarmOff：在这里的终端关掉不停的警报。
 *  enemies 是敌人种类（站内中文名）：警报扫描与不停的警报是波次敌群，潜行是这个区域休眠的敌群。
 *  sleepers 是这里还活着的休眠敌人的示意位置（潜行时绕开；交火时留在原地，不当作被打掉）：数据只有区域与估算只数，没有坐标，取区域内容区里离队伍路线最远的空位；
 *  sleeping 是这些休眠敌人的种类。victims 是清怪时被打掉的普通敌群的示意位置。
 *  chased：持续的警报响着时在这里做事（搜找、终端……），敌人照样从这些方向追来，队员边做边开火；bosses 是 clear 要击杀的大怪。
 *  waves 是这一动作里出现的原生波次（攻略动画投影的波次身份）。
 *  round 是反应堆这一动作推进到第几轮（from–to，共 total 轮）；gathered 是这里放进口袋的收集物（物品组、件数、累计）。 */
export type Act = {
    kind: ActKind;
    players: number[];
    at: number;
    jump: number;
    seconds: number;
    zone: string;
    center: Point;
    area: Bounds;
    block?: PrimitiveId;
    door?: string;
    caption?: PublicText;
    command?: string;
    /** 终端成功返回与操作接受均绑定实际输入位置；不由 commands 布尔值推断。 */
    commandResults?: {text: string; outcome: 'returned' | 'accepted'}[];
    destination?: string;
    carried?: string[];
    /** 插进装置的是哪类物品（电池插发电机、隔离钥匙插控制器、任务大件插装置）。 */
    inserted?: CarryKind;
    /** 这一动作里原生事件改了雾或灯光（SetFogSettings、灯光开关）。 */
    world?: ('fog' | 'lights')[];
    /** 攻略写明在这扇门或这个守点用的防守工具：C-foam 封门、架哨戒炮（埋雷另记在 mines）。 */
    defense?: {kind: 'foam' | 'sentry'; at: Point}[];
    download?: {target: string; completed: number; total: number};
    operations?: string[];
    uplink?: {
        generationId: string;
        source: string;
        receiver: string;
        terminal: string;
        role: 'sender' | 'receiver';
        log?: {file: string; selection: 'runtime' | 'captured'};
    };
    nativeRound?: {source: string; round: number; phase: 'start' | 'wave' | 'code' | 'verify' | 'retry'; seconds: number | null};
    openZones?: string[];
    warp?: WarpMove;
    /** During a persistent alarm this event overlaps travel rather than holding the whole party. */
    concurrent?: boolean;
    found: string[];
    foundAt: Record<string, Point>;
    loot: Loot[];
    scan: {shapes: ScanShape[]; alarm: boolean; filter?: string; path?: Point[]} | null;
    spawns: Point[];
    burst: Point | null;
    mines: boolean;
    objective: string | null;
    verify: boolean;
    terminal: Point | null;
    to: Point | null;
    commands: boolean;
    unending: boolean;
    alarmOff: boolean;
    enemies: string[];
    sleepers: Point[];
    sleeping: string[];
    victims: Point[];
    chased: Point[];
    bosses: Boss[];
    waves: string[];
    round: {from: number; to: number; total: number} | null;
    gathered: {item: number; count: number; total: number}[];
    /** 开门扫描与血门：开的是进哪个区域（区域编号）的门。 */
    opens: number | null;
    /** 清怪动作是潜行里顺手打掉的（安静地走，只打路上写明要杀的，其余的照样睡着）。 */
    quiet: boolean;
    /** 跃迁等待：原生要等的秒数（展示秒数按统一节奏夹在最短/最长之间）。 */
    wait?: number;
    /** 全队传送的合流屏障；等待别队完成当前动作，不是可单独压缩的原生倒计时。 */
    waitForTeam?: string;
    /** 这一动作的主动画原语（guide-primitives）。 */
    primitive?: PrimitiveId;
};
/** 锁着的门挡住了路线：攻略这一步要穿过它，但之前没满足开它的前置（钥匙、插够电池、执行过解锁指令、用过隔离门控制器）。 */
export type Blocked = {door: string; lock: 'keycard' | 'generator' | 'locked' | 'bulkhead'};
/** 这一步要用一件东西，队员身上却没有：门锁发电机缺电池、任务发电机没电池可插、控制器没钥匙可插。 */
export type Missing = {kind: CarryKind; target: string};
/** 区域里的一个原生敌群（EnemyGroup 一组）：sleeping 休眠且活着，awake 醒着（侦察 / 检测组开局就醒着），dead 已被打掉，
 *  unknown 条件击杀（首房等）是否发生未核实。alive / dead 是按敌种记的存活与已杀。 */
type PopulationState = {id: string; zone: string; state: 'sleeping' | 'awake' | 'dead' | 'unknown'; alive: string[]; dead: string[]};
/** 还在刷的波次实例：id 是原生波次身份；stop 是能停它的关警报终端所在区域（null：资料里没有直接配置）。 */
type WaveState = {id: string; enemies: string[]; stop: string | null};
/** 一步开始前的世界：taken 是每组物品（layout.items 下标）已经被拿走几份，bulkheadKeys 是已经拿走的隔离钥匙，
 *  done 是已经打开的门、供上电的发电机图标、插过钥匙的控制器。
 *  populations 是每个原生敌群的状态，waves 是跨步还在刷的波次，carried 是队员身上的搬运物（大件、钥匙、电池、补给），
 *  gathered 是口袋收集物的累计件数（物品组下标 → 件数），inserted 是插进装置的任务物品。跳到某一步与从头播放到这一步看到的是同一份状态。 */
export type JourneyState = {
    taken: Record<number, number>;
    bulkheadKeys: number[];
    done: string[];
    /** 这一步开始时门板已开的门与已解锁的门（攻略推演的状态，不是原生实测）。 */
    doors: {open: string[]; unlocked: string[]};
    takenByZone?: Record<string, number>;
    populations: PopulationState[];
    waves: WaveState[];
    carried: {id: string; kind: CarryKind; carrier: number}[];
    gathered: Record<number, number>;
    inserted: string[];
    settledItems: SettledItem[];
};
/** 这一步电池实际插进了哪扇门的发电机（按所选路线推演，不沿用另一条路线的配对）。 */
export type Insertion = {cell: string; door: string};
/** 这一步穿过的、没有地形路线的门：point 是门的真实位置，路线在这里断开（不画线）；zone 是门后的区域编号。 */
export type RouteGap = {door: string; point: Point; zone: number};
/** 队员 2×2 站位的半间距；门前停步点离门标记的距离（让四人站位不压住门图标）。 */
const SLOT = 12.5,
    FRONT = 56;
const slotOffset = (player: number): Point => ({x: ((player - 1) % 2 ? 1 : -1) * SLOT, y: (player < 3 ? -1 : 1) * SLOT});
const add = (a: Point, b: Point) => ({x: a.x + b.x, y: a.y + b.y});
const same = (a: Point, b: Point) => Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5;
const tidy = (points: Point[]) => points.filter((point, index) => !index || !same(points[index - 1]!, point));

/** 折线上距起点 distance 处的点。 */
const pointAt = (points: Point[], lengths: number[], distance: number): Point => {
    const out = {x: 0, y: 0};
    pointInto(points, lengths, distance, out);
    return out;
};

/** 队员在区域里没事做时站在哪：区域中间，四人排成 2×2，就在这个区域正在发生的事旁边，不躲到固定的角上。
 *  在区域里做事（搜找、拾取、扫描、操作）时队员从这里分头走开，做完回到这里一起出发。 */
function anchorOf(model: MapModel, zone: string): Point | undefined {
    return model.byAddress.has(zone) ? model.points.get(zone) : undefined;
}

/** 实机关卡从已采集的电梯落点开始；示意教程才使用区域锚点。 */
function spawnAnchor(model: MapModel): Point {
    if (!model.plan) {
        const point = anchorOf(model, model.layout.start);
        if (point) return point;
    } else {
        const landing = model.plan.terrain.points.find(
            point => point.kind === 'elevatorLanding' && point.captureStage === 'elevatorLanded' && point.zoneId === model.layout.start
        );
        const dimension = model.byAddress.get(model.layout.start)?.zone.dimension;
        if (landing && dimension !== undefined) return model.plan.project(dimension, landing.position[0], landing.position[2]);
    }
    throw Error('guide-navigation-spawn: ' + model.layout.level);
}
/** 区域内容区里没有图标和文字的空位：电梯落地、撤离点用它，不落在左上角的区域标题上。
 *  候选点取内容区中间到偏下的网格，选离这个区域里的物品格、终端、隔离门标记和门最远的一个；同样远时取更靠中间偏下的。 */
function openSpot(model: MapModel, zone: string): Point | undefined {
    const placed = model.byAddress.get(zone);
    if (!placed) return undefined;
    if (zone === model.layout.start && model.plan) {
        const landing = model.plan.terrain.points.find(
            point => point.kind === 'elevatorLanding' && point.captureStage === 'elevatorLanded' && point.zoneId === zone
        );
        if (landing) return model.plan.project(placed.zone.dimension, landing.position[0], landing.position[2]);
    }
    const area = placed.contentBounds;
    const marks = [
        ...model.chips.filter(chip => chip.zone === zone).map(chip => chip.point),
        ...model.mechanisms.filter(marker => marker.zone === zone).map(marker => marker.point),
        ...model.bulkheadMarkers.filter(marker => marker.zone === zone).map(marker => marker.point),
        ...[...model.doors.values()].filter(door => door.zone === zone || door.parent === zone).map(door => door.point)
    ];
    const ideal = {x: area.x + area.width / 2, y: area.y + area.height * 0.62};
    let best = ideal,
        score = -Infinity;
    for (const fx of [0.3, 0.4, 0.5, 0.6, 0.7])
        for (const fy of [0.45, 0.55, 0.65, 0.75]) {
            const point = {x: area.x + area.width * fx, y: area.y + area.height * fy};
            const clear = Math.min(80, ...marks.map(mark => Math.hypot(mark.x - point.x, mark.y - point.y)));
            const value = clear - Math.hypot(point.x - ideal.x, point.y - ideal.y) * 0.25;
            if (value > score) {
                score = value;
                best = point;
            }
        }
    return best;
}
/** 区域内容区里离 from 最远的一处（区域的另一头）：警报来怪从队伍身后的这一侧涌来。 */
function farSide(area: Bounds, from: Point): Point {
    const corners = [
        {x: area.x + area.width * 0.15, y: area.y + area.height * 0.2},
        {x: area.x + area.width * 0.85, y: area.y + area.height * 0.2},
        {x: area.x + area.width * 0.15, y: area.y + area.height * 0.85},
        {x: area.x + area.width * 0.85, y: area.y + area.height * 0.85}
    ];
    return corners.reduce((best, corner) => (Math.hypot(corner.x - from.x, corner.y - from.y) > Math.hypot(best.x - from.x, best.y - from.y) ? corner : best));
}

/** 门连线（父区接点 → 门 → 子区接点）在门前停步点处分成两段：approach 走到门前，pass 从门前穿过门进子区。 */
type DoorGeometry = {approach: Point[]; pass: Point[]; front: Point};
const doorCache = new WeakMap<MapModel, Map<string, DoorGeometry | null>>();
function doorGeometry(model: MapModel, address: string): DoorGeometry | null {
    let cache = doorCache.get(model);
    if (!cache) {
        cache = new Map();
        doorCache.set(model, cache);
    }
    if (cache.has(address)) return cache.get(address)!;
    const door = model.doors.get(address);
    let result: DoorGeometry | null = null;
    if (door?.parent && door.exit) {
        // 攻略矩形里的路线是示意线；缺导航几何时仍沿已核对的门与两侧接点走，不能把缺地形变成传送。
        const link = door.link ?? [door.exit.point, door.point, door.entry.point],
            lengths = pathLengths(link),
            at = nearestOnPath(door.point, link, lengths).distance;
        const split = Math.max(0, at - FRONT),
            front = pointAt(link, lengths, split);
        result = {
            front,
            approach: tidy([...link.filter((_, index) => lengths[index]! < split), front]),
            pass: tidy([front, ...link.filter((_, index) => lengths[index]! > split)])
        };
    }
    cache.set(address, result);
    return result;
}
const childOf = (model: MapModel, door: string) => model.doors.get(door)?.zone;
/** 没有地形路线的门：实机地形里没有门前的停步点。 */
const pathless = (model: MapModel, door: string) => {
    const placed = model.doors.get(door);
    return !!placed?.parent && placed.link === null;
};
/** 门位置只对有父区、有门路的门成立；没有父区的门（关卡入口）按所在区域算；没有地形路线的门在门外的父区里等。 */
const normalize = (model: MapModel, spot: Spot): Spot =>
    spot.door && !doorGeometry(model, spot.door)
        ? {zone: pathless(model, spot.door) ? model.doors.get(spot.door)!.parent! : (childOf(model, spot.door) ?? spot.zone)}
        : spot;
const zoneOfSpot = (model: MapModel, spot: Spot) => (spot.door ? (model.doors.get(spot.door)?.parent ?? spot.zone) : spot.zone);
const sameSpot = (a: Spot, b: Spot) => a.zone === b.zone && a.door === b.door;
/** 队员站的位置：区域里是角上的站位，门前是停步点。 */
function standPoint(model: MapModel, spot: Spot): Point | undefined {
    return spot.door ? doorGeometry(model, spot.door)?.front : anchorOf(model, spot.zone);
}

/** 一队人沿区域树走：points 的最后一点是当前位置；draw[i] 表示 points[i-1]→points[i] 这一段画不画线
 *  （区域中心与角上站位之间、传送不画）。marks 是这一段路上「有事发生」的点（拿起、用掉、开门、第一次进一个区域）。 */
type Walker = {
    players: number[];
    spot: Spot;
    terminal?: string;
    points: Point[];
    possible: boolean[];
    draw: boolean[];
    atAnchor: boolean;
    marks: number[];
    /** 这一队在这一步做的事（按折线下标），进入当前区域时的下标，跃迁落点的下标。 */
    acts: RawAct[];
    since: number;
    jumps: number[];
    /** 经过的门缺导航路径时保留诊断；示意线照样经过门，不产生跳跃。 */
    gaps: Set<string>;
    /** 走进有活着的休眠敌群的区域（进入时的下标与那一刻还活着的休眠敌种）：没有交火就潜行，有交火时休眠的敌人留在原地照样画出来。 */
    quiet: {zone: string; index: number; kinds: string[]}[];
    /** 持续的警报响着时走进区域（或拉响警报）的下标，和这一段敌人从哪来、刷什么、是哪些波次；calm 是警报停下的下标。 */
    /** from：在这一点由这个动作拉起的警报，同一点上排在它之前的动作（例如取样前的扫描）不算在警报里。 */
    alarmed: {index: number; zone: string; spawns: Point[]; enemies: string[]; waves: string[]; openZones: string[]; from?: RawAct}[];
    calm: number[];
    /** 只为去终端输指令而单独走的一人（其余人留守）。 */
    typing?: boolean;
};
/** distance：动作从折线上这个距离开始（潜行在区域边界处开始），不给时是 index 那一点。 */
type RawAct = Omit<Act, 'at' | 'players' | 'seconds' | 'jump'> & {index: number; length?: number; distance?: number; duration?: number};
const blankAct = (kind: ActKind, index: number, zone: string, center: Point, area: Bounds): RawAct => ({
    kind,
    index,
    zone,
    center,
    area,
    ...emptyActFields()
});
const newWalker = (players: number[], spot: Spot, start: Point, possible: boolean, typing?: boolean): Walker => ({
    players,
    spot,
    points: [start],
    possible: [possible],
    draw: [false],
    atAnchor: !spot.door,
    marks: [],
    acts: [],
    since: 0,
    jumps: [],
    gaps: new Set(),
    quiet: [],
    alarmed: [],
    calm: [],
    typing
});
const EPSILON = 1e-6;
const warpIdentity = (warp: LayoutWarp) =>
    warp.sources.map(source => (source.kind === 'datablock' ? `${source.block}/${source.id}/${source.field}` : JSON.stringify(source))).join('|');
export function warpEffect(layout: PublicLevelLayout, warp: LayoutWarp): LayoutEventEffect | undefined {
    return layout.effects?.find(
        effect =>
            effect.effect.kind === 'warp' &&
            warp.sources.some(
                native =>
                    native.kind === 'datablock' &&
                    effect.operation.block === native.block &&
                    effect.operation.id === native.id &&
                    effect.operation.field === native.field
            )
    );
}
/** 精确世界事件标记优先；没有公开原生点时只用原生目标区或目标维度首区锚点，缺口随动作保留。 */
function warpArrival(model: MapModel, warp: LayoutWarp) {
    const effect = warpEffect(model.layout, warp),
        filter = effect?.target.objectFilter;
    const marker = filter
        ? [...(model.plan?.terrain.objects ?? []), ...(model.plan?.terrain.points ?? [])].find(
              row =>
                  row.zoneId &&
                  model.byAddress.get(row.zoneId)?.zone.dimension === warp.dimension &&
                  row.id.split('/').some(part => {
                      try {
                          return decodeURIComponent(part) === filter;
                      } catch {
                          return false;
                      }
                  })
          )
        : undefined;
    const target = marker?.zoneId ?? effect?.target.zone ?? warp.zone;
    const zone =
        (target ? model.byAddress.get(target) : undefined) ?? model.zones.find(zone => zone.zone.dimension === warp.dimension && zone.zone.parent === null);
    if (!zone) return null;
    const point = marker
        ? (model.points.get(marker.id) ?? model.plan!.project(warp.dimension, marker.position[0], marker.position[2]))
        : (openSpot(model, zone.zone.address) ?? model.points.get(zone.zone.address)!);
    return {
        zone: zone.zone.address,
        point,
        arrival: marker ? ('native-target' as const) : !filter && target ? ('target-zone-anchor' as const) : ('dimension-start' as const),
        gap: marker
            ? null
            : filter
              ? `原生落点标记 ${filter} 未导出；使用 ${zone.zone.address} 锚点`
              : `原生运行期跃迁落点未导出；使用 ${zone.zone.address} 锚点`
    };
}
const insideBounds = (area: Bounds, point: Point) =>
    point.x >= area.x - 0.5 && point.x <= area.x + area.width + 0.5 && point.y >= area.y - 0.5 && point.y <= area.y + area.height + 0.5;
/** 折线上第 index 点所在的那一段「在 area 里面」的路：往前、往后走到出区域边界的地方（按距离）。 */
function spanInside(points: Point[], lengths: number[], index: number, area: Bounds): [number, number] {
    const cross = (a: Point, b: Point, from: number, to: number) => {
        // a 在里面、b 在外面：二分找出边界那一点。
        let low = 0,
            high = 1;
        for (let step = 0; step < 20; step++) {
            const middle = (low + high) / 2;
            if (insideBounds(area, {x: a.x + (b.x - a.x) * middle, y: a.y + (b.y - a.y) * middle})) low = middle;
            else high = middle;
        }
        return from + (to - from) * low;
    };
    let start = lengths[index]!,
        end = start;
    for (let at = index; at > 0; at--) {
        if (!insideBounds(area, points[at - 1]!)) {
            start = lengths[at]! - cross(points[at]!, points[at - 1]!, 0, lengths[at]! - lengths[at - 1]!);
            break;
        }
        start = lengths[at - 1]!;
    }
    for (let at = index; at + 1 < points.length; at++) {
        if (!insideBounds(area, points[at + 1]!)) {
            end = cross(points[at]!, points[at + 1]!, lengths[at]!, lengths[at + 1]!);
            break;
        }
        end = lengths[at + 1]!;
    }
    return [start, end];
}
type Gate = (door: string, walker: Walker, index: number, stage?: 'prepare' | 'open') => boolean;
type Arrive = (zone: string, walker: Walker, index: number) => void;

/** 从当前位置走到 to。穿门进子区之前问 gate；不让过时停在门前并返回 false。没有区域树连接（跨维度传送）时直接到达。
 *  路线只经过区域中心、门连线与门前停步点：队员从角上的站位出发时先回到区域中心，final 时到达后再走到角上（这两段不画线）。
 *  已经站在某个区域的门前、中途又要「到这个区域」时不走回区域中间：人已经在这个区域里。 */
function walkTo(model: MapModel, walker: Walker, target: Spot, final: boolean, possible: boolean, gate: Gate, arrive: Arrive): boolean {
    const to = normalize(model, target),
        from = walker.spot;
    const push = (draw: boolean, ...points: Point[]) => {
        for (const point of points) {
            walker.points.push(point);
            walker.possible.push(possible);
            walker.draw.push(draw);
        }
    };
    const center = (zone: string) => model.points.get(zone)!;
    const settle = (zone: string) => {
        const anchor = anchorOf(model, zone);
        if (anchor) {
            push(true, anchor);
            walker.atAnchor = true;
        }
    };
    const prepare = (door: string) => {
        if (pathless(model, door)) walker.gaps.add(door);
        return gate(door, walker, walker.points.length - 1, 'prepare');
    };
    const za = zoneOfSpot(model, from),
        zb = zoneOfSpot(model, to);
    // 已经在目标区域里（站在原地或这个区域的门前）：原地不动，下一步从这里接着走，不走回区域中间（起点区域的中间常常就是电梯落点）。
    // 站在门前仍记作门前：下一步从门前出发，按门路线接着走。
    if (sameSpot(from, to) || (!to.door && from.door && za === to.zone)) return true;
    const sequence = zoneWalk(model, za, zb);
    if (!model.byAddress.has(za) || !model.byAddress.has(zb)) return false;
    // 传送只由原生事件执行；目的地区域不能代替原生落点。
    if (!sequence.length) return false;
    if (walker.atAnchor) walker.atAnchor = false;
    /** 进入一个区域：要停在这里时走到区域中间；只是路过（还要从它的另一扇门出去）时不到区域中间，在两条门路线汇合处直接转向下一扇门。 */
    const arriveAt = (zone: string, last: boolean, through = false) => {
        if (!through) push(true, center(zone));
        walker.spot = {zone};
        arrive(zone, walker, walker.points.length - 1);
        if (last && !to.door && final && !through) settle(zone);
    };
    /** 走到的就是这个区域：进门后沿门路线走一小段就停下，不走到区域另一头的原生节点（之后去区域里的东西从这里出发）。 */
    const stopping = (last: boolean) => last && !to.door;
    const stopInside = (into: Point[], door?: Point, zone?: string) => {
        // 从门点（路线经过门时）或路线起点往里量；门外还有一长段通道时，从路线第一次进到区域范围里的地方往里量（不停在通道中间）。
        const lengths = pathLengths(into),
            total = lengths.at(-1)!,
            at = door ? into.findIndex(point => Math.hypot(point.x - door.x, point.y - door.y) < 1) : -1;
        let from = at < 0 ? 0 : lengths[at]!;
        const box = zone ? model.byAddress.get(zone) : undefined;
        if (box)
            for (let walked = from; ; walked = Math.min(total, walked + JOIN_STEP)) {
                if (insideBounds(box, pointAt(into, lengths, walked))) {
                    from = walked;
                    break;
                }
                if (walked >= total) break;
            }
        const cut = from + STOP_INSIDE;
        return total <= cut ? into : tidy([...into.filter((_, index) => lengths[index]! < cut), pointAt(into, lengths, cut)]);
    };
    /** 第 index 段（sequence[index] → sequence[index+1]）穿过的门：出 a 走的一段（out）与进 b 走的一段（into）。没有门路线时为 null。 */
    const leg = (index: number) => {
        const a = sequence[index],
            b = sequence[index + 1];
        if (!a || !b) return null;
        const down = model.byAddress.get(b)?.zone.parent === a;
        const door = (down ? model.byAddress.get(b) : model.byAddress.get(a))?.zone.door?.address,
            geometry = door ? doorGeometry(model, door) : null;
        if (!door || !geometry) return null;
        return {
            door,
            geometry,
            down,
            out: down ? geometry.approach : [...geometry.pass].reverse(),
            into: down ? geometry.pass.slice(1) : [...geometry.approach].reverse().slice(1)
        };
    };
    /** 门路线都连到区域的同一个原生节点（常常在区域另一头，起点区域就是电梯落点）。路过时从进来的路线上
     *  第一个贴着出去路线的点（离门最近的那个）转过去，接到出去路线的对应处，不先走到节点再折回。 */
    let carry: Point[] | null = null;
    const join = (into: Point[], out: Point[], door?: Point): Point[] => {
        if (!into.length || out.length < 2) {
            carry = null;
            return into;
        }
        const lengths = pathLengths(out),
            along = pathLengths(into),
            total = along.at(-1)!;
        // 沿进来的路线每隔一小段看一次（不只看拐点）。
        // 先穿过门点再找汇合处。
        const doorAt = door ? into.findIndex(point => Math.hypot(point.x - door.x, point.y - door.y) < 1) : -1;
        for (
            let walked = doorAt < 0 ? 0 : along[doorAt]!;
            walked <= total + EPSILON;
            walked = walked < total && walked + JOIN_STEP > total ? total : walked + JOIN_STEP
        ) {
            const point = pointAt(into, along, walked);
            const {gap, distance} = nearestOnPath(point, out, lengths);
            if (gap > JOIN_GAP) continue;
            const meet = pointAt(out, lengths, distance);
            carry = tidy([meet, ...out.filter((_, index) => lengths[index]! > distance + EPSILON)]);
            return tidy([...into.filter((_, index) => along[index]! < walked - EPSILON), point, meet]);
        }
        carry = null;
        return into;
    };
    /** 进 b 的一段：路过时与出 b 的下一段接上（下一段从 carry 接着走）。 */
    const enter = (
        into: Point[],
        next: ReturnType<typeof leg> | {out: Point[]} | null,
        through: boolean,
        last: boolean,
        zone: string,
        start = walker.points.at(-1)!,
        door?: string
    ) =>
        through && next
            ? join(into, next.out, door ? model.doors.get(door)?.point : undefined)
            : ((carry = null), stopping(last) ? stopInside([start, ...into], door ? model.doors.get(door)?.point : undefined, zone).slice(1) : into);
    /** 从区域里（不是门前）出发：人站在某扇门的门路线上（上一步进门后停下的地方）时，沿那条路线往里走到与出去路线汇合处再转过去。 */
    const leave = (out: Point[]) => {
        const here = walker.points.at(-1)!;
        for (const door of model.doors.values()) {
            if (door.zone !== za && door.parent !== za) continue;
            const geometry = doorGeometry(model, door.address);
            if (!geometry) continue;
            const path = door.zone === za ? geometry.pass : [...geometry.approach].reverse(),
                lengths = pathLengths(path);
            if (path.length < 2) continue;
            const near = nearestOnPath(here, path, lengths);
            if (near.gap > 1) continue;
            const rest = tidy([here, ...path.filter((_, k) => lengths[k]! > near.distance + EPSILON)]);
            push(true, ...join(rest, out).slice(1));
            return outOf(out);
        }
        // 不在任何门路线上（停在区域里的站位上）：直接走到出去路线上最近的那一点再沿路线出去，不先走到路线起头的原生节点。
        const lengths = pathLengths(out),
            {distance} = nearestOnPath(here, out, lengths);
        return out.length < 2 ? out : tidy([pointAt(out, lengths, distance), ...out.filter((_, index) => lengths[index]! > distance + EPSILON)]);
    };
    const outOf = (fallback: Point[]) => {
        const out = carry ?? fallback;
        carry = null;
        return out;
    };
    const towardDoor = to.door ? doorGeometry(model, to.door) : null;
    let index = 0;
    if (from.door) {
        const geometry = doorGeometry(model, from.door)!,
            child = childOf(model, from.door)!;
        if (sequence[1] === child) {
            prepare(from.door);
            push(true, geometry.front);
            if (!gate(from.door, walker, walker.points.length - 1)) return false;
            const through = sequence.length > 2 && !!leg(1);
            const last = sequence.length === 2;
            push(true, ...enter(geometry.pass.slice(1), leg(1), through, last, child, undefined, from.door));
            index = 1;
            arriveAt(child, last, through || stopping(last));
        } else if (to.door !== from.door) {
            // 从门前回到这个区域里：要从同一区域的另一扇门出去时也不绕回节点。
            const next = sequence.length > 1 ? leg(0) : towardDoor && zb === za ? {out: towardDoor.approach} : null,
                through = !!next;
            const last = sequence.length === 1;
            push(true, ...enter([...geometry.approach].reverse().slice(1), next, through, last, za));
            arriveAt(za, last, through || stopping(last));
        }
    }
    for (; index + 1 < sequence.length; index++) {
        const b = sequence[index + 1]!,
            last = index + 2 === sequence.length,
            current = leg(index);
        if (!current) {
            carry = null;
            arriveAt(b, last);
            continue;
        }
        // 路过 b：还要从它的下一扇（有路线的）门出去，或这一步就停在 b 的另一扇门前。
        const next = !last ? leg(index + 1) : towardDoor && to.door !== current.door ? {out: towardDoor.approach} : null,
            through = !!next;
        const {door, geometry, down} = current;
        if (pathless(model, door)) walker.gaps.add(door);
        if (down) {
            prepare(door);
            push(true, ...(index === 0 && !from.door ? leave(geometry.approach) : outOf(geometry.approach)));
            walker.spot = {zone: sequence[index]!, door};
            if (last && to.door === door) return true;
            if (!gate(door, walker, walker.points.length - 1)) return false;
            push(true, ...enter(current.into, next, through, last, b, undefined, door));
            arriveAt(b, last, through || stopping(last));
        } else {
            const out = index === 0 && !from.door ? leave(current.out) : outOf(current.out);
            if (last && to.door === door) {
                push(true, ...out);
                walker.spot = {zone: b, door};
                return true;
            }
            push(true, ...out, ...enter(current.into, next, through, last, b, out.at(-1)));
            arriveAt(b, last, through || stopping(last));
        }
    }
    if (to.door && !sameSpot(walker.spot, to)) {
        const geometry = doorGeometry(model, to.door)!;
        prepare(to.door);
        push(true, ...(!from.door && sequence.length === 1 ? leave(geometry.approach) : outOf(geometry.approach)));
        walker.spot = to;
    }
    return true;
}
/** 路过一个区域时，进来的门路线上离出去的门路线不到这么远（画布单位，约 1.75 米）的点算作汇合处。 */
const JOIN_GAP = 14,
    JOIN_STEP = 4;
/** 进到要停下的区域后沿门路线走多远停下（画布单位，6 米）。 */
const STOP_INSIDE = 48;

/** 折线按虚实分段：可选的步骤画虚线，其余实线；不画的段（中心与站位之间、传送）断开。 */
function splitLines(walker: Walker): MapPath[] {
    const lines: MapPath[] = [];
    let open = false;
    for (let index = 1; index < walker.points.length; index++) {
        if (!walker.draw[index]) {
            open = false;
            continue;
        }
        const possible = walker.possible[index]!,
            current = lines.at(-1);
        if (open && current && current.possible === possible) current.points.push(walker.points[index]!);
        else lines.push({points: [walker.points[index - 1]!, walker.points[index]!], possible});
        open = true;
    }
    return lines.map(line => ({...line, points: tidy(line.points)})).filter(line => line.points.length > 1);
}

/** 没有理由地回到同一个点：两次经过之间既没拿起、用掉东西或开门，也没进过这一步之前没到过的区域。 */
function countRevisits(walker: Walker): number {
    const key = (point: Point) => Math.round(point.x) + ',' + Math.round(point.y);
    // 按「折回」计数：连续经过的重复点算同一次折回。
    const seen = new Map<string, number>();
    let count = 0,
        inside = false;
    walker.points.forEach((point, index) => {
        if (!walker.draw[index] && !(walker.draw[index + 1] ?? false)) return;
        const at = seen.get(key(point));
        const revisit = at !== undefined && index - at > 1 && !walker.marks.some(mark => mark > at && mark <= index);
        if (revisit && !inside) count++;
        inside = revisit;
        seen.set(key(point), index);
    });
    return count;
}

/** 折线整体向行进方向的右侧平移 distance（转角取斜接点，原路折返处补一个端点）。 */
function offsetLine(points: Point[], distance: number): Point[] {
    const normal = (a: Point, b: Point) => {
        const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        return {x: -(b.y - a.y) / length, y: (b.x - a.x) / length};
    };
    const result: Point[] = [];
    points.forEach((point, index) => {
        const before = index > 0 ? normal(points[index - 1]!, point) : null,
            after = index + 1 < points.length ? normal(point, points[index + 1]!) : null;
        if (!before || !after) {
            const n = (before ?? after)!;
            result.push({x: point.x + n.x * distance, y: point.y + n.y * distance});
            return;
        }
        const sum = {x: before.x + after.x, y: before.y + after.y},
            length = Math.hypot(sum.x, sum.y);
        if (length < 1e-3) {
            result.push(
                {x: point.x + before.x * distance, y: point.y + before.y * distance},
                {x: point.x + after.x * distance, y: point.y + after.y * distance}
            );
            return;
        }
        const miter = Math.min(3, 1 / Math.max(1e-3, (sum.x * before.x + sum.y * before.y) / length));
        result.push({x: point.x + (sum.x / length) * distance * miter, y: point.y + (sum.y / length) * distance * miter});
    });
    return result;
}
/** 同一段路这一步来回各走一次时（去拿东西再回来），两条线各靠行进方向右侧，虚线流动方向分得清；只走一次的线不偏移。 */
function separateLanes(lines: MapPath[]): MapPath[] {
    const key = (a: Point, b: Point) => `${a.x.toFixed(1)},${a.y.toFixed(1)}>${b.x.toFixed(1)},${b.y.toFixed(1)}`;
    const directed = new Set(lines.flatMap(line => line.points.slice(1).map((point, index) => key(line.points[index]!, point))));
    return lines.map(line =>
        line.points.slice(1).some((point, index) => directed.has(key(point, line.points[index]!))) ? {...line, points: offsetLine(line.points, 7)} : line
    );
}

/** 推演只考虑这些任务层的任务物品（任务电池）：没选的层的目标不做，它的任务电池也不拿。
 *  objectiveTypes：每层的原生任务类型（关卡摘要，例如 Reactor_Startup、GatherSmallItems）；tactics：攻略的守点、布雷与站位标注；
 *  logZones：日志资料里这一关有日志的区域。 */
export type JourneyOptions = {
    uplinks?: GuideUplinkChoices;
    interactions?: readonly {id: string; source: string; filter: string}[];
    conditions?: readonly {id: string; trigger: WaveTrigger; source: string; index: number; value: boolean}[];
    objectiveTypes?: Readonly<Record<string, string>>;
    terminalCommands?: readonly {zone: string; command: string; intent: string}[];
    tactics?: readonly {kind: string; at: string}[];
    logZones?: ReadonlySet<string>;
    /** 这一关的全部原生波次（警报门与事件波次），按原生身份。 */
    waves?: readonly WaveRule[];
    /** 这一关的原生停波事件。 */
    stops?: readonly StopRule[];
    /** 本路线逐区的打法；步骤的 clear / sneak 动作指到哪个区域，就按这里那个区域的打法在那一步交火。 */
    zones?: readonly ZoneTactic[];
    /** 可选支路单独推演时，回到主路线后还会停下的区域：留到最后一次停下才演的阶段不在支路里提前演。 */
    rejoin?: readonly string[];
};
/** 一个原生波次：id 是原生发生位置；door 是直接警报门；trigger 是它挂在哪个原生事件上（由投影的 effect 或原生字段名得出，unlocated 表示时机不能判定）；
 *  source 是事件归属（区域、终端或任务层）；command 是终端指令事件的指令；round 是反应堆第几轮（从 0 起）；
 *  enemies 是敌群（站内中文名，空表示未解析），spawn 是刷怪规则与它的参考区域。 */
export type WaveTrigger =
    | 'door-scan'
    | 'door-open'
    | 'door-approach'
    | 'door-scan-start'
    | 'door-scan-done'
    | 'elevator-land'
    | 'objective-activate'
    | 'objective-activation-scan'
    | 'objective-mid-scan'
    | 'objective-complete'
    | 'exit-scan'
    | 'reactor'
    | 'terminal-command'
    | 'terminal-sequence-start'
    | 'terminal-sequence-done'
    | 'terminal-sequence-fail'
    | 'hsu-activate'
    | 'unlocated';
export type WaveRule = {
    id: string;
    door: string | null;
    trigger: WaveTrigger;
    source: string;
    command: string | null;
    round: number | null;
    enemies: string[];
    spawn: {kind: string; referenceZone: string | null} | null;
    /** 不停刷（动画投影的 endless：没有总预算，扫描波次扫描完成也不停）：从出现起一路追着队伍，直到停波事件或撤离。 */
    endless: boolean;
};
/** 原生停波事件（StopEnemyWaves、StopAllWavesBeforeGotoWin）：id 是原生发生位置，trigger / source / command 与 WaveRule 同义。 */
export type StopRule = {id: string; trigger: WaveTrigger; source: string; command: string | null; round?: number | null};

/** 扫描段按原生块名归类成形状；认不出的按单圈。 */
function scanShape(kind: string): ScanShape {
    if (/Moving/i.test(kind)) return 'moving';
    if (/Sustained/i.test(kind)) return 'sustained';
    if (/Cluster/i.test(kind)) return 'cluster';
    if (/RequireAll/i.test(kind)) return 'team';
    if (/Small/i.test(kind)) return 'small';
    return 'big';
}
/** 每个动作展示多少秒：由它的主动画原语（guide-primitives）按统一的最短/最长时长算；supply 与 threat 不让队伍停下。 */
function actSeconds(act: Parameters<typeof primitiveSeconds>[0]): number {
    return primitiveSeconds(act);
}
/** 区域敌群里开局在睡的组（EnemyGroup 的 Hibernate 与 PureSneak）。 */
const SLEEPING_GROUPS = new Set(['Hibernate', 'PureSneak']);
/** 首领级（大怪）敌群：在睡的组里难度档（eEnemyRoleDifficulty）是 MiniBoss / MegaBoss 的——原生数据里就是坦克与各种母体；
 *  Boss / Biss / Buss 档是隐形怪、卡莎、噩梦怪这类成群的普通敌人，侦察组（Detect）的触手也不算。 */
const BOSS = /^(MiniBoss|MegaBoss)$/;
/** 示意的休眠敌人个数：按休眠组估算只数（取下限）开方，2–5 个；档位按低中高取 2、3、4。 */
function sleeperCount(groups: {amount: {kind: 'estimate'; min: number} | {kind: 'tier'; tier: 'low' | 'medium' | 'high'}}[]): number {
    const estimate = groups.reduce((sum, group) => sum + (group.amount.kind === 'estimate' ? group.amount.min : 0), 0);
    const tier = Math.max(0, ...groups.map(group => (group.amount.kind === 'tier' ? {low: 2, medium: 3, high: 4}[group.amount.tier] : 0)));
    return Math.max(2, Math.min(5, Math.max(tier, Math.round(Math.sqrt(estimate)))));
}
/** 折线上离点最近的一处：gap 是到它的距离，distance 是它沿线离起点多远（要 distance 时传 pathLengths(path)）。只有一个点时 gap 是到那个点的距离。 */
function nearestOnPath(point: Point, path: readonly Point[], lengths?: readonly number[]): {gap: number; distance: number} {
    if (path.length === 1) return {gap: Math.hypot(path[0]!.x - point.x, path[0]!.y - point.y), distance: 0};
    let gap = Infinity,
        distance = 0;
    for (let index = 0; index + 1 < path.length; index++) {
        const a = path[index]!,
            b = path[index + 1]!,
            dx = b.x - a.x,
            dy = b.y - a.y,
            span = dx * dx + dy * dy;
        const ratio = span ? Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / span)) : 0,
            here = Math.hypot(a.x + dx * ratio - point.x, a.y + dy * ratio - point.y);
        if (here < gap) {
            gap = here;
            distance = (lengths?.[index] ?? 0) + ratio * Math.sqrt(span);
        }
    }
    return {gap, distance};
}
const distanceToPath = (point: Point, path: Point[]) => nearestOnPath(point, path).gap;
/** 休眠敌人的示意位置：区域内容区的网格点里，依次取离队伍这一段路线、区域里的图标和已选的点都最远的一个。 */
const SLEEPER_GAP = 32;
function sleeperSpots(area: Bounds, path: Point[], marks: Point[], count: number): Point[] {
    const spots: Point[] = [];
    const grid: Point[] = [];
    for (const fx of [0.18, 0.32, 0.46, 0.6, 0.74, 0.84])
        for (const fy of [0.36, 0.5, 0.64, 0.78]) grid.push({x: area.x + area.width * fx, y: area.y + area.height * fy});
    while (spots.length < count) {
        let best: Point | null = null,
            score = -Infinity;
        for (const point of grid) {
            // 休眠敌人之间至少隔开一个敌人图标再多一点，不叠成一团。
            if (spots.some(spot => Math.hypot(spot.x - point.x, spot.y - point.y) < SLEEPER_GAP)) continue;
            const clear = Math.min(
                distanceToPath(point, path),
                ...marks.map(mark => Math.hypot(mark.x - point.x, mark.y - point.y) + 14),
                ...spots.map(spot => Math.hypot(spot.x - point.x, spot.y - point.y))
            );
            if (clear > score) {
                score = clear;
                best = point;
            }
        }
        // 区域太小、放不下离路线有一点距离的位置时少放几个，不压在队伍走的路上。
        if (!best || score < 22) break;
        spots.push(best);
    }
    return spots;
}

/** 按顺序推演全部步骤。纯函数：只取决于布局、配对、步骤与选项。世界状态逐步推进，跳到任何一步看到的都是从头推演到这一步的同一份状态：
 *  - 敌群按原生 EnemyGroup 逐组记：休眠 / 醒着 / 已杀（按敌种）。只有路线要求的击杀（动画投影的 clears）和攻略的清怪标注会杀敌；
 *    交火、警报、守点、停刷都不把整区记成清空，回访不复活已死的敌群，还活着的休眠敌群回访时照样潜行或画出来。
 *  - 波次按原生身份成为实例：扫描完成也不停的门警报跨步一直刷，直到这一步真的执行了关警报指令（在它配置的终端，或配置缺失时写明停波范围未核实）；
 *    原生事件波次（开门、靠近门、终端指令、落地、任务启动 / 完成、反应堆轮次）在它的事件发生时出现，缺总预算资料时写明是否持续未核实。
 *  - 物品按身份：手持大件一路挂在搬运者身上直到插进装置或在撤离点交出；口袋收集物只计数；每区按上限与图上件数取，全层不超过出生总数。
 *  - 门的前置真实阻断：钥匙卡、插够电池、执行过开门 / 解锁指令、用过隔离门控制器；只是走到终端区域不算解锁。
 *  钥匙卡各开各的门；门锁电池是通用的大件：走过放电池的区域就拿起（攻略给它分配了发电机，或手上的电池还不够这一层没供电的门锁发电机），
 *  一人一块分给手上东西最少的队员；走到发电机门前时把这队人身上的电池插进门旁的发电机（优先插分配给这扇门的那块），插够了门才开。
 *  任务电池（配送到任务发电机）在任务发电机还缺电池时拿起，走进有这台发电机的区域时插上。
 *  隔离钥匙在还有控制器没插钥匙时拿起（写明了控制器的那把只拿给它的控制器），走进控制器所在区域时插上。 */
export function simulateJourney(model: MapModel, pairs: ItemPair[], input: JourneyStep[], options: JourneyOptions = {}): GuideScene[] {
    const sceneSpace = journeySceneSpace(model, pairs);
    // 补给包来自攻略的结构化搬运声明，和布局物品一样先声明身份；不由动画反推物品。
    input.forEach((step, stepIndex) =>
        step.party?.forEach((group, groupIndex) =>
            group.carry?.from.forEach(zone => {
                const point = model.points.get(zone);
                if (!point) return;
                for (const kind of group.carry!.kinds)
                    sceneSpace.items.push({id: `supply/${stepIndex}/${groupIndex}/${zone}/${kind}`, zone, point, glyph: kind});
            })
        )
    );
    const {layout} = model,
        nativeEffects = indexNativeEffects(layout.effects ?? []);
    const firedWarps = new Set<string>(),
        conditions = new Map<number, boolean>();
    const writeConditions = (trigger: WaveTrigger, ...sources: string[]) => {
        for (const entry of options.conditions ?? []) if (entry.trigger === trigger && sources.includes(entry.source)) conditions.set(entry.index, entry.value);
    };
    const conditionAllows = (effect: LayoutEventEffect | undefined, conditional: boolean) =>
        effect?.condition ? conditions.get(effect.condition.index) === effect.condition.value : !conditional;
    const nativeWarps = layout.warps.map(warp => ({warp, effect: warpEffect(layout, warp), id: warpIdentity(warp)}));
    const scheduledWarps = new Map<string, {entry: (typeof nativeWarps)[number]; elapsed: number}>();
    const scheduledReturns = new Map<
        string,
        {warp: LayoutWarp; id: string; effect: LayoutEventEffect; origin: {zone: string; point: Point; arrival: 'flash-return'; gap: null}}
    >();
    const objectiveType = (target: string) => options.objectiveTypes?.[target.replace('objective/', '')] ?? null;
    const spots = new Map<number, Spot>(guidePlayers.map(player => [player, {zone: layout.start}]));
    const positions = new Map<number, Point>(guidePlayers.map(player => [player, spawnAnchor(model)]));
    const open = new Set<string>(),
        visited = new Set<string>([layout.start]),
        inserted = new Map<string, number>(),
        done = new Set<string>();
    // GatherTerminal 每个终端图标的提取次数；图标少于区域物件数时一个图标代表多台终端，每次提取只完成一台。
    const downloaded = new Map<string, number>();
    const uplinkConnected = new Set<number>(),
        uplinkSolved = new Map<number, number>();
    // 显式阶段按实际终端保存进度，拆成多步也不重播或重复完成同一台终端。
    const uplinkRuns = new Map<string, {item: number; round: number; done: number; complete: boolean; codeRound: number; confirmed: boolean}>();
    /** 执行过开门 / 解锁指令的门。 */
    const unlocked = new Set<string>();
    /** 机关入口已触发、但门的解锁要等原生延时（秒）的门：队伍到门前把剩下的延时等完才放行。 */
    const pendingDoors = new Map<string, number>();
    /** 入口触发时能演出后果的原生事件：零延时的立即生效；门的延时解锁 / 开门由 applyNativeResults 排定、到门前等完。其他延时事件没有全局时钟，不演。 */
    const settles = (effect: LayoutEventEffect) =>
        effect.delay === 0 || (effect.effect.kind === 'door' && typeof effect.delay === 'number' && effect.delay > 0);
    /** 已触发过靠近门事件（EventsOnApproachDoor）的门：原生只在第一次走到门前时触发。 */
    const approached = new Set<string>();
    /** 限时连接（TimedTerminalSequence）开始本轮的来源终端所在区域：确认也在这里输入。 */
    const sequenceSources = new Map<string, string>();
    /** 已随任务激活生效的原生门事件，同一件事不重复触发。 */
    const activatedDoors = new Set<string>();
    /** 拿起：哪一步、哪件东西、从哪组物品拿走几份（默认一份；whole：钥匙卡与隔离钥匙整件拿走，它的全部候选图标一起消失）。 */
    type Pickup = {step: number; id: string; items: readonly number[]; whole: boolean; bulkhead?: number; count?: number};
    const pickups: Pickup[] = [];
    type Held = {
        id: string;
        kind: CarryKind;
        color: string;
        pair?: ItemPair;
        carrier: number;
        layer?: string;
        objective?: string;
        target?: string;
        bulkhead?: {key: number; controller: number | null};
        origin?: Carry['origin'];
    };
    // 任务物品（没有目标种类的任务物品）：在它的候选区停下时找到。栏位按真实物品身份（Item.inventorySlot）：InPocket 是口袋小件，只计数；
    // InLevelCarry 是手持大件，一人一件搬到装置或撤离点。没有物品身份时按原生任务类型（GatherSmallItems 收口袋小件）。
    // 需要几件按任务需求（objectiveNeeds.requiredCount）封顶，达到需求就不再搜；没有需求数时按出生总数并写明件数未核实。
    const needOf = (item: number, target: string) =>
        (layout.objectiveNeeds ?? []).find(need => need.target === target && need.itemKeys.includes(layoutItemKey(layout.items[item]!)));
    const retrieve = layout.items.flatMap((item, itemIndex) => {
        if (item.kind !== 'objective-item' || item.objectiveKind) return [];
        const slot = item.item?.inventorySlot?.name,
            required = needOf(itemIndex, item.target)?.requiredCount ?? null;
        const pocket = slot ? slot === 'InPocket' : objectiveType(item.target) === 'GatherSmallItems';
        return [
            {
                item: itemIndex,
                target: item.target,
                zones: item.zones,
                count: pocket && required !== null ? Math.min(required, item.count) : item.count,
                max: plannedPerZone(item),
                pocket,
                required
            }
        ];
    });
    /** 任务的 HSU 配置（插入、激活后转换、撤离时交付、停刷）。 */
    const hsuOf = (target: string) => (layout.objectiveNeeds ?? []).find(need => need.target === target && need.hsu)?.hsu ?? null;
    /** 任务物品按区域与全层分别记已经拿走几件；口袋收集物的累计件数；插进装置的大件。 */
    const zoneItems = new Map<string, number>(),
        itemTotal = new Map<number, number>(),
        gathered = new Map<number, number>(),
        insertedItems = new Set<string>();
    /** 真的捡过补给的区域（只有预览的区域不算）；看到过首领警示的区域。 */
    const looted = new Set<string>(),
        warned = new Set<string>(),
        positioned = new Set<string>();
    // 在原地完成的任务目标：HSU、反应堆、终端（上行链路、特殊指令）。发电机由插电池完成，不在这里。
    const objectiveChips = model.chips.filter(
        chip =>
            chip.kind === 'objective-item' &&
            chip.itemIndex !== undefined &&
            chip.objectiveKind &&
            chip.objectiveKind !== 'generator' &&
            chip.objectiveKind !== 'generator-cluster'
    );
    const areaOf = (zone: string): Bounds => model.byAddress.get(zone)?.contentBounds ?? {x: 0, y: 0, width: 0, height: 0};
    const terminalPoint = (zone: string, address?: string) =>
        (address ? model.mechanisms.find(marker => marker.address === address) : undefined)?.point ??
        model.mechanisms.find(marker => marker.kind === 'terminal' && marker.zone === zone)?.point;
    const terminalAvailable = (zone: string) =>
        !!terminalPoint(zone) ||
        !!zoneData(zone)?.terminals ||
        objectiveChips.some(chip => chip.zone === zone && ['reactor', 'terminal', 'uplink'].includes(chip.objectiveKind ?? ''));
    // 任务目标的原生事件（布局 effects）：启动扫描、中途扫描、撤离扫描是否拉警报。
    const effectsOn = (on: string, source?: string) =>
        (layout.effects ?? []).filter(effect => effect.on === on && (source === undefined ? effect.source.startsWith('objective/') : effect.source === source));
    const scanOn = (on: string, source?: string) =>
        effectsOn(on, source)
            .map(effect => effect.effect)
            .find(effect => effect.kind === 'scan');
    /** 生存任务（Survival）随它所在的层开始计时，不需要队伍操作：层一开始（主要层在出发时，其他层在队伍第一次进入时），
     *  它激活与完成事件里的开门 / 解锁按原生时长排定，队伍到门前把延时等完才放行（见 gate）。 */
    const startedLayers = new Set<string>();
    /** 任务链里某个阶段是生存任务时，它的激活 / 完成事件开门按原生时长排定（链阶段号从 1 起，单阶段层就是 1）。 */
    const scheduleSurvival = (target: string, stage: number) => {
        const survival = layout.objectiveNeeds?.find(need => need.target === target && (need.stage ?? 1) === stage && need.type === 'Survival')?.survival;
        if (!survival) return;
        // 激活倒计时结束才执行激活事件；再撑满生存时长才执行完成事件。
        for (const [on, offset] of [
            ['objective-activate', survival.timeToActivate],
            ['objective-complete', survival.timeToActivate + survival.timeToSurvive]
        ] as const)
            for (const entry of effectsOn(on, target)) {
                if (
                    (entry.objectiveStage ?? 1) !== stage ||
                    entry.effect.kind !== 'door' ||
                    entry.effect.mode === 'lock' ||
                    !entry.target.zone ||
                    typeof entry.delay !== 'number'
                )
                    continue;
                const door = zoneData(entry.target.zone)?.door?.address,
                    delay = offset + entry.delay;
                if (door && delay > 0 && !unlocked.has(door) && !open.has(door)) pendingDoors.set(door, Math.min(delay, pendingDoors.get(door) ?? Infinity));
            }
    };
    const startLayer = (zone: string) => {
        const layer = zoneData(zone)?.layer;
        if (!layer || startedLayers.has(layer)) return;
        startedLayers.add(layer);
        scheduleSurvival('objective/' + layer, 1);
    };
    /** 任务目标还没演的阶段（按区域）：activation 启动扫描 → mid 中途扫描，按原生顺序在之后停在这个区域时演。 */
    type Stage = 'activation' | 'mid';
    /** complete：最后一个阶段扫完任务才完成（关闭反应堆的中途扫描在验证之后）。 */
    const stages = new Map<string, {target: string; point: Point; list: Stage[]; complete?: boolean}>();
    const tacticAt = (address: string, kinds: readonly string[]) =>
        (options.tactics ?? []).some(tactic => tactic.at === address && kinds.includes(tactic.kind));
    /** 攻略写明的防守工具挂到这个动作上（同一个动作只记一次）。 */
    const defenseOn = (act: {defense?: {kind: 'foam' | 'sentry'; at: Point}[]}, address: string, at: Point) => {
        for (const kind of ['foam', 'sentry'] as const)
            if (tacticAt(address, [kind]) && !act.defense?.some(entry => entry.kind === kind)) act.defense = [...(act.defense ?? []), {kind, at}];
    };
    /** 每一步只走到它最后要去的新地方（没到过的区域、门、终端）：末尾只是折回之前到过的区域、这一步在那里不输指令、不守点、没有这一步的任务目标时，
     *  这段回头路不在这一步走，由下一步从这里出发时走（最后一步照样一路走到撤离点）。可选步骤、反应堆验证与明确分头的步骤照攻略原样。 */
    const seen = new Set([layout.start]);
    const steps = input.map(step => {
        const zones = step.waypoints.map(point => zoneOfSpot(model, point.spot)),
            before = new Set(seen);
        for (const zone of zones) seen.add(zone);
        const whole = step.party?.length === 1 && step.party[0]!.players.length === guidePlayers.length && !step.party[0]!.carry;
        if (step.final || step.optional || step.verify || (step.party && !whole)) return step;
        const known = (at: number) => before.has(zones[at]!) || zones.slice(0, at).includes(zones[at]!);
        const back = (at: number) => {
            const point = step.waypoints[at]!,
                zone = zones[at]!;
            return (
                !point.spot.door &&
                !point.terminal &&
                known(at) &&
                !step.terminalZones.includes(zone) &&
                !tacticAt(zone, ['hold', 'position']) &&
                !objectiveChips.some(chip => chip.zone === zone && step.objectives.includes(layout.items[chip.itemIndex!]!.target))
            );
        };
        let end = step.waypoints.length;
        while (end > 1 && back(end - 1)) end--;
        const last = step.waypoints[end - 1]!;
        if (end === step.waypoints.length || (!last.spot.door && !last.terminal && known(end - 1))) return step;
        return {...step, waypoints: step.waypoints.slice(0, end), party: whole ? [{...step.party![0]!, to: zones[end - 1]!}] : step.party};
    });
    /** 每一步的终点区域：一个区域的任务目标在连续停在这个区域的最后一步完成（前一步只是走进来）；
     *  下一步走到门前算已经动身离开（去开下一扇门），不再算停在这个区域。 */
    const endZones = steps.map(step => {
        const last = step.waypoints.at(-1);
        return last && !last.spot.door ? zoneOfSpot(model, last.spot) : null;
    });
    const held = new Map<string, Held>(),
        picked = new Set<string>(),
        usedItems = new Set<string>();
    const settledItems = new Map<string, SettledItem>();
    // BringItemInElevator 只证明 HSU 随电梯生成在起点；仍由路线在首个未延期的起点步骤实际拿起。
    const pairOfDoor = new Map(pairs.filter(pair => pair.kind === 'keycard').map(pair => [pair.door, pair]));
    const pairOfController = new Map(pairs.filter(pair => pair.kind === 'bulkhead-key').map(pair => [pair.door, pair]));
    const zoneData = (address: string) => model.byAddress.get(address)?.zone;
    startLayer(layout.start);
    const chipsOf = (items: readonly number[]) =>
        model.chips.filter(chip => chip.itemIndex !== undefined && items.includes(chip.itemIndex)).map(chip => chip.address);
    // 每块门锁电池一个身份；攻略分配过的电池带着它的编号与配色。
    const cells = layout.items.flatMap((item, itemIndex) =>
        item.kind === 'power-cell' && item.target === 'power-cell-pool'
            ? Array.from({length: item.count}, (_, unit) => {
                  const assignment = model.cellAssignments.find(entry => entry.item === itemIndex && entry.unit === unit);
                  const pair = assignment ? pairs.find(entry => entry.kind === 'power-cell' && entry.number === assignment.number) : undefined;
                  return {id: `cell/${itemIndex}/${unit}`, item: itemIndex, zones: item.zones, pair};
              })
            : []
    );
    // 任务电池与任务发电机：同一个目标（objective/<层>）的电池插进同一目标的发电机（簇里每台一块）。
    const objectiveCells = layout.items.flatMap((item, itemIndex) =>
        item.kind === 'power-cell' && item.target !== 'power-cell-pool'
            ? Array.from({length: item.count}, (_, unit) => ({id: `cell/${itemIndex}/${unit}`, item: itemIndex, zones: item.zones, target: item.target}))
            : []
    );
    // 分发电池任务（PowerCellDistribution）只有一组发电机物品时，要插几块按原生需求数（PowerCellsToDistribute），不按物品组数。
    const generatorItems = layout.items.filter(
        item => item.kind === 'objective-item' && (item.objectiveKind === 'generator' || item.objectiveKind === 'generator-cluster')
    );
    const generators = layout.items.flatMap((item, itemIndex) => {
        if (item.kind !== 'objective-item' || (item.objectiveKind !== 'generator' && item.objectiveKind !== 'generator-cluster')) return [];
        const required =
            !item.generatorsPerCluster && generatorItems.filter(entry => entry.target === item.target).length === 1
                ? (layoutNeedOf(layout, item)?.requiredCount ?? 0)
                : 0;
        return [
            {
                item: itemIndex,
                target: item.target,
                zones: item.zones,
                slots: Math.max(item.count * (item.generatorsPerCluster ?? 1), required),
                cluster: !!item.generatorsPerCluster
            }
        ];
    });
    const filled = new Map<number, number>();
    // 一个区域里计几块（plannedPerZone）：电池分散在候选区里，不在第一个候选区一次拿完，也不按每区上限多算。
    const zoneTaken = new Map<string, number>();
    const roomIn = (item: number, zone: string) => (zoneTaken.get(item + '|' + zone) ?? 0) < plannedPerZone(layout.items[item]!);
    const takeIn = (item: number, zone: string) => zoneTaken.set(item + '|' + zone, (zoneTaken.get(item + '|' + zone) ?? 0) + 1);
    const objectiveNeed = (target: string) =>
        generators.filter(entry => entry.target === target).reduce((sum, entry) => sum + entry.slots - (filled.get(entry.item) ?? 0), 0) -
        [...held.values()].filter(entry => entry.kind === 'power-cell').length;
    const controllers = layout.bulkheads.controllers;
    const generatorGates = layout.zones.filter(zone => zone.door?.lock.kind === 'generator');
    const lockOf = (door: string) => zoneData(childOf(model, door) ?? '')?.door?.lock;
    /** 布局终端配置里开 / 解锁这扇门的终端（没有这份资料或没有配置时为空：开门条件核对不了）。 */
    const lockTerminals = (door: string) => (layout.terminals ?? []).filter(terminal => terminal.controls.some(control => control.target === door));
    const sourceZone = (source: string) =>
        source.startsWith('zone/')
            ? source
            : ((layout.terminals ?? []).find(terminal => terminal.address === source)?.zone ??
              (/^terminal\//.test(source) ? 'zone/' + source.split('/').slice(1, 4).join('/') + '/zone' : null));

    // 敌群：每个区域的每组原生敌群，按敌种记死活。首领级（在睡的 MiniBoss / MegaBoss：坦克、母体）只由路线写明的击杀处理，清怪不顺带。
    type Population = {
        id: string;
        zone: string;
        sleeping: boolean;
        boss: boolean;
        ids: number[];
        kinds: string[];
        dead: Set<string>;
        pending: Set<string>;
        amount: LayoutZone['enemies'][number]['amount'];
    };
    // 同一种大怪在别的组里可能挂着普通难度档（母体也有 Hard 档的组）：这一关里出现在首领档组里的敌种，在哪个休眠组里都算大怪。
    const bossIds = new Set(
        layout.zones.flatMap(zone =>
            zone.enemies.filter(group => SLEEPING_GROUPS.has(group.group) && BOSS.test(group.difficulty)).flatMap(group => group.enemyIds)
        )
    );
    const populations: Population[] = layout.zones.flatMap(zone =>
        zone.enemies.map((group, index) => ({
            id: `${zone.address}/population/${index}`,
            zone: zone.address,
            sleeping: SLEEPING_GROUPS.has(group.group),
            boss: SLEEPING_GROUPS.has(group.group) && (BOSS.test(group.difficulty) || group.enemyIds.some(id => bossIds.has(id))),
            ids: [...group.enemyIds],
            kinds: [...group.types],
            dead: new Set<string>(),
            pending: new Set<string>(),
            amount: group.amount
        }))
    );
    const alive = (population: Population) =>
        population.kinds.length ? population.kinds.filter(kind => !population.dead.has(kind)) : population.dead.has('*') ? [] : ['*'];
    const populationsIn = (zone: string) => populations.filter(population => population.zone === zone);
    /** 这个区域还活着的休眠敌群与它们的敌种（种类缺译名时只知道有，不写名字）。 */
    const sleepersIn = (zone: string) => populationsIn(zone).filter(population => population.sleeping && alive(population).length);
    const sleepingKinds = (zone: string) => [...new Set(sleepersIn(zone).flatMap(population => alive(population).filter(kind => kind !== '*')))];
    /** 打掉这个区域的这些敌种（kinds 为 null：清怪标注，打掉全部非首领敌群）；pending 时只记为条件击杀，是否发生未核实。返回实际处理到的敌种。 */
    const kill = (zone: string, kinds: readonly string[] | null, pending: boolean, spared: readonly number[] = []) => {
        const hit: string[] = [];
        for (const population of populationsIn(zone)) {
            if (kinds === null && (population.boss || (population.ids.length > 0 && population.ids.every(id => spared.includes(id))))) continue;
            for (const kind of alive(population)) {
                if (kinds !== null && !kinds.includes(kind)) continue;
                if (pending) population.pending.add(kind);
                else population.dead.add(kind);
                if (kind !== '*' && !hit.includes(kind)) hit.push(kind);
            }
        }
        return hit;
    };
    // 逐区打法：步骤的 clear / sneak 动作指到哪个区域，就按这个区域的打法在那一步交火（一个区域只交火一次）。
    const zonePlans = options.zones ?? [],
        plannedZones = new Set<string>();
    /** 这些原生敌种（persistentID）在这个区域的站内名字：只认敌种全在其中的敌群（只有一部分在其中的敌群分不出是哪几只）。 */
    const kindsOf = (zone: string, ids: readonly number[]) => [
        ...new Set(
            populationsIn(zone)
                .filter(population => population.ids.some(id => ids.includes(id)) && population.ids.every(id => ids.includes(id)))
                .flatMap(population => (population.kinds.length ? population.kinds : ['*']))
        )
    ];
    /** 路线上已经发生的动作（action|门或区域），供条件击杀核对；deferred 是条件还没发生的击杀。 */
    const happened = new Set<string>();
    const deferred: {zone: string; kill: ZoneKill; quiet: boolean}[] = [];
    /** 按击杀范围处理：整区（zone）把这些敌种记为已杀；沿途（path）只打挡路的几只，这一区的敌群照样活着；
     *  首房（first-room）的范围没有实机证据，记为条件击杀，不当作整区清空。返回要演的名字。 */
    const strike = (zone: string, list: readonly ZoneKill[]) => {
        const named: string[] = [],
            pending: string[] = [];
        for (const entry of list) {
            if (entry.scope === 'path') {
                for (const name of entry.names.length ? entry.names : kindsOf(zone, entry.ids).filter(kind => kind !== '*'))
                    if (!named.includes(name)) named.push(name);
                continue;
            }
            const found = kindsOf(zone, entry.ids);
            if (entry.scope === 'first-room') pending.push(...kill(zone, found, true));
            else named.push(...kill(zone, found, false));
        }
        return {named, pending};
    };

    // 波次：按触发方式分好。扫描完成也不停的门警报是跨步的实例。
    const waveRules = options.waves ?? [];
    const wavesOf = (trigger: WaveTrigger, source?: string) =>
        waveRules.filter(rule => rule.trigger === trigger && (source === undefined || rule.source === source));
    /** event：原生事件拉起的不停刷波次（不是门扫描警报）：关警报指令（DEACTIVATE_ALARMS 由门扫描的 TurnOffAlarmOnTerminal 挂上）停不了它，
     *  只有停波事件（StopEnemyWaves、StopAllWavesBeforeGotoWin、HSU 激活停刷）或撤离结束它。 */
    type Instance = {id: string; enemies: string[]; spawn: WaveRule['spawn']; stop: string | null; event: boolean};
    const active: Instance[] = [];
    const activeEnemies = () => [...new Set(active.flatMap(instance => instance.enemies))];
    /** 从 zone 往 target 去要过的那扇门（在 zone 这一侧的门标记）。 */
    const doorToward = (zone: string, target: string) => {
        const next = zoneWalk(model, zone, target)[1];
        if (!next) return undefined;
        const child = model.byAddress.get(next)?.zone,
            address = child?.parent === zone ? child.door?.address : model.byAddress.get(zone)?.zone.door?.address;
        return address ? model.doors.get(address)?.point : undefined;
    };
    /** 波次按原生刷怪规则从哪来：有参考区域（InSuppliedCourseNode…、ClosestToSuppliedNode…）时从通往那里的门进来。
     *  原生刷怪只在玩家已经走过、门已打开的区域里找位置，前方没开的门后面刷不出来，所以电梯方向、相对最近玩家、
     *  场景刷怪点和没有规则的波次，都从回当前维度入口的那扇门来；队伍就在目标区域时从区域另一头来。不编造出生坐标。 */
    const spawnsFor = (spawn: WaveRule['spawn'], zone: string, away: Point): Point[] | null => {
        let target = spawn?.referenceZone ?? null;
        // 具名出生点没有导入位置时不能借电梯方向代替；波次事实保留，位置继续待补采。
        if (spawn?.kind === 'OnSpawnPoints') return [];
        if (spawn?.kind === 'InRelationToClosestAlivePlayer') {
            // 只表示已经开通的来敌方向，不把相对玩家规则伪装成唯一的电梯出生点。
            const directions = [...model.doors.values()]
                .filter(door => open.has(door.address) && (door.zone === zone || door.parent === zone))
                .filter(door => {
                    const other = door.zone === zone ? door.parent : door.zone;
                    return !!other && visited.has(other) && zoneData(other)?.dimension === zoneData(zone)?.dimension;
                })
                .map(door => door.point);
            return directions.length ? directions : [farSide(areaOf(zone), away)];
        }
        if (!spawn || spawn.kind === 'FromElevatorDirection') {
            let entry = zoneData(zone);
            while (entry?.parent && zoneData(entry.parent)?.dimension === entry.dimension) entry = zoneData(entry.parent);
            target = entry?.address ?? layout.start;
        }
        if (!target || !model.byAddress.has(target)) return null;
        if (target === zone) return [farSide(areaOf(zone), away)];
        const path = zoneWalk(model, zone, target);
        if (
            path.slice(1).some((next, index) => {
                const from = path[index]!,
                    child = zoneData(next),
                    door = child?.parent === from ? child.door : zoneData(from)?.door;
                return !door || !open.has(door.address);
            })
        )
            return [];
        // 参考区与当前区不同：来敌保留参考区的方向，不把所有波次挤到当前房间的第一扇门。
        const point = doorToward(target, zone);
        return point ? [point] : null;
    };
    /** 一组波次（或波次实例）在这个区域的来怪方向：按各自的刷怪规则，没有规则的回当前维度入口。 */
    /** 没有规则或规则的参考区域画不出时：原生刷怪只在已走过的区域里找位置，从回当前维度入口的那扇门来；入口就是这里时从区域另一头来。 */
    const entrySpawns = (zone: string, away: Point) => spawnsFor(null, zone, away) ?? [farSide(areaOf(zone), away)];
    const spawnsOf = (list: readonly {spawn: WaveRule['spawn']}[], zone: string, away: Point) => {
        const ruled = list.map(entry => spawnsFor(entry.spawn, zone, away));
        const points = [...ruled.flatMap(points => points ?? []), ...(ruled.some(points => !points) ? entrySpawns(zone, away) : [])];
        return points.filter((point, index) => points.findIndex(other => other.x === point.x && other.y === point.y) === index);
    };
    const accessibleZones = (zone: string) =>
        layout.zones
            .filter(entry => entry.address === zone || (visited.has(entry.address) && (!entry.door || open.has(entry.door.address))))
            .map(entry => entry.address);
    /** 原生事件波次在这一动作出现：记下身份与敌群，从刷怪方向来。不停刷的波次（endless）从这里起成为跨步的实例，
     *  之后队伍走到哪、做什么都一直有敌人追来，直到停波事件或撤离。 */
    /** 同一事件里的停波（stops）：之前还在刷的全部停下；同一张事件表里排在某个波次之后的停波连这个波次一起停（它只在这一刻刷一波）。 */
    const fire = (act: RawAct, rules: readonly WaveRule[], zone: string, away: Point, stops: readonly StopRule[] = []) => {
        if (stops.length && active.length) {
            active.length = 0;
            calmed.add(act);
        }
        if (!rules.length) return;
        for (const rule of rules) {
            if (!act.waves.includes(rule.id)) act.waves.push(rule.id);
            for (const name of rule.enemies) if (!act.enemies.includes(name)) act.enemies.push(name);
            const at = slot(rule.id),
                stopped =
                    !!at &&
                    stops.some(stop => {
                        const other = slot(stop.id);
                        return other?.list === at.list && other.index > at.index;
                    });
            if (rule.endless && !stopped && !active.some(instance => instance.id === rule.id)) {
                active.push({id: rule.id, enemies: [...rule.enemies], spawn: rule.spawn, stop: null, event: true});
                act.unending = true;
                calmed.delete(act);
            }
        }
        act.spawns = [...act.spawns, ...spawnsOf(rules, zone, away)].filter(
            (point, index, points) => points.findIndex(other => other.x === point.x && other.y === point.y) === index
        );
    };
    /** 事件表里的位置：Block/id/…List[n]（波次另带 .EnemyWaveData）。 */
    const slot = (id: string) => {
        const match = /^(.*)\[(\d+)\](?:\.EnemyWaveData)?$/.exec(id);
        return match ? {list: match[1]!, index: Number(match[2])} : null;
    };
    const stopRules = options.stops ?? [];
    const stopsOf = (trigger: WaveTrigger, source: string) => stopRules.filter(rule => rule.trigger === trigger && rule.source === source);
    /** 停波事件停下了全部还在刷的波次、之后也没有新的不停刷波次的动作：警报在这里停（calm）。 */
    const calmed = new Set<RawAct>();
    /** 反应堆：每个任务层一共几轮（原生 ReactorWaves 的轮数），已经推进到第几轮，以及它的图标。 */
    let failedRequiredSequence = false;
    const reactors = new Map<string, {total: number; done: number; round: number; phase: 'start' | 'wave' | 'code' | 'verify'; chip: string; zone: string}>();
    /** 完成了的任务层：完成时的原生事件波次在完成那一刻出现，没有在原地完成的任务（收集）在撤离时出现。 */
    const completed = new Set<string>(),
        completionFired = new Set<string>(),
        winningScans = new Set<string>();
    /** 任务链当前阶段（1 起）；最后一个带物件的阶段决定整层何时算完成。 */
    const stageOf = new Map<string, number>();
    const lastStage = (target: string) => Math.max(1, ...layout.items.filter(item => item.target === target).map(item => item.stage ?? 1));
    const itemType = (item: LayoutItem) => (item.stage === undefined ? objectiveType(item.target) : (layoutNeedOf(layout, item)?.type ?? null));
    const pendingScans = new Map<string, LayoutEventEffect>();
    /** 清完怪后搜过、拾取过补给的区域（步骤下标|区域）。 */
    const clearLooted = new Set<string>();

    const motions = steps.map((step, stepIndex): GuideScene => {
        const terrain = model.plan?.terrain,
            bindings = terrain?.uplinkBindings;
        const binding =
            bindings && bindings.generationId === terrain.generationId && bindings.gameBuild === terrain.gameBuild && step.sequence
                ? resolveGuideUplinkPair(bindings, step.uplink, layout, 'objective/' + step.sequence.objective)
                : undefined;
        let uplinkGap: string | undefined;
        /** 这一步全队一起行动（没有分队或只有一队）：留给全队的原生扫描在这样的一步做。 */
        const teamTogether = !step.party || step.party.length === 1;
        const origins = guidePlayers.map(player => ({player, spot: {...spots.get(player)!}, point: {...positions.get(player)!}}));
        const before: JourneyState = {
            taken: {},
            bulkheadKeys: [],
            done: [...done],
            doors: {open: [...open], unlocked: [...unlocked]},
            populations: populations.map(population => ({
                id: population.id,
                zone: population.zone,
                state:
                    alive(population).length === 0
                        ? ('dead' as const)
                        : population.pending.size
                          ? ('unknown' as const)
                          : population.sleeping
                            ? ('sleeping' as const)
                            : ('awake' as const),
                alive: alive(population).filter(kind => kind !== '*'),
                dead: [...population.dead].filter(kind => kind !== '*')
            })),
            waves: active.map(instance => ({id: instance.id, enemies: [...instance.enemies], stop: instance.stop})),
            carried: [...held.values()].map(entry => ({id: entry.id, kind: entry.kind, carrier: entry.carrier})),
            gathered: Object.fromEntries(gathered),
            inserted: [...insertedItems],
            settledItems: [...settledItems.values()]
        };
        const carries = new Map<string, Carry>(),
            pulses: Pulse[] = [],
            doorChanges: DoorChange[] = [],
            blocked: Blocked[] = [],
            missing: Missing[] = [],
            zones = new Set<string>(),
            events = new Map<string, {pickup: boolean; use: boolean}>();
        const insertions: Insertion[] = [],
            unreached: NonNullable<GuideScene['unreached']> = [];
        const stepZones = new Set<string>(),
            previewed = new Set<string>();
        const record = (pair: ItemPair | undefined, kind: 'pickup' | 'use') => {
            if (!pair) return;
            const entry = events.get(pairId(pair)) ?? {pickup: false, use: false};
            entry[kind] = true;
            events.set(pairId(pair), entry);
        };
        for (const entry of held.values())
            carries.set(entry.id, {
                id: entry.id,
                pair: entry.pair ? pairId(entry.pair) : undefined,
                kind: entry.kind,
                color: entry.color,
                carrier: entry.carrier,
                start: null,
                end: null,
                to: null,
                hide: [],
                origin: entry.origin
            });
        const walkers: Walker[] = [];
        const distanceAt = (walker: Walker, index: number) => pathLengths(walker.points.slice(0, index + 1)).at(-1)!;
        const pulse = (address: string, walker: Walker, index: number, isDone: boolean, after: boolean) => {
            pulses.push({address, at: distanceAt(walker, index), done: isDone, player: walker.players[0]!, after});
            if (isDone) done.add(address);
        };
        const doorChange = (door: string, change: DoorChange['change'], walker: Walker, index: number, after: boolean, source: DoorChange['source']) => {
            doorChanges.push({door, change, at: distanceAt(walker, index), player: walker.players[0]!, after, source});
        };
        /** 动作属于哪一队：原生结果只拿到动作，门的变化要按这一队的折线算时刻。 */
        const actWalker = new Map<RawAct, Walker>();
        /** 这一队在折线第 index 点上做的事；同一点同一种事只记一次（几样东西一起搜、几种资源一起捡）。 */
        const actAt = (walker: Walker, index: number, kind: ActKind, zone: string, center: Point): RawAct => {
            const existing = walker.acts.find(act => act.index === index && act.kind === kind);
            if (existing) return existing;
            const act = blankAct(kind, index, zone, center, areaOf(zone));
            actWalker.set(act, walker);
            act.openZones = layout.zones
                .filter(entry => entry.address === zone || (visited.has(entry.address) && (!entry.door || open.has(entry.door.address))))
                .map(entry => entry.address);
            walker.acts.push(act);
            return act;
        };
        const teleport = (
            walker: Walker,
            warp: LayoutWarp,
            id: string,
            delay: number,
            arrival: {zone: string; point: Point; arrival: WarpMove['arrival']; gap: string | null},
            effect?: LayoutEventEffect
        ) => {
            const from = zoneOfSpot(model, walker.spot),
                index = walker.points.length - 1,
                point = walker.points[index]!;
            const act = blankAct('warp', index, from, point, areaOf(from));
            act.to = arrival.point;
            actWalker.set(act, walker);
            act.warp = {
                id,
                on: warp.on,
                delay,
                from,
                to: arrival.zone,
                dimension: zoneData(arrival.zone)!.dimension,
                arrival: arrival.arrival,
                gap: arrival.gap,
                source: effect?.source ?? warp.from ?? from,
                group: effect?.sequenceGroup ?? null
            };
            walker.acts.push(act);
            walker.points.push(arrival.point);
            walker.possible.push(step.optional);
            walker.draw.push(false);
            walker.jumps.push(index + 1);
            walker.spot = {zone: arrival.zone};
            walker.atAnchor = true;
            walker.since = index + 1;
            zones.add(arrival.zone);
            visited.add(arrival.zone);
            arrive(false)(arrival.zone, walker, index + 1);
        };
        const warpDoors = (warp: LayoutWarp, effect: LayoutEventEffect | undefined) =>
            (layout.effects ?? []).filter(
                entry =>
                    effect &&
                    entry.effect.kind === 'door' &&
                    entry.condition === null &&
                    entry.source === effect.source &&
                    entry.on === effect.on &&
                    entry.sequenceGroup === effect.sequenceGroup &&
                    warp.sources.some(
                        native =>
                            native.kind === 'datablock' &&
                            native.block === entry.operation.block &&
                            native.id === entry.operation.id &&
                            native.field.replace(/\[\d+\]$/, '') === entry.operation.field.replace(/\[\d+\]$/, '')
                    )
            );
        const runWarps = (walker: Walker, entries: typeof nativeWarps, repeat = false, elapsedStart = 0) => {
            let elapsed = elapsedStart;
            const appliedDoors = new Set<LayoutEventEffect>();
            for (const {warp, effect, id} of [...entries].sort((a, b) => a.warp.delay - b.warp.delay)) {
                if (!conditionAllows(effect, warp.conditional) || (!repeat && firedWarps.has(id))) continue;
                const arrival = warpArrival(model, warp);
                if (!arrival) continue;
                firedWarps.add(id);
                // 已触发的延时返程跨越独立守点步骤时保持排定状态；到声明的返程步骤才执行。
                const currentDimension = zoneData(zoneOfSpot(model, walker.spot))?.dimension;
                const next = steps[stepIndex + 1];
                if (
                    !repeat &&
                    elapsed > 0 &&
                    zoneData(arrival.zone)?.dimension !== currentDimension &&
                    next?.waypoints.length &&
                    next.waypoints.every(point => zoneData(zoneOfSpot(model, point.spot))?.dimension === currentDimension)
                ) {
                    scheduledWarps.set(id, {entry: {warp, effect, id}, elapsed});
                    continue;
                }
                const wait = (seconds: number) => {
                    if (seconds <= EPSILON) return;
                    const index = walker.points.length - 1,
                        zone = zoneOfSpot(model, walker.spot);
                    const act = blankAct('warp-wait', index, zone, walker.points[index]!, areaOf(zone));
                    actWalker.set(act, walker);
                    act.wait = seconds;
                    act.duration = waitSeconds(seconds);
                    walker.acts.push(act);
                };
                wait(Math.max(0, warp.delay - elapsed));
                const origin = {zone: zoneOfSpot(model, walker.spot), point: walker.points.at(-1)!, arrival: 'flash-return' as const, gap: null};
                teleport(walker, warp, id, warp.delay, arrival, effect);
                elapsed = warp.delay + 0.4;
                if (warp.kind === 'flash' && effect?.effect.kind === 'warp') {
                    if (next?.waypoints.length && next.waypoints.every(point => zoneOfSpot(model, point.spot) === arrival.zone)) {
                        scheduledReturns.set(id, {warp, id, effect, origin});
                        continue;
                    }
                    wait(Math.max(0, effect.effect.duration - 0.4));
                    teleport(walker, warp, id + '/return', effect.effect.duration, origin, effect);
                    elapsed += effect.effect.duration;
                }
                // 同一次传送触发列表里的原生门状态仍须生效；不把其他终端或另一次任务推进的效果混进来。
                const doors = warpDoors(warp, effect).filter(entry => !appliedDoors.has(entry));
                for (const entry of doors) {
                    if (entry.effect.kind !== 'door' || !entry.target.zone) continue;
                    const address = zoneData(entry.target.zone)?.door?.address;
                    if (!address) continue;
                    appliedDoors.add(entry);
                    if (entry.delay === null) {
                        unreached.push({target: address, reason: '原生门状态变化的时机未核实'});
                        continue;
                    }
                    wait(Math.max(0, entry.delay - elapsed));
                    elapsed = Math.max(elapsed, entry.delay);
                    if (entry.effect.mode === 'lock') unlocked.delete(address);
                    else unlocked.add(address);
                    if (entry.effect.mode === 'open') open.add(address);
                    doorChange(
                        address,
                        entry.effect.mode === 'lock' ? 'lock' : entry.effect.mode === 'open' ? 'open' : 'unlock',
                        walker,
                        walker.points.length - 1,
                        true,
                        'native'
                    );
                    pulse(address, walker, walker.points.length - 1, entry.effect.mode === 'open', true);
                }
            }
        };
        const pickupWarps = (walker: Walker, targets: Set<string>) => {
            for (const target of targets) {
                const total = retrieve.filter(entry => entry.target === target).reduce((sum, entry) => sum + (itemTotal.get(entry.item) ?? 0), 0);
                const need = layout.objectiveNeeds?.find(need => need.target === target)?.requiredCount;
                runWarps(
                    walker,
                    nativeWarps.filter(
                        ({effect}) =>
                            effect?.source === target &&
                            effect.activationOnSolve &&
                            ((effect.on === 'objective-activate' && (effect.sequenceGroup === null ? total > 0 : effect.sequenceGroup === total)) ||
                                (effect.on === 'objective-complete' && need !== null && need !== undefined && total >= need))
                    )
                );
            }
        };
        /** 在这个区域这一趟里已有的搜找或拾取：后来在同一区域找到的东西并进去，不再停第二次。
         *  这里只有资源预览时，要在这个区域找东西就改成分头搜找（资源一起看到）。 */
        const visitAct = (walker: Walker, zone: string, index: number) => {
            const existing = walker.acts.find(
                act => act.index >= walker.since && act.zone === zone && (act.kind === 'search' || act.kind === 'collect' || act.kind === 'supply')
            );
            if (existing?.kind === 'supply') existing.kind = 'search';
            return existing ?? actAt(walker, index, 'search', zone, walker.points[index]!);
        };
        /** 找到的东西在图上的标记（物品格、隔离门钥匙标记）：找到它的人最后走到那里。 */
        const markFound = (act: RawAct, zone: string, id: string, items: readonly number[], bulkhead?: number) => {
            const point =
                bulkhead !== undefined
                    ? model.bulkheadMarkers.find(marker => marker.kind === 'key' && marker.index === bulkhead && marker.zone === zone)?.point
                    : model.chips.find(chip => chip.zone === zone && chip.itemIndex !== undefined && items.includes(chip.itemIndex))?.point;
            if (point) act.foundAt[id] = point;
        };
        const use = (entry: Held, walker: Walker, index: number, to: Point | null, endState: CarryEnd = 'set-down') => {
            held.delete(entry.id);
            usedItems.add(entry.id);
            walker.marks.push(index);
            if (to && entry.kind !== 'keycard') settledItems.set(entry.id, {id: entry.id, kind: entry.kind, carrier: null, state: endState, at: to});
            // 东西在这一队的人身上时，在实际使用点交出；在别的队员身上时（分头行动）跟着他到这一步结束。
            const carry = carries.get(entry.id);
            if (carry && walker.players.includes(carry.carrier)) {
                carry.end = distanceAt(walker, index);
                carry.to = to;
                carry.endState = endState;
                carry.toZone = zoneOfSpot(model, walker.spot);
            }
        };
        const mineOf = (walker: Walker, filter: (entry: Held) => boolean) =>
            [...held.values()].filter(entry => filter(entry) && walker.players.includes(entry.carrier));
        /** 设备是实际路点：搬运者走到设备，再停步插入。四人站位的偏移也计入，让拿东西的人正好站在设备点。 */
        const insertDevice = (entry: Held, walker: Walker, zone: string, point: Point | undefined, receiver: string | undefined): number | null => {
            if (!point || !receiver || zoneOfSpot(model, walker.spot) !== zone) return null;
            // 同一区的门前仍在通道中：先沿已知门路回到区内，再走向设备。
            // 每步的到达处理也会尝试插电，不能把门前出发点直接连到区内设备。
            if (walker.spot.door) {
                const geometry = doorGeometry(model, walker.spot.door);
                if (!geometry) return null;
                for (const position of [...geometry.approach].reverse().slice(1)) {
                    walker.points.push(position);
                    walker.possible.push(walker.possible.at(-1)!);
                    walker.draw.push(true);
                }
                walker.spot = {zone};
            }
            const offset = slotOffset(entry.carrier);
            walker.points.push({x: point.x - offset.x, y: point.y - offset.y});
            walker.possible.push(walker.possible.at(-1)!);
            walker.draw.push(true);
            walker.atAnchor = false;
            const index = walker.points.length - 1;
            use(entry, walker, index, point, 'inserted');
            actAt(walker, index, 'insert', zone, point).inserted = entry.kind;
            carries.get(entry.id)!.receiver = receiver;
            return index;
        };
        /** 手上的大件（任务大件、电池、补给包）件数：钥匙卡与隔离钥匙不占手。 */
        const load = (player: number) =>
            [...held.values()].filter(entry => entry.carrier === player && entry.kind !== 'keycard' && entry.kind !== 'bulkhead-key').length;
        const lightestOf = (walker: Walker) => [...walker.players].sort((a, b) => load(a) - load(b) || a - b)[0]!;
        /** 这个区域之后的步骤里不会再停下：剩下的阶段都在这一次演完。 */
        const lastStop = (zone: string) => !endZones.slice(stepIndex + 1).includes(zone) && !options.rejoin?.includes(zone);
        /** 任务扫描：原生构型不在攻略投影里（只有是否拉警报），画一个普通扫描圈。 */
        const stageScan = (
            walker: Walker,
            index: number,
            zone: string,
            point: Point,
            effect: {alarm: boolean | null} | undefined,
            rules: readonly WaveRule[],
            filter?: string
        ) => {
            const act = filter ? blankAct('scan', index, zone, point, areaOf(zone)) : actAt(walker, index, 'scan', zone, point);
            if (filter) walker.acts.push(act);
            act.scan = {shapes: [], alarm: !!effect?.alarm, ...(filter ? {filter} : {})};
            const native = (layout.effects ?? []).find(entry => entry.effect === effect);
            if (native) act.operations = [...(act.operations ?? []), nativeEffectIdentity(native)];
            if (act.scan.alarm && !rules.length) act.spawns = entrySpawns(zone, point);
            fire(act, rules, zone, point);
            return act;
        };
        /** 按原生顺序演这个区域任务目标剩下的阶段：启动扫描在任务目标开始前，中途扫描在之后再停下来的那一步；之后不再停在这里时一次演完。 */
        const advance = (walker: Walker, index: number, zone: string) => {
            const entry = stages.get(zone);
            if (!entry) return;
            let last: RawAct | undefined;
            while (entry.list.length) {
                const stage = entry.list.shift()!;
                last = stageScan(
                    walker,
                    index,
                    zone,
                    entry.point,
                    scanOn(stage === 'activation' ? 'objective-activation-scan' : 'objective-mid-scan', entry.target),
                    wavesOf(stage === 'activation' ? 'objective-activation-scan' : 'objective-mid-scan', entry.target)
                );
            }
            stages.delete(zone);
            if (entry.complete && last) complete(last, entry.target, zone, entry.point);
        };
        /** 任务层完成：完成（转入撤离阶段）时的停波事件先停掉还在刷的波次（StopAllWavesBeforeGotoWin 在撤离波次之前），
         *  再出现完成时的原生事件波次；撤离波次不停刷时从这里起一路追着队伍回撤离点。 */
        const complete = (act: RawAct, target: string, zone: string, point: Point) => {
            // 任务链：后面还有带物件的阶段时，这次完成只结束当前阶段（它的完成事件），并激活下一阶段；整层任务到最后一个有物件的阶段完成才算完成。
            // 末尾没有物件的阶段（Empty、Survival）随前一阶段一起结束。
            const current = stageOf.get(target) ?? 1;
            if (current < lastStage(target)) {
                const key = target + '#' + current;
                if (completionFired.has(key)) return;
                completionFired.add(key);
                stageOf.set(target, current + 1);
                scheduleSurvival(target, current + 1);
                applyNativeResults(
                    act,
                    effectsOn('objective-complete', target).filter(entry => entry.objectiveStage === current),
                    zone,
                    point
                );
                applyNativeResults(
                    act,
                    effectsOn('objective-activate', target).filter(entry => entry.objectiveStage === current + 1),
                    zone,
                    point
                );
                return;
            }
            completed.add(target);
            if (completionFired.has(target)) return;
            completionFired.add(target);
            for (const need of layout.objectiveNeeds ?? [])
                if (need.target === target && (need.stage ?? 1) > current) scheduleSurvival(target, need.stage ?? 1);
            fire(act, wavesOf('objective-complete', target), zone, point, stopsOf('objective-complete', target));
            applyNativeResults(
                act,
                effectsOn('objective-complete', target).filter(entry => (entry.objectiveStage ?? current) >= current),
                zone,
                point
            );
        };
        /** 已触发入口的确定结果；没有满足条件的证据时不猜条件事件已经发生。 */
        const applyNativeResults = (act: RawAct, effects: readonly LayoutEventEffect[], zone: string, point: Point, scans = new Set<string>()) => {
            for (const entry of effects) {
                if (entry.condition !== null && conditions.get(entry.condition.index) !== entry.condition.value) continue;
                const identity = nativeEffectIdentity(entry);
                act.operations ??= [];
                if (!act.operations.includes(identity)) act.operations.push(identity);
                const effect = entry.effect;
                if (effect.kind === 'wave') {
                    fire(
                        act,
                        waveRules.filter(rule => rule.id === identity || rule.id.startsWith(identity + '.')),
                        zone,
                        point
                    );
                } else if (effect.kind === 'fog' || effect.kind === 'lights') {
                    if (!act.world?.includes(effect.kind)) act.world = [...(act.world ?? []), effect.kind];
                } else if (effect.kind === 'stop-waves') {
                    active.length = 0;
                    calmed.add(act);
                } else if (effect.kind === 'door' && entry.target.zone) {
                    const door = zoneData(entry.target.zone)?.door?.address;
                    if (!door) continue;
                    // 原生延时解锁 / 开门：现在只是排定，队伍到门前把延时等完才放行（见 gate）；上锁仍立即生效。
                    if (effect.mode !== 'lock' && typeof entry.delay === 'number' && entry.delay > 0) {
                        if (!unlocked.has(door) && !open.has(door)) pendingDoors.set(door, Math.min(entry.delay, pendingDoors.get(door) ?? Infinity));
                        continue;
                    }
                    const owner = actWalker.get(act) ?? walkers.find(walker => walker.acts.includes(act));
                    if (owner) doorChange(door, effect.mode === 'lock' ? 'lock' : effect.mode === 'open' ? 'open' : 'unlock', owner, act.index, true, 'native');
                    else unreached.push({target: door, reason: '原生门状态变化的时机未核实'});
                    if (effect.mode === 'lock') {
                        unlocked.delete(door);
                        open.delete(door);
                    } else {
                        unlocked.add(door);
                        if (effect.mode === 'open' && !open.has(door)) {
                            open.add(door);
                            done.add(door);
                            applyNativeResults(
                                act,
                                (layout.effects ?? []).filter(event => event.source === door && event.on === 'door-open' && settles(event)),
                                zone,
                                point,
                                scans
                            );
                        }
                    }
                } else if (effect.kind === 'objective' && effect.mode === 'win' && entry.on === 'world-scan-done') winningScans.add(entry.source);
                else if (effect.kind === 'objective' && effect.mode === 'complete' && effect.target) complete(act, effect.target, zone, point);
                else if (effect.kind === 'scan' && entry.on === 'terminal-command' && !entry.target.objectFilter) {
                    // 终端指令事件带的扫描（CommandEvents[].ChainPuzzle）：在输入指令的终端旁拉起，全队在这里做完。
                    const scanIdentity = nativeEffectIdentity(entry);
                    if (scans.has(scanIdentity)) continue;
                    scans.add(scanIdentity);
                    const actor = walkers.find(walker => walker.acts.includes(act));
                    if (!actor) continue;
                    stageScan(
                        actor,
                        act.index,
                        zone,
                        point,
                        effect,
                        waveRules.filter(rule => rule.id === scanIdentity)
                    );
                } else if (effect.kind === 'scan' && entry.target.objectFilter) {
                    const native = (layout.effects ?? []).find(
                        candidate =>
                            candidate.on === 'world-scan-start' &&
                            candidate.effect.kind === 'scan' &&
                            candidate.target.objectFilter === entry.target.objectFilter
                    );
                    const origin = native?.operation;
                    if (!native || native.effect.kind !== 'scan' || !origin) continue;
                    const prefix = origin.field.replace(/\.ChainedPuzzle$/, '');
                    const scanIdentity = nativeEffectIdentity(native);
                    // 扫描留到之后真去做的那一步：不在扫描所在区域、后面的步骤声明了这条原生操作，或这一步全队分头行动（全队扫描要等重新集合）。
                    if (
                        zone !== native.source ||
                        (!step.sequence?.operations?.includes(scanIdentity) &&
                            (steps.slice(stepIndex + 1).some(step => step.sequence?.operations?.includes(scanIdentity)) || !teamTogether))
                    ) {
                        pendingScans.set(scanIdentity, entry);
                        continue;
                    }
                    if (scans.has(scanIdentity)) continue;
                    scans.add(scanIdentity);
                    const actor = walkers.find(walker => walker.acts.includes(act));
                    if (!actor) continue;
                    const scanAct = stageScan(
                        actor,
                        act.index,
                        zone,
                        point,
                        native.effect,
                        waveRules.filter(rule => rule.id === scanIdentity),
                        entry.target.objectFilter
                    );
                    const follow = (layout.effects ?? []).filter(
                        candidate =>
                            candidate.on === 'world-scan-done' &&
                            candidate.operation.block === origin.block &&
                            candidate.operation.id === origin.id &&
                            candidate.operation.field.startsWith(prefix + '.EventsOnScanDone[')
                    );
                    // 扫描完成事件按原生顺序执行：设置世界条件的事件先于依赖该条件的门事件生效，两组扫描互为条件时后完成的那组开门。
                    const group = `${origin.block}/${origin.id}/${prefix}.EventsOnScanDone[`,
                        // An identity that does not end in an event number runs after the numbered ones.
                        order = (id: string) => Number(/\[(\d+)\]$/.exec(id)?.[1] ?? Number.MAX_SAFE_INTEGER);
                    const sequence = [
                        ...(options.conditions ?? [])
                            .filter(entry => entry.id.startsWith(group))
                            .map(entry => ({at: order(entry.id), entry, effect: undefined})),
                        ...follow.map(effect => ({at: order(nativeEffectIdentity(effect)), entry: undefined, effect}))
                    ].sort((a, b) => a.at - b.at);
                    for (const item of sequence) {
                        if (item.entry) conditions.set(item.entry.index, item.entry.value);
                        else applyNativeResults(scanAct, [item.effect!], zone, point, scans);
                    }
                }
            }
        };
        /** 动作只能推进声明的原生轮次和阶段；提交本轮代码不会启动下一轮。 */
        const reactorPhase = (walker: Walker, index: number, target: string, input: {round: number; phase: 'start' | 'wave' | 'code' | 'verify' | 'retry'}) => {
            const native = layout.objectiveRounds?.find(entry => entry.target === target),
                round = native?.rounds[input.round - 1];
            const chip = objectiveChips.find(chip => layout.items[chip.itemIndex!]!.target === target && chip.objectiveKind === 'reactor');
            if (
                !['start', 'wave', 'code', 'verify', 'retry'].includes(input.phase) ||
                !round ||
                !chip ||
                !native?.type.startsWith('Reactor') ||
                completed.has(target)
            )
                return false;
            let run = reactors.get(target);
            if (!run) {
                if (input.phase !== 'start' || input.round !== 1) return false;
                run = {total: native.rounds.length, done: 0, round: 0, phase: 'verify', chip: chip.address, zone: chip.zone};
            }
            if (
                input.phase === 'start'
                    ? input.round !== run.done + 1 || run.round !== run.done
                    : input.round !== run.round ||
                      input.round <= run.done ||
                      (input.phase === 'wave' && run.phase !== 'start') ||
                      (input.phase === 'code' && run.phase !== 'wave' && !(round.wave === null && run.phase === 'start')) ||
                      (input.phase === 'verify' && run.phase !== 'code') ||
                      (input.phase === 'retry' && !['wave', 'code'].includes(run.phase))
            )
                return false;
            const zone = zoneOfSpot(model, walker.spot),
                expected = input.phase === 'code' ? (round.codeZone ?? run.zone) : run.zone;
            if (zone !== expected) return false;
            reactors.set(target, run);
            run.round = input.round;
            run.phase = input.phase === 'retry' ? 'wave' : input.phase;
            const at = input.phase === 'code' || input.phase === 'verify' ? (terminalPoint(zone) ?? walker.points[index]!) : chip.point;
            const act = blankAct(input.phase === 'wave' ? 'hold' : input.phase === 'start' ? 'objective' : 'terminal', index, zone, at, areaOf(zone));
            if (input.phase === 'start' && input.round === 1 && scanOn('objective-activation-scan', target))
                stageScan(walker, index, zone, chip.point, scanOn('objective-activation-scan', target), wavesOf('objective-activation-scan', target));
            walker.acts.push(act);
            walker.marks.push(index);
            act.objective = native!.type;
            act.commands = input.phase !== 'wave';
            act.verify = input.phase === 'verify';
            act.terminal = terminalPoint(zone) ?? null;
            act.round = {from: input.round, to: input.round, total: run.total};
            act.nativeRound = {
                source: target,
                ...input,
                seconds:
                    input.phase === 'wave' ? round.wave : input.phase === 'start' ? round.warmup : input.phase === 'retry' ? round.retryVerify : round.verify
            };
            const command = step.commandList.find(command =>
                input.phase === 'verify'
                    ? command.verb === 'REACTOR_VERIFY'
                    : input.phase === 'start'
                      ? /^REACTOR_(STARTUP|SHUTDOWN)$/.test(command.verb)
                      : false
            );
            if (command) {
                act.command = command.text;
                act.commandResults = [{text: command.text, outcome: 'accepted'}];
            }
            act.openZones = layout.zones
                .filter(entry => entry.address === zone || (visited.has(entry.address) && (!entry.door || open.has(entry.door.address))))
                .map(entry => entry.address);
            if (input.phase === 'start' && input.round === 1)
                applyNativeResults(
                    act,
                    effectsOn('objective-activate', target).filter(entry => entry.sequenceGroup === null || entry.sequenceGroup === 1),
                    zone,
                    at
                );
            const phase = input.phase === 'start' ? 'OnStart' : input.phase === 'wave' ? 'OnMid' : input.phase === 'verify' ? 'OnEnd' : null;
            if (phase)
                applyNativeResults(
                    act,
                    effectsOn('reactor-wave', target).filter(entry => entry.step === input.round && entry.phase === phase),
                    zone,
                    at
                );
            if (input.phase === 'verify') {
                verified = true;
                run.done = input.round;
                if (run.done === run.total) {
                    reactors.delete(target);
                    pulse(run.chip, walker, index, true, true);
                    // 关闭反应堆：验证之后原生还有中途扫描，扫完才完成；之后还要停在这里时到那一步再扫。
                    const mid = scanOn('objective-mid-scan', target);
                    if (mid) {
                        stages.set(zone, {target, point: chip.point, list: ['mid'], complete: true});
                        if (lastStop(zone)) advance(walker, index, zone);
                    } else complete(act, target, zone, at);
                }
            }
            return true;
        };
        /** 上行声明的阶段只作用于本步访问的终端；一次提交只完成本轮。 */
        const uplinkPhase = (walker: Walker, index: number, target: string, input: {round: number; phase: 'start' | 'wave' | 'code' | 'verify' | 'retry'}) => {
            const native = layout.objectiveRounds?.find(entry => entry.target === target),
                round = native?.rounds[input.round - 1];
            const corrupted = native?.type === 'CorruptedTerminalUplink',
                pair = corrupted && binding?.target === target ? binding : undefined;
            const zone = zoneOfSpot(model, walker.spot),
                endpoint = pair ? (input.phase === 'code' ? pair.receiver : pair.sender) : undefined;
            const candidates = objectiveChips
                .filter(chip => (!!pair || chip.zone === zone) && chip.objectiveKind === 'terminal' && layout.items[chip.itemIndex!]!.target === target)
                .filter((chip, index, list) => !pair || list.findIndex(entry => entry.itemIndex === chip.itemIndex) === index);
            if (!round || !candidates.length || completed.has(target) || step.deferObjectives?.includes(target.replace('objective/', ''))) return false;
            if (corrupted && !pair && (input.phase === 'code' || input.phase === 'verify')) {
                uplinkGap = '缺少当前生成的上行实例选择或原生实例配对';
                return false;
            }
            if (endpoint && zone !== endpoint.zone) return false;
            const terminals = [...new Set(step.waypoints.flatMap(point => (point.terminal && sourceZone(point.terminal) === zone ? [point.terminal] : [])))];
            // 同区多台设备必须由路点或本代原生绑定明确接收者；不按名称、位置或枚举顺序配对。
            if (!pair && (terminals.length > 1 || (terminals.length === 1 && walker.terminal !== terminals[0]))) return false;
            const single = candidates.length === 1 && layout.items[candidates[0]!.itemIndex!]!.count === 1;
            const receiver = pair ? JSON.stringify([step.uplink!.generationId, pair.source]) : single ? candidates[0]!.address : (terminals[0] ?? null);
            if (!receiver) return false;
            const key = target + '#' + receiver;
            let run = uplinkRuns.get(key);
            // 同区多组投放按容量记账，但操作始终绑定明确终端，不把首个物品组当作每台接收者。
            const chip = run
                ? candidates.find(chip => chip.itemIndex === run!.item)
                : candidates.find(chip => {
                      const active = [...uplinkRuns.values()].filter(run => run.item === chip.itemIndex && !run.complete).length;
                      return (uplinkSolved.get(chip.itemIndex!) ?? 0) + active < layout.items[chip.itemIndex!]!.count;
                  });
            if (!chip) return false;
            const itemIndex = chip.itemIndex!,
                item = layout.items[itemIndex]!;
            if (!run) {
                if (input.phase !== 'start' || input.round !== 1 || completed.has(target)) return false;
                run = {item: itemIndex, round: 0, done: 0, complete: false, codeRound: 0, confirmed: false};
            }
            if (
                run.complete ||
                (input.phase === 'start' && (input.round !== run.done + 1 || run.round > run.done)) ||
                (input.phase !== 'start' && input.round !== run.round) ||
                input.round <= run.done
            )
                return false;
            if (pair && input.phase === 'verify' && run.codeRound !== input.round) {
                uplinkGap = '本轮尚未在原生接收终端读取代码，不能提交或计入完成';
                return false;
            }
            const point = endpoint
                ? model.points.get(guideUplinkPointId(step.uplink!.generationId, endpoint.nativePath))
                : terminals[0]
                  ? (terminalPoint(zone, terminals[0]) ?? chip.point)
                  : chip.point;
            if (!point) {
                uplinkGap = '配对终端没有本代可绘制位置，不能改用区域中心';
                return false;
            }
            const receiverCommands: StepCommand[] = [];
            const verb = input.phase === 'start' && input.round === 1 ? 'UPLINK_CONNECT' : input.phase === 'verify' ? 'UPLINK_VERIFY' : null;
            // 作者明确指定的区域/终端仍是约束；本代选择不能把错误端上的命令搬到另一端。
            // 静态 terminal 地址没有到 nativePath 的证据桥时保持未满足，不能凭同区/同名补身份。
            if (pair && endpoint) {
                const verbs = input.phase === 'code' ? ['UPLINK_CONFIRM', 'LOGS', 'READ'] : verb ? [verb] : [];
                const invalid = step.commandList.find(
                    command =>
                        verbs.includes(command.verb) &&
                        (command.problem ||
                            (command.zones.length && !command.zones.includes(endpoint.zone)) ||
                            (command.terminals?.length && !command.terminals.includes(guideUplinkPointId(step.uplink!.generationId, endpoint.nativePath))))
                );
                if (invalid) {
                    uplinkGap = invalid.verb + ' 的显式命令位置未绑定本代' + (input.phase === 'code' ? '接收端' : '连接端') + '，不能改写命令归属';
                    return false;
                }
                const required = input.phase === 'code' ? [...(run.confirmed ? [] : ['UPLINK_CONFIRM']), 'LOGS', 'READ'] : verb ? [verb] : [];
                const absent = required.find(verb => !guideUplinkCommandRegistered(endpoint, verb));
                if (absent) {
                    uplinkGap = '本代' + (input.phase === 'code' ? '接收端' : '连接端') + '缺少 ' + absent + ' 的原生角色与命令注册，阶段待核实';
                    return false;
                }
            }
            let log: NonNullable<Act['uplink']>['log'];
            if (pair && input.phase === 'code') {
                const reads = step.commandList.filter(command => command.verb === 'READ');
                if (reads.length > 1) {
                    uplinkGap = '本轮接收端有多个 READ 输入，需明确要读的上行日志';
                    return false;
                }
                const read = reads[0]?.text ?? 'READ <uplink-code-log-file>',
                    file = read.slice(4).trim();
                if (file !== '<uplink-code-log-file>') {
                    uplinkGap = pair.receiver.logs?.some(entry => entry.name === file)
                        ? '接收端存在该日志，但落地快照没有日志与本轮上行码的对应证据'
                        : 'READ 文件没有绑定本代接收端的本轮上行日志';
                    return false;
                }
                const make = (verb: string, text: string): StepCommand =>
                    step.commandList.find(command => command.verb === verb && !command.problem) ?? {
                        verb,
                        text,
                        intent: verb === 'UPLINK_CONFIRM' ? 'operate' : 'query',
                        zones: [pair.receiver.zone],
                        doors: [],
                        basis: 'layout'
                    };
                if (!run.confirmed) receiverCommands.push(make('UPLINK_CONFIRM', 'UPLINK_CONFIRM'));
                receiverCommands.push(make('LOGS', 'LOGS'), make('READ', read));
                log = {file, selection: 'runtime'};
            }
            uplinkRuns.set(key, run);
            const act = blankAct(input.phase === 'wave' ? 'hold' : input.phase === 'start' ? 'objective' : 'terminal', index, zone, point, areaOf(zone));
            if (input.phase === 'start') {
                run.round = input.round;
                if (input.round === 1) {
                    const scan = scanOn('objective-activation-scan', target);
                    if (scan) stageScan(walker, index, zone, point, scan, wavesOf('objective-activation-scan', target));
                }
            }
            walker.acts.push(act);
            walker.marks.push(index);
            act.objective = native!.type;
            act.commands = input.phase !== 'wave';
            act.verify = input.phase === 'verify';
            act.terminal = point;
            act.round = {from: input.round, to: input.round, total: native!.rounds.length};
            act.nativeRound = {
                source: target,
                ...input,
                seconds:
                    input.phase === 'wave'
                        ? round.wave
                        : input.phase === 'start'
                          ? round.warmup
                          : input.phase === 'retry'
                            ? round.retryVerify
                            : input.phase === 'code'
                              ? (round.confirmation ?? null)
                              : round.verify
            };
            act.openZones = layout.zones
                .filter(entry => entry.address === zone || (visited.has(entry.address) && (!entry.door || open.has(entry.door.address))))
                .map(entry => entry.address);
            if (pair && endpoint) {
                act.uplink = {
                    generationId: step.uplink!.generationId,
                    source: pair.source,
                    receiver: pair.receiver.nativePath,
                    terminal: endpoint.nativePath,
                    role: input.phase === 'code' ? 'receiver' : 'sender',
                    ...(log ? {log} : {})
                };
                if (input.phase === 'code') {
                    act.command = receiverCommands.at(-1)!.text;
                    act.commandResults = receiverCommands.map(command => ({
                        text: command.text,
                        outcome: command.intent === 'query' ? ('returned' as const) : ('accepted' as const)
                    }));
                    for (const command of receiverCommands) executed.add(command);
                    run.confirmed = true;
                    run.codeRound = input.round;
                } else if (input.phase === 'retry') run.codeRound = 0;
            }
            // 这些结果是由显式动作驱动的攻略演示，不是落地快照声称命令已经在游戏中执行。
            const command =
                verb && step.commandList.find(command => command.verb === verb && !command.problem && (!command.zones.length || command.zones.includes(zone)));
            if (command) {
                act.command = command.text;
                act.commandResults = [{text: command.text, outcome: 'accepted'}];
                executed.add(command);
            }
            if (input.phase === 'start' && input.round === 1) {
                // WavesOnActivate 的调用方是 StartTerminalUplinkSequence；EventsOnActivate 另按 OnActivateOnSolveItem 归属。
                applyNativeResults(
                    act,
                    effectsOn('objective-activate', target).filter(
                        entry =>
                            entry.operation.field.startsWith('WavesOnActivate[') ||
                            (!entry.activationOnSolve && (entry.sequenceGroup === null || entry.sequenceGroup === 1))
                    ),
                    zone,
                    point
                );
            }
            if (input.phase === 'verify') {
                run.done = input.round;
                if (run.done === native!.rounds.length) {
                    run.complete = true;
                    uplinkSolved.set(itemIndex, (uplinkSolved.get(itemIndex) ?? 0) + 1);
                    const count = [...uplinkSolved].reduce((sum, [index, amount]) => sum + (layout.items[index]?.target === target ? amount : 0), 0);
                    applyNativeResults(
                        act,
                        effectsOn('objective-activate', target).filter(
                            entry =>
                                entry.activationOnSolve &&
                                !entry.operation.field.startsWith('WavesOnActivate[') &&
                                (entry.sequenceGroup === null || entry.sequenceGroup === count)
                        ),
                        zone,
                        point
                    );
                    if (pair) pulse(guideUplinkPointId(step.uplink!.generationId, pair.sender.nativePath), walker, index, true, true);
                    else if ((uplinkSolved.get(itemIndex) ?? 0) >= item.count) pulse(chip.address, walker, index, true, true);
                    const required = layout.objectiveNeeds?.find(need => need.target === target)?.requiredCount;
                    if (required !== null && required !== undefined && count >= required) complete(act, target, zone, point);
                }
            }
            return true;
        };
        let sequenceCursor = 0;
        const phaseAt = (walker: Walker, index: number, zone: string) => {
            const sequence = step.sequence,
                actions = sequence?.actions;
            for (const identity of sequence?.operations ?? []) {
                const entry = pendingScans.get(identity),
                    native = nativeEffects.get(identity);
                if (entry && native?.source === zone) {
                    pendingScans.delete(identity);
                    const act = actAt(walker, index, 'arrive', zone, walker.points[index]!);
                    act.destination = zone;
                    applyNativeResults(act, [entry], zone, walker.points[index]!);
                } else if (
                    native?.on === 'world-scan-start' &&
                    native.source === zone &&
                    native.effect.kind === 'scan' &&
                    !done.has(identity) &&
                    !(
                        native.target.objectFilter &&
                        (layout.effects ?? []).some(
                            effect =>
                                effect.on !== 'world-scan-start' && effect.effect.kind === 'scan' && effect.target.objectFilter === native.target.objectFilter
                        )
                    )
                ) {
                    done.add(identity);
                    const scan = stageScan(walker, index, zone, walker.points[index]!, native.effect, [], native.target.objectFilter ?? undefined);
                    scan.operations = [...(scan.operations ?? []), identity];
                    const source = native.operation;
                    applyNativeResults(
                        scan,
                        (layout.effects ?? []).filter(
                            effect =>
                                effect.on === 'world-scan-done' &&
                                effect.source === zone &&
                                effect.operation.block === source.block &&
                                effect.operation.id === source.id &&
                                effect.operation.field.startsWith(source.field.replace(/\.ChainedPuzzle$/, '') + '.EventsOnScanDone[')
                        ),
                        zone,
                        scan.center
                    );
                }
            }
            if (!sequence || !actions || (step.sequenceZone !== undefined && step.sequenceZone !== zone)) return;
            const target = 'objective/' + sequence.objective;
            while (sequenceCursor < actions.length) {
                const input = actions[sequenceCursor]!,
                    native = layout.objectiveRounds?.find(entry => entry.target === target),
                    round = native?.rounds[input.round - 1];
                if (native && ['TerminalUplink', 'CorruptedTerminalUplink'].includes(native.type)) {
                    if (!uplinkPhase(walker, index, target, input)) break;
                    sequenceCursor++;
                    continue;
                }
                const chip = objectiveChips.find(chip => layout.items[chip.itemIndex!]!.target === target && chip.objectiveKind === 'reactor');
                if (!round || !chip) break;
                const expected = input.phase === 'code' ? (round.codeZone ?? chip.zone) : chip.zone;
                if (zone !== expected) break;
                if (!reactors.has(target) && input.phase !== 'start') break;
                if (!reactorPhase(walker, index, target, input)) break;
                sequenceCursor++;
            }
        };
        const verifyAt = (walker: Walker, index: number) => {
            if (step.sequence?.actions) {
                phaseAt(walker, index, zoneOfSpot(model, walker.spot));
                return;
            }
            if (!step.verify || verified) return;
            const target = [...reactors].find(([, run]) => run.zone === zoneOfSpot(model, walker.spot));
            if (!target) return;
            const round = target[1].done + 1;
            if (target[1].round === target[1].done) reactorPhase(walker, index, target[0], {round, phase: 'start'});
            reactorPhase(walker, index, target[0], {round, phase: 'wave'});
            reactorPhase(walker, index, target[0], {round, phase: 'code'});
            reactorPhase(walker, index, target[0], {round, phase: 'verify'});
        };
        let verified = false;
        const operatedUplinks = new Set<string>();
        const objectiveAt = (walker: Walker, index: number, zone: string, uplinkOnly = false) => {
            let made = false;
            for (const chip of objectiveChips) {
                const item = layout.items[chip.itemIndex!]!;
                if (
                    chip.zone !== zone ||
                    done.has(chip.address) ||
                    reactors.has(item.target) ||
                    step.deferObjectives?.includes(item.target.replace('objective/', ''))
                )
                    continue;
                const list: Stage[] = [],
                    type = itemType(item),
                    uplink = type === 'TerminalUplink' || type === 'CorruptedTerminalUplink';
                if (uplinkOnly && !uplink) continue;
                if (uplink && step.sequence?.actions) {
                    if ('objective/' + step.sequence.objective === item.target) {
                        const before = sequenceCursor;
                        phaseAt(walker, index, zone);
                        made ||= sequenceCursor > before;
                    }
                    continue;
                }
                if (uplink && completed.has(item.target)) continue;
                // 数据提取由本步的明确提取指令触发，经过区域不下载整组终端。
                if (type === 'GatherTerminal') continue;
                // 特殊终端指令任务只由输入那条指令完成（见指令处理）；走进这个区域不提前演一遍，输入时再演第二遍。
                if (type === 'SpecialTerminalCommand') continue;
                if (
                    /^Reactor/.test(type ?? '') &&
                    !step.commandList.some(command => /^REACTOR_(?:STARTUP|SHUTDOWN)$/.test(command.verb)) &&
                    !step.sequence?.actions?.some(action => action.phase === 'start')
                )
                    continue;
                const connect = uplink && step.commandList.some(command => command.verb === 'UPLINK_CONNECT');
                const verify = uplink && step.commandList.some(command => command.verb === 'UPLINK_VERIFY');
                const terminals =
                    type === 'TerminalUplink'
                        ? step.waypoints.flatMap(point => (point.terminal && sourceZone(point.terminal) === zone ? [point.terminal] : []))
                        : [];
                if (uplink && terminals.length && (!walker.terminal || !terminals.includes(walker.terminal))) continue;
                const operatedKey = item.target + (terminals.length ? '#' + walker.terminal : '');
                if (uplink && ((!connect && !uplinkConnected.has(chip.itemIndex!)) || (!connect && !verify) || operatedUplinks.has(operatedKey))) continue;
                if (uplink) {
                    operatedUplinks.add(operatedKey);
                    if (connect) uplinkConnected.add(chip.itemIndex!);
                }
                if (/^Reactor/.test(type ?? '')) {
                    if (step.sequence?.actions) phaseAt(walker, index, zone);
                    else {
                        reactorPhase(walker, index, item.target, {round: 1, phase: 'start'});
                        if (step.verify) verifyAt(walker, index);
                    }
                    made = true;
                    continue;
                }
                if (scanOn('objective-activation-scan', item.target)) list.push('activation');
                if (scanOn('objective-mid-scan', item.target)) list.push('mid');
                // 启动扫描在任务目标开始前做。
                if (list[0] === 'activation') {
                    list.shift();
                    stageScan(
                        walker,
                        index,
                        zone,
                        chip.point,
                        scanOn('objective-activation-scan', item.target),
                        wavesOf('objective-activation-scan', item.target)
                    );
                }
                const act = actAt(walker, index, 'objective', zone, chip.point);
                act.objective = type;
                if (!act.nativeRound) act.verify = step.verify && !step.sequence?.actions;
                act.commands = step.commands;
                act.terminal = terminalPoint(zone) ?? null;
                if (uplink) {
                    const rounds = layout.objectiveRounds?.find(entry => entry.target === item.target)?.rounds ?? [];
                    for (const round of rounds)
                        for (const phase of ['start', 'wave', 'code', 'verify'] as const) {
                            if ((phase === 'verify' && !verify) || (phase === 'start' && !connect)) continue;
                            const phaseAct =
                                round.round === 1 && phase === 'start'
                                    ? act
                                    : blankAct(phase === 'wave' ? 'hold' : 'terminal', index, zone, chip.point, areaOf(zone));
                            if (phaseAct !== act) walker.acts.push(phaseAct);
                            phaseAct.objective = type;
                            phaseAct.commands = phase !== 'wave';
                            phaseAct.verify = phase === 'verify';
                            phaseAct.terminal = terminalPoint(zone) ?? null;
                            phaseAct.round = {from: round.round, to: round.round, total: rounds.length};
                            phaseAct.nativeRound = {
                                source: item.target,
                                round: round.round,
                                phase,
                                seconds: phase === 'verify' ? round.verify : phase === 'wave' ? round.wave : phase === 'start' ? round.warmup : null
                            };
                            const command = step.commandList.find(
                                command =>
                                    command.verb ===
                                    (phase === 'start' && round.round === 1
                                        ? 'UPLINK_CONNECT'
                                        : phase === 'verify'
                                          ? 'UPLINK_VERIFY'
                                          : phase === 'code' && type === 'CorruptedTerminalUplink'
                                            ? 'UPLINK_CONFIRM'
                                            : '')
                            );
                            if (command && !command.problem && (!command.zones.length || command.zones.includes(zone))) {
                                phaseAct.command = command.text;
                                phaseAct.commandResults = [{text: command.text, outcome: 'accepted'}];
                                executed.add(command);
                            }
                        }
                    if (verify) {
                        uplinkSolved.set(chip.itemIndex!, (uplinkSolved.get(chip.itemIndex!) ?? 0) + 1);
                        uplinkConnected.delete(chip.itemIndex!);
                    }
                }
                // 任务启动时的原生事件波次（启动、HSU 激活、终端序列）。
                fire(
                    act,
                    [
                        ...wavesOf('objective-activate', item.target),
                        ...wavesOf('hsu-activate', item.target),
                        ...wavesOf('terminal-sequence-start', item.target)
                    ],
                    zone,
                    chip.point,
                    [...stopsOf('objective-activate', item.target), ...stopsOf('hsu-activate', item.target), ...stopsOf('terminal-sequence-start', item.target)]
                );
                const uplinkCount = [...uplinkSolved].reduce(
                    (sum, [itemIndex, count]) => sum + (layout.items[itemIndex]?.target === item.target ? count : 0),
                    0
                );
                applyNativeResults(
                    act,
                    [
                        ...effectsOn('objective-activate', item.target).filter(
                            entry => entry.sequenceGroup === null || entry.sequenceGroup === (uplink ? uplinkCount : 1)
                        ),
                        ...effectsOn('hsu-activate', item.target)
                    ],
                    zone,
                    chip.point
                );
                // HSU：搬来的大件插进装置（不再挂在搬运者身上）。原生配置（objectiveNeeds.hsu）写明激活后转换成的物品且撤离扫描要它时，
                // 插的人在激活后取回转换后的物品，一路带到撤离点交付；激活时停刷停掉之前还在刷的波次（这一刻拉起的照样刷），已经在场的敌人不清掉。
                if (chip.objectiveKind === 'hsu' && type === 'ActivateSmallHSU') {
                    const carried = mineOf(walker, entry => entry.kind === 'objective-item' && entry.target === item.target);
                    for (const entry of carried) {
                        use(entry, walker, index, chip.point, 'inserted');
                        insertedItems.add(entry.id);
                        const carry = carries.get(entry.id);
                        if (carry) carry.receiver = chip.address;
                    }
                    const hsu = hsuOf(item.target);
                    if (hsu) {
                        if (carried.length && hsu.itemAfterActivation && hsu.requireItemInExitScan) {
                            const id = 'hsu-after/' + item.target,
                                carrier = carried[0]!.carrier;
                            held.set(id, {id, kind: 'objective-item', color: 'var(--ui-ok)', carrier, target: item.target});
                            carries.set(id, {
                                id,
                                kind: 'objective-item',
                                color: 'var(--ui-ok)',
                                carrier,
                                start: distanceAt(walker, index),
                                end: null,
                                to: null,
                                hide: []
                            });
                        }
                        const before = active.filter(instance => !act.waves.includes(instance.id));
                        if (hsu.stopEnemyWavesOnActivation && before.length) {
                            for (const instance of before) active.splice(active.indexOf(instance), 1);
                            if (!active.length) walker.calm.push(index);
                        }
                    }
                }
                if (list.length) {
                    stages.set(zone, {target: item.target, point: chip.point, list});
                    advance(walker, index, zone);
                }
                walker.marks.push(index);
                made = true;
                if (!uplink || (uplinkSolved.get(chip.itemIndex!) ?? 0) >= item.count) pulse(chip.address, walker, index, true, true);
                const required = layoutNeedOf(layout, item)?.requiredCount;
                if (!uplink || (required !== null && required !== undefined && uplinkCount >= required)) complete(act, item.target, zone, chip.point);
            }
            return made;
        };
        /** 这一步要执行的终端指令：走到它能确定的区域时执行；没有能确定的区域的关警报 / 解锁指令在这一步的终点执行。
         *  关警报停配置在这台终端的门警报实例与没有配置关警报终端的门警报实例。解锁指令记下它开的门。
         *  终端指令的原生事件波次在这里出现。 */
        const interacted = new Set<string>();
        /** 这个区域里能解锁路线之后要穿过的锁门的机关入口（world-trigger 的开门 / 解锁事件），路线没有另外声明这个入口：
         *  原生只有这个入口能放行那扇门，所以队伍连续停在这个区域的最后一步触发它。 */
        const unlockingTriggers = (zone: string) => {
            const later = steps.slice(stepIndex + 1).flatMap(entry => entry.waypoints.map(point => point.spot));
            const found = new Map<string, {id: string; source: string; filter: string}>();
            for (const effect of layout.effects ?? []) {
                if (
                    effect.on !== 'world-trigger' ||
                    effect.source !== zone ||
                    !effect.triggerFilter ||
                    effect.effect.kind !== 'door' ||
                    effect.effect.mode === 'lock' ||
                    !effect.target.zone
                )
                    continue;
                const door = zoneData(effect.target.zone)?.door,
                    filter = effect.triggerFilter;
                if (!door || door.lock.kind !== 'locked' || unlocked.has(door.address) || open.has(door.address) || pendingDoors.has(door.address)) continue;
                if (!later.some(spot => spot.door === door.address || spot.zone === effect.target.zone)) continue;
                if (steps.some(entry => entry.interactions?.some(event => event.source === zone && event.filter === filter))) continue;
                found.set(filter, {id: nativeEffectIdentity(effect), source: zone, filter});
            }
            return [...found.values()];
        };
        const interact = (walker: Walker, index: number, zone: string, end: boolean) => {
            const inferred = end && endZones[stepIndex + 1] !== zone ? unlockingTriggers(zone) : [];
            for (const event of [...(step.interactions ?? []), ...inferred]) {
                // 机关实物不一定在事件表所属的区域里（门旁的录音机属于门后区域的事件表）：路线声明了这个入口、
                // 这一步又没有走进它的区域时，队伍在这一步的终点触发。
                const home = sourceZone(event.source);
                if (interacted.has(event.id) || (home !== zone && !(end && !step.waypoints.some(point => zoneOfSpot(model, point.spot) === home)))) continue;
                interacted.add(event.id);
                const effects = (layout.effects ?? []).filter(
                    effect =>
                        effect.on === 'world-trigger' &&
                        effect.source === event.source &&
                        effect.triggerFilter === event.filter &&
                        (effect.condition === null || conditions.get(effect.condition.index) === effect.condition.value)
                );
                const act = actAt(walker, index, 'terminal', zone, terminalPoint(zone) ?? walker.points[index]!);
                // 同一真实机关入口也登记它排定的延时后果；登记不等于立即执行。
                act.operations = [...new Set([...(act.operations ?? []), ...effects.map(nativeEffectIdentity)])];
                // 零延迟结果立即生效；延时门事件只排定，不提前放行尚未到时的门。
                applyNativeResults(act, effects.filter(settles), zone, act.center);
            }
        };
        const executed = new Set<StepCommand>();
        const execute = (walker: Walker, index: number, zone: string, end: boolean) => {
            interact(walker, index, zone, end);
            for (const command of step.commandList) {
                if (
                    executed.has(command) ||
                    command.problem ||
                    (step.sequence?.actions &&
                        ['UPLINK_CONNECT', 'UPLINK_VERIFY', 'UPLINK_CONFIRM', 'LOGS', 'READ'].includes(command.verb) &&
                        layout.objectiveRounds?.some(
                            entry => entry.target === 'objective/' + step.sequence?.objective && entry.type === 'CorruptedTerminalUplink'
                        ))
                )
                    continue;
                const declared = step.waypoints.flatMap(point => (point.terminal && sourceZone(point.terminal) === zone ? [point.terminal] : []));
                if (declared.length && (!walker.terminal || !declared.includes(walker.terminal))) continue;
                // 位置：指令自己的输入区域；终端配置里这条指令带原生事件波次时，就是那台终端所在区域。
                const mine = (rule: {trigger: WaveTrigger; command: string | null; source: string}) =>
                    rule.trigger === 'terminal-command' && rule.command?.toUpperCase() === command.verb && sourceZone(rule.source) === zone;
                const rules = waveRules.filter(mine),
                    stops = stopRules.filter(mine);
                const commandEffects = (layout.effects ?? []).filter(
                    effect => effect.on === 'terminal-command' && effect.command?.toUpperCase() === command.verb && sourceZone(effect.source) === zone
                );
                const warps = nativeWarps.filter(
                    ({warp, effect}) => warp.on === 'terminal-command' && warp.from === zone && effect?.command?.toUpperCase() === command.verb
                );
                // 没写位置的关警报指令：在正在响的警报的原生关警报终端区域输入；都不在这一步的路上时在终点输入。
                const shutoff = command.intent === 'alarm-off' && !command.zones.length && active.some(instance => instance.stop === zone);
                const verification = step.sequence && command.verb === 'VERIFY_TIMED_CONNECTION' && step.sequence.receiver === zone;
                if (step.sequence && command.verb === 'CONFIRM_TIMED_CONNECTION' && ![...executed].some(command => command.verb === 'VERIFY_TIMED_CONNECTION'))
                    continue;
                const query =
                    command.intent === 'query' &&
                    !walker.spot.door &&
                    terminalAvailable(zone) &&
                    (command.zones.includes(zone) || (!command.zones.length && command.verb !== 'PING'));
                // 限时连接的确认只能在开始本轮的那台来源终端输入。
                const confirmation =
                    step.sequence && command.verb === 'CONFIRM_TIMED_CONNECTION' && sequenceSources.get('objective/' + step.sequence.objective) === zone;
                // 特殊终端指令任务的指令在这个任务的终端（布局里任务终端所在的区域）输入。
                const objective = (layout.effects ?? []).find(
                    effect => effect.objectiveType === 'SpecialTerminalCommand' && effect.objectiveCommand?.toUpperCase() === command.verb
                )?.source;
                const objectiveSite =
                    !!objective && layout.items.some(item => item.target === objective && item.objectiveKind === 'terminal' && item.zones.includes(zone));
                const here =
                    query ||
                    verification ||
                    confirmation ||
                    objectiveSite ||
                    command.zones.includes(zone) ||
                    commandEffects.length > 0 ||
                    rules.length > 0 ||
                    stops.length > 0 ||
                    warps.length > 0 ||
                    shutoff ||
                    (end && !command.zones.length && (command.intent === 'alarm-off' || (command.intent === 'unlock' && !!terminalPoint(zone))));
                if (!here || (command.intent === 'query' && !query) || command.intent === 'verify') continue;
                if (command.intent === 'download') {
                    const capacity = (chip: (typeof objectiveChips)[number]) =>
                        Math.max(
                            1,
                            Math.ceil(layout.items[chip.itemIndex!]!.count / objectiveChips.filter(other => other.itemIndex === chip.itemIndex).length)
                        );
                    const chip = objectiveChips.find(
                        chip =>
                            chip.zone === zone &&
                            chip.objectiveKind === 'terminal' &&
                            itemType(layout.items[chip.itemIndex!]!) === 'GatherTerminal' &&
                            (stageOf.get(layout.items[chip.itemIndex!]!.target) ?? 1) === (layout.items[chip.itemIndex!]!.stage ?? 1) &&
                            !step.deferObjectives?.includes(layout.items[chip.itemIndex!]!.target.replace('objective/', '')) &&
                            (downloaded.get(chip.address) ?? 0) < capacity(chip)
                    );
                    if (!chip) continue;
                    const item = layout.items[chip.itemIndex!]!,
                        count = (downloaded.get(chip.address) ?? 0) + 1;
                    downloaded.set(chip.address, count);
                    executed.add(command);
                    const act = actAt(walker, index, 'objective', zone, chip.point);
                    act.objective = 'GatherTerminal';
                    act.commands = true;
                    act.commandResults = [...(act.commandResults ?? []), {text: command.text, outcome: 'accepted'}];
                    const needs = layoutNeedOf(layout, item);
                    const total = objectiveChips.reduce(
                        (sum, other) => sum + (layout.items[other.itemIndex!]?.target === item.target ? (downloaded.get(other.address) ?? 0) : 0),
                        0
                    );
                    act.download = {
                        target: item.target,
                        completed: total,
                        total:
                            needs?.spawnCount ??
                            layout.items
                                .filter(candidate => candidate.objectiveKind === 'terminal' && candidate.target === item.target)
                                .reduce((sum, item) => sum + item.count, 0)
                    };
                    if (count === capacity(chip)) pulse(chip.address, walker, index, true, true);
                    // 每完成一次提取，原生按完成数触发同组的激活事件（如开门、拉起扫描）。
                    applyNativeResults(
                        act,
                        effectsOn('objective-activate', item.target).filter(
                            entry =>
                                entry.activationOnSolve &&
                                !entry.operation.field.startsWith('WavesOnActivate[') &&
                                (entry.sequenceGroup === null ? total === 1 : entry.sequenceGroup === total)
                        ),
                        zone,
                        chip.point
                    );
                    if (needs?.requiredCount !== null && needs?.requiredCount !== undefined && total >= needs.requiredCount)
                        complete(act, item.target, zone, chip.point);
                    continue;
                }
                // 其他指令（任务指令等）由终端 / 任务动作演，这里只补它的原生事件波次与停波。
                const sequence = step.sequence,
                    sequenceTarget = sequence ? 'objective/' + sequence.objective : null;
                const stage =
                    sequenceTarget && objectiveType(sequenceTarget) === 'TimedTerminalSequence'
                        ? command.verb === 'INIT_TIMED_CONNECTION'
                            ? 'terminal-sequence-start'
                            : command.verb === 'CONFIRM_TIMED_CONNECTION'
                              ? 'terminal-sequence-done'
                              : null
                        : null;
                const registered = options.terminalCommands?.some(entry => entry.zone === zone && entry.command.toUpperCase() === command.verb);
                if (
                    command.intent === 'operate' &&
                    !registered &&
                    !rules.length &&
                    !stops.length &&
                    !warps.length &&
                    !stage &&
                    !objective &&
                    !verification &&
                    !commandEffects.length
                )
                    continue;
                executed.add(command);
                if (stage === 'terminal-sequence-start' && sequenceTarget) sequenceSources.set(sequenceTarget, zone);
                typed.add(zone);
                const act =
                    walker.acts.find(entry => entry.index === index && (entry.kind === 'terminal' || entry.kind === 'objective')) ??
                    actAt(walker, index, 'terminal', zone, terminalPoint(zone) ?? walker.points[index]!);
                act.commands = true;
                act.commandResults = [...(act.commandResults ?? []), {text: command.text, outcome: command.intent === 'query' ? 'returned' : 'accepted'}];
                if (command.intent === 'unlock')
                    for (const door of command.doors) {
                        unlocked.add(door);
                        doorChange(door, 'unlock', walker, index, true, 'terminal');
                    }
                if (command.intent === 'alarm-off') {
                    act.alarmOff = true;
                    // 门扫描警报：配置在这台终端的，以及没有配置关警报终端的；事件拉起的不停刷波次不是门警报，照样刷。
                    const stopped = active.filter(instance => !instance.event && (instance.stop === zone || instance.stop === null));
                    for (const instance of stopped) {
                        active.splice(active.indexOf(instance), 1);
                        act.waves.push(instance.id);
                    }
                    if (!active.length) walker.calm.push(index);
                    // 门警报被终端关掉时，警报门所在区域的原生事件（EventsOnTerminalDeactivateAlarm：开门、解锁……）。
                    const silenced = new Set(
                        stopped.flatMap(instance => {
                            const door = waveRules.find(rule => rule.id === instance.id)?.door ?? (instance.id.startsWith('door/') ? instance.id : null);
                            const child = door ? childOf(model, door) : undefined;
                            return child ? [child] : [];
                        })
                    );
                    applyNativeResults(
                        act,
                        (layout.effects ?? []).filter(effect => effect.on === 'terminal-alarm-disabled' && silenced.has(effect.source) && settles(effect)),
                        zone,
                        act.center
                    );
                }
                fire(act, rules, zone, act.center, stops);
                applyNativeResults(act, commandEffects, zone, act.center);
                if (stage && sequence && sequenceTarget) {
                    const total = layout.objectiveRounds?.find(entry => entry.target === sequenceTarget)?.rounds.length ?? 0;
                    const round = layout.objectiveRounds?.find(entry => entry.target === sequenceTarget)?.rounds[sequence.round - 1];
                    act.round = {from: sequence.round, to: sequence.round, total};
                    act.nativeRound = {
                        source: sequenceTarget,
                        round: sequence.round,
                        phase: stage === 'terminal-sequence-start' ? 'start' : 'verify',
                        seconds: stage === 'terminal-sequence-start' ? (round?.verify ?? null) : (round?.confirmation ?? null)
                    };
                    fire(
                        act,
                        wavesOf(stage, sequenceTarget).filter(rule => rule.round === sequence.round - 1),
                        zone,
                        act.center,
                        stopsOf(stage, sequenceTarget).filter(rule => rule.round === sequence.round - 1)
                    );
                    applyNativeResults(
                        act,
                        effectsOn(stage, sequenceTarget).filter(effect => effect.step === sequence.round),
                        zone,
                        act.center
                    );
                    if (stage === 'terminal-sequence-done' && sequence.round === total) complete(act, sequenceTarget, zone, act.center);
                }
                if (objective) {
                    fire(act, wavesOf('objective-activate', objective), zone, act.center, stopsOf('objective-activate', objective));
                    // 指令之后按原生顺序：启动扫描，再中途扫描；扫完任务完成。
                    for (const on of ['objective-activation-scan', 'objective-mid-scan'] as const) {
                        const scan = scanOn(on, objective);
                        if (scan) stageScan(walker, index, zone, act.center, scan, wavesOf(on, objective));
                    }
                    complete(act, objective, zone, act.center);
                }
                runWarps(
                    walker,
                    warps,
                    warps.every(entry => entry.effect?.sequenceGroup === null)
                );
            }
        };
        /** 攻略写明在这个区域的终端输入指令：这里有任务目标就做任务目标（启动反应堆、上行链路……），否则一人去终端输入。每步每个区域一次。 */
        const typed = new Set<string>();
        const typeAt = (walker: Walker, index: number, zone: string) => {
            if (typed.has(zone)) return;
            typed.add(zone);
            if (objectiveAt(walker, index, zone)) return;
            const act = actAt(walker, index, 'terminal', zone, terminalPoint(zone) ?? walker.points[index]!);
            act.commands = true;
            if (!act.nativeRound) act.verify = step.verify && !step.sequence?.actions;
            if (step.verify) verifyAt(walker, index);
        };
        /** 区域里的补给与日志。只有攻略标为可选的步骤（专门绕去拿补给）才分头去捡并记为捡过；主线路过时只在区域上预览，不改变区域的补给。 */
        const lootAt = (walker: Walker, zone: string, index: number, center: Point, cleared = false) => {
            const here = zoneData(zone);
            if (!here || looted.has(zone)) return;
            // 同一步里来回路过同一区域：资源预览只出现一次。清完怪的区域照样搜一遍、拾取。
            const take = step.optional || cleared;
            if (!take && previewed.has(zone)) return;
            if (!take) previewed.add(zone);
            const loot: Loot[] = [];
            for (const kind of ['health', 'ammo', 'tool', 'disinfection'] as const)
                for (let unit = 0; unit < Math.min(3, here.resources[kind]); unit++) loot.push(kind);
            if (options.logZones?.has(zone)) loot.push('log');
            if (!loot.length) return;
            if (take) looted.add(zone);
            if (cleared) clearLooted.add(stepIndex + '|' + zone);
            const act =
                walker.acts.find(
                    entry =>
                        entry.index >= walker.since && entry.zone === zone && (entry.kind === 'search' || entry.kind === 'collect' || entry.kind === 'supply')
                ) ?? actAt(walker, index, take ? 'collect' : 'supply', zone, center);
            if (take && act.kind === 'supply') act.kind = 'collect';
            if (!act.loot.length) act.loot.push(...loot.slice(0, 9));
        };

        /** 队员在一个区域里停下（这一步的目的地，或路上要去的区域）：分头找任务物品、捡区域里的资源与日志；
         *  这一步的终点还要做这里的任务目标、终端指令和守点。 */
        const stop = (walker: Walker, stepEnd: boolean, extraction?: string) => {
            // 停在门前结束这一步：没写位置的关警报 / 解锁指令在门外这一侧的区域输入。
            if (walker.spot.door) {
                if (stepEnd && !walker.typing) execute(walker, walker.points.length - 1, zoneOfSpot(model, walker.spot), true);
                return;
            }
            const zone = walker.spot.zone,
                here = zoneData(zone);
            if (!here) return;
            const index = walker.points.length - 1,
                center = walker.points[index]!,
                pickedTargets = new Set<string>();
            for (const entry of retrieve) {
                if (!entry.zones.includes(zone) || step.deferObjectives?.includes(entry.target.replace('objective/', ''))) continue;
                const total = itemTotal.get(entry.item) ?? 0,
                    inZone = zoneItems.get(entry.item + '|' + zone) ?? 0;
                // 这个区域最多有几件（每区上限与图上这一格的件数），全层不超过出生总数；同一区域拿过的不再拿。
                const capacity = Math.min(entry.max, model.chips.find(chip => chip.itemIndex === entry.item && chip.zone === zone)?.count ?? entry.max);
                const count = Math.min(entry.count - total, capacity - inZone);
                if (count <= 0) continue;
                pickedTargets.add(entry.target);
                itemTotal.set(entry.item, total + count);
                zoneItems.set(entry.item + '|' + zone, inZone + count);
                const act = visitAct(walker, zone, index);
                walker.marks.push(index);
                if (entry.pocket) {
                    // 口袋收集物：只加计数，不挂在队员身上。
                    const sum = (gathered.get(entry.item) ?? 0) + count;
                    gathered.set(entry.item, sum);
                    act.gathered.push({item: entry.item, count, total: sum});
                    const id = 'gather/' + entry.item;
                    usedItems.add(id);
                    pickups.push({step: stepIndex, id, items: [entry.item], whole: false, count});
                    continue;
                }
                for (let unit = total; unit < total + count; unit++) {
                    const id = `item/${entry.item}/${unit}`,
                        carrier = lightestOf(walker);
                    held.set(id, {id, kind: 'objective-item', color: 'var(--ui-ok)', carrier, target: entry.target});
                    carries.set(id, {
                        id,
                        kind: 'objective-item',
                        color: 'var(--ui-ok)',
                        carrier,
                        start: distanceAt(walker, index),
                        end: null,
                        to: null,
                        hide: []
                    });
                    pickups.push({step: stepIndex, id, items: [entry.item], whole: false, count: 1});
                    act.found.push(id);
                    markFound(act, zone, id, [entry.item]);
                }
                // 拿到任务大件就是任务激活：激活时的原生开门 / 解锁只在第一次拿到时生效一次。
                const doors = effectsOn('objective-activate', entry.target).filter(
                    effect =>
                        effect.activationOnSolve &&
                        effect.effect.kind === 'door' &&
                        (effect.sequenceGroup === null || effect.sequenceGroup === total + count) &&
                        !activatedDoors.has(nativeEffectIdentity(effect))
                );
                for (const effect of doors) activatedDoors.add(nativeEffectIdentity(effect));
                applyNativeResults(act, doors, zone, center);
            }
            lootAt(walker, zone, index, center);
            pickupWarps(walker, pickedTargets);
            if (walker.spot.zone !== zone) return;
            if (!stepEnd) return;
            // 任务目标：攻略写明在这个区域的终端输指令时在那一步做（typeAt）；否则在连续停在这个区域的最后一步做。
            if (
                endZones[stepIndex] === zone &&
                endZones[stepIndex + 1] !== zone &&
                !steps.slice(stepIndex + 1).some(later => later.terminalZones.includes(zone))
            )
                objectiveAt(walker, index, zone);
            // 之前开始的任务目标在这里还有没演的阶段（中途扫描）。
            if (!walker.typing && lastStop(zone)) advance(walker, index, zone);
            // 分头行动时拉起的原生扫描：全队重新集合、停在扫描所在区域的这一步做（声明了这条操作的步骤由 phaseAt 做）。
            if (!walker.typing && teamTogether)
                for (const [identity, entry] of [...pendingScans]) {
                    if (nativeEffects.get(identity)?.source !== zone || steps.slice(stepIndex).some(later => later.sequence?.operations?.includes(identity)))
                        continue;
                    pendingScans.delete(identity);
                    const act = actAt(walker, index, 'arrive', zone, center);
                    act.destination = zone;
                    applyNativeResults(act, [entry], zone, center);
                }
            // 没有能确定区域的关警报 / 解锁指令在这一步的终点执行。
            if (!walker.typing) execute(walker, index, zone, true);
            // 反应堆验证码在这里的终端输入；只有不限终端的查询指令时，用这个区域的终端。
            if (!typed.has(zone) && (step.verify || (step.anyTerminal && !typed.size)) && terminalAvailable(zone)) {
                typed.add(zone);
                const act = actAt(walker, index, 'terminal', zone, terminalPoint(zone) ?? center);
                act.commands = true;
                if (!act.nativeRound) act.verify = step.verify && !step.sequence?.actions;
                if (step.verify) verifyAt(walker, index);
            }
            // 守点：只有还在刷的波次或这一刻出现的波次才开火；没有敌对来源时只是站位布防。一人去终端输码再回守点时，他不另演守点。
            // 最后一步的撤离区：守点就是在撤离点守撤离扫描（由撤离动作演），不在区域中间另画一个守点圈。
            // 没有敌人来时的布防站位只在第一次停在这个区域时演一次；之后每一步再停在这里不重播同一段站位。
            if (
                tacticAt(zone, ['position', 'hold']) &&
                zone !== extraction &&
                !walker.typing &&
                !walker.acts.some(act => act.index === index && act.kind === 'hold') &&
                (active.length || !positioned.has(zone))
            ) {
                const act = actAt(walker, index, 'hold', zone, center);
                positioned.add(zone);
                defenseOn(act, zone, center);
                if (active.length) {
                    act.spawns = spawnsOf(active, zone, center);
                    act.enemies = activeEnemies();
                    act.waves.push(...active.map(instance => instance.id));
                }
            }
        };

        /** 第一次走到门前：靠近门的原生门事件（EventsOnApproachDoor 里的开门 / 解锁）随即生效，这扇门锁着也一样。 */
        const approach = (door: string, walker: Walker, index: number) => {
            if (approached.has(door)) return;
            approached.add(door);
            const effects = (layout.effects ?? []).filter(
                effect =>
                    effect.source === door &&
                    effect.on === 'door-approach' &&
                    (effect.effect.kind === 'door' || (effect.effect.kind === 'objective' && effect.effect.mode === 'complete')) &&
                    settles(effect)
            );
            const side = model.doors.get(door)?.parent;
            if (effects.length && side)
                applyNativeResults(
                    actAt(walker, index, 'walk', side, walker.points[index]!),
                    effects,
                    side,
                    model.doors.get(door)?.point ?? walker.points[index]!
                );
        };
        const gate =
            (dry: boolean): Gate =>
            (door, walker, index, stage = 'open') => {
                if (open.has(door)) return true;
                if (!dry) {
                    writeConditions('door-approach', door, model.doors.get(door)?.zone ?? '');
                    approach(door, walker, index);
                }
                // 隔离门由控制器放行：要先在控制器上用过隔离钥匙；开门时照样要做门上的扫描。
                const bulkhead = model.bulkheadGates.has(door),
                    lock = bulkhead ? undefined : lockOf(door);
                let allowed = true,
                    kind: Blocked['lock'] | null = null,
                    unknown = false;
                if (bulkhead) {
                    const owners = controllers.map((controller, number) => ({controller, number})).filter(entry => entry.controller.gates.includes(door));
                    kind = 'bulkhead';
                    const here = model.doors.get(door)?.parent;
                    if (unlocked.has(door)) allowed = true;
                    // 走向门之前先去门外的控制器；到门前只检查已经插入的钥匙。
                    else if (
                        (dry || stage === 'prepare') &&
                        owners.some(entry => entry.controller.zone === here && insertKey(walker, index, entry.number, dry, door))
                    )
                        allowed = true;
                    // 控制器不在任何区域（资料缺口）：照样过门。
                    else if (owners.every(entry => !entry.controller.zone)) unknown = true;
                    else allowed = false;
                }
                if (lock?.kind === 'keycard') {
                    const pair = pairOfDoor.get(door),
                        entry = pair ? held.get(pairId(pair)) : undefined;
                    kind = 'keycard';
                    if (pair) allowed = !!entry;
                    else unknown = true;
                    if (entry && !dry && stage === 'open') {
                        record(pair, 'use');
                        use(entry, walker, index, model.doors.get(door)?.point ?? null);
                    }
                } else if (lock?.kind === 'generator') {
                    // 发电机就在门外的父区里：插这一队人身上的电池，分配给这扇门的先插，其次没有分配的，最后是分给别的门的（这条路线实际把它插在这里）。
                    // 插不够就停在门前，不当作已供电。关卡布局里开门前根本分配不到电池的门（已知的电池缺口）：
                    // 照样过门，记为缺电池。
                    const need = Math.max(0, lock.cells - (inserted.get(door) ?? 0)),
                        assigned = model.cellAssignments.some(entry => entry.door === door);
                    const mine = mineOf(walker, entry => entry.kind === 'power-cell');
                    const own = mine.filter(entry => entry.pair?.door === door),
                        free = mine.filter(entry => !entry.pair),
                        other = mine.filter(entry => entry.pair && entry.pair.door !== door);
                    const used = [...own, ...free, ...other].slice(0, need);
                    allowed = used.length >= need;
                    kind = 'generator';
                    if (!allowed && !assigned) {
                        allowed = true;
                        unknown = true;
                    }
                    if (!dry && stage === 'prepare') {
                        const at = model.points.get(generatorAddress(door));
                        for (const entry of used) {
                            const insertion = insertDevice(entry, walker, lock.zone, at, generatorAddress(door));
                            if (insertion === null) {
                                allowed = false;
                                missing.push({kind: 'power-cell', target: generatorAddress(door)});
                                break;
                            }
                            if (entry.pair?.door === door) record(entry.pair, 'use');
                            insertions.push({cell: entry.id, door});
                            inserted.set(door, (inserted.get(door) ?? 0) + 1);
                            pulse(generatorAddress(door), walker, insertion, allowed, false);
                        }
                        if (unknown) missing.push({kind: 'power-cell', target: door});
                    }
                } else if (lock?.kind === 'locked') {
                    // 有配置的终端锁必须实际执行开 / 解锁；不能按后续步骤有没有指令改变同一个前缀的走法。
                    // 没有可核对的终端配置时保留原有未知状态。
                    kind = 'locked';
                    const terminals = lockTerminals(door);
                    if (unlocked.has(door) || pendingDoors.has(door)) allowed = true;
                    else if (!terminals.length) unknown = true;
                    else allowed = false;
                }
                // 开门条件不明也不能当成已经满足，更不能提前越过安全门。
                if (unknown) allowed = false;
                if (dry || stage === 'prepare') return allowed;
                if (!allowed) {
                    if (kind && !blocked.some(entry => entry.door === door)) blocked.push({door, lock: kind});
                    return false;
                }
                // 已触发的原生延时解锁：在门前等完这段延时，门才解锁（没有全局时钟，按完整延时等）。
                const delay = kind === 'locked' && !unlocked.has(door) ? pendingDoors.get(door) : undefined;
                if (delay !== undefined) {
                    const at = walker.points.length - 1,
                        here = zoneOfSpot(model, walker.spot),
                        wait = blankAct('warp-wait', at, here, walker.points[at]!, areaOf(here));
                    actWalker.set(wait, walker);
                    wait.wait = delay;
                    wait.duration = waitSeconds(delay);
                    walker.acts.push(wait);
                    pendingDoors.delete(door);
                    unlocked.add(door);
                    doorChange(door, 'unlock', walker, at, true, 'native');
                }
                walker.marks.push(index);
                // 开门前的扫描（警报门要守住来怪）或血门：在门前停下做完，门才开。
                const child = zoneData(childOf(model, door) ?? ''),
                    info = child?.door,
                    front = walker.points[index]!,
                    side = model.doors.get(door)?.parent ?? child?.address ?? '';
                const doorPoint = model.doors.get(door)?.point ?? front;
                // 警报：队伍在门前这一侧触发，敌人从这一侧涌来——这个区域的入口（队伍的来路）和区域的另一头，不从门后出来。
                // 血门：门后区域的敌人在开门时从这扇门里冲出来。数据里没有警报刷怪点，只按这两条规则定方向。
                const entrance = model.byAddress.get(side)?.zone.door?.address,
                    entry = entrance && entrance !== door ? model.doors.get(entrance)?.point : undefined;
                const alarmSpawns = () => [...(entry ? [entry] : []), farSide(areaOf(side), doorPoint)];
                const doorEvents = (trigger: WaveTrigger) => (child ? wavesOf(trigger, child.address) : []);
                const doorStops = (triggers: readonly WaveTrigger[]) => (child ? triggers.flatMap(trigger => stopsOf(trigger, child.address)) : []);
                let act: RawAct | null = null;
                if (info?.scan) {
                    act = actAt(walker, index, 'scan', side, front);
                    act.opens = child?.zone ?? null;
                    act.scan = {shapes: info.scan.components.map(component => scanShape(component.kind)), alarm: info.scan.alarm};
                    for (const action of info.scan.alarm ? ['scan', 'alarm'] : ['scan'])
                        for (const at of child ? [door, child.address] : [door]) happened.add(action + '|' + at);
                    const rule = waveRules.find(wave => wave.door === door),
                        waves = info.scan.alarm ? info.scan.waves : null;
                    if (info.scan.alarm) {
                        act.spawns = spawnsFor(rule?.spawn ?? null, side, doorPoint) ?? alarmSpawns();
                        act.enemies = rule?.enemies.length ? [...rule.enemies] : [...(waves?.types ?? [])];
                        act.waves.push(rule?.id ?? door);
                    }
                    // 门扫描开始 / 完成时的原生事件（停波先停掉之前还在刷的）。
                    fire(
                        act,
                        [...doorEvents('door-scan-start'), ...doorEvents('door-scan-done')],
                        side,
                        doorPoint,
                        doorStops(['door-scan-start', 'door-scan-done'])
                    );
                    // 扫描完成也不停的警报：从这里起一直刷，队伍照常赶路，一路有敌人追来，直到真的执行关警报指令。
                    if (waves?.infinite && waves.stopOnScanComplete === false && !active.some(instance => instance.id === (rule?.id ?? door))) {
                        act.unending = true;
                        active.push({id: rule?.id ?? door, enemies: [...act.enemies], spawn: rule?.spawn ?? null, stop: waves.terminalZone, event: false});
                        calmed.delete(act);
                        walker.alarmed.push({
                            index,
                            zone: side,
                            spawns: act.spawns,
                            enemies: activeEnemies(),
                            waves: active.map(instance => instance.id),
                            openZones: accessibleZones(side),
                            from: act
                        });
                    }
                    if (info.bloodDoor) act.burst = doorPoint;
                    act.mines = tacticAt(door, ['mine', 'hold']);
                    defenseOn(act, door, doorPoint);
                    // 条件击杀等的就是这次扫描 / 警报：现在打。
                    fulfil(walker, index);
                } else if (info?.bloodDoor) {
                    act = actAt(walker, index, 'blood', side, front);
                    act.burst = doorPoint;
                    act.opens = child?.zone ?? null;
                    act.mines = tacticAt(door, ['mine', 'hold']);
                    defenseOn(act, door, doorPoint);
                }
                // 开门、靠近门的原生事件波次：挂在这扇门的扫描或血门上，没有时单独演一波。
                const opening = [...doorEvents('door-open'), ...doorEvents('door-approach')],
                    closing = doorStops(['door-open', 'door-approach']);
                if (opening.length || (closing.length && active.length)) {
                    act ??= actAt(walker, index, 'ambush', side, front);
                    fire(act, opening, side, doorPoint, closing);
                }
                open.add(door);
                pulse(door, walker, index, true, true);
                doorChange(door, 'open', walker, index, true, 'route');
                // 开门事实与设备结果共用原生结果解释器；扫描接收者在门后时等实际到达再完成。
                const immediate = (layout.effects ?? []).filter(
                    effect =>
                        effect.source === door &&
                        settles(effect) &&
                        !(effect.on === 'door-approach' && effect.effect.kind === 'door') &&
                        ['door-approach', 'door-scan-start', 'door-scan-done', 'door-open'].includes(effect.on)
                );
                if (immediate.length) {
                    act ??= actAt(walker, index, 'walk', side, front);
                    applyNativeResults(act, immediate, side, doorPoint);
                }
                return true;
            };
        /** 在这个区域交火：named 是写明要打的敌种（坦克、母体这类大怪当大怪演，其余就地打掉），others 是清怪打掉的普通敌群（清完再搜箱子）；
         *  quiet：潜行里顺手打掉；pending 是条件未核实的击杀（照样画成要打的，由调用方写明未核实）。什么都没打时不出动作。 */
        const fightIn = (
            walker: Walker,
            index: number,
            zone: string,
            named: readonly string[],
            others: readonly string[],
            quiet: boolean,
            pending: readonly string[] = []
        ) => {
            const bosses = [...named.map(name => ({name, pending: false})), ...pending.map(name => ({name, pending: true}))];
            if (!bosses.length && !others.length) return null;
            const point = walker.points[index]!,
                area = areaOf(zone);
            const marks = [...model.chips, ...model.mechanisms].filter(entry => entry.zone === zone).map(entry => entry.point);
            const path = walker.points.slice(Math.max(0, index - 3), index + 1);
            const act = actAt(walker, index, 'clear', zone, point);
            act.quiet = quiet;
            const big = bosses.filter(boss => populationsIn(zone).some(population => population.boss && population.kinds.includes(boss.name)));
            const small = bosses.filter(boss => !big.includes(boss));
            const spots = sleeperSpots(area, path, marks, Math.max(2, Math.min(3, big.length)));
            act.bosses = big.slice(0, 3).map(({name}, order) => ({
                name,
                at: spots[order % Math.max(1, spots.length)] ?? farSide(area, point),
                brood: /母体/.test(name),
                asleep: populationsIn(zone).some(population => population.sleeping && population.kinds.includes(name))
            }));
            act.enemies = [...bosses.map(boss => boss.name), ...others];
            if (others.length) {
                const groups = populationsIn(zone)
                    .filter(population => !population.boss)
                    .map(population => ({amount: population.amount}));
                act.victims = sleeperSpots(area, path, marks, sleeperCount(groups));
                // 清完再搜这个区域的箱子、拾取资源，然后才走。
                lootAt(walker, zone, index, point, true);
            } else if (small.length) act.victims = sleeperSpots(area, path, marks, Math.max(2, Math.min(4, small.length * 2)));
            return act;
        };
        /** 条件击杀的条件刚发生（扫描、警报）：那个区域写明的敌种现在打掉。 */
        const fulfil = (walker: Walker, index: number) => {
            for (const entry of [...deferred]) {
                const condition = entry.kill.condition!;
                if (!happened.has(condition.action + '|' + condition.at)) continue;
                deferred.splice(deferred.indexOf(entry), 1);
                const result = strike(entry.zone, [entry.kill]);
                fightIn(walker, index, entry.zone, result.named, [], entry.quiet, result.pending);
            }
        };
        const arrive =
            (dry: boolean): Arrive =>
            (zone, walker, index) => {
                if (dry) return;
                if (!stepZones.has(zone)) {
                    stepZones.add(zone);
                    if (index > 0) walker.marks.push(index);
                }
                zones.add(zone);
                visited.add(zone);
                walker.since = index;
                startLayer(zone);
                const at = () => distanceAt(walker, index),
                    point = walker.points[index]!;
                happened.add('enter-zone|' + zone);
                // 等「进入某个区域」的条件击杀：条件刚发生，现在打。
                if (deferred.some(entry => entry.kill.condition?.action === 'enter-zone' && entry.kill.condition.at === zone)) fulfil(walker, index);
                // 这一步声明了在这个区域交火（clear / sneak）：按逐区打法处理。还没研究出结论的打法不替它决定清怪或绕过；条件击杀等条件发生了才打。
                const plan =
                    steps[stepIndex]!.actions.some(action => (action.kind === 'clear' || action.kind === 'sneak') && action.zone === zone) &&
                    !plannedZones.has(zone)
                        ? zonePlans.find(entry => entry.zone === zone)
                        : undefined;
                if (plan) {
                    plannedZones.add(zone);
                    if (!plan.pending) {
                        const quiet = plan.approach.includes('sneak'),
                            full = plan.approach.includes('clear') && !quiet;
                        const now: ZoneKill[] = [];
                        for (const entry of plan.kills) {
                            if (!entry.condition || happened.has(entry.condition.action + '|' + entry.condition.at)) now.push(entry);
                            // 醒来、噪声：路线上不会演出这种条件，敌人照样睡着。
                            else if (entry.condition.action !== 'wake' && entry.condition.action !== 'noise') deferred.push({zone, kill: entry, quiet});
                        }
                        const result = strike(zone, now);
                        // 清敌：打掉这一区的普通敌群，放过的敌种（spared）与首领级照样睡着。
                        fightIn(walker, index, zone, result.named, full ? kill(zone, null, false, plan.spared) : [], quiet, result.pending);
                    }
                }
                // 记录休眠事实；是否演示潜行还需本区明确的打法，不能由没有交火反推。
                const kinds = sleepersIn(zone).length ? sleepingKinds(zone) : [];
                if (sleepersIn(zone).length) walker.quiet.push({zone, index, kinds});
                if (active.length) {
                    // 持续的警报还在刷：队伍不停下，照常走自己的路线；敌人按各自的刷怪规则一直追来。
                    walker.alarmed.push({
                        index,
                        zone,
                        spawns: spawnsOf(active, zone, point),
                        enemies: activeEnemies(),
                        waves: active.map(instance => instance.id),
                        openZones: accessibleZones(zone)
                    });
                }
                phaseAt(walker, index, zone);
                // 第一次走进有活着的首领级敌群的区域：队员头上闪一个警示（不停下）。
                if (populationsIn(zone).some(population => population.boss && alive(population).length) && !warned.has(zone)) {
                    warned.add(zone);
                    actAt(walker, index, 'threat', zone, walker.points[index]!);
                }
                // 这一步的指令写明在这个区域的终端输入：走进来时一人去终端。
                if (step.terminalZones.includes(zone)) typeAt(walker, index, zone);
                // 能确定输入位置的指令（布局终端配置、这一步的终端）走到那个区域时执行：关警报、解锁门、终端指令的原生波次。
                const take = (entry: Held, pickup: Pickup) => {
                    picked.add(entry.id);
                    held.set(entry.id, entry);
                    settledItems.delete(entry.id);
                    record(entry.pair, 'pickup');
                    walker.marks.push(index);
                    pickups.push(pickup);
                    carries.set(entry.id, {
                        id: entry.id,
                        pair: entry.pair ? pairId(entry.pair) : undefined,
                        kind: entry.kind,
                        color: entry.color,
                        carrier: entry.carrier,
                        start: at(),
                        end: null,
                        to: null,
                        hide: []
                    });
                    // 东西只知道在这个区域里：队员在区域里分头搜，找到的人带上它。
                    const act = visitAct(walker, zone, index);
                    act.found.push(entry.id);
                    markFound(act, zone, entry.id, pickup.items, pickup.bulkhead);
                    const point = act.foundAt[entry.id],
                        chip = point && model.chips.find(chip => chip.zone === zone && Math.hypot(chip.point.x - point.x, chip.point.y - point.y) < 0.01);
                    if (chip) {
                        entry.origin = {address: chip.address, zone, point: chip.point};
                        carries.get(entry.id)!.origin = entry.origin;
                    }
                };
                const here = zoneData(zone),
                    lightest = () => lightestOf(walker);
                for (const pair of pairs)
                    if (pair.kind === 'keycard' && !picked.has(pairId(pair)) && pair.zones.includes(zone))
                        take(
                            {id: pairId(pair), kind: 'keycard', color: pair.color, pair, carrier: walker.players[0]!},
                            {step: stepIndex, id: pairId(pair), items: pair.items, whole: true}
                        );
                // 这一层还没供电的门锁发电机缺几块电池：分配过的电池总要拿，其余的只拿到够用为止。
                const missingCells = () =>
                    generatorGates
                        .filter(gate => gate.layer === here?.layer && gate.dimension === here.dimension && !open.has(gate.door!.address))
                        .reduce((sum, gate) => sum + Math.max(0, (gate.door!.lock as {cells: number}).cells - (inserted.get(gate.door!.address) ?? 0)), 0) -
                    [...held.values()].filter(entry => entry.kind === 'power-cell' && !entry.objective && entry.layer === here?.layer).length;
                for (const cell of cells) {
                    if (
                        picked.has(cell.id) ||
                        !cell.zones.includes(zone) ||
                        (!cell.pair && missingCells() <= 0 && !generators.some(generator => objectiveNeed(generator.target) > 0)) ||
                        !roomIn(cell.item, zone)
                    )
                        continue;
                    takeIn(cell.item, zone);
                    take(
                        {
                            id: cell.id,
                            kind: 'power-cell',
                            color: cell.pair?.color ?? 'var(--ui-info)',
                            pair: cell.pair,
                            carrier: lightest(),
                            layer: here?.layer
                        },
                        {step: stepIndex, id: cell.id, items: [cell.item], whole: false}
                    );
                }
                for (const cell of objectiveCells) {
                    if (picked.has(cell.id) || !cell.zones.includes(zone) || objectiveNeed(cell.target) <= 0 || !roomIn(cell.item, zone)) continue;
                    takeIn(cell.item, zone);
                    take(
                        {id: cell.id, kind: 'power-cell', color: 'var(--ui-info)', carrier: lightest(), objective: cell.target},
                        {step: stepIndex, id: cell.id, items: [cell.item], whole: false}
                    );
                }
                layout.bulkheads.keys.forEach((key, keyIndex) => {
                    const id = 'bulkhead/' + keyIndex;
                    if (picked.has(id) || !key.zones.includes(zone)) return;
                    const pending = controllers.flatMap(controller => controller.gates).filter(gate => !open.has(gate) && !unlocked.has(gate));
                    const waiting = new Set(pending).size - [...held.values()].filter(entry => entry.bulkhead).length;
                    if (waiting <= 0) return;
                    const pair = key.controller === null ? undefined : pairOfController.get('bulkhead-dc/' + key.controller);
                    take(
                        {
                            id,
                            kind: 'bulkhead-key',
                            color: pair?.color ?? 'var(--ui-warn)',
                            pair,
                            carrier: lightest(),
                            bulkhead: {key: keyIndex, controller: key.controller}
                        },
                        {step: stepIndex, id, items: [], whole: true, bulkhead: keyIndex}
                    );
                });
                // 走进有任务发电机的区域：插上这队人身上同一目标的任务电池（簇里一台一块）。
                for (const generator of generators) {
                    if (
                        !generator.zones.includes(zone) ||
                        step.deferObjectives?.includes(generator.target.replace('objective/', '')) ||
                        (filled.get(generator.item) ?? 0) >= generator.slots
                    )
                        continue;
                    const chips = model.chips.filter(chip => chip.itemIndex === generator.item && chip.zone === zone);
                    const reserved = [...new Set(step.waypoints.flatMap(point => (point.spot.door ? [point.spot.door] : [])))].reduce((sum, address) => {
                        const lock = lockOf(address);
                        return (
                            sum +
                            (address && !open.has(address) && lock && lock.kind === 'generator' ? Math.max(0, lock.cells - (inserted.get(address) ?? 0)) : 0)
                        );
                    }, 0);
                    const requested = (step.sequence?.operations ?? []).flatMap(identity => {
                        const effect = nativeEffects.get(identity);
                        return effect?.source === generator.target && effect.on === 'generator-cell' && typeof effect.cell === 'number' ? [effect.cell] : [];
                    });
                    // 这一步写明的格号只在之后还有步骤接着给同一目标插电池时才是本步的停点；否则后面的格子没有原生事件，照样插满身上的电池。
                    const continued = steps.slice(stepIndex + 1).some(entry =>
                        entry.sequence?.operations?.some(identity => {
                            const effect = nativeEffects.get(identity);
                            return effect?.source === generator.target && effect.on === 'generator-cell';
                        })
                    );
                    const carried = mineOf(walker, entry => entry.kind === 'power-cell'),
                        mine = carried.slice(0, Math.max(0, carried.length - reserved));
                    if (!mine.length) {
                        if (step.objectives.includes(generator.target)) missing.push({kind: 'power-cell', target: chips[0]?.address ?? zone});
                        continue;
                    }
                    for (const entry of mine) {
                        const count = filled.get(generator.item) ?? 0;
                        if (count >= generator.slots) break;
                        const before = generators
                            .filter(entry => entry.target === generator.target)
                            .reduce((sum, entry) => sum + (filled.get(entry.item) ?? 0), 0);
                        if (requested.length && continued && before >= Math.max(...requested)) break;
                        // 簇里、或同一组物品画出了几台发电机时，一台一块。
                        const single = generator.cluster || (chips.length > 1 && chips.length >= generator.slots);
                        const chip = single ? chips.find(candidate => !done.has(candidate.address)) : chips[0];
                        const insertion = insertDevice(entry, walker, zone, chip?.point, chip?.address);
                        if (insertion === null) {
                            missing.push({kind: 'power-cell', target: chip?.address ?? zone});
                            break;
                        }
                        index = insertion;
                        filled.set(generator.item, count + 1);
                        const act = walker.acts.find(act => act.index === index && act.kind === 'insert')!;
                        const total = generators
                            .filter(entry => entry.target === generator.target)
                            .reduce((sum, entry) => sum + (filled.get(entry.item) ?? 0), 0);
                        const effects = (layout.effects ?? []).filter(
                            entry =>
                                entry.source === generator.target &&
                                ((entry.on === 'generator-cell' && entry.cell === total) ||
                                    (entry.on === 'objective-activate' && (entry.sequenceGroup === null ? total === 1 : entry.sequenceGroup === total)) ||
                                    (entry.on === 'generator-fog-step' && entry.step === count + 2))
                        );
                        applyNativeResults(act, effects, zone, chip?.point ?? act.center);
                        const need = layoutNeedOf(layout, layout.items[generator.item]!)?.requiredCount;
                        const knownCluster = generator.cluster && layout.items[generator.item]!.count === 1 && count + 1 === generator.slots;
                        if (knownCluster || (!generator.cluster && need !== null && need !== undefined && total === need)) {
                            // 发电机组全部供电后，原生在机组旁拉起中途扫描（ChainedPuzzleMidObjective），扫完任务才完成；
                            // 之后还要停在这里时（整备、布防）在最后停下的那一步扫。
                            if (knownCluster && scanOn('objective-mid-scan', generator.target)) {
                                stages.set(zone, {target: generator.target, point: chip?.point ?? act.center, list: ['mid'], complete: true});
                                if (lastStop(zone)) advance(walker, index, zone);
                            } else complete(act, generator.target, zone, chip?.point ?? act.center);
                        }
                        if (chip && (single || count + 1 >= generator.slots)) pulse(chip.address, walker, index, true, false);
                        else if (chip) pulse(chip.address, walker, index, false, false);
                    }
                    if ((filled.get(generator.item) ?? 0) >= generator.slots)
                        for (const chip of model.chips.filter(candidate => candidate.itemIndex === generator.item)) done.add(chip.address);
                }
                // 同址投递先完成，再执行该终端指令；插电后启用的扫描不能先于插电。
                execute(walker, index, zone, false);
                // 走进远处控制器所在区域（它管的门不在这个区域门口）：插上钥匙。门口的控制器到真要过它管的门时才插（gate）。
                controllers.forEach((controller, number) => {
                    if (controller.zone === zone && !local(number)) insertKey(walker, index, number);
                });
            };
        /** 控制器就在它管的门外：钥匙在过门时才插，路过不插（钥匙可能是带去别的控制器的）。 */
        const local = (number: number) => controllers[number]!.gates.every(gate => model.doors.get(gate)?.parent === controllers[number]!.zone);
        /** 隔离钥匙通用；每次插一把选择一道门，同一控制器开另一任务层还要再插一把。 */
        const insertKey = (walker: Walker, index: number, number: number, dry = false, door?: string) => {
            const address = 'bulkhead-dc/' + number;
            const controller = controllers[number]!;
            const target = door ?? controller.gates.find(gate => !open.has(gate) && !unlocked.has(gate));
            if (!target || unlocked.has(target) || open.has(target)) return true;
            const mine = mineOf(walker, entry => !!entry.bulkhead).sort(
                (a, b) => Number(b.bulkhead!.controller === number) - Number(a.bulkhead!.controller === number)
            );
            const entry = mine[0];
            if (!entry) return false;
            if (dry) return true;
            const marker = model.bulkheadMarkers.find(candidate => candidate.address === address);
            const insertion = controller.zone ? insertDevice(entry, walker, controller.zone, marker?.point, address) : null;
            if (insertion === null) {
                missing.push({kind: 'bulkhead-key', target: address});
                return false;
            }
            record(entry.pair, 'use');
            unlocked.add(target);
            pulse(address, walker, insertion, true, false);
            doorChange(target, 'unlock', walker, insertion, true, 'controller');
            return true;
        };
        /** 攻略声明的补给搬运：在来源区拿起弹药 / 工具包（一人一包），带到目的区放下。 */
        const carryResources = (walker: Walker, carry: ResourceCarry, groupIndex: number, route: (to: Spot, final?: boolean) => boolean) => {
            const ids: string[] = [];
            for (const from of carry.from) {
                if (!route({zone: from})) return;
                if (walker.spot.zone !== from || walker.spot.door) continue;
                const index = walker.points.length - 1,
                    act = actAt(walker, index, 'collect', from, walker.points[index]!);
                walker.marks.push(index);
                carry.kinds.forEach((kind, order) => {
                    const id = `supply/${stepIndex}/${groupIndex}/${from}/${kind}`,
                        carrier = walker.players[(ids.length + order) % walker.players.length]!;
                    carries.set(id, {
                        id,
                        kind,
                        color: 'var(--ui-' + (kind === 'ammo' ? 'warn' : 'info') + ')',
                        carrier,
                        start: distanceAt(walker, index),
                        end: null,
                        to: null,
                        hide: []
                    });
                    usedItems.add(id);
                    act.loot.push(kind);
                    act.found.push(id);
                });
                ids.push(...carry.kinds.map(kind => `supply/${stepIndex}/${groupIndex}/${from}/${kind}`));
            }
            if (!route({zone: carry.to}) || walker.spot.zone !== carry.to) return;
            const index = walker.points.length - 1,
                drop = anchorOf(model, carry.to) ?? walker.points[index]!;
            for (const id of ids) {
                const plan = carries.get(id);
                if (plan && walker.players.includes(plan.carrier)) {
                    plan.end = distanceAt(walker, index);
                    plan.to = drop;
                    plan.endState = 'set-down';
                    settledItems.set(id, {id, kind: plan.kind, carrier: null, state: 'set-down'});
                }
            }
            const act = actAt(walker, index, 'set-down', carry.to, drop);
            act.carried = ids;
            walker.marks.push(index);
        };

        // 全队一起走目标序列；明确分队时，原地守点的队不动，目的地出现得最晚的队走序列，其余队直接去各自目的地。
        const trunkEnd = step.waypoints.at(-1)?.spot;
        const plannedGroups: PartyGroup[] = step.party?.length
            ? step.party
            : [{players: [...guidePlayers], to: trunkEnd ? zoneOfSpot(model, trunkEnd) : spots.get(1)!.zone, task: null}];
        const zoneAt = (point: Waypoint) => zoneOfSpot(model, point.spot);
        const limits = plannedGroups.map(() => 0);
        let trunkOwner = 0;
        if (plannedGroups.length === 1) limits[0] = step.waypoints.length;
        else {
            const stationary = (group: PartyGroup) => !group.carry && group.players.every(player => zoneOfSpot(model, spots.get(player)!) === group.to);
            let owner = -1,
                ownerAt = -2;
            const zones = step.waypoints.map(zoneAt);
            plannedGroups.forEach((group, index) => {
                if (stationary(group)) return;
                const last = zones.lastIndexOf(group.to);
                if (last > ownerAt) {
                    owner = index;
                    ownerAt = last;
                }
            });
            // 各队都已站在目的地，但序列离开又回到某队的目的地（例如查码组从操作台出去取码再回来）：那一队走序列，不能没人走。
            if (owner < 0)
                plannedGroups.forEach((group, index) => {
                    const last = zones.lastIndexOf(group.to);
                    if (last > 0 && last > ownerAt && zones.slice(0, last).some(zone => zone !== group.to)) {
                        owner = index;
                        ownerAt = last;
                    }
                });
            if (owner >= 0) limits[owner] = ownerAt >= 0 ? ownerAt + 1 : step.waypoints.length;
            trunkOwner = owner;
        }
        // 原生阶段（启动、取码、提交）由查码分工的队来做；没有分工时由走序列的队做，不按分队在数组里的先后。
        const coder = plannedGroups.findIndex(group => group.role === 'code');
        const operatorGroup = coder >= 0 ? coder : Math.max(0, trunkOwner);
        plannedGroups.forEach((group, groupIndex) => {
            // 同一队的队员上一步可能在不同地方（分头查过候选区）：各自从自己的位置出发，到第一个目的地后汇合。
            const starts = new Map<string, number[]>();
            for (const player of group.players) {
                const spot = spots.get(player)!,
                    point = positions.get(player)!,
                    key = spot.zone + '|' + (spot.door ?? '') + '|' + point.x + ',' + point.y;
                starts.set(key, [...(starts.get(key) ?? []), player]);
            }
            const trunk = step.waypoints.slice(0, limits[groupIndex]);
            // 回到走过的区域只为在那里的终端输指令（例如去反应堆终端输码再回守点）：只派一人去，其余人直接去这一步的目的地，
            // 也不从上一步各自的位置重走一遍这条路。路上有没走过的区域时（要开新门、清新区域）还是全队一起走。
            const detours = step.terminalZones.filter(zone => zone !== group.to);
            const detour =
                plannedGroups.length === 1 &&
                group.players.length > 1 &&
                detours.length > 0 &&
                trunk.every(point => point.kind === 'spot' && visited.has(zoneOfSpot(model, point.spot))) &&
                trunk.every(point => zoneData(zoneOfSpot(model, point.spot))?.dimension === zoneData(group.to)?.dimension) &&
                trunk.some(point => point.kind === 'spot' && detours.includes(zoneOfSpot(model, point.spot)));
            let buckets: {players: number[]; waypoints: Waypoint[]; typing?: boolean}[] = [...starts.values()].map(players => ({players, waypoints: trunk}));
            if (detour) {
                const hops = (player: number) => zoneWalk(model, zoneOfSpot(model, spots.get(player)!), detours[0]!).length || Infinity;
                const operator = [...group.players].sort((a, b) => hops(a) - hops(b) || a - b)[0]!;
                // 守的人先排：守点由他们来守，输码的人只做终端那一件事。
                buckets = [
                    ...buckets
                        .map(bucket => ({players: bucket.players.filter(player => player !== operator), waypoints: [] as Waypoint[]}))
                        .filter(bucket => bucket.players.length),
                    {players: [operator], waypoints: trunk, typing: true}
                ];
            }
            for (const {players, waypoints, typing} of buckets) {
                const spot = spots.get(players[0]!)!,
                    start = positions.get(players[0]!)!;
                const walker = newWalker(players, spot, start, step.optional, typing);
                const anchor = standPoint(model, spot);
                walker.atAnchor = !spot.door && !!anchor && Math.hypot(start.x - anchor.x, start.y - anchor.y) < EPSILON;
                walkers.push(walker);
                // 第一步从电梯落点出发：落在区域中间偏下的空位（不压住区域标题），集合，再出发。
                // 落地时的原生波次（elevator-land）：落地后先打完再出发。
                if (stepIndex === 0 && !spot.door && spot.zone === layout.start) {
                    const act = actAt(walker, 0, 'entry', spot.zone, openSpot(model, spot.zone) ?? start);
                    fire(
                        act,
                        wavesOf('elevator-land'),
                        spot.zone,
                        act.center,
                        stopRules.filter(rule => rule.trigger === 'elevator-land')
                    );
                }
                arrive(false)(spot.zone, walker, 0);
                let possible = step.optional;
                let interactedTerminal: string | undefined;
                const route = (to: Spot, final = false) => {
                    const from = zoneOfSpot(model, walker.spot),
                        target = zoneOfSpot(model, to);
                    const destination = zoneData(target),
                        here = zoneData(from);
                    if (destination && here && destination.dimension !== here.dimension) {
                        const flash = [...scheduledReturns.values()].find(entry => zoneData(entry.origin.zone)?.dimension === destination.dimension);
                        if (flash && flash.effect.effect.kind === 'warp') {
                            scheduledReturns.delete(flash.id);
                            const index = walker.points.length - 1,
                                wait = blankAct('warp-wait', index, from, walker.points[index]!, areaOf(from));
                            wait.wait = Math.max(0, flash.effect.effect.duration - 0.4);
                            wait.duration = waitSeconds(wait.wait);
                            walker.acts.push(wait);
                            teleport(walker, flash.warp, flash.id + '/return', flash.effect.effect.duration, flash.origin, flash.effect);
                            const act = walker.acts.at(-1)!;
                            applyNativeResults(act, warpDoors(flash.warp, flash.effect), act.zone, act.center);
                            return walkTo(model, walker, to, final, possible, gate(false), arrive(false));
                        }
                        const queued = [...scheduledWarps.values()].filter(
                            ({entry}) => zoneData(warpArrival(model, entry.warp)?.zone ?? '')?.dimension === destination.dimension
                        );
                        if (queued.length) {
                            for (const {entry} of queued) scheduledWarps.delete(entry.id);
                            runWarps(
                                walker,
                                queued.map(({entry}) => entry),
                                true,
                                Math.min(...queued.map(entry => entry.elapsed))
                            );
                            if (zoneData(zoneOfSpot(model, walker.spot))?.dimension === destination.dimension)
                                return walkTo(model, walker, to, final, possible, gate(false), arrive(false));
                        }
                        const candidates = nativeWarps.filter(
                            ({warp, effect, id}) =>
                                (!firedWarps.has(id) ||
                                    warp.on === 'portal' ||
                                    (['terminal-command', 'scan-done'].includes(warp.on) && effect?.sequenceGroup === null)) &&
                                conditionAllows(effect, warp.conditional) &&
                                (warp.from === null || warp.from === from) &&
                                warp.dimension === destination.dimension &&
                                (warp.on === 'portal' ||
                                    warp.on === 'scan-done' ||
                                    (warp.on === 'boss-death' && warp.from === from) ||
                                    (warp.on === 'terminal-command' &&
                                        effect?.command &&
                                        warp.from === from &&
                                        (!interactedTerminal || sourceZone(interactedTerminal) !== from || effect.source === interactedTerminal)) ||
                                    (effect?.source.startsWith('objective/') && effect.objectiveType !== 'GatherSmallItems'))
                        );
                        const first = candidates[0];
                        const triggered = first
                            ? nativeWarps.filter(
                                  entry =>
                                      entry.id === first.id ||
                                      (entry.warp.from === first.warp.from &&
                                          entry.warp.on === first.warp.on &&
                                          entry.effect?.source === first.effect?.source &&
                                          entry.effect?.sequenceGroup === first.effect?.sequenceGroup &&
                                          entry.warp.sources[0]?.kind === 'datablock' &&
                                          first.warp.sources[0]?.kind === 'datablock' &&
                                          entry.warp.sources[0].block === first.warp.sources[0].block &&
                                          entry.warp.sources[0].id === first.warp.sources[0].id &&
                                          entry.warp.sources[0].field.replace(/(?:EventsOnScanDone|CommandEvents)\[\d+\]$/, '') ===
                                              first.warp.sources[0].field.replace(/(?:EventsOnScanDone|CommandEvents)\[\d+\]$/, ''))
                              )
                            : [];
                        if (first && (first.warp.on === 'portal' || first.warp.on === 'scan-done')) {
                            const scan = actAt(walker, walker.points.length - 1, 'scan', from, walker.points.at(-1)!);
                            scan.scan = {shapes: [], alarm: false};
                        }
                        if (first?.warp.on === 'terminal-command') {
                            const act = actAt(
                                walker,
                                walker.points.length - 1,
                                'terminal',
                                from,
                                terminalPoint(from, first.effect!.source) ?? walker.points.at(-1)!
                            );
                            act.commands = true;
                        }
                        if (triggered.length)
                            runWarps(
                                walker,
                                triggered,
                                first?.warp.on === 'portal' ||
                                    (!!first && ['terminal-command', 'scan-done'].includes(first.warp.on) && first.effect?.sequenceGroup === null)
                            );
                        // 闪回事件已实际访问过唯一区域；不要再把该路标当作第二次传送。
                        if (
                            zoneData(walker.spot.zone)?.dimension !== destination.dimension &&
                            triggered.some(entry => entry.warp.dimension === destination.dimension)
                        )
                            return true;
                    }
                    return walkTo(model, walker, to, final, possible, gate(false), arrive(false));
                };
                // 原生动作的接收位置也是执行计划的一部分。读码和提交分处两区时，
                // 操作队沿已放行门路去真实接收者；不把未执行的提交欠到下一步。
                const nativeReceiver = () => {
                    const sequence = step.sequence,
                        input = sequence?.actions?.[sequenceCursor];
                    if (!sequence || !input) return null;
                    const target = 'objective/' + sequence.objective,
                        native = layout.objectiveRounds?.find(entry => entry.target === target),
                        round = native?.rounds[input.round - 1];
                    if (native?.type === 'CorruptedTerminalUplink' && binding?.target === target)
                        return input.phase === 'code' ? binding.receiver.zone : binding.sender.zone;
                    if (native && ['TerminalUplink', 'CorruptedTerminalUplink'].includes(native.type)) {
                        const candidates = objectiveChips.filter(chip => chip.objectiveKind === 'terminal' && layout.items[chip.itemIndex!]!.target === target);
                        const declared = [
                            ...new Set(step.waypoints.map(point => zoneOfSpot(model, point.spot)).filter(zone => candidates.some(chip => chip.zone === zone)))
                        ];
                        return round && declared.length === 1 ? declared[0]! : null;
                    }
                    const chip = objectiveChips.find(chip => chip.objectiveKind === 'reactor' && layout.items[chip.itemIndex!]!.target === target);
                    return round && chip ? (input.phase === 'code' ? (round.codeZone ?? chip.zone) : chip.zone) : null;
                };
                const operator = players.includes(plannedGroups[operatorGroup]!.players[0]!);
                if (operator && step.sequence?.actions?.[sequenceCursor]?.phase === 'start') {
                    const receiver = nativeReceiver();
                    if (receiver) route({zone: receiver});
                }
                for (const [waypointIndex, point] of waypoints.entries()) {
                    const lastWarp = [...walker.acts].reverse().find(act => act.warp)?.warp,
                        currentDimension = zoneData(walker.spot.zone)?.dimension;
                    // 操作终端后的重复来源路标不是回程：后面仍要访问新维度时，保持原生传送的落点。
                    if (
                        lastWarp?.from === zoneOfSpot(model, point.spot) &&
                        zoneData(lastWarp.from)?.dimension !== currentDimension &&
                        waypoints.slice(waypointIndex + 1).some(next => zoneData(zoneOfSpot(model, next.spot))?.dimension === currentDimension)
                    )
                        continue;
                    // 走到列出的目的地本身就是折回的理由；每次随机查找只有一个目的地。
                    route(point.spot);
                    walker.marks.push(walker.points.length - 1);
                    // 在门前有开门物品就交出去；暂时开不了、只读门前提示时停下。
                    const door = point.spot.door;
                    if (door && walker.spot.door === door) {
                        approach(door, walker, walker.points.length - 1);
                        if (gate(true)(door, walker, 0)) gate(false)(door, walker, walker.points.length - 1);
                    }
                    if (point.terminal) {
                        if (zoneOfSpot(model, walker.spot) !== zoneOfSpot(model, point.spot)) {
                            unreached.push({target: point.terminal, reason: '尚未到达该互动所在维度或区域，不能在别处演示它'});
                            continue;
                        }
                        interactedTerminal = point.terminal;
                        walker.terminal = point.terminal;
                        const zone = zoneOfSpot(model, walker.spot),
                            index = walker.points.length - 1;
                        typed.add(zone);
                        objectiveAt(walker, index, zone, true);
                        const act = actAt(walker, index, 'terminal', zone, terminalPoint(zone, point.terminal) ?? walker.points.at(-1)!);
                        act.commands = step.commands;
                        execute(walker, index, zone, false);
                        if (step.verify) {
                            if (!act.nativeRound) act.verify = !step.sequence?.actions;
                            verifyAt(walker, index);
                        }
                    } else stop(walker, false);
                }
                if (operator)
                    while (sequenceCursor < (step.sequence?.actions?.length ?? 0)) {
                        const receiver = nativeReceiver(),
                            beforeCursor = sequenceCursor;
                        if (!receiver || !route({zone: receiver})) break;
                        phaseAt(walker, walker.points.length - 1, zoneOfSpot(model, walker.spot));
                        if (sequenceCursor === beforeCursor) break;
                    }
                if (group.carry) carryResources(walker, group.carry, groupIndex, route);
                // 已经站在这个区域的某扇门前（守门、读门上提示）就留在门前，不走回区域里。
                // 最后一步还要去撤离区：路过目的地不停，走进撤离区一直走到撤离点。
                const extraction = step.final && !step.optional ? layout.extraction?.zone : undefined;
                const lastWarp = [...walker.acts].reverse().find(act => act.warp)?.warp;
                const transported = lastWarp?.from === group.to && zoneData(group.to)?.dimension !== zoneData(walker.spot.zone)?.dimension;
                const resume = step.resume?.find(entry => entry.player === players[0]);
                if (resume) {
                    if (route(resume.spot, true) && walker.spot.zone === resume.spot.zone && walker.spot.door === resume.spot.door) {
                        walker.points.push(resume.point);
                        walker.possible.push(possible);
                        walker.draw.push(true);
                        walker.atAnchor = true;
                    }
                } else {
                    const declaredDoor = step.waypoints.at(-1)?.spot.door;
                    if (!transported && !(walker.spot.door && walker.spot.door === declaredDoor && zoneOfSpot(model, walker.spot) === group.to))
                        route({zone: group.to}, !extraction);
                    stop(walker, true, extraction);
                }
                if (extraction) {
                    route({zone: extraction});
                    // 撤离点：撤离区中间偏下没有图标和文字的空位，队伍真的走到那里。
                    const point = openSpot(model, extraction) ?? model.points.get(extraction);
                    const unfinishedReactor = (layout.objectiveRounds ?? []).some(
                        native =>
                            native.type.startsWith('Reactor') &&
                            !completed.has(native.target) &&
                            (native.target === 'objective/main' ||
                                reactors.has(native.target) ||
                                steps.some(
                                    step =>
                                        !step.optional &&
                                        (step.sequence?.objective === native.target.replace('objective/', '') || step.objectives.includes(native.target))
                                ))
                    );
                    if (unfinishedReactor) unreached.push({target: extraction, reason: '反应堆原生轮次尚未全部完成，不能确认撤离或通关'});
                    if (
                        !unfinishedReactor &&
                        !failedRequiredSequence &&
                        (!step.sequence?.actions || sequenceCursor === step.sequence.actions.length) &&
                        point &&
                        zoneOfSpot(model, walker.spot) === extraction &&
                        (layout.extraction?.kind !== 'world-scan' || winningScans.has(extraction))
                    ) {
                        walker.points.push(point);
                        walker.possible.push(possible);
                        walker.draw.push(true);
                        walker.atAnchor = true;
                        const index = walker.points.length - 1;
                        walker.marks.push(index);
                        // 带出去的任务大件在撤离点交出。
                        for (const entry of mineOf(walker, item => item.kind === 'objective-item')) use(entry, walker, index, point, 'delivered');
                        // 撤离扫描（ChainedPuzzleAtExit）与撤离时的波次：还在刷的实例、撤离扫描中的原生波次、完成任务后还没出现过的波次。
                        const act = actAt(walker, index, 'extract', extraction, point),
                            exit = layout.extraction?.kind === 'world-scan' ? undefined : scanOn('objective-exit-scan');
                        if (exit) act.scan = {shapes: [], alarm: !!exit.alarm};
                        if (active.length) {
                            act.spawns = spawnsOf(active, extraction, point);
                            act.enemies = activeEnemies();
                            act.waves.push(...active.map(instance => instance.id));
                        }
                        const pending = waveRules.filter(
                            rule => rule.trigger === 'objective-complete' && completed.has(rule.source) && !completionFired.has(rule.source)
                        );
                        for (const rule of pending) completionFired.add(rule.source);
                        fire(
                            act,
                            [
                                ...(layout.extraction?.kind === 'world-scan'
                                    ? []
                                    : wavesOf('exit-scan').filter(rule => rule.source === 'objective/main' || completed.has(rule.source))),
                                ...pending
                            ],
                            extraction,
                            point
                        );
                        if (exit?.alarm && !act.spawns.length) act.spawns = entrySpawns(extraction, point);
                    }
                    if (!walker.acts.some(act => act.kind === 'extract'))
                        unreached.push({
                            target: extraction,
                            reason:
                                layout.extraction?.kind === 'world-scan' && !winningScans.has(extraction)
                                    ? '尚未完成触发胜利的原生扫描，不能确认通关结果'
                                    : '未到达原生撤离位置，不能确认撤离扫描和通关结果'
                        });
                }
                // 只确认路线明确指定且实际到达的终点。轨迹存在、警报仍在响、停在锁门前都不算到达。
                const doorDestination = !!walker.spot.door && step.waypoints.at(-1)?.spot.door === walker.spot.door;
                const stationary = players.every(player => origins.find(origin => origin.player === player)?.spot.zone === group.to);
                // 队伍本来就站在这个区域的某扇门前（上一步停在门前），这一步不走动：照样是驻留，不是没走到。
                if (
                    !step.resume &&
                    !extraction &&
                    !transported &&
                    (!walker.spot.door || doorDestination || stationary) &&
                    zoneOfSpot(model, walker.spot) === group.to
                ) {
                    const index = walker.points.length - 1;
                    const act = actAt(walker, index, stationary ? 'stay' : 'arrive', group.to, walker.points[index]!);
                    act.destination = group.to;
                    if (doorDestination) act.door = walker.spot.door;
                    const carried = mineOf(walker, entry => entry.kind === 'objective-item' || entry.kind === 'ammo' || entry.kind === 'tool');
                    if (carried.length) {
                        const carry = actAt(walker, index, 'carry', group.to, walker.points[index]!);
                        carry.carried = carried.map(entry => entry.id);
                    }
                } else if (!step.resume && !extraction && !transported)
                    unreached.push({
                        target: group.to,
                        reason: walker.spot.door ? '停在门前，未到达路线指定的区域内操作位置' : '尚未到达路线指定的区域，不能确认到达或驻留'
                    });
                for (const player of players) {
                    spots.set(player, walker.spot);
                    positions.set(player, walker.points.at(-1)!);
                }
            }
        });
        if (step.sequence?.actions && sequenceCursor < step.sequence.actions.length && !step.optional) failedRequiredSequence = true;
        if (step.sequence?.actions && sequenceCursor < step.sequence.actions.length)
            unreached.push({
                target: 'objective/' + step.sequence.objective,
                reason: layout.objectiveRounds?.some(
                    entry => entry.target === 'objective/' + step.sequence?.objective && entry.type === 'CorruptedTerminalUplink'
                )
                    ? (uplinkGap ?? (binding ? '未到达本代配对终端或缺少上行前置，取码与验证保持未完成' : '缺少当前生成的上行实例选择或原生实例配对'))
                    : '原生轮次阶段未满足前置或未到达对应设备、代码终端，不能在别处执行'
            });
        for (const identity of step.sequence?.operations ?? [])
            if (!walkers.some(walker => walker.acts.some(act => act.operations?.includes(identity)))) {
                const native = nativeEffects.get(identity);
                const count =
                    native &&
                    generators.filter(generator => generator.target === native.source).reduce((sum, generator) => sum + (filled.get(generator.item) ?? 0), 0);
                if (native?.on === 'generator-cell' && typeof native.cell === 'number' && count !== undefined && count >= native.cell) continue;
                unreached.push({target: identity, reason: '路线没有执行这条原生操作；静态布局不包含本局实际到达位置及前置触发状态'});
            }
        for (const command of step.commandList)
            if (!executed.has(command) && !walkers.some(walker => walker.acts.some(act => act.commandResults?.some(result => result.text === command.text))))
                unreached.push({
                    target: command.text,
                    reason:
                        command.problem ??
                        (step.sequence?.actions &&
                        ['UPLINK_CONFIRM', 'UPLINK_VERIFY'].includes(command.verb) &&
                        layout.objectiveRounds?.some(
                            entry => entry.target === 'objective/' + step.sequence?.objective && entry.type === 'CorruptedTerminalUplink'
                        )
                            ? (uplinkGap ?? (binding ? '未在本代配对终端执行对应上行阶段，不能确认跨终端命令' : '缺少当前生成的上行实例选择或原生实例配对'))
                            : '未在本步到达可核对的输入终端，或原生操作及其前提尚未确认')
                });
        // 反应堆这一轮的波次：分头时在别处守点的那一队也在打——同一波敌人按各自的刷怪规则朝守点来。
        const round = walkers.flatMap(walker => walker.acts).find(act => act.round && act.waves.length);
        if (round)
            for (const walker of walkers)
                if (!walker.acts.some(act => act.round))
                    for (const act of walker.acts) {
                        if (act.kind !== 'hold' || act.spawns.length) continue;
                        const rules = round.waves.flatMap(id => waveRules.filter(rule => rule.id === id));
                        act.spawns = spawnsOf(rules.length ? rules : [{spawn: null}], act.zone, act.center);
                        act.enemies = [...round.enemies];
                        act.waves = [...round.waves];
                    }

        const seen = new Set<string>(),
            unique: MapPath[] = [];
        for (const line of walkers.flatMap(splitLines)) {
            const key = (line.possible ? '?' : '') + line.points.map(point => point.x.toFixed(1) + ',' + point.y.toFixed(1)).join(' ');
            if (!seen.has(key)) {
                seen.add(key);
                unique.push(line);
            }
        }
        const lines = separateLanes(unique);
        const tracks = guidePlayers.map(player => {
            const walker = walkers.find(entry => entry.players.includes(player));
            const base = walker ? walker.points : [positions.get(player)!];
            const points = base.map(point => add(point, slotOffset(player)));
            return {player, points, lengths: pathLengths(points)};
        });
        const groupsOut = plannedGroups.map(group => ({...group, anchor: positions.get(group.players[0]!)!}));
        const stepPairs: StepPair[] = [...events].map(([id, entry]) => ({pair: pairs.find(pair => pairId(pair) === id)!, ...entry}));
        // 动作按折线上的位置排好；跃迁是一次「消失—出现」，跳过的那段折线不走。
        /** 一段路 [from,to]（距离）中间有没有跃迁跳过的那段。 */
        const warped = (walker: Walker, lengths: number[], from: number, to: number) =>
            walker.jumps.some(jump => lengths[jump]! > from && lengths[jump - 1]! < to);
        const startOf = (act: RawAct, lengths: number[]) => act.distance ?? lengths[act.index]!;
        // 没有来怪方向的波次提示不是交火，也不单独证明这一区应当潜行。
        const fighting = (act: RawAct) =>
            (act.kind === 'hold' && act.spawns.length > 0) ||
            act.kind === 'blood' ||
            (act.kind === 'clear' && !act.quiet) ||
            act.kind === 'alarm' ||
            act.spawns.length > 0 ||
            act.chased.length > 0 ||
            !!act.burst;
        /** 休眠敌群：只有明确的潜行打法且这一趟没有交火才演示潜行（中间有别的动作时在那里断开）；
         *  有交火（守点开火、血门、清怪、警报追兵、事件波次）时不潜行，休眠的敌人照样画在原地，不当作被打掉。 */
        const sneaks = (walker: Walker, raw: RawAct[], lengths: number[]): RawAct[] => {
            const result: RawAct[] = [],
                seen = new Map<string, [number, number][]>();
            for (const visit of walker.quiet) {
                const bounds = model.byAddress.get(visit.zone);
                if (!bounds) continue;
                const [entered, end] = spanInside(walker.points, lengths, visit.index, bounds);
                // 跃迁跳过的那段路不算走进这个区域：潜行从落点开始。
                const start = walker.jumps.reduce(
                    (at, jump) => (lengths[jump]! > at && lengths[jump - 1]! < end ? Math.min(end, lengths[jump]!) : at),
                    entered
                );
                // 同一趟在同一个区域里又走到一次（停下做事后接着走）：和已经排过的潜行段重叠就不再排一遍。
                const spans = seen.get(visit.zone) ?? [];
                if (spans.some(([from, to]) => from < end - EPSILON && to > start + EPSILON)) continue;
                spans.push([start, end]);
                seen.set(visit.zone, spans);
                const inside = raw.filter(act => {
                    const from = startOf(act, lengths),
                        to = from + (act.length ?? 0);
                    return to >= start - EPSILON && from <= end + EPSILON;
                });
                const area = areaOf(visit.zone);
                const marks = [...model.chips, ...model.mechanisms].filter(entry => entry.zone === visit.zone).map(entry => entry.point);
                const path = walker.points.filter((_, index) => lengths[index]! >= start && lengths[index]! <= end);
                const groups = layout.zones.find(zone => zone.address === visit.zone)?.enemies.filter(group => SLEEPING_GROUPS.has(group.group)) ?? [];
                const sleepers = sleeperSpots(area, path.length ? path : [walker.points[visit.index]!], marks, sleeperCount(groups));
                /** 把这个区域的休眠敌人挂到一个动作上（已经挂着别的区域的就一起画，不丢掉）。 */
                const attach = (act: RawAct) => {
                    act.sleepers = [...act.sleepers, ...sleepers];
                    act.sleeping = [...new Set([...act.sleeping, ...visit.kinds])];
                };
                const combat = inside.find(act => fighting(act) && act.zone === visit.zone) ?? inside.find(fighting);
                if (combat) {
                    // 交火时休眠的敌人照样在：画在它们的位置上（不追、不倒下）。
                    attach(combat);
                    continue;
                }
                const plan = zonePlans.find(entry => entry.zone === visit.zone);
                const sneakPlanned = !!plan && !plan.pending && plan.approach.includes('sneak');
                if (!sneakPlanned) {
                    // 缺打法或尚未裁定时只保留休眠敌人，不制造潜行行动或清怪结论。
                    const host = inside.find(act => act.zone === visit.zone);
                    if (host) attach(host);
                    continue;
                }
                const cuts = [
                    ...new Set([
                        start,
                        ...inside
                            .filter(act => act.kind !== 'threat' && act.kind !== 'supply' && actSeconds(act) > 0)
                            .map(act => startOf(act, lengths))
                            .filter(at => at > start && at < end),
                        end
                    ])
                ].sort((a, b) => a - b);
                let made = false;
                for (let at = 0; at + 1 < cuts.length; at++) {
                    const from = cuts[at]!,
                        to = cuts[at + 1]!;
                    if (to - from < 24 || warped(walker, lengths, from, to)) continue;
                    const act = blankAct('sneak', visit.index, visit.zone, pointAt(walker.points, lengths, from), area);
                    act.distance = from;
                    act.length = to - from;
                    attach(act);
                    result.push(act);
                    made = true;
                }
                // 路太短、潜行段放不下：休眠的敌人挂在这一趟在这个区域的第一个动作上，或者原地停一下潜行。
                if (!made) {
                    const host =
                        inside.find(act => act.kind !== 'threat' && act.kind !== 'supply' && actSeconds(act) > 0 && act.zone === visit.zone) ??
                        inside.find(act => act.kind !== 'threat' && act.kind !== 'supply' && actSeconds(act) > 0);
                    if (host) attach(host);
                    else {
                        const act = blankAct('sneak', visit.index, visit.zone, pointAt(walker.points, lengths, start), area);
                        act.distance = start;
                        act.length = Math.max(0, end - start);
                        attach(act);
                        result.push(act);
                    }
                }
            }
            return result;
        };
        /** 持续的警报：从拉响（或这一步出发、走进区域）起到警报停下为止，队伍一路边走边打——路上是 alarm 段，
         *  在途中做的事（搜找、终端、清怪……）照做，敌人照样追来（chased）。 */
        const alarmRuns = (walker: Walker, raw: RawAct[], lengths: number[]): RawAct[] => {
            const result: RawAct[] = [],
                last = walker.points.length - 1;
            walker.alarmed.forEach((visit, order) => {
                const next = walker.alarmed[order + 1]?.index ?? Infinity,
                    calm = Math.min(Infinity, ...walker.calm.filter(index => index >= visit.index));
                const leave = Math.min(last, next, calm);
                const start = visit.from ? walker.acts.indexOf(visit.from) : -1;
                const during = raw.filter(
                    act =>
                        (act.index > visit.index || (act.index === visit.index && walker.acts.indexOf(act) >= start)) && act.index < next && act.index <= calm
                );
                for (const act of during) {
                    // 自己有来怪的动作（警报扫描、守点……）照演自己的那一波，只记下警报还在刷（队伍头上的状态牌不断）。
                    if (['warp', 'gap', 'threat', 'supply', 'sneak', 'alarm'].includes(act.kind) || actSeconds(act) <= 0) continue;
                    act.chased = visit.spawns;
                    act.openZones = [...new Set([...(act.openZones ?? []), ...visit.openZones])];
                    if (!act.enemies.length) act.enemies = [...visit.enemies];
                    // 打首领（坦克、母体……）要站定集火，不在边走边打里一带而过。
                    if (
                        ['search', 'collect', 'hold', 'ambush'].includes(act.kind) ||
                        (act.kind === 'clear' && !act.bosses.length) ||
                        (act.kind === 'terminal' && !act.alarmOff)
                    )
                        act.concurrent = true;
                    for (const id of visit.waves) if (!act.waves.includes(id)) act.waves.push(id);
                }
                // 明确目的地、拾取与终端都是一段行走的边界；去做事再返回不混成一段无目的的往返。
                const cuts = [
                    ...new Set([visit.index, ...walker.marks, ...during.map(act => act.index), leave].filter(index => index >= visit.index && index <= leave))
                ].sort((a, b) => a - b);
                for (let at = 0; at + 1 < cuts.length; at++) {
                    const from = cuts[at]!,
                        to = cuts[at + 1]!,
                        length = lengths[to]! - lengths[from]!;
                    if (length < 12 || warped(walker, lengths, lengths[from]!, lengths[to]!)) continue;
                    const act = blankAct('alarm', from, visit.zone, walker.points[from]!, areaOf(visit.zone));
                    act.length = length;
                    act.spawns = visit.spawns;
                    act.enemies = [...visit.enemies];
                    act.waves = [...visit.waves];
                    // 敌人追着队伍走：开通空间是拉响警报时已开的区域，加上这一步到这段路为止队伍走过的区域。
                    const dimension = model.byAddress.get(visit.zone)?.zone.dimension;
                    const passed = walker.points
                        .slice(0, to + 1)
                        .flatMap(point =>
                            model.zones
                                .filter(
                                    frame =>
                                        frame.zone.dimension === dimension &&
                                        point.x >= frame.x - EPSILON &&
                                        point.x <= frame.x + frame.width + EPSILON &&
                                        point.y >= frame.y - EPSILON &&
                                        point.y <= frame.y + frame.height + EPSILON
                                )
                                .map(frame => frame.zone.address)
                        );
                    act.openZones = [...new Set([visit.zone, ...visit.openZones, ...(visit.from?.openZones ?? []), ...passed])];
                    result.push(act);
                }
            });
            return result;
        };
        const acts = walkers.flatMap(walker => {
            const lengths = pathLengths(walker.points);
            const raw = [...walker.acts];
            // 事件拉起的不停刷波次：从拉起的那一刻（任务完成、终端指令……）起就是持续的警报，之后一路边走边打（门警报在开门扫描时已经记下）；
            // 停波事件停下全部波次的那一刻警报停。
            for (const act of walker.acts) if (calmed.has(act)) walker.calm.push(act.index);
            for (const act of walker.acts)
                if (act.unending && !walker.alarmed.some(visit => visit.index === act.index && act.waves.every(id => visit.waves.includes(id))))
                    walker.alarmed.push({
                        index: act.index,
                        zone: act.zone,
                        spawns: act.spawns,
                        enemies: [...act.enemies],
                        waves: [...act.waves],
                        openZones: act.openZones ?? accessibleZones(act.zone),
                        from: act
                    });
            walker.alarmed.sort((a, b) => a.index - b.index);
            raw.push(...alarmRuns(walker, raw, lengths));
            raw.push(...sneaks(walker, raw, lengths));
            return raw
                .map(
                    ({index, length, distance, duration, ...act}): Act =>
                        guideAction(act.kind, {
                            ...act,
                            players: walker.players,
                            at: distance ?? lengths[index]!,
                            seconds: duration ?? actSeconds(act),
                            jump: act.kind === 'warp' || act.kind === 'gap' ? lengths[index + 1]! - lengths[index]! : (length ?? 0)
                        })
                )
                .sort((a, b) => a.at - b.at);
        });
        const gaps = [...new Set(walkers.flatMap(walker => [...walker.gaps.values()]))].flatMap(door => {
            const placed = model.doors.get(door),
                zone = placed && model.byAddress.get(placed.zone)?.zone.zone;
            return placed && zone !== undefined ? [{door, point: placed.point, zone}] : [];
        });
        const motion: GuideScene = {
            key: 'step-' + stepIndex,
            space: sceneSpace,
            tracks,
            origins,
            groups: groupsOut,
            lines,
            carries: [...carries.values()],
            pulses,
            doorChanges,
            acts,
            gaps,
            length: Math.max(0, ...tracks.map(track => track.lengths.at(-1)!)),
            pairs: stepPairs,
            zones: [...zones],
            blocked,
            missing,
            before,
            insertions,
            unreached,
            revisits: walkers.reduce((sum, walker) => sum + countRevisits(walker), 0)
        };
        const walkingLength = () =>
            Math.max(
                0,
                ...tracks.map(
                    track =>
                        track.lengths.at(-1)! -
                        acts.filter(act => act.kind === 'warp' && act.players.includes(track.player)).reduce((sum, act) => sum + act.jump, 0)
                )
            );
        // DimensionWarpTeam 广播到全队；分队留守的人也随原生事件离开，不能只传送触发它的一队。
        for (const event of [...acts].filter(
            act => act.kind === 'warp' && act.warp && !act.warp.id.endsWith('/return') && act.players.length < guidePlayers.length
        )) {
            const participants = [event];
            for (const player of guidePlayers.filter(player => !event.players.includes(player))) {
                const track = tracks.find(track => track.player === player)!,
                    offset = slotOffset(player),
                    end = track.points.at(-1)!;
                const from = spots.get(player)!.zone,
                    center = {x: end.x - offset.x, y: end.y - offset.y},
                    destination = event.to!,
                    to = add(destination, offset);
                const at = track.lengths.at(-1)!,
                    jump = Math.hypot(to.x - end.x, to.y - end.y);
                track.points.push(to);
                track.lengths.push(at + jump);
                const act: Act = {...event, players: [player], at, jump, zone: from, center, area: areaOf(from), warp: {...event.warp!, from}};
                acts.push(act);
                participants.push(act);
                spots.set(player, {zone: event.warp!.to});
                positions.set(player, destination);
            }
            motion.length = walkingLength();
            // 合流时还会追加等待动作；临时编排不能占用正式场景的缓存。
            const timeline = buildTimeline({...motion, acts: [...acts]});
            const starts = participants.flatMap(act =>
                act.players.map(player => ({
                    act,
                    player,
                    start: timeline.lanes
                        .find(lane => lane.player === player)!
                        .phases.find(phase => Math.abs(phase.at - act.at) < EPSILON && Math.abs(phase.jump - act.jump) < EPSILON)!.start
                }))
            );
            const together = Math.max(...starts.map(entry => entry.start));
            for (const act of participants) {
                const start = starts.find(entry => entry.act === act)!.start;
                if (together - start <= EPSILON) continue;
                const wait: Act = {
                    ...act,
                    kind: 'warp-wait',
                    block: 'move.wait',
                    jump: 0,
                    to: null,
                    warp: undefined,
                    seconds: together - start,
                    waitForTeam: event.warp!.id
                };
                acts.splice(acts.indexOf(act), 0, wait);
            }
            for (const group of motion.groups) group.anchor = positions.get(group.players[0]!)!;
        }
        // 传送距离不算步行路程，也不能因维度画得更远就加快队员的走路速度。
        motion.length = walkingLength();
        return motion;
    });
    // 从没用上的东西不跟着队员走，也不写进步骤，一直留在原处：只显示路线真正要用的东西。
    // 每一步开始前被拿走了什么、拿起时哪些图标在原处消失，都只按用上的那些算。
    // 电池按这条路线实际插进的门：插到别的门（不是攻略配对的那扇）时不再带着那扇门的编号与配色，也不算那个配对的拿起与用掉。
    const insertedAt = new Map(motions.flatMap(motion => motion.insertions.map(entry => [entry.cell, entry.door] as const)));
    const rerouted = new Set(cells.filter(cell => cell.pair && insertedAt.has(cell.id) && insertedAt.get(cell.id) !== cell.pair.door).map(cell => cell.id));
    const reroutedPairs = new Set(cells.filter(cell => rerouted.has(cell.id)).map(cell => pairId(cell.pair!)));
    const usedPairs = new Set(motions.flatMap(motion => motion.pairs.filter(entry => entry.use).map(entry => pairId(entry.pair))));
    const taken = new Map<number, number>(),
        takenByZone = new Map<string, number>(),
        takenKeys = new Set<number>();
    const real = pickups.filter(pickup => usedItems.has(pickup.id));
    // 大件的去处：整条路线上它最后一次交出的地方（插进装置、发电机，撤离点交付，或放下）。
    const goals = new Map<string, CarryGoal>();
    for (const motion of motions)
        for (const carry of motion.carries) {
            if (!bigCarry(carry) || carry.end === null || !carry.to || !carry.endState || !carry.toZone) continue;
            const receiver = carry.receiver ? model.chips.find(chip => chip.address === carry.receiver) : undefined,
                item = receiver?.itemIndex === undefined ? undefined : layout.items[receiver.itemIndex];
            goals.set(carry.id, {
                point: carry.to,
                zone: receiver?.zone ?? carry.toZone,
                zoneNumber: model.byAddress.get(receiver?.zone ?? carry.toZone)?.zone.zone ?? null,
                kind:
                    carry.endState === 'delivered'
                        ? 'extraction'
                        : carry.endState === 'set-down'
                          ? 'drop'
                          : receiver?.generatorIndex !== undefined || item?.objectiveKind?.startsWith('generator')
                            ? 'generator'
                            : 'device',
                ...(item?.objectiveKind ? {objectiveKind: item.objectiveKind} : {}),
                ...(receiver?.generatorIndex !== undefined ? {generator: receiver.generatorIndex} : {})
            });
        }
    for (const motion of motions)
        for (const carry of motion.carries) {
            const goal = goals.get(carry.id);
            if (goal) carry.goal = goal;
        }
    motions.forEach((motion, index) => {
        motion.before.taken = Object.fromEntries(taken);
        motion.before.takenByZone = Object.fromEntries(takenByZone);
        motion.before.bulkheadKeys = [...takenKeys];
        motion.before.carried = motion.before.carried.filter(entry => usedItems.has(entry.id));
        motion.carries = motion.carries.filter(carry => usedItems.has(carry.id));
        for (const carry of motion.carries)
            if (carry.kind === 'power-cell' && carry.origin) {
                const index = Number(/^cell\/(\d+)\//.exec(carry.id)?.[1]);
                if (layout.items[index] && plannedPerZone(layout.items[index]!) === 1 && !carry.hide.includes(carry.origin.address))
                    carry.hide.push(carry.origin.address);
            }
        for (const carry of motion.carries)
            if (rerouted.has(carry.id)) {
                carry.pair = undefined;
                carry.color = 'var(--ui-info)';
            }
        for (const pickup of real.filter(entry => entry.step === index)) {
            const hide: string[] = [];
            if (pickup.bulkhead !== undefined) {
                takenKeys.add(pickup.bulkhead);
                hide.push(...model.bulkheadMarkers.filter(marker => marker.kind === 'key' && marker.index === pickup.bulkhead).map(marker => marker.address));
            }
            for (const item of pickup.items) {
                const count = pickup.whole ? layout.items[item]!.count : (taken.get(item) ?? 0) + (pickup.count ?? 1);
                taken.set(item, count);
                const zone = motion.acts.find(act => act.found.includes(pickup.id))?.zone;
                if (zone) {
                    const key = item + '|' + zone,
                        local = (takenByZone.get(key) ?? 0) + (pickup.count ?? 1);
                    takenByZone.set(key, local);
                    const chips = model.chips.filter(chip => chip.itemIndex === item && chip.zone === zone && !chip.objectiveKind);
                    for (const chip of chips)
                        if ((local >= chip.guaranteed && chip.certain) || local >= plannedPerZone(layout.items[item]!)) hide.push(chip.address);
                }
                if (count >= layout.items[item]!.count) hide.push(...chipsOf([item]));
            }
            const carry = motion.carries.find(entry => entry.id === pickup.id);
            if (carry) carry.hide.push(...hide);
        }
        // 搜找只为用得上的东西：没用上的不算找到，什么也没找到、没收集也没东西可捡的就不停。
        motion.acts = motion.acts.filter(act => {
            if (act.kind !== 'search') return true;
            act.found = act.found.filter(id => usedItems.has(id));
            if (act.found.length || act.gathered.length) return true;
            if (!act.loot.length) return false;
            act.kind = steps[index]!.optional || clearLooted.has(index + '|' + act.zone) ? 'collect' : 'supply';
            act.seconds = actSeconds(act);
            act.primitive = primitivesOf(act)[0];
            return true;
        });
        motion.acts = motion.acts.map(prepareGuideAct);
        motion.pairs = motion.pairs
            .filter(entry => usedPairs.has(pairId(entry.pair)) && !(reroutedPairs.has(pairId(entry.pair)) && entry.pair.kind === 'power-cell'))
            .sort((a, b) => Number(b.pickup) - Number(a.pickup) || a.pair.kind.localeCompare(b.pair.kind) || a.pair.number - b.pair.number);
    });
    return motions;
}
