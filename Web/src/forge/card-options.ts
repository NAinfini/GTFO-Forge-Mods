import {graphEnumSets, graphResourceKinds} from './generated/wire.ts';
import type {
    CapabilityDefinition,
    CapabilityGraphContract,
    GraphCost,
    GraphCostItem,
    GraphEffect,
    GraphGate,
    GraphGateScope,
    GraphPort,
    JsonValue
} from './contracts.ts';
import {graphCostFields, graphEffectFields, graphGateFields, graphGateScopes} from './contracts.ts';
import {assignableGraphPorts} from './graph-schema.ts';
import {isFiniteNumber, isRecord} from './json.ts';
import type {ForgeEngineManifest} from './runtime-contracts.ts';

/** The card options a trigger and an action carry beside their ports (FORGE-FRAMEWORK §3.2):
 *  `gate` on a trigger's entrypoint, `effect` on an action's step and `cost` on a host action's step.
 *  Every check here is the runtime loader's own rule under the loader's own refusal code
 *  (`TriggerGateContract.Parse`, `EffectOptions.Parse`, `CostOptions.Parse`, `RuntimePlan` action
 *  shape), so a card, the validation banner and the compiler all refuse the same block the same way
 *  before the game would. What only a compile can know — the plan's mount targets — is left to the
 *  compiler. */

/** One refusal of one option: the block, the field it names ('' for the block itself) and the code. */
export interface CardOptionIssue {
    block: 'gate' | 'effect' | 'cost';
    field: string;
    code: string;
}

/** `reapply` is spelled with the shared `stack_policy` set, in its order. */
export const effectReapplyMembers: readonly string[] = graphEnumSets.stack_policy;
/** The two reapply members that add a layer and so need a `max_stacks` cap. */
export const effectStackingReapply: readonly string[] = ['add', 'independent'];
export const effectEndOnLimit = 8;
/** The loader's own ceiling on one cost declaration (`CostOptions.MaximumItems`). */
export const costMaximumItems = 16;
const scopedGateFields = ['accumulate', 'skip_count', 'max_count', 'cooldown'] as const;

const plain = (value: unknown): value is Record<string, JsonValue> => isRecord(value);
/** An explicit null is the same as leaving the field out, as the runtime reads it. */
const present = (block: Record<string, JsonValue>, field: string) => block[field] !== undefined && block[field] !== null;
const whole = (value: unknown, minimum: number) => typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum;

/** The event outputs an `accumulate_amount` may name: the trigger's own single whole numbers. The runtime counts
 *  whole amounts only and refuses a fractional one, so a decimal output could never fill the count. */
export function gateAmountPorts(trigger: CapabilityGraphContract | undefined): GraphPort[] {
    return (trigger?.outputs ?? []).filter(port => port.type === 'integer' && (port.cardinality ?? 'one') === 'one');
}
/** Whether a gate books anything against a subject, which is exactly when it needs a scope. */
export function gateIsScoped(gate: GraphGate | undefined): boolean {
    return !!gate && scopedGateFields.some(field => gate[field] !== undefined && gate[field] !== null);
}
/** The scope the compiler writes when the card named none (plan §3.4: by card kind). The runtime books a
 *  per-player gate against the event's `instigator` and refuses an event that names no player, so a trigger is
 *  player-caused exactly when every one of its events carries a player instigator: the port is a player's
 *  alone and can be neither empty nor absent. Every other trigger counts once for the level. */
export function gateScopeDefault(trigger: CapabilityGraphContract | undefined): GraphGateScope {
    const instigator = trigger?.outputs.find(port => (port.id === 'instigator' || port.actorRole === 'instigator') && port.type === 'entity');
    return instigator?.entityKinds?.every(kind => kind === 'gtfo.player') && !instigator.nullable && !instigator.optional ? 'player' : 'level';
}

/** Every refusal the loader would give this trigger's `gate`, in its own order. The bounds below are the loader's own
 *  (`TriggerGates.Parse`, each with a named code): a count cannot be negative or fractional, a threshold or a debounce
 *  window below one never accumulates or never waits, a probability outside (0, 1] is not one, and no counter passes
 *  the largest exactly representable whole number. None of them is a game limit and none moves a value. */
