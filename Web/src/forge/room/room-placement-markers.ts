import {z} from 'zod';

/** Room-local Unity metres; yaw is degrees about +Y. Map decides which candidates to consume. */
export const roomPlacementCategories = [
    'terminal',
    'generator',
    'generator-cluster',
    'container',
    'container-secure',
    'container-cluster',
    'small-item',
    'big-item',
    'hsu',
    'hsu-cluster',
    'bulkhead-controller',
    'disinfection',
    'shuttlebox',
    'event'
] as const;
const functionCategories = roomPlacementCategories.filter((category): category is Exclude<typeof category, 'event'> => category !== 'event');
/** The expedition function (`ExpeditionFunction`) a marker composition offers for each placement category. */
export const roomPlacementFunctionIds: readonly (readonly [Exclude<(typeof roomPlacementCategories)[number], 'event'>, number])[] = [
    ['terminal', 7],
    ['generator', 6],
    ['generator-cluster', 19],
    ['container', 10],
    ['container-secure', 11],
    ['container-cluster', 13],
    ['small-item', 8],
    ['big-item', 12],
    ['hsu', 15],
    ['hsu-cluster', 16],
    ['bulkhead-controller', 2],
    ['disinfection', 3],
    ['shuttlebox', 21]
];
/** The "spawn point" preset is an event marker with this default key; same-named points are one group the game picks among. */
export const spawnPointDefaultName = 'spawn';
const single = z.number().refine(value => Number.isFinite(Math.fround(value)), 'Expected a finite game coordinate');
const token = z.string().regex(/^[A-Za-z0-9._-]{1,64}$/);
const pose = {id: token, area: token, position: z.tuple([single, single, single]), yaw: single};
/** The vanilla marker this point was taken from: its MarkerProducer class and marker datablock. The block name states its footprint
 *  (Tech_corpse_floor_400x400x35), so the game spawns what fits this spot. Without it the point takes the first donor marker that offers the
 *  category, whatever its size. */
const markerSource = z
    .object({producer: z.string().regex(/^(Mining|Service|Tech)\w*MarkerProducer$/), block: z.number().int().min(1).max(0xffffffff)})
    .strict();
export const roomPlacementMarkerSchema = z.union([
    z.object({...pose, category: z.enum(functionCategories), source: markerSource.optional()}).strict(),
    z
        .object({
            ...pose,
            category: z.literal('event'),
            key: z
                .string()
                .min(1)
                .max(256)
                .refine(value => value === value.trim() && !/[\x00-\x1f\x7f]/.test(value))
        })
        .strict()
]);
export type RoomPlacementMarker = z.infer<typeof roomPlacementMarkerSchema>;
export type RoomPlacementCategory = RoomPlacementMarker['category'];
const markersSchema = z
    .array(roomPlacementMarkerSchema)
    .max(65536)
    .refine(markers => new Set(markers.map(marker => marker.id)).size === markers.length, 'Duplicate placement point');

/** No migration, normalization or mutation of the input. Event names may intentionally address a group. */
export function readRoomPlacementMarkers(value: unknown): RoomPlacementMarker[] {
    return markersSchema.parse(value);
}
