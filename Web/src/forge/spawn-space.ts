import {z} from 'zod';

const text = z.string().trim().min(1).max(120);
const tags = z
    .array(text)
    .max(32)
    .refine(values => new Set(values).size === values.length, 'Duplicate tags');
const movement = z.enum(['ground', 'flying', 'climbing']);
const positive = z.number().finite().positive().max(1000);
export const spawnRequirementsSchema = z
    .strictObject({
        radius: positive,
        height: positive,
        movement,
        navProfile: text,
        requiredTags: tags,
        excludedTags: tags
    })
    .refine(value => value.height >= value.radius * 2, 'Capsule height is smaller than its diameter')
    .refine(value => !value.requiredTags.some(tag => value.excludedTags.includes(tag)), 'Conflicting spawn tags');
export type SpawnRequirements = z.infer<typeof spawnRequirementsSchema>;
