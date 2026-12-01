// Texture loading for the preview: downscaled for display, MetallicSmoothness repacked for three.js, and freed when no
// material uses them any more (replacing large textures over and over otherwise fills GPU memory until the page dies).
import { CanvasTexture, ClampToEdgeWrapping, LinearSRGBColorSpace, MirroredRepeatWrapping, NoColorSpace, RepeatWrapping, ShaderChunk, SRGBColorSpace, Texture } from 'three';
import { fileUrl, type TextureChannel } from '../protocol';

/**
 * The albedo ceiling the pack build puts every lit albedo under (Backend Precompress.CapAlbedo, the same numbers): a gear albedo
 * brighter than the game's own blows out when the gun fills the screen, so in linear light the brightest channel above the knee
 * is eased toward the ceiling and the hue kept.
 */
export const ALBEDO_CEILING = 0.46;
const KNEE = 0.6 * ALBEDO_CEILING;
const CAP_ALBEDO = /* glsl */ `
vec3 capAlbedo(vec3 c) {
  float m = max(c.r, max(c.g, c.b));
  if (m <= ${KNEE.toFixed(4)}) return c;
  float span = ${(ALBEDO_CEILING - KNEE).toFixed(4)};
  return c * ((${KNEE.toFixed(4)} + span * tanh((m - ${KNEE.toFixed(4)}) / span)) / m);
}`;

/**
 * Whether a game material of this kind (WeaponPreview params `kind`) takes the albedo ceiling, as Backend Precompress.CapsAlbedo
 * decides it: the deferred gear shaders (the opaque queue, opaque or cutout) do; forward ones (light cones, decals, glass, lenses)
 * keep their albedo; an unknown one is capped. An attachment is drawn on the gear's material, so its lit look always does.
 */
export function capsAlbedo(kind: string | undefined): boolean {
  return kind == null || kind === 'opaque' || kind === 'cutout';
}

/**
 * A standard or basic material's fragment shader with its picture (not its tint) under the albedo ceiling, as the game shows a
 * skin's albedo. The picture is sampled in linear light (sRGB textures), so the curve is the build's; it is applied after
 * filtering, where the build applies it per pixel before the mips.
 */
export function capAlbedo(fragmentShader: string): string {
  return fragmentShader
    .replace('#include <map_pars_fragment>', `#include <map_pars_fragment>\n${CAP_ALBEDO}`)
    .replace(
      '#include <map_fragment>',
      ShaderChunk.map_fragment.replace('diffuseColor *= sampledDiffuseColor;', 'sampledDiffuseColor.rgb = capAlbedo(sampledDiffuseColor.rgb);\n\tdiffuseColor *= sampledDiffuseColor;'),
    );
}

const cache = new Map<string, Promise<Texture>>();

/** Preview textures are at most this size unless their material sets its size in game (textureSize). */
const MAX = 2048;

/** Decodes an image file to a bitmap no larger than max on its longest side, with its pixels left as they are. */
async function decode(path: string, premultiply = false, max = MAX): Promise<ImageBitmap> {
  const blob = await (await fetch(fileUrl(path))).blob();
  const opts: ImageBitmapOptions = {
    premultiplyAlpha: premultiply ? 'premultiply' : 'none',
    colorSpaceConversion: 'none',
  };
  const full = await createImageBitmap(blob, opts);
  const k = max / Math.max(full.width, full.height);
  if (k >= 1) return full;
  const small = await createImageBitmap(full, {
    ...opts,
    resizeWidth: Math.round(full.width * k),
    resizeHeight: Math.round(full.height * k),
    resizeQuality: 'high',
  });
  full.close();
  return small;
}

/** Unity's TextureWrapMode (0 repeat, 1 clamp, 2 mirror, 3 mirror once, shown as mirror) as three.js has it. */
const WRAP = [RepeatWrapping, ClampToEdgeWrapping, MirroredRepeatWrapping, MirroredRepeatWrapping];
/** What a sight reticle picture is given: the plugin sets Clamp on it (SkinnedGear), so a layer scaled below 1 shows once. */
const RETICLE_WRAP = [1, 1] as const;

