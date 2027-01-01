// A program's side of the command line, in its main process: the command folder, the installer's runs, the question it asks the
// author, and the commands of its page with the window's picture.
import { app, dialog, type BaseWindow, type WebContents } from 'electron';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { aiInstructions, cliHome, commandPath, removeLaunchers, writeLaunchers } from './launcher';
import { runPageCommand, type CliPageTarget } from './page';
import type { CliProgram, CliReply } from './protocol';
import { startCliServer, type CliAccess, type CliServerOptions } from './server';

export interface CliHostOptions {
  program: CliProgram;
  edition: 'dev' | 'installed' | 'portable';
  dataDir: () => string;
  /** The built client script's path (client.ts, a build entry of the program). */
  client: string;
  /** How a checkout starts when its exe alone is not enough (its window needs a dev server); arguments for the program follow. */
  devStart?: () => { exe: string; args: string[]; cwd: string };
}

export function createCliHost({ program, edition, dataDir, client, devStart }: CliHostOptions) {
  const endpoint = () => join(app.getPath('userData'), 'cli-endpoint.json');
  const home = () => cliHome(edition, app.getPath('exe'), dataDir);
  // A start by the command line uses the same profile as the program that wrote the command.
  const profileArgs = () => (app.commandLine.hasSwitch('user-data-dir') ? [`--user-data-dir=${app.getPath('userData')}`] : []);
  const write = () => {
    const start: { exe: string; args: string[]; cwd?: string } = edition === 'dev' ? (devStart?.() ?? { exe: process.execPath, args: [app.getAppPath()] }) : { exe: process.execPath, args: [] };
    writeLaunchers({ ...start, args: [...start.args, ...profileArgs()], home: home(), program, client: readFileSync(client, 'utf8'), endpoint: endpoint() });
  };

  return {
    /** The installer runs the new version once after installing or updating and once before uninstalling (`argv[1]` says which). */
    installerRun(event: string | undefined): void {
      try {
        if (event === '--squirrel-uninstall') removeLaunchers(home(), endpoint());
        else if (event === '--squirrel-install' || event === '--squirrel-updated') write();
      } catch (e) {
        console.error('command line:', e); // must not stop the installer; the next normal start writes it again and logs a failure
      }
    },
    /** Writes the command and listens for it, until the program quits. */
    start({ access, run, log }: Pick<CliServerOptions, 'access' | 'run' | 'log'>): void {
      try {
        write();
        const server = startCliServer({ program, endpointFile: endpoint(), access, run, log });
        app.on('will-quit', () => server.close());
      } catch (e) {
        log('cli', `the command line is off this run: ${e instanceof Error ? e.message : String(e)}`);
      }
    },
    path: () => commandPath(home(), program.command),
    /** The text the settings copy for an AI. */
    instructions: (name: string, helpLists: string) => aiInstructions(home(), program, name, helpLists),
  };
}

export interface CliQuestion {
  title: string;
  question: string;
  detail: string;
  allow: string;
  refuse: string;
}

/** The question the first command asks the author; refusing is the default. A background run (an agent's) has nobody to ask. */
export async function askCliAccess(win: BaseWindow | null, text: CliQuestion): ReturnType<CliAccess['ask']> {
  if (process.env.FORGE_DESKTOP_BACKGROUND === '1') return null;
  const options = {
    type: 'question' as const,
    buttons: [text.allow, text.refuse],
    defaultId: 1,
    cancelId: 1,
    title: text.title,
    message: text.question,
    detail: text.detail,
  };
  win?.flashFrame(true);
  const { response } = win ? await dialog.showMessageBox(win, options) : await dialog.showMessageBox(options);
  return response === 0;
}

/** The page's commands, and `screenshot`: the window's picture once the page is there. */
export function pageCommands(contents: () => WebContents | null, target: CliPageTarget, noPicture: () => string) {
  const page = () => {
    const current = contents();
    // A covered or minimized window keeps its frames while a command runs in it.
    current?.setBackgroundThrottling(false);
    return current;
  };
  return async (command: string, params: Record<string, unknown>): Promise<CliReply> => {
    if (command !== 'screenshot') return runPageCommand(page, command, params, target);
    const context = await runPageCommand(page, 'context', {}, target);
    if (!context.ok) return context;
    const image = await contents()!.capturePage();
    if (image.isEmpty()) return { ok: false, error: { code: 'NO_PICTURE', message: noPicture() } };
    return { ok: true, value: { ...image.getSize(), image: { mimeType: 'image/png', data: image.toPNG().toString('base64') } } };
  };
}
