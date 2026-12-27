/**
 * What every lounge prop is, physically: its size, which way its model faces, and where people sit or lie on
 * it. Placement (layout.ts → props.ts), walking, drawing and the server's seats, beds, terminals and boxes all
 * read this one table, so a seat is always where the furniture's own seat is.
 *
 * Model frame: x = the model's width axis, y = its front axis (+y is the side people use), metres from the
 * model's ground centre. At yaw 0 the model's +y faces world +v and its +x lies along world +u.
 */

/** A world direction on the floor grid. */
export type Facing = '+u' | '-u' | '+v' | '-v';
/** Yaw in degrees of each facing (counter-clockwise from above, 0 = facing +v), as the sprite directions use it. */
export const facingDegrees: Readonly<Record<Facing, number>> = {'+v': 0, '+u': 90, '-v': 180, '-u': 270};

/** One place a person takes on a piece of furniture, in the model frame. */
interface RestPlace {
    /** Suffix of the server point id (`<place>-<name>`); a piece with one place uses the bare id. */
    name: string;
    x: number;
    y: number;
    /**
     * Height of the surface the figure rests on: a seat's cushion top (the sitter's hips go there, whatever the clip's
     * own hip height) or a bed's mattress top. Measured on the model the sprite is rendered from.
     */
    z: number;
    /** Seat: quarter turns from the model front the sitter faces (a bench along a table faces the table). */
    turn?: 0 | 1 | 2 | 3;
    /** Bed: the pillow end along the model x axis (+1 or −1); the body lies along x with the feet towards the other end. */
    head?: 1 | -1;
}
interface FurnitureSpec {
    /** Width (model x), depth (model y), height in metres: the rendered model's size from the sprite manifest (`sizeM`). */
    size: readonly [number, number, number];
    /** Quarter turns from the sprite's direction 0 to the model's front, for a model whose front is not its +Z. */
    front?: 0 | 1 | 2 | 3;
    seats?: readonly RestPlace[];
    beds?: readonly RestPlace[];
    /** It looks like a screen people type on: it must stand for a terminal. */
    screen?: true;
    /** People eat and drink what they carry here. */
    kitchen?: true;
    /**
     * Faces people lean on, relative to the way the piece faces (`sides` is both faces across it). Whether a face
     * gets a lean spot is decided by the room around it (lean.ts): clear floor, no wall, door or other use in the way.
     */
    lean?: readonly ('front' | 'back' | 'sides')[];
}

const seat = (x: number, y: number, z: number, name = '', turn: 0 | 1 | 2 | 3 = 0): RestPlace => ({name, x, y, z, turn});
/**
 * Sizes are the sprite manifest's `sizeM` of each set (the layout check fails when one differs). Seats sit on
 * the cushion centre (a little in front of the middle, away from the backrest); beds lie along their long side.
 */
export const furniture: Readonly<Record<string, FurnitureSpec>> = {
    // Arrival
    'drop-cage': {size: [6.636, 6.636, 8.136]},
    'cork-board-stand': {size: [0.986, 0.594, 1.8]},
    'two-seat-bench': {size: [1.4, 0.57, 0.869], seats: [seat(-0.35, 0.06, 0.5, '1'), seat(0.35, 0.06, 0.5, '2')]},
    'water-bottle-crate': {size: [0.254, 0.45, 0.219]},
    'hard-transport-case': {size: [0.848, 0.821, 1.047], lean: ['front', 'sides']},
    'duffel-bag': {size: [0.597, 0.666, 0.346]},
    // Lounge
    'tv-stand-cabinet': {size: [1.2, 0.51, 0.622]},
    'wall-crt-tv': {size: [0.532, 0.584, 0.671]},
    'coffee-table': {size: [1.1, 0.642, 0.318]},
    'large-red-rug': {size: [2.374, 0.9, 0.028]},
    'worn-sofa': {size: [2.1, 0.864, 0.823], seats: [seat(-0.62, 0.08, 0.47, '1'), seat(0, 0.08, 0.47, '2'), seat(0.62, 0.08, 0.47, '3')]},
    armchair: {size: [0.802, 0.778, 0.777], seats: [seat(0, 0.1, 0.41)]},
    'floor-lamp': {size: [0.343, 0.698, 1.6]},
    'potted-plant-can': {size: [0.181, 0.124, 0.4]},
    'book-stack': {size: [0.23, 0.242, 0.276]},
    'chess-board': {size: [0.362, 0.46, 0.151]},
    // The benches run along the table's long (y) side: two people per bench, each facing the table (the −x bench is
    // the taller one).
    'dining-table-benches': {
        size: [1.166, 2, 0.65],
        seats: [seat(-0.46, -0.45, 0.4, '1', 1), seat(-0.46, 0.45, 0.4, '2', 1), seat(0.46, -0.45, 0.4, '3', 3), seat(0.46, 0.45, 0.4, '4', 3)]
    },
    'kitchen-sink-counter': {size: [0.782, 0.85, 0.9], kitchen: true, lean: ['sides']},
    'mini-fridge': {size: [0.51, 0.73, 0.85], lean: ['sides']},
    'drip-coffee-machine': {size: [0.216, 0.368, 0.5]},
    'snack-vending-machine': {size: [0.84, 0.552, 1.8], lean: ['sides']},
    // Sleeping quarters: the bunk's pillows are at its −x end, the cot's at its +x end. A bed's z is the mattress
    // surface at its rest point: the lying figure's body-contact plane is drawn there.
    'bunk-bed': {
        size: [2, 1.338, 2.048],
        beds: [
            {name: 'low', x: 0, y: 0, z: 0.75, head: -1},
            {name: 'up', x: 0, y: 0, z: 1.85, head: -1}
        ]
    },
    'folding-camp-cot': {size: [1.9, 0.73, 0.589], beds: [{name: '', x: 0, y: 0, z: 0.483, head: 1}]},
    'wardrobe-jumpsuit': {size: [1.104, 1.056, 2]},
    // Mapping
    'map-table-clamp-lamp': {size: [2.472, 1.64, 1.37], lean: ['front', 'back', 'sides']},
    'folding-metal-chair': {size: [0.446, 0.51, 0.8], seats: [seat(0, 0.05, 0.433)]},
    'rolling-whiteboard': {size: [1.509, 1.064, 1.9]},
    // Armory
    'armory-workbench': {size: [1.268, 0.908, 1.75], lean: ['front', 'sides']},
    // The owner's generated weapon locker, rendered square to the grid with its doors at the front.
    'gun-locker-cabinet': {size: [1.072, 0.467, 1.9], lean: ['sides']},
    'resource-locker': {size: [1.002, 0.48, 2.002], lean: ['sides']},
    'gas-mask-wall-cabinet': {size: [0.582, 0.435, 1.066]},
    'resource-box': {size: [1, 0.507, 0.389]},
    // Containment
    'specimen-pod-window': {size: [0.742, 0.742, 2]},
    'glovebox-stand': {size: [1.118, 0.914, 1.636], lean: ['sides']},
    'lab-centrifuge': {size: [0.539, 0.755, 1.212]},
    'safety-shower-eyewash': {size: [1.014, 0.72, 2.056]},
    'first-aid-cabinet': {size: [0.546, 0.382, 0.5]},
    'biohazard-drums': {size: [0.952, 0.526, 0.88]},
    // Terminal room
    'terminal-floor': {size: [0.96, 0.63, 1.805], screen: true},
    // Storage
    // The generator's long side is its working side: it stands with that side out, its length along the wall.
    'generator-machine': {size: [1.51, 3.997, 2.328], front: 1},
    'diesel-generator': {size: [1.93, 0.932, 1.65], lean: ['sides']},
    'resource-box-small-locked': {size: [1, 0.535, 0.389]},
    'gas-cylinder-trolley': {size: [0.661, 0.429, 1.35]},
    'cable-reels-junction-box': {size: [0.799, 0.429, 0.5]},
    // Broadcast
    'field-radio': {size: [0.289, 0.295, 1.258]},
    'desk-microphone': {size: [0.474, 0.163, 0.36]},
    'cassette-radio': {size: [0.45, 0.106, 0.363]},
    'speaker-horn-pole': {size: [0.688, 0.655, 2.2]},
    // Notice hall: one big wall board (the game's 4×3 wall sign) for the notices.
    'tech-display-4x3': {size: [3.998, 0.628, 2.452]},
    'water-cooler': {size: [0.331, 0.471, 1.25]}
};

