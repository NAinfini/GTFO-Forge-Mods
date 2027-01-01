// The workshop's settings, every one of them, in <data>/workshop-settings.json (FORGE-FRAMEWORK §3.7 「设置只有一份」): the program's own and
// the page's (theme, language, preferences), which the page reads and writes through its host bridge under the names it uses in the
// browser's storage. The game folder and the added profiles are the backend's. Read at each use, so a moved data folder is followed.
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export const DEFAULT_SITE = 'https://gtfo-forge.ca';

export interface WorkshopSettings {
  /** The online site the pages' /api and resource requests go to. */
  site: string;
  /** The BepInEx profile exports are installed into; null until the player picks one. */
  profile: string | null;
  /** The author allows the command line (cli/) to drive the workshop. Off by default. */
  aiControl: boolean;
  /** The author has answered that question once (at the first command, or with the switch): it is not asked again. */
  aiAsked: boolean;
  /** The first-run guide is done (or skipped). A settings file that already names a profile counts as done. */
  onboarded: boolean;
  /** Never contact the online site; serve everything from local offline packs and caches. */
  offlineMode: boolean;
  /** dark, light or system; null until chosen (the page's default). */
  theme: string | null;
  /** A code of Web/locales/languages.json; null until chosen (the system's language). */
  language: string | null;
  /** The page's display and control preferences (Web/src/shared/lib/preferences.ts checks each value). */
  preferences: Record<string, unknown> | null;
}

/** The names the page keeps its settings under in the browser's storage, and the field each one is here. */
const pageFields = { 'infini-gtfo-theme': 'theme', 'infini-gtfo-language': 'language', 'gtfo-forge-preferences': 'preferences' } as const;
export type PageSettingName = keyof typeof pageFields;
const isPageSetting = (name: unknown): name is PageSettingName => typeof name === 'string' && name in pageFields;
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Validates and normalizes an http(s) site origin (no path, query, hash, whitespace or credentials). */
export function normalizeSiteOrigin(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().replace(/\/+$/, '');
  if (!trimmed || /\s/.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if ((parsed.protocol !== 'https:' && parsed.protocol !== 'http:') || parsed.username || parsed.password) return null;
    if (parsed.pathname !== '/' || parsed.search || parsed.hash) return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

export function createSettings(dataDir: () => string, log: (kind: string, detail: unknown) => void) {
  const file = () => join(dataDir(), 'workshop-settings.json');
  function read(): WorkshopSettings {
    const defaults: WorkshopSettings = { site: DEFAULT_SITE, profile: null, aiControl: false, aiAsked: false, onboarded: false, offlineMode: false, theme: null, language: null, preferences: null };
    if (!existsSync(file())) return defaults;
    try {
      const value = JSON.parse(readFileSync(file(), 'utf8')) as Partial<WorkshopSettings>;
      const profile = typeof value.profile === 'string' ? value.profile : null;
      return {
        site: normalizeSiteOrigin(value.site) ?? DEFAULT_SITE,
        profile,
        aiControl: value.aiControl === true,
        aiAsked: value.aiAsked === true,
        onboarded: typeof value.onboarded === 'boolean' ? value.onboarded : profile !== null,
        offlineMode: value.offlineMode === true,
        theme: typeof value.theme === 'string' ? value.theme : null,
        language: typeof value.language === 'string' ? value.language : null,
        preferences: isRecord(value.preferences) ? value.preferences : null,
      };
    } catch (e) {
      // A damaged file is reported once per read and left as it is; the defaults stand in until the next save replaces it.
      log('settings unreadable', e);
      return defaults;
    }
  }
  function write(change: Partial<WorkshopSettings>): WorkshopSettings {
    const next = { ...read(), ...change };
    const normalized = normalizeSiteOrigin(next.site);
    if (!normalized) throw new Error(`The site address must be an origin like ${DEFAULT_SITE}`);
    next.site = normalized;
    const target = file();
    mkdirSync(dirname(target), { recursive: true });
    const temp = `${target}.${randomUUID()}.tmp`;
    try {
      writeFileSync(temp, JSON.stringify(next, null, 2), { flush: true });
      renameSync(temp, target);
    } catch (e) {
      rmSync(temp, { force: true });
      throw e;
    }
    return next;
  }
  /** The page's settings as the browser's storage would hold them; a setting that was never chosen is missing. */
  function page(): Partial<Record<PageSettingName, string>> {
    const { theme, language, preferences } = read();
    return {
      ...(theme === null ? {} : { 'infini-gtfo-theme': theme }),
      ...(language === null ? {} : { 'infini-gtfo-language': language }),
      ...(preferences === null ? {} : { 'gtfo-forge-preferences': JSON.stringify(preferences) }),
    };
  }
  function writePage(name: unknown, text: unknown): void {
    if (!isPageSetting(name) || typeof text !== 'string' || text.length > 10_000) throw new Error(`Not a page setting: ${String(name)}`);
    const field = pageFields[name];
    if (field !== 'preferences') return void write({ [field]: text });
    const value: unknown = JSON.parse(text);
    if (!isRecord(value)) throw new Error('The preferences must be a JSON object');
    write({ preferences: value });
  }
  return { read, write, page, writePage };
}

export type Settings = ReturnType<typeof createSettings>;
