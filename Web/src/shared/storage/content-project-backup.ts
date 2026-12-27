import {isRecord} from '../../forge/json.ts';
import type {BehaviorLibrary} from '../../forge/behavior-library.ts';
import {transactionDone} from '../../forge/storage/database.ts';
import {t} from '../i18n/i18n.ts';
import {notifyWorkshopSaved} from '../lib/workshop-change.ts';
import {localDocumentKey} from './equipment-heads.ts';
import {openDraftJournal} from './document-journal.ts';
import {BEHAVIOR_STORE, graphRecord} from './behavior-heads.ts';
import {
    assertContentPackIdentitiesAvailable,
    assertPackIdentityKeyAvailable,
    readPackIdentity,
    readStoredPackIdentity,
    type StoredPackIdentity
} from './content-pack-identities.ts';
import {assertContentProjectRestoreKeyAvailable, sameContentProjectRecord} from './content-project-restore.ts';
import {settled, abortTransaction} from '../../forge/storage/transaction-settle.ts';
import {workStorage} from '../host-ports.ts';

export type ContentProjectDomain = 'enemy' | 'behavior';
const invalid = () => Error(t('workshop.backup.invalidContent'));

/** Storage keys and authored document IDs are independent. Never infer one from the other. */
export function readContentDocumentIds(value: unknown, count: number): string[] {
    if (
        !Array.isArray(value) ||
        value.length !== count ||
        new Set(value).size !== count ||
        value.some(
            id =>
                typeof id !== 'string' ||
                !id.trim() ||
                id.trim() !== id ||
                id.length > 512 ||
                /[\u0000-\u001f\u007f-\u009f]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(id)
        )
    )
        throw Error('INVALID_BACKUP');
    return value;
}
/** A short-lived store used only for create-only backup admission. No journals or existing works are replaced. */
export async function openContentProjectStore(domain: ContentProjectDomain) {
    if (domain === 'enemy') {
        const documents = await workStorage().enemies.open();
        return {
            projects: async (except?: string) => Promise.all((await documents.list()).filter(row => row.id !== except).map(row => documents.get(row.id))),
            has: async (id: string) => !!(await documents.get(id)),
            add: (id: string, project: unknown) => documents.add(id, project),
            prepareAdd: (id: string, project: unknown, seed: {revision: string; updatedAt: number}) => documents.prepareAdd(id, project, seed.revision),
            close: () => documents.close?.()
        };
    }
    const database = await workStorage().behaviors.database();
    function prepareAdd(id: string, project: unknown, seed: {revision: string; updatedAt: number}) {
        if (!isRecord(project) || project.format !== 'gtfo-forge-behavior' || typeof project.name !== 'string') throw invalid();
        const record = {id, name: project.name, updatedAt: seed.updatedAt, revision: seed.revision, json: JSON.stringify(project)};
        const matches = (value: unknown) => sameContentProjectRecord(value, record);
        const receipt = {
            async verify() {
                if (!matches(await database.get(BEHAVIOR_STORE, id))) throw Error(t('workshop.backup.saveFailed'));
            },
            async remove() {
                const tx = database.transaction(BEHAVIOR_STORE, 'readwrite'),
                    complete = transactionDone(tx, 'Behavior restore');
                try {
                    if (!matches(await tx.store.get(id))) throw Error(t('workshop.backup.saveFailed'));
                    await tx.store.delete(id);
                    await complete;
                } catch (error) {
                    abortTransaction(tx);
                    await settled(complete);
                    throw error;
                }
            }
        };
        return {
            async find() {
                const row = await database.get(BEHAVIOR_STORE, id);
                if (row === undefined) return undefined;
                if (!matches(row)) throw Error(t('workshop.backup.saveFailed'));
                return receipt;
            },
            async add() {
                await database.add(BEHAVIOR_STORE, record);
                return receipt;
            }
        };
    }
    return {
        projects: async (except?: string) =>
            (await database.getAll(BEHAVIOR_STORE))
                .map(graphRecord)
                .filter(row => row.id !== except)
                .map(row => JSON.parse(row.json) as unknown),
        has: async (id: string) => (await database.getKey(BEHAVIOR_STORE, id)) !== undefined,
        add: async (id: string, project: unknown) => prepareAdd(id, project, {revision: crypto.randomUUID(), updatedAt: Date.now()}).add(),
        prepareAdd,
        close: () => database.close()
    };
}
export function verifyContentProjectIdentity(key: string, identity: StoredPackIdentity | null): void {
    const saved = readPackIdentity(key);
    if (identity) {
        if (saved.status !== 'found' || JSON.stringify(saved.identity) !== JSON.stringify(readStoredPackIdentity(identity)))
            throw Error(t('workshop.backup.identityUnavailable'));
        assertContentPackIdentitiesAvailable([{key, identity}]);
    } else if (saved.status !== 'missing') throw Error(t('workshop.backup.identityUnavailable'));
}
/** Identity bytes are installed before document visibility. A late failure removes only this unchanged new row. */
export async function admitContentProject(
    store: Awaited<ReturnType<typeof openContentProjectStore>>,
    domain: ContentProjectDomain,
    id: string,
    project: unknown,
    identity: StoredPackIdentity | null,
    signal?: AbortSignal
): Promise<string> {
    const key = domain + ':' + localDocumentKey(id);
    signal?.throwIfAborted();
    assertContentProjectRestoreKeyAvailable(key);
    verifyContentProjectIdentity(key, identity);
    const receipt = await store.add(id, project);
    try {
        await receipt.verify();
        signal?.throwIfAborted();
        assertContentProjectRestoreKeyAvailable(key);
        verifyContentProjectIdentity(key, identity);
    } catch (error) {
        try {
            await receipt.remove();
        } catch (cause) {
            throw Error(t('workshop.backup.saveFailed'), {cause});
        }
        throw error;
    }
    notifyWorkshopSaved();
    return localDocumentKey(id);
}
/** Import a document as a new local work: a fresh storage id, no package identity. The caller validates the current gameplay
 *  document first and rebinds its own authored copy ID. */
