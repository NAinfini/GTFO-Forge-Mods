import {z} from 'zod';
import {CommandFailure, createCommandRegistry, type AnyPageCommand, type ParamSchema} from '../../../forge/lib/page-commands.ts';
import type {ForgeGraphEdge, GraphCost, GraphCostItem, GraphParameter, GraphPort, JsonValue} from '../../../forge/contracts.ts';
import type {ResourceReference} from '../../../forge/resource-contracts.ts';
import {
    behaviorNameLimit,
    blankGraphDocument,
    connectGraphNodes,
    copyGraphNodes,
    exposeBehaviorInput,
    renameBehaviorInput,
    graphBindingRefusal,
    graphDocumentRegistry,
    graphEdgeKey,
    graphRerouteBudget,
    groupGraphNodes,
    parseGraphDocument,
    pasteGraphNodes,
    removeBehaviorInputTarget,
    removeDanglingGraphEdges,
    removeGraphNodesAndDanglingEdges,
    removeStaleGraphItem,
    renameGraphNode,
    replaceGraphNodeInput,
    resolvedDocumentContracts,
    setGraphNodeCost,
    setGraphNodeInput,
    setGraphNodeOption,
    setGraphNodeParameter,
    setGraphNodePromotion,
    readGraphDocument,
    type GraphDocument,
    type GraphPosition
} from '../../../forge/graph-document.ts';
import {nodeCopy, nodeDisplayContract, nodeNames, nodePortLabel} from '../../../forge/logic-node-copy.ts';
import {
    isTextResource,
    playerTextField,
    readTextResource,
    singleTextResource,
    textLanguageOf,
    textLanguages,
    type TextLanguage
} from '../../../forge/text-resource.ts';
import {getLanguage, t as getText} from '../../../shared/i18n/i18n.ts';
import {editorTickRate, isTickUnit, tickBelowMinimum} from '../../../forge/tick-time.ts';
import {costMaximumItems} from '../../../forge/card-options.ts';
import {graphEffectFields, graphGateFields} from '../../../forge/contracts.ts';
import {parseMapObjectReference} from '../../../forge/map-object-address.ts';
import type {MapProject} from '../../../forge/map/map-types.ts';
import type {CustomSound} from '../../../forge/custom-sound.ts';
import {
    behaviorModulePorts,
    createBehaviorModule,
    foldBehaviorModule,
    isBehaviorModule,
    readBehaviorModule,
    renameBehaviorModulePorts,
    selectionModulePorts,
    withClipboardModules,
    type BehaviorModuleDefinition
} from '../../../forge/behavior-module.ts';
import {compactGraphLayout} from '../logic-arrange.ts';
import {cardEffectRestored, cardOptionBlock} from '../logic-card-option-rows.ts';
import {clampPoint, nodeHeight, nodeWidth, graphNodePosition, placeRepairCards} from '../logic-card-geometry.ts';
import {authoringLibrary} from '../logic-library.ts';
import {
    candidateWire,
    documentExecutionPorts,
    freeSpot,
    insertCard,
    insertionWire,
    narrowingSourceId,
    placeCard,
    wireRepairSearch,
    type HeldWire,
    type PlacedWire,
    type WireRefusal,
    type WireRepair
} from '../logic-wiring.ts';
import {hostEvents, swapHostEvent} from '../logic-host.ts';
import {selectLogicCustomSound, selectLogicGameSound} from '../logic-sound-source.ts';
import {savedLevels, selectVanillaTrigger, vanillaTriggerKind} from '../logic-vanilla-world-objects.ts';
import {objectiveExtraTimeTarget, useGlobalObjectiveTarget as applyGlobalObjectiveTarget} from '../logic-objective-choices.ts';
import {loadResourceKind} from '../resource-data.ts';
import {saveBehaviorModule} from '../behavior-module-store.ts';
import {behaviorChanges, revertBehaviorChange} from '../logic-diff.ts';
import {behaviorProblems} from '../logic-problems.tsx';
import type {BehaviorDraft, BehaviorEnv} from './behavior-command-context.ts';
import {optionBounds, optionBoundText} from './behavior-fields.ts';
import {deepCopyForgeJson, errorMessage} from '../../../forge/json.ts';
import {enumMembersOf, portCardinality, portLiteralMembers} from '../../../forge/graph-schema.ts';
import {enemyFamilyMisfit} from '../../../forge/map/map-native-resource-references.ts';

// The behavior workshop's page commands (contract X6): the one definition of every edit the canvas, the inspector and the page commands make
// to a behavior. A command takes card ids, port ids and text, never a canvas position; where a card lands is decided here.

const wireGap = 64;
/** The document counts times in ticks; the model is told the rate so it writes the ticks a time in seconds comes to. */
const ticksPerSecond = editorTickRate;
const refusalText: Record<WireRefusal, string> = {
    type: 'the value types do not match',
    kind: 'the kinds of object do not match',
    address: 'the link needs a map object picked in the editor first',
    missing: 'the value may be missing; check it first with a "when present" card',
    trigger: "the value belongs to another trigger's run and cannot be read here",
    typeFirst: 'the card needs its value type chosen first'
};

type Ref = {node: string; port?: string};
type Side = 'inputs' | 'outputs';
const portRef = {node: z.string().describe('Card id'), port: z.string().describe('Port id of that card')};
const optionalPortRef = (description: string) =>
    z
        .strictObject({node: z.string().describe('Card id'), port: z.string().describe('Port id; leave out to take the first port that fits').optional()})
        .describe(description)
        .optional();

/** A command with the error it met kept for the canvas, which words its own refusals from the original. */
function behaviorCommand<Args>(spec: {
    id: string;
    summary: string;
    params: ParamSchema;
    example: Record<string, unknown>;
    prepare?: (draft: BehaviorDraft, args: Args, env: BehaviorEnv) => Promise<unknown>; // eslint-disable-next-line @typescript-eslint/no-explicit-any
    run: (draft: BehaviorDraft, args: Args, env: BehaviorEnv, prepared: any) => unknown;
}): AnyPageCommand<BehaviorDraft, BehaviorEnv> {
    return {
        id: spec.id,
        workshop: 'behavior',
        summary: spec.summary,
        params: spec.params,
        example: spec.example,
        ...(spec.prepare
            ? {
                  async prepare(args: unknown, env: BehaviorEnv, draft: BehaviorDraft) {
                      try {
                          return await spec.prepare!(draft, args as Args, env);
                      } catch (error) {
                          env.raised ??= error;
                          throw error;
                      }
                  }
              }
            : {}),
        run(draft, args, env, prepared) {
            try {
                return spec.run(draft, args as Args, env, prepared);
            } catch (error) {
                env.raised ??= error;
                throw error;
            }
        }
    };
}

const cardOf = (document: GraphDocument, id: string, path: string) => {
    const node = document.graph.nodes.find(row => row.id === id);
    if (!node) throw new CommandFailure('NOT_FOUND', `There is no card ${id}. Read the behavior for the card ids.`, path);
    return node;
};
const displayPorts = (document: GraphDocument, contracts: ReturnType<typeof resolvedDocumentContracts>, id: string, side: Side): readonly GraphPort[] => {
    const node = document.graph.nodes.find(row => row.id === id),
        contract = node && contracts.get(id);
    return node && contract ? nodeDisplayContract(node.capabilityId, contract)[side] : [];
};
function portOf(document: GraphDocument, contracts: ReturnType<typeof resolvedDocumentContracts>, ref: Ref, side: Side, path: string): GraphPort {
    cardOf(document, ref.node, path + '.node');
    const ports = displayPorts(document, contracts, ref.node, side),
        port = ports.find(row => row.id === ref.port);
    if (!port)
        throw new CommandFailure(
            'NOT_FOUND',
            `Card ${ref.node} has no ${side === 'inputs' ? 'input' : 'output'} ${ref.port}. It has: ${ports.map(row => row.id).join(', ') || 'none'}.`,
            path + '.port'
        );
    return port;
}

/** Text from the model or the canvas to a JSON value. JSON text is read as JSON; text that is not JSON is the text itself. A port or field that
 *  holds words keeps a bare number or flag as the words they were typed as. */
