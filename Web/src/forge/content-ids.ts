// Site-issued DataBlock numbers (合同 §4.5 Q2)。网站在作者第一次需要某个稳定 ID 时登记它的数字并写进包里，
// 之后同一个稳定 ID 永远拿到同一个数字；模组只读包里的 `ids`，不再从名字推算。每个原生块类型一个号池，
// 号池、保留段、起点窗口和 16 位表的名单都在词表 `Docs/forge-contract/wire/wire.json` 的 `contentIds`。
import {
    contentPersistentIdRange,
    localContentIdRange16,
    localContentIdRangeWide,
    reservedContentPersistentIdRange,
    seedWindow16,
    seedWindowWide,
    uint16ContentPersistentIdRange,
    uint16DataBlockTypes
} from './generated/wire.ts';
import type {DataResourceLoader} from './lib/data-resource.ts';

export const usesUInt16 = (type: string) => uint16DataBlockTypes.includes(type);
type Range = {readonly first: number; readonly last: number};
const within = (number: number, range: Range) => number >= range.first && number <= range.last;
const localRange = (type: string): Range => (usesUInt16(type) ? localContentIdRange16 : localContentIdRangeWide);
/** The table's local band (I-PACK): an export with no site-issued number takes its numbers there; the site never issues them,
 *  and the game refuses both whole packs when two installed packs collide on one of them. */
export const isLocalContentId = (type: string, number: number) => within(number, localRange(type));
/** A number in neither local band is a site number whatever its table: the wide pool starts above the 16-bit local band. */
export const isSiteContentId = (number: number) => !within(number, localContentIdRange16) && !within(number, localContentIdRangeWide);
/** `issued`: the site's numbers (the pool without the reserved and local bands); `local`: this machine's local band. */
export type ContentIdBand = 'issued' | 'local';
export function contentIdInRange(type: string, number: number): boolean {
    if (!Number.isInteger(number)) return false;
    if (usesUInt16(type)) return number >= uint16ContentPersistentIdRange.first && number <= uint16ContentPersistentIdRange.last;
    return (
        number >= contentPersistentIdRange.first &&
        number <= contentPersistentIdRange.last &&
        !(number >= reservedContentPersistentIdRange.first && number <= reservedContentPersistentIdRange.last)
    );
}
/** `type` is '' for a generic entry (behavior, room) that has no native table. A stable id owns exactly one type. */
export interface ContentIdRow {
    id: string;
    type: string;
}
export interface IssuedContentId extends ContentIdRow {
    number: number;
}

/** FNV-1a 32 位跑在稳定 ID 的 UTF-8 字节上：分配器的起点，也是编辑器里「作者态编号」的来源（只在网站里用，
 *  打包时改成站点发的号）；包里的号是否归这个 ID 由登记表说了算。 */
export function seedContentId(id: string, type: string): number {
    let hash = 0x811c9dc5;
    for (const byte of new TextEncoder().encode(id)) hash = Math.imul(hash ^ byte, 0x01000193) >>> 0;
    return usesUInt16(type)
        ? seedWindow16.first + (hash & (seedWindow16.last - seedWindow16.first))
        : seedWindowWide.first + (hash & (seedWindowWide.last - seedWindowWide.first));
}
/** First free number at or after the seed, wrapping inside the band and stepping over the numbers it excludes. The `issued`
 *  band is the table's pool without the reserved band and the local band; the `local` band starts from the same hash folded
 *  into it. `taken` answers for numbers already issued in this table and for the table's vanilla blocks. The server, the
 *  local issuer and the test issuer share this. */
