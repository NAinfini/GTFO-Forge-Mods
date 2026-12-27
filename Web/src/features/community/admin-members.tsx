import {useEffect, useState, type ReactNode} from 'react';
import {useInfiniteQuery, useQuery, useQueryClient} from '@tanstack/react-query';
import {
    Ban,
    CalendarDays,
    Check,
    ChevronRight,
    CircleUserRound,
    Crown,
    LogIn,
    Minus,
    Shapes,
    Shield,
    ShieldCheck,
    TriangleAlert,
    X,
    type LucideIcon
} from 'lucide-react';
import type {Permission, Role} from '../../forge/api-contract.ts';
import {isRecord} from '../../forge/json.ts';
import {languageTag} from '../../shared/i18n/i18n.ts';
import {notify} from '../../shared/ui/toast.tsx';
import {cn} from '../../shared/lib/utils.ts';
import {Button} from '../../shared/ui/button.tsx';
import {DialogShell} from '../../shared/editor/dialog-shell.tsx';
import {HelpPopover} from '../../shared/ui/help-popover.tsx';
import {Input, Textarea} from '../../shared/ui/input.tsx';
import {Pager} from '../../shared/ui/pager.tsx';
import {SearchInput} from '../../shared/ui/search-input.tsx';
import {Skeleton} from '../../shared/ui/skeleton.tsx';
import {ToggleGroup, ToggleGroupItem} from '../../shared/ui/toggle-group.tsx';
import {FilterChips, SectionHeader, StatTile, ToneBadge} from '../../shared/visual/pieces.tsx';
import {toneInk, toneSoft, type Tone} from '../../shared/visual/tone.ts';
import {communityKeys, membersQuery, post, rolesQuery} from './community-api.ts';
import type {CommunityMember as Member} from '../../forge/api-contract.ts';
import {ListState, dateTime, sent, tr, useDirty, useRun} from './community-parts.tsx';
import type {Access} from './admin-page.tsx';

type MemberRole = 'owner' | 'administrator' | 'moderator' | 'member';
const memberRoles: readonly MemberRole[] = ['owner', 'administrator', 'moderator', 'member'];
const roleLooks: Record<MemberRole, {icon: LucideIcon; tone: Tone}> = {
    owner: {icon: Crown, tone: 'accent'},
    administrator: {icon: ShieldCheck, tone: 'info'},
    moderator: {icon: Shield, tone: 'community'},
    member: {icon: CircleUserRound, tone: 'neutral'}
};
const lookOf = (role: string) => roleLooks[role as MemberRole] ?? roleLooks.member;
/** 内置角色按 id 用本站文案；站长自己建的角色用它自己的名字。 */
export const roleLabel = (role: Pick<Role, 'id' | 'name' | 'builtin'>) => (role.builtin ? tr(role.id) : role.name);
const day = (value: number) => new Date(value).toLocaleDateString(languageTag());
function ago(value: number | null) {
    if (value === null) return '—';
    const seconds = (value - Date.now()) / 1000,
        format = new Intl.RelativeTimeFormat(languageTag(), {numeric: 'auto'});
    for (const [unit, size] of [
        ['year', 31536000],
        ['month', 2592000],
        ['day', 86400],
        ['hour', 3600],
        ['minute', 60]
    ] as const)
        if (Math.abs(seconds) >= size) return format.format(Math.round(seconds / size), unit);
    return format.format(0, 'minute');
}
const invalidate = (client: ReturnType<typeof useQueryClient>) => client.invalidateQueries({queryKey: communityKeys.all});

