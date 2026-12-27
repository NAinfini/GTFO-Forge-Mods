import {sharedRoomRoot, validateAuthoringProject} from '../../forge/authoring-projects.ts';
import {loadRoomSources, trustedRoomSnapshot, roomPreviewProjection} from '../../forge/room/room-library-sources.ts';
import {roomCatalog} from '../../forge/room/room-library-model.ts';
import {mountRoomViewer} from '../../shared/render/map-room-viewer.ts';
import {mountAuthoringPreview} from '../../shared/ui/authoring-preview.ts';
import type {LibraryProject} from '../../shared/storage/project-library.ts';

/** 房间条目的只读预览：按条目自带的房间档案与站点目录复核后，用地图的房间查看器画出来。 */
export function mountRoomProjectPreview(host: HTMLElement, item: LibraryProject) {
    return mountAuthoringPreview(host, async (host, signal, own) => {
        const sources = await loadRoomSources({signal}),
            archive = await validateAuthoringProject('room', item.project, {roomSources: async () => sources}),
            root = sharedRoomRoot(archive),
            trusted = await trustedRoomSnapshot(sources, archive);
        const room = roomPreviewProjection(root, roomCatalog(archive, trusted));
        signal.throwIfAborted();
        host.replaceChildren();
        const view = mountRoomViewer(host, sources.models, {preview: true});
        own(() => view.dispose());
        await view.show({name: item.name, room});
    });
}
