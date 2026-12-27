import {HelpPopover} from '../../shared/ui/help-popover.tsx';
import {useEffect, useState, type ReactNode} from 'react';
import {useInfiniteQuery, useQuery, useQueryClient} from '@tanstack/react-query';
import {useLocation, useNavigate} from '@tanstack/react-router';
import {ChevronRight, Image as ImageIcon, Layers, PersonStanding, Search, Upload} from 'lucide-react';
import {
    authoringProjectKinds,
    type CommunityAnimationResource,
    type CommunityAudioResource,
    type CommunityImageResource,
    type CommunityModelResource,
    type CommunitySort
} from '../../forge/api-contract.ts';
import {
    browseSearch,
    categoryCount,
    categoryKinds,
    categoryTree,
    categoryValue,
    kindSelection,
    readBrowseSearch,
    type BrowseCategoryNode,
    type BrowseSelection
} from './community-categories.ts';
import {downloadCommunityWork} from './community-download.ts';
import {siteWorkshops} from '../../forge/assistant/site-assistant-tools.ts';
import {workshopWorkKinds} from '../../shared/editor/assistant/assistant-site.ts';
import {useAssistantPage} from '../../shared/editor/assistant/assistant-host.ts';
import {toolDone, toolRefused} from '../../shared/editor/assistant/assistant-workshop.ts';
import {failureText, communityAnimationQuery, communityAudioQuery, communityImageQuery, communityModelQuery} from '../../shared/api/community-resources.ts';
import type {SessionResponse} from '../../forge/api-contract.ts';
import {cn} from '../../shared/lib/utils.ts';
import {Button} from '../../shared/ui/button.tsx';
import {InlineNotice} from '../../shared/ui/inline-notice.tsx';
import {ListRow} from '../../shared/ui/list-row.tsx';
import {Pager} from '../../shared/ui/pager.tsx';
import {SearchInput} from '../../shared/ui/search-input.tsx';
import {Select, SelectContent, SelectOption, SelectTrigger, SelectValue} from '../../shared/ui/select.tsx';
import {BrowseAside, BrowseCategorySelect, BrowseLayout, BrowseMain, type BrowseCategoryItem} from '../../shared/ui/browse-layout.tsx';
import {communityKeys, post, shareCountsQuery, shareDetailsQuery, sharesQuery, type ShareCounts} from './community-api.ts';
import type {Share} from '../../shared/api/published-projects.ts';
import {ListState, PreviewDialog, ShareCard, ShareInvite, cardGrid, groupLabel, kindLabel, tr} from './community-parts.tsx';
import {projectLook, slotLooks} from '../../shared/visual/kinds.ts';
import {toneInk} from '../../shared/visual/tone.ts';
import {FilterChips} from '../../shared/visual/pieces.tsx';
import {AudioCard} from './community-audio-view.tsx';
import {ImageCard} from './community-image-view.tsx';
import {ResourceCard} from './community-model-view.tsx';
import {EquipmentGallery} from './equipment/equipment-gallery.tsx';
import {t} from '../../shared/i18n/i18n.ts';
import {notify} from '../../shared/ui/toast.tsx';

// 社区作品的「发现」：左栏是按作品种类与二级分类的分类树，右栏是结果。武器装备（含工具、消耗品）用带预览图的画廊，
// 其他种类是卡片列表。管理台审核作品用同一张列表，那里只按种类筛选、没有音频。
const shareKinds = ['weapon', 'map', 'rundown', 'model', ...authoringProjectKinds] as const;

/** The page's view lives in the hash (#browse, #mine, #share) so a link can open any of them.
 *  While the router leaves the page it still renders once with the next location; only this page's own path is
 *  given the default hash, or the fallback would be written onto the page being opened. */
export function useHashView<T extends string>(allowed: readonly T[], fallback: T | null) {
    const location = useLocation(),
        navigate = useNavigate(),
        [path] = useState(location.pathname),
        here = location.pathname === path;
    const hash = location.hash as T,
        view = allowed.includes(hash) ? hash : fallback;
    useEffect(() => {
        if (here && view && hash !== view) void navigate({to: '.', search: true, hash: view, replace: true} as never);
    }, [here, hash, view, navigate]);
    return [view, (next: T) => void navigate({to: '.', search: true, hash: next} as never)] as const;
}

