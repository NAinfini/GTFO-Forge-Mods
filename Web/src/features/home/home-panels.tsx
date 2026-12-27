import * as React from 'react';
import {useQuery} from '@tanstack/react-query';
import {ArrowRight, ChevronRight, FolderOpen, HardDrive, Plus, Upload} from 'lucide-react';
import {pageRoutes} from '../../forge/page-routes.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {cn} from '../../shared/lib/utils.ts';
import {DialogShell} from '../../shared/editor/dialog-shell.tsx';
import {lastBackup} from '../../shared/storage/backup-record.ts';
import {projectKindLabel} from '../../shared/storage/project-kinds.ts';
import {Button} from '../../shared/ui/button.tsx';
import {gameBackdrop} from '../../shared/ui/continue-card.tsx';
import {Lamp} from '../../shared/ui/status-badge.tsx';
import {Skeleton} from '../../shared/ui/skeleton.tsx';
import {relativeTime, useLocaleTag} from '../../shared/ui/work-card.tsx';
import {EmptyIllustration} from '../../shared/visual/empty-state.tsx';
import {projectLook, workshopKinds, workshopLooks, type WorkshopKind} from '../../shared/visual/kinds.ts';
import {IconTile} from '../../shared/visual/pieces.tsx';
import {toneColor} from '../../shared/visual/tone.ts';
import {loadDeviceStorage, loadRundownSummary, type RundownLevel} from './home-data.ts';
import type {RecentWork} from './recent-works.ts';
import {formatBytes, formatNumber} from '../../shared/i18n/format.ts';

const text = (key: string, params?: Record<string, unknown>) => t('projects.' + key, params);
export const focusRing = 'outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-accent';
export const workId = (work: RecentWork) => (work.key.startsWith(work.kind + ':') ? work.key.slice(work.kind.length + 1) : work.key);

const workshopPage: Record<WorkshopKind, 'map' | 'room-editor' | 'enemy-editor' | 'workshop' | 'logic' | 'model-workshop'> = {
    map: 'map',
    room: 'room-editor',
    enemy: 'enemy-editor',
    gear: 'workshop',
    behavior: 'logic',
    model: 'model-workshop'
};
const workshopHref = (kind: WorkshopKind) => pageRoutes.find(page => page.id === workshopPage[kind])!.path;
const BACKUP_DUE = 7 * 24 * 60 * 60 * 1000;

/** 新建作品：首页唯一的琥珀按钮。点开 md 弹窗，六个工坊各一行（图标方块、工坊名、一句短语），点一行进那个工坊的着陆页。 */
export function NewWorkButton({className}: {className?: string}) {
    const [open, setOpen] = React.useState(false);
    return (
        <>
            <Button size="lg" data-action="new-work" className={className} onClick={() => setOpen(true)}>
                <Plus />
                {text('home.newWork')}
            </Button>
            <DialogShell open={open} onOpenChange={setOpen} title={text('home.newWork')} size="md">
                <ul className="m-0 grid list-none gap-1 p-0">
                    {workshopKinds.map(kind => {
                        const look = workshopLooks[kind];
                        return (
                            <li key={kind}>
                                <a
                                    href={workshopHref(kind)}
                                    data-new-work={kind}
                                    className={cn(
                                        'group/new flex min-w-0 items-center gap-3 rounded-control px-2 py-2 text-fg-1 no-underline transition-colors duration-(--ui-dur-fast) ease-standard hover:bg-hover',
                                        focusRing
                                    )}
                                >
                                    <IconTile icon={look.icon} tone={look.tone} />
                                    <span className="w-24 shrink-0 truncate text-ui font-semibold">{t('site.' + workshopPage[kind])}</span>
                                    <span className="min-w-0 flex-1 truncate text-ui text-fg-3">{text('workshop.' + kind + 'Purpose')}</span>
                                    <ArrowRight
                                        aria-hidden="true"
                                        className="size-4 shrink-0 text-fg-4 transition-transform duration-(--ui-dur-fast) group-hover/new:text-fg-2 motion-safe:group-hover/new:translate-x-0.5"
                                    />
                                </a>
                            </li>
                        );
                    })}
                </ul>
            </DialogShell>
        </>
    );
}

