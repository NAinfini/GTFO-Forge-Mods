import {z} from 'zod';

const text = z.string().min(1);
/** Provenance gaps are retained independently of the geometry the camera can draw. */
export const guideSourceCoverage = z
    .strictObject({
        status: z.enum(['complete', 'partial']),
        missing: z.array(
            z.strictObject({
                generationId: text,
                kind: text,
                subjectId: text.nullable(),
                field: text.nullable(),
                source: text.nullable(),
                reason: text
            })
        )
    })
    .refine(value => (value.status === 'complete') === (value.missing.length === 0), '来源覆盖状态与缺口不一致');

export function guideCoverageAffectsDrawing(kind: string) {
    return ['terrain-footprint', 'terrain-template', 'terrain-path', 'ground'].includes(kind);
}
