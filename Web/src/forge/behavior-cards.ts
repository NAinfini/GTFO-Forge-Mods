import {z} from 'zod';
import {formatVersion} from './forge-version.ts';
import {isRecord} from './json.ts';

const behaviorCardSubjects = ['weapon', 'player', 'enemy', 'equipment', 'map-object', 'level', 'presentation', 'logic'] as const;
const behaviorCardRoles = ['when', 'target', 'read', 'condition', 'calculate', 'flow', 'state', 'action'] as const;
const behaviorCardTiers = ['basic', 'extra'] as const;
const behaviorCardAvailability = ['implemented', 'declared', 'unavailable'] as const;
const behaviorCardSpatialUnits = ['m', 'deg', 'ratio', 'unitless'] as const;
const behaviorCardReferenceFrames = ['world', 'host', 'target'] as const;
const text = z.string().trim().min(1);
const oneLine = text.refine(value => !/[\r\n]/.test(value), 'must be one line');

const behaviorCardSpatialSchema = z.strictObject({
    unit: z.enum(behaviorCardSpatialUnits),
    referenceFrame: z.enum(behaviorCardReferenceFrames)
});
export type BehaviorCardSpatial = z.infer<typeof behaviorCardSpatialSchema>;

const explicitSpatialFields = new Set([
    'card.forge.action.combat.projectile_launch|parameters|spread',
    'card.forge.action.enemy.move_to|inputs|area',
    'card.forge.action.map.set_model_scale|inputs|x',
    'card.forge.action.map.set_model_scale|inputs|y',
    'card.forge.action.map.set_model_scale|inputs|z',
    'card.forge.action.player.teleport|inputs|area',
    'card.forge.action.presentation.world_label|inputs|size',
    'card.forge.action.weapon.spread|inputs|spread_multiplier',
    'card.forge.selector.target.area|inputs|field',
    'card.forge.selector.target.zone_members|inputs|zone'
]);
const recordOf = (value: unknown): Record<string, unknown> | null => (isRecord(value) ? value : null);
function spatialCandidate(cardId: string, section: 'inputs' | 'parameters', field: Record<string, unknown>): boolean {
    const id = typeof field.id === 'string' ? field.id : '';
    return (
        (field.type === 'vector3' && !/(^|_)color$/.test(id)) ||
        (field.type === 'number' && (field.unit === 'm' || field.unit === 'deg')) ||
        explicitSpatialFields.has(`${cardId}|${section}|${id}`)
    );
}

