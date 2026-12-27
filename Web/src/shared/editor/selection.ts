// 选中（FORGE-FRAMEWORK §3.6、§4.5 W1）。选中只是「现在看的是谁」：它不进撤销栈，普通选择只更新对象与
// 右栏，不移相机、不打开检查面板。撤销一笔改动时外壳把选中恢复到那一笔发生时的样子。

/** replace 换成这些；toggle 逐个增减（Shift / Ctrl 点）；add 只加不减（框选追加）。 */
export type SelectMode = 'replace' | 'toggle' | 'add';

/** 下一份选中。顺序保留：最后加入的是主选中，右栏抬头写它。 */
export function nextSelection(current: readonly string[], ids: readonly string[], mode: SelectMode): readonly string[] {
    if (mode === 'replace') return sameIds(current, ids) ? current : [...new Set(ids)];
    const next = [...current];
    for (const id of ids) {
        const at = next.indexOf(id);
        if (at < 0) next.push(id);
        else if (mode === 'toggle') next.splice(at, 1);
    }
    return sameIds(current, next) ? current : next;
}

/** 去掉作品里已经不存在的对象；什么都没去掉时原样返回，React 不必重画。 */
export function pruneSelection(current: readonly string[], exists: (id: string) => boolean): readonly string[] {
    const kept = current.filter(exists);
    return kept.length === current.length ? current : kept;
}

/** 工坊内的复制：Ctrl+C 记下选中，Ctrl+V 把记下的交给该工坊自己的「复制一份」。不碰系统剪贴板；每种编辑器各记各的。 */
const copied = new Map<string, readonly string[]>();
export const copySelection = (kind: string, ids: readonly string[]): void => void copied.set(kind, [...ids]);
export const copiedSelection = (kind: string): readonly string[] => copied.get(kind) ?? [];

function sameIds(a: readonly string[], b: readonly string[]): boolean {
    return a.length === b.length && a.every((id, index) => id === b[index]);
}
