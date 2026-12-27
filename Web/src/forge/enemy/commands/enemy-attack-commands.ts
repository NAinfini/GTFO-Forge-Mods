import {z} from 'zod';
import {CommandFailure} from '../../lib/page-commands.ts';
import type {JsonValue} from '../../contracts.ts';
import {attachBehavior, emptyBehaviorLibrary, removeBehavior, replaceBehaviorDocument} from '../../behavior-library.ts';
import {writeBehaviorInputValue} from '../../graph-document.ts';
import {enemyReference, sourceEnemyId} from '../enemy-authoring-fields.ts';
import type {NativeEnemyAbility} from '../enemy-authoring-reference.ts';
import {attackCardOf, attackSlotValues, attackStartingRow} from '../enemy-attack-forms.ts';
import {draftAttacks, writeAttacks} from '../enemy-attack-list.ts';
import {ENEMY_ATTACK_EFFECTS, ENEMY_DAMAGED_REGENERATION_TEMPLATE, mountedEffects} from '../enemy-attack-effects.ts';
import type {EnemyDraft} from '../enemy-editor-model.ts';
import {notFound, replaceDraft, type EnemyCommand, type EnemyCommandDraft, type EnemyCommandEnv} from './enemy-command-context.ts';
import {errorMessage} from '../../json.ts';

// 攻击页的命令：攻击方式列表（加、删、挪、启用、冷却、槽位、使用条件）与攻击附带效果（开关与数值）。

const indexParam = z.number().int().min(0).describe("Number of the attack in the enemy's attack list, counted from 0, as enemy_attacks lists them");

function rowsOf(draft: EnemyCommandDraft, env: EnemyCommandEnv): NativeEnemyAbility[] {
    return draftAttacks(draft, env.prototype).map(row => structuredClone(row));
}
function attackAt(rows: readonly NativeEnemyAbility[], index: number): NativeEnemyAbility {
    const row = rows[index];
    if (!row) throw notFound('Attack number ' + index + ' (the enemy has ' + rows.length + ' attacks, numbered from 0; read them with enemy_attacks)', 'index');
    return row;
}
function writeRows(draft: EnemyCommandDraft, env: EnemyCommandEnv, rows: readonly NativeEnemyAbility[]) {
    replaceDraft(draft, writeAttacks(draft, env.prototype, rows as unknown as JsonValue, env.now()).draft);
}

