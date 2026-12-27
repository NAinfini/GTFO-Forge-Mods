import type {ConvertedImportedModel} from '../../forge/imported-model-convert.ts';
import {importedModelIdPattern, verifyImportedModelPackage, type ImportedModelPackage} from '../../forge/imported-model.ts';
import {requireImported} from '../../forge/imported-model-format.ts';
import {isRecord} from '../../forge/json.ts';
import type {ResourceReference} from '../../forge/resource-contracts.ts';
import type {CommunityModelOrigin} from '../../forge/community-model.ts';
import {readResourceRights, type ResourceRights} from '../../forge/resource-rights.ts';
import {sha256Bytes} from '../../forge/lib/hash.ts';
import type {LocalRecords} from './local-records.ts';
import {evictOnFailure} from '../../forge/storage/transaction-settle.ts';
import {workStorage} from '../host-ports.ts';

// 本机的导入模型库：每个导入模型一行，id 是 `imported:<uuid>`，字节原样存（不转 base64）。作品里只写 `{id,revision}` 引用，
// 所以在这里删除一行会让引用它的作品读不到字节；每行同时留着玩家导入的源 `.glb`（合同 §8：玩家上传保留源文件）。

export interface ImportedModelSourceFile {
    name: string;
    sha256: string;
    bytes: Uint8Array;
}
/** origin：只有从 geomorph 包转换出的模型带，是转换那次服务器签发的来源记录（源包、源对象哈希、上传前说明的权利）；上传到社区时原样带回。
 *  rights：作者公开它时选的来源，写回这一行作来源证据，下次公开直接带出。 */
export interface StoredImportedModel {
    package: ImportedModelPackage;
    source: ImportedModelSourceFile;
    importedAt: number;
    origin?: CommunityModelOrigin;
    rights?: ResourceRights;
}

async function withModels<R>(run: (records: LocalRecords) => Promise<R>): Promise<R> {
    const records = await workStorage().records('imported-model');
    try {
        return await run(records);
    } finally {
        records.close();
    }
}

/** 存一行前后用的同一道核对：描述符、各旁文件哈希、mesh 内容、revision 与源 `.glb` 的哈希。 */
async function verifyStored(value: StoredImportedModel): Promise<StoredImportedModel> {
    const checked = await verifyImportedModelPackage(value.package);
    requireImported((await sha256Bytes(value.source.bytes)) === value.source.sha256, 'source-hash');
    const rights = readResourceRights(value.rights);
    return {package: checked, source: value.source, importedAt: value.importedAt, ...(value.origin ? {origin: value.origin} : {}), ...(rights ? {rights} : {})};
}

/** 预览读过的导入模型包，按 id@revision 记住同一次读取；本模块写入一行时作废这个 id 的记录（导入模型只在这里写）。 */
const loaded = new Map<string, Promise<ImportedModelPackage | undefined>>();
const forgetLoaded = (id: string) => {
    for (const key of loaded.keys()) if (key.startsWith(id + '@')) loaded.delete(key);
};

export function saveImportedModel(converted: ConvertedImportedModel, origin?: CommunityModelOrigin): Promise<void> {
    return verifyStored({package: converted.package, source: converted.source, importedAt: Date.now(), ...(origin ? {origin} : {})}).then(stored =>
        withModels(async records => {
            await records.put({id: stored.package.reference.id, data: stored, updatedAt: stored.importedAt});
            forgetLoaded(stored.package.reference.id);
        })
    );
}

const readRow = (data: unknown): StoredImportedModel => {
    requireImported(isRecord(data) && isRecord(data.package) && isRecord(data.source) && typeof data.importedAt === 'number', 'row');
    return data as unknown as StoredImportedModel;
};

async function readImportedPackage(reference: ResourceReference): Promise<ImportedModelPackage | undefined> {
    const row = await withModels(records => records.get(reference.id));
    if (!row) return undefined;
    try {
        // 画模型用不到玩家导入的源 `.glb`，这里只核包本身；源文件在备份与公开时整行核对（`readStoredImportedModel`）。
        const checked = await verifyImportedModelPackage(readRow(row.data).package);
        return checked.reference.revision === reference.revision ? checked : undefined;
    } catch {
        return undefined;
    }
}

/** 按引用取一个导入模型的包；没有这一行、字节坏了或 revision 与引用不同都返回 undefined（调用方按「缺失零件」处理，不悄悄换别的）。
 *  读到的包记住，同一页再进视口不再开库、核哈希；没读到的不记，别的标签页导入后下次就能读到。 */
export function loadImportedModel(reference: ResourceReference): Promise<ImportedModelPackage | undefined> {
    if (!importedModelIdPattern.test(reference.id)) return Promise.resolve(undefined);
    const key = reference.id + '@' + reference.revision;
    let promise = loaded.get(key);
    if (!promise) {
        promise = readImportedPackage(reference);
        loaded.set(key, promise);
        const forget = () => {
            if (loaded.get(key) === promise) loaded.delete(key);
        };
        // 开库失败（库被锁住、存储不可用）也不记：失败交给等它的调用方，下次重新读。
        void evictOnFailure(promise, forget).then(found => {
            if (!found) forget();
        });
    }
    return promise;
}

/** 这台电脑的本机库里有没有这个模型的一行，不读字节。 */
export const importedModelStored = (id: string): Promise<boolean> => withModels(records => records.has(id));

