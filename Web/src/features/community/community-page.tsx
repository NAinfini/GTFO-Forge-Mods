import {t, languageTag} from '../../shared/i18n/i18n.ts';
import {lazy, Suspense, useEffect, useMemo, useState, type ReactNode} from 'react';
import {useQuery, useQueryClient} from '@tanstack/react-query';
import {useRouter} from '@tanstack/react-router';
import {
    Archive,
    ChevronDown,
    CircleAlert,
    CircleOff,
    Compass,
    Image as ImageIcon,
    PackageOpen,
    PersonStanding,
    RefreshCw,
    Shapes,
    TriangleAlert,
    Upload,
    type LucideIcon as Icon
} from 'lucide-react';
import {useSession} from '../../shared/api/queries.ts';
import type {SessionResponse} from '../../forge/api-contract.ts';
import {useLanguage} from '../../shared/i18n/use-language.ts';
import {cn} from '../../shared/lib/utils.ts';
import {InlineNotice} from '../../shared/ui/inline-notice.tsx';
import {Button} from '../../shared/ui/button.tsx';
import {notify} from '../../shared/ui/toast.tsx';
import {failureText} from '../../shared/api/community-resources.ts';
import {SimpleTooltip} from '../../shared/ui/tooltip.tsx';
import {BrowseLayout, BrowseMain} from '../../shared/ui/browse-layout.tsx';
import {Skeleton} from '../../shared/ui/skeleton.tsx';
import {Tabs, TabsList, TabsTrigger} from '../../shared/ui/tabs.tsx';
import {communityKeys, ownSharesQuery, remove} from './community-api.ts';
import type {Share} from '../../shared/api/published-projects.ts';
import {ResourceCard} from './community-model-view.tsx';
import {PublicationNotifications} from './community-publication.tsx';
import {LinkButton, ListState, PageGuard, ShareCard, SignInPrompt, cardGrid, dateTime, kindLabel, stateText, tr, useDirty} from './community-parts.tsx';
import {AudioCard} from './community-audio-view.tsx';
import {ImageCard} from './community-image-view.tsx';
import {SoundsView} from './community-sounds.tsx';
import {CommunityBrowse, SearchField, Toolbar, communityBody, useHashView} from './community-browse.tsx';
import type {MapRundown} from '../../forge/map/map-document.ts';
import {editorsHere} from '../../shared/desktop-host.ts';
import {mapPublishUrl} from '../../forge/page-routes.ts';
import type {LibraryProject} from '../../shared/storage/project-library.ts';
import {contentLooks, projectLook, statusLooks} from '../../shared/visual/kinds.ts';
import type {Tone} from '../../shared/visual/tone.ts';
import {IconTile, SectionHeader, StatTile, ToneBadge} from '../../shared/visual/pieces.tsx';
import {EmptyIllustration} from '../../shared/visual/empty-state.tsx';
import {Empty} from '../../shared/ui/empty.tsx';

const ProjectHub = lazy(() => import('./project-hub.tsx').then(module => ({default: module.ProjectHub})));
const views = ['browse', 'sounds', 'share', 'mine'] as const;
type View = (typeof views)[number];

