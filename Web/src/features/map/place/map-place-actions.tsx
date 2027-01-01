import {showMapMediaDialog, type MapMediaDraft} from './map-media-dialog.tsx';
import {closeAdd, openAdd} from './map-add-context.ts';
import {addTerminalToZone} from '../state/map-terminal-actions.ts';
import {mapEnemyFamilies} from '../../../forge/map/map-enemy-candidates.ts';
import {editPlacementList} from '../../../forge/map/map-placement-list-model.ts';
/** 「放置」面板的格子落到地图上：一个入口给 3D 地面、2D 画布房间与点格子三种来路共用。
 *  拖到 3D 地面就写那一点；其余来路暂存待新增对象，作者点击可见地面后才写入工程。
 *  发电机先选落点再选用途；其它任务设备先选任务角色。准备完成才写进 `MapRoom.fixedItems`。
 *  随机放置不指定点：写进区域的随机分布（敌人预算、补给倍率、物品分布表、钥匙候选区域）。 */
import {useId, useState, type FormEvent} from 'react';
import {t} from '../../../shared/i18n/i18n.ts';
import {Button, IconButton} from '../../../shared/ui/button.tsx';
import {Tooltip, TooltipContent, TooltipTrigger} from '../../../shared/ui/tooltip.tsx';
import {Plus, Settings2} from 'lucide-react';
import {DialogShellBody, openDialogShell} from '../../../shared/editor/dialog-shell.tsx';
import {RadioGroup, RadioGroupItem} from '../../../shared/ui/radio-group.tsx';
import {
    addRandomBulkheadKey,
    bulkheadKeyItemId,
    placeFixedItem,
    placeFixedEnemy,
    resourcePackUses,
    type FixedItemChoice
} from '../../../forge/map/map-fixed-placement.ts';
import {roomDropPoint, roomPlacementGround} from './map-ground-picker.tsx';
import {loadSpawnData} from '../state/map-panel-data.ts';
import {bulkheadKeyRowPrefix, isMissionItem, randomItemRows, setRandomItem, setRandomSupply, supplyItems} from '../../../forge/map/map-spawn-lists.ts';
import {installAuthoredEnemy} from '../../../forge/map/map-enemy-candidates.ts';
import {loadEnemyMapVariant} from '../../enemy-editor/enemy-map-variant.ts';
import {readEnemyMapLibrary} from '../../enemy-editor/enemy-map-library.ts';
import {enemySourcesQuery} from '../../enemy-editor/enemy-workspace.ts';
import {prototypeById} from '../../../forge/enemy/enemy-editor-model.ts';
import {fixedTaskRoleKey, isFixedTaskObject} from '../../../forge/map/map-fixed-task-objects.ts';
import {zoneTitle} from '../../../forge/map/map-zone-alias.ts';
import type {MapProject} from '../../../forge/map/map-types.ts';
import {placementRoomFacts} from '../../../forge/map/map-validation-placement.ts';
import {placementRoomLocatable} from '../../../forge/map/map-room-locators.ts';
import {dismiss, notify} from '../../../shared/ui/toast.tsx';

import {ChoiceField} from '../inspector/map-fields.tsx';
import {roomTitle} from '../../../forge/map/map-room-title.ts';
import type {MapSelection, MapState} from '../state/map-state.ts';
import {placementErrorText, roleRoomProblem, roleZones, taskRoles, taskRolesAt, type TaskDeviceKind, type TaskRole} from '../../../forge/map/map-task-roles.ts';
import {ensureRundownEquipmentReference, equipmentReferenceKey, type RundownEquipmentReference} from '../../../forge/rundown-equipment-reference.ts';
import {type SentryToolChoice} from '../inspector/map-system-objects.tsx';
import {lockSentryTool} from '../../../forge/map/map-sentry-equipment.ts';
import {placedModelPrototypes} from '../../../forge/map/map-placed-model.ts';
import {
    addImageBoard,
    addInteractionDevice,
    addInteractionToModel,
    addPlacedModel,
    addSceneScan,
    addSentry,
    addTextSign,
    addTriggerZone
} from '../../../forge/map/map-place-objects.ts';
import type {ModelAttachmentSource} from '../../../forge/model-assembly.ts';
import {createPlacedModelRule, makePlacedModelRuleId} from '../../../forge/map/map-placed-model-rules.ts';
import {changePlacedTaskDeviceRole, createOrdinaryTerminal, createPlacedTaskDevice, type TaskRolePick} from '../../../forge/map/map-device-transactions.ts';
import {requestTaskSetup, taskRoleObjective} from '../map-task-context.ts';
import {sameEdition} from '../state/edition.ts';
export type {TaskRolePick} from '../../../forge/map/map-device-transactions.ts';

