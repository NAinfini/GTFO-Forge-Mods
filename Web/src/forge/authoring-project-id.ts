import {isRecord} from './json.ts';

/** Stable identity of an already validated authoring document, independent of its share or cloud ID. */
export function authoringProjectId(kind: string, value: unknown): string | undefined {
    if (kind === 'room' && isRecord(value) && Array.isArray(value.heads)) {
        const head = value.heads[0];
        return isRecord(head) && typeof head.id === 'string' ? head.id : undefined;
    }
    return (kind === 'behavior' || kind === 'behavior-module' || kind === 'enemy') && isRecord(value) && typeof value.id === 'string' ? value.id : undefined;
}
