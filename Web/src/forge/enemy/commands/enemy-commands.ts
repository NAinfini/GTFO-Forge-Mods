import {z} from 'zod';
import {CommandFailure, createCommandRegistry, type CommandError, type CommandResult} from '../../lib/page-commands.ts';
import {
    enemyField,
    enemyFieldEnabled,
    enemyNativeNumberIssue,
    enemyNumberProblem,
    enemyNumberRule,
    enemyPartControls,
    enemyPartNumberValid,
    nativeEnemyField,
    type EnemyFieldEditor,
    type EnemyNumberRule
} from '../enemy-fields.ts';
import {ABILITIES_ID} from '../enemy-authoring-fields.ts';
import {writeAttacks} from '../enemy-attack-list.ts';
import {isRecord} from '../../json.ts';
import {
    draftEditableIds,
    draftValue,
    editKind,
    enemyControllerBits,
    vectorAxes,
    ENEMY_PART_NUMERIC_VALUES,
    ENEMY_PART_VALUES,
    ENEMY_REMOVABLE_PARTS,
    partType,
    partValue,
    resetAll,
    resetParameter,
    resetPart,
    setCombatValue,
    setDraftValue,
    setPartRemoved,
    setPartType,
    setPartValue,
    type EnemyDraft,
    type EnemyPartId,
    type EnemyPartType,
    type EnemyPartValue,
    type EnemyRemovablePart,
    type ProfileParameter
} from '../enemy-editor-model.ts';
import {enemyAttackCommands} from './enemy-attack-commands.ts';
import {enemyLookCommands} from './enemy-look-commands.ts';
import {enemyExtraCommands} from './enemy-extra-commands.ts';
import {enemyEditorCommands} from './enemy-editor-commands.ts';
import {notFound, replaceDraft, type EnemyCommand, type EnemyCommandDraft, type EnemyCommandEnv} from './enemy-command-context.ts';

/** How a field of the enemy takes its value; `null` is every other shape (vectors, gait sets, the attack list), which these commands do not edit. */
export type EnemyFieldKind = 'number' | 'switch' | 'range' | 'choice' | 'vector' | 'gaits';
export function fieldKind(env: Pick<EnemyCommandEnv, 'choices'>, parameter: ProfileParameter): EnemyFieldKind | null {
    const shape = editKind(parameter.valueShape);
    if (shape === 'controllers') return 'gaits';
    if (shape === 'vector2' || shape === 'vector3') return 'vector';
    if (env.choices(parameter.id)) return 'choice';
    switch (shape) {
        case 'number':
            return 'number';
        case 'bool':
            return 'switch';
        case 'range':
            return 'range';
        default:
            return null;
    }
}
const toolOfKind: Readonly<Record<EnemyFieldKind, string>> = {
    number: 'enemy_setNumber',
    switch: 'enemy_setSwitch',
    range: 'enemy_setRange',
    choice: 'enemy_setChoice',
    vector: 'enemy_setVector',
    gaits: 'enemy_setGaits'
};

const rangeText = (rule: EnemyNumberRule) =>
    [
        rule.integer ? 'a whole number' : 'a number',
        rule.min !== undefined ? (rule.exclusiveMin ? 'greater than ' : 'at least ') + rule.min : '',
        rule.max !== undefined ? 'at most ' + rule.max : ''
    ]
        .filter(Boolean)
        .join(', ');

/** A field the player may change on this enemy, of the given kind. */
function editableField(draft: EnemyDraft, env: EnemyCommandEnv, id: string, kind: EnemyFieldKind): ProfileParameter {
    const parameter = env.prototype.parameters.find(row => row.id === id);
    if (!parameter) throw notFound('Field ' + id + ' (look fields up with enemy_fields)', 'field');
    if (!nativeEnemyField(id)?.editor.writable || !draftEditableIds(env.prototype, draft.sourceVariant).has(id))
        throw new CommandFailure('INVALID', 'Field ' + id + ' cannot be changed on this enemy', 'field');
    const actual = fieldKind(env, parameter);
    if (actual !== kind)
        throw new CommandFailure(
            'BAD_ARGS',
            actual ? 'Field ' + id + ' takes ' + actual + ' values; set it with ' + toolOfKind[actual] : 'Field ' + id + ' cannot be set by the assistant',
            'field'
        );
    return parameter;
}
function checkNumber(id: string, value: number, path: string) {
    if (enemyNativeNumberIssue(id, value)) {
        const field = nativeEnemyField(id);
        throw new CommandFailure(
            'BAD_ARGS',
            path + ' must be ' + (field ? rangeText(enemyNumberRule(field)) : 'a number') + '; the game cannot read ' + value,
            path
        );
    }
}