function Avatar({member, size = 'md'}: {member: Member; size?: 'md' | 'lg'}) {
    const tone = member.blocked ? 'danger' : lookOf(member.role).tone;
    return (
        <span
            aria-hidden="true"
            className={cn(
                'inline-flex shrink-0 items-center justify-center rounded-full font-semibold uppercase',
                toneSoft[tone],
                toneInk[tone],
                size === 'lg' ? 'size-12 text-section' : 'size-8 text-ui'
            )}
        >
            {[...member.name.trim()][0] ?? '?'}
        </span>
    );
}
function RoleBadges({member}: {member: Member}) {
    if (member.blocked)
        return (
            <ToneBadge tone="danger" icon={Ban}>
                {tr('suspended')}
            </ToneBadge>
        );
    if (!member.roles.length) {
        const look = lookOf(member.role);
        return (
            <ToneBadge tone={look.tone} icon={look.icon}>
                {tr(member.role)}
            </ToneBadge>
        );
    }
    return (
        <>
            {member.roles.map(role => {
                const look = role.builtin ? lookOf(role.id) : roleLooks.moderator;
                return (
                    <ToneBadge key={role.id} tone={look.tone} icon={look.icon}>
                        {roleLabel(role)}
                    </ToneBadge>
                );
            })}
        </>
    );
}
const columns = 'grid grid-cols-[minmax(0,1.7fr)_minmax(0,1.2fr)_4.5rem_7.5rem_1rem] items-center gap-4';
function MemberRow({member, onOpen}: {member: Member; onOpen: () => void}) {
    return (
        <button
            type="button"
            data-member={member.id}
            onClick={onOpen}
            className={cn(
                columns,
                'w-full border-b border-line px-3 py-3 text-left transition-colors duration-(--ui-dur-fast) ease-standard hover:bg-hover',
                'outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent',
                'max-[760px]:grid-cols-[minmax(0,1fr)_1rem] max-[760px]:gap-x-3 max-[760px]:gap-y-2 max-[760px]:px-1',
                member.blocked && 'bg-danger-soft/40'
            )}
        >
            <span className="flex min-w-0 items-center gap-3">
                <Avatar member={member} />
                <span className="grid min-w-0">
                    <span className="truncate text-ui font-medium text-fg-1">{member.name}</span>
                    <span className="text-ui-sm text-fg-3">{day(member.created)}</span>
                </span>
            </span>
            <span className="flex min-w-0 flex-wrap gap-1 max-[760px]:col-span-2 max-[760px]:row-start-2">
                <RoleBadges member={member} />
            </span>
            <span className="flex items-center gap-1.5 font-mono text-ui text-fg-1 tabular-nums max-[760px]:hidden">
                <Shapes aria-hidden="true" className="size-3.5 text-hue-community" />
                {member.works}
            </span>
            <span className="text-ui-sm text-fg-2 max-[760px]:hidden" title={member.lastLogin === null ? undefined : dateTime(member.lastLogin)}>
                {ago(member.lastLogin)}
            </span>
            <ChevronRight aria-hidden="true" className="size-4 text-fg-3 max-[760px]:col-start-2 max-[760px]:row-start-1" />
        </button>
    );
}

