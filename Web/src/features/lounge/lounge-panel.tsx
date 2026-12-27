import {useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode} from 'react';
import {useQueryClient} from '@tanstack/react-query';
import {ArrowLeft, Copy, ExternalLink, Hand, LogIn, PanelRightClose, Shirt, Tag, UserRound, UsersRound, Crosshair as CrosshairIcon} from 'lucide-react';
import {
    loungeEquipmentSlots,
    loungePairActions,
    loungeZones,
    type LoungeBadge,
    type LoungePairActionId,
    type LoungePresenceMember,
    type LoungeProfile
} from '../../forge/api-contract.ts';
import type {SessionResponse} from '../../forge/api-contract.ts';
import {fromHex, toHex} from '../../forge/lib/color-value.ts';
import {cn} from '../../shared/lib/utils.ts';
import {Badge} from '../../shared/ui/badge.tsx';
import {Button, IconButton} from '../../shared/ui/button.tsx';
import {ColorField} from '../../shared/ui/color-field.tsx';
import {Empty} from '../../shared/ui/empty.tsx';
import {SearchInput} from '../../shared/ui/search-input.tsx';
import {Lamp, type StatusTone} from '../../shared/ui/status-badge.tsx';
import {Switch} from '../../shared/ui/switch.tsx';
import {notify} from '../../shared/ui/toast.tsx';
import {contentLooks, slotLooks} from '../../shared/visual/kinds.ts';
import {toneEdge, toneInk, toneSoft, type Tone} from '../../shared/visual/tone.ts';
import {guestNameColor, nameSwatches} from './appearance.ts';
import {useBoardPosts} from './lounge-board.tsx';
import {useGearChoices} from './lounge-look.tsx';
import {loungeApi, loungeFailure} from './lounge-api.ts';
import type {PresenceView} from './presence.ts';
import {loungePresence} from './site-presence.ts';
import {loungeDisplayedGearSlot, loungeGearSpriteKey, loungeGearWorkUnavailable, type LoungeGearAssetMap, type SpriteLibrary} from './sprites.ts';
import {zoneLooks} from './zone-routes.ts';
import {copyRoomCode, isAdministrator, loungeProfileKey, lt, shownName, useNow, zoneName} from './use-lounge.ts';

export type PanelTab = 'online' | 'posts' | 'me';
/** How the reader is connected: entering (no figure yet), live, reconnecting (someone may be out of date) or offline. */
export type Connection = 'entering' | 'live' | 'reconnecting' | 'offline';
/** Reconnecting for longer than this counts as disconnected (the list empties, the lamp turns red). */
const OFFLINE_AFTER_MS = 30000;

export const memberName = (member: LoungePresenceMember) =>
    shownName({kind: member.kind, name: member.name, guestNumber: member.kind === 'guest' ? member.guestNumber : null});
const badgeTone: Record<LoungeBadge, Tone> = {'map-publisher': 'map', 'weapon-publisher': 'weapon'};

/** The connection, from the presence stream and the browser's own online flag. */
export function useConnection(view: PresenceView): Connection {
    const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine);
    const [lost, setLost] = useState(false);
    useEffect(() => {
        const update = () => setOnline(navigator.onLine);
        window.addEventListener('online', update);
        window.addEventListener('offline', update);
        return () => {
            window.removeEventListener('online', update);
            window.removeEventListener('offline', update);
        };
    }, []);
    // One timer that runs only while reconnecting, instead of a re-render every second.
    useEffect(() => {
        setLost(false);
        if (view.status !== 'reconnecting') return;
        const id = window.setTimeout(() => setLost(true), OFFLINE_AFTER_MS);
        return () => window.clearTimeout(id);
    }, [view.status]);
    if (!online) return 'offline';
    if (view.status === 'reconnecting') return lost ? 'offline' : 'reconnecting';
    if (view.status !== 'live') return 'entering';
    return !view.shown && (view.accountId === null || view.optedIn) ? 'entering' : 'live';
}
const connectionLamp: Record<Connection, StatusTone> = {live: 'ok', reconnecting: 'warn', offline: 'danger', entering: 'neutral'};

