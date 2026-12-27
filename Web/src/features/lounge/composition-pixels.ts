import {paletteRamp, type SpriteRuntimeSet as SpriteSet} from '../../forge/pixel/sprite-manifest.ts';
import type {LoungeColors, LoungeColorGroup} from '../../forge/api-contract.ts';
export interface DepthCompositeLayer {
    /** Decoded RGBA colour pixels. */
    colour: Uint8ClampedArray;
    /** Opaque RGBA data: R/G are the native visibility rank; B is 1 clothing / 4 body / 2 outline / 3 shadow. */
    depth: Uint8ClampedArray;
}

export function compositeDepthLayer(out: Uint8ClampedArray, nearest: Uint16Array, classes: Uint8Array, {colour, depth}: DepthCompositeLayer) {
    for (let pixel = 0; pixel < nearest.length; pixel++) {
        const at = pixel * 4,
            alpha = colour[at + 3],
            depthAlpha = depth[at + 3],
            kind = depth[at + 2],
            visibilityRank = (depth[at] << 8) | depth[at + 1];
        if (alpha !== 0 && alpha !== 255) throw Error('Depth composite colour pixels must be fully opaque or transparent');
        if (depthAlpha !== 0 && depthAlpha !== 255) throw Error('Depth composite data pixels must be fully opaque or transparent');
        if (alpha === 0) continue;
        if (depthAlpha !== 255 || visibilityRank === 0) throw Error('Opaque colour pixel has no opaque non-zero visibility rank');
        if (kind < 1 || kind > 4) throw Error('Depth composite data pixel has invalid surface class: ' + kind);
        const previous = classes[pixel];
        const priority = surfaceClassPriority[kind],
            previousPriority = surfaceClassPriority[previous];
        if (previous !== 0 && (priority > previousPriority || (priority === previousPriority && visibilityRank >= nearest[pixel]))) continue;
        nearest[pixel] = visibilityRank;
        classes[pixel] = kind;
        out[at] = colour[at];
        out[at + 1] = colour[at + 1];
        out[at + 2] = colour[at + 2];
        out[at + 3] = 255;
    }
}
const surfaceClassPriority = [0, 1, 2, 3, 1] as const;

const rgb = (hex: string) => parseInt(hex.slice(1), 16);
type ColourOverride = readonly [offset: number, length: number, paletteIndex: number];
export type ColourOverrides = readonly ColourOverride[] | readonly number[] | Uint32Array;
/** RGB fallback for a decoded page. The first palette index owning an RGB is canonical; later aliases use colourOverrides. */
function colourReplacements(set: SpriteSet, colors: LoungeColors): Map<number, number> {
    const replacements = new Map<number, number>(),
        seen = new Set<number>();
    for (const slot of set.palette ?? []) {
        const chosen = colors[slot.id as LoungeColorGroup],
            from = paletteRamp(slot.base),
            to = chosen ? paletteRamp(chosen) : from;
        from.forEach((colour, index) => {
            const key = rgb(colour);
            if (seen.has(key)) return;
            seen.add(key);
            if (chosen && chosen.toLowerCase() !== slot.base) replacements.set(key, rgb(to[index]));
        });
    }
    return replacements;
}

function indexReplacements(set: SpriteSet, colors: LoungeColors): Map<number, number> {
    const replacements = new Map<number, number>();
    for (const slot of set.palette ?? []) {
        const chosen = colors[slot.id as LoungeColorGroup];
        if (!chosen || chosen.toLowerCase() === slot.base) continue;
        paletteRamp(chosen).forEach((colour, shade) => replacements.set(slot.firstIndex + shade, rgb(colour)));
    }
    return replacements;
}

/** Recolour decoded RGBA pixels in place, using true palette indices where one source RGB has multiple meanings. */
export function recolourPixels(
    data: Uint8ClampedArray,
    set: SpriteSet,
    colors: LoungeColors,
    overrides: ColourOverrides = [],
    region?: {x: number; y: number; width: number; pageWidth: number}
): boolean {
    const replacements = colourReplacements(set, colors),
        indexed = indexReplacements(set, colors);
    if (!replacements.size && !indexed.size) return false;
    const flat = typeof overrides[0] === 'number',
        count = flat ? overrides.length / 3 : overrides.length;
    const at = (span: number, field: number) =>
        flat ? (overrides as readonly number[])[span * 3 + field] : (overrides as readonly ColourOverride[])[span][field];
    let changed = false,
        span = 0;
    for (let pixel = 0; pixel * 4 < data.length; pixel++) {
        const source = region ? (Math.floor(pixel / region.width) + region.y) * region.pageWidth + (pixel % region.width) + region.x : pixel;
        while (span < count && source >= at(span, 0) + at(span, 1)) span++;
        const i = pixel * 4;
        const next = span < count && source >= at(span, 0) ? indexed.get(at(span, 2)) : replacements.get((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]);
        if (next === undefined || data[i + 3] === 0) continue;
        data[i] = next >> 16;
        data[i + 1] = (next >> 8) & 255;
        data[i + 2] = next & 255;
        changed = true;
    }
    return changed;
}
