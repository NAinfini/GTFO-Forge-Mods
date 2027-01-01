// The commands of a program whose window is a page: each one forwards to the page's own command object (the workshop's
// `window.forge`, Web/src/shared/editor/assistant; the skin editor's `window.forgeAI`), so there is one list of what can be done.
import type { CliProgram, CliReply } from './protocol.ts';

export interface CliPage {
  executeJavaScript: (code: string) => Promise<unknown>;
}

/** The page's command object: the window's global holding it, and the program it belongs to. */
export interface CliPageTarget {
  global: string;
  program: CliProgram;
}

type Params = Record<string, unknown>;
const pick = (from: Params, ...keys: string[]) => Object.fromEntries(keys.filter((key) => from[key] !== undefined).map((key) => [key, from[key]]));

const CALLS: Record<string, (params: Params) => [method: string, args: unknown[]]> = {
  help: (p) => ['help', p.tool === undefined ? [] : [p.tool]],
  context: () => ['context', []],
  read: (p) => ['read', [p.path ?? '', pick(p, 'depth', 'offset', 'limit')]],
  run: (p) => ['run', [p.tool, p.args ?? {}]],
  batch: (p) => ['batch', [p.steps]],
  check: () => ['check', []],
  undo: () => ['undo', []],
  redo: () => ['redo', []],
  export: () => ['export', []],
  open: (p) => ['open', [p.target]],
  create: (p) => ['createWork', [p.options]],
};

/** Publishing to the community is the author's own act: the command line does not even open its window. */
const authorOnly = (tool: unknown) => typeof tool === 'string' && /^site[._]publish$/i.test(tool.trim());

const READY_WAIT_MS = 120_000;

/** The page once its command object is there (a program the command line has just started is still loading); null after `wait`. */
export async function readyPage(page: () => CliPage | null, global: string, wait = READY_WAIT_MS): Promise<CliPage | null> {
  for (const deadline = Date.now() + wait; ; ) {
    const current = page();
    if (current && (await current.executeJavaScript(`typeof window.${global}?.help === "function"`).catch(() => false))) return current;
    if (Date.now() > deadline) return null;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

export async function runPageCommand(page: () => CliPage | null, command: string, params: Record<string, unknown>, { global, program }: CliPageTarget, readyWait?: number): Promise<CliReply> {
  const unknown = (): CliReply => ({ ok: false, error: { code: 'UNKNOWN_COMMAND', message: `没有命令 ${command}；运行 ${program.command} --help 看命令列表` } });
  const call = Object.hasOwn(CALLS, command) ? CALLS[command]! : null;
  if (!call) return unknown();
  const steps = Array.isArray(params.steps) ? (params.steps as { command?: unknown }[]) : [];
  if (authorOnly(params.tool) || steps.some((step) => authorOnly(step?.command)))
    return { ok: false, error: { code: 'CLI_NOT_ALLOWED', message: `发布到社区只能由作者在${program.title}界面里做，命令行不开放。` } };
  const current = await readyPage(page, global, readyWait);
  if (!current) return { ok: false, error: { code: 'PAGE_NOT_READY', message: `${program.title}页面两分钟内没有就绪；看一下${program.title}窗口是否报错，日志在数据目录 logs/app.log` } };
  const [method, args] = call(params);
  const at = `window.${global}[${JSON.stringify(method)}]`;
  if (!(await current.executeJavaScript(`typeof ${at} === "function"`))) return unknown();
  // JSON is a subset of JavaScript, so the arguments travel as written.
  return (await current.executeJavaScript(`${at}(...${JSON.stringify(args)})`)) as CliReply;
}
