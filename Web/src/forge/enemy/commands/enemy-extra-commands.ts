import {z} from 'zod';
import {CommandFailure} from '../../lib/page-commands.ts';
import {attachBehavior, emptyBehaviorLibrary, removeBehavior} from '../../behavior-library.ts';
import type {GraphDocument} from '../../graph-document.ts';
import {type ModelPartAppearance} from '../../composed-model.ts';
import {
    ENEMY_REPLACEABLE_PARTS,
    maximumCrackStages,
    type EnemyModelAttachment,
    type EnemyModelHit,
    type EnemyModelHost,
    type ModelAttachmentSource
} from '../../model-assembly.ts';
import type {ResourceTransform} from '../../resource-contracts.ts';
import {validateResourceTransform} from '../../resource-schema.ts';
import {draftAttacks} from '../enemy-attack-list.ts';
import {type EnemyAppearance, type EnemyDraft} from '../enemy-editor-model.ts';
import {nativeEnemyLimbs, setNativeLimbValue, type NativeEnemyLimbType} from '../enemy-native-limbs.ts';
import {
    enemySpawningAbilityKind,
    enemySpawningProblems,
    vanillaSpawnEnemies,
    vanillaSpawnGroups,
    withSpawningAttack,
    type EnemySpawnChoice,
    type EnemySpawningAttack
} from '../enemy-spawning.ts';
import {
    enemyBehaviorSources,
    notFound,
    replaceDraft,
    type EnemyAttachmentFit,
    type EnemyBehaviorSource,
    type EnemyCommand,
    type EnemyCommandEnv
} from './enemy-command-context.ts';
import {applyLookArgs, checkLookArgs, lookClearParam, quaternionOf, type LookArgs} from './enemy-look-commands.ts';
import {deepCopyForgeJson, errorMessage} from '../../json.ts';
import type {EnemySkinBinding, Vector3} from '../enemy-skin-link.ts';
import {withSkinOffset} from '../enemy-skin-binding.ts';
import {duplicatedAttachment, newAttachment, replacedAttachment, withDeform, withoutDeform} from '../enemy-attachment-edit.ts';

// 攻击的出生来源、原生肢体、材质数值、挂在敌人身上的模型部件、挂载行为的命令。

const indexParam = z.number().int().min(0).describe("Number of the attack in the enemy's attack list, counted from 0, as enemy_attacks lists them");
const triple = (description: string) => z.array(z.number().describe('x, y or z')).min(3).max(3).describe(description).optional();
const colorTriple = (description: string) =>
    z.array(z.number().describe('A colour channel, 0 to 1 (a glow may go above 1)')).min(3).max(3).describe(description).optional();

// ---- 攻击的出生来源 ----

