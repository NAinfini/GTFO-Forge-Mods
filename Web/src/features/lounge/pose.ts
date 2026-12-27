import type {SpriteRuntimeSet as SpriteSet} from '../../forge/pixel/sprite-manifest.ts';
import {LEAN_MIN_SURFACE, LEAN_STAND} from '../../forge/lounge/lean.ts';
import {resolveClip, groupClips, pickClip, seedHash, type Clip, type Motion} from './clip-groups.ts';

/**
 * The hip height of a seated clip: the manifest's `hipHeightM`, the seat top the clip was rendered sitting on (the
 * clips do not all agree). Undefined for a clip that does not sit.
 */
const hipHeight = (set: SpriteSet, clip: string): number | undefined => (set.actions[clip] as {hipHeightM?: number} | undefined)?.hipHeightM;
/**
 * Whether a seated clip keeps its feet down: neither ankle ever comes above half the seat height it was rendered on (the
 * manifest's `feetTopM`). A crossed leg or a boot up on the knee does not, and would show through a table the legs go under.
 */
export const feetStayDown = (set: SpriteSet, clip: string) => {
    const action = set.actions[clip];
    return action?.feetTopM !== undefined && action.hipHeightM !== undefined && action.feetTopM <= action.hipHeightM / 2;
};
/**
 * Only equally fitting seated variants share a seat. The old 8 cm band also admitted a visibly taller/shorter pose,
 * lifting its feet or sinking them into the floor. Five millimetres covers the measured surfaces' rounding.
 */
const SEAT_FIT = 0.005;

/**
 * A leaning clip's lean, as the render measured it (the manifest's `lean`): the side resting on the surface and how far it
 * reaches from the foot point per LEAN_BAND height band from the floor up. A back leans on anything hip-high and the figure
 * keeps facing away from the surface; a shoulder needs a wall-high surface and the figure turns a quarter (`turn`, from the
 * lean spot's heading, straight away from the surface) to put its right side on it.
 */
const LEAN_BAND = 0.1;
const leanSides = {back: {turn: 0, minSurface: LEAN_MIN_SURFACE}, right: {turn: -1, minSurface: 1.5}} as const;
const leanOf = (set: SpriteSet, clip: string) => set.actions[clip]?.lean;
/**
 * How far a leaning clip's resting side reaches from the foot point against a surface `surface` metres high: the furthest
 * any part of the body below the surface's top reaches (higher parts lean over it). Undefined for a clip that does not lean.
 */
function leanReach(set: SpriteSet, clip: string, surface: number): number | undefined {
    const lean = leanOf(set, clip);
    if (!lean) return undefined;
    let most = 0;
    lean.reachM.forEach((metres, k) => {
        if (k * LEAN_BAND < surface) most = Math.max(most, metres);
    });
    return most;
}
/** How much of a clip's furthest reach may lie above the surface's top: more, and the body would hang over the surface. */
const LEAN_SLACK = 0.05;
/**
 * Whether a leaning clip reads right on a surface `surface` metres high: high enough for the side it rests (a shoulder
 * needs a wall), and the part of the body that reaches furthest back is below the surface's top, so that part touches the
 * surface instead of hanging over it.
 */
function leanFits(set: SpriteSet, clip: string, surface: number) {
    const lean = leanOf(set, clip);
    return !!lean && surface >= leanSides[lean.side].minSurface && leanReach(set, clip, surface)! >= Math.max(...lean.reachM) - LEAN_SLACK;
}
/** A lying clip's footprint over the clip, [length along the facing, width across it] in metres (the manifest's `lieM`). */
export const lieSize = (set: SpriteSet, clip: string) => set.actions[clip]?.lieM;
/** Whether the measured lying footprint fits completely on a bed's usable [length, width]. */
export const lieFits = (set: SpriteSet, clip: string, bed: readonly [number, number]) => {
    const size = lieSize(set, clip);
    return !!size && size[0] <= bed[0] + 1e-9 && size[1] <= bed[1] + 1e-9;
};

/**
 * A clip to play, the height the figure's feet are drawn at, and for a leaning clip the quarter `turn` from the figure's
 * facing and how far (`toward`, metres) it is drawn back towards the surface behind it so its resting side touches it.
 */
export interface Pose extends Clip {
    z: number;
    turn: number;
    toward: number;
}
/**
 * The clip a figure's motion plays where it rests (`rest`: 0 on the floor, else the seat or mattress top) and the
 * height it is drawn at. On a seat, a group's seated clips whose hips best meet the seat top are played, drawn with
 * the hips on the seat; off a seat, its clips that do not sit. Against a surface (`lean`: its height, null when the
 * figure leans on nothing) the leaning clips that read right on it are played, turned and moved onto it; with no
 * surface or no such clip the figure just stands. The variant is re-picked from the same seed, so every screen agrees.
 * A lying clip (`lieSize`) rests its body contact surface on the mattress top; its ground point centres its footprint.
 * Everything else stands on the floor. Seated clips keep their feet down, including under a table (`feetLow`).
 */
export function posedClip(
    set: SpriteSet,
    motion: Motion,
    now: number,
    localSeconds: number,
    rest: number,
    lean: number | null = null,
    feetLow = false,
    bed: readonly [number, number] | null = null
): Pose | null {
    if (motion.group === 'leaning') {
        const ok = lean === null ? [] : groupClips(set, 'leaning').filter(name => leanFits(set, name, lean));
        if (!ok.length) {
            const name = pickClip(set, 'standing-idle', motion.seed);
            return name ? {name, seconds: localSeconds, z: 0, turn: 0, toward: 0} : null;
        }
        const name = ok[seedHash(motion.seed) % ok.length],
            clip = resolveClip(set, motion, now, localSeconds)!;
        return {name, seconds: clip.seconds, z: 0, turn: leanSides[leanOf(set, name)!.side].turn, toward: LEAN_STAND - leanReach(set, name, lean!)!};
    }
    const clip = resolveClip(set, motion, now, localSeconds);
    if (!clip) return null;
    const clips = groupClips(set, motion.group),
        allowed = (name: string) => !(feetLow || rest > 0) || hipHeight(set, name) === undefined || feetStayDown(set, name);
    if (motion.group === 'sleeping') {
        if (!bed) {
            const name = pickClip(set, 'standing-idle', motion.seed);
            return name ? {name, seconds: localSeconds, z: 0, turn: 0, toward: 0} : null;
        }
        const fitting = clips.filter(name => lieFits(set, name, bed));
        if (!fitting.length) return null;
        const name = fitting.includes(clip.name) ? clip.name : fitting[seedHash(motion.seed) % fitting.length];
        return {name, seconds: clip.seconds, z: rest, turn: 0, toward: 0};
    }
    const hips = clips.filter(allowed).flatMap(name => {
        const hip = hipHeight(set, name);
        return hip === undefined ? [] : [Math.abs(rest - hip)];
    });
    const fit = (hips.length ? Math.min(...hips) : 0) + SEAT_FIT + 1e-9;
    const fits = (name: string) => {
        const hip = hipHeight(set, name);
        return allowed(name) && (rest > 0 ? hip !== undefined && Math.abs(rest - hip) <= fit : hip === undefined);
    };
    let name = clip.name;
    if (!fits(name) && clips.includes(name)) {
        const ok = clips.filter(fits);
        if (ok.length) name = ok[seedHash(motion.seed) % ok.length];
    }
    const hip = hipHeight(set, name);
    return {name, seconds: clip.seconds, z: lieSize(set, name) ? rest : hip !== undefined && rest > 0 ? rest - hip : 0, turn: 0, toward: 0};
}
