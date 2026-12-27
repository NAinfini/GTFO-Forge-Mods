import {convertGlb, type ConvertedImportedModel, type ImportedImageCodec} from '../../forge/imported-model-convert.ts';
import {ImportedModelError} from '../../forge/imported-model-format.ts';
import {errorMessage} from '../../forge/json.ts';
import {reencodeAsPng} from '../../forge/lib/png-reencode.ts';

// 导入模型的转换在这个后台线程里做一次（合同 §8）：页面线程只收结果，大文件不会卡住界面。

export type ModelImportRequest = {bytes: Uint8Array; name: string};
export type ModelImportReply = {model: ConvertedImportedModel} | {code: string; params: Record<string, string | number>; message: string};

/** 贴图不是 8 位非隔行 PNG（JPEG 或别的 PNG 变体）时的重编码：按像素原样画一遍再存 PNG，不缩放。 */
const codec: ImportedImageCodec = reencodeAsPng;

const scope = globalThis as unknown as {
    onmessage: (event: MessageEvent<ModelImportRequest>) => void;
    postMessage: (reply: ModelImportReply, transfer?: Transferable[]) => void;
};
scope.onmessage = ({data}) => {
    void convertGlb(data.bytes, data.name, codec).then(
        // The mesh, the textures and the source GLB are handed over, not copied: a 30 MB import would otherwise be cloned on this thread and again unpacked on the page's.
        model =>
            scope.postMessage({model}, [
                ...new Set<ArrayBufferLike>([model.package.mesh.buffer, model.source.bytes.buffer, ...model.package.textures.map(texture => texture.buffer)])
            ] as ArrayBuffer[]),
        error =>
            scope.postMessage(
                error instanceof ImportedModelError
                    ? {code: error.code, params: error.params, message: error.message}
                    : {code: 'unreadable', params: {}, message: errorMessage(error)}
            )
    );
};
