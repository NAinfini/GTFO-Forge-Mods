import * as THREE from 'three';
import type {MapViewFocusTarget, MapViewProject} from './map-view.ts';
import type {RoomBoundary} from '../../forge/room/room-boundaries.ts';

/** 镜头从包围盒中心沿 `direction` 退多远，八个角都在画面里（各留 `margin` 倍）；不近于 `minimum`。`tanH`、`tanV` 是水平与竖直半视角的正切。
 *  按这个方向投影真实的角（不是外接球），窄画面也能贴近门，高电梯井也不浪费宽画面。 */
export function cornerFitDistance(
    box: THREE.Box3,
    center: THREE.Vector3,
    direction: THREE.Vector3,
    tanH: number,
    tanV: number,
    margin: number,
    minimum: number
): number {
    const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), direction).normalize(),
        up = new THREE.Vector3().crossVectors(direction, right);
    let distance = minimum;
    for (const x of [box.min.x, box.max.x])
        for (const y of [box.min.y, box.max.y])
            for (const z of [box.min.z, box.max.z]) {
                const offset = new THREE.Vector3(x, y, z).sub(center);
                distance = Math.max(distance, offset.dot(direction) + Math.max(Math.abs(offset.dot(right)) / tanH, Math.abs(offset.dot(up)) / tanV) * margin);
            }
    return distance;
}

export function mapFocusRoomIds(project: MapViewProject | null | undefined, target: MapViewFocusTarget): string[] {
    const ids = new Set<string>();
    if (target.roomId) ids.add(target.roomId);
    const zones = target.zoneIds ?? (target.zoneId ? [target.zoneId] : []);
    if (project) for (const room of project.rooms) if (zones.includes(room.zoneId)) ids.add(room.id);
    return [...ids];
}

/** Visible geometry only: empty groups and metadata labels are not a focus target. */
function drawnBounds(node: THREE.Object3D | undefined, gateOnly = false): THREE.Box3 | null {
    if (!node) return null;
    for (let parent = node.parent; parent; parent = parent.parent) if (!parent.visible) return null;
    const box = new THREE.Box3();
    node.traverseVisible(child => {
        if (child instanceof THREE.Mesh || child instanceof THREE.Line || child instanceof THREE.Points) {
            if (gateOnly && child instanceof THREE.InstancedMesh) {
                if (!child.geometry.boundingBox) child.geometry.computeBoundingBox();
                const instance = new THREE.Matrix4();
                for (let index = 0; index < child.count; index++)
                    if (child.userData.mapBatchEntities?.[index]?.role === 'gate') {
                        child.getMatrixAt(index, instance);
                        instance.premultiply(child.matrixWorld);
                        if (child.geometry.boundingBox) box.union(child.geometry.boundingBox.clone().applyMatrix4(instance));
                    }
                return;
            }
            if (gateOnly && child.userData.mapEntity?.role !== 'gate') return;
            if (child instanceof THREE.InstancedMesh || child instanceof THREE.SkinnedMesh) {
                child.computeBoundingBox();
                if (child.boundingBox) box.union(child.boundingBox.clone().applyMatrix4(child.matrixWorld));
                return;
            }
            if (!child.geometry.boundingBox) child.geometry.computeBoundingBox();
            if (child.geometry.boundingBox) box.union(child.geometry.boundingBox.clone().applyMatrix4(child.matrixWorld));
        }
    });
    return box.isEmpty() ? null : box;
}

/** A doorway on either side of its pair, open or gated: the bulkhead gate when it is drawn, otherwise the opening itself. */
function boundaryBounds(rooms: ReadonlyMap<string, THREE.Object3D>, reference: {roomId: string; doorwayId: string}): THREE.Box3 | null {
    const node = rooms.get(reference.roomId)?.children.find(child => {
        const boundary = child.userData.roomBoundary as RoomBoundary | undefined;
        return boundary?.roomId === reference.roomId && boundary.doorwayId === reference.doorwayId;
    });
    const boundary = node?.userData.roomBoundary as RoomBoundary | undefined;
    if (!node || !boundary) return null;
    if (boundary.kind === 'gated' && boundary.gateKind === 'bulkhead') {
        const gate = drawnBounds(node, true);
        if (gate) return gate;
    }
    if (!boundary.opening) return drawnBounds(node);
    return new THREE.Box3(
        new THREE.Vector3(-boundary.opening.width / 2, 0, -0.25),
        new THREE.Vector3(boundary.opening.width / 2, boundary.opening.height, 0.25)
    ).applyMatrix4(node.matrixWorld);
}

function ownBounds(
    project: MapViewProject | null | undefined,
    target: MapViewFocusTarget,
    entities: ReadonlyMap<string, THREE.Object3D>,
    rooms: ReadonlyMap<string, THREE.Object3D>
): THREE.Box3 | null {
    if (target.boundary) return boundaryBounds(rooms, target.boundary);
    const entity = target.zoneIds ? undefined : entities.get(target.id),
        // 降落点下面挂着的座位与机身只是预览，高亮与取景只按点本身（`selectionTarget`）。
        object = drawnBounds(entity?.userData.selectionTarget ?? entity);
    if (object) return object;
    if (target.objectOnly) return null;
    const roomId = target.roomId ?? (entity?.userData.mapEntity as {roomId?: string} | undefined)?.roomId;
    const box = new THREE.Box3();
    const drawnZones = new Set<string>();
    for (const id of mapFocusRoomIds(project, {...target, roomId})) {
        const bounds = drawnBounds(rooms.get(id));
        if (bounds) {
            box.union(bounds);
            const zoneId = project?.rooms.find(room => room.id === id)?.zoneId;
            if (zoneId) drawnZones.add(zoneId);
        }
    }
    if (target.zoneIds?.some(id => !drawnZones.has(id))) return null;
    return box.isEmpty() ? null : box;
}

/** How far around a small object `context` reaches, in metres, and never past the room it stands in. */
const CONTEXT_MARGIN = 5;

/** World matrices are supplied by the scene, so rotated/elevated openings share its exact placement.
 *  `context` widens the box to the object's surroundings, so a camera fitted to it is not a close-up of the object alone. */
export function mapViewFocusBounds(
    project: MapViewProject | null | undefined,
    target: MapViewFocusTarget,
    entities: ReadonlyMap<string, THREE.Object3D>,
    rooms: ReadonlyMap<string, THREE.Object3D>
): THREE.Box3 | null {
    const own = ownBounds(project, target, entities, rooms);
    if (!own || !target.context) return own;
    const roomId = target.boundary?.roomId ?? target.roomId ?? (entities.get(target.id)?.userData.mapEntity as {roomId?: string} | undefined)?.roomId;
    const room = roomId ? drawnBounds(rooms.get(roomId)) : null;
    const wide = own.clone().expandByScalar(CONTEXT_MARGIN);
    return room && wide.intersectsBox(room) ? wide.intersect(room).union(own) : wide;
}
