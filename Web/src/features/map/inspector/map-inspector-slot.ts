/** 关卡清单的选中身份与提示。详情由 Inspector 自己渲染，不依赖左栏是否挂载。 */
import type {MapState} from '../state/map-state.ts';

export interface LevelRowHeading {
    title: string;
    context: string;
}

// MapState 的选中摘要仍消费这个入口；保存读取函数，标题始终从当前工程派生。
let readHeading: (() => LevelRowHeading | null) | null = null;
export function setLevelRowHeading(read: () => LevelRowHeading | null) {
    readHeading = read;
}
export const levelRowHeading = () => readHeading?.() ?? null;

const keptReferences = new WeakMap<MapState, {documentId: string | null; expeditionId: string | null; revision: number; count: number}>();
/** 提示属于当前关卡和 store，折叠左栏或重新挂载详情不会丢失，也不进入工程数据。 */
export function setLevelRowKeptReferences(store: MapState, count: number) {
    keptReferences.set(store, {documentId: store.doc.documentId, expeditionId: store.doc.expeditionId, revision: store.doc.revision, count});
    store.emit();
}
export function levelRowKeptReferences(store: MapState): number {
    const notice = keptReferences.get(store);
    return notice?.documentId === store.doc.documentId && notice.expeditionId === store.doc.expeditionId && notice.revision === store.doc.revision
        ? notice.count
        : 0;
}

/** 选中的是这个面板的哪一行；不是这个面板的 `level-row` 时为 null。 */
export function levelRowOf(selection: {type: string; id: string} | null | undefined, panel: string): string | null {
    return selection?.type === 'level-row' && selection.id.startsWith(panel + '/') ? selection.id.slice(panel.length + 1) : null;
}
