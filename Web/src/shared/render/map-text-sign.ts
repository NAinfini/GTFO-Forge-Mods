import * as THREE from 'three';
import {textLanguageOf} from '../../forge/text-resource.ts';
import {
    defaultPlacedModelBackgroundPadding,
    defaultPlacedModelTextStyle,
    placedModelTextLineSpacing,
    placedModelTextLineWidth,
    type MapPlacedModel
} from '../../forge/map/map-placed-model.ts';
import type {CustomImage} from '../../forge/custom-image.ts';
import {getLanguage, t} from '../i18n/i18n.ts';
import {imageBoardGeometry} from './map-image-board.ts';
import {signPreviewLanguage} from './sign-preview-language.ts';

const fontPixels = 64,
    padding = 8,
    maxTilePixels = 2048;

/* The game's layout (TextMeshPro with the game's font chain, catalog/native/sign-font.json), which the preview follows:
 * - one em is font size × 0.1 m; Latin comes from Liberation Sans, whose advances are Arial's (the preview measures Arial),
 *   CJK from Noto Sans JP/SC at exactly one em, which the browser's CJK fallback also gives; no extra character spacing;
 * - a line breaks at the last opportunity before the line gets wider than the wrap width: after a space, or on either side
 *   of a CJK character, except before closing and after opening punctuation; a word wider than the line breaks anywhere;
 * - a line is the font's line height (Noto Sans CJK 1.448 em, Liberation Sans 1.150 em) plus the line spacing;
 * - nothing shrinks or clips: a text longer than its board overflows it. */
const cjkLineHeight = 43.44 / 30,
    latinLineHeight = 98.90625 / 86;
