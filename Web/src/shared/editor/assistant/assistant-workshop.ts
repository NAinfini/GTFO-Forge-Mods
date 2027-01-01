import type {CommandScope} from '../../../forge/api-contract.ts';
import {commandOfTool, toolName, type AssistantReadTool, type AssistantToolSpec} from '../../../forge/assistant/assistant-tools.ts';
import {errorMessage, isRecord} from '../../../forge/json.ts';
import {t} from '../../i18n/i18n.ts';
import type {EditorProblem} from '../problems.tsx';
import type {AssistantView} from './assistant-view.ts';
import {argsProblem, singleCallError, type CommandError, type CommandResult} from '../../../forge/lib/page-commands.ts';

/** One step of a page-command call: its result line. */
export interface AssistantStep {
    /** One short line in the player's language: what the tool call did, or tried to do. */
    text: string;
    ok: boolean;
    /** Selects and frames the object the step changed; kept while the work is open. */
    locate?: () => void;
}
/** A step that did not happen, worded the same way in every workshop. `reason` is the editor's own sentence for why the work refused it
 *  (the original error of the commit, in the author's language); the model gets the same error in the tool result. */
export const failedStep = (step: string, reason?: string): AssistantStep => ({
    ok: false,
    text: t(reason ? 'assistant.stepFailedWhy' : 'assistant.stepFailed', {step, reason: reason ?? ''})
});
export interface AssistantToolResult {
    /** What the model reads back: JSON text of the result, or the error message and path. */
    content: string;
    isError: boolean;
    step: AssistantStep;
    /** A registry command that ran: its result and warnings (`forge.run` returns these, as `forge.batch` does for each step). */
    command?: {value: unknown; warnings: readonly string[]};
}
/** A tool call that worked: its result as JSON, and line for it. */
export const toolDone = (value: unknown, text: string): AssistantToolResult => ({
    isError: false,
    content: JSON.stringify(value ?? null),
    step: {ok: true, text}
});
/** A tool call that did not: the error the model reads (`code`, `message`), and line with the reason in the author's words. */
export const toolRefused = (code: string, message: string, text: string, reason?: string): AssistantToolResult => ({
    isError: true,
    content: JSON.stringify({error: {code, message}}),
    step: failedStep(text, reason)
});
/** A read, page or site tool's arguments checked against its declared parameters, as the registry checks a command's: the refusal
 *  (BAD_ARGS naming the argument), or null when they fit. */
export function toolArgsRefused(tool: AssistantReadTool, input: Record<string, unknown>, line: string): AssistantToolResult | null {
    const problem = argsProblem(tool.params, input, 'args');
    return problem ? toolRefused('BAD_ARGS', problem.message, line) : null;
}
/** A tool call that did not, with the whole error object the model reads (`content`) and line with the reason. */
export const toolFailed = (line: string, content: unknown, reason?: string): AssistantToolResult => ({
    isError: true,
    content: JSON.stringify(content),
    step: failedStep(line, reason)
});
/** A refused command: the registry's error as the model reads it (`code`, `message`, `path`, `impact`), and line with the author's reason. */
export const commandRefused = (line: string, error: CommandError, reason?: string): AssistantToolResult =>
    toolFailed(
        line,
        {error: {code: error.code, message: error.message, ...(error.path ? {path: error.path} : {}), ...(error.impact ? {impact: error.impact} : {})}},
        reason
    );
