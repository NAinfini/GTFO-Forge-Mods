import * as THREE from 'three';
import {clone as cloneSkeleton} from 'three/addons/utils/SkeletonUtils.js';
import geometry from '../../forge/room/connector-geometry.ts';
import {unityLocalMatrixToPublished} from '../../forge/map/room-pose.ts';
import type {RoomBoundary} from '../../forge/room/room-boundaries.ts';
import {SceneAssetLoadError} from './load-progress.ts';

/** 量出来的边界预览里，单落差、双落差两种台阶各画几级（只是示意的级数，不是游戏里的台阶数）。 */
const STAIR_STEPS_ONE_LEVEL = 12,
    STAIR_STEPS_TWO_LEVELS = 24;

interface BoundaryPart {
    assetId: string;
    matrix: number[];
}
interface BoundaryAssembly {
    placements: BoundaryPart[];
    gateAlign?: number[];
    bulkheadSourceRotation?: number[];
    partialGeometry?: boolean;
}
/** Read per call: the projection is preloaded by the scene builders, never while this module loads. */
const assemblies = () => geometry.assemblies as Record<string, BoundaryAssembly | undefined>;
const halfTurn = new THREE.Matrix4().makeRotationY(Math.PI);
export function roomBoundaryParts(boundary: RoomBoundary): readonly BoundaryPart[] {
    const bulkhead = boundary.gateKind === 'bulkhead' || boundary.reason === 'bulkhead-runtime-selected';
    const gate = boundary.gatePrefab ? assemblies()[boundary.gatePrefab.toLowerCase()] : undefined;
    if (bulkhead && (!gate?.bulkheadSourceRotation || boundary.gateSourceSide === undefined)) return [];
    const assembly =
        boundary.prefab && (!boundary.reason || boundary.reason === 'bulkhead-runtime-selected') ? assemblies()[boundary.prefab.toLowerCase()] : undefined;
    if (!assembly) return [];
    const align = assembly.gateAlign ? new THREE.Matrix4().fromArray(assembly.gateAlign).transpose() : undefined;
    // A gate's native front (+Z) leaves the owning socket. A security door turns to face its source area
    // (LG_BuildSecurityDoorLockJob.CheckFlip); an upward preview already looks back at the owner, so its turn is inverted.
    if (align && boundary.gateSourceSide === (boundary.direction !== 'up'))
        align.multiply(gate?.bulkheadSourceRotation ? new THREE.Matrix4().fromArray(gate.bulkheadSourceRotation).transpose() : halfTurn);
    return [
        ...assembly.placements,
        ...(align && gate?.placements
            ? gate.placements.map(part => ({
                  assetId: part.assetId,
                  matrix: align.clone().multiply(new THREE.Matrix4().fromArray(part.matrix).transpose()).transpose().toArray()
              }))
            : [])
    ];
}
export function roomBoundaryNeedsApproximation(boundary: RoomBoundary): boolean {
    const gate = boundary.gatePrefab ? assemblies()[boundary.gatePrefab.toLowerCase()] : undefined,
        bulkhead =
            (boundary.gateKind === 'bulkhead' || boundary.reason === 'bulkhead-runtime-selected') &&
            !!gate?.bulkheadSourceRotation &&
            boundary.gateSourceSide !== undefined,
        assembly = boundary.prefab && (!boundary.reason || bulkhead) ? assemblies()[boundary.prefab.toLowerCase()] : undefined;
    return (
        !assembly?.placements.length ||
        assembly.partialGeometry === true ||
        (boundary.kind === 'gated' && (!assembly.gateAlign || !gate?.placements.length || gate.partialGeometry === true))
    );
}