export function literalValue(text: string, textual: boolean, vector = false): JsonValue {
    let parsed: JsonValue;
    try {
        parsed = JSON.parse(text) as JsonValue;
    } catch {
        if (vector && /^\s*-?[\d.]+(\s*,\s*-?[\d.]+){2}\s*$/.test(text)) return text.split(',').map(Number);
        return text;
    }
    return textual && (typeof parsed === 'number' || typeof parsed === 'boolean' || parsed === null) ? text : parsed;
}
const textualType = (type: string) => type === 'string' || type === 'enum';

/** Where a new card lands: one step along the wire from the card it joins, else under the cards already there; clear of every card. */
function cardSpot(
    document: GraphDocument,
    contracts: ReturnType<typeof resolvedDocumentContracts>,
    held: {node: string; side: Side} | undefined,
    height: number
) {
    const registry = graphDocumentRegistry(document);
    const rows = document.graph.nodes.map((node, index) => {
        const capability = registry.getCapability(node.capabilityId),
            contract = contracts.get(node.id);
        const meta = capability && contract && capability.graph ? {...capability, graph: nodeDisplayContract(node.capabilityId, contract)} : capability;
        return {id: node.id, position: graphNodePosition(document, node.id, index), height: nodeHeight(meta, node)};
    });
    const anchor = held && rows.find(row => row.id === held.node);
    const at = anchor
        ? {x: anchor.position.x + (held.side === 'outputs' ? nodeWidth + wireGap : -(nodeWidth + wireGap)), y: anchor.position.y}
        : rows.length
          ? {x: Math.min(...rows.map(row => row.position.x)), y: Math.max(...rows.map(row => row.position.y + row.height)) + wireGap / 2}
          : {x: 40, y: 40};
    return freeSpot(rows, at, height, nodeWidth);
}
const summarizePorts = (ports: readonly GraphPort[]) => ports.map(port => ({id: port.id, type: port.type}));
/** A library card this behavior may place, as the canvas's library offers it. */
function usableCard(document: GraphDocument, capability: string) {
    const entry = authoringLibrary(document).find(row => row.capability.id === capability);
    if (!entry) throw new CommandFailure('NOT_FOUND', `There is no card ${capability} that fits this behavior. Search with behavior_findCards.`, 'capability');
    if (entry.status !== 'exportable') throw new CommandFailure('INVALID', entry.reason || 'This card cannot be used yet.', 'capability');
    return entry;
}
/** A typed time below the field's declared minimum is refused with the bound, never raised to it. */
function tickBound(port: {unit?: string; minimum?: number}, value: JsonValue | undefined, path: string) {
    const reason = isTickUnit(port.unit) && typeof value === 'number' ? tickBelowMinimum(value, port.minimum) : null;
    if (reason) throw new CommandFailure('INVALID', reason + '. Nothing was changed.', path);
}

/** A value outside the listed members is refused with the members. */
function memberOf(field: GraphPort | GraphParameter, members: readonly string[], value: JsonValue | undefined) {
    if (typeof value === 'string' && members.length && !members.includes(value))
        throw new CommandFailure('BAD_ARGS', `${field.id} takes one of ${members.join(', ')}`, 'value');
}

const addCard = behaviorCommand<{capability: string; after?: Ref; feeds?: Ref; name?: string}>({
    id: 'behavior.addCard',
    summary:
        "Add a card and, when after or feeds is given, wire it in the same step. after: the new card continues from that card's output. feeds: the new card supplies that card's input (for example a target card for an action). With neither, the card is added unwired. Cards are found with behavior_findCards; the result lists the new card's ports.",
    params: z.strictObject({
        capability: z.string().describe('Card id from behavior_findCards'),
        after: optionalPortRef("Continue from this card's output"),
        feeds: optionalPortRef("Supply this card's input"),
        name: z.string().describe('A name for the card on the canvas').optional()
    }),
    example: {capability: 'forge.trigger.combat.shot_resolved'},
    run(draft, {capability, after, feeds, name}, env) {
        if (after && feeds) throw new CommandFailure('BAD_ARGS', 'Give after or feeds, not both', 'feeds');
        const document = draft.document,
            entry = usableCard(document, capability);
        const contracts = resolvedDocumentContracts(document),
            execution = documentExecutionPorts(document, contracts);
        const ref = after ?? feeds,
            side: Side = after ? 'outputs' : 'inputs',
            path = after ? 'after' : 'feeds';
        let wire: PlacedWire | undefined,
            wired: {from: {node: string; port: string}; to: {node: string; port: string}} | null = null;
        if (ref) {
            cardOf(document, ref.node, path + '.node');
            const ports = ref.port
                ? [portOf(document, contracts, {node: ref.node, port: ref.port}, side, path)]
                : displayPorts(document, contracts, ref.node, side);
            let refusal: WireRefusal | null = null;
            for (const port of ports) {
                const held: HeldWire = {node: ref.node, port, side},
                    match = candidateWire(entry.capability, held, document.graph, execution, 'Node_candidate');
                if ('refusal' in match) {
                    refusal = match.refusal;
                    continue;
                }
                wire = {
                    end: {node: ref.node, port: port.id, side},
                    port: match.port,
                    parameters: match.parameters,
                    ...(match.existingNode ? {existingNode: match.existingNode} : {})
                };
                break;
            }
            if (!wire)
                throw new CommandFailure(
                    'INVALID',
                    `${entry.name} cannot go ${after ? 'after' : 'into'} ${ref.node}${ref.port ? '.' + ref.port : ''}: ${refusalText[refusal ?? 'type']}.`,
                    path
                );
        }
        const id = wire?.existingNode ?? env.newId();
        const position = cardSpot(document, contracts, ref ? {node: ref.node, side} : undefined, nodeHeight(entry.capability));
        let next = placeCard(document, capability, entry.bindingId, id, position, wire);
        if (name?.trim() && !wire?.existingNode) next = renameGraphNode(next, id, name);
        if (wire)
            wired =
                side === 'outputs'
                    ? {from: {node: wire.end.node, port: wire.end.port}, to: {node: id, port: wire.port}}
                    : {from: {node: id, port: wire.port}, to: {node: wire.end.node, port: wire.end.port}};
        draft.document = next;
        const placed = resolvedDocumentContracts(next).get(id);
        const shown = placed ? nodeDisplayContract(capability, placed) : undefined;
        return {
            node: id,
            name: nodeNames([next.graph.nodes.find(row => row.id === id)!], row => graphDocumentRegistry(next).getCapability(row), next.layout.nodeNames).get(
                id
            ),
            ...(wire?.existingNode ? {reused: true} : {}),
            wired,
            inputs: summarizePorts(shown?.inputs ?? []),
            outputs: summarizePorts(shown?.outputs ?? [])
        };
    }
});

const connect = behaviorCommand<{from: Ref & {port: string}; to: Ref & {port: string}}>({
    id: 'behavior.connect',
    summary:
        "Wire an output of one card to an input of another. An input that already has a wire takes the new one instead. The check is the editor's own: a wire that cannot be made is refused with the reason.",
    params: z.strictObject({from: z.strictObject(portRef).describe('The output to wire from'), to: z.strictObject(portRef).describe('The input to wire to')}),
    example: {from: {node: 'Node_a', port: 'next'}, to: {node: 'Node_b', port: 'in'}},
    run(draft, {from, to}, env) {
        const document = draft.document,
            contracts = resolvedDocumentContracts(document);
        portOf(document, contracts, from, 'outputs', 'from');
        portOf(document, contracts, to, 'inputs', 'to');
        const edge: ForgeGraphEdge = {from: {node: from.node, port: from.port}, to: {node: to.node, port: to.port}};
        const occupied = document.graph.edges.find(row => row.to.node === to.node && row.to.port === to.port);
        // The canvas words a refusal from the original error; the caller gets it with the ids it named.
        try {
            draft.document = occupied ? replaceGraphNodeInput(document, occupied, edge) : connectGraphNodes(document, edge);
        } catch (error) {
            env.raised = error;
            throw new CommandFailure(
                'INVALID',
                `${from.node}.${from.port} cannot feed ${to.node}.${to.port}: ${errorMessage(error)}. behavior_repairs with the same from and to lists the cards that can go between.`,
                'to'
            );
        }
        return {from: edge.from, to: edge.to, replaced: occupied ? occupied.from : null};
    }
});