/** 状态的颜色与图标：发布中是社区色，被下架红，缺资源警告黄，不再可用中性。 */
const stateLook: Record<string, {tone: Tone; icon: Icon}> = {
    published: statusLooks.published,
    removed: {tone: 'danger', icon: CircleAlert},
    missing: {tone: 'warn', icon: TriangleAlert},
    unavailable: {tone: 'neutral', icon: CircleOff}
};
function StateBadge({status}: {status: Parameters<typeof stateText>[0]}) {
    const look = stateLook[status] ?? stateLook.unavailable!;
    return (
        <span data-state={status}>
            <ToneBadge tone={look.tone} icon={look.icon}>
                {stateText(status)}
            </ToneBadge>
        </span>
    );
}
function UploadRow({item, csrf, onChanged}: {item: Share; csrf: string; onChanged: () => Promise<unknown>}) {
    const [open, setOpen] = useState(false),
        [visited, setVisited] = useState(false),
        body = 'upload-' + item.id;
    const state = item.removedResources?.length ? 'missing' : 'published',
        look = projectLook(item.kind),
        badge = stateLook[state] ?? {tone: 'accent' as Tone, icon: Archive};
    return (
        <li data-upload={item.id} className="border-t border-line first:border-t-0">
            <button
                type="button"
                data-slot="upload-summary"
                aria-expanded={open}
                aria-controls={body}
                onClick={() => {
                    setVisited(true);
                    setOpen(!open);
                }}
                className={cn(
                    'grid w-full grid-cols-[2rem_minmax(0,1fr)_10rem_7.5rem_1rem] items-center gap-4 px-4 py-3 text-left text-fg-1 transition-colors hover:bg-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent max-[1050px]:grid-cols-[2rem_minmax(0,1fr)_8.75rem_1rem] max-[760px]:grid-cols-[2rem_minmax(0,1fr)_1rem] max-[760px]:gap-x-3 max-[760px]:gap-y-1 max-[760px]:px-3',
                    open && 'bg-raised'
                )}
            >
                <IconTile icon={look.icon} tone={look.tone} className="max-[760px]:row-span-3 max-[760px]:self-start" />
                <span className="grid min-w-0 gap-0.5">
                    <span className="text-ui font-semibold [overflow-wrap:anywhere]">{item.title}</span>
                    <span className="text-ui-sm text-fg-3">{kindLabel(item.kind)}</span>
                </span>
                <span data-state={state} className="max-[760px]:col-start-2">
                    <ToneBadge tone={badge.tone} icon={badge.icon}>
                        {tr(state === 'missing' ? 'missingResources' : 'published')}
                    </ToneBadge>
                </span>
                <SimpleTooltip label={dateTime(item.created)}>
                    <time
                        dateTime={new Date(item.created).toISOString()}
                        className="text-ui-sm text-fg-3 max-[1050px]:hidden max-[760px]:col-start-2 max-[760px]:block"
                    >
                        {new Date(item.created).toLocaleDateString(languageTag(), {year: 'numeric', month: 'short', day: 'numeric'})}
                    </time>
                </SimpleTooltip>
                <ChevronDown
                    aria-label={tr(open ? 'uploadsClose' : 'uploadsOpen')}
                    className={cn(
                        'size-4 text-fg-3 transition-transform max-[760px]:col-start-3 max-[760px]:row-span-3 max-[760px]:row-start-1',
                        open && 'rotate-180'
                    )}
                />
            </button>
            {/* Collapse only hides an opened row. */}
            {visited && (
                <div id={body} hidden={!open} className="bg-raised px-4 pt-1 pb-5 pl-16 max-[760px]:px-3">
                    <ShareCard
                        item={item}
                        own
                        compact
                        onDelete={async () => {
                            await remove('community/shares/' + item.id, csrf);
                            await onChanged();
                        }}
                    />
                </div>
            )}
        </li>
    );
}

