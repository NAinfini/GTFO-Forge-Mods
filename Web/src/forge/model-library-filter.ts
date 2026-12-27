import type {LibraryCard} from './library-cards.ts';
import {modelPartCapability} from './model-part-capability.ts';
import {modelCategoryUse} from './review-catalog.ts';

// /models 的筛选维度：同一组里的选项取并集，不同组之间取交集；一项都没选就是不筛。
// 预制件：见 wholeCategories。功能件：房间零件目录里分类为功能的原生模型（`functionalIds`）。
// 技术件：`modelCategoryUse` 判为技术资产的类别。碰撞：`modelPartCapability`，与各选择器的「仅装饰」标是同一条规则。

export const libraryFilterGroups = [
    {
        id: 'kind',
        labelKey: 'review.filter.kind',
        options: [
            {id: 'whole', labelKey: 'review.filter.whole'},
            {id: 'functional', labelKey: 'review.filter.functional'},
            {id: 'technical', labelKey: 'review.filter.technical'}
        ]
    },
    {
        id: 'collision',
        labelKey: 'review.filter.collision',
        options: [
            {id: 'collision-has', labelKey: 'review.filter.collisionHas'},
            {id: 'collision-none', labelKey: 'review.filter.collisionNone'}
        ]
    }
] as const;
export type LibraryFilterId = (typeof libraryFilterGroups)[number]['options'][number]['id'];

/** 预制件：`prefabs` 类别（整件车道写入），加上目录里本来就是整件的门、箱柜与固定设施。 */
const wholeCategories = new Set(['prefabs', 'doors', 'storage', 'fixtures']);
/** 房间不是零件，没有碰撞这一说。 */
const notAPart = new Set(['grouped-room', 'room']);

function holds(card: LibraryCard, id: LibraryFilterId, functionalIds: ReadonlySet<string>): boolean {
    switch (id) {
        case 'whole':
            return wholeCategories.has(card.category);
        case 'functional':
            return functionalIds.has(card.id);
        case 'technical':
            return modelCategoryUse(card.category) === 'technical';
        case 'collision-has':
            return !notAPart.has(card.category) && modelPartCapability(card.category, card.name) === 'collision';
        case 'collision-none':
            return !notAPart.has(card.category) && modelPartCapability(card.category, card.name) === 'decoration';
    }
}

export function matchesLibraryFilters(card: LibraryCard, selected: readonly LibraryFilterId[], functionalIds: ReadonlySet<string>): boolean {
    return libraryFilterGroups.every(group => {
        const chosen = group.options.filter(option => selected.includes(option.id));
        return !chosen.length || chosen.some(option => holds(card, option.id, functionalIds));
    });
}

/** 每个选项在整个目录里有多少张卡；0 张的选项不能选（例如还没有预制件标记的数据）。 */
export function libraryFilterCounts(cards: readonly LibraryCard[], functionalIds: ReadonlySet<string>): Map<LibraryFilterId, number> {
    const counts = new Map<LibraryFilterId, number>();
    for (const group of libraryFilterGroups)
        for (const option of group.options)
            counts.set(
                option.id,
                cards.reduce((sum, card) => sum + (holds(card, option.id, functionalIds) ? 1 : 0), 0)
            );
    return counts;
}
