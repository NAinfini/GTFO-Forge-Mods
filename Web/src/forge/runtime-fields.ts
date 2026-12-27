import {isRecord} from './json.ts';
// Shape checks shared by the runtime contract readers. No imports: small readers (behavior references, sounds, images) use them
// without loading the registry and graph schema that runtime-schema.ts validates manifests with.
export const runtimeOrder = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
export function requireRuntime(ok: unknown, message: string): asserts ok {
    if (!ok) throw new Error(message);
}
export function runtimeFields(
    value: unknown,
    required: readonly string[],
    path: string,
    optional: readonly string[] = []
): asserts value is Record<string, unknown> {
    requireRuntime(isRecord(value), `Invalid runtime object: ${path}`);
    const keys = Object.keys(value);
    for (const key of keys) requireRuntime(required.includes(key) || optional.includes(key), `Unknown runtime field: ${path}.${key}`);
    for (const key of required) requireRuntime(Object.hasOwn(value, key), `Missing runtime field: ${path}.${key}`);
}
export function runtimeText(value: unknown, path: string): asserts value is string {
    requireRuntime(
        typeof value === 'string' && value.trim() === value && value.length > 0 && value.length <= 256 && !/[\u0000-\u001f\u007f]/.test(value),
        `Invalid runtime text: ${path}`
    );
}
export function runtimeStrings(value: unknown, path: string): asserts value is string[] {
    requireRuntime(Array.isArray(value) && value.length <= 2048, `Invalid runtime list: ${path}`);
    for (const item of value) runtimeText(item, path);
    requireRuntime(new Set(value).size === value.length, `Duplicate runtime list member: ${path}`);
}
