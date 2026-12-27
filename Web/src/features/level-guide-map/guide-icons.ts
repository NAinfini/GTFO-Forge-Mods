import {
    Briefcase,
    Cpu,
    Cuboid,
    Droplet,
    Fan,
    HardDrive,
    HeartPlus,
    IdCard,
    Package,
    Pill,
    Projector,
    TestTubeDiagonal,
    TestTubes,
    Cylinder,
    createLucideIcon,
    type LucideIcon
} from 'lucide-react';
import {
    mapObjectIcons as sharedObjectIcons,
    objectiveIcons as sharedObjectiveIcons,
    resourceIcons as sharedResourceIcons
} from '../../shared/map-object-icons.ts';

// 攻略里物品与装置的图标按游戏里实物的样子选：先用 lucide 里形状相符的，没有相符的按 lucide 的 24 格线条规格画简洁的轮廓。
// 外观依据是游戏截图（Web/public/assets/level-guides 的 r-* / g-*）与游戏物品渲染图（Web/public/assets/map-icons）。
// 攻略各处都从这里取图标，同一种东西在地图、动画、图例和详情里是同一个图标。

type Node = readonly [string, Record<string, string | number>];
const icon = (name: string, nodes: readonly Node[]) =>
    createLucideIcon(name, nodes.map(([tag, attrs], index) => [tag, {...attrs, key: String(index)}]) as never);

/** 钥匙卡：竖长的卡片，卡面一道 V 形纹，顶上有挂孔。 */
const GuideKeycard = icon('guide-keycard', [
    ['rect', {x: 6, y: 2, width: 12, height: 20, rx: 2}],
    ['path', {d: 'M10 5h4'}],
    ['path', {d: 'm9 10 3 3 3-3'}],
    ['path', {d: 'm9 14 3 3 3-3'}]
]);
/** 隔离钥匙：扁平的插件盒，一头是插头。 */
export const GuideBulkheadKey = icon('guide-bulkhead-key', [
    ['rect', {x: 2, y: 7, width: 14, height: 10, rx: 2}],
    ['path', {d: 'M6 10v4'}],
    ['path', {d: 'M9.5 10v4'}],
    ['path', {d: 'M16 10h3v4h-3'}],
    ['path', {d: 'M19 11h3'}],
    ['path', {d: 'M19 13h3'}]
]);
/** 电池：横放的长方块，两端加厚，顶上一道提手。 */
const GuidePowerCell = icon('guide-power-cell', [
    ['rect', {x: 2, y: 9, width: 20, height: 11, rx: 2}],
    ['path', {d: 'M8 9V6h8v3'}],
    ['path', {d: 'M6 9v11'}],
    ['path', {d: 'M18 9v11'}],
    ['path', {d: 'm12.5 12-2 2.5h3l-2 2.5'}]
]);
/** HSU：竖着的长圆舱，上下各一道箍。 */
const GuideHsu = icon('guide-hsu', [
    ['rect', {x: 7, y: 2, width: 10, height: 20, rx: 5}],
    ['path', {d: 'M7 8h10'}],
    ['path', {d: 'M7 16h10'}],
    ['path', {d: 'M12 11v2'}]
]);
/** 数据球：外面一圈笼架的球。 */
const GuideDataSphere = icon('guide-data-sphere', [
    ['circle', {cx: 12, cy: 12, r: 9}],
    ['ellipse', {cx: 12, cy: 12, rx: 9, ry: 3.5}],
    ['path', {d: 'M12 3v18'}]
]);
/** 绊雷：贴在墙上的小圆盘，射出一道激光。 */
export const GuideTripMine = icon('guide-trip-mine', [
    ['circle', {cx: 7, cy: 12, r: 4.5}],
    ['circle', {cx: 7, cy: 12, r: 1}],
    ['path', {d: 'M12 12h10'}],
    ['path', {d: 'M2.5 6v12'}]
]);
/** 哨戒炮：三脚架上的枪塔。 */
const GuideSentry = icon('guide-sentry', [
    ['rect', {x: 5, y: 5, width: 11, height: 6, rx: 1}],
    ['path', {d: 'M16 8h6'}],
    ['path', {d: 'M10.5 11v4'}],
    ['path', {d: 'm10.5 15-5 6'}],
    ['path', {d: 'm10.5 15 5 6'}],
    ['path', {d: 'M10.5 15v6'}]
]);
/** C-foam 封门：门上糊了几团泡沫。 */
const GuideFoamDoor = icon('guide-foam-door', [
    ['rect', {x: 5, y: 2, width: 14, height: 20, rx: 1}],
    ['circle', {cx: 9, cy: 14, r: 2.5}],
    ['circle', {cx: 14, cy: 16.5, r: 3}],
    ['circle', {cx: 14.5, cy: 10, r: 2}]
]);
/** 血门：门的轮廓里一滴血，和消毒液的单滴水区分（形状不同，不只靠颜色）。 */
const GuideBloodDoor = icon('guide-blood-door', [
    ['rect', {x: 5, y: 2, width: 14, height: 20, rx: 1}],
    ['path', {d: 'M12 8c-1.6 2.1-2.6 3.4-2.6 4.8a2.6 2.6 0 0 0 5.2 0c0-1.4-1-2.7-2.6-4.8z'}]
]);
/** 没有单独图标的任务物品：游戏里没见过具体样子的，画一个带问号的箱子，不编造外观。 */
const GuideUnknownItem = icon('guide-unknown-item', [
    ['rect', {x: 3, y: 5, width: 18, height: 15, rx: 2}],
    ['path', {d: 'M3 9h18'}],
    ['path', {d: 'M10 13a2 2 0 1 1 2.7 1.9c-.5.2-.7.5-.7 1'}],
    ['path', {d: 'M12 18h.01'}]
]);

