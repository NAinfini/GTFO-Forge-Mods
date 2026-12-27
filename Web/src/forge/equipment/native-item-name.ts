import {hasMessage, t} from '../../shared/i18n/i18n.ts';

/** The native Item identity selects the existing reviewed name, including real color/type variants.
 * Call only for a native catalog row. Authored works keep their own name even when their ID overlaps. */
export function nativeItemName(itemId: number, fallback: string, language?: string): string {
    const key = 'mapPlacement.item.' + itemId;
    return hasMessage(key, language) ? t(key, {}, language) : fallback;
}
