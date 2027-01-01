import {z} from 'zod';
import type {AssistantToolSpec} from '../../assistant/assistant-tools.ts';

/** The enemy workshop's page commands that `window.forge.help` lists (the registry stays the only definition of what each does).
 *  The generated manifest (`Web/src/forge/assistant/manifests/enemy.generated.json`) is built from this. */
const commands = [
    'enemy.setNumber',
    'enemy.setSwitch',
    'enemy.setRange',
    'enemy.setChoice',
    'enemy.resetField',
    'enemy.setPartValue',
    'enemy.setPartBreakable',
    'enemy.setPartType',
    'enemy.setPartRemoved',
    'enemy.resetPartField',
    'enemy.resetPart',
    'enemy.setCombat',
    'enemy.resetAll',
    'enemy.rename',
    'enemy.addAttack',
    'enemy.removeAttack',
    'enemy.moveAttack',
    'enemy.setAttack',
    'enemy.fillAttackReach',
    'enemy.setAttackConditions',
    'enemy.setAttackEffect',
    'enemy.setAttackEffectValue',
    'enemy.setInvisible',
    'enemy.setGlow',
    'enemy.setLook',
    'enemy.setPlacement',
    'enemy.setRegionModel',
    'enemy.setPulses',
    'enemy.setForgeField',
    'enemy.resetForgeField',
    'enemy.setVector',
    'enemy.setGaits',
    'enemy.setSpawnSource',
    'enemy.setNativeLimb',
    'enemy.setMaterialFloat',
    'enemy.removeMaterialFloat',
    'enemy.addModelPart',
    'enemy.moveModelPart',
    'enemy.setModelPartHit',
    'enemy.setModelPartLook',
    'enemy.replaceModelPart',
    'enemy.copyModelPart',
    'enemy.setModelPartDeform',
    'enemy.setSkinOffset',
    'enemy.removeModelPart',
    'enemy.setSound',
    'enemy.clearSound',
    'enemy.setAction',
    'enemy.clearAction',
    'enemy.mountBehavior',
    'enemy.unmountBehavior'
] as const;

const limit = (what: string) => z.number().int().min(1).max(40).describe(`How many ${what} to return. Default 15`).optional();
const offset = z.number().int().min(0).describe('Skip this many, to read on in a list longer than limit. Default 0').optional();