/** A row of a check as the model reads it: what is wrong, where, and the calls that fix it. */
export const problemRow = (problem: EditorProblem, fix: readonly ProblemRemedy[] = []) => ({
    id: problem.id,
    severity: problem.severity,
    message: problem.message,
    ...(problem.where ? {where: problem.where} : {}),
    ...(problem.field ? {object: problem.field.object, field: problem.field.field} : {}),
    ...(fix.length ? {fix} : {})
});
/** How long the open work's account at the start of a turn may grow before it is cut and points at the workshop's read tool. */
export const summaryBytes = 3000;
/** A tool argument that should be a string, or '' (the model may send anything). */
export const textOf = (value: unknown) => (typeof value === 'string' ? value : '');
/** A tool argument or command result that should be an object, or an empty one. */
export const recordOf = (value: unknown): Record<string, unknown> => (isRecord(value) ? value : {});
/** Two frames for the viewport to draw the change, then a short pause (`pause` ms) so each step can be seen before the next one starts. */
export const afterStepFrames = (signal: AbortSignal, pause = 250) =>
    new Promise<void>(resolve => {
        let done = false;
        const finish = () => {
            if (!done) {
                done = true;
                resolve();
            }
        };
        requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(finish, pause)));
        setTimeout(finish, 500 + pause);
        signal.addEventListener('abort', finish, {once: true});
    });
/** `prepare` of a workshop whose fields commit on blur: a value half typed outside the commands is the author's, so it is committed first. */
export async function commitTypedInput(): Promise<boolean> {
    const active = globalThis.document.activeElement;
    if (active instanceof HTMLElement && active !== globalThis.document.body && !active.closest('[data-panel="assistant"]')) active.blur();
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    return true;
}
/** One call that settles (or is the way to settle) a problem: arguments left out are the caller's to choose. */
export interface ProblemRemedy {
    tool: string;
    args?: Record<string, unknown>;
}
export interface AssistantWorkshop {
    workshop: CommandScope;
    /** The work (and level) the tools edit; null when nothing is open to edit. A change in the middle of a turn means the author left it: its tools stop running. */
    documentKey(): string | null;
    /** The name of the open work as the author sees it. */
    title(): string;
    /** Aborts when the editor is left for good. */
    signal: AbortSignal;
    /** Settles anything the author has half done (an open field draft) before the assistant starts to edit; false = the author kept editing, do not start. */
    prepare(): Promise<boolean>;
    /** A short account of the open work and the selection, ids included. It starts the first message of every turn. */
    summary(): Promise<string>;
    /** Where the author is in the work (what is selected), as plain data: the editor that opens when they come back is a new one, so the
     *  place is handed to its `restore`, never to the editor that was left. */
    mark?(): unknown;
    restore?(mark: unknown): Promise<boolean>;
    /** A quiet page call skips the step line. A workshop can still reveal a committed edit. */
    run(call: {name: string; input: Record<string, unknown>}, group: string, quiet?: boolean): Promise<AssistantToolResult>;
    /** Registry commands (`{command,args}`, ids such as `model.movePart`) on one draft: all of them as one undo step, or none (forge.batch). */
    batch?(steps: unknown, group: string): Promise<CommandResult<unknown[]>>;
    /** Downloads the open work as a backup file on this computer (the export dialog's backup): nothing is sent anywhere.
     *  Resolves to the name of what the file holds when that is not the open work's own title (a Rundown backs up whole). */
    backup?(): Promise<string | void>;
    /** The viewport of the open work, for the view tools (view_capture, view_focus, view_set). */
    view?: AssistantView;
    /** Tools that settle a problem of forge.check, with the arguments already known; every tool named must exist. */
    remedies?(problem: EditorProblem): readonly ProblemRemedy[];
    /** The open work as its file holds it (forge.export), when that is not the editor's document as JSON: a Rundown keeps its rooms by reference. */
    exportText?(): string;
    /** The workshop's whole command registry (its `AssistantToolSpec.registry`): forge.help lists the commands its tool list leaves out too. */
    registry: AssistantToolSpec['registry'];
}

/** One registry command as a workshop ran it; `reason` is the editor's own sentence for a refusal (in the author's words), when it has one. */
export type WorkshopCommandResult =
    | {ok: true; value: unknown; warnings?: readonly string[]; locate?: () => void}
    | {ok: false; error: CommandError; reason?: string};