/** One line at the top of the panel: the lamp and its word, then who the reader is. Replaces the visitor banner and the "shown" line. */
export function PanelStatus({
    connection,
    identity,
    onMe,
    className
}: {
    connection: Connection;
    identity: {text: string; private: boolean};
    onMe: () => void;
    className?: string;
}) {
    return (
        <div role="status" className={cn('flex min-w-0 items-center gap-2 text-ui-sm', className)}>
            <Lamp tone={connectionLamp[connection]} />
            <span className={cn('shrink-0', connection === 'offline' ? 'text-danger-ink' : connection === 'reconnecting' ? 'text-warn' : 'text-fg-2')}>
                {lt('status.' + connection)}
            </span>
            {connection === 'offline' ? (
                <Button size="xs" variant="outline" className="ml-auto" onClick={() => loungePresence().retryNow()}>
                    {lt('status.retry')}
                </Button>
            ) : (
                <>
                    <span aria-hidden className="text-fg-4">
                        ·
                    </span>
                    {identity.private ? (
                        <Button size="xs" variant="link" onClick={onMe}>
                            {identity.text}
                        </Button>
                    ) : (
                        <span className="min-w-0 truncate text-fg-1">{identity.text}</span>
                    )}
                </>
            )}
        </div>
    );
}

/** The online list, grouped by room; each room carries its section's colour (2px edge) and icon. */
export function Roster({
    members,
    ownId,
    connection,
    selected,
    onPick
}: {
    members: readonly LoungePresenceMember[];
    ownId: string | null;
    connection: Connection;
    selected: string | null;
    onPick: (id: string) => void;
}) {
    const [query, setQuery] = useState('');
    const filtered = useMemo(() => {
        const q = query.trim().toLowerCase();
        return q ? members.filter(member => memberName(member).toLowerCase().includes(q)) : members;
    }, [members, query]);
    if (connection === 'offline') return <Empty variant="inline" title={lt('online.offline')} />;
    const others = members.filter(member => member.id !== ownId);
    const groups = loungeZones.map(zone => ({zone, people: filtered.filter(member => member.zone === zone)})).filter(group => group.people.length);
    // Arrow keys move between the names; Enter picks one (each row is a button).
    const keys = (event: KeyboardEvent<HTMLElement>) => {
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
        const rows = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button[data-roster-row]')],
            at = rows.indexOf(document.activeElement as HTMLButtonElement);
        const next = rows[Math.max(0, Math.min(rows.length - 1, at + (event.key === 'ArrowDown' ? 1 : -1)))];
        if (next) {
            event.preventDefault();
            next.focus();
        }
    };
    return (
        <section className="grid gap-4" aria-label={lt('tab.online')} onKeyDown={keys}>
            {members.length > 8 && <SearchInput value={query} onValueChange={setQuery} label={lt('online.search')} clearLabel={lt('online.clear')} />}
            {groups.map(({zone, people}) => {
                const look = zoneLooks[zone],
                    Icon = look.icon;
                return (
                    <div key={zone} className="grid gap-0.5">
                        <h3 className={cn('m-0 flex items-center gap-2 border-l-2 py-0.5 pl-2 text-ui-sm font-semibold text-fg-1', toneEdge[look.tone])}>
                            <Icon aria-hidden className={cn('size-3.5 shrink-0', toneInk[look.tone])} />
                            <span className="min-w-0 flex-1 truncate">{zoneName(zone)}</span>
                            <span className="font-mono text-label font-normal text-fg-3">{people.length}</span>
                        </h3>
                        <ul className="m-0 grid list-none p-0">
                            {people.map(member => (
                                <li key={member.id}>
                                    <RosterRow member={member} own={member.id === ownId} selected={selected === member.id} onPick={onPick} />
                                </li>
                            ))}
                        </ul>
                    </div>
                );
            })}
            {connection !== 'entering' && !others.length && <p className="m-0 px-2 text-ui-sm text-fg-3">{lt('online.alone')}</p>}
        </section>
    );
}
function RosterRow({member, own, selected, onPick}: {member: LoungePresenceMember; own: boolean; selected: boolean; onPick: (id: string) => void}) {
    return (
        <button
            type="button"
            data-roster-row=""
            onClick={() => onPick(member.id)}
            aria-pressed={selected}
            className={cn(
                'flex w-full min-w-0 items-center gap-2 border-l-2 border-transparent px-2 py-1.5 text-left text-ui outline-none hover:bg-hover pointer-coarse:min-h-touch',
                'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:text-accent-soft-ink'
            )}
        >
            {/* The player's own name colour (their data, not a token). */}
            <span
                aria-hidden="true"
                className="size-2 shrink-0 rotate-45 border border-black/40"
                style={{background: member.kind === 'member' ? member.nameColor : guestNameColor}}
            />
            {member.kind === 'member' && member.prefix && <Badge className="font-mono">{member.prefix}</Badge>}
            <span className={cn('min-w-0 flex-1 truncate', member.kind === 'guest' ? 'text-fg-2' : 'text-fg-1')}>{memberName(member)}</span>
            {member.kind === 'member' &&
                member.badges.map(badge => (
                    <Badge key={badge} className={cn('border-transparent', toneSoft[badgeTone[badge]], toneInk[badgeTone[badge]])}>
                        {lt('badge.' + badge)}
                    </Badge>
                ))}
            {member.guideLevel && <Badge className={cn('border-transparent font-mono', toneSoft.guide, toneInk.guide)}>{member.guideLevel}</Badge>}
            {own && <span className="shrink-0 text-label text-fg-3">{lt('online.you')}</span>}
        </button>
    );
}

