import {loadRoomSources, type RoomSourceContext} from '../../../forge/room/room-library-sources.ts';
import {createRoomDocument, roomIdentity, type RoomDefinitionRecord, type RoomLibraryArchive} from '../../../forge/room/room-library-model.ts';
import type {RoomLibraryEntry} from '../../../forge/room/room-library-heads.ts';
import type {RoomResolver} from '../../../forge/room/room-resolution.ts';
import {commitRoomArchive, materializeResolvedRoom} from '../../../forge/map/map-room-library.ts';
import {roomConnectors, roomPartsLoaded} from '../../../forge/map/map-room-references.ts';
import {serializeRundown} from '../../../forge/map/map-rundown.ts';
import {cloneForgeSnapshot, freezeForgeJson} from '../../../forge/json.ts';
import {preloadDataResources} from '../../../forge/lib/data-resource.ts';
import {afterPaint} from '../../../shared/lib/after-paint.ts';
import {mapEditorFirstScreenDataResources} from '../../../forge/lib/data-resource-paths.ts';
import {fixedItemCatalog, type FixedItemCatalogEntry} from '../../../forge/map/map-fixed-placement.ts';
import {roomProfiles, withResolvedPlacements} from '../../../forge/map/map-room-layout.ts';
import {roomExpansionCandidate, type RoomDoorProfile} from '../../../forge/room/room-door-match.ts';
import type {MapModelSource, NativeRoomCatalogTemplate} from '../../../forge/map/map-catalog.ts';
import type {MapRundown, StoredProjectRecord} from '../../../forge/map/map-document.ts';
import type {MapProject, MapRoom, NativeRoomTemplate} from '../../../forge/map/map-types.ts';
import type {NativeGameCatalog, NativeGameData} from '../../../forge/map/map-native-types.ts';
import type {ObjectiveContext} from '../../../forge/map/map-native-objective-context.ts';
import type {CompiledMapGeneration} from '../../../forge/map/map-generation-compile.ts';
import {flushAndAssertDocumentSaved, type DocumentEntry, type DocumentStore} from '../../../shared/storage/document-store.ts';
import {MapDrafts} from './map-drafts.ts';
import {MapSlice} from './map-slice.ts';
import {mapConsumables, mapDataWithConsumables, mapRundownEquipmentReferences, type MapConsumable} from '../../../forge/map/map-consumables.ts';
import {mapDataWithCarryItems} from '../../../forge/map/map-carry-items.ts';
import {evictOnFailure, settled} from '../../../forge/storage/transaction-settle.ts';
import {workStorage} from '../../../shared/host-ports.ts';
import {keepEdition} from './edition.ts';

/** 地图页的文档片：本机作品库（Rundown 列表与文档库）、打开着的那份 Rundown 与当前这一关、房间库与部件展开、
 *  目录（模型、原版房间、定点物品）、字段草稿。改作品只经根 state 的 `change` / `editRundown`，
 *  它们交给共享外壳的撤销历史，外壳再把新样子交回这里（`MapState.adopt`）。 */

/** data/catalogs/low-models.json 的一行。 */
export interface MapCatalogModel extends MapModelSource {
    familyId: string;
    thumbnail?: string;
    triangles?: number;
    dependency?: {modelId: string; hash: string; modId: string; modVersion: string; assetPath: string};
}
/** 原生编辑器外壳（map-native-editor.tsx）给 state 的入口。 */
export interface MapNativeEditorApi {
    subscribe(listener: () => void): () => void;
    getSnapshot(): number;
    generationPreview(): {bundle: CompiledMapGeneration | null; pending: boolean};
    refresh(): void;
    /** 目标弹窗换到另一项任务；不动画布与检查器的选中。 */
    focusObjective(target: ObjectiveContext): void;
    loadAuthoring(): Promise<void>;
    objectiveSummary(): {loaded: false} | {loaded: true; layer: number; name: string; caption: string; referenceValid: boolean; missing: string[]};
    context(): Promise<{data: NativeGameData; catalog: NativeGameCatalog; templates: NativeRoomTemplate[]}>;
}

