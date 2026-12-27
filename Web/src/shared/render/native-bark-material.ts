import {
    Color,
    MeshStandardMaterial,
    TangentSpaceNormalMap,
    Vector2,
    Vector3,
    type Texture,
    type WebGLProgramParametersWithUniforms,
    type WebGLRenderer
} from 'three';
import {nativeNormalGlsl, replaceChunk} from './native-material-shader.ts';

export interface NativeBarkInputs {
    albedo: readonly [Texture, Texture, Texture];
    normal: readonly [Texture, Texture, Texture];
    smoothness: readonly [Texture, Texture];
    desaturation: readonly [number, number, number];
    tint: readonly [Color, Color, Color];
    uvScale: readonly [Vector2, Vector2, Vector2];
    uvOffset: readonly [Vector2, Vector2, Vector2];
}

const declarations = /* glsl */ `
attribute vec2 nativeBarkWeights;
varying vec2 vNativeBarkWeights;
varying vec2 vNativeBarkUv;
`;

const fragmentDeclarations = /* glsl */ `
uniform sampler2D nativeBarkAlbedo1;
uniform sampler2D nativeBarkAlbedo2;
uniform sampler2D nativeBarkNormal1;
uniform sampler2D nativeBarkNormal2;
uniform sampler2D nativeBarkSmoothness0;
uniform sampler2D nativeBarkSmoothness1;
uniform vec3 nativeBarkDesaturation;
uniform vec3 nativeBarkTint0;
uniform vec3 nativeBarkTint1;
uniform vec3 nativeBarkTint2;
uniform vec2 nativeBarkUvScale0;
uniform vec2 nativeBarkUvScale1;
uniform vec2 nativeBarkUvScale2;
uniform vec2 nativeBarkUvOffset0;
uniform vec2 nativeBarkUvOffset1;
uniform vec2 nativeBarkUvOffset2;
varying vec2 vNativeBarkWeights;
varying vec2 vNativeBarkUv;

vec3 nativeBarkColor(vec3 sampled, float desaturation, vec3 tint) {
    float luminance = dot(sampled, vec3(0.299, 0.587, 0.114));
    return mix(sampled, vec3(luminance), desaturation) * tint;
}
${nativeNormalGlsl}`;

const albedoFragment = /* glsl */ `
vec2 nativeBarkUv0 = vNativeBarkUv * nativeBarkUvScale0 + nativeBarkUvOffset0;
vec2 nativeBarkUv1 = vNativeBarkUv * nativeBarkUvScale1 + nativeBarkUvOffset1;
vec2 nativeBarkUv2 = vNativeBarkUv * nativeBarkUvScale2 + nativeBarkUvOffset2;
vec3 nativeBarkLayer0 = nativeBarkColor(texture2D(map, nativeBarkUv0).rgb, nativeBarkDesaturation.x, nativeBarkTint0);
vec3 nativeBarkLayer1 = nativeBarkColor(texture2D(nativeBarkAlbedo1, nativeBarkUv1).rgb, nativeBarkDesaturation.y, nativeBarkTint1);
vec3 nativeBarkLayer2 = nativeBarkColor(texture2D(nativeBarkAlbedo2, nativeBarkUv2).rgb, nativeBarkDesaturation.z, nativeBarkTint2);
diffuseColor.rgb *= mix(mix(nativeBarkLayer0, nativeBarkLayer1, vNativeBarkWeights.x), nativeBarkLayer2, vNativeBarkWeights.y) * 0.96;
`;

const roughnessFragment = /* glsl */ `
float nativeBarkSmoothness = mix(
    2.8 * texture2D(nativeBarkSmoothness0, nativeBarkUv0).r,
    texture2D(nativeBarkSmoothness1, nativeBarkUv1).r,
    vNativeBarkWeights.x
);
float roughnessFactor = 1.0 - clamp(nativeBarkSmoothness, 0.0, 1.0);
`;

const normalFragment = /* glsl */ `
vec3 nativeBarkLayerNormal0 = nativeMeshNormal(texture2D(normalMap, nativeBarkUv0));
vec3 nativeBarkLayerNormal1 = nativeMeshNormal(texture2D(nativeBarkNormal1, nativeBarkUv1));
vec3 nativeBarkLayerNormal2 = nativeMeshNormal(texture2D(nativeBarkNormal2, nativeBarkUv2));
vec3 mapN = normalize(mix(mix(nativeBarkLayerNormal0, nativeBarkLayerNormal1, vNativeBarkWeights.x), nativeBarkLayerNormal2, vNativeBarkWeights.y));
normal = normalize(tbn * mapN);
`;

/** Three's standard lighting pipeline with GTFO's native three-layer bark inputs. */
export class NativeBarkMaterial extends MeshStandardMaterial {
    readonly isNativeBarkMaterial = true;
    barkAlbedo1: Texture | null = null;
    barkAlbedo2: Texture | null = null;
    barkNormal1: Texture | null = null;
    barkNormal2: Texture | null = null;
    barkSmoothness0: Texture | null = null;
    barkSmoothness1: Texture | null = null;
    readonly barkDesaturation = new Vector3();
    readonly barkTint0 = new Color(0xffffff);
    readonly barkTint1 = new Color(0xffffff);
    readonly barkTint2 = new Color(0xffffff);
    readonly barkUvScale0 = new Vector2(1, 1);
    readonly barkUvScale1 = new Vector2(1, 1);
    readonly barkUvScale2 = new Vector2(1, 1);
    readonly barkUvOffset0 = new Vector2();
    readonly barkUvOffset1 = new Vector2();
    readonly barkUvOffset2 = new Vector2();

