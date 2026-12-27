import * as THREE from 'three';
import {clone as cloneSkeleton} from 'three/addons/utils/SkeletonUtils.js';
import geometry from '../../forge/room/connector-geometry.ts';
import type {RoomBoundary} from '../../forge/room/room-boundaries.ts';
import type {MapModelSource} from '../../forge/map/map-catalog.ts';
import type {MapRoomPart} from '../../forge/map/map-types.ts';
import {unityLocalMatrixToPublished} from '../../forge/map/room-pose.ts';
import {addMeasuredBoundaryPreview, faceBoundary, roomBoundaryParts} from './room-boundary-mesh.ts';
import type {MapViewEntity} from './map-view.ts';
import type {BatchPlacement} from './map-item-batches.ts';

export interface MapConnectorIssue {
    roomId: string;
    doorwayId: string;
    neighbor?: RoomBoundary['neighbor'];
    reason: 'selection' | 'geometry' | 'gate' | 'placement' | 'surface' | 'model';
    assetId?: string;
}
interface Assembly {
    placements: {assetId: string; matrix: number[]}[];
    gateAlign?: number[];
    bulkheadSourceRotation?: number[];
    partialGeometry?: boolean;
}
/** `variant` marks a part only some of the game's candidates build: the game picks the assembly, so it may or may not appear (placement treats it as possibly there).
 *  `shown` marks a part of the assembly the preview draws: the pinned one, or the first of the native pool (deterministic, not the game's seed). */
export interface MapConnectorPart {
    assetId: string;
    matrix: number[];
    role: 'plug' | 'gate';
    variant?: true;
    shown: boolean;
}
/** Read per call: the projection is preloaded by the scene builders, never while this module loads. */
const assemblies = () => geometry.assemblies as Record<string, Assembly | undefined>;

/** Non-batched connector meshes retain the same identity and part metadata as each batch instance. */
export function cloneMapConnectorPart(template: THREE.Object3D, placement: BatchPlacement<MapViewEntity>): THREE.Group {
    const holder = new THREE.Group();
    holder.matrix.copy(placement.matrix);
    holder.matrixAutoUpdate = false;
    const clone = cloneSkeleton(template);
    holder.add(clone);
    clone.traverse(node => {
        if (node instanceof THREE.Mesh) node.userData.mapEntity = placement.entity;
    });
    return holder;
}

/** Preserve the room/item catalogue's original alias and last-write-wins rules. */
export function mapViewModelCatalog(models: readonly MapModelSource[]): Map<string, MapModelSource> {
    const result = new Map<string, MapModelSource>();
    for (const model of models)
        if (model.level === 'low' && model.available) {
            const key = model.actorId || model.assetId || model.id;
            if (!result.has(key)) result.set(key, model);
            result.set(model.id, model);
            for (const item of model.itemIds ?? []) result.set('item-' + item, model);
        }
    return result;
}

/** Unavailable native geometry draws no parts here and has a connection-specific diagnosis; the scene shows its measured footprint (`addConnectorFootprint`). */
export function mapConnectorGeometry(boundary: RoomBoundary): {parts: MapConnectorPart[]; issues: MapConnectorIssue[]} {
    const issues: MapConnectorIssue[] = [],
        issue = (reason: MapConnectorIssue['reason']) =>
            issues.push({roomId: boundary.roomId, doorwayId: boundary.doorwayId, neighbor: boundary.neighbor, reason});
    // A workshop room's unused doorway is closed by its own flat wall panels: nothing to build or diagnose here.
    if (boundary.flatPanel) return {parts: [], issues};
    const bulkhead = boundary.gateKind === 'bulkhead' || boundary.reason === 'bulkhead-runtime-selected';
    if (boundary.reason && boundary.reason !== 'bulkhead-runtime-selected') {
        issue('selection');
        return {parts: [], issues};
    }
    if (
        bulkhead &&
        (!boundary.gatePrefab || !assemblies()[boundary.gatePrefab.toLowerCase()]?.bulkheadSourceRotation || boundary.gateSourceSide === undefined)
    ) {
        // A variant without native factory placement evidence remains absent, not a naked gate at the socket.
        issue('placement');
        issue('surface');
        return {parts: [], issues};
    }
    if (!boundary.prefab) {
        issue('selection');
        return {parts: [], issues};
    }
    const assembly = assemblies()[boundary.prefab.toLowerCase()];
    if (!assembly?.placements.length || assembly.partialGeometry) issue('geometry');
    if (boundary.kind === 'gated') {
        const gate = boundary.gatePrefab ? assemblies()[boundary.gatePrefab.toLowerCase()] : undefined;
        if (!assembly?.gateAlign || !gate?.placements.length || gate.partialGeometry) issue('gate');
    }
    const parts = connectorCandidates(boundary).map(prefab => {
        const candidate = prefab === boundary.prefab ? boundary : {...boundary, prefab},
            plugCount = assemblies()[prefab.toLowerCase()]?.placements.length ?? 0;
        return roomBoundaryParts(candidate).map(
            (part, index): MapConnectorPart => ({...part, role: index < plugCount ? 'plug' : 'gate', shown: prefab === boundary.prefab})
        );
    });
    if (parts.some(rows => rows.some(part => part.matrix.length !== 16 || !part.matrix.every(Number.isFinite)))) {
        issue('placement');
        return {parts: [], issues};
    }
    return {parts: candidateUnion(parts), issues};
}
/** A connector part's native local matrix as the row-major `geometryTransform` of a room part. */
export const connectorPartTransform = (matrix: readonly number[]): number[] =>
    new THREE.Matrix4()
        .fromArray(unityLocalMatrixToPublished(matrix, [0, 0, 0]))
        .transpose()
        .toArray();
