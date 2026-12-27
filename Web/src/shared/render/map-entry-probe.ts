import * as THREE from 'three';

/** Entry probes only need the nearest distance. Keep Three's exact triangle/material
 * tests, but reject meshes outside the ray segment before testing their triangles. */
export function mapEntryNearest(meshes: readonly THREE.Mesh[]) {
    const entries = meshes.map(mesh => {
        if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
        return {
            mesh,
            box:
                mesh instanceof THREE.SkinnedMesh || mesh.morphTargetInfluences?.length
                    ? null
                    : mesh.geometry.boundingBox!.clone().applyMatrix4(mesh.matrixWorld)
        };
    });
    const raycaster = new THREE.Raycaster(),
        point = new THREE.Vector3(),
        hits: THREE.Intersection[] = [];
    raycaster.near = 0.02;
    raycaster.firstHitOnly = true;
    return (position: THREE.Vector3, direction: THREE.Vector3, far: number): number => {
        raycaster.ray.set(position, direction);
        let nearest = far;
        for (const {mesh, box} of entries) {
            if (!mesh.layers.test(raycaster.layers)) continue;
            if (box && !box.containsPoint(position)) {
                if (!raycaster.ray.intersectBox(box, point) || point.distanceToSquared(position) > nearest * nearest) continue;
            }
            raycaster.far = nearest;
            hits.length = 0;
            mesh.raycast(raycaster, hits);
            for (const hit of hits) if (hit.distance < nearest) nearest = hit.distance;
        }
        return nearest;
    };
}

/** Rejected positions have no score: stop as soon as one direction proves that
 * the capsule cannot fit. Accepted positions still test every original direction. */
export function mapEntryClearance(directions: readonly THREE.Vector3[], minimum: number, clearance: (direction: THREE.Vector3) => number): number {
    let result = Infinity;
    for (const direction of directions) {
        result = Math.min(result, clearance(direction));
        if (result < minimum) break;
    }
    return result;
}
