import {createListeners} from '../../forge/lib/listeners.ts';
import {
    endpoints,
    loungeParticipantId,
    loungeRoomRules,
    loungeGamesSnapshotSchema,
    loungeHackingStartResultSchema,
    loungeHackingSubmitResultSchema,
    loungeInteractionEventSchema,
    loungeGuestPostResultSchema,
    loungePresenceHeartbeatResultSchema,
    loungePresenceLeaseSchema,
    loungePresenceSnapshotSchema,
    loungeRoomDeltaSchema,
    loungeRoomsSnapshotSchema,
    loungeStreamReadySchema,
    loungeTerminalResultSchema,
    type LoungeBodyActionId,
    type LoungeGamesSnapshot,
    type LoungeGuestPostAction,
    type LoungeHackingChallenge,
    type LoungeHackingResult,
    type LoungeInteractionCommand,
    type LoungeInteractionEvent,
    type LoungeMovement,
    type LoungePost,
    type LoungePresenceSnapshot,
    type LoungeRoomCommand,
    type LoungeRoomDelta,
    type LoungeRoomSnapshot,
    type LoungeRoomsSnapshot,
    type LoungeTerminalOutput,
    type LoungeZone
} from '../../forge/api-contract.ts';
import type {GuestLook} from './appearance.ts';

/** The parts of EventSource the client uses; tests supply their own. */
export interface PresenceStream {
    addEventListener(type: string, listener: (event: MessageEvent<string>) => void): void;
    close(): void;
    readonly readyState: number;
    onerror: ((event: Event) => void) | null;
}
export interface PresenceDeps {
    openStream(url: string): PresenceStream;
    /**
     * JSON POST. An account request carries the session's CSRF token; a guest request carries none (the
     * server checks the browser's Origin and the stream's guest token). Rejects with an Error whose `code`
     * is the server's error code.
     */
    post(url: string, body: unknown, options: {keepalive: boolean; guest: boolean}): Promise<unknown>;
    /** JSON GET (the rooms baseline after a missed room change). */
    get(url: string): Promise<unknown>;
    /** Signed-in account id, or null for a signed-out visitor. */
    account(): Promise<string | null>;
    /** Whether the account has opted in to being shown. */
    optedIn(): Promise<boolean>;
    guestLook(): GuestLook | null;
    visible(): boolean;
    now(): number;
    setTimer(callback: () => void, ms: number): unknown;
    clearTimer(handle: unknown): void;
}
type PresenceStatus = 'idle' | 'connecting' | 'live' | 'reconnecting';
/** Every room's live state, by room: members with their movement, points, who holds which, stock, carried items, marks. */
export type LoungeRoomsView = Readonly<Record<LoungeZone, LoungeRoomSnapshot>>;
export interface PresenceView {
    status: PresenceStatus;
    snapshot: LoungePresenceSnapshot | null;
    /** Pairs and the drop-zone scan, from the snapshot and the `games` event. */
    games: LoungeGamesSnapshot | null;
    /** The rooms (from the `rooms` baseline and `room` changes); movement is read from here, not from the snapshot. */
    rooms: LoungeRoomsView | null;
    /** The signed-in account, or null for a signed-out visitor. */
    accountId: string | null;
    /**
     * A signed-out visitor's own entry: the ready frame's `participantId` (`guest:<n>`), which is both a guest's
     * member id and its participant id. Null until then and for accounts (whose entry is the account id).
     */
    guestId: string | null;
    /** True while this tab holds a lease (others see you). */
    shown: boolean;
    /** An account's choice to be shown; a signed-out visitor is always shown while the page is open. */
    optedIn: boolean;
    zone: LoungeZone;
}
/** Where the reader's figure is in a room, and which way it faces and whether it walks. */
export interface LoungeMotionReport extends LoungeMovement {
    zone: LoungeZone;
}
/** A refused request, reported to whoever asked for it. */
export class PresenceRefusal extends Error {
    constructor(readonly code: string) {
        super(code);
        this.name = 'PresenceRefusal';
    }
}
const CLOSED = 2,
    RETRY_MS = 15000;
/**
 * Gap between two movement reports. The server refuses a second one within `moveMinIntervalMs` of the last one it
 * took (its clock); the extra margin absorbs network jitter so two reports never arrive closer than that.
 */
