import {forgeEngineSetWidth} from '../../../forge/generated/wire.ts';
import type {CapabilityDefinition, CapabilityGraphContract, ForgeGraphNode, GraphParameter, GraphPort, JsonValue} from '../../../forge/contracts.ts';
import {effectEndOnLimit, effectStackingReapply} from '../../../forge/card-options.ts';
import {graphDocumentRegistry, resolvedDocumentContracts, type BehaviorInputTarget, type GraphDocument} from '../../../forge/graph-document.ts';
import {forgeGraphOptionUnavailable, hudColorPattern} from '../../../forge/graph.ts';
import {enumMembersOf, portAcceptsLiteral, portCardinality} from '../../../forge/graph-schema.ts';
import type {MapProject} from '../../../forge/map/map-types.ts';
import {playerTextField} from '../../../forge/text-resource.ts';
import {editorTickRate, isTickUnit} from '../../../forge/tick-time.ts';
import {audioParameterPurpose} from '../../audio/audio-selection.ts';
import {mapObjectField} from '../logic-address-field.tsx';
import {cardOptionLabel, cardOptionRows, tickOptionFields, type CardOptionBlock} from '../logic-card-option-rows.ts';
import {literalField} from '../logic-card-field.tsx';
import {namedChoices} from '../logic-field-choices.ts';
import {objectiveFieldChoices} from '../logic-objective-choices.ts';
import {isPlayCardSound} from '../logic-sound-source.ts';
import {isTerminalSlotField, terminalSlotChoices} from '../logic-terminal-slot-field.tsx';
import {vanillaWorldObjectFieldKind} from '../logic-vanilla-world-objects.ts';

// 一张卡的每个输入、设置和选项收什么值：类型、范围、单位、可选值、写法，以及取值从哪个读取命令拿。检查器按同一套判断画控件。

/** The card a field belongs to, as far as it is known: a card not on the canvas yet has no node. */
export interface FieldHolder {
    document: GraphDocument;
    capabilityId: string;
    node?: ForgeGraphNode;
    level: MapProject | null;
}
type Choice = {value: JsonValue; label: string};

const at = (holder: FieldHolder, key: 'port' | 'field', field: string) => ({
    ...(holder.node ? {node: holder.node.id} : {capability: holder.capabilityId}),
    [key]: field
});

