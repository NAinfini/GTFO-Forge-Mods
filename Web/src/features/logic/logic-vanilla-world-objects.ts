import {addGraphNode, graphDocumentRegistry, readGraphDocument, type GraphDocument} from '../../forge/graph-document.ts';
import {parseMapObjectReference} from '../../forge/map-object-address.ts';
import {vanillaWorldObjects, type VanillaWorldObjectKind} from '../../forge/map/map-vanilla-world-objects.ts';
import type {MapProject} from '../../forge/map/map-types.ts';
import {t as authoringText} from '../../shared/i18n/i18n.ts';
import {mapObjectChoices} from '../../forge/map/map-object-choices.ts';

/** Every level saved on this computer, read from the Rundowns: where a behavior opened outside a level finds the objects it can name.
 *  A Rundown that cannot be read refuses the whole list with its own error. */
export async function savedLevels(): Promise<MapProject[]> {
    const {readSavedRundowns} = await import('../../shared/storage/document-library.ts');
    const {saved, unreadable} = await readSavedRundowns(),
        refused = unreadable.find(row => row.error !== undefined);
    if (refused) throw refused.error;
    return saved.flatMap(({rundown}) => rundown.expeditions.map(entry => entry.project));
}
/** The vanilla world objects of one kind a trigger can listen to: in the level the behavior is edited in, or in every saved level. */
export function vanillaTriggerChoices(kind: VanillaWorldObjectKind, levels: readonly MapProject[], host: MapProject | null) {
    return (host ? [host] : levels).flatMap(project =>
        mapObjectChoices(project, {vanilla: true})
            .filter(row => row.vanillaKind === kind)
            .map(row => ({project, value: row.address, label: [host ? null : project.name, row.zone, row.name].filter(Boolean).join(' · ')}))
    );
}

