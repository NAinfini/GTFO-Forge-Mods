import {C, S, Z} from '../../forge/lounge/geometry.ts';
import {restAnchors} from '../../forge/lounge/furniture.ts';
import type {PlacedProp} from '../../forge/lounge/props.ts';

/**
 * The one depth module of the lounge. Everything that is drawn in the sorted layer (baked wall, stub, glass
 * and door segments, furniture, figures) takes a single number from here, and a larger number draws later,
 * i.e. in front. There are no draw slots and no per-room blocks: the order is the isometric depth of the
 * thing itself, so a piece of wall can never paint over something that stands in front of it.
 *
 * Depth is the metre sum u+v of the point that decides the order. Camera: x=(u-v)C, y=(u+v)S-zZ, so a larger
 * u+v is lower on screen and nearer. For two non-overlapping axis-aligned footprints A and B, A is behind B
 * when A.u1<=B.u0 or A.v1<=B.v0; if both hold they do not overlap on screen at all.
 */
export interface Footprint {
    u0: number;
    v0: number;
    u1: number;
    v1: number;
}

/** At the same depth a baked piece draws first, then furniture, then people. */
const PROP_TIE = 0.001,
    ACTOR_TIE = 0.002,
    ORDER_TIE = 1e-7;
/** A drawFirst prop sits this far under the back corner of its footprint, so everything standing in it draws over it. */
const FIRST_LEAD = 0.3;
/** How far a tall wall is pulled back from its natural depth so long furniture along the wall still draws over it. */
const WALL_LEAD = 1.5;
/** How far a cutaway stub is pushed forward so furniture and people behind it stay behind it. */
const STUB_LEAD = 0.5;
const EPS = 0.01;

/** Anything standing with its foot at (u,v): figures, markers. */
export const actorDepth = (u: number, v: number) => u + v + ACTOR_TIE;
/**
 * Furniture people sit or lie on is drawn in pieces (the sprite manifest's prop `pieces`): the whole prop under everyone
 * resting on it (`underDepth`), a resting figure at the depth of the point it rests on (`restingDepth`, the higher of two
 * figures at one spot later: the upper bunk's sleeper over the lower one's), and each piece (an arm, a backrest, a rail, a
 * bench, the upper bunk) again over every figure it covers and under every other one (`pieceCovers`, `pieceDepthAmong`).
 */
const Z_TIE = 0.01,
    REST_LIFT = 0.01,
    UNDER_LEAD = 0.001,
    PIECE_LEAD = 0.0005;
/** The camera looks down along −(1, 1, NEAR_PER_Z) in (u, v, z): of two points the one with the larger u+v+NEAR_PER_Z·z is nearer. */
const NEAR_PER_Z = (2 * S) / Z;
/** A sitter's feet stand on the floor this far in front of the hip; the toes reach TOES further, the legs LEGS_HALF to each side. */
const FEET_REACH = 0.45,
    TOES = 0.1,
    LEGS_HALF = 0.15;
/** Something over a sitter's legs is a table to them when it stands this much higher than the seat. */
const OVER_LAP = 0.1;
/** A figure resting at (u, v) on a surface `z` metres high (a seat, a mattress). */
export const restingDepth = (u: number, v: number, z: number) => u + v + ACTOR_TIE + Z_TIE * (z + REST_LIFT);
/** The whole of a piece of furniture people rest on: under every figure resting on it (`rests`, the points they rest at). */
export function underDepth(footprint: Footprint, rests: readonly {u: number; v: number}[]) {
    return Math.min(propDepth(footprint, false), ...rests.map(rest => rest.u + rest.v)) - UNDER_LEAD;
}
/** A furniture piece placed in the room: its prop's foot (u, v), turn (`yaw` degrees, as `toWorld`) and lift, and the box
 *  its geometry fills in the prop's own frame ([min, max] of [across, towards the front, up] metres from the foot). */
interface PlacedPiece {
    u: number;
    v: number;
    yaw: number;
    lift: number;
    box: readonly [readonly number[], readonly number[]];
}
type Point = {u: number; v: number; z: number};
/** Where a figure sitting at `rest` (heading 0 = facing +v) has its feet: on the floor in front of the hip. */
const sitterFeet = (rest: {u: number; v: number; heading: number}, floor: number): Point => ({
    u: rest.u + FEET_REACH * Math.sin(rest.heading),
    v: rest.v + FEET_REACH * Math.cos(rest.heading),
    z: floor
});
/**
 * Whether a piece covers a figure resting at `rest`: the piece's point nearest the rest point is nearer the camera than the
 * rest point. A backrest on the camera side of a seat covers its sitter along the whole seat, however long the backrest is;
 * the upper bunk covers the sleeper under it and not the one on it. A piece wholly under the seat (a bench's or a table's
 * legs) also covers a sitter whose `feet` it stands in front of: the legs of someone sitting with their back to the camera
 * go behind the bench and under the table.
 */
