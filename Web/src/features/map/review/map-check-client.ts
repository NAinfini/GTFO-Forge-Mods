import type {EditorProblem} from '../../../shared/editor/problems.tsx';
import {isRecord} from '../../../forge/json.ts';
import type {MapCheckTaskInput} from './map-check-task.ts';
import type {MapAnalysisInput, MapAnalysisRequest} from './map-analysis-task.ts';
import {SharedSender} from './map-check-shared.ts';

/** A reply computed from another document revision than the request named. It is never shown; callers treat it as dropped. */
export class StaleCheckResult extends Error {
    override name = 'StaleCheckResult';
}

type Job = {request: MapAnalysisRequest; signal: AbortSignal; abort: () => void; resolve: (result: unknown) => void; reject: (error: unknown) => void};

/** One owner per instance; long analyses use separate instances so they cannot block checks. */
export class MapCheckClient {
    private worker: Worker;
    private next = 0;
    private failed = false;
    private failure: unknown;
    private jobs = new Map<number, Job>();
    private pending = new Set<number>();
    private running?: number;
    private ready = false;
    private shared = new SharedSender();
    private readonly abortOwner = () => this.fail(this.signal.reason);
    constructor(private readonly signal: AbortSignal) {
        signal.throwIfAborted();
        this.worker = new Worker(new URL('./map-check-worker.ts', import.meta.url), {type: 'module'});
        this.worker.onmessage = ({data}: MessageEvent<unknown>) => {
            if (this.failed) return;
            if (!isRecord(data) || !Number.isSafeInteger(data.id) || (data.id as number) < 0 || typeof data.kind !== 'string') {
                this.fail(Error('Invalid map analysis response'));
                return;
            }
            if (data.id === 0) {
                if (data.kind === 'ready' && !this.ready) {
                    this.ready = true;
                    this.sendPending();
                    return;
                }
                this.fail(Error(typeof data.error === 'string' ? data.error : 'Invalid map analysis startup response'));
                return;
            }
            const id = data.id as number,
                job = this.jobs.get(id);
            if (job && data.kind !== job.request.kind) {
                this.fail(Error('Mismatched map analysis response kind'));
                return;
            }
            if (job && job.request.revision !== undefined && data.revision !== job.request.revision)
                this.finish(id, false, new StaleCheckResult('Map check answered revision ' + String(data.revision) + ' for revision ' + job.request.revision));
            else if (job) {
                if (typeof data.error === 'string') this.finish(id, false, Error(data.error));
                else if (Object.hasOwn(data, 'result')) this.finish(id, true, data.result);
                else {
                    this.fail(Error('Missing map analysis result'));
                    return;
                }
            }
            if (this.running === id && data.kind === 'authoring-check') this.running = undefined;
            this.sendPending();
        };
        // A worker whose script does not load reports no message.
        this.worker.onerror = event =>
            this.fail(
                Error(event.message ? `${event.message} (${event.filename}:${event.lineno}:${event.colno})` : 'The map analysis worker could not be loaded')
            );
        this.worker.onmessageerror = () => this.fail(Error('Unreadable map analysis response'));
        signal.addEventListener('abort', this.abortOwner, {once: true});
    }
    private finish(id: number, success: boolean, value: unknown) {
        const job = this.jobs.get(id);
        if (!job) return;
        this.jobs.delete(id);
        this.pending.delete(id);
        job.signal.removeEventListener('abort', job.abort);
        if (success) job.resolve(value);
        else job.reject(value);
    }
    private fail(error: unknown) {
        if (this.failed) return;
        this.failed = true;
        this.failure = error;
        this.signal.removeEventListener('abort', this.abortOwner);
        this.worker.onmessage = null;
        this.worker.onerror = null;
        this.worker.onmessageerror = null;
        this.worker.terminate();
        for (const id of this.jobs.keys()) this.finish(id, false, error);
        this.pending.clear();
        this.running = undefined;
    }
    private sendPending() {
        if (!this.ready || this.failed) return;
        // 波次表先答：还有波次表没回来时整份检查不发，不然波次表要排在几十秒的检查后面，关卡问题列表一直写「正在检查波次依赖」。
        const wavesOpen = [...this.jobs.values()].some(job => job.request.kind === 'wave-facts');
        for (const id of this.pending) {
            const job = this.jobs.get(id);
            if (!job) {
                this.pending.delete(id);
                continue;
            }
            if (job.request.kind === 'authoring-check' && (this.running !== undefined || wavesOpen)) continue;
            this.pending.delete(id);
            if (job.request.kind === 'authoring-check') this.running = id;
            // Packing marks branches as held by the worker, so a message that fails to post leaves the table unusable.
            try {
                this.worker.postMessage(this.packed(job.request));
            } catch (error) {
                this.fail(error);
                return;
            }
        }
    }
    private packed(request: MapAnalysisRequest): unknown {
        const release = this.shared.takeReleased();
        if (request.kind === 'authoring-check') {
            // The libraries are megabytes and change rarely; each travels once per version, not with every edit's check.
            const {input} = request,
                {shared} = this;
            const library = <T extends {library?: unknown}>(state: T | undefined) => state && {...state, library: shared.share(state.library)};
            return {
                ...request,
                release,
                input: {
                    ...input,
                    rundown: shared.pack(input.rundown),
                    enemyLibrary: library(input.enemyLibrary),
                    sentryTools: library(input.sentryTools),
                    equipment: input.equipment && {
                        ...input.equipment,
                        catalog: shared.share(input.equipment.catalog),
                        items: shared.share(input.equipment.items)
                    }
                }
            };
        }
        if (request.kind === 'preflight') return {...request, release, rundown: this.shared.pack(request.rundown)};
        // 关卡与房间档案是检查已经送过去的同一批冻结分支：只送编号。
        if (request.kind === 'wave-facts') return {...request, release, project: this.shared.pack(request.project), library: this.shared.pack(request.library)};
        return {...request, release};
    }
    /** Whether the underlying worker has failed and been terminated. */
    get isFailed(): boolean {
        return this.failed;
    }
    /** `revision` is the document revision the input was taken from; a reply for another revision is dropped. */
    check(input: MapCheckTaskInput, signal: AbortSignal, revision?: number): Promise<EditorProblem[]> {
        return this.request<EditorProblem[]>({kind: 'authoring-check', input, revision}, signal);
    }
    request<T>(request: Exclude<MapAnalysisInput, {kind: 'abort-authoring-check'}>, signal: AbortSignal): Promise<T> {
        signal.throwIfAborted();
        if (this.failed) return Promise.reject(this.failure);
        const id = ++this.next;
        return new Promise<T>((resolve, reject) => {
            const abort = () => {
                this.finish(id, false, signal.reason);
                if (this.running === id) {
                    try {
                        this.worker.postMessage({id, kind: 'abort-authoring-check'} satisfies MapAnalysisRequest);
                    } catch (error) {
                        this.fail(error);
                    }
                }
            };
            this.jobs.set(id, {request: {...request, id}, signal, abort, resolve: result => resolve(result as T), reject});
            signal.addEventListener('abort', abort, {once: true});
            this.pending.add(id);
            this.sendPending();
        });
    }
}

/** One worker per document: checks and the game-generation preflight travel through the same client, so a Rundown branch the worker already holds is never sent again. */
const owned = new WeakMap<object, MapCheckClient>();
export function mapCheckClientFor(owner: {signal: AbortSignal}): MapCheckClient {
    let client = owned.get(owner);
    if (!client || (client.isFailed && !owner.signal.aborted)) {
        client = new MapCheckClient(owner.signal);
        owned.set(owner, client);
    }
    return client;
}
