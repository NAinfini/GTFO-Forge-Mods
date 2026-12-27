import type {MapProject, MapRoom, NativeRoomTemplate} from './map-types.ts';
import {roomDoorwayPose} from './map-room-generation.ts';
import {groundPoint, type PlacementGround} from './map-placement-ground.ts';
import type {MapRoomPoint} from './map-room-point.ts';

/** Choose the terminal's own side of the actual connection, never change its native zone. */
export function terminalDoorRoom(project: MapProject, zoneId: string, doorId: string): {room: MapRoom; doorwayId: string} | null {
    const zone = project.zones.find(row => row.entryDoorId === doorId);
    const to =
        zone && project.rooms.find(room => room.zoneId === zone.id && room.connection && room.connection.kind !== 'none' && room.connection.kind !== 'weak');
    const edge = to?.connection,
        from = edge && project.rooms.find(room => room.id === edge.fromRoomId);
    if (!edge || !from || !to) return null;
    if (from.zoneId === zoneId && from.id !== project.entryRoomId) return {room: from, doorwayId: edge.fromDoorwayId};
    if (to.zoneId === zoneId && to.id !== project.entryRoomId) return {room: to, doorwayId: edge.doorwayId};
    return null;
}

/** Suggested point only: actual floor triangles near the measured doorway, facing into the room so a
 * player looking at the terminal looks towards the door. Missing geometry never supplies a fake floor. */
export function terminalDoorPoint(room: MapRoom, doorwayId: string, templates: NativeRoomTemplate[], ground: PlacementGround): MapRoomPoint | null {
    const door = roomDoorwayPose(room, doorwayId, templates);
    if (!door) return null;

    const p = door.position,
        out = [door.forward[0], door.forward[2]],
        length = Math.hypot(...out);
    if (length < 0.99) return null;
    const [dx, dz] = out.map(value => value / length);
    // Beside the doorway first (3 m to a side, 2 m in), then outwards: a vanilla room's own floor often stops several metres short
    // of the doorway (the plug fills that strip in game), so the nearest floor on the door's level within 12 m is the suggestion.
    // The level check keeps a lintel or a ledge above the door from passing as floor.
    for (const [inward, sideways] of doorSideOffsets) {
        const point = groundPoint(room, ground, p[0] - dx * inward - dz * sideways, p[2] - dz * inward + dx * sideways, p[1]);
        if (point && Math.abs(point[1] - p[1]) <= doorLevel) return {roomId: room.id, position: point, yaw: (Math.atan2(-dx, -dz) * 180) / Math.PI};
    }
    return null;
}
const doorLevel = 1.5;
const fromBeside = ([inward, sideways]: readonly [number, number]) => Math.hypot(inward - 2, Math.abs(sideways) - 3);
const doorSideOffsets = Array.from({length: 12}, (_, step) => step + 1)
    .flatMap(inward => [2, 3, 4, 5, 6].flatMap(side => [[inward, side] as const, [inward, -side] as const]))
    .sort((a, b) => fromBeside(a) - fromBeside(b));
