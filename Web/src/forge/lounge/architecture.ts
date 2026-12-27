import {pixelAssetRoot} from '../pixel/sprite-manifest.ts';
import {SpritePageReader} from '../pixel/sprite-pages.ts';

/** Scene scales the architecture is baked at (px per metre): the overview and the close view. */
export const sceneTiers = [
    {id: 'overview', ppm: 22.5352},
    {id: 'close', ppm: 75.1174}
] as const;
export type SceneTierId = (typeof sceneTiers)[number]['id'];

/**
 * The lounge architecture, baked once at build time by Tools/Pixel/build-lounge-architecture.ts from the layout and the
 * published vanilla surface and door art. `architecture.json` in `loungeArchitectureFolder` is the one file fetched by a
 * fixed name; every image is a lossless WebP named by its content and checked against its sha256 before it is decoded.
 * Per tier: the floor and the ground around it as images placed in frame pixels, and every sortable piece (wall, stub,
 * glass, door part, shutter leaf) as a cell of an atlas page. Pieces keep their depth (depth.ts) and door step.
 */
export const loungeArchitectureFolder = 'architecture';
export const loungeArchitectureFile = 'architecture.json';
export const loungeArchitectureFormat = 'forge-lounge-architecture';

export interface ArchitectureImage {
    file: string;
    sha256: string;
    width: number;
    height: number;
}
export interface ArchitecturePiece {
    id: string;
    kind: 'wall' | 'stub' | 'glass' | 'door' | 'shutter';
    depth: number;
    door?: number;
    step?: number;
}
/** Where one piece sits: frame pixels x, y, its size, and the atlas page and pixel it is cut from. */
export type PiecePlace = readonly [x: number, y: number, w: number, h: number, atlas: number, ax: number, ay: number];
export interface ArchitectureTier {
    ppm: number;
    /** Frame pixel of the world origin, and the frame size. */
    ox: number;
    oy: number;
    w: number;
    h: number;
    floor: (ArchitectureImage & {x: number; y: number})[];
    atlases: ArchitectureImage[];
    /** One per piece, in the order of `LoungeArchitecture.pieces`. */
    places: PiecePlace[];
}
export interface LoungeArchitecture {
    format: typeof loungeArchitectureFormat;
    pieces: ArchitecturePiece[];
    tiers: Record<SceneTierId, ArchitectureTier>;
}

const kinds = new Set(['wall', 'stub', 'glass', 'door', 'shutter']);
const whole = (value: unknown, min = 0): value is number => Number.isSafeInteger(value) && (value as number) >= min;
const image = (value: unknown): value is ArchitectureImage => {
    const row = value as ArchitectureImage;
    return (
        typeof row === 'object' &&
        row !== null &&
        /^[a-z0-9-]+\.[0-9a-f]{12}\.webp$/.test(row.file) &&
        /^[0-9a-f]{64}$/.test(row.sha256) &&
        whole(row.width, 1) &&
        whole(row.height, 1)
    );
};

/** The published document, checked for shape and for every place lying inside its atlas page. */
export function readLoungeArchitecture(value: unknown): LoungeArchitecture {
    const doc = value as LoungeArchitecture;
    const fail = (detail: string): never => {
        throw Error('Invalid lounge architecture: ' + detail);
    };
    if (typeof doc !== 'object' || doc === null || doc.format !== loungeArchitectureFormat || !Array.isArray(doc.pieces)) fail('header');
    for (const piece of doc.pieces)
        if (
            typeof piece?.id !== 'string' ||
            !kinds.has(piece.kind) ||
            !Number.isFinite(piece.depth) ||
            (piece.door !== undefined && !whole(piece.door)) ||
            (piece.step !== undefined && !whole(piece.step))
        )
            fail('piece');
    for (const {id} of sceneTiers) {
        const tier = doc.tiers?.[id];
        if (!tier || !Number.isFinite(tier.ppm) || !whole(tier.w, 1) || !whole(tier.h, 1) || !Number.isFinite(tier.ox) || !Number.isFinite(tier.oy)) fail(id);
        if (!Array.isArray(tier.floor) || !tier.floor.every(row => image(row) && whole(row.x) && whole(row.y))) fail(id + ' floor');
        if (!Array.isArray(tier.atlases) || !tier.atlases.every(image)) fail(id + ' atlases');
        if (!Array.isArray(tier.places) || tier.places.length !== doc.pieces.length) fail(id + ' places');
        for (const place of tier.places) {
            const [x, y, w, h, atlas, ax, ay] = place,
                page = tier.atlases[atlas];
            if (place.length !== 7 || !Number.isSafeInteger(x) || !Number.isSafeInteger(y) || !whole(w, 1) || !whole(h, 1) || !whole(ax) || !whole(ay))
                fail(id + ' place');
            if (!page || ax + w > page.width || ay + h > page.height) fail(id + ' place outside its atlas');
        }
    }
    return doc;
}

export async function fetchLoungeArchitecture(signal?: AbortSignal): Promise<LoungeArchitecture> {
    const response = await fetch(`/${pixelAssetRoot}/${loungeArchitectureFolder}/${loungeArchitectureFile}`, {signal, cache: 'no-cache'});
    if (!response.ok) throw Error('Lounge architecture request failed: ' + response.status);
    return readLoungeArchitecture(await response.json());
}

/** One tier's decoded images: the floor images in `tier.floor` order, the atlas pages in `tier.atlases` order. */
export async function loadArchitectureTier(tier: ArchitectureTier, signal?: AbortSignal): Promise<{floor: ImageBitmap[]; atlases: ImageBitmap[]}> {
    const reader = new SpritePageReader({}, signal);
    const decode = async (row: ArchitectureImage) => {
        const bitmap = await createImageBitmap(new Blob([await reader.read(`${loungeArchitectureFolder}/${row.file}`, row.sha256)]), {
            premultiplyAlpha: 'premultiply',
            colorSpaceConversion: 'none'
        });
        if (bitmap.width !== row.width || bitmap.height !== row.height) {
            bitmap.close();
            throw Error('Lounge architecture image size mismatch: ' + row.file);
        }
        return bitmap;
    };
    const [floor, atlases] = await Promise.all([Promise.all(tier.floor.map(decode)), Promise.all(tier.atlases.map(decode))]);
    return {floor, atlases};
}
