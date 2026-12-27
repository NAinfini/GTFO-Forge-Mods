import {modelPartSourceName} from '../../shared/render/model-attachment/model-part-copy.ts';
import type {RoomDocument} from '../../forge/room/room-library-model.ts';

/** The name of an attached model of the room; any other object keeps its id (pieces and openings are named by the scene). */
export function roomObjectName(document: RoomDocument, id: string): string {
    const decoration = document.modelAttachments?.find(row => row.id === id);
    if (decoration) return decoration.source.kind === 'composed' ? decoration.source.snapshot.name : modelPartSourceName(decoration.source);
    return id;
}
