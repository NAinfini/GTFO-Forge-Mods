import {getLanguage, readyLanguage, t} from '../../i18n/i18n.ts';
import {allNamespacesForPage} from '../../i18n/namespace-routes.ts';
import {pageOfPath, pageRoutes, pageSubRoutes, type PageId} from '../../../forge/page-routes.ts';
import {editorProjectKinds} from '../../storage/project-kinds.ts';
import {goPages, pageTools, siteCatalogKinds, siteTools, siteWorkshops, type SiteWorkshop} from '../../../forge/assistant/site-assistant-tools.ts';
import {
    assistantCatalog,
    assistantContentCatalog,
    assistantManual,
    currentLink,
    currentPage,
    currentStarter,
    waitFor,
    type AssistantLink,
    type AssistantStarter,
    type StartChoice
} from './assistant-host.ts';
import {textOf, toolArgsRefused, toolDone, toolRefused, type AssistantToolResult} from './assistant-workshop.ts';
import {runLibraryTool, startGeomorphImport, type LibraryHost} from './assistant-library.ts';
import {errorMessage} from '../../../forge/json.ts';
import {prepareProblemReport, readGameLog} from './assistant-report.ts';
import {runDesktopTool} from './assistant-desktop.ts';
import {matcher} from './assistant-lists.ts';
import {leaveRefusals} from '../leave-refusals.ts';
import {workshopOmits} from '../../desktop-host.ts';
import type {AnyRouter} from '@tanstack/react-router';

/** The page of each workshop (its start page when the address carries no work). */
const workshopPage: Record<SiteWorkshop, PageId> = {
    map: 'map',
    room: 'room-editor',
    enemy: 'enemy-editor',
    equipment: 'workshop',
    behavior: 'logic',
    model: 'model-workshop'
};
const makes: Record<SiteWorkshop, string> = {
    map: 'Rundowns and their levels',
    room: 'rooms (geomorph tiles) used in levels',
    enemy: 'enemies based on vanilla enemies',
    equipment: 'weapons, melee weapons, tools and consumables',
    behavior: 'behaviors attached to works',
    model: '3D models assembled from parts'
};
const pathOf = (workshop: SiteWorkshop) => '/' + workshopPage[workshop];
const nameOf = (workshop: SiteWorkshop) => t('site.' + workshopPage[workshop]);
const startWait = 20000,
    openWait = 30000,
    listLimit = 30;

/** Moves the page to an address through the router (the editor's leave guard saves first and may keep the author there). True when the page is there. */
let navigate: ((path: string) => Promise<boolean>) | null = null;
/** Routes the page commands' moves through this router while the caller is mounted; returns the unbinding. A start page (/enemy-editor)
 *  or the address of a work the task left (/map?project=…): true when the page is there, false at once when the author chose to stay
 *  (a refused navigation's own promise never settles). */
export function bindSiteNavigator(router: Pick<AnyRouter, 'navigate' | 'state'>): () => void {
    navigate = path =>
        new Promise<boolean>(resolve => {
            const stop = leaveRefusals.subscribe(() => {
                stop();
                resolve(false);
            });
            void router.navigate({href: path}).then(
                () => {
                    stop();
                    const here = router.state.location;
                    resolve(here.pathname + here.searchStr === path);
                },
                () => {
                    stop();
                    resolve(false);
                }
            );
        });
    return () => {
        navigate = null;
    };
}

