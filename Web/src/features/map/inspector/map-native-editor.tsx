import {loadNativeGameData} from '../state/native-game-load.ts';
import {createListeners} from '../../../forge/lib/listeners.ts';
import {nativeExportIssueSelection} from '../review/map-native-export-problems.ts';
import {mapCheckClientFor, StaleCheckResult} from '../review/map-check-client.ts';
import {locateProgression, progressionObjectForSelection} from '../review/map-progression-locate.ts';
import {mapControlsVisible} from '../../../forge/map/map-fields.ts';
import {settled} from '../../../forge/storage/transaction-settle.ts';

import {MapField} from './map-fields.tsx';
import {zoneAliasText, zoneTitle} from '../../../forge/map/map-zone-alias.ts';
import {useEffect, useRef, useState, useSyncExternalStore} from 'react';
import type {ReactNode} from 'react';
import {X} from 'lucide-react';
import {getLanguage, t} from '../../../shared/i18n/i18n.ts';
import {openDialog} from '../../../shared/ui/dialog-host.tsx';
import {DialogFooter, DialogHeader, DialogTitle} from '../../../shared/ui/dialog.tsx';
import {Button, IconButton} from '../../../shared/ui/button.tsx';
import {Progress} from '../../../shared/ui/progress.tsx';
import {ChoiceField, MapDraftContext} from './map-fields.tsx';
import type {MapState, MapNativeEditorApi} from '../state/map-state.ts';
import {ObjectivePlacementEditor, ObjectiveSetup, hasObjectivePlacement} from '../level/map-native-objectives.tsx';
import {objectiveKey, planObjectives} from '../../../forge/map/map-objective-zones.ts';
import {objectiveSetup} from '../map-native-setup.ts';
import {stopAudioPreview} from '../../audio/audio-preview.ts';
import {afterPaint} from '../../../shared/lib/after-paint.ts';
import {nativeAt, referenceRepairRows, type NativeEdit, type NativeMutate, type NativePath, type ReferenceRepairRow} from './map-native-editor-model.ts';
import {editNativeBlock} from '../../../forge/map/map-native-document.ts';
import {nativeContentIssues, validateNativeExpedition} from '../../../forge/map/map-game.ts';
import {nativeNumber, nativeObjects, objectiveNames} from '../../../forge/map/map-native-values.ts';
import {type NativeEditingDocument, type NativeGameCatalog, type NativeGameData} from '../../../forge/map/map-native-types.ts';
import {createNativeEditingView, createObjective, submitNativeEdit} from '../../../forge/map/map-native-authoring.ts';
import {loadGameText} from '../../../forge/map/map-native-text.ts';
import type {CompiledMapGeneration} from '../../../forge/map/map-generation-compile.ts';
import type {MapPreflightResult} from '../review/map-analysis-task.ts';
import type {MapRundown} from '../../../forge/map/map-document.ts';
import {objectiveSummary as nativeObjectiveSummary, type NativeIssue} from '../../../forge/map/map-native-checks.ts';
import {
    listObjectiveContexts,
    objectiveReference,
    type ResolvedObjectiveContext,
    type ObjectiveContext
} from '../../../forge/map/map-native-objective-context.ts';
import {loadNativeSchema} from '../../../forge/map/native-schema.ts';
import {nativeRoomCatalog} from '../../../forge/map/map-catalog.ts';
import type {MapProject, NativeMapProject, NativeRoomTemplate} from '../../../forge/map/map-types.ts';
import {errorMessage, isRecord} from '../../../forge/json.ts';
import type {JsonValue} from '../../../forge/contracts.ts';
import type {ChainedObjectiveType} from '../../../forge/map/map-objective-zones.ts';
import {sameEdition} from '../state/edition.ts';

/** 原生关卡的读写外壳：`NativeEditorController` 装载原版数据、建出可编辑的原生视图、把改动写回工程。
 *  所有设置都在侧栏、属性面板和各自的弹窗里编辑，它们共用这一份视图和写入入口。 */

interface NativePreflight {
    problems: string[];
    checks: NativeIssue[];
    pending: boolean;
    generation?: CompiledMapGeneration;
}
type NativeObjectivePanelSummary =
    | {loaded: false}
    | {
          loaded: true;
          layer: number;
          name: string;
          caption: string;
          referenceValid: boolean;
          missing: string[];
          chainId?: string | null;
          type?: JsonValue | null;
      };