    constructor(source?: MeshStandardMaterial, inputs?: NativeBarkInputs) {
        super();
        if (source) this.copy(source);
        if (inputs) this.setNativeBarkInputs(inputs);
        this.vertexColors = false;
        this.normalMapType = TangentSpaceNormalMap;
    }

    setNativeBarkInputs(inputs: NativeBarkInputs): this {
        this.map = inputs.albedo[0];
        this.barkAlbedo1 = inputs.albedo[1];
        this.barkAlbedo2 = inputs.albedo[2];
        this.normalMap = inputs.normal[0];
        this.barkNormal1 = inputs.normal[1];
        this.barkNormal2 = inputs.normal[2];
        this.barkSmoothness0 = inputs.smoothness[0];
        this.barkSmoothness1 = inputs.smoothness[1];
        this.barkDesaturation.fromArray(inputs.desaturation);
        this.barkTint0.copy(inputs.tint[0]);
        this.barkTint1.copy(inputs.tint[1]);
        this.barkTint2.copy(inputs.tint[2]);
        this.barkUvScale0.copy(inputs.uvScale[0]);
        this.barkUvScale1.copy(inputs.uvScale[1]);
        this.barkUvScale2.copy(inputs.uvScale[2]);
        this.barkUvOffset0.copy(inputs.uvOffset[0]);
        this.barkUvOffset1.copy(inputs.uvOffset[1]);
        this.barkUvOffset2.copy(inputs.uvOffset[2]);
        this.color.set(0xffffff);
        this.vertexColors = false;
        this.normalMapType = TangentSpaceNormalMap;
        this.needsUpdate = true;
        return this;
    }

    override copy(source: MeshStandardMaterial): this {
        super.copy(source);
        if (source instanceof NativeBarkMaterial) {
            this.barkAlbedo1 = source.barkAlbedo1;
            this.barkAlbedo2 = source.barkAlbedo2;
            this.barkNormal1 = source.barkNormal1;
            this.barkNormal2 = source.barkNormal2;
            this.barkSmoothness0 = source.barkSmoothness0;
            this.barkSmoothness1 = source.barkSmoothness1;
            this.barkDesaturation.copy(source.barkDesaturation);
            this.barkTint0.copy(source.barkTint0);
            this.barkTint1.copy(source.barkTint1);
            this.barkTint2.copy(source.barkTint2);
            this.barkUvScale0.copy(source.barkUvScale0);
            this.barkUvScale1.copy(source.barkUvScale1);
            this.barkUvScale2.copy(source.barkUvScale2);
            this.barkUvOffset0.copy(source.barkUvOffset0);
            this.barkUvOffset1.copy(source.barkUvOffset1);
            this.barkUvOffset2.copy(source.barkUvOffset2);
        }
        this.color.set(0xffffff);
        this.vertexColors = false;
        this.normalMapType = TangentSpaceNormalMap;
        return this;
    }

    override onBeforeCompile(shader: WebGLProgramParametersWithUniforms, _renderer: WebGLRenderer): void {
        Object.assign(shader.uniforms, {
            nativeBarkAlbedo1: {value: this.barkAlbedo1},
            nativeBarkAlbedo2: {value: this.barkAlbedo2},
            nativeBarkNormal1: {value: this.barkNormal1},
            nativeBarkNormal2: {value: this.barkNormal2},
            nativeBarkSmoothness0: {value: this.barkSmoothness0},
            nativeBarkSmoothness1: {value: this.barkSmoothness1},
            nativeBarkDesaturation: {value: this.barkDesaturation},
            nativeBarkTint0: {value: this.barkTint0},
            nativeBarkTint1: {value: this.barkTint1},
            nativeBarkTint2: {value: this.barkTint2},
            nativeBarkUvScale0: {value: this.barkUvScale0},
            nativeBarkUvScale1: {value: this.barkUvScale1},
            nativeBarkUvScale2: {value: this.barkUvScale2},
            nativeBarkUvOffset0: {value: this.barkUvOffset0},
            nativeBarkUvOffset1: {value: this.barkUvOffset1},
            nativeBarkUvOffset2: {value: this.barkUvOffset2}
        });
        shader.vertexShader = replaceChunk(shader.vertexShader, 'uv_pars_vertex', `#include <uv_pars_vertex>\n${declarations}`);
        shader.vertexShader = replaceChunk(
            shader.vertexShader,
            'uv_vertex',
            '#include <uv_vertex>\nvNativeBarkWeights = nativeBarkWeights;\nvNativeBarkUv = uv;'
        );
        shader.fragmentShader = replaceChunk(shader.fragmentShader, 'map_pars_fragment', `#include <map_pars_fragment>\n${fragmentDeclarations}`);
        shader.fragmentShader = replaceChunk(shader.fragmentShader, 'map_fragment', albedoFragment);
        shader.fragmentShader = replaceChunk(shader.fragmentShader, 'roughnessmap_fragment', roughnessFragment);
        shader.fragmentShader = replaceChunk(shader.fragmentShader, 'normal_fragment_maps', normalFragment);
    }

    override customProgramCacheKey(): string {
        return 'native-bark-material-v2';
    }
}
