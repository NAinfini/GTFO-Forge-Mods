import type {CapabilityDefinition, ForgeGraphNode, GraphCost, GraphParameter, JsonValue} from '../../forge/contracts.ts';
import {graphGateScopes} from '../../forge/contracts.ts';
import type {ForgeRegistry} from '../../forge/registry.ts';
import {graphDocumentManifest, type GraphDocument} from '../../forge/graph-document.ts';
import {
    costIssues,
    effectAllowed,
    effectRestored,
    effectEndOnLimit,
    effectIssues,
    effectReapplyMembers,
    effectStackingReapply,
    endOnCovers,
    gateAmountPorts,
    gateIsScoped,
    gateIssues,
    gateScopeDefault,
    type CardOptionIssue
} from '../../forge/card-options.ts';
import {nodeCopy, nodePortLabel, nodeTerm} from '../../forge/logic-node-copy.ts';
import {statusProfile, statusRemovalDefault} from '../../forge/status-profiles.ts';
import {secondsText} from '../../forge/tick-time.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {isFiniteNumber} from '../../forge/json.ts';

/** The options block a card carries beside its ports, the rows its editor shows and the one line that sums it up.
 *  A card, the inspector and the problem list all read these, so every surface lists the same fields and refusals. */
export type CardOptionBlock = 'gate' | 'effect';
type OptionRegistry = Pick<ForgeRegistry, 'getCapability' | 'listCapabilities' | 'listBindings'>;

/** The option fields counted in simulation ticks: the document and the plan keep ticks, while the author
 *  reads and writes them in seconds through the one tick-rate constant (`forge/tick-time.ts`). */
export const tickOptionFields: ReadonlySet<string> = new Set(['reset_delay', 'cooldown', 'debounce', 'duration', 'interval']);

/** A trigger card carries gate options. An action card offers the effect only where it makes a lasting effect: a host action
 *  (the runtime keeps the clock) whose binding the runtime manifest lists with a restore callback (`restores`, read through
 *  `cardEffectRestored`). A card that already carries an effect keeps showing it, so what compiles stays in sight and can be cleared. */
export function cardOptionBlock(meta: CapabilityDefinition | undefined, node?: Pick<ForgeGraphNode, 'effect'>, restores = false): CardOptionBlock | null {
    if (meta?.kind === 'trigger' && meta.graph) return 'gate';
    return effectAllowed(meta) && (restores || node?.effect !== undefined) ? 'effect' : null;
}
/** Whether this card's binding keeps a restore callback, from the document's runtime manifest. */
export const cardEffectRestored = (document: GraphDocument, node: Pick<ForgeGraphNode, 'bindingId'>): boolean =>
    effectRestored(graphDocumentManifest(document), node.bindingId);
const optionText = (key: string, params: Record<string, unknown> = {}) => t('logicShell.' + key, params);
/** A field's name in player language. A cost group's two fields are named from the same family,
 *  so a refusal reads the same way whichever block it is about. */
export const cardOptionLabel = (block: CardOptionBlock | 'cost', field: string) => optionText(`optionField.${block}.${field}`);
/** An enum member of an option (a gate scope, a reapply policy), named through the node option copy. */
const cardOptionMember = (block: CardOptionBlock, field: string, member: string) => nodeTerm('option', `${block}.${field}.${member}`);
/** One member of a shared policy set, named where a card already names it: the reapply row offers the
 *  `stack_policy` members and the removal row the `status_removal` ones, while the immunity policy is
 *  named by the parameter that carries it (`forge.action.combat.stagger`) — the effect block has no
 *  immunity field, because an immune receiver is a fact about the status, not about one write. */
function policyMember(set: 'stack_policy' | 'status_immunity' | 'status_removal', member: string): string {
    if (set === 'stack_policy') return cardOptionMember('effect', 'reapply', member);
    if (set === 'status_removal') return cardOptionMember('effect', 'removal', member);
    return nodeTerm('option', 'immunity_policy.' + member);
}

/** Only a trigger something binds can end an effect; one it can end the effect on covers every entity kind the action receives. */
function endOnChoices(meta: CapabilityDefinition, registry: OptionRegistry): CapabilityDefinition[] {
    return registry
        .listCapabilities()
        .filter(row => row.kind === 'trigger' && !!row.graph && registry.listBindings(row.id).length > 0 && endOnCovers(row.graph, meta.graph));
}
const boundTrigger = (registry: OptionRegistry) => (id: string) => (registry.listBindings(id).length ? registry.getCapability(id) : undefined);

