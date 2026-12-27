import type {LoungeBodyAction, LoungeEmoteId} from '../../forge/api-contract.ts';
import type {SpriteRuntimeSet as SpriteSet} from '../../forge/pixel/sprite-manifest.ts';

/**
 * Everything a figure plays is a group of interchangeable clips; each time one starts, a seed every screen
 * shares picks the variant, so all readers see the same clip on the same frame. The first sixteen groups are
 * the owner's list; the rest cover lounge actions that list does not name.
 *
 * Clips live in the shared sprite manifest. A group's clips are the character set's actions named `<group>` or
 * `<group>-<n>`, plus the clips the sets already carry under their game names (below). A group with no clip in a
 * set plays nothing of its own: the figure keeps its standing idle.
 */
const clipGroups = [
    'standing-idle',
    'looking-around',
    'sitting-idle',
    'sleeping',
    'stretching',
    'drinking',
    'eating',
    'leaning',
    'yawning',
    'thinking',
    'waving',
    'laughing',
    'cheering',
    'clapping',
    'talking',
    'dancing',
    'walking',
    'running',
    'typing',
    'thumbs-up',
    'shrugging',
    'high-five',
    'fist-bump',
    'pistol-idle',
    'pistol-walk',
    'pistol-run',
    'rifle-idle',
    'rifle-walk',
    'rifle-run'
] as const;
export type ClipGroup = (typeof clipGroups)[number];

/** Clips already published under their game action names. */
const namedClips: Partial<Record<ClipGroup, readonly string[]>> = {'standing-idle': ['idle'], walking: ['walk'], running: ['run'], typing: ['type']};

/** Every body action the server can report, single or paired. */
export const bodyActionGroups: Record<LoungeBodyAction['id'], ClipGroup> = {
    stand: 'standing-idle',
    idle: 'standing-idle',
    walk: 'walking',
    sit: 'sitting-idle',
    sleep: 'sleeping',
    eat: 'eating',
    drink: 'drinking',
    type: 'typing',
    lean: 'leaning',
    'scan-celebrate': 'cheering',
    'high-five': 'high-five',
    'fist-bump': 'fist-bump'
};
export const emoteGroups: Record<LoungeEmoteId, ClipGroup> = {
    wave: 'waving',
    'thumbs-up': 'thumbs-up',
    cheer: 'cheering',
    shrug: 'shrugging',
    laughing: 'laughing',
    clapping: 'clapping',
    talking: 'talking',
    dancing: 'dancing'
};
/**
 * Short things a standing figure does now and then instead of its plain idle. All of them stand upright on the figure's
 * own feet; `leaning` is not one of them: its clips lean on a wall or a counter and play only on a lean spot (the `lean`
 * body action), where pose.ts turns and moves the figure onto the surface.
 */
const idleFidgets: readonly ClipGroup[] = ['looking-around', 'stretching', 'yawning', 'thinking'];

/** What a figure is doing, before a clip is chosen. */
export interface Motion {
    group: ClipGroup;
    /** An exact action selected for one role of a paired clip. */
    clip?: string;
    /** Shared by every screen (pair id, event id, participant + start time), so the variant agrees everywhere. */
    seed: string;
    /** Server milliseconds the clip began, for frame-synchronised playback; null runs on the figure's own clock. */
    startAt: number | null;
    /** Plain standing: may be replaced by an idle fidget. */
    fidget?: boolean;
    /** Playback speed on the figure's own clock (a walk cycle matched to the walking speed); 1 when omitted. */
    rate?: number;
}
export type ArmedStance = 'pistol' | 'rifle';
/**
 * A published gun has matching pistol/rifle locomotion on both the character and its held overlay. Only the
 * three locomotion groups change; an emote or room action keeps its own clip and carries the gun on the back
 * when that clip publishes a back point.
 */
export function armedMotion(motion: Motion, stance: ArmedStance | null): Motion {
    if (!stance) return motion;
    const suffix = motion.group === 'standing-idle' ? 'idle' : motion.group === 'walking' ? 'walk' : motion.group === 'running' ? 'run' : null;
    return suffix ? {...motion, group: `${stance}-${suffix}`, fidget: false} : motion;
}
export interface Clip {
    name: string;
    seconds: number;
}

const IDLE_WINDOW = 9000;
const FIDGET_SHARE = 30;
export const seedHash = (text: string) => {
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
    return h >>> 0;
};

const cache = new WeakMap<SpriteSet, Map<ClipGroup, readonly string[]>>();
/** The clips a set has for a group, in a fixed order (named clips first, then `<group>`, `<group>-1`, `<group>-2` …). */
export function groupClips(set: SpriteSet, group: ClipGroup): readonly string[] {
    let groups = cache.get(set);
    if (!groups) {
        groups = new Map();
        cache.set(set, groups);
    }
    let clips = groups.get(group);
    if (!clips) {
        const numbered = Object.keys(set.actions)
            .flatMap(name => {
                if (name === group) return [{name, n: 0}];
                const rest = name.startsWith(group + '-') ? name.slice(group.length + 1) : '';
                return /^\d+$/.test(rest) ? [{name, n: Number(rest)}] : [];
            })
            .sort((a, b) => a.n - b.n)
            .map(row => row.name);
        clips = [...(namedClips[group] ?? []).filter(name => set.actions[name]), ...numbered];
        groups.set(group, clips);
    }
    return clips;
}
export function pickClip(set: SpriteSet, group: ClipGroup, seed: string): string | null {
    const clips = groupClips(set, group);
    return clips.length ? clips[seedHash(seed) % clips.length] : null;
}
const clipSeconds = (set: SpriteSet, name: string) => {
    const action = set.actions[name];
    return action.fps === null ? 0 : action.frames / action.fps;
};

/**
 * The clip and its time for a motion at server time `now`; `localSeconds` is the figure's own clock for
 * motions without a shared start. Null when the set has not even a standing idle.
 */
export function resolveClip(set: SpriteSet, motion: Motion, now: number, localSeconds: number): Clip | null {
    const standing = () => {
        const name = pickClip(set, 'standing-idle', motion.seed);
        return name ? {name, seconds: localSeconds} : null;
    };
    if (motion.fidget) {
        // Each figure's fidget windows are offset by its seed, so a room does not fidget in unison.
        const offset = seedHash(motion.seed) % IDLE_WINDOW,
            window = Math.floor((now - offset) / IDLE_WINDOW),
            windowStart = window * IDLE_WINDOW + offset;
        const h = seedHash(motion.seed + '|' + window),
            ready = idleFidgets.filter(group => groupClips(set, group).length);
        if (ready.length && h % 100 < FIDGET_SHARE) {
            const group = ready[(h >>> 8) % ready.length],
                name = pickClip(set, group, motion.seed + '|' + window)!,
                seconds = (now - windowStart) / 1000;
            if (seconds < clipSeconds(set, name)) return {name, seconds};
        }
        return standing();
    }
    const name = motion.clip && set.actions[motion.clip] ? motion.clip : pickClip(set, motion.group, motion.seed);
    if (!name) return standing();
    return {name, seconds: motion.startAt === null ? localSeconds * (motion.rate ?? 1) : Math.max(0, (now - motion.startAt) / 1000)};
}
