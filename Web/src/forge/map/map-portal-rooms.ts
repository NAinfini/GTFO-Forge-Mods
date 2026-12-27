import {defineDataResource} from '../lib/data-resource.ts';
const factsResource = defineDataResource(
    'data/native/portal-room-facts.json',
    value =>
        value as {
            rooms: {
                prefab: string;
                targetDimension: number;
                targetZone: number;
                delaySeconds: number;
                chainedPuzzle: number;
                source: {file: string; sha256: string; componentPathId: number; rootTransformPathId: number};
            }[];
        }
);
import type {NativeRoomTemplate} from './map-types.ts';

/** Serialized vanilla portal parameters are facts, not new authoring fields. */
const nativePortalRooms = () => factsResource.get().rooms;
/** Only the zone inspector's portal panel reads the facts, so they are fetched with that panel, not with the page. */
export const loadPortalRoomFacts = (signal?: AbortSignal) => factsResource.load(signal);
export const portalRoomFact = (prefab: string | undefined) => nativePortalRooms().find(row => row.prefab === prefab);
export const portalRoomTemplates = (templates: readonly NativeRoomTemplate[]) => templates.filter(row => portalRoomFact(row.sourcePrefab));