export type PaletteEntry =
    | {kind: 'model'; id: string; title: string; prototypeId?: string; source?: ModelAttachmentSource; count?: number}
    | {kind: 'text-sign' | 'image-board'; id: string; title: string; media?: MapMediaDraft}
    | {kind: 'model-picker'; id: string; title: string}
    /** 用模型新建一件任务品：建好后照常选「随机 / 定点」放进去。 */
    | {kind: 'carry-item-new'; id: string; title: string}
    | {kind: 'trigger'; id: string; title: string}
    | {kind: 'controller'; id: string; title: string}
    | {kind: 'container'; id: string; containerType: 'box' | 'locker'; title: string}
    | {kind: 'scan'; id: string; scanId: number; title: string}
    | {kind: 'enemy'; id: string; family: string; title: string; workId?: string}
    | {kind: 'item'; id: string; itemId: number; amount: number; title: string; mine?: boolean; reference?: RundownEquipmentReference}
    | {kind: 'door-key'; id: string; doorId: string; title: string}
    | {kind: 'door-key-flow'; id: string; doorId: string; title: string}
    | {kind: 'task'; id: string; device: TaskDeviceKind; title: string}
    | {kind: 'terminal'; id: string; title: string}
    | {kind: 'interaction'; id: string; title: string; prototypeId?: string; source?: ModelAttachmentSource; placedModelId?: string}
    | {kind: 'shuttlebox'; id: string; title: string}
    | {kind: 'mechanism'; id: string; title: string; mechanismId: string}
    | {kind: 'sentry'; id: string; title: string; gearId?: number; tool?: SentryToolChoice};

/** 自制消耗品：放进地图时把它的装备引用登记到整份 Rundown（游戏才认得这件物品），再写定点物品。
 *  放置面板与区域添加弹窗共用这一条。 */
export function placeConsumable(store: MapState, reference: RundownEquipmentReference, roomId: string, amount: number, position?: number[]): string | null {
    let placed = '';
    const changed = withConsumable(store, reference, (project, consumable) => {
        try {
            placed = placeFixedItem(project, roomId, {kind: 'item', itemId: consumable.state.blockId, amount, reference: consumable.item.reference}, position);
        } catch (error) {
            throw Error(placementErrorText(error));
        }
    });
    return changed ? placed : null;
}
/** 一次改动里登记自制消耗品的装备引用，再改当前关。 */
function withConsumable(
    store: MapState,
    reference: RundownEquipmentReference,
    write: (project: MapProject, consumable: MapState['doc']['consumables'][number]) => void
): boolean {
    const matches = store.doc.consumables.filter(row => equipmentReferenceKey(row.item.reference) === equipmentReferenceKey(reference)),
        expeditionId = store.doc.expeditionId;
    if (matches.length !== 1 || !expeditionId) return false;
    const consumable = matches[0]!;
    return store.editRundown(rundown => {
        const project = rundown.expeditions.find(row => row.id === expeditionId)!.project;
        ensureRundownEquipmentReference(rundown, consumable.item.reference);
        write(project, consumable);
    });
}

/** 关卡哨戒炮：原版哨戒炮写装备编号，自制哨戒炮锁定作品版本；位置是房间地面上的点，和定点物品同一坐标。 */
async function placeSentry(
    store: MapState,
    entry: Extract<PaletteEntry, {kind: 'sentry'}>,
    roomId: string,
    position: number[],
    isCurrent: () => boolean
): Promise<boolean> {
    const tool = entry.tool ? await lockSentryTool(entry.tool.item, entry.tool.catalog) : undefined;
    if (!isCurrent()) return false;
    if (!placementProject(store)) return false;
    const gear = tool ? {tool} : entry.gearId ? {gearId: entry.gearId} : null;
    if (!gear) return false;
    const select: MapSelection = {id: '', type: 'system-object', roomId};
    return store.change(
        next => {
            select.id = addSentry(next, roomId, [position[0] ?? 0, position[1] ?? 0, position[2] ?? 0], gear).id;
        },
        {select}
    );
}

/** 定点放进一间房；随机写进一个区域的随机分布。 */
export type PlaceMode = 'fixed' | 'random';
/** 拖动中的格子与它支持的放法：`dragover` 读不到拖动数据，落点要先知道拖的是什么、怎么放，所以模块里记着这一次拖动。 */
export interface PaletteDrag {
    entry: PaletteEntry;
    modes: readonly PlaceMode[];
}
export const PALETTE_DRAG = 'application/x-forge-map-palette';
let dragging: PaletteDrag | null = null;
export const setPaletteDrag = (drag: PaletteDrag | null): void => {
    dragging = drag;
};
export const paletteDrag = (): PaletteDrag | null => dragging;
/** 平面图上落在区域里，能随机就随机；3D 里落在房间地面上，能定点就定点。只支持另一种放法的照它自己的来。 */
export const paletteDropMode = (drag: PaletteDrag, canvas: '2d' | '3d'): PlaceMode => {
    const wanted = canvas === '2d' ? 'random' : 'fixed';
    return drag.modes.includes(wanted) ? wanted : drag.modes[0]!;
};
/** 这次拖动能不能落在这里：定点要落在能放东西的房间里（落在区域空白处时再选房间），随机落在任何区域或它的房间上都行。 */
export const paletteDropValid = (drag: PaletteDrag | null, canvas: '2d' | '3d', placeable: ReadonlySet<string>, roomId?: string): boolean =>
    !!drag && (paletteDropMode(drag, canvas) === 'random' || !roomId || placeable.has(roomId));
