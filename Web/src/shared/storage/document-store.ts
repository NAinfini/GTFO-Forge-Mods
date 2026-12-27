import {openDraftJournal} from './document-journal.ts';
import {notifyWorkshopSaved} from '../lib/workshop-change.ts';
import {getLanguage, t} from '../i18n/i18n.ts';
import {createWorkerCalls} from '../../forge/lib/worker-call.ts';
import {isImmutableForgeJson, isRecord} from '../../forge/json.ts';
import {createListeners} from '../../forge/lib/listeners.ts';
import type {BehaviorName} from '../../forge/behavior-name.ts';
import {destinationText, saveStateText} from './storage-status.ts';
import {discardKept, keepInRecycleBin, openRecycleBin, type RecycleBin} from '../../forge/storage/recycle-bin.ts';
import {settled} from '../../forge/storage/transaction-settle.ts';
import {reportWorkCaptureFailure, workCaptures} from '../../forge/storage/work-captures.ts';
import type {MapRundown} from '../../forge/map/map-document.ts';
export type DocumentKind = 'weapon' | 'rundown' | 'enemy' | 'enemy-preset' | 'behavior';
interface LocalDocumentRow {
    id: string;
    name: string;
    updatedAt: number;
    [key: string]: unknown;
}
/** The device rows behind a store, exactly as kept and never read as documents. Before 1.0 an old format is neither
 *  read nor converted, but the player can always get rid of it: a work `read` refuses still goes to the recycle bin
 *  by id as these bytes, comes back from it unchanged (still unreadable) and is purged like any other row. */
export interface StoredRows {
    /** The stored row and the name to show for it in the recycle bin; undefined when this id has no row. */
    get(id: string): Promise<{row: unknown; name: string} | undefined>;
    /** Delete the row only while it is still exactly `row`; another tab's newer save is a conflict, not a delete. */
    remove(id: string, row: unknown): Promise<void>;
    /** Put back a row `get` returned, unchanged, under its own id, or a new one when that id is taken now. Returns the id. */
    restore(row: unknown): Promise<string>;
}
/** `put` receives the document and `json`, which is `JSON.stringify(data)` as this save already produced and checked it;
 *  a store that keeps text writes that string instead of serializing the document again. */
export interface LocalDocuments {
    list(): Promise<LocalDocumentRow[]>;
    get(id: string): Promise<unknown>;
    /** A document's stored bytes, unread (null when there is none). A store that has it lets a Rundown open from these bytes
     *  while its full read check runs off the page thread (`DocumentStore.verified`). */
    text?(id: string): Promise<string | null>;
    put(id: string, data: unknown, json: string): Promise<unknown>;
    remove(id: string): Promise<unknown>;
    close?(): void;
    /** Present on every device library a player deletes works from; without it a work `read` refuses cannot be deleted. */
    rows?: StoredRows;
    /** Opt-in saved-row CAS for recovery. A draft carries its own base across reloads; listing current rows cannot grant it a newer base. */
    /** Atomically admit a new document, including storage-owned number allocation, before exposing its saved state. */
    create?(id: string, data: unknown): Promise<{data: unknown; base: unknown}>;
    draftBase?: {
        read(id: string): Promise<{data: unknown; base: unknown}>;
        write(id: string, data: unknown, json: string, base: unknown): Promise<unknown>;
        matches(id: string, base: unknown): Promise<boolean>;
    };
}
export interface DocumentEntry {
    key: string;
    id: string;
    name: string;
    updatedAt: number;
    data: unknown;
    valid: boolean;
    seq: number;
    ack: number;
    status: 'saved' | 'pending' | 'saving' | 'invalid' | 'error';
    error?: Error;
    /** Why `read` rejected this draft. An author told only "fix the errors" has nowhere to look. */ invalid?: Error;
    draftSaved?: boolean;
    journalId?: string;
    /** A recovered draft this store could not open, kept on this device beside the last saved version that opened instead. */
    setAside?: SetAsideDraft;
}
/** 放到一边的草稿：原样留在本机，直到作者下载或丢掉它（丢掉也先进回收区）。 */
export interface SetAsideDraft {
    journalId: string;
    name: string;
    json: string;
    reason: string;
    /** 这份草稿自己的时间；恢复回来后仍按它和别的草稿比新旧。 */
    updatedAt: number;
    /** `unreadable`：这份草稿打不开，作品按上次保存的样子打开；`other`：同一件作品的另一份草稿（另一个标签页留下的），作品按较新的一份打开。 */
    cause: 'unreadable' | 'other' | 'stale';
    base?: unknown;
}
export interface DocumentListEntry extends LocalDocumentRow {
    key: string;
    source: string;
}
/** 回收区里的一行：删除时的名字与时间，`trashId` 是恢复/永久清除要传回来的那个身份。 */
export interface DocumentTrashRow {
    trashId: string;
    id: string;
    name: string;
    deletedAt: number;
}
export type DocumentVerification = 'passed' | 'checking' | {failed: string};
const checkedAlready = Promise.resolve();
/** Takes the editor's current look of a document as a small image, or null when it cannot right now. */
export type WorkCapture = () => Promise<Blob | null>;
export interface DocumentStore<T = unknown> {
    subscribe(listener: (entry?: DocumentEntry) => void): () => void;
    entry(key: string): DocumentEntry | undefined;
    list(): Promise<DocumentListEntry[]>;
    /** `resume`: the caller opens this document to edit it, so a draft left on this device resumes saving here. Every other read
     *  (work libraries, checks, another editor reading it) only reads: it never saves a draft it was not asked to write. */
    get(key: string, options?: {reload?: boolean; resume?: boolean}): Promise<T | null>;
    /** The full read check of the bytes this document was opened from. A Rundown opens before the check finishes (it runs off the
     *  page thread); this settles when it does and rejects with the reason it was refused. Other documents are checked before `get` returns. */
    verified(key: string): Promise<void>;
    /** Where that check stands now; the store's subscribers hear when it settles. */
    verification(key: string): DocumentVerification;
    create(data: T): Promise<string>;
    edit(key: string, authored: T): string;
    flush(key: string): Promise<void>;
    retry(key: string): Promise<void>;
    /** 丢掉放到一边的那份草稿（`DocumentEntry.setAside`）：和删除作品一样先进回收区，可撤销。返回回收区那一行的
     *  `trashId`，没有放到一边的草稿时是 `null`；回收区写不进去时抛 `RecycleBinUnavailableError`，草稿原样留着。 */
    discardSetAside(key: string): Promise<string | null>;
    /** 删除不是真删：数据先进回收区，`local` 里的记录才清掉。返回回收区那一行的 `trashId`，没有这份文档时是 `null`。
     *  回收区写不进去时抛 `RecycleBinUnavailableError`，删除取消，文档原样留着。 */
    remove(key: string): Promise<string | null>;
    /** 回收区列表，按最近删除在前。 */
    listTrash(): Promise<DocumentTrashRow[]>;
    /** 从回收区放回 `local`；原 id 被占用（同名新建过）就换一个新 id。返回放回后的文档 key。 */
    restoreTrash(trashId: string): Promise<string>;
    /** 永久清除回收区里的一行；这一步不可撤销，由调用方在界面上问第二遍确认。 */
    purgeTrash(trashId: string): Promise<void>;
    /** 编辑器登记（null 撤销）这份文档的截图方式：每次保存被本机确认后截一张预览图，与文档分开存（U-STORAGE-UI）。
     *  预览图不进文档、导出、内容 hash 或版本；删除文档时一起删。 */
    setCapture(key: string, capture: WorkCapture | null): void;
    close(): void;
}
/** The document id inside a store key (the `[null,id]` encoding below). */
export const documentKeyId = (key: string) => {
    try {
        const value: unknown = JSON.parse(key);
        return Array.isArray(value) && typeof value[1] === 'string' ? value[1] : key;
    } catch {
        return key;
    }
};
const prefix = 'gtfo-forge-document-draft:';
// The device-local document key is the persisted identity a rundown uses for its
// equipment references and the one editor links carry, so its encoding stays
// `JSON.stringify([null,id])` (shared/storage/equipment-heads.ts localDocumentKey).
const keyFor = (id: string) => JSON.stringify([null, id]);
const idFor = documentKeyId;
const clone = <T>(value: T): T => structuredClone(value);
/** A document in its stored shape and that shape's JSON, produced together once per save. */
interface Stored {
    data: unknown;
    json: string;
}
interface Prepared extends Stored {
    reason: Error | null;
}
interface StoredEntry extends DocumentEntry, Stored {
    base?: unknown;
    /** Rundown：哪一份字节过了（或正在过）完整读取核对。同一份字节再打开只展开、不再核；核对不过的字节照旧整份读取并报出原因。 */
    verdict?: {json: string; promise: Promise<void>; passed?: boolean; error?: Error};
    /** 最近一次 `edit` 交来、还没校验和序列化的样子；防抖到点、落盘、读取、列表、删除和关闭前先把它定下来。 */
    next?: {value: unknown};
}
/** 回收区里一份放到一边的草稿：不是作品的落盘形状，恢复时放回草稿记录，而不是写成作品。 */
const DRAFT_PAYLOAD = 'recoveryDraft';
/** 回收区里一行读不出来的作品：设备上那一行原样（`StoredRows.get`），恢复时原样放回，不读、不转换。 */
const STORED_ROW_PAYLOAD = 'unreadableStoredRow';
const trashedRow = (payload: unknown): {row: unknown} | null =>
    isRecord(payload) && Object.hasOwn(payload, STORED_ROW_PAYLOAD) ? {row: payload[STORED_ROW_PAYLOAD]} : null;
