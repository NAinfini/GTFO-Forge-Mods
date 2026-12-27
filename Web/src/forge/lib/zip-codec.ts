import {packageLimits} from '../generated/wire.ts';
import {crc32} from './hash.ts';
import {isRelativeFile} from './posix-path.ts';
import {Inflate, deflateSync, inflateSync} from 'fflate';

export type ZipFiles = Record<string, string | Uint8Array<ArrayBufferLike>>;

/** Reads stored/raw-DEFLATE ZIP entries. No filesystem writes, encryption, ZIP64, split archives or
 * directory entries. Unsupported archives fail explicitly.
 * Accepts only the exact layout writeZip emits: version 20, flags 0x800, no data descriptors, extra fields
 * or comments, EOCD at the very end. */
export interface StoredZipLimits {
    maxArchiveBytes: number;
    maxEntries: number;
    maxEntryBytes: number;
    maxTotalBytes: number;
}
export const storedZipLimits: StoredZipLimits = {
    maxArchiveBytes: packageLimits.maximumPublishedBytes,
    maxEntries: 2048,
    maxEntryBytes: packageLimits.maximumPublishedBytes,
    maxTotalBytes: packageLimits.maximumPublishedBytes
};
const fail = (code: string): never => {
    throw Error(code);
};
const budget = (limit: keyof StoredZipLimits): never => {
    throw Object.assign(Error('zip-budget'), {limit});
};
function checkedLimits(options: Partial<StoredZipLimits>): StoredZipLimits {
    const limits = {...storedZipLimits, ...options};
    for (const value of Object.values(limits)) if (!Number.isSafeInteger(value) || value < 1) fail('zip-budget');
    return limits;
}
// A package is a shallow tree; a path hundreds of folders deep only exists to exhaust a walker or a file system.
const maxPathDepth = 32;
function checkedPath(name: string): void {
    if (
        !isRelativeFile(name) ||
        name.length > 1024 ||
        name.split('/').length > maxPathDepth ||
        name.includes('\u007f') ||
        name.normalize('NFC') !== name ||
        name.split('/').some(part => part.length > 255)
    )
        fail('zip-path');
}
function checkedNames(names: Iterable<string>): void {
    const components = new Map<string, string>(),
        files = new Set<string>();
    for (const name of names) {
        checkedPath(name);
        const key = name.toLowerCase();
        if (files.has(key)) fail('zip-duplicate');
        files.add(key);
        const parts = name.split('/');
        for (let index = 1; index <= parts.length; index++) {
            const component = parts.slice(0, index).join('/'),
                folded = component.toLowerCase(),
                previous = components.get(folded);
            if (previous !== undefined && previous !== component) fail('zip-path');
            components.set(folded, component);
        }
    }
    for (const name of files) {
        const parts = name.split('/');
        for (let index = 1; index < parts.length; index++) if (files.has(parts.slice(0, index).join('/'))) fail('zip-path');
    }
}

/** One entry's data as archived: `stored` keeps the bytes as they are (method 0), otherwise raw DEFLATE level 6.
 * Headers are added when the entry is written, so entries may be compressed in any order and kept without their expanded bytes. */
export interface CompressedZipEntry {
    readonly name: string;
    readonly size: number;
    readonly crc: number;
    readonly method: 0 | 8;
    readonly compressed: Uint8Array;
}
/** The DEFLATE level every archive is written with; the server writes a package's deflated entries again from their content with it. */
export const zipDeflateLevel = 6;
export function compressZipEntry(name: string, value: string | Uint8Array<ArrayBufferLike>, stored = false): CompressedZipEntry {
    if (typeof value !== 'string' && !(value instanceof Uint8Array)) throw new TypeError('ZIP entries must be text or Uint8Array');
    const data = typeof value === 'string' ? new TextEncoder().encode(value) : value;
    return {name, size: data.length, crc: crc32(data), method: stored ? 0 : 8, compressed: stored ? data : deflateSync(data, {level: zipDeflateLevel})};
}
/** One entry's local and central headers. */
function entryHeaders(filename: Uint8Array, {size, crc, method, compressed}: CompressedZipEntry, offset: number) {
    const local = new Uint8Array(30),
        lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x800, true);
    lv.setUint16(8, method, true);
    lv.setUint16(12, 33, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, compressed.length, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, filename.length, true);
    const entry = new Uint8Array(46),
        cv = new DataView(entry.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x800, true);
    cv.setUint16(10, method, true);
    cv.setUint16(14, 33, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, compressed.length, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, filename.length, true);
    cv.setUint32(42, offset, true);
    return {local, central: entry};
}
function endRecord(count: number, centralSize: number, offset: number) {
    const end = new Uint8Array(22),
        ev = new DataView(end.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, count, true);
    ev.setUint16(10, count, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);
    return end;
}

