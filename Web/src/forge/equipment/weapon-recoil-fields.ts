import {nativeNumberProblem, pairReversedHint, weaponFields, weaponField, weaponFieldText, type FieldChecks} from './weapon-fields.ts';
import {usualRange, usualRangeHint} from '../usual-range.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {isRecord, isFiniteNumber} from '../json.ts';

/** 「展开原版后坐力」能逐项改的 RecoilDataBlock 字段；path 与 `catalog/authoring/object-fields.json` 里 Recoil 块的 path 逐字一致。
 *
 *  作者值只存改过的项（path → 值）。导出时复制这把枪原版引用的那一块，先写这些值，再乘五个后坐倍率，
 *  一把枪只导出一块（`workshop-data.ts` 的 `customRecoil`）。`horizontalScale` 两端可以是负数（向左），不设下限。 */
export interface WeaponRecoilField {
    path: string;
    group: string;
    warnMin?: number;
    warnMax?: number;
}
let recoilFields: readonly WeaponRecoilField[] | undefined;
export const weaponRecoilFields = (): readonly WeaponRecoilField[] =>
    (recoilFields ??= weaponFields()
        .filter(field => field.editor.surface === 'recoil')
        .map(field => ({path: field.path, group: field.editor.group!, warnMin: field.warnMin, warnMax: field.warnMax})));

type WeaponRecoilValues = Record<string, number>;
const weaponRecoilPairs = [
    ['power', 'power.Min', 'power.Max'],
    ['horizontal', 'horizontalScale.Min', 'horizontalScale.Max'],
    ['vertical', 'verticalScale.Min', 'verticalScale.Max']
] as const;

export const weaponRecoilLabel = (path: string) => weaponFieldText(weaponField('weapon.Recoil.' + path));

/** 一块后坐力表里某个 path 的值；读不到或不是数字就是 undefined。 */
export function weaponRecoilValue(block: unknown, path: string): number | undefined {
    let node: unknown = block;
    for (const key of path.split('.')) {
        if (!isRecord(node)) return undefined;
        node = node[key];
    }
    return isFiniteNumber(node) ? node : undefined;
}

/** 一条作者值能不能写：只有 Single 存不下的数才拒绝。 */
export function weaponRecoilValueProblem(field: WeaponRecoilField, value: unknown): string | undefined {
    return nativeNumberProblem(weaponRecoilLabel(field.path), 'number', value);
}

/** 一条作者值的提示：超出原版常见范围，或成对的下限大于上限。原生 `MinMaxValue.GetRandom` 就是
 *  `Random.Range(Min, Max)`（GameAssembly RVA 0x19833D0），反着填照样取两端之间的随机数，所以只提示。
 *  另一端没改时按原版块的值比较。 */
function weaponRecoilValueHints(field: WeaponRecoilField, value: unknown, values?: WeaponRecoilValues, original?: unknown): string[] {
    const hints: string[] = [],
        usual = usualRangeHint(weaponRecoilLabel(field.path), usualRange(field), value);
    if (usual) hints.push(usual);
    const pair = weaponRecoilPairs.find(([, min, max]) => field.path === min || field.path === max);
    if (pair && typeof value === 'number') {
        const [group, min, max] = pair;
        const lower = field.path === min ? value : (values?.[min] ?? weaponRecoilValue(original, min)),
            upper = field.path === max ? value : (values?.[max] ?? weaponRecoilValue(original, max));
        if (lower !== undefined && upper !== undefined && lower > upper) hints.push(pairReversedHint(t(`workshop.recoil.row.${group}`)));
    }
    return hints;
}

/** 工程里的逐项后坐力：未知 path 与存不下的数挡住导出，其余只提示；`original` 是这把枪原版引用的后坐力块。 */
export function weaponRecoilChecks(values: WeaponRecoilValues | undefined, original?: unknown): FieldChecks {
    const errors: string[] = [],
        warnings: string[] = [];
    for (const [path, value] of Object.entries(values ?? {})) {
        const field = weaponRecoilFields().find(row => row.path === path);
        if (!field) {
            errors.push(t('workshop.validation.unknownField', {key: 'recoil.' + path}));
            continue;
        }
        const problem = weaponRecoilValueProblem(field, value);
        if (problem) errors.push(problem);
        else warnings.push(...weaponRecoilValueHints(field, value, values, original));
    }
    return {errors: [...new Set(errors)], warnings: [...new Set(warnings)]};
}

/** 写回一条值：`undefined` 去掉这一项，全空就是 undefined（工程里不留空表）。 */
export function withRecoilValue(values: WeaponRecoilValues | undefined, path: string, value: number | undefined): WeaponRecoilValues | undefined {
    const next = {...values};
    if (value === undefined) delete next[path];
    else next[path] = value;
    return Object.keys(next).length ? next : undefined;
}
