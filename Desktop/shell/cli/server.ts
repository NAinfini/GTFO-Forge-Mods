// The running program's end of the command line: a local pipe, a random token only this Windows user can read, the author's
// permission, and one command at a time. No Electron here; the program supplies what a command does.
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { CliEndpoint, CliProgram, CliReply, CliRequest } from './protocol.ts';

/** The author's permission. Off until the author says yes: at the first command (asked once) or with the switch in the settings. */
export interface CliAccess {
  allowed: () => boolean;
  asked: () => boolean;
  record: (allowed: boolean) => void;
  /** null: the author could not be asked; nothing is recorded. */
  ask: () => Promise<boolean | null>;
}

export interface CliServerOptions {
  program: CliProgram;
  endpointFile: string;
  access: CliAccess;
  run: (command: string, params: Record<string, unknown>) => Promise<CliReply>;
  log: (kind: string, detail: unknown) => void;
}

const REQUEST_LIMIT = 64 * 1024 * 1024;

export function startCliServer({ program, endpointFile, access, run, log }: CliServerOptions) {
  const id = randomBytes(16).toString('hex');
  const token = randomBytes(32).toString('hex');
  const pipe = process.platform === 'win32' ? `\\\\.\\pipe\\${program.command}-cli-${id}` : join(tmpdir(), `forge-cli-${id}.sock`);
  let queue: Promise<unknown> = Promise.resolve();
  let asking: Promise<boolean> | null = null;

  const secret = Buffer.from(token);
  const sameToken = (value: unknown) => {
    const given = Buffer.from(typeof value === 'string' ? value : '');
    return given.length === secret.length && timingSafeEqual(given, secret);
  };

  async function permitted(): Promise<boolean> {
    if (access.allowed()) return true;
    if (access.asked()) return false;
    // One question at a time: a caller that gave up leaves it open for the next one.
    asking ??= access
      .ask()
      .then((yes) => (yes !== null && access.record(yes), yes === true))
      .finally(() => (asking = null));
    return asking;
  }

  async function answer(request: CliRequest): Promise<CliReply> {
    if (!(await permitted())) {
      log('cli refused', request.command);
      return {
        ok: false,
        error: { code: 'CLI_OFF', message: `作者没有允许命令行控制。请作者在${program.title}${program.switchPath}，然后重新运行命令。` },
      };
    }
    return run(request.command, request.params ?? {});
  }

  function accept(socket: Socket) {
    let text = '';
    let gone = false;
    socket.setEncoding('utf8');
    socket.on('error', () => (gone = true));
    const left = new Promise<void>((resolve) => socket.on('close', () => ((gone = true), resolve())));
    const reply = (value: CliReply) => gone || socket.end(JSON.stringify(value) + '\n');
    socket.on('data', (chunk: string) => {
      if (text.includes('\n')) return;
      text += chunk;
      if (text.length > REQUEST_LIMIT) return void socket.destroy();
      if (!text.includes('\n')) return;
      let request: CliRequest;
      try {
        request = JSON.parse(text.slice(0, text.indexOf('\n'))) as CliRequest;
      } catch {
        return void reply({ ok: false, error: { code: 'BAD_REQUEST', message: '请求不是一行 JSON' } });
      }
      if (!sameToken(request?.token)) {
        log('cli refused', 'wrong token');
        return void reply({ ok: false, error: { code: 'CLI_TOKEN', message: `连接口令不对：${program.title}可能刚重启过，重新运行命令即可。` } });
      }
      // Commands run one at a time; one whose caller has gone is not run, and one that never answers holds the others only until its caller gives up.
      const settle = async () => {
        try {
          reply(await answer(request));
        } catch (e) {
          log('cli failed', e);
          reply({ ok: false, error: { code: 'FAILED', message: e instanceof Error ? e.message : String(e) } });
        }
      };
      const turn = queue.then(() => (gone ? undefined : Promise.race([settle(), left])));
      queue = turn.catch(() => {});
    });
  }

  const server = createServer(accept);
  server.on('error', (e) => log('cli server', e));
  const ready = new Promise<void>((resolve) =>
    server.listen(pipe, () => {
      mkdirSync(dirname(endpointFile), { recursive: true });
      const temp = `${endpointFile}.${process.pid}.tmp`;
      writeFileSync(temp, JSON.stringify({ pipe, token, pid: process.pid } satisfies CliEndpoint), { mode: 0o600 });
      renameSync(temp, endpointFile);
      resolve();
    }),
  );

  return {
    ready,
    close() {
      server.close();
      try {
        // Another copy of the program may have announced itself since.
        if ((JSON.parse(readFileSync(endpointFile, 'utf8')) as CliEndpoint).token === token) rmSync(endpointFile);
      } catch {
        /* already gone */
      }
    },
  };
}
