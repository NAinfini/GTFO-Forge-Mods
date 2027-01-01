import {openStoredZip} from '../../forge/lib/zip-codec.ts';
import {downloadBlob} from '../lib/download-blob.ts';
import {batchWorkshopSaved} from '../lib/workshop-change.ts';
import {strFromU8} from 'fflate';
import {
    backupArchiveLimit,
    backupEntry,
    backupFileName,
    backupZipLimits,
    emptyBackupWorks,
    isBackupManifest,
    writeBackup,
    type BackupKind,
    type BackupWorks,
    type PackIdentityRow
} from './backup-envelope.ts';
import {isRecord, canonicalResourceJson, errorMessage} from '../../forge/json.ts';
import {DataResourceError, preloadDataResources} from '../../forge/lib/data-resource.ts';
import {editorDataResources} from '../../forge/lib/data-resource-paths.ts';
import {t} from '../i18n/i18n.ts';
import {parseRundown, serializeRundown} from '../../forge/map/map-rundown.ts';
import {prepareCoordinateMigration} from '../../forge/map/map-coordinate-migration.ts';
import type {MapRundown} from '../../forge/map/map-document.ts';
import {
    readRoomArchiveValue,
    verifyRoomArchive,
    writeRoomArchiveValue,
    readStoredRoomRecord,
    readStoredRoomResource,
    roomIdentity,
    decodeRoomArchive,
    emptyRoomArchive,
    type RoomLibraryArchive
} from '../../forge/room/room-library-model.ts';
import {mergeRoomArchives, portableRoomArchive} from '../../forge/room/room-library-sources.ts';
import type {ResourceReference} from '../../forge/resource-contracts.ts';
import {ProjectFileExtension} from './project-file.ts';
import type {OpaqueRoomRow} from '../../forge/room/room-library-store.ts';
import {isCurrentEnemyDraftHeader} from '../../forge/enemy/enemy-draft-format.ts';
import {readBehaviorLibrary} from '../../forge/behavior-library.ts';
import {readGraphDocument} from '../../forge/graph-document.ts';
import {equipmentProjectSchema} from '../../forge/equipment/workshop-data.ts';
import {readCustomSound} from '../../forge/custom-sound.ts';
import {readCustomAnimation} from '../../forge/custom-animation.ts';
import {isAuthorResourceRefusal, withEnemyName} from '../../forge/enemy/enemy-actions.ts';
import {openEquipmentRecords, equipmentBlockIds, rebindNewEquipmentProject} from './workshop-projects.ts';
import {readLocalRecord} from './local-records.ts';
import {storedRundownRecord} from './rundown-heads.ts';
import {opaqueBackupRow} from './backup-record.ts';
import {BEHAVIOR_STORE, graphRecord} from './behavior-heads.ts';
import {localDocumentKey} from './equipment-heads.ts';
import {
    readPackIdentity,
    readWeaponPackIdentities,
    assertContentPackIdentitiesAvailable,
    installHostedPackIdentities,
    readBackupHostedIdentities,
    readHostedPackIdentities,
    assertPackIdentityKeyAvailable,
    installRestoredPackIdentity,
    packIdentityStorageKey,
    readStoredPackIdentity,
    type WeaponPackIdentity
} from './content-pack-identities.ts';
import {
    readContentDocumentIds,
    openContentProjectStore,
    admitContentProject,
    assertContentAuthoredIdsAvailable,
    assertContentRecoveryKeysAvailable,
    verifyContentProjectIdentity,
    rebindEnemyBehaviors
} from './content-project-backup.ts';
import {validateWeaponReferences, type RundownEquipmentReference} from '../../forge/rundown-equipment-reference.ts';
import {remapBackupEquipment, remapBackupSentryTool, type BackupNumberMapping} from './backup-equipment-remap.ts';
import {listComposedModels, loadComposedModel, saveComposedModel} from './composed-models.ts';
import {
    importedModelIds,
    importedModelStored,
    readImportedModelBackupRow,
    readStoredImportedModel,
    restoreImportedModel,
    type StoredImportedModel
} from './imported-models.ts';
import {readComposedModel, sealComposedModel, verifyComposedModel, type ComposedModel} from '../../forge/composed-model.ts';
import {workKinds, workCategories as categories, emptyWorkCounts as emptyCounts, type WorkCategory} from './work-kinds.ts';
import {identityStorage, workStorage} from '../host-ports.ts';
export type {WorkCategory} from './work-kinds.ts';
export interface BackupRestorePreview {
    counts: WorkCounts;
    skipped: WorkCounts;
}
export type ConfirmBackupNumberRemap = (mapping: readonly BackupNumberMapping[], preview: BackupRestorePreview) => Promise<boolean>;

