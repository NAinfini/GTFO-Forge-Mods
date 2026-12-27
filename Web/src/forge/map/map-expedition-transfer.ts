type ExpeditionTransferMode = 'move' | 'copy';
import {mapRoomClosure} from './map-room-library.ts';
import {authoredRoomReferences} from './map-room-references.ts';
import {mergeRoomArchives, portableRoomArchive} from '../room/room-library-sources.ts';
import {emptyRoomArchive} from '../room/room-library-model.ts';
import {t} from '../../shared/i18n/i18n.ts';
import type {MapRundown} from './map-document.ts';
import type {MapProject, MapRoom} from './map-types.ts';
import {copyExpeditionIdentities} from './map-object-identity.ts';
import {carryItemsOfLevel} from './map-carry-items.ts';
import {mapResourceValues} from './map-forge-plans.ts';
import {equipmentReferenceKey, type RundownEquipmentReference, type WorkshopEquipmentItem} from '../rundown-equipment-reference.ts';
import {isRecord} from '../json.ts';

const equipmentKinds = new Set(['weapon', 'tool', 'consumable', 'item']);
/** The works of the Rundown's equipment pool a level depends on: one whose property profile a behavior of the level switches to, or whose
 *  block a behavior names. References the level holds itself (fixed items, sentries) travel with it and export adds them on its own. */
function poolEquipmentOfLevel(project: MapProject, pool: readonly RundownEquipmentReference[], items: readonly WorkshopEquipmentItem[]) {
    const profiles = new Set<string>(),
        blocks = new Set<number>();
    for (const {document} of project.behaviors?.definitions ?? [])
        mapResourceValues(document, (kind, value) => {
            const id = typeof value === 'string' ? value : isRecord(value) && typeof value.id === 'string' ? value.id : null;
            if (kind === 'profile' && id?.startsWith('weapon-profile:')) profiles.add(id.slice('weapon-profile:'.length));
            if (typeof value === 'number' && equipmentKinds.has(kind)) blocks.add(value);
            return value;
        });
    if (!profiles.size && !blocks.size) return [];
    const states = new Map(items.map(item => [equipmentReferenceKey(item.reference), item.state]));
    return pool.filter(reference => {
        const state = states.get(equipmentReferenceKey(reference));
        if (!isRecord(state)) return false;
        const owned = Array.isArray(state.propertyProfiles) ? state.propertyProfiles : [];
        return (typeof state.blockId === 'number' && blocks.has(state.blockId)) || owned.some(row => isRecord(row) && profiles.has(row.id as string));
    });
}

/** The destination with the level added (`destinationAfter`). Both documents are read-only snapshots the caller reads from storage for this
 *  transfer: the result shares their unchanged parts and writes nothing into them, so a caller can still write `destination` back as it was.
 *  The level brings what it depends on from the source Rundown and the destination lacks: mission items, author rooms, and the pool equipment
 *  `poolEquipmentOfLevel` finds among `equipment` (the author's equipment works); `carried` and `equipment` name what was added.
 *  Removing a moved level from the source is the caller's own edit. */
export function stageExpeditionTransfer(
    source: MapRundown,
    destination: MapRundown,
    expeditionId: string,
    mode: ExpeditionTransferMode,
    createId: () => string,
    equipment: readonly WorkshopEquipmentItem[] = []
) {
    const entry = source.expeditions.find(item => item.id === expeditionId);
    if (!entry) throw Error('EXPEDITION_NOT_FOUND');
    const transferred = mode === 'copy' ? copyExpeditionIdentities(entry, createId) : entry;
    if (destination.expeditions.some(item => item.id === transferred.id)) throw Error('DUPLICATE_EXPEDITION_ID');
    const destinationAfter = {...destination, expeditions: [...destination.expeditions, transferred]};
    // The level names its mission items by number (derived from the author id), but the definitions live on the Rundown. Bring the ones it uses.
    // An item the destination already holds under the same id stays as the destination has it: both resolve to the same item number.
    const carried = carryItemsOfLevel(transferred.project, source.carryItems).filter(item => !destination.carryItems?.some(row => row.id === item.id));
    if (carried.length) destinationAfter.carryItems = [...(destination.carryItems ?? []), ...carried];
    const held = new Set((destination.weapons ?? []).map(equipmentReferenceKey)),
        weapons = poolEquipmentOfLevel(transferred.project, source.weapons ?? [], equipment).filter(row => !held.has(equipmentReferenceKey(row)));
    if (weapons.length) destinationAfter.weapons = [...(destination.weapons ?? []), ...weapons];
    try {
        const closure = mapRoomClosure(source, [expeditionId]);
        if (closure) destinationAfter.roomLibrary = mergeRoomArchives(destinationAfter.roomLibrary ?? emptyRoomArchive(), closure);
    } catch (cause) {
        // Only on failure: find the first author room whose own closure cannot be carried, to name it to the author.
        const carries = (room: MapRoom) => {
            try {
                mergeRoomArchives(destination.roomLibrary ?? emptyRoomArchive(), portableRoomArchive(source.roomLibrary!, authoredRoomReferences([room])));
                return true;
            } catch {
                return false;
            }
        };
        const room = entry.project.rooms.find(room => authoredRoomReferences([room]).length && !carries(room));
        throw new ExpeditionTransferError(room ? t('map.levelModal.transferRoomFailed', {room: room.name}) : t('map.levelModal.transferFailed'), cause);
    }
    return {destinationAfter, transferred, carried, equipment: weapons};
}

/** A move that stopped between its two writes, read back from both documents. The target is written first and in one piece, so a
 *  target holding the level means the move landed: the source's copy is the duplicate and goes (`source` is the source to write).
 *  A target without it means the move never landed and the source still holds the only copy. */
export function settleInterruptedMove(source: MapRundown | null, target: MapRundown | null, levelId: string) {
    const landed = !!target?.expeditions.some(entry => entry.id === levelId),
        entry = source?.expeditions.find(row => row.id === levelId);
    const name = (target?.expeditions.find(row => row.id === levelId) ?? entry)?.project.name ?? '';
    if (!landed || !source || !entry) return {outcome: landed ? ('finished' as const) : ('undone' as const), name};
    return {outcome: 'finished' as const, name, source: {...source, expeditions: source.expeditions.filter(row => row !== entry)}};
}

/** A transfer failure whose message is the sentence shown to the author; the internal error stays on `cause` for the log. */
export class ExpeditionTransferError extends Error {
    constructor(message: string, cause?: unknown) {
        super(message, {cause});
        this.name = 'ExpeditionTransferError';
    }
}

/** A copy of one level of `source` with fresh identities, to append to the same Rundown. */
export function copyExpeditionWithinRundown(source: MapRundown, expeditionId: string, createId: () => string) {
    const entry = source.expeditions.find(item => item.id === expeditionId);
    if (!entry) throw Error('EXPEDITION_NOT_FOUND');
    return copyExpeditionIdentities(entry, createId);
}
