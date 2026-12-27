import {Application, ColorMatrixFilter, Container, Graphics, Rectangle, Sprite, Text, Texture, type FederatedPointerEvent} from 'pixi.js';
// 线上站点的 CSP 不允许 unsafe-eval：没有这个模块，pixi 建不起渲染器，休息室整张画面起不来。
import 'pixi.js/unsafe-eval';
import {type LoungeBadge, type LoungeEmoteId, type LoungeScanState, type LoungeZone} from '../../forge/api-contract.ts';
import {srgbToLinear} from '../../forge/lib/color-value.ts';
import {C, S, Z, SHUTTER_STEPS, project, unproject, type LoungeGeometry} from '../../forge/lounge/geometry.ts';
import {fetchLoungeArchitecture, loadArchitectureTier, sceneTiers, type LoungeArchitecture, type SceneTierId} from '../../forge/lounge/architecture.ts';
import type {Actor, ActorWorld} from './actors.ts';
import {actorDepth, propDepth, propRestLayout, underDepth} from './depth.ts';
import {restAnchors} from '../../forge/lounge/furniture.ts';
import {scanArea} from './scan-circle.ts';
import {roomLabelAnchors} from './labels.ts';
import type {PlacedProp} from '../../forge/lounge/props.ts';
import {
    loungeDisplayedGearSelection,
    loungeGearSpriteKey,
    loungeGearWorkUnavailable,
    type LoungeGearAssetMap,
    type SpriteDraw,
    type SpriteLibrary
} from './sprites.ts';
import {armedMotion, type Motion} from './clip-groups.ts';
import {pickSpriteFrame, tierIndexFor} from '../../forge/pixel/sprite-manifest.ts';
import {onPreferencesChange, previewFPS, previewPixelRatio} from '../../shared/lib/preferences.ts';

export interface ZoomLevel {
    zoom: number;
    name: 'fit' | 'overview' | 'overview2' | 'close' | 'close2' | 'close3';
}
export interface SceneLabels {
    zone(id: LoungeZone): string;
    /** The name shown over a figure (visitors get the page's own "guest N" wording). */
    name(actor: Actor): string;
    emote(id: LoungeEmoteId): string;
    badge(id: LoungeBadge): string;
    /** Why an authored work has no figure art instead of silently showing its base template. */
    workUnavailable(): string;
    /** What using an object does, in the player's words ("Sit down"), or null when it offers nothing now. */
    action(objectId: string): string | null;
    /** The key that uses the object next to the figure, as shown in the hint. */
    useKey(): string;
}
/** What a click, a right-click or a long press landed on. */
export type SceneTarget = {kind: 'object'; id: string} | {kind: 'actor'; id: string} | {kind: 'floor'; u: number; v: number};
export interface SceneCallbacks {
    /** A left click or tap: walk on the floor, or the menu of an object or a person. */
    tapped(target: SceneTarget, x: number, y: number): void;
    /** A right click or a long press (phones). */
    contextMenu(target: SceneTarget, x: number, y: number): void;
    levelChanged(level: ZoomLevel, index: number, count: number): void;
    /** Dragging the map stops following the reader's figure. */
    followChanged(follow: boolean): void;
    /** The close-view architecture is still being prepared. */
    preparing(busy: boolean): void;
    artFailure?: () => void;
    /** Once per frame, after figures moved (seconds since the last frame). */
    frame(dt: number): void;
}
interface PieceEntry {
    sprite: Sprite;
    kind: string;
    door?: number;
    step?: number;
    tiers: Partial<Record<SceneTierId, {texture: Texture; x: number; y: number}>>;
}
interface ActorView {
    root: Container;
    marker: Graphics;
    sprite: Sprite;
    /** The first selected rack item, in hand or on the back when it has matching art. */ held: Sprite;
    /** The shared food or drink currently in hand. */ resource: Sprite;
    /** Placement of the complete pose currently visible. */ drawPose: {lift: number; toward: number; yaw: number};
    /** Where the feet are drawn (a leaning figure is drawn onto its surface). */ u: number;
    v: number;
    z: number;
    name: Container;
    nameKey: string;
    nameWidth: number;
    nameHeight: number;
    prepared?: string;
    displayed?: string;
}
interface RoomLabel {
    zone: LoungeZone;
    text: Text;
    u: number;
    v: number;
}
/** The highlight of one usable object: a one-texel outline around its sprite and a short label over it. */
interface HintView {
    outline: Container;
    copies: Sprite[];
    label: Container;
    key: string;
}

const overviewPpm = sceneTiers[0].ppm,
    closePpm = sceneTiers[1].ppm;
/** Exact manifest render scales: overview and close are native 1×, the other stops are integer pixel multiples. */
const levelPlan: [ZoomLevel['name'], number][] = [
    ['overview', overviewPpm],
    ['overview2', overviewPpm * 2],
    ['close', closePpm],
    ['close2', closePpm * 2],
    ['close3', closePpm * 3]
];
const FIT_MARGIN = 24,
    REVEAL_S = 0.15,
    SCAN_FLASH_S = 1.2,
    DOOR_RADIUS = 2.4,
    LONG_PRESS_MS = 500,
    FOLLOW_RATE = 6,
    DUST_EVERY = 0.28,
    DUST_LIFE = 0.45;
const FONT = '"Microsoft YaHei UI","PingFang SC","Noto Sans SC",system-ui,sans-serif',
    MONO = 'Consolas,"Courier New",monospace';
const LABEL_INK = 0xc8ccd0;
const NAME_STROKE = '#07090b',
    NAME_LIGHT_EDGE = '#eaf0f2';
const channel = (value: number) => srgbToLinear(value / 255);
const luminance = (hex: string) => {
    const rgb = parseInt(hex.slice(1), 16);
    return 0.2126 * channel(rgb >> 16) + 0.7152 * channel((rgb >> 8) & 255) + 0.0722 * channel(rgb & 255);
};
/** A dark chosen name colour needs a thin light rim outside the required dark stroke. */
const needsNameEdge = (hex: string) => {
    const a = luminance(hex),
        b = luminance(NAME_STROKE);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) < 3;
};
/** Every usable object is highlighted in this one colour, whether pointed at, tapped once or next to the figure. */
const HINT_INK = 0x9fe7ff;
/** The amber of the site's "selected" (the dark theme's accent: the scene is always dark), for the reader's own figure and the picked person. */
const SELECT_INK = 0xf2a93b;
/** A 2px floor diamond under a figure's feet (the floor's own isometric square, a little wider than the body). */
/** Whether a convex polygon (world pixels) contains a point. */
function insideConvex(points: readonly [number, number][], x: number, y: number) {
    let sign = 0;
    for (let i = 0; i < points.length; i++) {
        const [ax, ay] = points[i],
            [bx, by] = points[(i + 1) % points.length],
            side = Math.sign((bx - ax) * (y - ay) - (by - ay) * (x - ax));
        if (!side) continue;
        if (sign && side !== sign) return false;
        sign = side;
    }
    return true;
}
/** Whether a piece of furniture's box (footprint from its lift to its top) covers a world point on screen. */
function coversPoint(prop: PlacedProp, x: number, y: number) {
    const f = prop.footprint,
        ring = (z: number) => [project(f.u0, f.v0, z), project(f.u1, f.v0, z), project(f.u1, f.v1, z), project(f.u0, f.v1, z)];
    const bottom = ring(prop.lift),
        top = ring(prop.lift + prop.height);
    return [bottom, top, ...bottom.map((corner, i) => [corner, bottom[(i + 1) % 4], top[(i + 1) % 4], top[i]])].some(face => insideConvex(face, x, y));
}
function footDiamond(g: Graphics, color: number, zoom: number) {
    g.poly([0, -0.2, 0.4, 0, 0, 0.2, -0.4, 0]).stroke({color, width: 2 / zoom, alpha: 0.95});
}
/**
 * How far over the surface a figure rests on its head is: lying on a bed, seated on a raised seat (its z is the seat), or
 * standing on the floor. Names and bubbles hang from here, so they stay on the person when they sit or lie down.
 */
function headHeight(actor: Actor) {
    if (actor.bed) return 0.45;
    if (actor.z > 0.1) return 1.0;
    return 1.95;
}
/** Paints whatever it covers in the hint colour, keeping only its shape (alpha). */
function hintFilter() {
    const filter = new ColorMatrixFilter(),
        r = ((HINT_INK >> 16) & 255) / 255,
        g = ((HINT_INK >> 8) & 255) / 255,
        b = (HINT_INK & 255) / 255;
    filter.matrix = [0, 0, 0, 0, r, 0, 0, 0, 0, g, 0, 0, 0, 0, b, 0, 0, 0, 1, 0];
    return filter;
}
/** Four copies of a sprite one texel off in each grid direction: under the sprite they leave a one-texel outline. */
function outlineCopies(copies: readonly Sprite[], sprite: Sprite) {
    const step = sprite.scale.x;
    [
        [step, 0],
        [-step, 0],
        [0, step],
        [0, -step]
    ].forEach(([dx, dy], k) => {
        const copy = copies[k];
        copy.visible = true;
        copy.texture = sprite.texture;
        copy.anchor.copyFrom(sprite.anchor);
        copy.scale.copyFrom(sprite.scale);
        copy.position.set(sprite.position.x + dx, sprite.position.y + dy);
    });
}

/**
 * The PixiJS view of the lounge. The architecture is baked at build time (floor images and depth-sorted pieces, see
 * forge/lounge/architecture.ts);
 * props and figures come from the sprite manifest and sort by the same isometric depth (depth.ts), so nothing
 * behind paints over something in front. Room names are painted on the floor at the back wall, under everyone.
 * Zoom uses discrete levels so pixel art stays on whole-pixel multiples whenever it can.
 */
