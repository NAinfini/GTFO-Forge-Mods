import {defineDataResource} from '../../forge/lib/data-resource.ts';
import {isRecord} from '../../forge/json.ts';

/** 攻略的敌人小表：发布工具从敌人编辑档案与外观目录投影，只含数值目录与术语卡要的字段（Tools/Forge/build-browse-projections.ts）。 */
export const guideEnemyTablePath = 'data/level-guides/reference/enemies.json';

/** 术语卡只要每只敌人的图：不连带数值目录的计算代码。 */
export const guideEnemyThumbnails = defineDataResource(guideEnemyTablePath, table => {
    const enemies = isRecord(table) && Array.isArray(table.enemies) ? table.enemies : [];
    return new Map(
        enemies.flatMap(row => (isRecord(row) && typeof row.id === 'string' && typeof row.thumbnail === 'string' ? [[row.id, row.thumbnail] as const] : []))
    );
});