function pieceCovers(piece: PlacedPiece, rest: Point, feet?: Point) {
    // Into the piece's own frame (the inverse of toWorld); the direction to the camera turns with it.
    const a = (piece.yaw * Math.PI) / 180,
        c = Math.cos(a),
        s = Math.sin(a);
    const local = (p: Point) => {
        const du = p.u - piece.u,
            dv = p.v - piece.v;
        return [du * c - dv * s, du * s + dv * c, p.z - piece.lift];
    };
    const toCamera = [c - s, s + c, NEAR_PER_Z],
        nearness = (p: readonly number[]) => p[0] * toCamera[0] + p[1] * toCamera[1] + p[2] * toCamera[2];
    const [lo, hi] = piece.box,
        hip = local(rest);
    if (nearness(hip.map((q, k) => Math.min(hi[k], Math.max(lo[k], q)))) > nearness(hip) + 1e-6) return true;
    if (!feet || hi[2] > hip[2]) return false;
    // The view ray from the feet to the camera passes through the piece's box.
    const from = local(feet);
    let enter = 0,
        leave = Infinity;
    for (let k = 0; k < 3; k++) {
        if (Math.abs(toCamera[k]) < 1e-12) {
            if (from[k] < lo[k] || from[k] > hi[k]) return false;
            continue;
        }
        const t0 = (lo[k] - from[k]) / toCamera[k],
            t1 = (hi[k] - from[k]) / toCamera[k];
        enter = Math.max(enter, Math.min(t0, t1));
        leave = Math.min(leave, Math.max(t0, t1));
    }
    return enter <= leave;
}
/**
 * Whether a piece stands over the floor a sitter's legs take (from the hip to the toes, `rest.z` the seat top above the
 * room floor). With `table` it must also stand higher than the sitter's lap: the legs then go under it, a table top
 * whether it is part of the seat's own furniture (the dining table) or a table the chair stands at.
 */
function legsMeet(piece: PlacedPiece, rest: {u: number; v: number; z: number; heading: number}, table: boolean) {
    const [lo, hi] = piece.box;
    if (table && piece.lift + hi[2] <= rest.z + OVER_LAP) return false;
    const a = (piece.yaw * Math.PI) / 180,
        c = Math.cos(a),
        s = Math.sin(a),
        fu = Math.sin(rest.heading),
        fv = Math.cos(rest.heading);
    for (let d = 0.1; d <= FEET_REACH + TOES + 1e-9; d += 0.05)
        for (const side of [-LEGS_HALF, 0, LEGS_HALF]) {
            const du = rest.u + fu * d + fv * side - piece.u,
                dv = rest.v + fv * d - fu * side - piece.v,
                x = du * c - dv * s,
                y = du * s + dv * c;
            if (x >= lo[0] && x <= hi[0] && y >= lo[1] && y <= hi[1]) return true;
        }
    return false;
}
/**
 * The depth of a piece over the resting depths of the figures it covers (`covered`) and under those of the others
 * (`uncovered`). Where no depth does both (two figures at one spot, one covered and one not) it covers. A piece of a prop
 * nobody rests on keeps `fallback`.
 */
function pieceDepthAmong(fallback: number, covered: readonly number[], uncovered: readonly number[]) {
    if (!covered.length && !uncovered.length) return fallback;
    const over = covered.length ? Math.max(...covered) : -Infinity,
        under = uncovered.length ? Math.min(...uncovered) : Infinity;
    if (!covered.length) return under - PIECE_LEAD;
    if (!uncovered.length || over >= under) return over + PIECE_LEAD;
    return (over + under) / 2;
}

/** A seat or bed place: the furniture it belongs to (`owner`), the floor its furniture stands on and its top above that. */
export interface RestPlace {
    owner: string;
    kind: 'seat' | 'bed';
    u: number;
    v: number;
    floor: number;
    z: number;
    heading: number;
}
/** Something drawn over or under resting figures: a piece of furniture, or a whole prop without pieces. */
export interface Occluder {
    key: string;
    owner: string;
    piece: PlacedPiece;
    fallback: number;
}
/**
 * Draw order around resting figures. Each occluder is ordered against the figures resting on its own furniture and the
 * sitters whose legs reach it (a table the chair stands at), by `pieceCovers`; one with neither keeps no entry. A seat
 * is `feetLow` when its legs go under something (`legsMeet` as a table).
 */
