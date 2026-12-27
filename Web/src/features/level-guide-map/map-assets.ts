import {errorMessage} from '../../forge/json.ts';
export type MissingComponent = {
    id: string;
    category: 'terrain' | 'object' | 'load';
    /** footprint：区域没有地形占地；route：进区门没有地形路线（路线在门处断开）。 */
    reason:
        | 'template'
        | 'asset'
        | 'identity'
        | 'export'
        | 'network'
        | 'unpublished'
        | 'decode'
        | 'annotation'
        | 'footprint'
        | 'listed'
        | 'route'
        | 'recapture-required'
        | 'spawn-source';
    kind: string;
    zones: string[];
    dimension?: number;
    position?: readonly number[];
    prefab?: string;
    displayName?: string;
    assetId?: string;
    count?: number;
    message?: string;
    roomId?: string;
};

export function loadFailureReason(error: unknown): MissingComponent['reason'] {
    const message = errorMessage(error);
    if (/\b(?:404|410)\b/.test(message)) return 'unpublished';
    if (/fetch|network|timeout|timed out|\b5\d\d\b|ERR_CONNECTION|aborted/i.test(message)) return 'network';
    return 'decode';
}
