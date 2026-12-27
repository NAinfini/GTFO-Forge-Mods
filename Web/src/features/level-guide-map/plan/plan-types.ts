// PlanCanvas 的场景描述：地图工坊（edit）与攻略（readOnly / preview）共用。
// 坐标单位是米，x 向东，z 向北；画面上方是北。渲染器只认这份描述，不知道地图作品或攻略数据。

export type PlanMode = 'edit' | 'readOnly' | 'preview';
/** 含义色家族（DESIGN.md「含义色与图标」）。danger / ok / neutral 是状态与中性色。 */
export type PlanFamily = 'map' | 'room' | 'enemy' | 'weapon' | 'behavior' | 'model' | 'mechanism' | 'guide' | 'danger' | 'ok' | 'neutral';
/** 任务层：主要 / 次要 / 附加。 */
export type PlanLayer = 'main' | 'secondary' | 'overload';
/** 东南西北。门的朝向一律用它，不用左右前后。 */
export type PlanSide = 'N' | 'E' | 'S' | 'W';
export type PlanPoint = readonly [x: number, z: number];

/** 角标：图标或短文字，或两者都有。`label` 是悬停提示的完整说明（地图上每个图标都要有说明）。 */
export interface PlanBadge {
    glyph?: string;
    text?: string;
    family?: PlanFamily;
    label: string;
    /** 游戏内预览图（站内 URL）：给了就代替 `glyph`，原色画、不着色。 */
    image?: string;
    /** 配对号（从 1 起）：用配对色画，后面跟圈号；门和它的条件物品用同一个号。 */
    pair?: number;
}

export interface PlanBlock {
    id: string;
    kind: 'zone' | 'room';
    /** 中心（米）。 */
    x: number;
    z: number;
    /** 东西向宽、南北向高（米），已经按转向换算好。区域方块有子房间时由渲染器取子房间外接矩形，这两项被忽略。 */
    w: number;
    h: number;
    /** 区域色序号（只有地图传），取 `zone-((n-1) % 8 + 1)`。 */
    zone?: number;
    /** 任务层填色（只有攻略传）。传了就不画 `topLine`。 */
    layerFill?: PlanLayer;
    /** 目标层顶边色线（地图的次要 / 附加层）。 */
    topLine?: PlanLayer;
    /** 区域写在方块左上角外侧（攻略的区写在块内左上角），房间写在方块中部。 */
    label?: string;
    /** 方块太窄、`label` 放不下时改写的短名（例如区号「96」）。不给时取 `label` 末尾的编号。完整名字始终在悬停提示里。 */
    short?: string;
    /** 攻略的推进顺序号（第一次到达的顺序），画在区号前。 */
    order?: number;
    /** 攻略里路线不经过的区：颜色更淡。 */
    aside?: boolean;
    badges?: readonly PlanBadge[];
    /** 房间所属区域的 id。 */
    parent?: string;
    /** 按缩放（像素 / 米）显隐。 */
    minZoom?: number;
    maxZoom?: number;
}

export type PlanLinkKind = 'open' | 'passage' | 'weak' | 'security' | 'apex' | 'bulkhead';
export interface PlanLink {
    id: string;
    /** 门所在的方块与对面的方块；未连接门洞没有 `b`。 */
    a: string;
    b?: string;
    /** 门洞中点（米）。 */
    at: PlanPoint;
    /** 门型宽度：4×4 或 8×4。 */
    width: 4 | 8;
    /** 门在 `a` 的哪一侧。 */
    side: PlanSide;
    kind: PlanLinkKind;
    /** 门的游戏内预览图（站内 URL）：画在门洞上的方牌里；不给时方牌里是门型颜色的门图标。 */
    image?: string;
    state?: 'closed' | 'open';
    /** 门上的条件（钥匙卡、电池、警报…）：方牌角上的小角标。 */
    badges?: readonly PlanBadge[];
    /** 悬停提示，例如「安全门 · 北侧 · 8×4」。 */
    label: string;
    /** edit 模式下门洞可接新房间时显示「+」。 */
    connectable?: boolean;
    minZoom?: number;
    maxZoom?: number;
}

export interface PlanIcon {
    id: string;
    x: number;
    z: number;
    /** lucide 图标名（PascalCase，见 plan-glyphs.ts）或 `registerGlyph` 注册的名字。 */
    glyph: string;
    family: PlanFamily;
    label: string;
    /** 游戏内预览图（站内 URL）：给了就代替 `glyph`，原色画、不着色；读不出时退回图标。 */
    image?: string;
    /** 朝向（度，北为 0，顺时针），画一个小三角。 */
    facing?: number;
    /** 空心：候选、睡着的敌人。 */
    hollow?: boolean;
    /** 属于哪一层：图标右上角的小旗。 */
    flag?: PlanLayer;
    /** 配对号：用配对色画，右上角跟圈号。 */
    pair?: number;
    /** 带字标签（入口、撤离）：图标加文字画成一块实心标签，始终显示。 */
    chip?: {text: string; tone: 'entry' | 'exit'};
    /** 关键物件（钥匙卡、任务物品、终端）：画成带底盘和色环的大图钉，远看也一眼认出。 */
    pin?: boolean;
    /** 对象上挂了行为：图标右下角一个行为色小点（几个写在 `label` 里）。 */
    behaviors?: boolean;
    minZoom?: number;
    maxZoom?: number;
}