const behaviorCardSchema = z
    .strictObject({
        id: oneLine,
        capabilityIds: z.array(oneLine).min(1),
        subjects: z.array(z.enum(behaviorCardSubjects)).min(1),
        role: z.enum(behaviorCardRoles),
        tier: z.enum(behaviorCardTiers),
        availability: z.enum(behaviorCardAvailability),
        nameZh: oneLine,
        nameEn: oneLine,
        helpZh: oneLine,
        helpEn: oneLine,
        domains: z.array(oneLine).min(1),
        inputs: z.array(z.unknown()),
        outputs: z.array(z.unknown()),
        parameters: z.array(z.unknown()),
        options: z.strictObject({gate: z.boolean(), effect: z.boolean()}),
        ledgerRows: z.array(oneLine),
        placements: z.array(oneLine)
    })
    .superRefine((card, context) => {
        if (card.capabilityIds.length !== 1) context.addIssue({code: 'custom', message: 'canonical cards currently map one capability each'});
        const expected = 'card.' + card.capabilityIds[0];
        if (card.id !== expected) context.addIssue({code: 'custom', path: ['id'], message: `card id must be ${expected}`});
        if (new Set(card.ledgerRows).size !== card.ledgerRows.length) context.addIssue({code: 'custom', path: ['ledgerRows'], message: 'duplicate ledger row'});
        for (const section of ['inputs', 'parameters'] as const)
            for (const [index, value] of card[section].entries()) {
                const field = recordOf(value),
                    id = typeof field?.id === 'string' ? field.id : `#${index}`,
                    hasSpatial = field !== null && Object.hasOwn(field, 'spatial');
                const candidate = field !== null && spatialCandidate(card.id, section, field);
                if (candidate && !hasSpatial) {
                    context.addIssue({
                        code: 'custom',
                        path: [section, index, 'spatial'],
                        message: `${card.id} ${section}.${id}: missing spatial unit/referenceFrame`
                    });
                    continue;
                }
                if (!hasSpatial) continue;
                if (!candidate) {
                    context.addIssue({
                        code: 'custom',
                        path: [section, index, 'spatial'],
                        message: `${card.id} ${section}.${id}: spatial metadata is not allowed on this field`
                    });
                    continue;
                }
                const parsed = behaviorCardSpatialSchema.safeParse(field!.spatial);
                if (!parsed.success) {
                    for (const issue of parsed.error.issues)
                        context.addIssue({
                            code: 'custom',
                            path: [section, index, 'spatial', ...issue.path],
                            message: `${card.id} ${section}.${id}: ${issue.message}`
                        });
                    continue;
                }
                if (typeof field!.unit === 'string' && ['m', 'deg', 'ratio'].includes(field!.unit) && parsed.data.unit !== field!.unit)
                    context.addIssue({
                        code: 'custom',
                        path: [section, index, 'spatial', 'unit'],
                        message: `${card.id} ${section}.${id}: spatial unit must match ${field!.unit}`
                    });
            }
    });
export type BehaviorCard = z.infer<typeof behaviorCardSchema>;

const behaviorCardGapSchema = z.strictObject({
    id: oneLine,
    source: oneLine,
    kind: oneLine,
    nameZh: oneLine,
    nameEn: oneLine,
    placement: oneLine
});
export type BehaviorCardGap = z.infer<typeof behaviorCardGapSchema>;

const behaviorCardsFileSchema = z
    .strictObject({
        format: z.literal('forge-behavior-cards'),
        version: z.literal(formatVersion),
        generatedBy: oneLine,
        basicLimit: z.number().int().positive(),
        cards: z.array(behaviorCardSchema),
        coverage: z.strictObject({
            buildBehaviorRows: z.number().int().nonnegative(),
            mappedRows: z.number().int().nonnegative(),
            unmappedRows: z.array(behaviorCardGapSchema),
            complete: z.boolean()
        })
    })
    .superRefine((file, context) => {
        const ids = new Set<string>();
        const caps = new Set<string>();
        for (const [index, card] of file.cards.entries()) {
            if (ids.has(card.id)) context.addIssue({code: 'custom', path: ['cards', index, 'id'], message: 'duplicate card id'});
            ids.add(card.id);
            for (const cap of card.capabilityIds) {
                if (caps.has(cap))
                    context.addIssue({
                        code: 'custom',
                        path: ['cards', index, 'capabilityIds'],
                        message: `capability appears on multiple canonical cards: ${cap}`
                    });
                caps.add(cap);
            }
        }
        if (file.coverage.mappedRows + file.coverage.unmappedRows.length !== file.coverage.buildBehaviorRows)
            context.addIssue({code: 'custom', path: ['coverage'], message: 'coverage totals do not add up'});
        if (file.coverage.complete !== (file.coverage.unmappedRows.length === 0))
            context.addIssue({code: 'custom', path: ['coverage', 'complete'], message: 'complete flag disagrees with unmappedRows'});
    });
export type BehaviorCardsFile = z.infer<typeof behaviorCardsFileSchema>;

export function validateBehaviorCards(value: unknown) {
    const result = behaviorCardsFileSchema.safeParse(value);
    if (result.success) return {ok: true as const, file: result.data, problems: [] as string[]};
    return {ok: false as const, file: null, problems: result.error.issues.map(issue => `${issue.path.join('.') || '(root)'}: ${issue.message}`)};
}
