// Turns raw pointer, wheel, keyboard and touch input into the standard viewport actions of FORGE-FRAMEWORK §3.6.
// DOM-free: the React hook converts DOM events into the plain inputs below, so the rules are tested without a browser.

import type {Hit, Modifiers, NudgeAxis, Point, Rect, ViewportAction, ViewportInputOptions} from './actions.ts';
import {activeRows, isGestureToken, type Chord} from './shortcuts.ts';

export interface PointerInput {
    id: number;
    type: 'mouse' | 'pen' | 'touch';
    /** 0 left, 1 middle, 2 right (DOM `button`). */
    button: number;
    buttons?: number;
    x: number;
    y: number;
    shift: boolean;
    ctrl: boolean;
    alt: boolean;
}
export interface WheelInput {
    x: number;
    y: number;
    deltaX: number;
    deltaY: number;
    deltaMode: number;
    shift: boolean;
    ctrl: boolean;
}
export interface KeyInput {
    key: string;
    code: string;
    shift: boolean;
    ctrl: boolean;
    alt: boolean;
    repeat: boolean;
    /** The event comes from a text field: only `inFields` shortcuts apply, the rest is the field's. */
    editable: boolean;
}

const DRAG_THRESHOLD = {mouse: 4, pen: 4, touch: 8} as const;
const LONG_PRESS_MS = 500;
const KEY_PAN_STEP = 48;
const KEY_ZOOM_FACTOR = 1.2;
/** Zoom per normalised wheel pixel; one notch of a mouse wheel (100px) zooms by about 18%. */
const WHEEL_ZOOM_RATE = 0.002;
const LINE_PX = 16;

type Pending = {
    kind: 'pending';
    pointer: PointerInput;
    start: Point;
    last: Point;
    hit: Hit;
    longPress: ReturnType<typeof setTimeout> | null;
};
type Active =
    | {kind: 'pan'; pointerId: number; last: Point; source: 'drag' | 'touch'; button: number}
    | {kind: 'orbit'; pointerId: number; last: Point; pivot: 'selection' | 'center'}
    | {kind: 'look'; pointerId: number; last: Point}
    | {kind: 'box'; pointerId: number; start: Point; rect: Rect; mode: 'replace' | 'add'}
    | {kind: 'move'; pointerId: number; id: string; handle: string | null; vertical: boolean; start: Point; last: Point}
    | {kind: 'connect'; pointerId: number; from: string; at: Point; target: string | null}
    | {kind: 'cut'; pointerId: number; path: Point[]}
    | {kind: 'pinch'; ids: [number, number]; center: Point; distance: number; angle: number}
    /** Finished or cancelled; swallow input until every pointer of it is up. */
    | {kind: 'spent'; pointerIds: Set<number>};
type Gesture = Pending | Active;

type Emitter = (key: KeyInput, controller: ViewportInputController) => ViewportAction | null;

const REPEATABLE = new Set(['nudge', 'moveVertical', 'zoom', 'undo', 'redo']);
const ARROWS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
/** Keys that fly only while roaming; otherwise Q/W/E are tool keys and Space pans on drag. */
const ROAM_CODES = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'Space']);
const TOOL_ROWS = new Set(['toolSelect', 'toolMove', 'toolRotate', 'toolScale']);
const SYMBOL_KEYS: Record<string, readonly string[]> = {'+': ['+', '='], '-': ['-', '_'], '?': ['?']};
const NAMED_KEYS: Record<string, string> = {Esc: 'Escape', Space: ' '};

function nudge(key: KeyInput, controller: ViewportInputController): ViewportAction | null {
    const step = key.shift ? 10 : 1;
    const is3d = controller.options.mode === '3d';
    const table: Record<string, [NudgeAxis, number]> = {
        ArrowLeft: ['x', -1],
        ArrowRight: ['x', 1],
        ArrowUp: is3d ? ['z', 1] : ['y', -1],
        ArrowDown: is3d ? ['z', -1] : ['y', 1],
        PageUp: ['y', 1],
        PageDown: ['y', -1]
    };
    const entry = table[key.key];
    return entry ? {type: 'nudge', axis: entry[0], amount: entry[1] * step} : null;
}

