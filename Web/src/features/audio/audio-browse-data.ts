import {queryOptions} from '@tanstack/react-query';
import {audioCatalogSchema, type AudioCategory, type AudioClip} from '../../forge/api-contract.ts';
import {assertForgeJson, isRecord, isFiniteNumber} from '../../forge/json.ts';
import {loadDataResource} from '../../forge/lib/data-resource.ts';
import {audioBrowseShardCount} from '../../forge/lib/data-resource-paths.ts';
import {queryClient} from '../../shared/lib/query-client.ts';
import {audioEntries, audioEntryName, type AudioEntry, type AudioEntryReference} from './audio-data.ts';
import {formatVersion} from '../../forge/forge-version.ts';

const format = 'forge-audio-browse';
const integer = (value: unknown): value is number => isFiniteNumber(value) && Number.isSafeInteger(value);
const invalid = (): never => {
    throw Error('AUDIO_BROWSE_CATALOG_INVALID');
};

export interface AudioBrowseEntry extends Pick<AudioEntry, 'key' | 'kind' | 'name' | 'category' | 'ordered'> {
    references: Pick<AudioEntryReference, 'kind' | 'id' | 'name'>[];
    shard: number;
    variantCount: number;
    partCount: number;
    duration: number;
    silence?: 'no-media' | 'unrendered';
}
export interface AudioBrowseCatalog {
    categories: AudioCategory[];
    entries: AudioBrowseEntry[];
}
export interface AudioBrowseSearchEntry {
    text: string;
    recordings: string[];
}
interface AudioBrowseSearch {
    entries: Record<string, AudioBrowseSearchEntry>;
}
export interface AudioBrowseDetails {
    entry: AudioEntry;
    clipReferences: (clip: AudioClip) => AudioEntryReference[];
}

function header(value: unknown) {
    assertForgeJson(value, 'audio browse catalog');
    if (!isRecord(value) || value.format !== format || value.version !== formatVersion || value.sourceVersion !== formatVersion) return invalid();
    return value;
}
function readEntry(value: unknown): AudioBrowseEntry {
    if (
        !isRecord(value) ||
        typeof value.key !== 'string' ||
        (value.kind !== 'event' && value.kind !== 'dialogue' && value.kind !== 'recording') ||
        typeof value.name !== 'string' ||
        typeof value.category !== 'string' ||
        !Array.isArray(value.references) ||
        !integer(value.shard) ||
        value.shard < 0 ||
        value.shard >= audioBrowseShardCount ||
        !integer(value.variantCount) ||
        value.variantCount < 0 ||
        !integer(value.partCount) ||
        value.partCount < 0 ||
        !isFiniteNumber(value.duration) ||
        value.duration < 0 ||
        (value.ordered !== undefined && value.ordered !== true) ||
        (value.silence !== undefined && value.silence !== 'no-media' && value.silence !== 'unrendered')
    )
        return invalid();
    return {
        key: value.key,
        kind: value.kind,
        name: value.name,
        category: value.category,
        references: value.references.map(readReference),
        shard: value.shard,
        variantCount: value.variantCount,
        partCount: value.partCount,
        duration: value.duration,
        ...(value.ordered === true ? {ordered: true} : {}),
        ...(value.silence === undefined ? {} : {silence: value.silence})
    };
}
function readList(value: unknown): AudioBrowseCatalog {
    const source = header(value);
    if (!Array.isArray(source.categories) || !Array.isArray(source.entries)) return invalid();
    const categories = audioCatalogSchema.parse({
        format: 'infini-gtfo-audio',
        version: formatVersion,
        categories: source.categories,
        clips: [],
        previews: [],
        events: [],
        dialogues: [],
        groups: [],
        bytes: 0
    }).categories;
    const entries = source.entries.map(readEntry),
        keys = new Set<string>();
    for (const entry of entries) {
        if (keys.has(entry.key)) return invalid();
        keys.add(entry.key);
    }
    return {categories, entries};
}
function readReference(value: unknown): Pick<AudioEntryReference, 'kind' | 'id' | 'name'> {
    if (!isRecord(value) || (value.kind !== 'event' && value.kind !== 'dialogue') || !integer(value.id) || typeof value.name !== 'string') return invalid();
    return {kind: value.kind, id: value.id, name: value.name};
}
function readSearch(value: unknown): AudioBrowseSearch {
    const source = header(value);
    if (!isRecord(source.entries)) return invalid();
    const entries: Record<string, AudioBrowseSearchEntry> = {};
    for (const [key, item] of Object.entries(source.entries)) {
        if (!isRecord(item) || typeof item.text !== 'string' || !Array.isArray(item.recordings) || !item.recordings.every(value => typeof value === 'string'))
            return invalid();
        entries[key] = {text: item.text, recordings: [...item.recordings]};
    }
    return {entries};
}
async function readDetails(shard: number, signal?: AbortSignal) {
    if (!integer(shard) || shard < 0 || shard >= audioBrowseShardCount) return invalid();
    const name = `data/audio/browse/audio-details-${String(shard).padStart(2, '0')}.json`;
    const catalog = await loadDataResource(name, audioCatalogSchema.parse, signal),
        events = new Map(catalog.events.map(reference => [reference.id, {...reference, kind: 'event' as const}])),
        dialogues = new Map(catalog.dialogues.map(reference => [reference.id, {...reference, kind: 'dialogue' as const}]));
    const references = new Map<string, AudioEntryReference[]>();
    for (const clip of [...catalog.clips, ...catalog.previews])
        references.set(clip.id, [...clip.dialogueIds.flatMap(id => dialogues.get(id) ?? []), ...clip.eventIds.flatMap(id => events.get(id) ?? [])]);
    return new Map(
        audioEntries(catalog).map(entry => [
            entry.key,
            {entry, clipReferences: (clip: AudioClip) => references.get(clip.id) ?? []} satisfies AudioBrowseDetails
        ])
    );
}

