import type {MapFixedItem, MapFixedTaskObject, MapRoom, MapProject} from '../../../forge/map/map-types.ts';
import type {ProblemField} from '../../../shared/editor/problems.tsx';
import {encodeSelection} from '../state/map-selection.ts';

/** The checklist and the existing task-device role button share this exact field. */
export const taskObjectRoleField = 'map-task-object-role';

/** Presentation only: validation and legal role choices remain with their existing owners.
 * A missing role must be chosen before moving a device can fix its placement. */
export function fixedTaskRepairProblem(
    issue: {code: string; text: string},
    room: Pick<MapRoom, 'id'>,
    item: MapFixedItem & MapFixedTaskObject,
    copy: {device: string; role?: {title: string; roomProblem: string | null} | null}
): {text: string; objectId: string; field: ProblemField} {
    const misplaced = issue.code === 'fixed_object_room_zone';
    return {
        objectId: item.id,
        text: [copy.device, copy.role?.title, misplaced ? (copy.role?.roomProblem ?? issue.text) : issue.text].filter(Boolean).join(' · '),
        field: {
            object: encodeSelection({type: 'fixed-item', id: item.id, roomId: room.id}),
            page: 'settings',
            field: misplaced && copy.role ? 'map-inspector.moveEnemyRoom.2' : taskObjectRoleField
        }
    };
}

/** The fixed-item inspector owns the editable source choice for a numeric Item reference. */
export const fixedItemEquipmentField = 'map-fixed-item-equipment';
export function fixedItemRepairField(
    project: Pick<MapProject, 'rooms'>,
    target: import('../../../forge/page-routes.ts').MapRepairLocationTarget
): ProblemField | undefined {
    if (target.kind !== 'fixed-item' || !target.roomId || !target.objectId || !/^rooms\[\d+\]\.fixedItems\[\d+\]\.(?:itemId|reference)$/.test(target.fieldPath))
        return;
    const rooms = project.rooms.filter(room => room.id === target.roomId);
    if (rooms.length !== 1) return;
    const items = (rooms[0]!.fixedItems ?? []).filter(item => item.id === target.objectId);
    if (items.length !== 1 || items[0]!.kind !== 'item') return;
    return {object: encodeSelection({type: 'fixed-item', id: target.objectId, roomId: target.roomId}), page: 'settings', field: fixedItemEquipmentField};
}