/** 放法和地方都定了就能放：没有外形、数量、文字这些还要作者填的。 */
export function placesDirectly(project: MapProject, entry: PaletteEntry, mode: PlaceMode, at: {roomId?: string; zoneId?: string}): boolean {
    if (entry.kind === 'interaction' || entry.kind === 'mechanism') return false;
    if (entry.kind === 'model' && entry.source && mode === 'random') return false;
    if ((entry.kind === 'text-sign' || entry.kind === 'image-board') && !entry.media) return false;
    return mode === 'random' ? project.zones.some(zone => zone.id === at.zoneId) : !!at.roomId && paletteRoomIds(project).has(at.roomId);
}
export function paletteEntryModes(store: MapState, entry: PaletteEntry): readonly PlaceMode[] {
    if (entry.kind === 'shuttlebox') return ['random'];
    if (entry.kind === 'terminal' || entry.kind === 'door-key') return ['fixed', 'random'];
    if (entry.kind === 'task') return entry.device === 'generator' ? ['fixed', 'random'] : ['fixed'];
    if (entry.kind === 'enemy') {
        const family = mapEnemyFamilies(store.doc.catalog).find(row => row.family === entry.family);
        return [...(family?.fixed ? ['fixed' as const] : []), ...(family?.random ? ['random' as const] : [])];
    }
    if (entry.kind === 'item') return ['fixed', 'random'];
    // 模型库或工坊的模型可以随机放；原版房间零件原型、文字牌和图片板只能定点。
    if (entry.kind === 'model' && entry.source) return ['fixed', 'random'];
    return ['fixed'];
}
/** 格子落到画布上：随机写进落点所在的区域，定点放进落点所在的房间（3D 里带地面点；平面图没有位置，接着去 3D 点）。
 *  什么都不用再填的直接放，其余打开同一个添加窗口，落点已经带上。 */
export async function dropPaletteEntry(
    store: MapState,
    drag: PaletteDrag,
    canvas: '2d' | '3d',
    at: {roomId?: string; zoneId: string; position?: number[]}
): Promise<void> {
    const {entry} = drag,
        mode = paletteDropMode(drag, canvas);
    closeAdd(store);
    if (!store.doc.project || !placesDirectly(store.doc.project, entry, mode, at)) {
        openAdd(store, {...at, entry, mode});
        return;
    }
    const placed = mode === 'random' ? await placeRandomEntry(store, entry, at.zoneId) : await placePaletteEntry(store, entry, {...at, roomId: at.roomId!});
    if (placed === false && !store.signal.aborted) store.report(Error(t('mapAdd.notAdded')));
}

/** 拖放、点选和房间选择共用游戏定位规则，起始电梯与片段房间不能成为有效落点。 */
export const paletteRoomIds = (project: MapProject): Set<string> =>
    new Set(
        placementRoomFacts(project)
            .filter(placementRoomLocatable)
            .map(room => room.id)
    );

/** 放置时的当前关。作品还没读完（或刚换了一份）时没有当前关：明确告诉作者等它读完，不悄悄什么都不做。 */
function placementProject(store: MapState): MapProject | null {
    const project = store.doc.project;
    if (!project) notify(t('mapShell.place.levelLoading'), {id: 'map-drop-floor'});
    return project;
}

/** 写一件定点物品（含任务设备），使用同一份房间地面位置。 */
function placeChoice(store: MapState, choice: FixedItemChoice, roomId: string, position?: number[]): boolean {
    const project = placementProject(store);
    if (!project) return false;
    if (!paletteRoomIds(project).has(roomId)) {
        notify(t('mapShell.place.roomUnavailable'), {id: 'map-drop-floor'});
        return false;
    }
    const select: MapSelection = {id: '', type: 'fixed-item', roomId};
    const placed = store.change(
        project => {
            try {
                select.id = placeFixedItem(project, roomId, choice, position);
            } catch (error) {
                throw Error(placementErrorText(error));
            }
        },
        {select}
    );
    return placed;
}

interface PendingPalettePlacement {
    entry: PaletteEntry;
    target: MapSelection;
    choice?: TaskRolePick;
    roleKey?: string;
    committing: boolean;
}
const pendingPlacements = new WeakMap<MapState, PendingPalettePlacement>();
/** 待新增对象不属于工程，切换选择或离开摆放即丢弃。 */
export function pendingPalettePlacement(store: MapState): PendingPalettePlacement | undefined {
    const pending = pendingPlacements.get(store);
    if (pending && store.sel.pointPlacement !== pending.target) {
        pendingPlacements.delete(store);
        return undefined;
    }
    return pending;
}
export function cancelPalettePlacement(store: MapState): boolean {
    if (!pendingPalettePlacement(store)) return false;
    pendingPlacements.delete(store);
    store.cancelPointPlacement();
    dismiss('map-place-result');
    return true;
}
/** 退出定点摆放（Esc、摆放条的按钮和命令共用这一份）：放置面板的待放条目先退出；刚新增的对象连同摆放一起取消，已有的对象留在原位。 */
export function exitPlacement(store: MapState): void {
    if (cancelPalettePlacement(store)) return;
    if (store.placingCreated()) store.cancelCreatedPlacement();
    else store.cancelPointPlacement();
}
export async function commitPalettePlacement(store: MapState, roomId: string, position: number[]): Promise<boolean> {
    const pending = pendingPalettePlacement(store);
    if (!pending || pending.committing) return false;
    pending.committing = true;
    try {
        const placed = await writePaletteEntry(
            store,
            pending.entry,
            {roomId, position},
            pending.choice,
            () => pendingPalettePlacement(store) === pending,
            pending.roleKey
        );
        if (placed) {
            if (pending.entry.kind === 'task') store.view.taskPlacement = null;
            if (pendingPlacements.get(store) === pending) {
                pendingPlacements.delete(store);
                if (store.sel.pointPlacement === pending.target) store.cancelPointPlacement();
            }
            store.inspect();
            const interaction = pending.entry.kind === 'interaction';
            if (interaction) store.openInspectorTab('when');
            notify(t(interaction ? 'mapInteractionPoint.placed' : 'mapPlacement.addedAtPoint'), {type: 'success', id: 'map-place-result'});
        }
        return placed === true;
    } finally {
        pending.committing = false;
    }
}