export class LoungeScene {
    readonly app = new Application();
    private readonly world = new Container();
    private readonly base: Record<SceneTierId, Container> = {overview: new Container(), close: new Container()};
    /** Room names, painted on the floor along the back wall: under props and figures. */
    /** Floor markings under everyone: the scan circle, the walk target, the usable object, footstep dust. */
    private readonly floorMarks = new Graphics();
    /** The scan circle: static between rounds, progress ticks and zoom steps, so it is only drawn again then. */
    private readonly scanMarks = new Graphics();
    private scanMarksKey = '';
    private readonly portraits = new Map<string, {key: unknown[]; canvas: HTMLCanvasElement}>();
    /** One soft contact shadow under every piece standing on the floor (drawn once, under everything). */
    private readonly shadows = new Graphics();
    private readonly sorted = new Container();
    /** Flickering lights: one multiply sprite per light over the baked floor, see buildFlicker. */
    private readonly flicker = new Container();
    private flickers: {sprite: Sprite; index: number; off: number}[] = [];
    private readonly overlay = new Container();
    /** The loading mark shown in place of the room until its first floor tile arrives. */
    private readonly loader = new Graphics();
    private revealed = false;
    private fade = 0;
    private readonly markers = new Graphics();
    private scan: LoungeScanState | null = null;
    /** The completed round whose circle is flashing, and when the flash began (scene seconds). */
    private scanFlash: {round: number; at: number} | null = null;
    private flashedRound: number | null = null;
    private readonly pieces = new Map<string, PieceEntry>();
    private readonly ready = new Set<SceneTierId>();
    private readonly requested = new Set<SceneTierId>();
    private readonly roomTextures = new Map<ImageBitmap, Texture>();
    private readonly propSprites: {prop: PlacedProp; sprite: Sprite}[] = [];
    /** Per prop id, one sprite per piece of the prop's set (in the set's piece order). */
    private readonly pieceSprites = new Map<string, Sprite[]>();
    private resting: ReturnType<typeof propRestLayout> | null = null;
    private readonly propById = new Map<string, PlacedProp>();
    private readonly actorViews = new Map<string, ActorView>();
    private readonly labels = new Map<LoungeZone, RoomLabel>();
    private readonly targets = new WeakMap<Container, SceneTarget>();
    private readonly doorState: number[];
    private architecture: Promise<LoungeArchitecture> | null = null;
    private readonly abort = new AbortController();
    private levels: ZoomLevel[] = [{zoom: overviewPpm, name: 'overview'}];
    private level = 0;
    private camX = 0;
    private camY = 0;
    private width = 0;
    private height = 0;
    private elapsed = 0;
    private selected: string | null = null;
    private stale = false;
    private follow = false;
    private destination: [number, number] | null = null;
    private highlight: string | null = null;
    /** The usable object under the mouse pointer, or tapped once on a touch screen (a second tap uses it). */
    private hovered: string | null = null;
    private armed: string | null = null;
    private readonly hints: {hover: HintView | null; near: HintView | null} = {hover: null, near: null};
    /**
     * The quiet, always-on mark of everything usable: one outline layer (one filter) under all props and figures,
     * a texel-wide copy of each usable prop's sprite in the hint colour, breathing slowly. Which props are usable
     * comes from the page's interaction list, never from a per-prop flag here.
     */
    private readonly ambient = new Container();
    private readonly ambientCopies = new Map<string, Sprite[]>();
    private usable: ReadonlySet<string> = new Set();
    /** Unlocked boxes by place id, with the server time they lock again (null: open for good). */
    private openBoxes: ReadonlyMap<string, number | null> = new Map();
    /** The countdown over each box that locks again. */
    private readonly relockTexts = new Map<string, Text>();
    /** Terminal marks: a ring on the floor until the server's expiry. */
    private pings: readonly {id: string; u: number; v: number; until: number}[] = [];
    /** Exact checked asset keys of published displayed equipment; null means the public work failed validation. */
    private publishedGearAssets: LoungeGearAssetMap = new Map();
    /** Community enemies standing in the containment lab's glass cell (sprite set per slot). */
    private readonly specimens: {set: string; sprite: Sprite; u: number; v: number; du: number; dv: number; phase: number; yaw: number}[] = [];
    private hoverZone: LoungeZone | null = null;
    private focused = false;
    private dust: {u: number; v: number; age: number}[] = [];
    private readonly dustClock = new Map<string, number>();
    private drag: {x: number; y: number; camX: number; camY: number; moved: number} | null = null;
    private tapSuppressed = false;
    private pinch: {distance: number; zoom: number} | null = null;
    private longPress: number | null = null;
    private readonly pointers = new Map<number, {x: number; y: number}>();
    private resizeObserver: ResizeObserver | null = null;
    private stopPreferences: (() => void) | null = null;
    private destroyed = false;
    private readonly map: {x0: number; x1: number; y0: number; y1: number};

    constructor(
        private readonly host: HTMLElement,
        private readonly geometry: LoungeGeometry,
        private readonly props: readonly PlacedProp[],
        readonly actors: ActorWorld,
        private readonly text: SceneLabels,
        private readonly callbacks: SceneCallbacks,
        private sprites: SpriteLibrary | null,
        private reduced: boolean,
        /** Server milliseconds: body actions, pairs and emotes are timed on the server clock. */
        private readonly serverNow: () => number
    ) {
        this.doorState = geometry.doors.map(() => 0);
        const b = geometry.bounds;
        this.map = {x0: (b.u0 - b.v1) * C, x1: (b.u1 - b.v0) * C, y0: (b.u0 + b.v0) * S - 2.9 * Z, y1: (b.u1 + b.v1) * S + 0.6 * Z};
        for (const prop of props) this.propById.set(prop.id, prop);
    }

    async start() {
        await this.app.init({
            background: '#07090b',
            antialias: false,
            roundPixels: true,
            resolution: previewPixelRatio(Math.max(1, window.devicePixelRatio || 1)),
            autoDensity: true,
            preference: 'webgl',
            resizeTo: this.host
        });
        if (this.destroyed) {
            this.app.destroy(true);
            return;
        }
        const canvas = this.app.canvas;
        canvas.style.display = 'block';
        canvas.style.touchAction = 'none';
        this.host.appendChild(canvas);
        this.sorted.sortableChildren = true;
        this.world.addChild(this.base.overview, this.base.close, this.flicker, this.shadows, this.scanMarks, this.floorMarks, this.ambient, this.sorted);
        this.ambient.filters = [hintFilter()];
        this.ambient.eventMode = 'none';
        this.base.close.visible = false;
        this.app.stage.addChild(this.world, this.overlay, this.loader);
        this.world.alpha = 0;
        this.overlay.alpha = 0;
        this.loader.eventMode = 'none';
        this.overlay.addChild(this.markers);
        this.overlay.eventMode = 'passive';
        this.buildProps();
        this.buildLabels();
        this.buildFlicker();
        this.app.stage.eventMode = 'static';
        this.app.stage.hitArea = this.app.screen;
        this.app.stage.on('pointerdown', event => this.pointerDown(event));
        this.app.stage.on('globalpointermove', event => this.pointerMove(event));
        this.app.stage.on('pointerup', event => this.pointerUp(event));
        this.app.stage.on('pointerupoutside', event => this.pointerUp(event));
        this.app.stage.on('pointercancel', event => this.pointerUp(event));
        this.app.stage.on('pointertap', event => this.tap(event));
        canvas.addEventListener('wheel', this.wheel, {passive: false});
        canvas.addEventListener('contextmenu', this.rightClick);
        canvas.addEventListener('pointerleave', this.leave);
        this.resizeObserver = new ResizeObserver(() => this.resized());
        this.resizeObserver.observe(this.host);
        this.resized();
        this.fit();
        this.architecture = fetchLoungeArchitecture(this.abort.signal);
        this.requestTier('overview');
        this.app.ticker.add(ticker => this.tick(ticker.deltaMS / 1000));
        const applyPreferences = () => {
            this.app.ticker.maxFPS = previewFPS();
            const resolution = previewPixelRatio(Math.max(1, window.devicePixelRatio || 1));
            if (this.app.renderer.resolution !== resolution) this.app.renderer.resolution = resolution;
        };
        this.stopPreferences = onPreferencesChange(applyPreferences);
        applyPreferences();
    }
    destroy() {
        this.destroyed = true;
        this.stopPreferences?.();
        this.sprites?.destroy();
        if (this.longPress !== null) window.clearTimeout(this.longPress);
        this.abort.abort();
        this.resizeObserver?.disconnect();
        this.releaseRoomTextures();
        if (this.app.renderer) {
            const canvas = this.app.canvas;
            canvas.removeEventListener('wheel', this.wheel);
            canvas.removeEventListener('contextmenu', this.rightClick);
            canvas.removeEventListener('pointerleave', this.leave);
            this.app.destroy(true, {children: true, texture: true});
        }
    }
    private releaseRoomTextures() {
        for (const [bitmap, texture] of this.roomTextures) {
            if (!texture.destroyed) texture.destroy(true);
            bitmap.close();
        }
        this.roomTextures.clear();
    }
    setSprites(sprites: SpriteLibrary | null) {
        this.sprites = sprites;
        this.shadows.visible = !!sprites;
        this.resting = null;
        this.actors.setPairResolver(sprites ? (pose, seed) => sprites.pairPlan(pose, seed) : null);
    }
    setPublishedGearAssets(assets: LoungeGearAssetMap) {
        this.publishedGearAssets = new Map(assets);
    }
    setReducedMotion(reduced: boolean) {
        this.reduced = reduced;
        this.actors.setReducedMotion(reduced);
        if (reduced) this.dust = [];
    }
    /** A measured sleeping clip fits this bed; without one the bed does not advertise a lying action. */
    canSleep(bed: readonly [number, number] | null) {
        return this.sprites?.canSleep(bed) ?? false;
    }
    /**
     * The scan state. A filled circle flashes once and then disappears until the server opens the next round, as
     * the game's own scan does when it completes (a page opened later sees only the empty floor).
     */
    setScan(scan: LoungeScanState | null) {
        if (scan && scan.resetAt !== null && this.flashedRound !== scan.round) {
            this.flashedRound = scan.round;
            if (this.serverNow() - scan.updatedAt < 2000) this.scanFlash = {round: scan.round, at: this.elapsed};
        }
        this.scan = scan;
    }
    select(id: string | null) {
        this.selected = id;
    }
    /** The connection is being restored: everyone else is drawn faded until fresh positions arrive. */
    setStale(stale: boolean) {
        this.stale = stale;
    }
    /** Keep the camera on the reader's figure (smoothly; at once under reduced motion). */
    setFollow(follow: boolean) {
        this.follow = follow;
    }
    /** The floor point the reader's figure is walking to, or null. */
    setDestination(point: [number, number] | null) {
        this.destination = point;
    }
    /** The objects that can be used now (they carry the quiet always-on outline). */
    setUsable(ids: ReadonlySet<string>) {
        this.usable = ids;
    }
    /** The object the reader would use with E / Enter (outlined, with the key in its hint), or null. */
    setHighlight(objectId: string | null) {
        this.highlight = objectId;
    }
    /** Locked boxes opened on this screen. */
    setOpenBoxes(boxes: ReadonlyMap<string, number | null>) {
        this.openBoxes = boxes;
    }
    setPings(pings: readonly {id: string; u: number; v: number; until: number}[]) {
        this.pings = pings;
    }
    /**
     * Community enemies on show inside the sealed glass cell, one per slot (at most three). Sets the sprite
     * manifest has no art for are left out rather than drawn as a stand-in.
     */
    setShowcase(sets: readonly string[]) {
        for (const row of this.specimens.splice(0)) row.sprite.destroy();
        const cell = this.geometry.zones.find(zone => zone.sealed)?.sealed;
        if (!cell) return;
        const slots: [number, number][] = [
            [0.3, 0.62],
            [0.62, 0.42],
            [0.78, 0.75]
        ];
        sets.slice(0, slots.length).forEach((set, k) => {
            const sprite = new Sprite();
            sprite.visible = false;
            this.sorted.addChild(sprite);
            const u = cell.u0 + (cell.u1 - cell.u0) * slots[k][0],
                v = cell.v0 + (cell.v1 - cell.v0) * slots[k][1];
            this.specimens.push({
                set,
                sprite,
                u,
                v,
                du: (cell.u1 - cell.u0) * 0.055,
                dv: (cell.v1 - cell.v0) * 0.055,
                phase: (k * Math.PI * 2) / 3,
                yaw: Math.PI / 4 + k * 0.5
            });
        });
    }
    /** The scene region has keyboard focus: the reader's room name is shown at full contrast. */
    setFocused(focused: boolean) {
        this.focused = focused;
    }

