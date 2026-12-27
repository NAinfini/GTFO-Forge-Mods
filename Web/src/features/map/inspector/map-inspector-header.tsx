import {Copy, RefreshCw, DoorOpen, Focus, Layers, MapPin, Trash2, Workflow} from 'lucide-react';
import {t} from '../../../shared/i18n/i18n.ts';
import type {MenuAction} from '../../../shared/ui/menu.tsx';
import type {SelectedObject} from '../../../shared/editor/inspector.tsx';
import {isFixedTaskObject} from '../../../forge/map/map-fixed-task-objects.ts';
import {parseScanRoutePointId} from '../../../forge/map/map-scan-route.ts';
import type {BuiltLayer} from '../../../forge/map/map-objective-layers.ts';
import {nameInLanguage} from '../../../forge/map/map-room-title.ts';
import {MapField} from './map-fields.tsx';
import type {MapProject} from '../../../forge/map/map-types.ts';
import {objectCanCopy, selectionFor3D} from '../map-object-actions.ts';
import type {MapSelection, MapState} from '../state/map-state.ts';
import {duplicateSelection, inspectorIcon, inspectorKind} from './map-inspector.tsx';
import {deleteTerminalSelection} from './map-authoring-panels.tsx';
import {multiSelectionActions, multiSelections} from './map-multi-selection.tsx';

const ts = (key: string, params?: Record<string, unknown>) => t('mapShell.' + key, params as never);
/** 选中的东西在 3D 里有一个点、可以重新摆放的类型。 */
const placeable = new Set(['enemy', 'fixed-item', 'dimension-landing', 'extraction-point', 'entry-landing', 'interaction-point', 'scan-point', 'wave-point']);

/** 右栏标题复用地图的输入草稿，改名确认后才校验整关。 */
export function mapInspectorHeader(store: MapState, base: SelectedObject | null, keys: readonly string[] = []): SelectedObject | null {
    const project = store.doc.project,
        selection = store.sel.selection;
    if (!project || !selection || !base) return base;
    // 多选：种类写「已选 N 项」，名字仍是最后选中的那一项（外壳在后面写「+N」），「⋯」是对整批成立的动作。
    const count = multiSelections(keys).length;
    if (count > 1)
        return {
            ...base,
            type: t('mapInspector.multi.title', {count}),
            facts: [],
            icon: <Layers />,
            rename: undefined,
            menu: multiSelectionActions(store, keys)
        };
    const Icon = inspectorIcon(inspectorKind(store));
    const room = selection.type === 'room' && store.editing ? project.rooms.find(row => row.id === selection.id) : undefined;
    const rename = room ? (
        <MapField
            key={room.id}
            heading
            control="map-inspector.name.2"
            value={base.name === nameInLanguage(room.name) ? room.name : base.name}
            onCommit={value =>
                store.editRoom(room.id, row => {
                    row.name = value;
                })
            }
        />
    ) : (
        base.rename
    );
    return {...base, rename, icon: <Icon />, menu: objectActions(store, project, selection)};
}

function objectActions(store: MapState, project: MapProject, selection: MapSelection): MenuAction[] {
    const actions: MenuAction[] = [];
    // 挂行为：打开「触发」页。房间没有自己的时机，置灰并在提示里说去哪挂。
    actions.push({
        id: 'attach-behavior',
        label: t('mapInspector.attachBehavior'),
        icon: <Workflow />,
        data: {'data-attach-behavior': ''},
        ...(selection.type === 'room' ? {disabled: true, reason: ts('reason.unavailable'), reasonDetail: t('mapInspector.triggerPage.roomNone')} : {}),
        run: () => store.openInspectorTab('when')
    });
    if (selection.type !== 'objective' && selection.type !== 'native-event' && selection.type !== 'terminal-command')
        actions.push({
            id: 'view-3d',
            label: t('mapCanvas.viewIn3d'),
            icon: <Focus />,
            run: () => {
                const target = selectionFor3D(project, selection);
                if (target) void store.showIn3D(target);
            }
        });
    // 房间里的系统对象（关卡哨戒炮）也有一个点；区域对象和整关对象没有。
    const roomObject = selection.type === 'system-object' && !!project.systemObjects?.find(row => row.id === selection.id)?.roomId;
    const placeableSelection = placeable.has(selection.type) && (selection.type !== 'scan-point' || (parseScanRoutePointId(selection.id)?.index ?? -1) >= 0);
    if (placeableSelection || roomObject) {
        actions.push({
            id: 'place-3d',
            label: t('mapInspector.pickPosition3d'),
            icon: <MapPin />,
            data: {'data-place-in-3d': ''},
            run: () => store.beginPointPlacement()
        });
    }
    const door = boundaryDoor(project, selection);
    if (door)
        actions.push({
            id: 'boundary-door',
            label: t('mapInspector.openBoundaryDoor'),
            icon: <DoorOpen />,
            run: () => void store.setSelection({id: door, type: 'door'})
        });
    if (selection.type === 'room')
        actions.push({
            id: 'replace-template',
            label: t('map.replacement.action'),
            icon: <RefreshCw />,
            run: () => void store.replaceRoomTemplate(selection.id)
        });
    const duplicate = duplicateAction(store, project, selection);
    if (duplicate) actions.push(duplicate);
    const remove = deleteAction(store, project, selection);
    if (remove) actions.push(remove);
    return actions;
}

