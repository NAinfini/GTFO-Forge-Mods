import {useLayoutEffect, useMemo, useRef, useState} from 'react';
import {useQuery, useQueryClient} from '@tanstack/react-query';
import {useVirtualizer} from '@tanstack/react-virtual';
import {Button} from '../../shared/ui/button.tsx';
import {SearchInput} from '../../shared/ui/search-input.tsx';
import {Skeleton} from '../../shared/ui/skeleton.tsx';
import {ToggleGroup, ToggleGroupItem} from '../../shared/ui/toggle-group.tsx';
import {Empty} from '../../shared/ui/empty.tsx';
import {Box} from 'lucide-react';
import {languageTag, t} from '../../shared/i18n/i18n.ts';
import {useLanguage} from '../../shared/i18n/use-language.ts';
import {categoryGroups} from '../../forge/review-catalog.ts';
import {modelSubcategories, modelSubcategory, subcategoryLabelKey} from '../../forge/model-subcategory.ts';
import type {LibraryCard} from '../../forge/library-cards.ts';
import {FilterChips, IconTile} from '../../shared/visual/pieces.tsx';
import {EmptyIllustration} from '../../shared/visual/empty-state.tsx';
import {libraryCatalogQuery, modelUseBlocked, rememberListView, takeListView, type LibraryCatalog as Catalog} from './library-data.ts';
import {categoryLabel, categoryLook, LoadFailed} from './library-look.tsx';
import {ModelCard} from './model-card.tsx';
import {LibraryFilterButton, LibraryFilterChips} from './library-filters.tsx';
import {libraryFilterCounts, matchesLibraryFilters, type LibraryFilterId} from '../../forge/model-library-filter.ts';
import {loadRoomComponentCatalog} from '../../forge/room/room-component-catalog.ts';
import {loadNativeModelParts} from '../../forge/model-parts-library.ts';
import {isMissingPack} from '../../forge/lib/data-resource.ts';
import {errorMessage} from '../../forge/json.ts';
import {BrowseAside, BrowseCategories, BrowseCategorySelect, BrowseLayout, BrowseMain, type BrowseCategoryItem} from '../../shared/ui/browse-layout.tsx';
import {useAssistantPage} from '../../shared/editor/assistant/assistant-host.ts';
import {toolDone, toolRefused} from '../../shared/editor/assistant/assistant-workshop.ts';

// /models：原版模型库。左边目录（搜索、四段大类、分类与数量），右边满宽的卡片网格。
// 点卡片进这个模型的详情页 `/models/<模型标识>`；从详情后退回来时，分类、搜索和滚动位置原样还在。
// 手机（≤760）目录收成顶部下拉加搜索，网格两列。默认显示全部模型；搜索框旁的筛选按钮是作者主动点开的（预制件、功能件、技术件、碰撞），已选条件显示为可移除的小标签。

const allSearchResults = '__all-search-results__';
const groupShort: Record<string, string> = {
    'review.categoryGroup.charactersEnemies': 'review.lib.groupShort.charactersEnemies',
    'review.categoryGroup.equipmentItems': 'review.lib.groupShort.equipmentItems',
    'review.categoryGroup.roomsEnvironment': 'review.lib.groupShort.roomsEnvironment',
    'review.categoryGroup.technicalSourceAssets': 'review.lib.groupShort.technicalSourceAssets'
};
const PHONE_BELOW = 760;
const noIds: ReadonlySet<string> = new Set();
// 房间零件目录里分类为功能的原生模型；读不出来时「功能件」没有可选的卡，其余筛选照常。
const functionalIdsQuery = {
    queryKey: ['library', 'functional-ids'],
    staleTime: Infinity,
    gcTime: Infinity,
    queryFn: async ({signal}: {signal: AbortSignal}): Promise<ReadonlySet<string>> =>
        new Set(
            (await loadRoomComponentCatalog(signal)).flatMap(entry =>
                entry.source.kind === 'native' && entry.class === 'functional' ? [entry.source.assetId] : []
            )
        )
};