/** The signed-in author's own uploads, newest first, with their state; each opens to its actions. */
function MineView({session}: {session: SessionResponse}) {
    const client = useQueryClient(),
        own = useQuery(ownSharesQuery);
    const [search, setSearch] = useState('');
    const records = useMemo(() => [...(own.data?.shares ?? [])].sort((a, b) => b.created - a.created), [own.data]);
    const audio = useMemo(() => [...(own.data?.audio ?? [])].sort((a, b) => b.created - a.created), [own.data]);
    const images = useMemo(() => [...(own.data?.images ?? [])].sort((a, b) => b.created - a.created), [own.data]);
    const models = useMemo(() => [...(own.data?.models ?? [])].sort((a, b) => b.created - a.created), [own.data]);
    const animations = useMemo(() => [...(own.data?.animations ?? [])].sort((a, b) => b.created - a.created), [own.data]);
    const q = search.trim().toLocaleLowerCase();
    const shown = records.filter(item => item.title.toLocaleLowerCase().includes(q));
    const shownAudio = audio.filter(item => item.name.toLocaleLowerCase().includes(q));
    const shownImages = images.filter(item => item.name.toLocaleLowerCase().includes(q));
    const shownModels = models.filter(item => item.name.toLocaleLowerCase().includes(q));
    const shownAnimations = animations.filter(item => item.name.toLocaleLowerCase().includes(q));
    const owned = records.length + audio.length + images.length + models.length + animations.length;
    const refresh = () => client.invalidateQueries({queryKey: communityKeys.all});
    // 关键数都来自自己的上传记录。
    const stats = own.data
        ? [
              {key: 'works', icon: Shapes, tone: 'neutral' as const, label: tr('uploadsWorks'), value: records.length},
              {key: 'audio', icon: contentLooks.audio.icon, tone: 'neutral' as const, label: tr('uploadsAudio'), value: audio.length},
              {key: 'images', icon: ImageIcon, tone: 'neutral' as const, label: t('customImage.communityTitle'), value: images.length}
          ]
        : null;
    // 顶栏写着「社区作品」、页签写着「我的上传」：这里只放关键数和筛选，不再重复一个标题。
    return (
        <BrowseMain
            aria-label={tr('mine')}
            className="min-h-0 flex-1"
            stats={
                stats && (
                    <div className="grid grid-cols-3 gap-2">
                        {stats.map(({key, ...stat}) => (
                            <StatTile key={key} compact {...stat} className="bg-raised" />
                        ))}
                    </div>
                )
            }
            toolbar={
                <Toolbar className="mb-0 w-full justify-end">
                    <SearchField id="uploads-search" label={tr('uploadsSearch')} value={search} onChange={setSearch} />
                    <Button type="button" variant="outline" disabled={own.isFetching} onClick={() => void refresh()}>
                        <RefreshCw />
                        {tr('refresh')}
                    </Button>
                </Toolbar>
            }
            bodyClassName={communityBody}
        >
            <PublicationNotifications shares={records} />
            {own.isPending ? (
                <div aria-busy="true" className="grid gap-2">
                    <Skeleton className="h-16" />
                    <Skeleton className="h-16" />
                </div>
            ) : own.error ? (
                <ListState pending={false} error={own.error} empty={false} onRetry={() => void own.refetch()}>
                    {null}
                </ListState>
            ) : shown.length ? (
                <section aria-labelledby="own-works-title" className="grid gap-2">
                    <SectionHeader id="own-works-title" icon={Shapes} tone="neutral" title={tr('uploadsWorks')} count={shown.length} />
                    {/* 一张表：列头是普通的小号说明字，和下面每行的列对齐。 */}
                    <div className="overflow-hidden rounded-control border border-line bg-panel">
                        <div
                            aria-hidden
                            className="grid grid-cols-[minmax(0,1fr)_10rem_7.5rem] gap-4 border-b border-line bg-raised py-2 pr-12 pl-16 text-label font-medium text-fg-3 max-[1050px]:grid-cols-[minmax(0,1fr)_8.75rem] max-[760px]:hidden"
                        >
                            <span>{tr('uploadsItem')}</span>
                            <span>{tr('uploadsStatus')}</span>
                            <span className="max-[1050px]:hidden">{tr('uploadsDate')}</span>
                        </div>
                        <ul data-upload-list="" className="m-0 list-none p-0">
                            {shown.map(item => (
                                <UploadRow key={item.id} item={item} csrf={session.csrf} onChanged={refresh} />
                            ))}
                        </ul>
                    </div>
                </section>
            ) : (
                !shownAudio.length &&
                !shownImages.length &&
                !shownModels.length &&
                !shownAnimations.length && (
                    <Empty
                        icon={<EmptyIllustration art={owned ? 'search' : 'works'} tone="neutral" />}
                        className="my-4"
                        title={tr(owned ? 'uploadsNoMatch' : 'uploadsEmpty')}
                        description={owned ? undefined : tr('uploadsEmptyHelp')}
                        actions={
                            owned ? (
                                <Button variant="secondary" size="sm" onClick={() => setSearch('')}>
                                    {tr('uploadsClear')}
                                </Button>
                            ) : (
                                <>
                                    <LinkButton href="/community#share">
                                        <Upload />
                                        {tr('create')}
                                    </LinkButton>
                                    {editorsHere() && <LinkButton href="/">{tr('localWorks')}</LinkButton>}
                                </>
                            )
                        }
                    />
                )
            )}
            {shownAudio.length > 0 && (
                <section aria-labelledby="own-audio-title" className="mt-6 grid gap-2">
                    <SectionHeader id="own-audio-title" icon={contentLooks.audio.icon} tone="neutral" title={tr('ownAudio')} count={shownAudio.length} />
                    <div className={cardGrid}>
                        {shownAudio.map(item => (
                            <AudioCard
                                key={item.id}
                                item={item}
                                status={<StateBadge status={item.status} />}
                                onDelete={async () => {
                                    await remove('community/audio/' + encodeURIComponent(item.id), session.csrf);
                                    await refresh();
                                }}
                            />
                        ))}
                    </div>
                </section>
            )}
            {shownImages.length > 0 && (
                <section aria-labelledby="own-images-title" className="mt-6 grid gap-2">
                    <SectionHeader id="own-images-title" icon={ImageIcon} tone="neutral" title={t('customImage.communityTitle')} count={shownImages.length} />
                    <div className={cardGrid}>
                        {shownImages.map(item => (
                            <ImageCard
                                key={item.id}
                                item={item}
                                status={<StateBadge status={item.status} />}
                                onDelete={async () => {
                                    await remove('community/images/' + encodeURIComponent(item.id), session.csrf);
                                    await refresh();
                                }}
                            />
                        ))}
                    </div>
                </section>
            )}
            {(
                [
                    ['model', shownModels, 'ownModels', 'models', contentLooks.model.icon],
                    ['animation', shownAnimations, 'ownAnimations', 'animations', PersonStanding]
                ] as const
            ).map(
                ([kind, items, title, route, icon]) =>
                    items.length > 0 && (
                        <section key={kind} aria-labelledby={'own-' + route + '-title'} className="mt-6 grid gap-2">
                            <SectionHeader id={'own-' + route + '-title'} icon={icon} tone="neutral" title={tr(title)} count={items.length} />
                            <div className={cardGrid}>
                                {items.map(item => (
                                    <ResourceCard
                                        key={item.id}
                                        kind={kind}
                                        item={item}
                                        status={<StateBadge status={item.status} />}
                                        onDelete={async () => {
                                            await remove('community/' + route + '/' + encodeURIComponent(item.id), session.csrf);
                                            await refresh();
                                        }}
                                    />
                                ))}
                            </div>
                        </section>
                    )
            )}
        </BrowseMain>
    );
}

