import {bulkheadDoorId, bulkheadDoorZone} from '../../forge/map/map-zone-tree.ts';
import {primaryLayerLayout} from '../../forge/map/map-objective-layers.ts';
import {zoneEntryRoom} from '../../forge/map/map-room-topology.ts';
import {nativeObjects} from '../../forge/map/map-native-values.ts';
import type {MapProject} from '../../forge/map/map-types.ts';
import type {MapSelection} from './state/map-selection.ts';
import {sameSelection} from './state/map-selection.ts';
import type {MapState} from './state/map-state.ts';
import {openAdd} from './place/map-add-context.ts';

/** Navigation only: the layer's existing entrance owns its door scan and native DC seed. */
export function objectiveBulkheadEntry(project: MapProject, layer: 0 | 1 | 2): MapSelection | null {
    if (layer === 0 || project.native?.levelFields[layer === 1 ? 'SecondaryLayerEnabled' : 'ThirdLayerEnabled'] !== true) return null;
    const root = primaryLayerLayout(project, layer)?.rootZoneId;
    if (!root || !bulkheadDoorZone(project, bulkheadDoorId(root))) return null;
    const room = zoneEntryRoom(project, root);
    return {type: 'door', id: bulkheadDoorId(root), ...(room ? {roomId: room.id} : {})};
}

/** A random request is not a behavior host. Only its one explicitly placed device can be opened. */
export function generatorPlacementEntry(project: MapProject, zoneId: string, placementId: string): {device: MapSelection | null} | null {
    const zone = project.zones.find(row => row.id === zoneId);
    if (!zone || nativeObjects(zone.nativeFields.PowerGeneratorPlacements).filter(row => row.authorId === placementId).length !== 1) return null;
    const matches = project.rooms.flatMap(room =>
        (room.fixedItems ?? []).flatMap(item =>
            item.kind === 'generator' && item.role.scope === 'zone' && item.role.zoneId === zoneId && item.role.placementId === placementId
                ? [{room, item}]
                : []
        )
    );
    if (matches.length > 1 || matches.some(({room}) => room.zoneId !== zoneId)) return null;
    const match = matches[0];
    return {device: match ? {type: 'fixed-item', id: match.item.id, roomId: match.room.id} : null};
}

type EntryStore = Pick<MapState, 'doc' | 'sel' | 'setSelection' | 'openInspectorTab' | 'openLibrary'>;
/** Use the same guarded selection command as the outline. A declined or superseded change stays put. */
export async function openObjectiveBulkheadEntry(store: EntryStore, layer: 0 | 1 | 2): Promise<void> {
    const project = store.doc.project,
        target = project && objectiveBulkheadEntry(project, layer);
    const {documentId, expeditionId} = store.doc;
    if (!project || !target || !(await store.setSelection(target))) return;
    if (store.doc.documentId !== documentId || store.doc.expeditionId !== expeditionId) return;
    const current = store.doc.project && objectiveBulkheadEntry(store.doc.project, layer);
    if (current && sameSelection(store.sel.selection, current)) store.openInspectorTab('basic');
}

export async function openGeneratorPlacementEntry(store: MapState, zoneId: string, placementId: string): Promise<void> {
    const project = store.doc.project,
        entry = project && generatorPlacementEntry(project, zoneId, placementId);
    const {documentId, expeditionId} = store.doc;
    if (!project || !entry) return;
    const target = entry.device ?? {type: 'zone' as const, id: zoneId};
    if (!(await store.setSelection(target)) || store.doc.documentId !== documentId || store.doc.expeditionId !== expeditionId) return;
    const current = store.doc.project && generatorPlacementEntry(store.doc.project, zoneId, placementId);
    if (!current || !sameSelection(store.sel.selection, current.device ?? {type: 'zone', id: zoneId})) return;
    if (current.device) store.openInspectorTab('when');
    else openAdd(store, {category: 'devices'});
}
