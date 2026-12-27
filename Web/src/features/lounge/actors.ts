import {
    loungeGameRules,
    loungeParticipantId,
    type LoungeAppearance,
    type LoungeBadge,
    type LoungeBodyAction,
    type LoungeEmoteId,
    type LoungeEquipment,
    type LoungeGamesSnapshot,
    type LoungeInteractionEvent,
    type LoungePresenceMember,
    type LoungeResourceKind,
    type LoungeZone
} from '../../forge/api-contract.ts';
import {guestNameColor} from './appearance.ts';
import {bodyActionGroups, emoteGroups, seedHash as hash, type Motion} from './clip-groups.ts';
import {facingYaw, type LoungeGeometry} from '../../forge/lounge/geometry.ts';
import type {LoungeNavigation, Spot} from '../../forge/lounge/navigation.ts';

/**
 * Who stands where and what their body is doing. The reader's own figure (`SELF_ID`) is driven here: walked by
 * click or keys, it reports where it stops. Everyone else comes from the presence snapshot and its events,
 * timed on the server clock, and walks (at the same speeds) to where their own page put them.
 *
 * A figure has exactly one body action at a time and may carry one short emote over its head. A pair action
 * puts both figures on mirrored marks and starts for both at the server's start time.
 */
/**
 * A point a figure is put on, facing `yaw`; `z` lifts it off the floor (a mattress, an upper bunk); `lean` is the height of
 * the surface behind it on a lean spot.
 */
export interface Anchor {
    u: number;
    v: number;
    yaw: number;
    z?: number;
    lean?: number;
    /** Usable bed surface [length, width] for a lying-action fit check. */ bed?: readonly [number, number];
    /** Draw order of a figure resting on furniture (depth.ts `restingDepth`); left out on the floor. */ depth?: number;
}
type BodyAction =
    | {kind: 'idle'}
    /** A single body action (sit, sleep, eat, drink, type, scan-celebrate), shown during [startAt, until). */
    | {kind: 'pose'; pose: LoungeBodyAction['id']; startAt: number; until: number}
    /** Both figures walk to their marks; the pose shows during [startAt, until). */
    | {
          kind: 'pair';
          pose: LoungeBodyAction['id'];
          pairId: string;
          partnerId: string;
          proposer: boolean;
          clip: string | null;
          play: boolean;
          mark: Anchor;
          startAt: number;
          until: number;
      };
/** One paired animation chosen from the sprite manifest, measured in the proposer's local ground axes. */
export interface PairPlan {
    proposerClip: string;
    targetClip: string;
    offsetM: readonly [number, number];
    yawDeg: number;
}
/** `eventId` and `at` come from the server event, so every screen plays the same variant in step. */
interface Emote {
    id: LoungeEmoteId;
    eventId: number;
    at: number;
    until: number;
}
type ActorKind = 'member' | 'guest';
type Gait = 'walk' | 'run';
export type LookPatch = Partial<Pick<Actor, 'appearance' | 'equipment' | 'nameColor'>>;

export interface Actor {
    id: string;
    /** The id interactions and the scan use (`member:<id>` or `guest:<n>`); empty while the reader's own is unknown. */
    participantId: string;
    kind: ActorKind;
    /** A signed-out visitor's number (shown as "guest N"); null for accounts and for an unnumbered own figure. */
    guestNumber: number | null;
    name: string;
    nameColor: string;
    prefix: string;
    badges: readonly LoungeBadge[];
    appearance: LoungeAppearance;
    equipment: LoungeEquipment;
    /** The one shared supply item held in hand, if any. */
    carried: LoungeResourceKind | null;
    zone: LoungeZone;
    guideLevel: string | null;
    self: boolean;
    u: number;
    v: number;
    /** Height of what the figure rests on: 0 on the floor, a seat's cushion top while sitting, a bed's mattress top while lying. */
    z: number;
    /** Height of the wall or furniture the figure leans on, facing away from it; null when it leans on nothing. */
    lean: number | null;
    /** The usable bed surface under a lying figure; null on the floor and on seats. */
    bed: readonly [number, number] | null;
    /** Draw order while resting on a seat or a bed (right next to that furniture); null: by where the feet are. */
    depth: number | null;
    /** Radians counter-clockwise from above, 0 = facing +v. */
    yaw: number;
    path: [number, number][] | null;
    gait: Gait;
    /** Metres per second of the current walk (see `tripSpeed`). */
    speed: number;
    body: BodyAction;
    emote: Emote | null;
    spot: Spot | null;
    /** The last zone-local position, heading and walking flag applied from the room state. */
    reported: string | null;
    /**
     * Someone else walking on: the server has their last point and heading, not where they are going, so the
     * figure carries on that way (at the speed their reports suggest) until the next report.
     */
    drift: {du: number; dv: number; speed: number} | null;
    /** Server time and world point of the last walking report (for the speed estimate). */
    lastReport: {u: number; v: number; at: number} | null;
    onArrive: (() => void) | null;
    /** Seconds since the current animation began (walk cycle, pose frames). */
    actionTime: number;
}
/** What the reader's own figure shows: its look and, once the server knows it, the name others see. */
export type SelfLook = Pick<
    Actor,
    'participantId' | 'kind' | 'guestNumber' | 'name' | 'nameColor' | 'prefix' | 'badges' | 'appearance' | 'equipment' | 'guideLevel'
>;

export const SELF_ID = 'self';
/**
 * Movement speeds in metres per second, for the reader's figure and everyone else's alike, and the speed each
 * locomotion clip was animated at (so the cycle plays at speed / clipSpeed and feet do not slide). The clip
 * speeds are estimates until the sprite manifest publishes the stride of each locomotion clip.
 */