const cjk = /[⺀-鿿豈-﫿　-〿＀-￯]/u,
    noLineStart = /^[!%),.:;?\]}、。，：；！？）」』】〕〉》～]/u,
    noLineEnd = /[([{（「『【〔〈《]$/u;
/** May a line end between these two graphemes? */
const breakBetween = (before: string, after: string) =>
    /\s$/u.test(before) || (!/^\s/u.test(after) && (cjk.test(before) || cjk.test(after)) && !noLineStart.test(after) && !noLineEnd.test(before));

/** A readable author preview of the game's text layout (see above); the glyph shapes are the browser's, not the game's font. */
export function mapTextSign(
    value: MapPlacedModel,
    own: <T extends {dispose(): void}>(resource: T) => T,
    pixels?: Pick<CustomImage, 'width' | 'height'>
): THREE.Group {
    const group = new THREE.Group(),
        size = value.sign?.size ?? value.image?.size;
    const onModel = !size;
    if (onModel && !value.text) return group;
    const style = {...defaultPlacedModelTextStyle, backgroundOpacity: value.sign ? 1 : 0, ...value.textStyle};
    const plane = (width: number, height: number, material: THREE.MeshBasicMaterial) =>
        new THREE.Mesh(own(imageBoardGeometry([width, height], {width, height})), own(material));
    // This is an editor hit surface, not background geometry. It writes no pixels.
    if (size) {
        const hit = plane(...size, new THREE.MeshBasicMaterial({side: THREE.DoubleSide, colorWrite: false, depthWrite: false}));
        hit.name = 'Media selection surface';
        group.add(hit);
    }
    const background = (width: number, height: number, y = 0) => {
        const mesh = plane(
            width,
            height,
            new THREE.MeshBasicMaterial({
                color: style.backgroundColor,
                side: THREE.DoubleSide,
                transparent: style.backgroundOpacity < 1,
                opacity: style.backgroundOpacity,
                depthWrite: style.backgroundOpacity === 1,
                toneMapped: false,
                fog: false
            })
        );
        mesh.name = 'Media background';
        mesh.position.set(0, y, 0.01);
        group.add(mesh);
    };
    const margin = (style.backgroundPadding ?? defaultPlacedModelBackgroundPadding) * 2;
    if (value.image && style.backgroundOpacity > 0) background(...size!);
    if (!value.text || (value.image && !pixels)) return group;
    const language = signPreviewLanguage() ?? textLanguageOf(getLanguage());
    const text = value.text.texts[language] ?? value.text.texts[value.text.primaryLanguage] ?? '';
    if (!text) return group;
    if (style.fontSize === 0) {
        if (!value.image && style.backgroundOpacity > 0) background(margin, margin);
        return group;
    }
    const measuring = document.createElement('canvas').getContext('2d');
    if (!measuring) throw Error(t('mapMedia.previewUnavailable'));
    measuring.font = `${fontPixels}px Arial, sans-serif`;
    const fontHeight = style.fontSize * 0.1,
        pixelToWorld = fontHeight / fontPixels;
    const wrapPixels = placedModelTextLineWidth(value, pixels) / pixelToWorld,
        lines: string[] = [];
    const segmenter = new Intl.Segmenter(undefined, {granularity: 'grapheme'});
    for (const paragraph of text.split(/\r\n|\r|\n/)) {
        let line: string[] = [],
            breakAt = 0; // where the next line may start; 0: no opportunity yet
        for (const {segment} of segmenter.segment(paragraph)) {
            if (line.length && breakBetween(line[line.length - 1]!, segment)) breakAt = line.length;
            line.push(segment);
            if (line.length < 2 || measuring.measureText(line.join('')).width <= wrapPixels * (1 + Number.EPSILON * 4)) continue;
            const at = breakAt || line.length - 1;
            lines.push(line.slice(0, at).join(''));
            line = line.slice(at);
            breakAt = 0;
            for (let index = 1; index < line.length; index++) if (breakBetween(line[index - 1]!, line[index]!)) breakAt = index;
        }
        lines.push(line.join(''));
    }
    const pitches = lines.map(line => (cjk.test(line) ? cjkLineHeight : latinLineHeight) * fontHeight + (placedModelTextLineSpacing / 100) * fontHeight);
    const height = pitches.reduce((sum, pitch) => sum + pitch, 0);
    if (!value.image && style.backgroundOpacity > 0) {
        const width = Math.min(
            placedModelTextLineWidth(value),
            lines.reduce((width, line) => Math.max(width, measuring.measureText(line.trimEnd()).width), 0) * pixelToWorld
        );
        // The background hugs the text block: a sign's text is centred on its face, a model label's rests on its anchor.
        background(width + margin, height + margin, onModel ? height / 2 : 0);
    }
    // The top of the text block: a model label grows upward from its anchor, an image's text hangs from the image's top edge.
    const top = onModel ? height : value.image ? Math.min(size![1], (size![0] * pixels!.height) / pixels!.width) / 2 : height / 2;
    let rowTop = top;
    lines.forEach((line, row) => {
        const middle = rowTop - pitches[row]! / 2;
        rowTop -= pitches[row]!;
        if (!line) return; // Empty lines still occupy their full vertical position.
        const width = Math.ceil(measuring.measureText(line).width) + padding * 2,
            height = fontPixels + padding * 2;
        // Tile the raster only. Long lines and excess rows overflow the board,
        // preserving author size and content rather than squeezing or clipping it.
        for (let offset = 0; offset < width; offset += maxTilePixels) {
            const canvas = document.createElement('canvas');
            canvas.width = Math.min(maxTilePixels, width - offset);
            canvas.height = height;
            const context = canvas.getContext('2d');
            if (!context) throw Error(t('mapMedia.previewUnavailable'));
            context.font = measuring.font;
            context.fillStyle = style.color;
            context.textBaseline = 'middle';
            context.fillText(line, padding - offset, height / 2);
            const texture = own(new THREE.CanvasTexture(canvas));
            texture.flipY = false;
            texture.colorSpace = THREE.SRGBColorSpace;
            texture.generateMipmaps = false;
            texture.minFilter = THREE.LinearFilter;
            texture.magFilter = THREE.LinearFilter;
            const label = plane(
                canvas.width * pixelToWorld,
                height * pixelToWorld,
                new THREE.MeshBasicMaterial({
                    map: texture,
                    side: THREE.DoubleSide,
                    transparent: true,
                    depthWrite: false,
                    toneMapped: false,
                    fog: false
                })
            );
            label.name = 'Media text';
            label.position.set((width / 2 - offset - canvas.width / 2) * pixelToWorld, middle, -0.02);
            group.add(label);
        }
    });
    return group;
}
