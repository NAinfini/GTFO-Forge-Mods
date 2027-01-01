import {t} from '../../i18n/i18n.ts';
import {errorMessage} from '../../../forge/json.ts';
import {recentErrors} from '../../lib/recent-errors.ts';
import type {PackIdentityInput} from '../export-run.ts';
import {currentLink, currentPage, waitFor, type AssistantLink, type AssistantStarter, type StartChoice} from './assistant-host.ts';
import {textOf, toolDone, toolFailed, toolRefused, type AssistantToolResult} from './assistant-workshop.ts';
import type {SiteWorkshop} from '../../../forge/assistant/site-assistant-tools.ts';

// The library commands of the site's works lists: one family for all six kinds of works (Rundowns, rooms, enemies, equipment, behaviors, models).
// Each one runs the function the work card or the list page runs (`AssistantStarter`, filled by `WorksHome`), never its own copy. Sending anything off this
// computer is only started here: publishing opens the work's export window on the community step, and the geomorph import opens its window;
// the author reads the terms and confirms there.

/** What `runSiteTool` hands over: the workshop the call is about and the steps every site tool shares. */
export interface LibraryHost {
    workshop: SiteWorkshop;
    label: string;
    signal: AbortSignal;
    /** The page of the workshop's own list, going there when it is not open; or the refusal. `top`: its own, not a page one level inside it. */
    start(text: string, top?: boolean): Promise<AssistantStarter | AssistantToolResult>;
    /** A listed work and the page that lists it (going there when needed); or the refusal. */
    locate(id: unknown, text: string): Promise<{work: StartChoice; start: AssistantStarter} | AssistantToolResult>;
    /** What the workshop lists, read without moving the page. */
    works(): Promise<readonly StartChoice[]>;
    /** Opens a listed work for editing as site_open does. */
    open(id: string): Promise<AssistantToolResult>;
    /** Moves the page to an address through the router; false when the author stayed. */
    go(path: string): Promise<boolean>;
    /** The address of the workshop's start page. */
    path: string;
}
const isRefusal = (value: object): value is AssistantToolResult => 'isError' in value;

const poll = async <T>(read: () => T | Promise<T>, done: (value: T) => boolean, signal: AbortSignal, tries: number, ms: number): Promise<T> => {
    let value = await read();
    for (let at = 0; !done(value) && at < tries && !signal.aborted; at++) {
        await new Promise(resolve => setTimeout(resolve, ms));
        value = await read();
    }
    return value;
};
/** The page's callback may not be ready the moment it arrives (its list is still reading): ask again for about two seconds. */
const ready = <T>(read: () => T | null, signal: AbortSignal) => poll(read, value => value !== null, signal, 20, 100);
const added = async (host: LibraryHost, before: ReadonlySet<string>) => (await host.works()).filter(row => !before.has(row.id));

/** Listens to the errors the page shows its reader from now on: the reason of an action that only answers with a notice. */
const noticesFrom = () => {
    const before = new Set(recentErrors());
    return () =>
        recentErrors()
            .filter(row => !before.has(row))
            .map(row => row.message)
            .join('\n');
};

const unsupported = (text: string, what: string) => toolRefused('UNAVAILABLE', what, text, t('assistant.site.unsupported'));
const bytesOf = (base64: string): Uint8Array<ArrayBuffer> | null => {
    try {
        return Uint8Array.from(atob(base64.replace(/\s+/g, '')), char => char.charCodeAt(0));
    } catch {
        return null;
    }
};