const MOTION_GAP_MS = loungeRoomRules.moveMinIntervalMs + 50;
const errorCode = (error: unknown) => (error && typeof error === 'object' && 'code' in error && typeof error.code === 'string' ? error.code : null);
/** Refusals of a game request leave the lease intact; the request is dropped, not the connection. */
const gameRefusal = (code: string | null) =>
    !!code &&
    (/^LOUNGE_(INTERACTION|BODY_ACTION|POSITION|MOVEMENT|ROOM|TERMINAL|HACKING|POST)_[A-Z_]+$/.test(code) ||
        /^LOUNGE_(LEVEL|MODS|PLAYER_COUNT|ROOM_CODE|CHAT_URL|GAME_MODE)_INVALID$/.test(code) ||
        code === 'NOT_OWNER' ||
        code === 'NOT_FOUND' ||
        code === 'STATE_CHANGED');
/** One request that travels alone once place, movement and body action are sent. */
interface PendingCall {
    url: string;
    fields: Record<string, unknown>;
    read: (value: unknown) => unknown;
    resolve: (value: unknown) => void;
    reject: (error: Error) => void;
}
const sameMotion = (a: LoungeMotionReport | null, b: LoungeMotionReport | null) =>
    a === b ||
    (!!a && !!b && a.zone === b.zone && a.position.x === b.position.x && a.position.y === b.position.y && a.heading === b.heading && a.walking === b.walking);

/** A room change on top of the current rooms; null when it does not follow on (a missed change: fetch a new baseline). */
function applyRoomDelta(rooms: LoungeRoomsView, delta: LoungeRoomDelta): LoungeRoomsView | null {
    const room = rooms[delta.roomId];
    if (!room || room.revision !== delta.fromRevision) return null;
    const changed = new Set([...delta.removedParticipantIds, ...delta.upsertMembers.map(loungeParticipantId)]);
    const members = [...room.members.filter(member => !changed.has(loungeParticipantId(member))), ...delta.upsertMembers].sort((a, b) =>
        loungeParticipantId(a).localeCompare(loungeParticipantId(b))
    );
    return {
        ...rooms,
        [delta.roomId]: {
            ...room,
            revision: delta.revision,
            members,
            occupancies: delta.occupancies,
            containers: delta.containers,
            carried: delta.carried,
            markers: delta.markers
        }
    };
}
const roomsView = (snapshot: LoungeRoomsSnapshot) => Object.fromEntries(snapshot.rooms.map(room => [room.roomId, room])) as LoungeRoomsView;

/**
 * One presence connection per tab, opened only while the lounge page (which shows who is online) is open and
 * visible; no other page connects. Protocol (api-contract.ts): open the SSE stream, renew it with increasing
 * sequence numbers, enter when the account has opted in or the reader is a signed-out visitor, and on
 * visibilitychange/pagehide or leaving the lounge send leave and close — the figure disappears with the page.
 * A signed-in account that has not opted in is never entered: it is invisible, not shown as a guest.
 *
 * Every request goes through one queue, so sequence numbers reach the server in order. The zone, the guest
 * look and a body action ride on ordinary renewals. Movement goes on its own move request
 * (or with the renewal that changes zone), at most once per `MOTION_GAP_MS`. An interaction, a room command, a
 * terminal command and the hacking requests each go alone, after the place and movement they depend on.
 */
