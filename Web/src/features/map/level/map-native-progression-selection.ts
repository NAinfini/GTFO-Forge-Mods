import type {MapProject} from '../../../forge/map/map-types.ts';
import {bulkheadDoorZone, zoneForDoor} from '../../../forge/map/map-zone-tree.ts';
import {nativeObjects} from '../../../forge/map/map-native-values.ts';
import type {MapSelection} from '../state/map-selection.ts';
import {encodeSelection, decodeSelection} from '../state/map-selection.ts';
import type {ProblemField} from '../../../shared/editor/problems.tsx';
import {t} from '../../../shared/i18n/i18n.ts';

/** Generation refusals and export checks share the same author-identity locate path. */
export type MapCheckObject =
    | {kind: 'zone' | 'door' | 'key' | 'fixed-item' | 'terminal'; authorId: string; zoneId?: string}
    | {kind: 'unavailable'; reason: string}
    | {kind: 'room'; authorId: string}
    | {kind: 'connector'; authorId: string; roomId: string};

/** Problem results can outlive the terminal order that produced them. */
export interface ProgressionProblemField extends ProblemField {
    progressionObject?: MapCheckObject;
}
export function progressionProblemField(project: MapProject, selection: MapSelection): ProgressionProblemField {
    const object = progressionObjectForSelection(project, selection);
    return {object: encodeSelection(selection), page: 'settings', field: '', ...(object ? {progressionObject: object} : {})};
}
export function progressionObjectForProblemField(project: MapProject, field: ProgressionProblemField): MapCheckObject | null {
    return field.progressionObject ?? progressionObjectForSelection(project, field.object ? decodeSelection(field.object) : null);
}

/** Snapshot author identity when checks run, before drafts or later edits reorder rows. */
export function progressionObjectForSelection(project: MapProject, selection: MapSelection | null): MapCheckObject | null {
    if (!selection) return null;
    if (['door', 'key', 'fixed-item', 'zone', 'room'].includes(selection.type))
        return {kind: selection.type as 'door' | 'key' | 'fixed-item' | 'zone' | 'room', authorId: selection.id};
    if (selection.type === 'connector')
        return selection.roomId
            ? {kind: 'connector', authorId: selection.id, roomId: selection.roomId}
            : {kind: 'unavailable', reason: t('mapLocate.objectUnavailable')};
    if (selection.type !== 'terminal') return null;
    const zone = project.zones.find(row => row.id === selection.roomId),
        index = Number(selection.id);
    const row =
        zone && Number.isSafeInteger(index) && index >= 0 && String(index) === selection.id
            ? nativeObjects(zone.nativeFields.TerminalPlacements)[index]
            : undefined;
    return zone && typeof row?.authorId === 'string'
        ? {kind: 'terminal', authorId: row.authorId, zoneId: zone.id}
        : {kind: 'unavailable', reason: t('mapLocate.objectUnavailable')};
}
/** Re-resolve a stable author identity against the current project before selecting. */
export function nativeProgressionSelection(project: MapProject, object: MapCheckObject): MapSelection | null {
    if (object.kind === 'unavailable') return null;
    const id = object.authorId;
    if (object.kind === 'connector') return project.rooms.some(row => row.id === object.roomId) ? {type: 'connector', id, roomId: object.roomId} : null;
    if (object.kind === 'room') return project.rooms.some(row => row.id === id) ? {type: 'room', id, roomId: id} : null;
    if (object.kind === 'zone') return project.zones.some(row => row.id === id) ? {type: 'zone', id} : null;
    if (object.kind === 'door')
        return (project.doors.some(row => row.id === id) || bulkheadDoorZone(project, id)) && zoneForDoor(project, id) ? {type: 'door', id} : null;
    if (object.kind === 'key') {
        const key = project.pickups.find(row => row.id === id),
            zoneId = key?.candidateZoneIds.find(id => project.zones.some(zone => zone.id === id));
        return key ? {type: 'key', id, ...(zoneId ? {zoneId} : {})} : null;
    }
    if (object.kind === 'fixed-item') {
        const room = project.rooms.find(room => room.fixedItems?.some(row => row.id === id));
        return room ? {type: 'fixed-item', id, roomId: room.id} : null;
    }
    const terminals = project.zones.flatMap(zone =>
        nativeObjects(zone.nativeFields.TerminalPlacements).flatMap((terminal, index) => (terminal.authorId === id ? [{zone, index}] : []))
    );
    return terminals.length === 1 ? {type: 'terminal', id: String(terminals[0].index), roomId: terminals[0].zone.id} : null;
}
