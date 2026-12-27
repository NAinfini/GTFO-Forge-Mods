/** Pure derived facts (validation results, behavior inspections, compiled plans) may be reused
 * when their complete input content is unchanged. The memo is inert until a host installs a store;
 * the store owns hashing, code identity and invalidation, so a stale result can never be returned.
 * A result is always the JSON round trip of the computed value, so a first and a repeated run
 * hand callers identical data. */
export interface DerivedMemoStore {
    /** `parts` is the JSON text of the per-call input; `shared` are large inputs reused by many calls (an object or a
     * long string, digested once per value instead of once per call). */
    read(namespace: string, parts: string, shared: readonly (object | string)[]): string | undefined;
    write(namespace: string, parts: string, shared: readonly (object | string)[], payload: string): void;
}

let store: DerivedMemoStore | undefined;
export const configureDerivedMemo = (next: DerivedMemoStore | undefined): void => {
    store = next;
};

/** The text that identifies one call, or undefined when the input has no content identity (the caller's own checks refuse it). */
function identityText(parts: () => unknown): string | undefined {
    try {
        const value = parts();
        return typeof value === 'string' ? value : JSON.stringify(value);
    } catch {
        return undefined;
    }
}

export function derivedMemo<T>(namespace: string, shared: readonly (object | string)[], parts: () => unknown, compute: () => T): T {
    if (!store) return compute();
    const text = identityText(parts);
    if (text === undefined) return compute();
    const hit = store.read(namespace, text, shared);
    if (hit !== undefined) return JSON.parse(hit) as T;
    const payload = JSON.stringify(compute());
    store.write(namespace, text, shared, payload);
    return JSON.parse(payload) as T;
}

/** A check that returns nothing and throws when its input is refused. Success is the fact worth keeping: a
 *  refusal is never stored, so a refused input is checked (and refused) again every time. */
export function derivedProof(namespace: string, shared: readonly (object | string)[], parts: () => unknown, check: () => void): void {
    derivedMemo(namespace, shared, parts, () => {
        check();
        return true;
    });
}

/** The same proof for a check that awaits. */
export async function derivedProofAsync(
    namespace: string,
    shared: readonly (object | string)[],
    parts: () => unknown,
    check: () => Promise<void>
): Promise<void> {
    await derivedMemoAsync(namespace, shared, parts, async () => {
        await check();
        return true;
    });
}

/** The same memo for a computation that awaits (a whole load-and-verify step rather than one pure function). */
export async function derivedMemoAsync<T>(
    namespace: string,
    shared: readonly (object | string)[],
    parts: () => unknown,
    compute: () => Promise<T>
): Promise<T> {
    if (!store) return compute();
    const text = identityText(parts);
    if (text === undefined) return compute();
    const hit = store.read(namespace, text, shared);
    if (hit !== undefined) return JSON.parse(hit) as T;
    const payload = JSON.stringify(await compute());
    store.write(namespace, text, shared, payload);
    return JSON.parse(payload) as T;
}