/** Sharing: the project hub lists the author's local projects and publishes one. */
function ShareView({session}: {session: SessionResponse}) {
    const router = useRouter(),
        client = useQueryClient(),
        setDirty = useDirty();
    const [controller, setController] = useState<AbortController | null>(null);
    useEffect(() => {
        const next = new AbortController();
        setController(next);
        return () => next.abort();
    }, []);
    const options = useMemo(
        () =>
            controller && {
                preview: () => import('./community-project-preview.ts').then(module => module.mountProjectPreview),
                // Rundown publishing uses the map editor's single Export confirmation: the map opens it on 「发布到社区」.
                publishRundown:
                    async () =>
                    async (_rundown: MapRundown, documentId: string, expeditionId: string | undefined, navigate: (href: string) => Promise<unknown>) => {
                        if (!documentId) throw Error(t('authoringMessages.englisherrors.communityRundownMissing'));
                        await navigate(mapPublishUrl(documentId, expeditionId));
                    },
                navigate: (href: string) => router.navigate({href}),
                buildContentPack: async (
                    item: LibraryProject,
                    identity: import('../../shared/editor/content-pack-draft.ts').PackIdentity,
                    signal: AbortSignal
                ) => (await import('./author-content-pack.ts')).authorContentPack(item, identity, signal),
                signal: controller.signal,
                onDirtyChange: setDirty,
                onPublished: () => void client.invalidateQueries({queryKey: communityKeys.all})
            },
        [controller, router, setDirty, client]
    );
    // 页名在站壳顶栏上：这里用一个分组标题说明「发布作品」，不再是第二个页面标题。
    return (
        <BrowseMain aria-label={tr('share')} className="min-h-0 flex-1" bodyClassName={communityBody}>
            <div className="grid max-w-[960px] gap-4">
                <SectionHeader
                    icon={Upload}
                    tone="community"
                    title={t('hub.title')}
                    help={t('hub.help')}
                    actions={
                        controller && (
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                data-geomorph-import=""
                                onClick={() =>
                                    void import('./geomorph-import-dialog.tsx')
                                        .then(module => module.showGeomorphImportDialog(controller.signal, session.csrf))
                                        .then(count => {
                                            if (count) void client.invalidateQueries({queryKey: communityKeys.all});
                                        })
                                        .catch(error => notify(failureText(error), {id: 'geomorph-import'}))
                                }
                            >
                                <PackageOpen />
                                {tr('geomorph.open')}
                            </Button>
                        )
                    }
                />
                {!editorsHere() && <InlineNotice tone="info" title={t('hub.fromWorkshop')} />}
                {editorsHere() && options && (
                    <Suspense fallback={<Skeleton className="h-40" />}>
                        <ProjectHub options={options} />
                    </Suspense>
                )}
            </div>
        </BrowseMain>
    );
}

