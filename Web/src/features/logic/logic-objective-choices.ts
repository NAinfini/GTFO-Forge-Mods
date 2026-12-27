import type {ForgeGraphNode, JsonValue} from '../../forge/contracts.ts';
import type {GraphDocument} from '../../forge/graph-document.ts';
import type {MapProject} from '../../forge/map/map-types.ts';
import {objectiveLayerKeys, objectiveReference} from '../../forge/map/map-native-objective-context.ts';
import {isRecord} from '../../forge/json.ts';
import {resourceHash} from '../../forge/resource-schema.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {resourceReferenceFromValue, type ResourceReference} from './resource-selection.ts';

const layers = ['main', 'secondary', 'third'] as const;
const layerLabels = ['mapNativeChecks.main', 'mapNativeChecks.secondary', 'mapNativeChecks.overload'] as const;
/** Picker and canvas labels share the existing native layer vocabulary; saved resource ids stay unchanged. */
export function objectiveResourceLabel(id: string, language?: string): string | undefined {
    const index = layers.findIndex(layer => id === 'layer:' + layer);
    return index < 0 ? undefined : t(layerLabels[index], {}, language);
}
/** Existing ObjectiveActionHandler.StateMembers/PhaseMembers; these strings are native requests, not new states. */
const objectiveStateMembers = [
    'DiscoverObjective',
    'StartObjective',
    'UpdateSubObjective',
    'CustomSubObjectiveUpdate',
    'SetItemSolved',
    'SetExtraTime',
    'SetSolveOnDeath',
    'SetExitWaveTriggered'
] as const;
const objectivePhaseMembers = ['EventUpdate', 'SolveWinCondition', 'CompleteChain'] as const;
const objectiveStateKeys = {
    DiscoverObjective: 'logic.objectiveChoice.state.DiscoverObjective',
    StartObjective: 'logic.objectiveChoice.state.StartObjective',
    UpdateSubObjective: 'logic.objectiveChoice.state.UpdateSubObjective',
    CustomSubObjectiveUpdate: 'logic.objectiveChoice.state.CustomSubObjectiveUpdate',
    SetItemSolved: 'logic.objectiveChoice.state.SetItemSolved',
    SetExtraTime: 'logic.objectiveChoice.state.SetExtraTime',
    SetSolveOnDeath: 'logic.objectiveChoice.state.SetSolveOnDeath',
    SetExitWaveTriggered: 'logic.objectiveChoice.state.SetExitWaveTriggered'
} as const satisfies Record<(typeof objectiveStateMembers)[number], string>;
const objectivePhaseKeys = {
    EventUpdate: 'logic.objectiveChoice.phase.EventUpdate',
    SolveWinCondition: 'logic.objectiveChoice.phase.SolveWinCondition',
    CompleteChain: 'logic.objectiveChoice.phase.CompleteChain'
} as const satisfies Record<(typeof objectivePhaseMembers)[number], string>;

// Every objective action that names a chain position offers the same level-aware choices, for the layer its objective names.
const chainActions = ['forge.action.map.reactor_verify', 'forge.action.map.timed_round_time'];
export const isObjectiveChoiceField = (capabilityId: string, field: string): boolean =>
    (capabilityId === 'forge.action.map.objective_state' && ['chain', 'state'].includes(field)) ||
    (capabilityId === 'forge.action.map.objective_phase' && ['chain', 'phase'].includes(field)) ||
    (chainActions.includes(capabilityId) && field === 'chain');
/** The layer an objective action writes is the one its objective reference names (`layer:<name>`). */
export const objectiveInputLayer = (inputs: Record<string, JsonValue> = {}): string | undefined => {
    const id = resourceReferenceFromValue(inputs.objectives)?.id;
    return id?.startsWith('layer:') ? id.slice('layer:'.length) : undefined;
};
export interface ObjectiveChoice {
    value: string;
    label: string;
}

/** Presentation of the existing native requests, never a new scope parameter or a rewritten graph. */
export const isObjectiveExtraTime = (capabilityId: string, inputs: Record<string, JsonValue> = {}, connected: readonly string[] = []) =>
    capabilityId === 'forge.action.map.objective_state' && !connected.includes('state') && inputs.state === 'SetExtraTime';
