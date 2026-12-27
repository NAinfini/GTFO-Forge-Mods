import {queryOptions} from '@tanstack/react-query';
import {audioCatalogSchema, type AudioCatalog, type AudioClip, type AudioReference} from '../../forge/api-contract.ts';
import {hasMessage, t} from '../../shared/i18n/i18n.ts';
import type {CatalogEntry, CatalogText} from '../../forge/lib/catalog-entry.ts';
import {readPublicData} from '../../forge/public-data.ts';
import {queryClient} from '../../shared/lib/query-client.ts';
import {assetPaths, audioContentFile} from '../../forge/asset-paths.ts';
export const audioSource = (clip: AudioClip) => `/${audioContentFile(clip.contentHash)}`;
async function fetchAudioCatalog(signal?: AbortSignal): Promise<AudioCatalog> {
    return audioCatalogSchema.parse(await readPublicData(`${assetPaths.catalogs}/audio.json`, signal));
}
/**
 * The published audio catalogue, read once per session through the application's QueryClient.
 * The read consumes the query's AbortSignal, so the audio page leaving mid-read cancels it; the
 * picker and the logic inspector read the same cache through loadAudioCatalog().
 */
// The publication does not change while the site is open, so the catalogue is kept for the whole session (no gc timer).
export const audioCatalogQuery = queryOptions({
    queryKey: ['audio-catalog'],
    queryFn: ({signal}) => fetchAudioCatalog(signal),
    staleTime: Infinity,
    gcTime: Infinity
});
export function loadAudioCatalog() {
    return queryClient.fetchQuery(audioCatalogQuery);
}
export type AudioEntryReference = AudioReference & {kind: 'event' | 'dialogue'};
export interface AudioEntry {
    key: string;
    kind: 'event' | 'dialogue' | 'recording';
    name: string;
    references: AudioEntryReference[];
    clips: AudioClip[];
    previews: AudioClip[];
    parts: AudioClip[];
    category: string;
    ordered?: boolean;
    variantLabels?: Record<string, string[]>;
}
// A published name is a Wwise event name, which is an id rather than a word
// (`AdrenalineEquip`). Every entry carries a name in each language instead
// (`site/locales/*/audioNames.ts`, written by `Tools/Audio/audio_names.py`), and that
// name is what a reader sees. The catalogue name stays the identity: the tests, the
// catalogue itself and every log line keep using it.
const nameKey = (group: string) => `audioName.${group}`;
/** A published entry names its own id `key`; a catalogue group names it `id`. */
const entryIdentity = (entry: {id?: string; key?: string}) => entry.id ?? entry.key ?? '';
/** The name to show for one published entry, in the reader's language. */
export function audioEntryName(entry: {id?: string; key?: string; name: string}) {
    const key = nameKey(entryIdentity(entry));
    const text = t(key);
    return text === key ? entry.name.replace(/_/g, ' ') : text;
}
/** Every name a search may match: the reader's name, the other language and the published name. */
export function audioSearchNames(entry: {id?: string; key?: string; name: string}) {
    const identity = entryIdentity(entry);
    return [entry.name, entry.name.replace(/_/g, ' '), t(nameKey(identity), {}, 'en'), t(nameKey(identity), {}, 'zh')];
}
export function audioEntries(catalog: AudioCatalog): AudioEntry[] {
    const clips = new Map(catalog.clips.map(clip => [clip.id, clip])),
        previews = new Map(catalog.previews.map(clip => [clip.id, clip]));
    const events = new Map(catalog.events.map(ref => [ref.id, ref])),
        dialogues = new Map(catalog.dialogues.map(ref => [ref.id, ref]));
    const unique = (items: AudioClip[]) => [...new Map(items.map(clip => [clip.contentHash, clip])).values()];
    return catalog.groups
        .map(group => {
            const refs: AudioEntryReference[] = [
                ...group.referenceIds.map(id =>
                    group.kind === 'event' ? {...events.get(id)!, kind: 'event' as const} : {...dialogues.get(id)!, kind: 'dialogue' as const}
                ),
                ...(group.eventIds ?? []).map(id => ({...events.get(id)!, kind: 'event' as const}))
            ];
            return {
                key: group.id,
                kind: group.kind,
                name: group.name,
                references: refs,
                category: group.category,
                ordered: group.ordered,
                variantLabels: group.variantLabels,
                clips: [...new Set(group.clipIds ?? refs.flatMap(ref => ref.clipIds))].map(id => clips.get(id)!),
                previews: unique((group.previewIds ?? refs.flatMap(ref => ref.previewIds ?? [])).map(id => previews.get(id)!)),
                parts: (group.partIds ?? []).map(id => previews.get(id)!)
            };
        })
        .sort((a, b) => a.name.localeCompare(b.name));
}
export const entryVariants = (entry: AudioEntry): AudioClip[] =>
    entry.kind === 'recording' ? [...new Map(entry.clips.map(clip => [clip.contentHash, clip])).values()] : entry.previews;
// An entry the publication marked as ordered is a series: the first item is the one the
// author means, so it does not change between clicks. Everything else keeps the random
// variant the Wwise container itself would choose.
export function randomEntryVariant(entry: AudioEntry, excludeId?: string): AudioClip | undefined {
    const variants = entryVariants(entry);
    if (entry.ordered) return variants[0];
    const choices = excludeId && variants.length > 1 ? variants.filter(clip => clip.id !== excludeId) : variants;
    return choices[Math.floor(Math.random() * choices.length)];
}

/** 内容库的声音（关卡事件「播放声音」的 `SoundID`）：每个发布的 Wwise 事件一条，id 就是事件编号——原版关卡数据里 178 个 SoundID 有 168 个
 *  正是这份目录的事件编号（另 10 个不在发布的目录里），所以列出的编号游戏认。名字是音频库的叫法，两种语言；
 *  标签 `category:<分类>`、`sound:loop`、`sound:2d|3d`（发布时确认不了的就不写）。 */
export function soundCatalogEntries(catalog: AudioCatalog): {entries: CatalogEntry[]; tagNames: Map<string, CatalogText>} {
    const tagNames = new Map(catalog.categories.map(row => ['category:' + row.id, {zh: row.zh, en: row.en}] as const));
    const events = new Map(catalog.events.map(row => [row.id, row])),
        seen = new Set<number>(),
        entries: CatalogEntry[] = [];
    for (const group of catalog.groups) {
        if (group.kind !== 'event') continue;
        for (const id of [...group.referenceIds, ...(group.eventIds ?? [])]) {
            const event = events.get(id);
            if (!event || seen.has(id)) continue;
            seen.add(id);
            const key = nameKey(group.id),
                named = (language: string) => (hasMessage(key, language) ? t(key, {}, language) : event.name.replace(/_/g, ' '));
            entries.push({
                kind: 'sounds',
                id: String(id),
                name: {zh: named('zh'), en: named('en')},
                tags: ['category:' + event.category, ...(event.loop ? ['sound:loop'] : []), ...(event.positioning ? ['sound:' + event.positioning] : [])],
                aliases: [event.name],
                facts: {
                    soundId: id,
                    ...(event.loop === undefined ? {} : {loop: event.loop}),
                    ...(event.stopEvent === undefined ? {} : {stopSoundId: event.stopEvent}),
                    ...(event.positioning ? {positioning: event.positioning} : {}),
                    preview: !!event.previewIds?.length
                },
                use: 'event_set field soundId on a play-sound event (event_add type 5)'
            });
        }
    }
    return {entries, tagNames};
}
