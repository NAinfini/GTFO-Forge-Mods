// The §5 operation table as data. The controller dispatches every discrete key shortcut from these chords,
// and the `?` sheet is generated from the same rows, so the sheet cannot drift from what the keys do.

import type {ViewportMode} from './actions.ts';

/** Pointer, wheel and touch gestures; the sheet shows them with caller-supplied words. */
export const GESTURE_TOKENS = [
    'LeftClick',
    'LeftDrag',
    'MiddleDrag',
    'RightClick',
    'RightDrag',
    'RightHold',
    'Wheel',
    'DoubleClick',
    'Arrows',
    'LongPress',
    'OneFingerDrag',
    'TwoFingerDrag',
    'Pinch',
    'PortDrag',
    'WireClick'
] as const;
export type GestureToken = (typeof GESTURE_TOKENS)[number];
/** A chord is a list of tokens pressed together: modifiers first, then one key or gesture. Keys are keycap names. */
export type Chord = readonly string[];

export const SHORTCUT_GROUPS = ['view', 'select', 'edit', 'graph', 'general'] as const;
export type ShortcutGroup = (typeof SHORTCUT_GROUPS)[number];

export interface ShortcutRowSpec {
    id: string;
    group: ShortcutGroup;
    /** Chords per mode; a mode without chords does not have the row. */
    chords: Partial<Record<ViewportMode, readonly Chord[]>>;
    /** Changes the document: hidden and disabled when the viewport is view only (phones). */
    edit?: boolean;
    camera?: 'scene' | 'model';
    /** Behaviour canvas only. */
    graph?: boolean;
    /** Only when the wheel zooms (default) or only when it pans (Settings → controls). */
    wheel?: 'zoom' | 'pan';
    /** Also works while typing in a text field (everything else is left to the field). */
    inFields?: boolean;
}

const both = (...chords: Chord[]) => ({'2d': chords, '3d': chords});