/** Deterministic raw DEFLATE writer, also used by the worker. Budgets apply before compression. */
export function writeZip(files: ZipFiles, options: Partial<StoredZipLimits> = {}): Uint8Array<ArrayBuffer> {
    return writeZipEntries(
        Object.entries(files)
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
            .map(([name, value]) => ({name, value, stored: false})),
        options
    );
}
/** The same layout from entries in the given order, each deflated or `stored` as it was read: an archive read with readStoredZipEntries is written back byte for byte. */
export function writeZipEntries(
    list: readonly {name: string; value: string | Uint8Array; stored: boolean}[],
    options: Partial<StoredZipLimits> = {}
): Uint8Array<ArrayBuffer> {
    const limits = checkedLimits(options),
        entries = list.map(({name, value, stored}) => [name, value, stored] as const);
    if (entries.length > Math.min(limits.maxEntries, 65534)) fail('zip-budget');
    checkedNames(entries.map(([name]) => name));
    const encoder = new TextEncoder(),
        prepared = entries.map(([name, value, stored]) => {
            if (typeof value !== 'string' && !(value instanceof Uint8Array)) throw new TypeError('ZIP entries must be text or Uint8Array');
            const data = typeof value === 'string' ? encoder.encode(value) : value;
            if (data.length > limits.maxEntryBytes) fail('zip-budget');
            return {name, stored, filename: encoder.encode(name), data};
        });
    if (prepared.reduce((n, entry) => n + entry.data.length, 0) > limits.maxTotalBytes) fail('zip-budget');
    const chunks: Uint8Array<ArrayBufferLike>[] = [],
        central: Uint8Array<ArrayBufferLike>[] = [];
    let offset = 0,
        centralSize = 0;
    for (const {name, filename, data, stored} of prepared) {
        const packed = compressZipEntry(name, data, stored),
            {compressed} = packed,
            {local, central: entry} = entryHeaders(filename, packed, offset);
        offset += local.length + filename.length + compressed.length;
        centralSize += entry.length + filename.length;
        if (offset + centralSize + 22 > Math.min(limits.maxArchiveBytes, 0xfffffffe)) fail('zip-budget');
        chunks.push(local, filename, compressed);
        central.push(entry, filename);
    }
    if (offset + centralSize + 22 > limits.maxArchiveBytes) fail('zip-budget');
    const bytes = new Uint8Array(offset + centralSize + 22);
    let at = 0;
    for (const part of [...chunks, ...central, endRecord(entries.length, centralSize, offset)]) {
        bytes.set(part, at);
        at += part.length;
    }
    return bytes;
}
/** The first entry name where an archive read back differs from the files it was written from, or null. */
export function zipEntryDifference(expected: Iterable<readonly [string, string | Uint8Array]>, actual: ReadonlyMap<string, Uint8Array>): string | null {
    const encoder = new TextEncoder(),
        names = new Set<string>();
    for (const [name, value] of expected) {
        names.add(name);
        const data = actual.get(name),
            bytes = typeof value === 'string' ? encoder.encode(value) : value;
        if (!data || data.length !== bytes.length) return name;
        for (let index = 0; index < bytes.length; index++) if (data[index] !== bytes[index]) return name;
    }
    for (const name of actual.keys()) if (!names.has(name)) return name;
    return null;
}
/** The same layout as writeZip, one entry at a time in the order added, into a Blob: an entry's bytes are released once it is written.
 * With `keep` false nothing is collected: each add returns the entry's bytes in order, and `tail()` the central directory and the end record, for a caller that sends them on as they come. */
