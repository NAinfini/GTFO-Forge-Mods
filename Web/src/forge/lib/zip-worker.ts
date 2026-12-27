import {writeZip, zipStreamWriter} from './zip-codec.ts';
import type {ZipWorkerRequest, ZipWorkerReply, ZipStreamRequest, ZipStreamReply} from './zip.ts';
import {errorMessage} from '../json.ts';

const failure = (error: unknown) => ({name: error instanceof Error ? error.name : 'Error', message: errorMessage(error)});
const compress = ({files, limits}: ZipWorkerRequest): ZipWorkerReply => {
    try {
        return {bytes: writeZip(files, limits)};
    } catch (error) {
        return failure(error);
    }
};
let stream: ReturnType<typeof zipStreamWriter> | undefined;
const write = (request: ZipStreamRequest): ZipStreamReply => {
    try {
        if (request.op === 'open') {
            stream = zipStreamWriter(request.limits);
            return {ok: true};
        }
        if (!stream) throw Error('ZIP stream is not open');
        if (request.op === 'add') {
            stream.add(request.name, request.data, request.stored);
            return {ok: true};
        }
        return {ok: true, blob: stream.finish()};
    } catch (error) {
        return failure(error);
    }
};
const scope = globalThis as unknown as {
    postMessage?: (reply: ZipWorkerReply | ZipStreamReply, transfer?: Transferable[]) => void;
    onmessage: (event: MessageEvent<ZipWorkerRequest | ZipStreamRequest>) => void;
};
if (typeof scope.postMessage === 'function') {
    scope.onmessage = ({data}) => {
        if ('op' in data) {
            scope.postMessage!(write(data));
            return;
        }
        const reply = compress(data);
        scope.postMessage!(reply, 'bytes' in reply ? [reply.bytes.buffer] : []);
    };
} else {
    const nodeThreads = 'node:worker_threads';
    const {parentPort, workerData} = (await import(/* @vite-ignore */ nodeThreads)) as typeof import('node:worker_threads');
    if (!parentPort) throw Error('ZIP worker requires a worker thread');
    const reply = compress(workerData);
    parentPort.postMessage(reply, 'bytes' in reply ? [reply.bytes.buffer] : []);
}
