import {t as englishErrorText} from '../../../shared/i18n/i18n.ts';
import {assertForgeJson, isRecord} from '../../../forge/json.ts';
import type {MapRoomPart} from '../../../forge/map/map-types.ts';
import {isNativeRoomPortal} from '../../../forge/room/room-library-model.ts';
import {expandRoomDetail} from '../../../forge/room/room-detail-format.ts';
import type {RoomPreviewRoom, RoomPreviewSource} from '../../../shared/render/map-room-viewer.ts';

interface LayoutPart {
    name: string;
    shared?: boolean;
    itemIndices: number[];
}
export interface LayoutOptions {
    parts: LayoutPart[];
    doors: {name: string; position: number[]; internal?: boolean}[];
    selectedPart?: number;
    sectionHeight?: number;
    captureParts?: boolean;
}
export interface LayoutImage {
    image: string;
    partImages?: string[];
    parts: {name: string; shared: boolean; rect: number[]; height: number[]}[];
    doors: {name: string; position: number[]; point: number[]; internal?: boolean}[];
    sectionHeight: number;
    range: number[];
}
export interface RoomThumbnailSource extends RoomPreviewSource {
    detail?: string;
    /** Where the oblique picture cuts the architecture; by default 3.5 m above the highest doorway. */
    sectionHeight?: number;
}

const finiteVector = (value: unknown, length = 3): value is number[] => Array.isArray(value) && value.length === length && value.every(Number.isFinite);
function isRoomPart(value: unknown): value is MapRoomPart {
    return (
        isRecord(value) &&
        typeof value.id === 'string' &&
        typeof value.assetId === 'string' &&
        finiteVector(value.position) &&
        finiteVector(value.rotation) &&
        finiteVector(value.scale) &&
        (value.geometryTransform === undefined || finiteVector(value.geometryTransform, 16))
    );
}
function isPreviewRoom(value: unknown): value is RoomPreviewRoom {
    return (
        isRecord(value) &&
        (value.id === undefined || typeof value.id === 'string') &&
        (value.name === undefined || typeof value.name === 'string') &&
        finiteVector(value.size) &&
        Array.isArray(value.items) &&
        value.items.every(isRoomPart) &&
        (value.portals === undefined || (Array.isArray(value.portals) && value.portals.every(isNativeRoomPortal))) &&
        (value.connectors === undefined || (Array.isArray(value.connectors) && value.connectors.every(isNativeRoomPortal)))
    );
}

/** Parse thumbnail metadata without loading three.js or the CSS-backed room viewer. */
export function parseRoomThumbnailSource(published: unknown): RoomThumbnailSource {
    assertForgeJson(published, 'room thumbnail detail');
    const value = expandRoomDetail(published);
    if (!isRecord(value) || !isPreviewRoom(value.room)) throw Error(englishErrorText('authoringMessages.englisherrors.thumbnailData'));
    return {room: value.room, ...(typeof value.name === 'string' ? {name: value.name} : {})};
}