/** 社区各视图结果区的边距：和抬头左右对齐。 */
export const communityBody = 'px-6 pt-4 pb-6 max-[1050px]:px-4 max-[760px]:px-3 max-[760px]:pt-3';
export function Toolbar({children, onSubmit, className}: {children: ReactNode; onSubmit?: () => void; className?: string}) {
    return (
        <form
            role="search"
            className={cn('mb-5 flex flex-wrap items-center gap-2', className)}
            onSubmit={event => {
                event.preventDefault();
                onSubmit?.();
            }}
        >
            {children}
        </form>
    );
}
export function SearchField({id, label, value, onChange}: {id: string; label: string; value: string; onChange: (value: string) => void}) {
    return (
        <SearchInput
            id={id}
            className="min-w-48 flex-1"
            value={value}
            onValueChange={onChange}
            label={label}
            clearLabel={tr('clearSearch')}
            placeholder={label}
        />
    );
}
export function Choice({
    id,
    label,
    value,
    items,
    onChange,
    className
}: {
    id: string;
    label: string;
    value: string;
    items: {value: string; label: string}[];
    onChange: (value: string) => void;
    className?: string;
}) {
    return (
        <Select items={items} value={value} onValueChange={next => onChange(String(next ?? ''))}>
            <SelectTrigger id={id} aria-label={label} className={cn('h-control w-44', className)}>
                <SelectValue />
            </SelectTrigger>
            <SelectContent>
                {items.map(item => (
                    <SelectOption key={item.value} value={item.value}>
                        {item.label}
                    </SelectOption>
                ))}
            </SelectContent>
        </Select>
    );
}

type Result =
    | {kind: 'share'; created: number; item: Share}
    | {kind: 'audio'; created: number; item: CommunityAudioResource}
    | {kind: 'image'; created: number; item: CommunityImageResource}
    | {kind: 'model'; created: number; item: CommunityModelResource}
    | {kind: 'animation'; created: number; item: CommunityAnimationResource};
/** Merge sorted pages only through the earliest unfinished stream boundary. Ties use the same date/id order as SQL. */
function mergeResults(streams: {items: Result[]; hasMore: boolean}[], sort: CommunitySort) {
    const metric = (result: Result) => (sort === 'usage' ? result.item.usage_count : sort === 'downloads' ? result.item.download_count : 0);
    const compare = (a: Result, b: Result) => metric(b) - metric(a) || b.created - a.created || (a.item.id === b.item.id ? 0 : a.item.id > b.item.id ? -1 : 1);
    const cutoff = streams
        .filter(stream => stream.hasMore && stream.items.length)
        .map(stream => stream.items.at(-1)!)
        .sort(compare)[0];
    return streams
        .flatMap(stream => stream.items)
        .filter(result => !cutoff || compare(result, cutoff) <= 0)
        .sort(compare);
}

