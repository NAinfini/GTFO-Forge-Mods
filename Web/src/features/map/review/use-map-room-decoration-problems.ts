import {useMemo} from 'react';
import type {EditorProblem} from '../../../shared/editor/problems.tsx';
import {roomIdentity} from '../../../forge/room/room-library-model.ts';
import {roomExportBlockerMessage, roomExportReadiness} from '../../../forge/room/room-export-readiness.ts';
import {roomDecorationUses, usePlacedModelCatalog} from '../../room-editor/room-decoration-use.ts';
import {encodeSelection} from '../state/map-selection.ts';
import {useMapStore, type MapState} from '../state/map-state.ts';
import type {MapRundown} from '../../../forge/map/map-document.ts';

type Library = NonNullable<MapRundown['roomLibrary']>;
type RoomRecord = Library['rooms'][number];
type Parts = NonNullable<ReturnType<typeof usePlacedModelCatalog>>;
// 房间定义与模型库都是不变的值：同一份定义、同一份模型库只判一次（一笔编辑只换了改到的那一关，房间定义原样共用）。
const indexes = new WeakMap<readonly RoomRecord[], Map<string, RoomRecord>>();
function libraryIndex(rooms: readonly RoomRecord[]) {
    let index = indexes.get(rooms);
    if (!index) {
        index = new Map();
        for (const row of rooms) {
            const key = roomIdentity(row.reference);
            if (!index.has(key)) index.set(key, row);
        }
        indexes.set(rooms, index);
    }
    return index;
}
const blockers = new WeakMap<RoomRecord['document'], {parts: Parts; blocker: ReturnType<typeof roomExportReadiness>['blockers'][number] | undefined}>();
function decorationBlocker(document: RoomRecord['document'], parts: Parts) {
    const cached = blockers.get(document);
    if (cached?.parts === parts) return cached.blocker;
    const blocker = roomExportReadiness(document, roomDecorationUses(document.modelAttachments!, parts)).blockers.find(row => row.kind === 'decoration');
    blockers.set(document, {parts, blocker});
    return blocker;
}

/** Decorations of a level's rooms that cannot go into the game. Same rule and same readiness function as the room workshop's check and the
 *  export, read from the room definitions the map locked. The model library loads on the page, so the rows appear once it has. */
export function useMapRoomDecorationProblems(state: MapState, expeditionId?: string): EditorProblem[] {
    const [rundown] = useMapStore(state, s => [s.doc.rundown, s.doc.partsRevision] as const);
    const parts = usePlacedModelCatalog();
    return useMemo(() => {
        if (!rundown || !parts) return [];
        const problems: EditorProblem[] = [];
        const records = rundown.roomLibrary ? libraryIndex(rundown.roomLibrary.rooms) : null;
        for (const entry of rundown.expeditions)
            if (!expeditionId || entry.id === expeditionId)
                for (const room of entry.project.rooms) {
                    const record = room.reference && records?.get(roomIdentity(room.reference));
                    if (!record?.document.modelAttachments?.length) continue;
                    const blocker = decorationBlocker(record.document, parts);
                    if (blocker?.kind !== 'decoration') continue;
                    const names = new Map(
                        record.document.modelAttachments.map(row => [
                            row.id,
                            row.source.kind === 'composed' ? row.source.snapshot.name : row.source.locator.resourceName.split('/').at(-1)!
                        ])
                    );
                    problems.push({
                        id: entry.id + ':room-decoration:' + room.id,
                        severity: 'blocker',
                        message: roomExportBlockerMessage(blocker, room.name, id => names.get(id) ?? id),
                        field: {object: encodeSelection({type: 'room', id: room.id}), page: 'settings', field: ''}
                    });
                }
        return problems;
    }, [rundown, parts, expeditionId]);
}
