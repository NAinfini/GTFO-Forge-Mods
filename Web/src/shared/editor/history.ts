// 编辑器唯一的撤销历史（FORGE-FRAMEWORK §3.6、§4.5 W1）。五个编辑器都用这一份：历史里只有作品本身的
// 快照，选择、相机、面板宽度都不进来；每一笔记下改动发生时的选中和视图位置，撤销与重做时一并恢复，
// 读者回到的是改动发生的地方。
//
// 连续的同类编辑（拖一个滑块、在一个字段里连续按方向键）按合并键在时间窗内并成一笔；历史按字节预算
// 裁掉最旧的几笔，而不是按固定步数——一关地图和一把枪的一步差着几个数量级。

import {isImmutableForgeJson} from '../../forge/json.ts';
import {createListeners} from '../../forge/lib/listeners.ts';

/** 连续编辑合并成一笔的时间窗：同一合并键、上一笔之后这么久之内。 */
const MERGE_WINDOW_MS = 1000;
/** 撤销栈的字节预算；超出时从最旧的一笔开始丢，最近一笔总是保留。 */
const HISTORY_BUDGET_BYTES = 48 * 1024 * 1024;

/** 一份快照占多少字节：JSON 文本长度按 UTF-16 计。作品快照本身不可变，相邻两笔共享没改的部分，
 *  所以这是上界，不是实际内存。不可变的子树记住自己的长度：一笔编辑只重数换了的那条路径，结果与整份写一遍相同。 */
export function snapshotBytes(value: unknown): number {
    return (jsonLength(value) ?? 0) * 2;
}
const jsonLengths = new WeakMap<object, number>();
/** `JSON.stringify(value).length`，写不出时（undefined、函数）是 undefined。 */
function jsonLength(value: unknown): number | undefined {
    if (value === null || typeof value !== 'object' || typeof (value as {toJSON?: unknown}).toJSON === 'function') return JSON.stringify(value)?.length;
    const known = jsonLengths.get(value);
    if (known !== undefined) return known;
    let total = 2;
    if (Array.isArray(value)) {
        for (const item of value) total += jsonLength(item) ?? 4;
        total += Math.max(0, value.length - 1);
    } else {
        let count = 0;
        for (const key of Object.keys(value)) {
            const length = jsonLength((value as Record<string, unknown>)[key]);
            if (length === undefined) continue;
            total += JSON.stringify(key).length + 1 + length;
            count++;
        }
        total += Math.max(0, count - 1);
    }
    if (isImmutableForgeJson(value)) jsonLengths.set(value, total);
    return total;
}

/** 一笔改动：改动前后的作品，以及改动发生时的选中与视图位置。 */
interface HistoryEntry<D, V> {
    before: D;
    after: D;
    selection: readonly string[];
    view: V | undefined;
    /** 同一合并键、时间窗内的下一笔并进这一笔；没有合并键的编辑总是单独一笔。 */
    merge: string | undefined;
    /** 同一编组的编辑不论隔多久都并进这一笔（助手一轮里的所有改动）。 */
    group: string | undefined;
    at: number;
    bytes: number;
}

interface HistoryStatus {
    canUndo: boolean;
    canRedo: boolean;
}

export interface EditHistoryOptions {
    budgetBytes?: number;
    mergeWindowMs?: number;
    measure?: (value: unknown) => number;
    now?: () => number;
}

export interface EditHistory<D, V> {
    /** 记下一笔改动。`merge` 与上一笔相同且在时间窗内时并进上一笔，只更新改动后的样子；`group` 与上一笔相同时无论多久都并进上一笔。 */
    record(change: {before: D; after: D; selection: readonly string[]; view: V | undefined; merge?: string; group?: string}): void;
    /** 退回一笔；返回要恢复的作品、选中和视图，没有可退的就是 undefined。 */
    undo(): {document: D; selection: readonly string[]; view: V | undefined} | undefined;
    redo(): {document: D; selection: readonly string[]; view: V | undefined} | undefined;
    /** 打开另一件作品时清空。 */
    clear(): void;
    /** 下一笔编辑不再并进上一笔（例如字段失焦、拖动松手）。 */
    seal(): void;
    status(): HistoryStatus;
    subscribe(listener: () => void): () => void;
    /** 撤销栈当前占的字节数，给测试与状态栏诊断用。 */
    bytes(): number;
}

export function createEditHistory<D, V = unknown>(options: EditHistoryOptions = {}): EditHistory<D, V> {
    const budget = options.budgetBytes ?? HISTORY_BUDGET_BYTES;
    const mergeWindow = options.mergeWindowMs ?? MERGE_WINDOW_MS;
    const measure = options.measure ?? snapshotBytes;
    const now = options.now ?? (() => Date.now());
    const undo: HistoryEntry<D, V>[] = [],
        redo: HistoryEntry<D, V>[] = [];
    const listeners = createListeners();
    let total = 0,
        sealed = false,
        status: HistoryStatus = {canUndo: false, canRedo: false};
    function publish() {
        const next = {canUndo: undo.length > 0, canRedo: redo.length > 0};
        if (next.canUndo !== status.canUndo || next.canRedo !== status.canRedo) status = next;
        listeners.emit();
    }
    function trim() {
        while (total > budget && undo.length > 1) {
            const dropped = undo.shift()!;
            total -= dropped.bytes;
        }
    }
    return {
        record({before, after, selection, view, merge, group}) {
            if (before === after) return;
            const at = now(),
                last = undo.at(-1);
            // 重做栈里的那几笔已经不是这条时间线上的事了。
            for (const entry of redo) total -= entry.bytes;
            redo.length = 0;
            const joinsGroup = group !== undefined && last?.group === group;
            if (last && (joinsGroup || (!sealed && merge !== undefined && last.merge === merge && at - last.at <= mergeWindow))) {
                total -= last.bytes;
                last.after = after;
                last.at = at;
                last.bytes = measure(after);
                total += last.bytes;
            } else {
                const bytes = measure(after);
                undo.push({before, after, selection: [...selection], view, merge, group, at, bytes});
                total += bytes;
            }
            sealed = false;
            trim();
            publish();
        },
        undo() {
            // 预算按两个栈合计：退回的一笔搬到重做栈，总数不变。
            const entry = undo.pop();
            if (!entry) return undefined;
            redo.push(entry);
            sealed = true;
            publish();
            return {document: entry.before, selection: entry.selection, view: entry.view};
        },
        redo() {
            const entry = redo.pop();
            if (!entry) return undefined;
            undo.push(entry);
            sealed = true;
            publish();
            return {document: entry.after, selection: entry.selection, view: entry.view};
        },
        clear() {
            undo.length = 0;
            redo.length = 0;
            total = 0;
            sealed = false;
            publish();
        },
        seal() {
            sealed = true;
        },
        status: () => status,
        subscribe: listeners.subscribe,
        bytes: () => total
    };
}
