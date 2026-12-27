import {hasMessage, t} from '../../shared/i18n/i18n.ts';
import {commandLimits} from './page-commands.ts';
import {objectSearchWords} from './search-words.ts';

// 内容库的一条：敌人、波次、物品、扫描、模板、机关、模型、声音……都写成同一个形状，AI 不看界面也能按种类、标签和说明
// 搜到并直接拿 id 去用。条目由各数据的主人派生（敌人在 map-enemy-candidates.ts，波次在 map-waves.ts……），这里只放形状和搜索。
// 标签写成「层面:值」（family:striker、item:resource），显示名在文案 `assistant.catalogTag.<层面>.<值>`；
// 由数据给名字的标签（敌人家族、模型类别、声音分类）由派生方连同条目一起给 `tagNames`。

export interface CatalogText {
    zh: string;
    en: string;
}
export interface CatalogEntry {
    /** Which catalog the entry belongs to (enemies, items, scans …). */
    kind: string;
    /** The id the tools take, exactly. */
    id: string;
    name: CatalogText;
    /** One factual sentence: what it is and what it is for. */
    summary?: CatalogText;
    /** `facet:value` tags. */
    tags: string[];
    /** Other names it is known by (the game's own spelling, community names); searched, not shown as the name. */
    aliases?: string[];
    /** Numbers and plain facts (health, seconds, counts); never a judgement such as strong or weak. */
    facts?: Record<string, unknown>;
    /** Which tool takes it and with which argument. */
    use?: string;
}
export interface CatalogQuery {
    text?: string;
    tags?: readonly string[];
    offset?: number;
    limit?: number;
}
export type CatalogTagNames = ReadonlyMap<string, CatalogText>;
export interface CatalogFacet {
    tag: string;
    name: string;
    count: number;
}
export interface CatalogPage<T> {
    total: number;
    facets: CatalogFacet[];
    items: T[];
    more: boolean;
}

export const catalogDefaultLimit = 30;

/** The name of a tag in one language: the data's own name when the deriver gave one, else the copy `assistant.catalogTag.<facet>.<value>`, else the tag itself. */
export function catalogTagName(tag: string, names: CatalogTagNames | undefined, language: string): string {
    const own = names?.get(tag);
    if (own) return language.startsWith('zh') ? own.zh : own.en;
    const key = 'assistant.catalogTag.' + tag.replace(':', '.');
    return hasMessage(key, language) ? t(key, {}, language) : tag;
}

/** A hand-written sentence of an entry whose data has none (containers, task devices, looks, level sentries): the copy
 *  `assistant.catalogSummary.<kind>.<id>` in both languages; the caller has both languages of `assistant` ready. */
export function catalogSummary(kind: string, id: string): {summary: CatalogText} | Record<string, never> {
    const key = 'assistant.catalogSummary.' + kind + '.' + id;
    return hasMessage(key, 'zh') && hasMessage(key, 'en') ? {summary: {zh: t(key, {}, 'zh'), en: t(key, {}, 'en')}} : {};
}

const haystacks = new WeakMap<object, string>();
function haystack(entry: CatalogEntry, names: CatalogTagNames | undefined): string {
    const cached = haystacks.get(entry);
    if (cached !== undefined) return cached;
    const english = [entry.name.en, ...(entry.aliases ?? [])].join(' ');
    const text = [
        entry.id,
        entry.name.zh,
        english,
        objectSearchWords(english),
        entry.summary?.zh ?? '',
        entry.summary?.en ?? '',
        ...entry.tags.flatMap(tag => [tag, catalogTagName(tag, names, 'zh'), catalogTagName(tag, names, 'en')])
    ]
        .join(' ')
        .toLocaleLowerCase();
    haystacks.set(entry, text);
    return text;
}

/** The rows that hold every word of `text` (id, both names, aliases, the object words of the English name, the summary and the tag names in
 *  both languages) and every tag of `tags`. `entryOf` reads a row as an entry, so a caller with its own row shape (the map's catalog reads)
 *  filters by the same rule. */
export function matchCatalog<T>(rows: readonly T[], entryOf: (row: T) => CatalogEntry, query: CatalogQuery, names?: CatalogTagNames): T[] {
    const words = (query.text ?? '').toLocaleLowerCase().split(/\s+/).filter(Boolean),
        tags = query.tags ?? [];
    if (!words.length && !tags.length) return [...rows];
    return rows.filter(row => {
        const entry = entryOf(row);
        if (!tags.every(tag => entry.tags.includes(tag))) return false;
        const text = haystack(entry, names);
        return words.every(word => text.includes(word));
    });
}

/** One page of a catalog: the matching rows, how many match, and the tags of the matching rows with their counts (the facets to narrow by). */
export function searchCatalog<T extends CatalogEntry>(
    entries: readonly T[],
    query: CatalogQuery,
    names: CatalogTagNames | undefined,
    language: string
): CatalogPage<T> {
    const matched = matchCatalog(entries, entry => entry, query, names);
    const counts = new Map<string, number>();
    for (const entry of matched) for (const tag of entry.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
    const offset = Math.max(0, query.offset ?? 0),
        limit = Math.min(Math.max(1, query.limit ?? catalogDefaultLimit), commandLimits.readPage);
    return {
        total: matched.length,
        facets: [...counts]
            .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
            .map(([tag, count]) => ({tag, name: catalogTagName(tag, names, language), count})),
        items: matched.slice(offset, offset + limit),
        more: offset + limit < matched.length
    };
}
