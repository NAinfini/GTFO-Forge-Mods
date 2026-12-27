/** The seam between two doorways: the one judgement of contract §3.2 I-DOCK. The picker, inspector, 3D preview, keep-out layer and export
 *  all read `resolveSeam`; none of them compares door heights, chooses a height family or picks a connector on its own.
 *
 *  What the original game does (`LG_BuildPlugJob.Build`, 0x12780B0): it pairs two sockets on plan distance and direction only, then
 *  draws a plug from the height family the socket difference falls into, not looking at door size. Forge fixes the connector at export,
 *  so the original thresholds do not have to be reproduced: a seam takes the nearest legal step (0, A, 2A of the terrain), where a small
 *  error can never flip it to the far family. The one table below says what a difference means; a height a step or more past the double
 *  drop has no connector (the pair does not join), and nothing else here refuses a height. */
import {defineDataResource} from '../lib/data-resource.ts';
import {fnv1a32} from '../lib/hash.ts';
import {
    connectionTerrainGroup,
    connectorFarFloorless,
    doorwayOpenings,
    doorwayPlugs,
    isRecipeRoom,
    isRecipeSeam,
    nativePlugs,
    plugOpening,
    recipeSeamRefuses,
    roomExits,
    straightMaximumDelta,
    terrainFactsMissing,
    type PlugDropFamily,
    type RoomDoorProfile,
    type RoomDoorway
} from './room-door-match.ts';

/** Every distance a seam is judged by, in metres. */
export const seamTolerance = {
    /** Door-to-door gap up to which a connection counts as aligned: 1062 of the original 1064 flat links stay within 0.04 m. */
    aligned: 0.05,
    /** Up to here the gap is a small step; navigation bakes a 0.5 m step height (LG_BuildUnityGraphJob.Setup), so beyond it enemies may not pass. */
    smallStep: 0.5,
    /** Plan distance two doorways must be under to meet: `LG_Plug.TryPair`, 0x13640D0. */
    horizontal: 1,
    /** A loop has no incoming connection to place it, so doorways only meet as one when they stand this close in height too. */
    loopHeight: 0.6
} as const;

const heights = defineDataResource(
    'data/native/plug-heights.json',
    value => value as {assemblies: Record<string, {family: number; nominalRise: number} | undefined>}
);
export const plugHeightFact = (prefab: string) => heights.get().assemblies[prefab.toLowerCase()];
const vanillaUse = defineDataResource('data/native/plug-vanilla-use.json', value => value as {uses: Record<string, number | undefined>});
/** Whether an original level was seen to build this connector (83 levels, one seed each: not seen is not never built). */
export const plugVanillaUses = (prefab: string): number => vanillaUse.get().uses[prefab.toLowerCase()] ?? 0;
export const plugSeenInOriginal = (prefab: string): boolean => plugVanillaUses(prefab) > 0;