export type WorkCounts = Record<WorkCategory, number>;
export interface WorkRestoreResult {
    counts: WorkCounts;
    skipped?: WorkCounts;
    equipmentRepairs: string[];
    cancelled?: boolean;
    numberRemaps?: readonly BackupNumberMapping[];
}
type OpaqueKind = 'rundowns' | 'weapons' | 'enemies' | 'behaviors' | 'rooms';
type OpaqueRecord = {kind: OpaqueKind; key: string; raw: string; identity: string | null; table?: OpaqueRoomRow['table']};
const identityDomain = {rundowns: 'rundown', weapons: 'weapon', enemies: 'enemy', behaviors: 'behavior', rooms: 'room'} as const;
const rawIdentityKey = (row: Pick<OpaqueRecord, 'kind' | 'key'>) => identityDomain[row.kind] + ':' + localDocumentKey(row.key);
/** Inspect only current schemas. Failure keeps the stored envelope opaque, never upgrades it. */
function currentStoredDocument(kind: Exclude<OpaqueKind, 'rooms'>, value: unknown): unknown {
    try {
        if (kind === 'rundowns') {
            const row = storedRundownRecord(value);
            if (!row) return undefined;
            parseRundown(row.json);
            return row.json;
        }
        if (kind === 'weapons') return equipmentProjectSchema.parse(readLocalRecord(value).data);
        if (kind === 'behaviors') return readGraphDocument(JSON.parse(graphRecord(value).json));
        if (
            !isRecord(value) ||
            typeof value.id !== 'string' ||
            typeof value.name !== 'string' ||
            typeof value.updatedAt !== 'number' ||
            typeof value.revision !== 'string' ||
            !isRecord(value.draft)
        )
            return undefined;
        const draft = value.draft;
        if (!isCurrentEnemyDraftHeader(draft) || typeof draft.id !== 'string' || typeof draft.name !== 'string') return undefined;
        if (draft.behaviors !== undefined) readBehaviorLibrary(draft.behaviors);
        return draft;
    } catch (error) {
        // Data that has not loaded yet says nothing about whether the row is readable; never file it as old data.
        if (error instanceof DataResourceError) throw error;
        return undefined;
    }
}
function captureOpaque(kind: OpaqueKind, key: string, value: unknown, table?: OpaqueRecord['table'], includeIdentity = true): OpaqueRecord {
    readContentDocumentIds([key], 1);
    if (!includeIdentity) return {kind, key, raw: opaqueBackupRow(value), identity: null, ...(table ? {table} : {})};
    const saved = readPackIdentity(rawIdentityKey({kind, key}));
    if (saved.status === 'invalid' || saved.status === 'unavailable') throw Error(t('workshop.backup.identityUnavailable'));
    return {
        kind,
        key,
        raw: opaqueBackupRow(value),
        identity: identityStorage().getItem(packIdentityStorageKey(rawIdentityKey({kind, key}))),
        ...(table ? {table} : {})
    };
}
function readOpaqueRecords(value: unknown): OpaqueRecord[] {
    if (value === undefined) return [];
    if (!Array.isArray(value) || value.length > 50000) throw Error('INVALID_BACKUP');
    const seen = new Set<string>();
    return value.map(row => {
        if (
            !isRecord(row) ||
            !['rundowns', 'weapons', 'enemies', 'behaviors', 'rooms'].includes(String(row.kind)) ||
            typeof row.key !== 'string' ||
            typeof row.raw !== 'string' ||
            (row.identity !== null && typeof row.identity !== 'string') ||
            Object.keys(row).some(key => !['kind', 'key', 'raw', 'identity', 'table'].includes(key))
        )
            throw Error('INVALID_BACKUP');
        readContentDocumentIds([row.key], 1);
        const kind = row.kind as OpaqueKind,
            parsed: unknown = JSON.parse(row.raw);
        if (opaqueBackupRow(parsed) !== row.raw) throw Error('INVALID_BACKUP');
        if (kind === 'rooms') {
            if (!['rooms', 'resources', 'heads', 'draftHeads', 'drafts'].includes(String(row.table))) throw Error('INVALID_BACKUP');
            // Current immutable resources must use the archive's hash and identity checks.
            if (row.table === 'rooms' || row.table === 'resources') {
                let current = false;
                try {
                    if (row.table === 'rooms') readStoredRoomRecord(parsed);
                    else readStoredRoomResource(parsed);
                    current = true;
                } catch {
                    /* 读不出才是备份允许的旧数据 */
                }
                if (current) throw Error('INVALID_BACKUP');
            }
        } else if (row.table !== undefined || !isRecord(parsed) || parsed.id !== row.key) throw Error('INVALID_BACKUP');
        if (row.identity !== null) readStoredPackIdentity(JSON.parse(row.identity as string));
        const key = kind + ':' + (row.table ?? '') + ':' + row.key;
        if (seen.has(key)) throw Error('INVALID_BACKUP');
        seen.add(key);
        return {
            kind,
            key: row.key,
            raw: row.raw,
            identity: row.identity as string | null,
            ...(kind === 'rooms' ? {table: row.table as OpaqueRoomRow['table']} : {})
        };
    });
}
function opaqueWorkCounts(rows: readonly OpaqueRecord[]): WorkCounts {
    const counts = emptyCounts();
    for (const kind of ['rundowns', 'weapons', 'enemies', 'behaviors', 'rooms'] as const)
        counts[kind] = new Set(
            rows.filter(row => row.kind === kind && (kind !== 'rooms' || ['heads', 'draftHeads', 'drafts'].includes(row.table!))).map(row => row.key)
        ).size;
    return counts;
}
function opaqueSkippedCounts(rows: readonly OpaqueRecord[], skip: ReadonlySet<number>): WorkCounts {
    const groups = new Map<string, {row: OpaqueRecord; all: boolean}>();
    rows.forEach((row, index) => {
        const key = row.kind + ':' + row.key;
        groups.set(key, {row, all: (groups.get(key)?.all ?? true) && skip.has(index)});
    });
    return opaqueWorkCounts(rows.filter(row => groups.get(row.kind + ':' + row.key)!.all));
}
function opaqueIdentities(rows: readonly OpaqueRecord[]) {
    const identities = new Map<string, {key: string; identity: WeaponPackIdentity['identity']; raw: string | null; kind: OpaqueKind}>();
    for (const row of rows) {
        const key = rawIdentityKey(row),
            previous = identities.get(key);
        if (previous && previous.raw !== row.identity) throw Error('INVALID_BACKUP');
        identities.set(key, {
            key,
            raw: row.identity,
            identity: row.identity === null ? null : readStoredPackIdentity(JSON.parse(row.identity)),
            kind: row.kind
        });
    }
    return [...identities.values()];
}
function occupiedEquipmentNumbers(rows: readonly unknown[], requireKnown: boolean): Set<number> {
    const records = rows.map(row => ({id: isRecord(row) ? String(row.id) : '', data: isRecord(row) ? row.data : undefined, updatedAt: 0}));
    if (requireKnown) {
        const unknown = records.filter(row => equipmentBlockIds([row]).size === 0);
        if (unknown.length)
            throw Error(
                t('workshop.repair.unreadableUses', {
                    names: unknown.map(row => (isRecord(row.data) && typeof row.data.name === 'string' ? row.data.name : row.id)).join(', ')
                })
            );
    }
    return equipmentBlockIds(records);
}
/** All destination rows and identity bytes are checked before any recovery write. */
async function inspectOpaqueRecords(rows: readonly OpaqueRecord[], progress: RestoreProgress, restore = false): Promise<Set<number>> {
    const skipped = new Set<number>();
    if (!rows.length) return skipped;
    const libraries = openedLibraries();
    try {
        const maps = await libraries.open(workStorage().rundowns.open()),
            enemies = await libraries.open(workStorage().enemies.open()),
            weapons = await libraries.open(openEquipmentRecords()),
            behaviors = await libraries.open(workStorage().behaviors.database()),
            rooms = await libraries.open(workStorage().rooms.open());
        const weaponRows = await weapons.snapshotRows();
        const get = (row: OpaqueRecord): Promise<unknown> =>
            row.kind === 'rundowns'
                ? maps.getUnreadableRecord(row.key).then(value => value ?? undefined)
                : row.kind === 'enemies'
                  ? enemies.rows!.get(row.key).then(value => value?.row)
                  : row.kind === 'weapons'
                    ? Promise.resolve(weaponRows.find(value => isRecord(value) && value.id === row.key))
                    : row.kind === 'behaviors'
                      ? behaviors.get(BEHAVIOR_STORE, row.key)
                      : rooms.storedRow(row.table!, row.key);
        progress.kind = 'backup';
        progress.step = 'validation';
        for (const [index, row] of rows.entries()) {
            const current = await get(row);
            if (current !== undefined) {
                if (opaqueBackupRow(current) !== row.raw) throw Error(t('settings.restoreContentConflict'));
                skipped.add(index);
            }
        }
        const identities = opaqueIdentities(rows);
        for (const row of identities) {
            const raw = identityStorage().getItem(packIdentityStorageKey(row.key));
            if (raw !== null && raw !== row.raw) throw Error(t('settings.restoreContentConflict'));
        }
        assertContentPackIdentitiesAvailable(identities.flatMap(row => (row.identity ? [{key: row.key, identity: row.identity}] : [])));
        if (!restore) return skipped;
        const remaining = new Map<string, number>();
        rows.forEach((row, index) => {
            if (!skipped.has(index) && (row.kind !== 'rooms' || ['heads', 'draftHeads', 'drafts'].includes(row.table!))) {
                const key = row.kind + ':' + row.key;
                remaining.set(key, (remaining.get(key) ?? 0) + 1);
            }
        });
        for (const [index, row] of rows.entries()) {
            if (skipped.has(index)) continue;
            progress.kind = row.kind;
            progress.step = 'saving';
            const value: unknown = JSON.parse(row.raw);
            if (row.kind === 'rundowns') await maps.restoreUnreadableRecord(value, {mode: 'strict-original'});
            else if (row.kind === 'enemies') await enemies.restoreRaw(value);
            else if (row.kind === 'weapons') await weapons.restoreRaw(value);
            else if (row.kind === 'behaviors') await behaviors.add(BEHAVIOR_STORE, value);
            else await rooms.restoreRows([{table: row.table!, key: row.key, value}]);
            progress.step = 'verification';
            const stored = row.kind === 'weapons' ? (await weapons.snapshotRows()).find(value => isRecord(value) && value.id === row.key) : await get(row);
            if (opaqueBackupRow(stored) !== row.raw) throw Error(t('workshop.backup.saveFailed'));
            if (row.kind !== 'rooms' || ['heads', 'draftHeads', 'drafts'].includes(row.table!)) {
                const key = row.kind + ':' + row.key,
                    left = remaining.get(key)! - 1;
                remaining.set(key, left);
                if (left === 0) progress.counts[row.kind]++;
            }
        }
        return skipped;
    } finally {
        libraries.close();
    }
}

/** 依次打开几个本机库；结束时（包括中途某个库打不开）只关已经打开的，不留下挡住以后升级库的连接。 */
function openedLibraries() {
    const opened: {close?(): unknown}[] = [];
    return {
        async open<T extends {close?(): unknown}>(opening: Promise<T>): Promise<T> {
            const library = await opening;
            opened.push(library);
            return library;
        },
        close() {
            for (const library of opened) library.close?.();
        }
    };
}

