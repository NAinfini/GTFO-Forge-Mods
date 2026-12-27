import geometry, {loadConnectorGeometry} from '../../../forge/room/connector-geometry.ts';
import {loadLowModelCatalog} from '../../../shared/render/low-model-catalog.ts';
import {connectorPartTransform} from '../../../shared/render/map-view-connectors.ts';
import {renderRoomThumbnail} from './map-room-thumbnail.ts';

/** Both functions run inside the renderer page of `build-thumbnails.ts --connection-styles`; the site only shows the published images
 *  (`connection-style-thumbnails.generated.ts`). */
export async function connectionStylePrefabs(): Promise<string[]> {
    await loadConnectorGeometry();
    return Object.keys(geometry.assemblies);
}

/** A sectioned oblique picture (base64 WebP) of one connector assembly, from its measured native parts. */
export async function renderConnectionStyleThumbnail(prefab: string): Promise<string> {
    const [models] = await Promise.all([loadLowModelCatalog(), loadConnectorGeometry()]);
    const assembly = geometry.assemblies[prefab];
    if (!assembly?.placements.length) throw Error('Connection style has no parts to show: ' + prefab);
    const items = assembly.placements.map((part, index) => ({
        id: 'part-' + index,
        assetId: part.assetId,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        geometryTransform: connectorPartTransform(part.matrix)
    }));
    // An 8x8 door stands 8 m tall, wholly above the usual 3.5 m section, which would cut every part away.
    return renderRoomThumbnail({room: {size: [8, 8, 8], items}, ...(prefab.includes('/8x8/') ? {sectionHeight: 12} : {})}, models);
}