interface NativeEditorContext {
    data: NativeGameData;
    catalog: NativeGameCatalog;
    templates: NativeRoomTemplate[];
}

const clone = <T,>(value: T): T => structuredClone(value);
const hasNativeAuthoring = (project: MapProject | null): project is NativeMapProject => project?.native !== undefined;
const sameTarget = (entry: ResolvedObjectiveContext, target: ObjectiveContext) =>
    entry.context.layer === target.layer && (entry.context.chainId ?? '') === (target.chainId ?? '');

export class NativeEditorController implements MapNativeEditorApi {
    // ---- 订阅 ----
    private listeners = createListeners();
    private version = 0;
    subscribe = this.listeners.subscribe;
    getSnapshot = (): number => this.version;
    emit = (): void => {
        if (this.disposed) return;
        this.version++;
        this.listeners.emit();
    };

    // ---- 生命周期与状态 ----
    private disposed = false;
    catalog: NativeGameCatalog | null = null;
    private loadedData: NativeGameData | null = null;
    get data(): NativeGameData {
        if (!this.loadedData) throw Error(t('mapGameUi.gameDataNotReady'));
        return this.store.doc.itemData ?? this.loadedData;
    }
    templates: NativeRoomTemplate[] = [];
    loaded = false;
    currentView: NativeEditingDocument | null = null;
    viewProject: MapProject | null = null;
    private viewParts = -1;
    private rebuildQueued = false;
    private compileRevision = 0;
    /** 目标弹窗正在看的那一项；放置页、需求列表跟着它。 */
    objectiveTarget: ObjectiveContext = {layer: 0};
    private syncedSelection: string | null = null;
    /** 目标弹窗里换到另一项：只改弹窗自己的当前项，不动画布与检查器的选中。 */
    focusObjective(target: ObjectiveContext): void {
        this.objectiveTarget = {...target};
        this.emit();
    }
    repairs = false;
    private loading: Promise<void> | null = null;

    constructor(readonly store: MapState) {}

    // ---- 基础 ----
    private check(): void {
        if (this.disposed || this.store.closed) throw new DOMException('Editor disposed', 'AbortError');
    }
    fail(error: unknown): void {
        if (this.disposed || this.store.closed) return;
        this.store.report(error);
        this.emit();
    }
    run = (task: () => unknown): void => {
        try {
            Promise.resolve(task()).catch(error => this.fail(error));
        } catch (error) {
            this.fail(error);
        }
    };

    // ---- 工程写入 ----
    mutateProject(original: MapProject | null, edit: NativeEdit): boolean {
        try {
            // 上一笔之后的重建还排着：这一笔要在当前这一版上改，先把视图建好。
            const project = this.store.doc.project;
            if (this.loaded && original && sameEdition(project, original)) void settled(this.rebuildRules()); // 建不出来：下面按视图缺失报错
            const current = this.currentView;
            if (!original || !project || !sameEdition(project, original) || this.viewProject !== project || !current) {
                throw Error(t('mapGameUi.theProjectChangedOpenThisActionAgain'));
            }
            // 库写入直接改传入的工程，所以在副本上改，提交失败就整份丢弃。
            const next = clone(project),
                draft = clone(current);
            edit(draft, next);
            return this.replaceProject(submitNativeEdit(next, current, draft, this.data));
        } catch (error) {
            this.fail(error);
            return false;
        }
    }
    mutateAuthoring(original: NativeMapProject, edit: (draft: NativeMapProject) => void): boolean {
        if (!sameEdition(this.store.doc.project, original)) {
            this.fail(Error(t('mapGameUi.theProjectChangedOpenThisActionAgain')));
            return false;
        }
        return this.store.change(draft => {
            if (!hasNativeAuthoring(draft)) throw Error(t('mapGameUi.theProjectChangedOpenThisActionAgain'));
            edit(draft);
        });
    }
    /** 整份工程替换：与旧 change 的清空并写入语义相同。 */
    replaceProject(next: MapProject): boolean {
        return this.store.change(project => {
            for (const key of Object.keys(project)) Reflect.deleteProperty(project, key);
            Object.assign(project, next);
        });
    }
    /** 当前目标（侧栏选中的层与链上位置）；视图还没建好或目标数据缺失时为空。 */
    activeObjective(): ResolvedObjectiveContext | undefined {
        const view = this.currentView;
        if (!view || !this.loaded) return undefined;
        return listObjectiveContexts(view, this.data).find(entry => sameTarget(entry, this.objectiveTarget));
    }
    objectiveZoneNameFor = (index: number): string => this.zoneNameIn(this.activeObjective()?.layoutId, index);
    /** 某个目标所在布局里第 `index` 个区域的名字（Inspector 选中的目标不一定是侧栏当前那个）。 */
    zoneNameIn = (layoutId: number | undefined, index: number): string => {
        const project = this.store.doc.project,
            view = this.currentView;
        if (!project || !view || layoutId === undefined) return zoneAliasText(undefined);
        const zone = project.zones.find(candidate => {
            const binding = view.bindings.zones[candidate.id];
            return binding?.index === index && view.bindings.layouts[binding.layoutId]?.id === layoutId;
        });
        return zone ? zoneTitle(project, zone.id) : zoneAliasText(undefined);
    };