const addAttack: EnemyCommand = {
    id: 'enemy.addAttack',
    workshop: 'enemy',
    summary:
        'Give the enemy another attack, copied from how the game uses it (cooldown, slot and conditions as in the original). The new attack is last in the list. Attack ids come from enemy_attacks.',
    params: z.strictObject({attack: z.string().describe('Id of an attack, exactly as enemy_attacks lists it under addable')}),
    example: {attack: 'StrikerMelee'},
    run: (draft, args: {attack: string}, env) => {
        const card = attackCardOf(args.attack),
            ownId = sourceEnemyId(env.prototype, draft.sourceVariant);
        if (!card) throw notFound('Attack ' + args.attack + ' (look attacks up with enemy_attacks)', 'attack');
        const rows = rowsOf(draft, env);
        writeRows(draft, env, [...rows, attackStartingRow(card, ownId)]);
        return {index: rows.length};
    }
};
const removeAttack: EnemyCommand = {
    id: 'enemy.removeAttack',
    workshop: 'enemy',
    summary:
        'Take an attack off the enemy. Settings that belong only to that kind of attack (spawn counts, fog ball, pounce values) go with it. The attacks after it move up one number.',
    params: z.strictObject({index: indexParam}),
    example: {index: 0},
    run: (draft, args: {index: number}, env) => {
        const rows = rowsOf(draft, env);
        attackAt(rows, args.index);
        writeRows(
            draft,
            env,
            rows.filter((_, at) => at !== args.index)
        );
        return {removed: args.index};
    }
};
const moveAttack: EnemyCommand = {
    id: 'enemy.moveAttack',
    workshop: 'enemy',
    summary: 'Move an attack to another place in the list (the list order is the order the game tries them).',
    params: z.strictObject({index: indexParam, to: indexParam.describe('The number it should have afterwards, counted from 0')}),
    example: {index: 1, to: 0},
    run: (draft, args: {index: number; to: number}, env) => {
        const rows = rowsOf(draft, env),
            row = attackAt(rows, args.index);
        attackAt(rows, args.to);
        rows.splice(args.index, 1);
        rows.splice(args.to, 0, row);
        writeRows(draft, env, rows);
        return {index: args.to};
    }
};
const setAttack: EnemyCommand = {
    id: 'enemy.setAttack',
    workshop: 'enemy',
    summary:
        'Change one attack: switch it on or off (enabled), set its cooldown in seconds, or move it to another slot (any slot enemy_attacks lists; a slot the game never used for this attack needs testing in game). Give at least one.',
    params: z.strictObject({
        index: indexParam,
        enabled: z.boolean().describe('false switches the attack off without removing it').optional(),
        cooldown: z.number().describe('Seconds between uses; a negative number means no cooldown').optional(),
        slot: z.number().int().describe('Slot number, from the slots enemy_attacks lists for this attack').optional()
    }),
    example: {index: 0, cooldown: 3},
    run: (draft, args: {index: number; enabled?: boolean; cooldown?: number; slot?: number}, env) => {
        if (args.enabled === undefined && args.cooldown === undefined && args.slot === undefined)
            throw new CommandFailure('BAD_ARGS', 'Give at least one of enabled, cooldown, slot', 'enabled');
        const rows = rowsOf(draft, env),
            row = attackAt(rows, args.index);
        if (args.slot !== undefined) {
            const slots = attackSlotValues();
            if (!slots.includes(args.slot))
                throw new CommandFailure(
                    'INVALID',
                    'slot must be one of ' + slots.join(', ') + ' (the game cannot build an enemy with any other slot)',
                    'slot'
                );
            row.AbilityType = args.slot;
        }
        if (args.enabled !== undefined) row.Enabled = args.enabled;
        if (args.cooldown !== undefined) row.Cooldown = args.cooldown;
        writeRows(draft, env, rows);
        return {index: args.index};
    }
};
const setAttackConditions: EnemyCommand = {
    id: 'enemy.setAttackConditions',
    workshop: 'enemy',
    summary: 'Set when an attack may be used: the boss conditions it needs (names from enemy_attacks conditions). An empty list removes every condition.',
    params: z.strictObject({
        index: indexParam,
        conditions: z.array(z.string().describe('A condition name')).describe('Condition names; empty = no condition')
    }),
    example: {index: 0, conditions: []},
    run: (draft, args: {index: number; conditions: string[]}, env) => {
        const rows = rowsOf(draft, env),
            row = attackAt(rows, args.index);
        const known = enemyReference().enums.AbilityCondition,
            allowed = new Set<number>([...known.filter(entry => entry.name.startsWith('Boss')).map(entry => entry.value), ...(row.AbilityConditions ?? [])]);
        const values = [
            ...new Set(
                args.conditions.map(name => {
                    const entry = known.find(item => item.name === name);
                    if (!entry || !allowed.has(entry.value))
                        throw new CommandFailure(
                            'BAD_ARGS',
                            name +
                                ' is not a condition this attack can take; use ' +
                                known
                                    .filter(item => allowed.has(item.value))
                                    .map(item => item.name)
                                    .join(', '),
                            'conditions'
                        );
                    return entry.value;
                })
            )
        ];
        if (values.length) row.AbilityConditions = values;
        else delete row.AbilityConditions;
        writeRows(draft, env, rows);
        return {index: args.index, conditions: args.conditions};
    }
};

// ---- 攻击附带效果 ----

const effectKeys = ENEMY_ATTACK_EFFECTS.map(effect => effect.key);
const effectInputs = [...new Set(ENEMY_ATTACK_EFFECTS.flatMap(effect => effect.basic))];
const effectOf = (key: string) => ENEMY_ATTACK_EFFECTS.find(effect => effect.key === key)!;