function restLayout(places: readonly RestPlace[], occluders: readonly Occluder[]) {
    const depths = new Map<string, number>(),
        feetLow = new Set<RestPlace>();
    for (const {key, owner, piece, fallback} of occluders) {
        const covered: number[] = [],
            uncovered: number[] = [];
        for (const place of places) {
            if (place.owner !== owner && !(place.kind === 'seat' && legsMeet(piece, {...place, z: place.floor + place.z}, false))) continue;
            const feet = place.kind === 'seat' ? sitterFeet(place, place.floor) : undefined;
            (pieceCovers(piece, {u: place.u, v: place.v, z: place.floor + place.z}, feet) ? covered : uncovered).push(restingDepth(place.u, place.v, place.z));
            if (place.kind === 'seat' && legsMeet(piece, {...place, z: place.floor + place.z}, true)) feetLow.add(place);
        }
        if (covered.length || uncovered.length) depths.set(key, pieceDepthAmong(fallback, covered, uncovered));
    }
    return {depths, feetLow: [...feetLow]};
}
type PieceBoxes = Readonly<Record<string, {boundsM: PlacedPiece['box']}>>;
/**
 * `restLayout` for the placed props: the seats and beds of each (`restAnchors`), each piece of a prop that has pieces
 * (`piecesOf`: the sprite manifest's, keyed `<prop id>/<piece>`), and each other solid prop nobody rests on as one box
 * (its footprint and height, keyed by the prop id) -- the table a chair stands at.
 */
export function propRestLayout(props: readonly PlacedProp[], piecesOf: (slug: string) => PieceBoxes | undefined) {
    const places: RestPlace[] = [],
        occluders: Occluder[] = [];
    for (const prop of props) {
        const rests = prop.place ? restAnchors({...prop, place: prop.place}) : [],
            pieces = piecesOf(prop.slug),
            fallback = propDepth(prop.footprint, prop.drawFirst, prop.lift);
        for (const rest of rests) places.push({owner: prop.id, kind: rest.kind, u: rest.u, v: rest.v, floor: prop.lift, z: rest.z, heading: rest.heading});
        if (pieces)
            for (const [name, {boundsM}] of Object.entries(pieces))
                occluders.push({
                    key: prop.id + '/' + name,
                    owner: prop.id,
                    fallback,
                    piece: {u: prop.u, v: prop.v, yaw: prop.yaw, lift: prop.lift, box: boundsM}
                });
        else if (!rests.length && !prop.walkable && !prop.drawFirst) {
            const f = prop.footprint,
                u = (f.u0 + f.u1) / 2,
                v = (f.v0 + f.v1) / 2;
            occluders.push({
                key: prop.id,
                owner: prop.id,
                fallback,
                piece: {
                    u,
                    v,
                    yaw: 0,
                    lift: prop.lift,
                    box: [
                        [f.u0 - u, f.v0 - v, 0],
                        [f.u1 - u, f.v1 - v, prop.height]
                    ]
                }
            });
        }
    }
    return restLayout(places, occluders);
}

/**
 * Furniture by its footprint on the floor: the footprint centre, which is the best single number for a box
 * (it is exact for a square and is off by at most half the difference of the sides otherwise).
 * `drawFirst` marks things people stand inside or behind (the sealed cell's contents):
 * they draw under everything standing within their footprint, but still over the walls behind them.
 * `lift` is the height above the floor of something standing on another prop (a cup on a table): it draws
 * just after the prop it stands on.
 */
export function propDepth(footprint: Footprint, drawFirst: boolean, lift = 0) {
    if (drawFirst) return footprint.u0 + footprint.v0 - FIRST_LEAD;
    return (footprint.u0 + footprint.u1 + footprint.v0 + footprint.v1) / 2 + PROP_TIE + (lift > 0 ? 0.02 + lift * 0.01 : 0);
}

/**
 * A baked box in the sorted layer (a wall tile, a cutaway stub, a glass pane, a door post or shutter).
 * `prefer` says where in its valid range the box should sit: tall back walls draw as early as they validly
 * can ('early'), low camera-side stubs as late as they validly can ('late').
 */
export interface StaticBox {
    box: Footprint;
    height: number;
    prefer: 'early' | 'late';
}
export interface StaticDepths {
    depths: number[];
    /** Indices of boxes whose final depth is not between everything standable behind them and everything standable in front of them. */
    conflicts: number[];
}

