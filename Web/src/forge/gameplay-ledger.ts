import {z} from 'zod';
import {t} from '../shared/i18n/i18n.ts';
import {formatVersion} from './forge-version.ts';

/** The gameplay ledger is the one list of everything an author can make happen in a level:
 *  every vanilla event, trigger and consequence, and every feature the main GTFO gameplay mods
 *  offer. Each row names the page that owns it, so the editors, the cards and the mod
 *  registrations are all measured against the same rows. A row without evidence cannot exist. */

const ledgerPages = ['map', 'enemy', 'weapon', 'behavior', 'room', 'none'] as const;
export const ledgerKinds = ['trigger', 'action', 'condition', 'query', 'parameter', 'system'] as const;
const ledgerAuthorities = ['host', 'local', 'each-client', 'unknown'] as const;
const ledgerDecisions = ['build', 'later', 'drop'] as const;

const text = z.string().trim().min(1).max(600);
const rowId = z.string().regex(/^[a-z0-9][a-z0-9_-]*(\.[a-z0-9][a-z0-9_-]*){2,5}$/);
const sourceKey = z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/);
/** 原版行的 recipe-parameter 落点：`<卡 id>#<端口或参数>`。格式只保证写得对；卡在本行
 *  capabilityIds 里、端口确实存在，由 validate-reality.ts 对着两份卡真源核对。 */
export const cardPortPattern = /^forge\.[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+#[A-Za-z][A-Za-z0-9_]*$/;
const unique = <T>(values: T[]) => new Set(values).size === values.length;

const ledgerParamSchema = z.strictObject({
    key: z.string().regex(/^[A-Za-z][\w.]{0,79}$/),
    nameZh: text,
    type: z.enum(['number', 'integer', 'boolean', 'enum', 'text', 'duration', 'entity', 'zone', 'position', 'vector2', 'id', 'list', 'object']),
    unit: text.optional(),
    range: z.tuple([z.number().finite(), z.number().finite()]).optional(),
    values: z.array(text).min(1).optional(),
    defaultValue: z.union([z.string(), z.number(), z.boolean()]).optional(),
    sourceField: text,
    cardPort: z.string().regex(cardPortPattern).optional()
});

const ledgerRowSchema = z
    .strictObject({
        id: rowId,
        source: sourceKey,
        kind: z.enum(ledgerKinds),
        domain: z.string().regex(/^[a-z][a-z-]*(\.[a-z][a-z-]*)?$/),
        nameZh: text,
        nameEn: text,
        what: text,
        configuredBy: text,
        /** 这件事在游戏里发生或生效的原生成员，`runtime:` / `datablock:` 限定引用；第三方行写 Forge 重建时挂的
         *  原版成员，不写模组自己的类。是否真实存在由 validate-reality.ts 对着两份真源解析。build 行必填。 */
        triggerPoint: z
            .array(z.string().regex(/^(runtime|datablock):\S+$/))
            .min(1)
            .refine(unique, 'Duplicate trigger point')
            .optional(),
        /** 玩家做了什么让它发生；不由玩家直接引起的写「无（驱动者）」。build 行必填。 */
        playerAction: text.regex(/^(?!无)|^无（.+）$/, {error: () => t('authoringMessages.gameplayLedger.noPlayerAction')}).optional(),
        params: z.array(ledgerParamSchema).refine(values => unique(values.map(value => value.key)), 'Duplicate parameter key'),
        effects: z.array(text),
        emits: z.array(rowId),
        sameAs: z.array(rowId),
        evidence: z.array(text).min(1),
        authority: z.enum(ledgerAuthorities),
        page: z.enum(ledgerPages),
        placement: text,
        feature: text,
        forge: z.strictObject({capabilityIds: z.array(z.string().min(1))}),
        decision: z.enum(ledgerDecisions),
        decisionWhy: text
    })
    .superRefine((row, context) => {
        const issue = (message: string) => context.addIssue({code: 'custom', message: `${row.id}: ${message}`});
        if (!row.id.startsWith(row.source + '.')) issue('id must start with its source key');
        if (row.decision === 'build' && row.page === 'none') issue('a row to build needs an owning page');
        if (row.decision === 'build' && (!row.triggerPoint || !row.playerAction)) issue('a row to build names its trigger point and player action');
        if (row.decision !== 'build' && (row.triggerPoint || row.playerAction)) issue('only a row to build carries a trigger point and player action');
        if (row.emits.includes(row.id) || row.sameAs.includes(row.id)) issue('a row cannot refer to itself');
    });
export type LedgerRow = z.infer<typeof ledgerRowSchema>;

const ledgerSourceSchema = z.strictObject({
    key: sourceKey,
    name: text,
    url: text,
    revision: text,
    file: z.string().regex(/^[a-z0-9-]+\.json$/),
    /** Thunderstore package and how many live packages depend on it, from the snapshot named in the change log. */
    thunderstore: z.strictObject({package: z.string().regex(/^[\w]+-[\w]+$/), dependents: z.number().int().nonnegative(), deprecated: z.boolean()}).optional()
});

export const ledgerIndexSchema = z.strictObject({
    schemaVersion: z.literal(formatVersion),
    revision: z.number().int().positive(),
    sources: z
        .array(ledgerSourceSchema)
        .min(1)
        .refine(values => unique(values.map(value => value.key)), 'Duplicate source key')
        .refine(values => unique(values.map(value => value.file)), 'Duplicate source file')
});
export type LedgerIndex = z.infer<typeof ledgerIndexSchema>;

/** Checks that span rows: unique ids, references that resolve, a source file holding only its
 *  own rows, and capability ids that the reviewed vocabulary actually defines.
 *
 *  A row naming a capability the vocabulary does not define counts as landed on a card while no
 *  card exists, so the coverage number would claim work nobody did. That is an error, not a gap. */
export function validateLedger(index: LedgerIndex, files: ReadonlyMap<string, unknown>, knownCapabilities: ReadonlySet<string>): LedgerRow[] {
    const rows: LedgerRow[] = [],
        problems: string[] = [];
    for (const source of index.sources) {
        const data = files.get(source.file);
        if (!Array.isArray(data)) {
            problems.push(`${source.file}: missing or not an array`);
            continue;
        }
        data.forEach((value, at) => {
            const parsed = ledgerRowSchema.safeParse(value);
            if (!parsed.success) {
                problems.push(`${source.file}[${at}]: ${parsed.error.issues.map(issue => `${issue.path.join('.')} ${issue.message}`).join('; ')}`);
                return;
            }
            if (parsed.data.source !== source.key) problems.push(`${parsed.data.id}: belongs to ${parsed.data.source}, found in ${source.file}`);
            rows.push(parsed.data);
        });
    }
    const ids = new Set<string>();
    for (const row of rows) {
        if (ids.has(row.id)) problems.push(`${row.id}: duplicate id`);
        ids.add(row.id);
    }
    for (const row of rows) {
        for (const ref of [...row.emits, ...row.sameAs]) if (!ids.has(ref)) problems.push(`${row.id}: unknown row ${ref}`);
        for (const id of row.forge.capabilityIds)
            if (!knownCapabilities.has(id)) problems.push(`${row.id}: capability ${id} is not in the reviewed vocabulary`);
    }
    if (problems.length) throw Error(`Gameplay ledger has ${problems.length} problem(s):\n${problems.join('\n')}`);
    return rows;
}
