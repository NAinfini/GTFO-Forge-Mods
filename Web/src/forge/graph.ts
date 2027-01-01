import {resourceDomains, type GraphEntityKind} from './generated/wire.ts';
import {graphIssueCodes} from './diagnostic-codes.data.ts';
import type {CapabilityDefinition, CapabilityGraphContract, ForgeGraph, ForgeGraphNode, ForgeGraphEdge, GraphPort} from './contracts.ts';
import {damageReceiverProblems, type DamageProblem} from './damage-receivers.ts';
import {directedEffects, effectSizeLimits, expeditionLightingRefused, lineEffects} from './card-setting-inputs.ts';
import {capabilityAcceptsBindingRole, graphCostFields, graphEffectFields, graphGateFields, isEvaluatedTier} from './contracts.ts';
import {costIssues, effectIssues, gateIssues} from './card-options.ts';
import {ForgeRegistry} from './registry.ts';
import {resolveEntityKindFlow} from './entity-kind-flow.ts';
import {forgeVariableDeclarationIds, inferVariableDeclarationTypes, presentReadContract, presentVariableReads} from './variable-lowering.ts';
import {assertForgeJson, canonicalResourceJson, cloneForgeSnapshot, errorMessage, isImmutableForgeJson, isRecord} from './json.ts';
import {isTextResource, isTextResourceLiteral, playerTextField} from './text-resource.ts';
import type {ResolvedForgeUsage} from './registry.ts';
import {
    assignableGraphPorts,
    normalizePortGroups,
    portCardinality,
    portDimensions,
    promotedPort,
    requireGraphNodePlacement,
    resolveGraphContract,
    validateGraphParameters,
    validatePortLiteral,
    type GraphHostAttachment,
    type GraphLiteralShape
} from './graph-schema.ts';
import {forgePresentExit, presentGuardedRead, presentRegions, isWhenPresentNode} from './control-lowering.ts';
import projectilePrefabs from './native-projectile-prefabs.json' with {type: 'json'};
import {formatVersion} from './forge-version.ts';
import {getLanguage} from '../shared/i18n/i18n.ts';

function requireValue(ok: unknown, message: string): asserts ok {
    if (!ok) throw new Error(message);
}
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const NAME = /^[A-Za-z][A-Za-z0-9_-]{0,127}$/;
const PARAMETER = /^[a-z][a-z0-9_]*$/;
/** Explain the first incompatible port dimension; check missing values before cardinality. */
const dimensionValue = (p: GraphPort, key: (typeof portDimensions)[number]): string | undefined =>
    key === 'cardinality' ? portCardinality(p) : key === 'entityKinds' ? p.entityKinds?.join('|') : p[key];
function portMismatch(out: GraphPort, into: GraphPort): string {
    if (assignableGraphPorts(out, into, true)) return 'a possibly missing value needs a nullable input or a when-present step';
    for (const key of portDimensions) {
        const a = dimensionValue(out, key),
            b = dimensionValue(into, key);
        if (key === 'cardinality' && portCardinality(out) === 'one' && portCardinality(into) === 'many') continue;
        if (a !== b && !(key === 'type' && out.type === 'integer' && into.type === 'number') && !(key === 'unit' && (a === undefined || b === undefined)))
            return `${key} ${a ?? '-'} != ${b ?? '-'}`;
    }
    return 'a possibly missing value needs a nullable input or a when-present step';
}
/** Promotions are authoring data on untrusted input; validate before anything reads them. */
function promotions(node: Record<string, unknown>, at: string): void {
    if (node.promotions === undefined) return;
    const rows = node.promotions;
    requireValue(Array.isArray(rows) && rows.length <= 64, `Invalid graph promotions: ${at}`);
    requireValue(rows.every(id => typeof id === 'string' && PARAMETER.test(id)) && new Set(rows).size === rows.length, `Invalid graph promotions: ${at}`);
}
/** Literal input values are checked against their ports once the capability is known. */
function literalInputs(node: Record<string, unknown>, at: string): void {
    if (node.inputs === undefined) return;
    const rows = node.inputs;
    requireValue(isRecord(rows) && Object.keys(rows).length <= 64, `Invalid graph input literals: ${at}`);
    requireValue(
        Object.keys(rows).every(id => PARAMETER.test(id)),
        `Invalid graph input literals: ${at}`
    );
}
const nodeFields = ['id', 'capabilityId', 'capabilityVersion', 'bindingId', 'parameters', 'promotions', 'inputs', 'gate', 'effect', 'cost'];
/** A card option block is kept as authored — a draft may still be refused — but only in its own spellings,
 *  so a document never stores a field no reader has. Its values are judged once the capability is known. */
function cardOptionBlocks(node: Record<string, unknown>, at: string): void {
    for (const [block, allowed] of [
        ['gate', graphGateFields],
        ['effect', graphEffectFields],
        ['cost', graphCostFields]
    ] as const) {
        if (node[block] === undefined) continue;
        fields(node[block], allowed, `${at}.${block}`);
    }
    // A cost item is two fields of its own; a list the reader cannot walk is refused before anything
    // reads a kind or an amount out of it.
    const cost = node.cost as {cost?: unknown} | undefined,
        items = cost?.cost;
    if (items === undefined) return;
    requireValue(Array.isArray(items), `Invalid graph object: ${at}.cost.cost`);
    for (const item of items) {
        fields(item, ['resource', 'amount'], `${at}.cost.cost`);
        fields((item as {resource: unknown}).resource, ['resourceKind', 'id', 'revision'], `${at}.cost.cost.resource`);
    }
}
function fields(value: unknown, allowed: readonly string[], path: string): asserts value is Record<string, unknown> {
    requireValue(isRecord(value), `Invalid graph object: ${path}`);
    for (const key of Object.keys(value)) requireValue(allowed.includes(key), `Unknown graph field: ${path}.${key}`);
}
interface ValidatedForgeGraph {
    /** Validation is not lowering, a C# handler, or a game-support certificate. */
    kind: 'validated-authoring-ir';
    graph: ForgeGraph;
    nodeOrder: readonly string[];
    usage: ResolvedForgeUsage;
    semanticJson: string;
}
/** One authoring problem, located by the path the document itself uses, so the editor can point at
 *  the exact edge and the reader can look up the same problem code on every surface. The message
 *  travels as a code plus the values a language needs; it is never assembled here. */
export interface ForgeGraphIssue {
    code: string;
    path: string;
    node?: string;
    port?: {side: 'inputs' | 'outputs'; id: string};
    edge?: number;
    parameter?: string;
    params: Readonly<Record<string, string>>;
    /** Developer-facing compatibility text. Authoring surfaces translate `code` instead. */
    diagnostic: string;
}
/** All refusals from one validation pass. Existing callers may still read the first diagnostic from
 *  `message`; authoring UI reads `issues` and never has to reverse-engineer that sentence. */
export class ForgeGraphValidationError extends Error {
    constructor(public readonly issues: readonly ForgeGraphIssue[]) {
        super(issues[0]?.diagnostic ?? 'Invalid graph');
        this.name = 'ForgeGraphValidationError';
    }
}
/** A data edge crossing from one trigger's activation into another's. The value it would deliver is
 *  not part of the receiving activation at all, so the compiler cannot read it and must not invent
 *  a slot for it. */
export const forgeGraphCrossTriggerCode = 'forge.graph.data-edge-cross-trigger';
/** The same refusal for a value no activation produces: a source outside every entrypoint's scope,
 *  which means the graph is unreachable or cyclic as well. */
export const forgeGraphOutsideEntryCode = 'forge.graph.data-edge-outside-entry';
/** One pair of card inputs that carry the same thing two ways: a literal the author types, and the
 *  id of the stored copy they may name instead — or, on `for_each`, the two kinds of list it walks
 *  (`candidates` entities or `positions` points). `requireOne` is false where leaving both unset is a
 *  real authoring state — `success_screen.title` was optional before its id entry existed, so
 *  "neither" keeps meaning "do not override the title". */
interface ForgeGraphInputPair {
    literal: string;
    id: string;
    requireOne: boolean;
}
export const forgeModelTransformCapabilityIds: ReadonlySet<string> = new Set([
    'forge.action.map.set_model_position',
    'forge.action.map.set_model_rotation',
    'forge.action.map.set_model_scale'
]);
const forgeModelTransformAxes = ['x', 'y', 'z'] as const;
/** The pairing rule per capability, beside the other cross-port card rules the contract cannot
 *  spell (`forgeControlKindIds`, `forgeVariableCapabilityIds`, `isWhenPresentNode`): the port schema
 *  is a closed field table with no exclusivity field, and the graph validator, the connection edit
 *  and the compiler all ask the one table below instead of each keeping its own list. A card not in
 *  this table has no pair, so nothing here constrains any other input. */
const forgeGraphInputPairs: Readonly<Record<string, readonly ForgeGraphInputPair[]>> = {
    'forge.action.map.terminal_output': [{literal: 'text', id: 'text_id', requireOne: true}],
    'forge.action.presentation.world_label': [{literal: 'text', id: 'text_resource', requireOne: false}],
    'forge.action.presentation.hud_message': [{literal: 'text', id: 'text_id', requireOne: true}],
    'forge.action.presentation.objective_main': [{literal: 'text', id: 'text_id', requireOne: true}],
    'forge.action.presentation.objective_list': [
        {literal: 'header', id: 'header_id', requireOne: true},
        {literal: 'body', id: 'body_id', requireOne: true}
    ],
    'forge.action.presentation.success_screen': [{literal: 'title', id: 'title_id', requireOne: false}],
    // Only the conflict is a card-level rule here: a walk is wired one port at a time, so "neither list yet" is
    // an ordinary unfinished card, and the compiler (`requireControlMode`) is where a walk with no list stops.
    'forge.control.flow.for_each': [{literal: 'candidates', id: 'positions', requireOne: false}]
};
/** Both entries of one pair are filled: the card would carry a typed text and the id of a stored copy,
 *  and neither is the other's fallback, so the compiler refuses instead of picking one. */
export const forgeGraphInputPairConflictCode = 'forge.graph.input-pair-conflict';
/** A pair that has to carry one of its two entries has neither. The literal entry is `optional` in
 *  the contract because the id entry may be used instead, so `optional` alone never states this. */
