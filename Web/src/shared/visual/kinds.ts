// 全站的指路词汇（DESIGN.md「指路体系」）：一个概念一个图标、一种含义色。导航、着陆页抬头、编辑器顶栏、模式栏、
// 2D 图、检查器抬头、添加选择器和作品卡都从这里取，页面不另写种类 → 图标表。
// 一个图标只有一种含义：Tests/Architecture/Contracts/design-tokens.test.ts 检查模式表里没有两个含义共用一个图标。
import {
    ArrowDownToLine,
    AudioWaveform,
    Blocks,
    BookOpenText,
    Box,
    CircleAlert,
    CircleCheck,
    Component,
    Crosshair,
    DoorOpen,
    FileText,
    Flag,
    Gauge,
    GitBranch,
    Globe,
    Grid2x2,
    Hammer,
    HardDrive,
    HardDriveDownload,
    House,
    Image as ImageIcon,
    Layers,
    LayoutDashboard,
    Map as MapIcon,
    MapPin,
    Package,
    Palette,
    PencilLine,
    Play,
    Settings,
    ShieldCheck,
    Skull,
    Sofa,
    Sun,
    Sword,
    Swords,
    Target,
    ToolCase,
    TriangleAlert,
    UserRound,
    UsersRound,
    Waves,
    Wrench,
    type LucideIcon
} from 'lucide-react';
import type {Tone} from './tone.ts';
import type {EmptyArt} from './empty-state.tsx';

export interface Look {
    icon: LucideIcon;
    tone: Tone;
}

/** 网站做的、展示的每一种内容，以及浏览页与控制台页。 */
export const contentLooks = {
    home: {icon: House, tone: 'neutral'},
    rundown: {icon: Layers, tone: 'map'},
    map: {icon: MapIcon, tone: 'map'},
    level: {icon: MapIcon, tone: 'map'},
    zone: {icon: Grid2x2, tone: 'map'},
    room: {icon: DoorOpen, tone: 'room'},
    enemy: {icon: Skull, tone: 'enemy'},
    weapon: {icon: Crosshair, tone: 'weapon'},
    behavior: {icon: GitBranch, tone: 'behavior'},
    model: {icon: Box, tone: 'model'},
    audio: {icon: AudioWaveform, tone: 'audio'},
    image: {icon: ImageIcon, tone: 'model'},
    mechanism: {icon: Blocks, tone: 'mechanism'},
    guide: {icon: BookOpenText, tone: 'guide'},
    community: {icon: UsersRound, tone: 'community'},
    lounge: {icon: Sofa, tone: 'neutral'},
    tools: {icon: ToolCase, tone: 'mechanism'},
    install: {icon: HardDriveDownload, tone: 'neutral'},
    /** 找人：休息室的降落区、找人板与找人帖。 */
    matchmaking: {icon: ArrowDownToLine, tone: 'neutral'},
    settings: {icon: Settings, tone: 'neutral'},
    docs: {icon: FileText, tone: 'neutral'},
    account: {icon: UserRound, tone: 'neutral'},
    admin: {icon: ShieldCheck, tone: 'neutral'}
} as const satisfies Record<string, Look>;
export type ContentKind = keyof typeof contentLooks;

const projectKindLooks: Record<string, Look> = {
    weapon: contentLooks.weapon,
    rundown: contentLooks.rundown,
    map: contentLooks.level,
    room: contentLooks.room,
    behavior: contentLooks.behavior,
    'behavior-module': {icon: Blocks, tone: 'behavior'},
    enemy: contentLooks.enemy,
    model: contentLooks.model,
    audio: contentLooks.audio
};
/** 作品种类（shared/storage/project-kinds.ts 与社区里的种类名）对应的图标和颜色；不认识的种类走中性的盒子。 */
export const projectLook = (kind: string): Look => projectKindLooks[kind] ?? {icon: Box, tone: 'neutral'};

/** 六个工坊，按创作顺序。 */
export const workshopKinds = ['map', 'room', 'enemy', 'gear', 'behavior', 'model'] as const;
export type WorkshopKind = (typeof workshopKinds)[number];
export const workshopLooks = {
    map: contentLooks.map,
    room: contentLooks.room,
    enemy: contentLooks.enemy,
    gear: contentLooks.weapon,
    behavior: contentLooks.behavior,
    model: contentLooks.model
} as const satisfies Record<WorkshopKind, Look>;

/** 编辑器模式：同名模式全站同一图标、同一先后。新增模式先登记在这里再用。 */
export const modeLooks = {
    structure: {icon: LayoutDashboard, tone: 'neutral'},
    parts: {icon: Component, tone: 'neutral'},
    build: {icon: Hammer, tone: 'neutral'},
    appearance: {icon: Palette, tone: 'neutral'},
    stats: {icon: Gauge, tone: 'neutral'},
    attack: {icon: Swords, tone: 'enemy'},
    place: {icon: MapPin, tone: 'neutral'},
    objectives: {icon: Flag, tone: 'mechanism'},
    waves: {icon: Waves, tone: 'enemy'},
    environment: {icon: Sun, tone: 'neutral'},
    triggers: {icon: GitBranch, tone: 'behavior'},
    run: {icon: Play, tone: 'neutral'}
} as const satisfies Record<string, Look>;

/** 装备栏位：都是装备色，靠图标区分。 */
export const slotLooks = {
    main: {icon: Crosshair, tone: 'weapon'},
    special: {icon: Target, tone: 'weapon'},
    tool: {icon: Wrench, tone: 'weapon'},
    melee: {icon: Sword, tone: 'weapon'},
    consumable: {icon: Package, tone: 'weapon'}
} as const satisfies Record<string, Look>;
export type SlotKind = keyof typeof slotLooks;

const contentArts: Partial<Record<string, EmptyArt>> = {
    rundown: 'rundown',
    map: 'rundown',
    level: 'rundown',
    room: 'room',
    enemy: 'enemy',
    weapon: 'weapon',
    gear: 'weapon',
    behavior: 'behavior',
    'behavior-module': 'behavior',
    model: 'model',
    audio: 'audio',
    mechanism: 'mechanism',
    community: 'community'
};
/** 每种内容的空状态线稿；没有专门线稿的内容用「作品」那一幅。 */
export const contentArt = (kind: string): EmptyArt => contentArts[kind] ?? 'works';

/** 作品与检查的状态。 */
export const statusLooks = {
    published: {icon: Globe, tone: 'community'},
    local: {icon: HardDrive, tone: 'neutral'},
    draft: {icon: PencilLine, tone: 'neutral'},
    ok: {icon: CircleCheck, tone: 'ok'},
    warning: {icon: TriangleAlert, tone: 'warn'},
    problem: {icon: CircleAlert, tone: 'danger'}
} as const satisfies Record<string, Look>;
