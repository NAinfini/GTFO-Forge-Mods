import {loungeGameRules, type LoungeZone} from '../api-contract.ts';
import {furnitureOf, type Facing} from './furniture.ts';
import {MASK_CELL, WALL_T, type LoungeGeometry} from './geometry.ts';
import type {LoungeNavigation} from './navigation.ts';
import type {PlacedProp} from './props.ts';

/**
 * Where people lean, derived from the layout: floor in front of a back wall (the tall −u and −v walls; the low
 * camera-side stubs are not something to lean on) and in front of the faces a piece of furniture names in its `lean`
 * list (a counter's side, the front of a workbench). Nothing here is placed by hand: every wall and face is tried and
 * keeps a spot only where a leaning figure fits: clear floor of its own room behind and beside it, no doorway, no
 * other furniture, no place someone sits at or uses, no scan circle, and walkable floor under its feet.
 *
 * A spot's foot point stands LEAN_STAND from the surface and faces away from it (`heading`). The leaning clips do
 * not all reach that far (pose.ts measures how far each one's back or shoulder reaches at the surface's height), so the
 * figure is drawn the difference nearer and touches the surface without standing in it.
 */
export const LEAN_STAND = 0.6;
/** Lower surfaces (a coffee table, a cabinet top) are not leaned on. */
export const LEAN_MIN_SURFACE = 0.85;
/** Clear floor a leaning figure needs either side of its foot point along the surface, and behind its foot point. */
const HALF = 0.45,
    BEHIND = 0.3;
/** Spots along one wall keep this far apart; any two spots keep LEAN_GAP. */
const WALL_SPACING = 2.2,
    LEAN_GAP = 1.1;
/** How far a spot keeps from where people sit, use something or take something, and from a scan circle's rim. */
const USE_GAP = 0.9,
    SCAN_GAP = 0.4;
const STEP = 0.05;

interface LeanSpot {
    zone: LoungeZone;
    u: number;
    v: number;
    /** Facing (radians, 0 = facing +v): straight away from the surface. */ heading: number;
    /** Height of the surface leaned on (metres). */ surface: number;
    /** The piece of furniture leaned on, or null for a wall. */ propId: string | null;
}

/** A flat surface to lean on: its line, the way it faces into the room, its extent along the line and its height. */
interface Face {
    zone: LoungeZone;
    normal: Facing;
    at: number;
    s0: number;
    s1: number;
    surface: number;
    prop: PlacedProp | null;
}
const NORMAL: Readonly<Record<Facing, {u: number; v: number; heading: number}>> = {
    '+u': {u: 1, v: 0, heading: Math.PI / 2},
    '-u': {u: -1, v: 0, heading: Math.PI * 1.5},
    '+v': {u: 0, v: 1, heading: 0},
    '-v': {u: 0, v: -1, heading: Math.PI}
};
const OPPOSITE: Readonly<Record<Facing, Facing>> = {'+u': '-u', '-u': '+u', '+v': '-v', '-v': '+v'};
const ACROSS: Readonly<Record<Facing, readonly [Facing, Facing]>> = {'+u': ['+v', '-v'], '-u': ['+v', '-v'], '+v': ['+u', '-u'], '-v': ['+u', '-u']};
const round = (x: number) => Math.round(x * 1000) / 1000;

/** The floor point `depth` metres out from a face (negative: behind it), `s` along it. */
function pointOf(face: Face, s: number, depth: number): [number, number] {
    const n = NORMAL[face.normal];
    return n.u !== 0 ? [face.at + n.u * depth, s] : [s, face.at + n.v * depth];
}

/**
 * Every lean spot of the layout, in a fixed order (furniture first, then walls, room by room). `avoid` are the floor
 * points people sit at, use or take from (the room catalogue's points and boxes and the props' own use spots).
 */