const EMITTERS: Record<string, Emitter> = {
    zoom: key => ({type: 'zoom', factor: key.key === '-' || key.key === '_' ? 1 / KEY_ZOOM_FACTOR : KEY_ZOOM_FACTOR, at: null, source: 'keyboard'}),
    focus: (_, c) => ({type: 'focus', target: c.options.hasSelection() ? 'selection' : 'all'}),
    focusAll: () => ({type: 'focus', target: 'all'}),
    nudge,
    moveVertical: nudge,
    toolSelect: () => ({type: 'tool', tool: 'select'}),
    toolMove: () => ({type: 'tool', tool: 'move'}),
    toolRotate: () => ({type: 'tool', tool: 'rotate'}),
    toolScale: () => ({type: 'tool', tool: 'scale'}),
    copy: () => ({type: 'copy'}),
    cut: () => ({type: 'cut'}),
    paste: (_, c) => ({type: 'paste', at: c.pointer}),
    duplicate: () => ({type: 'duplicate'}),
    selectAll: () => ({type: 'selectAll'}),
    delete: () => ({type: 'delete'}),
    undo: () => ({type: 'undo'}),
    redo: () => ({type: 'redo'}),
    frame: () => ({type: 'frame'}),
    rename: () => ({type: 'rename'}),
    save: () => ({type: 'save'}),
    help: () => ({type: 'help'}),
    menu: (_, c) => {
        const at = c.pointer ?? {x: 0, y: 0};
        return {type: 'menu', at, hit: c.options.hitTest(at)};
    }
};

/** Whether a key chord from the shortcut table matches a key press. Gesture chords never match. */
function chordMatches(chord: Chord, key: KeyInput): boolean {
    const main = chord[chord.length - 1]!;
    if (isGestureToken(main) && main !== 'Arrows') return false;
    const mods = new Set(chord.slice(0, -1));
    const symbol = SYMBOL_KEYS[main];
    if (mods.has('Ctrl') !== key.ctrl || mods.has('Alt') !== key.alt) return false;
    if (!symbol && mods.has('Shift') !== key.shift) return false;
    if (main === 'Arrows') return ARROWS.has(key.key);
    if (symbol) return symbol.includes(key.key);
    if (main.length === 1) return key.key.toLowerCase() === main.toLowerCase();
    return key.key === (NAMED_KEYS[main] ?? main);
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const rectOf = (a: Point, b: Point): Rect => ({x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y)});
const modifiersOf = (p: PointerInput): Modifiers => ({shift: p.shift, ctrl: p.ctrl, alt: p.alt});
const pointOf = (p: {x: number; y: number}): Point => ({x: p.x, y: p.y});

export class ViewportInputController {
    options: ViewportInputOptions;
    /** Last pointer position over the viewport; null when the pointer is outside. Paste and add go here. */
    pointer: Point | null = null;
    private gesture: Gesture | null = null;
    private touches = new Map<number, Point>();
    private space = false;
    private fly = new Set<string>();
    private flyFast = false;
    private lastFly = {forward: 0, right: 0, up: 0, fast: false};
    private swallowContextMenu = false;
    private trackpadSeen = false;

    constructor(options: ViewportInputOptions) {
        this.options = options;
    }

    setOptions(options: ViewportInputOptions): void {
        this.options = options;
        this.endRoamIfReleased();
    }

    // ── Pointer ─────────────────────────────────────────────────────────────

