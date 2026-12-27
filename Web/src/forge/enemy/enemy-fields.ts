import {defineDataResource} from '../lib/data-resource.ts';
import {getLanguage, localized} from '../../shared/i18n/i18n.ts';
import type {EnemyField, EnemyFieldEditor, EnemyComposite} from './enemy-field-projection.ts';
import {isFiniteNumber} from '../json.ts';
export type {EnemyField, EnemyFieldEditor, EnemyFieldGroup} from './enemy-field-projection.ts';

/** Labels, placement and authoring rules have one source: object-fields-source.json. */
const fieldsResource = defineDataResource('data/catalogs/enemy-fields.json', value => {
    const generated = value as {fields: EnemyField[]; composites: EnemyComposite[]};
    const fields = generated.fields,
        composites = generated.composites;
    const byId = new Map(fields.map(field => [field.id, field]));
    const byParameter = new Map<string, EnemyField>();
    for (const field of fields) if (field.editor.parameterId && !byParameter.has(field.editor.parameterId)) byParameter.set(field.editor.parameterId, field);
    const partControls = [
        ...fields.filter(field => field.editor.surface === 'part').map(field => ({...field, min: field.editor.min ?? field.min, step: field.editor.step})),
        ...composites.filter(control => control.editor.surface === 'part')
    ];
    return {fields, composites, byId, byParameter, nativeFields: [...byParameter.values()], partControls};
});
export const enemyFields = () => fieldsResource.get().fields;
export const nativeEnemyFields = () => fieldsResource.get().nativeFields;
export const nativeEnemyField = (id: string) => fieldsResource.get().byParameter.get(id);
export function enemyField(id: string): EnemyField {
    const field = fieldsResource.get().byId.get(id);
    if (!field) throw Error('Unknown enemy field: ' + id);
    return field;
}
export const enemyFieldText = (field: Pick<EnemyField, 'nameZh' | 'nameEn'> & {editor?: Partial<EnemyFieldEditor>}) =>
    localized({zh: field.editor?.controlNameZh ?? field.nameZh, en: field.editor?.controlNameEn ?? field.nameEn});
// 字段表里有两类说明不比标签多说什么，不进 ⓘ：由表名拼出来的「组名：字段名。」，以及只复述字段名再接一句
// 「留在原值时沿用所选原版敌人的设置」的（每个字段不改都是原版，这句对哪个字段都成立）。有内容的说明只去掉这句尾巴。
const KEEP_ORIGINAL_ZH = /；(?:留在|保留)原值时沿用所选(?:原版)?敌人的设置。$/,
    KEEP_ORIGINAL_EN = /\s*Keep the original value to use the selected enemy’s setting\.$/;
const GROUP_AND_NAME_ZH = /^[^。；：]{1,30}：[^。；：]{1,20}。$/;
const bareText = (text: string) => text.replace(/[（）()、，,。.;；：:／/\s·]/g, '');
/** 说明只是把标签换个说法（「总血量：这个敌人一共有多少血」）的字段。 */
const RESTATING_HELP = new Set([
    'enemy.EnemyBalancing.Health.HealthMax',
    'enemy.EnemyBalancing.Health.WeakspotDamageMulti',
    'enemy.EnemyBalancing.Health.ArmorDamageMulti',
    'enemy.EnemyBalancing.Health.BodypartHealth',
    'enemy.EnemyBalancing.MeleeAttackDamage',
    'enemy.EnemyBalancing.TentacleAttackDamage',
    'enemy.EnemyBalancing.MeleeAttackDamageCheckRadius',
    'enemy.EnemyBalancing.EnemyCollisionRadius',
    'enemy.EnemyBalancing.CanBePushed',
    'enemy.EnemyBalancing.UseVisibilityRaycastDuringTentacleAttack',
    'enemy.EnemyMovement.AllowClimbDownLadders'
]);
function restatesName(field: {helpZh: string; nameZh?: string; id?: string}): boolean {
    if (field.id && RESTATING_HELP.has(field.id)) return true;
    const help = field.helpZh.trim();
    if (GROUP_AND_NAME_ZH.test(help)) return true;
    if (!KEEP_ORIGINAL_ZH.test(help)) return false;
    const rest = bareText(help.replace(KEEP_ORIGINAL_ZH, '')),
        name = bareText(field.nameZh ?? '');
    return !rest || (!!name && (rest.includes(name) || name.includes(rest)));
}
export const enemyFieldHelp = (field: Pick<EnemyField, 'helpZh' | 'helpEn'> & Partial<Pick<EnemyField, 'nameZh' | 'id'>>) => {
    if (restatesName(field)) return '';
    return localized({zh: field.helpZh.replace(KEEP_ORIGINAL_ZH, '。'), en: field.helpEn.replace(KEEP_ORIGINAL_EN, '')});
};
export const enemyOptionText = (option: {zh: string; en: string}) => localized(option);
export const enemySurfaceFields = (surface: EnemyFieldEditor['surface'], control?: string) =>
    enemyFields().filter(field => field.editor.surface === surface && (!control || field.editor.control === control));
