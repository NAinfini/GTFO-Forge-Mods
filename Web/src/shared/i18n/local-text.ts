import {getLanguage, localized, t} from './i18n.ts';

/** Display text that is never written per language in code. A string is a locale key; the other forms carry what a key cannot:
 *  `raw` text that is the same in every language (a native name), `data` a per-language record from a data file (with an optional
 *  key for languages the data lacks), and a key with parameters that are themselves texts. */
export type LocalText =
    | string
    | {raw: string}
    | {data: Readonly<Record<string, string | undefined>>; key?: string}
    | {key: string; params: Readonly<Record<string, LocalText>>};

export function localText(value: LocalText, locale?: string): string {
    if (typeof value === 'string') return t(value, {}, locale);
    if ('raw' in value) return value.raw;
    if ('data' in value) {
        const code = locale ?? getLanguage(),
            own = value.data[code];
        return own ?? (value.key ? t(value.key, {}, code) : localized(value.data, code));
    }
    return t(value.key, Object.fromEntries(Object.entries(value.params).map(([name, part]) => [name, localText(part, locale)])), locale);
}
