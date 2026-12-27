import {useEffect, useReducer, useState, useSyncExternalStore} from 'react';
import {useQuery} from '@tanstack/react-query';
import type {SessionResponse, LoungeZone} from '../../forge/api-contract.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {notify} from '../../shared/ui/toast.tsx';
import {loungeApi} from './lounge-api.ts';
import {loungePresence} from './site-presence.ts';
import type {PresenceView} from './presence.ts';

export const loungeKeys = {profile: ['lounge', 'profile'] as const, posts: ['lounge', 'posts'] as const, mine: ['lounge', 'mine'] as const};
export const loungeProfileKey = (accountId: string | null) => [...loungeKeys.profile, accountId] as const;
/** Lounge copy. */
export const lt = (key: string, params?: Record<string, unknown>) => t('lounge.' + key, params);
/** Copy a room code to the clipboard and say whether it worked. */
export async function copyRoomCode(code: string) {
    try {
        await navigator.clipboard.writeText(code);
        notify(lt('board.copied'), {type: 'success', id: 'lounge-copy'});
    } catch {
        notify(lt('board.copyFailed'), {type: 'warning', id: 'lounge-copy'});
    }
}
export const zoneName = (zone: LoungeZone) => lt(`zone.${zone}.name`);
/** The name to show: the account name, or "Visitor N" for a signed-out visitor. */
export const shownName = (person: {kind: 'member' | 'guest'; name: string; guestNumber: number | null}) =>
    person.kind === 'guest' ? lt('online.guest', {number: person.guestNumber}) : person.name;

export function usePresenceView(): PresenceView {
    const client = loungePresence();
    return useSyncExternalStore(
        listener => client.subscribe(() => listener()),
        () => client.current,
        () => client.current
    );
}
export function useProfile(accountId: string | null) {
    return useQuery({
        queryKey: loungeProfileKey(accountId),
        queryFn: async ({signal}) => {
            const profile = await loungeApi.profile(signal);
            if (profile.id !== accountId) throw Error('STATE_CHANGED');
            return profile;
        },
        enabled: !!accountId,
        staleTime: 60000
    });
}
/** Wall-clock milliseconds, refreshed every `ms` while mounted and `enabled` (board countdowns). */
export function useNow(ms = 1000, enabled = true) {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        if (!enabled) return;
        // Coming back from disabled: catch up at once (a fresh mount is within 50 ms, so it does not re-render).
        setNow(previous => (Date.now() - previous > 50 ? Date.now() : previous));
        const id = window.setInterval(() => setNow(Date.now()), ms);
        return () => window.clearInterval(id);
    }, [ms, enabled]);
    return now;
}
/** Wall-clock milliseconds at this render, re-rendered once when the next of `expiries` passes (no polling while nothing is about to expire). */
export function useNowUntil(expiries: readonly number[]) {
    const [ticks, tick] = useReducer((count: number) => count + 1, 0),
        now = Date.now();
    const next = expiries.reduce((soonest, at) => (at > now && at < soonest ? at : soonest), Infinity);
    useEffect(() => {
        if (next === Infinity) return;
        const id = window.setTimeout(tick, next - Date.now() + 1);
        return () => window.clearTimeout(id);
    }, [next, ticks]);
    return now;
}
export const canModerate = (session: SessionResponse | null | undefined) =>
    !!session && (session.user.owner || session.user.permissions.includes('projects.moderate'));
export const isAdministrator = (session: SessionResponse | null | undefined) =>
    !!session && (session.user.role === 'owner' || session.user.role === 'administrator');