/** 本机库里每一行的 id，不读字节；读不出的行也列出。 */
export const importedModelIds = (): Promise<string[]> => withModels(async records => (await records.catalog()).map(row => row.id));

/** 按 id 读一行并整行核对；没有这一行或读不出来返回 undefined。 */
export async function readStoredImportedModel(id: string): Promise<StoredImportedModel | undefined> {
    const row = await withModels(records => records.get(id));
    if (!row) return undefined;
    try {
        return await verifyStored(readRow(row.data));
    } catch {
        return undefined;
    }
}

/** 备份清单里的一行：只有身份与描述；网格、贴图与源文件各是 zip 里按自身 sha256 命名的一个原样条目。 */
export interface ImportedModelBackupRow {
    reference: ResourceReference;
    name: string;
    descriptor: ImportedModelPackage['descriptor'];
    source: {name: string; sha256: string};
    importedAt: number;
    origin?: CommunityModelOrigin;
    rights?: ResourceRights;
}
const blobEntry = (sha256: string) => 'blobs/' + sha256;
export const importedModelBackupRow = (value: StoredImportedModel): ImportedModelBackupRow => ({
    reference: value.package.reference,
    name: value.package.name,
    descriptor: value.package.descriptor,
    source: {name: value.source.name, sha256: value.source.sha256},
    importedAt: value.importedAt,
    ...(value.origin ? {origin: value.origin} : {}),
    ...(value.rights ? {rights: value.rights} : {})
});
/** 这一行要写进 zip 的条目：条目名是字节的 sha256，同样的字节只写一次。网格是原始数组，压缩收益大；贴图与源 `.glb` 内已是压缩数据，原样存。 */
export const importedModelBackupEntries = (value: StoredImportedModel): [string, Uint8Array, boolean][] => [
    [blobEntry(value.package.descriptor.mesh.sha256), value.package.mesh, false],
    ...value.package.descriptor.textures.map((texture, index): [string, Uint8Array, boolean] => [
        blobEntry(texture.sha256),
        value.package.textures[index]!,
        true
    ]),
    [blobEntry(value.source.sha256), value.source.bytes, true]
];
/** 备份行加上它的条目还原成存储行并整行重新核对；读不出来、缺条目或哈希不符都抛错。 */
export async function readImportedModelBackupRow(value: unknown, entry: (name: string) => Promise<Uint8Array>): Promise<StoredImportedModel> {
    requireImported(
        isRecord(value) &&
            isRecord(value.source) &&
            isRecord(value.descriptor) &&
            isRecord(value.descriptor.mesh) &&
            Array.isArray(value.descriptor.textures) &&
            typeof value.name === 'string' &&
            typeof value.source.name === 'string' &&
            typeof value.source.sha256 === 'string' &&
            typeof value.importedAt === 'number' &&
            Object.keys(value).every(key => ['reference', 'name', 'descriptor', 'source', 'importedAt', 'origin', 'rights'].includes(key)) &&
            (value.origin === undefined || (isRecord(value.origin) && typeof value.origin.record === 'string' && typeof value.origin.signature === 'string')) &&
            (value.rights === undefined || readResourceRights(value.rights) !== undefined),
        'row'
    );
    const row = value as unknown as ImportedModelBackupRow,
        read = (sha256: unknown) => {
            requireImported(typeof sha256 === 'string' && /^[0-9a-f]{64}$/.test(sha256), 'row');
            return entry(blobEntry(sha256 as string));
        };
    return verifyStored({
        package: {
            reference: row.reference,
            name: row.name,
            descriptor: row.descriptor,
            mesh: await read(row.descriptor.mesh.sha256),
            textures: await Promise.all(row.descriptor.textures.map(texture => read(isRecord(texture) ? texture.sha256 : undefined)))
        },
        source: {name: row.source.name, sha256: row.source.sha256, bytes: await read(row.source.sha256)},
        importedAt: row.importedAt,
        ...(row.origin ? {origin: row.origin} : {}),
        ...(row.rights ? {rights: row.rights} : {})
    });
}

/** 已有同 id 且读得出、核对通过的行不动（恢复备份时同一个模型不覆盖）；同 id 的行已损坏时，备份里这份核对过的行把它换掉，
 *  否则恢复出来的作品继续引用一个读不出的模型。返回是否写入。 */
export function restoreImportedModel(value: StoredImportedModel): Promise<boolean> {
    return withModels(async records => {
        const id = value.package.reference.id,
            existing = await records.get(id);
        if (existing) {
            try {
                await verifyStored(readRow(existing.data));
                return false;
            } catch {
                await records.put({id, data: value, updatedAt: value.importedAt});
                forgetLoaded(id);
                return true;
            }
        }
        await records.add([{id, data: value, updatedAt: value.importedAt}]);
        forgetLoaded(id);
        return true;
    });
}
/** 这个模型公开时的来源：转换出的模型读签名来源记录里上传前声明的那份（不能改选），其余读作者上次公开时写回的那份。 */
export function importedModelRights(value: StoredImportedModel): {rights?: ResourceRights; locked: boolean} {
    if (value.origin) {
        let rights: ResourceRights | undefined;
        try {
            const record: unknown = JSON.parse(value.origin.record);
            rights = isRecord(record) ? readResourceRights(record.rights) : undefined;
        } catch {
            rights = undefined;
        }
        return {...(rights ? {rights} : {}), locked: !!rights};
    }
    return {...(value.rights ? {rights: value.rights} : {}), locked: false};
}
