import {useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode} from 'react';
import {useQuery, useQueryClient} from '@tanstack/react-query';
import {useVirtualizer} from '@tanstack/react-virtual';
import {ExternalLink, Info, LoaderCircle, MessageSquare, Play, RotateCcw, Square, Upload} from 'lucide-react';
import {languageTag, t} from '../../shared/i18n/i18n.ts';
import {useLanguage} from '../../shared/i18n/use-language.ts';
import {DialogShellBody, openDialogShell} from '../../shared/editor/dialog-shell.tsx';
import {Button, IconButton} from '../../shared/ui/button.tsx';
import {SearchInput} from '../../shared/ui/search-input.tsx';
import {SelectField, type SelectItem} from '../../shared/ui/select.tsx';
import {ListRow} from '../../shared/ui/list-row.tsx';
import {Popover, PopoverContent, PopoverTrigger} from '../../shared/ui/popover.tsx';
import {Tabs, TabsList, TabsTrigger} from '../../shared/ui/tabs.tsx';
import {EmptyIllustration} from '../../shared/visual/empty-state.tsx';
import {Empty} from '../../shared/ui/empty.tsx';
import {contentLooks, statusLooks} from '../../shared/visual/kinds.ts';
import {toneInk} from '../../shared/visual/tone.ts';
import {audioCategoryLook} from './audio-looks.ts';
import {audioSubcategories, audioSubcategoryOf} from './audio-subcategory.ts';
import {InlineNotice} from '../../shared/ui/inline-notice.tsx';
import {Skeleton} from '../../shared/ui/skeleton.tsx';
import {cn} from '../../shared/lib/utils.ts';
import {failureText} from '../../shared/api/community-resources.ts';
import {saveToAudioLibrary} from '../../shared/storage/audio-library.ts';
import type {CommunityAudioResource, GraphAudioPurpose} from '../../forge/api-contract.ts';
import {CustomSoundError, type CustomSound} from '../../forge/custom-sound.ts';
import type {AudioSource, ResourceReference} from '../../forge/resource-contracts.ts';
import {audioCatalogQuery} from './audio-data.ts';
import {audioPlayback} from './audio-playback.ts';
import {audioLibraryQuery} from './audio-library-query.ts';
import {CustomSoundPlayer} from './custom-sound-player.tsx';
import {communitySoundReference, downloadCommunityAudio} from './community-audio-download.ts';
import {CommunityResourceList} from '../../shared/ui/community-resource-list.tsx';
import {
    allAudioCategories,
    audioCatalog,
    audioCategoryName,
    audioIdFromValue,
    audioPurposeKinds,
    audioPurposePool,
    audioSelectionId,
    filterAudioOptions,
    loopingAudio,
    resolveAudioSelection,
    stoppableAudio,
    uncategorizedAudioCategory,
    type AudioOption
} from './audio-selection.ts';

export type AudioPickerTab = 'game' | 'mine' | 'community';
/** What the reader chose: a game sound by its id, or a custom sound that the work will carry together with where it came from. */
export type AudioPick = {kind: 'game'; id: number} | {kind: 'sound'; sound: CustomSound; source: AudioSource};

export interface AudioPickerDialogOptions {
    /** The purpose decides the game list and the id a game sound is stored in. A custom sound is always a sound that plays. */
    purpose?: GraphAudioPurpose;
    /** The name the parameter gives the audio it asks for; the dialog never shows a code id. */
    name?: string;
    /** The game sound the parameter holds now. */
    value?: number;
    signal: AbortSignal;
    /** Which tabs this parameter accepts; with one tab the tab strip is not drawn. Default: game sounds only. */
    tabs?: readonly AudioPickerTab[];
    /** The tab that opens first. */
    tab?: AudioPickerTab;
    /** The audio packs the work already carries, so the "mine" tab can list the ones the device library no longer holds. */
    carried?: readonly CustomSound[];
    /** The custom sound the parameter holds now. */
    chosen?: ResourceReference;
}

