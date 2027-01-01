import {createContext, lazy, Suspense, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode} from 'react';
import {useBlocker, useNavigate} from '@tanstack/react-router';
import {Eye, FilePen, FolderOpen, LogIn, Trash2, TriangleAlert, Upload, type LucideIcon} from 'lucide-react';
import {t, languageTag, getLanguage, localized} from '../../shared/i18n/i18n.ts';
import {enemyGroupName, otherGroup} from '../../forge/community-groups.ts';
import {isAuthoringProjectKind, type CommunityResourceStatus} from '../../forge/api-contract.ts';
import {editorsHere} from '../../shared/desktop-host.ts';
import {projectEditorPath, projectKindLabel} from '../../shared/storage/project-kinds.ts';
import {expeditionIdFromSource} from '../../forge/map/map-expedition-source.ts';
import {cn} from '../../shared/lib/utils.ts';
import {leaveRefusals} from '../../shared/editor/leave-refusals.ts';
import {Button, type ButtonProps} from '../../shared/ui/button.tsx';
import {Card, CardMeta} from '../../shared/ui/card.tsx';
import {DialogShell} from '../../shared/editor/dialog-shell.tsx';
import {confirm} from '../../shared/ui/alert-dialog.tsx';
import {InlineNotice} from '../../shared/ui/inline-notice.tsx';
import {Textarea} from '../../shared/ui/input.tsx';
import {notify} from '../../shared/ui/toast.tsx';
import {PublicationReport} from '../../shared/ui/publication-report.tsx';
import {Skeleton} from '../../shared/ui/skeleton.tsx';
import {SimpleTooltip} from '../../shared/ui/tooltip.tsx';
import {ResourceStats} from './community-usage.tsx';
import type {Share} from '../../shared/api/published-projects.ts';
import {PublicationDetailsButton} from './community-publication.tsx';
import {accountName, failureText} from '../../shared/api/community-resources.ts';
import {errorDetails} from '../../shared/lib/error-details.ts';
import {projectLook} from '../../shared/visual/kinds.ts';
import type {Tone} from '../../shared/visual/tone.ts';
import {Backdrop, IconTile, ToneBadge} from '../../shared/visual/pieces.tsx';
import {EmptyIllustration} from '../../shared/visual/empty-state.tsx';
import {Empty} from '../../shared/ui/empty.tsx';

export const tr = (key: string, params?: Record<string, unknown>) => t('community.' + key, params);
/** A project kind's name: the authoring kinds are named by their editors, the rest by the community copy. */
export const kindLabel = (kind: string) =>
    kind === 'image' ? t('customImage.communityTitle') : isAuthoringProjectKind(kind) ? projectKindLabel(kind) : tr(kind);
/** 二级分类的名字：装备槽位与行为挂载对象用社区文案，地图写层级，敌人用和地图放置面板同一份底体名册。 */
export function groupLabel(kind: string, group: string) {
    if (group === otherGroup) return tr('groupOther');
    if (kind === 'map') return tr('groupTier', {tier: group});
    if (kind === 'enemy') {
        const name = enemyGroupName(group);
        return name ? localized(name) : group;
    }
    return tr('group.' + kind + '.' + group);
}
export const dateTime = (value: number) => new Date(value).toLocaleString(languageTag());
export const fieldLabel = 'grid min-w-0 gap-1.5 text-ui-sm font-medium text-fg-2';
/** A navigation that looks like a button: the shared Button rendered as a link (the router takes its click). */
export function LinkButton({
    href,
    variant = 'outline',
    size = 'sm',
    children
}: {
    href: string;
    variant?: ButtonProps['variant'];
    size?: ButtonProps['size'];
    children: ReactNode;
}) {
    return (
        <Button variant={variant} size={size} nativeButton={false} role="link" className="no-underline" render={<a href={href} />}>
            {children}
        </Button>
    );
}

