// 本地地图工坊里作品库底下的表（FORGE-FRAMEWORK §3.7「作品存储」）。房间、行为、敌人与各记录库的库代码只有一份：浏览器里它们读写
// IndexedDB 的几张表，工坊里同一份代码改读写这里，每一行（或同一件作品的几行）是数据目录里以作品名命名的一个作品文件，经
// window.forgeHost.works 读写。这里只实现作品库用到的那部分 IndexedDB：事务、get/getAll/getAllKeys/getKey/count/put/add/delete
// 与按键区间读。事务是乐观的：读到的文件记下哈希，提交时连同写入一起比较，文件在别处改过就整笔不写（DOCUMENT_CONFLICT）；同一个
// 线程里的事务在上一个读写事务落定后才开始。
import type {IDBPDatabase} from 'idb';
import type {WorkChange, WorkFiles} from '../desktop-host.ts';
import {base64ToBytes, bytesToBase64} from '../../forge/base64.ts';
import {isRecord} from '../../forge/json.ts';
import {workConflict} from '../../forge/storage/database.ts';

/** A table whose rows are work files of `kind`. */
export interface DesktopStore {
    kind: string;
    keyPath?: string;
    /** Every store of one kind with `group` keeps the rows of one key in one file (a room's head, draft head and draft). */
    group?: boolean;
    /** The name the work's file takes; a group takes the first of its stores, in layout order, that names it. */
    name?: (value: unknown) => string | undefined;
    /** A removed file goes to the system Recycle Bin (a work) or is deleted (an internal row nobody opens). */
    trash: boolean;
}
/** A table computed from the files of other stores: key `[store, id]`, value `{bytes, updatedAt}` of the file (the record
 *  libraries' catalog). Writes to it are dropped: it follows its rows by construction. */
export interface DesktopCatalog {
    catalogOf: readonly string[];
}
export type DesktopLayout = Readonly<Record<string, DesktopStore | DesktopCatalog>>;

type Key = string | number | Date | ArrayBufferView | ArrayBuffer | Key[];
/** A file's document: one row, or the rows of one key in a group. */
type FileDocument = {key: Key; value: unknown} | {key: Key; stores: Record<string, unknown>};
interface FileState {
    /** null: no file (or it is removed in this transaction). */
    document: FileDocument | null;
}

const BYTES = '$forgeBytes';
export const encodeDocument = (document: unknown) =>
    JSON.stringify(document, function (this: Record<string, unknown>, key: string, value: unknown) {
        const raw = this[key];
        if (raw instanceof Uint8Array) return {[BYTES]: bytesToBase64(raw)};
        if (raw instanceof ArrayBuffer) return {[BYTES]: bytesToBase64(new Uint8Array(raw))};
        if (ArrayBuffer.isView(raw) || raw instanceof Blob || raw instanceof Map || raw instanceof Set)
            throw TypeError('A work file cannot hold ' + Object.prototype.toString.call(raw));
        return value;
    });
export const decodeDocument = (text: string): unknown =>
    JSON.parse(text, (_key, value: unknown) =>
        isRecord(value) && typeof value[BYTES] === 'string' && Object.keys(value).length === 1 ? base64ToBytes(value[BYTES]) : value
    );
const fileId = (key: Key) => (typeof key === 'string' ? key : 'json:' + JSON.stringify(key));
const fileKey = (kind: string, id: string) => kind + '\n' + id;
const inQuery = (key: Key, query: unknown) =>
    query === undefined || query === null ? true : query instanceof IDBKeyRange ? query.includes(key) : indexedDB.cmp(key, query) === 0;
const isCatalog = (store: DesktopStore | DesktopCatalog): store is DesktopCatalog => 'catalogOf' in store;

// Per database name, shared by every connection of this thread: every transaction starts once the last read-write one has settled.
const lastWrites = new Map<string, Promise<void>>();
const reported = new Set<string>();

