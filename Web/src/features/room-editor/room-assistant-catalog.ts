import {t} from '../../shared/i18n/i18n.ts';
import {blankStart, type AssistantCatalog} from '../../shared/editor/assistant/assistant-host.ts';
import {preloadDataResources} from '../../forge/lib/data-resource.ts';
import {roomEditorDataResources} from '../../forge/lib/data-resource-paths.ts';
import {templateSubtitle, templateTitle} from '../../forge/map/map-room-labels.ts';
import type {NativeRoomTemplate} from '../../forge/map/map-types.ts';
import {roomPrefabs} from '../../forge/room/room-prefabs.ts';
import {loadRoomSources, type RoomSourceContext} from '../../forge/room/room-library-sources.ts';
import {roomRows, sortRoomTemplates} from './room-editor-library.ts';
import {workStorage} from '../../shared/host-ports.ts';

/** The ids of the two kinds of empty room a script can start beside the vanilla ones. */
export const prefabStart = '$prefab:',
    startRoomStart = '$start';

let sources: Promise<RoomSourceContext> | null = null;
const loadSources = () =>
    (sources ??= preloadDataResources(roomEditorDataResources)
        .then(() => loadRoomSources())
        .catch((error: unknown) => {
            sources = null;
            throw error;
        }));
async function rows() {
    const all = (await loadSources()).templates,
        store = await workStorage().rooms.open();
    try {
        const {entries} = await store.read();
        return {
            all,
            rows: roomRows({
                templates: all.filter(row => row.libraryCategory !== 'subroom'),
                subrooms: all.filter(row => row.libraryCategory === 'subroom'),
                local: entries.map(entry => ({
                    id: entry.id,
                    name: entry.name,
                    sourcePublication: entry.sourcePublication,
                    updatedAt: entry.updatedAt,
                    thumbnail: null,
                    areas: null,
                    unreadable: entry.unreadable
                }))
            })
        };
    } finally {
        store.close();
    }
}
export const catalog: AssistantCatalog = {
    works: async () =>
        (await rows()).rows
            .filter(row => row.category === 'local')
            .map(row => ({id: row.roomId, name: row.name, ...(row.unreadable === null ? {} : {unreadable: row.unreadable})})),
    starts: async () => {
        const read = await rows(),
            entries = new Map(read.all.map(entry => [entry.id, entry as NativeRoomTemplate]));
        const vanilla = sortRoomTemplates(
            read.rows.filter(row => row.category === 'native'),
            'areas'
        ).map(row => {
            const entry = entries.get(row.roomId);
            return {id: row.key, name: entry ? templateTitle(entry) : row.name, ...(entry ? {detail: templateSubtitle(entry)} : {})};
        });
        return [
            {id: blankStart, name: t('roomEditorPage.newRoom.blankName')},
            ...roomPrefabs.map(prefab => ({
                id: prefabStart + prefab.id,
                name: t(prefab.width === prefab.length ? 'roomEditorPage.newRoom.square' : 'roomEditorPage.newRoom.rectangle', {size: prefab.label})
            })),
            {id: startRoomStart, name: t('common.startRoom')},
            ...vanilla
        ];
    }
};
