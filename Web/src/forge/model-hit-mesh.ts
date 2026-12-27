/**
 * The hit mesh of a model placement: the model's own surface, as one simplified triangle copy that the game turns into a
 * non-convex MeshCollider on the placement root. Built once from the website's Low-tier geometry (the same geometry the
 * preview draws), never simplified in the game.
 *
 * Positions are whole millimetres in the placement root's own frame, in the game's axes (the preview's x mirrored); the
 * winding is swapped with the mirror so every face keeps facing out (a mesh collider is hit from its front side).
 */
import {requireResource} from './resource-schema.ts';
import {isRecord} from './json.ts';

/** The most triangles one hit mesh keeps: enough for a part's outline (a head, a plate, a horn), few enough that forty
 *  enemies with several parts each stay cheap for bullets, explosions and melee. */
export const HIT_MESH_TRIANGLES = 1024;
/** Largest coordinate, in millimetres (the imported-model extent of 1 km). */
const maximumCoordinate = 1_000_000;
export interface ModelHitMesh {
    positions: number[];
    indices: number[];
}

/** Triangle soup (nine numbers per triangle, metres, placement root frame, preview axes) to the hit mesh: welded at 1 mm,
 *  degenerate triangles dropped, simplified to at most {@link HIT_MESH_TRIANGLES}. Null when nothing is left. */
export async function buildHitMesh(triangles: ArrayLike<number>): Promise<ModelHitMesh | null> {
    const weld = new Map<string, number>(),
        positions: number[] = [],
        soup: number[] = [];
    for (let at = 0; at + 2 < triangles.length; at += 3) {
        const x = -Math.round(triangles[at]! * 1000),
            y = Math.round(triangles[at + 1]! * 1000),
            z = Math.round(triangles[at + 2]! * 1000),
            key = x + ',' + y + ',' + z;
        let index = weld.get(key);
        if (index === undefined) {
            index = positions.length / 3;
            weld.set(key, index);
            positions.push(x, y, z);
        }
        soup.push(index);
    }
    const kept: number[] = [];
    for (let at = 0; at + 2 < soup.length; at += 3) {
        const a = soup[at]!,
            b = soup[at + 1]!,
            c = soup[at + 2]!;
        if (a !== b && b !== c && a !== c) kept.push(a, c, b);
    }
    if (!kept.length) return null;
    let index: Uint32Array<ArrayBufferLike> = Uint32Array.from(kept);
    if (index.length > 3 * HIT_MESH_TRIANGLES) {
        const {MeshoptSimplifier} = await import('meshoptimizer/simplifier');
        await MeshoptSimplifier.ready;
        const vertices = Float32Array.from(positions);
        [index] = MeshoptSimplifier.simplify(index, vertices, 3, 3 * HIT_MESH_TRIANGLES, 1);
        // A surface made of many separate pieces cannot collapse far without merging them; the sloppy pass can.
        for (let target = 3 * HIT_MESH_TRIANGLES; index.length > 3 * HIT_MESH_TRIANGLES && target >= 3; target = Math.floor((target * 0.8) / 3) * 3)
            [index] = MeshoptSimplifier.simplifySloppy(index, vertices, 3, null, target, 1);
        requireResource(index.length > 0 && index.length <= 3 * HIT_MESH_TRIANGLES, 'model-hit-mesh-simplify');
    }
    const remap = new Map<number, number>(),
        compact: number[] = [],
        used: number[] = [];
    for (const vertex of index) {
        let next = remap.get(vertex);
        if (next === undefined) {
            next = used.length / 3;
            remap.set(vertex, next);
            used.push(positions[3 * vertex]!, positions[3 * vertex + 1]!, positions[3 * vertex + 2]!);
        }
        compact.push(next);
    }
    return {positions: used, indices: compact};
}

/** Admits a stored hit mesh: whole millimetres within 1 km, whole triangles, every index in range, at most
 *  {@link HIT_MESH_TRIANGLES} triangles. */
export function readHitMesh(value: unknown): ModelHitMesh {
    requireResource(isRecord(value) && Object.keys(value).every(key => key === 'positions' || key === 'indices'), 'model-hit-mesh');
    const {positions, indices} = value as Record<string, unknown>;
    requireResource(
        Array.isArray(positions) &&
            positions.length >= 9 &&
            positions.length % 3 === 0 &&
            positions.every(number => Number.isSafeInteger(number) && Math.abs(number as number) <= maximumCoordinate),
        'model-hit-mesh'
    );
    const count = positions.length / 3;
    requireResource(
        Array.isArray(indices) &&
            indices.length >= 3 &&
            indices.length % 3 === 0 &&
            indices.length <= 3 * HIT_MESH_TRIANGLES &&
            indices.every(index => Number.isSafeInteger(index) && (index as number) >= 0 && (index as number) < count),
        'model-hit-mesh'
    );
    return {positions: [...positions] as number[], indices: [...indices] as number[]};
}
