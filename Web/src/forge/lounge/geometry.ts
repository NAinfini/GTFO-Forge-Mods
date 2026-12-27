import type {LoungeZone} from '../api-contract.ts';
import type {LayoutCorridor, LayoutZone, LoungeLayout} from './layout.ts';

/** Shared sprite camera: orthographic, pitch 60°, yaw 45°. Screen x = (u−v)·C, y = (u+v)·S − z·Z (metres). */
export const C = Math.SQRT1_2,
    S = Math.SQRT1_2 * 0.5,
    Z = Math.sin(Math.PI / 3);
/** Floor mask cell (metres). */
export const MASK_CELL = 0.1;
export const DOOR_HALF = 1.0;
/** A security door opens in this many steps; the architecture holds the shutter leaves of every step. */
export const SHUTTER_STEPS = 5;
/** How close to the empty ground around the floor a figure's foot can get (the walking grid keeps the same distance). */
const STAND_CLEARANCE = 0.3;
/** The nine offsets (centre, four axes at r, four diagonals at 0.75 r) a cell must find floor under to keep r clear of empty space. */
export function clearanceProbes(r: number): number[][] {
    const d = r * 0.75;
    return [
        [0, 0],
        [r, 0],
        [-r, 0],
        [0, r],
        [0, -r],
        [d, d],
        [-d, d],
        [d, -d],
        [-d, -d]
    ];
}
/** Wall thickness (metres). */
export const WALL_T = 0.2;
/** Every back wall, in a room or any kind of corridor, takes the tallest of these that leaves the floor behind it visible. */
const WALL_LEVELS = [2.8, 1.2, 0.45, 0.2] as const;
/** The clear floor kept in front of a room opening: the opening's width plus DOOR_SIDE on each side, DOOR_DEPTH into the room. */
const DOOR_SIDE = 0.5;
const DOOR_DEPTH = 1.2;
/** One opening of a room: its clear box inside the room and a point a little way in, both world metres. */
export interface Opening {
    room: string;
    corridor: string;
    clear: Bounds;
    inside: [number, number];
}

export interface Corridor extends LayoutCorridor {
    index: number;
    end: {axis: 'u' | 'v'; at: number; c: number};
    start: {axis: 'u' | 'v'; at: number};
}
export interface Door {
    room: LoungeZone;
    other: LoungeZone;
    axis: 'u' | 'v';
    at: number;
    c: number;
    u: number;
    v: number;
}
export interface Light {
    u: number;
    v: number;
    intensity: number;
    radius: number;
    colour: readonly [number, number, number];
    flicker: boolean;
    index: number;
}
export interface Bounds {
    u0: number;
    v0: number;
    u1: number;
    v1: number;
}

const AMBIENT: [number, number, number] = [0.25, 0.27, 0.32];

function inRoom(zone: LayoutZone, u: number, v: number) {
    for (let k = 0; k < zone.rects.length; k++) {
        const [u0, v0, u1, v1] = zone.rects[k];
        if (u < u0 || u >= u1 || v < v0 || v >= v1) continue;
        if (k === 0 && zone.cut) {
            const cut = zone.cut;
            if (cut.back && u - u0 + (v - v0) < cut.back) continue;
            if (cut.front && u1 - u + (v1 - v) < cut.front) continue;
            if (cut.left && u - u0 + (v1 - v) < cut.left) continue;
            if (cut.right && u1 - u + (v - v0) < cut.right) continue;
        }
        return true;
    }
    return false;
}
function segmentAt(corridor: LayoutCorridor, u: number, v: number) {
    for (let k = 0; k < corridor.segments.length; k++) {
        const s = corridor.segments[k];
        if (u >= s[0] && u < s[2] && v >= s[1] && v < s[3]) return k;
    }
    return -1;
}
const axisOf = (s: readonly number[]): 'u' | 'v' => (s[2] - s[0] >= s[3] - s[1] ? 'u' : 'v');

/**
 * Everything derived from the layout that both the page (navigation, brightness) and the architecture bake
 * (Tools/Pixel/lounge-bake.ts: pixels, depth plan) need. The whole lounge is one flat floor at z = 0. Pure: no DOM.
 */
export class LoungeGeometry {
    readonly layout: LoungeLayout;
    readonly zones: readonly LayoutZone[];
    readonly zone: ReadonlyMap<LoungeZone, LayoutZone>;
    readonly corridors: readonly Corridor[];
    readonly doors: readonly Door[];
    readonly lights: readonly Light[];
    /** Mask origin and size (cells). */
    readonly mu0: number;
    readonly mv0: number;
    readonly nu: number;
    readonly nv: number;
    /** 0 = void, 1..n = zone index + 1, 100 + i = corridor i. */
    readonly mask: Int16Array;
    readonly bounds: Bounds;
    private readonly lightBuckets: Light[][];
    private readonly lbu: number;
    private readonly lbv: number;
    private readonly brightness: {grid: Float32Array; nu: number; nv: number; step: number};

