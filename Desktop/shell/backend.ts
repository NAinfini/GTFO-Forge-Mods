// Spawns a background process and speaks one JSON object per line on stdio: {id, method, params} in, {id, result|error} or {event, data} out.
import { execFileSync, spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { dirname } from 'node:path';
import { createInterface } from 'node:readline';
import { app } from 'electron';

export interface BackendError {
  code: string;
  message: string;
  /** What the refusal is about when the page words it itself (a folder). */
  detail?: string | null;
}

export interface BackendOptions {
  /** The program's edition (dataDir.ts detectEdition: dev, installed or portable), handed to the backend as FORGE_EDITION. */
  edition: string;
  /** The command-line arguments, asked at each start (the data folder can have moved). */
  args: () => string[];
  /** The executable of an installed or portable copy. */
  packagedFile: () => string;
  /** A checkout: `dotnet build` of `project` runs before each start (incremental), then `file` is started. */
  dev: () => { project: string; file: string };
}

type Pending = { resolve: (v: unknown) => void; reject: (e: BackendError) => void };

export class Backend {
  private child: ChildProcessWithoutNullStreams | null = null;
  private nextId = 1;
  private pending = new Map<number, Pending>();

  constructor(
    private readonly options: BackendOptions,
    private readonly onEvent: (event: string, data: unknown) => void,
    private readonly onLog: (line: string) => void,
    private readonly onExit: (code: number | null) => void,
  ) {}

  private command(): { file: string; args: string[]; cwd: string } {
    const args = this.options.args();
    if (app.isPackaged) {
      const file = this.options.packagedFile();
      return { file, args, cwd: dirname(file) };
    }
    // In a checkout the backend is built from the current source first, so the app never talks to a backend older than itself.
    const { project, file } = this.options.dev();
    try {
      execFileSync('dotnet', ['build', project, '-c', 'Debug', '-nologo', '-v', 'q'], { windowsHide: true, stdio: 'pipe' });
    } catch (e) {
      this.onLog(`backend build failed: ${(e as { stdout?: Buffer }).stdout?.toString() ?? e}`);
    }
    return { file, args, cwd: dirname(file) };
  }

  start(onSpawn: () => void): void {
    const { file, args, cwd } = this.command();
    this.onLog(`starting backend: ${file} ${args.join(' ')}`);
    const child = spawn(file, args, { windowsHide: true, cwd, env: { ...process.env, FORGE_EDITION: this.options.edition } });
    this.child = child;
    child.once('spawn', onSpawn);
    // Once per process, whether it exits or never starts: every call still waiting fails, so the UI shows the backend
    // down instead of waiting forever.
    let ended = false;
    const end = (code: number | null) => {
      if (ended) return;
      ended = true;
      if (this.child === child) this.child = null;
      for (const p of this.pending.values()) p.reject({ code: 'backend-exited', message: 'backend exited' });
      this.pending.clear();
      this.onExit(code);
    };
    createInterface({ input: child.stdout }).on('line', (line) => {
      if (line.trim()) this.handleLine(line.trim());
    });
    createInterface({ input: child.stderr }).on('line', (line) => this.onLog(line.trimEnd()));
    child.on('error', (e) => {
      this.onLog(`backend failed: ${e.message}`);
      // A process that never started sends no 'exit'.
      if (child.pid === undefined) end(null);
    });
    // Writing to a process that just died fails here; its 'exit' rejects the call.
    child.stdin.on('error', (e) => this.onLog(`backend stdin: ${e.message}`));
    child.on('exit', end);
  }

  private handleLine(line: string): void {
    let msg: { id?: number; result?: unknown; error?: BackendError; event?: string; data?: unknown };
    try {
      msg = JSON.parse(line);
    } catch {
      this.onLog(`backend stdout (not JSON): ${line}`);
      return;
    }
    if (msg.event) {
      this.onEvent(msg.event, msg.data);
      return;
    }
    const p = msg.id != null ? this.pending.get(msg.id) : undefined;
    if (!p) return;
    this.pending.delete(msg.id!);
    if (msg.error) p.reject(msg.error);
    else p.resolve(msg.result);
  }

  call(method: string, params: unknown): Promise<unknown> {
    if (!this.child) return Promise.reject({ code: 'backend-exited', message: 'backend not running' });
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.child!.stdin.write(JSON.stringify({ id, method, params: params ?? {} }) + '\n');
    });
  }

  /** Resolves once the process is gone. */
  stop(): Promise<void> {
    const child = this.child;
    if (!child) return Promise.resolve();
    return new Promise((done) => {
      child.once('exit', () => done());
      child.kill();
    });
  }
}
