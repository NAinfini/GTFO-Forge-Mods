import {nativeBarkWeights, nativeBarkWeightsSha256} from './native-bark-weights.ts';
import {BufferAttribute, Color, MeshStandardMaterial, Texture, Vector2, type Mesh} from 'three';
import type {GLTF} from 'three/addons/loaders/GLTFLoader.js';
import {isRecord, isFiniteNumber} from '../../forge/json.ts';
import {t} from '../i18n/i18n.ts';
import {NativeBarkMaterial, type NativeBarkInputs} from './native-bark-material.ts';
import type {SceneLoadProgress} from './load-progress.ts';
import {formatVersion} from '../../forge/forge-version.ts';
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
    type SourceRef,
    type TextureDecoder
} from './native-material-inputs.ts';

interface BarkLayer {
    albedo: FileRef;
    normal: FileRef;
    scale: [number, number];
    offset: [number, number];
    desaturation: number;
    tint: [number, number, number];
}
interface BarkRecipe {
    id: string;
    name: string;
    source: SourceRef & {sha256: string};
    shader: SourceRef & {name: string; sha256: string};
    layers: [BarkLayer, BarkLayer, BarkLayer];
    smoothness: [FileRef, FileRef];
}
interface BarkBinding extends PrimitiveBinding {
    material: string;
    weightScale: number;
    /** nativeBarkWeightsSha256 of the layer weights, verified against the game mesh by Tools/Models/build-native-bark-materials.ts. */
    weightsSha256: string;
}
interface BarkModel {
    path: string;
    bindings: BarkBinding[];
}
interface UnsupportedBarkModel extends PrimitiveBinding {
    path: string;
    reason: 'missing-native-layer-weights';
}
interface BarkCatalog {
    schemaVersion: typeof formatVersion;
    materials: BarkRecipe[];
    models: BarkModel[];
    unsupportedModels: UnsupportedBarkModel[];
}
const barkMaterialNames = new Set(['Tropicaltree_01_Bark']),
    // Bark's layer weights are its Unity vertex colours, published as the custom attribute `_UNITY_COLOR`
    // (Tools/Models/vertex_colors.py); GLTFLoader names a custom attribute in lower case.
    weightAttribute = '_unity_color';
function requireValue(valid: unknown, message: string): asserts valid {
    if (!valid) throw new Error(t('webgl.treeMaterialUnavailable'), {cause: message});
}
const numbers = (value: unknown, count: number): value is number[] =>
    Array.isArray(value) && value.length === count && value.every(item => isFiniteNumber(item));
const modelRef = (value: unknown): boolean => isRecord(value) && isModelPath(value.path);
const layer = (value: unknown): value is BarkLayer =>
    isRecord(value) &&
    isTextureRef(value.albedo) &&
    isTextureRef(value.normal) &&
    numbers(value.scale, 2) &&
    numbers(value.offset, 2) &&
    numbers(value.tint, 3) &&
    typeof value.desaturation === 'number' &&
    value.desaturation >= 0 &&
    value.desaturation <= 1;
function readCatalog(value: unknown): BarkCatalog {
    requireValue(
        isRecord(value) &&
            value.schemaVersion === formatVersion &&
            Array.isArray(value.materials) &&
            Array.isArray(value.models) &&
            Array.isArray(value.unsupportedModels),
        'invalid catalog'
    );
    const materials = value.materials.filter(
        (row): row is BarkRecipe =>
            isRecord(row) &&
            typeof row.id === 'string' &&
            typeof row.name === 'string' &&
            isSourceRef(row.source) &&
            isRecord(row.source) &&
            isDigest(row.source.sha256) &&
            isSourceRef(row.shader) &&
            isRecord(row.shader) &&
            row.shader.name === 'Bark' &&
            isDigest(row.shader.sha256) &&
            Array.isArray(row.layers) &&
            row.layers.length === 3 &&
            row.layers.every(layer) &&
            Array.isArray(row.smoothness) &&
            row.smoothness.length === 2 &&
            row.smoothness.every(isTextureRef)
    );
    requireValue(materials.length === value.materials.length && materials.length > 0, 'invalid material inputs');
    const ids = new Set(materials.map(row => row.id));
    requireValue(ids.size === materials.length, 'duplicate material');
    const models = value.models.filter(
        (row): row is BarkModel =>
            isRecord(row) &&
            modelRef(row) &&
            Array.isArray(row.bindings) &&
            row.bindings.length > 0 &&
            row.bindings.every(
                binding =>
                    isPrimitiveBinding(binding) &&
                    isRecord(binding) &&
                    typeof binding.material === 'string' &&
                    ids.has(binding.material) &&
                    (binding.weightScale === 1 || binding.weightScale === 1 / 255) &&
                    isDigest(binding.weightsSha256)
            )
    );
    requireValue(models.length === value.models.length && new Set(models.map(row => row.path)).size === models.length, 'invalid model bindings');
    for (const model of models)
        requireValue(new Set(model.bindings.map(row => row.node + ':' + row.primitive)).size === model.bindings.length, 'duplicate primitive binding');
    const unsupportedModels = value.unsupportedModels.filter(
        (row): row is UnsupportedBarkModel => isPrimitiveBinding(row) && isRecord(row) && modelRef(row) && row.reason === 'missing-native-layer-weights'
    );
    requireValue(
        unsupportedModels.length === value.unsupportedModels.length &&
            new Set([...models, ...unsupportedModels].map(row => row.path)).size === models.length + unsupportedModels.length,
        'invalid incomplete models'
    );
    return {schemaVersion: formatVersion, materials, models, unsupportedModels};
}
const catalog = catalogLoader('/data/catalogs/native-bark-materials.json', readCatalog);

