/** 地图工坊的 2D：区域连接图。区是卡片，卡片里是房间小卡；区之间是区域门，跨区回环是虚线。
 *  图只是作品的投影（`map-graph-model.ts`），位置按房间在游戏里的方位由 elkjs 两遍排出（`map-graph-layout.ts`）；作者拖过的区卡片位置存在区上（`MapZone.graphAt`），只给这张图用。 */
import {
    createContext,
    memo,
    useCallback,
    useContext,
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
    type ComponentProps,
    type DragEvent,
    type ReactNode,
    type RefObject
} from 'react';
import {
    BaseEdge,
    EdgeLabelRenderer,
    Handle,
    MiniMap,
    NodeToolbar,
    Panel,
    Position,
    ReactFlow,
    ReactFlowProvider,
    applyNodeChanges,
    getBezierPath,
    getSmoothStepPath,
    useNodesInitialized,
    useReactFlow,
    useStore as useFlowStore,
    useStoreApi,
    type Edge,
    type EdgeProps,
    type Node,
    type NodeChange,
    type NodeProps
} from '@xyflow/react';
import '@xyflow/react/dist/base.css';
import {replaceEqualDeep} from '@tanstack/react-query';
import {
    AlertTriangle,
    BatteryCharging,
    Box,
    ChevronDown,
    ChevronRight,
    DoorClosed,
    DoorOpen,
    Droplet,
    Gem,
    HeartPulse,
    IdCard,
    KeyRound,
    LayoutGrid,
    Lock,
    Minus,
    Monitor,
    PenLine,
    Plus,
    RotateCcw,
    ScanLine,
    Search,
    Shield,
    Siren,
    Skull,
    Spline,
    Trash2,
    X
} from 'lucide-react';
import {t} from '../../../shared/i18n/i18n.ts';
import {useLanguage} from '../../../shared/i18n/use-language.ts';
import {cn} from '../../../shared/lib/utils.ts';
import {Button, IconButton} from '../../../shared/ui/button.tsx';
import {Input} from '../../../shared/ui/input.tsx';
import {DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger} from '../../../shared/ui/menu.tsx';
import {Popover, PopoverContent, PopoverTitle, PopoverTrigger} from '../../../shared/ui/popover.tsx';
import {SelectField} from '../../../shared/ui/select.tsx';
import {ToolbarButton} from '../../../shared/ui/toolbar.tsx';
import {notify} from '../../../shared/ui/toast.tsx';
import {errorMessage} from '../../../forge/json.ts';
import {useEditor} from '../../../shared/editor/use-editor.ts';
import type {MapRundown} from '../../../forge/map/map-document.ts';
import type {RoomDrag} from '../../../forge/map/map-room-layout.ts';
import {roomLinkCandidates, roomLinkChoice} from '../../../forge/map/map-room-links.ts';
import {RoomLinkToggle, roomLinkChoiceText} from '../room-link-toggle.tsx';
import {zoneForDoor} from '../../../forge/map/map-zone-tree.ts';
import {CanvasToolbar} from '../canvas/map-canvas-toolbar.tsx';
import {MapAddButton} from '../place/map-add-button.tsx';
import {PALETTE_DRAG, dropPaletteEntry, paletteDrag, paletteDropMode, paletteDropValid, paletteRoomIds, setPaletteDrag} from '../place/map-place-actions.tsx';
import {MapLayoutSwitch} from '../canvas/map-layout-switch.tsx';
import {MapPointMenu, blankMenu, doorMenu, roomMenu, zoneMenu, type CanvasMenuView} from '../canvas/map-canvas-menus.tsx';
import {mapDiagramObjects} from '../canvas/map-diagram-objects.ts';
import {enemyRange, zoneEnemyTotals} from '../review/map-balance.ts';
import {selectionRelations} from '../canvas/map-plan-relations.ts';
import {dimensionProject} from '../../../forge/map/map-dimensions.ts';
import {useMapSpawnData} from '../state/map-panel-data.ts';
import {authoringFields, useMapStore, type MapState} from '../state/map-state.ts';
import {decodeSelection, encodeSelection, type MapSelection} from '../state/map-selection.ts';
import type {MenuDefinition} from '../../../shared/ui/menu.tsx';
import {
    ROOM_H,
    ROOM_W,
    layoutZoneInteriors,
    layoutZones,
    roundedPath,
    routeDoors,
    type DoorEnds,
    type DoorRoute,
    type Rect,
    type ZoneBox,
    type ZoneInterior
} from './map-graph-layout.ts';
import {
    buildMapGraph,
    graphLenses,
    lensForSelection,
    type DoorBadge,
    type DoorKind,
    type GraphChip,
    type GraphLens,
    type GraphLoop,
    type GraphRoom,
    type GraphZone,
    type GraphZoneDoor,
    type MapGraph
} from './map-graph-model.ts';
import {GraphDimensions} from './map-graph-dimensions.tsx';
import {outlineNodes, type OutlineNode} from '../outline/map-outline-model.tsx';
import type {NativeGameData} from '../../../forge/map/map-native-types.ts';
import {nameInLanguage} from '../../../forge/map/map-room-title.ts';
import {sameEdition} from '../state/edition.ts';
import './map-graph.css';

const tg = (key: string, params?: Record<string, unknown>) => t('mapCanvas.graph.' + key, params as never);
const zoneNode = (id: string) => 'zone:' + id,
    roomNode = (id: string) => 'room:' + id;
/** 门洞的 id 只在自己房间里唯一：门洞按房间区分，其余对象 id 全关卡唯一。 */
const selectionKey = (selection: Pick<MapSelection, 'type' | 'id'> & {roomId?: string}) =>
    selection.type + '\n' + selection.id + (selection.type === 'connector' ? '\n' + (selection.roomId ?? '') : '');
/** 房间卡正文 13px，缩放到这一档仍约 12px：整关取景不低于它。 */
const READABLE_ZOOM = 0.92;
const FRAME_MARGIN = 24;
/** 整关取景时顶上让出浮在画布上的工具条（看法、搜索、维度可能换成两行）。 */
const barBottom = (host: Element | null) => {
    const bar = host?.querySelector('.map-canvas-bar');
    return host && bar ? Math.ceil(bar.getBoundingClientRect().bottom - host.getBoundingClientRect().top) : 0;
};
function frameOffset(space: number, origin: number, length: number, focus: number, zoom: number) {
    const free = space - length * zoom;
    if (free >= 0) return free / 2 - origin * zoom;
    return Math.min(FRAME_MARGIN - origin * zoom, Math.max(free - FRAME_MARGIN - origin * zoom, space / 2 - focus * zoom));
}
/** 房间高度：只有真有高差（取到 0.1 米不为 0）才写，例如「−12 m」。 */
const altitudeText = (value: number) => {
    const metres = Math.round(value * 10) / 10;
    return metres ? (metres > 0 ? '+' : '−') + Math.abs(metres) + ' m' : '';
};
/** 一扇门的名字：门型加尺寸，例如「安全门 8×4」。 */
const doorName = (kind: DoorKind, size: string) => [tg('kind.' + kind), size].filter(Boolean).join(' ');
const badgeIcon: Record<DoorBadge['kind'], ReactNode> = {
    key: <IdCard />,
    cells: <BatteryCharging />,
    sealed: <Lock />,
    alarm: <Siren />,
    scan: <ScanLine />,
    blood: <Droplet />
};
const badgeLens: Record<DoorBadge['kind'], GraphLens> = {key: 'keys', cells: 'keys', sealed: 'keys', alarm: 'alarm', scan: 'alarm', blood: 'alarm'};
const chipIcon = (chip: GraphChip) =>
    chip.lens === 'enemy' ? (
        <Skull />
    ) : chip.lens === 'supply' ? (
        <HeartPulse />
    ) : chip.lens === 'keys' ? (
        chip.art === 'generator' ? (
            <BatteryCharging />
        ) : (
            <KeyRound />
        )
    ) : chip.group === 'terminal' ? (
        <Monitor />
    ) : (
        <Gem />
    );
const lensIcon: Record<GraphLens, ReactNode> = {
    all: <LayoutGrid />,
    enemy: <Skull />,
    supply: <HeartPulse />,
    keys: <KeyRound />,
    alarm: <Siren />,
    mission: <Gem />
};