export class MapDocumentSlice extends MapSlice {
    ready = false;
    catalog: MapCatalogModel[] = [];
    nativeTemplates: NativeRoomCatalogTemplate[] = [];
    defaultEntryId: string | null = null;
    projectStore: DocumentStore<MapRundown> | null = null;
    /** 本机 Rundown 库里各作品最近一次导出的快照（「改动」页的比较基准）。 */
    exportSnapshots: import('../review/map-export-diff.ts').ExportSnapshotStore | null = null;
    savedProjects: StoredProjectRecord[] = [];
    projectsLoaded = false;
    /** 打开着的 Rundown 在文档库里的键。 */
    documentId: string | null = null;
    rundown: MapRundown | null = null;
    /** Exact current document held by the editor shell. Room resolution may replace `rundown`
     * without changing this authoring root; only a new load/write establishes another binding. */
    authoringRundown: MapRundown | null = null;
    /** 当前这一关；Rundown 页上没有。 */
    expeditionId: string | null = null;
    project: MapProject | null = null;
    /** 作品每换一次样子加一（编辑、撤销、重做）：检查结果与撤销提示据此判断是不是还是那一版。 */
    revision = 0;
    /** 房间部件就地展开不换工程对象：数它，按字段订阅的面板才知道要重画部件。 */
    partsRevision = 0;
    /** 定点物品目录来自原生数据的 `Item.Blocks`：第一次用到时读一次。 */
    itemCatalog: FixedItemCatalogEntry[] | null = null;
    consumables: MapConsumable[] = [];
    itemData: NativeGameData | null = null;
    native: MapNativeEditorApi | null = null;
    readonly drafts = new MapDrafts();
    roomResolver: RoomResolver | undefined;
    private roomSourcesPromise: Promise<RoomSourceContext> | undefined;
    private itemCatalogPromise: Promise<FixedItemCatalogEntry[]> | null = null;
    private itemCatalogReferences = '';
    private itemCatalogRevision = 0;
    private profileCache: {templates: NativeRoomCatalogTemplate[]; profileOf: (room: MapRoom) => RoomDoorProfile} | null = null;
    private gridCache: {project: MapProject; profileOf: (room: MapRoom) => RoomDoorProfile; grid: MapProject} | null = null;

    constructor(
        private readonly signal: AbortSignal,
        /** 作品对象在编辑之外换了（换上房间档案、展开房间换进了新的关卡对象）：编辑器把这一份登记成它的作品。 */
        private readonly onRundownReplaced?: (rundown: MapRundown) => void,
        private readonly onSaveFailed?: (error: unknown) => void
    ) {
        super();
    }

