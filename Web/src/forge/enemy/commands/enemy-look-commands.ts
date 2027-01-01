import {z} from 'zod';
import {quaternionFromDegrees} from '../../rotation.ts';
import {CommandFailure} from '../../lib/page-commands.ts';
import {validateModelPartAppearance, type ModelPartAppearance} from '../../composed-model.ts';
import type {ResourceTransform} from '../../resource-contracts.ts';
import {validateResourceTransform} from '../../resource-schema.ts';
import {vanillaEnemyField} from '../../vanilla-values.ts';
import {
    CUSTOMIZATION_ID,
    draftInvisible,
    invisibleBodyParts,
    invisibleByCustomization,
    SHADOW_CUSTOMIZATION,
    sourceEnemyId
} from '../enemy-authoring-fields.ts';
import {
    draftModelFile,
    ENEMY_LIMB_REGIONS,
    ENEMY_TUMOR_PARTS,
    enemyLookOf,
    GLOW_TRANSITION_RULE,
    glowPatternProblem,
    PULSE_DURATION_RULE,
    setDraftValue,
    withEnemyLook,
    type EnemyAppearance,
    type EnemyAppearanceRegion,
    type EnemyDraft,
    type EnemyGlowPulse,
    type EnemyLookTarget,
    type EnemyPlacementTarget
} from '../enemy-editor-model.ts';
import {enemyNumberProblem} from '../enemy-fields.ts';
import {
    enemyForgeEditedValue,
    enemyForgeDefault,
    enemyForgeFields,
    enemyForgeOriginal,
    enemyForgeScalarProblem,
    ENEMY_ANIM_HANDLE_BLOCK,
    ENEMY_ANIMATION_CONTROLLERS,
    withEnemyControllerValue,
    withEnemyForgeValue,
    type EnemyForgeField,
    type EnemyForgeScalar,
    type EnemyForgeValues
} from '../enemy-forge-fields.ts';
import {replaceDraft, notFound, type EnemyCommand} from './enemy-command-context.ts';
import {deepCopyForgeJson, errorMessage} from '../../json.ts';

// 外观页的命令：隐形、整体发光、颜色与发光、摆放、换部位与材质来源、脉冲发光，以及其余 Forge 块字段（唤醒、头顶标记、侦测、移动、近战时机、各状态发光色）。

const regions: readonly EnemyAppearanceRegion[] = ['full', ...ENEMY_LIMB_REGIONS];
const placementTargets: readonly EnemyPlacementTarget[] = [...regions, ...ENEMY_TUMOR_PARTS];
const pulseModes = ['Off', 'Hibernate', 'Agressive', 'Scout', 'Patrolling'] as const;
const colorParam = (description: string, optional?: true, channels = 4) => {
    const schema = z.array(z.number().describe('A colour channel, 0 to 1 (a glow may go above 1)')).min(3).max(channels).describe(description);
    return optional ? schema.optional() : schema;
};

const lookClears = ['tint', 'glow', 'invisible'] as const;
export const lookClearParam = z
    .array(z.enum(lookClears).describe('An entry'))
    .describe('Entries to take off again, each back to what the target had before: tint, glow (its colour and brightness) or invisible')
    .optional();
export interface LookArgs {
    tint?: number[];
    glowColor?: number[];
    glowBrightness?: number;
    invisible?: boolean;
    clear?: (typeof lookClears)[number][];
    reset?: boolean;
}
export function checkLookArgs(args: LookArgs): void {
    const given = {
        tint: args.tint !== undefined,
        glow: args.glowColor !== undefined || args.glowBrightness !== undefined,
        invisible: args.invisible !== undefined
    };
    if (args.reset !== true && !args.clear?.length && !Object.values(given).includes(true))
        throw new CommandFailure('BAD_ARGS', 'Give tint, glowColor, glowBrightness, invisible, clear or reset', 'tint');
    const both = args.clear?.find(key => given[key]);
    if (both) throw new CommandFailure('BAD_ARGS', both + ' is both set and cleared', 'clear');
}
// 把颜色、发光、隐形参数写进一份外观并校验；enemy.setLook 与 enemy.setModelPartLook 共用。
export const applyLookArgs = (look: ModelPartAppearance, args: LookArgs): void => {
    for (const key of args.clear ?? []) delete look[key];
    if (args.tint) look.tint = args.tint as unknown as [number, number, number];
    if (args.glowColor || args.glowBrightness !== undefined) {
        const glow = look.glow ?? {color: [1, 1, 1] as [number, number, number], brightness: 1};
        look.glow = {
            color: (args.glowColor as unknown as [number, number, number] | undefined) ?? glow.color,
            brightness: args.glowBrightness ?? glow.brightness
        };
    }
    if (args.invisible !== undefined) look.invisible = args.invisible === true;
    try {
        validateModelPartAppearance(look);
    } catch (error) {
        throw new CommandFailure('BAD_ARGS', errorMessage(error), 'tint');
    }
};