const disconnect = behaviorCommand<{from: Ref & {port: string}; to: Ref & {port: string}}>({
    id: 'behavior.disconnect',
    summary: 'Remove the wire between an output and an input.',
    params: z.strictObject({
        from: z.strictObject(portRef).describe('The output the wire starts at'),
        to: z.strictObject(portRef).describe('The input the wire ends at')
    }),
    example: {from: {node: 'Node_a', port: 'next'}, to: {node: 'Node_b', port: 'in'}},
    run(draft, {from, to}) {
        const document = draft.document,
            gone = (edge: ForgeGraphEdge) =>
                edge.from.node === from.node && edge.from.port === from.port && edge.to.node === to.node && edge.to.port === to.port;
        if (!document.graph.edges.some(gone))
            throw new CommandFailure('NOT_FOUND', `There is no wire from ${from.node}.${from.port} to ${to.node}.${to.port}.`, 'from');
        const result = removeDanglingGraphEdges(
            {...document, graph: {...document.graph, edges: document.graph.edges.filter(edge => !gone(edge))}},
            undefined,
            document
        );
        draft.document = result.document;
        return {from, to, removedWires: result.removed};
    }
});

const setInput = behaviorCommand<{node: string; input: string; value?: string; language?: TextLanguage}>({
    id: 'behavior.setInput',
    summary: `Type a value into a free input of a card. The value is JSON text: 5, true, "words", [1,0,0]; words and enum members may be given bare; behavior_card says for each input how its value is written (write), what it can be (members, choices, min, max) and which read lists the values (valuesFrom). A resource is {"id":"…","revision":"…"} from behavior_resources; a list input takes an array of such values. An input exposed as a value of the behavior writes every field of that value. An input whose unit is tick counts ticks, ${ticksPerSecond} per second; a time below the input's minimum is refused with the minimum. Leave value out to clear it. An input that has a wire cannot take a value. Words shown to players are kept per language: with language, the words go into that language and the other languages already written stay; without it they replace the text in the editor's language.`,
    params: z.strictObject({
        node: z.string().describe('Card id'),
        input: z.string().describe('Input port id'),
        value: z.string().describe('JSON text of the value, written as behavior_card says for this input; leave out to clear').optional(),
        language: z.enum(textLanguages).describe('For words shown to players: the language these words are in').optional()
    }),
    example: {node: 'Node_a', input: 'amount', value: '25'},
    run(draft, {node, input, value, language}, env) {
        const document = draft.document,
            contracts = resolvedDocumentContracts(document);
        const port = portOf(document, contracts, {node, port: input}, 'inputs', 'input'),
            card = cardOf(document, node, 'node');
        let parsed = value === undefined ? undefined : literalValue(value, textualType(port.type), port.type === 'vector3');
        const playerText = playerTextField(card.capabilityId, input);
        if (language && !playerText)
            throw new CommandFailure('BAD_ARGS', `${node}.${input} does not hold words shown to players; leave language out.`, 'language');
        // Words shown to players are stored as a text resource: in the language named, beside the languages already written, or alone in the
        // language the editor is in.
        if (typeof parsed === 'string' && playerText) {
            const current = card.inputs?.[input];
            parsed = (language && isTextResource(current)
                ? {...readTextResource(current), texts: {...readTextResource(current).texts, [language]: parsed}}
                : singleTextResource(parsed, language ?? textLanguageOf(getLanguage()))) as unknown as JsonValue;
        }
        tickBound(port, parsed, 'value');
        memberOf(port, port.type === 'enum' && port.schema ? portLiteralMembers(port) : [], parsed);
        // The export's own rule: a whole kind of enemy only goes into a field that holds a list.
        const misfit = port.resourceKind === 'enemy' ? enemyFamilyMisfit(parsed, portCardinality(port) === 'many') : null;
        if (misfit) throw new CommandFailure('INVALID', misfit, 'value');
        try {
            draft.document = setGraphNodeInput(document, node, input, parsed);
        } catch (error) {
            env.raised = error;
            throw new CommandFailure('BAD_ARGS', `${errorMessage(error)}. behavior_card says how ${input} is written.`, 'value');
        }
        return {node, input, value: parsed === undefined ? null : parsed};
    }
});

const setParameter = behaviorCommand<{node: string; parameter: string; value?: string}>({
    id: 'behavior.setParameter',
    summary: `Set a setting of a card (a parameter listed by behavior_card). The value is JSON text: 5, true, "words", [1,0,0]; words, enum members and ids may be given bare; behavior_card says for each setting what it takes and which read lists the values (a resource setting takes the id alone). A setting whose unit is tick counts ticks, ${ticksPerSecond} per second. Leave value out to clear it. A setting that changes the card\'s ports also removes the wires that no longer fit and the values typed into inputs it took away; both are listed in the result.`,
    params: z.strictObject({
        node: z.string().describe('Card id'),
        parameter: z.string().describe('Parameter id'),
        value: z.string().describe('JSON text of the value; leave out to clear').optional()
    }),
    example: {node: 'Node_a', parameter: 'operator', value: 'eq'},
    run(draft, {node, parameter, value}) {
        const document = draft.document,
            card = cardOf(document, node, 'node');
        const field = graphDocumentRegistry(document)
            .getCapability(card.capabilityId)
            ?.graph?.parameters.find(row => row.id === parameter);
        if (!field) throw new CommandFailure('NOT_FOUND', `Card ${node} has no setting ${parameter}.`, 'parameter');
        // A resource and a map object are named by text, also when the id is a number.
        const parsed =
            value === undefined
                ? undefined
                : literalValue(value, textualType(field.type) || ['resource', 'object-address'].includes(field.type), field.type === 'vector3');
        tickBound(field, parsed, 'value');
        memberOf(field, field.type === 'enum' ? enumMembersOf(field) : [], parsed);
        const result = setGraphNodeParameter(document, node, parameter, parsed);
        draft.document = result.document;
        return {node, parameter, value: parsed === undefined ? null : parsed, removedWires: result.removed, removedValues: result.dropped};
    }
});

const setOption = behaviorCommand<{node: string; option: string; value?: string}>({
    id: 'behavior.setOption',
    summary: `Set an option of a trigger card (how often it fires: probability, once, cooldown, debounce, max_count, skip_count, …) or of an action card that keeps running (how long and how often it acts: duration, interval, cancel, …); behavior_card lists the options of a card with their type, range, members and what each needs. probability is a share above 0 up to 1, not percent; skip_count 2 means from the 3rd time on; source is a JSON array of map objects from behavior_objects (field source) or "group:<name>"; end_on is a JSON array of trigger card ids. cooldown, debounce, reset_delay, duration and interval count ticks, ${ticksPerSecond} per second. The value is JSON text. Leave value out to clear it.`,
    params: z.strictObject({
        node: z.string().describe('Card id'),
        option: z.string().describe('Option id from behavior_card'),
        value: z.string().describe('JSON text of the value; leave out to clear').optional()
    }),
    example: {node: 'Node_a', option: 'max_count', value: '3'},
    run(draft, {node, option, value}) {
        const document = draft.document,
            card = cardOf(document, node, 'node');
        // The inspector's own rule for which options a card shows: a trigger's gate, or the effect of an action that makes a lasting effect.
        const block = cardOptionBlock(graphDocumentRegistry(document).getCapability(card.capabilityId), card, cardEffectRestored(document, card));
        if (!block) throw new CommandFailure('INVALID', `Card ${node} has no options; only trigger cards and actions with a lasting effect do.`, 'node');
        if (!(block === 'gate' ? graphGateFields : graphEffectFields).some(field => field === option))
            throw new CommandFailure('NOT_FOUND', `Card ${node} has no option ${option}. behavior_card lists them.`, 'option');
        const parsed = value === undefined ? undefined : literalValue(value, false),
            bound = optionBounds[option];
        if (
            typeof parsed === 'number' &&
            bound &&
            (parsed < (bound.min ?? -Infinity) || parsed <= (bound.above ?? -Infinity) || parsed > (bound.max ?? Infinity))
        )
            throw new CommandFailure('BAD_ARGS', `${option} must be ${optionBoundText(bound)}`, 'value');
        draft.document = setGraphNodeOption(document, node, block, option, parsed);
        return {node, option, value: parsed === undefined ? null : parsed};
    }
});