/** Every refusal of the card's options, in the loader's order; empty for a card with none. */
export function cardOptionIssues(node: ForgeGraphNode, meta: CapabilityDefinition | undefined, registry: OptionRegistry, restores: boolean): CardOptionIssue[] {
    const block = cardOptionBlock(meta, node, restores);
    if (block === 'gate' && node.gate !== undefined) return gateIssues(node.gate, meta!.graph);
    if (block === 'effect' && node.effect !== undefined) return effectIssues(node.effect, meta, boundTrigger(registry), restores);
    return [];
}
/** One refusal said for the author: which field, and what it must be. */
export function cardOptionIssueText(issue: CardOptionIssue): string {
    return optionText('optionIssue.' + issue.code, {field: issue.field ? cardOptionLabel(issue.block, issue.field) : ''});
}

type CardOptionEditor = 'number' | 'percentage' | 'enum' | 'boolean' | 'port';
/** One editable row. `parameter` is the value contract the shared card field reads; a `port` row names a trigger output. */
export type CardOptionRow =
    | {
          kind: 'field';
          block: CardOptionBlock;
          field: string;
          editor: CardOptionEditor;
          parameter: GraphParameter;
          value: JsonValue | undefined;
          choices?: {value: string; label: string}[];
      }
    | {kind: 'end-on'; trigger: string; label: string}
    | {kind: 'end-on-add'; choices: {value: string; label: string}[]}
    /** The "every time from the Nth" preset over `skip_count`: it shows N and writes N-1. `note` is set on the trigger zone's
     *  own events, where the gate counts every entry whoever makes it, so counting players only is the zone's own filter. */
    | {kind: 'skip-from'; parameter: GraphParameter; value: number | undefined; note: boolean}
    /** What the chosen status itself declares (`catalog/…/statusProfiles`): the one line that tells the
     *  author an immune receiver and the stacking policy are the status's own business, not a card field. */
    | {kind: 'profile'; text: string}
    /** One object or group in the trigger's source list, and the row that adds one. Offered on a trigger whose
     *  events name an object, because only those can be told apart by object. */
    | {kind: 'source'; value: string}
    | {kind: 'source-add'};

const parameter = (
    block: CardOptionBlock,
    field: string,
    type: GraphParameter['type'],
    values?: readonly string[],
    options: {set?: GraphParameter['set']; required?: boolean} = {}
): GraphParameter => ({
    id: `${block}.${field}`,
    type,
    role: 'structural',
    required: options.required ?? (type !== 'integer' && type !== 'number'),
    ...(tickOptionFields.has(field) ? {unit: 'tick'} : {}),
    ...(options.set ? {set: options.set} : {}),
    ...(values ? {values} : {})
});

/** The rows the editor lists, in contract order. A field that only reads another one (an offset reads the count, a cap reads a
 *  stacking reapply) appears once that one is set, and a choice lists only what the contract allows here: the per-instance
 *  scope where the behaviour hangs on an object, and the reapply policies of the shared set. */
