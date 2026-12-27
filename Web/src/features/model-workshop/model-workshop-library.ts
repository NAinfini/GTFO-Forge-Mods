import {useQuery} from '@tanstack/react-query';
import {canonicalResourceJson} from '../../forge/json.ts';
import {loadModelPartsLibrary, type ModelLibraryEntry} from '../../forge/model-parts-library.ts';
import type {ComposedModelPart} from '../../forge/composed-model.ts';

const none: readonly ModelLibraryEntry[] = [];

/** The vanilla part catalogue, read once per visit and shared by the viewport, the outline and the picker. */
export function useModelLibrary() {
    const query = useQuery({queryKey: ['model-workshop-library'], staleTime: Infinity, queryFn: ({signal}) => loadModelPartsLibrary(signal)});
    const status: 'loading' | 'ready' | 'error' = query.isError ? 'error' : query.data ? 'ready' : 'loading';
    return {library: query.data ?? none, status, retry: () => void query.refetch()};
}

/** The catalogue entry a saved native part came from; the same key the viewport uses to find its model. */
const partSourceKey = (source: {resource: {id: string; revision: string}; selection: unknown}) =>
    canonicalResourceJson({resource: source.resource, selection: source.selection});
/** Several catalogue entries can share one source (the same mesh under two item names): the first in catalogue order answers for it, the one
 *  the picker and model_library list first. */
export function entriesBySource(library: readonly ModelLibraryEntry[]): ReadonlyMap<string, ModelLibraryEntry> {
    const entries = new Map<string, ModelLibraryEntry>();
    for (const entry of library) if (entry.source && !entries.has(partSourceKey(entry.source))) entries.set(partSourceKey(entry.source), entry);
    return entries;
}
export const entryOfPart = (entries: ReadonlyMap<string, ModelLibraryEntry>, part: ComposedModelPart) =>
    part.source.kind === 'native' ? entries.get(partSourceKey(part.source)) : undefined;

// 最近用过的零件（最多 12 个）只是这台浏览器的方便：「新建」选择器的空白页用它；读写失败（隐私窗口）就当没有。
const RECENT_KEY = 'forge.model-workshop.recent-parts',
    RECENT_MAX = 12;
export function recentPartIds(): string[] {
    try {
        const list = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
        return Array.isArray(list) ? list.filter((id): id is string => typeof id === 'string').slice(0, RECENT_MAX) : [];
    } catch {
        return [];
    }
}
export function rememberPart(id: string) {
    try {
        localStorage.setItem(RECENT_KEY, JSON.stringify([id, ...recentPartIds().filter(entry => entry !== id)].slice(0, RECENT_MAX)));
    } catch {
        /* 存不下就不记 */
    }
}