/** The cards a search matches: its words in the card's search text or its name. Empty words match every card. */
export function searchCards(catalog: Catalog, cards: readonly LibraryCard[], needle: string): LibraryCard[] {
    return needle ? cards.filter(card => catalog.search.get(card.id)!.includes(needle) || card.label.toLocaleLowerCase().includes(needle)) : [...cards];
}
/** One page of cards for page commands: id, name, category and the workshop that can start a work from it. Reads the native parts. */
function cardPage(cards: readonly LibraryCard[], input: Record<string, unknown>) {
    const offset = typeof input.offset === 'number' ? Math.max(0, input.offset) : 0,
        limit = typeof input.limit === 'number' ? Math.min(60, Math.max(1, input.limit)) : 20;
    return {
        total: cards.length,
        offset,
        items: cards.slice(offset, offset + limit).map(card => {
            const room = card.category === 'room' || card.category === 'grouped-room';
            return {
                id: card.id,
                name: card.label,
                category: card.category,
                ...(room ? {workshop: 'room'} : modelUseBlocked(card.category, card.id, card.available) ? {} : {workshop: 'model'})
            };
        })
    };
}

type GalleryRow = {kind: 'category'; category: string; count: number} | {kind: 'cards'; key: string; cards: LibraryCard[]};

interface GalleryProps {
    cards: LibraryCard[];
    grouped: boolean;
    scroller: React.RefObject<HTMLDivElement | null>;
    phone: boolean;
    /** 从详情后退回来：先滚回原处，再把焦点还给刚才打开的那张卡。 */
    restore: {scrollTop: number | null; opened: string} | null;
    onOpen: (card: LibraryCard) => void;
}
function Gallery({cards, grouped, scroller, phone, restore, onOpen}: GalleryProps) {
    const language = useLanguage(),
        grid = useRef<HTMLDivElement>(null);
    const [layout, setLayout] = useState({width: 0, margin: 0});
    useLayoutEffect(() => {
        const node = grid.current!,
            measure = () => setLayout({width: node.clientWidth, margin: node.offsetTop});
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(node);
        return () => observer.disconnect();
    }, []);
    const gap = phone ? 12 : 16,
        minimum = 176,
        maximum = 300;
    // 卡少的分类不在右边留一大片空：卡片放宽到最多 300，把一行铺满。
    const fit = Math.max(1, Math.floor((layout.width + gap) / (minimum + gap)));
    const columns = phone ? 2 : !grouped && cards.length < fit ? Math.max(cards.length, Math.ceil((layout.width + gap) / (maximum + gap))) : fit;
    const rows = useMemo<GalleryRow[]>(() => {
        const chunk = (values: LibraryCard[], key: string) =>
            Array.from({length: Math.ceil(values.length / columns)}, (_, index) => ({
                kind: 'cards' as const,
                key: key + ':' + index,
                cards: values.slice(index * columns, index * columns + columns)
            }));
        if (!grouped) return chunk(cards, 'all');
        const byCategory = new Map<string, LibraryCard[]>();
        for (const card of cards) {
            const values = byCategory.get(card.category) ?? [];
            values.push(card);
            byCategory.set(card.category, values);
        }
        const order = categoryGroups.flatMap(entry => entry.ids).filter(id => byCategory.has(id));
        return order.flatMap(category => [
            {kind: 'category' as const, category, count: byCategory.get(category)!.length},
            ...chunk(byCategory.get(category)!, 'category:' + category)
        ]);
    }, [cards, columns, grouped]);
    const cardWidth = layout.width ? (layout.width - gap * (columns - 1)) / columns : 200;
    const virtualizer = useVirtualizer({
        count: rows.length,
        getScrollElement: () => scroller.current,
        estimateSize: index => (rows[index]?.kind === 'category' ? 44 : cardWidth + 64 + gap),
        overscan: 2,
        scrollMargin: layout.margin,
        getItemKey: index => {
            const row = rows[index]!;
            return row.kind === 'category' ? 'heading:' + row.category : row.key;
        }
    });
    const restored = useRef(false);
    useLayoutEffect(() => {
        if (!restore || restored.current || !layout.width || !scroller.current) return;
        restored.current = true;
        if (restore.scrollTop !== null) scroller.current.scrollTop = restore.scrollTop;
        else {
            const index = rows.findIndex(row => row.kind === 'cards' && row.cards.some(card => card.id === restore.opened));
            if (index >= 0) virtualizer.scrollToIndex(index, {align: 'center'});
        }
        requestAnimationFrame(() =>
            requestAnimationFrame(() =>
                grid.current?.querySelector<HTMLElement>(`[data-model-card="${CSS.escape(restore.opened)}"]`)?.focus({preventScroll: true})
            )
        );
    }, [layout.width > 0]);
    return (
        <div ref={grid} data-library-gallery="" className="relative w-full [overflow-anchor:none]" style={{height: virtualizer.getTotalSize()}}>
            {virtualizer.getVirtualItems().map(item => {
                const row = rows[item.index]!;
                const style = {transform: `translateY(${item.start - virtualizer.options.scrollMargin}px)`};
                if (row.kind === 'category')
                    return (
                        <div
                            key={item.key}
                            data-index={item.index}
                            ref={virtualizer.measureElement}
                            className="absolute top-0 left-0 w-full pb-2"
                            style={style}
                        >
                            <h3 className="m-0 flex min-h-9 items-center gap-2 text-ui font-semibold text-fg-1">
                                <IconTile icon={categoryLook(row.category).icon} tone={categoryLook(row.category).tone} size="sm" />
                                <span className="min-w-0 flex-1 truncate">{categoryLabel(row.category)}</span>
                                <span className="font-mono text-label font-normal text-fg-3">{row.count.toLocaleString(languageTag(language))}</span>
                            </h3>
                        </div>
                    );
                return (
                    <div
                        key={item.key}
                        data-index={item.index}
                        ref={virtualizer.measureElement}
                        className="absolute top-0 left-0 grid w-full"
                        style={{...style, gridTemplateColumns: `repeat(${columns},minmax(0,1fr))`, gap, paddingBottom: gap}}
                    >
                        {row.cards.map(card => (
                            <ModelCard key={card.id} card={card} onOpen={() => onOpen(card)} />
                        ))}
                    </div>
                );
            })}
        </div>
    );
}

