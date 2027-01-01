// Where a file written for a command goes. A command never opens a system dialog: the caller may name a file or a folder, else
// the file goes into the program's exports folder. The caller says where, never what kind of file it is, and a file the caller
// named is never overwritten.
import { existsSync } from 'node:fs';
import { mkdir, readdir, stat } from 'node:fs/promises';
import { basename, dirname, extname, join, resolve } from 'node:path';

export type SaveRefusal = 'not-absolute' | 'wrong-kind' | 'exists';

export class SaveRefused extends Error {
  constructor(
    readonly reason: SaveRefusal,
    /** The path refused, or the extension the file must have. */
    readonly detail: string,
  ) {
    super(`${reason}: ${detail}`);
  }
}

const absolute = (path: string) => {
  if (!/^[a-z]:[\\/]/i.test(path)) throw new SaveRefused('not-absolute', path);
  return path;
};

/** `name` with a number before its extension until no file of that name is in `folder`. */
function free(folder: string, name: string): string {
  const extension = extname(name);
  let path = join(folder, name);
  for (let n = 2; existsSync(path); n++) path = join(folder, `${basename(name, extension)}-${n}${extension}`);
  return path;
}

/** The file `name` (its extension is the kind) goes to `to` (a file, or a folder: an existing one or a path ending in a
 * separator), else into `fallback`. `fresh`: a default name already taken gets a number instead of being written over. */
export async function saveTarget(name: string, fallback: string, to?: string, fresh = false): Promise<string> {
  const extension = extname(name).toLowerCase();
  const target = absolute(to ?? fallback);
  const folder = !to || /[\\/]$/.test(target) || (await stat(target).catch(() => null))?.isDirectory();
  const path = folder ? (fresh && !to ? free(target, name) : join(target, name)) : resolve(target);
  if (extname(path).toLowerCase() !== extension) throw new SaveRefused('wrong-kind', extension);
  if (to && existsSync(path)) throw new SaveRefused('exists', path);
  await mkdir(dirname(path), { recursive: true });
  return path;
}

/** A folder for a command that writes several files: `to`, which must be new or empty, else a new one named `name` in `fallback`. */
export async function saveFolder(name: string, fallback: string, to?: string): Promise<string> {
  const path = to ? resolve(absolute(to)) : free(absolute(fallback), name);
  if (to && (await readdir(path).catch(() => [])).length) throw new SaveRefused('exists', path);
  await mkdir(path, { recursive: true });
  return path;
}
