import {t} from '../i18n/i18n.ts';

// Shared wording for storage destinations and save states
// across editors, hubs and settings pages. A work is either
// kept on this device or published to the community; a local file export is an
// action, not a place a work is kept.
export type StorageDestination = 'device' | 'community';
// 'unapplied' exists only for the map editor's local draft window (edits staged
// before "Apply" commits them into the document store).
export type SaveState = 'saved' | 'pending' | 'saving' | 'invalid' | 'error' | 'unapplied';

function destinationKey(destination: StorageDestination): string {
    return 'storageStatus.destination.' + destination;
}
function saveStateKey(state: SaveState): string {
    return 'storageStatus.state.' + state;
}

export function destinationText(destination: StorageDestination): string {
    return t(destinationKey(destination));
}
export function saveStateText(state: SaveState): string {
    return t(saveStateKey(state));
}
