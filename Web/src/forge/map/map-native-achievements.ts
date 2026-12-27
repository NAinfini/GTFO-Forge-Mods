import type {NativeGameData} from './map-native-types.ts';

/** Only keys actually used by the original game's achievement events are selectable.
 * Authored blocks never add keys to this list. */
export function nativeAchievementKeys(data: NativeGameData): string[] {
    const keys = new Set<string>();
    const visit = (value: unknown): void => {
        if (Array.isArray(value)) {
            value.forEach(visit);
            return;
        }
        if (!value || typeof value !== 'object') return;
        const row = value as Record<string, unknown>;
        if (row.Type === 29 && typeof row.AchievementKey === 'string' && row.AchievementKey.trim()) keys.add(row.AchievementKey);
        Object.values(row).forEach(visit);
    };
    visit(data);
    return [...keys].sort();
}