export type SeamConsequence = 'aligned' | 'small-step' | 'enemy-gap' | 'no-plug' | 'unmeasured';
/** A part standing where the connector needs space: the doorway it blocks and the lowest blocking underside above that doorway's floor. */
export interface SeamBlock {
    roomId: string;
    doorwayId: string;
    drop: number;
    lower: boolean;
    pinned: boolean;
    height: number;
}
/** What the settled connector does to one room's parts: `removed` leave this room instance (the room document stays whole), `stuck` stand in the opening and cannot be taken out. */
export interface SeamClearance {
    roomId: string;
    doorwayId: string;
    removed: string[];
    stuck: string[];
}
export interface SeamEnd {
    profile: RoomDoorProfile;
    door: RoomDoorway;
}
export interface SeamInput {
    /** The two doorways with their world height in `door.position[1]`. `source` is the room the connection leaves. */
    source: SeamEnd;
    target: SeamEnd;
    /** Door pool: with a gate, without one, or left out for a pair whose door is not chosen yet. */
    gated?: boolean;
    /** The connector the author pinned. */
    pinned?: string | null;
    /** An explicit height family from the author; left out, the nearest step decides. */
    family?: PlugDropFamily;
    /** Level identity and connection id. With it the seam settles the connector an export builds; without it (a pair not placed in a level) it only lists the options. */
    identity?: string;
    /** Parts in the way of one connector, for choosing the one with the fewest. */
    blocks?: (prefab: string) => SeamBlock[];
    /** The parts a connector clears from each end, only for the one settled. */
    clears?: (prefab: string) => SeamClearance[];
    /** A connector whose own dressing narrows an authored approach below the walkable width (connectorApproachOpen); passed over while another remains. */
    narrows?: (prefab: string) => boolean;
}
export interface Seam {
    /** Door to door, target minus source. */
    delta: number;
    /** One terrain height step (A), when the terrain is known. */
    step: number | null;
    /** The nearest legal door-to-door height (signed), and how far `delta` is from what stands in it: the settled connector's own rise, or the step. */
    standard: number | null;
    gap: number | null;
    family: PlugDropFamily | null;
    /** Openings the game's own slot can place for this pair and family, and the connectors the author may pin (every choice not blocked). */
    openings: string[];
    options: string[];
    /** What the game's own SubComplex slot holds for this pair: what Automatic settles from. */
    native: string[];
    /** Every original connector of the door kind with its facts against this pair. */
    choices: SeamChoice[];
    /** The connector built: the pin, else the settled pick. Null without `identity`. */
    plug: string | null;
    /** A pin still fits this pair, in any height family; without a pin, whether anything can be built at all. */
    buildable: boolean;
    consequence: SeamConsequence;
    blocks: SeamBlock[];
    clearance: SeamClearance[];
}

const families: readonly PlugDropFamily[] = [0, 1, 2];
function nearestStep(delta: number, step: number | null): {family: PlugDropFamily | null; standard: number | null} {
    const magnitude = Math.abs(delta);
    if (!Number.isFinite(magnitude)) return {family: null, standard: null};
    // Unknown terrain has no invented step: only what the game calls flat can be told.
    if (step === null || !(step > 0)) return magnitude <= straightMaximumDelta() ? {family: 0, standard: 0} : {family: null, standard: null};
    const family = Math.min(2, Math.round(magnitude / step)) as PlugDropFamily,
        standard = (Math.sign(delta) || 1) * family * step || 0;
    // A step or more past the double drop no staircase comes close (the same reach as the next-step fallback): no family, the gap still told.
    return magnitude - family * step >= step ? {family: null, standard} : {family, standard};
}
function familyPlugs({source, target}: SeamInput, family: PlugDropFamily, size: string, gated: boolean): string[] {
    const plugs = doorwayPlugs(source.profile, source.door, target.profile, target.door, family, size, gated);
    // An 8x4 opening with no 8x4 connector takes a 4x4-door one (game-tested: no gap, walkable).
    if (plugs.length || !gated || size !== '8x4') return plugs;
    const narrow = (door: RoomDoorway): RoomDoorway => ({
        ...door,
        doorSize: '4x4',
        doorSizes: ['4x4'],
        ...(door.dropSizes ? {dropSizes: door.dropSizes.map(() => ['4x4'])} : {})
    });
    return doorwayPlugs(source.profile, narrow(source.door), target.profile, narrow(target.door), family, '4x4', true);
}
/** What the game's own slot would draw from for this pair and family: the pool Automatic settles in. */
function seamOptions(input: SeamInput, family: PlugDropFamily): {openings: string[]; native: string[]} {
    const pools = input.gated === undefined ? [true, false] : [input.gated],
        other = new Set(doorwayOpenings(input.target.door, family)),
        native = new Set<string>(),
        openings: string[] = [];
    for (const size of doorwayOpenings(input.source.door, family)) {
        if (!other.has(size)) continue;
        const plugs = pools.flatMap(gated => familyPlugs(input, family, size, gated));
        if (plugs.length) openings.push(size);
        for (const plug of plugs) native.add(plug);
    }
    return {openings, native: [...native]};
}

