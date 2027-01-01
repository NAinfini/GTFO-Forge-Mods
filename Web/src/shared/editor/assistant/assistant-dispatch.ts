import {pageAssistantTools} from '../../../forge/assistant/page-assistant-tools.ts';
import readTools from '../../../forge/assistant/manifests/read-tools.generated.json';
import type {CommandScope} from '../../../forge/api-contract.ts';
import {currentLink, currentPage, type AssistantLink} from './assistant-host.ts';
import {opened, runSiteTool, siteSummary} from './assistant-site.ts';
import {runViewTool} from './assistant-view.ts';
import {toolArgsRefused, type AssistantToolResult} from './assistant-workshop.ts';
import {storedChanges} from '../../../forge/lib/page-commands.ts';

// The one way a tool call runs: the page's `window.forge` comes here.
// A site tool moves through the site; a workshop tool runs on the open work (through that workshop's command registry); a page tool runs on the
// page that offers it. Nothing here knows a workshop or a page by name.

const reads: ReadonlySet<string> = new Set(readTools);
const pageTools = new Map(pageAssistantTools.flatMap(spec => [...spec.reads, ...(spec.actions ?? [])].map(tool => [tool.name, tool] as const)));

export type DispatchResult = AssistantToolResult & {change: boolean; noWork?: true};
/** What the caller reads when it called a workshop or page tool with nothing here to take it. */
export const noWorkNote =
    'No work is open here, so this call was not run. Open one with site_open or site_create first; its tools are offered from the next round.';

/** Which manifest a call uses: the open work's workshop, else the page with tools of its own, else the site's. */
export function currentScope(link: AssistantLink | null = currentLink()): CommandScope {
    if (link?.workshop.documentKey()) return link.workshop.workshop;
    return currentPage()?.page ?? 'site';
}
/** The open work's summary, the page's, or which page is open. */
export async function scopeSummary(link: AssistantLink | null): Promise<string> {
    if (link?.workshop.documentKey()) return link.workshop.summary();
    const page = currentPage();
    return page ? page.summary() : siteSummary();
}

/** An edit command that answers nothing answers what it stored: the places of the work it changed with their stored values
 *  (`storedChanges`), so the caller reads the result back without a second call. A command with an answer of its own keeps it. */
function withStored(ran: AssistantToolResult, before: unknown, after: unknown): AssistantToolResult {
    if (ran.isError || !ran.command || ran.command.value !== null) return ran;
    const command = {...ran.command, value: storedChanges(before, after)};
    return {...ran, command, content: JSON.stringify({ok: true, ...command})};
}

/** Runs one call. `link` is the work the caller edits (null: none); `onLink` hands over the work a site tool opened. Never throws. */
export async function dispatchCall(
    name: string,
    input: Record<string, unknown>,
    {
        link,
        group,
        signal,
        onLink,
        quiet
    }: {link: AssistantLink | null; group: string; signal: AbortSignal; onLink: (link: AssistantLink) => void; quiet?: boolean}
): Promise<DispatchResult> {
    if (name.startsWith('site_')) return runSiteTool(name, input, signal, onLink);
    if (name.startsWith('view_')) {
        const view = link?.workshop.documentKey() ? link.workshop.view : currentPage()?.view;
        return {change: false, ...(await runViewTool(name, input, view))};
    }
    const change = !reads.has(name);
    if (link?.workshop.documentKey()) {
        const before = change ? link.shell.document() : undefined,
            ran = await link.workshop.run({name, input}, group, quiet);
        return {change, ...(change ? withStored(ran, before, link.shell.document()) : ran)};
    }
    const page = currentPage();
    if (page) {
        const declared = pageTools.get(name),
            refused = declared ? toolArgsRefused(declared, input, '') : null;
        if (refused) return {change: false, ...refused};
        // A page tool that starts a work (the library's 'use in a model') hands the turn that work, as site_create does.
        const ran = await page.run({name, input}, signal);
        if (ran.opens && !ran.isError) {
            const link = await opened(ran.opens, signal);
            if (link) onLink(link);
        }
        return {change, ...ran};
    }
    return {change: false, noWork: true, isError: true, content: noWorkNote, step: {ok: false, text: ''}};
}
