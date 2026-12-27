import {useRef, useState, type ReactNode} from 'react';
import {useInfiniteQuery, useQuery, useQueryClient} from '@tanstack/react-query';
import {accountName} from '../../shared/api/community-resources.ts';
import {downloadBlob} from '../../shared/lib/download-blob.ts';
import {
    Bug,
    CircleCheck,
    CircleX,
    Eye,
    Flag,
    HardDrive,
    Image as ImageIcon,
    Plus,
    ScrollText,
    Search,
    Settings,
    Shapes,
    ShieldAlert,
    ShieldCheck,
    Users,
    type LucideIcon
} from 'lucide-react';
import type {CommunityReport as Report, Permission, Role, SessionResponse} from '../../forge/api-contract.ts';
import {useSession} from '../../shared/api/queries.ts';
import {hasMessage, t} from '../../shared/i18n/i18n.ts';
import {useLanguage} from '../../shared/i18n/use-language.ts';
import {Button} from '../../shared/ui/button.tsx';
import {Checkbox} from '../../shared/ui/checkbox.tsx';
import {DialogShell} from '../../shared/editor/dialog-shell.tsx';
import {Input, Textarea} from '../../shared/ui/input.tsx';
import {Pager} from '../../shared/ui/pager.tsx';
import {ScrollArea} from '../../shared/ui/scroll-area.tsx';
import {Skeleton} from '../../shared/ui/skeleton.tsx';
import {Tabs, TabsList, TabsTrigger} from '../../shared/ui/tabs.tsx';
import {
    auditParams,
    auditQuery,
    communityKeys,
    downloadCountsQuery,
    post,
    readAuditExport,
    reportsQuery,
    rolesQuery,
    type AuditFilters
} from './community-api.ts';
import {
    KindBadge,
    ListState,
    PageGuard,
    PreviewDialog,
    ReasonAction,
    SignInPrompt,
    dateTime,
    fieldLabel,
    sent,
    tr,
    useDirty,
    useRun
} from './community-parts.tsx';
import {Choice, ModerationList, SearchField, Toolbar, useHashView} from './community-browse.tsx';
import {MembersView, roleLabel} from './admin-members.tsx';
import {AudioPlayButton} from './community-audio-view.tsx';
import {InlineNotice} from '../../shared/ui/inline-notice.tsx';
import {projectLook} from '../../shared/visual/kinds.ts';
import {IconTile, ToneBadge} from '../../shared/visual/pieces.tsx';
import type {Tone} from '../../shared/visual/tone.ts';
import {AdminStorageView} from './admin-storage.tsx';
import {ProblemsView} from './admin-problems.tsx';
import {governanceText} from './community-governance-copy.ts';

const adminViews = ['staff', 'roles', 'audit', 'projects', 'reports', 'problems', 'storage'] as const;
type AdminView = (typeof adminViews)[number];
/** 每个管理页签一个图标帮读者认出它；页签只是分区，不分色。 */
const viewIcons: Record<AdminView, LucideIcon> = {
    staff: Users,
    roles: ShieldCheck,
    audit: ScrollText,
    projects: Shapes,
    reports: Flag,
    problems: Bug,
    storage: HardDrive
};
/** 审计结果：成功绿、失败红、被拒警告黄。 */
const outcomeLooks: Record<string, {icon: LucideIcon; tone: Tone}> = {
    success: {icon: CircleCheck, tone: 'ok'},
    failure: {icon: CircleX, tone: 'danger'},
    denied: {icon: ShieldAlert, tone: 'warn'}
};
export type Access = {session: SessionResponse; can: (permission: Permission) => boolean; owner: boolean};
const invalidate = (client: ReturnType<typeof useQueryClient>) => client.invalidateQueries({queryKey: communityKeys.all});
const Meta = ({children}: {children: ReactNode}) => <p className="m-0 text-ui-sm text-fg-3 [overflow-wrap:anywhere]">{children}</p>;