// Leaving with an unsent form or a running request is refused, with a note saying why (the old page's
// `navigation.unapplied` guard). Every form and request registers its own key; the page holds the blocker.
type Guard = {setDirty: (key: string, dirty: boolean) => void};
const GuardContext = createContext<Guard>({setDirty() {}});
export function PageGuard({children}: {children: ReactNode}) {
    const dirty = useRef(new Set<string>());
    const guard = useMemo<Guard>(
        () => ({
            setDirty(key, value) {
                if (value) dirty.current.add(key);
                else dirty.current.delete(key);
            }
        }),
        []
    );
    const unsaved = useCallback(() => dirty.current.size > 0, []);
    useBlocker({
        shouldBlockFn: () => {
            if (!unsaved()) return false;
            notify(t('navigation.unapplied'), {id: 'community-unsaved'});
            leaveRefusals.emit();
            return true;
        },
        enableBeforeUnload: unsaved
    });
    return <GuardContext.Provider value={guard}>{children}</GuardContext.Provider>;
}
/** Marks this component's unsent input (or work in flight) so the page will not be left under it. */
export function useDirty() {
    const guard = useContext(GuardContext),
        key = useId();
    useEffect(() => () => guard.setDirty(key, false), [guard, key]);
    return useCallback((dirty: boolean) => guard.setDirty(key, dirty), [guard, key]);
}
/** One request at a time from a control: busy while it runs, its failure reported in the community's own words.
 * The request owns its navigation guard until settlement, even if its row is collapsed or filtered out. */
export function useRun() {
    const [busy, setBusy] = useState(false),
        running = useRef(false),
        guard = useContext(GuardContext),
        key = useId();
    const run = useCallback(
        async (action: () => Promise<unknown>) => {
            if (running.current) return false;
            running.current = true;
            setBusy(true);
            guard.setDirty(key, true);
            try {
                await action();
                return true;
            } catch (error) {
                notify(failureText(error), {id: 'community-error', details: errorDetails(error)});
                return false;
            } finally {
                running.current = false;
                setBusy(false);
                guard.setDirty(key, false);
            }
        },
        [guard, key]
    );
    return {busy, run};
}
export const sent = (key = 'sent') => notify(tr(key), {type: 'success', id: 'community-success'});

// 没登录时这一页一件事都做不了，所以它是整块区域的空态，不是一条贴在内容上方的提示——
// InlineNotice 是一行横条，被拉满一屏高以后图标停在顶上、按钮停在中间，看着像坏了。
export function SignInPrompt({reason = 'signin'}: {reason?: 'signin' | 'signinMine' | 'signinShare' | 'noRole'}) {
    return (
        <Empty
            icon={<EmptyIllustration art="community" tone="community" />}
            className="my-4"
            title={tr(reason)}
            description={reason === 'noRole' ? undefined : tr(editorsHere() ? 'localWorksHelp' : 'signinSiteHelp')}
            actions={
                <>
                    <LinkButton href="/account#security">
                        <LogIn />
                        {tr('account')}
                    </LinkButton>
                    {reason !== 'noRole' && editorsHere() && <LinkButton href="/">{tr('localWorks')}</LinkButton>}
                </>
            }
        />
    );
}

/** A reason form behind a disclosure: report, take down, suspend. The reason is required. */
export function ReasonAction({
    title,
    label,
    onSubmit,
    danger = false,
    description,
    className
}: {
    title: string;
    label?: string;
    onSubmit: (reason: string) => Promise<string | false | void>;
    danger?: boolean;
    description?: string;
    className?: string;
}) {
    const [open, setOpen] = useState(false),
        [reason, setReason] = useState(''),
        setDirty = useDirty(),
        {busy, run} = useRun(),
        disclosure = useRef<HTMLDetailsElement>(null);
    const discard = () => {
        if (busy) return;
        setReason('');
        setDirty(false);
        setOpen(false);
        disclosure.current?.querySelector('summary')?.focus();
    };
    return (
        <details
            ref={disclosure}
            data-reason-action={title}
            open={open}
            onToggle={event => setOpen(event.currentTarget.open)}
            className={cn('text-ui-sm', className)}
        >
            <Button
                variant={danger ? 'destructive-ghost' : 'ghost'}
                size="sm"
                nativeButton={false}
                render={<summary />}
                className="w-fit list-none [&::-webkit-details-marker]:hidden"
            >
                {label ?? tr(title)}
            </Button>
            <form
                className="mt-2 grid max-w-[620px] gap-3"
                onSubmit={event => {
                    event.preventDefault();
                    void run(async () => {
                        const done = await onSubmit(reason.trim());
                        if (done === false) return;
                        setReason('');
                        setDirty(false);
                        setOpen(false);
                        sent(done || 'sent');
                    });
                }}
            >
                {description && <p className="m-0 text-ui-sm text-fg-3">{description}</p>}
                <label className={fieldLabel}>
                    {tr('reason')}
                    <Textarea
                        name="reason"
                        required
                        maxLength={1000}
                        value={reason}
                        disabled={busy}
                        onChange={event => {
                            setReason(event.target.value);
                            setDirty(event.target.value !== '');
                        }}
                    />
                </label>
                <div className="flex flex-wrap gap-2">
                    <Button type="submit" size="sm" variant={danger ? 'destructive' : 'secondary'} disabled={busy || !reason.trim()}>
                        {label ?? tr(title)}
                    </Button>
                    <Button type="button" size="sm" variant="outline" disabled={busy} onClick={discard}>
                        {tr('cancel')}
                    </Button>
                </div>
            </form>
        </details>
    );
}

