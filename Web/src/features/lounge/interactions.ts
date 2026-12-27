import {loungeRoomRules, type LoungeResourceContainer, type LoungeRoomPoint, type LoungeZone} from '../../forge/api-contract.ts';
import type {Actor, ActorWorld} from './actors.ts';
import {facingDegrees} from '../../forge/lounge/furniture.ts';
import type {LoungeGeometry} from '../../forge/lounge/geometry.ts';
import type {PropUse} from '../../forge/lounge/layout.ts';
import type {LoungeNavigation} from '../../forge/lounge/navigation.ts';
import type {LoungeRoomsView} from './presence.ts';
import type {PlacedProp} from '../../forge/lounge/props.ts';
import type {LoungeRoomCatalogue} from '../../forge/lounge/room-catalogue.ts';

/**
 * Walk first, then act. Every use of an object (sit, eat, open the wardrobe, hack a box …) and every gesture at
 * another person happens only once the reader's figure stands at the object or next to the person; nothing in
 * the lounge can be done from a distance.
 *
 * Two kinds of object: a prop that opens something on this screen (wardrobe, rack, board, showcase), and a prop
 * standing for one of the server's room points (seat, bed, terminal, kitchen) or containers. What the second kind
 * offers, who holds it and what is left in it come from the server's room state; the figure has to stand within
 * the server's interaction distance of the point, and on a seat, bed or terminal it takes the point's own place.
 */
type PlaceKind = LoungeRoomPoint['kind'] | 'container';
/**
 * A server room point or container in world metres, with the furniture it belongs to and the height a figure on it is
 * drawn at. A lean spot belongs to no usable prop (a wall, or furniture leaned on, `propId` only names it) and carries the
 * height of the surface leaned on.
 */
export interface RoomPlace {
    id: string;
    kind: PlaceKind;
    zone: LoungeZone;
    u: number;
    v: number;
    z: number;
    heading: number;
    propId: string | null;
    surface?: number;
}
export interface InteractionSpot {
    /** Where the figure walks to (walkable floor). */
    u: number;
    v: number;
    yaw: number;
    zone: LoungeZone | null;
    /** The server place used from here; a seat, bed or terminal is taken by standing on the place itself. */
    place: RoomPlace | null;
}
/**
 * One usable piece of furniture. `spots` has one entry per server place on it (each seat of a sofa, each bunk
 * of a bunk bed), or a single spot for a prop's own use; `spot` is the first, used for reach and highlight.
 */
export interface Interactable {
    id: string;
    prop: PlacedProp;
    uses: readonly PropUse[];
    spot: InteractionSpot;
    spots: readonly InteractionSpot[];
}
/** How close (metres) the figure must stand to its spot for the use to happen, and to keep it going. */
const AT_SPOT = 0.3;
/** How close two people stand to wave or emote at each other. */
export const FACE_TO_FACE = 1.6;
/** The server's interaction distance less a margin for the rounding of reported points. */
const PLACE_REACH = loungeRoomRules.interactionDistanceMeters - 0.05;
/** A high five or fist bump: the server wants both standing within its interaction distance. */
export const PAIR_REACH = PLACE_REACH;
/** A prop's own use is reached from this far at most (the showcase is looked at through glass). */
const LOCAL_REACH: Readonly<Record<PropUse, number>> = {wardrobe: 1.3, rack: 1.3, board: 1.3, showcase: 2.6};
/** Seats, beds, terminals and lean spots: the figure takes the point's own place (on the furniture, against the wall). */
export const takesPlace = (place: RoomPlace | null) =>
    !!place && (place.kind === 'seat' || place.kind === 'bed' || place.kind === 'terminal' || place.kind === 'lean');

/**
 * Every point and container of the server's room catalogue, in world metres. The server derives its catalogue
 * from the same layout as the page, so each id names a place of one placed prop; an id the page's layout does
 * not know is left out rather than guessed onto some furniture.
 */
