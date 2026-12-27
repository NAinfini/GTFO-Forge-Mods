import {t as authoringText} from '../shared/i18n/i18n.ts';
import {z} from 'zod';
import {formatVersion} from './forge-version.ts';

/** 字段表：对象编辑器表单与「改属性」卡共用的唯一字段来源。
 *
 *  一条字段回答三件事：它是什么（`host`/`block`/`path` + `type`/`enumSet`/`targetBlock`）、它在玩家
 *  面前长什么样（`nameZh`/`nameEn`/`helpZh`/`helpEn`/`placement`/`tier`）、以及它在运行中能不能改
 *  （`runtime`）。结构本身来自 `catalog/native/native-schema.json` 与原生 DataBlock 的嵌套类，玩家的名字、
 *  帮助、页面位置和运行时证据由 `Tools/Forge/object-fields-source.json` 手写，两者由
 *  `Tools/Forge/build-object-fields.ts` 合并成 `catalog/authoring/object-fields.json`。
 *
 *  `runtime` 是本表存在的理由：只有 `modifiable: true` 的字段才允许出现在「改属性」卡上，而 `true`
 *  必须带真实写点证据（模组仓库的文件与行号，或反编译里游戏重读该字段的位置）。没有证据又不能说死
 *  的字段写 `needs-evidence` 并给出原因，它照样能出现在编辑器的表单里，但不进运行时改属性的入口。 */

/** 字段所属的对象编辑器。`host` 同时决定 `id` 的第一段和 `placement` 的第一段。 */
export const objectFieldHosts = ['map', 'enemy', 'weapon'] as const;
const objectFieldHostPages: Record<(typeof objectFieldHosts)[number], string> = {
    map: '地图工坊',
    enemy: '敌人工坊',
    weapon: '装备工坊'
};
const objectFieldTypes = ['boolean', 'integer', 'number', 'string', 'enum', 'reference', 'vector3', 'list'] as const;
const objectFieldTiers = ['basic', 'advanced'] as const;
const objectFieldOperations = ['set', 'add', 'subtract'] as const;
const objectFieldRestoreModes = ['base', 'none'] as const;
const objectFieldAuthorities = ['host', 'owner'] as const;

const text = z.string().trim().min(1);
const oneLine = text.refine(value => !/[\r\n]/.test(value), {error: () => authoringText('authoringMessages.objectFields.oneLine')});
const nullableText = oneLine.nullable();
const nullableNumber = z.number().finite().nullable();

/** 字段在运行中的可改性。三种形态互斥：能改、不能改、还没查清。 */
const objectFieldRuntimeSchema = z.discriminatedUnion('modifiable', [
    z.strictObject({modifiable: z.literal(false)}),
    z.strictObject({modifiable: z.literal('needs-evidence'), why: oneLine}),
    z.strictObject({
        modifiable: z.literal(true),
        operations: z.array(z.enum(objectFieldOperations)).min(1),
        restore: z.enum(objectFieldRestoreModes),
        authority: z.enum(objectFieldAuthorities),
        evidence: z.array(oneLine).min(1)
    })
]);
export type ObjectFieldRuntime = z.infer<typeof objectFieldRuntimeSchema>;

const defaultShape = z.union([z.boolean(), z.number(), z.string(), z.array(z.unknown())]);