    // ---- 数据 ----
    private async loadOnce(): Promise<void> {
        this.check();
        if (this.loaded) return;
        const {catalog, data} = await loadNativeGameData(this.store.signal);
        this.check();
        this.catalog = catalog;
        this.loadedData = data;
        // 原生引用分类只由导入的 schema 回答（native-schema.ts）。它和控制台同步读取访问器，
        // 所以必须和数据一起在这里就绪。
        await loadNativeSchema();
        this.templates = (await nativeRoomCatalog.load(this.store.signal)).templates;
        this.check();
        this.loaded = true;
    }
    load = (): Promise<void> =>
        this.loaded
            ? Promise.resolve()
            : (this.loading ??= this.loadOnce().finally(() => {
                  this.loading = null;
              }));

    // ---- 规则视图 ----
    async rebuildRules(): Promise<void> {
        const original = this.store.doc.project;
        if (!original) throw Error(t('mapGameUi.openExpeditionFirst'));
        // 这一版工程（连同就地展开的房间部件）已经建过视图：不再建一遍。
        if (this.currentView && this.viewProject === original && this.viewParts === this.store.doc.partsRevision) return;
        const revision = ++this.compileRevision,
            parts = this.store.doc.partsRevision;
        this.currentView = null;
        this.viewProject = null;
        stopAudioPreview();
        try {
            // This synchronous projection owns its editable output and records the
            // complete source fingerprint. Copying every preview part first adds
            // no isolation; mutation transactions below still use private drafts.
            const game = createNativeEditingView(original, this.data);
            if (this.store.doc.project !== original || revision !== this.compileRevision) return;
            this.currentView = game;
            this.viewProject = original;
            this.viewParts = parts;
            this.repairs = false;
        } catch (error) {
            if (this.store.doc.project === original && revision === this.compileRevision) {
                this.repairs = true;
                this.emit();
            }
            throw error;
        }
    }
    /** 内容检查：同一个编辑视图只算一次（结论行与预检区共用）。原生几何的编辑视图就是导出数据，直接检查；
     *  画布拼的模块布局要先按导出同一条路编译出来才有完整的关卡，编译完再补上结果。 */
    private populationScope(project: MapProject) {
        const rundown = this.store.doc.rundown,
            id = this.store.doc.expeditionId;
        if (!rundown || !id || !rundown.expeditions.some(level => level.id === id)) throw Error(t('mapExport.projectMissing'));
        const active = rundown.expeditions.find(level => level.id === id)!;
        const selected = active.exportEnabled === false ? [active] : rundown.expeditions.filter(level => level.exportEnabled !== false);
        return {rundown: {...rundown, expeditions: selected.map(level => (level.id === id ? {...level, project} : level))}, levelId: id};
    }
    private preflightCache: {view: NativeEditingDocument | null; rundown: MapRundown | null; value: NativePreflight} | null = null;
    generationPreview = (): {bundle: CompiledMapGeneration | null; pending: boolean} => {
        if (this.viewProject !== this.store.doc.project) return {bundle: null, pending: true};
        const value = this.preflight();
        return {bundle: value.generation ?? null, pending: value.pending};
    };
    preflight(): NativePreflight {
        if (this.preflightCache?.view === this.currentView && this.preflightCache.rundown === this.store.doc.rundown) return this.preflightCache.value;
        const game = this.currentView;
        let value: NativePreflight = {problems: [], checks: [], pending: false};
        if (game && !game.editingModuleLayouts)
            value = {problems: validateNativeExpedition(game, this.data), checks: nativeContentIssues(game, this.data), pending: false};
        else if (game) {
            value = {problems: [], checks: [], pending: true};
            void this.compilePreflight(game);
        }
        this.preflightCache = {view: game, rundown: this.store.doc.rundown, value};
        return value;
    }
    /** The preflight compiles the level the way export does, which takes the page about a second: it runs in the map check
     *  worker. Each request names the document revision it was taken from; an answer for any other revision is dropped. */
    private preflightTask: AbortController | null = null;
    private async compilePreflight(view: NativeEditingDocument): Promise<void> {
        const project = this.store.doc.project,
            rundown = this.store.doc.rundown,
            revision = this.store.doc.revision;
        if (!project || this.currentView !== view || this.viewProject !== project) return;
        this.preflightTask?.abort();
        const task = new AbortController();
        this.preflightTask = task;
        let value: NativePreflight;
        try {
            const scope = this.populationScope(project),
                base = this.loadedData?.Item?.Blocks ?? [],
                items = this.data.Item?.Blocks.slice(base.length) ?? [];
            const client = mapCheckClientFor(this.store);
            const result = await client.request<MapPreflightResult | null>(
                {kind: 'preflight', rundown: scope.rundown, expeditionId: scope.levelId, items, language: getLanguage(), revision},
                AbortSignal.any([task.signal, this.store.signal])
            );
            if (!result) return;
            value = {...result, pending: false};
        } catch (error) {
            if (task.signal.aborted || this.store.closed || error instanceof StaleCheckResult) return;
            value = {problems: [errorMessage(error)], checks: [], pending: false};
        }
        if (
            this.preflightCache?.view !== view ||
            this.store.doc.revision !== revision ||
            this.store.doc.project !== project ||
            this.store.doc.rundown !== rundown ||
            this.disposed ||
            this.store.closed
        )
            return;
        this.preflightCache = {view, rundown, value};
        this.emit();
    }
    /** 视图建不出来时的修复入口：补引用、换目标或整关换成原版预设。 */
    openRepairs = (): void => {
        void openDialog<null>(this.store.signal, finish => <NativeRepairDialog controller={this} close={() => finish(null)} />, {
            size: 'md',
            className: 'map-object-dialog map-native-repair-dialog'
        });
    };
    loadAuthoring = async (): Promise<void> => {
        const original = this.store.doc.project;
        if (!original) throw Error(t('mapGameUi.openExpeditionFirst'));
        const revision = this.compileRevision;
        // 物品目标的候选与检查读 `data`，它带着自定义任务品的物品行：先读好物品目录，目标页不依赖别的面板先打开过。
        await Promise.all([this.load(), this.store.doc.loadItemCatalog()]);
        if (this.disposed || this.store.closed || !sameEdition(this.store.doc.project, original) || revision !== this.compileRevision) return;
        await this.rebuildRules();
    };
    /** 面板摘要与编辑器共用同一份授权视图与内容检查。 */
    objectiveSummary(): NativeObjectivePanelSummary {
        if (!this.loaded || !this.currentView || this.viewProject !== this.store.doc.project) return {loaded: false};
        try {
            return {
                loaded: true,
                ...nativeObjectiveSummary(
                    listObjectiveContexts(this.currentView, this.data),
                    this.objectiveTarget,
                    nativeContentIssues(this.currentView, this.data),
                    type => (typeof type === 'number' ? (objectiveNames()[type] ?? '') : '')
                )
            };
        } catch (error) {
            return {
                loaded: true,
                layer: this.objectiveTarget.layer,
                chainId: this.objectiveTarget.chainId ?? null,
                type: null,
                name: '',
                caption: '',
                referenceValid: false,
                missing: [errorMessage(error)]
            };
        }
    }
    context = async (): Promise<NativeEditorContext> => {
        await this.load();
        const catalog = this.catalog;
        if (!catalog) throw Error(t('mapGameUi.gameDataNotReady'));
        return {data: this.loadedData!, catalog, templates: this.templates};
    };
    refresh = (): void => {
        if (this.disposed || this.store.closed) return;
        const project = this.store.doc.project;
        const objectives = project ? planObjectives(project) : [];
        const selection = this.store.sel.selection;
        // 检查器里选中了一个目标时，目标弹窗从它开始看；之后弹窗自己换了项，不再被这次旧的选中拉回去。
        const selectedId = selection?.type === 'objective' ? selection.id : null;
        const selected = selectedId !== null && selectedId !== this.syncedSelection ? objectives.find(row => row.key === selectedId)?.context : undefined;
        this.syncedSelection = selectedId;
        const target: ObjectiveContext = selected ?? objectives.find(row => row.key === objectiveKey(this.objectiveTarget))?.context ?? {layer: 0};
        if (target.layer !== this.objectiveTarget.layer || (target.chainId ?? '') !== (this.objectiveTarget.chainId ?? '')) {
            this.objectiveTarget = target;
            this.emit();
        }
        // Rundown 没有当前关卡；退出时撤销旧视图和检查，不能拿上一关继续重建。
        if (!project) {
            ++this.compileRevision;
            this.currentView = null;
            this.viewProject = null;
            this.preflightCache = null;
            this.repairs = false;
            stopAudioPreview();
            this.emit();
            return;
        }
        // 画布同样读取此视图；手机关闭属性面板时也须完成首次加载。
        // 房间补全会原地改工程，所以其版本变化仍须重建。
        // 重建排在这一帧画完以后：编辑先出现在画面上；连着几笔只按最后一版建一次。期间读视图的地方看到的是「还在建」。
        if (this.rebuildQueued) return;
        this.rebuildQueued = true;
        afterPaint(() => {
            this.rebuildQueued = false;
            const project = this.store.doc.project;
            if (this.disposed || this.store.closed || !project) return;
            const before = this.currentView;
            const rebuilding = this.loaded && this.currentView ? this.rebuildRules() : this.loadAuthoring();
            // A selection change refreshes too; when the view was already built for this version nothing changed, and an emit
            // here would make every subscriber (the whole 3D scene among them) rebuild for nothing.
            void rebuilding
                .then(() => {
                    if (this.currentView !== before) this.emit();
                })
                .catch(error => {
                    if (this.store.doc.project === project) this.fail(error);
                });
        });
    };
    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        ++this.compileRevision;
        this.preflightTask?.abort();
        stopAudioPreview();
    }
}