export const enemyControlIds = (surface: EnemyFieldEditor['surface'], control?: string) =>
    enemySurfaceFields(surface, control)
        .map(field => field.id)
        .join(' ');
export const enemyPartControls = () => fieldsResource.get().partControls;
function enemyPartControl(key: string) {
    const control = enemyPartControls().find(field => field.editor.control === key);
    if (!control) throw Error('Unknown enemy part control: ' + key);
    return control;
}
export function enemyFieldEnabled(editor: Partial<EnemyFieldEditor>, values: Readonly<Record<string, unknown>>): boolean {
    const rule = editor.enabledWhen;
    return !rule || (rule.values ? rule.values.includes(values[rule.field]) : values[rule.field] === rule.equals);
}
export function enemyPartFieldText(key: string): string {
    if (key === 'weakspot' || key === 'armored')
        return enemyOptionText(enemyField('enemy.forge.eec.Model.Limb.Limbs.LimbType').editor.options!.find(option => option.value === key)!);
    return enemyFieldText(enemyPartControl(key));
}
export function enemyPartNumberValid(key: string, value: unknown): boolean {
    return enemyNumberProblem(enemyNumberRule(enemyPartControl(key)), value) === null;
}

// ---- 数值：挡什么、提示什么（合同 §1.1「不替作者做主」）----
// 编辑器只在原生类型不收、或 ForgeEnemy 读取器（Mods/ForgeEngine/Enemy/Profile/EnemyBlockReader.cs）会整份拒收时挡；
// 字段表里比这更窄的上下限是原版用过的范围，超出只给不阻断的提示，输入框也不夹回。

/** 一个数必须满足的：有限数（总是）、整数、下限（含或不含）与上限。 */
export interface EnemyNumberRule {
    integer: boolean;
    min?: number;
    exclusiveMin?: boolean;
    max?: number;
}
/** 原版用过（或字段表认为常见）的范围：只用来提示。 */
export interface EnemyObservedRange {
    min?: number;
    max?: number;
}
type NumberSource = {
    id?: string;
    key?: string;
    min?: number | null;
    max?: number | null;
    warnMin?: number;
    warnMax?: number;
    type?: string;
    editor: Partial<EnemyFieldEditor> & {min?: number; max?: number; exclusiveMin?: true};
};

/** 读取器要求大于零、字段表却写成 0.01 下限的几项：脉冲一轮时长、部位耐久、骨骼缩放。 */
const READER_POSITIVE: ReadonlySet<string> = new Set([
    'enemy.forge.eec.Model.Glow.PulseEffects.Duration',
    'enemy.forge.eec.Model.Limb.Limbs.Health',
    'enemy.forge.eec.Model.Bone.Bones.Scale'
]);
/** 读取器要求不小于零的几项（不在 Forge 块字段里）：背击倍率、部位破坏后倍率、发光过渡时间。 */
const READER_NON_NEGATIVE: ReadonlySet<string> = new Set([
    'enemy.forge.enemyCombat.BackDamageMultiplier',
    'enemy.forge.eec.Model.Limb.Limbs.DestroyedMultiplier',
    'enemy.forge.eec.Model.Glow.Transition'
]);
/** 原生不收的零：血量上限必须大于零，碰撞半径不能为负；游戏拿它们做除数与半径，不是作者口味。 */
const NATIVE_POSITIVE: ReadonlySet<string> = new Set(['enemy.EnemyBalancing.Health.HealthMax']);
const NATIVE_NON_NEGATIVE: ReadonlySet<string> = new Set(['enemy.EnemyBalancing.EnemyCollisionRadius']);
/** 原生整数里表示「多少个」的：游戏按它建列表，负数不是一个数量。 */
const NATIVE_COUNTS: ReadonlySet<string> = new Set(['enemy.EnemyBalancing.ScoutTentacleCount']);
/** 写进关卡原生数据的 Forge 字段（刷怪点数）：原生浮点，读取器不经手。 */
const NATIVE_FORGE: ReadonlySet<string> = new Set(['enemy.forge.eec.Property.SpawnCost.SpawnCost']);
/** 网站自己的组合控件：命中权重是比例，不能是负数（它们不是原生字段）。 */
const COMPOSITE_RULES: Readonly<Record<string, EnemyNumberRule>> = {'part.weight': {integer: false, min: 0}};