/** Runs one library tool for `host.workshop`. Never throws. */
export async function runLibraryTool(name: string, input: Record<string, unknown>, host: LibraryHost): Promise<AssistantToolResult & {change: boolean}> {
    const {label, signal} = host;
    const out = (result: AssistantToolResult, change = false) => ({change, ...result});
    if (name === 'site_delete') {
        const text = t('assistant.site.delete', {workshop: label});
        const found = await host.locate(input.work, text);
        if (isRefusal(found)) return out(found);
        const removal = await ready(() => found.start.removal?.(found.work.id) ?? null, signal);
        if (!removal) return out(unsupported(text, 'This workshop cannot delete that work from its list.'));
        let impact;
        try {
            impact = (await removal.impact()).map(row => ({code: row.code, text: row.text || t('site.worksDeleteUnreadable')}));
        } catch (error) {
            return out(toolRefused('FAILED', errorMessage(error), text, errorMessage(error)));
        }
        // The card's delete item asks for exactly these before it deletes; so does the command, and only the player's yes lifts it.
        const given: unknown[] = Array.isArray(input.confirm) ? input.confirm : [];
        const confirmed = given.length === impact.length && impact.every((row, index) => row.code === given[index]);
        if (impact.length && !confirmed)
            return out(
                toolFailed(
                    text,
                    {
                        error: {
                            code: 'CONFIRM_REQUIRED',
                            message: 'This delete has side effects; tell the player, and repeat it with confirm set to the impact codes only after they agreed',
                            path: 'confirm',
                            impact
                        }
                    },
                    t('assistant.site.needsConfirm')
                )
            );
        try {
            if (!(await removal.run())) return out(toolRefused('FAILED', 'The work was not deleted; a notice on the page says why.', text), true);
        } catch (error) {
            return out(toolRefused('FAILED', errorMessage(error), text, errorMessage(error)), true);
        }
        return out(
            toolDone(
                {deleted: true, workshop: host.workshop, work: found.work.id, name: found.work.name, recycleBin: true},
                t('assistant.site.deleted', {name: found.work.name})
            ),
            true
        );
    }
    if (name === 'site_duplicate') {
        const text = t('assistant.site.duplicate', {workshop: label});
        const found = await host.locate(input.work, text);
        if (isRefusal(found)) return out(found);
        const before = new Set((await host.works()).map(row => row.id)),
            notices = noticesFrom();
        let made: boolean;
        try {
            made = await poll(
                async () => (await found.start.duplicate?.(found.work.id)) ?? false,
                value => value,
                signal,
                20,
                100
            );
        } catch (error) {
            return out(toolRefused('FAILED', errorMessage(error), text, errorMessage(error)));
        }
        if (!made) return out(unsupported(text, 'This workshop has no copy for its works.'));
        const copies = await poll(
            () => added(host, before),
            rows => rows.length > 0 || !!notices(),
            signal,
            30,
            100
        );
        if (!copies.length) return out(toolRefused('FAILED', notices() || 'No copy appeared.', text), true);
        return out(
            toolDone(
                {duplicated: true, workshop: host.workshop, from: found.work.id, copy: copies[0]},
                t('assistant.site.duplicated', {name: copies[0]!.name})
            ),
            true
        );
    }
    if (name === 'site_import') {
        const text = t('assistant.site.import', {workshop: label});
        const bytes = bytesOf(textOf(input.file));
        if (!bytes?.length) return out(toolRefused('BAD_ARGS', 'file must be the content of the file as base64 text', text, t('assistant.site.badFile')));
        const start = await host.start(text, true);
        if (isRefusal(start)) return out(start);
        const before = new Set((await host.works()).map(row => row.id));
        const notices = noticesFrom();
        const file = new File([bytes], textOf(input.name).trim() || 'import.forge');
        if (!(await ready(() => (start.importFile?.(file) ? true : null), signal))) return out(unsupported(text, 'This workshop takes no file here.'));
        // The restore may ask the player a question (a different version of a work already there), so it is given time.
        const imported = await poll(
            () => added(host, before),
            rows => rows.length > 0 || !!notices(),
            signal,
            100,
            300
        );
        if (!imported.length)
            return out(
                toolRefused(
                    'FAILED',
                    notices() || 'No work was added: the work is already there, or the player has not answered the question on the page yet.',
                    text
                ),
                true
            );
        return out(
            toolDone({imported: imported, workshop: host.workshop}, t('assistant.site.imported', {names: imported.map(row => row.name).join(', ')})),
            true
        );
    }
    if (name === 'site_restore') {
        const text = t('assistant.site.restore', {workshop: label});
        const start = await host.start(text, true);
        if (isRefusal(start)) return out(start);
        const bin = await ready(() => start.trash?.() ?? null, signal);
        if (!bin) return out(unsupported(text, 'This workshop has no recycle bin here.'));
        try {
            const rows = await bin.source.listTrash();
            const trash = textOf(input.trash);
            if (!trash)
                return out(
                    toolDone(
                        {
                            workshop: host.workshop,
                            trash: rows.map(row => ({trash: row.trashId, name: row.name, deletedAt: new Date(row.deletedAt).toISOString()}))
                        },
                        t('assistant.site.trash', {workshop: label})
                    )
                );
            const row = rows.find(item => item.trashId === trash);
            if (!row)
                return out(toolRefused('NOT_FOUND', 'No such item in the recycle bin; copy a trash id from the list.', text, t('assistant.site.notFound')));
            const id = String(await bin.source.restoreTrash(row.trashId));
            bin.restored(id);
            return out(toolDone({restored: true, workshop: host.workshop, work: id, name: row.name}, t('assistant.site.restored', {name: row.name})), true);
        } catch (error) {
            return out(toolRefused('FAILED', errorMessage(error), text, errorMessage(error)));
        }
    }
    if (name === 'site_fromCommunity') {
        const text = t('assistant.site.fromCommunity', {workshop: label});
        const id = textOf(input.community).trim();
        if (!/^[0-9a-f-]{36}$/.test(id)) return out(toolRefused('BAD_ARGS', 'community must be the id of a published work', text, t('assistant.site.badItem')));
        // The workshop's page takes `?share=<id>` and makes the player's own copy, as choosing it on the page's community tab does.
        if (!(await host.go(`${host.path}?share=${encodeURIComponent(id)}`)))
            return out(toolRefused('FAILED', 'The player kept the current work open; nothing changed.', text, t('assistant.site.stayed')));
        const link = await waitFor<AssistantLink>(
            () => {
                const open = currentLink();
                return open?.workshop.workshop === host.workshop && open.workshop.documentKey() ? open : null;
            },
            20000,
            signal
        );
        if (!link)
            return out(
                toolRefused(
                    'FAILED',
                    'No copy opened: the work is not of this workshop or was withdrawn (a notice on the page says so), or the page waits for the player to confirm adding it (a Rundown does).',
                    text
                ),
                true
            );
        return out(
            toolDone(
                {imported: true, workshop: host.workshop, work: {id: link.workshop.documentKey(), name: link.workshop.title()}},
                t('assistant.site.fromCommunityDone', {name: link.workshop.title()})
            ),
            true
        );
    }
    if (name === 'site_publish' || name === 'site_package') {
        const publish = name === 'site_publish';
        const text = t(publish ? 'assistant.site.publish' : 'assistant.site.package', {workshop: label});
        // The work opens as site_open opens it (a map level is `<Rundown id>/<level id>`), and its export window is the one the player would open.
        const id = textOf(input.work);
        if (!id) return out(toolRefused('BAD_ARGS', 'work must be the id of one of the works in the list', text, t('assistant.site.notFound')));
        const opened = await host.open(id);
        if (opened.isError) return out(opened, true);
        const link = currentLink();
        if (!link || link.workshop.workshop !== host.workshop)
            return out(
                toolRefused(
                    'FAILED',
                    host.workshop === 'map' ? 'Name one level of the Rundown: work is <Rundown id>/<level id>.' : 'The work did not open.',
                    text,
                    t('assistant.site.notReady')
                ),
                true
            );
        const title = link.workshop.title();
        if (publish) {
            if (!link.shell.exports.has('community')) return out(unsupported(text, 'The export window of this work has no community step.'), true);
            link.shell.exports.open('community');
            return out(
                toolDone(
                    {started: true, workshop: host.workshop, work: id, awaiting: 'the player confirms in the window that opened'},
                    t('assistant.site.published', {name: title})
                ),
                true
            );
        }
        if (host.workshop === 'map') {
            // The map exports through its own tools: the same export_package the editor offers, as a package to pass on.
            const scope = textOf(input.scope);
            const ran = await link.workshop.run(
                {name: 'export_package', input: {mode: 'package', ...(scope ? {scope} : {})}},
                'library-' + crypto.randomUUID(),
                true
            );
            return out(ran, true);
        }
        if (!link.shell.exports.has('pack'))
            return out(unsupported(text, 'This kind of work has no content package: it goes into a level or a backup file instead.'), true);
        const identity: PackIdentityInput = {};
        for (const field of ['team', 'name', 'displayName', 'description', 'entry', 'version'] as const) {
            const value = textOf(input[field]).trim();
            if (value) identity[field] = value;
        }
        const result = await link.shell.exports.run('pack', signal, identity);
        if (!result.ok) return out(toolRefused(result.code, result.message, text, result.message), true);
        const {files, dependencies} = result.receipt;
        return out(toolDone({exported: true, workshop: host.workshop, work: id, files, dependencies}, t('assistant.site.packaged', {name: title})), true);
    }
    return out(toolRefused('UNKNOWN_COMMAND', 'Unknown tool ' + name, t('assistant.site.unknown'), t('assistant.site.unknownTool')));
}

/** site_geomorph: opens the geomorph import window on the community page. The player picks the file and agrees to the rights and terms there; nothing
 *  is uploaded until they do, and nothing here can agree for them. */
export async function startGeomorphImport(go: (path: string) => Promise<boolean>, signal: AbortSignal): Promise<AssistantToolResult & {change: boolean}> {
    const text = t('assistant.site.geomorph');
    if (!(await go('/community')))
        return {change: false, ...toolRefused('FAILED', 'The player kept the current work open; nothing changed.', text, t('assistant.site.stayed'))};
    const page = await waitFor(() => (currentPage()?.page === 'community' ? currentPage() : null), 10000, signal);
    if (!page) return {change: true, ...toolRefused('FAILED', 'The community page did not open.', text, t('assistant.site.notReady'))};
    const ran = await page.run({name: 'community_geomorph', input: {}}, signal);
    return {change: true, ...ran};
}
