import type {ForgeGraphEdge, GraphCost, GraphEffect, GraphGate, JsonValue} from '../../forge/contracts.ts';
import {
    connectGraphNodes,
    graphEdgeKey,
    readGraphDocument,
    removeDanglingGraphEdges,
    removeGraphNodesAndDanglingEdges,
    renameGraphNode,
    setGraphNodeInput,
    type GraphDocument
} from '../../forge/graph-document.ts';
import {canonicalProjectionJson} from '../../forge/json.ts';
import {isBehaviorModuleBoundaryCapability, renameBehaviorModulePorts} from '../../forge/behavior-module.ts';

/** One difference between a behaviour and the text it was opened with, small enough to take back on its own. */
export type BehaviorChange =
    | {kind: 'node-added' | 'node-removed'; node: string}
    | {kind: 'parameter'; node: string; parameter: string; from?: JsonValue; to?: JsonValue}
    | {kind: 'input'; node: string; port: string; from?: JsonValue; to?: JsonValue}
    /** A card's whole gate, effect or cost block: its fields read together, so it is taken back together. */
    | {kind: 'option'; node: string; block: 'gate' | 'effect' | 'cost'; from?: GraphGate | GraphEffect | GraphCost; to?: GraphGate | GraphEffect | GraphCost}
    | {kind: 'node'; node: string}
    | {kind: 'name'; node: string; from?: string; to?: string}
    | {kind: 'wire-added' | 'wire-removed'; edge: ForgeGraphEdge}
    | {kind: 'port-text'; row: string; from: {name?: string; label?: string}; to: {name?: string; label?: string}}
    | {kind: 'title'; from: string; to: string}
    | {kind: 'notes' | 'layout' | 'other'};

const same = (left: unknown, right: unknown) => canonicalProjectionJson(left ?? null) === canonicalProjectionJson(right ?? null);
const portText = (parameters: {[key: string]: JsonValue} | undefined) => ({
    ...(typeof parameters?.portName === 'string' ? {name: parameters.portName} : {}),
    ...(typeof parameters?.portLabel === 'string' ? {label: parameters.portLabel} : {})
});
const boundaryRows = (document: GraphDocument) =>
    new Map((document.contracts?.capabilities ?? []).filter(row => isBehaviorModuleBoundaryCapability(row.id)).map(row => [row.id, row]));

/** What changed from `before` to `after`, in reading order: cards, their values and names, wires, ports, then the rest. */
export function behaviorChanges(before: GraphDocument, after: GraphDocument): BehaviorChange[] {
    const changes: BehaviorChange[] = [];
    const old = new Map(before.graph.nodes.map(node => [node.id, node])),
        now = new Map(after.graph.nodes.map(node => [node.id, node]));
    for (const node of after.graph.nodes) {
        const previous = old.get(node.id);
        if (!previous) {
            changes.push({kind: 'node-added', node: node.id});
            continue;
        }
        for (const parameter of new Set([...Object.keys(previous.parameters), ...Object.keys(node.parameters)]))
            if (!same(previous.parameters[parameter], node.parameters[parameter]))
                changes.push({kind: 'parameter', node: node.id, parameter, from: previous.parameters[parameter], to: node.parameters[parameter]});
        for (const port of new Set([...Object.keys(previous.inputs ?? {}), ...Object.keys(node.inputs ?? {})]))
            if (!same(previous.inputs?.[port], node.inputs?.[port]))
                changes.push({kind: 'input', node: node.id, port, from: previous.inputs?.[port], to: node.inputs?.[port]});
        for (const block of ['gate', 'effect', 'cost'] as const)
            if (!same(previous[block], node[block])) changes.push({kind: 'option', node: node.id, block, from: previous[block], to: node[block]});
        if (
            previous.capabilityId !== node.capabilityId ||
            previous.capabilityVersion !== node.capabilityVersion ||
            previous.bindingId !== node.bindingId ||
            !same(previous.promotions, node.promotions)
        )
            changes.push({kind: 'node', node: node.id});
    }
    for (const node of before.graph.nodes) if (!now.has(node.id)) changes.push({kind: 'node-removed', node: node.id});
    for (const id of now.keys())
        if (old.has(id) && before.layout.nodeNames?.[id] !== after.layout.nodeNames?.[id])
            changes.push({kind: 'name', node: id, from: before.layout.nodeNames?.[id], to: after.layout.nodeNames?.[id]});
    const oldEdges = new Set(before.graph.edges.map(graphEdgeKey)),
        newEdges = new Set(after.graph.edges.map(graphEdgeKey));
    for (const edge of after.graph.edges) if (!oldEdges.has(graphEdgeKey(edge))) changes.push({kind: 'wire-added', edge});
    for (const edge of before.graph.edges)
        if (!newEdges.has(graphEdgeKey(edge)) && now.has(edge.from.node) && now.has(edge.to.node)) changes.push({kind: 'wire-removed', edge});
    const oldRows = boundaryRows(before);
    for (const [id, row] of boundaryRows(after)) {
        const from = portText(oldRows.get(id)?.parameters),
            to = portText(row.parameters);
        if (oldRows.has(id) && !same(from, to)) changes.push({kind: 'port-text', row: id, from, to});
    }
    if (before.name !== after.name) changes.push({kind: 'title', from: before.name, to: after.name});
    if (before.layout.notes !== after.layout.notes) changes.push({kind: 'notes'});
    const kept = [...now.keys()].filter(id => old.has(id));
    if (
        kept.some(id => !same(before.layout.nodes[id], after.layout.nodes[id])) ||
        !same(before.layout.groups, after.layout.groups) ||
        !same(before.layout.reroutes, after.layout.reroutes)
    )
        changes.push({kind: 'layout'});
    // Whatever the rows above do not name (limits, the locked environment, entrypoints of kept cards) is reported once.
    const rest = (document: GraphDocument) => ({
        limits: document.limits,
        manifest: document.manifest,
        entry: document.graph.entrypoints.filter(id => old.has(id) && now.has(id)).sort(),
        contracts: {
            ...document.contracts,
            capabilities: document.contracts?.capabilities.map(row =>
                isBehaviorModuleBoundaryCapability(row.id) ? {...row, parameters: {...row.parameters, portName: null, portLabel: null}} : row
            )
        },
        domain: document.graph.domain,
        authority: document.graph.authority
    });
    if (!same(rest(before), rest(after))) changes.push({kind: 'other'});
    return changes;
}

