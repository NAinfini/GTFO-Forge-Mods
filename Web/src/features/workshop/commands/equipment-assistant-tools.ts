import {z} from 'zod';
import {builtinEnemyPresets} from '../../../forge/enemy/enemy-defaults.ts';
import type {AssistantToolSpec} from '../../../forge/assistant/assistant-tools.ts';

const query = (what: string) => z.string().describe(what).optional();
const offset = z.number().int().min(0).describe('First row of the list; default 0').optional();
const limit = (max: number, usual: number) => z.number().int().min(1).max(max).describe(`Number of rows; default ${usual}`).optional();

/** The equipment workshop's page commands that `window.forge.help` lists (the registry stays the only definition of what each does). `attachBehaviorDocument`
 *  and `replaceBehaviorDocument` take a whole behavior document, a free-form value no tool schema can describe: they stay with `window.forge.run`.
 *  The generated manifest (`Web/src/forge/assistant/manifests/equipment.generated.json`) is built from this. */
const commands = [
    'equipment.rename',
    'equipment.setBlockId',
    'equipment.setNumber',
    'equipment.setSwitch',
    'equipment.setChoice',
    'equipment.setText',
    'equipment.setSounds',
    'equipment.setColor',
    'equipment.reset',
    'equipment.setPart',
    'equipment.setLook',
    'equipment.addModel',
    'equipment.setHost',
    'equipment.setReplaces',
    'equipment.setWholeGun',
    'equipment.addProfile',
    'equipment.removeObjects',
    'equipment.setPose',
    'equipment.setTemplate',
    'equipment.setPartPoints',
    'equipment.setFollowNode',
    'equipment.duplicateObjects',
    'equipment.mountBehavior',
    'equipment.removeBehaviors'
] as const;

