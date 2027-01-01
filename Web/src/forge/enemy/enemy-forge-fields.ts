import {defineDataResource} from '../lib/data-resource.ts';
import type {JsonValue} from '../contracts.ts';
import {deepCopyForgeJson, isRecord, isFiniteNumber, jsonEqual} from '../json.ts';
import {
    enemyField,
    enemyFieldVisible,
    enemyNumberRule,
    enemyObservedRange,
    type EnemyField,
    type EnemyFieldEditor,
    type EnemyObservedRange
} from './enemy-fields.ts';
import {vanillaEnemyField} from '../vanilla-values.ts';
import {t} from '../../shared/i18n/i18n.ts';

/** 敌人的 Forge 块字段：原生数据块表达不了的那些——唤醒规则、头顶标记、侦测、生成代价、移动速度、近战出手时机与状态发光色。刷怪
 *  点数由地图导出写进关卡数据，其余由 ForgeEnemy 在游戏里写入。块 id 与 path 逐字取自 `catalog/authoring/object-fields.json`（host=enemy），与模组
 *  `EnemyFieldSchema.Paths` 同一份拼写；只收真的写得进游戏的字段（导出写的，或 `EnemyFieldResolver` 读的块）。
 *  草稿里只存作者改过的值（`forgeFields`），没写的就是游戏自己的值。每组按含义放进「设置」的一个分组：`wake` 在「唤醒」，
 *  `marker` 与 `glow` 在「外观」，`detection` 在「感知」，`movement` 在「移动」，`melee` 在「攻击」，`cost` 在「出生」；
 *  各能力自己的组见 `EnemyAbilityGroup`。
 *  带点的 path（`MeleeAttackFwd.Duration` 这类）在草稿里按原样存，导出时展开成嵌套对象，与模组读法一致。 */
export interface EnemyForgeField {
    editor: EnemyFieldEditor;
    block: string;
    path: string;
    /** `pair` 是模组成对读的两个数（`[a, b]`），两个都要填。`timing` 是一整段近战出手时机 `[总时长, 伤害开始, 伤害结束]`，
     *  导出成模组读的一项列表 `[{Duration, DamageStart, DamageEnd}]`。 */
    type: 'number' | 'integer' | 'boolean' | 'color' | 'choice' | 'pair' | 'timing';
    group: 'wake' | 'marker' | 'detection' | 'cost' | 'movement' | 'melee' | 'glow' | EnemyAbilityGroup;
    /** 读取器真正执行的下限与上限（`enemyNumberRule`）；字段表里更窄的范围在 `observed`，只提示。 */
    min?: number;
    max?: number;
    /** 必须大于 `min`（模组对缩放和时长的要求），而不只是不小于。 */
    exclusiveMin?: true;
    observed: EnemyObservedRange;
    unit?: 's' | 'm' | 'deg';
    /** 颜色的第四个分量：`alpha` 是 0–1 的不透明度（`[r,g,b,a]`）；`intensity` 是亮度倍数，存成 `[r·k, g·k, b·k, k]`，
     *  与游戏默认值的写法一致（尖叫默认 `0,20,16,20`）。没有这一项的颜色只存 `[r,g,b]`，每个分量 0–1。 */
    channel?: 'alpha' | 'intensity';
    /** `intensity` 颜色在作者还没填亮度时用的亮度（游戏默认值里的那个倍数）。 */
    defaultIntensity?: number;
    /** `pair` 两个数各自的名字（`enemy.forgeFields.pair.*`）。 */
    parts?: readonly [string, string];
    /** 同一块里必须先有的那一项（追踪器大小要先有同一状态的颜色，模组把大小写进颜色的透明度）。 */
    requires?: string;
}
/** 各能力自己的字段组：它们只对带这种能力的敌人起作用（没有这种能力时模组记一条 `enemy.ability-field-missing`）。
 *  `feeler` 与 `scoutScream` 在「感知」的侦测触手下；`birthing`、`pouncer`、`fogSphere` 在「攻击方式与节奏」；
 *  `scanner` 在「外观」。 */
