import {useSyncExternalStore} from 'react';
import {getCopyRevision, getLanguage, onCopyArrived, onLanguageChange} from './i18n.ts';

/** The reader's language code; a component that calls this re-renders with the new copy on a switch, and when copy it may
 *  have read before its namespace arrived lands. */
export function useLanguage(): string {
    useSyncExternalStore(onCopyArrived, getCopyRevision, getCopyRevision);
    return useSyncExternalStore(onLanguageChange, getLanguage, getLanguage);
}
