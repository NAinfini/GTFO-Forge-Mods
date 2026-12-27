import {useEffect, useRef, useState} from 'react';
import {flushSync} from 'react-dom';
import {X} from 'lucide-react';
import {Button, IconButton} from '../../shared/ui/button.tsx';
import {cn} from '../../shared/lib/utils.ts';
import {loungeHackingRules} from '../../forge/api-contract.ts';
import {hackPress, simulateHack, type HackPattern, type HackState} from './hacking.ts';
import {lt} from './use-lounge.ts';

/**
 * The hacking tool, opened in the scene above the locked box the reader's figure stands at. `anchor` gives the
 * box's screen point inside the scene each frame (null while it is off screen); the panel follows it when the
 * view pans or zooms. It draws the run and hands the presses to `onFinished` once the grid shows the last hit;
 * whether the box opens is decided by the server's replay of them (sync.ts). It closes on cancel or when the
 * figure walks away (the page unmounts it).
 */
export function HackingOverlay({
    pattern,
    anchor,
    onFinished,
    onCancel
}: {
    pattern: HackPattern;
    anchor: () => [number, number] | null;
    onFinished: (presses: readonly number[]) => void;
    onCancel: () => void;
}) {
    const began = useRef(performance.now()),
        presses = useRef<number[]>([]),
        lastKey = useRef(-Infinity),
        shown = useRef(0);
    const [state, setState] = useState<HackState>(() => simulateHack(pattern, [], 0));
    const rootRef = useRef<HTMLDivElement | null>(null),
        finished = useRef(onFinished),
        cancelled = useRef(onCancel);
    finished.current = onFinished;
    cancelled.current = onCancel;
    // Drawn and judged by the same function of time: each frame shows the cell `simulateHack` gives for that
    // frame's time, committed before the frame is painted (no frame of lag behind the judged cursor).
    const show = (next: HackState) =>
        flushSync(() =>
            setState(current =>
                current.stage === next.stage &&
                current.cursor === next.cursor &&
                current.phase === next.phase &&
                current.passed === next.passed &&
                current.window === next.window
                    ? current
                    : next
            )
        );
    useEffect(() => {
        let frame = 0,
            sent = false;
        const update = (now: number) => {
            // Never read the round earlier than the last press (a frame's time stamp can precede an input's).
            const list = presses.current,
                at = Math.max(now - began.current, list[list.length - 1] ?? 0),
                next = simulateHack(pattern, list, at);
            show(next);
            shown.current = at;
            if (next.passed && !sent) {
                sent = true;
                finished.current([...presses.current]);
            }
            // A round lasts a fixed time on the server; after it nothing can be submitted.
            if (!sent && now - began.current > loungeHackingRules.durationMs) {
                sent = true;
                cancelled.current();
            }
            const root = rootRef.current,
                point = anchor();
            if (root) {
                const host = root.parentElement;
                if (point && host) {
                    const w = root.offsetWidth,
                        h = root.offsetHeight,
                        x = Math.max(8, Math.min(host.clientWidth - w - 8, point[0] - w / 2)),
                        y = Math.max(8, Math.min(host.clientHeight - h - 8, point[1] - h - 12));
                    root.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px)`;
                    root.style.visibility = 'visible';
                } else root.style.visibility = 'hidden';
            }
            frame = requestAnimationFrame(update);
        };
        frame = requestAnimationFrame(update);
        return () => cancelAnimationFrame(frame);
    }, [anchor, pattern]);
    /**
     * A press taken when the key or button goes down (never on release, a later frame or a reply), at the input
     * event's own time stamp (same clock as performance.now): it is judged on the frame on screen at that moment
     * (hackPress), the cursor stops on that cell at once, and the same whole millisecond goes to the server.
     */
    const press = (stamp: number) => {
        const result = hackPress(pattern, presses.current, stamp - began.current, shown.current);
        if (!result) return;
        presses.current.push(result.time);
        show(result.state);
    };
    const pressRef = useRef(press);
    pressRef.current = press;
    useEffect(() => {
        // Space or Enter anywhere while the tool is open; captured first so the page's own keys (Enter uses an
        // object) never see it.
        const down = (event: KeyboardEvent) => {
            if (event.key !== ' ' && event.key !== 'Enter') return;
            event.preventDefault();
            event.stopPropagation();
            if (event.repeat) return;
            lastKey.current = event.timeStamp;
            pressRef.current(event.timeStamp);
        };
        const up = (event: KeyboardEvent) => {
            if (event.key === ' ' || event.key === 'Enter') {
                event.preventDefault();
                event.stopPropagation();
            }
        };
        window.addEventListener('keydown', down, true);
        window.addEventListener('keyup', up, true);
        return () => {
            window.removeEventListener('keydown', down, true);
            window.removeEventListener('keyup', up, true);
        };
    }, []);
    const target = state.window;
    const status =
        state.phase === 'done'
            ? lt('hack.done')
            : state.phase === 'miss'
              ? lt('hack.miss')
              : state.phase === 'hit'
                ? lt('hack.hit')
                : lt('hack.stage', {stage: state.stage + 1, count: pattern.windows.length});
    return (
        <div
            ref={rootRef}
            role="dialog"
            aria-label={lt('hack.title')}
            data-lounge-object-ui=""
            style={{visibility: 'hidden'}}
            onKeyDown={event => {
                if (event.key === 'Escape') {
                    event.stopPropagation();
                    onCancel();
                }
            }}
            className="pointer-events-auto absolute top-0 left-0 z-10 grid w-[calc(100%_-_1rem)] max-w-[20rem] gap-2 rounded-control border border-stage-ink-2/30 bg-stage-3d/95 p-2.5 font-mono text-stage-ink-2 shadow-e3"
        >
            <div className="flex items-center justify-between gap-2 text-ui-sm">
                <span className="font-semibold tracking-wide">{lt('hack.title')}</span>
                <span aria-hidden="true">{pattern.windows.map((_, i) => (i < state.stage || state.phase === 'done' ? '■' : '□')).join(' ')}</span>
                <IconButton
                    label={lt('hack.cancel')}
                    icon={<X />}
                    size="icon-xs"
                    variant="ghost"
                    className="text-stage-ink-2 hover:bg-stage-ink-2/15 pointer-coarse:size-touch"
                    onClick={onCancel}
                />
            </div>
            <div className="grid gap-px" style={{gridTemplateColumns: `repeat(${loungeHackingRules.cells},minmax(0,1fr))`}} aria-hidden="true">
                {Array.from({length: loungeHackingRules.cells}, (_, i) => (
                    <span
                        key={i}
                        className={cn(
                            'h-6 bg-stage-ink-2/10',
                            i >= target.start && i < target.end && 'bg-stage-ink-2/35',
                            i === state.cursor && state.phase === 'playing' && 'bg-accent',
                            i === state.cursor && (state.phase === 'hit' || state.phase === 'done') && 'bg-ok',
                            i === state.cursor && state.phase === 'miss' && 'bg-danger'
                        )}
                    />
                ))}
            </div>
            <div className="flex items-center justify-between gap-2">
                <span className="text-ui-sm" aria-live="polite">
                    {status}
                </span>
                <Button
                    size="sm"
                    autoFocus
                    aria-disabled={state.phase !== 'playing'}
                    className={cn(
                        'min-w-20 pointer-coarse:h-14 pointer-coarse:w-full pointer-coarse:max-w-[7.5rem] pointer-coarse:self-center pointer-coarse:text-ui',
                        state.phase !== 'playing' && 'opacity-50'
                    )}
                    onPointerDown={event => {
                        if (event.button === 0) press(event.timeStamp);
                    }}
                    onClick={event => {
                        if (event.detail === 0 && event.timeStamp - lastKey.current > 500) press(event.timeStamp);
                    }}
                >
                    {lt('hack.press')}
                </Button>
            </div>
        </div>
    );
}