type EnemyAbilityGroup = 'feeler' | 'scoutScream' | 'birthing' | 'pouncer' | 'fogSphere' | 'scanner';
/** 模组要求「下限不大于上限」的成对字段（游戏在两者之间取随机值）：块、下限、上限。 */
export const ENEMY_SCANNER_BLOCK = 'forge.eec.Model.Scanner';
export const ENEMY_ANIM_HANDLE_BLOCK = 'forge.eec.Model.AnimHandle';
/** AnimatorControllerHandleName 的独立成员，来自 native-schema；组合位不是一个控制器。 */
export const ENEMY_ANIMATION_CONTROLLERS = [1, 2, 4, 8, 16, 32, 64, 128, 256, 512, 1024, 2048] as const;
export const ENEMY_SCANNER_STATES = ['Default', 'Wakeup', 'Detection', 'Heartbeat', 'ScoutPatrol', 'ScoutFeeler'] as const;
const ENEMY_MARKER_BLOCK = 'forge.eec.Model.Marker';
function hardRange(field: EnemyField): Pick<EnemyForgeField, 'min' | 'max' | 'exclusiveMin'> {
    const rule = enemyNumberRule(field);
    return {
        ...(rule.min !== undefined ? {min: rule.min} : {}),
        ...(rule.max !== undefined ? {max: rule.max} : {}),
        ...(rule.exclusiveMin ? {exclusiveMin: true as const} : {})
    };
}
export const enemyForgeFields = () => forgeFieldsResource.get().fields;
/** 攻击方式里有哪种能力时这组参数才起作用：原版能力资源名的前缀（模组按同名组件找载体，缺了记 `enemy.ability-field-missing`）。 */
export type EnemyAbilityParameterGroup = 'birthing' | 'pouncer' | 'fogSphere';
export const ENEMY_ABILITY_GROUP_PREFABS = () => forgeFieldsResource.get().abilityPrefabs;
/** `timing` 值的三段：总时长、伤害开始、伤害结束（秒），与模组读的成员同名。 */
export const ENEMY_TIMING_MEMBERS = ['Duration', 'DamageStart', 'DamageEnd'] as const;
/** 某个 Forge 字段组里有没有作者改过的值。 */
export const enemyForgeGroupEdited = (values: EnemyForgeValues | undefined, groups: readonly EnemyForgeField['group'][]) =>
    enemyForgeFields().some(field => groups.includes(field.group) && values?.[field.block]?.[field.path] !== undefined);
export const enemyForgeField = (block: string, path: string) => enemyForgeFields().find(row => row.block === block && row.path === path);
/** The selected enemy's original value; distinct vanilla stances remain explicit alternatives. */
export const enemyForgeOriginal = (enemyId: number | string, field: Pick<EnemyForgeField, 'block' | 'path'>, animationController?: number) =>
    vanillaEnemyField(enemyId, `enemy.${field.block}.${field.path}`, animationController);

export type EnemyForgeScalar = number | boolean | number[] | string;
/** 只记录作者改过的控制器；没有条目的控制器使用自己的原版值。 */
export interface EnemyControllerOverride {
    animationController: number;
    value: EnemyForgeScalar;
}
export type EnemyForgeValue = EnemyForgeScalar | EnemyControllerOverride[];
export type EnemyForgeValues = Record<string, Record<string, EnemyForgeValue>>;

/** Only Forge defaults, never substitutes for an unobserved native value. */
export function enemyForgeDefault(field: Pick<EnemyForgeField, 'block' | 'path' | 'type'>): EnemyForgeScalar | undefined {
    const value: unknown = enemyField(`enemy.${field.block}.${field.path}`).default;
    if (field.type === 'number' || field.type === 'integer') return isFiniteNumber(value) ? value : undefined;
    if (field.type === 'choice') return typeof value === 'string' ? value : undefined;
    if (field.type === 'boolean') return typeof value === 'boolean' ? value : undefined;
    if (field.type === 'color' && typeof value === 'string') {
        const channels = value.split(',').map(Number);
        return channels.length >= 3 && channels.every(Number.isFinite) ? channels : undefined;
    }
    return undefined;
}
const scannerSize = (field: EnemyForgeField) =>
    field.block === ENEMY_SCANNER_BLOCK && ENEMY_SCANNER_STATES.some(state => field.path === `Internal_${state}Size`);