const json = (value: unknown) => JSON.stringify(value);
const done = (content: unknown, text: string): AssistantToolResult => ({isError: false, content: json(content), step: {ok: true, text}});
type Reason = 'noBackup' | 'unknownWorkshop' | 'unknownPage' | 'badItem' | 'badKind' | 'stayed' | 'notReady' | 'notFound' | 'unknownTool' | 'unreachable';
const codeOf: Record<Reason, string> = {
    noBackup: 'NO_DOCUMENT',
    unknownWorkshop: 'BAD_ARGS',
    unknownPage: 'BAD_ARGS',
    badItem: 'BAD_ARGS',
    badKind: 'BAD_ARGS',
    unreachable: 'FAILED',
    stayed: 'FAILED',
    notReady: 'FAILED',
    notFound: 'NOT_FOUND',
    unknownTool: 'UNKNOWN_COMMAND'
};
const refused = (text: string, reason: Reason, message: string): AssistantToolResult => ({
    isError: true,
    content: json({error: {code: codeOf[reason], message}}),
    step: {ok: false, text: t('assistant.stepFailedWhy', {step: text, reason: t('assistant.site.' + reason)})}
});
const isWorkshop = (value: unknown): value is SiteWorkshop => (siteWorkshops as readonly unknown[]).includes(value);
/** Where a list of works or starting points starts (`offset`, checked against the tool's parameters before it runs). */
const offsetOf = (input: Record<string, unknown>) => (typeof input.offset === 'number' ? input.offset : 0);

/** Where a task across pages set out from (the work, and what was selected there). */
interface SessionOrigin {
    path: string;
    workshop: string;
    key: string;
    mark?: unknown;
}
/** The work a task across workshops started from: kept from the first time a site tool leaves it until site_return brings the author back. */
let origin: SessionOrigin | null = null;
const setOrigin = (next: SessionOrigin | null) => {
    origin = next;
};
const remember = () => {
    const link = currentLink(),
        key = link?.workshop.documentKey();
    if (origin || !link || !key) return;
    setOrigin({path: location.pathname + location.search, workshop: link.workshop.workshop, key, ...(link.workshop.mark ? {mark: link.workshop.mark()} : {})});
};

/** The tools of the works lists that `assistant-library.ts` runs, for every workshop alike. */
const libraryTools: ReadonlySet<string> = new Set([
    'site_delete',
    'site_duplicate',
    'site_import',
    'site_restore',
    'site_fromCommunity',
    'site_publish',
    'site_package'
]);
/** The tools of the local workshop's own settings, run by `assistant-desktop.ts`. */
const desktopTools: ReadonlySet<string> = new Set(['site_desktop', 'site_profile', 'site_repairProfile', 'site_offlineMode', 'site_offlinePack']);
/** Moves the page to an address (the work left is remembered for site_return); true when the page is there, and when it already was. */
async function goPath(path: string): Promise<boolean> {
    if (location.pathname + location.search === path) return true;
    remember();
    return !!navigate && (await navigate(path));
}

/** The start page of a workshop, going there when it is not open. `top`: its own start page, not a page one level inside it (a Rundown's). */
async function startPage(workshop: SiteWorkshop, signal: AbortSignal, top = false): Promise<AssistantStarter | 'stayed' | 'missing'> {
    const ready = () => {
        const starter = currentStarter();
        return starter?.workshop === workshop && !(top && starter.nested) ? starter : null;
    };
    if (ready()) return ready()!;
    remember();
    if (!navigate || !(await navigate(pathOf(workshop)))) return 'stayed';
    return (await waitFor(ready, startWait, signal)) ?? 'missing';
}
/** What a workshop lists, read without moving the page. A page one level inside the workshop (a Rundown's) lists its own works first and
 *  then the workshop's, so a work keeps one id whichever page is open; its starting points are its own. */
async function listed(workshop: SiteWorkshop, kind: 'works' | 'starts'): Promise<readonly StartChoice[]> {
    const nested = innerPage(workshop);
    if (nested && kind === 'starts') return nested.starts();
    return [...(nested?.works() ?? []), ...(await (await assistantCatalog(workshop))[kind]())];
}
const innerPage = (workshop: SiteWorkshop) => {
    const here = currentStarter();
    return here?.workshop === workshop ? here.nested : undefined;
};
/** Whether a listed work belongs to the page one level inside the workshop that is open now (else to the workshop's own start page). */
const inner = (workshop: SiteWorkshop, id: string) =>
    !!innerPage(workshop)
        ?.works()
        .some(row => row.id === id);
