import {z} from 'zod';
import {CommandFailure} from '../../lib/page-commands.ts';
import {attachBehavior, emptyBehaviorLibrary, removeBehavior, replaceBehaviorDocument} from '../../behavior-library.ts';
import {blankGraphDocument, type GraphDocument} from '../../graph-document.ts';
import type {JsonValue} from '../../contracts.ts';
import {deepCopyForgeJson, isRecord, jsonEqual} from '../../json.ts';
import {isWorkPreviewShot} from '../../map/map-preview-image.ts';
import {validateResourceTransform} from '../../resource-schema.ts';
import {validateModelPartAppearance, type ModelPartAppearance} from '../../composed-model.ts';
import type {EnemyModelAttachment} from '../../model-assembly.ts';
import {ABILITIES_ID} from '../enemy-authoring-fields.ts';
import type {NativeEnemyAbility} from '../enemy-authoring-reference.ts';
import {draftAttacks, writeAttacks, type AbilityUndo} from '../enemy-attack-list.ts';
import {ENEMY_ACTION_SLOTS, enemyActionProblems, type EnemyActionChoice, type EnemyActionSlot} from '../enemy-actions.ts';
import {
    draftEditableIds,
    draftValue,
    resetParameter,
    setDraftAction,
    setDraftValue,
    withEnemyLook,
    type EnemyDraft,
    type EnemyGlowPulse,
    type EnemyLookTarget,
    type EnemyMaterialFloat
} from '../enemy-editor-model.ts';
import {
    enemyForgeField,
    enemyForgeProblems,
    enemyForgeScalarProblem,
    ENEMY_ANIM_HANDLE_BLOCK,
    ENEMY_ANIMATION_CONTROLLERS,
    withEnemyControllerValue,
    withEnemyForgeValue,
    type EnemyForgeField,
    type EnemyForgeScalar,
    type EnemyForgeValue
} from '../enemy-forge-fields.ts';
import {ENEMY_GROUPS, resetEnemyGroup, type EnemyGroup} from '../enemy-groups.ts';
import {ENEMY_SOUND_SLOTS, enemySoundParameter, enemySoundProblems, type EnemySoundChoice, type EnemySoundSlot} from '../enemy-sounds.ts';
import {enemySpawningAbilityKind, enemySpawningProblems, withSpawningAttack, type EnemySpawningAttack} from '../enemy-spawning.ts';
import {notFound, replaceDraft, type EnemyCommand} from './enemy-command-context.ts';
import {checkForgeKept, forgeProblems} from './enemy-look-commands.ts';

// 检查器自己的编辑形状：攻击列表、出生攻击、Forge 字段组、声音与动作、整组还原、外观里的整张表、行为与预览图。
// 检查器和聊天都只经这些命令改敌人，算法仍是 enemy-editor-model 等领域模块里的那一份。

const slotOf = <T extends string>(slots: readonly T[], slot: string, what: string): T => {
    if (!(slots as readonly string[]).includes(slot)) throw new CommandFailure('BAD_ARGS', what + ' must be one of ' + slots.join(', '), 'slot');
    return slot as T;
};
const problems = (list: readonly string[], path: string) => {
    if (list.length) throw new CommandFailure('INVALID', list.join('; '), path);
};
function withoutSound(draft: EnemyDraft, slot: EnemySoundSlot, now: number): EnemyDraft {
    const {[slot]: _cleared, ...sounds} = draft.sounds ?? {},
        next: EnemyDraft = {...draft, updatedAt: now, sounds};
    if (!Object.keys(sounds).length) delete next.sounds;
    return next;
}
function writeForge(draft: EnemyDraft, forgeFields: EnemyDraft['forgeFields'], now: number): EnemyDraft {
    const next = {...draft, updatedAt: now};
    if (forgeFields) next.forgeFields = forgeFields;
    else delete next.forgeFields;
    return next;
}

