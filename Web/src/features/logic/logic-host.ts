import type {CapabilityDefinition, ForgeGraphEdge, GraphGate} from '../../forge/contracts.ts';
import {compactGate, gateAmountPorts} from '../../forge/card-options.ts';
import {chooseAuthoringBinding, declaredReceiverKinds, usableBindings} from '../../forge/binding-selection.ts';
import {
    addGraphNode,
    connectGraphNodes,
    createGraphDocument,
    graphDocumentRegistry,
    graphEdgeKey,
    graphHostEventEntityKind,
    graphHostPorts,
    isEquipmentHost,
    pinGraphBindings,
    readGraphDocument,
    setGraphNodeInput,
    type GraphDocument,
    type GraphHost
} from '../../forge/graph-document.ts';
import {parseMapObjectTarget, type MapObjectCategory} from '../../forge/map-object-address.ts';
import {authoringNodeAvailable} from './logic-library.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {graphHolderSubject} from '../../forge/graph-schema.ts';
import {nodeCopy} from '../../forge/logic-node-copy.ts';
import {hostDomains, hostParameters, itemPickupEvent, modelShotEvent, type LogicHostRequest} from '../../forge/graph-host-lock.ts';

/** One event a host can start its behaviour on: the trigger, and which of its outputs is the host. The runtime runs a
 *  mounted behaviour only for an event whose own output is the host (`RuntimeKernel.MatchesAttachments`), so a trigger
 *  with no such output is no event of this host. `declared` says the output names the host's kind;
 *  an output that declares no kind cannot observe a host. */
export interface HostEvent {
    capabilityId: string;
    port: string;
    declared: boolean;
}

/** The event each host starts on. A door, a terminal, a generator and a zone report their own state
 *  change; a weapon starts on a shot of its own landing (the weapon module reports it, so the new card is
 *  bound; damage is observed by the enemy and the player modules, which the author picks between), and a
 *  tool or a consumable on being used. An enemy starts on its death: death effects
 *  (explode, split, drop, call for help) are the per-enemy behaviour custom enemy packs add most, and
 *  the death trigger's `enemy` output identifies its subject through the declared enemy kind. The players of a level
 *  start on a player going down, as the one it happened to: the moment most level rules about players
 *  (a penalty, a counter, a last-stand) hang on, and the `player` output is always a player. */
const mapEvents = {
    door: {capabilityId: 'forge.trigger.interaction.door_state', port: 'door'},
    terminal: {capabilityId: 'forge.trigger.interaction.terminal_command', port: 'terminal'},
    generator: {capabilityId: 'forge.trigger.map.generator_cell', port: 'generator'},
    enemy: {capabilityId: 'forge.trigger.enemy.spawned', port: 'enemy'},
    trigger_zone: {capabilityId: 'forge.trigger.spatial.entered', port: 'zone'},
    interaction_point: {capabilityId: 'forge.trigger.interaction.hold_completed', port: 'point'},
    model: modelShotEvent,
    item: itemPickupEvent,
    // 随机规则（M16）：宿主是「这条规则生成的每个实例」，默认听的事件与对应的单个对象一致。
    'item-rule': {capabilityId: 'forge.trigger.map.item_pickup', port: 'item'},
    'enemy-rule': {capabilityId: 'forge.trigger.enemy.death_started', port: 'enemy'},
    'model-rule': {capabilityId: 'forge.trigger.combat.shot_resolved', port: 'target'},
    // 传送箱没有自己的事实：它只经已登记的通用触发被听到（`mapObjectCategoryTriggers`），投入物品是其中之一。
    shuttlebox: {capabilityId: 'forge.trigger.interaction.item_placed', port: 'host'},
    uplink: {capabilityId: 'forge.trigger.interaction.terminal_command', port: 'terminal'},
    sentry: {capabilityId: 'forge.trigger.equipment.fired', port: 'device'},
    // 反应堆事件尚无实体输出。
    reactor: null,
    fog_repeller: null,
    extraction: null
} satisfies Record<Exclude<MapObjectCategory, 'zone'>, {capabilityId: string; port: string} | null>;
export function hostDefaultEvent(host: LogicHostRequest): {capabilityId: string; port?: string} {
    if (host.kind === 'weapon') return {capabilityId: 'forge.trigger.combat.shot_resolved', port: 'equipment'};
    if (host.kind === 'tool' || host.kind === 'consumable') return {capabilityId: 'forge.trigger.equipment.use_started', port: 'equipment'};
    if (host.kind === 'enemy') return {capabilityId: 'forge.trigger.enemy.death_started', port: 'enemy'};
    if (host.kind === 'player') return {capabilityId: 'forge.trigger.player.downed', port: 'player'};
    const address = parseMapObjectTarget(host.ref);
    if (!address || address.category === 'zone') throw Error(t('logic.hostMisfit.unknownObject'));
    const event = mapEvents[address.category];
    if (!event) throw Error(t('logic.behaviorInputs.reactorEventUnavailable'));
    return event;
}

/** Every event this document's host can be switched to: the triggers the document's domain places
 *  that can observe the host (`graphHostPorts`), one row per output that can be the host. A terminal
 *  behaviour keyed to a command has none — the command is the event. */
