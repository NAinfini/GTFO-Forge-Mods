/** 画布右键菜单（方案 §7）：房间、门、区域、空白画布和多选，每种对象一份写成数据的菜单（`MenuDefinition`）。
 *  平面图、3D 和树用同一份定义，在哪右键同一个对象，列出的东西和点下去做的事都一样。
 *  不能用的项置灰，鼠标停上去写明原因和出路；快捷键写在行尾。这里只调 store 已有的操作，不自己改工程。
 */
import {Box, Copy, DoorOpen, Focus, Layers3, LogIn, LogOut, Plus, RefreshCw, Settings2, Spline, SquarePlus, Trash2, Workflow} from 'lucide-react';
import {t} from '../../../shared/i18n/i18n.ts';
import {DefinedMenu, PointMenu, type MenuDefinition, type MenuEntryDefinition, type MenuItemDefinition} from '../../../shared/ui/menu.tsx';
import type {MapState} from '../state/map-state.ts';
import {encodeSelection, type MapSelection} from '../state/map-selection.ts';
import type {MapProject} from '../../../forge/map/map-types.ts';
import {changeableDoorKinds, type ChangeableDoorKind} from '../../../forge/map/map-door-kind.ts';
import {zoneTitle} from '../../../forge/map/map-zone-alias.ts';
import {zoneLayer} from '../../../forge/map/map-objective-layers.ts';
import {roomExitLinkStates} from '../../../forge/map/map-room-links.ts';
import {roomLinkChoiceText} from '../room-link-toggle.tsx';
import {doorwayOpenings} from '../../../forge/room/room-door-match.ts';
import {mountedBehaviorCount} from '../map-behavior-host.ts';
import {openAdd} from '../place/map-add-context.ts';
import {paletteRoomIds} from '../place/map-place-actions.tsx';
import type {PlaceCategory} from '../place/map-place-category.ts';
import {duplicateSelection} from '../inspector/map-inspector.tsx';
import {landPartyInRoom} from '../inspector/map-entry-landing-fields.tsx';
import {landingZoneAllowed, startLandingMode} from '../../../forge/map/map-entry-landing.ts';
import {openingLabel} from './map-room-picker-model.ts';
import {exitLinkText, exitStateText} from './map-layout-reasons.ts';
import {roomTitle} from '../../../forge/map/map-room-title.ts';

const tm = (key: string, params?: Record<string, unknown>) => t('mapCanvas.menu.' + key, params as never);
type Entry = MenuEntryDefinition;
const separator: Entry = {type: 'separator'};

/** 画布自己才有的视图操作（只改画面，不进作品）。3D 和树里没有，菜单就不列这几项。 */
export interface CanvasMenuView {
    /** 把这几项框到画面里；没有时「飞到」只对准主选中。 */
    frame?: (keys: readonly string[]) => void;
}

/** 目标层的名字：0 主要、1 次要、2 附加。 */
export const layerNameKeys = ['mapCanvas.layer.main', 'mapCanvas.layer.secondary', 'mapCanvas.layer.overload'] as const;

/** 选中并对准：先选中（不翻右栏），再让画布适配到它。 */
function flyTo(store: MapState, selection: MapSelection, view?: CanvasMenuView): void {
    void store.setSelection(selection, {revealInspector: false}).then(ok => {
        if (!ok) return;
        if (view?.frame) view.frame([encodeSelection(selection)]);
        else store.view.frameView();
    });
}
const fly = (store: MapState, selection: MapSelection, view?: CanvasMenuView): MenuItemDefinition => ({
    id: 'fly',
    label: tm('fly'),
    icon: <Focus />,
    shortcut: 'F',
    run: () => flyTo(store, selection, view)
});
/** 挂行为只有一个入口：选中对象，翻到检查器的「触发」页。 */
export function behaviorEntry(store: MapState, selection: MapSelection, host: {category: string; target: string} | null, blocked: string): MenuItemDefinition {
    const project = store.doc.project;
    const count = host && project ? mountedBehaviorCount(project, host.category as never, host.target) : 0;
    return {
        id: 'behavior',
        label: count ? tm('behaviorCount', {count}) : tm('behavior'),
        icon: <Workflow />,
        ...(host
            ? {
                  run: () =>
                      void store.setSelection(selection).then(ok => {
                          if (ok) store.openInspectorTab('when');
                      })
              }
            : {blocked})
    };
}

