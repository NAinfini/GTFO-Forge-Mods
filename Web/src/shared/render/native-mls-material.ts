import {MeshStandardMaterial, TangentSpaceNormalMap, type Texture, type WebGLProgramParametersWithUniforms, type WebGLRenderer} from 'three';
import {nativeNormalGlsl, replaceChunk} from './native-material-shader.ts';

/** The shared layer arrays of GTFO's global MLS set and one material's own inputs (Tools/Models/build-native-mls-materials.ts). */
export interface NativeMlsInputs {
    base: {albedo: Texture; mask: Texture; normal: Texture; height: Texture};
    /** Layer slices, compacted to the slices a binding can reach; `slices` maps each of the 60 global slices to one (-1: none). */
    layers: {albedo: Texture; normal: Texture; height: Texture; slices: Int32Array; blend: Float32Array};
    tileRate: number;
    blendOffset: number;
    blendExponent: number;
    heightBlend: number;
    metallic: number;
    glossiness: number;
    color: readonly [number, number, number, number];
}

const vertexDeclarations = /* glsl */ `
attribute float mlsLayer;
varying float vMlsLayer;
varying vec3 vMlsWorld;
`;

const worldVertex = /* glsl */ `
vec4 mlsWorld = vec4(transformed, 1.0);
#ifdef USE_BATCHING
mlsWorld = batchingMatrix * mlsWorld;
#endif
#ifdef USE_INSTANCING
mlsWorld = instanceMatrix * mlsWorld;
#endif
vMlsWorld = (modelMatrix * mlsWorld).xyz;
vMlsLayer = mlsLayer;
`;

const fragmentDeclarations = /* glsl */ `
uniform sampler2DArray mlsAlbedo;
uniform sampler2DArray mlsNormal;
uniform sampler2DArray mlsHeight;
uniform sampler2D mlsMask;
uniform sampler2D mlsHeightMap;
uniform int mlsSlices[60];
uniform float mlsBlend[60];
uniform float mlsTileRate;
uniform float mlsBlendOffset;
uniform float mlsBlendExponent;
uniform float mlsHeightBlend;
uniform float mlsMetallic;
uniform float mlsGlossiness;
uniform vec4 mlsColor;
varying float vMlsLayer;
varying vec3 vMlsWorld;
${nativeNormalGlsl}
struct MlsPlane {
    vec4 albedo;
    float height;
    vec2 normal;
};
// One projection plane's sample of a global slice of the layer set. Unity's images are bottom-up, ours top-down. A slice with no
// layer reads as zero, as the game's empty array slices do. A plane weighing under one 8-bit step is not sampled (most room
// surfaces face one axis), so the gradients come from the caller.
MlsPlane mlsPlane(vec2 uv, vec2 dx, vec2 dy, int slice, float weight) {
    MlsPlane plane = MlsPlane(vec4(0.0), 0.0, nativeNormalXy(vec4(0.0)));
    int local = mlsSlices[min(slice, 59)];
    if (weight < 1.0 / 255.0 || local < 0) return plane;
    vec3 at = vec3(uv.x, -uv.y, float(local));
    dx.y = -dx.y;
    dy.y = -dy.y;
    plane.albedo = textureGrad(mlsAlbedo, at, dx, dy);
    plane.height = textureGrad(mlsHeight, at, dx, dy).r;
    plane.normal = nativeNormalXy(textureGrad(mlsNormal, at, dx, dy));
    return plane;
}
`;

/** GTFO/Standard (MLS), the deferred program's surface: world-space triplanar layers blended over the base maps by height
 *  (catalog/resources/native-mls-materials.json records the formula). It runs in Unity's world space, which is Three's with X negated. */