/** Native Bark uses vertex channels as layer weights, not display colours. Its source bindings live beside the model files and
 * name the weights they were verified with, so a model file may be re-encoded without losing them; changed weights are refused. */
export async function applyNativeBarkMaterials(
    gltf: GLTF,
    url: string,
    decode: TextureDecoder,
    signal?: AbortSignal,
    progress?: SceneLoadProgress
): Promise<void> {
    const address = new URL(url, location.href);
    if (!isPublishedModel(address)) return;
    const candidates = meshesWithMaterial(gltf, barkMaterialNames);
    if (!candidates.length) return;
    const data = await catalog(progress);
    signal?.throwIfAborted();
    const path = address.pathname.slice(1),
        unsupported = data.unsupportedModels.find(row => row.path === path),
        model = data.models.find(row => row.path === path);
    if (unsupported) {
        // The game mesh has no layer weights; weights in the file would mean the binding no longer describes it.
        requireValue(
            !boundMesh(gltf, candidates, unsupported, requireValue).geometry.getAttribute(weightAttribute),
            'incomplete model differs from its verified source'
        );
        throw new Error(t('webgl.treeMaterialIncomplete'));
    }
    requireValue(model, 'model has no native Bark binding');
    const recipes = new Map(data.materials.map(row => [row.id, row])),
        textures = modelTextures(decode, requireValue, signal, progress),
        texture = textures.get,
        ownedMaterials = new Set<NativeBarkMaterial>();
    const replacements: Array<{mesh: Mesh; material: NativeBarkMaterial; weights: Float32Array}> = [];
    try {
        for (const binding of model.bindings) {
            const recipe = recipes.get(binding.material)!;
            const mesh = boundMesh(gltf, candidates, binding, requireValue),
                source = mesh.material;
            requireValue(source instanceof MeshStandardMaterial && source.name === recipe.name, 'material identity mismatch');
            const position = mesh.geometry.getAttribute('position'),
                uv = mesh.geometry.getAttribute('uv'),
                color = mesh.geometry.getAttribute(weightAttribute);
            requireValue(position && uv && uv.count === position.count && color && color.count === position.count, 'missing native UV or layer weights');
            const weights = nativeBarkWeights(color, binding.weightScale);
            requireValue(
                weights.every(value => Number.isFinite(value) && value >= 0 && value <= 1),
                'invalid native layer weights'
            );
            requireValue((await nativeBarkWeightsSha256(weights)) === binding.weightsSha256, 'layer weights differ from their verified source');
            const albedo = await Promise.all(recipe.layers.map(row => texture(row.albedo, true))),
                normal = await Promise.all(recipe.layers.map(row => texture(row.normal, false))),
                smoothness = await Promise.all(recipe.smoothness.map(row => texture(row, false)));
            const inputs: NativeBarkInputs = {
                albedo: albedo as [Texture, Texture, Texture],
                normal: normal as [Texture, Texture, Texture],
                smoothness: smoothness as [Texture, Texture],
                desaturation: recipe.layers.map(row => row.desaturation) as [number, number, number],
                tint: recipe.layers.map(row => new Color(...row.tint)) as [Color, Color, Color],
                uvScale: recipe.layers.map(row => new Vector2(...row.scale)) as [Vector2, Vector2, Vector2],
                uvOffset: recipe.layers.map(row => new Vector2(...row.offset)) as [Vector2, Vector2, Vector2]
            };
            const material = new NativeBarkMaterial(source, inputs);
            ownedMaterials.add(material);
            replacements.push({mesh, material, weights});
        }
        requireValue(replacements.length === candidates.length, 'unbound native tree material');
        signal?.throwIfAborted();
        const originals = new Set<MeshStandardMaterial>();
        for (const row of replacements) {
            originals.add(row.mesh.material as MeshStandardMaterial);
            row.mesh.geometry.setAttribute('nativeBarkWeights', new BufferAttribute(row.weights, 2));
            row.mesh.material = row.material;
        }
        for (const original of originals) original.dispose();
    } catch (error) {
        for (const material of ownedMaterials) material.dispose();
        await textures.dispose();
        throw error;
    }
}