async function readWorks() {
    const libraries = openedLibraries();
    try {
        const maps = await libraries.open(workStorage().rundowns.open()),
            rooms = await libraries.open(workStorage().rooms.open()),
            enemies = await libraries.open(workStorage().enemies.open()),
            weapons = await libraries.open(openEquipmentRecords()),
            behaviors = await libraries.open(workStorage().behaviors.database()),
            audio = await libraries.open(workStorage().records('audio')),
            animation = await libraries.open(workStorage().records('animation'));
        const opaqueRecords: OpaqueRecord[] = [];
        function split(kind: Exclude<OpaqueKind, 'rooms'>, rows: unknown[]) {
            return rows.flatMap(row => {
                if (!isRecord(row) || typeof row.id !== 'string') throw Error('Stored draft has no restorable identity');
                const data = currentStoredDocument(kind, row);
                if (data !== undefined) return [{id: row.id, data}];
                opaqueRecords.push(captureOpaque(kind, row.id, row));
                return [];
            });
        }
        const rundownRows = await maps.snapshotRows();
        await prepareCoordinateMigration(rundownRows.map(row => storedRundownRecord(row)?.json ?? '').join(''));
        const rundownRecords = split('rundowns', rundownRows),
            rundowns = rundownRecords.map(row => row.data as string),
            hostedPackIdentities = readHostedPackIdentities(rundownRecords.map(row => row.id));
        const roomArchive = await rooms.snapshot();
        for (const row of await rooms.backupRows()) opaqueRecords.push(captureOpaque('rooms', row.key, row.value, row.table));
        const roomCount = (await rooms.list()).length;
        const enemyRecords = split('enemies', await enemies.snapshotRows()),
            enemyIds = enemyRecords.map(row => row.id),
            enemyRows = enemyRecords.map(row => row.data);
        const weaponRecords = split('weapons', await weapons.snapshotRows()),
            weaponRows = weaponRecords.map(row => row.data),
            weaponIds = weaponRecords.map(row => row.id);
        // Backups must not omit an unreadable published identity.
        const weaponPackIdentities = weaponIds.map(id => savedIdentity('weapon', id));
        const behaviorRecords = split('behaviors', await behaviors.getAll(BEHAVIOR_STORE)),
            behaviorIds = behaviorRecords.map(row => row.id);
        const behaviorRows = behaviorRecords.map(row => row.data);
        const identitiesFor = (domain: 'enemy' | 'behavior', ids: string[]) => ids.map(id => savedIdentity(domain, id));
        const enemyPackIdentities = identitiesFor('enemy', enemyIds),
            behaviorPackIdentities = identitiesFor('behavior', behaviorIds);
        // A sound this site cannot read back would fail the whole restore, so the backup names it instead of carrying it.
        const audioRows: unknown[] = [],
            unreadableSounds: string[] = [];
        for (const row of await audio.list()) {
            try {
                readCustomSound(row.data);
                audioRows.push(row.data);
            } catch {
                unreadableSounds.push(row.id);
            }
        }
        if (unreadableSounds.length) throw Error(t('settings.soundBackupUnreadable', {count: unreadableSounds.length, ids: unreadableSounds.join(', ')}));
        // Local motions go as their stored rows, readable or not: a row this site cannot read is carried byte for byte, never left out.
        const animations = await animation.list();
        const models = await listComposedModels();
        if (models.unreadable.length) throw Error(t('settings.modelBackupUnreadable', {count: models.unreadable.length}));
        return {
            rundowns,
            hostedPackIdentities,
            rooms: writeRoomArchiveValue(roomArchive),
            roomCount,
            enemies: enemyRows,
            weapons: weaponRows,
            weaponIds,
            weaponPackIdentities,
            enemyIds,
            enemyPackIdentities,
            behaviors: behaviorRows,
            behaviorIds,
            behaviorPackIdentities,
            models: models.models.map(row => row.model),
            audio: audioRows,
            animations,
            opaqueRecords
        };
    } finally {
        libraries.close();
    }
}

// 写入与信封在 backup-envelope.ts；这里是读取器、按作品收集依赖、合并恢复。
/** The imported models a backup carries, read one at a time by id: the whole device library for a library backup, otherwise
 *  exactly the models the works name (their ids are unique strings inside the serialized works). A stored row that cannot be read stops the backup and is named. */
async function* importedModels(only?: BackupWorks): AsyncGenerator<StoredImportedModel> {
    const ids = only
        ? new Set(JSON.stringify(only).match(/imported:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g) ?? [])
        : await importedModelIds();
    const unreadable: string[] = [];
    for (const id of ids) {
        const model = await readStoredImportedModel(id);
        if (model) yield model;
        // A model a work names that is not stored here is a community model fetched on demand; a stored row that cannot be read is data this backup would lose.
        else if (!only || (await importedModelStored(id))) unreadable.push(id);
    }
    if (unreadable.length) throw Error(t('settings.importedModelBackupUnreadable', {count: unreadable.length, ids: unreadable.join(', ')}));
}
function savedIdentity(domain: 'weapon' | 'enemy' | 'behavior', id: string): PackIdentityRow {
    const saved = readPackIdentity(domain + ':' + localDocumentKey(id));
    if (saved.status === 'invalid' || saved.status === 'unavailable') throw Error(t('workshop.backup.identityUnavailable'));
    return {id, identity: saved.status === 'found' ? saved.identity : null};
}

export async function backupAll(): Promise<{file: Blob; counts: WorkCounts}> {
    await preloadDataResources(editorDataResources);
    return withLibraryLock(
        'shared',
        async () => {
            const {roomCount, ...works} = await readWorks(),
                counts = emptyCounts(),
                opaque = opaqueWorkCounts(works.opaqueRecords);
            for (const category of categories) counts[category] = category === 'rooms' ? roomCount : works[category].length + opaque[category];
            return {file: await writeBackup(works, importedModels()), counts};
        },
        false
    );
}

/** Every local equipment work a Rundown names: the pool, fixed items and level sentries, in first-use order. */
function rundownWorkshopReferences(rundown: MapRundown): {documentKey: string; name: string}[] {
    const found = new Map<string, string>();
    const add = (reference: RundownEquipmentReference | undefined) => {
        if (reference && !found.has(reference.documentKey)) found.set(reference.documentKey, reference.displayName ?? '');
    };
    for (const reference of rundown.weapons ?? []) add(reference);
    for (const {project} of rundown.expeditions) {
        for (const room of project.rooms) for (const item of room.fixedItems ?? []) if (item.kind === 'item') add(item.reference);
        for (const object of project.systemObjects ?? []) add(object.tool?.reference);
    }
    return [...found].map(([documentKey, name]) => ({documentKey, name}));
}
/** Local document id of a canonical `[null,id]` key; another owner's key has no local work. */
function localId(documentKey: string): string | null {
    try {
        const pair: unknown = JSON.parse(documentKey);
        return Array.isArray(pair) && pair[0] === null && typeof pair[1] === 'string' && localDocumentKey(pair[1]) === documentKey ? pair[1] : null;
    } catch {
        return null;
    }
}
async function weaponWorks(ids: readonly {id: string; name: string}[], works: BackupWorks, unreadable: 'opaque' | 'refuse') {
    const store = await openEquipmentRecords();
    try {
        const rows = await store.snapshotRows();
        for (const {id, name} of ids) {
            const row = rows.find(value => isRecord(value) && value.id === id);
            if (!row) throw Error(t('map.backupEquipmentMissing', {name: name || id}));
            if (!addWeaponRow(works, id, row) && unreadable === 'refuse') throw Error(t('map.backupEquipmentUnreadable', {name: name || id}));
        }
    } finally {
        store.close();
    }
}
/** A readable row is carried as its project; an unreadable one byte for byte. Returns whether it was readable. */
function addWeaponRow(works: BackupWorks, id: string, row: unknown): boolean {
    const data = currentStoredDocument('weapons', row);
    if (data === undefined) {
        works.opaqueRecords.push(captureOpaque('weapons', id, row));
        return false;
    }
    works.weapons.push(data);
    works.weaponIds.push(id);
    works.weaponPackIdentities.push(savedIdentity('weapon', id));
    return true;
}

/** One work and the local works it needs to open on its own after a restore. Published works stay references. */
export type BackupScope =
    | {kind: 'rundown'; rundown: MapRundown}
    /** A saved Rundown by record id. A row this site can no longer read is carried byte for byte and restored as it was. */
    | {kind: 'rundown'; stored: string}
    /** `row` is an exact stored row observed earlier (a repair's original), used instead of the current one. */
    | {kind: 'weapon'; id: string; row?: unknown}
    | {kind: 'enemy'; id: string; draft: unknown}
    | {kind: 'behavior'; id: string; document: unknown}
    | {kind: 'room'; archive: RoomLibraryArchive}
    | {kind: 'model'; model: ComposedModel};
export async function backupWork(scope: BackupScope): Promise<Blob> {
    if (scope.kind === 'rundown' || scope.kind === 'weapon') await preloadDataResources(editorDataResources);
    const works = emptyBackupWorks();
    if (scope.kind === 'rundown') {
        let rundown: MapRundown | undefined;
        if ('stored' in scope) {
            const maps = await workStorage().rundowns.open();
            let row: unknown;
            try {
                row = await maps.getUnreadableRecord(scope.stored);
            } finally {
                maps.close();
            }
            if (row === null) throw Error(t('map.projectMissing'));
            await prepareCoordinateMigration(storedRundownRecord(row)?.json);
            const text = currentStoredDocument('rundowns', row);
            if (typeof text === 'string') rundown = parseRundown(text);
            else works.opaqueRecords.push(captureOpaque('rundowns', scope.stored, row));
        } else rundown = scope.rundown;
        if (rundown) {
            works.rundowns.push(serializeRundown(rundown));
            // A scope that carries no saved row (a Rundown handed over in memory) has no identities of its own.
            works.hostedPackIdentities.push(...('stored' in scope ? readHostedPackIdentities([scope.stored]) : [[]]));
            // The restore rewrites every reference to its new copy; a missing or unreadable work cannot be carried, so say which one.
            await weaponWorks(
                rundownWorkshopReferences(rundown).map(({documentKey, name}) => {
                    const id = localId(documentKey);
                    if (!id) throw Error(t('map.backupEquipmentMissing', {name: name || documentKey}));
                    return {id, name};
                }),
                works,
                'refuse'
            );
        }
    } else if (scope.kind === 'weapon') {
        if (scope.row === undefined) await weaponWorks([{id: scope.id, name: ''}], works, 'opaque');
        else addWeaponRow(works, scope.id, scope.row);
    } else if (scope.kind === 'enemy') {
        works.enemies.push(structuredClone(scope.draft));
        works.enemyIds.push(scope.id);
        works.enemyPackIdentities.push(savedIdentity('enemy', scope.id));
    } else if (scope.kind === 'behavior') {
        works.behaviors.push(structuredClone(scope.document));
        works.behaviorIds.push(scope.id);
        works.behaviorPackIdentities.push(savedIdentity('behavior', scope.id));
    } else if (scope.kind === 'room') works.rooms = writeRoomArchiveValue(scope.archive);
    else works.models.push(await verifyComposedModel(scope.model));
    return writeBackup(works, importedModels(works));
}
export {backupFileName, type BackupKind};
export async function downloadWorkBackup(scope: BackupScope, name: string, suffix?: string): Promise<void> {
    downloadBlob(await backupWork(scope), backupFileName(name, scope.kind, suffix));
}