/** One picked value returned to the parameter that opened the dialog, or null when cancelled. Every editor opens this one picker. */
export function showAudioPickerDialog({signal, ...options}: AudioPickerDialogOptions): Promise<AudioPick | null> {
    return openDialogShell<AudioPick>(signal, (finish, own) => <AudioPicker {...options} finish={finish} signal={own} />, {
        size: 'lg',
        className: 'h-[min(56rem,calc(100dvh-2rem))] sm:max-w-[760px]'
    });
}

const tr = (key: string, values?: Record<string, unknown>) => t('audioPicker.' + key, values);
const clipText = (key: string, values?: Record<string, unknown>) => t('customAudio.' + key, values);
const optionId = (key: string) => 'audio-option-' + key.replace(/[^a-zA-Z0-9_-]/g, '-');
const seconds = (value: number) => value.toFixed(1);
const clipFailure = (error: unknown) => (error instanceof CustomSoundError ? clipText('error.' + error.code) : failureText(error));
const sizeText = (bytes: number) => `${Math.max(1, Math.round(bytes / 1024))} KB`;

/** What the active tab offers the footer: the label it reports, why it cannot be used yet, and how to produce the pick. */
interface Selection {
    label: string;
    disabledReason?: string;
    resolve: () => Promise<AudioPick> | AudioPick;
}
interface PanelProps {
    active: boolean;
    onSelect: (tab: AudioPickerTab, selection: Selection | null) => void;
    choose: () => void;
}

/** What the catalogue states about a row, in the order an author weighs them. */
function optionTags(option: AudioOption): string[] {
    return [
        loopingAudio(option) ? tr('loop') : '',
        option.positioning === '3d' ? tr('placement') : '',
        // Both facts are the catalogue saying nothing: the row reports the gap instead of
        // reading it as a 2D sound or as a sound that can be stopped.
        option.kind === 'event' && option.positioning === undefined ? tr('unknownPlacement') : '',
        loopingAudio(option) && !stoppableAudio(option) ? tr('cannotStop') : '',
        option.kind === 'dialogue' ? tr('byCharacter') : '',
        option.previews.length > 1 ? tr('versions', {count: option.previews.length}) : '',
        option.previews.length ? '' : tr('noPreview')
    ].filter(Boolean);
}

// Defaults must be stable: a fresh array per render would change every panel's selection and loop.
const defaultTabs: readonly AudioPickerTab[] = ['game'],
    noSounds: readonly CustomSound[] = [];
const tabLooks = {game: contentLooks.audio, mine: statusLooks.local, community: contentLooks.community} as const;

