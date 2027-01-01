// 本地工坊里的内容包身份：写在作品文件里（FORGE-FRAMEWORK §3.7）。页面存储里只剩旧版本留下、还没搬进作品的那几条。
import type {WorkIdentities} from '../desktop-host.ts';
import type {IdentityStorage} from '../host-ports.ts';
import {packIdentityOwner, packIdentityStorageKey} from './content-pack-identities.ts';

type Legacy = Pick<Storage, 'getItem' | 'removeItem' | 'key' | 'length'>;

export function desktopIdentities(host: WorkIdentities, legacy: Legacy, log: (detail: string) => void): IdentityStorage {
    const prefix = packIdentityStorageKey('');
    const legacyNames = () => Array.from({length: legacy.length}, (_, index) => legacy.key(index)).filter(name => name?.startsWith(prefix)) as string[];
    /** 这个键属于哪件作品；认不出的键没有作品可放。 */
    function ownerOf(key: string) {
        try {
            return packIdentityOwner(key);
        } catch {
            return null;
        }
    }
    function stored(key: string): string | null {
        const owner = ownerOf(key);
        return owner && host.get(owner, key);
    }
    /** 把一条旧身份搬进它的作品文件；作品还没有文件时原样留着。 */
    function moveIn(name: string): void {
        const key = name.slice(prefix.length),
            owner = ownerOf(key),
            old = legacy.getItem(name);
        if (!owner || old === null) return;
        try {
            if (host.get(owner, key) !== null || host.set(owner, key, old)) legacy.removeItem(name);
        } catch (error) {
            log(`identity ${key} stays in page storage: ${error instanceof Error ? error.message : String(error)}`);
        }
    }
    for (const name of legacyNames()) moveIn(name);
    return {
        getItem(name) {
            const value = stored(name.slice(prefix.length));
            if (value !== null) return value;
            const old = legacy.getItem(name);
            if (old !== null) moveIn(name);
            return old;
        },
        setItem(name, value) {
            const key = name.slice(prefix.length);
            host.set(packIdentityOwner(key), key, value);
            legacy.removeItem(name);
        },
        removeItem(name) {
            const key = name.slice(prefix.length),
                owner = ownerOf(key);
            if (owner) host.remove(owner, key);
            legacy.removeItem(name);
        },
        entries: () => [
            ...new Map([
                ...legacyNames().map(name => [name, legacy.getItem(name) ?? ''] as const),
                ...host.entries().map(([key, value]) => [prefix + key, value] as const)
            ])
        ]
    };
}
