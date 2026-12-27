import type {MapProject} from '../../forge/map/map-types.ts';
import type {MapRundown} from '../../forge/map/map-document.ts';
import {settled} from '../../forge/storage/transaction-settle.ts';
import {isImmutableForgeJson} from '../../forge/json.ts';

/** These four fields never feed the resource-read native projection or its wave enumeration.
 * Full project/export validation still reads them; this cache must never hold validation results. */
const unrelated = new Set(['behaviors', 'mounts', 'diagram', 'balance']);
export interface WaveResourceInputs {
    level: string;
    language: string;
    context: object;
    fields: readonly (readonly [string, unknown])[];
}
/** Callers supply immutable committed snapshots. Keep every other field, including future inputs,
 * names, native authoring, room geometry, host metadata and the attached room-library closure. */
export function waveResourceInputs(
    level: string,
    project: MapProject,
    library: MapRundown['roomLibrary'],
    language: string,
    context: object
): WaveResourceInputs {
    const fields: [string, unknown][] = Object.entries(project).filter(([key]) => !unrelated.has(key));
    fields.push(['$roomLibrary', library]);
    fields.sort(([a], [b]) => a.localeCompare(b));
    return {level, language, context, fields};
}
type ComparedValues = WeakMap<object, WeakSet<object>>;
/** Compare exact native-read input shapes without constructing a second full document as text.
 * As with the old encoding, key order, hidden properties, holes, -0, non-finite numbers and
 * undefined stay distinct; symbols, accessors, cycles and non-plain objects cannot match.
 * Successful pairs live for this synchronous read only, so mutable input objects never retain
 * a stale content encoding across edits, reopened documents or rejected/aborted loads. */
function sameValue(left: unknown, right: unknown, compared: ComparedValues): boolean {
    if (Object.is(left, right)) return true;
    const leftAncestors = new Set<object>(),
        rightAncestors = new Set<object>();
    const equal = (a: unknown, b: unknown): boolean => {
        if (a === null || b === null) return a === b;
        if (typeof a !== typeof b) return false;
        if (typeof a !== 'object') return ['undefined', 'string', 'number', 'boolean'].includes(typeof a) && Object.is(a, b);
        const rightObject = b as object;
        if (leftAncestors.has(a) || rightAncestors.has(rightObject)) return false;
        if (compared.get(a)?.has(rightObject)) return true;
        const array = Array.isArray(a),
            rightArray = Array.isArray(b);
        if (array !== rightArray) return false;
        const prototype = Object.getPrototypeOf(a),
            rightPrototype = Object.getPrototypeOf(b);
        if (!array && ((prototype !== Object.prototype && prototype !== null) || prototype !== rightPrototype)) return false;
        if (Object.getOwnPropertySymbols(a).length || Object.getOwnPropertySymbols(b).length) return false;
        const keys = Object.getOwnPropertyNames(a),
            rightKeys = Object.getOwnPropertyNames(b);
        if (keys.length !== rightKeys.length || keys.some((key, index) => key !== rightKeys[index])) return false;
        leftAncestors.add(a);
        rightAncestors.add(rightObject);
        for (const key of keys) {
            const entry = Object.getOwnPropertyDescriptor(a, key),
                rightEntry = a === b ? entry : Object.getOwnPropertyDescriptor(b, key);
            if (!entry || !rightEntry || !('value' in entry) || !('value' in rightEntry) || !equal(entry.value, rightEntry.value)) {
                leftAncestors.delete(a);
                rightAncestors.delete(rightObject);
                return false;
            }
        }
        leftAncestors.delete(a);
        rightAncestors.delete(rightObject);
        let matches = compared.get(a);
        if (!matches) compared.set(a, (matches = new WeakSet()));
        matches.add(rightObject);
        return true;
    };
    return equal(left, right);
}
/** Deeply frozen inputs already proven equal. Neither side can change, so the proof outlives one read: the shared room archive
 *  of a reopened document is walked once, not once per level. */
