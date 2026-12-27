import * as React from 'react';
import {ChevronRight, FolderOpen, LayoutGrid, MoreHorizontal} from 'lucide-react';
import {t} from '../../shared/i18n/i18n.ts';
import {cn} from '../../shared/lib/utils.ts';
import {projectKindLabel} from '../../shared/storage/project-kinds.ts';
import {recentKinds, type RecentKind} from '../../shared/storage/work-kinds.ts';
import {Button, IconButton} from '../../shared/ui/button.tsx';
import {DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger} from '../../shared/ui/menu.tsx';
import {SearchInput} from '../../shared/ui/search-input.tsx';
import {Skeleton} from '../../shared/ui/skeleton.tsx';
import {SimpleTooltip} from '../../shared/ui/tooltip.tsx';
import {relativeTime, useLocaleTag} from '../../shared/ui/work-card.tsx';
import {projectLook} from '../../shared/visual/kinds.ts';
import {IconTile} from '../../shared/visual/pieces.tsx';
import {toneColor, toneInk} from '../../shared/visual/tone.ts';
import {focusRing} from './home-panels.tsx';
import type {RecentWork} from './recent-works.ts';

const text = (key: string, params?: Record<string, unknown>) => t('projects.' + key, params);
const pageSize = 20;

/** 我的作品的一行：截图或类别图标、名字、类别、多久前改过。 */
function WorkRow({work, capture, locale, menu}: {work: RecentWork; capture: string | undefined; locale: string; menu: React.ReactNode}) {
    const look = projectLook(work.kind);
    return (
        <li className="flex min-w-0 items-center pr-2">
            <a
                href={work.href}
                data-slot="home-work"
                className={cn(
                    'group/row flex min-w-0 flex-1 items-center gap-3 px-3 py-2.5 text-fg-1 no-underline transition-colors duration-(--ui-dur-fast) ease-standard hover:bg-hover',
                    focusRing,
                    'focus-visible:-outline-offset-2'
                )}
            >
                {capture ? (
                    <img src={capture} alt="" loading="lazy" className="h-9 w-14 shrink-0 rounded-key border border-line object-cover" />
                ) : (
                    <span className="grid h-9 w-14 shrink-0 place-items-center">
                        <IconTile icon={look.icon} tone={look.tone} />
                    </span>
                )}
                <span className="grid min-w-0 flex-1 gap-0.5">
                    <span className="truncate text-ui font-medium">{work.name || t('sharedUi.work.untitled')}</span>
                    <span className="flex min-w-0 flex-wrap items-center gap-x-2 text-ui-sm text-fg-3">
                        <span className="inline-flex items-center gap-1">
                            <span aria-hidden="true" className="size-1.5 rounded-full" style={{background: toneColor[look.tone]}} />
                            {projectKindLabel(work.kind)}
                        </span>
                        <time
                            dateTime={new Date(work.updatedAt).toISOString()}
                            title={new Date(work.updatedAt).toLocaleString(locale)}
                            className="tabular-nums"
                        >
                            {relativeTime(work.updatedAt, Date.now(), locale)}
                        </time>
                    </span>
                </span>
                <ChevronRight
                    aria-hidden="true"
                    className="size-4 shrink-0 text-fg-4 transition-transform duration-(--ui-dur-fast) group-hover/row:text-fg-2 motion-safe:group-hover/row:translate-x-0.5"
                />
            </a>
            {menu}
        </li>
    );
}

type KindFilter = RecentKind | 'all';

/** 种类筛选片：「全部」加每一类带数量的片。没有这类作品的片不能按，鼠标放上去说明原因。 */
function KindChips({
    value,
    onChange,
    counts,
    total
}: {
    value: KindFilter;
    onChange: (value: KindFilter) => void;
    counts: Record<RecentKind, number> | undefined;
    total: number;
}) {
    const chip = (kind: KindFilter, label: string, icon: React.ReactNode, count: number, tone?: string) => {
        const pressed = value === kind,
            empty = count === 0 && !pressed;
        const button = (
            <button
                type="button"
                aria-pressed={pressed}
                aria-disabled={empty || undefined}
                data-kind-filter={kind}
                onClick={() => {
                    if (!empty) onChange(kind);
                }}
                className={cn(
                    'inline-flex h-control-sm items-center gap-1.5 rounded-control border px-2 text-ui-sm whitespace-nowrap transition-colors duration-(--ui-dur-fast) ease-standard',
                    'outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent pointer-coarse:h-touch',
                    pressed
                        ? 'border-accent bg-accent-soft text-accent-soft-ink'
                        : 'border-line bg-panel text-fg-2 hover:border-line-strong hover:bg-hover hover:text-fg-1',
                    empty && 'opacity-50 hover:border-line hover:bg-panel hover:text-fg-2',
                    tone
                )}
            >
                {icon}
                {label}
                <span className="font-mono text-fg-3 tabular-nums">{count}</span>
            </button>
        );
        return <React.Fragment key={kind}>{empty ? <SimpleTooltip label={text('home.filterEmpty')}>{button}</SimpleTooltip> : button}</React.Fragment>;
    };
    // 只列有作品的种类；只有一种时整行不画。
    const present = recentKinds.filter(kind => (counts?.[kind] ?? 0) > 0 || value === kind);
    if (present.length < 2) return null;
    return (
        <div role="group" aria-label={text('home.filter')} className="flex flex-wrap gap-1.5">
            {chip('all', text('home.filterAll'), <LayoutGrid aria-hidden="true" className="size-3.5 shrink-0 text-fg-3" />, total)}
            {present.map(kind => {
                const look = projectLook(kind);
                return chip(
                    kind,
                    projectKindLabel(kind),
                    <look.icon aria-hidden="true" className={cn('size-3.5 shrink-0', toneInk[look.tone])} />,
                    counts?.[kind] ?? 0
                );
            })}
        </div>
    );
}