const spawnSources = ['original', 'group', 'enemy', 'draft'] as const;
const setSpawnSource: EnemyCommand = {
    id: 'enemy.setSpawnSource',
    workshop: 'enemy',
    summary:
        "For an attack that spawns other enemies (a birthing or Kraken attack, listed by enemy_attacks with spawns = true): choose what it spawns and how many. from picks the kind of source: group (a vanilla enemy group, id from enemy_spawnSources), enemy (one vanilla enemy), draft (another enemy of the player's, id from enemy_spawnSources) or original (the attack spawns what the game gives it). id is the group, enemy or draft id. count, delay (Kraken attacks only) and interval are seconds or numbers; leave from out to change only these for the source already chosen.",
    params: z.strictObject({
        attack: indexParam,
        from: z.enum(spawnSources).describe('What kind of source; leave out to keep the chosen one').optional(),
        id: z.string().describe('Id of the group, enemy or draft, as enemy_spawnSources lists it; not used with original').optional(),
        count: z.number().int().min(0).describe('How many enemies one use spawns').optional(),
        delay: z.number().min(0).describe('Seconds before the first spawn (Kraken attacks only)').optional(),
        interval: z.number().min(0).describe('Seconds between spawns').optional()
    }),
    example: {attack: 0, from: 'enemy', id: '20'},
    run: (draft, args: {attack: number; from?: (typeof spawnSources)[number]; id?: string; count?: number; delay?: number; interval?: number}, env) => {
        const rows = draftAttacks(draft, env.prototype),
            row = rows[args.attack];
        if (!row) throw notFound('Attack number ' + args.attack + ' (read the attacks with enemy_attacks)', 'attack');
        const kind = enemySpawningAbilityKind(row);
        if (!kind) throw new CommandFailure('INVALID', 'This attack does not spawn enemies; only birthing and Kraken attacks do', 'attack');
        if (kind === 'birthing' && args.delay !== undefined) throw new CommandFailure('BAD_ARGS', 'delay only applies to Kraken attacks', 'delay');
        const waveIndex = 0,
            existing = draft.spawningAttacks?.find(entry => entry.abilityIndex === args.attack && (entry.waveIndex ?? 0) === waveIndex);
        const settings = {count: args.count, delay: args.delay, interval: args.interval};
        if (args.from === 'original') {
            if (args.id !== undefined || Object.values(settings).some(value => value !== undefined))
                throw new CommandFailure('BAD_ARGS', 'original takes no id, count, delay or interval', 'from');
            replaceDraft(draft, withSpawningAttack(draft, undefined, args.attack, waveIndex, env.now()));
            return {attack: args.attack, from: 'original'};
        }
        let choice: EnemySpawnChoice | undefined = existing?.choice;
        if (args.from) {
            if (args.id === undefined) throw new CommandFailure('BAD_ARGS', 'from ' + args.from + ' needs an id from enemy_spawnSources', 'id');
            if (args.from === 'group') {
                const group = vanillaSpawnGroups().find(entry => String(entry.id) === args.id);
                if (!group) throw notFound('Group ' + args.id + ' (look groups up with enemy_spawnSources)', 'id');
                choice = {kind: 'group', groupId: group.id, name: group.name};
            } else if (args.from === 'enemy') {
                const enemy = vanillaSpawnEnemies().find(entry => String(entry.id) === args.id);
                if (!enemy) throw notFound('Enemy ' + args.id + ' (look enemies up with enemy_spawnSources)', 'id');
                choice = {kind: 'enemy', enemy: {kind: 'vanilla', enemyId: enemy.id, name: env.enemyName(enemy.id)}};
            } else {
                const other = env.spawnDrafts().find(entry => entry.id === args.id);
                if (!other) throw notFound('Enemy draft ' + args.id + ' (look drafts up with enemy_spawnSources)', 'id');
                choice = {kind: 'enemy', enemy: {kind: 'draft', draftId: other.id, name: other.name}};
            }
        } else if (!existing) throw new CommandFailure('BAD_ARGS', 'This attack has no source chosen yet: give from and id', 'from');
        else if (args.id !== undefined) throw new CommandFailure('BAD_ARGS', 'id needs from', 'from');
        if (Object.values(settings).every(value => value === undefined) && !args.from)
            throw new CommandFailure('BAD_ARGS', 'Give from, count, delay or interval', 'from');
        const next: EnemySpawningAttack = {...existing, abilityIndex: args.attack, ...(kind === 'kraken' ? {waveIndex} : {}), choice: choice!};
        if (args.count !== undefined) next.count = args.count;
        if (args.delay !== undefined) next.delay = args.delay;
        if (args.interval !== undefined) next.interval = args.interval;
        const problem = enemySpawningProblems([next], rows)[0];
        if (problem) throw new CommandFailure('BAD_ARGS', 'The spawn settings are not valid (' + problem.code + ')', problem.path);
        replaceDraft(draft, withSpawningAttack(draft, next, args.attack, waveIndex, env.now()));
        return {attack: args.attack, from: next.choice.kind === 'group' ? 'group' : next.choice.enemy.kind === 'vanilla' ? 'enemy' : 'draft'};
    }
};

// ---- 原生肢体 ----