    roomSources = (): Promise<RoomSourceContext> => {
        if (this.roomSourcesPromise) return this.roomSourcesPromise;
        const pending = Promise.all([loadRoomSources({signal: this.signal}), preloadDataResources(mapEditorFirstScreenDataResources, this.signal)]).then(
            ([sources]) => sources
        );
        this.roomSourcesPromise = pending;
        void evictOnFailure(pending, () => {
            if (this.roomSourcesPromise === pending) this.roomSourcesPromise = undefined;
        });
        return pending;
    };
    localRoomSnapshot = async (): Promise<RoomLibraryArchive> => {
        const store = await workStorage().rooms.open();
        try {
            return await store.snapshot();
        } finally {
            store.close();
        }
    };
    localRoomHeads = async (): Promise<RoomLibraryEntry[]> => {
        const store = await workStorage().rooms.open();
        try {
            return await store.heads();
        } finally {
            store.close();
        }
    };
    /** 在房间工坊里改地图里的这份房间（放入即复制：地图里存的是放入时的那一版）：房间库里没有这间房，就把地图这份
     *  按原 id 放进库里当草稿；库里这间房正好是地图这一版，直接打开它；库里这间房已经改成了别的样子，就把地图这份复制成
     *  一间新房间（`separate`），不覆盖库里那份。返回要在房间工坊里打开的房间 id。 */
    roomForWorkshop = async (record: RoomDefinitionRecord, closure: RoomLibraryArchive): Promise<{id: string; separate: boolean}> => {
        const store = await workStorage().rooms.open();
        try {
            const id = record.reference.id,
                state = await store.draftState(id);
            if (state.updatedAt === null && state.revision === record.reference.revision) return {id, separate: false};
            const unknown = state.updatedAt === null && state.revision === null,
                copy = structuredClone(record.document);
            if (!unknown) copy.id = createRoomDocument().id;
            await store.adopt(closure, copy);
            return {id: copy.id, separate: !unknown};
        } finally {
            store.close();
        }
    };
    localRoomSnapshotOne = async (id: string): Promise<RoomLibraryArchive> => {
        const store = await workStorage().rooms.open();
        try {
            return await store.snapshotOne(id);
        } finally {
            store.close();
        }
    };
    exportId = (): string | null => (this.documentId && this.expeditionId ? this.documentId + ':' + this.expeditionId : null);
    /** 起始房间可以是任意房间：电梯井照原版，其余房间导出时补一口接在它门口的电梯井（`map-entry-shaft.ts`）。 */
    entryTemplates = (): NativeRoomCatalogTemplate[] => this.nativeTemplates.filter(template => template.kind === 'entry' || roomExpansionCandidate(template));
    roomPartCount = (room: MapRoom): number =>
        roomPartsLoaded(room) ? room.items.length : (this.roomResolver?.factsFor(room.reference)?.parts ?? Object.keys(room.bindings?.parts ?? {}).length);
    validEntry = (): boolean => {
        const project = this.project!;
        return project.rooms.some(row => row.id === project.entryRoomId);
    };
    /** 一间房的门口档案：发布模板带门口几何就用模板，否则按房间自身。平面图、房间选择器与导出读同一份。 */
    roomProfile = (room: MapRoom): RoomDoorProfile => this.profiles()(room);
    private profiles(): (room: MapRoom) => RoomDoorProfile {
        if (this.profileCache?.templates !== this.nativeTemplates)
            this.profileCache = {templates: this.nativeTemplates, profileOf: roomProfiles(this.nativeTemplates)};
        return this.profileCache.profileOf;
    }
    /** 当前这一关的网格：存了格位的房间用自己的格，没存的按生成规则推出来（与导出同一条规则）。 */
    grid = (): MapProject | null => {
        const project = this.project;
        if (!project) return null;
        const profileOf = this.profiles();
        if (this.gridCache?.project !== project || this.gridCache.profileOf !== profileOf)
            this.gridCache = {project, profileOf, grid: withResolvedPlacements(project, profileOf)};
        return this.gridCache.grid;
    };
    /** 每间房自己的门洞（发布模板带 portals，房间库带 connectors）：3D 视口按房间取。 */
    roomDoorwaysByRoom = (source: MapProject): Map<string, ReturnType<typeof roomConnectors>> => {
        const rows = new Map<string, ReturnType<typeof roomConnectors>>();
        for (const room of source.rooms) {
            const template = room.sourcePrefab ? this.nativeTemplates.find(value => value.sourcePrefab === room.sourcePrefab) : null;
            const reference = room.reference;
            const record =
                !template && reference ? this.rundown?.roomLibrary?.rooms.find(row => roomIdentity(row.reference) === roomIdentity(reference)) : null;
            const connectors = template
                ? template.room?.portals || []
                : record?.document.connectors || this.roomResolver?.factsFor(reference)?.connectors || [];
            rows.set(room.id, roomConnectors({size: room.size, connectors}));
        }
        return rows;
    };

