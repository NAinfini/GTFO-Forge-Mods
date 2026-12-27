import {t} from '../shared/i18n/i18n.ts';
import {validateRundown, toRundownDocument} from './map/map-rundown.ts';
import {persistMapDocument} from './map/map-room-references.ts';
import {validatePublicationReferences} from './publication-references.ts';
import {mapConsumableItemIds} from './map/map-item-references.ts';
import {mapRundownEquipmentReferences, projectEquipmentReferences, resolveMapFixedItemReferences, rewriteProjectEquipment} from './map/map-consumables.ts';
import {
    equipmentReferenceKey,
    resolveRundownEquipmentSources,
    type RundownEquipmentReference,
    type WorkshopEquipmentItem
} from './rundown-equipment-reference.ts';
import type {MapRundown} from './map/map-document.ts';
export type MapPublicationKind = 'rundown' | 'map';
interface PublicationSelection {
    kind: MapPublicationKind;
    expeditionId?: string;
}
/** The published work carries a copy of its equipment; importing copies them into the importer's workshop.
 * Local document keys never leave this device: the copies use their own keys. */
export function selectPublication(rundown: MapRundown, selection: PublicationSelection, equipment: readonly WorkshopEquipmentItem[]) {
    const checked = structuredClone(validateRundown(rundown));
    const scoped = selection.kind === 'map' ? checked.expeditions.filter(level => level.id === selection.expeditionId) : checked.expeditions;
    const placed = new Map<string, RundownEquipmentReference>();
    for (const level of scoped) for (const reference of projectEquipmentReferences(level.project)) placed.set(equipmentReferenceKey(reference), reference);
    const pool = mapRundownEquipmentReferences({...checked, expeditions: scoped});
    const sources = resolveRundownEquipmentSources(
        {weapons: [...new Map([...pool, ...placed.values()].map(row => [equipmentReferenceKey(row), row])).values()]},
        equipment
    );
    resolveMapFixedItemReferences({expeditions: scoped}, equipment);
    // A number used in a level without a reference still belongs to the selected work that owns it.
    const used = new Set(scoped.flatMap(level => [...mapConsumableItemIds(level.project)]));
    const owners = new Map<number, (typeof sources)[number]>();
    for (const source of sources) {
        if (!('item' in source.state) || !used.has(source.state.blockId)) continue;
        const previous = owners.get(source.state.blockId);
        if (previous) throw Error(`Duplicate weapon ID: ${source.state.blockId}: ${previous.state.name} / ${source.state.name}`);
        owners.set(source.state.blockId, source);
    }
    const carried = sources.filter(
        source =>
            selection.kind === 'rundown' ||
            placed.has(equipmentReferenceKey(source.reference)) ||
            ('item' in source.state && owners.get(source.state.blockId) === source)
    );
    const documentKeys = new Map(carried.map((source, index) => [source.reference.documentKey, JSON.stringify([null, 'carried-' + index])]));
    const carriedEquipment = carried.map(source => ({documentKey: documentKeys.get(source.reference.documentKey)!, state: source.state}));
    if (selection.kind === 'rundown') {
        for (const e of checked.expeditions) validatePublicationReferences(e.project);
        const copy = structuredClone(checked);
        delete copy.community;
        for (const entry of copy.expeditions) rewriteProjectEquipment(entry.project, documentKeys);
        copy.weapons = (copy.weapons ?? []).map(reference => ({...reference, documentKey: documentKeys.get(reference.documentKey) ?? reference.documentKey}));
        if (carriedEquipment.length) copy.carriedEquipment = carriedEquipment;
        return toRundownDocument(copy);
    }
    if (selection.kind !== 'map') throw Error(t('authoringMessages.englisherrors.publishMapKind'));
    if (!selection.expeditionId) throw Error(t('authoringMessages.publicationScope.select_an_expedition_a622f3'));
    const source = scoped[0]?.project;
    if (!source) throw Error(t('authoringMessages.publicationScope.select_an_expedition_a622f3'));
    validatePublicationReferences(source);
    rewriteProjectEquipment(source, documentKeys);
    if (carriedEquipment.length) source.carriedEquipment = carriedEquipment;
    // The Rundown's archive resolves every room of the level; the written file carries only the author rooms it uses.
    return persistMapDocument(source, checked.roomLibrary);
}
