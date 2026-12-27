import type {EnemyProportionField} from '../../forge/enemy/enemy-host-frame.ts';
import {enemySoleBodyPart} from '../../forge/enemy/enemy-editor-model.ts';
/** 预览模型里已经是原版比例，编辑时只再乘上相对原版的倍数；骨骼表和导出换算挂点用的是同一张。 */
export {ENEMY_PROPORTION_BONES, type EnemyProportionField} from '../../forge/enemy/enemy-host-frame.ts';

/** 预览区域只负责编辑器里的可视选择；它不声称这些蒙皮分区就是游戏运行时的伤害碰撞体。 */
export const ENEMY_HUMANOID_REGIONS = ['head', 'torso', 'leftArm', 'rightArm', 'leftLeg', 'rightLeg'] as const;
export type EnemyHumanoidRegion = (typeof ENEMY_HUMANOID_REGIONS)[number];
/** 肉球与克拉肯骨架没有人形骨骼：机身是核心，触手按模型左右两侧分成左右附肢。 */
const ENEMY_APPENDAGE_REGIONS = ['core', 'leftAppendage', 'rightAppendage'] as const;
export type EnemyAppendageRegion = (typeof ENEMY_APPENDAGE_REGIONS)[number];
/** 肿瘤是独立的肉囊网格，第 N 个肿瘤对应按名称排序的第 N 个肉囊。 */
export type EnemyTumorRegion = `tumor${number}`;
/** shell 是除肿瘤外的整只模型，给「整块装甲身体」这种只有一个身体部位的骨架用。 */
export type EnemyPreviewRegion = 'full' | 'shell' | EnemyHumanoidRegion | EnemyAppendageRegion | EnemyTumorRegion;
/** 悬停比选中更弱：两者都只换对应表面的材质，不动几何和编辑数据。 */
export const ENEMY_HOVER_ACCENT = '#F2A93B';
export const ENEMY_SELECTED_EMISSIVE = 0.62;
export const ENEMY_SELECTED_MIX = 0.68;

function isEnemyHumanoidRegion(value: string): value is EnemyHumanoidRegion {
    return (ENEMY_HUMANOID_REGIONS as readonly string[]).includes(value);
}
const isEnemyAppendageRegion = (value: string): value is EnemyAppendageRegion => (ENEMY_APPENDAGE_REGIONS as readonly string[]).includes(value);
const isEnemyTumorRegion = (value: string): value is EnemyTumorRegion => /^tumor[1-9]\d*$/.test(value);
/** 肿瘤网格（原版两种肉囊 EggSack 与 FleshSack，与游戏端同一规则）按名称自然排序后依次编号，没有肉囊的模型返回空表。 */
export function enemyTumorRegions<T extends {name: string}>(meshes: readonly T[]): Map<T, EnemyTumorRegion> {
    const tumors = meshes.filter(mesh => /^(egg|flesh)sack/i.test(mesh.name)).sort((a, b) => a.name.localeCompare(b.name, 'en', {numeric: true}));
    return new Map(tumors.map((mesh, index) => [mesh, `tumor${index + 1}` as EnemyTumorRegion]));
}
/** 无人形骨架的网格 → 核心或左右附肢。x 为模型自身坐标里的网格中心，+x 是模型的左侧（与 Left 骨骼同侧）。 */
export function enemyAppendageRegion(name: string, x: number): EnemyAppendageRegion {
    if (!/tentacle|appendage/i.test(name)) return 'core';
    return x > 0 ? 'leftAppendage' : 'rightAppendage';
}
/** 每项是「作者的值 ÷ 原版值」的三轴倍数；没改的项不出现。 */
export type EnemyProportions = Partial<Record<EnemyProportionField, [number, number, number]>>;
/** 部位 → 预览区域：humanoid 精确到头、躯干和四肢；特殊部位继续落在其所属模型段。 */
export function enemyPartRegion(partId: string | null | undefined, partIds: readonly string[], humanoid: boolean): EnemyPreviewRegion | null {
    if (!partId) return null;
    if (isEnemyTumorRegion(partId)) return partId;
    if (humanoid) {
        // 只有一个身体部位（坦克、母体的装甲身体）时，它覆盖除肿瘤外的全部表面，而不是人形分区里的躯干一段。
        if (partId === 'torso' && enemySoleBodyPart(partIds)) return 'shell';
        if (isEnemyHumanoidRegion(partId)) return partId;
        if (partId === 'neck') return 'head';
    } else if (isEnemyAppendageRegion(partId)) return partId;
    return 'full';
}
/** 同一悬停部位判等：双向联动各自上报时用它跳过重复的行样式与材质写入；空字符串等于没有悬停。 */
export function sameEnemyHoverPart(a: string | null | undefined, b: string | null | undefined): boolean {
    return (a || null) === (b || null);
}
/** 选中态压过悬停态：悬停的正是选中部位时不再上色，选中描边保持唯一的最强信号。
 * 判等在部位层而不是区域层：部位列表比 GLB 的头部/身体两段更细，按区域压制会让「腰已选中时悬停左臂」完全没有反馈。 */
export function enemyHoverPaintPart(hoverPart: string | null, selectedPart: string | null | undefined): string | null {
    return hoverPart && hoverPart !== selectedPart ? hoverPart : null;
}
