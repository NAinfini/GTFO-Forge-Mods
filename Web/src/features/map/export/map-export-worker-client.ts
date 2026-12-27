import {PackageMapValidationError} from '../map-package-errors.ts';
import type {MapExportWorkerRequest, MapExportWorkerReply, MapExportStage} from './map-export-worker.ts';
import type {WorkshopEquipmentItem} from '../../../forge/rundown-equipment-reference.ts';
import {mapExportStages, type MapExportProgressEvent} from '../../../forge/map/map-export-progress.ts';
import {errorMessage} from '../../../forge/json.ts';

export interface MapExportWorkerDiagnostic {
    kind: 'worker-error' | 'message-decode';
    message: string;
    filename: string;
    line: number;
    column: number;
    /** Null means the worker failed before confirming even its first phase. */
    lastConfirmedStage: MapExportStage | null;
}
export class MapExportWorkerError extends Error {
    readonly diagnostic: MapExportWorkerDiagnostic;
    constructor(summary: string, event: Pick<ErrorEvent, 'message' | 'filename' | 'lineno' | 'colno' | 'error'>, stage: MapExportStage | null) {
        super(event.message ? summary + '\n' + event.message : summary, {cause: event.error});
        this.name = 'MapExportWorkerError';
        this.diagnostic = {
            kind: 'worker-error',
            message: event.message,
            filename: event.filename,
            line: event.lineno,
            column: event.colno,
            lastConfirmedStage: stage
        };
    }
}
export class MapExportMessageDecodeError extends Error {
    readonly diagnostic: MapExportWorkerDiagnostic;
    constructor(summary: string, stage: MapExportStage | null) {
        super(summary);
        this.name = 'MapExportMessageDecodeError';
        this.diagnostic = {kind: 'message-decode', message: summary, filename: '', line: 0, column: 0, lastConfirmedStage: stage};
    }
}

export type MapExportWorkerFailure = Extract<MapExportWorkerReply, {kind: 'failure'}>;
/** Preserve the original compiler error class; transport failures have separate classes above. */
export function restoreMapExportFailure(
    data: MapExportWorkerFailure,
    factories: {
        identity: (data: MapExportWorkerFailure) => Error;
        equipment: (data: MapExportWorkerFailure) => Error;
        reference?: (data: MapExportWorkerFailure) => Error | null;
    }
): Error {
    const nativeErrors = {Error, TypeError, RangeError, ReferenceError, SyntaxError, URIError, EvalError};
    const Constructor = Object.hasOwn(nativeErrors, data.name) ? nativeErrors[data.name as keyof typeof nativeErrors] : Error;
    const referenceError = data.equipmentIssue ? factories.reference?.(data) : undefined;
    const error =
        referenceError ??
        (data.mapIssues
            ? new PackageMapValidationError(data.mapIssues)
            : data.code === 'content-id-collision' && data.conflicts?.length
              ? factories.identity(data)
              : data.issues
                ? factories.equipment(data)
                : new Constructor(data.message));
    if (!referenceError) error.message = data.message;
    // Standard errors keep their concrete native constructor; other ordinary errors retain their name.
    if (!referenceError && !data.mapIssues && !data.issues && !data.conflicts?.length) error.name = data.name;
    if (data.stack) error.stack = data.stack;
    return error;
}

interface ExportWorker {
    onmessage: ((event: MessageEvent<MapExportWorkerReply>) => void) | null;
    onerror: ((event: ErrorEvent) => void) | null;
    onmessageerror: ((event: MessageEvent) => void) | null;
    postMessage: (message: unknown) => void;
    terminate: () => void;
}
type WorkerDone = Extract<MapExportWorkerReply, {kind: 'done'}>['submission'];

/** One invocation owns one worker and listener set. Structured compiler refusals must not be
 * confused with a boot/runtime crash or a message that could not be decoded by the browser. */
export function runMapExportWorker(
    request: MapExportWorkerRequest,
    signal: AbortSignal,
    options: {
        createWorker: () => ExportWorker;
        readEquipment: (request: Extract<MapExportWorkerReply, {kind: 'read-equipment'}>) => Promise<WorkshopEquipmentItem[]>;
        failure: (failure: MapExportWorkerFailure) => Error;
        workerFailure: () => string;
        messageDecodeFailure: () => string;
        progress?: (stage: MapExportStage, event: MapExportProgressEvent) => void;
    }
): Promise<WorkerDone & {snapshot: MapExportWorkerRequest['rundown']}> {
    signal.throwIfAborted();
    return new Promise((resolve, reject) => {
        const worker = options.createWorker();
        let settled = false,
            lastConfirmedStage: MapExportStage | null = null;
        const finish = (settle: () => void) => {
            if (settled) return;
            settled = true;
            signal.removeEventListener('abort', abort);
            worker.onmessage = null;
            worker.onerror = null;
            worker.onmessageerror = null;
            try {
                worker.terminate();
                settle();
            } catch (error) {
                reject(error);
            }
        };
        const abort = () => finish(() => reject(signal.reason));
        signal.addEventListener('abort', abort, {once: true});
        worker.onmessage = ({data}) => {
            if (settled) return;
            if (data.kind === 'progress') {
                try {
                    if (!data.progress || data.progress.schemaVersion !== '1.0.0' || !Object.hasOwn(mapExportStages, data.progress.stage))
                        throw Error(options.messageDecodeFailure());
                    const stage = mapExportStages[data.progress.stage].phase;
                    lastConfirmedStage = stage;
                    options.progress?.(stage, data.progress);
                } catch (error) {
                    finish(() => reject(error));
                }
            } else if (data.kind === 'read-equipment')
                void Promise.resolve()
                    .then(() => options.readEquipment(data))
                    .then(
                        equipment => {
                            if (!settled)
                                try {
                                    worker.postMessage({kind: 'equipment', equipment});
                                } catch (error) {
                                    finish(() => reject(error));
                                }
                        },
                        error => {
                            if (!settled)
                                try {
                                    worker.postMessage({
                                        kind: 'equipment-failure',
                                        message: errorMessage(error),
                                        ...(error instanceof Error && 'issue' in error ? {equipmentIssue: error.issue} : {})
                                    });
                                } catch (error) {
                                    finish(() => reject(error));
                                }
                        }
                    );
            else if (data.kind === 'done') finish(() => resolve({...data.submission, snapshot: request.rundown}));
            else finish(() => reject(options.failure(data)));
        };
        worker.onerror = event => finish(() => reject(new MapExportWorkerError(options.workerFailure(), event, lastConfirmedStage)));
        worker.onmessageerror = () => finish(() => reject(new MapExportMessageDecodeError(options.messageDecodeFailure(), lastConfirmedStage)));
        if (signal.aborted) {
            abort();
            return;
        }
        try {
            worker.postMessage(request);
        } catch (error) {
            finish(() => reject(error));
        }
    });
}