export const equipmentAssistantTools: AssistantToolSpec = {
    workshop: 'equipment',
    registry: async () => (await import('./equipment-commands.ts')).equipmentCommands,
    commands,
    // The page's model picker hands equipment.addModel the chosen model itself; a script names it by id.
    hide: ['picked'],
    reads: [
        {
            name: 'equipment_read',
            description:
                'Read the open item. section overview: name, kind, the vanilla weapon or item it starts from, equipment slot, block id, behaviors (the ones hung on it: mount id and name) and flow (the stages of the vanilla flow, such as firing and hitting, each with a mount whose behavior runs after the game’s own step, and how many cards were added to it); equipment_openBehavior opens either. section parts: each slot with its part, pose and surface, added parts, attached models with their host, pose and surface, and the points of the models that replace the gun or a part. section changes: everything that differs from the original, each with the id equipment_reset takes. section templates: the vanilla weapons and tools equipment_setTemplate can start over from (id, name, kind).',
            params: z.strictObject({section: z.enum(['overview', 'parts', 'changes', 'templates']).describe('What to read')})
        },
        {
            name: 'equipment_fields',
            description:
                'List the settings of the open item as the inspector shows them: id, name, section, kind (number, switch, choice, text, sounds, color), current value, original value, unit, for numbers the range (whole numbers only, least, most, what vanilla items use) and, for choices, the options. Filter by section or by words in the name.',
            params: z.strictObject({
                section: z
                    .enum(['stats', 'sound', 'handling', 'feel', 'aim', 'melee', 'flashlight', 'tools', 'recoil', 'appearance', 'whole', 'profiles', 'other'])
                    .describe('Only this section')
                    .optional(),
                query: z.string().describe('Words from the setting name or id, e.g. damage, reload, spread').optional(),
                changedOnly: z.boolean().describe('Only settings that differ from the original').optional(),
                offset: z.number().int().min(0).describe('First setting of the list').optional(),
                limit: z.number().int().min(1).max(80).describe('Number of settings; default 40').optional()
            })
        },
        {
            name: 'equipment_parts',
            description: 'List the parts that fit a slot (or an added part), with the keys equipment_setPart takes and which one is installed now.',
            params: z.strictObject({
                target: z.string().describe('A slot key such as sight, or extra:<id>'),
                query: query('Words from the part name'),
                offset,
                limit: limit(80, 60)
            })
        },
        {
            name: 'equipment_options',
            description: 'List every option of a choice setting (equipment_fields shows the first 40), for equipment_setChoice.',
            params: z.strictObject({
                field: z.string().describe('Setting id from equipment_fields, e.g. borrow:sound'),
                query: query('Words from the option name'),
                offset,
                limit: limit(80, 40)
            })
        },
        {
            name: 'equipment_pieces',
            description:
                'List the objects inside the part of a slot (its bolt, spring, lens...): path for children in equipment_setPose, childPath and childIndices for equipment_setHost, and the original position (metres), rotation (degrees) and scale of each, in its parent. Most gun parts are one solid model with nothing to list: the list is then empty and only the whole part can be posed.',
            params: z.strictObject({
                slot: z.string().describe('A slot key such as mag, from equipment_read parts'),
                query: query('Words from the path'),
                offset,
                limit: limit(80, 40)
            })
        },
        {
            name: 'equipment_models',
            description:
                "Search the model library for equipment_addModel: vanilla GTFO models (their ids) and the player's own saved models (work:<id>). Each result says whether it can be attached.",
            params: z.strictObject({
                query: z.string().describe('Words from the name, e.g. scope, lamp, pipe'),
                kind: z.enum(['vanilla', 'mine']).describe("Only vanilla models, or only the player's").optional(),
                offset,
                limit: limit(40, 15)
            })
        },
        {
            name: 'equipment_sounds',
            description: "Search the game's sound events by name for equipment_setSounds.",
            params: z.strictObject({
                query: z.string().describe('Words from the event name, e.g. reload, rifle, shotgun'),
                offset,
                limit: limit(40, 15)
            })
        },
        {
            name: 'equipment_behaviors',
            description:
                'List what equipment_mountBehavior can hang on this item, the ones that fit first: official templates with the values they take (needed ones have no default; a value whose list only a behavior_ read gives is easier to fill after hanging an empty behavior: open it with equipment_openBehavior and use behavior_useTemplate there), or the behaviors the player saved. One that does not fit says why.',
            params: z.strictObject({
                from: z.enum(['template', 'saved']).describe('Official templates, or the player’s own'),
                query: query('Words from the name or description'),
                offset,
                limit: limit(40, 20)
            })
        },
        {
            name: 'equipment_performance',
            description:
                'Work out what the open gun, sentry or melee weapon does, beside the original: damage per shot and magazine, damage per second without (theoreticalDps) and with reloads (sustainedDps), total rounds, and hits to kill every vanilla enemy at 0 m with every shot hitting. With enemy: kill time in seconds and damage against that one at a distance.',
            params: z.strictObject({
                enemy: z
                    .enum(builtinEnemyPresets.map(row => row.id) as [string, ...string[]])
                    .describe('Only this enemy, in detail')
                    .optional(),
                distance: z.number().min(0).describe('Metres to the enemy; default 0').optional(),
                accuracy: z.number().min(0).max(100).describe('Percent of shots that hit; default 100').optional(),
                offset,
                limit: limit(80, 40)
            })
        },
        {
            name: 'equipment_usedIn',
            description: 'List the Rundowns and levels on this computer that use the open item.',
            params: z.strictObject({})
        }
    ],
    actions: [
        {
            name: 'equipment_openBehavior',
            description:
                'Open a behavior hung on the item, or a stage of its vanilla flow (to add cards after firing, hitting, reloading...), in the behavior editor. The behavior_* tools then edit it as part of this item; behavior_close goes back to the item.',
            params: z.strictObject({mount: z.string().describe('Mount id from behaviors or flow in equipment_read overview')})
        },
        {
            name: 'equipment_downloadModel',
            description:
                'Save the open weapon as it looks now, with its materials, as a .glb model file (the "Download 3D model" button; the site records the export, so it needs the network). Consumables have none.',
            params: z.strictObject({}),
            saves: true
        }
    ]
};