/** One connector part as a room part: its native local matrix in the published frame, relative to the socket. */
export type MapConnectorItem = MapRoomPart & {role: 'plug' | 'gate'; surface?: 'solid'; variant?: true; shown?: true};
/** The parts the socket's geometry owner draws, with that socket's diagnoses. Map viewport and guide 3D share it. */
export function mapConnectorItems(boundary: RoomBoundary): {items: MapConnectorItem[]; issues: MapConnectorIssue[]} {
    if (!boundary.geometryOwner) return {items: [], issues: []};
    const geometry = mapConnectorGeometry(boundary);
    const items = geometry.parts.map((part, index) => {
        const item: MapConnectorItem = {
            id: 'boundary:' + boundary.roomId + ':' + boundary.doorwayId + ':' + index,
            assetId: part.assetId,
            role: part.role,
            position: [0, 0, 0],
            rotation: [0, 0, 0],
            scale: [1, 1, 1],
            geometryTransform: connectorPartTransform(part.matrix)
        };
        if (part.role === 'gate') item.surface = 'solid';
        if (part.variant) item.variant = true;
        if (part.shown) item.shown = true;
        return item;
    });
    return {items, issues: geometry.issues};
}
/** Whether the socket stands for geometry the game builds (a connector between two rooms or a cap), so a missing assembly needs a stand-in. */
export const connectorExpected = (boundary: RoomBoundary): boolean =>
    boundary.geometryOwner && !boundary.flatPanel && (!!boundary.neighbor || boundary.kind === 'cap');
/** A socket whose native parts cannot all be drawn shows the room workshop's measured stand-in (opening, floor or stairs, door panel), so the
 *  author still sees where the junction stands. Returns the disposable resources it created. */
export function addConnectorFootprint(node: THREE.Object3D, boundary: RoomBoundary): {dispose(): void}[] {
    const before = new Set(node.children);
    addMeasuredBoundaryPreview(node, boundary);
    const owned = new Set<{dispose(): void}>();
    for (const child of node.children)
        if (!before.has(child))
            child.traverse(object => {
                if (object instanceof THREE.Mesh || object instanceof THREE.Line) {
                    owned.add(object.geometry);
                    for (const material of [object.material].flat()) owned.add(material);
                }
            });
    return [...owned];
}
/** The native assembly under a socket node: a socket that leads up sits at the height step, facing back. */
export function applyConnectorNativePose(native: THREE.Object3D, boundary: RoomBoundary): void {
    if (boundary.direction === 'up') {
        native.position.y = boundary.heightDelta;
        native.rotation.y = Math.PI;
    }
}
/** The assemblies the game may build at this port: the pinned one, or every candidate of its native pool. */
function connectorCandidates(boundary: RoomBoundary): string[] {
    return boundary.chosenByGame && boundary.pool.length > 1 ? [...new Set([boundary.prefab!, ...boundary.pool])] : [boundary.prefab!];
}
/** Parts every candidate builds stay solid; a part only some candidates build is a variant, drawn once. */
function candidateUnion(candidates: readonly MapConnectorPart[][]): MapConnectorPart[] {
    const key = (part: MapConnectorPart) => part.assetId + '|' + part.matrix.map(value => value.toFixed(4)).join(',');
    const counts = new Map<string, number>(),
        result = new Map<string, MapConnectorPart>();
    for (const rows of candidates) for (const id of new Set(rows.map(key))) counts.set(id, (counts.get(id) ?? 0) + 1);
    for (const rows of candidates)
        for (const part of rows) {
            const id = key(part),
                previous = result.get(id);
            if (previous) {
                if (part.shown && !previous.shown) result.set(id, {...previous, shown: true});
                continue;
            }
            result.set(id, counts.get(id) === candidates.length ? part : {...part, variant: true});
        }
    return [...result.values()];
}

function enteringArrow(height: number): THREE.Mesh {
    const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.7, 1.6, 12), new THREE.MeshBasicMaterial({color: 0xf0bd58, depthTest: false, transparent: true}));
    arrow.name = 'Door entering direction';
    arrow.position.set(0, height + 0.8, 0);
    arrow.rotation.x = -Math.PI / 2;
    arrow.renderOrder = 20;
    return arrow;
}
/** Every socket retains its focus identity; a visible pair has exactly one physical assembly. */
export function mapConnectorScene(boundaries: readonly RoomBoundary[], visible: ReadonlySet<string>): THREE.Group {
    const scene = new THREE.Group();
    scene.name = 'Room boundaries';
    for (const value of boundaries)
        if (visible.has(value.roomId)) {
            const boundary = !value.geometryOwner && value.neighbor && !visible.has(value.neighbor.roomId) ? {...value, geometryOwner: true} : value;
            const root = new THREE.Group();
            root.name = `Room boundary ${boundary.roomId}/${boundary.doorwayId}`;
            root.position.fromArray(boundary.position);
            faceBoundary(root, boundary);
            // 接好的门画一个朝房间里的箭头：从这边走进下游房间。
            if (boundary.entering) root.add(enteringArrow(boundary.opening?.height ?? 4));
            root.userData.roomBoundary = boundary;
            scene.add(root);
        }
    return scene;
}
