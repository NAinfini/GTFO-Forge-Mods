import {customImageKey, exportCustomImagePng, imageBytesSha256, readCustomImages, verifyCustomImages, type CustomImage} from '../custom-image.ts';
import type {MapPlacedModel} from './map-placed-model.ts';
import {exportPreviewImagePng, type CurrentWorkStamps, type PreviewImage} from './map-preview-image.ts';
import {rightsNote, type ExportResources} from '../resource-snapshot.ts';
import {t} from '../../shared/i18n/i18n.ts';

interface ImageBoardProject {
    images?: readonly CustomImage[];
    placedModels?: readonly MapPlacedModel[];
    /** The enemy works this level locked when they were placed; a work preview is judged against these versions. */
    native?: {blocks: readonly {enemySource?: {workId: string; digest: string}}[]};
}

interface PreviewRow {
    name: string;
    key: string;
    preview: PreviewImage;
    stamps: CurrentWorkStamps;
}

/** Only the boards in the selected export contribute image bytes. Library changes are independent. */
function referencedMapImages(project: ImageBoardProject): {uploads: CustomImage[]; previews: PreviewRow[]} {
    const images = readCustomImages(project.images ?? []),
        byKey = new Map(images.map(image => [customImageKey(image.reference), image])),
        used = new Map<string, CustomImage>();
    const stamps: CurrentWorkStamps = new Map(
        (project.native?.blocks ?? []).flatMap(block => (block.enemySource ? [[block.enemySource.workId, block.enemySource.digest] as const] : []))
    );
    const previews: PreviewRow[] = [];
    for (const board of project.placedModels ?? []) {
        if (!board.image) continue;
        const key = customImageKey(board.image.reference);
        if (board.image.preview) {
            previews.push({name: board.name, key, preview: board.image.preview, stamps});
            continue;
        }
        const image = byKey.get(key);
        if (!image) throw Error(t('customImage.problem.image_missing', {name: board.name}));
        used.set(key, image);
    }
    return {uploads: [...used.values()], previews};
}

/** Source identity remains locked to the upload; a PNG representation has its own byte hash. A preview picture is
 *  checked against its locked version and converted from the site's own WebP; a missing, outdated or unconvertible one
 *  refuses the export (PreviewImageError) and is never replaced. Equal PNG bytes are written once. A community picture
 *  that has been deleted stays out of the package and goes on the export's list. */
export async function collectImageBoardFiles(
    projects: readonly ImageBoardProject[],
    pluginFolder: string,
    resources?: ExportResources
): Promise<{files: Record<string, Uint8Array>; imageHashes: ReadonlyMap<string, string>}> {
    const used = new Map<string, CustomImage>(),
        previews: PreviewRow[] = [];
    for (const project of projects) {
        const referenced = referencedMapImages(project);
        for (const image of referenced.uploads) used.set(customImageKey(image.reference), image);
        previews.push(...referenced.previews);
    }
    await verifyCustomImages([...used.values()]);
    const files: Record<string, Uint8Array> = {},
        imageHashes = new Map<string, string>();
    for (const [key, row] of used) {
        const data = row.data || (await resources?.image(row.reference)) || '';
        if (!data) {
            resources?.ledger.gone({kind: 'image', id: row.reference.id, name: row.name});
            continue;
        }
        const bytes = await exportCustomImagePng({...row, data}),
            sha256 = await imageBytesSha256(bytes);
        files[pluginFolder + '/forge/resources/' + sha256 + '.png'] = bytes;
        imageHashes.set(key, sha256);
        resources?.ledger.ship({
            kind: 'image',
            id: row.reference.id,
            name: row.name,
            ...(row.author ? {author: row.author} : {}),
            ...(row.rights ? {rights: rightsNote(row.rights)!} : {})
        });
    }
    for (const row of previews) {
        const {png, sha256} = await exportPreviewImagePng(row.preview, row.name, row.stamps);
        files[pluginFolder + '/forge/resources/' + sha256 + '.png'] = png;
        imageHashes.set(row.key, sha256);
    }
    return {files, imageHashes};
}