type StatusFilter = 'active' | 'suspended';
export function MembersView({access}: {access: Access}) {
    const [draft, setDraft] = useState(''),
        [query, setQuery] = useState(''),
        [role, setRole] = useState<MemberRole | null>(null),
        [status, setStatus] = useState<StatusFilter | null>(null),
        [open, setOpen] = useState<Member | null>(null);
    useEffect(() => {
        const timer = setTimeout(() => setQuery(draft.trim()), 250);
        return () => clearTimeout(timer);
    }, [draft]);
    const members = useInfiniteQuery(membersQuery(query)),
        loaded = members.data?.pages.flatMap(page => page.items) ?? [];
    const items = loaded.filter(member => (!role || member.role === role) && (!status || (status === 'suspended') === !!member.blocked));
    // 保存后列表重取，详情跟着拿到新的版本号与数值，弹窗不用关。
    const current = open && (loaded.find(member => member.id === open.id) ?? open);
    return (
        <section aria-label={tr('staff')} className="grid gap-4">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <SearchInput
                    value={draft}
                    onValueChange={setDraft}
                    label={tr('memberSearch')}
                    clearLabel={tr('clearSearch')}
                    placeholder={tr('memberSearch')}
                    className="w-72 max-[760px]:w-full"
                />
                <FilterChips
                    label={tr('roles')}
                    value={role}
                    onChange={setRole}
                    all={{label: tr('people.allRoles')}}
                    items={memberRoles.map(value => ({value, label: tr(value), ...roleLooks[value]}))}
                />
                <FilterChips
                    label={tr('people.status')}
                    value={status}
                    onChange={setStatus}
                    items={[
                        {value: 'active' as const, label: tr('people.active'), icon: Check, tone: 'ok' as const},
                        {value: 'suspended' as const, label: tr('suspended'), icon: Ban, tone: 'danger' as const}
                    ]}
                />
            </div>
            <ListState pending={members.isPending} error={members.error} empty={!items.length} onRetry={() => void members.refetch()}>
                <div data-member-list="" className="rounded-overlay border border-line bg-panel">
                    <div aria-hidden="true" className={cn(columns, 'border-b border-line px-3 py-2 text-eyebrow font-medium text-fg-3 max-[760px]:hidden')}>
                        <span>{tr('people.member')}</span>
                        <span>{tr('roles')}</span>
                        <span>{tr('people.works')}</span>
                        <span>{tr('people.lastLogin')}</span>
                        <span />
                    </div>
                    {items.map(member => (
                        <MemberRow key={member.id} member={member} onOpen={() => setOpen(member)} />
                    ))}
                </div>
                <Pager
                    mode="more"
                    hasMore={!!members.hasNextPage}
                    loading={members.isFetchingNextPage}
                    onLoadMore={() => void members.fetchNextPage()}
                    moreLabel={tr('more')}
                    loadingLabel={tr('loading')}
                    doneLabel=""
                />
            </ListState>
            {current && <MemberDialog member={current} access={access} onClose={() => setOpen(null)} />}
        </section>
    );
}

/** 改了东西才出现的一行：原因与保存。 */
function SaveBar({
    busy,
    reason,
    onReason,
    onDiscard,
    canSave
}: {
    busy: boolean;
    reason: string;
    onReason: (value: string) => void;
    onDiscard: () => void;
    canSave: boolean;
}) {
    return (
        <div data-save-bar="" className="flex flex-wrap items-center gap-2 rounded-control border border-accent-line bg-accent-soft/50 p-2">
            <Input
                name="changeReason"
                aria-label={tr('changeReason')}
                placeholder={tr('changeReason')}
                required
                maxLength={1000}
                value={reason}
                disabled={busy}
                onChange={event => onReason(event.target.value)}
                className="min-w-48 flex-1"
            />
            <Button type="button" variant="ghost" disabled={busy} onClick={onDiscard}>
                {tr('cancel')}
            </Button>
            <Button type="submit" disabled={busy || !reason.trim() || !canSave}>
                {tr('grant')}
            </Button>
        </div>
    );
}

