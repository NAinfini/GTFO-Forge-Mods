import {useSyncExternalStore} from 'react';
import {isRecord, isFiniteNumber} from '../../forge/json.ts';
import {createListeners} from '../../forge/lib/listeners.ts';
import {settingStorage} from './setting-storage.ts';

const preferenceKey = 'gtfo-forge-preferences';
export interface Preferences {
    fps: 30 | 60;
    lowPower: boolean;
    autoplay: boolean;
    rotateSpeed: number;
    zoomSpeed: number;
    reducedMotion: boolean;
    density: 'compact' | 'comfortable';
    textScale: 1 | 1.125 | 1.25;
    backupReminderDays: 0 | 7 | 30;
}
const defaultPreferences: Readonly<Preferences> = Object.freeze({
    fps: 60,
    lowPower: false,
    autoplay: true,
    rotateSpeed: 1,
    zoomSpeed: 1,
    reducedMotion: false,
    density: 'compact',
    textScale: 1,
    backupReminderDays: 7
});
function parsePreferences(value: unknown): Preferences {
    const result: Preferences = {...defaultPreferences};
    if (!isRecord(value)) return result;
    if (value.fps === 30 || value.fps === 60) result.fps = value.fps;
    if (value.density === 'compact' || value.density === 'comfortable') result.density = value.density;
    if (value.textScale === 1 || value.textScale === 1.125 || value.textScale === 1.25) result.textScale = value.textScale;
    if (value.backupReminderDays === 0 || value.backupReminderDays === 7 || value.backupReminderDays === 30)
        result.backupReminderDays = value.backupReminderDays;
    for (const key of ['lowPower', 'autoplay', 'reducedMotion'] as const) {
        const candidate = value[key];
        if (typeof candidate === 'boolean') result[key] = candidate;
    }
    for (const key of ['rotateSpeed', 'zoomSpeed'] as const) {
        const candidate = value[key];
        if (isFiniteNumber(candidate) && candidate >= 0.25 && candidate <= 2) result[key] = candidate;
    }
    return result;
}
function read() {
    try {
        return parsePreferences(JSON.parse(settingStorage()?.getItem(preferenceKey) || 'null'));
    } catch {
        return {...defaultPreferences};
    }
}
let current = read();
const listeners = createListeners();
export const getPreferences = () => current;
export const onPreferencesChange = listeners.subscribe;
export function setPreference(key: keyof Preferences, value: unknown) {
    const next = parsePreferences({...current, [key]: value});
    // Persist before publishing: quota/privacy errors must not look like a saved setting.
    settingStorage()?.setItem(preferenceKey, JSON.stringify(next));
    current = next;
    listeners.emit();
}
export const previewFPS = (preferences: Preferences = current) => (preferences.lowPower ? 30 : preferences.fps);
export const previewPixelRatio = (ratio: number, preferences: Preferences = current) => Math.min(ratio || 1, preferences.lowPower ? 1 : 1.5);
const reducedQuery = '(prefers-reduced-motion: reduce)';
/** Whether motion is reduced: the in-app switch or the system setting (the same rule that sets `data-reduced-motion`). */
export const reducedMotion = (preferences: Preferences = current) => preferences.reducedMotion || matchMedia(reducedQuery).matches;
export function useReducedMotion() {
    return useSyncExternalStore(
        listener => {
            const query = matchMedia(reducedQuery),
                stop = onPreferencesChange(listener);
            query.addEventListener('change', listener);
            return () => {
                stop();
                query.removeEventListener('change', listener);
            };
        },
        () => reducedMotion(),
        () => false
    );
}
if (typeof window !== 'undefined') {
    const motion = matchMedia(reducedQuery);
    const apply = () => {
        const root = document.documentElement;
        root.dataset.reducedMotion = String(current.reducedMotion || motion.matches);
        root.dataset.density = current.density;
        root.style.setProperty('--ui-text-scale', String(current.textScale));
    };
    onPreferencesChange(apply);
    motion.addEventListener('change', apply);
    apply();
    window.addEventListener('storage', event => {
        if (event.key === preferenceKey || event.key === null) {
            current = read();
            listeners.emit();
        }
    });
}
