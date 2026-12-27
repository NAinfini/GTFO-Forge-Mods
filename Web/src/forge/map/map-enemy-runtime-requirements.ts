import type {MapProject, MapFixedEnemy, NativeBlock} from './map-types.ts';
import type {NativeDataBlock, NativeGameData, NativeGameDocument} from './map-native-types.ts';
import {authoredEnemyReference, authoredEnemyBlock} from './map-enemy-mounts.ts';

/** 游戏里能真正刷出来的敌人：启用的（`internalEnabled: false` 的块游戏不加载）、有平衡与移动数据的敌人块，当前文档覆盖同号的原版块。 */
export const runnableEnemies = (game: Pick<NativeGameDocument, 'blocks'>, data: NativeGameData): NativeDataBlock[] =>
    [...new Map([...(data.Enemy?.Blocks ?? []), ...(game.blocks.Enemy ?? [])].map(row => [row.persistentID, row])).values()].filter(
        row => row.internalEnabled !== false && row.BalancingDataId && row.MovementDataId
    );

export function placedEnemyBlock(project: MapProject, enemy: Pick<MapFixedEnemy, 'typeId'>, data: NativeGameData): NativeBlock | undefined {
    const ref = authoredEnemyReference(enemy.typeId);
    return ref ? authoredEnemyBlock(project, ref.id)?.fields : data.Enemy?.Blocks.find(row => row.persistentID === Number(enemy.typeId));
}
/** Native Setup requires scene anchors provided by the boss arena. */
export const requiresSquidArena = (block: NativeBlock | undefined) =>
    Array.isArray(block?.BasePrefabs) && block.BasePrefabs.includes('Assets/AssetPrefabs/Characters/Enemies/Bases/SquidBossBase.prefab');