/** The work of a workshop once it is open for editing (null after a while, or when the turn stops). */
export const opened = (workshop: SiteWorkshop, signal: AbortSignal) =>
    waitFor<AssistantLink>(
        () => {
            const link = currentLink();
            return link && link.workshop.workshop === workshop && link.workshop.documentKey() ? link : null;
        },
        openWait,
        signal
    );

/** Runs one site tool. `onLink` hands the caller the work that opened. Never throws. */
export async function runSiteTool(
    name: string,
    input: Record<string, unknown>,
    signal: AbortSignal,
    onLink: (link: AssistantLink) => void
): Promise<AssistantToolResult & {change: boolean}> {
    // The arguments are checked against the tool's declared parameters first, as a workshop command's are.
    const declared = siteTools.find(tool => tool.name === name),
        badArgs = declared ? toolArgsRefused(declared, input, t('assistant.site.action')) : null;
    if (badArgs) return {change: false, ...badArgs};
    if (name === 'site_workshops') {
        const link = currentLink(),
            page = pageOfPath(location.pathname)?.id ?? null;
        return {
            change: false,
            ...done(
                {
                    page,
                    open: link?.workshop.documentKey() ? {workshop: link.workshop.workshop} : null,
                    workshops: siteWorkshops.map(id => ({id, makes: makes[id]}))
                },
                t('assistant.site.workshops')
            )
        };
    }
    if (name === 'site_return') return {change: true, ...(await returnToOrigin(signal, onLink))};
    if (name === 'site_backup') {
        // A local export: the open work is saved as a backup file on this computer, nothing is sent anywhere.
        const link = currentLink(),
            backup = link?.workshop.documentKey() ? link.workshop.backup : undefined;
        if (!link || !backup) return {change: false, ...refused(t('assistant.site.backupStep'), 'noBackup', 'No open work here can be saved as a backup file')};
        let title = link.workshop.title();
        try {
            title = (await backup.call(link.workshop)) || title;
        } catch (error) {
            return {change: false, ...refused(t('assistant.site.backupStep'), 'notReady', errorMessage(error))};
        }
        return {change: false, ...done({downloaded: true, name: title}, t('assistant.site.backup', {name: title}))};
    }
    if (name === 'site_go') return goTo(input, signal);
    if (name === 'site_community') return {change: false, ...(await searchCommunity(input, signal))};
    if (name === 'site_catalog') return {change: false, ...(await searchContent(input, signal))};
    if (name === 'site_manual') return {change: false, ...(await readManual(input, signal))};
    if (name === 'site_geomorph') return startGeomorphImport(goPath, signal);
    if (name === 'site_report') return prepareProblemReport(input);
    if (name === 'site_gameLog') return readGameLog(input);
    if (desktopTools.has(name)) return runDesktopTool(name, input);
    const workshop = input.workshop;
    if (!isWorkshop(workshop))
        return {change: false, ...refused(t('assistant.site.unknown'), 'unknownWorkshop', 'workshop must be one of ' + siteWorkshops.join(', '))};
    const label = nameOf(workshop);
    /** Goes to the workshop's start page (`top`: its own, not a page one level inside it) and runs one of its actions there; the rest of the
     *  turn follows the work it opens. When the action opens a page one level inside the workshop (a Rundown's), `target` is the work opened
     *  there; else a new work (`name`), or the first one when that page has none, starts there. */
    const finish = async (
        text: string,
        newWork: boolean,
        act: (start: AssistantStarter) => boolean,
        {top = false, target, name}: {top?: boolean; target?: string; name?: string} = {}
    ): Promise<AssistantToolResult & {change: boolean}> => {
        const start = await startPage(workshop, signal, top);
        if (start === 'stayed') return {change: false, ...refused(text, 'stayed', 'The player kept the current work open; nothing changed.')};
        if (start === 'missing') return {change: false, ...refused(text, 'notReady', 'The start page did not open.')};
        // The list came from the library; the page that just opened may still be reading the same rows.
        let acted = act(start);
        for (let tries = 0; !acted && tries < 20 && !signal.aborted; tries++) {
            await new Promise(resolve => setTimeout(resolve, 100));
            acted = act(start);
        }
        if (!acted) return {change: false, ...refused(text, 'notFound', 'No such work or starting point; copy an id from the list.')};
        // The work opens in its editor, or (the map's Rundown) on a page one level inside the workshop whose works are edited one at a time.
        const arrived = await waitFor<{link: AssistantLink} | {page: AssistantStarter}>(
            () => {
                const link = currentLink(),
                    next = currentStarter();
                if (link && link.workshop.workshop === workshop && link.workshop.documentKey()) return {link};
                return next && next !== start && next.workshop === workshop && next.nested ? {page: next} : null;
            },
            openWait,
            signal
        );
        let link = arrived && 'link' in arrived ? arrived.link : null;
        if (arrived && 'page' in arrived) {
            const page = arrived.page,
                levels = page.nested!.works();
            if (target) {
                if (!page.open(target)) return {change: true, ...refused(text, 'notFound', 'No such work; copy an id from the works list.')};
            } else if (newWork || !levels.length) page.create(page.nested!.starts()[0]!.id, name);
            else
                return {
                    change: true,
                    ...done({opened: true, levels, note: 'The Rundown is open. Open one of its levels with site_open {workshop:"map", work:<level id>}.'}, text)
                };
            link = await opened(workshop, signal);
        }
        if (!link) return {change: true, ...refused(text, 'notReady', 'The work did not open.')};
        onLink(link);
        return {
            change: true,
            ...done({opened: true, workshop, work: {id: link.workshop.documentKey(), source: 'mine'}, summary: await link.workshop.summary()}, text)
        };
    };
    /** A listed work of this workshop and the start page that lists it (going there when needed); or the refusal. */
    const locate = async (id: unknown, text: string): Promise<{work: StartChoice; start: AssistantStarter} | (AssistantToolResult & {change: false})> => {
        let works: readonly StartChoice[];
        try {
            works = await listed(workshop, 'works');
        } catch (error) {
            return {change: false, ...refused(text, 'notReady', errorMessage(error))};
        }
        const work = works.find(row => row.id === id);
        if (!work) return {change: false, ...refused(text, 'notFound', 'Give the id of one of the works in the list.')};
        const start = await startPage(workshop, signal, !inner(workshop, work.id));
        if (start === 'stayed') return {change: false, ...refused(text, 'stayed', 'The player kept the current work open; nothing changed.')};
        if (start === 'missing') return {change: false, ...refused(text, 'notReady', 'The start page did not open.')};
        return {work, start};
    };
    if (libraryTools.has(name)) {
        const host: LibraryHost = {
            workshop,
            label,
            signal,
            path: pathOf(workshop),
            locate,
            works: () => listed(workshop, 'works'),
            go: goPath,
            open: work => runSiteTool('site_open', {workshop, work}, signal, onLink),
            start: async (text, top = false) => {
                const start = await startPage(workshop, signal, top);
                if (start === 'stayed') return refused(text, 'stayed', 'The player kept the current work open; nothing changed.');
                if (start === 'missing') return refused(text, 'notReady', 'The start page did not open.');
                return start;
            }
        };
        return runLibraryTool(name, input, host);
    }
    if (name === 'site_rename') {
        const text = t('assistant.site.rename', {workshop: label});
        const to = typeof input.name === 'string' ? input.name.trim() : '';
        if (!to) return {change: false, ...toolRefused('BAD_ARGS', 'name must not be empty', text)};
        const found = await locate(input.work, text);
        if ('isError' in found) return found;
        const {work, start} = found;
        let acted = start.rename?.(work.id, to) ?? false;
        for (let tries = 0; !acted && start.rename && tries < 20 && !signal.aborted; tries++) {
            await new Promise(resolve => setTimeout(resolve, 100));
            acted = start.rename(work.id, to);
        }
        if (!acted) return {change: false, ...refused(text, 'notFound', 'This workshop cannot rename that work from its list.')};
        return {change: true, ...done({renamed: true, workshop, work: work.id, name: to}, t('assistant.site.renamed', {name: to}))};
    }
    if (name === 'site_export') {
        const text = t('assistant.site.export', {workshop: label});
        const found = await locate(input.work, text);
        if ('isError' in found) return found;
        const {work, start} = found;
        let acted = false;
        try {
            acted = (await start.backup?.(work.id)) ?? false;
            for (let tries = 0; !acted && start.backup && tries < 20 && !signal.aborted; tries++) {
                await new Promise(resolve => setTimeout(resolve, 100));
                acted = await start.backup(work.id);
            }
        } catch (error) {
            return {change: false, ...refused(text, 'notReady', errorMessage(error))};
        }
        if (!acted) return {change: false, ...refused(text, 'notFound', 'This workshop cannot save that work as a backup file from its list.')};
        return {change: true, ...done({downloaded: true, workshop, work: work.id, name: work.name}, t('assistant.site.exported', {name: work.name}))};
    }
    if (name !== 'site_open' && name !== 'site_create') return {change: false, ...refused(t('assistant.site.unknown'), 'unknownTool', 'Unknown tool ' + name)};
    let choices: readonly StartChoice[];
    try {
        choices = await listed(workshop, name === 'site_open' ? 'works' : 'starts');
    } catch (error) {
        return {change: false, ...refused(t('assistant.site.go', {workshop: label}), 'notReady', errorMessage(error))};
    }
    if (name === 'site_open') {
        const works = choices;
        if (typeof input.work !== 'string' || !input.work)
            return {
                change: false,
                ...done(
                    {workshop, works: works.slice(offsetOf(input), offsetOf(input) + listLimit), total: works.length},
                    t('assistant.site.works', {workshop: label})
                )
            };
        const id = input.work,
            work = works.find(row => row.id === id);
        if (work?.unreadable) return {change: false, ...toolRefused('UNREADABLE', work.unreadable, t('assistant.site.openWork', {name: work.name}))};
        if (work) return finish(t('assistant.site.openWork', {name: work.name}), false, start => start.open(work.id), {top: !inner(workshop, work.id)});
        // A work inside a listed one (a level of a Rundown: `<Rundown id>/<level>`, as the level editor names it) opens through it.
        const parent = works.find(row => id.startsWith(row.id + '/') && !inner(workshop, row.id));
        if (!parent) return {change: false, ...refused(t('assistant.site.go', {workshop: label}), 'notFound', 'No such work; copy an id from the works list.')};
        return finish(t('assistant.site.openWork', {name: parent.name}), false, start => start.open(parent.id), {top: true, target: id});
    }
    if (name === 'site_create') {
        const starts = choices;
        if (typeof input.start !== 'string' || !input.start) {
            const matches = matcher(input.query),
                shown = starts.filter(row => matches(row.name, row.detail ?? '', row.id));
            return {
                change: false,
                ...done(
                    {
                        workshop,
                        starts: shown.slice(offsetOf(input), offsetOf(input) + listLimit),
                        total: shown.length,
                        ...(shown.length ? {} : {note: 'Nothing matched every word; leave query out for all ' + starts.length + ' starting points.'})
                    },
                    t('assistant.site.starts', {workshop: label})
                )
            };
        }
        const choice = starts.find(row => row.id === input.start);
        if (!choice)
            return {
                change: false,
                ...refused(
                    t('assistant.site.create', {workshop: label, name: String(input.start)}),
                    'notFound',
                    'No such starting point; copy an id from the list.'
                )
            };
        const named = typeof input.name === 'string' ? input.name : undefined;
        return finish(t('assistant.site.create', {workshop: label, name: choice.name}), true, start => start.create(choice.id, named), {name: named});
    }
    return {change: false, ...refused(t('assistant.site.unknown'), 'unknownTool', 'Unknown tool ' + name)};
}

