import type {GraphEntityKind} from '../../forge/generated/wire.ts';
import {
    graphEntityKindAccepted,
    type CapabilityDefinition,
    type ForgeGraph,
    type ForgeGraphEdge,
    type ForgeGraphNode,
    type GraphPort,
    type JsonValue
} from '../../forge/contracts.ts';
import {forgeGraphDataEdgeIssues, forgeModelTransformCapabilityIds, type ForgeGraphIssue} from '../../forge/graph.ts';
import {assignableGraphPorts, enumMembersOf, resolveGraphContract} from '../../forge/graph-schema.ts';
import {forgePresentCarried, isWhenPresentNode, presentGuardedRead} from '../../forge/control-lowering.ts';
import {
    addGraphNode,
    connectGraphNodes,
    pendingMapObjectAddress,
    graphEdgeKey,
    graphPresentRegions,
    graphWhenPresentDriver,
    insertWhenPresent,
    replaceGraphNodeInput,
    resolvedDocumentContracts,
    type GraphDocument,
    type GraphPosition
} from '../../forge/graph-document.ts';
import {authoringLibrary} from './logic-library.ts';
import {ticksFromSeconds} from '../../forge/tick-time.ts';
import {nodeDisplayContract} from '../../forge/logic-node-copy.ts';
import {getLanguage, t} from '../../shared/i18n/i18n.ts';
import {singleTextResource, textLanguageOf} from '../../forge/text-resource.ts';

/** Authoring exposes every declared port, including action results. Whether a wire can land is
 *  decided by the resolved contracts, never by hiding a value class from the author. */
export const authorPorts = (ports: readonly GraphPort[]): GraphPort[] => [...ports];

/** An output that may hand over nothing, such as a killer who is not there. The when-present card's forwarded value stays
 *  nullable in its contract, because on the `missing` exit it is absent and the compiler keeps it off that path; every card
 *  that may read it sits on the `present` exit, where it is there, so the author is not told it may be missing. */
export const maybeMissing = (output: GraphPort, capabilityId: string) =>
    !(isWhenPresentNode(capabilityId) && output.id === forgePresentCarried) && (output.nullable === true || output.optional === true);

/** Why a held wire cannot land: the value type, the kind of object it carries, a value that may be missing,
 *  another trigger's run, or a card whose value type cannot be chosen from the wire. */
export type WireRefusal = 'type' | 'kind' | 'address' | 'missing' | 'trigger' | 'typeFirst';
// When several ports refuse for different reasons, the most specific one is what the author reads.
const weight: Record<WireRefusal, number> = {type: 0, typeFirst: 1, kind: 2, address: 2, missing: 3, trigger: 4};
const stronger = (a: WireRefusal | null, b: WireRefusal) => (a !== null && weight[a] >= weight[b] ? a : b);

/** The port rule alone, named by the first thing the author would change. `present` is true for a when-present card's own
 *  value read inside that card's check (`presentGuardedRead`). */
export function portRefusal(output: GraphPort, input: GraphPort, present: boolean): WireRefusal | null {
    if (assignableGraphPorts(output, input, present)) return null;
    if (assignableGraphPorts(output, input, true)) return 'missing';
    // An output that declares no kind cannot prove it fits a kinded input, so the kind is only told apart with it gone on both sides.
    if ((output.entityKinds || input.entityKinds) && assignableGraphPorts({...output, entityKinds: undefined}, {...input, entityKinds: undefined}, true))
        return 'kind';
    return 'type';
}

/** Execution output ids per card: what tells a step wire from a value wire. */
export type ExecutionPorts = ReadonlyMap<string, ReadonlySet<string>>;
/** The step outputs of every card as the canvas draws them; the canvas and the page commands ask the wire rules with this one map. */
export function documentExecutionPorts(document: GraphDocument, contracts = resolvedDocumentContracts(document)): ExecutionPorts {
    return new Map(
        document.graph.nodes.map(node => {
            const contract = contracts.get(node.id);
            return [
                node.id,
                new Set(
                    (contract ? nodeDisplayContract(node.capabilityId, contract).outputs : []).filter(port => port.type === 'execution').map(port => port.id)
                )
            ];
        })
    );
}

/** Whether a value wire would make any value read another trigger's run: the compiler's own refusal, asked of the graph
 *  with the wire written in. The wire can move a card several runs shared into one run, so the refusal may land on a wire
 *  already there; only refusals the graph did not have before count. A card not placed yet joins the graph under
 *  `probe`, as an entrypoint when it is a trigger. */
