import {sha256Bytes} from '../lib/hash.ts';
import {reencodeAsPng} from '../lib/png-reencode.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {base64ToBytes} from '../base64.ts';
import type {ResourceReference} from '../resource-contracts.ts';
import {isRecord, errorMessage} from '../json.ts';

/** A board picture cut by the site from a 3D preview, so nothing is uploaded and no rights are declared.
 *  `vanilla-enemy` is the model library's published thumbnail of a native enemy. `work` is the preview shot the
 *  author's workshop saved with that work; the board carries its own copy so a downloaded level exports offline. */
export type PreviewImage = VanillaPreviewImage | WorkPreviewImage;
interface PreviewPixels {
    /** SHA-256 of the exact WebP bytes; a changed picture is a different version. */
    sha256: string;
    width: number;
    height: number;
}
export interface VanillaPreviewImage extends PreviewPixels {
    kind: 'vanilla-enemy';
    /** The native enemy's catalog id. */
    id: string;
    /** Published thumbnail path under assets/thumbnails. */
    thumbnail: string;
}
/** `digest` is the work's content stamp at the moment of the shot; a work edited since is a different version. */
export interface WorkPreviewImage extends PreviewPixels {
    kind: 'work';
    work: {kind: 'enemy'; id: string; digest: string};
    /** The shot's WebP bytes as base64. */
    data: string;
}
/** The shot an enemy work keeps with its own data. */
export interface WorkPreviewShot extends PreviewPixels {
    /** The work's content stamp when the shot was taken. */
    digest: string;
    data: string;
}

type PreviewImageRefusalCode =
    | 'preview-image-invalid'
    | 'preview-image-missing'
    | 'preview-image-stale'
    | 'preview-image-renderer-unavailable'
    | 'preview-image-convert';

export class PreviewImageError extends Error {
    readonly code: PreviewImageRefusalCode;
    constructor(code: PreviewImageRefusalCode, name: string, detail = '') {
        super(t('customImage.preview.error.' + code, {name}) + (detail ? ' (' + detail + ')' : ''));
        this.name = 'PreviewImageError';
        this.code = code;
    }
}

const maximumPixels = 16_384;
const maximumShotBytes = 1_000_000;
const hex64 = /^[a-f0-9]{64}$/;
const pixels = (value: Record<string, unknown>) =>
    typeof value.sha256 === 'string' &&
    hex64.test(value.sha256) &&
    Number.isSafeInteger(value.width) &&
    Number.isSafeInteger(value.height) &&
    (value.width as number) > 0 &&
    (value.height as number) > 0 &&
    (value.width as number) <= maximumPixels &&
    (value.height as number) <= maximumPixels;
const shotData = (value: unknown) =>
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= Math.ceil(maximumShotBytes / 3) * 4 &&
    value.length % 4 === 0 &&
    /^[A-Za-z0-9+/]*={0,2}$/.test(value);
const workId = (value: unknown) => typeof value === 'string' && value.trim() === value && value.length > 0 && value.length <= 160;

export function isWorkPreviewShot(value: unknown): value is WorkPreviewShot {
    return (
        isRecord(value) &&
        Object.keys(value).length === 5 &&
        pixels(value) &&
        typeof value.digest === 'string' &&
        hex64.test(value.digest) &&
        shotData(value.data)
    );
}

export function isPreviewImage(value: unknown): value is PreviewImage {
    if (!isRecord(value)) return false;
    if (value.kind === 'vanilla-enemy')
        return (
            Object.keys(value).length === 6 &&
            pixels(value) &&
            typeof value.id === 'string' &&
            /^[a-z0-9-]+$/.test(value.id) &&
            typeof value.thumbnail === 'string' &&
            /^assets\/thumbnails\/[a-z0-9-]+\.webp$/.test(value.thumbnail)
        );
    if (value.kind === 'work')
        return (
            Object.keys(value).length === 6 &&
            pixels(value) &&
            shotData(value.data) &&
            isRecord(value.work) &&
            Object.keys(value.work).length === 3 &&
            value.work.kind === 'enemy' &&
            workId(value.work.id) &&
            typeof value.work.digest === 'string' &&
            hex64.test(value.work.digest)
        );
    return false;
}

/** The board's `reference` for a preview picture is derived from its bytes, so it is the same shape the game reads
 *  for an uploaded picture and no second package format exists. */
export function previewImageReference(preview: Pick<PreviewImage, 'sha256'>): ResourceReference {
    const hex = preview.sha256;
    return {id: `image:${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`, revision: hex};
}

export function previewImageMatchesReference(preview: PreviewImage, reference: ResourceReference): boolean {
    const expected = previewImageReference(preview);
    return expected.id === reference.id && expected.revision === reference.revision;
}

