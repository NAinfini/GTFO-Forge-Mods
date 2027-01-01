import {workOriginOf} from '../../../forge/published-project-identity.ts';
import {preloadDataResources} from '../../../forge/lib/data-resource.ts';
import {mapEditorPanelDataResources} from '../../../forge/lib/data-resource-paths.ts';
import {doorwayLabel} from '../canvas/map-doorway-chooser.tsx';
import {attachCandidateProfile, roomExitStates} from '../../../forge/map/map-room-layout.ts';
import {useRef, useSyncExternalStore} from 'react';
import type {Draft} from 'immer';
import {documentDrafts} from '../../../shared/editor/document-drafts.ts';
import {impactCodes, impactText, uniqueImpact} from '../../../forge/map/map-object-delete.ts';
import {mergeRoomArchives, portableRoomArchive, trustedRoomSnapshot, type RoomSourceContext} from '../../../forge/room/room-library-sources.ts';
import type {RoomPlacement} from '../../../forge/map/map-placement.ts';
import type {LevelWaveFacts, LevelWaveFactsReader} from '../../logic/level-wave-facts.ts';
import {roomCatalog, roomIdentity, roomWorkId, type RoomLibraryArchive} from '../../../forge/room/room-library-model.ts';
import {nativeMapRoom, openMapRoomLibrary, instantiateRoom, resolveMapRoomDefinitions} from '../../../forge/map/map-room-library.ts';
import {workCaptures} from '../../../forge/storage/work-captures.ts';
import {persistMapProject, persistRundownDocument, roomPartsLoaded} from '../../../forge/map/map-room-references.ts';
import {dimensionProject, dimensionZones} from '../../../forge/map/map-dimensions.ts';
import {followJourneyFlash} from '../../../forge/map/map-dimension-countdown.ts';
import {serializeRundown, toRundownDocument, toPersistedRundown, validateRundown, captureTemplate} from '../../../forge/map/map-rundown.ts';
import type {MapViewTransform} from '../../../shared/render/map-view.ts';
import type {MapSystemObject, MapSystemObjectKind} from '../../../forge/map/map-system-objects.ts';
import type {LevelObjectSpec} from '../../../forge/map/map-level-objects.ts';
import {itemRuleOfRow, mapEnemyRules} from '../../../forge/map/map-spawn-rules.ts';
import {enemyRuleName} from '../inspector/map-enemy-rule-panel.tsx';
import type {JsonValue} from '../../../forge/contracts.ts';
import {notify, dismiss as dismissNotification, showUndoToast} from '../../../shared/ui/toast.tsx';
import {clearPendingLevelMove, notePendingLevelMove, pendingLevelMoves} from './pending-level-move.ts';
import {createMapProject, validateProject} from '../../../forge/map/map-project.ts';
import {formatIssue, saveRefusal} from '../../../forge/map/map-issues.ts';
import {zoneForDoor, bulkheadDoorZone, zoneDepth, zoneOrder} from '../../../forge/map/map-zone-tree.ts';
import {placementRoomFacts} from '../../../forge/map/map-validation-placement.ts';
import {t, getLanguage, languageTag, localized, localizedOr} from '../../../shared/i18n/i18n.ts';
import {mapControlText, mapFields} from '../../../forge/map/map-fields.ts';
import type {CommandError, CommandHost, CommandResult, CommandStep} from '../../../forge/lib/page-commands.ts';
import type {CustomEntryTemplate, MapCommandDraft, MapCommandEnv, MapCommandTarget} from '../../../forge/map/commands/map-command-context.ts';
import {backupErrorText, restoreBackupWithPrompts} from '../../../shared/editor/backup-restore.ts';
import {openDocumentStore, documentStatus, documentKeyId, type DocumentEntry} from '../../../shared/storage/document-store.ts';
import {confirm, confirmWith, type ConfirmOptions, type ConfirmState} from '../../../shared/ui/alert-dialog.tsx';
import {loadNativeRoom} from '../../../shared/api/native-room-detail.ts';
import {doorwayOpenings, roomExits, roomExpansionCandidate} from '../../../forge/room/room-door-match.ts';
import type {RoomWorldPlacement, RoomDrag, MapRoomTile} from '../../../forge/map/map-room-layout.ts';
import type {ObjectiveContext} from '../../../forge/map/map-native-objective-context.ts';
import type {ChainedObjectiveType} from '../../../forge/map/map-objective-zones.ts';
import type {ChangeableDoorKind, KeptZoneSetting} from '../../../forge/map/map-door-kind.ts';
import {zoneNamedTitle, zoneTitle} from '../../../forge/map/map-zone-alias.ts';
import {communityProject} from '../../../shared/storage/project-library.ts';
import {mapLocationUrl, type RundownPage} from '../../../forge/page-routes.ts';
import {type MapRundown} from '../../../forge/map/map-document.ts';
import type {MapProject, MapRoom, MapRoomConnection, MapRoomLink, MapZone, NativeRoomTemplate} from '../../../forge/map/map-types.ts';
import {alignedDoorwayPairs, roomLinkId, setRoomLink, type RoomLinkCandidate, type RoomLinkChoice} from '../../../forge/map/map-room-links.ts';
import {lowModelCatalog, nativeRoomCatalog, type NativeRoomCatalogTemplate} from '../../../forge/map/map-catalog.ts';
import {type NativeGameData} from '../../../forge/map/map-native-types.ts';
import type {GraphDocument} from '../../../forge/graph-document.ts';
import type {LevelVariableChoice} from '../../../forge/map/map-variables.ts';
import {mechanismCatalog} from '../mechanism-catalog.ts';
type BehaviorVariables = Readonly<Record<string, LevelVariableChoice>> | 'join';
import {deepCopyForgeJson, errorMessage, freezeForgeJson} from '../../../forge/json.ts';
import {deleteWork} from '../../../shared/ui/recycle-bin.tsx';
import {discardSetAsideDraft, type EditorDocumentSource, type SaveState} from '../../../shared/editor/document.ts';
import type {MapObjectDrag} from '../map-object-drag.ts';
import {closeSummaryDialogs} from '../map-summary-dialog.ts';
import {zoneBoundaryDoor, type AttachVerdict, type NativeRoomChoice, type RoomPickerTemplate, type RoomRole} from '../canvas/map-room-picker-model.ts';
import {MapDocumentSlice, type MapCatalogModel} from './map-document.ts';
import {
    MapSelectionSlice,
    decodeSelection,
    encodeSelection,
    sameSelection,
    type InspectorPageId,
    type MapScope,
    type MapSelection,
    type MapSelectionType
} from './map-selection.ts';
import {MapViewSlice, rememberLayout, type MapLayout, type MapGoalTab, type MapLevelRow, type MapLibraryPanel, type MapZoneSection} from './map-view.ts';
import {evictOnFailure} from '../../../forge/storage/transaction-settle.ts';
import {workStorage} from '../../../shared/host-ports.ts';
import {sameEdition} from './edition.ts';

/** 地图页的 state：文档（`doc`）、选中（`sel`）、视图（`view`）三片，加上改它们的命令。面板只经这里读写，
 *  彼此之间不 import：一个面板要让另一块显示什么，就改 state（例如 `openZoneSection` 改视图片，放置面板读它）。
 *
 *  作品的改动只有一条路：`change`（这一关）与 `editRundown`（整份 Rundown）在副本上改好、校验，交给共享外壳的
 *  撤销历史（`attachShell`）；外壳把新样子经编辑器定义的读写交回来（`adopt`），这里才换作品、存盘。撤销与重做
 *  走的也是 `adopt`。外壳没挂着时（作品库画面）直接 `adopt`。 */

export type {MapCatalogModel, MapNativeEditorApi} from './map-document.ts';
export type {MapSelection, MapSelectionType, MapScope} from './map-selection.ts';
export type {MapLayout, MapGoalTab, MapLevelRow, MapLibraryPanel, MapZoneSection} from './map-view.ts';
type TextParams = Record<string, unknown>;
interface MapChangeOptions {
    select?: MapSelection;
    frame?: boolean;
    roomLibrary?: RoomLibraryArchive;
}
/** `select` 可以按命令结果算（例如新建对象的 id）；`report:false` 时失败不弹提示，结果交回调用方。 */
interface CommandOptions {
    select?: MapSelection | ((value: unknown) => MapSelection | undefined);
    onTarget?(target: MapCommandTarget): void;
    report?: boolean;
    frame?: boolean;
    /** The undo group of an assistant turn: every batch of the turn is one undo step. */
    group?: string;
}
interface MapRoomPreparation {
    source: MapProject;
    closure: RoomLibraryArchive;
}

/** 共享外壳交给地图的那一小段：把新样子记进撤销历史、撤回一笔、切左栏页、把一块带到眼前。 */
export interface MapShellBridge {
    edit(next: MapRundown, group?: string): void;
    undo(): void;
    redo(): void;
    /** 外壳当前的选中键（画布与「房间与区域」树共用的多选）。 */
    selectionKeys(): readonly string[];
    showLibrary(panel: MapLibraryPanel): void;
    showPage(page: 'settings' | 'appearance' | 'triggers'): void;
    reveal(area: 'viewport' | 'inspector' | 'check'): void;
    /** 在行为覆盖层里打开一份行为（目标见 `behaviorOverlayTarget`）。 */
    openBehavior(target: string): void;
}

export interface MapStateHost {
    navigate(href: string, replace?: boolean): Promise<unknown>;
    location(): {href: string; pathname: string; search: string};
}

// 作品的每一笔改动都在共享的 immer 草稿（`documentDrafts`）上做：三个入口（`change`、`editRundown`、命令批次）都在这个模块。
// 外壳提交时整份冻结并登记为不可变；不经外壳时由 `adopt` 冻结各关卡，身份缓存靠它命中。
const uid = (prefix: string): string => prefix + '-' + crypto.randomUUID();
const tr = (key: string, params?: TextParams) => t('map.' + key, params as never);
/** 并区时没并进去的一项设置，用检查器里的名字写出来；数或字带上门后区域原来的值。 */
function keptZoneSettingText({field, dropped}: KeptZoneSetting): string {
    const native = (path: string) => mapFields().find(row => row.block === 'LevelLayout' && row.path === 'Zones.' + path);
    const named =
        field === 'doorBuild.weakLock'
            ? mapControlText('map-door-build.doorBuild.weakLock')
            : field === 'globalLight'
              ? tr('zoneSettingGlobalLight')
              : (() => {
                    const row = native(field === 'light' ? 'LightSettings' : field);
                    return row ? localized({zh: row.nameZh, en: row.nameEn}) : field;
                })();
    return typeof dropped === 'number' || typeof dropped === 'string' ? tr('zoneMergedKeptValue', {name: named, value: String(dropped)}) : named;
}
/** 删房间的撤销提示：有波次的刷怪点随房间一起失效时，补一句它们已改回区域默认刷怪位置。 */
const abortError = () => new DOMException('The map page was left', 'AbortError');
const isMapCatalogModel = (model: {familyId?: unknown}): model is MapCatalogModel => typeof model.familyId === 'string' && model.familyId.length > 0;
/** 删除时这些选中能直接删掉；区域、门、钥匙、终端各有自己的去处，不归 Delete 键管。 */
const DELETABLE_SELECTIONS: readonly MapSelectionType[] = [
    'room',
    'model',
    'enemy',
    'enemy-budget',
    'fixed-item',
    'dimension-landing',
    'trigger-zone',
    'interaction-point',
    'system-object'
];

/** 按字段订阅：`select` 取出组件读的那几个字段，逐项 `Object.is` 都没变就不重渲。 */
export function useMapStore<T extends readonly unknown[]>(store: MapState, select: (store: MapState) => T): T {
    const last = useRef<T | null>(null);
    const read = (): T => {
        const next = select(store),
            previous = last.current;
        if (previous && previous.length === next.length && previous.every((value, index) => Object.is(value, next[index]))) return previous;
        last.current = next;
        return next;
    };
    return useSyncExternalStore(store.subscribe, read, read);
}
/** 左侧面板与右侧检查器读的状态：作品与选中、目录、房间部件展开。悬停、保存状态与视口令牌不在里面。 */
export const authoringFields = (store: MapState) =>
    [
        store.doc.project,
        store.doc.rundown,
        store.doc.revision,
        store.doc.partsRevision,
        store.sel.selection,
        store.sel.zoneId,
        store.sel.roomId,
        store.sel.scope,
        store.doc.catalog,
        store.doc.nativeTemplates,
        store.doc.itemCatalog,
        store.doc.documentId,
        store.doc.expeditionId,
        store.doc.native
    ] as const;

export class MapState {
    readonly doc: MapDocumentSlice;
    readonly sel = new MapSelectionSlice();
    readonly view = new MapViewSlice();

    // ---- 订阅：三片任何一片变了都通知 ----
    subscribe = (listener: () => void): (() => void) => {
        const off = [this.doc.subscribe(listener), this.sel.subscribe(listener), this.view.subscribe(listener)];
        return () => {
            for (const stop of off) stop();
        };
    };
    /** 一次操作动了几片时统一通知一次（每片的版本号都加一）。 */
    emit = (): void => {
        if (this.closed) return;
        this.doc.emit();
        this.sel.emit();
        this.view.emit();
    };

    // ---- 生命周期 ----
    private lifetime = new AbortController();
    get signal(): AbortSignal {
        return this.lifetime.signal;
    }
    get closed(): boolean {
        return this.lifetime.signal.aborted;
    }
    private check() {
        if (this.closed) throw abortError();
    }
    private storeCleanups: (() => void)[] = [];
    private shell: MapShellBridge | null = null;
    private handledShare: string | null = null;
    private objectTransfer: {value: MapObjectDrag; zoneId: string; roomId: string; copy: boolean; data: NativeGameData; revision: number} | null = null;
    private selectionRequest = 0;
    private levelRowRequest = 0;
    private draftDecision: Promise<boolean> | null = null;
    private openRequest: {key: string; promise: Promise<MapRundown>} | null = null;
    private editorGeneration = 0;
    private editor: typeof import('./map-editor-dependencies.ts') | null = null;
    private editorReady: Promise<void> | undefined;
    /** The editor's code and the data only its panels and commands read arrive together, before the editor renders. */
    prepareEditor = (): Promise<void> =>
        (this.editorReady ??= Promise.all([import('./map-editor-dependencies.ts'), preloadDataResources(mapEditorPanelDataResources)]).then(([module]) => {
            this.check();
            this.editor = module;
        }));
    private get editorCommands() {
        if (!this.editor) throw Error('Map editor dependencies are not ready');
        return this.editor;
    }
    /** 这件作品各关的波次表在它的后台检查线程里读：与检查同一个线程，关卡和房间档案已经送过去，页面线程不编原生规则。 */
    private readonly readLevelWaves: LevelWaveFactsReader = request =>
        this.editorCommands.mapCheckClientFor(this).request<LevelWaveFacts>({kind: 'wave-facts', ...request}, this.signal);
    lastError: {key: string; params: TextParams} | null = null;

    constructor(private readonly host: MapStateHost) {
        this.doc = new MapDocumentSlice(
            this.signal,
            rundown => {
                if (!this.closed && this.doc.rundown === rundown)
                    this.editorCommands.registerLevelResourceScopes(rundown, this, this.doc.authoringRundown, this.readLevelWaves);
            },
            error => {
                this.message('savingError', {detail: errorMessage(saveRefusal(error))});
                this.emit();
            }
        );
        this.doc.drafts.subscribe(this.doc.emit);
    }
    dispose() {
        if (this.closed) return;
        // 页面卸下前，排着的最后一笔照常交给文档库（它记恢复草稿并接着落盘）。
        try {
            this.doc.writeQueued();
        } catch (error) {
            console.error(error);
        }
        this.editor?.releaseLevelResourceScopes(this);
        this.doc.authoringRundown = null;
        ++this.editorGeneration;
        this.openRequest = null;
        this.lifetime.abort();
        dismissNotification('map-room-sources');
        for (const cleanup of this.storeCleanups.splice(0))
            try {
                cleanup();
            } catch (error) {
                console.error(error);
            }
    }

    // ---- 共享外壳 ----
    /** 编辑器外壳挂上时把撤销历史、左栏与「带到眼前」交进来；卸下时收回。 */
    attachShell(bridge: MapShellBridge): () => void {
        this.shell = bridge;
        return () => {
            if (this.shell === bridge) this.shell = null;
        };
    }
    /** 编辑器外壳挂着（编辑才进撤销历史）。 */
    get editing(): boolean {
        return !!this.shell && !!this.doc.authoringRundown;
    }
    /** 撤销或重做一步（与外壳的按钮同一份历史）。 */
    historyStep = (direction: 'undo' | 'redo'): boolean => {
        if (!this.shell) return false;
        this.shell[direction]();
        return true;
    };
    /** 把右栏带到眼前（窄屏拉出属性抽屉）。 */
    inspect = (): void => this.shell?.reveal('inspector');
    /** 把画布带到眼前（收起浮出的左栏与抽屉）。 */
    revealViewport = (): void => this.shell?.reveal('viewport');
    /** 打开「检查」面板。 */
    openCheck = (): void => this.shell?.reveal('check');
    /** 外壳（编辑、撤销、重做）交回的作品：换上它、刷新派生、存盘。 */
    adopt = (next: MapRundown): void => {
        if (this.closed) return;
        this.view.roomTool?.cancel();
        this.doc.authoringRundown = next;
        this.doc.rundown = next;
        this.doc.bindRoomArchive();
        const rundown = this.doc.rundown!;
        // Committed levels are read-only snapshots (every edit goes through an immer draft). Freezing walks only the
        // branches this edit replaced; untouched levels keep their identity, so validation and the other identity
        // caches skip them.
        for (const {project} of rundown.expeditions) freezeForgeJson(project);
        // 外壳和导出读作品本身（next），编辑器读换上已收房间档案的那一份（房间档案对象不同、关卡对象相同）：两份登记成同一处。
        this.editorCommands.registerLevelResourceScopes(rundown, this, next, this.readLevelWaves);
        this.doc.project = this.doc.expeditionId ? (rundown.expeditions.find(entry => entry.id === this.doc.expeditionId)?.project ?? null) : null;
        if (!this.doc.project) this.doc.expeditionId = null;
        this.doc.revision++;
        this.clearError();
        if (this.doc.project) {
            this.repairSelection();
            this.afterRender();
        }
        this.save();
        this.emit();
    };

