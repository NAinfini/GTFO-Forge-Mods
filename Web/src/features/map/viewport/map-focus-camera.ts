import * as THREE from 'three';
import type {MapProject} from '../../../forge/map/map-types.ts';
import type {MapView, MapViewFocusTarget} from '../../../shared/render/map-view.ts';
import {cornerFitDistance, mapViewFocusBounds} from '../../../shared/render/map-view-focus.ts';
import type {RoomBoundary} from '../../../forge/room/room-boundaries.ts';

/** Every drawn solid is left as it is: the camera moves, the scene never fades or hides anything. */
interface FocusChoice {
    position: THREE.Vector3;
    target: THREE.Vector3;
    blocked: number;
    samples: number;
    tried: number;
}
interface FocusInput {
    box: THREE.Box3;
    sight: THREE.Box3;
    fov: number;
    aspect: number;
    occluders: readonly THREE.Object3D[];
    preferred?: readonly THREE.Vector3[];
}

const OWN_MARGIN = 0.3;
const ELEVATIONS_FRONT = [25, 38, 15, 52];
const ELEVATIONS_RING = [34, 20, 50, 66, 12, 80];
const DISTANCE_SCALES = [1, 1.4, 2];
/** Tried when a wall or ceiling is in the way at every full distance: the camera moves into the room and shows less around the object. */
const CLOSER_SCALES = [0.6, 0.35, 0.2];
const AZIMUTH_STEPS = 16;

const rad = THREE.MathUtils.degToRad;
const slope = (horizontal: THREE.Vector3, elevation: number) =>
    horizontal
        .clone()
        .multiplyScalar(Math.cos(rad(elevation)))
        .setY(Math.sin(rad(elevation)));

/** Distance at which the whole box fits from this direction, never inside its bounding sphere. */
function fitDistance(box: THREE.Box3, center: THREE.Vector3, direction: THREE.Vector3, fov: number, aspect: number): number {
    const tanV = Math.tan(rad(fov / 2));
    return cornerFitDistance(box, center, direction, tanV * aspect, tanV, 1.3, box.getBoundingSphere(new THREE.Sphere()).radius * 1.05 + 1);
}

/** Points on the object that must stay in sight: its centre plus both ends of every axis that has real extent. */
function samplePoints(box: THREE.Box3): THREE.Vector3[] {
    const center = box.getCenter(new THREE.Vector3()),
        size = box.getSize(new THREE.Vector3()),
        points = [center];
    for (const axis of ['x', 'y', 'z'] as const) {
        if (size[axis] < 0.05) continue;
        for (const sign of [-1, 1]) {
            const point = center.clone();
            point[axis] += sign * size[axis] * 0.3;
            points.push(point);
        }
    }
    return points;
}
const ray = new THREE.Raycaster();
/** Anything the ray meets inside the object's own box (its leaf, its model, the wall skin around it) is the object, not a blocker. */
function blockedSamples(points: readonly THREE.Vector3[], camera: THREE.Vector3, occluders: readonly THREE.Object3D[], own: THREE.Box3): number {
    if (!occluders.length) return 0;
    const foreign = () => ray.intersectObjects(occluders as THREE.Object3D[], false).some(hit => !own.containsPoint(hit.point));
    let blocked = 0;
    for (const point of points) {
        const direction = camera.clone().sub(point),
            length = direction.length();
        direction.normalize();
        // Sight line as drawn: from the camera to the object.
        ray.set(camera, direction.clone().negate());
        ray.near = 0;
        ray.far = length;
        let hit = foreign();
        // And back from the object: a camera inside a wall or pillar meets that solid's outer face on the way.
        if (!hit) {
            ray.set(point, direction);
            ray.near = 0;
            ray.far = length;
            hit = foreign();
        }
        if (hit) blocked++;
    }
    return blocked;
}

/** Candidate cameras in preference order: preferred (door front) directions first, then a ring around the object. */
function candidateDirections(preferred: readonly THREE.Vector3[]): THREE.Vector3[] {
    const list: THREE.Vector3[] = [];
    for (const side of preferred) for (const elevation of ELEVATIONS_FRONT) list.push(slope(side, elevation));
    const defaultView = new THREE.Vector3(1, 0.75, 1).normalize();
    list.push(defaultView);
    const ring: THREE.Vector3[] = [];
    for (const elevation of ELEVATIONS_RING)
        for (let step = 0; step < AZIMUTH_STEPS; step++) {
            const azimuth = Math.PI / 4 + (step * Math.PI * 2) / AZIMUTH_STEPS;
            ring.push(slope(new THREE.Vector3(Math.cos(azimuth), 0, Math.sin(azimuth)), elevation));
        }
    ring.sort((a, b) => a.angleTo(defaultView) - b.angleTo(defaultView));
    return list.concat(ring);
}