/** The value can stand where the original stands: the same type, and the same keys of an object (a list may have any length). */
function sameShape(value: unknown, original: unknown): boolean {
    if (original === undefined || original === null) return true;
    if (Array.isArray(original)) return Array.isArray(value) && value.every(item => !original.length || sameShape(item, original[0]));
    if (isRecord(original))
        return (
            isRecord(value) &&
            Object.keys(value).length === Object.keys(original).length &&
            Object.keys(original).every(key => sameShape(value[key], original[key]))
        );
    return typeof value === typeof original;
}
const setValue: EnemyCommand = {
    id: 'enemy.setValue',
    workshop: 'enemy',
    summary:
        'Set a field of the enemy to a value in the shape the game keeps it (the value enemy_fields shows). For numbers, switches, ranges, choices, vectors and walking styles prefer the matching tool, which checks the value more closely.',
    params: z.strictObject({
        field: z.string().describe('Field id, exactly as enemy_fields returns it'),
        value: z.unknown().nonoptional().describe("The value in the game's own shape")
    }),
    example: {field: 'enemyData.ModelDatas[0].SizeRange', value: {x: 0.9, y: 1.1}},
    run: (draft, args: {field: string; value: JsonValue}, env) => {
        if (args.field === ABILITIES_ID) throw new CommandFailure('BAD_ARGS', 'The attack list is set with enemy.setAttacks', 'field');
        if (!draftEditableIds(env.prototype, draft.sourceVariant).has(args.field))
            throw new CommandFailure('INVALID', 'Field ' + args.field + ' cannot be changed on this enemy', 'field');
        const original = draft.baseValues[args.field] ?? env.prototype.parameters.find(row => row.id === args.field)?.value;
        if (!sameShape(args.value, original))
            throw new CommandFailure('BAD_ARGS', 'value does not have the shape of this field; the original is ' + JSON.stringify(original), 'value');
        replaceDraft(draft, setDraftValue(draft, args.field, args.value, env.now()));
        return {field: args.field};
    }
};

const setAttacks: EnemyCommand = {
    id: 'enemy.setAttacks',
    workshop: 'enemy',
    summary:
        'Replace the whole attack list (the shape enemy_read shows with raw, under attacks). Removing every attack of a kind that has its own settings (birthing, pouncer, fog) clears those settings too; the result names them.',
    params: z.strictObject({attacks: z.unknown().nonoptional().describe("The attacks in order, each in the game's own shape")}),
    example: {attacks: []},
    run: (draft, args: {attacks: JsonValue}, env) => {
        if (!Array.isArray(args.attacks)) throw new CommandFailure('BAD_ARGS', 'attacks must be a list', 'attacks');
        const bad = args.attacks.findIndex(row => !isRecord(row) || typeof row.AbilityType !== 'number' || typeof row.AbilityPrefab !== 'string');
        if (bad >= 0)
            throw new CommandFailure(
                'BAD_ARGS',
                'Attack ' + bad + ' has no AbilityType and AbilityPrefab; take the shape from enemy_read with raw (attacks)',
                'attacks'
            );
        const written = writeAttacks(draft, env.prototype, args.attacks, env.now());
        replaceDraft(draft, written.draft);
        return {dropped: written.dropped, undo: written.undo, reach: written.reach};
    }
};