    // ---- 派生 ----
    get dimensionId(): string | null {
        const project = this.doc.project,
            only = this.sel.dimensionOnly;
        if (only && project?.native?.dimensions.some(row => row.id === only)) return only;
        return project?.native?.layouts.find(layout => layout.id === project.zones.find(zone => zone.id === this.sel.zoneId)?.layoutId)?.dimensionId ?? null;
    }
    visibleZones = () => (this.doc.project ? dimensionZones(this.doc.project, this.dimensionId) : []);
    currentRoom = (): MapRoom | undefined =>
        this.doc.project?.rooms.find(room => room.id === this.sel.roomId) ??
        this.doc.project?.rooms.find(room => this.visibleZones().some(zone => zone.id === room.zoneId));
    /** 平面图按作用域过滤房间；3D 视口用自己的 `viewPlacements` 按同一组作用域取格位。 */
    scopedProject = (): MapProject | null => {
        const project = this.doc.project ? dimensionProject(this.doc.project, this.dimensionId) : null;
        if (this.sel.scope !== 'zone' || !project) return project;
        return {...project, rooms: project.rooms.filter(room => room.zoneId === this.sel.zoneId)};
    };
    /** 3D 视口与 2D 蓝图读取同一份已解析布局：作者格位优先，缺失格位由游戏生成规则临时推导，只用于预览，不写回工程。 */
    viewPlacements = (source: MapProject): Map<string, RoomWorldPlacement> => {
        const resolved = source === this.doc.project ? (this.doc.grid() ?? source) : this.editorCommands.withResolvedPlacements(source, this.doc.roomProfile);
        const all = this.editorCommands.roomWorldPlacements(
            dimensionProject(resolved, this.dimensionId).rooms,
            this.editorCommands.nativeRoomCenters(this.doc.nativeTemplates)
        );
        if (this.sel.scope === 'map') return all;
        const keep = new Set(
            this.sel.scope === 'room' && this.sel.roomId ? [this.sel.roomId] : source.rooms.filter(room => room.zoneId === this.sel.zoneId).map(room => room.id)
        );
        return new Map([...all].filter(([id]) => keep.has(id)));
    };
    /** 选中对象对应的具名对象：门、终端、触发区、区域、定点物品、传送箱。房间不是功能目标。 */
    featureSpec = (): LevelObjectSpec | null => this.selectionSpec(this.sel.selection);
    /** 任一个选中对应的具名对象（多选时逐项问）。 */
    selectionSpec = (selection: MapSelection | null): LevelObjectSpec | null => {
        const project = this.doc.project;
        if (!project) return null;
        if (selection?.type === 'door') {
            const door = project.doors.find(row => row.id === selection.id);
            return door
                ? {category: 'door', target: door.id, name: door.name}
                : bulkheadDoorZone(project, selection.id)
                  ? {category: 'door', target: selection.id, name: t('mapInspector.bulkhead.name')}
                  : null;
        }
        if (selection?.type === 'terminal') {
            const zone = project.zones.find(row => row.id === selection.roomId);
            return zone ? this.terminalObject(zone, Number(selection.id)) : null;
        }
        if (selection?.type === 'trigger-zone') {
            const zone = (project.triggerZones ?? []).find(row => row.id === selection.id);
            return zone ? {category: 'trigger_zone', target: zone.id, name: zone.name} : null;
        }
        if (selection?.type === 'interaction-point') {
            const point = (project.interactionPoints ?? []).find(row => row.id === selection.id);
            return point ? {category: 'interaction_point', target: point.id, name: point.name} : null;
        }
        if (selection?.type === 'model') {
            const model = (project.placedModels ?? []).find(row => row.id === selection.id);
            return model ? {category: 'model', target: model.id, name: model.name} : null;
        }
        if (selection?.type === 'zone') {
            const zone = project.zones.find(row => row.id === selection.id);
            return zone ? {category: 'zone', target: zone.id, name: zoneTitle(project, zone.id)} : null;
        }
        if (selection?.type === 'fixed-item') return this.fixedItemSpec(selection.id);
        if (selection?.type === 'enemy') {
            const enemy = project.rooms.flatMap(row => row.enemySpawns).find(row => row.id === selection.id);
            return enemy ? {category: 'enemy', target: enemy.id, name: this.editor ? this.editor.enemyTitle(this, enemy) : enemy.id} : null;
        }
        if (selection?.type === 'random-item') {
            const rule = selection.zoneId ? itemRuleOfRow(project, selection.zoneId, selection.id) : null;
            return rule
                ? {
                      category: 'item-rule',
                      target: rule.id,
                      name: this.editorCommands.fixedItemName(this.doc.itemCatalog?.find(row => row.itemId === rule.itemId) ?? {itemId: rule.itemId})
                  }
                : null;
        }
        if (selection?.type === 'model-rule') {
            const rule = (project.placedModelRules ?? []).find(row => row.id === selection.id);
            return rule ? {category: 'model-rule', target: rule.id, name: rule.name} : null;
        }
        if (selection?.type === 'enemy-rule') {
            const rule = mapEnemyRules(project).find(row => row.id === selection.id);
            return rule ? {category: 'enemy-rule', target: rule.id, name: enemyRuleName(rule)} : null;
        }
        if (selection?.type === 'system-object') return this.systemObjectSpec(selection.id);
        return null;
    };
    /** 传送箱和哨戒炮以各自的实例地址挂行为，其他系统对象没有可监听的实例事件。 */
    systemObjectSpec = (objectId: string): LevelObjectSpec | null => {
        const object = this.doc.project?.systemObjects?.find(row => row.id === objectId);
        return object && (object.kind === 'shuttlebox' || object.kind === 'sentry') ? {category: object.kind, target: object.id, name: object.name} : null;
    };
    /** 一件定点物品作为行为宿主：拾取它时做什么。任务收集物归目标流程，控制器不是拾取物，都不当宿主。 */
    fixedItemSpec = (itemId: string): LevelObjectSpec | null => {
        const item = this.doc.project?.rooms.flatMap(room => room.fixedItems ?? []).find(row => row.id === itemId);
        if (item?.kind === 'terminal')
            return {category: 'terminal', target: item.role.placementId, name: this.editorCommands.fixedItemTitle(this, this.doc.project!, item)};
        if (item?.kind === 'generator') return {category: 'generator', target: item.id, name: t('mapInspector.placedGeneratorHostName')};
        if (
            !item ||
            this.editorCommands.isFixedTaskObject(item) ||
            item.kind === 'container' ||
            item.kind === 'bulkhead-controller' ||
            (item.kind === 'item' && this.editorCommands.fixedCollectionItemIds.includes(item.itemId))
        )
            return null;
        const entry = item.kind === 'item' ? this.doc.itemCatalog?.find(row => row.itemId === item.itemId) : undefined;
        const name =
            item.kind === 'item' && item.reference
                ? this.editorCommands.fixedItemTitle(this, this.doc.project!, item)
                : item.kind === 'door-key'
                  ? tr('fixedDoorKeyLabel', {door: this.doc.project?.doors.find(row => row.id === item.doorId)?.name ?? item.doorId})
                  : this.editorCommands.fixedItemName(entry ?? {itemId: item.kind === 'item' ? item.itemId : 0});
        return {category: 'item', target: item.id, name};
    };
    levelSpec = (): LevelObjectSpec | null => (this.doc.project ? {category: 'level', target: 'level', name: this.doc.project.name} : null);
    /** 本关的全体玩家：和关卡一样只有一份，目标就是 `player`。 */
    playerSpec = (): LevelObjectSpec | null => (this.doc.project ? {category: 'player', target: 'player', name: tr('behaviorHostPlayersName')} : null);
    terminalObject = (zone: MapZone, index: number): LevelObjectSpec | null =>
        this.editorCommands.nativeObjects(zone.nativeFields.TerminalPlacements)[index]?.authorId
            ? {
                  category: 'terminal',
                  target: this.editorCommands.terminalObjectTarget(this.doc.project!, zone.id, index),
                  name: tr('terminalLabel', {n: index + 1})
              }
            : null;
    selectedTerminal = (): LevelObjectSpec | null => {
        const zone = this.doc.project?.zones.find(row => row.id === this.sel.selection?.roomId);
        return zone && this.sel.selection?.id !== undefined ? this.terminalObject(zone, Number(this.sel.selection.id)) : null;
    };
    private activeRooms(target: MapRoom | undefined = this.currentRoom()): MapRoom[] {
        const project = this.doc.project;
        if (!project) return [];
        return this.sel.selection?.type === 'zone' ? project.rooms.filter(room => room.zoneId === this.sel.zoneId) : target ? [target] : [];
    }
    private selectionRooms(value: MapSelection | null): MapRoom[] {
        const project = this.doc.project;
        if (!project || !value) return [];
        if (value.type === 'zone') return project.rooms.filter(room => room.zoneId === value.id);
        const room =
            value.type === 'room'
                ? project.rooms.find(row => row.id === value.id)
                : (project.rooms.find(row => row.id === value.roomId) ??
                  (value.type === 'door' ? project.rooms.find(row => row.zoneId === zoneForDoor(project, value.id)) : undefined));
        return room ? [room] : [];
    }
    /** 右栏抬头（共享外壳）：这个选中是什么、叫什么；作品里已经没有它时是 null。 */
    describeSelection = (project: MapProject, value: MapSelection): {type: string; name: string; facts: string[]} | null => {
        const zoneName = (id: string | null | undefined) => (id && project.zones.some(zone => zone.id === id) ? zoneTitle(project, id) : null);
        const kind = value.type === 'connector' ? t('mapRoomViewer.boundaryDoor') : t('map.selection' + value.type);
        const facts = (zoneId: string | null | undefined) => {
            const name = zoneName(zoneId);
            return name ? [name] : [];
        };
        const familyName = (family: string) => localizedOr(this.editorCommands.enemyFamilyNames()[family]) ?? family;
        switch (value.type) {
            case 'zone':
                return project.zones.some(zone => zone.id === value.id) ? {type: kind, name: zoneTitle(project, value.id), facts: []} : null;
            case 'room': {
                const room = project.rooms.find(row => row.id === value.id);
                return room ? {type: kind, name: this.editorCommands.roomTitle(project, room, this.doc.nativeTemplates), facts: facts(room.zoneId)} : null;
            }
            case 'connector': {
                // 门洞按它连着的门叫：无门通道 / 普通门 / 安全门……；没接房间的叫空门洞。名字是「房间 · 朝向」。
                const room = project.rooms.find(row => row.id === value.roomId);
                if (!room || !this.doc.roomProfile(room).doors.some(row => row.id === value.id)) return null;
                const child =
                    room.connection?.doorwayId === value.id
                        ? room
                        : project.rooms.find(row => row.connection?.fromRoomId === room.id && row.connection.fromDoorwayId === value.id);
                const edgeKind = child?.connection?.kind,
                    parent = child ? (project.rooms.find(row => row.id === child.connection?.fromRoomId) ?? room) : room;
                const grid = this.doc.grid(),
                    gridRoom = grid?.rooms.find(row => row.id === parent.id);
                const side =
                    grid && gridRoom
                        ? roomExitStates(grid, gridRoom, this.doc.roomProfile).exits.find(
                              row => row.exit.doorway.id === (child?.connection?.fromDoorwayId ?? value.id)
                          )?.exit.side
                        : undefined;
                return {
                    type: edgeKind ? t('mapCanvas.plan.kind.' + (edgeKind === 'none' ? 'passage' : edgeKind)) : t('mapCanvas.plan.legend.open'),
                    name: [
                        this.editorCommands.roomTitle(project, child ?? room, this.doc.nativeTemplates),
                        child?.connection
                            ? doorwayLabel(this.doc.roomProfile(child), child.connection.doorwayId)
                            : doorwayLabel(this.doc.roomProfile(room), value.id),
                        side ? t('mapCanvas.exitSide.' + side) : ''
                    ]
                        .filter(Boolean)
                        .join(' · '),
                    facts: facts(room.zoneId)
                };
            }
            case 'door': {
                const door = project.doors.find(row => row.id === value.id),
                    bulkhead = door ? null : bulkheadDoorZone(project, value.id);
                if (bulkhead) return {type: kind, name: t('mapInspector.bulkhead.name'), facts: facts(bulkhead)};
                return door ? {type: kind, name: door.name, facts: facts(zoneForDoor(project, door.id))} : null;
            }
            case 'enemy': {
                const room = project.rooms.find(row => row.enemySpawns.some(enemy => enemy.id === value.id));
                return room
                    ? {
                          type: kind,
                          name: this.editorCommands.enemyTitle(this, room.enemySpawns.find(enemy => enemy.id === value.id)!),
                          facts: [t('mapShell.fixedPlacement'), ...facts(room.zoneId)]
                      }
                    : null;
            }
            case 'dimension-landing': {
                const room = project.rooms.find(row => row.dimensionLandings?.some(point => point.id === value.id)),
                    point = room?.dimensionLandings?.find(row => row.id === value.id);
                return room && point
                    ? {type: kind, name: this.editorCommands.landingTitle(point), facts: [t('mapShell.fixedPlacement'), ...facts(room.zoneId)]}
                    : null;
            }
            case 'extraction-point': {
                const point = this.editorCommands.extractionPoint(project),
                    room = point ? project.rooms.find(row => row.id === point.roomId) : undefined;
                return point && room ? {type: kind, name: t('mapExtraction.pointName'), facts: facts(room.zoneId)} : null;
            }
            case 'entry-landing': {
                const room = project.entryLanding ? project.rooms.find(row => row.id === project.entryLanding!.roomId) : undefined;
                return room ? {type: kind, name: t('mapExtraction.landingTitle'), facts: facts(room.zoneId)} : null;
            }
            case 'enemy-budget': {
                const zone = project.zones.find(row => row.enemies.some(enemy => enemy.id === value.id));
                return zone
                    ? {
                          type: kind,
                          name: familyName(zone.enemies.find(enemy => enemy.id === value.id)!.enemyId),
                          facts: [t('mapShell.randomPlacement'), zoneTitle(project, zone.id)]
                      }
                    : null;
            }
            case 'model-rule': {
                const rule = (project.placedModelRules ?? []).find(row => row.id === value.id);
                return rule ? {type: kind, name: rule.name, facts: rule.zoneIds.flatMap(facts)} : null;
            }
            case 'enemy-rule': {
                const rule = mapEnemyRules(project).find(row => row.id === value.id);
                return rule ? {type: kind, name: enemyRuleName(rule), facts: facts(rule.zoneId)} : null;
            }
            case 'fixed-item': {
                const room = project.rooms.find(row => (row.fixedItems ?? []).some(item => item.id === value.id)),
                    item = room?.fixedItems?.find(row => row.id === value.id);
                return room && item
                    ? {
                          type: kind,
                          name:
                              item.kind === 'container'
                                  ? this.editorCommands.fixedItemTitle(this, project, item)
                                  : (this.fixedItemSpec(value.id)?.name ?? kind),
                          facts: [t('mapShell.fixedPlacement'), ...facts(room.zoneId)]
                      }
                    : null;
            }
            case 'trigger-zone': {
                const zone = (project.triggerZones ?? []).find(row => row.id === value.id);
                return zone ? {type: kind, name: zone.name, facts: facts(project.rooms.find(room => room.id === zone.roomId)?.zoneId)} : null;
            }
            case 'interaction-point': {
                const point = (project.interactionPoints ?? []).find(row => row.id === value.id);
                return point ? {type: kind, name: point.name, facts: facts(project.rooms.find(room => room.id === point.roomId)?.zoneId)} : null;
            }
            case 'model': {
                const model = (project.placedModels ?? []).find(row => row.id === value.id);
                return model
                    ? {
                          type: model.sign ? t('mapMedia.textSign') : model.image ? t('mapPlacedModel.imageBoard') : kind,
                          name: model.name,
                          facts: facts(project.rooms.find(room => room.id === model.roomId)?.zoneId)
                      }
                    : null;
            }
            case 'system-object': {
                const object = (project.systemObjects ?? []).find(row => row.id === value.id);
                return object
                    ? {type: kind, name: object.name, facts: facts(object.zoneId ?? project.rooms.find(room => room.id === object.roomId)?.zoneId)}
                    : null;
            }
            case 'objective': {
                // 与左栏任务列表同一种说法：「主要目标层 · 第 n 项」，任务类型放在下面一行。
                const rows = this.editorCommands.planObjectives(project),
                    row = rows.find(entry => entry.key === value.id);
                if (!row) return null;
                const layer = t(
                    (['mapOutline.objectiveLayerMain', 'mapOutline.objectiveLayerSecondary', 'mapOutline.objectiveLayerOverload'] as const)[row.context.layer]
                );
                const n = rows.filter(entry => entry.context.layer === row.context.layer).indexOf(row) + 1,
                    typeKey = this.editorCommands.objectiveTypeLabelKey(row.type);
                return {type: kind, name: t('mapNativeObjectiveUi.taskPlace', {layer, n}), facts: typeKey ? [t(typeKey)] : []};
            }
            case 'wave-point':
                return project.waves?.find(wave => wave.id === value.id)?.spawn.kind === 'point'
                    ? {type: kind, name: kind, facts: facts(project.rooms.find(room => room.id === value.roomId)?.zoneId)}
                    : null;
            case 'scan-point':
                return this.editorCommands.scanDisplayPoints(project).some(row => this.editorCommands.scanRoutePointId(row.key) === value.id)
                    ? {type: kind, name: kind, facts: facts(project.rooms.find(room => room.id === value.roomId)?.zoneId)}
                    : null;
            case 'key': {
                const key = project.pickups.find(row => row.id === value.id);
                return key ? {type: kind, name: key.name, facts: key.candidateZoneIds.flatMap(facts)} : null;
            }
            case 'terminal': {
                const zone = project.zones.find(row => row.id === value.roomId);
                return zone && this.editorCommands.nativeObjects(zone.nativeFields.TerminalPlacements)[Number(value.id)]
                    ? {type: kind, name: tr('terminalLabel', {n: Number(value.id) + 1}), facts: [zoneTitle(project, zone.id)]}
                    : null;
            }
            // 左栏清单的一行（波次、开局增援……）：标题由那个面板在选中前交过来。
            case 'level-row': {
                const native = this.editorCommands.selectedNativeShuttlebox(project, value);
                if (native) return {type: t('mapShell.systemObjects.kinds.shuttlebox'), name: native.name, facts: facts(native.zoneId)};
                const heading = this.editorCommands.levelRowHeading();
                return {type: heading?.context ?? kind, name: heading?.title ?? '', facts: []};
            }
            default:
                return {type: kind, name: kind, facts: facts(value.zoneId ?? project.rooms.find(room => room.id === value.roomId)?.zoneId)};
        }
    };

    // ---- 提示 ----
    message = (key: string, params: TextParams = {}): void => {
        if (this.closed) return;
        this.lastError = {key, params};
        notify(tr(key, params), {id: 'map-error'});
    };
    /** 新建之后的下一步：说清建在了哪里、接下来做什么；有一键入口时附带按钮。 */
    guide = (key: string, params: TextParams = {}, next?: {label: string; run: () => void}): void => {
        if (this.closed) return;
        notify(t('mapShell.guide.' + key, params as never), {
            type: 'info',
            id: 'map-guide',
            title: t('mapShell.guide.title'),
            action: next && {label: next.label, onClick: next.run}
        });
    };
    report = (error: unknown): void => this.message('unsupported', {detail: errorMessage(error)});
    /** 面板里的一笔编辑：抛错时工程没有改动，原因走地图的错误提示。 */
    runEdit = (task: () => unknown): void => {
        try {
            task();
        } catch (error) {
            this.message('refused', {detail: errorMessage(error)});
        }
    };
    clearError = (): void => {
        this.lastError = null;
        dismissNotification('map-error');
    };

    // ---- 房间部件 ----
    async loadRoomParts(rooms: MapRoom[]): Promise<boolean> {
        const loaded = await this.doc.loadRoomParts(rooms);
        if (loaded) {
            this.reportMissingAssets();
            this.doc.native?.refresh();
        }
        return loaded;
    }
    /** 渲染兜底：还没展开的当前房间先画元数据版本，展开完成后重绘。 */
    ensureActiveParts = (): void => {
        if (!this.doc.roomResolver) return;
        const pending = this.activeRooms().filter(room => !roomPartsLoaded(room));
        if (!pending.length) return;
        void this.loadRoomParts(pending).then(
            loaded => {
                if (loaded) this.emit();
            },
            error => this.message('loadError', {detail: errorMessage(error)})
        );
    };
    reportMissingAssets = (): void => {
        const project = this.doc.project;
        if (!project) return;
        const ids = [
            ...new Set([
                ...project.rooms.flatMap(room => [...(room.items ?? []).map(item => item.assetId), ...room.enemySpawns.map(enemy => enemy.enemyId)]),
                ...project.zones.flatMap(zone => zone.enemies.map(enemy => enemy.enemyId))
            ])
        ].filter(id => !this.doc.catalog.some(model => model.familyId === id));
        if (ids.length) this.message('unknownAsset', {ids: ids.join(', ')});
    };

    // ---- 编辑 ----
    private assertProject(candidate: MapProject): MapProject {
        const result = validateProject(candidate, 'check', {incremental: true});
        if (!result.valid) throw Error(result.errors.map(issue => formatIssue(issue, getLanguage())).join('; '));
        return candidate;
    }
    /** 一次这一关的编辑：在副本上改、校验、落盘校验，通过才交给撤销历史。副本里没变的子树换回旧对象，
     *  新工程与历史里的旧工程共用它们；Rundown 换出新根，只有这一关的条目指向新工程。 */
    private queued: {updates: ((project: MapProject) => void)[]; steps: CommandStep[]} | null = null;
    /** `run` 里的几条改动（`change`）和几条命令（`command`）合成一次提交（一次撤销）；`select` 是做完后选中的对象。 */
    batch = (run: () => void, select?: MapSelection): boolean => {
        const queued = {updates: [] as ((project: MapProject) => void)[], steps: [] as CommandStep[]};
        this.queued = queued;
        try {
            run();
        } finally {
            this.queued = null;
        }
        const work = queued.updates.length
            ? this.produceWork(project => {
                  for (const update of queued.updates) update(project);
              })
            : null;
        if (queued.updates.length && !work) return false;
        const edits = work ? this.editorCommands.workEdits(work.before, work.after) : [],
            steps = [...(edits.length ? [{command: 'rundown.edit', args: {edits}} satisfies CommandStep] : []), ...queued.steps];
        if (!steps.length) return false;
        this.moveIntent++;
        return this.commandDone(this.editorCommands.mapCommands.batchSync(this.commandHost(), steps), select ? {select} : {}, this.doc.expeditionId).ok;
    };
    /** 这一关的当前工程交给 `update` 改一份副本：算出改前和改后的整份 Rundown，失败报提示。 */
    private produceWork(update: (project: MapProject) => void, roomLibrary?: MapChangeOptions['roomLibrary']): {before: MapRundown; after: MapRundown} | null {
        const current = this.doc.project,
            rundown = this.doc.rundown,
            expeditionId = this.doc.expeditionId;
        if (this.closed || !current || !rundown) return null;
        try {
            // 更新回调偶尔返回选中对象，Immer 会把它当作整份工程的替代值。
            const project = documentDrafts.produce(current, draft => {
                update(draft);
            });
            return {
                before: rundown,
                after: {
                    ...rundown,
                    ...(roomLibrary ? {roomLibrary: this.doc.adoptRoomArchive(roomLibrary)} : {}),
                    expeditions: rundown.expeditions.map(entry => (entry.id === expeditionId ? {...entry, project} : entry))
                }
            };
        } catch (error) {
            this.message('refused', {detail: errorMessage(error)});
            this.emit();
            return null;
        }
    }
    change = (update: (project: MapProject) => void, {select, frame = false, roomLibrary}: MapChangeOptions = {}): boolean => {
        if (this.queued) {
            this.queued.updates.push(update);
            return true;
        }
        const work = this.produceWork(update, roomLibrary);
        return work ? this.editWork(work.before, work.after, {...(select ? {select} : {}), frame}) : false;
    };
    /** A panel's write: the difference between the work and the panel's changed copy, run as `rundown.edit` (one command, one undo step). */
    private editWork(before: MapRundown, after: MapRundown, options: CommandOptions): boolean {
        const edits = this.editorCommands.workEdits(before, after);
        if (edits.length) return this.command('rundown.edit', {edits}, options);
        this.commandDone({ok: true, value: [], warnings: []}, options, this.doc.expeditionId);
        return true;
    }
    editRoom = (id: string, update: (room: MapRoom) => void): boolean => this.change(project => update(project.rooms.find(room => room.id === id)!));
    /** 拖房间：按下时算好能吸附的门洞（编辑依赖没就绪或房间不能拖时为 null）；松手提交一次，可撤销。 */
    startRoomDrag = (roomId: string): RoomDrag | null => {
        const project = this.doc.grid() ?? this.doc.project;
        return project && this.editor ? this.editor.startRoomDrag(project, roomId, this.doc.roomProfile) : null;
    };
    moveRoom = (drag: RoomDrag, target: {tile: MapRoomTile; connection?: MapRoomConnection | null}): boolean =>
        this.change(project => this.editorCommands.moveRoom(project, drag, target));
    setRoomAltitude = (id: string, value: number): boolean => this.command('room.setAltitude', {room: id, altitude: value});
    /** 整区升降：区里每间房按自己地形的一档一起加减，每间都走同一条单间升降。 */
    shiftZoneAltitude = (zoneId: string, steps: number): boolean => this.command('zone.shiftAltitude', {zone: zoneId, steps});
    /** 这间房进来的那条连接：钉死一个连接样式，或传 null 交回游戏随机。 */
    setConnectionStyle = (roomId: string, prefab: string | null): boolean =>
        this.command('room.setConnectionStyle', {room: roomId, ...(prefab === null ? {} : {prefab})});
    /** 整份 Rundown 的一次编辑（关卡顺序、名字、装备、玩家……）。 */
    editRundown = (update: (rundown: MapRundown) => void): boolean => {
        const previous = this.doc.rundown;
        if (!previous || this.closed) return false;
        let next: MapRundown;
        try {
            next = documentDrafts.produce(previous, draft => {
                update(draft);
            });
        } catch (error) {
            this.message('refused', {detail: errorMessage(error)});
            return false;
        }
        return this.editWork(previous, next, {});
    };

    // ---- 语义命令 ----
    // 地图工坊的编辑命令只在注册表（forge/map/commands）里定义一次：界面按钮经 `command`，面板交回的改动经 `change` / `editRundown` 算成
    // `rundown.edit`，聊天与页面脚本（全站 `window.forge`）经 `commandBatch`，都在 Rundown 的副本上执行，一批一次提交、一步撤销。
    private gameDataLoad: Promise<NativeGameData> | null = null;
    commandEnv = (): MapCommandEnv => ({
        templates: this.doc.nativeTemplates,
        defaultEntry: this.doc.defaultEntryId,
        profileOf: this.doc.roomProfile,
        roomSources: () => this.doc.roomSources(),
        customEntry: this.customEntry,
        enemyWork: async id => (await import('../../enemy-editor/enemy-map-library.ts')).enemyWorkVariant(id, this.signal),
        gameData: () =>
            this.doc.native
                ? this.newZoneDefaults()
                : (this.gameDataLoad ??= import('./native-game-load.ts')
                      .then(module => module.loadNativeGameData(this.signal))
                      .then(
                          row => row.data,
                          error => {
                              this.gameDataLoad = null;
                              throw error;
                          }
                      )),
        enemyFamilies: this.doc.catalog.filter(model => model.group === 'enemies').map(model => model.familyId),
        mechanisms: mechanismCatalog,
        audioClip: async id => (await import('../../../shared/storage/audio-library.ts')).getAudioClip(id),
        sentryGear: async () => {
            const [{loadSentryGear}, {lockSentryTool}, {equipmentReferenceKey}] = await Promise.all([
                import('../inspector/map-system-objects.tsx'),
                import('../../../forge/map/map-sentry-equipment.ts'),
                import('../../../forge/rundown-equipment-reference.ts')
            ]);
            const gear = await loadSentryGear();
            return {
                vanilla: gear.gear,
                mine: await Promise.all(
                    gear.tools.map(async ({item}) => ({
                        key: equipmentReferenceKey(item.reference),
                        name: item.name,
                        lock: await lockSentryTool(item, gear.catalog)
                    }))
                )
            };
        },
        hostedBehavior: async (request, name) => (await import('../../logic/logic-host.ts')).hostedDocument(request, crypto.randomUUID(), name),
        equipmentWorks: async () => {
            const [
                {loadRundownEquipmentCatalog, loadWorkshopEquipment},
                {equipmentReferenceKey},
                {isConsumableProject, equipmentProjectSchema},
                {isSentryTool}
            ] = await Promise.all([
                import('../../../shared/storage/rundown-equipment.ts'),
                import('../../../forge/rundown-equipment-reference.ts'),
                import('../../../forge/equipment/workshop-data.ts'),
                import('../../../forge/map/map-sentry-equipment.ts')
            ]);
            const catalog = await loadRundownEquipmentCatalog(this.signal),
                items = await loadWorkshopEquipment(catalog);
            return items.map(item => {
                const parsed = equipmentProjectSchema.safeParse(item.state);
                return {
                    key: equipmentReferenceKey(item.reference),
                    kind:
                        parsed.success && isConsumableProject(parsed.data)
                            ? ('consumable' as const)
                            : isSentryTool(item.state, catalog)
                              ? ('sentry' as const)
                              : ('gear' as const),
                    item
                };
            });
        },
        modelChoices: async () => (await import('./map-model-sources.ts')).mapModelChoices(this.signal),
        modelSource: async id => (await import('./map-model-sources.ts')).mapModelSource(id, this.signal),
        roomGround: async roomId => {
            const room = this.doc.rundown?.expeditions.flatMap(entry => entry.project.rooms).find(row => row.id === roomId);
            if (room) await (await import('../place/map-ground-picker.tsx')).roomPlacementGround(this, room);
        }
    });
    private commandHost(group?: string, onTarget?: CommandOptions['onTarget']): CommandHost<MapCommandDraft, MapCommandEnv> {
        let start: MapRundown | null = null;
        const level = this.doc.expeditionId;
        let target: MapCommandTarget | undefined;
        return {
            env: this.commandEnv,
            begin: () => {
                if (this.closed || !this.doc.rundown || !this.editor) return {error: {code: 'NO_DOCUMENT', message: tr('projectMissing')}};
                start = this.doc.rundown;
                const draft: MapCommandDraft = {rundown: documentDrafts.createDraft(start), level};
                if (onTarget)
                    draft.focus = (id, value) => {
                        target = (id ?? draft.level) === level ? value : undefined;
                    };
                return {draft};
            },
            // The only write of the map editor: the draft of a command batch, into the editor history (the shell hands it back through `adopt`).
            commit: draft => {
                if (onTarget && level !== this.doc.expeditionId) return {code: 'STALE', message: tr('changedProject')};
                const settled = this.settleCommandDraft(start, draft);
                if ('code' in settled) return settled;
                if (settled.next) {
                    if (this.shell) this.shell.edit(settled.next, group);
                    else this.adopt(settled.next);
                    if (target) onTarget?.(target);
                }
                return null;
            }
        };
    }
    /** 一批命令改好的草稿：每一关改过的才校验、落盘校验，整份 Rundown 一次交给撤销历史。执行期间作品换过就不提交。 */
    private settleCommandDraft(start: MapRundown | null, draft: MapCommandDraft): CommandError | {next: MapRundown | null} {
        if (this.closed || !this.doc.rundown) return {code: 'NO_DOCUMENT', message: tr('projectMissing')};
        if (!start || !sameEdition(this.doc.rundown, start)) return {code: 'STALE', message: tr('changedProject')};
        const previous = start;
        const edited: MapRundown = documentDrafts.finishDraft(draft.rundown as Draft<MapRundown>);
        if (edited === previous) return {next: null};
        // The levels the commands touched settle in a second short draft, so the untouched branches stay shared.
        const touched = edited.expeditions.map(entry => !previous.expeditions.some(row => row.project === entry.project));
        let next: MapRundown;
        try {
            next = documentDrafts.produce(edited, rundown => {
                rundown.expeditions.forEach((entry, index) => {
                    if (!touched[index]) return;
                    // 限时旅程的倒计时跟着闪入秒数走：任何一条命令改了闪入秒数或删了旅程，同一次提交里同步。
                    const before = previous.expeditions.find(row => row.id === entry.id)?.project;
                    if (before) followJourneyFlash(before, entry.project);
                    this.editorCommands.settleLevelEdit(entry.project);
                });
            });
            if (next.roomLibrary && next.roomLibrary !== previous.roomLibrary) freezeForgeJson(next.roomLibrary);
            for (const [index, entry] of next.expeditions.entries()) {
                if (!touched[index]) continue;
                freezeForgeJson(entry.project);
                const result = validateProject(entry.project, 'check', {incremental: true});
                if (!result.valid)
                    return {
                        code: 'INVALID',
                        message: result.errors.map(issue => formatIssue(issue, getLanguage())).join('; '),
                        path: 'levels/' + entry.id + (result.errors[0]?.path ? '/' + result.errors[0].path : '')
                    };
                persistMapProject(entry.project, next.roomLibrary);
            }
            // 只要求它能写成文件；写出的文字由保存那一步产出，这里不再序列化一遍。只改了关卡内容时，上面逐关的校验与落盘校验已经够了，
            // 不再把整份 Rundown 转一遍（与面板编辑原来的成本相同）；关卡以外的字段、关卡列表或房间清单变了才转。
            if (rundownShellChanged(previous, next)) toRundownDocument(next, {incremental: true});
        } catch (error) {
            return {code: 'INVALID', message: errorMessage(error)};
        }
        return {next};
    }
    commandHelp = () => this.editorCommands.mapCommands.help();
    /** 提交之后：失败报一条提示（界面调用时）；成功按最后一条的结果选中。 */
    private commandDone(result: CommandResult<unknown[]>, options: CommandOptions, level: string | null): CommandResult<unknown[]> {
        if (!result.ok) {
            // 只有提交时文档校验不过（INVALID）才是作品数据无效；其余是这一步被拒（指令位占满、对象不在了……），原话说明原因。
            if (options.report !== false && !this.closed) this.message(result.error.code === 'INVALID' ? 'invalid' : 'refused', {detail: result.error.message});
            this.emit();
            return result;
        }
        const next = typeof options.select === 'function' ? options.select(result.value.at(-1) ?? null) : options.select;
        // 执行期间作者切到了别的关：选中状态属于发起命令的那一关，不套到新的当前关上。
        if (this.doc.project) {
            if (next && this.doc.expeditionId === level) this.applySelection(next);
            this.repairSelection();
            if (options.frame) this.view.frameView();
        }
        this.emit();
        return result;
    }
    private moveIntent = 0;
    /** 异步读落点的最后意图：开始时登记，提交前用返回的函数核对；之后任何命令（包括手填）都让它作废，完成顺序不再决定结果。 */
    beginMoveIntent = (): (() => boolean) => {
        const id = ++this.moveIntent;
        return () => id === this.moveIntent && !this.closed;
    };
    /** 一条不读异步资源的命令：立即执行、提交（界面按钮）。 */
    command = (id: string, args: Record<string, unknown> = {}, options: CommandOptions = {}): boolean => {
        if (this.queued) {
            this.queued.steps.push({command: id, args});
            return true;
        }
        this.moveIntent++;
        return this.commandDone(
            this.editorCommands.mapCommands.batchSync(this.commandHost(), [{command: id, args} satisfies CommandStep]),
            options,
            this.doc.expeditionId
        ).ok;
    };
    /** 一批命令（会读房间模板或原版数据的也行）：同一份草稿、一次提交、一步撤销。 */
    commandBatch = async (steps: unknown, options: CommandOptions = {}): Promise<CommandResult<unknown[]>> => {
        const {documentId, expeditionId: level} = this.doc;
        await this.prepareEditor();
        if (options.onTarget && (documentId !== this.doc.documentId || level !== this.doc.expeditionId))
            return {ok: false, error: {code: 'STALE', message: tr('changedProject')}};
        const host = this.commandHost(options.group, options.onTarget);
        return this.commandDone(await this.editorCommands.mapCommands.batch(host, steps), options, level);
    };
    /** 渲染以后要做的事：刷新原生编辑器、补展开当前房间。 */
    private afterRender() {
        this.doc.native?.refresh();
        this.ensureActiveParts();
    }
    repairSelection = (): void => {
        const project = this.doc.project,
            sel = this.sel;
        if (!project) return;
        if (!project.zones.some(zone => zone.id === sel.zoneId)) sel.zoneId = project.zones[0]?.id ?? null;
        if (!project.rooms.some(room => room.id === sel.roomId)) sel.roomId = project.rooms.find(room => room.zoneId === sel.zoneId)?.id ?? null;
        const selection = sel.selection;
        if (selection?.type === 'enemy' && !project.rooms.some(room => room.enemySpawns.some(enemy => enemy.id === selection.id))) sel.selection = null;
        if (selection?.type === 'enemy-budget' && !project.zones.some(zone => zone.enemies.some(enemy => enemy.id === selection.id))) sel.selection = null;
        if (selection?.type === 'fixed-item' && !project.rooms.some(room => (room.fixedItems ?? []).some(item => item.id === selection.id)))
            sel.selection = null;
        if (selection?.type === 'dimension-landing' && !project.rooms.some(room => room.dimensionLandings?.some(point => point.id === selection.id)))
            sel.selection = null;
        if (selection?.type === 'extraction-point' && this.editorCommands.extractionPoint(project) === null) sel.selection = null;
        if (selection?.type === 'entry-landing' && !project.entryLanding) sel.selection = null;
        if (selection?.type === 'zone' && !project.zones.some(zone => zone.id === selection.id)) sel.selection = null;
        if (selection?.type === 'door' && !project.doors.some(door => door.id === selection.id) && !bulkheadDoorZone(project, selection.id))
            sel.selection = null;
        if (selection?.type === 'trigger-zone' && !(project.triggerZones ?? []).some(zone => zone.id === selection.id)) sel.selection = null;
        if (selection?.type === 'interaction-point' && !(project.interactionPoints ?? []).some(point => point.id === selection.id)) sel.selection = null;
        if (selection?.type === 'model' && !(project.placedModels ?? []).some(model => model.id === selection.id)) sel.selection = null;
        if (selection?.type === 'system-object' && !(project.systemObjects ?? []).some(object => object.id === selection.id)) sel.selection = null;
        if (this.editorCommands.isNativeShuttleboxSelection(selection) && !this.editorCommands.selectedNativeShuttlebox(project, selection))
            this.applySelection(selection);
        if (selection?.type === 'wave-point' && project.waves?.find(wave => wave.id === selection.id)?.spawn.kind !== 'point') sel.selection = null;
        if (selection?.type === 'objective' && !this.editorCommands.planObjectives(project).some(row => row.key === selection.id)) sel.selection = null;
        if (
            selection?.type === 'scan-point' &&
            !this.editorCommands.scanDisplayPoints(project).some(row => this.editorCommands.scanRoutePointId(row.key) === selection.id)
        ) {
            const doorId = this.editorCommands.scanRouteDoorId(project, this.editorCommands.parseScanRoutePointId(selection.id)?.puzzle ?? '');
            sel.selection = doorId ? {id: doorId, type: 'door'} : null;
        }
        // 带房间或区域身份的几种选中：对象所在的房间或区域没了就一起放下，不留在一个找不到的 id 上。
        if (
            selection &&
            sel.selection &&
            ((selection.type === 'connector' && !project.rooms.some(room => room.id === selection.roomId)) ||
                (selection.type === 'terminal' && !project.zones.some(zone => zone.id === selection.roomId)) ||
                (selection.type === 'key' && !project.pickups.some(row => row.id === selection.id)) ||
                (selection.type === 'power' && !project.doors.some(row => row.id === selection.id)) ||
                ((selection.type === 'random-item' || selection.type === 'model-rule' || selection.type === 'enemy-rule') &&
                    !!selection.zoneId &&
                    !project.zones.some(zone => zone.id === selection.zoneId)))
        )
            sel.selection = null;
        if ((selection && !sel.selection) || (sel.selection?.type === 'room' && !project.rooms.some(room => room.id === sel.selection!.id)))
            sel.selection = sel.roomId ? {id: sel.roomId, type: 'room', roomId: sel.roomId} : sel.zoneId ? {id: sel.zoneId, type: 'zone'} : null;
    };

