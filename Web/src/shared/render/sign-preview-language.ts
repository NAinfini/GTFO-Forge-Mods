import type {TextLanguage} from '../../forge/text-resource.ts';
import {createListeners} from '../../forge/lib/listeners.ts';

/** The language the map preview shows on signs while an author edits one language's text; null follows the website language. */
let chosen: TextLanguage | null = null;
const listeners = createListeners();
export const signPreviewLanguage = (): TextLanguage | null => chosen;
export function setSignPreviewLanguage(language: TextLanguage | null): void {
    if (chosen === language) return;
    chosen = language;
    listeners.emit();
}
export const onSignPreviewLanguage = listeners.subscribe;