/** 撤销提示条：把删掉的一条攻击和随它清掉的参数放回去；攻击列表之后又改过就拒绝，不盖掉后来的改动。 */
const restoreAttack: EnemyCommand = {
    id: 'enemy.restoreAttack',
    workshop: 'enemy',
    summary: 'Put back an attack removed a moment ago, with the settings that went with it (undo of a removal).',
    params: z.strictObject({
        index: z.number().int().min(0).describe('Where the attack was'),
        attack: z.record(z.string(), z.unknown()).describe('The removed attack'),
        undo: z.record(z.string(), z.unknown()).describe('What enemy.setAttacks returned as undo')
    }),
    example: {
        index: 0,
        attack: {AbilityType: 1, AbilityPrefab: 'Assets/AssetPrefabs/Characters/Enemies/Abilities/EAB_StrikerMelee.prefab', Enabled: true, Cooldown: 3},
        undo: {documentId: 'the id in undo', values: {}, cleared: []}
    },
    run: (draft, args: {index: number; attack: NativeEnemyAbility; undo: AbilityUndo}, env) => {
        const parameter = env.prototype.parameters.find(row => row.id === ABILITIES_ID);
        if (!parameter) throw new CommandFailure('INVALID', 'This enemy has no attack list', 'index');
        const undo = args.undo,
            expected = undo.values?.[ABILITIES_ID];
        const same = (a: unknown, b: unknown) => jsonEqual(a, b);
        if (draft.id !== undo.documentId || (expected === undefined ? !same(draft.values, undo.values) : !same(draft.values[ABILITIES_ID], expected)))
            throw new CommandFailure('STALE', 'The attacks changed since; the removal can no longer be undone here', 'undo');
        const now = env.now(),
            current = draftValue(draft, parameter),
            next = [...(Array.isArray(current) ? current : [])];
        next.splice(Math.min(args.index, next.length), 0, deepCopyForgeJson(args.attack) as unknown as JsonValue);
        let restored = setDraftValue(draft, ABILITIES_ID, next, now),
            forgeFields = restored.forgeFields;
        for (const field of undo.cleared)
            if (forgeFields?.[field.block]?.[field.path] === undefined)
                forgeFields = withEnemyForgeValue(forgeFields, field.block, field.path, deepCopyForgeJson(field.value));
        if (forgeFields !== restored.forgeFields) restored = {...restored, forgeFields};
        if (undo.spawningAttacks) restored.spawningAttacks = deepCopyForgeJson(undo.spawningAttacks);
        else delete restored.spawningAttacks;
        replaceDraft(draft, restored);
        return {restored: true};
    }
};

const setSpawningAttack: EnemyCommand = {
    id: 'enemy.setSpawningAttack',
    workshop: 'enemy',
    summary:
        'Set (or with no spawn remove) what one spawning attack spawns, in the shape enemy_read shows with raw, under spawningAttacks. The spawn source alone is set with enemy.setSpawnSource.',
    params: z.strictObject({
        ability: z.number().int().min(0).describe('Attack number'),
        wave: z.number().int().min(0).describe('Wave of a multi-wave spawner; 0 otherwise').optional(),
        spawn: z.record(z.string(), z.unknown()).describe('The spawn settings; leave out to remove').optional()
    }),
    example: {ability: 0},
    run: (draft, args: {ability: number; wave?: number; spawn?: EnemySpawningAttack}, env) => {
        const rows = draftAttacks(draft, env.prototype),
            row = rows[args.ability];
        if (!row || !enemySpawningAbilityKind(row))
            throw new CommandFailure(
                'INVALID',
                'Attack ' + args.ability + ' does not spawn enemies; enemy_attacks marks the ones that do with spawns',
                'ability'
            );
        const problem = args.spawn === undefined ? undefined : enemySpawningProblems([args.spawn], rows)[0];
        if (problem) throw new CommandFailure('BAD_ARGS', 'The spawn settings are not valid (' + problem.code + ')', 'spawn');
        replaceDraft(draft, withSpawningAttack(draft, args.spawn, args.ability, args.wave ?? 0, env.now()));
        return {ability: args.ability};
    }
};

