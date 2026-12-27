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
                'Find fields of the open enemy by what the player sees: part of the field name, its group, or its id. Returns each match with its id, name, group, kind, unit, current value, original value, whether it is changed, the tool that sets it and, for choices, the options. An empty query lists the groups with their field counts.',
            params: z.strictObject({
                query: z.string().describe('Words from the field name or group, or an id; empty for the group list'),
                limit: z.number().int().min(1).max(40).describe('How many matches to return. Default 15').optional()
            })
        },
        {
            name: 'enemy_attacks',
            description:
                "Read the enemy's attacks and attack effects: each attack with its number, name, form, whether it is on, cooldown, slot (and the slots it may take) and conditions; the attacks that can be added (query filters them by name or form); and the effects bleed, infection, knockback, explosion, stamina, doorBreaker, regeneration with whether each is on and its numbers.",
            params: z.strictObject({
                query: z.string().describe('Words from an attack name or form, to find attacks that can be added').optional(),
                limit: z.number().int().min(1).max(40).describe('How many addable attacks to return. Default 15').optional()
            })
        },
        {
            name: 'enemy_look',
            description:
                'Read how the enemy looks: invisible or not, default glow, colour and glow per target, placement of the whole enemy, regions and tumors, the shape and skin each region takes, glow pulses; and the models a region can take (query filters them by name).',
            params: z.strictObject({
                query: z.string().describe('Words from a model name, to find models a region can take').optional(),
                limit: z.number().int().min(1).max(40).describe('How many models to return. Default 15').optional()
            })
        },
        {
            name: 'enemy_spawnSources',
            description:
                "Find what a spawning attack can spawn: vanilla enemy groups, vanilla enemies and the player's other enemy drafts (query filters by name). Each result has the id to give enemy_setSpawnSource.",
            params: z.strictObject({
                query: z.string().describe('Words from a group, enemy or draft name').optional(),
                limit: z.number().int().min(1).max(40).describe('How many of each to return. Default 15').optional()
            })
        },
        {
            name: 'enemy_attachments',
            description:
                'Read the model parts hung on the enemy: each with its id, model, where it hangs (place and, under a part or limb, the bone), position, rotation (degrees), scale, whether it follows the enemy bones, the bones of its own skeleton (skinBones, for enemy_setSkinOffset), hit role (normal, armor or weakpoint with its hit shape and the original part it replaces; none for an invisible part) and look; the places a part can hang (with place, the bones under that place for the bone argument; none while the 3D preview is not showing); and the models that can be hung (query filters them by name, kind mine or vanilla).',
            params: z.strictObject({
                query: z.string().describe('Words from a model name, to find models that can be hung').optional(),
                kind: z.enum(['mine', 'vanilla']).describe("Only the player's saved models, or only vanilla models").optional(),
                place: z.string().describe('A place from places (a part id or limb:<number>): list the bones under it').optional(),
                limit: z.number().int().min(1).max(40).describe('How many models to return. Default 15').optional()
            })
        },
        {
            name: 'enemy_sounds',
            description:
                "Read the sound of every moment of the enemy (slot, what plays now: the original, a game sound with its number, or a sound of the player's library) and find sounds to give enemy_setSound: game sound events by name (query filters them) and the player's own library sounds (id and name).",
            params: z.strictObject({
                query: z.string().describe('Words from a sound name, to find sounds to set').optional(),
                limit: z.number().int().min(1).max(40).describe('How many of each to return. Default 15').optional()
            })
        },
        {
            name: 'enemy_actions',
            description:
                "Read the motion of every group of the enemy's moves (slot, what plays now: the original, a game clip or an animation of the player's library) and find motions to give enemy_setAction: the clips of this enemy and of every enemy whose body can lend them (query filters the enemies by name; enemy with its game number lists that enemy's clips) and the player's own library animations. Says when this enemy's body cannot take another motion.",
            params: z.strictObject({
                query: z.string().describe('Words from an enemy name').optional(),
                enemy: z.number().int().min(1).describe("The game number of an enemy, to list that enemy's clips").optional(),
                limit: z.number().int().min(1).max(40).describe('How many enemies to return. Default 15').optional()
            })
        },
        {
            name: 'enemy_bases',
            description:
                'List the vanilla enemies this enemy can be rebased onto (query filters them by name). Each result has the base id to give enemy_rebase.',
            params: z.strictObject({
                query: z.string().describe('Words from an enemy name').optional(),
                limit: z.number().int().min(1).max(40).describe('How many to return. Default 15').optional()
            })
        },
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
            name: 'enemy_behaviors',
            description:
                'Read the behaviors on the enemy (mount id, name, one-sentence summary) and the behaviors that can be added: official templates and the ones the player saved in the behavior workshop (query filters them by name).',
            params: z.strictObject({
                query: z.string().describe('Words from a behavior or template name').optional(),
                limit: z.number().int().min(1).max(40).describe('How many of each to return. Default 15').optional()
            })
        },
        {
            name: 'enemy_read',
            description:
                'Read the open enemy: its name, the enemy it is based on, every part with its current numbers and type, removed parts, and the fields that differ from the original.',
            params: z.strictObject({})
        }
    ]
};
