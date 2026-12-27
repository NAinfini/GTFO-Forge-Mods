import type {RoomDocument, RoomNativeEvidence} from './room-library-model.ts';
import {hashResourceContent} from '../resource-schema.ts';

export function nativeRoomOrigin(native: RoomNativeEvidence | null) {
    return native ? {templateId: native.templateId, sourcePrefab: native.sourcePrefab, sourceArea: native.sourceArea} : null;
}
/** A vanilla room is identified by where it sits in the game, never by what our extraction made of it:
 *  the identity stays while the game does not change, however the published data is rebuilt. */
export function nativeRoomIdentity(document: RoomDocument) {
    return {id: document.id, native: nativeRoomOrigin(document.native)};
}
export function roomContentRevision(document: RoomDocument): Promise<string> {
    if (document.id.startsWith('forge.native.room:')) return hashResourceContent(nativeRoomIdentity(document));
    const {origin: _origin, ...content} = document;
    return hashResourceContent(content);
}