const setForgeFields: EnemyCommand = {
    id: 'enemy.setForgeFields',
    workshop: 'enemy',
    summary:
        "Set several forge fields at once by block and path (the fields enemy_fields lists as enemy.<block>.<path>; enemy_read with raw shows the ones set, under forgeFields); a value left out puts that field back to the game's own. One step to undo.",
    params: z.strictObject({
        fields: z
            .array(
                z
                    .strictObject({
                        block: z.string().describe('Block id'),
                        path: z.string().describe('Path in the block'),
                        value: z.unknown().describe('The value; leave out to put it back').optional()
                    })
                    .describe('One field')
            )
            .min(1)
            .describe('The fields')
    }),
    example: {fields: [{block: 'forge.eec.Model.Marker', path: 'Icon', value: 'triangle'}]},
    run: (draft, args: {fields: {block: string; path: string; value?: EnemyForgeValue}[]}, env) => {
        let forgeFields = draft.forgeFields;
        const given: EnemyForgeField[] = [];
        for (const {block, path, value} of args.fields) {
            const field = enemyForgeField(block, path);
            if (!field) throw notFound('Field ' + path + ' of block ' + block + ' (look fields up with enemy_fields)', 'fields');
            forgeFields = withEnemyForgeValue(forgeFields, block, path, value);
            if (value !== undefined) given.push(field);
        }
        for (const field of given) checkForgeKept(field, forgeFields, 'fields');
        const issue = enemyForgeProblems(forgeFields).find(problem => given.some(field => problem.path === field.block + '.' + field.path));
        if (issue) throw new CommandFailure('BAD_ARGS', issue.path + ' needs ' + (forgeProblems[issue.code] ?? issue.code), 'fields');
        replaceDraft(draft, writeForge(draft, forgeFields, env.now()));
        return {fields: args.fields.length};
    }
};

const setGaitField: EnemyCommand = {
    id: 'enemy.setGaitField',
    workshop: 'enemy',
    summary:
        "Set one forge field for one walking style (a path of block forge.eec.Model.AnimHandle, as enemy_fields lists it with its gaits); leave value out to put it back to the game's own.",
    params: z.strictObject({
        path: z.string().describe('Field path'),
        gait: z.literal([...ENEMY_ANIMATION_CONTROLLERS]).describe('Walking style number, one of the gaits enemy_fields lists for the field'),
        value: z.unknown().describe('The value; leave out to put it back').optional()
    }),
    example: {path: 'WalkSpeed', gait: 1},
    run: (draft, args: {path: string; gait: number; value?: EnemyForgeScalar}, env) => {
        const field = enemyForgeField(ENEMY_ANIM_HANDLE_BLOCK, args.path);
        if (!field) throw notFound('Field ' + args.path + ' among the fields per walking style (look them up with enemy_fields)', 'path');
        const issue = args.value === undefined ? null : enemyForgeScalarProblem(field, args.value);
        if (issue) throw new CommandFailure('BAD_ARGS', args.path + ' needs ' + (forgeProblems[issue] ?? issue), 'value');
        replaceDraft(draft, writeForge(draft, withEnemyControllerValue(draft.forgeFields, args.path, args.gait, args.value), env.now()));
        return {path: args.path, gait: args.gait};
    }
};

