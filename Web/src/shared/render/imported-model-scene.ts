import {BoxGeometry, EdgesGeometry, Group, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial} from 'three';
import type {GLTF} from 'three/addons/loaders/GLTFLoader.js';
import {isRemovedResource, resourceState} from '../api/community-resources.ts';
import type {ResourceReference} from '../../forge/resource-contracts.ts';
import {type ImportedModelPackage} from '../../forge/imported-model.ts';
import {loadImportedModel} from '../storage/imported-models.ts';
import {communityModelPackage, ResourceFetchError} from '../storage/resource-bytes.ts';
import {notify} from '../ui/toast.tsx';
import {buildImportedScene} from './imported-model-build.ts';

// 预览视口里的导入模型：本机库或社区里取到字节就按 imported-model-build.ts 的唯一画法建出来，取不到就画占位框。

const previewFolder = 'imported-model/';
/** 预览视口用 `'/'+file+'?v='+revision` 找模型；导入模型的 file 是这个，由 `ModelLoader.loadAsync` 认出来。尺寸来自引用快照，只用来画占位框。 */
export const importedModelPreviewFile = (reference: ResourceReference, size?: readonly number[]) =>
    previewFolder + encodeURIComponent(reference.id) + (size ? '/' + size.join(',') : '');

export function importedModelPreviewReference(url: string): (ResourceReference & {size?: number[]}) | null {
    const address = new URL(url, location.href);
    if (address.origin !== location.origin || !address.pathname.startsWith('/' + previewFolder)) return null;
    const revision = address.searchParams.get('v');
    if (!revision) return null;
    const [id, size] = address.pathname.slice(previewFolder.length + 1).split('/');
    return {id: decodeURIComponent(id!), revision, ...(size ? {size: size.split(',').map(Number)} : {})};
}

/** 取不到字节的模型在视口里的样子：按快照尺寸画的线框盒，位姿由放它的地方照常给。列表和属性栏写明原因。 */
function placeholderScene(size: readonly number[] = [1, 1, 1]): Group {
    const [x, y, z] = size.map(side => Math.max(side, 0.05)) as [number, number, number],
        geometry = new BoxGeometry(x, y, z),
        scene = new Group();
    const box = new Mesh(geometry, new MeshBasicMaterial({color: 0xf59e0b, transparent: true, opacity: 0.18, depthWrite: false}));
    box.name = 'removed-model-placeholder';
    box.add(new LineSegments(new EdgesGeometry(geometry), new LineBasicMaterial({color: 0xf59e0b})));
    scene.add(box);
    return scene;
}

/** 预览视口按 URL 要一个导入模型：本机库有就用本机；否则先问状态，已被删除就画占位框，还在就按 ID 在线取。没登录或网络不通也画占位框并说明原因。 */
export async function loadImportedGltf({size, ...reference}: ResourceReference & {size?: number[]}, signal?: AbortSignal): Promise<GLTF> {
    let model: ImportedModelPackage | null | undefined = await loadImportedModel(reference);
    signal?.throwIfAborted();
    if (!model && !isRemovedResource(await resourceState(reference.id))) {
        try {
            model = await communityModelPackage(reference, signal);
        } catch (error) {
            signal?.throwIfAborted();
            if (!(error instanceof ResourceFetchError)) throw error;
            notify(error.message, {id: 'model-preview-' + error.reason});
        }
        signal?.throwIfAborted();
    }
    const scene = model ? await buildImportedScene(model) : placeholderScene(size);
    signal?.throwIfAborted();
    return {scene, scenes: [scene], animations: [], cameras: [], asset: {version: '2.0'}, parser: null, userData: {}} as unknown as GLTF;
}