const setInvisible: EnemyCommand = {
    id: 'enemy.setInvisible',
    workshop: 'enemy',
    summary:
        'Make the enemy invisible in the game, or visible again. On the Shadow model it wears the vanilla invisible look; on any other model the whole body (every region, limb and appendage) is drawn as its shadow only (still takes hits) and the model keeps its own look and tumors.',
    params: z.strictObject({on: z.boolean().describe('true = invisible')}),
    example: {on: true},
    run: (draft, args: {on: boolean}, env) => {
        const parameter = env.prototype.parameters.find(row => row.id === CUSTOMIZATION_ID);
        const original = parameter && (Object.hasOwn(draft.baseValues, CUSTOMIZATION_ID) ? draft.baseValues[CUSTOMIZATION_ID] : parameter.value);
        const unshadowed = original === SHADOW_CUSTOMIZATION() ? '' : (original ?? '');
        let model: string | null = null;
        try {
            model = draftModelFile(draft, env.prototype);
        } catch {
            model = null;
        }
        if (invisibleByCustomization(model)) {
            if (!parameter) throw new CommandFailure('INVALID', 'This enemy has no look setting, so it cannot be made invisible', 'on');
            replaceDraft(draft, setDraftValue(draft, CUSTOMIZATION_ID, args.on ? SHADOW_CUSTOMIZATION() : unshadowed, env.now()));
            return {on: args.on};
        }
        // The whole body is the `full` target, which the game merges into every body region, limb and appendage whatever the
        // model's part list names; the tumors are shown explicitly. A part's own `invisible: true` is redundant under it.
        const parts = invisibleBodyParts(env.partIds);
        const tumors = env.partIds.filter(part => !parts.includes(part));
        // A work made invisible the old way wears the shadow customization on a model it does nothing for: put its own back.
        let next: EnemyDraft = parameter && draftInvisible(draft) ? setDraftValue(draft, CUSTOMIZATION_ID, unshadowed, env.now()) : draft;
        next = env.editAppearance(next, appearance => {
            let written: EnemyAppearance = appearance;
            const edit = (target: EnemyLookTarget, change: (look: ModelPartAppearance) => void) => {
                const look: ModelPartAppearance = {...enemyLookOf(written, target)};
                change(look);
                written = withEnemyLook(written, target, look);
            };
            edit('full', look => (args.on ? (look.invisible = true) : delete look.invisible));
            for (const part of parts) edit(part, look => delete look.invisible);
            for (const tumor of tumors)
                edit(tumor, look => {
                    if (args.on) look.invisible ??= false;
                    else if (look.invisible === false) delete look.invisible;
                });
            if (written.looks) appearance.looks = written.looks;
            else delete appearance.looks;
        });
        replaceDraft(draft, next);
        return {on: args.on};
    }
};

