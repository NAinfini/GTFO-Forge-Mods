import {useEffect, useMemo, useRef, useState, useSyncExternalStore} from 'react';
import {useQuery, useQueryClient} from '@tanstack/react-query';
import type {MouseEvent} from 'react';
import {AudioLines, ChevronDown, Copy, Download, Info, MessageSquare, Play, RefreshCw, VolumeX, Zap, FileAudio, type LucideIcon} from 'lucide-react';
import type {Look} from '../../shared/visual/kinds.ts';
import {toneInk, toneSoft} from '../../shared/visual/tone.ts';
import {FilterChips, IconTile, ToneBadge} from '../../shared/visual/pieces.tsx';
import {audioSubcategories, audioSubcategoryOf} from './audio-subcategory.ts';
import {EmptyIllustration} from '../../shared/visual/empty-state.tsx';
import {Empty} from '../../shared/ui/empty.tsx';
import {Tooltip, TooltipContent, TooltipTrigger} from '../../shared/ui/tooltip.tsx';
import {Button, IconButton} from '../../shared/ui/button.tsx';
import {HelpPopover} from '../../shared/ui/help-popover.tsx';
import {Popover, PopoverContent, PopoverTrigger} from '../../shared/ui/popover.tsx';
import {SearchInput} from '../../shared/ui/search-input.tsx';
import {BrowseAside, BrowseCategories, BrowseCategorySelect, BrowseGroupHead, BrowseLayout, BrowseMain} from '../../shared/ui/browse-layout.tsx';
import {Pager} from '../../shared/ui/pager.tsx';
import {InlineNotice} from '../../shared/ui/inline-notice.tsx';
import {StatusPage} from '../../shared/ui/status-page.tsx';
import {LoadingRows} from '../../shared/ui/loading-state.tsx';
import {Skeleton} from '../../shared/ui/skeleton.tsx';
import {notify} from '../../shared/ui/toast.tsx';
import {cn} from '../../shared/lib/utils.ts';
import {downloadFile} from '../../shared/lib/model-downloads.ts';
import {formatSeconds} from '../../shared/i18n/format.ts';
import {languageTag, t, localized} from '../../shared/i18n/i18n.ts';
import {useLanguage} from '../../shared/i18n/use-language.ts';
import {useSession} from '../../shared/api/queries.ts';
import {endpoints} from '../../forge/api-contract.ts';
import type {AudioClip} from '../../forge/api-contract.ts';
import {audioEntryName, audioSearchNames, entryVariants, randomEntryVariant} from './audio-data.ts';
import {variantLabelText} from './audio-variant.ts';
import type {AudioEntry, AudioEntryReference} from './audio-data.ts';
import {
    audioBrowseCatalogQuery,
    audioBrowseSearchQuery,
    loadAudioBrowseEntry,
    type AudioBrowseCatalog,
    type AudioBrowseDetails,
    type AudioBrowseEntry,
    type AudioBrowseSearchEntry
} from './audio-browse-data.ts';
import {audioPlayback} from './audio-playback.ts';
import {audioCategoryLook} from './audio-looks.ts';
import {AudioPlayer} from './audio-player.tsx';
import {useAssistantPage} from '../../shared/editor/assistant/assistant-host.ts';
import {toolDone, toolRefused} from '../../shared/editor/assistant/assistant-workshop.ts';
import {errorMessage} from '../../forge/json.ts';
import {isMissingPack} from '../../forge/lib/data-resource.ts';

const pageSize = 12;
const tr = (key: string, values?: Record<string, unknown>) => t('audio.' + key, values);
/** 一条出处是什么：声音事件、对话预设，或者没有关联的录音。只有图标，徽章中性：出处种类不是分类，分类色只在试听方块和分类徽章上。 */
const kindIcons: Record<AudioEntry['kind'], LucideIcon> = {event: Zap, dialogue: MessageSquare, recording: FileAudio};
/** 一条声音的分类颜色与图标：未关联的录音没有分类。 */
const entryLook = (entry: Pick<AudioEntry, 'kind' | 'category'>): Look => audioCategoryLook(entry.kind === 'recording' ? 'recordings' : entry.category);
// Catalogue records carry an authored zh/en field; a field missing in the reader's language falls back to the other one.
const normalize = (value: string) => value.toLowerCase().replace(/[_-]+/g, ' ');
const kindLabel = (entry: Pick<AudioEntry, 'kind'>) => tr(entry.kind === 'dialogue' ? 'kindDialogue' : entry.kind === 'event' ? 'kindEvent' : 'kindRecording');
async function copyAudioText(value: string) {
    try {
        await navigator.clipboard.writeText(value);
        notify(tr('copied'), {type: 'success', id: 'audio-copy'});
    } catch {
        notify(tr('copyFailed'), {id: 'audio-copy'});
    }
}

/** 一段可以点了复制的文字：文字本身就是按钮，复制图标跟在它后面、不会单独折到下一行。 */
function CopyText({value, label, mono, ...data}: {value: string; label: string; mono?: boolean} & Record<`data-${string}`, string>) {
    return (
        <button
            type="button"
            data-slot="audio-copy-text"
            {...data}
            aria-label={label}
            title={label}
            onClick={() => void copyAudioText(value)}
            className={cn(
                '-mx-1 inline-flex max-w-full items-center gap-1 rounded-key px-1 text-left text-fg-2 hover:bg-hover hover:text-fg-1 pointer-coarse:min-h-touch',
                rowFocus
            )}
        >
            <span className={cn('min-w-0 [overflow-wrap:anywhere]', mono && 'font-mono tabular-nums')}>{value}</span>
            <Copy aria-hidden className="size-3 shrink-0 opacity-60" />
        </button>
    );
}

/**
 * 一条声音在游戏里的名字和编号：每个出处一行，「声音事件 名字 · 编号 123」。复制控件不在试听按钮里，复制不会开始播放。
 */