/** Opens any page that is not closed to page commands. A page with tools of its own answers with its summary once it is up. */
async function goTo(input: Record<string, unknown>, signal: AbortSignal): Promise<AssistantToolResult & {change: boolean}> {
    const id = goPages.find(row => row === input.page),
        text = t('assistant.site.goPage');
    if (!id) return {change: false, ...refused(text, 'unknownPage', 'page must be one of ' + goPages.join(', '))};
    if (workshopOmits(id))
        return {
            change: false,
            ...refused(
                text,
                'unknownPage',
                id === 'install'
                    ? 'The local workshop has no install page; site_go {page:"settings", item:"profile"} shows its game profile and Forge packages'
                    : 'This page is on the website only; the local workshop leaves it out'
            )
        };
    const item = typeof input.item === 'string' ? input.item : undefined;
    const path = id === 'library' && item ? '/models/' + item : pageRoutes.find(row => row.id === id)!.path;
    if (item && id !== 'settings' && (id !== 'library' || !pageSubRoutes.some(row => row.page === 'library' && row.pattern.test(path))))
        return {change: false, ...refused(text, 'badItem', 'item is a model id on library or a section on settings')};
    remember();
    if (location.pathname !== path && (!navigate || !(await navigate(path))))
        return {change: false, ...refused(text, 'stayed', 'The player kept the current work open; nothing changed.')};
    const scope = pageTools[id];
    const page = scope
        ? await waitFor(
              () => {
                  const here = currentPage();
                  return here?.page === scope ? here : null;
              },
              startWait,
              signal
          )
        : null;
    if (id === 'settings' && item) {
        const section = await waitFor(() => document.querySelector('main[data-ready=true] #' + CSS.escape('settings-' + item)), startWait, signal);
        if (!section)
            return {
                change: true,
                ...refused(
                    text,
                    'badItem',
                    'Settings is open but has no section ' +
                        item +
                        '; here: ' +
                        [...document.querySelectorAll('main > [id^=settings-]')].map(row => row.id.slice(9)).join(', ')
                )
            };
        section.scrollIntoView();
    }
    return {change: true, ...done({opened: true, page: id, ...(page ? {summary: await page.summary()} : {})}, text)};
}