    // ---- 选中 ----
    /** 字段草稿非法时不许离开当前对象：先问一遍是放弃还是回去改。 */
    prepareContextChange = (): Promise<boolean> => {
        if (this.draftDecision) return this.draftDecision;
        if (this.doc.drafts.commitAll().ok) return Promise.resolve(true);
        const generation = this.editorGeneration,
            documentId = this.doc.documentId,
            expeditionId = this.doc.expeditionId;
        this.draftDecision = confirm({
            title: t('mapShell.unappliedTitle'),
            message: t('mapShell.unappliedBody'),
            confirmLabel: t('mapShell.discardAndContinue'),
            cancelLabel: t('mapShell.keepEditing'),
            danger: true
        })
            .then(discard => {
                if (
                    !discard ||
                    this.closed ||
                    generation !== this.editorGeneration ||
                    documentId !== this.doc.documentId ||
                    expeditionId !== this.doc.expeditionId
                )
                    return false;
                this.doc.drafts.discardAll();
                return !this.doc.drafts.dirty();
            })
            .finally(() => {
                this.draftDecision = null;
            });
        return this.draftDecision;
    };
    /** 同步地换上一个选中，并让区域与房间跟上它（撤销恢复、编辑后的选中都走这里）。 */
    private applySelection(value: MapSelection | null): void {
        const project = this.doc.project,
            sel = this.sel;
        if (project && value?.type === 'model') {
            const points = (project.interactionPoints ?? []).filter(point => point.appearance?.placedModelId === value!.id);
            if (points.length === 1) value = {type: 'interaction-point', id: points[0].id, roomId: points[0].roomId};
        }
        if (project && this.editorCommands.isNativeShuttleboxSelection(value) && !this.editorCommands.selectedNativeShuttlebox(project, value)) {
            const zone = project.zones.find(row => row.id === value?.zoneId);
            value = zone ? {type: 'zone', id: zone.id} : null;
        }
        if (!sameSelection(sel.selection, value)) {
            sel.relationKey = null;
            sel.inspectorTab = null;
        }
        sel.selection = value;
        if (value) sel.dimensionOnly = null;
        if (!value || !project) return;
        // 选中区域时留住作者此刻在这个区域里的房间：从房间的「关联」页打开区域分区再添加（触发区、定点物品），东西落在那间房里，而不是区域的第一间（常是出生房间）。
        if (value.type === 'zone') {
            sel.zoneId = value.id;
            sel.roomId =
                project.rooms.find(room => room.id === sel.roomId && room.zoneId === value.id)?.id ??
                project.rooms.find(room => room.zoneId === value.id)?.id ??
                null;
        }
        if (value.type === 'enemy-budget') {
            const zone = project.zones.find(row => row.enemies.some(enemy => enemy.id === value.id));
            if (zone) {
                sel.zoneId = zone.id;
                sel.roomId = project.rooms.find(room => room.zoneId === zone.id)?.id ?? null;
            }
        }
        if (value.type === 'terminal') {
            // 终端的区域放在 `roomId`：可能是一片没有房间的原生区域，所以不退回上一个房间。
            const zone = project.zones.find(row => row.id === value.roomId);
            if (zone) {
                sel.zoneId = zone.id;
                sel.roomId = project.rooms.find(room => room.zoneId === zone.id)?.id ?? '';
            }
        }
        if (value.type === 'door') {
            const zone = project.zones.find(row => row.id === zoneForDoor(project, value.id));
            if (zone) {
                sel.zoneId = zone.id;
                sel.roomId = project.rooms.find(room => room.zoneId === zone.id)?.id || sel.roomId;
            }
        }
        if (value.roomId && value.type !== 'terminal') sel.roomId = value.roomId;
        if (value.type === 'room') sel.roomId = value.id;
        if ((value.type === 'room' || value.roomId) && value.type !== 'terminal' && this.currentRoom()) sel.zoneId = this.currentRoom()!.zoneId;
        if (value.zoneId) {
            sel.zoneId = value.zoneId;
            sel.roomId = project.rooms.find(room => room.zoneId === value.zoneId)?.id ?? null;
        }
    }
    /** 提交字段草稿后记下作品版本。展开冻结房间会换工程对象，但不会产生编辑修订。 */
    prepareSelection(value?: MapSelection) {
        const request = ++this.selectionRequest,
            generation = this.editorGeneration,
            {documentId, expeditionId} = this.doc,
            ready = value && sameSelection(this.sel.selection, value) ? true : this.prepareContextChange(),
            revision = this.doc.revision;
        return {
            ready,
            current: () =>
                !this.closed &&
                generation === this.editorGeneration &&
                request === this.selectionRequest &&
                documentId === this.doc.documentId &&
                expeditionId === this.doc.expeditionId &&
                revision === this.doc.revision
        };
    }
    setSelection = async (
        value: MapSelection,
        {revealInspector = true, request = this.prepareSelection(value)}: {revealInspector?: boolean; request?: ReturnType<MapState['prepareSelection']>} = {}
    ): Promise<boolean> => {
        const {ready, current} = request;
        if (!(await ready) || !current() || !this.doc.project) return false;
        await this.loadRoomParts(this.selectionRooms(value));
        if (!current()) return false;
        this.sel.pointPlacement = null;
        this.objectTransfer = null;
        this.applySelection(value);
        if (revealInspector) this.inspect();
        this.doc.native?.refresh();
        this.emit();
        return current();
    };
    /** 共享外壳还回来的选中（撤销、Esc、问题定位）：不再问草稿，直接换上。 */
    adoptShellSelection = (key: string | null): void => {
        const value = key ? decodeSelection(key) : null;
        if (sameSelection(this.sel.selection, value)) return;
        this.selectionRequest++;
        this.sel.pointPlacement = null;
        this.objectTransfer = null;
        this.applySelection(value);
        void this.loadRoomParts(this.selectionRooms(value)).then(
            loaded => {
                if (loaded) this.emit();
            },
            error => this.report(error)
        );
        this.doc.native?.refresh();
        this.emit();
    };
    /** 共享外壳里那一份选中的写法。 */
    shellSelection = (): string | null => (this.sel.selection ? encodeSelection(this.sel.selection) : null);
    selectZone = (id: string): void => void this.setSelection({id, type: 'zone'});
    selectDimension = async (id: string | null): Promise<void> => {
        if (!this.doc.project) return;
        const zone = dimensionZones(this.doc.project, id)[0];
        // 引用原版的维度在这一关里没有区域：清空选中，单记下正在看哪个维度（画布空着，面板读它的原版内容）。
        if (!zone) {
            if (!id || !(await this.prepareContextChange())) return;
            this.selectionRequest++;
            this.applySelection(null);
            this.sel.zoneId = this.sel.roomId = null;
            this.sel.dimensionOnly = id;
            this.view.frameView();
            this.emit();
            return;
        }
        if (await this.setSelection({type: 'zone', id: zone.id})) {
            this.sel.pointPlacement = null;
            this.view.roomJump = null;
            this.view.frameView();
        }
    };
    focusSelection = async (value: MapSelection): Promise<void> => {
        if (await this.setSelection(value)) {
            this.revealViewport();
            this.view.frameView();
        }
    };
    /** 问题列表、平衡面板的定位：按导出问题的对象 id 找回作者对象。 */
    selectAuthorObject = (id: string): void => {
        const target = this.doc.project && this.editorCommands.mapExportIssueTarget(this.doc.project, id);
        if (!target) return;
        void this.focusSelection({id: target.id, type: target.type as MapSelectionType, roomId: target.roomId});
    };
    setScope = (scope: MapScope): void => {
        this.sel.scope = scope;
        this.view.frameView();
        this.emit();
    };
    /** 回到关卡根：什么都不选，Inspector 显示整关的开始制作清单。 */
    clearSelection = async (): Promise<boolean> => {
        const request = ++this.selectionRequest,
            generation = this.editorGeneration;
        if (!this.sel.selection) return true;
        if (!(await this.prepareContextChange()) || this.closed || request !== this.selectionRequest || generation !== this.editorGeneration) return false;
        this.sel.selection = null;
        this.sel.pointPlacement = null;
        this.objectTransfer = null;
        this.sel.inspectorTab = null;
        this.doc.native?.refresh();
        this.emit();
        return true;
    };
    /** 右栏翻到一页：「触发」（`when`）与「外观」是外壳的两页，其余是「设置」里的分节。 */
    openInspectorTab = (tab: InspectorPageId): void => {
        if (tab === 'when') this.shell?.showPage('triggers');
        else if (tab === 'appearance') {
            this.sel.inspectorTab = tab;
            this.shell?.showPage('appearance');
        } else {
            this.sel.inspectorTab = tab;
            this.shell?.showPage('settings');
        }
        this.inspect();
        this.emit();
    };
    /** 点关系线：选中它在当前选择这一端的对象，检查器「设置」页末尾的关系线一行标出这一条。 */
    openRelation = async (selection: MapSelection, key: string): Promise<void> => {
        if (!(await this.setSelection(selection))) return;
        this.sel.relationKey = key;
        this.openInspectorTab('settings');
    };

    // ---- 画布与视图 ----
    /** 换版式。`remember` 为真时记在这个浏览器里，下次打开用它（程序自己临时换的不记）。 */
    setLayout = (layout: MapLayout, remember = true): void => {
        // 摆放只在 3D 里进行：切到只看结构图就退出摆放（对象留在原位，待新增的对象丢弃）。
        if (layout === '2d' && this.sel.pointPlacement) this.cancelPointPlacement();
        this.view.layout = layout;
        // 3D 是按需打开的；打开过一次就留着，回到结构图再回来不用重新下载同一个场景。
        if (layout !== '2d') this.view.previewRequested = true;
        if (remember) rememberLayout(layout);
        this.emit();
    };
    /** 做的事需要看到 3D：只看结构图时并排打开（窄屏换成 3D），已经在看 3D 就不动。 */
    show3D = (): void => {
        if (this.view.shown === '2d') this.setLayout(this.view.narrow ? '3d' : 'split', false);
    };
    /** 在 3D 里看某个对象：先选中（给了的话），再显示 3D、把画布带到眼前并对准。选中被草稿闸门拒绝时什么都不做；
     *  闸门可能换掉文档或远征，那时上下文不再是原来那个，画布留在原处。同一份工程里的普通编辑不影响这次查看。 */
    showIn3D = async (value?: MapSelection): Promise<boolean> => {
        if (value) {
            const documentId = this.doc.documentId,
                expeditionId = this.doc.expeditionId;
            if (!(await this.setSelection(value))) return false;
            if (this.closed || this.doc.documentId !== documentId || this.doc.expeditionId !== expeditionId) return false;
        }
        this.show3D();
        this.revealViewport();
        this.view.frameView();
        return true;
    };
    releaseView = (): void => {
        this.view.viewGeneration++;
        this.view.previewRequested = false;
        this.view.roomJump = null;
        this.sel.pointPlacement = null;
        this.objectTransfer = null;
    };
    /** 取消 3D 加载：回到只看结构图。 */
    cancelPreview = (): void => {
        this.releaseView();
        this.setLayout('2d', false);
    };
    /** 视图坏了（上下文丢失、加载失败）：丢掉它。只看 3D 时回到结构图；并排时 3D 窗格显示重试页。 */
    viewFailed = (key: string | null, detail?: string): void => {
        this.releaseView();
        if (key) this.message(key, {detail});
        if (this.view.layout === '3d') this.setLayout('2d', false);
        else this.emit();
    };
    /** 进房间：把相机放到这间房的出生点上（走进去看），与「在 3D 里看」不同。 */
    jumpToRoom = async (id: string): Promise<void> => {
        const room = this.doc.project?.rooms.find(row => row.id === id);
        if (!room) return;
        if (!(await this.setSelection({id: room.id, type: 'room', roomId: room.id}))) return;
        this.show3D();
        this.view.previewRequested = true;
        this.revealViewport();
        this.view.roomJump = {id: room.id, token: (this.view.roomJump?.token ?? 0) + 1};
        this.emit();
    };
    /** 左栏换页由外壳负责；这里记下要去哪一页（外壳还没挂上时，挂上后停在这一页）。 */
    openLibrary = async (panel: MapLibraryPanel): Promise<void> => {
        if (panel !== this.view.library && !(await this.prepareContextChange())) return;
        this.view.library = panel;
        this.shell?.showLibrary(panel);
        this.emit();
    };
    /** 打开「整关」页的一行（它的聚焦弹窗）；`field` 是弹窗里要滚到眼前的字段。平衡、目标、简报这些入口都走这里。 */
    openLevelRow = async (row: MapLevelRow, field: string | null = null): Promise<boolean> => {
        const request = ++this.levelRowRequest,
            generation = this.editorGeneration;
        await this.openLibrary('level');
        if (this.closed || request !== this.levelRowRequest || generation !== this.editorGeneration || this.view.library !== 'level') return false;
        this.view.levelRow = {row, field, token: (this.view.levelRow?.token ?? 0) + 1};
        this.emit();
        return true;
    };
    /** 整关触发：不选中任何对象时检查器的「触发」页。 */
    showLevelTriggers = async (): Promise<boolean> => {
        if (!(await this.clearSelection())) return false;
        this.shell?.showPage('triggers');
        this.shell?.reveal('inspector');
        this.emit();
        return true;
    };
    /** 「去编辑目标 / 任务物 / 撤离点」：目标弹窗翻到那一页，撤离点是自己的一行。 */
    openGoal = async (tab: MapGoalTab): Promise<void> => {
        if (!this.doc.drafts.commitAll().ok) return;
        if (tab === 'exit') {
            await this.openLevelRow('exit', 'goal-exit');
            return;
        }
        this.view.goalTab = tab;
        await this.openLevelRow('objectives');
    };
    /** 区域内容（敌人、物资、终端……）在区域检查器「设置」页的「区域内容」里，一类一行，点开是它的列表。 */
    openZoneSection = (section: MapZoneSection): void => {
        this.view.sectionRequest = section;
        this.view.revealSection++;
        const zoneId = this.sel.zoneId;
        if (zoneId)
            void this.setSelection({id: zoneId, type: 'zone'}).then(ok => {
                if (ok) this.openInspectorTab('settings');
            });
        this.emit();
    };
    showZoneSupplies = async (zoneId: string): Promise<void> => {
        if (zoneId !== this.sel.zoneId && !(await this.setSelection({id: zoneId, type: 'zone'}))) return;
        this.openZoneSection('resources');
    };

    // ---- 保存 ----
    /** 交给文档库的那一步排在这一帧画完以后（`MapDocumentSlice.queueSave`）；写不进去时报出原因。 */
    save = (): boolean => {
        if (this.closed) return false;
        const store = this.doc.projectStore,
            key = this.doc.documentId,
            rundown = this.doc.rundown;
        if (!store || !key || !rundown) {
            this.message('savingError', {detail: tr('storageUnavailable')});
            return false;
        }
        this.doc.queueSave(key, rundown);
        return true;
    };
    /** 先提交全部有效草稿（任何一个无效就拒绝），再等落盘。 */
    saveNow = async (): Promise<boolean> => {
        const committed = this.doc.drafts.commitAll();
        if ('reason' in committed) {
            if (committed.reason === 'invalid') this.message('saveWindowInvalid');
            return false;
        }
        if (!this.doc.documentId) return true;
        try {
            await this.doc.flushAndAssert(this.doc.documentId);
            this.check();
            this.emit();
            return true;
        } catch (error) {
            this.message('savingError', {detail: errorMessage(saveRefusal(error))});
            return false;
        }
    };
    beforeLeave = async (): Promise<boolean> => {
        if (this.closed) return true;
        if (!(await this.prepareContextChange())) return false;
        if (!this.doc.documentId) return true;
        return this.saveNow();
    };
    retrySave = async (): Promise<void> => {
        try {
            if (!this.doc.projectStore) {
                location.reload();
                return;
            }
            if (this.doc.documentId) await this.doc.projectStore.retry(this.doc.documentId);
        } catch (error) {
            this.message('savingError', {detail: errorMessage(saveRefusal(error))});
        }
    };
    private saveStateCache: SaveState = {status: 'saved'};
    private saveStateDocument: string | null = null;
    /** 顶栏的保存状态：存储出错优先；其次是还没提交或提交不了的字段草稿；最后是存储本身的状态。
     *  保存时间与放到一边的草稿和其他编辑器同一套（shared/editor/document.ts 的 documentStoreSource）。 */
    saveState = (): SaveState => {
        const entry = this.doc.saveEntry(),
            drafts = this.doc.drafts;
        // 换了一件作品，上一件的保存时间不算。
        if (this.saveStateDocument !== this.doc.documentId) {
            this.saveStateDocument = this.doc.documentId;
            this.saveStateCache = {status: 'saved'};
        }
        let next: SaveState;
        if (entry && (entry.status === 'error' || entry.status === 'invalid')) next = {status: entry.status, message: documentStatus(entry) || undefined};
        else if (drafts.invalid()) next = {status: 'invalid', message: tr('saveWindowInvalid')};
        else if (drafts.dirty()) next = {status: 'pending', message: tr('unappliedChanges')};
        else next = {status: this.doc.savePending ? 'pending' : (entry?.status ?? 'saved')};
        const previous = this.saveStateCache;
        // 只有亲眼看到别的状态变成「已保存」才记时间：打开时读到的记录不算这次保存。
        next.savedAt = next.status === 'saved' && previous.status !== 'saved' ? (entry?.updatedAt ?? Date.now()) : previous.savedAt;
        next.setAside = entry?.setAside;
        if (next.status !== previous.status || next.message !== previous.message || next.savedAt !== previous.savedAt || next.setAside !== previous.setAside)
            this.saveStateCache = next;
        return this.saveStateCache;
    };
    /** 丢掉这件作品放到一边的草稿：进回收区，可撤销。 */
    discardSetAside = async (): Promise<void> => {
        const store = this.doc.projectStore,
            key = this.doc.documentId;
        if (store && key) await discardSetAsideDraft(store, key);
    };
    /** 编辑器外壳读写这件作品：Rundown 页（`expeditionId` 为 null）或其中一关。 */
    editorSource = (key: string, expeditionId: string | null): EditorDocumentSource<MapRundown> => {
        let loadedGeneration = 0;
        return {
            load: async signal => {
                signal.throwIfAborted();
                this.check();
                const generation = ++this.editorGeneration;
                signal.addEventListener(
                    'abort',
                    () => {
                        if (generation !== this.editorGeneration) return;
                        ++this.editorGeneration;
                        this.openRequest = null;
                        this.doc.authoringRundown = null;
                        this.doc.emit();
                    },
                    {once: true}
                );
                const assertCurrent = () => {
                    signal.throwIfAborted();
                    this.check();
                    if (generation !== this.editorGeneration) throw abortError();
                };
                const rundown = await this.openDocument(key);
                assertCurrent();
                if (this.doc.documentId !== key) throw Error(tr('changedProject'));
                if (expeditionId !== null && !rundown.expeditions.some(entry => entry.id === expeditionId)) throw Error(tr('projectMissing'));
                await this.activateExpedition(expeditionId);
                assertCurrent();
                if (this.doc.documentId !== key || this.doc.expeditionId !== expeditionId) throw Error(tr('changedProject'));
                const authoring = this.doc.rundown!;
                loadedGeneration = generation;
                this.doc.authoringRundown = authoring;
                this.doc.emit();
                return authoring;
            },
            // 后台读取核对不过：关掉这件作品，外壳重新打开时整份读取，原因和以前打开时一样写出来。
            verdict: async () => {
                try {
                    await this.doc.projectStore?.verified(key);
                } catch (error) {
                    if (this.doc.documentId === key) this.closeDocument();
                    throw error;
                }
            },
            write: next => {
                this.check();
                if (!loadedGeneration || loadedGeneration !== this.editorGeneration || this.doc.documentId !== key || this.doc.expeditionId !== expeditionId)
                    throw Error(tr('changedProject'));
                this.adopt(next);
            },
            save: async () => {
                if (!(await this.saveNow())) throw Error(this.lastError ? tr(this.lastError.key, this.lastError.params) : tr('saveFailed'));
            },
            retry: () => this.retrySave(),
            subscribe: listener => {
                const off = [this.doc.drafts.subscribe(listener), this.doc.subscribe(listener)];
                return () => {
                    for (const stop of off) stop();
                };
            },
            saveState: this.saveState,
            discardSetAside: this.discardSetAside,
            discardPendingInputs: () => {
                if (
                    this.closed ||
                    !loadedGeneration ||
                    loadedGeneration !== this.editorGeneration ||
                    this.doc.documentId !== key ||
                    this.doc.expeditionId !== expeditionId
                )
                    return;
                this.doc.drafts.discardAll();
            }
        };
    };

