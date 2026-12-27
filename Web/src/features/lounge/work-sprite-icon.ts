import {pixelAssetRoot} from '../../forge/pixel/sprite-manifest.ts';
import {fetchWithRetry} from '../../forge/lib/fetch-retry.ts';
import {readSpriteBundle, readSpriteIndex} from '../../forge/pixel/sprite-bundles.ts';
import type {LoungeRenderRequest} from '../../forge/lounge/work-display-contract.ts';
import type {SpritePreview} from './sprites.ts';

/** Only the exact public work's content-addressed icon; missing art never selects its base gun. */
export async function workSpriteIcon(request: LoungeRenderRequest, signal?: AbortSignal): Promise<SpritePreview | undefined> {
    if (!/^lounge-work-[a-f0-9]{64}$/.test(request.assetKey) || request.assetKey !== 'lounge-work-' + request.contentHash)
        throw Error('LOUNGE_DISPLAY_IDENTITY_INVALID');
    const base = `/${pixelAssetRoot}/works/${request.assetKey}/`,
        response = await fetchWithRetry(base + 'sprites.json', {signal});
    if (response.status === 404) return undefined;
    if (!response.ok) throw Error('LOUNGE_DISPLAY_INVALID');
    const index = readSpriteIndex(await response.json()),
        id = 'gear-icon-' + request.assetKey,
        ref = index.bundles.icon;
    if (!ref || ref.sets.length !== 1 || ref.sets[0] !== id) throw Error('LOUNGE_DISPLAY_IDENTITY_INVALID');
    const bundle = await fetchWithRetry(base + ref.file, {signal});
    if (!bundle.ok) throw Error('LOUNGE_DISPLAY_INVALID');
    // The folder is named by the work's content hash and the publication checked the file; the size catches a cut-off download.
    const bytes = await bundle.arrayBuffer();
    if (bytes.byteLength !== ref.bytes) throw Error('LOUNGE_DISPLAY_INVALID');
    const set = readSpriteBundle(JSON.parse(new TextDecoder().decode(bytes)), () => undefined, [id])[id];
    if (set.kind !== 'icon' || !set.preview) throw Error('LOUNGE_DISPLAY_INVALID');
    return {src: base + set.preview.image, width: set.preview.width, height: set.preview.height, sha256: set.preview.sha256!};
}