export const audioBrowseCatalogQuery = queryOptions({
    queryKey: ['audio-browse', 'list'],
    queryFn: ({signal}) => loadDataResource('data/audio/browse/audio-list.json', readList, signal),
    staleTime: Infinity,
    gcTime: Infinity
});
/** The small list is enough wherever only names are wanted: every event and dialogue of the full catalogue is one of its references. */
export const loadAudioBrowseCatalog = () => queryClient.fetchQuery(audioBrowseCatalogQuery);
/** Every event of the list by its published name, with its id and the name a reader sees (named through the entry it belongs to). */
export function audioBrowseEvents(catalog: AudioBrowseCatalog) {
    const events = new Map<string, {id: number; displayName: string}>();
    for (const entry of catalog.entries)
        for (const reference of entry.references)
            if (reference.kind === 'event' && !events.has(reference.name))
                events.set(reference.name, {id: reference.id, displayName: audioEntryName({id: entry.key, name: reference.name})});
    return events;
}
export const audioBrowseSearchQuery = queryOptions({
    queryKey: ['audio-browse', 'search'],
    queryFn: ({signal}) => loadDataResource('data/audio/browse/audio-search.json', readSearch, signal),
    staleTime: Infinity,
    gcTime: Infinity
});
const audioBrowseDetailsQuery = (shard: number) =>
    queryOptions({queryKey: ['audio-browse', 'details', shard], queryFn: ({signal}) => readDetails(shard, signal), staleTime: Infinity, gcTime: Infinity});
export async function loadAudioBrowseEntry(entry: AudioBrowseEntry) {
    const found = (await queryClient.fetchQuery(audioBrowseDetailsQuery(entry.shard))).get(entry.key);
    if (!found) throw Error('AUDIO_BROWSE_CATALOG_INVALID');
    return found;
}