/** 没有作者点过的落点时先进入摆放；只有明确落点能创建对象，没有默认点。 */
export async function placePaletteEntry(
    store: MapState,
    entry: PaletteEntry,
    at: {roomId: string; position?: number[]; taskRoleKey?: string; taskRole?: TaskRolePick}
): Promise<boolean | null> {
    // 原版传送箱只有区域随机生成，不接受房间坐标，也不进入定点摆放。
    if (entry.kind === 'shuttlebox' || entry.kind === 'door-key-flow' || entry.kind === 'model-picker' || entry.kind === 'carry-item-new') return false;
    const project = placementProject(store);
    if (!project || !store.doc.drafts.commitAll().ok) return false;
    if ((entry.kind === 'text-sign' || entry.kind === 'image-board') && !entry.media) {
        const media = await showMapMediaDialog(entry.kind, store.signal);
        if (!media || store.signal.aborted || !sameEdition(store.doc.project, project)) return false;
        entry = {...entry, media};
    }
    if (entry.kind === 'interaction' && entry.placedModelId) {
        const placedModelId = entry.placedModelId,
            model = project.placedModels?.find(row => row.id === placedModelId);
        if (!model || (project.interactionPoints ?? []).some(point => point.appearance?.placedModelId === model.id)) return false;
        const select: MapSelection = {id: '', type: 'interaction-point', roomId: model.roomId};
        const added = store.change(
            next => {
                select.id = addInteractionToModel(next, next.placedModels!.find(row => row.id === placedModelId)!).id;
            },
            {select}
        );
        if (added) {
            store.inspect();
            store.openInspectorTab('when');
            notify(t('mapInteractionPoint.placed'), {type: 'success', id: 'map-place-result'});
        }
        return added;
    }
    let choice: TaskRolePick | undefined, roleKey: string | undefined;
    if (entry.kind === 'task') {
        roleKey = at.taskRoleKey ?? (store.view.taskPlacement?.device === entry.device ? store.view.taskPlacement.roleKey : undefined);
        if (roleKey && !taskRoles(project, entry.device).some(role => role.key === roleKey)) {
            store.report(Error(t('map.changedProject')));
            return false;
        }
        if (!taskRoles(project, entry.device).length && entry.device !== 'generator') {
            await requestTaskSetup(store, entry.device, at.roomId);
            return true;
        }
        if (entry.device !== 'generator') {
            const picked = at.taskRole ?? (await chooseTaskRole(store, entry.device, at.roomId, undefined, {roleKey}));
            if (!picked || !sameEdition(store.doc.project, project)) return false;
            choice = picked;
            if (picked.roomId !== at.roomId) at = {roomId: picked.roomId};
        }
    }
    if (!paletteRoomIds(project).has(at.roomId)) {
        notify(t('mapShell.place.roomUnavailable'), {id: 'map-drop-floor'});
        return false;
    }
    if (at.position) {
        const placed = await writePaletteEntry(
            store,
            entry,
            {roomId: at.roomId, position: at.position},
            choice,
            () => sameEdition(store.doc.project, project),
            roleKey
        );
        if (placed) {
            if (entry.kind === 'task') store.view.taskPlacement = null;
            store.inspect();
            const interaction = entry.kind === 'interaction';
            if (interaction) store.openInspectorTab('when');
            notify(t(interaction ? 'mapInteractionPoint.placed' : 'mapPlacement.addedAtPoint'), {type: 'success', id: 'map-place-result'});
        }
        return placed;
    }
    if (!(await store.setSelection({type: 'room', id: at.roomId, roomId: at.roomId}, {revealInspector: false}))) return false;
    const target: MapSelection = {
        id: crypto.randomUUID(),
        type:
            entry.kind === 'model' || entry.kind === 'text-sign' || entry.kind === 'image-board'
                ? 'model'
                : entry.kind === 'enemy'
                  ? 'enemy'
                  : entry.kind === 'sentry'
                    ? 'system-object'
                    : entry.kind === 'interaction'
                      ? 'interaction-point'
                      : 'fixed-item',
        roomId: at.roomId
    };
    // 定点新增只在 3D 真实地面上选点：直接切到 3D。
    pendingPlacements.set(store, {entry, target, choice, roleKey, committing: false});
    store.sel.pointPlacement = target;
    dismiss('map-place-result');
    store.show3D();
    store.revealViewport();
    return true;
}