function setAt(root: unknown, path: readonly (string | number)[], next: unknown): void {
    const key = path.at(-1);
    if (key === undefined) throw Error(t('mapGameUi.editTargetUnavailable'));
    const parent = nativeAt(root, path.slice(0, -1));
    if (typeof key === 'number') {
        if (!Array.isArray(parent)) throw Error(t('mapGameUi.editTargetUnavailable'));
        parent[key] = next;
    } else {
        if (!isRecord(parent)) throw Error(t('mapGameUi.editTargetUnavailable'));
        parent[key] = next;
    }
}
function arrayAt(root: unknown, path: NativePath): unknown[] {
    const value = nativeAt(root, path);
    if (!Array.isArray(value)) throw Error(t('mapGameUi.editTargetUnavailable'));
    return value;
}

// ---------------------------------------------------------------------------
// 目标选择、目标摆放与预检
// ---------------------------------------------------------------------------

/** 选中一个目标：Inspector 打开这个目标自己的设置（或它的“当……时”），左侧目标面板也换到同一个目标上。 */
export async function openObjective(store: MapState, context: ObjectiveContext, tab: 'settings' | 'when' = 'settings'): Promise<void> {
    if (!(await store.setSelection({type: 'objective', id: objectiveKey(context)}))) return;
    if (tab === 'when') store.openInspectorTab('when');
}
/** 没有指名哪个目标的入口（画布菜单里的目标事件）：打开左侧目标面板当前的那个。 */
export function openCurrentObjective(store: MapState, tab: 'settings' | 'when' = 'settings'): Promise<void> {
    return openObjective(store, store.doc.native instanceof NativeEditorController ? store.doc.native.objectiveTarget : {layer: 0}, tab);
}

