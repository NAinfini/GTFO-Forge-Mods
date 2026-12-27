import {useQuery, useQueryClient} from '@tanstack/react-query';
import {Trash2} from 'lucide-react';
import {t} from '../../shared/i18n/i18n.ts';
import {projectKindLabel} from '../../shared/storage/project-kinds.ts';
import type {RecentKind} from '../../shared/storage/work-kinds.ts';
import {Button} from '../../shared/ui/button.tsx';
import {ContinueCard} from '../../shared/ui/continue-card.tsx';
import {InlineNotice} from '../../shared/ui/inline-notice.tsx';
import {ScrollArea} from '../../shared/ui/scroll-area.tsx';
import {Skeleton} from '../../shared/ui/skeleton.tsx';
import {notify} from '../../shared/ui/toast.tsx';
import {WorkMenu} from '../../shared/ui/works-home.tsx';
import {useWorkCaptureUrls} from '../../shared/ui/work-capture-images.ts';
import {EmptyHome, NewWorkButton, RundownPanel, StorageCard, workId} from './home-panels.tsx';
import {MyWorks} from './home-works.tsx';
import {loadRecentWorks, recentWorksQueryKey, type RecentWork} from './recent-works.ts';
import {recentWorkUnreadable} from './recent-work-check.ts';
import {canDeleteRecentWork, deleteRecentWork} from './recent-work-delete.ts';
import {errorMessage} from '../../forge/json.ts';

const text = (key: string, params?: Record<string, unknown>) => t('projects.' + key, params);

const captureKinds: readonly RecentKind[] = ['rundown', 'room', 'enemy', 'weapon', 'behavior', 'model', 'audio'];
/** 本机作品各自的截图，按作品 id；房间截图另给 Rundown 面板按房间 id 找图。各种作品一次读完，只给画出来的卡片建图片地址。 */
function useCaptures() {
    const url = useWorkCaptureUrls(captureKinds);
    return {work: (work: RecentWork) => url(work.kind, workId(work)), room: (id: string) => url('room', id)};
}

// 首页（规范 §3.4）只围绕自己的作品。宽的时候两列：左边是「继续上次」（带底图的大卡）和「我的作品」，右边一列是最近那份
// Rundown（各关的房间截图）和本机存储（已用 / 总共）。窄的时候按「继续上次 → Rundown → 存储 → 我的作品」排下来。
// 唯一的琥珀按钮是「新建作品」。没有作品时只剩一张有底图的空状态。不放横幅、标语、工坊链接、社区块和站内搜索；页名由站壳顶栏给出。
export function HomePage() {
    return (
        <ScrollArea className="h-full">
            <HomeContent />
        </ScrollArea>
    );
}

function HomeContent() {
    const recent = useQuery({queryKey: recentWorksQueryKey, queryFn: loadRecentWorks, staleTime: 0, gcTime: 0});
    const capture = useCaptures();
    const works = recent.data?.works ?? [],
        latest = works[0];
    const latestRundown = works.find(work => work.kind === 'rundown');
    const empty = recent.isSuccess && !works.length;
    // 「继续上次」那一件再按它所在工坊的读取判一次能不能打开；判不出来（库打不开）就照常给「继续」，打开时会说明原因。
    const client = useQueryClient();
    const check = useQuery({
        queryKey: ['home', 'recent-work-check', latest?.key, latest?.updatedAt],
        queryFn: () => recentWorkUnreadable(latest!, client),
        enabled: !!latest,
        staleTime: 0,
        gcTime: 0
    });
    // 每件作品的「⋯」只有删除：首页不读作品内容，所以打不开的作品也能删；打不开的先确认。
    const remove = (work: RecentWork, unreadable: boolean) =>
        void deleteRecentWork(work, client, unreadable)
            .then(removed => {
                if (removed) return client.invalidateQueries({queryKey: recentWorksQueryKey});
            })
            .catch(error => notify(errorMessage(error), {id: 'home-delete-failed'}));
    const menu = (work: RecentWork, unreadable: boolean, size: 'icon-sm' | 'icon-lg') =>
        canDeleteRecentWork(work.kind) ? (
            <WorkMenu
                busy={false}
                size={size}
                item={{
                    name: work.name,
                    actions: [
                        {
                            id: 'delete',
                            label: t('common.action.delete'),
                            icon: <Trash2 />,
                            danger: true,
                            data: {'data-action': 'delete-work', 'data-work': work.key},
                            onSelect: () => remove(work, unreadable)
                        }
                    ]
                }}
            />
        ) : null;
    return (
        <main data-slot="home" className="@container mx-auto grid w-full max-w-[1280px] content-start gap-6 px-6 py-6 max-[760px]:px-4 max-[760px]:py-4">
            {recent.isError && (
                <InlineNotice
                    tone="danger"
                    title={text('home.loadFailed')}
                    action={
                        <Button variant="outline" onClick={() => void recent.refetch()}>
                            {t('common.action.retry')}
                        </Button>
                    }
                />
            )}
            {recent.data?.failures.map(kind => (
                <InlineNotice key={kind} tone="warn" title={t('site.homeRecentFailed', {kind: projectKindLabel(kind)})} />
            ))}
            {empty ? (
                <EmptyHome />
            ) : (
                <div className="grid min-w-0 items-start gap-6 @4xl:grid-cols-[minmax(0,1fr)_22rem]">
                    <section aria-labelledby="home-continue" className="grid min-w-0 gap-3 @4xl:col-start-1 @4xl:row-start-1">
                        <div className="flex min-w-0 items-center justify-between gap-3">
                            <h2 id="home-continue" className="m-0 text-ui font-semibold text-fg-2">
                                {text('home.continue')}
                            </h2>
                            <NewWorkButton />
                        </div>
                        {recent.isPending ? (
                            <Skeleton className="h-60 rounded-overlay" />
                        ) : (
                            latest && (
                                <ContinueCard
                                    name={latest.name}
                                    kind={latest.kind}
                                    kindLabel={projectKindLabel(latest.kind)}
                                    href={latest.href}
                                    capture={capture.work(latest)}
                                    updatedAt={latest.updatedAt}
                                    unreadable={check.data}
                                    actions={menu(latest, !!check.data, 'icon-lg')}
                                />
                            )
                        )}
                    </section>
                    <aside className="@container grid min-w-0 gap-6 @4xl:sticky @4xl:top-4 @4xl:col-start-2 @4xl:row-span-2 @4xl:row-start-1 @4xl:pt-13">
                        {latestRundown && <RundownPanel work={latestRundown} roomCapture={capture.room} />}
                        {recent.isPending ? <Skeleton className="h-56 rounded-overlay" /> : <StorageCard />}
                    </aside>
                    {(recent.isPending || works.length > 1) && (
                        <div className="min-w-0 @4xl:col-start-1 @4xl:row-start-2">
                            <MyWorks works={works.slice(1)} capture={capture.work} loading={recent.isPending} menu={work => menu(work, false, 'icon-sm')} />
                        </div>
                    )}
                </div>
            )}
        </main>
    );
}
