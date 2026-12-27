import {communityModelResourceSchema, apiPath} from '../../forge/api-contract.ts';
import {bytesToBase64} from '../../forge/base64.ts';
import {base64Sha256} from '../../forge/lib/hash.ts';
import {verifyImportedModelPackage, type ImportedModelPackage} from '../../forge/imported-model.ts';
import {readImportedModelDescriptor} from '../../forge/imported-model-format.ts';
import {isRecord} from '../../forge/json.ts';
import type {ResourceReference} from '../../forge/resource-contracts.ts';
import {ResourceLedger, type ExportResources, type SingleResourceKind} from '../../forge/resource-snapshot.ts';
import {verifyForgeEngineResource} from '../../forge/runtime-resources.ts';
import {communityResourceRoutes} from '../api/community-resources.ts';
import {t} from '../i18n/i18n.ts';
import {getAnimation} from './animation-library.ts';
import {getAudioClip} from './audio-library.ts';
import {loadImportedModel} from './imported-models.ts';

// 取单件资源字节的唯一一处：社区按 ID 下载。被删除（墓碑、410、没有这一行）返回 null；网络不通、服务器忙或要登录抛
// `ResourceFetchError`，那是可重试的错误，不是移除。导出和预览都走这里，本机有字节的调用方先用本机。

export class ResourceFetchError extends Error {
    constructor(readonly reason: 'network' | 'login') {
        super(t(reason === 'login' ? 'sharedUi.resource.loginRequired' : 'sharedUi.resource.networkFailed'));
        this.name = 'ResourceFetchError';
    }
}

/** 这件资源已被删除；显示时写明，不算加载失败。 */
export class ResourceRemovedError extends Error {}

async function communityFetch(path: string, signal?: AbortSignal): Promise<Response | null> {
    let response: Response;
    try {
        // The server's cache headers decide: resource bytes come with `private, no-cache` and a content ETag, so a
        // repeat read revalidates (still authorised, a removed resource still answers 410) and gets a 304 instead of the bytes.
        response = await fetch(apiPath(path), {credentials: 'same-origin', signal});
    } catch (error) {
        if (signal?.aborted) throw error;
        throw new ResourceFetchError('network');
    }
    if (response.status === 410 || response.status === 404) return null;
    if (response.status === 401) throw new ResourceFetchError('login');
    if (!response.ok) throw new ResourceFetchError('network');
    return response;
}
async function downloadBytes(kind: SingleResourceKind, id: string, blob: string | null, signal?: AbortSignal): Promise<Uint8Array | null> {
    const response = await communityFetch(
        'community/' + communityResourceRoutes[kind] + '/' + encodeURIComponent(id) + '/download' + (blob ? '?blob=' + blob : ''),
        signal
    );
    if (!response) return null;
    try {
        return new Uint8Array(await response.arrayBuffer());
    } catch (error) {
        if (signal?.aborted) throw error;
        throw new ResourceFetchError('network');
    }
}

/** 一段社区音频、一张社区图片或一段社区动作的字节（base64）。 */
export async function communityResourceData(kind: 'audio' | 'image' | 'animation', id: string, signal?: AbortSignal): Promise<string | null> {
    const bytes = await downloadBytes(kind, id, null, signal);
    return bytes && bytesToBase64(bytes);
}

/** 一个社区模型的全部字节块，核对过哈希与 revision；不是这个 revision 就当作没有。 */
export async function communityModelPackage(reference: ResourceReference, signal?: AbortSignal): Promise<ImportedModelPackage | null> {
    const response = await communityFetch('community/models/' + encodeURIComponent(reference.id), signal);
    if (!response) return null;
    const body: unknown = await response.json();
    if (!isRecord(body) || body.status !== 'published') return null;
    const resource = communityModelResourceSchema.parse(body);
    if (resource.revision !== reference.revision) return null;
    const blob = async (hash: string) => {
        const bytes = await downloadBytes('model', reference.id, hash, signal);
        if (!bytes) throw new ResourceFetchError('network');
        return bytes;
    };
    const descriptorHash = resource.blobs.find(row => row.role === 'descriptor')?.hash;
    if (!descriptorHash) return null;
    const descriptorFile = await verifyForgeEngineResource(JSON.parse(new TextDecoder().decode(await blob(descriptorHash))));
    const descriptor = readImportedModelDescriptor(descriptorFile.payload);
    // The mesh and every distinct texture download at once once the descriptor names them.
    const hashes = [...new Set(descriptor.textures.map(texture => texture.sha256))],
        [mesh, ...bytes] = await Promise.all([blob(descriptor.mesh.sha256), ...hashes.map(blob)]),
        textures = new Map(hashes.map((hash, index) => [hash, bytes[index]!]));
    return verifyImportedModelPackage({
        reference,
        name: resource.name,
        descriptor,
        mesh: mesh!,
        textures: descriptor.textures.map(texture => textures.get(texture.sha256)!)
    });
}

/** 社区按 ID 取回的那一段：字节就是引用的 revision 才用，社区上已换成别的版本就当作没有（与 `communityModelPackage` 同一条）。 */
async function communityRevisionData(kind: 'audio' | 'animation', reference: ResourceReference, signal?: AbortSignal): Promise<string | null> {
    const data = await communityResourceData(kind, reference.id, signal);
    return data && base64Sha256(data) === reference.revision ? data : null;
}

/** 一段声音的字节：本机声音库有就用本机（读本机库时已核对 revision），否则按 ID 从社区取。 */
export async function soundData(reference: ResourceReference, signal?: AbortSignal): Promise<string | null> {
    const local = await getAudioClip(reference.id);
    return local?.reference.revision === reference.revision && local.data ? local.data : communityRevisionData('audio', reference, signal);
}

/** 一段动作的动作文件（base64）：本机动作库有就用本机，否则按 ID 从社区取。 */
export async function animationData(reference: ResourceReference, signal?: AbortSignal): Promise<string | null> {
    const local = await getAnimation(reference.id);
    return local?.reference.revision === reference.revision && local.data ? local.data : communityRevisionData('animation', reference, signal);
}

/** 一次导出的取字节入口：本机库有就用本机，否则按 ID 从社区取；图片没有本机库，本机图片的字节在作品里。 */
export function browserExportResources(signal?: AbortSignal): ExportResources {
    return {
        ledger: new ResourceLedger(),
        sound: reference => soundData(reference, signal),
        image: reference => communityResourceData('image', reference.id, signal),
        animation: reference => animationData(reference, signal),
        model: async reference => (await loadImportedModel(reference)) ?? communityModelPackage(reference, signal)
    };
}