export function cardOptionRows(
    node: ForgeGraphNode,
    meta: CapabilityDefinition,
    registry: OptionRegistry,
    hosted: boolean,
    restores: boolean
): CardOptionRow[] {
    const block = cardOptionBlock(meta, node, restores);
    if (!block) return [];
    const rows: CardOptionRow[] = [];
    const field = (
        name: string,
        editor: CardOptionEditor,
        type: GraphParameter['type'],
        value: JsonValue | undefined,
        values?: readonly string[],
        choices?: {value: string; label: string}[],
        options?: {set?: GraphParameter['set']; required?: boolean}
    ) => rows.push({kind: 'field', block, field: name, editor, parameter: parameter(block, name, type, values, options), value, ...(choices ? {choices} : {})});
    if (block === 'gate') {
        const gate = node.gate ?? {},
            amounts = gateAmountPorts(meta.graph);
        field('accumulate', 'number', 'integer', gate.accumulate);
        if (gate.accumulate !== undefined) {
            if (amounts.length)
                field(
                    'accumulate_amount',
                    'port',
                    'string',
                    gate.accumulate_amount,
                    undefined,
                    amounts.map(port => ({value: port.id, label: nodePortLabel(port, node.capabilityId)}))
                );
            field('threshold_offset', 'number', 'integer', gate.threshold_offset);
            field('reset_delay', 'number', 'integer', gate.reset_delay);
        }
        rows.push({
            kind: 'skip-from',
            parameter: {id: 'gate.skip_from', type: 'integer', role: 'structural', required: false},
            value: number(gate.skip_count) ? gate.skip_count + 1 : undefined,
            note: meta.id.startsWith('forge.trigger.spatial.')
        });
        field('max_count', 'number', 'integer', gate.max_count);
        field('cooldown', 'number', 'integer', gate.cooldown);
        field('debounce', 'number', 'integer', gate.debounce);
        // The scope shows what the compiler will write when the card names none. A per-shot scope is offered only
        // where the trigger's own fact carries that identity, because nothing else can book one.
        if (gateIsScoped(gate))
            field(
                'scope',
                'enum',
                'enum',
                gate.scope ?? gateScopeDefault(meta.graph),
                graphGateScopes.filter(scope => scope !== 'instance' || hosted).filter(scope => scope !== 'shot' || meta.graph?.factIdentity === 'shot')
            );
        // Authors enter and read chance as a percentage; the document and runtime contract keep
        // the canonical 0–1 value. The inspector converts back when it commits the row.
        field('probability', 'percentage', 'number', number(gate.probability) ? gate.probability * 100 : gate.probability);
        field('once', 'boolean', 'boolean', gate.once ?? false);
        if (meta.graph?.outputs.some(port => port.type === 'entity')) {
            for (const value of gate.source ?? []) rows.push({kind: 'source', value});
            rows.push({kind: 'source-add'});
        }
        return rows;
    }
    const effect = node.effect ?? {};
    field('duration', 'number', 'integer', effect.duration);
    field('interval', 'number', 'integer', effect.interval);
    if (effect.interval !== undefined) field('interval_immediate', 'boolean', 'boolean', effect.interval_immediate ?? false);
    field('reapply', 'enum', 'enum', effect.reapply ?? 'refresh', effectReapplyMembers);
    if (effectStackingReapply.includes(effect.reapply ?? 'refresh')) field('max_stacks', 'number', 'integer', effect.max_stacks);
    // The declared status this write is, and how that instance ends. The removal row shows what the
    // compiler will write when the card names none: the status profile's own declaration, which is
    // also the one line under it — an immune receiver and the stacking policy belong to the status.
    field('status', 'enum', 'enum', effect.status, undefined, undefined, {set: 'status_kind', required: false});
    if (effect.status !== undefined) {
        field('removal', 'enum', 'enum', effect.removal ?? statusRemovalDefault(effect.status), undefined, undefined, {set: 'status_removal', required: false});
        const profile = statusProfile(effect.status);
        if (profile)
            rows.push({
                kind: 'profile',
                text: optionText('optionStatusProfile', {
                    immunity: policyMember('status_immunity', profile.immunity),
                    stack: policyMember('stack_policy', profile.stack),
                    removal: policyMember('status_removal', profile.removal)
                })
            });
    }
    const chosen = effect.end_on ?? [];
    for (const id of chosen) {
        const row = registry.getCapability(id);
        rows.push({kind: 'end-on', trigger: id, label: row ? nodeCopy(row).name : id});
    }
    const choices = endOnChoices(meta, registry)
        .filter(row => !chosen.includes(row.id))
        .map(row => ({value: row.id, label: nodeCopy(row).name}));
    if (chosen.length < effectEndOnLimit && choices.length) rows.push({kind: 'end-on-add', choices});
    if (meta.graph?.recipients?.handle) field('cancel', 'boolean', 'boolean', effect.cancel ?? false);
    return rows;
}

const number = (value: unknown): value is number => isFiniteNumber(value);
/** The options one fact at a time: "每 0.2 秒最多一次", "50% 概率". A card has one line for them, so it
 *  joins these; anywhere with room for a list — the tooltip above the card — reads the facts themselves.
 *  Times read as seconds because that is the unit the author wrote them in; the document keeps ticks. */