/**
 * The one wrap rule for every preview texture, as the game has it. `wrap` is the game's own [WrapU, WrapV] of a game texture
 * (WeaponPreview.wraps; most are Repeat, some Clamp, which it keeps). A skin's picture is a new Texture2D the plugin never gives a
 * wrap mode, so it is Repeat: UVs past 0-1 (a mirrored half) show the picture again. The game's layer textures are
 * RenderTextures, Clamp by Unity's default (Unity 2019.4.21f1: Texture2D Repeat, RenderTexture Clamp), as the preview's canvases are.
 */
function finish(t: Texture, channel: TextureChannel, wrap: readonly number[] = [0, 0]): Texture {
  t.wrapS = WRAP[wrap[0]] ?? RepeatWrapping;
  t.wrapT = WRAP[wrap[1]] ?? RepeatWrapping;
  t.flipY = false; // glTF UV convention
  t.colorSpace = channel === 'albedo' || channel === 'emissive' ? SRGBColorSpace : channel === 'normal' ? NoColorSpace : LinearSRGBColorSpace;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

function metallicSmoothness(img: ImageBitmap): Texture {
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  c.getContext('2d', { willReadFrequently: true })!.drawImage(img, 0, 0);
  img.close();
  repackMetallicSmoothness(c);
  return new CanvasTexture(c);
}

/**
 * The game's gear shader (Cell/Player/CustomGearShader) reads metallic from R and smoothness from G, as its own textures
 * hold them; three.js reads metalness from B and roughness from G. In place.
 */
export function repackMetallicSmoothness(c: HTMLCanvasElement) {
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  const data = ctx.getImageData(0, 0, c.width, c.height);
  const p = data.data;
  for (let i = 0; i < p.length; i += 4) {
    const metal = p[i];
    const rough = 255 - p[i + 1];
    p[i] = 0;
    p[i + 1] = rough;
    p[i + 2] = metal;
    p[i + 3] = 255;
  }
  ctx.putImageData(data, 0, 0);
}

export function textureKey(path: string, channel: TextureChannel | 'reticle', size?: number | null): string {
  return `${channel}${size ? `@${size}` : ''}|${path}`;
}

/**
 * A sight reticle is added onto the view by colour, so its transparent pixels must be black: it is decoded with the
 * colour multiplied by alpha (`reticle` key in the same cache). `size`: the longest side the texture has in game (its
 * material's textureSize), shown no larger than that.
 */
export function loadTexture(path: string, channel: TextureChannel | 'reticle', size?: number | null, wrap?: readonly number[]): Promise<Texture> {
  const key = textureKey(path, channel, size);
  let p = cache.get(key);
  if (!p) {
    p = decode(path, channel === 'reticle', size ?? MAX).then((img) => {
      if (channel === 'reticle') {
        const t = new Texture(img);
        t.addEventListener('dispose', () => img.close());
        return finish(t, 'emissive', RETICLE_WRAP);
      }
      if (channel === 'metallicSmoothness') return finish(metallicSmoothness(img), channel, wrap);
      const t = new Texture(img);
      t.addEventListener('dispose', () => img.close());
      return finish(t, channel, wrap);
    });
    p.catch(() => cache.delete(key));
    cache.set(key, p);
  }
  return p;
}

/** Textures of files written since they were loaded: still on materials until the next paint is in, then freed. */
const retired: Promise<Texture>[] = [];

/** A file changed on disk: its textures load again on the next paint. */
export function forgetTexture(path: string) {
  for (const [key, p] of cache)
    if (key.slice(key.indexOf('|') + 1).toLowerCase() === path.toLowerCase()) {
      cache.delete(key);
      retired.push(p);
    }
}

/** Key sets of the textures each user (one paint of the 3D view, one thumbnail render) still needs. */
const held = new Set<Set<string>>();

/** Keeps the textures whose keys are in `keys` while it is held; a live set, so keys added later are kept too. */
export function holdTextures(keys: Set<string>) {
  held.add(keys);
}

/**
 * Lets go of `sets` and frees every cached texture no held set needs (GPU copy and decoded pixels). The 3D view lets go
 * of its earlier paints once the textures in use have been put on the materials, so nothing drawn points at a freed one.
 */
export function releaseTextures(...sets: Set<string>[]) {
  sets.forEach((s) => held.delete(s));
  for (const p of retired.splice(0))
    void p.then(
      (t) => t.dispose(),
      () => undefined,
    );
  for (const [key, p] of cache) {
    if ([...held].some((s) => s.has(key))) continue;
    cache.delete(key);
    void p.then(
      (t) => t.dispose(),
      () => undefined,
    );
  }
}
