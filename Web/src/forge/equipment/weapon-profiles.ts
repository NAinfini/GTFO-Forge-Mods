// 武器属性档案在武器工程里的这一侧：原版值、原版常见范围、工程校验与新建档案。档案本身的字段、原生类型、
// 资源身份与导出在 forge/weapon/weapon-property-profiles.ts 一处定义；这里不另设比原生类型更窄的边界。
import {t} from '../../shared/i18n/i18n.ts';
import {isRecord, isFiniteNumber} from '../json.ts';
import {type FieldChecks} from './weapon-fields.ts';
import {usualRangeHint} from '../usual-range.ts';
import {
    newWeaponPropertyProfileId,
    weaponPropertyProfileFields,
    weaponPropertyProfileFieldTypes,
    weaponPropertyProfileIssues,
    weaponPropertyProfileLimit,
    type WeaponPropertyProfile,
    type WeaponPropertyProfileField
} from '../weapon/weapon-property-profiles.ts';

/** 档案字段在界面与文案里的短键。 */
export const weaponProfileFieldKeys: Readonly<Record<WeaponPropertyProfileField, string>> = {
    'Archetype.ShotDelay': 'shotDelay',
    'Archetype.HipFireSpread': 'hipFireSpread',
    'Archetype.AimSpread': 'aimSpread',
    'Archetype.ShotgunConeSize': 'shotgunConeSize',
    'Recoil.horizontalScale.Min': 'horizontalScale',
    'Recoil.verticalScale.Min': 'verticalScale',
    'Recoil.spring': 'spring',
    'Recoil.power.Min': 'power'
};
/** 两组：射击（原型表）与后坐力（后坐力表）。 */
export const weaponProfileGroups = [
    {key: 'firing', fields: weaponPropertyProfileFields.filter(field => field.startsWith('Archetype.'))},
    {key: 'recoil', fields: weaponPropertyProfileFields.filter(field => field.startsWith('Recoil.'))}
] as const;
export const weaponProfileFieldLabel = (field: WeaponPropertyProfileField) => t('workshop.profiles.field.' + weaponProfileFieldKeys[field]);
export const weaponProfileFieldInteger = (field: WeaponPropertyProfileField) => weaponPropertyProfileFieldTypes[field] === 'Int32';

/** 读档案字段需要的那部分目录与模板：原型表行与后坐力表。 */
interface ProfileCatalog {
    templates: readonly {kind: string; archetype: unknown}[];
    recoils: readonly Record<string, unknown>[];
}
interface ProfileTemplate {
    kind: string;
    archetype: unknown;
}

const read = (row: unknown, path: string): number | undefined => {
    let node = row;
    for (const key of path.split('.')) {
        if (!isRecord(node)) return undefined;
        node = node[key];
    }
    return isFiniteNumber(node) ? node : undefined;
};
const recoilOf = (catalog: Pick<ProfileCatalog, 'recoils'>, template: ProfileTemplate) => {
    const id = template.kind === 'weapon' && isRecord(template.archetype) ? template.archetype.RecoilDataID : undefined;
    return typeof id === 'number' ? catalog.recoils.find(row => row.persistentID === id) : undefined;
};
/** 一个档案字段在一把原版枪上的值：原型表字段读模板原型，后坐力字段读它引用的后坐力表。 */
function templateValue(catalog: Pick<ProfileCatalog, 'recoils'>, template: ProfileTemplate, field: WeaponPropertyProfileField): number | undefined {
    const [table, ...path] = field.split('.');
    return read(table === 'Archetype' ? template.archetype : recoilOf(catalog, template), path.join('.'));
}
/** 这把枪的原版值（作者没改过的游戏值），每个档案字段一格；读不到是 undefined。 */
export function weaponProfileVanillaValues(
    catalog: Pick<ProfileCatalog, 'recoils'>,
    template: ProfileTemplate
): Partial<Record<WeaponPropertyProfileField, number>> {
    return Object.fromEntries(
        weaponPropertyProfileFields.flatMap(field => {
            const value = templateValue(catalog, template, field);
            return value === undefined ? [] : [[field, value]];
        })
    );
}

const rangeCache = new WeakMap<object, Map<WeaponPropertyProfileField, {min: number; max: number}>>();
/** 全部原版射击武器在每个档案字段上的取值范围：只用来提示「超出原版常见范围」，不参与合法性。 */
function weaponProfileUsualRanges(catalog: ProfileCatalog): ReadonlyMap<WeaponPropertyProfileField, {min: number; max: number}> {
    const cached = rangeCache.get(catalog);
    if (cached) return cached;
    const ranges = new Map<WeaponPropertyProfileField, {min: number; max: number}>();
    for (const template of catalog.templates.filter(row => row.kind === 'weapon'))
        for (const field of weaponPropertyProfileFields) {
            const value = templateValue(catalog, template, field);
            if (value === undefined) continue;
            const range = ranges.get(field);
            ranges.set(field, range ? {min: Math.min(range.min, value), max: Math.max(range.max, value)} : {min: value, max: value});
        }
    rangeCache.set(catalog, ranges);
    return ranges;
}

