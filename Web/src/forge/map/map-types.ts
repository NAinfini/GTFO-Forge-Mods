import type {JsonValue} from '../contracts.ts';
import type {GlobalLightOverride} from './map-global-light.ts';
/** 一对对上的空洞口：`a` 按房间 id、洞口 id 排在 `b` 前面，`id` 由这一对推出（`roomLinkId`）。 */
export interface MapRoomLink {
    id: string;
    a: {roomId: string; doorwayId: string};
    b: {roomId: string; doorwayId: string};
    kind: 'none' | 'weak';
    plugPrefab?: string;
}

// Native DataBlocks contain game-defined JSON fields; boundary validators own their schema.
export type NativeBlock = Record<string, JsonValue>;
export interface MapDoor {
    id: string;
    name: string;
    sealed: boolean;
    keyRequired: boolean;
    keyId: string | null;
    power: {cellCount: number; candidateZoneIds: string[]} | null;
    /** 锁死时门上的提示：不写就是原版最常用的那句；`terminal` 写明解锁终端所在的区域；`custom` 保存作者的文字资源。 */
    lockText?: MapDoorLockText;
    locks?: import('./map-door-locks.ts').MapDoorLocks;
}
export type MapDoorLockText = {kind: 'terminal'} | {kind: 'custom'; text: import('../text-resource.ts').TextResourceContract};
export type MapRoomPart = NativeBlock & {
    id: string;
    assetId: string;
    position: number[];
    rotation: number[];
    scale: number[];
    geometryTransform?: number[];
    dependency?: string;
};
/** 定点敌人：`typeId` 是官方类型的十进制文本，或同区域预算使用的自制敌人作品块引用，
 *  `intent` 是逐只的原生 AgentMode；`enemyId` 只是预览用的模型家族，必须是 `typeId` 所属的那个家族。
 *  位置是房间发布帧（米），`yaw` 是绕 +Y 的弧度。定点敌人独立于区域随机预算：既不占用、也不扣减
 *  `MapEnemyBudget` 的随机数量（MAP-RANDOM-CORE-0921），区域概览里的定点数只是另一份统计。 */
export interface MapFixedEnemy {
    id: string;
    enemyId: string;
    typeId: import('./map-enemy-mounts.ts').EnemyTypeReference;
    intent: import('./map-fixed-placement.ts').FixedEnemyIntent;
    position: number[];
    yaw: number;
    /** 固定触手专属惊动波次（优先级 1，引用 `project.waves[].id`）。 */
    scoutWave?: string;
}
/** 定点物品（设计 point-placement §8.1/§8.2）：普通物品按 `ItemDataBlock.persistentID` 指名；区域钥匙卡只写
 *  目标门，颜色由游戏生成时给那扇门分配的钥匙决定；Bulkhead 门控制器按它连接的目标层（次层 1 / 三层 2）
 *  指名，位置只能落在该层 Bulkhead 入口所在的那一层。位置是房间发布帧（米，含高度），`yaw` 是弧度，
 *  `amount` 的含义按物品种类（见 `fixedItemAmountRule`；控制器恒为 0）。 */
export type MapFixedObjectiveRole = {layer: 0 | 1 | 2; chainId?: string};
export type MapFixedObjectiveCargo = MapFixedObjectiveRole & {index: number};
export type MapFixedContainerLock = {lockedFromStart: boolean; weakLockType: 'None' | 'Melee' | 'Hackable'};
export type MapFixedTaskObject =
    | {kind: 'terminal'; role: {scope: 'zone'; zoneId: string; placementId: string}}
    | {
          kind: 'generator';
          role:
              | ({scope: 'objective'; index: number} & MapFixedObjectiveRole)
              | {scope: 'door'; doorId: string}
              | {scope: 'zone'; zoneId: string; placementId: string};
      }
    | {kind: 'hsu'; role: MapFixedObjectiveRole}
    /** 中央发电机组本身（只属于主目标，不写 chainId）：游戏直接在这个位置生成它，房间不需要自带机组摆放位。 */
    | {kind: 'generator-cluster'; role: MapFixedObjectiveRole}
    | {kind: 'download-terminal'; role: MapFixedObjectiveRole & {index: number}}
    | {kind: 'uplink-terminal'; role: MapFixedObjectiveRole & {index: number; endpoint: 'source' | 'receiver'}};