export function wireActivationIssue(
    graph: ForgeGraph,
    execution: ExecutionPorts,
    edge: ForgeGraphEdge,
    probe?: {id: string; trigger: boolean}
): ForgeGraphIssue | undefined {
    const nodes = probe ? [...graph.nodes, {id: probe.id} as ForgeGraphNode] : graph.nodes,
        entrypoints = probe?.trigger ? [...graph.entrypoints, probe.id] : graph.entrypoints;
    const key = (issue: ForgeGraphIssue) => `${issue.code} ${issue.params.from} ${issue.params.to}`;
    const before = new Set(forgeGraphDataEdgeIssues({...graph, nodes, entrypoints}, execution).map(key));
    // Landing on an occupied input replaces its driver; judge the graph that the edit actually writes.
    const edges = graph.edges.filter(row => row.to.node !== edge.to.node || row.to.port !== edge.to.port);
    return forgeGraphDataEdgeIssues({...graph, nodes, edges: [...edges, edge], entrypoints}, execution).find(issue => !before.has(key(issue)));
}
const wireCrossesTrigger = (graph: ForgeGraph, execution: ExecutionPorts, edge: ForgeGraphEdge, probe?: {id: string; trigger: boolean}): boolean =>
    !!wireActivationIssue(graph, execution, edge, probe);

/** One end of a wire between two cards on the canvas, with its resolved port. */
export interface WirePort {
    node: string;
    port: GraphPort;
}
/** Why an output of one card cannot feed an input of another, or null when it can. `present` is true when the output is a
 *  when-present card's value and the input's card sits inside that card's check. */
export function existingWireRefusal(graph: ForgeGraph, execution: ExecutionPorts, from: WirePort, to: WirePort, present: boolean): WireRefusal | null {
    const refusal = portRefusal(from.port, to.port, present);
    if (refusal === 'kind' && pendingMapObjectAddress(graph.nodes.find(node => node.id === from.node)?.capabilityId ?? '', from.port)) return 'address';
    if (refusal) return refusal;
    return from.port.type !== 'execution' &&
        wireCrossesTrigger(graph, execution, {from: {node: from.node, port: from.port.id}, to: {node: to.node, port: to.port.id}})
        ? 'trigger'
        : null;
}

/** The end the author is holding: an existing card's port and the side it is on. The card at the other end is a new one,
 *  which is never a when-present card's checked value, so every candidate is asked by the plain port rule. */
export interface HeldWire extends WirePort {
    side: 'inputs' | 'outputs';
}
/** How a new card takes the held wire: its port, and the parameters it is placed with (a value type chosen from the wire). */
export type WireMatch = {port: string; parameters: Record<string, JsonValue>; existingNode?: string} | {refusal: WireRefusal};

/** Whether a card from the library can take the held wire, and on which port. A card whose value type must be picked
 *  first is tried with each type it offers, the held port's own type first, and is placed with the one that fits. */
export function candidateWire(capability: CapabilityDefinition, held: HeldWire, graph: ForgeGraph, execution: ExecutionPorts, probeId: string): WireMatch {
    const meta = capability.graph;
    if (!meta) return {refusal: 'type'};
    const side = held.side === 'outputs' ? 'inputs' : 'outputs';
    // A trigger already feeding this run is its event source, not a second trigger to create.
    // Reuse only an unambiguous existing source; a genuinely new trigger still passes the compiler's rule below.
    if (held.side === 'inputs' && held.port.type !== 'execution' && capability.kind === 'trigger') {
        const sources = graph.nodes
            .filter(node => node.capabilityId === capability.id && graph.entrypoints.includes(node.id))
            .flatMap(node => {
                const port = authorPorts(resolveGraphContract(meta, node.parameters).outputs).find(
                    port =>
                        !portRefusal(port, held.port, false) &&
                        !wireCrossesTrigger(graph, execution, {from: {node: node.id, port: port.id}, to: {node: held.node, port: held.port.id}})
                );
                return port ? [{port: port.id, parameters: {}, existingNode: node.id}] : [];
            });
        if (sources.length === 1) return sources[0];
    }
    let refusal: WireRefusal | null = null,
        resolved = false;
    for (const {parameters, contract} of contractChoices(meta, held.port)) {
        resolved = true;
        const offered = authorPorts(contract[side]);
        for (const port of offered) {
            const why = held.side === 'outputs' ? portRefusal(held.port, port, false) : portRefusal(port, held.port, false);
            if (why) {
                refusal = stronger(refusal, why === 'kind' && pendingMapObjectAddress(capability.id, port) ? 'address' : why);
                continue;
            }
            // A new card only ever reads another run when it feeds a card that already belongs to one.
            if (
                held.side === 'inputs' &&
                port.type !== 'execution' &&
                wireCrossesTrigger(
                    graph,
                    execution,
                    {from: {node: probeId, port: port.id}, to: {node: held.node, port: held.port.id}},
                    {id: probeId, trigger: capability.kind === 'trigger'}
                )
            ) {
                refusal = stronger(refusal, 'trigger');
                continue;
            }
            return {port: port.id, parameters};
        }
    }
    return {refusal: resolved ? (refusal ?? 'type') : 'typeFirst'};
}

