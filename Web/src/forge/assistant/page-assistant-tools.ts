import {z} from 'zod';
import {libraryFilterGroups} from '../model-library-filter.ts';
import {categoryGroups} from '../review-catalog.ts';
import type {AssistantToolSpec} from './assistant-tools.ts';
import {siteWorkshops} from './site-assistant-tools.ts';

// The tools of the site's pages that are not editors: what can be done on each of them, offered while that page is open. Each page
// runs them through its own host (`useAssistantPage`), the same functions its buttons call. None of them changes a work, publishes, deletes or
// touches the account; downloads go to this computer only, and the geomorph import only opens its window (the player confirms the upload).

const level = z.enum(['low', 'original']).describe('Detail level: low (light, for the game) or original (full detail)');
const modelCategory = z.enum(categoryGroups.flatMap(group => group.ids) as [string, ...string[]]);
const modelFilter = z.enum(libraryFilterGroups.flatMap(group => group.options.map(option => option.id)));
const soundVersion = (what: string) => z.number().int().min(1).describe(what).optional();

export const libraryAssistantTools: AssistantToolSpec = {
    workshop: 'library',
    commands: [],
    view: true,
    reads: [
        {
            name: 'library_search',
            description:
                'Search the model library (vanilla GTFO models and rooms) on its list page; the page shows the same search, category and filters. Returns id, name and category of each match, with workshop: "model" on those library_use can start a work from and "room" on rooms (site_create {workshop:"room", start:"native:<id>"}); one without workshop is only for looking at. Without category it also returns the categories the matches fall into, with counts. Open one with site_go {page:"library", item:<id>}, then view_capture takes a picture of it: look before you choose.',
            params: z.strictObject({
                query: z.string().describe('Words from the name, in English or Chinese').optional(),
                category: modelCategory.describe('Only this category; every category when left out').optional(),
                subcategory: z
                    .string()
                    .describe('With category: only this part of it. Large categories are split; subcategories of a result for that category lists the ids')
                    .optional(),
                filters: z
                    .array(modelFilter)
                    .describe(
                        'Only models that are: whole (complete objects: prefabs, doors, storage, fixtures), functional (doing something in a room), technical (helper assets, never usable); and collision-has or collision-none (whether players bump into it). whole, functional and technical together mean any of them'
                    )
                    .optional(),
                offset: z.number().int().min(0).describe('First result').optional(),
                limit: z.number().int().min(1).max(60).describe('Number of results; default 20').optional()
            })
        },
        {
            name: 'library_model',
            description:
                'Read the model open on its page: name, category, which detail levels exist, the level shown, its facts, whether it can be used in the model workshop (canUse, else whyNot), the action playing and the actions and poses it has (id, name, category, seconds), which library_action plays. The parameters narrow the actions. view_capture takes a picture of the model as it stands.',
            params: z.strictObject({
                query: z.string().describe('Words from the name of an action').optional(),
                actionCategory: z.string().describe('Only actions of this category, an id from actionCategories of an earlier result').optional(),
                offset: z.number().int().min(0).describe('First action').optional(),
                limit: z.number().int().min(1).max(200).describe('Number of actions; default 40').optional()
            })
        }
    ],
    actions: [
        {
            name: 'library_level',
            description: 'Show the open model at another detail level.',
            params: z.strictObject({level})
        },
        {
            name: 'library_action',
            description:
                'Play an action or take a pose of the open model on screen, over and over until another is chosen; without action it goes back to standing still. To look at one moment of it, set view_set {control:"time", value:<seconds>} and then view_capture.',
            params: z.strictObject({action: z.string().describe('Id of an action or pose from library_model; left out: stop').optional()})
        },
        {
            name: 'library_download',
            saves: true,
            description: 'Download the open model (a GLB file) to this computer at the detail level shown. The player must be signed in.',
            params: z.strictObject({})
        },
        {
            name: 'library_use',
            description: "Start a new work in the model workshop from the open model. Moves the page; that workshop's tools follow from the next round.",
            params: z.strictObject({})
        }
    ]
};

