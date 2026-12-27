// 结构树里点类别行的选中规则（所有工坊的树共用，见 tree.tsx 的 `getCategory`）。纯函数，便于单独验证。

/** 类别行被左键点中：不按 Ctrl 时清空原选择、选中类别下全部成员；按 Ctrl 时其余已选保持，类别内成员逐件反转
 *  （没选的全选，全选的全取消，半选的逐件反转）。 */
export function categoryClickSelection(current: readonly string[], members: readonly string[], additive: boolean): string[] {
    if (!additive) return [...members];
    const inside = new Set(members),
        picked = new Set(current);
    return [...current.filter(id => !inside.has(id)), ...members.filter(id => !picked.has(id))];
}

/** 类别行被右键：成员没有全部选中就换成整类别，已经全选就保持不动，菜单随后作用于这一批。 */
export function categoryMenuSelection(current: readonly string[], members: readonly string[]): readonly string[] {
    const picked = new Set(current);
    return members.length > 0 && !members.every(id => picked.has(id)) ? members : current;
}
