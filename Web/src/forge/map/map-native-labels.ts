import {hasMessage, t} from '../../shared/i18n/i18n.ts';

// 原生数据块类型与字段在作者界面上的叫法，统一读 `mapGameUi.nativeField`。没有叫法时返回 null，
// 调用方改用不点名的那句话：检查、导出与包审阅的文案里不出现类型名、字段名或字段路径。

export function nativeTypeLabel(type: string, language?: string): string | null {
    return hasMessage('mapGameUi.nativeField.' + type, language) ? t('mapGameUi.nativeField.' + type, {}, language) : null;
}

/** 按路径最后一级的字段名找叫法；数组下标不算字段。 */
export function nativeFieldLabel(path: readonly (string | number)[], language?: string): string | null {
    const leaf = [...path].reverse().find((step): step is string => typeof step === 'string' && !/^\d+$/.test(step) && step !== '[]');
    return leaf ? nativeTypeLabel(leaf, language) : null;
}