/** 区域的进入门；钥匙用在哪扇门；电池属于哪扇门。 */
function boundaryDoor(project: MapProject, selection: MapSelection): string | null {
    if (selection.type === 'zone') return project.zones.find(row => row.id === selection.id)?.entryDoorId ?? null;
    if (selection.type === 'key') return project.doors.find(row => row.keyId === selection.id)?.id ?? null;
    if (selection.type === 'power') return project.doors.some(row => row.id === selection.id) ? selection.id : null;
    return null;
}

function duplicateAction(store: MapState, project: MapProject, selection: MapSelection): MenuAction | null {
    const base = {
        id: 'duplicate',
        label: t('mapGameUi.duplicate'),
        icon: <Copy />,
        data: {'data-duplicate-selection': ''} as Record<`data-${string}`, string>,
        run: () => duplicateSelection(store)
    };
    if (selection.type === 'room')
        return selection.id === project.entryRoomId ? {...base, disabled: true, reason: ts('reason.entryRoom'), reasonDetail: t('map.entryOnlyOnce')} : base;
    if (objectCanCopy(project, selection)) return base;
    if (selection.type === 'fixed-item') {
        const item = project.rooms.flatMap(room => room.fixedItems ?? []).find(row => row.id === selection.id);
        if (!item) return null;
        // A door owns one key location and a zone owns one controller; a task object is one role.
        if (isFixedTaskObject(item)) return {...base, disabled: true, reason: ts('reason.unique'), reasonDetail: ts('place.noDuplicate')};
        return {
            ...base,
            disabled: true,
            reason: ts('reason.unique'),
            reasonDetail: ts(
                item.kind === 'door-key' ? 'transferCopyDoorBound' : item.kind === 'bulkhead-controller' ? 'transferCopyController' : 'place.noDuplicate'
            )
        };
    }
    return null;
}

function deleteAction(store: MapState, project: MapProject, selection: MapSelection): MenuAction | null {
    const danger = {icon: <Trash2 />, danger: true, data: {'data-delete-selection': ''} as Record<`data-${string}`, string>};
    if (selection.type === 'zone') {
        const zone = project.zones.find(row => row.id === selection.id);
        if (!zone) return null;
        const layout = project.native?.layouts.find(row => row.id === zone.layoutId);
        if (layout && layout.layer > 0 && !layout.dimensionId && layout.rootZoneId === zone.id) {
            const target = layout.layer as BuiltLayer;
            return {
                ...danger,
                id: 'delete',
                label: t('map.deleteObjectiveLayer.' + target),
                reasonDetail: t('mapInspector.deleteObjectiveLayerHelp'),
                run: () => void store.deleteZone(zone.id)
            };
        }
        const blocked = store.zoneDeletable(zone.id) ? {} : {disabled: true, reason: ts('reason.startZone'), reasonDetail: t('map.zoneKeepOne')};
        return {...danger, id: 'delete', label: t('mapInspector.deleteZone'), shortcut: 'Delete', ...blocked, run: () => void store.deleteZone(zone.id)};
    }
    if (selection.type === 'key') {
        const id = selection.id;
        return {
            ...danger,
            id: 'delete',
            label: t('map.delete'),
            run: () => void store.command('key.remove', {id}, {select: {id: store.sel.zoneId!, type: 'zone'}})
        };
    }
    if (selection.type === 'terminal' || selection.type === 'terminal-command')
        return {...danger, id: 'delete', label: t('map.delete'), run: () => deleteTerminalSelection(store, selection)};
    return store.canDeleteSelection() ? {...danger, id: 'delete', label: t('map.delete'), shortcut: 'Delete', run: () => void store.deleteSelection()} : null;
}
