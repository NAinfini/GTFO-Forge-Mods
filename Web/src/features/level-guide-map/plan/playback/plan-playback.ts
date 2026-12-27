import {BitmapText, Container, Sprite, Texture, type Ticker} from 'pixi.js';
import {t as translate} from '../../../../shared/i18n/i18n.ts';
import {createListeners} from '../../../../forge/lib/listeners.ts';
import {PAIR_FAMILIES, type PlanCanvas, type PlanFontKind} from '../plan-canvas.ts';
import {MOTION, clamp01, easeExit, easeStandard, hash01, progress} from '../plan-motion.ts';
import {mix} from '../plan-theme.ts';
import type {PlanPoint, PlanView, PlanViewSource} from '../plan-types.ts';
import {FxMode, createFx, type FxQuad} from './plan-fx.ts';
import {
    ENEMY,
    POSE,
    SHOT_RANGE,
    activeRoute,
    emptySample,
    engagedIn,
    packScript,
    routePoint,
    routeTracks,
    routeWalked,
    sampleEnemy,
    samplePlayer,
    stepAt,
    type PackedEnemy,
    type PackedScript,
    type PlanEvent,
    type PlanScript,
    type PlanScriptEnemy,
    type PlayerSample
} from './plan-script.ts';

// 方块图播放器：按 motion.md 的动效语言把脚本画在 PlanCanvas 的动画层上。
// 画面是时刻 t 的纯函数；所有显示对象在创建时建好，播放中只改属性，不分配。

export interface PlanPlayback {
    readonly duration: number;
    readonly time: number;
    readonly playing: boolean;
    readonly step: number;
    readonly rate: number;
    /** 镜头正跟着小队；用户拖动或缩放后为 false，只有 resetView 才恢复。 */
    readonly following: boolean;
    play(): void;
    pause(): void;
    toggle(): void;
    /** 跳到时刻 t。scrub=true 表示正在拖动：镜头不动。 */
    seek(time: number, options?: {scrub?: boolean}): void;
    /** 拖动结束：换了步就把镜头移过去。 */
    endScrub(): void;
    /** animate=false：镜头直接落到这一步的取景（打开页面时），不从上一个画面缓动过去。 */
    stepTo(index: number, options?: {animate?: boolean}): void;
    next(): void;
    previous(): void;
    /** 复位视角：镜头回到当前这一步跟着小队的取景，并恢复跟随。animate=false 时直接落过去。 */
    resetView(options?: {animate?: boolean}): void;
    setRate(rate: 1 | 2 | 4): void;
    onChange(listener: (state: PlanPlaybackState) => void): () => void;
    destroy(): void;
}
export interface PlanPlaybackState {
    time: number;
    step: number;
    playing: boolean;
    following: boolean;
}

const FX_POOL = 260,
    TOP_FX_POOL = 90,
    TOP_SPRITE_POOL = 24,
    SPRITE_POOL = 240,
    PLATE_POOL = 6,
    PANEL_POOL = 32;
const DOT_PX = 22,
    SNEAK_PX = 19,
    TRAIL_MAX = 20;
const RAD = Math.PI / 180;
/** 触手尖叫的电光蓝：深色主题、浅色主题各一。 */
const SCREAM_DARK = 0x7cc8ff,
    SCREAM_LIGHT = 0x1769e8;
/** 一发子弹的曳光残影与命中闪光留多久（秒）。 */
const AFTERGLOW = 0.28;
/**
 * 镜头跟着小队：暂停时每一步把取景框（本步的区、相邻区与路线，编译器给出）整个放进画面；
 * 播放时收紧到取景框的 1/FOLLOW_ZOOM，小队始终在画面中央（FOLLOW_DEAD 是中间不平移的小范围），镜头不出取景框。
 * FOLLOW_EASE 是平滑的时间常数（秒）。用户拖动或缩放后镜头不再自己动，直到点「回到小队」（换步、重新播放都不恢复）。
 */
const FOLLOW_DEAD = 0.1,
    FOLLOW_EASE = 0.5,
    FOLLOW_ZOOM = 1.7;
/** 路线的线宽（像素）。 */
const ROUTE_PX = 3;
/** 扫描圈的屏幕比例下限（像素 / 米）：拉远时圈也按真实半径成比例，大圈小圈一眼分得开。 */
const SCAN_MIN_SCALE = 6;
/** 屏幕角度（北为 0、顺时针）：dx 向右、dy 向下。 */
const screenAngle = (dx: number, dy: number) => Math.atan2(dx, -dy);
const clampPx = (low: number, value: number, high: number) => Math.min(high, Math.max(low, value));

interface Plate {
    root: Container;
    edge: Sprite;
    back: Sprite;
    rows: BitmapText[];
    cover: Sprite;
    cursor: Sprite;
    key: number;
    width: number;
}
interface EnemyView {
    body: Sprite;
    half: Sprite;
    bar: Sprite[];
    name: BitmapText | null;
    plate: Sprite | null;
}