export function objectiveTargetHelp(
    capabilityId: string,
    parameters: Record<string, JsonValue> = {},
    inputs: Record<string, JsonValue> = {},
    connected: readonly string[] = []
): string | undefined {
    if (isObjectiveExtraTime(capabilityId, inputs, connected)) return t('logic.objectiveChoice.extraTimeHelp');
    if (capabilityId === 'forge.action.map.objective_phase' && !connected.includes('phase') && inputs.phase === 'CompleteChain')
        return t('logic.objectiveChoice.completeLayerHelp');
    if (capabilityId === 'forge.action.map.objective_state' || capabilityId === 'forge.action.map.objective_phase') {
        if (
            connected.includes('state') ||
            connected.includes('phase') ||
            (capabilityId === 'forge.action.map.objective_state' ? inputs.state : inputs.phase) === undefined
        )
            return t('logic.objectiveChoice.connectedActionHelp');
        if (typeof parameters.chain === 'number' && parameters.chain >= 0) return t('logic.objectiveChoice.activeChainHelp');
        if (capabilityId === 'forge.action.map.objective_state' && parameters.chain === -1) return t('logic.objectiveChoice.currentObjectiveHelp');
    }
    return undefined;
}
type ObjectiveDocument = Pick<GraphDocument, 'graph' | 'inputs'>;
const globalTargetFields = new Set(['chain', 'objectives']);
/** A connection is authoritative even if an older draft still carries a stale literal. */
export function objectiveInputLiterals(document: ObjectiveDocument, node: ForgeGraphNode): Record<string, JsonValue> {
    if (node.capabilityId !== 'forge.action.map.objective_state' && node.capabilityId !== 'forge.action.map.objective_phase') return node.inputs ?? {};
    const connected = new Set(document.graph.edges.filter(edge => edge.to.node === node.id).map(edge => edge.to.port));
    // A mount may override an exposed action independently of its target. Its definition default is not the live action.
    for (const input of document.inputs ?? [])
        for (const target of input.targets)
            if (target.node === node.id && target.kind === 'input' && (target.name === 'state' || target.name === 'phase')) connected.add(target.name);
    return Object.fromEntries(Object.entries(node.inputs ?? {}).filter(([field]) => !connected.has(field)));
}
export function objectiveExtraTimeTarget(document: ObjectiveDocument, node: ForgeGraphNode) {
    const connected = document.graph.edges.filter(edge => edge.to.node === node.id).map(edge => edge.to.port);
    const literals = objectiveInputLiterals(document, node),
        extraTime = isObjectiveExtraTime(node.capabilityId, literals, connected);
    const dynamicActions = ['state', 'phase'].filter(
        field => connected.includes(field) || (node.inputs?.[field] !== undefined && literals[field] === undefined)
    );
    const exposed =
        document.inputs?.flatMap(input =>
            input.targets.filter(target => target.node === node.id && globalTargetFields.has(target.name)).map(target => target.name)
        ) ?? [];
    const recipient = resourceReferenceFromValue(node.inputs?.objectives);
    const mainRecipient = recipient?.id === 'layer:main' && resourceHash.test(recipient.revision);
    const wiredShape = connected.includes('chain') || node.promotions?.includes('chain') === true;
    const shapeReady = node.parameters.chain === -1 && !wiredShape;
    const recipientConnected = connected.includes('objectives');
    // This is the requested target shape. The inspector separately retains the catalog's availability/revision result.
    const ready = shapeReady && mainRecipient && !recipientConnected && !exposed.length;
    return {
        extraTime,
        connected,
        dynamicActions,
        exposed,
        recipientConnected,
        shapeReady,
        ready,
        // Exposed defaults keep their existing menus and shared-value editor. A wired shape stays visible too.
        ownsFields: extraTime && !exposed.length && !wiredShape,
        repairable: extraTime && !exposed.length && !wiredShape && (!shapeReady || (!mainRecipient && !recipientConnected))
    };
}