interface TrashedDraft {
    journalId: string;
    id: string;
    name: string;
    updatedAt: number;
    json: string;
    base?: unknown;
}
const trashedDraft = (payload: unknown): TrashedDraft | null => {
    const value = isRecord(payload) ? payload[DRAFT_PAYLOAD] : undefined;
    return isRecord(value) &&
        typeof value.journalId === 'string' &&
        typeof value.id === 'string' &&
        typeof value.name === 'string' &&
        typeof value.updatedAt === 'number' &&
        typeof value.json === 'string'
        ? {
              journalId: value.journalId,
              id: value.id,
              name: value.name,
              updatedAt: value.updatedAt,
              json: value.json,
              ...(Object.hasOwn(value, 'base') ? {base: value.base} : {})
          }
        : null;
};
const errorOf = (value: unknown): Error => (value instanceof Error ? value : new Error(String(value || t('authoringMessages.englisherrors.storageUnknown'))));
/** 恢复草稿没写进去的那些错误：草稿下一次写成功时清掉，与作品本身落盘失败区分开。 */
const draftFailures = new WeakSet<Error>();
const named = (value: unknown): string => (isRecord(value) && typeof value.name === 'string' ? value.name : '');
const rundownVerifier = createWorkerCalls<{json: string; language: string}, null>(
    () => new Worker(new URL('./rundown-verify-worker.ts', import.meta.url), {type: 'module'}),
    'Rundown save check'
);
async function loadRundownCodec() {
    const [{parseRundown, expandStoredRundown, stringifyRundownDocument}, {persistRundownDocument}, {verifyMapBehaviors}, {prepareCoordinateMigration}] =
        await Promise.all([
            import('../../forge/map/map-rundown.ts'),
            import('../../forge/map/map-room-references.ts'),
            import('../../forge/map/map-behaviors.ts'),
            import('../../forge/map/map-coordinate-migration.ts')
        ]);
    return {parseRundown, expandStoredRundown, stringifyRundownDocument, persistRundownDocument, verifyMapBehaviors, prepareCoordinateMigration};
}
const rundownShape = (value: unknown): value is MapRundown =>
    isRecord(value) && value.format === 'infini-gtfo-rundown' && typeof value.name === 'string' && Array.isArray(value.expeditions);
/** A full device store reports itself as QuotaExceededError, or as legacy code 22 / 1014; the
 *  store wrappers keep the original DOMException on the cause chain, so the whole chain is read. */