const limbTypes: readonly NativeEnemyLimbType[] = ['normal', 'weakspot', 'armor'];
const setNativeLimb: EnemyCommand = {
    id: 'enemy.setNativeLimb',
    workshop: 'enemy',
    summary:
        'Change one numbered limb of an enemy that is made of limbs (a Kraken-type enemy; enemy_read lists the limbs): its type (normal, weakspot or armor) and the damage multiplier of a weakspot or armor limb. reset = true puts the limb back as the game has it. Only what is given changes.',
    params: z.strictObject({
        limb: z.number().int().min(0).describe('Limb number from enemy_read limbs'),
        type: z.enum(limbTypes).describe('normal takes plain damage; weakspot and armor take the multiplier').optional(),
        multiplier: z.number().min(0).describe('Damage multiplier of a weakspot or armor limb').optional(),
        reset: z.boolean().describe("true = back to the game's own type and multiplier").optional(),
        clear: z.enum(['type', 'multiplier']).describe("Put only this one back to the game's own").optional()
    }),
    example: {limb: 1, type: 'weakspot'},
    run: (draft, args: {limb: number; type?: NativeEnemyLimbType; multiplier?: number; reset?: boolean; clear?: 'type' | 'multiplier'}, env) => {
        if (args.reset !== true && args.clear === undefined && args.type === undefined && args.multiplier === undefined)
            throw new CommandFailure('BAD_ARGS', 'Give type, multiplier, clear or reset', 'type');
        if ((args.reset === true || args.clear !== undefined) && (args.type !== undefined || args.multiplier !== undefined))
            throw new CommandFailure('BAD_ARGS', 'reset and clear cannot be combined with type or multiplier', 'reset');
        const limbs = nativeEnemyLimbs(draft, env.prototype);
        if (!limbs.some(limb => limb.id === args.limb))
            throw notFound(
                'Limb ' +
                    args.limb +
                    (limbs.length ? ' (this enemy has the limbs ' + limbs.map(limb => limb.id).join(', ') + ')' : ' (this enemy has no numbered limbs)'),
                'limb'
            );
        try {
            let next: EnemyDraft = draft;
            if (args.clear !== undefined) next = setNativeLimbValue(next, env.prototype, args.limb, args.clear, undefined, env.now());
            else if (args.reset === true) {
                next = setNativeLimbValue(next, env.prototype, args.limb, 'type', undefined, env.now());
                next = setNativeLimbValue(next, env.prototype, args.limb, 'multiplier', undefined, env.now());
            } else {
                if (args.type !== undefined) next = setNativeLimbValue(next, env.prototype, args.limb, 'type', args.type, env.now());
                if (args.multiplier !== undefined) next = setNativeLimbValue(next, env.prototype, args.limb, 'multiplier', args.multiplier, env.now());
            }
            replaceDraft(draft, next);
        } catch (error) {
            throw new CommandFailure(
                'INVALID',
                error instanceof Error && error.message === 'native-limb-override-invalid'
                    ? 'A normal limb has no damage multiplier; make it a weakspot or armor first'
                    : errorMessage(error),
                'multiplier'
            );
        }
        return {limb: args.limb};
    }
};

// ---- 材质数值 ----

const setMaterialFloat: EnemyCommand = {
    id: 'enemy.setMaterialFloat',
    workshop: 'enemy',
    summary:
        "Set a number of the enemy's material (a shader value such as how strongly a surface glows or scrolls). name is one of the supported names enemy_look lists under materialFloats; the number is in the material's own unit, so start from the value enemy_look shows as the original.",
    params: z.strictObject({
        name: z.string().describe('Material number name, exactly as enemy_look materialFloats lists it'),
        value: z.number().describe('The new value')
    }),
    example: {name: '_GlueAmount', value: 0.5},
    run: (draft, args: {name: string; value: number}, env) => {
        const supported = env.materialFloats();
        if (!supported.some(entry => entry.name === args.name))
            throw notFound(
                'Material number ' +
                    args.name +
                    (supported.length
                        ? ' (supported: ' + supported.map(entry => entry.name).join(', ') + ')'
                        : " (this enemy's model has no material numbers that can be set)"),
                'name'
            );
        if (!Number.isFinite(args.value)) throw new CommandFailure('BAD_ARGS', 'value must be a finite number', 'value');
        replaceDraft(
            draft,
            env.editAppearance(draft, appearance => {
                appearance.materialFloats = [
                    ...(appearance.materialFloats ?? []).filter(entry => entry.name !== args.name),
                    {name: args.name, value: args.value}
                ];
            })
        );
        return {name: args.name, value: args.value};
    }
};
const removeMaterialFloat: EnemyCommand = {
    id: 'enemy.removeMaterialFloat',
    workshop: 'enemy',
    summary: "Put a material number back to the game's own value (name from enemy_look materialFloats), or every one of them with name all.",
    params: z.strictObject({name: z.string().describe('Material number name, or all')}),
    example: {name: 'all'},
    run: (draft, args: {name: string}, env) => {
        const entries = draft.appearance?.materialFloats ?? [];
        if (args.name !== 'all' && !entries.some(entry => entry.name === args.name))
            throw notFound('Material number ' + args.name + ' among the changed ones', 'name');
        replaceDraft(
            draft,
            env.editAppearance(draft, appearance => {
                const rest = args.name === 'all' ? [] : (appearance.materialFloats ?? []).filter(entry => entry.name !== args.name);
                if (rest.length) appearance.materialFloats = rest;
                else delete appearance.materialFloats;
            })
        );
        return {name: args.name};
    }
};

// ---- 挂在敌人身上的模型部件 ----

