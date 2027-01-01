/** 编辑器的语义命令：每条命令只在注册表里定义一次（id、所属工坊、参数模式、说明、执行、示例），
 *  界面按钮、页面上的 `window.forge` 与 Node 里的构建器调用的是同一份执行。
 *
 *  执行分两段：`prepare` 读异步资源（房间模板、原版数据），不碰草稿；`run` 在草稿上同步修改并返回结果。
 *  `batch` 在同一份草稿上依次执行，全部成功才交给宿主提交（一次提交 = 一步撤销）；任一条失败整批不提交，
 *  返回失败下标。命令不抛给调用方：结果统一是 `{ok,value,warnings}` 或 `{ok:false,error}`。 */

import {z} from 'zod';
import {deepCopyForgeJson, errorMessage} from '../json.ts';

export interface CommandError {
    code: CommandErrorCode;
    message: string;
    path?: string;
    index?: number;
    impact?: readonly {code: string; text: string}[];
    /** What a refused export has to fix first, each with the calls that do it. */
    problems?: readonly object[];
}
export type CommandErrorCode =
    | 'BAD_REQUEST'
    | 'UNKNOWN_COMMAND'
    | 'BAD_ARGS'
    | 'LIMIT'
    | 'NO_DOCUMENT'
    | 'NOT_FOUND'
    | 'CONFIRM_REQUIRED'
    | 'INVALID'
    | 'STALE'
    | 'FAILED';
export type CommandResult<T = unknown> = {ok: true; value: T; warnings: string[]} | {ok: false; error: CommandError};

/** 参数模式：一个 zod 严格对象，只用 JSON 可表达的那一小部分；执行前按它校验，`help()` 把它投影成 JSON Schema 交给调用方。
 *  `z.record(z.string(), z.unknown())` / `z.unknown()` 是由命令自己按领域模式校验的 JSON 值（例如生成选项），不开放给助手。 */
export type ParamSchema = z.ZodObject;

export interface CommandStepContext {
    /** 这一批里已经执行过的命令结果；参数里的 `{"$result":n,"key":"roomId"}` 也读这里。 */
    readonly results: readonly unknown[];
    warn(message: string): void;
}
export interface PageCommand<Draft, Env, Args = Record<string, unknown>, Prepared = undefined> {
    id: string;
    workshop: string;
    summary: string;
    params: ParamSchema;
    example: Readonly<Record<string, unknown>>;
    prepare?(args: Args, env: Env, draft: Draft): Promise<Prepared>;
    run(draft: Draft, args: Args, env: Env, prepared: Prepared, step: CommandStepContext): unknown;
}
// 注册表里各条命令的参数与准备结果各不相同；注册表只按 id 取用，参数在执行前按模式校验。
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyPageCommand<Draft, Env> = PageCommand<Draft, Env, any, any>;

/** 失败时的说明：命令里 `throw new CommandFailure(...)`，批量执行把它变成错误结果。 */
export class CommandFailure extends Error {
    constructor(
        readonly code: CommandErrorCode,
        message: string,
        readonly path?: string,
        readonly impact?: readonly {code: string; text: string}[]
    ) {
        super(message);
    }
}

export const commandLimits = {batchSteps: 200, resultBytes: 256 * 1024, readDepth: 6, readPage: 200} as const;

export interface CommandStep {
    command: string;
    args?: Record<string, unknown>;
}
/** 批量的宿主：开草稿、提交草稿。提交里做文档校验并写进撤销历史。 */
export interface CommandHost<Draft, Env> {
    env(): Env;
    begin(): {draft: Draft} | {error: CommandError};
    commit(draft: Draft): CommandError | null;
}