export type NativeSidebarSection = 'objective-placement' | 'checks';
/** Sidebar forms share one authoring view and one mutation path. */
export function NativeSidebar({store, section, onLocate}: {store: MapState; section: NativeSidebarSection; onLocate?: () => void | Promise<boolean>}) {
    return <NativeAuthoring store={store}>{view => <NativeSidebarFields view={view} section={section} onLocate={onLocate} />}</NativeAuthoring>;
}

export interface NativeAuthoringView {
    controller: NativeEditorController;
    project: MapProject;
    game: NativeEditingDocument;
    data: NativeGameData;
    mutate: NativeMutate;
}
/** 远征的原生读写视图：作者数据加载好才渲染内容，加载失败给重试。侧栏表单、全局事件卡片与它们的弹窗共用这一处，
 *  所以弹窗里的改动和侧栏概览读的是同一份、同步刷新。 */
export function NativeAuthoring({store, children}: {store: MapState; children: (view: NativeAuthoringView) => ReactNode}) {
    return store.doc.project && store.doc.native instanceof NativeEditorController ? (
        <NativeAuthoringGate controller={store.doc.native} render={children} />
    ) : null;
}
function NativeAuthoringGate({controller, render}: {controller: NativeEditorController; render: (view: NativeAuthoringView) => ReactNode}) {
    useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
    const project = controller.store.doc.project;
    const [ready, setReady] = useState<MapProject | null>(null),
        [error, setError] = useState(''),
        [attempt, setAttempt] = useState(0);
    useEffect(() => {
        let active = true;
        setError('');
        if (!project) return;
        // These panels may copy a vanilla text into the work, so they also wait for the full text table.
        void Promise.all([controller.loadAuthoring(), loadGameText()])
            .then(() => {
                if (active) setReady(project);
            })
            .catch(value => {
                if (active) setError(errorMessage(value));
            });
        return () => {
            active = false;
        };
    }, [controller, project, attempt]);
    // 每次编辑都换一个 project，视图要异步重建一次。重建期间保留上一次的内容、只是不能操作（inert），
    // 不换成加载条：换掉就会卸载下面的编辑器，弹窗里的选中项和提示这类界面状态每改一次就丢一次。
    const last = useRef<ReactNode>(null);
    if (!project) return null;
    if (error)
        return (
            <div role="alert" className="grid gap-2 text-ui-sm text-danger-ink">
                <p>{error}</p>
                <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="secondary" onClick={() => setAttempt(value => value + 1)}>
                        {t('forge.retry')}
                    </Button>
                    {controller.repairs ? (
                        <Button size="sm" variant="secondary" onClick={controller.openRepairs}>
                            {t('mapGameUi.checkAuthoredReferences')}
                        </Button>
                    ) : null}
                </div>
            </div>
        );
    const game = controller.currentView;
    const current = controller.loaded && project && ready === project && game;
    if (current) last.current = render({controller, project, game, data: controller.data, mutate: edit => controller.mutateProject(project, edit)});
    else if (!last.current) return <Progress className="p-3" value={null} label={t('mapGameUi.loadingNativeExpeditionData')} />;
    return (
        <div className="contents" inert={!current} aria-busy={!current || undefined}>
            {last.current}
        </div>
    );
}
function NativeSidebarFields({
    view: {controller, project, game, data, mutate},
    section,
    onLocate
}: {
    view: NativeAuthoringView;
    section: NativeSidebarSection;
    onLocate?: () => void | Promise<boolean>;
}) {
    if (section === 'checks') return <Preflight controller={controller} onLocate={onLocate} />;
    const active = controller.activeObjective(),
        target = controller.objectiveTarget,
        type = nativeNumber(active?.objective?.Type);
    const setup = !!objectiveSetup(game, data, target),
        placement = type !== undefined && !!active?.objective && hasObjectivePlacement(type),
        draftScope = JSON.stringify([controller.store.doc.documentId, controller.store.doc.expeditionId, project.id]);
    // 选哪一层、哪个目标在「目标、层与维度」的层列表里；这一节跟着同一个选择。
    return (
        <div className="map-native-sidebar map-objective-sidebar">
            {setup ? (
                <ObjectiveSetup game={game} data={data} target={target} mutate={mutate} run={controller.run} zoneName={controller.objectiveZoneNameFor} />
            ) : null}
            {placement ? (
                <ObjectivePlacementEditor
                    type={type}
                    game={game}
                    data={data}
                    mutate={mutate}
                    run={controller.run}
                    target={target}
                    zoneName={controller.objectiveZoneNameFor}
                    draftScope={draftScope}
                />
            ) : null}
            {!setup && !placement ? <p className="map-help">{t('mapInspector.noObjectivePlacement')}</p> : null}
        </div>
    );
}