function AudioPicker({
    purpose = 'sound',
    name,
    value,
    tabs = defaultTabs,
    tab,
    carried = noSounds,
    chosen,
    finish
}: Omit<AudioPickerDialogOptions, 'purpose'> & {purpose?: GraphAudioPurpose; finish: (value: AudioPick | null) => void}) {
    useLanguage();
    const first = tab && tabs.includes(tab) ? tab : tabs[0]!;
    const [active, setActive] = useState<AudioPickerTab>(first),
        [visited, setVisited] = useState<ReadonlySet<AudioPickerTab>>(() => new Set([first]));
    const [selections, setSelections] = useState<Partial<Record<AudioPickerTab, Selection | null>>>({}),
        [busy, setBusy] = useState(false),
        [failure, setFailure] = useState<string | null>(null);
    const select = useCallback(
        (which: AudioPickerTab, selection: Selection | null) =>
            setSelections(current => (current[which] === selection ? current : {...current, [which]: selection})),
        []
    );
    const current = selections[active] ?? null;
    async function apply() {
        if (!current || busy || current.disabledReason) return;
        setBusy(true);
        setFailure(null);
        try {
            finish(await current.resolve());
        } catch (error) {
            setFailure(clipFailure(error));
        } finally {
            setBusy(false);
        }
    }
    const applyRef = useRef(apply);
    applyRef.current = apply;
    const choose = useCallback(() => void applyRef.current(), []);
    const visit = (next: AudioPickerTab) => {
        setActive(next);
        setVisited(set => (set.has(next) ? set : new Set(set).add(next)));
        setFailure(null);
    };
    const panel = (which: AudioPickerTab, content: ReactNode) =>
        tabs.includes(which) && visited.has(which) ? (
            <div
                key={which}
                hidden={active !== which}
                data-audio-picker-panel={which}
                className={cn('min-h-0 flex-1 flex-col gap-3', active === which ? 'flex' : 'hidden')}
            >
                {content}
            </div>
        ) : null;
    return (
        <DialogShellBody
            title={tr('title')}
            description={name ? tr('for', {name}) : undefined}
            bodyClassName="flex min-h-0 flex-col gap-3"
            note={
                <span className="block min-w-0 truncate text-left text-fg-2 max-sm:hidden" data-audio-picked={current?.label ?? ''}>
                    {current ? tr('picked', {name: current.label}) : tr('nothingPicked')}
                </span>
            }
            primary={{
                label: tr('apply'),
                disabled: !current || busy || !!current.disabledReason,
                disabledReason: current?.disabledReason,
                onClick: () => void apply(),
                data: {'data-audio-apply': '', 'data-audio-picker': purpose}
            }}
        >
            {tabs.length > 1 && (
                <Tabs value={active} onValueChange={value => visit(value as AudioPickerTab)} className="shrink-0">
                    <TabsList aria-label={tr('tabsLabel')}>
                        {tabs.map(which => {
                            const look = tabLooks[which],
                                Icon = look.icon;
                            return (
                                <TabsTrigger key={which} value={which} data-audio-picker-tab={which}>
                                    <Icon className={toneInk[look.tone]} />
                                    {tr('tab.' + which)}
                                </TabsTrigger>
                            );
                        })}
                    </TabsList>
                </Tabs>
            )}
            {failure && <InlineNotice tone="danger" title={clipText('failed')} description={failure} />}
            {panel('game', <GamePanel active={active === 'game'} purpose={purpose} value={value} onSelect={select} choose={choose} finish={finish} />)}
            {panel('mine', <MinePanel active={active === 'mine'} carried={carried} chosen={chosen} onSelect={select} choose={choose} />)}
            {panel('community', <CommunityPanel active={active === 'community'} chosen={chosen} onSelect={select} choose={choose} />)}
        </DialogShellBody>
    );
}

// ---- game sounds ----

