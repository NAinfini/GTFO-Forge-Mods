import {isFiniteNumber} from '../../forge/json.ts';
/** Application URLs contain literal string values, not automatically inferred JSON. */
export type UrlSearch = Record<string, string | string[]>;
export function parseUrlSearch(input: string): UrlSearch {
    const result: UrlSearch = {};
    for (const [key, value] of new URLSearchParams(input)) {
        if (Object.hasOwn(result, key)) {
            const previous = result[key];
            result[key] = Array.isArray(previous) ? [...previous, value] : [previous, value];
        } else Object.defineProperty(result, key, {value, writable: true, enumerable: true, configurable: true});
    }
    return result;
}
export function stringifyUrlSearch(input: Record<string, unknown>): string {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(input)) {
        if (value === undefined) continue;
        for (const part of Array.isArray(value) ? value : [value]) {
            if (typeof part === 'string' || typeof part === 'boolean' || isFiniteNumber(part)) params.append(key, String(part));
            else if (part === null) params.append(key, 'null');
            else throw new Error('URL search values must be explicit scalar strings: ' + key);
        }
    }
    const query = params.toString();
    return query ? '?' + query : '';
}
