import {officialEnemyType} from '../map/map-enemy-mounts.ts';

type EnemyPlacementWay = 'zone-random' | 'wave';

/**
 * 一只敌人能走的出场入口（合同 §1.1「不替作者做主」）。
 *
 * - 波次：原生 `SurvivalWavePopulation` 的敌人格就是一个 `Enemy` 引用，任何能生成的原版敌人（有平衡与移动块）都能写进去；
 *   原版从没在波次或事件里用过它时照样给入口，只由 `enemyPlacementVerified` 提示「游戏里的表现未经验证」。
 * - 区域随机：区域预算行按原版 `EnemyPopulation` 里这只敌人的角色写进区域刷怪（`budgetEnemyTarget`）；
 *   原版没有给它角色时，规则里由作者选角色，生成计划为它补一行人口表（`budgetZoneRole`）。
 */
export function enemyPlacementWays(sourceEnemyId: string): readonly EnemyPlacementWay[] {
    const source = officialEnemyType(sourceEnemyId);
    if (!source || !source.spawnable) throw Error('Enemy source is not a spawnable official type: ' + sourceEnemyId);
    return ['zone-random', 'wave'];
}