export class LoungePresenceClient {
    private view: PresenceView = {
        status: 'idle',
        snapshot: null,
        games: null,
        rooms: null,
        accountId: null,
        guestId: null,
        shown: false,
        optedIn: false,
        zone: 'lounge'
    };
    private viewers = 0;
    private stream: PresenceStream | null = null;
    private streamId: string | null = null;
    private guestToken: string | null = null;
    private leaseId: string | null = null;
    /** Zone and level the server last accepted for the lease. */
    private leaseKey: string | null = null;
    /** The guest look changed since the server last accepted it. */
    private lookDirty = false;
    /** The reader's figure in a lounge room (null = placed by the page it browses, no point); sent once after it changes. */
    private motion: LoungeMotionReport | null = null;
    private motionDirty = false;
    /** Local time the last movement report went out, and the timer that sends the next one when it is due. */
    private motionAt = -Infinity;
    private motionTimer: unknown = null;
    /** A body action waiting to be sent; undefined = nothing to send. */
    private bodyAction: LoungeBodyActionId | null | undefined = undefined;
    private readonly calls: PendingCall[] = [];
    private chain: Promise<void> = Promise.resolve();
    private queued = false;
    private roomsFetch: Promise<void> | null = null;
    private roomsAgain = false;
    /** Server clock minus local clock, from the stream's frames. */
    private offset = 0;
    private sequence = 0;
    private heartbeatMs = 10000;
    private timer: unknown = null;
    private retry: unknown = null;
    private entering = false;
    private generation = 0;
    private identityLoaded = false;
    private readonly listeners = createListeners<[PresenceView]>();
    private readonly postListeners = createListeners();
    private readonly interactionListeners = createListeners<[LoungeInteractionEvent]>();
    private readonly refusalListeners = createListeners<[string]>();
    constructor(private readonly deps: PresenceDeps) {}

    get current() {
        return this.view;
    }
    /** The server's clock, for body actions, pairs and the scan (all timed in server milliseconds). */
    serverNow() {
        return this.deps.now() + this.offset;
    }
    /** The participant id of this tab's own entry (`member:<id>` or `guest:<n>`), once known. */
    participantId() {
        return this.view.accountId ? loungeParticipantId({kind: 'member', id: this.view.accountId}) : this.view.guestId;
    }
    subscribe(listener: (view: PresenceView) => void) {
        const off = this.listeners.subscribe(listener);
        listener(this.view);
        return off;
    }
    /** Recruitment changed on the server; the board refetches. */
    onPostsChanged = this.postListeners.subscribe;
    /** Short-lived emote, pair and scan events. */
    onInteraction = this.interactionListeners.subscribe;
    /** A body action the server refused (busy in a pair, …). */
    onRefusal = this.refusalListeners.subscribe;
    /**
     * The lounge page watches everyone; the stream is open only while at least one view watches. Who the reader
     * is (sign-in, the account's opt-in) is read again each time watching starts, since it may have changed elsewhere.
     */
    watch() {
        if (this.viewers++ === 0) this.identityLoaded = false;
        void this.reconcile();
        return () => {
            this.viewers = Math.max(0, this.viewers - 1);
            void this.reconcile();
        };
    }
    /**
     * Inside the lounge the reader's own figure walks between rooms: where it stands, which way it faces and
     * whether it walks. Null stands it in the lounge's main room without a point.
     */
    setMotion(motion: LoungeMotionReport | null) {
        if (sameMotion(motion, this.motion)) return;
        const was = this.motion;
        this.motion = motion;
        this.motionDirty = motion !== null || was !== null;
        this.placeChanged();
        this.kick();
    }
    /** Start (or with null, end) one ordinary body action of the reader's figure (sitting and the like are room commands). */
    setBodyAction(action: LoungeBodyActionId | null) {
        this.bodyAction = action;
        this.kick();
    }
    /** Send one emote or pair command; resolves once the server accepted it. */
    interact(command: LoungeInteractionCommand): Promise<void> {
        return this.call(endpoints.loungePresenceHeartbeat, {interaction: command}, loungePresenceHeartbeatResultSchema.parse).then(() => undefined);
    }
    /** Claim or release a point, take from a container or eat/drink at a kitchen; resolves once the server applied it. */
    roomCommand(command: LoungeRoomCommand): Promise<void> {
        return this.call(endpoints.loungePresenceHeartbeat, {roomCommand: command}, loungePresenceHeartbeatResultSchema.parse).then(() => undefined);
    }
    /** One terminal command typed at a claimed terminal. */
    terminal(command: string): Promise<LoungeTerminalOutput> {
        return this.call(endpoints.loungeTerminal, {command}, value => loungeTerminalResultSchema.parse(value).output);
    }
    /** Start hacking a locked container the figure stands at. */
    hackingStart(containerId: string): Promise<LoungeHackingChallenge> {
        return this.call(endpoints.loungeHackingStart, {containerId}, value => loungeHackingStartResultSchema.parse(value).hacking);
    }
    /** Submit a round's key presses (ms since the round started); the server replays them and decides. */
    hackingSubmit(roundId: string, keyTimes: readonly number[]): Promise<LoungeHackingResult> {
        return this.call(endpoints.loungeHackingSubmit, {roundId, keyTimes: [...keyTimes]}, value => loungeHackingSubmitResultSchema.parse(value).hacking);
    }
    /** A signed-out visitor's own recruitment post: create, edit, renew, close, or read it (`mine`). Resolves with the post. */
    guestPost(action: LoungeGuestPostAction): Promise<LoungePost | null> {
        return this.call(endpoints.loungeGuestPosts, {...action}, value => loungeGuestPostResultSchema.parse(value).post);
    }
    /** A signed-out visitor changed their look; it travels with the next renewal. */
    guestLookChanged() {
        if (this.view.accountId) return;
        this.lookDirty = true;
        this.kick();
    }
    /** The account's opt-in changed (saved in the lounge or in settings). */
    async setOptedIn(optedIn: boolean) {
        const was = this.view.optedIn;
        this.publish({optedIn});
        if (was && !optedIn && this.leaseId) await this.leave();
        await this.reconcile();
    }
    /** Sign-in state changed: a guest stream never becomes an account stream, so close and start over. */
    async resetIdentity() {
        this.identityLoaded = false;
        await this.leave();
        await this.reconcile();
    }
    /** Page visibility: leave immediately when hidden, reconnect when shown again. */
    async visibilityChanged() {
        if (!this.deps.visible()) await this.leave(true);
        await this.reconcile();
    }
    /** The reader pressed "retry" after the connection dropped: open a new stream now instead of waiting for the next retry. */
    retryNow() {
        if (this.retry !== null) {
            this.deps.clearTimer(this.retry);
            this.retry = null;
        }
        this.dropStream();
        void this.reconcile();
    }
    /** pagehide: the page is going away (or into the back/forward cache); leave with a keepalive request. */
    async pageHidden() {
        await this.leave(true);
    }