function Preflight({controller, onLocate}: {controller: NativeEditorController; onLocate?: () => void | Promise<boolean>}) {
    const game = controller.currentView,
        project = controller.store.doc.project,
        data = controller.data;
    const {problems, checks, pending} = controller.preflight();
    if (!game || !project) return null;
    if (pending)
        return (
            <>
                <h3>{t('mapGameUi.gameGenerationChecks')}</h3>
                <p>{t('mapGameUi.preflightChecking')}</p>
            </>
        );
    const mutate: NativeMutate = edit => controller.mutateProject(project, edit);
    const enableAllocation = (check: NativeIssue, field: 'ForceBigPickupsAllocation'): void => {
        const layoutId = check.layoutId,
            zoneIndex = check.zoneIndex;
        if (layoutId === undefined || zoneIndex === undefined) throw Error(t('mapGameUi.editTargetUnavailable'));
        mutate(draft =>
            editNativeBlock(draft, data, 'LevelLayout', layoutId, block => {
                const zone = nativeObjects(block.Zones).find(candidate => nativeNumber(candidate.LocalIndex) === zoneIndex);
                if (!zone) throw Error('Allocation target zone is missing');
                zone[field] = true;
            })
        );
    };
    return (
        <>
            <h3>{t('mapGameUi.gameGenerationChecks')}</h3>
            <p>
                {t('mapGameUi.preflightCounts', {
                    errors: t('mapGameUi.preflightErrors', {count: problems.length + checks.filter(check => check.severity === 'error').length}),
                    warnings: t('mapGameUi.preflightWarnings', {count: checks.filter(check => check.severity === 'warning').length})
                })}
            </p>
            {problems.map(problem => (
                <p key={problem}>{'✕ ' + problem}</p>
            ))}
            {checks.map((check, index: number) => (
                <div key={index}>
                    <p>{`${check.severity === 'error' ? '✕' : '△'} ${check.message}`}</p>
                    {check.layoutId !== undefined && check.zoneIndex !== undefined ? (
                        <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => {
                                const selection = nativeExportIssueSelection(project, game, {
                                    source: 'native',
                                    code: check.code,
                                    severity: check.severity,
                                    message: check.message,
                                    native: check
                                });
                                const object = progressionObjectForSelection(project, selection ?? null);
                                if (object) void locateProgression(controller.store, object, onLocate);
                            }}
                        >
                            {t('mapGameUi.showZoneTerminal')}
                        </Button>
                    ) : null}
                    {check.code === 'battery-allocation' ? (
                        <Button variant="secondary" size="sm" onClick={() => controller.run(() => enableAllocation(check, 'ForceBigPickupsAllocation'))}>
                            {t('mapGameUi.enableBigPickupAllocation')}
                        </Button>
                    ) : null}
                </div>
            ))}
        </>
    );
}

