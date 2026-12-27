import {frameAt, type SpriteRuntimeSet} from '../../forge/pixel/sprite-manifest.ts';
import {evictOnFailure} from '../../forge/storage/transaction-settle.ts';
import {SpritePageReader} from '../../forge/pixel/sprite-pages.ts';
import type {LoungeColors} from '../../forge/api-contract.ts';
import {compositeDepthLayer, recolourPixels} from './composition-pixels.ts';

export interface CompositionRequest {
    id: number;
    sets: readonly string[];
    action: string;
    tier: number;
    direction: number;
    colors?: LoungeColors;
}
type Source = {bitmap: ImageBitmap; bytes: number};
type SourceEntry = {loaded: Promise<Source>; users: number};
export type CompositionReply = {id: number; bitmap: ImageBitmap; sources: ReturnType<OutfitComposer['stats']>} | {id: number; error: string};

/** One verified pixel pipeline, used by the worker and by main-thread recovery. */
export class OutfitComposer {
    private readonly sets = new Map<string, SpriteRuntimeSet>();
    private readonly sources = new Map<string, SourceEntry>();
    private readonly abort = new AbortController();
    /** The composed sets (the lounge figure and its wardrobe layers) are never packed (Tools/Pixel/sprite-publication.ts). */
    private readonly pages = new SpritePageReader({}, this.abort.signal);
    private bytes = 0;
    private decodes = 0;
    private disposed = false;
    constructor(private readonly sourceBudget = 128 * 1024 * 1024) {}
    register(sets: Readonly<Record<string, SpriteRuntimeSet>>) {
        for (const [id, set] of Object.entries(sets)) this.sets.set(id, set);
    }
    stats() {
        return {
            pages: this.sources.size,
            bytes: this.bytes,
            decodes: this.decodes,
            leases: [...this.sources.values()].reduce((sum, entry) => sum + entry.users, 0)
        };
    }
    private async acquire(image: string, sha256: string) {
        let entry = this.sources.get(sha256);
        if (!entry) {
            const loaded = (async () => {
                const bitmap = await createImageBitmap(new Blob([await this.pages.read(image, sha256)]), {
                    premultiplyAlpha: 'none',
                    colorSpaceConversion: 'none'
                });
                if (this.disposed) {
                    bitmap.close();
                    throw Error('Outfit composer destroyed');
                }
                const source = {bitmap, bytes: bitmap.width * bitmap.height * 4};
                this.bytes += source.bytes;
                this.decodes++;
                return source;
            })();
            entry = {loaded, users: 0};
            this.sources.set(sha256, entry);
            const registered = entry;
            void evictOnFailure(loaded, () => {
                if (this.sources.get(sha256) === registered) this.sources.delete(sha256);
            });
        }
        entry.users++;
        this.sources.delete(sha256);
        this.sources.set(sha256, entry);
        const lease = entry;
        try {
            return {
                source: await lease.loaded,
                release: () => {
                    lease.users--;
                }
            };
        } catch (error) {
            lease.users--;
            throw error;
        }
    }
    private async trim() {
        for (const [hash, entry] of this.sources) {
            if (this.bytes <= this.sourceBudget) break;
            if (entry.users) continue;
            const loaded = await entry.loaded.catch(() => null /* 读取失败的条目没有位图可释放；它已由上面的登记从缓存里清掉 */);
            if (!loaded || entry.users || this.sources.get(hash) !== entry) continue;
            this.sources.delete(hash);
            loaded.bitmap.close();
            this.bytes -= loaded.bytes;
        }
    }
    destroy() {
        if (this.disposed) return;
        this.disposed = true;
        this.abort.abort();
        for (const entry of this.sources.values())
            void entry.loaded.then(
                source => source.bitmap.close(),
                () => {}
            );
        this.sources.clear();
        this.sets.clear();
        this.bytes = 0;
    }
    async compose(request: CompositionRequest): Promise<ImageBitmap> {
        if (this.disposed) throw Error('Outfit composer destroyed');
        const {action: actionName, tier, direction, colors} = request,
            base = this.sets.get(request.sets[0]);
        const action = base?.actions[actionName],
            baseCells = action?.cells[tier];
        if (!base || !action || !baseCells) throw Error('Outfit action has no published cells: ' + actionName);
        const width = baseCells.cellW * action.frames,
            height = baseCells.cellH;
        const pixels = new Uint8ClampedArray(width * height * 4),
            nearest = new Uint16Array(width * height),
            classes = new Uint8Array(width * height);
        try {
            for (const id of request.sets) {
                const set = this.sets.get(id),
                    cells = set?.actions[actionName]?.cells[tier],
                    page = cells && set?.tiers[tier]?.pages[cells.page],
                    depth = page?.depth;
                if (!set || !cells || !page) throw Error('Outfit layer has no published cells: ' + id);
                if (!depth || depth.encoding !== 'visibility-rank') throw Error('Sprite page requires visibility-rank depth encoding: ' + id);
                for (let frame = 0; frame < action.frames; frame++) {
                    const body = frameAt(base, actionName, tier, direction, frame),
                        cell = frameAt(set, actionName, tier, direction, frame);
                    if (cell.w !== body.w || cell.h !== body.h || cell.footX !== body.footX || cell.footY !== body.footY)
                        throw Error('Sprite cell is not aligned: ' + id);
                }
                // Settle both acquisitions before releasing either, including a failure of the other source.
                const loaded = await Promise.allSettled([this.acquire(page.image, page.sha256), this.acquire(depth.image, depth.sha256)]);
                try {
                    const rejected = loaded.find(row => row.status === 'rejected');
                    if (rejected?.status === 'rejected') throw rejected.reason;
                    const colour = loaded[0].status === 'fulfilled' ? loaded[0].value.source : null,
                        data = loaded[1].status === 'fulfilled' ? loaded[1].value.source : null;
                    if (!colour || !data) throw Error('Sprite sources unavailable');
                    const x = cells.x,
                        y = cells.y + direction * cells.cellH,
                        colourPixels = region(colour.bitmap, width, height, x, y, page);
                    if (colors) recolourPixels(colourPixels, set, colors, page.colourOverrides ?? [], {x, y, width, pageWidth: page.width});
                    compositeDepthLayer(pixels, nearest, classes, {colour: colourPixels, depth: region(data.bitmap, width, height, x, y, page)});
                } finally {
                    for (const row of loaded) if (row.status === 'fulfilled') row.value.release();
                }
                // A local demand can overtake background work between layers on either execution path.
                await new Promise(resolve => setTimeout(resolve, 0));
                if (this.disposed) throw Error('Outfit composer destroyed');
            }
            return await createImageBitmap(new ImageData(pixels, width, height), {premultiplyAlpha: 'none', colorSpaceConversion: 'none'});
        } finally {
            await this.trim();
        }
    }
}

function region(bitmap: ImageBitmap, width: number, height: number, x: number, y: number, page: {width: number; height: number}) {
    if (bitmap.width !== page.width || bitmap.height !== page.height) throw Error('Sprite page dimensions differ from manifest');
    if (x < 0 || y < 0 || x + width > bitmap.width || y + height > bitmap.height) throw Error('Sprite cells outside decoded page');
    const canvas =
        typeof OffscreenCanvas === 'undefined' ? Object.assign(document.createElement('canvas'), {width, height}) : new OffscreenCanvas(width, height);
    const context = canvas.getContext('2d', {willReadFrequently: true}) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
    if (!context) throw Error('Canvas 2D unavailable');
    try {
        context.imageSmoothingEnabled = false;
        context.drawImage(bitmap, x, y, width, height, 0, 0, width, height);
        return context.getImageData(0, 0, width, height).data;
    } finally {
        canvas.width = 0;
        canvas.height = 0;
    }
}
