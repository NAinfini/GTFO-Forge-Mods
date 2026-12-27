import {pixelAssetRoot} from './sprite-manifest.ts';
import {readSpriteIndex, spriteIndexFile, type SpriteFileRef, type SpriteIndex} from './sprite-bundles.ts';

/** The published index; null when no sprites have been published yet. It is the one file fetched by a fixed name. */
export async function fetchSpriteIndex(signal?: AbortSignal): Promise<SpriteIndex | null> {
    const response = await fetch('/' + spriteIndexFile, {signal, cache: 'no-cache'});
    if (response.status === 404) return null;
    if (!response.ok) throw Error('Sprite index request failed: ' + response.status);
    return readSpriteIndex(await response.json());
}

/**
 * One bundle, wardrobe or item file named by the index. The URL carries the file's content hash so the server may cache it
 * for a year; the publication checked the bytes against that hash, so here only the size is checked before they are parsed.
 */
export async function fetchSpriteFile(ref: SpriteFileRef, signal?: AbortSignal): Promise<unknown> {
    const response = await fetch(`/${pixelAssetRoot}/${ref.file}?v=${ref.sha256}`, {signal});
    if (!response.ok) throw Error(`Sprite file request failed (${response.status}): ${ref.file}`);
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength !== ref.bytes) throw Error(`Sprite file size mismatch: ${ref.file}`);
    return JSON.parse(new TextDecoder().decode(bytes));
}