/** 作品类型：这种作品的图标和名字。徽章是中性的——卡片前面的图标方块已经用这种作品的含义色，不再重复一次。 */
export function KindBadge({kind}: {kind: string}) {
    const look = projectLook(kind);
    return (
        <span data-kind={kind} className="contents">
            <ToneBadge tone="neutral" icon={look.icon}>
                {kindLabel(kind)}
            </ToneBadge>
        </span>
    );
}

export interface PreviewDialogProps {
    item: {id: string; kind: string; title: string; description?: string};
    published: boolean;
    downloadable?: boolean;
    onClose: () => void;
}
const LazyPreviewDialog = lazy(() => import('./community-preview-dialog.tsx').then(module => ({default: module.CommunityPreviewDialog})));
/** Preview, project bytes and integration exporters load only after the reader opens a card. */
export function PreviewDialog(props: PreviewDialogProps) {
    return (
        <Suspense
            fallback={
                <DialogShell
                    open
                    onOpenChange={open => {
                        if (!open) props.onClose();
                    }}
                    size="lg"
                    title={props.item.title}
                    description={props.item.description || undefined}
                >
                    <Skeleton className="h-60" />
                </DialogShell>
            }
        >
            <LazyPreviewDialog {...props} />
        </Suspense>
    );
}

/** The editor path that opens a personal, source-marked copy of a community project (the editor reads ?share=).
 * A map or Rundown opened from a Rundown's picker keeps that Rundown as its destination. */
export function openEditorPath(kind: string, id: string) {
    const target = ['map', 'rundown'].includes(kind) ? new URLSearchParams(location.search).get('targetRundown') : null;
    return projectEditorPath(kind) + '?share=' + encodeURIComponent(id) + (target ? '&rundown=' + encodeURIComponent(target) : '');
}
/** Where an author's own upload came from: the private document it was published from. */
export function sourcePath(item: Share) {
    const source = item.source_document_id!;
    if (isAuthoringProjectKind(item.kind)) return projectEditorPath(item.kind) + '?document=' + encodeURIComponent(source);
    if (item.kind === 'weapon') return '/workshop?project=' + encodeURIComponent(source);
    if (item.kind === 'model') return '/model-workshop?model=' + encodeURIComponent(source);
    const expedition = item.kind === 'map' ? expeditionIdFromSource(source) : null;
    return expedition ? '/map?sourceExpedition=' + encodeURIComponent(expedition) : '/map?rundown=' + encodeURIComponent(source);
}

type CardMode = {
    own?: boolean;
    compact?: boolean;
    onDelete?: () => Promise<void>;
    onModerate?: (reason: string) => Promise<void>;
    onReport?: (reason: string) => Promise<void>;
};
/** 一个资源状态的读者文字。 */
export const stateText = (state: CommunityResourceStatus) => tr(state);
/** 作者删除自己的东西：确认一次就真删，不能恢复。 */
export function DeleteAction({help, onDelete}: {help: string; onDelete: () => Promise<void>}) {
    return (
        <Button
            variant="destructive-ghost"
            size="sm"
            data-delete-action=""
            onClick={() => void confirm({title: tr('deleteConfirm'), message: help, confirmLabel: tr('deleteAction'), danger: true, onConfirm: onDelete})}
        >
            <Trash2 />
            {tr('deleteAction')}
        </Button>
    );
}

/** 社区卡片的统一外形（作品卡和音频卡同一种写法）：顶上一条含义色微光的图块，居中一个大号种类图标，左上角种类徽章；
 *  下面是标题（最多两行）、作者与时间、状态，正文，底部一条操作栏。同一行的卡等高，操作栏贴底。 */
