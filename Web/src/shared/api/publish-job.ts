import {ApiError, requestJson} from './api.ts';
import {endpoints} from '../../forge/api-contract.ts';
import {sha256Bytes} from '../../forge/lib/hash.ts';
import {createListeners} from '../../forge/lib/listeners.ts';
import {sleep} from '../../forge/lib/await-data.ts';
import {splitPublication} from '../../forge/publication-objects.ts';
import {isRecord} from '../../forge/json.ts';

/** 发布 / 检查走的阶段：浏览器自己的 `upload`，之后是服务器任务上报的阶段（queued、assembling、validating、admitting、committing）。 */
type StageListener = (stage: string) => void;
const stages = createListeners<[string]>();
/** 订阅发布进度；返回取消订阅。界面在发布表单旁显示当前阶段。 */
export const onPublishStage = (listener: StageListener): (() => void) => stages.subscribe(listener);
const report = stages.emit;

const gzip = (bytes: Uint8Array) => new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
const json = (csrf: string) => ({'Content-Type': 'application/json', 'X-CSRF-Token': csrf});
/** 轮询间隔：任务通常几百毫秒到几秒，先密后疏。 */
const pollDelay = (attempt: number) => Math.min(1000, 150 + attempt * 100);

/**
 * 发布 / 检查一份作品：先按语义切块，只上传服务器还没有的块（原始字节，不经 base64），再提交只含骨架的小请求；
 * 服务器回 202 和任务编号，这里轮询到任务结束，结果与整份同步提交时的响应一致（失败按原错误码抛 ApiError）。
 * 没有可切的块（小作品、其它种类）时骨架就是整份作品，只是少了上传这一步。
 */
export async function submitPublication(url: string, payload: Record<string, unknown>, csrf: string, signal?: AbortSignal): Promise<unknown> {
    const {kind, project: whole, contentPackage} = payload;
    if (typeof kind !== 'string') throw Error('A publication names its kind');
    const {project, objects} = await splitPublication(kind, whole, sha256Bytes);
    // 导出包同样以原始字节上传；发布请求里只剩它的摘要。
    const commit: Record<string, unknown> = {...payload, project};
    let zipped = ''; // 导出包本身已是压缩的 ZIP，不再压一遍。
    if (contentPackage !== undefined) {
        const {archive} = contentPackage as {archive: Uint8Array},
            archiveSha256 = await sha256Bytes(archive);
        objects.set(archiveSha256, archive);
        commit.contentPackage = {archiveSha256};
        zipped = archiveSha256;
    }
    if (objects.size) {
        report('upload');
        const missing = await requestJson(endpoints.community + '/uploads/missing', {
            method: 'POST',
            headers: json(csrf),
            signal,
            body: JSON.stringify({objects: [...objects].map(([sha256, bytes]) => ({sha256, size: bytes.length}))})
        });
        if (!isRecord(missing) || !Array.isArray(missing.missing)) throw new ApiError(new Response(null, {status: 200}), 'INVALID_RESPONSE');
        for (const hash of missing.missing) {
            if (typeof hash !== 'string' || !objects.has(hash)) throw new ApiError(new Response(null, {status: 200}), 'INVALID_RESPONSE');
            const bytes = objects.get(hash)!,
                packed = hash !== zipped;
            await requestJson(endpoints.community + '/uploads/' + hash, {
                method: 'POST',
                headers: {'Content-Type': 'application/octet-stream', 'X-CSRF-Token': csrf, ...(packed ? {'Content-Encoding': 'gzip'} : {})},
                body: packed ? await gzip(bytes) : (bytes as BodyInit),
                signal
            });
        }
    }
    // 骨架请求体经浏览器原生 gzip 压缩发出：服务端上传上限按收到的压缩字节判，解压后另有上限（CompressionStream 不支持 br）。
    const body = await gzip(new TextEncoder().encode(JSON.stringify(commit)));
    const accepted = await requestJson(url, {method: 'POST', headers: {...json(csrf), 'Content-Encoding': 'gzip'}, body, signal});
    if (!isRecord(accepted) || typeof accepted.jobId !== 'string') throw new ApiError(new Response(null, {status: 200}), 'INVALID_RESPONSE');
    for (let attempt = 0; ; attempt++) {
        const job = await requestJson(endpoints.community + '/jobs/' + accepted.jobId, {signal});
        if (!isRecord(job)) throw new ApiError(new Response(null, {status: 200}), 'INVALID_RESPONSE');
        if (isRecord(job.result)) {
            const {status, body: result} = job.result;
            if (typeof status !== 'number') throw new ApiError(new Response(null, {status: 200}), 'INVALID_RESPONSE');
            if (status < 400) return result;
            const error = isRecord(result) && isRecord(result.error) ? result.error : null;
            throw new ApiError(
                new Response(JSON.stringify(result), {status, headers: {'Content-Type': 'application/json'}}),
                typeof error?.code === 'string' ? error.code : 'REQUEST_FAILED',
                undefined,
                error
            );
        }
        if (typeof job.stage === 'string') report(job.stage);
        await sleep(pollDelay(attempt), signal);
    }
}