export function hostEvents(document: GraphDocument, host: Pick<GraphHost, 'kind' | 'ref' | 'command'> = document.layout.host!): HostEvent[] {
    if (!host || host.command !== undefined) return [];
    const rows: HostEvent[] = [];
    for (const capability of graphDocumentRegistry(document).listCapabilities()) {
        if (capability.kind !== 'trigger' || !authoringNodeAvailable(capability, document.graph.domain, document.graph.authority)) continue;
        const ports = graphHostPorts(capability, host);
        for (const port of ports) rows.push({capabilityId: capability.id, port: port.id, declared: port.declared});
    }
    return rows;
}
function findEvent(rows: readonly HostEvent[], event: {capabilityId: string; port?: string}): HostEvent | undefined {
    return rows.find(row => row.capabilityId === event.capabilityId && (event.port === undefined || row.port === event.port));
}
/** The binding the locked trigger records. A trigger several modules publish (the damage event: the enemy package for an
 *  enemy that was hit, the player package for a player) is published by each for its own subject, the event's `target`;
 *  when the host is that subject, the host's kind decides the module the same way a step's receivers do. Any other host
 *  output (who dealt the damage) does not say which module saw the event, so it stays the author's pick. */
const bindingFor = (document: GraphDocument, capabilityId: string, host: Pick<GraphHost, 'kind' | 'ref'>, port: string | undefined) => {
    const registry = graphDocumentRegistry(document),
        capability = registry.getCapability(capabilityId)!;
    const kinds = port === 'target' ? [graphHostEventEntityKind(capability, host, port)] : declaredReceiverKinds(capability.graph);
    return chooseAuthoringBinding(registry, capability, usableBindings(registry, capability), kinds).bindingId;
};
/** The picker and locked card read the same holder relation in the author's language. */
export function hostEventIsHolder(capability: CapabilityDefinition, host: Pick<GraphHost, 'kind'>, port: string | undefined): boolean {
    return isEquipmentHost(host.kind) && !!capability.graph && port !== undefined && graphHolderSubject(capability.graph)?.id === port;
}
export function hostEventName(capability: CapabilityDefinition, host: Pick<GraphHost, 'kind'>, port: string | undefined): string {
    const name = nodeCopy(capability).name;
    if (!hostEventIsHolder(capability, host, port)) return name;
    const keys: Record<string, string> = {
        'forge.trigger.combat.damage_applied': 'logic.holderTakesDamage',
        'forge.trigger.combat.health_changed': 'logic.holderHealthChanged',
        'forge.trigger.input.key': 'logic.holderKey',
        'forge.trigger.player.infection_changed': 'logic.holderInfectionChanged',
        'forge.trigger.player.movement_state_changed': 'logic.holderMovementChanged'
    };
    return t(keys[capability.id] ?? 'logic.holderEvent', {event: name});
}

/** A new behaviour for one host: its trigger, locked, as the only entry. A terminal command adds the
 *  test that the accepted command is that name and a branch whose `then` runs the command's effect. */
export function hostedDocument(request: LogicHostRequest, id: string, name = ''): GraphDocument {
    const {event: asked, ...host} = request,
        at = {x: 80, y: 80};
    if (asked && host.command !== undefined) throw Error(t('logic.hostMisfit.commandStarts'));
    let document = createGraphDocument(id, hostDomains[host.kind]);
    document.name = name;
    const wanted = asked ?? hostDefaultEvent(request),
        event = findEvent(hostEvents(document, host), wanted);
    // A command behaviour starts on the terminal command, which the event list leaves out on purpose.
    if (!event && host.command === undefined) throw Error(t('logic.hostMisfit.cannotObserve'));
    const port = event ? event.port : mapEvents.terminal.port;
    document = addGraphNode(document, wanted.capabilityId, bindingFor(document, wanted.capabilityId, host, port), 'Host', at);
    const trigger = document.graph.nodes.find(node => node.id === 'Host')!;
    trigger.parameters = {...trigger.parameters, ...hostParameters(host, wanted.capabilityId)};
    // A placed item is heard through the level: the trigger names the item by its address, and only the pickup
    // (not putting it back down) runs the rest, so a new item behaviour starts with that branch in place.
    if (host.kind === 'map' && parseMapObjectTarget(host.ref)?.category === 'item' && wanted.capabilityId === mapEvents.item.capabilityId) {
        document = addGraphNode(document, 'forge.control.flow.branch', '', 'OnPickup', {x: 420, y: 80});
        document = connectGraphNodes(document, {from: {node: 'Host', port: 'next'}, to: {node: 'OnPickup', port: 'in'}});
        document = connectGraphNodes(document, {from: {node: 'Host', port: 'picked_up'}, to: {node: 'OnPickup', port: 'condition'}});
    }
    if (host.command !== undefined) {
        document = addGraphNode(document, 'forge.condition.predicate.compare', '', 'Command', {x: 420, y: 200});
        document.graph.nodes.find(node => node.id === 'Command')!.parameters = {value_type: 'string'};
        document = setGraphNodeInput(document, 'Command', 'operator', 'eq');
        document = setGraphNodeInput(document, 'Command', 'right', host.command);
        document = connectGraphNodes(document, {from: {node: 'Host', port: 'command'}, to: {node: 'Command', port: 'left'}});
        document = addGraphNode(document, 'forge.control.flow.branch', '', 'OnCommand', {x: 740, y: 80});
        document = connectGraphNodes(document, {from: {node: 'Host', port: 'next'}, to: {node: 'OnCommand', port: 'in'}});
        document = connectGraphNodes(document, {from: {node: 'Command', port: 'value'}, to: {node: 'OnCommand', port: 'condition'}});
    }
    // 分支与比较卡和作者从节点库放下的一样钉上模组支持（`pinGraphBindings`）：没钉的卡编译时是一份不能导出的图。
    return pinGraphBindings({
        ...document,
        layout: {
            ...document.layout,
            host: {
                kind: host.kind,
                ref: host.ref,
                trigger: 'Host',
                port,
                ...(host.command === undefined ? {} : {command: host.command}),
                ...(host.back === undefined ? {} : {back: host.back})
            }
        }
    });
}

