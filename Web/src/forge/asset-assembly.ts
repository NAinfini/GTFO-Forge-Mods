// The asset assembly stream (`endpoints.assetAssembly`): the server writes it, the page reads it, and the local map workshop reads and
// writes it again when it answers part of a batch from its own store. Each segment is `[name length: u8][name: latin1][byte length:
// u32 BE][the file's raw bytes]`, in the order the request named them; a byte length of `assetAssemblyMissing` and no bytes means the
// server does not publish that name. A leaf module (the workshop's main process imports it).

/** `endpoints.assetAssembly`. */
export const assetAssemblyPath = '/api/v1/assets/assembly';
/** The byte-length field of a segment whose name the server does not publish. */
export const assetAssemblyMissing = 0xffffffff;

/** Set on the local map workshop's own answer when nobody was asked for the missing names: it is offline and its packs lack them. */
export const assetAssemblyOffline = 'x-forge-offline';

export const assetStreamType = 'application/vnd.forge.asset-stream';

/** A published Low model `<folder>@<revision>` (the revision is the start of the file's SHA-256) or a texture `<sha256>`. */
export const assetAssemblyName = /^(?:[a-zA-Z0-9_-]+@[a-f0-9]+|[a-f0-9]{64})$/;

/** The header of one segment; `size` is `assetAssemblyMissing` for a name the server does not publish. */
export function segmentHeader(name: string, size: number): Uint8Array<ArrayBuffer> {
    const header = new Uint8Array(1 + name.length + 4);
    header[0] = name.length;
    for (let i = 0; i < name.length; i++) header[1 + i] = name.charCodeAt(i) & 0xff;
    new DataView(header.buffer).setUint32(1 + name.length, size, false);
    return header;
}

/** The stream ended early, or named a file other than the next one asked for. */
export class AssetStreamIncomplete extends Error {
    constructor() {
        super('Incomplete asset stream');
        this.name = 'AssetStreamIncomplete';
    }
}

const latin1 = new TextDecoder('latin1');
/** Splits the stream: each segment is handed over as soon as it is complete, in the order of `names`. */
export async function readAssetSegments(
    body: ReadableStream<Uint8Array>,
    names: readonly string[],
    onSegment: (index: number, bytes: ArrayBuffer) => void,
    onMissing: (index: number) => void
): Promise<void> {
    const reader = body.getReader(),
        header = new Uint8Array(1 + 255 + 4);
    let headerLength = 0,
        target = null as Uint8Array | null,
        filled = 0,
        index = 0;
    const open = () => {
        const length = header[0]!,
            name = latin1.decode(header.subarray(1, 1 + length)),
            size = new DataView(header.buffer).getUint32(1 + length, false);
        if (index >= names.length || name !== names[index]) throw new AssetStreamIncomplete();
        headerLength = 0;
        if (size === assetAssemblyMissing) {
            onMissing(index++);
            return;
        }
        if (size === 0) {
            onSegment(index++, new ArrayBuffer(0));
            return;
        }
        target = new Uint8Array(size);
        filled = 0;
    };
    for (;;) {
        const {done, value} = await reader.read();
        if (done) break;
        for (let at = 0; at < value.length; ) {
            if (target) {
                const take = Math.min(target.length - filled, value.length - at);
                target.set(value.subarray(at, at + take), filled);
                filled += take;
                at += take;
                if (filled === target.length) {
                    const bytes = target.buffer as ArrayBuffer;
                    target = null;
                    onSegment(index++, bytes);
                }
                continue;
            }
            const need = headerLength ? 1 + header[0]! + 4 : 1,
                take = Math.min(need - headerLength, value.length - at);
            header.set(value.subarray(at, at + take), headerLength);
            headerLength += take;
            at += take;
            if (headerLength > 1 && headerLength === 1 + header[0]! + 4) open();
        }
    }
    if (target || headerLength || index !== names.length) throw new AssetStreamIncomplete();
}