/** The `other` row has no single edit to take back; discarding every change restores it. */
export type RevertibleBehaviorChange = Exclude<BehaviorChange, {kind: 'other'}>;
/** `current` with one change taken back to how `before` had it. A change that no longer fits the graph (an input
 *  since wired again, a card whose ports moved) is refused by the same edits the canvas uses. */
export function revertBehaviorChange(current: GraphDocument, before: GraphDocument, change: RevertibleBehaviorChange): GraphDocument {
    const next = readGraphDocument(current);
    switch (change.kind) {
        case 'node-added':
            return removeGraphNodesAndDanglingEdges(next, [change.node]).document;
        case 'node-removed': {
            const node = before.graph.nodes.find(row => row.id === change.node);
            if (!node) throw Error('Missing removed behavior node: ' + change.node);
            const present = new Set([...next.graph.nodes.map(row => row.id), node.id]);
            next.graph.nodes = [...next.graph.nodes, structuredClone(node)];
            if (before.graph.entrypoints.includes(node.id)) next.graph.entrypoints = [...next.graph.entrypoints, node.id];
            if (before.layout.nodes[node.id]) next.layout.nodes = {...next.layout.nodes, [node.id]: {...before.layout.nodes[node.id]}};
            if (before.layout.nodeNames?.[node.id]) next.layout.nodeNames = {...next.layout.nodeNames, [node.id]: before.layout.nodeNames[node.id]};
            const driven = new Set(next.graph.edges.map(edge => edge.to.node + '\n' + edge.to.port));
            next.graph.edges = [
                ...next.graph.edges,
                ...before.graph.edges
                    .filter(
                        edge =>
                            (edge.from.node === node.id || edge.to.node === node.id) &&
                            present.has(edge.from.node) &&
                            present.has(edge.to.node) &&
                            !driven.has(edge.to.node + '\n' + edge.to.port)
                    )
                    .map(edge => structuredClone(edge))
            ];
            return readGraphDocument(next);
        }
        case 'parameter': {
            next.graph.nodes = next.graph.nodes.map(row => {
                if (row.id !== change.node) return row;
                const parameters = {...row.parameters};
                if (change.from === undefined) delete parameters[change.parameter];
                else parameters[change.parameter] = structuredClone(change.from);
                return {...row, parameters};
            });
            return removeDanglingGraphEdges(next).document;
        }
        case 'input':
            return setGraphNodeInput(next, change.node, change.port, change.from);
        case 'option': {
            next.graph.nodes = next.graph.nodes.map(row => {
                if (row.id !== change.node) return row;
                const {[change.block]: _, ...rest} = row;
                return change.from ? {...rest, [change.block]: structuredClone(change.from)} : rest;
            });
            return readGraphDocument(next);
        }
        case 'node': {
            const node = before.graph.nodes.find(row => row.id === change.node);
            if (!node) throw Error('Missing behavior node before change: ' + change.node);
            next.graph.nodes = next.graph.nodes.map(row => {
                if (row.id !== change.node) return row;
                const {promotions: _, ...rest} = row;
                return {
                    ...rest,
                    capabilityId: node.capabilityId,
                    capabilityVersion: node.capabilityVersion,
                    bindingId: node.bindingId,
                    ...(node.promotions ? {promotions: [...node.promotions]} : {})
                };
            });
            return removeDanglingGraphEdges(next).document;
        }
        case 'name':
            return renameGraphNode(next, change.node, change.from ?? '');
        case 'wire-added':
            next.graph.edges = next.graph.edges.filter(edge => graphEdgeKey(edge) !== graphEdgeKey(change.edge));
            return readGraphDocument(next);
        case 'wire-removed':
            return connectGraphNodes(next, change.edge);
        case 'port-text':
            return renameBehaviorModulePorts(next, {[change.row]: {name: change.from.name ?? '', label: change.from.label ?? ''}}).document;
        case 'title':
            return readGraphDocument({...next, name: change.from});
        case 'notes':
            return readGraphDocument({...next, layout: {...next.layout, notes: before.layout.notes}});
        case 'layout': {
            const ids = new Set(next.graph.nodes.map(row => row.id));
            const nodes = Object.fromEntries(
                Object.entries(next.layout.nodes).map(([id, position]) => [id, before.layout.nodes[id] ? {...before.layout.nodes[id]} : position])
            );
            const groups = before.layout.groups?.map(group => ({...group, nodes: group.nodes.filter(id => ids.has(id))})).filter(group => group.nodes.length);
            const {groups: _, reroutes: __, ...layout} = next.layout;
            return readGraphDocument({
                ...next,
                layout: {...layout, nodes, ...(groups ? {groups} : {}), ...(before.layout.reroutes ? {reroutes: structuredClone(before.layout.reroutes)} : {})}
            });
        }
    }
    throw Error('Unsupported behavior change');
}