    // ---------- architecture ----------
    /** Loads one tier of the baked architecture: the overview at once, the close view when the reader first zooms in. */
    private requestTier(tier: SceneTierId) {
        if (this.requested.has(tier) || !this.architecture) return;
        this.requested.add(tier);
        if (tier === 'close') this.callbacks.preparing(true);
        void this.architecture
            .then(async architecture => {
                const images = await loadArchitectureTier(architecture.tiers[tier], this.abort.signal);
                if (this.destroyed) for (const bitmap of [...images.floor, ...images.atlases]) bitmap.close();
                else this.showTier(tier, architecture, images);
            })
            .catch(error => {
                if (this.destroyed) return;
                console.error('Lounge architecture failed to load', tier, error);
                this.callbacks.artFailure?.();
                this.reveal();
                if (tier === 'close') this.callbacks.preparing(false);
            });
    }
    private showTier(tier: SceneTierId, architecture: LoungeArchitecture, images: Awaited<ReturnType<typeof loadArchitectureTier>>) {
        const {ppm, ox, oy, floor, places} = architecture.tiers[tier];
        const texture = (bitmap: ImageBitmap) => {
            const result = Texture.from(bitmap);
            result.source.scaleMode = 'nearest';
            this.roomTextures.set(bitmap, result);
            return result;
        };
        floor.forEach((row, k) => {
            const sprite = new Sprite(texture(images.floor[k]));
            sprite.position.set((row.x - ox) / ppm, (row.y - oy) / ppm);
            sprite.scale.set(1 / ppm);
            this.base[tier].addChild(sprite);
        });
        const atlases = images.atlases.map(texture);
        architecture.pieces.forEach((piece, k) => {
            const [x, y, w, h, atlas, ax, ay] = places[k];
            let entry = this.pieces.get(piece.id);
            if (!entry) {
                const sprite = new Sprite();
                entry = {sprite, kind: piece.kind, door: piece.door, step: piece.step, tiers: {}};
                sprite.zIndex = piece.depth;
                this.sorted.addChild(sprite);
                this.pieces.set(piece.id, entry);
            }
            entry.tiers[tier] = {
                texture: new Texture({source: atlases[atlas].source, frame: new Rectangle(ax, ay, w, h)}),
                x: (x - ox) / ppm,
                y: (y - oy) / ppm
            };
            this.placePiece(entry);
        });
        this.ready.add(tier);
        this.reveal();
        if (tier === 'close') this.callbacks.preparing(false);
        this.applyTier();
    }
    /**
     * Nothing but a loading mark is shown until the first floor tile exists, then the whole room fades in over
     * REVEAL_S: furniture, names and figures never float over the empty background.
     */
    private reveal() {
        this.revealed = true;
    }
    private updateReveal(dt: number) {
        if (this.fade >= 1) return;
        if (this.revealed) this.fade = this.reduced ? 1 : Math.min(1, this.fade + dt / REVEAL_S);
        this.world.alpha = this.fade;
        this.overlay.alpha = this.fade;
        const g = this.loader;
        g.clear();
        if (this.fade >= 1) return;
        const w = 96,
            h = 2,
            x = Math.round(this.width / 2 - w / 2),
            y = Math.round(this.height / 2),
            segment = w * 0.35,
            travel = this.reduced ? (w - segment) / 2 : ((this.elapsed * 0.9) % 1) * (w + segment) - segment;
        g.rect(x, y, w, h).fill({color: 0x9fe7ff, alpha: 0.18 * (1 - this.fade)});
        const from = Math.max(0, travel),
            to = Math.min(w, travel + segment);
        if (to > from) g.rect(x + from, y, to - from, h).fill({color: 0x9fe7ff, alpha: 0.8 * (1 - this.fade)});
    }
    private activeTier(): SceneTierId {
        return this.zoom() >= closePpm && this.ready.has('close') ? 'close' : 'overview';
    }
    private placePiece(entry: PieceEntry) {
        const tier = entry.tiers[this.activeTier()] ? this.activeTier() : entry.tiers.overview ? 'overview' : 'close',
            image = entry.tiers[tier];
        if (!image) return;
        entry.sprite.texture = image.texture;
        entry.sprite.position.set(image.x, image.y);
        entry.sprite.scale.set(1 / (tier === 'overview' ? overviewPpm : closePpm));
    }
    private applyTier() {
        const tier = this.activeTier();
        this.base.overview.visible = tier === 'overview' || !this.ready.has('close');
        this.base.close.visible = tier === 'close';
        for (const entry of this.pieces.values()) this.placePiece(entry);
    }

    // ---------- props and room names ----------
    private buildProps() {
        for (const prop of this.props) {
            // Furniture people rest on lies under everyone resting on it; its pieces are drawn over it (updateProps).
            const rests = prop.place ? restAnchors({...prop, place: prop.place}) : [];
            const sprite = new Sprite();
            sprite.visible = false;
            sprite.zIndex = rests.length ? underDepth(prop.footprint, rests) : propDepth(prop.footprint, prop.drawFirst, prop.lift);
            if (prop.interactive) {
                sprite.eventMode = 'static';
                sprite.cursor = 'pointer';
                this.targets.set(sprite, {kind: 'object', id: prop.id});
            }
            this.sorted.addChild(sprite);
            this.propSprites.push({prop, sprite});
        }
        // Every piece on the floor gets the same contact shadow: a dark core on its footprint and a soft rim, so a
        // base reads as standing on the floor rather than hovering. Lifted things, rugs and the open cage do not.
        const g = this.shadows;
        for (const prop of this.props) {
            if (prop.lift > 0 || prop.walkable || prop.drawFirst) continue;
            const f = prop.footprint,
                quad = (m: number) =>
                    [project(f.u0 - m, f.v0 - m), project(f.u1 + m, f.v0 - m), project(f.u1 + m, f.v1 + m), project(f.u0 - m, f.v1 + m)].flat();
            g.poly(quad(0.1)).fill({color: 0x000000, alpha: 0.12});
            g.poly(quad(0.02)).fill({color: 0x000000, alpha: 0.22});
        }
        this.shadows.visible = false;
    }
    /**
     * A room's name sits on open floor of its own room, near a door or wall at the anchor labels.ts derives from the geometry (the
     * whole name covers floor only: no wall, glass, pit, doorway or furniture), and is drawn above all scene art
     * in the screen layer, under the people's names.
     */
    private buildLabels() {
        for (const [zone, [u, v]] of roomLabelAnchors(this.geometry, this.props)) {
            // Readable on lit and dark floor alike: a light name with a dark edge, still quieter than the people's names (700, coloured).
            const text = new Text({
                text: this.text.zone(zone),
                style: {
                    fontFamily: FONT,
                    fontSize: 12,
                    fontWeight: '500',
                    fill: LABEL_INK,
                    letterSpacing: 0.5,
                    stroke: {color: '#07090b', width: 3, join: 'round'}
                }
            });
            text.anchor.set(0.5, 0.5);
            text.alpha = 0.92;
            text.resolution = Math.max(1, window.devicePixelRatio || 1);
            this.overlay.addChild(text);
            this.labels.set(zone, {zone, text, u, v});
        }
    }