export const forgeGraphInputPairMissingCode = 'forge.graph.input-pair-missing';
export const forgeGraphModelTransformAxisMissingCode = 'forge.graph.model-transform-axis-required';
/** `audio_play` plays exactly one source: a game sound (`sound`) or a custom sound (`clip`). Neither is a half-chosen card;
 *  both would leave the card with two sounds and no rule for which wins. */
export const forgeGraphAudioSourceRequiredCode = 'forge.graph.audio.source-required';
export const forgeGraphAudioSourceConflictCode = 'forge.graph.audio.source-conflict';
/** `audio_play` places its sound at most one way: a point, a filtered audience or a followed object. */
export const forgeGraphAudioTargetConflictCode = 'forge.graph.audio.target-conflict';
const forgeAudioTargetPorts = ['position', 'filter', 'follow'] as const;
function forgeGraphAudioPlayIssues(capabilityId: string, node: Pick<ForgeGraphNode, 'id' | 'inputs'>, wired: (port: string) => boolean): ForgeGraphIssue[] {
    if (capabilityId !== 'forge.action.presentation.audio_play') return [];
    const filled = (port: string) => wired(port) || (Object.hasOwn(node.inputs ?? {}, port) && node.inputs?.[port] !== null);
    const issues: ForgeGraphIssue[] = [];
    if (filled('clip') && filled('sound'))
        issues.push({
            code: forgeGraphAudioSourceConflictCode,
            path: `graph.nodes.${node.id}.inputs.clip`,
            node: node.id,
            port: {side: 'inputs', id: 'clip'},
            params: {},
            diagnostic: `${forgeGraphAudioSourceConflictCode}: A play card takes a game sound or a custom sound, not both: ${node.id}`
        });
    else if (!filled('clip') && !filled('sound'))
        issues.push({
            code: forgeGraphAudioSourceRequiredCode,
            path: `graph.nodes.${node.id}.inputs.sound`,
            node: node.id,
            port: {side: 'inputs', id: 'sound'},
            params: {},
            diagnostic: `${forgeGraphAudioSourceRequiredCode}: A play card needs a game sound or a custom sound: ${node.id}`
        });
    const targets = forgeAudioTargetPorts.filter(filled);
    if (targets.length > 1)
        issues.push({
            code: forgeGraphAudioTargetConflictCode,
            path: `graph.nodes.${node.id}.inputs.${targets[1]}`,
            node: node.id,
            port: {side: 'inputs', id: targets[1]!},
            params: {ports: targets.join(' / ')},
            diagnostic: `${forgeGraphAudioTargetConflictCode}: Sound placement takes one of ${forgeAudioTargetPorts.join(', ')}: ${node.id}`
        });
    return issues;
}
/** `bullet_projectile` without a `speed` flies at the speed its native prefab carries. A prefab with no native speed
 *  (the glue body is a physics carrier; read by `Tools/Forge/extract-projectile-prefabs.py`) has nothing to fly at, and the
 *  game refuses the launch (`ProjectileSpawner.Visual`, the same test), so the card is refused here instead. */
export const forgeGraphProjectileSpeedRequiredCode = 'forge.graph.projectile.speed-required';
const nativeProjectileMember = (profile: string) =>
    profile
        .split('_')
        .map(word => word.slice(0, 1).toUpperCase() + word.slice(1))
        .join('');
const projectilesWithoutNativeSpeed = new Set(projectilePrefabs.projectiles.filter(row => !row.nativeSpeed).map(row => row.type));
function forgeGraphProjectileSpeedIssues(
    capabilityId: string,
    node: Pick<ForgeGraphNode, 'id' | 'inputs' | 'parameters'>,
    wired: (port: string) => boolean
): ForgeGraphIssue[] {
    const profile = node.parameters?.profile;
    if (
        capabilityId !== 'forge.action.combat.bullet_projectile' ||
        typeof profile !== 'string' ||
        !projectilesWithoutNativeSpeed.has(nativeProjectileMember(profile))
    )
        return [];
    if (wired('speed') || (Object.hasOwn(node.inputs ?? {}, 'speed') && node.inputs?.speed !== null)) return [];
    return [
        {
            code: forgeGraphProjectileSpeedRequiredCode,
            path: `graph.nodes.${node.id}.inputs.speed`,
            node: node.id,
            port: {side: 'inputs', id: 'speed'},
            params: {},
            diagnostic: `${forgeGraphProjectileSpeedRequiredCode}: This projectile has no built-in speed and needs one: ${node.id}`
        }
    ];
}
/** A recipient port that is optional because the recipients do not decide what the card reaches is still the only
 *  address of the card's other uses: the alarm's object and zone scopes name their doors and zones through
 *  `targets`, and a noise made at its source needs that `source`. The handlers refuse those uses unwired
 *  (`AlarmActions.Execute`, `NoiseDecision.Run`); the editor says so first. */
export const forgeGraphRecipientRequiredCode = 'forge.graph.recipient-required';
const forgeGraphAddressedRecipients: Readonly<Record<string, {port: string; parameter: string; when: (value: unknown) => boolean}>> = {
    'forge.action.map.alarm': {port: 'targets', parameter: 'scope', when: value => value === 'local' || value === 'zone'},
    'forge.action.enemy.noise_emit': {port: 'source', parameter: 'origin', when: value => value === 'source'}
};
function forgeGraphRecipientRequiredIssues(
    capabilityId: string,
    node: Pick<ForgeGraphNode, 'id' | 'parameters'>,
    wired: (port: string) => boolean
): ForgeGraphIssue[] {
    const rule = forgeGraphAddressedRecipients[capabilityId];
    if (!rule || !rule.when(node.parameters?.[rule.parameter]) || wired(rule.port)) return [];
    return [
        {
            code: forgeGraphRecipientRequiredCode,
            path: `graph.nodes.${node.id}.inputs.${rule.port}`,
            node: node.id,
            port: {side: 'inputs', id: rule.port},
            params: {},
            diagnostic: `${forgeGraphRecipientRequiredCode}: This use of the card addresses its recipients and needs them wired: ${node.id}`
        }
    ];
}
/** A message needs a name, but any text will do (the compiler turns it into the internal spelling), so the one thing refused
 *  here is a sender or a receiver left blank. */
export const forgeGraphMessageEmptyCode = 'forge.graph.message-empty';
function forgeGraphMessageEmptyIssues(capabilityId: string, node: Pick<ForgeGraphNode, 'id' | 'parameters'>): ForgeGraphIssue[] {
    const message = node.parameters?.message;
    if (
        (capabilityId !== 'forge.control.message.emit' && capabilityId !== 'forge.trigger.status.event_received') ||
        typeof message !== 'string' ||
        message.trim()
    )
        return [];
    return [
        {
            code: forgeGraphMessageEmptyCode,
            path: `graph.nodes.${node.id}.parameters.message`,
            node: node.id,
            parameter: 'message',
            params: {},
            diagnostic: `${forgeGraphMessageEmptyCode}: A message needs a name: ${node.id}`
        }
    ];
}
/** The HUD value shapes each placement can draw (HudValueActions.cs, `hud-form-unsupported`): a bar sits next to the health
 *  bar, on the interaction line or at a custom position; the two-line text at the top of the screen or a custom position;
 *  segments only at a custom position; the interaction line takes nothing but a bar. */
const hudValueCapability = 'forge.action.presentation.hud_value';
const hudFormsAt: Readonly<Record<string, readonly string[]>> = {
    status_bar: ['number', 'number_of_max', 'percent', 'time', 'bar'],
    teammate_overhead: ['number', 'number_of_max', 'percent', 'time'],
    top_center: ['number', 'number_of_max', 'percent', 'time', 'text'],
    interaction: ['bar'],
    screen: ['number', 'number_of_max', 'percent', 'time', 'bar', 'text', 'segments']
};
/** Setting combinations a handler always refuses: `EnvironmentActions.Lighting` (the level-wide events have no flip) and
 *  `AlarmActions.Execute` (the game has no level-wide start). */
const forgeGraphRefusedOptions: Readonly<Record<string, {field: string; value: string; scope: string; rule: string}>> = {
    'forge.action.presentation.lighting': {field: 'mode', value: 'toggle', scope: 'expedition', rule: 'lightingToggle'},
    'forge.action.map.alarm': {field: 'mode', value: 'start', scope: 'level', rule: 'alarmLevelStart'}
};
export const forgeGraphSettingCombinationCode = 'forge.graph.setting-combination';
/** A card whose settings, or a setting and an input, the handler refuses together. */
function forgeGraphSettingCombinationIssues(
    capabilityId: string,
    node: Pick<ForgeGraphNode, 'id' | 'inputs' | 'parameters'>,
    wired: (port: string) => boolean
): ForgeGraphIssue[] {
    const issues: ForgeGraphIssue[] = [],
        refuse = (rule: string, at: {parameter: string} | {port: string}) => {
            const [side, id] = 'port' in at ? ['inputs', at.port] : ['parameters', at.parameter];
            issues.push({
                code: forgeGraphSettingCombinationCode,
                path: `graph.nodes.${node.id}.${side}.${id}`,
                node: node.id,
                ...('port' in at ? {port: {side: 'inputs' as const, id: at.port}} : {parameter: at.parameter}),
                params: {rule},
                diagnostic: `${forgeGraphSettingCombinationCode}: The game refuses these settings together: ${node.id}.${id}`
            });
        },
        refused = forgeGraphRefusedOptions[capabilityId];
    if (refused && node.parameters?.[refused.field] === refused.value && node.parameters?.scope === refused.scope)
        refuse(refused.rule, {parameter: refused.field});
    if (capabilityId === 'forge.action.presentation.lighting' && node.parameters?.scope === 'expedition')
        for (const port of expeditionLightingRefused) if (forgeGraphGiven(node, wired, port)) refuse('lightingInput', {port});
    return issues;
}
/** A card option the game refuses under the card's other settings. The inspector offers it greyed out and the graph check
 *  refuses a card that still holds it (`forgeGraphHudCombinationCode`), so the two never disagree. */