/** Pick the camera position with the fewest blocked sight lines; the first one with none wins. */
function chooseFocusCamera(input: FocusInput): FocusChoice {
    const {box, sight, fov, aspect, occluders, preferred = []} = input;
    // The camera looks at the object itself; the (wider) box only decides how far back it stands.
    const center = sight.getCenter(new THREE.Vector3()),
        points = samplePoints(sight),
        own = sight.clone().expandByScalar(OWN_MARGIN);
    let best: FocusChoice | null = null,
        tried = 0;
    search: for (const scales of [DISTANCE_SCALES, CLOSER_SCALES])
        for (const direction of candidateDirections(preferred)) {
            const base = fitDistance(box, center, direction, fov, aspect),
                nearest = fitDistance(sight, center, direction, fov, aspect);
            for (const scale of scales) {
                const position = center.clone().addScaledVector(direction, Math.max(base * scale, nearest));
                tried++;
                const blocked = blockedSamples(points, position, occluders, own);
                if (!best || blocked < best.blocked) best = {position, target: center, blocked, samples: points.length, tried};
                if (blocked === 0) break search;
            }
        }
    return {...best!, tried};
}

function solid(mesh: THREE.Mesh): boolean {
    const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    return !!material && material.visible && (!material.transparent || material.opacity >= 0.9) && !mesh.userData.mapMetadataLabel;
}
/** The solids the player sees in the scene. */
function solidOccluders(rooms: Iterable<THREE.Object3D>): THREE.Mesh[] {
    const meshes: THREE.Mesh[] = [];
    const visit = (node: THREE.Object3D) => {
        if (!node.visible) return;
        if (node instanceof THREE.Mesh && solid(node)) meshes.push(node);
        for (const child of node.children) visit(child);
    };
    for (const room of rooms) visit(room);
    return meshes;
}

/**
 * Aim the 3D view at the target from a position that can see it. Candidate cameras ring the object (a door is tried
 * from both sides, its progression front first) at several angles and distances; the one with the least blocked
 * sight lines is used and nothing in the scene is hidden or faded. Returns false when nothing is drawn for the target.
 */
export function focusWithClearSight(view: MapView, target: MapViewFocusTarget, project: MapProject, approachRoomId?: string): boolean {
    const placed = placeCamera(view, target, project, approachRoomId);
    const token = (latest.get(view) ?? 0) + 1;
    latest.set(view, token);
    if (!placed) return false;
    // Rooms, doors and models stream in after the first sync. The sight check only knows what is loaded, so look again
    // once loading ends, unless the author has already moved the camera or asked for something else.
    if (view.stats.loading > 0) {
        let waited = 0,
            at = placed;
        const timer = setInterval(() => {
            const alive = latest.get(view) === token && view.renderer.domElement.isConnected && view.camera.position.distanceToSquared(at) < 1e-8;
            if (!alive) {
                clearInterval(timer);
                return;
            }
            if (view.stats.loading > 0 && ++waited < MAX_LOAD_WAIT_TICKS) return;
            clearInterval(timer);
            at = placeCamera(view, target, project, approachRoomId) ?? at;
        }, LOAD_WAIT_MS);
    }
    return true;
}
const latest = new WeakMap<MapView, number>();
const LOAD_WAIT_MS = 200,
    MAX_LOAD_WAIT_TICKS = 150;

/** Returns the camera position that was set, or null when the target has no drawn geometry. */
function placeCamera(view: MapView, target: MapViewFocusTarget, project: MapProject, approachRoomId?: string): THREE.Vector3 | null {
    const scene = view.scene;
    scene.updateMatrixWorld(true);
    const rooms = new Map<string, THREE.Object3D>(),
        entities = new Map<string, THREE.Object3D>();
    scene.traverse(node => {
        const room = node.userData.mapRoom as {id: string} | undefined;
        if (room && !rooms.has(room.id)) rooms.set(room.id, node);
        const entity = node.userData.mapEntity as {id: string} | undefined;
        if (entity && !(node as THREE.Sprite).isSprite && !entities.has(entity.id)) entities.set(entity.id, node);
    });
    // Sight lines are judged on the object alone; the camera stands back far enough to also show its surroundings (context).
    const sight = mapViewFocusBounds(project, {...target, context: false}, entities, rooms);
    if (!sight) return null;
    const box = target.context ? (mapViewFocusBounds(project, target, entities, rooms) ?? sight) : sight;
    const reference = target.boundary;
    const gate = reference
        ? rooms.get(reference.roomId)?.children.find(child => {
              const boundary = child.userData.roomBoundary as RoomBoundary | undefined;
              return boundary?.kind === 'gated' && boundary.roomId === reference.roomId && boundary.doorwayId === reference.doorwayId;
          })
        : undefined;
    const preferred: THREE.Vector3[] = [];
    if (gate) {
        const normal = new THREE.Vector3(0, 0, 1).transformDirection(gate.matrixWorld).setY(0);
        if (normal.lengthSq() > 1e-6) {
            normal.normalize();
            const approach = approachRoomId ? rooms.get(approachRoomId) : undefined;
            const toward = approach ? new THREE.Box3().setFromObject(approach).getCenter(new THREE.Vector3()).sub(sight.getCenter(new THREE.Vector3())) : null;
            const front = toward && normal.dot(toward) < 0 ? normal.clone().negate() : normal;
            preferred.push(front, front.clone().negate());
        }
    }
    const choice = chooseFocusCamera({box, sight, fov: view.camera.fov, aspect: view.camera.aspect, occluders: solidOccluders(rooms.values()), preferred});
    view.setCameraPose(choice.position.toArray(), choice.target.toArray());
    return view.camera.position.clone();
}