    // ---- 打开作品与关卡 ----
    /** 打开一份 Rundown：已经开着就直接用；读不出来抛出原因（外壳写出来并给「重试」）。 */
    openDocument = (key: string): Promise<MapRundown> => {
        if (this.openRequest?.key !== key) this.openRequest = null;
        if (this.doc.documentId === key && this.doc.rundown) return Promise.resolve(this.doc.rundown);
        if (this.openRequest?.key === key) return this.openRequest.promise;
        const promise = (async () => {
            const assertCurrent = () => {
                this.check();
                if (this.openRequest?.promise !== promise) throw abortError();
            };
            await this.whenReady();
            const [sources] = await Promise.all([this.prepareDocument(), this.prepareEditor()]);
            assertCurrent();
            const store = this.doc.projectStore;
            if (!store) throw Error(tr('storageUnavailable'));
            if (this.doc.documentId && this.doc.documentId !== key && !(await this.beforeLeave())) throw Error(tr('changedProject'));
            assertCurrent();
            const next = await this.doc.readStoredRundown(key, {resume: true});
            assertCurrent();
            if (!next) throw Error(tr('projectMissing'));
            const opened = await openMapRoomLibrary(next, sources);
            assertCurrent();
            this.doc.roomResolver = opened.resolver;
            this.doc.documentId = key;
            this.doc.rundown = opened.value;
            this.doc.authoringRundown = null;
            this.editorCommands.registerLevelResourceScopes(opened.value, this, undefined, this.readLevelWaves);
            this.doc.expeditionId = null;
            this.doc.project = null;
            this.doc.revision++;
            this.sel.reset();
            this.view.reset();
            this.clearError();
            this.emit();
            return opened.value;
        })().finally(() => {
            if (this.openRequest?.promise === promise) this.openRequest = null;
        });
        this.openRequest = {key, promise};
        return promise;
    };
    /** 换到一关（null 是 Rundown 页，没有当前关）。 */
    activateExpedition = async (id: string | null | undefined): Promise<void> => {
        this.releaseView();
        const project = id ? (this.doc.rundown?.expeditions.find(entry => entry.id === id)?.project ?? null) : null;
        this.doc.expeditionId = project ? id! : null;
        this.doc.project = project;
        this.sel.reset();
        this.view.reset();
        this.sel.zoneId = project?.zones?.[0]?.id ?? null;
        this.sel.roomId = project ? project.entryRoomId || project.rooms[0]?.id || null : null;
        this.sel.selection = null;
        this.doc.revision++;
        this.emit();
        // 摆了维度落点的房间也展开：后台检查要读它们的地面判落点能不能落脚。
        await this.loadRoomParts(project ? [...new Set([...this.activeRooms(), ...project.rooms.filter(room => room.dimensionLandings?.length)])] : []);
        this.afterRender();
        if (project) this.view.frameToken++;
        this.emit();
    };
    private readyPromise: Promise<void> | null = null;
    private readyResolve: (() => void) | null = null;
    private whenReady(): Promise<void> {
        if (this.doc.ready) return Promise.resolve();
        return (this.readyPromise ??= new Promise(resolve => {
            this.readyResolve = resolve;
        }));
    }
    /** 关掉打开着的作品（回到作品库）。 */
    closeDocument = (): void => {
        ++this.editorGeneration;
        this.openRequest = null;
        this.editor?.releaseLevelResourceScopes(this);
        this.doc.documentId = null;
        this.doc.rundown = null;
        this.doc.authoringRundown = null;
        this.doc.expeditionId = null;
        this.doc.project = null;
        this.doc.roomResolver = undefined;
        this.sel.reset();
        this.view.reset();
        this.emit();
    };

    // ---- 地址 ----
    openProjects = (): void => void this.host.navigate('/map');
    openRundown = (key: string): void => void this.host.navigate(mapLocationUrl('rundown', key));
    openExpedition = (id: string, key = this.doc.documentId): void => {
        if (key) void this.host.navigate(mapLocationUrl('editor', key, id));
    };
    openRundownPage = (page: RundownPage): void => {
        if (this.doc.documentId) void this.host.navigate(mapLocationUrl('rundown', this.doc.documentId, undefined, page), true);
    };
    /** 把目标页写进导航地址，等新编辑器挂载后再打开，避免被换关重置。 */
    openExpeditionPage = (id: string, panel: MapLibraryPanel, row?: MapLevelRow): void => {
        if (this.doc.documentId)
            void this.host.navigate(
                mapLocationUrl('editor', this.doc.documentId, id) + '&panel=' + encodeURIComponent(panel) + (row ? '&row=' + encodeURIComponent(row) : '')
            );
    };

    // ---- 作品库 ----
    /** 在文档库里新建一份 Rundown 并打开它的 Rundown 页。 */
    createStoredProject = async (next: MapRundown, openExpeditionId?: string): Promise<string | null> => {
        this.check();
        if (!(await this.beforeLeave())) return null;
        serializeRundown(next);
        const value = next.expeditions.length ? (await openMapRoomLibrary(next, await this.doc.roomSources())).value : next;
        const store = this.doc.projectStore;
        if (!store) throw Error(tr('storageUnavailable'));
        const id = await store.create(persistRundownDocument(value));
        await store.flush(id);
        const saved = store.entry(id);
        if (!saved || saved.status !== 'saved') throw saved?.error || Error(tr('saveFailed'));
        this.doc.savedProjects = await store.list();
        this.emit();
        if (openExpeditionId) this.openExpedition(openExpeditionId, id);
        else this.openRundown(id);
        return id;
    };
    /** 复制一份 Rundown：读出存着的作品，名字加「副本」、去掉社区来源与安装包身份（包名、版本、块号重新来），主菜单位置另选一个（与新建同一份规则），存成一份新作品（预览图一起复制）；留在作品库并提示。 */
    duplicateRundown = async (key: string): Promise<void> => {
        const store = this.doc.projectStore;
        if (!store) return;
        const record = this.doc.savedProjects.find(row => row.key === key);
        if (!record) return;
        try {
            const stored = await this.doc.readStoredRundown(key);
            if (!stored) throw Error(tr('projectMissing'));
            const next = structuredClone(stored);
            next.name = tr('rundownCopyName', {name: record.name});
            delete next.community;
            const [{detachRundownPackage}, {assignMenuSlot}] = await Promise.all([
                import('../../../forge/map/rundown-package.ts'),
                import('../library/menu-slot-grid.tsx')
            ]);
            detachRundownPackage(next);
            const announceSlot = next.packageSettings?.menuMode ? null : assignMenuSlot(next, await store.list()); // 不占原版位置的菜单模式不用选
            serializeRundown(next);
            const opened = await openMapRoomLibrary(next, await this.doc.roomSources());
            const created = await store.create(persistRundownDocument(opened.value));
            await store.flush(created);
            const saved = store.entry(created);
            if (!saved || saved.status !== 'saved') throw saved?.error || Error(tr('saveFailed'));
            this.doc.savedProjects = await store.list();
            this.emit();
            const copy = this.doc.savedProjects.find(row => row.key === created),
                image = (await workCaptures.list('rundown')).get(record.id);
            if (copy && image) await workCaptures.put('rundown', copy.id, image).catch(error => console.error('Cannot copy Rundown preview:', error));
            notify(tr('rundownDuplicated', {name: next.name}), {type: 'success', id: 'map-rundown-duplicated'});
            announceSlot?.();
        } catch (error) {
            this.message('unsupported', {detail: errorMessage(error)});
        }
    };
    /** 作品库里备份一份已保存的 Rundown：读得出来就连同它用到的本机房间与装备；读不出来的原样带上那条记录。 */
    backupStoredRundown = (key: string): Promise<void> =>
        this.storedBackup(key).then(
            () => undefined,
            error => {
                if (!this.closed) this.report(error);
            }
        );
    /** 同一份备份，失败时抛出原因而不弹提示：作品列表给聊天助手的 site_export 据此如实回报。 */
    storedBackup = async (key: string): Promise<void> => {
        const record = this.doc.savedProjects.find(row => row.key === key);
        if (!record) throw Error(tr('projectMissing'));
        if (this.doc.documentId === key && !(await this.saveNow())) throw Error(tr('saveFailed'));
        const {downloadWorkBackup} = await import('../../../shared/storage/all-backup.ts');
        await downloadWorkBackup({kind: 'rundown', stored: record.id}, record.name);
    };
    /** 作品库里给一份已保存的 Rundown 改名：读出存着的作品，只换名字写回。 */
    renameRundown = async (key: string, name: string): Promise<void> => {
        try {
            const stored = await this.doc.readStoredRundown(key);
            if (!stored) throw Error(tr('projectMissing'));
            await this.doc.writeRundown(key, {...stored, name});
            await this.doc.refreshWorkshop();
        } catch (error) {
            this.report(error);
        }
    };
    /** 删除一份 Rundown：进回收区，给「撤销」；回收区写不进去就不删，并给「下载备份」。 */
    removeRundown = async (key: string): Promise<boolean> => {
        const store = this.doc.projectStore;
        if (!store) return false;
        const record = this.doc.savedProjects.find(row => row.key === key);
        if (!record) return false;
        try {
            const removed = await deleteWork({
                name: record.name,
                source: store,
                backup: () => void this.backupStoredRundown(key),
                remove: async () => {
                    if (this.doc.documentId === key) await store.flush(key);
                    return store.remove(key);
                },
                onRestored: () => void this.doc.refreshWorkshop()
            });
            if (removed) {
                this.doc.savedProjects = this.doc.savedProjects.filter(row => row.key !== key);
                if (this.doc.documentId === key) {
                    this.closeDocument();
                    this.openProjects();
                }
            }
            return removed;
        } finally {
            this.emit();
        }
    };
    /** 作品库「导入」：读备份文件（单份 `.rundown.forge` 或全站备份），走同一个合并恢复；恢复出一份 Rundown 时直接打开它。 */
    importProjectFile = async (file: File): Promise<void> => {
        try {
            if (!(await this.beforeLeave())) return;
            const before = new Set(this.doc.savedProjects.map(row => row.key));
            const result = await restoreBackupWithPrompts(file);
            if (!result || this.closed) return;
            await this.doc.refreshWorkshop();
            const added = this.doc.savedProjects.filter(row => !before.has(row.key));
            if (added.length === 1) this.openRundown(added[0]!.key);
        } catch (error) {
            console.error('Backup restore failed:', error);
            this.message('readError', {detail: backupErrorText(error)});
        }
    };

    // ---- Rundown 页 ----
    moveExpedition = (id: string, tier: string, position: number, control: string): void => {
        this.view.boardFocus = {id, control};
        if (!this.command('level.move', {level: id, tier, position})) this.view.boardFocus = null;
    };
    addTier = (): void => {
        this.command('rundown.addTier');
    };
    removeTier = (tier: string): void => {
        this.command('rundown.removeTier', {tier});
    };
    /** 关卡改名：即时写进作品，一笔撤销。 */
    renameExpedition = (id: string, name: string): boolean => this.command('level.rename', {level: id, name});
    /** 在同一份 Rundown 里复制一关。 */
    duplicateExpedition = (id: string): void => {
        const source = this.doc.rundown;
        if (!source) return;
        // 副本从提交过的作品做出来再放进草稿：草稿里只多一关，其余关卡与原来共用；名字先取成字符串，草稿用完就失效。
        let name = '';
        if (
            this.editRundown(rundown => {
                const copied = this.editorCommands.copyExpeditionWithinRundown(source, id, () => uid('expedition'));
                name = copied.project.name;
                rundown.expeditions.push(copied);
            })
        )
            notify(tr('expeditionCopied', {name, target: source.name}), {type: 'success', id: 'map-expedition-copied'});
    };
    /** 把一关复制或移到另一份 Rundown：写那一份；移动时再从这一份删掉（一笔撤销，撤销时也从那一份拿回来）。
     *  失败时原因交给 `failed`（聊天里的 level_copyTo / level_moveTo 据此回报）；不给时弹提示。 */
    transferExpedition = async (id: string, targetKey: string, mode: 'move' | 'copy', failed?: (reason: string) => void): Promise<string | null> => {
        const {documentId: sourceKey, expeditionId} = this.doc;
        const stillOpen = () => !this.closed && this.doc.documentId === sourceKey && this.doc.expeditionId === expeditionId;
        if (!sourceKey || !this.doc.rundown || targetKey === sourceKey) return null;
        // 失败原因是给作者看的那一句；内部错误只进日志。
        const fail = (key: string) => new this.editorCommands.ExpeditionTransferError(tr(key));
        try {
            if (!(await this.saveNow())) return null;
            if (!stillOpen()) throw fail('changedProject');
            const base = this.doc.revision,
                current = () => stillOpen() && this.doc.revision === base;
            // 预览对象含有临时模型引用；跨工程传递只使用已经保存、可往返的作者快照。
            const rundown = await this.doc.readStoredRundown(sourceKey);
            if (!rundown || !current()) throw fail('changedProject');
            const destination = await this.doc.readStoredRundown(targetKey);
            if (!destination) throw fail('projectMissing');
            // The author's equipment works: the level brings the ones of the pool it depends on (a weapon whose profile a behavior switches to).
            const [{loadRundownEquipmentCatalog, loadWorkshopEquipment}, {equipmentReferenceKey}] = await Promise.all([
                import('../../../shared/storage/rundown-equipment.ts'),
                import('../../../forge/rundown-equipment-reference.ts')
            ]);
            const equipment = rundown.weapons?.length ? await loadWorkshopEquipment(await loadRundownEquipmentCatalog()) : [];
            if (!current()) throw fail('changedProject');
            const staged = this.editorCommands.stageExpeditionTransfer(rundown, destination, id, mode, () => uid('expedition'), equipment);
            // A move writes the target, then the source: noted first, so a page that stops in between is finished on the next open.
            if (mode === 'move') {
                await notePendingLevelMove({source: sourceKey, target: targetKey, level: id});
                if (!current()) {
                    await clearPendingLevelMove(id);
                    throw fail('changedProject');
                }
            }
            await this.doc.writeRundown(targetKey, staged.destinationAfter);
            await this.doc.refreshWorkshop();
            const targetName = this.doc.savedProjects.find(record => record.key === targetKey)?.name ?? destination.name;
            const text = tr(mode === 'move' ? 'expeditionMoved' : 'expeditionCopied', {name: staged.transferred.project.name, target: targetName});
            if (mode === 'copy') {
                notify(text, {
                    type: 'success',
                    id: 'map-expedition-copied',
                    action: {label: t('common.work.open'), onClick: () => this.openRundown(targetKey)}
                });
                return staged.transferred.id;
            }
            // 写目标期间这一份被改过（或已离开）时不删：目标拿到的是旧快照，删掉会连新改动一起丢。
            if (!current()) {
                await this.doc.writeRundown(targetKey, destination);
                await clearPendingLevelMove(id);
                throw fail('changedProject');
            }
            const revision = this.doc.revision + 1;
            if (
                !this.editRundown(next => {
                    next.expeditions = next.expeditions.filter(entry => entry.id !== id);
                })
            ) {
                await this.doc.writeRundown(targetKey, destination);
                await clearPendingLevelMove(id);
                throw fail('moveSourceFailed');
            }
            // The note stays when the source cannot be saved now: the next open finishes the move from the stored documents.
            if (await this.saveNow()) await clearPendingLevelMove(id);
            showUndoToast({
                message: text,
                undoLabel: t('common.action.undo'),
                onUndo: () =>
                    void (async () => {
                        try {
                            // 先撤回这一份、成功了再从目标拿掉；这一份已经离开页面（没有外壳）时不动目标，免得两边都没有这一关。
                            if (this.closed || !this.shell || this.doc.revision !== revision) throw Error(tr('changedProject'));
                            // Undo is the same move the other way: the level is saved back here before the target lets it go.
                            await notePendingLevelMove({source: targetKey, target: sourceKey, level: id});
                            this.shell.undo();
                            if (!(await this.saveNow())) return;
                            const latest = await this.doc.readStoredRundown(targetKey);
                            // What the level brought along goes back with it; author rooms stay in the target's room library.
                            const items = new Set(staged.carried.map(row => row.id)),
                                weapons = new Set(staged.equipment.map(equipmentReferenceKey));
                            if (latest)
                                await this.doc.writeRundown(targetKey, {
                                    ...latest,
                                    expeditions: latest.expeditions.filter(row => row.id !== staged.transferred.id),
                                    ...(latest.carryItems ? {carryItems: latest.carryItems.filter(row => !items.has(row.id))} : {}),
                                    ...(latest.weapons ? {weapons: latest.weapons.filter(row => !weapons.has(equipmentReferenceKey(row)))} : {})
                                });
                            await clearPendingLevelMove(id);
                            await this.doc.refreshWorkshop();
                        } catch (error) {
                            this.report(error);
                        }
                    })()
            });
            return staged.transferred.id;
        } catch (error) {
            console.error('Level transfer failed', error, error instanceof Error ? error.cause : undefined);
            // A move still noted is settled on the next open (`finishInterruptedMoves`), which tells where the level ended up: not "failed" now.
            const pending = mode === 'move' && (await pendingLevelMoves().catch(() => [])).some(move => move.level === id);
            const name = this.doc.rundown?.expeditions.find(entry => entry.id === id)?.project.name ?? '';
            const reason = pending
                ? tr('expeditionMovePending', {name})
                : this.editor && error instanceof this.editor.ExpeditionTransferError
                  ? error.message
                  : tr('levelModal.transferFailed');
            if (failed) failed(reason);
            else notify(reason, {type: 'error', id: 'map-level-transfer-error'});
            return null;
        }
    };
    /** Rundown 设置里的一个字段（名字、说明、装备、玩家、要导出的关卡）：即改即存。 */
    setRundownField = (update: (rundown: MapRundown) => void): boolean => this.editRundown(update);

    // ---- 导出 ----
    /** 备份整份 Rundown（`.rundown.forge`）：作品现在的样子，连同它用到的本机房间与本机装备作品，换一个浏览器也能原样恢复。 */
    backupRundown = (): Promise<void> =>
        this.downloadBackup().then(
            () => undefined,
            error => {
                if (!this.closed) this.report(error);
            }
        );
    /** 同一份备份，失败时抛出原因而不弹提示：聊天助手的 site_backup 据此如实回报。 */
    downloadBackup = async (): Promise<string> => {
        if (!this.doc.rundown) throw Error(tr('projectMissing'));
        if (!this.doc.drafts.commitAll().ok) throw Error(tr('saveWindowInvalid'));
        const {downloadRundownBackup} = await import('../assistant/map-assistant.ts');
        const rundown = this.doc.rundown!;
        await downloadRundownBackup(rundown, () => this.check());
        return rundown.name;
    };
    /** Freeze the saved document and expand referenced rooms before the one-step package writer runs. */
    /** 按保存好的文档打出游戏包，不下载：导出与社区发布共用这一份。 */
    buildPackage = async (
        expeditionId: string | undefined,
        draft: import('../export/map-package-dialog.tsx').MapPackageDraft,
        onProgress?: (stage: import('../export/map-export-worker.ts').MapExportStage) => void
    ) => {
        const key = this.doc.documentId;
        if (!key) throw Error(tr('projectMissing'));
        onProgress?.('save');
        if (!(await this.saveNow())) throw Error(t('mapExport.saveFailed'));
        // The store has just flushed and returns its schema-checked saved snapshot.
        // The export compiler validates it again on the worker; do not JSON-roundtrip it here.
        const source = await this.doc.projectStore!.get(key);
        this.check();
        if (!source) throw Error(tr('projectMissing'));
        if (!this.doc.native) throw Error(tr('unsupported', {detail: 'native editor'}));
        const {selectRundownExport} = await import('../../../forge/map/map-export-selection.ts');
        const selected = selectRundownExport(source, expeditionId);
        onProgress?.('rooms');
        const snapshot = (await resolveMapRoomDefinitions(selected, await this.doc.roomSources())).value,
            context = await this.doc.native.context();
        const {buildMapPackage} = await import('../export/map-package-dialog.tsx');
        this.check();
        const submission = await buildMapPackage(
            {rundown: snapshot, source: context.catalog.source, nativeCatalog: context.catalog, templates: context.templates, signal: this.signal},
            draft,
            onProgress
        );
        // 站点发的块号随作品保存：下一次导出或发布沿用同一批稳定 ID 与号（合同 §4.5 Q2）。
        if (
            JSON.stringify(submission.contentIds) !== JSON.stringify(source.contentIds ?? {}) &&
            (!this.setRundownField(next => {
                next.contentIds = submission.contentIds;
            }) ||
                !(await this.saveNow()))
        )
            throw Error(t('mapExport.saveFailed'));
        return submission;
    };
    exportPackage = async (
        expeditionId: string | undefined,
        draft: import('../export/map-package-dialog.tsx').MapPackageDraft,
        onProgress?: (stage: import('../export/map-export-worker.ts').MapExportStage) => void
    ): Promise<void> => {
        const key = this.doc.documentId;
        if (!key) throw Error(tr('projectMissing'));
        const submission = await this.buildPackage(expeditionId, draft, onProgress);
        const {deliverMapPackage} = await import('../export/map-package-dialog.tsx');
        this.check();
        const exported = await deliverMapPackage(submission, draft, onProgress);
        // The ZIP contains expanded rooms; the remembered baseline uses the persisted form.
        // 快照记不下来不影响这次导出：「改动」页照旧显示上一次的，原因写进开发控制台。
        if (this.doc.exportSnapshots)
            await this.editorCommands
                .recordExportSnapshot(this.doc.exportSnapshots, documentKeyId(key), toPersistedRundown(exported).expeditions)
                .catch(error => console.error('Cannot record the export snapshot:', error));
        // 作品记住这次导出的版本：下一次默认补丁位加一，且不能再用这个或更低的版本。直接热加载只装进本机档案，不算一次导出。
        const exportedVersion = draft.reload ? undefined : draft.fields.identity?.version;
        if (exportedVersion) {
            const {recordRundownPackageExport} = await import('../../../forge/map/rundown-package.ts');
            if (!this.setRundownField(next => recordRundownPackageExport(next, exportedVersion)) || !(await this.saveNow()))
                throw Error(t('mapExport.saveFailed'));
        }
        this.emit();
    };