export function forgeGraphOptionUnavailable(
    capabilityId: string,
    parameters: Readonly<Record<string, unknown>> | undefined,
    field: string,
    value: string
): boolean {
    const refused = forgeGraphRefusedOptions[capabilityId];
    if (refused) return field === refused.field && value === refused.value && parameters?.scope === refused.scope;
    if (capabilityId !== hudValueCapability) return false;
    const placement = typeof parameters?.placement === 'string' ? parameters.placement : undefined;
    if (field === 'form') return placement !== undefined && hudFormsAt[placement]?.includes(value) === false;
    // Only-for-me cannot hang over a teammate's head (`hud-self-overhead-unsupported`).
    return field === 'audience' && value === 'self' && placement === 'teammate_overhead';
}
export const forgeGraphHudCombinationCode = 'forge.graph.hud-value.combination';
/** The HUD cards' colour parameters take the game's one grammar, `#rrggbb` with the `#` optional (HudValueFormat.TryColor,
 *  `hud-color-invalid`); the message's size is a ratio of the game's own size and must be a positive number
 *  (`hud-text-size-invalid`). Only an unreadable value is refused, never a large or small one. */
const hudColorParameters: Readonly<Record<string, readonly string[]>> = {
    [hudValueCapability]: ['color', 'low_color'],
    'forge.action.presentation.hud_message': ['color']
};
export const hudColorPattern = /^#?[0-9a-f]{6}$/i;
function forgeGraphHudStyleCheck(capabilityId: string, parameter: string, value: unknown): void {
    if (hudColorParameters[capabilityId]?.includes(parameter))
        requireValue(typeof value === 'string' && hudColorPattern.test(value), 'A HUD colour is #rrggbb');
    if (capabilityId === 'forge.action.presentation.hud_message' && parameter === 'size')
        requireValue(typeof value === 'number' && value > 0, 'A text size is a positive number');
}
function forgeGraphHudCombinationIssues(capabilityId: string, node: Pick<ForgeGraphNode, 'id' | 'parameters'>): ForgeGraphIssue[] {
    if (capabilityId !== hudValueCapability) return [];
    const field = ['form', 'audience'].find(id => {
        const value = node.parameters?.[id];
        return typeof value === 'string' && forgeGraphOptionUnavailable(capabilityId, node.parameters, id, value);
    });
    if (!field) return [];
    return [
        {
            code: forgeGraphHudCombinationCode,
            path: `graph.nodes.${node.id}.parameters.${field}`,
            node: node.id,
            parameter: field,
            params: {field, value: String(node.parameters[field]), placement: String(node.parameters.placement)},
            diagnostic: `${forgeGraphHudCombinationCode}: The game cannot draw this ${field} at this placement: ${node.id}`
        }
    ];
}
/** A wire out of an action's effect handle (`recipients.handle`) while the card's effect is not cancellable: the
 *  runtime publishes that handle only for an effect with `cancel` on, so the wired input would read nothing. */
export const forgeGraphEffectHandleUncancellableCode = 'forge.graph.edge.effect-handle-uncancellable';
/** Damage card inputs the receivers wired to it do not take (`damage-receivers.ts`): the damage type, a door's amount, a
 *  missing instigator, an input the entry has no argument for and a number outside what it takes. The handlers refuse each at
 *  run time; the editor and the compiler say so first. */
export const forgeGraphDamageReceiverKindCode = 'forge.graph.damage.receiver-kind';
export const forgeGraphDamageDoorAmountCode = 'forge.graph.damage.door-amount';
export const forgeGraphDamageInstigatorCode = 'forge.graph.damage.instigator-required';
export const forgeGraphDamageInputUnsupportedCode = 'forge.graph.damage.input-unsupported';
export const forgeGraphDamageInputRangeCode = 'forge.graph.damage.input-range';
const forgeGraphDamageProblemRows: Readonly<Record<DamageProblem['problem'], readonly [code: string, message: string]>> = {
    kind: [forgeGraphDamageReceiverKindCode, 'The receivers do not take this damage type'],
    'door-amount': [forgeGraphDamageDoorAmountCode, 'A door does not take this amount'],
    instigator: [forgeGraphDamageInstigatorCode, 'This damage needs an instigator wired'],
    refused: [forgeGraphDamageInputUnsupportedCode, 'The receivers do not take this input'],
    origin: [forgeGraphDamageInputUnsupportedCode, 'This damage type takes no hit origin'],
    multiplier: [forgeGraphDamageInputUnsupportedCode, 'This damage type takes no multiplier'],
    range: [forgeGraphDamageInputRangeCode, 'The receivers do not take this number']
};
/** A card with a wire or a typed value on one input. */
const forgeGraphGiven = (node: Pick<ForgeGraphNode, 'inputs'>, wired: (port: string) => boolean, port: string) =>
    wired(port) || (node.inputs?.[port] ?? null) !== null;
function forgeGraphDamageReceiverIssues(
    capabilityId: string,
    node: Pick<ForgeGraphNode, 'id' | 'inputs'>,
    wired: (port: string) => boolean,
    receivers: readonly GraphEntityKind[] | undefined
): ForgeGraphIssue[] {
    if (capabilityId !== 'forge.action.combat.damage') return [];
    return damageReceiverProblems(
        receivers,
        port => forgeGraphGiven(node, wired, port),
        port => (wired(port) ? undefined : node.inputs?.[port])
    ).map(found => {
        const [code, message] = forgeGraphDamageProblemRows[found.problem],
            params: Record<string, string> = {problem: found.problem, receiver: found.receiver};
        if (typeof node.inputs?.damage_kind === 'string') params.damage = node.inputs.damage_kind;
        if ('allowed' in found) params.allowed = found.allowed.join(',');
        if (found.problem === 'door-amount') params.amounts = found.amounts.join(',');
        if (found.problem === 'range')
            for (const bound of ['above', 'min', 'max'] as const) if (found[bound] !== undefined) params[bound] = String(found[bound]);
        return {
            code,
            path: `graph.nodes.${node.id}.inputs.${found.port}`,
            node: node.id,
            port: {side: 'inputs', id: found.port},
            params,
            diagnostic: `${code}: ${message}: ${node.id}.${found.port}`
        };
    });
}
/** An effect card's end point, direction and size against what its preset takes (`effect-presets.ts`); the handler refuses
 *  the card otherwise (`EffectActions`). */
export const forgeGraphEffectInputRequiredCode = 'forge.graph.effect.input-required';
export const forgeGraphEffectInputUnsupportedCode = 'forge.graph.effect.input-unsupported';
export const forgeGraphEffectSizeCode = 'forge.graph.effect.size-range';
function forgeGraphEffectPresetIssues(
    capabilityId: string,
    node: Pick<ForgeGraphNode, 'id' | 'inputs' | 'parameters'>,
    wired: (port: string) => boolean
): ForgeGraphIssue[] {
    const preset = node.parameters?.preset;
    if (capabilityId !== 'forge.action.presentation.effect_play' || typeof preset !== 'string') return [];
    const issues: ForgeGraphIssue[] = [],
        given = (port: string) => forgeGraphGiven(node, wired, port),
        add = (code: string, port: string, message: string, params: Record<string, string> = {}) =>
            issues.push({
                code,
                path: `graph.nodes.${node.id}.inputs.${port}`,
                node: node.id,
                port: {side: 'inputs', id: port},
                params: {preset, ...params},
                diagnostic: `${code}: ${message}: ${node.id}.${port}`
            });
    const limit = effectSizeLimits.get(preset),
        size = wired('size') ? undefined : node.inputs?.size;
    if (lineEffects.has(preset) && !given('end')) add(forgeGraphEffectInputRequiredCode, 'end', 'A line effect needs an end point');
    if (!lineEffects.has(preset) && given('end')) add(forgeGraphEffectInputUnsupportedCode, 'end', 'This effect takes no end point');
    if (directedEffects.has(preset) && !given('direction')) add(forgeGraphEffectInputRequiredCode, 'direction', 'This effect needs a direction');
    if (limit === undefined && given('size')) add(forgeGraphEffectInputUnsupportedCode, 'size', 'This effect takes no size');
    if (limit !== undefined && typeof size === 'number' && !(size > 0 && size <= limit))
        add(forgeGraphEffectSizeCode, 'size', 'The effect does not take this size', {max: String(limit)});
    return issues;
}
/** A teleport needs somewhere to go: a destination, an area or a dimension (`PlayerActions.Teleport`). */
export const forgeGraphTeleportDestinationCode = 'forge.graph.teleport.destination-required';
function forgeGraphTeleportIssues(capabilityId: string, node: Pick<ForgeGraphNode, 'id' | 'inputs'>, wired: (port: string) => boolean): ForgeGraphIssue[] {
    if (capabilityId !== 'forge.action.player.teleport' || ['destination', 'area', 'dimension'].some(port => forgeGraphGiven(node, wired, port))) return [];
    return [
        {
            code: forgeGraphTeleportDestinationCode,
            path: `graph.nodes.${node.id}.inputs.destination`,
            node: node.id,
            port: {side: 'inputs', id: 'destination'},
            params: {},
            diagnostic: `${forgeGraphTeleportDestinationCode}: A teleport needs a destination, an area or a dimension: ${node.id}`
        }
    ];
}
function forgeGraphModelTransformAxisIssues(
    capabilityId: string,
    node: Pick<ForgeGraphNode, 'id' | 'inputs'>,
    wired: (port: string) => boolean
): ForgeGraphIssue[] {
    if (
        !forgeModelTransformCapabilityIds.has(capabilityId) ||
        forgeModelTransformAxes.some(port => wired(port) || (Object.hasOwn(node.inputs ?? {}, port) && node.inputs?.[port] !== null))
    )
        return [];
    return [
        {
            code: forgeGraphModelTransformAxisMissingCode,
            path: `graph.nodes.${node.id}.inputs`,
            node: node.id,
            params: {axes: 'X / Y / Z'},
            diagnostic: `${forgeGraphModelTransformAxisMissingCode}: Model transform needs at least one axis: ${node.id}`
        }
    ];
}
/** The refusal `capabilityId` produces for one of its nodes, or null when that node's state is legal.
 *  An entry is filled when it carries a wire (`wired`), a typed literal, or — for a structural member
 *  such as a card's structural member — a parameter value; that is what the author means by
 *  "connected". The two codes are the whole vocabulary this rule adds, and each refusal ends in the
 *  card and port the author has to change. */