const hitTypes = ['normal', 'armor', 'weakpoint'] as const;
type HitType = (typeof hitTypes)[number];
const replaceChoices = ['none', ...ENEMY_REPLACEABLE_PARTS] as const;
const partParam = z.string().describe('Id of the model part, exactly as enemy_attachments lists it (starts with model:)');
const hostParam = z
    .string()
    .describe('Where it hangs: whole (the whole enemy), a part id such as head, or limb:<number>; enemy_attachments lists the places this enemy has')
    .optional();

const boneParam = z
    .string()
    .describe(
        'A bone under the place in host, by the id enemy_attachments lists for that place (the first one is the part itself, which is also where a part hangs when bone is left out); needs host to be a part or limb'
    )
    .optional();

const attachmentOf = (draft: EnemyDraft, id: string): EnemyModelAttachment => {
    const row = draft.appearance?.attachments?.find(entry => entry.id === id);
    if (!row) throw notFound('Model part ' + id + ' (list them with enemy_attachments)', 'part');
    return row;
};
function checkHost(env: {hostChoices(): readonly {value: string; label: string}[]}, host: string) {
    const choices = env.hostChoices();
    if (!choices.some(choice => choice.value === (host === 'whole' ? '' : host)))
        throw new CommandFailure(
            'NOT_FOUND',
            'This enemy cannot carry a part on ' +
                host +
                '; the places are ' +
                choices.map(choice => (choice.value === '' ? 'whole' : choice.value)).join(', '),
            'host'
        );
}
const replaceAttachment = (appearance: EnemyAppearance, id: string, change: (row: EnemyModelAttachment) => EnemyModelAttachment) => {
    appearance.attachments = (appearance.attachments ?? []).map(row => (row.id === id ? change(deepCopyForgeJson(row)) : row));
};
const checkTransform = (transform: ResourceTransform) => {
    try {
        validateResourceTransform(transform);
    } catch (error) {
        throw new CommandFailure('BAD_ARGS', errorMessage(error), 'position');
    }
};

interface AddedPart {
    source: ModelAttachmentSource;
    host: EnemyModelHost;
    fit: EnemyAttachmentFit | null;
    skin: EnemySkinBinding | null;
}
/** The place a command names: the whole enemy, a part or limb, or a bone under one. */
async function hostOf(env: EnemyCommandEnv, host: string | undefined, bone: string | undefined): Promise<EnemyModelHost> {
    const place = host ?? 'whole';
    checkHost(env, place);
    if (bone === undefined) return env.attachHost(place === 'whole' ? null : place);
    if (place === 'whole') throw new CommandFailure('BAD_ARGS', 'bone needs host to be a part or limb', 'bone');
    return env.boneHost(place, bone);
}
const addModelPart: EnemyCommand = {
    id: 'enemy.addModelPart',
    workshop: 'enemy',
    summary:
        "Hang a model on the enemy: a model from the model library (a vanilla model id) or one of the player's own saved models (work:<id>), chosen with enemy_attachments. It is placed from the model's real size at the chosen place (a part, a limb or a bone under one) and takes shots on its own surface as a normal part; make it armor or a weak point with enemy.setModelPartHit and move it with enemy.moveModelPart. A saved model that has its own skeleton is put on the whole enemy and follows its bones (leave host and bone out); give such a part's bones offsets with enemy.setSkinOffset. This waits for the 3D preview of the enemy; if the preview is not showing, it fails.",
    params: z.strictObject({
        source: z.string().describe('A model id from enemy_attachments, or work:<id> for a saved model'),
        host: hostParam,
        bone: boneParam
    }),
    example: {source: 'work:model:1234', host: 'head'},
    prepare: async (args: {source: string; host?: string; bone?: string}, env): Promise<AddedPart> => {
        const source = await env.attachmentSource(args.source),
            skin = await env.attachmentSkin(source);
        if (skin) {
            if ((args.host ?? 'whole') !== 'whole' || args.bone !== undefined)
                throw new CommandFailure('BAD_ARGS', 'A model with its own skeleton rides the whole enemy: leave host and bone out', 'host');
            return {source, host: await env.attachHost(null), fit: null, skin};
        }
        return {source, host: await hostOf(env, args.host, args.bone), fit: await env.attachmentFit(source), skin: null};
    },
    run: (draft, _args, env, prepared: AddedPart) => {
        if (prepared.fit) checkTransform(prepared.fit.transform);
        const id = 'model:' + crypto.randomUUID();
        replaceDraft(
            draft,
            env.editAppearance(draft, appearance => {
                appearance.attachments = [
                    ...(appearance.attachments ?? []),
                    newAttachment(id, deepCopyForgeJson(prepared.source), deepCopyForgeJson(prepared.host), deepCopyForgeJson(prepared.fit), prepared.skin)
                ];
            })
        );
        return {part: id};
    }
};

