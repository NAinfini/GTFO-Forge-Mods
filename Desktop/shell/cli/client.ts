// The command line: turns arguments into one request, finds the running program (or starts it in the background), prints its
// answer as compact JSON. Exit code 0 done, 1 refused, 2 the program could not be reached. Runs under the program's own exe
// as Node, so it uses Node only.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { connect, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { QUIET_START, type CliEndpoint, type CliLaunch, type CliProgram, type CliReply } from './protocol.ts';

const START_WAIT_MS = 90_000;
const home = process.env.FORGE_CLI_HOME || dirname(process.argv[1]!);

const readJson = <T>(path: string): T | null => {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as T;
  } catch {
    return null;
  }
};

// The program writes launch.json beside this script at every start; it names the program and says how to start it.
const launch = readJson<CliLaunch>(join(home, 'launch.json'));
const program: CliProgram = launch?.program ?? { command: 'forge', title: '程序', switchPath: '', usage: '打开一次程序，它会重新写好命令。' };

class CliFailure extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly exit: 1 | 2,
  ) {
    super(message);
  }
}
const bad = (message: string) => new CliFailure('BAD_ARGS', message, 1);

const fileText = (path: string): string => {
  try {
    return readFileSync(resolve(path), 'utf8').replace(/^\uFEFF/, '');
  } catch (e) {
    throw bad(`读不了文件 ${path}: ${(e as Error).message}`);
  }
};
const json = (text: string, from: string): unknown => {
  try {
    return JSON.parse(text);
  } catch (e) {
    throw bad(`${from} 不是合法的 JSON: ${(e as Error).message}。命令行里引号容易被吃掉，改用 @文件 或 -（标准输入）`);
  }
};
/** A whole JSON argument: inline, `@file` or `-`; null when the token is none of these. */
const whole = (token: string): unknown => {
  if (token === '-') return json(readFileSync(0, 'utf8').replace(/^\uFEFF/, ''), '标准输入');
  if (token.startsWith('@')) return json(fileText(token.slice(1)), token.slice(1));
  if (token.startsWith('{') || token.startsWith('[')) return json(token, '参数');
  return null;
};

function object(tokens: string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const token of tokens) {
    const all = whole(token);
    if (all !== null) {
      if (typeof all !== 'object' || Array.isArray(all)) throw bad('整体参数要是一个 JSON 对象');
      Object.assign(out, all);
      continue;
    }
    const pair = /^([A-Za-z_][\w.-]*?)(:=|=)([\s\S]*)$/.exec(token);
    if (!pair) throw bad(`看不懂参数 ${token}；写成 key=文字 或 key:=JSON`);
    const [, key, how, value] = pair as unknown as [string, string, string, string];
    if (how === ':=') out[key] = value.startsWith('@') ? json(fileText(value.slice(1)), value.slice(1)) : json(value, key);
    else if (value.startsWith('@base64:')) out[key] = readFileSync(resolve(value.slice('@base64:'.length))).toString('base64');
    else out[key] = value.startsWith('@') ? fileText(value.slice(1)) : value;
  }
  return out;
}

/** The request of one command line, and the file a command's answer is written to. */
function request(command: string, rest: string[]): { command: string; params: Record<string, unknown>; file?: string } {
  switch (command) {
    case 'help':
      return { command, params: rest[0] ? { tool: rest[0] } : {} };
    case 'context':
    case 'check':
    case 'undo':
    case 'redo':
      return { command, params: {} };
    case 'export':
    case 'screenshot':
      return { command, params: {}, file: rest[0] };
    case 'read': {
      // A path may hold `=` itself (`materials/material=x`): only the options are recognised by name.
      const path = rest[0] && !/^(depth|offset|limit):?=/.test(rest[0]) ? rest[0] : '';
      const options = object(path ? rest.slice(1) : rest);
      return { command, params: { path, ...Object.fromEntries(Object.entries(options).map(([key, value]) => [key, Number(value)])) } };
    }
    case 'run':
      if (!rest[0]) throw bad(`run 需要工具名；${program.command} help 列出全部`);
      return { command, params: { tool: rest[0], args: object(rest.slice(1)) } };
    case 'batch': {
      const steps = rest[0] === undefined ? null : whole(rest[0]);
      if (!Array.isArray(steps)) throw bad('batch 需要一个步骤数组：JSON、@文件 或 -');
      return { command, params: { steps } };
    }
    case 'open':
      return { command, params: { target: object(rest) } };
    case 'create':
      return { command, params: { options: object(rest) } };
    default:
      throw bad(`没有命令 ${command}；运行 ${program.command} --help 看命令列表`);
  }
}

/** A connection to the program that is running now, null when none answers. */
function reach(launch: CliLaunch): Promise<{ socket: Socket; token: string } | null> {
  const endpoint = readJson<CliEndpoint>(launch.endpoint);
  if (!endpoint) return Promise.resolve(null);
  return new Promise((done) => {
    const socket = connect(endpoint.pipe);
    socket.once('connect', () => done({ socket, token: endpoint.token }));
    socket.once('error', () => done(null));
  });
}