    /** Returns true when the default action (middle-button autoscroll, text selection) should be prevented. */
    pointerDown(p: PointerInput): boolean {
        this.swallowContextMenu = false;
        this.pointer = pointOf(p);
        if (p.type === 'touch') return this.touchDown(p);
        if (this.gesture) return true;
        const at = pointOf(p);
        if (p.button === 1) {
            this.gesture = {kind: 'pan', pointerId: p.id, last: at, source: 'drag', button: p.button};
            return true;
        }
        if (p.button === 0 && this.space && this.options.mode === '2d') {
            this.gesture = {kind: 'pan', pointerId: p.id, last: at, source: 'drag', button: p.button};
            return true;
        }
        if (p.button === 2 && this.options.mode === '3d') {
            this.gesture =
                this.options.camera === 'model'
                    ? {kind: 'orbit', pointerId: p.id, last: at, pivot: this.options.hasSelection() ? 'selection' : 'center'}
                    : {kind: 'look', pointerId: p.id, last: at};
            this.emit({type: 'navigate', active: true});
            return true;
        }
        if (p.button !== 0 && p.button !== 2) return false;
        this.gesture = {kind: 'pending', pointer: p, start: at, last: at, hit: this.options.hitTest(at), longPress: null};
        return p.button === 0;
    }

    pointerMove(p: PointerInput): void {
        const at = pointOf(p);
        this.pointer = at;
        if (p.type === 'touch' && this.touches.has(p.id)) this.touches.set(p.id, at);
        const g = this.gesture;
        if (!g) return;
        if ((g.kind === 'look' || g.kind === 'orbit') && p.buttons !== undefined && (p.buttons & 2) === 0) {
            this.abortGesture();
            return;
        }
        if (g.kind === 'pinch') {
            if (g.ids.includes(p.id)) this.updatePinch(g);
            return;
        }
        if (g.kind === 'spent') return;
        if (g.kind === 'pending') {
            if (g.pointer.id !== p.id) return;
            g.last = at;
            if (distance(g.start, at) < DRAG_THRESHOLD[g.pointer.type]) return;
            this.clearLongPress(g);
            this.gesture = this.beginDrag(g, at);
            return;
        }
        if (g.pointerId !== p.id) return;
        this.continueDrag(g, at, p);
    }

    pointerUp(p: PointerInput): void {
        const at = pointOf(p);
        if (p.type === 'touch') this.touches.delete(p.id);
        // Windows sends `contextmenu` after the right button comes up; the pointer gesture already handled it.
        if (p.button === 2) this.swallowContextMenu = true;
        const g = this.gesture;
        if (!g) return;
        if (p.type !== 'touch' && g.kind !== 'spent' && g.kind !== 'pinch') {
            const button = g.kind === 'pending' ? g.pointer.button : g.kind === 'pan' ? g.button : ['orbit', 'look', 'cut'].includes(g.kind) ? 2 : 0;
            if (p.button !== button) return;
        }
        if (g.kind === 'spent') {
            g.pointerIds.delete(p.id);
            if (g.pointerIds.size === 0 || (p.type === 'touch' && this.touches.size === 0)) this.gesture = null;
            return;
        }
        if (g.kind === 'pinch') {
            if (!g.ids.includes(p.id)) return;
            this.gesture = this.touches.size > 0 ? {kind: 'spent', pointerIds: new Set(this.touches.keys())} : null;
            return;
        }
        if (g.kind === 'pending') {
            if (g.pointer.id !== p.id) return;
            this.clearLongPress(g);
            this.gesture = null;
            this.click(g, at);
            return;
        }
        if (g.pointerId !== p.id) return;
        this.gesture = null;
        this.finishDrag(g, p);
        this.endRoamIfReleased();
    }

    pointerCancel(p: PointerInput): void {
        if (p.type === 'touch') this.touches.delete(p.id);
        const g = this.gesture;
        if (!g) return;
        const owns =
            g.kind === 'pending'
                ? g.pointer.id === p.id
                : g.kind === 'pinch'
                  ? g.ids.includes(p.id)
                  : g.kind === 'spent'
                    ? g.pointerIds.has(p.id)
                    : g.pointerId === p.id;
        if (!owns) return;
        this.abortGesture();
        this.gesture = this.touches.size > 0 ? {kind: 'spent', pointerIds: new Set(this.touches.keys())} : null;
        this.endRoamIfReleased();
    }

