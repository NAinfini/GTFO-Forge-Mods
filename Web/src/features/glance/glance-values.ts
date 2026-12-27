import {formatNumber} from '../../shared/i18n/format.ts'; /** 数字的显示写法：最多 `digits` 位小数，去掉末尾的 0；按界面语言分组。 */
export function formatValue(value: number, digits = 2): string {
    if (!Number.isFinite(value)) return '—';
    return formatNumber(value, {maximumFractionDigits: digits, minimumFractionDigits: 0});
}
