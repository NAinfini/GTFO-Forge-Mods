import {formatVersion} from '../../forge/forge-version.ts';
import {strFromU8, strToU8} from 'fflate';
import {isRecord} from '../../forge/json.ts';
import {openZipWriter} from '../../forge/lib/zip.ts';
import {readStoredZip} from '../../forge/lib/zip-codec.ts';
import {emptyRoomArchive, writeRoomArchiveValue} from '../../forge/room/room-library-model.ts';
import type {HostedPackIdentity, StoredPackIdentity} from './content-pack-identities.ts';
import {importedModelBackupEntries, importedModelBackupRow, type StoredImportedModel} from './imported-models.ts';

/* 本站只有一种作品备份：zip 里的 backup.json 是清单，顶层是 {format, schemaVersion} 加作品；导入模型的网格、贴图与源文件
 * 不进清单，各是一个按自身 sha256 命名的原样条目（blobs/<sha256>）。设置页的全站备份装本机全部作品，
 * 各工坊的「作品名.<种类>.forge」装这一件作品和它恢复后要能独立打开的本机依赖。写入在这里，读取与合并恢复在 all-backup.ts。 */
export const backupFormat = 'gtfo-forge-backup';
export const backupEntry = 'backup.json';
/** One entry (the manifest or one binary) and a whole file, within ZIP32. */
export const backupLimit = 256 * 1024 * 1024,
    backupArchiveLimit = 2 * 1024 * 1024 * 1024;
export const backupZipLimits = {maxArchiveBytes: backupArchiveLimit, maxEntries: 65534, maxEntryBytes: backupLimit, maxTotalBytes: backupArchiveLimit};
export type BackupKind = 'rundown' | 'weapon' | 'enemy' | 'behavior' | 'room' | 'model';
export type PackIdentityRow = {id: string; identity: StoredPackIdentity | null};
export interface BackupWorks {
    rundowns: string[];
    /** Per Rundown, in the same order: the package identities of the behaviours it holds itself. */
    hostedPackIdentities: HostedPackIdentity[][];
    rooms: unknown;
    enemies: unknown[];
    enemyIds: string[];
    enemyPackIdentities: PackIdentityRow[];
    weapons: unknown[];
    weaponIds: string[];
    weaponPackIdentities: PackIdentityRow[];
    behaviors: unknown[];
    behaviorIds: string[];
    behaviorPackIdentities: PackIdentityRow[];
    models: unknown[];
    audio: unknown[];
    animations: unknown[];
    /** Stored rows this site can no longer read, carried byte for byte. */ opaqueRecords: unknown[];
}
export const emptyBackupWorks = (): BackupWorks => ({
    rundowns: [],
    hostedPackIdentities: [],
    rooms: writeRoomArchiveValue(emptyRoomArchive()),
    enemies: [],
    enemyIds: [],
    enemyPackIdentities: [],
    weapons: [],
    weaponIds: [],
    weaponPackIdentities: [],
    behaviors: [],
    behaviorIds: [],
    behaviorPackIdentities: [],
    models: [],
    audio: [],
    animations: [],
    opaqueRecords: []
});

/** The single writer. `models` are the imported models the works carry, read one at a time: each one's bytes go into the
 *  ZIP (off the page's thread) and are released before the next is read. */
export async function writeBackup(works: BackupWorks, models: AsyncIterable<StoredImportedModel> = (async function* () {})()): Promise<Blob> {
    const zip = openZipWriter(backupZipLimits),
        written = new Set<string>(),
        importedModels = [];
    try {
        for await (const model of models) {
            importedModels.push(importedModelBackupRow(model));
            for (const [name, bytes, stored] of importedModelBackupEntries(model))
                if (!written.has(name)) {
                    written.add(name);
                    await zip.add(name, bytes, stored);
                }
        }
        const content = strToU8(JSON.stringify({format: backupFormat, schemaVersion: formatVersion, ...works, importedModels}));
        if (content.byteLength > backupLimit) throw Error('BACKUP_TOO_LARGE');
        await zip.add(backupEntry, content);
        return await zip.finish();
    } catch (error) {
        zip.close();
        if (error instanceof Error && error.message === 'zip-budget') throw Error('BACKUP_TOO_LARGE');
        throw error;
    }
}
/** Whether a parsed `backup.json` is this envelope at this version. */
export const isBackupManifest = (value: unknown): value is Record<string, unknown> =>
    isRecord(value) && value.format === backupFormat && value.schemaVersion === formatVersion;
/** A whole backup file already in memory, as the build tools read the libraries they write: its checked `backup.json`.
 *  The site reads a chosen file entry by entry in all-backup.ts. */
export function readBackupManifest(archive: Uint8Array): Record<string, unknown> {
    const entry = readStoredZip(archive, backupZipLimits).get(backupEntry);
    const value: unknown = entry && JSON.parse(strFromU8(entry));
    if (!isBackupManifest(value)) throw Error('INVALID_BACKUP');
    return value;
}
const fileStem = (name: string, kind: string) =>
    name
        .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
        .replace(/[. ]+$/g, '')
        .slice(0, 80) || kind;
/** `作品名.<种类>.forge`; `suffix` names a special copy of the same kind (still ending in `.<种类>.forge`). */
export function backupFileName(name: string, kind: BackupKind, suffix?: string): string {
    return fileStem(name, kind) + (suffix ? '-' + fileStem(suffix, kind) : '') + '.' + kind + '.forge';
}
