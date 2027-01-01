import type {MapAddRequest} from '../place/map-add-context.ts';
import type {EditorCanvasTool} from '../../../shared/editor/definition.ts';
import type {RoomPlacement} from '../../../forge/map/map-placement.ts';
import {MapSlice} from './map-slice.ts';
import type {MapSelection} from './map-selection.ts';
import type {MapFixedTaskObject, MapProject} from '../../../forge/map/map-types.ts';
import type {ObjectiveContext} from '../../../forge/map/map-native-objective-context.ts';
import type {MapConnectorIssue} from '../../../shared/render/map-view-connectors.ts';
import type {MapView, MapViewFocusTarget, MapViewTeleport} from '../../../shared/render/map-view.ts';
import {mapPanels, type MapPanelId} from '../../../forge/page-routes.ts';

/** 地图页的视图片：画面、画布模式、3D 预览、图层、左栏停在哪一页与各种「带到眼前」的请求。视图不进撤销历史，
 *  也不写进作品；换一件作品时由根 state 复位。画面（作品库、Rundown 页、一关）由地址决定，不在这里。 */

/** 画布版式：只看结构图、只看 3D、结构图与 3D 并排。 */
export type MapLayout = '2d' | '3d' | 'split';
const layoutKey = 'forge.map.layout';
/** 这个浏览器上次选的版式；没选过或读不到（隐私窗口、清过站点数据）就是只看结构图，不白白下载 3D。 */
function storedLayout(): MapLayout {
    try {
        const value = localStorage.getItem(layoutKey);
        if (value === '3d' || value === 'split') return value;
    } catch {
        /* 读不到就用默认 */
    }
    return '2d';
}
export function rememberLayout(layout: MapLayout): void {
    try {
        localStorage.setItem(layoutKey, layout);
    } catch {
        /* 记不住不影响使用 */
    }
}
/** 区卡片里的四类对象。 */
export type MapDiagramGroup = 'enemy' | 'supply' | 'mission' | 'terminal';
/** 左栏 8 页（`mapPanels`，地址的 `panel` 取值）按内容命名（图标栏的顺序）：房间与区域、简报、开局与补给、目标与撤离、
 *  敌人与波次、灯光与环境、触发与变量、检查。顶栏「检查」打开最后一页。
 *  「把左栏带到某一页」的请求：8 页之一，另有两个还在别的车道文件里发出的旧请求名——`outline` 就是「房间与区域」；
 *  `level` 是 `openLevelRow` 的第一步，真正落到哪一页由随后那一行（`mapLevelRowPanel`）决定。
 *  map-state、视口与检查器的调用方改成 8 页的 id 以后，这两个名字一起删掉。 */
export type MapLibraryPanel = MapPanelId | 'outline' | 'level';
/** 请求落到哪一页；`level` 要等那一行，返回 null。 */
export function resolveMapPanel(request: string | null | undefined): MapPanelId | null {
    if (request === 'outline') return 'rooms';
    if (request === 'briefing') return 'environment';
    if (request === 'startup') return 'enemies';
    return (mapPanels as readonly string[]).includes(request ?? '') ? (request as MapPanelId) : null;
}
/** 整关的一项设置（问题、检查器与地址打开它时用的名字）。每一项只在一个面板里：`mapLevelRowPanel` 说在哪一页；
 *  `mapLevelRowDialogs` 里的几项在面板上只是一行摘要，点开是弹窗（宽弹窗由弹窗车道接管，行名就是两边的约定）。 */
export type MapLevelRow =
    | 'briefing'
    | 'startup'
    | 'objectives'
    | 'exit'
    | 'waves'
    | 'global-wave'
    | 'teleport'
    | 'globals'
    | 'balance'
    | 'bots'
    | 'carry-on-back'
    | 'cargo'
    | 'generation';
