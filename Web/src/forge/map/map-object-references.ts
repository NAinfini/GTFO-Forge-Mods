import {vanillaWorldObjects} from './map-vanilla-world-objects.ts';
import type {JsonValue} from '../contracts.ts';
import {behaviorDisplayName} from '../behavior-name.ts';
import {graphDocumentRegistry, readGraphDocument, type GraphDocument} from '../graph-document.ts';
import {parseMapObjectAddress, parseMapObjectReference} from '../map-object-address.ts';
import {nodeCopy} from '../logic-node-copy.ts';
import {resolveMapObjectReference, type MapObjectAddressSource} from './map-object-address.ts';
import {t} from '../../shared/i18n/i18n.ts';

import {
    mapObjectReferenceLiterals,
    sourceGroupName,
    sourceGroupReferences,
    type MapObjectReferenceLiteral,
    type GraphObjectContext
} from '../graph-object-context.ts';
import {mapObjectGroupAddresses} from './map-object-groups.ts';
import {errorMessage} from '../json.ts';
export {mapObjectReferenceLiterals, type MapObjectReferenceLiteral} from '../graph-object-context.ts';

/** 一次检查里来源与关卡都不变：卡片的引用问题与检查缓存键共用同一份解析结果。只在这一次调用里活着。 */
export interface MapObjectReferenceMemo {
    problems: WeakMap<GraphDocument, {literal: MapObjectReferenceLiteral; message: string}[]>;
    addresses: Map<string, string>;
}
export const mapObjectReferenceMemo = (): MapObjectReferenceMemo => ({problems: new WeakMap(), addresses: new Map()});
const resolveWith = (source: MapObjectAddressSource, value: string, memo?: MapObjectReferenceMemo): string => {
    const known = memo?.addresses.get(value);
    if (known !== undefined) return known;
    const address = resolveMapObjectReference(source, value);
    memo?.addresses.set(value, address);
    return address;
};

/** Reads live objects, bindings and level scope on each lookup, including mutable author edits; a `memo` lives only within one check. */
export function createMapObjectReferenceContext(
    sources: readonly MapObjectAddressSource[],
    levels?: readonly string[],
    memo?: MapObjectReferenceMemo
): GraphObjectContext {
    if (!sources.length) return {};
    const scope = () => levels ?? sources.map(source => source.project.id);
    return {
        objectReferences: {
            // Resolve against live sources before reusing an inspection. Only the referenced
            // objects affect the plan; serializing whole projects also copies unrelated room
            // geometry and behavior libraries for every graph and prevents cache admission.
            // The lowered copy is the document (already in the cache key) with every literal replaced by its address, so the
            // addresses alone identify it; building and serializing the copy for a key cost every check a full document read.
            cacheKey: document => {
                const literals = mapObjectReferenceLiterals(document),
                    groups = sourceGroupReferences(document);
                if (!literals.length && !groups.length) return '';
                const problems = mapObjectReferenceProblems(document, sources, scope(), memo);
                if (problems.length) throw Error(problems.map(row => row.message).join('\n'));
                return JSON.stringify([
                    literals.map(literal =>
                        resolveWith(sources.find(row => row.project.id === parseMapObjectReference(literal.value)!.levelId)!, literal.value, memo)
                    ),
                    groups.map(row => groupMembers(document, row, sources, scope()))
                ]);
            },
            resolve: document => resolveMapObjectReferences(document, sources, scope())
        }
    };
}
/** 一张卡给作者看的名字：作者起的名字，否则是卡的类型名。 */
export function referenceCardName(document: GraphDocument, nodeId: string): string {
    const node = document.graph.nodes.find(row => row.id === nodeId),
        capability = node && graphDocumentRegistry(document).getCapability(node.capabilityId);
    return document.layout.nodeNames?.[nodeId] ?? (capability ? nodeCopy(capability).name : t('logic.unknownCard'));
}
function mapObjectReferenceFailure(document: GraphDocument, literal: MapObjectReferenceLiteral, error: unknown): string {
    return t('mapPackageUi.mapObjectReferenceBehavior', {
        behavior: behaviorDisplayName(document),
        card: referenceCardName(document, literal.node),
        detail: errorMessage(error)
    });
}
export function mapObjectReferenceProblems(
    document: GraphDocument,
    sources: readonly MapObjectAddressSource[],
    levels?: readonly string[],
    memo?: MapObjectReferenceMemo
): {literal: MapObjectReferenceLiteral; message: string}[] {
    const known = memo?.problems.get(document);
    if (known) return known;
    const rows = mapObjectReferenceLiterals(document).flatMap(literal => {
        const reference = parseMapObjectReference(literal.value)!;
        try {
            const matches = sources.filter(row => row.project.id === reference.levelId),
                source = matches[0];
            if (matches.length > 1) throw Error(t('mapPackageUi.mapObjectReferenceAmbiguousLevel', {name: reference.name}));
            if (!source || levels?.some(level => level !== reference.levelId))
                throw Error(t('mapPackageUi.mapObjectReferenceOtherLevel', {name: reference.name}));
            resolveWith(source, literal.value, memo);
            const node = document.graph.nodes.find(row => row.id === literal.node);
            if (
                node?.capabilityId === 'forge.action.presentation.animation_trigger' &&
                literal.parameter === 'filter' &&
                reference.objectId.startsWith('vanilla:') &&
                !vanillaWorldObjects(source.project).some(row => row.objectId === reference.objectId && row.component.kind === 'animation')
            )
                throw Error(t('authoringMessages.mapObjectReferences.noSceneAnimation'));
            return [];
        } catch (error) {
            return [{literal, message: mapObjectReferenceFailure(document, literal, error)}];
        }
    });
    memo?.problems.set(document, rows);
    return rows;
}
/** One group a trigger source names, as the addresses of its members on the levels in scope. A group with no
 *  member there names nothing the game could match, so it is refused by name instead of left as a silent filter. */
