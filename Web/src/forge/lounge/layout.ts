import type {LoungeZone} from '../api-contract.ts';
import type {Facing} from './furniture.ts';

/**
 * The lounge map as data. Rendering (the build-time bake Tools/Pixel/lounge-bake.ts, scene.ts), navigation (geometry.ts), the room catalogue the server
 * enforces (room-catalogue.ts) and the layout check (layout-check.ts) read only this structure.
 *
 * World axes: u = Blender +X, v = Blender -Y, metres; the shared sprite camera (orthographic, pitch 60°,
 * yaw 45°) puts +u at screen down-right and +v at screen down-left, so the −u and −v walls are the tall back walls
 * and the +u and +v walls are the low cut-away walls on the camera side. Rooms are unions of axis-aligned
 * rectangles [u0, v0, u1, v1]; rectangle 0 may have cut corners.
 *
 * Furniture is placed by purpose, never by angle: a piece either stands with its back to a wall of a rectangle
 * (it then faces into the room) or stands free facing one of the four grid directions. Sizes come from
 * furniture.ts (the rendered model's real size), so a piece's footprint is exactly what is drawn.
 */
export type Rect = readonly [number, number, number, number];
type FloorStyle = 'plate' | 'warm' | 'tile' | 'lab' | 'raised' | 'concrete' | 'rubber';
export interface LayoutZone {
    id: LoungeZone;
    /** Painted ZONE number, as the game stencils it. */
    number: string;
    /** What the room is for, in one line (the layout is arranged around it). */
    purpose: string;
    accent: string;
    /** Lamp colour of the room (linear 0..1 multipliers). */
    light: readonly [number, number, number];
    rects: readonly Rect[];
    cut?: {back?: number; front?: number; left?: number; right?: number};
    floor: FloorStyle;
    /** Local point (rectangle 0) people gather around and arrive at. */
    focus: readonly [number, number];
    /** The drop shaft: an open pit in the floor (world rectangle) nobody can walk into; the drop cage hangs over it. */
    pit?: Rect;
    /** A sealed area inside the room nobody can walk into (glass cell). */
    sealed?: {u0: number; v0: number; u1: number; v1: number};
}
type CorridorKind = 'hall' | 'crawl';
export interface LayoutCorridor {
    id: string;
    from: LoungeZone;
    /** Null for a dead end. */
    to: LoungeZone | null;
    segments: readonly Rect[];
    /** A security door where the last segment enters `to`. */
    door: boolean;
    kind: CorridorKind;
}
interface LayoutLight {
    u: number;
    v: number;
    intensity: number;
    radius: number;
    flicker?: boolean;
}
type LayoutDecal =
    | {type: 'stain'; zone: LoungeZone; u: number; v: number; r: number}
    | {type: 'cable'; points: readonly (readonly [number, number])[]}
    /** A painted floor line along v at world u (a forklift lane). */
    | {type: 'lane'; zone: LoungeZone; u: number; v0: number; v1: number};
/**
 * What a prop opens on this screen only: the outfit (wardrobe), the gear (rack), the find-player board and the
 * containment showcase. Sitting, lying down, typing, eating, drinking, taking supplies and hacking belong to the
 * server's room points and containers (`place`), never to a prop kind. Every use happens only after the figure
 * has walked to the prop.
 */
