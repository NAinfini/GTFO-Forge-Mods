import type {MapProject, NativeRoomTemplate} from '../../../forge/map/map-types.ts';
import type {MapConnectorIssue} from '../../../shared/render/map-view-connectors.ts';
import type {EditorProblem} from '../../../shared/editor/problems.tsx';
import {t} from '../../../shared/i18n/i18n.ts';
import {encodeSelection} from '../state/map-selection.ts';
import {roomTitle} from '../../../forge/map/map-room-title.ts';
import {roomDoorProfile} from '../../../forge/room/room-door-match.ts';

const reasonKey: Record<MapConnectorIssue['reason'], string> = {
    selection: 'mapRoomViewer.connectorIssueSelection',
    geometry: 'mapRoomViewer.connectorIssueGeometry',
    gate: 'mapRoomViewer.connectorIssueGate',
    placement: 'mapRoomViewer.connectorIssuePlacement',
    surface: 'mapRoomViewer.connectorIssueSurface',
    model: 'mapRoomViewer.connectorIssueModel'
};

/** One visible diagnosis per socket, with native identities retained in the diagnostic data only. */
export function mapConnectorProblems(
    project: MapProject,
    issues: readonly MapConnectorIssue[],
    language: string,
    templates: readonly NativeRoomTemplate[]
): EditorProblem[] {
    const rows = new Map<string, EditorProblem>();
    for (const issue of issues) {
        const room = project.rooms.find(room => room.id === issue.roomId);
        if (!room) continue;
        const neighbor = project.rooms.find(room => room.id === issue.neighbor?.roomId);
        const id = 'connector:' + JSON.stringify([issue.roomId, issue.doorwayId]);
        const message = t(reasonKey[issue.reason], {}, language);
        const previous = rows.get(id);
        if (previous) {
            if (!previous.message.includes(message)) previous.message += ' ' + message;
            continue;
        }
        const template = templates.find(row => row.sourcePrefab?.toLowerCase() === room.sourcePrefab?.toLowerCase()),
            door = roomDoorProfile(template ?? room).doors.findIndex(row => row.id === issue.doorwayId) + 1;
        rows.set(id, {
            id,
            severity: 'warning',
            message,
            where: neighbor
                ? t(
                      'mapRoomViewer.connectorLocation',
                      {
                          from: roomTitle(project, room, templates),
                          to: roomTitle(project, neighbor, templates),
                          door: door || t('mapRoomViewer.boundaryDoor', {}, language)
                      },
                      language
                  )
                : t(
                      'mapRoomViewer.connectorWallLocation',
                      {room: roomTitle(project, room, templates), door: door || t('mapRoomViewer.boundaryDoor', {}, language)},
                      language
                  ),
            field: {
                object: encodeSelection({id: issue.doorwayId, type: 'connector', roomId: room.id}),
                page: 'settings',
                field: 'map-connector:' + encodeSelection({id: issue.doorwayId, type: 'connector', roomId: room.id})
            }
        });
    }
    return [...rows.values()];
}
