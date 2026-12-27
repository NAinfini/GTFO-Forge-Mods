import * as React from 'react';
import {t} from '../i18n/i18n.ts';
import {documentStatus, type DocumentStore, type SetAsideDraft} from '../storage/document-store.ts';
import {deleteWork} from '../ui/recycle-bin.tsx';
import {commitLoadedDocument} from './document-drafts.ts';

// 作品的读写（FORGE-FRAMEWORK §3.6「草稿、历史与导出」、§4.5 W1）。编辑器定义只说怎么读一件作品、改完
// 怎么交给存储、保存到哪一步了；外壳据此显示加载中、加载失败（原因 + 重试）与顶栏的保存状态。存储自己
// 负责防抖、恢复草稿和落盘——外壳每次改动都把新样子交出去，不等、不攒。

type SaveStatus = 'saved' | 'pending' | 'saving' | 'invalid' | 'error';

/** 全站编辑器同一套保存状态：已保存 / 有改动还没存（`pending` 等落盘，`invalid` 存不进作品）/ 正在保存 / 保存失败。 */
export interface SaveState {
    status: SaveStatus;
    /** 保存失败、存不进作品或有未应用输入时的原因，读者的话。 */
    message?: string;
    /** 这次打开后最近一次真正写进本机的时间（毫秒）；这次还没保存过就没有。 */
    savedAt?: number;
    /** 打开时没能恢复的草稿：作品按上次保存打开，这份草稿还留在本机（可下载、可丢掉）。 */
    setAside?: SetAsideDraft;
}

export interface EditorDocumentSource<D> {
    /** 打开这件作品。读不出来就抛出，外壳把原因写出来并给「重试」。 */
    load(signal: AbortSignal): Promise<D>;
    /** 打开后才在后台核完的来源：核不过时拒绝，外壳随即重新 `load`，由它抛出原因。 */
    verdict?(signal: AbortSignal): Promise<void>;
    /** 每一次改动（包括撤销、重做）之后的新样子。 */
    write(document: D): void;
    /** Ctrl+S：立刻落盘，不等防抖。 */
    save(): Promise<void>;
    /** 保存失败后的「重试」。 */
    retry(): Promise<void>;
    subscribe(listener: () => void): () => void;
    /** 当前保存状态；状态没变时返回同一个对象。 */
    saveState(): SaveState;
    /** 丢掉 `SaveState.setAside` 那份草稿：进回收区，给「撤销」；不支持放到一边的来源不给。 */
    discardSetAside?(): Promise<void>;
    /** 离开这件作品、改动已经存好之后的收尾（房间截卡片图）；自己报告失败，不拦离开。离开拦截只有外壳那一处。 */
    leaving?(): Promise<void>;
    /** Discard only transient, unapplied inputs after the user explicitly accepts Leave anyway.
     * This is not a save or post-save work; stale source owners must leave newer inputs untouched. */
    discardPendingInputs?(): void;
}

/** A document source belongs to one mounted owner/document identity. Unlike useMemo,
 * Fast Refresh must not recreate it: source identity controls loading and edit ownership.
 * A changed identity creates a new source; an actual unmount drops the ref entirely. */
export function useEditorDocumentSource<D>(create: () => EditorDocumentSource<D>, identity: readonly unknown[]): EditorDocumentSource<D> {
    const current = React.useRef<{identity: readonly unknown[]; source: EditorDocumentSource<D>} | null>(null);
    if (
        !current.current ||
        current.current.identity.length !== identity.length ||
        identity.some((value, index) => !Object.is(value, current.current!.identity[index]))
    )
        current.current = {identity: [...identity], source: create()};
    return current.current.source;
}

/** 本机文档库里的一件作品（武器、敌人、行为、Rundown 走的 document-store）接成编辑器的读写。 */
export function documentStoreSource<D>(store: DocumentStore<D>, key: string): EditorDocumentSource<D> {
    let cached: SaveState = {status: 'saved'};
    return {
        async load() {
            const value = await store.get(key, {resume: true});
            if (value == null) throw Error(t('documents.missing'));
            return value;
        },
        write(document) {
            store.edit(key, document);
        },
        save: () => store.flush(key),
        retry: () => store.retry(key),
        subscribe(listener) {
            return store.subscribe(entry => {
                if (!entry || entry.key === key) listener();
            });
        },
        saveState() {
            const entry = store.entry(key);
            const status: SaveStatus = entry?.status ?? 'saved',
                message = documentStatus(entry) || undefined;
            // 只有亲眼看到别的状态变成「已保存」才记时间：打开时读到的记录不算这次保存。
            const savedAt = status === 'saved' && cached.status !== 'saved' ? (entry?.updatedAt ?? Date.now()) : cached.savedAt;
            const setAside = entry?.setAside;
            if (cached.status !== status || cached.message !== message || cached.savedAt !== savedAt || cached.setAside !== setAside)
                cached = {status, message, savedAt, setAside};
            return cached;
        },
        discardSetAside: () => discardSetAsideDraft(store, key)
    };
}