async function open(): Promise<{ socket: Socket; token: string }> {
  if (!launch) throw new CliFailure('CLI_NOT_SET_UP', `${home} 里没有 launch.json；打开一次程序，它会重新写好命令`, 2);
  const running = await reach(launch);
  if (running) return running;
  if (!existsSync(launch.exe)) throw new CliFailure('CLI_NO_PROGRAM', `找不到 ${launch.exe}；打开一次${program.title}，它会重新写好命令`, 2);
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  spawn(launch.exe, [...launch.args, QUIET_START], { cwd: launch.cwd, detached: true, stdio: 'ignore', env })
    .on('error', () => {})
    .unref();
  for (const deadline = Date.now() + START_WAIT_MS; Date.now() < deadline; ) {
    await new Promise((done) => setTimeout(done, 300));
    const started = await reach(launch);
    if (started) return started;
  }
  throw new CliFailure('CLI_UNREACHABLE', `已经启动${program.title}，但 90 秒内没有应答。手动打开${program.title}看看有没有报错，再运行命令。`, 2);
}

function send({ socket, token }: { socket: Socket; token: string }, command: string, params: Record<string, unknown>, seconds: number): Promise<CliReply> {
  return new Promise((done, fail) => {
    let text = '';
    const timer = setTimeout(() => {
      socket.destroy();
      fail(new CliFailure('CLI_TIMEOUT', `${seconds} 秒没有答复；用 --timeout 加长，或看${program.title}窗口是不是在等你确认`, 2));
    }, seconds * 1000);
    socket.setEncoding('utf8');
    socket.on('data', (chunk: string) => (text += chunk));
    socket.on('error', () => {});
    socket.on('close', () => {
      clearTimeout(timer);
      if (!text.includes('\n')) return fail(new CliFailure('CLI_DISCONNECTED', `${program.title}在答复前断开了（可能被关掉了），重新运行命令`, 2));
      done(JSON.parse(text.slice(0, text.indexOf('\n'))) as CliReply);
    });
    socket.write(JSON.stringify({ token, command, params }) + '\n');
  });
}

/** Writes pictures (of a tool run or a screenshot) and the exported work to files and puts their paths in their place. */
function toFiles(command: string, value: unknown, out: string | undefined): unknown {
  if (command !== 'run' && command !== 'screenshot' && command !== 'export') return value;
  let count = 0;
  const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 17);
  const write = (bytes: Buffer, extension: string): string => {
    const folder = !out || (existsSync(out) && statSync(out).isDirectory()) || /[\\/]$/.test(out);
    const name = `${program.command}-${stamp}${count ? `-${count}` : ''}.${extension}`;
    const path = resolve(folder ? join(out ?? join(tmpdir(), `${program.command}-cli`), name) : count ? `${out}-${count}` : out!);
    count++;
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, bytes);
    return path;
  };
  const walk = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(walk);
    if (!node || typeof node !== 'object') return node;
    const record = node as Record<string, unknown>;
    if (typeof record.mimeType === 'string' && record.mimeType.startsWith('image/') && typeof record.data === 'string') {
      const { data, ...rest } = record;
      return { ...rest, path: write(Buffer.from(data as string, 'base64'), record.mimeType.slice('image/'.length)) };
    }
    if (command === 'export' && typeof record.text === 'string') {
      const { text, ...rest } = record;
      return { ...rest, path: write(Buffer.from(text as string, 'utf8'), 'json') };
    }
    return Object.fromEntries(Object.entries(record).map(([key, entry]) => [key, walk(entry)]));
  };
  return walk(value);
}

async function main(argv: string[]): Promise<number> {
  let seconds = 600;
  let out: string | undefined;
  const words: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--timeout') seconds = Number(argv[++i]) || seconds;
    else if (argv[i] === '--out') out = argv[++i];
    else words.push(argv[i]!);
  }
  const [name, ...rest] = words;
  if (!name || name === '--help' || name === '-h') {
    process.stdout.write(program.usage + '\n');
    return 0;
  }
  const asked = request(name, rest);
  let reply = await send(await open(), asked.command, asked.params, seconds);
  if (reply.ok) {
    let value = toFiles(asked.command, reply.value, out ?? asked.file);
    // The first call an AI makes also tells it how this command line is written.
    if (name === 'help' && !rest[0] && value && typeof value === 'object') value = { cli: program.usage, ...value };
    reply = { ok: true, value, ...(reply.warnings?.length ? { warnings: reply.warnings } : {}) };
  }
  (reply.ok ? process.stdout : process.stderr).write(JSON.stringify(reply) + '\n');
  return reply.ok ? 0 : 1;
}

main(process.argv.slice(2)).then(
  (code) => (process.exitCode = code),
  (e: unknown) => {
    const failure = e instanceof CliFailure ? e : new CliFailure('FAILED', e instanceof Error ? e.message : String(e), 2);
    process.stderr.write(JSON.stringify({ ok: false, error: { code: failure.code, message: failure.message } }) + '\n');
    process.exitCode = failure.exit;
  },
);