    pointerLeave(): void {
        if (!this.gesture) this.pointer = null;
    }

    doubleClick(p: {x: number; y: number}): void {
        const o = this.options;
        if (o.mode === '3d') {
            this.emit({type: 'focus', target: o.hasSelection() ? 'selection' : 'all'});
            return;
        }
        if (o.viewOnly) return;
        const at = pointOf(p);
        if (o.hitTest(at).kind === 'empty') this.emit({type: 'add', at, source: 'doubleClick'});
    }

    /** The native `contextmenu` event. Always prevented: menus come from right click without drag, long press,
     *  or (when no pointer started it) the keyboard menu key. */
    contextMenu(p: {x: number; y: number}): boolean {
        if (this.options.mode === '3d') return true;
        const g = this.gesture;
        const fromPointer =
            this.swallowContextMenu ||
            (g !== null && g.kind === 'pending' && (g.pointer.button === 2 || g.pointer.type === 'touch')) ||
            (g !== null && (g.kind === 'look' || g.kind === 'cut' || g.kind === 'spent' || g.kind === 'pinch'));
        this.swallowContextMenu = false;
        if (!fromPointer) {
            const at = pointOf(p);
            this.emit({type: 'menu', at, hit: this.options.hitTest(at)});
        }
        return true;
    }

    private touchDown(p: PointerInput): boolean {
        this.touches.set(p.id, pointOf(p));
        const g = this.gesture;
        if (this.touches.size === 1) {
            if (g) return true;
            const at = pointOf(p);
            const pending: Pending = {kind: 'pending', pointer: {...p, button: 0}, start: at, last: at, hit: this.options.hitTest(at), longPress: null};
            if (pending.hit.kind !== 'handle') pending.longPress = setTimeout(() => this.longPress(pending), LONG_PRESS_MS);
            this.gesture = pending;
            return true;
        }
        if (this.touches.size === 2 && g && g.kind !== 'pinch') {
            this.abortGesture();
            const [a, b] = [...this.touches.entries()];
            this.gesture = {
                kind: 'pinch',
                ids: [a![0], b![0]],
                center: this.midpoint(a![1], b![1]),
                distance: distance(a![1], b![1]),
                angle: Math.atan2(b![1].y - a![1].y, b![1].x - a![1].x)
            };
        }
        return true;
    }

    private longPress(g: Pending): void {
        if (this.gesture !== g) return;
        g.longPress = null;
        this.gesture = {kind: 'spent', pointerIds: new Set([g.pointer.id])};
        this.emit({type: 'menu', at: g.start, hit: g.hit});
    }

    private clearLongPress(g: Pending): void {
        if (g.longPress !== null) clearTimeout(g.longPress);
        g.longPress = null;
    }

    private midpoint(a: Point, b: Point): Point {
        return {x: (a.x + b.x) / 2, y: (a.y + b.y) / 2};
    }

    private updatePinch(g: Extract<Gesture, {kind: 'pinch'}>): void {
        const a = this.touches.get(g.ids[0]),
            b = this.touches.get(g.ids[1]);
        if (!a || !b) return;
        const center = this.midpoint(a, b),
            d = distance(a, b);
        const dx = center.x - g.center.x,
            dy = center.y - g.center.y;
        if (dx !== 0 || dy !== 0) this.emit({type: 'pan', dx, dy, source: 'touch'});
        if (g.distance > 0 && d > 0 && d !== g.distance) this.emit({type: 'zoom', factor: d / g.distance, at: center, source: 'pinch'});
        const angle = Math.atan2(b.y - a.y, b.x - a.x);
        const turn = Math.atan2(Math.sin(angle - g.angle), Math.cos(angle - g.angle));
        if (this.options.mode === '3d' && Math.abs(turn) > 0.0001)
            this.emit({type: 'orbit', dx: turn * 180, dy: 0, pivot: this.options.hasSelection() ? 'selection' : 'center'});
        g.angle = angle;
        g.center = center;
        g.distance = d;
    }

