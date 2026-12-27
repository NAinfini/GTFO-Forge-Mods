import {sha256Bytes} from './lib/hash.ts';
import {importedModelResource, newImportedModelId, verifyImportedModelPackage, type ImportedModelPackage} from './imported-model.ts';
import {requireImported} from './imported-model-format.ts';
import {convertGlbModel, type ImportedImageCodec} from './imported-model-glb.ts';

// 网站这一层的模型导入（合同 §8「玩家上传模型」）：在浏览器后台线程里把 `.glb` 交给共享转换器（imported-model-glb.ts），
// 再给结果加上导入模型的资源身份并核对成包；本机、发布与导出用的就是这一份字节。

export type {ImportedImageCodec};

export interface ConvertedImportedModel {
    package: ImportedModelPackage;
    source: {name: string; sha256: string; bytes: Uint8Array};
    stats: {faces: number; vertices: number; materials: number; textures: number};
}

/** 同一份字节、同一个 codec 总是得到同样的 mesh、描述符与 revision；只有包的 id 每次导入新建。 */
export async function convertGlb(input: Uint8Array, name: string, codec: ImportedImageCodec): Promise<ConvertedImportedModel> {
    const bytes = Uint8Array.from(input),
        title = name.replace(/\.glb$/i, '').trim();
    requireImported(title.length > 0 && !/[\u0000-\u001f\u007f]/.test(title), 'name');
    const {descriptor, mesh, textures, stats} = await convertGlbModel(bytes, codec);
    const resource = await importedModelResource(newImportedModelId(), descriptor);
    const verified = await verifyImportedModelPackage({reference: resource.reference, name: title, descriptor, mesh, textures});
    return {package: verified, source: {name, sha256: await sha256Bytes(bytes), bytes}, stats};
}