export const mapLevelRows: readonly MapLevelRow[] = [
    'briefing',
    'startup',
    'objectives',
    'exit',
    'waves',
    'global-wave',
    'teleport',
    'globals',
    'balance',
    'bots',
    'carry-on-back',
    'cargo',
    'generation'
];
export const mapLevelRowPanel: Readonly<Record<MapLevelRow, MapPanelId>> = {
    briefing: 'environment',
    startup: 'enemies',
    balance: 'enemies',
    bots: 'enemies',
    'carry-on-back': 'enemies',
    cargo: 'enemies',
    objectives: 'objectives',
    exit: 'objectives',
    waves: 'enemies',
    'global-wave': 'enemies',
    teleport: 'triggers',
    globals: 'triggers',
    generation: 'rooms'
};
export const mapLevelRowDialogs: ReadonlySet<MapLevelRow> = new Set(['objectives', 'global-wave', 'balance', 'bots', 'carry-on-back', 'cargo']);
/** 目标弹窗的两页：做什么任务、任务物放在哪；撤离点是「目标与撤离」最后一张卡自己的一行。 */
export type MapGoalTab = 'task' | 'placement' | 'exit';
/** 顶栏「检查」大面板的三页：路线、平衡、改动。 */
export type MapProblemsTab = 'route' | 'balance' | 'changes';
/** 区域检查器「区域内容」里的几行。 */
export type MapZoneSection = 'enemies' | 'resources' | 'objects' | 'models' | 'terminals' | 'triggers' | 'systems';
/** 画布下方抽屉的三页：整关的波次清单、随机敌人规则（刷怪表）、连接图。 */
export type MapDrawerTab = 'waves' | 'spawns' | 'connections';

/** 3D 视图桥：按相机位置读取当前漫游房间，给看图工具读场景；视图本身由舞台组件持有。 */
export interface MapViewBridge {
    currentRoomId?(): string | null;
    teleport?(targets: readonly {id: string; type: string}[]): MapViewTeleport | undefined;
    /** 已同步完这份工程的 3D 视图；还没建好或正在重画时为 null。 */
    scene?(): MapView | null;
    focusTarget?(selection: MapSelection): MapViewFocusTarget | null;
}

export class MapViewSlice extends MapSlice {
    roomTool: (EditorCanvasTool & {fromRoomId?: string}) | null = null;
    roomPreview: RoomPlacement | null = null;
    setRoomPreview = (placement: RoomPlacement | null) => {
        if (placement === this.roomPreview) return;
        this.roomPreview = placement;
        this.emit();
    };
    layout: MapLayout = storedLayout();
    /** 窄屏（堆叠、手机）放不下并排：已选的并排只显示结构图，切换条只给 2D 和 3D 两项。 */
    narrow = false;
    /** 此刻真正显示的版式。 */
    get shown(): MapLayout {
        if (this.roomTool) return '2d';
        return this.narrow && this.layout === 'split' ? '2d' : this.layout;
    }
    setNarrow = (narrow: boolean): void => {
        if (this.narrow === narrow) return;
        this.narrow = narrow;
        this.emit();
    };
    /** 3D 视图已被要求；加载失败或取消后复位，3D 窗格显示重试页。 */
    previewRequested = this.layout !== '2d';
    /** 递增即丢弃 3D 视图（舞台组件按它重建）。 */
    viewGeneration = 0;
    /** 递增即适配视图（结构图与 3D 都读它）。 */
    frameToken = 0;
    /** 环境页里选中的雾阶段：雾面高度（相对地面，米）与颜色。2D 压暗雾面以下的房间，3D 画一张半透明雾面；不进作品。 */
    fogStage: {id: string; height: number | null; color: string} | null = null;
    roomJump: {id: string; token: number} | null = null;
    /** 请求在「触发与变量」页的行为清单里选中并滚到某一项（行为库引用 id）；`token` 每加一是一次请求。 */
    ledgerFocus: {id: string; token: number} | null = null;
    focusLedgerBehavior = (id: string): void => {
        this.ledgerFocus = {id, token: (this.ledgerFocus?.token ?? 0) + 1};
        this.emit();
    };
    /** 左栏最近一次被请求到哪一页；外壳按它切左栏页（`showLibrary`）。 */
    library: MapLibraryPanel = 'rooms';
    addRequest: MapAddRequest | null = null;
    addToken = 0;
    /** 请求打开整关的一项（`mapLevelRowPanel` 说在哪一页）：`token` 每加一是一次请求；`field` 是弹窗里要滚到眼前并聚焦的字段
     *  （`data-editor-field` 的值，或一个选择器）。 */
    levelRow: {row: MapLevelRow; field: string | null; token: number} | null = null;
    problemsTab: MapProblemsTab = 'route';
    goalTab: MapGoalTab = 'task';
    /** 去任务页补需求后返回同一设备；数量仍只读取任务，导航意图不进入作品。 */
    taskPlacement: {device: MapFixedTaskObject['kind']; roomId: string | null; roleKey?: string; objective?: ObjectiveContext} | null = null;
    /** 请求打开区域检查器里「区域内容」的某一行：数字每加一次是一次请求。 */
    sectionRequest: MapZoneSection = 'enemies';
    revealSection = 0;
    /** 画布下方抽屉：按需打开，不常驻——每次打开一关都是收着的；「敌人与波次」、问题定位与波次的入口展开它并翻到某一页。 */
    drawerOpen = false;
    drawerTab: MapDrawerTab = 'waves';
    /** 连接页里展开成各个物品的机关（其余折成一个节点）。 */
    connectionsExpanded: ReadonlySet<string> = new Set();
    /** 抽屉标题栏的「新建波次」：波次页挂着时打开新建弹窗。 */
    creatingWave = false;
    boardFocus: {id: string; control: string} | null = null;
    viewBridge: MapViewBridge | null = null;
    connectorIssues: {project: MapProject; issues: readonly MapConnectorIssue[]} | null = null;
    setConnectorIssues(project: MapProject, issues: readonly MapConnectorIssue[]): void {
        this.connectorIssues = {project, issues};
        this.emit();
    }
    /** 「新建 Rundown」弹窗开着：作品库的按钮与 Alt+Shift+N 在任何画面都打开同一个。 */
    creatingRundown = false;

