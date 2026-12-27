import type {JsonValue} from './contracts.ts';
import {assignableGraphPorts, portCardinality, resolveGraphContract} from './graph-schema.ts';
import {graphDocumentRegistry, readGraphDocument, type GraphDocument} from './graph-document.ts';
import {evaluatePrimitive, type LogicPreview} from './logic-evaluator.ts';
import {logicPrimitiveVersion} from './logic-primitives.ts';
import {canonicalProjectionJson} from './json.ts';
import {requireRuntime} from './runtime-fields.ts';
import type {TargetAnchor, TargetWorld} from './target-contracts.ts';

/** Evaluate connected pure inputs once per sample. Literals and sample values fill only unconnected inputs.
 *  A trigger has no pure preview, but a node that reads a trigger's entity output — the relation anchor a
 *  `filter` measures from, say — reads it from the sample's anchor roles, so the wiring the author drew is
 *  what the preview evaluates instead of a second, implicit anchor. */
export function previewLogicNodeGraph(input: GraphDocument, nodeId: string, inputs: Record<string, JsonValue> = {}, world?: TargetWorld): LogicPreview {
    const document = readGraphDocument(input),
        authoring = graphDocumentRegistry(document),
        cache = new Map<string, LogicPreview>(),
        visiting = new Set<string>();
    let visits = 0;
    const evaluate = (id: string): LogicPreview => {
        const cached = cache.get(id);
        if (cached) return cached;
        requireRuntime(!visiting.has(id), 'Preview graph cycle');
        requireRuntime(++visits <= 256, 'Preview node budget exceeded');
        visiting.add(id);
        const node = document.graph.nodes.find(row => row.id === id);
        requireRuntime(node, 'Unknown preview node');
        const definition = authoring.getCapability(node.capabilityId),
            expected = logicPrimitiveVersion(node.capabilityId, node.capabilityVersion);
        // The step that runs is the kind and the graph; owner, label and revision belong to the
        // registration the document is locked to, so a preview compares what it actually evaluates.
        requireRuntime(
            definition &&
                expected &&
                definition.kind === expected.kind &&
                canonicalProjectionJson(definition.graph ?? null) === canonicalProjectionJson(expected.graph ?? null),
            'No verified pure preview for this locked definition'
        );
        const meta = definition.graph && resolveGraphContract(definition.graph, node.parameters, node.promotions);
        // The scheduler commits the entry, so a trigger step has no value of its own; the entity it
        // entered with is the sample's. A wired trigger output resolves through the anchor role that
        // carries the same entity — the deploying player owns the deployed tool — and a sample that
        // does not carry it reads as missing rather than as a second, implicit anchor.
        if (definition.kind === 'trigger') {
            requireRuntime(world, 'Trigger output needs a world sample: ' + id);
            requireRuntime(meta, 'Trigger output contract is missing: ' + id);
            const roles: Record<string, TargetAnchor> = {actor: 'owner', self: 'self', deployed: 'self', object: 'self'};
            const outputs: Record<string, JsonValue> = {};
            for (const port of meta.outputs)
                if (port.id !== 'next') {
                    const actor = world.actors[roles[port.id] ?? 'self'];
                    outputs[port.id] = actor ? {id: actor.id, worldEpoch: actor.worldEpoch, lifeEpoch: actor.lifeEpoch} : null;
                }
            const result: LogicPreview = {kind: 'preview-only', outputs, notes: []};
            visiting.delete(id);
            cache.set(id, result);
            return result;
        }
        const values: Record<string, JsonValue> = structuredClone(node.inputs ?? {});
        if (id === nodeId)
            for (const [port, value] of Object.entries(inputs)) {
                requireRuntime(!Object.hasOwn(values, port), 'A typed literal cannot be overridden by a sample: ' + port);
                values[port] = structuredClone(value);
            }
        for (const edge of document.graph.edges.filter(edge => edge.to.node === id)) {
            requireRuntime(!Object.hasOwn(values, edge.to.port), 'A connected preview input cannot be overridden: ' + edge.to.port);
            const source = document.graph.nodes.find(row => row.id === edge.from.node),
                sourceMeta = source && authoring.getCapability(source.capabilityId)?.graph;
            const out =
                    source &&
                    sourceMeta &&
                    resolveGraphContract(sourceMeta, source.parameters, source.promotions).outputs.find(port => port.id === edge.from.port),
                into = meta?.inputs.find(port => port.id === edge.to.port);
            requireRuntime(out && into && assignableGraphPorts(out, into), 'Incompatible preview graph ports');
            const outputs = evaluate(edge.from.node).outputs;
            requireRuntime(Object.hasOwn(outputs, edge.from.port), 'Missing preview output');
            // A single value feeding a set arrives as its only member.
            values[edge.to.port] = portCardinality(out) === 'one' && portCardinality(into) === 'many' ? [outputs[edge.from.port]] : outputs[edge.from.port];
        }
        const result = evaluatePrimitive(definition, node.parameters, values, world, node.promotions);
        visiting.delete(id);
        cache.set(id, result);
        return result;
    };
    return evaluate(nodeId);
}