    /** 把冻结关卡里的一间房换成展开后的副本：只换 `rundown` 与当前关，`authoringRundown` 不动（和房间档案换根同理）。 */
    private replaceRoom(room: MapRoom, expanded: MapRoom): void {
        const rundown = this.rundown;
        if (!rundown) return;
        const expeditions = rundown.expeditions.map(entry => {
            const index = entry.project.rooms.indexOf(room);
            if (index < 0) return entry;
            const rooms = [...entry.project.rooms];
            rooms[index] = expanded;
            return {...entry, project: keepEdition(entry.project, freezeForgeJson(cloneForgeSnapshot({...entry.project, rooms})))};
        });
        this.rundown = keepEdition(rundown, {...rundown, expeditions});
        if (this.expeditionId) this.project = this.rundown.expeditions.find(entry => entry.id === this.expeditionId)?.project ?? this.project;
    }
    /** 房间部件显式展开：进入某间房编辑、渲染、导出、计数时才解码，同一版只做一次。返回是否真的展开了新的。 */
    async loadRoomParts(rooms: readonly MapRoom[]): Promise<boolean> {
        const resolver = this.roomResolver;
        if (!resolver) return false;
        let loaded = false;
        for (const room of rooms)
            if (room && !roomPartsLoaded(room)) {
                const previousRevision = this.partsRevision,
                    previousRundown = this.rundown;
                try {
                    // 提交过的关卡整关冻结，引用形状的房间不能原地展开：在副本上展开，再换进作品。
                    if (Object.isFrozen(room)) this.replaceRoom(room, await materializeResolvedRoom({...room}, resolver));
                    else await materializeResolvedRoom(room, resolver);
                    loaded = true;
                    if (this.roomResolver === resolver) this.partsRevision++;
                } finally {
                    // 追加修订会换档案对象；逐间同步，后续房间等待或失败时已展开的房间仍可保存。
                    if (this.roomResolver === resolver && !this.signal.aborted) {
                        if (this.rundown?.roomLibrary !== resolver.library) this.bindRoomArchive();
                        // 换进了展开后的关卡对象：先登记，读这一关波次表的人才找得到这件作品的后台线程，不在页面线程里编。
                        else if (this.rundown !== previousRundown) this.onRundownReplaced?.(this.rundown!);
                        if (this.partsRevision !== previousRevision || this.rundown !== previousRundown) this.emit();
                    }
                }
            }
        return loaded;
    }
    /** 选点、预览和命令读展开后的房间，不换进作品，避免使正在提交的编辑失效。 */
    async expandedRoom(room: MapRoom): Promise<MapRoom> {
        return roomPartsLoaded(room) || !this.roomResolver ? room : materializeResolvedRoom({...room}, this.roomResolver);
    }
    /** 这次编辑带进来的房间档案并进 Rundown 的房间库。 */
    adoptRoomArchive(archive: RoomLibraryArchive): RoomLibraryArchive {
        const committed = commitRoomArchive(this.rundown!.roomLibrary, archive);
        this.roomResolver?.adopt(committed);
        return this.roomResolver?.library ?? committed;
    }
    /** 换了 Rundown 根（撤销、重做）：房间解析器跟上这一版的房间库。 */
    bindRoomArchive(): void {
        if (!this.roomResolver || !this.rundown?.roomLibrary) return;
        this.roomResolver.adopt(this.rundown.roomLibrary);
        this.rundown = keepEdition(this.rundown, {...this.rundown, roomLibrary: this.roomResolver.library});
        this.onRundownReplaced?.(this.rundown);
    }