const soundSlot = z.enum(ENEMY_SOUND_SLOTS).describe('The moment the sound plays');
const setSound: EnemyCommand = {
    id: 'enemy.setSound',
    workshop: 'enemy',
    summary:
        "Play a sound at one moment of the enemy: a sound of the player's audio library (mine, an id from enemy_sounds; enemy_addSound puts an audio file there), a published sound (community, an id from enemy_sounds with from community) or a game sound by its event number (gameEvent, from enemy_sounds). The sound chosen before is dropped.",
    params: z.strictObject({
        slot: soundSlot,
        mine: z.string().describe("Id of a sound in the player's audio library, from enemy_sounds").optional(),
        sound: z.record(z.string(), z.unknown()).describe('A sound of the audio library, as the page picker hands it over').optional(),
        community: z.string().describe('Id of a published sound, from enemy_sounds with from community').optional(),
        gameEvent: z.number().int().min(0).describe('A game sound event number; 0 = no sound').optional()
    }),
    example: {slot: 'scream', gameEvent: 0},
    prepare: async (args: {mine?: string; community?: string; gameEvent?: number}, env): Promise<EnemySoundChoice | undefined> => {
        if (args.gameEvent && !(await env.gameSound(args.gameEvent)))
            throw notFound('Game sound ' + args.gameEvent + ' (search sounds with enemy_sounds)', 'gameEvent');
        return args.mine !== undefined ? env.librarySound(args.mine) : args.community !== undefined ? env.communitySound(args.community) : undefined;
    },
    run: (
        draft,
        args: {slot: string; mine?: string; community?: string; sound?: EnemySoundChoice; gameEvent?: number},
        env,
        mine: EnemySoundChoice | undefined
    ) => {
        const slot = slotOf(ENEMY_SOUND_SLOTS, args.slot, 'slot'),
            now = env.now(),
            parameterId = enemySoundParameter(slot),
            sound = mine ?? args.sound;
        if ([args.mine, args.community, args.sound, args.gameEvent].filter(value => value !== undefined).length !== 1)
            throw new CommandFailure('BAD_ARGS', 'Give exactly one of mine, community or gameEvent', 'mine');
        if (sound !== undefined) {
            problems(enemySoundProblems({[slot]: sound}), 'sound');
            const next = parameterId ? resetParameter(draft, parameterId, now) : draft;
            replaceDraft(draft, {...next, updatedAt: now, sounds: {...next.sounds, [slot]: deepCopyForgeJson(sound)}});
        } else {
            const cleared = withoutSound(draft, slot, now);
            replaceDraft(
                draft,
                parameterId
                    ? setDraftValue(cleared, parameterId, args.gameEvent!, now)
                    : {...cleared, sounds: {...cleared.sounds, [slot]: {gameEvent: args.gameEvent!}}}
            );
        }
        return {slot};
    }
};
const clearSound: EnemyCommand = {
    id: 'enemy.clearSound',
    workshop: 'enemy',
    summary: "Put the sound of one moment of the enemy back to the game's own.",
    params: z.strictObject({slot: soundSlot}),
    example: {slot: 'scream'},
    run: (draft, args: {slot: string}, env) => {
        const slot = slotOf(ENEMY_SOUND_SLOTS, args.slot, 'slot'),
            now = env.now(),
            parameterId = enemySoundParameter(slot),
            cleared = withoutSound(draft, slot, now);
        replaceDraft(draft, parameterId ? resetParameter(cleared, parameterId, now) : cleared);
        return {slot};
    }
};
const actionSlot = z.enum(ENEMY_ACTION_SLOTS).describe('The group of moves');
const setAction: EnemyCommand = {
    id: 'enemy.setAction',
    workshop: 'enemy',
    summary:
        "Play one motion for a group of the enemy's moves: an animation of the player's library (mine; enemy_addAction puts an animation file there), a published animation (community) or a game clip (enemy with clip). The game's animator still runs; attack timing does not change.",
    params: z.strictObject({
        slot: actionSlot,
        enemy: z.number().int().min(1).describe('A game clip: the game number of the enemy that owns it, from enemy_actions').optional(),
        clip: z.string().describe('A game clip: its name, from enemy_actions').optional(),
        mine: z.string().describe("Id of an animation in the player's animation library, from enemy_actions").optional(),
        community: z.string().describe('Id of a published animation, from enemy_actions with from community').optional(),
        action: z.record(z.string(), z.unknown()).describe('The animation, as the page picker hands it over').optional()
    }),
    example: {slot: 'scream', enemy: 13, clip: 'Idle_Active'},
    prepare: async (args: {mine?: string; community?: string}, env): Promise<EnemyActionChoice | undefined> =>
        args.mine !== undefined ? env.libraryAnimation(args.mine) : args.community !== undefined ? env.communityAnimation(args.community) : undefined,
    run: (
        draft,
        args: {slot: string; enemy?: number; clip?: string; mine?: string; community?: string; action?: EnemyActionChoice},
        env,
        mine: EnemyActionChoice | undefined
    ) => {
        const slot = slotOf<EnemyActionSlot>(ENEMY_ACTION_SLOTS, args.slot, 'slot'),
            game = args.enemy !== undefined || args.clip !== undefined;
        if (game && (args.enemy === undefined || args.clip === undefined))
            throw new CommandFailure('BAD_ARGS', 'A game clip needs both enemy and clip', 'clip');
        if ([game ? 1 : undefined, args.mine, args.community, args.action].filter(value => value !== undefined).length !== 1)
            throw new CommandFailure('BAD_ARGS', 'Give exactly one of enemy with clip, mine or community', 'clip');
        const action = mine ?? args.action ?? {game: {enemy: args.enemy!, clip: args.clip!}};
        problems(enemyActionProblems({[slot]: action}), 'action');
        replaceDraft(draft, setDraftAction(draft, slot, action, env.now()));
        return {slot};
    }
};
const clearAction: EnemyCommand = {
    id: 'enemy.clearAction',
    workshop: 'enemy',
    summary: "Put the motion of a group of the enemy's moves back to the game's own.",
    params: z.strictObject({slot: actionSlot}),
    example: {slot: 'scream'},
    run: (draft, args: {slot: string}, env) => {
        const slot = slotOf<EnemyActionSlot>(ENEMY_ACTION_SLOTS, args.slot, 'slot');
        replaceDraft(draft, setDraftAction(draft, slot, null, env.now()));
        return {slot};
    }
};