/** A fact about one connector against this pair, told beside it and never refusing it: the author decides whether it serves. */
export type SeamHint = {kind: 'drop'; rise: number; delta: number} | {kind: 'opening'; size: string | null; openings: string[]} | {kind: 'far-floor'};
/** One original connector of the connection's door kind, from any complex. `blocked` names what keeps a connector off this pair, each a
 *  case where generation itself fails: `recipe-seam`, the room readback refuses the room (`recipeSeamRefusedPlugs`); `recipe-gate`, a
 *  room built in the room workshop takes only a gate of its doorway's size, or a 4x4 gate in an 8x4 doorway (ForgeMap
 *  `RoomRecipeDoorSelection.CheckGate`, recipe-gate-size-mismatch ends generation). */
export interface SeamChoice {
    prefab: string;
    complex: string;
    gated: boolean;
    family: PlugDropFamily;
    opening: string | null;
    native: boolean;
    blocked: 'recipe-seam' | 'recipe-gate' | null;
    hints: SeamHint[];
}
/** A gate of this opening fails a recipe doorway of this size (`RoomRecipeDoorSelection.CheckGate` with `NarrowInWide`). An unmeasured opening is not refused. */
const recipeGateRefuses = (end: SeamEnd, opening: string | null): boolean =>
    isRecipeRoom(end.profile) && !!opening && !!end.door.doorSize && opening !== end.door.doorSize && !(opening === '4x4' && end.door.doorSize === '8x4');
const choiceMemo = new Map<string, SeamChoice[]>();
/** Every original connector of this door kind (`gated`; both kinds when the door is not chosen) in every complex, the game's own slot first.
 *  The door kind is the one bound: the generator refuses a connector whose gate presence differs from the door (gen-connection-incompatible,
 *  ForgeEngine CompiledMapGenerator.PlugJobs.cs ChooseConnection). Height, opening and floor only become hints. */
function seamChoices(input: SeamInput, family: PlugDropFamily | null, delta: number, native: readonly string[]): SeamChoice[] {
    const {source, target} = input,
        kinds = input.gated === undefined ? [true, false] : [input.gated],
        shared = (drop: PlugDropFamily) => doorwayOpenings(source.door, drop).filter(size => doorwayOpenings(target.door, drop).includes(size)),
        magnitude = Math.abs(delta);
    const key = [
            kinds.join(),
            family,
            magnitude.toFixed(2),
            [0, 1, 2].map(drop => shared(drop as PlugDropFamily).join('+')).join('/'),
            isRecipeSeam(source.profile, target.profile),
            [source, target].map(end => (isRecipeRoom(end.profile) ? end.door.doorSize : '')).join('+'),
            native.join()
        ].join('|'),
        known = choiceMemo.get(key);
    if (known) return known;
    const rows: SeamChoice[] = [];
    for (const gated of kinds)
        for (const plug of nativePlugs(gated)) {
            const fact = plugHeightFact(plug.prefab),
                opening = gated ? plugOpening(plug.prefab) : null,
                openings = shared(family ?? plug.family),
                own = native.includes(plug.prefab),
                hints: SeamHint[] = [];
            const rise = fact?.nominalRise ?? 0;
            if (!own && (plug.family === 0 ? magnitude > straightMaximumDelta() : Math.abs(rise - magnitude) > seamTolerance.smallStep))
                hints.push({kind: 'drop', rise, delta: magnitude});
            // An 8x4 opening takes a 4x4-door connector without a gap (game-tested), so only other sizes are told.
            if (gated && !own && !(opening && (openings.includes(opening) || (opening === '4x4' && openings.includes('8x4')))))
                hints.push({kind: 'opening', size: opening, openings});
            if (!own && connectorFarFloorless(plug.prefab)) hints.push({kind: 'far-floor'});
            rows.push({
                prefab: plug.prefab,
                complex: plug.complex,
                gated,
                family: plug.family,
                opening,
                native: own,
                blocked: recipeSeamRefuses(source.profile, target.profile, plug.prefab)
                    ? 'recipe-seam'
                    : gated && (recipeGateRefuses(source, opening) || recipeGateRefuses(target, opening))
                      ? 'recipe-gate'
                      : null,
                hints
            });
        }
    rows.sort((a, b) => Number(b.native) - Number(a.native));
    choiceMemo.set(key, rows);
    return rows;
}
/** From the connectors this pair can use, only ones an original level was seen to build (a pool with none keeps all), the closest in rise, the fewest parts in the way; the identity's hash settles the rest, so one map always builds the same one.
 *  A settled connector that narrows an authored approach gives way to the hash's pick among those that leave it walkable, so other connections keep their pick. */