type ReferenceRow = {key: string; kind: string; icon: LucideIcon; name: string; id?: number};
const referenceRows = (
    refs: readonly Pick<AudioEntryReference, 'kind' | 'id' | 'name'>[],
    fallback: {key: string; kind: AudioEntry['kind']; name: string}
): ReferenceRow[] =>
    refs.length
        ? refs.map(ref => ({key: `${ref.kind}:${ref.id}`, kind: kindLabel(ref), icon: kindIcons[ref.kind], name: ref.name, id: ref.id}))
        : [{key: fallback.key, kind: kindLabel(fallback), icon: kindIcons[fallback.kind], name: fallback.name}];
/** 一段录音（一个版本）在游戏里挂在哪些对话预设和声音事件上：按录音自己的编号查目录。 */
type ReferenceEntry = {key: string; kind: AudioEntry['kind']; name: string; references: readonly Pick<AudioEntryReference, 'kind' | 'id' | 'name'>[]};
function EntryReferences({
    entry,
    rows = referenceRows(entry.references, entry),
    className,
    ...data
}: {entry: ReferenceEntry; rows?: ReferenceRow[]; className?: string} & Record<`data-${string}`, string>) {
    return (
        <div data-audio-references="" {...data} className={cn('grid min-w-0 gap-0.5 text-ui-sm text-fg-3', className)}>
            {rows.map(row => (
                <div key={row.key} data-audio-reference={row.id ?? ''} className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5">
                    <ToneBadge data-audio-reference-kind="" tone="neutral" icon={row.icon} className="py-0 text-label">
                        {row.kind}
                    </ToneBadge>
                    <CopyText data-audio-copy-name="" value={row.name} label={tr('copyNameOf', {name: row.name})} />
                    {row.id !== undefined && (
                        <span className="inline-flex min-w-0 items-center gap-2">
                            <span className="shrink-0">{tr('idLabel')}</span>
                            <CopyText data-audio-copy-id="" value={String(row.id)} label={tr('copyIdOf', {id: row.id})} mono />
                        </span>
                    )}
                </div>
            ))}
        </div>
    );
}

/** 播放条上的名字：最多两行；悬停看它在游戏里的全部出处和正在放的那段录音。 */
function TrackName({entry, recording}: {entry: AudioEntry; recording?: AudioClip}) {
    const facts = entry.references.length
        ? entry.references.map(ref => ({kind: kindLabel(ref), text: `${ref.name} · ${tr('idLabel')} ${ref.id}`}))
        : [{kind: kindLabel(entry), text: entry.name}];
    return (
        <Tooltip>
            <TooltipTrigger render={<span data-audio-track-label="" className="line-clamp-2 min-w-0 [overflow-wrap:anywhere]" />}>
                {audioEntryName(entry)}
            </TooltipTrigger>
            <TooltipContent icon={AudioLines} title={audioEntryName(entry)}>
                <ul data-audio-event-details="" className="m-0 grid list-none gap-2 p-0">
                    {facts.map(fact => (
                        <li key={fact.text} className="[overflow-wrap:anywhere]">
                            <span className="mb-0.5 block text-fg-3">{fact.kind}</span>
                            {fact.text}
                        </li>
                    ))}
                </ul>
                {recording && (
                    <p className="mt-2 [overflow-wrap:anywhere]">
                        <span className="mb-0.5 block text-fg-3">{tr('kindRecording')}</span>
                        <span data-audio-current-recording="">{recording.name}</span>
                    </p>
                )}
            </TooltipContent>
        </Tooltip>
    );
}
/** 一条声音在游戏里的名字和编号：行尾一个图标，点开是气泡，列表每行仍然只占一行。 */
function ReferencesPopover({name, rows, entry}: {name: string; rows?: ReferenceRow[]; entry: ReferenceEntry}) {
    return (
        <Popover>
            <PopoverTrigger
                data-audio-references-open=""
                aria-label={tr('gameNamesOf', {name})}
                render={<Button variant="ghost" size="icon-sm" className="shrink-0" />}
            >
                <Info />
            </PopoverTrigger>
            <PopoverContent align="end" className="w-[min(28rem,calc(100vw-2rem))]">
                <h4 className="m-0 mb-1.5 text-ui-sm font-medium text-fg-2">{tr('gameNames')}</h4>
                <EntryReferences entry={entry} rows={rows} />
            </PopoverContent>
        </Popover>
    );
}

/** The game's own names and numbers of a sound: its sound events, or the character lines that say it. */
const usedAs = (entry: AudioBrowseEntry, kind: 'event' | 'dialogue') => entry.references.filter(ref => ref.kind === kind).map(({id, name}) => ({id, name}));

function matches(localText: string, query: string, search: AudioBrowseSearchEntry | undefined) {
    if (!query) return true;
    return localText.includes(query) || !!search?.text.includes(query);
}

const rowFocus = 'outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-accent';
function LibrarySkeleton() {
    return (
        <div className="grid min-h-0 flex-1 grid-cols-[var(--ui-left-w)_minmax(0,1fr)] gap-6 max-[760px]:grid-cols-1">
            <div className="flex flex-col gap-2 max-[760px]:hidden">
                {Array.from({length: 8}, (_, index) => (
                    <Skeleton key={index} className="h-9" />
                ))}
            </div>
            <div className="flex flex-col gap-2">
                <Skeleton className="h-field" />
                <LoadingRows label={tr('loading')} count={8} />
            </div>
        </div>
    );
}