export function forgeGraphInputPairIssues(
    capabilityId: string,
    node: Pick<ForgeGraphNode, 'id' | 'inputs' | 'parameters'>,
    wired: (port: string) => boolean
): ForgeGraphIssue[] {
    const objectiveText = capabilityId === 'forge.action.presentation.objective_main' || capabilityId === 'forge.action.presentation.objective_list';
    const filled = (port: string) => wired(port) || Object.hasOwn(node.inputs ?? {}, port) || Object.hasOwn(node.parameters ?? {}, port);
    const issues: ForgeGraphIssue[] = [];
    const priority = node.inputs?.priority;
    if (
        capabilityId === 'forge.action.presentation.objective_list' &&
        typeof priority === 'number' &&
        (!Number.isInteger(priority) || priority < -2147483648 || priority > 2147483647)
    )
        issues.push({
            code: forgeGraphIssueCodes.inputInvalid,
            path: `graph.nodes.${node.id}.inputs.priority`,
            node: node.id,
            port: {side: 'inputs', id: 'priority'},
            params: {},
            diagnostic: 'Objective ordering must fit the native signed 32-bit integer.'
        });
    // An objective entry switched off (`visible: false`) is a withdrawal by its name; it carries no text to require.
    const withdrawal = capabilityId === 'forge.action.presentation.objective_list' && node.inputs?.visible === false;
    for (const pair of forgeGraphInputPairs[capabilityId] ?? []) {
        const value = node.inputs?.[pair.literal];
        if (objectiveText && typeof value === 'string' && !value.trim())
            issues.push({
                code: forgeGraphIssueCodes.inputInvalid,
                path: `graph.nodes.${node.id}.inputs.${pair.literal}`,
                node: node.id,
                port: {side: 'inputs', id: pair.literal},
                params: {},
                diagnostic: `Objective text must be nonempty: ${node.id}.${pair.literal}`
            });
        const literal = filled(pair.literal),
            byId = filled(pair.id);
        const code =
            literal && byId ? forgeGraphInputPairConflictCode : pair.requireOne && !withdrawal && !literal && !byId ? forgeGraphInputPairMissingCode : null;
        if (!code) continue;
        const parameter = Object.hasOwn(node.parameters ?? {}, pair.literal) ? pair.literal : undefined;
        issues.push({
            code,
            path: `graph.nodes.${node.id}.${parameter ? 'parameters' : 'inputs'}.${pair.literal}`,
            node: node.id,
            ...(parameter ? {parameter} : {port: {side: 'inputs' as const, id: pair.literal}}),
            params: {literal: pair.literal, id: pair.id},
            diagnostic:
                code === forgeGraphInputPairConflictCode
                    ? `${code}: Card input pair takes ${pair.literal} or ${pair.id}, not both: ${node.id}.${pair.literal}`
                    : `${code}: Card input pair needs ${pair.literal} or ${pair.id}: ${node.id}.${pair.literal}`
        });
    }
    return issues;
}
/** Safe authoring shape; an unfinished graph remains a draft, not executable IR. */
function assertGraphShape(input: unknown): asserts input is ForgeGraph {
    assertForgeJson(input, 'graph');
    fields(input, ['schemaVersion', 'domain', 'authority', 'nodes', 'edges', 'entrypoints'], 'graph');
    requireValue(input.schemaVersion === formatVersion, 'Unsupported graph schema version');
    requireValue(
        resourceDomains.some(domain => domain === input.domain),
        'Unknown graph domain'
    );
    requireValue(['host', 'owner', 'presentation'].includes(input.authority as string), 'Invalid graph authority');
    requireValue(Array.isArray(input.nodes) && input.nodes.length <= 2048, 'Graph node budget exceeded');
    requireValue(Array.isArray(input.edges) && input.edges.length <= 8192, 'Graph edge budget exceeded');
    requireValue(Array.isArray(input.entrypoints) && input.entrypoints.length <= 2048, 'Invalid graph entrypoints');
    const ids = new Set<string>();
    for (const [index, node] of input.nodes.entries()) {
        const at = `graph.nodes[${index}]`;
        fields(node, nodeFields, at);
        requireValue(typeof node.id === 'string' && NAME.test(node.id), `Invalid graph node id: ${at}`);
        requireValue(!ids.has(node.id), `Duplicate graph node: ${node.id}`);
        ids.add(node.id);
        promotions(node, at);
        literalInputs(node, at);
        cardOptionBlocks(node, at);
        for (const key of ['capabilityId', 'capabilityVersion'])
            requireValue(typeof node[key] === 'string' && node[key].length > 0 && node[key].length <= 256, `Invalid graph reference: ${at}.${key}`);
        requireValue(typeof node.bindingId === 'string' && node.bindingId.length <= 256, `Invalid graph reference: ${at}.bindingId`);
        requireValue(isRecord(node.parameters), `Invalid graph parameters: ${at}`);
    }
    for (const edge of input.edges) {
        fields(edge, ['from', 'to'], 'graph.edge');
        for (const side of ['from', 'to']) {
            const ref = edge[side];
            fields(ref, ['node', 'port'], 'graph.edge.' + side);
            requireValue(typeof ref.node === 'string' && ids.has(ref.node), `Unknown edge node: ${ref.node}`);
            requireValue(typeof ref.port === 'string' && /^[a-z][a-z0-9_]*$/.test(ref.port), `Unknown edge port: ${ref.port}`);
        }
    }
    const entries = new Set<string>();
    for (const id of input.entrypoints) {
        requireValue(typeof id === 'string' && ids.has(id), `Unknown entrypoint: ${id}`);
        requireValue(!entries.has(id), `Duplicate entrypoint: ${id}`);
        entries.add(id);
    }
}
/** Everything a graph reader refuses, without copying: checks only read, so they keep the document's own node objects. */
export function assertForgeGraph(input: unknown): asserts input is ForgeGraph {
    assertGraphShape(input);
    for (const node of input.nodes)
        for (const [field, value] of Object.entries(node.inputs ?? {}))
            if (playerTextField(node.capabilityId, field))
                requireValue(isTextResource(value) || isTextResourceLiteral(value), 'Invalid authored text value: ' + node.id + '.' + field);
}
export function readForgeGraph(input: unknown): ForgeGraph {
    assertForgeGraph(input);
    const snapshot = cloneForgeSnapshot(input);
    // Readers expose editable node fields, while locked literal values remain shared.
    // Editing a nested value replaces that value rather than mutating a frozen subtree.
    return {
        ...snapshot,
        nodes: snapshot.nodes.map(node =>
            !isImmutableForgeJson(node) && !isImmutableForgeJson(node.parameters) && !isImmutableForgeJson(node.inputs)
                ? node
                : {...node, parameters: {...node.parameters}, ...(node.inputs ? {inputs: {...node.inputs}} : {})}
        ),
        edges: isImmutableForgeJson(snapshot.edges) ? [...snapshot.edges] : snapshot.edges,
        entrypoints: isImmutableForgeJson(snapshot.entrypoints) ? [...snapshot.entrypoints] : snapshot.entrypoints
    };
}
/** One entrypoint's own nodes as the runtime compiler reads them: the steps its execution edges
 *  reach, plus everything those steps read through data edges, transitively. A trigger is never one
 *  of them — it is the event of a run, not a value any run publishes — so the walk stops at one
 *  instead of giving a later trigger's event to an earlier trigger's activation. */
function entryScope(
    entryId: string,
    execution: ReadonlyMap<string, readonly string[]>,
    dataInputs: ReadonlyMap<string, readonly string[]>,
    entrypoints: ReadonlySet<string>
): ReadonlySet<string> {
    const start = execution.get(entryId)![0];
    const steps = new Set<string>();
    if (start !== undefined)
        for (const stack = [start]; stack.length; ) {
            const id = stack.pop()!;
            if (steps.has(id)) continue;
            steps.add(id);
            stack.push(...execution.get(id)!);
        }
    const reached = new Set<string>(steps);
    for (const stack = [...steps]; stack.length; ) {
        const id = stack.pop()!;
        for (const source of dataInputs.get(id) ?? [])
            if (!reached.has(source) && !entrypoints.has(source)) {
                reached.add(source);
                stack.push(source);
            }
    }
    return reached;
}
/** Which entrypoint's activation owns each node, computed exactly the way the runtime compiler
 *  reads a plan: from an entry, execution edges reach its steps, and data edges reach the values
 *  those steps read (transitively). A later entry never claims what an earlier one already did, so
 *  a refusal is stable in graph order. */
function forgeGraphEntryOwners(graph: ForgeGraph, executionPortIds: ReadonlyMap<string, ReadonlySet<string>>): ReadonlyMap<string, string> {
    const execution = new Map<string, string[]>(),
        dataInputs = new Map<string, string[]>();
    for (const node of graph.nodes) {
        execution.set(node.id, []);
        dataInputs.set(node.id, []);
    }
    for (const edge of graph.edges) {
        if (!execution.has(edge.from.node) || !execution.has(edge.to.node)) continue;
        if (executionPortIds.get(edge.from.node)?.has(edge.from.port)) execution.get(edge.from.node)!.push(edge.to.node);
        else dataInputs.get(edge.to.node)!.push(edge.from.node);
    }
    const owners = new Map<string, string>(),
        entrypoints = new Set(graph.entrypoints);
    for (const entryId of graph.entrypoints) {
        if (!execution.has(entryId)) continue;
        for (const id of entryScope(entryId, execution, dataInputs, entrypoints)) if (!owners.has(id)) owners.set(id, entryId);
    }
    return owners;
}
/** The nodes that belong to no single activation: an evaluated node — one with no execution output
 *  of its own — whose data inputs are only literals, parameters and other such nodes. Its value is
 *  the same in every run, so every trigger may read it and the compiler may lay it down in each plan
 *  that feeds it. Everything else is pinned to the run that produces it: a trigger to its own event,
 *  a step to the entrypoint that execution-reaches it, and a value derived from either to the same
 *  entrypoint. Absence from this set is what makes an edge across two triggers a crossing. */
export function forgeGraphSharedNodeIds(graph: ForgeGraph, executionPortIds: ReadonlyMap<string, ReadonlySet<string>>): ReadonlySet<string> {
    const sources = new Map<string, string[]>(),
        shared = new Set<string>();
    for (const node of graph.nodes) {
        sources.set(node.id, []);
        if ((executionPortIds.get(node.id)?.size ?? 0) === 0) shared.add(node.id);
    }
    for (const edge of graph.edges)
        if (sources.has(edge.to.node) && !executionPortIds.get(edge.from.node)?.has(edge.from.port)) sources.get(edge.to.node)!.push(edge.from.node);
    for (const id of graph.entrypoints) shared.delete(id);
    for (let changed = true; changed; ) {
        changed = false;
        for (const [id, from] of sources)
            if (shared.has(id) && from.some(source => !shared.has(source))) {
                shared.delete(id);
                changed = true;
            }
    }
    return shared;
}
/** The data edges that do not belong to the activation they feed: one entrypoint's step reading a
 *  value another entrypoint produced, or a value no activation produces at all. An entry's own
 *  trigger output is the one source that belongs to a step without being part of the activation —
 *  it is that run's event — so it is never a cross-trigger read, and a shared evaluated node reads
 *  no run at all, so any trigger may read it. Nothing is retargeted and nothing is deleted: the edge
 *  is named, and the author rewires it inside the trigger it belongs to. */