export async function addContentProjectCopy(domain: ContentProjectDomain, project: unknown, signal?: AbortSignal): Promise<string> {
    const snapshot = structuredClone(project);
    const copy = async () => {
        signal?.throwIfAborted();
        const store = await openContentProjectStore(domain);
        try {
            const id = crypto.randomUUID(),
                key = domain + ':' + localDocumentKey(id);
            if (await store.has(id)) throw Error(t('workshop.backup.saveFailed'));
            assertPackIdentityKeyAvailable(key);
            await assertContentRecoveryKeysAvailable(domain, [id]);
            signal?.throwIfAborted();
            return await admitContentProject(store, domain, id, snapshot, null, signal);
        } finally {
            store.close();
        }
    };
    return globalThis.navigator?.locks ? navigator.locks.request('forge-equipment-identity-restore', signal ? {signal} : {}, copy) : copy();
}

/** A copy or import is a new enemy: behaviors locked to the source enemy now lock to this one. The return link
 *  named the source's page, so it is dropped; the editor hands the copy's own link when the behavior opens. */
export function rebindEnemyBehaviors(library: BehaviorLibrary | undefined, from: string, to: string): BehaviorLibrary | undefined {
    if (!library) return library;
    const definitions = library.definitions.map(row => {
        const host = row.document.layout.host;
        if (host?.kind !== 'enemy' || host.ref !== from) return row;
        const {back: _back, ...rest} = host;
        return {document: {...row.document, layout: {...row.document.layout, host: {...rest, ref: to}}}};
    });
    return definitions.some((row, index) => row !== library.definitions[index]) ? {...library, definitions} : library;
}

/** The entries of the recovery drafts of `domain`, read as stored: nothing is adopted, saved or cleared. As when the document library
 *  recovers drafts, a row that does not parse or has the wrong shape is never restored as a work, so it owns no identity and is skipped (it stays in place). */
async function recoveryDraftEntries(domain: ContentProjectDomain): Promise<Record<string, unknown>[]> {
    const journal = await openDraftJournal(domain),
        entries: Record<string, unknown>[] = [];
    try {
        for (const key of journal.keys()) {
            if (!key.startsWith('gtfo-forge-document-draft:')) continue;
            const text = journal.getItem(key);
            if (text === null) continue;
            let row: unknown;
            try {
                row = JSON.parse(text);
            } catch {
                continue;
            }
            if (isRecord(row) && row.kind === domain && row.version === 1 && isRecord(row.entry) && typeof row.entry.id === 'string') entries.push(row.entry);
        }
    } finally {
        await journal.close();
    }
    return entries;
}
/** Recovery drafts are user-owned even when no saved document exists yet. Never adopt their generated key. */
export async function assertContentRecoveryKeysAvailable(domain: ContentProjectDomain, ids: readonly string[]): Promise<void> {
    if (!ids.length) return;
    const keys = new Set(ids);
    for (const entry of await recoveryDraftEntries(domain)) if (keys.has(entry.id as string)) throw Error(t('workshop.backup.saveFailed'));
}
/** Restores keep authored identity: nothing already here is silently replaced. */
export async function assertContentAuthoredIdsAvailable(
    domain: ContentProjectDomain,
    incoming: readonly unknown[],
    existing: readonly unknown[]
): Promise<void> {
    if (!incoming.length) return;
    const modules = domain === 'behavior' ? await import('../../forge/behavior-module.ts') : undefined;
    const identity = (value: unknown): {id: string; key: string} => {
        if (!isRecord(value) || typeof value.id !== 'string' || !value.id.trim()) throw invalid();
        const document = value as unknown as import('../../forge/graph-document.ts').GraphDocument;
        const module = modules?.isBehaviorModule(document) ? modules.readBehaviorModule(document) : undefined;
        return {id: value.id, key: module ? modules!.behaviorModuleCapabilityId(module.id) : value.id};
    };
    // A journal-only module owns its authored ID even under a different storage key.
    const recovered = (await recoveryDraftEntries(domain))
        .filter(entry => typeof entry.seq === 'number' && typeof entry.ack === 'number' && isRecord(entry.data))
        .map(entry => entry.data);
    const owned = new Set<string>();
    for (const value of [...existing, ...recovered]) {
        const row = identity(value);
        owned.add(row.key);
        owned.add(row.id);
    }
    for (const value of incoming) {
        const row = identity(value);
        if (owned.has(row.key) || owned.has(row.id)) throw Error(t('workshop.backup.authoredCollision'));
        owned.add(row.key);
        owned.add(row.id);
    }
}