export const communityAssistantTools: AssistantToolSpec = {
    workshop: 'community',
    commands: [],
    reads: [
        {
            name: 'community_browse',
            description:
                'Show works other players published, filtered on screen by the workshop that makes them and by search words, and return them (id, name, kind, author).',
            params: z.strictObject({
                workshop: z
                    .enum(siteWorkshops)
                    .describe('map (Rundowns and levels), room, enemy, equipment, behavior (behaviors and modules) or model; every kind when left out')
                    .optional(),
                query: z.string().describe('Words to search names and descriptions by').optional(),
                sort: z.enum(['newest', 'usage', 'downloads']).describe('Order of the list; newest when left out').optional()
            })
        }
    ],
    actions: [
        {
            name: 'community_open',
            description: 'Show one published work on screen: its preview, dependencies and where it is used.',
            params: z.strictObject({work: z.string().describe('Id of a published work')})
        },
        {
            name: 'community_download',
            saves: true,
            description:
                "Download a published work to this computer: a model into the player's own models, any other work as its package file. Use an id from community_browse or site_community.",
            params: z.strictObject({work: z.string().describe('Id of a published work')})
        },
        {
            name: 'community_geomorph',
            description:
                'Open the geomorph import window (site_geomorph does the same from any page). The player picks the package file and agrees to the rights and terms in it; nothing is uploaded until they confirm.',
            params: z.strictObject({})
        }
    ]
};

export const guideAssistantTools: AssistantToolSpec = {
    workshop: 'guide',
    commands: [],
    reads: [
        {
            name: 'guide_list',
            description: 'List the level guides (rundown, level code and name) and the mechanics pages, filtered by query when given.',
            params: z.strictObject({query: z.string().describe('Words or a level code as guide_list shows it').optional()})
        },
        {
            name: 'guide_read',
            description:
                'Read the guide of the level open on the page (sections such as overview, route, objectives, enemies, resources), or with module the entries of a mechanics page, as JSON by path; depth limits nesting, arrays page by offset and limit.',
            params: z.strictObject({
                module: z.string().describe('Id of a mechanics page from guide_list; it need not be on screen').optional(),
                path: z.string().describe('Path inside the guide, parts joined by /, e.g. sections/route').optional(),
                depth: z.number().int().min(0).max(6).describe('How deep to read; default 2').optional(),
                offset: z.number().int().min(0).describe('First item of a list').optional(),
                limit: z.number().int().min(1).max(200).describe('Number of items of a list').optional()
            })
        }
    ],
    actions: [
        {
            name: 'guide_open',
            description: 'Show a level guide, its guide map, or a mechanics page on screen.',
            params: z.strictObject({
                level: z.string().describe('Level code from guide_list').optional(),
                map: z.boolean().describe("With level: open the level's guide map instead of its guide").optional(),
                module: z.string().describe('Id of a mechanics page from guide_list').optional()
            })
        }
    ]
};

export const toolsAssistantTools: AssistantToolSpec = {
    workshop: 'tools',
    commands: [],
    reads: [
        {
            name: 'tools_options',
            description: 'List the vanilla weapons, melee weapons and enemies the damage calculator offers (id and name), filtered by query when given.',
            params: z.strictObject({query: z.string().describe('Words from the name').optional()})
        }
    ],
    actions: [
        {
            name: 'tools_damage',
            description:
                'Set the damage calculator on screen and return its result: shots and seconds to kill each body part, front and back. Fields left out stay as they are.',
            params: z.strictObject({
                weapon: z.string().describe('Weapon or melee id from tools_options').optional(),
                enemy: z.string().describe('Enemy id from tools_options').optional(),
                part: z.string().describe('Body part id from an earlier result').optional(),
                distance: z.number().min(0).describe('Distance in metres (guns)').optional(),
                accuracy: z.number().min(0).max(100).describe('Share of shots that hit, in percent').optional(),
                sleeping: z.boolean().describe('Melee only: the enemy is asleep').optional()
            })
        },
        {
            name: 'tools_roll',
            description: 'Roll the randomizer on screen (a level and a loadout for each player) and return the result.',
            params: z.strictObject({})
        }
    ]
};