/** 一个档案值的提示：超出原版常见范围。照常写入，不阻断。 */
export function weaponProfileValueHint(
    catalog: ProfileCatalog,
    profile: Pick<WeaponPropertyProfile, 'name'>,
    field: WeaponPropertyProfileField,
    value: number
): string | undefined {
    const range = weaponProfileUsualRanges(catalog).get(field);
    return range ? usualRangeHint(t('workshop.profiles.valueLabel', {profile: profile.name, field: weaponProfileFieldLabel(field)}), range, value) : undefined;
}

/** 工程里的档案：结构与原生类型问题挡导出，超出原版常见范围只提示。只有射击武器能带档案。 */
export function weaponProfileChecks(catalog: ProfileCatalog, template: ProfileTemplate | undefined, profiles: unknown): FieldChecks {
    const errors: string[] = [],
        warnings: string[] = [];
    if (profiles === undefined) return {errors, warnings};
    if (template && template.kind !== 'weapon') errors.push(t('workshop.profiles.problem.notWeapon'));
    const list = Array.isArray(profiles) ? profiles : [];
    const label = (index: number) => {
        const name = isRecord(list[index]) ? list[index].name : undefined;
        return typeof name === 'string' && name.trim() ? name : t('workshop.profiles.numbered', {index: index + 1});
    };
    for (const issue of weaponPropertyProfileIssues(profiles)) {
        if (issue.code === 'list') {
            errors.push(t('workshop.profiles.problem.list', {count: weaponPropertyProfileLimit}));
            continue;
        }
        const profile = label(issue.index);
        if (issue.code === 'value')
            errors.push(
                t('workshop.profiles.problem.value', {
                    profile,
                    field: weaponProfileFieldLabel(issue.field),
                    kind: t(weaponProfileFieldInteger(issue.field) ? 'workshop.validation.integer' : 'workshop.validation.numeric')
                })
            );
        else errors.push(t('workshop.profiles.problem.' + issue.code, {profile}));
    }
    if (!errors.length)
        for (const profile of profiles as WeaponPropertyProfile[])
            for (const field of weaponPropertyProfileFields) {
                const hint = weaponProfileValueHint(catalog, profile, field, profile.values[field]);
                if (hint) warnings.push(hint);
            }
    return {errors: [...new Set(errors)], warnings: [...new Set(warnings)]};
}

/** 这件作品现在导出后的值：原型字段取工程数值，后坐力取逐项改过的值（没改取原版）再乘「操控」页的后坐倍率，
 *  与导出的那一块后坐力表一致（workshop-data.ts 的 customRecoil）。 */
export function weaponProfileCurrentValues(
    catalog: Pick<ProfileCatalog, 'recoils'>,
    template: ProfileTemplate,
    state: {stats: Record<string, unknown>; recoil?: Record<string, number>}
): Partial<Record<WeaponPropertyProfileField, number>> {
    const vanilla = weaponProfileVanillaValues(catalog, template),
        values: Partial<Record<WeaponPropertyProfileField, number>> = {};
    const multiplier: Partial<Record<WeaponPropertyProfileField, string>> = {
        'Recoil.power.Min': 'RecoilScale',
        'Recoil.horizontalScale.Min': 'RecoilHorizontalScale',
        'Recoil.verticalScale.Min': 'RecoilVerticalScale'
    };
    for (const field of weaponPropertyProfileFields) {
        const [table, ...rest] = field.split('.'),
            path = rest.join('.');
        if (table === 'Archetype') {
            const value = state.stats[path];
            values[field] = isFiniteNumber(value) ? value : vanilla[field];
            continue;
        }
        const base = state.recoil?.[path] ?? vanilla[field],
            scale = multiplier[field] ? state.stats[multiplier[field]] : 1;
        values[field] = base === undefined ? undefined : base * (isFiniteNumber(scale) ? scale : 1);
    }
    return values;
}

/** 下一个没被占用的默认名字：「档案 1」「档案 2」……。 */
function nextWeaponProfileName(profiles: readonly Pick<WeaponPropertyProfile, 'name'>[]): string {
    const names = new Set(profiles.map(profile => profile.name));
    for (let index = 1; ; index++) {
        const name = t('workshop.profiles.numbered', {index});
        if (!names.has(name)) return name;
    }
}

/** 新档案：从这把枪现在在游戏里的值起步（`current` 由调用方按工程算好），读不到的一项用原版值，再读不到用 0。 */
export function createWeaponProfile(
    profiles: readonly WeaponPropertyProfile[],
    current: Partial<Record<WeaponPropertyProfileField, number>>,
    vanilla: Partial<Record<WeaponPropertyProfileField, number>>
): WeaponPropertyProfile {
    const values = Object.fromEntries(
        weaponPropertyProfileFields.map(field => [field, current[field] ?? vanilla[field] ?? 0])
    ) as WeaponPropertyProfile['values'];
    return {id: newWeaponPropertyProfileId(), name: nextWeaponProfileName(profiles), values};
}
