import * as THREE from 'three';
import {base64ToBytes} from '../../forge/base64.ts';
import {customImageKey, readCustomImage, type CustomImage} from '../../forge/custom-image.ts';
import {previewImageSource, type PreviewImage} from '../../forge/map/map-preview-image.ts';
import {isRemovedResource, resourceState} from '../api/community-resources.ts';
import {t} from '../i18n/i18n.ts';
import {communityResourceData, ResourceRemovedError} from '../storage/resource-bytes.ts';

/** ForgeMap's centred quad, reflected across X into the published room frame.
 * Sprites/Default draws both sides. Bitmap rows start at the top, so V is inverted
 * here rather than relying on Texture.flipY (ignored for ImageBitmap uploads). */
export function imageBoardGeometry(size: readonly [number, number], pixels: Pick<CustomImage, 'width' | 'height'>): THREE.BufferGeometry {
    const fit = Math.min(size[0] / pixels.width, size[1] / pixels.height),
        w = (pixels.width * fit) / 2,
        h = (pixels.height * fit) / 2;
    return new THREE.BufferGeometry()
        .setAttribute('position', new THREE.Float32BufferAttribute([w, -h, 0, -w, -h, 0, -w, h, 0, w, h, 0], 3))
        .setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 1, 1, 1, 0, 0, 0], 2))
        .setIndex([0, 2, 1, 0, 3, 2]);
}

/** 只留引用的图片现取；先问状态，浏览器缓存里的字节不能让被删的图片继续显示。 */
async function communityPictureData(image: CustomImage): Promise<string> {
    const data = isRemovedResource(await resourceState(image.reference.id)) ? null : await communityResourceData('image', image.reference.id);
    if (!data) throw new ResourceRemovedError(t('sharedUi.resource.imageRemoved', {name: image.name}));
    return data;
}

interface ImageTexture {
    load: Promise<THREE.Texture>;
    retired: boolean;
    texture?: THREE.Texture;
    bitmap?: ImageBitmap;
}

/** One original-resolution decode per referenced image, shared by every board.
 * Retirement also closes an in-flight decode, so an old level cannot leak pixels. */
export class MapImageBoardTextures {
    private readonly images = new Map<string, ImageTexture>();

    retain(keys: ReadonlySet<string>): void {
        for (const [key, entry] of this.images)
            if (!keys.has(key)) {
                this.images.delete(key);
                entry.retired = true;
                entry.texture?.dispose();
                entry.bitmap?.close();
            }
    }

    load(input: CustomImage): Promise<THREE.Texture> {
        return this.decode(customImageKey(input.reference), async () => {
            const image = readCustomImage(input),
                data = image.data || (await communityPictureData(image));
            return {blob: new Blob([Uint8Array.from(base64ToBytes(data))]), width: image.width, height: image.height};
        });
    }

    /** A site-made preview picture: the published thumbnail or the board's own shot, decoded like an uploaded one. */
    loadPreview(key: string, preview: PreviewImage): Promise<THREE.Texture> {
        return this.decode(key, async () => {
            const response = await fetch(previewImageSource(preview));
            if (!response.ok) throw Error('Preview picture unavailable: ' + response.status);
            return {blob: await response.blob(), width: preview.width, height: preview.height};
        });
    }

    /** One decode per key: the picture's bytes at the size it was saved with, as an unfiltered, unmipmapped sRGB texture. */
    private decode(key: string, source: () => Promise<{blob: Blob; width: number; height: number}>): Promise<THREE.Texture> {
        const existing = this.images.get(key);
        if (existing) return existing.load;
        const entry: ImageTexture = {
            retired: false,
            load: Promise.resolve().then(async () => {
                const picture = await source();
                const bitmap = await createImageBitmap(picture.blob, {
                    imageOrientation: 'none',
                    premultiplyAlpha: 'none',
                    colorSpaceConversion: 'none'
                });
                if (entry.retired) {
                    bitmap.close();
                    throw new DOMException('Image board removed', 'AbortError');
                }
                if (bitmap.width !== picture.width || bitmap.height !== picture.height) {
                    bitmap.close();
                    throw Error('Image dimensions do not match the saved picture');
                }
                const texture = new THREE.Texture(bitmap);
                texture.colorSpace = THREE.SRGBColorSpace;
                texture.minFilter = THREE.LinearFilter;
                texture.magFilter = THREE.LinearFilter;
                texture.wrapS = THREE.ClampToEdgeWrapping;
                texture.wrapT = THREE.ClampToEdgeWrapping;
                texture.generateMipmaps = false;
                texture.flipY = false;
                texture.needsUpdate = true;
                entry.texture = texture;
                entry.bitmap = bitmap;
                return texture;
            })
        };
        this.images.set(key, entry);
        return entry.load;
    }

    dispose(): void {
        this.retain(new Set());
    }
}