/** A written scanner colour activates EnemyScannerValues.Written's Forge size default. No write means native inheritance. */
export function enemyForgeDisplayValue(
    field: EnemyForgeField,
    value: EnemyForgeScalar | undefined,
    original: EnemyForgeScalar | undefined,
    fields?: Readonly<Record<string, unknown>>
): {value: EnemyForgeScalar | undefined; forgeDefault: boolean} {
    const forgeDefault = value === undefined && scannerSize(field) && fields?.[field.requires!] !== undefined;
    return {value: value ?? (forgeDefault ? enemyForgeDefault(field) : original), forgeDefault};
}
/** Scanner sizes are independent authored intent: removing one may activate a different Forge default. */
export function enemyForgeEditedValue(
    field: EnemyForgeField,
    value: EnemyForgeScalar | undefined,
    original: EnemyForgeScalar | undefined
): EnemyForgeScalar | undefined {
    return !scannerSize(field) && value !== undefined && original !== undefined && jsonEqual(value, original) ? undefined : value;
}
/** A control must never coerce a native vector or a corrupt numeric value into a displayed NaN. */
export const enemyForgeNumber = (value: unknown): number | null => (isFiniteNumber(value) ? value : null);

/** 一条值合不合法；合法是 null，不合法是给作者看的原因码。`fields` 是同一块里其余的值，用来判断依赖另一项的字段
 *  （闪烁最短间隔必须小于最长间隔）。 */
function enemyForgeValueProblem(field: EnemyForgeField, value: unknown, fields?: Readonly<Record<string, unknown>>): string | null {
    if (field.block === ENEMY_ANIM_HANDLE_BLOCK) {
        if (!Array.isArray(value) || !value.length || value.length > ENEMY_ANIMATION_CONTROLLERS.length) return 'controller-overrides';
        const seen = new Set<number>();
        for (const entry of value) {
            if (
                !isRecord(entry) ||
                Object.keys(entry).length !== 2 ||
                !Object.hasOwn(entry, 'value') ||
                !(ENEMY_ANIMATION_CONTROLLERS as readonly unknown[]).includes(entry.animationController) ||
                seen.has(entry.animationController as number)
            )
                return 'controller-overrides';
            seen.add(entry.animationController as number);
            const issue = enemyForgeScalarProblem(field, entry.value, fields);
            if (issue) return issue;
        }
        return null;
    }
    return enemyForgeScalarProblem(field, value, fields);
}
/** 输入框提交的是一格的原始值；存储与导出校验另要求控制器身份。 */
export function enemyForgeScalarProblem(field: EnemyForgeField, value: unknown, fields?: Readonly<Record<string, unknown>>): string | null {
    if (field.type === 'boolean') return typeof value === 'boolean' ? null : 'boolean';
    // 颜色：读取器收任意有限浮点（带亮度的颜色可以超过 1），只看分量个数。
    if (field.type === 'color') {
        if (!Array.isArray(value) || !value.every(isFiniteNumber)) return 'color';
        return (field.channel ? value.length === 4 : [3, 4].includes(value.length)) ? null : 'color';
    }
    if (field.type === 'pair') return Array.isArray(value) && value.length === 2 && value.every(finiteNonNegative) ? null : 'pair';
    if (field.type === 'timing')
        return Array.isArray(value) && value.length === ENEMY_TIMING_MEMBERS.length && value.every(finiteNonNegative) ? null : 'timing';
    if (field.type === 'choice') return typeof value === 'string' && field.editor.options?.some(option => option.value === value) ? null : 'choice';
    if (typeof value !== 'number' || !Number.isFinite(value)) return 'number';
    if (field.type === 'integer' && !Number.isInteger(value)) return 'integer';
    if ((field.min !== undefined && (field.exclusiveMin ? value <= field.min : value < field.min)) || (field.max !== undefined && value > field.max))
        return 'range';
    if (field.block === ENEMY_MARKER_BLOCK && fields && (field.path === 'BlinkMinDelay' || field.path === 'BlinkMaxDelay')) {
        const min =
            field.path === 'BlinkMinDelay' ? value : typeof fields.BlinkMinDelay === 'number' ? fields.BlinkMinDelay : forgeFieldsResource.get().blinkMin;
        const max =
            field.path === 'BlinkMaxDelay' ? value : typeof fields.BlinkMaxDelay === 'number' ? fields.BlinkMaxDelay : forgeFieldsResource.get().blinkMax;
        if (!(min < max)) return 'marker-blink-delay';
    }
    if (fields)
        for (const [block, low, high] of forgeFieldsResource.get().ordered) {
            if (field.block !== block || (field.path !== low && field.path !== high)) continue;
            const other = fields[field.path === low ? high : low];
            if (typeof other === 'number' && (field.path === low ? value > other : value < other)) return 'order';
        }
    return null;
}
const finiteNonNegative = (value: unknown) => isFiniteNumber(value) && value >= 0;
/** 缺了同一块里前提那一项（`requires`）的字段：模组整份拒收，编辑器在前提撤掉时把它一起清掉。 */
const missingPrerequisite = (field: EnemyForgeField | undefined, fields: Readonly<Record<string, unknown>>) =>
    !!field?.requires && fields[field.requires] === undefined;
