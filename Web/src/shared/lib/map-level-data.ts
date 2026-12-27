import {loadDataResource, preloadDataResources} from '../../forge/lib/data-resource.ts';
import {editorGameFilePath, mapEditorDataResources} from '../../forge/lib/data-resource-paths.ts';

/** 读关卡要的全部数据：地图编辑器那一套、原版字段表与原版游戏数据。地图编辑器的预取、社区作品的读取与只读预览
 *  （社区页只预载核心数据）共用这一个入口；结果进同一份数据缓存，已读过的不会再读。 */
export async function preloadMapLevelData(signal?: AbortSignal): Promise<void> {
    await Promise.all([
        preloadDataResources(
            [...mapEditorDataResources, 'data/native/enemy-shader-properties.json', 'data/workshop/export.json', 'data/maps/rooms.json'],
            signal
        ),
        loadDataResource('data/maps/game/catalog.json', value => value as {files: Record<string, {file: string}>}, signal).then(catalog =>
            preloadDataResources(
                Object.entries(catalog.files).map(([type, entry]) => editorGameFilePath(type, entry.file)),
                signal
            )
        )
    ]);
}
