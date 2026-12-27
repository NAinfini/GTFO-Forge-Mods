import {t as englishErrorText} from '../../shared/i18n/i18n.ts';
import {modelFamilies, familyId} from '../review-catalog.ts';
import {thumbnailFile} from '../thumbnail-path.ts';
import {assertForgeJson, isRecord, isFiniteNumber} from '../json.ts';
import type {NativeRoomTemplate} from './map-types.ts';
import {isNativeRoomPortal} from '../room/room-library-model.ts';
import {defineDataResource} from '../lib/data-resource.ts';

export interface MapModelSource {
    id: string;
    name: string;
    revision: string;
    level: string;
    available: boolean;
    group: string;
    category: string;
    actorId?: string;
    assetId?: string;
    familyId?: string;
    thumbnail?: string;
    modelUrl?: string;
    textures?: string[];
    previewLandmark?: boolean;
    triangles?: number;
    itemIds?: number[];
    dependency?: {modelId: string; hash: string; modId: string; modVersion: string; assetPath: string};
}
interface MapModelManifest {
    models: MapModelSource[];
}
const validateJson = (value: unknown, path: string): void => assertForgeJson(value, path);

function isStringArray(value: unknown): value is string[] {
    return Array.isArray(value) && value.every(item => typeof item === 'string');
}
function isMapModelSource(value: unknown): value is MapModelSource {
    const dependency = isRecord(value) ? value.dependency : undefined;
    return (
        isRecord(value) &&
        ['id', 'name', 'revision', 'level', 'group', 'category'].every(key => typeof value[key] === 'string') &&
        typeof value.available === 'boolean' &&
        ['actorId', 'assetId', 'familyId', 'thumbnail', 'modelUrl'].every(key => value[key] === undefined || typeof value[key] === 'string') &&
        (value.textures === undefined || isStringArray(value.textures)) &&
        (value.itemIds === undefined || (Array.isArray(value.itemIds) && value.itemIds.every(id => Number.isInteger(id) && Number(id) > 0))) &&
        (value.previewLandmark === undefined || typeof value.previewLandmark === 'boolean') &&
        (value.triangles === undefined || (isFiniteNumber(value.triangles) && value.triangles >= 0)) &&
        (dependency === undefined ||
            (isRecord(dependency) && ['modelId', 'hash', 'modId', 'modVersion', 'assetPath'].every(key => typeof dependency[key] === 'string')))
    );
}
/** Published model JSON enters the app through this one shape check. */
export function parseMapModelManifest(value: unknown, path = 'model manifest'): MapModelManifest {
    validateJson(value, path);
    if (!isRecord(value) || !Array.isArray(value.models)) throw Error(englishErrorText('authoringMessages.englisherrors.mapCatalog'));
    const models = value.models.filter(isMapModelSource);
    if (models.length !== value.models.length) throw Error(englishErrorText('authoringMessages.englisherrors.mapCatalog'));
    return {models};
}
export function parseMapModels(value: unknown, path = 'models'): MapModelSource[] {
    validateJson(value, path);
    if (!Array.isArray(value)) throw Error(englishErrorText('authoringMessages.englisherrors.mapCatalog'));
    const models = value.filter(isMapModelSource);
    if (models.length !== value.length) throw Error(englishErrorText('authoringMessages.englisherrors.mapCatalog'));
    return models;
}

// Geometry always uses Low. The image belongs to the gallery's representative
// variant, which may be a different level and is chosen by the thumbnail builder.
export function mapAssetCatalog<T extends MapModelSource>(models: T[], roomAssets: T[] = []) {
    const thumbnails = new Map(
        modelFamilies(models)
            .filter(f => f.available)
            .map(f => [f.id, thumbnailFile(f.model)])
    );
    return [
        ...new Map(
            [...models, ...roomAssets]
                .filter(m => m.level === 'low' && m.available)
                .map(m => {
                    const id = familyId(m);
                    return [id, {...m, familyId: id, thumbnail: m.thumbnail || thumbnails.get(id) || thumbnailFile(m)}] as const;
                })
        ).values()
    ];
}
const finiteNumberArray = (value: unknown): value is number[] => Array.isArray(value) && value.every(item => isFiniteNumber(item));
export type NativeRoomCatalogTemplate = NativeRoomTemplate & {
    geometryHash: string;
    detail: string;
    thumbnail?: string;
    room: NonNullable<NativeRoomTemplate['room']>;
};
interface NativeRoomCatalog {
    templates: NativeRoomCatalogTemplate[];
    subrooms: NativeRoomCatalogTemplate[];
    defaultEntryId: string;
}
function isNativeRoomTemplate(value: unknown, requireSourcePrefab: boolean): value is NativeRoomCatalogTemplate {
    if (
        !isRecord(value) ||
        typeof value.id !== 'string' ||
        !value.id ||
        typeof value.name !== 'string' ||
        typeof value.kind !== 'string' ||
        (requireSourcePrefab && (typeof value.sourcePrefab !== 'string' || !value.sourcePrefab)) ||
        (!requireSourcePrefab && value.sourcePrefab !== undefined && (typeof value.sourcePrefab !== 'string' || !value.sourcePrefab)) ||
        typeof value.geometryHash !== 'string' ||
        !value.geometryHash ||
        typeof value.detail !== 'string' ||
        !value.detail ||
        value.project !== undefined ||
        !isRecord(value.room) ||
        typeof value.room.id !== 'string' ||
        typeof value.room.name !== 'string' ||
        !finiteNumberArray(value.room.size) ||
        value.room.size.length < 3
    )
        return false;
    if (value.room.portals !== undefined && (!Array.isArray(value.room.portals) || !value.room.portals.every(isNativeRoomPortal))) return false;
    if (value.room.connectors !== undefined && (!Array.isArray(value.room.connectors) || !value.room.connectors.every(isNativeRoomPortal))) return false;
    if (value.areas !== undefined && (!Array.isArray(value.areas) || !value.areas.every(isRecord))) return false;
    if (value.sourceArea !== undefined && !isRecord(value.sourceArea)) return false;
    for (const key of ['libraryCategory', 'environment', 'familyId', 'complex', 'terrainGeometryHash', 'previewLayout', 'layoutPreview']) {
        if (value[key] !== undefined && typeof value[key] !== 'string') return false;
    }
    if (value.thumbnail !== undefined && typeof value.thumbnail !== 'string') return false;
    if (value.coverage !== undefined && !isRecord(value.coverage)) return false;
    if (value.portalSources !== undefined && (!isRecord(value.portalSources) || !Object.values(value.portalSources).every(isRecord))) return false;
    return true;
}

