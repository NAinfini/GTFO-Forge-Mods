import {languageTag, t} from './i18n.ts';

const formats = new Map<string, Intl.NumberFormat>();

/** Formats a number in the site language (never the browser's), reusing one Intl formatter per language and option set. */
export function formatNumber(value: number, options?: Intl.NumberFormatOptions): string {
    const locale = languageTag(),
        key = locale + JSON.stringify(options ?? null);
    let format = formats.get(key);
    if (!format) {
        format = new Intl.NumberFormat(locale, options);
        formats.set(key, format);
    }
    return format.format(value);
}

const byteUnits = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
/** A byte count in binary units with the site language's digits: one decimal below 10 of a unit, none above. */
export function formatBytes(bytes: number): string {
    let unit = 0;
    while (bytes >= 1024 && unit < byteUnits.length - 1) {
        bytes /= 1024;
        unit++;
    }
    return formatNumber(bytes, {maximumFractionDigits: unit && bytes < 10 ? 1 : 0}) + ' ' + byteUnits[unit];
}
/** 一段声音多长：一分钟以内写成秒（十秒以内带一位小数，再短也不写成 0），更长的写成分:秒。 */
export const formatSeconds = (value: number) =>
    value < 60
        ? t('common.seconds', {value: value < 10 ? Math.max(0.1, value).toFixed(1) : Math.round(value)})
        : `${Math.floor(value / 60)}:${String(Math.floor(value % 60)).padStart(2, '0')}`;
