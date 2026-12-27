import {
    pixelAssetRoot,
    spriteKinds,
    maxAtlasEdge,
    vanitySlots,
    type SpriteAction,
    type SpriteCells,
    type SpriteManifest,
    type SpriteRuntimeSet,
    type SpriteSet
} from './sprite-manifest.ts';
import {isRecord} from '../json.ts';

/**
 * Published sprite files, split so a page downloads only the sets it draws. Built by `pnpm ts Tools/Pixel/build-sprites.ts`
 * from the one validated manifest (`sprite-manifest.ts`); `--check` proves the files still say what that manifest says.
 *
 * - `sprites.json` is the index: the camera, the bundles (file, content hash, size, the set ids inside) and the wardrobe file.
 *   It is the only file fetched by a fixed name; every other file is named by its content and fetched with `?v=<sha256>`, so
 *   the server may cache it for a year. The index is a few kilobytes.
 * - A bundle is one file holding whole sets: all enemies, all props, the lounge figure and so on. The level guide reads the
 *   bundles that hold the sets a level draws; the lounge reads every bundle except the guide-only prisoners.
 * - The wardrobe lists every wearable item (slot, public name, preview image) and the bundle file that holds its pages and
 *   cells. A figure downloads only the items it wears.
 * - A pack holds every image of one bundle tier whose images together are small (`packs` in the index, see
 *   `Tools/Pixel/sprite-publication.ts`): one request instead of one per page. A packed image is not published on its own;
 *   `sprite-pages.ts` reads it out of its pack and still checks it against its own sha256.
 *
 * Inside a bundle a set looks like the manifest's set with three reductions: the feet of a held overlay or wardrobe item that
 * its base figure shares are left out, `colourOverrides` is one base64 string per page (see `encodeSpans`), and nothing else
 * differs. The reader below checks resource references and rendering bounds only; the build owns the cross-set rules.
 */

export const spriteIndexFile = `${pixelAssetRoot}/sprites.json`;
const version = '1.0.0';
export const spriteFormats = {index: 'forge-pixel-sprites', bundle: 'forge-pixel-bundle', wardrobe: 'forge-pixel-wardrobe'} as const;
/** The one lounge figure every wardrobe item and held overlay is drawn over. */
export const loungeBaseSet = 'lounge-character-base';
/** The bundle of the level guide's four prisoners; the lounge draws its own figure and never reads it. */
export const guideOnlyBundle = 'prisoners';

export interface SpriteFileRef {
    file: string;
    sha256: string;
    bytes: number;
}
export interface SpriteBundleRef extends SpriteFileRef {
    sets: string[];
}
/** Small pages of one bundle tier published as one file: each image's byte range inside it. The page keeps its own sha256 in the bundle. */
export interface SpritePackRef {
    file: string;
    sha256: string;
    bytes: number;
    images: Record<string, readonly [offset: number, length: number]>;
}
/** Packs by `<bundle>@<mapPxPerMetre>`. */
export type SpritePacks = Readonly<Record<string, SpritePackRef>>;
export interface SpriteIndex {
    camera: SpriteManifest['camera'];
    bundles: Record<string, SpriteBundleRef>;
    wardrobe: SpriteFileRef;
    packs: SpritePacks;
}
/** What the wardrobe shows before an item's own file arrives. */
export interface WardrobeItem {
    vanity: NonNullable<SpriteSet['vanity']>;
    preview: NonNullable<SpriteSet['preview']>;
    bundle: SpriteFileRef;
}
/** The lounge's sets: everything its bundles hold, plus the wardrobe items. `sets` gains an item's layer once its file is read. */
export interface LoungeSpriteManifest {
    camera: SpriteManifest['camera'];
    sets: Record<string, SpriteRuntimeSet>;
    items?: Record<string, WardrobeItem>;
    packs: SpritePacks;
}

