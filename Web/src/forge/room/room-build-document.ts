import {z} from 'zod';
import {blankRoomInteriorDoorKinds, blankRoomSource, prefabRootNode} from './blank-room-design.ts';
import type {BlankRoomRecipe} from './blank-room-recipe.ts';
import {readRoomPlacementMarkers, roomPlacementMarkerSchema} from './room-placement-markers.ts';
import {requireResource} from '../resource-schema.ts';
import {isRelative} from '../lib/posix-path.ts';
import {maxCollisionMeshBase64, maxRoomCollisionMeshes, maxRoomColliders, roomColliderLayers} from './room-colliders.ts';
import {validateModelPartAppearance} from '../composed-model.ts';
/** Format ceiling of one area's walkable 4 m cells (the game reader's limit). */
const maxRoomWalkableCells = 73984;

export const roomBuildSchemaVersion = '1.0.0' as const;
const single = z.number().refine(value => Number.isFinite(Math.fround(value)));
const vector = z.tuple([single, single, single]);
const text = z
    .string()
    .min(1)
    .max(256)
    .refine(value => value === value.trim() && !/[\x00-\x1f\x7f]/.test(value));
const token = text.regex(/^[A-Za-z0-9._-]+$/),
    areaId = token.max(64),
    revision = z.string().regex(/^[a-f0-9]{64}$/);
/** A part's vanilla object path, kept exact (some vanilla object names end in a space); deep baked marker trees reach several hundred characters. */
const node = z
    .string()
    .min(1)
    .max(1024)
    .refine(value => value === prefabRootNode || (value.trim().length > 0 && !/[\x00-\x1f\x7f]/.test(value) && isRelative(value)));
const hierarchy = text.refine(isRelative);
const prefab = hierarchy.refine(value => value.startsWith('Assets/') && value.endsWith('.prefab'));
const uint = z.number().int().min(1).max(0xffffffff),
    size = z.enum(['4x4', '8x4']);
const link = {id: areaId, position: vector, rotation: vector, from: areaId, to: areaId};
const base64 = z
    .string()
    .min(4)
    .max(maxCollisionMeshBase64)
    .regex(/^[A-Za-z0-9+/]*={0,2}$/)
    .refine(value => value.length % 4 === 0);
const meshDonor = z
    .object({prefab, spawner: z.string().min(1).max(1024).optional(), node: z.string().regex(/^(\d{1,5}(\/\d{1,5}){0,63})?$/), loadedWith: prefab})
    .strict();
const collisionMesh = z.discriminatedUnion('source', [
    z
        .object({
            id: token.max(64),
            source: z.literal('game'),
            key: z.string().min(1).max(128),
            name: z.string().min(1).max(256),
            vertices: z.number().int().positive(),
            donor: meshDonor
        })
        .strict(),
    z.object({id: token.max(64), source: z.literal('package'), positions: base64, indices: base64}).strict()
]);
const pose = {
    id: token.max(64),
    layer: z.enum(roomColliderLayers),
    area: areaId,
    position: vector,
    rotation: vector,
    scale: vector.refine(value => value.every(n => n !== 0))
};
const collider = z.discriminatedUnion('shape', [
    z.object({...pose, shape: z.literal('box')}).strict(),
    z.object({...pose, shape: z.literal('mesh'), mesh: token.max(64)}).strict(),
    z.object({...pose, shape: z.literal('sphere'), center: vector, radius: single.refine(value => value > 0)}).strict(),
    z
        .object({
            ...pose,
            shape: z.literal('capsule'),
            center: vector,
            radius: single.refine(value => value > 0),
            height: single.refine(value => value >= 0),
            direction: z.union([z.literal(0), z.literal(1), z.literal(2)])
        })
        .strict()
]);
const locator = z
    .object({
        kind: z.literal('authored-geomorph-in-zone'),
        instanceId: text,
        zoneAuthorId: text,
        dimension: z.number().int().nonnegative(),
        layer: z.number().int().min(0).max(2),
        localIndex: z.number().int().nonnegative(),
        room: z.object({id: text, revision}).strict(),
        sourcePrefab: prefab
    })
    .strict();
