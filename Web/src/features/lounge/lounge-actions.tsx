import {useEffect, useRef} from 'react';
import {type LoungeInteractionCommand} from '../../forge/api-contract.ts';
import {notify} from '../../shared/ui/toast.tsx';
import {loungeFailure} from './lounge-api.ts';
import {loungePresence} from './site-presence.ts';

/** Idle times (ms without input): maybe lean on something nearby, for a while; sit down; lie down. */
const IDLE_LEAN_MS = 20000,
    LEAN_STAY_MS = 30000,
    IDLE_SIT_MS = 60000,
    IDLE_SLEEP_MS = 180000;
/** Not every idle figure leans: the share that does, decided once per idle stretch. */
const LEAN_CHANCE = 0.5;
type IdleRest = 'sit' | 'sleep' | 'lean';

export async function sendInteraction(command: LoungeInteractionCommand) {
    try {
        await loungePresence().interact(command);
        return true;
    } catch (error) {
        notify(loungeFailure(error), {id: 'lounge-interaction'});
        return false;
    }
}

/**
 * Without input the figure first may lean on something nearby for half a minute and then step off it, sits down
 * after a minute and lies down after three: it walks to a free lean spot, seat or bed like anyone would (`rest`
 * returns false when there is none; `standUp` ends the lean). Any input wakes it; the page stands it up.
 */
export function useIdleBehaviour(enabled: boolean, rest: (use: IdleRest) => boolean, standUp: () => void) {
    const state = useRef<{last: number; resting: IdleRest | null; leanTried: boolean}>({last: Date.now(), resting: null, leanTried: false});
    const restRef = useRef(rest);
    restRef.current = rest;
    const standRef = useRef(standUp);
    standRef.current = standUp;
    useEffect(() => {
        if (!enabled) return;
        const wake = () => {
            state.current.last = Date.now();
            state.current.resting = null;
            state.current.leanTried = false;
        };
        const events = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;
        for (const name of events) window.addEventListener(name, wake, {passive: true});
        const id = window.setInterval(() => {
            const current = state.current,
                idle = Date.now() - current.last;
            const wanted: IdleRest | null =
                idle >= IDLE_SLEEP_MS ? 'sleep' : idle >= IDLE_SIT_MS ? 'sit' : idle >= IDLE_LEAN_MS && idle < IDLE_LEAN_MS + LEAN_STAY_MS ? 'lean' : null;
            if (current.resting === 'lean' && wanted !== 'lean') {
                current.resting = null;
                standRef.current();
            }
            if (wanted === 'lean') {
                if (current.leanTried) return;
                current.leanTried = true;
                if (Math.random() >= LEAN_CHANCE) return;
            }
            if (wanted && wanted !== current.resting && restRef.current(wanted)) current.resting = wanted;
        }, 5000);
        return () => {
            for (const name of events) window.removeEventListener(name, wake);
            window.clearInterval(id);
        };
    }, [enabled]);
}