    // ---------- camera ----------
    zoom() {
        return this.levels[this.level].zoom;
    }
    private computeLevels() {
        // "Whole map": the map fills the viewport's short side, with FIT_MARGIN screen pixels left round it.
        const w = this.map.x1 - this.map.x0,
            h = this.map.y1 - this.map.y0;
        const fitZoom = Math.max(0.01, Math.min((this.width - 2 * FIT_MARGIN) / w, (this.height - 2 * FIT_MARGIN) / h));
        const levels: ZoomLevel[] = [{zoom: fitZoom, name: 'fit'}];
        for (const [name, zoom] of levelPlan) if (zoom > fitZoom + 0.01) levels.push({zoom, name});
        this.levels = levels;
    }
    private resized() {
        const keep = this.zoom();
        this.width = this.host.clientWidth;
        this.height = this.host.clientHeight;
        if (!this.width || !this.height) return;
        // `resizeTo` only follows window resizes; the host also changes when the side panel opens or closes.
        this.app.renderer.resize(this.width, this.height);
        this.computeLevels();
        let best = 0;
        this.levels.forEach((level, i) => {
            if (Math.abs(level.zoom - keep) < Math.abs(this.levels[best].zoom - keep)) best = i;
        });
        this.level = best;
        this.clamp();
        this.levelChanged();
    }
    private levelChanged() {
        if (this.zoom() >= closePpm) this.requestTier('close');
        this.applyTier();
        this.callbacks.levelChanged(this.levels[this.level], this.level, this.levels.length);
    }
    private clamp() {
        const zoom = this.zoom(),
            hw = this.width / 2 / zoom,
            hh = this.height / 2 / zoom,
            m = this.map;
        this.camX = m.x1 - m.x0 < 2 * hw ? (m.x0 + m.x1) / 2 : Math.max(m.x0 + hw - 1, Math.min(m.x1 - hw + 1, this.camX));
        this.camY = m.y1 - m.y0 < 2 * hh ? (m.y0 + m.y1) / 2 : Math.max(m.y0 + hh - 1, Math.min(m.y1 - hh + 1, this.camY));
    }
    setLevel(index: number, anchorX?: number, anchorY?: number) {
        index = Math.max(0, Math.min(this.levels.length - 1, index));
        const next = this.levels[index].zoom,
            zoom = this.zoom();
        if (anchorX !== undefined && anchorY !== undefined && !this.follow) {
            const wx = this.camX + (anchorX - this.width / 2) / zoom,
                wy = this.camY + (anchorY - this.height / 2) / zoom;
            this.camX = wx - (anchorX - this.width / 2) / next;
            this.camY = wy - (anchorY - this.height / 2) / next;
        }
        this.level = index;
        if (index === 0) {
            this.camX = (this.map.x0 + this.map.x1) / 2;
            this.camY = (this.map.y0 + this.map.y1) / 2;
        }
        this.clamp();
        this.levelChanged();
    }
    zoomBy(step: number) {
        this.setLevel(this.level + step, this.width / 2, this.height / 2);
    }
    fit() {
        this.setFollow(false);
        this.callbacks.followChanged(false);
        this.setLevel(0);
    }
    /** Centre a world point, optionally at a zoom level name. */
    focus(u: number, v: number, levelName?: ZoomLevel['name']) {
        if (levelName) {
            const index = this.levels.findIndex(level => level.name === levelName);
            if (index >= 0) {
                this.level = index;
                this.levelChanged();
            }
        }
        const [x, y] = project(u, v, 0.9);
        this.camX = x;
        this.camY = y;
        this.clamp();
    }
    /**
     * While the wardrobe or the rack is open the camera moves in to the closest level on the reader's figure, so the
     * figure is drawn from its sharpest sprite tier (the dialog's mirror shows that drawing); closing puts the camera back.
     */
    closeUp(on: boolean) {
        if (on) {
            if (this.savedCamera) return;
            const self = this.actors.self();
            if (!self) return;
            this.savedCamera = {level: this.level, camX: this.camX, camY: this.camY, follow: this.follow};
            this.level = this.levels.length - 1;
            this.follow = true;
            this.levelChanged();
            const [x, y] = project(self.u, self.v, 0.9);
            this.camX = x;
            this.camY = y;
            this.clamp();
            return;
        }
        const saved = this.savedCamera;
        if (!saved) return;
        this.savedCamera = null;
        this.level = Math.min(saved.level, this.levels.length - 1);
        this.camX = saved.camX;
        this.camY = saved.camY;
        this.follow = saved.follow;
        this.clamp();
        this.levelChanged();
    }
    private savedCamera: {level: number; camX: number; camY: number; follow: boolean} | null = null;
    focusActor(id: string) {
        const actor = this.actors.actors.get(id);
        if (actor) this.focus(actor.u, actor.v, this.zoom() < overviewPpm * 2 ? 'overview2' : undefined);
    }
    /** Screen point (scene pixels) of a world point. */
    private screenOf(u: number, v: number, z: number): [number, number] {
        const [x, y] = project(u, v, z),
            zoom = this.zoom();
        return [Math.round(this.width / 2 + (x - this.camX) * zoom), Math.round(this.height / 2 + (y - this.camY) * zoom)];
    }
    private nearView(u: number, v: number, z: number) {
        const [x, y] = this.screenOf(u, v, z),
            mx = this.width / 4,
            my = this.height / 4;
        return x >= -mx && x <= this.width + mx && y >= -my && y <= this.height + my;
    }
    /** The floor point under a scene pixel (one flat floor). */
    floorAt(x: number, y: number): [number, number] {
        const zoom = this.zoom();
        return unproject(this.camX + (x - this.width / 2) / zoom, this.camY + (y - this.height / 2) / zoom, 0);
    }
    /** The screen point just over a figure's head (where it is drawn: on a seat, a bed or the floor). */
    private headOf(actor: Actor): [number, number] {
        const view = this.actorViews.get(actor.id);
        return this.screenOf(view?.u ?? actor.u, view?.v ?? actor.v, (view?.z ?? actor.z) + headHeight(actor));
    }
    /**
     * Where to hang something over a person (an invitation, what they carry): over the name label when it is drawn, else over the
     * head; `inside` is false when that point is off screen (a caller pins its bubble to the edge, pointing that way). Null when
     * the person is not in the scene.
     */
    personAnchor(id: string): {x: number; y: number; inside: boolean} | null {
        const actor = this.actors.actors.get(id);
        if (!actor) return null;
        const view = this.actorViews.get(id);
        const [hx, hy] = this.headOf(actor);
        const x = view?.name.visible ? view.name.position.x : hx,
            y = view?.name.visible ? view.name.position.y - view.nameHeight : hy;
        return {x, y, inside: x >= 0 && y >= 0 && x <= this.width && y <= this.height};
    }
    /**
     * The figure as it is drawn right now (same composed sprite, held item included), at one canvas pixel per sprite
     * pixel: the wardrobe and the rack show it as the reader's mirror. Null while the figure has no art drawn.
     */
    portrait(id: string): HTMLCanvasElement | null {
        const view = this.actorViews.get(id);
        if (!view || !view.sprite.visible || view.sprite.texture.destroyed || !this.app.renderer) return null;
        const unit = view.sprite.scale.x;
        if (!(unit > 0)) return null;
        // The mirror asks several times a second; the figure only changes with its art, so draw it again only then.
        const shown = [view.held, view.sprite, view.resource].filter(source => source.visible && !source.texture.destroyed),
            key = shown.flatMap(s => [s.texture, s.scale.x, s.scale.y, s.position.x, s.position.y, s.zIndex, unit]),
            cached = this.portraits.get(id);
        if (cached && cached.key.length === key.length && cached.key.every((value, index) => value === key[index])) return cached.canvas;
        const frame = new Container(),
            parts: Sprite[] = [];
        for (const source of shown) {
            const copy = new Sprite(source.texture);
            copy.anchor.copyFrom(source.anchor);
            copy.scale.set(source.scale.x / unit, source.scale.y / unit);
            copy.position.set(source.position.x / unit, source.position.y / unit);
            copy.zIndex = source.zIndex;
            parts.push(copy);
            frame.addChild(copy);
        }
        frame.sortableChildren = true;
        try {
            const canvas = this.app.renderer.extract.canvas({target: frame, antialias: false}) as HTMLCanvasElement;
            this.portraits.set(id, {key, canvas});
            return canvas;
        } catch {
            return null;
        } finally {
            for (const part of parts) part.destroy();
            frame.destroy();
        }
    }
    /** The scene's size in pixels (bubbles pinned to its edge). */
    size() {
        return {width: this.width, height: this.height};
    }
    /** Where to hang a panel over an object: the point just above it, in scene pixels; null when off screen. */
    anchorOf(objectId: string): [number, number] | null {
        const prop = this.propById.get(objectId);
        if (!prop) return null;
        const [x, y] = this.screenOf(prop.u, prop.v, prop.lift + prop.height + 0.15);
        return x < 0 || y < 0 || x > this.width || y > this.height ? null : [x, y];
    }

    // ---------- input ----------
    private pointerDown(event: FederatedPointerEvent) {
        this.pointers.set(event.pointerId, {x: event.global.x, y: event.global.y});
        if (this.pointers.size === 1) this.tapSuppressed = false;
        if (this.pointers.size === 1) this.drag = {x: event.global.x, y: event.global.y, camX: this.camX, camY: this.camY, moved: 0};
        if (this.pointers.size === 2) {
            const [a, b] = [...this.pointers.values()];
            this.pinch = {distance: Math.hypot(a.x - b.x, a.y - b.y), zoom: this.zoom()};
            this.drag = null;
            this.cancelLongPress();
        }
        // Phones: a long press opens the context menu, as a right click does with a mouse.
        if (event.pointerType === 'touch' && this.pointers.size === 1) {
            const x = event.global.x,
                y = event.global.y;
            this.cancelLongPress();
            this.longPress = window.setTimeout(() => {
                this.longPress = null;
                if (this.drag && this.drag.moved > 6) return;
                this.tapSuppressed = true;
                this.drag = null;
                this.callbacks.contextMenu(this.targetAt(x, y), x, y);
            }, LONG_PRESS_MS);
        }
    }
    private cancelLongPress() {
        if (this.longPress !== null) {
            window.clearTimeout(this.longPress);
            this.longPress = null;
        }
    }
    private pointerMove(event: FederatedPointerEvent) {
        if (event.pointerType === 'mouse') {
            const [u, v] = this.floorAt(event.global.x, event.global.y);
            this.hoverZone = this.geometry.zoneAt(u, v);
            // Pointing at a usable object (its art or the floor it stands on) shows its hint and the hand cursor.
            const target = this.drag && this.drag.moved > 4 ? null : this.targetAt(event.global.x, event.global.y);
            this.hovered = target?.kind === 'object' ? target.id : null;
            this.app.stage.cursor = target && target.kind !== 'floor' ? 'pointer' : 'default';
        }
        if (!this.pointers.has(event.pointerId)) return;
        this.pointers.set(event.pointerId, {x: event.global.x, y: event.global.y});
        if (this.pinch && this.pointers.size === 2) {
            const [a, b] = [...this.pointers.values()],
                target = (this.pinch.zoom * Math.hypot(a.x - b.x, a.y - b.y)) / this.pinch.distance;
            let best = 0;
            this.levels.forEach((level, i) => {
                if (Math.abs(level.zoom - target) < Math.abs(this.levels[best].zoom - target)) best = i;
            });
            if (best !== this.level) this.setLevel(best, (a.x + b.x) / 2, (a.y + b.y) / 2);
            return;
        }
        if (!this.drag) return;
        const dx = event.global.x - this.drag.x,
            dy = event.global.y - this.drag.y;
        this.drag.moved = Math.max(this.drag.moved, Math.hypot(dx, dy));
        if (this.drag.moved > 6) this.cancelLongPress();
        if (this.drag.moved > 4) {
            if (this.follow) {
                this.follow = false;
                this.callbacks.followChanged(false);
            }
            this.camX = this.drag.camX - dx / this.zoom();
            this.camY = this.drag.camY - dy / this.zoom();
            this.clamp();
        }
    }
    private pointerUp(event: FederatedPointerEvent) {
        this.pointers.delete(event.pointerId);
        this.cancelLongPress();
        if ((this.drag && this.drag.moved > 4) || this.pinch) this.tapSuppressed = true;
        if (this.pointers.size < 2) this.pinch = null;
        if (!this.pointers.size) this.drag = null;
    }
    private readonly leave = () => {
        this.hoverZone = null;
        this.hovered = null;
    };
    /** True while the current press has moved far enough to be a pan, so taps do not fire. */
    private panning() {
        return this.tapSuppressed || (!!this.drag && this.drag.moved > 4);
    }
    private tap(event: FederatedPointerEvent) {
        if (this.panning() || event.button === 2) return;
        const x = event.global.x,
            y = event.global.y,
            target = this.targetAt(x, y);
        // Touch has no pointing: the first tap on an object shows its hint, a second tap on it uses it.
        if (event.pointerType === 'touch' && target.kind === 'object' && this.armed !== target.id) {
            this.armed = target.id;
            this.hovered = target.id;
            return;
        }
        if (event.pointerType === 'touch') {
            this.armed = null;
            this.hovered = null;
        }
        this.callbacks.tapped(target, x, y);
    }
    private readonly rightClick = (event: MouseEvent) => {
        event.preventDefault();
        const rect = this.app.canvas.getBoundingClientRect(),
            x = event.clientX - rect.left,
            y = event.clientY - rect.top;
        this.callbacks.contextMenu(this.targetAt(x, y), x, y);
    };
    /** What is under a scene pixel: a figure or a usable object (by their sprites), otherwise the floor. */
    private targetAt(x: number, y: number): SceneTarget {
        let hit = this.app.renderer.events.rootBoundary.hitTest(x, y) as Container | null;
        while (hit) {
            const target = this.targets.get(hit);
            if (target) return target;
            hit = hit.parent;
        }
        // The front-most piece of furniture whose box covers the pointer: a usable one is itself, any other is the
        // floor it stands on, never the floor the pointer line reaches behind it (often the next room or corridor).
        const zoom = this.zoom(),
            wx = this.camX + (x - this.width / 2) / zoom,
            wy = this.camY + (y - this.height / 2) / zoom;
        let front: PlacedProp | null = null;
        for (const prop of this.props) {
            if ((prop.walkable && !prop.lift) || (prop.drawFirst && !prop.interactive) || !coversPoint(prop, wx, wy)) continue;
            if (!front || prop.u + prop.v > front.u + front.v) front = prop;
        }
        if (front) return front.interactive ? {kind: 'object', id: front.id} : {kind: 'floor', u: front.u, v: front.v};
        const [u, v] = this.floorAt(x, y);
        // The floor a usable object stands on picks the object too: its art may not be drawn yet, or the
        // pointer may sit in a transparent gap of the sprite.
        let best: PlacedProp | null = null,
            bestDistance = Infinity;
        for (const prop of this.props) {
            const f = prop.footprint;
            if (!prop.interactive || u < f.u0 - 0.15 || u > f.u1 + 0.15 || v < f.v0 - 0.15 || v > f.v1 + 0.15) continue;
            const d = Math.hypot(u - prop.u, v - prop.v);
            if (d < bestDistance) {
                bestDistance = d;
                best = prop;
            }
        }
        if (best) return {kind: 'object', id: best.id};
        return {kind: 'floor', u, v};
    }
    private readonly wheel = (event: WheelEvent) => {
        event.preventDefault();
        const rect = this.app.canvas.getBoundingClientRect();
        this.setLevel(this.level + (event.deltaY < 0 ? 1 : -1), event.clientX - rect.left, event.clientY - rect.top);
    };