    constructor(layout: LoungeLayout) {
        this.layout = layout;
        this.zones = layout.zones;
        this.zone = new Map(layout.zones.map(zone => [zone.id, zone]));
        const zoneOf = (id: LoungeZone) => {
            const zone = this.zone.get(id);
            if (!zone) throw Error('Lounge layout names an unknown zone: ' + id);
            return zone;
        };
        this.corridors = layout.corridors.map((corridor, index) => {
            const last = corridor.segments[corridor.segments.length - 1],
                first = corridor.segments[0],
                axis = axisOf(last),
                firstAxis = axisOf(first);
            return {
                ...corridor,
                index,
                end: {axis, at: axis === 'u' ? last[2] : last[3], c: axis === 'u' ? (last[1] + last[3]) / 2 : (last[0] + last[2]) / 2},
                start: {axis: firstAxis, at: firstAxis === 'u' ? first[0] : first[1]}
            };
        });
        let u0 = Infinity,
            v0 = Infinity,
            u1 = -Infinity,
            v1 = -Infinity;
        const grow = (r: readonly number[]) => {
            u0 = Math.min(u0, r[0]);
            v0 = Math.min(v0, r[1]);
            u1 = Math.max(u1, r[2]);
            v1 = Math.max(v1, r[3]);
        };
        for (const zone of this.zones) zone.rects.forEach(grow);
        for (const corridor of this.corridors) corridor.segments.forEach(grow);
        this.mu0 = Math.floor(u0) - 1;
        this.mv0 = Math.floor(v0) - 1;
        this.nu = Math.ceil((u1 + 1 - this.mu0) / MASK_CELL);
        this.nv = Math.ceil((v1 + 1 - this.mv0) / MASK_CELL);
        this.mask = new Int16Array(this.nu * this.nv);
        for (let i = 0; i < this.nu; i++)
            for (let j = 0; j < this.nv; j++) {
                const u = this.mu0 + (i + 0.5) * MASK_CELL,
                    v = this.mv0 + (j + 0.5) * MASK_CELL;
                let code = 0;
                for (let k = 0; k < this.zones.length; k++)
                    if (inRoom(this.zones[k], u, v)) {
                        code = k + 1;
                        break;
                    }
                if (!code)
                    for (const corridor of this.corridors)
                        if (segmentAt(corridor, u, v) >= 0) {
                            code = 100 + corridor.index;
                            break;
                        }
                this.mask[i * this.nv + j] = code;
            }
        this.bounds = {u0: u0 - 0.6, v0: v0 - 0.6, u1: u1 + 0.6, v1: v1 + 0.6};
        this.doors = this.corridors
            .filter(corridor => corridor.door && corridor.to)
            .map(corridor => {
                const room = corridor.to!,
                    {axis, at, c} = corridor.end;
                return {room, other: corridor.from, axis, at, c, u: axis === 'u' ? at : c, v: axis === 'u' ? c : at};
            });
        const lights: Light[] = [];
        for (const light of layout.lights) {
            const id = this.zoneAt(light.u, light.v);
            lights.push({
                u: light.u,
                v: light.v,
                intensity: light.intensity,
                radius: light.radius,
                colour: id ? zoneOf(id).light : [1.0, 0.74, 0.46],
                flicker: !!light.flicker,
                index: lights.length
            });
        }
        for (const corridor of this.corridors)
            for (const s of corridor.segments) {
                // Crawl and walk corridors share one light level: a darker crawl reads as a lower deck.
                lights.push({
                    u: (s[0] + s[2]) / 2,
                    v: (s[1] + s[3]) / 2,
                    intensity: 0.35,
                    radius: 2.2,
                    colour: [1.0, 0.7, 0.4],
                    flicker: false,
                    index: lights.length
                });
            }
        this.lights = lights;
        const b = this.bounds;
        this.lbu = Math.ceil(b.u1 - b.u0) + 1;
        this.lbv = Math.ceil(b.v1 - b.v0) + 1;
        this.lightBuckets = Array.from({length: this.lbu * this.lbv}, () => []);
        for (const light of lights) {
            for (let i = Math.max(0, Math.floor(light.u - light.radius - b.u0)); i <= Math.min(this.lbu - 1, Math.floor(light.u + light.radius - b.u0)); i++)
                for (
                    let j = Math.max(0, Math.floor(light.v - light.radius - b.v0));
                    j <= Math.min(this.lbv - 1, Math.floor(light.v + light.radius - b.v0));
                    j++
                )
                    this.lightBuckets[i * this.lbv + j].push(light);
        }
        const step = 0.5,
            gnu = Math.ceil((b.u1 - b.u0) / step) + 1,
            gnv = Math.ceil((b.v1 - b.v0) / step) + 1,
            grid = new Float32Array(gnu * gnv);
        for (let i = 0; i < gnu; i++)
            for (let j = 0; j < gnv; j++) {
                const u = b.u0 + i * step,
                    v = b.v0 + j * step,
                    light = this.lightAt(u, v, 1.0);
                grid[i * gnv + j] = (light[0] + light[1] + light[2]) / 3;
            }
        this.brightness = {grid, nu: gnu, nv: gnv, step};
    }
    cell(i: number, j: number) {
        return i < 0 || j < 0 || i >= this.nu || j >= this.nv ? 0 : this.mask[i * this.nv + j];
    }
    codeAt(u: number, v: number) {
        return this.cell(Math.floor((u - this.mu0) / MASK_CELL), Math.floor((v - this.mv0) / MASK_CELL));
    }
    isRoomCode(code: number) {
        return code > 0 && code < 100;
    }
    zoneAt(u: number, v: number): LoungeZone | null {
        const code = this.codeAt(u, v);
        return this.isRoomCode(code) ? this.zones[code - 1].id : null;
    }
    private standableMask?: Uint8Array;
    /**
     * Floor somebody can stand on: floor with STAND_CLEARANCE to the empty ground around it, to a sealed glass
     * cell and to the drop pit. Figures never go closer to an edge than this, so the draw order only has to be right here.
     */
    standable(u: number, v: number) {
        if (!this.standableMask) {
            const mask = (this.standableMask = new Uint8Array(this.nu * this.nv)),
                probes = clearanceProbes(STAND_CLEARANCE);
            const sealed = this.zones.flatMap(zone => [
                    ...(zone.sealed ? [zone.sealed] : []),
                    ...(zone.pit ? [{u0: zone.pit[0], v0: zone.pit[1], u1: zone.pit[2], v1: zone.pit[3]}] : [])
                ]),
                m = 0.18;
            for (let i = 0; i < this.nu; i++)
                for (let j = 0; j < this.nv; j++) {
                    const pu = this.mu0 + (i + 0.5) * MASK_CELL,
                        pv = this.mv0 + (j + 0.5) * MASK_CELL;
                    mask[i * this.nv + j] =
                        probes.every(([du, dv]) => this.codeAt(pu + du, pv + dv)) &&
                        !sealed.some(cell => pu >= cell.u0 - m && pu < cell.u1 + m && pv >= cell.v0 - m && pv < cell.v1 + m)
                            ? 1
                            : 0;
                }
        }
        const i = Math.floor((u - this.mu0) / MASK_CELL),
            j = Math.floor((v - this.mv0) / MASK_CELL);
        return i >= 0 && j >= 0 && i < this.nu && j < this.nv && this.standableMask[i * this.nv + j] === 1;
    }
    /**
     * Height of a back wall standing on the given points: the tallest WALL_LEVELS step that leaves every floor behind it
     * on screen uncovered, with a margin for feet.
     */
    backWallHeight(points: readonly (readonly [number, number])[]) {
        let allowed = Infinity;
        for (const [su, sv] of points)
            for (let t = 0.05; t < 5; t += 0.05) {
                if (!this.codeAt(su - t, sv - t)) continue;
                allowed = Math.min(allowed, 0.8165 * t - 0.15);
            }
        for (const level of WALL_LEVELS) if (allowed >= level) return level;
        return WALL_LEVELS[WALL_LEVELS.length - 1];
    }
    /** Every room-side opening of every corridor: the far end enters `to` (+axis), the near end leaves `from` (−axis). */
    openings(): Opening[] {
        const out: Opening[] = [];
        for (const corridor of this.corridors) {
            const first = corridor.segments[0],
                last = corridor.segments[corridor.segments.length - 1];
            const across = (segment: readonly number[], axis: 'u' | 'v') => (axis === 'u' ? [segment[1], segment[3]] : [segment[0], segment[2]]);
            const box = (axis: 'u' | 'v', from: number, to: number, side: number[]): Bounds => {
                const [a0, a1] = [Math.min(from, to), Math.max(from, to)],
                    [c0, c1] = [side[0] - DOOR_SIDE, side[1] + DOOR_SIDE];
                return axis === 'u' ? {u0: a0, u1: a1, v0: c0, v1: c1} : {u0: c0, u1: c1, v0: a0, v1: a1};
            };
            const point = (axis: 'u' | 'v', at: number, side: number[]): [number, number] => {
                const c = (side[0] + side[1]) / 2;
                return axis === 'u' ? [at, c] : [c, at];
            };
            const start = corridor.start,
                startSide = across(first, start.axis);
            out.push({
                room: corridor.from,
                corridor: corridor.id,
                clear: box(start.axis, start.at, start.at - DOOR_DEPTH, startSide),
                inside: point(start.axis, start.at - 1, startSide)
            });
            if (corridor.to) {
                const end = corridor.end,
                    endSide = across(last, end.axis);
                out.push({
                    room: corridor.to,
                    corridor: corridor.id,
                    clear: box(end.axis, end.at, end.at + DOOR_DEPTH, endSide),
                    inside: point(end.axis, end.at + 1, endSide)
                });
            }
        }
        return out;
    }
    /** Ambient plus every light reaching (u, v, z); `without` leaves one light out (a flickering light while it is off). */
    lightAt(u: number, v: number, z = 0, without?: Light): [number, number, number] {
        let r = AMBIENT[0],
            g = AMBIENT[1],
            bl = AMBIENT[2];
        const i = Math.floor(u - this.bounds.u0),
            j = Math.floor(v - this.bounds.v0);
        if (i < 0 || j < 0 || i >= this.lbu || j >= this.lbv) return [r, g, bl];
        for (const light of this.lightBuckets[i * this.lbv + j]) {
            if (light === without) continue;
            const du = u - light.u,
                dv = v - light.v,
                dz = (z - 1.0) * 0.45,
                d2 = (du * du + dv * dv + dz * dz) / (light.radius * light.radius);
            if (d2 >= 1) continue;
            const f = light.intensity * (1 - d2) * (1 - d2);
            r += light.colour[0] * f;
            g += light.colour[1] * f;
            bl += light.colour[2] * f;
        }
        return [r, g, bl];
    }
    /**
     * What the baked floor (albedo × light) is multiplied by at (u, v) while `light` is off: the floor's light
     * without that light over its light with it, per channel. It is 1 at and beyond the light's radius (the
     * falloff reaches zero there, so there is no edge) and never takes the floor below the light-absent level.
     */
    lightOffFactor(light: Light, u: number, v: number): [number, number, number] {
        const on = this.lightAt(u, v, 0),
            off = this.lightAt(u, v, 0, light);
        return [off[0] / on[0], off[1] / on[1], off[2] / on[2]];
    }
    /** Average light at a standing height, read from a 0.5 m grid (sprite brightness). */
    brightnessAt(u: number, v: number) {
        const {grid, nu, nv, step} = this.brightness;
        const i = Math.max(0, Math.min(nu - 1, Math.round((u - this.bounds.u0) / step))),
            j = Math.max(0, Math.min(nv - 1, Math.round((v - this.bounds.v0) / step)));
        return grid[i * nv + j];
    }
    /**
     * A zone's own 0..1 frame: the bounding box of its rectangles. Positions in presence frames and the
     * drop-zone scan circle are in this frame, so every reader maps them to the same floor point.
     */
    zoneBox(zone: LoungeZone): Bounds {
        const rects = this.zone.get(zone)!.rects;
        return {
            u0: Math.min(...rects.map(r => r[0])),
            v0: Math.min(...rects.map(r => r[1])),
            u1: Math.max(...rects.map(r => r[2])),
            v1: Math.max(...rects.map(r => r[3]))
        };
    }
    toZoneLocal(zone: LoungeZone, u: number, v: number): {x: number; y: number} {
        const b = this.zoneBox(zone),
            clamp = (t: number) => Math.max(0, Math.min(1, Math.round(t * 10000) / 10000));
        return {x: clamp((u - b.u0) / (b.u1 - b.u0)), y: clamp((v - b.v0) / (b.v1 - b.v0))};
    }
    fromZoneLocal(zone: LoungeZone, x: number, y: number): [number, number] {
        const b = this.zoneBox(zone);
        return [b.u0 + x * (b.u1 - b.u0), b.v0 + y * (b.v1 - b.v0)];
    }
}

/** Screen position in metres of a world point (multiply by px/m for pixels). */
export const project = (u: number, v: number, z = 0): [number, number] => [(u - v) * C, (u + v) * S - z * Z];
/** Ground point under a screen position at floor height z. */
export function unproject(x: number, y: number, z = 0): [number, number] {
    const a = x / C,
        b = (y + z * Z) / S;
    return [(a + b) / 2, (b - a) / 2];
}
/** Facing yaw (radians, counter-clockwise from above, 0 = facing +v) of a move along du, dv. */
export const facingYaw = (du: number, dv: number) => Math.atan2(du, dv);