    /** Decides what a drag does once the pointer moved past the threshold (§5 table and the graph exceptions). */
    private beginDrag(g: Pending, at: Point): Active {
        const o = this.options,
            p = g.pointer,
            id = p.id,
            hit = g.hit,
            touch = p.type === 'touch';
        const edit = !o.viewOnly;
        if (p.button === 2) {
            if (o.graph && p.ctrl && edit) {
                const cut: Active = {kind: 'cut', pointerId: id, path: [g.start, at]};
                this.emit({type: 'cutWires', phase: 'start', path: [...cut.path]});
                return cut;
            }
            if (o.mode === '3d') return this.look(id, g.start, at);
            return {kind: 'spent', pointerIds: new Set([id])};
        }
        if (o.mode === '2d') {
            if (edit && o.graph && hit.kind === 'port') return this.connect(id, hit.id, at);
            if (edit && hit.kind === 'object' && !(p.shift && !touch)) return this.startMove(g, hit.id, hit.selected, null, false, at);
            if (touch) return this.pan(id, g.start, at, 'touch');
            return this.box(id, g.start, at, p.shift || p.ctrl ? 'add' : 'replace');
        }
        if (edit && hit.kind === 'handle') return this.startMove(g, hit.id, true, hit.axis, false, at);
        if (p.shift && !touch) return this.box(id, g.start, at, p.ctrl ? 'add' : 'replace');
        if (edit && hit.kind === 'object' && hit.selected) return this.startMove(g, hit.id, true, null, p.alt, at);
        if (!touch && o.boxSelect !== false) return this.box(id, g.start, at, p.ctrl ? 'add' : 'replace');
        return {kind: 'spent', pointerIds: new Set([id])};
    }

    private continueDrag(g: Exclude<Active, {kind: 'pinch' | 'spent'}>, at: Point, p: PointerInput): void {
        switch (g.kind) {
            case 'pan':
                this.emit({type: 'pan', dx: at.x - g.last.x, dy: at.y - g.last.y, source: g.source});
                g.last = at;
                return;
            case 'orbit':
                this.emit({type: 'orbit', dx: at.x - g.last.x, dy: at.y - g.last.y, pivot: g.pivot});
                g.last = at;
                return;
            case 'look':
                this.emit({type: 'look', dx: at.x - g.last.x, dy: at.y - g.last.y});
                g.last = at;
                return;
            case 'box':
                g.rect = rectOf(g.start, at);
                this.emit({type: 'boxSelect', phase: 'update', rect: g.rect, mode: g.mode});
                return;
            case 'move':
                this.emitMove(g, 'update', at, modifiersOf(p));
                return;
            case 'connect':
                g.at = at;
                g.target = this.portTarget(g.from, at);
                this.emit({type: 'connect', phase: 'update', from: g.from, at, target: g.target});
                return;
            case 'cut':
                g.path.push(at);
                this.emit({type: 'cutWires', phase: 'update', path: [...g.path]});
                return;
        }
    }

    /** `end` is the pointer-up input; null cancels the gesture where it stands. */
    private finishDrag(g: Active, end: PointerInput | null): void {
        const phase = end ? 'end' : 'cancel';
        switch (g.kind) {
            case 'look':
            case 'orbit':
                this.emit({type: 'navigate', active: false});
                return;
            case 'cut':
                this.emit({type: 'cutWires', phase, path: [...g.path]});
                return;
            case 'box':
                this.emit({type: 'boxSelect', phase, rect: g.rect, mode: g.mode});
                return;
            case 'move':
                if (end) this.emitMove(g, 'end', pointOf(end), modifiersOf(end));
                else
                    this.emit({
                        type: 'move',
                        phase: 'cancel',
                        id: g.id,
                        handle: g.handle,
                        vertical: g.vertical,
                        dx: 0,
                        dy: 0,
                        totalDx: g.last.x - g.start.x,
                        totalDy: g.last.y - g.start.y,
                        at: g.last,
                        modifiers: {shift: false, ctrl: false, alt: false}
                    });
                return;
            case 'connect': {
                const at = end ? pointOf(end) : g.at;
                this.emit({type: 'connect', phase, from: g.from, at, target: end ? this.portTarget(g.from, at) : null});
                return;
            }
            default:
                return;
        }
    }

