import {openDatabase, transactionDone} from '../../forge/storage/database.ts';
import {isRecord} from '../../forge/json.ts';
import {splitAgainst} from './text-parts.ts';
import {settled} from '../../forge/storage/transaction-settle.ts';

// IndexedDB keeps recovery drafts within the same capacity class as map projects. A draft is a head row under its key
// (how many parts it has) plus its text in parts under `[key, index]`, so an edit rewrites only the parts that changed;
// a draft an earlier version saved as one string is still read, and is written in parts the next time it changes.
const partRange = (key: string, from = 0) => IDBKeyRange.bound([key, from], [key, Infinity]);
/** Every draft's text starts with its record kind (`document-store` journals `{version:1,kind,...}`), so a coordinator can pick its own drafts from the first part alone. */
const draftKind = /^\{"version":1,"kind":"([^"\\]*)"/;
const kindOf = (text: unknown) => (typeof text === 'string' ? draftKind.exec(text)?.[1] : undefined);
/** `kind` opens only the drafts of that record kind (the rest stay untouched in the store and are never read in full); without it every draft is read. */
export async function openDraftJournal(kind?: string) {
    const db = await openDatabase('gtfo-forge-recovery', 1, {
        upgrade: database => {
            if (!database.objectStoreNames.contains('drafts')) database.createObjectStore('drafts');
        }
    });
    const cache = new Map<string, string>(),
        written = new Map<string, string[]>(),
        /** The token of the head row this tab last wrote or read for a draft: another tab's write changes it, and then this tab's idea of the stored parts is stale. */
        tokens = new Map<string, string>();
    const loading = db.transaction('drafts'),
        {store} = loading,
        heads = IDBKeyRange.upperBound([], true);
    const [keys, values] = await Promise.all([store.getAllKeys(heads), store.getAll(heads)]);
    const loaded = await Promise.all(
        keys.map(async (key, index): Promise<[string, string[]] | undefined> => {
            const value = values[index];
            if (typeof key !== 'string') return undefined;
            if (typeof value === 'string') return kind === undefined || kindOf(value) === kind ? [key, [value]] : undefined;
            if (!isRecord(value) || (kind !== undefined && kindOf(await store.get([key, 0])) !== kind)) return undefined;
            // A draft whose parts are not all there joins to text that does not parse, which reads as the corrupt draft it is.
            const range = partRange(key),
                [partKeys, partValues] = await Promise.all([store.getAllKeys(range), store.getAll(range)]),
                texts: string[] = [];
            partKeys.forEach((part, at) => {
                texts[Number((part as [string, number])[1])] = partValues[at];
            });
            written.set(key, texts);
            if (typeof value.token === 'string') tokens.set(key, value.token);
            return [key, texts];
        })
    );
    await transactionDone(loading, 'Recovery storage');
    for (const row of loaded) if (row) cache.set(row[0], row[1].join(''));
    // Writes made in a burst of edits are one transaction that keeps the latest text of each draft.
    const latest = new Map<string, string | null>();
    let queued = false,
        pending = Promise.resolve();
    function write(key: string, value: string | null) {
        latest.set(key, value);
        if (queued) return;
        queued = true;
        pending = settled(pending).then(async () => {
            queued = false;
            const batch = [...latest];
            latest.clear();
            const tx = db.transaction('drafts', 'readwrite'),
                done = transactionDone(tx, 'Recovery storage'),
                requests: Promise<unknown>[] = [],
                next = new Map<string, string[] | null>(),
                nextTokens = new Map<string, string>();
            try {
                for (const [draft, text] of batch) {
                    if (text === null) {
                        requests.push(tx.store.delete(draft), tx.store.delete(partRange(draft)));
                        next.set(draft, null);
                        continue;
                    }
                    // Only parts this tab knows to be stored are skipped: if another tab has written the draft since, every part is written.
                    const stored: unknown = await tx.store.get(draft),
                        storedToken = isRecord(stored) && typeof stored.token === 'string' ? stored.token : undefined,
                        before = storedToken !== undefined && tokens.get(draft) === storedToken ? written.get(draft) : undefined,
                        token = crypto.randomUUID(),
                        parts = splitAgainst(text, before);
                    parts.forEach((part, index) => {
                        if (before?.[index] !== part) requests.push(tx.store.put(part, [draft, index]));
                    });
                    if (!before || before.length > parts.length) requests.push(tx.store.delete(partRange(draft, parts.length)));
                    requests.push(tx.store.put({parts: parts.length, token}, draft));
                    next.set(draft, parts);
                    nextTokens.set(draft, token);
                }
                await Promise.all(requests);
            } finally {
                await done;
            }
            for (const [draft, parts] of next)
                if (parts) {
                    written.set(draft, parts);
                    tokens.set(draft, nextTokens.get(draft)!);
                } else {
                    written.delete(draft);
                    tokens.delete(draft);
                }
        });
    }
    return {
        keys: () => cache.keys(),
        getItem: (key: string) => cache.get(key) ?? null,
        setItem(key: string, value: string) {
            cache.set(key, value);
            write(key, value);
        },
        removeItem(key: string) {
            cache.delete(key);
            write(key, null);
        },
        settled: () => pending,
        close: () => pending.finally(() => db.close())
    };
}