export function roomPlaces(geometry: LoungeGeometry, rooms: LoungeRoomsView, catalogue: LoungeRoomCatalogue): RoomPlace[] {
    const out: RoomPlace[] = [],
        points = new Map(catalogue.points.map(point => [point.id, point])),
        boxes = new Map(catalogue.containers.map(box => [box.id, box]));
    for (const room of Object.values(rooms)) {
        const at = (position: {x: number; y: number}) => geometry.fromZoneLocal(room.roomId, position.x, position.y);
        for (const point of room.points) {
            const known = points.get(point.id);
            if (!known) continue;
            const [u, v] = at(point.position);
            out.push({
                id: point.id,
                kind: point.kind,
                zone: room.roomId,
                u,
                v,
                z: known.z,
                heading: point.heading,
                propId: known.propId,
                ...(known.surface === undefined ? {} : {surface: known.surface})
            });
        }
        for (const container of room.containers) {
            const known = boxes.get(container.id);
            if (!known) continue;
            const [u, v] = at(container.position);
            out.push({id: container.id, kind: 'container', zone: room.roomId, u, v, z: 0, heading: 0, propId: known.propId});
        }
    }
    return out;
} /** A container's live state by id. */
export function roomContainer(rooms: LoungeRoomsView | null, id: string): LoungeResourceContainer | null {
    for (const room of Object.values(rooms ?? {})) for (const container of room.containers) if (container.id === id) return container;
    return null;
}
/** Who holds a point (participant id), or null. */
export function pointHolder(rooms: LoungeRoomsView | null, pointId: string): string | null {
    for (const room of Object.values(rooms ?? {})) for (const row of room.occupancies) if (row.pointId === pointId) return row.participantId;
    return null;
}
/** What a participant carries, or null. */
export function carriedBy(rooms: LoungeRoomsView | null, participantId: string | null) {
    if (!participantId) return null;
    for (const room of Object.values(rooms ?? {})) for (const row of room.carried) if (row.participantId === participantId) return row;
    return null;
}

/**
 * The usable props and where each is used from: for a prop's own use, walkable floor in front of it; for each
 * server place on it, the walkable floor nearest the place (within the server's reach, unless the figure takes
 * the place itself). A prop none of whose places the server lists, or that cannot be reached, offers nothing.
 */
export function buildInteractables(
    geometry: LoungeGeometry,
    props: readonly PlacedProp[],
    nav: LoungeNavigation,
    places: readonly RoomPlace[]
): Interactable[] {
    const byProp = new Map<string, RoomPlace[]>(),
        out: Interactable[] = [];
    // Lean spots are not a use of the furniture they lean on: the reader's own menu offers them (lounge-page.tsx).
    for (const place of places) {
        if (place.kind === 'lean' || !place.propId) continue;
        const list = byProp.get(place.propId);
        if (list) list.push(place);
        else byProp.set(place.propId, [place]);
    }
    for (const prop of props) {
        if (!prop.interactive) continue;
        const spots: InteractionSpot[] = [];
        if (prop.place) {
            for (const place of byProp.get(prop.id) ?? []) {
                const point = nav.nearestWalkable(place.u, place.v);
                if (!point || (!takesPlace(place) && Math.hypot(point[0] - place.u, point[1] - place.v) > PLACE_REACH)) continue;
                const facing = takesPlace(place) ? place.heading : Math.atan2(prop.u - point[0], prop.v - point[1]);
                spots.push({u: point[0], v: point[1], yaw: facing, zone: geometry.zoneAt(point[0], point[1]), place});
            }
        } else {
            const yaw = (facingDegrees[prop.facing] * Math.PI) / 180,
                du = Math.sin(yaw),
                dv = Math.cos(yaw),
                depth = prop.depth / 2;
            const point = nav.nearestWalkable(prop.u + du * (depth + 0.35), prop.v + dv * (depth + 0.35));
            const reach = Math.max(...prop.uses.map(use => LOCAL_REACH[use]));
            if (point && Math.hypot(point[0] - prop.u, point[1] - prop.v) <= depth + reach)
                spots.push({
                    u: point[0],
                    v: point[1],
                    yaw: Math.atan2(prop.u - point[0], prop.v - point[1]),
                    zone: geometry.zoneAt(point[0], point[1]),
                    place: null
                });
        }
        if (spots.length) out.push({id: prop.id, prop, uses: prop.uses, spot: spots[0], spots});
    }
    return out;
}
/** Distance from a figure to where it would use an object: its nearest spot, or the place it would take. */
export function reachOf(object: Interactable, u: number, v: number) {
    let best = Infinity;
    for (const spot of object.spots) {
        best = Math.min(best, Math.hypot(spot.u - u, spot.v - v));
        if (takesPlace(spot.place)) best = Math.min(best, Math.hypot(spot.place!.u - u, spot.place!.v - v));
    }
    return best;
}
/** Standing still on the spot (not passing through it), or sitting on the place it serves. */
function atSpot(actor: Pick<Actor, 'u' | 'v' | 'path'>, spot: InteractionSpot) {
    if (actor.path?.length) return false;
    if (Math.hypot(actor.u - spot.u, actor.v - spot.v) <= AT_SPOT) return true;
    return takesPlace(spot.place) && Math.hypot(actor.u - spot.place!.u, actor.v - spot.place!.v) <= AT_SPOT;
}

