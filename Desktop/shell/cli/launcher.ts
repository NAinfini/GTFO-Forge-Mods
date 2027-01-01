// The command itself: a small folder that stays put across updates, holding `<command>.cmd` (cmd, PowerShell), `<command>` (Git
// Bash) and the client script. The program's own exe runs the script as Node, so nothing else is shipped. The program writes
// the folder at each start and after an install or update, and removes it on uninstall.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative } from 'node:path';
import type { CliLaunch, CliProgram } from './protocol.ts';

export interface LauncherOptions extends CliLaunch {
  home: string;
  /** The built client script. */
  client: string;
}

/** Installed: beside Squirrel's version folders (`<install>/cli`); a portable copy: beside its exe; a checkout: in its data folder. */
export function cliHome(edition: 'dev' | 'installed' | 'portable', exe: string, dataDir: () => string): string {
  if (edition === 'installed') return join(dirname(dirname(exe)), 'cli');
  return join(edition === 'portable' ? dirname(exe) : dataDir(), 'cli');
}

export function writeLaunchers({ home, client, program, endpoint, exe, args, cwd }: LauncherOptions): void {
  const { command } = program;
  mkdirSync(home, { recursive: true });
  // Relative where possible: a batch file is read in the console's code page, which would mangle a non-English user name.
  const to = relative(home, exe);
  const near = !isAbsolute(to);
  writeFileSync(join(home, `${command}-cli.cjs`), client);
  writeFileSync(join(home, 'launch.json'), JSON.stringify({ program, endpoint, exe, args, cwd } satisfies CliLaunch, null, 2));
  writeFileSync(join(home, `${command}.cmd`), ['@echo off', 'setlocal', 'set ELECTRON_RUN_AS_NODE=1', `"${near ? '%~dp0' + to : exe}" "%~dp0${command}-cli.cjs" %*`, ''].join('\r\n'));
  writeFileSync(
    join(home, command),
    [
      '#!/bin/sh',
      'dir=$(CDPATH= cd -- "$(dirname -- "$0")" && (pwd -W 2>/dev/null || pwd))',
      `ELECTRON_RUN_AS_NODE=1 exec "${near ? '$dir/' : ''}${(near ? to : exe).replaceAll('\\', '/')}" "$dir/${command}-cli.cjs" "$@"`,
      '',
    ].join('\n'),
    { mode: 0o755 },
  );
}

export function removeLaunchers(home: string, endpoint: string): void {
  rmSync(home, { recursive: true, force: true });
  rmSync(endpoint, { force: true });
}

export const commandPath = (home: string, command: string): string => join(home, `${command}.cmd`);

/** The text a program's settings copy for an AI; `helpLists` says what its `help` gives. */
export function aiInstructions(home: string, { command }: CliProgram, name: string, helpLists: string): string {
  return [
    `${name}可以用命令行操控，任何能运行命令的 AI 都能用，不用装别的东西。`,
    `命令（PowerShell / cmd）：& "${commandPath(home, command)}"`,
    `命令（Git Bash）："${join(home, command).replaceAll('\\', '/')}"`,
    `第一条先运行：help（列出${helpLists}）。程序没开会自动在后台打开。`,
    '带引号或中文的参数写进文件用 @文件，或用 - 从标准输入读。',
  ].join('\n');
}