const recipeSchema = z
    .object({
        schemaVersion: z.literal(roomBuildSchemaVersion),
        id: token,
        revision,
        template: z.literal(blankRoomSource),
        name: text.optional(),
        resourceSetIds: z.array(uint).min(1).max(1024),
        hosts: z
            .array(z.object({level: text, room: locator}).strict())
            .min(1)
            .max(1024)
            .optional(),
        design: z
            .object({
                function: z.enum(['start', 'dimension']).optional(),
                parts: z
                    .array(
                        z
                            .object({
                                id: token,
                                prefab,
                                node,
                                area: areaId,
                                position: vector,
                                rotation: vector,
                                scale: vector.refine(value => value.every(n => n !== 0)),
                                parent: token.optional(),
                                appearance: z.unknown().optional()
                            })
                            .strict()
                    )
                    .min(1)
                    .max(65536),
                airWalls: z
                    .array(
                        z
                            .object({
                                id: token,
                                mode: z.enum(['all', 'players']),
                                area: areaId,
                                position: vector,
                                rotation: vector,
                                scale: vector.refine(value => value.every(n => n !== 0))
                            })
                            .strict()
                    )
                    .max(65536)
                    .optional(),
                colliders: z.array(collider).max(maxRoomColliders).optional(),
                collisionMeshes: z.array(collisionMesh).max(maxRoomCollisionMeshes).optional(),
                areas: z
                    .array(z.object({id: areaId, cells: z.array(vector).min(1).max(maxRoomWalkableCells), graphSource: vector}).strict())
                    .min(1)
                    .max(256),
                markers: z.array(roomPlacementMarkerSchema).max(65536),
                exits: z.array(
                    z
                        .object({
                            id: areaId,
                            position: vector,
                            yaw: single,
                            pitch: single.optional(),
                            roll: single.optional(),
                            size,
                            area: areaId,
                            subComplex: z.number().int().min(0).max(12).optional(),
                            seal: text.optional()
                        })
                        .strict()
                ), // a room reached only by teleport has no doorway (ForgeMap BlankRoomRecipe reads any count)
                jumpLinks: z
                    .array(z.object({id: areaId, start: vector, end: vector, bidirectional: z.boolean(), area: z.number().int().min(0).max(31)}).strict())
                    .max(65536)
                    .optional(),
                ladders: z
                    .array(
                        z
                            .object({
                                id: areaId,
                                position: vector,
                                rotation: vector,
                                width: single.refine(value => value >= 0),
                                enemyOnly: z.boolean(),
                                top: vector.optional(),
                                area: areaId
                            })
                            .strict()
                    )
                    .max(65536)
                    .optional(),
                interiorDoors: z.array(z.object({...link, size, kind: z.enum(blankRoomInteriorDoorKinds).optional()}).strict()).optional()
            })
            .strict()
    })
    .strict();
const documentSchema = z.object({schemaVersion: z.literal(roomBuildSchemaVersion), recipes: z.array(recipeSchema).min(1).max(1024)}).strict();
export type RoomBuildRecipe = BlankRoomRecipe;
/** `room-build.forge`: per room the hash of its room file (`forge/resources/<sha256>.room.forge`, the recipe without the two package
 *  fields) plus this package's resource-set numbers and level hosts. */
const referencesSchema = z
    .object({
        schemaVersion: z.literal(roomBuildSchemaVersion),
        rooms: z
            .array(z.object({sha256: revision, resourceSetIds: recipeSchema.shape.resourceSetIds, hosts: recipeSchema.shape.hosts}).strict())
            .min(1)
            .max(1024)
    })
    .strict();
export type RoomBuildReferences = z.infer<typeof referencesSchema>;
export const roomFileExtension = '.room.forge';
/** A room definition's models (its furnishing) are a file of their own, `forge/resources/<sha256>.furnishing.forge`, referenced
 *  from `room-furnishings.forge` (map-placed-model.ts `collectRoomFurnishingFiles`). */
