import type {LayoutItem, LayoutTerminal, LayoutZone, PublicLevelLayout} from '../../forge/level-guide/guide-layout.ts';
import type {PublicLevelGuide} from '../../forge/level-guide/guide-public.ts';
import type {MapStep} from './map-steps.ts';
import type {CellAssignment, MapKeyIdentity} from './map-dependencies.ts';
import type {DefenseView, ZoneTacticView} from './map-tactics.ts';
import type {TerrainPlan} from './map-terrain-place.ts';
import type {GuideTaskLocations} from '../../forge/level-guide/guide-terrain.ts';

export type Point = {x: number; y: number};
/** 折线各点到起点的累计长度（第一项 0）。 */
export const pathLengths = (points: readonly Point[]) => {
    const lengths = [0];
    for (let index = 1; index < points.length; index++)
        lengths.push(lengths[index - 1]! + Math.hypot(points[index]!.x - points[index - 1]!.x, points[index]!.y - points[index - 1]!.y));
    return lengths;
};
export type Bounds = {x: number; y: number; width: number; height: number};
export type ZoneSide = 'top' | 'bottom' | 'left' | 'right';
/** 有实机地形时区域就是真实楼层：outline 是原生占地轮廓（画布坐标），rooms 是逐个地形块里的占地外框，
 *  contentBounds 是占地内的原生空旷矩形（interior），外框是 rooms 的并集。没有地形时是 DataBlock 示意矩形，rooms 只有 contentBounds。
 *  placeholder 表示原生占地缺失，矩形只提供攻略排版，不能当作真实楼层轮廓。 */
export type ZoneFrame = Bounds & {zone: LayoutZone; rooms: Bounds[]; contentBounds: Bounds; outline?: Point[][]; placeholder?: boolean};
export type MapMarkerLayer = 'zones' | 'doors' | 'objectives' | 'facilities' | 'points' | 'tactics';
export type MapLocation = {id: string; dimension: number; position: readonly number[]};
/** label：矩形放得下时是「ZONE 112」，窄时是「112」，再窄为空（悬停时看区域号）。 */
export type PlacedZone = ZoneFrame & {label: string};
export type DoorAnchor = {point: Point; outside: Point; side: ZoneSide};
/** 示意布局里 entry / exit 是门在两侧矩形边上的接点；实机地形里三者都是原生门位置。
 *  link 是穿过门的行走线（实机地形里是原生楼层路线）；为 null 时这扇门在真实位置，但没有穿过它的地形路线，路线在这里断开，不连直线。 */