/** A part that can be addressed by name on this enemy. */
function partOf(env: EnemyCommandEnv, id: string): EnemyPartId {
    if (env.limbLayout) throw new CommandFailure('INVALID', 'This enemy is made of numbered limbs; its parts cannot be changed by name', 'part');
    if (!(env.partIds as readonly string[]).includes(id))
        throw new CommandFailure('NOT_FOUND', 'This enemy has no part ' + id + '; its parts are ' + env.partIds.join(', '), 'part');
    return id as EnemyPartId;
}
const partControl = (field: string) => enemyPartControls().find(control => control.editor.control === field)!;

const fieldParam = z.string().describe('Field id, exactly as enemy_fields returns it');
const partParam = z.string().describe('Part id, such as head, torso, leftArm, rightArm, leftLeg, rightLeg, core, tumor1');
const partNumbers = [...ENEMY_PART_NUMERIC_VALUES];
const partTypes: readonly EnemyPartType[] = ['normal', 'weakspot', 'armored'];

const setNumber: EnemyCommand = {
    id: 'enemy.setNumber',
    workshop: 'enemy',
    summary: 'Set a numeric field of the enemy (health, speed, damage, sizes, ranges). The game must be able to read the number.',
    params: z.strictObject({field: fieldParam, value: z.number().describe('The new value in the unit the field shows')}),
    example: {field: 'balancing.Health.HealthMax', value: 200},
    run: (draft, args: {field: string; value: number}, env) => {
        editableField(draft, env, args.field, 'number');
        checkNumber(args.field, args.value, 'value');
        replaceDraft(draft, setDraftValue(draft, args.field, args.value, env.now()));
        return {field: args.field, value: args.value};
    }
};
const setSwitch: EnemyCommand = {
    id: 'enemy.setSwitch',
    workshop: 'enemy',
    summary: 'Turn an on/off field of the enemy on or off.',
    params: z.strictObject({field: fieldParam, on: z.boolean().describe('true = on')}),
    example: {field: 'balancing.CanBePushed', on: false},
    run: (draft, args: {field: string; on: boolean}, env) => {
        editableField(draft, env, args.field, 'switch');
        replaceDraft(draft, setDraftValue(draft, args.field, args.on, env.now()));
        return {field: args.field, on: args.on};
    }
};
const setRange: EnemyCommand = {
    id: 'enemy.setRange',
    workshop: 'enemy',
    summary:
        'Set a field that holds a lowest and a highest value (enemy_fields kind range); the game picks a value between them. The unit and the limits are what enemy_fields shows for the field.',
    params: z.strictObject({
        field: fieldParam,
        min: z.number().describe('Lowest value, in the unit of the field'),
        max: z.number().describe('Highest value, in the unit of the field')
    }),
    example: {field: 'behavior.ClosestTargetDistance', min: 1, max: 3},
    run: (draft, args: {field: string; min: number; max: number}, env) => {
        editableField(draft, env, args.field, 'range');
        checkNumber(args.field, args.min, 'min');
        checkNumber(args.field, args.max, 'max');
        replaceDraft(draft, setDraftValue(draft, args.field, {Min: args.min, Max: args.max}, env.now()));
        return {field: args.field, min: args.min, max: args.max};
    }
};
const setChoice: EnemyCommand = {
    id: 'enemy.setChoice',
    workshop: 'enemy',
    summary: 'Pick one of the listed options for a choice field of the enemy.',
    params: z.strictObject({field: fieldParam, option: z.string().describe('The option value, exactly as enemy_fields lists it')}),
    example: {field: 'enemyData.InternalMaterial', option: '131072'},
    run: (draft, args: {field: string; option: string}, env) => {
        const parameter = editableField(draft, env, args.field, 'choice');
        const options = env.choices(args.field)!,
            found = options.find(row => row.value === args.option);
        if (!found)
            throw new CommandFailure(
                'BAD_ARGS',
                'option must be one of: ' +
                    options
                        .slice(0, 30)
                        .map(row => row.value + ' (' + row.label + ')')
                        .join(', ') +
                    (options.length > 30 ? ', … (' + options.length + ' in all; enemy_fields lists them)' : ''),
                'option'
            );
        const original = Object.hasOwn(draft.baseValues, args.field) ? draft.baseValues[args.field] : parameter.value;
        replaceDraft(draft, setDraftValue(draft, args.field, typeof original === 'number' ? Number(found.value) : found.value, env.now()));
        return {field: args.field, option: found.value};
    }
};
const setVector: EnemyCommand = {
    id: 'enemy.setVector',
    workshop: 'enemy',
    summary:
        'Set a field that holds two or three numbers (enemy_fields kind vector): sizes of the body, scale of a part. Give every axis in order: x, y (and z for three).',
    params: z.strictObject({field: fieldParam, values: z.array(z.number().describe('One axis')).min(2).max(3).describe('The numbers in order x, y (z)')}),
    example: {field: 'enemyData.ModelDatas[0].SizeRange', values: [0.9, 1.1]},
    run: (draft, args: {field: string; values: number[]}, env) => {
        const parameter = editableField(draft, env, args.field, 'vector'),
            axes = vectorAxes[editKind(parameter.valueShape) as 'vector2' | 'vector3'];
        if (args.values.length !== axes.length)
            throw new CommandFailure('BAD_ARGS', 'Field ' + args.field + ' takes ' + axes.length + ' numbers (' + axes.join(', ') + ')', 'values');
        args.values.forEach(value => checkNumber(args.field, value, 'values'));
        const current = draftValue(draft, parameter),
            base = isRecord(current) ? current : {};
        replaceDraft(
            draft,
            setDraftValue(draft, args.field, {...base, ...Object.fromEntries(axes.map((axis, index) => [axis, args.values[index]!]))}, env.now())
        );
        return {field: args.field, values: args.values};
    }
};
const setGaits: EnemyCommand = {
    id: 'enemy.setGaits',
    workshop: 'enemy',
    summary:
        'Choose which walking styles the enemy may use (enemy_fields kind gaits): the list of styles, each one of the options enemy_fields lists. At least one; the enemy picks among them.',
    params: z.strictObject({
        field: fieldParam,
        gaits: z.array(z.string().describe('An option value')).min(1).describe('The option values of the walking styles, exactly as enemy_fields lists them')
    }),
    example: {field: 'movement.AnimationControllers', gaits: ['4', '16']},
    run: (draft, args: {field: string; gaits: string[]}, env) => {
        const parameter = editableField(draft, env, args.field, 'gaits'),
            options = env.choices(args.field) ?? [];
        const bad = args.gaits.find(gait => !options.some(option => option.value === gait));
        if (bad !== undefined)
            throw new CommandFailure('BAD_ARGS', 'gaits must be among: ' + options.map(option => option.value + ' (' + option.label + ')').join(', '), 'gaits');
        const sum = [...new Set(args.gaits)].reduce((total, gait) => total | Number(gait), 0),
            original = Object.hasOwn(draft.baseValues, args.field) ? draft.baseValues[args.field] : parameter.value;
        replaceDraft(
            draft,
            setDraftValue(draft, args.field, typeof original === 'number' && sum === (original & enemyControllerBits(args.field)) ? original : sum, env.now())
        );
        return {field: args.field, gaits: args.gaits};
    }
};
const resetField: EnemyCommand = {
    id: 'enemy.resetField',
    workshop: 'enemy',
    summary: "Put a field back to the original enemy's value. enemyData.AI_Abilities puts the whole attack list back.",
    params: z.strictObject({field: fieldParam}),
    example: {field: 'balancing.Health.HealthMax'},
    run: (draft, args: {field: string}, env) => {
        const parameter = env.prototype.parameters.find(row => row.id === args.field);
        if (!parameter) throw notFound('Field ' + args.field + ' (look fields up with enemy_fields)', 'field');
        // The attacks carry settings of their own (spawn sources, birthing, pounce and fog values), which go with the attacks that go.
        const base =
            args.field === ABILITIES_ID ? writeAttacks(draft, env.prototype, draft.baseValues[ABILITIES_ID] ?? parameter.value ?? [], env.now()).draft : draft;
        replaceDraft(draft, resetParameter(base, args.field, env.now()));
        return {field: args.field};
    }
};

