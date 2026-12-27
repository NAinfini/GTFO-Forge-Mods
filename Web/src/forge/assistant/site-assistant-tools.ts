import {z} from 'zod';
import type {CommandScope} from '../api-contract.ts';
import {pageRoutes, type PageId} from '../page-routes.ts';
import type {AssistantReadTool} from './assistant-tools.ts';

/** The workshops the site tools can go to. */
export const siteWorkshops = ['map', 'room', 'enemy', 'equipment', 'behavior', 'model'] as const satisfies readonly Exclude<CommandScope, 'site'>[];
export type SiteWorkshop = (typeof siteWorkshops)[number];

/** The pages that are not editors but have tools of their own while they are open. */
export const sitePages = ['library', 'community', 'guide', 'tools', 'audio', 'settings', 'docs', 'install', 'lounge'] as const satisfies readonly Exclude<
    CommandScope,
    'site' | SiteWorkshop
>[];
export type SitePage = (typeof sitePages)[number];

/** Pages site_go never opens: the account and administration (credentials and security stay with the player), and the error pages.
 *  Every other page of the site is open to it; the list of pages it offers is derived from the routes, so a new page is offered without listing it. */
export const closedPages: Readonly<Partial<Record<PageId, string>>> = {
    account: 'account and sign-in',
    admin: 'administration',
    forbidden: 'error page',
    'not-found': 'error page',
    'rate-limited': 'error page',
    error: 'error page',
    unavailable: 'error page',
    maintenance: 'error page'
};
export const goPages = pageRoutes.map(route => route.id).filter(id => !(id in closedPages));
/** The pages whose own tools are listed while they are open. */
export const pageTools: Readonly<Partial<Record<PageId, SitePage>>> = {
    library: 'library',
    community: 'community',
    'level-guides': 'guide',
    'level-guide-map': 'guide',
    tools: 'tools',
    audio: 'audio',
    settings: 'settings',
    docs: 'docs',
    install: 'install',
    lounge: 'lounge'
};

/** The kinds of the content catalog site_catalog searches (`features/content-catalog/content-catalog.ts` builds each). */
export const siteCatalogKinds = [
    'enemies',
    'waveRhythms',
    'wavePopulations',
    'items',
    'scans',
    'sentries',
    'containers',
    'devices',
    'looks',
    'templates',
    'mechanisms',
    'models',
    'sounds'
] as const;
export type SiteCatalogKind = (typeof siteCatalogKinds)[number];
const workshop = z
    .enum(siteWorkshops)
    .describe(
        'The workshop: map (Rundowns and levels), room (rooms), enemy (enemies), equipment (weapons, melee, tools and consumables), behavior (behaviors), model (models)'
    );

const listOffset = z.number().int().min(0).describe('First entry of the list (the lists come 30 at a time); default 0').optional();

/** The site tools: every manifest carries them, so a script can go from any page to the workshop that makes what it needs.
 *  They only move through the site's own pages and start pages; they never change a work. */
