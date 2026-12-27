// The workshop's own settings in <data>/workshop-settings.json (the backend keeps its own settings.json beside it: the game folder and
// the added profiles). Read at each use, so a moved data folder is followed.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export const DEFAULT_SITE = 'https://gtfo-forge.ca';

export interface WorkshopSettings {
  /** The online site the pages' /api and resource requests go to. */
  site: string;
  /** The BepInEx profile exports are installed into; null until the player picks one. */
  profile: string | null;
  /** Open the debugging port on this computer for a local AI (read at start: a change takes effect at the next start). Off by default. */
  aiControl: boolean;
  /** The first-run guide is done (or skipped). A settings file that already names a profile counts as done. */
  onboarded: boolean;
}

export function createSettings(dataDir: () => string, log: (kind: string, detail: unknown) => void) {
  const file = () => join(dataDir(), 'workshop-settings.json');
  function read(): WorkshopSettings {
    const defaults: WorkshopSettings = { site: DEFAULT_SITE, profile: null, aiControl: false, onboarded: false };
    if (!existsSync(file())) return defaults;
    try {
      const value = JSON.parse(readFileSync(file(), 'utf8')) as Partial<WorkshopSettings>;
      const profile = typeof value.profile === 'string' ? value.profile : null;
      return {
        site: typeof value.site === 'string' && /^https?:\/\/[^/]+$/.test(value.site) ? value.site : DEFAULT_SITE,
        profile,
        aiControl: value.aiControl === true,
        onboarded: typeof value.onboarded === 'boolean' ? value.onboarded : profile !== null,
      };
    } catch (e) {
      // A damaged file is reported once per read and left as it is; the defaults stand in until the next save replaces it.
      log('settings unreadable', e);
      return defaults;
    }
  }
  function write(change: Partial<WorkshopSettings>): WorkshopSettings {
    const next = { ...read(), ...change };
    if (!/^https?:\/\/[^/]+$/.test(next.site)) throw new Error(`The site address must be an origin like ${DEFAULT_SITE}`);
    mkdirSync(dirname(file()), { recursive: true });
    writeFileSync(file(), JSON.stringify(next, null, 2));
    return next;
  }
  return { read, write };
}

export type Settings = ReturnType<typeof createSettings>;