/** /community: browse published projects, share one, and follow the author's own uploads. */
export function CommunityPage() {
    useLanguage();
    const session = useSession(),
        [view, go] = useHashView<View>(views, 'browse');
    const identity = session.data ?? null;
    let body: ReactNode;
    if (session.isPending)
        body = (
            <div className={communityBody}>
                <Skeleton className="h-40" />
            </div>
        );
    else if (session.error)
        body = (
            <div className={communityBody}>
                <ListState pending={false} error={session.error} empty={false} onRetry={() => void session.refetch()}>
                    {null}
                </ListState>
            </div>
        );
    else if (!identity)
        body = (
            <div className={communityBody}>
                <SignInPrompt reason={view === 'mine' ? 'signinMine' : 'signinShare'} />
            </div>
        );
    else body = view === 'mine' ? <MineView session={identity} /> : <ShareView session={identity} />;
    // 页名「社区作品」只在站壳顶栏上。页面从视图页签开始（发现 / 我的上传，右端「分享」），下面整幅是当前视图——
    // 视图自己只放搜索和筛选，不再各写一遍标题。
    return (
        <PageGuard>
            <main className="flex h-full min-h-0 w-full flex-col" data-ready={session.isPending ? undefined : 'true'}>
                <div
                    data-slot="community-head"
                    className="flex min-w-0 shrink-0 items-end justify-between gap-3 border-b border-line bg-panel px-6 pt-2 max-[1050px]:px-4 max-[760px]:px-3"
                >
                    <Tabs
                        value={view === 'share' ? null : view}
                        onValueChange={value => go(value as View)}
                        className="min-w-0 overflow-x-auto [scrollbar-width:none]"
                    >
                        <TabsList aria-label={tr('communityViews')} className="border-b-0">
                            <TabsTrigger value="browse">
                                <Compass />
                                {tr('browse')}
                            </TabsTrigger>
                            <TabsTrigger value="sounds">
                                <statusLooks.local.icon />
                                {tr('sounds')}
                            </TabsTrigger>
                            <TabsTrigger value="mine">
                                <Upload />
                                {tr('mine')}
                            </TabsTrigger>
                        </TabsList>
                    </Tabs>
                    <Button size="sm" className="mb-2 shrink-0" aria-pressed={view === 'share'} onClick={() => go('share')}>
                        <Upload />
                        <span className="max-[480px]:sr-only">{tr('create')}</span>
                    </Button>
                </div>
                {view === 'browse' ? (
                    <CommunityBrowse session={identity} />
                ) : view === 'sounds' ? (
                    <BrowseLayout name="community" className="min-h-0 flex-1">
                        <SoundsView session={identity} />
                    </BrowseLayout>
                ) : (
                    <BrowseLayout name="community" className="min-h-0 flex-1">
                        {body}
                    </BrowseLayout>
                )}
            </main>
        </PageGuard>
    );
}