const SHORTCUT_ROWS: readonly ShortcutRowSpec[] = [
    {id: 'pan', group: 'view', chords: {'2d': [['MiddleDrag'], ['Arrows'], ['Space', 'LeftDrag']], '3d': [['MiddleDrag']]}},
    {id: 'wheelPan', group: 'view', wheel: 'pan', chords: both(['Wheel'])},
    // 仅按住右键时 WASD 飞行、Space/E 上升、Q 下降、Shift 加速。
    // 没有漫游时这些字母是工具键（Q/W/E/R）；方向键也只在右键按住时飞行。
    {
        id: 'fly',
        group: 'view',
        camera: 'scene',
        chords: {
            '3d': [
                ['RightHold', 'W'],
                ['RightHold', 'A'],
                ['RightHold', 'S'],
                ['RightHold', 'D']
            ]
        }
    },
    {
        id: 'flyVertical',
        group: 'view',
        camera: 'scene',
        chords: {
            '3d': [
                ['RightHold', 'Space'],
                ['RightHold', 'E'],
                ['RightHold', 'Q']
            ]
        }
    },
    {id: 'flyFast', group: 'view', camera: 'scene', chords: {'3d': [['RightHold', 'Shift']]}},
    {id: 'orbit', group: 'view', camera: 'model', chords: {'3d': [['RightDrag']]}},
    {id: 'look', group: 'view', camera: 'scene', chords: {'3d': [['RightDrag']]}},
    {id: 'zoom', group: 'view', wheel: 'zoom', chords: {'2d': [['Wheel'], ['+'], ['-']], '3d': [['Wheel']]}},
    {id: 'zoom', group: 'view', wheel: 'pan', chords: {'2d': [['Ctrl', 'Wheel'], ['+'], ['-']], '3d': [['Ctrl', 'Wheel']]}},
    {id: 'focus', group: 'view', chords: both(['F'])},
    {id: 'focusAll', group: 'view', chords: both(['Home'])},
    {id: 'touchPan', group: 'view', chords: {'2d': [['TwoFingerDrag'], ['OneFingerDrag']], '3d': [['TwoFingerDrag']]}},
    {id: 'touchZoom', group: 'view', chords: both(['Pinch'])},
    {id: 'touchOrbit', group: 'view', chords: {'3d': [['TwoFingerDrag']]}},

    {id: 'select', group: 'select', chords: both(['LeftClick'])},
    {id: 'selectToggle', group: 'select', chords: both(['Shift', 'LeftClick'], ['Ctrl', 'LeftClick'])},
    {id: 'boxSelect', group: 'select', chords: {'2d': [['LeftDrag'], ['Shift', 'LeftDrag']], '3d': [['Shift', 'LeftDrag']]}},
    {id: 'selectAll', group: 'select', edit: true, chords: both(['Ctrl', 'A'])},
    {id: 'cancel', group: 'select', chords: both(['Esc'])},

    {id: 'moveObject', group: 'edit', edit: true, chords: {'2d': [['LeftDrag']]}},
    {id: 'moveSelected', group: 'edit', edit: true, chords: {'3d': [['LeftDrag']]}},
    {id: 'nudge', group: 'edit', edit: true, chords: both(['Alt', 'Arrows'], ['Alt', 'Shift', 'Arrows'])},
    {
        id: 'moveVertical',
        group: 'edit',
        edit: true,
        chords: {
            '3d': [
                ['Alt', 'LeftDrag'],
                ['Alt', 'PageUp'],
                ['Alt', 'PageDown']
            ]
        }
    },
    {id: 'toolSelect', group: 'edit', chords: {'3d': [['Q']]}},
    {id: 'toolMove', group: 'edit', edit: true, chords: {'3d': [['W']]}},
    {id: 'toolRotate', group: 'edit', edit: true, chords: {'3d': [['E']]}},
    {id: 'toolScale', group: 'edit', edit: true, chords: {'3d': [['R']]}},
    {id: 'rotateSnap', group: 'edit', edit: true, chords: {'3d': [['Shift', 'LeftDrag']]}},
    {id: 'add', group: 'edit', edit: true, chords: {'2d': [['DoubleClick']]}},
    {id: 'copy', group: 'edit', chords: both(['Ctrl', 'C'])},
    {id: 'cut', group: 'edit', edit: true, chords: both(['Ctrl', 'X'])},
    {id: 'paste', group: 'edit', edit: true, chords: both(['Ctrl', 'V'])},
    {id: 'duplicate', group: 'edit', edit: true, chords: both(['Ctrl', 'D'])},
    {id: 'delete', group: 'edit', edit: true, chords: both(['Delete'], ['Backspace'])},
    {id: 'undo', group: 'edit', chords: both(['Ctrl', 'Z'])},
    {id: 'redo', group: 'edit', chords: both(['Ctrl', 'Shift', 'Z'], ['Ctrl', 'Y'])},

    {id: 'connect', group: 'graph', edit: true, graph: true, chords: {'2d': [['PortDrag']]}},
    {id: 'deleteWire', group: 'graph', edit: true, graph: true, chords: {'2d': [['Alt', 'WireClick']]}},
    {id: 'cutWires', group: 'graph', edit: true, graph: true, chords: {'2d': [['Ctrl', 'RightDrag']]}},
    {id: 'frame', group: 'graph', edit: true, graph: true, chords: {'2d': [['Shift', 'F']]}},

    {id: 'menu', group: 'general', chords: {'2d': [['RightClick'], ['LongPress'], ['Shift', 'F10']], '3d': [['LongPress'], ['Shift', 'F10']]}},
    {id: 'rename', group: 'general', edit: true, chords: both(['F2'])},
    {id: 'save', group: 'general', inFields: true, chords: both(['Ctrl', 'S'])},
    {id: 'help', group: 'general', chords: both(['?'])}
];

/** Every row id, once; callers type their label maps with it. */
export const SHORTCUT_ROW_IDS = [...new Set(SHORTCUT_ROWS.map(row => row.id))];

export interface ShortcutFlags {
    camera?: 'scene' | 'model';
    graph?: boolean;
    viewOnly?: boolean;
    wheel?: 'zoom' | 'pan';
}

/** Row specs that apply to one viewport configuration, in table order. */
export function activeRows(mode: ViewportMode, flags: ShortcutFlags): ShortcutRowSpec[] {
    const wheel = flags.wheel ?? 'zoom';
    return SHORTCUT_ROWS.filter(
        row =>
            (row.chords[mode]?.length ?? 0) > 0 &&
            (row.camera === undefined || row.camera === (flags.camera ?? 'scene')) &&
            (!row.graph || flags.graph === true) &&
            (!row.edit || flags.viewOnly !== true) &&
            (row.wheel === undefined || row.wheel === wheel)
    );
}

interface ShortcutRow {
    id: string;
    chords: readonly Chord[];
}
export interface ShortcutSection {
    group: ShortcutGroup;
    rows: ShortcutRow[];
}

/** The `?` sheet for one viewport configuration: sections in group order, empty groups left out. */
export function shortcutSheet(mode: ViewportMode, flags: ShortcutFlags): ShortcutSection[] {
    const rows = activeRows(mode, flags);
    return SHORTCUT_GROUPS.map(group => ({group, rows: rows.filter(row => row.group === group).map(row => ({id: row.id, chords: row.chords[mode]!}))})).filter(
        section => section.rows.length > 0
    );
}

export function isGestureToken(token: string): token is GestureToken {
    return (GESTURE_TOKENS as readonly string[]).includes(token);
}