/** 唯一新增提交路径：必须携带实际点击或拖放的落点。 */
async function writePaletteEntry(
    store: MapState,
    entry: PaletteEntry,
    at: {roomId: string; position: number[]},
    choice?: TaskRolePick,
    isCurrent: () => boolean = () => true,
    roleKey?: string
): Promise<boolean | null> {
    const current = placementProject(store);
    if (!current || !store.doc.drafts.commitAll().ok) return false;
    const room = current.rooms.find(row => row.id === at.roomId);
    if (!room || at.position.length !== 3 || at.position.some(value => !Number.isFinite(value))) return false;
    try {
        if (entry.kind === 'task' && entry.device === 'generator') {
            const picked = await chooseTaskRole(store, entry.device, at.roomId, undefined, {roleKey, atPoint: true});
            if (!picked) return null;
            if (picked.roomId !== at.roomId || !sameEdition(store.doc.project, current) || !isCurrent()) return false;
            choice = picked;
        }
        if (entry.kind !== 'task' && !paletteRoomIds(current).has(at.roomId)) {
            notify(t('mapShell.place.roomUnavailable'), {id: 'map-drop-floor'});
            return false;
        }
        switch (entry.kind) {
            case 'text-sign':
            case 'image-board': {
                const media = entry.media;
                if (!media || media.kind !== entry.kind) return false;
                const position: [number, number, number] = [at.position[0], at.position[1], at.position[2]];
                const select: MapSelection = {id: '', type: 'model', roomId: at.roomId};
                return store.change(
                    next => {
                        select.id = (
                            media.kind === 'text-sign'
                                ? addTextSign(next, at.roomId, {text: media.text, size: media.size, rotation: media.rotation, position})
                                : addImageBoard(next, at.roomId, {picture: media.picture, size: media.size, rotation: media.rotation, position})
                        ).id;
                    },
                    {select}
                );
            }
            case 'model': {
                const prototype = placedModelPrototypes.find(row => row.id === entry.prototypeId);
                if (!prototype && !entry.source) return false;
                const position: [number, number, number] = [at.position[0] ?? 0, at.position[1] ?? 0, at.position[2] ?? 0];
                const select: MapSelection = {id: '', type: 'model', roomId: at.roomId};
                return store.change(
                    project => {
                        select.id = addPlacedModel(
                            project,
                            at.roomId,
                            entry.title,
                            entry.source ? {source: entry.source} : {prototype: prototype!},
                            position
                        ).id;
                    },
                    {select}
                );
            }
            case 'interaction': {
                const prototype = placedModelPrototypes.find(row => row.id === (entry.prototypeId ?? 'station-control'));
                if (!prototype && !entry.source) return false;
                const position: [number, number, number] = [at.position[0] ?? 0, at.position[1] ?? 0, at.position[2] ?? 0];
                const select: MapSelection = {id: '', type: 'interaction-point', roomId: at.roomId};
                return store.change(
                    project => {
                        select.id = addInteractionDevice(
                            project,
                            at.roomId,
                            entry.title,
                            entry.source ? {source: entry.source} : {prototype: prototype!},
                            position
                        ).point.id;
                    },
                    {select}
                );
            }
            case 'trigger': {
                const select: MapSelection = {id: '', type: 'trigger-zone', roomId: at.roomId};
                return store.change(
                    project => {
                        select.id = addTriggerZone(project, at.roomId, entry.title, {position: at.position as [number, number, number]}).id;
                    },
                    {select}
                );
            }
            case 'controller':
                return placeChoice(store, {kind: 'bulkhead-controller'}, at.roomId, at.position);
            case 'model-picker':
            case 'carry-item-new':
                return false;
            case 'terminal': {
                const data = await loadSpawnData(store);
                if (!sameEdition(store.doc.project, current) || !isCurrent()) return false;
                const select: MapSelection = {id: '', type: 'fixed-item', roomId: at.roomId};
                return store.change(
                    project => {
                        select.id = createOrdinaryTerminal(project, data, at.roomId, at.position);
                    },
                    {select}
                );
            }
            case 'scan': {
                await roomPlacementGround(store, room);
                const data = await loadSpawnData(store);
                if (!sameEdition(store.doc.project, current) || !isCurrent()) return false;
                const changed = store.change(project => {
                    addSceneScan(project, data, at.roomId, entry.scanId, at.position);
                });
                if (changed) await store.setSelection({type: 'zone', id: room.zoneId});
                return changed;
            }
            case 'shuttlebox':
                return false;
            case 'door-key-flow':
                return false;
            case 'container':
                return placeChoice(store, {kind: 'container', containerType: entry.containerType}, at.roomId, at.position);
            case 'enemy': {
                let variant: Awaited<ReturnType<typeof loadEnemyMapVariant>> | undefined;
                if (entry.workId) {
                    const library = await readEnemyMapLibrary(await enemySourcesQuery.queryFn({signal: store.signal})),
                        work = library.works.find(row => row.draft.id === entry.workId);
                    const prototype = work && prototypeById(library.sources.profile, work.draft.prototypeId);
                    if (!work || !prototype || library.problems.some(row => row.id === entry.workId)) throw Error(t('enemy.mapWorkUnavailable'));
                    variant = await loadEnemyMapVariant(work.draft, prototype, store.signal);
                    if (!sameEdition(store.doc.project, current) || !isCurrent()) return false;
                }
                const select: MapSelection = {id: '', type: 'enemy', roomId: at.roomId};
                return store.change(
                    project => {
                        if (variant) installAuthoredEnemy(project, variant);
                        select.id = placeFixedEnemy(project, at.roomId, entry.family, at.position, variant ? {$ref: 'block', id: variant.blockId} : undefined);
                    },
                    {select}
                );
            }
            case 'item': {
                if (!entry.mine) return placeChoice(store, {kind: 'item', itemId: entry.itemId, amount: entry.amount}, at.roomId, at.position);
                if (!entry.reference) return false;
                const id = placeConsumable(store, entry.reference, at.roomId, entry.amount, at.position);
                if (!id) return false;
                await store.setSelection({id, type: 'fixed-item', roomId: at.roomId}, {revealInspector: false});
                return true;
            }
            case 'sentry':
                return placeSentry(store, entry, at.roomId, at.position, isCurrent);
            case 'mechanism':
                return false;
            case 'door-key':
                return placeChoice(store, {kind: 'door-key', doorId: entry.doorId}, at.roomId, at.position);
            case 'task': {
                const picked = choice;
                if (!picked || picked.roomId !== at.roomId) return false;
                if (!picked.createPlacement) return placeChoice(store, picked.choice, at.roomId, at.position);
                const select: MapSelection = {id: '', type: 'fixed-item', roomId: at.roomId};
                return store.change(
                    project => {
                        select.id = createPlacedTaskDevice(project, picked, at.position);
                    },
                    {select}
                );
            }
        }
    } catch (error) {
        store.report(Error(placementErrorText(error)));
        return false;
    }
}

