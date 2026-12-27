import type {EditorContext} from './definition.ts';
import type {CommandError, CommandHost, CommandRegistry, CommandResult, CommandStep} from '../../forge/lib/page-commands.ts';

// 一条页面命令怎么在编辑器里执行：在文档的最新样子上执行，成功就作为一笔撤销写进文档，失败什么都不改。
// 要先读资源的命令（prepare）先读完，提交时文档已经被别处改过就不提交（STALE）。模型工坊与装备工坊的界面和聊天助手都经这里。

export type PageCommandRun = {ok: true; value: unknown} | {ok: false; error: CommandError; thrown: unknown};
export interface PageRunOptions {
    merge?: string;
    group?: string;
}
/** The draft of a page command: the document, and the raw error a domain function threw (shown to the author in their language). */
interface Draft<T> {
    document: T;
    thrown?: unknown;
}
type Context<T> = Pick<EditorContext<T>, 'edit' | 'latest'>;

const staleError: CommandError = {code: 'STALE', message: 'The work changed while the command was loading; run it again'};
const stale: PageCommandRun = {ok: false, error: staleError, thrown: undefined};
const notTaken: CommandError = {code: 'FAILED', message: 'The editor did not take the change'};
const refused: PageCommandRun = {ok: false, error: notTaken, thrown: undefined};

/** Several commands on one draft of the newest version of the document, written as one edit (one undo step) only when every one succeeds;
 *  the value is the list of their results. Null when the shell turned the edit away (the assistant has the document). */
export function runPageSteps<T, Env>(
    registry: CommandRegistry<Draft<T>, Env>,
    context: Pick<EditorContext<T>, 'edit'>,
    env: Env,
    steps: readonly CommandStep[],
    options: PageRunOptions = {}
): PageCommandRun | null {
    const outcome: {run: PageCommandRun | null} = {run: null};
    const written = context.edit(current => {
        let draft: Draft<T> | undefined;
        const host: CommandHost<Draft<T>, Env> = {env: () => env, begin: () => ({draft: (draft = {document: current})}), commit: () => null};
        const result = registry.batchSync(host, steps);
        if (!result.ok) {
            outcome.run = {ok: false, error: result.error, thrown: draft?.thrown};
            return current;
        }
        outcome.run = {ok: true, value: result.value};
        return draft!.document;
    }, options);
    return written || !outcome.run ? outcome.run : refused;
}
/** Runs one command on the newest version of the document. Null when the shell turned the edit away (the assistant has the document). */
export function runPageCommand<T, Env>(
    registry: CommandRegistry<Draft<T>, Env>,
    context: Pick<EditorContext<T>, 'edit'>,
    env: Env,
    command: string,
    args: Record<string, unknown>,
    options: PageRunOptions = {}
): PageCommandRun | null {
    const run = runPageSteps(registry, context, env, [{command, args}], options);
    return run?.ok ? {ok: true, value: (run.value as unknown[])[0]} : run;
}

/** A batch (`forge.batch`): every step on one draft of the newest document, committed as one undo step only when all of them succeed. Steps that
 *  read resources first run before the commit, which is refused (STALE) when the document changed meanwhile. */
export async function runPageBatch<T, Env>(
    registry: CommandRegistry<Draft<T>, Env>,
    context: Context<T>,
    env: Env,
    steps: unknown,
    options: PageRunOptions = {}
): Promise<CommandResult<unknown[]>> {
    const before = context.latest(),
        draft: Draft<T> = {document: before};
    const host: CommandHost<Draft<T>, Env> = {
        env: () => env,
        begin: () => ({draft}),
        commit: () => {
            let changed = false;
            const written = context.edit(current => {
                changed = current !== before;
                return changed ? current : draft.document;
            }, options);
            return !written ? notTaken : changed ? staleError : null;
        }
    };
    return registry.batch(host, steps);
}

/** Any command, including one that reads resources first (`prepare`): that one runs on the document as it is now and commits only if nothing changed meanwhile. */
export async function runPageCommandAsync<T, Env>(
    registry: CommandRegistry<Draft<T>, Env>,
    context: Context<T>,
    env: Env,
    command: string,
    args: Record<string, unknown>,
    options: PageRunOptions = {}
): Promise<PageCommandRun | null> {
    if (!registry.commands.get(command)?.prepare) return runPageCommand(registry, context, env, command, args, options);
    const before = context.latest(),
        draft: Draft<T> = {document: before};
    const result = await registry.apply(draft, env, [{command, args}]);
    if (!result.ok) return {ok: false, error: result.error, thrown: draft.thrown};
    const outcome: {run: PageCommandRun | null} = {run: null};
    const written = context.edit(current => {
        if (current !== before) {
            outcome.run = stale;
            return current;
        }
        outcome.run = {ok: true, value: result.value[0]};
        return draft.document;
    }, options);
    return written || !outcome.run ? outcome.run : refused;
}