/** Which value a field takes beyond its type: a list of choices, how it is written, and the read that lists the values. */
function valueFacts(
    holder: FieldHolder,
    field: GraphParameter,
    asInput: boolean
): {choices?: Choice[]; write?: string; valuesFrom?: {tool: string; args: object}} {
    const {capabilityId, node, document, level} = holder;
    const game = isPlayCardSound(capabilityId, field.id);
    if (game || (asInput && field.resourceKind === 'audio'))
        return {
            write: 'Use behavior_setSound',
            valuesFrom: {tool: 'behavior_sounds', args: game ? {from: 'game', ...at(holder, 'field', field.id)} : {from: 'mine'}}
        };
    if (audioParameterPurpose(capabilityId, field))
        return {write: 'The number of the sound', valuesFrom: {tool: 'behavior_sounds', args: {from: 'game', ...at(holder, 'field', field.id)}}};
    if (mapObjectField(capabilityId, field) || vanillaWorldObjectFieldKind(capabilityId, field.id))
        return {write: 'The object text as listed', valuesFrom: {tool: 'behavior_objects', args: at(holder, 'field', field.id)}};
    if (isTerminalSlotField(capabilityId, field.id) && node)
        return {choices: terminalSlotChoices(document, node.id, level).choices.map(row => ({value: row.value, label: row.label}))};
    const choices: Choice[] = [
        ...objectiveFieldChoices(capabilityId, field.id, level, node?.parameters, node?.inputs),
        ...(namedChoices(capabilityId, field.id, document, node?.parameters) ?? [])
    ];
    if (choices.length) return {choices};
    if (field.type === 'resource')
        return {
            write: asInput ? '{"id":"…","revision":"…"} as listed' : 'The id as listed',
            valuesFrom: {tool: 'behavior_resources', args: {kind: field.resourceKind, ...at(holder, 'port', field.id)}}
        };
    if (field.type === 'vector3')
        return {
            write:
                field.unit === 'ratio_0_1'
                    ? '[x,y,z], each 0 to 1'
                    : /(^|_)color$/.test(field.id)
                      ? '[red,green,blue], 0 to 1 each, more than 1 glows'
                      : '[x,y,z]'
        };
    if (field.type !== 'string') return {};
    if (playerTextField(capabilityId, field.id)) return {write: 'Words shown to players'};
    if (/color$/.test(field.id) && ['forge.action.presentation.hud_value', 'forge.action.presentation.hud_message'].includes(capabilityId))
        return {write: 'A colour as #rrggbb (' + hudColorPattern.source + ')'};
    if (capabilityId === 'forge.action.combat.hitscan_shot' && field.id === 'offsets')
        return {write: 'One ray per pair of degrees right and up from the crosshair: "0 0, 1.5 -0.5"'};
    if (capabilityId === 'forge.action.player.action_lock' && field.id === 'actions') return {write: '"all" is the only value the game has'};
    return {};
}
/** A unit as a read names it: labels say seconds where the stored value counts ticks. */
export const unitText = (unit: string) => (isTickUnit(unit) ? `tick (${editorTickRate} to the second)` : unit);
const bounds = (field: GraphParameter) => ({
    ...(field.unit ? {unit: unitText(field.unit)} : {}),
    ...(field.minimum !== undefined ? {min: field.minimum} : {}),
    ...(field.maximum !== undefined ? {max: field.maximum} : {})
});
const members = (holder: FieldHolder, field: GraphParameter) =>
    field.type === 'enum'
        ? {
              members: enumMembersOf(field).filter(member => !forgeGraphOptionUnavailable(holder.capabilityId, holder.node?.parameters, field.id, member))
          }
        : {};

/** What an input port takes: a value the card holds, or only a wire. */
export function inputFacts(holder: FieldHolder, port: GraphPort, contract: Pick<CapabilityGraphContract, 'inputs'>) {
    if (port.type === 'execution') return {};
    const many = portCardinality(port) === 'many',
        kinds = {
            ...(port.resourceKind ? {resourceKind: port.resourceKind} : {}),
            ...(port.entityKinds?.length ? {entityKinds: [...port.entityKinds]} : {}),
            ...(many ? {list: true} : {})
        };
    if (port.type !== 'resource' && !portAcceptsLiteral(port)) return {...kinds, wireOnly: true};
    const field = literalField(port, contract),
        facts = valueFacts(holder, field, true);
    return {
        ...members(holder, field),
        ...bounds(field),
        ...kinds,
        ...facts,
        ...(many ? {maxItems: forgeEngineSetWidth, write: 'A JSON array' + (facts.write ? ' of: ' + facts.write : '')} : {})
    };
}
/** What a setting takes. */
export const settingFacts = (holder: FieldHolder, field: GraphParameter) => ({
    ...members(holder, field),
    ...bounds(field),
    ...(field.resourceKind ? {resourceKind: field.resourceKind} : {}),
    ...valueFacts(holder, field, false)
});

/** What the field behind a template's value takes; the card is named by its kind, since the template is not in the behavior yet. */
export function targetFacts(document: GraphDocument, target: BehaviorInputTarget) {
    const node = document.graph.nodes.find(row => row.id === target.node);
    if (!node) return {};
    const holder: FieldHolder = {document, capabilityId: node.capabilityId, level: null},
        contract = target.kind === 'input' ? resolvedDocumentContracts(document).get(node.id) : undefined,
        port = contract?.inputs.find(row => row.id === target.name),
        field =
            target.kind === 'parameter'
                ? graphDocumentRegistry(document)
                      .getCapability(node.capabilityId)
                      ?.graph?.parameters.find(row => row.id === target.name)
                : undefined;
    return port ? {type: port.type, ...inputFacts(holder, port, contract!)} : field ? {type: field.type, ...settingFacts(holder, field)} : {};
}

