import {z} from 'zod';

/** The fields of `mapGenerationOptionsSchema` as command parameters, so the model sees each field instead of free JSON. One object carries the
 *  fields of all four scopes (rooms, zones, dimensions, connections); each field says which scope takes it. The schema itself still
 *  validates the whole result when the command runs. */
const seedOf = (optional: boolean) => {
    const seed = z
        .strictObject({
            mode: z.enum(['native', 'fixed']).describe('native = the game chooses'),
            type: z.enum(['int32', 'uint32']).describe('Number type of a fixed seed').optional(),
            value: z.number().describe('Fixed seed value (int32: -2147483648 to 2147483647; uint32: 0 to 4294967295)').optional()
        })
        .describe('A random seed: {mode:"native"} lets the game choose; {mode:"fixed",type:"int32"|"uint32",value} pins it');
    return optional ? seed.optional() : seed;
};
const seed = seedOf(true);
const sequence = (what: string) =>
    z
        .strictObject({
            cycle: z.boolean().describe('true = start over from the first prefab when the list runs out'),
            prefabs: z.array(z.string().describe('Prefab path')).min(1).describe('Prefab paths in order')
        })
        .describe(what)
        .optional();
const pair = z
    .strictObject({source: z.string().describe('Id in the source'), target: z.string().describe('Id in the replacement')})
    .describe('A source and its target');

export const generationOptionsParam = z
    .strictObject({
        resourceSet: z.number().int().min(0).describe('Dimension: the ComplexResourceSet block id the dimension is built from').optional(),
        grid: z
            .strictObject({size: z.number().int().min(1).describe('Grid size in cells')})
            .describe('Dimension: the generation grid')
            .optional(),
        mode: z.enum(['native', 'static']).describe('Dimension: native generation or a static room layout').optional(),
        enabled: z.boolean().describe('Dimension: false leaves the dimension out').optional(),
        rootRoomId: z.string().describe('Dimension: the room the dimension starts from').optional(),
        areaCount: z.number().int().min(0).describe('Zone: number of areas the generator builds').optional(),
        expansionCount: z.number().int().min(0).describe('Zone: number of expansions').optional(),
        seeds: z.strictObject({zone: seed, marker: seed, light: seed}).describe('Zone: seeds for layout, objects and lights').optional(),
        rooms: z
            .strictObject({
                cycle: z.boolean().describe('true = start over when the list runs out'),
                prefabs: z.array(z.string().describe('Prefab path')).min(1).describe('Prefab paths in order'),
                addresses: z
                    .array(
                        z
                            .strictObject({
                                prefab: z.string().describe('Replacement prefab path'),
                                sourcePrefab: z.string().describe('Original prefab path'),
                                areas: z.array(pair).describe('Area mapping').optional(),
                                exits: z.array(pair).describe('Exit mapping').optional()
                            })
                            .describe('One prefab replacement')
                    )
                    .describe('How the areas and exits of a prefab map onto its replacement')
                    .optional()
            })
            .describe('Zone: the room prefabs to use, in order')
            .optional(),
        connections: sequence('Zone: the connection prefabs to use, in order'),
        heights: z
            .strictObject({
                cycle: z.boolean().describe('true = start over when the list runs out'),
                values: z.array(z.number().describe('Height in metres')).min(1).describe('Heights in order')
            })
            .describe('Zone: floor heights in metres, in order')
            .optional(),
        source: z
            .strictObject({
                roomId: z.string().describe('Room id'),
                areaId: z.string().describe('Area id in that room'),
                exitId: z.string().describe('Exit id in that area')
            })
            .describe('Zone: where the zone grows from')
            .optional(),
        rotation: z
            .strictObject({
                mode: z.enum(['native', 'absolute', 'relative', 'random']).describe('Kind of rotation'),
                yaw: z.number().min(0).describe('Degrees from 0 up to 360 (absolute, relative)').optional(),
                sourceRoomId: z.string().describe('Room it is relative to (relative)').optional(),
                candidates: z.array(z.number().describe('Degrees')).describe('Yaws to choose from (random)').optional()
            })
            .describe('Room: how it is turned. native; absolute (yaw); relative to another room (yaw, sourceRoomId); random (candidates)')
            .optional(),
        height: z.number().describe('Room: height in metres').optional(),
        areaOrder: z.array(z.string().describe('Area id')).describe('Room: the order its areas are used').optional(),
        areaSeeds: z.array(seedOf(false)).describe('Room: one seed per area').optional(),
        unpaired: z
            .record(
                z.string(),
                z
                    .strictObject({
                        treatment: z.enum(['cap', 'divider', 'open']).describe('cap or divider closes it; open leaves it open'),
                        prefab: z.string().describe('Prefab used for the cap or divider').optional()
                    })
                    .describe('Treatment of one exit')
            )
            .describe('Room: what an unused exit gets, by exit id')
            .optional(),
        door: z.enum(['native']).describe('Connection: native keeps the game door').optional(),
        noDoorProbability: z.number().describe('Connection: chance of no door, 0 to 1').optional(),
        heightFamily: z.enum(['same', 'single-drop', 'double-drop']).describe('Connection: how much the floor drops across it').optional(),
        directions: z
            .strictObject({
                forward: z.string().describe('Prefab path').optional(),
                right: z.string().describe('Prefab path').optional(),
                backward: z.string().describe('Prefab path').optional(),
                left: z.string().describe('Prefab path').optional()
            })
            .describe('Connection: the prefab for each direction')
            .optional()
    })
    .describe('Options for that target; omitted or empty = native generation. Each field names the scope that takes it')
    .optional();
