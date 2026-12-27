import {Box3, PerspectiveCamera, Object3DEventMap, Object3D, Sphere, Vector3} from 'three';
import type {ViewportCamera} from './viewport-camera.ts';

interface CameraView {
    camera: PerspectiveCamera;
    bounds?: Sphere;
}
// Catalog assets retain their source units, from people to the very large Squid.
export function updateClipping(view: CameraView): void {
    if (!view.bounds) return;
    const {center, radius} = view.bounds;
    const distance = view.camera.position.distanceTo(center);
    view.camera.near = Math.max(radius * 0.0001, distance - radius * 1.5);
    view.camera.far = Math.max(radius * 4, distance + radius * 2);
    view.camera.updateProjectionMatrix();
}

export function frame(view: CameraView, root: Object3D<Object3DEventMap>, controls: ViewportCamera | null, angle = 0, elevation = 0) {
    root.updateMatrixWorld(true);
    return frameBox(view, new Box3().setFromObject(root, true), controls, angle, elevation);
}

export function frameBox(view: CameraView, box: Box3, controls: ViewportCamera | null, angle = 0, elevation = 0): {center: Vector3; distance: number} {
    const sphere = box.getBoundingSphere(new Sphere());
    sphere.radius = Math.max(sphere.radius, 0.001);
    view.bounds = sphere;
    const {center, radius} = sphere;
    const halfFov = Math.atan(Math.tan((view.camera.fov * Math.PI) / 360) * Math.min(1, view.camera.aspect));
    const distance = (radius / Math.sin(halfFov)) * 1.08;
    const horizontal = distance * Math.cos(elevation);
    view.camera.position.set(center.x + Math.sin(angle) * horizontal, center.y + Math.sin(elevation) * distance, center.z + Math.cos(angle) * horizontal);
    view.camera.lookAt(center);
    if (controls) {
        controls.target.copy(center);
        controls.minDistance = radius * 0.03;
        controls.maxDistance = distance * 8;
        controls.update();
    }
    updateClipping(view);
    return {center, distance};
}
