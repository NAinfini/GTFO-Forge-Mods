import {t} from '../../shared/i18n/i18n.ts';
import {withBlankRoomDesign} from '../../forge/room/blank-room-document.ts';
import {emptyBlankRoomDesign} from '../../forge/room/blank-room-design.ts';
import {roomPrefabDesign, roomPrefabs, type RoomPrefabId} from '../../forge/room/room-prefabs.ts';
import {createRoomDocument, emptyRoomArchive, type RoomDocument} from '../../forge/room/room-library-model.ts';
import type {RoomLibraryStore} from '../../forge/room/room-library-store.ts';
import {loadRoomComponentCatalog} from '../../forge/room/room-component-catalog.ts';
import {blankRoomStartDesign} from '../../forge/room/blank-room-tools.ts';

// Blank rooms are pieces of catalog components: the room workshop loads the component catalog before its pages render.
await loadRoomComponentCatalog();

/** The empty room: no piece and no exit. The author builds any shape from here, piece by piece
 *  or with the one-off tools. */
function emptyRoomDocument(name: string): RoomDocument {
    return withBlankRoomDesign(createRoomDocument(name), emptyBlankRoomDesign());
}

async function adopt(store: RoomLibraryStore, document: RoomDocument): Promise<string> {
    await store.adopt(emptyRoomArchive(), document);
    return document.id;
}

/** 新建一间空房间存进本机房间库，返回它的编号。`name` 不给时用默认名（下同）。 */
export function createBlankRoom(store: RoomLibraryStore, name = t('roomEditorPage.blankName')): Promise<string> {
    return adopt(store, emptyRoomDocument(name));
}

/** 起始房间的常用起手：48 × 48 米、南边一扇中门的普通房间。哪间房是起点由地图选，任何房间都能当起始房间。 */
export function createStartRoom(store: RoomLibraryStore, name = t('common.startRoom')): Promise<string> {
    return adopt(store, withBlankRoomDesign(createRoomDocument(name), blankRoomStartDesign()));
}

/** 从预制件开始：按预制件的铺段参数铺出零件，存成作者自己的房间，之后逐件改，不影响预制件。 */
export function createPrefabRoom(store: RoomLibraryStore, id: RoomPrefabId, name?: string): Promise<string> {
    const prefab = roomPrefabs.find(row => row.id === id);
    if (!prefab) throw Error('Unknown room prefab: ' + id);
    return adopt(store, withBlankRoomDesign(createRoomDocument(name ?? t('roomEditorPage.prefab.name', {size: prefab.label})), roomPrefabDesign(prefab)));
}
