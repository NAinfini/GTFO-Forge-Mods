import {addGraphNode, createGraphDocument, graphDocumentRegistry, pinGraphBindings, type GraphDocument} from '../../forge/graph-document.ts';
import {deriveCapabilityStatus} from '../../forge/graph-schema.ts';
import type {ForgeRegistry} from '../../forge/registry.ts';
import {getLanguage, localized} from '../../shared/i18n/i18n.ts';

export type MapTriggerResourceKind = 'chained-puzzle' | 'wave' | 'objective';
const registry = graphDocumentRegistry(createGraphDocument('map-resource-trigger-list', 'map'));
/** Only implemented map facts with an explicit, required resource subscription are offered. */
export function mapResourceTriggerOptions(kind: MapTriggerResourceKind, source: ForgeRegistry = registry) {
    return source.listCapabilities().flatMap(capability => {
        const graph = capability.graph;
        if (
            capability.kind !== 'trigger' ||
            !graph?.domains.includes('map') ||
            !graph.parameters.some(
                row => row.id === 'resource' && row.type === 'resource' && row.role === 'structural' && row.resourceKind === kind && row.required === true
            ) ||
            deriveCapabilityStatus(source.listBindings(capability.id)) !== 'bound-implemented'
        )
            return [];
        return [{id: capability.id, label: localized({zh: capability.label, en: capability.labelEn ?? capability.label})}];
    });
}
/** An ordinary resource trigger, attached by the existing level consumer. No new host/plan format. */
export function resourceTriggeredDocument(kind: MapTriggerResourceKind, resource: string, capabilityId: string, name: string): GraphDocument {
    if (!mapResourceTriggerOptions(kind).some(row => row.id === capabilityId)) throw Error('Unsupported resource trigger');
    const document = addGraphNode(createGraphDocument(crypto.randomUUID(), 'map'), capabilityId, '', 'Start', {x: 80, y: 80});
    document.name = name;
    document.graph.nodes[0].parameters = {...document.graph.nodes[0].parameters, resource};
    return pinGraphBindings(document);
}
