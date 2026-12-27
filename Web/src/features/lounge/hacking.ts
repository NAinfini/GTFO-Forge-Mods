import {
    drawLoungeHackingWindow,
    loungeHackingRules as rules,
    type LoungeHackingPattern,
    type LoungeHackingStage,
    type LoungeHackingWindow
} from '../../forge/api-contract.ts';

/**
 * The locked-box hacking run as a pure function of its pattern and the key presses, the same simulation the
 * server replays to decide (rules in `loungeHackingRules`, Web/src/forge/api-contract.ts). The timing values
 * are read from the game: HackingMinigame_TimingGrid in GameAssembly.dll, build 20403457, sources and
 * addresses in .local/post-v1/lounge/hacking-values.md (20 cells, 25 ms per cell, base widths 9/6/3,
 * 800 ms stage pause, 500 ms first-stage miss pause, 1000 ms before the box opens). A miss in the second or
 * third stage falls back one stage and redraws only that stage's window with the next value of the round's
 * seed (`drawLoungeHackingWindow`, shared with the server); a first-stage miss retries the same window. One
 * deliberate difference from the game, owned by the server contract: the cursor is a function of time instead
 * of one step per rendered frame. The server starts each round and hands out its seed and first windows
 * (`/lounge/hacking/start`); nothing here chooses them.
 */
export type HackPattern = LoungeHackingPattern;

type HackPhase = 'playing' | 'hit' | 'miss' | 'done';
export interface HackState {
    stage: LoungeHackingStage;
    cursor: number;
    phase: HackPhase;
    /** The window of the current stage (redrawn after a fall back). */
    window: LoungeHackingWindow;
    /** When the current pause ends (ms since the round began). */
    until: number;
    /** The box opens: the last stage was hit and the completion pause has gone by. */
    passed: boolean;
}
const cursorAt = (elapsed: number) => {
    const period = 2 * (rules.cells - 1),
        phase = Math.floor(Math.max(0, elapsed) / rules.stepMs) % period;
    return phase <= rules.cells - 1 ? phase : period - phase;
};
/** A drawn frame older than this is not taken as what the reader saw (a stalled or hidden page). */
const SHOWN_FRAME_MS = 100;
/**
 * A press `elapsedMs` after the round began (the input event's own time stamp, not a later frame or reply).
 * `shownMs` is the round time of the frame on screen at that moment: the press is judged on that frame's cell,
 * so the cursor stops exactly where the reader saw it and the verdict matches it, never a cell or two further on
 * because the press is handled a frame later. Returns the whole millisecond the server is sent (it replays the
 * same cell) and the round right after the press; null while a pause runs (the server refuses such a press).
 */
export function hackPress(pattern: HackPattern, presses: readonly number[], elapsedMs: number, shownMs = elapsedMs): {time: number; state: HackState} | null {
    const seen =
        shownMs <= elapsedMs && elapsedMs - shownMs <= SHOWN_FRAME_MS && simulateHack(pattern, presses, shownMs).phase === 'playing' ? shownMs : elapsedMs;
    const time = Math.max(Math.floor(seen), (presses[presses.length - 1] ?? -1) + 1);
    if (presses.length >= rules.maxPresses || simulateHack(pattern, presses, time).phase !== 'playing') return null;
    return {time, state: simulateHack(pattern, [...presses, time], time)};
}
/** The round read at `at` ms after it began, given the presses so far (ms since the round began, increasing). */
export function simulateHack(pattern: HackPattern, presses: readonly number[], at: number): HackState {
    const windows = [...pattern.windows];
    let stage: LoungeHackingStage = 0,
        segment = 0,
        k = 0,
        draw = 3;
    for (;;) {
        // Presses during a pause do nothing; the next one in a playing stage is judged.
        while (k < presses.length && presses[k] < segment) k++;
        const press = k < presses.length && presses[k] <= at ? presses[k++] : null;
        if (press === null) return {stage, cursor: cursorAt(at - segment), phase: 'playing', window: windows[stage], until: 0, passed: false};
        const cursor = cursorAt(press - segment),
            window = windows[stage],
            hit = cursor >= window.start && cursor < window.end;
        if (hit && stage === 2) {
            const until = press + rules.completionPauseMs;
            return {stage, cursor, phase: 'done', window, until, passed: at >= until};
        }
        const resume = press + (hit || stage > 0 ? rules.stagePauseMs : rules.firstMissPauseMs);
        if (at < resume) return {stage, cursor, phase: hit ? 'hit' : 'miss', window, until: resume, passed: false};
        if (hit) stage = (stage + 1) as LoungeHackingStage;
        else if (stage > 0) {
            stage = (stage - 1) as LoungeHackingStage;
            windows[stage] = drawLoungeHackingWindow(pattern.seed, draw++, stage);
        }
        segment = resume;
    }
}