/** 地图对象：钥匙卡、电池、血门换成按实物画的图标，其余沿用站点的对照表。 */
export const mapObjectIcons = {
    ...sharedObjectIcons,
    keycard: GuideKeycard,
    powerCell: GuidePowerCell,
    bloodDoor: GuideBloodDoor,
    objectiveItem: GuideUnknownItem
} as const satisfies Record<string, LucideIcon>;
export const objectiveIcons = {...sharedObjectiveIcons, hsu: GuideHsu} as const satisfies Record<string, LucideIcon>;
/** 资源：医疗包是带十字的心，消毒是一滴水（游戏图标都是这样），弹药三颗子弹、工具扳手沿用。 */
export const resourceIcons = {...sharedResourceIcons, health: HeartPlus, disinfection: Droplet} as const satisfies Record<
    keyof typeof sharedResourceIcons,
    LucideIcon
>;
export {resourceKinds} from '../../shared/map-object-icons.ts';
/** 防守工具：C-foam 封门、哨戒炮、绊雷（布雷器放的也是这种绊雷）。 */
export const defenseIcons = {foam: GuideFoamDoor, sentry: GuideSentry, mine: GuideTripMine};

/** 任务物品按游戏 Item 编号（布局里 item.id）选图标；没有列出的物品用带问号的箱子。 */
const objectiveItems: Record<number, LucideIcon> = {
    128: IdCard,
    129: Cpu,
    131: GuidePowerCell,
    133: Fan,
    137: Pill,
    141: Pill,
    143: Pill,
    175: Pill,
    138: Package,
    154: Package,
    176: Package,
    147: HardDrive,
    148: Briefcase,
    149: Cylinder,
    169: Cylinder,
    150: TestTubes,
    151: GuideDataSphere,
    181: GuideDataSphere,
    153: TestTubeDiagonal,
    164: Projector,
    166: Projector,
    165: Cuboid,
    168: Cuboid,
    178: Cuboid
};
export const objectiveItemIcon = (itemId: number | undefined): LucideIcon => (itemId === undefined ? undefined : objectiveItems[itemId]) ?? GuideUnknownItem;