/** 丢掉一件作品放到一边的草稿：和删除作品同一条路，先进回收区，随后「已移到回收区 · 撤销」。 */
export async function discardSetAsideDraft(store: Pick<DocumentStore<unknown>, 'entry' | 'discardSetAside' | 'restoreTrash'>, key: string): Promise<void> {
    const entry = store.entry(key),
        aside = entry?.setAside;
    if (!entry || !aside) return;
    await deleteWork({name: t('documents.setAsideTrashName', {name: aside.name || entry.name}), remove: () => store.discardSetAside(key), source: store});
}

export type DocumentLoad<D> = {state: 'loading'} | {state: 'failed'; reason: string; retry: () => void} | {state: 'ready'; document: D};

/** 读一件作品：加载中、失败（带原因与重试）、读好了。换了 source 就重新读。 */
export function useDocumentLoad<D>(source: EditorDocumentSource<D>): DocumentLoad<D> {
    const [attempt, setAttempt] = React.useState(0);
    const [result, setResult] = React.useState<DocumentLoad<D>>({state: 'loading'});
    const request = React.useRef<{
        source: EditorDocumentSource<D>;
        attempt: number;
        controller: AbortController;
        active: boolean;
        ready: boolean;
    } | null>(null);
    React.useEffect(() => {
        const previous = request.current;
        // Fast Refresh replays effects. A completed same-source load owns the live
        // editor and its write permission, so renew it without a loading transition.
        const current = previous?.source === source && previous.attempt === attempt && previous.ready && !previous.controller.signal.aborted ? previous : null;
        const release = (entry: NonNullable<typeof request.current>) => () => {
            entry.active = false;
            // React's cleanup/setup replay is synchronous. A true unmount leaves
            // this inactive; a same-source replay renews it before the microtask.
            // This matters for sources whose abort also releases edit ownership.
            queueMicrotask(() => {
                if (!entry.active) entry.controller.abort();
            });
        };
        if (current) {
            current.active = true;
            return release(current);
        }
        previous?.controller.abort();
        const next = {source, attempt, controller: new AbortController(), active: true, ready: false};
        request.current = next;
        setResult({state: 'loading'});
        // 读入的作品按第一笔提交处理：去掉旧存档里值为 undefined 的键并冻结，之后没改到的子树才能照常提交；
        // 各作品库读取时已拒收 NaN 之类存不下的值，漏过的也在这里落到「打不开」，不会让之后每一笔编辑都被拒。
        // 冻结分短任务做，取消也冻完：作品对象可能已被编辑器的状态拿着，不留下冻了一半的样子。
        source
            .load(next.controller.signal)
            .then(document => commitLoadedDocument(document))
            .then(
                document => {
                    if (!next.active || next.controller.signal.aborted) return;
                    next.ready = true;
                    setResult({state: 'ready', document});
                    // 先画后核的来源：核不过时重新打开一次，原因走上面「打不开」那一路写出来。
                    source.verdict?.(next.controller.signal).catch(() => {
                        if (next.active && !next.controller.signal.aborted) setAttempt(value => value + 1);
                    });
                },
                (error: unknown) => {
                    if (!next.active || next.controller.signal.aborted) return;
                    const reason = error instanceof Error && error.message ? error.message : t('editorShell.loadFailedUnknown');
                    setResult({state: 'failed', reason, retry: () => setAttempt(value => value + 1)});
                }
            );
        return release(next);
    }, [source, attempt]);
    return result;
}

/** 顶栏与状态栏读的保存状态。只在显示它的组件里读：每次编辑都要经过待保存、保存中、已保存，在外壳里读会让整个编辑器跟着重画三遍。 */
export function useSaveState(source: Pick<EditorDocumentSource<unknown>, 'subscribe' | 'saveState'>): SaveState {
    return React.useSyncExternalStore(source.subscribe, source.saveState, source.saveState);
}