export function allocateContentId(id: string, type: string, taken: (number: number) => boolean, band: ContentIdBand = 'issued'): number {
    const local = band === 'local',
        range = local ? localRange(type) : usesUInt16(type) ? uint16ContentPersistentIdRange : contentPersistentIdRange,
        span = range.last - range.first + 1,
        excluded: Range[] = local ? [] : usesUInt16(type) ? [localRange(type)] : [reservedContentPersistentIdRange, localRange(type)];
    const seed = seedContentId(id, type);
    const start = local ? seed % span : seed - range.first;
    for (let step = 0; step < span; step++) {
        const number = range.first + ((start + step) % span);
        const skip = excluded.find(row => within(number, row));
        if (skip) {
            step += skip.last - number;
            continue;
        }
        if (!taken(number)) return number;
    }
    throw Error('content-id-exhausted: ' + (type || 'content'));
}

/** Vanilla block numbers of one native table: the issuer skips them. */
export type VanillaContentIds = (type: string) => ReadonlySet<number>;
const gameDataDir = 'data/maps/game/';
/** Vanilla block numbers per native table, read once from the served game data (the site and the local issuer both read
 *  them). A table the catalog does not list (the gear tables) has vanilla numbers below the pools only. A missing or
 *  damaged catalog rejects. */
export async function loadVanillaContentIds(loader: DataResourceLoader): Promise<VanillaContentIds> {
    const catalog = (await loader.load(gameDataDir + 'catalog.json')) as {files: Record<string, {file: string}>};
    const names = Object.entries(catalog.files).map(([type, {file}]) => [type, gameDataDir + file.split(/[\\/]/).pop()!] as const);
    await loader.preload(names.map(([, name]) => name));
    const tables = new Map(
        names.map(([type, name]) => [type, new Set((loader.get(name) as {Blocks: {persistentID: number}[]}).Blocks.map(row => row.persistentID))])
    );
    const none: ReadonlySet<number> = new Set();
    return type => tables.get(type) ?? none;
}

/** The pack namespace a stable id is registered under; a namespace belongs to whoever registered in it first, and the
 *  namespaces of the reserved table belong to the built-in packs. */
export const contentIdNamespace = (id: string): string => id.slice(0, id.indexOf('/')).toLowerCase();
/** The most ids one issue request carries. */
export const contentIdBatchLimit = 2000;
export interface ContentIdIssuer {
    /** `known`: numbers the work document already holds for these ids. The site answers its own registry and ignores them;
     *  the local issuer keeps them, so a work exported offline keeps its numbers from one export to the next. */
    issue(rows: readonly ContentIdRow[], known?: Readonly<Record<string, number>>): Promise<number[]>;
}

const issued = new Map<string, number>();
const takenNumbers = new Set<string>();
const key = (id: string, type: string) => type + '\n' + id;
let issuer: ContentIdIssuer | null = null;

/** The browser registers the site issuer (which falls back to the local band when signed out or offline); tests register
 *  {@link processContentIdIssuer}. */
export function setContentIdIssuer(value: ContentIdIssuer | null): void {
    issuer = value;
}
/** Numbers handed out inside one process only. `issued` allocates exactly as the server does (tests); `local` takes the
 *  local band, keeps a `known` number the work document holds when it is free, and skips the `vanilla` numbers. */
export function processContentIdIssuer(band: ContentIdBand = 'issued', vanilla?: VanillaContentIds): ContentIdIssuer {
    return {
        issue: async (rows, known) => {
            const batch = new Set<string>();
            return rows.map(({id, type}) => {
                const taken = (candidate: number) =>
                    takenNumbers.has(type + '\n' + candidate) || batch.has(type + '\n' + candidate) || Boolean(vanilla?.(type).has(candidate));
                const kept = band === 'local' ? known?.[id] : undefined;
                const number = kept !== undefined && contentIdInRange(type, kept) && !taken(kept) ? kept : allocateContentId(id, type, taken, band);
                batch.add(type + '\n' + number);
                return number;
            });
        }
    };
}
/** Record numbers read from a pack or returned by the issuer. A stable id never changes its number. */
export function recordContentIds(rows: readonly IssuedContentId[]): void {
    for (const {id, type, number} of rows) {
        const known = issued.get(key(id, type));
        if (known !== undefined) {
            if (known !== number) throw Error(`content-id-conflict: ${id} was issued ${known}, not ${number}`);
            continue;
        }
        issued.set(key(id, type), number);
        takenNumbers.add(type + '\n' + number);
    }
}
/** Synchronous lookup for the build code: {@link ensureContentIds} must have issued the id first. */
export function issuedContentId(id: string, type: string): number {
    const number = issued.get(key(id, type));
    if (number !== undefined) return number;
    throw Error(`content-id-unissued: ${id} (${type || 'content'}) has no site-issued number`);
}
/** Issue every listed id that has no number yet. `known`: the numbers the work document holds ({@link ContentIdIssuer.issue}).
 *  A local-band number is this machine's stand-in until the site issues the id: it is asked for again each time, with the number
 *  it had as `known`, so a signed-in export or a publish replaces it with the site's number and an offline export keeps it. */
