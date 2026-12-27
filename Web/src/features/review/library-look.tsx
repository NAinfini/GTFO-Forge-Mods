import {
    Archive,
    Bird,
    Bone,
    Box,
    Cog,
    DoorClosed,
    Gem,
    HeartPulse,
    KeyRound,
    Lamp,
    LayoutGrid,
    Mountain,
    Package,
    PersonStanding,
    Puzzle,
    RefreshCw,
    Shield,
    Shirt,
    Sparkles,
    Crosshair,
    TriangleAlert,
    Wrench,
    type LucideIcon
} from 'lucide-react';
import {getLanguage, t, localizedOr} from '../../shared/i18n/i18n.ts';
import {Button} from '../../shared/ui/button.tsx';
import {StatusPage} from '../../shared/ui/status-page.tsx';
import {contentLooks, type Look} from '../../shared/visual/kinds.ts';
import {categories, categoryGroups} from '../../forge/review-catalog.ts';
import {enemyGroupName} from '../../forge/community-groups.ts';
import type {LibraryCard} from '../../forge/library-cards.ts';
import {nativeItemName} from '../../forge/equipment/native-item-name.ts';
import {officialZhName} from '../../forge/equipment/native-official-name.ts';

// 模型库里目录、卡片和详情共用的分类名称与图标。

export const categoryLabel = (id: string) => t((categories as Record<string, string>)[id]);

/** 模型库页与详情页读不出数据时的整区提示，带重试。 */
export const LoadFailed = ({title, retry}: {title: string; retry: () => void}) => (
    <StatusPage
        size="area"
        kind="failed"
        title={title}
        actions={
            <Button onClick={retry}>
                <RefreshCw />
                {t('review.ui.retry')}
            </Button>
        }
    />
);

/** 敌人模型用官方怪名（白皮、大壮、菜花……，`map-enemy-names.json`，敌人工坊与地图工坊用的同一份），
 *  按当前语言取；名表里没有的，以及其他模型，用目录名。名表由 `libraryCatalogQuery` 先备好。 */
export const enemyNamesResource = 'data/catalogs/map-enemy-names.json';
const enemyCategories = new Set(['sleepers', 'scouts', 'chargers', 'shadows', 'nightmares', 'crawlers', 'airborne']);
export const enemyFamilyName = (category: string, family: string) => (enemyCategories.has(category) ? localizedOr(enemyGroupName(family)) : undefined);
/** 装备与物品类模型名里的物品名、类型用游戏自带的中文（品牌型号只有英文，保持原样）：
 *  物品卡（`item-<编号>`，含它的持握、实例等子件）第一段按物品编号取已核对的中文名，其余各段按游戏文本里的名称取中文。 */
const officialNameCategories = new Set(['weapons', 'tools', 'consumables', 'supplies', 'objectives', 'keys', 'item-components']);
export function nativeLabel(card: Pick<LibraryCard, 'id' | 'category' | 'label'>, label = card.label): string {
    if (getLanguage() !== 'zh' || !officialNameCategories.has(card.category)) return label;
    const itemId = /^item-(\d+)(?:-|$)/.exec(card.id)?.[1],
        [first = '', ...rest] = label.split(' · ');
    return [
        itemId ? nativeItemName(Number(itemId), officialZhName(first) ?? first, 'zh') : (officialZhName(first) ?? first),
        ...rest.map(part => officialZhName(part) ?? part)
    ].join(' · ');
}
export const cardName = (card: Pick<LibraryCard, 'id' | 'category' | 'label'>) => enemyFamilyName(card.category, card.id) ?? nativeLabel(card);

// 分组的颜色跟全站词汇走：角色与敌人是敌人红，装备与物品是武器橙，房间与环境是房间青，技术资源中性。
// 分类在组色上换一个更贴切的图标；没有专门图标的分类用组的图标。
const groupLooks: Record<string, Look> = {
    'review.categoryGroup.charactersEnemies': contentLooks.enemy,
    'review.categoryGroup.equipmentItems': contentLooks.weapon,
    'review.categoryGroup.roomsEnvironment': contentLooks.room,
    'review.categoryGroup.technicalSourceAssets': {icon: Cog, tone: 'neutral'}
};
const categoryIcons: Partial<Record<string, LucideIcon>> = {
    characters: PersonStanding,
    airborne: Bird,
    'character-parts': Shirt,
    'enemy-parts': Bone,
    objectives: Gem,
    keys: KeyRound,
    weapons: Crosshair,
    tools: Wrench,
    supplies: HeartPulse,
    consumables: Package,
    components: Puzzle,
    'item-components': Puzzle,
    'grouped-room': LayoutGrid,
    doors: DoorClosed,
    storage: Archive,
    fixtures: Lamp,
    hazards: TriangleAlert,
    terrain: Mountain,
    'architecture-terrain': Mountain,
    particles: Sparkles,
    collision: Shield
};
export function categoryLook(id: string): Look {
    const group = groupLooks[categoryGroups.find(entry => entry.ids.includes(id))?.label ?? ''] ?? {icon: Box, tone: 'neutral'};
    return {icon: categoryIcons[id] ?? group.icon, tone: group.tone};
}
