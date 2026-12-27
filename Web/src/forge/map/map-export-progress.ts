/** The CLI and the export Worker publish these same stages (I-DIAG / §3.6). */
import {formatVersion} from '../forge-version.ts';

export const mapExportStages = {
    data: {name: '读取数据', unit: '份', phase: 'data'},
    prepare: {name: '准备作品', unit: '关', phase: 'compile'},
    rooms: {name: '核对房间', unit: '房间', phase: 'compile'},
    native: {name: '编译关卡', unit: '关', phase: 'compile'},
    behaviors: {name: '解析行为', unit: '关', phase: 'compile'},
    placements: {name: '核对摆放', unit: '关', phase: 'compile'},
    plans: {name: '编译行为', unit: '份', phase: 'compile'},
    nativePackage: {name: '生成关卡文件', unit: '关', phase: 'compile'},
    package: {name: '组装作品包', unit: '包', phase: 'compile'},
    validate: {name: '核对导出结果', unit: '包', phase: 'validate'},
    refresh: {name: '核对作品更新', unit: '份', phase: 'refresh'}
} as const;
export type MapExportProgressStage = keyof typeof mapExportStages;
export interface MapExportProgressEvent {
    schemaVersion: string;
    stage: MapExportProgressStage;
    status: 'running' | 'completed' | 'failed';
    completed: number;
    total: number | null;
    elapsedMs: number;
    stageElapsedMs: number;
    itemElapsedMs: number | null;
    level: {id: string; name: string} | null;
    /** RSS is unavailable in a browser. Never substitute heap size for RSS. */
    rssBytes: number | null;
    cache?: 'hit' | 'miss' | 'corrupt';
}
export interface MapExportProgressOptions {
    onProgress?: (event: MapExportProgressEvent) => void;
    rssBytes?: () => number;
}
export interface MapExportProgressStep {
    update: (completed: number, total?: number | null, details?: Pick<Partial<MapExportProgressEvent>, 'level' | 'itemElapsedMs' | 'cache'>) => void;
    finish: (total?: number) => void;
    fail: () => void;
}
/** Each export owns its counters and transient request reference. */
export class MapExportProgress {
    private static readonly references = new Map<string, WeakRef<MapExportProgress>>();
    private referenceId: string | undefined;
    private readonly started = performance.now();
    private readonly active = new Set<MapExportProgressStep>();
    constructor(private readonly options: MapExportProgressOptions = {}) {}
    /** The package writer snapshots its request with structuredClone. Only this
     * transient token crosses that boundary; callbacks never enter package data. */
    reference(): string {
        if (!this.referenceId) {
            this.referenceId = crypto.randomUUID();
            MapExportProgress.references.set(this.referenceId, new WeakRef(this));
        }
        return this.referenceId;
    }
    static resolve(reference: MapExportProgress | string | undefined): MapExportProgress | undefined {
        if (typeof reference !== 'string') return reference;
        const progress = this.references.get(reference)?.deref();
        if (!progress) throw Error('Export progress reference is no longer active');
        return progress;
    }
    dispose(): void {
        if (this.referenceId) MapExportProgress.references.delete(this.referenceId);
        this.referenceId = undefined;
    }
    fail(): void {
        for (const step of this.active) step.fail();
    }
    start(stage: MapExportProgressStage, total: number | null): MapExportProgressStep {
        const started = performance.now();
        let completed = 0,
            ended = false;
        const emit = (status: MapExportProgressEvent['status'], details: Pick<Partial<MapExportProgressEvent>, 'level' | 'itemElapsedMs' | 'cache'> = {}) => {
            const now = performance.now();
            this.options.onProgress?.({
                schemaVersion: formatVersion,
                stage,
                status,
                completed,
                total,
                elapsedMs: now - this.started,
                stageElapsedMs: now - started,
                itemElapsedMs: null,
                level: null,
                rssBytes: this.options.rssBytes?.() ?? null,
                ...details
            });
        };
        emit('running');
        const step: MapExportProgressStep = {
            update: (count, nextTotal = total, details) => {
                if (ended) return;
                completed = count;
                total = nextTotal;
                emit('running', details);
            },
            finish: (count = total ?? completed) => {
                if (ended) return;
                completed = count;
                total = count;
                ended = true;
                this.active.delete(step);
                emit('completed');
            },
            fail: () => {
                if (ended) return;
                ended = true;
                this.active.delete(step);
                emit('failed');
            }
        };
        this.active.add(step);
        return step;
    }
    async run<T>(stage: MapExportProgressStage, total: number, work: (step: MapExportProgressStep) => Promise<T>): Promise<T> {
        const step = this.start(stage, total);
        try {
            const value = await work(step);
            step.finish();
            return value;
        } catch (error) {
            step.fail();
            throw error;
        }
    }
}
