import type {CommandResult} from '../../../forge/lib/page-commands.ts';
import type {CapabilityGraphContract, GraphPort, JsonValue} from '../../../forge/contracts.ts';
import type {MapProject} from '../../../forge/map/map-types.ts';
import {page, type Page} from '../../../shared/editor/assistant/assistant-lists.ts';
import {
    behaviorInputTargetValue,
    copyGraphNodes,
    graphDocumentRegistry,
    graphEdgeKey,
    resolvedDocumentContracts,
    type GraphDocument
} from '../../../forge/graph-document.ts';
import {behaviorDisplayName} from '../../../forge/behavior-name.ts';
import {behaviorModulePorts, isBehaviorModule} from '../../../forge/behavior-module.ts';
import {hostEventName, hostEvents} from '../logic-host.ts';
import {behaviorChanges} from '../logic-diff.ts';
import {behaviorInputLabel} from '../template-catalog.ts';
import {graphNodePosition, nodeHeight} from '../logic-card-geometry.ts';
import {modulePortId} from './behavior-commands.ts';
import {inputFacts, optionFacts, settingFacts, type FieldHolder} from './behavior-fields.ts';
import {enumMembersOf, portLiteralMembers, resolveGraphContract} from '../../../forge/graph-schema.ts';
import {nodeCopy, nodeDisplayContract, nodeNames, nodeParameterLabel, nodePortLabel} from '../../../forge/logic-node-copy.ts';
import {authoringLibrary, type AuthoringLibraryRole} from '../logic-library.ts';
import {cardEffectRestored, cardOptionBlock} from '../logic-card-option-rows.ts';
import {behaviorProblems} from '../logic-problems.tsx';

// What the page commands may read about the open behavior. Names are the ones the canvas shows; ids are exact. Nothing here changes the work.

const ok = <T>(value: T): CommandResult<T> => ({ok: true, value, warnings: []});
const miss = (message: string, path?: string): CommandResult<never> => ({ok: false, error: {code: 'NOT_FOUND', message, ...(path ? {path} : {})}});
const findLimit = 12;
const valueLimit = 120;

/** A value kept short enough to list: long text and nested resources are cut and say so. */
function brief(value: JsonValue | undefined): JsonValue | undefined {
    if (value === undefined) return undefined;
    const text = JSON.stringify(value);
    return text.length <= valueLimit ? value : text.slice(0, valueLimit) + '… (' + text.length + ' characters)';
}
const briefRecord = (values: Record<string, JsonValue> | undefined) =>
    Object.fromEntries(Object.entries(values ?? {}).map(([key, value]) => [key, brief(value)]));

const portRow = (port: GraphPort, capabilityId: string) => ({
    id: port.id,
    label: nodePortLabel(port, capabilityId),
    type: port.type,
    ...(port.optional || port.nullable ? {optional: true} : {})
});
const outputRow = (port: GraphPort, capabilityId: string) => ({
    ...portRow(port, capabilityId),
    ...(port.type === 'enum' && port.schema ? {members: portLiteralMembers(port)} : {}),
    ...(port.unit ? {unit: port.unit} : {}),
    ...(port.resourceKind ? {resourceKind: port.resourceKind} : {}),
    ...(port.entityKinds?.length ? {entityKinds: [...port.entityKinds]} : {}),
    ...(port.cardinality === 'many' ? {list: true} : {})
});

/** Cards the library offers for the words given. Every word must match; an empty query lists the everyday cards. */
export function findCards(document: GraphDocument, query: string, role: AuthoringLibraryRole | undefined, at: Page) {
    const words = query.toLocaleLowerCase().split(/\s+/).filter(Boolean);
    const entries = authoringLibrary(document, {search: words[0] ?? '', ...(role ? {category: role} : {})}).filter(
        entry => entry.status === 'exportable' && words.every(word => entry.searchText.includes(word))
    );
    const {total, offset, items} = page(entries, {limit: findLimit, ...at});
    return {total, offset, cards: items.map(entry => ({capability: entry.capability.id, name: entry.name, summary: entry.summary, role: entry.role}))};
}

