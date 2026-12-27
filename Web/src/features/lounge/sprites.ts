import {Rectangle, Texture} from 'pixi.js';
import {SpritePageReader} from '../../forge/pixel/sprite-pages.ts';
import {
    pixelAssetRoot,
    pickSpriteFrame,
    frameAt,
    backCarryFrame,
    pieceFrame,
    vanitySlots,
    tierIndexFor,
    type SpriteRuntimeSet as SpriteSet,
    type SpriteFrame
} from '../../forge/pixel/sprite-manifest.ts';
import {
    guideOnlyBundle,
    loungeBaseSet,
    readSpriteBundle,
    readWardrobe,
    type LoungeSpriteManifest as SpriteManifest,
    type SpriteFileRef
} from '../../forge/pixel/sprite-bundles.ts';
import {fetchSpriteFile, fetchSpriteIndex} from '../../forge/pixel/sprite-loader.ts';
import {bodyActionGroups, groupClips, pickClip, type ArmedStance, type Motion} from './clip-groups.ts';
import {lieFits, posedClip, type Pose} from './pose.ts';
import {
    loungeEquipmentSlots,
    loungeVanitySlots,
    type LoungeAppearance,
    type LoungeBodyAction,
    type LoungeColorGroup,
    type LoungeColors,
    type LoungeEquipment,
    type LoungeEquipmentSelection,
    type LoungeEquipmentSlot,
    type LoungeVanitySlot
} from '../../forge/api-contract.ts';
import type {PairPlan} from './actors.ts';

export interface SpriteDraw {
    texture: Texture;
    anchorX: number;
    anchorY: number;
    /** World units (metres) per atlas pixel. */ scale: number;
    /** The atlas cell drawn. */ cell: SpriteFrame;
}

interface OutfitDefinition {
    sets: readonly string[];
    key: string;
}
interface CachedAtlas {
    texture: Texture;
    bitmap: ImageBitmap;
    bytes: number;
    outfit?: string;
}
export interface SpritePreview {
    src: string;
    width: number;
    height: number;
    sha256: string;
}

import {recolourPixels, type ColourOverrides} from './composition-pixels.ts';
import {CompositionQueue, CompositionClient, atlasVictims} from './composition-worker-client.ts';

type PublishedGearSelection = Extract<LoungeEquipmentSelection, {source: 'published'}>;
export type LoungeGearAssetMap = ReadonlyMap<string, string | null>;
export type LoungeGearSpriteKey = number | string;
/** The first selected rack slot is the one figure display; missing art never promotes a later selection. */
export function loungeDisplayedGearSlot(equipment: LoungeEquipment): LoungeEquipmentSlot | null {
    return loungeEquipmentSlots.find(slot => equipment[slot] !== null) ?? null;
}
export function loungeDisplayedGearSelection(equipment: LoungeEquipment): LoungeEquipmentSelection | null {
    const slot = loungeDisplayedGearSlot(equipment);
    return slot ? equipment[slot] : null;
}
/** Full public selection identity: a matching publication with another claimed base template cannot reuse its art. */
export const loungeGearWorkKey = (selection: PublishedGearSelection) => `${selection.publicationId}:${selection.baseGearId}`;
/** Stock art uses its stock id; a published work uses only the asset key derived from its checked public project. */
export function loungeGearSpriteKey(selection: LoungeEquipmentSelection | null, assets: LoungeGearAssetMap): LoungeGearSpriteKey | undefined {
    if (selection?.source === 'builtin') return selection.gearId;
    if (selection?.source === 'published') return assets.get(loungeGearWorkKey(selection)) ?? undefined;
    return undefined;
}
/** Local works are unverifiable; a published work becomes unavailable only after its lookup and manifest check settle. */
export function loungeGearWorkUnavailable(
    selection: LoungeEquipmentSelection | null,
    assets: LoungeGearAssetMap,
    displayAvailable: boolean | undefined
): boolean {
    if (selection?.source === 'local') return true;
    if (selection?.source !== 'published') return false;
    const key = loungeGearWorkKey(selection);
    return assets.has(key) && (!assets.get(key) || displayAvailable === false);
}

type PreviewSetIndex = Readonly<Record<string, {readonly kind: string; readonly actions: Readonly<Record<string, unknown>>} | undefined>>;
const enemyPreviewActions = ['walk', 'stand', 'hover', 'sleep'] as const;
/** Prefer a real locomotion loop, then the set's own idle/rest loop. */
function loungeEnemyPreviewAction(sets: PreviewSetIndex, assetKey: string): string | undefined {
    const set = sets[assetKey];
    if (set?.kind !== 'enemy') return undefined;
    return enemyPreviewActions.find(action => set.actions[action]) ?? Object.keys(set.actions)[0];
}
/** Resolve only this work's own enemy art; another enemy set is never a substitute for a missing asset key. */
function loungeEnemyPreviewSet(sets: PreviewSetIndex, assetKey: string): string | undefined {
    return loungeEnemyPreviewAction(sets, assetKey) ? assetKey : undefined;
}