type PublishedCells = Omit<SpriteCells, 'foot'> & {foot?: SpriteCells['foot']};
type PublishedPage = Omit<SpriteSet['tiers'][number]['pages'][number], 'colourOverrides'> & {colourOverrides?: string};
export type PublishedSet = Omit<SpriteSet, 'tiers' | 'actions'> & {
    tiers: (Omit<SpriteSet['tiers'][number], 'pages'> & {pages: PublishedPage[]})[];
    actions: Record<string, Omit<SpriteAction, 'cells'> & {cells: PublishedCells[]}>;
};
export interface SpriteBundleDocument {
    format: typeof spriteFormats.bundle;
    version: typeof version;
    sets: Record<string, PublishedSet>;
}
export interface SpriteIndexDocument {
    format: typeof spriteFormats.index;
    version: typeof version;
    camera: SpriteManifest['camera'];
    bundles: Record<string, SpriteBundleRef>;
    wardrobe: SpriteFileRef;
    packs?: Record<string, SpritePackRef>;
}
export interface WardrobeDocument {
    format: typeof spriteFormats.wardrobe;
    version: typeof version;
    items: Record<string, WardrobeItem>;
}
export const documentVersion = version;

// ---------------------------------------------------------------- colour spans
/**
 * A page's colour overrides are sorted, disjoint raster spans [start, length, palette index]. Published as the bytes
 * `varint(start - end of the previous span), varint(length - 1), index` per span, in base64. Decoded to a flat Uint32Array of
 * start, length, index triples; no array per span.
 */
export function encodeSpans(spans: readonly (readonly number[])[]): string {
    const bytes: number[] = [];
    let end = 0;
    const put = (value: number) => {
        while (value >= 128) {
            bytes.push((value % 128) + 128);
            value = Math.floor(value / 128);
        }
        bytes.push(value);
    };
    for (const [start, length, index] of spans) {
        if (!Number.isSafeInteger(start) || !Number.isSafeInteger(length) || start < end || length < 1 || !Number.isInteger(index) || index < 1 || index > 255)
            throw Error('Colour spans must be ordered, disjoint, positive and carry a palette index 1..255');
        put(start - end);
        put(length - 1);
        bytes.push(index);
        end = start + length;
    }
    let text = '';
    for (let at = 0; at < bytes.length; at += 8192) text += String.fromCharCode(...bytes.slice(at, at + 8192));
    return btoa(text);
}

function decodeSpans(text: string, pixels: number): Uint32Array {
    const bad = (): never => {
        throw Error('invalid colour spans');
    };
    const binary = atob(text),
        size = binary.length,
        flat = new Uint32Array(Math.floor(size / 3) * 3);
    let at = 0,
        end = 0,
        count = 0;
    const varint = (): number => {
        let value = 0,
            scale = 1;
        for (;;) {
            if (at >= size || scale > 2 ** 28) bad();
            const byte = binary.charCodeAt(at++);
            value += (byte & 127) * scale;
            if (byte < 128) return value;
            scale *= 128;
        }
    };
    while (at < size) {
        const start = end + varint(),
            length = varint() + 1;
        if (at >= size) bad();
        const index = binary.charCodeAt(at++);
        if (index < 1 || start + length > pixels) bad();
        flat[count++] = start;
        flat[count++] = length;
        flat[count++] = index;
        end = start + length;
    }
    return flat.slice(0, count);
}

// ---------------------------------------------------------------- readers
const positiveInt = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0;
const nonnegativeInt = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;
const imageName = /^[a-z0-9][a-z0-9.@-]*\.(?:png|webp)$/;
const fileName = /^sprites(?:\.[a-z0-9-]+)+\.json$/;
const packName = /^sprites(?:\.[a-z0-9-]+)+\.bin$/;
const digest = /^[0-9a-f]{64}$/;
const setId = /^[a-z0-9][a-z0-9-]*$/;
function asset(value: unknown): boolean {
    return isRecord(value) && typeof value.image === 'string' && imageName.test(value.image) && typeof value.sha256 === 'string' && digest.test(value.sha256);
}
function points(value: unknown, directions: number, frames: number): boolean {
    if (!Array.isArray(value) || value.length !== directions) return false;
    for (const row of value) {
        if (!Array.isArray(row) || row.length !== frames) return false;
        for (const point of row) if (!Array.isArray(point) || point.length !== 2 || !point.every(Number.isFinite)) return false;
    }
    return true;
}
function fileRef(value: unknown, what: string): SpriteFileRef {
    if (
        !isRecord(value) ||
        typeof value.file !== 'string' ||
        !fileName.test(value.file) ||
        typeof value.sha256 !== 'string' ||
        !digest.test(value.sha256) ||
        !positiveInt(value.bytes)
    )
        throw Error(`Invalid sprite file reference: ${what}`);
    return value as unknown as SpriteFileRef;
}
function header(value: unknown, format: string): Record<string, unknown> {
    if (!isRecord(value) || value.format !== format || value.version !== version) throw Error(`Unsupported ${format} format or version`);
    return value;
}

