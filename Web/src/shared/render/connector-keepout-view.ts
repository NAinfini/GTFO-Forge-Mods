import * as THREE from 'three';
import {boundaryKeepOut, genericKeepOut, keepOutOverlaps, type KeepOutBoxes} from '../../forge/room/connector-keepout.ts';
import type {Box3} from '../../forge/room/blank-room-parts.ts';
import type {RoomBoundary} from '../../forge/room/room-boundaries.ts';

/**
 * The keep-out of a doorway, drawn only where it matters, as one outline per run of slices (no line between neighbouring slices, only
 * where the height steps): red over the slices a part or roof actually stands in, a single pale outline over the whole keep-out while its
 * room is selected or a part is moving, nothing otherwise. Judgement stays per 1 m slice (`connectorKeepOut`); this layer only draws it.
 * Geometry and materials are built when parts or rooms change, never per frame.
 */
const colours = {active: 0x9ab3bc, blocked: 0xe5484d} as const;
const looks = {active: {edge: 0.55, fill: 0.05}, blocked: {edge: 1, fill: 0.16}} as const;
type KeepOutLook = keyof typeof looks;
interface Volume {
    boundary: RoomBoundary;
    frame: THREE.Object3D;
    boxes: KeepOutBoxes;
    holder: THREE.Group;
    nodes: THREE.Object3D[];
    active: boolean;
    hit: Set<number>;
}
export interface KeepOutObstacle {
    key: string;
    box: THREE.Box3;
}

/** Slices that touch along the depth axis with the same footprint are one run; neighbours of equal height are one body inside it. */
function mergeSlices(boxes: readonly Box3[]): Box3[][] {
    const sorted = boxes.map(box => ({min: [...box.min] as Box3['min'], max: [...box.max] as Box3['max']})).sort((a, b) => a.min[2] - b.min[2]),
        runs: Box3[][] = [];
    for (const box of sorted) {
        const run = runs[runs.length - 1],
            last = run?.[run.length - 1];
        if (
            !run ||
            !last ||
            Math.abs(last.max[2] - box.min[2]) > 1e-6 ||
            Math.abs(last.min[0] - box.min[0]) > 1e-6 ||
            Math.abs(last.max[0] - box.max[0]) > 1e-6 ||
            last.min[1] > box.max[1] ||
            box.min[1] > last.max[1]
        ) {
            runs.push([box]);
            continue;
        }
        if (last.min[1] === box.min[1] && last.max[1] === box.max[1]) last.max[2] = box.max[2];
        else run.push(box);
    }
    return runs;
}
/** The side outline (depth, height) of a run, drawn at both ends of its footprint and joined at every corner. */
function outline(run: readonly Box3[]): number[] {
    const first = run[0]!,
        last = run[run.length - 1]!,
        polygon: [number, number][] = [[first.min[2], first.min[1]]];
    for (const [index, box] of run.entries()) {
        polygon.push([box.min[2], box.max[1]], [box.max[2], box.max[1]]);
        if (index < run.length - 1) polygon.push([box.max[2], run[index + 1]!.max[1]]);
    }
    polygon.push([last.max[2], last.min[1]]);
    for (let index = run.length - 1; index >= 0; index--) {
        const box = run[index]!;
        polygon.push([box.max[2], box.min[1]], [box.min[2], box.min[1]]);
        if (index > 0) polygon.push([box.min[2], run[index - 1]!.min[1]]);
    }
    const points = polygon.filter((point, index) => {
        const before = polygon[(index + polygon.length - 1) % polygon.length]!;
        return point[0] !== before[0] || point[1] !== before[1];
    });
    const x = [first.min[0], first.max[0]],
        lines: number[] = [];
    for (const [index, [z, y]] of points.entries()) {
        const [nz, ny] = points[(index + 1) % points.length]!;
        for (const at of x) lines.push(at, y, z, at, ny, nz);
        lines.push(x[0]!, y, z, x[1]!, y, z);
    }
    return lines;
}

export class KeepOutLayer {
    /** Red boxes around the parts that stand in a keep-out; add it to the scene (world space). */
    readonly marks = new THREE.Group();
    private readonly cube = new THREE.BoxGeometry(1, 1, 1);
    private readonly edgeMaterials = Object.fromEntries(
        (Object.keys(looks) as KeepOutLook[]).map(look => [
            look,
            new THREE.LineBasicMaterial({
                color: colours[look],
                transparent: true,
                opacity: looks[look].edge,
                depthTest: false,
                depthWrite: false,
                fog: false,
                toneMapped: false
            })
        ])
    ) as Record<KeepOutLook, THREE.LineBasicMaterial>;
    private readonly fillMaterials = Object.fromEntries(
        (Object.keys(looks) as KeepOutLook[]).map(look => [
            look,
            new THREE.MeshBasicMaterial({
                color: colours[look],
                transparent: true,
                opacity: looks[look].fill,
                depthWrite: false,
                side: THREE.DoubleSide,
                fog: false,
                toneMapped: false
            })
        ])
    ) as Record<KeepOutLook, THREE.MeshBasicMaterial>;
    private readonly markMaterial = new THREE.LineBasicMaterial({
        color: colours.blocked,
        depthTest: false,
        depthWrite: false,
        transparent: true,
        fog: false,
        toneMapped: false
    });
    private volumes: Volume[] = [];
    private readonly inverse = new THREE.Matrix4();
    private readonly corner = new THREE.Vector3();
    private readonly local: Box3 = {min: [0, 0, 0], max: [0, 0, 0]};