function groupMembers(
    document: GraphDocument,
    {node, group}: {node: string; group: string},
    sources: readonly MapObjectAddressSource[],
    levels?: readonly string[]
): string[] {
    const members = sources.filter(source => !levels || levels.includes(source.project.id)).flatMap(source => mapObjectGroupAddresses(source.project, group));
    if (!members.length)
        throw Error(
            t('mapPackageUi.mapObjectReferenceBehavior', {
                behavior: behaviorDisplayName(document),
                card: referenceCardName(document, node),
                detail: t('mapPackageUi.sourceGroupEmpty', {group})
            })
        );
    return [...new Set(members)];
}
/** Lower a compile/inspection copy; the saved author document keeps its object identities. */
export function resolveMapObjectReferences(document: GraphDocument, sources: readonly MapObjectAddressSource[], levels?: readonly string[]): GraphDocument {
    const problems = mapObjectReferenceProblems(document, sources, levels);
    if (problems.length) throw Error(problems.map(row => row.message).join('\n'));
    if (!mapObjectReferenceLiterals(document).length && !sourceGroupReferences(document).length) return document;
    const next = readGraphDocument(document);
    const visit = (value: JsonValue): JsonValue => {
        const reference = parseMapObjectReference(value);
        if (reference) return resolveMapObjectReference(sources.find(row => row.project.id === reference.levelId)!, value as string);
        if (Array.isArray(value)) return value.map(visit);
        if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, visit(child)]));
        return value;
    };
    for (const node of next.graph.nodes) {
        node.parameters = visit(node.parameters ?? {}) as Record<string, JsonValue>;
        // A zone trigger subscribes to RuntimeZones' existing resource identity, while object selectors use
        // the same zone's address grammar. Lower this structural parameter before trigger gate accumulation.
        const contract = graphDocumentRegistry(next).getCapability(node.capabilityId)?.graph;
        for (const field of contract?.parameters ?? [])
            if (field.resourceKind === 'zone') {
                const address = parseMapObjectAddress(node.parameters[field.id]);
                if (address?.category === 'zone') node.parameters[field.id] = `gtfo.zone:${address.dimension}:${address.layer}:${address.zone}`;
            }
        if (node.inputs) node.inputs = visit(node.inputs) as Record<string, JsonValue>;
        // A trigger's source list: each object reference becomes its address, each group every member's address.
        if (node.gate?.source)
            node.gate.source = [
                ...new Set(
                    node.gate.source.flatMap(value => {
                        const group = sourceGroupName(value);
                        return group === null ? [visit(value) as string] : groupMembers(next, {node: node.id, group}, sources, levels);
                    })
                )
            ];
    }
    if (next.layout.host?.kind === 'map') next.layout.host.ref = visit(next.layout.host.ref) as string;
    return readGraphDocument(next);
}
