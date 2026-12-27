import {useEffect, useState} from 'react';
import {useInfiniteQuery, useQuery, useQueryClient} from '@tanstack/react-query';
import {Copy, ExternalLink, Flag, Plus, RefreshCw, ShieldX, Trash2, X} from 'lucide-react';
import {
    isLoungeGuestAuthor,
    loungeLimits,
    loungeRegions,
    type LoungeModRequirement,
    type LoungePost,
    type LoungePostAuthor,
    type LoungePostInput,
    type LoungeRegion
} from '../../forge/api-contract.ts';
import type {SessionResponse} from '../../forge/api-contract.ts';
import {Button, IconButton} from '../../shared/ui/button.tsx';
import {Badge} from '../../shared/ui/badge.tsx';
import {Empty} from '../../shared/ui/empty.tsx';
import {LoadingRows} from '../../shared/ui/loading-state.tsx';
import {LoungeIssues} from './lounge-issues.tsx';
import {Input, Textarea} from '../../shared/ui/input.tsx';
import {notify} from '../../shared/ui/toast.tsx';
import {SelectField} from '../../shared/ui/select.tsx';
import {ToggleGroup, ToggleGroupItem} from '../../shared/ui/toggle-group.tsx';
import {cn} from '../../shared/lib/utils.ts';
import {loungeApi, loungeFailure} from './lounge-api.ts';
import {DialogShell} from '../../shared/editor/dialog-shell.tsx';
import {loungePresence} from './site-presence.ts';
import {canModerate, copyRoomCode, loungeKeys, lt, useNow, usePresenceView} from './use-lounge.ts';

/** What the board does with the reader's own post: an account over HTTP, a signed-out visitor through the presence lease. */
interface PostApi {
    mine(signal?: AbortSignal): Promise<LoungePost | null>;
    createPost(input: LoungePostInput): Promise<unknown>;
    updatePost(post: LoungePost, input: LoungePostInput): Promise<unknown>;
    renewPost(post: LoungePost): Promise<unknown>;
    closePost(post: LoungePost): Promise<unknown>;
}
const guestApi: PostApi = {
    mine: () => loungePresence().guestPost({action: 'mine'}),
    createPost: input => loungePresence().guestPost({action: 'create', post: input}),
    updatePost: (post, input) => loungePresence().guestPost({action: 'update', postId: post.id, expectedUpdated: post.updated, post: input}),
    renewPost: post => loungePresence().guestPost({action: 'renew', postId: post.id, expectedUpdated: post.updated}),
    closePost: post => loungePresence().guestPost({action: 'close', postId: post.id, expectedUpdated: post.updated})
};
const authorName = (author: LoungePostAuthor) => (isLoungeGuestAuthor(author) ? lt('online.guest', {number: author.guestNumber}) : author.name);

type Draft = {
    gameMode: 'vanilla' | 'modded';
    level: string;
    region: LoungeRegion | null;
    description: string;
    current: number;
    capacity: number;
    mods: LoungeModRequirement[];
    roomCode: string;
    chatUrl: string;
};
const emptyDraft = (region: LoungeRegion | null): Draft => ({
    gameMode: 'vanilla',
    level: '',
    region,
    description: '',
    current: 1,
    capacity: 4,
    mods: [],
    roomCode: '',
    chatUrl: ''
});
const draftOf = (post: LoungePost): Draft => ({
    gameMode: post.gameMode,
    level: post.level,
    region: post.region,
    description: post.description,
    current: post.current,
    capacity: post.capacity,
    mods: post.gameMode === 'modded' ? post.mods.map(mod => ({...mod})) : [],
    roomCode: post.roomCode,
    chatUrl: post.chatUrl ?? ''
});
const inputOf = (draft: Draft & {region: LoungeRegion}): LoungePostInput => {
    const common = {
        level: draft.level.trim(),
        region: draft.region,
        description: draft.description.trim(),
        current: draft.current,
        capacity: draft.capacity,
        roomCode: draft.roomCode.trim(),
        chatUrl: draft.chatUrl.trim() || null
    };
    return draft.gameMode === 'vanilla'
        ? {gameMode: 'vanilla', ...common}
        : {gameMode: 'modded', mods: draft.mods.map(mod => ({author: mod.author.trim(), name: mod.name.trim(), version: mod.version.trim()})), ...common};
};
/** Which field a refusal belongs under. */
const fieldOfError: Record<string, keyof Draft> = {
    LOUNGE_LEVEL_INVALID: 'level',
    LOUNGE_REGION_INVALID: 'region',
    LOUNGE_DESCRIPTION_INVALID: 'description',
    LOUNGE_MODS_INVALID: 'mods',
    LOUNGE_PLAYER_COUNT_INVALID: 'capacity',
    LOUNGE_ROOM_CODE_INVALID: 'roomCode',
    LOUNGE_CHAT_URL_INVALID: 'chatUrl',
    LOUNGE_GAME_MODE_INVALID: 'gameMode'
};
const errorCodeOf = (error: unknown) =>
    error && typeof error === 'object' && 'code' in error && typeof error.code === 'string' ? error.code : error instanceof Error ? error.message : '';
