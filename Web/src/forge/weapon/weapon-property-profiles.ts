import type {NativeSchemaFile} from '../map/native-schema.ts';
import {isRecord} from '../json.ts';
import {nativeSingleMax} from '../native-single.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {createForgeEngineResource, runtimeResourceFileName, writeForgeEngineResource} from '../runtime-resources.ts';

/** 与现有属性档案应用器相同的三组属性，只接受真源里实际存在的数值字段。 */
export const weaponPropertyProfileFields = [
    'Archetype.ShotDelay',
    'Archetype.HipFireSpread',
    'Archetype.AimSpread',
    'Archetype.ShotgunConeSize',
    'Recoil.horizontalScale.Min',
    'Recoil.verticalScale.Min',
    'Recoil.spring',
    'Recoil.power.Min'
] as const;
export type WeaponPropertyProfileField = (typeof weaponPropertyProfileFields)[number];
/** 每个字段在 `native-schema.json` 里的原生类型；`validateWeaponPropertyProfiles` 逐项核对它与真源一致。 */
export const weaponPropertyProfileFieldTypes: Readonly<Record<WeaponPropertyProfileField, 'Single' | 'Int32'>> = {
    'Archetype.ShotDelay': 'Single',
    'Archetype.HipFireSpread': 'Single',
    'Archetype.AimSpread': 'Single',
    'Archetype.ShotgunConeSize': 'Int32',
    'Recoil.horizontalScale.Min': 'Single',
    'Recoil.verticalScale.Min': 'Single',
    'Recoil.spring': 'Single',
    'Recoil.power.Min': 'Single'
};
export interface WeaponPropertyProfile {
    id: string;
    name: string;
    values: Record<WeaponPropertyProfileField, number>;
}
export interface WeaponPropertyProfileProject {
    propertyProfiles?: WeaponPropertyProfile[];
}
/** 一件武器最多的档案数：宽松的工程上限，不是平衡限制。 */
export const weaponPropertyProfileLimit = 256;
export const weaponPropertyProfileNameLength = 128;
const idPattern = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const int32 = {min: -2147483648, max: 2147483647};

/** 原生类型能存下这个数：Single 是有限的 32 位浮点范围（可以是负数、0），Int32 还得是整数。不比原生类型更窄。 */
export function weaponPropertyProfileValueValid(field: WeaponPropertyProfileField, value: unknown): value is number {
    if (typeof value !== 'number' || !Number.isFinite(value)) return false;
    return weaponPropertyProfileFieldTypes[field] === 'Int32'
        ? Number.isInteger(value) && value >= int32.min && value <= int32.max
        : Math.abs(value) <= nativeSingleMax;
}
/** 新档案的 id：全局唯一（模组按 id 认资源），与名字无关，改名不换身份。 */
export function newWeaponPropertyProfileId(): string {
    return 'profile-' + crypto.randomUUID();
}

/** 一条结构问题：`index` 是第几个档案，`field` 是哪一项数值。 */
type WeaponPropertyProfileIssue =
    | {code: 'list'}
    | {code: 'shape' | 'id' | 'idDuplicate' | 'name' | 'nameDuplicate' | 'values'; index: number}
    | {code: 'value'; index: number; field: WeaponPropertyProfileField};
/** 只拒绝游戏读不了或身份不成立的档案：列表形状、id、名字重复、缺字段或多字段、原生类型存不下的数。 */
export function weaponPropertyProfileIssues(value: unknown): WeaponPropertyProfileIssue[] {
    if (!Array.isArray(value) || value.length > weaponPropertyProfileLimit) return [{code: 'list'}];
    const issues: WeaponPropertyProfileIssue[] = [],
        ids = new Set<string>(),
        names = new Set<string>();
    value.forEach((profile: unknown, index) => {
        if (!isRecord(profile) || Object.keys(profile).some(key => !['id', 'name', 'values'].includes(key))) {
            issues.push({code: 'shape', index});
            return;
        }
        if (typeof profile.id !== 'string' || !idPattern.test(profile.id)) issues.push({code: 'id', index});
        else if (ids.has(profile.id)) issues.push({code: 'idDuplicate', index});
        else ids.add(profile.id);
        const name = typeof profile.name === 'string' ? profile.name.trim() : '';
        if (!name || typeof profile.name !== 'string' || profile.name.length > weaponPropertyProfileNameLength || profile.name !== name)
            issues.push({code: 'name', index});
        else if (names.has(name)) issues.push({code: 'nameDuplicate', index});
        else names.add(name);
        const values = profile.values;
        if (
            !isRecord(values) ||
            Object.keys(values).length !== weaponPropertyProfileFields.length ||
            weaponPropertyProfileFields.some(field => !Object.hasOwn(values, field))
        ) {
            issues.push({code: 'values', index});
            return;
        }
        for (const field of weaponPropertyProfileFields) if (!weaponPropertyProfileValueValid(field, values[field])) issues.push({code: 'value', index, field});
    });
    return issues;
}

export function validateWeaponPropertyProfiles(value: unknown, schema: NativeSchemaFile): asserts value is WeaponPropertyProfile[] {
    for (const path of weaponPropertyProfileFields) {
        const [type, ...parts] = path.split('.');
        let fields = schema.types[type]?.fields,
            field;
        for (const part of parts) {
            field = fields?.find(row => row.name === part);
            if (!field) throw Error(t('workshop.profiles.problem.unknownField', {field: path}));
            fields = schema.classes[field.type]?.fields;
        }
        if (field?.kind !== 'scalar' || field.type !== weaponPropertyProfileFieldTypes[path])
            throw Error(t('workshop.profiles.problem.unknownField', {field: path}));
    }
    const issue = weaponPropertyProfileIssues(value)[0];
    if (issue)
        throw Error(
            issue.code === 'list'
                ? t('workshop.profiles.problem.list', {count: weaponPropertyProfileLimit})
                : t('workshop.profiles.problem.invalid', {index: issue.index + 1})
        );
}

async function weaponPropertyProfileResources(project: WeaponPropertyProfileProject, schema: NativeSchemaFile) {
    const profiles = project.propertyProfiles ?? [];
    validateWeaponPropertyProfiles(profiles, schema);
    return Promise.all(
        profiles.map(profile => createForgeEngineResource('weapon-profile:' + profile.id, 'profile', {name: profile.name, values: profile.values}))
    );
}

export async function weaponPropertyProfileFiles(project: WeaponPropertyProfileProject, schema: NativeSchemaFile, pluginFolder: string) {
    const files: Record<string, string> = {};
    for (const resource of await weaponPropertyProfileResources(project, schema))
        files[pluginFolder + '/' + runtimeResourceFileName(resource.reference)] = writeForgeEngineResource(resource);
    return files;
}

export async function weaponPropertyProfilePickerSource(project: WeaponPropertyProfileProject, schema: NativeSchemaFile) {
    return {
        kind: 'profile' as const,
        vanillaSource: null,
        entries: (await weaponPropertyProfileResources(project, schema)).map(resource => ({
            ...resource.reference,
            name: resource.payload.name,
            nameZh: resource.payload.name
        }))
    };
}