export function furnitureOf(slug: string): FurnitureSpec {
    const spec = furniture[slug];
    if (!spec) throw Error('Lounge prop has no furniture entry: ' + slug);
    return spec;
}

/** World offset of a model-frame point for a piece at `yaw` degrees. */
function toWorld(x: number, y: number, yaw: number): [number, number] {
    const a = (yaw * Math.PI) / 180,
        c = Math.cos(a),
        s = Math.sin(a);
    return [x * c + y * s, -x * s + y * c];
}
/** Heading (radians, 0 = facing +v) of a world direction. */
const headingOf = (du: number, dv: number) => {
    const h = Math.atan2(du, dv);
    return h < 0 ? h + Math.PI * 2 : h;
};
/** Snap to the nearest of the four grid headings, so every screen and the server agree to the last digit. */
const quarter = (heading: number) => (((Math.round(heading / (Math.PI / 2)) % 4) + 4) % 4) * (Math.PI / 2);

/** Where someone sits or lies on a placed piece: the hip point on the floor plan, the drawing height and the facing. */
interface RestAnchor {
    id: string;
    kind: 'seat' | 'bed';
    u: number;
    v: number;
    z: number;
    heading: number;
}
/** The seats and beds of one placed piece, ids derived from the piece's `place`. */
export function restAnchors(piece: {slug: string; u: number; v: number; yaw: number; place: string}): RestAnchor[] {
    const spec = furnitureOf(piece.slug),
        out: RestAnchor[] = [];
    const rows: [RestPlace, 'seat' | 'bed'][] = [
        ...(spec.seats ?? []).map(row => [row, 'seat'] as [RestPlace, 'seat']),
        ...(spec.beds ?? []).map(row => [row, 'bed'] as [RestPlace, 'bed'])
    ];
    for (const [row, kind] of rows) {
        const [du, dv] = toWorld(row.x, row.y, piece.yaw),
            id = rows.length === 1 || !row.name ? piece.place : piece.place + '-' + row.name;
        let heading: number;
        if (kind === 'seat') {
            const [fu, fv] = toWorld(0, 1, piece.yaw + (row.turn ?? 0) * 90);
            heading = quarter(headingOf(fu, fv));
        } else {
            const [fu, fv] = toWorld(-(row.head ?? 1), 0, piece.yaw);
            heading = quarter(headingOf(fu, fv));
        }
        out.push({id, kind, u: round(piece.u + du), v: round(piece.v + dv), z: row.z, heading});
    }
    return out;
}
/** The floor point in front of a piece where someone stands to use it (a terminal, a counter, a box), facing it. */
export function standPoint(piece: {u: number; v: number; yaw: number; depth: number}, reach = 0.35): {u: number; v: number; heading: number} {
    const [fu, fv] = toWorld(0, 1, piece.yaw),
        d = piece.depth / 2 + reach;
    return {u: round(piece.u + fu * d), v: round(piece.v + fv * d), heading: quarter(headingOf(-fu, -fv))};
}
const round = (x: number) => Math.round(x * 1000) / 1000;
