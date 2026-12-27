import {Box3, Matrix4, Quaternion, Vector3} from 'three';
import type {MapProject, MapRoom, MapFixedEnemy, NativeBlock} from './map-types.ts';
import type {MapModelSource} from './map-catalog.ts';
import type {NativeGameData} from './map-native-types.ts';
import {authoredEnemyReference, enemyReferenceLabel} from './map-enemy-mounts.ts';
import {nativeObject, nativeObjects} from './map-native-values.ts';
import {modelTriangles, type PlacementAssetReader} from './map-placement-ground-loader.ts';
import {fixedEnemyTypeLabel} from './map-fixed-placement.ts';

import {placedEnemyBlock} from './map-enemy-runtime-requirements.ts';

/** Conservative rest-pose bounds, in metres. Read the published GLB, then the native type's maximum
 * instance size and authored yaw/position. These are advisory geometry, never a generation filter. */
async function enemyPlacementBounds(enemy: MapFixedEnemy, block: NativeBlock, model: MapModelSource, readAsset?: PlacementAssetReader) {
    const variants = nativeObjects(block.ModelDatas),
        ranges = variants.map(row => nativeObject(row.SizeRange));
    if (!ranges.length || ranges.some(row => !row || typeof row.x !== 'number' || typeof row.y !== 'number')) return null;
    const size = Math.max(...ranges.flatMap(row => [Number(row!.x), Number(row!.y)]));
    if (!Number.isFinite(size) || size <= 0) return null;
    const bounds = new Box3(),
        point = new Vector3();
    for (const row of await modelTriangles(model, readAsset)) for (let index = 0; index < 9; index += 3) bounds.expandByPoint(point.fromArray(row, index));
    if (bounds.isEmpty()) return null;
    const transform = new Matrix4().compose(
        new Vector3().fromArray(enemy.position),
        new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), enemy.yaw),
        new Vector3(size, size, size)
    );
    return bounds.applyMatrix4(transform);
}
export async function enemyPlacementOverlaps(
    project: MapProject,
    room: MapRoom,
    enemy: MapFixedEnemy,
    data: NativeGameData,
    models: readonly MapModelSource[],
    readAsset?: PlacementAssetReader
) {
    const rows = await Promise.all(
        room.enemySpawns.map(async row => {
            const block = placedEnemyBlock(project, row, data),
                model = models.find(model => model.familyId === row.enemyId || model.actorId === row.enemyId || model.id === row.enemyId + '-low');
            return {enemy: row, bounds: block && model ? await enemyPlacementBounds(row, block, model, readAsset) : null};
        })
    );
    const own = rows.find(row => row.enemy.id === enemy.id)?.bounds;
    if (!own) return null;
    return rows
        .filter(row => row.enemy.id !== enemy.id && row.bounds && own.intersectsBox(row.bounds))
        .map(row =>
            authoredEnemyReference(row.enemy.typeId) ? enemyReferenceLabel(project, row.enemy.typeId) : fixedEnemyTypeLabel(String(row.enemy.typeId))
        );
}
