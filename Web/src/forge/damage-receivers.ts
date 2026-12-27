/** What each receiver's own native entry takes of the damage card, so a card that names a damage type its receiver does
 *  not take is refused while the author edits instead of at the game. One table per receiver kind, kept equal to the
 *  providers: players `PlayerCommandActions.TryRoute`, enemies `EnemyModule.DamageKindNames`, doors `DoorActionCommands.NativeDamage`
 *  (a weak door's entry carries a damage enum, so it only takes a few fixed amounts per type, not a free number). */
const damageKindsByReceiver: Readonly<Partial<Record<GraphEntityKind, readonly string[]>>> = {
    'gtfo.player': ['direct', 'melee', 'tentacle', 'projectile', 'explosion', 'fall', 'dot'],
    'gtfo.enemy': ['direct', 'melee', 'explosion', 'dot', 'shrapnel', 'collision', 'fall', 'environment', 'reflection'],
    'gtfo.map_object.door': ['direct', 'melee', 'explosion']
};
/** The amounts a door takes, per damage type: the fixed values its native damage enum maps to. */
export const doorDamageAmounts: Readonly<Record<string, readonly number[]>> = {direct: [1, 2], melee: [0.5, 1.5, 4], explosion: [100]};

/** The amounts a damage card may pick from when a door is among its receivers: the tiers of its literal damage type, or undefined when that is not known. */
export const doorAmountTiers = (receivers: readonly GraphEntityKind[] | undefined, damageKind: unknown): readonly number[] | undefined =>
    receivers?.includes('gtfo.map_object.door') && typeof damageKind === 'string' ? doorDamageAmounts[damageKind] : undefined;

/** The damage types one receiver kind takes; undefined for a kind this table has no verdict on. */
export const receiverDamageKinds = (kind: GraphEntityKind): readonly string[] | undefined => damageKindsByReceiver[kind];

/** The first thing wrong between a damage card's literal damage type and amount and the kinds it receives, or null:
 *  `kind` a receiver that does not take the type, or `amount` a door that does not take the amount. */
export function damageReceiverProblem(
    receivers: readonly GraphEntityKind[] | undefined,
    damageKind: unknown,
    amount: unknown
): {problem: 'kind'; receiver: GraphEntityKind; allowed: readonly string[]} | {problem: 'amount'; amounts: readonly number[]} | null {
    if (!receivers || typeof damageKind !== 'string') return null;
    for (const receiver of receivers) {
        const allowed = receiverDamageKinds(receiver);
        if (allowed && !allowed.includes(damageKind)) return {problem: 'kind', receiver, allowed};
    }
    const amounts = doorDamageAmounts[damageKind];
    if (receivers.includes('gtfo.map_object.door') && amounts && typeof amount === 'number' && !amounts.includes(amount)) return {problem: 'amount', amounts};
    return null;
}
import type {GraphEntityKind} from './generated/wire.ts';