export const furnishingFileExtension = '.furnishing.forge';
export function readRoomBuildReferences(textValue: string): RoomBuildReferences {
    const document = referencesSchema.parse(JSON.parse(textValue));
    requireResource(new Set(document.rooms.map(row => row.sha256)).size === document.rooms.length, 'Duplicate room file');
    return document;
}
interface RoomBuildDocument {
    schemaVersion: typeof roomBuildSchemaVersion;
    recipes: RoomBuildRecipe[];
}

/** The package reader never upgrades an old document or rewrites its input bytes. Native spatial admission remains in ForgeMap. */
export function readRoomBuildDocument(textValue: string): RoomBuildDocument {
    const document = documentSchema.parse(JSON.parse(textValue)) as RoomBuildDocument;
    const resources = new Set<string>(),
        hosts = new Set<string>();
    const unique = (values: readonly unknown[]) => new Set(values).size === values.length;
    for (const recipe of document.recipes) {
        const resource = recipe.id + '/' + recipe.revision;
        requireResource(!resources.has(resource), 'Duplicate room recipe');
        resources.add(resource);
        requireResource(unique(recipe.resourceSetIds), 'Duplicate room resource set');
        const design = recipe.design,
            areas = new Set(design.areas.map(area => area.id));
        requireResource(
            areas.size === design.areas.length && unique([...design.parts, ...(design.airWalls ?? []), ...(design.colliders ?? [])].map(part => part.id)),
            'Duplicate room area or part'
        );
        const meshes = new Set((design.collisionMeshes ?? []).map(mesh => mesh.id));
        requireResource(
            meshes.size === (design.collisionMeshes?.length ?? 0) && (design.colliders ?? []).every(row => row.shape !== 'mesh' || meshes.has(row.mesh!)),
            'Room collider mesh does not exist'
        );
        // A part's look follows the one surface-look rule every work shares (composed-model.ts), as the game reads it.
        for (const part of design.parts) if (Object.hasOwn(part, 'appearance')) validateModelPartAppearance(part.appearance);
        const hangs = new Map(design.parts.map(part => [part.id, part.parent]));
        for (const [id, parent] of hangs) {
            requireResource(parent === undefined || hangs.has(parent), 'Room part hangs on a part the room does not have');
            for (let at = parent, steps = 0; at !== undefined; at = hangs.get(at), steps++)
                requireResource(at !== id && steps <= hangs.size, 'Room parts hang on each other in a ring');
        }
        readRoomPlacementMarkers(design.markers);
        requireResource(
            [...design.parts, ...(design.airWalls ?? []), ...(design.colliders ?? []), ...design.markers, ...design.exits, ...(design.ladders ?? [])].every(
                row => areas.has(row.area)
            ),
            'Room placement area does not exist'
        );
        const links = design.interiorDoors ?? [];
        requireResource(
            links.every(row => areas.has(row.from) && areas.has(row.to) && row.from !== row.to),
            'Room link area does not exist'
        );
        // One id space for every link and ladder, as ForgeMap's recipe reader keeps it.
        requireResource(
            unique([...design.exits, ...links, ...(design.jumpLinks ?? []), ...(design.ladders ?? [])].map(row => row.id)),
            'Duplicate room doorway'
        );
        for (const host of recipe.hosts ?? []) {
            // One start per level, one root per dimension of a level (ForgeMap RoomBuildRecipe.FunctionalKey).
            const key = host.level + '/' + design.function + (design.function === 'dimension' ? '/' + host.room.dimension : '');
            requireResource(
                design.function !== undefined &&
                    !hosts.has(key) &&
                    host.room.room.id === 'forge.room:' + recipe.id &&
                    host.room.room.revision === recipe.revision &&
                    host.room.sourcePrefab === `Assets/Forge/Rooms/${recipe.id}/${recipe.revision}.prefab` &&
                    (design.function === 'start') === (host.room.dimension === 0) &&
                    host.room.layer === 0 &&
                    host.room.localIndex === 0,
                'Room host identity differs from its recipe'
            );
            hosts.add(key);
        }
    }
    return document;
}
