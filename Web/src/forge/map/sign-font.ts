import {defineDataResource} from '../lib/data-resource.ts';
const projectionResource = defineDataResource('data/native/sign-font.json', value => value as {supportedCodePointRanges: number[][]});
/** In the editor only the placed-model panel's glyph notice reads the font, so it is fetched with that notice, not with the page. */
export const loadSignFont = (signal?: AbortSignal) => projectionResource.load(signal);

/** Sorted inclusive [first, last] code-point runs the font chain draws. */

function supported(codePoint: number): boolean {
    const supportedRanges = projectionResource.get().supportedCodePointRanges;
    let low = 0,
        high = supportedRanges.length - 1;
    while (low <= high) {
        const middle = (low + high) >> 1,
            range = supportedRanges[middle]!;
        if (codePoint < range[0]!) high = middle - 1;
        else if (codePoint > range[1]!) low = middle + 1;
        else return true;
    }
    return false;
}

/** Characters the game's placed-model TextMeshPro font chain cannot draw. */
export function unsupportedSignCharacters(text: string): string[] {
    const result: string[] = [],
        seen = new Set<number>();
    for (const character of text) {
        const codePoint = character.codePointAt(0)!;
        if (seen.has(codePoint) || supported(codePoint)) continue;
        seen.add(codePoint);
        result.push(character);
    }
    return result;
}