export function forgeGraphDataEdgeIssues(graph: ForgeGraph, executionPortIds: ReadonlyMap<string, ReadonlySet<string>>): readonly ForgeGraphIssue[] {
    const owners = forgeGraphEntryOwners(graph, executionPortIds),
        shared = forgeGraphSharedNodeIds(graph, executionPortIds),
        issues: ForgeGraphIssue[] = [],
        entrypoints = new Set(graph.entrypoints);
    for (const [index, edge] of graph.edges.entries()) {
        if (executionPortIds.get(edge.from.node)?.has(edge.from.port)) continue;
        if (shared.has(edge.from.node)) continue;
        const owner = owners.get(edge.from.node),
            consumer = owners.get(edge.to.node);
        // A step no activation reaches is another rule's refusal (an orphan or an unreachable step),
        // and an entry's own trigger output is the event the run it starts reads: a trigger owns
        // nothing itself, so it is that run's event and never a value of another run.
        if (consumer === undefined || owner === consumer) continue;
        if (owner === undefined && edge.from.node === consumer) continue;
        const code = owner === undefined && !entrypoints.has(edge.from.node) ? forgeGraphOutsideEntryCode : forgeGraphCrossTriggerCode;
        const path = `graph.edges[${index}]`,
            from = `${edge.from.node}.${edge.from.port}`,
            to = `${edge.to.node}.${edge.to.port}`;
        issues.push({
            code,
            path,
            node: edge.to.node,
            port: {side: 'inputs', id: edge.to.port},
            edge: index,
            params: {from, to, trigger: consumer},
            diagnostic: `${code}: ${path} (${from} -> ${to})`
        });
    }
    return issues;
}
/** A variable kept per entity (enemy, player, weapon ...) is read at the entity the step names. Where the
 *  event reports several entities and declares no canonical subject of its own, the runtime cannot pick one and
 *  refuses every dispatch; the author states the subject here instead of finding the refusal in a running level. */
export const forgeGraphVariableSubjectCode = 'forge.graph.variable-subject-required';
const sharedVariableScopes: ReadonlySet<string> = new Set(['level', 'named', 'module']);
function forgeGraphVariableSubjectIssues(
    graph: ForgeGraph,
    definitions: ReadonlyMap<string, CapabilityDefinition>,
    executionPortIds: ReadonlyMap<string, ReadonlySet<string>>,
    wired: (node: string, port: string) => boolean
): ForgeGraphIssue[] {
    const owners = forgeGraphEntryOwners(graph, executionPortIds),
        issues: ForgeGraphIssue[] = [];
    for (const node of graph.nodes) {
        if (node.capabilityId !== 'forge.variable.store.read' && node.capabilityId !== 'forge.variable.store.write') continue;
        const given = (port: string) => wired(node.id, port) || Object.hasOwn(node.inputs ?? {}, port),
            declaration = graph.edges.find(edge => edge.to.node === node.id && edge.to.port === 'variable')?.from.node,
            scope = graph.nodes.find(row => row.id === declaration)?.parameters.scope;
        if (typeof scope !== 'string' || sharedVariableScopes.has(scope)) continue;
        // A weapon variable is one value per equipped weapon slot; the runtime has no slot to fall back on.
        if (scope === 'weapon' && !given('slot')) {
            issues.push({
                code: forgeGraphVariableSubjectCode,
                path: `graph.nodes.${node.id}.inputs.slot`,
                node: node.id,
                port: {side: 'inputs', id: 'slot'},
                params: {},
                diagnostic: `${forgeGraphVariableSubjectCode}: A weapon variable step needs an explicit weapon slot: ${node.id}`
            });
            continue;
        }
        if (given('subject')) continue;
        const entry = owners.get(node.id),
            trigger = entry === undefined ? undefined : definitions.get(entry)?.graph;
        if (!trigger || trigger.subject !== undefined || trigger.outputs.filter(port => port.type === 'entity').length < 2) continue;
        issues.push({
            code: forgeGraphVariableSubjectCode,
            path: `graph.nodes.${node.id}.inputs.subject`,
            node: node.id,
            port: {side: 'inputs', id: 'subject'},
            params: {trigger: entry!},
            diagnostic: `${forgeGraphVariableSubjectCode}: Variable step needs an explicit subject on a multi-entity event: ${node.id}`
        });
    }
    return issues;
}
export const forgeGraphIssueCodes = graphIssueCodes;
type IssueLocation = {path?: string; node?: string; port?: ForgeGraphIssue['port']; edge?: number; parameter?: string; params?: Record<string, string>};
/** The port a card whose parameters did not resolve declares under this id: a declared port, a
 *  repeat of a port group slot or variable-port template, or a promoted parameter. Its value type
 *  may still name the unresolved parameter, so only its identity and direction are read from it. */
function declaredGraphPort(meta: CapabilityGraphContract, side: 'inputs' | 'outputs', id: string, promotions: readonly string[]): GraphPort | undefined {
    const declared = meta[side].find(port => port.id === id);
    if (declared) return declared;
    const repeat = /^(.+)_[1-9]\d*$/.exec(id)?.[1];
    for (const group of normalizePortGroups(meta))
        if (group.side === side) {
            const slot = group.slots.find(row => row.id === repeat);
            if (slot) return {...slot, id};
        }
    const parameter = side === 'inputs' && promotions.includes(id) ? meta.parameters.find(row => row.id === id) : undefined;
    return parameter?.role === 'value' && parameter.type !== 'object-address' ? promotedPort(parameter) : undefined;
}
type AddIssue = (code: string, diagnostic: string, location?: IssueLocation) => void;
/** 一次校验收集问题的列表与往里加一条的写法。 */
function issueList(): {issues: ForgeGraphIssue[]; add: AddIssue} {
    const issues: ForgeGraphIssue[] = [];
    const add: AddIssue = (code, diagnostic, location = {}) => {
        const {path = 'graph', params = {}, ...target} = location;
        issues.push({code, path, params, diagnostic, ...target});
    };
    return {issues, add};
}
type PortLookup = (id: string, side: 'inputs' | 'outputs', portId: string) => GraphPort | undefined;
/** 按卡的端口合同查一个端口；参数没解析开的卡按声明查（`declaredGraphPort`）。 */
function graphPortLookup(
    contractOf: (id: string) => CapabilityGraphContract | undefined,
    unresolved: ReadonlySet<string>,
    nodes: ReadonlyMap<string, ForgeGraphNode>
): PortLookup {
    return (id, side, portId) => {
        const contract = contractOf(id);
        return !contract
            ? undefined
            : unresolved.has(id)
              ? declaredGraphPort(contract, side, portId, nodes.get(id)!.promotions ?? [])
              : contract[side].find(row => row.id === portId);
    };
}
/** 一条连线两端的端口；`known` 的卡上查不到这个端口时报 edgePort。 */
function edgePorts(edge: ForgeGraphEdge, index: number, port: PortLookup, known: (id: string) => boolean, add: AddIssue) {
    const out = port(edge.from.node, 'outputs', edge.from.port),
        into = port(edge.to.node, 'inputs', edge.to.port);
    if (!out && known(edge.from.node))
        add(forgeGraphIssueCodes.edgePort, `Unknown edge port: ${edge.from.node}.${edge.from.port}`, {
            path: `graph.edges[${index}].from`,
            node: edge.from.node,
            port: {side: 'outputs', id: edge.from.port},
            edge: index
        });
    if (!into && known(edge.to.node))
        add(forgeGraphIssueCodes.edgePort, `Unknown edge port: ${edge.to.node}.${edge.to.port}`, {
            path: `graph.edges[${index}].to`,
            node: edge.to.node,
            port: {side: 'inputs', id: edge.to.port},
            edge: index
        });
    return {out, into};
}
const formatIssue = (error: unknown): ForgeGraphIssue => ({code: forgeGraphIssueCodes.format, path: 'graph', params: {}, diagnostic: errorMessage(error)});
function readGraphInput(input: unknown): ForgeGraph {
    try {
        assertForgeGraph(input);
        return input;
    } catch (error) {
        throw new ForgeGraphValidationError([formatIssue(error)]);
    }
}

/** 编译只读取入口执行可达的节点及其数据输入闭包；作者文档原样保留。
 *  裁剪前核对整图的来源身份与接线引用，断开的坏引用不能被裁剪掩盖。
 *  参数、输入值和执行合同由裁剪后的正常校验负责。 */