/** The site's whole-library download keeps its `.zip` name; every work backup ends in `.forge`. Both are the same file. */
/** A backup entry by name; a binary entry is read from the file only when it is used. */
type BackupEntryReader = (name: string) => Promise<Uint8Array>;
const zipFailure = (error: unknown, entry: string) => {
    if (error instanceof Error && error.message === 'zip-budget' && 'limit' in error && error.limit !== 'maxEntries') return Error('BACKUP_TOO_LARGE');
    return Error('INVALID_BACKUP', {cause: Error(entry, {cause: error})});
};
async function openBackup(file: File): Promise<{text: string; entry: BackupEntryReader}> {
    if (!/\.(forge|zip)$/i.test(file.name)) throw new ProjectFileExtension(file.name);
    if (file.size > backupArchiveLimit) throw Error('BACKUP_TOO_LARGE');
    try {
        const zip = await openStoredZip(file, backupZipLimits),
            manifest = zip.names.includes(backupEntry) ? await zip.read(backupEntry) : undefined;
        if (!manifest?.length) throw Error('INVALID_BACKUP');
        return {
            text: strFromU8(manifest),
            entry: name =>
                zip.read(name).catch(error => {
                    throw zipFailure(error, name);
                })
        };
    } catch (error) {
        throw zipFailure(error, backupEntry);
    }
}
/** The single reader: a backup file's validated works, for callers that use one work without restoring the file. */
export async function readBackupFile(file: File) {
    const {text} = await openBackup(file);
    if (backupNeedsEditorData(text)) await preloadDataResources(editorDataResources);
    return readBackup(text);
}
export interface RestoreOptions {
    confirmNumbers?: ConfirmBackupNumberRemap;
    copies?: boolean;
}
export async function restoreBackupFile(file: File, options: RestoreOptions = {}): Promise<WorkRestoreResult> {
    const {text, entry} = await openBackup(file);
    return restoreAll(text, options, entry);
}
/** A restore refused because this library already holds another version of the same work. */
export function isBackupCollision(error: unknown): boolean {
    const messages = new Set([t('workshop.backup.identityCollision'), t('workshop.backup.authoredCollision'), t('settings.restoreContentConflict')]);
    for (let cause: unknown = error, depth = 0; cause instanceof Error && depth < 8; cause = cause.cause, depth++) if (messages.has(cause.message)) return true;
    return false;
}

/** Only works that are read against the editors' data need it loaded; models, sounds, motions and rooms restore from this device alone. */
function backupNeedsEditorData(text: string): boolean {
    try {
        const value: unknown = JSON.parse(text);
        return (
            isRecord(value) && ['rundowns', 'enemies', 'weapons', 'behaviors', 'opaqueRecords'].some(key => Array.isArray(value[key]) && value[key].length > 0)
        );
    } catch {
        return false;
    }
}

function readBackup(text: string) {
    try {
        const value: unknown = JSON.parse(text);
        if (
            !isBackupManifest(value) ||
            !Array.isArray(value.rundowns) ||
            !Array.isArray(value.enemies) ||
            !Array.isArray(value.weapons) ||
            !Array.isArray(value.behaviors) ||
            !Array.isArray(value.audio) ||
            value.rundowns.length > 1000 ||
            value.enemies.length > 10000 ||
            value.weapons.length > 10000 ||
            value.behaviors.length > 10000 ||
            value.audio.length > 10000
        )
            throw Error('INVALID_BACKUP');
        if (value.models !== undefined && (!Array.isArray(value.models) || value.models.length > 10000)) throw Error('INVALID_BACKUP');
        const models = (value.models === undefined ? [] : (value.models as unknown[])).map(readComposedModel);
        if (new Set(models.map(model => model.reference.id)).size !== models.length) throw Error('INVALID_BACKUP');
        const rooms = readRoomArchiveValue(value.rooms);
        const rundowns = value.rundowns.map(raw => {
            if (typeof raw !== 'string') throw Error('INVALID_BACKUP');
            const data: unknown = JSON.parse(raw);
            if (!isRecord(data) || data.format !== 'infini-gtfo-rundown' || !Array.isArray(data.expeditions)) throw Error('INVALID_BACKUP');
            return raw;
        });
        const hostedPackIdentities = readBackupHostedIdentities(value.hostedPackIdentities, rundowns.length);
        const enemies = value.enemies.map(raw => {
            if (!isRecord(raw) || !isCurrentEnemyDraftHeader(raw) || typeof raw.id !== 'string' || typeof raw.name !== 'string') throw Error('INVALID_BACKUP');
            // 备份恢复的入口：作品里带字节的动作与音频按唯一读法核对 revision，对不上时点名这只敌人，什么都还没写。
            withEnemyName(raw.name, () => {
                for (const choice of Object.values(isRecord(raw.actions) ? raw.actions : {}))
                    if (isRecord(choice) && 'reference' in choice) readCustomAnimation(choice);
                for (const choice of Object.values(isRecord(raw.sounds) ? raw.sounds : {}))
                    if (isRecord(choice) && 'reference' in choice) readCustomSound(choice);
            });
            return {...raw, id: raw.id, name: raw.name, ...(raw.behaviors === undefined ? {} : {behaviors: readBehaviorLibrary(raw.behaviors)})};
        });
        const weapons = value.weapons.map(raw => equipmentProjectSchema.parse(raw));
        // Equipment's persisted identity is outside its document. Keep it alongside the
        // data so references can follow newly imported copies without replacing local works.
        const weaponIds = readContentDocumentIds(value.weaponIds, weapons.length);
        for (const id of weaponIds) validateWeaponReferences([{kind: 'workshop', documentKey: localDocumentKey(id)}]);
        const weaponPackIdentities = readWeaponPackIdentities(value.weaponPackIdentities, weaponIds);
        const behaviors = value.behaviors.map(readGraphDocument);
        const contentMetadata = (domain: 'enemy' | 'behavior', count: number) => {
            const ids = value[domain + 'Ids'],
                identities = value[domain + 'PackIdentities'];
            const keys = readContentDocumentIds(ids, count);
            return {ids: keys, identities: readWeaponPackIdentities(identities, keys)};
        };
        const {ids: enemyIds, identities: enemyPackIdentities} = contentMetadata('enemy', enemies.length);
        const {ids: behaviorIds, identities: behaviorPackIdentities} = contentMetadata('behavior', behaviors.length);
        const audio = value.audio.map(readCustomSound);
        if (value.animations !== undefined && (!Array.isArray(value.animations) || value.animations.length > 10000)) throw Error('INVALID_BACKUP');
        const animations = (value.animations === undefined ? [] : (value.animations as unknown[])).map(readLocalRecord);
        for (const row of animations) readCustomAnimation(row.data);
        if (new Set(animations.map(row => row.id)).size !== animations.length) throw Error('INVALID_BACKUP');
        if (value.importedModels !== undefined && (!Array.isArray(value.importedModels) || value.importedModels.length > 1000)) throw Error('INVALID_BACKUP');
        const importedModels = (value.importedModels === undefined ? [] : value.importedModels) as unknown[];
        const opaqueRecords = readOpaqueRecords(value.opaqueRecords);
        for (const row of opaqueRecords) {
            const ids = row.kind === 'weapons' ? weaponIds : row.kind === 'enemies' ? enemyIds : row.kind === 'behaviors' ? behaviorIds : [];
            if (ids.includes(row.key)) throw Error('INVALID_BACKUP');
            if (
                row.kind === 'rooms' &&
                (row.table === 'rooms'
                    ? rooms.rooms.some(room => roomIdentity(room.reference) === row.key)
                    : row.table === 'resources'
                      ? rooms.resources.some(resource => roomIdentity(resource.resource.reference) === row.key)
                      : rooms.heads.some(head => head.id === row.key))
            )
                throw Error('INVALID_BACKUP');
        }
        return {
            rooms,
            rundowns,
            hostedPackIdentities,
            enemies,
            enemyIds,
            enemyPackIdentities,
            weapons,
            weaponIds,
            weaponPackIdentities,
            behaviors,
            behaviorIds,
            behaviorPackIdentities,
            models,
            importedModels,
            audio,
            animations,
            opaqueRecords
        };
    } catch (error) {
        if (error instanceof DataResourceError || isAuthorResourceRefusal(error)) throw error;
        if (error instanceof Error && ['INVALID_BACKUP', 'BACKUP_TOO_LARGE'].includes(error.message)) throw error;
        throw Error('INVALID_BACKUP', {cause: error});
    }
}