const resetGroup: EnemyCommand = {
    id: 'enemy.resetGroup',
    workshop: 'enemy',
    summary:
        'Put one whole group of the enemy back to the original: its fields and forge fields, and what belongs only to it (parts, spawn space, sounds, motions, the whole look with its parts and placement).',
    params: z.strictObject({group: z.enum(ENEMY_GROUPS).describe('The group')}),
    example: {group: 'sound'},
    run: (draft, args: {group: string}, env) => {
        const group = slotOf<EnemyGroup>(ENEMY_GROUPS, args.group, 'group');
        replaceDraft(draft, resetEnemyGroup(draft, env.prototype, group, env.now()));
        return {group};
    }
};

const setPreviewShot: EnemyCommand = {
    id: 'enemy.setPreviewShot',
    workshop: 'enemy',
    summary:
        'Store a preview picture of the enemy in the shape the workshop makes it. To take the picture from the 3D view and store it, call enemy_updatePreviewShot.',
    params: z.strictObject({shot: z.record(z.string(), z.unknown()).describe('The picture with the content stamp it was taken at')}),
    example: {shot: {digest: '0'.repeat(64), sha256: '0'.repeat(64), width: 1, height: 1, data: 'AAAA'}},
    run: (draft, args: {shot: unknown}, env) => {
        if (!isWorkPreviewShot(args.shot)) throw new CommandFailure('BAD_ARGS', 'shot is not a preview picture', 'shot');
        replaceDraft(draft, {...draft, previewShot: args.shot, updatedAt: env.now()});
        return {stored: true};
    }
};

const lists = ['pulses', 'materialFloats', 'attachments'] as const;
/** 外观里的一整张表：脉冲、材质数值、挂上的部件。空表就是不写。 */
const setLookList: EnemyCommand = {
    id: 'enemy.setLookList',
    workshop: 'enemy',
    summary:
        "Replace one whole table of the enemy's look in the shape enemy_read shows with raw, under appearance: pulses, materialFloats or attachments. An empty table removes it. Prefer enemy.setPulses, enemy.setMaterialFloat and the model part tools, which check more closely.",
    params: z.strictObject({list: z.enum(lists).describe('Which table'), entries: z.unknown().nonoptional().describe('The rows')}),
    example: {list: 'pulses', entries: []},
    run: (draft, args: {list: (typeof lists)[number]; entries: unknown}, env) => {
        if (!(lists as readonly string[]).includes(args.list)) throw new CommandFailure('BAD_ARGS', 'list must be one of ' + lists.join(', '), 'list');
        if (!Array.isArray(args.entries)) throw new CommandFailure('BAD_ARGS', 'entries must be a list', 'entries');
        if (args.list === 'attachments')
            for (const row of args.entries as EnemyModelAttachment[]) {
                if (!isRecord(row) || typeof row.id !== 'string') throw new CommandFailure('BAD_ARGS', 'Every part needs an id', 'entries');
                validateResourceTransform(row.transform);
                if (row.appearance) validateModelPartAppearance(row.appearance);
            }
        const entries = deepCopyForgeJson(args.entries) as EnemyGlowPulse[] & EnemyMaterialFloat[] & EnemyModelAttachment[];
        replaceDraft(
            draft,
            env.editAppearance(draft, appearance => {
                if (entries.length) appearance[args.list] = entries;
                else delete appearance[args.list];
            })
        );
        return {list: args.list, count: entries.length};
    }
};