/** 结果区：作品与音频的卡片（或武器装备的画廊）、加载更多、空与失败。种类、二级分类和搜索词由外面给。 */
function Results({
    session,
    kind,
    group,
    query,
    moderate,
    root,
    counts,
    communityEmpty = false,
    sort = 'newest',
    onClear
}: {
    session: SessionResponse | null;
    kind: string;
    group: string;
    query: string;
    moderate: boolean;
    root: HTMLElement | null;
    counts: ShareCounts | undefined;
    communityEmpty?: boolean;
    sort?: CommunitySort;
    onClear: () => void;
}) {
    const client = useQueryClient(),
        navigate = useNavigate();
    const showShares = kind !== 'audio' && kind !== 'image' && kind !== 'animation',
        showAudio = !moderate && (kind === '' || kind === 'audio'),
        showImages = !moderate && (kind === '' || kind === 'image');
    const showModels = !moderate && !group && (kind === '' || kind.split(',').includes('model')),
        showAnimations = !moderate && (kind === '' || kind === 'animation');
    const shares = useInfiniteQuery({...sharesQuery(showShares ? kind : '', query, group, sort), enabled: showShares});
    const audio = useInfiniteQuery({...communityAudioQuery(query, sort), enabled: showAudio});
    const images = useInfiniteQuery({...communityImageQuery(query, sort), enabled: showImages});
    const models = useInfiniteQuery({...communityModelQuery(query, sort), enabled: showModels});
    const animations = useInfiniteQuery({...communityAnimationQuery(query, sort), enabled: showAnimations});
    const shareItems = shares.data?.pages.flatMap(page => page.items) ?? [];
    const shown = (
        [
            ['share', showShares, shares],
            ['audio', showAudio, audio],
            ['image', showImages, images],
            ['model', showModels, models],
            ['animation', showAnimations, animations]
        ] as const
    ).filter(([, show]) => show);
    const active = shown.map(([, , stream]) => stream);
    const results = mergeResults(
        shown.map(([kind, , stream]) => ({
            items: ((stream.data?.pages ?? []) as {items: {created: number}[]}[]).flatMap(page =>
                page.items.map(item => ({kind, created: item.created, item}) as Result)
            ),
            hasMore: !!stream.hasNextPage
        })),
        sort
    );
    const pending = active.some(stream => stream.isPending),
        error = active.find(stream => stream.error)?.error ?? null;
    const refresh = () => client.invalidateQueries({queryKey: communityKeys.all});
    const csrf = session?.csrf ?? '',
        gallery = kind === 'weapon' && !moderate;
    const filtered = Boolean(kind || group || query),
        emptyCommunity = communityEmpty || !filtered;
    return (
        <>
            {kind === 'image' && <InlineNotice tone="info" className="mb-3" title={t('customImage.communityHelp')} />}
            <ListState
                pending={pending}
                error={error}
                empty={!results.length}
                onRetry={() => {
                    for (const stream of active) void stream.refetch();
                }}
                emptyTitle={moderate ? undefined : emptyCommunity ? 'publicEmpty' : 'browseNoMatch'}
                emptyHelp={moderate ? undefined : emptyCommunity ? 'publicEmptyHelp' : 'browseNoMatchHelp'}
                emptyActions={
                    moderate ? undefined : (
                        <>
                            {filtered && !emptyCommunity && (
                                <Button variant="secondary" size="sm" onClick={onClear}>
                                    {tr('uploadsClear')}
                                </Button>
                            )}
                            <Button size="sm" onClick={() => void navigate({to: '.', search: true, hash: 'share'} as never)}>
                                <Upload />
                                {tr('create')}
                            </Button>
                        </>
                    )
                }
            >
                {gallery ? (
                    <EquipmentGallery
                        items={shareItems}
                        group={group}
                        totals={counts?.kinds.weapon?.groups}
                        root={root}
                        onReport={
                            session
                                ? async (item, reason) => {
                                      await post('community/reports', {kind: 'project', targetId: item.id, reason}, csrf);
                                  }
                                : undefined
                        }
                    />
                ) : (
                    <div data-share-list="" className={cardGrid}>
                        {results.map(result =>
                            result.kind === 'audio' ? (
                                <AudioCard
                                    key={'audio:' + result.item.id}
                                    item={result.item}
                                    onReport={
                                        session
                                            ? async reason => {
                                                  await post('community/reports', {kind: 'audio', targetId: result.item.id, reason}, csrf);
                                              }
                                            : undefined
                                    }
                                />
                            ) : result.kind === 'image' ? (
                                <ImageCard
                                    key={'image:' + result.item.id}
                                    item={result.item}
                                    onReport={
                                        session
                                            ? async reason => {
                                                  await post('community/reports', {kind: 'image', targetId: result.item.id, reason}, csrf);
                                              }
                                            : undefined
                                    }
                                />
                            ) : result.kind === 'model' || result.kind === 'animation' ? (
                                <ResourceCard
                                    key={result.kind + ':' + result.item.id}
                                    kind={result.kind}
                                    item={result.item}
                                    onReport={
                                        session
                                            ? async reason => {
                                                  await post('community/reports', {kind: result.kind, targetId: result.item.id, reason}, csrf);
                                              }
                                            : undefined
                                    }
                                />
                            ) : (
                                <ShareCard
                                    key={result.item.id}
                                    item={result.item}
                                    onModerate={
                                        moderate
                                            ? async reason => {
                                                  await post('community/shares/' + result.item.id + '/moderate', {reason}, csrf);
                                                  await refresh();
                                              }
                                            : undefined
                                    }
                                    onReport={
                                        !moderate && session
                                            ? async reason => {
                                                  await post('community/reports', {kind: 'project', targetId: result.item.id, reason}, csrf);
                                              }
                                            : undefined
                                    }
                                />
                            )
                        )}
                        {/* 结果不多时，空出来的格子请读者分享自己的作品；有更多可加载时不放。 */}
                        {!moderate && results.length < 4 && !active.some(stream => stream.hasNextPage) && <ShareInvite />}
                    </div>
                )}
                <Pager
                    mode="more"
                    hasMore={active.some(stream => stream.hasNextPage)}
                    loading={active.some(stream => stream.isFetchingNextPage)}
                    className="mt-5"
                    onLoadMore={() => {
                        for (const stream of active) if (stream.hasNextPage) void stream.fetchNextPage();
                    }}
                    moreLabel={tr('more')}
                    loadingLabel={tr('loading')}
                    doneLabel=""
                />
            </ListState>
        </>
    );
}