/** The kinds of work a workshop makes, as the community lists them (the map workshop's Rundowns and levels, the behavior workshop's behaviors
 *  and modules): site_community and the community page's community_browse take the workshop, as every other site tool does. */
export const workshopWorkKinds = (workshop: SiteWorkshop) => editorProjectKinds(pathOf(workshop));

/** Published community works only: the server lists nothing withdrawn, private or unpublished. */
async function searchCommunity(input: Record<string, unknown>, signal: AbortSignal): Promise<AssistantToolResult> {
    const workshop = input.workshop,
        text = t('assistant.site.community');
    if (!isWorkshop(workshop)) return refused(text, 'unknownWorkshop', 'workshop must be one of ' + siteWorkshops.join(', '));
    // The listing's checks may report in the community page's copy, which the open page need not have loaded.
    const [{listCommunityWorks}] = await Promise.all([
        import('../../api/published-projects.ts'),
        readyLanguage(getLanguage(), allNamespacesForPage('/community'))
    ]);
    try {
        const page = await listCommunityWorks(workshopWorkKinds(workshop), textOf(input.query), signal, textOf(input.cursor));
        return done(
            {
                works: page.items.map(row => ({
                    id: row.id,
                    name: row.title,
                    kind: row.kind,
                    author: row.author ?? null,
                    ...(row.description ? {description: row.description} : {}),
                    source: 'community'
                })),
                next: page.next ?? null
            },
            text
        );
    } catch (error) {
        return refused(text, 'unreachable', errorMessage(error));
    }
}