const entries = ['glowColor', 'glowTransition', 'placement', 'look'] as const;
/** 外观里的一项：默认发光色、发光渐变秒数、一个目标的摆放或一个目标的颜色与发光；不给值就是去掉它。 */
const setLookEntry: EnemyCommand = {
    id: 'enemy.setLookEntry',
    workshop: 'enemy',
    summary:
        "Set or remove one entry of the enemy's look in the shape enemy_read shows with raw, under appearance: glowColor, glowTransition, the placement of a target (full, a body region or a tumor) or the look of a target. Leave value out to remove it. A placement holds its rotation as a quaternion here; enemy.setPlacement takes degrees.",
    params: z.strictObject({
        entry: z.enum(entries).describe('Which entry'),
        target: z.string().describe('For placement and look: full, a body region or a tumor').optional(),
        value: z.unknown().describe('The value; leave out to remove').optional()
    }),
    example: {entry: 'glowTransition', value: 0.5},
    run: (draft, args: {entry: (typeof entries)[number]; target?: string; value?: unknown}, env) => {
        if (!(entries as readonly string[]).includes(args.entry)) throw new CommandFailure('BAD_ARGS', 'entry must be one of ' + entries.join(', '), 'entry');
        const target = args.target,
            value = args.value === undefined ? undefined : deepCopyForgeJson(args.value);
        if ((args.entry === 'placement' || args.entry === 'look') && !target) throw new CommandFailure('BAD_ARGS', 'Give the target', 'target');
        if (args.entry === 'placement' && value !== undefined) validateResourceTransform(value);
        if (args.entry === 'look' && value !== undefined) validateModelPartAppearance(value);
        if (args.entry === 'glowTransition' && value !== undefined && (typeof value !== 'number' || !(value >= 0)))
            throw new CommandFailure('BAD_ARGS', 'glowTransition is 0 or more seconds', 'value');
        if (
            args.entry === 'glowColor' &&
            value !== undefined &&
            !(Array.isArray(value) && [3, 4].includes(value.length) && value.every(item => typeof item === 'number'))
        )
            throw new CommandFailure('BAD_ARGS', 'glowColor is 3 or 4 numbers', 'value');
        replaceDraft(
            draft,
            env.editAppearance(draft, appearance => {
                if (args.entry === 'placement') {
                    const placement = {...appearance.placement} as Record<string, unknown>;
                    if (value === undefined) delete placement[target!];
                    else placement[target!] = value;
                    appearance.placement = placement as typeof appearance.placement;
                } else if (args.entry === 'look') {
                    const next = withEnemyLook(appearance, target as EnemyLookTarget, value as ModelPartAppearance | undefined);
                    if (next.looks) appearance.looks = next.looks;
                    else delete appearance.looks;
                } else if (value === undefined) delete appearance[args.entry];
                else (appearance as Record<string, unknown>)[args.entry] = value;
            })
        );
        return {entry: args.entry};
    }
};