type Override = 'inherit' | 'allow' | 'deny';
function AccessSection({member, csrf}: {member: Member; csrf: string}) {
    const client = useQueryClient(),
        catalogue = useQuery(rolesQuery),
        {busy, run} = useRun(),
        setDirty = useDirty();
    const initialRoles = member.roles.map(role => role.id),
        initial = (key: Permission): Override => (member.overrides.deny.includes(key) ? 'deny' : member.overrides.allow.includes(key) ? 'allow' : 'inherit');
    const [roles, setRoles] = useState(initialRoles),
        [overrides, setOverrides] = useState<Partial<Record<Permission, Override>>>({}),
        [reason, setReason] = useState('');
    const override = (key: Permission) => overrides[key] ?? initial(key);
    if (catalogue.isPending) return <Skeleton className="h-48" />;
    if (!catalogue.data) return null;
    const keys = catalogue.data.permissions,
        catalogueRoles = catalogue.data.items;
    const dirty = roles.slice().sort().join() !== initialRoles.slice().sort().join() || keys.some(key => override(key) !== initial(key));
    const fromRoles = (key: Permission) => catalogueRoles.some(role => roles.includes(role.id) && role.permissions?.includes(key));
    const discard = () => {
        setRoles(initialRoles);
        setOverrides({});
        setReason('');
        setDirty(false);
    };
    return (
        <form
            className="grid gap-4"
            data-member-access=""
            onSubmit={event => {
                event.preventDefault();
                void run(async () => {
                    await post(
                        'community/members/' + member.id + '/access',
                        {
                            roleIds: roles,
                            allow: keys.filter(key => override(key) === 'allow'),
                            deny: keys.filter(key => override(key) === 'deny'),
                            reason: reason.trim(),
                            expectedVersion: member.accessVersion
                        },
                        csrf
                    );
                    setDirty(false);
                    sent();
                    await invalidate(client);
                });
            }}
        >
            <SectionHeader level={3} icon={ShieldCheck} tone="info" title={tr('people.access')} />
            <div role="group" aria-label={tr('roles')} className="flex flex-wrap gap-2">
                {catalogueRoles.map(role => {
                    const on = roles.includes(role.id),
                        look = role.builtin ? lookOf(role.id) : roleLooks.moderator,
                        Icon = look.icon;
                    return (
                        <button
                            key={role.id}
                            type="button"
                            aria-pressed={on}
                            disabled={busy}
                            data-role-toggle={role.id}
                            onClick={() => {
                                setRoles(on ? roles.filter(id => id !== role.id) : [...roles, role.id]);
                                setDirty(true);
                            }}
                            className={cn(
                                'inline-flex h-control items-center gap-2 rounded-control border px-3 text-ui transition-colors duration-(--ui-dur-fast) ease-standard',
                                'outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50',
                                on
                                    ? 'border-accent bg-accent-soft text-accent-soft-ink'
                                    : 'border-line bg-panel text-fg-2 hover:border-line-strong hover:bg-hover hover:text-fg-1'
                            )}
                        >
                            <Icon aria-hidden="true" className={cn('size-4', toneInk[look.tone])} />
                            {roleLabel(role)}
                            <span
                                aria-hidden="true"
                                className={cn(
                                    'flex size-4 items-center justify-center rounded-key border',
                                    on ? 'border-accent bg-accent text-accent-contrast' : 'border-line-strong'
                                )}
                            >
                                {on && <Check className="size-3" />}
                            </span>
                        </button>
                    );
                })}
            </div>
            <div className="grid gap-1">
                <div className="flex items-center gap-1 text-ui-sm font-medium text-fg-2">
                    {tr('overrides')}
                    <HelpPopover>{tr('people.overridesHelp')}</HelpPopover>
                </div>
                <ul className="m-0 grid list-none divide-y divide-line rounded-control border border-line p-0">
                    {keys.map(key => {
                        const value = override(key),
                            effective = value === 'allow' || (value === 'inherit' && fromRoles(key));
                        return (
                            <li key={key} data-permission={key} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-1.5">
                                <span
                                    aria-hidden="true"
                                    className={cn(
                                        'flex size-5 shrink-0 items-center justify-center rounded-full',
                                        effective ? 'bg-ok-soft text-ok-ink' : 'bg-raised text-fg-4'
                                    )}
                                >
                                    {effective ? <Check className="size-3.5" /> : <Minus className="size-3.5" />}
                                </span>
                                <span className="min-w-36 flex-1 text-ui text-fg-1">{tr(key)}</span>
                                <ToggleGroup
                                    size="sm"
                                    variant="segmented"
                                    aria-label={tr(key)}
                                    value={[value]}
                                    disabled={busy}
                                    onValueChange={next => {
                                        const picked = next[0] as Override | undefined;
                                        if (!picked) return;
                                        setOverrides({...overrides, [key]: picked});
                                        setDirty(true);
                                    }}
                                >
                                    <ToggleGroupItem value="inherit">{tr('inherit')}</ToggleGroupItem>
                                    <ToggleGroupItem value="allow" className="data-pressed:text-ok-ink">
                                        {tr('allow')}
                                    </ToggleGroupItem>
                                    <ToggleGroupItem value="deny" className="data-pressed:text-danger-ink">
                                        {tr('deny')}
                                    </ToggleGroupItem>
                                </ToggleGroup>
                            </li>
                        );
                    })}
                </ul>
            </div>
            {dirty && (
                <SaveBar
                    busy={busy}
                    reason={reason}
                    onReason={value => {
                        setReason(value);
                        setDirty(true);
                    }}
                    onDiscard={discard}
                    canSave
                />
            )}
        </form>
    );
}