    /** 从行为工坊来挂一份行为、正在点选对象：能挂的对象（选中形式），平面图只点亮它们。 */
    hostPick: readonly MapSelection[] | null = null;
    setHostPick = (selections: readonly MapSelection[] | null): void => {
        this.hostPick = selections;
        this.emit();
    };

    /** 机关表单正在地图上点一个对象：状态条的说明与取消；hostPick 同时点亮能选的对象。 */
    slotPick: {label: string; cancel: () => void} | null = null;
    setSlotPick = (pick: {label: string; cancel: () => void} | null): void => {
        this.slotPick = pick;
        this.emit();
    };
    /** 打开的机关面板：copy 为真时是「复制到别的地方」的表单。 */
    mechanism: {feature: string; copy: boolean} | null = null;
    openMechanism = (feature: string, copy = false): void => {
        this.mechanism = {feature, copy};
        this.emit();
    };
    closeMechanism = (): void => {
        if (!this.mechanism) return;
        this.mechanism = null;
        this.emit();
    };

    frameView = (): void => {
        this.frameToken++;
        this.emit();
    };
    setFogStage = (stage: {id: string; height: number | null; color: string} | null): void => {
        const current = this.fogStage;
        if (current === stage || (current && stage && current.id === stage.id && current.height === stage.height && current.color === stage.color)) return;
        this.fogStage = stage;
        this.emit();
    };
    setDrawer = (open: boolean, tab: MapDrawerTab = this.drawerTab): void => {
        if (this.drawerOpen === open && this.drawerTab === tab) return;
        this.drawerOpen = open;
        this.drawerTab = tab;
        this.emit();
    };
    /** 打开连接页（机关面板的「看流程图」调这个）；给了机关就把它展开看内部。 */
    openConnections = (featureId?: string): void => {
        if (featureId) this.connectionsExpanded = new Set([...this.connectionsExpanded, featureId]);
        this.drawerOpen = true;
        this.drawerTab = 'connections';
        this.emit();
    };
    toggleConnectionFeature = (featureId: string): void => {
        const next = new Set(this.connectionsExpanded);
        if (!next.delete(featureId)) next.add(featureId);
        this.connectionsExpanded = next;
        this.emit();
    };
    setCreatingWave = (open: boolean): void => {
        if (this.creatingWave === open) return;
        this.creatingWave = open;
        this.emit();
    };
    setProblemsTab = (tab: MapProblemsTab): void => {
        if (this.problemsTab === tab) return;
        this.problemsTab = tab;
        this.emit();
    };
    requestPreview = (): void => {
        this.previewRequested = true;
        this.emit();
    };
    setCreatingRundown = (open: boolean): void => {
        if (this.creatingRundown === open) return;
        this.creatingRundown = open;
        this.emit();
    };
    consumeBoardFocus = () => {
        const focus = this.boardFocus;
        this.boardFocus = null;
        return focus;
    };
    /** 打开另一件作品或另一关：视图回到初始（版式用这个浏览器上次选的），只保留图层开关（读者的习惯）。 */
    reset(): void {
        this.roomTool?.cancel();
        this.library = 'rooms';
        this.connectorIssues = null;
        this.layout = storedLayout();
        this.previewRequested = this.layout !== '2d';
        this.viewGeneration++;
        this.roomJump = null;
        this.goalTab = 'task';
        this.levelRow = null;
        this.problemsTab = 'route';
        this.addRequest = null;
        this.addToken++;
        this.taskPlacement = null;
        this.creatingWave = false;
        this.drawerOpen = false;
        this.connectionsExpanded = new Set();
        this.fogStage = null;
        this.slotPick = null;
        this.hostPick = null;
        this.mechanism = null;
    }
}
