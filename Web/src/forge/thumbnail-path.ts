import {assetPaths} from './asset-paths.ts';
import {defineDataResource} from './lib/data-resource.ts';
import {thumbnailAliasesPath} from './lib/data-resource-paths.ts';

/** Thumbnails whose images are byte-identical share one file. The table (`thumbnail-content-aliases.generated.json`, written by
 *  `build-thumbnails.ts` after every render) maps a kept stem to the stems that resolve to it (stems are paths below
 *  `assets/thumbnails/` without `.webp`, room images keep their `maps/` folder); this reads it as stem -> kept stem. Pages read the
 *  published copy as a data resource; the build tools that run before publication pass the table they read from the source file. */
export type ThumbnailAliases = ReadonlyMap<string, string>;
export const readThumbnailAliases = (value: unknown): ThumbnailAliases =>
    new Map(Object.entries((value as {aliases: Record<string, string[]>}).aliases).flatMap(([kept, stems]) => stems.map(stem => [stem, kept] as const)));
const aliases = defineDataResource(thumbnailAliasesPath, readThumbnailAliases);
export const loadThumbnailAliases = aliases.load;
/** The published file of the thumbnail named `stem`: its own, or the one it shares an image with. */
export const thumbnailPath = (stem: string, table: ThumbnailAliases = aliases.get()) => `${assetPaths.thumbnails}/${table.get(stem) ?? stem}.webp`;
export const thumbnailFile = (model: {id: string; revision: string}, table?: ThumbnailAliases) => thumbnailPath(model.id + '-' + model.revision, table);