/** The loader's own bounds on the numbers of an option block (`gateIssues`, `effectIssues`). */
type OptionBound = {min?: number; above?: number; max?: number};
export const optionBoundText = ({min, above, max}: OptionBound) =>
    [min === undefined ? '' : 'at least ' + min, above === undefined ? '' : 'above ' + above, max === undefined ? '' : 'at most ' + max]
        .filter(Boolean)
        .join(' and ');
export const optionBounds: Readonly<Record<string, OptionBound>> = {
    accumulate: {min: 1},
    threshold_offset: {min: 0},
    reset_delay: {min: 0},
    skip_count: {min: 0},
    max_count: {min: 0},
    cooldown: {min: 0},
    debounce: {min: 1},
    probability: {above: 0, max: 1},
    duration: {min: 1},
    interval: {min: 1},
    max_stacks: {min: 1}
};
const optionNeeds: Readonly<Record<string, string>> = {
    accumulate_amount: 'accumulate',
    threshold_offset: 'accumulate, and is less than it',
    reset_delay: 'accumulate',
    scope: 'accumulate, skip_count, max_count or cooldown',
    interval_immediate: 'interval',
    max_stacks: 'reapply ' + effectStackingReapply.join(' or '),
    removal: 'status'
};
/** Every option of a card's block, also the ones its editor shows only once another one is set (`needs`), with what each takes. */
export function optionFacts(holder: FieldHolder, capability: CapabilityDefinition, block: CardOptionBlock, restores: boolean) {
    const {document, node} = holder,
        whole: ForgeGraphNode = {
            ...(node ?? {id: '', capabilityId: capability.id, capabilityVersion: capability.version, bindingId: '', parameters: {}}),
            ...(block === 'gate'
                ? {gate: {...node?.gate, accumulate: 1}}
                : {effect: {...node?.effect, interval: 1, reapply: effectStackingReapply[0], status: 'burn'} as ForgeGraphNode['effect']})
        };
    return cardOptionRows(whole, capability, graphDocumentRegistry(document), !!document.layout.host, restores).flatMap(row => {
        switch (row.kind) {
            case 'skip-from':
                return [{id: 'skip_count', label: cardOptionLabel(block, 'skip_count'), type: 'integer', ...optionBounds.skip_count}];
            case 'end-on-add':
                return [
                    {
                        id: 'end_on',
                        label: cardOptionLabel(block, 'end_on'),
                        type: 'list',
                        write: 'A JSON array of trigger card ids, at most ' + effectEndOnLimit,
                        choices: row.choices
                    }
                ];
            case 'source-add':
                return [
                    {
                        id: 'source',
                        label: cardOptionLabel(block, 'source'),
                        type: 'list',
                        write: 'A JSON array of map objects as listed, or "group:<name>" for a group of the level; only events of these fire the trigger',
                        valuesFrom: {tool: 'behavior_objects', args: at(holder, 'field', 'source')}
                    }
                ];
            case 'field':
                return [
                    {
                        id: row.field,
                        label: cardOptionLabel(block, row.field),
                        type: row.parameter.type,
                        ...(row.parameter.type === 'enum' ? {members: enumMembersOf(row.parameter)} : {}),
                        ...(row.choices ? {choices: row.choices} : {}),
                        ...(tickOptionFields.has(row.field) ? {unit: unitText('tick')} : {}),
                        ...optionBounds[row.field],
                        ...(row.editor === 'percentage' ? {write: 'A share, not percent: 0.25 is one time in four'} : {}),
                        ...(optionNeeds[row.field] ? {needs: optionNeeds[row.field]} : {})
                    }
                ];
            default:
                return [];
        }
    });
}