/** 分类与搜索词写入地址，路由、刷新、历史导航使用同一份解析规则。 */
function useBrowseLocation() {
    const location = useLocation(),
        navigate = useNavigate();
    const selection = readBrowseSearch(location.search as Record<string, unknown>);
    const go = (next: Partial<BrowseSelection>) => {
        void navigate({to: '.', hash: true, search: browseSearch({...selection, ...next})} as never);
    };
    return {...selection, go};
}

const browseSorts = ['newest', 'usage', 'downloads'] as const;
const nodeLabel = (node: BrowseCategoryNode) =>
    node.group
        ? groupLabel(node.kind || node.category, node.group)
        : node.kind
          ? kindLabel(node.kind)
          : node.category === 'image'
            ? t('customImage.communityTitle')
            : tr(node.category ? 'category.' + node.category : 'allWorks');
const countText = (count: number | undefined) => (count === undefined ? undefined : count.toLocaleString());

/** 可折叠的分类树：点种类选中它并展开，点左边的箭头只展开或收起。数量为 0 的分类变淡但仍可点。 */
function CategoryTree({
    counts,
    selection,
    onSelect
}: {
    counts: ShareCounts | undefined;
    selection: BrowseSelection;
    onSelect: (node: BrowseCategoryNode) => void;
}) {
    const {category, kind, group} = selection,
        selected = categoryValue(selection);
    const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set<string>());
    useEffect(() => {
        if (category) setOpen(current => new Set([...current, categoryValue({category, kind: '', group: ''}), categoryValue({category, kind, group: ''})]));
    }, [category, kind, group]);
    const render = (node: BrowseCategoryNode, depth: number): ReactNode => {
        const value = categoryValue(node),
            label = nodeLabel(node),
            expanded = open.has(value),
            childrenId = 'community-groups-' + value.replaceAll('/', '-');
        const look = node.category
            ? node.category === 'image'
                ? {icon: ImageIcon, tone: 'neutral' as const}
                : node.category === 'animation'
                  ? {icon: PersonStanding, tone: 'model' as const}
                  : node.category === 'weapon' && node.group
                    ? (slotLooks[node.group as keyof typeof slotLooks] ?? projectLook('weapon'))
                    : projectLook(node.kind || node.category)
            : undefined;
        const row = (
            <ListRow
                depth={depth}
                data-category={value}
                icon={look ? <look.icon className={toneInk[look.tone]} /> : <Layers />}
                title={label}
                selected={value === selected}
                data-empty={node.count === 0 || undefined}
                className="data-empty:text-fg-3"
                trailing={
                    node.count !== undefined ? (
                        <span className="font-mono text-label text-fg-3 tabular-nums group-aria-selected/list-row:text-accent-soft-ink">
                            {countText(node.count)}
                        </span>
                    ) : undefined
                }
                onClick={() => {
                    onSelect(node);
                    if (node.children.length) setOpen(current => new Set([...current, value]));
                }}
            />
        );
        return (
            <div key={value} className="grid min-w-0 gap-px">
                <div className="flex min-w-0 items-center">
                    {node.children.length ? (
                        <button
                            type="button"
                            aria-expanded={expanded}
                            aria-controls={childrenId}
                            aria-label={tr(expanded ? 'collapseGroups' : 'expandGroups', {kind: label})}
                            onClick={() =>
                                setOpen(current => {
                                    const next = new Set(current);
                                    if (!next.delete(value)) next.add(value);
                                    return next;
                                })
                            }
                            className="flex size-6 shrink-0 items-center justify-center rounded-control text-fg-3 hover:bg-hover hover:text-fg-1 focus-visible:outline-2 focus-visible:outline-accent pointer-coarse:size-10"
                        >
                            <ChevronRight aria-hidden="true" className={cn('size-3.5 transition-transform', expanded && 'rotate-90')} />
                        </button>
                    ) : (
                        <span aria-hidden="true" className="size-6 shrink-0 pointer-coarse:size-10" />
                    )}
                    <div className="min-w-0 flex-1">{row}</div>
                </div>
                {node.children.length > 0 && (
                    <div id={childrenId} hidden={!expanded} className="grid min-w-0 gap-px">
                        {node.children.map(child => render(child, depth + 1))}
                    </div>
                )}
            </div>
        );
    };
    return (
        <nav data-slot="community-categories" aria-label={tr('categories')} className="flex min-w-0 flex-col gap-px">
            {categoryTree(counts, selection).map(node => render(node, 0))}
        </nav>
    );
}