/** 随机放置：不指定点，写进区域的随机分布，放完选中区域里对应的那一条，右栏改数量。
 *  敌人加一条区域敌人预算；补给包加一满包的次数；其余物品在同一张分布表里多一次生成；门钥匙改在这个区域随机生成。 */
export async function placeRandomEntry(store: MapState, entry: PaletteEntry, zoneId: string): Promise<boolean> {
    if (!placementProject(store) || !store.doc.drafts.commitAll().ok) return false;
    const documentId = store.doc.documentId,
        expeditionId = store.doc.expeditionId;
    const isContextCurrent = () => !store.signal.aborted && store.doc.documentId === documentId && store.doc.expeditionId === expeditionId;
    try {
        switch (entry.kind) {
            case 'terminal': {
                const changed = await addTerminalToZone(store, zoneId);
                if (changed) store.inspect();
                return changed;
            }
            case 'model': {
                if (!entry.source || !store.doc.project?.zones.some(zone => zone.id === zoneId)) return false;
                const rule = createPlacedModelRule(makePlacedModelRuleId(), entry.title, [zoneId], entry.source, entry.count ?? 1);
                const changed = store.change(
                    next => {
                        (next.placedModelRules ??= []).push(rule);
                    },
                    {select: {type: 'zone', id: zoneId}}
                );
                if (changed) store.inspect();
                return changed;
            }
            case 'task': {
                if (entry.device !== 'generator') return false;
                const changed = store.change(
                    next => {
                        const zone = next.zones.find(row => row.id === zoneId);
                        if (!zone) throw Error(t('map.changedProject'));
                        zone.nativeFields.PowerGeneratorPlacements = editPlacementList(zone.nativeFields.PowerGeneratorPlacements, {kind: 'add'});
                    },
                    {select: {type: 'zone', id: zoneId}}
                );
                if (changed) store.inspect();
                return changed;
            }
            case 'shuttlebox': {
                if (!store.doc.project?.zones.some(zone => zone.id === zoneId)) return false;
                if (store.sel.zoneId !== zoneId) {
                    const target = {type: 'zone' as const, id: zoneId},
                        request = store.prepareSelection(target);
                    if (!(await store.setSelection(target, {revealInspector: false, request})) || !request.current()) return false;
                }
                const added = store.addSystemObject('shuttlebox');
                if (added) store.inspect();
                return added;
            }
            case 'enemy': {
                let variant: Awaited<ReturnType<typeof loadEnemyMapVariant>> | undefined;
                if (entry.workId) {
                    const library = await readEnemyMapLibrary(await enemySourcesQuery.queryFn({signal: store.signal})),
                        work = library.works.find(row => row.draft.id === entry.workId),
                        prototype = work && prototypeById(library.sources.profile, work.draft.prototypeId);
                    if (!work || !prototype || library.problems.some(row => row.id === entry.workId)) throw Error(t('enemy.mapWorkUnavailable'));
                    variant = await loadEnemyMapVariant(work.draft, prototype, store.signal);
                    if (!isContextCurrent()) return false;
                }
                // 区域敌人预算写进当前选中的区域。
                if (store.sel.zoneId !== zoneId && !(await store.setSelection({type: 'zone', id: zoneId}, {revealInspector: false}))) return false;
                if (!isContextCurrent()) return false;
                let added = false;
                if (variant) {
                    const authored = variant,
                        id = crypto.randomUUID();
                    added = store.change(
                        next => {
                            installAuthoredEnemy(next, authored);
                            const zone = next.zones.find(row => row.id === zoneId);
                            if (!zone) throw Error(t('map.changedProject'));
                            zone.enemies.push({id, enemyId: entry.family, count: 5, typeId: {$ref: 'block', id: authored.blockId}});
                        },
                        {select: {type: 'enemy-budget', id, zoneId}}
                    );
                } else added = store.sel.zoneId === zoneId && store.addZoneEnemyBudget(entry.family);
                if (added) store.inspect();
                return added;
            }
            case 'door-key': {
                const keyId = store.doc.project?.doors.find(door => door.id === entry.doorId)?.keyId;
                if (!keyId) return false;
                const changed = store.change(
                    next => {
                        const door = next.doors.find(row => row.id === entry.doorId)!,
                            key = next.pickups.find(row => row.id === door.keyId)!;
                        key.candidateZoneIds = [zoneId];
                        for (const room of next.rooms)
                            room.fixedItems = room.fixedItems?.filter(item => item.kind !== 'door-key' || item.doorId !== entry.doorId);
                    },
                    {select: {type: 'key', id: keyId, zoneId}}
                );
                if (changed) store.inspect();
                return changed;
            }
            case 'item': {
                if (entry.itemId === bulkheadKeyItemId) {
                    const select: MapSelection = {type: 'random-item', id: '', zoneId};
                    const added = store.change(
                        next => {
                            select.id = bulkheadKeyRowPrefix + addRandomBulkheadKey(next, zoneId);
                        },
                        {select}
                    );
                    if (added) store.inspect();
                    return added;
                }
                const data = await loadSpawnData(store);
                if (!isContextCurrent()) return false;
                const project = store.doc.project,
                    zone = project?.zones.find(row => row.id === zoneId),
                    item = store.doc.itemCatalog?.find(row => row.itemId === entry.itemId);
                if (!project || !zone || !item) return false;
                const rows = randomItemRows(project, zone, data),
                    current = rows.find(row => row.itemId === item.itemId),
                    supply = supplyItems.find(row => row.itemId === item.itemId);
                let select: MapSelection, write: (next: MapProject) => void;
                if (supply) {
                    select = {type: 'random-item', id: supply.kind, zoneId};
                    write = next => setRandomSupply(next, zoneId, item.itemId, (current?.quantity ?? 0) + resourcePackUses, data);
                } else {
                    const field = current?.field ?? (isMissionItem(item) ? 'BigPickupDistribution' : 'ConsumableDistribution');
                    const total = rows.find(row => row.field === field)?.total ?? 0;
                    select = {type: 'random-item', id: field + ':' + item.itemId, zoneId};
                    write = next => setRandomItem(next, zoneId, item, total + 1, current?.quantity ?? 1, data, field);
                }
                if (entry.mine) return !!entry.reference && withConsumable(store, entry.reference, write) && (await store.setSelection(select));
                const changed = store.change(write, {select});
                if (changed) store.inspect();
                return changed;
            }
            default:
                return false;
        }
    } catch (error) {
        store.report(error);
        return false;
    }
}