export function leanSpots(
    geometry: LoungeGeometry,
    props: readonly PlacedProp[],
    nav: LoungeNavigation,
    avoid: readonly (readonly [number, number])[]
): LeanSpot[] {
    const openings = geometry.openings();
    const scans = loungeGameRules.scanSpots.map(spot => {
        const [u, v] = geometry.fromZoneLocal(spot.zone, spot.x, spot.y);
        return {u, v};
    });
    const out: LeanSpot[] = [];
    /** Floor a leaning figure takes up: its room's open floor, clear of furniture other than what it leans on, doorways, the pit and the glass cell. */
    const clear = (face: Face, u: number, v: number) => {
        if (geometry.zoneAt(u, v) !== face.zone) return false;
        const zone = geometry.zone.get(face.zone)!;
        if (zone.pit && u >= zone.pit[0] && u < zone.pit[2] && v >= zone.pit[1] && v < zone.pit[3]) return false;
        if (zone.sealed && u >= zone.sealed.u0 && u < zone.sealed.u1 && v >= zone.sealed.v0 && v < zone.sealed.v1) return false;
        if (openings.some(row => row.room === face.zone && u >= row.clear.u0 && u <= row.clear.u1 && v >= row.clear.v0 && v <= row.clear.v1)) return false;
        return !props.some(
            prop =>
                prop !== face.prop &&
                !(prop.walkable && prop.drawFirst) &&
                u >= prop.footprint.u0 &&
                u <= prop.footprint.u1 &&
                v >= prop.footprint.v0 &&
                v <= prop.footprint.v1
        );
    };
    const fits = (face: Face, s: number) => {
        const [u, v] = pointOf(face, s, LEAN_STAND);
        if (geometry.zoneAt(u, v) !== face.zone || !geometry.standable(u, v) || !nav.walkable(u, v)) return false;
        if (avoid.some(([au, av]) => Math.hypot(au - u, av - v) < USE_GAP)) return false;
        if (scans.some(scan => Math.hypot(scan.u - u, scan.v - v) < loungeGameRules.scanRadiusMeters + SCAN_GAP)) return false;
        if (out.some(spot => Math.hypot(spot.u - u, spot.v - v) < LEAN_GAP)) return false;
        for (let side = -HALF; side <= HALF + 1e-9; side += 0.15)
            for (let depth = STEP; depth <= LEAN_STAND + BEHIND + 1e-9; depth += 0.1) {
                const [pu, pv] = pointOf(face, s + side, depth);
                if (!clear(face, pu, pv)) return false;
            }
        return true;
    };
    const accept = (face: Face, s: number) => {
        const [u, v] = pointOf(face, s, LEAN_STAND);
        out.push({zone: face.zone, u: round(u), v: round(v), heading: NORMAL[face.normal].heading, surface: face.surface, propId: face.prop?.id ?? null});
    };
    for (const zone of geometry.zones) {
        // Furniture: one spot per face, as near the middle of the face as the room allows, the contact on the face.
        for (const prop of props) {
            const spec = furnitureOf(prop.slug);
            if (prop.group !== zone.id || !spec.lean || prop.lift > 0 || prop.walkable || prop.height < LEAN_MIN_SURFACE) continue;
            const f = prop.footprint;
            const normals = spec.lean.flatMap(side => (side === 'front' ? [prop.facing] : side === 'back' ? [OPPOSITE[prop.facing]] : ACROSS[prop.facing]));
            for (const normal of normals) {
                const along = normal === '+u' || normal === '-u' ? [f.v0, f.v1] : [f.u0, f.u1];
                const at = normal === '+u' ? f.u1 : normal === '-u' ? f.u0 : normal === '+v' ? f.v1 : f.v0;
                const face: Face = {zone: zone.id, normal, at, s0: along[0], s1: along[1], surface: prop.height, prop};
                const middle = (face.s0 + face.s1) / 2,
                    reach = (face.s1 - face.s0) / 2;
                for (let slide = 0; slide <= reach + 1e-9; slide += STEP) {
                    const s = [middle - slide, middle + slide].find(at => fits(face, at));
                    if (s !== undefined) {
                        accept(face, s);
                        break;
                    }
                }
            }
        }
        // Back walls: along every −u and −v edge of the room's rectangles that is a straight wall with nothing behind it.
        for (const rect of zone.rects)
            for (const normal of ['+u', '+v'] as const) {
                const face: Face = {
                    zone: zone.id,
                    normal,
                    at: normal === '+u' ? rect[0] : rect[1],
                    s0: normal === '+u' ? rect[1] : rect[0],
                    s1: normal === '+u' ? rect[3] : rect[2],
                    surface: 0,
                    prop: null
                };
                let last = -Infinity;
                for (let s = face.s0 + HALF; s <= face.s1 - HALF + 1e-9; s += 0.1) {
                    if (s - last < WALL_SPACING) continue;
                    const surface = wallHeight(geometry, face, s);
                    if (surface < LEAN_MIN_SURFACE || !fits(face, s)) continue;
                    accept({...face, surface}, s);
                    last = s;
                }
            }
    }
    return out;
}

/**
 * The height of the wall behind a stretch of face (the lowest of its pieces, as the bake draws them), or 0 where it is
 * not one straight wall: floor of another room or a corridor behind it, a cut corner, or another rectangle of the room.
 */
function wallHeight(geometry: LoungeGeometry, face: Face, s: number) {
    let height = Infinity;
    for (let side = -HALF; side <= HALF + 1e-9; side += MASK_CELL / 2) {
        const [bu, bv] = pointOf(face, s + side, -MASK_CELL / 2),
            [fu, fv] = pointOf(face, s + side, MASK_CELL / 2);
        if (geometry.codeAt(bu, bv) || geometry.zoneAt(fu, fv) !== face.zone) return 0;
        const [wu, wv] = pointOf(face, s + side, 0);
        height = Math.min(
            height,
            face.normal === '+u'
                ? geometry.backWallHeight([
                      [wu - WALL_T, wv],
                      [wu - WALL_T, wv + MASK_CELL],
                      [wu, wv]
                  ])
                : geometry.backWallHeight([
                      [wu, wv - WALL_T],
                      [wu + MASK_CELL, wv - WALL_T],
                      [wu, wv]
                  ])
        );
    }
    return height;
}