const surfaceFragment = /* glsl */ `
normal = normalize(tbn * nativeMeshNormal(texture2D(normalMap, vNormalMapUv)));
vec3 mlsN = (vec4(normal, 0.0) * viewMatrix).xyz;
mlsN.x = -mlsN.x;
vec3 mlsP = vec3(-vMlsWorld.x, vMlsWorld.y, vMlsWorld.z);
vec3 mlsSign = sign(mlsN);
vec2 mlsUvX = vec2(mlsSign.x * mlsP.z, mlsP.y) * mlsTileRate;
vec2 mlsUvY = vec2(mlsSign.y * mlsP.x, mlsP.z) * mlsTileRate;
vec2 mlsUvZ = vec2(-mlsSign.z * mlsP.x, mlsP.y) * mlsTileRate;
vec3 mlsW = pow(clamp(abs(mlsN) + vec3(-mlsBlendOffset, mlsBlendOffset, -mlsBlendOffset), 0.0, 1.0), vec3(mlsBlendExponent));
mlsW /= mlsW.x + mlsW.y + mlsW.z;
// Side planes read the wall layers, the Y plane the floor (facing up) or ceiling layers; the array index rounds, the blend index truncates.
float mlsLayerY = (mlsN.y > 0.0 ? 20.0 : 40.0) + vMlsLayer;
int mlsSide = int(vMlsLayer + 0.5), mlsTop = int(mlsLayerY + 0.5);
float mlsBlendType = (mlsW.x + mlsW.z) * mlsBlend[min(int(vMlsLayer), 59)] + mlsW.y * mlsBlend[min(int(mlsLayerY), 59)];
MlsPlane mlsPX = mlsPlane(mlsUvX, dFdx(mlsUvX), dFdy(mlsUvX), mlsSide, mlsW.x);
MlsPlane mlsPY = mlsPlane(mlsUvY, dFdx(mlsUvY), dFdy(mlsUvY), mlsTop, mlsW.y);
MlsPlane mlsPZ = mlsPlane(mlsUvZ, dFdx(mlsUvZ), dFdy(mlsUvZ), mlsSide, mlsW.z);
float mlsH = mlsW.x * mlsPX.height + mlsW.y * mlsPY.height + mlsW.z * mlsPZ.height;
vec4 mlsA = mlsW.x * mlsPX.albedo + mlsW.y * mlsPY.albedo + mlsW.z * mlsPZ.albedo;
vec4 mlsBase = texture2D(map, vMapUv) * mlsColor;
float mlsM = mlsBase.a, mlsB = texture2D(mlsHeightMap, vMapUv).r;
float mlsCut = max(mlsH * mlsM, mlsB * (1.0 - mlsM)) - max(1.0 - mlsHeightBlend, 1e-4);
float mlsLayerPart = max(mlsH * mlsM - mlsCut, 0.0), mlsBasePart = max(mlsB * (1.0 - mlsM) - mlsCut, 0.0);
float mlsT = mlsLayerPart / (mlsLayerPart + mlsBasePart);
mlsT = mix(mlsT * clamp(2.0 * mlsM, 0.0, 1.0), 1.0, clamp(2.0 * mlsM - 1.0, 0.0, 1.0));
vec3 mlsMaskValue = texture2D(mlsMask, vMapUv).rgb;
float mlsSmooth = mlsMaskValue.g * mlsGlossiness;
diffuseColor.rgb = mix(mix(mlsBase.rgb, mlsA.rgb, mlsT), mlsBase.rgb * mix(vec3(1.0), 4.6 * mlsA.rgb, mlsT), mlsBlendType);
roughnessFactor = 1.0 - clamp(mix(mix(mlsSmooth, mlsA.a, mlsT), mlsSmooth * mix(1.0, 4.6 * mlsA.a, mlsT), mlsBlendType), 0.0, 1.0);
metalnessFactor = mlsMaskValue.r * mlsMetallic;
float mlsOcclusion = mlsMaskValue.b;
vec2 mlsNX = mlsPX.normal, mlsNY = mlsPY.normal, mlsNZ = mlsPZ.normal;
vec3 mlsSum = mlsW.x * vec3(mlsN.x * nativeNormal(mlsNX).z, mlsN.y + mlsNX.y, mlsN.z + mlsSign.x * mlsNX.x) +
    mlsW.y * vec3(mlsN.x + mlsSign.y * mlsNY.x, mlsN.y * nativeNormal(mlsNY).z, mlsN.z + mlsNY.y) +
    mlsW.z * vec3(mlsN.x + mlsSign.z * mlsNZ.x, mlsN.y + mlsNZ.y, mlsN.z * nativeNormal(mlsNZ).z);
vec3 mlsFinal = mix(mlsN, mlsSum, mlsM);
mlsFinal.x = -mlsFinal.x;
normal = normalize((viewMatrix * vec4(mlsFinal, 0.0)).xyz);
`;