/**
 * One lock orders whole-library operations across tabs: a restore writes the stores one after another under it exclusively,
 * and a backup reads them under it shared, so a backup holds either none or all of a concurrent restore. Without browser
 * locks a tab cannot see the others; only operations that need authored identities refuse to run then.
 */
async function withLibraryLock<T>(mode: 'shared' | 'exclusive', work: () => Promise<T>, required: boolean): Promise<T> {
    const locks = globalThis.navigator?.locks;
    if (locks) return locks.request('forge-equipment-identity-restore', {mode}, work);
    if (required) throw Error(t('workshop.backup.identityUnavailable'));
    return work();
}

/** Validation is local and structural. Room revisions are installed before any Rundown is parsed into the map library. */
export function restoreAll(
    text: string,
    options: RestoreOptions = {},
    entry: BackupEntryReader = async name => {
        throw Error('INVALID_BACKUP', {cause: Error(name)});
    }
): Promise<WorkRestoreResult> {
    return batchWorkshopSaved(() => restoreAllWorks(text, options, entry));
}
/** 「导入为副本」：同一作品的另一版本已在本机时，作品换新身份、不带发布身份，作为新作品写入。装备的包归属先留着：
 *  恢复计划按它认出本机已有的同一件并跳过，只有真正建副本的装备在计划确认后去掉归属（`restoreWorks`）。 */
async function asCopies(incoming: ReturnType<typeof readBackup>): Promise<ReturnType<typeof readBackup>> {
    const none = (rows: readonly PackIdentityRow[]) => rows.map(row => ({...row, identity: null}));
    const enemies = incoming.enemies.map(draft => {
        const id = crypto.randomUUID(),
            copy: Record<string, unknown> = {...structuredClone(draft), id};
        const behaviors = rebindEnemyBehaviors(draft.behaviors, draft.id, id);
        if (behaviors) copy.behaviors = behaviors;
        return copy as typeof draft;
    });
    const behaviors = incoming.behaviors.map(document => {
        const copy = {...structuredClone(document), id: crypto.randomUUID()};
        return copy;
    });
    const models = await Promise.all(
        incoming.models.map(model => sealComposedModel({...structuredClone(model), reference: {id: 'model:' + crypto.randomUUID(), revision: '0'.repeat(64)}}))
    );
    return {
        ...incoming,
        enemies,
        behaviors,
        models,
        hostedPackIdentities: incoming.rundowns.map(() => []),
        enemyPackIdentities: none(incoming.enemyPackIdentities),
        behaviorPackIdentities: none(incoming.behaviorPackIdentities)
    };
}
async function restoreAllWorks(text: string, {confirmNumbers, copies}: RestoreOptions, entry: BackupEntryReader): Promise<WorkRestoreResult> {
    const progress: RestoreProgress = {kind: 'backup', step: 'validation', counts: emptyCounts()};
    if (backupNeedsEditorData(text)) await preloadDataResources(editorDataResources);
    let incoming = readBackup(text);
    if (copies) incoming = await asCopies(incoming);
    const importedModel = (row: unknown) => readImportedModelBackupRow(row, entry);
    const restore = () => restoreWorks(incoming, progress, importedModel, confirmNumbers, copies);
    try {
        progress.kind = 'models';
        await Promise.all(incoming.models.map(verifyComposedModel));
        // Every imported model's entries are read and checked before anything is written, one model at a time; the restore reads them again when it writes.
        for (const row of incoming.importedModels) await importedModel(row);
        const identityKind = incoming.enemies.length
            ? 'enemies'
            : incoming.behaviors.length
              ? 'behaviors'
              : incoming.weaponPackIdentities.some(row => row.identity)
                ? 'weapons'
                : incoming.opaqueRecords.length
                  ? 'backup'
                  : undefined;
        if (identityKind) progress.kind = identityKind;
        return await withLibraryLock('exclusive', restore, identityKind !== undefined);
    } catch (error) {
        if (error instanceof Error && ['INVALID_BACKUP', 'BACKUP_TOO_LARGE'].includes(error.message)) throw error;
        throw new BackupRestoreError(progress, error);
    }
}

type RestoreProgress = {kind: WorkCategory | 'backup'; step: 'validation' | 'confirmation' | 'saving' | 'verification'; counts: WorkCounts};
/** A stop written for the author, before anything is saved: the restore error shows this sentence instead of only naming the step. */
class RestoreRefusal extends Error {}
export class BackupRestoreError extends Error {
    readonly code = 'BACKUP_RESTORE_FAILED';
    constructor(
        readonly progress: RestoreProgress,
        cause: unknown
    ) {
        super(
            cause instanceof RestoreRefusal || isAuthorResourceRefusal(cause)
                ? cause.message
                : t('settings.restoreFailedStep', {
                      kind: t('settings.' + (progress.kind === 'backup' ? 'restoreWorks' : workKindLabel(progress.kind))),
                      step: t('settings.restoreStep_' + progress.step),
                      count: Object.values(progress.counts).reduce((sum, count) => sum + count, 0)
                  }),
            {cause}
        );
    }
}
function workKindLabel(kind: WorkCategory): string {
    return workKinds.find(row => row.category === kind)!.label;
}
const sameContent = (left: unknown, right: unknown) => canonicalResourceJson(left) === canonicalResourceJson(right);
function sameIdentity(domain: 'enemy' | 'behavior' | 'weapon', id: string, expected: WeaponPackIdentity['identity']): boolean {
    const saved = readPackIdentity(domain + ':' + localDocumentKey(id));
    if (saved.status === 'invalid' || saved.status === 'unavailable') throw Error(t('workshop.backup.identityUnavailable'));
    if (expected === null) return saved.status === 'missing';
    const matches = saved.status === 'found' && sameContent(saved.identity, expected);
    if (matches) verifyContentProjectIdentity(domain + ':' + localDocumentKey(id), expected);
    return matches;
}
/** 备份里的一件装备在本机已有的那件：内容一致、包归属一致（都没导出过，或同一个内容包）。恢复出的副本里行为的返回链接指向
 *  副本自己的页，所以按本机那件的 id 改写后再比。已被别的备份行认领的本机作品不再算；没有就返回 undefined，走副本恢复。 */
export function sameLocalEquipment(
    existing: readonly {id: string; data: unknown}[],
    state: ReturnType<typeof readBackup>['weapons'][number],
    identity: WeaponPackIdentity['identity'],
    claimed: ReadonlySet<string>,
    sameOwner: (id: string, identity: WeaponPackIdentity['identity']) => boolean
): string | undefined {
    return existing.find(
        row => !claimed.has(row.id) && sameContent(row.data, rebindNewEquipmentProject(state, state.blockId, row.id)) && sameOwner(row.id, identity)
    )?.id;
}
/** Skip only a byte-equivalent authored work with its exact package ownership. Never rename authored IDs. */
async function existingContent(domain: 'enemy' | 'behavior') {
    if (domain === 'enemy') {
        const store = await workStorage().enemies.open();
        try {
            return (await store.snapshotRows()).flatMap(row => {
                const data = currentStoredDocument('enemies', row);
                return data && isRecord(row) ? [{id: row.id as string, data}] : [];
            });
        } finally {
            store.close?.();
        }
    }
    return (await workStorage().behaviors.rows()).flatMap(row => {
        const data = currentStoredDocument('behaviors', row);
        return data && isRecord(row) ? [{id: row.id as string, data}] : [];
    });
}
/** Observe the existing admission receipt; its write and rollback semantics stay unchanged. */
async function restoreContentProject(
    store: Awaited<ReturnType<typeof openContentProjectStore>>,
    domain: 'enemy' | 'behavior',
    id: string,
    project: unknown,
    identity: WeaponPackIdentity['identity'],
    progress: RestoreProgress
) {
    progress.step = 'validation';
    await admitContentProject(
        {
            ...store,
            add: async (key, value) => {
                progress.step = 'saving';
                const receipt = await store.add(key, value);
                return {
                    ...receipt,
                    verify: async () => {
                        progress.step = 'verification';
                        await receipt.verify();
                    }
                };
            }
        },
        domain,
        id,
        project,
        identity
    );
    progress.step = 'saving';
}
async function restorePlan(incoming: ReturnType<typeof readBackup>, progress: RestoreProgress) {
    progress.kind = 'backup';
    const opaqueSkip = await inspectOpaqueRecords(incoming.opaqueRecords, progress);
    const skipped = emptyCounts(),
        counts = emptyCounts(),
        enemySkip = new Set<number>(),
        behaviorSkip = new Set<number>(),
        weaponSkip = new Map<number, string>();
    const modelSkip = new Set<string>();
    for (const [domain, rows, metadata, selected] of [
        ['enemy', incoming.enemies, incoming.enemyPackIdentities, enemySkip],
        ['behavior', incoming.behaviors, incoming.behaviorPackIdentities, behaviorSkip]
    ] as const) {
        progress.kind = domain === 'enemy' ? 'enemies' : 'behaviors';
        await assertContentAuthoredIdsAvailable(domain, rows, []);
        const existing = await existingContent(domain);
        for (const [index, data] of rows.entries())
            if (existing.some(row => sameContent(row.data, data) && sameIdentity(domain, row.id, metadata[index].identity))) selected.add(index);
        await assertContentAuthoredIdsAvailable(
            domain,
            rows.filter((_, index) => !selected.has(index)),
            existing.map(row => row.data)
        );
        skipped[progress.kind] = selected.size;
    }
    progress.kind = 'weapons';
    const weapons = await openEquipmentRecords();
    try {
        const existing = (await weapons.snapshotRows()).flatMap(row => {
            const data = currentStoredDocument('weapons', row);
            return data && isRecord(row) ? [{id: row.id as string, data}] : [];
        });
        for (const [index, state] of incoming.weapons.entries()) {
            const match = sameLocalEquipment(existing, state, incoming.weaponPackIdentities[index].identity, new Set(weaponSkip.values()), (id, identity) =>
                sameIdentity('weapon', id, identity)
            );
            if (match) weaponSkip.set(index, match);
        }
    } finally {
        weapons.close();
    }
    skipped.weapons = weaponSkip.size;
    progress.kind = 'models';
    for (const model of incoming.models) {
        const previous = await loadComposedModel(model.reference.id);
        if (previous) {
            if (!sameContent(previous, model)) throw Error(t('settings.restoreContentConflict'));
            skipped.models++;
            modelSkip.add(model.reference.id);
        }
    }
    progress.kind = 'audio';
    const audioStore = await workStorage().records('audio');
    try {
        for (const value of incoming.audio) {
            if (await audioStore.get(value.reference.id)) skipped.audio++;
        }
    } finally {
        audioStore.close();
    }
    progress.kind = 'rooms';
    const rooms = await workStorage().rooms.open();
    try {
        const existing = new Set((await rooms.list()).map(row => row.id));
        skipped.rooms = incoming.rooms.heads.filter(row => existing.has(row.id)).length;
    } finally {
        rooms.close();
    }
    const opaqueCounts = opaqueWorkCounts(incoming.opaqueRecords),
        opaqueSkipped = opaqueSkippedCounts(incoming.opaqueRecords, opaqueSkip);
    for (const kind of categories) {
        counts[kind] = (kind === 'rooms' ? incoming.rooms.heads.length : incoming[kind].length) - skipped[kind] + opaqueCounts[kind] - opaqueSkipped[kind];
        skipped[kind] += opaqueSkipped[kind];
    }
    return {preview: {counts, skipped}, enemySkip, behaviorSkip, weaponSkip, modelSkip};
}