function ChangeReason({value, onChange, disabled}: {value: string; onChange: (value: string) => void; disabled: boolean}) {
    return (
        <label className={fieldLabel}>
            {tr('changeReason')}
            <Textarea name="changeReason" required maxLength={1000} value={value} disabled={disabled} onChange={event => onChange(event.target.value)} />
        </label>
    );
}
function Checks({
    legend,
    items,
    selected,
    onChange,
    disabled
}: {
    legend: string;
    items: {id: string; label: string}[];
    selected: string[];
    onChange: (next: string[]) => void;
    disabled: boolean;
}) {
    return (
        <fieldset className="m-0 grid gap-2 border-0 p-0">
            <legend className="mb-1 text-ui font-semibold text-fg-1">{tr(legend)}</legend>
            {items.map(item => (
                <label key={item.id} className="flex items-center gap-3 text-ui text-fg-1">
                    <Checkbox
                        value={item.id}
                        checked={selected.includes(item.id)}
                        disabled={disabled}
                        onCheckedChange={checked => onChange(checked ? [...selected, item.id] : selected.filter(id => id !== item.id))}
                    />
                    {item.label}
                </label>
            ))}
        </fieldset>
    );
}

/** A role's name and permissions; a custom role can also be deleted. */
function RoleDialog({role, permissions, access, onClose}: {role: Role | null; permissions: Permission[]; access: Access; onClose: () => void}) {
    const client = useQueryClient(),
        {busy, run} = useRun(),
        setDirty = useDirty();
    const [name, setName] = useState(role?.name ?? ''),
        [granted, setGranted] = useState<string[]>(role?.permissions ?? []),
        [reason, setReason] = useState('');
    const done = async () => {
        setDirty(false);
        onClose();
        await invalidate(client);
    };
    return (
        <DialogShell
            size="md"
            open
            onOpenChange={open => {
                if (!open && !busy) onClose();
            }}
            title={role ? roleLabel(role) : tr('newRole')}
        >
            <div className="grid gap-4" data-role-dialog={role?.id ?? 'new'}>
                <form
                    className="grid gap-4"
                    onSubmit={event => {
                        event.preventDefault();
                        void run(async () => {
                            await post(
                                'community/roles' + (role ? '/' + role.id + '/update' : ''),
                                {name: name.trim(), permissions: granted, reason: reason.trim(), ...(role ? {expectedVersion: role.version} : {})},
                                access.session.csrf
                            );
                            sent();
                            await done();
                        });
                    }}
                >
                    <label className={fieldLabel}>
                        {tr('roleName')}
                        <Input
                            name="roleName"
                            required
                            maxLength={60}
                            value={role?.builtin ? roleLabel(role) : name}
                            readOnly={!!role?.builtin}
                            disabled={busy}
                            onChange={event => {
                                setName(event.target.value);
                                setDirty(true);
                            }}
                        />
                    </label>
                    <Checks
                        legend="permissions"
                        items={permissions.map(key => ({id: key, label: tr(key)}))}
                        selected={granted}
                        onChange={next => {
                            setGranted(next);
                            setDirty(true);
                        }}
                        disabled={busy}
                    />
                    <ChangeReason
                        value={reason}
                        onChange={value => {
                            setReason(value);
                            setDirty(true);
                        }}
                        disabled={busy}
                    />
                    <div>
                        <Button type="submit" disabled={busy || !name.trim() || !reason.trim()}>
                            {tr('grant')}
                        </Button>
                    </div>
                </form>
                {role && !role.builtin && (
                    <ReasonAction
                        title="deleteRole"
                        danger
                        onSubmit={async text => {
                            await post('community/roles/' + role.id + '/delete', {reason: text, expectedVersion: role.version}, access.session.csrf);
                            await done();
                        }}
                    />
                )}
            </div>
        </DialogShell>
    );
}

