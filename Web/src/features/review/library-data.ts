import {isRecord, errorMessage} from '../../forge/json.ts';
import {readPublicData} from '../../forge/public-data.ts';
import {loadLibraryCards, type LibraryCard} from '../../forge/library-cards.ts';
import {
    categories,
    modelCategoryUse,
    modelFamilies,
    parseReviewModels,
    roomFamilies,
    type ReviewFamily,
    type ReviewModel,
    type ReviewRoomModel
} from '../../forge/review-catalog.ts';
import {modelLibraryAvailability, modelLibraryCanCompose, modelLibraryPart} from '../../forge/model-parts-library.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {preloadDataResources} from '../../forge/lib/data-resource.ts';
import {notify} from '../../shared/ui/toast.tsx';
import {enemyGroupName} from '../../forge/community-groups.ts';
import {enemyFamilyName, enemyNamesResource} from './library-look.tsx';

export interface LibraryCatalog {
    families: LibraryCard[];
    byId: Map<string, LibraryCard>;
    search: Map<string, string>;
}
export type LibraryFamily = ReviewFamily<ReviewModel> | ReviewFamily<ReviewRoomModel>;
export const libraryCatalogQuery = {
    queryKey: ['library', 'list'],
    staleTime: Infinity,
    gcTime: Infinity,
    queryFn: async ({signal}: {signal: AbortSignal}): Promise<LibraryCatalog> => {
        const [families] = await Promise.all([loadLibraryCards(signal), preloadDataResources([enemyNamesResource], signal)]);
        // 敌人的官方怪名两种语言都能搜到。
        const enemyNames = (card: LibraryCard) => {
            const name = enemyFamilyName(card.category, card.id) && enemyGroupName(card.id);
            return name ? `${name.zh} ${name.en}` : '';
        };
        return {
            families,
            byId: new Map(families.flatMap(card => [card.id, ...card.ids].map(id => [id, card] as const))),
            search: new Map(
                families.map(card => [
                    card.id,
                    `${card.name} ${enemyNames(card)} ${card.ids.join(' ')} ${card.search} ${t(categories[card.category as keyof typeof categories], {}, 'en')} ${t(categories[card.category as keyof typeof categories], {}, 'zh')}`.toLowerCase()
                ])
            )
        };
    }
};
export function libraryDetailsQuery(category: string | undefined) {
    return {
        queryKey: ['library', 'details', category],
        enabled: !!category,
        staleTime: Infinity,
        gcTime: Infinity,
        queryFn: async ({signal}: {signal: AbortSignal}): Promise<LibraryFamily[]> => {
            if (!category || !Object.hasOwn(categories, category)) throw Error(t('authoringMessages.englisherrors.cardReferenceData'));
            const data = await readPublicData<unknown>(`data/catalogs/library-${category}.json`, signal);
            if (!isRecord(data)) throw Error(t('authoringMessages.englisherrors.cardReferenceData'));
            return [...modelFamilies(parseReviewModels(data.models)), ...roomFamilies(data.rooms)];
        }
    };
}

/** Why a model cannot go into the model workshop, as a sentence's key; null when it can. Reads the native parts (`loadNativeModelParts`), loaded by the caller. */
export function modelUseBlocked(category: string, id: string, available: boolean) {
    if (modelCategoryUse(category) === 'technical') return 'review.lib.useTechnical';
    const part = modelLibraryPart(id);
    if (modelLibraryCanCompose(category, modelLibraryAvailability(available, part), part)) return null;
    return part ? 'review.lib.useNoFile' : 'review.lib.useNotInWorkshop';
}

/** 列表去详情时记下的样子（分类、搜索、滚动位置、打开的那张卡），列表下次出现时照着摆回去，用过即作废。
 *  `scrollTop` 为 null 表示没有可回的位置，只把 `opened` 那张卡滚进视野。记在这个标签页的会话存储里，
 *  在详情页刷新后再后退也还在；存储不可用时只在内存里记。 */
export interface LibraryListView {
    category: string;
    query: string;
    searchCategory: string | null;
    scrollTop: number | null;
    opened: string;
}
const listViewKey = 'forge-model-library-view';
let listView: LibraryListView | null = null;
export function rememberListView(view: LibraryListView) {
    listView = view;
    try {
        sessionStorage.setItem(listViewKey, JSON.stringify(view));
    } catch {
        /* 会话存储不可用：列表状态只在本页内存里记 */
    }
}
export function hasListView() {
    try {
        if (sessionStorage.getItem(listViewKey)) return true;
    } catch {
        /* 会话存储不可用：改看内存里的记录 */
    }
    return !!listView;
}
export function takeListView(): LibraryListView | null {
    let view = listView;
    listView = null;
    try {
        const stored = sessionStorage.getItem(listViewKey);
        sessionStorage.removeItem(listViewKey);
        if (stored) view = JSON.parse(stored) as LibraryListView;
    } catch {
        /* 会话存储不可用或内容损坏：按默认列表打开 */
    }
    return view && typeof view.category === 'string' && typeof view.query === 'string' && typeof view.opened === 'string' ? view : null;
}

/** A model, room or catalogue that failed to load: one toast, the same one every time. */
export const reportLoad = (error: unknown) => notify(t('review.error.loadFailed', {error: errorMessage(error)}), {id: 'model-error'});