    private click(g: Pending, at: Point): void {
        const o = this.options,
            p = g.pointer,
            hit = g.hit;
        if (p.button === 2) {
            if (o.mode === '2d') this.emit({type: 'menu', at, hit});
            return;
        }
        if (o.graph && p.alt && hit.kind === 'wire') {
            if (!o.viewOnly) this.emit({type: 'deleteWire', id: hit.id});
            return;
        }
        const toggle = p.shift || p.ctrl;
        if (hit.kind === 'object' || hit.kind === 'wire') this.emit({type: 'select', id: hit.id, mode: toggle ? 'toggle' : 'replace', at});
        else if (hit.kind === 'empty' && !toggle) this.emit({type: 'select', id: null, mode: 'replace', at});
    }

    private pan(pointerId: number, from: Point, at: Point, source: 'drag' | 'touch'): Active {
        this.emit({type: 'pan', dx: at.x - from.x, dy: at.y - from.y, source});
        return {kind: 'pan', pointerId, last: at, source, button: 0};
    }

    private look(pointerId: number, from: Point, at: Point): Active {
        this.emit({type: 'look', dx: at.x - from.x, dy: at.y - from.y});
        return {kind: 'look', pointerId, last: at};
    }

    private box(pointerId: number, start: Point, at: Point, mode: 'replace' | 'add'): Active {
        const rect = rectOf(start, at);
        this.emit({type: 'boxSelect', phase: 'start', rect, mode});
        return {kind: 'box', pointerId, start, rect, mode};
    }

    private connect(pointerId: number, from: string, at: Point): Active {
        const target = this.portTarget(from, at);
        this.emit({type: 'connect', phase: 'start', from, at, target});
        return {kind: 'connect', pointerId, from, at, target};
    }

    private startMove(g: Pending, id: string, selected: boolean, handle: string | null, vertical: boolean, at: Point): Active {
        const p = g.pointer;
        if (!selected) this.emit({type: 'select', id, mode: p.ctrl ? 'toggle' : 'replace', at: g.start});
        const move = {kind: 'move' as const, pointerId: p.id, id, handle, vertical, start: g.start, last: g.start};
        this.emitMove(move, 'start', at, modifiersOf(p));
        return move;
    }

    private emitMove(g: Extract<Active, {kind: 'move'}>, phase: 'start' | 'update' | 'end', at: Point, modifiers: Modifiers): void {
        const dx = at.x - g.last.x,
            dy = at.y - g.last.y;
        g.last = at;
        this.emit({
            type: 'move',
            phase,
            id: g.id,
            handle: g.handle,
            vertical: g.vertical,
            dx,
            dy,
            totalDx: at.x - g.start.x,
            totalDy: at.y - g.start.y,
            at,
            modifiers
        });
    }

    private portTarget(from: string, at: Point): string | null {
        const hit = this.options.hitTest(at);
        return hit.kind === 'port' && hit.id !== from ? hit.id : null;
    }

    /** Stops the running gesture: phased gestures get `cancel`, the rest just stop. Returns whether one was running. */
    private abortGesture(): boolean {
        const g = this.gesture;
        if (!g || g.kind === 'spent') return false;
        if (g.kind === 'pending') {
            this.clearLongPress(g);
            this.gesture = {kind: 'spent', pointerIds: new Set([g.pointer.id])};
            return true;
        }
        if (g.kind !== 'pinch') this.finishDrag(g, null);
        this.gesture = {kind: 'spent', pointerIds: g.kind === 'pinch' ? new Set(g.ids) : new Set([g.pointerId])};
        this.endRoamIfReleased();
        return true;
    }