/** 已放好的任务设备换一个角色：角色就地改（设备 id 不变，挂在它上面的行为跟着走）；现在的房间不在新角色的区域里，
 *  就挪进对话框里选的房间地面。 */
export async function changeTaskRole(store: MapState, itemId: string): Promise<boolean> {
    const project = store.doc.project;
    if (!project || !store.doc.drafts.commitAll().ok) return false;
    const owner = project.rooms.find(room => room.fixedItems?.some(item => item.id === itemId)),
        item = owner?.fixedItems?.find(row => row.id === itemId);
    if (!owner || !item || !isFixedTaskObject(item)) return false;
    const picked = await chooseTaskRole(store, item.kind, owner.id, fixedTaskRoleKey(item));
    if (!picked) return false;
    const moved = picked.roomId !== owner.id;
    let point: [number, number, number] | undefined;
    if (moved) {
        const target = project.rooms.find(room => room.id === picked.roomId);
        if (!target) return false;
        point = await roomDropPoint(store, target);
    }
    const changed = store.change(
        next => {
            try {
                changePlacedTaskDeviceRole(next, itemId, picked, point);
            } catch (error) {
                throw Error(placementErrorText(error));
            }
        },
        {select: {id: itemId, type: 'fixed-item', roomId: picked.roomId}}
    );
    return changed;
}

/** 问作者：这台设备在任务里是哪一台。返回角色与最终放进的房间（落点所在房间不属于那个角色的区域时，换到它区域里的房间）。
 *  current 是已放好的设备现在的角色键：这时是「更换角色」，默认选中它自己。 */
export function chooseTaskRole(
    store: MapState,
    device: TaskDeviceKind,
    roomId: string,
    current?: string,
    options: {roleKey?: string; atPoint?: boolean} = {}
): Promise<TaskRolePick | null> {
    return openDialogShell(
        store.signal,
        finish => (
            <TaskRoleDialog
                store={store}
                device={device}
                roomId={roomId}
                current={current}
                preferred={options.roleKey}
                atPoint={options.atPoint}
                finish={finish}
            />
        ),
        {size: 'md'}
    );
}