export function enemyNumberRule(field: NumberSource): EnemyNumberRule {
    if (field.key && COMPOSITE_RULES[field.key]) return COMPOSITE_RULES[field.key]!;
    const id = field.id ?? '',
        editor = field.editor;
    const integer = editor.valueShape === 'int' || editor.controlType === 'integer' || editor.validation?.integer === true || field.type === 'integer';
    if (READER_POSITIVE.has(id)) return {integer, min: 0, exclusiveMin: true};
    if (READER_NON_NEGATIVE.has(id)) return {integer, min: 0};
    if (NATIVE_POSITIVE.has(id)) return {integer, min: 0, exclusiveMin: true};
    if (NATIVE_NON_NEGATIVE.has(id)) return {integer, min: 0};
    if (editor.surface === 'native') return NATIVE_COUNTS.has(id) ? {integer, min: 0} : {integer};
    // Forge 块字段：读取器对带下限的数都要求不小于零（`NotNegative` / `Count`），时长与缩放要求大于零。
    if (editor.surface === 'forge' && !NATIVE_FORGE.has(id) && editor.min !== undefined)
        return editor.exclusiveMin ? {integer, min: editor.min, exclusiveMin: true} : {integer, min: editor.min};
    return {integer};
}
/** 只读常见范围（编辑规则或统一字段数据的 warnMin / warnMax）；硬边界由 `enemyNumberRule` 负责，不拿来当提示。 */
export function enemyObservedRange(field: NumberSource): EnemyObservedRange {
    const rule = field.editor.validation;
    return {min: rule?.warnMin ?? field.warnMin, max: rule?.warnMax ?? field.warnMax};
}
/** 不合规则时的原因码：`number` 不是有限数、`integer` 要整数、`range` 越过读取器的界。 */
export function enemyNumberProblem(rule: EnemyNumberRule, value: unknown): 'number' | 'integer' | 'range' | null {
    if (typeof value !== 'number' || !Number.isFinite(value)) return 'number';
    if (rule.integer && !Number.isInteger(value)) return 'integer';
    if ((rule.min !== undefined && (rule.exclusiveMin ? value <= rule.min : value < rule.min)) || (rule.max !== undefined && value > rule.max)) return 'range';
    return null;
}
/** 合规则但在原版用过的范围外：只提示。 */
export function enemyOutsideObserved(range: EnemyObservedRange, value: unknown): boolean {
    return isFiniteNumber(value) && ((range.min !== undefined && value < range.min) || (range.max !== undefined && value > range.max));
}

/** Context is supplied by the draft; this helper never substitutes another enemy's values. */
export function enemyFieldVisible(
    editor: EnemyFieldEditor,
    values: Readonly<Record<string, unknown>>,
    abilities: readonly {AbilityType: number; AbilityPrefab: string}[] = []
): boolean {
    if (editor.requires && values[editor.requires] === undefined) return false;
    const rule = editor.visibleWhen;
    if (!rule) return true;
    if (rule.ability !== undefined) return abilities.some(row => row.AbilityType === rule.ability);
    if (rule.prefab) return abilities.some(row => row.AbilityPrefab.split('/').pop()?.startsWith(rule.prefab!));
    const value = values[rule.parameter ?? rule.field ?? ''];
    return rule.contains ? typeof value === 'string' && value.toUpperCase().includes(rule.contains.toUpperCase()) : value === rule.equals;
}

export function enemyNativeNumberIssue(parameterId: string, value: unknown): string | null {
    const field = nativeEnemyField(parameterId);
    return field ? enemyNumberProblem(enemyNumberRule(field), value) : isFiniteNumber(value) ? null : 'number';
}