export async function ensureContentIds(rows: readonly ContentIdRow[], known?: Readonly<Record<string, number>>): Promise<void> {
    const provisional: Record<string, number> = {};
    const missing = [
        ...new Map(
            rows
                .filter(row => {
                    const number = issued.get(key(row.id, row.type));
                    if (number === undefined) return true;
                    if (!isLocalContentId(row.type, number)) return false;
                    provisional[row.id] = number;
                    return true;
                })
                .map(row => [key(row.id, row.type), row])
        ).values()
    ];
    if (!missing.length) return;
    if (!issuer) throw Error('content-id-unissued: no content id issuer is registered');
    const release = (back: boolean) => {
        for (const row of missing) {
            const number = provisional[row.id];
            if (number === undefined) continue;
            if (back) {
                issued.set(key(row.id, row.type), number);
                takenNumbers.add(row.type + '\n' + number);
            } else {
                issued.delete(key(row.id, row.type));
                takenNumbers.delete(row.type + '\n' + number);
            }
        }
    };
    release(false);
    let numbers: number[];
    try {
        numbers = await issuer.issue(missing, {...provisional, ...known});
        if (numbers.length !== missing.length) throw Error('content-id-unissued: the issuer answered a different number of ids');
    } catch (error) {
        release(true);
        throw error;
    }
    recordContentIds(missing.map((row, index) => ({...row, number: numbers[index]!})));
}
/** The numbers a single work document (a weapon, enemy or behavior work) keeps under `contentIds` for the stable ids its last
 *  export or publish used: the `known` numbers of its next export, so an offline export numbers it the same each time (I-PACK). */
export type WorkContentIds = Record<string, number>;
export const isWorkContentIds = (value: unknown): value is WorkContentIds =>
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.entries(value).every(
        ([id, number]) => id.length > 0 && typeof number === 'number' && Number.isInteger(number) && number >= 0 && number <= 0xffffffff
    );
/** The work with the numbers its export used written back; the same object when it already holds exactly those numbers. */
export function withContentIds<T extends {contentIds?: WorkContentIds}>(work: T, ids: Readonly<WorkContentIds>): T {
    const kept = work.contentIds ?? {},
        keys = Object.keys(ids);
    if (keys.length === Object.keys(kept).length && keys.every(id => kept[id] === ids[id])) return work;
    return {...work, contentIds: {...ids}};
}
/** Read the `ids` table of a package declaration: stable or block id to a UInt32. */
export function readIssuedIds(value: unknown): Record<string, number> {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) throw Error('content-invalid: ids must be an object');
    for (const [id, number] of Object.entries(value))
        if (typeof number !== 'number' || !Number.isInteger(number) || number < 0 || number > 0xffffffff)
            throw Error(`content-invalid: ids[${id}] is not a UInt32`);
    return value as Record<string, number>;
}
/** The `ids` table a package carries: every stable id it declares and its issued number. */
export function contentIdsTable(rows: readonly ContentIdRow[]): Record<string, number> {
    return Object.fromEntries(
        [...new Map(rows.map(row => [row.id, row])).values()]
            .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
            .map(row => [row.id, issuedContentId(row.id, row.type)])
    );
}