export function CommunityCard({
    tone,
    icon,
    title,
    badges,
    meta,
    footer,
    children,
    className,
    ...props
}: {
    tone: Tone;
    icon: LucideIcon;
    title: ReactNode;
    badges?: ReactNode;
    meta?: ReactNode;
    footer?: ReactNode;
    children?: ReactNode;
    className?: string;
} & Record<`data-${string}`, string>) {
    return (
        <Card {...props} className={cn('gap-0 bg-panel p-0 [overflow-wrap:anywhere] hover:border-line-strong', className)}>
            <div
                data-slot="community-card-media"
                className="relative isolate flex h-28 shrink-0 items-center justify-center border-b border-line bg-raised max-[760px]:h-20"
            >
                <Backdrop tone={tone} className="-z-10" />
                <IconTile icon={icon} tone={tone} size="xl" />
                {badges && <div className="absolute inset-x-3 top-3 flex flex-wrap items-start gap-1">{badges}</div>}
            </div>
            <div className="grid min-w-0 gap-2 px-4 pt-3 pb-3.5">
                <h3 className="m-0 line-clamp-2 min-w-0 text-section leading-snug text-fg-1">{title}</h3>
                {meta && <CardMeta className="flex-wrap gap-x-3 gap-y-1 tabular-nums">{meta}</CardMeta>}
                {children}
            </div>
            {footer && (
                <div data-slot="community-card-actions" className="mt-auto flex min-w-0 flex-wrap items-center gap-2 border-t border-line px-4 py-2.5">
                    {footer}
                </div>
            )}
        </Card>
    );
}
/** 社区卡片的网格：1600 宽三列、1280 宽两列，窄屏一列；卡宽够操作栏一行放下。同一行的卡等高。 */
export const cardGrid = 'grid grid-cols-[repeat(auto-fill,minmax(min(100%,340px),1fr))] gap-4 max-[760px]:gap-3';

/** 作者：名字首字的小圆头像加名字。 */
export function AuthorName({name: author}: {name: string}) {
    const name = accountName(author);
    return (
        <span data-community-author="" className="inline-flex min-w-0 items-center gap-1.5 font-medium text-fg-2">
            <span
                aria-hidden="true"
                className="grid size-5 shrink-0 place-items-center rounded-full border border-line bg-raised text-label font-semibold text-fg-2 uppercase"
            >
                {Array.from(name.trim())[0] ?? '?'}
            </span>
            <span className="min-w-0 truncate">{name}</span>
        </span>
    );
}
const relativeSteps: [Intl.RelativeTimeFormatUnit, number][] = [
    ['week', 6048e5],
    ['day', 864e5],
    ['hour', 36e5],
    ['minute', 6e4]
];
/** 一个月内写相对时间（「3 天前」），更早写日期；悬停看到完整的日期和时刻。 */
function relativeDate(value: number, now = Date.now()) {
    const diff = value - now;
    if (Math.abs(diff) >= 30 * 864e5) return new Date(value).toLocaleDateString(languageTag(), {year: 'numeric', month: 'short', day: 'numeric'});
    const format = new Intl.RelativeTimeFormat(languageTag(), {numeric: 'auto'});
    for (const [unit, size] of relativeSteps) if (Math.abs(diff) >= size) return format.format(Math.round(diff / size), unit);
    return format.format(0, 'second');
}
export function RelativeTime({value}: {value: number}) {
    return (
        <SimpleTooltip label={dateTime(value)}>
            <time dateTime={new Date(value).toISOString()} className="text-fg-3">
                {relativeDate(value)}
            </time>
        </SimpleTooltip>
    );
}

/** 卡片网格末尾的一张虚线卡：结果不多时，空出来的位置请读者分享自己的作品。 */
export function ShareInvite() {
    const navigate = useNavigate();
    return (
        <div
            data-share-invite=""
            className="flex min-h-56 flex-col items-center justify-center gap-3 rounded-control border border-dashed border-line-strong p-6 text-center"
        >
            <IconTile icon={Upload} tone="community" size="lg" />
            <div className="grid max-w-[34ch] gap-1">
                <p className="m-0 text-section font-semibold text-fg-1">{tr('shareCtaTitle')}</p>
                <p className="m-0 text-ui-sm text-fg-3">{tr('shareCtaBody')}</p>
            </div>
            <Button variant="outline" size="sm" onClick={() => void navigate({to: '.', search: true, hash: 'share'} as never)}>
                <Upload />
                {tr('create')}
            </Button>
        </div>
    );
}