/** The manual: what there is, or one topic, example or lesson. */
async function readManual(input: Record<string, unknown>, signal: AbortSignal): Promise<AssistantToolResult> {
    const line = t('assistant.site.manual'),
        picked = Object.entries(input).filter(([, value]) => value !== undefined);
    if (picked.length > 1) return toolRefused('BAD_ARGS', 'Give one of topic, example and lesson', line);
    try {
        const found = await (await assistantManual())(input, signal);
        return found ? toolDone(found, line) : toolRefused('NOT_FOUND', `No ${picked[0]![0]} ${String(picked[0]![1])}; site_manual {} lists the ids`, line);
    } catch (error) {
        return refused(line, 'notReady', errorMessage(error));
    }
}

/** One page of a kind of the content catalog. Without text and tags the page is only the tags with their counts, so the next call can narrow. */
async function searchContent(input: Record<string, unknown>, signal: AbortSignal): Promise<AssistantToolResult> {
    const kind = siteCatalogKinds.find(row => row === input.kind),
        text = t('assistant.site.catalog');
    if (!kind) return refused(text, 'badKind', 'kind must be one of ' + siteCatalogKinds.join(', '));
    const tags = Array.isArray(input.tags) ? input.tags.filter((tag): tag is string => typeof tag === 'string') : [],
        words = typeof input.text === 'string' ? input.text : '';
    try {
        const [{searchCatalog}, catalog] = await Promise.all([import('../../../forge/lib/catalog-entry.ts'), assistantContentCatalog(kind, signal)]);
        const page = searchCatalog(
            catalog.entries,
            {
                text: words,
                tags,
                ...(typeof input.offset === 'number' ? {offset: input.offset} : {}),
                ...(typeof input.limit === 'number' ? {limit: input.limit} : {})
            },
            catalog.tagNames,
            getLanguage()
        );
        const overview = !words.trim() && !tags.length;
        return done(
            overview
                ? {kind, total: page.total, tags: page.facets, note: 'Give text or tags to list entries.'}
                : {kind, total: page.total, items: page.items, more: page.more, tags: page.facets},
            text
        );
    } catch (error) {
        return refused(text, 'notReady', errorMessage(error));
    }
}