const moveModelPart: EnemyCommand = {
    id: 'enemy.moveModelPart',
    workshop: 'enemy',
    summary:
        'Move a model part of the enemy: hang it on another place (host: the whole enemy, a part or a limb; with bone, one bone under it), or change its position (metres, relative to where it hangs), rotation (degrees x, y, z) or scale. Only what is given changes. A part that follows the bones is taken off them when it goes to a part or bone, and a part that has its own skeleton stays on the whole enemy. Changing host waits for the 3D preview of the enemy.',
    params: z.strictObject({
        part: partParam,
        host: hostParam,
        bone: boneParam,
        position: triple('Metres x, y, z'),
        rotation: triple('Degrees x, y, z'),
        scale: triple('Scale factors x, y, z; not 0')
    }),
    example: {part: 'model:1', position: [0, 0.2, 0]},
    prepare: async (args: {part: string; host?: string; bone?: string}, env): Promise<EnemyModelHost | undefined> => {
        if (args.host === undefined) {
            if (args.bone !== undefined) throw new CommandFailure('BAD_ARGS', 'bone needs host', 'host');
            return undefined;
        }
        return hostOf(env, args.host, args.bone);
    },
    run: (
        draft,
        args: {part: string; host?: string; bone?: string; position?: number[]; rotation?: number[]; scale?: number[]},
        env,
        host: EnemyModelHost | undefined
    ) => {
        const current = attachmentOf(draft, args.part);
        if (args.host === undefined && !args.position && !args.rotation && !args.scale)
            throw new CommandFailure('BAD_ARGS', 'Give host, position, rotation or scale', 'position');
        if (args.scale?.some(axis => axis === 0)) throw new CommandFailure('BAD_ARGS', 'scale cannot be 0', 'scale');
        if (current.skin && host && (args.host ?? 'whole') !== 'whole')
            throw new CommandFailure('BAD_ARGS', 'A part with its own skeleton rides the whole enemy; it cannot hang on a part or bone', 'host');
        replaceDraft(
            draft,
            env.editAppearance(draft, appearance =>
                replaceAttachment(appearance, args.part, row => {
                    const transform = deepCopyForgeJson(row.transform);
                    if (args.position) transform.position = args.position as unknown as ResourceTransform['position'];
                    if (args.rotation) transform.rotation = quaternionOf(args.rotation);
                    if (args.scale) transform.scale = args.scale as unknown as ResourceTransform['scale'];
                    checkTransform(transform);
                    const moved = {...row, ...(host ? {host: deepCopyForgeJson(host)} : {}), transform};
                    return host && (args.host ?? 'whole') !== 'whole' && moved.deform ? withoutDeform(moved) : moved;
                })
            )
        );
        return {part: args.part};
    }
};