function Library({catalog}: {catalog: AudioBrowseCatalog}) {
    const language = useLanguage(),
        number = (value: number) => value.toLocaleString(languageTag(language));
    const session = useSession().data;
    const playback = audioPlayback(),
        state = useSyncExternalStore(playback.subscribe, playback.getListSnapshot),
        selected = state.clip;
    const [category, setCategory] = useState('all'),
        [subcategory, setSubcategory] = useState<string | null>(null),
        [search, setSearch] = useState(''),
        [page, setPage] = useState(0);
    // The choice as the page's own setters last set it, ahead of the render that shows it: the page commands' summary right after audio_search reads this.
    const choice = useRef({category: 'all', subcategory: null as string | null, search: ''});
    const [active, setActive] = useState<string | null>(null),
        [expanded, setExpanded] = useState<string | null>(null),
        [downloading, setDownloading] = useState(false);
    const [details, setDetails] = useState<ReadonlyMap<string, AudioBrowseDetails>>(() => new Map()),
        [detailErrors, setDetailErrors] = useState<ReadonlySet<string>>(() => new Set());
    const scroller = useRef<HTMLDivElement>(null),
        detailsRef = useRef(details),
        pendingDetails = useRef(new Map<string, Promise<AudioBrowseDetails>>()),
        selectionGeneration = useRef(0),
        alive = useRef(true);
    detailsRef.current = details;
    // The list follows the category order of the side list, then the name the reader sees in the reader's language.
    // A name that starts with a digit (「4 秒静音」) sorts after the worded names, so a page never opens on a technical clip.
    const indexed = useMemo(() => {
            const collator = new Intl.Collator(languageTag(language), {numeric: true, sensitivity: 'base'});
            const rank = new Map(catalog.categories.map((entry, index) => [entry.id, index])),
                digit = (name: string) => (/^\d/.test(name) ? 1 : 0);
            const ordered = catalog.entries
                .map(entry => ({entry, name: audioEntryName(entry), searchText: audioSearchNames(entry).map(normalize).join('\0')}))
                .sort(
                    (a, b) =>
                        (rank.get(a.entry.category) ?? rank.size) - (rank.get(b.entry.category) ?? rank.size) ||
                        digit(a.name) - digit(b.name) ||
                        collator.compare(a.name, b.name)
                );
            return {entries: ordered.map(item => item.entry), searchText: new Map(ordered.map(item => [item.entry.key, item.searchText]))};
        }, [catalog.entries, language]),
        entries = indexed.entries;
    const gameEntries = useMemo(() => entries.filter(entry => entry.kind !== 'recording'), [entries]);
    const query = normalize(search.trim()),
        searchCatalog = useQuery({...audioBrowseSearchQuery, enabled: !!query}),
        searchEntries = query ? searchCatalog.data?.entries : undefined;
    const inCategory = (entry: AudioBrowseEntry, id: string, sub: string | null) =>
        id === 'recordings'
            ? entry.kind === 'recording'
            : entry.kind !== 'recording' && (id === 'all' || entry.category === id) && (!sub || audioSubcategoryOf(entry.category, entry.name) === sub);
    const filtered = useMemo(
        () =>
            query && !searchEntries
                ? []
                : entries.filter(
                      entry => inCategory(entry, category, subcategory) && matches(indexed.searchText.get(entry.key) ?? '', query, searchEntries?.[entry.key])
                  ),
        [entries, indexed.searchText, category, subcategory, query, searchEntries]
    ); // eslint-disable-line react-hooks/exhaustive-deps
    // The main list holds what can be auditioned; an entry with nothing to play is always listed, with its reason, in the group after the last page.
    const playable = useMemo(() => filtered.filter(entry => entry.variantCount > 0), [filtered]);
    const silent = useMemo(() => filtered.filter(entry => entry.variantCount === 0), [filtered]);
    const pages = Math.max(1, Math.ceil(playable.length / pageSize)),
        current = Math.min(page, pages - 1),
        rows = playable.slice(current * pageSize, current * pageSize + pageSize);
    // Nothing is selected until the reader picks a row; the player says so instead of preloading a sound.
    // Leaving the page stops the shared preview.
    useEffect(() => {
        alive.current = true;
        return () => {
            alive.current = false;
            playback.pause();
        };
    }, [playback]);

    const label = (id: string) => {
        const found = catalog.categories.find(entry => entry.id === id);
        return found ? localized(found, language) : undefined;
    };
    const catalogCategory = (id: string) => ({look: audioCategoryLook(id), label: label(id) ?? ''});
    const titleOf = (category: string) =>
        category === 'all' ? tr('allSounds') : category === 'recordings' ? tr('unlinkedRecordings') : (label(category) ?? '');
    const categoryTitle = titleOf(category);
    const categoryCounts = useMemo(() => {
        const counts = new Map<string, number>();
        for (const entry of gameEntries) counts.set(entry.category, (counts.get(entry.category) ?? 0) + 1);
        return counts;
    }, [gameEntries]);
    const categoryItems = [
        {value: 'all', label: tr('allSounds'), count: gameEntries.length},
        ...catalog.categories.map(entry => ({value: entry.id, label: localized(entry, language), count: categoryCounts.get(entry.id) ?? 0})),
        {value: 'recordings', label: tr('unlinkedRecordings'), count: entries.length - gameEntries.length}
    ];
    // Reset while the old list is still laid out, before React commits the next results.
    // Only a different page starts at the top: skipping to the next sound on the same page leaves the list where it is.
    function changePage(value: number) {
        if (value !== current) scroller.current?.scrollTo({top: 0});
        setPage(value);
    }
    function resetList() {
        scroller.current?.scrollTo({top: 0});
        setPage(0);
        setExpanded(null);
    }
    function chooseCategory(id: string) {
        resetList();
        choice.current = {...choice.current, category: id, subcategory: null};
        setCategory(id);
        setSubcategory(null);
    }
    function chooseSubcategory(id: string | null) {
        resetList();
        choice.current = {...choice.current, subcategory: id};
        setSubcategory(id);
    }
    function changeSearch(value: string) {
        resetList();
        choice.current = {...choice.current, search: value};
        setSearch(value);
    }
    function playSource(entry: AudioEntry, clip: AudioClip) {
        setActive(entry.key);
        playback.selectClip(clip);
        playback.seek(0);
        return playback.playClip(clip);
    }
    function detailsFor(entry: AudioBrowseEntry) {
        const known = detailsRef.current.get(entry.key);
        if (known) return Promise.resolve(known);
        const pending = pendingDetails.current.get(entry.key);
        if (pending) return pending;
        setDetailErrors(current => {
            if (!current.has(entry.key)) return current;
            const next = new Set(current);
            next.delete(entry.key);
            return next;
        });
        const request = loadAudioBrowseEntry(entry)
            .then(result => {
                if (alive.current)
                    setDetails(current => {
                        const next = new Map(current);
                        next.set(entry.key, result);
                        return next;
                    });
                return result;
            })
            .catch(error => {
                if (alive.current) setDetailErrors(current => new Set(current).add(entry.key));
                throw error;
            })
            .finally(() => pendingDetails.current.delete(entry.key));
        pendingDetails.current.set(entry.key, request);
        return request;
    }
    async function select(entry: AudioBrowseEntry) {
        const generation = ++selectionGeneration.current;
        try {
            const detail = await detailsFor(entry);
            if (generation !== selectionGeneration.current) return;
            const variants = entryVariants(detail.entry),
                currentId = playback.getSnapshot().clip?.id,
                clip = randomEntryVariant(detail.entry, variants.some(candidate => candidate.id === currentId) ? currentId : undefined);
            if (clip) void playSource(detail.entry, clip);
        } catch {
            if (generation === selectionGeneration.current) notify(tr('loadFailed'), {id: 'audio-detail-load'});
        }
    }
    const activeIndex = playable.findIndex(entry => entry.key === active);
    function skip(offset: number) {
        const index = activeIndex + offset;
        if (index >= 0 && index < playable.length) {
            void select(playable[index]);
            changePage(Math.floor(index / pageSize));
        }
    }
    // The sound that starts playing is brought into view, whichever way it was chosen.
    useEffect(() => {
        if (active) scroller.current?.querySelector(`[data-audio-entry="${CSS.escape(active)}"]`)?.scrollIntoView({block: 'nearest'});
    }, [active, current]);
    const saveClip = (clip: AudioClip) =>
        downloadFile(`${endpoints.audio}/${clip.id}/download`, (clip.name.replace(/[^a-zA-Z0-9_.-]/g, '_').slice(0, 120) || clip.id) + '.ogg');
    async function download() {
        if (!selected || downloading) return;
        setDownloading(true);
        try {
            await saveClip(selected);
        } catch (error) {
            notify(errorMessage(error), {id: 'audio-download'});
        } finally {
            setDownloading(false);
        }
    }
    const activeEntry = active ? details.get(active)?.entry : undefined;
    const client = useQueryClient();
    // The page commands' tools: the same search, category, playing and download the page's own controls use.
    /** The sounds a search shows in a category, with the search catalog read first: the page's list filters the same way. */
    async function matching(words: string, id: string, sub: string | null) {
        const needle = normalize(words.trim()),
            found = needle ? (await client.fetchQuery(audioBrowseSearchQuery)).entries : undefined;
        return entries.filter(entry => inCategory(entry, id, sub) && matches(indexed.searchText.get(entry.key) ?? '', needle, found?.[entry.key]));
    }
    /** The recordings of a sound as its opened row numbers them: the parts of a sound made of parts, else its versions. */
    const numbered = (entry: AudioEntry) => (entry.parts.length ? entry.parts : entryVariants(entry));
    /** What a play or download call says about the recording it took: its number in the opened row, none for a sound of parts played whole. */
    const recordingFacts = (entry: AudioEntry, clip: AudioClip) => {
        const at = numbered(entry).findIndex(row => row.id === clip.id),
            label = entry.variantLabels?.[clip.id];
        return {
            sound: entry.key,
            name: audioEntryName(entry),
            ...(at < 0 ? {} : {version: at + 1}),
            ...(label ? {label: variantLabelText(label)} : {}),
            recording: clip.name,
            seconds: Math.round(clip.duration * 10) / 10
        };
    };
    /** The sound and version a call names, or why there is none. */
    async function named(input: Record<string, unknown>, line: string) {
        const entry = entries.find(row => row.key === input.sound);
        if (!entry) return {refused: toolRefused('NOT_FOUND', 'No such sound; find one with audio_search', line)};
        if (entry.variantCount === 0) return {refused: toolRefused('NOTHING_TO_PLAY', 'This sound has nothing to play', line)};
        const full = (await detailsFor(entry)).entry;
        if (typeof input.version !== 'number') return {full};
        const clip = numbered(full)[input.version - 1];
        return clip ? {full, clip} : {refused: toolRefused('NOT_FOUND', 'No such version; this sound has 1 to ' + numbered(full).length, line)};
    }
    useAssistantPage({
        page: 'audio',
        // Counted as audio_search counts, on the choice as last set and the search catalog awaited, not on the last render's list.
        summary: async () => {
            const {category, subcategory, search} = choice.current,
                count = (await matching(search, category, subcategory)).length;
            return (
                '[Open page]\nSound library, ' +
                gameEntries.length +
                ' sounds. ' +
                (normalize(search.trim()) ? 'Searching "' + search + '": ' + count + ' matches.' : titleOf(category) + ': ' + count + ' sounds.') +
                (selected ? (state.playing ? ' Playing: ' : ' Chosen, not playing: ') + selected.name + '.' : '') +
                '\n\n[Request]'
            );
        },
        data: () => ({query: search, category, subcategory, chosen: selected?.name ?? null, playing: state.playing}),
        run: async ({name, input}) => {
            const line = t('assistant.page.' + name.replace('_', '.'));
            if (name === 'audio_search') {
                const words = typeof input.query === 'string' ? input.query.trim() : '',
                    id = typeof input.category === 'string' ? input.category : 'all',
                    sub = typeof input.subcategory === 'string' ? input.subcategory : null,
                    subs = audioSubcategories(id);
                if (id !== 'all' && id !== 'recordings' && !catalog.categories.some(entry => entry.id === id))
                    return toolRefused(
                        'NOT_FOUND',
                        'No such category; the ids are ' + catalog.categories.map(entry => entry.id).join(', ') + ', recordings',
                        line
                    );
                if (sub && !subs.includes(sub))
                    return toolRefused(
                        subs.length ? 'NOT_FOUND' : 'BAD_ARGS',
                        subs.length
                            ? 'No such subcategory; ' + id + ' has ' + subs.join(', ')
                            : 'subcategory needs a category that is split further: ' +
                                  catalog.categories
                                      .filter(entry => audioSubcategories(entry.id).length)
                                      .map(entry => entry.id)
                                      .join(', '),
                        line
                    );
                chooseCategory(id);
                chooseSubcategory(sub);
                changeSearch(words);
                const hits = await matching(words, id, sub);
                const offset = typeof input.offset === 'number' ? input.offset : 0,
                    limit = typeof input.limit === 'number' ? input.limit : 20;
                return toolDone(
                    {
                        total: hits.length,
                        sounds: hits.slice(offset, offset + limit).map(entry => ({
                            key: entry.key,
                            name: audioEntryName(entry),
                            category: entry.category,
                            versions: entry.partCount || entry.variantCount,
                            ...(entry.partCount ? {parts: true} : {}),
                            seconds: Math.round(entry.duration * 10) / 10,
                            events: usedAs(entry, 'event'),
                            lines: usedAs(entry, 'dialogue')
                        })),
                        ...(id === 'all' ? {categories: catalog.categories.map(entry => ({id: entry.id, name: localized(entry, language)}))} : {}),
                        ...(subs.length && !sub ? {subcategories: subs.map(id => ({id, name: tr('subcategory.' + id)}))} : {})
                    },
                    line
                );
            }
            if (name === 'audio_play') {
                const {refused, full, clip = full && randomEntryVariant(full)} = await named(input, line);
                if (refused) return refused;
                ++selectionGeneration.current;
                await playSource(full, clip!);
                const now = playback.getSnapshot();
                if (now.error || now.clip?.id !== clip!.id)
                    return toolRefused(
                        'FAILED',
                        'The sound did not start. A browser plays sound only after the player has clicked once in the page; if they have, its file could not be read',
                        line
                    );
                return toolDone({playing: recordingFacts(full, clip!)}, line);
            }
            if (name === 'audio_stop') {
                const {clip, playing} = playback.getSnapshot();
                playback.pause();
                return toolDone({stopped: playing ? clip!.name : null}, line);
            }
            if (name === 'audio_download') {
                if (input.sound === undefined && input.version !== undefined) return toolRefused('BAD_ARGS', 'version needs sound', line);
                const {refused, full, clip = full ? entryVariants(full)[0] : selected} = input.sound === undefined ? {} : await named(input, line);
                if (refused) return refused;
                if (!clip) return toolRefused('NO_SELECTION', 'No sound was played yet; give sound (a key from audio_search)', line);
                if (!session) return toolRefused('SIGNED_OUT', 'The player needs to sign in to download', line, tr('downloadSignIn'));
                try {
                    await saveClip(clip);
                } catch (error) {
                    return toolRefused('FAILED', errorMessage(error), line, errorMessage(error));
                }
                return toolDone({downloaded: full ? recordingFacts(full, clip) : {recording: clip.name}}, line);
            }
            return toolRefused('UNKNOWN_COMMAND', 'Unknown tool ' + name, line);
        }
    });
    // 播放条上名字下面一行写它属于哪个分类；游戏里的名字和编号在名字的悬停说明里，不摆在主路径上。
    const trackMeta = activeEntry ? (activeEntry.kind === 'recording' ? tr('unlinkedRecordings') : label(activeEntry.category)) : undefined;
    const activeLook = activeEntry && entryLook(activeEntry);

    const categoryIcon = (id: string) => {
        const look = audioCategoryLook(id),
            Icon = look.icon;
        return <Icon className={toneInk[look.tone]} />;
    };
    const categoryOptions = categoryItems.map(item => ({value: item.value, label: item.label, count: number(item.count), icon: categoryIcon(item.value)}));
    const look = audioCategoryLook(category);
    const subcategoryItems = useMemo(() => {
        const counts = new Map<string, number>();
        for (const entry of gameEntries)
            if (entry.category === category) {
                const id = audioSubcategoryOf(category, entry.name);
                if (id) counts.set(id, (counts.get(id) ?? 0) + 1);
            }
        return audioSubcategories(category).map(id => ({
            value: id,
            label: tr('subcategory.' + id),
            icon: look.icon,
            tone: look.tone,
            count: counts.get(id) ?? 0
        }));
    }, [gameEntries, category, language, look]);
    return (
        <>
            <BrowseLayout
                name="audio"
                className="flex-1"
                aside={
                    <BrowseAside
                        label={tr('categoriesLabel')}
                        toolbar={
                            <SearchInput
                                id="audio-search"
                                value={search}
                                onValueChange={changeSearch}
                                label={tr('searchLabel')}
                                clearLabel={tr('clearSearch')}
                                placeholder={tr('searchPlaceholder')}
                            />
                        }
                    >
                        <BrowseCategories label={tr('categoriesLabel')} value={category} onChange={chooseCategory} items={categoryOptions.slice(0, 1)} />
                        <BrowseGroupHead className="mt-3 px-2" label={tr('categories')} />
                        <BrowseCategories label={tr('categories')} value={category} onChange={chooseCategory} items={categoryOptions.slice(1, -1)} />
                        <div className="mt-3 border-t border-line pt-2">
                            <BrowseCategories label={tr('unlinkedRecordings')} value={category} onChange={chooseCategory} items={categoryOptions.slice(-1)} />
                        </div>
                    </BrowseAside>
                }
            >
                <BrowseMain
                    aria-labelledby="audio-results-title"
                    icon={<IconTile icon={look.icon} tone={look.tone} size="xl" className="max-[760px]:size-10 max-[760px]:[&_svg]:size-5" />}
                    tone={look.tone}
                    title={categoryTitle}
                    titleId="audio-results-title"
                    count={
                        <>
                            <span data-audio-count="" data-playable={playable.length} data-total={filtered.length}>
                                {tr('count', {playable: number(playable.length), total: number(filtered.length)})}
                            </span>
                            <HelpPopover label={tr('helpLabel')}>{tr('help')}</HelpPopover>
                        </>
                    }
                    toolbar={
                        <>
                            {subcategoryItems.length > 0 && (
                                <FilterChips
                                    label={tr('subcategory.label')}
                                    items={subcategoryItems}
                                    value={subcategory}
                                    onChange={chooseSubcategory}
                                    all={{label: tr('subcategory.all'), count: subcategoryItems.reduce((sum, item) => sum + item.count, 0)}}
                                />
                            )}
                            <div className="hidden w-full gap-2 max-[760px]:grid">
                                <BrowseCategorySelect
                                    id="audio-category"
                                    label={tr('categories')}
                                    items={categoryOptions}
                                    value={category}
                                    onChange={chooseCategory}
                                />
                                <SearchInput
                                    id="audio-search-narrow"
                                    value={search}
                                    onValueChange={changeSearch}
                                    label={tr('searchLabel')}
                                    clearLabel={tr('clearSearch')}
                                    placeholder={tr('searchPlaceholder')}
                                />
                            </div>
                        </>
                    }
                    footer={
                        pages > 1 ? (
                            <Pager
                                mode="pages"
                                page={current}
                                pages={pages}
                                onPageChange={changePage}
                                label={tr('paginationLabel')}
                                previousLabel={tr('previousPage')}
                                nextLabel={tr('nextPage')}
                                pageLabel={index => tr('pageNumber', {page: index + 1})}
                            />
                        ) : (
                            <div className="h-3" />
                        )
                    }
                    bodyRef={scroller}
                    bodyLabel={tr('scrollLabel')}
                    bodyClassName="border-b border-line"
                >
                    {query && searchCatalog.isPending ? (
                        <div data-audio-search-state="loading" aria-busy="true" className="grid gap-2 p-4">
                            <Skeleton className="h-14" />
                            <Skeleton className="h-14" />
                            <Skeleton className="h-14" />
                        </div>
                    ) : query && searchCatalog.isError ? (
                        <div data-audio-search-state="error" className="p-4">
                            <InlineNotice
                                tone="danger"
                                title={tr('loadFailed')}
                                action={
                                    <Button variant="outline" size="sm" onClick={() => void searchCatalog.refetch()}>
                                        {tr('retry')}
                                    </Button>
                                }
                            />
                        </div>
                    ) : (
                        !rows.length && (
                            <Empty
                                icon={<EmptyIllustration art="audio" tone={look.tone} />}
                                className="m-4"
                                title={tr('empty.title')}
                                description={tr('empty.body')}
                                actions={
                                    <Button
                                        variant="secondary"
                                        size="sm"
                                        onClick={() => {
                                            changeSearch('');
                                            chooseCategory('all');
                                        }}
                                    >
                                        {tr('empty.clear')}
                                    </Button>
                                }
                            />
                        )
                    )}
                    {rows.length > 0 && (
                        <ul aria-label={tr('listLabel')} data-audio-list="" data-audio-search-state={query ? 'ready' : undefined} className="m-0 list-none p-0">
                            {rows.map(entry => {
                                const detail = details.get(entry.key);
                                return (
                                    <EntryRow
                                        key={entry.key}
                                        entry={entry}
                                        detail={detail}
                                        search={searchEntries?.[entry.key]}
                                        localSearch={indexed.searchText.get(entry.key) ?? ''}
                                        query={query}
                                        showCategory={category === 'all' ? catalogCategory(entry.category) : undefined}
                                        active={active === entry.key}
                                        playing={active === entry.key && state.playing}
                                        selectedId={selected?.id}
                                        open={expanded === entry.key}
                                        failed={detailErrors.has(entry.key)}
                                        onSelect={() => void select(entry)}
                                        onPlay={clip => {
                                            if (detail) void playSource(detail.entry, clip);
                                        }}
                                        onToggle={() => {
                                            if (expanded === entry.key) setExpanded(null);
                                            else {
                                                setExpanded(entry.key);
                                                void detailsFor(entry).catch(() => undefined /* 失败已记入 detailErrors，行内显示重试 */);
                                            }
                                        }}
                                        onRetry={() => void detailsFor(entry).catch(() => undefined /* 失败已记入 detailErrors，行内显示重试 */)}
                                    />
                                );
                            })}
                        </ul>
                    )}
                    {silent.length > 0 && current === pages - 1 && (
                        <section data-audio-silent="" aria-label={tr('silentGroupLabel')} className="border-t border-line bg-page">
                            <h3 className="m-0 flex min-h-touch items-center gap-3 px-3 text-ui text-fg-2">
                                <IconTile icon={VolumeX} tone="neutral" size="md" />
                                {tr('silentGroup', {count: number(silent.length)})}
                            </h3>
                            <ul id="audio-silent-events" className="m-0 list-none p-0">
                                {silent.map(entry => (
                                    <li
                                        key={entry.key}
                                        data-audio-entry={entry.key}
                                        className="grid gap-1.5 border-t border-line/60 py-2.5 pr-3 pl-14 max-[760px]:pl-3"
                                    >
                                        <span className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-0.5">
                                            <span data-audio-name="" className="min-w-0 text-ui font-medium text-fg-2 [overflow-wrap:anywhere]">
                                                {audioEntryName(entry)}
                                            </span>
                                            <span className="text-ui-sm text-fg-3">
                                                {tr(entry.silence === 'unrendered' ? 'silentReasonUnrendered' : 'silentReasonNoMedia')}
                                            </span>
                                        </span>
                                        <EntryReferences entry={entry} />
                                    </li>
                                ))}
                            </ul>
                        </section>
                    )}
                </BrowseMain>
            </BrowseLayout>
            <section aria-label={tr('playerLabel')} className="shrink-0 border-t border-line bg-panel">
                <AudioPlayer
                    track={
                        activeEntry && {
                            name: <TrackName entry={activeEntry} recording={selected ?? undefined} />,
                            meta: trackMeta,
                            icon: activeLook && <IconTile icon={activeLook.icon} tone={activeLook.tone} size="lg" className="max-[760px]:hidden" />,
                            action: selected ? (
                                <IconButton
                                    data-audio-download=""
                                    size="icon-sm"
                                    variant="ghost"
                                    className="mt-1"
                                    label={downloading ? tr('downloading') : tr('download')}
                                    icon={<Download />}
                                    disabled={downloading || !session}
                                    disabledReason={session ? undefined : tr('downloadSignIn')}
                                    onClick={download}
                                />
                            ) : null
                        }
                    }
                    onPrevious={() => skip(-1)}
                    onNext={() => skip(1)}
                    hasPrevious={activeIndex > 0}
                    hasNext={activeIndex >= 0 && activeIndex < playable.length - 1}
                />
            </section>
        </>
    );
}

