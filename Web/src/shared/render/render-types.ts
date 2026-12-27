import type {Object3D, Mesh, InstancedMesh, SkinnedMesh, Material, Texture} from 'three';
export type RenderNode = Object3D &
    Partial<Pick<Mesh, 'isMesh' | 'geometry'>> &
    Partial<Pick<InstancedMesh, 'isInstancedMesh' | 'getMatrixAt' | 'count' | 'dispose'>> &
    Partial<Pick<SkinnedMesh, 'isSkinnedMesh' | 'skeleton'>> & {material?: Material | Material[]};
export function isTexture(value: unknown): value is Texture {
    return !!value && typeof value === 'object' && 'isTexture' in value && value.isTexture === true;
}
export function isMeshNode(value: Object3D): value is Mesh {
    return 'isMesh' in value && value.isMesh === true;
}
export function isInstancedMeshNode(value: Object3D): value is InstancedMesh {
    return 'isInstancedMesh' in value && value.isInstancedMesh === true;
}
