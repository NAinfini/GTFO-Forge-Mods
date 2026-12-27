import {packIdPattern, contentPackVersionPattern, parseStableContentId} from './content-identity.ts';
import {dependencyNamePattern} from './content-identity.ts';
import {forgeBaseDependencies, forgeRelease} from './forge-release.ts';
import {runtimeFields} from './runtime-fields.ts';

/** Thunderstore's immutable published identity/version. This is not an archive or DLL hash. */
export interface ExtraDependencyLock {
    readonly package: string;
    readonly version: string;
}
export const extraDependencyPin = (lock: ExtraDependencyLock) => lock.package + '-' + lock.version;
function invalid(detail: string): never {
    throw Error('content-invalid: extra dependency ' + detail);
}
const reserved = () =>
    new Set(
        [...forgeBaseDependencies.map(pin => dependencyNamePattern.exec(pin)![1]), ...forgeRelease.packages.map(row => row.packageName)].map(name =>
            name.toLowerCase()
        )
    );
/** Read the classification only from the verified owner identity. A content edge cannot be exempted. */
export function readExtraDependencyLocks(
    value: unknown,
    owner: string,
    dependencies: readonly string[],
    references: readonly string[] = []
): ExtraDependencyLock[] {
    if (value === undefined) return [];
    if (!Array.isArray(value) || value.length > 64) invalid('locks');
    const names = new Set<string>(),
        release = reserved();
    return value.map(row => {
        runtimeFields(row, ['package', 'version'], 'extra dependency lock');
        if (
            typeof row.package !== 'string' ||
            packIdPattern.exec(row.package)?.[0] !== row.package ||
            typeof row.version !== 'string' ||
            contentPackVersionPattern.exec(row.version)?.[0] !== row.version
        )
            invalid('identity');
        const key = row.package.toLowerCase(),
            lock = {package: row.package, version: row.version};
        if (
            key === owner.toLowerCase() ||
            release.has(key) ||
            names.has(key) ||
            !dependencies.includes(extraDependencyPin(lock)) ||
            references.some(reference => parseStableContentId(reference)?.pack.toLowerCase() === key)
        )
            invalid(row.package);
        names.add(key);
        return lock;
    });
}
export function mergeExtraDependencyLocks(...groups: readonly (readonly ExtraDependencyLock[])[]): ExtraDependencyLock[] {
    const locks = new Map<string, ExtraDependencyLock>();
    for (const row of groups.flat()) {
        const key = row.package.toLowerCase(),
            old = locks.get(key);
        if (old && (old.package !== row.package || old.version !== row.version)) invalid('conflict ' + row.package);
        locks.set(key, {...row});
    }
    if (locks.size > 64) invalid('locks');
    return [...locks.values()].sort((a, b) => (a.package < b.package ? -1 : a.package > b.package ? 1 : 0));
}
/** User additions that duplicate an actual required pin remain required, never an exemption. */
export function authorExtraDependencyLocks(
    pins: readonly string[],
    owner: string,
    dependencies: readonly string[],
    required: readonly string[] = []
): ExtraDependencyLock[] {
    const rows = pins
        .filter(pin => !required.includes(pin))
        .map(pin => {
            const match = dependencyNamePattern.exec(pin);
            if (!match || match[0] !== pin) invalid('pin');
            return {package: match[1], version: pin.slice(match[1].length + 1)};
        });
    return readExtraDependencyLocks(mergeExtraDependencyLocks(rows), owner, dependencies);
}