function gearName(selection: LoungePresenceMember['equipment'][keyof LoungePresenceMember['equipment']], stock: Map<number, string>) {
    if (!selection) return null;
    if (selection.source === 'builtin') return stock.get(selection.gearId) ?? lt('rack.unavailable');
    if (selection.source === 'local') return selection.name;
    return lt('actor.published');
}

export interface PersonActions {
    walk: () => void;
    wave: (() => void) | null;
    /** Invitations, or the reason they cannot be sent now. */
    pair: ((action: LoungePairActionId) => void) | null;
    locate: () => void;
    prefix: (() => void) | null;
}
/**
 * Who someone is, what they carry and what the reader can do with them. In the panel it replaces the list (the tab row shows
 * "← Online"); on a phone the same card hangs over the person in the scene (`compact`).
 */
export function PersonCard({
    member,
    gone,
    gearAssets,
    sprites,
    actions,
    compact = false
}: {
    member: LoungePresenceMember;
    gone: boolean;
    gearAssets: LoungeGearAssetMap;
    sprites: SpriteLibrary | null;
    actions: PersonActions;
    compact?: boolean;
}) {
    const {stock} = useGearChoices(true);
    const names = useMemo(
        () => new Map((stock.data ?? []).flatMap(choice => (choice.selection.source === 'builtin' ? [[choice.selection.gearId, choice.name] as const] : []))),
        [stock.data]
    );
    const displayedSlot = loungeDisplayedGearSlot(member.equipment);
    const gear = loungeEquipmentSlots.map(slot => {
        const selection = member.equipment[slot],
            key = loungeGearSpriteKey(selection, gearAssets);
        const displayed = slot === displayedSlot,
            displayAvailable = displayed && key !== undefined && sprites ? sprites.gearDisplayAvailable(key) : undefined;
        const workUnavailable = displayed && selection?.source !== 'builtin' && loungeGearWorkUnavailable(selection, gearAssets, displayAvailable);
        const heldUnavailable = displayed && selection?.source === 'builtin' && !!sprites && key !== undefined && !sprites.gearHeldAvailable(key);
        const icon = selection?.source === 'builtin' && sprites ? sprites.preview('gear-icon-' + selection.gearId) : undefined;
        return {
            slot,
            selection,
            icon,
            name: gearName(selection, names),
            warning: workUnavailable ? 'actor.workDisplayUnavailable' : heldUnavailable ? 'actor.gearDisplayUnavailable' : null
        };
    });
    return (
        <section aria-label={memberName(member)} className={cn('grid gap-3', compact && 'w-72 gap-2')}>
            <div className="grid gap-1">
                <span className="flex min-w-0 items-center gap-1.5">
                    {member.kind === 'member' && member.prefix && <Badge className="font-mono">{member.prefix}</Badge>}
                    <span className={cn('truncate font-semibold text-fg-1', compact ? 'text-ui' : 'text-section')}>{memberName(member)}</span>
                </span>
                <span className={cn('text-ui-sm', gone ? 'text-warn' : 'text-fg-3')}>
                    {gone
                        ? lt('actor.gone')
                        : member.guideLevel
                          ? lt('actor.reading', {level: member.guideLevel})
                          : lt('actor.where', {zone: zoneName(member.zone)})}
                </span>
                {member.kind === 'member' && member.badges.length > 0 && (
                    <span className="flex flex-wrap gap-1">
                        {member.badges.map(badge => (
                            <Badge key={badge} className={cn('border-transparent', toneSoft[badgeTone[badge]], toneInk[badgeTone[badge]])}>
                                {lt('badge.' + badge)}
                            </Badge>
                        ))}
                    </span>
                )}
            </div>
            {!compact && (
                <ul className="m-0 grid list-none gap-1 border-y border-line p-0 py-2" aria-label={lt('actor.gear')}>
                    {gear.map(row => {
                        const Icon = slotLooks[row.slot].icon;
                        return (
                            <li key={row.slot} className="grid grid-cols-[1.5rem_4rem_minmax(0,1fr)] items-center gap-x-2 py-0.5 text-ui-sm">
                                <span className="grid size-6 place-items-center bg-inset">
                                    {row.icon ? (
                                        <img
                                            src={row.icon.src}
                                            width={row.icon.width}
                                            height={row.icon.height}
                                            alt=""
                                            className="max-h-6 max-w-6 [image-rendering:pixelated]"
                                        />
                                    ) : (
                                        <Icon aria-hidden className={cn('size-3.5', row.name ? toneInk.weapon : 'text-fg-4')} />
                                    )}
                                </span>
                                <span className="text-fg-3">{lt('slot.' + row.slot)}</span>
                                <span className={cn('min-w-0 truncate', row.name ? 'text-fg-1' : 'text-fg-3')}>{row.name ?? lt('actor.noSlot')}</span>
                                {row.warning && <span className="col-start-3 text-label text-warn">{lt(row.warning)}</span>}
                                {row.selection?.source === 'published' && (
                                    <Button
                                        className="col-start-3 w-fit"
                                        size="xs"
                                        variant="link"
                                        nativeButton={false}
                                        render={<a href="/community?category=weapon#browse" />}
                                    >
                                        <ExternalLink />
                                        {lt('showcase.view')}
                                    </Button>
                                )}
                            </li>
                        );
                    })}
                </ul>
            )}
            {!gone && (
                <div className="flex flex-wrap gap-1.5">
                    <Button size="sm" onClick={actions.walk}>
                        {lt('menu.walkToPerson')}
                    </Button>
                    {actions.wave && (
                        <Button size="sm" variant="outline" onClick={actions.wave}>
                            <Hand />
                            {lt('emote.wave')}
                        </Button>
                    )}
                    {actions.pair &&
                        loungePairActions.map(action => (
                            <Button key={action} size="sm" variant="outline" onClick={() => actions.pair!(action)}>
                                {lt('pair.propose.' + action)}
                            </Button>
                        ))}
                    {!compact && (
                        <Button size="sm" variant="ghost" onClick={actions.locate}>
                            <CrosshairIcon />
                            {lt('actor.locate')}
                        </Button>
                    )}
                    {!compact && actions.prefix && member.kind === 'member' && (
                        <Button size="sm" variant="ghost" onClick={actions.prefix}>
                            <Tag />
                            {lt('actor.prefix')}
                        </Button>
                    )}
                </div>
            )}
        </section>
    );
}

