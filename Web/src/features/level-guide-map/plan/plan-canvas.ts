import {
    Application,
    Assets,
    BitmapFont,
    Cache,
    BitmapText,
    Container,
    Graphics,
    GraphicsContext,
    Rectangle,
    Sprite,
    Texture,
    TilingSprite,
    type Ticker
} from 'pixi.js';
// 线上站点的 CSP 不允许 unsafe-eval：pixi 默认用 new Function 生成着色器与 uniform 同步代码，没有这个模块渲染器建不起来。
import 'pixi.js/unsafe-eval';
import './plan.css';
import {t} from '../../../shared/i18n/i18n.ts';
import {createListeners} from '../../../forge/lib/listeners.ts';
import {evictOnFailure} from '../../../forge/storage/transaction-settle.ts';
import {PlanCamera} from './plan-camera.ts';
import {buildGlyphAtlas, type PlanGlyphAtlas} from './plan-glyphs.ts';
import {MOTION} from './plan-motion.ts';
import {mix, prefersReducedMotion, readPlanTheme, watchReducedMotion, watchTheme, type PlanTheme} from './plan-theme.ts';
import type {
    PlanBadge,
    PlanBlock,
    PlanCanvasOptions,
    PlanFamily,
    PlanFrameOptions,
    PlanIcon,
    PlanInsets,
    PlanLine,
    PlanLink,
    PlanPoint,
    PlanScene,
    PlanShape,
    PlanTag,
    PlanView,
    PlanViewSource
} from './plan-types.ts';
import {jsonEqual} from '../../../forge/json.ts';

/** 压暗值：地图与攻略只有这一个，调用方只说压暗哪些。 */
export const PLAN_DIM = 0.35;
export type PlanFontKind = 'sans' | 'zone' | 'mono' | 'bold';
const FONT_SANS = 'sans',
    FONT_ZONE = 'zone',
    FONT_MONO = 'mono',
    FONT_BOLD = 'bold';

/**
 * 位图字体是 pixi 的全局资源：同一页上的几张画布（地图 2D、攻略模块页的缩略图）共用一套。
 * 按「分辨率 + 字体族」各装一套、引用计数，最后一张用它的画布销毁后才卸载；从不卸载别的画布还在用的字体
 * （以前每张画布建立时都先卸载再重装，另一张画布的文字纹理被释放，渲染时报 addressModeU 空指针）。
 */
interface FontSet {
    key: string;
    users: number;
    names: Record<PlanFontKind, string>;
}
const fontSets = new Map<string, FontSet>();
let fontSerial = 0;
/**
 * WebGL 上下文丢失时（GPU 进程重启、显存回收），浏览器常把加速的 2D 画布一起清空：位图字体页与图标图集只剩空白。
 * 恢复后换一代字体（key 带上代数），各画布各自重装，不复用已经空白的那一套。
 */
let fontGeneration = 0;
function acquireFonts(fontSans: string, fontMono: string, resolution: number): FontSet {
    const key = [resolution, fontSans, fontMono, fontGeneration].join('|');
    let set = fontSets.get(key);
    if (!set) {
        // 名字跳过已经装过的（同一页上另一份模块实例装的也算）。
        let n = ++fontSerial;
        while (Cache.has(`plan-sans-${n}-bitmap`)) n = ++fontSerial;
        const names: Record<PlanFontKind, string> = {sans: 'plan-sans-' + n, zone: 'plan-zone-' + n, mono: 'plan-mono-' + n, bold: 'plan-bold-' + n};
        const chars = [[' ', '~']] as [string, string][];
        BitmapFont.install({name: names.sans, style: {fontFamily: fontSans, fontSize: 12, fontWeight: '500', fill: '#ffffff'}, resolution, chars});
        BitmapFont.install({name: names.zone, style: {fontFamily: fontSans, fontSize: 15, fontWeight: '700', fill: '#ffffff'}, resolution, chars});
        BitmapFont.install({name: names.bold, style: {fontFamily: fontSans, fontSize: 13, fontWeight: '700', fill: '#ffffff'}, resolution, chars});
        BitmapFont.install({name: names.mono, style: {fontFamily: fontMono, fontSize: 12, fontWeight: '500', fill: '#ffffff'}, resolution, chars});
        set = {key, users: 0, names};
        fontSets.set(key, set);
    }
    set.users++;
    return set;
}
function releaseFonts(set: FontSet) {
    if (--set.users > 0) return;
    fontSets.delete(set.key);
    for (const name of Object.values(set.names)) BitmapFont.uninstall(name);
}
const ICON_PX = 16,
    BADGE_ICON_PX = 20,
    BADGE_IMAGE_PX = 26,
    BADGE_H = 28,
    BADGE_FONT_PX = 17,
    PICK_MIN_PX = 14,
    ZONE_PAD_PX = 8,
    PLUS_PX = 14;
/** 地图区域的表头：区名小牌和它后面的区域汇总（每种物资 / 敌人一格）排成一条，高度一致。 */
const HEAD_H = 22,
    HEAD_IMAGE_PX = 18,
    HEAD_ICON_PX = 14,
    HEAD_FONT_PX = 13,
    HEAD_GAP = 3;
/**
 * 门：一块压在门洞墙线上的小方牌，里面是那扇门的游戏内预览图（门型就看图：安全门、Apex 门、隔离门长得不一样），
 * 方牌本身对所有门一样。方牌边长随缩放等比变化（门宽 × DOOR_SCALE），夹在 DOOR_MIN_PX 与 DOOR_MAX_PX 之间，拉多远都不消失。
 * 门上的条件是方牌角上的小角标，拉到 DOOR_CORNER_ZOOM（像素 / 米）以下收起，条件仍在悬停提示里。
 */
const DOOR_MIN_PX = 16,
    DOOR_MAX_PX = 30,
    DOOR_SCALE = 1.1,
    DOOR_IMAGE_INSET = 3,
    DOOR_CORNER_ZOOM = 1.5,
    CORNER_H = 15,
    CORNER_ICON_PX = 11,
    CORNER_FONT_PX = 11,
    CORNERS_SHOWN = 4;
/** 角标里的预览图：同一张图整页只读一次；预览图四周是背景，裁掉一圈边，让物件本身占满角标高度。 */
const BADGE_IMAGE_TRIM = 0.12;
const badgeImages = new Map<string, Promise<Texture>>();
function loadBadgeImage(url: string): Promise<Texture> {
    let pending = badgeImages.get(url);
    if (!pending) {
        pending = Assets.load<Texture>({src: url, parser: 'texture'}).then(full => {
            const {width, height} = full.frame,
                dx = width * BADGE_IMAGE_TRIM,
                dy = height * BADGE_IMAGE_TRIM;
            return new Texture({source: full.source, frame: new Rectangle(full.frame.x + dx, full.frame.y + dy, width - dx * 2, height - dy * 2)});
        });
        badgeImages.set(url, pending);
        void evictOnFailure(pending, () => badgeImages.delete(url)); // 徽章图读不出：不缓存失败，下次重画时重试
    }
    return pending;
}
/** 攻略区块的标题条高度（屏幕像素）与关键物件图钉的尺寸。 */
const HEADER_PX = 30,
    PIN_PX = 34,
    PIN_ICON_PX = 19,
    ICON_IMAGE_PX = 26;
/** 入口 / 撤离标签的高度、离真实位置的距离（标签浮在位置上方，下面一根小尖指着位置），与它们所在的层级。 */
const CHIP_H = 22,
    CHIP_LIFT = 12,
    CHIP_Z = 20;
/** 一个宿主旁边直接排出的行为标签最多几块；再多就合成「+N」。 */
const TAGS_SHOWN = 3;
/** 配对色：一对一种颜色，两端还有同一个编号，不靠颜色也能配对。 */
export const PAIR_FAMILIES: readonly PlanFamily[] = ['weapon', 'behavior', 'model', 'room', 'mechanism'];
const CIRCLED = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳';
export const pairNumber = (pair: number) => CIRCLED[pair - 1] ?? String(pair);

interface Rect {
    x0: number;
    z0: number;
    x1: number;
    z1: number;
}
interface BadgeView {
    data: PlanBadge;
    root: Container;
    plate: Sprite;
    icon: Sprite | null;
    text: BitmapText | null;
    width: number;
    height: number;
}
interface BlockView {
    data: PlanBlock;
    fill: Sprite;
    outline: Graphics;
    outline2: Graphics | null;
    top: Sprite | null;
    label: BitmapText | null;
    /** 方块太窄时代替 label 的短名。 */
    short: BitmapText | null;
    badges: BadgeView[];
    overflow: BitmapText | null;
    rect: Rect;
    filled: boolean;
    visible: boolean;
    order?: {plate: Sprite; number: BitmapText};
    /** 攻略区块：卡片投影、标题条、路线外区块的斜线。 */
    card?: {shadow: Sprite; header: Sprite | null; hatch: TilingSprite | null; floor: TilingSprite | null};
    /** 地图区域名的底牌（区域色实心）：和区域汇总排成一条表头，贴在区域框的上沿外侧（放不下时换到下沿或框内）。 */
    tag?: Sprite;
    /** 地图区域表头的底条（区域色淡底），从区名小牌一直垫到最后一格汇总。 */
    strip?: Sprite;
    /** 表头此刻的屏幕矩形 [x0, y0, x1, y1]：点表头选中这一区。 */
    head?: [number, number, number, number] | null;
}
interface LinkView {
    data: PlanLink;
    /** 屏幕层里这扇门的唯一一个对象：方牌、预览图与角标都在里面。 */
    root: Container;
    plate: Graphics;
    picture: Sprite | null;
    imaged: boolean;
    /** 方牌此刻的边长（像素），变了才重画。 */
    side: number;
    /** 方牌角上的条件角标（位置相对 root）。 */
    badges: BadgeView[];
    plus: Sprite | null;
    rect: Rect;
    /** 此刻的屏幕矩形 [x0, y0, x1, y1]（方牌含角标）；不显示时为 null。 */
    box: [number, number, number, number] | null;
    cornered: boolean;
    open: boolean;
    visible: boolean;
}
interface IconView {
    data: PlanIcon;
    root: Container;
    sprite: Sprite;
    imaged?: boolean;
    facing: Sprite | null;
    flag: Sprite | null;
    text: BitmapText | null;
    visible: boolean;
    chip?: {plate: Sprite; label: BitmapText; tick: Sprite; dot: Sprite; width: number; below: boolean};
    pairText?: BitmapText;
    behaviors?: Sprite;
    pin?: {
        disc: Sprite;
        ring: Sprite;
        badge: Sprite | null;
        number: BitmapText | null;
        /** 图钉让开名牌时：原位置的小点和指过去的细线。 */
        anchor: Sprite;
        leader: Sprite;
    };
}
interface ShapeView {
    data: PlanShape;
    graphics: Graphics;
    visible: boolean;
}
interface TagView {
    data: PlanTag;
    badge: BadgeView;
    edge: Sprite;
    visible: boolean;
}

export interface PlanCanvas {
    /** pixi 初始化完成。WebGL 不可用时不 resolve：画布内显示唯一一份错误与「重试」，重试成功后才 resolve。 */
    readonly ready: Promise<void>;
    setScene(scene: PlanScene): void;
    setSelection(state: {selected?: readonly string[]; hovered?: string | null; dimmed?: readonly string[]}): void;
    /** 聚光：点亮这些方块、门、图标（聚光区块里的图标一起亮），其余压暗；聚光区块描琥珀边、标题条染琥珀。传 null 取消。 */
    setSpotlight(ids: readonly string[] | null): void;
    /** 画布边上被叠层盖住的像素：fit / frame 让开这一圈（常驻；单次取景另加的见 PlanFrameOptions.insets）。 */
    setInsets(insets: PlanInsets): void;
    /** 平时隐藏的连线：给出要显示哪些（或全部）。 */
    setVisibleLines(ids: readonly string[] | 'all'): void;
    /** 播放时覆盖门的开关状态（不改场景）。传空表恢复场景里的状态。 */
    setLinkStates(states: ReadonlyMap<string, 'open' | 'closed'>): void;
    /** 播放时标记已完成的图标（拿走的钥匙卡、完成的目标）：画成空心。传空表恢复。 */
    setIconStates(states: ReadonlyMap<string, 'done'>): void;
    /** 把这些对象（不给就是整张图）装进画面；options.insets 让开浮动工具条等叠层。 */
    fit(ids?: readonly string[], options?: PlanFrameOptions): void;
    focus(id: string, options?: {animate?: boolean}): void;
    /** 让一块范围（米，[x, z, 宽, 高]，x/z 为左下角）装进画面。 */
    frame(rect: readonly [number, number, number, number], options?: PlanFrameOptions): void;
    setView(view: PlanView, options?: {animate?: boolean; duration?: number}): void;
    getView(): PlanView;
    /** 镜头变化（用户拖动、滚轮或程序设置）。 */
    onViewChange(listener: (view: PlanView, source: PlanViewSource) => void): () => void;
    /** 方块或门当前的矩形（米），写进 out：[x0, z0, x1, z1]；图标给出零大小的点。找不到返回 false。 */
    rectOf(id: string, out: Float64Array | number[]): boolean;
    /** 世界坐标（米）→ 画布像素，写进 out，不分配。 */
    worldToScreen(x: number, z: number, out: {x: number; y: number}): void;
    readonly zoom: number;
    readonly size: {width: number; height: number};
    /** 挂一个调用方自己的 pixi 容器。world：坐标为米（y = −z）；screen：坐标为画布像素，每帧由调用方自己摆。 */
    mountLayer(container: Container, options: {z: number; space: 'world' | 'screen'}): () => void;
    /** 共用渲染循环。调用方的动画挂在这里，不另开循环。 */
    readonly ticker: Ticker;
    /** 请求渲染循环持续运行（播放中）。key 是调用方自己的标识。 */
    hold(key: object, active: boolean): void;
    /** 画一帧（静态改动后）。 */
    invalidate(): void;
    readonly theme: PlanTheme;
    glyph(name: string): Texture;
    /** 这张画布的位图字体名（调用方自己的 BitmapText 用它，ready 之后才有）。 */
    font(kind: PlanFontKind): string;
    onThemeChange(listener: () => void): () => void;
    readonly reducedMotion: boolean;
    onReducedMotionChange(listener: (reduced: boolean) => void): () => void;
    /** 离屏导出当前画面（作品卡缩略图、攻略模块页）。 */
    toImage(): Promise<HTMLCanvasElement>;
    destroy(): void;
}

/** 标准导航键（方向键平移、+/− 缩放、Home 回全图、F 聚焦选中），调用方按需注册。 */
export function planNavigationKeys(canvas: () => PlanCanvas | null, selected: () => string | null) {
    const pan = (dx: number, dz: number) => () => {
        const c = canvas();
        if (!c) return;
        const v = c.getView(),
            step = 80 / v.zoom;
        c.setView({x: v.x + dx * step, z: v.z + dz * step, zoom: v.zoom}, {animate: true, duration: MOTION.fade});
    };
    const zoom = (factor: number) => () => {
        const c = canvas();
        if (!c) return;
        const v = c.getView();
        c.setView({...v, zoom: v.zoom * factor}, {animate: true, duration: MOTION.fade});
    };
    return [
        {key: 'ArrowLeft', run: pan(-1, 0)},
        {key: 'ArrowRight', run: pan(1, 0)},
        {key: 'ArrowUp', run: pan(0, 1)},
        {key: 'ArrowDown', run: pan(0, -1)},
        {key: '+', run: zoom(1.25)},
        {key: '=', run: zoom(1.25)},
        {key: '-', run: zoom(0.8)},
        {key: 'Home', run: () => canvas()?.fit(undefined, {animate: true})},
        {
            key: 'f',
            run: () => {
                const id = selected();
                if (id) canvas()?.focus(id, {animate: true});
            }
        }
    ];
}

