import {sha256Bytes} from './lib/hash.ts';
import {isRecord} from './json.ts';
import {resourceCheck} from './resource-offline-errors.ts';

/** Loader names describe evidence; they do not authorize arbitrary code execution. */
export interface NativeResourceLocator {
    namespace: string;
    loader: string;
    bundle: string | null;
    resourceName: string;
}

export function resourceScalarText(value: unknown): value is string {
    if (typeof value !== 'string' || !value.trim() || value.length > 2048 || /[\x00-\x1f\x7f]/.test(value)) return false;
    // TextEncoder replaces lone surrogates; reject them to keep C# and TS byte-identical.
    for (let i = 0; i < value.length; i++) {
        const code = value.charCodeAt(i);
        if (code >= 0xd800 && code <= 0xdbff) {
            const next = value.charCodeAt(++i);
            if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
        } else if (code >= 0xdc00 && code <= 0xdfff) return false;
    }
    return true;
}

export function validateNativeResourceLocator(value: unknown): asserts value is NativeResourceLocator {
    resourceCheck(isRecord(value), 'Expected a native locator', ['locator']);
    const fields = ['namespace', 'loader', 'bundle', 'resourceName'];
    resourceCheck(Object.keys(value).length === fields.length && Object.keys(value).every(key => fields.includes(key)), 'Unexpected native locator fields', [
        'locator'
    ]);
    for (const field of fields) {
        resourceCheck(
            (field === 'bundle' && value[field] === null) || resourceScalarText(value[field]),
            'Expected a nonempty Unicode scalar string or an explicit optional null',
            ['locator', field]
        );
    }
}

/** ASCII domain prefix, then four UInt32-BE length-prefixed UTF-8 fields.
 * Null uses FFFFFFFF. No trim, case folding, slash replacement, decoding or Unicode normalization.
 * Revision, child selection, quality tier, load-route shard and consumer domain are outside identity. */
export function encodeNativeResourceLocator(locator: NativeResourceLocator): Uint8Array<ArrayBuffer> {
    validateNativeResourceLocator(locator);
    const encoder = new TextEncoder(),
        prefix = encoder.encode('forge.native.asset\0');
    const fields = [locator.namespace, locator.loader, locator.bundle, locator.resourceName].map(value => (value === null ? null : encoder.encode(value)));
    const bytes = new Uint8Array(prefix.length + fields.reduce((size, field) => size + 4 + (field?.length ?? 0), 0));
    bytes.set(prefix);
    const view = new DataView(bytes.buffer);
    let offset = prefix.length;
    for (const field of fields) {
        view.setUint32(offset, field === null ? 0xffffffff : field.length, false);
        offset += 4;
        if (field !== null) {
            bytes.set(field, offset);
            offset += field.length;
        }
    }
    return bytes;
}

export async function deriveNativeResourceId(locator: NativeResourceLocator): Promise<string> {
    const hash = await sha256Bytes(encodeNativeResourceLocator(locator));
    return 'forge.native.asset:' + hash;
}