export function zipStreamWriter(options: Partial<StoredZipLimits> = {}, keep = true) {
    const limits = checkedLimits(options),
        encoder = new TextEncoder(),
        names: string[] = [],
        central: Uint8Array[] = [];
    const blobs: Blob[] = [];
    let offset = 0,
        centralSize = 0,
        total = 0;
    /** An entry compressed earlier by compressZipEntry. */
    const addCompressed = (packed: CompressedZipEntry): Uint8Array[] => {
        const {name, size, compressed} = packed;
        checkedPath(name);
        if (names.length >= Math.min(limits.maxEntries, 65534)) fail('zip-budget');
        const filename = encoder.encode(name);
        total += size;
        if (size > limits.maxEntryBytes || total > limits.maxTotalBytes) fail('zip-budget');
        const {local, central: entry} = entryHeaders(filename, packed, offset);
        offset += local.length + filename.length + compressed.length;
        centralSize += entry.length + filename.length;
        if (offset + centralSize + 22 > Math.min(limits.maxArchiveBytes, 0xfffffffe)) fail('zip-budget');
        names.push(name);
        central.push(entry, filename);
        const parts = [local, filename, compressed];
        if (keep) blobs.push(new Blob(parts as Uint8Array<ArrayBuffer>[]));
        return parts;
    };
    const tail = (): Uint8Array[] => {
        checkedNames(names);
        return [...central, endRecord(names.length, centralSize, offset)];
    };
    return {
        add(name: string, value: string | Uint8Array, stored = false) {
            return addCompressed(compressZipEntry(name, value, stored));
        },
        addCompressed,
        tail,
        finish(): Blob {
            return new Blob([...blobs, ...(tail() as Uint8Array<ArrayBuffer>[])], {type: 'application/zip'});
        }
    };
}
/** Read access to a package's files, however they are held. */
export interface PackageFileReader {
    paths(): string[];
    has(path: string): boolean;
    bytes(path: string): Uint8Array<ArrayBuffer>;
    text(path: string): string;
}
const utf8 = new TextDecoder('utf-8', {fatal: true});
const byName = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
/** The reader of files given as text or bytes, or the reader itself. */
export function asFileReader(files: PackageFileReader | Readonly<Record<string, string | Uint8Array>>): PackageFileReader {
    if (files instanceof PackedZipFiles) return files;
    const record = files as Readonly<Record<string, string | Uint8Array>>,
        value = (path: string) => {
            const raw = record[path];
            if (raw === undefined) throw Error('package file missing: ' + path);
            return raw;
        };
    return {
        paths: () => Object.keys(record).sort(byName),
        has: path => Object.hasOwn(record, path),
        bytes: path => {
            const raw = value(path);
            return typeof raw === 'string'
                ? new TextEncoder().encode(raw)
                : raw.buffer instanceof ArrayBuffer
                  ? (raw as Uint8Array<ArrayBuffer>)
                  : new Uint8Array(raw);
        },
        text: path => {
            const raw = value(path);
            return typeof raw === 'string' ? raw : utf8.decode(raw);
        }
    };
}
/** A package's files held compressed, one entry each, with the SHA-256 of their bytes. A file is expanded only
 * while it is read, so a writer can keep every packaged file without holding their text. */
