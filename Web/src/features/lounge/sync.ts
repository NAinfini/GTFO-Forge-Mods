import type {
    LoungeHackingChallenge,
    LoungeHackingResult,
    LoungePosition,
    LoungeResourceKind,
    LoungeTerminalOutput,
    LoungeZone
} from '../../forge/api-contract.ts';
import type {Actor} from './actors.ts';
import type {LoungeGeometry} from '../../forge/lounge/geometry.ts';
import type {LoungePresenceClient} from './presence.ts';

/** A turn of more than this (radians) while walking is a new direction, reported to everyone. */
const TURN_RAD = 0.12;
const TAU = Math.PI * 2;
/** Heading as the server takes it: radians in [0, 2π), 0 facing +v (the figure's own yaw convention). */
function heading(yaw: number) {
    const h = Math.round((((yaw % TAU) + TAU) % TAU) * 10000) / 10000;
    return h >= TAU ? 0 : h;
}
const turn = (a: number, b: number) => {
    const d = Math.abs(a - b) % TAU;
    return Math.min(d, TAU - d);
};

/**
 * The single adapter between the lounge's own movement and uses and the presence server.
 *
 * Movement: the zone, the zone-local point, the heading and whether the figure walks, sent when the figure starts
 * or stops walking, turns, or enters another room (the presence client spaces the reports by the server's minimum
 * gap). Others' screens carry a walking figure on along its heading between reports. Only points on a room's
 * floor are sent; a figure that stops in a corridor is reported stopped where it last stood in a room.
 *
 * Uses: sitting, lying down and typing claim a server point; eating and drinking take from a container and
 * consume at a kitchen point; a locked container is hacked by a round the server starts and decides. Each
 * goes after the movement it depends on (the figure standing still within reach).
 */
export class LoungeSync {
    private last: {zone: LoungeZone; position: LoungePosition; heading: number; walking: boolean} | null = null;
    /** The latest room floor point the figure stood on: where a stop off the floor (a corridor, a doorway) is reported. */
    private floor: {zone: LoungeZone; position: LoungePosition; heading: number} | null = null;
    constructor(
        private readonly presence: LoungePresenceClient,
        private readonly geometry: LoungeGeometry
    ) {}
    /** The reader's figure now: each frame while it moves, and when it stops or is put on a point. */
    track(actor: Actor, walking: boolean) {
        const zone = this.geometry.zoneAt(actor.u, actor.v),
            last = this.last;
        if (!zone || !this.geometry.standable(actor.u, actor.v)) {
            // The report carries the last floor point actually reached, not the one where the walk began.
            if (!walking && last?.walking && this.floor) this.report({...this.floor, walking: false});
            return;
        }
        const position = this.geometry.toZoneLocal(zone, actor.u, actor.v),
            facing = heading(actor.yaw);
        this.floor = {zone, position, heading: facing};
        const due =
            !last ||
            last.zone !== zone ||
            last.walking !== walking ||
            turn(facing, last.heading) > (walking ? TURN_RAD : 0.01) ||
            (!walking && (last.position.x !== position.x || last.position.y !== position.y));
        if (due) this.report({zone, position, heading: facing, walking});
    }
    private report(motion: {zone: LoungeZone; position: LoungePosition; heading: number; walking: boolean}) {
        this.last = motion;
        this.presence.setMotion(motion);
    }
    claim(pointId: string) {
        return this.presence.roomCommand({kind: 'claim', pointId});
    }
    /** Stand up from a seat, bed or terminal (the server also releases it once the figure walks away). */
    release() {
        return this.presence.roomCommand({kind: 'release'});
    }
    take(containerId: string, resource: LoungeResourceKind) {
        return this.presence.roomCommand({kind: 'take', containerId, resource});
    }
    consume(pointId: string) {
        return this.presence.roomCommand({kind: 'consume', pointId});
    }
    terminal(command: string): Promise<LoungeTerminalOutput> {
        return this.presence.terminal(command);
    }
    /** A hacking round at a locked container: its seed and first windows come from the server. */
    startHack(containerId: string): Promise<LoungeHackingChallenge> {
        return this.presence.hackingStart(containerId);
    }
    /** The round's key presses (ms since it began); the server replays them and decides. */
    submitHack(roundId: string, presses: readonly number[]): Promise<LoungeHackingResult> {
        return this.presence.hackingSubmit(roundId, presses);
    }
    /** Leaving the lounge page: the reader goes back to being placed by the page they browse. */
    leave() {
        this.presence.setBodyAction(null);
        this.presence.setMotion(null);
        this.last = null;
        this.floor = null;
    }
}