export type GoResult = 'walking' | 'unreachable' | 'no-figure';
/**
 * The reader's figure doing one thing at a time. `use` walks to a spot and runs `perform` only if the figure
 * then stands on it; `perform` may return a `leave` that runs when the figure steps off the spot again (closing
 * the wardrobe, standing up). `approach` does the same next to another figure. Any new order (a click on the
 * floor, the keys) cancels a walk in progress and ends the current use.
 */
export class Interactor {
    private pending: {token: number; check: () => boolean; perform: () => (() => void) | void; hold: boolean} | null = null;
    private active: {check: () => boolean; leave: (() => void) | null} | null = null;
    private token = 0;
    constructor(private readonly world: ActorWorld) {}
    use(spot: InteractionSpot, perform: () => (() => void) | void): GoResult {
        const actor = this.world.self();
        if (!actor) return 'no-figure';
        return this.go(
            actor,
            [spot.u, spot.v],
            spot.yaw,
            () => {
                const self = this.world.self();
                return !!self && atSpot(self, spot);
            },
            perform
        );
    }
    /** Walk up to another figure (within `reach` metres) and then `perform`. */
    approach(targetId: string, perform: () => void, reach = FACE_TO_FACE): GoResult {
        let actor = this.world.self(),
            target = this.world.actors.get(targetId);
        if (!actor || !target) return 'no-figure';
        // Getting up can move the reader from a seat or bed back to its floor spot; choose the route from there.
        this.stop();
        actor = this.world.self();
        target = this.world.actors.get(targetId);
        if (!actor || !target) return 'no-figure';
        const near = () => {
            const self = this.world.self(),
                other = this.world.actors.get(targetId);
            return !!self && !!other && !self.path?.length && this.world.withinReach(self, other, reach);
        };
        if (near()) {
            actor.yaw = Math.atan2(target.u - actor.u, target.v - actor.v);
            perform();
            return 'walking';
        }
        const point = this.world.approachPoint(actor, target, reach);
        if (!point) return 'unreachable';
        const yaw = Math.atan2(target.u - actor.u, target.v - actor.v);
        return this.go(
            actor,
            point,
            yaw,
            near,
            () => {
                const self = this.world.self(),
                    other = this.world.actors.get(targetId);
                if (self && other) self.yaw = Math.atan2(other.u - self.u, other.v - self.v);
                perform();
            },
            true,
            false
        );
    }
    private go(actor: Actor, to: [number, number], yaw: number, check: () => boolean, perform: () => (() => void) | void, exact = true, hold = true): GoResult {
        this.stop();
        const token = ++this.token;
        this.pending = {token, check, perform, hold};
        if (!this.world.walkTo(actor, to, yaw, () => this.arrived(token))) {
            if (this.pending?.token === token) this.pending = null;
            return 'unreachable';
        }
        // The walk arrived at once (already standing there, or reduced motion): the arrival check has decided, and a
        // use that ran may already have moved the figure onto the place.
        if (this.pending?.token !== token) return this.active ? 'walking' : 'unreachable';
        // The way ends short of the point (a spot behind glass, a box walled in): the figure walks as close as it
        // can and nothing happens there.
        const end = actor.path?.length ? actor.path[actor.path.length - 1] : [actor.u, actor.v];
        if (exact && Math.hypot(end[0] - to[0], end[1] - to[1]) > AT_SPOT) {
            if (this.pending?.token === token) this.pending = null;
            return 'unreachable';
        }
        return 'walking';
    }
    private arrived(token: number) {
        const pending = this.pending;
        if (!pending || pending.token !== token) return;
        this.pending = null;
        if (!pending.check()) return;
        const leave = pending.perform();
        this.active = pending.hold ? {check: pending.check, leave: leave ?? null} : null;
    }
    /** Cancel the walk in progress and end the current use. */
    stop() {
        this.pending = null;
        const active = this.active;
        this.active = null;
        active?.leave?.();
        this.world.stopSelfMovement();
    }
    /** Each frame: a use ends as soon as the figure is no longer on its spot. */
    tick() {
        const active = this.active;
        if (active && !active.check()) {
            this.active = null;
            active.leave?.();
        }
    }
    get walking() {
        return !!this.pending;
    }
    /** A use is in progress (the figure stands at an object with it open, sits, types …). */
    get busy() {
        return !!this.active;
    }
}
