import {
    DataArrayTexture,
    DataTexture,
    LinearFilter,
    LinearMipmapLinearFilter,
    Mesh,
    NoColorSpace,
    RepeatWrapping,
    SRGBColorSpace,
    type Object3D,
    type Texture
} from 'three';
import type {GLTF} from 'three/addons/loaders/GLTFLoader.js';
import {isRecord} from '../../forge/json.ts';
import {fetchPreviewAssets} from '../storage/model-cache.ts';
import {fetchSceneJson, type SceneLoadProgress} from './load-progress.ts';

/** What the native layered materials (Bark: native-bark-loader.ts, MLS: native-mls-loader.ts) share: their catalogs' file and source
 *  references, the KTX2 inputs they decode once per loader, and finding the glTF primitive a binding names. Each loader reports a
 *  failed check through its own `require`, which throws its own player-facing message. */
export type Require = (valid: unknown, message: string) => asserts valid;
export interface FileRef {
    path: string;
    sha256: string;
    bytes: number;
}
export interface SourceRef {
    file: string;
    pathId: string;
}
export interface PrimitiveBinding {
    node: number;
    primitive: number;
    sourceMesh: SourceRef;
    sourceRenderer: SourceRef;
}
export type TextureDecoder = (bytes: ArrayBuffer, resource?: string) => Promise<Texture>;

const digestPattern = /^[a-f0-9]{64}$/;
export const isDigest = (value: unknown): value is string => typeof value === 'string' && digestPattern.test(value);
export const isSourceRef = (value: unknown): value is SourceRef =>
    isRecord(value) &&
    typeof value.file === 'string' &&
    /^[\w.-]+\.assets$/.test(value.file) &&
    typeof value.pathId === 'string' &&
    /^-?\d+$/.test(value.pathId);
const isFileRef = (value: unknown): value is FileRef =>
    isRecord(value) &&
    typeof value.path === 'string' &&
    isDigest(value.sha256) &&
    typeof value.bytes === 'number' &&
    Number.isSafeInteger(value.bytes) &&
    value.bytes > 0 &&
    value.bytes <= 64 * 1024 * 1024;
/** A published KTX2 input, named by its own sha256. */
export const isTextureRef = (value: unknown): value is FileRef => isFileRef(value) && value.path === 'assets/textures/' + value.sha256 + '.ktx2';
export const isModelPath = (value: unknown): value is string => typeof value === 'string' && /^assets\/models\/[\w-]+\/(?:original|low)\.glb$/.test(value);
export const isPrimitiveBinding = (value: unknown): value is PrimitiveBinding =>
    isRecord(value) &&
    Number.isSafeInteger(value.node) &&
    Number(value.node) >= 0 &&
    Number.isSafeInteger(value.primitive) &&
    Number(value.primitive) >= 0 &&
    isSourceRef(value.sourceMesh) &&
    isSourceRef(value.sourceRenderer);

/** A catalog, fetched once per page (a failed fetch is retried by the next caller) and checked by `read`. */
export function catalogLoader<T>(path: string, read: (value: unknown) => T) {
    let request: Promise<T> | undefined;
    return async (progress?: SceneLoadProgress): Promise<T> => {
        const reused = !!request;
        request ??= fetchSceneJson(path, undefined, progress)
            .then(read)
            .catch(error => {
                request = undefined;
                throw error;
            });
        const result = await request;
        if (reused) progress?.cached(path);
        return result;
    };
}

/** A texture input is published under its own sha256 (assets/textures/<sha256>.ktx2), so a changed file is a new address and
 *  the browser only checks the size (the publication checked the bytes). An input not named that way is refused. */
const inputAddress = (file: FileRef) => '/' + file.path;
async function readFile(file: FileRef, require: Require, signal?: AbortSignal, progress?: SceneLoadProgress): Promise<ArrayBuffer> {
    require(file.path.split('/').at(-1)?.split('.')[0] === file.sha256, 'input is not content-addressed');
    const address = inputAddress(file);
    progress?.plan(address, file.bytes);
    progress?.setPhase('textures');
    let bytes: ArrayBuffer;
    if (progress) {
        const fetched = (await fetchPreviewAssets([address], signal, progress)).get(new URL(address, location.href).href);
        require(fetched, 'input unavailable');
        bytes = fetched;
    } else {
        const response = await fetch(address, {signal, cache: 'force-cache'});
        require(response.ok, 'input unavailable');
        bytes = await response.arrayBuffer();
    }
    signal?.throwIfAborted();
    require(bytes.byteLength === file.bytes, 'input size mismatch');
    return bytes;
}

// A loader is tied to one renderer/transcoder format. Decode each native input once for that
// loader; per-model Texture clones share image data but retain independent disposal lifetimes.
const decodedInputs = new WeakMap<TextureDecoder, Map<string, Promise<Texture>>>();
const textureFiles = new WeakMap<Texture['source'], Readonly<{path: string; bytes: number}>>();
/** The published file a native material's texture came from (for the texture statistics of a model page). */
export function nativeTextureFile(texture: Texture): Readonly<{path: string; bytes: number}> | undefined {
    return textureFiles.get(texture.source);
}
/** KTX2Loader returns a layered file stored uncompressed (the encoder's lossless fallback) as a 2D DataTexture whose data holds every
 *  layer; a layered input is drawn as an array texture of those layers. */
