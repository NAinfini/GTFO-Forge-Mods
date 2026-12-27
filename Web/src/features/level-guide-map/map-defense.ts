import type {LayoutZone} from '../../forge/level-guide/guide-layout.ts';
import type {ReadyGuideTerrain} from '../../forge/level-guide/guide-terrain.ts';
import {zoneSpot} from './map-ground.ts';
import {terrainDoorByAddress} from './map-terrain-place.ts';
import {defenseTitle, type DefenseView} from './map-tactics.ts';
import type {MapModel} from './map-types.ts';
import {t} from '../../shared/i18n/i18n.ts';

export type Vec3 = {x: number; y: number; z: number};
export type Quat4 = {x: number; y: number; z: number; w: number};

const vec3 = (point: readonly number[]): Vec3 => ({x: -point[0]!, y: point[1]!, z: point[2]!});
function quat(rotation: readonly number[]): Quat4 {
    const x = rotation[0]!,
        y = -rotation[1]!,
        z = -rotation[2]!,
        w = rotation[3]!;
    const length = Math.hypot(x, y, z, w);
    if (length === 0) return {x: 0, y: 0, z: 0, w: 1};
    return {x: x / length, y: y / length, z: z / length, w: w / length};
}
function rotateVec3(v: Vec3, q: Quat4): Vec3 {
    const ix = q.w * v.x + q.y * v.z - q.z * v.y,
        iy = q.w * v.y + q.z * v.x - q.x * v.z,
        iz = q.w * v.z + q.x * v.y - q.y * v.x,
        iw = -q.x * v.x - q.y * v.y - q.z * v.z;
    return {
        x: ix * q.w + iw * -q.x + iy * -q.z - iz * -q.y,
        y: iy * q.w + iw * -q.y + iz * -q.x - ix * -q.z,
        z: iz * q.w + iw * -q.z + ix * -q.y - iy * -q.x
    };
}
const normalizeVec3 = (v: Vec3): Vec3 => {
    const length = Math.hypot(v.x, v.y, v.z);
    return length > 0 ? {x: v.x / length, y: v.y / length, z: v.z / length} : {x: 0, y: 0, z: 0};
};
const addScaledVec3 = (a: Vec3, b: Vec3, scale: number): Vec3 => ({x: a.x + b.x * scale, y: a.y + b.y * scale, z: a.z + b.z * scale});

export type DefensePlacement = {
    id: string;
    marker: DefenseView;
    door: ReadyGuideTerrain['doors'][number];
    dimension: number;
    /** glTF scene coordinates, shared by 3D and the 2D projection. */
    origin: Vec3;
    rotation: Quat4;
    at: Vec3;
    hasSide: boolean;
    /** Spacing separates icons; it is never an authored or measured deployment distance. */
    displaySpacing: boolean;
};
export type DefenseIssue = {id: string; marker: DefenseView; reason: 'door' | 'side' | 'dimension'};

/** Resolve only exported doors. The placement arithmetic is shared with the existing 3D
 * markers: foam stays on the door; an authored side points into that zone; otherwise
 * icons sit alongside the door without choosing a side. The 1.5 m fallback and slot
 * offsets are display spacing only. Labels must continue to use marker.distance. */
export function defensePlacements(
    terrain: ReadyGuideTerrain | undefined,
    zones: readonly LayoutZone[],
    markers: readonly DefenseView[],
    visible?: ReadonlySet<string>
): {placements: DefensePlacement[]; issues: DefenseIssue[]} {
    const placements: DefensePlacement[] = [],
        issues: DefenseIssue[] = [];
    if (!terrain) return {placements, issues};
    const slots = new Map<string, number>(),
        seen = new Set<string>();
    for (const [index, marker] of markers.entries()) {
        const key = marker.kind + '|' + marker.door + '|' + marker.side + '|' + marker.distance;
        if (seen.has(key)) continue;
        seen.add(key);
        const id = 'defense/' + index,
            issue = (reason: DefenseIssue['reason']) => issues.push({id, marker, reason});
        // The shared resolver already rejects ambiguous pathless doors; explicitly reject
        // repeated routed bindings too rather than silently taking the first export.
        if (terrain.doors.filter(door => door.guideDoor?.address === marker.door).length > 1) {
            issue('door');
            continue;
        }
        const door = terrainDoorByAddress(terrain, zones, marker.door);
        if (!door) {
            issue('door');
            continue;
        }
        if (visible && !(marker.side ? visible.has(marker.side) : door.zoneIds.some(zone => zone && visible.has(zone)))) continue;
        const dimensions = new Set(terrain.zones.filter(zone => door.zoneIds.includes(zone.id)).map(zone => zone.dimension));
        if (dimensions.size !== 1) {
            issue('dimension');
            continue;
        }
        const dimension = [...dimensions][0]!,
            sideZone = marker.side ? terrain.zones.find(zone => zone.id === marker.side) : undefined;
        if (marker.side && (!sideZone || !door.zoneIds.includes(marker.side) || sideZone.dimension !== dimension)) {
            issue('side');
            continue;
        }
        const origin = vec3(door.position),
            rotation = quat(door.rotation);
        const slotKey = marker.door + '|' + (sideZone ? marker.side : ''),
            slot = slots.get(slotKey) ?? 0;
        const rotatedLateral = rotateVec3({x: 1, y: 0, z: 0}, rotation),
            lateral = normalizeVec3({x: rotatedLateral.x, y: 0, z: rotatedLateral.z});
        let at: Vec3 = {...origin},
            displaySpacing = false,
            hasSide = false;
        if (marker.kind === 'foam') at = {x: origin.x, y: origin.y + 1.2, z: origin.z};
        else if (marker.distance === 0) {
            // A point on the door needs no direction, even when the zone centre is
            // exactly the same point. Never turn an authored zero into icon spacing.
        } else if (sideZone) {
            const spot = vec3(zoneSpot(terrain, sideZone)),
                toward = {x: spot.x - origin.x, y: 0, z: spot.z - origin.z},
                lengthSq = toward.x * toward.x + toward.z * toward.z;
            if (lengthSq === 0 && marker.distance !== null) {
                issue('side');
                continue;
            }
            hasSide = lengthSq > 0;
            if (hasSide) {
                at = addScaledVec3(at, normalizeVec3(toward), marker.distance ?? 1.5);
                at = addScaledVec3(at, lateral, (slot % 2 ? 1 : -1) * Math.ceil(slot / 2) * 0.8);
            } else at = addScaledVec3(at, lateral, (slot % 2 ? -1 : 1) * (1.4 + Math.floor(slot / 2) * 0.9));
            displaySpacing = marker.distance === null || slot > 0;
        } else {
            at = addScaledVec3(at, lateral, (slot % 2 ? -1 : 1) * (1.4 + Math.floor(slot / 2) * 0.9));
            displaySpacing = true;
        }
        slots.set(slotKey, slot + 1);
        placements.push({id, marker, door, dimension, origin, rotation, at, hasSide, displaySpacing});
    }
    return {placements, issues};
}

/** Authored advice stays separate from positions offset solely to keep icons readable. */
export function defensePlacementTitle(model: MapModel, placement: DefensePlacement): string {
    return [defenseTitle(model, placement.marker), placement.displaySpacing ? t('levelGuide.defense.displaySpacing') : ''].filter(Boolean).join('\n');
}