const setModelPartHit: EnemyCommand = {
    id: 'enemy.setModelPartHit',
    workshop: 'enemy',
    summary:
        'Decide how shots treat a model part. Every part takes shots on its own surface, shown or invisible. type: normal (plain damage), armor (takes less) or weakpoint (takes more); a part can have its own health, be breakable and show cracks as it loses health. multiplier is the damage factor of armor or a weak point (1 = plain damage); health in hit points; crackAt the remaining-health percentages (strictly decreasing, 1 to 99, at most four) where a crack stage appears. replaces names the original body part this model stands in for: that part is taken out (not drawn, no shadow, no more shots); none puts it back. A value left out keeps its current value.',
    params: z.strictObject({
        part: partParam,
        type: z.enum(hitTypes).describe('How shots treat the part').optional(),
        multiplier: z.number().min(0).describe('Damage factor of armor or a weak point').optional(),
        health: z.number().min(0.001).describe('Hit points of this part').optional(),
        breakable: z.boolean().describe('true = it can be destroyed').optional(),
        crackAt: z
            .array(z.number().min(1).max(99).describe('A percentage'))
            .max(maximumCrackStages)
            .describe('Remaining-health percentages where cracks appear; empty = no cracks')
            .optional(),
        replaces: z.enum(replaceChoices).describe('The original body part this model stands in for, or none').optional(),
        clear: z
            .array(z.enum(['multiplier', 'health']).describe('A number'))
            .describe('Numbers to take off again: health then follows the part it sits on, multiplier the value the game gives that part')
            .optional()
    }),
    example: {part: 'model:1', type: 'armor'},
    run: (
        draft,
        args: {
            part: string;
            type?: HitType;
            multiplier?: number;
            health?: number;
            breakable?: boolean;
            crackAt?: number[];
            replaces?: (typeof replaceChoices)[number];
            clear?: ('multiplier' | 'health')[];
        },
        env
    ) => {
        const row = attachmentOf(draft, args.part),
            current = row.hit,
            type = args.type ?? current?.type ?? 'normal',
            clear = args.clear ?? [];
        if (Object.keys(args).length === 1)
            throw new CommandFailure('BAD_ARGS', 'Give at least one of type, multiplier, health, breakable, crackAt, replaces, clear', 'type');
        if (type === 'normal' && args.multiplier !== undefined)
            throw new CommandFailure('BAD_ARGS', 'A normal part has no damage factor; give type armor or weakpoint too', 'multiplier');
        const both = clear.find(key => args[key] !== undefined);
        if (both) throw new CommandFailure('BAD_ARGS', both + ' is both set and cleared', 'clear');
        const crackAt = args.crackAt ?? current?.crackAt ?? [];
        if (crackAt.length > maximumCrackStages || crackAt.some((stage, index) => !(stage > 0 && stage < 100) || (index > 0 && stage >= crackAt[index - 1]!)))
            throw new CommandFailure(
                'BAD_ARGS',
                'crackAt must fall strictly from high to low, between 1 and 99, at most ' + maximumCrackStages + ' stages',
                'crackAt'
            );
        const hit: EnemyModelHit = {
            type,
            health: clear.includes('health') ? null : (args.health ?? current?.health ?? null),
            breakable: args.breakable ?? current?.breakable ?? false,
            multiplier: type === 'normal' || clear.includes('multiplier') ? null : (args.multiplier ?? current?.multiplier ?? null),
            crackAt: [...crackAt]
        };
        replaceDraft(
            draft,
            env.editAppearance(draft, appearance =>
                replaceAttachment(appearance, args.part, value => {
                    const {replaces: old, ...rest} = value,
                        replaces = args.replaces === undefined ? old : args.replaces === 'none' ? undefined : args.replaces;
                    return {...rest, hit, ...(replaces ? {replaces} : {})};
                })
            )
        );
        return {part: args.part, type};
    }
};

const setModelPartLook: EnemyCommand = {
    id: 'enemy.setModelPartLook',
    workshop: 'enemy',
    summary:
        'Colour and glow of a model part of the enemy: tint colours it, glowColor and glowBrightness make it glow, invisible hides its body (its shadow stays and it still takes hits). reset = true removes everything set on the part; the other fields change what is given and keep the rest.',
    params: z.strictObject({
        part: partParam,
        tint: colorTriple('Tint: red, green, blue, 0 to 1'),
        glowColor: colorTriple('Glow colour: red, green, blue, 0 to 1'),
        glowBrightness: z.number().min(0).describe('Glow strength, 1 = normal').optional(),
        invisible: z.boolean().describe('true: not drawn but still casts its shadow and still takes hits; false: shown').optional(),
        clear: lookClearParam,
        reset: z.boolean().describe("true = remove the part's own colour and glow").optional()
    }),
    example: {part: 'model:1', tint: [1, 0.3, 0.3]},
    run: (draft, args: {part: string} & LookArgs, env) => {
        attachmentOf(draft, args.part);
        checkLookArgs(args);
        replaceDraft(
            draft,
            env.editAppearance(draft, appearance =>
                replaceAttachment(appearance, args.part, row => {
                    const {appearance: old, ...rest} = row;
                    if (args.reset === true) return rest;
                    const look: ModelPartAppearance = deepCopyForgeJson(old ?? {});
                    applyLookArgs(look, args);
                    return Object.keys(look).length ? {...rest, appearance: look} : rest;
                })
            )
        );
        return {part: args.part};
    }
};