/** 「在这里添加 ▸」：四组目录，打开添加弹窗时已经定好放在这间房或这个区域，不用再选一次。 */
const addGroups: readonly [string, PlaceCategory][] = [
    ['supplies', 'supplies'],
    ['enemies', 'enemies'],
    ['devices', 'devices'],
    ['display', 'models']
];
function addHere(store: MapState, at: {roomId?: string; zoneId: string}, blocked?: string): MenuItemDefinition {
    if (blocked) return {id: 'add-here', label: tm('addHere'), icon: <Plus />, blocked};
    return {
        id: 'add-here',
        label: tm('addHere'),
        icon: <Plus />,
        children: addGroups.map(([group, category]) => ({id: 'add:' + group, label: t('mapAdd.group.' + group), run: () => openAdd(store, {...at, category})}))
    };
}

/** 一间房的空出口：和平面图的出口「+」读同一份门洞判定；和别的房间门洞对齐的出口另列进「对齐的门洞」。 */
function exitEntries(store: MapState, project: MapProject, roomId: string): {attach: MenuItemDefinition[]; links: MenuItemDefinition[]} {
    const grid = store.doc.grid() ?? project,
        room = grid.rooms.find(row => row.id === roomId);
    if (!room) return {attach: [], links: []};
    const exits = roomExitLinkStates(project, grid, room, store.doc.roomProfile).exits.filter(exit => exit.state !== 'linked');
    const side = (exit: (typeof exits)[number]) => t('mapCanvas.exitSide.' + exit.exit.side);
    const attach = exits.map((exit): MenuItemDefinition => {
        const label = side(exit) + ' · ' + t('mapCanvas.exitAddSized', {size: openingLabel(doorwayOpenings(exit.exit.doorway))});
        const blocked = exitStateText(exit, store.doc.roomProfile(room));
        return blocked !== null
            ? {id: 'exit:' + exit.exit.doorway.id, label, blocked}
            : {id: 'exit:' + exit.exit.doorway.id, label, run: () => void store.addRoomFromLibrary({from: {roomId, doorwayId: exit.exit.doorway.id}})};
    });
    const links = exits.flatMap((exit): MenuItemDefinition[] => {
        const link = exit.link;
        if (!link) return [];
        const other = project.rooms.find(row => row.id === link.roomId),
            name = other ? roomTitle(project, other, store.doc.nativeTemplates) : link.roomId;
        return [
            {
                id: 'link:' + exit.exit.doorway.id,
                label: side(exit) + ' · ' + exitLinkText(link.choice, name),
                children: (['sealed', 'none', 'weak'] as const).map(choice => ({
                    id: 'link:' + exit.exit.doorway.id + ':' + choice,
                    label: roomLinkChoiceText(choice),
                    checked: link.choice === choice,
                    run: () => void store.setRoomLink(link, choice)
                }))
            }
        ];
    });
    return {attach, links};
}