type DangerAction = 'suspend' | 'restore' | 'resetPasskeys' | 'withdrawAll';
/** 删除全部内容的回执里每一类删了多少；缺哪一项就当 0，不让提示因为旧服务端少一项而整条失败。 */
const withdrawnCounts = (value: unknown) => {
    const count = (key: string) => (isRecord(value) && typeof value[key] === 'number' ? value[key] : 0);
    return {shares: count('shares'), audio: count('audio'), images: count('images'), models: count('models'), animations: count('animations')};
};
/** 危险区：每件事一行；按下先展开确认，填了原因才能确认。 */
function DangerZone({member, csrf, suspendable, passkeysResettable}: {member: Member; csrf: string; suspendable: boolean; passkeysResettable: boolean}) {
    const client = useQueryClient(),
        {busy, run} = useRun(),
        setDirty = useDirty();
    const [confirming, setConfirming] = useState<DangerAction | null>(null),
        [reason, setReason] = useState('');
    const close = () => {
        setConfirming(null);
        setReason('');
        setDirty(false);
    };
    const rows: {action: DangerAction; help: string; danger: boolean}[] = [
        ...(suspendable
            ? [
                  member.blocked
                      ? {action: 'restore' as const, help: tr('people.restoreHelp'), danger: false}
                      : {action: 'suspend' as const, help: tr('people.suspendHelp'), danger: true}
              ]
            : []),
        ...(passkeysResettable ? [{action: 'resetPasskeys' as const, help: tr('resetPasskeysHelp'), danger: true}] : []),
        ...(member.actions.withdrawAll ? [{action: 'withdrawAll' as const, help: tr('withdrawAllHelp'), danger: true}] : [])
    ];
    const submit = (action: DangerAction) =>
        void run(async () => {
            let done = 'sent',
                counts: Record<string, number> | undefined;
            if (action === 'withdrawAll') {
                counts = withdrawnCounts(await post('community/members/' + member.id + '/withdraw-all', {reason: reason.trim()}, csrf));
                done = 'withdrawAllDone';
            } else if (action === 'resetPasskeys')
                await post('community/members/' + member.id + '/passkeys-reset', {reason: reason.trim(), expectedVersion: member.accessVersion}, csrf);
            else
                await post(
                    'community/members/' + member.id + '/suspend',
                    {blocked: action === 'suspend', reason: reason.trim(), expectedVersion: member.accessVersion},
                    csrf
                );
            close();
            if (counts) notify(tr(done, counts), {type: 'success', id: 'community-success'});
            else sent();
            await invalidate(client);
        });
    return (
        <section aria-label={tr('people.danger')} data-danger-zone="" className="grid gap-3 rounded-overlay border border-danger/50 p-4">
            <SectionHeader level={3} icon={TriangleAlert} tone="danger" title={tr('people.danger')} />
            {rows.map(({action, help, danger}) => (
                <div key={action} data-danger-action={action} className="grid gap-3 border-t border-line pt-3 first-of-type:border-t-0 first-of-type:pt-0">
                    <div className="flex flex-wrap items-center gap-2">
                        {confirming === action ? (
                            <span className="text-ui font-medium text-fg-1">{tr(action)}</span>
                        ) : (
                            <Button
                                variant={danger ? 'destructive' : 'outline'}
                                size="sm"
                                disabled={busy || confirming !== null}
                                onClick={() => setConfirming(action)}
                            >
                                {tr(action)}
                            </Button>
                        )}
                        <HelpPopover>{help}</HelpPopover>
                    </div>
                    {confirming === action && (
                        <form
                            className={cn('grid gap-2 rounded-control p-3', danger ? 'bg-danger-soft' : 'bg-raised')}
                            onSubmit={event => {
                                event.preventDefault();
                                submit(action);
                            }}
                        >
                            <Textarea
                                name="reason"
                                aria-label={tr('reason')}
                                placeholder={tr('reason')}
                                rows={2}
                                required
                                maxLength={1000}
                                autoFocus
                                value={reason}
                                disabled={busy}
                                onChange={event => {
                                    setReason(event.target.value);
                                    setDirty(event.target.value !== '');
                                }}
                            />
                            <div className="flex flex-wrap justify-end gap-2">
                                <Button type="button" variant="outline" size="sm" disabled={busy} onClick={close}>
                                    <X />
                                    {tr('cancel')}
                                </Button>
                                <Button
                                    type="submit"
                                    size="sm"
                                    variant={danger ? 'destructive' : 'default'}
                                    disabled={busy || !reason.trim()}
                                    className={danger ? 'border-danger bg-danger text-danger-contrast hover:bg-danger' : undefined}
                                >
                                    {tr('people.confirm.' + action)}
                                </Button>
                            </div>
                        </form>
                    )}
                </div>
            ))}
        </section>
    );
}

