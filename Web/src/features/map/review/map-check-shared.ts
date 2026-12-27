import {freezeForgeJson, isImmutableForgeJson} from '../../../forge/json.ts';

/** A map check request carries the whole Rundown, and copying it to the worker on every edit costs the page a structured
 *  clone of every level. Frozen snapshot branches (`freezeForgeJson`: committed levels, their rooms and fields, the room
 *  archive) never change, so each travels in full once per worker; after that it travels as its number and the worker
 *  uses the copy it holds. Only the top `depth` levels are looked at; anything deeper rides inside its branch.
 *  The page reports the numbers of branches it has let go (collected), and the worker drops them with the next request. */
const tag = '__forgeShared',
    depth = 6;
type Shared = {[tag]: number; value?: unknown};

export class SharedSender {
    private ids = new WeakMap<object, number>();
    private next = 0;
    private released: number[] = [];
    private registry = new FinalizationRegistry<number>(id => {
        this.released.push(id);
    });
    pack(value: unknown, level = 0): unknown {
        if (value === null || typeof value !== 'object' || level >= depth) return value;
        const known = this.ids.get(value);
        if (known !== undefined) return {[tag]: known} satisfies Shared;
        const copy = Array.isArray(value)
            ? value.map(item => this.pack(item, level + 1))
            : Object.fromEntries(Object.entries(value).map(([key, item]) => [key, this.pack(item, level + 1)]));
        if (isImmutableForgeJson(value)) {
            const id = ++this.next;
            this.ids.set(value, id);
            this.registry.register(value, id);
            return {[tag]: id, value: copy} satisfies Shared;
        }
        // An authored record that happens to use the marker key travels as a literal, never as a reference.
        return Object.hasOwn(value, tag) ? ({[tag]: 0, value: copy} satisfies Shared) : copy;
    }
    /** A value the page treats as a snapshot, the way the editor compares libraries by identity (react-query data, a library rebuilt rather than edited):
     *  it travels whole the first time and as its number after that, without being walked or required to be frozen. */
    share(value: unknown): unknown {
        if (value === null || typeof value !== 'object') return value;
        const known = this.ids.get(value);
        if (known !== undefined) return {[tag]: known, whole: 1};
        const id = ++this.next;
        this.ids.set(value, id);
        this.registry.register(value, id);
        return {[tag]: id, whole: 1, value};
    }
    /** Numbers of branches this page no longer holds. */
    takeReleased(): number[] {
        return this.released.splice(0);
    }
}

export class SharedReceiver {
    private held = new Map<number, unknown>();
    release(ids: unknown): void {
        if (Array.isArray(ids)) for (const id of ids) this.held.delete(id);
    }
    unpack(value: unknown, level = 0): unknown {
        if (value === null || typeof value !== 'object' || level >= depth) return value;
        if (!Object.hasOwn(value, tag)) return this.children(value, level);
        if (Object.hasOwn(value, 'whole')) {
            const {[tag]: id, value: whole} = value as Shared;
            if (Object.hasOwn(value, 'value')) {
                this.held.set(id, whole);
                return whole;
            }
            if (!this.held.has(id)) throw Error('Map check data the page shared earlier is missing');
            return this.held.get(id);
        }
        const {[tag]: id, value: inner} = value as Shared;
        if (!Object.hasOwn(value, 'value')) {
            if (!this.held.has(id)) throw Error('Map check data the page shared earlier is missing');
            return this.held.get(id);
        }
        const result = this.children(inner as object, level);
        if (id !== 0) this.held.set(id, freezeForgeJson(result));
        return result;
    }
    private children(value: object, level: number): unknown {
        if (Array.isArray(value)) {
            for (let index = 0; index < value.length; index++) value[index] = this.unpack(value[index], level + 1);
            return value;
        }
        const record = value as Record<string, unknown>;
        for (const key of Object.keys(record)) record[key] = this.unpack(record[key], level + 1);
        return record;
    }
}