const setGlow: EnemyCommand = {
    id: 'enemy.setGlow',
    workshop: 'enemy',
    summary:
        'Set the colour the whole enemy glows with by default (red, green, blue, optionally alpha) and how many seconds a change of glow takes. clear = true puts both back to the original. The glow of single parts is set with enemy.setLook; the glow of each state with enemy.setForgeField.',
    params: z.strictObject({
        color: colorParam('Glow colour: red, green, blue (0 to 1), optionally alpha', true),
        transition: z.number().min(0).describe('Seconds a change of glow takes').optional(),
        clear: z.boolean().describe('true = back to the original glow').optional()
    }),
    example: {color: [1, 0.2, 0.1]},
    run: (draft, args: {color?: number[]; transition?: number; clear?: boolean}, env) => {
        if (args.clear !== true && !args.color && args.transition === undefined)
            throw new CommandFailure('BAD_ARGS', 'Give color, transition or clear', 'color');
        if (args.clear === true && (args.color || args.transition !== undefined))
            throw new CommandFailure('BAD_ARGS', 'clear cannot be combined with color or transition', 'clear');
        if (args.color && ![3, 4].includes(args.color.length))
            throw new CommandFailure('BAD_ARGS', 'color has 3 numbers (red, green, blue) or 4 (with alpha)', 'color');
        if (args.transition !== undefined && enemyNumberProblem(GLOW_TRANSITION_RULE(), args.transition))
            throw new CommandFailure('BAD_ARGS', 'transition must be 0 or more seconds', 'transition');
        const next = env.editAppearance(draft, appearance => {
            if (args.clear === true) {
                delete appearance.glowColor;
                delete appearance.glowTransition;
                return;
            }
            const original = vanillaEnemyField(sourceEnemyId(env.prototype, draft.sourceVariant), 'enemy.forge.eec.Model.Glow.DefaultColor')?.value;
            const color = args.color ?? appearance.glowColor ?? (Array.isArray(original) ? (original as number[]) : undefined);
            if (!color) throw new CommandFailure('INVALID', 'This enemy has no glow to adjust: give a colour too', 'color');
            appearance.glowColor = color as [number, number, number];
            if (args.transition !== undefined) appearance.glowTransition = args.transition;
        });
        replaceDraft(draft, next);
    }
};

const lookTargets: readonly EnemyLookTarget[] = ['full'];
const setLook: EnemyCommand = {
    id: 'enemy.setLook',
    workshop: 'enemy',
    summary:
        'Colour and glow of the whole enemy or one part. tint colours it (red, green, blue); glowColor and glowBrightness make a part glow; invisible hides the body of that part while its shadow stays and it still takes hits (each tumor is a part of its own; full hides the whole enemy, tumors too, unless a part sets its own; to take a part away for good use enemy.setPartRemoved). target full takes a tint and invisible. reset = true removes everything set on that target; the other fields change what is given and keep the rest.',
    params: z.strictObject({
        target: z.string().describe('full for the whole enemy, or a part id (head, torso, leftArm, ... tumor1)'),
        tint: colorParam('Tint: red, green, blue, 0 to 1', true, 3),
        glowColor: colorParam('Glow colour: red, green, blue, 0 to 1', true, 3),
        glowBrightness: z.number().min(0).describe('Glow strength, 1 = normal').optional(),
        invisible: z.boolean().describe('true: not drawn but still casts its shadow and still takes hits; false: shown').optional(),
        clear: lookClearParam,
        reset: z.boolean().describe("true = remove the target's own colour and glow").optional()
    }),
    example: {target: 'head', tint: [1, 0.3, 0.3]},
    run: (draft, args: {target: string} & LookArgs, env) => {
        const valid: readonly string[] = [...lookTargets, ...env.partIds];
        if (!valid.includes(args.target)) throw notFound('Target ' + args.target + ' (use full or one of: ' + env.partIds.join(', ') + ')', 'target');
        const target = args.target as EnemyLookTarget;
        checkLookArgs(args);
        if (target === 'full' && (args.glowColor !== undefined || args.glowBrightness !== undefined))
            throw new CommandFailure('INVALID', 'The whole enemy takes a tint and invisible; its glow is set with enemy.setGlow', 'target');
        const next = env.editAppearance(draft, appearance => {
            let look: ModelPartAppearance | undefined = args.reset === true ? undefined : (deepCopyForgeJson(enemyLookOf(appearance, target)) ?? {});
            if (look) {
                applyLookArgs(look, args);
            }
            const written = withEnemyLook(appearance, target, look);
            if (written.looks) appearance.looks = written.looks;
            else delete appearance.looks;
        });
        replaceDraft(draft, next);
        return {target};
    }
};