const propUses = ['wardrobe', 'rack', 'board', 'showcase'] as const;
export type PropUse = (typeof propUses)[number];
interface PropOptions {
    /** Height above the floor (things standing on a table or hanging on a wall); a lifted piece is walked under. */
    lift?: number;
    /** What the prop opens on this screen; none makes it decoration (unless it stands for a `place`). */
    use?: readonly PropUse[];
    /**
     * The server room point(s) or container this prop stands for. A piece with several seats or beds names them
     * `<place>-<seat name>` (furniture.ts); a terminal, counter or box is the bare id.
     */
    place?: string;
    /** A stable name for a prop that is one of a kind (the board, the showcase, the rack, the wardrobe). */
    id?: string;
    /** Floor clutter people step over (a rug, a bag). */
    walkable?: boolean;
    /** Drawn before everyone else in its room (a rug; the contents of the sealed glass cell). */
    drawFirst?: boolean;
    /** The rectangle of the zone the coordinates are measured in; 0 by default. */
    rect?: number;
}
/** A wall of a rectangle: the piece stands with its back against it, `along` metres from the rectangle's low corner. */
interface WallPlacement {
    wall: '-u' | '-v' | '+u' | '+v';
    along: number;
}
/** A free-standing piece: its centre (metres from the rectangle's low corner) and the way its front faces. */
interface FreePlacement {
    u: number;
    v: number;
    facing: Facing;
}
interface LayoutProp {
    slug: string;
    at: WallPlacement | FreePlacement;
    options: PropOptions;
}
export interface LoungeLayout {
    zones: readonly LayoutZone[];
    corridors: readonly LayoutCorridor[];
    lights: readonly LayoutLight[];
    decals: readonly LayoutDecal[];
    /** Props by zone. */
    props: Readonly<Record<string, readonly LayoutProp[]>>;
}

const zones: LayoutZone[] = [
    {
        id: 'drop',
        number: '001',
        purpose: 'Arrive by the elevator and find a team at the board.',
        accent: '#d6a34b',
        light: [1.0, 0.8, 0.52],
        rects: [[-9.5, 2, 3.5, 15]],
        cut: {back: 2.2},
        floor: 'plate',
        focus: [11.0, 5.6],
        pit: [-6.6, 5.2, 0, 11.8]
    },
    {
        id: 'lounge',
        number: '002',
        purpose: 'Sit together: the TV corner, the dining table and the kitchen alcove; the sleeping quarters behind their own door.',
        accent: '#c5b89c',
        light: [1.0, 0.76, 0.48],
        rects: [
            [9.5, 8.5, 21.5, 20.5],
            [23.7, 20, 30.5, 27],
            [17.5, 4.6, 21.5, 8.5]
        ],
        floor: 'warm',
        focus: [6.0, 9.6]
    },
    {
        id: 'mapping',
        number: '003',
        purpose: 'Plan levels around the map table.',
        accent: '#63a8b7',
        light: [0.7, 0.92, 1.0],
        rects: [[24, 5.9, 32, 13.9]],
        cut: {back: 1.8, front: 1.8, left: 1.8, right: 1.8},
        floor: 'tile',
        focus: [4.2, 6.6]
    },
    {
        id: 'armory',
        number: '004',
        purpose: 'Change gear at the locker and work on weapons at the bench.',
        accent: '#b97545',
        light: [1.0, 0.72, 0.48],
        rects: [
            [8, -4, 16, 1.5],
            [12.5, 1.5, 16, 4]
        ],
        floor: 'tile',
        focus: [4.0, 2.8]
    },
    {
        id: 'containment',
        number: '005',
        purpose: 'Look at the contained specimens and run lab work.',
        accent: '#8fa66b',
        light: [0.72, 1.0, 0.62],
        rects: [[24.5, -4.7, 33.5, 3.3]],
        floor: 'lab',
        focus: [5.6, 4.4],
        sealed: {u0: 24.5, v0: -4.7, u1: 28, v1: -1.2}
    },
    {
        id: 'terminal',
        number: '006',
        purpose: 'Use the terminals.',
        accent: '#739ac1',
        light: [0.62, 0.8, 1.0],
        rects: [[18, 28, 23.5, 34]],
        floor: 'raised',
        focus: [3.4, 3.0]
    },
    {
        id: 'storage',
        number: '007',
        purpose: 'Store supplies: lockers and generators along the wall, a clear lane, locked boxes to hack.',
        accent: '#b5a564',
        light: [0.95, 0.88, 0.62],
        rects: [[33, 15, 38, 33]],
        floor: 'concrete',
        focus: [2.6, 8.0]
    },
    {
        id: 'broadcast',
        number: '008',
        purpose: 'Broadcast from the radio desk.',
        accent: '#9a86af',
        light: [0.86, 0.72, 1.0],
        rects: [[11, 30, 16, 36]],
        floor: 'rubber',
        focus: [2.6, 3.0]
    },
    {
        id: 'community',
        number: '009',
        purpose: 'Read the notices on the one big board and meet in front of it.',
        accent: '#74a49a',
        light: [0.68, 1.0, 0.9],
        rects: [[-2, 17, 6.5, 28]],
        cut: {front: 2.5},
        floor: 'tile',
        focus: [4.6, 8.4]
    }
];