export function cardOptionSummaryParts(node: ForgeGraphNode, meta: CapabilityDefinition): string[] {
    const block = cardOptionBlock(meta, node),
        parts: string[] = [];
    if (block === 'gate' && node.gate) {
        const gate = node.gate,
            amount = gateAmountPorts(meta.graph).find(port => port.id === gate.accumulate_amount);
        if (number(gate.accumulate))
            parts.push(
                amount
                    ? optionText('gateSummary.accumulateAmount', {port: nodePortLabel(amount, node.capabilityId), count: gate.accumulate})
                    : optionText('gateSummary.accumulate', {count: gate.accumulate})
            );
        if (number(gate.accumulate) && number(gate.threshold_offset) && gate.threshold_offset > 0)
            parts.push(optionText('gateSummary.offset', {count: gate.threshold_offset}));
        if (number(gate.accumulate) && number(gate.reset_delay) && gate.reset_delay > 0)
            parts.push(optionText('gateSummary.reset', {seconds: secondsText(gate.reset_delay)}));
        if (number(gate.skip_count) && gate.skip_count > 0) parts.push(optionText('gateSummary.skip', {count: gate.skip_count + 1}));
        if (number(gate.max_count)) parts.push(optionText('gateSummary.maxCount', {count: gate.max_count}));
        if (number(gate.cooldown)) parts.push(optionText('gateSummary.cooldown', {seconds: secondsText(gate.cooldown)}));
        if (number(gate.debounce)) parts.push(optionText('gateSummary.debounce', {seconds: secondsText(gate.debounce)}));
        if (number(gate.probability)) parts.push(optionText('gateSummary.chance', {percent: Math.round(gate.probability * 1000) / 10}));
        if (gate.once === true) parts.push(optionText('gateSummary.once'));
        if (gate.source?.length) parts.push(optionText('gateSummary.source', {count: gate.source.length}));
        if (gateIsScoped(gate))
            parts.push(optionText('gateSummary.scope', {scope: cardOptionMember('gate', 'scope', gate.scope ?? gateScopeDefault(meta.graph))}));
    }
    if (block === 'effect' && node.effect) {
        const effect = node.effect;
        if (number(effect.duration)) parts.push(optionText('effectSummary.duration', {seconds: secondsText(effect.duration)}));
        if (number(effect.interval))
            parts.push(optionText(effect.interval_immediate ? 'effectSummary.intervalNow' : 'effectSummary.interval', {seconds: secondsText(effect.interval)}));
        parts.push(optionText('effectSummary.reapply', {policy: cardOptionMember('effect', 'reapply', effect.reapply ?? 'refresh')}));
        if (number(effect.max_stacks)) parts.push(optionText('effectSummary.stacks', {count: effect.max_stacks}));
        if (effect.end_on?.length) parts.push(optionText('effectSummary.endOn', {count: effect.end_on.length}));
        if (effect.status) parts.push(optionText('effectSummary.status', {status: cardOptionMember('effect', 'status', effect.status)}));
        if (effect.cancel === true) parts.push(optionText('effectSummary.cancel'));
    }
    if (parts[0]) parts[0] = parts[0].charAt(0).toUpperCase() + parts[0].slice(1);
    return parts;
}
/** The same options as the one line a card has room for. Empty when the card names none. */
export const cardOptionSummary = (node: ForgeGraphNode, meta: CapabilityDefinition): string => cardOptionSummaryParts(node, meta).join(' · ');

/** Whether this capability's cards carry the cost group: a host action pays, and nothing else does. */
export const cardCostAllowed = (meta: CapabilityDefinition | undefined): boolean => effectAllowed(meta);
/** Every refusal of a card's cost group, in the loader's order; empty for a card that carries none. */
export function cardCostIssues(node: ForgeGraphNode, meta: CapabilityDefinition | undefined): CardOptionIssue[] {
    return node.cost !== undefined ? costIssues(node.cost, meta) : [];
}
/** The cost group as one line of plain words: "2 个物品 · 1 个工具" is two declared resources and their
 *  amounts. The reference's own id and revision stay in the inspector, which resolves the catalogue name. */
export function cardCostSummary(cost: GraphCost | undefined): string {
    return (cost?.cost ?? [])
        .map(item => optionText('costSummary.item', {amount: String(item.amount), kind: nodeTerm('resourceKind', item.resource.resourceKind)}))
        .join(' · ');
}
