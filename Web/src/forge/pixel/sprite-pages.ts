import {fetchWithRetry} from '../lib/fetch-retry.ts';
import {evictOnFailure} from '../storage/transaction-settle.ts';
import {pixelAssetRoot} from './sprite-manifest.ts';
import type {SpritePackRef, SpritePacks} from './sprite-bundles.ts';

/**
 * The one way a sprite page's bytes are read. A page inside a pack comes out of that pack, which is fetched once and checked
 * against its own size; any other page is its own content-named file. Both addresses carry the content hash the manifest
 * names, and the publication checked the bytes against it, so the browser does not hash them again.
 */
export class SpritePageReader {
    private readonly located = new Map<string, {pack: SpritePackRef; offset: number; length: number}>();
    private readonly packs = new Map<string, Promise<ArrayBuffer>>();
    constructor(
        packs: SpritePacks,
        private readonly signal?: AbortSignal
    ) {
        for (const pack of Object.values(packs))
            for (const [image, [offset, length]] of Object.entries(pack.images)) this.located.set(image, {pack, offset, length});
    }
    async read(image: string, sha256: string): Promise<ArrayBuffer> {
        const at = this.located.get(image);
        let bytes: ArrayBuffer;
        if (at) bytes = (await this.pack(at.pack)).slice(at.offset, at.offset + at.length);
        else {
            const response = await fetchWithRetry(`/${pixelAssetRoot}/${image}?v=${sha256}`, {signal: this.signal});
            if (!response.ok) throw Error(`Sprite page request failed (${response.status}): ${image}`);
            bytes = await response.arrayBuffer();
        }
        return bytes;
    }
    private pack(ref: SpritePackRef): Promise<ArrayBuffer> {
        let loaded = this.packs.get(ref.file);
        if (!loaded) {
            loaded = (async () => {
                const response = await fetchWithRetry(`/${pixelAssetRoot}/${ref.file}?v=${ref.sha256}`, {signal: this.signal});
                if (!response.ok) throw Error(`Sprite pack request failed (${response.status}): ${ref.file}`);
                const bytes = await response.arrayBuffer();
                if (bytes.byteLength !== ref.bytes) throw Error(`Sprite pack size mismatch: ${ref.file}`);
                return bytes;
            })();
            this.packs.set(ref.file, loaded);
            const registered = loaded;
            // A failed pack is read again by the next page that needs it; the failure itself reaches every waiting caller.
            void evictOnFailure(loaded, () => {
                if (this.packs.get(ref.file) === registered) this.packs.delete(ref.file);
            });
        }
        return loaded;
    }
}