const corridors: LayoutCorridor[] = [
    {id: 'drop-lounge', from: 'drop', to: 'lounge', segments: [[3.5, 9.2, 9.5, 11.2]], door: true, kind: 'hall'},
    {id: 'armory-lounge', from: 'armory', to: 'lounge', segments: [[13.5, 4, 15.5, 8.5]], door: true, kind: 'hall'},
    {id: 'community-lounge', from: 'community', to: 'lounge', segments: [[6.5, 17.8, 9.5, 19.8]], door: true, kind: 'hall'},
    {id: 'lounge-mapping', from: 'lounge', to: 'mapping', segments: [[21.5, 9.5, 24, 11.5]], door: true, kind: 'hall'},
    {id: 'armory-containment', from: 'armory', to: 'containment', segments: [[16, -0.5, 24.5, 1.5]], door: true, kind: 'hall'},
    {id: 'lounge-terminal', from: 'lounge', to: 'terminal', segments: [[18.2, 20.5, 20.2, 28]], door: true, kind: 'hall'},
    // The sleeping quarters: a room of the lounge behind its own door.
    {
        id: 'lounge-dorm',
        from: 'lounge',
        to: 'lounge',
        segments: [
            [21.5, 16.5, 24, 18.5],
            [24, 16.5, 26, 20]
        ],
        door: true,
        kind: 'hall'
    },
    {
        id: 'mapping-storage',
        from: 'mapping',
        to: 'storage',
        segments: [
            [27, 13.9, 29, 18.5],
            [29, 16.5, 33, 18.5]
        ],
        door: true,
        kind: 'hall'
    },
    {id: 'broadcast-terminal', from: 'broadcast', to: 'terminal', segments: [[16, 30.5, 18, 32.5]], door: true, kind: 'hall'},
    {
        id: 'community-broadcast',
        from: 'community',
        to: 'broadcast',
        segments: [
            [2, 28, 4, 32],
            [4, 30, 11, 32]
        ],
        door: false,
        kind: 'crawl'
    }
];

const lights: LayoutLight[] = [
    {u: 1.8, v: 8.5, intensity: 0.9, radius: 3.6},
    {u: -8.0, v: 8.5, intensity: 0.7, radius: 3.2},
    {u: -3.3, v: 3.6, intensity: 0.85, radius: 3.6},
    {u: -3.3, v: 13.4, intensity: 0.85, radius: 3.6},
    {u: 5.0, v: 6.4, intensity: 0.5, radius: 2.6},
    {u: 12.0, v: 14.5, intensity: 1.05, radius: 3.9},
    {u: 17.6, v: 12.6, intensity: 0.95, radius: 3.6},
    {u: 20.2, v: 16.8, intensity: 0.55, radius: 3.0},
    {u: 19.5, v: 6.5, intensity: 0.85, radius: 3.2, flicker: true},
    {u: 27.1, v: 23.5, intensity: 0.8, radius: 3.9},
    {u: 28.2, v: 9.4, intensity: 1.15, radius: 4.0},
    {u: 30.0, v: 6.8, intensity: 0.5, radius: 2.6},
    {u: 11.0, v: -2.0, intensity: 1.0, radius: 3.6},
    {u: 14.5, v: 1.5, intensity: 0.7, radius: 3.0},
    {u: 26.2, v: -3.0, intensity: 0.9, radius: 2.6},
    {u: 30.6, v: 0.0, intensity: 0.85, radius: 3.6},
    {u: 21.2, v: 29.6, intensity: 0.9, radius: 2.8},
    {u: 20.4, v: 32.6, intensity: 0.6, radius: 2.6},
    {u: 35.4, v: 16.8, intensity: 0.85, radius: 3.0},
    {u: 35.4, v: 23.5, intensity: 0.7, radius: 2.8, flicker: true},
    {u: 35.6, v: 30.5, intensity: 0.75, radius: 3.0},
    {u: 13.5, v: 32.6, intensity: 0.95, radius: 3.4},
    {u: 0.6, v: 21.8, intensity: 1.1, radius: 4.0},
    {u: 4.2, v: 26.0, intensity: 0.55, radius: 2.6}
];

