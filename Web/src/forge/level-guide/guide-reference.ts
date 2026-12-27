import {z} from 'zod';
import {guideLayers, guideText} from './guide-source.ts';

/** Reference chapters share the guide route but do not add fake mechanics entries. */
export const guideReferences = ['achievements', 'logs', 'combat'] as const;
export const guideAchievementCategories = ['progression', 'challenge', 'collection', 'hidden'] as const;
const id = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const expedition = z.string().regex(/^R[1-8][A-E](?:\d+|X)$/);
const sourceIds = z.array(z.string().min(1)).min(1);
const requiredText = z.string().trim().min(1);
const nativeEvidence = z.strictObject({
    block: z.enum(['LevelLayout', 'Dimension', 'Rundown', 'WardenObjective']),
    id: z.int().nonnegative(),
    field: requiredText
});
const settlementTimings = ['successful-expedition', 'failed-expedition', 'log-read', 'unknown'] as const;
const achievementReview = z.strictObject({
    basis: z.enum(['official-description', 'documented-hidden-condition', 'unknown']),
    sourceIds,
    note: guideText
});
const achievementSettlement = z.strictObject({timing: z.enum(settlementTimings), sourceIds: z.array(requiredText), note: guideText});
const logSurvey = z.strictObject({
    expedition,
    status: z.enum(['logs-found', 'confirmed-none', 'incomplete']),
    sourceIds: z.array(requiredText),
    note: guideText
});
const logPlacement = z.strictObject({
    zoneSelection: z.enum(['fixed', 'random', 'unknown']),
    terminalPlacement: z.enum(['generated-in-zone', 'geomorph-anchor', 'unknown']),
    evidence: z.array(nativeEvidence).min(1)
});
const logAccess = z.strictObject({
    status: z.enum(['verified', 'partial', 'unknown']),
    requirements: z.array(
        z.strictObject({kind: z.enum(['mission-layer', 'dimension', 'password']), text: guideText, evidence: z.array(nativeEvidence).min(1)})
    ),
    note: guideText.nullable()
});
const logCounting = z.strictObject({scope: z.enum(['current-team', 'unknown']), sourceIds, note: guideText});
const logPosition = {
    dimension: z.int().nonnegative(),
    layer: z.enum(guideLayers),
    zoneAddresses: z.array(z.string().regex(/^zone\/\d+\/[012]\/\d+\/zone$/)).min(1),
    placement: logPlacement,
    access: logAccess
};

const publicGuideAchievement = z.strictObject({
    id,
    name: requiredText,
    category: z.enum(guideAchievementCategories),
    condition: guideText,
    expeditions: z.array(z.string()),
    reason: guideText,
    steps: z.array(guideText),
    pitfalls: z.array(guideText),
    requiresSuccessfulExtraction: z.boolean().nullable(),
    conditionReview: achievementReview.omit({sourceIds: true}),
    settlement: achievementSettlement.omit({sourceIds: true, note: true}),
    playtestStatus: z.literal('not-tested')
});
export type GuideAchievement = z.infer<typeof publicGuideAchievement>;
const publicGuideLog = z.strictObject({
    id: z.string(),
    achievementIds: z.array(id),
    locations: z
        .array(
            z.strictObject({
                expedition,
                zoneNumbers: z.array(z.int()),
                ...logPosition,
                filename: requiredText,
                readCommand: requiredText,
                terminalId: z.string().nullable()
            })
        )
        .min(1)
});
export type GuideLog = z.infer<typeof publicGuideLog>;
export const publicGuideReferences = z.strictObject({
    format: z.literal('gtfo-forge-guide-references'),
    achievements: z.array(publicGuideAchievement),
    logs: z.array(publicGuideLog),
    logSurveys: z.array(logSurvey.omit({sourceIds: true})),
    logCounting: logCounting.omit({sourceIds: true})
});
export type PublicGuideReferences = z.infer<typeof publicGuideReferences>;
