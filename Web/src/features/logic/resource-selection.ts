import {localized} from '../../shared/i18n/i18n.ts';
import type {ResourceCatalogEntry} from './resource-data.ts';

/** One compiled resource reference: the id the game resolves and the revision it was authored against.
 *  A resource PORT takes this as its literal (rules 160.4 and 191 of the plan's resource contract);
 *  a `resource` PARAMETER is a resource address, a plain string, and never this. */
export type ResourceReference = {id: string; revision: string};
export interface ResourceFilter {
    query?: string;
    limit?: number;
}

const normalize = (value: string) => value.toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
/** What the search box matches: both names and the id, because an author may know either one. */
const searchText = (entry: ResourceCatalogEntry) =>
    normalize([entry.id, entry.name, entry.nameZh, entry.typeName?.en, entry.typeName?.zh, ...(entry.aliases ?? [])].filter(Boolean).join(' '));

/** Search over one kind's rows; the limit only bounds rendering, never the match count. */
export function filterResourceEntries(entries: readonly ResourceCatalogEntry[], filter: ResourceFilter = {}): ResourceCatalogEntry[] {
    const query = normalize(filter.query ?? '');
    const matched = entries.filter(entry => !query || searchText(entry).includes(query));
    return filter.limit === undefined ? matched : matched.slice(0, filter.limit);
}
export const matchingResourceEntries = (entries: readonly ResourceCatalogEntry[], filter: ResourceFilter = {}): number =>
    filterResourceEntries(entries, {...filter, limit: undefined}).length;

/** The localized player name; original and guide spellings are search aliases, never display fallbacks. */
export const resourceEntryName = (entry: ResourceCatalogEntry, language: string): string =>
    localized({zh: entry.nameZh || undefined, en: entry.name}, language);

/** The reference a parameter stores, built from the row the author picked. */
export const resourceReference = (entry: ResourceCatalogEntry): ResourceReference => ({id: entry.id, revision: entry.revision});

/** Reading an authored value back into a reference; anything else is left for the author to replace. */
export function resourceReferenceFromValue(value: unknown): ResourceReference | undefined {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
    const row = value as {id?: unknown; revision?: unknown};
    if (typeof row.id !== 'string' || !row.id.trim() || typeof row.revision !== 'string' || !row.revision.trim()) return undefined;
    return {id: row.id, revision: row.revision};
}