/**
 * The published sprites the lounge draws from: every bundle but the guide's prisoners, and the wardrobe's item list. An item's
 * own pages and cells stay on the server until a figure wears it (`SpriteLibrary.outfit`). Null when nothing has been published.
 */
async function loadLoungeManifest(signal?: AbortSignal): Promise<SpriteManifest | null> {
    const index = await fetchSpriteIndex(signal);
    if (!index) return null;
    const names = Object.keys(index.bundles).filter(name => name !== guideOnlyBundle);
    const [wardrobe, ...documents] = await Promise.all([
        fetchSpriteFile(index.wardrobe, signal),
        ...names.map(name => fetchSpriteFile(index.bundles[name], signal))
    ]);
    // The figure is read first: held overlays take their feet from it.
    const order = names
        .map((name, i) => ({name, document: documents[i]}))
        .sort((a, b) => Number(index.bundles[b.name].sets.includes(loungeBaseSet)) - Number(index.bundles[a.name].sets.includes(loungeBaseSet)));
    const sets: SpriteManifest['sets'] = {};
    for (const {name, document} of order)
        Object.assign(
            sets,
            readSpriteBundle(document, id => sets[id], index.bundles[name].sets)
        );
    return {camera: index.camera, sets, items: readWardrobe(wardrobe), packs: index.packs};
}

const CHARACTER_SET = loungeBaseSet,
    ITEM_PREFIX = 'lounge-character-item-';
const layerSlots = vanitySlots as readonly LoungeVanitySlot[];
const itemSet = (item: string) => ITEM_PREFIX + item;
const dressable = (manifest: SpriteManifest) => manifest.sets[CHARACTER_SET]?.kind === 'character';
/** A wardrobe item: its whole set once read, until then the wardrobe's own entry (slot, public name, preview). */
const wardrobeItem = (manifest: SpriteManifest, id: string): {vanity?: SpriteSet['vanity']; preview?: SpriteSet['preview']} | undefined => {
    const set = manifest.sets[id];
    return set ? (set.kind === 'layer' && set.drawsOver === CHARACTER_SET ? set : undefined) : manifest.items?.[id];
};

/**
 * The source sets for a dressed figure: the one unclothed character base and one chosen item for each slot. Their array
 * order is only a stable input order for equal-depth pixels; it is not draw order. `SpriteLibrary.outfit` turns these
 * sources into one depth-composited figure. Every item is an ordinary wardrobe layer, including the four prisoners'
 * original pieces. Null means the base or one selected layer is unpublished; no substitute is drawn. An item that is
 * published but not read yet is still named here; `SpriteLibrary.outfit` waits for it.
 */
function outfitSets(manifest: SpriteManifest, appearance: LoungeAppearance): string[] | null {
    if (missingOutfitParts(manifest, appearance).length) return null;
    return [CHARACTER_SET, ...layerSlots.map(slot => itemSet(appearance.parts[slot]))];
}

/** Diagnose the same publication gate that drawing uses, without exposing asset paths to players. */
function missingOutfitParts(manifest: SpriteManifest, appearance: LoungeAppearance): ('body' | LoungeVanitySlot)[] {
    const missing: ('body' | LoungeVanitySlot)[] = dressable(manifest) ? [] : ['body'];
    for (const slot of layerSlots) if (wardrobeItem(manifest, itemSet(appearance.parts[slot]))?.vanity?.slot !== slot) missing.push(slot);
    return missing;
}

/** Every published wardrobe item, grouped by slot. Its public vanilla name comes from the rendered layer itself. */
export function vanityChoices(manifest: SpriteManifest | null): Record<LoungeVanitySlot, (readonly [string, string])[]> {
    const choices: Record<LoungeVanitySlot, [string, string][]> = {helmet: [], torso: [], legs: [], backpack: []};
    if (!manifest || !dressable(manifest)) return choices;
    for (const setId of new Set([...Object.keys(manifest.items ?? {}), ...Object.keys(manifest.sets)])) {
        const vanity = setId.startsWith(ITEM_PREFIX) ? wardrobeItem(manifest, setId)?.vanity : undefined;
        if (!vanity?.publicName) continue;
        choices[vanity.slot as LoungeVanitySlot].push([setId.slice(ITEM_PREFIX.length), vanity.publicName]);
    }
    for (const slot of loungeVanitySlots) choices[slot].sort((a, b) => a[1].localeCompare(b[1]));
    return choices;
}