export function readSpriteIndex(value: unknown): SpriteIndex {
    const doc = header(value, spriteFormats.index);
    const camera = doc.camera;
    if (!isRecord(camera) || camera.projection !== 'orthographic' || camera.pitchDeg !== 60 || camera.yawDeg !== 45 || !isRecord(doc.bundles))
        throw Error('Invalid sprite index header');
    const owner = new Map<string, string>();
    for (const [name, bundle] of Object.entries(doc.bundles)) {
        fileRef(bundle, `bundle ${name}`);
        const sets = (bundle as {sets?: unknown}).sets;
        if (!/^[a-z0-9-]+$/.test(name) || !Array.isArray(sets) || !sets.length) throw Error(`Invalid sprite bundle ${name}`);
        for (const id of sets) {
            if (typeof id !== 'string' || !setId.test(id) || owner.has(id)) throw Error(`Sprite set ${String(id)} is listed by more than one bundle`);
            owner.set(id, name);
        }
    }
    fileRef(doc.wardrobe, 'wardrobe');
    const packs = doc.packs ?? {};
    if (!isRecord(packs)) throw Error('Invalid sprite packs');
    const packed = new Set<string>();
    for (const [name, pack] of Object.entries(packs)) {
        const invalid = Error(`Invalid sprite pack ${name}`);
        if (
            !/^[a-z0-9-]+@\d+(?:\.\d+)?$/.test(name) ||
            !isRecord(pack) ||
            typeof pack.file !== 'string' ||
            !packName.test(pack.file) ||
            typeof pack.sha256 !== 'string' ||
            !digest.test(pack.sha256) ||
            !positiveInt(pack.bytes) ||
            !isRecord(pack.images)
        )
            throw invalid;
        let end = 0;
        for (const [image, range] of Object.entries(pack.images)) {
            if (!imageName.test(image) || packed.has(image) || !Array.isArray(range) || range.length !== 2 || range[0] !== end || !positiveInt(range[1]))
                throw invalid;
            packed.add(image);
            end += range[1];
        }
        if (end !== pack.bytes) throw invalid;
    }
    return {
        camera: camera as unknown as SpriteIndex['camera'],
        bundles: doc.bundles as Record<string, SpriteBundleRef>,
        wardrobe: doc.wardrobe as SpriteFileRef,
        packs: packs as SpritePacks
    };
}

export function readWardrobe(value: unknown): Record<string, WardrobeItem> {
    const doc = header(value, spriteFormats.wardrobe);
    if (!isRecord(doc.items)) throw Error('Invalid sprite wardrobe');
    for (const [id, item] of Object.entries(doc.items)) {
        const fail = (detail: string): never => {
            throw Error(`Wardrobe item ${id}: ${detail}`);
        };
        if (!setId.test(id) || !isRecord(item)) fail('invalid item');
        const row = item as unknown as Record<string, unknown>,
            vanity = row.vanity,
            preview = row.preview;
        if (
            !isRecord(vanity) ||
            !(vanitySlots as readonly unknown[]).includes(vanity.slot) ||
            typeof vanity.publicName !== 'string' ||
            !vanity.publicName ||
            (vanity.persistentID !== undefined && !positiveInt(vanity.persistentID))
        )
            fail('invalid vanity');
        if (!asset(preview) || !positiveInt((preview as Record<string, unknown>).width) || !positiveInt((preview as Record<string, unknown>).height))
            fail('invalid preview');
        fileRef(row.bundle, `item ${id}`);
    }
    return doc.items as Record<string, WardrobeItem>;
}

/**
 * Reads one bundle file in place, once per load: checks versions, resource references and rendering bounds, turns each page's
 * span string into a Uint32Array and restores omitted feet by reference to the base figure (`baseOf`, or an earlier set of the
 * same bundle). `expected` names the sets the index promised; the bundle must hold exactly those.
 */