export function vanillaTriggerKind(capabilityId: string): 'interact' | 'lookat' | null {
    return capabilityId === 'forge.trigger.interaction.world_event_interact'
        ? 'interact'
        : capabilityId === 'forge.trigger.interaction.world_event_lookat'
          ? 'lookat'
          : null;
}
export function vanillaWorldObjectFieldKind(capabilityId: string, field: string): VanillaWorldObjectKind | null {
    return capabilityId === 'forge.action.presentation.animation_trigger' && field === 'filter' ? 'animation' : null;
}
const ids = (trigger: string) => ({compare: trigger + '-vanilla-compare', branch: trigger + '-vanilla-branch'});
export function vanillaTriggerSelection(document: GraphDocument, triggerId: string): string | undefined {
    const {compare} = ids(triggerId),
        node = document.graph.nodes.find(row => row.id === compare);
    return typeof node?.inputs?.right === 'string' ? node.inputs.right : undefined;
}
/** This is an ordinary, editable comparison and branch, compiled through the same path as authored cards. */
export function selectVanillaTrigger(document: GraphDocument, project: MapProject | null, triggerId: string, value: string | undefined): GraphDocument {
    const trigger = document.graph.nodes.find(row => row.id === triggerId),
        kind = trigger && vanillaTriggerKind(trigger.capabilityId);
    if (!trigger || !kind) throw Error(authoringText('authoringMessages.vanillaWorldObjects.notTrigger'));
    if (value !== undefined) {
        // Choosing an object needs the level it is in; clearing the choice does not.
        if (!project) throw Error(authoringText('authoringMessages.logicInspector.chooseLevel'));
        const reference = parseMapObjectReference(value);
        if (
            !reference ||
            reference.levelId !== project.id ||
            reference.category !== 'interaction_point' ||
            !vanillaWorldObjects(project).some(row => row.objectId === reference.objectId && row.component.kind === kind)
        )
            throw Error(authoringText('authoringMessages.vanillaWorldObjects.missing'));
    }
    const {compare, branch} = ids(triggerId),
        previous = document.graph.nodes.find(row => row.id === compare);
    let next = structuredClone(document);
    if (previous) {
        const gate = next.graph.nodes.find(row => row.id === branch);
        const internal = [
            [triggerId, 'next', branch, 'in'],
            [triggerId, 'key', compare, 'left'],
            [compare, 'value', branch, 'condition']
        ];
        const valid =
            previous.capabilityId === 'forge.condition.predicate.compare' &&
            previous.parameters.value_type === 'string' &&
            previous.inputs?.operator === 'eq' &&
            gate?.capabilityId === 'forge.control.flow.branch' &&
            Object.keys(previous.parameters).length === 1 &&
            Object.keys(previous.inputs ?? {}).every(key => key === 'right' || key === 'operator') &&
            Object.keys(gate.parameters).length === 0 &&
            Object.keys(gate.inputs ?? {}).length === 0 &&
            [previous, gate].every(node => !node.promotions?.length && !node.gate && !node.effect && !node.cost) &&
            internal.every(([a, b, c, d]) => next.graph.edges.some(e => e.from.node === a && e.from.port === b && e.to.node === c && e.to.port === d)) &&
            next.graph.edges.every(e => {
                if (e.from.node === branch && e.from.port === 'then') return true;
                if (![compare, branch].includes(e.from.node) && ![compare, branch].includes(e.to.node)) return true;
                return internal.some(([a, b, c, d]) => e.from.node === a && e.from.port === b && e.to.node === c && e.to.port === d);
            });
        if (!valid) throw Error(authoringText('authoringMessages.vanillaWorldObjects.filterEdited'));
        if (value !== undefined) {
            next.graph.nodes.find(row => row.id === compare)!.inputs!.right = value;
            return readGraphDocument(next);
        }
        next.graph.edges = next.graph.edges.flatMap(e =>
            e.from.node === branch && e.from.port === 'then'
                ? [{...e, from: {node: triggerId, port: 'next'}}]
                : [compare, branch].includes(e.from.node) || [compare, branch].includes(e.to.node)
                  ? []
                  : [e]
        );
        next.graph.nodes = next.graph.nodes.filter(row => ![compare, branch].includes(row.id));
        for (const id of [compare, branch]) {
            delete next.layout.nodes[id];
            if (next.layout.nodeNames) delete next.layout.nodeNames[id];
        }
        return readGraphDocument(next);
    }
    if (value === undefined) return document;
    if (next.graph.nodes.some(row => row.id === branch)) throw Error(authoringText('authoringMessages.vanillaWorldObjects.filterIdClash'));
    const registry = graphDocumentRegistry(document),
        position = document.layout.nodes[triggerId] ?? {x: 0, y: 0};
    for (const [id, capability, x, y] of [
        [compare, 'forge.condition.predicate.compare', position.x + 280, position.y + 140],
        [branch, 'forge.control.flow.branch', position.x + 560, position.y]
    ] as const) {
        const binding = registry.listBindings(capability).find(row => row.status === 'implemented');
        if (!binding) throw Error(authoringText('authoringMessages.vanillaWorldObjects.filterNoBinding'));
        next = addGraphNode(next, capability, binding.id, id, {x, y});
    }
    const comparison = next.graph.nodes.find(row => row.id === compare)!;
    comparison.parameters = {value_type: 'string'};
    comparison.inputs = {right: value, operator: 'eq'};
    next.graph.edges = next.graph.edges.map(e => (e.from.node === triggerId && e.from.port === 'next' ? {...e, from: {node: branch, port: 'then'}} : e));
    next.graph.edges = [
        ...next.graph.edges,
        {from: {node: triggerId, port: 'next'}, to: {node: branch, port: 'in'}},
        {from: {node: triggerId, port: 'key'}, to: {node: compare, port: 'left'}},
        {from: {node: compare, port: 'value'}, to: {node: branch, port: 'condition'}}
    ];
    return readGraphDocument(next);
}