    // ---- 房间 ----
    private chooseNativeRoom: typeof import('../canvas/map-room-picker.tsx').chooseNativeRoom = async (...args) => {
        const {chooseNativeRoom} = await import('../canvas/map-room-picker.tsx');
        this.check();
        const options = args[3];
        if (options?.expansion && !sameEdition(this.doc.project, options.expansion.project)) throw Error(tr('changedProject'));
        return chooseNativeRoom(...args);
    };
    /** 本机房间库与这份 Rundown 里作者自建的房间：都能当起始房间，和原版房间并列列在起始房选择器里。每间带一份只含它自己的工程，
     *  预览与选中后建关卡都读它。 */
    /** 选择器里临时选中的起始房（例如社区房间）：`level.add` 按 id 找它。 */
    private pickedEntries = new Map<string, CustomEntryTemplate>();
    private customEntry = async (id: string): Promise<CustomEntryTemplate | null> => {
        const picked = this.pickedEntries.get(id);
        if (picked) return picked;
        // A command names a saved room by its work id (the room workshop's id, without the version); the picker's own choices are picked above.
        const saved = (await this.customEntryTemplates()).find(row => roomWorkId(row.id) === id);
        return saved?.project ? {id: saved.id, project: saved.project} : null;
    };
    /** The player's saved rooms this rundown can use, by the work id room.add and level.add take; `template` is what `roomFacts` reads. */
    savedRooms = async () => (await this.customEntryTemplates()).map(row => ({id: roomWorkId(row.id), name: row.name, template: row}));
    private customEntryTemplates = async (): Promise<RoomPickerTemplate[]> => {
        const rundown = this.doc.rundown;
        if (!rundown?.roomLibrary) return [];
        const archive = mergeRoomArchives(rundown.roomLibrary, await this.doc.localRoomSnapshot()),
            templates: RoomPickerTemplate[] = [];
        for (const reference of archive.heads) {
            const record = archive.rooms.find(row => roomIdentity(row.reference) === roomIdentity(reference));
            if (!record) throw Error('Room library head is missing');
            const closure = portableRoomArchive(archive, [reference]),
                source = createMapProject();
            const room = instantiateRoom(record, closure, source.zones[0].id);
            if (room.sourceArea) continue;
            source.rooms = [room];
            source.entryRoomId = room.id;
            source.extraction = null;
            source.roomLibrary = closure;
            templates.push({id: roomIdentity(reference), name: record.document.name, kind: 'entry', project: source});
        }
        return templates;
    };
    /** 社区房间浏览：整份收进作者的房间档案，起始房间与加房间两个选择器共用。 */
    private browsePublishedRoom = async (signal: AbortSignal): Promise<RoomPickerTemplate | null> => {
        const sources = await this.doc.roomSources();
        const {sharedRoomRoot, validateAuthoringProject} = await import('../../../forge/authoring-projects.ts');
        // 社区房间跟作者自己的房间一样整份收进地图的房间档案，导出时内嵌进这张地图。
        // 准入只看房间作品本身的校验：零件清单房间（空白、复制来的原版房、geomorph 转换）走同一条路，之后与本机房间同样经
        // prepareTemplate 的可信闭包校验。
        const readPublished = async (project: unknown) => {
            const archive = await validateAuthoringProject('room', project, {roomSources: async () => sources});
            return {archive, record: sharedRoomRoot(archive)};
        };
        const selected = await (
            await import('../../../shared/ui/published-project-picker.tsx')
        ).showPublishedProjectPicker({
            kind: 'room',
            signal,
            preview: () => import('../../room-editor/room-project-preview.ts').then(module => module.mountRoomProjectPreview),
            prepare: async selection => {
                await readPublished(selection.item.project);
                signal.throwIfAborted();
            }
        });
        if (!selected) return null;
        const {archive, record} = await readPublished(selected.item.project),
            source = createMapProject();
        source.rooms = [{...instantiateRoom(record, archive, source.zones[0].id), origin: workOriginOf(selected.metadata)}];
        source.entryRoomId = source.rooms[0].id;
        source.extraction = null;
        source.roomLibrary = archive;
        const template = {
            id: 'published:' + selected.source.id,
            name: selected.metadata.title,
            kind: 'room' as const,
            project: source,
            reference: record.reference,
            environment: t('roomEditorPage.community'),
            libraryCategory: 'standalone' as const
        };
        return template;
    };
    /** 加一关：选起始房间、起名，加进这份 Rundown（层级 A，排在末尾）。 */
    addExpedition = (): void => {
        this.addExpeditionToTier('A');
    };
    /** 在某个层级末尾加一关：编号按层级和顺序自动排好，名字里不用写编号。 */
    addExpeditionToTier = (tier: string): void => {
        const rundown = this.doc.rundown;
        if (!rundown) return;
        const position = rundown.expeditions.filter(row => row.project.native?.tier === tier).length + 1,
            code = tier + position;
        void this.customEntryTemplates()
            .then(saved =>
                this.chooseNativeRoom(
                    this.signal,
                    this.doc.entryTemplates(),
                    async (template: RoomPickerTemplate, options: NativeRoomChoice) => {
                        if (template.project) this.pickedEntries.set(template.id, {id: template.id, project: template.project});
                        await this.createLevel(tier, template.id, options.name);
                    },
                    {
                        entry: true,
                        saved,
                        browsePublished: this.browsePublishedRoom,
                        selectedId: this.doc.defaultEntryId,
                        creation: {label: tr('projectName'), placeholder: tr('expeditionNamePlaceholder', {code}), confirmLabel: tr('createLevelCode', {code})}
                    }
                )
            )
            .catch(this.report);
    };
    /** 加一关的落地一步：在层级末尾加一关、存盘，再打开它（作者接下来要做的就是编辑这一关）。聊天助手不弹选房窗，用默认起始房走这一步。 */
    createLevel = async (tier: string, entry: string, name?: string): Promise<string> => {
        const result = await this.commandBatch([{command: 'level.add', args: {tier, entry, ...(name ? {name} : {})}}], {report: false});
        if (!result.ok) throw Error(result.error.message);
        const level = (result.value[0] as {level: string}).level;
        await this.doc.flushAndAssert(this.doc.documentId!);
        this.openExpedition(level);
        return level;
    };
    /** Entry replacement shares the identity-preserving room command. */
    replaceEntry = (): void => {
        const id = this.doc.project?.entryRoomId;
        if (id) {
            void this.replaceRoomTemplate(id);
            return;
        }
        if (!this.doc.project) return;
        void this.customEntryTemplates()
            .then(saved =>
                this.chooseNativeRoom(
                    this.signal,
                    this.doc.entryTemplates(),
                    template => (template.project ? this.useCustomEntry(template) : this.useNative(true, template.id)),
                    {entry: true, saved, browsePublished: this.browsePublishedRoom, selectedId: this.doc.defaultEntryId}
                )
            )
            .catch(this.report);
    };
    /** 工程里还没有起始房时，用作者自建的起始房补上：和原版电梯房走同一条落格流程。 */
    private useCustomEntry = async (template: RoomPickerTemplate): Promise<void> => {
        const original = this.doc.project!,
            zoneId = this.sel.zoneId ?? original.zones[0]?.id;
        if (!zoneId) throw Error(tr('changedProject'));
        const native = await this.editorCommands.customEntryRoom({id: template.id, project: template.project!}, zoneId, await this.doc.roomSources());
        if (!sameEdition(this.doc.project, original)) throw Error(tr('changedProject'));
        const room = native.room;
        this.change(
            project => {
                project.rooms.push(room);
                project.entryRoomId = room.id;
                delete room.tile;
                this.editorCommands.settleRooms(project, [room.id], this.doc.roomProfile);
            },
            {select: {id: room.id, type: 'room', roomId: room.id}, frame: true, roomLibrary: native.roomLibrary}
        );
    };
    useNative = async (asEntry: boolean, templateId: string, {newZone = false}: {newZone?: boolean} = {}): Promise<void> => {
        const original = this.doc.project!,
            template = this.doc.nativeTemplates.find(row => row.id === templateId);
        if (!template || (asEntry && !this.doc.entryTemplates().includes(template))) return;
        if (asEntry && original.entryRoomId) {
            await this.replaceRoomTemplate(original.entryRoomId, templateId);
            return;
        }
        const loaded = await loadNativeRoom(template);
        if (!sameEdition(this.doc.project, original)) throw Error(tr('changedProject'));
        const oldEntry = original.rooms.find(room => room.id === original.entryRoomId),
            targetZoneId = asEntry && oldEntry ? oldEntry.zoneId : this.sel.zoneId;
        if (!targetZoneId) throw Error(tr('changedProject'));
        const native = await nativeMapRoom(loaded, targetZoneId, await this.doc.roomSources()),
            room: MapRoom = native.room;
        if (!sameEdition(this.doc.project, original)) throw Error(tr('changedProject'));
        const zoneId = this.sel.zoneId!;
        this.change(
            project => {
                if (newZone && !asEntry)
                    room.zoneId = this.editorCommands.createChildZone(project, zoneId, {doorName: tr('doorLabel', {n: project.doors.length + 1})}).zone.id;
                project.rooms.push(room);
                if (asEntry) project.entryRoomId = room.id;
                delete room.tile;
                this.editorCommands.settleRooms(project, [room.id], this.doc.roomProfile);
            },
            {select: {id: room.id, type: 'room', roomId: room.id}, frame: true, roomLibrary: native.roomLibrary}
        );
    };
    /** 提示里列房间名：按当前语言的列表写法连起来。 */
    private roomNames(ids: readonly string[]): string {
        return new Intl.ListFormat(languageTag(), {type: 'conjunction'}).format(
            ids.map(id => this.doc.project!.rooms.find(room => room.id === id)?.name || id)
        );
    }
    /** 把推出来的格位全部落进工程（一次可撤销的编辑）；放不下的房间照实报出来。 */
    placeMissingRoomTiles = (): void => {
        let missing: string[] = [];
        if (
            !this.change(project => {
                missing = this.editorCommands.placeMissingRooms(project, this.doc.roomProfile);
            })
        )
            return;
        if (missing.length) this.message('tilesUnplaced', {rooms: this.roomNames(missing)});
    };
    private roomReplacement: AbortController | null = null;
    /** One detached preview, one history edit. A newer choice or an edit of the document cancels it, and an edit says so. Room parts
     *  that finish loading meanwhile (which swap room objects without editing anything) do not: the commit is rebuilt on the current level. */
    replaceRoomTemplate = async (roomId: string, selectedId?: string): Promise<boolean> => {
        this.roomReplacement?.abort();
        if (this.closed || !this.doc.drafts.commitAll().ok) return false;
        const original = this.doc.project,
            rundown = this.doc.rundown,
            room = original?.rooms.find(row => row.id === roomId);
        if (!original || !rundown || !room) {
            this.message('replacement.reason.replacement-room-missing');
            return false;
        }
        const controller = new AbortController();
        this.roomReplacement = controller;
        const revision = this.doc.revision,
            generation = this.editorGeneration,
            documentId = this.doc.documentId,
            expeditionId = this.doc.expeditionId;
        let committed = false;
        const edited = () =>
            this.doc.revision !== revision ||
            this.editorGeneration !== generation ||
            this.doc.documentId !== documentId ||
            this.doc.expeditionId !== expeditionId ||
            !this.doc.project ||
            !this.doc.rundown;
        const current = () => !this.closed && !controller.signal.aborted && this.roomReplacement === controller && !edited();
        const cancel = () => controller.abort();
        this.signal.addEventListener('abort', cancel, {once: true});
        const stop = this.subscribe(() => {
            if (committed || current() || controller.signal.aborted) return;
            // The level was edited under the open choice: nothing is replaced, and the author hears why instead of a dialog that vanishes.
            if (!this.closed && this.roomReplacement === controller) this.message('replacement.changed');
            cancel();
        });
        try {
            const {chooseRoomReplacement} = await import('../canvas/map-room-replacement-dialog.tsx');
            if (!current()) return false;
            const archive = mergeRoomArchives(rundown.roomLibrary!, await this.doc.localRoomSnapshot());
            if (!current()) return false;
            // 候选与 room.replaceTemplate 同一条规则（replacementCandidate）；门洞能不能承接现有连接由 analyzeRoomReplacement 判。
            const candidate = (template: NativeRoomTemplate) => this.editorCommands.replacementCandidate(original, roomId, template, this.doc.nativeTemplates);
            const templates: NativeRoomTemplate[] = this.doc.nativeTemplates.filter(candidate);
            const saved = new Map<string, {room: MapRoom; roomLibrary: RoomLibraryArchive}>();
            for (const reference of archive.heads) {
                const record = archive.rooms.find(row => roomIdentity(row.reference) === roomIdentity(reference));
                if (!record) throw Error('Room library head is missing');
                const closure = portableRoomArchive(archive, [reference]);
                if (!current()) return false;
                // 同一间房在库里有更新的版本时（放入即复制，房间来源仍是旧版本），它作为候选标明「新版本」。
                const newer = room.reference?.id === reference.id && room.reference.revision !== reference.revision;
                const prepared = {room: instantiateRoom(record, closure, room.zoneId), roomLibrary: closure},
                    template: NativeRoomTemplate = {
                        id: roomIdentity(reference),
                        name: newer ? tr('replacement.newVersion', {room: record.document.name}) : record.document.name,
                        kind: this.editorCommands.isStartRoom(prepared.room, this.doc.nativeTemplates) ? 'entry' : 'room',
                        room: prepared.room
                    };
                if (!this.editorCommands.savedReplacementUsable(original, roomId, prepared.room)) continue;
                saved.set(template.id, prepared);
                if (candidate(template)) templates.push(template);
            }
            await chooseRoomReplacement({
                signal: controller.signal,
                project: original,
                roomId,
                selectedId,
                templates,
                batchTemplates: [
                    ...this.doc.nativeTemplates.filter(template => template.kind === 'entry' || roomExpansionCandidate(template)),
                    ...Array.from(
                        saved,
                        ([id, value]): NativeRoomTemplate => ({
                            id,
                            name: value.room.name,
                            kind: this.editorCommands.isStartRoom(value.room, this.doc.nativeTemplates) ? 'entry' : 'room',
                            room: value.room
                        })
                    )
                ],
                profileOf: this.doc.roomProfile,
                prepare: async template => {
                    const savedRoom = saved.get(template.id);
                    if (savedRoom) {
                        const sources = await this.doc.roomSources(),
                            base = await trustedRoomSnapshot(sources, savedRoom.roomLibrary),
                            library = roomCatalog(savedRoom.roomLibrary, base);
                        for (const value of [...savedRoom.roomLibrary.rooms, ...savedRoom.roomLibrary.resources])
                            library.assertResourceAvailable(value.resource.reference, 'preview');
                        if (!current()) throw abortError();
                        return savedRoom;
                    }
                    const sources = await this.doc.roomSources();
                    if (!current()) throw abortError();
                    const native = this.doc.nativeTemplates.find(row => row.id === template.id);
                    if (!native) throw Error(tr('entryUnavailable'));
                    const prepared = await nativeMapRoom(native, room.zoneId, sources);
                    if (!current()) throw abortError();
                    return prepared;
                },
                commit: (template, prepared, choice, follow) => {
                    if (committed || !current()) return false;
                    const candidate = this.editorCommands.applyRoomReplacement(
                        this.doc.project!,
                        roomId,
                        prepared,
                        template,
                        this.doc.roomProfile,
                        choice,
                        this.doc.rundown!.roomLibrary,
                        follow
                    );
                    if (!current()) return false;
                    // Set before change emits, so our own successful transaction cannot cancel itself.
                    committed = true;
                    const ok = this.change(project => Object.assign(project, candidate), {roomLibrary: prepared.roomLibrary});
                    if (!ok) committed = false;
                    return ok;
                },
                upgrade: (template, prepared) => {
                    if (committed || !current()) return false;
                    const before = this.doc.project!,
                        result = this.editorCommands.applyRoomUpgrade(before, roomId, prepared, template, this.doc.roomProfile, this.doc.rundown!.roomLibrary);
                    if (!current()) return false;
                    committed = true;
                    const ok = this.change(project => Object.assign(project, result.project), {roomLibrary: prepared.roomLibrary});
                    if (!ok) committed = false;
                    else if (result.released.length)
                        this.message('replacement.upgradeReleased', {
                            connections: this.editorCommands.replacementProblemTexts(before, roomId, result.released, this.doc.roomProfile).join(' ')
                        });
                    return ok;
                },
                commitBatch: (changes, mappings) => {
                    if (committed || !current()) return false;
                    const library = this.doc.rundown!.roomLibrary,
                        candidate = this.editorCommands.applyRoomBatchReplacement(this.doc.project!, changes, this.doc.roomProfile, mappings, library);
                    const closure = changes.reduce((merged, row) => mergeRoomArchives(merged, row.prepared.roomLibrary), library!);
                    if (!current()) return false;
                    committed = true;
                    const ok = this.change(project => Object.assign(project, candidate), {roomLibrary: closure});
                    if (!ok) committed = false;
                    return ok;
                },
                select: selection => {
                    cancel();
                    void this.setSelection(selection);
                }
            });
            return committed;
        } catch (error) {
            if (!controller.signal.aborted && !this.closed) this.report(error);
            return false;
        } finally {
            stop();
            this.signal.removeEventListener('abort', cancel);
            controller.abort();
            if (this.roomReplacement === controller) this.roomReplacement = null;
        }
    };
    /** 「升级到最新版本」：自建房在房间库里有更新的版本时，打开替换弹窗并选中那个版本；已是最新就说一声。
     *  `documentId` 是从房间工坊改完回来时那间房在库里的 id（地图这份被复制成新房间改时与原 id 不同）。 */
    upgradeRoomVersion = async (roomId: string, documentId?: string): Promise<boolean> => {
        const rundown = this.doc.rundown,
            reference = this.doc.project?.rooms.find(row => row.id === roomId)?.reference;
        if (!rundown || !reference) return false;
        const archive = mergeRoomArchives(rundown.roomLibrary!, await this.doc.localRoomSnapshot()),
            head = archive.heads.find(row => row.id === (documentId ?? reference.id));
        if (this.closed) return false;
        if (!head || roomIdentity(head) === roomIdentity(reference)) {
            this.message('replacement.upToDate');
            return false;
        }
        return this.replaceRoomTemplate(roomId, roomIdentity(head));
    };
    /** 「在房间工坊中编辑」：改的是地图里这份房间（放入即复制，地图存的是放入时那一版），不是别的地图也在用的那份。
     *  这一版放进房间工坊打开（`roomForWorkshop`）；改完从房间工坊回来时，地图带着 `roomEdit` 打开升级弹窗，作者点了才换上新版本。 */
    editRoomInWorkshop = async (roomId: string): Promise<boolean> => {
        const rundown = this.doc.rundown,
            documentId = this.doc.documentId,
            expeditionId = this.doc.expeditionId,
            reference = this.doc.project?.rooms.find(row => row.id === roomId)?.reference;
        if (this.closed || !rundown?.roomLibrary || !reference || !documentId || !expeditionId) return false;
        const record = rundown.roomLibrary.rooms.find(row => roomIdentity(row.reference) === roomIdentity(reference));
        if (!record) {
            this.message('roomWorkshopMissing');
            return false;
        }
        try {
            const opened = await this.doc.roomForWorkshop(record, portableRoomArchive(rundown.roomLibrary, [reference]));
            if (this.closed) return false;
            if (opened.separate) notify(tr('roomWorkshopSeparate', {room: record.document.name}), {type: 'info', id: 'map-room-workshop'});
            const back = new URL(mapLocationUrl('editor', documentId, expeditionId), location.origin);
            back.searchParams.set('roomEdit', roomId);
            back.searchParams.set('roomDocument', opened.id);
            const target = new URLSearchParams({document: opened.id, return: back.pathname + back.search});
            await this.host.navigate('/room-editor?' + target);
            return true;
        } catch (error) {
            this.report(error);
            return false;
        }
    };
    /** 平面图上能把这间房换去的区域。 */
    zoneMoveTargets = (roomId: string): string[] => {
        const grid = this.doc.grid();
        return grid ? this.editorCommands.zoneMoveTargets(grid, roomId, this.doc.roomProfile) : [];
    };
    /** 换区域前先把推出来的格位落定，房间不会因为换区域而在网格上挪位。 */
    moveRoomToZone = (roomId: string, zoneId: string): boolean =>
        this.command('room.moveToZone', {room: roomId, zone: zoneId}, {select: {id: roomId, type: 'room', roomId}});
    /** 结构图的「改挂」：把房间（连同它后面的房间）接到另一扇空门洞上，门洞要在 `startRoomDrag` 给出的能接列表里。 */
    reattachRoom = (drag: RoomDrag, roomId: string, doorwayId: string): boolean => {
        const snap = drag.attach(roomId, doorwayId);
        if (!snap) {
            this.message('exitZoneNotAllowed');
            return false;
        }
        return this.moveRoom(drag, {tile: snap.tile, connection: snap.connection});
    };
    /** 换一个门洞接：预览读这份，提交走同一条命令。 */
    entryDoorwayPreview = (roomId: string, doorwayId: string) => {
        const grid = this.doc.grid();
        return grid ? this.editorCommands.swapEntryDoorway(grid, roomId, doorwayId, this.doc.roomProfile) : null;
    };
    setEntryDoorway = (roomId: string, doorwayId: string): boolean =>
        this.command('room.setEntryDoorway', {room: roomId, doorway: doorwayId}, {select: {id: roomId, type: 'room', roomId}});
    /** 区名：只给作者自己看的名字，结构图的区卡片写在区号后面；清空就只剩区号。 */
    renameZone = (zoneId: string, name: string): boolean => this.command('zone.rename', {zone: zoneId, name});
    /** 结构图上拖过的区卡片位置（`MapZone.graphAt`）：只给这张图用，随作品保存、可撤销。 */
    setZoneGraphAt = (zoneId: string, at: {x: number; y: number}): boolean =>
        this.change(project => {
            const zone = project.zones.find(row => row.id === zoneId);
            if (zone) zone.graphAt = {x: Math.round(at.x), y: Math.round(at.y)};
        });
    /** 「恢复自动排布」：去掉这一关所有区卡片的拖动位置，一次撤销整体恢复。 */
    resetGraphLayout = (): boolean =>
        this.change(project => {
            for (const zone of project.zones) delete zone.graphAt;
        });
    /** 一对对齐洞口：封住（默认，不存行）或连成回环（无门 / 弱门）。网格上已经对不上的旧行一起去掉。 */
    setRoomLink = (pair: Pick<RoomLinkCandidate, 'a' | 'b'>, choice: RoomLinkChoice): boolean => {
        const grid = this.doc.grid();
        if (!grid) return false;
        const aligned = new Set(alignedDoorwayPairs(grid, this.doc.roomProfile).map(([a, b]) => roomLinkId(a, b)));
        return this.change(project => setRoomLink(project, pair, choice, aligned));
    };
    /** 换连接方式：在分离的副本上做真实转换，再作为一次编辑提交。切出、并回区域都直接生效，
     *  通知里列出并回时撤掉的门、钥匙和行为，一次撤销整体恢复。 */
    private doorKindPending = false;
    /** 这间房进来的门洞能不能换成这种门（门洞取得到这种门的原版装配）；属性面板只放行能换的门型。 */
    doorKindFits = (roomId: string, kind: ChangeableDoorKind): boolean => {
        const grid = this.doc.grid(),
            room = grid?.rooms.find(row => row.id === roomId);
        return !!grid && !!room && (room.connection?.kind === kind || !!this.editorCommands.connectionWithKind(grid, room, kind, this.doc.roomProfile));
    };
    setDoorKind = async (roomId: string, kind: ChangeableDoorKind): Promise<boolean> => {
        if (this.doorKindPending) return false;
        const original = this.doc.project,
            rundown = this.doc.rundown;
        if (this.closed || !original || !rundown) return false;
        const room = original.rooms.find(row => row.id === roomId);
        if (room?.connection?.kind === kind) return false;
        this.doorKindPending = true;
        try {
            const defaults = await this.newZoneDefaults();
            const candidate = deepCopyForgeJson(original),
                tiles = new Map((this.doc.grid()?.rooms ?? []).map(row => [row.id, row.tile]));
            for (const row of candidate.rooms) if (!row.tile && tiles.get(row.id)) row.tile = tiles.get(row.id);
            const change = this.editorCommands.setConnectionKind(candidate, roomId, kind, this.doc.roomProfile, {
                doorName: tr('doorLabel', {n: original.doors.length + 1}),
                defaults
            });
            this.assertProject(candidate);
            persistMapProject(candidate, rundown.roomLibrary);
            const removed = <T extends {id: string}>(before: readonly T[], after: readonly T[]): T[] => {
                const kept = new Set(after.map(row => row.id));
                return before.filter(row => !kept.has(row.id));
            };
            const doors = removed(original.doors, candidate.doors),
                mounts = removed(original.mounts ?? [], candidate.mounts ?? []).length,
                keys =
                    removed(original.pickups, candidate.pickups).length +
                    removed(
                        original.rooms.flatMap(row => (row.fixedItems ?? []).filter(item => item.kind === 'door-key')),
                        candidate.rooms.flatMap(row => (row.fixedItems ?? []).filter(item => item.kind === 'door-key'))
                    ).length;
            const parts = [
                ...doors.map(door => tr('zoneMergedDoor', {door: door.name || tr('selectiondoor')})),
                keys ? tr('zoneMergedKeys', {count: keys}) : '',
                mounts ? tr('zoneMergeConfirmMounts', {count: mounts}) : ''
            ].filter(Boolean);
            // 在门洞上换门型时留在这个门洞上，接着就能改门的大小；切出或并回区域时回到房间。
            const current = this.sel.selection,
                keep = change.outcome === 'kind' && current?.type === 'connector' && current.roomId === roomId ? current : null;
            const run = () => this.change(project => Object.assign(project, candidate), {select: keep ?? {id: roomId, type: 'room', roomId}});
            if (change.outcome === 'kind') return run();
            const zone = zoneTitle(candidate, change.zoneId),
                label =
                    change.outcome === 'split'
                        ? tr('zoneSplitDone', {zone})
                        : tr('zoneMergedDone', {zone}) +
                          (parts.length ? tr('zoneMergedRemoved', {list: parts.join(tr('listSeparator'))}) : '') +
                          (change.kept.length ? tr('zoneMergedKept', {zone, list: change.kept.map(keptZoneSettingText).join(tr('listSeparator'))}) : '');
            return this.undoableDelete(label, run);
        } catch (error) {
            this.report(error);
            return false;
        } finally {
            this.doorKindPending = false;
        }
    };
    /** 问题层的修复：把这些房间的格位清掉，按生成规则重新找第一个能接上的格（一次可撤销的编辑）。 */
    retileRooms = (ids: readonly string[]): void => {
        let missing: string[] = [];
        const tiles = new Map((this.doc.grid()?.rooms ?? []).map(row => [row.id, row.tile]));
        if (
            !this.change(project => {
                for (const room of project.rooms) if (!room.tile && tiles.get(room.id) && !ids.includes(room.id)) room.tile = tiles.get(room.id);
                for (const room of project.rooms) if (ids.includes(room.id)) delete room.tile;
                missing = this.editorCommands.placeMissingRooms(project, this.doc.roomProfile);
            })
        )
            return;
        if (missing.length) this.message('tilesUnplaced', {rooms: this.roomNames(missing)});
    };
    /** 框选删除：一次可撤销的编辑；电梯不在可删之列。 */
    removeRooms = (ids: readonly string[]): void => {
        const original = this.doc.project!,
            rooms = ids.filter(id => id !== original.entryRoomId && original.rooms.some(room => room.id === id));
        if (!rooms.length) return;
        if (rooms.length === 1) {
            this.removeRoom(rooms[0]);
            return;
        }
        this.removeRoomsConfirmed(rooms, tr('roomsDeleted', {count: rooms.length}));
    };
    /** 删房间：有波次在里面出怪就直接说明删不掉；有影响先请作者确认（可把引用换到另一个同类对象上；删空了某个区时可勾选同时删掉它），
     *  确认期间作品变了就不删；作者确认过的影响随命令带上，删房和删空区同一批、一笔撤销。 */
    private removeRoomsConfirmed(rooms: string[], label: string): void {
        const project = this.doc.project!,
            commands = this.editorCommands,
            refusal = commands.roomDeleteRefusal(project, rooms);
        if (refusal) {
            this.report(Error(refusal));
            return;
        }
        const empty = commands.zonesLeftEmpty(project, rooms),
            impact = (replaceWith?: string) => commands.roomsDeleteImpact(project, rooms, replaceWith);
        const remove = ({choice, option}: ConfirmState = {choice: '', option: false}) => {
            const replaceWith = choice || undefined;
            this.undoableDelete(label, () =>
                this.batch(() => {
                    this.command('room.remove', {rooms, ...(replaceWith ? {replaceWith} : {}), confirm: impactCodes(impact(replaceWith))});
                    for (const step of commands.emptyZoneSteps(project, rooms, replaceWith, option ? empty : [])) this.command(step.command, step.args);
                })
            );
        };
        if (!impact().length && !empty.length) {
            remove();
            return;
        }
        const zones = empty.map(id => zoneNamedTitle(project, id)).join('、');
        this.confirmDelete(
            // 空区这句放最前：清单长了会滚动，勾选框旁边要先看到它。
            ({choice}) => [...(zones ? [t('mapAdd.deleteZoneEmpty', {zone: zones})] : []), impactText(impact(choice || undefined))].filter(Boolean).join('\n'),
            remove,
            undefined,
            {
                ...commands.replacementChoice(project, {type: 'room', id: rooms[0]}, rooms),
                ...(zones ? {option: {label: t('mapAdd.deleteZoneToo', {zone: zones})}} : {})
            }
        );
    }
    /** 删除前请作者确认；确认期间作品变了（或 `current` 不再成立）就不删，只报「工程已变」。`extra` 是确认窗里的替换下拉与勾选框。 */
    private confirmDelete(
        message: ConfirmOptions['message'],
        remove: (state: ConfirmState) => void,
        current: () => boolean = () => true,
        extra: Pick<ConfirmOptions, 'choice' | 'option'> = {}
    ): void {
        const revision = this.doc.revision,
            documentId = this.doc.documentId,
            expeditionId = this.doc.expeditionId;
        void confirmWith({title: t('mapAdd.deleteTitle'), message, confirmLabel: tr('delete'), danger: true, ...extra}).then(state => {
            if (!state) return;
            if (this.closed || this.doc.documentId !== documentId || this.doc.expeditionId !== expeditionId || this.doc.revision !== revision || !current()) {
                this.report(Error(tr('changedProject')));
                return;
            }
            remove(state);
        });
    }