const removeCards = behaviorCommand<{cards: string[]}>({
    id: 'behavior.removeCards',
    summary:
        'Delete cards. Their wires go with them, and are listed in the result. The trigger an attached behavior starts on (attached in behavior_read names it) cannot be deleted: leave it out of cards, and change its event with behavior_swapHost.',
    params: z.strictObject({cards: z.array(z.string().describe('Card id')).min(1).describe('Card ids')}),
    example: {cards: ['Node_a']},
    run(draft, {cards}) {
        const document = draft.document,
            ids = [...new Set(cards)];
        for (const id of ids) cardOf(document, id, 'cards');
        const step = document.nativeHook;
        if (step && ids.includes(step.node))
            throw new CommandFailure('INVALID', `Card ${step.node} is the step of the item's own flow and cannot be deleted. Leave it out of cards.`, 'cards');
        const host = document.layout.host;
        if (host && ids.includes(host.trigger))
            throw new CommandFailure(
                'INVALID',
                `Card ${host.trigger} is the trigger this behavior is attached to and cannot be deleted. Leave it out of cards; behavior_swapHost changes its event.`,
                'cards'
            );
        const result = removeGraphNodesAndDanglingEdges(document, ids);
        draft.document = result.document;
        return {removed: ids, removedWires: result.removed};
    }
});

const renameCard = behaviorCommand<{node: string; name: string}>({
    id: 'behavior.renameCard',
    summary: "Give a card a name shown on the canvas. An empty name goes back to the card's own name.",
    params: z.strictObject({node: z.string().describe('Card id'), name: z.string().describe('The name')}),
    example: {node: 'Node_a', name: 'Open the door'},
    run(draft, {node, name}) {
        draft.document = renameGraphNode(draft.document, node, name);
        return {node, name: name.trim()};
    }
});

const arrange = behaviorCommand<Record<string, never>>({
    id: 'behavior.arrange',
    summary: 'Lay the cards out in order from the trigger, in columns. Bend points drawn on wires are dropped.',
    params: z.strictObject({}),
    example: {},
    prepare: draft => compactGraphLayout(draft.document),
    run(draft, _args, _env, layout: Record<string, GraphPosition>) {
        const document = draft.document;
        if (!document.graph.nodes.length) throw new CommandFailure('INVALID', 'There are no cards to arrange.');
        const next = deepCopyForgeJson(document);
        next.layout.nodes = {...next.layout.nodes, ...layout};
        delete next.layout.reroutes;
        draft.document = removeDanglingGraphEdges(next).document;
        return {cards: document.graph.nodes.length};
    }
});

const renameBehavior = behaviorCommand<{name: string}>({
    id: 'behavior.rename',
    summary: `Give the whole behavior a new name (at most ${behaviorNameLimit} characters, the behavior file's own limit). An empty name goes back to the behavior's own default name.`,
    params: z.strictObject({name: z.string().describe('The name')}),
    example: {name: 'Open the vault'},
    run(draft, {name}) {
        if (name.trim().length > behaviorNameLimit) throw new CommandFailure('BAD_ARGS', `name has at most ${behaviorNameLimit} characters`, 'name');
        draft.document = {...draft.document, name: name.trim()};
        return {name: name.trim()};
    }
});

const replaceDocument = behaviorCommand<{document: Record<string, unknown>}>({
    id: 'behavior.replaceDocument',
    summary:
        "Replace the whole behavior with an edited copy of itself (the canvas and the inspector header write this way). The copy is checked as an opened behavior file is, and keeps the behavior's id.",
    params: z.strictObject({document: z.record(z.string(), z.unknown()).describe('The whole behavior, as forge.export returns it')}),
    example: {document: {}},
    run(draft, {document}) {
        const next = readGraphDocument(document);
        if (next.id !== draft.document.id) throw new CommandFailure('BAD_ARGS', 'document must keep the behavior id ' + draft.document.id, 'document.id');
        draft.document = next;
        return null;
    }
});

const setNotes = behaviorCommand<{notes: string}>({
    id: 'behavior.setNotes',
    summary: 'Replace the notes written on the behavior (free text for the player, not run by the game). An empty text clears them.',
    params: z.strictObject({notes: z.string().describe('The notes')}),
    example: {notes: 'Opens when both terminals are hacked.'},
    run(draft, {notes}) {
        const next = deepCopyForgeJson(draft.document);
        next.layout.notes = notes;
        draft.document = next;
        return {length: notes.length};
    }
});

const duplicateCards = behaviorCommand<{cards: string[]}>({
    id: 'behavior.duplicateCards',
    summary:
        'Copy cards with the wires between them. The copies land beside the originals and are not wired to the rest; the result lists the new card ids in the order of the originals.',
    params: z.strictObject({cards: z.array(z.string().describe('Card id')).min(1).describe('Card ids')}),
    example: {cards: ['Node_a']},
    run(draft, {cards}, env) {
        const document = draft.document,
            ids = [...new Set(cards)];
        for (const id of ids) cardOf(document, id, 'cards');
        const result = pasteGraphNodes(document, copyGraphNodes(document, ids), env.newId);
        draft.document = result.document;
        return {cards: result.nodes};
    }
});

const groupCards = behaviorCommand<{cards: string[]; name: string}>({
    id: 'behavior.groupCards',
    summary:
        'Draw a named frame around cards on the canvas to keep them together. A card is in one frame at a time; framing it again moves it to the new frame.',
    params: z.strictObject({cards: z.array(z.string().describe('Card id')).min(1).describe('Card ids'), name: z.string().describe("The frame's name")}),
    example: {cards: ['Node_a', 'Node_b'], name: 'Door logic'},
    run(draft, {cards, name}, env) {
        const document = draft.document,
            ids = [...new Set(cards)];
        for (const id of ids) cardOf(document, id, 'cards');
        const group = env.newId();
        draft.document = groupGraphNodes(document, ids, group, name);
        return {group, cards: ids.length};
    }
});

const fieldKinds = ['input', 'parameter', 'gate'] as const;
const fieldParams = {
    node: z.string().describe('Card id'),
    kind: z.enum(fieldKinds).describe('input = a free input port, parameter = a setting, gate = an option of a trigger'),
    name: z.string().describe('The port, setting or option id')
};
const exposeInput = behaviorCommand<{node: string; kind: (typeof fieldKinds)[number]; name: string; label?: string; input?: string}>({
    id: 'behavior.exposeInput',
    summary:
        "Make a field of a card (a free input, a setting or a trigger option) a value the behavior asks for where it is used, so each place that uses the behavior can set it. label names it for the person who uses the behavior; when the field is already exposed, label renames it. The field's current value becomes the default. With input, the field joins that exposed value instead of making a new one, so one value fills both; the types must match and the field takes the value's present setting.",
    params: z.strictObject({
        ...fieldParams,
        label: z.string().describe('The name shown where the behavior is used').optional(),
        input: z.string().describe('Id of an exposed value (inputs in behavior_read) this field joins').optional()
    }),
    example: {node: 'Node_a', kind: 'input', name: 'amount', label: 'Damage'},
    run(draft, {node, kind, name, label, input}) {
        const document = draft.document;
        cardOf(document, node, 'node');
        const target = {node, kind, name},
            same = (item: {node: string; kind: string; name: string}) => item.node === node && item.kind === kind && item.name === name;
        const existing = document.inputs?.find(row => row.targets.some(same));
        if (input !== undefined) {
            const joined = document.inputs?.find(row => row.id === input);
            if (!joined) throw new CommandFailure('NOT_FOUND', `There is no exposed value ${input}. inputs in behavior_read lists them.`, 'input');
            if (label !== undefined)
                throw new CommandFailure('BAD_ARGS', 'Give input or label, not both: the field takes the name of the value it joins', 'label');
        }
        if (existing) {
            if (input !== undefined) throw new CommandFailure('INVALID', 'That field is already exposed; behavior_unexposeInput takes it out first', 'name');
            if (label === undefined) throw new CommandFailure('INVALID', 'That field is already exposed; give label to rename it', 'label');
            const text = label.trim();
            if (!text) throw new CommandFailure('BAD_ARGS', 'label is empty', 'label');
            draft.document = renameBehaviorInput(document, existing.id, text);
            return {input: existing.id};
        }
        try {
            draft.document = exposeBehaviorInput(document, target, input, label?.trim() || undefined);
        } catch (error) {
            throw new CommandFailure('INVALID', errorMessage(error), 'name');
        }
        return {input: draft.document.inputs?.find(row => row.targets.some(same))?.id ?? null};
    }
});

