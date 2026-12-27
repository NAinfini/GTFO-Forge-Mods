// The standard actions every editor viewport receives (FORGE-FRAMEWORK §3.6). Editors subscribe to these
// and never listen to the keyboard, mouse, wheel, trackpad or touch screen themselves.

export type ViewportMode = '2d' | '3d';
export interface Point {
    x: number;
    y: number;
}
export interface Rect {
    x: number;
    y: number;
    width: number;
    height: number;
}

/** What lies under a point, answered by the editor. Coordinates are relative to the viewport element. */
export type Hit =
    | {kind: 'empty'}
    | {kind: 'object'; id: string; selected: boolean}
    /** A 3D transform handle of object `id`; dragging it is locked to `axis` (an axis or plane name). */
    | {kind: 'handle'; id: string; axis: string}
    /** Behaviour canvas only: a card port and a wire. */
    | {kind: 'port'; id: string}
    | {kind: 'wire'; id: string};

type GesturePhase = 'start' | 'update' | 'end' | 'cancel';
export type NudgeAxis = 'x' | 'y' | 'z';
type Tool = 'select' | 'move' | 'rotate' | 'scale';
export interface Modifiers {
    shift: boolean;
    ctrl: boolean;
    alt: boolean;
}

export type ViewportAction =
    | {type: 'navigate'; active: boolean}
    /** Content displacement in screen pixels: dragging right moves the content right. */
    | {type: 'pan'; dx: number; dy: number; source: 'drag' | 'keyboard' | 'wheel' | 'touch'}
    /** 3D camera flight: WASD, Space/E up, Q down while the right button is held.
     *  Sent whenever the held keys change; all zero means stop. */
    | {type: 'fly'; forward: number; right: number; up: number; fast: boolean}
    /** Wheel while flying changes movement speed without moving the camera. */
    | {type: 'flySpeed'; factor: number}
    /** 3D: turn the camera around the selection, or the screen centre when nothing is selected. */
    | {type: 'orbit'; dx: number; dy: number; pivot: 'selection' | 'center'}
    /** 3D: look around in place (right drag or locked pointer while roaming). */
    | {type: 'look'; dx: number; dy: number}
    /** factor > 1 zooms in. `at` is the pointer (zoom about it / push toward it); null is the view centre. */
    | {type: 'zoom'; factor: number; at: Point | null; source: 'wheel' | 'keyboard' | 'pinch'}
    /** id null clears the selection (click on empty space, or Esc). toggle = Shift or Ctrl click. */
    | {type: 'select'; id: string | null; mode: 'replace' | 'toggle'; at: Point | null}
    /** 2D: Shift or Ctrl adds to the selection. 3D (the drag already needs Shift): Ctrl adds. */
    | {type: 'boxSelect'; phase: GesturePhase; rect: Rect; mode: 'replace' | 'add'}
    /** Dragging object `id` (with the rest of the selection). `vertical` is the 3D Alt drag; `handle` is the
     *  locked axis when a transform handle is dragged. Shift in `modifiers` snaps rotation to 15° steps. */
    | {
          type: 'move';
          phase: GesturePhase;
          id: string;
          handle: string | null;
          vertical: boolean;
          dx: number;
          dy: number;
          totalDx: number;
          totalDy: number;
          at: Point;
          modifiers: Modifiers;
      }
    /** Alt+arrows (and 3D Alt+PgUp/PgDn); amount is ±1, or ±10 with Shift. Screen-relative axes:
     *  2D x right, y down; 3D x right, z forward (away from the camera), y up. */
    | {type: 'nudge'; axis: NudgeAxis; amount: number}
    /** 3D tool: Q select, W move, E rotate, R scale. Only while not roaming (the letters fly then). */
    | {type: 'tool'; tool: Tool}
    /** Open "search and place" by double-clicking empty space in 2D. */
    | {type: 'add'; at: Point | null; source: 'doubleClick'}
    | {type: 'delete'}
    | {type: 'undo'}
    | {type: 'redo'}
    | {type: 'copy'}
    | {type: 'cut'}
    | {type: 'duplicate'}
    | {type: 'selectAll'}
    /** Paste at the pointer when it is over the viewport, otherwise in place. */
    | {type: 'paste'; at: Point | null}
    /** F: the selection, or everything when nothing is selected. Home: everything. */
    | {type: 'focus'; target: 'selection' | 'all'}
    /** Right click without dragging, or a touch long press. */
    | {type: 'menu'; at: Point; hit: Hit}
    | {type: 'rename'}
    | {type: 'save'}
    | {type: 'help'}
    /** Escape cancels an editor-owned drag or temporary tool. */
    | {type: 'cancel'}
    /** Behaviour canvas: drag a wire out of a port. `target` is the port under the pointer, if any. */
    | {type: 'connect'; phase: GesturePhase; from: string; at: Point; target: string | null}
    /** Behaviour canvas: Alt+click on a wire. */
    | {type: 'deleteWire'; id: string}
    /** Behaviour canvas: Ctrl+right drag draws a cutting line; the editor removes the wires it crosses. */
    | {type: 'cutWires'; phase: GesturePhase; path: Point[]}
    /** Behaviour canvas: Shift+F puts the selection in a frame (F is focus everywhere). */
    | {type: 'frame'}
    /** Sent once per controller, the first time wheel input looks like a trackpad. */
    | {type: 'trackpadDetected'};

export interface ViewportInputOptions {
    mode: ViewportMode;
    /** Scene cameras look/fly; model cameras orbit. */
    camera?: 'scene' | 'model';
    boxSelect?: boolean;
    /** Behaviour canvas: ports, wires, Alt+click and Ctrl+right drag on wires, Shift+F frame. */
    graph?: boolean;
    /** Phone editors: look, inspect and change values, but never place, move, connect or delete (§5, §10). */
    viewOnly?: boolean;
    /** Settings → controls: the wheel zooms (default) or pans; when it pans, Ctrl+wheel zooms. */
    wheel?: 'zoom' | 'pan';
    hitTest(point: Point): Hit;
    hasSelection(): boolean;
    onAction(action: ViewportAction): void;
}