const gaits: Readonly<Record<Gait, {speed: number; clipSpeed: number}>> = {walk: {speed: 2.6, clipSpeed: 1.6}, run: {speed: 8.5, clipSpeed: 4.5}};
/** A click-to-move path that passes through this many rooms besides the start is run, not walked. */
const RUN_ROOMS = 2;
/** A trip longer than this (metres) is run even inside one room. */
const WALK_MAX_M = 6.5;
/** No click-to-move trip lasts longer than this (owner rule: 3–4 s); a long run speeds up to keep it. */
const MAX_TRIP_S = 3.5;
/** The locomotion cycle never plays faster than this, so a long dash does not turn into a blur. */
const MAX_CLIP_RATE = 2.5;
/** The speed of a trip of `length` metres in a gait; every screen computes the same for the same path. */
const tripSpeed = (gait: Gait, length: number) => (gait === 'walk' ? gaits.walk.speed : Math.max(gaits.run.speed, length / MAX_TRIP_S));
/** Someone else walking on between reports never moves faster than this (m/s), whatever their reports suggest. */
const MAX_DRIFT_SPEED = 14;
/** A walking report this close to where the figure already is does not walk it back to the reported point. */
const CATCH_UP_M = 0.8;
/** Direct steering is collision-sampled this often, so a slow frame cannot step across a thin wall or prop. */
const COLLISION_STEP_M = 0.1;
/** Leave part of the shared start delay for the accepted pair snapshot to reach both browsers. */
const PAIR_PREP_MARGIN_S = 0.15;
/** The exact two marks of a measured pair action, centred between the two figures. */
function pairMarks(a: readonly [number, number], b: readonly [number, number], plan: PairPlan): [Anchor, Anchor] {
    const du = b[0] - a[0],
        dv = b[1] - a[1],
        d = Math.hypot(du, dv),
        eu = d > 0.05 ? du / d : 1,
        ev = d > 0.05 ? dv / d : 0;
    const [x, z] = plan.offsetM,
        toward = facingYaw(eu, ev),
        yaw = toward - facingYaw(x, z),
        cos = Math.cos(yaw),
        sin = Math.sin(yaw);
    const ou = x * cos + z * sin,
        ov = -x * sin + z * cos,
        mu = (a[0] + b[0]) / 2,
        mv = (a[1] + b[1]) / 2;
    return [
        {u: mu - ou / 2, v: mv - ov / 2, yaw},
        {u: mu + ou / 2, v: mv + ov / 2, yaw: yaw + (plan.yawDeg * Math.PI) / 180}
    ];
}