/** Three's standard lighting pipeline with GTFO's multi-layer room surface. The layer index is a vertex attribute (`mlsLayer`, the
 *  shader's vertex colour R x 20, or the material's fixed index). */
export class NativeMlsMaterial extends MeshStandardMaterial {
    readonly isNativeMlsMaterial = true;
    mlsInputs: NativeMlsInputs | null = null;

    constructor(source?: MeshStandardMaterial, inputs?: NativeMlsInputs) {
        super();
        if (source) this.copy(source);
        if (inputs) this.setNativeMlsInputs(inputs);
    }

    setNativeMlsInputs(inputs: NativeMlsInputs): this {
        this.mlsInputs = inputs;
        this.map = inputs.base.albedo;
        this.normalMap = inputs.base.normal;
        this.roughnessMap = this.metalnessMap = this.aoMap = null;
        this.roughness = this.metalness = 1;
        this.needsUpdate = true;
        return this.plain();
    }

    private plain(): this {
        this.color.set(0xffffff);
        this.vertexColors = false;
        this.normalMapType = TangentSpaceNormalMap;
        return this;
    }

    override copy(source: MeshStandardMaterial): this {
        super.copy(source);
        if (source instanceof NativeMlsMaterial) this.mlsInputs = source.mlsInputs;
        return this.plain();
    }

    override onBeforeCompile(shader: WebGLProgramParametersWithUniforms, _renderer: WebGLRenderer): void {
        const inputs = this.mlsInputs;
        if (!inputs) throw Error('Native MLS material has no inputs');
        Object.assign(shader.uniforms, {
            mlsAlbedo: {value: inputs.layers.albedo},
            mlsNormal: {value: inputs.layers.normal},
            mlsHeight: {value: inputs.layers.height},
            mlsMask: {value: inputs.base.mask},
            mlsHeightMap: {value: inputs.base.height},
            mlsSlices: {value: inputs.layers.slices},
            mlsBlend: {value: inputs.layers.blend},
            mlsTileRate: {value: inputs.tileRate},
            mlsBlendOffset: {value: inputs.blendOffset},
            mlsBlendExponent: {value: inputs.blendExponent},
            mlsHeightBlend: {value: inputs.heightBlend},
            mlsMetallic: {value: inputs.metallic},
            mlsGlossiness: {value: inputs.glossiness},
            // _Color as a vec4: its alpha weighs the layer mask.
            mlsColor: {value: [...inputs.color]}
        });
        shader.vertexShader = replaceChunk(shader.vertexShader, 'common', `#include <common>\n${vertexDeclarations}`);
        shader.vertexShader = replaceChunk(shader.vertexShader, 'project_vertex', `#include <project_vertex>\n${worldVertex}`);
        shader.fragmentShader = replaceChunk(shader.fragmentShader, 'map_pars_fragment', `#include <map_pars_fragment>\n${fragmentDeclarations}`);
        shader.fragmentShader = replaceChunk(shader.fragmentShader, 'map_fragment', '');
        shader.fragmentShader = replaceChunk(shader.fragmentShader, 'normal_fragment_maps', surfaceFragment);
        shader.fragmentShader = replaceChunk(shader.fragmentShader, 'aomap_fragment', 'reflectedLight.indirectDiffuse *= mlsOcclusion;');
    }

    override customProgramCacheKey(): string {
        return 'native-mls-material-v1';
    }
}
