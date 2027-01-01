// The workshop's one recycle area (FORGE-FRAMEWORK §3.7 「作品存储」): <data>/recycle/<trashId>/recycle.json holds the row (what a
// restore needs), and the deleted work's own file moves in beside it. A purge sends that file to the system Recycle Bin, so a deleted
// work is at any time in exactly one of the two.
import { mkdirSync, readdirSync } from 'node:fs';
import { readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { RecycleRow } from '../../../../Web/src/shared/desktop-host';

const ROW = 'recycle.json';
const TRASH_ID = /^[A-Za-z0-9-]{1,64}$/;

/** `trash` sends a file to the system Recycle Bin. */
export function createRecycleArea(dataDir: () => string, log: (kind: string, detail: unknown) => void, trash: (path: string) => Promise<void>) {
  const root = () => join(dataDir(), 'recycle');
  const folder = (trashId: string) => {
    if (typeof trashId !== 'string' || !TRASH_ID.test(trashId)) throw new Error('Unknown recycle row');
    return join(root(), trashId);
  };
  // Rows put just before their work is deleted: the delete moves the file into that row's folder.
  const awaiting = new Map<string, string>();
  const forget = (dir: string) => {
    for (const [key, value] of awaiting) if (value === dir) awaiting.delete(key);
  };
  const names = (dir: string) => {
    try {
      return readdirSync(dir);
    } catch {
      return [];
    }
  };
  /** The work files kept in one row's folder. */
  const filesOf = (dir: string) =>
    names(dir)
      .filter((n) => n !== ROW && n.toLowerCase().endsWith('.json'))
      .map((n) => join(dir, n));
  const read = async (dir: string): Promise<RecycleRow> => JSON.parse(await readFile(join(dir, ROW), 'utf8')) as RecycleRow;

  return {
    async list(): Promise<RecycleRow[]> {
      const rows: RecycleRow[] = [];
      for (const name of await readdir(root()).catch(() => [])) {
        try {
          rows.push(await read(join(root(), name)));
        } catch (error) {
          log('recycle', `unreadable row in ${join(root(), name)}: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
      return rows;
    },
    async put(row: RecycleRow): Promise<void> {
      const dir = folder(row.trashId);
      mkdirSync(dir, { recursive: true });
      const temp = join(dir, ROW + '.tmp');
      await writeFile(temp, JSON.stringify(row), { flush: true });
      await rename(temp, join(dir, ROW));
      awaiting.set(row.kind + '\n' + row.workId, dir);
    },
    /** Where the file of the work just put here moves; undefined when this delete has no row (it goes to the system Recycle Bin). */
    take(kind: string, id: string): string | undefined {
      const dir = awaiting.get(kind + '\n' + id);
      awaiting.delete(kind + '\n' + id);
      return dir;
    },
    /** Every kept work file, or one row's. */
    files: (trashId?: string): string[] => (trashId ? filesOf(folder(trashId)) : names(root()).flatMap((n) => filesOf(join(root(), n)))),
    async remove(trashId: string): Promise<void> {
      const dir = folder(trashId);
      forget(dir);
      await rm(dir, { recursive: true, force: true });
    },
    async purge(trashId: string): Promise<void> {
      const dir = folder(trashId);
      let files = filesOf(dir);
      // A row without a file of its own (one level of a Rundown): the row is what goes to the system Recycle Bin.
      if (!files.length && names(dir).includes(ROW)) {
        const only = join(dir, `${trashId}.recycle.json`);
        await rename(join(dir, ROW), only);
        files = [only];
      }
      for (const file of files) await trash(file);
      forget(dir);
      await rm(dir, { recursive: true, force: true });
    },
  };
}