/** An IndexedDB-shaped database over work files, for the work libraries' own code. */
export function openDesktopDatabase(works: WorkFiles, name: string, layout: DesktopLayout, log: (detail: string) => void): IDBPDatabase {
    let closed = false;
    const report = (detail: string) => {
        if (reported.has(detail)) return;
        reported.add(detail);
        log(detail);
    };

    class Transaction {
        readonly done: Promise<void>;
        error: DOMException | null = null;
        readonly objectStoreNames: string[];
        readonly db = database;
        readonly #ready: Promise<void>;
        #resolve!: () => void;
        #reject!: (error: unknown) => void;
        #state: 'active' | 'committing' | 'finished' = 'active';
        #pending = 0;
        #tick = 0;
        readonly #files = new Map<string, FileState>();
        /** The hash of every file this transaction read (null: there was none): compared again when it commits. */
        readonly #reads = new Map<string, string | null>();
        readonly #loaded = new Set<string>();
        readonly #dirty = new Set<string>();
        constructor(
            names: string[],
            readonly mode: IDBTransactionMode
        ) {
            if (closed) throw new DOMException('The database connection is closing.', 'InvalidStateError');
            for (const store of names) if (!layout[store]) throw new DOMException('No object store named ' + store, 'NotFoundError');
            this.objectStoreNames = names;
            this.done = new Promise<void>((resolve, reject) => {
                this.#resolve = resolve;
                this.#reject = reject;
            });
            this.done.catch(() => {});
            this.#ready = lastWrites.get(name) ?? Promise.resolve();
            if (mode === 'readwrite')
                lastWrites.set(
                    name,
                    this.done.then(
                        () => {},
                        () => {}
                    )
                );
            this.#schedule();
        }
        get store() {
            if (this.objectStoreNames.length !== 1) throw new DOMException('The transaction spans several stores.', 'InvalidStateError');
            return this.objectStore(this.objectStoreNames[0]!);
        }
        objectStore(store: string) {
            if (!this.objectStoreNames.includes(store)) throw new DOMException('No object store named ' + store + ' in this transaction', 'NotFoundError');
            return new StoreView(this, store);
        }
        abort() {
            if (this.#state === 'finished') throw new DOMException('The transaction has finished.', 'InvalidStateError');
            this.#finish(new DOMException('The transaction was aborted.', 'AbortError'));
        }
        /** One request: it keeps the transaction open while it runs; a failed request aborts the transaction, as in IndexedDB. */
        request<T>(job: () => Promise<T>): Promise<T> {
            if (this.#state !== 'active') return Promise.reject(new DOMException('The transaction has finished.', 'TransactionInactiveError'));
            this.#pending++;
            this.#tick++;
            return (async () => {
                try {
                    await this.#ready;
                    return await job();
                } catch (error) {
                    if (this.#state === 'active') this.#finish(error);
                    throw error;
                } finally {
                    this.#pending--;
                    this.#schedule();
                }
            })();
        }
        /** IndexedDB commits once no request is left and the caller issued none before the event loop came round. */
        #schedule() {
            const tick = this.#tick;
            setTimeout(() => {
                if (this.#state === 'active' && this.#pending === 0 && this.#tick === tick) void this.#commit();
            }, 0);
        }
        #finish(error?: unknown) {
            if (this.#state === 'finished') return;
            this.#state = 'finished';
            if (error === undefined) this.#resolve();
            else {
                this.error = error instanceof DOMException && error.name !== 'AbortError' ? error : null;
                this.#reject(error);
            }
        }
        async #commit() {
            this.#state = 'committing';
            try {
                const changes: WorkChange[] = [];
                for (const key of this.#dirty) {
                    const [kind, id] = key.split('\n') as [string, string];
                    const document = this.#files.get(key)!.document,
                        base = this.#reads.has(key) ? this.#reads.get(key) : undefined;
                    if (document)
                        changes.push({
                            kind,
                            id,
                            ...(base === undefined ? {} : {base}),
                            name: nameOf(kind, document) ?? id,
                            card: {},
                            text: encodeDocument(document)
                        });
                    else if (base !== null) changes.push({kind, id, ...(base === undefined ? {} : {base}), remove: true, trash: trashOf(kind)});
                }
                if (this.mode === 'readwrite' && changes.length) {
                    const reads = [...this.#reads].flatMap(([key, hash]) => {
                        if (this.#dirty.has(key)) return [];
                        const [kind, id] = key.split('\n') as [string, string];
                        return [{kind, id, hash}];
                    });
                    const result = await works.commit({changes, reads});
                    if (!result.ok) {
                        report(`${name}: a commit met a file changed elsewhere (${result.detail}); nothing was written`);
                        return this.#finish(workConflict());
                    }
                }
                this.#finish();
            } catch (error) {
                this.#finish(error);
            }
        }
        #parse(kind: string, id: string, found: {text?: string; error?: string} | null): FileState {
            if (!found) return {document: null};
            if (found.text === undefined) {
                report(`${name}: ${kind} file ${id} is not a readable work file and is left out (${found.error ?? 'no document'})`);
                return {document: null};
            }
            try {
                const document = decodeDocument(found.text);
                if (isRecord(document) && 'key' in document && ('value' in document || isRecord(document.stores))) return {document: document as FileDocument};
            } catch {
                /* reported below */
            }
            report(`${name}: ${kind} file ${id} does not hold a table row and is left out`);
            return {document: null};
        }
        async file(kind: string, id: string): Promise<FileState> {
            const key = fileKey(kind, id);
            let state = this.#files.get(key);
            if (state) return state;
            const found = await works.read(kind, id);
            // Another request of this transaction may have loaded it meanwhile; the first one stays.
            state = this.#files.get(key);
            if (state) return state;
            state = this.#parse(kind, id, found);
            this.#files.set(key, state);
            this.#reads.set(key, found?.hash ?? null);
            return state;
        }
        async all(kind: string): Promise<FileState[]> {
            if (!this.#loaded.has(kind)) {
                const rows = await works.readAll(kind);
                if (!this.#loaded.has(kind)) {
                    this.#loaded.add(kind);
                    for (const row of rows) {
                        // A file the workshop could not read is listed under its file name: it is not a row of any key.
                        if (row.error !== undefined) {
                            this.#parse(kind, row.id, row);
                            continue;
                        }
                        const key = fileKey(kind, row.id);
                        if (this.#files.has(key)) continue;
                        this.#files.set(key, this.#parse(kind, row.id, row));
                        this.#reads.set(key, row.hash);
                    }
                }
            }
            const prefix = kind + '\n';
            return [...this.#files].filter(([key]) => key.startsWith(prefix)).map(([, state]) => state);
        }
        /** Sets (or with undefined removes) one row; a group file keeps its other rows. */
        async set(store: string, spec: DesktopStore, key: Key, value: unknown): Promise<void> {
            const id = fileId(key),
                state = await this.file(spec.kind, id);
            if (spec.group) {
                const stores = {...(state.document && 'stores' in state.document ? state.document.stores : {})};
                if (value === undefined) delete stores[store];
                else stores[store] = value;
                state.document = Object.keys(stores).length ? {key, stores} : null;
            } else state.document = value === undefined ? null : {key, value};
            this.#dirty.add(fileKey(spec.kind, id));
        }
    }

    /** The row of `store` in a file, if it holds one. */
    const rowOf = (store: string, spec: DesktopStore, state: FileState): {key: Key; value: unknown} | undefined => {
        const document = state.document;
        if (!document) return;
        if (spec.group) return 'stores' in document && Object.hasOwn(document.stores, store) ? {key: document.key, value: document.stores[store]} : undefined;
        return 'value' in document ? {key: document.key, value: document.value} : undefined;
    };
    const nameOf = (kind: string, document: FileDocument) => {
        for (const [store, spec] of Object.entries(layout)) {
            if (isCatalog(spec) || spec.kind !== kind) continue;
            const value = 'stores' in document ? document.stores[store] : document.value;
            const named = value === undefined ? undefined : spec.name?.(value);
            if (named?.trim()) return named;
        }
        return typeof document.key === 'string' ? document.key : undefined;
    };
    const trashOf = (kind: string) => Object.values(layout).some(spec => !isCatalog(spec) && spec.kind === kind && spec.trash);

    class StoreView {
        constructor(
            readonly transaction: Transaction,
            readonly name: string
        ) {}
        get keyPath() {
            const spec = layout[this.name]!;
            return isCatalog(spec) ? null : (spec.keyPath ?? null);
        }
        async #rows(query?: unknown): Promise<{key: Key; value: unknown}[]> {
            const spec = layout[this.name]!;
            let rows: {key: Key; value: unknown}[];
            if (isCatalog(spec))
                rows = (
                    await Promise.all(
                        spec.catalogOf.map(async store => {
                            const source = layout[store] as DesktopStore;
                            return (await works.list(source.kind)).flatMap(row =>
                                row.error ? [] : [{key: [store, row.id] as Key, value: {bytes: row.bytes, updatedAt: row.updatedAt}}]
                            );
                        })
                    )
                ).flat();
            else rows = (await this.transaction.all(spec.kind)).flatMap(state => rowOf(this.name, spec, state) ?? []);
            return rows.filter(row => inQuery(row.key, query)).sort((a, b) => indexedDB.cmp(a.key, b.key));
        }
        #keyOf(value: unknown, key?: unknown): Key {
            const spec = layout[this.name]!,
                path = isCatalog(spec) ? undefined : spec.keyPath;
            const found = path ? (isRecord(value) ? value[path] : undefined) : key;
            if (found === undefined || found === null || (typeof found !== 'string' && typeof found !== 'number' && !Array.isArray(found)))
                throw new DOMException('The row has no valid key.', 'DataError');
            return found as Key;
        }
        /** The row of one key (read from its own file), or the first row of a key range. */
        async #one(query: unknown): Promise<{key: Key; value: unknown} | undefined> {
            const spec = layout[this.name]!;
            if (isCatalog(spec) || query instanceof IDBKeyRange) return (await this.#rows(query))[0];
            return rowOf(this.name, spec, await this.transaction.file(spec.kind, fileId(query as Key)));
        }
        get(query: unknown) {
            return this.transaction.request(async () => structuredClone((await this.#one(query))?.value));
        }
        getAll(query?: unknown, count?: number) {
            return this.transaction.request(async () => (await this.#rows(query)).slice(0, count || undefined).map(row => structuredClone(row.value)));
        }
        getAllKeys(query?: unknown, count?: number) {
            return this.transaction.request(async () => (await this.#rows(query)).slice(0, count || undefined).map(row => structuredClone(row.key)));
        }
        getKey(query: unknown) {
            return this.transaction.request(async () => (await this.#one(query))?.key);
        }
        count(query?: unknown) {
            return this.transaction.request(async () => (await this.#rows(query)).length);
        }
        #write(value: unknown, key: unknown, create: boolean) {
            if (this.transaction.mode !== 'readwrite') return Promise.reject(new DOMException('The transaction is read-only.', 'ReadOnlyError'));
            return this.transaction.request(async () => {
                const spec = layout[this.name]!,
                    stored = this.#keyOf(value, key);
                if (isCatalog(spec)) return stored;
                if (create && (await this.#one(stored)) !== undefined) throw new DOMException('A row with this key already exists.', 'ConstraintError');
                await this.transaction.set(this.name, spec, stored, structuredClone(value));
                return stored;
            });
        }
        put(value: unknown, key?: unknown) {
            return this.#write(value, key, false);
        }
        add(value: unknown, key?: unknown) {
            return this.#write(value, key, true);
        }
        delete(query: unknown) {
            if (this.transaction.mode !== 'readwrite') return Promise.reject(new DOMException('The transaction is read-only.', 'ReadOnlyError'));
            return this.transaction.request(async () => {
                const spec = layout[this.name]!;
                if (isCatalog(spec)) return;
                const keys = query instanceof IDBKeyRange ? (await this.#rows(query)).map(row => row.key) : [query as Key];
                for (const key of keys) await this.transaction.set(this.name, spec, key, undefined);
            });
        }
        openCursor(): never {
            throw new DOMException('Work files have no cursors.', 'NotSupportedError');
        }
    }

    const once =
        (mode: IDBTransactionMode, run: (store: StoreView) => Promise<unknown>) =>
        async (store: string): Promise<unknown> => {
            const transaction = new Transaction([store], mode),
                result = await run(transaction.store);
            await transaction.done;
            return result;
        };
    const database = {
        name,
        version: 1,
        objectStoreNames: Object.assign(Object.keys(layout), {contains: (store: string) => Object.hasOwn(layout, store)}),
        transaction: (stores: string | string[], mode: IDBTransactionMode = 'readonly') =>
            new Transaction(typeof stores === 'string' ? [stores] : [...stores], mode),
        get: (store: string, query: unknown) => once('readonly', view => view.get(query))(store),
        getAll: (store: string, query?: unknown, count?: number) => once('readonly', view => view.getAll(query, count))(store),
        getAllKeys: (store: string, query?: unknown, count?: number) => once('readonly', view => view.getAllKeys(query, count))(store),
        getKey: (store: string, query: unknown) => once('readonly', view => view.getKey(query))(store),
        count: (store: string, query?: unknown) => once('readonly', view => view.count(query))(store),
        put: (store: string, value: unknown, key?: unknown) => once('readwrite', view => view.put(value, key))(store),
        add: (store: string, value: unknown, key?: unknown) => once('readwrite', view => view.add(value, key))(store),
        delete: (store: string, query: unknown) => once('readwrite', view => view.delete(query))(store),
        close() {
            closed = true;
        },
        addEventListener() {},
        removeEventListener() {}
    };
    return database as unknown as IDBPDatabase;
}