/** Where a published thumbnail's bytes come from and how WebP becomes PNG. The browser supplies both, and
 *  an environment that has neither refuses instead of drawing a stand-in. */
export interface PreviewImageEnvironment {
    /** Resolves the file bytes or rejects when the file does not exist. */
    read(path: string): Promise<Uint8Array>;
    toPng(webp: Uint8Array): Promise<{png: Uint8Array; width: number; height: number}>;
}

const browserPreviewImageEnvironment: PreviewImageEnvironment = {
    async read(path) {
        const response = await fetch('/' + path, {cache: 'no-cache'});
        if (!response.ok) throw Error(String(response.status));
        return new Uint8Array(await response.arrayBuffer());
    },
    async toPng(webp) {
        if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas === 'undefined')
            throw new PreviewImageError('preview-image-renderer-unavailable', '');
        return reencodeAsPng(webp, 'image/webp');
    }
};

const environment = browserPreviewImageEnvironment;

const pngSignature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
/** `workId` → content stamp of the work as the export compiled it; a preview of a work in this map is judged against it. */
export type CurrentWorkStamps = ReadonlyMap<string, string>;

/** The package picture for one preview, checked against the version the board locked, at its own pixel size. The PNG
 *  bytes depend on the converter, so a preview's identity is its WebP hash plus this one-to-one conversion; the package
 *  file is named by the hash of the PNG bytes actually written. */
export async function exportPreviewImagePng(
    preview: PreviewImage,
    name: string,
    stamps: CurrentWorkStamps = new Map()
): Promise<{png: Uint8Array; sha256: string}> {
    if (!isPreviewImage(preview)) throw new PreviewImageError('preview-image-invalid', name);
    const env = environment;
    let webp: Uint8Array;
    if (preview.kind === 'work') {
        const current = stamps.get(preview.work.id);
        if (current !== undefined && current !== preview.work.digest) throw new PreviewImageError('preview-image-stale', name);
        try {
            webp = base64ToBytes(preview.data);
        } catch {
            throw new PreviewImageError('preview-image-invalid', name);
        }
    } else {
        try {
            webp = await env.read(preview.thumbnail);
        } catch (error) {
            throw new PreviewImageError('preview-image-missing', name, errorMessage(error));
        }
    }
    if ((await sha256Bytes(webp)) !== preview.sha256)
        throw new PreviewImageError(preview.kind === 'work' ? 'preview-image-invalid' : 'preview-image-stale', name);
    let converted: {png: Uint8Array; width: number; height: number};
    try {
        converted = await env.toPng(webp);
    } catch (error) {
        if (error instanceof PreviewImageError) throw new PreviewImageError(error.code, name);
        throw new PreviewImageError('preview-image-convert', name, errorMessage(error));
    }
    if (converted.width !== preview.width || converted.height !== preview.height) throw new PreviewImageError('preview-image-stale', name);
    if (converted.png.length < 24 || !pngSignature.every((byte, index) => converted.png[index] === byte))
        throw new PreviewImageError('preview-image-convert', name);
    return {png: converted.png, sha256: await sha256Bytes(converted.png)};
}

/** Locks the current published thumbnail of a catalog entry as a board picture. */
export async function lockVanillaPreview(entry: {id: string; thumbnail: string}, signal?: AbortSignal): Promise<VanillaPreviewImage> {
    const env = environment,
        webp = await env.read(entry.thumbnail);
    signal?.throwIfAborted();
    const {width, height} = await env.toPng(webp);
    const preview: VanillaPreviewImage = {kind: 'vanilla-enemy', id: entry.id, thumbnail: entry.thumbnail, sha256: await sha256Bytes(webp), width, height};
    if (!isPreviewImage(preview)) throw new PreviewImageError('preview-image-invalid', entry.id);
    return preview;
}

/** Copies a work's saved shot onto a board, tied to the content stamp the shot was taken at. */
export function workPreviewImage(work: {id: string}, shot: WorkPreviewShot): WorkPreviewImage {
    const preview: WorkPreviewImage = {
        kind: 'work',
        work: {kind: 'enemy', id: work.id, digest: shot.digest},
        sha256: shot.sha256,
        width: shot.width,
        height: shot.height,
        data: shot.data
    };
    if (!isPreviewImage(preview)) throw new PreviewImageError('preview-image-invalid', work.id);
    return preview;
}

/** Where the editor draws a preview: the published file, or the board's own shot. */
export const previewImageSource = (preview: PreviewImage) =>
    preview.kind === 'vanilla-enemy' ? '/' + preview.thumbnail : `data:image/webp;base64,${preview.data}`;