/** The contracts a library card can be placed with: one per value type it must be given first (the preferred type
 *  leading), or its only contract. A choice the contract refuses to resolve is left out. */
function contractChoices(meta: NonNullable<CapabilityDefinition['graph']>, prefer: GraphPort) {
    const ports = [...meta.inputs, ...meta.outputs],
        choices = meta.parameters.filter(
            parameter => parameter.required === true && ports.some(port => port.valueTypeParameter === parameter.id || port.when?.parameter === parameter.id)
        );
    let options: Record<string, JsonValue>[] = [{}];
    for (const choice of choices) {
        const members = [...enumMembersOf(choice)].sort((a, b) => Number(b === prefer.type) - Number(a === prefer.type));
        options = options.flatMap(parameters => members.map(member => ({...parameters, [choice.id]: member})));
    }
    // A held enum already names its member set. Offer that exact declared variant before the defaults:
    // comparisons have an optional value type, while switches require only the schema parameter.
    // No other optional choices are expanded, and an undeclared set never becomes a UI-only option.
    if (prefer.type === 'enum' && prefer.schema) {
        const variants = options.flatMap(parameters =>
            ports.flatMap(port => {
                const schema = meta.parameters.find(parameter => parameter.id === port.schemaParameter);
                if (!schema || !enumMembersOf(schema).includes(prefer.schema!)) return [];
                const type = meta.parameters.find(parameter => parameter.id === port.valueTypeParameter);
                if (type ? !enumMembersOf(type).includes('enum') : port.type !== 'enum') return [];
                return [{...parameters, ...(type ? {[type.id]: 'enum'} : {}), [schema.id]: prefer.schema!}];
            })
        );
        const unique = new Map(variants.map(parameters => [JSON.stringify(parameters), parameters]));
        options = [...unique.values(), ...options];
    }
    return options.flatMap(parameters => {
        try {
            return [{parameters, contract: resolveGraphContract(meta, parameters)}];
        } catch {
            return [];
        }
    });
}

/** How a new card goes into the middle of a wire: the input that takes the wire's output, the output that feeds the wire's input,
 *  and the parameters both are resolved with. */
export type WireInsertion = {input: string; output: string; parameters: Record<string, JsonValue>} | {refusal: WireRefusal};
/** Whether a library card can sit in the middle of a wire from `from` to `to`, asked with the same port and run rules as a held
 *  wire. `graph` is the graph without that wire, since the card replaces it. */