async function restoreWorks(
    incoming: ReturnType<typeof readBackup>,
    progress: RestoreProgress,
    importedModel: (row: unknown) => Promise<StoredImportedModel>,
    confirmNumbers?: ConfirmBackupNumberRemap,
    copies = false
): Promise<WorkRestoreResult> {
    const counts = progress.counts,
        equipmentRepairs: string[] = [];
    const plan = await restorePlan(incoming, progress),
        {enemySkip, behaviorSkip, weaponSkip} = plan;
    const originalWeapons = incoming.weapons;
    let numberRemaps: readonly BackupNumberMapping[] = [];
    if (confirmNumbers) {
        const confirmed = await confirmNumberRemap(incoming, progress, plan, confirmNumbers);
        if (!confirmed) return {counts, equipmentRepairs, cancelled: true};
        ({incoming, numberRemaps} = confirmed);
    }
    // 副本不带包归属：跳过的装备接到本机那件，其余作为新作品写入。
    if (copies) incoming = {...incoming, weaponPackIdentities: incoming.weaponPackIdentities.map(row => ({...row, identity: null}))};
    // Imported-model bytes are the first write, after the author confirmed: rows are keyed by their own unique id; a missing one is added, and an unreadable one of the same id is replaced by the verified backup row. A readable row stays, so a later stop leaves nothing half-written.
    for (const row of incoming.importedModels) await restoreImportedModel(await importedModel(row));
    const weaponIds = incoming.weapons.map((_, index) => weaponSkip.get(index) ?? crypto.randomUUID()),
        enemyIds = incoming.enemies.map(() => crypto.randomUUID()),
        behaviorIds = incoming.behaviors.map(() => crypto.randomUUID());
    if (new Set(enemyIds).size !== enemyIds.length || new Set(behaviorIds).size !== behaviorIds.length) throw Error('Restored work identity collision');
    if (new Set(weaponIds).size !== weaponIds.length) throw Error('Restored equipment identity collision');
    for (const row of incoming.opaqueRecords) {
        const ids = row.kind === 'weapons' ? weaponIds : row.kind === 'enemies' ? enemyIds : row.kind === 'behaviors' ? behaviorIds : [];
        if (ids.includes(row.key)) throw Error('Restored work identity collision');
    }
    progress.kind = 'weapons';
    incoming = {
        ...incoming,
        weapons: incoming.weapons.map((state, index) => (weaponSkip.has(index) ? state : rebindNewEquipmentProject(state, state.blockId, weaponIds[index]!)))
    };
    progress.kind = 'rundowns';
    const rundowns = await rewriteRundownEquipment(incoming, originalWeapons, weaponIds, equipmentRepairs);
    // Validate every final stored document before importing rooms or any local works.
    progress.kind = 'rundowns';
    await prepareCoordinateMigration(rundowns.join(''));
    const parsedRundowns = rundowns.map(rundown => parseRundown(rundown));
    progress.kind = 'rooms';
    await verifyRoomArchive(incoming.rooms);
    progress.kind = 'weapons';
    const weapons = await openEquipmentRecords();
    let enemyStore: Awaited<ReturnType<typeof openContentProjectStore>> | undefined,
        behaviorStore: Awaited<ReturnType<typeof openContentProjectStore>> | undefined;
    const installed: string[] = [];
    try {
        progress.kind = 'enemies';
        enemyStore = await openContentProjectStore('enemy');
        progress.kind = 'behaviors';
        behaviorStore = await openContentProjectStore('behavior');
        for (const [domain, ids, store, skip] of [
            ['enemy', enemyIds, enemyStore, enemySkip],
            ['behavior', behaviorIds, behaviorStore, behaviorSkip]
        ] as const)
            for (const [index, id] of ids.entries()) {
                if (skip.has(index)) continue;
                progress.kind = domain === 'enemy' ? 'enemies' : 'behaviors';
                if (await store.has(id)) throw Error('Restored work identity collision');
                assertPackIdentityKeyAvailable(domain + ':' + localDocumentKey(id));
            }
        progress.kind = 'enemies';
        await assertContentRecoveryKeysAvailable(
            'enemy',
            enemyIds.filter((_, index) => !enemySkip.has(index))
        );
        const newEnemies = incoming.enemies.filter((_, index) => !enemySkip.has(index));
        if (newEnemies.length)
            await assertContentAuthoredIdsAvailable(
                'enemy',
                newEnemies,
                (await existingContent('enemy')).map(row => row.data)
            );
        progress.kind = 'behaviors';
        await assertContentRecoveryKeysAvailable(
            'behavior',
            behaviorIds.filter((_, index) => !behaviorSkip.has(index))
        );
        const newBehaviors = incoming.behaviors.filter((_, index) => !behaviorSkip.has(index));
        if (newBehaviors.length)
            await assertContentAuthoredIdsAvailable(
                'behavior',
                newBehaviors,
                (await existingContent('behavior')).map(row => row.data)
            );
        // Whole-library recovery preserves native numbers because its maps may name those numbers.
        // Never silently allocate around either unreadable local works or duplicate incoming rows.
        progress.kind = 'weapons';
        const equipmentLibrary = await weapons.snapshotRows(),
            opaqueWeapons = incoming.opaqueRecords.filter(row => row.kind === 'weapons').map(row => JSON.parse(row.raw) as unknown),
            occupied = occupiedEquipmentNumbers(
                [...equipmentLibrary, ...opaqueWeapons],
                incoming.weapons.some((_, index) => !weaponSkip.has(index))
            ),
            seen = new Map<number, string>();
        for (const [index, state] of incoming.weapons.entries()) {
            if (weaponSkip.has(index)) continue;
            const previous = equipmentLibrary.find(
                (row): row is Record<string, unknown> & {id: string; data: Record<string, unknown>} =>
                    isRecord(row) && typeof row.id === 'string' && isRecord(row.data) && row.data.blockId === state.blockId
            );
            if (occupied.has(state.blockId) || seen.has(state.blockId))
                throw Error(
                    t('workshop.number.backupCollision', {
                        number: state.blockId,
                        name:
                            previous && isRecord(previous.data) && typeof previous.data.name === 'string'
                                ? previous.data.name
                                : (previous?.id ?? seen.get(state.blockId) ?? '')
                    })
                );
            seen.set(state.blockId, state.name);
        }
        // Preflight all destination keys before writing any restored content. CAS still checks again when the equipment batch is admitted.
        for (const [index, id] of weaponIds.entries()) {
            if (weaponSkip.has(index)) continue;
            if (equipmentLibrary.some(row => isRecord(row) && row.id === id)) throw Error('Restored equipment identity collision');
            assertPackIdentityKeyAvailable('weapon:' + localDocumentKey(id));
        }
        const packageIdentities = restoredPackIdentities(incoming, plan, weaponIds, enemyIds, behaviorIds);
        const packageRoots = new Set<string>();
        for (const row of packageIdentities) {
            progress.kind = row.kind;
            const root = (row.identity.team + '-' + row.identity.name).toLowerCase();
            if (packageRoots.has(root)) throw Error(t('workshop.backup.identityCollision'));
            packageRoots.add(root);
            assertContentPackIdentitiesAvailable([row]);
        }
        await inspectOpaqueRecords(incoming.opaqueRecords, progress);
        for (const row of packageIdentities) {
            progress.kind = row.kind;
            progress.step = 'saving';
            if ('opaqueRaw' in row) {
                const key = packIdentityStorageKey(row.key),
                    existing = identityStorage().getItem(key);
                if (existing === null) identityStorage().setItem(key, row.opaqueRaw);
                else if (existing !== row.opaqueRaw) throw Error(t('settings.restoreContentConflict'));
                if (identityStorage().getItem(key) !== row.opaqueRaw) throw Error(t('workshop.backup.saveFailed'));
            } else {
                installRestoredPackIdentity(row.key, row.identity);
                installed.push(row.key);
            }
        }
        const checkIdentities = () => {
            const {kind, step} = progress;
            for (const row of packageIdentities) {
                progress.kind = row.kind;
                progress.step = 'verification';
                assertContentPackIdentitiesAvailable([row]);
                const saved = readPackIdentity(row.key);
                if (saved.status !== 'found' || JSON.stringify(saved.identity) !== JSON.stringify(row.identity))
                    throw Error('Package identity was not retained');
            }
            progress.kind = kind;
            progress.step = step;
        };
        checkIdentities();
        // The equipment part is one complete-library CAS and goes first: a failure here has written nothing else, and the Rundowns restored
        // after it only ever name equipment that is already stored. The other libraries below have their own stores, so a late failure leaves
        // their earlier restores in place; this is not an all-store transaction.
        progress.kind = 'weapons';
        const admitted = incoming.weapons.flatMap((state, index) =>
            weaponSkip.has(index) ? [] : [{id: weaponIds[index], data: state, updatedAt: Date.now()}]
        );
        if (admitted.length) {
            checkIdentities();
            await weapons.compareAndSetMany(equipmentLibrary, admitted);
            progress.step = 'verification';
            try {
                checkIdentities();
            } catch (error) {
                const reason = errorMessage(error);
                // Withdraw the unchanged new rows; if that is impossible keep them and say so.
                try {
                    await weapons.compareAndDelete(
                        [...equipmentLibrary, ...admitted],
                        admitted.map(row => row.id)
                    );
                } catch (cleanupError) {
                    throw new Error(t('workshop.number.backupVerificationFailed', {weapons: admitted.length, reason}), {cause: cleanupError});
                }
                throw error;
            }
            counts.weapons = admitted.length;
        }
        progress.kind = 'rooms';
        progress.step = 'saving';
        const rooms = await workStorage().rooms.open();
        try {
            const before = new Set((await rooms.list()).map(row => row.id));
            await rooms.import(incoming.rooms);
            counts.rooms = (await rooms.list()).filter(row => !before.has(row.id)).length;
        } finally {
            rooms.close();
        }
        progress.kind = 'rundowns';
        const maps = await workStorage().rundowns.open(),
            rundownIds: string[] = [];
        try {
            for (const rundown of parsedRundowns) {
                rundownIds.push(await maps.restore(rundown));
                counts.rundowns++;
            }
        } finally {
            maps.close();
        }
        for (const [index, draft] of incoming.enemies.entries()) {
            if (enemySkip.has(index)) continue;
            progress.kind = 'enemies';
            const id = enemyIds[index],
                copy = structuredClone(draft);
            await restoreContentProject(enemyStore, 'enemy', id, copy, incoming.enemyPackIdentities[index].identity, progress);
            counts.enemies++;
        }
        for (const [index, document] of incoming.behaviors.entries()) {
            if (behaviorSkip.has(index)) continue;
            progress.kind = 'behaviors';
            progress.step = 'saving';
            const id = behaviorIds[index],
                copy = structuredClone(document);
            await restoreContentProject(behaviorStore, 'behavior', id, copy, incoming.behaviorPackIdentities[index].identity, progress);
            counts.behaviors++;
        }
        await restoreModels(incoming.models, plan.modelSkip, progress, counts);
        await restoreAudio(incoming.audio, plan.preview.skipped, progress, counts);
        await restoreAnimations(incoming.animations, progress);
        await inspectOpaqueRecords(incoming.opaqueRecords, progress, true);
        // Last, so a name a restored enemy, behaviour or weapon holds is already taken.
        for (const [index, id] of rundownIds.entries()) installHostedPackIdentities(id, incoming.hostedPackIdentities[index]!);
        return {counts, skipped: plan.preview.skipped, equipmentRepairs, ...(numberRemaps.length ? {numberRemaps} : {})};
    } catch (error) {
        // Identities this run installed whose work never appeared would block a retry (a pack name is one owner's); a work that did appear keeps its identity.
        const has = {weapon: (id: string) => weapons.has(id), enemy: (id: string) => enemyStore!.has(id), behavior: (id: string) => behaviorStore!.has(id)};
        for (const key of installed) {
            const domain = key.slice(0, key.indexOf(':')) as keyof typeof has,
                id = localId(key.slice(domain.length + 1));
            try {
                if (id && !(await has[domain](id))) identityStorage().removeItem(packIdentityStorageKey(key));
            } catch {
                /* 清不掉就留着：多一条孤儿身份只会挡住重试，不会改动任何作品 */
            }
        }
        throw error;
    } finally {
        weapons.close();
        enemyStore?.close();
        behaviorStore?.close();
    }
}