    /** Roaming: the right button is held in a 3D scene. */
    private roaming(): boolean {
        const g = this.gesture;
        return (
            this.options.mode === '3d' &&
            this.options.camera !== 'model' &&
            g !== null &&
            (g.kind === 'look' || (g.kind === 'pending' && g.pointer.button === 2 && g.pointer.type !== 'touch'))
        );
    }

    /** Pointer-lock movement has no meaningful client coordinates; emit relative look directly. */
    lockedMove(dx: number, dy: number): void {
        if (dx === 0 && dy === 0) return;
        if (this.roaming()) {
            this.emit({type: 'look', dx, dy});
            return;
        }
        const g = this.gesture;
        if (g?.kind === 'orbit') this.emit({type: 'orbit', dx, dy, pivot: g.pivot});
        else if (g?.kind === 'pan') this.emit({type: 'pan', dx, dy, source: g.source});
    }

    /** A camera drag (orbit, look or pan) is running: the DOM layer locks and hides the pointer for it. */
    cameraDragging(): boolean {
        const g = this.gesture;
        return g !== null && (g.kind === 'orbit' || g.kind === 'look' || g.kind === 'pan');
    }

    /** The right button came up (or the gesture was cancelled): roaming keys stop flying at once. */
    private endRoamIfReleased(): void {
        if (this.roaming()) return;
        let changed = false;
        for (const code of [...ROAM_CODES, ...ARROWS]) changed = this.fly.delete(code) || changed;
        if (changed) this.emitFly();
    }

    // ── Wheel ───────────────────────────────────────────────────────────────

    /** Returns true: the page never scrolls under a viewport. */
    wheel(w: WheelInput): boolean {
        const scale = w.deltaMode === 1 ? LINE_PX : w.deltaMode === 2 ? 100 : 1;
        const dx = w.deltaX * scale,
            dy = w.deltaY * scale;
        if (!this.trackpadSeen && w.deltaMode === 0 && (!Number.isInteger(w.deltaY) || (w.deltaX !== 0 && !w.shift))) {
            this.trackpadSeen = true;
            this.emit({type: 'trackpadDetected'});
        }
        const at = pointOf(w);
        this.pointer = at;
        if (this.roaming()) {
            const d = Math.max(-100, Math.min(100, dy || dx));
            if (d !== 0) this.emit({type: 'flySpeed', factor: Math.exp(-d * WHEEL_ZOOM_RATE)});
            return true;
        }
        if (w.ctrl || (this.options.wheel ?? 'zoom') === 'zoom') {
            const d = Math.max(-100, Math.min(100, dy || dx));
            if (d !== 0) this.emit({type: 'zoom', factor: Math.exp(-d * WHEEL_ZOOM_RATE), at, source: 'wheel'});
            return true;
        }
        // A mouse wheel with Shift scrolls sideways; trackpads already send deltaX.
        const [px, py] = w.shift && dx === 0 ? [dy, 0] : [dx, dy];
        if (px !== 0 || py !== 0) this.emit({type: 'pan', dx: -px, dy: -py, source: 'wheel'});
        return true;
    }

    // ── Keyboard ────────────────────────────────────────────────────────────

    /** Returns true when the key was used and its default should be prevented. */
    keyDown(k: KeyInput): boolean {
        this.swallowContextMenu = false;
        if (k.editable) return this.dispatchTable(k, true);
        if (k.key === 'Escape' && !k.ctrl && !k.alt && !k.shift) return this.escape();
        if (!k.ctrl && !k.alt && ROAM_CODES.has(k.code) && this.roaming()) {
            // A key while the right button is still unmoved makes it a look gesture: releasing it opens no menu.
            const g = this.gesture;
            if (g?.kind === 'pending') this.gesture = {kind: 'look', pointerId: g.pointer.id, last: g.last};
            this.flyFast = k.shift;
            this.fly.add(k.code);
            this.emitFly();
            return true;
        }
        if (k.key === ' ' && !k.ctrl && !k.alt) {
            this.space = true;
            return true;
        }
        if (k.key === 'Shift') {
            this.flyFast = true;
            this.emitFly();
            return false;
        }
        const o = this.options;
        if (o.mode === '3d' && this.roaming() && !k.ctrl && !k.alt && ARROWS.has(k.key)) {
            this.flyFast = k.shift;
            this.fly.add(k.key);
            this.emitFly();
            return true;
        }
        if (o.mode === '2d' && !k.ctrl && !k.alt && ARROWS.has(k.key)) {
            const dx = k.key === 'ArrowLeft' ? KEY_PAN_STEP : k.key === 'ArrowRight' ? -KEY_PAN_STEP : 0;
            const dy = k.key === 'ArrowUp' ? KEY_PAN_STEP : k.key === 'ArrowDown' ? -KEY_PAN_STEP : 0;
            this.emit({type: 'pan', dx, dy, source: 'keyboard'});
            return true;
        }
        return this.dispatchTable(k, false);
    }