export function forgeGraphReachablePart(input: ForgeGraph, registry: ForgeRegistry): ForgeGraph {
    const graph = inferVariableDeclarationTypes(input),
        {issues, add} = issueList();
    const nodes = new Map(graph.nodes.map(node => [node.id, node])),
        contracts = new Map<string, CapabilityGraphContract>(),
        unresolved = new Set<string>();
    for (const [index, node] of graph.nodes.entries()) {
        const path = `graph.nodes[${index}]`,
            definition = registry.getCapability(node.capabilityId);
        if (!definition) {
            add(forgeGraphIssueCodes.capabilityUnknown, `Unknown capability: ${node.capabilityId}`, {
                path,
                node: node.id,
                params: {capabilityId: node.capabilityId}
            });
            continue;
        }
        if (definition.version !== node.capabilityVersion)
            add(forgeGraphIssueCodes.capabilityVersion, `Capability version mismatch: ${node.id}`, {path, node: node.id});
        if (!definition.graph) {
            add(forgeGraphIssueCodes.capabilityContract, `Capability lacks graph contract: ${node.id}`, {path, node: node.id});
            continue;
        }
        if (node.bindingId && !registry.listBindings(node.capabilityId).some(binding => binding.id === node.bindingId))
            add(forgeGraphIssueCodes.bindingMismatch, `Binding/capability mismatch: ${node.bindingId} -> ${node.capabilityId}`, {path, node: node.id});
        try {
            contracts.set(node.id, resolveGraphContract(definition.graph, node.parameters, node.promotions));
        } catch {
            contracts.set(node.id, definition.graph);
            unresolved.add(node.id);
        }
    }
    const port = graphPortLookup(id => contracts.get(id), unresolved, nodes);
    const execution = new Map<string, string[]>(),
        dataInputs = new Map<string, string[]>();
    for (const id of nodes.keys()) {
        execution.set(id, []);
        dataInputs.set(id, []);
    }
    for (const [index, edge] of graph.edges.entries()) {
        const {out, into} = edgePorts(edge, index, port, id => contracts.has(id), add);
        if (out && into) {
            if (out.type === 'execution') execution.get(edge.from.node)!.push(edge.to.node);
            else dataInputs.get(edge.to.node)!.push(edge.from.node);
        }
    }
    if (issues.length) throw new ForgeGraphValidationError(issues);
    const kept = new Set(graph.entrypoints),
        work = [...kept];
    while (work.length) {
        const id = work.pop()!;
        for (const next of execution.get(id) ?? [])
            if (!kept.has(next)) {
                kept.add(next);
                work.push(next);
            }
    }
    work.push(...kept);
    while (work.length) {
        const id = work.pop()!;
        for (const source of dataInputs.get(id) ?? [])
            if (!kept.has(source)) {
                kept.add(source);
                work.push(source);
            }
    }
    return {
        ...graph,
        nodes: graph.nodes.filter(node => kept.has(node.id)),
        edges: graph.edges.filter(edge => kept.has(edge.from.node) && kept.has(edge.to.node))
    };
}
const blockingGraphIssue = (issue: ForgeGraphIssue) => issue.code !== forgeGraphIssueCodes.nodeOrphan && issue.code !== forgeGraphIssueCodes.nodeUnreachable;
/** Edges order by their canonical text, computed once per edge rather than twice per comparison. */
function sortedEdges(edges: readonly ForgeGraphEdge[]): ForgeGraphEdge[] {
    if (edges.length < 2) return [...edges];
    return edges
        .map(edge => ({edge, key: canonicalResourceJson(edge)}))
        .sort((a, b) => compare(a.key, b.key))
        .map(row => row.edge);
}
const sortedGraph = (graph: ForgeGraph): ForgeGraph => ({
    ...graph,
    nodes: [...graph.nodes].sort((a, b) => compare(a.id, b.id)),
    edges: sortedEdges(graph.edges),
    entrypoints: [...graph.entrypoints].sort(compare)
});

/** One card's own checks: capability, placement, binding, promotions, parameters, contract, card options and
 *  typed literals. They read the card and the context below and nothing else in the graph, so an immutable card
 *  object keeps its result for as long as it lives. */
interface NodeCheck {
    issues: readonly ForgeGraphIssue[];
    /** The definition with the card's resolved contract, or with the declared one when `unresolved`; absent without a contract. */
    definition?: CapabilityDefinition;
    unresolved: boolean;
}
interface NodeCheckContext {
    registry: ForgeRegistry;
    requireBindings: boolean;
    attachments?: readonly GraphHostAttachment[];
    literalShape: GraphLiteralShape;
    authority: ForgeGraph['authority'];
    domain: ForgeGraph['domain'];
    /** Every field above but the registry (keyed by identity), plus the language diagnostics are written in. */
    key: string;
}
const nodeChecks = new WeakMap<ForgeGraphNode, WeakMap<ForgeRegistry, Map<string, NodeCheck>>>();
function nodeCheck(node: ForgeGraphNode, index: number, context: NodeCheckContext): NodeCheck {
    if (!isImmutableForgeJson(node)) return checkNode(node, index, context);
    let byRegistry = nodeChecks.get(node);
    if (!byRegistry) nodeChecks.set(node, (byRegistry = new WeakMap()));
    let byContext = byRegistry.get(context.registry);
    if (!byContext) byRegistry.set(context.registry, (byContext = new Map()));
    // The index is part of every path this card reports (`graph.nodes[i]`).
    const key = index + ' ' + context.key;
    let checked = byContext.get(key);
    if (!checked) byContext.set(key, (checked = checkNode(node, index, context)));
    return checked;
}
function checkNode(
    node: ForgeGraphNode,
    index: number,
    {registry, requireBindings, attachments, literalShape, authority, domain}: NodeCheckContext
): NodeCheck {
    const {issues, add} = issueList();
    const at = `graph.nodes[${index}]`,
        definition = registry.getCapability(node.capabilityId);
    if (!definition) {
        add(forgeGraphIssueCodes.capabilityUnknown, `Unknown capability: ${node.capabilityId}`, {
            path: at,
            node: node.id,
            params: {capabilityId: node.capabilityId}
        });
        return {issues, unresolved: false};
    }
    if (definition.version !== node.capabilityVersion)
        add(forgeGraphIssueCodes.capabilityVersion, `Capability version mismatch: ${node.id}`, {path: at, node: node.id});
    const meta = definition.graph;
    if (!meta) {
        add(forgeGraphIssueCodes.capabilityContract, `Capability lacks graph contract: ${node.id}`, {path: at, node: node.id});
        return {issues, unresolved: false};
    }
    try {
        requireGraphNodePlacement(definition.kind, meta, authority, domain, node.id, attachments);
    } catch (error) {
        add(forgeGraphIssueCodes.nodePlacement, errorMessage(error), {path: at, node: node.id});
    }
    const selected = registry.listBindings(node.capabilityId).find(binding => binding.id === node.bindingId);
    if (requireBindings || node.bindingId) {
        if (!selected)
            add(forgeGraphIssueCodes.bindingMismatch, `Binding/capability mismatch: ${node.bindingId || '(unbound)'} -> ${node.capabilityId}`, {
                path: at,
                node: node.id
            });
        else if (definition.kind !== 'trigger' && !capabilityAcceptsBindingRole(definition.kind, meta.execution, selected.role)) {
            const diagnostic =
                'binding-role: ' +
                (isEvaluatedTier(meta.execution)
                    ? `${meta.execution === 'query' ? 'Query' : 'Pure'} graph node requires ${meta.execution === 'query' ? 'an observe or evaluate' : 'an evaluate'} binding: ${node.id}`
                    : `Observation binding cannot execute graph node: ${node.id}`);
            add(forgeGraphIssueCodes.bindingRole, diagnostic, {path: at, node: node.id});
        }
    }
    const promoted = new Set(node.promotions ?? []),
        parameterStart = issues.length;
    for (const id of promoted) {
        const parameter = meta.parameters.find(row => row.id === id);
        if (!parameter || parameter.role !== 'value')
            add(forgeGraphIssueCodes.parameterPromotion, `Parameter is not promotable: ${at}.parameters.${id}`, {
                path: `${at}.parameters.${id}`,
                node: node.id,
                parameter: id
            });
    }
    const allowed = new Set(meta.parameters.filter(parameter => !promoted.has(parameter.id)).map(parameter => parameter.id));
    for (const id of Object.keys(node.parameters))
        if (!allowed.has(id))
            add(forgeGraphIssueCodes.parameterUnknown, `Unknown field: ${at}.parameters.${id}`, {
                path: `${at}.parameters.${id}`,
                node: node.id,
                parameter: id
            });
    for (const parameter of meta.parameters) {
        if (promoted.has(parameter.id)) continue;
        const present = Object.hasOwn(node.parameters, parameter.id),
            value = present ? {[parameter.id]: node.parameters[parameter.id]} : {};
        try {
            validateGraphParameters(value, [parameter], at + '.parameters');
            if (definition.id === 'forge.action.presentation.objective_list' && parameter.id === 'entry' && present)
                requireValue(
                    typeof node.parameters.entry === 'string' &&
                        node.parameters.entry.trim().length > 0 &&
                        node.parameters.entry === node.parameters.entry.trim() &&
                        !/\p{Cc}/u.test(node.parameters.entry),
                    'Objective list entry needs an unpadded author name without controls'
                );
            if (present) forgeGraphHudStyleCheck(definition.id, parameter.id, node.parameters[parameter.id]);
        } catch (error) {
            add(present ? forgeGraphIssueCodes.parameterInvalid : forgeGraphIssueCodes.parameterMissing, errorMessage(error), {
                path: `${at}.parameters.${parameter.id}`,
                node: node.id,
                parameter: parameter.id
            });
        }
    }
    // A card whose parameters leave a port unresolved stays in the graph with the ports it
    // declares: its wires still carry execution and data, so drivers, reachability and cycles
    // read the graph as drawn. Only the rules that read a resolved port stop at this card, and
    // the parameter's own refusal is the one issue it reports for them.
    let resolved: NonNullable<CapabilityDefinition['graph']> | undefined;
    try {
        resolved = resolveGraphContract(meta, node.parameters, node.promotions);
    } catch (error) {
        if (issues.length === parameterStart) add(forgeGraphIssueCodes.parameterInvalid, errorMessage(error), {path: at + '.parameters', node: node.id});
    }
    if (node.gate !== undefined && definition.kind !== 'trigger')
        add(forgeGraphIssueCodes.optionShape, `gate-shape: Only a trigger card carries gate options: ${node.id}`, {
            path: at + '.gate',
            node: node.id,
            params: {block: 'gate'}
        });
    else if (node.gate !== undefined && resolved)
        for (const option of gateIssues(node.gate, resolved))
            add(forgeGraphIssueCodes.optionInvalid, `${option.code}: Invalid gate option ${option.field || 'block'}: ${node.id}`, {
                path: at + '.gate' + (option.field ? '.' + option.field : ''),
                node: node.id,
                params: {block: option.block, field: option.field, optionCode: option.code}
            });
    if (node.effect !== undefined)
        for (const option of effectIssues(node.effect, definition, id => (registry.listBindings(id).length ? registry.getCapability(id) : undefined)))
            add(forgeGraphIssueCodes.optionInvalid, `${option.code}: Invalid effect option ${option.field || 'block'}: ${node.id}`, {
                path: at + '.effect' + (option.field ? '.' + option.field : ''),
                node: node.id,
                params: {block: option.block, field: option.field, optionCode: option.code}
            });
    if (node.cost !== undefined)
        for (const option of costIssues(node.cost, definition))
            add(forgeGraphIssueCodes.optionInvalid, `${option.code}: Invalid cost option ${option.field || 'block'}: ${node.id}`, {
                path: at + '.cost' + (option.field ? '.' + option.field : ''),
                node: node.id,
                params: {block: option.block, field: option.field, optionCode: option.code}
            });
    if (!resolved) return {issues, definition, unresolved: true};
    for (const [port, value] of Object.entries(node.inputs ?? {})) {
        const input = resolved.inputs.find(row => row.id === port);
        if (!input) {
            add(forgeGraphIssueCodes.inputUnknown, `Unknown graph input literal: ${node.id}.${port}`, {
                path: `${at}.inputs.${port}`,
                node: node.id,
                port: {side: 'inputs', id: port}
            });
            continue;
        }
        try {
            validatePortLiteral(value, input, input.resourceKind === 'audio' ? `${at}.inputs.${port}` : `${node.id}.${port}`, resolved, literalShape);
            if (definition.id === 'forge.action.presentation.hud_marker' && port === 'text' && isTextResource(value))
                requireValue(
                    !Object.values(value.texts).some(text => text !== undefined && /[\r\n\u2028\u2029]/u.test(text)),
                    'HUD marker authored text must contain one line in every language'
                );
        } catch (error) {
            add(forgeGraphIssueCodes.inputInvalid, errorMessage(error), {path: `${at}.inputs.${port}`, node: node.id, port: {side: 'inputs', id: port}});
        }
    }
    return {issues, definition: {...definition, graph: resolved}, unresolved: false};
}
/** Strict bounded DAG slice. Temporal loop lowering is a separate implementation. Every independent
 *  refusal is retained; rules that need an unresolved contract stop at that card instead of inventing
 *  follow-on errors. The graph is already read (`assertForgeGraph`); nothing here changes it. */