/** 一间房。 */
export function roomMenu(store: MapState, roomId: string, view?: CanvasMenuView): MenuDefinition {
    const project = store.doc.project,
        room = project?.rooms.find(row => row.id === roomId);
    if (!project || !room) return {entries: []};
    const selection: MapSelection = {id: room.id, type: 'room', roomId: room.id};
    const select = () => store.setSelection(selection);
    const entry = room.id === project.entryRoomId;
    const exits = exitEntries(store, project, room.id);
    // 撤离点放在房间地面上：点这一项后在平面图或 3D 里点这间房的地面。
    const extractionEntry: MenuItemDefinition = {
        id: 'extraction',
        label: tm('placeExtraction'),
        icon: <LogOut />,
        run: () => store.beginExtractionPlacement(room.id)
    };
    const entries: Entry[] = [
        {id: 'settings', label: tm('viewRoom'), icon: <Settings2 />, run: () => void select()},
        fly(store, selection, view),
        {id: '3d', label: tm('view3d'), icon: <Box />, run: () => void store.showIn3D(selection)},
        {id: 'enter', label: tm('enterRoom'), icon: <DoorOpen />, run: () => void store.jumpToRoom(room.id)},
        separator,
        addHere(store, {roomId: room.id, zoneId: room.zoneId}, paletteRoomIds(project).has(room.id) ? undefined : tm('addRoomUnavailable')),
        exits.attach.length
            ? {id: 'attach', label: tm('attachRoom'), icon: <SquarePlus />, children: exits.attach}
            : {id: 'attach', label: tm('attachRoom'), icon: <SquarePlus />, blocked: tm('noFreeExit')},
        ...(exits.links.length ? [{id: 'room-links', label: tm('roomLinks'), icon: <Spline />, children: exits.links}] : []),
        {id: 'replace', label: tm('replaceTemplate'), icon: <RefreshCw />, run: () => void store.replaceRoomTemplate(room.id)},
        separator,
        // 让全队在这间房开局：和右栏同一个操作；别的维度开局进不去，照实置灰。
        room.tile && landingZoneAllowed(project, room.zoneId)
            ? startLandingMode(project) === 'players'
                ? {id: 'land-here', label: tm('landHere'), icon: <LogIn />, blocked: tm('landHerePlayers')}
                : {id: 'land-here', label: tm('landHere'), icon: <LogIn />, run: () => void landPartyInRoom(store, room.id)}
            : {id: 'land-here', label: tm('landHere'), icon: <LogIn />, blocked: tm('landHereMainOnly')},
        extractionEntry,
        behaviorEntry(store, selection, null, tm('roomNoTiming')),
        separator,
        entry
            ? {id: 'duplicate', label: tm('duplicate'), icon: <Copy />, blocked: tm('entryOnlyOnce')}
            : {
                  id: 'duplicate',
                  label: tm('duplicate'),
                  icon: <Copy />,
                  shortcut: 'Ctrl+D',
                  run: () =>
                      void select().then(ok => {
                          if (ok) duplicateSelection(store);
                      })
              },
        separator,
        entry
            ? {id: 'delete', label: tm('delete'), icon: <Trash2 />, danger: true, blocked: tm('entryDelete')}
            : {
                  id: 'delete',
                  label: tm('delete'),
                  icon: <Trash2 />,
                  danger: true,
                  shortcut: 'Del',
                  run: () =>
                      void select().then(ok => {
                          if (ok) store.deleteSelection();
                      })
              }
    ];
    return {header: {title: roomTitle(project, room, store.doc.nativeTemplates), detail: zoneTitle(project, room.zoneId), icon: <Box />}, entries};
}

/** 区域边界门：画在门后第一间房那个区域的入口上。换门型与检查器走同一个 `setDoorKind`；
 *  换成无门或普通门就是把门后的区域并回来，所以门没有单独的删除。 */
