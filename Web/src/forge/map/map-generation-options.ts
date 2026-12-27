import {z} from 'zod';
import type {GenerationRotation} from './map-generation-plan.ts';

const int = z.number().int().min(-2147483648).max(2147483647);
const uint = z.number().int().min(0).max(4294967295);
const single = z.number().refine(value => Number.isFinite(Math.fround(value)));
const seed = z.union([
    z.object({mode: z.literal('native')}).strict(),
    z.object({mode: z.literal('fixed'), type: z.literal('int32'), value: int}).strict(),
    z.object({mode: z.literal('fixed'), type: z.literal('uint32'), value: uint}).strict()
]);
const yaw = z.number().finite().min(0).lt(360);
const rotation = z.discriminatedUnion('mode', [
    z.object({mode: z.literal('native')}).strict(),
    z.object({mode: z.literal('absolute'), yaw}).strict(),
    z.object({mode: z.literal('relative'), yaw, sourceRoomId: z.string().min(1)}).strict(),
    z.object({mode: z.literal('random'), candidates: z.array(yaw).min(1)}).strict()
]);
const sequence = z.object({cycle: z.boolean(), prefabs: z.array(z.string().min(1)).min(1)}).strict();
const roomSequenceAddress = z
    .object({
        prefab: z.string().min(1),
        sourcePrefab: z.string().min(1),
        areas: z.array(z.object({source: z.string().min(1), target: z.string().min(1)}).strict()).optional(),
        exits: z.array(z.object({source: z.string().min(1), target: z.string().min(1)}).strict()).optional()
    })
    .strict();
const roomSequence = sequence.extend({addresses: z.array(roomSequenceAddress).optional()}).strict();
export type MapGenerationRoomSequenceAddress = z.infer<typeof roomSequenceAddress>;
export const mapGenerationOptionsSchema = z
    .object({
        dimensions: z
            .record(
                z.string(),
                z
                    .object({
                        resourceSet: uint.optional(),
                        grid: z.object({size: int.positive()}).strict().optional(),
                        mode: z.enum(['native', 'static']).optional(),
                        enabled: z.boolean().optional(),
                        rootRoomId: z.string().optional()
                    })
                    .strict()
            )
            .optional(),
        zones: z
            .record(
                z.string(),
                z
                    .object({
                        areaCount: int.nonnegative().optional(),
                        expansionCount: int.nonnegative().optional(),
                        seeds: z.object({zone: seed.optional(), marker: seed.optional(), light: seed.optional()}).strict().optional(),
                        rooms: roomSequence.optional(),
                        connections: sequence.optional(),
                        heights: z
                            .object({cycle: z.boolean(), values: z.array(single).min(1)})
                            .strict()
                            .optional(),
                        source: z
                            .object({roomId: z.string().min(1), areaId: z.string().min(1), exitId: z.string().min(1)})
                            .strict()
                            .optional()
                    })
                    .strict()
            )
            .optional(),
        rooms: z
            .record(
                z.string(),
                z
                    .object({
                        rotation: rotation.optional(),
                        height: single.optional(),
                        areaOrder: z.array(z.string().min(1)).optional(),
                        areaSeeds: z.array(seed).optional(),
                        unpaired: z
                            .record(z.string(), z.object({treatment: z.enum(['cap', 'divider', 'open']), prefab: z.string().optional()}).strict())
                            .optional()
                    })
                    .strict()
            )
            .optional(),
        connections: z
            .record(
                z.string(),
                z
                    .object({
                        door: z.literal('native').optional(),
                        noDoorProbability: single.optional(),
                        heightFamily: z.enum(['same', 'single-drop', 'double-drop']).optional(),
                        directions: z
                            .object({
                                forward: z.string().optional(),
                                right: z.string().optional(),
                                backward: z.string().optional(),
                                left: z.string().optional()
                            })
                            .strict()
                            .optional()
                    })
                    .strict()
            )
            .optional()
    })
    .strict();
export type MapGenerationOptions = z.infer<typeof mapGenerationOptionsSchema>;
export type MapGenerationRoomOptions = NonNullable<MapGenerationOptions['rooms']>[string];
export type MapGenerationZoneOptions = NonNullable<MapGenerationOptions['zones']>[string];
export type MapGenerationDimensionOptions = NonNullable<MapGenerationOptions['dimensions']>[string];
export type MapGenerationConnectionOptions = NonNullable<MapGenerationOptions['connections']>[string];
type MapGenerationRotation = NonNullable<MapGenerationRoomOptions['rotation']>;
export const generationDimensionKey = (id: string | null) => id ?? 'main';
export function generationRotation(option: MapGenerationRotation | undefined, roomIndex: (id: string) => number): GenerationRotation {
    if (option?.mode === 'relative') return {mode: 'relative', yaw: option.yaw, sourceRoom: roomIndex(option.sourceRoomId)};
    return option ?? {mode: 'native'};
}
