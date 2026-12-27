import type {MapProject, MapRoom} from './map-types.ts';
import {weakDoorRoomId} from '../map-object-address.ts';

/** Only connections that the existing zone-room generation document actually carries. The elevator/root
 * connection is not a room-plan connection and cannot be guessed from a native traversal index. */
export function authoredWeakDoorRooms(project: Pick<MapProject, 'rooms' | 'entryRoomId'>): MapRoom[] {
    return project.rooms.filter(room => {
        const edge = room.connection,
            from = edge && project.rooms.find(value => value.id === edge.fromRoomId);
        const root = project.rooms.find(value => value.zoneId === room.zoneId && value.id !== project.entryRoomId);
        return edge?.kind === 'weak' && from?.zoneId === room.zoneId && room !== root && from.id !== project.entryRoomId;
    });
}
export function authoredWeakDoorRoom(project: Pick<MapProject, 'rooms' | 'entryRoomId'>, objectId: string): MapRoom | null {
    const id = weakDoorRoomId(objectId);
    return id === null ? null : (authoredWeakDoorRooms(project).find(room => room.id === id) ?? null);
}