export class PackedZipFiles implements PackageFileReader {
    readonly #entries = new Map<string, {entry: CompressedZipEntry; sha256: string}>();
    readonly #sha256: (bytes: Uint8Array<ArrayBuffer>) => Promise<string>;
    constructor(sha256: (bytes: Uint8Array<ArrayBuffer>) => Promise<string>) {
        this.#sha256 = sha256;
    }
    async set(path: string, value: string | Uint8Array<ArrayBufferLike>): Promise<{bytes: number; sha256: string}> {
        const data =
            typeof value === 'string'
                ? new TextEncoder().encode(value)
                : value.buffer instanceof ArrayBuffer
                  ? (value as Uint8Array<ArrayBuffer>)
                  : new Uint8Array(value);
        const row = {entry: compressZipEntry(path, data), sha256: await this.#sha256(data)};
        this.#entries.set(path, row);
        return {bytes: row.entry.size, sha256: row.sha256};
    }
    has(path: string): boolean {
        return this.#entries.has(path);
    }
    /** Paths in name order. */
    paths(): string[] {
        return [...this.#entries.keys()].sort(byName);
    }
    info(path: string): {bytes: number; sha256: string} {
        const row = this.#row(path);
        return {bytes: row.entry.size, sha256: row.sha256};
    }
    bytes(path: string): Uint8Array<ArrayBuffer> {
        const {entry} = this.#row(path);
        return inflateSync(entry.compressed, {out: new Uint8Array(entry.size)});
    }
    text(path: string): string {
        return utf8.decode(this.bytes(path));
    }
    /** writeZip's archive of every file, each stored under the name `rename` gives it, written by zipStreamWriter in name order. */
    async archive(rename: (path: string) => string = path => path, options: Partial<StoredZipLimits> = {}): Promise<Uint8Array<ArrayBuffer>> {
        const entries = [...this.#entries.values()].map(({entry}) => ({...entry, name: rename(entry.name)})).sort((a, b) => byName(a.name, b.name));
        const writer = zipStreamWriter(options);
        for (const entry of entries) writer.addCompressed(entry);
        return new Uint8Array(await writer.finish().arrayBuffer());
    }
    #row(path: string) {
        const row = this.#entries.get(path);
        if (!row) throw Error('packed file missing: ' + path);
        return row;
    }
}

type ZipEntry = {
    name: string;
    size: number;
    crc: number;
    method: number;
    version: number;
    flags: number;
    time: number;
    date: number;
    nameSize: number;
    compressed: number;
    local: number;
    start: number;
    end: number;
    budget: number;
};
const textDecoder = () => new TextDecoder('utf-8', {fatal: true, ignoreBOM: true});
/** The central directory: `tail` holds the archive's bytes from `tailOffset` to its end. Every header, path and declared budget is checked here. */
function readDirectory(tail: Uint8Array, tailOffset: number, length: number, limits: StoredZipLimits): ZipEntry[] {
    const view = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);
    const check = (offset: number, bytes: number) => {
        if (!Number.isSafeInteger(offset) || offset < tailOffset || bytes < 0 || offset + bytes > length) fail('zip-format');
    };
    const u16 = (offset: number) => {
        check(offset, 2);
        return view.getUint16(offset - tailOffset, true);
    };
    const u32 = (offset: number) => {
        check(offset, 4);
        return view.getUint32(offset - tailOffset, true);
    };
    const text = (offset: number, size: number) => {
        check(offset, size);
        try {
            return textDecoder().decode(tail.subarray(offset - tailOffset, offset - tailOffset + size));
        } catch {
            return fail('zip-format');
        }
    };
    const end = length - 22;
    if (end < 0 || u32(end) !== 0x06054b50 || u16(end + 20) !== 0 || u16(end + 4) !== 0 || u16(end + 6) !== 0) fail('zip-format');
    const count = u16(end + 10),
        centralSize = u32(end + 12),
        centralStart = u32(end + 16);
    if (count === 0xffff || centralSize === 0xffffffff || centralStart === 0xffffffff || count !== u16(end + 8) || centralStart + centralSize !== end)
        fail('zip-format');
    if (count > limits.maxEntries) budget('maxEntries');
    const entries: ZipEntry[] = [];
    let cursor = centralStart,
        localEnd = 0,
        total = 0;
    for (let index = 0; index < count; index++) {
        check(cursor, 46);
        const version = u16(cursor + 6),
            flags = u16(cursor + 8),
            method = u16(cursor + 10);
        if (
            u32(cursor) !== 0x02014b50 ||
            version !== 20 ||
            flags !== 0x800 ||
            (method !== 0 && method !== 8) ||
            (method === 0 && (flags & 6) !== 0) ||
            u16(cursor + 34) !== 0
        )
            fail('zip-format');
        const attributes = u32(cursor + 38),
            mode = attributes >>> 16;
        if ((mode & 0xf000) !== 0 && (mode & 0xf000) !== 0x8000) fail('zip-link');
        if ((attributes & 0x10) !== 0) fail('zip-path');
        const time = u16(cursor + 12),
            date = u16(cursor + 14),
            crc = u32(cursor + 16),
            compressed = u32(cursor + 20),
            size = u32(cursor + 24),
            nameSize = u16(cursor + 28),
            local = u32(cursor + 42);
        if (u16(cursor + 30) !== 0 || u16(cursor + 32) !== 0) fail('zip-format');
        if (compressed === 0xffffffff || size === 0xffffffff || local === 0xffffffff || (method === 0 && compressed !== size) || local !== localEnd)
            fail('zip-format');
        const previousTotal = total;
        total += size;
        if (size > limits.maxEntryBytes) budget('maxEntryBytes');
        if (total > limits.maxTotalBytes) budget('maxTotalBytes');
        const name = text(cursor + 46, nameSize);
        checkedPath(name);
        const start = local + 30 + nameSize,
            dataEnd = start + compressed;
        localEnd = dataEnd;
        if (localEnd > centralStart) fail('zip-format');
        entries.push({
            name,
            size,
            crc,
            method,
            version,
            flags,
            time,
            date,
            nameSize,
            compressed,
            local,
            start,
            end: dataEnd,
            budget: Math.min(limits.maxEntryBytes, limits.maxTotalBytes - previousTotal)
        });
        cursor += 46 + nameSize;
    }
    if (cursor !== end || localEnd !== centralStart) fail('zip-format');
    checkedNames(entries.map(entry => entry.name));
    return entries;
}
/** `record` is the archive's bytes from the entry's local header to the end of its data. */
function checkLocalHeader(entry: ZipEntry, record: Uint8Array): void {
    if (record.length !== entry.end - entry.local) fail('zip-format');
    const view = new DataView(record.buffer, record.byteOffset, record.byteLength);
    const u16 = (offset: number) => view.getUint16(offset, true),
        u32 = (offset: number) => view.getUint32(offset, true);
    let name: string;
    try {
        name = textDecoder().decode(record.subarray(30, 30 + entry.nameSize));
    } catch {
        return fail('zip-format');
    }
    if (
        u32(0) !== 0x04034b50 ||
        u16(4) !== entry.version ||
        u16(6) !== entry.flags ||
        u16(8) !== entry.method ||
        u16(10) !== entry.time ||
        u16(12) !== entry.date ||
        u16(26) !== entry.nameSize ||
        name !== entry.name
    )
        fail('zip-format');
    if (u16(28) !== 0) fail('zip-format');
    if (u32(14) !== entry.crc || u32(18) !== entry.compressed || u32(22) !== entry.size) fail('zip-format');
}
function inflate(source: Uint8Array, size: number, budget: number): Uint8Array {
    const output = new Uint8Array(size);
    let written = 0;
    try {
        const stream = new Inflate(chunk => {
            const next = written + chunk.length;
            if (next > budget) throw Object.assign(Error('zip-budget'), {limit: 'maxEntryBytes'});
            if (next > size) fail('zip-format');
            output.set(chunk, written);
            written = next;
        });
        // Reads fflate 0.8.3 internals (our pinned direct dependency; recheck on upgrade): `s.f` BFINAL, `s.l` the open block,
        // `s.p` the bit offset, `p` the unconsumed bytes. Checking after every push rejects tails before they can accumulate.
        const push = (chunk: Uint8Array, final: boolean) => {
            stream.push(chunk, final);
            const {p, s} = stream as unknown as {p: Uint8Array; s: {f?: number; l?: unknown; p?: number}};
            if (s.f && !s.l && (!final || p.length !== (s.p ? 1 : 0))) fail('zip-format');
        };
        // Small source pushes keep an under-declared compression bomb from allocating its full output before the bound is checked.
        if (source.length === 0) push(source, true);
        for (let offset = 0; offset < source.length; offset += 4096)
            push(source.subarray(offset, Math.min(offset + 4096, source.length)), offset + 4096 >= source.length);
        const {p, s} = stream as unknown as {p: Uint8Array; s: {f?: number; l?: unknown; p?: number}};
        if (!s.f || s.l || p.length !== (s.p ? 1 : 0)) fail('zip-format');
    } catch (error) {
        if (error instanceof Error && error.message.startsWith('zip-')) throw error;
        return fail('zip-format');
    }
    if (written !== size) fail('zip-format');
    return output;
}
function decodeEntry(entry: ZipEntry, record: Uint8Array): Uint8Array {
    const source = record.subarray(entry.start - entry.local),
        data = entry.method === 0 ? new Uint8Array(source) : inflate(source, entry.size, entry.budget);
    if (crc32(data) !== entry.crc) fail('zip-crc');
    return data;
}
export function readStoredZip(input: Uint8Array, options: Partial<StoredZipLimits> = {}): Map<string, Uint8Array> {
    return new Map(readStoredZipEntries(input, options).map(entry => [entry.name, entry.data]));
}
/** The archive's entries in directory order with their method (stored or deflated), checked like readStoredZip. Each also carries
 * its archived form (`compressed`, a view into `input`, with its CRC), which zipStreamWriter's addCompressed writes back unchanged. */
function readStoredZipEntries(input: Uint8Array, options: Partial<StoredZipLimits> = {}): (CompressedZipEntry & {stored: boolean; data: Uint8Array})[] {
    const limits = checkedLimits(options);
    if (input.byteLength > limits.maxArchiveBytes) budget('maxArchiveBytes');
    const entries = readDirectory(input, 0, input.length, limits),
        record = (entry: ZipEntry) => input.subarray(entry.local, entry.end);
    // Validate every header, path and declared budget before allocating expanded content.
    for (const entry of entries) checkLocalHeader(entry, record(entry));
    return entries.map(entry => ({
        name: entry.name,
        stored: entry.method === 0,
        data: decodeEntry(entry, record(entry)),
        size: entry.size,
        crc: entry.crc,
        method: entry.method as 0 | 8,
        compressed: input.subarray(entry.start, entry.end)
    }));
}
/** The same checks as readStoredZip over a Blob, reading only the directory up front and each entry when it is asked for. */
export async function openStoredZip(archive: Blob, options: Partial<StoredZipLimits> = {}) {
    const limits = checkedLimits(options),
        length = archive.size;
    if (length > limits.maxArchiveBytes) budget('maxArchiveBytes');
    if (length < 22) fail('zip-format');
    const bytes = async (from: number, to: number) => new Uint8Array(await archive.slice(from, to).arrayBuffer());
    const end = new DataView((await bytes(length - 22, length)).buffer),
        centralStart = end.getUint32(16, true);
    if (centralStart > length - 22) fail('zip-format');
    const entries = new Map(readDirectory(await bytes(centralStart, length), centralStart, length, limits).map(entry => [entry.name, entry]));
    const load = async (name: string) => {
        const entry = entries.get(name) ?? fail('zip-missing'),
            record = await bytes(entry.local, entry.end);
        checkLocalHeader(entry, record);
        return {entry, record};
    };
    return {
        /** Entry names in directory order. */
        names: [...entries.keys()],
        /** An entry's declared expanded size, from the checked directory, before anything of it is read. */
        size(name: string): number {
            return (entries.get(name) ?? fail('zip-missing')).size;
        },
        async read(name: string): Promise<Uint8Array> {
            const {entry, record} = await load(name);
            return decodeEntry(entry, record);
        },
        /** One entry as readStoredZipEntries gives it, read from the archive only now: its bytes and its archived form. */
        async entry(name: string): Promise<CompressedZipEntry & {stored: boolean; data: Uint8Array}> {
            const {entry, record} = await load(name);
            return {
                name,
                stored: entry.method === 0,
                data: decodeEntry(entry, record),
                size: entry.size,
                crc: entry.crc,
                method: entry.method as 0 | 8,
                compressed: record.subarray(entry.start - entry.local)
            };
        }
    };
}