const frozenEqual: ComparedValues = new WeakMap();
function sameField(left: unknown, right: unknown, compared: ComparedValues): boolean {
    const objects = !!left && !!right && typeof left === 'object' && typeof right === 'object';
    if (objects && frozenEqual.get(left)?.has(right)) return true;
    if (!sameValue(left, right, compared)) return false;
    if (objects && left !== right && isImmutableForgeJson(left) && isImmutableForgeJson(right)) {
        let matches = frozenEqual.get(left);
        if (!matches) frozenEqual.set(left, (matches = new WeakSet()));
        matches.add(right);
    }
    return true;
}
function compareWaveResourceInputs(left: WaveResourceInputs, right: WaveResourceInputs, compared: ComparedValues): boolean {
    return (
        left.level === right.level &&
        left.language === right.language &&
        left.context === right.context &&
        left.fields.length === right.fields.length &&
        left.fields.every(([key, value], index) => key === right.fields[index][0] && sameField(value, right.fields[index][1], compared))
    );
}
const aborted = () => new DOMException('Resource request superseded', 'AbortError');
export interface WaveResourceReadOptions {
    signal?: AbortSignal;
    current?: () => boolean;
}
function active({signal, current}: WaveResourceReadOptions): void {
    signal?.throwIfAborted();
    if (current && !current()) throw aborted();
}
/** Abort only this waiter, including while the shared native context is still downloading. */
export function awaitWaveResourceRead<T>(promise: Promise<T>, options: WaveResourceReadOptions = {}): Promise<T> {
    try {
        active(options);
    } catch (error) {
        void settled(promise); // 同一个错误随即由 reject 返回给调用方
        return Promise.reject(error);
    }
    return new Promise<T>((resolve, reject) => {
        const cancel = () => {
            cleanup();
            reject(options.signal?.reason ?? aborted());
        };
        const cleanup = () => options.signal?.removeEventListener('abort', cancel);
        options.signal?.addEventListener('abort', cancel, {once: true});
        promise.then(
            value => {
                cleanup();
                try {
                    active(options);
                    resolve(value);
                } catch (error) {
                    reject(error);
                }
            },
            error => {
                cleanup();
                reject(error);
            }
        );
    });
}
/** Cancellation belongs to a consumer, not to the shared immutable read. Closing an old view cannot
 * cancel a picker/new view using the same flight. A canceled/stale caller never receives a result
 * to publish; a completed fact can still serve another caller or undo. Rejections are never cached. */
export function createWaveResourceCache<T>(maxEntries = 32) {
    if (!Number.isSafeInteger(maxEntries) || maxEntries < 1) throw new RangeError('Invalid wave resource cache size');
    const entries: {inputs: WaveResourceInputs; promise: Promise<T>; settled: boolean}[] = [];
    const trim = () => {
        for (let index = 0; entries.length > maxEntries && index < entries.length; ) {
            if (entries[index].settled) entries.splice(index, 1);
            else index++;
        }
    };
    return {
        read(inputs: WaveResourceInputs, load: () => Promise<T>, options: WaveResourceReadOptions = {}): Promise<T> {
            try {
                active(options);
            } catch (error) {
                return Promise.reject(error);
            }
            let index = entries.length - 1;
            const compared: ComparedValues = new WeakMap();
            while (index >= 0 && !compareWaveResourceInputs(entries[index].inputs, inputs, compared)) index--;
            let entry = index < 0 ? undefined : entries.splice(index, 1)[0];
            if (!entry) {
                const created = {inputs, promise: Promise.resolve().then(load), settled: false};
                created.promise = created.promise.then(
                    value => {
                        created.settled = true;
                        trim();
                        return value;
                    },
                    error => {
                        const at = entries.indexOf(created);
                        if (at >= 0) entries.splice(at, 1);
                        throw error;
                    }
                );
                entry = created;
            }
            entries.push(entry);
            trim();
            const promise = entry.promise;
            return awaitWaveResourceRead(promise, options);
        }
    };
}

/** Standalone pickers may read concurrently. Order only their shared name publication, never
 * their right to receive a result. A canceled/failed newer request does not advance publication. */
export function createWaveResourcePublicationOrder() {
    let requested = 0,
        published = 0;
    return () => {
        const ticket = ++requested;
        return () => {
            if (ticket < published) return false;
            published = ticket;
            return true;
        };
    };
}

/** Only the small outward-facing fact rows are shared, never a project or editable native view. */
export function freezeWaveResourceFacts<T extends {entries: readonly object[]; waves: readonly object[]}>(facts: T): T {
    for (const row of facts.entries) Object.freeze(row);
    for (const row of facts.waves) Object.freeze(row);
    Object.freeze(facts.entries);
    Object.freeze(facts.waves);
    return Object.freeze(facts);
}