export const siteTools: readonly AssistantReadTool[] = [
    {
        name: 'site_workshops',
        description: 'List the workshops, what each one makes, which page is open now and, when a work is open, which one.',
        params: z.strictObject({})
    },
    {
        name: 'site_go',
        description:
            'Open a page of the site: the home page, the model library, the community, the level guides and guide map, the tools page, a workshop start page, the docs and help. With item on the model library, opens that model. Saving before leaving is handled by the page. Returns the page summary; a page with tools of its own offers them from the next round.',
        params: z.strictObject({
            page: z
                .enum(goPages)
                .describe(
                    'The page: home, library (model library), community, level-guides, level-guide-map, tools, docs, help, install, audio, lounge, privacy, or a workshop start page (map, room-editor, enemy-editor, workshop, logic, model-workshop)'
                ),
            item: z.string().describe('On library: the id of a model to open, copied from a library result').optional()
        })
    },
    {
        name: 'site_open',
        description:
            "Without work, returns the player's works in a workshop (id and name, 30 at a time from offset, with the total) and stays on this page. With work (an id from that list), goes there and opens that work for editing and returns its summary. Saving before leaving is handled by the page.",
        params: z.strictObject({
            workshop,
            work: z.string().describe("Id of one of the player's works in that workshop, copied from an earlier site_open result").optional(),
            offset: listOffset
        })
    },
    {
        name: 'site_rename',
        description:
            "Rename one of the player's works from its workshop's list of works, the same as the rename item of the work's menu there. Goes to that start page (saving the open work first). Does not open the work.",
        params: z.strictObject({
            workshop,
            work: z.string().describe("Id of one of the player's works in that workshop, copied from a site_open result"),
            name: z.string().describe("The new name, in the player's language as they said it")
        })
    },
    {
        name: 'site_export',
        description:
            "Save one of the player's works as a backup file on this computer, from its workshop's list of works: the same file as the download item of the work's menu there. Nothing is sent anywhere and the work is not opened. Goes to that start page (saving the open work first).",
        params: z.strictObject({workshop, work: z.string().describe("Id of one of the player's works in that workshop, copied from a site_open result")})
    },
    {
        name: 'site_delete',
        description:
            "Delete one of the player's works from its workshop's list of works, the same as the delete item of the work's menu there: it goes to the recycle bin (site_restore brings it back). When the work cannot be read, or levels still use it, the first call is refused with CONFIRM_REQUIRED and the impact list; tell the player what it affects, and repeat the call with confirm (the impact codes, in the same order) only after they agreed. Goes to that start page (saving the open work first). Does not open the work.",
        params: z.strictObject({
            workshop,
            work: z.string().describe("Id of one of the player's works in that workshop, copied from a site_open result"),
            confirm: z
                .array(z.string().describe('The code of one impact line'))
                .describe('The impact codes returned by CONFIRM_REQUIRED, in the same order')
                .optional()
        })
    },
    {
        name: 'site_duplicate',
        description:
            "Make a copy of one of the player's works from its workshop's list of works, the same as the copy item of the work's menu there. Returns the copy's id and name (rename it with site_rename). The equipment workshop has no copy. Goes to that start page (saving the open work first). Does not open the work.",
        params: z.strictObject({workshop, work: z.string().describe("Id of one of the player's works in that workshop, copied from a site_open result")})
    },
    {
        name: 'site_import',
        description:
            "Put a file back into a workshop's list of works, the same as dropping it on the page: a backup file (.forge or .zip, made by site_export or a work's download item) or, in the model workshop, a .glb model. The file's bytes are given as base64 text. Returns the works that were added. The page may ask the player a question first (a different version of a work already there). Goes to that start page (saving the open work first).",
        params: z.strictObject({
            workshop,
            file: z.string().describe('The content of the file as base64 text'),
            name: z.string().describe('The file name with its extension, such as enemy.enemy.forge or model.glb; default import.forge').optional()
        })
    },
    {
        name: 'site_restore',
        description:
            "The workshop's recycle bin, the same as its recycle bin button. Without trash, lists what is in it (trash id, name, when it was deleted). With trash (an id from that list), brings that work back into the list of works. Goes to that start page (saving the open work first).",
        params: z.strictObject({
            workshop,
            trash: z.string().describe('Id of an item of the recycle bin, copied from the list').optional()
        })
    },
    {
        name: 'site_fromCommunity',
        description:
            "Take a work another player published into the player's own works as a copy they can edit, the same as choosing it on the workshop's community tab. community is an id from site_community or community_browse; it must be a work of this workshop's kind. Goes to the workshop and opens the copy (a Rundown first asks the player to confirm adding it).",
        params: z.strictObject({workshop, community: z.string().describe('Id of a published work')})
    },
    {
        name: 'site_geomorph',
        description:
            'Start importing a geomorph package someone else made into rooms and models: opens the import window on the community page. The player picks the file there and agrees to the rights and terms; nothing is uploaded until they confirm, and you cannot agree or confirm for them. Returns when the window is open. The player must be signed in.',
        params: z.strictObject({})
    },
    {
        name: 'site_publish',
        description:
            "Start publishing one of the player's works to the community: opens that work's export window on its community step (title, description, rights and the terms of redistribution). The player reads and confirms it there, or closes it; nothing is sent until they do, and you cannot confirm for them. Returns when the window is open. A Rundown level is named <Rundown id>/<level id>. A room has no community step in its export window; it is published from the community page's share tab.",
        params: z.strictObject({workshop, work: z.string().describe("Id of one of the player's works in that workshop, copied from a site_open result")})
    },
    {
        name: 'site_package',
        description:
            "Export one of the player's works as a content package, the same as the export window's package step: a zip saved on this computer for a mod manager (nothing is sent anywhere). Works for maps (a level, named <Rundown id>/<level id>: the game package), enemies, equipment and behaviors; rooms and models have no content package. Opens the work first. For enemies, equipment and behaviors give the package identity: team (the Thunderstore team name) and name (the package's technical name) are the player's own, so ask them; version, displayName, description and entry are optional. A refusal names what is wrong.",
        params: z.strictObject({
            workshop,
            work: z.string().describe("Id of one of the player's works in that workshop, copied from a site_open result"),
            team: z.string().describe('Thunderstore team name of the package, as the player says it').optional(),
            name: z.string().describe("The package's technical name (letters, digits and underscores)").optional(),
            version: z.string().describe('Version such as 1.0.0; default the next one').optional(),
            displayName: z.string().describe('The name shown in the mod manager; default the work name').optional(),
            description: z.string().describe('A short description of the package, at most 250 characters').optional(),
            entry: z.string().describe('The package entry id; default derived from the work').optional(),
            scope: z.string().describe('Maps only: rundown for the whole Rundown, or level').optional()
        })
    },
    {
        name: 'site_create',
        description:
            "Start a new work in a workshop from one of its starting points (a vanilla template, or blank). Without start, returns the starting points (id, name, details; 30 at a time from offset, with the total), filtered by query when given, and stays on this page. With start, goes there, creates the work, opens it for editing and returns its summary; then the workshop's own tools edit it.",
        params: z.strictObject({
            workshop,
            start: z.string().describe('Id of a starting point, copied from an earlier site_create result').optional(),
            query: z
                .string()
                .describe("Words to filter the starting points by: their names and details are in the player's language; ids match too")
                .optional(),
            offset: listOffset,
            name: z.string().describe("Name of the new work in the player's language, for a workshop that asks for one (a new Rundown)").optional()
        })
    },
    {
        name: 'site_community',
        description:
            "Search the works other players published to the community (read only), by the workshop that makes them: map (Rundowns and levels), room, enemy, equipment, behavior (behaviors and modules) or model. Returns id, name, kind and author (30 at a time; more says there are further matches: narrow the query); site_fromCommunity and a workshop tool that takes a community work (such as the map's enemy_useWork) take that id.",
        params: z.strictObject({
            workshop,
            query: z.string().describe('Words to search names and descriptions by').optional()
        })
    },
    {
        name: 'site_catalog',
        description:
            'Search the content catalog (read only, any page): what can go into a level, each with its exact id, names in both languages, a one-line summary, tags, facts (numbers such as health, seconds, counts) and which tool takes it. Kinds: enemies (vanilla enemies by EnemyID), waveRhythms (vanilla wave timings: wave_add preset), wavePopulations (vanilla enemy tiers: wave_add population), items (pickups: item_add), scans (scan presets), sentries, containers, devices (task devices), looks (interaction point looks), templates (behavior templates), mechanisms, models (model library), sounds (sound ids for a play-sound event). Without text and tags it returns the tags with counts to narrow by.',
        params: z.strictObject({
            kind: z.enum(siteCatalogKinds).describe('Which catalog'),
            text: z.string().describe('Words to match (names in either language, aliases, summary, tag names); every word must match').optional(),
            tags: z.array(z.string().describe('A tag as facet:value, copied from a result')).describe('Keep only entries with all of these tags').optional(),
            offset: z.number().int().min(0).describe('First entry to return').optional(),
            limit: z.number().int().min(1).max(200).describe('How many entries; default 30').optional()
        })
    },
    {
        name: 'site_return',
        description:
            "Go back to the work the task started from (the level, and what was selected there), after the works it needed are made. Returns that work's summary; its tools are offered again from the next round.",
        params: z.strictObject({})
    },
    {
        name: 'site_report',
        description:
            "Prepare a problem report for the Forge team and show it to the player: your summary, the steps to reproduce, what was expected and what happened, plus what this computer can tell (site version, the local workshop's version, the Forge mods in the game profile with their file hashes, the page's recent errors, the workshop's log and the game log's errors, warnings and Forge diagnostic lines). Paths, Steam IDs, user names and e-mail addresses are taken out; work content is not included. A window opens with everything that would be sent; nothing is sent until the player presses Send there, and you cannot send or confirm it for them. Returns when the window is open. Ask the player first whether they want to report it.",
        params: z.strictObject({
            summary: z.string().describe("What went wrong, in one or two sentences, in the player's language"),
            steps: z.array(z.string().describe('One step, as the player would do it')).describe('The steps that make the problem happen, in order'),
            expected: z.string().describe('What should have happened'),
            actual: z.string().describe('What happened instead: the message, the code, what the player saw'),
            works: z
                .array(z.string().describe('An id of a work involved, copied from a result'))
                .describe('The works involved, by id only (their content is not sent)')
                .optional()
        })
    },
    {
        name: 'site_gameLog',
        description:
            "Read the game log of the game profile the local workshop installs into (read only; the local workshop only): BepInEx's verdicts on the Forge packages (refused or skipped and why) and the log's errors, warnings and Forge lines, newest last. stale says the log is older than the profile's last plugin change (the game has not started since), so its lines say nothing about the packages there now. Use it after an export into the game, a hot reload or when the player says something in the game is wrong.",
        params: z.strictObject({
            level: z
                .enum(['error', 'warning', 'all'])
                .describe('error: Fatal and Error lines; warning: also warnings (default); all: also the Forge info lines')
                .optional(),
            limit: z.number().int().min(1).max(2000).describe('How many lines from the end; default 100').optional()
        })
    },
    {
        name: 'site_backup',
        description:
            'Save the open work as a backup file on this computer (the same file as Export > Backup). Nothing is sent anywhere; the player can restore it in Settings.',
        params: z.strictObject({})
    }
];