function RolesView({access}: {access: Access}) {
    const roles = useQuery(rolesQuery),
        [editing, setEditing] = useState<Role | null | undefined>(undefined);
    return (
        <section aria-label={tr('roles')}>
            <div className="mb-5">
                <Button onClick={() => setEditing(null)}>
                    <Plus />
                    {tr('newRole')}
                </Button>
            </div>
            <ListState pending={roles.isPending} error={roles.error} empty={!roles.data?.items.length} onRetry={() => void roles.refetch()}>
                <div data-role-list="">
                    {roles.data?.items.map(role => (
                        <article key={role.id} data-role={role.id} className="flex items-center gap-4 border-b border-line py-4">
                            <h3 className="m-0 min-w-0 flex-1 text-ui font-medium text-fg-1 [overflow-wrap:anywhere]">{roleLabel(role)}</h3>
                            <Button variant="outline" size="sm" onClick={() => setEditing(role)}>
                                <Settings />
                                {tr('manage')}
                            </Button>
                        </article>
                    ))}
                </div>
            </ListState>
            {editing !== undefined && roles.data && (
                <RoleDialog role={editing} permissions={roles.data.permissions} access={access} onClose={() => setEditing(undefined)} />
            )}
        </section>
    );
}

const emptyFilters: AuditFilters = {q: '', action: '', actor: '', target: '', from: '', to: '', outcome: ''};
const Facts = ({rows}: {rows: [string, ReactNode][]}) => (
    <dl className="m-0 mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-ui-sm">
        {rows.map(([key, value]) => (
            <div key={key} className="contents">
                <dt className="text-fg-3">{tr(key)}</dt>
                <dd className="m-0 text-fg-1 [overflow-wrap:anywhere]">{value}</dd>
            </div>
        ))}
    </dl>
);

function DownloadCounts({query}: {query: string}) {
    const counts = useInfiniteQuery(downloadCountsQuery(query)),
        items = counts.data?.pages.flatMap(page => page.items) ?? [];
    return (
        <ListState pending={counts.isPending} error={counts.error} empty={!items.length} onRetry={() => void counts.refetch()}>
            {items.map(item => (
                <article key={item.user_id} className="border-b border-line py-3">
                    <h3 className="m-0 text-ui font-medium text-fg-1">{item.name}</h3>
                    <Facts
                        rows={[
                            ['communityDownloadCount', item.community_downloads],
                            ['requestedCount', item.requested],
                            ['servedCount', item.served],
                            ['failedCount', item.failed],
                            ['exportCount', item.exported],
                            ['bytesCount', item.bytes]
                        ]}
                    />
                </article>
            ))}
            <Pager
                mode="more"
                hasMore={!!counts.hasNextPage}
                loading={counts.isFetchingNextPage}
                onLoadMore={() => void counts.fetchNextPage()}
                moreLabel={tr('more')}
                loadingLabel={tr('loading')}
                doneLabel=""
            />
        </ListState>
    );
}

function AuditList({filters}: {filters: AuditFilters}) {
    const audit = useInfiniteQuery(auditQuery(filters)),
        items = audit.data?.pages.flatMap(page => page.items) ?? [];
    return (
        <ListState pending={audit.isPending} error={audit.error} empty={!items.length} onRetry={() => void audit.refetch()}>
            <div data-audit-list="">
                {items.map(item => (
                    <article key={item.id} data-audit={item.id} className="border-b border-line py-4">
                        <div className="flex flex-wrap items-center gap-2">
                            <h3 className="m-0 min-w-0 flex-1 text-ui font-semibold text-fg-1">
                                {item.action === 'image.publish'
                                    ? t('customImage.audit.publish')
                                    : item.action === 'image.delete'
                                      ? t('customImage.audit.delete')
                                      : item.action === 'image.moderate'
                                        ? t('customImage.audit.moderate')
                                        : hasMessage('community.' + item.action)
                                          ? tr(item.action)
                                          : item.action}
                            </h3>
                            {outcomeLooks[item.outcome] && <ToneBadge {...outcomeLooks[item.outcome]!}>{tr(item.outcome)}</ToneBadge>}
                        </div>
                        <Meta>
                            {item.actor || '—'} · {dateTime(item.created)}
                        </Meta>
                        <details className="mt-2 text-ui-sm">
                            <summary className="w-fit cursor-pointer text-fg-3 hover:text-fg-1">{tr('details')}</summary>
                            <Facts
                                rows={[
                                    ['action', item.action],
                                    ['actor', item.actor || '—'],
                                    ['target', item.action.startsWith('member.') ? tr('member') : item.target],
                                    ['outcome', tr(item.outcome)],
                                    ['requestId', item.request_id]
                                ]}
                            />
                            {item.reason && <p className="mt-2 whitespace-pre-wrap text-fg-1">{item.reason}</p>}
                            {!item.action.startsWith('member.') && (
                                <pre className="mt-2 overflow-x-auto rounded-control bg-panel p-3 font-mono text-ui-sm whitespace-pre-wrap [overflow-wrap:anywhere] text-fg-2">
                                    {JSON.stringify(item.details, null, 2)}
                                </pre>
                            )}
                        </details>
                    </article>
                ))}
            </div>
            <Pager
                mode="more"
                hasMore={!!audit.hasNextPage}
                loading={audit.isFetchingNextPage}
                onLoadMore={() => void audit.fetchNextPage()}
                moreLabel={tr('more')}
                loadingLabel={tr('loading')}
                doneLabel=""
            />
        </ListState>
    );
}