    keyUp(k: KeyInput): boolean {
        if (k.key === ' ') this.space = false;
        if (ROAM_CODES.has(k.code) && this.fly.delete(k.code)) {
            this.emitFly();
            return true;
        }
        if (k.key === ' ') {
            return !k.editable;
        }
        if (k.key === 'Shift') {
            this.flyFast = false;
            this.emitFly();
            return false;
        }
        if (this.fly.delete(k.key)) {
            this.emitFly();
            return true;
        }
        return false;
    }

    /** Window lost focus: held keys and running gestures are gone. */
    blur(): void {
        this.space = false;
        this.fly.clear();
        this.flyFast = false;
        this.emitFly();
        this.abortGesture();
        this.gesture = null;
        this.touches.clear();
    }

    dispose(): void {
        const g = this.gesture;
        if (g?.kind === 'pending') this.clearLongPress(g);
        this.gesture = null;
    }

    /** §5: Esc cancels the running action; pressed again (nothing running) it clears the selection. */
    private escape(): boolean {
        if (this.abortGesture()) return true;
        this.emit({type: 'cancel'});
        if (this.options.hasSelection()) {
            this.emit({type: 'select', id: null, mode: 'replace', at: null});
            return true;
        }
        return false;
    }

    private emitFly(): void {
        const has = (...ids: string[]) => ids.some(id => this.fly.has(id));
        const axis = (plus: boolean, minus: boolean) => (plus ? 1 : 0) - (minus ? 1 : 0);
        const next = {
            forward: axis(has('KeyW', 'ArrowUp'), has('KeyS', 'ArrowDown')),
            right: axis(has('KeyD', 'ArrowRight'), has('KeyA', 'ArrowLeft')),
            up: axis(has('KeyE', 'Space'), has('KeyQ')),
            fast: this.flyFast
        };
        const last = this.lastFly;
        const moving = next.forward !== 0 || next.right !== 0 || next.up !== 0;
        const wasMoving = last.forward !== 0 || last.right !== 0 || last.up !== 0;
        if (!moving && !wasMoving) {
            this.lastFly = next;
            return;
        }
        if (next.forward === last.forward && next.right === last.right && next.up === last.up && next.fast === last.fast) return;
        this.lastFly = next;
        this.emit({type: 'fly', ...next});
    }

    private dispatchTable(k: KeyInput, inField: boolean): boolean {
        const o = this.options;
        for (const row of activeRows(o.mode, {graph: o.graph, viewOnly: o.viewOnly, wheel: o.wheel, camera: o.camera})) {
            const emitter = EMITTERS[row.id];
            if (!emitter || (inField && !row.inFields)) continue;
            if (!row.chords[o.mode]!.some(chord => chordMatches(chord, k))) continue;
            if (TOOL_ROWS.has(row.id) && this.roaming()) return true;
            if (k.repeat && !REPEATABLE.has(row.id)) return true;
            const action = emitter(k, this);
            if (!action) continue;
            this.emit(action);
            return true;
        }
        return false;
    }

    private emit(action: ViewportAction): void {
        this.options.onAction(action);
    }
}
