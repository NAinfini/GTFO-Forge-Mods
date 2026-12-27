import {isRecord} from '../../forge/json.ts';
import {readStoredPackIdentity, type StoredPackIdentity} from '../../forge/content-identity.ts';
export {readStoredPackIdentity, readPublicationPackIdentity, type StoredPackIdentity} from '../../forge/content-identity.ts';
import {t} from '../i18n/i18n.ts';
import {
    assertContentProjectRestore,
    assertContentProjectRestoreKeyAvailable,
    readContentProjectRestoreKey,
    type ContentProjectRestoreClaim
} from './content-project-restore.ts';
export type PackIdentityRead = {status: 'missing'} | {status: 'found'; identity: StoredPackIdentity} | {status: 'invalid' | 'unavailable'};
export interface WeaponPackIdentity {
    id: string;
    identity: StoredPackIdentity | null;
}
type IdentityReads = Pick<Storage, 'getItem'>;
export const packIdentityStorageKey = (key: string) => 'forge-content-pack-identity:' + key;
const samePackageIdentity = (left: StoredPackIdentity, right: StoredPackIdentity) =>
    left.team === right.team && left.name === right.name && left.entry === right.entry && left.version === right.version;

export function readPackIdentity(key: string, provided?: IdentityReads): PackIdentityRead {
    let text: string | null;
    try {
        const storage = provided ?? globalThis.localStorage;
        if (!storage) throw Error('Local storage unavailable');
        text = storage.getItem(packIdentityStorageKey(key));
    } catch {
        return {status: 'unavailable'};
    }
    if (text === null) return {status: 'missing'};
    try {
        return {status: 'found', identity: readStoredPackIdentity(JSON.parse(text))};
    } catch {
        return {status: 'invalid'};
    }
}

/** A standalone work owns the entire package root, including metadata and source files.
 * Different entries, versions or casing cannot make sharing that root safe. */
export function assertContentPackIdentitiesAvailable(incoming: readonly {key: string; identity: StoredPackIdentity}[]): void {
    if (!incoming.length) return;
    const storage = globalThis.localStorage,
        prefix = packIdentityStorageKey('');
    const contentKey = (key: string) => /^(weapon|enemy|behavior|room|rundown|level):/.test(key.slice(prefix.length));
    if (!storage || !Number.isSafeInteger(storage.length) || storage.length < 0 || typeof storage.key !== 'function')
        throw Error(t('workshop.backup.identityUnavailable'));
    const owned = new Set<string>(),
        packages = new Set<string>();
    const packageKey = (identity: StoredPackIdentity) => (identity.team + '-' + identity.name).toLowerCase();
    for (const row of incoming) {
        const identity = readStoredPackIdentity(row.identity),
            key = packIdentityStorageKey(row.key),
            pack = packageKey(identity);
        if (!key.startsWith(prefix) || !contentKey(key) || owned.has(key) || packages.has(pack)) throw Error(t('workshop.backup.identityCollision'));
        owned.add(key);
        packages.add(pack);
    }
    // Include reserved/orphan keys from interrupted recovery, not just visible documents.
    for (let index = 0; index < storage.length; index++) {
        const key = storage.key(index);
        if (!key?.startsWith(prefix) || !contentKey(key) || owned.has(key)) continue;
        const saved = readPackIdentity(key.slice(packIdentityStorageKey('').length), storage);
        if (saved.status !== 'found') throw Error(t('workshop.backup.identityUnavailable'));
        if (packages.has(packageKey(saved.identity))) throw Error(t('workshop.backup.identityCollision'));
    }
}

/** Save and read back the exact identity. A failed write cannot bless an export. */
export function writePackIdentity(key: string, identity: StoredPackIdentity, claim?: ContentProjectRestoreClaim): void {
    const storage = globalThis.localStorage;
    if (!storage) throw Error('Local storage unavailable');
    const previous = readPackIdentity(key, storage);
    if (previous.status === 'invalid' || previous.status === 'unavailable') throw Error(t('workshop.backup.identityUnavailable'));
    const checked = readStoredPackIdentity(identity);
    const pending = claim ? undefined : readContentProjectRestoreKey(key);
    if (pending) {
        // A visible, interrupted restore can still export its unchanged identity. This grants no write or adoption.
        const expected = JSON.stringify(checked),
            verify = () => {
                assertContentProjectRestore(pending);
                let raw: string | null;
                try {
                    raw = storage.getItem(packIdentityStorageKey(key));
                } catch {
                    throw Error(t('workshop.backup.identityUnavailable'));
                }
                if (raw !== expected) throw Error(t('workshop.backup.identityUnavailable'));
                assertContentProjectRestore(pending);
            };
        verify();
        assertContentPackIdentitiesAvailable([{key, identity: checked}]);
        verify();
        return;
    }
    assertContentProjectRestoreKeyAvailable(key, claim);
    if (/^(weapon|enemy|behavior|room|rundown|level):/.test(key)) assertContentPackIdentitiesAvailable([{key, identity: checked}]);
    storage.setItem(packIdentityStorageKey(key), JSON.stringify(checked));
    assertContentProjectRestoreKeyAvailable(key, claim);
    const saved = readPackIdentity(key, storage);
    if (saved.status !== 'found' || !samePackageIdentity(saved.identity, checked) || JSON.stringify(saved.identity) !== JSON.stringify(checked))
        throw Error('Package identity was not retained');
}

/** An explicit null records that this work has never saved an export identity. */
export function readWeaponPackIdentities(value: unknown, weaponIds: readonly string[] | undefined): WeaponPackIdentity[] {
    if (!weaponIds || !Array.isArray(value) || value.length !== weaponIds.length) throw Error('INVALID_BACKUP');
    return value.map((row, index) => {
        if (!isRecord(row) || row.id !== weaponIds[index] || !Object.hasOwn(row, 'identity')) throw Error('INVALID_BACKUP');
        try {
            return {id: weaponIds[index], identity: row.identity === null ? null : readStoredPackIdentity(row.identity)};
        } catch {
            throw Error('INVALID_BACKUP');
        }
    });
}

/** A new document must not adopt or overwrite a key belonging to another work. */
export function assertPackIdentityKeyAvailable(key: string, claim?: ContentProjectRestoreClaim): void {
    const storage = globalThis.localStorage;
    if (!storage) throw Error('Local storage unavailable');
    assertContentProjectRestoreKeyAvailable(key, claim);
    if (storage.getItem(packIdentityStorageKey(key)) !== null) throw Error('Package identity key already exists');
}

/** Install and confirm the identity before the new IDB document can appear.
 *  Later failures keep these bytes: an identity without a document is safe; the reverse would change a published ID. */
export function installRestoredPackIdentity(key: string, identity: StoredPackIdentity, claim?: ContentProjectRestoreClaim): void {
    const checked = readStoredPackIdentity(identity);
    assertPackIdentityKeyAvailable(key, claim);
    writePackIdentity(key, checked, claim);
    const restored = readPackIdentity(key);
    if (restored.status !== 'found' || !samePackageIdentity(restored.identity, checked) || restored.identity.displayName !== checked.displayName)
        throw Error('Package identity was not retained');
}