function inspectGraph(
    input: ForgeGraph,
    registry: ForgeRegistry,
    requireBindings: boolean,
    attachments?: readonly GraphHostAttachment[],
    literalShape: GraphLiteralShape = 'author',
    presentReads?: ReadonlySet<string>
): {issues: ForgeGraphIssue[]; order: string[]; usage?: ResolvedForgeUsage} {
    const {issues, add} = issueList();
    const graph = inferVariableDeclarationTypes(input);
    // An empty graph has no entrypoint because it has no card at all; that one fact is `empty`, not two problems.
    if (!graph.nodes.length) add(forgeGraphIssueCodes.empty, 'Missing graph nodes');
    else if (!graph.entrypoints.length) add(forgeGraphIssueCodes.entrypoints, 'Missing graph entrypoints');
    const nodes = new Map(graph.nodes.map(node => [node.id, node])),
        definitions = new Map<string, CapabilityDefinition>(),
        unresolved = new Set<string>();
    const context: NodeCheckContext = {
        registry,
        requireBindings,
        attachments,
        literalShape,
        authority: graph.authority,
        domain: graph.domain,
        key: JSON.stringify([requireBindings, literalShape, graph.authority, graph.domain, attachments ?? null, getLanguage()])
    };
    for (const [index, node] of graph.nodes.entries()) {
        const checked = nodeCheck(node, index, context);
        issues.push(...checked.issues);
        if (checked.definition) definitions.set(node.id, checked.definition);
        if (checked.unresolved) unresolved.add(node.id);
    }
    const inferred = resolveEntityKindFlow(
        new Map([...definitions].filter(([id]) => !unresolved.has(id)).map(([id, definition]) => [id, definition.graph!])),
        graph.edges,
        graph.nodes
    );
    for (const [id, meta] of inferred) definitions.set(id, {...definitions.get(id)!, graph: meta});
    // A read of a variable that holds a default is a value, not a possibly missing one.
    for (const id of presentReads ?? presentVariableReads(graph)) {
        const definition = definitions.get(id);
        if (definition && !unresolved.has(id)) definitions.set(id, {...definition, graph: presentReadContract(definition.graph!)});
    }
    const entries = new Set<string>();
    for (const id of graph.entrypoints) {
        const definition = definitions.get(id);
        if (definition?.kind !== 'trigger')
            add(forgeGraphIssueCodes.entrypointNotTrigger, `Entrypoint is not a trigger: ${id}`, {path: 'graph.entrypoints', node: id});
        entries.add(id);
    }
    for (const [id, definition] of definitions)
        if (definition.kind === 'trigger' && !entries.has(id))
            add(forgeGraphIssueCodes.triggerUnregistered, `Unregistered trigger entrypoint: ${id}`, {path: 'graph.entrypoints', node: id});
    const edgeKeys = new Set<string>(),
        drivers = new Set<string>();
    const forward = new Map<string, Set<string>>(),
        incoming = new Map<string, number>(),
        execution = new Map<string, Set<string>>(),
        dataParents = new Map<string, Set<string>>();
    for (const id of nodes.keys()) {
        forward.set(id, new Set());
        execution.set(id, new Set());
        dataParents.set(id, new Set());
        incoming.set(id, 0);
    }
    const executionPortIds = new Map(
        [...nodes.keys()].sort(compare).map(id => [
            id,
            new Set(
                definitions
                    .get(id)
                    ?.graph?.outputs.filter(port => port.type === 'execution')
                    .map(port => port.id) ?? []
            )
        ])
    );
    const endpoints: {edge: ForgeGraphEdge; index: number; out: GraphPort; into: GraphPort; typed: boolean}[] = [];
    const port = graphPortLookup(id => definitions.get(id)?.graph, unresolved, nodes);
    for (const [index, edge] of graph.edges.entries()) {
        const {out, into} = edgePorts(edge, index, port, id => definitions.has(id), add);
        if (!out || !into) continue;
        if (out.type === 'execution') executionPortIds.get(edge.from.node)?.add(out.id);
        endpoints.push({edge, index, out, into, typed: !unresolved.has(edge.from.node) && !unresolved.has(edge.to.node)});
    }
    const validEdgeIndexes = new Set(endpoints.map(row => row.index));
    issues.push(...forgeGraphDataEdgeIssues(graph, executionPortIds).filter(issue => issue.edge !== undefined && validEdgeIndexes.has(issue.edge)));
    const presentGates = new Map<string, string>();
    for (const {edge, out} of endpoints)
        if (out.id === forgePresentExit && isWhenPresentNode(nodes.get(edge.from.node)!.capabilityId)) presentGates.set(edge.from.node, edge.to.node);
    const regions = presentRegions(
        [...nodes.keys()],
        presentGates,
        endpoints.filter(row => row.out.type === 'execution').map(({edge}) => [edge.from.node, edge.to.node] as const),
        endpoints.filter(row => row.out.type !== 'execution').map(({edge}) => [edge.from.node, edge.to.node] as const),
        new Set([...definitions].filter(([, definition]) => isEvaluatedTier(definition.graph!.execution)).map(([id]) => id))
    );
    for (const {edge, index, out, into, typed} of endpoints) {
        const key = JSON.stringify([edge.from.node, edge.from.port, edge.to.node, edge.to.port]),
            driver = JSON.stringify([edge.to.node, edge.to.port]);
        if (edgeKeys.has(key))
            add(forgeGraphIssueCodes.edgeDuplicate, 'Duplicate graph edge', {
                path: `graph.edges[${index}]`,
                node: edge.to.node,
                port: {side: 'inputs', id: edge.to.port},
                edge: index
            });
        edgeKeys.add(key);
        if (out.type !== 'execution' && drivers.has(driver))
            add(forgeGraphIssueCodes.edgeDriver, `Multiple input drivers: ${edge.to.node}.${edge.to.port}`, {
                path: `graph.edges[${index}]`,
                node: edge.to.node,
                port: {side: 'inputs', id: edge.to.port},
                edge: index
            });
        drivers.add(driver);
        const effect = nodes.get(edge.from.node)!.effect;
        if (effect !== undefined && effect.cancel !== true && out.id === definitions.get(edge.from.node)!.graph!.recipients?.handle)
            issues.push({
                code: forgeGraphEffectHandleUncancellableCode,
                path: `graph.edges[${index}]`,
                node: edge.from.node,
                port: {side: 'outputs', id: out.id},
                edge: index,
                params: {from: `${edge.from.node}.${out.id}`, to: `${edge.to.node}.${into.id}`},
                diagnostic: `${forgeGraphEffectHandleUncancellableCode}: The effect handle is published only when the effect is cancellable: ${edge.from.node}.${out.id} -> ${edge.to.node}.${into.id}`
            });
        const guarded = presentGuardedRead(regions, edge.from, edge.to.node);
        const from = `${edge.from.node}.${out.id}`,
            to = `${edge.to.node}.${into.id}`,
            at: IssueLocation = {path: `graph.edges[${index}]`, node: edge.to.node, port: {side: 'inputs', id: edge.to.port}, edge: index, params: {from, to}};
        if (!guarded && out.type !== 'execution' && isWhenPresentNode(nodes.get(edge.from.node)!.capabilityId))
            add(
                forgeGraphIssueCodes.edgePresent,
                `Incompatible graph ports: ${from} -> ${to}: present-branch: the value is read outside the present exit of the step that tested it`,
                at
            );
        // A port on a card whose parameters left it unresolved has no type to compare yet.
        else if (typed && !assignableGraphPorts(out, into, guarded))
            add(forgeGraphIssueCodes.edgeIncompatible, `Incompatible graph ports: ${from} -> ${to}: ${portMismatch(out, into)}`, at);
        if (!forward.get(edge.from.node)!.has(edge.to.node)) {
            forward.get(edge.from.node)!.add(edge.to.node);
            incoming.set(edge.to.node, incoming.get(edge.to.node)! + 1);
        }
        if (out.type === 'execution') execution.get(edge.from.node)!.add(edge.to.node);
        else dataParents.get(edge.to.node)!.add(edge.from.node);
    }
    // An unresolved card is checked on the inputs it declares: resolving only adds repeats, retypes
    // and promotions, so every declared input is one the resolved card also has.
    for (const [id, definition] of definitions)
        for (const port of definition.graph!.inputs) {
            const wired = drivers.has(JSON.stringify([id, port.id])),
                literal = Object.hasOwn(nodes.get(id)!.inputs ?? {}, port.id),
                target = {path: `graph.nodes.${id}.inputs.${port.id}`, node: id, port: {side: 'inputs' as const, id: port.id}};
            if (wired && literal) add(forgeGraphIssueCodes.inputDriverLiteral, `Graph input has both a wire and a literal: ${id}.${port.id}`, target);
            if (!port.optional && !wired && !literal) add(forgeGraphIssueCodes.inputRequired, `Required graph input missing: ${id}.${port.id}`, target);
            if (definition.kind === 'trigger' && port.type === 'execution')
                add(forgeGraphIssueCodes.triggerExecutionInput, `Trigger cannot have execution input: ${id}`, target);
        }
    // The entity kinds one card's recipient port really carries: its single driver's own output kinds.
    const receiverKinds = (id: string) => {
        const port = definitions.get(id)?.graph?.recipients?.input,
            rows = graph.edges.filter(edge => edge.to.node === id && edge.to.port === port);
        return rows.length === 1 ? definitions.get(rows[0]!.from.node)?.graph?.outputs.find(row => row.id === rows[0]!.from.port)?.entityKinds : undefined;
    };
    for (const [id, definition] of definitions) {
        const wired = (port: string) => drivers.has(JSON.stringify([id, port]));
        issues.push(
            ...forgeGraphInputPairIssues(definition.id, nodes.get(id)!, wired),
            ...forgeGraphAudioPlayIssues(definition.id, nodes.get(id)!, wired),
            ...forgeGraphProjectileSpeedIssues(definition.id, nodes.get(id)!, wired),
            ...forgeGraphRecipientRequiredIssues(definition.id, nodes.get(id)!, wired),
            ...forgeGraphModelTransformAxisIssues(definition.id, nodes.get(id)!, wired),
            ...forgeGraphMessageEmptyIssues(definition.id, nodes.get(id)!),
            ...forgeGraphHudCombinationIssues(definition.id, nodes.get(id)!),
            ...forgeGraphDamageReceiverIssues(definition.id, nodes.get(id)!, wired, receiverKinds(id)),
            ...forgeGraphEffectPresetIssues(definition.id, nodes.get(id)!, wired),
            ...forgeGraphTeleportIssues(definition.id, nodes.get(id)!, wired),
            ...forgeGraphSettingCombinationIssues(definition.id, nodes.get(id)!, wired)
        );
    }
    issues.push(...forgeGraphVariableSubjectIssues(graph, definitions, executionPortIds, (node, port) => drivers.has(JSON.stringify([node, port]))));
    const queue = [...nodes.keys()].filter(id => incoming.get(id) === 0).sort(compare),
        order: string[] = [];
    while (queue.length) {
        const id = queue.shift()!;
        order.push(id);
        for (const next of forward.get(id)!) {
            incoming.set(next, incoming.get(next)! - 1);
            if (incoming.get(next) === 0) {
                queue.push(next);
                queue.sort(compare);
            }
        }
    }
    if (order.length !== nodes.size) {
        // A topological leftover may only be downstream of a cycle. Find a real closing
        // wire, then use stable card/outlet identities: callers may have pruned draft wires.
        const done = new Set<string>(),
            activePath = new Set<string>(),
            outgoing = new Map<string, typeof endpoints>();
        for (const row of endpoints) {
            const rows = outgoing.get(row.edge.from.node) ?? [];
            rows.push(row);
            outgoing.set(row.edge.from.node, rows);
        }
        let closing: (typeof endpoints)[number] | undefined;
        for (const root of nodes.keys()) {
            if (done.has(root) || closing) continue;
            const stack = [{id: root, index: 0}];
            activePath.add(root);
            while (stack.length && !closing) {
                const frame = stack[stack.length - 1],
                    row = outgoing.get(frame.id)?.[frame.index++];
                if (!row) {
                    activePath.delete(frame.id);
                    done.add(frame.id);
                    stack.pop();
                    continue;
                }
                if (activePath.has(row.edge.to.node)) {
                    closing = row;
                    break;
                }
                if (!done.has(row.edge.to.node)) {
                    activePath.add(row.edge.to.node);
                    stack.push({id: row.edge.to.node, index: 0});
                }
            }
        }
        add(
            forgeGraphIssueCodes.cycle,
            'Graph cycle requires explicit bounded control lowering; not supported by this DAG validator',
            closing
                ? {
                      path: `graph.nodes.${closing.edge.from.node}.outputs.${closing.edge.from.port}`,
                      node: closing.edge.from.node,
                      port: {side: 'outputs', id: closing.edge.from.port},
                      params: {from: `${closing.edge.from.node}.${closing.edge.from.port}`, to: `${closing.edge.to.node}.${closing.edge.to.port}`}
                  }
                : {node: [...nodes.keys()].find(id => !order.includes(id))}
        );
    }
    const active = new Set(entries),
        work = [...entries];
    while (work.length) {
        const id = work.pop()!;
        for (const next of execution.get(id) ?? [])
            if (!active.has(next)) {
                active.add(next);
                work.push(next);
            }
    }
    for (const [id, definition] of definitions)
        if (!isEvaluatedTier(definition.graph!.execution) && !active.has(id))
            add(forgeGraphIssueCodes.nodeUnreachable, `Unreachable executable node: ${id}`, {node: id});
    if (!requireBindings) for (const [id, definition] of definitions) if (forgeVariableDeclarationIds.includes(definition.id)) active.add(id);
    work.push(...active);
    while (work.length) {
        const id = work.pop()!;
        for (const parent of dataParents.get(id) ?? [])
            if (!active.has(parent)) {
                active.add(parent);
                work.push(parent);
            }
    }
    const connected = new Set(graph.edges.flatMap(edge => [edge.from.node, edge.to.node]));
    for (const [id, definition] of definitions)
        if (!active.has(id) && isEvaluatedTier(definition.graph!.execution)) {
            if (!connected.has(id)) {
                const output = definition.graph!.outputs.find(port => port.type !== 'execution');
                add(forgeGraphIssueCodes.nodeOrphan, `Disconnected graph data node: ${id}`, {
                    node: id,
                    ...(output ? {port: {side: 'outputs' as const, id: output.id}} : {}),
                    params: {reason: 'disconnected'}
                });
            } else {
                const output = definition.graph!.outputs.find(port => port.type !== 'execution');
                add(forgeGraphIssueCodes.nodeOrphan, `Graph data output has no reachable consumer: ${id}`, {
                    node: id,
                    ...(output ? {port: {side: 'outputs' as const, id: output.id}} : {}),
                    params: {
                        reason: 'unusedOutput',
                        from: output ? `${id}.${output.id}` : id,
                        ...(output ? {type: output.type, cardinality: output.cardinality ?? 'one'} : {})
                    }
                });
            }
        }
    let usage: ResolvedForgeUsage | undefined;
    try {
        usage = registry.resolveUsage(graph.nodes.filter(node => node.bindingId).map(node => ({capabilityId: node.capabilityId, bindingId: node.bindingId})));
    } catch (error) {
        add(forgeGraphIssueCodes.bindingUsage, errorMessage(error));
    }
    return {issues, order, usage};
}
export function collectForgeAuthoringGraphIssues(input: unknown, registry: ForgeRegistry): readonly ForgeGraphIssue[] {
    try {
        assertForgeGraph(input);
    } catch (error) {
        return [formatIssue(error)];
    }
    return inspectGraph(input, registry, false).issues;
}
/** `reachable` is what is checked, `graph` what the result carries: the author's whole document, or the reachable part itself. */
function checkGraph(
    graph: ForgeGraph,
    reachable: ForgeGraph,
    registry: ForgeRegistry,
    requireBindings: boolean,
    attachments?: readonly GraphHostAttachment[],
    literalShape: GraphLiteralShape = 'author',
    presentReads?: ReadonlySet<string>
): ValidatedForgeGraph {
    const inspected = inspectGraph(reachable, registry, requireBindings, attachments, literalShape, presentReads),
        failures = inspected.issues.filter(blockingGraphIssue);
    if (failures.length) throw new ForgeGraphValidationError(failures);
    // 修订仍包含作者完整文档；仅校验、节点顺序与使用闭包取自可达部分。
    const sorted = sortedGraph(inferVariableDeclarationTypes(graph));
    return {kind: 'validated-authoring-ir', graph: sorted, nodeOrder: inspected.order, usage: inspected.usage!, semanticJson: canonicalResourceJson(sorted)};
}
/** The compiler's authoring check of a graph it has already read and cut to its reachable part (`forgeGraphReachablePart`). */
export function validateReachableForgeAuthoringGraph(
    reachable: ForgeGraph,
    registry: ForgeRegistry,
    attachments?: readonly GraphHostAttachment[],
    literalShape: GraphLiteralShape = 'author',
    presentReads?: ReadonlySet<string>
): Omit<ValidatedForgeGraph, 'usage'> {
    const {usage: _, ...result} = checkGraph(reachable, reachable, registry, false, attachments, literalShape, presentReads);
    return result;
}
/** The semantic form of an authoring graph, for its identity (revision). `deferred` names blocking issues the caller accepts as not decided yet,
 *  such as an exposed input the consuming level chooses; the graph content is the same either way. Every other blocking issue still throws,
 *  and a graph without such issues gives exactly what `validateForgeAuthoringGraph` gives. */
