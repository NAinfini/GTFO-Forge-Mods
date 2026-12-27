import {t} from '../shared/i18n/i18n.ts';
import {formatNumber} from '../shared/i18n/format.ts';

/** 原版常见范围：只描述原版会用到的取值，超出照样写进游戏，只给一句不阻断的提示（合同 §1.1「不替作者做主」）。
 *  硬边界是原生类型（Single / Int32）或读取器的真实上限，由各编辑器自己的校验负责，不在这里。 */
interface UsualRange {
    min?: number | null;
    max?: number | null;
}

/** 统一字段数据把常见范围写在 `warnMin` / `warnMax`，旁边的 `min` / `max` 是硬边界。 */
export const usualRange = (field: {warnMin?: number | null; warnMax?: number | null}): UsualRange => ({min: field.warnMin, max: field.warnMax});

const hintNumber = (value: number) => formatNumber(value, {useGrouping: false, maximumSignificantDigits: 9});

/** 超出常见范围时返回一句提示；在范围内、没有常见范围或不是有限数时是 undefined。
 *  `label` 给了就点名字段（汇总在一处的提示列表）；不给时提示紧贴在那个输入框下面，不必重复字段名。 */
export function usualRangeHint(label: string | undefined, range: UsualRange, value: unknown): string | undefined {
    if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
    if (range.min != null && value < range.min) {
        const params = {label, value: hintNumber(value), min: hintNumber(range.min)};
        return label === undefined ? t('common.usualRange.below', params) : t('common.usualRange.belowNamed', params);
    }
    if (range.max != null && value > range.max) {
        const params = {label, value: hintNumber(value), max: hintNumber(range.max)};
        return label === undefined ? t('common.usualRange.above', params) : t('common.usualRange.aboveNamed', params);
    }
    return undefined;
}