async function recolour(bitmap: ImageBitmap, set: SpriteSet, colors: LoungeColors, overrides: ColourOverrides): Promise<ImageBitmap> {
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    try {
        const context = canvas.getContext('2d', {willReadFrequently: true});
        if (!context) throw Error('Canvas 2D unavailable');
        context.imageSmoothingEnabled = false;
        context.drawImage(bitmap, 0, 0);
        const image = context.getImageData(0, 0, canvas.width, canvas.height);
        if (!recolourPixels(image.data, set, colors, overrides)) return bitmap;
        context.putImageData(image, 0, 0);
        return await createImageBitmap(canvas, {premultiplyAlpha: 'none', colorSpaceConversion: 'none'});
    } finally {
        canvas.width = 0;
        canvas.height = 0;
    }
}

const changedColours = (set: SpriteSet, colors: LoungeColors | undefined) =>
    (set.palette ?? []).flatMap(slot => {
        const value = colors?.[slot.id as LoungeColorGroup];
        return value && value.toLowerCase() !== slot.base ? [slot.id + '=' + value.toLowerCase()] : [];
    });

/**
 * Sprites from the shared pixel manifest (Web/src/forge/pixel/sprite-manifest.ts). Pages load only when one of
 * their actions is drawn. A set that is not in the manifest is simply not drawn: the lounge never substitutes
 * a stand-in shape for a missing object.
 */