/** 本机还没有作品：真实游戏画面作底，一句话、「新建作品」和「从备份恢复」。 */
export function EmptyHome() {
    return (
        <section
            data-slot="home-empty"
            className="relative isolate grid min-h-96 min-w-0 place-items-center overflow-hidden rounded-overlay border border-line bg-panel p-8 text-center shadow-e2 max-sm:min-h-80 max-sm:p-5"
        >
            <span aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10">
                <img src={gameBackdrop} alt="" decoding="async" className="absolute inset-0 size-full scale-110 object-cover opacity-35 blur-xl saturate-125" />
                <span className="absolute inset-0 bg-[radial-gradient(70%_80%_at_50%_45%,color-mix(in_oklab,var(--ui-bg-panel)_55%,transparent),var(--ui-bg-panel))]" />
                <span className="absolute inset-0 opacity-50 [background-image:radial-gradient(var(--ui-line-strong)_1px,transparent_1.5px)] [background-size:16px_16px] [mask-image:radial-gradient(60%_60%_at_50%_50%,transparent,black)]" />
                <span className="absolute inset-x-0 top-0 h-px bg-[linear-gradient(90deg,transparent,var(--ui-accent)_50%,transparent)] shadow-[0_0_16px_var(--ui-accent)]" />
            </span>
            <div className="grid justify-items-center gap-4">
                <EmptyIllustration art="works" tone="neutral" />
                <p className="m-0 text-section text-fg-1">{text('home.emptyTitle')}</p>
                <div className="flex flex-wrap justify-center gap-2">
                    <NewWorkButton />
                    <Button size="lg" variant="outline" nativeButton={false} render={<a href="/settings#settings-data" />}>
                        <FolderOpen />
                        {text('home.restore')}
                    </Button>
                </div>
            </div>
        </section>
    );
}

/** 一关的图：这一关里第一间有图的房间（原版缩略图，或自己房间的截图）；第二张小图叠在角上。没有图就只画档位色和关号。 */
function LevelTile({level, images, tone}: {level: RundownLevel; images: string[]; tone: string}) {
    const [broken, setBroken] = React.useState<ReadonlySet<string>>(new Set());
    const shown = images.filter(src => !broken.has(src)),
        fail = (src: string) => setBroken(current => new Set(current).add(src));
    const label = level.tier + level.index;
    return (
        <li className="grid min-w-0 content-start gap-1.5" data-home-level={label}>
            <span className="relative block aspect-[4/3] overflow-hidden rounded-control border border-line bg-stage">
                {shown[0] ? (
                    <img src={shown[0]} alt="" loading="lazy" decoding="async" onError={() => fail(shown[0]!)} className="size-full object-cover" />
                ) : (
                    <span
                        aria-hidden="true"
                        className="absolute inset-0 bg-[radial-gradient(90%_90%_at_30%_20%,color-mix(in_oklab,var(--kind)_22%,transparent),transparent)] [background-image:radial-gradient(var(--ui-line-strong)_1px,transparent_1.5px)] [background-size:10px_10px] opacity-70"
                    />
                )}
                {shown[1] && (
                    <img
                        src={shown[1]}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        onError={() => fail(shown[1]!)}
                        className="absolute right-1.5 bottom-1.5 h-2/5 w-2/5 rounded-key border border-line object-cover shadow-e2"
                    />
                )}
                <span
                    className="absolute top-1.5 left-1.5 rounded-key border border-(--kind) bg-[color-mix(in_oklab,var(--ui-bg-panel)_82%,transparent)] px-1.5 font-mono text-ui-sm leading-5 font-semibold text-fg-1 tabular-nums shadow-e1 backdrop-blur-sm"
                    style={{'--kind': tone} as React.CSSProperties}
                >
                    {label}
                </span>
            </span>
            <span className="truncate text-ui-sm font-medium text-fg-1" title={level.name || label}>
                {level.name || label}
            </span>
            <span className="truncate font-mono text-[0.6875rem] text-fg-3 tabular-nums">
                {text('home.levelZones', {count: level.zones})} · {text('home.levelRooms', {count: level.rooms})}
            </span>
        </li>
    );
}

const tileLimit = 4;