const unexposeInput = behaviorCommand<{node: string; kind: (typeof fieldKinds)[number]; name: string}>({
    id: 'behavior.unexposeInput',
    summary: 'Stop asking for a field of a card where the behavior is used: the field is an ordinary card field again.',
    params: z.strictObject(fieldParams),
    example: {node: 'Node_a', kind: 'input', name: 'amount'},
    run(draft, {node, kind, name}) {
        const document = draft.document;
        cardOf(document, node, 'node');
        if (!document.inputs?.some(row => row.targets.some(item => item.node === node && item.kind === kind && item.name === name)))
            throw new CommandFailure('NOT_FOUND', 'That field is not exposed', 'name');
        draft.document = removeBehaviorInputTarget(document, {node, kind, name});
        return {node, name};
    }
});

const promoteParameter = behaviorCommand<{node: string; parameter: string; promoted: boolean}>({
    id: 'behavior.promoteParameter',
    summary:
        'Turn a setting of a card into an input port (promoted = true) so another card can supply it by a wire, or back into a plain setting (promoted = false). A setting that is exposed as a behavior input must be unexposed first.',
    params: z.strictObject({
        node: z.string().describe('Card id'),
        parameter: z.string().describe('Setting id from behavior_card'),
        promoted: z.boolean().describe('true = a port, false = a setting')
    }),
    example: {node: 'Node_a', parameter: 'amount', promoted: true},
    run(draft, {node, parameter, promoted}) {
        const document = draft.document,
            card = cardOf(document, node, 'node');
        if (
            !graphDocumentRegistry(document)
                .getCapability(card.capabilityId)
                ?.graph?.parameters.some(row => row.id === parameter)
        )
            throw new CommandFailure('NOT_FOUND', 'Card ' + node + ' has no setting ' + parameter + '.', 'parameter');
        try {
            draft.document = setGraphNodePromotion(document, node, parameter, promoted);
        } catch (error) {
            throw new CommandFailure('INVALID', errorMessage(error), 'parameter');
        }
        return {node, parameter, promoted};
    }
});
const groupOf = (document: GraphDocument, id: string) => {
    const group = document.layout.groups?.find(row => row.id === id);
    if (!group) throw new CommandFailure('NOT_FOUND', `There is no frame ${id}. behavior_read lists the frames.`, 'group');
    return group;
};
const ungroup = behaviorCommand<{group: string}>({
    id: 'behavior.ungroup',
    summary: 'Remove a frame drawn around cards. The cards and their wires stay as they are.',
    params: z.strictObject({group: z.string().describe('Frame id from behavior_read')}),
    example: {group: 'Group_a'},
    run(draft, {group}) {
        groupOf(draft.document, group);
        const next = deepCopyForgeJson(draft.document);
        next.layout.groups = next.layout.groups!.filter(row => row.id !== group);
        draft.document = next;
        return {group};
    }
});
const renameGroup = behaviorCommand<{group: string; name: string}>({
    id: 'behavior.renameGroup',
    summary: 'Give a frame drawn around cards a new name (not blank).',
    params: z.strictObject({group: z.string().describe('Frame id from behavior_read'), name: z.string().describe("The frame's new name")}),
    example: {group: 'Group_a', name: 'Door logic'},
    run(draft, {group, name}) {
        groupOf(draft.document, group);
        const label = name.trim();
        if (!label) throw new CommandFailure('BAD_ARGS', 'name is empty', 'name');
        const next = deepCopyForgeJson(draft.document);
        next.layout.groups = next.layout.groups!.map(row => (row.id === group ? {...row, label} : row));
        draft.document = next;
        return {group, name: label};
    }
});

const costItemParams = z
    .strictObject({
        resourceKind: z.string().describe('The kind of resource, as behavior_resources names it (for example item)'),
        id: z.string().describe('Resource id from behavior_resources'),
        revision: z.string().describe('Resource revision from behavior_resources'),
        amount: z.number().int().min(1).describe('How many the step pays, a whole number of at least 1')
    })
    .describe('One resource the step pays');
const setCost = behaviorCommand<{node: string; policy?: 'none'; items?: {resourceKind: string; id: string; revision: string; amount: number}[]}>({
    id: 'behavior.setCost',
    summary: `Set what an action card pays each time it runs (only actions that run on the host carry a cost): the resources in order, at most ${costMaximumItems} (the game loader's own limit). policy "none" says the step pays nothing; leaving both out clears the cost. The check names a resource that is missing or repeated.`,
    params: z.strictObject({
        node: z.string().describe('Card id'),
        policy: z.enum(['none']).describe('"none": the step declares that it pays nothing').optional(),
        items: z.array(costItemParams).describe('The resources the step pays, in order').optional()
    }),
    example: {node: 'Node_a', items: [{resourceKind: 'item', id: '<id>', revision: '<revision>', amount: 1}]},
    run(draft, {node, policy, items}) {
        cardOf(draft.document, node, 'node');
        if (policy && items?.length) throw new CommandFailure('BAD_ARGS', 'Give policy none or items, not both', 'items');
        const cost: GraphCost | undefined = policy
            ? {cost_policy: 'none'}
            : items?.length
              ? {
                    cost_policy: 'require',
                    cost: items.map(row => ({
                        resource: {resourceKind: row.resourceKind as GraphCostItem['resource']['resourceKind'], id: row.id, revision: row.revision},
                        amount: row.amount
                    }))
                }
              : undefined;
        try {
            draft.document = setGraphNodeCost(draft.document, node, cost);
        } catch (error) {
            throw new CommandFailure('INVALID', errorMessage(error), 'node');
        }
        return {node, cost: draft.document.graph.nodes.find(row => row.id === node)!.cost ?? null};
    }
});

const wireParams = {
    from: z.strictObject(portRef).describe('The output the wire starts at'),
    to: z.strictObject(portRef).describe('The input the wire ends at')
};
const insertIntoWire = behaviorCommand<{capability: string; from: Ref & {port: string}; to: Ref & {port: string}; name?: string}>({
    id: 'behavior.insertCard',
    summary:
        'Put a new card in the middle of an existing wire: the wire is split, the old output feeds the new card and the new card feeds the old input, in one step. Refused with the reason when the card cannot take or give the wire’s value.',
    params: z.strictObject({
        capability: z.string().describe('Card id from behavior_findCards'),
        ...wireParams,
        name: z.string().describe('A name for the card on the canvas').optional()
    }),
    example: {capability: 'forge.control.flow.delay', from: {node: 'Node_a', port: 'next'}, to: {node: 'Node_b', port: 'in'}},
    run(draft, {capability, from, to, name}, env) {
        const document = draft.document,
            entry = usableCard(document, capability),
            contracts = resolvedDocumentContracts(document);
        const output = portOf(document, contracts, from, 'outputs', 'from'),
            input = portOf(document, contracts, to, 'inputs', 'to');
        const edge = document.graph.edges.find(
            row => row.from.node === from.node && row.from.port === from.port && row.to.node === to.node && row.to.port === to.port
        );
        if (!edge) throw new CommandFailure('NOT_FOUND', `There is no wire from ${from.node}.${from.port} to ${to.node}.${to.port}.`, 'from');
        const key = graphEdgeKey(edge),
            graph = {...document.graph, edges: document.graph.edges.filter(row => graphEdgeKey(row) !== key)};
        const match = insertionWire(
            entry.capability,
            {node: from.node, port: output},
            {node: to.node, port: input, side: 'inputs'},
            graph,
            documentExecutionPorts(document, contracts),
            'Node_candidate'
        );
        if ('refusal' in match) throw new CommandFailure('INVALID', `${entry.name} cannot go into this wire: ${refusalText[match.refusal]}.`, 'capability');
        const id = env.newId();
        let next = insertCard(
            document,
            edge,
            capability,
            entry.bindingId,
            id,
            cardSpot(document, contracts, {node: from.node, side: 'outputs'}, nodeHeight(entry.capability)),
            match
        );
        if (name?.trim()) next = renameGraphNode(next, id, name);
        draft.document = next;
        return {node: id, from: {node: from.node, port: from.port}, into: match.input, out: match.output, to: {node: to.node, port: to.port}};
    }
});

