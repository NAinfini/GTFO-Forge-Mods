import {t} from '../../shared/i18n/i18n.ts';
import type {MapRundown} from './map-document.ts';
import {mergeRoomArchives} from '../room/room-library-sources.ts';
import {emptyRoomArchive} from '../room/room-library-model.ts';
import {positionExpedition} from './map-rundown.ts';

export interface ExpeditionImportPosition {
    expeditionId: string;
    tier: string;
    position: number;
    settings?: 'source' | 'destination';
}

export function expeditionImportSettingsConflict(source: MapRundown, destination: MapRundown): boolean {
    return (
        (source.player !== undefined && JSON.stringify(source.player) !== JSON.stringify(destination.player ?? {})) ||
        source.loadout.mode !== destination.loadout.mode ||
        (source.loadout.mode === 'replace' && JSON.stringify(source.loadout.officialGear ?? []) !== JSON.stringify(destination.loadout.officialGear ?? []))
    );
}

export function assertExpeditionImport(source: MapRundown, destination: MapRundown, pick: ExpeditionImportPosition): void {
    const entry = source.expeditions.find(row => row.id === pick.expeditionId);
    if (!entry) throw Error(t('map.importLevel.missing'));
    if (destination.expeditions.some(row => row.id === entry.id || row.project.id === entry.project.id))
        throw Error(t('map.importLevel.duplicate', {name: entry.project.name}));
    if (expeditionImportSettingsConflict(source, destination) && !pick.settings) throw Error(t('map.importLevel.settingsConflict'));
    const count = destination.expeditions.filter(row => row.project.native?.tier === pick.tier).length;
    if (!Number.isInteger(pick.position) || pick.position < 1 || pick.position > count + 1) throw Error(t('map.importLevel.invalidPosition'));
}
/** The editor already supplies its isolated undo draft; do not clone the entire work again. */
export function applyExpeditionImport(source: MapRundown, next: MapRundown, pick: ExpeditionImportPosition): void {
    assertExpeditionImport(source, next, pick);
    const entry = source.expeditions.find(row => row.id === pick.expeditionId)!;
    if (pick.settings === 'source') {
        if (source.player) next.player = structuredClone(source.player);
        else delete next.player;
        next.loadout = structuredClone(source.loadout);
    }
    const imported = structuredClone(entry);
    delete imported.exportSlot;
    next.expeditions.push(imported);
    const identity = (row: NonNullable<MapRundown['weapons']>[number]) => row.documentKey;
    const equipment = new Set((next.weapons ?? []).map(identity));
    for (const row of source.weapons ?? [])
        if (!equipment.has(identity(row))) {
            (next.weapons ??= []).push(structuredClone(row));
            equipment.add(identity(row));
        }
    if (source.loadout.mode === 'merge' && source.loadout.officialGear)
        next.loadout.officialGear = [...new Set([...(next.loadout.officialGear ?? []), ...source.loadout.officialGear])];
    const rooms = source.roomLibrary;
    if (rooms && (rooms.rooms.length || rooms.resources.length)) next.roomLibrary = mergeRoomArchives(next.roomLibrary ?? emptyRoomArchive(), rooms);
    positionExpedition(next, entry.id, pick.tier, pick.position);
}