export interface PlanShape {
    id: string;
    family: PlanFamily;
    stroke: 'solid' | 'dashed';
    fill?: boolean;
    kind: 'circle' | 'polygon';
    center?: PlanPoint;
    radius?: number;
    points?: readonly PlanPoint[];
    label?: string;
    minZoom?: number;
    maxZoom?: number;
}

export interface PlanLine {
    id: string;
    kind: 'relation' | 'route';
    /** relation：起止对象 id（方块、门、图标）。 */
    from?: string;
    to?: string;
    /** route：折线点。 */
    points?: readonly PlanPoint[];
    certain: boolean;
    /** 配对序号（从 1 起），决定配对色与两端编号。 */
    pair?: number;
    label?: string;
}

/**
 * 行为标签（合同 §3.6「行为」）：钉在触发对象（宿主）旁的一块小牌，写这件东西带的行为。
 * 位置由渲染器按宿主自动摆放并避开区名、角标和别的标签，不能拖动；同一宿主的几块标签竖排成一列。
 * 点它时 onPick 收到标签的 id（调用方按「when」意图处理）；关系线的 from / to 可以写标签 id，虚线从标签连出。
 */
export interface PlanTag {
    id: string;
    /** 宿主：方块、门或图标的 id。宿主不存在或当前不显示时标签也不显示。 */
    host: string;
    /** 牌上的短字，例如「触发」「开门时」。 */
    text: string;
    /** 图标名，默认 `Zap`。 */
    glyph?: string;
    /** 含义色，默认 `behavior`。 */
    family?: PlanFamily;
    /** 悬停提示的完整说明。 */
    label: string;
    minZoom?: number;
    maxZoom?: number;
}

export interface PlanScene {
    blocks: readonly PlanBlock[];
    links: readonly PlanLink[];
    icons: readonly PlanIcon[];
    shapes: readonly PlanShape[];
    lines: readonly PlanLine[];
    /** 行为标签，可省略。 */
    tags?: readonly PlanTag[];
}

/** 画布边上被叠层盖住的像素（浮动工具条、底部说明）。 */
export interface PlanInsets {
    top?: number;
    right?: number;
    bottom?: number;
    left?: number;
}
/** fit / frame 的选项。`insets` 只对这一次取景生效，叠加在 setInsets 之上（之后画布尺寸变化重新取景时仍让开）。 */
export interface PlanFrameOptions {
    animate?: boolean;
    padding?: number;
    insets?: PlanInsets;
}

export interface PlanView {
    x: number;
    z: number;
    zoom: number;
}
export type PlanViewSource = 'user' | 'program';
export interface PlanModifiers {
    shift: boolean;
    ctrl: boolean;
    alt: boolean;
}
export interface PlanKeyBinding {
    key: string;
    run: (event: KeyboardEvent) => void;
}

export interface PlanCanvasOptions {
    mode: PlanMode;
    /** 网格（米）：攻略 {minor:1, major:10}；不给就不画网格（地图工坊）。 */
    grid?: {minor?: number; major: number};
    keys?: readonly PlanKeyBinding[];
    /** 地图注册 Space + 拖动平移；攻略不注册（Space 归时间轴）。 */
    spacePan?: boolean;
    focusOverlay?: boolean;
    /** 读屏摘要；焦点叠层的 aria-label。 */
    describe?: (id: string) => string;
    onPick?: (id: string | null, modifiers: PlanModifiers) => void;
    onHover?: (id: string | null) => void;
    onContext?: (id: string | null, point: {x: number; y: number}) => void;
    onPlus?: (linkId: string) => void;
    /** 编辑模式下按住方块拖动：返回 true 表示接手这次拖动（画布不再框选）；之后每次移动给出指针的世界坐标（米），松开给出落点，取消（Esc、指针丢失）给 null。 */
    onBlockDrag?: {start: (id: string, at: PlanPoint) => boolean; move: (at: PlanPoint) => void; end: (at: PlanPoint | null) => void};
    onViewChange?: (view: PlanView, source: PlanViewSource) => void;
    onZoomLevel?: (level: number) => void;
    /** 缩放分级阈值（像素 / 米，升序）；跨级时调 onZoomLevel。 */
    zoomLevels?: readonly number[];
    /** 画布的读屏名称，例如「R2D2 方块图」。 */
    label: string;
    /** fit 不另给 padding 时的留边，也用于第一次有场景时的自动取景（地图工坊要让开压在画布上沿的浮动工具条）。默认 0.08。 */
    fitPadding?: number;
}