function Library({catalog}: {catalog: Catalog}) {
    const language = useLanguage(),
        number = (value: number) => value.toLocaleString(languageTag(language));
    const families = catalog.families;
    // 后退回来时用上一次的分类、搜索和滚动位置；用过一次就作废，下次从详情离开再记。
    const [restore] = useState(() => {
        const view = takeListView();
        return view && families.some(card => card.category === view.category) ? view : null;
    });
    const [category, setCategory] = useState(() => restore?.category ?? families[0]?.category ?? 'characters');
    const [query, setQuery] = useState(restore?.query ?? ''),
        [searchCategory, setSearchCategory] = useState<string | null>(restore?.searchCategory ?? null);
    const root = useRef<HTMLDivElement>(null),
        scroller = useRef<HTMLDivElement>(null);
    const [phone, setPhone] = useState(false);
    useLayoutEffect(() => {
        const node = root.current!,
            measure = () => setPhone(innerWidth <= PHONE_BELOW);
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(node);
        return () => observer.disconnect();
    }, []);

    const needle = query.trim().toLowerCase();
    const [filters, setFilters] = useState<LibraryFilterId[]>([]);
    // 只有筛选用得到这份 300 KB 的零件目录：点开筛选才读。
    const [filtering, setFiltering] = useState(false);
    const functionalIds = useQuery({...functionalIdsQuery, enabled: filtering || filters.length > 0}).data ?? noIds;
    const filterCounts = useMemo(() => libraryFilterCounts(families, functionalIds), [families, functionalIds]);
    const matching = useMemo(() => {
        const filtered = filters.length ? families.filter(card => matchesLibraryFilters(card, filters, functionalIds)) : families;
        return searchCards(catalog, filtered, needle);
    }, [catalog, families, needle, language, filters, functionalIds]);
    function changeFilters(next: LibraryFilterId[]) {
        resetScroll();
        setFilters(next);
    }
    const counts = useMemo(() => {
        const map = new Map<string, number>();
        for (const card of matching) map.set(card.category, (map.get(card.category) ?? 0) + 1);
        return map;
    }, [matching]);
    const [sub, setSub] = useState<string | null>(null);
    /** The category on show; null while a search shows every category. */
    const active = needle ? searchCategory : category;
    const subIds = active ? modelSubcategories(active) : [];
    const subCounts = useMemo(() => {
        const map = new Map<string, number>();
        for (const card of matching)
            if (card.category === active) {
                const id = modelSubcategory(active, card.name);
                if (id) map.set(id, (map.get(id) ?? 0) + 1);
            }
        return map;
    }, [matching, active]);
    const shown = useMemo(
        () => (active ? matching.filter(card => card.category === active && (!sub || modelSubcategory(active, card.name) === sub)) : matching),
        [matching, active, sub]
    );
    const searchGrouped = !!needle && !searchCategory;
    const present = useMemo(() => new Set(families.map(card => card.category)), [families]);
    const groups = categoryGroups.map(entry => ({...entry, ids: entry.ids.filter(id => present.has(id))})).filter(entry => entry.ids.length);
    const activeGroup = groups.find(entry => entry.ids.includes(category)) ?? groups[0];

    // 换了分类或搜索就不再往回滚。
    const pending = useRef(restore);
    const resetScroll = () => {
        pending.current = null;
        if (scroller.current) scroller.current.scrollTop = 0;
    };
    function chooseCategory(id: string) {
        resetScroll();
        setCategory(id);
        setSub(null);
        setSearchCategory(needle ? id : null);
    }
    function chooseGroup(label: string) {
        const entry = groups.find(row => row.label === label);
        if (entry) chooseCategory(entry.ids.find(id => (counts.get(id) ?? 0) > 0) ?? entry.ids[0]!);
    }
    function showAllSearch() {
        resetScroll();
        setSub(null);
        setSearchCategory(null);
    }
    function changeSearch(value: string) {
        setQuery(value);
        setSearchCategory(null);
        setSub(null);
        resetScroll();
    }
    const client = useQueryClient();
    const open = (card: LibraryCard) => rememberListView({category, query, searchCategory, scrollTop: scroller.current?.scrollTop ?? 0, opened: card.id});
    useAssistantPage({
        page: 'library',
        summary: async () =>
            '[Open page]\nModel library, ' +
            families.length +
            ' models. ' +
            (needle
                ? 'Searching "' + query + '": ' + matching.length + ' matches.'
                : 'Category ' + categoryLabel(category) + ': ' + shown.length + ' models.') +
            '\n\n[Request]',
        data: () => ({query, category, models: shown.map(card => ({id: card.id, name: card.label, category: card.category}))}),
        run: async ({name, input}) => {
            if (name !== 'library_search')
                return toolRefused('NOT_FOUND', 'No model is open; open one with site_go {page:"library", item:<id>}', t('assistant.page.library'));
            const line = t('assistant.page.librarySearch'),
                {
                    query: words = '',
                    category: wanted,
                    subcategory,
                    filters: chosen = []
                } = input as {
                    query?: string;
                    category?: string;
                    subcategory?: string;
                    filters?: LibraryFilterId[];
                };
            const subs = wanted ? modelSubcategories(wanted) : [];
            if (subcategory && !subs.includes(subcategory))
                return toolRefused(
                    subs.length ? 'NOT_FOUND' : 'BAD_ARGS',
                    subs.length
                        ? 'No such subcategory; ' + wanted + ' has ' + subs.join(', ')
                        : 'subcategory needs a category that is split further; without it library_search returns subcategories for those that are',
                    line
                );
            try {
                const [ids] = await Promise.all([chosen.length ? client.fetchQuery(functionalIdsQuery) : noIds, loadNativeModelParts()]);
                const found = searchCards(
                    catalog,
                    families.filter(card => matchesLibraryFilters(card, chosen, ids)),
                    words.trim().toLowerCase()
                );
                const inCategory = wanted ? found.filter(card => card.category === wanted) : found;
                const tally = (cards: readonly LibraryCard[], of: (card: LibraryCard) => string | null) => {
                    const counted = new Map<string, number>();
                    for (const card of cards) {
                        const id = of(card);
                        if (id) counted.set(id, (counted.get(id) ?? 0) + 1);
                    }
                    return counted;
                };
                // The page shows the same choice.
                changeSearch(words.trim());
                changeFilters(chosen);
                if (wanted) {
                    setCategory(wanted);
                    setSearchCategory(words.trim() ? wanted : null);
                }
                setSub(subcategory ?? null);
                return toolDone(
                    {
                        ...cardPage(subcategory ? inCategory.filter(card => modelSubcategory(card.category, card.name) === subcategory) : inCategory, input),
                        ...(wanted ? {} : {categories: [...tally(found, card => card.category)].map(([id, count]) => ({id, name: categoryLabel(id), count}))}),
                        ...(subs.length && !subcategory
                            ? {
                                  subcategories: [...tally(inCategory, card => modelSubcategory(card.category, card.name))].map(([id, count]) => ({
                                      id,
                                      name: t(subcategoryLabelKey(wanted!, id)),
                                      count
                                  }))
                              }
                            : {})
                    },
                    line
                );
            } catch (error) {
                return toolRefused('FAILED', errorMessage(error), line);
            }
        }
    });

    const categoryValue = needle ? (searchCategory ?? allSearchResults) : category;
    const categoryItems: BrowseCategoryItem[] = [
        ...(needle ? [{value: allSearchResults, label: t('review.ui.allSearchResults'), count: number(matching.length)}] : []),
        ...groups.flatMap(entry => entry.ids.map(id => ({value: id, group: t(entry.label), label: categoryLabel(id), count: number(counts.get(id) ?? 0)})))
    ];
    const search = (where: 'rail' | 'narrow') => (
        <div className="grid gap-2">
            <div className="flex items-center gap-2">
                <SearchInput
                    data-library-search={where}
                    autoComplete="off"
                    value={query}
                    onValueChange={changeSearch}
                    className="min-w-0 flex-1"
                    label={t('review.ui.findModelAria')}
                    clearLabel={t('review.ui.clearSearch')}
                    placeholder={t('review.ui.searchCollectionPlaceholder')}
                />
                <LibraryFilterButton selected={filters} counts={filterCounts} onChange={changeFilters} onOpen={() => setFiltering(true)} />
            </div>
            <LibraryFilterChips selected={filters} onChange={changeFilters} />
        </div>
    );
    const look = searchGrouped ? null : categoryLook(category);
    const subFilter = subIds.length ? (
        <FilterChips
            label={t('review.ui.subcategoriesAria')}
            value={sub}
            onChange={value => {
                resetScroll();
                setSub(value);
            }}
            items={subIds
                .filter(id => (subCounts.get(id) ?? 0) > 0)
                .map(id => ({value: id, label: t(subcategoryLabelKey(active!, id)), icon: Box, tone: 'neutral' as const, count: subCounts.get(id)}))}
        />
    ) : null;

    return (
        <BrowseLayout
            ref={root}
            name="library"
            aside={
                !phone && (
                    <BrowseAside
                        label={t('review.ui.modelCatalogue')}
                        toolbar={
                            <div className="grid gap-2.5">
                                {search('rail')}
                                <ToggleGroup
                                    variant="segmented"
                                    aria-label={t('review.ui.categoryGroupsAria')}
                                    data-library-groups=""
                                    className="w-full"
                                    value={searchGrouped || !activeGroup ? [] : [activeGroup.label]}
                                    onValueChange={value => {
                                        const next = value[0] as string | undefined;
                                        if (next) chooseGroup(next);
                                    }}
                                >
                                    {groups.map(entry => (
                                        <ToggleGroupItem
                                            key={entry.label}
                                            value={entry.label}
                                            data-library-group={entry.label}
                                            aria-label={t(entry.label)}
                                            title={t(entry.label)}
                                        >
                                            {t(groupShort[entry.label] ?? entry.label)}
                                        </ToggleGroupItem>
                                    ))}
                                </ToggleGroup>
                                {needle && (
                                    <Button
                                        size="sm"
                                        variant={searchGrouped ? 'secondary' : 'ghost'}
                                        aria-pressed={searchGrouped}
                                        data-library-all-results=""
                                        onClick={showAllSearch}
                                        className="justify-start"
                                    >
                                        {t('review.ui.allSearchResults')}
                                        <span className="ml-auto font-mono text-label">{number(matching.length)}</span>
                                    </Button>
                                )}
                            </div>
                        }
                    >
                        {activeGroup && (
                            <BrowseCategories
                                label={t('review.ui.modelCategoriesAria')}
                                value={categoryValue}
                                onChange={chooseCategory}
                                items={activeGroup.ids.map(id => ({value: id, label: categoryLabel(id), count: number(counts.get(id) ?? 0)}))}
                            />
                        )}
                    </BrowseAside>
                )
            }
        >
            <BrowseMain
                icon={look ? <IconTile icon={look.icon} tone={look.tone} size="lg" className="max-[760px]:hidden" /> : undefined}
                title={searchGrouped ? t('review.ui.searchResults') : searchCategory ? categoryLabel(searchCategory) : categoryLabel(category)}
                titleId="library-gallery-title"
                count={<span data-library-count={shown.length}>{t('review.ui.countModels', {count: number(shown.length)})}</span>}
                toolbar={
                    phone || subFilter ? (
                        <div className="grid w-full gap-2">
                            {phone && (
                                <BrowseCategorySelect
                                    id="library-category"
                                    label={t('review.ui.modelCategoriesAria')}
                                    items={categoryItems}
                                    value={categoryValue}
                                    onChange={value => (value === allSearchResults ? showAllSearch() : chooseCategory(value))}
                                />
                            )}
                            {phone && search('narrow')}
                            {subFilter}
                        </div>
                    ) : undefined
                }
                bodyRef={scroller}
                bodyClassName="relative px-6 pt-5 pb-6 max-[1050px]:px-4 max-[760px]:px-3 max-[760px]:pt-3"
            >
                {shown.length ? (
                    <Gallery
                        key={categoryValue + '\n' + needle}
                        cards={shown}
                        grouped={searchGrouped}
                        scroller={scroller}
                        phone={phone}
                        onOpen={open}
                        restore={pending.current}
                    />
                ) : (
                    <Empty
                        variant="inline"
                        icon={<EmptyIllustration compact art="search" tone="neutral" />}
                        className="mt-6"
                        title={t('review.lib.noMatch')}
                        actions={
                            query ? (
                                <Button variant="outline" size="sm" onClick={() => changeSearch('')}>
                                    {t('review.ui.clearSearch')}
                                </Button>
                            ) : undefined
                        }
                    />
                )}
            </BrowseMain>
        </BrowseLayout>
    );
}