export function gateIssues(input: unknown, trigger: CapabilityGraphContract | undefined): CardOptionIssue[] {
    const issue = (field: string, code: string): CardOptionIssue => ({block: 'gate', field, code});
    if (!plain(input)) return [issue('', 'gate-shape')];
    const unknown = Object.keys(input).filter(key => !(graphGateFields as readonly string[]).includes(key));
    if (unknown.length) return unknown.map(key => issue(key, 'unknown-field'));
    const gate = input,
        issues: CardOptionIssue[] = [],
        has = (field: string) => present(gate, field);
    if (has('accumulate') && !whole(gate.accumulate, 1)) issues.push(issue('accumulate', 'gate-count'));
    if (has('accumulate_amount')) {
        const port = gate.accumulate_amount;
        if (typeof port !== 'string' || !port.trim() || !has('accumulate') || !gateAmountPorts(trigger).some(row => row.id === port))
            issues.push(issue('accumulate_amount', 'gate-amount'));
    }
    if (
        has('threshold_offset') &&
        (!whole(gate.threshold_offset, 0) ||
            ((gate.threshold_offset as number) > 0 && !has('accumulate')) ||
            (whole(gate.accumulate, 1) && (gate.threshold_offset as number) >= (gate.accumulate as number)))
    )
        issues.push(issue('threshold_offset', 'gate-offset'));
    if (has('reset_delay') && !whole(gate.reset_delay, 0)) issues.push(issue('reset_delay', 'gate-reset-delay'));
    if (has('skip_count') && !whole(gate.skip_count, 0)) issues.push(issue('skip_count', 'gate-count'));
    if (has('max_count') && !whole(gate.max_count, 0)) issues.push(issue('max_count', 'gate-count'));
    // A cooldown of zero is a cooldown that never holds a card back; the loader keeps it (TriggerGates.Parse).
    if (has('cooldown') && !whole(gate.cooldown, 0)) issues.push(issue('cooldown', 'gate-count'));
    if (has('debounce') && !whole(gate.debounce, 1)) issues.push(issue('debounce', 'gate-debounce'));
    if (has('scope')) {
        if (!(graphGateScopes as readonly unknown[]).includes(gate.scope) || !gateIsScoped(gate as GraphGate)) issues.push(issue('scope', 'gate-scope'));
        // A per-shot gate is only bookable on a trigger whose own fact carries a shot identity, and the loader
        // refuses the plan otherwise; the editor reports the same refusal before the game would.
        else if (gate.scope === 'shot' && trigger?.factIdentity !== 'shot') issues.push(issue('scope', 'gate-scope'));
    }
    if (has('probability') && !(isFiniteNumber(gate.probability) && gate.probability > 0 && gate.probability <= 1))
        issues.push(issue('probability', 'gate-probability'));
    if (has('once') && typeof gate.once !== 'boolean') issues.push(issue('once', 'gate-once'));
    if (
        has('source') &&
        !(
            Array.isArray(gate.source) &&
            gate.source.length > 0 &&
            gate.source.every(item => typeof item === 'string' && item.length > 0) &&
            new Set(gate.source).size === gate.source.length
        )
    )
        issues.push(issue('source', 'gate-source'));
    // A block that names nothing is refused rather than kept as a no-op (a `once` of false names nothing).
    if (
        !issues.length &&
        !graphGateFields.some(
            field =>
                has(field) &&
                !(field === 'once' && gate.once === false) &&
                !(field === 'threshold_offset' && gate.threshold_offset === 0) &&
                !(field === 'reset_delay' && gate.reset_delay === 0)
        )
    )
        issues.push(issue('', 'gate-empty'));
    return issues;
}

/** Whether a trigger can end this action early: its subject kinds cover every kind the action receives. */
export function endOnCovers(trigger: CapabilityGraphContract | undefined, action: CapabilityGraphContract | undefined): boolean {
    if (action?.recipients?.target !== 'entity') return false;
    const subject = trigger?.outputs.find(port => port.id === trigger.subject);
    const recipient = action?.inputs.find(port => port.id === action.recipients?.input);
    if (subject?.type !== 'entity' || recipient?.type !== 'entity') return false;
    // Compare kinds, not collection widths or presence. Empty/absent event subjects do not end an
    // effect; any present subject can match any recipient. Missing kinds mean ANY, never no kinds.
    return assignableGraphPorts(
        {id: 'recipient', type: 'entity', entityKinds: recipient.entityKinds},
        {id: 'subject', type: 'entity', entityKinds: subject.entityKinds}
    );
}
/** Whether an action may carry an effect or a cost group at all: only a host action keeps a clock replicas agree with
 *  and charges a resource. */
export function effectAllowed(capability: CapabilityDefinition | undefined): boolean {
    return capability?.kind === 'action' && capability.graph?.execution === 'host';
}

/** Whether the runtime manifest declares a restore callback for this binding: only such an action keeps a lasting effect. */
export const effectRestored = (manifest: Pick<ForgeEngineManifest, 'effectRestores'>, bindingId: string): boolean =>
    manifest.effectRestores?.includes(bindingId) === true;