/** Changes the event a hosted behaviour starts on, in one edit. The card stays the same card, still
 *  locked to the same host: its name and place stay, its old parameters go with the old trigger. Every
 *  wire it drove is reconnected from the new trigger when the new one has that output and the wire
 *  still fits; a wire from the old host output moves to the new host output. `dropped` names the old
 *  wires (by their old ends, on the trigger this document still carries) that could not be kept. */
export function swapHostEvent(
    document: GraphDocument,
    to: {capabilityId: string; port: string}
): {document: GraphDocument; dropped: readonly ForgeGraphEdge[]} {
    const host = document.layout.host;
    if (!host) throw Error(t('logic.hostMisfit.notHosted'));
    const event = findEvent(hostEvents(document), to);
    if (!event) throw Error(t('logic.hostMisfit.cannotObserve'));
    const next = readGraphDocument(document),
        registry = graphDocumentRegistry(next),
        capability = registry.getCapability(event.capabilityId)!;
    const reroutes = next.layout.reroutes ?? {},
        driven = next.graph.edges.filter(edge => edge.from.node === host.trigger);
    // The gate is about how often the behaviour runs, not about which event starts it, so it stays; an amount it
    // counted from an output the new event does not have goes with that output.
    const keptGate = (gate: GraphGate | undefined) =>
        gate &&
        compactGate(gateAmountPorts(capability.graph).some(port => port.id === gate.accumulate_amount) ? gate : {...gate, accumulate_amount: undefined});
    next.graph.nodes = next.graph.nodes.map(node => {
        if (node.id !== host.trigger) return node;
        const gate = keptGate(node.gate);
        return {
            id: node.id,
            capabilityId: capability.id,
            capabilityVersion: capability.version,
            bindingId: bindingFor(next, capability.id, host, event.port),
            parameters: hostParameters(host, capability.id),
            ...(gate ? {gate} : {})
        };
    });
    next.graph.edges = next.graph.edges.filter(edge => edge.from.node !== host.trigger);
    const {port: _old, ...rest} = host;
    next.layout.host = {...rest, port: event.port};
    let result = readGraphDocument(next);
    const dropped: ForgeGraphEdge[] = [];
    const kept: Record<string, (typeof reroutes)[string]> = {};
    for (const edge of driven) {
        const wire: ForgeGraphEdge = {
            from: {node: edge.from.node, port: host.port !== undefined && edge.from.port === host.port ? event.port : edge.from.port},
            to: {...edge.to}
        };
        try {
            result = connectGraphNodes(result, wire);
        } catch {
            dropped.push(edge);
            continue;
        }
        const points = reroutes[graphEdgeKey(edge)];
        if (points) kept[graphEdgeKey(wire)] = points;
    }
    if (Object.keys(kept).length) result = readGraphDocument({...result, layout: {...result.layout, reroutes: {...result.layout.reroutes, ...kept}}});
    return {document: result, dropped};
}

/** Why an edit may not land on a hosted behaviour: its locked trigger is gone, stopped being an
 *  entry, or the behaviour was moved to another host. Which event the trigger listens to may change
 *  (`swapHostEvent`); the reader refuses an event that cannot observe the host. */
export function hostLockBroken(before: GraphDocument, after: GraphDocument): boolean {
    const host = before.layout.host;
    if (!host) return false;
    const was = before.graph.nodes.some(node => node.id === host.trigger),
        now = after.graph.nodes.some(node => node.id === host.trigger);
    return (
        was &&
        (!now ||
            !after.graph.entrypoints.includes(host.trigger) ||
            after.layout.host?.kind !== host.kind ||
            after.layout.host.ref !== host.ref ||
            after.layout.host.trigger !== host.trigger ||
            after.layout.host.command !== host.command)
    );
}

export const sameHost = (a: Pick<GraphHost, 'kind' | 'ref' | 'command'>, b: Pick<GraphHost, 'kind' | 'ref' | 'command'>) =>
    a.kind === b.kind && a.ref === b.ref && (a.command ?? '') === (b.command ?? '');
