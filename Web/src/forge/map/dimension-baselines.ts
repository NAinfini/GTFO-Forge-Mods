import {formatVersion} from '../forge-version.ts';
import {z} from 'zod';

const text = z
    .string()
    .min(1)
    .refine(value => value.trim().length > 0, 'Value cannot be blank');
const dimensionIndex = z.int().nonnegative();
const rundown = z.strictObject({
    persistentId: z.int().positive(),
    tier: z.string().regex(/^[A-E]$/),
    ordinal: z.int().nonnegative()
});
const dimension = z.strictObject({
    dimensionIndex,
    instance: z.int().nonnegative(),
    groundY: z.number().finite(),
    nativePath: text,
    source: z.literal('Dimension.GroundY')
});
const missing = z.strictObject({dimensionIndex, reason: z.string().trim().min(1)});

export const dimensionBaselineIdentity = z.strictObject({
    gameRevision: z.int().positive(),
    gameBuild: text,
    level: text,
    generationId: text
});
export type DimensionBaselineIdentity = z.infer<typeof dimensionBaselineIdentity>;

/** One game-side readback, tied to the generated level whose terrain was published. */
export const dimensionBaselineExport = z
    .strictObject({
        schema: z.literal('forge.dimension-baseline.v1'),
        schemaVersion: z.literal(formatVersion),
        gameRevision: z.int().positive(),
        gameBuild: text,
        sessionId: text,
        generationId: text,
        capturedAtUtc: z.string().datetime({offset: true}),
        rundown,
        level: text,
        dimensions: z.array(dimension),
        missing: z.array(missing)
    })
    .superRefine((capture, ctx) => {
        if (capture.dimensions.length + capture.missing.length === 0)
            ctx.addIssue({code: 'custom', path: ['dimensions'], message: 'Dimension baseline capture is empty'});
        const present = new Set<string>(),
            presentIndices = new Set<number>();
        capture.dimensions.forEach((row, index) => {
            const key = row.dimensionIndex + ':' + row.instance;
            if (present.has(key)) ctx.addIssue({code: 'custom', path: ['dimensions', index], message: 'Duplicate dimension instance'});
            present.add(key);
            presentIndices.add(row.dimensionIndex);
        });
        const absent = new Set<number>();
        capture.missing.forEach((row, index) => {
            if (absent.has(row.dimensionIndex)) ctx.addIssue({code: 'custom', path: ['missing', index], message: 'Duplicate missing dimension'});
            if (presentIndices.has(row.dimensionIndex))
                ctx.addIssue({code: 'custom', path: ['missing', index], message: 'Dimension cannot be both captured and missing'});
            absent.add(row.dimensionIndex);
        });
    });

export const dimensionBaselineLibrary = z
    .strictObject({
        schema: z.literal('forge.dimension-baseline-library'),
        schemaVersion: z.literal(formatVersion),
        captures: z.array(dimensionBaselineExport)
    })
    .superRefine((library, ctx) => {
        const seen = new Set<string>();
        library.captures.forEach((capture, index) => {
            const key = `${capture.gameRevision}\0${capture.level}\0${capture.generationId}`;
            if (seen.has(key)) ctx.addIssue({code: 'custom', path: ['captures', index], message: 'Duplicate dimension baseline capture'});
            seen.add(key);
        });
    });
export type DimensionBaselineLibrary = z.infer<typeof dimensionBaselineLibrary>;

export type DimensionBaselineResolution =
    | {status: 'ready'; groundY: number; identity: DimensionBaselineIdentity; sessionId: string; instance: number}
    | {status: 'missing' | 'stale-generation' | 'ambiguous-instances'; groundY: null};

/** Resolve only an exact game build and published generation. A dimension never inherits another zero point. */
export function resolveDimensionBaseline(
    library: DimensionBaselineLibrary,
    identity: DimensionBaselineIdentity & {dimensionIndex: number}
): DimensionBaselineResolution {
    const {dimensionIndex: requested, ...source} = identity;
    if (!dimensionBaselineIdentity.safeParse(source).success || !dimensionIndex.safeParse(requested).success) return {status: 'missing', groundY: null};
    const level = library.captures.filter(capture => capture.level === identity.level);
    const captures = level.filter(
        row => row.gameRevision === identity.gameRevision && row.gameBuild === identity.gameBuild && row.generationId === identity.generationId
    );
    if (captures.length === 0) return {status: level.length ? 'stale-generation' : 'missing', groundY: null};
    if (captures.length !== 1) return {status: 'ambiguous-instances', groundY: null};
    const capture = captures[0]!;
    const matches = capture.dimensions.filter(row => row.dimensionIndex === identity.dimensionIndex);
    if (matches.length > 1) return {status: 'ambiguous-instances', groundY: null};
    if (matches.length === 0) return {status: 'missing', groundY: null};
    return {status: 'ready', groundY: matches[0]!.groundY, identity: source, sessionId: capture.sessionId, instance: matches[0]!.instance};
}