    // ---------- frame ----------
    private tick(dt: number) {
        dt = Math.min(0.1, dt);
        this.elapsed += dt;
        this.updateReveal(dt);
        this.actors.step(dt, this.serverNow());
        this.callbacks.frame(dt);
        this.updateDoors(dt);
        this.updateCamera(dt);
        const zoom = this.zoom();
        this.world.scale.set(zoom);
        this.world.position.set(Math.round(this.width / 2 - this.camX * zoom), Math.round(this.height / 2 - this.camY * zoom));
        this.sprites?.beginFrame();
        this.updateProps(zoom);
        this.updateSpecimens(zoom);
        this.updateActors(zoom);
        this.updateDust(dt);
        this.updateFlicker(dt);
        this.updateScanMarks(zoom);
        this.updateFloorMarks(zoom);
        this.updateLabels(zoom);
        this.updateNames();
        this.updateMarkers(zoom);
        this.updateHints(zoom);
        this.sprites?.endFrame();
    }
    private updateCamera(dt: number) {
        const self = this.actors.self();
        if (!this.follow || !self) return;
        const [x, y] = project(self.u, self.v, 0.9),
            k = this.reduced ? 1 : 1 - Math.exp(-dt * FOLLOW_RATE);
        this.camX += (x - this.camX) * k;
        this.camY += (y - this.camY) * k;
        this.clamp();
    }
    /** This round's scan circle (once the server state is known), the walk target, the usable object and footstep dust. */
    private updateScanMarks(zoom: number) {
        const g = this.scanMarks;
        const area = this.scan && this.scan.resetAt === null ? scanArea(this.geometry, this.scan.round) : null;
        const flash = this.scanFlash,
            flashT = flash ? (this.elapsed - flash.at) / SCAN_FLASH_S : 1;
        const key = flash && flashT < 1 ? '' : `${area ? area.u + ',' + area.v + ',' + area.r : '-'}|${this.scan?.progress ?? 0}|${zoom}`;
        if (key && key === this.scanMarksKey) return;
        this.scanMarksKey = key;
        g.clear();
        if (flash && flashT < 1) {
            // Completed: the whole circle lights up and fades (and, with motion, swells) into the floor.
            const done = scanArea(this.geometry, flash.round),
                k = this.reduced ? 1 : 1 + flashT * 0.5;
            const ring = Array.from({length: 48}, (_, i) =>
                project(done.u + Math.cos((i / 48) * Math.PI * 2) * done.r * k, done.v + Math.sin((i / 48) * Math.PI * 2) * done.r * k, 0)
            ).flat();
            g.poly(ring)
                .fill({color: 0xfff3b0, alpha: 0.55 * (1 - flashT)})
                .stroke({color: 0xffffff, width: 3 / zoom, alpha: 1 - flashT});
        } else if (flash) this.scanFlash = null;
        if (area) {
            const point = (t: number, k = 1) => project(area.u + Math.cos(t) * area.r * k, area.v + Math.sin(t) * area.r * k, 0);
            const ring = Array.from({length: 48}, (_, i) => point((i / 48) * Math.PI * 2)).flat();
            g.poly(ring)
                .fill({color: 0xffd23f, alpha: 0.08})
                .stroke({color: 0xffd23f, width: 2 / zoom, alpha: 0.85});
            const progress = this.scan?.progress ?? 0;
            if (progress > 0) {
                const steps = Math.max(2, Math.ceil(48 * progress)),
                    sector = [...project(area.u, area.v, 0)];
                for (let i = 0; i <= steps; i++) sector.push(...point(-Math.PI / 2 + (i / steps) * progress * Math.PI * 2));
                g.poly(sector).fill({color: 0xffd23f, alpha: 0.3});
            }
        }
    }
    private updateFloorMarks(zoom: number) {
        const g = this.floorMarks;
        g.clear();
        if (this.destination) {
            const [x, y] = project(this.destination[0], this.destination[1], 0),
                pulse = this.reduced ? 1 : 0.85 + 0.15 * Math.sin(this.elapsed * 6);
            g.ellipse(x, y, 0.28 * C * 2 * pulse, 0.28 * S * 2 * pulse).stroke({color: 0xffd23f, width: 2 / zoom, alpha: 0.9});
            g.moveTo(x - 0.12, y)
                .lineTo(x + 0.12, y)
                .moveTo(x, y - 0.06)
                .lineTo(x, y + 0.06)
                .stroke({color: 0xffd23f, width: 1.5 / zoom});
        }
        // Without art the usable object next to the figure is outlined on the floor instead of around its sprite.
        const prop = this.highlight ? this.propById.get(this.highlight) : undefined;
        if (prop && !this.propSprites.find(row => row.prop === prop)?.sprite.visible) {
            const f = prop.footprint,
                m = 0.12,
                corners = [project(f.u0 - m, f.v0 - m), project(f.u1 + m, f.v0 - m), project(f.u1 + m, f.v1 + m), project(f.u0 - m, f.v1 + m)].flat();
            g.poly(corners)
                .fill({color: 0x9fe7ff, alpha: 0.1})
                .stroke({color: 0x9fe7ff, width: 2 / zoom, alpha: 0.9});
        }
        const now = this.serverNow();
        for (const ping of this.pings) {
            if (now >= ping.until) continue;
            const [x, y] = project(ping.u, ping.v, 0),
                t = this.reduced ? 0.5 : (this.elapsed * 1.2) % 1;
            for (const k of [0, 0.5]) {
                const r = 0.3 + ((t + k) % 1) * 0.9;
                g.ellipse(x, y, r * C * 2, r * S * 2).stroke({color: 0xff6a3d, width: 2 / zoom, alpha: 1 - ((t + k) % 1)});
            }
            g.ellipse(x, y, 0.18 * C * 2, 0.18 * S * 2).fill({color: 0xff6a3d, alpha: 0.85});
        }
        for (const puff of this.dust) {
            const [x, y] = project(puff.u, puff.v, 0),
                t = puff.age / DUST_LIFE,
                r = 0.07 + t * 0.12;
            g.ellipse(x, y, r * C * 2, r * S * 2).fill({color: 0xb8b0a0, alpha: 0.35 * (1 - t)});
        }
    }
    /** Small puffs behind moving feet (none under reduced motion). */
    private updateDust(dt: number) {
        for (const puff of this.dust) puff.age += dt;
        // Puffs are pushed in age order, so only the oldest can have expired.
        let expired = 0;
        while (expired < this.dust.length && this.dust[expired].age >= DUST_LIFE) expired++;
        if (expired) this.dust.splice(0, expired);
        if (this.reduced) return;
        for (const actor of this.actors.actors.values()) {
            const moving = !!actor.path?.length || (actor.self && this.actors.selfMoving());
            if (!moving) {
                this.dustClock.delete(actor.id);
                continue;
            }
            const clock = (this.dustClock.get(actor.id) ?? DUST_EVERY) + dt * (actor.gait === 'run' ? 1.6 : 1);
            if (clock >= DUST_EVERY) {
                this.dust.push({u: actor.u, v: actor.v, age: 0});
                this.dustClock.set(actor.id, 0);
            } else this.dustClock.set(actor.id, clock);
        }
    }
    private updateDoors(dt: number) {
        const actors = [...this.actors.actors.values()];
        this.geometry.doors.forEach((door, i) => {
            const near = actors.some(actor => Math.hypot(actor.u - door.u, actor.v - door.v) < DOOR_RADIUS),
                target = near ? 1 : 0,
                state = this.doorState[i];
            this.doorState[i] = state + Math.sign(target - state) * Math.min(Math.abs(target - state), dt * (this.reduced ? 99 : 2.2));
        });
        const steps = SHUTTER_STEPS;
        for (const entry of this.pieces.values())
            if (entry.kind === 'shutter' && entry.door !== undefined)
                entry.sprite.visible = Math.min(steps, Math.round(this.doorState[entry.door] * steps)) === entry.step;
    }
    /** Exact atlas cell bounds, including transparent padding and feet outside the cell. No page is needed to test visibility. */
    private cellVisible(id: string, action: string, yaw: number, zoom: number, seconds: number, u: number, v: number, z: number) {
        const set = this.sprites?.set(id);
        if (!set) return false;
        const frame = pickSpriteFrame(set, action, {facingYaw: yaw, mapPxPerMetre: Math.max(zoom, set.tiers[0].mapPxPerMetre), timeSeconds: seconds});
        if (!frame) return false;
        const [x, y] = this.screenOf(u, v, z),
            scale = zoom / set.tiers[frame.tier].mapPxPerMetre;
        const left = x - frame.footX * scale,
            top = y - frame.footY * scale;
        // One pixel beyond the viewport keeps the object's outline visible at an edge.
        return left <= this.width + 1 && top <= this.height + 1 && left + frame.w * scale >= -1 && top + frame.h * scale >= -1;
    }
    private updateSpecimens(zoom: number) {
        for (const row of this.specimens) {
            const sprites = this.sprites,
                set = sprites?.enemyPreviewSet(row.set),
                action = set ? sprites!.enemyPreviewAction(set) : undefined;
            const walking = action === 'walk' && !this.reduced,
                phase = this.elapsed * 0.55 + row.phase;
            const u = walking ? row.u + Math.cos(phase) * row.du : row.u,
                v = walking ? row.v + Math.sin(phase) * row.dv : row.v;
            const yaw = walking ? Math.atan2(-Math.sin(phase) * row.du, Math.cos(phase) * row.dv) : row.yaw;
            const seconds = this.reduced ? 0 : this.elapsed;
            const visible = set && action && this.cellVisible(set, action, yaw, zoom, seconds, u, v, 0);
            const draw = sprites && set && action && visible ? sprites.draw(set, action, yaw, zoom, seconds) : null;
            if (!draw) {
                if (set && action && visible && row.sprite.visible) sprites!.retain(row.sprite.texture);
                else row.sprite.visible = false;
                continue;
            }
            const [x, y] = project(u, v, 0);
            row.sprite.texture = draw.texture;
            row.sprite.anchor.set(draw.anchorX, draw.anchorY);
            row.sprite.scale.set(draw.scale);
            row.sprite.position.set(x, y);
            row.sprite.zIndex = actorDepth(u, v);
            row.sprite.tint = 0xffffff;
            row.sprite.visible = true;
        }
    }
    /**
     * Draw order around resting figures (depth.ts `restLayout`), once the sprite manifest names the furniture pieces: every
     * piece, and every whole prop without pieces, against the figures resting on its furniture and the sitters whose legs
     * reach it; and the seats whose legs go under a table.
     */
    private restOrder() {
        if (this.resting || !this.sprites) return this.resting;
        const sprites = this.sprites;
        this.resting = propRestLayout(this.props, slug => sprites.set(slug)?.pieces);
        for (const {prop, sprite} of this.propSprites) {
            const depth = this.resting.depths.get(prop.id);
            if (depth !== undefined) sprite.zIndex = depth;
            const names = Object.keys(this.sprites.set(prop.slug)?.pieces ?? {}),
                fallback = propDepth(prop.footprint, prop.drawFirst, prop.lift);
            this.pieceSprites.get(prop.id)?.forEach((piece, k) => {
                piece.zIndex = this.resting!.depths.get(prop.id + '/' + names[k]) ?? fallback;
            });
        }
        return this.resting;
    }
    /** Whether a figure rests on a seat whose legs go under a table (only seated clips that keep the feet down play there). */
    private feetLow(actor: Actor) {
        return actor.depth !== null && !!this.restOrder()?.feetLow.some(place => Math.abs(place.u - actor.u) < 0.01 && Math.abs(place.v - actor.v) < 0.01);
    }
    private updateProps(zoom: number) {
        this.restOrder();
        for (const {prop, sprite} of this.propSprites) {
            const action = prop.place && this.sprites?.has(prop.slug, 'locked') ? (this.openBoxes.has(prop.id) ? 'open' : 'locked') : 'idle';
            if (!this.cellVisible(prop.slug, action, (prop.yaw * Math.PI) / 180, zoom, 0, prop.u, prop.v, prop.lift)) {
                sprite.visible = false;
                for (const piece of this.pieceSprites.get(prop.id) ?? []) piece.visible = false;
                continue;
            }
            const draw = this.propDraw(prop, zoom);
            if (!draw) {
                if (sprite.visible && this.sprites?.has(prop.slug, action)) {
                    this.sprites.retain(sprite.texture);
                    for (const piece of this.pieceSprites.get(prop.id) ?? []) if (piece.visible) this.sprites.retain(piece.texture);
                } else {
                    sprite.visible = false;
                    for (const piece of this.pieceSprites.get(prop.id) ?? []) piece.visible = false;
                }
                continue;
            }
            const [x, y] = project(prop.u, prop.v, prop.lift);
            sprite.texture = draw.texture;
            sprite.anchor.set(draw.anchorX, draw.anchorY);
            sprite.scale.set(draw.scale);
            sprite.position.set(x, y);
            sprite.visible = true;
            const light = this.geometry.brightnessAt(prop.u, prop.v),
                k = light < 0.5 ? 0.7 : light < 0.8 ? 0.86 : 1;
            sprite.tint = (Math.round(255 * k) << 16) | (Math.round(255 * k) << 8) | Math.round(255 * k);
            this.updatePieces(prop, draw, x, y, sprite.tint);
        }
    }
    /**
     * The pieces of a prop drawn over its whole sprite (the manifest's prop `pieces`), each at its `restOrder` depth: over
     * the resting figures it covers and under the others (a backrest or arm on the camera side covers its sitter, one on
     * the far side is covered, a bench covers the legs of the sitter on the other bench).
     */
    private updatePieces(prop: PlacedProp, whole: SpriteDraw, x: number, y: number, tint: number) {
        const set = this.sprites?.set(prop.slug),
            names = Object.keys(set?.pieces ?? {}),
            order = this.restOrder();
        if (!names.length || !order) return;
        let rows = this.pieceSprites.get(prop.id);
        if (!rows) {
            const fallback = propDepth(prop.footprint, prop.drawFirst, prop.lift);
            rows = names.map(name => {
                const sprite = new Sprite();
                sprite.zIndex = order.depths.get(prop.id + '/' + name) ?? fallback;
                this.sorted.addChild(sprite);
                return sprite;
            });
            this.pieceSprites.set(prop.id, rows);
        }
        names.forEach((name, k) => {
            const sprite = rows![k],
                draw = this.sprites!.piece(prop.slug, whole.cell, 'idle', name);
            if (!draw) {
                sprite.visible = false;
                return;
            }
            sprite.texture = draw.texture;
            sprite.anchor.set(draw.anchorX, draw.anchorY);
            sprite.scale.set(draw.scale);
            sprite.position.set(x, y);
            sprite.tint = tint;
            sprite.visible = true;
        });
    }
    /** A prop's own sprite (a locked box shows `locked` or `open`); a prop without art is not drawn. */
    private propDraw(prop: PlacedProp, zoom: number) {
        const sprites = this.sprites;
        if (!sprites) return null;
        const yaw = (prop.yaw * Math.PI) / 180;
        if (prop.place && sprites.has(prop.slug, 'locked')) return sprites.draw(prop.slug, this.openBoxes.has(prop.id) ? 'open' : 'locked', yaw, zoom, 0);
        return sprites.has(prop.slug, 'idle') ? sprites.draw(prop.slug, 'idle', yaw, zoom, 0) : null;
    }
    /**
     * The hints of usable objects: the one pointed at (or tapped once) and the one next to the figure, each with a
     * one-texel outline in the hint colour around its sprite and its action over it; the one next to the figure
     * also names the key. Decoration is never highlighted, and nothing shows while nothing is pointed at or near.
     */
    private updateHints(zoom: number) {
        // Always on: every usable prop's outline, breathing between faint and a little brighter (steady when reduced).
        this.ambient.alpha = this.reduced ? 0.4 : 0.3 + 0.2 * (0.5 + 0.5 * Math.sin(this.elapsed * 2.4));
        for (const {prop, sprite} of this.propSprites) {
            const show = this.usable.has(prop.id) && sprite.visible;
            let copies = this.ambientCopies.get(prop.id);
            if (!show) {
                if (copies) for (const copy of copies) copy.visible = false;
                continue;
            }
            if (!copies) {
                copies = [0, 1, 2, 3].map(() => {
                    const copy = new Sprite();
                    this.ambient.addChild(copy);
                    return copy;
                });
                this.ambientCopies.set(prop.id, copies);
            }
            outlineCopies(copies, sprite);
        }
        const near = this.highlight,
            hover = this.hovered && this.hovered !== near ? this.hovered : null;
        this.hints.near = this.showHint(this.hints.near, near, true, zoom);
        this.hints.hover = this.showHint(this.hints.hover, hover, false, zoom);
    }
    private showHint(view: HintView | null, id: string | null, withKey: boolean, zoom: number): HintView | null {
        const row = id ? this.propSprites.find(entry => entry.prop.id === id) : undefined,
            action = id ? this.text.action(id) : null;
        if (!row || action === null) {
            if (view) {
                view.outline.visible = false;
                view.label.visible = false;
            }
            return view;
        }
        if (!view) {
            const outline = new Container();
            outline.filters = [hintFilter()];
            const copies = [0, 1, 2, 3].map(() => {
                const sprite = new Sprite();
                outline.addChild(sprite);
                return sprite;
            });
            this.sorted.addChild(outline);
            const label = new Container();
            this.overlay.addChild(label);
            view = {outline, copies, label, key: ''};
        }
        const sprite = row.sprite;
        view.outline.visible = sprite.visible;
        if (sprite.visible) {
            view.outline.zIndex = sprite.zIndex - 1e-6;
            outlineCopies(view.copies, sprite);
        }
        // Next to the figure the hint names the key; an object tapped once on a touch screen says "tap" (the second tap uses it).
        const key = withKey || (id !== null && this.armed === id) ? this.text.useKey() : '',
            labelKey = action + '|' + key;
        if (view.key !== labelKey) {
            view.key = labelKey;
            for (const child of view.label.removeChildren()) child.destroy({children: true});
            const text = new Text({
                text: action,
                style: {fontFamily: FONT, fontSize: 12, fontWeight: '700', fill: '#9fe7ff', stroke: {color: '#07090b', width: 3, join: 'round'}}
            });
            text.resolution = Math.max(1, window.devicePixelRatio || 1);
            const parts: Container[] = [];
            if (key) {
                const cap = new Text({text: key, style: {fontFamily: MONO, fontSize: 10, fontWeight: '700', fill: '#07090b'}});
                cap.resolution = text.resolution;
                const box = new Container();
                box.addChild(new Graphics().roundRect(-3, -1, cap.width + 6, cap.height + 2, 2).fill(0x9fe7ff), cap);
                parts.push(box);
            }
            parts.push(text);
            let x = 0,
                height = 0;
            for (const part of parts) {
                part.position.x = x;
                x += part.width + 5;
                height = Math.max(height, part.height);
            }
            for (const part of parts) {
                part.position.x -= (x - 5) / 2;
                part.position.y = -height + (height - part.height) / 2;
                view.label.addChild(part);
            }
        }
        const prop = row.prop,
            [x, y] = this.screenOf(prop.u, prop.v, prop.lift + prop.height + 0.15);
        view.label.visible = zoom >= overviewPpm * 0.99 || withKey;
        view.label.position.set(x, y - 4);
        return view;
    }
    private actorView(actor: Actor): ActorView {
        let view = this.actorViews.get(actor.id);
        if (view) return view;
        const root = new Container(),
            marker = new Graphics(),
            sprite = new Sprite(),
            held = new Sprite(),
            resource = new Sprite(),
            name = new Container();
        sprite.visible = false;
        held.visible = false;
        resource.visible = false;
        root.addChild(marker, sprite, held, resource);
        root.eventMode = 'static';
        root.cursor = 'pointer';
        this.targets.set(root, {kind: 'actor', id: actor.id});
        this.sorted.addChild(root);
        name.eventMode = 'static';
        name.cursor = 'pointer';
        this.targets.set(name, {kind: 'actor', id: actor.id});
        this.overlay.addChild(name);
        view = {
            root,
            marker,
            sprite,
            held,
            resource,
            drawPose: {lift: 0, toward: 0, yaw: actor.yaw},
            u: actor.u,
            v: actor.v,
            z: actor.z,
            name,
            nameKey: '',
            nameWidth: 0,
            nameHeight: 0
        };
        this.actorViews.set(actor.id, view);
        return view;
    }
    private updateActors(zoom: number) {
        for (const [id, view] of this.actorViews)
            if (!this.actors.actors.has(id)) {
                view.root.destroy({children: true});
                view.name.destroy({children: true});
                this.actorViews.delete(id);
                this.portraits.delete(id);
            }
        for (const actor of this.actors.actors.values()) {
            const view = this.actorView(actor);
            // While the connection is being restored, other people's figures may be out of date: they are drawn faded.
            const alpha = this.stale && !actor.self ? 0.45 : 1;
            view.root.alpha = alpha;
            view.name.alpha = alpha;
            // Someone well outside the view (a quarter of the view beyond each edge) reads and composes nothing until they come near it.
            if (!actor.self && !this.nearView(actor.u, actor.v, actor.z)) {
                view.u = actor.u;
                view.v = actor.v;
                view.z = actor.z;
                view.drawPose = {lift: 0, toward: 0, yaw: actor.yaw};
                view.prepared = undefined;
                const [x, y] = project(actor.u, actor.v, actor.z);
                view.root.position.set(x, y);
                view.marker.clear();
                view.sprite.visible = false;
                view.held.visible = false;
                view.resource.visible = false;
                view.root.eventMode = 'none';
                view.root.hitArea = null;
                continue;
            }
            // One pose carrier drives the shared body and four independently chosen clothing layers.
            const sprites = this.sprites,
                outfit = sprites?.outfit(actor.appearance) ?? null,
                set = outfit?.[0];
            // Authored works must resolve to their own reviewed sprite. Their base template is not substitute art.
            const gear = loungeDisplayedGearSelection(actor.equipment),
                gearKey = loungeGearSpriteKey(gear, this.publishedGearAssets);
            const heldSet = set && gearKey !== undefined ? sprites?.heldSet(gearKey) : undefined;
            const stance = heldSet ? sprites!.heldStance(gearKey!) : null;
            if (set) {
                sprites!.useOutfit(set, actor.self);
                const base = sprites!.set(set)!,
                    tier = tierIndexFor(base, Math.max(zoom, base.tiers[0].mapPxPerMetre));
                const prepared = set + '|' + (stance ?? '') + '|' + (heldSet ?? '') + '|' + tier;
                if (view.prepared !== prepared) {
                    sprites!.prepareOutfit(set, actor.appearance.colors, stance, heldSet, actor.self, zoom);
                    view.prepared = prepared;
                }
            }
            const resource =
                actor.carried ??
                (actor.body.kind === 'pose' && actor.body.pose === 'eat' ? 'food' : actor.body.kind === 'pose' && actor.body.pose === 'drink' ? 'drink' : null);
            const displayIdentity = set ? set + '|' + (gear?.source ?? '') + '|' + (gearKey ?? '') + '|' + (resource ?? '') : null;
            const resourceSet = set && resource ? sprites?.resourceSet(resource) : undefined,
                motion = this.actors.motion(actor);
            const shownMotion = resourceSet ? motion : armedMotion(motion, stance);
            // The body, the held item and the carried resource are drawn at one common tier. While the zoom's own tier is
            // still being prepared, they are all drawn at the nearest tier that is already cached for every one of them.
            const render = (renderMotion: Motion) => {
                const clip = set
                    ? sprites!.pose(set, renderMotion, this.serverNow(), actor.actionTime, actor.z, actor.lean, this.feetLow(actor), actor.bed)
                    : null;
                const yaw = actor.yaw + ((clip?.turn ?? 0) * Math.PI) / 2;
                const name = clip?.name ?? null,
                    colors = actor.appearance.colors;
                const heldAction = !!heldSet && !!name && sprites!.has(heldSet, name);
                const backAction =
                    !!heldSet && !!name && !!sprites!.set(set!)?.actions[name].back && sprites!.has(heldSet, sprites!.set(set!)!.actions[name].back);
                const resourceAction = !!resourceSet && !!name && sprites!.has(resourceSet, name);
                const at = (tier?: number) => {
                    const draw = set && clip && name ? sprites!.draw(set, name, yaw, zoom, clip.seconds, colors, tier) : null;
                    const bodyCell =
                        draw?.cell ??
                        (tier === undefined && set && name
                            ? pickSpriteFrame(sprites!.set(set)!, name, {
                                  facingYaw: yaw,
                                  mapPxPerMetre: Math.max(zoom, sprites!.set(set)!.tiers[0].mapPxPerMetre),
                                  timeSeconds: clip!.seconds
                              })
                            : undefined);
                    const back = heldSet && bodyCell && name ? sprites!.backCarry(set!, heldSet, name, bodyCell, tier !== undefined) : null;
                    const heldDraw = back ?? (heldAction ? sprites!.draw(heldSet!, name!, yaw, zoom, clip!.seconds, undefined, tier) : null);
                    const resourceDraw = resourceAction ? sprites!.draw(resourceSet!, name!, yaw, zoom, clip!.seconds, undefined, tier) : null;
                    const tiers = new Set([draw, heldDraw, resourceDraw].flatMap(row => (row ? [row.cell.tier] : [])));
                    const ready = draw && (!(heldAction || backAction) || heldDraw) && (!resourceAction || resourceDraw) && tiers.size === 1;
                    return {clip, yaw, name, draw, heldDraw, resourceDraw, back, ready};
                };
                const order = set ? sprites!.tierOrder(set, zoom) : null;
                let result = at();
                if (!result.ready && order)
                    for (const tier of order.others) {
                        const alternative = at(tier);
                        if (alternative.ready) {
                            result = alternative;
                            break;
                        }
                    }
                return result;
            };
            let rendered = render(shownMotion);
            this.actors.drawable(actor, !!rendered.ready);
            if (
                !rendered.ready &&
                !actor.path?.length &&
                !actor.drift &&
                shownMotion.group !== 'walking' &&
                shownMotion.group !== 'running' &&
                !shownMotion.group.endsWith('-walk') &&
                !shownMotion.group.endsWith('-run')
            ) {
                // A pending one-shot waits in a live idle loop, rather than freezing the preceding action's last frame.
                rendered = render(
                    armedMotion(
                        {group: 'standing-idle', seed: actor.participantId || actor.id, startAt: null, fidget: false},
                        heldSet ? sprites!.heldStance(gearKey!) : null
                    )
                );
            }
            const {clip, draw, heldDraw, resourceDraw, back, ready} = rendered;
            if (ready && clip) {
                view.drawPose.lift = clip.z - actor.z;
                view.drawPose.toward = clip.toward ?? 0;
                view.drawPose.yaw = actor.yaw;
            } else if (!set || !clip || !view.sprite.visible) {
                view.drawPose.lift = 0;
                view.drawPose.toward = 0;
                view.drawPose.yaw = actor.yaw;
            }
            const drawn = view.drawPose;
            view.z = actor.z + drawn.lift;
            view.u = actor.u - Math.sin(drawn.yaw) * drawn.toward;
            view.v = actor.v - Math.cos(drawn.yaw) * drawn.toward;
            const [x, y] = project(view.u, view.v, view.z);
            view.root.position.set(x, y);
            view.root.zIndex = actor.depth ?? actorDepth(actor.u, actor.v);
            // The displayed rack item: in hand only in an action its overlay is drawn for (an armed clip); otherwise carried
            // on the back, hanging by the backpack, in every action that names a back pose.
            // Amber marks "this one": the reader's own figure and the person picked in the scene or the list.
            const ring = actor.self || actor.id === this.selected ? SELECT_INK : null;
            view.marker.clear();
            // A resting person's mark belongs to the seat/mattress, independently of the clip's floor-relative origin.
            view.marker.position.y = (view.z - actor.z) * Z;
            if (draw && ready) {
                view.root.eventMode = 'static';
                view.displayed = displayIdentity!;
                view.sprite.visible = true;
                view.sprite.texture = draw.texture;
                view.sprite.anchor.set(draw.anchorX, draw.anchorY);
                view.sprite.scale.set(draw.scale);
                const light = this.geometry.brightnessAt(actor.u, actor.v),
                    k = light < 0.5 ? 0.7 : light < 0.8 ? 0.86 : 1,
                    c = Math.round(255 * k);
                view.sprite.tint = (c << 16) | (c << 8) | c;
                if (heldDraw) {
                    view.held.visible = true;
                    view.held.texture = heldDraw.texture;
                    view.held.anchor.set(heldDraw.anchorX, heldDraw.anchorY);
                    view.held.scale.set(heldDraw.scale);
                    view.held.tint = view.sprite.tint;
                    view.held.position.set(back ? back.x : 0, back ? back.y : 0);
                } else view.held.visible = false;
                if (resourceDraw) {
                    view.resource.visible = true;
                    view.resource.texture = resourceDraw.texture;
                    view.resource.anchor.set(resourceDraw.anchorX, resourceDraw.anchorY);
                    view.resource.scale.set(resourceDraw.scale);
                    view.resource.tint = view.sprite.tint;
                } else view.resource.visible = false;
                if (ring !== null) footDiamond(view.marker, ring, zoom);
                view.root.hitArea = {contains: (px: number, py: number) => px > -0.3 && px < 0.3 && py > -1.9 && py < 0.1};
            } else if (displayIdentity !== null && displayIdentity === view.displayed && sprites && view.sprite.visible && !view.sprite.texture.destroyed) {
                // A figure drawn once never turns back into a map marker: the preparing frame stays on screen (its texture
                // kept alive) until the next one is ready.
                sprites.retain(view.sprite.texture);
                for (const overlay of [view.held, view.resource])
                    if (overlay.visible) {
                        if (overlay.texture.destroyed) overlay.visible = false;
                        else sprites.retain(overlay.texture);
                    }
                if (ring !== null) footDiamond(view.marker, ring, zoom);
            } else {
                view.sprite.visible = false;
                view.held.visible = false;
                view.resource.visible = false;
                view.root.eventMode = 'none';
                view.root.hitArea = null;
            }
        }
    }
    /**
     * A flickering light that goes off takes exactly its own light off the floor: a multiply sprite whose texels
     * are the floor's light without that light over its light with it (lightOffFactor), so the spot returns to the
     * floor as it is with the light absent, never darker, and fades to 1 at the radius with no edge. The sprite's
     * alpha is how far off the light is: 0 leaves the baked floor as it is, 1 is fully off.
     */
    private buildFlicker() {
        const ppm = 24;
        for (const light of this.geometry.lights) {
            if (!light.flicker) continue;
            const [cx, cy] = project(light.u, light.v, 0),
                hw = light.radius * C,
                hh = light.radius * S;
            const w = Math.ceil(hw * 2 * ppm),
                h = Math.ceil(hh * 2 * ppm),
                canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            const context = canvas.getContext('2d')!,
                image = context.createImageData(w, h);
            for (let py = 0; py < h; py++)
                for (let px = 0; px < w; px++) {
                    const [u, v] = unproject(cx - hw + (px + 0.5) / ppm, cy - hh + (py + 0.5) / ppm, 0),
                        k = (py * w + px) * 4;
                    const factor = this.geometry.codeAt(u, v) > 0 ? this.geometry.lightOffFactor(light, u, v) : [1, 1, 1];
                    image.data[k] = Math.round(factor[0] * 255);
                    image.data[k + 1] = Math.round(factor[1] * 255);
                    image.data[k + 2] = Math.round(factor[2] * 255);
                    image.data[k + 3] = 255;
                }
            context.putImageData(image, 0, 0);
            const sprite = new Sprite(Texture.from(canvas));
            sprite.blendMode = 'multiply';
            sprite.position.set(cx - hw, cy - hh);
            sprite.scale.set(1 / ppm);
            sprite.alpha = 0;
            sprite.visible = false;
            this.flicker.addChild(sprite);
            this.flickers.push({sprite, index: light.index, off: 0});
        }
    }
    /** The off pattern of each flickering light, eased so it fades rather than snaps. */
    private updateFlicker(dt: number) {
        const ease = Math.min(1, dt * 30);
        for (const row of this.flickers) {
            const phase = (this.elapsed + row.index * 1.37) % 5.3;
            const target = !this.reduced && (phase < 0.07 || (phase > 0.14 && phase < 0.21) || (phase > 2.9 && phase < 3.35)) ? 1 : 0;
            row.off += (target - row.off) * ease;
            if (row.off < 0.002) row.off = 0;
            row.sprite.alpha = row.off;
            row.sprite.visible = row.off > 0;
        }
    }
    /**
     * Room names: small, muted, no plate. The room under the pointer (or, with keyboard focus, the reader's own
     * room) is shown at full contrast. Names that would overlap on screen move down past each other.
     */
    private updateLabels(zoom: number) {
        const self = this.actors.self(),
            strong = this.hoverZone ?? (this.focused && self ? this.geometry.zoneAt(self.u, self.v) : null);
        const size = zoom < overviewPpm * 0.75 ? 10 : 11;
        const rows = [...this.labels.values()].map(label => ({label, at: this.screenOf(label.u, label.v, 0)})).sort((a, b) => a.at[1] - b.at[1]);
        const placed: {x: number; y: number; w: number; h: number}[] = [];
        for (const {
            label,
            at: [x, y]
        } of rows) {
            const text = label.text;
            if (text.style.fontSize !== size) text.style.fontSize = size;
            const w = text.width,
                h = text.height;
            let top = y - h / 2;
            for (let guard = 0; guard < 8; guard++) {
                const hit = placed.find(row => Math.abs(row.x - x) < (row.w + w) / 2 + 4 && top < row.y + row.h + 1 && top + h > row.y - 1);
                if (!hit) break;
                top = hit.y + hit.h + 2;
            }
            placed.push({x, y: top, w, h});
            text.alpha = label.zone === strong ? 0.95 : 0.38;
            text.position.set(x, Math.round(top + h / 2));
        }
    }
    /** Over-the-object markers: the lock of a locked box drawn with the plain box sprite. */
    private updateMarkers(zoom: number) {
        const g = this.markers;
        g.clear();
        if (zoom < overviewPpm * 0.99) return;

        // A hacked box locks again on the server's deadline: the time left floats over it until then.
        const now = this.serverNow(),
            shown = new Set<string>();
        if (zoom >= overviewPpm * 0.99)
            for (const prop of this.props) {
                const relockAt = prop.place ? this.openBoxes.get(prop.id) : undefined;
                if (relockAt === undefined || relockAt === null || relockAt <= now) continue;
                let text = this.relockTexts.get(prop.id);
                if (!text) {
                    text = new Text({
                        text: '',
                        style: {fontFamily: MONO, fontSize: 11, fontWeight: '700', fill: '#7dff6a', stroke: {color: '#07090b', width: 3, join: 'round'}}
                    });
                    text.anchor.set(0.5, 1);
                    text.resolution = Math.max(1, window.devicePixelRatio || 1);
                    this.overlay.addChild(text);
                    this.relockTexts.set(prop.id, text);
                }
                const left = Math.ceil((relockAt - now) / 1000),
                    label = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
                if (text.text !== label) text.text = label;
                const [x, y] = this.screenOf(prop.u, prop.v, prop.lift + prop.height + 0.1);
                text.position.set(x, y - 18);
                shown.add(prop.id);
            }
        for (const [id, text] of this.relockTexts)
            if (!shown.has(id)) {
                text.destroy();
                this.relockTexts.delete(id);
            }
    }
    private updateNames() {
        // Every visible figure keeps its name at every zoom; collision avoidance moves dense labels instead of hiding people.
        const actors = [...this.actors.actors.values()];
        const heads = actors
            .map(actor => {
                const [x, y] = this.headOf(actor);
                return {actor, x, y};
            })
            .sort((a, b) => b.y - a.y);
        // Each label hangs above its baseline; a label that would cover one already placed moves up past it.
        const placed: {x: number; y: number; w: number; h: number}[] = [];
        for (const {actor, x, y} of heads) {
            const view = this.actorViews.get(actor.id);
            if (!view) continue;
            view.name.visible = view.sprite.visible;
            view.name.eventMode = view.sprite.visible ? 'static' : 'none';
            if (!view.sprite.visible) continue;
            this.drawName(view, actor);
            let top = y - 6;
            for (let guard = 0; guard < 12; guard++) {
                const hit = placed.find(
                    row => Math.abs(row.x - x) < (row.w + view.nameWidth) / 2 + 2 && top > row.y - row.h - 1 && top - view.nameHeight < row.y + 1
                );
                if (!hit) break;
                top = hit.y - hit.h - 2;
            }
            placed.push({x, y: top, w: view.nameWidth, h: view.nameHeight});
            view.name.position.set(Math.round(x), Math.round(top));
        }
    }
    private drawName(view: ActorView, actor: Actor) {
        const name = this.text.name(actor),
            emote = actor.emote ? this.text.emote(actor.emote.id) : '',
            badges = actor.badges.map(badge => this.text.badge(badge));
        const gear = loungeDisplayedGearSelection(actor.equipment),
            gearKey = loungeGearSpriteKey(gear, this.publishedGearAssets);
        const displayAvailable = gearKey === undefined || !this.sprites ? undefined : this.sprites.gearDisplayAvailable(gearKey);
        const missingWork = loungeGearWorkUnavailable(gear, this.publishedGearAssets, displayAvailable);
        const icon = gearKey === undefined ? null : (this.sprites?.gearIcon(gearKey) ?? null);
        const workWarning = missingWork ? this.text.workUnavailable() : '';
        const key = [
            name,
            actor.nameColor,
            actor.prefix,
            actor.guideLevel ?? '',
            actor.self,
            gearKey ?? '',
            icon ? 'ready' : 'pending',
            workWarning,
            emote,
            ...badges
        ].join('|');
        if (view.nameKey === key) return;
        view.nameKey = key;
        for (const child of view.name.removeChildren()) child.destroy({children: true});
        const parts: Container[] = [];
        if (actor.prefix) {
            const text = new Text({text: actor.prefix, style: {fontFamily: MONO, fontSize: 10, fontWeight: '700', fill: '#ff9a8a'}});
            const box = new Container();
            box.addChild(new Graphics().rect(-3, -1, text.width + 6, text.height + 2).fill(0x5a1e1e), text);
            parts.push(box);
        }
        const namePart = new Container(),
            nameStyle = {fontFamily: FONT, fontSize: 12, fontWeight: '700' as const, fill: actor.nameColor};
        if (needsNameEdge(actor.nameColor))
            namePart.addChild(new Text({text: name, style: {...nameStyle, stroke: {color: NAME_LIGHT_EDGE, width: 5, join: 'round'}}}));
        namePart.addChild(new Text({text: name, style: {...nameStyle, stroke: {color: NAME_STROKE, width: 3, join: 'round'}}}));
        parts.push(namePart);
        if (icon) parts.push(new Sprite(icon.texture));
        if (workWarning) {
            const text = new Text({text: workWarning, style: {fontFamily: FONT, fontSize: 9, fontWeight: '700', fill: '#ffd27a'}});
            const box = new Container();
            box.addChild(
                new Graphics()
                    .roundRect(-3, -1, text.width + 6, text.height + 2, 2)
                    .fill(0x3a2a12)
                    .stroke({color: 0x8a6422, width: 1}),
                text
            );
            parts.push(box);
        }
        if (actor.guideLevel) {
            const text = new Text({text: actor.guideLevel, style: {fontFamily: MONO, fontSize: 10, fontWeight: '700', fill: '#9fd0ff'}});
            const box = new Container();
            box.addChild(
                new Graphics()
                    .rect(-3, -1, text.width + 6, text.height + 2)
                    .fill(0x18283a)
                    .rect(-3, text.height, text.width + 6, 1)
                    .fill(0x3f6a94),
                text
            );
            parts.push(box);
        }
        for (const badge of badges) {
            const text = new Text({text: badge, style: {fontFamily: FONT, fontSize: 10, fontWeight: '700', fill: '#ffe08a'}});
            const box = new Container();
            box.addChild(
                new Graphics()
                    .rect(-3, -1, text.width + 6, text.height + 2)
                    .fill(0x3a2f12)
                    .stroke({color: 0x8a6d22, width: 1}),
                text
            );
            parts.push(box);
        }
        let x = 0,
            height = 0;
        for (const part of parts) {
            part.position.x = x;
            x += part.width + 5;
            height = Math.max(height, part.height);
        }
        const width = x - 5;
        for (const part of parts) {
            part.position.x -= width / 2;
            part.position.y = -height + (height - part.height) / 2;
            view.name.addChild(part);
        }
        let top = -height;
        if (actor.self) {
            const marker = new Graphics();
            for (let i = 0; i < 4; i++) marker.rect(-(4 - i), top - 10 + i, 2 * (4 - i), 1);
            marker.fill(0xffd23f);
            view.name.addChild(marker);
            top -= 10;
        }
        if (emote) {
            // A speech-bubble over the head; the emote is one of the server's preset words, never typed text.
            const text = new Text({text: emote, style: {fontFamily: FONT, fontSize: 12, fontWeight: '700', fill: '#07090b'}});
            const w = text.width + 12,
                h = text.height + 6,
                bubble = new Container();
            bubble.addChild(
                new Graphics()
                    .roundRect(-w / 2, -h, w, h, 4)
                    .fill(0xf2f4f5)
                    .poly([-4, 0, 4, 0, 0, 5])
                    .fill(0xf2f4f5),
                text
            );
            text.anchor.set(0.5, 1);
            text.position.set(0, -3);
            bubble.position.set(0, top - 8);
            view.name.addChild(bubble);
            top -= 8 + h;
        }
        view.nameWidth = width;
        view.nameHeight = -top;
    }
}
