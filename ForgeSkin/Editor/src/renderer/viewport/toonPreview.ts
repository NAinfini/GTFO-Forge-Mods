// The toon shader in the 3D views, as a change to three.js's standard material: its picture, normal map, cut-out, skinning and glow stay
// the standard material's, and only the lighting is replaced by ForgeCore's toon formulas (Mods/ForgeCore/Visual/tools/shaders/ForgeToon.hlsl and
// ForgeVisualToonForward.shader): the stage's lamps summed into one equivalent light (direction weighted by brightness; the share without a
// common direction added per lamp without a step, half-Lambert squared), the step from shade to light (ToonStep: a smoothstep band at the
// threshold and softness) over its wrapped N.L, the shade colour on the dark side and on the ambient, the rim (ToonRim: pow(1 - N.V, power) *
// strength, scaled by the light on the surface) and the outline. The parameters and their defaults are the shader's own (ui/toon.ts reads them
// from its source). What differs from the game: the stage's lamps and room light stand in for the game's clustered lights, ambient volume and
// fog; the shade ramp, the shade's hue tint and terminator mid tone, the metal parts' matcap and highlight and the shadows are not drawn; and
// the outline is a band inside the silhouette of the same pixel width (the game pushes the back
// faces out to draw it outside, thinner beyond 2 m, and leaves out back faces turned away from the eye), so a thin line shows slightly differently
// on a convex edge.
import { Color, SRGBColorSpace, Vector2, type MeshStandardMaterial, type WebGLProgramParametersWithUniforms, type WebGLRenderer } from 'three';
import { TOON_GROUPS, TOON_NAMES } from '../ui/toon';

type Uniform = { value: number | Color };
/** Uniforms of one toon material, one per shader parameter (`toon_<name>`), plus the pixels a 1080-line width is on this screen. */
type ToonUniforms = Record<string, Uniform>;

const uniformName = (name: string) => `toon_${name}`;
const SIZE = new Vector2();

// A parameter named ...Color is a colour (the shader's Color properties), every other one a number.
const isColour = (name: string) => name.endsWith('Color');
const PARAMS = TOON_NAMES.map((name) => `uniform ${isColour(name) ? 'vec3' : 'float'} ${uniformName(name)};`).join('\n');

const FRAGMENT_PARS = `
${PARAMS}
uniform float toon_screen;
`;

const OUTGOING = /* glsl */ `
{
  vec3 toonN = normalize(normal);
  float toonNV = clamp(dot(toonN, normalize(vViewPosition)), 0.0, 1.0);
  vec3 toonDiffuse = vec3(0.0);
  #if NUM_DIR_LIGHTS > 0
  vec3 toonToward = vec3(0.0), toonSum = vec3(0.0), toonSoft = vec3(0.0);
  float toonWeight = 0.0;
  for (int i = 0; i < NUM_DIR_LIGHTS; i++) {
    vec3 c = directionalLights[i].color;
    float w = dot(c, vec3(0.2126, 0.7152, 0.0722));
    float wrapI = clamp(dot(toonN, directionalLights[i].direction) * 0.5 + 0.5, 0.0, 1.0);
    toonToward += directionalLights[i].direction * w;
    toonWeight += w;
    toonSum += c;
    toonSoft += c * wrapI * wrapI;
  }
  float toonReach = length(toonToward);
  float toonCoherent = toonReach / max(toonWeight, 1e-6);
  vec3 toonDir = toonReach > 1e-6 ? toonToward / toonReach : toonN;
  float nl = dot(toonN, toonDir);
  float wrap = clamp(nl * 0.5 + 0.5, 0.0, 1.0);
  float lit = smoothstep(${uniformName('shadeThreshold')} - ${uniformName('shadeSoftness')}, ${uniformName('shadeThreshold')} + ${uniformName('shadeSoftness')}, wrap);
  vec3 shade = toonSum * ${uniformName('shadeColor')} * wrap;
  toonDiffuse = toonCoherent * mix(shade, max(toonSum * clamp(nl, 0.0, 1.0), shade), lit) + (1.0 - toonCoherent) * toonSoft;
  #endif
  vec3 toonAmbient = reflectedLight.indirectDiffuse / max(diffuseColor.rgb, vec3(0.02));
  vec3 toonLight = toonDiffuse * RECIPROCAL_PI + toonAmbient * ${uniformName('shadeColor')};
  vec3 toonColour = diffuseColor.rgb * toonLight;
  toonColour += ${uniformName('rimColor')} * (pow(1.0 - toonNV, max(${uniformName('rimPower')}, 0.01)) * ${uniformName('rimStrength')}) * dot(toonLight + toonAmbient, vec3(0.2126, 0.7152, 0.0722));
  float toonEdge = toonNV / max(fwidth(toonNV), 1e-4);
  float toonOutline = ${uniformName('outlineWidth')} > 0.001 ? 1.0 - smoothstep(${uniformName('outlineWidth')} * toon_screen - 0.5, ${uniformName('outlineWidth')} * toon_screen + 0.5, toonEdge) : 0.0;
  outgoingLight = mix(toonColour, ${uniformName('outlineColor')}, toonOutline) + totalEmissiveRadiance;
}`;