export const quaternionOf = (degrees: readonly number[]): ResourceTransform['rotation'] => quaternionFromDegrees(degrees);
const triple = (description: string) => z.array(z.number().describe('x, y or z')).min(3).max(3).describe(description).optional();
const setPlacement: EnemyCommand = {
    id: 'enemy.setPlacement',
    workshop: 'enemy',
    summary:
        'Move, turn or resize the whole enemy (target full), one body region (head, torso, leftArm, rightArm, leftLeg, rightLeg; relative to the whole) or one tumor (tumor1 ...). Position in metres, rotation as x, y, z degrees, scale as factors. reset = true puts the target back in place. Only what is given changes.',
    params: z.strictObject({
        target: z.enum(placementTargets).describe('What to place'),
        position: triple('Metres x, y, z'),
        rotation: triple('Degrees x, y, z'),
        scale: triple('Scale factors x, y, z; not 0'),
        reset: z.boolean().describe('true = back to the original place').optional()
    }),
    example: {target: 'full', position: [0, 0, 0]},
    run: (draft, args: {target: EnemyPlacementTarget; position?: number[]; rotation?: number[]; scale?: number[]; reset?: boolean}, env) => {
        if (args.reset !== true && !args.position && !args.rotation && !args.scale)
            throw new CommandFailure('BAD_ARGS', 'Give position, rotation, scale or reset', 'position');
        if (args.scale?.some(axis => axis === 0)) throw new CommandFailure('BAD_ARGS', 'scale cannot be 0', 'scale');
        const next = env.editAppearance(draft, appearance => {
            const local: ResourceTransform =
                args.reset === true
                    ? {position: [0, 0, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1]}
                    : deepCopyForgeJson(appearance.placement?.[args.target] ?? {position: [0, 0, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1]});
            if (args.position) local.position = args.position as unknown as ResourceTransform['position'];
            if (args.rotation) local.rotation = quaternionOf(args.rotation);
            if (args.scale) local.scale = args.scale as unknown as ResourceTransform['scale'];
            try {
                validateResourceTransform(local);
            } catch (error) {
                throw new CommandFailure('BAD_ARGS', errorMessage(error), 'position');
            }
            appearance.placement = {...appearance.placement, [args.target]: local};
        });
        replaceDraft(draft, next);
        return {target: args.target};
    }
};

const setRegionModel: EnemyCommand = {
    id: 'enemy.setRegionModel',
    workshop: 'enemy',
    summary:
        'Take the shape (list parts) or the material (list materials) of the whole enemy or of one body region from another vanilla enemy. model is a model id from enemy_look models, or follow to go back to the original (a region follows the whole enemy).',
    params: z.strictObject({
        list: z.enum(['parts', 'materials']).describe('parts = the shape, materials = the skin'),
        region: z.enum(regions).describe('full = the whole enemy, or one body region'),
        model: z.string().describe('Model id from enemy_look models, or follow')
    }),
    example: {list: 'parts', region: 'head', model: 'follow'},
    run: (draft, args: {list: 'parts' | 'materials'; region: EnemyAppearanceRegion; model: string}, env) => {
        const model = args.model === 'follow' ? null : args.model;
        if (model !== null && !env.modelChoices().some(row => row.model === model))
            throw new CommandFailure(
                'INVALID',
                env.modelChoices().length
                    ? 'Model ' + args.model + ' is not one the body can take; search enemy_look models'
                    : "This enemy's body cannot take parts or skins from other enemies",
                'model'
            );
        const next = env.editAppearance(draft, appearance => {
            const entries = (appearance[args.list] ?? []).filter(entry => entry.region !== args.region);
            if (model !== null) entries.push({region: args.region, model});
            appearance[args.list] = entries;
        });
        replaceDraft(draft, next);
        return {list: args.list, region: args.region};
    }
};

const setPulses: EnemyCommand = {
    id: 'enemy.setPulses',
    workshop: 'enemy',
    summary:
        'Replace the whole table of glow pulses. Each pulse flashes the enemy in a colour in a pattern (0 to 9 brightness, f full, - pause, + hold the step before; at least two steps, e.g. f0 or 5f5-) during duration seconds, in the listed states. An empty list removes every pulse.',
    params: z.strictObject({
        pulses: z
            .array(
                z
                    .strictObject({
                        color: z.array(z.number().describe('A colour channel')).min(3).max(3).describe('Red, green, blue, 0 to 1'),
                        pattern: z.string().describe('Pattern, e.g. f0 or 5f5-'),
                        duration: z.number().min(0).describe('Seconds one round of the pattern takes; above 0'),
                        modes: z.array(z.enum(pulseModes).describe('A state')).min(1).max(5).describe('States the pulse plays in'),
                        alwaysPulse: z.boolean().describe('Keep pulsing in every state').optional(),
                        keepOnDead: z.boolean().describe('Keep pulsing after death').optional(),
                        randomizeTime: z.boolean().describe('Start each round at a random moment').optional()
                    })
                    .describe('One pulse')
            )
            .describe('The pulses; empty = none')
    }),
    example: {pulses: []},
    run: (draft, args: {pulses: EnemyGlowPulse[]}, env) => {
        args.pulses.forEach((pulse, index) => {
            const problem = glowPatternProblem(pulse.pattern);
            if (problem) throw new CommandFailure('BAD_ARGS', 'Pulse ' + index + ': the pattern is not valid (' + problem + ')', 'pulses');
            if (enemyNumberProblem(PULSE_DURATION_RULE(), pulse.duration))
                throw new CommandFailure('BAD_ARGS', 'Pulse ' + index + ': duration must be above 0', 'pulses');
        });
        const pulses = args.pulses.map(pulse => {
            const {alwaysPulse, keepOnDead, randomizeTime, ...rest} = pulse;
            return {...rest, ...(alwaysPulse ? {alwaysPulse} : {}), ...(keepOnDead ? {keepOnDead} : {}), ...(randomizeTime ? {randomizeTime} : {})};
        });
        replaceDraft(
            draft,
            env.editAppearance(draft, appearance => {
                if (pulses.length) appearance.pulses = pulses;
                else delete appearance.pulses;
            })
        );
        return {pulses: pulses.length};
    }
};