/** 最近那份 Rundown：名字、几关几间房、A–E 每档几关，下面是各关的房间截图。整块链到那份 Rundown。只用真实数据：没有图的关不编图。 */
export function RundownPanel({work, roomCapture}: {work: RecentWork; roomCapture: (id: string) => string | undefined}) {
    const summary = useQuery({
        queryKey: ['home', 'rundown-summary', work.key, work.updatedAt],
        queryFn: ({signal}) => loadRundownSummary(workId(work), signal)
    });
    const look = projectLook(work.kind),
        kind = toneColor[look.tone];
    if (summary.isPending) return <Skeleton className="h-72 rounded-overlay" />;
    const data = summary.data;
    if (!data) return null;
    const levels = data.levels.slice(0, tileLimit),
        more = data.levels.length - levels.length;
    const perTier = new Map(data.tiers.map(tier => [tier, data.levels.filter(level => level.tier === tier).length]));
    return (
        <section
            data-slot="home-rundown"
            aria-labelledby="home-rundown-title"
            style={{'--kind': kind} as React.CSSProperties}
            className="relative isolate grid min-w-0 gap-4 overflow-hidden rounded-overlay border border-line bg-panel p-4 shadow-e1"
        >
            <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-24 bg-[linear-gradient(180deg,color-mix(in_oklab,var(--kind)_14%,transparent),transparent)]"
            />
            <a href={work.href} className={cn('group/rundown flex min-w-0 items-start gap-3 rounded-control text-fg-1 no-underline', focusRing)}>
                <IconTile icon={look.icon} tone={look.tone} />
                <span className="grid min-w-0 flex-1 gap-0.5">
                    <span className="text-ui-sm text-fg-3">{projectKindLabel(work.kind)}</span>
                    <span id="home-rundown-title" className="truncate text-ui font-semibold">
                        {work.name || t('sharedUi.work.untitled')}
                    </span>
                </span>
                <ChevronRight
                    aria-hidden="true"
                    className="mt-2 size-4 shrink-0 text-fg-3 transition-transform duration-(--ui-dur-fast) motion-safe:group-hover/rundown:translate-x-0.5"
                />
            </a>
            <div className="flex min-w-0 items-end gap-5 border-y border-line py-3">
                <span className="grid gap-1">
                    <span className="font-mono text-title leading-none text-fg-1 tabular-nums">{data.levels.length}</span>
                    <span className="text-ui-sm text-fg-3">{text('home.statLevels')}</span>
                </span>
                <span className="grid gap-1">
                    <span className="font-mono text-title leading-none text-fg-1 tabular-nums">{data.rooms}</span>
                    <span className="text-ui-sm text-fg-3">{text('home.statRooms')}</span>
                </span>
                <span
                    className="ml-auto grid min-w-0 justify-items-end gap-1"
                    aria-label={text('home.statTiers') + ': ' + data.tiers.map(tier => tier + ' ' + perTier.get(tier)).join(', ')}
                >
                    <span className="flex gap-1">
                        {['A', 'B', 'C', 'D', 'E'].map(tier => (
                            <span
                                key={tier}
                                title={perTier.has(tier) ? tier + ' · ' + text('home.levelsCount', {count: perTier.get(tier)}) : tier}
                                className={cn(
                                    'grid h-5 min-w-5 place-items-center rounded-key border px-1 font-mono text-[0.6875rem] leading-none font-semibold tabular-nums',
                                    perTier.has(tier)
                                        ? 'border-(--kind) bg-[color-mix(in_oklab,var(--kind)_18%,transparent)] text-fg-1'
                                        : 'border-dashed border-line-strong text-fg-4'
                                )}
                            >
                                {tier}
                            </span>
                        ))}
                    </span>
                    <span className="text-ui-sm text-fg-3">{text('home.statTiers')}</span>
                </span>
            </div>
            {levels.length > 0 && (
                <ol className="m-0 grid list-none grid-cols-2 gap-x-3 gap-y-3 p-0 @md:grid-cols-3">
                    {levels.map(level => (
                        <LevelTile
                            key={level.id}
                            level={level}
                            tone={kind}
                            images={[...level.roomImages.native, ...level.roomImages.authored.flatMap(id => roomCapture(id) ?? [])]}
                        />
                    ))}
                </ol>
            )}
            {more > 0 && (
                <a href={work.href} className={cn('justify-self-start text-ui-sm text-fg-2 no-underline hover:text-fg-1', focusRing)}>
                    {text('home.levelsMore', {count: more})}
                </a>
            )}
        </section>
    );
}

