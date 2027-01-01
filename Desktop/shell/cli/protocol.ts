// What the command line and the running program say to each other: one JSON line each way over a local pipe.

/** Written by the running program, read by the command line. The file sits in the user's own profile folder. */
export interface CliEndpoint {
  pipe: string;
  token: string;
  pid: number;
}

/** How one program's command line names itself. */
export interface CliProgram {
  /** The command (`forge`). */
  command: string;
  /** The program as messages name it (`工坊`). */
  title: string;
  /** Where the author's switch is, as the refusal says it. */
  switchPath: string;
  /** `--help`: the commands and how arguments are written. */
  usage: string;
}

/** Written beside the launcher: where the program announces itself and how to start it. */
export interface CliLaunch {
  program: CliProgram;
  endpoint: string;
  exe: string;
  args: string[];
  /** Where to start it from, when that matters (a checkout's dev server reads its configuration there). */
  cwd?: string;
}

export interface CliRequest {
  token: string;
  command: string;
  params: Record<string, unknown>;
}

export interface CliError {
  code: string;
  message: string;
  [detail: string]: unknown;
}

export type CliReply = { ok: true; value: unknown; warnings?: unknown[] } | { ok: false; error: CliError };

/** Started by the command line: the program shows itself without taking the focus. */
export const QUIET_START = '--forge-quiet-start';
