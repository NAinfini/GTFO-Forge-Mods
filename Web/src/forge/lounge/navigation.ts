import type {LoungeZone} from '../api-contract.ts';
import {clearanceProbes, type LoungeGeometry} from './geometry.ts';

export interface Box {
    u0: number;
    v0: number;
    u1: number;
    v1: number;
}
export interface Spot {
    u: number;
    v: number;
    owner: string | null;
}
type Point = [number, number];

const CELL = 0.25,
    CLEARANCE = 0.3,
    BLOCK_MARGIN = 0.18,
    SPACING = 1.2;

/**
 * Walkable grid (0.25 m, 4-neighbour A* then string-pulled) and the standing spots of each zone.
 * Walkable = floor with 0.3 m clearance to empty space, minus prop footprints and sealed areas.
 * A path that does not exist is reported as null; nobody is ever moved through a wall.
 */
export class LoungeNavigation {
    readonly nu: number;
    readonly nv: number;
    readonly u0: number;
    readonly v0: number;
    readonly walk: Uint8Array;
    private readonly spots = new Map<LoungeZone, Spot[]>();
    constructor(
        readonly geometry: LoungeGeometry,
        blockers: readonly Box[]
    ) {
        const b = geometry.bounds;
        this.u0 = b.u0;
        this.v0 = b.v0;
        this.nu = Math.ceil((b.u1 - b.u0) / CELL);
        this.nv = Math.ceil((b.v1 - b.v0) / CELL);
        this.walk = new Uint8Array(this.nu * this.nv);
        const probes = clearanceProbes(CLEARANCE);
        for (let i = 0; i < this.nu; i++)
            for (let j = 0; j < this.nv; j++) {
                const u = this.u0 + (i + 0.5) * CELL,
                    v = this.v0 + (j + 0.5) * CELL;
                this.walk[i * this.nv + j] = probes.every(([du, dv]) => geometry.codeAt(u + du, v + dv)) ? 1 : 0;
            }
        // The glass cell and the drop pit block like furniture.
        const sealed = geometry.zones.flatMap(zone => [
            ...(zone.sealed ? [{u0: zone.sealed.u0, v0: zone.sealed.v0, u1: zone.sealed.u1 + 0.1, v1: zone.sealed.v1 + 0.1}] : []),
            ...(zone.pit ? [{u0: zone.pit[0], v0: zone.pit[1], u1: zone.pit[2], v1: zone.pit[3]}] : [])
        ]);
        for (const box of [...blockers, ...sealed]) {
            const m = BLOCK_MARGIN;
            for (let i = Math.max(0, Math.floor((box.u0 - m - this.u0) / CELL)); i < Math.min(this.nu, Math.ceil((box.u1 + m - this.u0) / CELL)); i++)
                for (let j = Math.max(0, Math.floor((box.v0 - m - this.v0) / CELL)); j < Math.min(this.nv, Math.ceil((box.v1 + m - this.v0) / CELL)); j++)
                    this.walk[i * this.nv + j] = 0;
        }
        for (const zone of geometry.zones) {
            const list: (Spot & {d: number})[] = [],
                fu = zone.rects[0][0] + zone.focus[0],
                fv = zone.rects[0][1] + zone.focus[1];
            const bu0 = Math.min(...zone.rects.map(rect => rect[0])),
                bv0 = Math.min(...zone.rects.map(rect => rect[1])),
                bu1 = Math.max(...zone.rects.map(rect => rect[2])),
                bv1 = Math.max(...zone.rects.map(rect => rect[3]));
            for (let u = bu0 + 0.8; u < bu1 - 0.5; u += 0.75)
                for (let v = bv0 + 0.8; v < bv1 - 0.5; v += 0.75) {
                    const jitter = ((u * 13.7 + v * 7.3) % 1) * 0.18,
                        pu = u + jitter,
                        pv = v - jitter;
                    if (geometry.zoneAt(pu, pv) !== zone.id) continue;
                    if (
                        [
                            [0, 0],
                            [0.35, 0],
                            [-0.35, 0],
                            [0, 0.35],
                            [0, -0.35]
                        ].every(([du, dv]) => this.walkable(pu + du, pv + dv))
                    )
                        list.push({u: pu, v: pv, owner: null, d: Math.hypot(pu - fu, pv - fv) + ((pu * 31 + pv * 17) % 1) * 1.2});
                }
            list.sort((a, b) => a.d - b.d);
            this.spots.set(
                zone.id,
                list.map(({u, v, owner}) => ({u, v, owner}))
            );
        }
    }
    private cellOf(u: number, v: number): Point {
        return [Math.floor((u - this.u0) / CELL), Math.floor((v - this.v0) / CELL)];
    }
    private centre(i: number, j: number): Point {
        return [this.u0 + (i + 0.5) * CELL, this.v0 + (j + 0.5) * CELL];
    }
    walkable(u: number, v: number) {
        const [i, j] = this.cellOf(u, v);
        return i >= 0 && j >= 0 && i < this.nu && j < this.nv && this.walk[i * this.nv + j] === 1;
    }
    nearestWalkable(u: number, v: number): Point | null {
        if (this.walkable(u, v)) return [u, v];
        for (let r = 1; r < 40; r++)
            for (let a = 0; a < 16; a++) {
                const uu = u + Math.cos((a / 16) * Math.PI * 2) * r * 0.12,
                    vv = v + Math.sin((a / 16) * Math.PI * 2) * r * 0.12;
                if (this.walkable(uu, vv)) return [uu, vv];
            }
        return null;
    }
    zoneSpots(zone: LoungeZone): readonly Spot[] {
        return this.spots.get(zone) ?? [];
    }
    /**
     * The free spot closest to the zone's gathering point, keeping an arm's length from people already
     * standing there while the room allows it; when all are taken, a spot shared with someone.
     */
    takeSpot(zone: LoungeZone, owner: string, salt: number): Spot {
        const list = this.spots.get(zone);
        if (!list?.length) throw Error('Lounge zone has no standing spot: ' + zone);
        const taken = list.filter(spot => spot.owner);
        const free =
            list.find(spot => !spot.owner && taken.every(other => Math.hypot(other.u - spot.u, other.v - spot.v) >= SPACING)) ?? list.find(spot => !spot.owner);
        if (free) {
            free.owner = owner;
            return free;
        }
        const shared = list[Math.abs(salt) % list.length];
        return {u: shared.u, v: shared.v, owner};
    }
    releaseSpot(spot: Spot | null, owner: string) {
        if (!spot) return;
        for (const list of this.spots.values()) for (const row of list) if (row === spot && row.owner === owner) row.owner = null;
    }
    private lineOfSight(a: Point, b: Point) {
        const d = Math.hypot(b[0] - a[0], b[1] - a[1]),
            n = Math.ceil(d / 0.08);
        for (let s = 1; s <= n; s++) {
            const t = s / n,
                u = a[0] + (b[0] - a[0]) * t,
                v = a[1] + (b[1] - a[1]) * t;
            if (
                !this.walkable(u, v) ||
                !this.walkable(u + 0.12, v) ||
                !this.walkable(u - 0.12, v) ||
                !this.walkable(u, v + 0.12) ||
                !this.walkable(u, v - 0.12)
            )
                return false;
        }
        return true;
    }
    /** Waypoints from → to (both included), or null when the two are not connected. */
    findPath(from: Point, to: Point): Point[] | null {
        const start = this.nearestWalkable(...from),
            goal = this.nearestWalkable(...to);
        if (!start || !goal) return null;
        const {nu, nv, walk} = this,
            [si, sj] = this.cellOf(...start),
            [gi, gj] = this.cellOf(...goal);
        const n = nu * nv,
            cost = new Float32Array(n).fill(Infinity),
            came = new Int32Array(n).fill(-1),
            closed = new Uint8Array(n);
        const s = si * nv + sj,
            g = gi * nv + gj,
            heap: [number, number][] = [[0, s]];
        cost[s] = 0;
        const push = (f: number, i: number) => {
            heap.push([f, i]);
            let k = heap.length - 1;
            while (k > 0) {
                const p = (k - 1) >> 1;
                if (heap[p][0] <= heap[k][0]) break;
                [heap[p], heap[k]] = [heap[k], heap[p]];
                k = p;
            }
        };
        const pop = () => {
            const top = heap[0],
                last = heap.pop()!;
            if (heap.length) {
                heap[0] = last;
                let k = 0;
                for (;;) {
                    const l = 2 * k + 1,
                        r = l + 1;
                    let m = k;
                    if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
                    if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
                    if (m === k) break;
                    [heap[m], heap[k]] = [heap[k], heap[m]];
                    k = m;
                }
            }
            return top;
        };
        let found = false;
        while (heap.length) {
            const [, i] = pop();
            if (closed[i]) continue;
            closed[i] = 1;
            if (i === g) {
                found = true;
                break;
            }
            const ci = (i / nv) | 0,
                cj = i % nv;
            for (const [di, dj] of [
                [1, 0],
                [-1, 0],
                [0, 1],
                [0, -1]
            ]) {
                const ni = ci + di,
                    nj = cj + dj;
                if (ni < 0 || nj < 0 || ni >= nu || nj >= nv) continue;
                const next = ni * nv + nj;
                if (!walk[next] || closed[next]) continue;
                const c = cost[i] + 1;
                if (c < cost[next]) {
                    cost[next] = c;
                    came[next] = i;
                    push(c + Math.abs(ni - gi) + Math.abs(nj - gj), next);
                }
            }
        }
        if (!found) return null;
        const cells: Point[] = [];
        for (let i = g; i !== -1; i = came[i]) cells.push(this.centre((i / nv) | 0, i % nv));
        cells.reverse();
        cells[0] = [start[0], start[1]];
        cells[cells.length - 1] = [goal[0], goal[1]];
        const out: Point[] = [cells[0]];
        let k = 0;
        while (k < cells.length - 1) {
            let j = cells.length - 1;
            while (j > k + 1 && !this.lineOfSight(cells[k], cells[j])) j--;
            out.push(cells[j]);
            k = j;
        }
        return out;
    }
}
