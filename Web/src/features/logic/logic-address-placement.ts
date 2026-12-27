import type {CapabilityDefinition, GraphPort} from '../../forge/contracts.ts';
import type {GraphDocument} from '../../forge/graph-document.ts';
import {resolveGraphContract} from '../../forge/graph-schema.ts';
import {mapObjectCategoryEntityKinds, parseMapObjectReference, type MapObjectCategory} from '../../forge/map-object-address.ts';
import {portRefusal, type HeldWire, type PlacedWire, type WireMatch, type WireRefusal} from './logic-wiring.ts';

/** MapObjectModule.Source + LevelZoneReference: attachments alone do not make an object selectable. */
export const mapObjectSelectionCategories: readonly MapObjectCategory[] = [
    'door',
    'terminal',
    'generator',
    'trigger_zone',
    'interaction_point',
    'enemy',
    'shuttlebox',
    'zone',
    'uplink',
    'fog_repeller',
    'extraction'
];

/** A fresh addressed selector needs a real object before it can prove its output kind. */
export const needsMapObjectSelection = (capability: CapabilityDefinition, held: HeldWire | undefined, match: WireMatch | undefined): boolean =>
    capability.id === 'forge.selector.target.map_object' &&
    held?.side === 'inputs' &&
    !!match &&
    'refusal' in match &&
    match.refusal === 'address' &&
    mapObjectPlacementCategories(held.port).length > 0;
export function mapObjectPlacementCategories(input: GraphPort): MapObjectCategory[] {
    return mapObjectSelectionCategories.filter(
        category => !portRefusal({id: 'target', type: 'entity', entityKinds: [mapObjectCategoryEntityKinds[category]]}, input, false)
    );
}
/** No graph changes while choosing or after a newer document arrives. `placeCard` remains the atomic writer. */
export function prepareMapObjectPlacement(
    captured: GraphDocument,
    current: GraphDocument,
    capability: CapabilityDefinition,
    held: HeldWire,
    address: unknown
): {wire: PlacedWire} | {refusal: WireRefusal | 'cancelled' | 'stale'} {
    if (address === undefined || address === null || address === '') return {refusal: 'cancelled'};
    if (captured !== current) return {refusal: 'stale'};
    if (capability.id !== 'forge.selector.target.map_object' || held.side !== 'inputs' || !capability.graph) return {refusal: 'type'};
    const parsed = parseMapObjectReference(address);
    if (!parsed || !mapObjectSelectionCategories.includes(parsed.category)) return {refusal: 'address'};
    const parameters = {address: address as string},
        output = resolveGraphContract(capability.graph, parameters).outputs.find(port => port.id === 'target');
    if (!output) return {refusal: 'type'};
    const refusal = portRefusal(output, held.port, false);
    if (refusal) return {refusal};
    return {wire: {end: {node: held.node, port: held.port.id, side: 'inputs'}, port: output.id, parameters}};
}
