import {createGraphDocument, readGraphDocument, graphDocumentRegistry, addGraphNode, pinGraphBindings, type GraphDocument} from './graph-document.ts';
import {usableBindings} from './binding-selection.ts';
import type {JsonValue, ForgeGraphEdge} from './contracts.ts';
import type {MapProject} from './map/map-types.ts';
import {formatMapObjectReference} from './map-object-address.ts';
import {isRecord} from './json.ts';
export type GraphEnd = {node: string; port: string};
type End = GraphEnd;
export type GraphVariable = {id: string; name: string; type: 'number' | 'flag' | 'text'; initial: number | boolean | string; scope?: 'player'};
type Var = GraphVariable;
const typeOf = (v: Var) => (v.type === 'flag' ? 'boolean' : v.type === 'text' ? 'string' : 'number');

export class OrdinaryGraph {
    doc: GraphDocument;
    edges: ForgeGraphEdge[] = [];
    private count = 0;
    private firstBindings = new Map<string, string>();
    private declarations = new Map<string, string>();
    constructor(
        readonly project: MapProject,
        readonly id: string,
        name: string
    ) {
        this.doc = createGraphDocument(id, 'map');
        this.doc.name = name;
    }
    node(capabilityId: string, parameters: Record<string, JsonValue> = {}, inputs: Record<string, JsonValue> = {}): string {
        const id = 'n' + ++this.count,
            registry = graphDocumentRegistry(this.doc),
            binding = registry.listBindings(capabilityId).find(row => row.status === 'implemented');
        if (!binding) throw Error('No implemented binding for ' + capabilityId);
        // An action several modules implement (damage, heal: the player module and the enemy module) is pinned by the entity kind its
        // receivers carry, once the wires are in (`finish`), never by release order: a player-targeted step pinned to the enemy module
        // is refused by it as `unsupported-recipient`.
        const capability = registry.getCapability(capabilityId),
            shared =
                capability !== undefined &&
                capability.kind !== 'trigger' &&
                usableBindings(registry, capability).filter(row => row.status === 'implemented').length > 1;
        if (shared) this.firstBindings.set(id, binding.id);
        this.doc = addGraphNode(this.doc, capabilityId, shared ? '' : binding.id, id, {x: (this.count % 5) * 260, y: Math.floor(this.count / 5) * 160});
        const node = this.doc.graph.nodes.find(row => row.id === id)!;
        node.parameters = {...node.parameters, ...parameters};
        node.inputs = inputs;
        return id;
    }
    entry(id: string) {
        if (!this.doc.graph.entrypoints.includes(id)) this.doc.graph.entrypoints = [...this.doc.graph.entrypoints, id];
    }
    wire(from: End, to: End) {
        this.edges.push({from, to});
    }
    next(from: End, node: string) {
        this.wire(from, {node, port: 'in'});
        return {node, port: 'next'};
    }
    address(objectId: string) {
        const object = this.project.levelObjects.find(row => row.id === objectId)!;
        return formatMapObjectReference({levelId: this.project.id, objectId: object.target, category: object.category as 'zone', name: object.name});
    }
    selector(objectId: string) {
        return this.node('forge.selector.target.map_object', {address: this.address(objectId)});
    }
    declare(v: Var) {
        let id = this.declarations.get(v.id);
        if (id) return id;
        id = this.node('forge.variable.store.declare', {name: v.name, value_type: typeOf(v), scope: v.scope ?? 'level'}, {initial: v.initial});
        this.declarations.set(v.id, id);
        // A variable an existing row already owns (a mechanism's own level variable) is bound by that row's id as it is.
        let row = this.project.variables.find(row => row.id === v.id || row.id === 'level.v1.' + v.id);
        if (!row) {
            row = {id: 'level.v1.' + v.id, name: v.name, type: v.type, scope: v.scope ?? 'level', initial: v.initial, bindings: []};
            this.project.variables.push(row);
        }
        row.bindings ??= [];
        row.bindings.push({behavior: this.doc.id, node: id});
        return id;
    }
    read(v: Var, flow: End, subject?: End) {
        const node = this.node('forge.variable.store.read', {value_type: typeOf(v)});
        this.wire({node: this.declare(v), port: 'variable'}, {node, port: 'variable'});
        if (subject) this.wire(subject, {node, port: 'subject'});
        return {flow: this.next(flow, node), value: {node, port: 'value'}};
    }
    write(v: Var, flow: End, value: JsonValue | End, subject?: End) {
        const node = this.node('forge.variable.store.write', {value_type: typeOf(v)});
        this.wire({node: this.declare(v), port: 'variable'}, {node, port: 'variable'});
        if (subject) this.wire(subject, {node, port: 'subject'});
        if (isRecord(value) && 'node' in value) this.wire(value as End, {node, port: 'value'});
        else this.doc.graph.nodes.find(row => row.id === node)!.inputs = {value: value as JsonValue};
        return this.next(flow, node);
    }
    branch(flow: End, condition: End) {
        const n = this.node('forge.control.flow.branch');
        this.wire(condition, {node: n, port: 'condition'});
        this.next(flow, n);
        return {yes: {node: n, port: 'then'}, no: {node: n, port: 'otherwise'}};
    }
    compare(value: End, expected: JsonValue, type = 'number') {
        const n = this.node('forge.condition.predicate.compare', {value_type: type}, {right: expected, operator: 'eq'});
        this.wire(value, {node: n, port: 'left'});
        return {node: n, port: 'value'};
    }
    /** A shot listener scoped to the button it must hit: the runtime claims the entry only for a shot that resolved to this object. */
    shot(objectId: string) {
        const trigger = this.node('forge.trigger.combat.shot_resolved', {address: this.address(objectId)});
        this.entry(trigger);
        const player = this.node('forge.control.flow.present', {value_type: 'entity'});
        this.next({node: trigger, port: 'next'}, player);
        this.wire({node: trigger, port: 'source'}, {node: player, port: 'value'});
        const position = this.node('forge.control.flow.present', {value_type: 'vector3'});
        this.next({node: player, port: 'present'}, position);
        this.wire({node: trigger, port: 'position'}, {node: position, port: 'value'});
        const players = this.node('forge.selector.target.players'),
            each = this.node('forge.control.flow.for_each', {}, {budget: 4});
        this.wire({node: players, port: 'targets'}, {node: each, port: 'candidates'});
        this.next({node: position, port: 'present'}, each);
        const same = this.node('forge.condition.predicate.compare', {value_type: 'entity'}, {operator: 'eq'});
        this.wire({node: each, port: 'item'}, {node: same, port: 'left'});
        this.wire({node: player, port: 'value'}, {node: same, port: 'right'});
        return {
            flow: this.branch({node: each, port: 'body'}, {node: same, port: 'value'}).yes,
            player: {node: each, port: 'item'},
            position: {node: position, port: 'value'},
            trigger
        };
    }
    hit(flow: End, position: End, object: string) {
        const selector = this.selector(object),
            query = this.node('forge.query.space.point_in_area');
        this.wire({node: selector, port: 'target'}, {node: query, port: 'field'});
        this.wire(position, {node: query, port: 'position'});
        return this.branch(flow, {node: query, port: 'inside'}).yes;
    }
    finish() {
        // Execution outputs have one successor. Ordinary sequence cards express each authored fan-out.
        const groups = new Map<string, ForgeGraphEdge[]>();
        for (const edge of this.edges)
            if (edge.to.port === 'in') {
                const key = edge.from.node + ':' + edge.from.port;
                groups.set(key, [...(groups.get(key) ?? []), edge]);
            }
        for (const edges of groups.values())
            if (edges.length > 1) {
                const removed = new Set(edges);
                this.edges = this.edges.filter(edge => !removed.has(edge));
                const split = (entry: End, targets: ForgeGraphEdge[]) => {
                    const groups = Array.from({length: Math.ceil(targets.length / 32)}, (_, i) => targets.slice(i * 32, i * 32 + 32));
                    if (groups.length === 1) {
                        const sequence = this.node('forge.control.flow.sequence', {step_count: targets.length});
                        this.next(entry, sequence);
                        targets.forEach((edge, i) => this.wire({node: sequence, port: 'step_' + (i + 1)}, edge.to));
                    } else {
                        const sequence = this.node('forge.control.flow.sequence', {step_count: groups.length});
                        this.next(entry, sequence);
                        groups.forEach((batch, i) => {
                            if (batch.length === 1) this.wire({node: sequence, port: 'step_' + (i + 1)}, batch[0].to);
                            else split({node: sequence, port: 'step_' + (i + 1)}, batch);
                        });
                    }
                };
                split(edges[0].from, edges);
            }
        const unused = this.doc.graph.nodes
            .filter(node => node.capabilityId === 'forge.modifier.value.direction' && !this.edges.some(edge => edge.from.node === node.id))
            .map(node => node.id);
        this.doc.graph.nodes = this.doc.graph.nodes.filter(node => !unused.includes(node.id));
        this.edges = this.edges.filter(edge => !unused.includes(edge.to.node));
        for (const id of unused) delete this.doc.layout.nodes[id];
        this.doc.graph.edges = this.edges;
        // A step whose receivers declare no single kind (a door, a variable) keeps the first implemented module, as before.
        const pinned = pinGraphBindings(readGraphDocument(this.doc));
        return readGraphDocument({
            ...pinned,
            graph: {
                ...pinned.graph,
                nodes: pinned.graph.nodes.map(node => (node.bindingId ? node : {...node, bindingId: this.firstBindings.get(node.id) ?? ''}))
            }
        });
    }
}
