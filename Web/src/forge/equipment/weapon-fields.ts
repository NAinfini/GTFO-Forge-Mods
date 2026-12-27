import {defineDataResource} from '../lib/data-resource.ts';
import type {ObjectField} from '../object-fields.ts';
import {getLanguage, t, localized} from '../../shared/i18n/i18n.ts';
import {nativeSingleMax} from '../native-single.ts';
import {isFiniteNumber} from '../json.ts';

/** Authoring metadata lives in object-fields-source.json; this module only reads its projection. */
export interface WeaponFieldEditor {
    surface: 'stats' | 'native' | 'tool' | 'recoil' | 'fireNoise' | 'thermalSight' | 'identity' | 'parts' | 'consumable';
    writable: boolean;
    order: number;
    panel?: string;
    group?: string;
    panelZh?: string;
    panelEn?: string;
    groupZh?: string;
    groupEn?: string;
    statGroup?: string;
    step?: number;
    stateOnly?: boolean;
    kinds?: string[];
    behavior?: string;
    visibleWhen?: {field: string; values: (string | number | boolean)[]};
    options?: {value: string; zh: string; en: string}[];
    controlPath?: string;
    controlType?: 'color' | 'sound' | 'localizedText';
    frames?: true;
    borrowed?: true;
    coneAngle?: true;
    shared?: true;
    controlNameZh?: string;
    controlNameEn?: string;
    stateKey?: string;
    axis?: {min: number; max: number; step: number};
    visibleMinimum?: number;
    maximumField?: string;
    requiresField?: string;
}
export type WeaponReferenceRange =
    | {status: 'available'; min: number; max: number; templates: number[]}
    | {status: 'unavailable'; reason: 'no-numeric-samples' | 'no-applicable-templates' | 'authoring-control'; sourceStatuses: string[]}
    | {status: 'not-numeric'};
export type WeaponField = ObjectField & {editor: WeaponFieldEditor; referenceRange?: WeaponReferenceRange};
export interface WeaponComposite {
    key: string;
    type: string;
    zh: string;
    en: string;
    helpZh: string;
    helpEn: string;
    default: number | boolean;
    fields: string[];
    editor: WeaponFieldEditor;
    tier: 'basic' | 'advanced';
    referenceRange?: WeaponReferenceRange;
}
const fieldsResource = defineDataResource('data/catalogs/weapon-fields.json', value => {
    const generated = value as {fields: WeaponField[]; composites: WeaponComposite[]};
    return {...generated, byId: new Map(generated.fields.map(field => [field.id, field]))};
});
export const weaponFields = () => fieldsResource.get().fields;
export const weaponComposites = () => fieldsResource.get().composites;
export function weaponField(id: string): WeaponField {
    const field = fieldsResource.get().byId.get(id);
    if (!field) throw Error('Unknown weapon field: ' + id);
    return field;
}
export const weaponFieldText = (field: Pick<ObjectField, 'nameZh' | 'nameEn'>) => localized({zh: field.nameZh, en: field.nameEn});
export const weaponFieldHelp = (field: Pick<ObjectField, 'helpZh' | 'helpEn'> & {tier?: ObjectField['tier']}) =>
    localized({zh: field.helpZh, en: field.helpEn}) + (field.tier === 'advanced' ? ' · ' + t('workshop.inspector.advanced') : '');
export const weaponEditorText = (editor: WeaponFieldEditor, kind: 'panel' | 'group') =>
    localized({zh: editor[(kind + 'Zh') as 'panelZh' | 'groupZh'], en: editor[(kind + 'En') as 'panelEn' | 'groupEn']});
export const weaponOptionText = (option: {zh: string; en: string}) => localized(option);
export const weaponFieldVisible = (editor: WeaponFieldEditor, kind: string, values: Record<string, unknown>) =>
    (!editor.kinds || editor.kinds.includes(kind)) &&
    (!editor.visibleWhen || editor.visibleWhen.values.some(value => value === values[editor.visibleWhen!.field]));

/** 字段表单位在数字框尾部的写法；没有单位或单位不认识就是 undefined（不替字段猜单位）。 */
export const weaponUnitText = (unit: string | null | undefined) =>
    unit === 's' ? t('workshop.tool.unitSeconds') : unit === 'm' ? t('workshop.tool.unitMeters') : unit === 'deg' ? '°' : undefined;

/** 一组校验结果：`errors` 挡住保存与导出，`warnings` 只提示（FORGE-FRAMEWORK §1.1「不替作者做主」）。 */
export interface FieldChecks {
    errors: string[];
    warnings: string[];
}

/** 原生 DataBlock 的数字只有两种类型：Single（有限的 32 位浮点）与 Int32。 */
export type NativeNumberType = 'number' | 'integer';
const nativeLimits = {number: {min: -nativeSingleMax, max: nativeSingleMax}, integer: {min: -2147483648, max: 2147483647}} as const;
/** 原生类型能存下的范围：数字框与校验的硬边界只到这里，不比原生类型更窄。 */
export const nativeNumberLimits = (type: NativeNumberType) => nativeLimits[type];
/** 原生类型存得下这个数：有限、在类型范围内，整数字段还得是整数。 */
export function nativeNumberValid(type: NativeNumberType, value: unknown): value is number {
    const {min, max} = nativeLimits[type];
    return isFiniteNumber(value) && value >= min && value <= max && (type !== 'integer' || Number.isInteger(value));
}
/** 数字唯一要拒绝的理由：游戏存不下它。返回玩家看的一句话，存得下就是 undefined。 */
export function nativeNumberProblem(label: string, type: NativeNumberType, value: unknown): string | undefined {
    return nativeNumberValid(type, value)
        ? undefined
        : t('workshop.validation.number', {label, kind: t(type === 'integer' ? 'workshop.validation.integer' : 'workshop.validation.numeric')});
}
/** 成对数值左端大于右端：原生按随机区间或夹取使用的那几对照样能跑，只提示。 */
export const pairReversedHint = (label: string) => t('workshop.validation.pairReversed', {label});
/** 原生用两端之差做除数的那几对：两端相等会算出无效数值（0 / 0），这是唯一要拒绝的成对情况。 */
export const pairEqualProblem = (label: string) => t('workshop.validation.pairEqual', {label});