export function createPlanPlayback(canvas: PlanCanvas, script: PlanScript): PlanPlayback {
    const packed: PackedScript = packScript(script);
    /** 几个 / 很多小圈的扫描：圈心之间最近的距离（米）。镜头拉远时圈画得比真实大，按这个距离封顶，圈与圈不糊成一团。 */
    const scanGap = new Map<PlanEvent, number>();
    for (const e of packed.events) {
        if (e.kind !== 'scan' || e.points.length < 2) continue;
        let gap = Infinity;
        for (let i = 0; i < e.points.length; i++)
            for (let j = i + 1; j < e.points.length; j++) gap = Math.min(gap, Math.hypot(e.points[i]![0] - e.points[j]![0], e.points[i]![1] - e.points[j]![1]));
        scanGap.set(e, gap);
    }
    const layer = new Container(),
        under = new Container(),
        foes = new Container(),
        over = new Container(),
        above = new Container(),
        hud = new Container();
    layer.addChild(under, foes, over, above, hud);
    const unmount = canvas.mountLayer(layer, {z: 10, space: 'screen'});
    const white = Texture.WHITE;
    const theme = () => canvas.theme;

    // ---------- 对象池 ----------
    const fx: FxQuad[] = [];
    for (let i = 0; i < FX_POOL; i++) {
        const q = createFx();
        fx.push(q);
        under.addChild(q.mesh);
    }
    // 压在队员上面的一小组特效（扫描圈的边和进度）：队员站在圈里也挡不住它。
    const topFx: FxQuad[] = [];
    for (let i = 0; i < TOP_FX_POOL; i++) {
        const q = createFx();
        topFx.push(q);
        above.addChild(q.mesh);
    }
    const sprites: Sprite[] = [];
    for (let i = 0; i < SPRITE_POOL; i++) {
        const s = new Sprite(white);
        s.anchor.set(0.5);
        s.visible = false;
        over.addChild(s);
        sprites.push(s);
    }
    // 压在队员上面的几张图（锤击的锤子、闪光、火星）：贴身下手时队员点挡不住。
    const topSprites: Sprite[] = [];
    for (let i = 0; i < TOP_SPRITE_POOL; i++) {
        const s = new Sprite(white);
        s.anchor.set(0.5);
        s.visible = false;
        above.addChild(s);
        topSprites.push(s);
    }
    const panels: Sprite[] = [];
    for (let i = 0; i < PANEL_POOL; i++) {
        const s = new Sprite(white);
        s.visible = false;
        under.addChild(s);
        panels.push(s);
    }
    const makeText = (font: PlanFontKind, size: number) => new BitmapText({text: '', style: {fontFamily: canvas.font(font), fontSize: size}});
    const plates: Plate[] = [];
    for (let i = 0; i < PLATE_POOL + 1; i++) {
        const root = new Container(),
            edge = new Sprite(white),
            back = new Sprite(white),
            cover = new Sprite(white),
            cursor = new Sprite(white);
        const rows = [makeText('mono', 12), makeText('mono', 12), makeText('mono', 12)];
        root.addChild(edge, back, ...rows, cover, cursor);
        root.visible = false;
        hud.addChild(root);
        plates.push({root, edge, back, rows, cover, cursor, key: -1, width: 0});
    }
    const corner = plates.pop()!;
    // 队员：描边、实心点、编号、尾迹。
    // 尾迹渐变画在一块小画布上；画布换主题或 WebGL 上下文恢复（画布可能被清空）时重画。
    const trailCanvas = document.createElement('canvas');
    trailCanvas.width = 64;
    trailCanvas.height = 4;
    const drawTrail = () => {
        const g = trailCanvas.getContext('2d')!;
        const grad = g.createLinearGradient(0, 0, 64, 0);
        grad.addColorStop(0, 'rgba(255,255,255,0)');
        grad.addColorStop(1, 'rgba(255,255,255,0.85)');
        g.clearRect(0, 0, 64, 4);
        g.fillStyle = grad;
        g.fillRect(0, 0, 64, 4);
    };
    drawTrail();
    const trailTexture = Texture.from(trailCanvas);
    const dots = packed.tracks.map(track => {
        const trail = new Sprite(trailTexture);
        trail.anchor.set(1, 0.5);
        trail.height = 4;
        const ring = new Sprite(canvas.glyph('plan-dot')),
            fill = new Sprite(canvas.glyph('plan-dot')),
            label = makeText('bold', 11);
        label.text = String(track.player);
        ring.anchor.set(0.5);
        fill.anchor.set(0.5);
        const root = new Container();
        root.addChild(ring, fill, label);
        over.addChild(trail, root);
        return {trail, ring, fill, label, root};
    });
    const carrySprites = script.carries.map(carry => {
        // 搬运物：底色圆盘垫着图标，配对物右上角写编号（和地图上的钥匙卡图钉一样）。
        const disc = new Sprite(canvas.glyph('plan-dot'));
        disc.anchor.set(0.5);
        const icon = new Sprite(canvas.glyph(carry.glyph));
        icon.anchor.set(0.5);
        const pair = makeText('bold', 11);
        pair.text = carry.pair ? String(carry.pair) : '';
        const bar = new Sprite(white);
        over.addChild(disc, icon, pair, bar);
        return {disc, icon, pair, bar};
    });
    // 敌人：每只一套显示对象（创建时建好）。触手是外面一圈短刺的实心点，强敌多一条分段血条。
    const enemyViews: EnemyView[] = packed.enemies.map(enemy => {
        const texture = canvas.glyph(
            enemy.kind === ENEMY.sleeper ? 'plan-ring' : enemy.kind === ENEMY.boss ? 'plan-diamond' : enemy.kind === ENEMY.scout ? 'plan-scout' : 'plan-dot'
        );
        const body = new Sprite(texture),
            half = new Sprite(texture);
        body.anchor.set(0.5);
        half.anchor.set(0.5);
        body.visible = half.visible = false;
        const bar: Sprite[] = [];
        foes.addChild(body, half);
        let name: BitmapText | null = null,
            plate: Sprite | null = null;
        if (enemy.kind === ENEMY.boss) {
            // 强敌：名字牌（底色块垫着官方名字）在分段血条上方。
            plate = new Sprite(white);
            plate.visible = false;
            hud.addChild(plate);
            name = makeText('bold', 12);
            name.text = enemy.enemy.name ?? '';
            name.visible = false;
            hud.addChild(name);
            for (let i = 0; i < Math.max(6, enemy.hits.length); i++) {
                const s = new Sprite(white);
                s.visible = false;
                hud.addChild(s);
                bar.push(s);
            }
        }
        return {body, half, bar, name, plate};
    });

    // ---------- 状态 ----------
    let time = 0,
        playing = false,
        rate: 1 | 2 | 4 = 1,
        step = 0,
        follow = true,
        scrubbing = false,
        scrubStartStep = 0,
        destroyed = false,
        dirty = true;
    let reduced = canvas.reducedMotion;
    const listeners = createListeners<[PlanPlaybackState]>();
    const samples: PlayerSample[] = packed.tracks.map(() => emptySample());
    const playerAlpha = new Float32Array(4),
        playerLift = new Float32Array(4),
        screenX = new Float32Array(4),
        screenY = new Float32Array(4),
        lungeX = new Float32Array(4),
        lungeY = new Float32Array(4);
    const enemyX = new Float32Array(packed.enemies.length),
        enemyY = new Float32Array(packed.enemies.length);
    const point = {x: 0, y: 0},
        point2 = {x: 0, y: 0},
        rect = new Float64Array(4);
    let fxUsed = 0,
        topUsed = 0,
        topSpriteUsed = 0,
        onTop = false,
        spriteUsed = 0,
        plateUsed = 0,
        panelUsed = 0;
    const doorRefs = [...new Set(packed.events.flatMap(event => (event.kind === 'door' ? [event.ref] : [])))];
    const doorStates = new Map<string, 'open' | 'closed'>(),
        doorOpen = new Uint8Array(doorRefs.length);
    const iconStates = new Map<string, 'done'>();
    let marksShown = 0;
    /** 每一步聚光的对象（区 + 主角），创建时拼好；lastSpot 是上一次交给画布的步骤号（-1 是不聚光）。 */
    const spots = script.steps.map(row => [...(row.blocks ?? []), ...(row.focus ?? [])]);
    let lastSpot = -2;
    /** 每个强敌战事件对应的敌人（按事件序号，创建时查好）。 */
    const bossOf = packed.events.map(event => (event.kind === 'boss' ? (packed.enemies.find(row => row.enemy.id === event.enemy) ?? null) : null));
    /** 每个交火事件里能被射击的敌人（这一段里被枪打死的那些，创建时查好）。 */
    const fightTargets = packed.events.map(event =>
        event.kind === 'fight' ? packed.enemies.flatMap((row, e) => (engagedIn(row.enemy, event.t, event.t + event.dur) ? [e] : [])) : []
    );
    // ---------- 路线：同一时刻只有一条「要去哪里」的线 ----------
    // 这一步里每次出发各是一段（plan-script 的 routeTracks）：出发前一点点就画出去处，人走到哪，身后那部分就收掉，到了整条消失。
    // 之前步骤走过的路不留在图上。
    const routes = routeTracks(packed);
    const routeSprites: Sprite[] = [];
    {
        const most = routes.reduce((max, row) => Math.max(max, row.segs.length), 0);
        for (let i = 0; i < most + 1; i++) {
            const s = new Sprite(white);
            s.anchor.set(0, 0.5);
            s.visible = false;
            under.addChildAt(s, 0);
            routeSprites.push(s);
        }
    }
    const lastView = {x: NaN, z: NaN, zoom: NaN, w: 0, h: 0},
        probe = {x: 0, y: 0};
    // slot：同一个人身上的第几个标记，依次往右排开，不叠在一起。
    const carryAnchor = (carry: PlanScript['carries'][number], key: PlanScript['carries'][number]['keys'][number], out: {x: number; y: number}, slot = 0) => {
        if (key[1] === 'at') {
            canvas.worldToScreen(key[2], key[3], out);
            return true;
        }
        if (key[1] === 'player') {
            const i = key[2] - 1;
            if (i < 0 || i >= samples.length || playerAlpha[i]! <= 0.01) return false;
            out.x = screenX[i]! + (carry.heavy ? 0 : 13) + slot * (carry.heavy ? 24 : 17);
            out.y = screenY[i]! - playerLift[i]! - (carry.heavy ? 17 : 12);
            return true;
        }
        return false;
    };
    // 每帧重算：每个人身上已经排了几个标记；同一个人身上 stack 相同的合成一个（leader 记件数）。
    const slotUsed = [0, 0, 0, 0],
        stackLead = new Map<string, number>(),
        stackCount = script.carries.map(() => 0);

    const toScreen = (p: PlanPoint, out: {x: number; y: number}) => canvas.worldToScreen(p[0], p[1], out);
    const px = (meters: number) => meters * canvas.zoom;
    const nextFx = () => (onTop ? (topFx[topUsed++] ?? null) : (fx[fxUsed++] ?? null));
    const dropFx = () => {
        if (onTop) topUsed--;
        else fxUsed--;
    };
    const nextSprite = (texture: Texture) => {
        const s = sprites[spriteUsed++];
        if (!s) return null;
        if (s.texture !== texture) s.texture = texture;
        s.visible = true;
        s.rotation = 0;
        s.alpha = 1;
        s.anchor.set(0.5);
        s.scale.set(1);
        return s;
    };
    const glyphTexture = (name: string) => canvas.glyph(name),
        dotTexture = canvas.glyph('plan-dot'),
        immuneTexture = canvas.glyph('plan-immune');

    // ---------- 文字牌 ----------
    /** 文字只在内容变化时换：key 是「事件序号 × 4096 + 显示的数」，相同就不重排。 */
    const stale = (plate: Plate, key: number) => plate.key !== key;
    const plateText = (plate: Plate, key: number, rows: readonly string[], mono: boolean) => {
        plate.key = key;
        let width = 0,
            count = 0;
        for (let index = 0; index < plate.rows.length; index++) {
            const row = plate.rows[index]!,
                value = rows[index] ?? '';
            const family = canvas.font(mono ? 'mono' : 'sans');
            if (row.style.fontFamily !== family) row.style.fontFamily = family;
            row.text = value;
            row.visible = value.length > 0;
            row.position.set(8, 5 + index * 16);
            row.tint = index === 0 ? theme().fg1 : theme().fg2;
            if (value) count++;
            width = Math.max(width, row.width);
        }
        plate.width = Math.ceil(width + 16);
        const h = 10 + count * 16;
        plate.edge.tint = theme().lineStrong;
        plate.edge.width = plate.width + 2;
        plate.edge.height = h + 2;
        plate.edge.position.set(-1, -1);
        plate.back.tint = theme().popover;
        plate.back.width = plate.width;
        plate.back.height = h;
        plate.cover.tint = theme().popover;
        plate.cover.visible = false;
        plate.cursor.visible = false;
    };
    // ---------- 文字牌摆放 ----------
    // 牌子（交火、扫描第几段、终端命令……）不能压住队员点，也不能盖住扫描圈。动作画的时候只登记「挂在哪、离锚点多远起算」，
    // 这一帧的队员和扫描圈都知道以后再统一摆：从锚点四周由近到远找一个不碰任何圈、不碰别的牌子的位置；
    // 离开锚点较远时从锚点拉一条细引线连到牌子。
    const avoidX: number[] = [],
        avoidY: number[] = [],
        avoidR: number[] = [];
    /** 这一帧要避开的圆（屏幕像素）。 */
    const avoid = (x: number, y: number, r: number) => {
        avoidX.push(x);
        avoidY.push(y);
        avoidR.push(r);
    };
    /** 这一帧要避开的矩形（屏幕像素）：这一步的主角（门等），牌子不盖住它。 */
    const boxX0: number[] = [],
        boxY0: number[] = [],
        boxX1: number[] = [],
        boxY1: number[] = [];
    interface PlateAsk {
        plate: Plate;
        x: number;
        y: number;
        alpha: number;
        below: boolean;
        gap: number;
        first: boolean;
    }
    const asks: PlateAsk[] = [];
    let askUsed = 0;
    /** 登记一块牌子：锚点 (x, y)，gap 是锚点自己那一圈的半径（牌子和引线从圈外起算）。below 优先放下方。 */
    /** first：先摆（扫描段数、终端命令贴着自己的圈，交火这类牌子再在剩下的地方找位置）。 */
    const placePlate = (plate: Plate, x: number, y: number, alpha: number, below = false, gap = 0, first = false) => {
        let ask = asks[askUsed];
        if (!ask) {
            ask = {plate, x, y, alpha, below, gap, first};
            asks.push(ask);
        }
        ask.plate = plate;
        ask.x = x;
        ask.y = y;
        ask.alpha = alpha;
        ask.below = below;
        ask.gap = gap;
        ask.first = first;
        askUsed++;
    };
    const leaders: {line: Sprite; dot: Sprite}[] = [];
    for (let i = 0; i < PLATE_POOL; i++) {
        const line = new Sprite(white),
            dot = new Sprite(canvas.glyph('plan-dot'));
        line.anchor.set(0, 0.5);
        dot.anchor.set(0.5);
        line.visible = dot.visible = false;
        hud.addChildAt(line, 0);
        hud.addChildAt(dot, 0);
        leaders.push({line, dot});
    }
    const placedX: number[] = [],
        placedY: number[] = [],
        placedW: number[] = [],
        placedH: number[] = [];
    /** 矩形 (left, top, w, h) 和所有要避开的圆、已经摆好的牌子都不碰。 */
    const clear = (left: number, top: number, w: number, h: number) => {
        for (let i = 0; i < avoidX.length; i++) {
            const cx = Math.max(left, Math.min(left + w, avoidX[i]!)),
                cy = Math.max(top, Math.min(top + h, avoidY[i]!));
            if (Math.hypot(cx - avoidX[i]!, cy - avoidY[i]!) < avoidR[i]!) return false;
        }
        for (let i = 0; i < boxX0.length; i++)
            if (left < boxX1[i]! + 4 && boxX0[i]! < left + w + 4 && top < boxY1[i]! + 4 && boxY0[i]! < top + h + 4) return false;
        for (let i = 0; i < placedX.length; i++)
            if (left < placedX[i]! + placedW[i]! + 4 && placedX[i]! < left + w + 4 && top < placedY[i]! + placedH[i]! + 4 && placedY[i]! < top + h + 4)
                return false;
        return true;
    };
    // 候选方向：正上、正下、右、左、四个斜角（下方优先的牌子先试正下）。
    const DIRS_UP = [
            [0, -1],
            [0, 1],
            [1, 0],
            [-1, 0],
            [0.8, -0.6],
            [-0.8, -0.6],
            [0.8, 0.6],
            [-0.8, 0.6]
        ] as const,
        DIRS_DOWN = [
            [0, 1],
            [0, -1],
            [1, 0],
            [-1, 0],
            [0.8, 0.6],
            [-0.8, 0.6],
            [0.8, -0.6],
            [-0.8, -0.6]
        ] as const;
    const resolvePlates = () => {
        const {width, height} = canvas.size,
            th = theme();
        placedX.length = placedY.length = placedW.length = placedH.length = 0;
        let order = 0;
        for (let pass = 0; pass < 2; pass++)
            for (let a = 0; a < askUsed; a++) {
                if (asks[a]!.first !== (pass === 0)) continue;
                const {plate, x, y, alpha, below, gap} = asks[a]!,
                    w = plate.width,
                    h = plate.back.height,
                    leader = leaders[order++];
                let bestLeft = NaN,
                    bestTop = NaN,
                    fallbackLeft = NaN,
                    fallbackTop = NaN;
                search: for (const step of [8, 22, 40, 64, 96]) {
                    for (const [dx, dy] of below ? DIRS_DOWN : DIRS_UP) {
                        const d = gap + step,
                            px = x + dx * d,
                            py = y + dy * d;
                        // 牌子贴在候选点朝外的一侧：上方的牌子底边在点上，右边的牌子左边在点上……
                        const left = Math.round(dx > 0.3 ? px : dx < -0.3 ? px - w : px - w / 2),
                            top = Math.round(dy > 0.3 ? py : dy < -0.3 ? py - h : py - h / 2);
                        if (left < 4 || top < 4 || left + w > width - 4 || top + h > height - 4) continue;
                        if (Number.isNaN(fallbackLeft)) {
                            fallbackLeft = left;
                            fallbackTop = top;
                        }
                        if (clear(left, top, w, h)) {
                            bestLeft = left;
                            bestTop = top;
                            break search;
                        }
                    }
                }
                if (Number.isNaN(bestLeft)) {
                    bestLeft = Number.isNaN(fallbackLeft) ? Math.max(4, Math.min(width - w - 4, Math.round(x - w / 2))) : fallbackLeft;
                    bestTop = Number.isNaN(fallbackTop) ? Math.max(4, Math.min(height - h - 4, Math.round(y - h - 14))) : fallbackTop;
                }
                plate.root.position.set(bestLeft, bestTop);
                plate.root.alpha = alpha;
                plate.root.visible = alpha > 0.01;
                placedX.push(bestLeft);
                placedY.push(bestTop);
                placedW.push(w);
                placedH.push(h);
                // 引线：从锚点那一圈的外沿连到牌子上最近的一点；牌子就在锚点旁边时不画。
                if (!leader) continue;
                const nx = Math.max(bestLeft, Math.min(bestLeft + w, x)),
                    ny = Math.max(bestTop, Math.min(bestTop + h, y)),
                    len = Math.hypot(nx - x, ny - y);
                const show = alpha > 0.01 && len > gap + 20;
                leader.line.visible = leader.dot.visible = show;
                if (show) {
                    const ux = (nx - x) / len,
                        uy = (ny - y) / len,
                        sx = x + ux * gap,
                        sy = y + uy * gap;
                    leader.line.position.set(sx, sy);
                    leader.line.width = len - gap;
                    leader.line.height = 1;
                    leader.line.rotation = Math.atan2(uy, ux);
                    leader.line.tint = th.fg2;
                    leader.line.alpha = alpha * 0.7;
                    leader.dot.position.set(sx, sy);
                    leader.dot.width = leader.dot.height = 4;
                    leader.dot.tint = th.fg2;
                    leader.dot.alpha = alpha * 0.85;
                }
            }
        for (let a = order; a < leaders.length; a++) {
            leaders[a]!.line.visible = leaders[a]!.dot.visible = false;
        }
    };
    const nextPlate = () => plates[plateUsed++] ?? null;

    // ---------- 基本画法 ----------
    const ring = (x: number, y: number, radius: number, width: number, color: number, alpha: number, start = 0, length = 1, glow = 0, dashes = 0, fill = 0) => {
        const q = nextFx();
        if (!q || radius <= 0 || alpha <= 0.005) {
            if (q) dropFx();
            return;
        }
        const half = radius + width + glow + 2;
        q.set(FxMode.Ring, x, y, half, half);
        q.a[0] = radius;
        q.a[1] = width;
        q.a[2] = start;
        q.a[3] = length;
        q.b[0] = glow;
        q.b[1] = dashes;
        q.b[2] = fill;
        q.tint(color, alpha);
    };
    const rectGlow = (x0: number, y0: number, x1: number, y1: number, width: number, glow: number, color: number, alpha: number) => {
        const q = nextFx();
        if (!q || alpha <= 0.005) {
            if (q) dropFx();
            return;
        }
        const hw = (x1 - x0) / 2,
            hh = (y1 - y0) / 2,
            pad = width + glow + 2;
        q.set(FxMode.RectGlow, (x0 + x1) / 2, (y0 + y1) / 2, hw + pad, hh + pad);
        q.a[0] = hw;
        q.a[1] = hh;
        q.a[2] = width;
        q.a[3] = glow;
        q.tint(color, alpha);
    };
    /** 一层半透明的颜色铺满矩形（交火、警报的区块）。 */
    const wash = (x0: number, y0: number, x1: number, y1: number, color: number, alpha: number) => {
        const s = panels[panelUsed++];
        if (!s) return;
        s.visible = true;
        s.rotation = 0;
        s.tint = color;
        s.alpha = alpha;
        s.position.set(x0, y0);
        s.width = x1 - x0;
        s.height = y1 - y0;
    };
    const blockRect = (id: string) => {
        if (!canvas.rectOf(id, rect)) return false;
        canvas.worldToScreen(rect[0]!, rect[3]!, point);
        canvas.worldToScreen(rect[2]!, rect[1]!, point2);
        return true;
    };
    const check = (x: number, y: number, size: number, amount: number, color: number, alpha: number) => {
        const q = nextFx();
        if (!q) return;
        q.set(FxMode.Check, x, y, size, size);
        q.a[0] = amount;
        q.a[1] = 2;
        q.tint(color, alpha);
    };
    const wedge = (x: number, y: number, angle: number, halfAngle: number, radius: number, color: number, alpha: number, fill: number) => {
        const q = nextFx();
        if (!q) return;
        const half = radius + 3;
        q.set(FxMode.Wedge, x, y, half, half);
        q.a[0] = ((angle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
        q.a[1] = halfAngle;
        q.a[2] = radius;
        q.a[3] = 1.5;
        q.b[0] = fill;
        q.tint(color, alpha);
    };
    const dash = (ax: number, ay: number, bx: number, by: number, color: number, alpha: number, phase: number, width = 1) => {
        const len = Math.hypot(bx - ax, by - ay);
        if (len < 2) return;
        const q = nextFx();
        if (!q) return;
        q.set(FxMode.Dash, (ax + bx) / 2, (ay + by) / 2, len / 2, width + 2, Math.atan2(by - ay, bx - ax));
        q.a[0] = 6;
        q.a[1] = 5;
        q.a[2] = phase;
        q.a[3] = width;
        q.tint(color, alpha);
    };
    const chevron = (x: number, y: number, angle: number, size: number, color: number, alpha: number) => {
        const s = nextSprite(glyphTexture('plan-chevron'));
        if (!s) return;
        s.position.set(x, y);
        s.width = s.height = size;
        s.rotation = angle - Math.PI / 2;
        s.tint = color;
        s.alpha = alpha;
    };
    /** 压在队员上面的一张图（texture 为空时是一根细条：width × height，按 rotation 转）。 */
    const topSprite = (texture: Texture, x: number, y: number, color: number, alpha: number) => {
        const s = topSprites[topSpriteUsed++];
        if (!s) return null;
        if (s.texture !== texture) s.texture = texture;
        s.visible = true;
        s.anchor.set(0.5);
        s.scale.set(1);
        s.rotation = 0;
        s.position.set(x, y);
        s.tint = color;
        s.alpha = alpha;
        return s;
    };
    const glyph = (name: string, x: number, y: number, size: number, color: number, alpha: number) => {
        const s = nextSprite(glyphTexture(name));
        if (!s) return null;
        s.position.set(x, y);
        s.width = s.height = size;
        s.tint = color;
        s.alpha = alpha;
        return s;
    };
    /** 曳光线：从 (x, y) 朝 angle 方向，离点 offset 开始，长 length。 */
    const tracer = (x: number, y: number, angle: number, length: number, offset: number, color: number, alpha: number, width = 1.5) => {
        const s = nextSprite(white);
        if (!s) return;
        s.anchor.set(0, 0.5);
        s.width = length;
        s.height = width;
        s.position.set(x + Math.sin(angle) * offset, y - Math.cos(angle) * offset);
        s.rotation = angle - Math.PI / 2;
        s.tint = color;
        s.alpha = alpha;
    };
    const fadeWindow = (u: number, dur: number) =>
        reduced ? (u >= 0 && u <= dur ? 1 : 0) : Math.min(progress(u, 0, MOTION.settle), 1 - progress(u, dur, MOTION.settle));

    // ---------- 动作（motion.md 第 3 节） ----------
    const drawEvent = (event: PlanEvent, index: number, now: number) => {
        const u = now - event.t,
            k = clamp01(u / Math.max(0.001, event.dur)),
            th = theme();
        switch (event.kind) {
            case 'entry': {
                // M1 电梯落地
                toScreen(event.at, point);
                const size = px(reduced ? 6 : 7 - 4 * easeStandard(progress(u, 0, MOTION.door))) * 2;
                const a = reduced ? (u <= event.dur ? 1 : 0) : 1 - progress(u, event.dur, MOTION.settle);
                rectGlow(point.x - size / 2, point.y - size / 2, point.x + size / 2, point.y + size / 2, 1.5, 0, th.fg1, a);
                for (let p = 0; p < 4; p++)
                    playerAlpha[p] = Math.min(playerAlpha[p]!, reduced ? 1 : progress(u, MOTION.door * 0.5 + p * MOTION.beat * 0.5, MOTION.settle));
                break;
            }
            case 'door': {
                // M10 开门 / 解锁 / 上锁；M11 血门
                if (!canvas.rectOf(event.ref, rect)) break;
                canvas.worldToScreen(rect[0]!, rect[3]!, point);
                canvas.worldToScreen(rect[2]!, rect[1]!, point2);
                const cx = (point.x + point2.x) / 2,
                    cy = (point.y + point2.y) / 2,
                    w = point2.x - point.x,
                    h = point2.y - point.y;
                if (event.change === 'open') {
                    const blood = event.style === 'blood',
                        span = blood ? MOTION.door / 2 : MOTION.door;
                    const e = reduced ? 1 : easeStandard(progress(u, 0, span));
                    const color = blood ? th.danger : th.family.map;
                    if (e < 1) {
                        // 门板从中间分开，向两侧收起（垂直于通行方向）。
                        const alongX = w >= h,
                            a = panels[panelUsed++],
                            b = panels[panelUsed++];
                        if (a && b) {
                            a.visible = b.visible = true;
                            a.tint = b.tint = color;
                            a.alpha = b.alpha = 1;
                            if (alongX) {
                                const half = (w / 2) * (1 - e);
                                a.position.set(point.x, point.y);
                                a.width = half;
                                a.height = h;
                                b.position.set(point2.x - half, point.y);
                                b.width = half;
                                b.height = h;
                            } else {
                                const half = (h / 2) * (1 - e);
                                a.position.set(point.x, point.y);
                                a.width = w;
                                a.height = half;
                                b.position.set(point.x, point2.y - half);
                                b.width = w;
                                b.height = half;
                            }
                        }
                    }
                    // 开门的一下：门口一圈扩散的光，血门是红色并且更大。
                    const pulse = reduced ? 0 : progress(u, 0, blood ? 0.5 : 0.6);
                    if (pulse > 0 && pulse < 1)
                        ring(cx, cy, Math.max(w, h) * 0.5 + px(blood ? 6 : 3) * easeStandard(pulse), blood ? 2 : 1.5, color, (1 - pulse) * 0.9);
                } else {
                    const a = reduced
                        ? u <= MOTION.settle
                            ? 1
                            : 0
                        : event.change === 'unlock'
                          ? 1 - progress(u, MOTION.settle, MOTION.settle)
                          : Math.min(1, progress(u, 0, MOTION.settle));
                    const lift =
                        event.change === 'unlock' ? -2 * easeStandard(progress(u, 0, MOTION.settle)) : -2 * (1 - easeStandard(progress(u, 0, MOTION.settle)));
                    if (a > 0 && !(event.change === 'lock' && u > event.dur + MOTION.settle))
                        glyph(event.change === 'unlock' ? 'LockOpen' : 'Lock', cx, cy - 14 + lift, 14, th.family.map, a);
                    if (event.source && u <= 0.4 + MOTION.settle) {
                        toScreen(event.source, point2);
                        const v = reduced ? 1 : easeStandard(progress(u, 0, 0.4));
                        dash(
                            point2.x,
                            point2.y,
                            point2.x + (cx - point2.x) * v,
                            point2.y + (cy - point2.y) * v,
                            th.family.map,
                            1 - progress(u, 0.4, MOTION.settle),
                            u * 30,
                            1.5
                        );
                    }
                }
                break;
            }
            case 'alarm': {
                // M13 警报 / 错误警报
                const fade = reduced ? (u <= event.dur ? 1 : 0) : Math.min(progress(u, 0, MOTION.settle), 1 - progress(u, event.dur, MOTION.door));
                if (fade <= 0) break;
                const phase = (u % MOTION.pulse) / MOTION.pulse,
                    wave = 0.5 - 0.5 * Math.cos(phase * Math.PI * 2);
                const intensity = reduced ? 1 : 0.35 + 0.65 * wave;
                for (const id of event.blocks) {
                    if (!blockRect(id)) continue;
                    wash(point.x, point.y, point2.x, point2.y, th.danger, fade * intensity * 0.1);
                    rectGlow(point.x, point.y, point2.x, point2.y, 2, reduced ? 0 : 8 * wave, th.danger, fade * intensity);
                    if (event.endless && !reduced) rectGlow(point.x - 3, point.y - 3, point2.x + 3, point2.y + 3, 1, 0, th.danger, fade * (1 - wave) * 0.6);
                }
                const waveNumber = Math.min(event.waves, Math.floor(k * event.waves) + 1);
                const key = index * 4096 + (event.endless ? 4095 : waveNumber);
                if (stale(corner, key)) {
                    const label = event.endless
                        ? translate('planCanvas.alarmEndless')
                        : event.level
                          ? translate('planCanvas.alarm', {class: event.level, wave: waveNumber, waves: event.waves})
                          : translate('planCanvas.alarmPlain', {wave: waveNumber, waves: event.waves});
                    plateText(corner, key, [label], false);
                    corner.rows[0]!.tint = th.danger;
                }
                // 右上角：区卡片的标题都在左上，放右边不压区名。
                corner.root.position.set(Math.max(12, canvas.size.width - corner.width - 12), 12);
                corner.root.alpha = fade;
                corner.root.visible = true;
                cornerUsed = true;
                break;
            }
            case 'spawn': {
                // M15b 来怪方向
                const fade = fadeWindow(u, event.dur);
                if (fade <= 0) break;
                toScreen(event.at, point);
                toScreen(event.toward, point2);
                const angle = screenAngle(point2.x - point.x, point2.y - point.y),
                    dx = Math.sin(angle),
                    dy = -Math.cos(angle);
                const lit = Math.floor(u / 0.3) % 3;
                for (let i = 0; i < 3; i++) {
                    const d = Math.max(14, px(2)) * (i - 3);
                    chevron(point.x + dx * d, point.y + dy * d, angle, 18, th.danger, fade * (reduced ? 0.8 : i === lit ? 1 : 0.3));
                }
                break;
            }
            case 'scan': {
                // M14 扫描：圈的样子、个数与半径按原生扫描预设（一个大圈 / 几个小圈 / 很多很多个小圈）
                if (u > event.dur + MOTION.settle * 2) break;
                const appear = reduced ? 1 : easeStandard(progress(u, 0, MOTION.settle));
                const color = event.alarm ? th.danger : th.family.mechanism,
                    path = event.path,
                    many = event.points.length > 1;
                // 圈的屏幕大小按真实半径成比例（拉远时有下限），大圈、小圈一眼分得开。
                const scale = Math.max(canvas.zoom, SCAN_MIN_SCALE),
                    hold = event.hold ?? event.dur;
                // 几个 / 很多小圈：每个圈最多画到圈心最近距离的四成，圈与圈之间总留着空。
                const cap = many ? Math.max(3, (scanGap.get(event) ?? Infinity) * canvas.zoom * 0.4) : Infinity;
                let sx = 0,
                    sy = 0;
                for (let i = 0; i < event.points.length; i++) {
                    const at = event.points[i]!;
                    if (path && path.length > 1) {
                        const f = k * (path.length - 1),
                            s = Math.min(path.length - 2, Math.floor(f)),
                            r = f - s;
                        canvas.worldToScreen(path[s]![0] + (path[s + 1]![0] - path[s]![0]) * r, path[s]![1] + (path[s + 1]![1] - path[s]![1]) * r, point);
                    } else toScreen(at, point);
                    sx += point.x;
                    sy += point.y;
                    const doneAt = event.done?.[i] ?? event.t + event.dur,
                        fill = clamp01(1 - (doneAt - now) / Math.max(0.05, hold)),
                        finished = now >= doneAt;
                    const after = finished ? progress(now, doneAt, MOTION.settle) : 0;
                    if (after >= 1 && now > doneAt + MOTION.settle * 2) continue;
                    const radius = Math.min(cap, Math.max(many ? 5 : 4, event.radius * scale)) * (finished ? 1 - 0.5 * easeExit(after) : appear),
                        fade = finished ? 1 - after : 1;
                    // 还没人站进去的圈：细实线圈加淡填色；有人站着：圈内淡填色、扫过的光、进度弧；填满：打勾淡出。
                    const waiting = fill <= 0;
                    // 底下垫一圈舞台色：交火时区块整片泛红，红色的警报圈也照样看得清。
                    ring(point.x, point.y, radius, waiting ? 4.5 : 4, th.stage, 0.7 * fade);
                    ring(point.x, point.y, radius, waiting ? 2 : 1.5, color, (waiting ? 0.95 : 0.5) * fade, 0, 1, 0, 0, (waiting ? 0.16 : 0.1) * fade);
                    if (!waiting && !finished && !reduced && radius > 10) {
                        const q = nextFx();
                        if (q) {
                            const half = radius + 1;
                            q.set(FxMode.Sweep, point.x, point.y, half, half);
                            q.a[0] = (u * Math.PI * 1.5 + i) % (Math.PI * 2);
                            q.a[1] = radius;
                            q.tint(color, 0.3);
                        }
                    }
                    onTop = true;
                    if (!waiting) ring(point.x, point.y, radius, many ? 1.5 : 2, color, 0.85 * fade);
                    if (!waiting && !finished) {
                        const band = many ? 2.5 : 3.5,
                            gap = many ? 2.5 : 4;
                        if (!many) ring(point.x, point.y, radius + gap, 6.5, th.stage, 0.7, 0, fill);
                        ring(point.x, point.y, radius + gap, band, color, 1, 0, fill, reduced || many ? 0 : 4);
                    }
                    onTop = false;
                    if (!many) avoid(point.x, point.y, radius + 12);
                    if (finished)
                        check(
                            point.x,
                            point.y,
                            Math.max(6, Math.min(10, radius * 0.7)),
                            reduced ? 1 : clamp01(after * 1.4),
                            th.ok,
                            1 - progress(now, doneAt + MOTION.settle, MOTION.settle)
                        );
                }
                const segmented = !!event.of && event.of > 1,
                    percent = reduced && u < event.dur && !many;
                if (segmented || percent) {
                    const plate = nextPlate();
                    if (plate) {
                        const n = event.points.length,
                            cx = sx / n,
                            cy = sy / n;
                        const value = percent ? Math.round(k * 100) : 1000 + (event.segment ?? 1),
                            key = index * 4096 + value;
                        if (stale(plate, key))
                            plateText(
                                plate,
                                key,
                                [
                                    percent
                                        ? translate('planCanvas.percent', {value})
                                        : translate('planCanvas.segment', {segment: event.segment ?? 1, of: event.of})
                                ],
                                false
                            );
                        placePlate(
                            plate,
                            cx,
                            cy,
                            u > event.dur ? 1 - progress(u, event.dur, MOTION.settle) : 1,
                            true,
                            many ? 28 : Math.max(8, event.radius * scale) + 12,
                            true
                        );
                    }
                }
                break;
            }
            case 'search': {
                // M7 搜物资
                if (u > event.dur + MOTION.settle * 2) break;
                for (const player of event.players) {
                    const i = player - 1;
                    if (i < 0 || i >= samples.length) continue;
                    const fade = fadeWindow(u, event.dur) * (player === event.finder || u < event.dur ? 1 : 0);
                    const sweep = reduced ? 0 : Math.sin(((u + i * 0.4) / 1.6) * Math.PI * 2) * 35 * RAD;
                    const base = Number.isFinite(samples[i]!.facing) ? samples[i]!.facing * RAD : Math.atan2(samples[i]!.dirX, samples[i]!.dirZ);
                    if (fade > 0 && u < event.dur) wedge(screenX[i]!, screenY[i]!, base + sweep, 45 * RAD, 24, th.player[i] ?? th.fg2, fade, 0.18);
                }
                if (event.finder && u >= event.dur - MOTION.settle) {
                    const i = event.finder - 1,
                        v = progress(u, event.dur - MOTION.settle, MOTION.settle * 2);
                    if (v > 0 && v < 1) ring(screenX[i]!, screenY[i]!, 3 + 10 * easeStandard(v), 1.5, th.family.weapon, 1 - v);
                }
                break;
            }
            case 'collect': {
                // M6b 拾取资源
                if (u > event.dur + MOTION.settle * 2) break;
                for (let order = 0; order < event.players.length; order++) {
                    const i = event.players[order]! - 1,
                        start = (event.dur * (order + 1)) / (event.players.length + 1),
                        v = progress(u, start, MOTION.settle * 2);
                    if (v > 0 && v < 1) glyph('plan-plus-tick', screenX[i]!, screenY[i]! - 10 - 6 * easeStandard(v), 9, th.family.weapon, 1 - easeExit(v));
                }
                break;
            }
            case 'supply': {
                // M6a 路过资源
                const blink = reduced ? (u < MOTION.beat * 4 ? 1 : 0) : Math.floor(u / MOTION.beat) % 2 === 0 && u < MOTION.beat * 4 ? 1 : 0;
                if (blink) {
                    toScreen(event.at, point);
                    ring(point.x, point.y, 9, 1.5, th.family.weapon, 1);
                }
                break;
            }
            case 'spot': {
                // 发现：区里还活着的敌人各亮一圈
                const v = progress(u, 0, 0.5);
                if (v <= 0 || v >= 1 || reduced) break;
                if (!canvas.rectOf(event.block, rect)) break;
                for (let e = 0; e < packed.enemies.length; e++) {
                    const enemy = packed.enemies[e]!;
                    if (now < enemy.appear || now >= enemy.death) continue;
                    sampleEnemy(enemy, now, point2);
                    if (point2.x < rect[0]! || point2.x > rect[2]! || point2.y < rect[1]! || point2.y > rect[3]!) continue;
                    canvas.worldToScreen(point2.x, point2.y, point);
                    ring(point.x, point.y, 4 + 12 * easeStandard(v), 1.5, th.danger, (1 - v) * 0.9);
                }
                break;
            }
            case 'boss': {
                // 强敌战：区块暗红内发光呼吸，登场与击杀各一次冲击波
                const enemy = bossOf[index];
                const end = enemy ? enemy.death : event.t + event.dur,
                    fade = reduced ? (now < end ? 1 : 0) : Math.min(progress(u, 0, 0.4), 1 - progress(now, end, 0.6));
                if (fade > 0 && blockRect(event.block)) {
                    const breath = reduced ? 1 : 0.55 + 0.45 * (0.5 - 0.5 * Math.cos((u / 1.1) * Math.PI * 2));
                    rectGlow(point.x + 6, point.y + 6, point2.x - 6, point2.y - 6, 2, 10, th.danger, fade * breath * 0.8);
                }
                toScreen(event.at, point);
                const intro = progress(u, 0, 0.7);
                if (!reduced && intro > 0 && intro < 1) ring(point.x, point.y, px(4) + px(18) * easeStandard(intro), 3, th.danger, 1 - intro);
                if (enemy && !reduced) {
                    const out = progress(now, enemy.death, 0.7);
                    if (out > 0 && out < 1) {
                        ring(point.x, point.y, px(3) + px(24) * easeStandard(out), 3, th.danger, 1 - out);
                        ring(point.x, point.y, px(2) + px(12) * easeStandard(out), 1.5, th.fg1, 1 - out);
                    }
                }
                break;
            }
            case 'fight': {
                // 交火：区块铺一层呼吸的红，红边发光，交火点上方一块「交火」牌
                const fade = fadeWindow(u, event.dur);
                if (fade <= 0) break;
                const wave = reduced ? 1 : 0.5 + 0.5 * Math.sin((u * Math.PI * 2) / MOTION.pulse);
                let blockTop = -Infinity;
                if (blockRect(event.block)) {
                    blockTop = Math.min(point.y, point2.y);
                    wash(point.x, point.y, point2.x, point2.y, th.danger, fade * (0.1 + 0.08 * wave));
                    rectGlow(point.x, point.y, point2.x, point2.y, 2, reduced ? 0 : 10 * wave, th.danger, fade * (0.6 + 0.4 * wave));
                }
                const plate = fightPlate ? null : nextPlate();
                fightPlate = true;
                // 牌子挂在交火点上：小队和扑来的敌人之间（子弹飞的那一段）的正中上方。
                if (plate) {
                    let sx = 0,
                        sy = 0,
                        sn = 0,
                        ex = 0,
                        ey = 0,
                        en = 0,
                        top = Infinity;
                    for (let i = 0; i < samples.length; i++)
                        if (playerAlpha[i]! > 0.01) {
                            sx += screenX[i]!;
                            sy += screenY[i]!;
                            sn++;
                            top = Math.min(top, screenY[i]! - playerLift[i]!);
                        }
                    for (const enemy of packed.enemies) {
                        if ((enemy.kind !== ENEMY.runner && enemy.kind !== ENEMY.charger) || now < enemy.appear || now >= enemy.death) continue;
                        sampleEnemy(enemy, now, point2);
                        canvas.worldToScreen(point2.x, point2.y, point2);
                        ex += point2.x;
                        ey += point2.y;
                        en++;
                    }
                    toScreen(event.at, point);
                    // 敌人还没冲到画面里时，牌子挂在小队头顶，不压住队员编号。
                    const ax = sn ? sx / sn : point.x,
                        ay = sn ? sy / sn : point.y,
                        x = en ? (ax + ex / en) / 2 : ax,
                        y = en ? (ay + ey / en) / 2 : sn ? top - DOT_PX : ay;
                    if (stale(plate, index * 4096)) {
                        plateText(plate, index * 4096, [translate('planCanvas.fight')], false);
                        plate.rows[0]!.tint = th.danger;
                    }
                    // 不压住区块顶上的区名条。
                    placePlate(plate, x, Math.max(y - 8, blockTop + 44), fade);
                }
                break;
            }
            case 'setup': {
                // 布防（示意）：炮台、两颗雷、泡沫、标记依次落位
                const fade = reduced ? (u <= event.dur ? 1 : 0) : 1 - progress(u, event.dur, 0.3);
                if (fade <= 0) break;
                toScreen(event.at, point);
                toScreen(event.toward, point2);
                const angle = screenAngle(point2.x - point.x, point2.y - point.y),
                    dx = Math.sin(angle),
                    dy = -Math.cos(angle),
                    nx = -dy,
                    ny = dx,
                    unit = Math.max(15, px(2.2));
                const pop = (start: number) => (reduced ? 1 : easeStandard(progress(u, start, 0.25)));
                // 炮台：三角加朝向扇形。
                const sentry = pop(0);
                if (sentry > 0) {
                    const sx = point.x - nx * unit * 1.2,
                        sy = point.y - ny * unit * 1.2;
                    const s = glyph('plan-sentry', sx, sy, 30 * (0.6 + 0.4 * sentry), th.player[0]!, fade * sentry);
                    if (s) s.rotation = angle;
                    wedge(sx, sy, angle, 22 * RAD, Math.max(28, px(10)) * sentry, th.player[0]!, fade * 0.7, 0.12);
                }
                // 雷：门的方向上两颗。
                for (let m = 0; m < 2; m++) {
                    const v = pop(0.3 + m * 0.15);
                    if (v <= 0) continue;
                    const mx = point.x + dx * unit * 2.2 + nx * unit * (m ? 0.8 : -0.8),
                        my = point.y + dy * unit * 2.2 + ny * unit * (m ? 0.8 : -0.8);
                    glyph('plan-mine', mx, my, 26 * (0.6 + 0.4 * v), th.player[1]!, fade * v);
                }
                // 泡沫：来路上一道横向短墙。
                const foam = pop(0.7);
                if (foam > 0) {
                    const bar = panels[panelUsed++];
                    if (bar) {
                        const len = unit * 2.4 * foam;
                        bar.visible = true;
                        bar.tint = th.player[2]!;
                        bar.alpha = fade * 0.85;
                        bar.width = len;
                        bar.height = 7;
                        bar.rotation = Math.atan2(ny, nx);
                        bar.position.set(point.x + dx * unit * 3.4 - (nx * len) / 2 + ny * 2, point.y + dy * unit * 3.4 - (ny * len) / 2 - nx * 2);
                    }
                }
                // 标记：来路尽头一个跳动的小三角。
                const tag = pop(1);
                if (tag > 0) {
                    const bob = reduced ? 0 : Math.sin(u * 6) * 2;
                    glyph('plan-tag', point2.x, point2.y - 16 - bob, 20, th.player[3]!, fade * tag);
                }
                break;
            }
            case 'hold': {
                // M15 守点
                const fade = fadeWindow(u, event.dur);
                if (fade <= 0) break;
                toScreen(event.toward, point2);
                for (let i = 0; i < samples.length; i++) {
                    if (samples[i]!.pose === POSE.hidden) continue;
                    wedge(
                        screenX[i]!,
                        screenY[i]!,
                        screenAngle(point2.x - screenX[i]!, point2.y - screenY[i]!),
                        30 * RAD,
                        20,
                        th.player[i] ?? th.fg2,
                        fade * 0.9,
                        0.12
                    );
                }
                if (event.waves) {
                    const wave = Math.min(event.waves, Math.floor(k * event.waves) + 1),
                        plate = nextPlate();
                    if (plate) {
                        toScreen(event.at, point);
                        const key = index * 4096 + wave;
                        if (stale(plate, key)) {
                            plateText(plate, key, [translate('planCanvas.wave', {wave, waves: event.waves})], false);
                            plate.rows[0]!.tint = th.danger;
                        }
                        placePlate(plate, point.x, point.y - 24, fade);
                    }
                }
                break;
            }
            case 'terminal': {
                // M16 终端指令 / M16b 读日志
                if (u > event.dur + MOTION.settle) break;
                toScreen(event.at, point);
                const glow = reduced ? (u <= event.dur ? 1 : 0) : Math.min(1, progress(u, 0, MOTION.beat)) * (1 - progress(u, event.dur, MOTION.settle));
                ring(point.x, point.y, 12, 1.5, th.family.mechanism, glow, 0, 1, reduced ? 0 : 3 * (1 - progress(u, 0, MOTION.settle * 2)));
                avoid(point.x, point.y, 15);
                const plate = nextPlate();
                if (!plate) break;
                const rowCount = event.lines.length + (event.result ? 1 : 0);
                if (stale(plate, index * 4096)) plateText(plate, index * 4096, event.result ? [...event.lines, event.result] : event.lines, true);
                // 一个字一个字地出现：用遮罩块盖住还没打出来的部分，不换文字。
                const perChar = 0.028,
                    typed = reduced ? Infinity : u / perChar;
                let consumed = 0,
                    row = -1,
                    shown = 0;
                for (let r = 0; r < event.lines.length; r++) {
                    const n = event.lines[r]!.length;
                    if (typed < consumed + n) {
                        row = r;
                        shown = Math.max(0, typed - consumed);
                        break;
                    }
                    consumed += n + 6;
                }
                const text = plate.rows;
                for (let r = 0; r < text.length; r++) text[r]!.alpha = row < 0 || r <= row ? 1 : 0;
                if (event.result) text[rowCount - 1]!.alpha = row < 0 && u >= consumed * perChar ? 1 : 0;
                if (row >= 0) {
                    const target = text[row]!,
                        charW = target.width / Math.max(1, event.lines[row]!.length),
                        visible = Math.floor(shown);
                    plate.cover.visible = true;
                    plate.cover.position.set(target.x + charW * visible, target.y);
                    plate.cover.width = Math.max(0, target.width - charW * visible + 2);
                    plate.cover.height = 15;
                    plate.cursor.visible = Math.floor(u / 0.5) % 2 === 0;
                    plate.cursor.tint = th.fg1;
                    plate.cursor.position.set(target.x + charW * visible, target.y + 2);
                    plate.cursor.width = Math.max(4, charW * 0.7);
                    plate.cursor.height = 11;
                } else {
                    plate.cover.visible = false;
                    plate.cursor.visible = !reduced && u < event.dur && Math.floor(u / 0.5) % 2 === 0;
                    if (plate.cursor.visible) {
                        const last = text[rowCount - 1]!;
                        plate.cursor.position.set(last.x + last.width + 2, last.y + 2);
                    }
                }
                placePlate(
                    plate,
                    point.x,
                    point.y,
                    reduced ? (u <= event.dur ? 1 : 0) : Math.min(progress(u, 0, MOTION.settle), 1 - progress(u, event.dur, MOTION.settle)),
                    false,
                    15,
                    true
                );
                break;
            }
            case 'reactor': {
                // M17 反应堆
                const fade = fadeWindow(u, event.dur);
                if (fade <= 0) break;
                toScreen(event.at, point);
                const lit = event.shutdown ? event.of - (event.round - 1) - k : event.round - 1 + k;
                const q = nextFx();
                if (q) {
                    const r = 18;
                    q.set(FxMode.Ticks, point.x, point.y, r + 4, r + 4);
                    q.a[0] = r;
                    q.a[1] = 3;
                    q.a[2] = event.of;
                    q.a[3] = lit;
                    q.tint(th.family.mechanism, fade);
                }
                const flash = reduced ? 0 : 1 - progress(u, event.dur - MOTION.beat, MOTION.beat * 2);
                if (u >= event.dur - MOTION.beat && flash > 0) ring(point.x, point.y, 24, 1.5, th.family.mechanism, flash);
                const plate = nextPlate();
                if (plate) {
                    if (stale(plate, index * 4096)) plateText(plate, index * 4096, [translate('planCanvas.round', {round: event.round, of: event.of})], false);
                    placePlate(plate, point.x, point.y - 14, fade);
                }
                break;
            }
            case 'uplink': {
                // M18 上行链路
                const fade = fadeWindow(u, event.dur);
                if (fade <= 0) break;
                toScreen(event.from, point);
                toScreen(event.to, point2);
                const done = u > event.dur;
                dash(point.x, point.y, point2.x, point2.y, th.family.mechanism, fade, reduced || done ? 0 : u * 24, 1.5);
                if (!done && !reduced) {
                    const f = (u * 0.8) % 1;
                    glyph('plan-dot', point.x + (point2.x - point.x) * f, point.y + (point2.y - point.y) * f, 6, th.family.mechanism, fade);
                }
                if (event.of) {
                    const plate = nextPlate();
                    if (plate) {
                        const round = event.round ?? 1;
                        if (stale(plate, index * 4096)) plateText(plate, index * 4096, [translate('planCanvas.round', {round, of: event.of})], false);
                        placePlate(plate, (point.x + point2.x) / 2, (point.y + point2.y) / 2, fade);
                    }
                }
                break;
            }
            case 'alarm-off': {
                // M19 关警报
                const v = progress(u, 0, MOTION.door);
                if (v <= 0 || v >= 1 || reduced) break;
                toScreen(event.at, point);
                ring(point.x, point.y, px(event.radius) * easeStandard(v), 2, th.ok, 1 - v);
                break;
            }
            case 'insert': {
                // M12 插钥匙
                if (u > event.dur + 0.4 + MOTION.settle) break;
                toScreen(event.at, point);
                const fill = reduced ? 1 : progress(u, 0, Math.min(0.5, event.dur));
                ring(point.x, point.y, 11, 2, th.family.weapon, 1 - progress(u, event.dur + 0.4, MOTION.settle), 0, fill);
                if (event.target && u >= Math.min(0.5, event.dur)) {
                    toScreen(event.target, point2);
                    const v = reduced ? 1 : easeStandard(progress(u, Math.min(0.5, event.dur), 0.4));
                    if (v < 1) glyph('plan-dot', point.x + (point2.x - point.x) * v, point.y + (point2.y - point.y) * v, 5, th.family.map, 1);
                }
                break;
            }
            case 'deliver': {
                // M9 交付
                if (u < event.dur || u > event.dur + MOTION.settle * 2) break;
                toScreen(event.at, point);
                const v = progress(u, event.dur, MOTION.settle);
                ring(point.x, point.y, 11, 1.5, th.family.weapon, 1 - v);
                check(point.x, point.y, 8, reduced ? 1 : v, th.ok, 1 - progress(u, event.dur + MOTION.settle, MOTION.settle));
                break;
            }
            case 'warp': {
                // M20 传送
                const v = progress(u, 0, MOTION.door);
                if (v >= 1 && u > MOTION.door) break;
                toScreen(event.at, point);
                const radius = px(8) * (event.phase === 'out' ? easeStandard(v) : 1 - easeStandard(v));
                if (!reduced && radius > 1) ring(point.x, point.y, radius, 1.5, th.family.map, event.phase === 'out' ? 1 - v : v);
                for (let p = 0; p < 4; p++)
                    playerAlpha[p] = Math.min(
                        playerAlpha[p]!,
                        event.phase === 'out' ? 1 - progress(u, 0, MOTION.settle) : progress(u, MOTION.door * 0.5, MOTION.settle)
                    );
                break;
            }
            case 'wait': {
                // M20 闪回前等待
                const fade = fadeWindow(u, event.dur);
                if (fade <= 0) break;
                toScreen(event.at, point);
                ring(point.x, point.y, 16, 2, th.fg2, fade, 0, reduced ? 1 : 1 - k);
                const seconds = Math.max(0, Math.ceil(event.dur - u)),
                    plate = nextPlate();
                if (plate) {
                    const key = index * 4096 + seconds;
                    if (stale(plate, key)) plateText(plate, key, [translate('planCanvas.seconds', {seconds})], true);
                    placePlate(plate, point.x, point.y - 16, fade);
                }
                break;
            }
            case 'extract': {
                // M21 撤离
                if (u > event.dur + MOTION.settle * 2 + MOTION.beat * 4) break;
                toScreen(event.at, point);
                const radius = Math.max(12, px(event.radius)) * (reduced ? 1 : easeStandard(progress(u, 0, MOTION.settle)));
                const fillEnd = Math.max(0.1, event.dur - 0.6),
                    done = u > fillEnd;
                ring(point.x, point.y, radius, 1.5, th.ok, 0.6, 0, 1, 0, 0, 0.08);
                if (!done) ring(point.x, point.y, radius + 3, 2.5, th.ok, 1, 0, clamp01(u / fillEnd));
                else check(point.x, point.y, 10, reduced ? 1 : progress(u, fillEnd, MOTION.settle), th.ok, 1);
                for (let p = 0; p < 4; p++) {
                    const v = reduced ? (u >= event.dur ? 1 : 0) : progress(u, fillEnd + p * MOTION.beat, MOTION.settle);
                    playerAlpha[p] = Math.min(playerAlpha[p]!, 1 - v);
                    playerLift[p] = Math.max(playerLift[p]!, 4 * easeStandard(v));
                }
                break;
            }
        }
    };
    /** 同一时刻只挂一块「交火」牌：几处同时交火时牌子都挂在小队头上，挂两块只是重复。 */
    let cornerUsed = false,
        fightPlate = false,
        namePlates = 0;
    const nameX = new Float64Array(16),
        nameY = new Float64Array(16);

    // ---------- 敌人 ----------
    /** 解决敌人的人：锤子先蓄力再前冲挥击，开枪是几发曳光。写进队员的前冲偏移，并画出手效果。 */
    const drawAttack = (enemy: PackedEnemy, e: number, now: number) => {
        const i = enemy.by;
        if (i < 0 || i >= samples.length || playerAlpha[i]! <= 0.01) return;
        const u = now - enemy.death,
            th = theme(),
            color = th.player[i] ?? th.fg2;
        const ex = enemyX[e]!,
            ey = enemyY[e]!,
            ax = screenX[i]!,
            ay = screenY[i]!,
            angle = screenAngle(ex - ax, ey - ay),
            dist = Math.hypot(ex - ax, ey - ay);
        if (enemy.melee) {
            if (u < -0.55 || u > 0.3) return;
            // 蓄力：队员周围一圈收紧的环。
            if (u < -0.15 && !reduced) {
                const v = progress(u, -0.55, 0.4);
                ring(ax, ay, 20 - 10 * easeStandard(v), 2, color, 0.4 + 0.6 * v);
            }
            // 前冲挥击：贴近敌人再退回，一道扇形挥过。
            // 前冲到贴着敌人（两个点刚好碰上，不叠在一起），砸完退回。
            const lunge = u < 0 ? easeStandard(progress(u, -0.15, 0.15)) : 1 - easeStandard(progress(u, 0, 0.25)),
                reach = Math.max(0, dist - 20) * lunge * (reduced ? 0 : 1);
            lungeX[i] = Math.sin(angle) * reach;
            lungeY[i] = -Math.cos(angle) * reach;
            if (u > -0.1 && u < 0.12 && !reduced) {
                const sweep = progress(u, -0.1, 0.18);
                wedge(ax + lungeX[i]!, ay + lungeY[i]!, angle - 50 * RAD + 100 * RAD * sweep, 35 * RAD, 24, color, 1 - sweep * 0.6, 0.45);
            }
            // 锤子：压在队员和敌人上面，握在敌人右侧，锤头从朝上抡到朝左正砸在敌人身上；砸中那一下放大一拍。减少动态时静止停在砸中的样子。
            if (u > -0.32 && u < 0.3) {
                const swing = reduced ? 1 : easeStandard(progress(u, -0.32, 0.32)),
                    fade = u < 0.12 ? 1 : 1 - progress(u, 0.12, 0.18);
                const punch = reduced ? 1 : 1 + 0.3 * Math.max(0, 1 - Math.abs(u) / 0.08),
                    size = 30 * punch,
                    hx = ex + 17,
                    hy = ey - 2;
                const back = topSprite(dotTexture, hx, hy, th.stage, fade * 0.85);
                if (back) back.width = back.height = size * 0.95;
                const s = topSprite(glyphTexture('Hammer'), hx, hy, th.fg1, fade);
                if (s) {
                    s.width = s.height = size;
                    s.rotation = -0.67 - 1.57 * swing;
                }
            }
            // 砸中：白光一闪、八道火星四散、一圈队员色的冲击波，都压在最上面。
            if (u >= 0 && u < 0.3 && !reduced) {
                const v = progress(u, 0, 0.3),
                    out = easeStandard(v);
                const flash = topSprite(dotTexture, ex, ey, th.dark ? th.fg1 : color, 1 - v);
                if (flash) flash.width = flash.height = 26 * (1 - v) + 8;
                onTop = true;
                ring(ex, ey, 10 + 26 * out, 4 * (1 - v) + 1, color, 1 - v, 0, 1, 6 * (1 - v));
                onTop = false;
                for (let k = 0; k < 8; k++) {
                    const a = (k * Math.PI) / 4 + 0.2,
                        d = 9 + 22 * out,
                        s = topSprite(white, ex + Math.sin(a) * d, ey - Math.cos(a) * d, k % 2 ? th.fg1 : color, 1 - v);
                    if (s) {
                        s.width = 10 * (1 - v) + 3;
                        s.height = 2.5;
                        s.rotation = a - Math.PI / 2;
                    }
                }
            }
        } else {
            // 够不着的不开枪（编译器保证击杀时射手在射程内，这里只是不画穿过几个区的枪线）。
            if (u < -0.6 || u > AFTERGLOW || dist > px(SHOT_RANGE)) return;
            // 四发，0.14 s 一发：枪口一团亮火、粗曳光飞过去；每发留下一道 0.28 s 的曳光残影和一圈命中闪光，
            // 所以开火的这 0.8 s 里任何一帧都看得出正在交火。
            for (let s = 0; s < 4; s++) {
                const at = -0.56 + s * 0.14,
                    v = u - at;
                if (v < 0 || v > AFTERGLOW) continue;
                if (v < 0.035) {
                    glyph('plan-dot', ax + Math.sin(angle) * 11, ay - Math.cos(angle) * 11, 10, th.fg1, 1);
                    wedge(ax, ay, angle, 14 * RAD, 22, color, 0.9, 0.5);
                }
                if (v < 0.07) tracer(ax, ay, angle, Math.min(22, dist * 0.5), 9 + (dist - 18) * (v / 0.07), color, 1, 2.5);
                shotTrace(ax, ay, ex, ey, v, color);
            }
        }
    };
    /** 一发子弹留下的痕迹（v 是开枪后过了多久）：从枪口到目标的一道淡出曳光残影，打中后目标身上一圈扩开的白色闪光。 */
    const shotTrace = (ax: number, ay: number, ex: number, ey: number, v: number, color: number) => {
        const th = theme(),
            dist = Math.hypot(ex - ax, ey - ay);
        if (dist < 12) return;
        const angle = screenAngle(ex - ax, ey - ay),
            fade = reduced ? 0.6 : 1 - clamp01((v - 0.05) / (AFTERGLOW - 0.05));
        if (fade <= 0) return;
        tracer(ax, ay, angle, dist - 18, 11, color, 0.6 * fade, 2);
        const hit = reduced ? 1 : clamp01((v - 0.035) / (AFTERGLOW - 0.035));
        if (v >= 0.035 || reduced) {
            ring(ex, ey, 6 + 10 * easeStandard(hit), 2.5, th.fg1, (reduced ? 0.7 : 1 - hit) * 0.95, 0, 1, reduced ? 0 : 5);
            if (!reduced && v < 0.12) glyph('plan-dot', ex, ey, 12 * (1 - hit), th.fg1, 1);
        }
    };
    /**
     * 交火中的压制射击：每名在场队员按自己的节奏朝这一段交火要解决的敌人（engagedIn）里最近的、在射程内的那只开火，
     * 每发都留残影，交火的整段时间里每帧都有子弹在飞。别的区里活着的敌人、这一段不死的敌人一律不打；交火结束就停。
     */
    const drawFightFire = (now: number) => {
        const range = px(SHOT_RANGE);
        for (let index = 0; index < packed.events.length; index++) {
            const event = packed.events[index]!;
            if (event.kind !== 'fight' || now < event.t || now > event.t + event.dur) continue;
            const targets = fightTargets[index]!;
            if (!targets.length) continue;
            for (let i = 0; i < samples.length; i++) {
                if (playerAlpha[i]! <= 0.01) continue;
                const ax = screenX[i]!,
                    ay = screenY[i]!;
                let target = -1,
                    best = Infinity;
                for (const e of targets) {
                    const enemy = packed.enemies[e]!;
                    if (now < enemy.appear || now >= enemy.death) continue;
                    // 尖叫中的触手无敌：这时不朝它开枪，先打它招来的那波。
                    const screams = enemy.enemy.screams;
                    let screaming = false;
                    if (screams)
                        for (let s = 0; s < screams.length; s++) {
                            const row = screams[s]!;
                            if (now >= row[0] && now < row[0] + row[1]) screaming = true;
                        }
                    if (screaming) continue;
                    const d = Math.hypot(enemyX[e]! - ax, enemyY[e]! - ay);
                    if (d > range) continue;
                    // 先打扑向自己的那几只（由自己解决的），没有再打最近的。
                    const score = d + (enemy.by === i ? 0 : 1e4);
                    if (score < best) {
                        best = score;
                        target = e;
                    }
                }
                if (target < 0) continue;
                const period = 0.2 + 0.1 * hash01(i, 7),
                    offset = hash01(7, i) * period,
                    v = (now - event.t + offset) % period;
                const color = theme().player[i] ?? theme().fg2,
                    angle = screenAngle(enemyX[target]! - ax, enemyY[target]! - ay);
                if (!reduced && v < 0.035) {
                    glyph('plan-dot', ax + Math.sin(angle) * 11, ay - Math.cos(angle) * 11, 9, theme().fg1, 1);
                    wedge(ax, ay, angle, 12 * RAD, 20, color, 0.85, 0.45);
                }
                shotTrace(ax, ay, enemyX[target]!, enemyY[target]!, v, color);
            }
        }
    };
    /**
     * 触手（Scout）：没有视觉，靠伸触手感知。
     * 伸触手：身边一圈淡淡的脉冲扩散到触手半径，停一会儿再收回（不画放射线）；收回时才能下手。
     * 尖叫（被碰到）：蓝白强光、头顶无敌盾、一圈圈冲击波；招来的那波敌人是脚本里的 runner。
     */
    const drawScout = (source: PlanScriptEnemy, x: number, y: number, base: number, now: number, body: Sprite) => {
        const th = theme();
        for (const [at, dur] of source.feelers ?? []) {
            if (now < at || now > at + dur) continue;
            const reach = Math.max(base * 1.6, px(source.feelerReach ?? 5));
            const out = reduced ? 1 : Math.min(easeStandard(progress(now, at, 0.4)), 1 - easeStandard(progress(now, at + dur - 0.4, 0.4)));
            const r = base / 2 + (reach - base / 2) * out;
            ring(x, y, r, 1.5, th.danger, 0.5 * out, 0, 1, 0, 0, (th.dark ? 0.1 : 0.12) * out);
            // 伸出去的过程中再往外荡两道细波纹，看得出是一下一下在探。
            if (!reduced)
                for (let k = 0; k < 2; k++) {
                    const v = ((now - at) / 0.9 + k * 0.5) % 1;
                    ring(x, y, base / 2 + (r - base / 2) * v, 1.2, th.danger, 0.32 * (1 - v) * out);
                }
            break;
        }
        for (const [at, dur] of source.screams ?? []) {
            if (now < at || now > at + dur) continue;
            // 蓝白强光（游戏里触手尖叫就是这种电光蓝）：主题的 info 色偏灰，这里用专门的亮蓝。深色主题偏白，浅色主题更饱和（浅底上白光看不见）。
            const flare = th.dark ? SCREAM_DARK : SCREAM_LIGHT,
                core = th.dark ? 0xffffff : mix(SCREAM_LIGHT, 0xffffff, 0.6),
                fade = 1 - progress(now, at + dur - 0.25, 0.25);
            // 开头最亮，之后随尖叫一跳一跳；怪本身放大、染成蓝白，外面一团光晕。
            const burst = reduced ? 0.75 : 0.6 + 0.4 * Math.max(1 - progress(now, at, 0.3), 0.5 + 0.5 * Math.sin((now - at) * 16));
            ring(x, y, base * 0.85, base * 0.3, flare, burst * fade, 0, 1, base * 1.6, 0, 0.6 * burst * fade);
            body.width = body.height = base * (1.15 + 0.15 * burst);
            body.tint = core;
            // 冲击波：三圈蓝色的波一圈圈往外推，范围收在怪身边，不盖住整个区。
            const wave = Math.max(base * 2.6, px(6));
            if (reduced) ring(x, y, base * 0.85 + wave * 0.6, 3, flare, 0.7 * fade);
            else
                for (let k = 0; k < 3; k++) {
                    const v = ((now - at) / 0.8 + k / 3) % 1;
                    ring(x, y, base * 0.85 + wave * easeStandard(v), 3.5 * (1 - v) + 1, flare, 0.95 * (1 - v) * fade, 0, 1, 4 * (1 - v));
                }
            // 头顶无敌盾：尖叫期间打不动。
            const pop = reduced ? 1 : easeStandard(progress(now, at, 0.2)),
                mark = nextSprite(immuneTexture);
            if (mark) {
                mark.position.set(x, y - base * 0.85 - 16 - (reduced ? 0 : Math.abs(Math.sin((now - at) * 6)) * 2));
                mark.width = mark.height = 24 * pop;
                mark.tint = flare;
                mark.alpha = fade;
            }
            break;
        }
    };
    const drawEnemies = (now: number) => {
        const th = theme();
        for (let e = 0; e < packed.enemies.length; e++) {
            const enemy = packed.enemies[e]!,
                view = enemyViews[e]!;
            const alive = now >= enemy.appear && now < enemy.death,
                dying = now >= enemy.death && now < enemy.death + 0.45;
            view.half.visible = false;
            if (!alive && !dying) {
                view.body.visible = false;
                for (const s of view.bar) s.visible = false;
                if (view.name) view.name.visible = false;
                if (view.plate) view.plate.visible = false;
                continue;
            }
            sampleEnemy(enemy, now, point, reduced);
            canvas.worldToScreen(point.x, point.y, point);
            enemyX[e] = point.x;
            enemyY[e] = point.y;
            const x = point.x,
                y = point.y,
                kind = enemy.kind;
            // 屏幕上有个下限，镜头拉近时按米放大（睡眠群约 1.2 m 一个圈）。
            const base =
                kind === ENEMY.boss
                    ? clampPx(40, px(4.5), 70)
                    : kind === ENEMY.sleeper
                      ? clampPx(16, px(1.7), 28)
                      : kind === ENEMY.scout
                        ? clampPx(16, px(1.6), 24)
                        : clampPx(18, px(1.5), 24);
            // 冲过来的敌人：身后一道短红尾，看得出往哪冲、冲多快。
            if (alive && !reduced && (kind === ENEMY.runner || kind === ENEMY.charger) && enemy.count > 1) {
                sampleEnemy(enemy, now - 0.15, point2);
                canvas.worldToScreen(point2.x, point2.y, point2);
                const dx = x - point2.x,
                    dy = y - point2.y,
                    len = Math.hypot(dx, dy);
                if (len > 2) tracer(point2.x, point2.y, screenAngle(dx, dy), len, 0, th.danger, 0.55, 4);
            }
            // 开局就在的敌人不做出场动画（拖到 0 秒也看得见）；中途涌来的才弹出。
            const appear = reduced || enemy.appear <= 0 ? 1 : easeStandard(progress(now, enemy.appear, 0.25));
            const body = view.body;
            body.visible = true;
            body.position.set(x, y);
            body.rotation = 0;
            // 实心的敌人垫一圈底色描边，挤在一起时也数得清。
            if (alive && kind !== ENEMY.sleeper && kind !== ENEMY.boss) ring(x, y, (base * appear) / 2 + 1, 2.5, th.stage, 0.9);
            if (alive) {
                // 睡眠群慢慢呼吸；冲来的敌人带一点抖动。
                // 睡眠群的圈：呼吸只在 0.8–1 之间（太淡在浅色地面上看不见），圈里垫一层淡红底，远看是一个个实在的目标。
                const breathe = kind === ENEMY.sleeper && !reduced ? 0.9 + 0.1 * Math.sin(now * 1.6 + e) : 1;
                body.width = body.height = base * appear;
                body.tint = th.danger;
                body.alpha = breathe;
                if (kind === ENEMY.sleeper) {
                    const fill = nextSprite(dotTexture);
                    if (fill) {
                        fill.position.set(x, y);
                        fill.width = fill.height = base * appear * 0.66;
                        fill.tint = th.danger;
                        fill.alpha = (th.dark ? 0.22 : 0.3) * breathe;
                    }
                }
                if (kind === ENEMY.boss && !reduced) body.rotation = Math.sin(now * 2) * 0.08;
            } else {
                // 倒下：先闪白，锤杀裂成两半飞开，枪杀压扁淡出；一圈小冲击。
                const v = progress(now, enemy.death, 0.45),
                    flash = now - enemy.death < 0.07;
                body.tint = flash ? th.fg1 : th.danger;
                if (enemy.melee && kind !== ENEMY.boss) {
                    const split = easeStandard(v) * base * 0.9,
                        a = enemy.by >= 0 ? screenAngle(x - screenX[enemy.by]!, y - screenY[enemy.by]!) : 0,
                        nx = Math.cos(a),
                        ny = Math.sin(a);
                    body.width = body.height = base * 0.7;
                    body.alpha = 1 - v;
                    body.position.set(x + nx * split, y + ny * split);
                    const half = view.half;
                    half.visible = true;
                    half.texture = body.texture;
                    half.tint = body.tint;
                    half.width = half.height = base * 0.7;
                    half.alpha = 1 - v;
                    half.position.set(x - nx * split, y - ny * split);
                } else {
                    body.width = base * (1 + v * 0.6);
                    body.height = base * (1 - v * 0.7);
                    body.alpha = 1 - easeExit(v);
                }
                if (!reduced) ring(x, y, base * 0.5 + base * 1.8 * easeStandard(v), 2.5, kind === ENEMY.boss ? th.danger : th.fg1, (1 - v) * 0.9);
            }
            if (alive && kind === ENEMY.scout) drawScout(enemy.enemy, x, y, base, now, body);
            // 强敌：头上分段血条，按命中一段一段掉。
            if (kind === ENEMY.boss) {
                const total = view.bar.length;
                let lost = 0,
                    flash = false;
                for (let h = 0; h < enemy.hits.length; h++) {
                    const at = enemy.hits[h]!;
                    if (at <= now) lost++;
                    if (now >= at && now < at + 0.06) flash = true;
                }
                if (flash && alive) body.tint = th.fg1;
                const width = Math.max(36, base * 2),
                    cell = width / total;
                for (let b = 0; b < total; b++) {
                    const s = view.bar[b]!;
                    s.visible = alive;
                    s.tint = b < total - lost ? th.danger : th.lineStrong;
                    s.alpha = appear;
                    s.width = cell - 2;
                    s.height = 4;
                    s.position.set(x - width / 2 + b * cell + 1, y - base * 0.8 - 10);
                }
            }
            // 强敌的名字（官方名字）：身体下方一块底色牌（上方是血条，再往上常是区块的区名条，不去压它）。
            if (view.name && view.plate) {
                const show = alive && !!view.name.text;
                view.name.visible = view.plate.visible = show;
                if (show) {
                    const w = view.name.width + 10,
                        h = 17;
                    let top = y + base * 0.55 + 4;
                    // 两只强敌挨得近：后一块牌子往下错开一行，名字不叠在一起。
                    for (let k = 0; k < namePlates; k++) if (Math.abs(nameX[k]! - x) < w && Math.abs(nameY[k]! - top) < h + 2) top = nameY[k]! + h + 2;
                    if (namePlates < nameX.length) {
                        nameX[namePlates] = x;
                        nameY[namePlates] = top;
                        namePlates++;
                    }
                    view.plate.position.set(Math.round(x - w / 2), Math.round(top));
                    view.plate.width = w;
                    view.plate.height = h;
                    view.plate.tint = th.stage;
                    view.plate.alpha = 0.9 * appear;
                    view.name.tint = th.danger;
                    view.name.alpha = appear;
                    view.name.position.set(Math.round(x - view.name.width / 2), Math.round(top + (h - view.name.height) / 2));
                    boxX0.push(x - w / 2);
                    boxY0.push(y - base * 0.8 - 10);
                    boxX1.push(x + w / 2);
                    boxY1.push(top + h);
                }
            }
            if (alive || dying) drawAttack(enemy, e, now);
        }
    };
    /** 强敌战时在射程内的队员持续开火：只在这只强敌自己的强敌战时段里（登场后到倒下），曳光按伪随机间隔指向它。 */
    const drawBossFire = (now: number) => {
        const th = theme(),
            range = px(SHOT_RANGE);
        for (let index = 0; index < packed.events.length; index++) {
            const event = packed.events[index]!,
                enemy = bossOf[index];
            if (event.kind !== 'boss' || !enemy || now < event.t + 0.6 || now >= Math.min(enemy.death, event.t + event.dur) - 0.05 || reduced) continue;
            const e = packed.enemies.indexOf(enemy);
            for (let i = 0; i < samples.length; i++) {
                if (playerAlpha[i]! <= 0.01) continue;
                const period = 0.18 + 0.08 * hash01(i, e),
                    phase = (now + hash01(e, i) * period) % period;
                const ax = screenX[i]!,
                    ay = screenY[i]!,
                    ex = enemyX[e]!,
                    ey = enemyY[e]!,
                    dist = Math.hypot(ex - ax, ey - ay);
                if (dist > range) continue;
                if (phase <= 0.07)
                    tracer(ax, ay, screenAngle(ex - ax, ey - ay), Math.min(14, dist * 0.4), 7 + (dist - 20) * (phase / 0.07), th.player[i] ?? th.fg2, 1);
                shotTrace(ax, ay, ex, ey, phase, th.player[i] ?? th.fg2);
            }
        }
    };

    /** 路线：从走的人现在的位置画到这一段的去处（琥珀色一条线），末端一个落点环和箭头。 */
    const drawRoute = (now: number) => {
        const th = theme();
        let used = 0;
        const index = now > 0 ? activeRoute(routes, step, now) : -1;
        if (index >= 0) {
            const row = routes[index]!,
                walked = routeWalked(row, now),
                left = row.total - walked;
            // 出发前淡入，快到时淡出。
            const alpha = reduced ? 1 : Math.min(clamp01((now - row.from) / 0.35), clamp01(left / 2.5));
            if (alpha > 0.01 && left > 0.3) {
                // 线从走的人身边开始：人离开折线（退到门前布防、绕开敌人）时先接一小段到折线上。
                let gx = 0,
                    gy = 0,
                    gn = 0;
                for (const p of row.route.players) {
                    const i = p - 1;
                    if (i >= 0 && i < samples.length && playerAlpha[i]! > 0.01) {
                        gx += screenX[i]!;
                        gy += screenY[i]!;
                        gn++;
                    }
                }
                routePoint(row, walked, probe);
                canvas.worldToScreen(probe.x, probe.y, point2);
                if (gn && now >= row.route.t0) {
                    gx /= gn;
                    gy /= gn;
                    const len = Math.hypot(point2.x - gx, point2.y - gy);
                    if (len > px(1.5)) {
                        const sprite = routeSprites[used++]!;
                        sprite.visible = true;
                        sprite.position.set(gx, gy);
                        sprite.width = len;
                        sprite.height = ROUTE_PX;
                        sprite.rotation = Math.atan2(point2.y - gy, point2.x - gx);
                        sprite.tint = th.accent;
                        sprite.alpha = 0.95 * alpha;
                    }
                }
                for (const seg of row.segs) {
                    if (seg.start + seg.len <= walked) continue;
                    const k = Math.max(0, (walked - seg.start) / seg.len),
                        sprite = routeSprites[used++]!;
                    canvas.worldToScreen(seg.ax + (seg.bx - seg.ax) * k, seg.az + (seg.bz - seg.az) * k, point);
                    canvas.worldToScreen(seg.bx, seg.bz, point2);
                    const len = Math.hypot(point2.x - point.x, point2.y - point.y);
                    sprite.visible = len > 0.5;
                    sprite.position.set(point.x, point.y);
                    sprite.width = len + 1;
                    sprite.height = ROUTE_PX;
                    sprite.rotation = Math.atan2(point2.y - point.y, point2.x - point.x);
                    sprite.tint = th.accent;
                    sprite.alpha = 0.95 * alpha;
                }
                // 落点：一圈呼吸的琥珀环，环前一个指向去处的箭头。
                const last = row.segs.at(-1)!;
                routePoint(row, row.total, probe);
                canvas.worldToScreen(probe.x, probe.y, point);
                canvas.worldToScreen(last.ax, last.az, point2);
                const breath = reduced ? 0 : 0.5 + 0.5 * Math.sin(now * 4);
                ring(point.x, point.y, 7 + 2 * breath, 2, th.accent, alpha, 0, 1, reduced ? 0 : 4);
                const angle = screenAngle(point.x - point2.x, point.y - point2.y);
                chevron(point.x - Math.sin(angle) * 14, point.y + Math.cos(angle) * 14, angle, 13, th.accent, alpha);
            }
        }
        for (let i = used; i < routeSprites.length; i++) routeSprites[i]!.visible = false;
    };

    // ---------- 一帧 ----------
    const render = () => {
        if (destroyed) return;
        const now = time,
            th = theme();
        fxUsed = topUsed = topSpriteUsed = spriteUsed = plateUsed = panelUsed = askUsed = 0;
        onTop = false;
        cornerUsed = false;
        fightPlate = false;
        namePlates = 0;
        avoidX.length = avoidY.length = avoidR.length = boxX0.length = boxY0.length = boxX1.length = boxY1.length = 0;
        const zoom = canvas.zoom;
        // 队员位置。
        for (let i = 0; i < packed.tracks.length; i++) {
            samplePlayer(packed.tracks[i]!, now, samples[i]!, !reduced);
            canvas.worldToScreen(samples[i]!.x, samples[i]!.z, point);
            screenX[i] = point.x;
            screenY[i] = point.y;
            playerAlpha[i] = samples[i]!.pose === POSE.hidden ? 0 : 1;
            playerLift[i] = 0;
            lungeX[i] = 0;
            lungeY[i] = 0;
        }
        // 当前步骤：画布聚光这一步的区和主角（区描琥珀边、其余压暗）；主角再套一圈呼吸的琥珀光环，这一步的路线画成流动的琥珀线。
        // 从头（t = 0）是看全图的时刻，不聚光。
        const spotKey = now > 0 ? step : -1;
        if (spotKey !== lastSpot) {
            lastSpot = spotKey;
            canvas.setSpotlight(spotKey < 0 ? null : spots[spotKey]!);
        }
        const current = script.steps[step];
        if (current && now > 0 && now >= current.t0 && now <= current.t1 + 0.01) {
            for (const id of current.blocks ?? []) if (blockRect(id)) rectGlow(point.x, point.y, point2.x, point2.y, 1, reduced ? 0 : 14, th.accent, 0.45);
            const breath = reduced ? 1 : 0.5 + 0.5 * Math.sin(now * 4);
            for (const id of current.focus ?? []) {
                if (!canvas.rectOf(id, rect)) continue;
                canvas.worldToScreen(rect[0]!, rect[3]!, point);
                canvas.worldToScreen(rect[2]!, rect[1]!, point2);
                if (point2.x - point.x < 1 && point2.y - point.y < 1) {
                    // 图标（钥匙卡、目标、终端、入口 / 撤离）：图钉外一圈琥珀光环，跟着呼吸放大。
                    ring(point.x, point.y, 24 + 4 * breath, 3, th.accent, 0.95, 0, 1, reduced ? 0 : 6 + 4 * breath, 0, 0.1);
                } else {
                    // 门：门洞外一圈琥珀框加光晕。
                    const pad = 6 + 3 * breath;
                    rectGlow(point.x - pad, point.y - pad, point2.x + pad, point2.y + pad, 3, reduced ? 0 : 8 + 6 * breath, th.accent, 0.95);
                }
            }
        }
        drawRoute(now);
        // 进行中的动作（敌人之前画的在敌人下面）。
        for (let i = 0; i < packed.events.length; i++) {
            const event = packed.events[i]!;
            if (now < event.t) break;
            if (now > packed.eventEnds[i]! + 1.6 && event.kind !== 'boss') continue;
            drawEvent(event, i, now);
        }
        drawEnemies(now);
        drawBossFire(now);
        drawFightFire(now);
        // 门的开关状态与完成的图标：只在变化时告诉画布。
        let doorsChanged = false;
        for (let d = 0; d < doorRefs.length; d++) {
            let open = 0;
            for (const event of packed.events) {
                if (event.t > now) break;
                if (event.kind === 'door' && event.ref === doorRefs[d] && event.change === 'open') open = 1;
            }
            if (open !== doorOpen[d]) {
                doorOpen[d] = open;
                doorStates.set(doorRefs[d]!, open ? 'open' : 'closed');
                doorsChanged = true;
            }
        }
        if (doorsChanged) canvas.setLinkStates(doorStates);
        let marks = 0;
        while (marks < packed.marks.length && packed.marks[marks]! <= now) marks++;
        if (marks !== marksShown) {
            marksShown = marks;
            iconStates.clear();
            for (let m = 0; m < marks; m++) iconStates.set(packed.markIcons[m]!, 'done');
            canvas.setIconStates(iconStates);
        }
        // 队员点。
        // 队员是带编号的实心圆（16 px 起，拉近再放大），底色描边把四个人分开。
        for (let i = 0; i < dots.length; i++) {
            const dot = dots[i]!,
                s = samples[i]!,
                alpha = playerAlpha[i]!,
                color = th.player[i] ?? th.fg2;
            const sneak = s.pose === POSE.sneak,
                size = (sneak ? SNEAK_PX : DOT_PX) * clampPx(1.15, zoom / 8, 1.45),
                x = screenX[i]! + lungeX[i]!,
                y = screenY[i]! - playerLift[i]! + lungeY[i]!;
            dot.root.visible = alpha > 0.01;
            dot.root.position.set(x, y);
            dot.root.alpha = alpha * (sneak ? 0.8 : 1);
            dot.ring.width = dot.ring.height = size + 5;
            dot.ring.tint = th.stage;
            dot.fill.width = dot.fill.height = size;
            dot.fill.tint = color;
            dot.label.visible = true;
            dot.label.tint = th.stage;
            dot.label.position.set(Math.round(-dot.label.width / 2), Math.round(-dot.label.height / 2));
            // 尾迹：长度随速度，静止时没有。潜行没有尾迹，换成一圈淡淡的静音环。
            const speedPx = s.speed * zoom,
                trail = sneak || reduced ? 0 : Math.min(TRAIL_MAX, speedPx * 0.05);
            dot.trail.visible = trail > 1 && alpha > 0.01;
            if (dot.trail.visible) {
                dot.trail.position.set(x, y);
                dot.trail.width = trail + size / 2;
                dot.trail.rotation = Math.atan2(-s.dirZ, s.dirX);
                dot.trail.tint = color;
                dot.trail.alpha = alpha * 0.8;
            }
            if (sneak && alpha > 0.01) ring(x, y, size * 0.5 + 4, 1, color, 0.45 * alpha, 0, 1, 0, reduced ? 0 : 8);
            if (alpha > 0.01) avoid(x, y, size / 2 + 6);
            // 警戒弧：站着警戒的人身前一段 60° 的短弧。
            if (s.pose === POSE.guard && Number.isFinite(s.facing) && alpha > 0.01) wedge(x, y, s.facing * RAD, 30 * RAD, 18, color, alpha * 0.8, 0.1);
        }
        // 搬运物。
        slotUsed.fill(0);
        stackLead.clear();
        stackCount.fill(0);
        for (let index = 0; index < script.carries.length; index++) {
            const carry = script.carries[index]!,
                view = carrySprites[index]!,
                keys = carry.keys;
            let at = -1;
            for (let j = 0; j < keys.length; j++) {
                if (keys[j]![0] <= now) at = j;
                else break;
            }
            const v = at < 0 ? 0 : reduced ? 1 : easeStandard(progress(now, keys[at]![0], MOTION.hop));
            // 放在地上的时候地图上已经有它的图钉，不再叠一个。
            const holder = at >= 0 && keys[at]![1] === 'player' ? (keys[at] as readonly [number, 'player', number])[2] - 1 : -1,
                landed = holder >= 0 && v >= 1;
            let slot = holder >= 0 && holder < slotUsed.length ? slotUsed[holder]! : 0;
            if (landed && carry.stack) {
                const lead = stackLead.get(holder + '|' + carry.stack);
                if (lead !== undefined) {
                    stackCount[lead]!++;
                    view.disc.visible = false;
                    view.icon.visible = false;
                    view.pair.visible = false;
                    view.bar.visible = false;
                    continue;
                }
                stackLead.set(holder + '|' + carry.stack, index);
                stackCount[index] = 1;
            }
            if (at < 0 || (keys[at]![1] === 'at' && v >= 1) || !carryAnchor(carry, keys[at]!, point, slot)) {
                view.disc.visible = false;
                view.icon.visible = false;
                view.pair.visible = false;
                view.bar.visible = false;
                continue;
            }
            if (landed && holder < slotUsed.length) slotUsed[holder]!++;
            if (v < 1 && at > 0 && carryAnchor(carry, keys[at - 1]!, point2)) {
                // 沿弧线飞过去。
                point.x = point2.x + (point.x - point2.x) * v;
                point.y = point2.y + (point.y - point2.y) * v - Math.sin(v * Math.PI) * 12;
            }
            const size = carry.heavy ? 20 : 19,
                color = carry.pair ? th.family[PAIR_FAMILIES[(carry.pair - 1) % PAIR_FAMILIES.length]!] : th.family[carry.family ?? 'weapon'];
            view.disc.visible = true;
            view.disc.position.set(point.x, point.y);
            view.disc.width = view.disc.height = size + 11;
            view.disc.tint = th.stage;
            view.disc.alpha = 0.92;
            // 和地图上的图钉一样：底盘外一圈含义色环（压在队员上面，挤在一起也看得出是哪张卡）。
            onTop = true;
            ring(point.x, point.y, (size + 11) / 2, 2.5, color, 1);
            onTop = false;
            view.icon.visible = true;
            view.icon.position.set(point.x, point.y);
            view.icon.width = view.icon.height = size;
            view.icon.tint = color;
            view.bar.visible = !!carry.heavy;
            if (carry.heavy) {
                view.bar.tint = color;
                view.bar.width = 10;
                view.bar.height = 2;
                view.bar.position.set(point.x - 5, point.y + size / 2 + 3);
            }
            view.pair.visible = !!carry.pair;
            view.pair.tint = color;
            view.pair.position.set(Math.round(point.x + size / 2 + 2), Math.round(point.y - size / 2 - 7));
        }
        // 合成一个的标记：右上角写件数。
        for (const index of stackLead.values()) {
            const view = carrySprites[index]!,
                count = stackCount[index]!;
            if (count < 2 || !view.icon.visible) continue;
            const label = '×' + count;
            if (view.pair.text !== label) view.pair.text = label;
            view.pair.visible = true;
            view.pair.tint = view.icon.tint;
            view.pair.position.set(Math.round(view.icon.x + view.icon.width / 2 + 2), Math.round(view.icon.y - view.icon.height / 2 - 7));
        }
        // 这一步的主角（门、钥匙卡……）：牌子不盖住它。
        for (const id of script.steps[step]?.focus ?? []) {
            if (!canvas.rectOf(id, rect)) continue;
            canvas.worldToScreen(rect[0]!, rect[1]!, point);
            canvas.worldToScreen(rect[2]!, rect[3]!, point2);
            boxX0.push(Math.min(point.x, point2.x) - 2);
            boxY0.push(Math.min(point.y, point2.y) - 2);
            boxX1.push(Math.max(point.x, point2.x) + 2);
            boxY1.push(Math.max(point.y, point2.y) + 2);
        }
        resolvePlates();
        // 回收没用到的对象。
        for (let i = fxUsed; i < fx.length; i++) fx[i]!.mesh.visible = false;
        for (let i = topUsed; i < topFx.length; i++) topFx[i]!.mesh.visible = false;
        for (let i = spriteUsed; i < sprites.length; i++) sprites[i]!.visible = false;
        for (let i = topSpriteUsed; i < topSprites.length; i++) topSprites[i]!.visible = false;
        for (let i = plateUsed; i < plates.length; i++) plates[i]!.root.visible = false;
        for (let i = panelUsed; i < panels.length; i++) {
            panels[i]!.visible = false;
            panels[i]!.rotation = 0;
        }
        if (!cornerUsed) corner.root.visible = false;
        canvas.worldToScreen(0, 0, point);
        lastView.x = point.x;
        lastView.z = point.y;
        lastView.zoom = canvas.zoom;
        lastView.w = canvas.size.width;
        lastView.h = canvas.size.height;
        dirty = false;
    };

    // ---------- 时间与镜头 ----------
    const state: PlanPlaybackState = {time: 0, step: 0, playing: false, following: true};
    const emit = () => {
        state.time = time;
        state.step = step;
        state.playing = playing;
        state.following = follow;
        listeners.emit(state);
    };
    // 镜头看整体局面：缩放按这一步的取景框（本步的区、相邻区与路线，编译器给出）定，整个框放进画面，一步之内只平移；
    // 小队走出画面中间 FOLLOW_DEAD 的区域才把它带回来。换步时位置和缩放一起缓动过去。
    const lens = {ready: false, x0: 0, z0: 0, x1: 0, z1: 0};
    const want = {x0: 0, z0: 0, x1: 0, z1: 0};
    let framing = false;
    const manyScans = script.events.filter((e): e is Extract<PlanEvent, {kind: 'scan'}> => e.kind === 'scan' && e.points.length > 1);
    /** 时刻 now 这一步该看的范围（和画布同宽高比），写进 want。 */
    const viewTarget = (now: number, tight: boolean): boolean => {
        const s = script.steps[step];
        if (!s) return false;
        const size = canvas.size,
            W = Math.max(1, size.width),
            H = Math.max(1, size.height),
            [fx, fz, fw, fh] = s.frame;
        const zoom = Math.min(W / fw, H / fh) * 0.94 * (tight ? FOLLOW_ZOOM : 1),
            vw = W / zoom,
            vh = H / zoom;
        let cx = fx + fw / 2,
            cz = fz + fh / 2,
            sx = 0,
            sz = 0,
            n = 0;
        for (let i = 0; i < packed.tracks.length; i++) {
            samplePlayer(packed.tracks[i]!, now, samples[i]!, !reduced);
            const p = samples[i]!;
            if (p.pose === POSE.hidden) continue;
            sx += p.x;
            sz += p.z;
            n++;
        }
        if (n) {
            sx /= n;
            sz /= n;
            // 正在扫几个 / 很多小圈时，跟的是小队和这些圈的中间，圈不被画面边缘切掉。
            for (const e of manyScans) {
                if (now < e.t || now > e.t + e.dur) continue;
                let x0 = sx,
                    x1 = sx,
                    z0 = sz,
                    z1 = sz;
                for (const p of e.points) {
                    x0 = Math.min(x0, p[0]);
                    x1 = Math.max(x1, p[0]);
                    z0 = Math.min(z0, p[1]);
                    z1 = Math.max(z1, p[1]);
                }
                sx = (x0 + x1) / 2;
                sz = (z0 + z1) / 2;
                break;
            }
            const ix = (vw * FOLLOW_DEAD) / 2,
                iz = (vh * FOLLOW_DEAD) / 2;
            if (sx > cx + ix) cx = sx - ix;
            else if (sx < cx - ix) cx = sx + ix;
            if (sz > cz + iz) cz = sz - iz;
            else if (sz < cz - iz) cz = sz + iz;
            // 镜头不出取景框：小队在框边上时画面贴着框的边，不拍到空白。
            if (vw < fw) cx = Math.max(fx + vw / 2, Math.min(fx + fw - vw / 2, cx));
            if (vh < fh) cz = Math.max(fz + vh / 2, Math.min(fz + fh - vh / 2, cz));
        }
        want.x0 = cx - vw / 2;
        want.x1 = cx + vw / 2;
        want.z0 = cz - vh / 2;
        want.z1 = cz + vh / 2;
        return true;
    };
    const applyLens = (animate: boolean) => {
        framing = true;
        canvas.frame([lens.x0, lens.z0, lens.x1 - lens.x0, lens.z1 - lens.z0], {animate: animate && !reduced, padding: 0});
        framing = false;
    };
    /** 跳到某一步（点步骤、上一步 / 下一步、拖完时间轴换了步）：镜头缓动到这一步的取景。 */
    const followStep = (animate: boolean, force = false) => {
        // 用户动过地图后只有「回到小队」（force）才恢复跟随；换步、拖时间轴都不动镜头。
        if (!follow && !force) return;
        const was = follow;
        follow = true;
        if (!was) emit();
        if (!viewTarget(time, playing)) return;
        lens.x0 = want.x0;
        lens.z0 = want.z0;
        lens.x1 = want.x1;
        lens.z1 = want.z1;
        lens.ready = true;
        applyLens(animate);
    };
    const followTick = (dt: number) => {
        if (!follow || !playing || !viewTarget(time, true)) return;
        if (!lens.ready) {
            // 从现在的画面起步，平滑地移过去。
            const view = canvas.getView(),
                size = canvas.size,
                hw = size.width / 2 / view.zoom,
                hh = size.height / 2 / view.zoom;
            lens.x0 = view.x - hw;
            lens.x1 = view.x + hw;
            lens.z0 = view.z - hh;
            lens.z1 = view.z + hh;
            lens.ready = true;
        }
        const k = reduced ? 1 : 1 - Math.exp(-dt / FOLLOW_EASE);
        lens.x0 += (want.x0 - lens.x0) * k;
        lens.z0 += (want.z0 - lens.z0) * k;
        lens.x1 += (want.x1 - lens.x1) * k;
        lens.z1 += (want.z1 - lens.z1) * k;
        applyLens(false);
    };
    const setTime = (value: number) => {
        time = Math.max(0, Math.min(script.duration, value));
        const next = stepAt(script, time);
        if (next !== step) {
            step = next;
        }
        dirty = true;
        canvas.invalidate();
        emit();
    };
    const onTick = (ticker: Ticker) => {
        if (playing) {
            setTime(time + (ticker.deltaMS / 1000) * rate);
            if (time >= script.duration) {
                playing = false;
                canvas.hold(api, false);
                emit();
            }
            followTick(Math.min(0.1, ticker.deltaMS / 1000));
        }
        canvas.worldToScreen(0, 0, probe);
        const size = canvas.size;
        if (
            dirty ||
            probe.x !== lastView.x ||
            probe.y !== lastView.z ||
            canvas.zoom !== lastView.zoom ||
            size.width !== lastView.w ||
            size.height !== lastView.h
        )
            render();
    };
    canvas.ticker.add(onTick);
    const stopView = canvas.onViewChange((_view: PlanView, source: PlanViewSource) => {
        if (source === 'user' && !framing && follow) {
            follow = false;
            emit();
        }
        dirty = true;
    });
    // 主题切换或上下文恢复后画布换了位图字体：编号文字跟着换字体，尾迹重画。
    const stopTheme = canvas.onThemeChange(() => {
        for (const plate of plates) plate.key = -1;
        corner.key = -1;
        const bold = canvas.font('bold');
        for (const dot of dots) dot.label.style.fontFamily = bold;
        for (const carry of carrySprites) carry.pair.style.fontFamily = bold;
        for (const view of enemyViews) if (view.name) view.name.style.fontFamily = bold;
        drawTrail();
        trailTexture.source.update();
        dirty = true;
        canvas.invalidate();
    });
    const stopMotion = canvas.onReducedMotionChange(value => {
        reduced = value;
        dirty = true;
        canvas.invalidate();
    });
    const onVisibility = () => {
        if (document.hidden && playing) api.pause();
    };
    document.addEventListener('visibilitychange', onVisibility);

    const api: PlanPlayback = {
        get duration() {
            return script.duration;
        },
        get time() {
            return time;
        },
        get playing() {
            return playing;
        },
        get step() {
            return step;
        },
        get rate() {
            return rate;
        },
        get following() {
            return follow;
        },
        play() {
            if (time >= script.duration) setTime(0);
            playing = true;
            lens.ready = false;
            canvas.hold(api, true);
            emit();
        },
        pause() {
            playing = false;
            canvas.hold(api, false);
            dirty = true;
            canvas.invalidate();
            emit();
        },
        toggle() {
            if (playing) api.pause();
            else api.play();
        },
        seek(value, opts = {}) {
            if (opts.scrub && !scrubbing) {
                scrubbing = true;
                scrubStartStep = step;
            }
            setTime(value);
        },
        endScrub() {
            if (!scrubbing) return;
            scrubbing = false;
            if (step !== scrubStartStep) followStep(true);
        },
        stepTo(index, opts = {}) {
            const s = script.steps[Math.max(0, Math.min(script.steps.length - 1, index))];
            if (!s) return;
            // 减少动画时直接给出这一步的完成状态。
            setTime(reduced ? Math.max(s.t0, s.t1 - 0.001) : s.t0);
            followStep(opts.animate ?? true);
        },
        resetView(opts = {}) {
            followStep(opts.animate ?? true, true);
        },
        next() {
            api.stepTo(step + 1);
        },
        previous() {
            const s = script.steps[step];
            api.stepTo(s && time - s.t0 > 1.5 && !reduced ? step : step - 1);
        },
        setRate(value) {
            rate = value;
            emit();
        },
        onChange: listeners.subscribe,
        destroy() {
            if (destroyed) return;
            destroyed = true;
            canvas.ticker.remove(onTick);
            canvas.hold(api, false);
            stopView();
            stopTheme();
            stopMotion();
            document.removeEventListener('visibilitychange', onVisibility);
            canvas.setLinkStates(new Map());
            canvas.setIconStates(new Map());
            canvas.setSpotlight(null);
            unmount();
            layer.destroy({children: true});
            trailTexture.destroy(true);
        }
    };
    render();
    canvas.invalidate();
    return api;
}
