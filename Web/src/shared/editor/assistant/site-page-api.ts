import {commandOfTool, toolName} from '../../../forge/assistant/assistant-tools.ts';
import type {AssistantManifest} from '../../../forge/assistant/assistant-manifests.ts';
import {pageOfPath} from '../../../forge/page-routes.ts';
import {sha256Bytes} from '../../../forge/lib/hash.ts';
import {boundedResult, commandLimits, mountPageApi, readJson, type CommandError, type CommandResult} from '../../../forge/lib/page-commands.ts';
import {currentScope, dispatchCall, scopeSummary} from './assistant-dispatch.ts';
import {currentLink, currentPage, type AssistantLink} from './assistant-host.ts';
import {problemRow, type AssistantToolResult} from './assistant-workshop.ts';
import {errorMessage, isRecord} from '../../../forge/json.ts';
import {pageApiGuide} from './page-api-guide.ts';
import saveTools from '../../../forge/assistant/manifests/save-tools.generated.json';
import {inWorkshop} from '../../desktop-host.ts';
import {savingForCommand} from '../../lib/command-saves.ts';

// `window.forge` on every page of the site, for a script or the player's own AI in the browser. It runs the open workshop's registry or the open
// page's tools through one dispatch, on the work or page that is open. It sends nothing anywhere by itself: site_publish and
// site_geomorph only open the window where the author confirms. Deleting a work goes to the recycle bin and answers CONFIRM_REQUIRED; there is no
// account, credential or security action, because the registry has none.

const usage = {
    help: "forge.help() — this description, the list of every tool open here (the open work's or page's, and the site's) as name and one-line summary, the open workshop's commands the tool list leaves out (moreCommands; forge.run and forge.batch take them too), the limits, and guide: how to build a level with these tools and where each kind of need is found. forge.help(\"<tool name>\") — that one tool's full description and parameters (JSON Schema)",
    context: 'forge.context() — the page, the open work and its summary',
    read: 'forge.read(path, {depth, offset, limit}) — read the open work\'s file as stored (or what the page shows) as JSON by path; arrays page by offset/limit. The paths tool descriptions name ("read catalog/behaviors", "level/rooms") belong to the workshop\'s read tool: forge.run("map_read", {path})',
    run: 'forge.run(command, args) — one tool or command, e.g. forge.run("model_movePart", {...}) or forge.run("site_go", {page:"library"}); an edit is its own undo step and the call returns once the work is saved on this computer (a save that failed returns ok:false). It runs the listed tools and every command help() lists under moreCommands. A command returns {ok, value, warnings} with its own result as value; an edit with no result of its own returns what it stored, value {changed: [{path, value} or {path, removed}]} with paths as forge.read takes them; a refusal returns {ok:false, error} with the impact a confirm needs',
    batch: "forge.batch([{command, args}]) — edits on one draft of the open work, named as in forge.run: all succeed and commit as one undo step (value lists each step's result), or nothing changes and error.index names the failed step",
    check: 'forge.check() — the problems of the open work, as the editor lists them: {blocking: <number of blockers>, problems: [{id, severity, message, where, object, field, fix}]}, object being the id of the object at fault (null: the whole work) and fix the tools that settle it with the arguments already known; `waiting` lists checks still reading their data (not counted as blocking)',
    undo: 'forge.undo() / forge.redo() — one step of the editor history',
    export: 'forge.export() — the open work as JSON text with its sha256 (nothing is downloaded or sent)',
    open: "forge.open({page, item}) / forge.open({workshop, work}) — go to a page, or open one of the player's works",
    createWork: 'forge.createWork({workshop, start, name}) — start a new work from a starting point (call without start for the list)'
} as const;

