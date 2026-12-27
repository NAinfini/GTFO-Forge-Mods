import type {MapProject} from '../../../forge/map/map-types.ts';
import {bulkheadDoorZone} from '../../../forge/map/map-zone-tree.ts';
import {generationRooms} from '../../../forge/map/map-room-layout.ts';
import {zoneEntryRoom} from '../../../forge/map/map-room-topology.ts';
import {nativeObjects} from '../../../forge/map/map-native-values.ts';
import {isFixedTaskObject} from '../../../forge/map/map-fixed-task-objects.ts';
import type {RoomBoundary} from '../../../forge/room/room-boundaries.ts';
import type {MapViewFocusTarget} from '../../../shared/render/map-view.ts';
import type {MapSelection} from '../state/map-selection.ts';

/** The door's two rooms: `parent` is the side the player walks in from, `room` is the zone entrance behind the door. */
function doorEntry(project: MapProject, doorId: string) {
    const bulkhead = bulkheadDoorZone(project, doorId);
    const zone = project.zones.find(zone => (bulkhead ? zone.id === bulkhead : zone.entryDoorId === doorId));
    if (!zone) return null;
    const room = generationRooms(project, zone.id)[0],
        edge = room?.connection;
    const parent = edge && project.rooms.find(row => row.id === edge.fromRoomId);
    if (!room || !edge || !parent || parent.zoneId === zone.id || (!bulkhead && parent.zoneId !== zone.parentZoneId)) return null;
    return {room, edge, parent};
}
/** The room the player comes from, so the camera can look at the door from its progression front first. */
export function doorApproachRoomId(selection: MapSelection | null, project: MapProject): string | undefined {
    return selection?.type === 'door' ? doorEntry(project, selection.id)?.parent.id : undefined;
}

/** The inverse of the door cases below: the 2D selection a drawn doorway stands for (either side of the pair).
 *  Null when the doorway is not the connection between two rooms (a wall cap, a free exit). */
export function doorSelectionAt(project: MapProject, roomId: string, doorwayId: string): MapSelection | null {
    const child =
        project.rooms.find(row => row.id === roomId && row.connection?.doorwayId === doorwayId) ??
        project.rooms.find(row => row.connection?.fromRoomId === roomId && row.connection.fromDoorwayId === doorwayId);
    const edge = child?.connection;
    if (!child || !edge) return null;
    const zone = project.zones.find(row => row.id === child.zoneId);
    const entrance = !!zone?.entryDoorId && zoneEntryRoom(project, zone.id)?.id === child.id;
    return entrance ? {type: 'door', id: zone.entryDoorId!, roomId: child.id} : {type: 'connector', id: edge.doorwayId, roomId: child.id};
}

/** Resolve author identities only; the renderer still has to find drawn geometry. */
export function focusTargetOf(
    selection: MapSelection | null,
    project: MapProject,
    zoneId: string | null,
    boundaries: readonly RoomBoundary[]
): MapViewFocusTarget | null {
    if (!selection) return null;
    if (selection.type === 'room') return {id: selection.id, roomId: selection.id};
    if (selection.type === 'connector') {
        const boundary = boundaries.find(row => row.roomId === selection.roomId && row.doorwayId === selection.id);
        return boundary ? {id: selection.id, boundary: {roomId: boundary.roomId, doorwayId: boundary.doorwayId}} : null;
    }
    if (selection.type === 'door') {
        const entry = doorEntry(project, selection.id);
        if (!entry) return null;
        const {room, edge, parent} = entry;
        const pair = boundaries.filter(
            row =>
                row.kind === 'gated' &&
                ((row.roomId === room.id &&
                    row.doorwayId === edge.doorwayId &&
                    row.neighbor?.roomId === parent.id &&
                    row.neighbor.doorwayId === edge.fromDoorwayId) ||
                    (row.roomId === parent.id &&
                        row.doorwayId === edge.fromDoorwayId &&
                        row.neighbor?.roomId === room.id &&
                        row.neighbor.doorwayId === edge.doorwayId))
        );
        // The side that owns the drawn gate first; either side marks the same opening.
        const boundary = pair.find(row => row.geometryOwner) ?? pair[0];
        return boundary ? {id: selection.id, boundary: {roomId: boundary.roomId, doorwayId: boundary.doorwayId}} : null;
    }
    if (selection.type === 'key') {
        const candidates = project.pickups.find(row => row.id === selection.id)?.candidateZoneIds ?? [];
        const zoneIds = project.zones.filter(zone => candidates.includes(zone.id)).map(zone => zone.id);
        return zoneIds.length ? {id: selection.id, zoneIds} : null;
    }
    // A power cell requirement sits in the zone it was listed under.
    if (selection.type === 'power')
        return selection.zoneId && project.zones.some(zone => zone.id === selection.zoneId) ? {id: selection.id, zoneIds: [selection.zoneId]} : null;
    if (selection.type === 'terminal') {
        const zone = project.zones.find(row => row.id === selection.roomId),
            index = Number(selection.id);
        const entry =
            zone && Number.isSafeInteger(index) && index >= 0 && String(index) === selection.id
                ? nativeObjects(zone.nativeFields.TerminalPlacements)[index]
                : undefined;
        if (!zone || !entry) return null;
        const host =
            typeof entry.authorId === 'string'
                ? project.rooms
                      .filter(room => room.zoneId === zone.id)
                      .flatMap(room =>
                          (room.fixedItems ?? []).filter(
                              item =>
                                  isFixedTaskObject(item) &&
                                  item.kind === 'terminal' &&
                                  item.role.zoneId === zone.id &&
                                  item.role.placementId === entry.authorId
                          )
                      )
                : [];
        // Ambiguous placement evidence must not pick an arbitrary terminal.
        return host.length === 1 ? {id: host[0].id, zoneId: zone.id} : {id: selection.id, zoneIds: [zone.id]};
    }
    if (selection.type === 'fixed-item') {
        const room = project.rooms.find(room => room.id === selection.roomId && room.fixedItems?.some(item => item.id === selection.id));
        return room ? {id: selection.id, objectOnly: true} : null;
    }
    if (
        selection.type === 'model' ||
        selection.type === 'enemy' ||
        selection.type === 'dimension-landing' ||
        selection.type === 'extraction-point' ||
        selection.type === 'entry-landing' ||
        selection.type === 'scan-point' ||
        selection.type === 'trigger-zone' ||
        selection.type === 'interaction-point' ||
        selection.type === 'wave-point' ||
        selection.type === 'system-object'
    )
        return {id: selection.id, ...(selection.roomId ? {roomId: selection.roomId} : {})};
    if (selection.type === 'zone') return {id: selection.id, zoneId: selection.id};
    if (selection.type === 'random-item' || selection.type === 'model-rule' || selection.type === 'enemy-rule' || selection.type === 'enemy-budget') {
        const zone = selection.zoneId ?? zoneId;
        return {id: selection.id, ...(zone ? {zoneId: zone} : {})};
    }
    return null;
}