const objectFieldSchema = z
    .strictObject({
        /** `<host>.<Block>.<字段路径>`；`Block` 用原生块名，Forge 自有数据用 `forge.<功能>`。 */
        id: oneLine,
        host: z.enum(objectFieldHosts),
        block: oneLine,
        path: oneLine,
        type: z.enum(objectFieldTypes),
        unit: nullableText,
        min: nullableNumber,
        max: nullableNumber,
        /** 原版常见范围只用于提示，不参与数值合法性判断。 */
        warnMin: z.number().finite().optional(),
        warnMax: z.number().finite().optional(),
        default: defaultShape.nullable(),
        /** 仅 `type=enum`：成员名，按原生取值升序。 */
        enumSet: z.array(oneLine).min(1).nullable(),
        /** 仅 `type=reference`：被指向的块类型。 */
        targetBlock: nullableText,
        nameZh: oneLine,
        nameEn: oneLine,
        helpZh: oneLine,
        helpEn: oneLine,
        /** `页面 · 面板 · 控件`，与总表行同一写法。 */
        placement: oneLine,
        /** 总表里支撑这条字段的行；可以为空（原版字段不一定有对应行）。 */
        ledgerRows: z.array(oneLine),
        /** 原版敌人生成预算由导出器直接写入游戏数据，不由 Forge 档案应用器读取。 */
        writeRoute: z.literal('原生配置直写').optional(),
        runtime: objectFieldRuntimeSchema,
        tier: z.enum(objectFieldTiers)
    })
    .superRefine((field, context) => {
        const fail = (message: string) => context.addIssue({code: 'custom', message});
        const prefix = `${field.host}.${field.block}.`;
        if (!field.id.startsWith(prefix)) fail(authoringText('authoringMessages.objectFields.the_id_must_use_host_902f6d', {value1: prefix}));
        else if (field.id.slice(prefix.length) !== field.path)
            fail(authoringText('authoringMessages.objectFields.the_id_after_must_match_2b7dfc', {value1: prefix, value2: field.path}));
        if (!field.placement.startsWith(objectFieldHostPages[field.host]))
            fail(authoringText('authoringMessages.objectFields.the_placement_must_start_with_4fee7c', {value1: objectFieldHostPages[field.host]}));
        if (field.type === 'enum' && !field.enumSet) fail(authoringText('authoringMessages.objectFields.an_enum_field_must_declare_7e47d4', {}));
        if (field.type !== 'enum' && field.enumSet) fail(authoringText('authoringMessages.objectFields.only_enum_fields_may_declare_7611fa', {}));
        if (field.type === 'reference' && !field.targetBlock) fail(authoringText('authoringMessages.objectFields.a_reference_field_must_declare_f874e4', {}));
        if (field.type !== 'reference' && field.targetBlock) fail(authoringText('authoringMessages.objectFields.only_reference_fields_may_declare_bb010c', {}));
        if ((field.min !== null || field.max !== null) && field.type !== 'integer' && field.type !== 'number')
            fail(authoringText('authoringMessages.objectFields.only_numeric_fields_may_declare_9ecd65', {}));
        if (field.min !== null && field.max !== null && field.min > field.max)
            fail(authoringText('authoringMessages.objectFields.the_minimum_cannot_exceed_the_7baee0', {}));
        if ((field.warnMin !== undefined || field.warnMax !== undefined) && field.type !== 'integer' && field.type !== 'number')
            fail(authoringText('authoringMessages.objectFields.only_numeric_fields_may_declare_9ecd65', {}));
        if (field.warnMin !== undefined && field.warnMax !== undefined && field.warnMin > field.warnMax)
            fail(authoringText('authoringMessages.objectFields.the_minimum_cannot_exceed_the_7baee0', {}));
        if (field.default !== null && !defaultFits(field.type, field.default))
            fail(authoringText('authoringMessages.objectFields.the_default_value_does_not_efe518', {}));
        if (new Set(field.ledgerRows).size !== field.ledgerRows.length)
            fail(authoringText('authoringMessages.objectFields.ledger_references_cannot_be_duplicated_b29bc1', {}));
    });

function defaultFits(type: (typeof objectFieldTypes)[number], value: unknown): boolean {
    switch (type) {
        case 'boolean':
            return typeof value === 'boolean';
        case 'integer':
            return typeof value === 'number' && Number.isInteger(value);
        case 'number':
            return typeof value === 'number';
        case 'string':
            return typeof value === 'string';
        case 'vector3':
            return Array.isArray(value);
        case 'list':
            return Array.isArray(value);
        case 'reference':
            return typeof value === 'number' || typeof value === 'string';
        case 'enum':
            return typeof value === 'number' || typeof value === 'string';
    }
}
export type ObjectField = z.infer<typeof objectFieldSchema>;

const objectFieldsFileSchema = z
    .strictObject({
        format: z.literal('forge-object-fields'),
        version: z.literal(formatVersion),
        generatedBy: oneLine,
        /** 与 `catalog/native/native-schema.json` 同一个游戏版本；字段结构是照着它读的。 */
        gameRevision: z.number().int().positive(),
        fields: z.array(objectFieldSchema)
    })
    .superRefine((file, context) => {
        const seen = new Set<string>();
        for (const [index, field] of file.fields.entries()) {
            if (seen.has(field.id))
                context.addIssue({
                    code: 'custom',
                    path: ['fields', index, 'id'],
                    message: authoringText('authoringMessages.objectFields.duplicate_field_id_c5c9fe', {value1: field.id})
                });
            seen.add(field.id);
        }
    });
export type ObjectFieldsFile = z.infer<typeof objectFieldsFileSchema>;

/** 校验结果。成功与否写成普通字段、问题列表始终存在：仓库按非严格模式编译，布尔判别式不会收窄联合类型。 */
type ObjectFieldsValidation = {ok: boolean; file: ObjectFieldsFile | null; problems: string[]};

/** 校验一份字段表；失败时把每一条问题连路径一起给出来，而不是只报第一条。 */
export function validateObjectFields(value: unknown): ObjectFieldsValidation {
    const result = objectFieldsFileSchema.safeParse(value);
    if (result.success) return {ok: true, file: result.data, problems: []};
    return {
        ok: false,
        file: null,
        problems: result.error.issues.map(issue => {
            const where = issue.path.length ? issue.path.join('.') : authoringText('authoringMessages.objectFields.root_087fc2', {});
            return `${where}: ${issue.message}`;
        })
    };
}
