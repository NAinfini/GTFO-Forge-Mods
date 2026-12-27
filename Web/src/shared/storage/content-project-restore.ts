import {isRecord} from '../../forge/json.ts';
import {t} from '../i18n/i18n.ts';
import {localDocumentKey} from './equipment-heads.ts';

const prefix = 'forge-content-project-restore:';
type Domain = 'enemy' | 'behavior';
interface RestoreIntent {
    version: 1;
    domain: Domain;
    request: string;
    id: string;
    revision: string;
    updatedAt: number;
}
export interface ContentProjectRestoreClaim {
    readonly key: string;
    readonly raw: string;
    readonly intent: Readonly<RestoreIntent>;
}
const unavailable = () => Error(t('workshop.backup.identityUnavailable'));
const failed = () => Error(t('workshop.backup.saveFailed'));
const validId = (value: unknown): value is string =>
    typeof value === 'string' &&
    !!value.trim() &&
    value.trim() === value &&
    value.length <= 512 &&
    !/[\u0000-\u001f\u007f-\u009f]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(value);
function storage(): Storage {
    try {
        const value = globalThis.localStorage;
        if (value) return value;
    } catch {
        /* 访问 localStorage 抛错等同不可用，下面抛出不可用错误 */
    }
    throw unavailable();
}
function read(storage: Storage, key: string): string | null {
    try {
        return storage.getItem(key);
    } catch {
        throw unavailable();
    }
}
const target = (intent: RestoreIntent) => intent.domain + ':' + localDocumentKey(intent.id);
/** Compare the complete persisted receipt, including fields JSON.stringify would drop or coerce. */
export function sameContentProjectRecord(left: unknown, right: unknown): boolean {
    const pending: [unknown, unknown, boolean?][] = [[left, right]],
        activeLeft = new Set<object>(),
        activeRight = new Set<object>();
    while (pending.length) {
        const [a, b, exit] = pending.pop()!;
        if (!a || !b || typeof a !== 'object' || typeof b !== 'object') {
            if (!Object.is(a, b)) return false;
            continue;
        }
        if (exit) {
            activeLeft.delete(a);
            activeRight.delete(b);
            continue;
        }
        const prototype = Object.getPrototypeOf(a);
        if (
            prototype !== Object.getPrototypeOf(b) ||
            (prototype !== Object.prototype && prototype !== Array.prototype && prototype !== null) ||
            Array.isArray(a) !== Array.isArray(b) ||
            activeLeft.has(a) ||
            activeRight.has(b)
        )
            return false;
        const keys = Reflect.ownKeys(a),
            other = Reflect.ownKeys(b);
        if (keys.length !== other.length || keys.some((key, index) => key !== other[index])) return false;
        activeLeft.add(a);
        activeRight.add(b);
        pending.push([a, b, true]);
        for (const key of keys) {
            const av = Object.getOwnPropertyDescriptor(a, key)!,
                bv = Object.getOwnPropertyDescriptor(b, key)!;
            if (!('value' in av) || !('value' in bv) || av.enumerable !== bv.enumerable || av.configurable !== bv.configurable || av.writable !== bv.writable)
                return false;
            pending.push([av.value, bv.value]);
        }
    }
    return true;
}
function readClaim(key: string, raw: string): ContentProjectRestoreClaim {
    let row: unknown;
    try {
        row = JSON.parse(raw);
    } catch {
        throw unavailable();
    }
    if (
        !isRecord(row) ||
        Object.keys(row).length !== 6 ||
        row.version !== 1 ||
        (row.domain !== 'enemy' && row.domain !== 'behavior') ||
        typeof row.request !== 'string' ||
        !/^[a-f0-9]{64}$/.test(row.request) ||
        !validId(row.id) ||
        !validId(row.revision) ||
        typeof row.updatedAt !== 'number' ||
        !Number.isSafeInteger(row.updatedAt) ||
        row.updatedAt < 0
    )
        throw unavailable();
    const intent: RestoreIntent = {version: 1, domain: row.domain, request: row.request, id: row.id, revision: row.revision, updatedAt: row.updatedAt};
    if (raw !== JSON.stringify(intent) || key !== prefix + target(intent)) throw unavailable();
    return {key, raw, intent};
}

export function assertContentProjectRestore(claim: ContentProjectRestoreClaim): void {
    const checked = readClaim(claim.key, claim.raw);
    if (JSON.stringify(checked.intent) !== JSON.stringify(claim.intent) || read(storage(), claim.key) !== claim.raw) throw unavailable();
}
export function readContentProjectRestoreKey(key: string): ContentProjectRestoreClaim | undefined {
    const raw = read(storage(), prefix + key);
    return raw === null ? undefined : readClaim(prefix + key, raw);
}
/** A pending target is reserved even before its package identity exists, including never-exported works. */
export function assertContentProjectRestoreKeyAvailable(key: string, claim?: ContentProjectRestoreClaim): void {
    const raw = read(storage(), prefix + key);
    if (claim) {
        assertContentProjectRestore(claim);
        if (claim.key !== prefix + key || raw !== claim.raw) throw unavailable();
    } else if (raw !== null) {
        readClaim(prefix + key, raw);
        throw failed();
    }
}