function deviceFull(error?: Error | null) {
    let cause: unknown = error;
    const seen = new Set<object>();
    while (isRecord(cause) && !seen.has(cause)) {
        seen.add(cause);
        if (cause.name === 'QuotaExceededError' || cause.code === 22 || cause.code === 1014) return true;
        cause = cause.cause;
    }
    return false;
}
export function documentStatus(entry?: DocumentEntry) {
    if (!entry || ['saved', 'pending', 'saving'].includes(entry.status)) return '';
    return entry.status === 'error'
        ? t(deviceFull(entry.error) ? 'documents.deviceFull' : entry.draftSaved ? 'documents.failedDraftKept' : 'documents.failed', {
              error: entry.error?.message || ''
          })
        : t('documents.invalid', {error: entry.invalid?.message || ''});
}
// One coordinator owns the debounce, recovery journal and in-flight sequence for
// each editor. Every document is written to this device's own store — an account
// never receives one — so a save only counts once that store accepted the bytes.
export async function openDocumentStore<T>(kind: DocumentKind, local: LocalDocuments, read: (data: unknown) => T): Promise<DocumentStore<T>> {
    const isRundown = kind === 'rundown';
    // 地图域的解析与行为核对只在打开 Rundown 时加载：首页和别的工坊读文档库，不该因此带上整个地图域。
    const rundownCodec = isRundown ? await loadRundownCodec() : null;
    // 一份文档每次保存只读一遍、只序列化一遍：`read` 校验作者手里展开的那份（落盘形状是房间引用加存档行写法的清单，读不出
    // 房间自己的事实），落盘形状由它派生，`json` 就是这份落盘形状的字节；脏检查、恢复草稿、落盘前校验与写入设备都用它。
    // Rundown 的落盘形状由 `read` 新产出的对象派生，不与编辑器共享，所以不再复制；别的文档由编辑器持有、可能被就地改，复制一次作快照，
    // 已冻结的（外壳每一笔提交都冻结）改不了，直接用。
    // 不能只回答「不行」：读不回来的原因就是作者唯一能拿来修的东西，原样带着走。
    const snapshot = (value: unknown) => (isImmutableForgeJson(value) ? value : clone(value));
    const prepare = (value: unknown): Prepared => {
        let data: unknown,
            reason: Error | null = null;
        try {
            const authored = read(value);
            data = rundownCodec && rundownShape(authored) ? rundownCodec.persistRundownDocument(authored) : snapshot(value);
        } catch (error) {
            reason = errorOf(error);
            data = snapshot(value);
        }
        return {data, json: (rundownCodec && rundownShape(data) ? rundownCodec.stringifyRundownDocument(data) : JSON.stringify(data)) ?? 'null', reason};
    };
    // 落盘前与读回时同一道检查。Rundown 按要写的那份字节重新解析，与下一次打开读到的完全一致，再核行为引用；
    // 返回这份文档读回来的样子（Rundown 是解析出的新对象，别的文档就是 `data`）。武器与敌人挂的行为由各自的 `read`
    // 核形状与宿主；行为还没做完（图不成立、版本号还没重算）照样能存，检查与导出拦它。
    const verifyStored = async ({data, json}: Stored): Promise<unknown> => {
        if (rundownCodec) {
            await rundownCodec.prepareCoordinateMigration(json);
            const parsed = rundownCodec.parseRundown(json);
            await rundownCodec.verifyMapBehaviors(parsed);
            return parsed;
        }
        return data;
    };
    // 写入前只要过或不过：Rundown 的同一道检查交给后台线程，页面线程不为每次保存卡几秒。没有后台线程的宿主（Node 测试）就地检查。
    const verifyBeforeWrite = async (stored: Stored): Promise<void> => {
        if (rundownCodec && typeof Worker === 'function') await rundownVerifier.call({json: stored.json, language: getLanguage()});
        else await verifyStored(stored);
    };
    // 交给调用方的是它自己的一份：Rundown 解析出来就是新的，别的文档复制一次，调用方怎么改都碰不到存储里的快照。
    // Rundown 的 `read` 就是解析器的读取（`validateRundown` / `parseRundown`）：解析出来的已经是读过的那份，不再对它自己的产物读一遍。
    // 这份字节已经过了完整读取核对（读回、落盘前或后台核过）：只展开，不再核一遍；没核过、还在核或核不过的整份读取，报出原因。
    const decode = async (stored: Stored & Pick<StoredEntry, 'verdict'>): Promise<T> => {
        if (rundownCodec && stored.verdict?.json === stored.json && stored.verdict.passed) {
            await rundownCodec.prepareCoordinateMigration(stored.json);
            return rundownCodec.expandStoredRundown(stored.json) as T;
        }
        const value = await verifyStored(stored);
        return isRundown ? (value as T) : read(clone(value));
    };
    /** 先画后核时展开存着的字节；展开不了返回 undefined，调用方改走整份读取。 */
    const expandedOrUndefined = (codec: NonNullable<typeof rundownCodec>, json: string): T | undefined => {
        try {
            return codec.expandStoredRundown(json) as T;
        } catch {
            return undefined;
        }
    };
    const passed = (json: string): StoredEntry['verdict'] => (rundownCodec ? {json, promise: Promise.resolve(), passed: true} : undefined);
    /** 刚由 `decode(stored)` 读回的文档的条目：Rundown 的落盘形状和字节就是解码的那一份（读回的样子再编一遍得到同一串字节），
     *  别的文档按读回的样子重新编一次。 */
    const decodedEntry = (key: string, id: string, decoded: T, stored: Stored, observation: {base?: unknown} = {}): StoredEntry =>
        isRundown
            ? {...entryFrom(key, id, decoded, {...stored, reason: null}, observation), verdict: passed(stored.json)}
            : entryFor(key, id, decoded, observation);
    /** 打开时不在页面线程核：存着的字节交给落盘前那道核对的后台线程，核不过时这件作品标成读不回来，原因随状态给作者。
     *  核不过的作品在这台设备上记一笔：下次打开它先整份读取核对（照旧拒收并写出原因），不再先画出来；整份读取过了就抹掉。 */
    function checkInBackground(entry: StoredEntry) {
        const json = entry.json,
            verdict: NonNullable<StoredEntry['verdict']> = {json, promise: rundownVerifier.call({json, language: getLanguage()}).then(() => {})};
        verdict.promise.then(
            () => {
                verdict.passed = true;
                emit(entry);
            },
            error => {
                markUnreadable(entry.id, true);
                verdict.error = errorOf(error);
                if (entries.get(entry.key) === entry && entry.json === json && !entry.next) {
                    entry.valid = false;
                    entry.invalid = verdict.error;
                    if (entry.status !== 'error' && entry.status !== 'saving') entry.status = 'invalid';
                }
                emit(entry);
            }
        );
        entry.verdict = verdict;
    }
    // 记号只决定下次走整份读取还是先画后核，不改任何结论；浏览器存储用不了时照常先画后核。
    const unreadableKey = (id: string) => 'forge-unreadable:' + id;
    const withDeviceStorage = <R>(use: (storage: Storage) => R, unavailable: R): R => {
        try {
            return use(localStorage);
        } catch {
            return unavailable;
        }
    };
    const markedUnreadable = (id: string) => withDeviceStorage(storage => storage.getItem(unreadableKey(id)) !== null, false);
    /** 记不下时返回 false：下次照常先画后核。 */
    const markUnreadable = (id: string, unreadable: boolean) =>
        withDeviceStorage(storage => {
            if (unreadable) storage.setItem(unreadableKey(id), '1');
            else storage.removeItem(unreadableKey(id));
            return true;
        }, false);
    /** 落盘形状的对象：后台核对着打开的 Rundown 条目只留字节，用到（删除进回收区、落盘）时才从字节读出。 */
    const storedData = (entry: Stored) => (entry.data === undefined ? JSON.parse(entry.json) : entry.data);
    /** A device record as this store would save it; a record `read` rejects cannot be opened or restored. */
    const readable = (data: unknown): Stored => {
        const prepared = prepare(data);
        if (prepared.reason) throw prepared.reason;
        return prepared;
    };
    const drafts = await openDraftJournal(kind);
    // 一份草稿只有一条保存通道。写它的文档库（任何标签页、任何一处功能）活着就握着它的锁，别的文档库（另一个编辑器、
    // 作品库读取）不接手、不替它保存；没人握着的是留下的草稿，第一个打开它来编辑（`resume`）并拿到锁的文档库接着存，
    // 只读的打开从不替草稿保存。草稿记录清掉后才放锁。
    const locks = globalThis.navigator?.locks,
        draftLock = (journalId: string) => 'gtfo-forge-draft:' + journalId,
        owned = new Map<string, Promise<boolean>>(),
        releases = new Map<string, () => void>();
    function claim(journalId: string): Promise<boolean> {
        const current = owned.get(journalId);
        if (current) return current;
        if (!locks) return Promise.resolve(true);
        const claimed: Promise<boolean> = new Promise(resolve => {
            locks
                .request(draftLock(journalId), {ifAvailable: true}, lock => {
                    resolve(!!lock);
                    // 拿到锁之前已经放手（草稿清掉、文档库关了）：立刻还回去。
                    if (!lock || owned.get(journalId) !== claimed) return;
                    return new Promise<void>(release => releases.set(journalId, release));
                })
                .catch(() => resolve(false));
        });
        owned.set(journalId, claimed);
        void claimed.then(held => {
            if (!held && owned.get(journalId) === claimed) owned.delete(journalId);
        });
        return claimed;
    }
    function unclaim(journalId: string) {
        owned.delete(journalId);
        releases.get(journalId)?.();
        releases.delete(journalId);
    }
    const heldElsewhere = new Set(locks ? ((await locks.query()).held ?? []).map(lock => lock.name) : []);
    let closed = false;
    function assertOpen() {
        if (closed) throw new DOMException('Document store is closed', 'AbortError');
    }
    // 回收区是独立的一个库，惰性打开：不删除就不用碰它；打不开时删除取消（keepInRecycleBin）。
    let binPromise: Promise<RecycleBin> | null = null;
    const bin = (): Promise<RecycleBin> => (binPromise ??= openRecycleBin());
    const entries = new Map<string, StoredEntry>(),
        timers = new Map<string, ReturnType<typeof setTimeout>>(),
        running = new Map<string, Promise<void>>(),
        listeners = createListeners<[entry?: DocumentEntry]>();
    const operations = new Map<string, {kind: 'reload' | 'remove'; promise: Promise<unknown>; resumeSave: boolean}>();
    /** 从草稿记录恢复、本次还没打开过的条目；只有它们打不开时才放到一边，本次会话里的编辑原样留在编辑器里。 */
    const unopened = new Set<string>();
    const emit = (entry?: DocumentEntry) => {
        if (!closed) listeners.emit(entry);
    };
    // 预览图是派生展示数据：截不到、存不进都不影响保存状态，只是卡片暂时显示旧图或所基于的模板图。
    const capturers = new Map<string, WorkCapture>(),
        capturing = new Map<string, Promise<void>>(),
        recapture = new Set<string>();
    // 保存后重截卡片图要读回整张画面：同一件作品两次至少隔 30 秒。第一次保存立刻截（卡片不会空着），
    // 窗口内再保存只记下一张待截，到点或页面隐藏时补截，截的是最后一次保存的样子。补截只在编辑器还开着这件作品
    // （它的截图函数还登记着）时做：离开编辑器、切到别的作品时画面可能已经换了，那张直接丢掉，下次保存再截。
    const CAPTURE_INTERVAL = 30_000;
    const capturedAt = new Map<string, number>(),
        deferred = new Map<string, {entry: DocumentEntry; timer: ReturnType<typeof setTimeout>}>();
    function captureSaved(entry: DocumentEntry) {
        const key = entry.key;
        if (!capturers.has(key)) return;
        const wait = (capturedAt.get(key) ?? -Infinity) + CAPTURE_INTERVAL - Date.now();
        if (wait > 0) {
            clearTimeout(deferred.get(key)?.timer);
            deferred.set(key, {entry, timer: setTimeout(() => flushCapture(key), wait)});
            return;
        }
        capturedAt.set(key, Date.now());
        startCapture(entry);
    }
    function flushCapture(key: string) {
        const pending = deferred.get(key);
        if (!pending) return;
        clearTimeout(pending.timer);
        deferred.delete(key);
        capturedAt.set(key, Date.now());
        startCapture(pending.entry);
    }
    function dropDeferred(key: string) {
        clearTimeout(deferred.get(key)?.timer);
        deferred.delete(key);
    }
    const flushCaptures = () => {
        if (document.visibilityState === 'hidden') for (const key of [...deferred.keys()]) flushCapture(key);
    };
    globalThis.document?.addEventListener('visibilitychange', flushCaptures);
    function startCapture(entry: DocumentEntry) {
        const key = entry.key;
        // 截图还在进行时又保存了一次：等这张截完再截一张，最后存下的是最后一次保存的样子。
        if (capturing.has(key)) {
            recapture.add(key);
            return;
        }
        const work = (async () => {
            do {
                recapture.delete(key);
                const capture = capturers.get(key);
                if (!capture) return;
                // 截不到图不影响保存：卡片暂时显示它所基于的模板，但失败本身不能悄悄吞掉，卡片上标出原因。
                try {
                    const image = await capture();
                    if (image && entries.has(key)) await workCaptures.put(kind, entry.id, image);
                } catch (error) {
                    reportWorkCaptureFailure(kind, entry.id, error);
                }
            } while (recapture.has(key));
        })();
        capturing.set(key, work);
        void work.finally(() => capturing.delete(key));
    }
    async function removeCapture(key: string, id: string) {
        capturers.delete(key);
        recapture.delete(key);
        dropDeferred(key);
        await capturing.get(key);
        try {
            await workCaptures.remove(kind, id);
        } catch (error) {
            reportWorkCaptureFailure(kind, id, error);
        }
    }
    const readLocal = async (id: string): Promise<{data: unknown; base?: unknown}> =>
        local.draftBase ? local.draftBase.read(id) : {data: await local.get(id)};
    function entryFor(key: string, id: string, data: unknown, observation: {base?: unknown} = {}): StoredEntry {
        return entryFrom(key, id, data, prepare(data), observation);
    }
    function entryFrom(key: string, id: string, data: unknown, {reason, ...prepared}: Prepared, observation: {base?: unknown}): StoredEntry {
        return {
            key,
            id,
            name: named(data),
            updatedAt: Date.now(),
            ...prepared,
            ...(Object.hasOwn(observation, 'base') ? {base: clone(observation.base)} : {}),
            valid: !reason,
            invalid: reason ?? undefined,
            seq: 0,
            ack: 0,
            status: 'saved'
        };
    }
    function journal(entry: StoredEntry) {
        entry.journalId ??= crypto.randomUUID();
        void claim(entry.journalId);
        // 草稿记录直接接上这次保存已经序列化好的文档字节，不把整份文档再 stringify 一遍。
        const head = JSON.stringify({
            version: 1,
            kind,
            entry: {
                id: entry.id,
                name: entry.name,
                updatedAt: entry.updatedAt,
                seq: entry.seq,
                ack: entry.ack,
                journalId: entry.journalId,
                draftSaved: entry.draftSaved,
                ...(Object.hasOwn(entry, 'base') ? {base: entry.base} : {})
            }
        });
        drafts.setItem(prefix + entry.journalId, head.slice(0, -2) + ',"data":' + entry.json + '}}');
    }
    function dropDraft(journalId: string) {
        drafts.removeItem(prefix + journalId);
        // 草稿记录真的删掉之后才放锁：之前放，另一个文档库会把这份已经存过的草稿当成留下的再存一遍。
        void settled(drafts.settled()).then(() => unclaim(journalId));
    }
    function clearJournal(entry: DocumentEntry) {
        if (entry.journalId) dropDraft(entry.journalId);
        entry.journalId = undefined;
    }
    /** 把最近一次 `edit` 交来的样子定下来：校验、序列化、记恢复草稿。连着按键只在这里做一次，不是每一笔都做。
     *  内容和上次定下来的一样（比如撤销回原样）就不算改动。 */
    function settle(entry: StoredEntry) {
        const next = entry.next;
        if (!next) return;
        entry.next = undefined;
        const {reason, data, json} = prepare(next.value);
        if (entry.json !== json) {
            entry.data = data;
            entry.json = json;
            entry.name = named(next.value);
            entry.updatedAt = Date.now(); // 草稿记录带着它，跨标签比较谁更新（`newer`）时才不会拿保存时的旧时间。
            entry.seq++;
            entry.valid = !reason;
            entry.invalid = reason ?? undefined;
            entry.draftSaved = false;
            try {
                journal(entry);
                const seq = entry.seq;
                drafts.settled().then(
                    () => {
                        if (entry.seq === seq) {
                            entry.draftSaved = true;
                            // 上一次是恢复草稿没写进去（不是作品落盘失败）：这次写进去了，错误随之消失，自动落盘接着跑。
                            if (entry.status === 'error' && entry.error && draftFailures.has(entry.error)) {
                                entry.error = undefined;
                                entry.status = !entry.valid ? 'invalid' : entry.seq === entry.ack ? 'saved' : 'pending';
                                schedule(entry);
                            }
                            emit(entry);
                        }
                    },
                    error => {
                        if (entry.seq === seq) {
                            entry.draftSaved = false;
                            entry.status = 'error';
                            entry.error = errorOf(error);
                            draftFailures.add(entry.error);
                            emit(entry);
                        }
                    }
                );
            } catch (error) {
                entry.status = 'error';
                entry.error = errorOf(error);
            }
        }
        if (entry.status !== 'error' && entry.status !== 'saving') entry.status = !entry.valid ? 'invalid' : entry.seq === entry.ack ? 'saved' : 'pending';
        emit(entry);
    }
    // 恢复草稿里的形状不一定是落盘形状：写它的那一刻这份文档可能还读不回来，存下的就是作者手里
    // 那份。回来时重新编一遍，否则一份读得回来的草稿会带着非落盘形状去落盘，每次都在校验那一步失败。
    function recoveredEntry(record: {
        journalId: string;
        id: string;
        name: string;
        updatedAt: number;
        seq: number;
        ack: number;
        draftSaved: boolean;
        data: unknown;
        base?: unknown;
    }): StoredEntry {
        const {reason, ...prepared} = prepare(record.data);
        return {
            key: keyFor(record.id),
            id: record.id,
            name: record.name,
            updatedAt: record.updatedAt,
            ...prepared,
            ...(Object.hasOwn(record, 'base') ? {base: clone(record.base)} : {}),
            valid: !reason,
            invalid: reason ?? undefined,
            seq: record.seq,
            ack: record.ack,
            status: reason ? 'invalid' : 'pending',
            journalId: record.journalId,
            draftSaved: record.draftSaved
        };
    }
    const otherDraft = (entry: StoredEntry): SetAsideDraft => ({
        journalId: entry.journalId!,
        name: entry.name,
        json: entry.json,
        reason: '',
        updatedAt: entry.updatedAt,
        cause: 'other',
        ...(Object.hasOwn(entry, 'base') ? {base: clone(entry.base)} : {})
    });
    const newer = (a: DocumentEntry, b: DocumentEntry) => (a.updatedAt !== b.updatedAt ? a.updatedAt > b.updatedAt : a.seq > b.seq);
    /** 接上一份草稿记录。一件作品永远只有一个条目、在作品库里只占一行：同一件作品的第二份草稿（另一个标签页
     *  留下的）不是第二件作品，它放到这件作品的一边，作者下载或丢掉之前一直留在本机。还没打开过的作品按
     *  较新的一份打开；已经打开着的作品不换掉编辑器里的那份。一边只放一份，再多的原样留在草稿记录里，
     *  前一份处理掉后下次打开再出现。 */
    function adopt(candidate: StoredEntry) {
        const key = candidate.key,
            current = entries.get(key);
        if (!current) {
            entries.set(key, candidate);
            unopened.add(key);
            return;
        }
        if (current.journalId === candidate.journalId || current.setAside?.journalId === candidate.journalId) return;
        if (unopened.has(key) && current.journalId && newer(candidate, current)) {
            candidate.setAside = current.setAside ?? otherDraft(current);
            entries.set(key, candidate);
            return;
        }
        if (!current.setAside) {
            current.setAside = otherDraft(candidate);
            emit(current);
        }
    }
    /** 页面关掉前（作者在离开提示里选了离开）把还没定下来的编辑记进恢复草稿。 */
    const settleAll = () => {
        for (const entry of entries.values()) settle(entry);
    };
    globalThis.addEventListener?.('pagehide', settleAll);
    function recover() {
        for (const storageKey of drafts.keys()) {
            if (!storageKey.startsWith(prefix)) continue;
            const source = drafts.getItem(storageKey);
            if (source === null) continue;
            // One unreadable draft must not stop the library opening: it stays in the journal as it is (nothing here deletes it) and the other drafts are recovered.
            let saved: unknown;
            try {
                saved = JSON.parse(source);
            } catch {
                continue;
            }
            if (!isRecord(saved) || saved.kind !== kind) continue;
            const e = saved.entry;
            if (saved.version !== 1 || !isRecord(e) || typeof e.id !== 'string' || typeof e.seq !== 'number' || typeof e.ack !== 'number' || !isRecord(e.data))
                continue;
            const journalId = typeof e.journalId === 'string' ? e.journalId : storageKey.slice(prefix.length);
            // 还有文档库握着它：那一处正在编辑、会自己存，这里按存着的那份打开这件作品。
            if (heldElsewhere.has(draftLock(journalId))) continue;
            adopt(
                recoveredEntry({
                    journalId,
                    id: e.id,
                    name: typeof e.name === 'string' ? e.name : named(e.data),
                    updatedAt: typeof e.updatedAt === 'number' ? e.updatedAt : 0,
                    seq: e.seq,
                    ack: e.ack,
                    draftSaved: e.draftSaved === true,
                    data: e.data,
                    ...(Object.hasOwn(e, 'base') ? {base: e.base} : {})
                })
            );
        }
    }
    recover();
    /** 放到一边的草稿进回收区（丢掉它、或连同作品一起删除时）；回收区写不进去就抛出，草稿原样留着。 */
    const trashSetAside = (entry: DocumentEntry, aside: SetAsideDraft) =>
        keepInRecycleBin(bin, {
            kind,
            workId: entry.id,
            name: t('documents.setAsideTrashName', {name: aside.name || entry.name}),
            payload: {
                [DRAFT_PAYLOAD]: {
                    journalId: aside.journalId,
                    id: entry.id,
                    name: aside.name,
                    updatedAt: aside.updatedAt,
                    json: aside.json,
                    ...(Object.hasOwn(aside, 'base') ? {base: aside.base} : {})
                } satisfies TrashedDraft
            }
        });
    async function flush(key: string) {
        const operation = operations.get(key);
        if (operation) {
            await settled(operation.promise); // 那次写入的失败已写入该作品的状态；这里只等它结束再重写
            return flush(key);
        }
        clearTimeout(timers.get(key));
        timers.delete(key);
        assertOpen();
        const entry = entries.get(key);
        if (entry) settle(entry);
        if (running.has(key)) return running.get(key);
        if (!entry || entry.seq === entry.ack || !entry.valid || entry.status === 'error') return;
        if (local.draftBase && unopened.has(key)) return; // Recovery must first validate its own base through get().
        const work = (async () => {
            while (entry.seq !== entry.ack && entry.valid && !closed) {
                try {
                    // 校验与写入的是同一份快照：等待期间再有编辑，只是让循环再写一轮。
                    entry.status = 'saving';
                    emit(entry);
                    const seq = entry.seq,
                        {data, json} = entry;
                    await drafts.settled();
                    await verifyBeforeWrite({data, json});
                    assertOpen();
                    if (local.draftBase) entry.base = clone(await local.draftBase.write(entry.id, data, json, entry.base));
                    else await local.put(entry.id, data, json);
                    entry.verdict = passed(json);
                    entry.ack = seq;
                    entry.updatedAt = Date.now();
                    // A newer edit can become invalid while this valid snapshot is being saved.
                    // Acknowledging the older revision must not hide that draft's validation error,
                    // and an edit made during the write is still waiting for its debounce: not saved yet.
                    entry.status = !entry.valid ? 'invalid' : entry.ack === entry.seq && !entry.next ? 'saved' : 'pending';
                    entry.error = undefined;
                    if (entry.ack === entry.seq) clearJournal(entry);
                    else journal(entry);
                    await drafts.settled();
                    emit(entry);
                    if (kind === 'weapon' && entry.status === 'saved') notifyWorkshopSaved();
                    if (entry.status === 'saved') captureSaved(entry);
                } catch (error) {
                    entry.status = 'error';
                    entry.error = errorOf(error);
                    entry.draftSaved = false;
                    try {
                        journal(entry);
                        await drafts.settled();
                        entry.draftSaved = true;
                    } catch {
                        /* 草稿也存不下：draftSaved 保持 false，随状态呈现 */
                    }
                    emit(entry);
                    return;
                }
            }
        })();
        running.set(key, work);
        try {
            await work;
        } finally {
            running.delete(key);
        }
    }
    function schedule(entry: StoredEntry) {
        if (closed) return;
        clearTimeout(timers.get(entry.key));
        timers.delete(entry.key);
        // 失败或存不进作品时不自动重试落盘，但还没定下来的编辑照样到点定下来、记进恢复草稿（flush 先 settle 再看状态）。
        if (!entry.next && (!entry.valid || entry.status === 'error')) return;
        const operation = operations.get(entry.key);
        if (operation) {
            operation.resumeSave = true;
            return;
        }
        timers.set(
            entry.key,
            setTimeout(() => void flush(entry.key), 500)
        );
    }
    // Reload and removal own the document until their IO finishes. A recovery read that was already
    // decoding cannot start a save behind them; explicit saves wait for the same operation boundary.
    function operate<R>(key: string, kind: 'reload' | 'remove', run: () => Promise<R>): Promise<R> {
        const previous = operations.get(key);
        if (previous?.kind === kind) return previous.promise as Promise<R>;
        const resumeSave = timers.has(key) || previous?.resumeSave === true;
        clearTimeout(timers.get(key));
        timers.delete(key);
        const operation: {kind: typeof kind; promise: Promise<R>; resumeSave: boolean} = {kind, promise: undefined!, resumeSave};
        operation.promise = Promise.resolve()
            .then(async () => {
                if (previous) await settled(previous.promise);
                await running.get(key);
                assertOpen();
                return run();
            })
            .finally(() => {
                if (operations.get(key) !== operation) return;
                operations.delete(key);
                const entry = entries.get(key);
                if (entry && (operation.resumeSave || !unopened.has(key)) && (entry.next || entry.seq !== entry.ack)) schedule(entry);
            });
        operations.set(key, operation);
        return operation.promise;
    }
    /** 删除一件 `read` 不收的作品：设备上那一行原样先进回收区，再按 id 删掉；回收区写不进去就抛出，不删。
     *  删除失败时撤回刚写的回收区行，不留下一份「已删除」的副本。`failure` 是读不出来的原因，没有 `rows` 的库只能报它。 */
    async function removeStoredRow(key: string, failure: unknown): Promise<string | null> {
        const rows = local.rows;
        if (!rows) throw failure;
        const id = idFor(key),
            stored = await rows.get(id);
        assertOpen();
        if (!stored) return null;
        const trashId = await keepInRecycleBin(bin, {kind, workId: id, name: stored.name, payload: {[STORED_ROW_PAYLOAD]: stored.row}});
        try {
            await rows.remove(id, stored.row);
        } catch (error) {
            await discardKept(await bin(), trashId);
            throw error;
        }
        await removeCapture(key, id);
        emit();
        if (kind === 'weapon') notifyWorkshopSaved();
        return trashId;
    }
    function assertCurrent(key: string, entry: StoredEntry | undefined, seq: number | undefined) {
        assertOpen();
        if (entries.get(key) !== entry || entry?.seq !== seq || entry?.next)
            throw new DOMException('The document changed while the operation was pending', 'AbortError');
    }
    const store: DocumentStore<T> = {
        subscribe: listeners.subscribe,
        entry: (key: string) => entries.get(key),
        async list() {
            assertOpen();
            const rows: DocumentListEntry[] = (await local.list()).map(row => ({...row, key: keyFor(row.id), source: destinationText('device')}));
            assertOpen();
            for (const entry of entries.values()) {
                settle(entry);
                if (entry.seq !== entry.ack) {
                    const at = rows.findIndex(row => row.key === entry.key),
                        row = {...entry, source: destinationText('device') + ' · ' + saveStateText('pending')};
                    if (at >= 0) rows[at] = row;
                    else rows.push(row);
                }
            }
            return rows;
        },
        async get(key: string, {reload = false, resume = false} = {}) {
            assertOpen();
            if (reload)
                return operate(key, 'reload', async () => {
                    const entry = entries.get(key);
                    if (entry) settle(entry);
                    const seq = entry?.seq,
                        id = entry?.id ?? idFor(key);
                    const observation = await readLocal(id),
                        data = observation.data;
                    assertCurrent(key, entry, seq);
                    if (!data) return null;
                    const stored = readable(data),
                        decoded = await decode(stored);
                    assertCurrent(key, entry, seq);
                    // Explicit reload chooses the saved version, but can discard only the draft it started from.
                    if (entry) clearJournal(entry);
                    const next = decodedEntry(key, id, decoded, stored, observation);
                    next.setAside = entry?.setAside;
                    entries.set(key, next);
                    unopened.delete(key);
                    return decoded;
                });
            // 后台核不过、还没改过的那份不再从条目打开：下面照旧整份读取，原因和以前打开时一样。
            if (entries.get(key)?.verdict?.error && !entries.get(key)!.next) entries.delete(key);
            const entry = entries.get(key);
            if (entry) settle(entry);
            const recovered = unopened.has(key);
            if (entry && recovered && !resume) {
                // 只读：留下的草稿不在这里接手、不改、不存。读得出来给草稿的样子，读不出来给存着的那份。
                // 草稿打不开就读存着的那份。
                const draft = await decode(entry).then(
                    decoded => ({decoded}),
                    () => undefined
                );
                if (draft) return draft.decoded;
                const saved = (await readLocal(entry.id)).data;
                assertOpen();
                if (!saved) throw entry.invalid ?? Error(t('documents.missing'));
                return decode(readable(saved));
            }
            if (entry && recovered && entry.journalId && !(await claim(entry.journalId))) {
                // 这份留下的草稿刚被别处打开来编辑，由那一处去存；这里按存着的那份打开。
                assertOpen();
                if (entries.get(key) === entry && unopened.delete(key)) entries.delete(key);
                return store.get(key, {resume});
            }
            if (entry && recovered && local.draftBase) {
                const recoverySeq = entry.seq,
                    current = Object.hasOwn(entry, 'base') && (await local.draftBase.matches(entry.id, entry.base));
                assertOpen();
                if (entries.get(key) !== entry || !unopened.has(key)) return store.get(key, {resume});
                if (entry.seq !== recoverySeq) throw new DOMException('The recovery draft changed while its base was being checked', 'AbortError');
                if (!current) {
                    clearTimeout(timers.get(key));
                    timers.delete(key);
                    const observation = await readLocal(entry.id),
                        saved = observation.data;
                    assertOpen();
                    if (entries.get(key) !== entry || !unopened.has(key)) return store.get(key, {resume});
                    // No base is not permission to create over a deleted work. Keep the original journal for download/recovery.
                    if (!saved) throw Error(t('documents.missing'));
                    const stored = readable(saved),
                        decoded = await decode(stored);
                    assertOpen();
                    if (entries.get(key) !== entry || !unopened.has(key)) return store.get(key, {resume});
                    assertCurrent(key, entry, recoverySeq);
                    const next = decodedEntry(key, entry.id, decoded, stored, observation);
                    next.setAside = {...otherDraft(entry), cause: 'stale'};
                    entries.set(key, next);
                    unopened.delete(key);
                    emit(next);
                    return decoded;
                }
            }
            if (entry && !reload && (entry.valid || !recovered)) {
                const decoded = await decode(entry);
                // A recovered draft is not saved yet. Resume the ordinary debounce only after it actually
                // opens; unopened/invalid drafts and failed writes must never start a background retry loop.
                if (recovered && entries.get(key) === entry && unopened.delete(key) && entry.seq !== entry.ack) schedule(entry);
                return decoded;
            }
            // 恢复出来的草稿 `read` 不收（还没做完、或存不进作品）：它不能当作品打开，但不能因此把整件作品锁死。
            // 打开上次真正存进本机的版本，草稿原样留在草稿记录里放到一边，原因带着，作者下载或丢掉之前一直在。
            if (entry && !reload) {
                try {
                    const decoded = await decode(entry);
                    unopened.delete(key);
                    return decoded;
                } catch {
                    /* 草稿打不开：原因留在草稿记录里，下面改开上次存下的版本 */
                }
                clearTimeout(timers.get(key));
                timers.delete(key);
                const observation = await readLocal(entry.id),
                    saved = observation.data;
                assertOpen();
                if (!saved) throw entry.invalid ?? Error(t('documents.missing'));
                const stored = readable(saved),
                    decoded = await decode(stored);
                const next = decodedEntry(key, entry.id, decoded, stored, observation);
                if (entry.journalId) {
                    journal(entry);
                    next.setAside = {...otherDraft(entry), reason: entry.invalid?.message ?? '', cause: 'unreadable'};
                }
                entries.set(key, next);
                unopened.delete(key);
                emit(next);
                return decoded;
            }
            const id = idFor(key);
            // 只有打开来编辑的那一处先画后核：作品库、检查与别的读取方照旧拿核过的那份或原因。
            if (resume && rundownCodec && local.text && typeof Worker === 'function' && !markedUnreadable(id)) {
                const json = await local.text(id);
                assertOpen();
                if (json === null) return null;
                await rundownCodec.prepareCoordinateMigration(json);
                assertOpen();
                // 展开不了：下面整份读取，报出原因。
                const decoded = expandedOrUndefined(rundownCodec, json);
                if (decoded !== undefined) {
                    if (entries.has(key)) return store.get(key, {resume});
                    const next = entryFrom(key, id, decoded, {data: undefined, json, reason: null}, {});
                    checkInBackground(next);
                    entries.set(key, next);
                    unopened.delete(key);
                    return decoded;
                }
            }
            const observation = await readLocal(id),
                data = observation.data;
            assertOpen();
            if (!data) return null;
            const stored = readable(data),
                decoded = await decode(stored);
            if (rundownCodec) markUnreadable(id, false);
            // 同一件作品并发打开时，先到的那次已经建好条目（可能已带着编辑）：不覆盖它，按已有条目打开。
            if (entries.has(key)) return store.get(key, {resume});
            const next = decodedEntry(key, id, decoded, stored, observation);
            entries.set(key, next);
            unopened.delete(key);
            return decoded;
        },
        verified: (key: string) => entries.get(key)?.verdict?.promise ?? checkedAlready,
        verification(key: string) {
            const verdict = entries.get(key)?.verdict;
            return !verdict || verdict.passed ? 'passed' : verdict.error ? {failed: verdict.error.message} : 'checking';
        },
        async create(data) {
            assertOpen();
            const id = crypto.randomUUID(),
                key = keyFor(id);
            if (local.create) {
                const saved = await local.create(id, clone(data)),
                    stored = readable(saved.data),
                    decoded = await decode(stored);
                assertOpen();
                const entry = decodedEntry(key, id, decoded, stored, {base: saved.base});
                entries.set(key, entry);
                emit(entry);
                notifyWorkshopSaved();
                return key;
            }
            entries.set(key, {
                key,
                id,
                name: '',
                updatedAt: Date.now(),
                data: null,
                json: '',
                ...(local.draftBase ? {base: null} : {}),
                valid: false,
                seq: 0,
                ack: 0,
                status: 'saved'
            });
            store.edit(key, data);
            return key;
        },
        // 每一笔编辑只记下新样子并标成待保存（离开拦截据此生效）；校验、序列化和恢复草稿放到防抖到点时做一次（`settle`）。
        edit(key: string, authored) {
            assertOpen();
            const entry = entries.get(key);
            if (!entry) throw Error(t('documents.missing'));
            entry.next = {value: authored};
            if (entry.status === 'saved' || entry.status === 'invalid') entry.status = 'pending';
            emit(entry);
            schedule(entry);
            return key;
        },
        flush,
        async discardSetAside(key: string) {
            assertOpen();
            const entry = entries.get(key),
                aside = entry?.setAside;
            if (!entry || !aside) return null;
            const trashId = await trashSetAside(entry, aside);
            dropDraft(aside.journalId);
            if (entry.setAside === aside) {
                entry.setAside = undefined;
                emit(entry);
            }
            return trashId;
        },
        async retry(key: string) {
            assertOpen();
            const e = entries.get(key);
            if (!e) return;
            settle(e);
            e.status = e.valid ? 'pending' : 'invalid';
            e.error = undefined;
            journal(e);
            await flush(key);
        },
        async remove(key: string) {
            assertOpen();
            return operate(key, 'remove', async () => {
                // 读不出来的作品（旧格式、损坏）照样能删：按 id 删设备上那一行，不经过 `read`。
                let e = entries.get(key);
                if (e) settle(e);
                else {
                    try {
                        await store.get(key);
                    } catch (error) {
                        return removeStoredRow(key, error);
                    }
                    e = entries.get(key);
                }
                if (!e) return null;
                const seq = e.seq;
                // 放到一边的草稿属于这件作品：一起进回收区（单独一行，可以单独恢复），不留下一份会让作品「复活」的草稿记录。
                const aside = e.setAside;
                // 作品没删成（另一个标签页改过、删除期间又有编辑）时撤回本次写进回收区的每一行，不留下一份「已删除」的副本。
                const kept: string[] = [];
                let trashId: string;
                try {
                    if (aside) kept.push(await trashSetAside(e, aside));
                    // 最新草稿读不出来时，设备上上次存下的那一版才是能打开的作品：它原样进回收区，草稿另放一行，恢复时各回各处，两样都不丢。
                    const lastSaved = e.valid ? undefined : await local.rows?.get(e.id);
                    if (lastSaved) {
                        kept.push(
                            await keepInRecycleBin(bin, {
                                kind,
                                workId: e.id,
                                name: t('documents.setAsideTrashName', {name: e.name}),
                                payload: {
                                    [DRAFT_PAYLOAD]: {
                                        journalId: e.journalId ?? crypto.randomUUID(),
                                        id: e.id,
                                        name: e.name,
                                        updatedAt: e.updatedAt,
                                        json: e.json,
                                        ...(Object.hasOwn(e, 'base') ? {base: e.base} : {})
                                    } satisfies TrashedDraft
                                }
                            })
                        );
                        trashId = await keepInRecycleBin(bin, {kind, workId: e.id, name: lastSaved.name, payload: {[STORED_ROW_PAYLOAD]: lastSaved.row}});
                    } else trashId = await keepInRecycleBin(bin, {kind, workId: e.id, name: e.name, payload: storedData(e)});
                    kept.push(trashId);
                    assertCurrent(key, e, seq);
                    await local.remove(e.id);
                } catch (error) {
                    if (kept.length) {
                        const opened = await bin();
                        for (const id of kept) await discardKept(opened, id);
                    }
                    throw error;
                }
                assertCurrent(key, e, seq);
                if (aside) dropDraft(aside.journalId);
                clearJournal(e);
                entries.delete(key);
                emit();
                if (kind === 'weapon') notifyWorkshopSaved();
                await removeCapture(key, e.id);
                return trashId;
            });
        },
        async listTrash() {
            assertOpen();
            const rows = await (await bin()).list(kind);
            const behaviorDisplayName = kind === 'behavior' ? (await import('../../forge/behavior-name.ts')).behaviorDisplayName : null;
            return rows.map(row => ({
                trashId: row.trashId,
                id: row.workId,
                name:
                    behaviorDisplayName && isRecord(row.payload) && row.payload.format === 'gtfo-forge-behavior' && typeof row.payload.name === 'string'
                        ? behaviorDisplayName(row.payload as unknown as BehaviorName)
                        : row.name,
                deletedAt: row.deletedAt
            }));
        },
        async restoreTrash(trashId: string) {
            assertOpen();
            const row = await (await bin()).get(trashId);
            if (!row || row.kind !== kind) throw Error(t('documents.missing'));
            // 放到一边的草稿放回草稿记录：作品还在就回到它的一边，作品不在了就作为它的草稿出现在作品库里。
            const draft = trashedDraft(row.payload);
            if (draft) {
                let data: unknown;
                try {
                    data = JSON.parse(draft.json);
                } catch {
                    throw Error(t('documents.corrupt'));
                }
                const restored = recoveredEntry({
                    journalId: draft.journalId,
                    id: draft.id,
                    name: draft.name,
                    updatedAt: draft.updatedAt,
                    seq: 1,
                    ack: 0,
                    draftSaved: true,
                    data,
                    ...(Object.hasOwn(draft, 'base') ? {base: draft.base} : {})
                });
                journal(restored);
                await drafts.settled();
                adopt(restored);
                await (await bin()).remove(trashId);
                emit(entries.get(restored.key));
                return restored.key;
            }
            // 读不出来的那一行原样放回：放回后仍然读不出来，仍然可以再删。
            const stored = trashedRow(row.payload);
            if (stored) {
                if (!local.rows) throw TypeError('This device library cannot restore a stored row');
                const id = await local.rows.restore(stored.row);
                await (await bin()).remove(trashId);
                emit();
                if (kind === 'weapon') notifyWorkshopSaved();
                return keyFor(id);
            }
            const rows = await local.list();
            const id = rows.some(candidate => candidate.id === row.workId) ? crypto.randomUUID() : row.workId;
            const {data, json} = readable(row.payload);
            await verifyStored({data, json});
            await local.put(id, data, json);
            await (await bin()).remove(trashId);
            emit();
            if (kind === 'weapon') notifyWorkshopSaved();
            return keyFor(id);
        },
        async purgeTrash(trashId: string) {
            assertOpen();
            const row = await (await bin()).get(trashId);
            if (row && row.kind !== kind) return;
            await (await bin()).remove(trashId);
        },
        setCapture(key: string, capture: WorkCapture | null) {
            if (capture) capturers.set(key, capture);
            else {
                dropDeferred(key); // 离开编辑器或切到别的作品：画面可能已经换了，没截的那张丢掉
                recapture.delete(key);
                capturers.delete(key);
            }
        },
        close() {
            if (closed) return;
            settleAll(); // 还没定下来的编辑先记进恢复草稿，下次打开能接上
            globalThis.removeEventListener?.('pagehide', settleAll);
            closed = true;
            globalThis.document?.removeEventListener('visibilitychange', flushCaptures);
            for (const pending of deferred.values()) clearTimeout(pending.timer);
            deferred.clear();
            capturers.clear();
            for (const timer of timers.values()) clearTimeout(timer);
            timers.clear();
            const release = () => {
                local.close?.();
                // 还没存进去的草稿留在草稿记录里，记录写完才放锁，下次打开这件作品的文档库接着存。
                void settled(drafts.close()).then(() => {
                    for (const journalId of [...owned.keys()]) unclaim(journalId);
                });
                if (binPromise)
                    void binPromise.then(
                        opened => opened.close(),
                        () => {}
                    );
            };
            const pending = [...running.values(), ...[...operations.values()].map(operation => operation.promise)];
            if (pending.length) void Promise.allSettled(pending).then(release);
            else release();
        }
    };
    return store;
}

// flush deliberately records failures on the entry instead of throwing. Navigation
// must inspect the acknowledged state, not equate a resolved promise with a save.
export async function flushAndAssertDocumentSaved(store: Pick<DocumentStore<unknown>, 'flush' | 'entry'>, key: string): Promise<void> {
    await store.flush(key);
    const entry = store.entry(key);
    if (!entry || !entry.valid || entry.status !== 'saved' || entry.seq !== entry.ack) {
        throw entry?.error || Error(t('documents.navigationBlocked'));
    }
}