    /** 多选的批量命令能作用到哪几项（`keys` 是外壳的选中，`encodeSelection` 的写法）：能删的、能各复制一份的，
     *  做不了的项原样留下。删除规则与 Delete 键相同（电梯房间不删）；复制不含房间（复制房间要选接到哪个出口，一次一间）
     *  与唯一对象（任务物、钥匙卡），放置模型是某个交互装置的外观时随装置复制。 */
    selectionBatch = (keys: readonly string[]): {deletable: MapSelection[]; duplicable: MapSelection[]} => {
        const project = this.doc.project;
        if (!project) return {deletable: [], duplicable: []};
        const rows = [...new Set(keys)].flatMap(key => {
            const value = decodeSelection(key);
            return value ? [value] : [];
        });
        const exists = (value: MapSelection) =>
            value.type === 'room'
                ? project.rooms.some(room => room.id === value.id)
                : value.type === 'enemy-budget'
                  ? project.zones.some(zone => zone.enemies.some(row => row.id === value.id))
                  : value.type === 'system-object'
                    ? !!project.systemObjects?.some(row => row.id === value.id)
                    : value.type === 'enemy'
                      ? project.rooms.some(room => room.enemySpawns.some(row => row.id === value.id))
                      : value.type === 'fixed-item'
                        ? project.rooms.some(room => room.fixedItems?.some(row => row.id === value.id))
                        : value.type === 'dimension-landing'
                          ? project.rooms.some(room => room.dimensionLandings?.some(row => row.id === value.id))
                          : value.type === 'trigger-zone'
                            ? !!project.triggerZones?.some(row => row.id === value.id)
                            : value.type === 'interaction-point'
                              ? !!project.interactionPoints?.some(row => row.id === value.id)
                              : value.type === 'model' && !!project.placedModels?.some(row => row.id === value.id);
        const appearanceOf = (id: string) => (project.interactionPoints ?? []).filter(point => point.appearance?.placedModelId === id);
        // 外观模型属于某个交互装置时按装置算（和单选一致）；被多个装置共用的外观模型批量命令不碰，免得留下悬空外观。
        const deviceOf = (value: MapSelection): MapSelection[] => {
            if (value.type !== 'model') return [value];
            const linked = appearanceOf(value.id);
            return linked.length > 1 ? [] : linked.length === 1 ? [{id: linked[0].id, type: 'interaction-point', roomId: linked[0].roomId}] : [value];
        };
        const deletable = rows
            .flatMap(deviceOf)
            .filter((value, index, all) => all.findIndex(row => row.type === value.type && row.id === value.id) === index)
            .filter(value => DELETABLE_SELECTIONS.includes(value.type) && value.id !== project.entryRoomId && exists(value));
        const duplicable = rows
            .flatMap((value): MapSelection[] => {
                if (value.type === 'model') {
                    const linked = deviceOf(value);
                    if (linked[0] !== value) return linked;
                }
                if (value.type === 'enemy-budget') {
                    const zone = project.zones.find(row => row.enemies.some(enemy => enemy.id === value.id));
                    return zone ? [{...value, zoneId: zone.id}] : [];
                }
                return value.type !== 'trigger-zone' && value.type !== 'room' && this.editorCommands.objectCanCopy(project, value) ? [value] : [];
            })
            .filter((value, index, all) => all.findIndex(row => row.type === value.type && row.id === value.id) === index);
        return {deletable, duplicable};
    };
    /** 删除多个选中：只删 `selectionBatch` 里能删的那几项；有外部影响时确认一次（合并列出），整次一笔撤销、一条撤销提示。
     *  交互装置只删交互、保留外观模型（与 Delete 键一致）。返回 true 表示已开始（含等待确认）。 */
    deleteSelections = (keys: readonly string[]): boolean => {
        const original = this.doc.project,
            rows = this.selectionBatch(keys).deletable;
        if (!original || !rows.length) return false;
        const refusal = this.editorCommands.roomDeleteRefusal(
            original,
            rows.filter(value => value.type === 'room').map(value => value.id)
        );
        if (refusal) {
            this.report(Error(refusal));
            return false;
        }
        const remove = () =>
            this.undoableDelete(tr('deletedCount', {count: rows.length}), () =>
                this.change(project =>
                    this.editorCommands.removeWithMountedHosts(project, () => {
                        // 先删房间里的东西，再删房间：同时选了房间和它里面的东西时不会找不到。
                        for (const value of rows)
                            switch (value.type) {
                                case 'system-object':
                                    project.systemObjects = (project.systemObjects ?? []).filter(row => row.id !== value.id);
                                    if (!project.systemObjects.length) delete project.systemObjects;
                                    break;
                                case 'enemy-budget':
                                    for (const zone of project.zones) zone.enemies = zone.enemies.filter(enemy => enemy.id !== value.id);
                                    break;
                                case 'enemy':
                                    for (const room of project.rooms) room.enemySpawns = room.enemySpawns.filter(enemy => enemy.id !== value.id);
                                    break;
                                case 'fixed-item':
                                    if (project.rooms.some(room => room.fixedItems?.some(item => item.id === value.id)))
                                        this.editorCommands.removeFixedItem(project, value.id);
                                    break;
                                case 'dimension-landing':
                                    this.editorCommands.removeDimensionLanding(project, value.id);
                                    break;
                                case 'trigger-zone':
                                    project.triggerZones = (project.triggerZones ?? []).filter(row => row.id !== value.id);
                                    break;
                                case 'interaction-point':
                                    if (project.interactionPoints?.some(row => row.id === value.id))
                                        this.editorCommands.removeInteractionDeviceInto(project, value.id, 'keep');
                                    break;
                                case 'model':
                                    project.placedModels = (project.placedModels ?? []).filter(row => row.id !== value.id);
                                    break;
                            }
                        for (const value of rows)
                            if (value.type === 'room' && project.rooms.some(room => room.id === value.id)) this.editorCommands.removeMapRoom(project, value.id);
                    })
                )
            );
        const impact = uniqueImpact(rows.flatMap(value => this.editorCommands.objectDeleteImpact(original, value)));
        if (!impact.length) return remove();
        this.confirmDelete(impactText(impact) + '\n' + t('mapAdd.deleteReferenceHelp'), remove);
        return true;
    };
    /** 各复制一份：原地复制（同一房间、同一位置），整次一笔撤销。只复制 `selectionBatch` 里能复制的那几项。
     *  返回副本的选中键，调用方用外壳的 `select(keys)` 把副本全部选上；什么都没复制是空数组。 */
    duplicateSelections = (keys: readonly string[]): string[] => {
        const rows = this.selectionBatch(keys).duplicable;
        if (!rows.length) return [];
        const copies: MapSelection[] = [],
            select: MapSelection = {id: '', type: rows[0].type};
        const written = this.change(
            project => {
                copies.length = 0;
                for (const value of rows) {
                    const copy = this.editorCommands.duplicateMapObject(project, value as Parameters<typeof this.editorCommands.duplicateMapObject>[1]);
                    if (!copy) throw Error(t('mapShell.place.noDuplicate'));
                    copies.push(copy);
                }
                Object.assign(select, copies.at(-1));
            },
            {select}
        );
        return written ? copies.map(encodeSelection) : [];
    };
    setDoorCondition = (doorId: string, kind: string): boolean => this.command('door.setCondition', {door: doorId, condition: kind});
    /** 平面图目标图标上的就地编辑：换类型与数量字段，各是一次可撤销修改。 */
    setObjectiveType = (context: ObjectiveContext, type: ChainedObjectiveType): boolean =>
        this.command('objective.setType', {layer: context.layer, ...(context.chainId ? {chain: context.chainId} : {}), type});
    setObjectiveCount = (context: ObjectiveContext, field: string, value: number): boolean =>
        this.change(project => this.editorCommands.setObjectiveCount(project, context, field, value));
    /** 新建区域时带进去的终端与补给要读原版数据：和作者手放终端、补给读的是同一份。 */
    private newZoneDefaults = async (): Promise<NativeGameData> => (await this.doc.native!.context()).data;
    /** 选择器「我的房间」一栏的候选：复制来的那份模板，或这份 Rundown 存档里的房间加本机房间库（带卡片截图）。
     *  `captureUrls` 是给截图开的地址，选择器关掉时要收回。 */
    private roomPickerCandidates = async (copy: {id: string; name: string; project: MapProject} | null, archive: RoomLibraryArchive) => {
        const saved: RoomPickerTemplate[] = [],
            captureUrls: string[] = [],
            localIds = new Map<string, string>(),
            archivedRefs = new Map<string, RoomLibraryArchive['heads'][number]>();
        if (copy) saved.push({...copy, kind: 'room'});
        else {
            const localHeads = await this.doc.localRoomHeads(),
                localNames = new Set(localHeads.map(entry => entry.id));
            // 房间工坊离开时截的卡片图（和房间首页同一份）；还没截过的房间显示占位。
            const captures = await workCaptures.list('room').catch((): ReadonlyMap<string, Blob> => new Map());
            for (const reference of archive.heads) {
                if (localNames.has(reference.id)) continue;
                const record = archive.rooms.find(row => roomIdentity(row.reference) === roomIdentity(reference));
                if (!record) continue;
                const id = roomIdentity(reference);
                archivedRefs.set(id, reference);
                saved.push({id, name: record.document.name, kind: 'room', pending: true, thumbnail: record.document.native?.thumbnail ?? null});
            }
            for (const entry of localHeads) {
                const id = 'local:' + entry.id;
                localIds.set(id, entry.id);
                const image = captures.get(entry.id),
                    url = image ? URL.createObjectURL(image) : null;
                if (url) captureUrls.push(url);
                saved.push({
                    id,
                    name: entry.name,
                    kind: 'room',
                    pending: !entry.unreadable,
                    thumbnail: url,
                    ...(entry.unreadable ? {unavailable: entry.unreadable} : {})
                });
            }
        }
        return {saved, captureUrls, localIds, archivedRefs};
    };
    /** 一次准备一个候选：严格引用的实例加它需要的闭包；准备好的与进行中的都复用。 */
    private roomPreparer = (
        archive: RoomLibraryArchive,
        sources: RoomSourceContext,
        picked: {localIds: ReadonlyMap<string, string>; archivedRefs: ReadonlyMap<string, RoomLibraryArchive['heads'][number]>}
    ): ((template: RoomPickerTemplate) => Promise<MapRoomPreparation>) => {
        const availableRoomArchive = (candidate: RoomLibraryArchive, references: RoomLibraryArchive['heads']) =>
            this.editorCommands.availableRoomArchive(sources, candidate, references);
        /** 一间库房间做成只含它的临时工程：闭包取自 `candidate`。 */
        const roomSource = async (
            record: RoomLibraryArchive['rooms'][number],
            candidate: RoomLibraryArchive,
            reference: RoomLibraryArchive['heads'][number]
        ) => {
            const closure = await availableRoomArchive(candidate, [reference]),
                source = createMapProject();
            source.rooms = [instantiateRoom(record, closure, source.zones[0].id)];
            source.entryRoomId = source.rooms[0].id;
            source.extraction = null;
            source.roomLibrary = closure;
            return source;
        };
        const prepared = new Map<string, Promise<MapRoomPreparation>>();
        return (template: RoomPickerTemplate): Promise<MapRoomPreparation> => {
            const pending = prepared.get(template.id);
            if (pending) return pending;
            const preparation = (async (): Promise<MapRoomPreparation> => {
                if (template.unavailable) throw Error(template.unavailable);
                const localId = picked.localIds.get(template.id);
                let loadedSource: MapProject | undefined;
                if (localId && template.pending) {
                    const local = await this.doc.localRoomSnapshotOne(localId),
                        reference = local.heads.find(row => row.id === localId);
                    const record = reference && local.rooms.find(row => roomIdentity(row.reference) === roomIdentity(reference));
                    if (!record || !reference) throw Error('Room library head is missing: ' + localId);
                    loadedSource = await roomSource(record, mergeRoomArchives(archive, local), reference);
                } else if (template.pending) {
                    const reference = picked.archivedRefs.get(template.id);
                    if (!reference) throw Error('Room library head is missing: ' + template.id);
                    const record = archive.rooms.find(row => roomIdentity(row.reference) === roomIdentity(reference));
                    if (!record) throw Error('Room library head is missing: ' + template.id);
                    loadedSource = await roomSource(record, archive, reference);
                }
                if (!loadedSource && !template.project) {
                    // 原版房间：与 `room.add` 准备的是同一份模板工程。
                    const nativeTemplate = this.doc.nativeTemplates.find(entry => entry.id === template.id);
                    if (!nativeTemplate) throw Error(tr('entryUnavailable'));
                    return this.editorCommands.prepareNativeRoomSource(nativeTemplate, archive, sources, this.doc.nativeTemplates);
                }
                // 复制的房间：与 `room.duplicate` 准备的是同一份。
                if (!loadedSource) return this.editorCommands.prepareCopiedRoomSource(template.project!, archive, sources, this.doc.nativeTemplates);
                const source: MapProject = deepCopyForgeJson(loadedSource);
                if (source.rooms.some(room => this.editorCommands.isStartRoom(room, this.doc.nativeTemplates))) throw Error(tr('entryOnlyOnce'));
                const closure = loadedSource.roomLibrary!;
                persistMapProject(source, closure);
                template.project = loadedSource;
                template.pending = false;
                return {source, closure};
            })();
            prepared.set(template.id, preparation);
            // 失败随 preparation 返回给调用方；这里只清缓存，下次重新准备
            void evictOnFailure(preparation, () => {
                if (prepared.get(template.id) === preparation) prepared.delete(template.id);
            });
            return preparation;
        };
    };
    /** 落位：把选择器确认的那次放置原样提交进工程（预览与提交共用同一份候选），返回放下的房间。 */
    private placePickedRoom = (
        source: MapProject,
        closure: RoomLibraryArchive,
        placement: RoomPlacement,
        doorKind: MapRoomConnection['kind'] | null | undefined,
        from: {roomId: string; doorwayId: string} | null,
        defaults: NativeGameData
    ): MapRoom | undefined => {
        const placed = placement.project.rooms.find((room: MapRoom) => room.id === placement.roomId);
        if (!placed?.reference) throw Error('The placement preview has no room reference, so it cannot be saved.');
        const nextSelection: MapSelection = {id: '', type: 'room', roomId: ''};
        // 预览与提交共用同一份候选：提交的正是作者确认的那次放置；作品是否变过由调用处先核对。
        const added = this.change(
            project => {
                if (from && doorKind === 'bulkhead') {
                    // 隔离门不接在这一层的网格上：新目标层和它的根区域一起建出来，模板并进那个根区域。
                    this.editorCommands.placeMissingRooms(project, this.doc.roomProfile);
                    nextSelection.id = nextSelection.roomId = this.editorCommands.attachObjectiveLayerRoom(
                        project,
                        source,
                        this.doc.roomProfile,
                        from,
                        defaults
                    ).entryRoomId;
                    return;
                }
                Object.assign(project, deepCopyForgeJson(placement.project));
                nextSelection.id = nextSelection.roomId = placement.roomId;
                if (from && !doorKind) throw Error(tr('chooseDoorKind'));
                // The picker already resolved sockets, height and assembly in the reviewed preview.
            },
            {select: nextSelection, frame: true, roomLibrary: closure}
        );
        if (!added) throw Error(this.lastError ? tr(this.lastError.key, this.lastError.params) : tr('changedProject'));
        this.inspect();
        return this.doc.project?.rooms.find(room => room.id === nextSelection.roomId);
    };
    /** 加一间房：打开房间选择器（原版扩展、我的房间库、社区房间）。`from` 是平面图上点的出口；`newZone` 让弹窗一打开就是
     *  「新子区域」，`zoneId` 是它的父区域。 */
    addRoomFromLibrary = async ({
        zoneId: targetZone = null,
        copy = null,
        from = null,
        newZone = false,
        role = '',
        doorKind = null,
        after = null
    }: {
        zoneId?: string | null;
        copy?: {id: string; name: string; project: MapProject} | null;
        from?: {roomId: string; doorwayId: string} | null;
        newZone?: boolean;
        role?: RoomRole;
        doorKind?: MapRoomConnection['kind'] | null;
        /** 「添加并继续接」：上一间用的门型、模板和门洞，这一间先按同样的来。 */
        after?: {doorKind: MapRoomConnection['kind'] | null; templateId: string; doorwayId: string | null} | null;
    } = {}): Promise<void> => {
        if (this.view.roomTool || !this.doc.drafts.commitAll().ok) return;
        try {
            if (!this.doc.project) {
                this.message('noExpeditions');
                return;
            }
            const original = this.doc.project,
                explicitRoom = from ? original.rooms.find(room => room.id === from.roomId) : undefined;
            const placementZone = targetZone ?? explicitRoom?.zoneId ?? this.sel.zoneId;
            if (!original.rooms.length && !this.dimensionId) {
                this.replaceEntry();
                return;
            }
            // 区域上的操作不能继承另一个区域里还选着的房间。
            const target = original.zones.find(zone => zone.id === placementZone),
                resolved = this.doc.grid();
            const candidates = [...original.rooms]
                .reverse()
                .filter(
                    room => room.zoneId === placementZone || (!original.rooms.some(row => row.zoneId === placementZone) && room.zoneId === target?.parentZoneId)
                );
            const sourceRoom =
                explicitRoom ??
                candidates.find(room => {
                    const cell = resolved?.rooms.find(row => row.id === room.id);
                    return (
                        !!resolved &&
                        !!cell &&
                        this.editorCommands.roomExitStates(resolved, cell, this.doc.roomProfile).exits.some(exit => exit.state === 'free')
                    );
                }) ??
                candidates[0];
            const sources = await this.doc.roomSources();
            const defaults = await this.newZoneDefaults();
            const rundownLibrary = this.doc.rundown?.roomLibrary;
            if (!rundownLibrary) throw Error(tr('projectMissing'));
            const archive = rundownLibrary;
            if (!sameEdition(this.doc.project, original)) throw Error(tr('changedProject'));
            // 选择器卡片上的「能不能连上」与提交读同一条网格判定。
            const grid = this.doc.grid() ?? original,
                verdicts = new Map<string, AttachVerdict | null>();
            // 点的那个出口自己的事实（门洞、地形、朝向）：弹窗顶上写“从哪里接”，拒绝原因写“这里是什么”。
            const exitRoom = from ? grid.rooms.find(room => room.id === from.roomId) : undefined,
                exitProfile = exitRoom ? this.doc.roomProfile(exitRoom) : null;
            const exitSizes = from ? doorwayOpenings(exitProfile?.doors.find(door => door.id === from.doorwayId)) : [],
                exitTerrain = exitProfile?.facts?.complexClass ?? null;
            const exitSide =
                exitRoom && from
                    ? (this.editorCommands.roomExitStates(grid, exitRoom, this.doc.roomProfile).exits.find(row => row.exit.doorway.id === from.doorwayId)?.exit
                          .side ?? null)
                    : null;
            const attachVerdict = (
                template: RoomPickerTemplate,
                zoneId: string,
                doorKind: MapRoomConnection['kind'] | null,
                doorDrop = 0
            ): AttachVerdict | null => {
                if (template.pending) return null;
                const key = template.id + '\n' + zoneId + '\n' + (doorKind ?? '') + '\n' + doorDrop;
                if (verdicts.has(key)) return verdicts.get(key)!;
                const anchor = template.project?.rooms.find(room => room.id === template.project!.entryRoomId) ?? template.project?.rooms[0];
                const native = anchor ? undefined : this.doc.nativeTemplates.find(entry => entry.id === template.id);
                const profile = anchor ? this.doc.roomProfile(anchor) : native ? this.editorCommands.roomDoorProfile(native) : null;
                let verdict: AttachVerdict | null = null;
                const candidates = this.editorCommands.attachSources(grid, zoneId);
                if (profile && !template.unavailable && (candidates || from)) {
                    const sources = (candidates ?? []).filter(room => !from || room.id === from.roomId);
                    // 高差是门到门：点了出口时，新房间的每个门洞都放在出口门洞高度加这个差上（与 room.add 同一份）。
                    const candidate = attachCandidateProfile(grid, from ?? null, profile, doorDrop, this.doc.roomProfile);
                    const {fits, reason} =
                        !from && !doorKind
                            ? this.editorCommands.automaticExitFits(grid, sources, zoneId, candidate, this.doc.roomProfile)
                            : from && !sources.length
                              ? {fits: [], reason: 'exit-not-in-zone'}
                              : this.editorCommands.exitFits(grid, sources, candidate, this.doc.roomProfile, from?.doorwayId, doorKind ?? undefined);
                    const exits = roomExits(profile).doors;
                    const fitDoorways = new Map<string, string | null>();
                    for (const {fit} of fits) {
                        if (!fitDoorways.has(fit.doorwayId)) fitDoorways.set(fit.doorwayId, fit.doorSize);
                    }
                    const left = new Map<string, number>();
                    const exitsLeft = (doorwayId: string) => {
                        if (!left.has(doorwayId))
                            left.set(
                                doorwayId,
                                this.editorCommands.exitsLeftAfter(
                                    grid,
                                    profile,
                                    candidate,
                                    fits.find(row => row.fit.doorwayId === doorwayId)!,
                                    this.doc.roomProfile
                                )
                            );
                        return left.get(doorwayId)!;
                    };
                    verdict = {
                        reason,
                        fitDoorways,
                        exitsLeft,
                        doorways: exits.length,
                        total: profile.doors.length || (exits.length ? null : 0),
                        exitSizes,
                        sizes: [...new Set(exits.flatMap(door => doorwayOpenings(door)))],
                        profile
                    };
                }
                verdicts.set(key, verdict);
                return verdict;
            };
            let createdLayer: 1 | 2 | null = null,
                next: {roomId: string; templateId: string; doorKind: MapRoomConnection['kind'] | null; doorwayId: string | null} | null = null,
                chosenDoorKind = doorKind;
            const rootOnly = this.editorCommands.dimensionRootPending(original, placementZone),
                siteOnly = rootOnly && this.editorCommands.staticDimensionZone(original, placementZone);
            const picked = await this.roomPickerCandidates(copy, archive);
            try {
                if (!sameEdition(this.doc.project, original)) throw Error(tr('changedProject'));
                const prepareTemplate = this.roomPreparer(archive, sources, picked);
                await this.chooseNativeRoom(
                    this.signal,
                    copy
                        ? []
                        : this.doc.nativeTemplates.filter(template =>
                              siteOnly
                                  ? this.editorCommands.dimensionSitePrefab(template)
                                  : roomExpansionCandidate(template) && (!rootOnly || this.editorCommands.dimensionRootPrefab(template.sourcePrefab))
                          ),
                    async (template, options: NativeRoomChoice) => {
                        if (!sameEdition(this.doc.project, original)) throw Error(tr('changedProject'));
                        const preparedRoom = options.prepared,
                            placement = options.placement;
                        if (!preparedRoom?.closure || !placement) throw Error('The room picker did not prepare a placement for this room.');
                        // 维度的第一间房和本关起始房同一套规则：自建房可以，房间里切出来的一块不行。
                        if (rootOnly && placement.project.rooms.find(room => room.id === placement.roomId)?.sourceArea) throw Error(tr('dimensionRootArea'));
                        chosenDoorKind = options.doorKind ?? chosenDoorKind;
                        const attached = this.placePickedRoom(preparedRoom.source, preparedRoom.closure, placement, options.doorKind, from, defaults);
                        if (attached && options.continueFrom)
                            next = {
                                roomId: attached.id,
                                templateId: template.id,
                                doorKind: options.doorKind ?? null,
                                doorwayId: attached.connection?.doorwayId ?? null
                            };
                        if (attached && this.doc.project && chosenDoorKind === 'bulkhead') {
                            const layer = this.doc.project.native?.layouts.find(
                                row => row.id === this.doc.project!.zones.find(zone => zone.id === attached.zoneId)?.layoutId
                            )?.layer;
                            if (layer === 1 || layer === 2) createdLayer = layer;
                        }
                    },
                    {
                        workspace: this.editing && !rootOnly && doorKind !== 'bulkhead' ? this.view : undefined,
                        saved: siteOnly ? [] : picked.saved,
                        zoneId: placementZone ?? undefined,
                        newZone,
                        zones: zoneOrder(original)
                            .filter(id => this.visibleZones().some(zone => zone.id === id))
                            .map(id => ({id, name: zoneTitle(original, id), depth: zoneDepth(original).get(id) ?? 0})),
                        expansion: {
                            project: original,
                            roomId: sourceRoom?.id ?? '',
                            doorwayId: from?.doorwayId ?? null,
                            roomProfile: this.doc.roomProfile,
                            defaults,
                            ...(from
                                ? {
                                      doorOptions: this.editorCommands
                                          .exitDoorOptions(grid, from, this.doc.roomProfile)
                                          .filter(option => (doorKind ? option.kind === doorKind : !newZone || zoneBoundaryDoor(option.kind)))
                                  }
                                : {}),
                            exit: exitRoom
                                ? {
                                      room: this.editorCommands.roomTitle(original, exitRoom, this.doc.nativeTemplates),
                                      side: exitSide,
                                      doorSizes: exitSizes,
                                      terrain: exitTerrain
                                  }
                                : null
                        },
                        role,
                        canContinue: !!from && !copy,
                        initialDoorKind: after?.doorKind,
                        selectedId: after?.templateId,
                        initialDoorway: after?.doorwayId,
                        prepareTemplate,
                        attachVerdict,
                        browsePublished: copy ? undefined : this.browsePublishedRoom
                    }
                );
            } finally {
                for (const url of picked.captureUrls) URL.revokeObjectURL(url);
            }
            if (next) this.continueFromRoom(next);
            if (createdLayer && this.doc.native) {
                const [{openObjectiveTypeDialog}, {NativeEditorController, openObjective}] = await Promise.all([
                    import('../level/map-objective-layers.tsx'),
                    import('../inspector/map-native-editor.tsx')
                ]);
                if (this.doc.native instanceof NativeEditorController)
                    void openObjectiveTypeDialog(this, this.doc.native, {mode: 'replace', target: {layer: createdLayer}})
                        .then(target => target && openObjective(this, target))
                        .catch(this.report);
            }
        } catch (error) {
            this.report(error);
        }
    };
    /** 从刚接上的房间的第一个空出口再开一次选房。 */
    private continueFromRoom({
        roomId,
        ...after
    }: {
        roomId: string;
        templateId: string;
        doorKind: MapRoomConnection['kind'] | null;
        doorwayId: string | null;
    }): void {
        const grid = this.doc.grid(),
            room = grid?.rooms.find(row => row.id === roomId);
        const exit =
            grid &&
            room &&
            this.editorCommands
                .roomExitStates(grid, room, this.doc.roomProfile)
                .exits.find(row => row.state === 'free' && this.editorCommands.doorwayUse(this.doc.roomProfile(room), row.exit.doorway.id).leadOn);
        if (exit) void this.addRoomFromLibrary({from: {roomId, doorwayId: exit.exit.doorway.id}, after});
        else this.report(Error(t('mapCanvas.menu.noFreeExit')));
    }
    duplicateRoom = (): void => {
        const room = this.currentRoom();
        if (!room || !this.doc.project) return;
        if (room.id === this.doc.project.entryRoomId) {
            this.message('entryOnlyOnce');
            return;
        }
        try {
            const source = captureTemplate(this.doc.project, [room.id], room.name, {
                zoneRules: false,
                roomName: row => this.editorCommands.roomTitle(this.doc.project!, row, this.doc.nativeTemplates),
                outsideReferences: 'keep'
            });
            void this.addRoomFromLibrary({copy: {id: uid('template'), name: room.name, project: source}});
        } catch (error) {
            this.message('copyRoomFailed', {detail: errorMessage(error)});
        }
    };
    removeRoom = (id: string): void => {
        const project = this.doc.project,
            room = project?.rooms.find(row => row.id === id);
        if (!project || !room) return;
        // 起始电梯房删不掉：和 Delete 键、批量删除、右键菜单是同一条规则。
        if (id === project.entryRoomId) {
            notify(t('mapCanvas.menu.entryDelete'), {id: 'map-entry-delete'});
            return;
        }
        this.removeRoomsConfirmed([id], tr('deletedNamed', {name: room.name}));
    };
    /** 删掉一件东西：先删，再给一条撤销提示。撤销走的是编辑历史本身，所以这中间作者又改了别的，这一条就不能再退，只说作品已经变了。 */
    undoableDelete(label: string | (() => string), run: () => boolean): boolean {
        if (!run()) return false;
        const revision = this.doc.revision;
        showUndoToast({
            message: typeof label === 'string' ? label : label(),
            undoLabel: t('common.action.undo'),
            onUndo: () => {
                if (this.doc.revision !== revision) {
                    this.message('changedProject');
                    return;
                }
                this.shell?.undo();
            }
        });
        return true;
    }
    /** 能就地删掉的选中；区域、门、钥匙、终端各有自己的去处。 */
    canDeleteSelection = (): boolean =>
        !!this.doc.project &&
        !(this.sel.selection?.type === 'room' && this.sel.selection.id === this.doc.project.entryRoomId) &&
        (this.sel.selection?.type === 'zone'
            ? this.zoneDeletable(this.sel.selection.id)
            : (this.sel.selection?.type === 'enemy-budget' || this.sel.selection?.type === 'system-object' || !!this.currentRoom()) &&
              DELETABLE_SELECTIONS.includes(this.sel.selection?.type as MapSelectionType));
    /** Delete 键与树行的删除：选了多项就批量删（`deleteSelections`，一笔撤销），否则删当前这一项。 */
    multiSelected = (): boolean => (this.shell?.selectionKeys().length ?? 0) > 1;
    canDeleteSelected = (): boolean => {
        const keys = this.shell?.selectionKeys() ?? [];
        return keys.length > 1 ? this.selectionBatch(keys).deletable.length > 0 : this.canDeleteSelection();
    };
    deleteSelected = (): boolean => {
        const keys = this.shell?.selectionKeys() ?? [];
        return keys.length > 1 ? this.deleteSelections(keys) : this.deleteSelection();
    };
    /** 删掉当前选中的东西：检查器上的删除按钮和 Delete 键都走这一条。 */
    deleteSelection = (): boolean => {
        if (!this.canDeleteSelection()) return false;
        const selection = this.sel.selection!;
        if (selection.type === 'interaction-point') {
            void this.editorCommands.deleteInteractionDevice(this, selection.id, 'keep');
            return true;
        }
        if (selection.type === 'room') {
            this.removeRoom(selection.id);
            return true;
        }
        if (selection.type === 'zone') return this.deleteZone(selection.id);
        const project = this.doc.project!;
        if (!this.editorCommands.objectDeleteImpact(project, selection).length) return this.deleteConfirmedSelection();
        this.confirmDelete(
            ({choice}) =>
                impactText(this.editorCommands.objectDeleteImpact(project, selection, [], choice || undefined)) + '\n' + t('mapAdd.deleteReferenceHelp'),
            ({choice}) => this.deleteConfirmedSelection(choice || undefined),
            () => sameSelection(this.sel.selection, selection),
            this.editorCommands.replacementChoice(project, selection)
        );
        return true;
    };
    /** `replaceWith`：作者在确认窗里选的替换对象，引用先改过去再删（`removeMapObject`）。 */
    private deleteConfirmedSelection = (replaceWith?: string): boolean => {
        if (!this.canDeleteSelection()) return false;
        const selection = this.sel.selection!,
            room = this.currentRoom()!,
            id = selection.id,
            replace = replaceWith ? {replaceWith} : {},
            removeWith = (project: MapProject, remove: () => void) => this.editorCommands.removeMapObject(project, selection, [], replaceWith, remove);
        const label = tr('deletedNamed', {name: tr('selection' + selection.type)});
        switch (selection.type) {
            // 系统对象只属于它的房间 / 区域 / 关卡：删掉就回到它所在的房间或区域。传送箱上的行为挂载随它一起卸下。
            case 'system-object': {
                const project = this.doc.project!,
                    object = project.systemObjects?.find(row => row.id === id);
                if (!object) return false;
                const zoneId = object.zoneId ?? project.rooms.find(row => row.id === object.roomId)?.zoneId ?? this.sel.zoneId;
                const select: MapSelection | undefined = object.roomId
                    ? {id: object.roomId, type: 'room', roomId: object.roomId}
                    : zoneId
                      ? {id: zoneId, type: 'zone'}
                      : undefined;
                return this.undoableDelete(tr('deletedNamed', {name: object.name}), () =>
                    this.change(
                        next =>
                            removeWith(next, () => {
                                next.systemObjects = (next.systemObjects ?? []).filter(row => row.id !== id);
                                if (!next.systemObjects.length) delete next.systemObjects;
                            }),
                        select ? {select} : {}
                    )
                );
            }
            case 'enemy-budget':
                return this.undoableDelete(label, () => this.command('enemy.removeZoneRule', {id}));
            case 'room':
                this.removeRoom(room.id);
                return true;
            // 有影响时 deleteSelection 已经问过作者：带着同一份影响清单删。
            case 'enemy':
                return this.undoableDelete(label, () =>
                    this.command('enemy.remove', {
                        id,
                        ...replace,
                        confirm: impactCodes(this.editorCommands.objectDeleteImpact(this.doc.project!, selection, [], replaceWith))
                    })
                );
            case 'fixed-item':
                return this.undoableDelete(label, () =>
                    this.command('item.remove', {
                        id,
                        ...replace,
                        confirm: impactCodes(this.editorCommands.objectDeleteImpact(this.doc.project!, selection, [], replaceWith))
                    })
                );
            case 'dimension-landing':
                return this.undoableDelete(label, () =>
                    this.change(
                        project => {
                            this.editorCommands.removeDimensionLanding(project, id);
                        },
                        {select: {id: room.id, type: 'room', roomId: room.id}}
                    )
                );
            case 'trigger-zone':
                return this.undoableDelete(label, () =>
                    this.change(
                        project =>
                            removeWith(project, () => {
                                project.triggerZones = (project.triggerZones ?? []).filter(row => row.id !== id);
                            }),
                        {select: {id: room.id, type: 'room', roomId: room.id}}
                    )
                );
            case 'interaction-point':
                void this.editorCommands.deleteInteractionDevice(this, id, 'keep');
                return true;
            case 'model':
                return this.undoableDelete(label, () =>
                    this.change(
                        project =>
                            removeWith(project, () => {
                                project.placedModels = (project.placedModels ?? []).filter(row => row.id !== id);
                            }),
                        {select: {id: room.id, type: 'room', roomId: room.id}}
                    )
                );
            default:
                return false;
        }
    };

