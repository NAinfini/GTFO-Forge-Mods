import {assetPaths} from '../../forge/asset-paths.ts';
import {lowModelCatalog, mapAssetCatalog, roomAssetCatalog, type MapModelSource} from '../../forge/map/map-catalog.ts';
import {awaitData} from '../../forge/lib/await-data.ts';
import {loadThumbnailAliases} from '../../forge/thumbnail-path.ts';
import {fetchSceneJson, type SceneLoadProgress} from './load-progress.ts';

const path = `/${assetPaths.catalogs}/low-models.json`;
let pending: Promise<MapModelSource[]> | undefined;

/** Page-owned metadata; cancelling one view must not cancel another view's read. */
export async function loadLowModelCatalog(signal?: AbortSignal, progress?: SceneLoadProgress): Promise<MapModelSource[]> {
    signal?.throwIfAborted();
    const operation = progress?.operation(signal),
        shared = !!pending;
    operation?.plan(path);
    pending ??= fetchSceneJson(path, undefined, operation)
        .then(() => lowModelCatalog.get())
        .catch(error => {
            pending = undefined;
            throw error;
        });
    try {
        const models = await (signal ? awaitData(pending, signal) : pending);
        if (shared) operation?.cached(path);
        return models;
    } catch (error) {
        if (!signal?.aborted) operation?.settle(path, true);
        throw error;
    }
}

let previewModels: Promise<MapModelSource[]> | undefined;
/** The models a read-only room or level preview draws (Low models and the vanilla room parts), built once per page. */
export function loadMapPreviewModels(signal?: AbortSignal): Promise<MapModelSource[]> {
    previewModels ??= Promise.all([loadLowModelCatalog(), roomAssetCatalog.load(), loadThumbnailAliases()])
        .then(([low, rooms]) => mapAssetCatalog(low, rooms.models))
        .catch(error => {
            previewModels = undefined;
            throw error;
        });
    return signal ? awaitData(previewModels, signal) : previewModels;
}