/** Turns a port's root to look out along its outward; a tilted door also takes its own up. */
export function faceBoundary(root: THREE.Object3D, {outward, up}: Pick<RoomBoundary, 'outward' | 'up'>): void {
    if (!up) {
        root.rotation.y = Math.atan2(outward[0], outward[2]);
        return;
    }
    const z = new THREE.Vector3(...outward),
        y = new THREE.Vector3(...up);
    root.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(y, z), y, z));
}
/** A port always has one scene object. Simple geometry is explicitly a measured preview, never an asset. */
export function createRoomBoundaryObject(boundary: RoomBoundary): THREE.Group {
    const root = new THREE.Group();
    root.name = `Room boundary ${boundary.roomId}/${boundary.doorwayId}`;
    root.position.fromArray(boundary.position);
    faceBoundary(root, boundary);
    root.userData.roomBoundary = boundary;
    root.userData.boundaryApproximate = boundary.geometryOwner || roomBoundaryNeedsApproximation(boundary);
    addMeasuredBoundaryPreview(root, boundary);
    return root;
}
/** The measured stand-in of a port (its opening as walls, floor, stairs and door panel) under the port's root, in the port's frame.
 *  The room workshop shows it until the native parts load; the map viewport shows it where the native parts cannot be drawn. */
export function addMeasuredBoundaryPreview(root: THREE.Object3D, boundary: RoomBoundary): void {
    // Bulkheads only draw sourced native parts. A missing variant has no measured stand-in.
    if (boundary.gateKind === 'bulkhead' || boundary.reason === 'bulkhead-runtime-selected') return;
    const measured = new THREE.Group();
    measured.name = 'Measured boundary preview';
    measured.userData.boundaryMeasured = true;
    root.add(measured);
    if (!boundary.geometryOwner || !boundary.opening) return;
    const {width, height} = boundary.opening,
        depth = Math.max(1, width / 2),
        delta = boundary.heightDelta;
    const material = new THREE.MeshStandardMaterial({color: 0x697a85, roughness: 0.95, metalness: 0, transparent: true, opacity: 0.65});
    const box = (name: string, w: number, h: number, d: number, x: number, y: number, z: number) => {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
        mesh.name = name;
        mesh.position.set(x, y, z);
        mesh.userData.boundarySurface = name === 'Boundary floor' || name === 'Boundary stair' ? 'ground' : 'solid';
        measured.add(mesh);
    };
    if (boundary.kind === 'cap') {
        box('Boundary wall', width, height, 0.25, 0, height / 2, 0);
        box('Boundary floor', width, 0.15, depth, 0, -0.075, -depth / 2);
    } else {
        box('Boundary jamb', 0.2, height, 0.25, -width / 2, height / 2, 0);
        box('Boundary jamb', 0.2, height, 0.25, width / 2, height / 2, 0);
        box('Boundary lintel', width, 0.2, 0.25, 0, height, 0);
        if (boundary.kind === 'gated') {
            const gate = new THREE.Group();
            gate.name = 'Measured door preview';
            gate.userData.boundaryMeasured = true;
            gate.userData.boundaryDoorPreview = true;
            root.add(gate);
            const panel = new THREE.Mesh(new THREE.BoxGeometry(Math.max(0.1, width - 0.4), height - 0.2, 0.15), material.clone());
            panel.name = 'Boundary door';
            panel.position.y = height / 2;
            panel.userData.boundarySurface = 'solid';
            gate.add(panel);
        }
        if (boundary.dropFamily === 0 || !Number.isFinite(delta)) box('Boundary floor', width, 0.15, depth * 2, 0, -0.075, 0);
        else {
            const steps = boundary.dropFamily === 1 ? STAIR_STEPS_ONE_LEVEL : STAIR_STEPS_TWO_LEVELS;
            for (let index = 0; index < steps; index++)
                box(
                    'Boundary stair',
                    width,
                    0.15,
                    (depth * 2) / steps,
                    0,
                    (delta * (index + 0.5)) / steps - 0.075,
                    -depth + ((index + 0.5) * depth * 2) / steps
                );
            const arrow = new THREE.ArrowHelper(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0.3, -depth), depth * 1.5, 0xf2a93b, 0.4, 0.25);
            arrow.name = boundary.direction === 'up' ? 'Stairs up' : 'Stairs down';
            measured.add(arrow);
        }
    }
}

