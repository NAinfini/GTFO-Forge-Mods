import type {ContentPackSnapshot} from '../../forge/model-library-catalog.ts';
import {freezeForgeJson} from '../../forge/json.ts';
import {emptyRoomArchive, makeRoomRecord, type RoomDocument, type RoomLibraryArchive} from '../../forge/room/room-library-model.ts';
import {
    mergeRoomArchives,
    portableRoomArchive,
    trustedRoomSnapshot,
    type NativeRoomEntry,
    type RoomSourceContext
} from '../../forge/room/room-library-sources.ts';
import {loadRoomComponentCatalog} from '../../forge/room/room-component-catalog.ts';
import {vanillaRoomCopy, type VanillaRoomCopyLoss} from '../../forge/room/vanilla-room-copy.ts';
import type {RoomDraftBase, RoomLibraryStore} from '../../forge/room/room-library-store.ts';

export interface RoomSessionData {
    id: string;
    document: RoomDocument;
    archive: RoomLibraryArchive;
    base: ContentPackSnapshot;
    /** 打开时库里的那一份：自动保存据此不盖掉别的标签页或地图后来的改动。 */
    draft: RoomDraftBase;
}
export interface RoomSession extends RoomSessionData {
    store: RoomLibraryStore;
    sources: RoomSourceContext;
}

/** Only this room and its composition enter the session. Drafts remain editable. */
export async function openRoomSession(store: RoomLibraryStore, sources: RoomSourceContext, id: string): Promise<RoomSessionData> {
    // 先记草稿时间再读内容：中间别处又写了一次，本页拿到新内容配旧时间，只会多报一次冲突，不会盖掉别处的改动。
    const {updatedAt} = await store.draftState(id),
        document = await store.open(id),
        stored = freezeForgeJson(await store.archiveFor(document));
    const record = freezeForgeJson(await makeRoomRecord(document));
    const joined = mergeRoomArchives(stored, {...emptyRoomArchive(), rooms: [record]});
    const archive = freezeForgeJson(
        portableRoomArchive(joined, [record.reference], {packages: [], profiles: [], assets: [], resources: sources.resourceRecords})
    );
    const base = freezeForgeJson(await trustedRoomSnapshot(sources, archive));
    return {id, document, archive, base, draft: {updatedAt, revision: record.reference.revision}};
}

/** A copy of a vanilla room is a new part-list room of its own (vanilla-room-copy.ts): it keeps no link to the vanilla room. */
export async function copyNativeRoom(
    store: RoomLibraryStore,
    entry: NativeRoomEntry,
    name = entry.name
): Promise<{id: string; document: RoomDocument; loss: VanillaRoomCopyLoss}> {
    await loadRoomComponentCatalog();
    const {document, loss} = await vanillaRoomCopy(entry.id, name);
    await store.adopt(emptyRoomArchive(), document);
    return {id: document.id, document, loss};
}