export function insertionWire(
    capability: CapabilityDefinition,
    from: WirePort,
    to: HeldWire,
    graph: ForgeGraph,
    execution: ExecutionPorts,
    probeId: string
): WireInsertion {
    const meta = capability.graph;
    if (!meta) return {refusal: 'type'};
    let refusal: WireRefusal | null = null,
        resolved = false;
    for (const {parameters, contract} of contractChoices(meta, from.port)) {
        resolved = true;
        const inputs = authorPorts(contract.inputs),
            outputs = authorPorts(contract.outputs);
        const input = inputs.find(port => !portRefusal(from.port, port, false));
        if (!input) {
            for (const port of inputs) refusal = stronger(refusal, portRefusal(from.port, port, false)!);
            if (!inputs.length) refusal = stronger(refusal, 'type');
            continue;
        }
        // The card reads the wire's output first, so the run it then feeds is asked with that wire in place.
        const fed = {...graph, edges: [...graph.edges, {from: {node: from.node, port: from.port.id}, to: {node: probeId, port: input.id}}]};
        for (const port of outputs) {
            const why = portRefusal(port, to.port, false);
            if (why) {
                refusal = stronger(refusal, why);
                continue;
            }
            if (
                port.type !== 'execution' &&
                wireCrossesTrigger(
                    fed,
                    execution,
                    {from: {node: probeId, port: port.id}, to: {node: to.node, port: to.port.id}},
                    {id: probeId, trigger: capability.kind === 'trigger'}
                )
            ) {
                refusal = stronger(refusal, 'trigger');
                continue;
            }
            return {input: input.id, output: port.id, parameters};
        }
        if (!outputs.length) refusal = stronger(refusal, 'type');
    }
    return {refusal: resolved ? (refusal ?? 'type') : 'typeFirst'};
}

/** A card placed onto a held wire: the held end, the new card's port that takes it, and the parameters that port's type needs. */
export interface PlacedWire {
    end: {node: string; port: string; side: 'inputs' | 'outputs'};
    port: string;
    parameters: Record<string, JsonValue>;
    existingNode?: string;
}
const withParameters = (document: GraphDocument, id: string, parameters: Record<string, JsonValue>): GraphDocument => ({
    ...document,
    graph: {...document.graph, nodes: document.graph.nodes.map(node => (node.id === id ? {...node, parameters: {...node.parameters, ...parameters}} : node))}
});
/** Only effect values get a starting proposal. Recipients remain explicit, unselected inputs. */
function addAuthoringCard(document: GraphDocument, capabilityId: string, bindingId: string, id: string, position: GraphPosition): GraphDocument {
    const next = addGraphNode(document, capabilityId, bindingId, id, position),
        node = next.graph.nodes.find(row => row.id === id)!;
    if (capabilityId === 'forge.action.presentation.hud_marker')
        node.inputs = {
            enabled: true,
            style: 'LocationBeacon',
            text: singleTextResource(t('logic.markerDefaultText'), textLanguageOf(getLanguage())) as unknown as JsonValue
        };
    if (capabilityId === 'forge.action.enemy.mark') node.inputs = {color: [1, 0, 0], opacity: 1, duration: ticksFromSeconds(6)};
    if (capabilityId === 'forge.action.map.door_open') node.parameters = {...node.parameters, operation: 'open', bypass_policy: 'respect'};
    if (forgeModelTransformCapabilityIds.has(capabilityId)) {
        node.parameters = {...node.parameters, mode: 'increment'};
        node.inputs = {...node.inputs, duration: 0};
    }
    if (capabilityId === 'forge.variable.store.declare') {
        const used = new Set(document.graph.nodes.filter(row => row.capabilityId === capabilityId).map(row => row.parameters.name));
        const base = t('logic.variableDefaultName');
        let name = base,
            index = 2;
        while (used.has(name)) name = base + ' ' + index++;
        node.parameters = {...node.parameters, name, value_type: 'number'};
        node.inputs = {initial: 0};
    }
    return next;
}
/** Places a card, and with a wire in hand connects it in the same edit from whichever end was held. */
export function placeCard(
    document: GraphDocument,
    capabilityId: string,
    bindingId: string,
    id: string,
    position: GraphPosition,
    wire?: PlacedWire
): GraphDocument {
    if (wire?.existingNode) {
        const source = document.graph.nodes.find(node => node.id === wire.existingNode);
        if (!source || source.capabilityId !== capabilityId || !document.graph.entrypoints.includes(source.id) || wire.end.side !== 'inputs')
            throw Error('Invalid existing trigger connection');
        const edge = {from: {node: source.id, port: wire.port}, to: {node: wire.end.node, port: wire.end.port}},
            occupied = document.graph.edges.find(row => row.to.node === edge.to.node && row.to.port === edge.to.port);
        return occupied ? replaceGraphNodeInput(document, occupied, edge) : connectGraphNodes(document, edge);
    }
    let next = addAuthoringCard(document, capabilityId, bindingId, id, {x: Math.round(position.x), y: Math.round(position.y)});
    if (!wire) return next;
    const {end} = wire;
    next = withParameters(next, id, wire.parameters);
    return connectGraphNodes(
        next,
        end.side === 'outputs'
            ? {from: {node: end.node, port: end.port}, to: {node: id, port: wire.port}}
            : {from: {node: id, port: wire.port}, to: {node: end.node, port: end.port}}
    );
}
/** Splits a wire with a new card: the wire and its bend points go, the card reads the old output and feeds the old input, in one edit. */
export function insertCard(
    document: GraphDocument,
    edge: ForgeGraphEdge,
    capabilityId: string,
    bindingId: string,
    id: string,
    position: GraphPosition,
    match: {input: string; output: string; parameters: Record<string, JsonValue>}
): GraphDocument {
    const key = graphEdgeKey(edge),
        reroutes = {...document.layout.reroutes};
    delete reroutes[key];
    const edges = document.graph.edges.filter(row => graphEdgeKey(row) !== key);
    if (edges.length === document.graph.edges.length) throw Error('Unknown edge: ' + key);
    let next: GraphDocument = {...document, graph: {...document.graph, edges}, layout: {...document.layout, reroutes}};
    next = withParameters(addAuthoringCard(next, capabilityId, bindingId, id, {x: Math.round(position.x), y: Math.round(position.y)}), id, match.parameters);
    next = connectGraphNodes(next, {from: {...edge.from}, to: {node: id, port: match.input}});
    return connectGraphNodes(next, {from: {node: id, port: match.output}, to: {...edge.to}});
}