/** The list's one-line summary of a tool: its first sentence; help(name) has the whole description. */
const firstSentence = (text: string): string => /^.*?[.。](?=\s|$)/s.exec(text.trim())?.[0] ?? text.trim();
const ok = <T>(value: T): CommandResult<T> => ({ok: true, value, warnings: []});
const fail = (code: CommandError['code'], message: string, path?: string): CommandResult<never> => ({
    ok: false,
    error: {code, message, ...(path ? {path} : {})}
});
const noWork = () => fail('NO_DOCUMENT', 'No work is open here; use forge.open or forge.createWork');
const parse = (text: string): unknown => {
    try {
        return JSON.parse(text);
    } catch {
        return text;
    }
};
/** A tool result in the page API's shape: a command's own result and warnings, a read's value, or the error with its impact. */
function fromTool(result: AssistantToolResult): CommandResult<unknown> {
    if (result.command) return {ok: true, value: result.command.value, warnings: [...result.command.warnings]};
    const value = parse(result.content) as {error?: Partial<CommandError>};
    if (!result.isError) return ok(value);
    const error = value && typeof value === 'object' && value.error ? value.error : {message: typeof value === 'string' ? value : result.content};
    return {
        ok: false,
        error: {
            code: (error.code as CommandError['code']) ?? 'FAILED',
            message: error.message ?? 'The call was refused',
            ...(error.path ? {path: error.path} : {}),
            ...(error.impact ? {impact: error.impact} : {}),
            ...(error.problems ? {problems: error.problems} : {})
        }
    };
}
/** The undo group of one call: its own step in the editor history. Counted, never drawn from `crypto.randomUUID`, so a script's call takes no id the work would.
 *  Only lives in this page's memory (the history is not stored). */
let calls = 0;
const group = () => 'forge-' + ++calls;
/** A script's edit is done once the open work is stored on this computer: the editor saves on its own a moment later, so the call waits
 *  for that save and answers with its outcome. A save that did not land is a failure, even though the edit is in the editor. */
async function persisted<T>(link: AssistantLink | null, result: CommandResult<T>): Promise<CommandResult<T>> {
    if (!result.ok || !link?.workshop.documentKey()) return result;
    const state = await link.shell.persist();
    if (state.status === 'saved') return result;
    return fail(
        'FAILED',
        `The edit is in the editor but was not saved on this computer (${state.status}${state.message ? ': ' + state.message : ''}); the editor's save state says why. Retry the save there before leaving the page`
    );
}
const saves: ReadonlySet<string> = new Set(saveTools);
const run = async (name: string, input: unknown): Promise<CommandResult<unknown>> => {
    if (!isRecord(input)) return fail('BAD_ARGS', 'args must be an object', 'args');
    if (!saves.has(name)) return runTool(name, input);
    const {path, ...args} = input;
    if (path !== undefined && !inWorkshop()) return fail('BAD_ARGS', 'path works in the local map workshop only; here the browser downloads the file', 'path');
    if (path !== undefined && (typeof path !== 'string' || !/^[a-z]:[\\/]/i.test(path)))
        return fail('BAD_ARGS', 'path must be a full path such as C:/Exports/level.zip', 'path');
    const {result, saved} = await savingForCommand(path, () => runTool(name, args));
    return result.ok && saved.length && isRecord(result.value) ? {...result, value: {...result.value, saved}} : result;
};
const runTool = async (name: string, input: Record<string, unknown>): Promise<CommandResult<unknown>> => {
    const link = currentLink(),
        result = await dispatchCall(name, input, {
            link,
            group: group(),
            signal: new AbortController().signal,
            onLink: () => {},
            quiet: true
        });
    // Site tools move between pages and page tools act on pages that have no work: only an edit of the open work is saved here.
    return result.change && !name.startsWith('site_') ? persisted(link, fromTool(result)) : fromTool(result);
};
const call = async <T>(body: () => Promise<CommandResult<T>> | CommandResult<T>, bounded = true): Promise<CommandResult<T>> => {
    try {
        const result = await body();
        return bounded ? boundedResult(result) : result;
    } catch (error) {
        return fail('FAILED', errorMessage(error));
    }
};
const record = (value: unknown): Record<string, unknown> => (isRecord(value) ? value : {});
const work = () => {
    const link = currentLink();
    return link?.workshop.documentKey() ? link : null;
};

