import type {MapProject} from './map-types.ts';
import {mapSystemObjectScope} from './map-system-objects.ts';
import {scanRoutePointId, scanRoutePoints} from './map-scan-route.ts';
import type {MapTriggerZone} from './map-trigger-zone.ts';
import {unityQuaternion} from '../rotation.ts';
import type {RoomPoseVector} from './room-pose.ts';

type RoomFootprintKind =
    | 'fixed-item'
    | 'enemy'
    | 'sack'
    | 'landing'
    | 'trigger-zone'
    | 'scan-point'
    | 'interaction-point'
    | 'teleport-area'
    | 'wave-point'
    | 'system-object';
/** Derived navigation targets for existing authoring objects; not persisted state.
 * Structurally compatible with the editor selection without importing the UI layer. */
interface RoomFootprintSelection {
    type: 'fixed-item' | 'enemy' | 'dimension-landing' | 'trigger-zone' | 'scan-point' | 'interaction-point' | 'wave-point' | 'system-object';
    id: string;
    roomId: string;
}
interface RoomFootprintIssue {
    /** Stable author identity; scan points retain their puzzle/component/index identity. */
    key: string;
    code: 'outside-footprint' | 'footprint-unverified' | 'position-invalid';
    roomId: string;
    kind: RoomFootprintKind;
    objectId: string;
    /** Null means this object has no existing map-selection target. Never fabricate one. */
    selection: RoomFootprintSelection | null;
    params: Record<string, string | number>;
}

type Volume = Pick<MapTriggerZone, 'shape' | 'size' | 'rotation'>;
/** Exact X/Z support extents in game coordinates, using the stored Unity Euler rotation (degrees).
 * Sphere/capsule/cylinder use the same x diameter and y height as triggerZoneContains.
 * These projected extents are not floor, room-volume, or navigation evidence. */
function volumeFootprintExtents(volume: Volume): [number, number] | null {
    if (
        volume.size.length !== 3 ||
        !volume.size.every(n => Number.isFinite(n) && n > 0) ||
        volume.rotation.length !== 3 ||
        !volume.rotation.every(Number.isFinite)
    )
        return null;
    const [x, y, z, w] = unityQuaternion(volume.rotation);
    const rows = [
        [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
        [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]
    ];
    const [sx, sy, sz] = volume.size,
        r = sx / 2;
    const extent = (row: number[]): number => {
        if (volume.shape === 'box') return (Math.abs(row[0]) * sx + Math.abs(row[1]) * sy + Math.abs(row[2]) * sz) / 2;
        if (volume.shape === 'sphere') return r;
        if (volume.shape === 'capsule') return r + Math.abs(row[1]) * Math.max(sy / 2 - r, 0);
        return r * Math.hypot(row[0], row[2]) + (Math.abs(row[1]) * sy) / 2;
    };
    return [extent(rows[0]), extent(rows[1])];
}

/** Read-only review of authored attachments against the current X/Z size around each room's centre (`centerOf`, game coordinates).
 * Like fixedGroundProblem, the footprint edge itself is outside. No native coordinates,
 * floor heights, collision checks, or navigation claims are inferred from room size.
 * Recompute after replacement, reposition, reopen or undo; nothing is saved or moved. */
export function roomFootprintIssues(project: MapProject, centerOf: (roomId: string) => RoomPoseVector, roomId?: string): RoomFootprintIssue[] {
    const issues: RoomFootprintIssue[] = [],
        rooms = new Map(project.rooms.map(room => [room.id, room]));
    const inspect = (
        kind: RoomFootprintKind,
        id: string,
        owner: string,
        positions: readonly (readonly number[])[],
        selection: RoomFootprintSelection | null,
        params: RoomFootprintIssue['params'],
        extents: [number, number] | null = [0, 0]
    ) => {
        if (roomId !== undefined && owner !== roomId) return;
        const size = rooms.get(owner)?.size;
        const known = !!size && Number.isFinite(size[0]) && size[0] > 0 && Number.isFinite(size[2]) && size[2] > 0;
        const invalid = !extents || positions.some(p => p.length !== 3 || !p.every(Number.isFinite));
        const [cx, , cz] = centerOf(owner);
        const outside =
            known && !invalid && positions.some(p => Math.abs(p[0] - cx) + extents![0] >= size![0] / 2 || Math.abs(p[2] - cz) + extents![1] >= size![2] / 2);
        const code = invalid ? 'position-invalid' : !known ? 'footprint-unverified' : outside ? 'outside-footprint' : null;
        if (code) issues.push({key: JSON.stringify([owner, kind, id]), code, roomId: owner, kind, objectId: id, selection, params});
    };
    for (const room of project.rooms) {
        for (const [index, item] of (room.fixedItems ?? []).entries())
            inspect(
                'fixed-item',
                item.id,
                room.id,
                [item.position],
                {type: 'fixed-item', id: item.id, roomId: room.id},
                {ordinal: index + 1, ...(item.kind === 'item' ? {itemId: item.itemId} : {name: item.kind})}
            );
        for (const [index, enemy] of (room.enemySpawns ?? []).entries())
            inspect('enemy', enemy.id, room.id, [enemy.position], {type: 'enemy', id: enemy.id, roomId: room.id}, {ordinal: index + 1, enemyId: enemy.enemyId});
        for (const [index, sack] of (room.respawnSacks ?? []).entries()) inspect('sack', sack.id, room.id, [sack.position], null, {ordinal: index + 1});
        for (const landing of room.dimensionLandings ?? [])
            inspect('landing', landing.id, room.id, [landing.position], {type: 'dimension-landing', id: landing.id, roomId: room.id}, {slot: landing.slot + 1});
    }
    for (const zone of project.triggerZones ?? [])
        inspect(
            'trigger-zone',
            zone.id,
            zone.roomId,
            zone.route?.points.length ? zone.route.points : [zone.position],
            {type: 'trigger-zone', id: zone.id, roomId: zone.roomId},
            {name: zone.name},
            volumeFootprintExtents(zone)
        );
    for (const area of project.teleportAreas ?? [])
        inspect('teleport-area', area.id, area.roomId, [area.position], null, {name: area.name}, volumeFootprintExtents(area));
    for (const point of project.interactionPoints ?? [])
        inspect(
            'interaction-point',
            point.id,
            point.roomId,
            [point.position],
            {type: 'interaction-point', id: point.id, roomId: point.roomId},
            {name: point.name}
        );
    for (const {key, point} of scanRoutePoints(project)) {
        const id = scanRoutePointId(key);
        inspect(
            'scan-point',
            id,
            point.roomId,
            [point.position],
            {type: 'scan-point', id, roomId: point.roomId},
            {puzzle: key.puzzle, component: key.component + 1, index: key.index + 1}
        );
    }
    for (const wave of project.waves ?? [])
        if (wave.spawn.kind === 'point')
            inspect(
                'wave-point',
                wave.id,
                wave.spawn.roomId,
                [wave.spawn.position],
                {type: 'wave-point', id: wave.id, roomId: wave.spawn.roomId},
                {name: wave.name}
            );
    for (const object of project.systemObjects ?? [])
        if (mapSystemObjectScope[object.kind] === 'room' && object.roomId)
            inspect(
                'system-object',
                object.id,
                object.roomId,
                [object.position ?? []],
                {type: 'system-object', id: object.id, roomId: object.roomId},
                {name: object.name}
            );
    return issues;
}