/** The audit log: search and filter it, export what matches in 500-event parts, and read download counts per member. */
function AuditView({access}: {access: Access}) {
    const [draft, setDraft] = useState(emptyFilters),
        [filters, setFilters] = useState(emptyFilters),
        [countsOpen, setCountsOpen] = useState(false);
    const exported = useRef({cursor: null as string | null, filter: '', part: 0}),
        readable = access.can('audit.read');
    const set = (key: keyof AuditFilters) => (value: string) => setDraft(current => ({...current, [key]: value}));
    const text = (key: 'actor' | 'target', maxLength: number) => (
        <label className={fieldLabel}>
            {tr(key)}
            <Input name={key} maxLength={maxLength} value={draft[key]} onChange={event => set(key)(event.target.value)} />
        </label>
    );
    const time = (key: 'from' | 'to') => (
        <label className={fieldLabel}>
            {tr(key)}
            <Input name={key} type="datetime-local" value={draft[key]} onChange={event => set(key)(event.target.value)} />
        </label>
    );
    async function exportAudit(reason: string) {
        const selected = auditParams(draft),
            key = JSON.stringify(selected);
        if (key !== exported.current.filter) exported.current = {cursor: null, filter: key, part: 0};
        const current = exported.current,
            body: Record<string, string> = {...selected, ...(current.cursor ? {before: current.cursor} : {})};
        const data = readAuditExport(await post('community/audit/export', {filters: body, reason}, access.session.csrf));
        current.cursor = data.next;
        current.part++;
        downloadBlob(
            new Blob([JSON.stringify({exportedAt: new Date().toISOString(), filters: body, hasMore: !!data.next, events: data.items}, null, 2)], {
                type: 'application/json'
            }),
            'gtfo-forge-audit-' + new Date().toLocaleDateString('sv-SE') + '-' + current.part + '.json'
        );
        return data.next ? 'exportMore' : 'exportComplete';
    }
    return (
        <section aria-label={tr('audit')}>
            <Toolbar onSubmit={() => setFilters(draft)}>
                <SearchField id="audit-search" label={tr('auditSearch')} value={draft.q} onChange={set('q')} />
                <Input
                    aria-label={tr('action')}
                    placeholder={tr('action')}
                    maxLength={80}
                    value={draft.action}
                    onChange={event => set('action')(event.target.value)}
                    className="h-control w-48"
                />
                {readable && (
                    <Button type="submit" variant="outline">
                        <Search />
                        {tr('searchButton')}
                    </Button>
                )}
            </Toolbar>
            <details open={!readable || undefined} className="mb-5 text-ui-sm">
                <summary className="w-fit cursor-pointer text-fg-3 hover:text-fg-1">{tr('filter')}</summary>
                <div className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(12rem,1fr))] gap-3">
                    {text('actor', 32)}
                    {text('target', 200)}
                    {time('from')}
                    {time('to')}
                    <label className={fieldLabel}>
                        {tr('outcome')}
                        <Choice
                            id="audit-outcome"
                            label={tr('outcome')}
                            className="w-full"
                            value={draft.outcome}
                            onChange={set('outcome')}
                            items={[{value: '', label: tr('anyOutcome')}, ...['success', 'failure', 'denied'].map(value => ({value, label: tr(value)}))]}
                        />
                    </label>
                </div>
                {access.can('audit.export') && (
                    <div className="mt-4">
                        <ReasonAction title="exportAudit" onSubmit={exportAudit} />
                    </div>
                )}
            </details>
            {readable && (
                <>
                    <details className="mb-5 text-ui-sm" onToggle={event => setCountsOpen(event.currentTarget.open)}>
                        <summary className="w-fit cursor-pointer text-fg-3 hover:text-fg-1">{tr('downloadCounts')}</summary>
                        {countsOpen && <DownloadCounts query={filters.q} />}
                    </details>
                    <AuditList filters={filters} />
                </>
            )}
        </section>
    );
}

