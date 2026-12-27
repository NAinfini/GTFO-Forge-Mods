import {BufferAttribute, MeshStandardMaterial, type Mesh} from 'three';
import type {GLTF} from 'three/addons/loaders/GLTFLoader.js';
import {isFiniteNumber, isRecord} from '../../forge/json.ts';
import {formatVersion} from '../../forge/forge-version.ts';
import {t} from '../i18n/i18n.ts';
import type {SceneLoadProgress} from './load-progress.ts';
import {NativeMlsMaterial} from './native-mls-material.ts';
import {
    boundMesh,
    catalogLoader,
    isDigest,
    isModelPath,
    isPrimitiveBinding,
    isPublishedModel,
    isSourceRef,
    isTextureRef,
    meshesWithMaterial,
    modelTextures,
    type FileRef,
    type PrimitiveBinding,
    type TextureDecoder
} from './native-material-inputs.ts';

interface MlsRecipe {
    id: string;
    name: string;
    layerSource: 'vertex' | 'fixed';
    fixedLayer: number;
    tileRate: number;
    blendOffset: number;
    blendExponent: number;
    heightBlend: number;
    metallic: number;
    glossiness: number;
    color: [number, number, number, number];
    base: Record<'albedo' | 'mask' | 'normal' | 'height', FileRef>;
}
interface MlsBinding extends PrimitiveBinding {
    material: string;
    /** What the published `_UNITY_COLOR` R is multiplied by to give the native (0-1) R; absent for a fixed layer. */
    colorScale?: number;
}
interface MlsCatalog {
    layers: {albedo: FileRef; normal: FileRef; height: FileRef; slices: Int32Array; blend: Float32Array};
    materials: Map<string, MlsRecipe>;
    names: Set<string>;
    models: Map<string, MlsBinding[]>;
}

// The layer index of MLS_VCOL_INDEX is its Unity vertex colour R, published as the custom attribute `_UNITY_COLOR`
// (Tools/Models/vertex_colors.py); GLTFLoader names a custom attribute in lower case.
const colorAttribute = '_unity_color',
    sliceCount = 60;
function requireValue(valid: unknown, message: string): asserts valid {
    if (!valid) throw new Error(t('webgl.roomMaterialUnavailable'), {cause: message});
}
const numbers = (value: unknown, count: number): value is number[] =>
    Array.isArray(value) && value.length === count && value.every(item => isFiniteNumber(item));
const baseMaps = ['albedo', 'mask', 'normal', 'height'] as const;
const isRecipe = (row: unknown): row is MlsRecipe =>
    isRecord(row) &&
    typeof row.id === 'string' &&
    typeof row.name === 'string' &&
    isSourceRef(row.source) &&
    isRecord(row.source) &&
    isDigest(row.source.sha256) &&
    (row.layerSource === 'vertex' || row.layerSource === 'fixed') &&
    [row.fixedLayer, row.tileRate, row.blendOffset, row.blendExponent, row.heightBlend, row.metallic, row.glossiness].every(isFiniteNumber) &&
    numbers(row.color, 4) &&
    isRecord(row.base) &&
    baseMaps.every(key => isTextureRef((row.base as Record<string, unknown>)[key]));

function readCatalog(value: unknown): MlsCatalog {
    requireValue(
        isRecord(value) && value.schemaVersion === formatVersion && isRecord(value.layerSet) && Array.isArray(value.materials) && Array.isArray(value.models),
        'invalid catalog'
    );
    const set = value.layerSet;
    requireValue(
        isTextureRef(set.albedo) &&
            isTextureRef(set.normal) &&
            isTextureRef(set.height) &&
            Array.isArray(set.slices) &&
            set.slices.length === sliceCount &&
            set.slices.every(slice => Number.isSafeInteger(slice) && slice >= -1) &&
            numbers(set.blend, sliceCount),
        'invalid layer set'
    );
    const recipes = value.materials.filter(isRecipe);
    requireValue(recipes.length === value.materials.length && recipes.length > 0, 'invalid material inputs');
    const materials = new Map(recipes.map(row => [row.id, row]));
    requireValue(materials.size === recipes.length, 'duplicate material');
    const models = new Map<string, MlsBinding[]>();
    for (const row of value.models) {
        requireValue(
            isRecord(row) && isModelPath(row.path) && !models.has(row.path) && Array.isArray(row.bindings) && row.bindings.length > 0,
            'invalid model'
        );
        const bindings = row.bindings.filter(
            (binding): binding is MlsBinding =>
                isPrimitiveBinding(binding) &&
                isRecord(binding) &&
                typeof binding.material === 'string' &&
                materials.has(binding.material) &&
                (materials.get(binding.material)!.layerSource === 'vertex'
                    ? binding.colorScale === 1 || binding.colorScale === 1 / 255
                    : binding.colorScale === undefined)
        );
        requireValue(
            bindings.length === row.bindings.length && new Set(bindings.map(binding => binding.node + ':' + binding.primitive)).size === bindings.length,
            'invalid model bindings'
        );
        models.set(row.path, bindings);
    }
    return {
        layers: {albedo: set.albedo, normal: set.normal, height: set.height, slices: Int32Array.from(set.slices), blend: Float32Array.from(set.blend)},
        materials,
        names: new Set(recipes.map(row => row.name)),
        models
    };
}
const catalog = catalogLoader('/data/catalogs/native-mls-materials.json', readCatalog);