/** The /models page. */
export function LibraryPage() {
    useLanguage();
    const catalog = useQuery({...libraryCatalogQuery, throwOnError: isMissingPack});
    return (
        <div
            data-router-page="library"
            data-page="library"
            aria-busy={catalog.isPending}
            data-ready={catalog.data ? 'true' : undefined}
            className="h-full min-h-0 w-full min-w-0 text-ui text-fg-1"
        >
            {catalog.data ? (
                <Library catalog={catalog.data} />
            ) : catalog.isError ? (
                <LoadFailed title={t('review.lib.catalogFailed')} retry={() => void catalog.refetch()} />
            ) : (
                <div className="grid h-full grid-cols-[var(--ui-left-w)_minmax(0,1fr)] max-[760px]:grid-cols-1">
                    {/* 和读好以后同一个形状：目录、满宽网格。 */}
                    <div className="flex flex-col gap-2 border-r border-line p-3 max-[760px]:hidden">
                        <Skeleton className="h-8" />
                        <Skeleton className="h-7" />
                        {Array.from({length: 9}, (_, index) => (
                            <Skeleton key={index} className="h-6" />
                        ))}
                    </div>
                    <div className="grid content-start gap-4 p-6 max-[760px]:p-3">
                        <Skeleton className="h-8 w-48" />
                        <div className="grid grid-cols-[repeat(auto-fill,minmax(176px,1fr))] gap-4 max-[760px]:grid-cols-2 max-[760px]:gap-3">
                            {Array.from({length: 12}, (_, index) => (
                                <Skeleton key={index} className="aspect-[4/5]" />
                            ))}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