interface ReplacedPart {
    source: ModelAttachmentSource;
    fit: EnemyAttachmentFit;
    skin: EnemySkinBinding | null;
    whole: EnemyModelHost;
}
const replaceModelPart: EnemyCommand = {
    id: 'enemy.replaceModelPart',
    workshop: 'enemy',
    summary:
        "Swap the model of a model part for another one from the model library or the player's saved models (source as in enemy.addModelPart). Its place, hit settings and look stay; shots then hit the new model's surface. A saved model with its own skeleton goes on the whole enemy and follows its bones; swapping such a model for a plain one puts the part back as a plain part. This waits for the 3D preview of the enemy.",
    params: z.strictObject({part: partParam, source: z.string().describe('A model id from enemy_attachments, or work:<id>')}),
    example: {part: 'model:1', source: 'work:model:1234'},
    prepare: async (args: {source: string}, env): Promise<ReplacedPart> => {
        const source = await env.attachmentSource(args.source);
        return {source, skin: await env.attachmentSkin(source), fit: await env.attachmentFit(source), whole: await env.attachHost(null)};
    },
    run: (draft, args: {part: string}, env, {source, fit, skin, whole}: ReplacedPart) => {
        attachmentOf(draft, args.part);
        replaceDraft(
            draft,
            env.editAppearance(draft, appearance =>
                replaceAttachment(appearance, args.part, row =>
                    replacedAttachment(
                        row,
                        {source: deepCopyForgeJson(source), hitMesh: deepCopyForgeJson(fit.hitMesh), skin, whole: deepCopyForgeJson(whole)},
                        next => env.deformRefusal(next) !== null
                    )
                )
            )
        );
        return {part: args.part};
    }
};

const copyModelPart: EnemyCommand = {
    id: 'enemy.copyModelPart',
    workshop: 'enemy',
    summary:
        'Copy model parts of the enemy: each copy has the same model, place, hit settings and look, moved 5 cm along x so the two can be told apart. Returns the new ids, in the order of parts.',
    params: z.strictObject({parts: z.array(z.string().describe('A model part id')).min(1).describe('Ids of the model parts, as enemy_attachments lists them')}),
    example: {parts: ['model:1']},
    run: (draft, args: {parts: string[]}, env) => {
        for (const id of args.parts) attachmentOf(draft, id);
        const copies = new Map(args.parts.map(id => [id, 'model:' + crypto.randomUUID()] as const));
        replaceDraft(
            draft,
            env.editAppearance(draft, appearance => {
                appearance.attachments = (appearance.attachments ?? []).flatMap(row => {
                    const copy = copies.get(row.id);
                    return copy ? [row, duplicatedAttachment(row, copy)] : [row];
                });
            })
        );
        return {parts: [...copies.values()]};
    }
};

const setModelPartDeform: EnemyCommand = {
    id: 'enemy.setModelPartDeform',
    workshop: 'enemy',
    summary:
        "Make a model part that is a whole vanilla enemy model follow the enemy's own bones (on = true; the part moves onto the whole enemy, keeping its place at rest) instead of hanging still on one point, or hang it still again (on = false). It fails with the reason when the two skeletons have no checked bone mapping. A part with its own skeleton always follows the bones.",
    params: z.strictObject({part: partParam, on: z.boolean().describe('true = follow the enemy bones; false = hang on a point')}),
    example: {part: 'model:1', on: true},
    prepare: async (_args, env): Promise<EnemyModelHost> => env.attachHost(null),
    run: (draft, args: {part: string; on: boolean}, env, whole: EnemyModelHost) => {
        const row = attachmentOf(draft, args.part);
        if (row.skin) throw new CommandFailure('INVALID', 'A part with its own skeleton always follows the bones', 'part');
        if (args.on) {
            const reason = env.deformRefusal(row);
            if (reason) throw new CommandFailure('INVALID', reason, 'part');
        }
        replaceDraft(
            draft,
            env.editAppearance(draft, appearance =>
                replaceAttachment(appearance, args.part, value => (args.on ? withDeform(value, whole) : withoutDeform(value)))
            )
        );
        return {part: args.part, on: args.on};
    }
};

const setSkinOffset: EnemyCommand = {
    id: 'enemy.setSkinOffset',
    workshop: 'enemy',
    summary:
        "Move one bone of a model part that has its own skeleton (enemy_attachments lists its bones as skinBones): offset is metres in the model's own axes, and the bones under it and the skin on them move with it. The hips are not offset; place the whole part with enemy.moveModelPart.",
    params: z.strictObject({
        part: partParam,
        bone: z.string().describe('A bone name from enemy_attachments skinBones of that part'),
        offset: z.array(z.number().describe('x, y or z')).min(3).max(3).describe('Metres x, y, z')
    }),
    example: {part: 'model:1', bone: 'Spine', offset: [0, 0.05, 0]},
    run: (draft, args: {part: string; bone: string; offset: number[]}, env) => {
        const row = attachmentOf(draft, args.part),
            bones = row.skin?.links.slice(1).map(link => link.model) ?? [];
        if (!row.skin) throw new CommandFailure('INVALID', 'This part has no skeleton of its own', 'part');
        if (!bones.includes(args.bone)) throw notFound('Bone ' + args.bone + ' (the bones are ' + bones.join(', ') + ')', 'bone');
        replaceDraft(
            draft,
            env.editAppearance(draft, appearance =>
                replaceAttachment(appearance, args.part, value => ({...value, skin: withSkinOffset(value.skin!, args.bone, args.offset as Vector3)}))
            )
        );
        return {part: args.part, bone: args.bone};
    }
};