/** 搜索命中的是游戏里的名字或编号、而不是读者看到的名字时，行里第二行写出命中的那一处，读者才知道它为什么在结果里。 */
function referenceHit(entry: AudioBrowseEntry, query: string, localSearch: string, search: AudioBrowseSearchEntry | undefined) {
    if (!query || localSearch.includes(query)) return undefined;
    const ref = entry.references.find(ref => normalize(ref.name).includes(query) || String(ref.id).includes(query));
    if (ref) return `${kindLabel(ref)} · ${ref.name}${String(ref.id).includes(query) ? ` · ${tr('idLabel')} ${ref.id}` : ''}`;
    const recording = search?.recordings.find(name => normalize(name).includes(query));
    return recording && `${tr('kindRecording')} · ${recording}`;
}

function EntryRow({
    entry,
    detail,
    search,
    query,
    localSearch,
    showCategory,
    active,
    playing,
    selectedId,
    open,
    failed,
    onSelect,
    onPlay,
    onToggle,
    onRetry
}: {
    entry: AudioBrowseEntry;
    detail?: AudioBrowseDetails;
    search?: AudioBrowseSearchEntry;
    query: string;
    localSearch: string;
    showCategory?: {look: Look; label: string};
    active: boolean;
    playing: boolean;
    selectedId?: string;
    open: boolean;
    failed: boolean;
    onSelect: () => void;
    onPlay: (clip: AudioClip) => void;
    onToggle: () => void;
    onRetry: () => void;
}) {
    const full = detail?.entry,
        variants = full ? entryVariants(full) : [],
        sequence = entry.partCount > 0,
        children = full ? (sequence ? full.parts : variants) : [],
        childCount = sequence ? entry.partCount : entry.variantCount,
        name = audioEntryName(entry);
    const listId = `audio-versions-${entry.key}`,
        look = entryLook(entry),
        hit = referenceHit(entry, query, localSearch, search);
    const toggleLabel =
        childCount > 1
            ? tr(sequence ? (open ? 'hidePartsOf' : 'showPartsOf') : open ? 'hideVersionsOf' : 'showVersionsOf', {name})
            : tr(open ? 'hideDetailsOf' : 'showDetailsOf', {name});
    // 整行都能点来试听；行里的展开按钮和展开后的复制各管各的。一行一条声音，游戏里的名字和编号收在展开里。
    const playFromRow = (event: MouseEvent<HTMLElement>) => {
        if (event.currentTarget.contains(event.target as Node) && !(event.target as HTMLElement).closest('button')) onSelect();
    };
    return (
        <li data-audio-entry={entry.key}>
            <div
                data-audio-entry-bar=""
                onClick={playFromRow}
                className={cn(
                    'relative grid min-h-12 cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 border-b border-line/60 py-1.5 pr-2 pl-3 transition-colors duration-(--ui-dur-fast) hover:bg-hover has-[:focus-visible]:bg-hover',
                    active && 'bg-accent-soft shadow-[inset_2px_0_var(--ui-accent)] hover:bg-accent-soft has-[:focus-visible]:bg-accent-soft',
                    open && !active && 'bg-raised'
                )}
            >
                <button
                    type="button"
                    data-slot="audio-row"
                    data-audio-row=""
                    aria-pressed={active}
                    aria-label={tr('playName', {name})}
                    onClick={onSelect}
                    className={cn('group/play flex min-h-9 min-w-0 items-center gap-3 rounded-control text-left text-ui text-fg-1', rowFocus)}
                >
                    {/* 试听键是这条声音所属分类颜色的方块（与左侧目录、抬头、播放条同色）；正在放的那一行换成琥珀（选中）。 */}
                    <span
                        aria-hidden="true"
                        className={cn(
                            'flex size-8 shrink-0 items-center justify-center rounded-control transition-transform duration-(--ui-dur-fast) group-hover/play:scale-105 motion-reduce:transition-none',
                            active ? 'bg-accent text-accent-contrast' : cn(toneSoft[look.tone], toneInk[look.tone])
                        )}
                    >
                        {playing ? <AudioLines className="size-4" /> : <Play className="size-3.5 fill-current" />}
                    </span>
                    <span className="grid min-w-0">
                        <span data-audio-name="" className={cn('min-w-0 truncate font-medium', active && 'font-semibold text-accent-soft-ink')}>
                            {name}
                        </span>
                        {hit && (
                            <span data-audio-hit="" className="min-w-0 truncate text-ui-sm text-fg-3">
                                {hit}
                            </span>
                        )}
                    </span>
                </button>
                <div className="flex items-center gap-2 justify-self-end">
                    {showCategory && (
                        <ToneBadge tone={showCategory.look.tone} icon={showCategory.look.icon} className="text-label max-[1050px]:hidden">
                            {showCategory.label}
                        </ToneBadge>
                    )}
                    <span data-audio-meta="" className="min-w-14 text-right font-mono text-ui-sm whitespace-nowrap text-fg-3 tabular-nums">
                        {childCount > 1 ? tr(sequence ? 'partCount' : 'versionCount', {count: childCount}) : formatSeconds(entry.duration)}
                    </span>
                    <ReferencesPopover name={name} entry={entry} />
                    <IconButton
                        data-audio-expand=""
                        size="icon-sm"
                        aria-expanded={open}
                        aria-controls={listId}
                        label={toggleLabel}
                        icon={<ChevronDown className={cn('transition-transform', open && 'rotate-180')} />}
                        onClick={onToggle}
                    />
                </div>
            </div>
            {open && (
                <div id={listId} data-audio-details="" className="grid gap-3 border-b border-line/60 bg-raised py-2.5 pr-3 pl-14 max-[760px]:pl-3">
                    {!full && !failed && <Skeleton data-audio-details-loading="" className="h-14" />}
                    {failed && (
                        <InlineNotice
                            tone="danger"
                            title={tr('loadFailed')}
                            action={
                                <Button variant="outline" size="sm" onClick={onRetry}>
                                    {tr('retry')}
                                </Button>
                            }
                        />
                    )}
                    {/* 每个版本（只有一个版本的声音也一样）：试听行、录音名的复制，下面一行是它挂着的对话预设和声音事件、名字和编号，各自能复制。 */}
                    {full && children.length > 0 && (
                        <ul data-audio-versions="" aria-label={tr(sequence ? 'partsOf' : 'versionsOf', {name})} className="m-0 grid list-none gap-1 p-0">
                            {children.map((clip, index) => {
                                const label = sequence ? undefined : full.variantLabels?.[clip.id];
                                return (
                                    <li
                                        key={clip.id}
                                        data-audio-version-item={clip.id}
                                        className={cn(
                                            'grid min-w-0 gap-0.5 rounded-control pb-1.5 hover:bg-hover has-[:focus-visible]:bg-hover',
                                            active &&
                                                selectedId === clip.id &&
                                                'bg-accent-soft shadow-[inset_2px_0_var(--ui-accent-ink)] hover:bg-accent-soft has-[:focus-visible]:bg-accent-soft'
                                        )}
                                    >
                                        <div className="flex min-w-0 items-center gap-1">
                                            <button
                                                type="button"
                                                data-slot="audio-version"
                                                data-audio-version={clip.id}
                                                aria-pressed={active && selectedId === clip.id}
                                                onClick={() => onPlay(clip)}
                                                className={cn(
                                                    'grid min-h-touch min-w-0 flex-1 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-control px-3 text-left text-ui-sm text-fg-2 hover:text-fg-1',
                                                    rowFocus,
                                                    active && selectedId === clip.id && 'font-semibold text-accent-soft-ink hover:text-accent-soft-ink'
                                                )}
                                            >
                                                <Play aria-hidden className="size-4 shrink-0" />
                                                <span data-audio-recording-name="" className="min-w-0 [overflow-wrap:anywhere]">
                                                    {label ? variantLabelText(label) : tr(sequence ? 'partNumber' : 'versionNumber', {n: index + 1})}
                                                </span>
                                                <span className="font-mono whitespace-nowrap tabular-nums text-fg-3">{formatSeconds(clip.duration)}</span>
                                            </button>
                                            <IconButton
                                                data-audio-copy-recording=""
                                                size="icon-sm"
                                                label={tr('copyNameOf', {name: clip.name})}
                                                icon={<Copy />}
                                                onClick={() => void copyAudioText(clip.name)}
                                            />
                                            <ReferencesPopover
                                                name={clip.name}
                                                entry={full}
                                                rows={referenceRows(detail.clipReferences(clip), {key: clip.id, kind: 'recording', name: clip.name})}
                                            />
                                        </div>
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                </div>
            )}
        </li>
    );
}

/** The /audio page: browse the published game audio by category, audition it and, signed in, download a clip. Sounds the reader uploads live in 社区作品 → 我的声音. */
export function AudioLibrary() {
    useLanguage();
    const catalog = useQuery({...audioBrowseCatalogQuery, throwOnError: isMissingPack});
    return (
        <main
            data-audio-library={catalog.isPending ? 'loading' : catalog.isError ? 'error' : 'ready'}
            aria-label={t('site.audio')}
            className="flex h-full min-h-0 w-full min-w-0 flex-col text-ui text-fg-1"
        >
            {catalog.data ? (
                <Library catalog={catalog.data} />
            ) : catalog.isError ? (
                <StatusPage
                    size="area"
                    kind="failed"
                    title={tr('loadFailed')}
                    actions={
                        <Button onClick={() => void catalog.refetch()}>
                            <RefreshCw />
                            {tr('retry')}
                        </Button>
                    }
                />
            ) : (
                <div className="mx-auto flex min-h-0 w-full max-w-[1760px] flex-1 flex-col px-6 pt-5 max-[1050px]:px-4 max-[760px]:px-3 max-[760px]:pt-3">
                    <LibrarySkeleton />
                </div>
            )}
        </main>
    );
}