function Overview({member}: {member: Member}): ReactNode {
    return (
        <div className="grid gap-4">
            <div className="flex min-w-0 items-center gap-3">
                <Avatar member={member} size="lg" />
                <div className="flex min-w-0 flex-wrap gap-1">
                    <RoleBadges member={member} />
                </div>
            </div>
            <div className="grid grid-cols-3 gap-2 max-[760px]:grid-cols-2">
                <StatTile compact icon={CalendarDays} tone="info" label={tr('people.joined')} value={day(member.created)} />
                <StatTile
                    compact
                    icon={LogIn}
                    tone="ok"
                    label={tr('people.lastLogin')}
                    value={ago(member.lastLogin)}
                    title={member.lastLogin === null ? undefined : dateTime(member.lastLogin)}
                />
                <StatTile compact icon={Shapes} tone="community" label={tr('people.works')} value={member.works} />
            </div>
        </div>
    );
}

/** 一个成员：先看概览，再改角色与权限；停用与撤下放在最下面的危险区。 */
function MemberDialog({member, access, onClose}: {member: Member; access: Access; onClose: () => void}) {
    const user = access.session.user,
        other = member.id !== user.id && member.role !== 'owner';
    const accessEditable = access.owner && member.role !== 'owner';
    const suspendable = access.can('members.suspend') && other && (access.owner || (!member.roles.length && !member.overrides.allow.length));
    const passkeysResettable = access.owner && other,
        danger = suspendable || passkeysResettable || member.actions.withdrawAll,
        side = danger;
    // 左边是角色与权限，右边是最下面的危险区；只有一边时整窗收窄成一栏。
    return (
        <DialogShell
            size={accessEditable && side ? 'xl' : accessEditable || side ? 'lg' : 'md'}
            open
            onOpenChange={next => {
                if (!next) onClose();
            }}
            title={member.name}
        >
            <div className="grid gap-6" data-member-dialog={member.id}>
                <Overview member={member} />
                {(accessEditable || side) && (
                    <div
                        className={cn(
                            'grid items-start gap-x-8 gap-y-6',
                            accessEditable && side && 'grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] max-[960px]:grid-cols-1'
                        )}
                    >
                        {accessEditable && <AccessSection key={'access-' + member.accessVersion} member={member} csrf={access.session.csrf} />}
                        {side && (
                            <div className="grid gap-6">
                                {danger && (
                                    <DangerZone
                                        key={'danger-' + member.accessVersion + '-' + member.blocked}
                                        member={member}
                                        csrf={access.session.csrf}
                                        suspendable={suspendable}
                                        passkeysResettable={passkeysResettable}
                                    />
                                )}
                            </div>
                        )}
                    </div>
                )}
            </div>
        </DialogShell>
    );
}