    // ---- 区域 ----
    /** 新建子区域：区域要带着第一间房一起建，所以打开加房间弹窗并预选「新子区域」。 */
    createZone = (parentZoneId: string | null = this.sel.zoneId): void => {
        if (parentZoneId) void this.addRoomFromLibrary({zoneId: parentZoneId, newZone: true});
    };
    /** 区域能不能删：起始区域（树根）留着；其余区域连同里面的东西一起删。 */
    zoneDeletable = (zoneId: string): boolean => !!this.doc.project && !!this.editor && this.editor.zoneDeletable(this.doc.project, zoneId);
    /** 删区域：删不掉时先说明原因（工程不变）；有影响时和删房间一样先列清单请作者确认，可把引用换到另一个同类对象上；撤销路径同删房间。 */
    deleteZone = (zoneId: string): boolean => {
        const project = this.doc.project,
            zone = project?.zones.find(row => row.id === zoneId);
        if (!project || !zone) return false;
        if (!this.zoneDeletable(zoneId)) {
            this.message('zoneKeepOne');
            return false;
        }
        const commands = this.editorCommands,
            refusal = commands.zoneDeleteRefusal(project, zoneId);
        if (refusal) {
            this.report(Error(refusal));
            return false;
        }
        const label = tr('deletedNamed', {name: zoneTitle(project, zone.id)}),
            layer = commands.bulkheadLayerOf(project, zoneId);
        const entrance = layer === null ? zone.parentZoneId : commands.bulkheadEntranceZoneId(project, layer);
        const remove = (replaceWith?: string) =>
            this.undoableDelete(label, () =>
                this.command(
                    'zone.remove',
                    {zone: zoneId, ...(replaceWith ? {replaceWith} : {}), confirm: impactCodes(commands.zoneDeleteImpact(project, zoneId, replaceWith))},
                    entrance ? {select: {type: 'zone', id: entrance}} : {}
                )
            );
        if (!commands.zoneDeleteImpact(project, zoneId).length) return remove();
        const {selection, ids} = commands.zoneDeletion(project, zoneId);
        this.confirmDelete(
            ({choice}) => impactText(commands.zoneDeleteImpact(project, zoneId, choice || undefined)),
            ({choice}) => remove(choice || undefined),
            undefined,
            commands.replacementChoice(project, selection, ids)
        );
        return true;
    };
    /** 区域随机敌人规则：一次创建就是一条独立规则，同类型允许重复，绝不并进已有的行。 */
    addZoneEnemyBudget = (family?: string, count = 5, type?: string): boolean => {
        const zoneId = this.sel.zoneId;
        if (!this.doc.project || !zoneId) return false;
        return this.command(
            'enemy.addZoneRule',
            {zone: zoneId, ...(family ? {family} : {}), count, ...(type === undefined ? {} : {type})},
            {select: value => ({type: 'enemy-budget', id: (value as {id: string}).id, zoneId})}
        );
    };
    /** 命令面板的「添加敌人」：没有指定家族时取目录里的第一个候选。 */
    addZoneBudget = (family?: string): void => {
        this.addZoneEnemyBudget(family);
    };

    // ---- 放置 ----
    /** 定点敌人：放进当前房间，类型缺省取家族主类型，意图缺省休眠。 */
    addFixedEnemy = (family: string, position?: number[], typeId?: string): boolean => {
        const room = this.currentRoom();
        if (!room) {
            this.message('requireNativeEntry');
            return false;
        }
        const added = this.placeEnemyInRoom(family, room.id, position, typeId);
        if (added)
            this.guide(
                'fixedEnemy',
                {room: this.editorCommands.roomTitle(this.doc.project!, room, this.doc.nativeTemplates)},
                {label: t('mapShell.guide.placeIn3d'), run: () => this.show3D()}
            );
        return added;
    };
    openRoomItemPicker = (): void => {
        if (this.currentRoom()) this.openZoneSection('resources');
    };
    openRoomEnemyPicker = (): void => {
        if (!this.doc.project?.rooms.length) {
            this.message('requireNativeEntry');
            return;
        }
        this.openZoneSection('enemies');
    };
    placeEnemyInRoom = (family: string, roomId: string, position?: number[], type?: string): boolean =>
        this.command(
            'enemy.place',
            {room: roomId, family, ...(position ? {position} : {}), ...(type ? {type} : {})},
            {select: value => ({id: (value as {id: string}).id, type: 'enemy', roomId})}
        );
    /** 换房间时不给位置：房间发布帧里的位置原样跟进新房间。 */
    moveEnemy = (id: string, roomId: string, position?: number[]): void =>
        void this.command('enemy.move', {id, room: roomId, ...(position ? {position} : {})}, {select: {id, type: 'enemy', roomId}});
    /** 列表、右键菜单与平面图拖放共用一次事务与一次摆放确认。 */
    transferObject = async (value: MapObjectDrag, zoneId: string, data: NativeGameData, options: {copy?: boolean; roomId?: string} = {}): Promise<boolean> => {
        try {
            const request = this.prepareSelection();
            if (!(await request.ready) || !request.current() || !this.doc.project) return false;
            const project = this.doc.project;
            if (value.type === 'enemy' || value.type === 'fixed-item') {
                const rooms = project.rooms.filter(room => room.zoneId === zoneId);
                const target = options.roomId ? rooms.find(room => room.id === options.roomId) : rooms.length === 1 ? rooms[0] : undefined;
                if (!target) throw Error(t('mapShell.transferChooseModule'));
                // 先在一次性副本上把整次搬移校验一遍，再打开摆放。
                this.editorCommands.transferMapObject(deepCopyForgeJson(project), value, zoneId, data, this.doc.itemCatalog ?? [], {
                    ...options,
                    roomId: target.id
                });
                if (!(await this.setSelection({type: 'room', id: target.id, roomId: target.id}, {request})) || !request.current()) return false;
                this.objectTransfer = {value: {...value}, zoneId, roomId: target.id, copy: !!options.copy, data, revision: this.doc.revision};
                this.sel.pointPlacement = {type: value.type, id: value.id, roomId: target.id};
                this.show3D();
                this.revealViewport();
                this.view.frameView();
                return true;
            }
            if (!options.copy && value.zoneId === zoneId) {
                this.editorCommands.transferMapObject(deepCopyForgeJson(project), value, zoneId, data, this.doc.itemCatalog ?? [], options);
                return true;
            }
            const select: MapSelection = {type: 'zone', id: zoneId};
            return this.change(
                next => Object.assign(select, this.editorCommands.transferMapObject(next, value, zoneId, data, this.doc.itemCatalog ?? [], options)),
                {select}
            );
        } catch (error) {
            this.report(error);
            return false;
        }
    };
    /** 3D 摆放只由作者打开（放置面板的「在 3D 中微调」、对象菜单），或在只能在 3D 里摆的新触发区 / 交互点之后打开。
     *  `created` 表示这个对象是刚新增的：摆放条上多一个「取消新增」，它删掉这个对象（可撤销）；「退出摆放」保留对象。 */
    placementCreatedId: string | null = null;
    /** 撤离点侧栏里半径输入框正在填的读数（米）：平面图与 3D 的半径圈跟着它走，失焦或回车才写进工程。 */
    extractionRadiusDraft: number | null = null;
    setExtractionRadiusDraft = (value: number | null): void => {
        if (this.extractionRadiusDraft === value) return;
        this.extractionRadiusDraft = value;
        this.emit();
    };
    /** 扫描覆盖半径输入框正在填的读数（米），平面图与 3D 的扫描圈跟着它走；失焦或回车才写进工程。 */
    scanRadiusDraft: {puzzle: string; component: number; radius: number} | null = null;
    setScanRadiusDraft = (value: {puzzle: string; component: number; radius: number} | null): void => {
        const current = this.scanRadiusDraft;
        if (
            current === value ||
            (current && value && current.puzzle === value.puzzle && current.component === value.component && current.radius === value.radius)
        )
            return;
        this.scanRadiusDraft = value;
        this.emit();
    };
    /** 定点摆放只在 3D 真实地面上做：开始摆放就切到 3D。 */
    beginPointPlacement = (options?: {created?: boolean}): void => {
        const selection = this.sel.selection,
            kind = selection?.type === 'system-object' ? this.doc.project?.systemObjects?.find(row => row.id === selection.id)?.kind : undefined;
        // 系统对象里只有摆在房间里的那几种有位置。
        const placedSystem = kind !== undefined && this.editorCommands.mapSystemObjectScope[kind] === 'room';
        if (
            !selection ||
            (selection.type !== 'model' &&
                selection.type !== 'enemy' &&
                selection.type !== 'fixed-item' &&
                selection.type !== 'dimension-landing' &&
                selection.type !== 'extraction-point' &&
                selection.type !== 'entry-landing' &&
                selection.type !== 'trigger-zone' &&
                selection.type !== 'interaction-point' &&
                selection.type !== 'scan-point' &&
                selection.type !== 'wave-point' &&
                !placedSystem)
        )
            return;
        this.objectTransfer = null;
        this.placementCreatedId = options?.created === true ? selection.id : null;
        this.sel.pointPlacement = {...selection};
        this.show3D();
        this.revealViewport();
        this.emit();
    };
    /** 撤离点的摆放（新放或换位置）：撤离点只是工程里的一个字段，没有可选中的对象，所以直接以它的编号进入摆放。
     *  roomId 只用来让 3D 先看向那间房；落点可以是任何能定位的房间。 */
    beginExtractionPlacement = (roomId?: string): void => {
        const project = this.doc.project;
        if (!project) return;
        this.objectTransfer = null;
        this.placementCreatedId = null;
        this.sel.pointPlacement = {
            type: 'extraction-point',
            id: this.editorCommands.extractionPointId,
            roomId: roomId ?? this.editorCommands.extractionRoomId(project) ?? undefined
        };
        this.show3D();
        this.revealViewport();
        this.emit();
    };
    /** 跨模块搬运时落点只能在它选好的那间房里；别的摆放没有这条限制。 */
    placementTransferRoomId = (): string | null => this.objectTransfer?.roomId ?? null;
    /** 退出摆放：对象留在它现在的位置。 */
    cancelPointPlacement = (): void => {
        this.sel.pointPlacement = null;
        this.objectTransfer = null;
        this.placementCreatedId = null;
        this.emit();
    };
    /** 正在摆放的是刚新增的对象。 */
    placingCreated = (): boolean => !!this.sel.pointPlacement && this.sel.pointPlacement.id === this.placementCreatedId;
    /** 取消新增：退出摆放并删掉刚新增的那个对象（删除提示里可以撤销）。 */
    cancelCreatedPlacement = (): void => {
        const target = this.sel.pointPlacement;
        if (!target || target.id !== this.placementCreatedId) {
            this.cancelPointPlacement();
            return;
        }
        this.cancelPointPlacement();
        if (this.sel.selection?.id === target.id) this.deleteSelection();
    };
    placeSelectedAt = (roomId: string, position: number[]): void => {
        const target = this.sel.pointPlacement;
        if (!target) return;
        const transfer = this.objectTransfer;
        if (transfer) {
            if (transfer.revision !== this.doc.revision) {
                this.message('changedProject');
                this.cancelPointPlacement();
                return;
            }
            if (roomId !== transfer.roomId) {
                this.report(Error(t('mapShell.transferTargetModule')));
                return;
            }
            const select: MapSelection = {...target, roomId};
            if (
                this.change(
                    project =>
                        Object.assign(
                            select,
                            this.editorCommands.transferMapObject(project, transfer.value, transfer.zoneId, transfer.data, this.doc.itemCatalog ?? [], {
                                copy: transfer.copy,
                                roomId,
                                position
                            })
                        ),
                    {select}
                )
            )
                this.cancelPointPlacement();
            return;
        }
        const select = {...target, roomId},
            at = [position[0] ?? 0, position[1] ?? 0, position[2] ?? 0];
        const moved =
            target.type === 'enemy'
                ? this.command('enemy.move', {id: target.id, room: roomId, position: at}, {select})
                : target.type === 'fixed-item'
                  ? this.command('item.move', {id: target.id, room: roomId, position: at}, {select})
                  : target.type === 'extraction-point'
                    ? this.command('extraction.move', {room: roomId, position: at}, {select})
                    : null;
        if (moved !== null) {
            if (moved) this.cancelPointPlacement();
            return;
        }
        const changed = this.change(
            project => {
                if (target.type === 'model') {
                    const model = project.placedModels?.find(row => row.id === target.id);
                    if (!model) throw Error(t('map.changedProject'));
                    model.roomId = roomId;
                    model.position = [position[0] ?? 0, position[1] ?? 0, position[2] ?? 0];
                } else if (target.type === 'dimension-landing') this.editorCommands.moveDimensionLanding(project, target.id, roomId, position);
                else if (target.type === 'entry-landing') {
                    if (!project.entryLanding) throw Error(t('map.changedProject'));
                    this.editorCommands.setEntryLanding(project, position, project.entryLanding.yaw, roomId);
                } else if (target.type === 'trigger-zone') {
                    const trigger = project.triggerZones?.find(row => row.id === target.id);
                    if (!trigger) throw Error(t('map.changedProject'));
                    trigger.roomId = roomId;
                    trigger.position = position as [number, number, number];
                } else if (target.type === 'interaction-point') this.editorCommands.moveInteractionDeviceInto(project, target.id, roomId, position);
                else if (target.type === 'wave-point') {
                    if (!this.editorCommands.moveWaveSpawnPoint(project, target.id, roomId, position)) throw Error(t('mapShell.waveSpawn.missing'));
                } else if (target.type === 'system-object') {
                    const object = project.systemObjects?.find(row => row.id === target.id);
                    if (!object) throw Error(t('mapShell.systemObjects.missing'));
                    object.roomId = roomId;
                    object.position = [position[0] ?? 0, position[1] ?? 0, position[2] ?? 0];
                } else if (target.type === 'scan-point') {
                    const key = this.editorCommands.parseScanRoutePointId(target.id),
                        point = key
                            ? this.editorCommands.scanPointAt(
                                  project.scanCoverage?.find(entry => entry.puzzle === key.puzzle)?.rows.find(row => row.component === key.component),
                                  key.index
                              )
                            : undefined;
                    if (!key || !point || !this.editorCommands.moveScanRoutePoint(project, key, roomId, [position[0], point.position[1], position[2]]))
                        throw Error(t('mapShell.scanRoute.missing'));
                } else throw Error(t('map.changedProject'));
            },
            {select}
        );
        if (changed) this.cancelPointPlacement();
    };
    /** 3D 视口里拖动变换手柄：定点对象写位置与偏航，房间件写完整变换。 */
    applyTransform = ({id, type, roomId, position, rotation, scale}: MapViewTransform): void => {
        if (type === 'room') {
            const room = this.doc.project?.rooms.find(room => room.id === id);
            if (room?.tile) this.setRoomAltitude(id, (room.tile.altitude ?? 0) + position[1]);
        } else if (type === 'model') {
            this.change(
                project => {
                    const model = project.placedModels?.find(row => row.id === id);
                    if (!model) return;
                    if (roomId) model.roomId = roomId;
                    model.position = [position[0] ?? 0, position[1] ?? 0, position[2] ?? 0];
                    model.rotation = [rotation[0] ?? 0, rotation[1] ?? 0, rotation[2] ?? 0];
                    if (scale) model.scale = [scale[0] ?? 1, scale[1] ?? 1, scale[2] ?? 1];
                },
                {select: {id, type: 'model', roomId}}
            );
        } else if (type === 'enemy') {
            const owner = this.doc.project?.rooms.find(room => room.enemySpawns.some(enemy => enemy.id === id));
            if (!owner) return;
            const target = roomId ?? owner.id;
            this.command(
                'enemy.move',
                {id, room: target, position: [position[0] ?? 0, position[1] ?? 0, position[2] ?? 0], yaw: rotation[1] ?? 0},
                {select: {id, type: 'enemy', roomId: target}}
            );
        } else if (type === 'extraction-point') {
            const room = roomId ?? (this.doc.project ? this.editorCommands.extractionRoomId(this.doc.project) : null);
            if (!room) return;
            this.command(
                'extraction.move',
                {room, position: [position[0] ?? 0, position[1] ?? 0, position[2] ?? 0], yaw: rotation[1] ?? 0},
                {select: {id, type: 'extraction-point', roomId: room}}
            );
        } else if (type === 'entry-landing') {
            const room = roomId ?? this.doc.project?.entryLanding?.roomId;
            if (!room) return;
            this.change(
                project => {
                    this.editorCommands.setEntryLanding(project, position, rotation[1] ?? 0, room);
                },
                {select: {id, type: 'entry-landing', roomId: room}}
            );
        } else if (type === 'dimension-landing') {
            const owner = this.doc.project?.rooms.find(room => room.dimensionLandings?.some(point => point.id === id));
            if (!owner) return;
            const target = roomId ?? owner.id;
            this.change(
                project => {
                    this.editorCommands.moveDimensionLanding(project, id, target, position);
                    project.rooms.find(room => room.id === target)!.dimensionLandings!.find(point => point.id === id)!.yaw = rotation[1] ?? 0;
                },
                {select: {id, type: 'dimension-landing', roomId: target}}
            );
        } else if (type === 'fixed-item') {
            const owner = this.doc.project?.rooms.find(room => room.fixedItems?.some(item => item.id === id));
            if (!owner) return;
            const target = roomId ?? owner.id;
            this.command(
                'item.move',
                {id, room: target, position: [position[0] ?? 0, position[1] ?? 0, position[2] ?? 0], yaw: rotation[1] ?? 0},
                {select: {id, type: 'fixed-item', roomId: target}}
            );
        } else if (type === 'wave-point') {
            this.change(
                project => {
                    const spawn = project.waves?.find(wave => wave.id === id)?.spawn;
                    if (!this.editorCommands.moveWaveSpawnPoint(project, id, roomId ?? (spawn?.kind === 'point' ? spawn.roomId : ''), position))
                        throw Error(t('mapShell.waveSpawn.missing'));
                },
                {select: {id, type: 'wave-point', roomId}}
            );
        } else if (type === 'scan-point') {
            const key = this.editorCommands.parseScanRoutePointId(id);
            if (!key) return;
            if (key.index === -1) {
                this.change(
                    project => {
                        const row = project.scanCoverage?.find(e => e.puzzle === key.puzzle)?.rows.find(r => r.component === key.component);
                        if (!row) return;
                        this.editorCommands.transformScanAppearance(
                            row,
                            scale,
                            rotation[1] ?? 0,
                            row.radius ?? this.editorCommands.scanPreviewDefaults(project, key.puzzle, key.component)?.scanners[0]?.radius ?? 4
                        );
                        if (row.position) this.editorCommands.moveScanRoutePoint(project, key, roomId ?? row.position.roomId, position);
                    },
                    {select: {id, type: 'scan-point', roomId}}
                );
                return;
            }
            this.change(
                project => {
                    if (
                        !this.editorCommands.moveScanRoutePoint(
                            project,
                            key,
                            roomId ??
                                project.scanCoverage?.find(entry => entry.puzzle === key.puzzle)?.rows.find(row => row.component === key.component)?.route
                                    ?.points[key.index]?.roomId ??
                                '',
                            position
                        )
                    )
                        throw Error(t('mapShell.scanRoute.missing'));
                },
                {select: {id, type: 'scan-point', roomId}}
            );
        } else if (type === 'trigger-zone') {
            this.change(
                project => {
                    const trigger = project.triggerZones?.find(row => row.id === id);
                    if (!trigger) return;
                    if (roomId) trigger.roomId = roomId;
                    trigger.position = position as [number, number, number];
                    trigger.rotation = rotation as [number, number, number];
                    if (scale) {
                        const next = trigger.size.map((value, index) => Math.max(0.05, Math.min(1000, value * Math.abs(scale[index])))) as [
                            number,
                            number,
                            number
                        ];
                        if (trigger.shape === 'sphere') next[1] = next[2] = next[0];
                        if (trigger.shape === 'capsule') {
                            next[2] = next[0];
                            next[1] = Math.max(next[1], next[0]);
                        }
                        trigger.size = next;
                    }
                },
                {select: {id, type: 'trigger-zone', roomId}}
            );
        } else if (type === 'interaction-point') {
            this.change(
                project => {
                    const point = project.interactionPoints?.find(row => row.id === id);
                    if (!point) throw Error(t('map.changedProject'));
                    const pose = point.appearance ? project.placedModels?.find(model => model.id === point.appearance!.placedModelId) : undefined;
                    if (!pose) throw Error(t('mapInteractionPoint.problem.appearance_model_missing'));
                    pose.rotation = [rotation[0] ?? 0, rotation[1] ?? 0, rotation[2] ?? 0];
                    this.editorCommands.moveInteractionDeviceInto(project, id, roomId ?? pose.roomId, position);
                },
                {select: {id, type: 'interaction-point', roomId}}
            );
        }
    };
    /** 选中的对象（多选就是整批）一次移到人所在的位置：相对位置和朝向不变，一次撤销；不能移动的在提示里说清。 */
    teleportSelected = (): boolean => {
        const keys = this.shell?.selectionKeys() ?? [],
            selected = keys.length
                ? keys.flatMap(key => {
                      const value = decodeSelection(key);
                      return value ? [value] : [];
                  })
                : this.sel.selection
                  ? [this.sel.selection]
                  : [];
        if (!selected.length) {
            this.message('teleportNothing');
            return false;
        }
        const result = this.view.viewBridge?.teleport?.(selected);
        if (!result) {
            this.message('teleportNotReady');
            return false;
        }
        if (!result.kind) {
            this.message('teleportNone', {count: result.skipped});
            return false;
        }
        const last = result.changes.at(-1)!;
        const written = this.batch(
            () => {
                for (const change of result.changes) this.applyTransform(change);
            },
            {id: last.id, type: last.type as MapSelectionType, ...(last.roomId ? {roomId: last.roomId} : {})}
        );
        if (!written) return false;
        notify(tr(({ground: 'teleportGround', surface: 'teleportSurface', ahead: 'teleportAhead'} as const)[result.kind]), {
            type: 'success',
            id: 'map-teleport'
        });
        if (result.skipped) notify(tr('teleportSkipped', {count: result.skipped}), {type: 'warning', id: 'map-teleport-skipped'});
        return true;
    };
    moveItem = (id: string, roomId: string, position?: number[]): void =>
        void this.command('item.move', {id, room: roomId, ...(position ? {position} : {})}, {select: {id, type: 'fixed-item', roomId}});
    moveRequirement = (kind: 'key' | 'power', id: string, zoneId: string): boolean => this.command('requirement.move', {kind, id, zone: zoneId});
    /** 明确选中优先，其次是正在漫游的房间；历史当前房间仅在可导出时沿用。 */
    preferredTriggerZoneRoomId = (zoneId: string): string | null => {
        const project = this.doc.project;
        if (!project) return null;
        const rooms = project.rooms.filter(room => room.zoneId === zoneId);
        const selected = this.sel.selection?.type === 'room' ? rooms.find(room => room.id === this.sel.selection?.id) : undefined;
        if (selected) return selected.id;
        const roaming = this.view.shown !== '2d' ? this.view.viewBridge?.currentRoomId?.() : null;
        if (roaming && rooms.some(room => room.id === roaming)) return roaming;
        const locatable = new Set(
            placementRoomFacts(project)
                .filter(this.editorCommands.placementRoomLocatable)
                .map(room => room.id)
        );
        return rooms.find(room => room.id === this.sel.roomId && locatable.has(room.id))?.id ?? rooms.find(room => locatable.has(room.id))?.id ?? null;
    };
    duplicateInteractionPoint = (id: string): Promise<boolean> => {
        const point = this.doc.project?.interactionPoints?.find(row => row.id === id);
        return point ? this.editorCommands.beginObjectCopy(this, {id, type: 'interaction-point', roomId: point.roomId}) : Promise.resolve(false);
    };
    /** 新增一个系统对象：房间对象放进当前房间并进入 3D 定位，区域规则放进当前区域，整关对象每关一份（已有就选中它）。 */
    addSystemObject = (kind: MapSystemObjectKind): boolean => {
        const project = this.doc.project;
        if (!project) return false;
        const scope = this.editorCommands.mapSystemObjectScope[kind],
            existing = scope === 'level' ? this.editorCommands.levelSystemObject(project, kind) : undefined;
        if (existing) {
            void this.setSelection({id: existing.id, type: 'system-object'});
            return true;
        }
        const room = scope === 'room' ? this.currentRoom() : undefined,
            zoneId = this.sel.zoneId;
        if (scope === 'room' && !room) {
            this.message('requireNativeEntry');
            return false;
        }
        if (scope === 'zone' && !zoneId) return false;
        const count = (project.systemObjects ?? []).filter(row => row.kind === kind).length;
        const name = t('mapShell.systemObjects.kinds.' + kind) + (scope === 'level' ? '' : ' ' + (count + 1));
        const object = this.editorCommands.createSystemObject(kind, name, {roomId: room?.id, zoneId: zoneId ?? undefined});
        // 房间对象（哨戒炮）先落在房间地面的默认空地上，再直接进 3D 点落点。
        const ground = room ? this.editorCommands.placementGround(room) : null;
        if (room && ground) object.position = this.editorCommands.defaultGroundPoint(room, ground);
        const select: MapSelection = {id: object.id, type: 'system-object', roomId: room?.id, zoneId: scope === 'zone' ? zoneId! : undefined};
        const added = this.change(
            next => {
                (next.systemObjects ??= []).push(object);
            },
            {select}
        );
        if (added && scope === 'room') {
            this.inspect();
            this.beginPointPlacement({created: true});
        }
        if (added && scope === 'zone')
            notify(t('mapPlacement.addedToZone', {name: object.name, zone: zoneTitle(project, zoneId)}), {type: 'success', id: 'map-place-result'});
        return added;
    };
    /** 改一个系统对象：回调拿到的是这次编辑里的那一份；字段不合法由 `setSystemValue` 抛出，编辑整体不落。 */
    editSystemObject = (id: string, update: (object: MapSystemObject) => void): boolean =>
        this.change(project => {
            const object = project.systemObjects?.find(row => row.id === id);
            if (!object) throw Error(t('mapShell.systemObjects.missing'));
            update(object);
        });
    addKey = (): boolean => {
        const zoneId = this.sel.zoneId;
        const added = this.command('key.add', zoneId ? {zone: zoneId} : {}, {select: value => ({id: (value as {id: string}).id, type: 'key'})});
        if (added) this.guide('key');
        return added;
    };