function settleConnector(
    options: readonly string[],
    delta: number,
    identity: string,
    blocks: SeamInput['blocks'],
    narrows: SeamInput['narrows']
): string | null {
    if (!options.length) return null;
    const seen = options.filter(plugSeenInOriginal),
        magnitude = Math.abs(delta);
    let pool = seen.length ? seen : [...options];
    const riseGap = (plug: string) => {
        const fact = plugHeightFact(plug);
        return fact ? Math.abs(magnitude - fact.nominalRise) : Infinity;
    };
    const nearest = Math.min(...pool.map(riseGap));
    pool = pool.filter(plug => riseGap(plug) <= nearest + seamTolerance.aligned);
    if (blocks) {
        const counted = pool.map(plug => ({plug, count: blocks(plug).length})),
            fewest = Math.min(...counted.map(row => row.count));
        pool = counted.filter(row => row.count === fewest).map(row => row.plug);
    }
    const pick = (rows: string[]) => rows.sort()[fnv1a32(identity) % rows.length]!,
        settled = pick(pool);
    const open = narrows?.(settled) ? pool.filter(plug => !narrows(plug)) : [];
    return open.length ? pick(open) : settled;
}
export function resolveSeam(input: SeamInput): Seam {
    const {source, target, pinned, identity, blocks, narrows} = input,
        step = connectionTerrainGroup(source.profile, target.profile)?.altitudeOffset ?? null;
    const delta = Math.fround(Math.fround(target.door.position[1]) - Math.fround(source.door.position[1]));
    const near = nearestStep(delta, step);
    let family = input.family ?? near.family,
        {openings, native} = family === null ? {openings: [] as string[], native: [] as string[]} : seamOptions(input, family);
    // The nearest step has no connector of this size (with-gate double drops are all 4x4, with-gate service and tech single drops all 8x4): the next step within one
    // height step still joins, with the gap told to the author. Further than that no staircase comes close, and the pair has no connector.
    if (input.family === undefined && family !== null && !native.length && step)
        for (const other of families
            .filter(row => row !== family)
            .sort((a, b) => Math.abs(Math.abs(delta) - a * step) - Math.abs(Math.abs(delta) - b * step))) {
            if (Math.abs(Math.abs(delta) - other * step) >= step) continue;
            const next = seamOptions(input, other);
            if (next.native.length) {
                family = other;
                ({openings, native} = next);
                break;
            }
        }
    const choices = seamChoices(input, family, delta, native),
        options = choices.filter(row => !row.blocked).map(row => row.prefab);
    const pin = pinned?.toLowerCase() ?? null;
    // Automatic stays with the game's own slot, so an unpinned connection builds what it built before; a pin may be any choice not blocked.
    const plug = pin ?? (identity === undefined ? null : settleConnector(native, delta, identity, blocks, narrows));
    const buildable = pin ? options.includes(pin) : family !== null && native.length > 0;
    const rise = plug ? plugHeightFact(plug)?.nominalRise : family !== null && step ? family * step : undefined,
        standard = rise !== undefined ? (Math.sign(delta) || 1) * rise || 0 : near.standard;
    const gap = standard === null ? null : Math.abs(Math.abs(delta) - Math.abs(standard));
    const consequence: SeamConsequence =
        gap === null
            ? 'unmeasured'
            : !plug && !native.length
              ? 'no-plug'
              : gap <= seamTolerance.aligned
                ? 'aligned'
                : gap <= seamTolerance.smallStep
                  ? 'small-step'
                  : 'enemy-gap';
    return {
        delta,
        step,
        standard,
        gap,
        family: plug && plugHeightFact(plug) ? (plugHeightFact(plug)!.family as PlugDropFamily) : family,
        openings,
        options,
        native,
        choices,
        plug,
        buildable,
        consequence,
        blocks: plug && blocks ? blocks(plug) : [],
        clearance: plug && input.clears ? input.clears(plug) : []
    };
}
/** Whether two doorways stand close enough on plan to meet. */
export const seamMeets = (dx: number, dz: number): boolean => Math.hypot(dx, dz) < seamTolerance.horizontal;

