import {deepCopyForgeJson} from '../json.ts';
import {imageDataUrl, type CustomImage} from '../custom-image.ts';
import type {PlacedModelImage} from './map-placed-model.ts';
import {previewImageReference, previewImageSource, type PreviewImage} from './map-preview-image.ts';

/** What the picture chooser hands back for an image board: an uploaded picture (a snapshot saved with the work) or a
 *  site-made preview of an enemy. */
export type BoardPicture = {kind: 'upload'; image: CustomImage} | {kind: 'preview'; preview: PreviewImage; name: string};

export const boardPictureName = (picture: BoardPicture) => (picture.kind === 'upload' ? picture.image.name : picture.name);
export const boardPicturePixels = (picture: BoardPicture): {width: number; height: number} => (picture.kind === 'upload' ? picture.image : picture.preview);
export const boardPictureSource = (picture: BoardPicture) => (picture.kind === 'upload' ? imageDataUrl(picture.image) : previewImageSource(picture.preview));

/** The board's picture reference. An upload also needs its snapshot added to `project.images`; a preview carries itself. */
export function boardPictureImage(picture: BoardPicture, size: [number, number]): PlacedModelImage {
    return picture.kind === 'upload'
        ? {reference: deepCopyForgeJson(picture.image.reference), size: [...size]}
        : {reference: previewImageReference(picture.preview), size: [...size], preview: deepCopyForgeJson(picture.preview)};
}
