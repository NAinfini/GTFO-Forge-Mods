import {isRecord} from './json.ts';
import {importedModelIdPattern, importedModelResource, type ImportedModelPackage} from './imported-model.ts';
import {writeForgeEngineResource} from './runtime-resources.ts';
import {sha256Bytes} from './lib/hash.ts';
import {writeZip} from './lib/zip-codec.ts';
import {readResourceRights, type ResourceRights} from './resource-rights.ts';

/** 社区导入模型（合同 §4.5 Y19）的上传包。客户端转换一次后把同一份字节打成这个包上传，服务器只核对、不重编码。
 *  包是一个 ZIP：`manifest.json` 加每个字节块 `blobs/<sha256>`：描述符（kind 为 `model` 的 `.resource.forge` 文件）、它的 payload 列出的
 *  mesh 与各张贴图 PNG，以及玩家上传时的源 glb。mesh、贴图、面数与材质数都从描述符读，清单不重复它们；
 *  描述符与 mesh 的格式、revision 的算法归 `imported-model.ts`，服务器与客户端读同一份。 */
export const communityModelPackage = {manifest: 'manifest.json', blob: (hash: string) => 'blobs/' + hash} as const;
const digest = /^[a-f0-9]{64}$/;
const maxName = 80,
    maxOrigin = 32 * 1024;

export interface CommunityModelBlob {
    hash: string;
    bytes: number;
}
/** The origin a conversion of a third-party geomorph package issued for a model it took out (Server/resources/geomorph-origin.cts): kept with the model in My Models and sent back with the upload. */
export interface CommunityModelOrigin {
    record: string;
    signature: string;
}
export interface CommunityModelManifest {
    reference: {id: string; revision: string};
    name: string;
    rights: ResourceRights;
    agreeRedistribution: true;
    /** 运行资源描述符文件；它的 sha256 只是这个字节块的名字，revision 另算（`importedModelResource`）。 */
    descriptor: CommunityModelBlob;
    /** 玩家上传的源 glb，计入模型额度；它的哈希就是转换前的源对象，投诉删除时一并封禁。
     *  Geo 包自带模型的源对象哈希只能由服务器从自己的转换得出（签名的 origin），不收客户端填的哈希。 */
    source: CommunityModelBlob;
    /** Only a model from a geomorph package has one; the server checks its signature, the account and the source glb, and reads the attribution, the rights and the source object hashes from it. */
    origin?: CommunityModelOrigin;
}
const fail = (): never => {
    throw Error('INVALID_MODEL');
};
const noRights = (): never => {
    throw Error('RIGHTS_REQUIRED');
};
const exact = (value: unknown, required: readonly string[], optional: readonly string[] = []): Record<string, unknown> => {
    if (
        !isRecord(value) ||
        required.some(key => !Object.hasOwn(value, key)) ||
        Object.keys(value).some(key => !required.includes(key) && !optional.includes(key))
    )
        return fail();
    return value;
};
function blob(value: unknown): CommunityModelBlob {
    const row = exact(value, ['hash', 'bytes']);
    if (typeof row.hash !== 'string' || !digest.test(row.hash) || typeof row.bytes !== 'number' || !Number.isSafeInteger(row.bytes) || row.bytes < 1) fail();
    return row as unknown as CommunityModelBlob;
}
/** 清单的结构检查；数值上限（面数、材质、贴图、大小）按服务端配置另判。 */
export function readCommunityModelManifest(value: unknown): CommunityModelManifest {
    const row = exact(value, ['reference', 'name', 'rights', 'agreeRedistribution', 'descriptor', 'source'], ['origin']);
    if (row.origin !== undefined) {
        const origin = exact(row.origin, ['record', 'signature']);
        if (typeof origin.record !== 'string' || origin.record.length > maxOrigin || typeof origin.signature !== 'string' || !digest.test(origin.signature))
            fail();
    }
    const reference = exact(row.reference, ['id', 'revision']);
    if (
        typeof reference.id !== 'string' ||
        !importedModelIdPattern.test(reference.id) ||
        typeof reference.revision !== 'string' ||
        !digest.test(reference.revision)
    )
        fail();
    if (typeof row.name !== 'string' || row.name.trim() !== row.name || !row.name || row.name.length > maxName || /[\u0000-\u001f\u007f]/.test(row.name))
        fail();
    if (!readResourceRights(row.rights)) noRights();
    if (row.agreeRedistribution !== true) throw Error('REDISTRIBUTION_REQUIRED');
    if (blob(row.source).hash === blob(row.descriptor).hash) fail();
    return row as unknown as CommunityModelManifest;
}

/** 把「我的模型」里的一个导入模型打成上传包：描述符用同一份算法重建（revision 不变），mesh、贴图与源 glb 原样放进去；转换出的模型带回签名来源记录。 */
export async function writeCommunityModelPackage(
    model: ImportedModelPackage,
    source: Uint8Array,
    rights: ResourceRights,
    origin?: CommunityModelOrigin
): Promise<Uint8Array> {
    const descriptor = new TextEncoder().encode(writeForgeEngineResource(await importedModelResource(model.reference.id, model.descriptor)));
    const files: Record<string, Uint8Array> = {};
    const put = async (bytes: Uint8Array): Promise<CommunityModelBlob> => {
        const hash = await sha256Bytes(bytes);
        files[communityModelPackage.blob(hash)] = bytes;
        return {hash, bytes: bytes.length};
    };
    const manifest: CommunityModelManifest = {
        reference: {id: model.reference.id, revision: model.reference.revision},
        name: model.name,
        rights,
        agreeRedistribution: true,
        descriptor: await put(descriptor),
        source: await put(source),
        ...(origin ? {origin} : {})
    };
    await put(model.mesh);
    for (const texture of model.textures) await put(texture);
    files[communityModelPackage.manifest] = new TextEncoder().encode(JSON.stringify(manifest));
    return writeZip(files);
}
