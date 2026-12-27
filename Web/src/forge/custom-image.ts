import {sha256Bytes} from './lib/hash.ts';
import type {ResourceReference} from './resource-contracts.ts';
import {validateResourceReference} from './resource-schema.ts';
import {runtimeFields} from './runtime-fields.ts';
import {base64ToBytes, bytesToBase64} from './base64.ts';

import {readResourceRights, type ResourceRights} from './resource-rights.ts';
import {errorMessage} from './json.ts';

export type CustomImageFormat = 'png' | 'jpeg' | 'webp';

/** A picture a work uses. A local upload carries its bytes in `data`; a community image and a published work carry an
 *  empty `data` and fetch the bytes by id when previewed or exported. */
export interface CustomImage {
    reference: ResourceReference;
    name: string;
    /** The community author's display name when the reference was written; a local upload has none. */
    author?: string;
    format: CustomImageFormat;
    width: number;
    height: number;
    bytes: number;
    /** Stated when the picture is shared to the community (`resource-rights.ts`); a local-only upload has none. */
    rights?: ResourceRights;
    /** Original uploaded PNG, JPEG or WebP bytes as base64. */
    data: string;
}

export const customImageLimits = {
    maxBytes: 4 * 1024 * 1024,
    maxTextureSize: 16_384,
    /** Total decoded pixels; the per-edge limit alone still allows a 16384x16384 decompression bomb. */
    maxPixels: 4096 * 4096,
    maxNameLength: 80
} as const;

type CustomImageRefusalCode =
    | 'image-empty'
    | 'image-format'
    | 'image-decode'
    | 'image-texture-too-large'
    | 'image-file-too-large'
    | 'image-name'
    | 'image-revision-mismatch'
    | 'image-dimensions'
    | 'image-data'
    | 'image-encode';

export class CustomImageError extends Error {
    readonly code: CustomImageRefusalCode;
    constructor(code: CustomImageRefusalCode, detail = '') {
        super(detail ? code + ': ' + detail : code);
        this.name = 'CustomImageError';
        this.code = code;
    }
}

function requireImage(ok: unknown, code: CustomImageRefusalCode, detail = ''): asserts ok {
    if (!ok) throw new CustomImageError(code, detail);
}

const imageIdPattern = /^image:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const base64Pattern = /^[A-Za-z0-9+/]*={0,2}$/;
const pngSignature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;

function base64ByteLength(value: string): number {
    if (value.length % 4 !== 0 || !base64Pattern.test(value)) return -1;
    const padding = value.endsWith('==') ? 2 : value.endsWith('=') ? 1 : 0;
    return (value.length / 4) * 3 - padding;
}

function base64Prefix(value: string): Uint8Array<ArrayBuffer> {
    const encoded = value.slice(0, 16),
        binary = atob(encoded),
        bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
    return bytes;
}

function detectImageFormat(bytes: Uint8Array): CustomImageFormat | undefined {
    if (bytes.length >= pngSignature.length && pngSignature.every((byte, index) => bytes[index] === byte)) return 'png';
    if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
    if (bytes.length >= 12 && String.fromCharCode(...bytes.subarray(0, 4)) === 'RIFF' && String.fromCharCode(...bytes.subarray(8, 12)) === 'WEBP')
        return 'webp';
    return undefined;
}

const mimeType = (format: CustomImageFormat) => (format === 'png' ? 'image/png' : format === 'jpeg' ? 'image/jpeg' : 'image/webp');

export interface DecodedCustomImage {
    width: number;
    height: number;
    source: CanvasImageSource;
    close?: () => void;
}
export type CustomImageDecoder = (bytes: Uint8Array, format: CustomImageFormat) => Promise<DecodedCustomImage>;
type CustomImagePngEncoder = (decoded: DecodedCustomImage) => Promise<Uint8Array>;

async function decodeInBrowser(bytes: Uint8Array, format: CustomImageFormat): Promise<DecodedCustomImage> {
    requireImage(typeof createImageBitmap === 'function', 'image-decode', 'createImageBitmap unavailable');
    const owned = Uint8Array.from(bytes),
        bitmap = await createImageBitmap(new Blob([owned], {type: mimeType(format)}), {imageOrientation: 'none'});
    return {width: bitmap.width, height: bitmap.height, source: bitmap, close: () => bitmap.close()};
}