/** Puts `window.forge` on the page for as long as the site is up. */
export function mountSitePageApi(): () => void {
    return mountPageApi({
        help: (name: unknown = undefined) =>
            call<unknown>(async () => {
                if (name !== undefined && typeof name !== 'string') return fail('BAD_ARGS', 'help(name?:string)', 'args.name');
                // Only the open workshop's manifest is fetched; the server holds them all.
                const scope = currentScope(),
                    manifest = (await import(`../../../forge/assistant/manifests/${scope}.generated.json`)).default as AssistantManifest;
                const tools = manifest.tools,
                    offered = new Set(tools.map(tool => tool.name));
                // The open workshop's commands the tool list leaves out: forge.run and forge.batch take them all the same.
                const registry = await work()?.workshop.registry?.();
                const more = (registry?.help().commands ?? []).filter(command => !offered.has(toolName(command.id)));
                if (name !== undefined) {
                    const wanted = toolName(name),
                        tool = tools.find(row => row.name === wanted),
                        command = more.find(row => toolName(row.id) === wanted);
                    if (tool) return ok({name: tool.name, summary: tool.description, params: tool.input_schema});
                    if (command) return ok({name: wanted, summary: command.summary, params: command.params, example: command.example, moreCommands: true});
                    return fail('NOT_FOUND', 'No tool ' + name + ' is open here; forge.help() lists them', 'args.name');
                }
                return ok({
                    usage,
                    guide: pageApiGuide,
                    scope,
                    tools: tools.map(tool => ({name: tool.name, summary: firstSentence(tool.description)})),
                    ...(more.length ? {moreCommands: more.map(command => ({name: toolName(command.id), summary: firstSentence(command.summary)}))} : {}),
                    limits: commandLimits
                });
            }),
        context: () =>
            call(async () => {
                const link = work(),
                    page = currentPage();
                return ok({
                    page: pageOfPath(location.pathname)?.id ?? null,
                    scope: currentScope(),
                    work: link ? {workshop: link.workshop.workshop, id: link.workshop.documentKey(), name: link.workshop.title()} : null,
                    // A summary is framed as "[Open work]" … "[Request]"; a script reads the summary alone.
                    summary: (await scopeSummary(link)).replace(/^\[Open [a-z ]+\]\n/, '').replace(/\n\n\[Request\]$/, ''),
                    ...(page && !link ? {pageTools: page.page} : {})
                });
            }),
        read: (path: unknown = '', options: unknown = {}) =>
            call(() => {
                if (typeof path !== 'string') return fail('BAD_ARGS', 'read(path:string, {depth,offset,limit})', 'args.path');
                const link = work(),
                    page = currentPage();
                if (!link && !page) return noWork();
                return readJson(link ? link.shell.document() : page!.data(), path, record(options) as {depth?: number; offset?: number; limit?: number});
            }),
        run: (command: unknown, args: unknown = {}) =>
            call(
                () => (typeof command === 'string' ? run(toolName(command), args) : fail('BAD_ARGS', 'run(command:string, args)', 'args.command')),
                // A picture's size is bounded by its pixels, not by the limit on JSON results.
                command !== 'view_capture'
            ),
        batch: (steps: unknown) =>
            call(async () => {
                const link = work();
                if (!link) return noWork();
                if (!link.workshop.batch) return fail('BAD_REQUEST', 'This workshop takes its edits one at a time here; use forge.run');
                // A step names its command as forge.run and help() do (`room_movePart`) or by its registry id (`room.movePart`).
                const named = Array.isArray(steps)
                    ? steps.map(step => (isRecord(step) && typeof step.command === 'string' ? {...step, command: commandOfTool(step.command)} : step))
                    : steps;
                return persisted(link, await link.workshop.batch(named, group()));
            }),
        check: () =>
            call(() => {
                const link = work();
                if (!link) return noWork();
                // A check still reading its data is waiting, not a blocker: it is listed apart and not counted.
                const rows = link.shell.problems(),
                    waiting = rows.filter(row => row.readState === 'loading').map(row => row.message);
                const problems = rows.filter(row => row.readState !== 'loading').map(row => problemRow(row, link.workshop.remedies?.(row)));
                return ok({blocking: problems.filter(row => row.severity === 'blocker').length, problems, ...(waiting.length ? {waiting} : {})});
            }),
        undo: () => call(() => step('undo')),
        redo: () => call(() => step('redo')),
        export: () =>
            call(async () => {
                const link = work();
                if (!link) return noWork();
                const text = link.workshop.exportText?.() ?? JSON.stringify(link.shell.document()),
                    bytes = new TextEncoder().encode(text);
                return ok({name: link.workshop.title(), bytes: bytes.length, sha256: await sha256Bytes(bytes), text});
            }, false),
        open: (target: unknown = {}) =>
            call(() => {
                const value = record(target);
                return typeof value.workshop === 'string' ? run('site_open', value) : run('site_go', value);
            }),
        createWork: (options: unknown = {}) => call(() => run('site_create', record(options)))
    });
}
async function step(direction: 'undo' | 'redo'): Promise<CommandResult<{changed: boolean}>> {
    const link = work();
    if (!link) return noWork();
    const before = link.shell.document();
    link.shell[direction]();
    const changed = link.shell.document() !== before;
    return changed ? persisted(link, ok({changed})) : ok({changed});
}