const left = (ms: number) => {
    const s = Math.max(0, Math.ceil(ms / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const label = 'grid min-w-0 gap-1 text-ui-sm font-medium text-fg-2';

/** The open posts, newest first; `region` narrows the list to one region. Shared by the board and the board's sign in the scene. */
export function useBoardPosts(region: LoungeRegion | null = null) {
    return useInfiniteQuery({
        queryKey: [...loungeKeys.posts, region ?? 'all'],
        initialPageParam: undefined as string | undefined,
        queryFn: ({pageParam, signal}) => loungeApi.posts(pageParam, region, signal),
        getNextPageParam: page => page.next ?? undefined
    });
}

/** The posts still open, minus `exceptId`; shared by the full board and the read-only list. */
function openPosts(posts: ReturnType<typeof useBoardPosts>, now: number, exceptId?: string) {
    return (posts.data?.pages.flatMap(page => page.items) ?? []).filter(post => post.status === 'open' && post.expires > now && post.id !== exceptId);
}

function PostsError({posts}: {posts: ReturnType<typeof useBoardPosts>}) {
    return posts.isError ? (
        <LoungeIssues
            messages={[loungeFailure(posts.error)]}
            action={
                <Button variant="outline" size="sm" onClick={() => void posts.refetch()}>
                    <RefreshCw />
                    {lt('retry')}
                </Button>
            }
        />
    ) : null;
}

function MorePosts({posts}: {posts: ReturnType<typeof useBoardPosts>}) {
    return posts.hasNextPage ? (
        <Button variant="ghost" size="sm" className="justify-self-center" disabled={posts.isFetchingNextPage} onClick={() => void posts.fetchNextPage()}>
            {lt('board.more')}
        </Button>
    ) : null;
}

/** The region a post is for: one chip per region. Picking the chosen chip again keeps it chosen. */
function RegionChips({value, onChange, labelId}: {value: LoungeRegion | null; onChange: (value: LoungeRegion) => void; labelId: string}) {
    return (
        <ToggleGroup
            size="sm"
            className="flex-wrap"
            aria-labelledby={labelId}
            value={value ? [value] : []}
            onValueChange={values => {
                const next = values[0];
                if (loungeRegions.includes(next as LoungeRegion)) onChange(next as LoungeRegion);
            }}
        >
            {loungeRegions.map(region => (
                <ToggleGroupItem key={region} value={region}>
                    {lt('board.region.' + region)}
                </ToggleGroupItem>
            ))}
        </ToggleGroup>
    );
}

/** Which posts the list shows: every region, or one. It sits in the title row. */
function RegionFilter({region, setRegion}: {region: LoungeRegion | null; setRegion: (value: LoungeRegion | null) => void}) {
    const items = [{value: 'all', label: lt('board.region.all')}, ...loungeRegions.map(value => ({value, label: lt('board.region.' + value)}))];
    return (
        <SelectField
            label={lt('board.region.filter')}
            className="w-28"
            value={region ?? 'all'}
            items={items}
            onValueChange={next => setRegion(loungeRegions.includes(next as LoungeRegion) ? (next as LoungeRegion) : null)}
        />
    );
}

/** Find players, at the board: the reader's own post pinned on top, then one row per open post. There is no chat here. */
export function BoardDialog({open, onClose, session}: {open: boolean; onClose: () => void; session: SessionResponse | null | undefined}) {
    const signedIn = !!session,
        queryClient = useQueryClient(),
        now = useNow(1000, open);
    const [region, setRegion] = useState<LoungeRegion | null>(null);
    const posts = useBoardPosts(region);
    // A visitor posts through the presence lease, so it can post once its figure is shown.
    const view = usePresenceView(),
        identity = signedIn ? session.user.id : session === null && view.accountId === null ? view.guestId : null;
    const api: PostApi = signedIn ? {...loungeApi, createPost: input => loungeApi.createPost(input, session.user.id)} : guestApi,
        ready = !!identity && (signedIn || view.shown);
    const mine = useQuery({
        queryKey: [...loungeKeys.mine, identity],
        queryFn: async ({signal}) => {
            const post = await api.mine(signal);
            if (signedIn && post && (isLoungeGuestAuthor(post.author) || post.author.id !== session.user.id)) throw Error('STATE_CHANGED');
            return post;
        },
        enabled: open && ready,
        retry: signedIn ? undefined : false
    });
    const [editing, setEditing] = useState<'new' | 'edit' | null>(null);
    useEffect(() => {
        setEditing(null);
    }, [identity]);
    const refresh = () =>
        Promise.all([queryClient.invalidateQueries({queryKey: loungeKeys.posts}), queryClient.invalidateQueries({queryKey: loungeKeys.mine})]);
    const own = mine.data && (mine.data.status === 'full' || (mine.data.status === 'open' && mine.data.expires > now)) ? mine.data : null;
    const items = openPosts(posts, now, own?.id);
    const canPost = ready && !own && !editing;
    const close = () => {
        setEditing(null);
        onClose();
    };
    return (
        <DialogShell
            open={open}
            onOpenChange={next => {
                if (!next) close();
            }}
            title={lt('board.title')}
            size="md"
            actions={
                <div className="flex items-center gap-2 pr-1">
                    <RegionFilter region={region} setRegion={setRegion} />
                    {canPost && (
                        <Button size="sm" onClick={() => setEditing('new')}>
                            <Plus />
                            {lt('board.new')}
                        </Button>
                    )}
                    {!ready && !signedIn && (
                        <Button size="sm" disabled disabledReason={lt('board.guestConnecting')}>
                            <Plus />
                            {lt('board.new')}
                        </Button>
                    )}
                </div>
            }
        >
            <div className="grid gap-3">
                {ready && (
                    <MyPost
                        key={identity}
                        api={api}
                        post={own}
                        last={mine.data ?? null}
                        now={now}
                        editing={editing}
                        setEditing={setEditing}
                        refresh={refresh}
                        region={region}
                    />
                )}
                <PostsError posts={posts} />
                {posts.isPending && <LoadingRows label={lt('board.loading')} />}
                {posts.isSuccess && !items.length && !own && !editing && (
                    <Empty
                        variant="inline"
                        className="py-3"
                        title={region ? lt('board.emptyRegion', {region: lt('board.region.' + region)}) : lt('board.empty')}
                    />
                )}
                {!!items.length && (
                    <ul aria-label={lt('board.listLabel')} className="m-0 grid list-none divide-y divide-line rounded-control border border-line p-0">
                        {items.map(post => (
                            <li key={post.id}>
                                <PostRow post={post} now={now} session={session} refresh={refresh} />
                            </li>
                        ))}
                    </ul>
                )}
                <MorePosts posts={posts} />
            </div>
        </DialogShell>
    );
}

/** What a post is for, in one line: level, vanilla or modded, how many are in and how long it stays up. */
function PostHead({post, now}: {post: LoungePost; now: number}) {
    const remaining = post.expires - now;
    return (
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-ui font-semibold text-fg-1 [overflow-wrap:anywhere]">{post.level}</span>
            <Badge variant={post.gameMode === 'vanilla' ? 'neutral' : 'info'}>{lt('board.kind.' + post.gameMode)}</Badge>
            <Seats current={post.current} capacity={post.capacity} />
            {post.status === 'full' ? (
                <Badge className="ml-auto" variant="warn">
                    {lt('board.status.full')}
                </Badge>
            ) : (
                <span className={cn('ml-auto shrink-0 font-mono text-ui-sm', remaining < 120000 ? 'text-warn' : 'text-fg-3')}>
                    {lt('board.left', {time: left(remaining)})}
                </span>
            )}
        </div>
    );
}

/** Who posted, where, and the one-line note. */
function PostMeta({post, own}: {post: LoungePost; own?: boolean}) {
    return (
        <p className="m-0 min-w-0 text-ui-sm text-fg-3 [overflow-wrap:anywhere]">
            {lt('board.region.' + post.region)}
            {' · '}
            {own ? (
                lt('board.mine')
            ) : (
                <>
                    {!isLoungeGuestAuthor(post.author) && post.author.prefix && <span className="mr-1 font-mono text-fg-2">{post.author.prefix}</span>}
                    {authorName(post.author)}
                </>
            )}
            {post.description && <span className="text-fg-2"> · {post.description}</span>}
        </p>
    );
}

/** The lobby id and the chat room: the two things a reader takes from a post. */
function PostJoin({post}: {post: LoungePost}) {
    return (
        <div className="flex flex-wrap items-center gap-2">
            <code className="rounded-key border border-line bg-panel px-1.5 font-mono text-ui text-fg-1 select-all">{post.roomCode}</code>
            <Button size="sm" variant="outline" onClick={() => void copyRoomCode(post.roomCode)}>
                <Copy />
                {lt('board.copy')}
            </Button>
            {post.chatUrl && (
                <Button size="sm" variant="ghost" nativeButton={false} render={<a href={post.chatUrl} target="_blank" rel="noopener noreferrer" />}>
                    <ExternalLink />
                    {lt('board.openChat')}
                </Button>
            )}
        </div>
    );
}

function MyPost({
    api,
    post,
    last,
    now,
    editing,
    setEditing,
    refresh,
    region
}: {
    api: PostApi;
    post: LoungePost | null;
    last: LoungePost | null;
    now: number;
    editing: 'new' | 'edit' | null;
    setEditing: (value: 'new' | 'edit' | null) => void;
    refresh: () => Promise<unknown>;
    region: LoungeRegion | null;
}) {
    const [busy, setBusy] = useState(false);
    const run = async (action: () => Promise<unknown>, done?: string) => {
        setBusy(true);
        try {
            await action();
            if (done) notify(lt(done), {type: 'success', id: 'lounge-board'});
        } catch (error) {
            notify(loungeFailure(error), {id: 'lounge-board'});
        } finally {
            setBusy(false);
            await refresh();
        }
    };
    if (editing)
        return (
            <PostForm
                api={api}
                post={editing === 'edit' ? post : null}
                region={region}
                onDone={async () => {
                    setEditing(null);
                    await refresh();
                }}
                onCancel={() => setEditing(null)}
            />
        );
    if (!post)
        return last && last.status !== 'open' ? (
            <p role="status" className="m-0 text-ui-sm text-fg-3">
                {lt('board.ownExpired')} {lt('board.status.' + last.status)}
            </p>
        ) : null;
    return (
        <article aria-label={lt('board.mine')} className="grid gap-2 rounded-control border border-accent-line bg-accent-soft/40 p-3">
            <PostHead post={post} now={now} />
            <PostMeta post={post} own />
            <div className="flex flex-wrap items-center gap-2">
                {post.status === 'open' && (
                    <Button size="sm" disabled={busy} onClick={() => void run(() => api.renewPost(post), 'board.renewed')}>
                        <RefreshCw />
                        {lt('board.renew')}
                    </Button>
                )}
                <Button size="sm" variant="outline" disabled={busy} onClick={() => setEditing('edit')}>
                    {lt('board.edit')}
                </Button>
                <Button size="sm" variant="destructive-ghost" disabled={busy} onClick={() => void run(() => api.closePost(post), 'board.closed')}>
                    <X />
                    {lt('board.close')}
                </Button>
            </div>
        </article>
    );
}

/** Filled squares for the players already in the party, empty ones for the free places. */
function Seats({current, capacity}: {current: number; capacity: number}) {
    return (
        <span className="inline-flex shrink-0 items-center gap-1.5 text-ui-sm text-fg-2" aria-label={lt('board.count', {current, capacity})}>
            <span aria-hidden className="inline-flex gap-0.5">
                {Array.from({length: capacity}, (_, i) => (
                    <span key={i} className={cn('size-2 border border-fg-3', i < current && 'border-ok bg-ok')} />
                ))}
            </span>
            <span aria-hidden className="font-mono">
                {current}/{capacity}
            </span>
        </span>
    );
}

function PostRow({post, now, session, refresh}: {post: LoungePost; now: number; session: SessionResponse | null | undefined; refresh: () => Promise<unknown>}) {
    const [reason, setReason] = useState<'report' | 'withdraw' | null>(null);
    const signedIn = !!session,
        ownPost = !isLoungeGuestAuthor(post.author) && session?.user.id === post.author.id;
    return (
        <article aria-label={post.level} className="grid gap-2 px-3 py-2.5">
            <PostHead post={post} now={now} />
            <PostMeta post={post} />
            {post.gameMode === 'modded' && (
                <ul className="m-0 grid list-none gap-0.5 p-0 font-mono text-label text-fg-2" aria-label={lt('board.mods')}>
                    {post.mods.map(mod => (
                        <li key={mod.author + '/' + mod.name} className="[overflow-wrap:anywhere]">
                            {mod.author}-{mod.name} <span className="text-fg-3">{mod.version}</span>
                        </li>
                    ))}
                </ul>
            )}
            <div className="flex flex-wrap items-center gap-2">
                <PostJoin post={post} />
                {!ownPost && !reason && (
                    <div className="ml-auto flex gap-1">
                        <Button
                            size="xs"
                            variant="ghost"
                            disabled={!signedIn}
                            disabledReason={signedIn ? undefined : lt('board.reportNeedsSignIn')}
                            onClick={() => setReason('report')}
                        >
                            <Flag />
                            {lt('board.report')}
                        </Button>
                        {canModerate(session) && (
                            <Button size="xs" variant="destructive-ghost" onClick={() => setReason('withdraw')}>
                                <ShieldX />
                                {lt('board.withdraw')}
                            </Button>
                        )}
                    </div>
                )}
            </div>
            {reason && (
                <ReasonForm
                    kind={reason}
                    post={post}
                    onDone={async () => {
                        setReason(null);
                        await refresh();
                    }}
                    onCancel={() => setReason(null)}
                />
            )}
        </article>
    );
}
function ReasonForm({kind, post, onDone, onCancel}: {kind: 'report' | 'withdraw'; post: LoungePost; onDone: () => Promise<void>; onCancel: () => void}) {
    const [text, setText] = useState(''),
        [busy, setBusy] = useState(false),
        id = `lounge-${kind}-${post.id}`;
    const submit = async () => {
        setBusy(true);
        try {
            if (kind === 'report') {
                await loungeApi.report(post.id, text.trim());
                notify(lt('board.reportSent'), {type: 'success', id: 'lounge-board'});
            } else {
                await loungeApi.withdrawPost(post, text.trim());
                notify(lt('board.withdrawn'), {type: 'success', id: 'lounge-board'});
            }
            await onDone();
        } catch (error) {
            notify(loungeFailure(error), {id: 'lounge-board'});
        } finally {
            setBusy(false);
        }
    };
    return (
        <form
            className="grid gap-2"
            onSubmit={event => {
                event.preventDefault();
                if (text.trim()) void submit();
            }}
        >
            <label htmlFor={id} className={label}>
                {lt(kind === 'report' ? 'board.reportReason' : 'board.withdrawReason')}
            </label>
            <Textarea id={id} required maxLength={1000} rows={2} value={text} onChange={event => setText(event.target.value)} />
            <div className="flex gap-2">
                <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
                    {lt('cancel')}
                </Button>
                <Button type="submit" size="sm" variant={kind === 'withdraw' ? 'destructive' : 'default'} disabled={busy || !text.trim()}>
                    {lt(kind === 'report' ? 'board.report' : 'board.withdraw')}
                </Button>
            </div>
        </form>
    );
}

function PostForm({
    api,
    post,
    region,
    onDone,
    onCancel
}: {
    api: PostApi;
    post: LoungePost | null;
    region: LoungeRegion | null;
    onDone: () => Promise<void>;
    onCancel: () => void;
}) {
    const [draft, setDraft] = useState<Draft>(() => (post ? draftOf(post) : emptyDraft(region)));
    const [errors, setErrors] = useState<Partial<Record<keyof Draft | 'form', string>>>({});
    const [busy, setBusy] = useState(false);
    const set = <K extends keyof Draft>(key: K, value: Draft[K]) => {
        setDraft(current => ({...current, [key]: value}));
        setErrors(current => ({...current, [key]: undefined, form: undefined}));
    };
    const setMod = (index: number, patch: Partial<LoungeModRequirement>) =>
        set(
            'mods',
            draft.mods.map((mod, i) => (i === index ? {...mod, ...patch} : mod))
        );
    const submit = async () => {
        const chosen = draft.region;
        if (!chosen) {
            setErrors({region: lt('board.regionRequired')});
            return;
        }
        if (draft.gameMode === 'modded' && !draft.mods.length) {
            setErrors({mods: lt('board.modsRequired')});
            return;
        }
        setBusy(true);
        try {
            const input = inputOf({...draft, region: chosen});
            if (post) await api.updatePost(post, input);
            else await api.createPost(input);
            notify(lt(post ? 'saved' : 'board.published'), {type: 'success', id: 'lounge-board'});
            await onDone();
        } catch (error) {
            const field = fieldOfError[errorCodeOf(error)];
            setErrors(field ? {[field]: loungeFailure(error)} : {form: loungeFailure(error)});
        } finally {
            setBusy(false);
        }
    };
    const error = (key: keyof Draft) => errors[key] && <LoungeIssues messages={[errors[key]]} />;
    const counts = [1, 2, 3, 4];
    return (
        <form
            className="grid gap-3"
            onSubmit={event => {
                event.preventDefault();
                void submit();
            }}
            aria-label={lt(post ? 'board.edit' : 'board.new')}
        >
            <div className="grid gap-1">
                <span className={label} id="lounge-board-kind">
                    {lt('board.kind')}
                </span>
                <ToggleGroup
                    variant="segmented"
                    aria-labelledby="lounge-board-kind"
                    value={[draft.gameMode]}
                    onValueChange={values => {
                        const next = values[0];
                        if (next === 'vanilla' || next === 'modded') set('gameMode', next);
                    }}
                >
                    <ToggleGroupItem value="vanilla">{lt('board.kind.vanilla')}</ToggleGroupItem>
                    <ToggleGroupItem value="modded">{lt('board.kind.modded')}</ToggleGroupItem>
                </ToggleGroup>
                {error('gameMode')}
            </div>
            <div className="grid gap-1">
                <span className={label} id="lounge-board-region">
                    {lt('board.region')}
                </span>
                <RegionChips value={draft.region} onChange={value => set('region', value)} labelId="lounge-board-region" />
                {error('region')}
            </div>
            <label className={label}>
                {lt('board.level')}
                <Input
                    required
                    maxLength={loungeLimits.level}
                    value={draft.level}
                    placeholder={lt('board.levelPlaceholder')}
                    onChange={event => set('level', event.target.value)}
                />
                {error('level')}
            </label>
            <label className={label}>
                <span className="flex justify-between gap-2">
                    {lt('board.note')}
                    <span className="font-mono font-normal text-fg-3">
                        {draft.description.length}/{loungeLimits.description}
                    </span>
                </span>
                <Textarea
                    rows={2}
                    maxLength={loungeLimits.description}
                    value={draft.description}
                    placeholder={lt('board.notePlaceholder')}
                    onChange={event => set('description', event.target.value.replace(/[\r\n]+/g, ' '))}
                />
                {error('description')}
            </label>
            <fieldset className="m-0 grid gap-1 border-0 p-0">
                <legend className={label}>{lt('board.players')}</legend>
                <div className="flex flex-wrap items-center gap-3">
                    <CountPicker label={lt('board.current')} value={draft.current} options={counts} onChange={value => set('current', value)} />
                    <CountPicker label={lt('board.capacity')} value={draft.capacity} options={counts} onChange={value => set('capacity', value)} />
                </div>
                {error('capacity')}
            </fieldset>
            {draft.gameMode === 'modded' && (
                <fieldset className="m-0 grid gap-2 border-0 p-0">
                    <legend className={label}>{lt('board.mods')}</legend>
                    {draft.mods.map((mod, index) => (
                        <div key={index} className="grid grid-cols-[1fr_1fr_5.5rem_auto] items-end gap-1.5 max-sm:grid-cols-2">
                            <Input
                                aria-label={lt('board.mod.author')}
                                placeholder={lt('board.mod.author')}
                                required
                                value={mod.author}
                                onChange={event => setMod(index, {author: event.target.value})}
                            />
                            <Input
                                aria-label={lt('board.mod.name')}
                                placeholder={lt('board.mod.name')}
                                required
                                value={mod.name}
                                onChange={event => setMod(index, {name: event.target.value})}
                            />
                            <Input
                                aria-label={lt('board.mod.version')}
                                placeholder="1.0.0"
                                required
                                value={mod.version}
                                onChange={event => setMod(index, {version: event.target.value})}
                            />
                            <IconButton
                                type="button"
                                size="icon-sm"
                                variant="destructive-ghost"
                                label={lt('board.mod.remove')}
                                icon={<Trash2 />}
                                onClick={() =>
                                    set(
                                        'mods',
                                        draft.mods.filter((_, i) => i !== index)
                                    )
                                }
                            />
                        </div>
                    ))}
                    <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="justify-self-start"
                        disabled={draft.mods.length >= loungeLimits.mods}
                        onClick={() => set('mods', [...draft.mods, {author: '', name: '', version: ''}])}
                    >
                        <Plus />
                        {lt('board.mod.add')}
                    </Button>
                    {error('mods')}
                </fieldset>
            )}
            <label className={label}>
                {lt('board.roomCode')}
                <Input
                    required
                    inputMode="numeric"
                    pattern="[0-9]*"
                    maxLength={loungeLimits.roomCode}
                    value={draft.roomCode}
                    onChange={event => set('roomCode', event.target.value.replace(/\D/g, ''))}
                />
                <span className="text-ui-sm font-normal text-fg-3">{lt('board.roomCodeHint')}</span>
                {error('roomCode')}
            </label>
            <label className={label}>
                {lt('board.chat')}
                <Input
                    type="url"
                    maxLength={loungeLimits.chatUrl}
                    value={draft.chatUrl}
                    placeholder="https://"
                    onChange={event => set('chatUrl', event.target.value)}
                />
                {error('chatUrl')}
            </label>
            {errors.form && <LoungeIssues messages={[errors.form]} />}
            <div className="flex flex-wrap justify-end gap-2">
                <Button type="button" variant="ghost" onClick={onCancel}>
                    {lt('cancel')}
                </Button>
                <Button type="submit" disabled={busy}>
                    {lt(post ? 'save' : 'board.publish')}
                </Button>
            </div>
        </form>
    );
}

function CountPicker({label: name, value, options, onChange}: {label: string; value: number; options: number[]; onChange: (value: number) => void}) {
    return (
        <div className="flex items-center gap-1.5 text-ui-sm text-fg-2">
            <span>{name}</span>
            <ToggleGroup
                size="sm"
                variant="segmented"
                aria-label={name}
                value={[String(value)]}
                onValueChange={values => {
                    const next = Number(values[0]);
                    if (next) onChange(next);
                }}
            >
                {options.map(option => (
                    <ToggleGroupItem key={option} value={String(option)}>
                        {option}
                    </ToggleGroupItem>
                ))}
            </ToggleGroup>
        </div>
    );
}
