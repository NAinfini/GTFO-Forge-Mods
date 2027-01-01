import {isRecord} from '../../forge/json.ts';
import {readStoredPackIdentity, type StoredPackIdentity} from '../../forge/content-identity.ts';
export {readStoredPackIdentity, readPublicationPackIdentity, type StoredPackIdentity} from '../../forge/content-identity.ts';
import {t} from '../i18n/i18n.ts';
import {identityStorage, type IdentityStorage} from '../host-ports.ts';
import {localDocumentKey} from './equipment-heads.ts';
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
type IdentityReads = Pick<IdentityStorage, 'getItem'>;
export const packIdentityStorageKey = (key: string) => 'forge-content-pack-identity:' + key;
const samePackageIdentity = (left: StoredPackIdentity, right: StoredPackIdentity) =>
    left.team === right.team && left.name === right.name && left.entry === right.entry && left.version === right.version;

export function readPackIdentity(key: string, provided?: IdentityReads): PackIdentityRead {
    let text: string | null;
    try {
        const storage = provided ?? identityStorage();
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
    const storage = identityStorage(),
        prefix = packIdentityStorageKey('');
    const contentKey = (key: string) => /^(weapon|enemy|behavior|room|rundown|level):/.test(key.slice(prefix.length));
    let stored: Map<string, string>;
    try {
        stored = new Map(storage.entries());
    } catch (error) {
        throw Error(t('workshop.backup.identityUnavailable'), {cause: error});
    }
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
    for (const key of stored.keys()) {
        if (!key.startsWith(prefix) || !contentKey(key) || owned.has(key)) continue;
        const saved = readPackIdentity(key.slice(prefix.length), {getItem: name => stored.get(name) ?? null});
        if (saved.status !== 'found') throw Error(t('workshop.backup.identityUnavailable'));
        if (packages.has(packageKey(saved.identity))) throw Error(t('workshop.backup.identityCollision'));
    }
}

/** Save and read back the exact identity. A failed write cannot bless an export. */
export function writePackIdentity(key: string, identity: StoredPackIdentity, claim?: ContentProjectRestoreClaim): void {
    const storage = identityStorage();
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
    const storage = identityStorage();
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

/** A level's own behaviour is published under its Rundown's document key, the level and the behaviour. */
export const hostedPackIdentityKey = (owner: string, behavior: string) => 'behavior:hosted:' + JSON.stringify([owner, behavior]);

/** What a backup carries for one Rundown's own behaviours: everything of the key but the Rundown's id, which a restore renames. */
export interface HostedPackIdentity {
    level: string;
    behavior: string;
    identity: StoredPackIdentity;
}
/** One list per id, read from the stored identities once however many Rundowns there are. */
export function readHostedPackIdentities(rundownIds: readonly string[]): HostedPackIdentity[][] {
    const prefix = packIdentityStorageKey('behavior:hosted:'),
        rows = new Map<string, HostedPackIdentity[]>(rundownIds.map(id => [id, []]));
    try {
        for (const [name, text] of identityStorage().entries()) {
            if (!name.startsWith(prefix)) continue;
            const list = rows.get(packIdentityOwner(name.slice(packIdentityStorageKey('').length)).id);
            if (!list) continue;
            const [owner, behavior] = JSON.parse(name.slice(prefix.length)) as [string, string];
            list.push({level: (JSON.parse(owner) as [string, string])[1], behavior, identity: readStoredPackIdentity(JSON.parse(text))});
        }
    } catch (error) {
        throw Error(t('workshop.backup.identityUnavailable'), {cause: error});
    }
    return rundownIds.map(id => rows.get(id)!);
}
export function readBackupHostedIdentities(value: unknown, rundowns: number): HostedPackIdentity[][] {
    if (value === undefined) return Array.from({length: rundowns}, () => []);
    if (!Array.isArray(value) || value.length !== rundowns) throw Error('INVALID_BACKUP');
    return value.map(rows => {
        if (!Array.isArray(rows)) throw Error('INVALID_BACKUP');
        return rows.map(row => {
            if (!isRecord(row) || typeof row.level !== 'string' || typeof row.behavior !== 'string') throw Error('INVALID_BACKUP');
            try {
                return {level: row.level, behavior: row.behavior, identity: readStoredPackIdentity(row.identity)};
            } catch {
                throw Error('INVALID_BACKUP');
            }
        });
    });
}
/** Gives a restored Rundown its behaviours' identities. A package name another work holds stays with that work
 *  (the original is still here beside this copy), so the copy gets none. */
export function installHostedPackIdentities(rundownId: string, rows: readonly HostedPackIdentity[]): void {
    for (const row of rows) {
        const key = hostedPackIdentityKey(JSON.stringify([localDocumentKey(rundownId), row.level]), row.behavior);
        try {
            assertContentPackIdentitiesAvailable([{key, identity: row.identity}]);
        } catch (error) {
            if ((error as Error).message !== t('workshop.backup.identityCollision')) throw error;
            continue;
        }
        installRestoredPackIdentity(key, row.identity);
    }
}

/** The work whose file holds this identity (`<domain>:<document key>`); a level's own behaviour belongs to its Rundown. */
export function packIdentityOwner(key: string): {kind: string; id: string} {
    const at = key.indexOf(':'),
        kind = key.slice(0, at),
        document = key.slice(at + 1);
    if (kind === 'room') return {kind, id: document};
    const hosted = kind === 'behavior' && document.startsWith('hosted:');
    // Every document key is JSON [null, id]; hosted is [JSON [Rundown document key, levelId], behaviorId].
    const part = (text: unknown, at: number): unknown => (JSON.parse(String(text)) as unknown[])[at];
    const id = hosted ? part(part(part(document.slice('hosted:'.length), 0), 0), 1) : part(document, 1);
    if (at < 1 || typeof id !== 'string' || !id) throw Error('Unknown package identity key ' + key);
    return {kind: hosted ? 'rundown' : kind, id};
}