/** 首页的「我的作品」：标题、数量和「⋯」（从备份恢复）一行，下面是种类筛选片、作品列表和「显示更多」。超过 8 件才出现搜索。 */
export function MyWorks({
    works,
    capture,
    loading,
    menu
}: {
    works: RecentWork[];
    capture: (work: RecentWork) => string | undefined;
    loading: boolean;
    menu: (work: RecentWork) => React.ReactNode;
}) {
    const locale = useLocaleTag();
    const counts = React.useMemo(() => {
        const result = Object.fromEntries(recentKinds.map(kind => [kind, 0])) as Record<RecentKind, number>;
        for (const work of works) result[work.kind]++;
        return result;
    }, [works]);
    const [filter, setFilter] = React.useState<KindFilter>('all');
    const [query, setQuery] = React.useState('');
    const [limit, setLimit] = React.useState(pageSize);
    const needle = query.trim().toLocaleLowerCase(locale);
    const matching = works.filter(work => (filter === 'all' || work.kind === filter) && (!needle || work.name.toLocaleLowerCase(locale).includes(needle)));
    const shown = matching.slice(0, limit);
    return (
        <section id="my-works" aria-labelledby="my-works-title" className="grid min-w-0 scroll-mt-4 gap-3">
            <div className="flex min-w-0 flex-wrap items-center gap-3">
                <h2 id="my-works-title" className="m-0 shrink-0 text-ui font-semibold text-fg-2">
                    {text('home.mine')}
                </h2>
                <span className="font-mono text-ui-sm text-fg-3 tabular-nums">{works.length}</span>
                <span className="flex-1" />
                {works.length > 8 && (
                    <SearchInput
                        className="w-64 max-sm:w-full"
                        value={query}
                        onValueChange={value => {
                            setQuery(value);
                            setLimit(pageSize);
                        }}
                        label={text('home.search')}
                        clearLabel={text('home.searchClear')}
                        placeholder={text('home.search')}
                        shortcutKey="/"
                        count={
                            <span className="shrink-0 font-mono text-ui-sm text-fg-3 tabular-nums">
                                {text('home.shown', {shown: matching.length, total: works.length})}
                            </span>
                        }
                    />
                )}
                <DropdownMenu>
                    <DropdownMenuTrigger
                        render={
                            <IconButton size="icon-sm" data-action="home-works-more" label={t('projects.workshopHome.moreActions')} icon={<MoreHorizontal />} />
                        }
                    />
                    <DropdownMenuContent align="end" className="w-44">
                        <DropdownMenuItem render={<a href="/settings#settings-data" className="no-underline" />}>
                            <FolderOpen />
                            {text('home.restore')}
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            </div>
            {loading && (
                <div aria-busy="true" aria-label={text('home.loading')} className="grid gap-2">
                    {[0, 1, 2].map(index => (
                        <Skeleton key={index} className="h-14" />
                    ))}
                </div>
            )}
            {works.length > 0 && (
                <>
                    <KindChips
                        value={filter}
                        onChange={next => {
                            setFilter(next);
                            setLimit(pageSize);
                        }}
                        counts={counts}
                        total={works.length}
                    />
                    {matching.length ? (
                        <ul
                            data-slot="home-work-list"
                            className="m-0 grid min-w-0 list-none divide-y divide-line overflow-hidden rounded-overlay border border-line bg-panel p-0 motion-safe:animate-in motion-safe:fade-in-0"
                        >
                            {shown.map(work => (
                                <WorkRow key={work.key} work={work} capture={capture(work)} locale={locale} menu={menu(work)} />
                            ))}
                        </ul>
                    ) : (
                        <p className="m-0 rounded-overlay border border-dashed border-line-strong px-6 py-8 text-center text-ui text-fg-3">
                            {text('home.noMatch')}
                        </p>
                    )}
                    {matching.length > shown.length && (
                        <Button variant="outline" className="justify-self-center" data-action="show-more" onClick={() => setLimit(value => value + pageSize)}>
                            {text('home.more', {count: matching.length - shown.length})}
                        </Button>
                    )}
                </>
            )}
        </section>
    );
}
