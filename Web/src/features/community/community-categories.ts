import type {CommunitySort} from '../../forge/api-contract.ts';
import {groupsOf, otherGroup} from '../../forge/community-groups.ts';
import {projectEditorPath, projectKinds} from '../../shared/storage/project-kinds.ts';
import type {ShareCounts} from './community-api.ts';

/** Group the actual publishable kinds by their editor, rather than exposing file formats as categories. */
const workCategories = projectKinds.reduce<{id: string; kinds: string[]}[]>((categories, kind) => {
    const existing = categories.find(category => projectEditorPath(category.kinds[0]) === projectEditorPath(kind));
    if (existing) existing.kinds.push(kind);
    else categories.push({id: kind === 'rundown' ? 'map' : kind, kinds: [kind]});
    return categories;
}, []);
const browseCategories = [...workCategories, {id: 'audio', kinds: []}, {id: 'image', kinds: []}, {id: 'animation', kinds: []}];
export function categoryKinds(category: string, kind = ''): string[] {
    const kinds = browseCategories.find(item => item.id === category)?.kinds ?? [];
    return kind ? kinds.filter(value => value === kind) : kinds;
}
function categoryGroups(category: string, kind = ''): string[] {
    const kinds = categoryKinds(category, kind);
    return kinds.length === 1 ? [...groupsOf(kinds[0])] : [];
}
export function categoryCount(counts: ShareCounts | undefined, category: string, group = '', kind = ''): number | undefined {
    if (!counts) return undefined;
    if (category === 'audio') return counts.audio;
    if (category === 'image') return counts.images;
    if (category === 'animation') return counts.animations;
    // 模型分类同时列出导入的模型。
    const models = !group && (!category || category === 'model') ? counts.models : 0;
    const kinds = category ? categoryKinds(category, kind) : projectKinds;
    return kinds.reduce(
        (sum, kind) => sum + (group ? (counts.kinds[kind]?.groups[group] ?? 0) : (counts.kinds[kind]?.total ?? 0)),
        models + (category ? 0 : counts.audio + counts.images + counts.animations)
    );
}

/** `local` names the device sound a "use in level" trip returns to, on the 我的声音 view. */
export interface BrowseSelection {
    category: string;
    kind: string;
    group: string;
    q: string;
    sort?: CommunitySort;
    work?: string;
    local?: string;
}
/** A category only accepts subcategories carried by one of its real work kinds. */
export function readBrowseSearch(search: Record<string, unknown>): BrowseSelection {
    const category = typeof search.category === 'string' && browseCategories.some(item => item.id === search.category) ? search.category : '';
    const kinds = categoryKinds(category);
    const kind = kinds.length > 1 && typeof search.kind === 'string' && kinds.includes(search.kind) ? search.kind : '';
    const group = typeof search.group === 'string' && categoryGroups(category, kind).includes(search.group) ? search.group : '';
    return {
        category,
        kind,
        group,
        q: typeof search.q === 'string' ? search.q.trim() : '',
        ...(search.sort === 'usage' || search.sort === 'downloads' ? {sort: search.sort} : {}),
        ...(typeof search.work === 'string' && /^[0-9a-f-]{36}$/.test(search.work) ? {work: search.work} : {}),
        ...(typeof search.local === 'string' && /^audio:[0-9a-f-]{36}$/.test(search.local) ? {local: search.local} : {})
    };
}
/** Where a work kind sits in the category tree: its category, and the kind too when the category holds several. */
export function kindSelection(kind: string): {category: string; kind: string} {
    const category = browseCategories.find(item => item.kinds.includes(kind));
    return category ? {category: category.id, kind: category.kinds.length > 1 ? kind : ''} : {category: '', kind: ''};
}
export function browseSearch(selection: BrowseSelection): Record<string, string> {
    return Object.fromEntries(Object.entries(readBrowseSearch({...selection})).filter(([, value]) => value !== ''));
}

export interface BrowseCategoryNode extends Omit<BrowseSelection, 'q'> {
    count: number | undefined;
    children: BrowseCategoryNode[];
}
export const categoryValue = ({category, kind, group}: Omit<BrowseSelection, 'q'>) => [category, kind, group].join('/');
/** Work types sharing an editor stay distinct; further divisions only use published metadata. */
export function categoryTree(counts: ShareCounts | undefined, selection: Omit<BrowseSelection, 'q'>): BrowseCategoryNode[] {
    const node = (category: string, kind = '', group = '', children: BrowseCategoryNode[] = []): BrowseCategoryNode => ({
        category,
        kind,
        group,
        count: categoryCount(counts, category, group, kind),
        children
    });
    const groups = (category: string, kind = '') =>
        categoryGroups(category, kind)
            .map(group => node(category, kind, group))
            .filter(item => (category === 'weapon' && item.group !== otherGroup) || (item.count ?? 0) > 0 || categoryValue(item) === categoryValue(selection));
    return [
        node(''),
        ...browseCategories.map(({id, kinds}) => node(id, '', '', kinds.length > 1 ? kinds.map(kind => node(id, kind, '', groups(id, kind))) : groups(id)))
    ];
}