export const TOON_KEY = 'forgeskin-toon';

/** Writes a toon material's parameters: the author's values over the shader's defaults, colours sRGB as ForgeCore's SetColor takes them. */
function write(uniforms: ToonUniforms, values: Record<string, number[] | null> | null | undefined) {
  for (const p of TOON_GROUPS.flatMap((g) => g.params)) {
    const own = values?.[p.name];
    const u = uniforms[uniformName(p.name)];
    if (p.kind === 'colour') {
      const c = own && own.length >= 3 ? own : p.default;
      (u.value as Color).setRGB(c[0], c[1], c[2], SRGBColorSpace);
    } else u.value = own?.[0] ?? p.default;
  }
}

/** The toon uniforms of `mat`, made the first time and written with `values` each time (a parameter the shader lacks stays 0: its control is left out too). */
export function toonUniforms(mat: MeshStandardMaterial, values: Record<string, number[] | null> | null | undefined): ToonUniforms {
  let u = mat.userData.toonUniforms as ToonUniforms | undefined;
  if (!u) {
    u = { toon_screen: { value: 1 } };
    for (const name of TOON_NAMES) u[uniformName(name)] = { value: isColour(name) ? new Color() : 0 };
    mat.userData.toonUniforms = u;
    // The pixels of a width given at 1080 lines on this screen, read when the material is drawn.
    const uniforms = u;
    mat.onBeforeRender = (renderer: WebGLRenderer) => {
      uniforms.toon_screen.value = renderer.getDrawingBufferSize(SIZE).y / 1080;
    };
  }
  write(u, values);
  return u;
}

/** Adds the toon parameters and lighting to a standard material's program (the `onBeforeCompile` of a toon material). */
export function patchToon(s: WebGLProgramParametersWithUniforms, uniforms: ToonUniforms) {
  Object.assign(s.uniforms, uniforms);
  s.fragmentShader = s.fragmentShader
    .replace('#include <emissivemap_pars_fragment>', `#include <emissivemap_pars_fragment>\n${FRAGMENT_PARS}`)
    .replace('#include <opaque_fragment>', `${OUTGOING}\n#include <opaque_fragment>`);
}

/**
 * Draws `mat` in the toon shader with `values` (`on`), or lit again (for a material no other shading is on: the character's). The
 * toon look has no metal: it takes the picture as its base colour as the game's toon shader does.
 */
export function showToon(mat: MeshStandardMaterial, on: boolean, values?: Record<string, number[] | null> | null) {
  if ((mat.userData.toon === true) !== on) mat.needsUpdate = true;
  mat.userData.toon = on;
  if (!on) {
    mat.onBeforeCompile = () => undefined;
    mat.customProgramCacheKey = () => '';
    return;
  }
  const u = toonUniforms(mat, values);
  mat.metalness = 0;
  mat.roughness = 1;
  mat.onBeforeCompile = (s) => patchToon(s, u);
  mat.customProgramCacheKey = () => TOON_KEY;
}
