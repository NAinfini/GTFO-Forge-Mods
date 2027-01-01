import type {GraphEntityKind} from './generated/wire.ts';

/** What each receiver's own native entry takes of the damage card, so an input the entry refuses is reported while the
 *  author edits and compiles instead of at the game. One row per receiver kind, kept equal to the providers: players
 *  `PlayerCommandActions` (`TryRoute`, `AllowsNoInstigator`, `TakesHitOrigin`), enemies `EnemyModule.Damage`, doors
 *  `DoorActionCommands.HandleDamage`. `card-input-rules.test.ts` compares these rows with those sources. */
interface DamageReceiverRule {
    kinds: readonly string[];
    /** Damage types this receiver takes with no instigator wired. */
    unattributed: readonly string[];
    /** Optional inputs the entry has no argument for: any value there refuses the whole hit. */
    refused: readonly string[];
    /** Damage types that take a hit origin; absent when every type does. */
    originKinds?: readonly string[];
    /** Damage types whose entry has no weakspot or stagger argument, so only a multiplier of 1 passes. */
    multiplierless?: readonly string[];
    /** The numbers an input takes. `above` is exclusive, `min` and `max` are included. */
    ranges?: Readonly<Partial<Record<string, {above?: number; min?: number; max?: number}>>>;
    /** The entry takes a fixed set of amounts per damage type instead of a free number. */
    amounts?: Readonly<Record<string, readonly number[]>>;
}
const extras = ['limb', 'precision_multi', 'stagger_multi'];
/** The amounts a door takes, per damage type: the fixed values its native damage enum maps to. */
export const doorDamageAmounts: Readonly<Record<string, readonly number[]>> = {direct: [1, 2], melee: [0.5, 1.5, 4], explosion: [100]};
export const damageReceiverRules: Readonly<Partial<Record<GraphEntityKind, DamageReceiverRule>>> = {
    'gtfo.player': {
        kinds: ['direct', 'melee', 'tentacle', 'projectile', 'explosion', 'fall', 'dot'],
        unattributed: ['projectile', 'explosion', 'fall', 'dot'],
        refused: extras,
        originKinds: ['direct', 'melee', 'explosion'],
        ranges: {amount: {min: 0.000001, max: 1000000}}
    },
    'gtfo.enemy': {
        kinds: ['direct', 'melee', 'explosion', 'dot', 'shrapnel', 'collision', 'fall', 'environment', 'reflection'],
        unattributed: [],
        refused: [],
        multiplierless: ['explosion'],
        ranges: {amount: {min: 0}, limb: {min: -1}, precision_multi: {above: 0}, stagger_multi: {above: 0}}
    },
    'gtfo.map_object.door': {kinds: ['direct', 'melee', 'explosion'], unattributed: [], refused: extras, amounts: doorDamageAmounts}
};

/** The amounts a damage card may pick from when a door is among its receivers: the tiers of its literal damage type, or undefined when that is not known. */
export const doorAmountTiers = (receivers: readonly GraphEntityKind[] | undefined, damageKind: unknown): readonly number[] | undefined =>
    receivers?.includes('gtfo.map_object.door') && typeof damageKind === 'string' ? doorDamageAmounts[damageKind] : undefined;

/** Whether these receivers refuse the card with no instigator wired. An unknown damage type (wired, or left to the level) only
 *  counts for a receiver that takes no type without one. */
export const instigatorRequired = (receivers: readonly GraphEntityKind[] | undefined, damageKind: unknown): boolean =>
    !!receivers?.some(receiver => {
        const rule = damageReceiverRules[receiver];
        if (!rule) return false;
        if (!rule.unattributed.length) return true;
        return typeof damageKind === 'string' && rule.kinds.includes(damageKind) && !rule.unattributed.includes(damageKind);
    });

export type DamageProblem = {port: string; receiver: GraphEntityKind} & (
    | {problem: 'kind'; allowed: readonly string[]}
    | {problem: 'door-amount'; amounts: readonly number[]}
    | {problem: 'instigator'; allowed: readonly string[]}
    | {problem: 'refused'}
    | {problem: 'origin'; allowed: readonly string[]}
    | {problem: 'multiplier'}
    | {problem: 'range'; above?: number; min?: number; max?: number}
);

/** Everything a damage card's wires and typed values ask that its receivers do not take, one row per input. `given` says whether
 *  an input carries a wire or a value; `literal` is the typed value, undefined when the input is wired or empty. */
export function damageReceiverProblems(
    receivers: readonly GraphEntityKind[] | undefined,
    given: (port: string) => boolean,
    literal: (port: string) => unknown
): readonly DamageProblem[] {
    const found = new Map<string, DamageProblem>(),
        add = (problem: DamageProblem) => {
            if (!found.has(problem.port)) found.set(problem.port, problem);
        },
        damageKind = literal('damage_kind');
    for (const receiver of receivers ?? []) {
        const rule = damageReceiverRules[receiver];
        if (!rule) continue;
        const kind = typeof damageKind === 'string' && rule.kinds.includes(damageKind) ? damageKind : undefined;
        if (typeof damageKind === 'string' && !kind) add({port: 'damage_kind', receiver, problem: 'kind', allowed: rule.kinds});
        if (!given('instigator') && instigatorRequired([receiver], damageKind))
            add({port: 'instigator', receiver, problem: 'instigator', allowed: rule.unattributed});
        for (const port of rule.refused) if (given(port)) add({port, receiver, problem: 'refused'});
        if (kind && rule.originKinds && !rule.originKinds.includes(kind) && given('hit_origin'))
            add({port: 'hit_origin', receiver, problem: 'origin', allowed: rule.originKinds});
        if (kind && rule.multiplierless?.includes(kind))
            for (const port of ['precision_multi', 'stagger_multi']) {
                const value = literal(port);
                if (typeof value === 'number' && value !== 1) add({port, receiver, problem: 'multiplier'});
            }
        for (const [port, range] of Object.entries(rule.ranges ?? {})) {
            const value = literal(port);
            if (typeof value !== 'number' || !range) continue;
            if (value <= (range.above ?? -Infinity) || value < (range.min ?? -Infinity) || value > (range.max ?? Infinity))
                add({port, receiver, problem: 'range', ...range});
        }
        const amounts = kind ? rule.amounts?.[kind] : undefined,
            amount = literal('amount');
        if (amounts && typeof amount === 'number' && !amounts.includes(amount)) add({port: 'amount', receiver, problem: 'door-amount', amounts});
    }
    return [...found.values()];
}