// ---- 其余 Forge 块字段 ----

const forgeField = (id: string): EnemyForgeField => {
    const field = enemyForgeFields().find(row => `enemy.${row.block}.${row.path}` === id);
    if (!field) throw notFound('Field ' + id + ' (look fields up with enemy_fields)', 'field');
    return field;
};
export const forgeProblems: Readonly<Record<string, string>> = {
    number: 'a number',
    integer: 'a whole number',
    boolean: 'on or off',
    color: 'a colour of the right number of channels',
    pair: 'two numbers of 0 or more',
    timing: 'three numbers of 0 or more',
    choice: 'one of the listed options',
    range: 'a number in the allowed range',
    order: 'a lowest value not above the highest',
    'marker-blink-delay': 'a shortest blink delay below the longest'
};
/** The walking style a value is for: required for the fields that differ per style, and only those. */
function gaitOf(field: EnemyForgeField, gait: number | undefined, sourceId: string | number): number | undefined {
    if (field.block !== ENEMY_ANIM_HANDLE_BLOCK) {
        if (gait !== undefined) throw new CommandFailure('BAD_ARGS', 'gait only applies to fields that differ per walking style', 'gait');
        return undefined;
    }
    const styles = (enemyForgeOriginal(sourceId, field)?.variants ?? []).map(row => row.animationController);
    if (gait === undefined)
        throw new CommandFailure(
            'BAD_ARGS',
            'This field differs per walking style: give gait, one of ' + (styles.join(', ') || 'the numbers enemy_fields lists'),
            'gait'
        );
    if (styles.length && !styles.includes(gait))
        throw new CommandFailure('BAD_ARGS', 'This enemy has the walking styles ' + styles.join(', ') + '; gait ' + gait + ' is not one of them', 'gait');
    return gait;
}
const baselineOf = (field: EnemyForgeField, sourceId: string): EnemyForgeScalar | undefined => {
    const original = enemyForgeOriginal(sourceId, field);
    return original?.status === 'no-vanilla' ? enemyForgeDefault(field) : (original?.value as EnemyForgeScalar | undefined);
};
/** A value whose prerequisite is missing is not kept (`withEnemyForgeValue`): the caller is told which field comes first. */
export function checkForgeKept(field: EnemyForgeField, values: EnemyForgeValues | undefined, path = 'field'): void {
    if (values?.[field.block]?.[field.path] !== undefined) return;
    const first = field.requires ?? field.editor.visibleWhen?.field;
    throw new CommandFailure(
        'INVALID',
        `enemy.${field.block}.${field.path} only works together with ` +
            (first ? `enemy.${field.block}.${first}; set that one first` : 'another field that is not set'),
        path
    );
}
const setForgeField: EnemyCommand = {
    id: 'enemy.setForgeField',
    workshop: 'enemy',
    summary:
        "Set a field of the enemy that enemy_fields lists with kind forge: when it wakes, its overhead marker, detection, spawn cost, movement, melee timing, glow per state. Give the value by the field's kind: number for a number, on for a switch, option for a choice, values for a colour (red, green, blue, and a fourth for alpha or brightness where the field says so), a pair (two numbers) or a timing (three numbers).",
    params: z.strictObject({
        field: z.string().describe('Field id, exactly as enemy_fields returns it'),
        number: z.number().describe('For number fields').optional(),
        on: z.boolean().describe('For switch fields').optional(),
        option: z.string().describe('For choice fields: one of the listed options').optional(),
        values: z.array(z.number().describe('One number')).describe('For colour, pair and timing fields').optional(),
        gait: z
            .literal([...ENEMY_ANIMATION_CONTROLLERS])
            .describe('For fields enemy_fields marks with gaits: the walking style (the number enemy_fields lists) this value is for; every style has its own')
            .optional()
    }),
    example: {field: 'enemy.forge.eec.Model.Marker.Icon', option: 'triangle'},
    run: (draft, args: {field: string; number?: number; on?: boolean; option?: string; values?: number[]; gait?: number}, env) => {
        const field = forgeField(args.field),
            given = [args.number, args.on, args.option, args.values].filter(value => value !== undefined);
        if (given.length !== 1) throw new CommandFailure('BAD_ARGS', 'Give exactly one of number, on, option, values', 'number');
        const value: EnemyForgeScalar | undefined =
            field.type === 'boolean'
                ? args.on
                : field.type === 'choice'
                  ? args.option
                  : field.type === 'color' || field.type === 'pair' || field.type === 'timing'
                    ? args.values
                    : args.number;
        if (value === undefined)
            throw new CommandFailure(
                'BAD_ARGS',
                'Field ' +
                    args.field +
                    ' takes ' +
                    (field.type === 'boolean'
                        ? 'on'
                        : field.type === 'choice'
                          ? 'option'
                          : field.type === 'number' || field.type === 'integer'
                            ? 'number'
                            : 'values'),
                'field'
            );
        const problem = enemyForgeScalarProblem(field, value, draft.forgeFields?.[field.block]);
        if (problem)
            throw new CommandFailure(
                'BAD_ARGS',
                'Field ' +
                    args.field +
                    ' needs ' +
                    (forgeProblems[problem] ?? problem) +
                    (field.min !== undefined ? ' (at least ' + field.min + (field.max !== undefined ? ', at most ' + field.max : '') + ')' : ''),
                'field'
            );
        const sourceId = sourceEnemyId(env.prototype, draft.sourceVariant),
            controller = gaitOf(field, args.gait, sourceId);
        const stored = enemyForgeEditedValue(
            field,
            value,
            controller === undefined
                ? baselineOf(field, sourceId)
                : (enemyForgeOriginal(sourceId, field)?.variants?.find(row => row.animationController === controller)?.value as EnemyForgeScalar | undefined)
        );
        const forgeFields =
                controller === undefined
                    ? withEnemyForgeValue(draft.forgeFields, field.block, field.path, stored)
                    : withEnemyControllerValue(draft.forgeFields, field.path, controller, stored),
            next = {...draft, updatedAt: env.now()};
        if (stored !== undefined) checkForgeKept(field, forgeFields);
        if (forgeFields) next.forgeFields = forgeFields;
        else delete next.forgeFields;
        replaceDraft(draft, next);
        return {field: args.field};
    }
};
const resetForgeField: EnemyCommand = {
    id: 'enemy.resetForgeField',
    workshop: 'enemy',
    summary: "Put a forge field of the enemy back to the game's own value.",
    params: z.strictObject({
        field: z.string().describe('Field id, exactly as enemy_fields returns it'),
        gait: z
            .literal([...ENEMY_ANIMATION_CONTROLLERS])
            .describe('For a field with gaits: put back only this walking style; leave out for all of them')
            .optional()
    }),
    example: {field: 'enemy.forge.eec.Model.Marker.Icon'},
    run: (draft, args: {field: string; gait?: number}, env) => {
        const field = forgeField(args.field),
            controller = args.gait === undefined ? undefined : gaitOf(field, args.gait, sourceEnemyId(env.prototype, draft.sourceVariant));
        const forgeFields =
                controller === undefined
                    ? withEnemyForgeValue(draft.forgeFields, field.block, field.path, undefined)
                    : withEnemyControllerValue(draft.forgeFields, field.path, controller, undefined),
            next = {...draft, updatedAt: env.now()};
        if (forgeFields) next.forgeFields = forgeFields;
        else delete next.forgeFields;
        replaceDraft(draft, next);
        return {field: args.field};
    }
};

export const enemyLookCommands: readonly EnemyCommand[] = [
    setInvisible,
    setGlow,
    setLook,
    setPlacement,
    setRegionModel,
    setPulses,
    setForgeField,
    resetForgeField
];
