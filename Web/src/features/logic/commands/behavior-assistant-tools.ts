import {z} from 'zod';
import type {AssistantToolSpec} from '../../../forge/assistant/assistant-tools.ts';
import {editorTickRate} from '../../../forge/tick-time.ts';
import {graphResourceKinds} from '../../../forge/generated/wire.ts';

const capability = z.string().describe('In place of node, a card that is not in the behavior yet, by its id from behavior_findCards').optional();
const query = z.string().describe('Words to match, in either language; every word must match').optional(),
    offset = z.number().int().min(0).describe('First result to return; default 0').optional(),
    limit = (count: number) =>
        z
            .number()
            .int()
            .min(1)
            .max(200)
            .describe('How many results; default ' + count)
            .optional();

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
    'behavior.paste',
    'behavior.moveCards',
    'behavior.setBends',
    'behavior.useTemplate'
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
                "Search the cards that can be added to this behavior. Every word of the query must match the card's name, summary or ids, in either language. Returns the cards with their ids and the total, 12 at a time (offset, limit); use the id as the capability of behavior_addCard. The role narrows the search to one kind of card.",
            params: z.strictObject({
                query: z.string().describe('Words to search for, for example "shot", "door open", "heal"'),
                role: z
                    .enum(['when', 'target', 'read', 'condition', 'calculate', 'flow', 'state', 'action'])
                    .describe('Only cards that play this role')
                    .optional(),
                offset,
                limit: limit(12)
            })
        },
        {
            name: 'behavior_card',
            description:
                'Describe one card: its input and output ports, its settings and its options, each with id, value type, allowed values (members, choices), min and max, unit (a tick is 1/' +
                editorTickRate +
                ' second), how the value is written (write) and which read lists the values with its arguments (valuesFrom). A wireOnly input takes no typed value, only a wire from an output of the same type and kind of object. Options are set with behavior_setOption; needs names the option that must be set first. Give a card id from the behavior to see the values and wires it has now, or a capability id from behavior_findCards to see a card before adding it.',
            params: z.strictObject({
                node: z.string().describe('Id of a card in this behavior').optional(),
                capability: z.string().describe('Id of a card from behavior_findCards').optional()
            })
        },
        {
            name: 'behavior_read',
            description:
                "Read the whole behavior: what it is attached to, every card with its id, name and what is set on it, every wire, the values it asks for where it is used (inputs), its notes, and the problems the editor's check finds (the first 20). path narrows it to one thing: all problems, each with the tools that settle it (fix), or where the cards are.",
            params: z.strictObject({
                path: z
                    .enum(['problems', 'layout'])
                    .describe('problems = only the problems, all of them; layout = only the place and height of every card and the bends of the wires')
                    .optional()
            })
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
                'List the resources of one kind a card field or a cost can name (the same list the editor\'s picker shows): id, revision and name of each and the total, 60 at a time (offset, limit). valuesFrom in behavior_card gives the arguments for a field. An input takes {"id","revision"}, a setting the id.',
            params: z.strictObject({
                kind: z.enum(graphResourceKinds).describe('The kind of resource, as behavior_card shows it on a field (resourceKind)'),
                node: z.string().describe('Card id whose field it is').optional(),
                capability,
                port: z.string().describe('Id of that input or setting').optional(),
                query,
                offset,
                limit: limit(60)
            })
        },
        {
            name: 'behavior_sounds',
            description:
                "Find sounds for behavior_setSound and for a card's other sound fields: from mine = the player's own sounds saved on this computer and the ones this behavior already carries (behavior_addSound adds one), game = the game's sounds that the field can take, community = sounds other players published. Returns id and name; a sound field that is not a play-sound card takes the game id with behavior_setInput or behavior_setParameter.",
            params: z.strictObject({
                from: z.enum(['mine', 'game', 'community']).describe('Where to look; default mine').optional(),
                node: z.string().describe('With from game: card id whose field it is').optional(),
                capability,
                field: z
                    .string()
                    .describe('With from game: id of its input or setting; the list depends on it (a voice line, a sound that can be stopped)')
                    .optional(),
                after: z.string().describe('With from community: next of the last answer, to read on').optional(),
                query,
                offset,
                limit: limit(40)
            })
        },
        {
            name: 'behavior_objects',
            description:
                "List the map objects a field of a card can name (a door, a terminal, a zone, …; valuesFrom in behavior_card points here), or with field source the objects and groups a trigger's source option takes. object is the text to give, where says which one it is. In the behavior workshop this lists every level saved on this computer.",
            params: z.strictObject({
                node: z.string().describe('Card id').optional(),
                capability,
                field: z.string().describe('Id of the input or setting, or source'),
                query,
                offset,
                limit: limit(40)
            })
        },
        {
            name: 'behavior_vanillaObjects',
            description:
                "The game's own world objects a trigger that listens to them (interact, look at) can be limited to: address and where it is. In the behavior workshop this lists every saved level; behavior_setVanillaTrigger takes the address.",
            params: z.strictObject({node: z.string().describe('Card id of the trigger'), query, offset, limit: limit(40)})
        },
        {
            name: 'behavior_repairs',
            description:
                'List, by number, the cards that can stand between an output and an input that does not take it directly (give from and to; behavior_bridgeWire takes the number), or the filters that narrow the recipients of an action to one kind (give node; behavior_narrowRecipients takes the number). An empty list means no single card can do it, or that the action is not run by anything yet: a value that may be missing is only checked on the way to a card whose in is wired, so wire that first.',
            params: z.strictObject({
                from: z
                    .strictObject({node: z.string().describe('Card id'), port: z.string().describe('Output port id')})
                    .describe('The output')
                    .optional(),
                to: z
                    .strictObject({node: z.string().describe('Card id'), port: z.string().describe('Input port id')})
                    .describe('The input')
                    .optional(),
                node: z.string().describe('Card id of an action whose recipients are too wide').optional()
            })
        },
        {
            name: 'behavior_tryCard',
            description:
                'Work out what one card gives, without the game: a calculation, a condition, a selection. The card uses the values and wires it has; values fills its free inputs with samples. A card that acts on the game or reads the running level cannot be worked out this way.',
            params: z.strictObject({
                node: z.string().describe('Card id'),
                values: z
                    .record(z.string(), z.string())
                    .describe('Input id to JSON text of a sample value; for an object or resource any name will do, for a list a JSON array')
                    .optional()
            })
        },
        {
            name: 'behavior_fit',
            description:
                'List the kinds of thing this behavior can be attached to (the whole level, a door, a weapon, an enemy, …), and for the others why not and which card is in the way.',
            params: z.strictObject({})
        },
        {
            name: 'behavior_templates',
            description:
                'List the official templates that fit this behavior where it is attached, with what they do and the values they take (needed ones must be given; each says how it is written and which read lists it); behavior_useTemplate takes the id. Those that do not fit come last with the reason.',
            params: z.strictObject({query, offset, limit: limit(20)})
        },
        {
            name: 'behavior_usedIn',
            description: 'List the Rundowns and levels on this computer that use this behavior. Only for a behavior open in its own workshop.',
            params: z.strictObject({})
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
    ],
    actions: [
        {
            name: 'behavior_addSound',
            description:
                "Put an audio file into the player's sound library on this computer, the same as uploading it in the sound picker (any format the browser plays; converted to Ogg). Returns the id to give behavior_setSound as custom.",
            params: z.strictObject({
                name: z.string().min(1).max(80).describe('Name of the sound in the library'),
                file: z.string().describe('The content of the audio file as base64 text')
            })
        },
        {
            name: 'behavior_close',
            description:
                'Close a behavior that was opened on top of the level, item or enemy it is attached to, and go back to that work; its changes are already saved there. The tools of that work answer again. A behavior open in its own workshop has nothing to go back to.',
            params: z.strictObject({})
        }
    ]
};