const setPartValueCommand: EnemyCommand = {
    id: 'enemy.setPartValue',
    workshop: 'enemy',
    summary:
        'Set one number of a named part: health (of a breakable part), damageMultiplier (of a weakspot or armored part), armorMultiplier (damage taken once the part is broken), weight (how often shots land on it) or maxDamage (cap per hit, 0 = none).',
    params: z.strictObject({part: partParam, field: z.enum(partNumbers).describe('Which number'), amount: z.number().describe('The new value')}),
    example: {part: 'head', field: 'health', amount: 30},
    run: (draft, args: {part: string; field: (typeof partNumbers)[number]; amount: number}, env) => {
        const part = partOf(env, args.part),
            prototype = env.prototype;
        if (!enemyPartNumberValid(args.field, args.amount))
            throw new CommandFailure(
                'BAD_ARGS',
                'amount must be ' + rangeText(enemyNumberRule(partControl(args.field))) + '; the game cannot read ' + args.amount,
                'amount'
            );
        const editor = partControl(args.field).editor,
            type = partType({weakspot: partValue(draft, prototype, part, 'weakspot'), armored: partValue(draft, prototype, part, 'armored')});
        if (!enemyFieldEnabled(editor, {breakable: partValue(draft, prototype, part, 'breakable'), type})) {
            const rule = (editor as Partial<EnemyFieldEditor>).enabledWhen!;
            throw new CommandFailure(
                'INVALID',
                args.field +
                    ' has no effect on ' +
                    part +
                    ' right now: it needs ' +
                    rule.field +
                    ' to be ' +
                    (rule.values ? rule.values.join(' or ') : String(rule.equals)),
                'field'
            );
        }
        replaceDraft(draft, setPartValue(draft, prototype, part, args.field, args.amount, env.now()));
        return {part, field: args.field, amount: args.amount};
    }
};
const setPartBreakable: EnemyCommand = {
    id: 'enemy.setPartBreakable',
    workshop: 'enemy',
    summary: 'Make a named part breakable (it has its own health and can be destroyed) or not.',
    params: z.strictObject({part: partParam, breakable: z.boolean().describe('true = breakable')}),
    example: {part: 'head', breakable: true},
    run: (draft, args: {part: string; breakable: boolean}, env) => {
        const part = partOf(env, args.part);
        replaceDraft(draft, setPartValue(draft, env.prototype, part, 'breakable', args.breakable, env.now()));
        return {part, breakable: args.breakable};
    }
};
const setPartTypeCommand: EnemyCommand = {
    id: 'enemy.setPartType',
    workshop: 'enemy',
    summary: 'Make a named part a normal part, a weakspot (takes extra damage) or armored (takes less).',
    params: z.strictObject({part: partParam, type: z.enum(partTypes).describe('The part type')}),
    example: {part: 'head', type: 'weakspot'},
    run: (draft, args: {part: string; type: EnemyPartType}, env) => {
        const part = partOf(env, args.part);
        replaceDraft(draft, setPartType(draft, env.prototype, part, args.type, env.now()));
        return {part, type: args.type};
    }
};
const setPartRemovedCommand: EnemyCommand = {
    id: 'enemy.setPartRemoved',
    workshop: 'enemy',
    summary:
        'Cut a limb or tumor off the enemy (removed = true) or put it back (removed = false). A removed part no longer exists: not drawn, no shadow, no shots, and nothing may be attached to it. The torso, core and appendages cannot be removed.',
    params: z.strictObject({part: partParam, removed: z.boolean().describe('true = cut off')}),
    example: {part: 'leftArm', removed: true},
    run: (draft, args: {part: string; removed: boolean}, env) => {
        if (!(ENEMY_REMOVABLE_PARTS as readonly string[]).includes(args.part) || !(env.partIds as readonly string[]).includes(args.part))
            throw new CommandFailure(
                'INVALID',
                args.part +
                    ' cannot be removed from this enemy; removable parts here: ' +
                    env.partIds.filter(id => (ENEMY_REMOVABLE_PARTS as readonly string[]).includes(id)).join(', '),
                'part'
            );
        replaceDraft(draft, setPartRemoved(draft, args.part as EnemyRemovablePart, args.removed, env.now()));
        return {part: args.part, removed: args.removed};
    }
};
const resetPartField: EnemyCommand = {
    id: 'enemy.resetPartField',
    workshop: 'enemy',
    summary:
        "Put one value of a named part back to the original enemy's value: a number, breakable, or one of the two flags behind the part type (weakspot, armored).",
    params: z.strictObject({part: partParam, field: z.enum([...ENEMY_PART_VALUES]).describe('Which value')}),
    example: {part: 'head', field: 'health'},
    run: (draft, args: {part: string; field: EnemyPartValue}, env) => {
        const part = partOf(env, args.part);
        replaceDraft(draft, setPartValue(draft, env.prototype, part, args.field, undefined, env.now()));
        return {part, field: args.field};
    }
};
const resetPartCommand: EnemyCommand = {
    id: 'enemy.resetPart',
    workshop: 'enemy',
    summary: "Put every change of a named part back to the original enemy's values.",
    params: z.strictObject({part: partParam}),
    example: {part: 'head'},
    run: (draft, args: {part: string}, env) => {
        replaceDraft(draft, resetPart(draft, partOf(env, args.part), env.now()));
        return {part: args.part};
    }
};