/** 头顶标记里依赖另一项的字段缺了前提时的原因码（与模组拒绝的组合一致）；成立是 null。 */
function markerProblem(path: string, fields: Readonly<Record<string, unknown>>): string | null {
    const field = enemyForgeField(ENEMY_MARKER_BLOCK, path);
    return field?.editor.dependencyIssue && !enemyFieldVisible(field.editor, fields) ? field.editor.dependencyIssue : null;
}
/** 草稿里 `forgeFields` 的问题：未知块或字段、值不合法、缺了前提的标记字段，逐条给出 `块.字段`。 */
export function enemyForgeProblems(values: unknown): {path: string; code: string}[] {
    if (values === undefined) return [];
    if (!isRecord(values)) return [{path: 'forgeFields', code: 'shape'}];
    const problems: {path: string; code: string}[] = [];
    for (const [block, fields] of Object.entries(values)) {
        if (!isRecord(fields)) {
            problems.push({path: block, code: 'shape'});
            continue;
        }
        for (const [path, value] of Object.entries(fields)) {
            const field = enemyForgeField(block, path);
            const code = !field
                ? 'unknown'
                : (enemyForgeValueProblem(field, value, fields) ??
                  (block === ENEMY_MARKER_BLOCK ? markerProblem(path, fields) : null) ??
                  (missingPrerequisite(field, fields) ? 'requires' : null));
            if (code) problems.push({path: `${block}.${path}`, code});
        }
    }
    return problems;
}
/** 去掉头顶标记里前提已经不在的字段：关掉持续闪烁时连同三项闪烁时间。这样编辑器里改出来的组合总是模组收得下的。 */
function pruneMarker(fields: Record<string, EnemyForgeValue>): void {
    for (const path of Object.keys(fields)) if (markerProblem(path, fields)) delete fields[path];
}
/** 写回一条值：`undefined` 去掉，块空了去掉块，全空就是 undefined。 */
export function withEnemyForgeValue(
    values: EnemyForgeValues | undefined,
    block: string,
    path: string,
    value: EnemyForgeValue | undefined
): EnemyForgeValues | undefined {
    const next: EnemyForgeValues = deepCopyForgeJson(values ?? {}),
        fields = {...next[block]};
    if (value === undefined) delete fields[path];
    else fields[path] = value;
    if (block === ENEMY_MARKER_BLOCK) pruneMarker(fields);
    for (const key of Object.keys(fields)) if (missingPrerequisite(enemyForgeField(block, key), fields)) delete fields[key];
    if (Object.keys(fields).length) next[block] = fields;
    else delete next[block];
    return Object.keys(next).length ? next : undefined;
}
export function withEnemyControllerValue(
    values: EnemyForgeValues | undefined,
    path: string,
    animationController: number,
    value: EnemyForgeScalar | undefined
): EnemyForgeValues | undefined {
    const current = values?.[ENEMY_ANIM_HANDLE_BLOCK]?.[path] as EnemyControllerOverride[] | undefined;
    const entries = (current ?? []).filter(entry => entry.animationController !== animationController);
    if (value !== undefined) entries.push({animationController, value});
    entries.sort((a, b) => a.animationController - b.animationController);
    return withEnemyForgeValue(values, ENEMY_ANIM_HANDLE_BLOCK, path, entries.length ? entries : undefined);
}
/** 草稿里的一块展开成导出的块：带点的 path 变成嵌套对象，`timing` 值变成模组读的一项列表。 */
function nested(blockId: string, fields: Record<string, EnemyForgeValue>): Record<string, JsonValue> {
    const block: Record<string, JsonValue> = {};
    for (const [path, value] of Object.entries(fields)) {
        const segments = path.split('.');
        let node = block;
        for (const segment of segments.slice(0, -1)) node = (isRecord(node[segment]) ? node[segment] : (node[segment] = {})) as Record<string, JsonValue>;
        const field = enemyForgeField(blockId, path);
        const encode = (scalar: EnemyForgeScalar): JsonValue =>
            field?.type === 'timing' && Array.isArray(scalar)
                ? [Object.fromEntries(ENEMY_TIMING_MEMBERS.map((member, index) => [member, scalar[index]]))]
                : (deepCopyForgeJson(scalar) as JsonValue);
        node[segments.at(-1)!] =
            blockId === ENEMY_ANIM_HANDLE_BLOCK
                ? (value as EnemyControllerOverride[]).map(entry => ({animationController: entry.animationController, value: encode(entry.value)}))
                : encode(value as EnemyForgeScalar);
    }
    return block;
}
/** 并进导出的块表：同一个块（发光）已经有别的分区写的字段时合在一起，同名字段以别的分区为准。 */
export function mergeEnemyForgeBlocks(blocks: Record<string, JsonValue>, values: EnemyForgeValues | undefined): void {
    if (enemyForgeProblems(values).some(problem => problem.path.startsWith(ENEMY_ANIM_HANDLE_BLOCK + '.'))) throw Error(t('enemy.invalidControllerFormat'));
    for (const [block, fields] of Object.entries(values ?? {})) {
        const existing = isRecord(blocks[block]) ? (blocks[block] as Record<string, JsonValue>) : {};
        blocks[block] = {...nested(block, fields), ...existing};
    }
}