/** One card in full: its ports, settings and options. A card already on the canvas also shows its values and wires. */
export function describeCard(document: GraphDocument, target: {capability?: string; node?: string}, level: MapProject | null): CommandResult<unknown> {
    const registry = graphDocumentRegistry(document);
    const placed = target.node ? document.graph.nodes.find(node => node.id === target.node) : undefined;
    if (target.node && !placed) return miss(`There is no card ${target.node}.`, 'node');
    const capability = registry.getCapability(placed?.capabilityId ?? target.capability ?? '');
    if (!capability?.graph) return miss(`There is no card ${target.capability ?? ''}. Search with behavior_findCards.`, 'capability');
    const meta = capability.graph,
        restores = (placed ? [placed.bindingId] : registry.listBindings(capability.id).map(row => row.id)).some(bindingId =>
            cardEffectRestored(document, {bindingId})
        ),
        block = cardOptionBlock(capability, placed, restores),
        options = placed && (placed.gate ?? placed.effect),
        holder: FieldHolder = {document, capabilityId: capability.id, level, ...(placed ? {node: placed} : {})};
    let contract: CapabilityGraphContract;
    try {
        const defaults = Object.fromEntries(
            meta.parameters
                .filter(row => row.type === 'enum' && row.role === 'structural' && row.required)
                .flatMap(row => {
                    const first = enumMembersOf(row)[0];
                    return first === undefined ? [] : [[row.id, first]];
                })
        );
        contract = placed ? resolvedDocumentContracts(document, registry).get(placed.id)! : resolveGraphContract(meta, defaults);
    } catch {
        contract = meta;
    }
    contract = nodeDisplayContract(capability.id, contract);
    const wiredInputs = new Map(
        document.graph.edges.filter(edge => edge.to.node === placed?.id).map(edge => [edge.to.port, edge.from.node + '.' + edge.from.port])
    );
    const wiredOutputs = document.graph.edges.filter(edge => edge.from.node === placed?.id);
    return ok({
        ...(placed ? {node: placed.id} : {}),
        capability: capability.id,
        name: placed ? nodeNames([placed], row => registry.getCapability(row), document.layout.nodeNames).get(placed.id)! : nodeCopy(capability).name,
        kind: capability.kind,
        inputs: contract.inputs.map(port => ({
            ...portRow(port, capability.id),
            ...inputFacts(holder, port, contract),
            ...(placed
                ? {
                      ...(wiredInputs.has(port.id) ? {wiredFrom: wiredInputs.get(port.id)} : {}),
                      ...(placed.inputs && Object.hasOwn(placed.inputs, port.id) ? {value: brief(placed.inputs[port.id])} : {})
                  }
                : {})
        })),
        outputs: contract.outputs.map(port => ({
            ...outputRow(port, capability.id),
            ...(placed && wiredOutputs.some(edge => edge.from.port === port.id)
                ? {wiredTo: wiredOutputs.filter(edge => edge.from.port === port.id).map(edge => edge.to.node + '.' + edge.to.port)}
                : {})
        })),
        settings: contract.parameters.map(parameter => ({
            id: parameter.id,
            label: nodeParameterLabel(capability.id, parameter.id),
            type: parameter.type,
            required: parameter.required,
            ...settingFacts(holder, parameter),
            ...(placed && Object.hasOwn(placed.parameters, parameter.id) ? {value: brief(placed.parameters[parameter.id])} : {})
        })),
        ...(block ? {options: optionFacts(holder, capability, block, restores)} : {}),
        ...(options ? {optionValues: briefRecord(options as Record<string, JsonValue>)} : {})
    });
}

const hostText = (document: GraphDocument) => {
    const host = document.layout.host,
        step = document.nativeHook;
    if (step) return `the ${step.stage} step of the item's own flow; its trigger is ${step.node}`;
    return host ? `attached to ${host.kind} ${host.ref}; its trigger is ${host.trigger}` : 'not tied to one object';
};
const wireText = (edge: GraphDocument['graph']['edges'][number]) => `${edge.from.node}.${edge.from.port} -> ${edge.to.node}.${edge.to.port}`;

/** What the editor's check finds, all of it, errors first as the check lists them. */
export function behaviorProblemRows(document: GraphDocument, level: MapProject | null) {
    // Where it is mounted is not a problem, and attached says it.
    const rows = behaviorProblems(document, level).filter(row => row.id !== 'compile:mount');
    return rows.map(row => ({
        id: row.id,
        severity: row.severity,
        message: row.message,
        ...(row.where ? {where: row.where} : {}),
        ...(row.target ? {card: row.target.node} : {}),
        // An item the card no longer has: behavior_removeStale takes it away.
        ...(row.stale ? {stale: true} : {})
    }));
}

/** The whole behavior: cards with what is set on them, wires, and what the editor's check says is wrong (the first 20; behavior_read with path problems has them all). */
export function readBehavior(document: GraphDocument, level: MapProject | null) {
    const registry = graphDocumentRegistry(document),
        names = nodeNames(document.graph.nodes, id => registry.getCapability(id), document.layout.nodeNames);
    const problems = behaviorProblemRows(document, level);
    return {
        name: behaviorDisplayName(document),
        attached: hostText(document),
        cards: document.graph.nodes.map(node => ({
            id: node.id,
            name: names.get(node.id),
            capability: node.capabilityId,
            kind: registry.getCapability(node.capabilityId)?.kind,
            ...(Object.keys(node.parameters).length ? {settings: briefRecord(node.parameters)} : {}),
            ...(node.inputs && Object.keys(node.inputs).length ? {values: briefRecord(node.inputs)} : {}),
            ...(node.gate || node.effect ? {options: briefRecord((node.gate ?? node.effect) as Record<string, JsonValue>)} : {})
        })),
        wires: document.graph.edges.map(wireText),
        ...(document.layout.groups?.length ? {frames: document.layout.groups.map(group => ({id: group.id, name: group.label, cards: [...group.nodes]}))} : {}),
        // One value may fill fields of several cards; behavior_setInput on any of them writes them all.
        ...(document.inputs?.length
            ? {
                  inputs: document.inputs.map(input => {
                      const value = behaviorInputTargetValue(document, input.targets[0]!);
                      return {
                          id: input.id,
                          name: behaviorInputLabel(input),
                          fields: input.targets.map(target => ({...target})),
                          ...(value === undefined ? {} : {value: brief(value)})
                      };
                  })
              }
            : {}),
        ...(document.layout.notes ? {notes: document.layout.notes} : {}),
        ...(isBehaviorModule(document)
            ? {modulePorts: behaviorModulePorts(document).map(row => ({port: modulePortId(row), side: row.side, name: row.name, label: row.label}))}
            : {}),
        problems: problems.slice(0, 20),
        ...(problems.length > 20 ? {moreProblems: problems.length - 20} : {})
    };
}