export type MapFixedItem = {
    id: string;
    position: number[];
    yaw: number;
    amount: number;
    containerId?: string;
    /** 放入槽只收这几种物品（原生物品编号）；不写就是原版规则。只有带放入槽的物件能写，见 `fixedItemHasReceptacle`。 */ accepts?: number[];
    /** 隐藏原版外观，交互、碰撞和提示不变；外观由作者旁边放的模型负责。 */ hideBody?: true;
    /** 发电机的计数组：同组的发电机一起数已插 / 总数（`generator_cell` 的 connected、total），不写就数它所在的原版发电机组。只有带放入槽的物件能写。 */
    group?: string;
} & (
    | {
          kind: 'item';
          itemId: number;
          reference?: import('../rundown-equipment-reference.ts').RundownEquipmentReference;
          objectiveCargo?: MapFixedObjectiveCargo;
          startsOff?: boolean;
      }
    | {kind: 'door-key'; doorId: string}
    | {kind: 'container'; containerType: 'box' | 'locker'; taskItemsOnly?: boolean; lock?: MapFixedContainerLock}
    | {kind: 'bulkhead-controller'}
    | MapFixedTaskObject
);
/** 定点卵荚（合同 §4.2.10）：`StaticSpawn` 6 `Respawner_Sack` 的视觉 / 音效标记，只允许出现在开了
 *  `EnemyRespawning` 的 Zone。位置是房间发布帧（米），`yaw` 是绕 +Y 的弧度，`scale` 由原版块的
 *  `MinScale..MaxScale` 决定是否落地，`variant` 选原版块自己的两条预制体路线（`large` = `Path`，
 *  `small` = 最近距离档）。导出写 `forge/fixed-sacks.forge`，每台机器本地实例化，不复制状态。 */
export interface MapFixedSack {
    id: string;
    position: [number, number, number];
    yaw: number;
    scale: number;
    variant: 'large' | 'small';
}
/** 维度落点（合同 §4.2.10）：玩家被传送进这个维度时站在哪；摆在现实（主维度）房间里的是开局每人落点。
 *  `slot` 是玩家序号 0–3，一个维度里每个序号最多一个、合计最多 4 个。位置是房间发布帧（米），`yaw` 是
 *  绕 +Y 的弧度。维度的导出写 `forge/dimension-landings.forge`：同一维度的行按 `slot` 排序，行序就是模组端的
 *  玩家序号（模组文档没有序号字段），所以导出要求序号从 0 起连续；开局每人落点写进 `forge/entry-landing.forge`
 *  的带 `slot` 行，可以只设其中几位。 */
export interface MapDimensionLanding {
    id: string;
    name?: string;
    slot: number;
    position: [number, number, number];
    yaw: number;
}
/** 出怪位置（合同 §4.2.10）：每个波次定义共用的五种选择。`default` 走原版规则（离玩家两个房间外等），
 *  `zone` 指整个 Zone，`area` 锁定某间作者房间的区块，`point` 指某个房间里的一个点（房间发布帧），
 *  `named` 按原版出怪点物体的名字出怪。
 *  不提供自定义出怪距离。 */
export type MapWaveSpawn =
    | {kind: 'default'}
    | {kind: 'zone'; zoneId: string}
    | {kind: 'area'; roomId: string; areaId: string}
    | {kind: 'point'; roomId: string; position: [number, number, number]}
    | {kind: 'named'; name: string};