export class SpriteLibrary {
    private readonly hashes = new Map<string, string>();
    private readonly atlases = new Map<string, CachedAtlas>();
    private readonly textures = new Map<string, Texture>();
    private readonly retained = new Set<number>();
    private readonly requested = new Set<string>();
    private readonly compositionQueue = new CompositionQueue();
    private readonly composer = new CompositionClient(error => this.fail('composition-worker', error));
    private readonly warmed = new Set<string>();
    private readonly localOutfits = new Set<string>();
    private lastVisibleOutfits = new Set<string>();
    private metadataDirty = false;
    private composedBytes = 0;
    private atlasBytes = 0;
    private readonly composedBudget = 128 * 1024 * 1024;
    private readonly abort = new AbortController();
    private destroyed = false;
    private readonly pending = new Set<string>();
    private readonly failed = new Map<string, Error>();
    private readonly failedSets = new Set<string>();
    private readonly outfits = new Map<string, OutfitDefinition>();
    private readonly outfitIds = new Map<string, string>();
    private readonly usedOutfits = new Set<string>();
    private nextOutfitId = 1;
    private readonly itemLoads = new Set<string>();
    private readonly pages: SpritePageReader;
    /** `fetchItem` reads one wardrobe item's file; without it only the sets already in the manifest can be worn. */
    private constructor(
        readonly manifest: SpriteManifest,
        private readonly onLoaded: () => void,
        private readonly onFailure?: (error: Error) => void,
        private readonly fetchItem?: (ref: SpriteFileRef, signal: AbortSignal) => Promise<unknown>
    ) {
        this.pages = new SpritePageReader(manifest.packs, this.abort.signal);
        for (const set of Object.values(manifest.sets)) this.register(set);
        for (const item of Object.values(manifest.items ?? {})) this.hashes.set(item.preview.image, item.preview.sha256);
    }
    private register(set: SpriteSet) {
        if (set.preview) this.hashes.set(set.preview.image, set.preview.sha256);
        for (const tier of set.tiers)
            for (const page of tier.pages) for (const asset of [page, page.alert, page.depth]) if (asset) this.hashes.set(asset.image, asset.sha256);
    }
    /** Null when the manifest has not been published yet. */
    static async load(onLoaded: () => void, signal?: AbortSignal, onFailure?: (error: Error) => void): Promise<SpriteLibrary | null> {
        const manifest = await loadLoungeManifest(signal);
        return manifest && new SpriteLibrary(manifest, onLoaded, onFailure, fetchSpriteFile);
    }
    /** The appearance names a published body and four published items; an item's file may still be on its way. */
    publishes(appearance: LoungeAppearance): boolean {
        return outfitSets(this.manifest, appearance) !== null;
    }
    unavailableSet(id: string): boolean {
        return (!this.manifest.sets[id] && !this.manifest.items?.[id]) || this.failedSets.has(id);
    }
    /** The set is published but one of its files could not be read. */
    loadFailed(id: string): boolean {
        return this.failedSets.has(id);
    }
    unavailableOutfitParts(appearance: LoungeAppearance): ('body' | LoungeVanitySlot)[] {
        return [
            ...new Set([
                ...missingOutfitParts(this.manifest, appearance),
                ...(this.failedSets.has(CHARACTER_SET) ? ['body' as const] : []),
                ...layerSlots.filter(slot => this.failedSets.has(itemSet(appearance.parts[slot])))
            ])
        ];
    }
    /** Starts reading the item files an appearance wears, ahead of the first frame that draws it. */
    prefetch(appearance: LoungeAppearance): void {
        const sets = outfitSets(this.manifest, appearance);
        if (sets) this.itemsRead(sets);
    }
    /** True when every set is read; the ones that are not start loading. */
    private itemsRead(sets: readonly string[]): boolean {
        let read = true;
        for (const id of sets)
            if (!this.manifest.sets[id]) {
                read = false;
                this.requestItem(id);
            }
        return read;
    }
    private requestItem(id: string) {
        const item = this.manifest.items?.[id],
            key = 'item:' + id;
        if (!item || !this.fetchItem || this.destroyed || this.itemLoads.has(id) || this.failed.has(key)) return;
        this.itemLoads.add(id);
        void this.fetchItem(item.bundle, this.abort.signal)
            .then(document => {
                if (this.destroyed) return;
                const set = readSpriteBundle(document, base => this.manifest.sets[base], [id])[id];
                if (set.kind !== 'layer' || set.drawsOver !== CHARACTER_SET || set.vanity?.slot !== item.vanity.slot)
                    throw Error(`Wardrobe item ${id} does not match its wardrobe entry`);
                this.register(set);
                this.manifest.sets[id] = set;
                this.onLoaded();
            })
            .catch(reason => {
                if (!this.destroyed) this.fail(key, reason, [id]);
            })
            .finally(() => this.itemLoads.delete(id));
    }
    set(id: string): SpriteSet | undefined {
        const outfit = this.outfits.get(id);
        return outfit ? this.manifest.sets[outfit.sets[0]] : this.manifest.sets[id];
    }
    has(id: string, action?: string) {
        const set = this.set(id);
        return !!set && (!action || !!set.actions[action]);
    }
    /** This exact published work's drawable enemy set, or undefined when its own preview was not published. */
    enemyPreviewSet(assetKey: string) {
        return loungeEnemyPreviewSet(this.manifest.sets, assetKey);
    }
    enemyPreviewAction(assetKey: string) {
        return loungeEnemyPreviewAction(this.manifest.sets, assetKey);
    }
    /** The lounge's one pose carrier; the guide's four `prisoner-<id>` sets are separate. */
    characterSet(): string | undefined {
        return this.manifest.sets[CHARACTER_SET]?.kind === 'character' ? CHARACTER_SET : undefined;
    }
    /**
     * One synthetic set whose cells are the per-pixel depth composition of the base body and the four selected items.
     * The figure caller draws only this one finished body.
     */
    outfit(appearance: LoungeAppearance): string[] | null {
        const sets = outfitSets(this.manifest, appearance);
        if (!sets || !this.itemsRead(sets)) return null;
        const key = sets.join('\u001f') + '|' + sets.map(id => changedColours(this.manifest.sets[id], appearance.colors).join(',')).join(';'),
            known = this.outfitIds.get(key);
        if (known) {
            this.usedOutfits.add(known);
            return [known];
        }
        for (const setId of sets) {
            const set = this.manifest.sets[setId];
            for (const tier of set.tiers)
                for (const page of tier.pages) if (!page.depth) throw Error(`Sprite set ${setId} page ${page.image} has no depth image`);
        }
        const id = `@outfit-${this.nextOutfitId++}`;
        this.outfitIds.set(key, id);
        this.outfits.set(id, {sets, key});
        this.usedOutfits.add(id);
        this.metadataDirty = true;
        return [id];
    }
    /** The published preview image for one manifest set, ready for an image element. */
    preview(setId: string): SpritePreview | undefined {
        const preview = this.manifest.sets[setId]?.preview ?? this.manifest.items?.[setId]?.preview;
        return preview
            ? {src: `/${pixelAssetRoot}/${preview.image}?v=${preview.sha256}`, width: preview.width, height: preview.height, sha256: preview.sha256}
            : undefined;
    }
    /** The weapon-in-hand overlay drawn over the shared figure, when the pipeline rendered one for that gear. */
    heldSet(key: LoungeGearSpriteKey): string | undefined {
        const id = `held-character-${key}`,
            set = this.manifest.sets[id];
        return set?.kind === 'held' && set.drawsOver === CHARACTER_SET ? id : undefined;
    }
    /** The matching character stance actually published for a gun overlay. */
    heldStance(key: LoungeGearSpriteKey): ArmedStance | null {
        const id = this.heldSet(key);
        if (!id) return null;
        const set = this.manifest.sets[id];
        if (set?.actions['pistol-idle'] && set.actions['pistol-walk'] && set.actions['pistol-run']) return 'pistol';
        if (set?.actions['rifle-idle'] && set.actions['rifle-walk'] && set.actions['rifle-run']) return 'rifle';
        return null;
    }
    /** Food and drink held overlays rendered by the same pipeline as the character. */
    resourceSet(resource: 'food' | 'drink'): string | undefined {
        const id = `held-character-${resource}`,
            set = this.manifest.sets[id];
        return set?.kind === 'held' && set.drawsOver === CHARACTER_SET ? id : undefined;
    }
    /** The published fixed-size side-view icon shown beside a figure's name. */
    gearIcon(key: LoungeGearSpriteKey): SpriteDraw | null {
        const id = `gear-icon-${key}`,
            set = this.manifest.sets[id];
        if (set?.kind !== 'icon' || !set.actions.idle) return null;
        return this.draw(id, 'idle', 0, set.tiers[0].mapPxPerMetre, 0);
    }
    gearHeldAvailable(key: LoungeGearSpriteKey) {
        const id = this.heldSet(key),
            set = id ? this.manifest.sets[id] : undefined;
        return !!set && (!!this.heldStance(key) || !!set.actions['back-stand'] || !!set.actions['back-sit']);
    }
    /** Both required views of this exact weapon exist; partial art is not presented as a finished lounge display. */
    gearDisplayAvailable(key: LoungeGearSpriteKey) {
        const icon = this.manifest.sets[`gear-icon-${key}`];
        return this.gearHeldAvailable(key) && icon?.kind === 'icon' && !!icon.actions.idle;
    }
    /** Mark the visible working set without rerunning its preparation. */
    beginFrame() {
        this.retained.clear();
        this.requested.clear();
        this.usedOutfits.clear();
        this.localOutfits.clear();
    }
    useOutfit(setId: string, local: boolean) {
        this.usedOutfits.add(setId);
        if (local) this.localOutfits.add(setId);
    }
    retain(texture: Texture) {
        this.retained.add(texture.source.uid);
    }
    endFrame() {
        // Non-composed prop/overlay pages have their own small cold cache. Composed pages have a total cap.
        if (this.atlasBytes - this.composedBytes > 32 * 1024 * 1024) {
            let cold = 0;
            const pages = [...this.atlases].filter(([key, atlas]) => !atlas.outfit && !this.retained.has(atlas.texture.source.uid) && !this.requested.has(key));
            for (const [, atlas] of pages) cold += atlas.bytes;
            for (const [key, atlas] of pages) {
                if (cold <= 32 * 1024 * 1024) break;
                cold -= atlas.bytes;
                this.releaseAtlas(key, atlas);
            }
        }
        const changed = this.usedOutfits.size !== this.lastVisibleOutfits.size || [...this.usedOutfits].some(id => !this.lastVisibleOutfits.has(id));
        if (!changed && !this.metadataDirty) return;
        this.metadataDirty = false;
        this.lastVisibleOutfits = new Set(this.usedOutfits);
        for (const key of this.compositionQueue.cancel(key => this.usedOutfits.has(key.split('|')[0]))) this.pending.delete(key);
        for (const key of this.warmed) if (!this.usedOutfits.has(key.split('|')[0])) this.warmed.delete(key);
        const referenced = new Set(this.usedOutfits);
        for (const keys of [this.atlases.keys(), this.pending.keys(), this.requested.keys()])
            for (const key of keys) {
                const delimiter = key.indexOf('|');
                if (delimiter > 0) referenced.add(key.slice(0, delimiter));
            }
        for (const [id, outfit] of this.outfits) {
            if (referenced.has(id)) continue;
            this.outfits.delete(id);
            this.outfitIds.delete(outfit.key);
            const prefix = id + '|';
            for (const key of this.failed.keys()) if (key.startsWith(prefix)) this.failed.delete(key);
        }
    }
    private releaseAtlas(key: string, atlas: CachedAtlas) {
        for (const [frame, texture] of this.textures)
            if (texture.source === atlas.texture.source) {
                texture.destroy();
                this.textures.delete(frame);
            }
        atlas.texture.destroy(true);
        atlas.bitmap.close();
        this.atlases.delete(key);
        this.atlasBytes -= atlas.bytes;
        if (atlas.outfit) this.composedBytes -= atlas.bytes;
        this.metadataDirty = true;
    }
    destroy() {
        this.destroyed = true;
        this.abort.abort();
        this.compositionQueue.stop();
        this.composer.destroy();
        for (const [key, atlas] of this.atlases) this.releaseAtlas(key, atlas);
        this.outfits.clear();
        this.outfitIds.clear();
        this.usedOutfits.clear();
        this.failed.clear();
        this.failedSets.clear();
    }
    private cacheAtlas(key: string, bitmap: ImageBitmap, outfit?: string) {
        if (this.destroyed) {
            bitmap.close();
            return;
        }
        const previous = this.atlases.get(key);
        if (previous) this.releaseAtlas(key, previous);
        const texture = Texture.from(bitmap);
        texture.source.scaleMode = 'nearest';
        const bytes = bitmap.width * bitmap.height * 4;
        this.atlases.set(key, {texture, bitmap, bytes, outfit});
        this.atlasBytes += bytes;
        if (outfit) this.composedBytes += bytes;
        if (this.composedBytes > this.composedBudget) {
            const pages = new Map([...this.atlases].filter(([, page]) => !!page.outfit));
            for (const victim of atlasVictims(pages, (_key, page) => this.usedOutfits.has(page.outfit!), this.composedBudget))
                this.releaseAtlas(victim, this.atlases.get(victim)!);
        }
        this.onLoaded();
    }
    private atlasTexture(key: string): Texture | undefined {
        const atlas = this.atlases.get(key);
        if (!atlas) return;
        this.atlases.delete(key);
        this.atlases.set(key, atlas);
        this.retain(atlas.texture);
        return atlas.texture;
    }
    private fail(key: string, reason: unknown, sets: readonly string[] = [CHARACTER_SET]) {
        if (this.destroyed || this.failed.has(key)) return;
        const error = reason instanceof Error ? reason : Error(String(reason));
        for (const id of sets) this.failedSets.add(id);
        this.failed.set(key, error);
        console.error('Lounge sprite preparation failed', key, error);
        this.onFailure?.(error);
    }
    /** The exact two clips and measured relative placement for a server pair action. */
    pairPlan(pose: LoungeBodyAction['id'], seed: string): PairPlan | null {
        const set = this.manifest.sets[CHARACTER_SET];
        if (set?.kind !== 'character') return null;
        const proposer = pickClip(set, bodyActionGroups[pose], seed),
            pair = proposer && set.actions[proposer]?.pair;
        return proposer && pair ? {proposerClip: proposer, targetClip: pair.partner, offsetM: pair.offsetM, yawDeg: pair.yawDeg} : null;
    }
    /** Validate this response against the instance's manifest before its pixels can reach a decoder. */
    private async pageBlob(image: string): Promise<Blob> {
        const hash = this.hashes.get(image);
        if (!hash) throw Error('Sprite image absent from manifest: ' + image);
        return new Blob([await this.pages.read(image, hash)]);
    }
    /** A source page, decoded only after byte validation; the temporary hash array is no longer retained here. */
    private async page(image: string): Promise<ImageBitmap> {
        return createImageBitmap(await this.pageBlob(image), {premultiplyAlpha: 'none', colorSpaceConversion: 'none'});
    }
    /** One page as a texture, drawn in the art's own colours. Null until it has loaded. */
    private pageKey(setId: string, set: SpriteSet, image: string, colors?: LoungeColors) {
        const changed = changedColours(set, colors);
        return changed.length ? `${setId}|${image}|${changed.join(',')}` : image;
    }
    private pageTexture(setId: string, set: SpriteSet, image: string, overrides: ColourOverrides, colors?: LoungeColors): Texture | null {
        const changed = changedColours(set, colors),
            key = this.pageKey(setId, set, image, colors);
        if (this.failed.has(key)) return null;
        this.requested.add(key);
        const cached = this.atlasTexture(key);
        if (cached) return cached;
        if (this.pending.has(key)) return null;
        this.pending.add(key);
        void this.page(image)
            .then(async bitmap => {
                if (!changed.length) return bitmap;
                try {
                    const coloured = await recolour(bitmap, set, colors!, overrides);
                    if (coloured !== bitmap) bitmap.close();
                    return coloured;
                } catch (error) {
                    bitmap.close();
                    throw error;
                }
            })
            .then(
                bitmap => {
                    this.cacheAtlas(key, bitmap);
                    this.pending.delete(key);
                },
                reason => {
                    if (this.destroyed) {
                        this.pending.delete(key);
                        return;
                    }
                    this.pending.delete(key);
                    this.fail(key, reason, [setId]);
                }
            );
        return null;
    }
    /** The clip variant a prisoner's figure plays in a set where it rests or leans, and how far into it (see `posedClip`). */
    pose(
        setId: string,
        motion: Motion,
        now: number,
        localSeconds: number,
        rest: number,
        lean: number | null,
        feetLow: boolean,
        bed: readonly [number, number] | null
    ): Pose | null {
        const set = this.set(setId);
        return set ? posedClip(set, motion, now, localSeconds, rest, lean, feetLow, bed) : null;
    }
    /** At least one measured sleeping action fits this bed without crossing its sides or ends. */
    canSleep(bed: readonly [number, number] | null) {
        const set = this.manifest.sets[CHARACTER_SET];
        return !!bed && set?.kind === 'character' && groupClips(set, 'sleeping').some(name => lieFits(set, name, bed));
    }
    /**
     * The frame to draw for a set/action at a facing, scene zoom and time, or null when nothing can be drawn yet.
     * Without `tier` it asks for the zoom's own tier (starting its load) and, while that page is not ready, draws the
     * same action / facing / frame from the nearest tier already cached, at that tier's own world size, so a figure
     * never disappears during a zoom change. With `tier` it returns exactly that tier from the cache only and never
     * starts a load, so a caller can draw a body and its overlays at one common tier.
     */
    draw(setId: string, actionName: string, yaw: number, zoom: number, seconds: number, colors?: LoungeColors, tier?: number): SpriteDraw | null {
        const outfit = this.outfits.get(setId),
            set = this.set(setId),
            action = set?.actions[actionName];
        if (!set || !action) return null;
        // Below the smallest tier the smallest one is scaled down (the overview), so the query never asks for less.
        const wanted = pickSpriteFrame(set, actionName, {facingYaw: yaw, mapPxPerMetre: Math.max(zoom, set.tiers[0].mapPxPerMetre), timeSeconds: seconds});
        if (!wanted) return null;
        if (tier !== undefined)
            return action.cells[tier]
                ? this.cachedDraw(setId, outfit, set, actionName, frameAt(set, actionName, tier, wanted.direction, wanted.frame), colors)
                : null;
        const draw = outfit ? this.outfitCellDraw(setId, outfit, actionName, wanted, colors) : this.cellDraw(setId, set, wanted, colors);
        if (draw) return draw;
        for (const other of this.otherTiers(set, wanted.tier)) {
            if (!action.cells[other]) continue;
            const cached = this.cachedDraw(setId, outfit, set, actionName, frameAt(set, actionName, other, wanted.direction, wanted.frame), colors);
            if (cached) return cached;
        }
        return null;
    }
    /** The tier a zoom draws, and every other tier of the set nearest first (the smaller one first at equal distance). */
    tierOrder(setId: string, zoom: number): {target: number; others: number[]} | null {
        const set = this.set(setId);
        if (!set) return null;
        const target = tierIndexFor(set, Math.max(zoom, set.tiers[0].mapPxPerMetre))!;
        return {target, others: this.otherTiers(set, target)};
    }
    private otherTiers(set: SpriteSet, tier: number) {
        return set.tiers
            .map((_, index) => index)
            .filter(index => index !== tier)
            .sort((a, b) => Math.abs(a - tier) - Math.abs(b - tier) || a - b);
    }
    /** A cell whose page is already cached; it never starts a load. */
    private cachedDraw(
        setId: string,
        outfit: OutfitDefinition | undefined,
        set: SpriteSet,
        actionName: string,
        cell: SpriteFrame,
        colors: LoungeColors | undefined
    ): SpriteDraw | null {
        if (outfit) return this.outfitTextureDraw(setId, outfit, cell, this.outfitPageKey(setId, outfit, actionName, cell.tier, cell.direction, colors));
        const page = this.atlasTexture(this.pageKey(setId, set, cell.image, colors));
        return page ? this.cellTextureDraw(setId, set, cell, page) : null;
    }
    private outfitCellDraw(
        setId: string,
        outfit: OutfitDefinition,
        actionName: string,
        cell: SpriteFrame,
        colors: LoungeColors | undefined
    ): SpriteDraw | null {
        const pageKey = this.outfitPageKey(setId, outfit, actionName, cell.tier, cell.direction, colors);
        this.requested.add(pageKey);
        this.requestComposition(setId, outfit, actionName, cell.tier, cell.direction, colors, this.localOutfits.has(setId) ? 0 : 1);
        return this.outfitTextureDraw(setId, outfit, cell, pageKey);
    }
    private outfitTextureDraw(setId: string, outfit: OutfitDefinition, cell: SpriteFrame, pageKey: string): SpriteDraw | null {
        const page = this.atlasTexture(pageKey);
        if (!page) return null;
        const key = `${pageKey}|${cell.direction}|${cell.frame}`;
        let texture = this.textures.get(key);
        if (!texture) {
            texture = new Texture({source: page.source, frame: new Rectangle(cell.frame * cell.w, 0, cell.w, cell.h)});
            this.textures.set(key, texture);
        }
        return {
            texture,
            anchorX: cell.footX / cell.w,
            anchorY: cell.footY / cell.h,
            scale: 1 / this.manifest.sets[outfit.sets[0]].tiers[cell.tier].mapPxPerMetre,
            cell
        };
    }
    private outfitPageKey(setId: string, outfit: OutfitDefinition, action: string, tier: number, direction: number, colors: LoungeColors | undefined) {
        return (
            setId +
            '|' +
            action +
            '|' +
            tier +
            '|' +
            direction +
            '|' +
            outfit.sets.map(id => changedColours(this.manifest.sets[id], colors).join(',')).join(';')
        );
    }
    private requestComposition(
        setId: string,
        outfit: OutfitDefinition,
        action: string,
        tier: number,
        direction: number,
        colors: LoungeColors | undefined,
        priority: number
    ) {
        const key = this.outfitPageKey(setId, outfit, action, tier, direction, colors);
        if (this.destroyed || this.atlases.has(key) || this.failed.has(key)) return;
        if (this.pending.has(key)) {
            this.compositionQueue.promote(key, priority);
            return;
        }
        this.pending.add(key);
        this.compositionQueue.enqueue(key, priority, async () => {
            try {
                const register = Object.fromEntries(outfit.sets.map(id => [id, this.manifest.sets[id]]));
                const bitmap = await this.composer.compose({sets: outfit.sets, action, tier, direction, colors}, register);
                if (this.destroyed) {
                    bitmap.close();
                    return;
                }
                this.cacheAtlas(key, bitmap, setId);
            } catch (error) {
                if (!this.destroyed) this.fail(key, error, outfit.sets);
            } finally {
                this.pending.delete(key);
                this.metadataDirty = true;
            }
        });
    }
    /**
     * Prepare every standing and walking facing at the tier actually drawn. Another tier is read and composed only once a zoom draws
     * it; until then `draw` shows the nearest tier already cached, so a figure never disappears during a zoom change.
     */
    prepareOutfit(setId: string, colors: LoungeColors | undefined, stance: ArmedStance | null, heldId: string | undefined, local: boolean, zoom?: number) {
        const outfit = this.outfits.get(setId);
        if (!outfit) return;
        this.useOutfit(setId, local);
        const base = this.set(setId)!,
            tier = tierIndexFor(base, Math.max(zoom ?? base.tiers[0].mapPxPerMetre, base.tiers[0].mapPxPerMetre))!;
        const warmKey = setId + '|' + (stance ?? 'unarmed') + '|' + (heldId ?? '') + '|' + tier;
        if (this.warmed.has(warmKey)) return;
        for (const key of this.compositionQueue.cancel(key => !key.startsWith(setId + '|') || Number(key.split('|')[2]) === tier)) this.pending.delete(key);
        for (const key of this.warmed) if (key.startsWith(setId + '|')) this.warmed.delete(key);
        this.warmed.add(warmKey);
        // Running and one-shot actions are read when first drawn; until then the figure keeps its last drawn frame.
        const groups = ['standing-idle', 'walking', ...(stance ? [stance + '-idle', stance + '-walk'] : [])] as Parameters<typeof groupClips>[1][];
        for (const group of groups)
            for (const action of groupClips(base, group)) {
                for (let direction = 0; direction < base.actions[action].directions; direction++)
                    this.requestComposition(setId, outfit, action, tier, direction, colors, local ? 2 : 3);
                if (heldId && this.has(heldId, action)) this.draw(heldId, action, 0, base.tiers[tier].mapPxPerMetre, 0);
                const back = base.actions[action].back;
                if (heldId && back && this.has(heldId, back)) this.draw(heldId, back, 0, base.tiers[tier].mapPxPerMetre, 0);
            }
    }
    preparationPending() {
        return this.compositionQueue.size;
    }
    cacheStats() {
        const composed = [...this.atlases].filter(([key]) => key.startsWith('@outfit-'));
        return {
            pages: this.atlases.size,
            bytes: this.atlasBytes,
            composedPages: composed.length,
            composedBytes: this.composedBytes,
            composedBudget: this.composedBudget,
            sources: this.composer.stats(),
            pending: this.compositionQueue.size
        };
    }