const swapHost = behaviorCommand<{capability: string; port: string}>({
    id: 'behavior.swapHost',
    summary:
        'Change the event a behavior attached to an object starts on (its locked trigger), keeping the trigger card, its name, place and gate. behavior_hostEvents lists the events this object has. Wires the new event cannot drive are removed and listed in the result.',
    params: z.strictObject({
        capability: z.string().describe('Trigger card id from behavior_hostEvents'),
        port: z.string().describe('The output of that trigger that is the object, from behavior_hostEvents')
    }),
    example: {capability: 'forge.trigger.interaction.door_state', port: 'door'},
    run(draft, {capability, port}) {
        if (!draft.document.layout.host) throw new CommandFailure('INVALID', 'This behavior is not attached to an object, so it has no event to change.');
        if (!hostEvents(draft.document).some(row => row.capabilityId === capability && row.port === port))
            throw new CommandFailure(
                'NOT_FOUND',
                `This object has no event ${capability} with output ${port}. behavior_hostEvents lists its events.`,
                'capability'
            );
        const result = swapHostEvent(draft.document, {capabilityId: capability, port});
        draft.document = result.document;
        return {trigger: draft.document.layout.host!.trigger, capability, port, removedWires: result.dropped};
    }
});

type RepairPlace = {from: Ref & {port: string}; to: Ref & {port: string}} | {node: string};
/** The repairs the canvas offers for a wire that cannot be made, or for an action whose recipients are not narrowed to one kind. */
function repairOffers(document: GraphDocument, place: RepairPlace, id: string): {choices: WireRepair[]; beside: string; what: string} {
    const contracts = resolvedDocumentContracts(document);
    if ('from' in place) {
        const {from, to} = place;
        portOf(document, contracts, from, 'outputs', 'from');
        portOf(document, contracts, to, 'inputs', 'to');
        const edge: ForgeGraphEdge = {from: {node: from.node, port: from.port}, to: {node: to.node, port: to.port}},
            search = wireRepairSearch(document);
        return {
            choices: search.prove(edge, search.candidates(edge), id, {x: 0, y: 0}),
            beside: to.node,
            what: `bridge ${from.node}.${from.port} to ${to.node}.${to.port}`
        };
    }
    const {node} = place,
        card = cardOf(document, node, 'node'),
        port = contracts.get(node)?.recipients?.input,
        edge = port && document.graph.edges.find(row => row.to.node === node && row.to.port === port);
    if (!edge) throw new CommandFailure('INVALID', `Card ${node} has no wired recipients to narrow.`, 'node');
    return {
        choices: wireRepairSearch(document)
            .forBinding(edge, id, {x: 0, y: 0})
            .filter(row => !graphBindingRefusal(row.document, card.id)),
        beside: node,
        what: `narrow the recipients of ${node} to one kind`
    };
}
const offerName = (row: WireRepair) =>
    nodeCopy(row.capability).name + (row.narrow ? ' keeping only what ' + nodeCopy(row.narrow.capability).name + ' lists' : '');
/** The numbered offers behavior_bridgeWire and behavior_narrowRecipients choose from. */
export const repairRows = (document: GraphDocument, place: RepairPlace) => {
    const {choices} = repairOffers(document, place, 'Node_candidate');
    return {
        choices: choices.map((row, choice) => ({
            choice,
            card: row.capability.id,
            name: offerName(row),
            ...(row.narrow ? {narrows: true} : {})
        }))
    };
};
/** The chosen offer, or the only one that does not narrow, laid out where the canvas puts it. */
function chosenRepair(document: GraphDocument, place: RepairPlace, id: string, choice: number | undefined) {
    const {choices, beside, what} = repairOffers(document, place, id);
    if (!choices.length) throw new CommandFailure('INVALID', `No card can ${what}.`);
    const registry = graphDocumentRegistry(document),
        cards = document.graph.nodes.map((node, index) => ({
            position: graphNodePosition(document, node.id, index),
            height: nodeHeight(registry.getCapability(node.capabilityId), node)
        }));
    const near = graphNodePosition(
        document,
        beside,
        document.graph.nodes.findIndex(node => node.id === beside)
    );
    const named = choices.map((row, index) => `${index}: ${offerName(row)}`);
    const picked = choice ?? (choices.length === 1 && !choices[0].narrow ? 0 : undefined);
    if (picked === undefined)
        throw new CommandFailure(
            'INVALID',
            `Choose one with choice (a narrowing changes which objects arrive, so it is always chosen): ${named.join('; ')}.`,
            'choice'
        );
    const row = choices[picked];
    if (!row) throw new CommandFailure('BAD_ARGS', `choice is one of 0 to ${choices.length - 1}: ${named.join('; ')}.`, 'choice');
    placeRepairCards(row, id, near, cards);
    return {document: row.document, card: row.capability.id, ...(row.narrow ? {source: narrowingSourceId(id)} : {})};
}
const bridgeWire = behaviorCommand<{from: Ref & {port: string}; to: Ref & {port: string}; choice?: number}>({
    id: 'behavior.bridgeWire',
    summary:
        'Wire an output to an input that cannot take it directly, through a card in between that converts the value, checks it is there, or keeps only the kind of object the input takes (the same offers the canvas makes when a wire is refused). behavior_repairs lists the offers by number; without choice the only offer is used when it does not narrow.',
    params: z.strictObject({...wireParams, choice: z.number().int().min(0).describe('Number of an offer from behavior_repairs').optional()}),
    example: {from: {node: 'Node_a', port: 'value'}, to: {node: 'Node_b', port: 'amount'}},
    run(draft, {from, to, choice}, env) {
        const id = env.newId(),
            picked = chosenRepair(draft.document, {from, to}, id, choice);
        draft.document = picked.document;
        return {node: id, card: picked.card, ...(picked.source ? {source: picked.source} : {})};
    }
});
const narrowRecipients = behaviorCommand<{node: string; choice: number}>({
    id: 'behavior.narrowRecipients',
    summary:
        "Put a filter in front of an action whose wired recipients do not say which kind of object it acts on (players or enemies), so the editor can pick the action's module: the same offers the canvas makes for that problem. behavior_repairs lists the offers by number; give one as choice.",
    params: z.strictObject({
        node: z.string().describe('Card id of the action'),
        choice: z.number().int().min(0).describe('Number of an offer from behavior_repairs')
    }),
    example: {node: 'Node_a', choice: 0},
    run(draft, {node, choice}, env) {
        const id = env.newId(),
            picked = chosenRepair(draft.document, {node}, id, choice);
        draft.document = picked.document;
        return {node: id, card: picked.card, ...(picked.source ? {source: picked.source} : {})};
    }
});

const setSound = behaviorCommand<{node: string; game?: number; custom?: string; community?: string}>({
    id: 'behavior.setSound',
    summary:
        'Choose the sound of a play-sound card: game = a game sound id, custom = the id of one of the player’s own saved sounds (the behavior carries a copy), community = the id of a sound another player published. behavior_sounds lists all three (from). One source holds at a time; leaving all out clears the sound.',
    params: z.strictObject({
        node: z.string().describe('Card id of a play-sound card'),
        game: z.number().int().describe('Id from behavior_sounds with from game').optional(),
        custom: z.string().describe('Id from behavior_sounds with from mine').optional(),
        community: z.string().describe('Id from behavior_sounds with from community').optional()
    }),
    example: {node: 'Node_a', game: 1234},
    async prepare(draft, {custom, community}) {
        if (community !== undefined) return (await import('../../audio/sound-files.ts')).communitySound(community);
        if (custom === undefined) return undefined;
        const carried = draft.document.audio?.find(row => row.reference.id === custom);
        return carried ?? (await (await import('../../../shared/storage/audio-library.ts')).getAudioClip(custom));
    },
    run(draft, {node, game, custom, community}, _env, sound: CustomSound | undefined) {
        cardOf(draft.document, node, 'node');
        if ([game, custom, community].filter(row => row !== undefined).length > 1)
            throw new CommandFailure('BAD_ARGS', 'Give one of game, custom and community');
        if (custom !== undefined && !sound) throw new CommandFailure('NOT_FOUND', `There is no saved sound ${custom}. behavior_sounds lists them.`, 'custom');
        try {
            draft.document = sound
                ? selectLogicCustomSound(draft.document, node, sound, community === undefined ? 'mine' : 'community')
                : selectLogicGameSound(draft.document, node, game);
        } catch (error) {
            throw new CommandFailure('INVALID', errorMessage(error), 'node');
        }
        return {node, ...(sound ? {[community === undefined ? 'custom' : 'community']: sound.reference.id, name: sound.name} : {game: game ?? null})};
    }
});

