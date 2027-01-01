import {desktopHost} from '../desktop-host.ts';

// Files a page command saves in the local workshop. The author's own export asks where to put the file; a command must never wait on a system
// window, so while one that saves runs, every file goes to the path it was given, else into the workshop's exports folder, and the full paths
// go back with its answer. Commands that save run one after another (`savingForCommand`), so each file belongs to one of them.

interface CommandSaves {
    path: string | undefined;
    pending: Promise<string>[];
}
let running: CommandSaves | null = null;
let queue: Promise<unknown> = Promise.resolve();

/** Whether a page command that saves files is running in the local workshop: nothing may ask the author anything. */
export const commandSaving = () => running !== null;

/** Saves a file of the running command and resolves to its full path; null when no command is saving (the author is asked, or the browser downloads). */
export function saveForCommand(content: Blob | Uint8Array, name: string): Promise<string> | null {
    const host = desktopHost(),
        command = running;
    if (!host || !command) return null;
    // One after another: a second file cannot take the file path given for the first, so it goes beside it.
    const before = command.pending.at(-1);
    const saved = (async () => {
        const previous = await before;
        const bytes = content instanceof Blob ? new Uint8Array(await content.arrayBuffer()) : content;
        const path = await host.saveFile(bytes, name, false, previous === undefined ? command.path : previous.replace(/[^\\/]*$/, ''));
        if (!path) throw Error('The local workshop did not save ' + name);
        return path;
    })();
    saved.catch(() => undefined);
    command.pending.push(saved);
    return saved;
}

/** Runs a command that saves files; `saved` holds the full paths, also when a save was started without waiting for it. */
export function savingForCommand<T>(path: string | undefined, run: () => Promise<T>): Promise<{result: T; saved: string[]}> {
    const turn = queue.then(async () => {
        const own: CommandSaves = {path, pending: []};
        running = own;
        try {
            return {result: await run(), saved: await Promise.all(own.pending)};
        } finally {
            running = null;
        }
    });
    queue = turn.catch(() => undefined);
    return turn;
}