// ---------- Fitting a whole room to a doorway ----------
/** 门对齐到网格：原版按模块摆放地形，发布接口的门洞坐标带着导入误差（同一堵墙上实测偏差 ≤0.06 m），
 *  落点因此按模块取整，误差不会跟着每一间房累积下去。 */
const doorwayGrid = 0.5;
/** The largest import error measured on one wall's published doorways. */
const importNoise = 0.06;
const snapGrid = (value: number) => Math.round(value / doorwayGrid) * doorwayGrid;
const gridResidual = (value: number) => Math.abs(value - snapGrid(value));
type DoorMatchStatus = 'connects' | 'cannot-connect' | 'insufficient';
interface DoorMatch {
    status: DoorMatchStatus;
    /** Stable code for the localized explanation; never a sentence. */
    reason: string;
    sourceDoorway: string | null;
    candidateDoorway: string | null;
    /** The turn applied to the candidate, in degrees: a quarter turn on the game's grid, any angle between oblique doorways. */
    rotation: number;
    doorSize: string | null;
    /** All shared openings that the matched height family's game pool can place. */
    doorSizes?: string[];
    /** Candidate placement (local metres, radians) that puts the two doorways together. */
    placement: {position: [number, number, number]; rotation: [number, number, number]} | null;
}
/** Cosine and sine of a turn in degrees; exact for the four quarter turns. */
function turnTrig(degrees: number): [number, number] {
    const quarter = degrees / 90;
    if (Number.isInteger(quarter)) {
        const at = ((quarter % 4) + 4) % 4;
        return [[1, 0, -1, 0][at]!, [0, 1, 0, -1][at]!];
    }
    const radians = (degrees * Math.PI) / 180;
    return [Math.cos(radians), Math.sin(radians)];
}
const isQuarterTurn = (degrees: number) => Number.isInteger(degrees / 90);
const noNegativeZero = (value: number) => (value === 0 ? 0 : value);
function rotatePosition(position: readonly number[], degrees: number): [number, number, number] {
    const [c, s] = turnTrig(degrees),
        [x, y, z] = position;
    return [noNegativeZero(x! * c - z! * s), y!, noNegativeZero(x! * s + z! * c)];
}
const quarterSnapDegrees = 1e-3;
/** The turn, in degrees [0, 360) and rounded to a millionth, that sets a candidate doorway's facing opposite to the source's; null for a doorway that looks straight up or down. */
function oppositeTurn(source: readonly number[], candidate: readonly number[]): number | null {
    if (Math.hypot(source[0]!, source[2]!) < 1e-6 || Math.hypot(candidate[0]!, candidate[2]!) < 1e-6) return null;
    const turn = ((Math.atan2(-source[2]!, -source[0]!) - Math.atan2(candidate[2]!, candidate[0]!)) * 180) / Math.PI;
    const degrees = ((turn % 360) + 360) % 360,
        quarter = Math.round(degrees / 90) * 90;
    // Import noise (a published forward vector is good to about a millionth) must not turn a quarter turn into an oblique one.
    return noNegativeZero((Math.abs(degrees - quarter) < quarterSnapDegrees ? quarter : Math.round(degrees * 1e6) / 1e6) % 360);
}
/** Local transform (metres, radians) that puts `candidateDoor` on `sourceDoor` facing it. Both rooms keep their own floor as y=0; the
 *  doorway height difference stays the plug's drop. The offset lands on the grid module, so one noisy published coordinate cannot shift
 *  every room that is added after it. */