export const audioAssistantTools: AssistantToolSpec = {
    workshop: 'audio',
    commands: [],
    reads: [
        {
            name: 'audio_search',
            description:
                'Search the game sounds; the page shows the same search and category. Returns of each match its key (for audio_play and audio_download), name, category, versions (how many recordings; with parts:true they are the parts it is made of, played one after another), length in seconds, and what the game calls it: events and lines, each {id, name}. An event id is a game sound id: event_add or event_set setting sound (effect sound) and terminal_setStart soundEnter in a level, behavior_setSound game, enemy_setSound gameEvent; equipment_setSounds takes the event name. A line id is a character line: event_add effect dialogue, setting dialogue. A sound with neither is not used by the game and has no id to give.',
            params: z.strictObject({
                query: z.string().describe("Words from the sound's name or the name the game gives it, in English or Chinese").optional(),
                category: z
                    .string()
                    .describe(
                        'A category id (categories of a result without category lists them), or recordings for sounds nothing in the game uses; all categories when left out'
                    )
                    .optional(),
                subcategory: z
                    .string()
                    .describe(
                        'With category: only this part of it. The largest categories are split; subcategories of a result for that category lists the ids'
                    )
                    .optional(),
                offset: z.number().int().min(0).describe('First result').optional(),
                limit: z.number().int().min(1).max(60).describe('Number of results; default 20').optional()
            })
        }
    ],
    actions: [
        {
            name: 'audio_play',
            description: 'Play a sound on the page. Returns which version plays, its recording and length in seconds.',
            params: z.strictObject({
                sound: z.string().describe('Key of a sound from audio_search'),
                version: soundVersion(
                    'Which version, 1 to versions of audio_search (of a sound with parts: which part); left out: a random version, as in the game, or the whole of a sound with parts'
                )
            })
        },
        {
            name: 'audio_stop',
            description: 'Stop the sound that is playing on the page.',
            params: z.strictObject({})
        },
        {
            name: 'audio_download',
            saves: true,
            description:
                'Download a sound (an OGG file) to this computer: the one named, or without sound the one played last. It need not be played first. The player must be signed in.',
            params: z.strictObject({
                sound: z.string().describe('Key of a sound from audio_search').optional(),
                version: soundVersion('With sound: which version (or part), as in audio_play; left out: the first version, or the whole of a sound with parts')
            })
        }
    ]
};

export const settingsAssistantTools: AssistantToolSpec = {
    workshop: 'settings',
    commands: [],
    reads: [
        {
            name: 'settings_read',
            description:
                'Read the display and controls settings the page shows now and, in the local workshop, storage: how many works are on this computer and their size in bytes, by kind and the largest ones, what is in the recycle bin, and when everything was last backed up.',
            params: z.strictObject({})
        }
    ],
    actions: [
        {
            name: 'settings_set',
            description:
                "Change display and controls settings, the same as the page's own switches and lists. Fields left out stay as they are. Returns the settings after the change.",
            params: z.strictObject({
                language: z.enum(['en', 'zh']).describe('Interface language').optional(),
                theme: z.enum(['dark', 'light', 'system']).describe('Colour theme').optional(),
                textSize: z.literal([1, 1.125, 1.25]).describe('Text size: 1 normal, 1.125 large, 1.25 largest').optional(),
                comfortable: z.boolean().describe('True for roomy spacing, false for compact').optional(),
                fps: z.literal([30, 60]).describe('Preview frame rate').optional(),
                lowPower: z.boolean().describe('Low power mode (locks 30 FPS)').optional(),
                autoplay: z.boolean().describe('Previews play on their own').optional(),
                rotateSpeed: z.number().min(0.25).max(2).describe('3D view rotate speed, 0.25 to 2').optional(),
                zoomSpeed: z.number().min(0.25).max(2).describe('3D view zoom speed, 0.25 to 2').optional(),
                reducedMotion: z.boolean().describe('Reduce animation').optional(),
                backupReminderDays: z
                    .literal([0, 7, 30])
                    .describe('Remind the player to back up when the last backup is this many days old; 0 never reminds')
                    .optional()
            })
        },
        {
            name: 'settings_backupAll',
            saves: true,
            description:
                "Save every work on this computer (Rundowns, rooms, enemies, equipment, behaviors, models and sounds) as one backup file, the same as the page's button; do it before a large change. In the local workshop it goes into the exports folder without a dialog and path says where; in a browser it is a download. Only the player can restore it, on this page. site_backup saves just the open work.",
            params: z.strictObject({})
        }
    ]
};

export const installAssistantTools: AssistantToolSpec = {
    workshop: 'install',
    commands: [],
    reads: [
        {
            name: 'install_list',
            description: 'Every Forge mod and tool on the page: name, latest version, what it is for and whether it is on Thunderstore.',
            params: z.strictObject({})
        }
    ],
    actions: [
        {
            name: 'install_download',
            saves: true,
            description: "Download one package's file to this computer, the same as the Download button on its card.",
            params: z.strictObject({package: z.string().describe('Package name from install_list')})
        }
    ]
};

export const loungeAssistantTools: AssistantToolSpec = {
    workshop: 'lounge',
    commands: [],
    reads: [
        {
            name: 'lounge_read',
            description:
                'Read the lounge as the page shows it: the connection, who is online and the open posts looking for teammates (level, region, seats, description).',
            params: z.strictObject({})
        }
    ],
    actions: []
};

export const pageAssistantTools = [
    libraryAssistantTools,
    communityAssistantTools,
    guideAssistantTools,
    toolsAssistantTools,
    audioAssistantTools,
    settingsAssistantTools,
    installAssistantTools,
    loungeAssistantTools
] as const;