type ToolInput = Record<string, unknown>;
/** What a workshop supplies to `workshopRun`: the shared part dispatches the call, runs the command, words the refusal and shows the change. */
export interface WorkshopTools {
    /** The workshop's declaration: `commands` are the registry commands the model may call (a quiet call, forge.run, may call any);
     *  `reads` and `actions` declare the parameters of the tools in `reads` below, which are checked before they run. */
    spec: Pick<AssistantToolSpec, 'commands' | 'reads' | 'actions' | 'hide'>;
    documentKey?(): string | null;
    /** The read-only and page tools the workshop answers itself, by tool name. */
    reads: Readonly<Record<string, (input: ToolInput) => AssistantToolResult | Promise<AssistantToolResult>>>;
    /** The step line of a call, in the author's words, worded with the work as it was before the call. */
    line(name: string, input: ToolInput): string | Promise<string>;
    /** The step line of a tool the workshop does not have. */
    unknown(): string;
    /** Runs one command on the open work as an edit of `group`. */
    command(id: string, input: ToolInput, group: string): Promise<WorkshopCommandResult>;
    /** Selects and frames what the command changed and waits for the view to draw it; returns how the step brings it back into view,
     *  or null when there is nothing to show. A failure here does not undo the step. */
    show?(id: string, input: ToolInput, value: unknown): Promise<(() => void) | null>;
    /** The line and the author's sentence of a call that threw. */
    thrown(error: unknown, name: string, input: ToolInput): {line: string; reason?: string};
}
/** A read tool the workshop answers but does not declare runs with its arguments unchecked: said once per tool. */
const uncheckedReads = new Set<string>();
function unchecked(name: string) {
    if (uncheckedReads.has(name)) return;
    uncheckedReads.add(name);
    console.warn(`Assistant: the read tool ${name} is not declared in its workshop's tool list, so its arguments are not checked.`);
}
export function workshopRun(tools: WorkshopTools): AssistantWorkshop['run'] {
    const commands = new Set(tools.spec.commands.map(toolName)),
        declared = new Map([...tools.spec.reads, ...(tools.spec.actions ?? [])].map(tool => [tool.name, tool]));
    return async ({name, input}, group, quiet = false) => {
        try {
            const hidden = !quiet && tools.spec.hide?.find(key => Object.hasOwn(input, key));
            if (hidden) return toolRefused('BAD_ARGS', 'The editor supplies ' + hidden, await tools.line(name, input), t('assistant.selectionOnly'));
            const read = tools.reads[name];
            if (read) {
                const tool = declared.get(name);
                if (!tool) unchecked(name);
                const refused = tool ? toolArgsRefused(tool, input, '') : null;
                return refused ? {...refused, step: failedStep(await tools.line(name, input))} : await read(input);
            }
            // A page script (quiet) reaches the whole registry, as forge.batch does.
            if (!quiet && !commands.has(name)) return toolRefused('UNKNOWN_COMMAND', 'Unknown tool ' + name, tools.unknown());
            const documentKey = tools.documentKey?.();
            const id = commandOfTool(name),
                before = quiet ? null : await tools.line(name, input);
            if (tools.documentKey?.() !== documentKey) return toolRefused('STALE', 'The open work changed', before ?? tools.unknown());
            const result = await tools.command(id, input, group);
            if (!result.ok) return commandRefused(before ?? (await tools.line(name, input)), singleCallError(result.error), result.reason);
            // The model reads the result in the page API's shape (`{ok, value, warnings}`), the shape forge.run and forge.batch return.
            const command = {value: result.value ?? null, warnings: result.warnings ?? []},
                content = JSON.stringify({ok: true, ...command});
            if (before === null) return {isError: false, content, step: {ok: true, text: ''}, command};
            let locate: (() => void) | null = null;
            try {
                locate = result.locate ?? (await tools.show?.(id, input, command.value)) ?? null;
            } catch {
                /* the change is in the work; the view stays where it was */
            }
            const again = locate;
            return {
                isError: false,
                content,
                command,
                step: {
                    ok: true,
                    text: before,
                    ...(again
                        ? {
                              locate: () => {
                                  try {
                                      again();
                                  } catch {
                                      /* the object is gone */
                                  }
                              }
                          }
                        : {})
                }
            };
        } catch (error) {
            const {line, reason} = tools.thrown(error, name, input);
            return toolRefused('FAILED', errorMessage(error), line, reason);
        }
    };
}