/** One explicit editor transaction. Never edits a wire, a shared behavior input, or a different action. */
export function useGlobalObjectiveTarget(document: ObjectiveDocument, nodeId: string, reference?: ResourceReference): boolean {
    const node = document.graph.nodes.find(row => row.id === nodeId);
    if (!node) return false;
    const target = objectiveExtraTimeTarget(document, node);
    if (!target.extraTime || !target.ownsFields) return false;
    const main = reference ?? resourceReferenceFromValue(node.inputs?.objectives);
    if (!target.recipientConnected && (!main || main.id !== 'layer:main' || !resourceHash.test(main.revision))) return false;
    node.parameters = {...node.parameters, chain: -1};
    if (!target.recipientConnected) node.inputs = {...node.inputs, objectives: {id: main!.id, revision: main!.revision}};
    return true;
}

/** Only objectives that the current level actually references. Native chain positions match the saved order. */
export function levelObjectiveChoices(project: Pick<MapProject, 'native'>, layer: string, language?: string): ObjectiveChoice[] {
    const index = layers.indexOf(layer as (typeof layers)[number]);
    if (index < 0 || !project.native || (index > 0 && project.native.levelFields[index === 1 ? 'SecondaryLayerEnabled' : 'ThirdLayerEnabled'] !== true))
        return [];
    const layerData = project.native.levelFields[objectiveLayerKeys[index]],
        references = isRecord(layerData) && Array.isArray(layerData.ChainedObjectiveData) ? layerData.ChainedObjectiveData : [];
    const context = {layer: index as 0 | 1 | 2},
        main = objectiveReference(project.native.levelFields, context);
    return [main, ...references].flatMap((reference, chain) => {
        if (!isRecord(reference)) return [];
        const ref = reference.DataBlockId;
        const block =
            isRecord(ref) && ref.$ref === 'block' ? project.native!.blocks.find(row => row.id === ref.id && row.type === 'WardenObjective') : undefined;
        if (!block && !(typeof ref === 'number' && Number.isSafeInteger(ref) && ref > 0)) return [];
        const name = block?.fields.Header;
        return [
            {
                value: String(chain),
                label: [
                    t(chain ? 'mapNativeChecks.chainedObjective' : 'mapNativeChecks.layerObjective', {}, language) + (chain ? chain : ''),
                    typeof name === 'string' ? name : ''
                ]
                    .filter(Boolean)
                    .join(' · ')
            }
        ];
    });
}
export function levelObjectiveLayerChoices(project: Pick<MapProject, 'native'>, language?: string): ObjectiveChoice[] {
    return layers.flatMap((layer, index) =>
        levelObjectiveChoices(project, layer, language).length ? [{value: layer, label: t(layerLabels[index], {}, language)}] : []
    );
}
export function objectiveFieldChoices(
    capabilityId: string,
    field: string,
    project: Pick<MapProject, 'native'> | null,
    parameters: Record<string, JsonValue> = {},
    inputs: Record<string, JsonValue> = {}
): ObjectiveChoice[] {
    if (!isObjectiveChoiceField(capabilityId, field)) return [];
    if (isObjectiveExtraTime(capabilityId, inputs) && field === 'chain') return [{value: '-1', label: t('logic.objectiveChoice.global')}];
    if (field === 'chain') {
        const layer = objectiveInputLayer(inputs);
        if (!project || !layer) return [];
        // ownerChainIndexPlusOne is a byte: 1..255 names chain 0..254. Do not offer an unencodable request.
        const choices = levelObjectiveChoices(project, layer).filter(choice => Number(choice.value) <= 254);
        if (!choices.length) return [];
        // These rows act on one objective's own terminal or reactor, so they name a concrete chain position.
        if (chainActions.includes(capabilityId)) return choices;
        if (capabilityId === 'forge.action.map.objective_phase')
            return inputs.phase === 'CompleteChain'
                ? [{value: '-1', label: t('logic.objectiveChoice.wholeLayer')}]
                : inputs.phase === undefined
                  ? [{value: '-1', label: t('logic.objectiveChoice.wholeLayer')}, ...choices]
                  : choices;
        return [{value: '-1', label: t('logic.objectiveChoice.unspecifiedObjective')}, ...choices];
    }
    return field === 'phase'
        ? objectivePhaseMembers.map(phaseMember => ({value: phaseMember, label: t(objectivePhaseKeys[phaseMember])}))
        : objectiveStateMembers.map(stateMember => ({value: stateMember, label: t(objectiveStateKeys[stateMember])}));
}
