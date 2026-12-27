interface RoomPreviewGltf {
    nodes?: {mesh?: number; extras?: {sourceMesh?: {file?: string; name?: string}}}[];
    meshes?: {primitives: {material?: number}[]}[];
    materials?: {name?: string}[];
}

/** Native volumetric decals use a Cube as a shader projection volume, not a solid surface.
 * AmplifyDecal cannot be represented by the exported PBR material. Exclude its proxy
 * primitives before decoding, batching, picking or deriving placement ground. Keep
 * real mesh decals, untextured solids and the node's transform/children intact.
 */
export function excludeRoomPreviewVolumes(gltf: RoomPreviewGltf): number {
    let excluded = 0;
    const meshes = new Set<number>();
    for (const node of gltf.nodes ?? []) {
        const source = node.extras?.sourceMesh;
        if (node.mesh === undefined || source?.file !== 'unity default resources' || source.name !== 'Cube') continue;
        const mesh = gltf.meshes?.[node.mesh];
        if (!mesh) continue;
        if (!meshes.has(node.mesh)) {
            meshes.add(node.mesh);
            mesh.primitives = mesh.primitives.filter(primitive => {
                const name = primitive.material === undefined ? undefined : gltf.materials?.[primitive.material]?.name;
                if (!name || !/^M_Decal_Volumetric(?:_|$)/i.test(name)) return true;
                excluded++;
                return false;
            });
        }
        if (!mesh.primitives.length) delete node.mesh;
    }
    return excluded;
}