async function decodeImage(bytes: Uint8Array, format: CustomImageFormat, decoder: CustomImageDecoder): Promise<DecodedCustomImage> {
    let decoded: DecodedCustomImage | undefined;
    try {
        decoded = await decoder(bytes, format);
        requireImage(Number.isSafeInteger(decoded.width) && Number.isSafeInteger(decoded.height) && decoded.width > 0 && decoded.height > 0, 'image-decode');
        requireImage(
            decoded.width <= customImageLimits.maxTextureSize &&
                decoded.height <= customImageLimits.maxTextureSize &&
                decoded.width * decoded.height <= customImageLimits.maxPixels,
            'image-texture-too-large',
            `${decoded.width}x${decoded.height}`
        );
        return decoded;
    } catch (error) {
        decoded?.close?.();
        if (error instanceof CustomImageError) throw error;
        throw new CustomImageError('image-decode', errorMessage(error));
    }
}

async function encodePngInBrowser(decoded: DecodedCustomImage): Promise<Uint8Array> {
    requireImage(typeof OffscreenCanvas !== 'undefined', 'image-encode', 'OffscreenCanvas unavailable');
    const canvas = new OffscreenCanvas(decoded.width, decoded.height),
        context = canvas.getContext('2d');
    requireImage(context, 'image-encode', '2d context unavailable');
    context.drawImage(decoded.source, 0, 0);
    const blob = await canvas.convertToBlob({type: 'image/png'});
    requireImage(blob.type === 'image/png' && blob.size > 0, 'image-encode');
    return new Uint8Array(await blob.arrayBuffer());
}

export async function imageBytesSha256(bytes: Uint8Array): Promise<string> {
    return sha256Bytes(bytes);
}

export async function createCustomImage(input: {name: string; bytes: Uint8Array}, decoder: CustomImageDecoder = decodeInBrowser): Promise<CustomImage> {
    const name = input.name.trim();
    requireImage(name.length > 0 && name.length <= customImageLimits.maxNameLength && !/[\u0000-\u001f\u007f]/.test(name), 'image-name');
    // The caller owns its buffer. Snapshot before the decoder yields so checked pixels, hash and stored bytes cannot diverge.
    const bytes = Uint8Array.from(input.bytes);
    requireImage(bytes.length > 0, 'image-empty');
    requireImage(bytes.length <= customImageLimits.maxBytes, 'image-file-too-large', String(bytes.length));
    const format = detectImageFormat(bytes);
    requireImage(format, 'image-format');
    const decoded = await decodeImage(bytes, format, decoder);
    try {
        const revision = await imageBytesSha256(bytes);
        return {
            reference: {id: 'image:' + crypto.randomUUID(), revision},
            name,
            format,
            width: decoded.width,
            height: decoded.height,
            bytes: bytes.length,
            data: bytesToBase64(bytes)
        };
    } finally {
        decoded.close?.();
    }
}