// ---------------------------------------------------------------------------
// 引用修复
// ---------------------------------------------------------------------------

/** 一行引用修复：只改弹窗草稿，保存时才一起写回工程。 */
function RepairRow({row, update}: {row: ReferenceRepairRow; update: (change: (project: MapProject) => void) => void}) {
    const [value, setValue] = useState<string>(() => row.candidates[0]?.id ?? '');
    return (
        <div className="map-native-repair">
            <ChoiceField
                searchable
                label={row.label}
                value={value}
                choices={row.candidates.map(candidate => [candidate.id, candidate.name])}
                onCommit={setValue}
            />
            <Button
                variant="secondary"
                size="sm"
                disabled={!row.candidates.length}
                onClick={() =>
                    update(project => {
                        if (!value) return;
                        setAt(project, row.path, row.replaceToken ? {$ref: row.replaceToken, id: value} : value);
                    })
                }
            >
                {t('mapGameUi.useSelectedTarget')}
            </Button>
            {row.eventIndex >= 0 ? (
                <Button
                    variant="destructive"
                    size="sm"
                    onClick={() =>
                        update(project => {
                            const itemIndex = row.path[row.eventIndex];
                            if (typeof itemIndex !== 'number') throw Error(t('mapGameUi.editTargetUnavailable'));
                            arrayAt(project, row.path.slice(0, row.eventIndex)).splice(itemIndex, 1);
                        })
                    }
                >
                    {t('mapGameUi.deleteThisEvent')}
                </Button>
            ) : null}
        </div>
    );
}