/** Read native row-major transforms once; both workshop scenes use the published X-mirrored frame. */
export async function loadRoomBoundaryGeometry(
    root: THREE.Group,
    load: (assetId: string) => Promise<THREE.Object3D>,
    current: () => boolean = () => true
): Promise<void> {
    const boundary = root.userData.roomBoundary as RoomBoundary,
        parts = roomBoundaryParts(boundary);
    if (!current() || !boundary.geometryOwner || !parts.length) return;
    for (const part of parts)
        if (!Array.isArray(part.matrix) || part.matrix.length !== 16 || !part.matrix.every(Number.isFinite))
            throw new SceneAssetLoadError(part.assetId, 'placement');
    const results = await Promise.allSettled(
        [...new Set(parts.map(part => part.assetId))].map(async id => {
            try {
                return [id, await load(id)] as const;
            } catch (error) {
                throw error instanceof SceneAssetLoadError ? error : new SceneAssetLoadError(id, 'model', error);
            }
        })
    );
    if (!current()) return;
    const failures = results.flatMap(result => (result.status === 'rejected' ? [result.reason] : []));
    if (failures.length) throw failures.length === 1 ? failures[0] : new AggregateError(failures, 'Room boundary models failed');
    const templates = new Map(results.flatMap(result => (result.status === 'fulfilled' ? [result.value] : [])));
    const native = new THREE.Group();
    native.name = 'Native boundary assembly';
    native.userData.boundaryNative = true;
    // Native BuildPlug always places the descending assembly on its high side. An upward room preview looks back at it.
    if (boundary.direction === 'up') {
        native.position.y = boundary.heightDelta;
        native.rotation.y = Math.PI;
    }
    for (const part of parts) {
        const holder = new THREE.Group();
        holder.matrix.fromArray(unityLocalMatrixToPublished(part.matrix, [0, 0, 0])).transpose();
        holder.matrixAutoUpdate = false;
        try {
            const model = cloneSkeleton(templates.get(part.assetId)!);
            model.userData.boundaryAssetId = part.assetId;
            holder.add(model);
            native.add(holder);
        } catch (error) {
            disposeRoomBoundaryObject(native);
            throw new SceneAssetLoadError(part.assetId, 'model', error);
        }
    }
    root.add(native);
    completeRoomBoundaryGeometry(root, native);
}

/** Keep only genuinely missing geometry as a marked measured shape, at the measured gate alignment when available. */
function completeRoomBoundaryGeometry(root: THREE.Object3D, native: THREE.Group): void {
    const boundary = root.userData.roomBoundary as RoomBoundary;
    const bulkhead = boundary.gateKind === 'bulkhead' || boundary.reason === 'bulkhead-runtime-selected';
    const measured = root.children.find(child => child.userData.boundaryMeasured && !child.userData.boundaryDoorPreview);
    if (measured) {
        root.remove(measured);
        disposeRoomBoundaryObject(measured);
    }
    const gate = root.children.find(child => child.userData.boundaryDoorPreview);
    if (gate) {
        if (bulkhead || !roomBoundaryNeedsApproximation(boundary)) {
            root.remove(gate);
            disposeRoomBoundaryObject(gate);
        } else {
            const align = boundary.prefab ? assemblies()[boundary.prefab.toLowerCase()]?.gateAlign : undefined;
            if (align) {
                gate.matrix.fromArray(unityLocalMatrixToPublished(align, [0, 0, 0])).transpose();
                gate.matrixAutoUpdate = false;
                native.add(gate);
            }
        }
    }
    if (bulkhead && !roomBoundaryParts(boundary).length) {
        root.remove(native);
        disposeRoomBoundaryObject(native);
    }
    root.userData.boundaryApproximate = roomBoundaryNeedsApproximation(boundary);
    native.userData.boundaryNative = true;
}

/** Templates own native meshes/materials. Only disposable measured geometry belongs to the port. */
export function disposeRoomBoundaryObject(root: THREE.Object3D): void {
    const geometries = new Set<THREE.BufferGeometry>(),
        materials = new Set<THREE.Material>(),
        skeletons = new Set<THREE.Skeleton>();
    root.traverse(node => {
        if (node instanceof THREE.SkinnedMesh) skeletons.add(node.skeleton);
        let measured = false;
        for (let parent: THREE.Object3D | null = node; parent && parent !== root.parent; parent = parent.parent)
            if (parent.userData.boundaryMeasured) measured = true;
        if (measured && (node instanceof THREE.Mesh || node instanceof THREE.Line)) {
            geometries.add(node.geometry);
            for (const material of Array.isArray(node.material) ? node.material : [node.material]) materials.add(material);
        }
    });
    for (const item of geometries) item.dispose();
    for (const item of materials) item.dispose();
    for (const item of skeletons) item.dispose();
    root.clear();
}