const setAttackEffect: EnemyCommand = {
    id: 'enemy.setAttackEffect',
    workshop: 'enemy',
    summary:
        "Turn an effect of the enemy's attacks on or off: bleed, infection, knockback, explosion, stamina (drain), doorBreaker (door hits) or regeneration. Switching it on mounts the official ready-made behavior with its original values; set those with enemy.setAttackEffectValue. For regeneration, interrupted = true makes the healing stop when the enemy is hurt.",
    params: z.strictObject({
        effect: z.enum(effectKeys).describe('Which effect'),
        on: z.boolean().describe('true = the enemy has the effect'),
        interrupted: z.boolean().describe('Regeneration only: true = hurting the enemy interrupts the healing').optional()
    }),
    example: {effect: 'bleed', on: true},
    run: (draft, args: {effect: string; on: boolean; interrupted?: boolean}, env) => {
        const effect = effectOf(args.effect),
            mounted = mountedEffects(draft.behaviors).find(row => effect.templates.includes(row.templateId));
        if (args.interrupted !== undefined && effect.key !== 'regeneration')
            throw new CommandFailure('BAD_ARGS', 'interrupted only applies to regeneration', 'interrupted');
        if (!args.on) {
            if (mounted) replaceDraft(draft, {...draft, behaviors: removeBehavior(draft.behaviors!, mounted.referenceId), updatedAt: env.now()} as EnemyDraft);
            return {effect: effect.key, on: false};
        }
        const templateId =
            effect.key === 'regeneration' && (args.interrupted ?? mounted?.templateId === ENEMY_DAMAGED_REGENERATION_TEMPLATE)
                ? ENEMY_DAMAGED_REGENERATION_TEMPLATE
                : effect.templates[0]!;
        if (mounted?.templateId === templateId) return {effect: effect.key, on: true};
        let document;
        try {
            document = env.effectDocument(draft, templateId);
        } catch (error) {
            throw new CommandFailure('INVALID', errorMessage(error), 'effect');
        }
        replaceDraft(draft, {
            ...draft,
            behaviors: attachBehavior(draft.behaviors ?? emptyBehaviorLibrary(), document, 'enemy', mounted?.referenceId ?? crypto.randomUUID()),
            updatedAt: env.now()
        } as EnemyDraft);
        return {effect: effect.key, on: true};
    }
};
const setAttackEffectValue: EnemyCommand = {
    id: 'enemy.setAttackEffectValue',
    workshop: 'enemy',
    summary:
        'Set a number of an attack effect that is on. input names the number: bleed has bleed_chance, bleed_damage, bleed_interval, bleed_ticks; infection infection_amount; knockback push_strength, push_vertical; explosion blast_damage, blast_radius; stamina drain_amount, drain_amount_in_combat; doorBreaker door_damage (1 = light hit, 2 = heavy hit); regeneration heal_amount, heal_interval.',
    params: z.strictObject({
        effect: z.enum(effectKeys).describe('Which effect'),
        input: z.enum(effectInputs).describe('Which number of that effect'),
        value: z.number().describe('The new value')
    }),
    example: {effect: 'bleed', input: 'bleed_damage', value: 2},
    run: (draft, args: {effect: string; input: string; value: number}, env) => {
        const effect = effectOf(args.effect);
        if (!effect.basic.includes(args.input)) throw new CommandFailure('BAD_ARGS', args.effect + ' has the numbers ' + effect.basic.join(', '), 'input');
        const mounted = mountedEffects(draft.behaviors).find(row => effect.templates.includes(row.templateId));
        if (!mounted) throw new CommandFailure('INVALID', 'The effect ' + args.effect + ' is off; switch it on first with enemy.setAttackEffect', 'effect');
        const steps = effect.steps?.[args.input];
        if (steps && !steps.some(([step]) => step === args.value))
            throw new CommandFailure('BAD_ARGS', 'value must be ' + steps.map(([step]) => step).join(' or '), 'value');
        const next = structuredClone(mounted.document),
            input = next.inputs?.find(row => row.id === args.input);
        if (!input) throw new CommandFailure('INVALID', 'This effect has no number ' + args.input, 'input');
        try {
            for (const target of input.targets) writeBehaviorInputValue(next, target, args.value);
        } catch (error) {
            throw new CommandFailure('BAD_ARGS', errorMessage(error), 'value');
        }
        replaceDraft(draft, {...draft, behaviors: replaceBehaviorDocument(draft.behaviors!, next), updatedAt: env.now()} as EnemyDraft);
        return {effect: effect.key, input: args.input, value: args.value};
    }
};

export const enemyAttackCommands: readonly EnemyCommand[] = [
    addAttack,
    removeAttack,
    moveAttack,
    setAttack,
    setAttackConditions,
    setAttackEffect,
    setAttackEffectValue
];