interface GraphActions {
    store: MapState;
    editable: boolean;
    lens: GraphLens;
    selected: ReadonlySet<string>;
    containingNode: string | null;
    spotlight: ReadonlySet<string> | null;
    collapsed: ReadonlySet<string>;
    toggleZone: (id: string) => void;
    pick: (selection: MapSelection, event?: {ctrlKey: boolean; metaKey: boolean; shiftKey: boolean}) => void;
    reattach: RoomDrag | null;
    startReattach: (roomId: string) => void;
    finishReattach: (roomId: string, doorwayId: string) => void;
    zoneDoors: readonly GraphZoneDoor[];
    /** 回环弹层里写房间名：弹层打开时读当前的投影。 */
    roomName: (roomId: string) => string;
}
const GraphContext = createContext<GraphActions | null>(null);
const useGraph = () => useContext(GraphContext)!;
const isSelected = (actions: GraphActions, selection: Pick<MapSelection, 'type' | 'id'>) => actions.selected.has(selectionKey(selection));
/** 两层以内逐项相同（位置、尺寸、data 里引用的投影对象）。 */
const same = (a: unknown, b: unknown, depth: number): boolean => {
    if (Object.is(a, b)) return true;
    if (!depth || !a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
    const keys = Object.keys(b);
    return (
        keys.length === Object.keys(a).length && keys.every(key => same((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key], depth - 1))
    );
};
/** 新算出的节点或连线里和上一份一样的，换回上一份那个对象（React Flow 按对象判断要不要重画、重量）；全都一样就还是上一份数组。
 *  只比新一份写了的字段：React Flow 在旧节点上补的 `measured` 等不算不同。 */
function keepUnchanged<T extends Node | Edge>(previous: readonly T[], next: readonly T[]): T[] {
    const byId = new Map(previous.map(row => [row.id, row]));
    let changed = previous.length !== next.length;
    const rows = next.map((row, index) => {
        const old = byId.get(row.id);
        if (old && Object.keys(row).every(key => same((old as Record<string, unknown>)[key], (row as Record<string, unknown>)[key], 2))) {
            if (old !== previous[index]) changed = true;
            return old;
        }
        changed = true;
        // 卡片尺寸不变时保留测量结果。React Flow 会在 measured 丢失时一起清掉连线端点。
        if (old && 'measured' in old && old.measured && 'position' in row && old.width === row.width && old.height === row.height)
            return {...row, measured: old.measured};
        return row;
    });
    return changed ? rows : (previous as T[]);
}

function ZoneContents({chips, actions}: {chips: GraphChip[]; actions: GraphActions}) {
    const first = chips[0]!,
        lens = first.lens,
        grouped = chips.length > 1,
        label = grouped ? tg('contents', {name: tg('lens.' + lens), count: chips.length}) : nameInLanguage(first.name);
    const trigger = (
        <button
            type="button"
            className={cn(
                'map-graph-chip nodrag',
                actions.lens !== 'all' && actions.lens !== lens && 'is-dim',
                chips.some(chip => isSelected(actions, chip.selection)) && 'is-selected'
            )}
            data-lens={lens}
            title={label}
            data-spotlit={chips.some(chip => actions.spotlight?.has(selectionKey(chip.selection))) || undefined}
            onClick={event => {
                event.stopPropagation();
                if (!grouped) actions.pick(first.selection, event);
            }}
        >
            {grouped ? lensIcon[lens] : chipIcon(first)}
            <span className="map-graph-chip-name">{label}</span>
            {grouped ? <ChevronDown /> : first.count > 1 ? <span>×{first.count}</span> : null}
        </button>
    );
    if (!grouped) return trigger;
    return (
        <DropdownMenu>
            <DropdownMenuTrigger render={trigger} />
            <DropdownMenuContent aria-label={label} className="nodrag nowheel max-h-(--available-height)">
                {chips.map(chip => (
                    <DropdownMenuItem
                        key={chip.key}
                        className={cn(isSelected(actions, chip.selection) && 'text-accent-ink')}
                        onClick={event => {
                            event.stopPropagation();
                            actions.pick(chip.selection, event);
                        }}
                    >
                        {chipIcon(chip)}
                        {nameInLanguage(chip.name)}
                        {chip.count > 1 && <span className="ml-auto tabular-nums">×{chip.count}</span>}
                    </DropdownMenuItem>
                ))}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

/** 区卡片抬头：区号、层、名字、内容条与折叠。量高度时用同一个组件，抬头高多少，第二遍布局就留多少。 */
// 投影与 actions 都按内容共享：没变的抬头不重画。
const ZoneHead = memo(function ZoneHead({zone, actions}: {zone: GraphZone; actions: GraphActions}) {
    const collapsed = actions.collapsed.has(zone.id);
    const enemy = zone.enemies;
    const groups = new Map<GraphChip['lens'], GraphChip[]>();
    for (const chip of zone.chips) {
        if (chip.lens === 'enemy') continue;
        const rows = groups.get(chip.lens);
        if (rows) rows.push(chip);
        else groups.set(chip.lens, [chip]);
    }
    const enemyChip = zone.chips.find(chip => chip.lens === 'enemy');
    const dim = (lens: GraphLens) => actions.lens !== 'all' && actions.lens !== lens;
    return (
        <div className="map-graph-zone-head">
            <div className="map-graph-zone-title">
                <button
                    type="button"
                    className="map-graph-zone-fold nodrag"
                    aria-label={tg(collapsed ? 'expand' : 'collapse')}
                    aria-expanded={!collapsed}
                    onClick={event => {
                        event.stopPropagation();
                        actions.toggleZone(zone.id);
                    }}
                >
                    {collapsed ? <ChevronRight /> : <ChevronDown />}
                </button>
                <span className="map-graph-zone-number">{zone.number}</span>
                {zone.layer ? (
                    <span className="map-graph-layer" data-layer={zone.layer}>
                        {t(zone.layer === 1 ? 'mapCanvas.layer.secondary' : 'mapCanvas.layer.overload')}
                    </span>
                ) : null}
                {zone.name ? <span className="map-graph-zone-name">{zone.name}</span> : null}
                {collapsed ? <span className="map-graph-zone-count">{tg('roomCount', {count: zone.rooms.length})}</span> : null}
            </div>
            {enemy || groups.size ? (
                <div className="map-graph-chips">
                    {enemy ? (
                        <button
                            type="button"
                            className={cn('map-graph-chip nodrag', dim('enemy') && 'is-dim')}
                            data-lens="enemy"
                            aria-pressed={enemyChip ? isSelected(actions, enemyChip.selection) : undefined}
                            onClick={event => {
                                event.stopPropagation();
                                if (enemyChip) actions.pick(enemyChip.selection, event);
                            }}
                        >
                            <Skull />
                            {enemyRange(enemy)}
                            {enemy.named.slice(0, 2).map(row => (
                                <span key={row.name} className="map-graph-chip-name">
                                    {row.name} {row.count}
                                </span>
                            ))}
                        </button>
                    ) : null}
                    {[...groups].map(([lens, chips]) => (
                        <ZoneContents key={lens} chips={chips} actions={actions} />
                    ))}
                </div>
            ) : null}
        </div>
    );
});

type ZoneData = {zone: GraphZone};
function ZoneCard({data}: NodeProps<Node<ZoneData>>) {
    const actions = useGraph(),
        {zone} = data;
    const selected = isSelected(actions, {type: 'zone', id: zone.id});
    const relevant =
        actions.lens === 'all' ||
        zone.chips.some(chip => chip.lens === actions.lens) ||
        (actions.lens === 'enemy' && !!zone.enemies) ||
        actions.zoneDoors.some(door => door.toZoneId === zone.id && door.badges.some(badge => badgeLens[badge.kind] === actions.lens));
    const spotlit = !actions.spotlight || actions.spotlight.has(selectionKey({type: 'zone', id: zone.id}));
    return (
        <div
            className={cn(
                'map-graph-zone',
                selected && 'is-selected',
                actions.containingNode === zoneNode(zone.id) && 'is-location',
                (!relevant || !spotlit) && 'is-dim'
            )}
            data-zone={zone.id}
            data-layer={zone.layer}
        >
            <Handle type="target" position={Position.Top} className="map-graph-handle" />
            <Handle type="source" position={Position.Bottom} className="map-graph-handle" />
            <Handle id="r" type="source" position={Position.Right} className="map-graph-handle" />
            <Handle id="l" type="target" position={Position.Left} className="map-graph-handle" />
            <ZoneHead zone={zone} actions={actions} />
            {actions.editable && selected ? (
                // 放在区卡右侧：上方正对着进入这个区的区域门标签，放上面会把门上的警报、血门标记挡住。
                <NodeToolbar isVisible position={Position.Right} align="start" className="map-graph-toolbar">
                    <Popover>
                        <PopoverTrigger
                            render={<IconButton size="icon-sm" variant="secondary" label={tg('zoneName')} icon={<PenLine />} data-graph-rename="" />}
                        />
                        <PopoverContent align="end" className="grid w-64 gap-2 p-3">
                            <PopoverTitle className="text-ui font-semibold">{tg('zoneName')}</PopoverTitle>
                            <Input
                                defaultValue={zone.name}
                                aria-label={tg('zoneName')}
                                data-graph-zone-name=""
                                autoFocus
                                onKeyDown={event => {
                                    if (event.key === 'Enter') event.currentTarget.blur();
                                }}
                                onBlur={event => {
                                    if (event.currentTarget.value.trim() !== zone.name) actions.store.renameZone(zone.id, event.currentTarget.value);
                                }}
                            />
                        </PopoverContent>
                    </Popover>
                    {actions.store.view.shown === '2d' ? (
                        <IconButton
                            size="icon-sm"
                            variant="secondary"
                            label={t('mapCanvas.menu.view3d')}
                            icon={<Box />}
                            onClick={() => void actions.store.showIn3D({type: 'zone', id: zone.id})}
                        />
                    ) : null}
                    {actions.store.zoneDeletable(zone.id) ? (
                        <IconButton
                            size="icon-sm"
                            variant="secondary"
                            label={t('mapCanvas.menu.deleteZone')}
                            icon={<Trash2 />}
                            data-graph-delete=""
                            onClick={() => actions.store.deleteZone(zone.id)}
                        />
                    ) : null}
                </NodeToolbar>
            ) : null}
        </div>
    );
}

function AddRoom({room, actions}: {room: GraphRoom; actions: GraphActions}) {
    const [open, setOpen] = useState(false);
    const add = (doorwayId: string) => {
        setOpen(false);
        void actions.store.addRoomFromLibrary({from: {roomId: room.id, doorwayId}});
    };
    const trigger = (
        <button
            type="button"
            className="map-graph-add nodrag"
            aria-label={tg('add')}
            data-graph-add={room.id}
            onClick={event => {
                event.stopPropagation();
                if (room.free.length === 1) add(room.free[0]!.doorwayId);
            }}
        >
            <Plus />
        </button>
    );
    if (room.free.length === 1) return trigger;
    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger render={trigger} />
            <PopoverContent align="start" className="grid gap-1 p-2" data-graph-add-menu="">
                <PopoverTitle className="px-2 text-ui-sm text-fg-3">{tg('chooseExit')}</PopoverTitle>
                {room.free.map((doorway, index) => (
                    <Button
                        key={doorway.doorwayId}
                        size="sm"
                        variant="ghost"
                        className="justify-start"
                        data-graph-add-doorway={doorway.doorwayId}
                        onClick={() => add(doorway.doorwayId)}
                    >
                        <DoorOpen />
                        {[index + 1, t('mapCanvas.exitSide.' + doorway.side), doorway.size].filter(Boolean).join(' · ')}
                    </Button>
                ))}
            </PopoverContent>
        </Popover>
    );
}

type RoomData = {room: GraphRoom; zoneId: string; toolbar: Position};
/** 选中后的工具条放在同区没有别的房间的那一面，不盖住邻居；四面都有就放上面。`REACH`：工具条约占的宽和高。 */
const REACH = {x: 150, y: 48};
function toolbarSide(at: {x: number; y: number}, rooms: Iterable<{x: number; y: number}>): Position {
    const taken = new Set<Position>();
    for (const other of rooms) {
        const x = other.x - at.x,
            y = other.y - at.y;
        if (Math.abs(y) < ROOM_H && x > 0 && x < ROOM_W + REACH.x) taken.add(Position.Right);
        if (Math.abs(y) < ROOM_H && x < 0 && -x < ROOM_W + REACH.x) taken.add(Position.Left);
        if (Math.abs(x) < ROOM_W && y > 0 && y < ROOM_H + REACH.y) taken.add(Position.Bottom);
    }
    return [Position.Right, Position.Bottom, Position.Left].find(side => !taken.has(side)) ?? Position.Top;
}
function RoomCard({data}: NodeProps<Node<RoomData>>) {
    const actions = useGraph(),
        {room} = data;
    const selected = isSelected(actions, {type: 'room', id: room.id});
    const targets = actions.reattach?.points.filter(point => point.roomId === room.id) ?? [];
    const spotlit = !actions.spotlight || actions.spotlight.has(selectionKey({type: 'room', id: room.id}));
    return (
        <div
            className={cn(
                'map-graph-room',
                selected && 'is-selected',
                actions.containingNode === roomNode(room.id) && 'is-location',
                !spotlit && 'is-dim',
                actions.reattach?.roomId === room.id && 'is-moving'
            )}
            data-room={room.id}
        >
            <Handle type="target" position={Position.Top} className="map-graph-handle" />
            <Handle type="source" position={Position.Bottom} className="map-graph-handle" />
            <Handle id="r" type="source" position={Position.Right} className="map-graph-handle" />
            <Handle id="l" type="target" position={Position.Left} className="map-graph-handle" />
            <span className="map-graph-room-name" title={room.fullName || room.name}>
                {room.name}
            </span>
            {altitudeText(room.altitude) ? (
                <span
                    className="map-graph-altitude"
                    data-sign={Math.sign(room.altitude)}
                    title={t('mapInspector.roomHeight.title') + ' ' + altitudeText(room.altitude)}
                >
                    {room.altitude > 0 ? '↑' : '↓'}
                    {altitudeText(room.altitude).replace(/^[+−]/, '')}
                </span>
            ) : null}
            {actions.editable && !actions.reattach && room.free.length ? <AddRoom room={room} actions={actions} /> : null}
            {targets.length ? (
                <div className="map-graph-targets nodrag">
                    {targets.map(point => (
                        <button
                            key={point.doorwayId}
                            type="button"
                            className="map-graph-target"
                            data-reattach-target={point.doorwayId}
                            onClick={event => {
                                event.stopPropagation();
                                actions.finishReattach(room.id, point.doorwayId);
                            }}
                        >
                            {tg('attachHere')} {point.sizes.map(size => size.replace('x', '×')).join(' / ')}
                        </button>
                    ))}
                </div>
            ) : null}
            {actions.editable && selected && !actions.reattach ? (
                <NodeToolbar isVisible position={data.toolbar} align="start" className="map-graph-toolbar">
                    <Button size="sm" variant="secondary" data-graph-reattach="" onClick={() => actions.startReattach(room.id)}>
                        <Spline />
                        {tg('reattach')}
                    </Button>
                    {actions.store.view.shown === '2d' ? (
                        <IconButton
                            size="icon-sm"
                            variant="secondary"
                            label={t('mapCanvas.menu.view3d')}
                            icon={<Box />}
                            onClick={() => void actions.store.showIn3D({id: room.id, type: 'room', roomId: room.id})}
                        />
                    ) : null}
                    {room.entry ? null : (
                        <IconButton
                            size="icon-sm"
                            variant="secondary"
                            label={t('mapCanvas.menu.delete')}
                            icon={<Trash2 />}
                            data-graph-delete=""
                            onClick={() => actions.store.removeRoom(room.id)}
                        />
                    )}
                </NodeToolbar>
            ) : null}
        </div>
    );
}

/** 从添加窗口拖进来的格子：指着哪张卡片就落在哪。随机的落进整个区域，定点的落进指着的那间房；能落的那张卡片描亮。 */
function usePaletteDrop(store: MapState, host: RefObject<HTMLDivElement | null>, zones: readonly GraphZone[] | undefined, enabled: boolean) {
    const placeable = useMemo(() => (store.doc.project ? paletteRoomIds(store.doc.project) : new Set<string>()), [store.doc.project]);
    const clear = useCallback(() => {
        host.current?.removeAttribute('data-drop-valid');
        host.current?.querySelector('[data-drop-card]')?.removeAttribute('data-drop-card');
    }, [host]);
    // 拖动在哪里结束都收起描边。
    useEffect(() => {
        document.addEventListener('dragend', clear, true);
        return () => document.removeEventListener('dragend', clear, true);
    }, [clear]);
    if (!enabled || !zones) return {};
    const target = (event: DragEvent) => {
        const drag = paletteDrag(),
            card = (event.target as Element).closest<HTMLElement>('.map-graph-room,.map-graph-zone');
        if (!drag || !card) return null;
        const roomId = card.dataset.room,
            zoneId = card.dataset.zone ?? zones.find(zone => zone.rooms.some(room => room.id === roomId))?.id;
        return zoneId && paletteDropValid(drag, '2d', placeable, roomId) ? {drag, zoneId, ...(roomId ? {roomId} : {})} : null;
    };
    return {
        onDragOver: (event: DragEvent) => {
            if (!event.dataTransfer.types.includes(PALETTE_DRAG)) return;
            event.preventDefault();
            const at = target(event),
                card =
                    at &&
                    host.current?.querySelector(
                        at.roomId && paletteDropMode(at.drag, '2d') === 'fixed'
                            ? `.map-graph-room[data-room="${CSS.escape(at.roomId)}"]`
                            : `.map-graph-zone[data-zone="${CSS.escape(at.zoneId)}"]`
                    );
            if (card?.hasAttribute('data-drop-card') !== true) clear();
            card?.setAttribute('data-drop-card', '');
            host.current?.setAttribute('data-drop-valid', String(!!at));
            event.dataTransfer.dropEffect = at ? 'copy' : 'none';
        },
        onDragLeave: (event: DragEvent) => {
            if (!host.current?.contains(event.relatedTarget as Element | null)) clear();
        },
        onDrop: (event: DragEvent) => {
            if (!event.dataTransfer.types.includes(PALETTE_DRAG)) return;
            event.preventDefault();
            const at = target(event);
            clear();
            setPaletteDrag(null);
            if (at) void dropPaletteEntry(store, at.drag, '2d', at).catch(store.report);
        }
    };
}

/** 门线：按 `routeDoors` 走好的折线画；卡片刚出现、还没算出折线时先用连接点画一条折线。 */
function doorPath(props: Pick<EdgeProps, 'sourceX' | 'sourceY' | 'targetX' | 'targetY' | 'sourcePosition' | 'targetPosition'>, route: DoorRoute | undefined) {
    if (route) return [roundedPath(route.points, 8), route.mid.x, route.mid.y] as const;
    const [path, x, y] = getSmoothStepPath(props);
    return [path, x, y] as const;
}
/** 门两端的小圆点：一眼看出线从卡片的哪一面出、进哪一面。 */
const EndDots = ({route, className}: {route: DoorRoute | undefined; className: string}) =>
    route ? (
        <>
            <circle cx={route.points[0]!.x} cy={route.points[0]!.y} r={3.5} className={className} />
            <circle cx={route.points[route.points.length - 1]!.x} cy={route.points[route.points.length - 1]!.y} r={3.5} className={className} />
        </>
    ) : null;

/** 区内门：一个小门牌，只有选中时才写出门型。 */
function InnerDoorEdge({id, data, ...props}: EdgeProps<Edge<{door: GraphZone['doors'][number]; route?: DoorRoute}>>) {
    const actions = useGraph(),
        door = data!.door;
    const [path, x, y] = doorPath(props, data!.route);
    const selected = isSelected(actions, door.selection);
    return (
        <>
            <BaseEdge id={id} path={path} className={cn('map-graph-inner', door.kind === 'none' && 'is-open')} />
            <EndDots route={data!.route} className="map-graph-inner-end" />
            <EdgeLabelRenderer>
                <button
                    type="button"
                    className={cn('map-graph-door-mark nodrag nopan', selected && 'is-selected')}
                    data-door-kind={door.kind}
                    data-graph-door={door.toRoomId}
                    aria-pressed={selected}
                    style={{transform: `translate(-50%,-50%) translate(${x}px,${y}px)`}}
                    aria-label={doorName(door.kind, door.size)}
                    title={doorName(door.kind, door.size)}
                    onClick={event => {
                        event.stopPropagation();
                        actions.pick(door.selection, event);
                    }}
                >
                    {door.kind === 'none' ? <DoorOpen /> : <DoorClosed />}
                    {selected ? <span>{doorName(door.kind, door.size)}</span> : null}
                </button>
            </EdgeLabelRenderer>
        </>
    );
}

/** 区域门：一行写门型与门上的条件（钥匙、电池、封死、警报、扫描、血门），贴在连线正中、两区之间（排布给相连的两区留了标签的位置）；
 *  尺寸和连的是哪两个区在悬停提示里，选中时写出尺寸。 */
function ZoneDoorEdge({id, data, ...props}: EdgeProps<Edge<{door: GraphZoneDoor; route?: DoorRoute; ends: string}>>) {
    const actions = useGraph(),
        door = data!.door,
        route = data!.route;
    const [path, x, y] = doorPath(props, route);
    const selected = isSelected(actions, door.selection);
    const alarm = door.badges.some(badge => badge.kind === 'alarm');
    const text = [data!.ends, door.name, doorName(door.kind, door.size), ...door.badges.map(badge => tg('badge.' + badge.kind, {count: badge.count ?? 0}))]
        .filter(Boolean)
        .join(' · ');
    return (
        <>
            <BaseEdge id={id} path={path} className={cn('map-graph-zone-door', alarm && 'is-alarm', selected && 'is-selected')} data-door-kind={door.kind} />
            <EndDots route={route} className={cn('map-graph-zone-door-end', alarm && 'is-alarm')} />
            <EdgeLabelRenderer>
                <button
                    type="button"
                    className={cn('map-graph-door-label nodrag nopan', selected && 'is-selected')}
                    data-door-kind={door.kind}
                    data-graph-door={door.toRoomId}
                    aria-pressed={selected}
                    style={{transform: `translate(-50%,-50%) translate(${x}px,${y}px)`}}
                    aria-label={text}
                    title={text}
                    data-spotlit={actions.spotlight?.has(selectionKey(door.selection)) || undefined}
                    onClick={event => {
                        event.stopPropagation();
                        actions.pick(door.selection, event);
                    }}
                >
                    <span className="map-graph-door-kind">
                        {door.kind === 'bulkhead' ? <Lock /> : <Shield />}
                        {selected ? doorName(door.kind, door.size) : tg('kind.' + door.kind)}
                    </span>
                    {door.badges.length ? (
                        <span className="map-graph-door-badges">
                            {door.badges.map(badge => (
                                <span
                                    key={badge.kind}
                                    data-badge={badge.kind}
                                    className={cn(actions.lens !== 'all' && actions.lens !== badgeLens[badge.kind] && 'is-dim')}
                                >
                                    {badgeIcon[badge.kind]}
                                    {tg('badge.' + badge.kind, {count: badge.count ?? 0})}
                                </span>
                            ))}
                        </span>
                    ) : null}
                </button>
            </EdgeLabelRenderer>
        </>
    );
}

/** 对齐的门洞：同一对区之间的合成一条虚线，点开逐对选封住（默认）、无门或弱门；连通后绕开上锁或报警的区入口时提醒。 */
function LoopEdge({id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data}: EdgeProps<Edge<{loops: GraphLoop[]}>>) {
    const actions = useGraph(),
        loops = data!.loops;
    const [path, x, y] = getBezierPath({sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition});
    const choices = new Set(loops.map(loop => roomLinkChoice(loop.candidate))),
        bypass = [...new Set(loops.flatMap(loop => loop.bypass))];
    const roomName = actions.roomName;
    const kindText = choices.size === 1 ? roomLinkChoiceText([...choices][0]!) : tg('mixed');
    return (
        <>
            <BaseEdge id={id} path={path} className={cn('map-graph-loop', !choices.has('none') && !choices.has('weak') && 'is-sealed')} />
            <EdgeLabelRenderer>
                <Popover>
                    <PopoverTrigger
                        render={
                            <button
                                type="button"
                                className={cn('map-graph-loop-label nodrag nopan', bypass.length && 'is-warn')}
                                data-graph-loop={id}
                                style={{transform: `translate(-50%,-50%) translate(${x}px,${y}px)`}}
                            />
                        }
                    >
                        <Spline />
                        {kindText}
                        {loops.length > 1 ? <span>×{loops.length}</span> : null}
                        {bypass.length ? (
                            <span className="map-graph-warn">
                                <AlertTriangle />
                                {tg('bypass', {zones: bypass.join('、')})}
                            </span>
                        ) : null}
                    </PopoverTrigger>
                    <PopoverContent align="center" className="grid w-80 gap-2 p-3" data-graph-loop-menu="">
                        <PopoverTitle className="text-ui font-semibold">{tg('loop')}</PopoverTitle>
                        <p className="m-0 text-ui-sm text-fg-3">{tg('loopHint')}</p>
                        {loops.map(loop => (
                            <div key={loop.candidate.id} className="grid gap-1.5" data-loop={loop.candidate.id}>
                                <span className="text-ui-sm text-fg-2">
                                    {roomName(loop.candidate.a.roomId)} ↔ {roomName(loop.candidate.b.roomId)}
                                </span>
                                <RoomLinkToggle value={roomLinkChoice(loop.candidate)} onChange={choice => actions.store.setRoomLink(loop.candidate, choice)} />
                                {loop.bypass.length ? (
                                    <p className="m-0 flex items-center gap-1 text-ui-sm text-warn-ink">
                                        <AlertTriangle className="size-4" />
                                        {tg('bypass', {zones: loop.bypass.join('、')})}
                                    </p>
                                ) : null}
                            </div>
                        ))}
                    </PopoverContent>
                </Popover>
            </EdgeLabelRenderer>
        </>
    );
}

/** 选中区时的事件线：这个区里的终端指令、钥匙、电池指向别的区。 */
function EventEdge({id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data}: EdgeProps<Edge<{title: string; selection: MapSelection}>>) {
    const actions = useGraph();
    const [path, x, y] = getBezierPath({sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition});
    return (
        <>
            <BaseEdge id={id} path={path} className="map-graph-event" />
            <EdgeLabelRenderer>
                <button
                    type="button"
                    className="map-graph-event-label nodrag nopan"
                    style={{transform: `translate(-50%,-50%) translate(${x}px,${y}px)`}}
                    onClick={event => {
                        event.stopPropagation();
                        actions.pick(data!.selection, event);
                    }}
                >
                    {data!.title}
                </button>
            </EdgeLabelRenderer>
        </>
    );
}

const nodeTypes = {zone: ZoneCard, room: RoomCard};
const hideAttribution = {hideAttribution: true};
const miniMapNodeClass = (node: Node) => (node.type === 'zone' ? 'map-graph-mini-zone' : 'map-graph-mini-room');
const edgeTypes = {inner: InnerDoorEdge, zoneDoor: ZoneDoorEdge, loop: LoopEdge, event: EventEdge};

/** 找区号、房间和关卡里的任何东西（终端、门、触发区、物件…）：选中它，图跳到它所在的区。
 *  没有位置的东西（区域随机生成的终端、随机物资）也从这里选。 */
function GraphSearch({
    store,
    graph,
    data,
    jump
}: {
    store: MapState;
    graph: MapGraph;
    data: NativeGameData | null;
    jump: (target: {zoneId: string; roomId?: string; selection?: MapSelection}) => void;
}) {
    const language = useLanguage();
    const [query, setQuery] = useState(''),
        [open, setOpen] = useState(false);
    const text = query.trim().toLowerCase();
    const matches = useMemo(() => {
        if (!text) return [];
        const rows: {key: string; label: string; detail: string; zoneId: string; roomId?: string; selection?: MapSelection}[] = [];
        for (const zone of graph.zones) {
            if (zone.number.toLowerCase().includes(text) || zone.name.toLowerCase().includes(text))
                rows.push({key: 'z' + zone.id, label: zone.number, detail: zone.name, zoneId: zone.id});
            for (const room of zone.rooms)
                if (room.name.toLowerCase().includes(text))
                    rows.push({key: 'r' + room.id, label: room.name, detail: zone.number, zoneId: zone.id, roomId: room.id});
        }
        const numbers = new Map(graph.zones.map(zone => [zone.id, zone.number]));
        const walk = (nodes: readonly OutlineNode[], zoneId: string | null) => {
            for (const node of nodes) {
                const zone = node.kind === 'zone' && node.selection?.type === 'zone' ? node.selection.id : zoneId;
                if (
                    zone &&
                    numbers.has(zone) &&
                    node.selection &&
                    node.kind !== 'zone' &&
                    node.kind !== 'room' &&
                    [node.label, node.meta].some(value => value?.toLowerCase().includes(text))
                )
                    rows.push({key: 'o' + node.id, label: node.label, detail: numbers.get(zone)!, zoneId: zone, selection: node.selection});
                if (node.children) walk(node.children, zone);
            }
        };
        if (store.doc.project) walk(outlineNodes(store, language, data), null);
        // 区卡片抬头上的内容标签（随机任务品、模型等）也能搜到。
        const found = new Set(rows.flatMap(row => (row.selection ? [selectionKey(row.selection)] : [])));
        for (const zone of graph.zones)
            for (const chip of zone.chips)
                if (chip.name.toLowerCase().includes(text) && !found.has(selectionKey(chip.selection))) {
                    found.add(selectionKey(chip.selection));
                    rows.push({key: 'c' + zone.id + chip.key, label: chip.name, detail: zone.number, zoneId: zone.id, selection: chip.selection});
                }
        return rows.slice(0, 12);
    }, [graph, text, store, language, data]);
    const choose = (row: (typeof matches)[number]) => {
        jump(row);
        setOpen(false);
        setQuery('');
    };
    return (
        <div
            className="map-graph-search"
            onBlur={event => {
                if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
            }}
            onKeyDown={event => {
                if (event.nativeEvent.isComposing) return;
                const input = event.currentTarget.querySelector('input');
                if (event.key === 'Escape') {
                    event.preventDefault();
                    input?.focus();
                    setQuery('');
                    setOpen(false);
                }
                if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
                const rows = Array.from(event.currentTarget.querySelectorAll('button'));
                if (!rows.length) return;
                event.preventDefault();
                const index = rows.indexOf(event.target as HTMLButtonElement);
                if (event.key === 'ArrowDown') rows[(index + 1) % rows.length]?.focus();
                else if (index === 0) input?.focus();
                else rows.at(index < 0 ? -1 : index - 1)?.focus();
            }}
        >
            <Search aria-hidden="true" />
            <input
                type="search"
                value={query}
                placeholder={tg('search')}
                aria-label={tg('search')}
                data-graph-search=""
                onChange={event => {
                    setQuery(event.target.value);
                    setOpen(true);
                }}
                onFocus={() => setOpen(true)}
                onKeyDown={event => {
                    if (event.key === 'Enter' && !event.nativeEvent.isComposing && matches[0]) {
                        event.preventDefault();
                        choose(matches[0]);
                    }
                }}
            />
            {open && text ? (
                <ul className="map-graph-search-list" role="listbox" aria-label={tg('search')}>
                    {matches.length ? (
                        matches.map(row => (
                            <li key={row.key} role="option" aria-selected={false}>
                                <button
                                    type="button"
                                    onMouseDown={event => event.preventDefault()}
                                    onClick={() => choose(row)}
                                    data-graph-search-hit={row.roomId ?? row.zoneId}
                                >
                                    <span>{row.label}</span>
                                    <span className="text-fg-3">{row.detail}</span>
                                </button>
                            </li>
                        ))
                    ) : (
                        <li className="map-graph-search-empty">{tg('noMatch')}</li>
                    )}
                </ul>
            ) : null}
        </div>
    );
}

/** The graph reads three things from the editor: the layout tier, the selection and select. The editor context also carries the
 *  check results, which change several times after each edit; passing only these three keeps those updates out of the graph. */
export function MapGraphView({store}: {store: MapState}) {
    const {tier, selection, select} = useEditor<MapRundown>();
    return (
        <ReactFlowProvider>
            <GraphCanvas store={store} tier={tier} selection={selection} select={select} />
        </ReactFlowProvider>
    );
}

type GraphEditor = Pick<ReturnType<typeof useEditor<MapRundown>>, 'tier' | 'selection' | 'select'>;
const GraphCanvas = memo(function GraphCanvas({store, ...editor}: {store: MapState} & GraphEditor) {
    const language = useLanguage();
    const [tool, preview] = useMapStore(
        store,
        s =>
            [
                s.view.roomTool,
                s.view.roomPreview,
                ...authoringFields(s),
                s.view.frameToken,
                s.view.layout,
                s.view.narrow,
                s.sel.selection,
                s.view.hostPick,
                s.dimensionId
            ] as const
    );
    const {data} = useMapSpawnData(store);
    const flow = useReactFlow(),
        flowStore = useStoreApi(),
        canvasWidth = useFlowStore(state => state.width),
        canvasHeight = useFlowStore(state => state.height),
        zoom = Math.round(useFlowStore(state => state.transform[2]) * 100);
    const project = preview?.project ?? store.doc.project;
    // 只按作品、维度与范围重算：`grid()` 与 `scopedProject()` 每次调用都可能给新对象。
    // 投影按上一份结构共享（replaceEqualDeep）：只改了一间房的高度，别的区、房间与门还是同一个对象，下面的布局、节点与连线都不必重算。
    // 换了语言就不共享：卡片上的字（区号、提示、内容条名）都要按新语言重画。
    // 区卡片的敌人只数读区域平衡账本：账本只随作品内容与原版数据变，换选中、范围与语言时不重算。
    const revision = store.doc.revision;
    const enemyTotals = useMemo(
        () => (project && data ? zoneEnemyTotals(project, data) : null),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [project, data, revision]
    );
    const previousGraph = useRef<{language: string; graph: MapGraph} | null>(null);
    const graph = useMemo<MapGraph | null>(() => {
        const grid = preview?.project ?? store.doc.grid(),
            scoped = preview ? dimensionProject(preview.project, store.dimensionId) : store.scopedProject();
        if (!project || !grid || !scoped) return null;
        const built = buildMapGraph({
            scoped,
            source: project,
            grid,
            profileOf: store.doc.roomProfile,
            templates: store.doc.nativeTemplates,
            objects: mapDiagramObjects(store, data),
            data,
            enemyTotals,
            links: roomLinkCandidates(project, grid, store.doc.roomProfile)
        });
        const shared = previousGraph.current?.language === language ? replaceEqualDeep(previousGraph.current.graph, built) : built;
        previousGraph.current = {language, graph: shared};
        return shared;
    }, [
        store,
        project,
        preview,
        store.dimensionId,
        store.sel.scope,
        store.sel.zoneId,
        store.sel.roomId,
        data,
        enemyTotals,
        store.doc.nativeTemplates,
        store.doc.itemCatalog,
        store.doc.catalog,
        language,
        store.doc.revision,
        store.doc.partsRevision
    ]);
    // 两遍布局只读结构（区、房间、门的连法），不读房间名、高度与内容条：结构没变就不重排。
    const shape = useMemo(
        () =>
            graph
                ? JSON.stringify([
                      graph.zones.map(zone => [zone.id, zone.rooms.map(room => room.id), zone.doors.map(door => [door.id, door.fromRoomId, door.toRoomId])]),
                      graph.zoneDoors.map(door => [door.id, door.fromZoneId, door.toZoneId])
                  ])
                : '',
        [graph]
    );
    const latestGraph = useRef(graph);
    latestGraph.current = graph;

    // 大关先折叠成一张张区卡（只写「N 间房」），点开再看房间。
    const [folds, setCollapsed] = useState<ReadonlySet<string>>(new Set());
    const collapsed = useMemo(() => {
        if (!preview || !folds.has(preview.zoneId)) return folds;
        const next = new Set(folds);
        next.delete(preview.zoneId);
        return next;
    }, [folds, preview]);
    const folded = useRef(false);
    useEffect(() => {
        if (graph && !folded.current) {
            folded.current = true;
            if (graph.zones.length > 30) setCollapsed(new Set(graph.zones.map(zone => zone.id)));
        }
    }, [graph]);
    const toggleZone = useCallback(
        (id: string) =>
            setCollapsed(current => {
                const next = new Set(current);
                if (!next.delete(id)) next.add(id);
                return next;
            }),
        []
    );

    const [lens, setLens] = useState<GraphLens>('all');
    const [reattach, setReattach] = useState<RoomDrag | null>(null);
    const [menu, setMenu] = useState<{point: {x: number; y: number}; build: () => MenuDefinition} | null>(null);
    const phone = editor.tier === 'phone',
        editable = !phone && !tool;

    // 第一遍：区内房间。
    const [interiors, setInteriors] = useState<Map<string, ZoneInterior> | null>(null);
    useEffect(() => {
        const graph = latestGraph.current;
        if (!graph) return;
        let live = true;
        void layoutZoneInteriors(graph, collapsed).then(
            result => {
                if (live) setInteriors(result);
            },
            error => notify(errorMessage(error), {id: 'map-graph-layout'})
        );
        return () => {
            live = false;
        };
    }, [shape, collapsed]);
    // 抬头高度：按每个区的宽度把抬头排一遍量出来。
    const measure = useRef<HTMLDivElement>(null),
        host = useRef<HTMLDivElement>(null);
    const [heads, setHeads] = useState<Map<string, number> | null>(null);
    useLayoutEffect(() => {
        const host = measure.current;
        if (!host || !interiors) return;
        const next = new Map<string, number>();
        for (const element of host.querySelectorAll<HTMLElement>('[data-measure-zone]'))
            next.set(element.dataset.measureZone!, Math.ceil(element.offsetHeight));
        setHeads(current => (current && current.size === next.size && [...next].every(([id, value]) => current.get(id) === value) ? current : next));
    }, [graph, interiors, collapsed]);
    // 第二遍：区按区域门排成树。
    const [boxes, setBoxes] = useState<Map<string, ZoneBox> | null>(null);
    useEffect(() => {
        const graph = latestGraph.current;
        if (!graph || !interiors || !heads) return;
        let live = true;
        // 长链按画布高度折列：在可读缩放下一列正好放得下。
        const {height} = flowStore.getState(),
            room = height - barBottom(host.current) - 2 * FRAME_MARGIN;
        void layoutZones(graph, interiors, heads, room > 0 ? room / READABLE_ZOOM : Infinity).then(
            result => {
                if (live) setBoxes(result);
            },
            error => notify(errorMessage(error), {id: 'map-graph-layout'})
        );
        return () => {
            live = false;
        };
    }, [shape, interiors, heads, flowStore]);

    const selection = store.sel.selection;
    const selected = useMemo(
        () =>
            new Set(
                editor.selection.flatMap(key => {
                    const value = decodeSelection(key);
                    return value ? [selectionKey(value)] : [];
                })
            ),
        [editor.selection]
    );
    // 选中钥匙、电池、敌人等对象时自动换到对应的看法；取消选择回到「全部」。
    useEffect(() => {
        if (!graph) return;
        const next = lensForSelection(graph, selection);
        if (next) setLens(next);
    }, [selection?.type, selection?.id]); // eslint-disable-line react-hooks/exhaustive-deps

    const hostPick = store.view.hostPick;
    const spotlight = useMemo(() => {
        if (!hostPick || !graph) return null;
        const ids = new Set<string>();
        for (const row of hostPick) ids.add(selectionKey(row));
        return ids;
    }, [hostPick, graph]);

    const pick = useCallback(
        (value: MapSelection, event?: {ctrlKey: boolean; metaKey: boolean; shiftKey: boolean}) => {
            if (store.view.roomTool) return;
            if (event && (event.ctrlKey || event.metaKey || event.shiftKey)) {
                editor.select(encodeSelection(value), 'toggle');
                return;
            }
            if (value.type === 'zone') store.selectZone(value.id);
            else void store.setSelection(value);
        },
        [store, editor.select]
    );
    const startReattach = useCallback(
        (roomId: string) => {
            const drag = store.startRoomDrag(roomId);
            if (!drag || !drag.points.length) {
                notify(tg('reattachNone'), {id: 'map-graph-reattach'});
                return;
            }
            setReattach(drag);
        },
        [store]
    );
    const finishReattach = useCallback(
        (roomId: string, doorwayId: string) => {
            if (reattach) store.reattachRoom(reattach, roomId, doorwayId);
            setReattach(null);
        },
        [store, reattach]
    );
    useEffect(() => {
        if (!reattach) return;
        const cancel = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                setReattach(null);
            }
        };
        window.addEventListener('keydown', cancel);
        return () => window.removeEventListener('keydown', cancel);
    }, [reattach]);

    const layoutNodes = useMemo<Node[]>(() => {
        if (!graph || !boxes || !interiors || !heads) return [];
        const nodes: Node[] = [];
        const existing = new Set(preview ? store.doc.project?.rooms.map(room => room.id) : []);
        for (const zone of graph.zones) {
            const box = boxes.get(zone.id);
            if (!box) continue;
            nodes.push({
                id: zoneNode(zone.id),
                type: 'zone',
                position: zone.pinned ?? {x: box.x, y: box.y},
                width: box.width,
                height: box.height,
                style: {width: box.width, height: box.height},
                data: {zone} satisfies ZoneData,
                // 拖区卡片只挪这张图上的位置（存在区上），不改关卡。
                draggable: editable,
                selectable: false,
                ariaRole: 'treeitem',
                ariaLabel: [zone.title, zone.name].filter(Boolean).join(' ')
            });
            if (collapsed.has(zone.id)) continue;
            const inner = interiors.get(zone.id),
                head = heads.get(zone.id) ?? 0;
            for (const room of zone.rooms) {
                const at = inner?.rooms.get(room.id);
                if (!at) continue;
                nodes.push({
                    id: roomNode(room.id),
                    type: 'room',
                    parentId: zoneNode(zone.id),
                    position: {x: at.x, y: head + at.y},
                    width: ROOM_W,
                    height: ROOM_H,
                    style: {width: ROOM_W, height: ROOM_H},
                    data: {room, zoneId: zone.id, toolbar: toolbarSide(at, inner!.rooms.values())} satisfies RoomData,
                    className: preview && !existing.has(room.id) ? 'map-graph-preview' : undefined,
                    draggable: editable && !room.entry,
                    selectable: false,
                    ariaRole: 'treeitem',
                    ariaLabel: room.name
                });
            }
        }
        return nodes;
    }, [graph, boxes, interiors, heads, collapsed, editable, preview, store]);
    const [nodes, setNodes] = useState<Node[]>([]);
    const applyLayout = useCallback(() => setNodes(current => keepUnchanged(current, layoutNodes)), [layoutNodes]);
    useEffect(applyLayout, [applyLayout]);
    // 只收拖动和量尺寸：节点的增删与选择都由作品决定。
    const onNodesChange = useCallback((changes: NodeChange[]) => {
        const kept = changes.filter(change => change.type === 'position' || change.type === 'dimensions');
        if (kept.length) setNodes(current => applyNodeChanges(kept, current));
    }, []);

    const shownRoom = (roomId: string, zoneId: string) => (collapsed.has(zoneId) ? zoneNode(zoneId) : roomNode(roomId));
    // 每张卡片此刻在画布上的框（拖动中也跟着走）：门线的端点按它算。
    const rects = useMemo(() => {
        const zones = new Map(nodes.filter(node => node.type === 'zone').map(node => [node.id, node.position]));
        const result = new Map<string, Rect>();
        for (const node of nodes) {
            const parent = node.parentId ? zones.get(node.parentId) : undefined;
            result.set(node.id, {
                x: node.position.x + (parent?.x ?? 0),
                y: node.position.y + (parent?.y ?? 0),
                width: node.width ?? 0,
                height: node.height ?? 0
            });
        }
        return result;
    }, [nodes]);
    const routes = useMemo(() => {
        if (!graph) return new Map<string, DoorRoute>();
        const doors: DoorEnds[] = [];
        // 区域门不压任何区卡片；区内门不压同一区里的房间卡。
        const zoneRects = graph.zones.flatMap(zone => rects.get(zoneNode(zone.id)) ?? []);
        for (const door of graph.zoneDoors) {
            const from = rects.get(zoneNode(door.fromZoneId)),
                to = rects.get(zoneNode(door.toZoneId));
            if (from && to)
                doors.push({
                    id: door.id,
                    from: {key: zoneNode(door.fromZoneId), rect: from, aim: rects.get(roomNode(door.fromRoomId))},
                    to: {key: zoneNode(door.toZoneId), rect: to, aim: rects.get(roomNode(door.toRoomId))},
                    side: door.side,
                    obstacles: zoneRects
                });
        }
        for (const zone of graph.zones) {
            const roomRects = zone.rooms.flatMap(room => rects.get(roomNode(room.id)) ?? []);
            for (const door of zone.doors) {
                const from = rects.get(roomNode(door.fromRoomId)),
                    to = rects.get(roomNode(door.toRoomId));
                if (from && to)
                    doors.push({
                        id: door.id,
                        from: {key: roomNode(door.fromRoomId), rect: from},
                        to: {key: roomNode(door.toRoomId), rect: to},
                        side: door.side,
                        obstacles: roomRects
                    });
            }
        }
        return routeDoors(doors);
    }, [graph, rects]);
    const previousEdges = useRef<Edge[]>([]);
    const edges = useMemo<Edge[]>(
        () =>
            (previousEdges.current = keepUnchanged(
                previousEdges.current,
                (() => {
                    if (!graph || !boxes) return [];
                    const rows: Edge[] = [];
                    for (const zone of graph.zones)
                        if (!collapsed.has(zone.id))
                            for (const door of zone.doors)
                                rows.push({
                                    id: door.id,
                                    type: 'inner',
                                    source: roomNode(door.fromRoomId),
                                    target: roomNode(door.toRoomId),
                                    data: {door, route: routes.get(door.id)},
                                    selectable: false,
                                    zIndex: 1
                                });
                    const numbers = new Map(graph.zones.map(zone => [zone.id, zone.number]));
                    for (const door of graph.zoneDoors)
                        rows.push({
                            id: door.id,
                            type: 'zoneDoor',
                            source: zoneNode(door.fromZoneId),
                            target: zoneNode(door.toZoneId),
                            data: {door, route: routes.get(door.id), ends: numbers.get(door.fromZoneId) + ' → ' + numbers.get(door.toZoneId)},
                            selectable: false
                        });
                    const pairs = new Map<string, GraphLoop[]>();
                    for (const loop of graph.loops) {
                        const key = [loop.aZoneId, loop.bZoneId].sort().join('\n');
                        pairs.set(key, [...(pairs.get(key) ?? []), loop]);
                    }
                    for (const [key, loops] of pairs) {
                        const first = loops[0]!.candidate,
                            a = graph.zones.find(zone => zone.id === loops[0]!.aZoneId)!,
                            b = graph.zones.find(zone => zone.id === loops[0]!.bZoneId)!;
                        rows.push({
                            id: 'loop:' + key,
                            type: 'loop',
                            source: shownRoom(first.a.roomId, a.id),
                            sourceHandle: 'r',
                            target: shownRoom(first.b.roomId, b.id),
                            targetHandle: 'l',
                            data: {loops},
                            selectable: false,
                            zIndex: 2
                        });
                    }
                    // 事件线只在选中一个区时画。
                    if (selection?.type === 'zone' && project) {
                        const relations = selectionRelations(project, selection),
                            seen = new Set<string>();
                        // A key or cell found in this zone points at the zone behind the door it opens or powers.
                        const zonesOfSelection = (value: MapSelection): (string | null)[] => {
                            if (value.type === 'zone') return [value.id];
                            if (value.type === 'power') return [zoneForDoor(project, value.id)];
                            if (value.type === 'key') return project.doors.filter(door => door.keyId === value.id).map(door => zoneForDoor(project, door.id));
                            const roomId = 'roomId' in value ? value.roomId : undefined;
                            if (roomId) return [project.rooms.find(room => room.id === roomId)?.zoneId ?? null];
                            return ['zoneId' in value && typeof value.zoneId === 'string' ? value.zoneId : null];
                        };
                        const targets = [...relations.outgoing, ...relations.requirements].flatMap(row =>
                            zonesOfSelection(row.selection).map(target => ({row, target}))
                        );
                        for (const {row, target} of targets) {
                            if (!target || target === selection.id || !boxes.has(target) || seen.has(target + row.title)) continue;
                            seen.add(target + row.title);
                            rows.push({
                                id: 'event:' + row.key + ':' + target,
                                type: 'event',
                                source: zoneNode(selection.id),
                                sourceHandle: 'r',
                                target: zoneNode(target),
                                targetHandle: 'l',
                                data: {title: row.title, selection: row.selection},
                                selectable: false,
                                zIndex: 3
                            });
                            if (seen.size >= 8) break;
                        }
                    }
                    return rows;
                })()
            )),
        [graph, boxes, routes, collapsed, selection, project]
    ); // eslint-disable-line react-hooks/exhaustive-deps

    // 整关取景：放得下就整关居中；放不下时字号不低于可读下限，以起始区为中心取一段，其余拖动或看小地图。
    const frameLevel = useCallback(
        (duration = 0) => {
            const zones = nodes.filter(node => node.type === 'zone');
            if (!zones.length) return;
            const bounds = flow.getNodesBounds(zones),
                {width, height} = flowStore.getState(),
                toolbar = barBottom(host.current),
                available = height - toolbar;
            const fit = Math.min(1, (width - 2 * FRAME_MARGIN) / bounds.width, (available - 2 * FRAME_MARGIN) / bounds.height);
            const startId = graph?.zones.find(zone => zone.rooms.some(room => room.entry))?.id,
                start = zones.find(node => node.id === (startId && zoneNode(startId))) ?? zones[0]!;
            // 最小可读字号下先让出留白，工具条占用的高度始终不可用。
            const zoom = Math.max(READABLE_ZOOM, fit),
                centreX = start.position.x + (start.width ?? 0) / 2,
                centreY = start.position.y + (start.height ?? 0) / 2;
            const x = frameOffset(width, bounds.x, bounds.width, centreX, zoom),
                y = toolbar + frameOffset(available, bounds.y, bounds.height, centreY, zoom);
            void flow.setViewport({x, y, zoom}, {duration});
        },
        [flow, flowStore, nodes, graph]
    );
    const initialized = useNodesInitialized();
    // 试摆和主视图共用同一个画布。换栏时要等画布量到新尺寸，才能消耗这次对准请求。
    const viewportReady = useCallback(() => {
        const element = host.current;
        return initialized && element && canvasWidth > 0 && canvasHeight > 0 && canvasWidth === element.clientWidth && canvasHeight === element.clientHeight;
    }, [initialized, canvasWidth, canvasHeight]);
    const nodeOfSelection = useCallback(
        (value: MapSelection | null): string | null => {
            if (!value || !project) return null;
            if (value.type === 'zone') return zoneNode(value.id);
            const roomId = 'roomId' in value ? value.roomId : value.type === 'room' ? value.id : undefined;
            const room = roomId ? project.rooms.find(row => row.id === roomId) : undefined;
            if (room) return shownRoom(room.id, room.zoneId);
            const zoneId = value.type === 'terminal' ? value.roomId : value.zoneId;
            return zoneId && project.zones.some(zone => zone.id === zoneId) ? zoneNode(zoneId) : null;
        },
        [project, collapsed]
    ); // eslint-disable-line react-hooks/exhaustive-deps
    const fitNode = useCallback((id: string, duration = 300) => void flow.fitView({nodes: [{id}], padding: 0.6, maxZoom: 1.2, duration}), [flow]);
    /** 对准选中的卡片；没有选中就整关。 */
    const fitSelection = useCallback(
        (duration = 300) => {
            const id = nodeOfSelection(selection);
            if (id) fitNode(id, duration);
            else frameLevel(duration);
        },
        [nodeOfSelection, selection, fitNode, frameLevel]
    );
    useLayoutEffect(() => {
        if (!tool) return;
        const before = flow.getViewport(),
            original = store.doc.project;
        return () => {
            if (sameEdition(store.doc.project, original)) void flow.setViewport(before);
        };
    }, [tool, flow, store]);
    const framePlacement = useCallback(() => {
        if (!preview) {
            const from = tool?.fromRoomId && roomNode(tool.fromRoomId);
            return from && nodes.some(node => node.id === from) ? fitNode(from, 0) : frameLevel();
        }
        const edge = preview.project.rooms.find(room => room.id === preview.roomId)?.connection;
        const ids = [roomNode(preview.roomId)];
        if (edge) ids.push(roomNode(edge.fromRoomId));
        if (nodes.some(node => node.id === ids[0])) void flow.fitView({nodes: ids.map(id => ({id})), padding: 0.55, maxZoom: 1.2});
    }, [tool, preview, nodes, flow, fitNode, frameLevel]);
    useEffect(() => {
        if (tool && viewportReady()) framePlacement();
    }, [tool, viewportReady, framePlacement]);
    const frameToken = useRef(store.view.frameToken);
    useEffect(() => {
        if (tool || frameToken.current === store.view.frameToken || !viewportReady()) return;
        const id = nodeOfSelection(selection);
        if (id && !nodes.some(node => node.id === id)) return;
        frameToken.current = store.view.frameToken;
        fitSelection();
    }, [tool, store.view.frameToken, viewportReady, nodeOfSelection, selection, nodes, fitSelection]);
    const lastPane = useRef<{width: number; height: number; top: number; layout: string} | null>(null);
    const layout = store.view.shown;
    // 换栏时沿用 React Flow 量好的宽高，保留缩放和原视野中心。能放下整区时，不把区名推到工具条后面。
    useLayoutEffect(() => {
        const element = host.current;
        if (!element || tool || !nodes.length || !viewportReady() || layout === '3d') return;
        const previous = lastPane.current;
        if (previous && previous.width === canvasWidth && previous.height === canvasHeight && previous.layout === layout) return;
        if (element.querySelector('.react-flow__pane.dragging')) return;
        const top = barBottom(element) + FRAME_MARGIN;
        lastPane.current = {width: canvasWidth, height: canvasHeight, top, layout};
        const id = nodeOfSelection(selection);
        if (!previous || (!id && previous.layout !== layout)) return frameLevel();
        const view = flow.getViewport();
        const x = view.x + (canvasWidth - previous.width) / 2;
        const y = view.y + (canvasHeight + top - previous.height - previous.top) / 2;
        const target = id && nodes.find(node => node.id === id);
        if (!target) {
            const bounds = flow.getNodesBounds(nodes.filter(node => node.type === 'zone'));
            if (
                x + (bounds.x + bounds.width) * view.zoom <= 0 ||
                x + bounds.x * view.zoom >= canvasWidth ||
                y + (bounds.y + bounds.height) * view.zoom <= top ||
                y + bounds.y * view.zoom >= canvasHeight
            )
                return frameLevel();
            void flow.setViewport({...view, x, y});
            return;
        }
        const card = flow.getNodesBounds([target]);
        const area = target.parentId ? flow.getNodesBounds([target.parentId]) : card;
        const toolbar = element.querySelector('.map-graph-toolbar')?.getBoundingClientRect().width ?? 0;
        const right = Math.max((area.x + area.width) * view.zoom, (card.x + card.width) * view.zoom + toolbar);
        const margin = 12;
        const fits = right - area.x * view.zoom <= canvasWidth - 2 * margin && area.height * view.zoom <= canvasHeight - top - margin;
        const box = fits ? area : card;
        const maxX = fits ? right : (card.x + card.width) * view.zoom + toolbar;
        void flow.setViewport({
            x: Math.max(margin - box.x * view.zoom, Math.min(x, canvasWidth - maxX - margin)),
            y: Math.max(top - box.y * view.zoom, Math.min(y, canvasHeight - (box.y + box.height) * view.zoom - margin)),
            zoom: view.zoom
        });
    }, [canvasWidth, canvasHeight, layout, nodes, viewportReady, selection, nodeOfSelection, tool, flow, frameLevel]);
    // 选中的房间换了区（切出、并回、拖进别的区）：等新的区排好，再把它挪回视野。
    const selectedRoomId = selection?.type === 'room' ? selection.id : selection && 'roomId' in selection ? selection.roomId : undefined;
    const selectedRoom = selectedRoomId ? project?.rooms.find(row => row.id === selectedRoomId) : undefined;
    const roomZone = useRef<{roomId: string; zoneId: string} | null>(null),
        followRoom = useRef<{roomId: string; zoneId: string} | null>(null);
    useEffect(() => {
        if (!selectedRoom) {
            roomZone.current = null;
            return;
        }
        const before = roomZone.current,
            now = {roomId: selectedRoom.id, zoneId: selectedRoom.zoneId};
        if (before?.roomId === now.roomId && before.zoneId !== now.zoneId) followRoom.current = now;
        roomZone.current = now;
    }, [selectedRoom?.id, selectedRoom?.zoneId]);
    useEffect(() => {
        const follow = followRoom.current;
        if (!follow) return;
        const id = collapsed.has(follow.zoneId) ? zoneNode(follow.zoneId) : roomNode(follow.roomId);
        if (!nodes.some(node => node.id === id && (node.type === 'zone' || node.parentId === zoneNode(follow.zoneId)))) return;
        followRoom.current = null;
        requestAnimationFrame(() => fitNode(id));
    }, [nodes, fitNode, collapsed]);

    const jump = useCallback(
        async ({zoneId, roomId, selection}: {zoneId: string; roomId?: string; selection?: MapSelection}) => {
            const target: MapSelection = selection
                ? {...selection, zoneId: selection.zoneId ?? zoneId}
                : roomId
                  ? {type: 'room', id: roomId, roomId}
                  : {type: 'zone', id: zoneId};
            if (!(await store.setSelection(target))) return;
            if ((roomId || (selection?.roomId && selection.type !== 'terminal')) && collapsed.has(zoneId)) toggleZone(zoneId);
            store.view.frameView();
        },
        [store, collapsed, toggleZone]
    );

    const menuView: CanvasMenuView = {
        frame: keys => {
            const ids = keys.flatMap(key => {
                const id = nodeOfSelection(decodeSelection(key));
                return id ? [{id}] : [];
            });
            if (ids.length) void flow.fitView({nodes: ids, padding: 0.6, duration: 300});
        }
    };
    const contextMenu = (event: React.MouseEvent | MouseEvent, build: () => MenuDefinition) => {
        if (phone) return;
        event.preventDefault();
        setMenu({point: {x: event.clientX, y: event.clientY}, build});
    };

    // React Flow 把这些回调交给每一张卡片和每一条线：给它们不变的函数，函数里读这一次渲染的值，画布重画时卡片不跟着重画。
    const live = useRef<
        Pick<
            ComponentProps<typeof ReactFlow>,
            | 'onNodeClick'
            | 'onNodeMouseEnter'
            | 'onNodeMouseLeave'
            | 'onPaneClick'
            | 'onPaneContextMenu'
            | 'onNodeContextMenu'
            | 'onEdgeContextMenu'
            | 'onNodeDragStop'
        >
    >({});
    live.current = {
        onNodeClick: (event, node) => {
            if (reattach) return;
            if (node.type === 'zone') pick({type: 'zone', id: (node.data as ZoneData).zone.id}, event);
            else pick({type: 'room', id: (node.data as RoomData).room.id, roomId: (node.data as RoomData).room.id}, event);
        },
        onNodeMouseEnter: (_, node) => {
            if (store.view.shown !== '2d')
                store.sel.setHover(
                    node.type === 'zone' ? {type: 'zone', id: (node.data as ZoneData).zone.id} : {type: 'room', id: (node.data as RoomData).room.id}
                );
        },
        onNodeMouseLeave: () => store.sel.setHover(null),
        onPaneClick: () => {
            if (reattach) {
                setReattach(null);
                return;
            }
            void store.clearSelection().then(ok => {
                if (ok) editor.select(null);
            });
        },
        onPaneContextMenu: event => contextMenu(event, () => blankMenu(store, () => void flow.fitView({padding: 0.1, duration: 300}))),
        onNodeContextMenu: (event, node) => {
            if (node.type === 'zone') {
                const id = (node.data as ZoneData).zone.id;
                contextMenu(event, () => zoneMenu(store, id, menuView));
                return;
            }
            const room = (node.data as RoomData).room;
            void store.setSelection({type: 'room', id: room.id, roomId: room.id}, {revealInspector: false});
            contextMenu(event, () => roomMenu(store, room.id, menuView));
        },
        onEdgeContextMenu: (event, edge) => {
            const door = (edge.data as {door?: GraphZoneDoor} | undefined)?.door;
            if (!door || edge.type !== 'zoneDoor') return;
            contextMenu(event, () =>
                doorMenu(store, {doorId: door.selection.type === 'door' ? door.selection.id : null, roomId: door.toRoomId, zoneId: door.toZoneId}, menuView)
            );
        },
        onNodeDragStop: (event, node) => {
            if (!graph) return;
            if (node.type === 'zone') {
                const {zone} = node.data as ZoneData;
                const box = boxes?.get(zone.id),
                    was = zone.pinned ?? box;
                if (!was || Math.round(was.x) !== Math.round(node.position.x) || Math.round(was.y) !== Math.round(node.position.y))
                    store.setZoneGraphAt(zone.id, node.position);
                return;
            }
            const {room, zoneId} = node.data as RoomData;
            const pointer = 'clientX' in event ? event : event.changedTouches[0];
            if (!pointer) {
                applyLayout();
                return;
            }
            const at = flow.screenToFlowPosition({x: pointer.clientX, y: pointer.clientY});
            const target = graph.zones.find(zone => {
                const box = rects.get(zoneNode(zone.id));
                return box && at.x >= box.x && at.x <= box.x + box.width && at.y >= box.y && at.y <= box.y + box.height;
            });
            if (target && target.id !== zoneId) {
                if (store.zoneMoveTargets(room.id).includes(target.id)) store.moveRoomToZone(room.id, target.id);
                else notify(tg('dragRejected', {room: room.name, zone: target.number}), {id: 'map-graph-drag'});
            }
            applyLayout();
        }
    };
    const flowHandlers = useMemo(
        () =>
            ({
                onNodeClick: (...args) => live.current.onNodeClick?.(...args),
                onNodeMouseEnter: (...args) => live.current.onNodeMouseEnter?.(...args),
                onNodeMouseLeave: (...args) => live.current.onNodeMouseLeave?.(...args),
                onPaneClick: (...args) => live.current.onPaneClick?.(...args),
                onPaneContextMenu: (...args) => live.current.onPaneContextMenu?.(...args),
                onNodeContextMenu: (...args) => live.current.onNodeContextMenu?.(...args),
                onEdgeContextMenu: (...args) => live.current.onEdgeContextMenu?.(...args),
                onNodeDragStop: (...args) => live.current.onNodeDragStop?.(...args)
            }) satisfies typeof live.current,
        []
    );
    // 卡片与连线都读它：只在它们画出来的东西变了时换（改一间房的高度只重画那一张卡）。
    const zoneDoors = graph?.zoneDoors;
    const roomName = useCallback(
        (roomId: string) => latestGraph.current?.zones.flatMap(zone => zone.rooms).find(room => room.id === roomId)?.name ?? roomId,
        []
    );
    const containingNode = useMemo(
        () => (selection && selection.type !== 'zone' && selection.type !== 'room' ? nodeOfSelection(selection) : null),
        [nodeOfSelection, selection]
    );
    const actions = useMemo<GraphActions | null>(
        () =>
            zoneDoors
                ? {
                      store,
                      editable,
                      lens,
                      selected,
                      containingNode,
                      spotlight,
                      collapsed,
                      toggleZone,
                      pick,
                      reattach,
                      startReattach,
                      finishReattach,
                      zoneDoors,
                      roomName
                  }
                : null,
        [store, editable, lens, selected, containingNode, spotlight, collapsed, toggleZone, pick, reattach, startReattach, finishReattach, zoneDoors, roomName]
    );
    const paletteDrop = usePaletteDrop(store, host, graph?.zones, editable && !tool);
    if (!project || !graph || !actions) return null;
    return (
        <GraphContext.Provider value={actions}>
            <div
                ref={host}
                className="map-graph"
                data-map-graph=""
                {...paletteDrop}
                data-placing-room={!!tool || undefined}
                data-graph-lens={lens}
                data-graph-spotlight={spotlight ? [...spotlight].map(key => key.replace('\n', ':')).join(' ') : undefined}
            >
                <ReactFlow
                    nodes={nodes}
                    edges={edges}
                    nodeTypes={nodeTypes}
                    edgeTypes={edgeTypes}
                    onNodesChange={onNodesChange}
                    nodesConnectable={false}
                    elementsSelectable={false}
                    nodesFocusable={!tool}
                    edgesFocusable={false}
                    minZoom={0.08}
                    maxZoom={2}
                    zoomOnDoubleClick={false}
                    aria-label={tg('canvas')}
                    proOptions={hideAttribution}
                    {...(tool ? {} : flowHandlers)}
                >
                    {graph.zones.length > 8 ? (
                        <MiniMap pannable zoomable className="map-graph-minimap" nodeClassName={miniMapNodeClass} ariaLabel={tg('minimap')} />
                    ) : null}
                    {/* 引用原版的维度在这一关里没有区域：画布写明内容跟游戏走、去哪里改。 */}
                    {store.dimensionId && !project.native?.layouts.some(layout => layout.dimensionId === store.dimensionId) ? (
                        <Panel position="top-center" className="map-help max-w-md text-center" style={{top: '35%'}} data-graph-vanilla-dimension="">
                            {tg('vanillaDimension')}
                        </Panel>
                    ) : null}
                </ReactFlow>
                <div ref={measure} className="map-graph-measure" aria-hidden="true" inert>
                    {interiors
                        ? graph.zones.map(zone => (
                              <div key={zone.id} data-measure-zone={zone.id} className="map-graph-zone" style={{width: interiors.get(zone.id)?.width}}>
                                  <ZoneHead zone={zone} actions={actions} />
                              </div>
                          ))
                        : null}
                </div>
                <CanvasToolbar
                    canvas="2d"
                    frameLabel={t('mapCanvas.fitPlan')}
                    onFrame={tool ? framePlacement : () => fitSelection()}
                    pinned={!tool && store.view.shown === '2d' ? <MapLayoutSwitch store={store} /> : undefined}
                    start={
                        tool ? (
                            <span className="px-2 text-ui-sm text-accent-ink">{tg('placementPreview')}</span>
                        ) : (
                            <div className="map-graph-start">
                                {editable ? <MapAddButton store={store} /> : null}
                                <GraphSearch store={store} graph={graph} data={data} jump={jump} />
                                <SelectField
                                    label={tg('lens.label')}
                                    className="map-graph-lens"
                                    value={lens}
                                    onValueChange={value => setLens(value as GraphLens)}
                                    items={graphLenses.map(value => ({value, label: tg('lens.' + value), icon: lensIcon[value]}))}
                                />
                                <GraphDimensions store={store} editable={editable} />
                            </div>
                        )
                    }
                >
                    {editable && graph.zones.some(zone => zone.pinned) ? (
                        <ToolbarButton
                            render={
                                <IconButton
                                    label={tg('resetLayout')}
                                    icon={<RotateCcw />}
                                    size="icon-sm"
                                    data-graph-reset-layout=""
                                    onClick={() => store.resetGraphLayout()}
                                />
                            }
                        />
                    ) : null}
                    <ToolbarButton
                        render={<IconButton label={t('map.zoomOut')} icon={<Minus />} size="icon-sm" onClick={() => void flow.zoomOut({duration: 200})} />}
                    />
                    <output className="min-w-11 text-center text-ui-sm tabular-nums text-fg-2" aria-label={tg('zoom')}>
                        {zoom}%
                    </output>
                    <ToolbarButton
                        render={<IconButton label={t('map.zoomIn')} icon={<Plus />} size="icon-sm" onClick={() => void flow.zoomIn({duration: 200})} />}
                    />
                </CanvasToolbar>
                {reattach ? (
                    <div className="map-graph-banner" role="status" data-graph-reattaching="">
                        <Spline aria-hidden="true" />
                        <span>
                            {tg('reattachTitle', {room: graph.zones.flatMap(zone => zone.rooms).find(room => room.id === reattach.roomId)?.name ?? ''})}
                        </span>
                        <Button size="sm" variant="secondary" onClick={() => setReattach(null)}>
                            <X />
                            {t('map.cancel')}
                        </Button>
                    </div>
                ) : null}
                <MapPointMenu point={menu?.point ?? null} onClose={() => setMenu(null)} menu={menu?.build ?? null} />
            </div>
        </GraphContext.Provider>
    );
});