export type PlacedDoor = {
    address: string;
    zone: string;
    parent: string | null;
    point: Point;
    link: Point[] | null;
    side: ZoneSide;
    entry: DoorAnchor;
    exit: DoorAnchor | null;
};
export type MapGroup = {dimension: number; x: number; y: number; width: number; height: number};
export type ChipKind = 'keycard' | 'power-cell' | 'objective-item' | 'generator';
/** 一个推进物件的标记：有实机位置时 point 由世界坐标投影；只知道所在区域时排进区域格子。 */
export type MapChip = {
    address: string;
    kind: ChipKind;
    objectiveKind?: LayoutItem['objectiveKind'];
    zone: string;
    point: Point;
    /** 本代采集到的任务位置；没有它的图标只代表「在这个区域里」（随机生成的电池与钥匙、未采集到的门锁发电机），不冒充实机位置。 */
    taskLocation?: GuideTaskLocations['locations'][number];
    /** 实机世界坐标（任务位置或门锁发电机的原件位置）；区域级图标没有。 */
    position?: readonly number[];
    itemIndex?: number;
    doorAddress?: string;
    generatorIndex?: number;
    keyIdentity?: MapKeyIdentity;
    cellNumbers?: number[];
    count: number;
    guaranteed: number;
    certain: boolean;
    overflow: number;
};
export type RelationKind = ChipKind | 'terminal' | 'password';
export type MapRelation = {
    id: string;
    source: string;
    target: string;
    itemIndex?: number;
    from: Point;
    to: Point;
    certain: boolean;
    kind: RelationKind;
    color?: string;
    conditional?: boolean;
    cellNumber?: number;
};
export type MapMechanism = {
    address: string;
    kind: 'terminal' | 'password';
    zone: string;
    point: Point;
    label: string;
    certain: boolean;
    terminal: LayoutTerminal;
    groupIndex?: number;
    candidateIndex?: number;
};
export type BulkheadMarker = {address: string; kind: 'key' | 'dc'; zone: string; point: Point; index: number; certain: boolean};
type BulkheadLink = {id: string; source: string; target: string; from: Point; to: Point; kind: 'key-dc' | 'dc-gate'; certain: boolean};
export type MapModel = {
    layout: PublicLevelLayout;
    zones: PlacedZone[];
    byAddress: Map<string, PlacedZone>;
    groups: MapGroup[];
    points: Map<string, Point>;
    doors: Map<string, PlacedDoor>;
    chips: MapChip[];
    relations: MapRelation[];
    /** 每扇发电机门用哪块电池（编号、生成区、门），地图连线、详情与步骤文字共用这一份。 */
    cellAssignments: CellAssignment[];
    keyIdentities: Map<string, MapKeyIdentity>;
    mechanisms: MapMechanism[];
    bulkheadMarkers: BulkheadMarker[];
    bulkheadLinks: BulkheadLink[];
    bulkheadGates: Set<string>;
    /** 隔离钥匙与控制器的配对编号与配色（按控制器序号），和钥匙卡↔门共用同一套配色。 */
    bulkheadIdentities: Map<number, MapKeyIdentity>;
    /** 收集成就要的日志，按区域：日志资料只给区域号（在现实维度里找），没有终端编号；READ 指令与它算进哪些成就。 */
    logs: Map<string, ZoneLog[]>;
    /** 原生世界位置与分隔攻略矩形之间的投影；3D 通过逆投影还原路线，terrain 中的实机坐标始终不变。
     *  尚未导入地形时没有它，区域和门侧使用 DataBlock 示意。 */
    plan?: TerrainPlan;
    /** 实机地形里找不到任何真实位置的区域：不上图，只在缺失列表里列出。 */
    unplaced: LayoutZone[];
};
export type ZoneLog = {id: string; filename: string; readCommand: string; achievements: string[]};
export type MapHover = {address: string; x: number; y: number} | null;
/** 路线上的一段折线。possible 为 true 时画虚线：可选的步骤，或「在 A 或 B」里的一支。 */
export type MapPath = {points: Point[]; possible: boolean};
/** 当前要突出显示的东西：悬停对象、悬停或点住的步骤。其余内容变暗。
 *  pairs 是正在突出的钥匙/电池配对（pairId），只有这些配对在图上显示 ①② 编号。 */
export type MapEmphasis = {
    zones: Set<string>;
    doors: Set<string>;
    chips: Set<string>;
    relations: Set<string>;
    objectives: Set<string>;
    bulkheads: Set<string>;
    bulkheadLinks: Set<string>;
    pairs: Set<string>;
    paths: MapPath[] | null;
} | null;
export type MapViewProps = {
    model: MapModel;
    guide?: PublicLevelGuide;
    layers: string[];
    dimension?: number;
    /** 2D 与 3D 都只画悬停或选中的那一步的路线。 */
    steps: MapStep[];
    activeStep?: string;
    /** 检查点排除的候选区域与其中那件物品的图标：淡化并画虚线。 */
    excludedZones?: ReadonlySet<string>;
    excludedChips?: ReadonlySet<string>;
    /** 点击固定的步骤：它的路径不在视野里时平移过去。悬停的步骤不移动视图。 */
    pinnedStep?: string;
    focus?: string;
    hover?: string;
    emphasis: MapEmphasis;
    onHover: (hover: MapHover) => void;
    onSelect: (address: string) => void;
    /** 点地图空白处：取消选中的对象和固定的步骤。 */
    onClear?: () => void;
    preview?: boolean;
    /** 所选路线的逐区打法（只有这条路线的），区域上画打法牌。 */
    zoneTactics?: ReadonlyMap<string, ZoneTacticView>;
    /** 当前路线当前步骤（没有选中步骤时是整条路线计划范围）的布防位置。 */
    defense?: readonly DefenseView[];
    hiddenMarkers?: ReadonlySet<MapMarkerLayer>;
    location?: MapLocation;
    optionalZones?: ReadonlySet<string>;
};
export const layerColor = (layer: string) => `var(--guide-layer-${layer})`;