/** True when a draws before b because b is nearer to the camera; false when they are unordered. */
function behind(a: Footprint, b: Footprint) {
    const ab = a.u1 <= b.u0 + 1e-9 || a.v1 <= b.v0 + 1e-9,
        ba = b.u1 <= a.u0 + 1e-9 || b.v1 <= a.v0 + 1e-9;
    return ab && !ba;
}
function overlapsOnScreen(a: StaticBox, b: StaticBox) {
    const A = a.box,
        B = b.box;
    return (
        (A.u0 - A.v1) * C < (B.u1 - B.v0) * C - 1e-9 &&
        (B.u0 - B.v1) * C < (A.u1 - A.v0) * C - 1e-9 &&
        (A.u0 + A.v0) * S - a.height * Z < (B.u1 + B.v1) * S - 1e-9 &&
        (B.u0 + B.v0) * S - b.height * Z < (A.u1 + A.v1) * S - 1e-9
    );
}

/**
 * Depths for a whole set of static boxes. For each box the valid range is bounded below by the deepest
 * standable point that is behind it and above by the nearest standable point in front of it, so figures on
 * either side sort correctly. The boxes are then ordered among themselves by the same footprint relation.
 */
export function solveStaticDepths(items: readonly StaticBox[], standable: (u: number, v: number) => boolean, step = 0.1): StaticDepths {
    const n = items.length,
        keys = new Array<number>(n),
        front = new Array<number>(n),
        back = new Array<number>(n);
    const W = WALL_LEAD + STUB_LEAD + 1.5;
    for (let k = 0; k < n; k++) {
        const b = items[k].box;
        let frontMin = Infinity,
            behindMax = -Infinity;
        const hu = Math.ceil((b.u1 - b.u0 + W) / step),
            hv = Math.ceil((b.v1 - b.v0 + W) / step),
            wn = Math.ceil(W / step);
        // In front by u: u>=u1, v>v0. In front by v: v>=v1, u>u0.
        for (let i = 0; i < wn; i++)
            for (let j = 0; j < hv; j++) {
                const u = b.u1 + (i + 0.5) * step,
                    v = b.v0 + (j + 0.5) * step;
                if (u + v < frontMin && standable(u, v)) frontMin = u + v;
            }
        for (let i = 0; i < hu; i++)
            for (let j = 0; j < wn; j++) {
                const u = b.u0 + (i + 0.5) * step,
                    v = b.v1 + (j + 0.5) * step;
                if (u + v < frontMin && standable(u, v)) frontMin = u + v;
            }
        // Behind by u: u<=u0, v<v1. Behind by v: v<=v0, u<u1.
        for (let i = 0; i < wn; i++)
            for (let j = 0; j < hv; j++) {
                const u = b.u0 - (i + 0.5) * step,
                    v = b.v1 - (j + 0.5) * step;
                if (u + v > behindMax && standable(u, v)) behindMax = u + v;
            }
        for (let i = 0; i < hu; i++)
            for (let j = 0; j < wn; j++) {
                const u = b.u1 - (i + 0.5) * step,
                    v = b.v0 - (j + 0.5) * step;
                if (u + v > behindMax && standable(u, v)) behindMax = u + v;
            }
        // The sampled floor is one grid step coarse, so keep a step of room on each side.
        frontMin -= step;
        behindMax += step;
        front[k] = frontMin;
        back[k] = behindMax;
        const lo0 = Math.min(b.u1 + b.v0, b.u0 + b.v1),
            hi0 = Math.max(b.u1 + b.v0, b.u0 + b.v1);
        // Everything in front of the box sums to at least lo0 and everything behind it to at most hi0.
        keys[k] = items[k].prefer === 'early' ? Math.max(lo0 - WALL_LEAD, behindMax + EPS) : Math.min(hi0 + STUB_LEAD, frontMin - EPS);
        if (keys[k] > frontMin - EPS || keys[k] < behindMax + EPS)
            keys[k] = Number.isFinite(frontMin) && Number.isFinite(behindMax) ? (behindMax + frontMin) / 2 : keys[k];
    }
    // Order the boxes among themselves: raise a box over everything that must draw before it.
    const edges: [number, number][] = [];
    for (let i = 0; i < n; i++)
        for (let j = i + 1; j < n; j++) {
            if (!overlapsOnScreen(items[i], items[j])) continue;
            if (behind(items[i].box, items[j].box)) edges.push([i, j]);
            else if (behind(items[j].box, items[i].box)) edges.push([j, i]);
        }
    for (let pass = 0; pass <= n; pass++) {
        let changed = false;
        for (const [a, b] of edges)
            if (keys[b] < keys[a] + EPS) {
                keys[b] = keys[a] + EPS;
                changed = true;
            }
        if (!changed) break;
    }
    const conflicts: number[] = [];
    for (let k = 0; k < n; k++) if (keys[k] < back[k] + EPS * 0.5 || keys[k] > front[k] - EPS * 0.5) conflicts.push(k);
    return {depths: keys.map((key, k) => key + k * ORDER_TIE), conflicts};
}