function layered(texture: Texture, layers: number, require: Require): Texture {
    if (layers < 2 || !(texture instanceof DataTexture)) return texture;
    const {data, width, height} = texture.image;
    require(data instanceof Uint8Array && data.buffer instanceof ArrayBuffer && data.length === width * height * 4 * layers, 'layered input size mismatch');
    const value = new DataArrayTexture(data as Uint8Array<ArrayBuffer>, width, height, layers);
    value.format = texture.format;
    value.type = texture.type;
    value.minFilter = LinearMipmapLinearFilter;
    value.magFilter = LinearFilter;
    value.generateMipmaps = true;
    value.needsUpdate = true;
    texture.dispose();
    return value;
}
function decodedTexture(file: FileRef, decode: TextureDecoder, require: Require, signal?: AbortSignal, progress?: SceneLoadProgress): Promise<Texture> {
    let cache = decodedInputs.get(decode);
    if (!cache) {
        cache = new Map();
        decodedInputs.set(decode, cache);
    }
    let pending = cache.get(file.path);
    const reused = !!pending;
    if (!pending) {
        pending = readFile(file, require, signal, progress)
            .then(async bytes => {
                // The decoder takes the bytes over; the layer count is read first.
                const layers = new DataView(bytes).getUint32(32, true);
                return layered(await decode(bytes, '/' + file.path), layers, require);
            })
            .catch(error => {
                cache!.delete(file.path);
                throw error;
            });
        cache.set(file.path, pending);
    }
    return pending.then(value => {
        if (reused) progress?.cached(inputAddress(file));
        else progress?.settle(inputAddress(file));
        return value;
    });
}

/** One model's native textures: each input decoded once, cloned per model with its colour space and repeat wrapping; `dispose`
 *  releases the clones when the model is refused. */
export function modelTextures(decode: TextureDecoder, require: Require, signal?: AbortSignal, progress?: SceneLoadProgress) {
    const textures = new Map<string, Promise<Texture>>(),
        owned = new Set<Texture>();
    return {
        get(ref: FileRef, colour: boolean): Promise<Texture> {
            const key = ref.path + ':' + colour;
            if (!textures.has(key))
                textures.set(
                    key,
                    decodedTexture(ref, decode, require, signal, progress).then(source => {
                        const value = source.clone();
                        owned.add(value);
                        textureFiles.set(value.source, {path: ref.path, bytes: ref.bytes});
                        value.colorSpace = colour ? SRGBColorSpace : NoColorSpace;
                        value.wrapS = value.wrapT = RepeatWrapping;
                        value.flipY = false;
                        value.needsUpdate = true;
                        return value;
                    })
                );
            return textures.get(key)!;
        },
        async dispose() {
            await Promise.allSettled(textures.values());
            for (const value of owned) value.dispose();
        }
    };
}

/** Only published native models get a native material: an uploaded model owns its glTF materials, and a matching name alone does
 *  not make it a native model. */
export const isPublishedModel = (address: URL) => address.origin === location.origin && address.pathname.startsWith('/assets/models/');

function matchesSource(value: unknown, expected: SourceRef) {
    return isRecord(value) && value.file === expected.file && String(value.pathId) === expected.pathId;
}
function nodeIndex(gltf: GLTF, object: Object3D): number | undefined {
    for (let cursor: Object3D | null = object; cursor; cursor = cursor.parent) {
        const node = gltf.parser.associations.get(cursor)?.nodes;
        if (node !== undefined) return node;
    }
    return undefined;
}
function primitiveIndex(gltf: GLTF, object: Object3D): number | undefined {
    // GLTFLoader records the primitive index, but the installed declaration only lists mesh IDs.
    const association: unknown = gltf.parser.associations.get(object);
    return isRecord(association) && typeof association.primitives === 'number' ? association.primitives : undefined;
}
/** The glTF primitive a binding names, when its node still carries the binding's native mesh and renderer. */
export function boundMesh(gltf: GLTF, candidates: readonly Mesh[], binding: PrimitiveBinding, require: Require): Mesh {
    const matching = candidates.filter(mesh => nodeIndex(gltf, mesh) === binding.node && primitiveIndex(gltf, mesh) === binding.primitive);
    require(matching.length === 1, 'primitive not found');
    const metadata: unknown = gltf.parser.json.nodes?.[binding.node]?.extras;
    require(isRecord(metadata) &&
        matchesSource(metadata.sourceMesh, binding.sourceMesh) &&
        matchesSource(metadata.sourceRenderer, binding.sourceRenderer), 'native mesh or renderer identity mismatch');
    return matching[0]!;
}

/** The meshes of a parsed model drawn with a material whose name is in `names`. */
export function meshesWithMaterial(gltf: GLTF, names: ReadonlySet<string>): Mesh[] {
    const found: Mesh[] = [];
    gltf.scene.traverse(object => {
        if (object instanceof Mesh && (Array.isArray(object.material) ? object.material : [object.material]).some(material => names.has(material.name)))
            found.push(object);
    });
    return found;
}