const decals: LayoutDecal[] = [
    {type: 'stain', zone: 'storage', u: 36.2, v: 16.8, r: 0.8},
    {type: 'stain', zone: 'armory', u: 9.4, v: -1.3, r: 0.6},
    {
        type: 'cable',
        points: [
            [24.25, 6.5],
            [27.5, 6.15],
            [31.0, 6.15]
        ]
    },
    {
        type: 'cable',
        points: [
            [18.3, 28.25],
            [23.2, 28.25]
        ]
    },
    {
        type: 'cable',
        points: [
            [11.25, 30.3],
            [15.6, 30.3]
        ]
    },
    {
        type: 'cable',
        points: [
            [-1.75, 17.5],
            [-1.75, 26.0]
        ]
    },
    {type: 'lane', zone: 'storage', u: 34.8, v0: 16.0, v1: 32.5},
    {type: 'lane', zone: 'storage', u: 36.4, v0: 16.0, v1: 32.5}
];

type Options = PropOptions;
/** Back against a wall of the rectangle, facing into the room. */
const wall = (slug: string, side: WallPlacement['wall'], along: number, options: Options = {}): LayoutProp => ({slug, at: {wall: side, along}, options});
/** Free-standing, centre (u, v), front facing `facing`. */
const free = (slug: string, u: number, v: number, facing: Facing, options: Options = {}): LayoutProp => ({slug, at: {u, v, facing}, options});
const W: Options = {walkable: true};
/** Standing on something `lift` metres high (a table top, a cabinet). */
const on = (lift: number, options: Options = {}): Options => ({lift, ...options});
const P = (place: string, options: Options = {}): Options => ({place, ...options});

