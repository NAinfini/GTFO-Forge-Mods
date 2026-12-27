/** 地图编辑器的字段草稿：文本与数字在失焦或回车时提交一次命令，输入中的值只是草稿，登记在这里。保存（Ctrl+S、离开页面）先提交全部有效草稿，
 *  任何一个无效就点名它并拒绝保存；Esc 或 discardAll() 把草稿丢回已提交值，不写工程。它不含 DOM，控件在 map-fields.tsx。 */
import {createListeners} from '../../../forge/lib/listeners.ts';
import {errorMessage} from '../../../forge/json.ts';

export type MapDraft = {dirty: () => boolean; invalid: () => boolean; commit: () => boolean; focus: () => void; discard: () => void};
/** Only actual owner notifications establish departure. Unsubscribe before retiring: release may emit again. */
export function watchMapDraftScope(
    source: {isCurrent: () => boolean; subscribe: (check: () => void) => () => void; signal: AbortSignal},
    retire: () => void
): () => void {
    let stopped = false;
    const stop = () => {
        if (stopped) return;
        stopped = true;
        off();
        source.signal.removeEventListener('abort', check);
    };
    const check = () => {
        if (!stopped && (source.signal.aborted || !source.isCurrent())) {
            stop();
            retire();
        }
    };
    const off = source.subscribe(check);
    source.signal.addEventListener('abort', check);
    check();
    return stop;
}
export class MapDrafts {
    private drafts = new Map<symbol | string, MapDraft>();
    private listeners = createListeners();
    private version = 0;
    register(id: symbol, draft: MapDraft): () => void {
        this.drafts.set(id, draft);
        return () => {
            this.drafts.delete(id);
            this.touch();
        };
    }
    /** A composite field may outlive its inspector page. Its existing owner keeps one transient draft,
     * including across component/module remounts; this never writes to the document or local storage. */
    retain<T extends MapDraft>(key: string, create: () => T): T {
        const previous = this.drafts.get(key);
        if (previous) return previous as T;
        const draft = create();
        this.drafts.set(key, draft);
        return draft;
    }
    release(key: string, draft: MapDraft): void {
        if (this.drafts.get(key) === draft) {
            this.drafts.delete(key);
            this.touch();
        }
    }
    /** 草稿变了（输入、提交、卸载）：保存状态徽标读的是这个版本号。 */
    touch(): void {
        this.version++;
        this.listeners.emit();
    }
    subscribe = this.listeners.subscribe;
    snapshot = (): number => this.version;
    dirty(): boolean {
        return [...this.drafts.values()].some(draft => draft.dirty());
    }
    invalid(): boolean {
        return [...this.drafts.values()].some(draft => draft.dirty() && draft.invalid());
    }
    /** 先查无效再提交：一个无效草稿让整次保存失败，已提交的不会只提交一半。 */
    commitAll(): {ok: true} | {ok: false; reason: 'invalid' | 'refused'} {
        const pending = [...this.drafts.values()].filter(draft => draft.dirty());
        const invalid = pending.find(draft => draft.invalid());
        if (invalid) {
            invalid.focus();
            return {ok: false, reason: 'invalid'};
        }
        for (const draft of pending) if (!draft.commit()) return {ok: false, reason: 'refused'};
        this.touch();
        return {ok: true};
    }
    /** 放弃本次局部输入，回到已提交值并刷新保存徽标。 */
    discardAll(): void {
        let discarded = false;
        for (const draft of this.drafts.values())
            if (draft.dirty()) {
                draft.discard();
                discarded = true;
            }
        if (discarded) this.touch();
    }
}

export interface RetainedMapDraftInput<T> {
    source: string;
    apply: (value: T) => unknown;
    isCurrent: (value: T) => boolean;
    changedError: string;
    refusedError: string;
    focus?: () => void;
}

/** A composite form keeps its value in the existing draft owner, so hiding its panel cannot drop a failed edit. */
export class RetainedMapDraft<T> implements MapDraft {
    private pending: {value: T; source: string} | null = null;
    private listeners = createListeners();
    error = '';
    constructor(
        private owner: MapDrafts,
        private key: string,
        private input: RetainedMapDraftInput<T>
    ) {}
    update(input: RetainedMapDraftInput<T>): void {
        this.input = input;
    }
    read(fallback: T): T {
        return this.pending?.value ?? fallback;
    }
    dirty = (): boolean => this.pending !== null;
    invalid = (): boolean => this.pending !== null && this.pending.source !== this.input.source;
    private releaseIfClean(): void {
        if (!this.pending && !this.listeners.size) this.owner.release(this.key, this);
    }
    private changed(): void {
        this.owner.touch();
        this.listeners.emit();
        this.releaseIfClean();
    }
    focus = (): void => {
        if (this.invalid()) this.error = this.input.changedError;
        this.input.focus?.();
        this.changed();
    };
    discard = (): void => {
        this.pending = null;
        this.error = '';
        this.changed();
    };
    commit = (): boolean => {
        const pending = this.pending;
        if (!pending) return true;
        if (this.invalid()) {
            this.error = this.input.changedError;
            this.focus();
            return false;
        }
        try {
            if (this.input.apply(pending.value) === false) {
                this.error = this.input.refusedError;
                this.changed();
                return false;
            }
            this.pending = null;
            this.error = '';
            this.changed();
            return true;
        } catch (error) {
            this.error = errorMessage(error);
            this.changed();
            return false;
        }
    };
    stage = (value: T): void => {
        if (this.input.isCurrent(value)) this.pending = null;
        else this.pending = {value, source: this.pending?.source ?? this.input.source};
        this.error = '';
        this.changed();
    };
    subscribe = (listener: () => void): (() => void) => {
        this.owner.retain(this.key, () => this);
        const off = this.listeners.subscribe(listener);
        return () => {
            off();
            this.releaseIfClean();
        };
    };
}