/** One published project: what it is, who shared it, what the server checked, and what the reader may do with it. */
export function ShareCard({item, own = false, compact = false, onDelete, onModerate, onReport}: {item: Share} & CardMode) {
    const [previewing, setPreviewing] = useState(false);
    const missing = !!item.removedResources?.length;
    const actions = (
        <>
            <PublicationDetailsButton id={item.id} title={item.title} />
            {own && editorsHere() && item.source_document_id && (
                <LinkButton href={sourcePath(item)}>
                    <FolderOpen />
                    {tr('openSource')}
                </LinkButton>
            )}
            {editorsHere() && (
                <LinkButton href={openEditorPath(item.kind, item.id)} variant={compact ? 'outline' : 'secondary'}>
                    <FilePen />
                    {tr('openEditor')}
                </LinkButton>
            )}
            <Button variant={compact ? 'outline' : 'ghost'} size="sm" data-share-preview="" onClick={() => setPreviewing(true)}>
                <Eye />
                {tr('preview')}
            </Button>
        </>
    );
    // 举报、下架是按需展开的次要操作，靠右排在操作栏里，展开后占满一整行；发布检查是一枚状态徽章，点开看明细。
    const report = <PublicationReport report={item.checks} />;
    const secondary = (
        <>
            {onDelete && <DeleteAction help={tr('deleteWorkHelp')} onDelete={onDelete} />}
            {onModerate && <ReasonAction className="open:basis-full" title="takedown" danger description={tr('takedownHelp')} onSubmit={onModerate} />}
            {onReport && (
                <ReasonAction
                    className="open:basis-full"
                    title="report"
                    onSubmit={async reason => {
                        await onReport(reason);
                        return 'reportSent';
                    }}
                />
            )}
        </>
    );
    const preview = previewing && <PreviewDialog item={item} published onClose={() => setPreviewing(false)} />;
    if (compact)
        return (
            <div data-share={item.id} className="grid min-w-0 gap-3 [overflow-wrap:anywhere]">
                <div className="flex flex-wrap items-center gap-2">{actions}</div>
                <ResourceStats counts={item} />
                {item.description && <p className="m-0 max-w-[80ch] text-ui whitespace-pre-wrap text-fg-2">{item.description}</p>}
                <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
                    {report}
                    {secondary}
                </div>
                {preview}
            </div>
        );
    const look = projectLook(item.kind);
    return (
        <CommunityCard
            data-share={item.id}
            tone={look.tone}
            icon={look.icon}
            title={item.title}
            badges={
                <>
                    <KindBadge kind={item.kind} />
                    {item.group && item.group !== otherGroup && (
                        <span data-group={item.group} className="contents">
                            <ToneBadge tone="neutral">{groupLabel(item.kind, item.group)}</ToneBadge>
                        </span>
                    )}
                    {missing && (
                        <ToneBadge tone="warn" icon={TriangleAlert} data-missing-resources="">
                            {tr('missingResources')}
                        </ToneBadge>
                    )}
                </>
            }
            meta={
                <>
                    {item.author && <AuthorName name={item.author} />}
                    <RelativeTime value={item.created} />
                    {report}
                </>
            }
            footer={
                <>
                    {actions}
                    <span aria-hidden="true" className="flex-1" />
                    {secondary}
                </>
            }
        >
            {item.description && (
                <p title={item.description} className="m-0 line-clamp-2 text-ui-sm whitespace-pre-wrap text-fg-2">
                    {item.description}
                </p>
            )}
            <ResourceStats counts={item} />
            {preview}
        </CommunityCard>
    );
}

/** A list that is loading, failed, empty or ready: the one place those states look the same across the views. */
export function ListState({
    pending,
    error,
    empty,
    onRetry,
    emptyActions,
    emptyTitle = 'empty',
    emptyHelp = 'emptyHelp',
    children
}: {
    pending: boolean;
    error: unknown;
    empty: boolean;
    onRetry: () => void;
    emptyActions?: ReactNode;
    emptyTitle?: string;
    emptyHelp?: string;
    children: ReactNode;
}) {
    if (pending)
        return (
            <div data-community-results="loading" aria-busy="true" className={cn(cardGrid, 'py-1')}>
                <p role="status" className="sr-only">
                    {tr('loading')}
                </p>
                {[0, 1, 2, 3].map(index => (
                    <Skeleton key={index} className="h-64" />
                ))}
            </div>
        );
    if (error)
        return (
            <div data-community-results="error">
                <InlineNotice
                    tone="danger"
                    title={failureText(error)}
                    action={
                        <Button variant="outline" size="sm" onClick={onRetry}>
                            {tr('retry')}
                        </Button>
                    }
                />
            </div>
        );
    if (empty)
        return (
            <div data-community-results="empty">
                <Empty
                    icon={<EmptyIllustration art="community" tone="community" />}
                    className="my-4"
                    title={tr(emptyTitle)}
                    description={tr(emptyHelp)}
                    actions={emptyActions}
                />
            </div>
        );
    return (
        <div data-community-results="ready" className="contents">
            {children}
        </div>
    );
}
