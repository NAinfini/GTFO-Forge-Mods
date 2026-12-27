import {z} from 'zod';
import type {AssistantToolSpec} from '../../../forge/assistant/assistant-tools.ts';
import {editorTickRate} from '../../../forge/tick-time.ts';
import {graphResourceKinds} from '../../../forge/generated/wire.ts';

/** The commands every edit of the inspector and the canvas beyond the first set reaches. */
const newCommands = [
    'behavior.ungroup',
    'behavior.renameGroup',
    'behavior.setCost',
    'behavior.insertCard',
    'behavior.swapHost',
    'behavior.bridgeWire',
    'behavior.narrowRecipients',
    'behavior.setSound',
    'behavior.setVanillaTrigger',
    'behavior.useGlobalTarget',
    'behavior.saveModule',
    'behavior.renameModulePort',
    'behavior.revertModuleChange',
    'behavior.removeStale',
    'behavior.paste'
];

/** The behavior workshop's page commands that `window.forge.help` lists: every one but behavior.replaceDocument (the registry stays the only
 *  definition of what each does) and the read tools the page answers itself. replaceDocument stays with window.forge: it takes the whole behavior file,
 *  and every edit it could make has its own command here. The generated manifest (`Web/src/forge/assistant/manifests/behavior.generated.json`) is
 *  built from this. */
export const behaviorAssistantTools: AssistantToolSpec = {
    workshop: 'behavior',
    registry: async () => (await import('./behavior-commands.ts')).behaviorCommands,
    commands: [
        'behavior.addCard',
        'behavior.connect',
        'behavior.disconnect',
        'behavior.setInput',
        'behavior.setParameter',
        'behavior.setOption',
        'behavior.removeCards',
        'behavior.renameCard',
        'behavior.arrange',
        'behavior.rename',
        'behavior.setNotes',
        'behavior.duplicateCards',
        'behavior.groupCards',
        'behavior.exposeInput',
        'behavior.unexposeInput',
        'behavior.promoteParameter',
        ...newCommands
    ],
    reads: [
        {
            name: 'behavior_findCards',
            description:
                "Search the cards that can be added to this behavior. Every word of the query must match the card's name, summary or ids, in either language. Returns at most 12 cards with their ids; use the id as the capability of behavior_addCard. The role narrows the search to one kind of card.",
            params: z.strictObject({
                query: z.string().describe('Words to search for, for example "shot", "door open", "heal"'),
                role: z
                    .enum(['when', 'target', 'read', 'condition', 'calculate', 'flow', 'state', 'action'])
                    .describe('Only cards that play this role')
                    .optional()
            })
        },
        {
            name: 'behavior_card',
            description:
                'Describe one card: its input and output ports with their ids and value types, its settings with their allowed values, and its options. Give a card id from the behavior to see the values and wires it has now, or a capability id from behavior_findCards to see a card before adding it.',
            params: z.strictObject({
                node: z.string().describe('Id of a card in this behavior').optional(),
                capability: z.string().describe('Id of a card from behavior_findCards').optional()
            })
        },
        {
            name: 'behavior_read',
            description:
                "Read the whole behavior: every card with its id, name and what is set on it, every wire, and the problems the editor's check finds (the first 20; give path problems for all of them, and nothing else).",
            params: z.strictObject({path: z.enum(['problems']).describe("problems = only the problems the editor's check finds, all of them").optional()})
        },
        {
            name: 'behavior_hostEvents',
            description:
                'For a behavior attached to an object: the events it can start on (trigger card id, the output that is the object, and a name) and the one it starts on now. behavior_swapHost takes one.',
            params: z.strictObject({})
        },
        {
            name: 'behavior_resources',
            description:
                "List the resources of one kind a card field or a cost can name (the same list the editor's picker shows): id, revision and name of each, filtered by query. Give node and port to list what that field accepts.",
            params: z.strictObject({
                kind: z.enum(graphResourceKinds).describe('The kind of resource, as behavior_card shows it on a field (resourceKind)'),
                node: z.string().describe('Card id whose field it is').optional(),
                port: z.string().describe('Input port id of that card').optional(),
                query: z.string().describe('Words the name must contain').optional()
            })
        },
        {
            name: 'behavior_sounds',
            description:
                "The player's own sounds saved on this computer and the ones this behavior already carries: id and name; behavior_setSound takes the id.",
            params: z.strictObject({})
        },
        {
            name: 'behavior_vanillaObjects',
            description:
                "The game's own world objects a trigger that listens to them (interact, look at) can be limited to: address and where it is. In the behavior workshop this lists every saved level; behavior_setVanillaTrigger takes the address.",
            params: z.strictObject({node: z.string().describe('Card id of the trigger')})
        },
        {
            name: 'behavior_moduleChanges',
            description: 'In an open module: every change since it was opened, numbered; behavior_revertModuleChange takes the number.',
            params: z.strictObject({})
        },
        {
            name: 'behavior_moduleCopy',
            description:
                "Save an editable copy of a module this behavior uses (or reuse the player's copy that is the same) and return its work id; open it with site_open behavior. Editing the copy does not change this behavior.",
            params: z.strictObject({node: z.string().describe('Card id of a module card')})
        },
        {
            name: 'behavior_copyCards',
            description:
                'Copy cards with the wires between them as text, the same as copying them on the canvas; behavior_paste takes the text here or in another behavior.',
            params: z.strictObject({cards: z.array(z.string().describe('Card id')).min(1).describe('Card ids')})
        }
    ]
};