/** Generated room templates enter the editor through this one shape check. */
export function parseNativeRoomTemplates(value: unknown, path = 'native room catalog'): NativeRoomTemplate[] {
    validateJson(value, path);
    if (!isRecord(value) || !Array.isArray(value.templates)) throw Error(englishErrorText('authoringMessages.englisherrors.mapCatalog'));
    const templates = value.templates.filter(template => isNativeRoomTemplate(template, true));
    if (templates.length !== value.templates.length) throw Error(englishErrorText('authoringMessages.englisherrors.mapCatalog'));
    return templates;
}

/** The map editor consumes both complete native prefabs and their extracted area sections. */
export function parseNativeRoomCatalog(value: unknown, path = 'native room catalog'): NativeRoomCatalog {
    validateJson(value, path);
    if (!isRecord(value) || !Array.isArray(value.templates) || !Array.isArray(value.subrooms) || typeof value.defaultEntryId !== 'string')
        throw Error(englishErrorText('authoringMessages.englisherrors.mapCatalog'));
    const templates = value.templates.filter(template => isNativeRoomTemplate(template, true));
    const subrooms = value.subrooms.filter(template => isNativeRoomTemplate(template, false));
    if (templates.length !== value.templates.length) throw Error(englishErrorText('authoringMessages.englisherrors.mapCatalog'));
    if (subrooms.length !== value.subrooms.length) throw Error(englishErrorText('authoringMessages.englisherrors.mapCatalog'));
    const ids = [...templates, ...subrooms].map(template => template.id);
    if (new Set(ids).size !== ids.length) throw Error(englishErrorText('authoringMessages.englisherrors.mapCatalog'));
    if (!templates.some(template => template.id === value.defaultEntryId && template.kind === 'entry'))
        throw Error(englishErrorText('authoringMessages.englisherrors.mapCatalog'));
    return {templates, subrooms, defaultEntryId: value.defaultEntryId};
}

/** Each published catalogue has one typed view, parsed once per loader and shared by every editor, check and preview. */
export const nativeRoomCatalog = defineDataResource('data/maps/rooms.json', value => parseNativeRoomCatalog(value));
/** Measured by the room build on a room's render floor (`Tools/Models/map-room-facts.ts`), not the game's navigation mesh: `openness` is the share
 *  of the footprint's 1 m plan points with standing floor, `floors` the main heights people stand on (lowest first; each holds at least 8% of the
 *  standing points and lies 2.5 m or more from a bigger one), `stairPieces` the stair parts of the room. */
export interface RoomGeometry {
    openness: number;
    floors: number[];
    stairPieces: number;
}
/** One catalog room in `room-facts.json`: its measured geometry or why its floor could not be read, and its hand-written note
 *  (`catalog/authoring/room-notes.json`). A room with no row was not measured. */
export interface RoomFactRow {
    geometry?: RoomGeometry;
    unmeasured?: string;
    note?: string;
}
export const roomFactFormat = 'forge.room-facts';
export function parseRoomFactSheet(value: unknown): Map<string, RoomFactRow> {
    validateJson(value, 'room facts');
    if (!isRecord(value) || value.format !== roomFactFormat || !isRecord(value.rooms)) throw Error('Room facts: unknown format');
    const rows = new Map<string, RoomFactRow>();
    for (const [id, row] of Object.entries(value.rooms)) {
        if (!isRecord(row)) throw Error('Room facts: bad row ' + id);
        const geometry = row.geometry;
        if (
            geometry !== undefined &&
            (!isRecord(geometry) || typeof geometry.openness !== 'number' || !Array.isArray(geometry.floors) || typeof geometry.stairPieces !== 'number')
        )
            throw Error('Room facts: bad geometry ' + id);
        if ((row.unmeasured !== undefined && typeof row.unmeasured !== 'string') || (row.note !== undefined && typeof row.note !== 'string'))
            throw Error('Room facts: bad row ' + id);
        rows.set(id, row as RoomFactRow);
    }
    return rows;
}
/** Kept beside `rooms.json` so the catalog bytes (which native extractions pin by hash) do not change when the facts or notes do. */
export const roomFactSheet = defineDataResource('data/maps/room-facts.json', parseRoomFactSheet);
export const lowModelCatalog = defineDataResource('data/catalogs/low-models.json', value => parseMapModels(value, 'low model catalog'));
export const roomAssetCatalog = defineDataResource('data/maps/room-assets.json', value => parseMapModelManifest(value, 'room asset catalog'));