export function forgeAuthoringGraphSemanticJson(
    input: unknown,
    registry: ForgeRegistry,
    deferred: (issue: ForgeGraphIssue, edges: ForgeGraph['edges']) => boolean
): string {
    const graph = readGraphInput(input),
        reachable = forgeGraphReachablePart(graph, registry),
        failures = inspectGraph(reachable, registry, false).issues.filter(issue => blockingGraphIssue(issue) && !deferred(issue, reachable.edges));
    if (failures.length) throw new ForgeGraphValidationError(failures);
    return canonicalResourceJson(sortedGraph(inferVariableDeclarationTypes(graph)));
}
/** Strict runtime validation requires an explicit implemented binding for every kept node. */
export function validateForgeGraph(
    input: unknown,
    registry: ForgeRegistry,
    attachments?: readonly GraphHostAttachment[],
    literalShape: GraphLiteralShape = 'author',
    presentReads?: ReadonlySet<string>
): ValidatedForgeGraph {
    const graph = readGraphInput(input);
    return checkGraph(graph, forgeGraphReachablePart(graph, registry), registry, true, attachments, literalShape, presentReads);
}
/** Same IR and semantic checks; unbound nodes may be authored but cannot pass runtime validation. */
export function validateForgeAuthoringGraph(
    input: unknown,
    registry: ForgeRegistry,
    attachments?: readonly GraphHostAttachment[],
    literalShape: GraphLiteralShape = 'author',
    presentReads?: ReadonlySet<string>
): Omit<ValidatedForgeGraph, 'usage'> {
    const graph = readGraphInput(input),
        {usage: _, ...result} = checkGraph(graph, forgeGraphReachablePart(graph, registry), registry, false, attachments, literalShape, presentReads);
    return result;
}