/** Every refusal the loader would give this action's `effect`, in its own order. `trigger` looks up an
 *  `end_on` ability in the same registry, and answers only a trigger something binds. `restores` is whether the
 *  card's binding keeps a restore callback (`effectRestored`); left out where no manifest is at hand. */
export function effectIssues(
    input: unknown,
    action: CapabilityDefinition | undefined,
    trigger: (id: string) => CapabilityDefinition | undefined,
    restores?: boolean
): CardOptionIssue[] {
    const issue = (field: string, code: string): CardOptionIssue => ({block: 'effect', field, code});
    if (!effectAllowed(action)) return [issue('', 'effect-tier')];
    if (!plain(input)) return [issue('', 'effect-shape')];
    const unknown = Object.keys(input).filter(key => !(graphEffectFields as readonly string[]).includes(key));
    if (unknown.length) return unknown.map(key => issue(key, 'unknown-field'));
    const effect = input,
        issues: CardOptionIssue[] = [],
        has = (field: string) => present(effect, field);
    if (!whole(effect.duration, 1)) issues.push(issue('duration', 'effect-duration'));
    const reapply = has('reapply') ? effect.reapply : 'refresh';
    if (typeof reapply !== 'string' || !effectReapplyMembers.includes(reapply)) issues.push(issue('reapply', 'effect-reapply'));
    const stacking = typeof reapply === 'string' && effectStackingReapply.includes(reapply);
    if (has('max_stacks') ? !stacking || !whole(effect.max_stacks, 1) : stacking) issues.push(issue('max_stacks', 'effect-stacks'));
    if (has('interval') && !whole(effect.interval, 1)) issues.push(issue('interval', 'effect-interval'));
    // An action nothing undoes changes nothing to give back, so its effect can only repeat it for the duration.
    else if (restores === false && !has('interval')) issues.push(issue('interval', 'effect-unsupported'));
    if (has('interval_immediate') && (typeof effect.interval_immediate !== 'boolean' || !has('interval')))
        issues.push(issue('interval_immediate', 'effect-interval'));
    if (has('end_on')) {
        const rows = effect.end_on;
        const valid =
            Array.isArray(rows) &&
            rows.length <= effectEndOnLimit &&
            rows.every(id => typeof id === 'string') &&
            new Set(rows).size === rows.length &&
            rows.every(id => {
                const row = trigger(id as string);
                return row?.kind === 'trigger' && endOnCovers(row.graph, action!.graph);
            });
        if (!valid) issues.push(issue('end_on', 'effect-end-on'));
    }
    if (has('cancel') && typeof effect.cancel !== 'boolean') issues.push(issue('cancel', 'effect-cancel'));
    else if (effect.cancel === true && !action!.graph!.recipients?.handle) issues.push(issue('cancel', 'effect-handle'));
    // The declared status this write is, and how that instance ends. `removal` is a property of the
    // status that was written, so it means nothing without one — nothing could ever read it.
    if (has('status') && (typeof effect.status !== 'string' || !graphEnumSets.status_kind.includes(effect.status as never)))
        issues.push(issue('status', 'effect-status'));
    if (has('removal')) {
        const status = typeof effect.status === 'string' && graphEnumSets.status_kind.includes(effect.status as never);
        if (!status) issues.push(issue('removal', 'effect-removal'));
        else if (typeof effect.removal !== 'string' || !graphEnumSets.status_removal.includes(effect.removal as never))
            issues.push(issue('removal', 'effect-removal'));
    }
    return issues;
}

const costItem = (raw: unknown): {item: GraphCostItem} | {code: string} => {
    const badShape = (): {code: string} => ({code: 'cost-shape'});
    if (!plain(raw)) return badShape();
    if (Object.keys(raw).some(key => key !== 'resource' && key !== 'amount')) return {code: 'unknown-field'};
    const resource = raw.resource;
    if (!plain(resource)) return badShape();
    if (Object.keys(resource).some(key => key !== 'resourceKind' && key !== 'id' && key !== 'revision')) return {code: 'unknown-field'};
    const row = resource as {resourceKind?: unknown; id?: unknown; revision?: unknown};
    if (typeof row.resourceKind !== 'string' || !graphResourceKinds.includes(row.resourceKind as never)) return {code: 'resource-kind'};
    if (
        typeof row.id !== 'string' ||
        !row.id.trim() ||
        row.id.length > 256 ||
        typeof row.revision !== 'string' ||
        !row.revision.trim() ||
        row.revision.length > 256
    )
        return {code: 'resource-kind'};
    if (typeof raw.amount !== 'number' || !Number.isSafeInteger(raw.amount) || raw.amount < 1) return {code: 'cost-amount'};
    return {
        item: {resource: {resourceKind: row.resourceKind as GraphCostItem['resource']['resourceKind'], id: row.id, revision: row.revision}, amount: raw.amount}
    };
};
/** Every refusal the loader would give this action's cost group, in its own order: the two fields
 *  appear as a pair, the list carries one to sixteen items in declaration order, and each item names a
 *  real resource kind once with a whole amount of at least one. */
