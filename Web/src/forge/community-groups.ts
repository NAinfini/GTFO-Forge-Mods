import {defineDataResource} from './lib/data-resource.ts';
import {isRecord} from './json.ts';

/** 社区作品左栏的二级分类：只读已发布作品本身已有的字段，读不出可靠值的作品归「其他」。
 *  - 武器装备：`equipmentType`，即游戏里的装备槽位；
 *  - 地图：原版关卡来源的层级 `native.tier`（A–E）；
 *  - 行为：挂载对象 `layout.host.kind`，没挂载的是「未挂载」；
 *  - 敌人：原版底体 `prototypeId`（map-enemy-names.json 的家族）。
 *  Rundown、行为模块、房间没有可靠的分类字段，不分二级。服务器按同一份规则分类、计数和筛选。 */
export const communityGroups = () =>
    ({
        weapon: ['main', 'special', 'melee', 'tool', 'consumable'],
        map: ['A', 'B', 'C', 'D', 'E'],
        behavior: ['weapon', 'tool', 'consumable', 'enemy', 'player', 'map', 'free'],
        enemy: Object.keys(enemyNamesDocument.get().families)
    }) as const satisfies Record<string, readonly string[]>;
type GroupedKind = keyof ReturnType<typeof communityGroups>;
/** 有字段但不在上面这些值里（或没有字段）的作品。 */
export const otherGroup = 'other';
const isGroupedKind = (kind: string): kind is GroupedKind => Object.hasOwn(communityGroups(), kind);
/** 一种作品可选的全部二级分类，按左栏顺序；不分二级的种类是空表。 */
export const groupsOf = (kind: string): readonly string[] => (isGroupedKind(kind) ? [...communityGroups()[kind], otherGroup] : []);

const pick = (kind: GroupedKind, value: unknown) =>
    typeof value === 'string' && (communityGroups()[kind] as readonly string[]).includes(value) ? value : otherGroup;
/** 一份已发布作品（存下来的工程 JSON）的二级分类；不分二级的种类返回 undefined。 */
export function communityGroup(kind: string, project: unknown): string | undefined {
    if (!isGroupedKind(kind)) return undefined;
    if (!isRecord(project)) return otherGroup;
    if (kind === 'weapon') return pick(kind, project.equipmentType);
    if (kind === 'map') return pick(kind, isRecord(project.native) ? project.native.tier : undefined);
    if (kind === 'enemy') return pick(kind, project.prototypeId);
    const layout = isRecord(project.layout) ? project.layout : undefined;
    if (!layout) return otherGroup;
    return layout.host === undefined || layout.host === null ? 'free' : pick(kind, isRecord(layout.host) ? layout.host.kind : undefined);
}
/** 敌人底体的中英文名（与地图放置面板同一份名册）。 */
export const enemyGroupName = (family: string): {zh: string; en: string} | undefined =>
    (enemyNamesDocument.get().families as Record<string, {zh: string; en: string}>)[family];

const enemyNamesDocument = defineDataResource('data/catalogs/map-enemy-names.json', value => value as {families: Record<string, {zh: string; en: string}>});
