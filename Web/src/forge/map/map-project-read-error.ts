import type {MapIssue} from './map-issues.ts';

/** Retains strict diagnostics without making storage depend on a display string for classification. */
export class MapProjectReadError extends Error {
    constructor(
        readonly issues: readonly MapIssue[],
        message: string
    ) {
        super(message);
        this.name = 'MapProjectReadError';
    }
}