const forgeFieldsResource = defineDataResource('data/catalogs/enemy-fields.json', value => {
    const source = value as {fields: EnemyField[]};
    const field = (id: string) => {
        const field = source.fields.find(row => row.id === id);
        if (!field) throw Error('Unknown enemy field: ' + id);
        return field;
    };
    const fields: readonly EnemyForgeField[] = Object.freeze(
        source.fields
            .filter(field => field.editor.surface === 'forge')
            .map(field => ({
                block: field.block,
                path: field.path,
                type: field.editor.controlType!,
                group: field.editor.forgeGroup!,
                editor: field.editor,
                ...hardRange(field),
                observed: enemyObservedRange(field),
                ...(field.editor.unit ? {unit: field.editor.unit} : {}),
                ...(field.editor.channel ? {channel: field.editor.channel} : {}),
                ...(field.editor.defaultIntensity !== undefined ? {defaultIntensity: field.editor.defaultIntensity} : {}),
                ...(field.editor.parts ? {parts: field.editor.parts} : {}),
                ...(field.editor.requires ? {requires: field.editor.requires} : {})
            }))
    );
    const blinkMin = field('enemy.' + ENEMY_MARKER_BLOCK + '.BlinkMinDelay').default as number,
        blinkMax = field('enemy.' + ENEMY_MARKER_BLOCK + '.BlinkMaxDelay').default as number;
    const ordered = fields.filter(field => field.editor.maximumField).map(field => [field.block, field.path, field.editor.maximumField!] as const);
    const abilityPrefabs = Object.fromEntries(
        fields.filter(field => field.editor.visibleWhen?.prefab).map(field => [field.group, field.editor.visibleWhen!.prefab!])
    ) as Record<EnemyAbilityParameterGroup, string>;
    return {fields, ordered, blinkMin, blinkMax, abilityPrefabs};
});