    private call<T>(url: string, fields: Record<string, unknown>, read: (value: unknown) => T): Promise<T> {
        if (!this.leaseId) return Promise.reject(new PresenceRefusal('LOUNGE_PRESENCE_REQUIRED'));
        return new Promise<T>((resolve, reject) => {
            this.calls.push({url, fields, read, resolve: resolve as (value: unknown) => void, reject});
            this.kick();
        });
    }
    private zone(): LoungeZone {
        return this.motion?.zone ?? 'lounge';
    }
    private placeKey() {
        return this.zone();
    }
    private guest() {
        return !this.view.accountId;
    }
    private publish(patch: Partial<PresenceView>) {
        this.view = {...this.view, ...patch, zone: this.zone()};
        this.listeners.emit(this.view);
    }
    private placeChanged() {
        this.publish({});
        if (this.leaseId && this.leaseKey !== this.placeKey()) this.request();
    }
    private async loadIdentity() {
        if (this.identityLoaded) return;
        const accountId = await this.deps.account();
        let optedIn = false;
        if (accountId) {
            try {
                optedIn = await this.deps.optedIn();
            } catch {
                optedIn = false;
            }
        }
        this.identityLoaded = true;
        this.publish({accountId, optedIn});
    }
    /** Whether this tab, while it watches the lounge, should hold a lease: opted-in accounts and every signed-out visitor. */
    private wantsLease() {
        return this.guest() || this.view.optedIn;
    }
    private async reconcile() {
        await this.loadIdentity();
        const wanted = this.deps.visible() && this.viewers > 0;
        if (!wanted) {
            if (this.stream) await this.leave();
            const keep = this.viewers > 0;
            this.publish({
                status: 'idle',
                snapshot: keep ? this.view.snapshot : null,
                games: keep ? this.view.games : null,
                rooms: keep ? this.view.rooms : null
            });
            return;
        }
        if (this.stream) {
            if (this.wantsLease() && !this.leaseId && this.streamId) void this.enter();
            return;
        }
        this.connect();
    }
    private connect() {
        if (this.retry !== null) {
            this.deps.clearTimer(this.retry);
            this.retry = null;
        }
        const generation = ++this.generation,
            stream = this.deps.openStream(endpoints.loungeEvents);
        this.stream = stream;
        this.streamId = null;
        this.guestToken = null;
        this.leaseId = null;
        this.leaseKey = null;
        this.publish({status: 'connecting', shown: false, guestId: null});
        const mine = () => generation === this.generation;
        const frame =
            <T>(read: (value: unknown) => T, use: (value: T) => void) =>
            (event: MessageEvent<string>) => {
                if (!mine()) return;
                let value: T;
                try {
                    value = read(JSON.parse(event.data));
                } catch {
                    this.fail();
                    return;
                }
                use(value);
            };
        stream.addEventListener(
            'ready',
            frame(loungeStreamReadySchema.parse, ready => {
                // A mismatch means sign-in changed in another tab: reload who we are on the retry.
                if (this.guest() !== (ready.guestToken !== undefined)) {
                    this.identityLoaded = false;
                    this.fail();
                    return;
                }
                // A reconnect from the browser's own retry is a new stream: any earlier lease is gone.
                this.streamId = ready.streamId;
                this.guestToken = ready.guestToken ?? null;
                this.sequence = ready.sequence;
                this.heartbeatMs = ready.heartbeatMs;
                this.leaseId = null;
                this.leaseKey = null;
                this.offset = ready.expiresAt - ready.leaseMs - this.deps.now();
                this.publish({status: 'live', shown: false, guestId: ready.participantId ?? null});
                this.schedule();
                if (this.wantsLease()) void this.enter();
            })
        );
        stream.addEventListener(
            'presence',
            frame(loungePresenceSnapshotSchema.parse, snapshot => this.publish({snapshot, games: snapshot.games}))
        );
        stream.addEventListener(
            'games',
            frame(loungeGamesSnapshotSchema.parse, games => this.publish({games}))
        );
        stream.addEventListener(
            'rooms',
            frame(loungeRoomsSnapshotSchema.parse, rooms => this.publish({rooms: roomsView(rooms)}))
        );
        stream.addEventListener(
            'room',
            frame(loungeRoomDeltaSchema.parse, delta => {
                const next = this.view.rooms && !this.roomsFetch ? applyRoomDelta(this.view.rooms, delta) : null;
                if (next) this.publish({rooms: next});
                else this.refetchRooms();
            })
        );
        stream.addEventListener(
            'interaction',
            frame(loungeInteractionEventSchema.parse, event => {
                this.interactionListeners.emit(event);
            })
        );
        stream.addEventListener(
            'heartbeat',
            frame(
                value => {
                    if (!value || typeof value !== 'object' || typeof (value as {at?: unknown}).at !== 'number') throw Error('frame');
                    return (value as {at: number}).at;
                },
                at => {
                    this.offset = at - this.deps.now();
                }
            )
        );
        stream.addEventListener('lounge', () => {
            if (mine()) this.postListeners.emit();
        });
        stream.onerror = () => {
            if (!mine()) return;
            if (stream.readyState === CLOSED) this.fail();
            else {
                this.streamId = null;
                this.leaseId = null;
                this.leaseKey = null;
                this.dropPending();
                this.publish({status: 'reconnecting', shown: false});
            }
        };
    }
    /** A room change did not follow on from what this tab holds: fetch the whole rooms baseline (one fetch at a time). */
    private refetchRooms() {
        if (this.roomsFetch) {
            this.roomsAgain = true;
            return;
        }
        const generation = this.generation;
        this.roomsFetch = (async () => {
            try {
                const rooms = loungeRoomsSnapshotSchema.parse(await this.deps.get(endpoints.loungeRooms));
                if (generation === this.generation) this.publish({rooms: roomsView(rooms)});
            } catch {
                /* the next room change asks again */
            }
        })().finally(() => {
            this.roomsFetch = null;
            if (this.roomsAgain && generation === this.generation) {
                this.roomsAgain = false;
                this.refetchRooms();
            }
        });
    }
    /** The stream failed for good (auth, quota, bad frame): drop it and try again later. */
    private fail() {
        this.dropStream();
        this.publish({status: 'reconnecting', shown: false});
        if (this.retry === null)
            this.retry = this.deps.setTimer(() => {
                this.retry = null;
                void this.reconcile();
            }, RETRY_MS);
    }
    private dropStream() {
        this.generation++;
        if (this.timer !== null) {
            this.deps.clearTimer(this.timer);
            this.timer = null;
        }
        this.stream?.close();
        this.stream = null;
        this.streamId = null;
        this.guestToken = null;
        this.leaseId = null;
        this.leaseKey = null;
        this.roomsAgain = false;
        this.dropPending();
    }
    /** Pending game requests belong to the lease that is gone; the figure's place goes out again with the next lease. */
    private dropPending() {
        this.bodyAction = undefined;
        this.motionDirty = this.motion !== null;
        if (this.motionTimer !== null) {
            this.deps.clearTimer(this.motionTimer);
            this.motionTimer = null;
        }
        for (const pending of this.calls.splice(0)) pending.reject(new PresenceRefusal('LOUNGE_PRESENCE_REQUIRED'));
    }
    private schedule() {
        if (this.timer !== null) this.deps.clearTimer(this.timer);
        this.timer = this.deps.setTimer(() => {
            this.timer = null;
            this.request();
            void this.chain.finally(() => {
                if (this.streamId) this.schedule();
            });
        }, this.heartbeatMs);
    }
    /** Queue one request; requests never overlap, so their sequence numbers arrive in order. */
    private request() {
        if (this.queued) return;
        this.queued = true;
        this.chain = this.chain.then(async () => {
            this.queued = false;
            await this.next();
        });
    }
    /** Milliseconds until another movement report may go out (0 = now). */
    private motionWait() {
        return Math.max(0, this.motionAt + MOTION_GAP_MS - this.deps.now());
    }
    /** A movement report is due but too soon after the last: send it when the gap has passed. */
    private motionLater() {
        if (this.motionTimer !== null) return;
        this.motionTimer = this.deps.setTimer(() => {
            this.motionTimer = null;
            if (this.leaseId && this.motionDirty) this.request();
        }, this.motionWait());
    }
    private pending() {
        return (
            !!this.leaseId &&
            (this.leaseKey !== this.placeKey() ||
                this.lookDirty ||
                (this.motionDirty && !this.motionWait()) ||
                this.bodyAction !== undefined ||
                (this.calls.length > 0 && !this.motionDirty))
        );
    }
    private send(url: string, body: Record<string, unknown>, keepalive = false) {
        const guest = this.guestToken !== null;
        if (guest) body.guestToken = this.guestToken;
        return this.deps.post(url, body, {keepalive, guest});
    }
    /** The guest look to attach, or nothing (the server keeps the previous one). */
    private look(body: Record<string, unknown>, force: boolean) {
        if (this.guestToken === null || !(force || this.lookDirty)) return false;
        const look = this.deps.guestLook();
        if (!look) return false;
        body.appearance = look.appearance;
        body.equipment = look.equipment;
        return true;
    }
    private async enter() {
        if (this.entering || !this.streamId || this.leaseId) return;
        this.entering = true;
        const streamId = this.streamId,
            key = this.placeKey(),
            body: Record<string, unknown> = {streamId, zone: this.zone()};
        const withLook = this.look(body, true);
        try {
            const lease = loungePresenceLeaseSchema.parse(await this.send(endpoints.loungePresenceEnter, body));
            if (streamId !== this.streamId) return;
            this.leaseId = lease.leaseId;
            this.leaseKey = key;
            this.sequence = Math.max(this.sequence, lease.sequence);
            if (withLook) this.lookDirty = false;
            this.motionDirty = this.motion !== null;
            this.publish({shown: true});
            this.kick();
        } catch (error) {
            const code = errorCode(error);
            if (code === 'LOUNGE_PRESENCE_PRIVATE') this.publish({optedIn: false});
            else if (code !== 'LOUNGE_PRESENCE_ACTIVE') this.fail();
        } finally {
            this.entering = false;
        }
    }
    /** The one request this turn of the queue sends: place first, then movement, body action, then a lone call. */
    private async next() {
        const streamId = this.streamId;
        if (!streamId) return;
        const key = this.placeKey(),
            body: Record<string, unknown> = {streamId, sequence: ++this.sequence};
        let url: string = endpoints.loungePresenceHeartbeat,
            read: (value: unknown) => {sequence: number} = loungePresenceHeartbeatResultSchema.parse;
        let withLook = false,
            motion: LoungeMotionReport | null | undefined,
            bodyAction: LoungeBodyActionId | null | undefined,
            call: PendingCall | undefined,
            placed = false;
        const motionReady = this.motionDirty && !this.motionWait();
        if (this.leaseId) {
            body.leaseId = this.leaseId;
            if (this.leaseKey !== key || this.lookDirty) {
                // A new zone: the renewal carries it, and the figure's point in it when one is due.
                placed = true;
                body.zone = this.zone();
                withLook = this.look(body, false);
                if (motionReady && (this.motion === null || this.motion.zone === this.zone())) {
                    motion = this.motion;
                    Object.assign(body, this.motionFields(motion));
                }
            } else if (motionReady) {
                motion = this.motion;
                if (motion) {
                    url = endpoints.loungePresenceMove;
                    Object.assign(body, {position: motion.position, heading: motion.heading, walking: motion.walking});
                } else body.position = null;
            } else if (this.bodyAction !== undefined) {
                bodyAction = this.bodyAction;
                body.bodyAction = bodyAction;
            } else if (this.calls.length && !this.motionDirty) {
                call = this.calls[0];
                url = call.url;
                Object.assign(body, call.fields);
                read = value => {
                    const result = call!.read(value);
                    return {sequence: readSequence(value), result} as {sequence: number; result: unknown};
                };
            }
        }
        if (motion !== undefined) this.motionAt = this.deps.now();
        try {
            const result = read(await this.send(url, body)) as {sequence: number; result?: unknown};
            if (streamId !== this.streamId) return;
            this.sequence = Math.max(this.sequence, result.sequence);
            if (this.leaseId) {
                if (placed) this.leaseKey = key;
                if (withLook) this.lookDirty = false;
                if (motion !== undefined && this.motion === motion) this.motionDirty = false;
                if (bodyAction !== undefined && this.bodyAction === bodyAction) this.bodyAction = undefined;
                if (call) {
                    this.calls.shift();
                    call.resolve(result.result);
                }
            }
        } catch (error) {
            const code = errorCode(error);
            if (streamId !== this.streamId) return;
            if (code === 'LOUNGE_PRESENCE_STALE') return void this.request();
            if (code === 'LOUNGE_PRESENCE_REQUIRED') {
                this.leaseId = null;
                this.leaseKey = null;
                this.dropPending();
                this.publish({shown: false});
                if (this.wantsLease()) void this.enter();
                return;
            }
            if (gameRefusal(code) || code === 'LOUNGE_ROOM_NOT_PRESENT') {
                if (call) {
                    this.calls.shift();
                    call.reject(new PresenceRefusal(code!));
                } else {
                    if (bodyAction !== undefined && this.bodyAction === bodyAction) {
                        this.bodyAction = undefined;
                        this.refusalListeners.emit(code!);
                    }
                    // Too soon after the last report: it goes again once the gap has passed. Any other refusal drops the point.
                    if (motion !== undefined && this.motion === motion && code !== 'LOUNGE_MOVEMENT_LIMIT') this.motionDirty = false;
                }
            } else {
                this.fail();
                return;
            }
        }
        this.kick();
    }
    /** Send what is due now, or wait for the movement gap when only a movement report is due. */
    private kick() {
        if (!this.leaseId) return;
        if (this.pending()) this.request();
        else if (this.motionDirty) this.motionLater();
    }
    private motionFields(motion: LoungeMotionReport | null) {
        return motion ? {position: motion.position, heading: motion.heading, walking: motion.walking} : {position: null};
    }
    private async leave(keepalive = false) {
        const streamId = this.streamId,
            stream = this.stream,
            body: Record<string, unknown> = {streamId};
        if (this.guestToken !== null) body.guestToken = this.guestToken;
        const guest = this.guestToken !== null;
        this.dropStream();
        if (stream) this.publish({shown: false, status: 'idle'});
        if (streamId) {
            try {
                await this.deps.post(endpoints.loungePresenceLeave, body, {keepalive, guest});
            } catch {
                /* the 30 s lease expiry removes the figure */
            }
        }
    }
}
const readSequence = (value: unknown) => {
    const sequence = value && typeof value === 'object' ? (value as {sequence?: unknown}).sequence : undefined;
    if (typeof sequence !== 'number') throw Error('LOUNGE_PRESENCE_INVALID');
    return sequence;
};
