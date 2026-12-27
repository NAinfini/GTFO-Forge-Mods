import '../lib/zod-jitless.ts';
import {answerWorkerCalls} from '../lib/worker-call.ts';
import {openRoomSources, type NativeRoomEntry} from './room-library-sources.ts';
import type {RoomDefinitionRecord} from './room-library-model.ts';

/** A page's vanilla room decoding (detail check, transforms, archive round trip and digests) runs here, off the page thread. */
export type RoomSourceRequest = {key: string; entry: NativeRoomEntry};
answerWorkerCalls<RoomSourceRequest, RoomDefinitionRecord>(async ({key, entry}) => {
    const opened = await openRoomSources();
    if (opened.key !== key) throw Error('Native room source changed');
    return (await opened.context).loadNative(entry);
});