    // ---- 对象上的行为（挂载，见 map-behavior-host.ts）----
    /** 在行为覆盖层里打开这一关行为库里的一条引用。 */
    openBehaviorOverlay(behaviorId: string): void {
        // 从摘要弹窗里进来时先关弹窗：覆盖层画在弹窗后面，不关就看不到它。
        closeSummaryDialogs();
        if (this.doc.expeditionId) this.shell?.openBehavior(this.editorCommands.behaviorOverlayTarget(this.doc.expeditionId, behaviorId));
    }
    /** 从对象打开行为：`documentId` 是已挂在这里的那份，直接在覆盖层里打开；否则新建一份锁定到这个对象的行为
     *  （`template` 是从官方模板新建的那份，`command` 是终端的一条指令，`target` 是画布上拉到的效果对象），写进行为库、
     *  挂到对象上（一笔撤销），再在覆盖层里打开它接着改。`blank` 的那份关掉画布时没加卡就整份撤掉（`settleBlankBehavior`）。 */
    openObjectBehavior = async (
        spec: LevelObjectSpec,
        {
            command,
            documentId,
            template,
            target,
            blank
        }: {command?: string; documentId?: string; template?: GraphDocument; target?: {address: string; action?: string}; blank?: boolean} = {}
    ): Promise<void> => {
        const project = this.doc.project;
        if (!project || this.closed) return;
        try {
            if (documentId) {
                const object = this.editorCommands.levelObjectFor(project, spec.category, spec.target);
                const mount =
                    object &&
                    this.editorCommands
                        .mountsOf(project, object.id)
                        .find(row => this.editorCommands.mountDefinition(project, row.behavior)?.document.id === documentId);
                if (!mount) throw Error(tr('behaviorAdoptMissing'));
                if (target) {
                    const definition = this.editorCommands.mountDefinition(project, mount.behavior)!;
                    const updated = this.editorCommands.withEffectTarget(definition.document, target);
                    if (
                        !this.change(next => {
                            next.behaviors = this.editorCommands.replaceBehaviorDocument(next.behaviors!, updated);
                        })
                    )
                        return;
                }
                this.openBehaviorOverlay(mount.behavior);
                return;
            }
            if (spec.category === 'level') {
                const document = template ?? this.editorCommands.blankLevelBehavior(crypto.randomUUID());
                const behaviorId = this.attachBehaviorTo(spec, document);
                if (behaviorId) {
                    if (blank) this.trackBlankBehavior(behaviorId, document);
                    this.openBehaviorOverlay(behaviorId);
                }
                return;
            }
            const located = this.editorCommands.objectAddress(project, spec);
            if ('reason' in located) {
                this.message('behaviorHostUnavailable', {detail: located.reason});
                return;
            }
            const {hostedDocument} = await import('../../logic/logic-host.ts');
            this.check();
            const document =
                template ??
                (() => {
                    const created = hostedDocument(this.editorCommands.hostRequest(spec, located.address, command), crypto.randomUUID());
                    return target ? this.editorCommands.withEffectTarget(created, target) : created;
                })();
            const behaviorId = this.attachBehaviorTo(spec, document);
            if (behaviorId) this.openBehaviorOverlay(behaviorId);
        } catch (error) {
            if (!this.closed) this.message('refused', {detail: errorMessage(error)});
        }
    };
    /** One author action: a trigger-zone entry starts the finite Striker wave used by original R7B3. */
    quickTriggerWave = async (spec: LevelObjectSpec): Promise<void> => {
        const project = this.doc.project;
        if (!project || !this.doc.native || spec.category !== 'trigger_zone') return;
        try {
            const {data} = await this.doc.native.context();
            if (this.closed || !sameEdition(this.doc.project, project)) throw Error(t('map.changedProject'));
            const located = this.editorCommands.objectAddress(project, spec);
            if ('reason' in located) throw Error(located.reason);
            const {hostedDocument} = await import('../../logic/logic-host.ts');
            const wave = await this.editorCommands.vanillaTriggerWave(data);
            if (this.closed || !sameEdition(this.doc.project, project)) throw Error(t('map.changedProject'));
            const document = this.editorCommands.withTriggerWave(
                hostedDocument(this.editorCommands.hostRequest(spec, located.address), crypto.randomUUID()),
                wave
            );
            const problem = this.editorCommands.mountProblem(spec, document);
            if (problem) throw Error(problem);
            const {library, behaviorId} = this.editorCommands.libraryWith(project, document);
            // 一笔撤销：触发区改成只认玩家（敌人走进来不刷怪），行为写进库并挂上。
            this.change(next => {
                const zone = (next.triggerZones ?? []).find(row => row.id === spec.target);
                if (zone) zone.who = 'player';
                next.behaviors = library;
                this.editorCommands.addMount(next, behaviorId, this.editorCommands.ensureLevelObject(next, spec).id);
            });
        } catch (error) {
            if (!this.closed) this.message('refused', {detail: errorMessage(error)});
        }
    };
    /** 从官方模板新建：有地址的对象挂上后在覆盖层里接着改；整关的模板不锁宿主，直接挂上。 */
    createFromTemplate = async (spec: LevelObjectSpec, document: GraphDocument): Promise<void> => {
        if (spec.category !== 'level') {
            await this.openObjectBehavior(spec, {template: document});
            return;
        }
        try {
            this.attachBehaviorTo(spec, document);
        } catch (error) {
            if (!this.closed) this.message('refused', {detail: errorMessage(error)});
        }
    };
    /** 一份行为写进行为库并挂到对象上，一步撤销；返回这条引用的 id，没写成是 null。 */
    attachBehaviorTo = (spec: LevelObjectSpec, document: GraphDocument, variables?: BehaviorVariables): string | null =>
        this.attachBehaviors([{spec, document, variables}])?.[0] ?? null;
    /** 一笔撤销挂上几份行为；同一份文档挂到几个对象就是几条挂载（多选一次挂）。
     *  `variables` 把行为里的「本关卡」声明卡登记到关卡变量（`bindBehaviorDeclaration`）：逐卡给出，或按模板默认
     *  （`join` 接到同名的已有变量，`templateVariableChoices`）。同一份文档只登记一次。 */
    attachBehaviors = (rows: readonly {spec: LevelObjectSpec; document: GraphDocument; variables?: BehaviorVariables}[]): string[] | null => {
        if (!this.doc.project || this.closed) return null;
        for (const row of rows) {
            const problem = this.editorCommands.mountProblem(row.spec, row.document);
            if (problem) throw Error(problem);
        }
        const ids: string[] = [],
            bound = new Set<string>();
        return this.change(project => {
            for (const row of rows) {
                const {library, behaviorId} = this.editorCommands.libraryWith(project, row.document);
                project.behaviors = library;
                ids.push(behaviorId);
                this.editorCommands.addMount(project, behaviorId, this.editorCommands.ensureLevelObject(project, row.spec).id);
                if (!row.variables || bound.has(row.document.id)) continue;
                bound.add(row.document.id);
                const choices = typeof row.variables === 'string' ? this.editorCommands.templateVariableChoices(project, row.document) : row.variables;
                for (const [node, choice] of Object.entries(choices)) this.editorCommands.bindBehaviorDeclaration(project, row.document.id, node, choice);
            }
        })
            ? ids
            : null;
    };
    /** 行为里一张「本关卡」声明卡改登记到另一条关卡变量，或新建一条（一笔撤销）。 */
    bindBehaviorVariable = (documentId: string, node: string, choice: LevelVariableChoice): boolean =>
        this.change(project => {
            this.editorCommands.bindBehaviorDeclaration(project, documentId, node, choice);
        });
    /** 行为库里没有任何挂载的行为：作者在「挂上已有的行为」弹窗里把它从本关删掉。 */
    removeLibraryBehavior = (behaviorId: string): boolean =>
        this.change(project => {
            if (!project.behaviors || (project.mounts ?? []).some(row => row.behavior === behaviorId)) return;
            project.behaviors = this.editorCommands.removeBehavior(project.behaviors, behaviorId);
        });
    mountBehavior = (spec: LevelObjectSpec, behaviorId: string): boolean =>
        this.change(project => {
            const document = this.editorCommands.mountDefinition(project, behaviorId)?.document,
                problem = document && this.editorCommands.mountProblem(spec, document);
            if (problem) throw Error(problem);
            this.editorCommands.addMount(project, behaviorId, this.editorCommands.ensureLevelObject(project, spec).id);
        });
    /** 库里已有的一份行为一次挂到几个对象上（多选一次挂，一笔撤销）；已经挂着的不重复挂。 */
    mountBehaviorOn = (specs: readonly LevelObjectSpec[], behaviorId: string): boolean =>
        this.change(project => {
            const document = this.editorCommands.mountDefinition(project, behaviorId)?.document;
            for (const spec of specs) {
                const problem = document && this.editorCommands.mountProblem(spec, document);
                if (problem) throw Error(problem);
                this.editorCommands.addMount(project, behaviorId, this.editorCommands.ensureLevelObject(project, spec).id);
            }
        });
    unmountBehavior = (mountId: string): boolean =>
        this.change(project => {
            const row = this.editorCommands.removeMount(project, mountId);
            if (row) this.editorCommands.dropEmptyUnmountedBehaviors(project, [row.behavior]);
        });
    /** 「从空白开始」刚挂上的那份行为和它当时的卡：画布关掉时一张卡都没加，就整份撤掉（`settleBlankBehavior`）。 */
    private blankBehavior: {behaviorId: string; nodes: ReadonlySet<string>} | null = null;
    trackBlankBehavior = (behaviorId: string, document: GraphDocument): void => {
        this.blankBehavior = {behaviorId, nodes: new Set(document.graph.nodes.map(node => node.id))};
    };
    /** 行为画布关掉时调用：空白行为没加任何卡就把挂载和库里那份一起删，不留空行为。 */
    settleBlankBehavior = (): void => {
        const blank = this.blankBehavior;
        this.blankBehavior = null;
        const project = this.doc.project;
        if (!blank || !project || this.closed) return;
        const document = this.editorCommands.mountDefinition(project, blank.behaviorId)?.document;
        if (!document || document.graph.nodes.some(node => !blank.nodes.has(node.id))) return;
        this.change(next => {
            for (const mount of (next.mounts ?? []).filter(row => row.behavior === blank.behaviorId)) this.editorCommands.removeMount(next, mount.id);
            if (next.behaviors) next.behaviors = this.editorCommands.removeBehavior(next.behaviors, blank.behaviorId);
        });
    };
    /** 这处挂载给行为的一个空填值（`undefined` 回到行为里的值），一笔撤销。 */
    setMountInput = (mountId: string, inputId: string, value: JsonValue | undefined): boolean =>
        this.change(project => {
            this.editorCommands.setMountInput(project, mountId, inputId, value);
        });

    // ---- 启动 ----
    prepareDocument = async (): Promise<RoomSourceContext> => {
        const [sources] = await Promise.all([this.doc.roomSources(), this.loadEditorInputs()]);
        return sources;
    };
    private editorInputs: Promise<void> | undefined;
    private loadEditorInputs = (): Promise<void> =>
        (this.editorInputs ??= (async () => {
            try {
                // 玩家角色模型是图库内容，放置库不提供这一组。
                const models = await lowModelCatalog.load(this.signal),
                    catalog = models.filter(isMapCatalogModel);
                if (catalog.length !== models.length) throw Error('Invalid low asset catalog family id');
                this.doc.catalog = catalog.filter(model => model.group !== 'characters');
            } catch (error) {
                if (this.closed) return;
                this.editorInputs = undefined; // 没读成的目录不缓存：下次打开作品时重读，不用刷新整页。
                this.message('fetchError', {detail: errorMessage(error)});
            }
            try {
                const data = await nativeRoomCatalog.load(this.signal);
                this.doc.nativeTemplates = [...data.templates, ...data.subrooms] as NativeRoomCatalogTemplate[];
                this.doc.defaultEntryId = data.defaultEntryId;
            } catch (error) {
                if (this.closed) return;
                this.doc.nativeTemplates = [];
                this.editorInputs = undefined;
                this.message('fetchError', {detail: errorMessage(error)});
            }
            this.check();
        })().catch(error => {
            this.editorInputs = undefined;
            throw error;
        }));
    /** A level move the page stopped in the middle of (`pending-level-move.ts`): settled from the two stored documents before anything opens. */
    private finishInterruptedMoves = async (): Promise<boolean> => {
        const moves = await pendingLevelMoves();
        if (!moves.length) return false;
        const {settleInterruptedMove} = await import('../../../forge/map/map-expedition-transfer.ts');
        for (const move of moves) {
            try {
                // A recovery draft left by the stopped page is the latest of its document: taken over (`resume`), so it can be saved.
                const [source, target] = await Promise.all([
                    this.doc.readStoredRundown(move.source, {resume: true}),
                    this.doc.readStoredRundown(move.target, {resume: true})
                ]);
                const settled = settleInterruptedMove(source, target, move.level);
                // The target may hold the level only in its recovery draft (the page stopped while saving it): it is saved before the source lets go.
                if (settled.source) {
                    await this.doc.writeRundown(move.target, target!);
                    await this.doc.writeRundown(move.source, settled.source);
                }
                const names = {name: settled.name, source: source?.name ?? '', target: target?.name ?? ''};
                notify(tr(settled.outcome === 'finished' ? 'expeditionMoveFinished' : 'expeditionMoveUndone', names), {
                    type: 'info',
                    id: 'map-move-' + move.level
                });
                await clearPendingLevelMove(move.level);
            } catch (error) {
                console.error('Interrupted level move could not be settled', move, error);
            }
        }
        return true;
    };
    initialize = async (): Promise<void> => {
        try {
            this.check();
            const local = await workStorage().rundowns.open();
            this.storeCleanups.push(() => local.close());
            this.doc.exportSnapshots = local.exportSnapshot;
            this.check();
            // 保存时这一关刚在提交里校验过（增量），这里取同一份结论；落盘前后台线程仍按要写的字节全量核一遍，读档的对象是新的，没有可沿用的单元。
            this.doc.projectStore = await openDocumentStore('rundown', local, data => validateRundown(data, {incremental: true}));
            const store = this.doc.projectStore;
            this.storeCleanups.push(() => store.close());
            this.check();
            // Listing first: it records the saved version of each Rundown, which a write is checked against.
            this.doc.savedProjects = await store.list();
            if (await this.finishInterruptedMoves()) this.doc.savedProjects = await store.list();
            this.doc.projectsLoaded = true;
            this.storeCleanups.push(
                store.subscribe((entry?: DocumentEntry) => {
                    // 删除时文档库只发通知、不带条目：那一行由删除自己从清单里去掉，这里只把界面刷一次。
                    if (!entry) {
                        this.emit();
                        return;
                    }
                    const at = this.doc.savedProjects.findIndex(row => row.key === entry.key);
                    if (at < 0) this.doc.savedProjects.push(entry);
                    else this.doc.savedProjects[at] = entry;
                    this.doc.savedProjects = [...this.doc.savedProjects];
                    if (entry.key === this.doc.documentId && entry.status === 'error')
                        this.message('savingError', {detail: entry.error?.message || tr('saveFailed')});
                    this.emit();
                })
            );
        } catch (error) {
            if (this.closed) return;
            // 读取失败也要结束「加载中」：错误由提示承担。
            this.doc.projectsLoaded = true;
            this.message('readError', {detail: errorMessage(error)});
        }
        this.check();
        this.doc.ready = true;
        this.readyResolve?.();
        this.emit();
    };
    /** `?share=`：单张地图直接开成可编辑的个人副本；整份 Rundown 走社区导入对话框。 */
    openSharedProject = async (requested: string): Promise<void> => {
        if (requested === this.handledShare) return;
        this.handledShare = requested;
        try {
            await this.whenReady();
            const item = await communityProject(requested);
            this.check();
            if (!['map', 'rundown'].includes(item.kind)) throw Error(tr('invalid'));
            const [{communityCopy, chooseCommunityImport}, {adoptCarriedEquipment}] = await Promise.all([
                import('../map-community-import.tsx'),
                import('../../../shared/storage/rundown-equipment.ts')
            ]);
            if (item.kind === 'map') {
                const data = communityCopy(item);
                data.name = item.name;
                data.community = {publicationId: item.id};
                data.expeditions[0].publicationId = item.id;
                await adoptCarriedEquipment(data, item.origin, this.signal);
                this.check();
                await this.createStoredProject(data, data.expeditions[0].id);
                return;
            }
            const target = await chooseCommunityImport(this.signal, {
                item,
                records: this.doc.savedProjects,
                load: id => this.doc.readStoredRundown(id).then(value => value ?? undefined)
            });
            if (!target) return;
            await adoptCarriedEquipment(target.data, item.origin, this.signal);
            this.check();
            if (target.kind === 'create') {
                await this.createStoredProject(target.data);
                return;
            }
            if (this.doc.documentId) {
                this.doc.writeQueued();
                await this.doc.projectStore!.flush(this.doc.documentId);
            }
            const latest = await this.doc.readStoredRundown(target.key);
            if (JSON.stringify(latest) !== target.base) throw Error(t('map.theTargetChangedSelectItAndPreviewAgain'));
            serializeRundown(target.data);
            const key = this.doc.projectStore!.edit(target.key, persistRundownDocument(target.data));
            await this.doc.projectStore!.flush(key);
            const saved = this.doc.projectStore!.entry(key);
            if (!saved || saved.status !== 'saved') throw saved?.error || Error(tr('saveFailed'));
            this.doc.savedProjects = await this.doc.projectStore!.list();
            if (this.doc.documentId === key) this.closeDocument();
            this.openRundown(key);
        } catch (error) {
            if (!this.closed) this.message('readError', {detail: errorMessage(error)});
        }
    };
}
/** Whether a commit changed more than the levels' contents: a field outside the levels, the level list, or a level entry's own fields. */
function rundownShellChanged(before: MapRundown, after: MapRundown): boolean {
    const same = (a: object, b: object, skip: string) => {
        const keys = Object.keys(a);
        return (
            keys.length === Object.keys(b).length &&
            keys.every(key => key === skip || (a as Record<string, unknown>)[key] === (b as Record<string, unknown>)[key])
        );
    };
    return (
        !same(before, after, 'expeditions') ||
        before.expeditions.length !== after.expeditions.length ||
        after.expeditions.some((entry, index) => !same(before.expeditions[index]!, entry, 'project'))
    );
}