const combatFieldId = 'enemy.forge.enemyCombat.BackDamageMultiplier';
const setCombat: EnemyCommand = {
    id: 'enemy.setCombat',
    workshop: 'enemy',
    summary: 'Set how much damage the enemy takes from behind (backDamageMultiplier).',
    params: z.strictObject({field: z.enum(['backDamageMultiplier']).describe('Which value'), value: z.number().describe('The multiplier')}),
    example: {field: 'backDamageMultiplier', value: 2},
    run: (draft, args: {field: 'backDamageMultiplier'; value: number}, env) => {
        const rule = enemyNumberRule(enemyField(combatFieldId));
        if (enemyNumberProblem(rule, args.value))
            throw new CommandFailure('BAD_ARGS', 'value must be ' + rangeText(rule) + '; the game cannot read ' + args.value, 'value');
        replaceDraft(draft, setCombatValue(draft, env.prototype, args.field, args.value, env.now()));
        return {field: args.field, value: args.value};
    }
};
const resetAllCommand: EnemyCommand = {
    id: 'enemy.resetAll',
    workshop: 'enemy',
    summary: 'Put the whole enemy back to the original: every change goes (name stays). Only when the player asks for it.',
    params: z.strictObject({}),
    example: {},
    run: (draft, _args, env) => {
        replaceDraft(draft, resetAll(draft, env.now()));
    }
};
const rename: EnemyCommand = {
    id: 'enemy.rename',
    workshop: 'enemy',
    summary: 'Give the enemy a new name (not blank).',
    params: z.strictObject({name: z.string().describe('The new name')}),
    example: {name: 'Brute'},
    run: (draft, args: {name: string}, env) => {
        // The draft's own rule (enemy-editor-model DRAFT_NAME): not blank.
        if (!args.name.trim()) throw new CommandFailure('BAD_ARGS', 'name is blank', 'name');
        replaceDraft(draft, {...draft, name: args.name, updatedAt: env.now()});
        return {name: args.name};
    }
};