const setVanillaTrigger = behaviorCommand<{node: string; object?: string}>({
    id: 'behavior.setVanillaTrigger',
    summary:
        "For a trigger that listens to the game's own world objects (interact, look at): run only for one object, by adding an editable check and branch after the trigger. behavior_vanillaObjects lists the objects; leaving object out takes the check away.",
    params: z.strictObject({
        node: z.string().describe('Card id of the trigger'),
        object: z.string().describe('Object address from behavior_vanillaObjects').optional()
    }),
    example: {node: 'Node_a'},
    async prepare(draft, {object}, env) {
        const host = env.level?.() ?? null;
        if (object === undefined || host) return host;
        const levelId = parseMapObjectReference(object)?.levelId;
        return (await savedLevels()).find(project => project.id === levelId) ?? null;
    },
    run(draft, {node, object}, _env, project: MapProject | null) {
        if (!vanillaTriggerKind(cardOf(draft.document, node, 'node').capabilityId))
            throw new CommandFailure('INVALID', `Card ${node} does not listen to the game's world objects.`, 'node');
        if (object !== undefined && !project) throw new CommandFailure('NOT_FOUND', 'The level of that object is not saved on this computer.', 'object');
        try {
            draft.document = selectVanillaTrigger(draft.document, project, node, object);
        } catch (error) {
            throw new CommandFailure('INVALID', errorMessage(error), 'object');
        }
        return {node, object: object ?? null};
    }
});

const useGlobalTarget = behaviorCommand<{node: string}>({
    id: 'behavior.useGlobalTarget',
    summary:
        "Point an objective's extra-time card at the whole main objective (its global target), as the inspector's button does. Refused when the card's target is wired, exposed or not an extra-time card.",
    params: z.strictObject({node: z.string().describe('Card id')}),
    example: {node: 'Node_a'},
    async prepare(draft, {node}, env) {
        const card = draft.document.graph.nodes.find(row => row.id === node);
        if (!card || objectiveExtraTimeTarget(draft.document, card).recipientConnected) return undefined;
        const table = await loadResourceKind('objective', {level: env.level?.() ?? undefined, capabilityId: card.capabilityId, port: 'objectives'});
        const main = table?.entries.find(row => row.id === 'layer:main');
        return main ? {id: main.id, revision: main.revision} : undefined;
    },
    run(draft, {node}, _env, reference: ResourceReference | undefined) {
        const card = cardOf(draft.document, node, 'node'),
            target = objectiveExtraTimeTarget(draft.document, card);
        if (!target.repairable) throw new CommandFailure('INVALID', `Card ${node} is not an extra-time card whose target can be set here.`, 'node');
        if (!target.recipientConnected && !reference) throw new CommandFailure('NOT_FOUND', getText('logic.objectiveChoice.mainObjectiveUnavailable'), 'node');
        const next = deepCopyForgeJson(draft.document);
        if (!applyGlobalObjectiveTarget(next, node, reference)) throw new CommandFailure('INVALID', getText('logic.objectiveChoice.targetChanged'), 'node');
        draft.document = next;
        return {node};
    }
});

/** A module port as a command names it: the card port it stands for (`card.port`); the module's own key holds a separator a script cannot type. */
export const modulePortId = (row: {inner: {node: string; port: string}}) => row.inner.node + '.' + row.inner.port;
const portTextParams = z
    .strictObject({
        port: z.string().describe("The card port it stands for, as card.port (behavior_read lists a module's ports)"),
        name: z.string().describe('The name shown on the module card'),
        label: z.string().describe('A longer description').optional()
    })
    .describe('One port of the module');
const saveModule = behaviorCommand<{cards: string[]; name: string; ports?: {port: string; name: string; label?: string}[]}>({
    id: 'behavior.saveModule',
    summary:
        "Save cards as a module in the player's modules and replace them here with one module card, in one step. The module's ports are the wires that cross the selection's edge; name them with ports (each port starts named as the card port it stands for). The saved module stays in the player's modules when the step is undone.",
    params: z.strictObject({
        cards: z.array(z.string().describe('Card id')).min(1).describe('The cards that become the module'),
        name: z.string().describe("The module's name"),
        ports: z.array(portTextParams).describe('Names for the module ports').optional()
    }),
    example: {cards: ['Node_a', 'Node_b'], name: 'Open and announce'},
    async prepare(draft, {cards, name, ports}) {
        const document = draft.document,
            ids = [...new Set(cards)];
        for (const id of ids) cardOf(document, id, 'cards');
        const rows = selectionModulePorts(document, ids),
            given = new Map((ports ?? []).map(row => [row.port, row]));
        for (const key of given.keys())
            if (!rows.some(row => modulePortId(row) === key))
                throw new CommandFailure('NOT_FOUND', `The selection has no port ${key}. Its ports: ${rows.map(modulePortId).join(', ') || 'none'}.`, 'ports');
        const registry = graphDocumentRegistry(document);
        const texts = Object.fromEntries(
            rows.map(row => {
                const capabilityId = document.graph.nodes.find(node => node.id === row.inner.node)?.capabilityId ?? '',
                    port = registry.getCapability(capabilityId)?.graph?.[row.side].find(item => item.id === row.inner.port),
                    own = port ? nodePortLabel(port, capabilityId) : row.inner.port,
                    text = given.get(modulePortId(row));
                return [row.key, {name: text?.name.trim() || row.name || own, label: text?.label?.trim() ?? row.label ?? ''}];
            })
        );
        let module: BehaviorModuleDefinition;
        try {
            module = createBehaviorModule(document, {nodes: ids, name: name.trim(), ports: texts});
        } catch (error) {
            throw new CommandFailure('INVALID', errorMessage(error), 'cards');
        }
        await saveBehaviorModule(module.document);
        return {module, ids};
    },
    run(draft, _args, _env, prepared: {module: BehaviorModuleDefinition; ids: string[]}) {
        const before = new Set(draft.document.graph.nodes.map(node => node.id));
        draft.document = foldBehaviorModule(draft.document, prepared.ids, prepared.module);
        return {module: prepared.module.id, card: draft.document.graph.nodes.find(node => !before.has(node.id))?.id ?? null};
    }
});
const renameModulePort = behaviorCommand<{port: string; name: string; label?: string}>({
    id: 'behavior.renameModulePort',
    summary:
        "In an open module, rename one of its ports or change its description. Ids, types and the port order stay. behavior_read lists the module's ports.",
    params: z.strictObject({
        port: z.string().describe('The card port inside the module it stands for, as card.port, from behavior_read'),
        name: z.string().describe('The new name'),
        label: z.string().describe('The new description; leave out to keep it').optional()
    }),
    example: {port: 'Node_a.next', name: 'Door'},
    run(draft, {port, name, label}) {
        if (!isBehaviorModule(draft.document)) throw new CommandFailure('INVALID', 'The open behavior is not a module.');
        const row = behaviorModulePorts(draft.document).find(item => modulePortId(item) === port);
        if (!row) throw new CommandFailure('NOT_FOUND', `The module has no port ${port}. behavior_read lists its ports.`, 'port');
        try {
            draft.document = renameBehaviorModulePorts(readBehaviorModule(draft.document).document, {
                [row.key]: {name: name.trim(), label: (label ?? row.label ?? '').trim()}
            }).document;
        } catch (error) {
            throw new CommandFailure('INVALID', errorMessage(error), 'name');
        }
        return {port, name: name.trim()};
    }
});
const revertModuleChange = behaviorCommand<{change?: number}>({
    id: 'behavior.revertModuleChange',
    summary:
        'In an open module, take back one change made since it was opened (change = its number from behavior_moduleChanges), or all of them when change is left out.',
    params: z.strictObject({change: z.number().int().min(0).describe('Number from behavior_moduleChanges; leave out for all').optional()}),
    example: {change: 0},
    run(draft, {change}, env) {
        const baseline = env.baseline?.();
        if (!isBehaviorModule(draft.document) || !baseline)
            throw new CommandFailure('INVALID', 'Only a module opened in the behavior workshop counts its changes.');
        if (change === undefined) {
            draft.document = deepCopyForgeJson(baseline);
            return {reverted: 'all'};
        }
        const row = behaviorChanges(baseline, draft.document)[change];
        if (!row) throw new CommandFailure('NOT_FOUND', `There is no change ${change}. behavior_moduleChanges lists them.`, 'change');
        if (row.kind === 'other') throw new CommandFailure('INVALID', 'That change cannot be taken back on its own; take back all changes instead.', 'change');
        draft.document = revertBehaviorChange(draft.document, baseline, row);
        return {reverted: row};
    }
});

