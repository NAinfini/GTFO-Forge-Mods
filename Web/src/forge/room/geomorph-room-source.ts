import {z} from 'zod';
import {resourceRightsSchema} from '../resource-rights.ts';

/** What a converted room keeps from the source package besides its parts: identity and the game's own functional components,
 *  room-local Unity metres. The game route for these is decided separately (Y14 U-MAP-MOD); nothing here is exported. */
const vector = z.tuple([z.number(), z.number(), z.number()]);
const sourcePose = {path: z.string().max(2048), position: vector, rotation: vector};
export const geomorphRoomSourceSchema = z
    .object({
        kind: z.literal('geomorph-pack'),
        package: z.object({name: z.string().min(1).max(128), version: z.string().min(1).max(64), sha256: z.string().regex(/^[a-f0-9]{64}$/)}).strict(),
        prefab: z.string().min(1).max(512),
        /** The rights the uploader stated for the package; a room without them cannot be published. */
        rights: resourceRightsSchema.optional(),
        areas: z.array(z.object(sourcePose).strict()).max(256),
        plugs: z.array(z.object({...sourcePose, forward: vector}).strict()).max(256),
        ladders: z.array(z.object({...sourcePose, width: z.number(), enemyOnly: z.boolean(), top: vector.nullable()}).strict()).max(1024),
        lights: z
            .array(
                z
                    .object({
                        ...sourcePose,
                        kind: z.enum(['spot', 'directional', 'point', 'area']),
                        script: z.string().max(64).nullable(),
                        color: vector,
                        intensity: z.number(),
                        range: z.number(),
                        spotAngle: z.number()
                    })
                    .strict()
            )
            .max(16384),
        devices: z.array(z.object({...sourcePose, kind: z.enum(['terminal', 'reactor', 'hsu']), script: z.string().max(128)}).strict()).max(1024),
        culling: z.array(z.object({...sourcePose, script: z.string().max(128)}).strict()).max(16384)
    })
    .strict();
export type GeomorphRoomSource = z.infer<typeof geomorphRoomSourceSchema>;
export const readGeomorphRoomSource = (value: unknown): GeomorphRoomSource => geomorphRoomSourceSchema.parse(value);