/** A value that may carry several kinds of object (an event's target can be a player or an enemy) never goes straight
 *  into an input that accepts fewer: it is narrowed by the relation filter, relative to that value as the explicit
 *  anchor. The filter's candidates are a set that already has the narrower kind (every player), and `self` keeps only
 *  the candidate that is the anchor itself, so a target of another kind yields an empty set instead of another object.
 *  The filter's own empty-set rule passes that empty set on, which the action then answers with its own empty-target
 *  option. Nothing is retargeted, and the author confirms the two cards before they are placed. */
const narrowingFilterId = 'forge.selector.target.filter';
const narrowingParameters: Record<string, JsonValue> = {relation: 'self', empty: 'emit-empty'};
/** The card that supplies the narrower set the filter keeps the anchor from, and its output port. */
export interface NarrowingSource {
    capability: CapabilityDefinition;
    bindingId: string;
    port: string;
}
/** The node id of a narrowing's source card, beside the filter that reads it. */
export const narrowingSourceId = (id: string) => id + '_from';
/** `narrow` names the extra source card a narrowing places beside the filter; such a repair is only applied after the
 *  author picks it. */
export interface WireRepair {
    capability: CapabilityDefinition;
    input: string;
    output: string;
    document: GraphDocument;
    narrow?: NarrowingSource;
}
/** The kinds a narrowing keeps: the ones its source set lists. */
export const narrowingKinds = (narrow: NarrowingSource) => narrow.capability.graph?.outputs.find(port => port.id === narrow.port)?.entityKinds ?? [];
/** A card that fits both ends by its ports and run rules; proving it makes the real edit. */
export interface WireRepairCandidate {
    capability: CapabilityDefinition;
    bindingId: string;
    whenPresent: boolean;
    match?: {input: string; output: string; parameters: Record<string, JsonValue>};
    narrow?: NarrowingSource;
}
/** Find a single card that can bridge both ends using the document's actual contracts and release.
 * Only complete reads/calculations are offered: no hidden effects, guessed fields or extra required
 * inputs. `candidates` answers from the port contracts alone, cheap enough to ask of every port while
 * a wire is held; calling the search itself also makes each candidate's real edit and keeps only the
 * ones the graph accepts, which is what a drop applies. */