function ResolveForm({report, csrf}: {report: Report; csrf: string}) {
    const client = useQueryClient(),
        {busy, run} = useRun(),
        setDirty = useDirty();
    const [decision, setDecision] = useState(''),
        [reason, setReason] = useState('');
    return (
        <form
            className="mt-3 grid max-w-[620px] gap-3"
            onSubmit={event => {
                event.preventDefault();
                void run(async () => {
                    await post('community/reports/' + report.id + '/resolve', {decision, reason: reason.trim(), expectedUpdated: report.updated}, csrf);
                    setDirty(false);
                    sent();
                    await invalidate(client);
                });
            }}
        >
            <label className={fieldLabel}>
                {tr('decision')}
                <Choice
                    id={'decision-' + report.id}
                    label={tr('decision')}
                    className="w-full"
                    value={decision}
                    onChange={value => {
                        setDecision(value);
                        setDirty(true);
                    }}
                    items={[
                        {value: '', label: tr('chooseDecision')},
                        {value: 'dismiss', label: tr('dismiss')},
                        ...(report.kind === 'lounge' ? [{value: 'withdraw', label: tr('withdraw')}] : []),
                        {value: 'takedown', label: tr('takedown')}
                    ]}
                />
            </label>
            {decision === 'takedown' && <InlineNotice tone="danger" title={tr('takedownWarning')} />}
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
                        setDirty(true);
                    }}
                />
            </label>
            <div>
                <Button type="submit" variant={decision === 'takedown' ? 'destructive' : 'default'} disabled={busy || !decision || !reason.trim()}>
                    {tr('resolve')}
                </Button>
            </div>
        </form>
    );
}

function ReportsView({access}: {access: Access}) {
    const reports = useInfiniteQuery(reportsQuery),
        items = reports.data?.pages.flatMap(page => page.items) ?? [],
        [previewing, setPreviewing] = useState<Report['resource']>(null);
    return (
        <section aria-label={tr('reports')}>
            <ListState pending={reports.isPending} error={reports.error} empty={!items.length} onRetry={() => void reports.refetch()}>
                {items.map(report => (
                    <article key={report.id} data-report={report.id} className="border-b border-line py-4">
                        <div className="flex flex-wrap items-center gap-3">
                            <IconTile
                                {...(report.resource?.kind === 'image'
                                    ? {icon: ImageIcon, tone: 'neutral' as const}
                                    : projectLook(report.resource?.kind ?? report.kind))}
                            />
                            <h3 className="m-0 min-w-0 flex-1 text-section text-fg-1 [overflow-wrap:anywhere]">{report.resource?.title || report.target_id}</h3>
                            {report.resource && <KindBadge kind={report.resource.kind} />}
                            {report.resource &&
                                (report.resource.kind === 'audio' ? (
                                    report.resource.status !== 'removed' && <AudioPlayButton item={{id: report.resource.id, name: report.resource.title}} />
                                ) : report.resource.kind === 'image' ? null : (
                                    <Button variant="outline" size="sm" onClick={() => setPreviewing(report.resource)}>
                                        <Eye />
                                        {tr('preview')}
                                    </Button>
                                ))}
                        </div>
                        <Meta>
                            {accountName(report.reporter)} · {dateTime(report.created)}
                        </Meta>
                        <p className="mt-2 mb-0 border-l-2 border-danger pl-3 text-ui whitespace-pre-wrap text-fg-1">{report.reason}</p>
                        <ResolveForm report={report} csrf={access.session.csrf} />
                    </article>
                ))}
                <Pager
                    mode="more"
                    hasMore={!!reports.hasNextPage}
                    loading={reports.isFetchingNextPage}
                    onLoadMore={() => void reports.fetchNextPage()}
                    moreLabel={tr('more')}
                    loadingLabel={tr('loading')}
                    doneLabel=""
                />
            </ListState>
            {previewing && <PreviewDialog item={previewing} published={false} downloadable={false} onClose={() => setPreviewing(null)} />}
        </section>
    );
}