/** Synchronous shape and payload validation. Content hashes and browser decoding remain explicit asynchronous gates. */
export function readCustomImage(value: unknown): CustomImage {
    runtimeFields(value, ['reference', 'name', 'format', 'width', 'height', 'bytes', 'data'], 'custom image', ['author', 'rights']);
    validateResourceReference(value.reference);
    requireImage(imageIdPattern.test(value.reference.id), 'image-data', 'image id');
    const name = value.name;
    requireImage(
        typeof name === 'string' &&
            name.trim() === name &&
            name.length > 0 &&
            name.length <= customImageLimits.maxNameLength &&
            !/[\u0000-\u001f\u007f]/.test(name),
        'image-name'
    );
    const format = value.format;
    requireImage(format === 'png' || format === 'jpeg' || format === 'webp', 'image-format');
    const width = value.width,
        height = value.height;
    requireImage(Number.isSafeInteger(width) && Number.isSafeInteger(height) && (width as number) > 0 && (height as number) > 0, 'image-dimensions');
    requireImage(
        (width as number) <= customImageLimits.maxTextureSize &&
            (height as number) <= customImageLimits.maxTextureSize &&
            (width as number) * (height as number) <= customImageLimits.maxPixels,
        'image-texture-too-large',
        `${String(width)}x${String(height)}`
    );
    const bytes = value.bytes;
    requireImage(
        Number.isSafeInteger(bytes) && (bytes as number) > 0 && (bytes as number) <= customImageLimits.maxBytes,
        'image-file-too-large',
        String(bytes)
    );
    const stored = readResourceRights(value.rights),
        rights = stored ? {rights: stored} : {},
        data = value.data;
    // A reference-only row: the bytes belong to the community PNG resource.
    if (data === '') requireImage(format === 'png', 'image-format');
    else {
        requireImage(typeof data === 'string' && base64ByteLength(data) === bytes, 'image-data');
        requireImage(detectImageFormat(base64Prefix(data)) === format, 'image-format');
    }
    requireImage(value.author === undefined || typeof value.author === 'string', 'image-data', 'author');
    return {
        reference: {id: value.reference.id, revision: value.reference.revision},
        name,
        ...(typeof value.author === 'string' ? {author: value.author} : {}),
        format,
        width: Number(width),
        height: Number(height),
        bytes: Number(bytes),
        ...rights,
        data: data as string
    };
}

export function readCustomImages(value: unknown): CustomImage[] {
    requireImage(Array.isArray(value), 'image-data', 'image list');
    const images = value.map(image => readCustomImage(image));
    requireImage(new Set(images.map(image => image.reference.id)).size === images.length, 'image-data', 'duplicate image');
    return images;
}

/** Verifies that each stable revision is exactly the SHA-256 of its original uploaded bytes. */
export async function verifyCustomImages(images: readonly CustomImage[]): Promise<void> {
    for (const input of images) {
        const image = readCustomImage(input);
        if (image.data === '') continue;
        const revision = await imageBytesSha256(base64ToBytes(image.data));
        requireImage(revision === image.reference.revision, 'image-revision-mismatch', image.name);
    }
}

/** Where a page shows this picture from: its own bytes, or the community resource by id. */
export function imageDataUrl(input: CustomImage): string {
    const image = readCustomImage(input);
    return image.data === ''
        ? '/api/v1/community/images/' + encodeURIComponent(image.reference.id) + '/download'
        : `data:${mimeType(image.format)};base64,${image.data}`;
}

export function customImageKey(reference: ResourceReference): string {
    return reference.id + '\0' + reference.revision;
}

/** Returns package-ready PNG bytes. PNG uploads remain byte-identical; JPEG/WebP are drawn one-to-one without resizing. */
export async function exportCustomImagePng(
    input: CustomImage,
    decoder: CustomImageDecoder = decodeInBrowser,
    encoder: CustomImagePngEncoder = encodePngInBrowser
): Promise<Uint8Array> {
    const image = readCustomImage(input),
        bytes = base64ToBytes(image.data);
    requireImage((await imageBytesSha256(bytes)) === image.reference.revision, 'image-revision-mismatch', image.name);
    const decoded = await decodeImage(bytes, image.format, decoder);
    try {
        requireImage(decoded.width === image.width && decoded.height === image.height, 'image-dimensions', image.name);
        if (image.format === 'png') return bytes;
        let png: Uint8Array;
        try {
            png = await encoder(decoded);
        } catch (error) {
            if (error instanceof CustomImageError) throw error;
            throw new CustomImageError('image-encode', errorMessage(error));
        }
        requireImage(png.length > 0 && png.length <= customImageLimits.maxBytes && detectImageFormat(png) === 'png', 'image-encode');
        const checked = await decodeImage(png, 'png', decoder);
        try {
            requireImage(checked.width === image.width && checked.height === image.height, 'image-dimensions', image.name);
        } finally {
            checked.close?.();
        }
        return Uint8Array.from(png);
    } finally {
        decoded.close?.();
    }
}