function alignDoorway(sourceDoor: RoomDoorway, candidateDoor: RoomDoorway, rotation: number) {
    // Only import noise is rounded away: a doorway truly off the module (an oblique room's edge that happens to face a compass
    // direction) is met exactly, or the two rooms' walls would overlap by the remainder.
    const turned = rotatePosition(candidateDoor.position, rotation),
        place = (value: number) => (isQuarterTurn(rotation) && gridResidual(value) <= importNoise ? snapGrid(value) : value);
    return {
        position: [place(sourceDoor.position[0] - turned[0]), 0, place(sourceDoor.position[2] - turned[2])] as [number, number, number],
        rotation: [0, (rotation * Math.PI) / 180, 0] as [number, number, number]
    };
}
/** 两扇门摆好后是否正对：房间只绕竖直轴转，所以门的俯仰与翻滚要两边自己配上。 */
const closeTo = (a: readonly number[], b: readonly number[]) => [0, 1, 2].every(axis => Math.abs(a[axis]! - b[axis]!) < 0.002);
function doorwaysFaceInSpace(sourceDoor: RoomDoorway, candidateDoor: RoomDoorway, rotation: number): boolean {
    const [x, y, z] = rotatePosition(candidateDoor.outward, rotation);
    return closeTo(sourceDoor.outward, [-x, -y, -z]) && closeTo(sourceDoor.up ?? [0, 1, 0], rotatePosition(candidateDoor.up ?? [0, 1, 0], rotation));
}
const plugDoors = (profile: RoomDoorProfile) => roomExits(profile).doors;
/** Missing doorway geometry is never filled from a room-wide size or representative assembly. */
function matchRoomPorts(source: RoomDoorProfile, candidate: RoomDoorProfile): DoorMatch {
    const empty = (status: DoorMatchStatus, reason: string, doorSize: string | null = null): DoorMatch => ({
        status,
        reason,
        sourceDoorway: null,
        candidateDoorway: null,
        rotation: 0,
        doorSize,
        placement: null
    });
    if (terrainFactsMissing(source, candidate)) return empty('insufficient', 'room-terrain-facts-missing');
    // 门口几何已知却全是内部门，是这间房本身接不了；几何未知的一侧不能当成没有对外门口。
    if (source.doors.length && !plugDoors(source).length) return empty('cannot-connect', 'no-plug-doorway');
    if (candidate.doors.length && !plugDoors(candidate).length) return empty('cannot-connect', 'no-plug-doorway');
    return empty('insufficient', 'doorway-geometry-missing');
}
/** Verdict for one source doorway against a whole candidate room, at whatever turn sets the two doorways facing each other.
 *  Each candidate doorway is judged on its own opening size and its own placement: an explicit size
 *  mismatch is `cannot-connect`, and a doorway whose opening size or geometry is not
 *  measured leaves the verdict `insufficient` instead of turning it into a fit. A shared opening that no plug of the pair's
 *  height family places (the with-gate double-drop plugs are all 4x4) is `drop-unsupported`. `gated` is the connection's
 *  door pool, as for `resolveSeam`. */
