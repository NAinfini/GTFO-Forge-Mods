import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** What the shell keeps in `<dataDir>/shell-prefs.json` (it follows a data folder move). */
export interface ShellPrefs {
  uiSound?: boolean;
  /** The author allows the command line (cli/) to drive the program, and has been asked. */
  aiControl?: boolean;
  aiAsked?: boolean;
}

export function createShellPrefs(dataDir: () => string, log: (kind: string, detail: unknown) => void) {
  const file = () => join(dataDir(), 'shell-prefs.json');

  function read(): ShellPrefs {
    const path = file();
    if (!existsSync(path)) return {};
    try {
      const parsed = JSON.parse(readFileSync(path, 'utf8')) as unknown;
      return parsed && typeof parsed === 'object' ? (parsed as ShellPrefs) : {};
    } catch (e) {
      log('shell-prefs', e);
      return {};
    }
  }

  function write(change: Partial<ShellPrefs>): void {
    const path = file();
    const next = { ...read(), ...change };
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, JSON.stringify(next, null, 2));
  }

  return { read, write };
}