/** 原版档位：0 弱小、1 普通、2 特殊、3 精英、4 首领。 */
export type MapWaveRole = 0 | 1 | 2 | 3 | 4;
/** Read projection of one enemy kind, not a second saved population. Identity uses the
 * wave address and symbolic Enemy owner, never an array index or compiled number. */
export interface MapWaveMember {
    id: string;
    enemy: number;
    roles: MapWaveRole[];
    name: string;
}
/** 精确名单的一行：这种敌人刷几只（`endless` 为真时一直刷，`count` 不起作用）。`settings` 是这一行子波次对原版节奏
 *  块的覆盖，只含 `waveRowSettingKeys` 里的字段；没覆盖的字段用这条波次的节奏底稿。 */
export interface MapWaveRosterRow {
    enemy: number;
    count: number;
    endless?: true;
    settings?: Record<string, number | boolean>;
}
/** 同一宿主列表里这一条相对上一条何时开始（合同 M18）；第一条恒为同时。 */
export type MapWaveStart = {kind: 'together'} | {kind: 'after-start'; seconds: number} | {kind: 'after-exhausted'} | {kind: 'after-cleared'};
/** 波次库的一行（合同 §4.5 F6、M18）。事件效果以自己的行保存有序引用，其它宿主用 `waveHosts`。
 *  只有一种波次：原版 SurvivalWave。`settings` 是这条波次独占的节奏块（原版全字段）。
 *  `random`（按预算）：`settings` + 五档 `population` 直接是原版载体。
 *  `exact`（精确名单）：`roster` 每行编译成一条单种类子波次，`members` 是与 `roster` 同序的编译块；
 *  `settings` 只是节奏底稿，不进原生行。
 *  `settings`/`members` 是**作者块 id**（`game.bindings.blocks` 的键）：数值编号每次编译现取。 */
export interface MapWave {
    id: string;
    name: string;
    mode: 'exact' | 'random';
    settings: string;
    population?: number;
    roster?: MapWaveRosterRow[];
    members?: string[];
    spawn: MapWaveSpawn;
}
/** 扫描覆盖的一行路线点（合同 §4.2.9）：房间 id 与房间发布帧里的点，导出换算成房间定位符 + 预制体根局部坐标。 */
export interface MapScanRoutePoint {
    roomId: string;
    position: [number, number, number];
}
/** 作者克隆的 ChainedPuzzle 块上的扫描覆盖（合同 §4.2.9）：组件序号按原版顺序展开集群子扫描后计数，
 *  `radius` 只在 `coverage=radius` 时出现且 >0，`route` 只对移动型预设开放。覆盖、大小与路线挂在块上，
 *  导出写 `forge/scan-coverage.forge`，运行时按 `Data.persistentID` 应用到每个实例。 */
/** `preset` 保留扫描自己的判定与扫描圈，只带移动路线或团队倍率。`teamSpeeds` 是按在扫人数（1–4 人）乘在原版
 *  扫描速度上的四个倍率（EOS `scan.Speed`，原 TeamSize 已并入），写到这一个扫描组件的 `CP_PlayerScanner.m_scanSpeeds`。 */
/** `movement` 是移动型扫描的移动方式（原版 `ChainedPuzzles.MovementType`），写到这个组件的 `CP_BasicMovable.m_typeOfMovement`；
 *  不写就是预设自己的方式。只对移动型预设开放。 */