const props: Record<string, LayoutProp[]> = {
    drop: [
        // The vanilla drop elevator (ElevatorCageOpen) at its true size, centred over the pit.
        free('drop-cage', 6.2, 6.5, '+v'),
        wall('cork-board-stand', '-v', 11.0, {use: ['board'], id: 'board'}),
        wall('two-seat-bench', '-v', 8.8, P('drop-bench')),
        wall('water-bottle-crate', '-v', 7.6, P('drop-water')),
        wall('hard-transport-case', '-u', 11.2),
        free('duffel-bag', 1.4, 11.3, '+u', W)
    ],
    lounge: [
        // The TV corner: the set on a low cabinet against the back wall, the sofa facing it, an armchair and a second sofa round the table.
        wall('tv-stand-cabinet', '-u', 6.0),
        free('wall-crt-tv', 0.3, 6.0, '+u', on(0.622)),
        free('large-red-rug', 2.5, 5.8, '+u', {walkable: true, drawFirst: true}),
        free('coffee-table', 2.5, 6.0, '+u'),
        free('chess-board', 2.5, 5.8, '+u', on(0.318)),
        free('book-stack', 2.45, 6.3, '+u', on(0.318)),
        free('worn-sofa', 4.1, 6.0, '-u', P('lounge-sofa-a')),
        free('armchair', 2.5, 4.3, '+v', P('lounge-armchair')),
        free('worn-sofa', 2.5, 7.75, '-v', P('lounge-sofa-b')),
        free('floor-lamp', 4.3, 4.3, '+v'),
        // The dining table with its two benches, and the snack machine by the kitchen alcove.
        free('dining-table-benches', 8.0, 6.5, '+v', P('lounge-dining')),
        wall('snack-vending-machine', '-v', 7.4, P('lounge-vending')),
        free('potted-plant-can', 11.7, 11.7, '-u'),
        // The kitchen alcove (rectangle 3): counter and fridge against its back wall.
        wall('kitchen-sink-counter', '-v', 1.0, P('lounge-kitchen', {rect: 2})),
        free('drip-coffee-machine', 1.0, 0.3, '+v', on(0.9, {rect: 2})),
        wall('mini-fridge', '-v', 1.95, P('lounge-fridge', {rect: 2})),
        wall('water-cooler', '-v', 3.2, {rect: 2}),
        // The sleeping quarters (rectangle 2): bunks with their heads to the back wall, cots with theirs to the far wall.
        free('bunk-bed', 1.02, 2.6, '+v', P('dorm-bunk-a', {rect: 1})),
        free('bunk-bed', 1.02, 5.0, '+v', P('dorm-bunk-b', {rect: 1})),
        free('folding-camp-cot', 5.83, 3.0, '+v', P('dorm-cot-a', {rect: 1})),
        free('folding-camp-cot', 5.83, 4.9, '+v', P('dorm-cot-b', {rect: 1})),
        wall('wardrobe-jumpsuit', '-v', 4.2, {use: ['wardrobe'], id: 'wardrobe', rect: 1}),
        free('duffel-bag', 5.8, 5.95, '-v', {walkable: true, rect: 1}),
        wall('hard-transport-case', '+v', 3.4, {rect: 1})
    ],
    mapping: [
        free('map-table-clamp-lamp', 4.4, 4.0, '+v'),
        free('folding-metal-chair', 2.55, 4.0, '+u', P('mapping-chair-a')),
        free('folding-metal-chair', 4.4, 5.35, '-v', P('mapping-chair-b')),
        free('folding-metal-chair', 4.4, 2.65, '+v', P('mapping-chair-c')),
        wall('rolling-whiteboard', '-v', 3.2),
        wall('cork-board-stand', '-v', 5.2)
    ],
    armory: [
        // Stand-up equipment (workbench, glovebox, terminals) has no chair in front of it.
        wall('armory-workbench', '-v', 1.2),
        wall('gun-locker-cabinet', '-v', 3.4, {use: ['rack'], id: 'rack'}),
        wall('gas-mask-wall-cabinet', '-v', 5.6, on(0.9)),
        wall('hard-transport-case', '-u', 2.4),
        wall('resource-box', '-u', 4.2, P('armory-rations'))
    ],
    containment: [
        free('specimen-pod-window', 1.75, 1.75, '+v', {drawFirst: true, use: ['showcase'], id: 'showcase'}),
        wall('first-aid-cabinet', '-v', 4.3, on(1.0)),
        wall('glovebox-stand', '-v', 5.5),
        wall('lab-centrifuge', '-v', 6.75),
        wall('safety-shower-eyewash', '-v', 7.9),
        wall('biohazard-drums', '+u', 6.5)
    ],
    terminal: [wall('terminal-floor', '-v', 3.2, P('terminal-a')), wall('terminal-floor', '-v', 4.25, P('terminal-b'))],
    storage: [
        wall('resource-locker', '-u', 5.0),
        wall('resource-locker', '-u', 6.1),
        wall('resource-locker', '-u', 7.2),
        wall('diesel-generator', '-u', 9.3),
        wall('generator-machine', '-u', 15.2),
        wall('resource-box-small-locked', '+u', 6.0, P('storage-box-a')),
        wall('resource-box-small-locked', '+u', 7.2, P('storage-box-b')),
        wall('cable-reels-junction-box', '+u', 11.0)
    ],
    broadcast: [
        wall('tv-stand-cabinet', '-v', 2.4),
        free('cassette-radio', 2.05, 0.25, '+v', on(0.622)),
        free('desk-microphone', 2.75, 0.3, '+v', on(0.622)),
        free('folding-metal-chair', 2.4, 1.15, '-v', P('broadcast-chair')),
        wall('field-radio', '-v', 3.4),
        wall('speaker-horn-pole', '-u', 4.2)
    ],
    community: [
        wall('tech-display-4x3', '-u', 5.45, {use: ['board'], id: 'hall-board'}),
        free('folding-metal-chair', 2.4, 4.1, '-u', P('community-chair-a')),
        free('folding-metal-chair', 2.4, 5.45, '-u', P('community-chair-b')),
        free('folding-metal-chair', 2.4, 6.8, '-u', P('community-chair-c')),
        free('folding-metal-chair', 3.6, 4.75, '-u', P('community-chair-d')),
        free('folding-metal-chair', 3.6, 6.15, '-u', P('community-chair-e')),
        wall('water-cooler', '-v', 6.6)
    ]
};

export const loungeLayout: LoungeLayout = {zones, corridors, lights, decals, props};
