import {z} from 'zod';
import {defineDataResource} from '../lib/data-resource.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {roomPlacementCategories, type RoomPlacementCategory} from './room-placement-markers.ts';
import type {RoomPlacementMarker} from './room-placement-markers.ts';

const room = z
    .object({
        prefab: z.string().regex(/^Assets\/AssetPrefabs\/Complex\/.+\/Geomorphs\/.+\.prefab$/),
        name: z.string().trim().min(1).max(256),
        categories: z.array(z.enum(roomPlacementCategories)).refine(rows => new Set(rows).size === rows.length)
    })
    .strict();
const catalogSchema = z
    .object({
        schemaVersion: z.literal('2.0.0'),
        gameRevision: z.number().int().positive(),
        /** Every vanilla room and the placement categories its own markers offer (what the game can put in that room). */
        rooms: z.array(room).refine(rows => rows.every((row, index) => !index || rows[index - 1]!.prefab < row.prefab)),
        /** For each category, the marker producer class and marker datablock a point of that category is built from. */
        sources: z.partialRecord(
            z.enum(roomPlacementCategories),
            z.object({producer: z.string().regex(/^(Mining|Service|Tech)\w*MarkerProducer$/), block: z.number().int().min(1).max(0xffffffff)}).strict()
        )
    })
    .strict();
export type RoomMarkerPrototypeCatalog = z.infer<typeof catalogSchema>;
export const readRoomMarkerPrototypeCatalog = (value: unknown): RoomMarkerPrototypeCatalog => catalogSchema.parse(value);
const prototypes = defineDataResource('data/catalogs/room-components-objectives.json', value => {
    const catalog = readRoomMarkerPrototypeCatalog((value as {markerPrototypes?: unknown})?.markerPrototypes);
    return {rooms: new Map(catalog.rooms.map(row => [row.prefab, row])), sources: catalog.sources};
});
/** The editor checks placement points while the author works, so it loads the catalog up front. */
export const loadRoomMarkerPrototypes = async () => (await prototypes.load()).rooms;

export class RoomMarkerPrototypeError extends Error {
    readonly code = 'room-marker-prototype-missing';
    constructor(
        readonly room: string,
        readonly category: RoomPlacementCategory
    ) {
        super(t('roomEditorPage.markerPrototypeMissing', {room, label: t('roomEditorPage.markerLabel.' + category)}));
        this.name = 'RoomMarkerPrototypeError';
    }
}

/** What ForgeMap builds a placement point from. A point the author took from a vanilla room keeps that marker's class and datablock;
 *  any other takes its category's entry in the catalog. ForgeMap adds that producer class to the point with that datablock id: nothing is
 *  cloned from a vanilla room. An event point is a plain world event object and has none. A category the catalog lacks throws: the game
 *  has no marker for it. Reads the catalog synchronously: the editor and the export inputs load it first. */
export function roomMarkerSource(marker: RoomPlacementMarker, roomName: string): {producer: string; block: number} | undefined {
    if (marker.category === 'event') return undefined;
    const source = marker.source ?? prototypes.get().sources[marker.category];
    if (!source) throw new RoomMarkerPrototypeError(roomName, marker.category);
    return source;
}
