import {z} from 'zod';
import type {AssistantToolSpec} from './assistant-tools.ts';
import {siteWorkshops} from './site-assistant-tools.ts';

// The tools of the site's pages that are not editors: what can be done on each of them, offered while that page is open. Each page
// runs them through its own host (`useAssistantPage`), the same functions its buttons call. None of them changes a work, publishes, deletes or
// touches the account; downloads go to this computer only, and the geomorph import only opens its window (the player confirms the upload).

const level = z.enum(['low', 'original']).describe('Detail level: low (light, for the game) or original (full detail)');

export const libraryAssistantTools: AssistantToolSpec = {
    workshop: 'library',
    commands: [],
    reads: [
        {
            name: 'library_search',
            description:
                'Search the model library (vanilla GTFO models). On the list page the search shows on screen. Returns id, name and category of each match; open one with site_go {page:"library", item:<id>}.',
            params: z.strictObject({
                query: z.string().describe('Words from the name, in English or Chinese').optional(),
                offset: z.number().int().min(0).describe('First result').optional(),
                limit: z.number().int().min(1).max(60).describe('Number of results; default 20').optional()
            })
        },
        {
            name: 'library_model',
            description:
                'Read the model open on its page: name, category, which detail levels exist, the level shown, its facts, whether it can be used in the model workshop.',
            params: z.strictObject({})
        }
    ],
    actions: [
        {
            name: 'library_level',
            description: 'Show the open model at another detail level.',
            params: z.strictObject({level})
        },
        {
            name: 'library_download',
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
                'Read the guide of the level open on the page as JSON by path (sections such as overview, route, objectives, enemies, resources); depth limits nesting, arrays page by offset and limit.',
            params: z.strictObject({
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
                'Search the game sounds. The page shows the same search and category. Returns key, name, category, number of versions and length in seconds of each match.',
            params: z.strictObject({
                query: z.string().describe("Words from the sound's name or the name the game gives it, in English or Chinese").optional(),
                category: z
                    .string()
                    .describe('A category id from an earlier result, or recordings for sounds nothing in the game uses; all categories when left out')
                    .optional(),
                offset: z.number().int().min(0).describe('First result').optional(),
                limit: z.number().int().min(1).max(60).describe('Number of results; default 20').optional()
            })
        }
    ],
    actions: [
        {
            name: 'audio_play',
            description: 'Play one version of a sound on the page, chosen at random.',
            params: z.strictObject({sound: z.string().describe('Key of a sound from audio_search')})
        },
        {
            name: 'audio_download',
            description: 'Download the sound that is playing (an OGG file) to this computer. The player must be signed in.',
            params: z.strictObject({})
        }
    ]
};

export const settingsAssistantTools: AssistantToolSpec = {
    workshop: 'settings',
    commands: [],
    reads: [
        {
            name: 'settings_read',
            description: 'Read the display and controls settings the page shows now.',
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
                reducedMotion: z.boolean().describe('Reduce animation').optional()
            })
        }
    ]
};

export const docsAssistantTools: AssistantToolSpec = {
    workshop: 'docs',
    commands: [],
    reads: [
        {
            name: 'docs_sections',
            description: 'List the sections of the developer docs (id and title) and which one is on screen.',
            params: z.strictObject({})
        },
        {
            name: 'docs_read',
            description: 'Read a section of the developer docs as text, the one on screen when section is left out. Section ids come from docs_sections.',
            params: z.strictObject({
                section: z.string().describe('Section id from docs_sections').optional(),
                offset: z.number().int().min(0).describe('First character').optional(),
                limit: z.number().int().min(200).max(8000).describe('Characters to return; default 4000').optional()
            })
        }
    ],
    actions: [
        {
            name: 'docs_go',
            description: 'Scroll the docs to a section so the player sees it.',
            params: z.strictObject({section: z.string().describe('Section id from docs_sections')})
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
    docsAssistantTools,
    installAssistantTools,
    loungeAssistantTools
] as const;