/** Where every card is on the canvas and how high it is, and the wires that are drawn with bends. */
export function layoutRows(document: GraphDocument) {
    const registry = graphDocumentRegistry(document);
    return {
        cards: document.graph.nodes.map((node, index) => ({
            id: node.id,
            ...graphNodePosition(document, node.id, index),
            height: nodeHeight(registry.getCapability(node.capabilityId), node)
        })),
        bends: document.graph.edges.flatMap(edge => {
            const points = document.layout.reroutes?.[graphEdgeKey(edge)];
            return points ? [{from: edge.from, to: edge.to, points}] : [];
        })
    };
}

/** The events a behavior attached to an object can start on (behavior_swapHost takes one), and the one it starts on now. */
export function hostEventRows(document: GraphDocument) {
    const host = document.layout.host;
    if (!host) return {attached: false, events: []};
    const registry = graphDocumentRegistry(document),
        trigger = document.graph.nodes.find(node => node.id === host.trigger);
    return {
        attached: true,
        current: {capability: trigger?.capabilityId ?? null, port: host.port ?? null},
        events: hostEvents(document).map(row => {
            const capability = registry.getCapability(row.capabilityId);
            return {capability: row.capabilityId, port: row.port, name: capability ? hostEventName(capability, host, row.port) : row.capabilityId};
        })
    };
}

/** Text of copied cards, as the canvas puts them on the clipboard: behavior_paste takes it in this or another behavior. */
export function copiedCards(document: GraphDocument, cards: readonly string[]): CommandResult<unknown> {
    const ids = [...new Set(cards)],
        missing = ids.find(id => !document.graph.nodes.some(node => node.id === id));
    if (missing) return miss(`There is no card ${missing}.`, 'cards');
    return ok({fragment: JSON.stringify(copyGraphNodes(document, ids))});
}

/** What a module body changed since the workshop opened it, numbered as behavior_revertModuleChange takes them. */
export function moduleChangeRows(document: GraphDocument, baseline: GraphDocument | null): CommandResult<unknown> {
    if (!isBehaviorModule(document) || !baseline) return miss('Only a module opened in the behavior workshop counts its changes.');
    return ok({changes: behaviorChanges(baseline, document).map((change, index) => ({change: index, ...change}))});
}

/** The short account that starts every turn: what is open, what is selected, the cards and wires, how many problems. */
export function summaryOf(document: GraphDocument, selected: readonly string[], level: MapProject | null, limit = 3000): string {
    const registry = graphDocumentRegistry(document),
        names = nodeNames(document.graph.nodes, id => registry.getCapability(id), document.layout.nodeNames);
    const head = [
        `Behavior "${behaviorDisplayName(document)}", ${hostText(document)}.`,
        selected.length ? `Selected: ${selected.map(id => `${id} "${names.get(id) ?? id}"`).join(', ')}.` : 'Nothing is selected.'
    ];
    const cards = document.graph.nodes.map(node => `- ${node.id} "${names.get(node.id)}" (${node.capabilityId})`);
    const wires = document.graph.edges.map(edge => '- ' + wireText(edge));
    const lines = [...head, `Cards (${cards.length}):`];
    let used = lines.join('\n').length;
    const room = (rows: string[], more: string) => {
        for (const [index, row] of rows.entries()) {
            if (used + row.length > limit) {
                lines.push(`- ${rows.length - index} more: ${more}`);
                return;
            }
            lines.push(row);
            used += row.length + 1;
        }
    };
    room(cards, 'read the behavior');
    lines.push(`Wires (${wires.length}):`);
    room(wires, 'read the behavior');
    const problems = behaviorProblems(document, level).filter(row => row.severity !== 'info');
    lines.push(problems.length ? `The check finds ${problems.length} problems; read the behavior for them.` : 'The check finds no problems.');
    return `[Open work]\n${lines.join('\n')}\n\n[Request]`;
}
