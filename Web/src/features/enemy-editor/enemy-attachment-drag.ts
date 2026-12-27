import {Matrix4, Plane, Quaternion, Raycaster, Vector2, Vector3, type Camera, type Mesh, type Object3D} from 'three';
import type {ResourceTransform} from '../../forge/resource-contracts.ts';
import type {Point} from '../../shared/ui/viewport-input/actions.ts';

export const previewTransform = (value: ResourceTransform): ResourceTransform => ({
    position: [-value.position[0], value.position[1], value.position[2]],
    rotation: [value.rotation[0], -value.rotation[1], -value.rotation[2], value.rotation[3]],
    scale: [...value.scale]
});

/** Every triangle the model draws, in the placement root's own frame (preview axes; model-hit-mesh.ts mirrors it into the
 *  game's), nine numbers each: the source of its hit mesh, read from the same Low-tier geometry the preview draws. */
export function attachmentTriangles(content: Object3D): number[] {
    const triangles: number[] = [],
        point = new Vector3();
    content.updateMatrixWorld(true);
    content.traverse(node => {
        if (!(node as Mesh).isMesh) return;
        const mesh = node as Mesh;
        const position = mesh.geometry.getAttribute('position'),
            index = mesh.geometry.getIndex();
        if (!position) return;
        const count = index?.count ?? position.count;
        for (let at = 0; at < count - (count % 3); at++) {
            mesh.getVertexPosition(index ? index.getX(at) : at, point).applyMatrix4(mesh.matrixWorld);
            triangles.push(point.x, point.y, point.z);
        }
    });
    return triangles;
}

/** Initial source-root placement whose visible bounds center lands exactly on the chosen enemy bone. */
export function centeredEnemyAttachmentTransform(pivot: Vector3): ResourceTransform {
    return {position: [pivot.x, -pivot.y, -pivot.z], rotation: [0, 0, 0, 1], scale: [1, 1, 1]};
}

/** Put the editable pivot at the visible model center while retaining the authored transform at the source root. */
export function applyEnemyAttachmentPivot(node: Object3D, value: ResourceTransform, pivot: Vector3) {
    const display = previewTransform(value),
        matrix = new Matrix4().compose(new Vector3(...display.position), new Quaternion(...display.rotation), new Vector3(...display.scale));
    matrix.multiply(new Matrix4().makeTranslation(pivot.x, pivot.y, pivot.z)).decompose(node.position, node.quaternion, node.scale);
    node.updateMatrixWorld(true);
}

/** Convert the centered editor pivot back to the source-root transform stored by the runtime contract. */
export function readEnemyAttachmentPivot(node: Object3D, pivot: Vector3): ResourceTransform {
    node.updateMatrix();
    const position = new Vector3(),
        rotation = new Quaternion(),
        scale = new Vector3();
    node.matrix
        .clone()
        .multiply(new Matrix4().makeTranslation(-pivot.x, -pivot.y, -pivot.z))
        .decompose(position, rotation, scale);
    rotation.normalize();
    return {position: [-position.x, position.y, position.z], rotation: [rotation.x, -rotation.y, -rotation.z, rotation.w], scale: scale.toArray()};
}

/** 共享视口的拖动动作投影到世界平面，再转回挂点局部坐标；不拥有任何输入监听。 */
export function beginEnemyAttachmentDrag(node: Object3D, camera: Camera, start: Point, size: {width: number; height: number}, vertical: boolean) {
    const original = node.position.clone(),
        world = node.getWorldPosition(new Vector3()),
        normal = vertical ? camera.getWorldDirection(new Vector3()).setY(0).normalize() : new Vector3(0, 1, 0);
    if (!normal.lengthSq() || size.width <= 0 || size.height <= 0) return null;
    const plane = new Plane().setFromNormalAndCoplanarPoint(normal, world),
        ray = new Raycaster();
    const project = (point: Point) => {
        ray.setFromCamera(new Vector2((point.x / size.width) * 2 - 1, 1 - (point.y / size.height) * 2), camera);
        return ray.ray.intersectPlane(plane, new Vector3());
    };
    const grabbed = project(start);
    if (!grabbed) return null;
    return {
        move(point: Point) {
            const hit = project(point);
            if (!hit) return;
            const next = world.clone().add(hit.sub(grabbed));
            if (vertical) {
                next.x = world.x;
                next.z = world.z;
            }
            node.position.copy(node.parent ? node.parent.worldToLocal(next) : next);
            node.updateMatrixWorld(true);
        },
        cancel() {
            node.position.copy(original);
            node.updateMatrixWorld(true);
        }
    };
}