/** The smallest behavior an enemy takes: one trigger card (it dies) with nothing behind it yet. */
const exampleBehavior = () => {
    const document = blankGraphDocument('my-behavior', 'enemy');
    return {
        ...document,
        graph: {
            ...document.graph,
            nodes: [
                {
                    id: 'Host',
                    capabilityId: 'forge.trigger.enemy.death_started',
                    capabilityVersion: '1.0.0',
                    bindingId: 'forge.module.gtfo.enemy.binding.death_started',
                    parameters: {}
                }
            ],
            entrypoints: ['Host']
        }
    };
};
const attachDocument: EnemyCommand = {
    id: 'enemy.attachBehaviorDocument',
    workshop: 'enemy',
    summary:
        'Hang a behavior document on the enemy (a copy, kept with it), or replace the copy it already carries under the same mount id. enemy.mountBehavior hangs a template, a saved, a published or an empty one without the document.',
    params: z.strictObject({document: z.record(z.string(), z.unknown()).describe('The behavior document'), mount: z.string().describe('Mount id')}),
    example: {document: exampleBehavior(), mount: 'my-mount'},
    run: (draft, args: {document: GraphDocument; mount: string}, env) => {
        if (!isRecord(args.document) || typeof args.document.id !== 'string') throw new CommandFailure('BAD_ARGS', 'document is not a behavior', 'document');
        replaceDraft(draft, {
            ...draft,
            updatedAt: env.now(),
            behaviors: attachBehavior(draft.behaviors ?? emptyBehaviorLibrary(), args.document, 'enemy', args.mount)
        });
        return {mount: args.mount};
    }
};
const replaceDocument: EnemyCommand = {
    id: 'enemy.replaceBehaviorDocument',
    workshop: 'enemy',
    summary: 'Replace the copy of a behavior the enemy carries with an edited one (same behavior id).',
    params: z.strictObject({document: z.record(z.string(), z.unknown()).describe('The edited behavior document')}),
    example: {document: exampleBehavior()},
    run: (draft, args: {document: GraphDocument}, env) => {
        if (!isRecord(args.document) || typeof args.document.id !== 'string') throw new CommandFailure('BAD_ARGS', 'document is not a behavior', 'document');
        const library = draft.behaviors;
        if (!library?.definitions.some(row => row.document.id === args.document.id))
            throw notFound('Behavior document ' + args.document.id + ' on this enemy (hang it first with enemy.mountBehavior)', 'document');
        replaceDraft(draft, {...draft, updatedAt: env.now(), behaviors: replaceBehaviorDocument(library, args.document)});
        return {behavior: args.document.id};
    }
};
const removeBehaviors: EnemyCommand = {
    id: 'enemy.removeBehaviors',
    workshop: 'enemy',
    summary: 'Take several behaviors off the enemy (mount ids from enemy_behaviors), or every one with all = true.',
    params: z.strictObject({
        mounts: z.array(z.string().describe('A mount id')).describe('Mount ids').optional(),
        all: z.boolean().describe('Take every behavior off').optional()
    }),
    example: {all: true},
    run: (draft, args: {mounts?: string[]; all?: boolean}, env) => {
        const next = {...draft, updatedAt: env.now()};
        if (args.all) delete next.behaviors;
        else {
            if (!args.mounts?.length) throw new CommandFailure('BAD_ARGS', 'Give mounts or all', 'mounts');
            let library = draft.behaviors ?? emptyBehaviorLibrary();
            for (const id of args.mounts) {
                if (!library.references.some(row => row.id === id)) throw notFound('Behavior ' + id + ' (list them with enemy_behaviors)', 'mounts');
                library = removeBehavior(library, id);
            }
            next.behaviors = library;
        }
        replaceDraft(draft, next);
        return {removed: args.all ? 'all' : (args.mounts ?? []).length};
    }
};

export const enemyEditorCommands: readonly EnemyCommand[] = [
    setValue,
    setAttacks,
    restoreAttack,
    setSpawningAttack,
    setForgeFields,
    setGaitField,
    setSound,
    clearSound,
    setAction,
    clearAction,
    resetGroup,
    setPreviewShot,
    setLookList,
    setLookEntry,
    attachDocument,
    replaceDocument,
    removeBehaviors
];