function TaskRoleDialog({
    store,
    device,
    roomId,
    current,
    preferred,
    atPoint = false,
    finish
}: {
    store: MapState;
    device: TaskDeviceKind;
    roomId: string;
    current?: string;
    preferred?: string;
    atPoint?: boolean;
    finish: (value: TaskRolePick | null) => void;
}) {
    const project = store.doc.project!,
        formId = useId();
    const roles = taskRolesAt(project, device, roomId);
    const placeable = paletteRoomIds(project);
    const fits = (role: TaskRole) => placeable.has(roomId) && !roleRoomProblem(project, role, roomId);
    const roomsFor = (role: TaskRole) =>
        project.rooms.filter(room => (!atPoint || room.id === roomId) && placeable.has(room.id) && !roleRoomProblem(project, role, room.id));
    const [key, setKey] = useState(
        () =>
            (
                roles.find(role => role.key === (current ?? preferred) && (!atPoint || fits(role))) ??
                roles.find(role => fits(role) && !role.placedRoomId) ??
                roles.find(fits) ??
                roles.find(role => roomsFor(role).length)
            )?.key ?? ''
    );
    const chosen = roles.find(role => role.key === key);
    const candidates = chosen ? roomsFor(chosen) : [];
    const [room, setRoom] = useState<string | null>(null);
    const target = chosen && fits(chosen) && room === null ? roomId : room && candidates.some(row => row.id === room) ? room : (candidates[0]?.id ?? null);
    const name = (id: string) => {
        const row = project.rooms.find(entry => entry.id === id);
        return row ? roomTitle(project, row, store.doc.nativeTemplates) : id;
    };
    const groups = [...new Set(roles.map(role => role.group))];
    const title = t('mapProject.fixed_object_label_' + device.replace('-', '_'));
    const submit = (event: FormEvent) => {
        event.preventDefault();
        if (chosen && target) finish({choice: chosen.choice, roomId: target, createPlacement: chosen.createPlacement});
    };
    return (
        <DialogShellBody
            title={t(atPoint ? 'mapShell.place.purposeAtPointTitle' : current !== undefined ? 'mapShell.place.changeRoleTitle' : 'mapShell.place.roleTitle', {
                device: title
            })}
            help={t(atPoint ? 'mapShell.place.purposeAtPointHelp' : 'mapShell.place.roleHelp')}
            onCancel={() => finish(null)}
            secondary={
                <>
                    <Button type="submit" form={formId} disabled={!chosen || !target}>
                        {current !== undefined
                            ? t(target && target !== roomId ? 'mapShell.place.changeRoleMove' : 'mapShell.place.changeRoleSubmit')
                            : target && target !== roomId
                              ? t('mapShell.place.placeInOther')
                              : t('mapShell.place.placeHere')}
                    </Button>
                </>
            }
        >
            <form id={formId} onSubmit={submit} className="grid min-w-0 gap-3">
                <IconButton
                    icon={<Plus />}
                    label={t('mapFlow.task.createTask', {device: title})}
                    data-task-create-needed=""
                    onClick={() => {
                        store.view.taskPlacement = null;
                        finish(null);
                        void requestTaskSetup(store, device, roomId);
                    }}
                />
                {roles.length ? (
                    <RadioGroup
                        value={key}
                        onValueChange={value => {
                            setKey(String(value));
                            setRoom(null);
                        }}
                        aria-label={t('mapShell.place.roleList')}
                        className="grid gap-3"
                    >
                        {groups.map(group => (
                            <fieldset key={group} className="m-0 grid min-w-0 gap-1 border-0 p-0">
                                <legend className="mb-1 p-0 text-ui-sm font-medium text-fg-2">{group}</legend>
                                {roles
                                    .filter(role => role.group === group)
                                    .map(role => {
                                        const problem = roleRoomProblem(project, role, roomId),
                                            possible = roomsFor(role).length > 0;
                                        return (
                                            <div key={role.key} data-task-role={role.key} className="flex min-w-0 items-center gap-1">
                                                <Tooltip disabled={possible}>
                                                    <TooltipTrigger
                                                        render={
                                                            <label
                                                                className={
                                                                    'grid min-w-0 flex-1 cursor-pointer grid-cols-[auto_minmax(0,1fr)] items-start gap-2 rounded-control border px-2.5 py-2 ' +
                                                                    (role.key === key ? 'border-accent bg-accent-soft' : 'border-line hover:bg-hover') +
                                                                    (possible ? '' : ' cursor-not-allowed opacity-60')
                                                                }
                                                            />
                                                        }
                                                    >
                                                        <RadioGroupItem value={role.key} disabled={!possible} className="mt-0.5" />
                                                        <span className="grid min-w-0 gap-0.5">
                                                            <span className="text-ui text-fg-1">{role.title}</span>
                                                            {role.zoneIds.length ? (
                                                                <span className="text-ui-sm text-fg-3">
                                                                    {t('mapShell.place.roleZones', {zones: roleZones(project, role)})}
                                                                </span>
                                                            ) : null}
                                                            {role.placedRoomId && role.key !== current ? (
                                                                <span className="text-ui-sm text-accent-ink">
                                                                    {t('mapShell.place.rolePlaced', {room: name(role.placedRoomId)})}
                                                                </span>
                                                            ) : null}
                                                        </span>
                                                    </TooltipTrigger>
                                                    <TooltipContent>
                                                        {problem ?? t(role.zoneIds.length ? 'mapShell.place.roleNoRoom' : 'mapShell.place.roleNoZone')}
                                                    </TooltipContent>
                                                </Tooltip>
                                                {taskRoleObjective(role) ? (
                                                    <IconButton
                                                        size="icon-sm"
                                                        icon={<Settings2 />}
                                                        label={t('mapFlow.task.editNeed')}
                                                        onClick={() => {
                                                            finish(null);
                                                            void requestTaskSetup(store, device, roomId, role);
                                                        }}
                                                    />
                                                ) : null}
                                            </div>
                                        );
                                    })}
                            </fieldset>
                        ))}
                    </RadioGroup>
                ) : null}
                {chosen && !fits(chosen) && candidates.length ? (
                    <ChoiceField
                        searchable
                        id="task-role-room"
                        label={t('mapShell.place.roleRoom')}
                        value={target ?? ''}
                        choices={candidates.map(row => ({value: row.id, label: name(row.id), group: zoneTitle(project, row.zoneId)}))}
                        onCommit={setRoom}
                    />
                ) : null}
                {chosen && target && target !== roomId ? (
                    <p className="m-0 text-ui-sm text-fg-3">
                        {t(current !== undefined ? 'mapShell.place.changeRoleMovedHelp' : 'mapShell.place.roleMovedHelp')}
                    </p>
                ) : null}
                {chosen?.scan ? <p className="m-0 text-ui-sm text-fg-3">{t('mapProject.fixed_object_scan_position')}</p> : null}
            </form>
        </DialogShellBody>
    );
}