    // ---- 本机文档库 ----
    saveEntry = (): DocumentEntry | undefined => (this.documentId ? this.projectStore?.entry(this.documentId) : undefined);
    /** 一笔编辑交给文档库（整份写成文字、记恢复草稿）放在这一帧画出来以后：连着几笔只写最后一份。等落盘的入口先把它写进去。 */
    private unsaved: {key: string; rundown: MapRundown} | null = null;
    get savePending(): boolean {
        return this.unsaved !== null;
    }
    queueSave(key: string, rundown: MapRundown): void {
        const first = !this.unsaved;
        this.unsaved = {key, rundown};
        if (first)
            afterPaint(() => {
                try {
                    this.writeQueued();
                } catch (error) {
                    this.onSaveFailed?.(error);
                }
            });
    }
    /** 排着的那一笔现在写进文档库；写不进去时抛出（文档库拒绝的原因）。 */
    writeQueued(): void {
        const pending = this.unsaved;
        if (!pending) return;
        this.unsaved = null;
        this.projectStore!.edit(pending.key, pending.rundown);
    }
    async flushAndAssert(key: string): Promise<void> {
        this.writeQueued();
        await flushAndAssertDocumentSaved(this.projectStore!, key);
    }
    /** 打开、复制与跨工程操作共用完整加载边界；文档库负责校验设备记录与恢复草稿。 */
    async readStoredRundown(key: string, options: {reload?: boolean; resume?: boolean} = {}): Promise<MapRundown | null> {
        await preloadDataResources(mapEditorFirstScreenDataResources, this.signal);
        this.writeQueued();
        return this.projectStore!.get(key, options);
    }
    async writeRundown(key: string, data: MapRundown): Promise<string> {
        await preloadDataResources(mapEditorFirstScreenDataResources, this.signal);
        serializeRundown(data);
        this.writeQueued();
        const saved = this.projectStore!.edit(key, data);
        await this.flushAndAssert(saved);
        return saved;
    }
    refreshWorkshop = async (): Promise<void> => {
        this.savedProjects = await this.projectStore!.list();
        this.projectsLoaded = true;
        this.emit();
    };

    async reloadItemCatalog(): Promise<FixedItemCatalogEntry[]> {
        await settled(this.itemCatalogPromise); // 上一次读取的失败已由它的调用方得到；这里是重读，下面的 loadItemCatalog 会重新报错
        this.itemCatalogPromise = null;
        return this.loadItemCatalog();
    }
    loadItemCatalog = (): Promise<FixedItemCatalogEntry[]> => {
        const references = mapRundownEquipmentReferences(this.rundown ?? {}),
            key = JSON.stringify([references, this.rundown?.carryItems ?? []]);
        if (key !== this.itemCatalogReferences) this.itemCatalogPromise = null;
        if (this.itemCatalogPromise) return this.itemCatalogPromise;
        this.itemCatalogReferences = key;
        const revision = ++this.itemCatalogRevision;
        return (this.itemCatalogPromise = (async () => {
            this.signal.throwIfAborted();
            if (!this.native) throw Error('native editor unavailable');
            const {loadRundownEquipmentCatalog, loadRundownEquipment} = await import('../../../shared/storage/rundown-equipment.ts');
            this.signal.throwIfAborted();
            const {data} = await this.native.context(),
                catalog = await loadRundownEquipmentCatalog(this.signal);
            const consumables = mapConsumables(await loadRundownEquipment(catalog, {weapons: references}, this.signal, {requirePackageIdentity: false}), data);
            this.signal.throwIfAborted();
            if (
                revision !== this.itemCatalogRevision ||
                key !== JSON.stringify([mapRundownEquipmentReferences(this.rundown ?? {}), this.rundown?.carryItems ?? []])
            )
                return this.loadItemCatalog();
            // Every source stays selectable; only unambiguous aliases enter the numeric preview.
            // The normal export resolver retains its strict collision check.
            const counts = new Map<number, number>();
            for (const row of consumables) counts.set(row.state.blockId, (counts.get(row.state.blockId) ?? 0) + 1);
            const unique = consumables.filter(row => counts.get(row.state.blockId) === 1);
            const withCarry = mapDataWithCarryItems(data, this.rundown?.carryItems),
                carryRows = (withCarry.Item?.Blocks ?? []).slice(data.Item?.Blocks.length ?? 0);
            const itemData = mapDataWithConsumables(
                withCarry,
                catalog,
                unique.map(row => row.state)
            );
            this.consumables = consumables;
            this.itemData = itemData;
            this.itemCatalog = [...fixedItemCatalog(data?.Item?.Blocks ?? []), ...fixedItemCatalog(carryRows), ...consumables.map(row => row.entry)];
            this.emit();
            return this.itemCatalog;
        })().catch(error => {
            if (revision === this.itemCatalogRevision) this.itemCatalogPromise = null;
            throw error;
        }));
    };
}