/** The open posts, read only: level, players, time left and the lobby ID to copy. Posting happens at the board itself. */
export function PostsTab({onGoBoard, canGo}: {onGoBoard: () => void; canGo: boolean}) {
    const posts = useBoardPosts(null),
        open = (posts.data?.pages.flatMap(page => page.items) ?? []).filter(post => post.status === 'open');
    // The countdowns tick once a second, and only while there is a post to count down.
    const now = useNow(1000, open.length > 0),
        items = open.filter(post => post.expires > now);
    const go = (
        <Button disabled={!canGo} disabledReason={lt('menu.noFigure')} onClick={onGoBoard}>
            {(() => {
                const Icon = contentLooks.matchmaking.icon;
                return <Icon />;
            })()}
            {lt('posts.go')}
        </Button>
    );
    if (posts.isError)
        return (
            <Empty
                variant="inline"
                title={loungeFailure(posts.error)}
                actions={
                    <Button size="sm" variant="outline" onClick={() => void posts.refetch()}>
                        {lt('retry')}
                    </Button>
                }
            />
        );
    if (posts.isSuccess && !items.length) return <Empty variant="inline" title={lt('posts.empty')} actions={go} />;
    return (
        <div className="grid gap-3">
            <div className="justify-self-start">{go}</div>
            <ul className="m-0 grid list-none gap-0 p-0" aria-label={lt('board.listLabel')}>
                {items.map(post => {
                    const left = Math.max(0, Math.ceil((post.expires - now) / 1000));
                    return (
                        <li key={post.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-0.5 border-b border-line py-2">
                            <span className="min-w-0 truncate text-ui font-medium text-fg-1">{post.level}</span>
                            <span className={cn('font-mono text-ui-sm', left < 120 ? 'text-warn' : 'text-fg-3')}>
                                {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}
                            </span>
                            <span className="text-ui-sm text-fg-3">
                                {lt('board.kind.' + post.gameMode)} ·{' '}
                                <span className="font-mono">
                                    {post.current}/{post.capacity}
                                </span>
                            </span>
                            <Button size="xs" variant="ghost" onClick={() => void copyRoomCode(post.roomCode)}>
                                <Copy />
                                {lt('board.copy')}
                            </Button>
                        </li>
                    );
                })}
            </ul>
        </div>
    );
}

/** The reader: whether others see them, their name colour and prefix, and the two places where looks are changed. */
export function MeTab({
    session,
    profile,
    profileError,
    canWalk,
    onWardrobe,
    onRack
}: {
    session: SessionResponse | null | undefined;
    profile: LoungeProfile | undefined;
    profileError: Error | null;
    canWalk: boolean;
    onWardrobe: () => void;
    onRack: () => void;
}) {
    const queryClient = useQueryClient(),
        [busy, setBusy] = useState(false);
    const save = async (patch: Partial<Pick<LoungeProfile, 'presenceVisible' | 'nameColor'>>) => {
        if (!profile) return;
        setBusy(true);
        try {
            const next = await loungeApi.saveProfile(
                {
                    presenceVisible: patch.presenceVisible ?? profile.presenceVisible,
                    nameColor: patch.nameColor ?? profile.nameColor,
                    appearance: profile.appearance,
                    equipment: profile.equipment,
                    expectedVersion: profile.version
                },
                profile.id
            );
            if (!next) return;
            queryClient.setQueryData(loungeProfileKey(profile.id), next);
            if (patch.presenceVisible !== undefined) await loungePresence().setOptedIn(next.presenceVisible);
        } catch (error) {
            notify(loungeFailure(error), {id: 'lounge-me', action: {label: lt('retry'), onClick: () => void save(patch)}});
            await queryClient.invalidateQueries({queryKey: loungeProfileKey(profile.id)});
        } finally {
            setBusy(false);
        }
    };
    const walks = (
        <div className="grid gap-1.5">
            <Button variant="outline" className="justify-start" disabled={!canWalk} disabledReason={lt('menu.noFigure')} onClick={onWardrobe}>
                <Shirt />
                {lt('me.toWardrobe')}
            </Button>
            <Button variant="outline" className="justify-start" disabled={!canWalk} disabledReason={lt('menu.noFigure')} onClick={onRack}>
                <CrosshairIcon />
                {lt('me.toRack')}
            </Button>
        </div>
    );
    if (!session)
        return (
            <section className="grid gap-4" aria-label={lt('tab.me')}>
                <div className="flex items-center justify-between gap-3 border-b border-line pb-3">
                    <span className="text-ui-sm text-fg-2">{lt('me.guestLook')}</span>
                    <Button size="sm" variant="outline" nativeButton={false} render={<a href="/account#security" />}>
                        <LogIn />
                        {lt('me.signInAction')}
                    </Button>
                </div>
                {walks}
            </section>
        );
    if (profileError) return <Empty variant="inline" title={loungeFailure(profileError)} />;
    return (
        <section className="grid gap-4" aria-label={lt('tab.me')}>
            <Row label={lt('me.public')}>
                <Switch
                    aria-label={lt('me.public')}
                    checked={!!profile?.presenceVisible}
                    disabled={!profile || busy}
                    onCheckedChange={checked => void save({presenceVisible: checked})}
                />
            </Row>
            <Row label={lt('wardrobe.nameColor')}>
                <div className="w-40">
                    <ColorField
                        label={lt('wardrobe.nameColor')}
                        hdr={false}
                        disabled={!profile || busy}
                        value={profile ? fromHex(profile.nameColor) : undefined}
                        palette={nameSwatches}
                        valid={() => true}
                        onCommit={value => {
                            const hex = toHex(value);
                            if (hex !== profile?.nameColor) void save({nameColor: hex});
                        }}
                    />
                </div>
            </Row>
            <Row label={lt('prefix.value')}>
                <span className={cn('text-ui', profile?.prefix ? 'font-mono text-fg-1' : 'text-fg-3')}>{profile?.prefix || lt('me.noPrefix')}</span>
            </Row>
            {walks}
        </section>
    );
}
function Row({label, children}: {label: string; children: ReactNode}) {
    return (
        <div className="flex min-h-control items-center justify-between gap-3 border-b border-line pb-3">
            <span className="text-ui font-medium text-fg-1">{label}</span>
            {children}
        </div>
    );
}

/** The collapsed panel: a fixed 40px strip with the lamp and the three tabs; any of them opens the panel on that tab. */
export function PanelStrip({connection, online, posts, onOpen}: {connection: Connection; online: number; posts: number; onOpen: (tab: PanelTab) => void}) {
    const MatchIcon = contentLooks.matchmaking.icon;
    const item = (tab: PanelTab, label: string, icon: ReactNode, count?: number) => (
        <div className="grid justify-items-center">
            <IconButton label={label} icon={icon} size="icon-sm" tooltipSide="left" onClick={() => onOpen(tab)} />
            {count !== undefined && (
                <span aria-hidden className="font-mono text-label text-fg-3">
                    {count}
                </span>
            )}
        </div>
    );
    return (
        <aside aria-label={lt('panel.label')} className="flex w-strip shrink-0 flex-col items-center gap-2 border-l border-line bg-panel py-2.5">
            <span className="grid h-control-sm place-items-center" title={lt('status.' + connection)}>
                <Lamp tone={connectionLamp[connection]} />
                <span className="sr-only">{lt('status.' + connection)}</span>
            </span>
            {item('online', lt('tab.online'), <UsersRound />, online)}
            {item('posts', lt('tab.board'), <MatchIcon />, posts)}
            {item('me', lt('tab.me'), <UserRound />)}
        </aside>
    );
}

/** The panel's tab row: the three tabs, or "← Online" while a person's card is open; the collapse button at its end. */
export function PanelTabs({
    tab,
    onTab,
    online,
    posts,
    person,
    onBack,
    onCollapse
}: {
    tab: PanelTab;
    onTab: (tab: PanelTab) => void;
    online: number;
    posts: number;
    person: boolean;
    onBack: () => void;
    onCollapse: (() => void) | null;
}) {
    const tabs: [PanelTab, string, number | null][] = [
        ['online', lt('tab.online'), online],
        ['posts', lt('tab.board'), posts],
        ['me', lt('tab.me'), null]
    ];
    const ref = useRef<HTMLDivElement | null>(null);
    return (
        <div ref={ref} className="flex h-control shrink-0 items-stretch gap-1 border-b border-line pr-1 pl-2">
            {person ? (
                <Button variant="ghost" size="sm" className="my-auto" onClick={onBack}>
                    <ArrowLeft />
                    {lt('tab.online')}
                </Button>
            ) : (
                <div
                    role="tablist"
                    aria-label={lt('panel.label')}
                    className="flex min-w-0 flex-1 items-stretch gap-1"
                    onKeyDown={event => {
                        if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
                        const at = tabs.findIndex(row => row[0] === tab),
                            next = tabs[(at + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length][0];
                        event.preventDefault();
                        onTab(next);
                        ref.current?.querySelector<HTMLElement>(`[data-tab="${next}"]`)?.focus();
                    }}
                >
                    {tabs.map(([id, label, count]) => (
                        <button
                            key={id}
                            type="button"
                            role="tab"
                            data-tab={id}
                            aria-selected={tab === id}
                            tabIndex={tab === id ? 0 : -1}
                            onClick={() => onTab(id)}
                            className={cn(
                                'relative inline-flex items-center gap-1.5 px-2 text-ui font-medium text-fg-2 outline-none hover:text-fg-1 aria-selected:text-fg-1',
                                "after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-accent after:opacity-0 after:content-[''] aria-selected:after:opacity-100",
                                'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent'
                            )}
                        >
                            {label}
                            {count !== null && <span className="font-mono text-ui-sm text-fg-3">{count}</span>}
                        </button>
                    ))}
                </div>
            )}
            {person && <span className="flex-1" />}
            {onCollapse && <IconButton className="my-auto" label={lt('hud.panelClose')} icon={<PanelRightClose />} size="icon-sm" onClick={onCollapse} />}
        </div>
    );
}

export {isAdministrator};
