import type {LoungeZone} from '../../forge/api-contract.ts';
import {project, unproject, type LoungeGeometry} from '../../forge/lounge/geometry.ts';
import type {PlacedProp} from '../../forge/lounge/props.ts';

/**
 * Where each room's name is written: derived from the room's geometry, never placed by hand. The name is drawn
 * above all scene art, so its anchor is chosen where the whole name box covers only open floor of its own room:
 * not over walls, the glass cell, the drop pit, a doorway or any piece of furniture. Among those spots the one
 * nearest a door or wall wins, keeping the centre free for people.
 *
 * The box is in projected metres (screen x = (u−v)·C, y = (u+v)·S): a name of about 85 × 18 px at 45 px/m.
 */
const LABEL_BOX = {w: 1.9, h: 0.4} as const;
const STEP = 0.25;

/** Screen boxes (projected metres) of everything a name must not cover. */
function blockers(geometry: LoungeGeometry, props: readonly PlacedProp[]) {
    const boxes: {x0: number; y0: number; x1: number; y1: number}[] = [];
    const add = (u0: number, v0: number, u1: number, v1: number, z0: number, z1: number) => {
        let x0 = Infinity,
            y0 = Infinity,
            x1 = -Infinity,
            y1 = -Infinity;
        for (const u of [u0, u1])
            for (const v of [v0, v1])
                for (const z of [z0, z1]) {
                    const [x, y] = project(u, v, z);
                    x0 = Math.min(x0, x);
                    x1 = Math.max(x1, x);
                    y0 = Math.min(y0, y);
                    y1 = Math.max(y1, y);
                }
        boxes.push({x0, y0, x1, y1});
    };
    for (const prop of props) {
        const f = prop.footprint;
        add(f.u0, f.v0, f.u1, f.v1, prop.lift, prop.lift + prop.height);
    }
    for (const zone of geometry.zones) {
        if (zone.sealed) add(zone.sealed.u0, zone.sealed.v0, zone.sealed.u1, zone.sealed.v1, 0, 2.3);
        if (zone.pit) add(zone.pit[0], zone.pit[1], zone.pit[2], zone.pit[3], 0, 0);
    }
    for (const door of geometry.doors) {
        const half = 1.3;
        if (door.axis === 'u') add(door.at - 0.4, door.c - half, door.at + 0.1, door.c + half, 0, 2.6);
        else add(door.c - half, door.at - 0.4, door.c + half, door.at + 0.1, 0, 2.6);
    }
    return boxes;
}

/** Whether a name centred on floor point (u, v) of `zone` covers only open floor of that room. */
function labelFits(geometry: LoungeGeometry, boxes: ReturnType<typeof blockers>, zone: LoungeZone, u: number, v: number) {
    const [cx, cy] = project(u, v, 0),
        hw = LABEL_BOX.w / 2,
        hh = LABEL_BOX.h / 2;
    for (let a = 0; a <= 8; a++)
        for (let b = 0; b <= 2; b++) {
            const [pu, pv] = unproject(cx - hw + (a / 8) * LABEL_BOX.w, cy - hh + (b / 2) * LABEL_BOX.h, 0);
            if (geometry.zoneAt(pu, pv) !== zone || !geometry.standable(pu, pv)) return false;
        }
    return !boxes.some(box => cx + hw > box.x0 && cx - hw < box.x1 && cy + hh > box.y0 && cy - hh < box.y1);
}

/** The anchor (floor point, world metres) of every room's name. */
export function roomLabelAnchors(geometry: LoungeGeometry, props: readonly PlacedProp[]): Map<LoungeZone, [number, number]> {
    const boxes = blockers(geometry, props),
        out = new Map<LoungeZone, [number, number]>();
    for (const zone of geometry.zones) {
        const free: [number, number][] = [];
        for (const [u0, v0, u1, v1] of zone.rects)
            for (let u = u0 + STEP / 2; u < u1; u += STEP)
                for (let v = v0 + STEP / 2; v < v1; v += STEP) if (geometry.zoneAt(u, v) === zone.id && geometry.standable(u, v)) free.push([u, v]);
        const doors = geometry.doors.filter(door => door.room === zone.id || door.other === zone.id);
        let best: [number, number] | null = null,
            bestDistance = Infinity;
        for (const [u, v] of free) {
            // Find the actual boundary, including cut corners and joined rectangles.
            let edge = 4;
            for (let distance = STEP; distance <= 4; distance += STEP) {
                if (
                    [
                        [u - distance, v],
                        [u + distance, v],
                        [u, v - distance],
                        [u, v + distance]
                    ].some(([a, b]) => geometry.zoneAt(a, b) !== zone.id)
                ) {
                    edge = distance;
                    break;
                }
            }
            const doorDistance = doors.length ? Math.min(...doors.map(door => Math.hypot(u - door.u, v - door.v))) : 0;
            const d = edge + doorDistance * 0.01;
            if (d < bestDistance && labelFits(geometry, boxes, zone.id, u, v)) {
                best = [u, v];
                bestDistance = d;
            }
        }
        if (!best) throw Error('No open floor for the name of ' + zone.id);
        out.set(zone.id, best);
    }
    return out;
}
