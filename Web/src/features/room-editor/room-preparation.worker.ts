import '../../forge/lib/zod-jitless.ts';
import {setLanguage} from '../../shared/i18n/i18n.ts';
import {answerWorkerCalls} from '../../forge/lib/worker-call.ts';
import {loadRoomSources} from '../../forge/room/room-library-sources.ts';
import type {RoomLibraryStore} from '../../forge/room/room-library-store.ts';
import {copyNativeRoom, openRoomSession, type RoomSessionData} from './room-session.ts';
import type {RoomDocument} from '../../forge/room/room-library-model.ts';
import type {VanillaRoomCopyLoss} from '../../forge/room/vanilla-room-copy.ts';
import {workStorage} from '../../shared/host-ports.ts';
import {installWorkerHostPorts} from '../../shared/desktop-ports.ts';

// In the local workshop the page lends this worker its work files before the first request.
installWorkerHostPorts();
export type RoomPreparationRequest = {language: string} & ({kind: 'copy'; id: string; name: string} | {kind: 'open'; id: string});
export type RoomPreparationReply =
    | {kind: 'copy'; value: {id: string; document: RoomDocument; loss: VanillaRoomCopyLoss}}
    | {kind: 'open'; value: RoomSessionData};
let sources: ReturnType<typeof loadRoomSources> | undefined, store: Promise<RoomLibraryStore> | undefined;
answerWorkerCalls<RoomPreparationRequest, RoomPreparationReply>(async data => {
    await setLanguage(data.language);
    const [library, trusted] = await Promise.all([
        (store ??= workStorage()
            .rooms.open()
            .catch(error => {
                store = undefined;
                throw error;
            })),
        (sources ??= loadRoomSources().catch(error => {
            sources = undefined;
            throw error;
        }))
    ]);
    if (data.kind === 'open') return {kind: 'open', value: await openRoomSession(library, trusted, data.id)};
    const entry = trusted.templates.find(row => row.id === data.id);
    if (!entry) throw Error('Room template is missing');
    return {kind: 'copy', value: await copyNativeRoom(library, entry, data.name)};
});
