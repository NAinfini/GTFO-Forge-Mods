// 地图对象 → 图标的唯一对照表。攻略图用它；地图工坊蓝图预览（map-blueprint-view.tsx）的门锁、警报、扫描图标与此相同，
// 之后由 U-MAP-WEB 改为从这里取，不再各自挑图标。
import {
    ArrowBigUpDash,
    Atom,
    BatteryCharging,
    CloudFog,
    CloudOff,
    DoorClosed,
    Droplet,
    Droplets,
    FlaskConical,
    Flag,
    Gem,
    HeartPulse,
    IdCard,
    Lightbulb,
    LightbulbOff,
    Lock,
    LogIn,
    LogOut,
    Monitor,
    Cable,
    Orbit,
    PlugZap,
    ScanLine,
    Siren,
    Skull,
    Wrench,
    createLucideIcon,
    type LucideIcon
} from 'lucide-react';

/** 弹药：三颗子弹。lucide 没有弹药图标，按它的 24 格线条规格画。 */
const bullet = (x: number) =>
    [
        ['path', {d: `M${x} 20v-9c0-3 2-6 2-6s2 3 2 6v9z`, key: `b${x}`}],
        ['path', {d: `M${x} 14h4`, key: `c${x}`}]
    ] as const;
const Ammo = createLucideIcon('forge-ammo', [...bullet(4), ...bullet(10), ...bullet(16)] as never);
/** 一半在雾里：云下只有左半边有雾线。 */
const CloudFogPartial = createLucideIcon('forge-cloud-fog-partial', [
    ['path', {d: 'M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242', key: 'cloud'}],
    ['path', {d: 'M12 17H6', key: 'fog1'}],
    ['path', {d: 'M11 21H8', key: 'fog2'}]
] as never);

export const mapObjectIcons = {
    door: DoorClosed,
    /** 钥匙卡：游戏里是一张卡，用卡片图标，和隔离钥匙的钥匙图标分开。 */
    keycard: IdCard,
    powerCell: BatteryCharging,
    generator: PlugZap,
    locked: Lock,
    alarm: Siren,
    /** 血门：开门时门前一组扑上来，门后区域再刷。红色，与消毒液（Droplets）区分。 */
    bloodDoor: Droplet,
    scan: ScanLine,
    objectiveItem: Gem,
    objective: Flag,
    /** 起始电梯：MapPin 只表示「放置」模式。 */
    elevator: LogIn,
    terminal: Monitor,
    enemy: Skull,
    lightsOn: Lightbulb,
    lightsOff: LightbulbOff,
    fogNone: CloudOff,
    fogPartial: CloudFogPartial,
    fogFull: CloudFog,
    /** 撤离：回电梯，或走到独立出口。 */
    extractElevator: ArrowBigUpDash,
    extractExit: LogOut,
    /** 维度跃迁：传送门、终端指令或事件把全队送到另一个维度（含闪现和回到现实）。 */
    warp: Orbit
} as const satisfies Record<string, LucideIcon>;

/** 主线目标物（或目标地点）按种类的图标；没有种类的任务物品用 objectiveItem。 */
export const objectiveIcons = {
    hsu: FlaskConical,
    reactor: Atom,
    terminal: Monitor,
    'generator-cluster': Cable,
    generator: PlugZap
} as const satisfies Record<string, LucideIcon>;

/** 四种资源的图标。顺序即显示顺序。 */
export const resourceIcons = {
    health: HeartPulse,
    ammo: Ammo,
    tool: Wrench,
    disinfection: Droplets
} as const satisfies Record<string, LucideIcon>;
export type ResourceKind = keyof typeof resourceIcons;
export const resourceKinds = Object.keys(resourceIcons) as ResourceKind[];