/** Brings the author back to the work the task started from, with what was selected there. */
export async function returnToOrigin(signal: AbortSignal, onLink: (link: AssistantLink) => void): Promise<AssistantToolResult> {
    const from = origin,
        text = t('assistant.site.back');
    if (!from) return refused(text, 'notFound', 'The task did not leave a work; nothing to go back to.');
    const original = () => {
        const link = currentLink();
        return link && !link.workshop.signal.aborted && link.workshop.workshop === from.workshop && link.workshop.documentKey() === from.key ? link : null;
    };
    if (signal.aborted || (!original() && (!navigate || !(await navigate(from.path)))))
        return refused(text, 'stayed', 'The player kept the current work open; nothing changed.');
    const link = await waitFor(original, openWait, signal);
    if (!link) return refused(text, 'notReady', 'The starting work did not open.');
    const current = () => !signal.aborted && origin === from && original()?.workshop === link.workshop;
    const changed = () => refused(text, 'stayed', 'The open work changed while returning.');
    if (!current()) return changed();
    onLink(link);
    if (!current()) return changed();
    if (from.mark !== undefined && link.workshop.restore && !(await link.workshop.restore(from.mark))) return changed();
    if (!current()) return changed();
    const summary = await link.workshop.summary();
    if (!current()) return changed();
    setOrigin(null);
    return done({returned: true, work: {id: from.key}, summary}, text);
}

/** The first lines of a summary when no work is open. */
export function siteSummary(): string {
    const page = pageOfPath(location.pathname)?.id ?? 'unknown';
    return `[Open page]\n${page} (no work is open here)\n\n[Request]`;
}