/** /admin: the staff console. Each view is shown only to the permissions it needs; everything else is refused in place. */
export function AdminPage() {
    useLanguage();
    const session = useSession(),
        identity = session.data ?? null,
        user = identity?.user;
    const can = (permission: Permission) => !!user?.permissions?.includes(permission),
        owner = user?.role === 'owner';
    const allowed: Record<AdminView, boolean> = {
        staff: can('members.read'),
        roles: owner,
        audit: can('audit.read') || can('audit.export'),
        projects: can('projects.moderate'),
        reports: can('projects.moderate'),
        problems: can('problems.read'),
        storage: can('members.read')
    };
    const fallback: AdminView = owner ? 'staff' : allowed.projects ? 'projects' : allowed.staff ? 'staff' : allowed.audit ? 'audit' : 'projects';
    const [view, go] = useHashView<AdminView>(adminViews, user?.permissions?.length ? fallback : null);
    const tabs = adminViews.filter(key => allowed[key]);
    const refused = session.isPending ? null : !identity ? 'signin' : !user!.permissions?.length || !view || !allowed[view] ? 'noRole' : null;
    // 没有一个能看的页签时，整页只剩这张拒绝：它不进滚动区，直接占满顶栏下方的整块区域，才能上下居中
    // （滚动区的内容层是自适应高度，h-full 在里面接不上）。有页签时拒绝只属于当前页签，留在页签下面。
    // With no tab to offer, the refusal is the whole page and sits outside the scroll area so it can centre.
    if (refused && !tabs.length)
        return (
            <PageGuard>
                <main className="h-full" data-ready="true">
                    <SignInPrompt reason={refused} />
                </main>
            </PageGuard>
        );
    let body: ReactNode;
    if (session.isPending) body = <Skeleton className="h-40" />;
    else if (refused || !identity) body = <SignInPrompt reason={refused ?? 'signin'} />;
    else {
        const access: Access = {session: identity, can, owner};
        body =
            view === 'staff' ? (
                <MembersView access={access} />
            ) : view === 'roles' ? (
                <RolesView access={access} />
            ) : view === 'audit' ? (
                <AuditView access={access} />
            ) : view === 'reports' ? (
                <ReportsView access={access} />
            ) : view === 'problems' ? (
                <ProblemsView />
            ) : view === 'storage' ? (
                <AdminStorageView session={identity} can={can} />
            ) : (
                <ModerationList session={identity} />
            );
    }
    return (
        <PageGuard>
            <ScrollArea className="h-full" viewportClassName="[scrollbar-gutter:stable]">
                <main
                    className="mx-auto w-full max-w-[1120px] px-7 pt-7 pb-10 max-[760px]:px-4 max-[760px]:pt-4"
                    data-ready={session.isPending ? undefined : 'true'}
                >
                    {tabs.length > 0 && (
                        <Tabs value={view} onValueChange={value => go(value as AdminView)} className="mb-6">
                            <TabsList aria-label={tr('adminViews')} className="overflow-x-auto">
                                {tabs.map(key => {
                                    const Icon = viewIcons[key];
                                    return (
                                        <TabsTrigger key={key} value={key}>
                                            <Icon />
                                            {key === 'storage' ? governanceText('storage') : tr(key)}
                                        </TabsTrigger>
                                    );
                                })}
                            </TabsList>
                        </Tabs>
                    )}
                    {body}
                </main>
            </ScrollArea>
        </PageGuard>
    );
}