export function doorMenu(store: MapState, door: {doorId: string | null; roomId: string; zoneId: string}, view?: CanvasMenuView): MenuDefinition {
    const project = store.doc.project;
    if (!project) return {entries: []};
    const kind = project.rooms.find(room => room.id === door.roomId)?.connection?.kind;
    const record = door.doorId ? project.doors.find(row => row.id === door.doorId) : undefined;
    const selection: MapSelection | null = door.doorId ? {id: door.doorId, type: 'door', roomId: door.roomId} : null;
    const changeable = !!kind && (changeableDoorKinds as readonly string[]).includes(kind);
    const kinds: MenuItemDefinition =
        kind === 'bulkhead'
            ? {id: 'kind', label: tm('doorKind'), icon: <DoorOpen />, blocked: tm('bulkheadFixed')}
            : changeable
              ? {
                    id: 'kind',
                    label: tm('doorKind'),
                    icon: <DoorOpen />,
                    children: changeableDoorKinds.map(value => ({
                        id: 'kind:' + value,
                        label: t('mapNativeLibrary.doorKinds.' + value),
                        checked: value === kind,
                        run: () => {
                            if (value !== kind) store.setDoorKind(door.roomId, value as ChangeableDoorKind);
                        }
                    }))
                }
              : {id: 'kind', label: tm('doorKind'), icon: <DoorOpen />, blocked: tm('doorKindUnknown')};
    const entries: Entry[] = [
        selection
            ? {id: 'settings', label: tm('viewDoor'), icon: <Settings2 />, run: () => void store.setSelection(selection)}
            : {id: 'settings', label: tm('viewDoor'), icon: <Settings2 />, blocked: tm('doorNoRecord')},
        ...(selection ? [fly(store, selection, view)] : []),
        {id: '3d', label: tm('view3d'), icon: <Box />, run: () => void store.showIn3D(selection ?? {id: door.roomId, type: 'room', roomId: door.roomId})},
        separator,
        kinds,
        separator,
        selection && record
            ? behaviorEntry(store, selection, {category: 'door', target: record.id}, '')
            : {id: 'behavior', label: tm('behavior'), icon: <Workflow />, blocked: tm('doorNoRecord')},
        separator,
        {id: 'delete', label: tm('delete'), icon: <Trash2 />, danger: true, blocked: tm('doorNoDelete')}
    ];
    return {header: {title: record?.name || t('mapCanvas.menuEntryDoor'), detail: zoneTitle(project, door.zoneId), icon: <DoorOpen />}, entries};
}
/** 区域背景。 */
export function zoneMenu(store: MapState, zoneId: string, view?: CanvasMenuView): MenuDefinition {
    const project = store.doc.project,
        zone = project?.zones.find(row => row.id === zoneId);
    if (!project || !zone) return {entries: []};
    const selection: MapSelection = {type: 'zone', id: zone.id};
    const empty = !project.rooms.some(room => room.zoneId === zone.id),
        layer = zoneLayer(project, zone.id);
    const entries: Entry[] = [
        {id: 'settings', label: tm('viewZone'), icon: <Settings2 />, run: () => void store.setSelection(selection)},
        fly(store, selection, view),
        {id: '3d', label: tm('view3d'), icon: <Box />, run: () => void store.showIn3D(selection)},
        separator,
        {id: 'create-zone', label: tm('createZone'), icon: <Layers3 />, run: () => store.createZone(zone.id)},
        addHere(store, {zoneId: zone.id}),
        ...(empty
            ? [
                  {
                      id: 'first-room',
                      label: t('mapCanvas.zoneFirstRoom'),
                      icon: <SquarePlus />,
                      data: {'data-zone-first-room': ''},
                      run: () => void store.addRoomFromLibrary({zoneId: zone.id})
                  } satisfies MenuItemDefinition
              ]
            : []),
        separator,
        behaviorEntry(store, selection, {category: 'zone', target: zone.id}, ''),
        separator,
        store.zoneDeletable(zone.id)
            ? {id: 'delete', label: tm('deleteZone'), icon: <Trash2 />, danger: true, shortcut: 'Del', run: () => void store.deleteZone(zone.id)}
            : {id: 'delete', label: tm('deleteZone'), icon: <Trash2 />, danger: true, blocked: t('map.zoneKeepOne')}
    ];
    return {header: {title: zoneTitle(project, zone.id), detail: layer === null ? undefined : t(layerNameKeys[layer]), icon: <Layers3 />}, entries};
}

/** 空白画布：加东西、加房间、看全图。 */
export function blankMenu(store: MapState, frameAll: () => void): MenuDefinition {
    return {
        entries: [
            {id: 'add', label: tm('add'), icon: <Plus />, run: () => openAdd(store)},
            {id: 'add-room', label: t('mapShell.space.addRoom'), icon: <SquarePlus />, run: () => void store.addRoomFromLibrary()},
            separator,
            {id: 'frame-all', label: tm('frameAll'), icon: <Focus />, run: frameAll},
            {id: '3d', label: tm('switch3d'), icon: <Box />, run: () => store.setLayout('3d')}
        ]
    };
}

/** 菜单只在打开时算：放在菜单内容里单独一个组件，画布每次重画不重算地址和出口。 */
function LazyMenu({build}: {build: () => MenuDefinition}) {
    return <DefinedMenu menu={build()} />;
}

/** 在屏幕上一点打开的菜单（空白画布、3D 视图）。 */
export function MapPointMenu({point, onClose, menu}: {point: {x: number; y: number} | null; onClose: () => void; menu: (() => MenuDefinition) | null}) {
    return (
        <PointMenu
            open={!!point && !!menu}
            point={point}
            onOpenChange={open => {
                if (!open) onClose();
            }}
        >
            {menu ? (
                <div className="min-w-60" data-canvas-menu="point">
                    <LazyMenu build={menu} />
                </div>
            ) : null}
        </PointMenu>
    );
}
