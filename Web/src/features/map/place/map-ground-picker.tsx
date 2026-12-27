import {defaultGroundPoint, placementGround, type PlacementGround} from '../../../forge/map/map-placement-ground.ts';
import {loadPlacementGround, type PlacementAssetReader} from '../../../forge/map/map-placement-ground-loader.ts';
import type {MapRoom} from '../../../forge/map/map-types.ts';
import {fetchPreviewModel} from '../../../shared/storage/model-cache.ts';
import type {MapState} from '../state/map-state.ts';

/** Model files go through the same versioned cache as the 3D preview; data files are plain reads. */
const readPlacementAsset: PlacementAssetReader = async (path, revision) => {
    const response = revision === undefined ? await fetch('/' + path) : await fetchPreviewModel('/' + path + '?v=' + revision);
    if (!response.ok) throw Error('fixed_floor_missing');
    return response.arrayBuffer();
};

/** 读地面不能换掉正在编辑的工程。格位副本和未展开的房间按同一份引用取缓存，避免反复展开。 */
export async function roomPlacementGround(store: MapState, room: MapRoom): Promise<PlacementGround> {
    if (!room.items) {
        const cached = placementGround(room);
        if (cached) return cached;
    }
    return loadPlacementGround(await store.doc.expandedRoom(room), store.doc.nativeTemplates, store.doc.catalog, readPlacementAsset);
}
/** 没给落点时放到哪：读得出地面就是默认空地；读不出（或房间没有一块空地）就放在房间平面中心、高度 0。
 *  放置从不因为地面读不出而失败（所有者裁定）；作者随后在 3D 里点地面定位。 */
export async function roomDropPoint(store: MapState, room: MapRoom): Promise<[number, number, number]> {
    try {
        return defaultGroundPoint(room, await roomPlacementGround(store, room));
    } catch {
        return [0, 0, 0];
    }
}