export class ActorWorld {
    /** Delay a solo clip's clock, never its authoritative deadline. Pairs use their shared server start. */
    private readonly presentations = new Map<string, {key: string; startedAt: number | null}>();
    private presentation(actor: Actor, key: string) {
        let state = this.presentations.get(actor.id);
        if (state?.key !== key) {
            state = {key, startedAt: null};
            this.presentations.set(actor.id, state);
        }
        return state;
    }
    /** Called only after body and all required overlays can be drawn together. */
    drawable(actor: Actor, ready: boolean) {
        const state = this.presentations.get(actor.id);
        if (ready && state && state.startedAt === null) {
            state.startedAt = this.now;
            actor.actionTime = 0;
        }
    }
    readonly actors = new Map<string, Actor>();
    private readonly byParticipant = new Map<string, Actor>();
    private reduced = false;
    /** Server time of the last step. */
    private now = 0;
    /** Keyboard direction for the reader's figure in screen terms (x right, y down), and whether to run. */
    private input: {x: number; y: number; run: boolean} | null = null;
    private inputMoved = false;
    private pairResolver: ((pose: LoungeBodyAction['id'], seed: string) => PairPlan | null) | null = null;
    /** The two world points a pair started from, proposer first; both roles derive their marks from this one frame. */
    private readonly pairOrigins = new Map<string, readonly [readonly [number, number], readonly [number, number]]>();
    /** Shared-pose snapshots already superseded by this reader's explicit leave order. */
    private readonly cancelledPairs = new Set<string>();
    /** The reader's figure arrived or stopped somewhere (to report its position). */
    onSelfStop: ((actor: Actor) => void) | null = null;
    /** The reader gave a movement/action order that leaves an active shared pose. */
    onPairLeave: ((pairId: string) => void) | null = null;
    constructor(
        private readonly geometry: LoungeGeometry,
        private readonly nav: LoungeNavigation,
        /** The facing of an interaction spot at a point, so others' figures sit and use things the right way round. */
        private readonly spotFacing: (u: number, v: number) => number | null
    ) {}
    setReducedMotion(reduced: boolean) {
        this.reduced = reduced;
    }
    self() {
        return this.actors.get(SELF_ID) ?? null;
    }
    byParticipantId(id: string) {
        return this.byParticipant.get(id);
    }
    /** Use the exact paired clips and measured offsets once the published sprite manifest is available. */
    setPairResolver(resolver: ((pose: LoungeBodyAction['id'], seed: string) => PairPlan | null) | null) {
        this.pairResolver = resolver;
        for (const actor of this.actors.values()) {
            const body = actor.body;
            if (body.kind !== 'pair') continue;
            const partner = this.actors.get(body.partnerId);
            if (!partner) continue;
            const plan = resolver?.(body.pose, 'pair:' + body.pairId) ?? null,
                [first, second] = body.proposer ? [actor, partner] : [partner, actor];
            const origins =
                this.pairOrigins.get(body.pairId) ??
                ([
                    [first.u, first.v],
                    [second.u, second.v]
                ] as const);
            this.pairOrigins.set(body.pairId, origins);
            const marks = plan ? this.fittedPairMarks(origins, plan) : null,
                mark = marks?.[body.proposer ? 0 : 1];
            body.clip = plan ? (body.proposer ? plan.proposerClip : plan.targetClip) : null;
            body.play = !!mark;
            actor.drift = null;
            if (mark) {
                body.mark = mark;
                body.play = this.route(actor, [mark.u, mark.v], mark.yaw, null);
            } else {
                body.play = false;
                actor.path = null;
                actor.onArrive = null;
            }
        }
    }
    /**
     * Keep the two measured marks rigid. Near a wall or prop, moving each mark to its own nearest walkable point
     * breaks hand contact; instead move the pair together, rotating by sprite-direction steps only when necessary.
     */
    private fittedPairMarks(origins: readonly [readonly [number, number], readonly [number, number]], plan: PairPlan): [Anchor, Anchor] | null {
        const [a, b] = origins,
            mid: [number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
            base = facingYaw(b[0] - a[0], b[1] - a[1]);
        const zone = this.geometry.zoneAt(a[0], a[1]);
        if (!zone || this.geometry.zoneAt(b[0], b[1]) !== zone) return null;
        // Position reports for the two figures arrive separately. Keep every old/new combination within the larger
        // of the accepted distance and the measured pose span, so an in-flight report cannot tear down a valid pose.
        const span = Math.hypot(...plan.offsetM),
            limit = Math.max(Math.hypot(b[0] - a[0], b[1] - a[1]), span) + 1e-9;
        const close = (x: readonly [number, number], y: readonly [number, number]) => Math.hypot(x[0] - y[0], x[1] - y[1]) <= limit;
        const turns = [0, 1, -1, 2, -2, 3, -3, 4],
            step = Math.PI / 4;
        const clear = (from: readonly [number, number], to: readonly [number, number]) => {
            const distance = Math.hypot(to[0] - from[0], to[1] - from[1]),
                samples = Math.max(1, Math.ceil(distance / 0.08));
            for (let i = 0; i <= samples; i++) {
                const t = i / samples,
                    u = from[0] + (to[0] - from[0]) * t,
                    v = from[1] + (to[1] - from[1]) * t;
                if (
                    !this.nav.walkable(u, v) ||
                    !this.nav.walkable(u + 0.12, v) ||
                    !this.nav.walkable(u - 0.12, v) ||
                    !this.nav.walkable(u, v + 0.12) ||
                    !this.nav.walkable(u, v - 0.12)
                )
                    return false;
            }
            return true;
        };
        const candidates: {marks: [Anchor, Anchor]; score: number}[] = [];
        for (let ring = 0; ring <= 16; ring++)
            for (let shift = 0; shift < (ring ? 32 : 1); shift++) {
                const distance = ring * 0.12,
                    angle = (shift / 32) * Math.PI * 2,
                    du = Math.cos(angle) * distance,
                    dv = Math.sin(angle) * distance;
                for (const turn of turns) {
                    const toward = base + turn * step,
                        eu = Math.sin(toward),
                        ev = Math.cos(toward);
                    const marks = pairMarks([mid[0] - eu / 4, mid[1] - ev / 4], [mid[0] + eu / 4, mid[1] + ev / 4], plan).map(mark => ({
                        ...mark,
                        u: mark.u + du,
                        v: mark.v + dv
                    })) as [Anchor, Anchor];
                    const first: [number, number] = [marks[0].u, marks[0].v],
                        second: [number, number] = [marks[1].u, marks[1].v];
                    if (this.geometry.zoneAt(first[0], first[1]) !== zone || this.geometry.zoneAt(second[0], second[1]) !== zone) continue;
                    if (!close(a, b) || !close(first, b) || !close(a, second) || !close(first, second)) continue;
                    if (!clear([marks[0].u, marks[0].v], [marks[1].u, marks[1].v])) continue;
                    const score = Math.hypot(marks[0].u - a[0], marks[0].v - a[1]) + Math.hypot(marks[1].u - b[0], marks[1].v - b[1]) + Math.abs(turn) * 0.001;
                    candidates.push({marks, score});
                }
            }
        candidates.sort((x, y) => x.score - y.score);
        return candidates.find(({marks}) => this.pairMarkReach(a, marks[0]) && this.pairMarkReach(b, marks[1]))?.marks ?? null;
    }
    /** The ordinary walk reaches this mark before the shared clip starts, with time left for network delivery. */
    private pairMarkReach(from: readonly [number, number], mark: Anchor) {
        const path = this.nav.findPath([from[0], from[1]], [mark.u, mark.v]);
        if (!path) return false;
        let length = 0;
        for (let i = 1; i < path.length; i++) length += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]);
        return length <= gaits.walk.speed * Math.max(0, loungeGameRules.pairStartDelayMs / 1000 - PAIR_PREP_MARGIN_S);
    }
    /**
     * Whether two figures are close by a route they could actually walk. Straight-line distance alone would let
     * figures on opposite sides of a wall or a piece of furniture interact through it.
     */
    withinReach(a: Pick<Actor, 'u' | 'v'>, b: Pick<Actor, 'u' | 'v'>, reach: number) {
        if (Math.hypot(a.u - b.u, a.v - b.v) > reach) return false;
        const path = this.nav.findPath([a.u, a.v], [b.u, b.v]);
        if (!path) return false;
        let length = 0;
        for (let i = 1; i < path.length; i++) length += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]);
        return length <= reach;
    }
    /** Whether this exact invitation has published partner clips and clear floor for both measured marks. */
    canPair(pose: LoungeBodyAction['id'], pairId: string, proposerId: string, targetId: string) {
        const proposer = this.byParticipant.get(proposerId),
            target = this.byParticipant.get(targetId),
            plan = this.pairResolver?.(pose, 'pair:' + pairId) ?? null;
        if (!proposer || !target || !plan) return false;
        return !!this.fittedPairMarks(
            [
                [proposer.u, proposer.v],
                [target.u, target.v]
            ],
            plan
        );
    }
    /** A walkable point beside another figure, following the real route around walls and furniture. */
    approachPoint(a: Pick<Actor, 'u' | 'v'>, b: Pick<Actor, 'u' | 'v'>, reach: number): [number, number] | null {
        const path = this.nav.findPath([a.u, a.v], [b.u, b.v]);
        if (!path) return null;
        let left = reach * 0.65;
        for (let i = path.length - 1; i > 0; i--) {
            const end = path[i],
                start = path[i - 1],
                length = Math.hypot(end[0] - start[0], end[1] - start[1]);
            if (length >= left) {
                const t = left / length;
                return [end[0] + (start[0] - end[0]) * t, end[1] + (start[1] - end[1]) * t];
            }
            left -= length;
        }
        return [path[0][0], path[0][1]];
    }

    /**
     * Put the reader's figure on the map (at a free spot of `zone` the first time) and keep its look current.
     * Null removes it (an account that is not shown has no figure of its own on a public map).
     */
    setSelf(look: SelfLook | null, zone: LoungeZone) {
        const current = this.self();
        if (!look) {
            this.input = null;
            this.inputMoved = false;
            if (current) {
                this.nav.releaseSpot(current.spot, SELF_ID);
                this.actors.delete(SELF_ID);
                this.reindex();
            }
            return;
        }
        if (current) {
            Object.assign(current, look);
            this.reindex();
            return;
        }
        const spot = this.nav.takeSpot(zone, SELF_ID, hash(look.participantId || SELF_ID));
        const actor: Actor = {
            id: SELF_ID,
            ...look,
            carried: null,
            zone,
            self: true,
            u: spot.u,
            v: spot.v,
            z: 0,
            lean: null,
            bed: null,
            depth: null,
            yaw: Math.PI / 4,
            path: null,
            gait: 'walk',
            speed: gaits.walk.speed,
            body: {kind: 'idle'},
            emote: null,
            spot,
            reported: null,
            drift: null,
            lastReport: null,
            onArrive: null,
            actionTime: 0
        };
        this.actors.set(SELF_ID, actor);
        this.reindex();
        this.onSelfStop?.(actor);
    }
    /** Show a look on the reader's figure (an unsaved wardrobe or rack choice). */
    previewSelf(patch: LookPatch) {
        const actor = this.self();
        if (actor) Object.assign(actor, patch);
    }
    /** End the reader's current shared pose locally and tell the server once. */
    cancelSelfPair() {
        const actor = this.self();
        if (!actor || actor.body.kind !== 'pair') return false;
        const pairId = actor.body.pairId;
        this.cancelledPairs.add(pairId);
        actor.body = {kind: 'idle'};
        actor.path = null;
        actor.onArrive = null;
        actor.actionTime = 0;
        this.onPairLeave?.(pairId);
        return true;
    }
    /** Stop an earlier click/interaction/key order at the figure's current floor point. */
    stopSelfMovement() {
        const actor = this.self();
        if (!actor) return;
        const moving = !!actor.path?.length || !!this.input;
        this.input = null;
        this.inputMoved = false;
        actor.path = null;
        actor.onArrive = null;
        if (moving) {
            actor.actionTime = 0;
            this.onSelfStop?.(actor);
        }
    }
    /** The reader's own body action, shown at once on this screen; the server copy follows for everyone else. */
    setSelfBody(pose: LoungeBodyAction['id'] | null, ms = Number.MAX_SAFE_INTEGER) {
        const actor = this.self();
        if (!actor) return;
        actor.body = pose ? {kind: 'pose', pose, startAt: this.now, until: Math.min(Number.MAX_SAFE_INTEGER, this.now + ms)} : {kind: 'idle'};
        actor.actionTime = 0;
    }
    /**
     * Put the reader's figure exactly on a point (a seat, a bed, the terminal, a lean spot, the floor), as the anchor
     * says, and report it.
     */
    placeSelf(at: Anchor) {
        const actor = this.self();
        if (!actor) return;
        this.nav.releaseSpot(actor.spot, SELF_ID);
        actor.spot = null;
        actor.path = null;
        actor.onArrive = null;
        actor.u = at.u;
        actor.v = at.v;
        actor.z = at.z ?? 0;
        actor.lean = at.lean ?? null;
        actor.bed = at.bed ?? null;
        actor.depth = at.depth ?? null;
        actor.yaw = at.yaw;
        actor.actionTime = 0;
        const zone = this.geometry.zoneAt(at.u, at.v);
        if (zone) actor.zone = zone;
        this.onSelfStop?.(actor);
    }

    /**
     * Bring the other figures in line with a presence snapshot (public accounts and visitors). `ownId` is the
     * reader's own entry: it is not drawn twice; only a pair action the server started for it moves the reader's figure.
     */
    applySnapshot(
        members: readonly LoungePresenceMember[],
        ownId: string | null,
        games: LoungeGamesSnapshot | null,
        seats: ReadonlyMap<string, Anchor> = new Map(),
        carried: ReadonlyMap<string, LoungeResourceKind> = new Map()
    ) {
        const seen = new Set<string>([SELF_ID]);
        let own: LoungePresenceMember | null = null;
        for (const member of members) {
            if (member.id === ownId) {
                own = member;
                continue;
            }
            seen.add(member.id);
            const participantId = loungeParticipantId(member);
            const shown =
                member.kind === 'member'
                    ? {kind: 'member' as const, guestNumber: null, name: member.name, nameColor: member.nameColor, prefix: member.prefix, badges: member.badges}
                    : {
                          kind: 'guest' as const,
                          guestNumber: member.guestNumber,
                          name: member.name,
                          nameColor: guestNameColor,
                          prefix: '',
                          badges: [] as LoungeBadge[]
                      };
            const fields = {
                ...shown,
                participantId,
                appearance: member.appearance,
                equipment: member.equipment,
                carried: carried.get(participantId) ?? null,
                guideLevel: member.guideLevel ?? null,
                self: false
            };
            const seat = seats.get(participantId) ?? null;
            const reported = member.position
                ? [member.zone, member.position.x, member.position.y, member.heading ?? '', member.walking ? 1 : 0, seat ? 1 : 0].join('|')
                : null;
            let actor = this.actors.get(member.id);
            if (!actor) {
                actor = {
                    id: member.id,
                    ...fields,
                    zone: member.zone,
                    u: 0,
                    v: 0,
                    z: 0,
                    lean: null,
                    bed: null,
                    depth: null,
                    yaw: hash(member.id) % 2 ? 0 : Math.PI / 2,
                    path: null,
                    gait: 'walk',
                    speed: gaits.walk.speed,
                    body: {kind: 'idle'},
                    emote: null,
                    spot: null,
                    reported,
                    drift: null,
                    lastReport: null,
                    onArrive: null,
                    actionTime: 0
                };
                if (seat) {
                    actor.u = seat.u;
                    actor.v = seat.v;
                    actor.z = seat.z ?? 0;
                    actor.lean = seat.lean ?? null;
                    actor.bed = seat.bed ?? null;
                    actor.depth = seat.depth ?? null;
                    actor.yaw = seat.yaw;
                } else if (member.position) {
                    [actor.u, actor.v] = this.standable(member.zone, member.position.x, member.position.y);
                    if (member.heading !== undefined) actor.yaw = member.heading;
                    else this.faceSpot(actor);
                } else {
                    const spot = this.nav.takeSpot(member.zone, member.id, hash(member.id));
                    actor.spot = spot;
                    actor.u = spot.u;
                    actor.v = spot.v;
                }
                this.actors.set(member.id, actor);
            } else {
                Object.assign(actor, fields);
                if (member.zone !== actor.zone) {
                    actor.zone = member.zone;
                    if (!member.position) {
                        actor.drift = null;
                        this.goToZone(actor, member.zone);
                    }
                }
                const pairing = member.bodyAction?.pairId !== undefined && actor.body.kind === 'pair' && actor.body.pairId === member.bodyAction.pairId;
                // Pair marks own the short automatic walk. Replaying its stopped position reports through ordinary
                // follow would replace the exact measured route differently on every screen.
                if (!pairing) {
                    if (member.position && reported !== actor.reported) this.follow(actor, member, seat);
                    actor.reported = reported;
                }
            }
        }
        for (const [id, actor] of this.actors)
            if (!seen.has(id)) {
                this.nav.releaseSpot(actor.spot, id);
                this.actors.delete(id);
            }
        const self = this.self();
        if (self) {
            if (own) {
                self.participantId = loungeParticipantId(own);
                if (own.kind === 'guest') self.guestNumber = own.guestNumber;
            }
            self.carried = carried.get(self.participantId) ?? null;
        }
        this.reindex();
        // Fix the pair frame to the two server-reported acceptance positions. Predicted walking differs slightly per
        // browser; using it would make the same pair choose a different centre or rotation on each screen.
        const reportedByParticipant = new Map(members.map(member => [loungeParticipantId(member), member] as const));
        for (const pair of games?.pairs ?? []) {
            if (pair.status !== 'active' || this.pairOrigins.has(pair.id)) continue;
            const proposer = reportedByParticipant.get(pair.proposerId),
                target = reportedByParticipant.get(pair.targetId);
            if (!proposer?.position || !target?.position) continue;
            this.pairOrigins.set(pair.id, [
                this.standable(proposer.zone, proposer.position.x, proposer.position.y),
                this.standable(target.zone, target.position.x, target.position.y)
            ]);
        }
        // Bodies last: a pair needs both partners on the map, whichever comes first in the snapshot.
        for (const member of members) {
            if (member.id === ownId) {
                if (self && member.bodyAction?.pairId !== undefined) this.applyBody(self, member, games);
                continue;
            }
            this.applyBody(this.actors.get(member.id)!, member, games);
        }
        // Ordinary self poses are local, but a shared pose ends with the games state even when the next member frame
        // omits bodyAction entirely. Do not let an early cancellation leave the reader walking to an obsolete mark.
        const selfBody = self?.body;
        if (self && selfBody?.kind === 'pair' && !games?.pairs.some(pair => pair.status === 'active' && pair.id === selfBody.pairId)) {
            this.stopSelfMovement();
            self.body = {kind: 'idle'};
            self.actionTime = 0;
        }
        const active = new Set([
            ...(games?.pairs.filter(pair => pair.status === 'active').map(pair => pair.id) ?? []),
            ...[...this.actors.values()].flatMap(actor => (actor.body.kind === 'pair' ? [actor.body.pairId] : []))
        ]);
        for (const id of this.pairOrigins.keys()) if (!active.has(id)) this.pairOrigins.delete(id);
        const serverPairs = new Set(games?.pairs.map(pair => pair.id) ?? []);
        for (const id of this.cancelledPairs) if (!serverPairs.has(id)) this.cancelledPairs.delete(id);
    }
    private reindex() {
        this.byParticipant.clear();
        for (const actor of this.actors.values()) if (actor.participantId) this.byParticipant.set(actor.participantId, actor);
    }
    /**
     * Someone else's new report, walked to at the speed the reader's figure would: onto the point they hold (a
     * seat, a bed), to where they stopped (facing their heading), or to where they were when they last turned,
     * then on in that direction until the next report.
     */
    private follow(actor: Actor, member: LoungePresenceMember, seat: Anchor | null) {
        this.nav.releaseSpot(actor.spot, actor.id);
        actor.spot = null;
        actor.drift = null;
        const position = member.position!;
        if (seat) {
            actor.lastReport = null;
            const onto = () => {
                actor.u = seat.u;
                actor.v = seat.v;
                actor.z = seat.z ?? 0;
                actor.lean = seat.lean ?? null;
                actor.bed = seat.bed ?? null;
                actor.depth = seat.depth ?? null;
            };
            if (!this.route(actor, [seat.u, seat.v], seat.yaw, onto)) {
                actor.path = null;
                onto();
                actor.yaw = seat.yaw;
            }
            return;
        }
        const [tu, tv] = this.geometry.fromZoneLocal(member.zone, position.x, position.y),
            target = this.nav.nearestWalkable(tu, tv) ?? [tu, tv];
        if (member.walking && member.heading !== undefined) {
            const previous = actor.lastReport,
                seconds = previous ? (this.now - previous.at) / 1000 : 0;
            const speed =
                previous && seconds > 0.05
                    ? Math.max(gaits.walk.speed, Math.min(MAX_DRIFT_SPEED, Math.hypot(tu - previous.u, tv - previous.v) / seconds))
                    : gaits.walk.speed;
            actor.lastReport = {u: tu, v: tv, at: this.now};
            const drift = {du: Math.sin(member.heading), dv: Math.cos(member.heading), speed};
            const walkOn = () => {
                actor.drift = drift;
                actor.gait = speed > gaits.walk.speed * 1.5 ? 'run' : 'walk';
                actor.speed = speed;
                actor.yaw = member.heading!;
            };
            // Already about there (it carried on the same way): keep walking without a step back.
            if (Math.hypot(actor.u - target[0], actor.v - target[1]) < CATCH_UP_M || !this.route(actor, target, null, walkOn)) {
                actor.path = null;
                walkOn();
            }
            return;
        }
        actor.lastReport = null;
        if (
            !this.route(actor, target, member.heading ?? null, () => {
                if (member.heading === undefined) this.faceSpot(actor);
            })
        ) {
            actor.path = null;
            actor.u = target[0];
            actor.v = target[1];
        }
    }
    private standable(zone: LoungeZone, x: number, y: number): [number, number] {
        const [u, v] = this.geometry.fromZoneLocal(zone, x, y);
        return this.nav.nearestWalkable(u, v) ?? [u, v];
    }
    private faceSpot(actor: Actor) {
        const yaw = this.spotFacing(actor.u, actor.v);
        if (yaw !== null) actor.yaw = yaw;
    }
    /** Drop a finished or unusable pair and stand still. */
    private standIdle(actor: Actor) {
        if (actor.body.kind === 'pair') {
            if (actor.self) this.stopSelfMovement();
            else {
                actor.path = null;
                actor.onArrive = null;
                actor.drift = null;
            }
        }
        if (actor.body.kind !== 'idle') {
            actor.body = {kind: 'idle'};
            actor.actionTime = 0;
        }
    }
    /** The body action from the snapshot: a pose, a pair on its marks, or nothing. */
    private applyBody(actor: Actor, member: LoungePresenceMember, games: LoungeGamesSnapshot | null) {
        const action = member.bodyAction;
        if (!action) {
            this.standIdle(actor);
            return;
        }
        if (action.pairId === undefined) {
            const body = actor.body;
            if (body.kind === 'pose' && body.pose === action.id && body.startAt === action.startedAt) return;
            actor.body = {kind: 'pose', pose: action.id, startAt: action.startedAt, until: action.endsAt};
            actor.actionTime = 0;
            return;
        }
        if (this.cancelledPairs.has(action.pairId)) {
            if (!actor.self) {
                actor.path = null;
                actor.onArrive = null;
                actor.drift = null;
            }
            if (actor.body.kind !== 'idle') {
                actor.body = {kind: 'idle'};
                actor.actionTime = 0;
            }
            return;
        }
        const pair = games?.pairs.find(row => row.id === action.pairId);
        const partnerId = pair ? (pair.proposerId === actor.participantId ? pair.targetId : pair.proposerId) : null;
        const partner = partnerId ? this.byParticipant.get(partnerId) : undefined;
        // A paired clip without its exact partner is not a valid single-person pose. Stream ordering can briefly
        // deliver the body action before the games frame or the other figure; stand until the full pair is present.
        if (!pair || !partner) {
            this.standIdle(actor);
            return;
        }
        if (actor.body.kind === 'pair' && actor.body.pairId === action.pairId) return;
        const proposer = pair.proposerId === actor.participantId;
        // Both readers compute the same marks from the same two figures, proposer first.
        const [first, second] = proposer ? [actor, partner] : [partner, actor];
        const origins =
            this.pairOrigins.get(action.pairId) ??
            ([
                [first.u, first.v],
                [second.u, second.v]
            ] as const);
        this.pairOrigins.set(action.pairId, origins);
        const plan = this.pairResolver?.(action.id, 'pair:' + action.pairId) ?? null,
            marks = plan ? this.fittedPairMarks(origins, plan) : null,
            mark = marks?.[proposer ? 0 : 1] ?? {u: actor.u, v: actor.v, yaw: actor.yaw};
        actor.body = {
            kind: 'pair',
            pose: action.id,
            pairId: action.pairId,
            partnerId: partner.id,
            proposer,
            clip: plan ? (proposer ? plan.proposerClip : plan.targetClip) : null,
            play: !!marks,
            mark,
            startAt: action.startedAt,
            until: action.endsAt
        };
        actor.actionTime = 0;
        this.nav.releaseSpot(actor.spot, actor.id);
        actor.spot = null;
        actor.drift = null;
        if (marks) actor.body.play = this.route(actor, [mark.u, mark.v], mark.yaw, null);
        else actor.body.play = false;
    }
    /**
     * A short-lived interaction event. Emotes go over the head. A finished scan makes everyone who scanned
     * cheer at once, the reader's own figure included (the snapshot leaves the reader's own body to this page).
     */
    applyEvent(event: LoungeInteractionEvent) {
        if (event.kind === 'emote') {
            const actor = this.byParticipant.get(event.actorId);
            if (actor) actor.emote = {id: event.emoteId, eventId: event.id, at: event.at, until: event.expiresAt};
            return;
        }
        if (event.kind === 'scan-complete')
            for (const id of event.participantIds) {
                const actor = this.byParticipant.get(id);
                if (!actor || actor.body.kind === 'pair') continue;
                actor.body = {kind: 'pose', pose: 'scan-celebrate', startAt: event.at, until: event.at + loungeGameRules.scanResetMs};
                actor.actionTime = 0;
            }
    }
    goToZone(actor: Actor, zone: LoungeZone) {
        this.nav.releaseSpot(actor.spot, actor.id);
        const spot = this.nav.takeSpot(zone, actor.id, hash(actor.id));
        actor.spot = spot;
        return this.route(actor, [spot.u, spot.v], null, null);
    }
    /** Walk to a point; on arrival face `yaw` and run onArrive. False when no path exists (the figure stays put). */
    walkTo(actor: Actor, target: [number, number], yaw: number | null, onArrive: (() => void) | null) {
        this.nav.releaseSpot(actor.spot, actor.id);
        actor.spot = null;
        // A player order is leaving the shared pose; pair positioning itself calls `route` directly.
        if (actor.self) {
            this.stopSelfMovement();
            this.cancelSelfPair();
        }
        return this.route(actor, target, yaw, onArrive);
    }
    /** Steer the reader's figure with the keys; null stops it where it is. */
    setInput(input: {x: number; y: number; run: boolean} | null) {
        this.input = input && (input.x || input.y) ? input : null;
        const self = this.self();
        if (this.input && self) {
            this.cancelSelfPair();
            self.path = null;
            self.onArrive = null;
            self.z = 0;
            self.lean = null;
            self.bed = null;
            self.depth = null;
            if (self.body.kind !== 'idle') {
                self.body = {kind: 'idle'};
                self.actionTime = 0;
            }
            this.nav.releaseSpot(self.spot, SELF_ID);
            self.spot = null;
        }
    }
    private route(actor: Actor, target: [number, number], yaw: number | null, onArrive: (() => void) | null) {
        const path = this.nav.findPath([actor.u, actor.v], target);
        if (!path) return false;
        // Getting up: whoever walks off walks on the floor, leaning on nothing.
        actor.z = 0;
        actor.lean = null;
        actor.bed = null;
        actor.depth = null;
        actor.onArrive = () => {
            if (yaw !== null) actor.yaw = yaw;
            onArrive?.();
        };
        // Reduced motion skips the walk, never the way: a place nobody can walk to stays out of reach.
        if (this.reduced) {
            const end = path[path.length - 1];
            actor.u = end[0];
            actor.v = end[1];
            actor.path = null;
            this.arrive(actor);
            return true;
        }
        actor.path = path.slice(1);
        actor.actionTime = 0;
        let length = 0;
        for (let k = 1; k < path.length; k++) length += Math.hypot(path[k][0] - path[k - 1][0], path[k][1] - path[k - 1][1]);
        actor.gait = length > WALK_MAX_M || this.roomsCrossed(path) >= RUN_ROOMS ? 'run' : 'walk';
        actor.speed = tripSpeed(actor.gait, length);
        if (!actor.path.length) this.arrive(actor);
        return true;
    }
    /** Rooms a path passes through besides the one it starts in. */
    private roomsCrossed(path: readonly [number, number][]) {
        const start = this.geometry.zoneAt(path[0][0], path[0][1]),
            seen = new Set<LoungeZone>();
        for (let k = 1; k < path.length; k++) {
            const [u0, v0] = path[k - 1],
                [u1, v1] = path[k],
                n = Math.max(1, Math.ceil(Math.hypot(u1 - u0, v1 - v0)));
            for (let s = 1; s <= n; s++) {
                const zone = this.geometry.zoneAt(u0 + ((u1 - u0) * s) / n, v0 + ((v1 - v0) * s) / n);
                if (zone && zone !== start) seen.add(zone);
            }
        }
        return seen.size;
    }
    private arrive(actor: Actor) {
        actor.path = null;
        actor.actionTime = 0;
        const callback = actor.onArrive;
        actor.onArrive = null;
        callback?.();
        if (actor.self) this.onSelfStop?.(actor);
    }
    /** Advance movement and timed actions; `now` is server milliseconds. */
    step(dt: number, now: number) {
        this.now = now;
        const self = this.self();
        if (self) this.steer(self, dt);
        for (const actor of this.actors.values()) {
            actor.actionTime += dt;
            if (actor.emote && now >= actor.emote.until) actor.emote = null;
            const body = actor.body;
            if (body.kind !== 'idle' && now >= body.until) {
                actor.body = {kind: 'idle'};
                actor.actionTime = 0;
                this.presentations.delete(actor.id);
            }
            if (actor.path?.length) {
                let left = actor.speed * dt;
                while (left > 0 && actor.path.length) {
                    const [tu, tv] = actor.path[0],
                        du = tu - actor.u,
                        dv = tv - actor.v,
                        d = Math.hypot(du, dv);
                    if (d > 0.02) actor.yaw = facingYaw(du, dv);
                    if (d <= left) {
                        actor.u = tu;
                        actor.v = tv;
                        actor.path.shift();
                        left -= d;
                    } else {
                        actor.u += (du / d) * left;
                        actor.v += (dv / d) * left;
                        left = 0;
                    }
                }
                if (!actor.path.length) this.arrive(actor);
                continue;
            }
            const drift = actor.drift;
            if (drift) {
                // Walking on along the last reported heading; a wall or furniture ends it until the next report.
                const distance = drift.speed * dt,
                    steps = Math.max(1, Math.ceil(distance / COLLISION_STEP_M)),
                    step = distance / steps;
                let blocked = false;
                for (let i = 0; i < steps; i++) {
                    const u = actor.u + drift.du * step,
                        v = actor.v + drift.dv * step;
                    if (!this.nav.walkable(u, v)) {
                        blocked = true;
                        break;
                    }
                    actor.u = u;
                    actor.v = v;
                }
                const zone = this.geometry.zoneAt(actor.u, actor.v);
                if (zone) actor.zone = zone;
                if (blocked) {
                    actor.drift = null;
                    actor.actionTime = 0;
                }
                continue;
            }
        }
        for (const id of this.presentations.keys()) if (!this.actors.has(id)) this.presentations.delete(id);
    }
    /**
     * Keyboard movement: screen up/down/left/right on the iso floor, blocked by walls and furniture (the walk
     * grid) and sliding along them; reduced motion moves the same way (the reader is steering it).
     */
    private steer(self: Actor, dt: number) {
        const input = this.input;
        if (!input) {
            if (this.inputMoved) {
                this.inputMoved = false;
                self.actionTime = 0;
                this.onSelfStop?.(self);
            }
            return;
        }
        // Screen right = +u −v, screen down = +u +v.
        let du = input.x + input.y,
            dv = input.y - input.x;
        const length = Math.hypot(du, dv);
        du /= length;
        dv /= length;
        if (!this.inputMoved) {
            this.inputMoved = true;
            self.actionTime = 0;
        }
        self.gait = input.run ? 'run' : 'walk';
        self.speed = gaits[self.gait].speed;
        const distance = self.speed * dt,
            steps = Math.max(1, Math.ceil(distance / COLLISION_STEP_M)),
            step = distance / steps;
        self.yaw = facingYaw(du, dv);
        const tries: [number, number][] = [
            [du, dv],
            [du, 0],
            [0, dv]
        ];
        for (let i = 0; i < steps; i++) {
            let moved = false;
            for (const [mu, mv] of tries) {
                if (!mu && !mv) continue;
                const u = self.u + mu * step,
                    v = self.v + mv * step;
                if (this.nav.walkable(u, v)) {
                    self.u = u;
                    self.v = v;
                    moved = true;
                    break;
                }
            }
            if (!moved) break;
        }
        const zone = this.geometry.zoneAt(self.u, self.v);
        if (zone) self.zone = zone;
    }
    /** Whether the reader's figure is moving (walking a path or steered by keys). */
    selfMoving() {
        const self = this.self();
        return !!self && (!!self.path?.length || !!this.input);
    }
    /**
     * What a figure plays now, as a clip group and a seed every screen shares: walking or running; the timed
     * body action (a pair seeds by its pair id, so both partners show the same variant); an emote, seeded by its
     * event, while the figure stands; otherwise standing idle with the occasional fidget (none under reduced motion).
     */
    motion(actor: Actor): Motion {
        const moving = !!actor.path?.length || !!actor.drift || (actor.self && !!this.input);
        if (moving) {
            this.presentations.delete(actor.id);
            return {
                group: actor.gait === 'run' ? 'running' : 'walking',
                seed: actor.participantId || actor.id,
                startAt: null,
                rate: Math.min(MAX_CLIP_RATE, actor.speed / gaits[actor.gait].clipSpeed)
            };
        }
        const body = actor.body,
            now = this.now,
            standing: Motion = {group: 'standing-idle', seed: actor.participantId || actor.id, startAt: null, fidget: !this.reduced};
        if (body.kind !== 'idle' && now >= body.startAt && now < body.until) {
            if (body.kind === 'pair') {
                const partner = this.actors.get(body.partnerId),
                    together = body.play && partner?.body.kind === 'pair' && partner.body.pairId === body.pairId && partner.body.play && !partner.path?.length;
                if (!together) return standing;
                this.presentations.delete(actor.id);
                return {group: bodyActionGroups[body.pose], clip: body.clip ?? undefined, seed: 'pair:' + body.pairId, startAt: body.startAt};
            }
            // A lean's variant decides which way the figure turns to the surface: seeded by who leans where, so every
            // screen (the reader's own included, whose start time is local) turns it the same way.
            const seed =
                body.pose === 'lean'
                    ? `lean|${actor.participantId || actor.id}|${Math.round(actor.u * 10)},${Math.round(actor.v * 10)}`
                    : `${actor.participantId || actor.id}|${body.startAt}`;
            const state = this.presentation(actor, `pose:${body.pose}:${body.startAt}`);
            return {group: bodyActionGroups[body.pose], seed, startAt: state.startedAt ?? now};
        }
        const emote = actor.emote;
        if (emote && now >= emote.at && now < emote.until) {
            const state = this.presentation(actor, `emote:${emote.eventId}`);
            return {group: emoteGroups[emote.id], seed: 'emote:' + emote.eventId, startAt: state.startedAt ?? now};
        }
        this.presentations.delete(actor.id);
        return standing;
    }
}
