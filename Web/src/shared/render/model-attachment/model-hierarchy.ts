import {Euler, Object3D} from 'three';
import {normalizedEulerDegrees, type GearPartVector} from '../../../forge/equipment/gear-part-transforms.ts';
import {isRelative} from '../../../forge/lib/posix-path.ts';
import {responseError} from '../../api/response-error.ts';
import {t} from '../../i18n/i18n.ts';
import {fetchPreviewModel} from '../../storage/model-cache.ts';

export interface ModelPreviewFile {
    file: string;
    revision: string;
    textures?: readonly string[];
}
export interface ModelHierarchyPose {
    localPosition: GearPartVector;
    localEulerAngles: GearPartVector;
    localScale: GearPartVector;
}
export interface ModelHierarchyNode {
    name: string;
    path: string;
    indices: number[];
    children: ModelHierarchyNode[];
    enabled: boolean;
    pose: ModelHierarchyPose;
}
export interface NativeHierarchyIdentity {
    name: string;
    path: string;
    indices: number[];
}
export const nativeChildIndexMax = 2147483647;

/**
 * A preview node is addressable only when extraction preserved the exact Unity identity.
 * glTF names and child-array positions may be sanitized, filtered or reordered, so neither is evidence.
 */
export function nativeHierarchyIdentity(node: Object3D): NativeHierarchyIdentity | null {
    const name = node.userData.nativeName,
        path = node.userData.nativePath,
        indices = node.userData.nativeSiblingIndices;
    if (typeof name !== 'string' || typeof path !== 'string' || !Array.isArray(indices)) return null;
    const segments = path.split('/');
    if (!name || path !== path.trim() || !isRelative(path) || segments.at(-1) !== name) return null;
    if (indices.length !== segments.length || indices.some(index => !Number.isSafeInteger(index) || index < 0 || index > nativeChildIndexMax)) return null;
    return {name, path, indices: [...indices]};
}
export function readModelPose(node: Object3D): ModelHierarchyPose {
    const euler = new Euler().setFromQuaternion(node.quaternion, 'YXZ');
    return {
        localPosition: node.position.toArray() as GearPartVector,
        localEulerAngles: euler
            .toArray()
            .slice(0, 3)
            .map(value => normalizedEulerDegrees(((value as number) * 180) / Math.PI)) as GearPartVector,
        localScale: node.scale.toArray() as GearPartVector
    };
}

/** Read only exact native child paths and sibling-index chains preserved in published metadata. */
function readModelHierarchy(bytes: ArrayBuffer): ModelHierarchyNode[] {
    const invalid = () => Error(t('workshop.transform.childHierarchyInvalid')),
        header = new DataView(bytes);
    if (
        bytes.byteLength < 20 ||
        header.getUint32(0, true) !== 0x46546c67 ||
        header.getUint32(4, true) !== 2 ||
        header.getUint32(8, true) !== bytes.byteLength ||
        header.getUint32(16, true) !== 0x4e4f534a
    )
        throw invalid();
    const length = header.getUint32(12, true);
    if (length > bytes.byteLength - 20) throw invalid();
    let json: {
        scene?: number;
        scenes?: {nodes?: number[]}[];
        nodes?: {
            name?: string;
            children?: number[];
            matrix?: number[];
            translation?: number[];
            rotation?: number[];
            scale?: number[];
            extras?: Record<string, unknown>;
        }[];
    };
    try {
        json = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 20, length)));
    } catch {
        throw invalid();
    }
    const roots = json.scenes?.[json.scene ?? 0]?.nodes;
    if (!Array.isArray(json.nodes) || !Array.isArray(roots) || roots.length !== 1) throw invalid();
    const seen = new Set<number>();
    const build = (index: number): Object3D => {
        const row = json.nodes![index];
        if (!Number.isInteger(index) || !row || seen.has(index)) throw invalid();
        seen.add(index);
        const node = new Object3D();
        node.name = typeof row.name === 'string' ? row.name : '';
        node.userData = row.extras ?? {};
        for (const key of ['nativeName', 'nativePath']) if (node.userData[key] !== undefined && typeof node.userData[key] !== 'string') throw invalid();
        if (
            node.userData.nativeSiblingIndices !== undefined &&
            (!Array.isArray(node.userData.nativeSiblingIndices) ||
                node.userData.nativeSiblingIndices.some(
                    (value: unknown) => typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > nativeChildIndexMax
                ))
        )
            throw invalid();
        const vector = (values: number[] | undefined, size: number) => {
            if (values !== undefined && (!Array.isArray(values) || values.length !== size || values.some(value => !Number.isFinite(value)))) throw invalid();
            return values;
        };
        if (vector(row.matrix, 16)) {
            node.matrix.fromArray(row.matrix!);
            node.matrix.decompose(node.position, node.quaternion, node.scale);
        } else {
            if (vector(row.translation, 3)) node.position.fromArray(row.translation!);
            if (vector(row.rotation, 4)) node.quaternion.fromArray(row.rotation!);
            if (vector(row.scale, 3)) node.scale.fromArray(row.scale!);
            node.updateMatrix();
        }
        if (row.children !== undefined && !Array.isArray(row.children)) throw invalid();
        for (const child of row.children ?? []) node.add(build(child));
        return node;
    };
    const root = build(roots[0]!),
        basis = root.matrix,
        inverse = basis.clone().invert(),
        rows: ModelHierarchyNode[] = [];
    root.traverse(node => {
        if (node === root) return;
        const identity = nativeHierarchyIdentity(node);
        if (!identity) return;
        const game = new Object3D();
        basis.clone().multiply(node.matrix).multiply(inverse).decompose(game.position, game.quaternion, game.scale);
        rows.push({...identity, enabled: node.userData.nativeActive !== false, pose: readModelPose(game), children: []});
    });
    const byIdentity = new Map<string, ModelHierarchyNode>(),
        result: ModelHierarchyNode[] = [];
    for (const row of rows.sort((left, right) => left.indices.length - right.indices.length || left.path.localeCompare(right.path))) {
        const key = row.path + '\0' + row.indices.join('.');
        if (byIdentity.has(key)) throw invalid();
        byIdentity.set(key, row);
        const segments = row.path.split('/'),
            parentPath = segments.slice(0, -1).join('/'),
            parentIndices = row.indices.slice(0, -1);
        const parent = parentPath ? byIdentity.get(parentPath + '\0' + parentIndices.join('.')) : undefined;
        (parent?.children ?? result).push(row);
    }
    return result;
}

export async function loadModelHierarchy(model: ModelPreviewFile, signal: AbortSignal): Promise<ModelHierarchyNode[]> {
    const response = await fetchPreviewModel('/' + model.file + (model.file.includes('?') ? '&' : '?') + 'v=' + model.revision, {signal});
    if (!response.ok) throw await responseError(response);
    return readModelHierarchy(await response.arrayBuffer());
}
