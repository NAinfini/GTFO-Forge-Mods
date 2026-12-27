import * as React from 'react';
import {getLanguage, languageTag, onLanguageChange, t} from '../i18n/i18n.ts';

// 作品卡（§2.3 / §4.1）：真实缩略图（作品自己的截图，没有时用它所基于的原版图，都没有时用类别色底和工坊图标）、
// 类别色徽章、相对时间、问题数，悬停或聚焦时右上角出现 ⋯。整张卡是一个链接；⋯ 在链接外面，不嵌套交互元素。

const units: readonly [Intl.RelativeTimeFormatUnit, number][] = [
    ['second', 60],
    ['minute', 60],
    ['hour', 24],
    ['day', 7],
    ['week', 4.35],
    ['month', 12],
    ['year', Infinity]
];

/** 「2 小时前」「昨天」：按当前语言写的相对时间；不足 45 秒写「刚刚」。`then` 晚于 `now` 时按 `now` 算。 */
export function relativeTime(then: number, now: number, locale: string): string {
    const format = new Intl.RelativeTimeFormat(locale, {numeric: 'auto'});
    let value = Math.max(0, (now - then) / 1000);
    if (value < 45) return t('sharedUi.justNow');
    for (const [unit, size] of units) {
        if (value < size) return format.format(-Math.round(value), unit);
        value /= size;
    }
    return format.format(-Math.round(value), 'year');
}

/** 当前语言的 BCP 47 标签，随语言切换重画。 */
export function useLocaleTag(): string {
    const language = React.useSyncExternalStore(onLanguageChange, getLanguage, getLanguage);
    return languageTag(language);
}