/** The layer index each vertex of a bound primitive draws: its colour R x 20, or the material's fixed index. */
function layerIndices(mesh: Mesh, recipe: MlsRecipe, binding: MlsBinding): Float32Array {
    const count = mesh.geometry.getAttribute('position').count;
    if (recipe.layerSource === 'fixed') return new Float32Array(count).fill(recipe.fixedLayer);
    const color = mesh.geometry.getAttribute(colorAttribute);
    requireValue(color && color.count === count, 'missing native layer colour');
    const layers = Float32Array.from({length: count}, (_, index) => color.getX(index) * binding.colorScale! * 20);
    requireValue(
        layers.every(layer => layer >= 0 && layer <= 20 + 1e-4),
        'invalid native layer colour'
    );
    return layers;
}

/** GTFO's multi-layer room surface (GTFO/Standard (MLS)) for the published primitives its catalog binds, verified against their
 *  native mesh and renderer. Primitives the catalog does not bind (no native source, no layer colour) keep their glTF material. */
export async function applyNativeMlsMaterials(
    gltf: GLTF,
    url: string,
    decode: TextureDecoder,
    signal?: AbortSignal,
    progress?: SceneLoadProgress
): Promise<void> {
    const address = new URL(url, location.href);
    if (!isPublishedModel(address)) return;
    const data = await catalog(progress);
    signal?.throwIfAborted();
    const bindings = data.models.get(address.pathname.slice(1));
    if (!bindings) return;
    const candidates = meshesWithMaterial(gltf, data.names),
        textures = modelTextures(decode, requireValue, signal, progress),
        ownedMaterials = new Set<NativeMlsMaterial>(),
        replacements: Array<{mesh: Mesh; material: NativeMlsMaterial; layers: Float32Array}> = [];
    try {
        const [albedo, normal, height] = await Promise.all([
            textures.get(data.layers.albedo, true),
            textures.get(data.layers.normal, false),
            textures.get(data.layers.height, false)
        ]);
        for (const binding of bindings) {
            const recipe = data.materials.get(binding.material)!,
                mesh = boundMesh(gltf, candidates, binding, requireValue),
                source = mesh.material;
            requireValue(source instanceof MeshStandardMaterial && source.name === recipe.name, 'material identity mismatch');
            requireValue(mesh.geometry.getAttribute('uv'), 'missing native UV');
            const layers = layerIndices(mesh, recipe, binding);
            const [baseAlbedo, mask, baseNormal, baseHeight] = await Promise.all(baseMaps.map(key => textures.get(recipe.base[key], key === 'albedo')));
            const material = new NativeMlsMaterial(source, {
                base: {albedo: baseAlbedo!, mask: mask!, normal: baseNormal!, height: baseHeight!},
                layers: {albedo, normal, height, slices: data.layers.slices, blend: data.layers.blend},
                tileRate: recipe.tileRate,
                blendOffset: recipe.blendOffset,
                blendExponent: recipe.blendExponent,
                heightBlend: recipe.heightBlend,
                metallic: recipe.metallic,
                glossiness: recipe.glossiness,
                color: recipe.color
            });
            ownedMaterials.add(material);
            replacements.push({mesh, material, layers});
        }
        signal?.throwIfAborted();
        const originals = new Set<MeshStandardMaterial>();
        for (const row of replacements) {
            originals.add(row.mesh.material as MeshStandardMaterial);
            row.mesh.geometry.setAttribute('mlsLayer', new BufferAttribute(row.layers, 1));
            row.mesh.material = row.material;
        }
        for (const original of originals) original.dispose();
    } catch (error) {
        for (const material of ownedMaterials) material.dispose();
        await textures.dispose();
        throw error;
    }
}
