import {sha256Bytes} from '../../forge/lib/hash.ts';
import {canonicalResourceJson} from '../../forge/json.ts';
import {mapLocationUrl} from '../../forge/page-routes.ts';

const levelWorkKinds = ['room', 'enemy', 'gear', 'behavior', 'audio', 'model'] as const;
export type LevelWorkKind = (typeof levelWorkKinds)[number];
export interface LevelWork {
    kind: LevelWorkKind;
    id: string;
    revision: string;
    name: string;
}
export const levelPurposes = {
    room: ['connector'],
    enemy: ['fixed-enemy', 'wave', 'random-enemy'],
    gear: ['equipment', 'consumable', 'sentry'],
    behavior: ['host'],
    audio: ['sound'],
    model: ['decoration', 'shape']
} as const;
export type LevelPurpose = (typeof levelPurposes)[LevelWorkKind][number];
export interface UseInLevelIntent {
    work: LevelWork;
    purpose: LevelPurpose;
    back: string;
    selection?: {type: string; id: string; roomId?: string; zoneId?: string};
    done?: boolean;
}

/** Navigation only. Works and their immutable versions remain in the existing libraries. */
export async function levelWorkRevision(value: unknown): Promise<string> {
    const bytes = new TextEncoder().encode(canonicalResourceJson(value));
    return sha256Bytes(bytes);
}
export async function savedLevelWork(kind: LevelWorkKind, id: string, name: string, value: unknown): Promise<LevelWork> {
    return {kind, id, name, revision: await levelWorkRevision(value)};
}
const text = (value: unknown, max = 1024): value is string =>
    typeof value === 'string' && value.length > 0 && value.length <= max && !/[\u0000-\u001f\u007f]/.test(value);
export function localEditorUrl(value: unknown): value is string {
    if (!text(value, 24000) || !value.startsWith('/') || value.startsWith('//')) return false;
    try {
        const url = new URL(value, 'https://forge.local');
        return (
            url.origin === 'https://forge.local' &&
            ['/room-editor', '/enemy-editor', '/workshop', '/logic', '/audio', '/model-workshop', '/map'].includes(url.pathname)
        );
    } catch {
        return false;
    }
}
export function readUseInLevel(search: string): UseInLevelIntent | null {
    const raw = new URLSearchParams(search).get('useInLevel');
    if (!raw || raw.length > 30000) return null;
    try {
        const value = JSON.parse(raw) as UseInLevelIntent,
            work = value?.work;
        if (
            !work ||
            !levelWorkKinds.includes(work.kind) ||
            !text(work.id) ||
            !text(work.name, 256) ||
            !/^[0-9a-f]{64}$/.test(work.revision) ||
            !localEditorUrl(value.back) ||
            !(levelPurposes[work.kind] as readonly string[]).includes(value.purpose) ||
            (value.done !== undefined && typeof value.done !== 'boolean')
        )
            return null;
        if (
            value.selection &&
            (!text(value.selection.id) ||
                !text(value.selection.type, 32) ||
                (value.selection.roomId !== undefined && !text(value.selection.roomId)) ||
                (value.selection.zoneId !== undefined && !text(value.selection.zoneId)))
        )
            return null;
        return value;
    } catch {
        return null;
    }
}
export function useInLevelUrl(rundown: string, level: string, intent: UseInLevelIntent): string {
    const url = new URL(mapLocationUrl('editor', rundown, level), 'https://forge.local');
    url.searchParams.set('useInLevel', JSON.stringify(intent));
    return url.pathname + url.search;
}
