import RoomPreparationWorker from './room-preparation.worker.ts?worker';
import {getLanguage} from '../../shared/i18n/i18n.ts';
import {createWorkerCalls} from '../../forge/lib/worker-call.ts';
import {shareHostWithWorker} from '../../shared/desktop-ports.ts';
import {freezeForgeJsonInSteps} from '../../forge/json.ts';
import type {RoomDocument} from '../../forge/room/room-library-model.ts';
import type {VanillaRoomCopyLoss} from '../../forge/room/vanilla-room-copy.ts';
import type {RoomSessionData} from './room-session.ts';
import type {RoomPreparationRequest, RoomPreparationReply} from './room-preparation.worker.ts';

export interface RoomPreparation {
    copy(id: string, name: string): Promise<{id: string; document: RoomDocument; loss: VanillaRoomCopyLoss}>;
    open(id: string, signal: AbortSignal): Promise<RoomSessionData>;
}
/** One worker per page lifetime: parsing, hashing and IndexedDB validation never block viewport input. */
export function createRoomPreparation(signal: AbortSignal): RoomPreparation {
    const worker = createWorkerCalls<RoomPreparationRequest, RoomPreparationReply>(() => shareHostWithWorker(new RoomPreparationWorker()), 'Room preparation');
    signal.addEventListener('abort', () => worker.stop(signal.reason), {once: true});
    const run = (input: {kind: 'copy'; id: string; name: string} | {kind: 'open'; id: string}, operationSignal?: AbortSignal) => {
        signal.throwIfAborted();
        return worker.call({...input, language: getLanguage()}, operationSignal);
    };
    return {
        async copy(id, name) {
            const reply = await run({kind: 'copy', id, name});
            if (reply.kind !== 'copy') throw Error('Unexpected room preparation response');
            return reply.value;
        },
        async open(id, operationSignal) {
            const reply = await run({kind: 'open', id}, operationSignal);
            if (reply.kind !== 'open') throw Error('Unexpected room preparation response');
            // postMessage clones lose immutability. Re-admit the owned, already verified worker output once.
            const freezeSignal = AbortSignal.any([signal, operationSignal]);
            await freezeForgeJsonInSteps(reply.value.archive, freezeSignal);
            await freezeForgeJsonInSteps(reply.value.base, freezeSignal);
            freezeSignal.throwIfAborted();
            return reply.value;
        }
    };
}