export function wireRepairSearch(document: GraphDocument) {
    const contracts = resolvedDocumentContracts(document),
        regions = graphPresentRegions(document);
    const execution = new Map(
        [...contracts].map(([node, contract]) => [node, new Set(contract.outputs.filter(port => port.type === 'execution').map(port => port.id))])
    );
    // One release lookup serves all highlighted ports and snapping checks for this document.
    const library = authoringLibrary(document).filter(
        entry => entry.status === 'exportable' && (isWhenPresentNode(entry.capability.id) || ['pure', 'query'].includes(entry.capability.graph!.execution))
    );
    const ends = (edge: ForgeGraphEdge, forced = false) => {
        const output = contracts.get(edge.from.node)?.outputs.find(port => port.id === edge.from.port),
            input = contracts.get(edge.to.node)?.inputs.find(port => port.id === edge.to.port);
        if (
            edge.from.node === edge.to.node ||
            !output ||
            !input ||
            (!forced && !portRefusal(output, input, presentGuardedRead(regions, edge.from, edge.to.node))) ||
            output.type === 'execution' ||
            input.type === 'execution'
        )
            return null;
        const occupied = document.graph.edges.find(row => row.to.node === edge.to.node && row.to.port === edge.to.port);
        return {output, input, occupied, graph: {...document.graph, edges: document.graph.edges.filter(row => row !== occupied)}};
    };
    // The guard hands the reading card its own `value` output, typed from the guarded wire as the insertion types it;
    // that output has to fit the reading port inside the guard too.
    const guardCarries = (meta: NonNullable<CapabilityDefinition['graph']>, output: GraphPort, input: GraphPort) => {
        const parameter = meta.inputs.find(port => port.id === 'value')?.valueTypeParameter;
        try {
            const carried = resolveGraphContract(
                meta,
                parameter
                    ? {
                          [parameter]:
                              output.type === 'handle'
                                  ? 'handle:' + output.handleKind
                                  : output.type === 'resource'
                                    ? 'resource:' + output.resourceKind
                                    : output.type
                      }
                    : {}
            ).outputs.find(port => port.id === forgePresentCarried);
            return !!carried && !portRefusal(carried.entityKindsFrom ? {...carried, entityKinds: output.entityKinds} : carried, input, true);
        } catch {
            return false;
        }
    };
    function candidates(edge: ForgeGraphEdge): WireRepairCandidate[] {
        const found = ends(edge);
        if (!found) return [];
        const {output, input, graph} = found,
            to = {node: edge.to.node, port: input, side: 'inputs' as const},
            from = {node: edge.from.node, port: output};
        // A bridge passes the same value on, so one that would read another trigger's run is refused as the direct wire is.
        if (wireCrossesTrigger(graph, execution, edge)) return [];
        // A query is guarded through its existing single executed reader, never by inventing an execution input.
        const guardable = portRefusal(output, input, false) === 'missing' && !!graphWhenPresentDriver(document, edge.to.node, contracts);
        const rows: WireRepairCandidate[] = [];
        for (const card of library) {
            const capability = card.capability,
                meta = capability.graph!;
            if (isWhenPresentNode(capability.id)) {
                if (guardable && guardCarries(meta, output, input)) rows.push({capability, bindingId: card.bindingId, whenPresent: true});
                continue;
            }
            const match = insertionWire(capability, from, to, graph, execution, 'Node_candidate');
            if ('refusal' in match) continue;
            let contract;
            try {
                contract = resolveGraphContract(meta, match.parameters);
            } catch {
                continue;
            }
            if (
                contract.inputs.some(port => port.id !== match.input && !port.optional) ||
                contract.parameters.some(parameter => parameter.required && match.parameters[parameter.id] === undefined)
            )
                continue;
            rows.push({capability, bindingId: card.bindingId, whenPresent: false, match});
        }
        return [...rows, ...narrowings(output, input)];
    }
    /** The narrowing offers for an object value refused only for its kind: one per library card that, with nothing
     *  wired into it, lists a set whose every kind the input accepts. */
    function narrowings(output: GraphPort, input: GraphPort): WireRepairCandidate[] {
        if (output.type !== 'entity' || input.type !== 'entity' || !input.entityKinds || portRefusal(output, input, false) !== 'kind') return [];
        return narrowedBy(output, kinds => kinds.every(kind => graphEntityKindAccepted(kind, input.entityKinds!)));
    }
    /** The narrowing offers for an object value output: the filter with one source set whose kinds `accepts` allows. */
    function narrowedBy(output: GraphPort, accepts: (kinds: readonly GraphEntityKind[]) => boolean): WireRepairCandidate[] {
        const filter = library.find(card => card.capability.id === narrowingFilterId);
        if (!filter) return [];
        let contract;
        try {
            contract = resolveGraphContract(filter.capability.graph!, narrowingParameters);
        } catch {
            return [];
        }
        const anchor = contract.inputs.find(port => port.id === 'anchor'),
            candidates = contract.inputs.find(port => port.id === 'candidates');
        if (!anchor || !candidates || portRefusal(output, anchor, false) || !contract.outputs.some(port => port.id === 'targets')) return [];
        const rows: WireRepairCandidate[] = [];
        for (const card of library) {
            const meta = card.capability.graph!;
            if (card.capability.id === narrowingFilterId || meta.inputs.some(port => !port.optional) || meta.parameters.some(parameter => parameter.required))
                continue;
            const port = meta.outputs.find(
                row =>
                    row.type === 'entity' &&
                    row.cardinality === 'many' &&
                    !!row.entityKinds?.length &&
                    accepts(row.entityKinds) &&
                    !portRefusal(row, candidates, false)
            );
            if (port)
                rows.push({
                    capability: filter.capability,
                    bindingId: filter.bindingId,
                    whenPresent: false,
                    match: {input: 'anchor', output: 'targets', parameters: {...narrowingParameters}},
                    narrow: {capability: card.capability, bindingId: card.bindingId, port: port.id}
                });
        }
        return rows;
    }
    function prove(edge: ForgeGraphEdge, rows: readonly WireRepairCandidate[], id: string, position: GraphPosition, forced = false): WireRepair[] {
        const found = ends(edge, forced);
        if (!found) return [];
        const choices: WireRepair[] = [];
        for (const {capability, bindingId, whenPresent, match, narrow} of rows) {
            try {
                let next: GraphDocument, ports: {input: string; output: string};
                if (whenPresent) {
                    next = insertWhenPresent(document, edge, id, position);
                    ports = {input: 'value', output: forgePresentCarried};
                } else {
                    // A narrowing places its source set first, so the filter's candidates are typed before its result is wired on.
                    const base = narrow ? placeCard(document, narrow.capability.id, narrow.bindingId, narrowingSourceId(id), position) : document;
                    let fed = placeCard(base, capability.id, bindingId, id, position, {
                        end: {...edge.from, side: 'outputs'},
                        port: match!.input,
                        parameters: match!.parameters
                    });
                    if (narrow) fed = connectGraphNodes(fed, {from: {node: narrowingSourceId(id), port: narrow.port}, to: {node: id, port: 'candidates'}});
                    const link = {from: {node: id, port: match!.output}, to: {...edge.to}};
                    next = found.occupied ? replaceGraphNodeInput(fed, found.occupied, link) : connectGraphNodes(fed, link);
                    ports = match!;
                }
                const steps = (card: CapabilityDefinition) =>
                    new Set((card.graph?.outputs ?? []).filter(port => port.type === 'execution').map(port => port.id));
                const checked = new Map([
                    ...execution,
                    [id, steps(capability)] as const,
                    ...(narrow ? [[narrowingSourceId(id), steps(narrow.capability)] as const] : [])
                ]);
                if (forgeGraphDataEdgeIssues(next.graph, checked).length) continue;
                choices.push({capability, input: ports.input, output: ports.output, document: next, ...(narrow ? {narrow} : {})});
            } catch {
                // A candidate that fails the ordinary graph edits is not an available repair.
            }
        }
        return choices;
    }
    /** The narrowings of a wire that is not refused: the one into a card's receivers when those receivers do not decide the card's module. */
    const forBinding = (edge: ForgeGraphEdge, id: string, position: GraphPosition) => {
        const found = ends(edge, true);
        return found && found.output.type === 'entity'
            ? prove(
                  edge,
                  narrowedBy(found.output, kinds => kinds.length === 1),
                  id,
                  position,
                  true
              )
            : [];
    };
    return Object.assign((edge: ForgeGraphEdge, id: string, position: GraphPosition) => prove(edge, candidates(edge), id, position), {
        candidates,
        prove,
        forBinding
    });
}
/** The first free spot for a card at or below `at`: it steps down past every card it would cover. */
export function freeSpot(
    cards: readonly {position: GraphPosition; height: number}[],
    at: GraphPosition,
    height: number,
    width: number,
    gap = 24
): GraphPosition {
    let y = at.y;
    for (let tries = 0; tries < 200; tries++) {
        const hit = cards.find(
            card =>
                at.x < card.position.x + width + gap &&
                at.x + width + gap > card.position.x &&
                y < card.position.y + card.height + gap &&
                y + height + gap > card.position.y
        );
        if (!hit) return {x: Math.round(at.x), y: Math.round(y)};
        y = hit.position.y + hit.height + gap;
    }
    return {x: Math.round(at.x), y: Math.round(y)};
}
