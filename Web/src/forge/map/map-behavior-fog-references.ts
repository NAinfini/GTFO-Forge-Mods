import {readGraphDocument, type GraphDocument} from '../graph-document.ts';
import type {MapObjectAddressSource} from './map-object-address.ts';
import {t} from '../../shared/i18n/i18n.ts';

type GraphNode = GraphDocument['graph']['nodes'][number];
/** Fog block 0 names no block: on the fog card it means "this level's starting fog", whichever block the level compiles for it. */
export const levelStartFog = 0;
/** The list pick a fog card takes its fog number from, when its `fog` input is wired straight from a pick's value: every item
 *  of that list is then a fog number, written and renumbered exactly like one typed on the card. */
export function fogListPick(document: GraphDocument, node: GraphNode): GraphNode | undefined {
    const edge = document.graph.edges.find(row => row.to.node === node.id && row.to.port === 'fog' && row.from.port === 'value');
    const pick = edge && document.graph.nodes.find(row => row.id === edge.from.node);
    return pick?.capabilityId === 'forge.modifier.list.element_at' ? pick : undefined;
}
/** Every place a fog card's fog number is written: on the card itself, or as the items of the list it picks from. A list two
 *  cards share is one place, so it is renumbered once. */
function fogNumberSites(document: GraphDocument): {node: GraphNode; port: 'fog' | 'items'}[] {
    const sites = new Map<string, {node: GraphNode; port: 'fog' | 'items'}>();
    for (const node of document.graph.nodes) {
        if (node.capabilityId !== 'forge.action.presentation.fog') continue;
        if (typeof node.inputs?.fog === 'number') sites.set(node.id, {node, port: 'fog'});
        const pick = typeof node.inputs?.fog === 'number' ? undefined : fogListPick(document, node);
        if (pick && Array.isArray(pick.inputs?.items)) sites.set(pick.id, {node: pick, port: 'items'});
    }
    return [...sites.values()];
}
/** Resolve existing fog-number inputs through the same two native numbering stages as the level. */
export const hasBehaviorFogReferences = (document: GraphDocument): boolean => fogNumberSites(document).length > 0;
export function resolveBehaviorFogReferences(
    document: GraphDocument,
    sources: readonly MapObjectAddressSource[],
    levels?: readonly string[],
    numberFor?: (type: string, id: number) => number
): GraphDocument {
    if (!hasBehaviorFogReferences(document)) return document;
    const resolved = readGraphDocument(document),
        contexts = sources.filter(source => !levels || levels.includes(source.project.id));
    const resolve = (id: number): number => {
        if (id === levelStartFog) {
            if (contexts.length !== 1) throw Error(t('mapPackageUi.startFogNeedsLevel'));
            const {startFog, exportedIds} = contexts[0];
            if (startFog === undefined) throw Error(t('mapPackageUi.startFogUnresolved'));
            const exported = exportedIds?.get('FogSettings:' + startFog) ?? startFog;
            return numberFor ? numberFor('FogSettings', exported) : exported;
        }
        const matches = contexts.flatMap(source =>
            Object.values(source.bindings.blocks)
                .filter(row => row.type === 'FogSettings' && row.id === id)
                .map(row => ({source, row}))
        );
        if (matches.length > 1) throw Error(t('authoringMessages.englisherrors.mapExportIncomplete'), {cause: `unmet: matches.length > 1`});
        if (matches.length === 1) {
            const {source, row} = matches[0],
                exported = source.exportedIds?.get('FogSettings:' + row.id);
            if (source.exportedIds && !exported)
                throw Error(t('authoringMessages.englisherrors.mapExportIncomplete'), {cause: `unmet: source.exportedIds && !exported`});
            return numberFor ? numberFor('FogSettings', exported ?? row.id) : (exported ?? row.id);
        }
        return numberFor ? numberFor('FogSettings', id) : id;
    };
    for (const {node, port} of fogNumberSites(resolved)) {
        const value = node.inputs![port];
        node.inputs![port] = Array.isArray(value) ? value.map(item => (typeof item === 'number' ? resolve(item) : item)) : resolve(value as number);
    }
    return resolved;
}