export const enemyAssistantTools: AssistantToolSpec = {
    workshop: 'enemy',
    registry: async () => (await import('./enemy-commands.ts')).enemyCommands,
    // The page's pickers hand enemy.setSound and enemy.setAction the chosen sound or animation itself; a script names it by id.
    hide: ['sound', 'action'],
    commands,
    reads: [
        {
            name: 'enemy_fields',
            description:
                'Find fields of the open enemy by what the player sees: part of the field name, its group, or its id. Returns each match with its id, name, group, kind, unit, current value, original value, whether it is changed, the tool that sets it and, for choices, the options (when three fields or fewer match; 40 at a time, optionOffset reads on). With changed only the fields that differ from the original. An empty query lists the groups with their field counts.',
            params: z.strictObject({
                query: z.string().describe('Words from the field name or group, or an id; empty for the group list'),
                changed: z.boolean().describe('true = only fields that differ from the original (query may be empty)').optional(),
                optionOffset: z.number().int().min(0).describe('Skip this many options of a choice, to read on past the first 40').optional(),
                limit: limit('matches'),
                offset
            })
        },
        {
            name: 'enemy_attacks',
            description:
                "Read the enemy's attacks and attack effects: each attack with its number, name, form, whether it is on, cooldown, slot (and the slots it may take) and conditions, and for a spawning attack what it spawns and whether that fits the space this enemy spawns in (compatible, different or unknown); the attacks that can be added (query filters them by name or form); and the effects bleed, infection, knockback, explosion, stamina, doorBreaker, regeneration with whether each is on, its mount id (for enemy_openBehavior) and its numbers with unit, limits and value.",
            params: z.strictObject({
                query: z.string().describe('Words from an attack name or form, to find attacks that can be added').optional(),
                limit: limit('addable attacks'),
                offset
            })
        },
        {
            name: 'enemy_look',
            description:
                'Read how the enemy looks: invisible or not, default glow, colour and glow per target, placement of the whole enemy, regions and tumors (metres, degrees, factor), the shape and skin each region takes, glow pulses; and the models a region can take (query filters them by name).',
            params: z.strictObject({
                query: z.string().describe('Words from a model name, to find models a region can take').optional(),
                limit: limit('models'),
                offset
            })
        },
        {
            name: 'enemy_spawnSources',
            description:
                "Find what a spawning attack can spawn: vanilla enemy groups, vanilla enemies and the player's other enemy drafts (query filters by name). Each result has the id to give enemy_setSpawnSource.",
            params: z.strictObject({
                query: z.string().describe('Words from a group, enemy or draft name').optional(),
                limit: limit('of each'),
                offset
            })
        },
        {
            name: 'enemy_attachments',
            description:
                'Read the model parts hung on the enemy: each with its id, model, where it hangs (place and, under a part or limb, the bone), position, rotation (degrees), scale, its part number in behaviors (partNumber), whether it follows the enemy bones, the bones of its own skeleton (skinBones, for enemy_setSkinOffset), hit role (normal, armor or weakpoint with its hit shape and the original part it replaces; none for an invisible part) and look; the places a part can hang (with place, the bones under that place for the bone argument; none while the 3D preview is not showing); and the models that can be hung (query filters them by name, kind mine or vanilla).',
            params: z.strictObject({
                query: z.string().describe('Words from a model name, to find models that can be hung').optional(),
                kind: z.enum(['mine', 'vanilla']).describe("Only the player's saved models, or only vanilla models").optional(),
                place: z.string().describe('A place from places (a part id or limb:<number>): list the bones under it').optional(),
                limit: limit('models'),
                offset
            })
        },
        {
            name: 'enemy_sounds',
            description:
                "Read the sound of every moment of the enemy (slot, what plays now: the original, a game sound with its number, or a sound of the player's library) and find sounds to give enemy_setSound: game sound events by name (query filters them) and the player's own library sounds (id and name); with from community, sounds other players published.",
            params: z.strictObject({
                from: z.enum(['game', 'mine', 'community']).describe('Only this source; default game and mine').optional(),
                after: z.string().describe('With from community: the next of the last answer, to read on').optional(),
                query: z.string().describe('Words from a sound name, to find sounds to set').optional(),
                limit: limit('of each'),
                offset
            })
        },
        {
            name: 'enemy_actions',
            description:
                "Read the motion of every group of the enemy's moves (slot, what plays now: the original, a game clip or an animation of the player's library) and find motions to give enemy_setAction: the clips of this enemy and of every enemy whose body can lend them (query filters the enemies by name; enemy with its game number lists that enemy's clips) and the player's own library animations; with from community, animations other players published. Says when this enemy's body cannot take another motion.",
            params: z.strictObject({
                from: z.enum(['community']).describe('Published animations instead of game clips and the own library').optional(),
                after: z.string().describe('With from community: the next of the last answer, to read on').optional(),
                query: z.string().describe('Words from an enemy name (from community: from an animation name)').optional(),
                enemy: z.number().int().min(1).describe("The game number of an enemy, to list that enemy's clips").optional(),
                limit: limit('enemies'),
                offset
            })
        },
        {
            name: 'enemy_bases',
            description:
                'List the vanilla enemies this enemy can be rebased onto (query filters them by name). Each result has the base id to give enemy_rebase.',
            params: z.strictObject({
                query: z.string().describe('Words from an enemy name').optional(),
                limit: limit('bases'),
                offset
            })
        },
        {
            name: 'enemy_behaviors',
            description:
                'Read the behaviors on the enemy (mount id, name, one-sentence summary) and the behaviors that can be added: official templates and the ones the player saved in the behavior workshop (query filters them by name), each with whether it fits this enemy, why not, and the values a template takes. Published behaviors are found with site_community.',
            params: z.strictObject({
                query: z.string().describe('Words from a behavior or template name').optional(),
                limit: limit('of each'),
                offset
            })
        },
        {
            name: 'enemy_read',
            description:
                'Read the open enemy: its name, the enemy it is based on, every part with its current numbers and type, removed parts, and what plays at each sound and motion slot. enemy_changes lists what differs from the original. raw adds whole blocks as the work stores them, in the shape enemy.setAttacks, enemy.setForgeFields, enemy.setSpawningAttack and enemy.setLookList take.',
            params: z.strictObject({
                raw: z
                    .array(z.enum(['forgeFields', 'attacks', 'spawningAttacks', 'appearance']).describe('A block'))
                    .describe('Blocks to return as stored')
                    .optional()
            })
        },
        {
            name: 'enemy_changes',
            description:
                "Everything that differs from the original enemy, the same rows as the workshop's changes list: change (id, for enemy_resetChange), name, where it is, original, now, and the object it is on (for view_focus). query filters by name, place or id.",
            params: z.strictObject({
                query: z.string().describe('Words from a name or place, or a change id').optional(),
                limit: limit('changes'),
                offset
            })
        },
        {
            name: 'enemy_usage',
            description:
                'Where the open enemy is used on this computer (Rundown, level, zones it spawns in) and the result of its last game test: pass, fail, unchecked or empty, the version tested and whether that is the version last exported; null when none was read in.',
            params: z.strictObject({})
        }
    ],
    actions: [
        {
            name: 'enemy_rebase',
            description:
                'Carry this enemy onto another vanilla enemy as its base: a new enemy work is created (the open one stays as it is) holding every change that fits the new base; what does not fit is listed in dropped. Returns the new work id; open it with site_open to keep editing. Does not open it.',
            params: z.strictObject({
                base: z.string().describe('A base id from enemy_bases'),
                name: z.string().describe('Name of the new enemy; default the old name with the base').optional()
            })
        },
        {
            name: 'enemy_resetChange',
            description: 'Put one row of enemy_changes back to the original, the same as its restore button; the other changes stay. One undo step.',
            params: z.strictObject({change: z.string().describe('A change id from enemy_changes')})
        },
        {
            name: 'enemy_openBehavior',
            description:
                'Open a behavior mounted on this enemy to edit its cards. The behavior tools (forge.help lists them) then work on it, and every edit is saved in this enemy; behavior_close comes back to the enemy.',
            params: z.strictObject({mount: z.string().describe('Mount id from enemy_behaviors, enemy_attacks or enemy_mountBehavior')})
        },
        {
            name: 'enemy_addSound',
            description:
                "Put an audio file into the player's sound library on this computer, the same as uploading it in the sound picker (any format the browser plays; converted to Ogg). Returns the id to give enemy_setSound as mine.",
            params: z.strictObject({
                name: z.string().min(1).max(80).describe('Name of the sound in the library'),
                file: z.string().describe('The content of the audio file as base64 text')
            })
        },
        {
            name: 'enemy_addAction',
            description:
                "Put a humanoid animation file into the player's animation library on this computer, the same as uploading it in the motion picker. Returns the id to give enemy_setAction as mine, and the clips of the file when it has several.",
            params: z.strictObject({
                fileName: z.string().describe('The file name with its extension: .fbx, .glb, .gltf or .bvh'),
                file: z.string().describe('The content of the file as base64 text'),
                clip: z.number().int().min(0).describe('Which clip of the file, by number from 0. Default 0').optional(),
                name: z.string().max(80).describe('Name in the library; default the file name').optional()
            })
        },
        {
            name: 'enemy_updatePreviewShot',
            description: "Take the work's preview picture again from the 3D view, the same as Update picture in the view menu.",
            params: z.strictObject({})
        }
    ]
};