/** 改号确认：要恢复的装备编号在本机已被占用时先换号，再让作者确认；确认后按原备份重出一次计划，和作者看到的不一致就停。
 *  返回换号后的备份和换号表，作者取消时返回 null。 */
async function confirmNumberRemap(
    incoming: ReturnType<typeof readBackup>,
    progress: RestoreProgress,
    plan: Awaited<ReturnType<typeof restorePlan>>,
    confirmNumbers: ConfirmBackupNumberRemap
): Promise<{incoming: ReturnType<typeof readBackup>; numberRemaps: readonly BackupNumberMapping[]} | null> {
    const {enemySkip, behaviorSkip, weaponSkip} = plan,
        originalWeapons = incoming.weapons;
    let numberRemaps: readonly BackupNumberMapping[] = [];
    progress.kind = 'weapons';
    const local = await openEquipmentRecords();
    let occupied: Set<number>;
    try {
        occupied = occupiedEquipmentNumbers(
            [...(await local.snapshotRows()), ...incoming.opaqueRecords.filter(row => row.kind === 'weapons').map(row => JSON.parse(row.raw) as unknown)],
            incoming.weapons.some((_, index) => !weaponSkip.has(index))
        );
    } finally {
        local.close();
    }
    for (const index of weaponSkip.keys()) occupied.delete(incoming.weapons[index].blockId);
    const taken = incoming.weapons.filter((row, index) => !weaponSkip.has(index) && occupied.has(row.blockId));
    if (taken.length) {
        let staged: ReturnType<typeof remapBackupEquipment>;
        try {
            staged = remapBackupEquipment(incoming, occupied);
        } catch (error) {
            // Equipment that differs from the local work holding its number is restored as a copy under a free number; when the
            // backup's own works name that equipment by number, the copy cannot be renumbered.
            if (errorMessage(error) !== t('settings.backupRemapUnsafe')) throw error;
            throw new RestoreRefusal(t('settings.backupRemapTaken', {names: taken.map(row => row.name).join(t('glance.listSeparator'))}), {cause: error});
        }
        numberRemaps = staged.mapping;
        incoming = {...incoming, weapons: staged.weapons, rundowns: staged.rundowns};
    }
    progress.kind = 'backup';
    progress.step = 'confirmation';
    if (!(await confirmNumbers(numberRemaps, plan.preview))) return null;
    progress.step = 'validation';
    const reviewed = await restorePlan({...incoming, weapons: originalWeapons}, progress);
    if (
        !sameContent(reviewed.preview, plan.preview) ||
        !sameContent([...reviewed.weaponSkip], [...weaponSkip]) ||
        !sameContent([...reviewed.enemySkip], [...enemySkip]) ||
        !sameContent([...reviewed.behaviorSkip], [...behaviorSkip])
    ) {
        progress.kind = 'backup';
        progress.step = 'confirmation';
        throw Error(t('settings.changed'));
    }
    return {incoming, numberRemaps};
}