    /** generic draws the doorway's neighbour-independent space (the room workshop knows no height drop): the slot without floor, 7 m of head room. */
    constructor(private readonly generic = false) {
        this.marks.name = 'Keep-out marks';
        this.marks.renderOrder = 4;
    }
    /** One volume per doorway, added under `frame` (an object standing at the doorway's pose: `boundary.position`, facing `outward`). */
    set(entries: Iterable<{boundary: RoomBoundary; frame: THREE.Object3D}>): void {
        this.clear();
        for (const {boundary, frame} of entries) {
            const boxes = this.generic && boundaryKeepOut(boundary) ? genericKeepOut() : boundaryKeepOut(boundary);
            if (!boxes) continue;
            const holder = new THREE.Group();
            holder.name = 'Doorway keep-out';
            holder.userData.keepOut = true;
            frame.add(holder);
            this.volumes.push({boundary, frame, boxes, holder, nodes: [], active: false, hit: new Set()});
        }
    }
    /** Outline the keep-outs `active` picks (a selected room, or every one while a part moves). */
    setActive(active: (boundary: RoomBoundary) => boolean): void {
        for (const volume of this.volumes) {
            const next = active(volume.boundary);
            if (next !== volume.active) {
                volume.active = next;
                this.paint(volume);
            }
        }
    }
    /**
     * Mark every keep-out slice an obstacle (a world-space box) stands in, and those obstacles. `room` limits a keep-out to obstacles of its
     * own room (the key's room id, or undefined to test every obstacle). Returns the keys of the obstacles that stand in one.
     */
    test(obstacles: readonly KeepOutObstacle[], room?: (key: string) => string | undefined): Set<string> {
        const hits = new Set<string>();
        for (const volume of this.volumes) {
            const space = volume.frame.parent,
                hit = new Set<number>();
            if (space) {
                space.updateWorldMatrix(true, false);
                this.inverse.copy(space.matrixWorld).invert();
                for (const obstacle of obstacles) {
                    if (room && room(obstacle.key) !== volume.boundary.roomId) continue;
                    this.toLocal(obstacle.box);
                    for (const [index, slice] of volume.boxes.entries())
                        if (keepOutOverlaps([slice], volume.boundary.position, volume.boundary.outward, false, this.local)) {
                            hit.add(index);
                            hits.add(obstacle.key);
                        }
                }
            }
            if (hit.size !== volume.hit.size || [...hit].some(index => !volume.hit.has(index))) {
                volume.hit = hit;
                this.paint(volume);
            }
        }
        this.clearMarks();
        for (const obstacle of obstacles)
            if (hits.has(obstacle.key)) {
                const helper = new THREE.Box3Helper(obstacle.box.clone());
                (helper.material as THREE.Material).dispose();
                helper.material = this.markMaterial;
                helper.renderOrder = 4;
                helper.raycast = () => {};
                this.marks.add(helper);
            }
        return hits;
    }
    /** Everything this layer draws, for captures that leave editor overlays out. */
    objects(): THREE.Object3D[] {
        return [this.marks, ...this.volumes.map(volume => volume.holder)];
    }
    clear(): void {
        for (const volume of this.volumes) {
            this.dropNodes(volume);
            volume.holder.removeFromParent();
        }
        this.volumes = [];
        this.clearMarks();
    }
    dispose(): void {
        this.clear();
        this.cube.dispose();
        this.markMaterial.dispose();
        for (const material of [...Object.values(this.edgeMaterials), ...Object.values(this.fillMaterials)]) material.dispose();
    }
    private clearMarks(): void {
        for (const child of [...this.marks.children]) {
            child.removeFromParent();
            (child as THREE.Box3Helper).geometry.dispose();
        }
    }
    private dropNodes(volume: Volume): void {
        for (const node of volume.nodes) {
            node.removeFromParent();
            if (node instanceof THREE.LineSegments) node.geometry.dispose();
        }
        volume.nodes = [];
    }
    /** Red over the slices that are hit, else one pale outline over everything while active, else nothing. */
    private paint(volume: Volume): void {
        this.dropNodes(volume);
        const look: KeepOutLook | null = volume.hit.size ? 'blocked' : volume.active ? 'active' : null;
        if (!look) return;
        const drawn = volume.hit.size ? volume.boxes.filter((_, index) => volume.hit.has(index)) : volume.boxes;
        for (const run of mergeSlices(drawn)) {
            const geometry = new THREE.BufferGeometry();
            geometry.setAttribute('position', new THREE.Float32BufferAttribute(outline(run), 3));
            const edge = new THREE.LineSegments(geometry, this.edgeMaterials[look]);
            edge.renderOrder = 3;
            edge.raycast = () => {};
            volume.holder.add(edge);
            volume.nodes.push(edge);
            for (const {min, max} of run) {
                const fill = new THREE.Mesh(this.cube, this.fillMaterials[look]);
                fill.position.set((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
                fill.scale.set(max[0] - min[0], max[1] - min[1], max[2] - min[2]);
                fill.renderOrder = 3;
                fill.raycast = () => {};
                volume.holder.add(fill);
                volume.nodes.push(fill);
            }
        }
    }
    /** A world box as the axis-aligned box of its corners in the doorway's room space. */
    private toLocal(box: THREE.Box3): void {
        const {min, max} = this.local;
        min[0] = min[1] = min[2] = Infinity;
        max[0] = max[1] = max[2] = -Infinity;
        for (let at = 0; at < 8; at++) {
            this.corner.set(at & 1 ? box.max.x : box.min.x, at & 2 ? box.max.y : box.min.y, at & 4 ? box.max.z : box.min.z).applyMatrix4(this.inverse);
            for (let axis = 0; axis < 3; axis++) {
                const value = this.corner.getComponent(axis);
                min[axis] = Math.min(min[axis]!, value);
                max[axis] = Math.max(max[axis]!, value);
            }
        }
    }
}