const fail = (code: CommandErrorCode, message: string, extra: Partial<CommandError> = {}): {ok: false; error: CommandError} => ({
    ok: false,
    error: {code, message, ...extra}
});
/** 错误的 `path` 只有两种写法：请求里的位置（批量里是 `steps[i].args.x`，单次调用是 `args.x`），
 *  或作品里的位置（`levels/<id>/…`、`rundown/…`，与 `forge.read` 同一套）。命令里只写参数名，这里补成请求位置。 */
const locatedPath = /^(steps\[|args\.|levels\/|rundown\b|exits\/)/;
export function requestPath(path: string, index?: number): string {
    return locatedPath.test(path) ? path : (index === undefined ? '' : 'steps[' + index + '].') + 'args.' + path;
}
/** A batch of one step as the single call it was: the request path and message name `args.x`, not `steps[0].args.x`. */
export function singleCallError(error: CommandError): CommandError {
    const step = 'steps[0].',
        single: CommandError = {...error, message: error.message.replaceAll(step, '')};
    delete single.index;
    if (single.path?.startsWith(step)) single.path = single.path.slice(step.length);
    return single;
}
export function failure(error: unknown, index?: number): CommandError {
    const at = index === undefined ? {} : {index};
    if (error instanceof CommandFailure)
        return {
            code: error.code,
            message: error.message,
            ...(error.path ? {path: requestPath(error.path, index)} : {}),
            ...(error.impact ? {impact: error.impact} : {}),
            ...at
        };
    // 资源加载失败时带上是哪一份资源、哪一类问题，调用方据此判断能否重试。
    if (error instanceof Error && error.name === 'DataResourceError') {
        const {code, resource} = error as Error & {code: string; resource: string};
        return {code: 'FAILED', message: error.message + ' (' + code + ')', path: resource, ...at};
    }
    return {code: 'FAILED', message: errorMessage(error), ...at};
}

/** 第一个不合模式的参数：它在请求里的位置（`path` 之下）和 zod 的说明。读取工具与站点工具的参数也按它核对。 */
export function argsProblem(schema: ParamSchema, value: unknown, path: string): {path: string; message: string} | null {
    const result = schema.safeParse(value);
    if (result.success) return null;
    const issue = result.error.issues[0]!;
    const at =
        path +
        issue.path.map(key => (typeof key === 'number' ? '[' + key + ']' : '.' + String(key))).join('') +
        (issue.code === 'unrecognized_keys' ? '.' + issue.keys[0] : '');
    return {path: at, message: at + ': ' + issue.message};
}
/** `{"$result":n}` / `{"$result":n,"key":"roomId"}`：取这一批第 n 条（从 0 数）的结果或结果里的一个字段。 */
export function resolveReferences(value: unknown, results: readonly unknown[], path: string): unknown {
    if (Array.isArray(value)) return value.map((row, index) => resolveReferences(row, results, path + '[' + index + ']'));
    if (!value || typeof value !== 'object') return value;
    const record = value as Record<string, unknown>;
    if ('$result' in record) {
        const index = record.$result,
            key = record.key;
        if (typeof index !== 'number' || !Number.isInteger(index) || index < 0 || index >= results.length)
            throw new CommandFailure('BAD_ARGS', path + ' refers to a step that has not run', path);
        const source = results[index];
        if (key === undefined) return source;
        if (typeof key !== 'string' || !source || typeof source !== 'object' || !(key in source))
            throw new CommandFailure('BAD_ARGS', path + ' refers to a missing result field', path);
        return (source as Record<string, unknown>)[key];
    }
    return Object.fromEntries(Object.entries(record).map(([key, child]) => [key, resolveReferences(child, results, path + '.' + key)]));
}

export interface CommandRegistry<Draft, Env> {
    readonly commands: ReadonlyMap<string, AnyPageCommand<Draft, Env>>;
    /** Every command with its parameters as JSON Schema. */
    help(): {commands: {id: string; workshop: string; summary: string; params: Record<string, unknown>; example: CommandStep}[]; limits: typeof commandLimits};
    /** 在草稿上执行一批；`host` 负责开草稿和提交。 */
    batch(host: CommandHost<Draft, Env>, steps: unknown): Promise<CommandResult<unknown[]>>;
    /** 不读异步资源的一批（界面按钮的大多数编辑）：同步执行、同步提交。 */
    batchSync(host: CommandHost<Draft, Env>, steps: unknown): CommandResult<unknown[]>;
    /** 在已有草稿上执行一批，不提交（Node 构建器与界面里需要先看结果再提交的地方用）。 */
    apply(draft: Draft, env: Env, steps: readonly CommandStep[]): Promise<CommandResult<unknown[]>>;
}

export function createCommandRegistry<Draft, Env>(list: readonly AnyPageCommand<Draft, Env>[]): CommandRegistry<Draft, Env> {
    const commands = new Map<string, AnyPageCommand<Draft, Env>>();
    for (const command of list) {
        if (commands.has(command.id)) throw Error('Duplicate page command ' + command.id);
        if (argsProblem(command.params, command.example, 'example')) throw Error('Page command example does not match its parameters: ' + command.id);
        commands.set(command.id, command);
    }
    /** 一步的参数：解析结果引用、按模式校验。 */
    const resolve = (step: CommandStep, index: number, results: readonly unknown[]): {command: AnyPageCommand<Draft, Env>; args: Record<string, unknown>} => {
        const command = commands.get(step.command);
        if (!command) throw new CommandFailure('UNKNOWN_COMMAND', 'Unknown command ' + step.command, 'steps[' + index + '].command');
        const args = resolveReferences(step.args ?? {}, results, 'steps[' + index + '].args') as Record<string, unknown>;
        const problem = argsProblem(command.params, args, 'steps[' + index + '].args');
        if (problem) throw new CommandFailure('BAD_ARGS', problem.message, problem.path);
        return {command, args};
    };
    /** The steps one after another. A command with `prepare` hands its loading to the caller (`yield`) and gets back what it loaded,
     *  or the error the loading met; the async path awaits it, the sync path answers every one with an error. */
    function* run(
        draft: Draft,
        env: Env,
        steps: readonly CommandStep[]
    ): Generator<{command: AnyPageCommand<Draft, Env>; args: Record<string, unknown>; index: number}, CommandResult<unknown[]>, unknown> {
        const results: unknown[] = [],
            warnings: string[] = [];
        for (let index = 0; index < steps.length; index++) {
            try {
                const {command, args} = resolve(steps[index]!, index, results);
                const prepared = command.prepare ? yield {command, args, index} : undefined;
                const value = command.run(draft, args, env, prepared, {results, warn: message => warnings.push(message)});
                results.push(value === undefined ? null : value);
            } catch (error) {
                return {ok: false, error: failure(error, index)};
            }
        }
        return {ok: true, value: results, warnings};
    }
    const apply = async (draft: Draft, env: Env, steps: readonly CommandStep[]): Promise<CommandResult<unknown[]>> => {
        const walk = run(draft, env, steps);
        let next = walk.next();
        while (!next.done) {
            const {command, args} = next.value;
            try {
                next = walk.next(await command.prepare!(args, env, draft));
            } catch (error) {
                next = walk.throw(error);
            }
        }
        return next.value;
    };
    const applySync = (draft: Draft, env: Env, steps: readonly CommandStep[]): CommandResult<unknown[]> => {
        const walk = run(draft, env, steps);
        let next = walk.next();
        while (!next.done)
            next = walk.throw(
                new CommandFailure('BAD_REQUEST', next.value.command.id + ' loads resources; run it through batch', 'steps[' + next.value.index + '].command')
            );
        return next.value;
    };
    /** A batch's draft, or why the batch cannot start. */
    const open = (host: CommandHost<Draft, Env>, input: unknown): {draft: Draft} | {ok: false; error: CommandError} => {
        const problem = stepsProblem(input);
        if (problem) return {ok: false, error: problem};
        const opened = host.begin();
        return 'error' in opened ? {ok: false, error: opened.error} : opened;
    };
    const commitWith = (host: CommandHost<Draft, Env>, draft: Draft, result: CommandResult<unknown[]>): CommandResult<unknown[]> => {
        if (!result.ok) return result;
        // A command may answer with a value it read from the draft (a setting's `before`); committing revokes the draft, so the answer is copied out first.
        const value = deepCopyForgeJson(result.value);
        const committed = host.commit(draft);
        return committed ? {ok: false, error: committed} : {...result, value};
    };
    return {
        commands,
        help: () => ({
            commands: [...commands.values()].map(command => ({
                id: command.id,
                workshop: command.workshop,
                summary: command.summary,
                params: z.toJSONSchema(command.params),
                example: {command: command.id, args: {...command.example}}
            })),
            limits: commandLimits
        }),
        apply,
        batch: async (host, input) => {
            const opened = open(host, input);
            return 'draft' in opened ? commitWith(host, opened.draft, await apply(opened.draft, host.env(), input as CommandStep[])) : opened;
        },
        batchSync: (host, input) => {
            const opened = open(host, input);
            return 'draft' in opened ? commitWith(host, opened.draft, applySync(opened.draft, host.env(), input as CommandStep[])) : opened;
        }
    };
}
function stepsProblem(input: unknown): CommandError | null {
    if (!Array.isArray(input)) return {code: 'BAD_REQUEST', message: 'batch expects an array of {command,args}'};
    if (input.length > commandLimits.batchSteps) return {code: 'LIMIT', message: 'A batch holds at most ' + commandLimits.batchSteps + ' commands'};
    for (let index = 0; index < input.length; index++) {
        const row = input[index] as unknown;
        if (
            !row ||
            typeof row !== 'object' ||
            typeof (row as CommandStep).command !== 'string' ||
            ((row as CommandStep).args !== undefined && (typeof (row as CommandStep).args !== 'object' || (row as CommandStep).args === null))
        )
            return {code: 'BAD_REQUEST', message: 'Each batch step is {command:string,args?:object}', index, path: 'steps[' + index + ']'};
    }
    return null;
}

/** 结果限长：超过上限给错误，不截断。 */
export function boundedResult<T>(result: CommandResult<T>): CommandResult<T> {
    if (!result.ok) return result;
    let size: number;
    try {
        size = new TextEncoder().encode(JSON.stringify(result.value) ?? 'null').length;
    } catch {
        return fail('FAILED', 'The result is not JSON');
    }
    return size > commandLimits.resultBytes
        ? fail('LIMIT', 'The result is ' + size + ' bytes; the limit is ' + commandLimits.resultBytes + '. Read a narrower path or a smaller depth.')
        : result;
}

/** 按路径与深度读一份 JSON：`path` 用 `/` 分隔（数组用下标），比 `depth` 深的对象换成 `{"$more":键数}`，
 *  数组按 `offset`/`limit` 分页并带回总数。 */
export function readJson(
    root: unknown,
    path: string,
    {depth = 2, offset = 0, limit = commandLimits.readPage}: {depth?: number; offset?: number; limit?: number} = {}
): CommandResult<unknown> {
    if (!Number.isInteger(depth) || depth < 0 || depth > commandLimits.readDepth)
        return fail('LIMIT', 'depth is 0 to ' + commandLimits.readDepth, {path: 'args.depth'});
    if (!Number.isInteger(offset) || offset < 0 || !Number.isInteger(limit) || limit < 1 || limit > commandLimits.readPage)
        return fail('BAD_ARGS', 'offset is ≥ 0 and limit is 1 to ' + commandLimits.readPage, {path: 'args.limit'});
    let node = root;
    for (const part of path.split('/').filter(Boolean)) {
        if (Array.isArray(node)) {
            const byId = node.find(row => row && typeof row === 'object' && (row as {id?: unknown}).id === part);
            node = byId ?? (/^\d+$/.test(part) ? node[Number(part)] : undefined);
        } else node = node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined;
        if (node === undefined) return fail('NOT_FOUND', 'Nothing at ' + path, {path});
    }
    const shape = (value: unknown, level: number): unknown => {
        if (Array.isArray(value)) return level > depth ? {$more: value.length} : value.map(row => shape(row, level + 1));
        if (value && typeof value === 'object')
            return level > depth
                ? {$more: Object.keys(value).length}
                : Object.fromEntries(Object.entries(value).map(([key, child]) => [key, shape(child, level + 1)]));
        return value;
    };
    const value = Array.isArray(node) ? {total: node.length, offset, items: node.slice(offset, offset + limit).map(row => shape(row, 1))} : shape(node, 0);
    return boundedResult({ok: true, value, warnings: []});
}

/** One place an edit changed in the stored work: `path` as `readJson` reads it (array rows by their `id`), the value stored there now, or
 *  `removed`. */
export type StoredChange = {path: string; value?: unknown; removed?: true};
const plainRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const rowId = (row: unknown) => (plainRecord(row) && typeof row.id === 'string' ? row.id : null);
/**
 * What an edit stored, as the places of the work that differ between the document before and after it. The editors keep their documents
 * structurally shared (an edit replaces only the branches it touched), so the walk descends only where the two differ. Rows of an array whose
 * rows all carry an id are matched by id; any other array that differs is reported whole. When the values would take more than half of a
 * result's byte limit (`commandLimits.resultBytes`), only the paths are given (`valuesOmitted`): forge.read reads them.
 */
export function storedChanges(before: unknown, after: unknown): {changed: StoredChange[]; valuesOmitted?: true} {
    const changed: StoredChange[] = [],
        at = (path: string, key: string) => (path ? path + '/' + key : key);
    const walk = (a: unknown, b: unknown, path: string): void => {
        if (Object.is(a, b)) return;
        if (Array.isArray(a) && Array.isArray(b)) {
            const ids = [...a, ...b].map(rowId);
            if (ids.every(id => id !== null)) {
                const old = new Map(a.map(row => [rowId(row)!, row]));
                for (const row of b) {
                    const id = rowId(row)!;
                    if (old.has(id)) walk(old.get(id), row, at(path, id));
                    else changed.push({path: at(path, id), value: row});
                }
                for (const id of old.keys()) if (!b.some(row => rowId(row) === id)) changed.push({path: at(path, id), removed: true});
                return;
            }
            if (JSON.stringify(a) !== JSON.stringify(b)) changed.push({path, value: b});
            return;
        }
        if (plainRecord(a) && plainRecord(b)) {
            for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
                if (!(key in b)) changed.push({path: at(path, key), removed: true});
                else if (!(key in a)) changed.push({path: at(path, key), value: b[key]});
                else walk(a[key], b[key], at(path, key));
            }
            return;
        }
        changed.push({path, value: b});
    };
    walk(before, after, '');
    if (new TextEncoder().encode(JSON.stringify(changed)).length <= commandLimits.resultBytes / 2) return {changed};
    return {changed: changed.map(row => (row.removed ? row : {path: row.path})), valuesOmitted: true};
}

/** 页面上给脚本与 AI 用的入口（`window.forge`），冻结后挂上，不出现在界面上。全站只有这一份：打开着的编辑器经它走自己工坊的注册表，
 *  与聊天同一份分派。卸下时只摘掉自己挂上的那份。 */
export function mountPageApi(api: Record<string, unknown>): () => void {
    const host = globalThis as {forge?: unknown},
        frozen = Object.freeze({...api});
    Object.defineProperty(host, 'forge', {value: frozen, configurable: true, enumerable: false, writable: false});
    return () => {
        if (host.forge === frozen) delete host.forge;
    };
}
