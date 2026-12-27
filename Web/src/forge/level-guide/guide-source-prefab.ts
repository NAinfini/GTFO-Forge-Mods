/** Selected native prefab evidence, never a guess from height, clone name or a candidate list. */
import {z} from 'zod';

const text = z.string().min(1);
const lineage = {
    relation: z.enum(['direct', 'descendant']).nullable().optional(),
    rootId: text.nullable().optional(),
    relativePath: z.string().nullable().optional()
};
export const guideSourcePrefab = z
    .discriminatedUnion('status', [
        z.strictObject({status: z.literal('observed'), prefab: text, source: text, reason: z.null(), ...lineage}),
        z.strictObject({status: z.literal('unknown'), prefab: z.null(), source: text.nullable(), reason: text, ...lineage})
    ])
    .superRefine((value, ctx) => {
        const fields = [value.relation, value.rootId, value.relativePath];
        if (fields.every(field => field === undefined) || fields.every(field => field === null)) return;
        if (
            value.rootId == null ||
            (value.relation === 'direct' && value.relativePath !== '') ||
            (value.relation === 'descendant' && !value.relativePath?.length) ||
            value.relation == null
        )
            ctx.addIssue({code: 'custom', path: ['rootId'], message: '实例到原版装配根的直接关系必须完整且明确'});
    });
export type GuideSourcePrefab = z.infer<typeof guideSourcePrefab>;
const unknownGuideSourcePrefab = (): GuideSourcePrefab => ({
    status: 'unknown',
    prefab: null,
    source: null,
    reason: 'source-prefab-unrecorded',
    relation: null,
    rootId: null,
    relativePath: null
});
export const normalizeGuideSourcePrefab = (value: GuideSourcePrefab | undefined): GuideSourcePrefab =>
    value ? {...value, relation: value.relation ?? null, rootId: value.rootId ?? null, relativePath: value.relativePath ?? null} : unknownGuideSourcePrefab();

/** This is one generation's object inventory, not a cross-generation fixed-position claim. */
export const guideSourceInstances = z
    .strictObject({
        gameRevision: z.int().positive(),
        gameBuild: text,
        generationId: text,
        sourceSha256: z.string().regex(/^[a-f0-9]{64}$/),
        seed: z.int().nonnegative(),
        capturedAtUtc: z.string().datetime({offset: true}),
        objects: z.array(
            z.strictObject({
                id: text,
                kind: text,
                zoneId: z
                    .string()
                    .regex(/^zone\/(?:\d+\/[0-2]\/\d+|22\/[0-2]\/\d+\/arena\/\d+)\/zone$/)
                    .nullable(),
                position: z.tuple([z.number(), z.number(), z.number()]),
                rotation: z.tuple([z.number(), z.number(), z.number(), z.number()]),
                scale: z.tuple([z.number(), z.number(), z.number()]),
                prefab: z.string().optional(),
                sourcePrefab: guideSourcePrefab
            })
        )
    })
    .superRefine((value, ctx) => {
        const seen = new Set<string>();
        value.objects.forEach((row, index) => {
            if (seen.has(row.id)) ctx.addIssue({code: 'custom', path: ['objects', index, 'id'], message: '本代来源实例编号重复'});
            seen.add(row.id);
        });
    });