const removeModelPart: EnemyCommand = {
    id: 'enemy.removeModelPart',
    workshop: 'enemy',
    summary: 'Take model parts off the enemy.',
    params: z.strictObject({
        parts: z.array(z.string().describe('A model part id')).min(1).describe('Ids of the model parts, as enemy_attachments lists them')
    }),
    example: {parts: ['model:1']},
    run: (draft, args: {parts: string[]}, env) => {
        for (const id of args.parts) attachmentOf(draft, id);
        replaceDraft(
            draft,
            env.editAppearance(draft, appearance => {
                const rest = (appearance.attachments ?? []).filter(row => !args.parts.includes(row.id));
                if (rest.length) appearance.attachments = rest;
                else delete appearance.attachments;
            })
        );
        return {removed: args.parts.length};
    }
};
// ---- 挂载行为（攻击效果以外） ----

const mountBehavior: EnemyCommand = {
    id: 'enemy.mountBehavior',
    workshop: 'enemy',
    summary:
        'Give the enemy a behavior (a trigger: when something happens, do something): from the official templates (from template, id from enemy_behaviors) one the player saved in the behavior workshop (from saved, id from enemy_behaviors), one published to the community (from community, id from site_community with workshop behavior) or a new empty one (from blank, no id). It is added as a copy tied to this enemy; it fails with the reason when the behavior does not fit an enemy. Edit it with enemy_openBehavior, which takes the returned mount id.',
    params: z.strictObject({
        from: z
            .enum(enemyBehaviorSources)
            .describe('template = an official template, saved = one the player saved, community = a published one, blank = a new empty one'),
        id: z.string().describe('Template id or saved behavior key from enemy_behaviors, or the id of a published behavior; not used with blank').optional(),
        values: z
            .record(z.string(), z.string())
            .describe('For a template: its values as JSON text by the value id enemy_behaviors lists; what is left out keeps the default of the template')
            .optional()
    }),
    example: {from: 'template', id: 't-enemy-attack-bleed'},
    prepare: async (args: {from: EnemyBehaviorSource; id?: string; values?: Record<string, string>}, env, draft) => env.behaviorToMount(draft, args),
    run: (draft, _args, env, document: GraphDocument) => {
        const library = draft.behaviors ?? emptyBehaviorLibrary();
        const existing = library.references.find(row => row.behavior === document.id);
        if (existing) return {behavior: existing.id, alreadyMounted: true};
        const id = crypto.randomUUID();
        replaceDraft(draft, {...draft, behaviors: attachBehavior(library, document, 'enemy', id), updatedAt: env.now()} as EnemyDraft);
        return {behavior: id};
    }
};
const unmountBehavior: EnemyCommand = {
    id: 'enemy.unmountBehavior',
    workshop: 'enemy',
    summary:
        'Take a behavior off the enemy (id from enemy_behaviors mounted). The attack effects are switched with enemy.setAttackEffect; this works on every mounted behavior.',
    params: z.strictObject({behavior: z.string().describe('Mount id from enemy_behaviors')}),
    example: {behavior: '0c1f2a'},
    run: (draft, args: {behavior: string}, env) => {
        if (!draft.behaviors?.references.some(row => row.id === args.behavior))
            throw notFound('Behavior ' + args.behavior + ' (list them with enemy_behaviors)', 'behavior');
        replaceDraft(draft, {...draft, behaviors: removeBehavior(draft.behaviors, args.behavior), updatedAt: env.now()} as EnemyDraft);
        return {behavior: args.behavior};
    }
};

export const enemyExtraCommands: readonly EnemyCommand[] = [
    setSpawnSource,
    setNativeLimb,
    setMaterialFloat,
    removeMaterialFloat,
    addModelPart,
    moveModelPart,
    setModelPartHit,
    setModelPartLook,
    replaceModelPart,
    copyModelPart,
    setModelPartDeform,
    setSkinOffset,
    removeModelPart,
    mountBehavior,
    unmountBehavior
];