export function costIssues(input: unknown, action: CapabilityDefinition | undefined): CardOptionIssue[] {
    const issue = (field: string, code: string): CardOptionIssue => ({block: 'cost', field, code});
    if (!effectAllowed(action)) return [issue('', 'cost-tier')];
    if (!plain(input)) return [issue('', 'cost-shape')];
    const unknown = Object.keys(input).filter(key => !(graphCostFields as readonly string[]).includes(key));
    if (unknown.length) return unknown.map(key => issue(key, 'unknown-field'));
    const cost = input,
        has = (field: string) => present(cost, field),
        policy = cost.cost_policy;
    if (has('cost_policy') && !(policy === 'none' || policy === 'require')) return [issue('cost_policy', 'cost-policy')];
    if (has('cost') && !has('cost_policy')) return [issue('cost', 'cost-policy')];
    if (policy === 'require' && !has('cost')) return [issue('cost_policy', 'cost-policy')];
    if (policy === 'none' && has('cost')) return [issue('cost', 'cost-policy')];
    if (!has('cost')) return [];
    if (!Array.isArray(cost.cost)) return [issue('cost', 'cost-shape')];
    const rows = cost.cost;
    if (rows.length < 1 || rows.length > costMaximumItems) return [issue('cost', 'cost-budget')];
    const issues: CardOptionIssue[] = [],
        seen = new Set<string>();
    for (const row of rows) {
        const read = costItem(row);
        if ('code' in read) {
            issues.push(issue('cost', read.code));
            continue;
        }
        const key = read.item.resource.resourceKind + '\0' + read.item.resource.id;
        if (seen.has(key)) issues.push(issue('cost', 'cost-duplicate'));
        else seen.add(key);
    }
    return issues;
}

/** The block with nulls, empty lists and the options that say nothing removed, fields in contract order;
 *  undefined when nothing is left. What the card stores and what the compiler writes. */
export function compactGate(gate: GraphGate | undefined): GraphGate | undefined {
    if (!gate) return undefined;
    const next: Record<string, JsonValue> = {};
    for (const field of graphGateFields) {
        const value = gate[field];
        if (value === undefined || value === null || (field === 'once' && value === false) || (Array.isArray(value) && !value.length)) continue;
        next[field] = value;
    }
    // What only a window reads goes with the window, and a scope with the last option booked against it.
    if (next.accumulate === undefined) {
        delete next.accumulate_amount;
        delete next.threshold_offset;
        delete next.reset_delay;
    }
    if (!gateIsScoped(next as GraphGate)) delete next.scope;
    return Object.keys(next).length ? (next as GraphGate) : undefined;
}
export function compactEffect(effect: GraphEffect | undefined): GraphEffect | undefined {
    if (!effect) return undefined;
    const next: Record<string, JsonValue> = {};
    for (const field of graphEffectFields) {
        const value = effect[field];
        if (
            value === undefined ||
            value === null ||
            ((field === 'cancel' || field === 'interval_immediate') && value === false) ||
            (Array.isArray(value) && !value.length)
        )
            continue;
        next[field] = structuredClone(value) as JsonValue;
    }
    if (next.interval === undefined) delete next.interval_immediate;
    // A cap belongs to a stacking reapply alone; switching to one that does not stack takes it away.
    if (!effectStackingReapply.includes(String(next.reapply ?? 'refresh'))) delete next.max_stacks;
    // A removal policy belongs to the status it ends; clearing the status takes it away.
    if (next.status === undefined) delete next.removal;
    return Object.keys(next).length ? (next as GraphEffect) : undefined;
}
/** The cost group with nulls and empty lists removed, the two fields in contract order; undefined when
 *  nothing is left. An empty list is what "no cost" already means, so it is never stored. */
export function compactCost(cost: GraphCost | undefined): GraphCost | undefined {
    if (!cost) return undefined;
    const policy = cost.cost_policy,
        items = cost.cost;
    if (policy === 'none') return {cost_policy: 'none'};
    const kept = (items ?? []).map(item => structuredClone(item) as GraphCostItem);
    return kept.length ? {cost_policy: 'require', cost: kept} : undefined;
}