export type MapScanPlayers = {rule: 'any' | 'team'} | {rule: 'range'; min: 1 | 2 | 3 | 4; max: 1 | 2 | 3 | 4};
export interface MapScanColor {
    mode: number;
    color: [number, number, number, number];
}
/** Horizontal dimensions in metres, yaw in radians in the room's published frame. Omitted means the native mesh. */
export interface MapScanShape {
    kind: 'circle' | 'hexagon' | 'square' | 'rectangle' | 'ellipse' | 'heart';
    width: number;
    depth: number;
    yaw: number;
}
export interface MapScanCoverage {
    component: number;
    coverage: 'radius' | 'room' | 'zone' | 'preset';
    radius?: number;
    route?: {points: MapScanRoutePoint[]; speed: number};
    teamSpeeds?: [number, number, number, number];
    movement?: MapScanMovement;
    players?: MapScanPlayers;
    colors?: MapScanColor[];
    shape?: MapScanShape;
    /** 这个扫描站在哪（房间 + 房间坐标）；有路线时走路线。 */ position?: MapScanRoutePoint;
    /** 只写在一组扫描的第一个点上：这一组一共几个点，同时开、全部完成才算过。 */ points?: number;
    /** 必须在圈里的定点大件（作者 id）；谁带着都行，放在圈里也算。 */ requiredItems?: string[];
    /** 不能前进时每秒掉多少（0–1 的比例）；0 关掉，不写用原版。 */ reduceSpeed?: number;
    /** 扫描圈上的文字（原版 `CP_Bioscan_Graphics.SetText`）；不写用预设自己的文字。 */ text?: string;
}
export type MapScanMovement = 'None' | 'Directional' | 'Circular';
// 区域之间的门由区域树的父子边界表达，区域内的房间顺序就是生成顺序。`tile` 是房间在关卡网格上的格与转向
// （`map-room-layout.ts`），进入生成计划的房间格位；还没放到网格上的房间没有它。
/** 房间唯一的入边：上一间房的 `fromDoorwayId` 接在本房间的 `doorwayId` 上。两个连接口 id 都是房间定义里的
 *  局部资源身份，不是 room/zone id，任何身份克隆都不得重写它们；`kind` 是这条边的物理边界：`none`（开放
 *  连接）与 `weak`（弱门）两端同 Zone，由 `plugPrefab` 区分无门 / 带门装配；`security`/`apex` 从父 Zone
 *  进入子 Zone 的首房间；`bulkhead` 连的是新目标层的根 Zone，目标层与入口区域由原版 `BuildSecondaryFrom` /
 *  `BuildThirdFrom` 与来源层的 `ZonesWithBulkheadEntrance` 说出（建层见 `map-objective-layers.ts`）。原生 socket
 *  没有固定尺寸（`AIG_PlugSocket` 无字段），所以 `plugPrefab` 是这次连接明确选中的、已测量的 plug 装配，导出必须
 *  使用它。出生区域的根房间没有入边；草稿可以没有它，完整拓扑由 `map-room-topology.ts` 校验。 */
export interface MapRoomConnection {
    fromRoomId: string;
    fromDoorwayId: string;
    doorwayId: string;
    kind: 'none' | 'weak' | 'security' | 'apex' | 'bulkhead';
    plugPrefab?: string;
}
export interface MapRoom {
    id: string;
    name: string;
    zoneId: string;
    size: number[];
    tags: string[];
    tile?: import('./map-room-layout.ts').MapRoomTile;
    connection?: MapRoomConnection;
    /** 只有引用的房间到渲染或计算落点时才展开预览零件。 */
    items?: MapRoomPart[];
    enemySpawns: MapFixedEnemy[];
    fixedItems?: MapFixedItem[];
    /** 定点卵荚（合同 §4.2.10）：每房间 ≤64。卵荚只是外观，不产生重生；Zone 没开 `EnemyRespawning` 时导出告警。 */
    respawnSacks?: MapFixedSack[];
    /** 维度落点（合同 §4.2.10）：只允许出现在维度里的房间；每个维度最多 4 个。 */
    dimensionLandings?: MapDimensionLanding[];
    overrides?: import('./map-room-references.ts').MapRoomOverrides;
    sourcePrefab?: string;
    sourceArea?: NonNullable<import('../room/room-library-model.ts').RoomNativeEvidence['sourceArea']>;
    reference?: import('../resource-contracts.ts').ResourceReference;
    /** 从社区放进来时写的署名。 */
    origin?: import('../published-project-identity.ts').WorkOrigin;
    bindings?: import('./map-room-references.ts').MapRoomBindings;
}
export type MaterializedMapRoom = MapRoom & {items: MapRoomPart[]};
export interface MapPickup {
    id: string;
    name: string;
    kind: 'key';
    candidateZoneIds: string[];
}
// 区域树是唯一的区域关系：父区域加进入该区域的门；出生区域的 parentZoneId 与 entryDoorId 都是 null。
// `light` 是画布给这个区域选的灯光方案：编译时落成一个 LightSettings 块并绑到 `Zones[i].LightSettings`
// （site/map-zone-light.ts）；没设过就沿用原版模板区域引用的块。
/** 区域随机预算（MAP-RANDOM-CORE-0921）：`count` 就是随机生成数量（单值：原版区域刷怪写的是固定点数的
 *  敌人组，没有数量区间）；定点敌人（`MapRoom.enemySpawns`）独立于此，两者互不扣除。同一个区域里同类型的
 *  多行是各自独立的作者分组，`id` 在整个工程里唯一（编译身份按它分配）。历史文档的 `count` 曾是含定点敌人
 *  的总数；当前文档只使用随机数量。 */