const removeStale = behaviorCommand<{problem?: string}>({
    id: 'behavior.removeStale',
    summary:
        'Remove an item a card no longer has (a value, an option or an exposed field left behind when the card changed): problem = the id of a problem behavior_read marks stale, or every stale item when left out.',
    params: z.strictObject({problem: z.string().describe('Problem id from behavior_read; leave out for all').optional()}),
    example: {},
    run(draft, {problem}) {
        const stale = (document: GraphDocument) => behaviorProblems(document).filter(row => row.stale);
        const first = stale(draft.document);
        if (problem !== undefined && !first.some(row => row.id === problem))
            throw new CommandFailure('NOT_FOUND', `There is no stale item ${problem}. behavior_read marks them.`, 'problem');
        if (!first.length) throw new CommandFailure('INVALID', 'There is nothing stale to remove.');
        let next = deepCopyForgeJson(draft.document),
            rows = problem === undefined ? first : first.filter(row => row.id === problem),
            removed = 0;
        // One removal at a time: removing an item renumbers the paths of the ones after it, so the check is read again after each.
        // Each removal takes one stale item away, so there are at most as many rounds as items found at the start.
        while (rows.length && removed < first.length) {
            removeStaleGraphItem(next, rows[0].stale!);
            next = removeDanglingGraphEdges(next, undefined, draft.document).document;
            removed++;
            rows = problem === undefined ? stale(next) : [];
        }
        draft.document = next;
        return {removed};
    }
});

/** How far pasted cards move so their top-left corner lands on a point; undefined puts them beside where they were copied. */
export function pasteOffset(fragment: GraphDocument, at: GraphPosition | undefined): GraphPosition | undefined {
    const corners = Object.values(fragment.layout.nodes);
    return at && corners.length
        ? {x: Math.round(at.x - Math.min(...corners.map(row => row.x))), y: Math.round(at.y - Math.min(...corners.map(row => row.y)))}
        : undefined;
}
const pointParams = {x: z.number().describe('Right, in canvas units; a card is ' + nodeWidth + ' wide'), y: z.number().describe('Down, in canvas units')};
const pasteCards = behaviorCommand<{fragment: string; at?: GraphPosition}>({
    id: 'behavior.paste',
    summary:
        'Paste cards copied from a behavior (the text behavior_copyCards returns, or a copied selection or behavior file): they land beside the cards here with their wires and keep their arrangement; modules they use come with them. The result lists the new card ids.',
    params: z.strictObject({
        fragment: z.string().describe('The copied cards as JSON text, from behavior_copyCards or forge.export'),
        at: z.strictObject(pointParams).describe('Where the top left card lands; beside the originals when left out').optional()
    }),
    example: {fragment: JSON.stringify(blankGraphDocument('Copied_cards'))},
    run(draft, {fragment, at}, env) {
        let parsed: GraphDocument;
        try {
            parsed = parseGraphDocument(fragment);
        } catch (error) {
            throw new CommandFailure('BAD_ARGS', 'fragment is not copied cards: ' + errorMessage(error), 'fragment');
        }
        const result = pasteGraphNodes(withClipboardModules(draft.document, parsed), parsed, env.newId, pasteOffset(parsed, at));
        draft.document = result.document;
        return {cards: result.nodes};
    }
});

const moveCards = behaviorCommand<{cards: ({node: string} & GraphPosition)[]}>({
    id: 'behavior.moveCards',
    summary:
        'Put cards at places on the canvas. behavior_read with path layout gives where every card is and how high it is. behavior_arrange lays all of them out by itself.',
    params: z.strictObject({
        cards: z
            .array(z.strictObject({node: z.string().describe('Card id'), ...pointParams}).describe('One card and its new top left corner'))
            .min(1)
            .describe('The cards to move')
    }),
    example: {cards: [{node: 'Node_a', x: 40, y: 40}]},
    run(draft, {cards}) {
        for (const {node} of cards) cardOf(draft.document, node, 'cards');
        const next = deepCopyForgeJson(draft.document);
        for (const {node, x, y} of cards) next.layout.nodes[node] = clampPoint({x, y});
        draft.document = next;
        return {moved: cards.length};
    }
});
const setBends = behaviorCommand<{from: Ref & {port: string}; to: Ref & {port: string}; points: GraphPosition[]}>({
    id: 'behavior.setBends',
    summary: `Set the points a wire bends through on the canvas, in order from its output (at most ${graphRerouteBudget}); no points draws it straight again. Only how it is drawn changes.`,
    params: z.strictObject({...wireParams, points: z.array(z.strictObject(pointParams).describe('One bend')).max(graphRerouteBudget).describe('The bends')}),
    example: {from: {node: 'Node_a', port: 'next'}, to: {node: 'Node_b', port: 'in'}, points: [{x: 400, y: 120}]},
    run(draft, {from, to, points}) {
        const key = graphEdgeKey({from, to});
        if (!draft.document.graph.edges.some(row => graphEdgeKey(row) === key))
            throw new CommandFailure('NOT_FOUND', `There is no wire from ${from.node}.${from.port} to ${to.node}.${to.port}.`, 'from');
        const next = deepCopyForgeJson(draft.document),
            reroutes = {...next.layout.reroutes};
        if (points.length) reroutes[key] = points.map(clampPoint);
        else delete reroutes[key];
        next.layout.reroutes = reroutes;
        draft.document = next;
        return {bends: points.length};
    }
});
const useTemplate = behaviorCommand<{template: string; values?: Record<string, string>}>({
    id: 'behavior.useTemplate',
    summary:
        'Replace all cards of this behavior with an official template’s, filled with values, as the template button of an empty canvas does; it stays attached where it is. behavior_templates lists the templates and the values each asks for. To add a template beside the cards here, open it as its own work, copy its cards with behavior_copyCards and use behavior_paste.',
    params: z.strictObject({
        template: z.string().describe('Template id from behavior_templates'),
        values: z
            .record(z.string(), z.string())
            .describe('Value id to JSON text, for the values behavior_templates lists; those marked needed must be given')
            .optional()
    }),
    example: {template: 't-ammo-station'},
    async prepare(draft, {template, values = {}}, env) {
        const document = draft.document;
        if (isBehaviorModule(document) || document.nativeHook)
            throw new CommandFailure('INVALID', 'Only an ordinary behavior can start over from a template; copy the cards of the template here instead.');
        const {templateCopyFor} = await import('../behavior-sources.ts');
        return templateCopyFor(document, !!env.level?.(), template, values);
    },
    run(draft, _args, _env, next: GraphDocument) {
        draft.document = readGraphDocument({...next, id: draft.document.id});
        return {cards: draft.document.graph.nodes.map(node => node.id)};
    }
});

export const behaviorCommands = createCommandRegistry<BehaviorDraft, BehaviorEnv>([
    addCard,
    connect,
    disconnect,
    setInput,
    setParameter,
    setOption,
    removeCards,
    renameCard,
    arrange,
    renameBehavior,
    replaceDocument,
    setNotes,
    duplicateCards,
    groupCards,
    exposeInput,
    unexposeInput,
    promoteParameter,
    ungroup,
    renameGroup,
    setCost,
    insertIntoWire,
    swapHost,
    bridgeWire,
    narrowRecipients,
    setSound,
    setVanillaTrigger,
    useGlobalTarget,
    saveModule,
    renameModulePort,
    revertModuleChange,
    removeStale,
    pasteCards,
    moveCards,
    setBends,
    useTemplate
]);