    /**
     * The weapon carried on the back over a drawn character cell (`backCarryFrame`), with where its foot goes relative
     * to the character's foot in world units. Null when the action carries nothing on the back or the page is not loaded.
     */
    backCarry(setId: string, heldId: string, actionName: string, body: SpriteFrame, cachedOnly = false): (SpriteDraw & {x: number; y: number}) | null {
        const set = this.set(setId),
            held = this.set(heldId);
        if (!set || !held) return null;
        const carry = backCarryFrame(set, held, actionName, body.tier, body.direction, body.frame);
        if (!carry) return null;
        const draw = cachedOnly
            ? this.cachedDraw(heldId, undefined, held, set.actions[actionName].back!, carry.frame, undefined)
            : this.cellDraw(heldId, held, carry.frame);
        return draw && {...draw, x: carry.offsetX * draw.scale, y: carry.offsetY * draw.scale};
    }
    /** A prop piece drawn with a drawn cell of the whole prop (`pieceFrame`); null until its page has loaded. */
    piece(setId: string, whole: SpriteFrame, actionName: string, piece: string): SpriteDraw | null {
        const set = this.set(setId);
        return set?.actions[actionName]?.pieces?.[piece] ? this.cellDraw(setId, set, pieceFrame(set, whole, actionName, piece)) : null;
    }
    /** One exact atlas cell as a texture anchored at its foot; null until its page has loaded. */
    private cellDraw(setId: string, set: SpriteSet, cell: SpriteFrame, colors?: LoungeColors): SpriteDraw | null {
        const atlas = set.tiers[cell.tier].pages[cell.page];
        const page = this.pageTexture(setId, set, cell.image, atlas.colourOverrides ?? [], colors);
        return page && this.cellTextureDraw(setId, set, cell, page);
    }
    private cellTextureDraw(setId: string, set: SpriteSet, cell: SpriteFrame, page: Texture): SpriteDraw {
        const key = `${setId}|${cell.tier}|${page.uid}|${cell.x},${cell.y}`;
        let texture = this.textures.get(key);
        if (!texture) {
            texture = new Texture({source: page.source, frame: new Rectangle(cell.x, cell.y, cell.w, cell.h)});
            this.textures.set(key, texture);
        }
        return {texture, anchorX: cell.footX / cell.w, anchorY: cell.footY / cell.h, scale: 1 / set.tiers[cell.tier].mapPxPerMetre, cell};
    }
}