const rectOf = (x: number, z: number, w: number, h: number): Rect => ({x0: x - w / 2, z0: z - h / 2, x1: x + w / 2, z1: z + h / 2});
const overlaps = (a: Rect, b: Rect) => a.x0 < b.x1 && b.x0 < a.x1 && a.z0 < b.z1 && b.z0 < a.z1;
const inRect = (r: Rect, x: number, z: number, pad = 0) => x >= r.x0 - pad && x <= r.x1 + pad && z >= r.z0 - pad && z <= r.z1 + pad;
const visibleAt = (zoom: number, item: {minZoom?: number; maxZoom?: number}) =>
    (item.minZoom === undefined || zoom >= item.minZoom) && (item.maxZoom === undefined || zoom < item.maxZoom);
const same = (a: unknown, b: unknown) => jsonEqual(a, b);
const isDoor = (kind: PlanLink['kind']) => kind === 'weak' || kind === 'security' || kind === 'apex' || kind === 'bulkhead';

export function createPlanCanvas(host: HTMLElement, options: PlanCanvasOptions): PlanCanvas {
    host.classList.add('plan-host');
    if (!host.hasAttribute('tabindex')) host.tabIndex = 0;
    host.setAttribute('role', 'application');
    host.setAttribute('aria-label', options.label);
    const app = new Application();
    const camera = new PlanCamera();
    const world = new Container(),
        grid = new Container(),
        shadowLayer = new Container(),
        zonesLayer = new Container(),
        roomsLayer = new Container(),
        shapesLayer = new Container();
    const screen = new Container(),
        linesLayer = new Graphics(),
        lineLabels = new Container(),
        labelsLayer = new Container(),
        badgesLayer = new Container(),
        iconsLayer = new Container(),
        doorsLayer = new Container(),
        marks = new Graphics(),
        plusLayer = new Container();
    /** 入口 / 撤离标签与行为标签：压在调用方的动画层（队员点，z = 10）之上，不被经过的队员挡住。 */
    const chipsLayer = new Container(),
        tagsLayer = new Container();
    chipsLayer.zIndex = tagsLayer.zIndex = CHIP_Z;
    screen.sortableChildren = true;
    let gridMinor: TilingSprite | null = null,
        gridMajor: TilingSprite | null = null;
    let theme: PlanTheme = readPlanTheme(host);
    let atlas: PlanGlyphAtlas | null = null;
    const blocks = new Map<string, BlockView>(),
        links = new Map<string, LinkView>(),
        icons = new Map<string, IconView>(),
        shapes = new Map<string, ShapeView>(),
        tags = new Map<string, TagView>();
    /** 这张画布用过的字体（主题换了字体族时多一套）；销毁时一起归还。 */
    const fontsHeld: FontSet[] = [];
    let fonts: FontSet | null = null;
    let lines: readonly PlanLine[] = [];
    let scene: PlanScene = {blocks: [], links: [], icons: [], shapes: [], lines: []};
    let selected = new Set<string>(),
        hovered: string | null = null,
        dimmed = new Set<string>(),
        visibleLines: Set<string> | 'all' = new Set();
    /** 聚光：给了就点亮这些对象、压暗其余（攻略播放的当前步骤）。 */
    let spotlight: Set<string> | null = null;
    let hatchTexture: Texture | null = null,
        floorTexture: Texture | null = null;
    let linkStates: ReadonlyMap<string, 'open' | 'closed'> = new Map();
    let iconStates: ReadonlyMap<string, 'done'> = new Map();
    const holds = new Set<object>();
    const sizeView = {width: 1, height: 1};
    const viewListeners = createListeners<[PlanView, PlanViewSource]>();
    const themeListeners = createListeners(),
        motionListeners = createListeners<[boolean]>();
    let reduced = prefersReducedMotion();
    let destroyed = false,
        initialized = false,
        fitted = false,
        lastZoomLevel = -1,
        cameraDirty = true,
        lastNotified = {x: NaN, z: NaN, zoom: NaN};
    const unitRect = new GraphicsContext().rect(0, 0, 1, 1).stroke({width: 1, color: 0xffffff, pixelLine: true});
    const tip = document.createElement('div');
    tip.className = 'plan-tip';
    tip.setAttribute('role', 'tooltip');
    const live = document.createElement('div');
    live.className = 'plan-live';
    live.setAttribute('aria-live', 'polite');
    const focusLayer = document.createElement('div');
    focusLayer.className = 'plan-focus';
    host.append(tip, live);
    if (options.focusOverlay) host.append(focusLayer);
    let focusZone: string | null = null;

    const familyColor = (family: PlanFamily) => theme.family[family];
    const pairColor = (pair: number) => familyColor(PAIR_FAMILIES[(pair - 1) % PAIR_FAMILIES.length]!);
    const zoneColor = (n: number) => theme.zone[(((n - 1) % 8) + 8) % 8]!;

    // ---------- 文字 ----------
    const installFonts = () => {
        // 同一套字体（分辨率与字体族都没变）直接沿用；变了就另取一套，旧的留到销毁时再还（调用方的文字可能还在用）。
        const resolution = Math.max(1, window.devicePixelRatio || 1),
            key = [resolution, theme.fontSans, theme.fontMono, fontGeneration].join('|');
        if (fonts?.key === key) return;
        fonts = fontsHeld.find(set => set.key === key) ?? null;
        if (!fonts) {
            fonts = acquireFonts(theme.fontSans, theme.fontMono, resolution);
            fontsHeld.push(fonts);
        }
    };
    const text = (value: string, font: PlanFontKind, size: number, color: number) => {
        const label = new BitmapText({text: value, style: {fontFamily: fonts!.names[font], fontSize: size}});
        label.tint = color;
        return label;
    };

    // ---------- 角标 ----------
    /** 角标。`head` 是地图区域表头里的汇总格：矮一号、字小一号，和区名小牌同高。 */
    const badge = (data: PlanBadge, head = false): BadgeView => {
        const H = head ? HEAD_H : BADGE_H,
            imagePx = head ? HEAD_IMAGE_PX : BADGE_IMAGE_PX,
            iconPx = head ? HEAD_ICON_PX : BADGE_ICON_PX;
        const root = new Container(),
            plate = new Sprite(Texture.WHITE);
        plate.tint = theme.panel;
        plate.alpha = 0.95;
        root.addChild(plate);
        let x = head ? 4 : 5,
            icon: Sprite | null = null,
            label: BitmapText | null = null;
        // 危险角标（警报门、血门）与配对角标（钥匙卡门）反色实心：彩底、底色字，远看也一眼认出。
        const solid = data.family === 'danger' || !!data.pair,
            base = data.pair ? pairColor(data.pair) : familyColor(data.family ?? 'neutral'),
            color = solid ? theme.stage : base;
        if (solid) {
            plate.tint = base;
            plate.alpha = 1;
        }
        if (data.image) {
            // 游戏内预览图（敌人头像、物资）：不着色，读进来之前是一块空位，读到后补画。读失败时退回图标。
            const picture = new Sprite(Texture.EMPTY),
                at = x,
                glyph = data.glyph;
            picture.width = picture.height = imagePx;
            picture.position.set(at - (head ? 1 : 2), (H - imagePx) / 2);
            root.addChild(picture);
            x += imagePx + (head ? 2 : 0);
            void loadBadgeImage(data.image).then(
                texture => {
                    if (destroyed || picture.destroyed) return;
                    picture.texture = texture;
                    picture.width = picture.height = imagePx;
                    cameraDirty = true;
                    invalidate();
                },
                () => {
                    if (destroyed || picture.destroyed || !glyph || !atlas) return;
                    picture.texture = atlas.get(glyph);
                    picture.tint = color;
                    picture.width = picture.height = iconPx;
                    picture.position.set(at, (H - iconPx) / 2);
                    cameraDirty = true;
                    invalidate();
                }
            );
            icon = picture;
        } else if (data.glyph && atlas) {
            icon = new Sprite(atlas.get(data.glyph));
            icon.width = icon.height = iconPx;
            icon.tint = color;
            icon.position.set(x, (H - iconPx) / 2);
            root.addChild(icon);
            x += iconPx + 3;
        }
        // 配对号写成粗体数字（圈号在小字号下糊成一团）；提示与步骤里仍写圈号。
        const value = [data.text, data.pair ? String(data.pair) : ''].filter(Boolean).join(' ');
        if (value) {
            label = text(value, FONT_BOLD, head ? HEAD_FONT_PX : BADGE_FONT_PX, solid ? color : theme.fg1);
            label.position.set(x, Math.round((H - label.height) / 2));
            root.addChild(label);
            x += label.width + 1;
        }
        const width = Math.ceil(x + (head ? 4 : 5));
        plate.width = width;
        plate.height = H;
        return {data, root, plate, icon, text: label, width, height: H};
    };

    // ---------- 方块 ----------
    /**
     * 卡片：攻略的区块与地图的房间同一种画法——亮底、投影、顶部标题条（名字写在条里）、2 m 地面格。
     * 攻略里路线上的区是亮底卡片（任务层只染一点底色和顶边），路线外的区是透明底加斜线。
     */
    const cardBase = () => (theme.dark ? mix(theme.panel, theme.fg1, 0.07) : theme.panel);
    const cardHeader = () => mix(cardBase(), theme.fg1, theme.dark ? 0.06 : 0.045);
    const blockFill = (data: PlanBlock) =>
        data.kind === 'room'
            ? cardBase()
            : data.layerFill
              ? data.aside
                  ? theme.stage
                  : data.layerFill === 'main'
                    ? cardBase()
                    : mix(cardBase(), theme.layer[data.layerFill], 0.1)
              : data.zone !== undefined
                ? zoneColor(data.zone)
                : theme.fg3;
    const blockAlpha = (view: BlockView) =>
        view.data.kind === 'room' || (view.data.layerFill && !view.data.aside) ? 1 : !view.data.layerFill ? theme.zoneFill : 0;
    const buildBlock = (data: PlanBlock): BlockView => {
        const fill = new Sprite(Texture.WHITE),
            outline = new Graphics(unitRect);
        const view: BlockView = {
            data,
            fill,
            outline,
            outline2: null,
            top: null,
            label: null,
            short: null,
            badges: [],
            overflow: null,
            rect: rectOf(data.x, data.z, data.w, data.h),
            filled: true,
            visible: true
        };
        const layer = data.kind === 'zone' ? zonesLayer : roomsLayer;
        if ((data.kind === 'zone' && data.layerFill) || data.kind === 'room') {
            const shadow = new Sprite(Texture.WHITE);
            shadowLayer.addChild(shadow);
            let header: Sprite | null = null,
                hatch: TilingSprite | null = null,
                floor: TilingSprite | null = null;
            if (data.aside) {
                hatch = new TilingSprite({texture: hatchTexture!, width: 1, height: 1});
            } else {
                header = new Sprite(Texture.WHITE);
                floor = new TilingSprite({texture: floorTexture!, width: 1, height: 1});
            }
            layer.addChild(fill);
            if (floor) layer.addChild(floor);
            if (hatch) layer.addChild(hatch);
            if (header) layer.addChild(header);
            layer.addChild(outline);
            view.card = {shadow, header, hatch, floor};
        } else layer.addChild(fill, outline);
        if (data.topLine || (data.layerFill && !data.aside)) {
            view.top = new Sprite(Texture.WHITE);
            view.top.tint = theme.layer[data.layerFill ?? data.topLine!];
            layer.addChild(view.top);
        }
        const mapZone = data.kind === 'zone' && !data.layerFill;
        if (mapZone && data.label) {
            view.strip = new Sprite(Texture.WHITE);
            view.tag = new Sprite(Texture.WHITE);
            labelsLayer.addChild(view.strip, view.tag);
        }
        if (data.label) {
            // 字体沿用攻略：区名 15 px、地图区域表头 14 px、房间名 13 px，同一种标题字体。
            const size = data.kind === 'zone' ? (data.layerFill ? 15 : 14) : 13,
                color = data.aside ? theme.fg3 : theme.fg1,
                font = FONT_ZONE;
            view.label = text(data.label, font, size, color);
            labelsLayer.addChild(view.label);
            // 区域的短名：调用方给的，或名字末尾的编号（「ZONE 96」→「96」）。攻略的区有顺序号时短名就是区号本身。
            const short = data.kind === 'zone' ? (data.short ?? /(\d+)\s*$/.exec(data.label)?.[1]) : undefined;
            if (short && short !== data.label) {
                view.short = text(short, font, size, color);
                view.short.visible = false;
                labelsLayer.addChild(view.short);
            }
        }
        if (data.order !== undefined) {
            // 推进顺序号：区号前一个实心小方块。
            const plate = new Sprite(Texture.WHITE),
                number = text(String(data.order), FONT_BOLD, 13, theme.stage);
            plate.height = 20;
            plate.width = Math.max(20, Math.ceil(number.width + 10));
            labelsLayer.addChild(plate, number);
            view.order = {plate, number};
        }
        for (const row of data.badges ?? []) {
            const b = badge(row, mapZone);
            view.badges.push(b);
            badgesLayer.addChild(b.root);
        }
        styleBlock(view);
        return view;
    };
    const styleBlock = (view: BlockView) => {
        const {data} = view,
            lit = spotlight?.has(data.id) ?? false;
        view.fill.tint = blockFill(data);
        view.fill.alpha = blockAlpha(view);
        // 房间描深色边：相邻的两间房一眼分得开；区域边用区域色。
        view.outline.tint =
            data.kind === 'room'
                ? theme.lineStrong
                : data.aside
                  ? theme.line
                  : data.kind === 'zone' && !data.layerFill && data.zone !== undefined
                    ? zoneColor(data.zone)
                    : theme.lineStrong;
        if (view.tag) {
            // 区名小牌和攻略的顺序号牌一样：实心前景色底、底色字；汇总条用攻略卡片标题条的颜色。区域色只留在区域框上。
            view.tag.tint = lit ? theme.accent : theme.fg1;
            for (const label of [view.label, view.short]) if (label) label.tint = lit && !theme.dark ? theme.fg1 : theme.stage;
            if (view.strip) view.strip.tint = cardHeader();
            // 每格汇总一块略亮的底，格与格之间露出底条，深色的游戏预览图也看得清。
            for (const b of view.badges) {
                b.plate.tint = theme.dark ? mix(theme.panel, theme.fg1, 0.1) : theme.panel;
                b.plate.alpha = 1;
            }
        }
        if (view.card) {
            view.card.shadow.tint = 0x000000;
            view.card.shadow.alpha = theme.dark ? 0.45 : 0.18;
            // 当前步骤的区：标题条染琥珀，一眼看出「现在在这里」。
            if (view.card.header) view.card.header.tint = lit ? mix(cardBase(), theme.accent, theme.dark ? 0.32 : 0.24) : cardHeader();
        }
        if (view.order) {
            view.order.plate.tint = lit ? theme.accent : theme.fg1;
            view.order.number.tint = lit ? (theme.dark ? theme.stage : theme.fg1) : theme.stage;
        }
    };
    const destroyBlock = (view: BlockView) => {
        view.fill.destroy();
        view.outline.destroy();
        view.outline2?.destroy();
        view.top?.destroy();
        view.label?.destroy();
        view.short?.destroy();
        view.overflow?.destroy();
        view.order?.plate.destroy();
        view.order?.number.destroy();
        view.tag?.destroy();
        view.strip?.destroy();
        view.card?.shadow.destroy();
        view.card?.header?.destroy();
        view.card?.hatch?.destroy();
        view.card?.floor?.destroy();
        for (const b of view.badges) b.root.destroy({children: true});
    };

    // ---------- 门 ----------
    /** 门在世界里的矩形：沿墙一段门宽、厚 1 m，中心在门洞上（取景、rectOf 用）。 */
    const linkRect = (data: PlanLink): Rect => {
        const [x, z] = data.at,
            half = data.width / 2,
            depth = 0.5;
        return data.side === 'N' || data.side === 'S'
            ? {x0: x - half, z0: z - depth, x1: x + half, z1: z + depth}
            : {x0: x - depth, z0: z - half, x1: x + depth, z1: z + half};
    };
    /** 门的方牌：卡片底色、一圈深色细边，所有门一样。 */
    const drawDoorPlate = (view: LinkView) => {
        const half = view.side / 2;
        view.plate.clear().roundRect(-half, -half, view.side, view.side, 3).fill({color: cardBase()}).stroke({width: 1, color: theme.lineStrong, alignment: 1});
    };
    /** 方牌角上的条件角标：实心含义色小牌，底色字的图标 + 数量 / 配对号，外加一圈底色描边和方牌分开。 */
    const cornerBadge = (data: PlanBadge): BadgeView => {
        const root = new Container(),
            ring = new Sprite(Texture.WHITE),
            plate = new Sprite(Texture.WHITE);
        ring.tint = theme.stage;
        plate.tint = data.pair ? pairColor(data.pair) : familyColor(data.family ?? 'neutral');
        root.addChild(ring, plate);
        let x = 3,
            icon: Sprite | null = null,
            label: BitmapText | null = null;
        if (data.glyph && atlas) {
            icon = new Sprite(atlas.get(data.glyph));
            icon.width = icon.height = CORNER_ICON_PX;
            icon.tint = theme.stage;
            icon.position.set(x, (CORNER_H - CORNER_ICON_PX) / 2);
            root.addChild(icon);
            x += CORNER_ICON_PX + 1;
        }
        const value = [data.text, data.pair ? String(data.pair) : ''].filter(Boolean).join(' ');
        if (value) {
            label = text(value, FONT_BOLD, CORNER_FONT_PX, theme.stage);
            label.position.set(x, Math.round((CORNER_H - label.height) / 2));
            root.addChild(label);
            x += label.width + 1;
        }
        const width = Math.ceil(x + 3);
        plate.width = width;
        plate.height = CORNER_H;
        ring.position.set(-1, -1);
        ring.width = width + 2;
        ring.height = CORNER_H + 2;
        return {data, root, plate, icon, text: label, width, height: CORNER_H};
    };
    const buildLink = (data: PlanLink): LinkView => {
        const root = new Container(),
            plate = new Graphics();
        root.addChild(plate);
        const view: LinkView = {
            data,
            root,
            plate,
            picture: null,
            imaged: false,
            side: 0,
            badges: [],
            plus: null,
            rect: linkRect(data),
            box: null,
            cornered: false,
            open: data.state === 'open',
            visible: true
        };
        if (data.kind !== 'open' && atlas) {
            // 预览图读到之前（或读不到时）画门图标；没有门的通道画开着的门。
            const picture = new Sprite(atlas.get(isDoor(data.kind) ? 'DoorClosed' : 'DoorOpen'));
            picture.anchor.set(0.5);
            root.addChild(picture);
            view.picture = picture;
            if (data.image)
                void loadBadgeImage(data.image).then(
                    texture => {
                        if (destroyed || picture.destroyed) return;
                        picture.texture = texture;
                        picture.tint = 0xffffff;
                        view.imaged = true;
                        cameraDirty = true;
                        invalidate();
                    },
                    () => {
                        /* 读不出：留着门图标 */
                    }
                );
        }
        // 角标最多四个角；再多时第四个角写「+N」，悬停列出其余条件。
        const rows = data.badges ?? [],
            shown = rows.length > CORNERS_SHOWN ? rows.slice(0, CORNERS_SHOWN - 1) : rows;
        const rest = rows.slice(shown.length),
            all = rest.length ? [...shown, {text: '+' + rest.length, family: 'neutral' as const, label: rest.map(row => row.label).join(' · ')}] : shown;
        for (const row of all) {
            const b = cornerBadge(row);
            view.badges.push(b);
            root.addChild(b.root);
        }
        if (data.connectable && options.mode === 'edit' && atlas) {
            view.plus = new Sprite(atlas.get('Plus'));
            view.plus.width = view.plus.height = PLUS_PX;
            view.plus.anchor.set(0.5);
            plusLayer.addChild(view.plus);
        }
        doorsLayer.addChild(root);
        styleLink(view);
        return view;
    };
    const styleLink = (view: LinkView) => {
        view.open = (linkStates.get(view.data.id) ?? view.data.state) === 'open';
        if (view.picture && !view.imaged) view.picture.tint = isDoor(view.data.kind) ? theme.fg1 : theme.fg3;
        if (view.plus) view.plus.tint = theme.fg1;
    };
    /**
     * 摆好这扇门（屏幕层）并记下它的屏幕矩形：方牌压在门洞上，边长随缩放；拉近时角上挂条件角标。
     * 没接房间的门洞不是门，和攻略一样不画；编辑时选中或悬停所在房间才在门洞外显示「+」（见 place）。
     */
    const layoutLink = (view: LinkView, zoom: number) => {
        const visible = visibleAt(zoom, view.data);
        view.visible = visible;
        view.box = null;
        view.root.visible = visible && view.data.kind !== 'open';
        if (!view.root.visible) return;
        const x = Math.round(sx(view.data.at[0])),
            y = Math.round(sy(view.data.at[1]));
        view.root.position.set(x, y);
        const side = Math.round(Math.max(DOOR_MIN_PX, Math.min(DOOR_MAX_PX, view.data.width * zoom * DOOR_SCALE)));
        if (side !== view.side) {
            view.side = side;
            drawDoorPlate(view);
        }
        if (view.picture) {
            const inner = view.imaged ? side - DOOR_IMAGE_INSET * 2 : Math.round(side * 0.6);
            view.picture.width = view.picture.height = inner;
        }
        const half = side / 2;
        let x0 = -half,
            y0 = -half,
            x1 = half,
            y1 = half;
        const cornered = zoom >= DOOR_CORNER_ZOOM;
        view.cornered = cornered;
        // 右上、右下、左上、左下：角标的中线压在方牌的上 / 下沿，向外伸出。
        view.badges.forEach((b, index) => {
            b.root.visible = cornered;
            if (!cornered) return;
            const top = index === 0 || index === 2,
                bx = index < 2 ? half - 6 : -half + 6 - b.width,
                by = (top ? -half : half) - CORNER_H / 2;
            b.root.position.set(Math.round(bx), Math.round(by));
            x0 = Math.min(x0, bx - 1);
            x1 = Math.max(x1, bx + b.width + 1);
            y0 = Math.min(y0, by - 1);
            y1 = Math.max(y1, by + CORNER_H + 1);
        });
        view.box = [x + x0, y + y0, x + x1, y + y1];
    };
    const destroyLink = (view: LinkView) => {
        view.root.destroy({children: true});
        view.plus?.destroy();
    };

    // ---------- 图标 ----------
    /** 图标此刻占的半径（屏幕像素）：图钉或普通符号。 */
    const iconHalf = (view: IconView) => (view.data.pin ? PIN_PX / 2 + 2 : ICON_PX / 2);
    const buildIcon = (data: PlanIcon): IconView => {
        const root = new Container(),
            sprite = new Sprite(atlas!.get(data.glyph));
        sprite.anchor.set(0.5);
        sprite.width = sprite.height = ICON_PX;
        root.addChild(sprite);
        const view: IconView = {data, root, sprite, facing: null, flag: null, text: null, visible: true};
        if (data.image && !data.chip) {
            const side = data.pin ? PIN_ICON_PX + 7 : ICON_IMAGE_PX;
            // 图钉里的预览图裁成圆，只露在含义色环里面（游戏预览图大多带不透明底，方图会盖住色环）。
            const mask = data.pin ? new Graphics().circle(0, 0, PIN_PX / 2 - 6).fill(0xffffff) : null;
            void loadBadgeImage(data.image).then(
                texture => {
                    if (destroyed || sprite.destroyed) return;
                    sprite.texture = texture;
                    sprite.width = sprite.height = side;
                    view.imaged = true;
                    sprite.tint = 0xffffff;
                    if (mask) {
                        root.addChild(mask);
                        sprite.mask = mask;
                    }
                    cameraDirty = true;
                    invalidate();
                },
                () => {
                    mask?.destroy(); /* 读不出：留着图标 */
                }
            );
        }
        if (data.facing !== undefined) {
            view.facing = new Sprite(atlas!.get('plan-chevron'));
            view.facing.anchor.set(0.5);
            view.facing.width = view.facing.height = 8;
            const angle = (data.facing * Math.PI) / 180;
            const reach = data.pin ? PIN_PX / 2 + 5 : 13;
            view.facing.position.set(Math.sin(angle) * reach, -Math.cos(angle) * reach);
            view.facing.rotation = angle - Math.PI / 2;
            root.addChild(view.facing);
        }
        if (data.flag) {
            view.flag = new Sprite(Texture.WHITE);
            view.flag.width = 6;
            view.flag.height = 4;
            view.flag.position.set(5, -11);
            root.addChild(view.flag);
        }
        if (data.behaviors && !data.chip) {
            const at = data.pin ? PIN_PX / 2 - 3 : 10;
            view.behaviors = new Sprite(atlas!.get('plan-dot'));
            view.behaviors.anchor.set(0.5);
            view.behaviors.width = view.behaviors.height = 7;
            view.behaviors.position.set(at, at);
            root.addChild(view.behaviors);
        }
        if (data.pin && !data.chip) {
            // 关键物件：底盘 + 含义色环 + 图标；配对物件右上角一个实心配对色圆点写编号。
            const disc = new Sprite(atlas!.get('plan-dot')),
                ring = new Sprite(atlas!.get('plan-ring'));
            disc.anchor.set(0.5);
            ring.anchor.set(0.5);
            disc.width = disc.height = PIN_PX;
            ring.width = ring.height = PIN_PX + 4;
            sprite.width = sprite.height = PIN_ICON_PX;
            root.addChildAt(ring, 0);
            root.addChildAt(disc, 0);
            let badge: Sprite | null = null,
                number: BitmapText | null = null;
            if (data.pair) {
                badge = new Sprite(atlas!.get('plan-dot'));
                badge.anchor.set(0.5);
                badge.width = badge.height = 19;
                badge.position.set(PIN_PX / 2 - 2, -PIN_PX / 2 + 2);
                number = text(String(data.pair), FONT_BOLD, 13, 0xffffff);
                number.position.set(Math.round(PIN_PX / 2 - 2 - number.width / 2), Math.round(-PIN_PX / 2 + 2 - number.height / 2));
                root.addChild(badge, number);
            }
            const anchor = new Sprite(atlas!.get('plan-dot')),
                leader = new Sprite(Texture.WHITE);
            anchor.anchor.set(0.5);
            anchor.width = anchor.height = 6;
            leader.width = 1.5;
            anchor.visible = leader.visible = false;
            root.addChildAt(leader, 0);
            root.addChildAt(anchor, 0);
            view.pin = {disc, ring, badge, number, anchor, leader};
        } else if (data.chip) {
            // 入口 / 撤离：一块实心标签（图标在左、字在右）浮在真实位置上方，一根小尖指着位置，位置上一个小点。
            // 队员就站在入口上，标签不盖住位置；放不下（压到区名、角标）时翻到位置下方。
            const plate = new Sprite(Texture.WHITE),
                label = text(data.chip.text, FONT_ZONE, 13, 0xffffff);
            const tick = new Sprite(atlas!.get('plan-tag')),
                dot = new Sprite(atlas!.get('plan-dot'));
            const width = Math.ceil(6 + 14 + 4 + label.width + 8);
            plate.width = width;
            plate.height = CHIP_H;
            sprite.width = sprite.height = 14;
            tick.anchor.set(0.5);
            tick.width = 10;
            tick.height = 8;
            dot.anchor.set(0.5);
            dot.width = dot.height = 7;
            root.addChildAt(plate, 0);
            root.addChild(label, tick, dot);
            view.chip = {plate, label, tick, dot, width, below: false};
            layoutChip(view, false);
        } else if (data.pair) {
            view.pairText = text(pairNumber(data.pair), FONT_MONO, 12, 0xffffff);
            view.pairText.position.set(9, -15);
            root.addChild(view.pairText);
        }
        if (!data.chip) {
            view.text = text(data.label, FONT_SANS, 12, theme.fg2);
            view.text.position.set(data.pin ? PIN_PX / 2 + 4 : 12, -7);
            view.text.visible = false;
            root.addChild(view.text);
        }
        (data.chip ? chipsLayer : iconsLayer).addChild(root);
        styleIcon(view);
        return view;
    };
    /** 入口 / 撤离标签相对真实位置的摆法：below 为 false 时在上方。 */
    const layoutChip = (view: IconView, below: boolean) => {
        const chip = view.chip!;
        chip.below = below;
        const top = below ? CHIP_LIFT : -CHIP_LIFT - CHIP_H,
            left = -chip.width / 2;
        chip.plate.position.set(left, top);
        view.sprite.position.set(left + 6 + 7, top + CHIP_H / 2);
        chip.label.position.set(left + 6 + 14 + 4, top + Math.round((CHIP_H - chip.label.height) / 2));
        chip.tick.position.set(0, below ? CHIP_LIFT - 1 : -CHIP_LIFT + 1);
        chip.tick.rotation = below ? Math.PI : 0;
    };
    /** 入口 / 撤离标签此刻占的屏幕矩形 [x0, y0, x1, y1]（相对位置点）。 */
    const chipBox = (view: IconView) => {
        const chip = view.chip!,
            top = chip.below ? CHIP_LIFT - 4 : -CHIP_LIFT - CHIP_H;
        return [-chip.width / 2, top, chip.width / 2, chip.below ? CHIP_LIFT + CHIP_H : 4] as const;
    };
    const styleIcon = (view: IconView) => {
        const color = view.data.pair ? pairColor(view.data.pair) : familyColor(view.data.family),
            done = iconStates.get(view.data.id) === 'done';
        if (view.chip) {
            const back = view.data.chip!.tone === 'exit' ? theme.ok : theme.fg1;
            view.chip.plate.tint = back;
            view.sprite.tint = theme.stage;
            view.chip.label.tint = theme.stage;
            view.sprite.alpha = 1;
            view.chip.tick.tint = back;
            view.chip.dot.tint = back;
            return;
        }
        if (view.pairText) {
            view.pairText.tint = color;
            view.pairText.alpha = done ? 0.45 : 1;
        }
        if (view.pin) {
            // 拿走 / 完成以后：只剩一个淡淡的空心印子，配对号收起（东西已经在队员身上或交掉了）。
            view.pin.anchor.tint = view.pin.leader.tint = color;
            view.pin.leader.alpha = 0.7;
            view.pin.disc.tint = cardBase();
            view.pin.disc.alpha = done ? 0 : 1;
            view.pin.ring.tint = color;
            view.pin.ring.alpha = done ? 0.25 : 1;
            if (view.pin.badge) {
                view.pin.badge.tint = color;
                view.pin.badge.visible = view.pin.number!.visible = !done;
                view.pin.number!.tint = theme.stage;
            }
        }
        view.sprite.tint = view.imaged ? 0xffffff : color;
        view.sprite.alpha = view.data.pin && done ? 0.25 : view.data.hollow || done ? 0.45 : 1;
        if (view.text && done) view.text.visible = false;
        if (view.facing) view.facing.tint = color;
        if (view.flag && view.data.flag) view.flag.tint = theme.layer[view.data.flag];
        if (view.behaviors) view.behaviors.tint = familyColor('behavior');
        if (view.text) view.text.tint = theme.fg2;
    };

    // ---------- 形状 ----------
    const buildShape = (data: PlanShape): ShapeView => {
        const graphics = new Graphics();
        shapesLayer.addChild(graphics);
        const view = {data, graphics, visible: true};
        drawShape(view);
        return view;
    };
    const drawShape = (view: ShapeView) => {
        const {data, graphics} = view,
            color = familyColor(data.family);
        graphics.clear();
        const pts: number[] = [];
        if (data.kind === 'circle' && data.center && data.radius) {
            const [cx, cz] = data.center,
                segments = Math.max(24, Math.min(160, Math.round((data.radius * camera.zoom) / 3)));
            for (let i = 0; i <= segments; i++) {
                const a = (i / segments) * Math.PI * 2;
                pts.push(cx + Math.cos(a) * data.radius, -(cz + Math.sin(a) * data.radius));
            }
        } else if (data.points?.length) {
            for (const [x, z] of [...data.points, data.points[0]!]) pts.push(x, -z);
        }
        if (pts.length < 4) return;
        if (data.fill) {
            graphics.poly(pts.slice(0, -2)).fill({color, alpha: 0.12});
        }
        if (data.stroke === 'solid') {
            graphics.moveTo(pts[0]!, pts[1]!);
            for (let i = 2; i < pts.length; i += 2) graphics.lineTo(pts[i]!, pts[i + 1]!);
            graphics.stroke({width: 1, color, pixelLine: true});
            return;
        }
        // 虚线：屏幕上 6 px 一段、4 px 间隔。
        const dash = 6 / camera.zoom,
            gap = 4 / camera.zoom;
        let on = true,
            left = dash;
        for (let i = 0; i < pts.length - 2; i += 2) {
            let ax = pts[i]!,
                ay = pts[i + 1]!;
            const bx = pts[i + 2]!,
                by = pts[i + 3]!;
            let len = Math.hypot(bx - ax, by - ay);
            while (len > 0) {
                const step = Math.min(left, len),
                    k = step / len,
                    nx = ax + (bx - ax) * k,
                    ny = ay + (by - ay) * k;
                if (on) {
                    graphics.moveTo(ax, ay);
                    graphics.lineTo(nx, ny);
                }
                ax = nx;
                ay = ny;
                len -= step;
                left -= step;
                if (left <= 1e-9) {
                    on = !on;
                    left = on ? dash : gap;
                }
            }
        }
        graphics.stroke({width: 1, color, pixelLine: true});
    };

    // ---------- 行为标签 ----------
    /** 行为标签的牌：底色带一点含义色、外加一圈含义色细边和左边一道竖条，深色主题下和房间地面、门角标都分得开。 */
    const tagBadge = (data: PlanBadge & {family: PlanFamily}) => {
        const b = badge(data),
            color = familyColor(data.family),
            edge = new Sprite(Texture.WHITE);
        edge.width = 2;
        edge.height = BADGE_H;
        edge.tint = color;
        b.plate.tint = theme.dark ? mix(theme.popover, color, 0.24) : mix(theme.panel, color, 0.08);
        b.plate.alpha = 1;
        const border = new Graphics().rect(0.5, 0.5, b.width - 1, BADGE_H - 1).stroke({width: 1, color, alpha: theme.dark ? 0.85 : 0.7});
        b.root.addChild(border, edge);
        return {badge: b, edge};
    };
    /** 一个宿主的标签放不下时合成的「+N」牌（按宿主缓存，数量变了才重建）。 */
    const tagStacks = new Map<string, {count: number; badge: BadgeView}>();
    /** 悬停展开中的「+N」牌的宿主。 */
    let openStack: string | null = null;
    const buildTag = (data: PlanTag): TagView => {
        const family = data.family ?? 'behavior',
            {badge: b, edge} = tagBadge({glyph: data.glyph ?? 'Zap', text: data.text, family, label: data.label});
        b.root.visible = false;
        tagsLayer.addChild(b.root);
        return {data, badge: b, edge, visible: false};
    };
    const destroyTag = (view: TagView) => view.badge.root.destroy({children: true});

    // ---------- 场景 ----------
    const sync = <T extends {id: string}, V extends {data: T}>(rows: readonly T[], views: Map<string, V>, build: (row: T) => V, drop: (view: V) => void) => {
        const seen = new Set<string>();
        for (const row of rows) {
            seen.add(row.id);
            const old = views.get(row.id);
            if (old && same(old.data, row)) continue;
            if (old) drop(old);
            views.set(row.id, build(row));
        }
        for (const [id, view] of views)
            if (!seen.has(id)) {
                drop(view);
                views.delete(id);
            }
    };
    const resolveZoneRects = () => {
        // 有子房间的区域取子房间外接矩形；两个区域相交时后画的只画边框。
        const children = new Map<string, Rect>();
        for (const view of blocks.values()) {
            if (view.data.kind !== 'room' || !view.data.parent) continue;
            const r = view.rect,
                c = children.get(view.data.parent);
            children.set(
                view.data.parent,
                c ? {x0: Math.min(c.x0, r.x0), z0: Math.min(c.z0, r.z0), x1: Math.max(c.x1, r.x1), z1: Math.max(c.z1, r.z1)} : {...r}
            );
        }
        const pad = ZONE_PAD_PX / camera.zoom,
            drawn: Rect[] = [];
        for (const block of scene.blocks) {
            const view = blocks.get(block.id);
            if (!view || view.data.kind !== 'zone') continue;
            const c = children.get(block.id);
            view.rect = c ? {x0: c.x0 - pad, z0: c.z0 - pad, x1: c.x1 + pad, z1: c.z1 + pad} : rectOf(block.x, block.z, block.w, block.h);
            const filled = !drawn.some(other => overlaps(other, view.rect));
            if (filled !== view.filled) {
                view.filled = filled;
                styleBlock(view);
            }
            drawn.push(view.rect);
        }
    };
    const setScene = (next: PlanScene) => {
        scene = next;
        if (!initialized) return;
        sync(next.blocks, blocks, buildBlock, destroyBlock);
        sync(next.links, links, buildLink, destroyLink);
        sync(next.icons, icons, buildIcon, view => view.root.destroy({children: true}));
        sync(next.shapes, shapes, buildShape, view => view.graphics.destroy());
        sync(next.tags ?? [], tags, buildTag, destroyTag);
        lines = next.lines;
        for (const view of blocks.values()) view.rect = rectOf(view.data.x, view.data.z, view.data.w, view.data.h);
        // 第一次有场景时取景：调用方在 ready 之前已经 fit / frame 过就按它的来，否则看整张图。
        if (!fitted && next.blocks.length) {
            fitted = true;
            if (framed && camera.source !== 'user') reframe();
            else fit(undefined, {animate: false});
        }
        cameraDirty = true;
        invalidate();
        refreshFocusOverlay();
    };

    // ---------- 每次镜头变化：摆放屏幕层 ----------
    const placeWorld = () => {
        world.scale.set(camera.zoom);
        world.position.set(camera.width / 2 - camera.x * camera.zoom, camera.height / 2 + camera.z * camera.zoom);
    };
    const sx = (x: number) => camera.screenX(x),
        sy = (z: number) => camera.screenY(z);
    const placeBadges = (list: BadgeView[], r: Rect, overflowHolder: {overflow: BitmapText | null}, visible: boolean, topReserve = -Infinity) => {
        // 右下、右上、左下的固定顺序；放不下的合成「+N」。右上一格不压块内左上角的名字（topReserve 是名字的右边缘）。
        const left = sx(r.x0),
            right = sx(r.x1),
            top = sy(r.z1),
            bottom = sy(r.z0);
        const slots = [
            {x: right - 4, y: bottom - BADGE_H - 4, dir: -1},
            {x: right - 4, y: top + 4, dir: -1},
            {x: left + 4, y: bottom - BADGE_H - 4, dir: 1}
        ];
        let slot = 0,
            cursor = slots[0]!.x,
            hidden = 0;
        for (const b of list) {
            if (!visible) {
                b.root.visible = false;
                continue;
            }
            let placed = false;
            while (slot < slots.length && !placed) {
                const s = slots[slot]!,
                    x = s.dir < 0 ? cursor - b.width : cursor;
                const fits = x >= (slot === 1 ? Math.max(left + 2, topReserve) : left + 2) && x + b.width <= right - 2 && s.y >= top && s.y + BADGE_H <= bottom;
                // 已经摆下的名牌和别的方块的角标（区域角标与它角上的房间角标常落在同一处）不能被压住：顺着这一排往里挪。
                if (fits && occupiedArea(x, s.y, x + b.width, s.y + BADGE_H) > 0) {
                    cursor += s.dir * 4;
                    continue;
                }
                if (fits) {
                    b.root.visible = true;
                    b.root.position.set(Math.round(x), Math.round(s.y));
                    cursor = s.dir < 0 ? x - 3 : x + b.width + 3;
                    placed = true;
                    occupied.push(x - 2, s.y - 2, x + b.width + 2, s.y + BADGE_H + 2);
                } else {
                    slot++;
                    cursor = slots[slot]?.x ?? 0;
                }
            }
            if (!placed) {
                b.root.visible = false;
                hidden++;
            }
        }
        if (hidden && visible) {
            overflowHolder.overflow ??= text('', FONT_MONO, 12, theme.fg2);
            if (!overflowHolder.overflow.parent) badgesLayer.addChild(overflowHolder.overflow);
            overflowHolder.overflow.text = '+' + hidden;
            overflowHolder.overflow.visible = true;
            overflowHolder.overflow.position.set(Math.round(right - overflowHolder.overflow.width - 4), Math.round(bottom - BADGE_H));
        } else if (overflowHolder.overflow) overflowHolder.overflow.visible = false;
    };
    /** 本次摆放里已经占用的屏幕矩形（区名、角标），扁平 [x0,y0,x1,y1,…]：门的角标避开它们。 */
    const occupied: number[] = [];
    /** 其中的区名、短名与顺序号牌：图钉让开它们。 */
    const names: number[] = [];
    const pushName = (x0: number, y0: number, x1: number, y1: number) => {
        occupied.push(x0, y0, x1, y1);
        names.push(x0, y0, x1, y1);
    };
    /** 和这块矩形相交的名牌里最靠下的下沿；都不相交时为 null。 */
    const nameBottom = (x0: number, y0: number, x1: number, y1: number) => {
        let bottom: number | null = null;
        for (let i = 0; i < names.length; i += 4)
            if (x0 < names[i + 2]! && x1 > names[i]! && y0 < names[i + 3]! && y1 > names[i + 1]!) bottom = Math.max(bottom ?? -Infinity, names[i + 3]!);
        return bottom;
    };
    /** 只和已占用矩形重叠的面积（像素²），不算画布边缘。 */
    const occupiedArea = (x0: number, y0: number, x1: number, y1: number) => {
        let area = 0;
        for (let i = 0; i < occupied.length; i += 4)
            area +=
                Math.max(0, Math.min(x1, occupied[i + 2]!) - Math.max(x0, occupied[i]!)) *
                Math.max(0, Math.min(y1, occupied[i + 3]!) - Math.max(y0, occupied[i + 1]!));
        return area;
    };
    /** 和已占用矩形重叠的面积（像素²）；出了画布的部分按重叠算。 */
    const clash = (x0: number, y0: number, x1: number, y1: number) =>
        Math.max(0, 2 - x0) * (y1 - y0) +
        Math.max(0, x1 - camera.width + 2) * (y1 - y0) +
        Math.max(0, 2 - y0) * (x1 - x0) +
        Math.max(0, y1 - camera.height + 2) * (x1 - x0) +
        occupiedArea(x0, y0, x1, y1);
    /** 本次摆放里看得见的房间的屏幕矩形，扁平 [x0,y0,x1,y1,…]：区域表头不压房间。 */
    const roomBoxes: number[] = [];
    /** 门的屏幕矩形（方牌含角标）：房间名让开门。 */
    const doorBoxes: number[] = [];
    /** 每个房间矩形属于哪一区（与 roomBoxes 一一对应）。 */
    const roomOwners: (string | undefined)[] = [];
    /** 和房间重叠的面积；自己区里的房间只算四分之一（表头压在自己区的房间上沿还看得懂，压到别的区就分不清了）。 */
    const roomArea = (x0: number, y0: number, x1: number, y1: number, own: string) => {
        let area = 0;
        for (let i = 0; i < roomBoxes.length; i += 4) {
            const hit =
                Math.max(0, Math.min(x1, roomBoxes[i + 2]!) - Math.max(x0, roomBoxes[i]!)) *
                Math.max(0, Math.min(y1, roomBoxes[i + 3]!) - Math.max(y0, roomBoxes[i + 1]!));
            area += roomOwners[i / 4] === own ? hit / 4 : hit;
        }
        return area;
    };
    /**
     * 地图区域的表头：区名小牌（区域色实心）后面接这一区的汇总（每种物资 / 敌人 / 终端一格，图 + 数量），排成一条贴在区域框边上。
     * 先试框的上沿外侧（像文件夹的页签），压到别的房间、别的表头或出了画面时换到下沿外侧，再不行放进框内左上角，取压得最少的。
     * 汇总只占这一条，不再散落在区域框的角上；放不下的合成「+N」。拉得很远时只留区号。
     */
    const placeZoneHead = (view: BlockView, r: Rect, visible: boolean, screenW: number) => {
        const label = view.label,
            short = view.short,
            hide = () => {
                if (label) label.visible = false;
                if (short) short.visible = false;
                if (view.tag) view.tag.visible = false;
                if (view.strip) view.strip.visible = false;
                for (const b of view.badges) b.root.visible = false;
                if (view.overflow) view.overflow.visible = false;
            };
        view.head = null;
        if (!visible || screenW < 14) {
            hide();
            return;
        }
        const full = label ? Math.ceil(label.width + 14) : 0,
            shortW = short ? Math.ceil(short.width + 14) : Infinity;
        const useFull = !!label && (full <= Math.max(screenW, 110) || !short),
            name = useFull ? label : short,
            tagW = name ? (useFull ? full : shortW) : 0;
        // 汇总最多铺到区域宽度（小区域至少给 220 px）；拉得太远（区域不到 64 px）只写区号。
        const limit = Math.max(screenW, 220),
            chips = screenW >= 64 ? view.badges : [];
        let width = tagW,
            shown = 0;
        const overflowW = 30;
        for (const b of chips) {
            const next = width + (width ? HEAD_GAP : 0) + b.width,
                last = shown === chips.length - 1;
            if (next + (last ? 0 : overflowW) > limit && !(last && next <= limit)) break;
            width = next;
            shown++;
        }
        const hidden = view.badges.length - shown,
            more = hidden > 0 && chips.length > 0;
        if (more) width += HEAD_GAP + overflowW - 8;
        const x0 = sx(r.x0),
            x1 = sx(r.x1),
            top = Math.round(sy(r.z1)),
            bottom = Math.round(sy(r.z0)),
            W = camera.width,
            H = camera.height;
        if (x1 < 0 || x0 > W || bottom < 0 || top > H) {
            hide();
            return;
        }
        // 区域拉近到超出画面时表头钉在画面边上（仍在这一区的范围里），一直知道自己在哪个区。
        const pinX = (at: number) => Math.round(Math.min(Math.max(at, 6), Math.max(at, x1 - width)));
        const pinY = (at: number) => Math.round(Math.min(Math.max(at, 6, top - HEAD_H), H - HEAD_H - 6, bottom));
        // 上沿外侧、框内左上角、下沿外侧；同样压到时按这个顺序取。
        const spots: [number, number][] = [
            [pinX(x0), pinY(top - HEAD_H)],
            [pinX(x0 + 3), pinY(top + 3)],
            [pinX(x0), pinY(bottom)]
        ];
        let left = spots[0]![0],
            y = spots[0]![1],
            best = Infinity;
        spots.forEach(([sx0, sy0], index) => {
            const cost = clash(sx0, sy0, sx0 + width, sy0 + HEAD_H) + roomArea(sx0, sy0, sx0 + width, sy0 + HEAD_H, view.data.id) + index;
            if (cost < best) {
                best = cost;
                left = sx0;
                y = sy0;
            }
        });
        if (view.strip) {
            view.strip.visible = width > tagW;
            view.strip.position.set(left, y);
            view.strip.width = width;
            view.strip.height = HEAD_H;
        }
        if (view.tag) {
            view.tag.visible = !!name;
            view.tag.position.set(left, y);
            view.tag.width = tagW;
            view.tag.height = HEAD_H;
        }
        if (label) label.visible = name === label;
        if (short) short.visible = name === short;
        if (name) name.position.set(left + 7, y + Math.round((HEAD_H - name.height) / 2));
        let cursor = left + tagW + HEAD_GAP;
        view.badges.forEach((b, index) => {
            const on = index < shown;
            b.root.visible = on;
            if (on) {
                b.root.position.set(cursor, y);
                cursor += b.width + HEAD_GAP;
            }
        });
        if (more) {
            view.overflow ??= text('', FONT_BOLD, HEAD_FONT_PX, theme.fg2);
            if (!view.overflow.parent) badgesLayer.addChild(view.overflow);
            view.overflow.text = '+' + hidden;
            view.overflow.tint = theme.fg2;
            view.overflow.visible = true;
            view.overflow.position.set(Math.round(cursor + 2), y + Math.round((HEAD_H - view.overflow.height) / 2));
        } else if (view.overflow) view.overflow.visible = false;
        pushName(left - 2, y - 2, left + width + 2, y + HEAD_H + 2);
        view.head = [left, y, left + width, y + HEAD_H];
    };
    /** 宿主此刻在屏幕上的矩形 [x0, y0, x1, y1]；不显示时为 null。 */
    const hostBox = (id: string): [number, number, number, number, boolean] | null => {
        const b = blocks.get(id);
        if (b) return b.visible ? [sx(b.rect.x0), sy(b.rect.z1), sx(b.rect.x1), sy(b.rect.z0), true] : null;
        const l = links.get(id);
        if (l) return l.box ? [...l.box, false] : null;
        const i = icons.get(id);
        if (!i?.visible) return null;
        const x = i.root.x,
            y = i.root.y;
        if (i.chip) {
            const c = chipBox(i);
            return [x + c[0], y + c[1], x + c[2], y + c[3], false];
        }
        const half = iconHalf(i) + 2;
        return [x - half, y - half, x + half, y + half, false];
    };
    const tagGroups = new Map<string, TagView[]>();
    /** 行为标签：同一宿主的标签竖排成一列，钉在宿主旁边（方块是块内右上角，门和图标是紧挨着的外侧），取第一个不压别的东西的位置。 */
    const placeTags = () => {
        tagGroups.clear();
        for (const view of tags.values()) {
            view.visible = false;
            view.badge.root.visible = false;
            if (!visibleAt(camera.zoom, view.data)) continue;
            const list = tagGroups.get(view.data.host);
            if (list) list.push(view);
            else tagGroups.set(view.data.host, [view]);
        }
        for (const stack of tagStacks.values()) stack.badge.root.visible = false;
        for (const [hostId, list] of tagGroups) {
            const box = hostBox(hostId);
            if (!box) continue;
            const [x0, y0, x1, y1, inside] = box,
                gap = 5;
            /** 宿主旁边第一个完全不压别的东西的位置；没有就是 null。 */
            const free = (width: number, height: number): [number, number] | null => {
                const candidates: [number, number][] = [];
                if (inside && x1 - x0 >= width + 12 && y1 - y0 >= height + HEADER_PX + 12)
                    candidates.push([x1 - 6 - width, y0 + HEADER_PX + 6], [x0 + 6, y1 - 6 - height], [x1 - 6 - width, y1 - 6 - height]);
                candidates.push(
                    [x1 + gap, y0],
                    [x1 + gap, (y0 + y1) / 2 - height / 2],
                    [x0 - gap - width, y0],
                    [(x0 + x1) / 2 - width / 2, y0 - gap - height],
                    [(x0 + x1) / 2 - width / 2, y1 + gap],
                    [x1 + gap, y1 - height],
                    [x0 - gap - width, y1 - height]
                );
                for (const c of candidates) if (clash(c[0], c[1], c[0] + width, c[1] + height) === 0) return c;
                return null;
            };
            const column = (left: number, top: number) =>
                list.forEach((view, index) => {
                    view.visible = true;
                    view.badge.root.visible = true;
                    view.badge.root.position.set(Math.round(left), Math.round(top + index * (BADGE_H + 3)));
                });
            let width = 0;
            for (const view of list) width = Math.max(width, view.badge.width);
            const height = list.length * (BADGE_H + 3) - 3,
                spot = list.length <= TAGS_SHOWN ? free(width, height) : null;
            if (spot) {
                occupied.push(spot[0] - 2, spot[1] - 2, spot[0] + width + 2, spot[1] + height + 2);
                column(spot[0], spot[1]);
                continue;
            }
            // 超过 3 块或整列放不下：合成一块「+N」牌（不压别的东西），悬停时在牌下展开整列（展开的一列压在最上层）。
            let stack = tagStacks.get(hostId);
            if (!stack || stack.count !== list.length) {
                stack?.badge.root.destroy({children: true});
                const label = list.map(view => view.data.label).join('；');
                stack = {count: list.length, badge: tagBadge({glyph: 'Zap', text: '+' + list.length, family: list[0]!.data.family ?? 'behavior', label}).badge};
                tagsLayer.addChild(stack.badge.root);
                tagStacks.set(hostId, stack);
            }
            const at = free(stack.badge.width, BADGE_H);
            if (!at) continue;
            occupied.push(at[0] - 2, at[1] - 2, at[0] + stack.badge.width + 2, at[1] + BADGE_H + 2);
            stack.badge.root.visible = true;
            stack.badge.root.position.set(Math.round(at[0]), Math.round(at[1]));
            if (openStack === hostId) {
                column(at[0], at[1] + BADGE_H + 3);
                for (const view of list) tagsLayer.addChild(view.badge.root);
            }
        }
        for (const [hostId, stack] of tagStacks)
            if (!tagGroups.has(hostId)) {
                stack.badge.root.destroy({children: true});
                tagStacks.delete(hostId);
            }
    };
    const tagAt = (px: number, py: number): TagView | null => {
        for (const view of tags.values()) {
            if (!view.visible) continue;
            const {x, y} = view.badge.root.position;
            if (px >= x && px <= x + view.badge.width && py >= y && py <= y + BADGE_H) return view;
        }
        return null;
    };
    /** 指针下的「+N」牌的宿主。 */
    const stackAt = (px: number, py: number): string | null => {
        for (const [hostId, stack] of tagStacks) {
            const b = stack.badge;
            if (!b.root.visible) continue;
            const {x, y} = b.root.position;
            if (px >= x && px <= x + b.width && py >= y && py <= y + BADGE_H) return hostId;
        }
        return null;
    };
    const place = () => {
        placeWorld();
        occupied.length = 0;
        names.length = 0;
        roomBoxes.length = 0;
        roomOwners.length = 0;
        const zoom = camera.zoom;
        resolveZoneRects();
        for (const view of blocks.values())
            if (view.data.kind === 'room' && visibleAt(zoom, view.data)) {
                roomBoxes.push(sx(view.rect.x0), sy(view.rect.z1), sx(view.rect.x1), sy(view.rect.z0));
                roomOwners.push(view.data.parent);
            }
        // 门先摆：区域表头、房间名、图钉与行为标签都让开门的方牌。
        doorBoxes.length = 0;
        for (const view of links.values()) {
            layoutLink(view, zoom);
            const b = view.box;
            if (!b) continue;
            doorBoxes.push(...b);
            occupied.push(b[0] - 2, b[1] - 2, b[2] + 2, b[3] + 2);
        }
        for (const view of blocks.values()) {
            const r = view.rect,
                visible = visibleAt(zoom, view.data);
            view.visible = visible;
            view.fill.visible = view.outline.visible = visible;
            view.fill.position.set(r.x0, -r.z1);
            view.fill.width = r.x1 - r.x0;
            view.fill.height = r.z1 - r.z0;
            view.outline.position.set(r.x0, -r.z1);
            view.outline.scale.set(r.x1 - r.x0, r.z1 - r.z0);
            if (view.top) {
                view.top.visible = visible;
                view.top.position.set(r.x0, -r.z1);
                view.top.width = r.x1 - r.x0;
                view.top.height = (view.card ? 3 : 2) / zoom;
            }
            const screenW = (r.x1 - r.x0) * zoom,
                screenH = (r.z1 - r.z0) * zoom;
            if (view.card) {
                const {shadow, header, hatch} = view.card,
                    offset = 3 / zoom;
                shadow.visible = visible && !view.data.aside;
                shadow.position.set(r.x0 + offset, -r.z1 + offset);
                shadow.width = r.x1 - r.x0;
                shadow.height = r.z1 - r.z0;
                if (header) {
                    header.visible = visible;
                    header.position.set(r.x0, -r.z1);
                    header.width = r.x1 - r.x0;
                    header.height = Math.min(HEADER_PX, screenH * 0.5) / zoom;
                }
                if (hatch) {
                    hatch.visible = visible;
                    hatch.position.set(r.x0, -r.z1);
                    hatch.width = r.x1 - r.x0;
                    hatch.height = r.z1 - r.z0;
                    hatch.tileScale.set(1 / zoom);
                    hatch.tilePosition.set(-r.x0, r.z1);
                }
                // 地面格：每 2 m 一格，跟着地图缩放（像地砖），区块一眼看得出是「地面」而不是空白。
                const floor = view.card.floor;
                if (floor) {
                    floor.visible = visible;
                    floor.position.set(r.x0, -r.z1);
                    floor.width = r.x1 - r.x0;
                    floor.height = r.z1 - r.z0;
                    floor.tileScale.set(2 / 32);
                    floor.tilePosition.set(-r.x0, r.z1);
                }
            }
            if (view.label) {
                // 地图的区域框包着房间，区名写在框边的表头里；攻略的区块与地图的房间是卡片，名字写在卡片的标题条里。
                if (view.card) {
                    // 方块左上角在画面外时，名字贴着画面边缘留在方块里（大区拉近后也知道自己在哪个区）。
                    const shift = view.order ? view.order.plate.width + 7 : 0,
                        need = shift + view.label.width;
                    let left = Math.round(Math.max(sx(r.x0) + 8, Math.min(8, sx(r.x1) - need - 10)));
                    const top = Math.round(Math.max(sy(r.z1) + 5, Math.min(5, sy(r.z0) - 26)));
                    // 房间北墙上的门（方牌在标题条里）：名字挪到门的右边；仍压到区域表头或别的名字时不写（名字在悬停提示里）。
                    if (view.data.kind === 'room') {
                        // 依次试：左上角、门的右边、标题条右端；取第一个不压门的位置。
                        const hitsDoor = (x: number) => {
                            for (let i = 0; i < doorBoxes.length; i += 4)
                                if (x - 2 < doorBoxes[i + 2]! && x + need + 2 > doorBoxes[i]! && top < doorBoxes[i + 3]! && top + 20 > doorBoxes[i + 1]!)
                                    return doorBoxes[i + 2]!;
                            return null;
                        };
                        const base = left,
                            beside = hitsDoor(base),
                            right = Math.round(Math.min(sx(r.x1), camera.width) - need - 8);
                        left =
                            beside === null
                                ? base
                                : ([Math.round(beside + 4), right].find(x => x >= sx(r.x0) + 4 && x + need <= sx(r.x1) - 6 && hitsDoor(x) === null) ?? base);
                    }
                    view.label.position.set(left + shift, top + Math.round((20 - view.label.height) / 2));
                    view.label.visible =
                        visible &&
                        view.label.width + shift <= screenW - 14 &&
                        left + need <= sx(r.x1) - 6 &&
                        screenH >= 30 &&
                        (view.data.kind !== 'room' || occupiedArea(left - 2, top + 2, left + need + 2, top + 18) === 0);
                    if (view.label.visible) pushName(left - 4, top - 4, left + need + 4, top + 24);
                    // 放不下全名时写短名（区号），全名在悬停提示里。
                    if (view.short) {
                        const show = visible && !view.label.visible && view.short.width + shift <= screenW - 10 && screenH >= 26;
                        view.short.visible = show;
                        if (show) {
                            view.short.position.set(left + shift, top + Math.round((20 - view.short.height) / 2));
                            pushName(left - 4, top - 4, left + shift + view.short.width + 4, top + 24);
                        }
                    }
                    if (view.order) {
                        const show = visible && shift + 4 <= screenW - 8 && screenH >= 26;
                        view.order.plate.visible = view.order.number.visible = show;
                        view.order.plate.position.set(left, top);
                        view.order.number.position.set(
                            Math.round(left + (view.order.plate.width - view.order.number.width) / 2),
                            top + Math.round((20 - view.order.number.height) / 2)
                        );
                        if (show && !view.label.visible && !view.short?.visible) pushName(left - 4, top - 4, left + view.order.plate.width + 4, top + 24);
                    }
                }
            }
            if (view.data.kind === 'zone' && !view.data.layerFill) {
                placeZoneHead(view, r, visible, screenW);
                continue;
            }
            const name = view.label?.visible ? view.label : view.short?.visible ? view.short : null;
            const reserve = name && view.card ? name.x + name.width + 6 : -Infinity;
            placeBadges(view.badges, r, view, visible && screenW >= 24 && screenH >= 24, reserve);
        }
        // 图标：图钉、入口 / 撤离标签占的地方记下来，行为标签让开它们。
        const named = new Set<string>();
        for (const view of icons.values()) {
            const visible = visibleAt(zoom, view.data);
            view.visible = visible;
            view.root.visible = visible;
            const x = Math.round(sx(view.data.x));
            let y = Math.round(sy(view.data.z));
            if (view.pin) {
                // 图钉压到区名 / 短名 / 顺序号时往下让到名牌下方，原位置留一个小点和一根细线指着。
                const half = PIN_PX / 2 + 2,
                    under = visible ? nameBottom(x - half, y - half, x + half, y + half) : null;
                const dy = under === null ? 0 : Math.ceil(under + half - y);
                view.pin.anchor.visible = view.pin.leader.visible = dy > 0;
                if (dy > 0) {
                    view.pin.anchor.position.set(0, -dy);
                    view.pin.leader.position.set(-0.75, -dy);
                    view.pin.leader.height = Math.max(0, dy - PIN_PX / 2);
                    y += dy;
                }
            }
            view.root.position.set(x, y);
            if (!visible) continue;
            if (view.chip) {
                // 上方压到区名或角标、或出了画面就翻到下方。
                const cost = () => {
                    const b = chipBox(view);
                    return clash(x + b[0], y + b[1], x + b[2], y + b[3]);
                };
                layoutChip(view, false);
                const above = cost();
                if (above > 0) {
                    layoutChip(view, true);
                    if (cost() >= above) layoutChip(view, false);
                }
                const box = chipBox(view);
                occupied.push(x + box[0] - 2, y + box[1] - 2, x + box[2] + 2, y + box[3] + 2);
            } else {
                const half = iconHalf(view);
                occupied.push(x - half, y - half, x + half, y + half);
            }
            // 拿走 / 完成的物件只剩印子，不再挂名字（免得名字压在路过的队员身上）；同名的物件（同一区的两件任务物品）名字只写一次。
            if (view.text) {
                const show = zoom >= 8 && !view.data.pair && iconStates.get(view.data.id) !== 'done' && !named.has(view.data.label);
                view.text.visible = show;
                if (show) named.add(view.data.label);
            }
        }
        // 门的「+」（编辑时可接新房间的空门洞）：在门洞外侧。
        for (const view of links.values()) {
            const visible = view.visible;
            if (view.plus) {
                const parentActive = selected.has(view.data.a) || hovered === view.data.a || hovered === view.data.id || blocks.size <= 2;
                view.plus.visible = visible && parentActive;
                const out = PLUS_PX;
                const [ax, az] = view.data.at;
                const ox = view.data.side === 'E' ? out : view.data.side === 'W' ? -out : 0,
                    oy = view.data.side === 'N' ? -out : view.data.side === 'S' ? out : 0;
                view.plus.position.set(sx(ax) + ox, sy(az) + oy);
            }
        }
        placeTags();
        for (const view of shapes.values()) {
            const visible = visibleAt(zoom, view.data);
            view.visible = visible;
            view.graphics.visible = visible;
            if (view.data.stroke === 'dashed' || view.data.kind === 'circle') drawShape(view);
        }
        placeGrid();
        drawMarks();
        drawLines();
        applyDim();
        placeFocusOverlay();
        const level = (options.zoomLevels ?? []).filter(threshold => zoom >= threshold).length;
        if (level !== lastZoomLevel) {
            lastZoomLevel = level;
            options.onZoomLevel?.(level);
        }
    };
    const placeGrid = () => {
        if (!gridMajor) return;
        const major = options.grid?.major ?? 10,
            minor = options.grid?.minor;
        const put = (sprite: TilingSprite, cell: number) => {
            const px = cell * camera.zoom;
            sprite.visible = px >= 10;
            sprite.width = camera.width;
            sprite.height = camera.height;
            const scale = px / 64;
            sprite.tileScale.set(scale);
            sprite.tilePosition.set(camera.width / 2 - camera.x * camera.zoom, camera.height / 2 + camera.z * camera.zoom);
        };
        put(gridMajor, major);
        if (gridMinor && minor) put(gridMinor, minor);
    };
    const drawMarks = () => {
        // 选中：琥珀 2 px 外框；悬停：边框加亮。只画少量对象，跟镜头一起重画。
        marks.clear();
        const outline = (r: Rect, color: number, width: number, gap: number) => {
            marks
                .rect(sx(r.x0) - gap, sy(r.z1) - gap, (r.x1 - r.x0) * camera.zoom + gap * 2, (r.z1 - r.z0) * camera.zoom + gap * 2)
                .stroke({width, color, alignment: 1});
        };
        const rectFor = (id: string): Rect | null => {
            const b = blocks.get(id);
            if (b?.visible) return b.rect;
            const i = icons.get(id);
            if (i?.visible) {
                const half = iconHalf(i) / camera.zoom;
                return {x0: i.data.x - half, z0: i.data.z - half, x1: i.data.x + half, z1: i.data.z + half};
            }
            return null;
        };
        // 聚光的区块：琥珀 3 px 边，压在相邻区块的边线上面。
        if (spotlight)
            for (const id of spotlight) {
                const b = blocks.get(id);
                if (b?.visible && b.data.kind === 'zone')
                    marks
                        .rect(sx(b.rect.x0), sy(b.rect.z1), (b.rect.x1 - b.rect.x0) * camera.zoom, (b.rect.z1 - b.rect.z0) * camera.zoom)
                        .stroke({width: 3, color: theme.accent, alignment: 0.5});
            }
        // 行为标签、门与入口 / 撤离标签在屏幕层：按它们的屏幕矩形描边。
        const screenBox = (id: string, color: number, width: number, gap: number) => {
            const tag = tags.get(id);
            if (tag?.visible) {
                const {x, y} = tag.badge.root.position;
                marks.rect(x - gap, y - gap, tag.badge.width + gap * 2, BADGE_H + gap * 2).stroke({width, color, alignment: 1});
                return true;
            }
            const link = links.get(id);
            if (link?.box) {
                const [x0, y0, x1, y1] = link.box;
                marks.rect(x0 - gap, y0 - gap, x1 - x0 + gap * 2, y1 - y0 + gap * 2).stroke({width, color, alignment: 1});
                return true;
            }
            const icon = icons.get(id);
            if (icon?.visible && icon.chip) {
                const b = chipBox(icon),
                    x = sx(icon.data.x),
                    y = sy(icon.data.z),
                    top = icon.chip.below ? CHIP_LIFT : -CHIP_LIFT - CHIP_H;
                marks.rect(x + b[0] - gap, y + top - gap, icon.chip.width + gap * 2, CHIP_H + gap * 2).stroke({width, color, alignment: 1});
                return true;
            }
            return false;
        };
        if (hovered && !selected.has(hovered) && !screenBox(hovered, theme.fg1, 1, 0)) {
            const r = rectFor(hovered);
            if (r) outline(r, theme.fg1, 1, 0);
        }
        for (const id of selected) {
            if (screenBox(id, theme.accent, 2, 1)) continue;
            const r = rectFor(id);
            if (r) outline(r, theme.accent, 2, 1);
        }
    };
    const anchorOf = (id: string): PlanPoint | null => {
        const b = blocks.get(id);
        if (b) return [(b.rect.x0 + b.rect.x1) / 2, (b.rect.z0 + b.rect.z1) / 2];
        const l = links.get(id);
        if (l) return l.data.at;
        const i = icons.get(id);
        if (i) return [i.data.x, i.data.z];
        // 行为标签：虚线从标签中心连出。
        const tag = tags.get(id);
        if (tag?.visible) {
            const {x, y} = tag.badge.root.position;
            return [camera.worldX(x + tag.badge.width / 2), camera.worldZ(y + BADGE_H / 2)];
        }
        // 合进「+N」牌的标签：虚线从那块牌连出。
        const stack = tag && tagStacks.get(tag.data.host);
        if (stack?.badge.root.visible) {
            const {x, y} = stack.badge.root.position;
            return [camera.worldX(x + stack.badge.width / 2), camera.worldZ(y + BADGE_H / 2)];
        }
        return null;
    };
    const lineTexts: BitmapText[] = [];
    const drawLines = () => {
        linesLayer.clear();
        let used = 0;
        const label = (value: string, x: number, y: number, color: number) => {
            let item = lineTexts[used];
            if (!item) {
                item = text(value, FONT_SANS, 12, color);
                lineTexts.push(item);
                lineLabels.addChild(item);
            }
            item.text = value;
            item.tint = color;
            item.visible = true;
            item.position.set(Math.round(x - item.width / 2), Math.round(y - 7));
            used++;
        };
        const order = [...lines].sort((a, b) => Number(selected.has(a.id)) - Number(selected.has(b.id)));
        for (const line of order) {
            // 路线常驻；关系线平时隐藏，按需显示。
            if (line.kind !== 'route' && visibleLines !== 'all' && !visibleLines.has(line.id) && !selected.has(line.id)) continue;
            const color = selected.has(line.id) ? theme.accent : line.pair ? familyColor(PAIR_FAMILIES[(line.pair - 1) % PAIR_FAMILIES.length]!) : theme.fg2;
            if (line.kind === 'route' && line.points && line.points.length > 1) {
                // 主路线：2 px 折线，每隔约 80 px 一个指向前进方向的小箭头。
                const pts = line.points,
                    routeColor = selected.has(line.id) ? theme.accent : theme.fg3,
                    routeAlpha = spotlight ? 0.4 : 0.9;
                linesLayer.moveTo(sx(pts[0]![0]), sy(pts[0]![1]));
                for (let i = 1; i < pts.length; i++) linesLayer.lineTo(sx(pts[i]![0]), sy(pts[i]![1]));
                linesLayer.stroke({width: 2, color: routeColor, alpha: routeAlpha, join: 'round', cap: 'round'});
                let next = 40;
                for (let i = 1; i < pts.length; i++) {
                    const ax = sx(pts[i - 1]![0]),
                        ay = sy(pts[i - 1]![1]),
                        bx = sx(pts[i]![0]),
                        by = sy(pts[i]![1]),
                        len = Math.hypot(bx - ax, by - ay);
                    if (len < 1) continue;
                    const ux = (bx - ax) / len,
                        uy = (by - ay) / len;
                    for (; next < len; next += 80) {
                        const x = ax + ux * next,
                            y = ay + uy * next;
                        linesLayer
                            .poly([x + ux * 4, y + uy * 4, x - ux * 3 - uy * 4, y - uy * 3 + ux * 4, x - ux * 3 + uy * 4, y - uy * 3 - ux * 4])
                            .fill({color: routeColor, alpha: routeAlpha});
                    }
                    next -= len;
                }
                continue;
            }
            const a = line.from ? anchorOf(line.from) : null,
                b = line.to ? anchorOf(line.to) : null;
            if (!a || !b) continue;
            const ax = sx(a[0]),
                ay = sy(a[1]),
                bx = sx(b[0]),
                by = sy(b[1]);
            // 二次曲线：控制点在中点的法线方向上，偏离长度的 20%，绕开方块中心。
            const mx = (ax + bx) / 2,
                my = (ay + by) / 2,
                dx = bx - ax,
                dy = by - ay,
                len = Math.hypot(dx, dy) || 1,
                cx = mx - (dy / len) * len * 0.2,
                cy = my + (dx / len) * len * 0.2;
            const steps = Math.max(8, Math.min(48, Math.round(len / 12)));
            let px = ax,
                py = ay,
                on = true,
                left = line.certain ? Infinity : 6;
            linesLayer.moveTo(ax, ay);
            for (let i = 1; i <= steps; i++) {
                const t = i / steps,
                    u = 1 - t,
                    x = u * u * ax + 2 * u * t * cx + t * t * bx,
                    y = u * u * ay + 2 * u * t * cy + t * t * by;
                if (line.certain) linesLayer.lineTo(x, y);
                else {
                    const seg = Math.hypot(x - px, y - py);
                    left -= seg;
                    if (on) linesLayer.lineTo(x, y);
                    else linesLayer.moveTo(x, y);
                    if (left <= 0) {
                        on = !on;
                        left = on ? 6 : 4;
                    }
                }
                px = x;
                py = y;
            }
            linesLayer.stroke({width: 1.5, color});
            // 箭头：沿曲线末端切线方向。
            const tx = bx - cx,
                ty = by - cy,
                tl = Math.hypot(tx, ty) || 1,
                ux = tx / tl,
                uy = ty / tl;
            linesLayer.poly([bx, by, bx - ux * 8 - uy * 4, by - uy * 8 + ux * 4, bx - ux * 8 + uy * 4, by - uy * 8 - ux * 4]).fill({color});
            if (line.pair) {
                const mark = pairNumber(line.pair);
                label(mark, ax + (cx - ax) * 0.25, ay + (cy - ay) * 0.25, color);
                label(mark, bx + (cx - bx) * 0.25, by + (cy - by) * 0.25, color);
            }
        }
        for (let i = used; i < lineTexts.length; i++) lineTexts[i]!.visible = false;
    };
    const applyDim = () => {
        // 压暗：调用方点名的，加上聚光时聚光以外的（聚光区块里的物件跟着区块一起亮）。
        const lit = (id: string) => !spotlight || spotlight.has(id);
        const alpha = (id: string, on = lit(id)) => (dimmed.has(id) || !on ? PLAN_DIM : 1);
        const inFocusBlock = (x: number, z: number) => {
            if (!spotlight) return true;
            for (const id of spotlight) {
                const b = blocks.get(id);
                if (b && inRect(b.rect, x, z)) return true;
            }
            return false;
        };
        for (const [id, view] of blocks) {
            const a = alpha(id);
            view.fill.alpha = blockAlpha(view) * a;
            view.outline.alpha = a;
            if (view.label) view.label.alpha = a;
            if (view.top) view.top.alpha = a;
            for (const b of view.badges) b.root.alpha = a;
            if (view.card) {
                view.card.shadow.alpha = (theme.dark ? 0.45 : 0.18) * a;
                if (view.card.header) view.card.header.alpha = a;
                if (view.card.hatch) view.card.hatch.alpha = a;
                if (view.card.floor) view.card.floor.alpha = a;
            }
            if (view.order) {
                view.order.plate.alpha = view.order.number.alpha = a;
            }
            if (view.tag) view.tag.alpha = a;
            if (view.strip) view.strip.alpha = a;
            if (view.short) view.short.alpha = a;
            if (view.overflow) view.overflow.alpha = a;
        }
        // 打开的门（攻略回放）：整扇门淡下去。
        for (const [id, view] of links) view.root.alpha = alpha(id) * (view.open ? 0.35 : 1);
        for (const [id, view] of icons) view.root.alpha = alpha(id, lit(id) || inFocusBlock(view.data.x, view.data.z));
        for (const [id, view] of shapes) view.graphics.alpha = alpha(id);
        // 行为标签跟着宿主亮暗（自己被点名压暗时也压暗）。
        for (const [id, view] of tags) {
            const host = view.data.host,
                a = dimmed.has(id) ? PLAN_DIM : alpha(host, lit(host) || lit(id));
            view.badge.root.alpha = a;
        }
    };

    // ---------- 渲染循环 ----------
    const wake = () => {
        if (initialized && !destroyed && options.mode !== 'preview' && !app.ticker.started) app.ticker.start();
    };
    const invalidate = () => {
        if (!initialized || destroyed) return;
        if (options.mode === 'preview') {
            if (cameraDirty) {
                place();
                cameraDirty = false;
            }
            app.render();
            return;
        }
        wake();
    };
    const notifyView = (source: PlanViewSource) => {
        if (camera.x === lastNotified.x && camera.z === lastNotified.z && camera.zoom === lastNotified.zoom) return;
        lastNotified = {x: camera.x, z: camera.z, zoom: camera.zoom};
        const view = {x: camera.x, z: camera.z, zoom: camera.zoom};
        options.onViewChange?.(view, source);
        viewListeners.emit(view, source);
    };
    const tick = () => {
        const now = performance.now() / 1000;
        if (camera.step(now)) cameraDirty = true;
        if (cameraDirty) {
            place();
            cameraDirty = false;
            notifyView(camera.source);
        }
        if (!camera.moving && holds.size === 0) app.ticker.stop();
    };

    // ---------- 拾取 ----------
    const pick = (px: number, py: number): string | null => {
        const x = camera.worldX(px),
            z = camera.worldZ(py);
        let best: string | null = null,
            bestDistance = Infinity;
        const tag = tagAt(px, py);
        if (tag) return tag.data.id;
        // 点「+N」牌选中它的宿主（展开靠悬停）。
        const stack = stackAt(px, py);
        if (stack) return stack;
        for (const view of blocks.values()) {
            const h = view.head;
            if (view.visible && h && px >= h[0] && px <= h[2] && py >= h[1] && py <= h[3]) return view.data.id;
        }
        for (const view of icons.values()) {
            if (!view.visible || !view.chip) continue;
            const b = chipBox(view),
                x0 = sx(view.data.x),
                y0 = sy(view.data.z);
            if (px >= x0 + b[0] && px <= x0 + b[2] && py >= y0 + b[1] && py <= y0 + b[3]) return view.data.id;
        }
        // 门画在图标上面：方牌和它的角标都选中这扇门（至少按 PICK_MIN_PX 见方算）。
        for (const view of links.values()) {
            if (view.plus?.visible && Math.hypot(view.plus.x - px, view.plus.y - py) <= PLUS_PX / 2 + 2) return 'plus:' + view.data.id;
            const b = view.box;
            if (!b) continue;
            const padX = Math.max(0, (PICK_MIN_PX - (b[2] - b[0])) / 2),
                padY = Math.max(0, (PICK_MIN_PX - (b[3] - b[1])) / 2);
            if (px >= b[0] - padX && px <= b[2] + padX && py >= b[1] - padY && py <= b[3] + padY) return view.data.id;
        }
        for (const view of icons.values()) {
            if (!view.visible) continue;
            const d = Math.hypot(view.root.x - px, view.root.y - py);
            if (d <= Math.max(iconHalf(view), ICON_PX / 2 + 3) && d < bestDistance) {
                best = view.data.id;
                bestDistance = d;
            }
        }
        if (best) return best;
        const ordered = [...scene.blocks].reverse();
        for (const row of ordered) {
            const view = blocks.get(row.id);
            if (view?.visible && view.data.kind === 'room' && inRect(view.rect, x, z)) return row.id;
        }
        for (const row of ordered) {
            const view = blocks.get(row.id);
            if (view?.visible && view.data.kind === 'zone' && inRect(view.rect, x, z)) return row.id;
        }
        return null;
    };
    const labelOf = (id: string): string | null => {
        if (id.startsWith('plus:')) return links.get(id.slice(5))?.data.label ?? null;
        // 门的提示：门本身，后面接门上的全部条件（拉远时角标收起，条件仍在提示里）。
        const link = links.get(id);
        if (link) return [link.data.label, ...(link.data.badges ?? []).map(row => row.label)].join(' · ');
        return tags.get(id)?.data.label ?? icons.get(id)?.data.label ?? blocks.get(id)?.data.label ?? null;
    };
    const badgeAt = (px: number, py: number): PlanBadge | null => {
        const hit = (b: BadgeView, ox: number, oy: number) => {
            if (!b.root.visible) return false;
            const x = ox + b.root.x,
                y = oy + b.root.y;
            return px >= x && px <= x + b.width && py >= y && py <= y + b.height;
        };
        for (const view of blocks.values()) for (const b of view.badges) if (hit(b, 0, 0)) return b.data;
        for (const view of links.values()) if (view.cornered) for (const b of view.badges) if (hit(b, view.root.x, view.root.y)) return b.data;
        return null;
    };
    const showTip = (value: string | null, px: number, py: number) => {
        if (!value) {
            tip.dataset.open = 'false';
            return;
        }
        tip.textContent = value;
        tip.dataset.open = 'true';
        const w = tip.offsetWidth,
            h = tip.offsetHeight;
        const left = Math.min(camera.width - w - 4, Math.max(4, px + 12)),
            top = py + 18 + h > camera.height ? py - h - 10 : py + 18;
        tip.style.left = left + 'px';
        tip.style.top = top + 'px';
    };

    // ---------- 输入 ----------
    let drag: {x: number; y: number; pan: boolean; moved: boolean; block: boolean} | null = null,
        spaceDown = false;
    const modifiers = (e: MouseEvent | KeyboardEvent) => ({shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey, alt: e.altKey});
    const local = (e: MouseEvent) => {
        const r = host.getBoundingClientRect();
        return {x: e.clientX - r.left, y: e.clientY - r.top};
    };
    const onPointerDown = (e: PointerEvent) => {
        if (options.mode === 'preview') return;
        host.focus({preventScroll: true});
        const p = local(e),
            pan = e.button === 1 || (e.button === 0 && (options.mode === 'readOnly' || (spaceDown && options.spacePan === true)));
        if (e.button === 2) return;
        // 编辑模式按住一间房：交给调用方拖动（吸附、预览都在调用方）。
        const id = !pan && e.button === 0 && options.mode === 'edit' && options.onBlockDrag ? pick(p.x, p.y) : null;
        const block = !!id && blocks.get(id)?.data.kind === 'room' && options.onBlockDrag!.start(id, [camera.worldX(p.x), camera.worldZ(p.y)]);
        drag = {x: p.x, y: p.y, pan, moved: false, block};
        host.setPointerCapture(e.pointerId);
        if (pan) e.preventDefault();
    };
    const onPointerMove = (e: PointerEvent) => {
        const p = local(e);
        if (drag) {
            const dx = p.x - drag.x,
                dy = p.y - drag.y;
            if (!drag.moved && Math.hypot(dx, dy) > 3) drag.moved = true;
            if (drag.moved && drag.pan) {
                camera.panBy(dx, dy);
                drag.x = p.x;
                drag.y = p.y;
                cameraDirty = true;
                wake();
                showTip(null, 0, 0);
            }
            if (drag.moved && drag.block) {
                host.style.cursor = 'grabbing';
                showTip(null, 0, 0);
                options.onBlockDrag!.move([camera.worldX(p.x), camera.worldZ(p.y)]);
            }
            return;
        }
        // 「+N」牌：悬停展开；指针移到展开的那一列上时保持展开。
        const stackHost = stackAt(p.x, p.y),
            overTag = tagAt(p.x, p.y);
        const open = stackHost ?? (overTag && overTag.data.host === openStack ? openStack : null);
        if (open !== openStack) {
            openStack = open;
            cameraDirty = true;
            invalidate();
        }
        // 展开的一列本身就是说明，不再叠一块提示；移到某一块上再看它的完整说明。
        if (stackHost) {
            host.style.cursor = 'pointer';
            showTip(null, 0, 0);
            return;
        }
        const id = pick(p.x, p.y),
            b = badgeAt(p.x, p.y);
        if (id !== hovered) {
            hovered = id?.startsWith('plus:') ? id.slice(5) : id;
            options.onHover?.(hovered);
            cameraDirty = true;
            invalidate();
        }
        host.style.cursor = id ? 'pointer' : options.mode === 'readOnly' ? 'grab' : 'default';
        showTip(b?.label ?? (id ? labelOf(id) : null), p.x, p.y);
    };
    const onPointerUp = (e: PointerEvent) => {
        if (!drag) return;
        const p = local(e),
            d = drag;
        drag = null;
        if (host.hasPointerCapture(e.pointerId)) host.releasePointerCapture(e.pointerId);
        if (d.block) options.onBlockDrag!.end(d.moved && e.type === 'pointerup' ? [camera.worldX(p.x), camera.worldZ(p.y)] : null);
        if (d.moved) return;
        if (e.button !== 0) return;
        const id = pick(p.x, p.y);
        if (id?.startsWith('plus:')) {
            options.onPlus?.(id.slice(5));
            return;
        }
        options.onPick?.(id, modifiers(e));
    };
    const onLeave = () => {
        if (!drag) {
            showTip(null, 0, 0);
            if (openStack) {
                openStack = null;
                cameraDirty = true;
                invalidate();
            }
            if (hovered) {
                hovered = null;
                options.onHover?.(null);
                cameraDirty = true;
                invalidate();
            }
        }
    };
    const onWheel = (e: WheelEvent) => {
        if (options.mode === 'preview') return;
        e.preventDefault();
        const p = local(e),
            factor = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0015));
        camera.zoomAt(p.x, p.y, factor);
        cameraDirty = true;
        wake();
        showTip(null, 0, 0);
    };
    const onContext = (e: MouseEvent) => {
        if (options.mode !== 'edit') return;
        e.preventDefault();
        const p = local(e);
        options.onContext?.(pick(p.x, p.y), p);
    };
    const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === ' ' && options.spacePan) {
            spaceDown = true;
            e.preventDefault();
            return;
        }
        if (e.key === 'Escape' && drag?.block) {
            options.onBlockDrag!.end(null);
            drag = null;
            e.preventDefault();
            return;
        }
        const binding = options.keys?.find(row => row.key === e.key);
        if (binding && !(e.target instanceof HTMLInputElement)) {
            e.preventDefault();
            binding.run(e);
        }
    };
    const onKeyUp = (e: KeyboardEvent) => {
        if (e.key === ' ') spaceDown = false;
    };

    // ---------- 键盘焦点叠层 ----------
    function refreshFocusOverlay() {
        if (!options.focusOverlay) return;
        focusLayer.replaceChildren();
        const zones = scene.blocks.filter(row => row.kind === 'zone');
        const rows = focusZone ? scene.blocks.filter(row => row.kind === 'room' && row.parent === focusZone) : zones;
        for (const row of rows) {
            const button = document.createElement('button');
            button.type = 'button';
            button.dataset.id = row.id;
            button.setAttribute('aria-label', options.describe?.(row.id) ?? row.label ?? row.id);
            button.style.pointerEvents = 'auto';
            button.addEventListener('focus', () => {
                live.textContent = button.getAttribute('aria-label');
                options.onHover?.(row.id);
                hovered = row.id;
                cameraDirty = true;
                invalidate();
            });
            button.addEventListener('keydown', e => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    e.stopPropagation();
                    options.onPick?.(row.id, modifiers(e));
                    if (row.kind === 'zone' && scene.blocks.some(b => b.parent === row.id)) {
                        focusZone = row.id;
                        refreshFocusOverlay();
                        (focusLayer.firstElementChild as HTMLElement | null)?.focus();
                    }
                } else if (e.key === 'Escape' && focusZone) {
                    e.preventDefault();
                    e.stopPropagation();
                    const back = focusZone;
                    focusZone = null;
                    refreshFocusOverlay();
                    (focusLayer.querySelector(`[data-id="${CSS.escape(back)}"]`) as HTMLElement | null)?.focus();
                }
            });
            button.addEventListener('pointerdown', e => e.preventDefault());
            focusLayer.append(button);
        }
        placeFocusOverlay();
    }
    function placeFocusOverlay() {
        if (!options.focusOverlay) return;
        for (const button of focusLayer.children as HTMLCollectionOf<HTMLElement>) {
            const view = blocks.get(button.dataset.id!);
            if (!view) continue;
            const r = view.rect;
            button.style.left = sx(r.x0) + 'px';
            button.style.top = sy(r.z1) + 'px';
            button.style.width = (r.x1 - r.x0) * camera.zoom + 'px';
            button.style.height = (r.z1 - r.z0) * camera.zoom + 'px';
            button.style.pointerEvents = 'none';
        }
    }

    // ---------- 镜头 ----------
    /** 最近一次程序框选的范围：画布尺寸变化时重新框（用户自己拖过或缩放过就不再管）。 */
    let framed: {x0: number; z0: number; x1: number; z1: number; padding: number; extra: PlanInsets | undefined} | null = null;
    /** 画布边上被叠层盖住的像素（例如底部的步骤说明）：程序框选时让开。 */
    const insets = {top: 0, right: 0, bottom: 0, left: 0};
    /** 程序框选：常驻的 insets 加上这一次另给的 extra（浮动工具条）。 */
    const frameRect = (
        x0: number,
        z0: number,
        x1: number,
        z1: number,
        padding: number,
        extra: PlanInsets | undefined,
        opts: {animate?: boolean; duration?: number}
    ) => {
        framed = {x0, z0, x1, z1, padding, extra};
        const top = insets.top + (extra?.top ?? 0),
            right = insets.right + (extra?.right ?? 0),
            bottom = insets.bottom + (extra?.bottom ?? 0),
            left = insets.left + (extra?.left ?? 0);
        const w = Math.max(1, x1 - x0),
            h = Math.max(1, z1 - z0),
            availW = Math.max(40, camera.width - left - right),
            availH = Math.max(40, camera.height - top - bottom);
        const zoom = camera.clampZoom(Math.min(availW / (w * (1 + padding * 2)), availH / (h * (1 + padding * 2))));
        applyView({x: (x0 + x1) / 2 - (left - right) / 2 / zoom, z: (z0 + z1) / 2 + (top - bottom) / 2 / zoom, zoom}, opts);
    };
    /** 画布尺寸或 insets 变了：重新框最近一次程序框选的范围（用户自己动过镜头就不管）。 */
    const reframe = () => {
        if (framed && camera.source !== 'user') {
            const f = framed;
            frameRect(f.x0, f.z0, f.x1, f.z1, f.padding, f.extra, {animate: false});
        }
    };
    const setView = (view: PlanView, opts: {animate?: boolean; duration?: number} = {}) => {
        framed = null;
        applyView(view, opts);
    };
    const applyView = (view: PlanView, opts: {animate?: boolean; duration?: number}) => {
        if (opts.animate && !reduced && initialized) camera.animate(view, performance.now() / 1000, opts.duration);
        else camera.set(view, 'program');
        cameraDirty = true;
        invalidate();
    };
    const boundsOf = (ids?: readonly string[]): Rect | null => {
        let r: Rect | null = null;
        const add = (o: Rect) => {
            r = r ? {x0: Math.min(r.x0, o.x0), z0: Math.min(r.z0, o.z0), x1: Math.max(r.x1, o.x1), z1: Math.max(r.z1, o.z1)} : {...o};
        };
        const want = ids ? new Set(ids) : null;
        for (const row of scene.blocks) if (!want || want.has(row.id)) add(blocks.get(row.id)?.rect ?? rectOf(row.x, row.z, row.w, row.h));
        for (const row of scene.links) if (want?.has(row.id)) add(links.get(row.id)?.rect ?? linkRect(row));
        for (const row of scene.icons) if (want?.has(row.id)) add({x0: row.x - 4, z0: row.z - 4, x1: row.x + 4, z1: row.z + 4});
        return r;
    };
    const fit = (ids?: readonly string[], opts: PlanFrameOptions = {}) => {
        const r = boundsOf(ids);
        if (!r) return;
        frameRect(r.x0, r.z0, r.x1, r.z1, opts.padding ?? options.fitPadding ?? 0.08, opts.insets, opts);
        if (!ids) {
            camera.min = Math.min(camera.viewFor(r.x0, r.z0, r.x1, r.z1, 0.08).zoom * 0.5, 4);
        }
    };

    // ---------- 主题 ----------
    const restyle = () => {
        theme = readPlanTheme(host);
        if (!initialized) return;
        app.renderer.background.color = theme.stage;
        installFonts();
        // 文字与角标的颜色跟主题走：整场重建（主题切换不频繁）。
        for (const view of blocks.values()) destroyBlock(view);
        for (const view of links.values()) destroyLink(view);
        for (const view of icons.values()) view.root.destroy({children: true});
        for (const view of shapes.values()) view.graphics.destroy();
        for (const view of tags.values()) destroyTag(view);
        for (const stack of tagStacks.values()) stack.badge.root.destroy({children: true});
        tagStacks.clear();
        blocks.clear();
        links.clear();
        icons.clear();
        shapes.clear();
        tags.clear();
        shadowLayer.removeChildren();
        zonesLayer.removeChildren();
        roomsLayer.removeChildren();
        shapesLayer.removeChildren();
        labelsLayer.removeChildren();
        badgesLayer.removeChildren();
        iconsLayer.removeChildren();
        doorsLayer.removeChildren();
        plusLayer.removeChildren();
        chipsLayer.removeChildren();
        tagsLayer.removeChildren();
        for (const item of lineTexts) item.destroy();
        lineTexts.length = 0;
        buildGrid();
        setScene(scene);
        themeListeners.emit();
    };
    /** 上下文恢复：图集画回同一块画布（调用方拿到的帧继续有效），换一代位图字体，再整场重建（网格、地面格、斜线一起重画）。 */
    const recoverContext = async () => {
        if (destroyed || !initialized || !atlas) return;
        await atlas.redraw();
        if (destroyed) return;
        fontGeneration++;
        restyle();
    };
    const gridTexture = (alpha: number) => {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 64;
        const context = canvas.getContext('2d')!;
        const c = theme.dark ? mix(theme.stage, 0xffffff, 0.5) : mix(theme.stage, 0x000000, 0.5);
        context.fillStyle = `rgba(${(c >> 16) & 255},${(c >> 8) & 255},${c & 255},${alpha})`;
        context.fillRect(0, 0, 64, 1);
        context.fillRect(0, 0, 1, 64);
        const texture = Texture.from(canvas);
        texture.source.addressMode = 'repeat';
        return texture;
    };
    function buildGrid() {
        gridMinor?.destroy({texture: true});
        gridMajor?.destroy({texture: true});
        gridMinor = gridMajor = null;
        grid.removeChildren();
        if (options.grid?.minor) {
            gridMinor = new TilingSprite({texture: gridTexture(theme.dark ? 0.05 : 0.06), width: 1, height: 1});
            grid.addChild(gridMinor);
        }
        if (options.grid) {
            gridMajor = new TilingSprite({texture: gridTexture(theme.dark ? 0.1 : 0.12), width: 1, height: 1});
            grid.addChild(gridMajor);
        }
        // 路线外区块的斜线：10 px 一条，颜色取次要文字色。
        hatchTexture?.destroy(true);
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 10;
        const context = canvas.getContext('2d')!,
            c = theme.fg3;
        context.strokeStyle = `rgba(${(c >> 16) & 255},${(c >> 8) & 255},${c & 255},${theme.dark ? 0.32 : 0.38})`;
        context.lineWidth = 1.2;
        context.beginPath();
        context.moveTo(-1, 11);
        context.lineTo(11, -1);
        context.moveTo(-1, 1);
        context.lineTo(1, -1);
        context.moveTo(9, 11);
        context.lineTo(11, 9);
        context.stroke();
        hatchTexture = Texture.from(canvas);
        hatchTexture.source.addressMode = 'repeat';
        // 区块的地面格：32 px 一格（世界里缩成 2 m），细线加四角小点。
        floorTexture?.destroy(true);
        const tile = document.createElement('canvas');
        tile.width = tile.height = 32;
        const t2 = tile.getContext('2d')!,
            f = theme.fg1;
        const rgba = (alpha: number) => `rgba(${(f >> 16) & 255},${(f >> 8) & 255},${f & 255},${alpha})`;
        t2.fillStyle = rgba(theme.dark ? 0.05 : 0.055);
        t2.fillRect(0, 0, 32, 1.5);
        t2.fillRect(0, 0, 1.5, 32);
        t2.fillStyle = rgba(theme.dark ? 0.12 : 0.13);
        t2.fillRect(0, 0, 3, 3);
        floorTexture = Texture.from(tile);
        floorTexture.source.addressMode = 'repeat';
    }

    // 宿主尺寸：建画布时宿主可能还是 0（还没排版、在隐藏的页签里）。pixi 等宿主有了尺寸才初始化；之后每次尺寸变化都同步渲染尺寸并重新取景。
    const hasSize = () => host.clientWidth > 0 && host.clientHeight > 0;
    let sized: (() => void) | null = null;
    const hostSized = new Promise<void>(resolve => {
        if (hasSize()) resolve();
        else sized = resolve;
    });
    const syncSize = () => {
        camera.width = Math.max(1, host.clientWidth);
        camera.height = Math.max(1, host.clientHeight);
        const all = boundsOf();
        if (all) camera.min = Math.min(camera.viewFor(all.x0, all.z0, all.x1, all.z1, 0.08).zoom * 0.5, 4);
        reframe();
        if (initialized) app.renderer.resize(camera.width, camera.height);
        cameraDirty = true;
        invalidate();
    };
    const resizeObserver = new ResizeObserver(() => {
        if (hasSize() && sized) {
            sized();
            sized = null;
        }
        syncSize();
    });

    /** 渲染器建不起来时画布里唯一的一份提示；点「重试」再建一次。 */
    const showError = (retry: () => void) => {
        host.querySelector(':scope > .plan-error')?.remove();
        const box = document.createElement('div');
        box.className = 'plan-error';
        box.setAttribute('role', 'alert');
        const message = document.createElement('p');
        message.textContent = t('planCanvas.webglUnavailable');
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = t('planCanvas.retry');
        button.addEventListener('click', () => {
            box.remove();
            retry();
        });
        box.append(message, button);
        host.append(box);
    };
    const externalLayers: {container: Container; z: number; space: 'world' | 'screen'}[] = [];
    let resolveReady: () => void = () => {};
    const ready = new Promise<void>(resolve => {
        resolveReady = resolve;
    });
    void (async function init() {
        await hostSized;
        if (destroyed) return;
        camera.width = Math.max(1, host.clientWidth);
        camera.height = Math.max(1, host.clientHeight);
        try {
            // 只用 WebGL：特效与描边着色器是 GLSL 写的，WebGPU 下画不对。没有 WebGL 时 pixi 会自己换 WebGPU，这里先拦住，给出报错状态。
            const probe = document.createElement('canvas');
            if (!probe.getContext('webgl2') && !probe.getContext('webgl')) throw new Error('WebGL unavailable');
            await app.init({
                background: theme.stage,
                antialias: true,
                resolution: Math.max(1, window.devicePixelRatio || 1),
                autoDensity: true,
                preference: 'webgl',
                width: camera.width,
                height: camera.height,
                autoStart: false,
                sharedTicker: false,
                eventMode: 'none'
            });
        } catch (error) {
            if (destroyed) return;
            console.error('[plan-canvas] renderer init failed', error);
            showError(() => {
                void init();
            });
            return;
        }
        if (destroyed) {
            app.destroy(true);
            return;
        }
        atlas = await buildGlyphAtlas(Math.max(1, window.devicePixelRatio || 1));
        if (destroyed) {
            app.destroy(true);
            atlas.destroy();
            return;
        }
        installFonts();
        host.prepend(app.canvas);
        app.canvas.setAttribute('aria-hidden', 'true');
        // 上下文恢复：pixi 会重传纹理，但画布生成的图集、位图字体、网格与地面格可能已被浏览器清空，这里全部重画再整场重建。
        app.canvas.addEventListener('webglcontextrestored', () => {
            void recoverContext();
        });
        world.addChild(shadowLayer, zonesLayer, roomsLayer, shapesLayer);
        screen.addChild(linesLayer, labelsLayer, badgesLayer, iconsLayer, doorsLayer, lineLabels, plusLayer, marks, chipsLayer, tagsLayer);
        app.stage.addChild(grid, world, screen);
        for (const layer of externalLayers) attachLayer(layer);
        buildGrid();
        app.ticker.add(tick);
        initialized = true;
        // 初始化期间宿主尺寸可能又变了：按现在的尺寸同步一次。
        syncSize();
        setScene(scene);
        invalidate();
        resolveReady();
    })();
    resizeObserver.observe(host);
    function attachLayer(layer: {container: Container; z: number; space: 'world' | 'screen'}) {
        const parent = layer.space === 'world' ? world : screen;
        layer.container.zIndex = layer.z;
        parent.sortableChildren = true;
        parent.addChild(layer.container);
    }

    const stopTheme = watchTheme(restyle);
    const stopMotion = watchReducedMotion(value => {
        reduced = value;
        motionListeners.emit(value);
    });
    host.addEventListener('pointerdown', onPointerDown);
    host.addEventListener('pointermove', onPointerMove);
    host.addEventListener('pointerup', onPointerUp);
    host.addEventListener('pointercancel', onPointerUp);
    host.addEventListener('pointerleave', onLeave);
    host.addEventListener('wheel', onWheel, {passive: false});
    host.addEventListener('contextmenu', onContext);
    host.addEventListener('keydown', onKeyDown);
    host.addEventListener('keyup', onKeyUp);

    const api: PlanCanvas = {
        ready,
        setScene,
        setSelection(state) {
            if (state.selected) selected = new Set(state.selected);
            if (state.hovered !== undefined) hovered = state.hovered;
            if (state.dimmed) dimmed = new Set(state.dimmed);
            cameraDirty = true;
            invalidate();
        },
        setVisibleLines(ids) {
            visibleLines = ids === 'all' ? 'all' : new Set(ids);
            cameraDirty = true;
            invalidate();
        },
        setLinkStates(states) {
            linkStates = states;
            for (const view of links.values()) {
                const open = (states.get(view.data.id) ?? view.data.state) === 'open';
                if (open !== view.open) styleLink(view);
            }
            applyDim();
            invalidate();
        },
        setIconStates(states) {
            iconStates = states;
            for (const view of icons.values()) styleIcon(view);
            applyDim();
            invalidate();
        },
        setSpotlight(ids) {
            const next = ids ? new Set(ids) : null;
            if ((!next && !spotlight) || (next && spotlight && next.size === spotlight.size && [...next].every(id => spotlight!.has(id)))) return;
            spotlight = next;
            for (const view of blocks.values()) styleBlock(view);
            cameraDirty = true;
            invalidate();
        },
        setInsets(next) {
            insets.top = next.top ?? 0;
            insets.right = next.right ?? 0;
            insets.bottom = next.bottom ?? 0;
            insets.left = next.left ?? 0;
            reframe();
        },
        fit,
        focus(id, opts = {}) {
            const r = boundsOf([id]);
            if (!r) return;
            const v = camera.viewFor(r.x0, r.z0, r.x1, r.z1, 0.6);
            setView({x: v.x, z: v.z, zoom: Math.max(camera.zoom, Math.min(v.zoom, camera.zoom * 4))}, opts);
        },
        frame(rect, opts = {}) {
            const [x, z, w, h] = rect;
            frameRect(x, z, x + w, z + h, opts.padding ?? 0.1, opts.insets, opts);
        },
        setView,
        getView: () => ({x: camera.x, z: camera.z, zoom: camera.zoom}),
        onViewChange: viewListeners.subscribe,
        rectOf(id, out) {
            const icon = icons.get(id)?.data,
                r = blocks.get(id)?.rect ?? links.get(id)?.rect ?? (icon ? {x0: icon.x, z0: icon.z, x1: icon.x, z1: icon.z} : null);
            if (!r) return false;
            out[0] = r.x0;
            out[1] = r.z0;
            out[2] = r.x1;
            out[3] = r.z1;
            return true;
        },
        worldToScreen(x, z, out) {
            out.x = camera.screenX(x);
            out.y = camera.screenY(z);
        },
        get zoom() {
            return camera.zoom;
        },
        get size() {
            sizeView.width = camera.width;
            sizeView.height = camera.height;
            return sizeView;
        },
        mountLayer(container, opts) {
            const layer = {container, ...opts};
            externalLayers.push(layer);
            if (initialized) attachLayer(layer);
            return () => {
                const index = externalLayers.indexOf(layer);
                if (index >= 0) externalLayers.splice(index, 1);
                container.parent?.removeChild(container);
            };
        },
        get ticker() {
            return app.ticker;
        },
        hold(key, active) {
            if (active) {
                holds.add(key);
                wake();
            } else holds.delete(key);
        },
        invalidate,
        get theme() {
            return theme;
        },
        glyph(name) {
            if (!atlas) throw new Error('PlanCanvas is not ready');
            return atlas.get(name);
        },
        font(kind) {
            if (!fonts) throw new Error('PlanCanvas is not ready');
            return fonts.names[kind];
        },
        onThemeChange: themeListeners.subscribe,
        get reducedMotion() {
            return reduced;
        },
        onReducedMotionChange: motionListeners.subscribe,
        async toImage() {
            await ready;
            place();
            return app.renderer.extract.canvas({target: app.stage, resolution: app.renderer.resolution}) as HTMLCanvasElement;
        },
        destroy() {
            if (destroyed) return;
            destroyed = true;
            stopTheme();
            stopMotion();
            resizeObserver.disconnect();
            host.removeEventListener('pointerdown', onPointerDown);
            host.removeEventListener('pointermove', onPointerMove);
            host.removeEventListener('pointerup', onPointerUp);
            host.removeEventListener('pointercancel', onPointerUp);
            host.removeEventListener('pointerleave', onLeave);
            host.removeEventListener('wheel', onWheel);
            host.removeEventListener('contextmenu', onContext);
            host.removeEventListener('keydown', onKeyDown);
            host.removeEventListener('keyup', onKeyUp);
            tip.remove();
            live.remove();
            focusLayer.remove();
            if (initialized) {
                app.ticker.stop();
                app.destroy(true, {children: true});
                atlas?.destroy();
            }
            // 文字已经随舞台销毁，这时才归还字体（别的画布还在用的不会被卸载）。
            for (const set of fontsHeld.splice(0)) releaseFonts(set);
            fonts = null;
            unitRect.destroy();
        }
    };
    return api;
}