function GamePanel({
    active,
    purpose,
    value,
    onSelect,
    choose,
    finish
}: PanelProps & {purpose: GraphAudioPurpose; value?: number; finish: (value: AudioPick | null) => void}) {
    const language = useLanguage();
    const catalog = useQuery(audioCatalogQuery);
    const playback = audioPlayback(),
        playing = useSyncExternalStore(playback.subscribe, playback.getSnapshot);
    const [query, setQuery] = useState(''),
        [category, setCategory] = useState(allAudioCategories),
        [subcategory, setSubcategory] = useState(allAudioCategories),
        [picked, setPicked] = useState<string | null>(null);
    const scroller = useRef<HTMLDivElement>(null);
    // Display names come from the reader's language, so the options are rebuilt, and ordered by that name, on a switch.
    const options = useMemo(() => {
        const collator = new Intl.Collator(languageTag(language), {numeric: true, sensitivity: 'base'});
        return catalog.data ? audioCatalog(catalog.data).sort((a, b) => collator.compare(a.displayName, b.displayName)) : [];
    }, [catalog.data, language]);
    const pool = useMemo(() => audioPurposePool(options, purpose), [options, purpose]);
    // A dialogue and a voice line name a PlayerDialog id, which the clip categories do not index.
    const categorized = audioPurposeKinds(purpose).includes('event');
    const subcategoryIds = categorized ? audioSubcategories(category) : [];
    const rows = useMemo(() => {
        const found = filterAudioOptions(options, purpose, {query, ...(categorized ? {category} : {})});
        return subcategoryIds.length && subcategory !== allAudioCategories
            ? found.filter(option => audioSubcategoryOf(category, option.name) === subcategory)
            : found;
    }, [options, purpose, query, category, subcategory, subcategoryIds.length, categorized]);
    const initial = useMemo(() => resolveAudioSelection(options, purpose, audioIdFromValue(value))?.key ?? null, [options, purpose, value]);
    const activeKey = picked ?? initial,
        current = pool.find(option => option.key === activeKey);
    const activeIndex = rows.findIndex(option => option.key === activeKey);
    const virtualizer = useVirtualizer({
        count: rows.length,
        getScrollElement: () => scroller.current,
        estimateSize: () => 40,
        overscan: 12,
        getItemKey: index => rows[index].key
    });
    const selection = useMemo(
        (): Selection | null => (current ? {label: current.displayName, resolve: () => ({kind: 'game', id: audioSelectionId(current, purpose)})} : null),
        [current, purpose]
    );
    useEffect(() => {
        onSelect('game', selection);
    }, [selection, onSelect]);

    const categoryItems = useMemo((): SelectItem[] => {
        if (!catalog.data || !categorized) return [];
        const count = (id: string) => pool.filter(option => (id === uncategorizedAudioCategory ? !option.category : option.category === id)).length;
        return [
            {value: allAudioCategories, label: tr('allCategories'), hint: pool.length},
            ...catalog.data.categories
                .map(record => ({value: record.id, label: audioCategoryName(catalog.data, record.id, language), hint: count(record.id)}))
                .filter(item => item.hint > 0),
            // An entry the publication could not classify is still an entry, so it gets its own choice.
            ...(pool.some(option => !option.category)
                ? [{value: uncategorizedAudioCategory, label: tr('uncategorized'), hint: count(uncategorizedAudioCategory)}]
                : [])
        ];
    }, [catalog.data, categorized, pool, language]);

    // The authored value opens scrolled to its row, once the list first has rows.
    const opened = useRef(false);
    useEffect(() => {
        if (opened.current || !rows.length || !active) return;
        opened.current = true;
        if (activeIndex >= 0) virtualizer.scrollToIndex(activeIndex, {align: 'center'});
    }, [rows, activeIndex, virtualizer, active]);
    // A new search or category starts at the top of its own results.
    useEffect(() => {
        if (opened.current) virtualizer.scrollToOffset(0);
    }, [query, category, virtualizer]);
    // Closing the dialog ends its audition; nothing auditioned here outlives the picker.
    useEffect(() => () => playback.pause(), [playback]);

    const mine = (option: AudioOption) => !!playing.clip && option.previews.some(clip => clip.id === playing.clip!.id);
    function audition(option: AudioOption) {
        const clips = option.previews;
        if (!clips.length) return;
        setPicked(option.key);
        if (mine(option) && (playing.playing || playing.loading)) {
            playback.pause();
            return;
        }
        // A failed clip is retried as itself; otherwise each press moves on to the next recorded version.
        const at = mine(option) ? clips.findIndex(clip => clip.id === playing.clip!.id) : -1;
        const clip = at < 0 ? clips[0] : playing.error ? clips[at] : clips[(at + 1) % clips.length];
        playback.selectClip(clip);
        playback.seek(0);
        void playback.playClip(clip);
    }
    function move(step: number) {
        if (!rows.length) return;
        const index = Math.max(0, Math.min(rows.length - 1, activeIndex < 0 ? (step > 0 ? 0 : rows.length - 1) : activeIndex + step));
        setPicked(rows[index].key);
        virtualizer.scrollToIndex(index, {align: 'auto'});
    }
    /** The search field and the list share one set of keys, so an author can type, arrow down and press Enter without leaving the field. */
    function onKeyDown(event: KeyboardEvent, inList: boolean) {
        const steps: Record<string, number> = {ArrowDown: 1, ArrowUp: -1, PageDown: 10, PageUp: -10, ...(inList ? {Home: -rows.length, End: rows.length} : {})};
        if (event.key in steps) {
            event.preventDefault();
            move(steps[event.key]);
            return;
        }
        if (event.key === 'Enter' && current) {
            event.preventDefault();
            choose();
            return;
        }
        if (inList && event.key === ' ' && current) {
            event.preventDefault();
            audition(current);
        }
    }

    const listId = 'audio-picker-options',
        data = catalog.data,
        ready = !!data;
    return (
        <>
            <div className={cn('grid gap-2', categorized && 'sm:grid-cols-[minmax(0,1fr)_minmax(0,15rem)]')}>
                <SearchInput
                    value={query}
                    onValueChange={setQuery}
                    label={tr('searchLabel')}
                    clearLabel={tr('clearSearch')}
                    placeholder={tr('searchPlaceholder')}
                    autoFocus={active}
                    role="combobox"
                    aria-expanded
                    aria-controls={listId}
                    aria-activedescendant={current && activeIndex >= 0 ? optionId(current.key) : undefined}
                    onKeyDown={event => onKeyDown(event, false)}
                />
                {categorized ? (
                    <SelectField
                        searchable
                        label={tr('categoryLabel')}
                        items={categoryItems.length ? categoryItems : [{value: allAudioCategories, label: tr('allCategories')}]}
                        value={category}
                        onValueChange={value => {
                            setCategory(value);
                            setSubcategory(allAudioCategories);
                        }}
                        disabled={!ready}
                    />
                ) : null}
                {subcategoryIds.length > 0 ? (
                    <SelectField
                        label={t('audio.subcategory.label')}
                        items={[
                            {value: allAudioCategories, label: t('audio.subcategory.all')},
                            ...subcategoryIds.map(id => ({value: id, label: t('audio.subcategory.' + id)}))
                        ]}
                        value={subcategory}
                        onValueChange={setSubcategory}
                        disabled={!ready}
                    />
                ) : null}
            </div>
            {catalog.isError ? (
                <InlineNotice
                    tone="danger"
                    title={tr('notLoaded')}
                    action={
                        <Button variant="outline" size="sm" onClick={() => void catalog.refetch()}>
                            {tr('retry')}
                        </Button>
                    }
                />
            ) : !data ? (
                <div
                    className="flex min-h-0 flex-1 flex-col gap-1 overflow-hidden rounded-control border border-line p-1"
                    role="status"
                    aria-label={tr('loading')}
                >
                    {Array.from({length: 12}, (_, index) => (
                        <Skeleton key={index} className="h-10 shrink-0" />
                    ))}
                </div>
            ) : !rows.length ? (
                <Empty
                    icon={<EmptyIllustration art="audio" tone="audio" />}
                    className="min-h-0 flex-1"
                    title={tr('noMatch')}
                    actions={
                        <Button
                            variant="destructive"
                            size="sm"
                            onClick={() => {
                                setQuery('');
                                setCategory(allAudioCategories);
                            }}
                        >
                            {tr('clearFilters')}
                        </Button>
                    }
                />
            ) : (
                <div
                    ref={scroller}
                    id={listId}
                    role="listbox"
                    tabIndex={0}
                    aria-label={tr('listLabel')}
                    data-audio-options=""
                    aria-activedescendant={current && activeIndex >= 0 ? optionId(current.key) : undefined}
                    onKeyDown={event => onKeyDown(event, true)}
                    className="min-h-0 flex-1 overflow-y-auto overscroll-contain rounded-control border border-line bg-panel outline-none [overflow-anchor:none] focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-1 focus-visible:outline-accent"
                >
                    <div role="presentation" className="relative w-full" style={{height: virtualizer.getTotalSize()}}>
                        {virtualizer.getVirtualItems().map(item => {
                            const option = rows[item.index],
                                own = mine(option),
                                sounding = own && (playing.playing || playing.loading),
                                failed = own && playing.error;
                            const categoryName =
                                option.kind === 'dialogue' ? '' : option.category ? audioCategoryName(data, option.category, language) : tr('uncategorized');
                            const tags = optionTags(option),
                                length = option.previews[0]?.duration;
                            // 每行前面是它所属分类的图标和颜色（与音频库同一套）；对话预设是对话气泡，用角色台词的颜色。
                            const look =
                                    option.kind === 'dialogue' ? {icon: MessageSquare, tone: 'audio-dialogue' as const} : audioCategoryLook(option.category),
                                Icon = look.icon;
                            return (
                                <ListRow
                                    key={item.key}
                                    render={<div role="option" id={optionId(option.key)} data-index={item.index} ref={virtualizer.measureElement} />}
                                    selected={option.key === activeKey}
                                    data-audio-option={option.key}
                                    data-audio-playing={sounding ? '' : undefined}
                                    style={{position: 'absolute', top: 0, left: 0, transform: `translateY(${item.start}px)`}}
                                    className="cursor-default rounded-none border-b border-line/60 py-0.5 pr-1"
                                    onClick={() => setPicked(option.key)}
                                    onDoubleClick={() => finish({kind: 'game', id: audioSelectionId(option, purpose)})}
                                    icon={<Icon className={toneInk[look.tone]} />}
                                    title={<span data-audio-name="">{option.displayName}</span>}
                                    secondary={categoryName}
                                    trailing={
                                        <>
                                            {tags.length ? <span className="max-w-[22ch] truncate max-sm:hidden">{tags.join(' · ')}</span> : null}
                                            {length ? (
                                                <span
                                                    className={cn(
                                                        'min-w-[4.5rem] text-right font-mono tabular-nums whitespace-nowrap',
                                                        sounding && 'text-accent-ink'
                                                    )}
                                                >
                                                    {sounding
                                                        ? tr('progress', {elapsed: seconds(Math.min(playing.time, length)), seconds: seconds(length)})
                                                        : tr('duration', {seconds: seconds(length)})}
                                                </span>
                                            ) : null}
                                            <OptionDetails
                                                option={option}
                                                purpose={purpose}
                                                focusable={option.key === activeKey}
                                                onOpen={() => setPicked(option.key)}
                                            />
                                            <IconButton
                                                size="icon-sm"
                                                variant={sounding ? 'outline' : 'ghost'}
                                                tabIndex={-1}
                                                aria-pressed={sounding}
                                                data-audio-preview=""
                                                className={cn(sounding && 'text-accent-ink', failed && 'text-danger')}
                                                disabled={!option.previews.length}
                                                label={
                                                    !option.previews.length
                                                        ? tr('noPreview')
                                                        : sounding
                                                          ? tr('stop', {name: option.displayName})
                                                          : failed
                                                            ? tr('retryPreview', {name: option.displayName})
                                                            : tr('play', {name: option.displayName})
                                                }
                                                icon={
                                                    sounding ? (
                                                        playing.loading ? (
                                                            <LoaderCircle className="animate-spin" />
                                                        ) : (
                                                            <Square className="fill-current" />
                                                        )
                                                    ) : failed ? (
                                                        <RotateCcw />
                                                    ) : (
                                                        <Play />
                                                    )
                                                }
                                                onClick={event => {
                                                    event.stopPropagation();
                                                    audition(option);
                                                }}
                                                onDoubleClick={event => event.stopPropagation()}
                                            />
                                        </>
                                    }
                                />
                            );
                        })}
                    </div>
                </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-ui-sm text-fg-3">
                <span role="status" data-audio-count={rows.length}>
                    {ready ? tr('matches', {total: rows.length}) : tr('loading')}
                </span>
                <span>{tr('previewHint')}</span>
            </div>
        </>
    );
}

/** The catalogue facts of one game sound: a popover on the row, so the list keeps one line per sound. */
function OptionDetails({option, purpose, focusable, onOpen}: {option: AudioOption; purpose: GraphAudioPurpose; focusable: boolean; onOpen: () => void}) {
    return (
        <Popover>
            <PopoverTrigger
                data-audio-details=""
                aria-label={tr('detailsOf', {name: option.displayName})}
                tabIndex={focusable ? 0 : -1}
                render={
                    <Button
                        variant="ghost"
                        size="icon-sm"
                        onClick={event => {
                            event.stopPropagation();
                            onOpen();
                        }}
                        onKeyDown={event => event.stopPropagation()}
                        onDoubleClick={event => event.stopPropagation()}
                    />
                }
            >
                <Info />
            </PopoverTrigger>
            <PopoverContent align="end" className="w-72" data-audio-selected-details={option.key}>
                <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-ui-sm text-fg-2">
                    <dt className="text-fg-3">{tr('sourceKind')}</dt>
                    <dd className="m-0">{t(option.kind === 'dialogue' ? 'audio.kindDialogue' : 'audio.kindEvent')}</dd>
                    <dt className="text-fg-3">{tr('originalName')}</dt>
                    <dd className="m-0 break-all" data-audio-original-name="">
                        {option.name}
                    </dd>
                    <dt className="text-fg-3">{t('audio.idLabel')}</dt>
                    <dd className="m-0 font-mono tabular-nums" data-audio-original-id="">
                        {option.id}
                    </dd>
                    {purpose === 'stop' && (
                        <>
                            <dt className="text-fg-3">{tr('stopEvent')}</dt>
                            <dd className="m-0 break-all" data-audio-stop-identity="">
                                {[option.stopName, option.stopEvent].filter(value => value !== undefined).join(' · ')}
                            </dd>
                        </>
                    )}
                </dl>
            </PopoverContent>
        </Popover>
    );
}

// ---- custom sounds saved on this device ----

const packSecondary = (sound: CustomSound, extra: string[]) =>
    [sizeText(sound.bytes), clipText('duration', {seconds: seconds(sound.seconds)}), ...extra].filter(Boolean).join(' · ');

function MinePanel({active, carried, chosen, onSelect}: PanelProps & {carried: readonly CustomSound[]; chosen?: ResourceReference}) {
    useLanguage();
    const library = useQuery({...audioLibraryQuery, enabled: active}),
        client = useQueryClient();
    const [search, setSearch] = useState(''),
        [picked, setPicked] = useState<string | null>(chosen?.id ?? null),
        [failure, setFailure] = useState<string | null>(null);
    const rows = useMemo(() => {
        const stored = library.data?.clips ?? [],
            ids = new Set(stored.map(custom => custom.reference.id));
        return [
            ...stored.map(custom => ({custom, stored: true})),
            ...carried.filter(custom => !ids.has(custom.reference.id)).map(custom => ({custom, stored: false}))
        ];
    }, [library.data, carried]);
    const needle = search.trim().toLocaleLowerCase(),
        shown = rows.filter(row => row.custom.name.toLocaleLowerCase().includes(needle));
    const current = rows.find(row => row.custom.reference.id === picked)?.custom;
    const selection = useMemo(
        (): Selection | null => (current ? {label: current.name, resolve: () => ({kind: 'sound', sound: current, source: 'mine'})} : null),
        [current]
    );
    useEffect(() => {
        onSelect('mine', selection);
    }, [selection, onSelect]);
    async function keep(custom: CustomSound) {
        try {
            await saveToAudioLibrary(custom);
            await client.invalidateQueries({queryKey: audioLibraryQuery.queryKey});
        } catch (error) {
            setFailure(clipFailure(error));
        }
    }
    if (library.isPending)
        return (
            <div className="grid gap-1" role="status" aria-label={clipText('loading')}>
                {Array.from({length: 5}, (_, index) => (
                    <Skeleton key={index} className="h-10" />
                ))}
            </div>
        );
    if (library.error)
        return (
            <InlineNotice
                tone="danger"
                title={clipText('libraryUnavailable', {reason: library.error.message})}
                action={
                    <Button variant="outline" size="sm" onClick={() => void library.refetch()}>
                        {tr('retry')}
                    </Button>
                }
            />
        );
    if (!rows.length)
        return (
            <Empty
                icon={<EmptyIllustration art="audio" tone="audio" />}
                className="min-h-0 flex-1"
                title={clipText('picker.mineEmpty')}
                actions={
                    <Button
                        variant="secondary"
                        size="sm"
                        nativeButton={false}
                        render={<a href="/community#sounds" target="_blank" rel="noopener" data-audio-go-upload="" />}
                    >
                        <Upload />
                        {clipText('picker.goUpload')}
                        <ExternalLink />
                    </Button>
                }
            />
        );
    return (
        <>
            <SearchInput
                value={search}
                onValueChange={setSearch}
                label={tr('searchLabel')}
                clearLabel={tr('clearSearch')}
                placeholder={clipText('searchPlaceholder')}
            />
            {failure && <InlineNotice tone="danger" title={clipText('failed')} description={failure} />}
            {!shown.length ? (
                <Empty
                    icon={<EmptyIllustration art="search" tone="neutral" />}
                    className="min-h-0 flex-1"
                    title={tr('noMatch')}
                    actions={
                        <Button variant="secondary" size="sm" onClick={() => setSearch('')}>
                            {tr('clearSearch')}
                        </Button>
                    }
                />
            ) : (
                <ul
                    role="listbox"
                    aria-label={clipText('title')}
                    className="m-0 min-h-0 flex-1 list-none overflow-y-auto overscroll-contain rounded-control border border-line bg-panel p-0"
                >
                    {shown.map(({custom, stored}) => {
                        const key = custom.reference.id,
                            isChosen = chosen?.id === key;
                        return (
                            <li key={key} role="presentation" data-audio-clip-option={key} data-selected={picked === key || undefined}>
                                <ListRow
                                    selected={picked === key}
                                    className="cursor-default rounded-none border-b border-line/60 py-0.5 pr-1"
                                    onClick={() => setPicked(key)}
                                    render={
                                        <div
                                            role="option"
                                            tabIndex={0}
                                            aria-selected={picked === key}
                                            onKeyDown={event => {
                                                if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
                                                    event.preventDefault();
                                                    setPicked(key);
                                                }
                                            }}
                                        />
                                    }
                                    icon={<statusLooks.local.icon className={toneInk.neutral} />}
                                    title={custom.name}
                                    secondary={packSecondary(custom, [isChosen ? clipText('chosen') : '', stored ? '' : clipText('onlyInWork')])}
                                    trailing={
                                        <>
                                            {!stored && (
                                                <Button
                                                    size="xs"
                                                    variant="outline"
                                                    onClick={event => {
                                                        event.stopPropagation();
                                                        void keep(custom);
                                                    }}
                                                >
                                                    {clipText('keep')}
                                                </Button>
                                            )}
                                            <CustomSoundPlayer sound={custom} />
                                        </>
                                    }
                                />
                            </li>
                        );
                    })}
                </ul>
            )}
            {library.data.unreadable.length > 0 && (
                <p className="m-0 text-ui-sm text-fg-3">{clipText('unreadable', {count: library.data.unreadable.length})}</p>
            )}
        </>
    );
}

// ---- community custom sounds ----

function CommunityPanel({active, chosen, onSelect}: PanelProps & {chosen?: ResourceReference}) {
    useLanguage();
    const [search, setSearch] = useState(''),
        [current, setCurrent] = useState<CommunityAudioResource | null>(null);
    // The sound's bytes come down once it is picked, so it can be auditioned before the work copies it.
    const downloaded = useQuery({
        queryKey: ['community-audio-sound', current?.id, current?.revision],
        queryFn: ({signal}) => downloadCommunityAudio(current!, signal),
        enabled: active && !!current,
        staleTime: Infinity
    });
    const sound = downloaded.data;
    const selection = useMemo(
        (): Selection | null =>
            current
                ? {
                      label: current.name,
                      disabledReason: !sound ? clipText('loading') : undefined,
                      resolve: () => ({kind: 'sound', sound: communitySoundReference(sound!, current), source: 'community'})
                  }
                : null,
        [current, sound]
    );
    useEffect(() => {
        onSelect('community', selection);
    }, [selection, onSelect]);
    return (
        <>
            <SearchInput
                value={search}
                onValueChange={setSearch}
                label={t('community.audioSearch')}
                clearLabel={tr('clearSearch')}
                placeholder={t('community.audioSearch')}
            />
            <CommunityResourceList
                kind="audio"
                search={search}
                enabled={active}
                label={t('community.category.audio')}
                empty={search.trim() ? tr('noMatch') : clipText('picker.communityEmpty')}
                selected={current?.id ?? chosen?.id ?? null}
                onSelect={setCurrent}
                detail={item => [item.author, sizeText(item.bytes), chosen?.id === item.id ? clipText('chosen') : ''].filter(Boolean).join(' · ')}
            />
            {downloaded.error && <InlineNotice tone="danger" title={clipText('failed')} description={clipFailure(downloaded.error)} />}
            {sound && (
                <div className="flex justify-end">
                    <CustomSoundPlayer sound={sound} />
                </div>
            )}
        </>
    );
}
