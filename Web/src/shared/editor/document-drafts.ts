import {Immer} from 'immer';
import {freezeForgeJson, freezeForgeJsonInSteps} from '../../forge/json.ts';

// 编辑器的文档仓做法（FORGE-FRAMEWORK §4.5「网站编辑管线」），由地图编辑器原来的写法抽出，外壳的每一笔提交都经过这里：
// 新样子和上一版共享没改的子树，再整份冻结并登记为不可变。没改的卡片、关卡、零件因此还是同一个对象，按对象记的
// 检查缓存（行为图的逐卡检查、地图的逐关校验、撤销栈的字节数）直接命中；提交后再改原对象会直接报错。

/** 在草稿上改作品：只复制改到的那几条分支，其余子树与原来的共用。immer 不冻结结果：开发和正式构建都由 `commitDocument`
 *  去掉 undefined 键再冻结，走同一条路。草稿是代理，不能 `structuredClone`：要复制草稿里的值用 `deepCopyForgeJson`。 */
export const documentDrafts = new Immer({autoFreeze: false});

/** 一笔提交的新样子：和 `before` 内容相同的子树换回 `before` 里的那个对象（整份都相同时就是 `before`），值为 undefined
 *  的键去掉（写成文字时本来就没有），然后冻结并登记为不可变。`after` 自己的对象身份保留，挂在它身上的登记（比如
 *  行为文档读过的标记）照样有效。 */
export function commitDocument<D>(before: D, after: D): D {
    return freezeForgeJson(shareUnchanged(before, after));
}
/** 读入的作品按第一笔提交处理，与 `commitDocument(null, document)` 同一道去 undefined 键、核对与冻结；冻结分成短任务做，
 *  几十 MB 的作品不在一个任务里冻完。冻完之前调用方不交出、不改这份作品。 */
export function commitLoadedDocument<D>(document: D): Promise<D> {
    return freezeForgeJsonInSteps(shareUnchanged(null as D, document));
}

function shareUnchanged<T>(before: T, after: T): T {
    if (Object.is(before, after) || after === null || typeof after !== 'object' || Object.isFrozen(after)) return after;
    const previous =
        before !== null && typeof before === 'object' && Array.isArray(before) === Array.isArray(after) ? (before as Record<string, unknown>) : null;
    const next = after as Record<string, unknown>;
    let same = previous !== null && (Array.isArray(after) ? (previous as unknown as unknown[]).length === (after as unknown[]).length : true);
    for (const key of Object.keys(next)) {
        if (next[key] === undefined && !Array.isArray(after)) {
            delete next[key];
            continue;
        }
        const shared = previous && Object.hasOwn(previous, key) ? shareUnchanged(previous[key], next[key]) : next[key];
        if (shared !== next[key]) next[key] = shared;
        if (!previous || shared !== previous[key]) same = false;
    }
    if (same && !Array.isArray(after) && Object.keys(previous!).some(key => previous![key] !== undefined && !Object.hasOwn(next, key))) same = false;
    return same ? before : after;
}
