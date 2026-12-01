// The parameters of ForgeCore's toon shader that a character material can set. Ranges, defaults and kinds are read from the shader's own
// Properties block (ForgeVisualToonForward.shader; the deferred shader's list is identical), so they have one source. This file keeps only
// what the shader does not hold: the grouping, the slider step, and which parameters the panel offers. A document parameter name maps to a
// shader property by ForgeCore Toon.Apply's rule: `outlineWidth` is `_OutlineWidth`. A number is one value, a colour three (sRGB, 0 to 1:
// Toon.Apply's SetColor converts a plain Color property from sRGB to linear, as it does the shader's own defaults, so the picker's values
// go in unchanged).
import source from '../../../../../ForgeCore/Visual/tools/shaders/ForgeVisualToonForward.shader?raw';

/** The shader a material is drawn with: the game's lighting or ForgeCore's toon shader (the documents' `shader`). */
export type MaterialShader = 'lit' | 'toon';
export type ToonGroup = 'shade' | 'outline' | 'rim';
export type ToonName = 'shadeColor' | 'shadeThreshold' | 'shadeSoftness' | 'outlineColor' | 'outlineWidth' | 'rimColor' | 'rimPower' | 'rimStrength';
export type ToonParam = { name: ToonName } & ({ kind: 'number'; min: number; max: number; step: number; default: number } | { kind: 'colour'; default: [number, number, number] });

const OFFERED: { key: ToonGroup; params: [ToonName, number][] }[] = [
  {
    key: 'shade',
    params: [
      ['shadeColor', 0],
      ['shadeThreshold', 0.01],
      ['shadeSoftness', 0.01],
    ],
  },
  {
    key: 'outline',
    params: [
      ['outlineColor', 0],
      ['outlineWidth', 0.1],
    ],
  },
  {
    key: 'rim',
    params: [
      ['rimColor', 0],
      ['rimPower', 0.1],
      ['rimStrength', 0.05],
    ],
  },
];

/** Every parameter name the panel offers, in order (the 3D preview declares one uniform for each). */
export const TOON_NAMES: ToonName[] = OFFERED.flatMap((g) => g.params.map(([name]) => name));

/** The shader property a document parameter name is written to (Toon.Apply). */
const propertyOf = (name: string) => '_' + name[0].toUpperCase() + name.slice(1);

/** Property name to its declaration in the Properties block: `Range(min,max) = default` or `Color = (r,g,b,a)`. */
function declarations(): Map<string, { range?: [number, number]; value: number[] }> {
  const block = /Properties\s*\{([\s\S]*?)\n\s{4}\}/.exec(source)?.[1] ?? '';
  const found = new Map<string, { range?: [number, number]; value: number[] }>();
  for (const line of block.split('\n')) {
    const m = /(_\w+)\s*\(\s*"[^"]*"\s*,\s*(Range\(\s*([-\d.]+)\s*,\s*([-\d.]+)\s*\)|Color)\s*\)\s*=\s*\(?\s*([-\d.,\s]+?)\s*\)?\s*$/.exec(line);
    if (!m) continue;
    found.set(m[1], { range: m[3] === undefined ? undefined : [Number(m[3]), Number(m[4])], value: m[5].split(',').map(Number) });
  }
  return found;
}

const declared = declarations();

export const TOON_GROUPS: { key: ToonGroup; params: ToonParam[] }[] = OFFERED.map((g) => ({
  key: g.key,
  params: g.params.flatMap(([name, step]): ToonParam[] => {
    const d = declared.get(propertyOf(name));
    if (d?.range && d.value.length === 1) return [{ name, kind: 'number', min: d.range[0], max: d.range[1], step, default: d.value[0] }];
    if (d && !d.range && d.value.length >= 3) return [{ name, kind: 'colour', default: [d.value[0], d.value[1], d.value[2]] }];
    console.error(`ForgeSkin editor: the toon shader has no usable property ${propertyOf(name)}; its control is left out.`);
    return [];
  }),
}));