/** 修复弹窗：目标与引用都先改草稿；取消丢弃，保存一次写回。 */
function NativeRepairDialog({controller, close}: {controller: NativeEditorController; close: () => void}) {
    useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
    const drafts = controller.store.doc.drafts;
    const [original] = useState(() => controller.store.doc.project),
        [project, setProject] = useState(() => (original ? clone(original) : null)),
        [error, setError] = useState('');
    const head = (title: string) => (
        <DialogHeader className="map-dialog-head flex-row items-start justify-between gap-3 pr-0">
            <DialogTitle>{title}</DialogTitle>
            <IconButton label={t('mapGameUi.close')} icon={<X />} onClick={close} />
        </DialogHeader>
    );
    if (!project?.native)
        return (
            <>
                {head(t('mapGameUi.checkAuthoredReferences'))}
                <p className="map-dialog-body map-help">{t('mapGameUi.theEditingViewCouldNotBeCreatedFixTheErrorsBelow')}</p>
                <DialogFooter>
                    <Button variant="secondary" onClick={close}>
                        {t('map.cancel')}
                    </Button>
                </DialogFooter>
            </>
        );
    let target = controller.objectiveTarget;
    try {
        objectiveReference(project.native.levelFields, target);
    } catch {
        target = {layer: 0};
    }
    const mainReference = objectiveReference(project.native.levelFields, target)?.DataBlockId;
    const objectiveId = isRecord(mainReference) && mainReference.$ref === 'block' && typeof mainReference.id === 'string' ? mainReference.id : null;
    const missingObjective = !objectiveId || !project.native.blocks.some(block => block.id === objectiveId && block.type === 'WardenObjective');
    const rows = referenceRepairRows(project);
    const update = (change: (project: MapProject) => void) => {
        try {
            const next = clone(project);
            change(next);
            setProject(next);
            setError('');
        } catch (failure) {
            setError(errorMessage(failure));
        }
    };
    const save = () => {
        if (drafts && !drafts.commitAll().ok) return;
        if (!original || !sameEdition(controller.store.doc.project, original)) {
            setError(t('mapGameUi.theProjectChangedReopenThisView'));
            return;
        }
        if (missingObjective || rows.length) {
            setError(t('mapInspector.nativeRepairIncomplete'));
            return;
        }
        if (controller.replaceProject(project)) {
            controller.objectiveTarget = target;
            close();
        }
    };
    return (
        <MapDraftContext.Provider value={drafts}>
            {head(missingObjective ? t('mapGameUi.repairExpeditionObjective') : t('mapGameUi.checkAuthoredReferences'))}
            <div className="map-dialog-body grid gap-3">
                <p className="map-help">
                    {controller.repairs ? t('mapGameUi.theEditingViewCouldNotBeCreatedFixTheErrorsBelow') : t('mapInspector.nativeRepairDone')}
                </p>
                {mapControlsVisible('map-native-editor.visible.1', {missingObjective}) ? (
                    <MapField
                        control="map-native-editor.objectiveType"
                        value=""
                        onCommit={value => update(next => createObjective(next, target, Number(value) as ChainedObjectiveType))}
                    />
                ) : null}
                {rows.length ? (
                    <section className="grid gap-2">
                        <h3>{t('mapGameUi.repairMissingReferences')}</h3>
                        {rows.map(row => (
                            <RepairRow key={row.path.join('/') + row.kind} row={row} update={update} />
                        ))}
                    </section>
                ) : null}
            </div>
            {error ? (
                <p className="map-dialog-error" role="alert">
                    {error}
                </p>
            ) : null}
            <DialogFooter className="map-dialog-footer">
                <Button variant="secondary" onClick={close}>
                    {t('map.cancel')}
                </Button>
                <Button disabled={missingObjective || rows.length > 0} onClick={save}>
                    {t('mapInspector.nativeRepairSave')}
                </Button>
            </DialogFooter>
        </MapDraftContext.Provider>
    );
}