export function readSpriteBundle(
    value: unknown,
    baseOf: (id: string) => SpriteRuntimeSet | undefined,
    expected?: readonly string[]
): Record<string, SpriteRuntimeSet> {
    const doc = header(value, spriteFormats.bundle);
    if (!isRecord(doc.sets)) throw Error('Invalid sprite bundle');
    const sets = doc.sets as unknown as Record<string, SpriteRuntimeSet>,
        ids = Object.keys(sets);
    if (expected && (ids.length !== expected.length || expected.some(id => !sets[id])))
        throw Error(`Sprite bundle holds ${ids.join(', ')}, not the sets ${expected.join(', ')} its index names`);
    for (const [id, set] of Object.entries(sets)) {
        const fail = (detail: string): never => {
            throw Error(`Sprite set ${id}: ${detail}`);
        };
        if (
            !isRecord(set) ||
            !(spriteKinds as readonly unknown[]).includes(set.kind) ||
            !isRecord(set.actions) ||
            !Object.keys(set.actions).length ||
            !Array.isArray(set.tiers) ||
            !set.tiers.length
        )
            fail('invalid set');
        if (!isRecord(set.source) || !Array.isArray(set.source.models)) fail('missing source models');
        if (set.preview && (!asset(set.preview) || !positiveInt(set.preview.width) || !positiveInt(set.preview.height))) fail('invalid preview');
        for (const tier of set.tiers) {
            if (!isRecord(tier) || !Number.isFinite(tier.mapPxPerMetre) || tier.mapPxPerMetre <= 0 || !Array.isArray(tier.pages) || !tier.pages.length)
                fail('invalid tier');
            for (const page of tier.pages) {
                if (!asset(page) || !positiveInt(page.width) || !positiveInt(page.height) || page.width > maxAtlasEdge || page.height > maxAtlasEdge)
                    fail('invalid page');
                if ((page.depth && !asset(page.depth)) || (page.alert && !asset(page.alert))) fail('invalid auxiliary page');
                if ((id === loungeBaseSet || set.kind === 'layer') && page.depth?.encoding !== 'visibility-rank')
                    fail('requires visibility-rank depth encoding');
                const spans = page.colourOverrides as unknown;
                if (spans !== undefined) {
                    if (typeof spans !== 'string') fail('colour spans must be one string per page');
                    try {
                        page.colourOverrides = decodeSpans(spans as string, page.width * page.height);
                    } catch {
                        fail('invalid colour spans');
                    }
                }
            }
        }
        const base = set.drawsOver ? (baseOf(set.drawsOver) ?? sets[set.drawsOver]) : undefined;
        if (set.drawsOver && (!base || base.kind !== 'character')) fail('missing character base');
        for (const [name, action] of Object.entries(set.actions)) {
            if (
                !isRecord(action) ||
                !positiveInt(action.directions) ||
                !positiveInt(action.frames) ||
                !Array.isArray(action.cells) ||
                action.cells.length !== set.tiers.length
            )
                fail(`invalid action ${name}`);
            if (typeof action.loop !== 'boolean' || (action.frames === 1 ? action.fps !== null : !Number.isFinite(action.fps) || action.fps! <= 0))
                fail(`invalid timing ${name}`);
            for (let t = 0; t < action.cells.length; t++) {
                const cells = action.cells[t] as unknown as PublishedCells;
                if (
                    !isRecord(cells) ||
                    !nonnegativeInt(cells.page) ||
                    !nonnegativeInt(cells.x) ||
                    !nonnegativeInt(cells.y) ||
                    !positiveInt(cells.cellW) ||
                    !positiveInt(cells.cellH)
                )
                    fail(`invalid cells ${name}`);
                const page = set.tiers[t].pages[cells.page];
                if (!page || cells.x + cells.cellW * action.frames > page.width || cells.y + cells.cellH * action.directions > page.height)
                    fail(`cells outside page ${name}`);
                if (cells.foot === undefined) {
                    const inherited = base?.actions[name]?.cells[t]?.foot;
                    if (!inherited) fail(`missing inherited feet ${name}`);
                    cells.foot = inherited;
                } else if (!points(cells.foot, action.directions, action.frames)) fail(`invalid feet ${name}`);
                if (cells.back && !points(cells.back, action.directions, action.frames)) fail(`invalid back points ${name}`);
            }
        }
    }
    return sets;
}
