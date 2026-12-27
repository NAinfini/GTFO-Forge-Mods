import {z} from 'zod';
import type {AssistantToolSpec} from '../../../forge/assistant/assistant-tools.ts';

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
                'Read the open item. section overview: name, kind, the vanilla weapon or item it starts from, equipment slot, the behaviours it carries (mount id and name). section parts: each slot with its part, pose and surface, added parts, attached models with their host, pose and surface. section changes: everything that differs from the original, each with the id equipment_reset takes. section templates: the vanilla weapons and tools equipment_setTemplate can start over from (id, name, kind).',
            params: z.strictObject({section: z.enum(['overview', 'parts', 'changes', 'templates']).describe('What to read')})
        },
        {
            name: 'equipment_fields',
            description:
                'List the settings of the open item as the inspector shows them: id, name, section, kind (number, switch, choice, text, sounds, color), current value, original value, unit and, for choices, the options. Filter by section or by words in the name.',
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
                query: z.string().describe('Words from the part name').optional()
            })
        },
        {
            name: 'equipment_models',
            description:
                "Search the model library for equipment_addModel: vanilla GTFO models (their ids) and the player's own saved models (work:<id>). Each result says whether it can be attached.",
            params: z.strictObject({
                query: z.string().describe('Words from the name, e.g. scope, lamp, pipe'),
                kind: z.enum(['vanilla', 'mine']).describe("Only vanilla models, or only the player's").optional(),
                limit: z.number().int().min(1).max(40).describe('Number of results; default 15').optional()
            })
        },
        {
            name: 'equipment_sounds',
            description: "Search the game's sound events by name for equipment_setSounds.",
            params: z.strictObject({
                query: z.string().describe('Words from the event name, e.g. reload, rifle, shotgun'),
                limit: z.number().int().min(1).max(40).describe('Number of results; default 15').optional()
            })
        }
    ]
};