/** 备份里每个 Rundown 引用的装备换成这次恢复出的副本：装备池、固定物品和哨塔工具读同一张旧键到新键的表，
 *  地点编号与物品数值快照不变。草稿里没有来源的装备池引用原样留着，Rundown 名记进 `equipmentRepairs`。 */
async function rewriteRundownEquipment(
    incoming: ReturnType<typeof readBackup>,
    originalWeapons: ReturnType<typeof readBackup>['weapons'],
    weaponIds: readonly string[],
    equipmentRepairs: string[]
): Promise<string[]> {
    const equipmentKeys = new Map(incoming.weaponIds.map((id, index) => [localDocumentKey(id), localDocumentKey(weaponIds[index])]));
    const rundowns: string[] = [];
    for (const text of incoming.rundowns) {
        const rundown: unknown = JSON.parse(text);
        if (!isRecord(rundown)) throw Error('INVALID_BACKUP');
        const references = rundown.weapons === undefined ? [] : rundown.weapons;
        try {
            validateWeaponReferences(references);
        } catch {
            throw Error('INVALID_BACKUP');
        }
        let needsRepair = false;
        const rewriteReference = (reference: RundownEquipmentReference, requireSource = false): RundownEquipmentReference => {
            const documentKey = equipmentKeys.get(reference.documentKey);
            // Incomplete saved drafts may still contain a missing pool reference.
            // Explicit fixed occurrences require a verifiable source before any writes.
            if (!documentKey) {
                if (requireSource) throw Error('INVALID_BACKUP');
                needsRepair = true;
                return reference;
            }
            return {...reference, documentKey};
        };
        const weapons = references.map(reference => rewriteReference(reference));
        // This is the same authoritative old-key -> imported-copy mapping as the pool.
        // Placement ids and Item numeric snapshots stay unchanged.
        // The complete rewritten Rundown is still parsed before any restore writes.
        if (Array.isArray(rundown.expeditions))
            for (const level of rundown.expeditions) {
                if (!isRecord(level) || !isRecord(level.project) || !Array.isArray(level.project.rooms)) continue;
                if (Array.isArray(level.project.systemObjects))
                    for (const object of level.project.systemObjects) {
                        if (!isRecord(object) || !isRecord(object.tool) || !isRecord(object.tool.reference) || object.tool.reference.kind !== 'workshop')
                            continue;
                        const oldKey = object.tool.reference.documentKey,
                            index = incoming.weaponIds.findIndex(id => localDocumentKey(id) === oldKey);
                        if (index < 0) throw Error('INVALID_BACKUP');
                        object.tool = await remapBackupSentryTool(
                            object.tool,
                            originalWeapons[index],
                            incoming.weapons[index],
                            localDocumentKey(weaponIds[index])
                        );
                    }
                for (const room of level.project.rooms) {
                    if (!isRecord(room) || !Array.isArray(room.fixedItems)) continue;
                    for (const item of room.fixedItems) {
                        if (!isRecord(item) || item.kind !== 'item' || item.reference === undefined) continue;
                        const source = [item.reference];
                        try {
                            validateWeaponReferences(source);
                        } catch {
                            throw Error('INVALID_BACKUP');
                        }
                        item.reference = rewriteReference(source[0]!, true);
                    }
                }
            }
        if (needsRepair) equipmentRepairs.push(typeof rundown.name === 'string' ? rundown.name : '');
        attachBackupRooms(rundown, incoming.rooms);
        rundowns.push(JSON.stringify({...rundown, ...(rundown.weapons !== undefined ? {weapons} : {})}));
    }
    return rundowns;
}

/** 打开 Rundown 只读它自带的房间清单。备份里 Rundown 引用的作者房间若自带清单里没有、而同一份备份的房间档案里有，
 *  就把这些房间的闭包并进它自带的清单，恢复出来的作品才能自己打开；两边都没有的引用原样留着，打开时点名。 */
export function attachBackupRooms(rundown: Record<string, unknown>, rooms: RoomLibraryArchive): void {
    const own = rundown.roomLibrary === undefined ? emptyRoomArchive() : decodeRoomArchive(rundown.roomLibrary),
        known = new Set(own.rooms.map(row => roomIdentity(row.reference))),
        carried = new Set(rooms.rooms.map(row => roomIdentity(row.reference))),
        missing = new Map<string, ResourceReference>();
    for (const level of Array.isArray(rundown.expeditions) ? rundown.expeditions : [])
        for (const room of isRecord(level) && isRecord(level.project) && Array.isArray(level.project.rooms) ? level.project.rooms : []) {
            const reference = isRecord(room) && isRecord(room.reference) ? room.reference : undefined;
            if (typeof reference?.id !== 'string' || typeof reference.revision !== 'string') continue;
            const key = roomIdentity({id: reference.id, revision: reference.revision});
            if (!known.has(key) && carried.has(key)) missing.set(key, {id: reference.id, revision: reference.revision});
        }
    if (!missing.size) return;
    rundown.roomLibrary = writeRoomArchiveValue(mergeRoomArchives(own, portableRoomArchive(rooms, [...missing.values()])));
}

/** 这次恢复要装回的包身份：新作品各按新键带上备份里的身份，读不出的行原样带回。 */
function restoredPackIdentities(
    incoming: ReturnType<typeof readBackup>,
    plan: Awaited<ReturnType<typeof restorePlan>>,
    weaponIds: readonly string[],
    enemyIds: readonly string[],
    behaviorIds: readonly string[]
) {
    return [
        ...incoming.weaponPackIdentities.flatMap((row, index) =>
            row.identity && !plan.weaponSkip.has(index)
                ? [{key: 'weapon:' + localDocumentKey(weaponIds[index]), identity: row.identity, kind: 'weapons' as const}]
                : []
        ),
        ...incoming.enemyPackIdentities.flatMap((row, index) =>
            row.identity && !plan.enemySkip.has(index)
                ? [{key: 'enemy:' + localDocumentKey(enemyIds[index]), identity: row.identity, kind: 'enemies' as const}]
                : []
        ),
        ...incoming.behaviorPackIdentities.flatMap((row, index) =>
            row.identity && !plan.behaviorSkip.has(index)
                ? [{key: 'behavior:' + localDocumentKey(behaviorIds[index]), identity: row.identity, kind: 'behaviors' as const}]
                : []
        ),
        ...opaqueIdentities(incoming.opaqueRecords).flatMap(row =>
            row.identity ? [{key: row.key, identity: row.identity, kind: row.kind, opaqueRaw: row.raw!}] : []
        )
    ];
}

/** 合成模型：备份里已有同一份的跳过（内容不同就停），新的写入后读回核对。 */
async function restoreModels(models: ReturnType<typeof readBackup>['models'], modelSkip: ReadonlySet<string>, progress: RestoreProgress, counts: WorkCounts) {
    progress.kind = 'models';
    for (const model of models) {
        progress.step = 'verification';
        const previous = await loadComposedModel(model.reference.id);
        if (modelSkip.has(model.reference.id)) {
            if (!previous || !sameContent(previous, model)) throw Error(t('settings.restoreContentConflict'));
            continue;
        }
        if (previous) throw Error(t('settings.restoreContentConflict'));
        progress.step = 'saving';
        await saveComposedModel(model);
        progress.step = 'verification';
        const stored = await loadComposedModel(model.reference.id);
        if (!stored || !sameContent(stored, model)) throw Error(t('settings.restoreContentConflict'));
        counts.models++;
    }
}
/** 音频：已有同一身份的记作跳过，新的写入后读回；读回内容不同也记作跳过。 */
async function restoreAudio(audio: ReturnType<typeof readBackup>['audio'], skipped: WorkCounts, progress: RestoreProgress, counts: WorkCounts) {
    progress.kind = 'audio';
    progress.step = 'saving';
    const audioStore = await workStorage().records('audio');
    skipped.audio = 0;
    try {
        for (const value of audio) {
            if (await audioStore.get(value.reference.id)) {
                skipped.audio++;
                continue;
            }
            await audioStore.add([{id: value.reference.id, data: value, updatedAt: Date.now()}]);
            progress.step = 'verification';
            const stored = await audioStore.get(value.reference.id);
            if (!stored) throw Error(t('settings.restoreContentConflict'));
            if (sameContent(stored.data, value)) counts.audio++;
            else skipped.audio++;
            progress.step = 'saving';
        }
    } finally {
        audioStore.close();
    }
}
/** 本机动作：按原样写回，已有同一 id 的保留，写入的每一行读回核对。 */
async function restoreAnimations(animations: ReturnType<typeof readBackup>['animations'], progress: RestoreProgress) {
    progress.kind = 'backup';
    progress.step = 'saving';
    const animationStore = await workStorage().records('animation');
    try {
        for (const row of animations) {
            if (await animationStore.has(row.id)) continue;
            await animationStore.add([row]);
            progress.step = 'verification';
            const added = await animationStore.get(row.id);
            if (!added || !sameContent(added, row)) throw Error(t('workshop.backup.saveFailed'));
            progress.step = 'saving';
        }
    } finally {
        animationStore.close();
    }
}