export function matchDoorwayProfile(source: RoomDoorProfile, sourceDoor: RoomDoorway, candidate: RoomDoorProfile, gated?: boolean): DoorMatch {
    const empty = (status: DoorMatchStatus, reason: string, doorSize: string | null = null): DoorMatch => ({
        status,
        reason,
        sourceDoorway: sourceDoor?.id ?? null,
        candidateDoorway: null,
        rotation: 0,
        doorSize,
        placement: null
    });
    if (terrainFactsMissing(source, candidate)) return empty('insufficient', 'room-terrain-facts-missing');
    // 只有证明是内部门才算接不了；门口类型没认出来是缺事实，不能报成不兼容。
    if (sourceDoor.expander === 'internal') return empty('cannot-connect', 'source-doorway-not-plug', sourceDoor.doorSize ?? null);
    if (sourceDoor.expander === 'unknown') return empty('insufficient', 'source-doorway-not-plug', sourceDoor.doorSize ?? null);
    // A representative prefab-level assembly is never a per-connector measurement.
    const sourceSizes = doorwayOpenings(sourceDoor);
    if (!sourceSizes.length) return empty('insufficient', 'door-opening-unmeasured');
    const candidateDoors = plugDoors(candidate);
    if (!candidateDoors.length)
        return empty(
            candidate.doors.length && !candidate.doors.some(door => door.expander === 'unknown') ? 'cannot-connect' : 'insufficient',
            candidate.doors.length ? 'no-plug-doorway' : 'doorway-geometry-missing',
            sourceDoor.doorSize
        );
    let openingFailure = '',
        geometryFailure = '',
        unmeasured = false;
    for (const candidateDoor of candidateDoors) {
        // 尺寸不同是这一对门自己的否决项：别的门可能合适，不改变这一对不能接。
        const candidateSizes = doorwayOpenings(candidateDoor);
        if (candidateSizes.length && !sourceSizes.some(size => candidateSizes.includes(size))) {
            openingFailure = 'door-opening';
            continue;
        }
        const seam = resolveSeam({
            source: {profile: source, door: sourceDoor},
            target: {profile: candidate, door: candidateDoor},
            ...(gated === undefined ? {} : {gated})
        });
        // Out of every drop's reach is a known height (`standard`), not a missing fact.
        if (seam.family === null) {
            if (seam.standard !== null) openingFailure = 'drop-unsupported';
            else unmeasured = true;
            continue;
        }
        if (sourceDoor.subComplex === undefined || candidateDoor.subComplex === undefined) {
            unmeasured = true;
            continue;
        }
        if (candidateSizes.length && !seam.openings.length) {
            openingFailure = 'drop-unsupported';
            continue;
        }
        // Any facing: the candidate turns until its doorway looks opposite the source's and the two positions coincide.
        const rotation = oppositeTurn(sourceDoor.outward, candidateDoor.outward);
        if (rotation === null) continue;
        // 门位无论在不在模块上都原样重合；高度差不要求整数档，也不按包围盒拒绝。一对门只要互相正对就接。
        if (!doorwaysFaceInSpace(sourceDoor, candidateDoor, rotation)) {
            geometryFailure = 'door-tilt';
            continue;
        }
        const placement = alignDoorway(sourceDoor, candidateDoor, rotation);
        // 落点成立，但这扇门的门洞尺寸没测到：这一对能不能接无从判断，不能当成接得上。
        if (!candidateSizes.length) {
            unmeasured = true;
            continue;
        }
        return {
            status: 'connects',
            reason: 'door-aligned',
            sourceDoorway: sourceDoor.id,
            candidateDoorway: candidateDoor.id,
            rotation,
            doorSize: seam.openings[0] ?? null,
            doorSizes: seam.openings,
            placement
        };
    }
    // 有一对门落点成立却缺尺寸 → 数据不足：它可能正好接得上，报成不兼容会把可能性说死。
    if (unmeasured) return empty('insufficient', 'door-opening-unmeasured', sourceDoor.doorSize);
    if (openingFailure && !geometryFailure) return empty('cannot-connect', openingFailure, sourceDoor.doorSize);
    return empty('cannot-connect', geometryFailure || 'no-facing-doorway', sourceDoor.doorSize);
}
const rank = (match: DoorMatch) => (match.status === 'insufficient' ? 0 : match.reason === 'drop-unsupported' || match.reason === 'door-tilt' ? 1 : 2);
/** Best verdict over actual doorway pairs. A prefab without doorway geometry stays insufficient. */
export function matchRoomProfiles(source: RoomDoorProfile, candidate: RoomDoorProfile, gated?: boolean): DoorMatch {
    if (!source.doors.length) return matchRoomPorts(source, candidate);
    let best: DoorMatch | null = null;
    for (const door of source.doors) {
        const match = matchDoorwayProfile(source, door, candidate, gated);
        if (match.status === 'connects') return match;
        if (!best || rank(match) < rank(best)) best = match;
    }
    return best ?? {status: 'insufficient', reason: 'no-doorway', sourceDoorway: null, candidateDoorway: null, rotation: 0, doorSize: null, placement: null};
}