/** 本机存储：「已用 / 总共」是主角（浏览器给这个站的配额），下面一条用量条；再下面各类作品占了多少；最后是备份状态和「备份」。 */
export function StorageCard() {
    const locale = useLocaleTag();
    const storage = useQuery({queryKey: ['home', 'device-storage'], queryFn: loadDeviceStorage, staleTime: 0, networkMode: 'always'});
    const last = (() => {
        try {
            return lastBackup('all');
        } catch {
            return null;
        }
    })();
    const due = last == null || Date.now() - last > BACKUP_DUE;
    const data = storage.data;
    const share = data?.usage != null && data.quota ? Math.min(1, data.usage / data.quota) : null;
    return (
        <section
            data-slot="device-storage"
            aria-labelledby="home-storage"
            className="grid min-w-0 content-start gap-4 rounded-overlay border border-line bg-panel p-4 shadow-e1"
        >
            <h2 id="home-storage" className="m-0 flex items-center gap-2 text-ui font-semibold text-fg-1">
                <HardDrive aria-hidden="true" className="size-4 text-fg-3" />
                {text('home.storage')}
            </h2>
            {storage.isPending ? (
                <Skeleton className="h-28" />
            ) : data ? (
                <>
                    {data.usage != null && data.quota != null ? (
                        <div className="grid gap-2" data-storage-usage="">
                            <p className="m-0 flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                                <span className="font-mono text-[1.75rem] leading-none font-semibold text-fg-1 tabular-nums">{formatBytes(data.usage)}</span>
                                <span className="font-mono text-ui text-fg-3 tabular-nums">/ {formatBytes(data.quota)}</span>
                            </p>
                            <div
                                role="meter"
                                aria-label={text('home.storageUsed')}
                                aria-valuemin={0}
                                aria-valuemax={data.quota}
                                aria-valuenow={data.usage}
                                aria-valuetext={formatBytes(data.usage) + ' / ' + formatBytes(data.quota)}
                                className="h-2 overflow-hidden rounded-full bg-stage"
                            >
                                <span
                                    className="block h-full min-w-1.5 rounded-full bg-[linear-gradient(90deg,var(--ui-accent),color-mix(in_oklab,var(--ui-accent)_60%,var(--ui-fg-1)))] motion-safe:transition-[width] motion-safe:duration-700"
                                    style={{width: Math.max(share ?? 0, 0.01) * 100 + '%'}}
                                />
                            </div>
                            <p className="m-0 flex justify-between gap-2 text-ui-sm text-fg-3">
                                <span>{text('home.storageUsed')}</span>
                                <span className="font-mono tabular-nums">
                                    {formatNumber(share ?? 0, {style: 'percent', maximumFractionDigits: share != null && share < 0.01 ? 2 : 1})}
                                </span>
                            </p>
                        </div>
                    ) : (
                        <p className="m-0 text-ui-sm text-fg-3">{text('home.storageUnknown')}</p>
                    )}
                    <div className="grid gap-2.5 border-t border-line pt-3">
                        <p className="m-0 flex items-baseline gap-2 text-ui-sm text-fg-2">
                            <span className="font-mono text-section leading-none text-fg-1 tabular-nums">{data.count}</span>
                            {text('home.storageCount', {count: data.count})}
                            {data.total > 0 && <span className="ml-auto font-mono text-fg-3 tabular-nums">{formatBytes(data.total)}</span>}
                        </p>
                        {data.total > 0 && (
                            <>
                                <div
                                    role="img"
                                    aria-label={data.byKind.map(row => projectKindLabel(row.kind) + ' ' + formatBytes(row.bytes)).join(', ')}
                                    className="flex h-1.5 min-w-0 gap-0.5 overflow-hidden rounded-full bg-stage"
                                >
                                    {data.byKind.map(row => (
                                        <span
                                            key={row.kind}
                                            className="h-full min-w-1"
                                            style={{flexGrow: row.bytes, flexBasis: 0, background: toneColor[projectLook(row.kind).tone]}}
                                        />
                                    ))}
                                </div>
                                <ul className="m-0 grid list-none grid-cols-2 gap-x-3 gap-y-1 p-0 text-ui-sm">
                                    {data.byKind.map(row => (
                                        <li key={row.kind} className="flex min-w-0 items-center gap-1.5">
                                            <span
                                                aria-hidden="true"
                                                className="size-2 shrink-0 rounded-[2px]"
                                                style={{background: toneColor[projectLook(row.kind).tone]}}
                                            />
                                            <span className="min-w-0 truncate text-fg-2">{projectKindLabel(row.kind)}</span>
                                            <span className="ml-auto shrink-0 font-mono text-fg-3 tabular-nums">{formatBytes(row.bytes)}</span>
                                        </li>
                                    ))}
                                </ul>
                            </>
                        )}
                        {data.failed && <p className="m-0 text-ui-sm text-warn-ink">{text('home.storageFailed')}</p>}
                    </div>
                </>
            ) : (
                <p className="m-0 text-ui-sm text-warn-ink">{text('home.storageFailed')}</p>
            )}
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
                <span className="inline-flex min-w-0 items-center gap-1.5 text-ui-sm text-fg-2">
                    <Lamp tone={due ? 'warn' : 'ok'} />
                    {due
                        ? last == null
                            ? text('home.backupNever')
                            : text('home.backupDue')
                        : text('home.backupLast', {time: relativeTime(last, Date.now(), locale)})}
                </span>
                <Button variant="outline" nativeButton={false} render={<a href="/settings#settings-data" />}>
                    <Upload />
                    {text('home.backup')}
                </Button>
            </div>
        </section>
    );
}