/** 窄屏下拉摊平同一棵树，以完整父级名称区分各层分类。 */
function selectItems(counts: ShareCounts | undefined, selection: BrowseSelection): BrowseCategoryItem[] {
    const flatten = (nodes: BrowseCategoryNode[], parents: string[] = []): BrowseCategoryItem[] =>
        nodes.flatMap(node => {
            const label = nodeLabel(node);
            return [
                {
                    value: categoryValue(node),
                    label: node.children.length ? tr('kindAll', {kind: label}) : label,
                    count: countText(node.count),
                    ...(parents.length ? {group: parents.join(' / ')} : {})
                },
                ...flatten(node.children, [...parents, label])
            ];
        });
    return flatten(categoryTree(counts, selection));
}

/** /community 的「发现」：左栏分类树 + 右栏搜索与结果。 */
export function CommunityBrowse({session}: {session: SessionResponse | null}) {
    const {go, ...selection} = useBrowseLocation(),
        {category, kind, group, q: query, sort = 'newest', work} = selection,
        [draft, setDraft] = useState(query),
        [root, setRoot] = useState<HTMLDivElement | null>(null);
    useEffect(() => setDraft(query), [query]);
    const linked = useQuery({...shareDetailsQuery(work ?? ''), enabled: Boolean(work)});
    const counts = useQuery(shareCountsQuery(query));
    const publicCounts = useQuery({...shareCountsQuery(''), enabled: Boolean(query)});
    const communityEmpty = categoryCount(query ? publicCounts.data : counts.data, '') === 0;
    const choose = ({category, kind, group}: Omit<BrowseSelection, 'q'>) => go({category, kind, group});
    const shown = categoryCount(counts.data, category, group, kind);
    const client = useQueryClient();
    const [geomorphLifetime] = useState(() => new AbortController());
    useEffect(() => () => geomorphLifetime.abort(), [geomorphLifetime]);
    useAssistantPage({
        page: 'community',
        summary: async () =>
            '[Open page]\nCommunity, published works' +
            (category ? ', category ' + category : '') +
            (query ? ', search "' + query + '"' : '') +
            (shown !== undefined ? ': ' + shown + ' shown' : '') +
            '.\n\n[Request]',
        data: () => ({category, kind, group, query, sort, ...(work ? {work} : {})}),
        run: async ({name, input}) => {
            const line = t('assistant.page.' + name.replace('_', '.'));
            if (name === 'community_browse') {
                // A workshop is one category of the page (its kinds share an editor), shown whole.
                const wanted = siteWorkshops.find(row => row === input.workshop),
                    place = wanted ? {category: kindSelection(workshopWorkKinds(wanted)[0]!).category, kind: ''} : {category: '', kind: ''};
                const words = typeof input.query === 'string' ? input.query.trim() : '',
                    order = browseSorts.find(row => row === input.sort) ?? 'newest';
                setDraft(words);
                go({...place, group: '', q: words, sort: order});
                try {
                    const page = (await client.fetchInfiniteQuery(sharesQuery(categoryKinds(place.category, place.kind).join(','), words, '', order))).pages[0];
                    return toolDone(
                        {
                            works: (page?.items ?? []).slice(0, 30).map(row => ({id: row.id, name: row.title, kind: row.kind, author: row.author ?? null})),
                            more: (page?.items.length ?? 0) > 30 || !!page?.next
                        },
                        line
                    );
                } catch (error) {
                    return toolRefused('FAILED', failureText(error), line, failureText(error));
                }
            }
            if (name === 'community_geomorph') {
                // The button of the share tab: the window opens here, the player picks the file and agrees to the rights and terms in it.
                if (!session) return toolRefused('UNAVAILABLE', 'The player must be signed in to import a geomorph package.', line);
                void import('./geomorph-import-dialog.tsx')
                    .then(module => module.showGeomorphImportDialog(geomorphLifetime.signal, session.csrf))
                    .then(count => {
                        if (count) void client.invalidateQueries({queryKey: communityKeys.all});
                    })
                    .catch(error => notify(failureText(error), {id: 'geomorph-import'}));
                return toolDone({opened: true, awaiting: 'the player picks the file and agrees to the rights and terms in the window'}, line);
            }
            const id = typeof input.work === 'string' ? input.work : '';
            if (!/^[0-9a-f-]{36}$/.test(id)) return toolRefused('BAD_ARGS', 'work must be the id of a published work', line);
            if (name === 'community_open') {
                go({work: id});
                return toolDone({shown: id}, line);
            }
            if (name === 'community_download') {
                try {
                    const details = await client.fetchQuery(shareDetailsQuery(id));
                    await downloadCommunityWork(client, details);
                    return toolDone({downloaded: details.title}, line);
                } catch (error) {
                    return toolRefused('FAILED', failureText(error), line, failureText(error));
                }
            }
            return toolRefused('UNKNOWN_COMMAND', 'Unknown tool ' + name, line);
        }
    });
    return (
        <BrowseLayout
            name="community"
            className="min-h-0 flex-1"
            aside={
                <BrowseAside label={tr('categories')} title={tr('categories')} scrollId="community-categories">
                    <div className="pt-2">
                        <CategoryTree counts={counts.data} selection={selection} onSelect={choose} />
                    </div>
                </BrowseAside>
            }
        >
            <BrowseMain
                aria-label={tr('browse')}
                className="min-h-0 flex-1"
                bodyRef={setRoot}
                scrollId={'community-results-' + categoryValue(selection)}
                toolbar={
                    <Toolbar className="mb-0 w-full" onSubmit={() => go({q: draft.trim()})}>
                        {category === 'audio' && <HelpPopover>{tr('audioHelp')}</HelpPopover>}
                        <BrowseCategorySelect
                            id="community-category"
                            label={tr('categories')}
                            className="min-[761px]:hidden"
                            items={selectItems(counts.data, selection)}
                            value={categoryValue(selection)}
                            onChange={value => {
                                const [category = '', kind = '', group = ''] = value.split('/');
                                choose({category, kind, group});
                            }}
                        />
                        <SearchField
                            id="community-search"
                            label={category === 'image' ? t('customImage.communitySearch') : tr(category === 'audio' ? 'audioSearch' : 'search')}
                            value={draft}
                            onChange={setDraft}
                        />
                        <Button type="submit" variant="outline">
                            <Search />
                            {tr('searchButton')}
                        </Button>
                        <label className="flex items-center gap-2 text-ui-sm text-fg-3" htmlFor="community-sort">
                            {tr('sortBy')}
                            <Select
                                value={sort}
                                items={(['usage', 'downloads', 'newest'] as const).map(value => ({
                                    value,
                                    label: tr(value === 'usage' ? 'sortUsage' : value === 'downloads' ? 'sortDownloads' : 'sortNewest')
                                }))}
                                onValueChange={value => {
                                    if (value === 'newest' || value === 'usage' || value === 'downloads') go({sort: value});
                                }}
                            >
                                <SelectTrigger id="community-sort" className="w-32">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    {(['usage', 'downloads', 'newest'] as const).map(value => (
                                        <SelectOption key={value} value={value}>
                                            {tr(value === 'usage' ? 'sortUsage' : value === 'downloads' ? 'sortDownloads' : 'sortNewest')}
                                        </SelectOption>
                                    ))}
                                </SelectContent>
                            </Select>
                        </label>
                        {shown !== undefined && (
                            <span role="status" className="ml-auto shrink-0 font-mono text-label text-fg-3 tabular-nums">
                                {tr('resultCount', {count: shown})}
                            </span>
                        )}
                    </Toolbar>
                }
                bodyClassName={communityBody}
            >
                <Results
                    session={session}
                    kind={category === 'audio' || category === 'image' || category === 'animation' ? category : categoryKinds(category, kind).join(',')}
                    group={group}
                    query={query}
                    moderate={false}
                    root={root}
                    counts={counts.data}
                    sort={sort}
                    communityEmpty={communityEmpty}
                    onClear={() => {
                        setDraft('');
                        go({category: '', kind: '', group: '', q: ''});
                    }}
                />
                {work && linked.error && (
                    <InlineNotice
                        tone="danger"
                        title={failureText(linked.error)}
                        action={
                            <Button variant="outline" onClick={() => go({work: undefined})}>
                                {tr('cancel')}
                            </Button>
                        }
                    />
                )}
                {work && linked.data && (
                    <PreviewDialog item={linked.data} published={linked.data.status === 'published'} onClose={() => go({work: undefined})} />
                )}
            </BrowseMain>
        </BrowseLayout>
    );
}