/** 敌人工坊的命令注册表：检查器里的每一次编辑与聊天助手都只走这一份。 */
export const enemyCommands = createCommandRegistry<EnemyCommandDraft, EnemyCommandEnv>([
    setNumber,
    setSwitch,
    setRange,
    setChoice,
    resetField,
    setVector,
    setGaits,
    setPartValueCommand,
    setPartBreakable,
    setPartTypeCommand,
    setPartRemovedCommand,
    resetPartField,
    resetPartCommand,
    setCombat,
    resetAllCommand,
    rename,
    ...enemyAttackCommands,
    ...enemyLookCommands,
    ...enemyExtraCommands,
    ...enemyEditorCommands
]);

/** 在作品的当前样子上执行一条命令：成功时给出命令的结果和改好的新作品，失败时作品不变。同步，不读异步资源。 */
export function runEnemyCommand(
    live: EnemyDraft,
    env: EnemyCommandEnv,
    command: string,
    args: Record<string, unknown> = {}
): CommandResult<unknown> & {draft?: EnemyDraft} {
    let produced: EnemyDraft | null = null;
    const result = enemyCommands.batchSync(
        {
            env: () => env,
            begin: () => ({draft: {...live}}),
            commit: draft => {
                produced = draft;
                return null;
            }
        },
        [{command, args}]
    );
    if (!result.ok || !produced)
        return {ok: false, error: (result.ok ? {code: 'FAILED', message: 'The command produced no draft'} : result.error) as CommandError};
    return {ok: true, value: result.value[0] ?? null, warnings: result.warnings, draft: produced};
}