export type MapEnemyBudget = NativeBlock & {id: string; enemyId: string; count: number; typeId?: JsonValue};
/** `name` 是作者给区起的名字，只在编辑器里显示（结构图区卡片标题），不导出。 */
export interface MapZone {
    id: string;
    name?: string;
    tags: string[];
    enemies: MapEnemyBudget[];
    layoutId: string;
    parentZoneId: string | null;
    entryDoorId: string | null;
    nativeFields: NativeBlock;
    light?: import('./map-zone-light.ts').ZoneLightSpec;
    globalLight?: GlobalLightOverride;
    doorBuild?: import('./map-door-build.ts').ZoneDoorBuild;
    /** 本区触手波次覆盖（优先级 2，引用 `project.waves[].id`）。 */
    scoutWave?: string;
    /** 作者在 2D 结构图里拖过的区卡片位置（画布坐标）：只给这张图用，不导出；没写就按房间的实际方位自动排。 */
    graphAt?: {x: number; y: number};
}
export interface NativeLayout {
    id: string;
    layer: 0 | 1 | 2;
    dimensionId: string | null;
    rootZoneId: string | null;
    fields: NativeBlock;
}
/** 放入关卡时锁定的敌人作品内容；只用于作者侧版本比较，不属于原生字段或游戏配置。 */
export interface EnemySourceStamp {
    workId: string;
    digest: string;
}
export interface NativeAuthoring {
    tier: string;
    source: NativeBlock | null;
    levelFields: NativeBlock;
    layouts: NativeLayout[];
    /** 作者块。作者敌人变体的行为挂在变体块自己身上（合同 §4.1「敌人行为只在敌人编辑器里挂」）：
     *  `behaviors` 是变体文档自己的行为库，放进关卡时随这一块一起进工程，导出时按 `enemy-type` 挂到
     *  这一块拿到的 persistentID 上。`profile` 同理，是变体的外观、部位与背击，导出成 ForgeEnemy 的 `forge/enemies/*.forge`。
     *  `models` 保留共用编译器产生的附件装配、挂骨与命中配置，导出时重新核对模型证据。
     *  `spawnRequirements` 是作者声明的空间要求，保留导航与标签但不代表房间点位实测。
     *  只有 `Enemy` 变体块带这些元数据；原生字段仍然只在 `fields` 里。 */
    blocks: {
        id: string;
        type: string;
        sourceId?: number;
        layoutId?: string;
        fields: NativeBlock;
        behaviors?: import('../behavior-library.ts').BehaviorLibrary;
        profile?: import('../enemy/enemy-native-blocks.ts').EnemyProfileExport;
        audio?: import('../custom-sound.ts').CustomSound[];
        animations?: import('../custom-animation.ts').CustomAnimation[];
        models?: import('../model-assembly.ts').CompiledModelContent;
        enemySource?: EnemySourceStamp;
        spawnRequirements?: import('../spawn-space.ts').SpawnRequirements;
    }[];
    dimensions: {id: string; index: number; fields: NativeBlock}[];
}
export interface MapProject {
    /** Author generation choices compile once into the shared generation plan. */
    generation?: import('./map-generation-options.ts').MapGenerationOptions;
    /** Stable level scope, allocated once at creation and retained by save/undo/reorder. */
    id: string;
    roomLibrary?: import('../room/room-library-model.ts').RoomLibraryArchive;
    /** Only publication snapshots carry these locked consumable dependencies. */
    /** Only on a published level: its equipment, copied into the importer's workshop on import. */
    carriedEquipment?: import('../rundown-equipment-reference.ts').CarriedEquipment[];
    /** 行为库：只存定义。哪份行为跑在哪个对象上只由 `mounts` 说出（site/map-mounts.ts）。 */
    behaviors?: import('../behavior-library.ts').BehaviorLibrary;
    /** 本关自有的模块版本；与工程一起保存、重开和导出，不依赖另一台机器的本机行为库。 */
    mounts: import('./map-mounts.ts').MapMount[];
    /** 平衡辅助的作者假设（命中率、爆头率、近战比例等）：只是分析条件，不进游戏。 */
    balance?: import('./map-balance-settings.ts').MapBalanceAssumptions;
    /** 具名对象、变量声明、功能实例三层是工程自带的：新建工程就带上，缺字段按工程无效处理，
     *  不写旧工程兼容层（裁定 89）。 */
    levelObjects: import('./map-level-objects.ts').MapLevelObject[];
    variables: import('./map-variables.ts').MapVariable[];
    features: import('./map-features.ts').MapFeature[];
    /** 作者在地图编辑器里摆下的触发区：区自己的 id 就是它的地址键（`map-object-address.ts`），
     *  C7 的外观、文字、初始状态、分组和路线随触发区文档导出到 `forge/trigger-zones.forge`。 */
    triggerZones?: import('./map-trigger-zone.ts').MapTriggerZone[];
    /** 本关具名传送范围，复用房间局部位姿，按稳定身份导出为范围资源。 */
    teleportAreas?: import('./map-teleport-areas.ts').MapTeleportArea[];
    /** 作者在房间里摆下的定时交互点；导出为 `forge/interaction-points.forge`。 */
    interactionPoints?: import('./map-interaction-point.ts').MapInteractionPoint[];
    /** 随机物品规则里「其中几件挂行为」：键是规则 id（`map-spawn-rules.ts`），值是 0 到该规则实例数；没写表示全部。 */
    randomRuleAttached?: Record<string, number>;
    /** 随机敌人规则「共几只」：键是规则 id；没写表示不限，生成的每一只都按「几只挂行为」处理。 */
    randomRuleCount?: Record<string, number>;
    /** 限时维度旅程顶部倒计时上方的文字：键是旅程 id，倒计时开关关着时也留着，重建倒计时行为从这里取；
     *  删旅程时一起删（`map-dimension-countdown.ts`）。没写就用部件默认的「剩余时间」。 */
    journeyCountdownLabels?: Record<string, import('../text-resource.ts').TextResourceContract>;
    /** Generic native room-part models placed in rooms; behaviors mount through levelObjects/mounts. */
    placedModels?: import('./map-placed-model.ts').MapPlacedModel[];
    /** 随机模型点：区域里随机放一件模型的规则（`map-placed-model-rules.ts`）；导出为 `forge/spawn-rules.forge` 的 model 行和 `composed-models.forge` 的实例位。 */
    placedModelRules?: import('./map-placed-model-rules.ts').MapPlacedModelRule[];
    /** 系统对象（传送箱、安全传感器、关卡哨戒炮、物品生成修正、全局波次、电梯货物、维度跃迁）：
     *  对象 + 字段，导出成 ForgeMap 读的块字段文档 `forge/map-fields/system-objects.forge`（`map-system-objects.ts`）。 */
    systemObjects?: import('./map-system-objects.ts').MapSystemObject[];
    /** 随机预算语义标记（MAP-RANDOM-CORE-0921）：2 表示 `zones[].enemies[].count` 只表示区域
     *  随机生成数量，与 `rooms[].enemySpawns` 的定点敌人互不扣除。
     *  其它取值是不受支持的版本，校验直接拒绝。 */
    enemyBudgetVersion: 2;
    /** 房间里的位姿存的是游戏坐标：预制体根 Unity 局部（米），朝向与转动是 Unity 度数。没有这个标记的旧工程在读档时
     *  迁一次（`map-coordinate-migration.ts`）；校验只认这个值。 */
    coordinates: 'game';
    format: 'gtfo-forge-map';
    /** The level name in the author's primary language: always `nameText.texts[nameText.primaryLanguage]` when `nameText` exists. */
    name: string;
    /** The level name per language; the game shows its own language's column. Absent: `name` is the only language. */
    nameText?: import('../text-resource.ts').TextResourceContract;
    rooms: MapRoom[];
    zones: MapZone[];
    doors: MapDoor[];
    pickups: MapPickup[];
    entryRoomId: string | null;
    /** 撤离：起始电梯、一间原版出口房自带的撤离，或房间发布帧里的一个点（`map-extraction.ts`）。`null` 是还没设。 */
    extraction: import('./map-extraction.ts').MapExtraction | null;
    /** 进入房间里的默认降落位置（`map-entry-landing.ts`）。缺省就沿用房间原生的降落位置。 */
    entryLanding?: import('./map-entry-landing.ts').MapEntryLanding;
    environment: ReturnType<typeof import('./map-environment.ts').defaultEnvironment>;
    /** Exact published room entries keyed by authored room instance; definitions remain in their content packs. */
    native?: NativeAuthoring;
    /** Pre-drop native bot permission, character and vanilla equipment, saved per level. */
    botSlots?: import('./map-bot-slots.ts').MapBotSlot[];
    /** 这一关哪些大件能背到背上。没列的大件保持游戏原样。 */
    carryOnBack?: import('./map-carry-on-back.ts').MapCarryOnBackItem[];
    /** 波次库（合同 §4.2.10）：每关最多 256 条。门警报、事件与目标波、终端指令波、Reactor 波次与行为图
     *  `wave_start` 共用同一份定义；宿主只引用库条目，出怪位置是库条目的属性。 */
    waves?: MapWave[];
    /** 触手按敌种覆盖波次（优先级 3）：键为原版 EnemyDataID 文本（如 `"20"`）或自制敌人作者块 ID，值为 `project.waves[].id`。 */
    scoutTypeWaves?: Record<string, string>;
    /** 没有事件效果行的宿主的有序波次输入；事件引用只从效果派生，旧事件副本不读取。 */
    waveHosts?: import('./map-wave-data.ts').MapWaveAssignment[];
    /** 每个宿主波次列表的开始时机，与该宿主的有序列表同序（事件宿主按效果身份）。 */
    waveStarts?: {host: import('./map-wave-data.ts').MapWaveAssignment['host']; starts: MapWaveStart[]}[];
    /** 扫描覆盖（合同 §4.2.9）：一行一个工程自有的 ChainedPuzzle 块，`puzzle` 是它的作者块 id
     *  （`project.native.blocks[].id`，工程里唯一），`rows` 是该块的覆盖行。原版或共用预设先经
     *  `ownScan` 复制成工程自有块再改写宿主，一个宿主一个副本；覆盖不进原生 `fields`。 */
    scanCoverage?: {puzzle: string; rows: MapScanCoverage[]}[];
    /** 地图效果选用的自定义音频（I-PACK「自定义音频」）：选用时从作者音频库复制进工程，原生 `PlaySound` 事件
     *  按所选事件的编号指到它；工程自己就能导出，音频库里改名或删除不影响它。 */
    audio?: import('../custom-sound.ts').CustomSound[];
    /** Image library snapshots selected by boards; local library deletion never removes these bytes. */
    images?: import('../custom-image.ts').CustomImage[];
    /** Rundown 引用的社区人形动作（M23）：选用时从社区复制进工程，随地图包导出到 `forge/resources`，ForgeVisual 按关节播放。 */
    animations?: import('../custom-animation.ts').CustomAnimation[];
    /** 原版事件表没有的区域时机（每局第一次进入区域，区域终端上输入指令、登录、读日志）：一行一个时机加效果，导出时翻译成挂在整关上的行为图（`map-zone-events.ts`）。 */
    zoneEvents?: import('./map-zone-events.ts').MapZoneEvent[];
    /** 回环：两间房的空洞口在网格上对上时，作者可以把这一对连通（`map-room-links.ts`）；这里一行就是作者选了连通的一对，
     *  没有行的对齐洞口按原版封住。回环不改变房间属于哪个区，只能是无门或弱门。 */
    roomLinks?: MapRoomLink[];
}
export type NativeMapProject = MapProject & {native: NativeAuthoring};
export interface RundownExpedition {
    id: string;
    project: MapProject;
    publicationId?: string;
    exportEnabled?: boolean;
    exportSlot?: number;
    packageSettings?: import('./map-document.ts').MapPackageSettings;
}
export interface RundownDocument {
    format: 'infini-gtfo-rundown';
    name: string;
    nameText?: import('../text-resource.ts').TextResourceContract;
    description?: string;
    tiers?: string[];
    defaultTextLanguage?: import('../text-resource.ts').TextLanguage;
    packageSettings?: import('./map-document.ts').MapPackageSettings;
    community?: {publicationId?: string; shared?: true};
    /** 必填装备池模式：新工程写入 merge 保留原版装备表，replace 用本站装备池替换原版可选武器。 */
    loadout: import('./rundown-loadout.ts').RundownLoadout;
    weapons: import('../rundown-equipment-reference.ts').RundownEquipmentReference[];
    carryItems?: import('../device/carry-item.ts').CarryItem[];
    contentIds?: import('./map-document.ts').MapRundown['contentIds'];
    /** 玩家基础数值（PlayerDataBlock），只存改过的值；整包一份。 */
    player?: import('./rundown-player.ts').RundownPlayerValues;
    tierUnlock?: import('./map-document.ts').MapRundown['tierUnlock'];
    story?: import('./map-document.ts').MapRundown['story'];
    expeditions: RundownExpedition[];
    roomLibrary: import('../room/room-library-model.ts').RoomLibraryArchive;
}
export interface NativeRoomTemplate {
    id: string;
    name: string;
    kind: string;
    sourcePrefab?: string;
    project?: MapProject;
    room?: Partial<MapRoom> & {
        id: string;
        name: string;
        size: number[];
        portals?: import('../room/room-library-model.ts').NativeRoomPortal[];
        connectors?: import('../room/room-library-model.ts').NativeRoomPortal[];
    };
    areas?: NativeBlock[];
    sourceArea?: MapRoom['sourceArea'];
    libraryCategory?: string;
    environment?: string;
    familyId?: string;
    complex?: string;
    geometryHash?: string;
    terrainGeometryHash?: string;
    detail?: string;
    thumbnail?: string | null;
    previewLayout?: string;
    layoutPreview?: string;
    coverage?: {nativeRoot?: NativeBlock; footprint?: {size: number[]; center: number[]; source?: string}; [key: string]: JsonValue | undefined};
    portalSources?: Record<string, {connector?: NativeBlock; [key: string]: JsonValue | undefined}>;
}