/** 管理台的作品审核：已发布作品按种类筛选、搜标题，每张卡可以下架。 */
export function ModerationList({session}: {session: SessionResponse}) {
    const [kind, setKind] = useState(''),
        [draft, setDraft] = useState(''),
        [query, setQuery] = useState('');
    const chips = shareKinds.map(value => ({value, label: kindLabel(value), ...projectLook(value)}));
    return (
        <BrowseMain
            aria-label={tr('projects')}
            className="min-h-0 flex-1"
            toolbar={
                <Toolbar className="mb-0 w-full" onSubmit={() => setQuery(draft.trim())}>
                    <SearchField id="community-search" label={tr('search')} value={draft} onChange={setDraft} />
                    <Button type="submit" variant="outline">
                        <Search />
                        {tr('searchButton')}
                    </Button>
                    <FilterChips className="w-full min-w-0" label={tr('filter')} value={kind || null} onChange={next => setKind(next ?? '')} items={chips} />
                </Toolbar>
            }
            bodyClassName="px-0 pb-6"
        >
            <Results
                session={session}
                kind={kind}
                group=""
                query={query}
                moderate
                root={null}
                counts={undefined}
                onClear={() => {
                    setKind('');
                    setDraft('');
                    setQuery('');
                }}
            />
        </BrowseMain>
    );
}
