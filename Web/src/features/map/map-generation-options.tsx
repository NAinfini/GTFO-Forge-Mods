import {templateTitle} from '../../forge/map/map-room-labels.ts';
import {NATIVE_CELL, roomRoot, tileAt} from '../../forge/map/map-room-layout.ts';
import {plugOpening} from '../../forge/room/room-door-match.ts';
import {openestCap, plugCapName} from '../../forge/room/room-boundaries.ts';
import {useState, type ReactNode} from 'react';
import {Plus, RotateCcw, Settings2, Trash2} from 'lucide-react';
import {t} from '../../shared/i18n/i18n.ts';
import {NumberField} from '../../shared/ui/number-field.tsx';
import {PropertyRow, PropertyText} from '../../shared/ui/property-row.tsx';
import {SelectField} from '../../shared/ui/select.tsx';
import {Checkbox} from '../../shared/ui/checkbox.tsx';
import {Button, IconButton} from '../../shared/ui/button.tsx';
import {FieldBrowser, type FieldBrowserField} from '../../shared/editor/dialog-layouts.tsx';
import {SummaryRow} from '../../shared/ui/summary-row.tsx';
import {authoringFields, useMapStore, type MapState} from './state/map-state.ts';
import {useMapSpawnData} from './state/map-panel-data.ts';
import {mapGenerationIssues} from '../../forge/map/map-generation-checks.ts';
import {clean} from '../../forge/map/commands/map-content-commands.ts';
import {
    generationDimensionKey,
    type MapGenerationOptions,
    type MapGenerationRoomOptions,
    type MapGenerationZoneOptions,
    type MapGenerationDimensionOptions,
    type MapGenerationConnectionOptions
} from '../../forge/map/map-generation-options.ts';
import {nativeObject, nativeObjects} from '../../forge/map/map-native-values.ts';
import {effectiveComplexResourceSet} from '../../forge/map/map-native-resource-set.ts';
import type {NativeGameData} from '../../forge/map/map-native-types.ts';
import type {NativeBlock} from '../../forge/map/map-types.ts';
import {zoneTitle} from '../../forge/map/map-zone-alias.ts';
import {roomTitle} from '../../forge/map/map-room-title.ts';
import {reconcileRoomSequenceAddresses, RoomSequenceAddressFields} from './map-generation-room-sequence.tsx';

const key = 'mapEditor.generation.';
const groups = ['resources', 'rooms', 'areas', 'connections', 'expansion', 'dimensions'] as const;
type Group = (typeof groups)[number];
const label = (name: string) => t(key + name);
const nativeChoice = () => ({value: '', label: label('native')});
const integer = {maximumFractionDigits: 0, useGrouping: false};
function NumberOption({
    name,
    title,
    value,
    onChange,
    whole = false,
    min,
    max
}: {
    name: string;
    title?: string;
    value: number | null;
    onChange: (value: number | undefined) => void;
    whole?: boolean;
    min?: number;
    max?: number;
}) {
    return (
        <PropertyRow label={title ?? label(name)} data-generation-field={name}>
            <NumberField inline value={value} min={min} max={max} format={whole ? integer : undefined} onValueChange={value => onChange(value ?? undefined)} />
        </PropertyRow>
    );
}
function Choice({
    name,
    title,
    value,
    onChange,
    options
}: {
    name: string;
    title?: string;
    value: string;
    onChange: (value: string) => void;
    options: {value: string; label: string}[];
}) {
    return (
        <PropertyRow label={title ?? label(name)} data-generation-field={name}>
            <SelectField inline label={title ?? label(name)} value={value} onValueChange={onChange} items={options} />
        </PropertyRow>
    );
}
function Tick({name, value, onChange}: {name: string; value: boolean; onChange: (value: boolean) => void}) {
    return (
        <PropertyRow label={label(name)} data-generation-field={name}>
            <Checkbox checked={value} onCheckedChange={onChange} aria-label={label(name)} />
        </PropertyRow>
    );
}
function FloorSizeOption({
    value,
    config,
    onChange
}: {
    value: MapGenerationDimensionOptions['grid'];
    config: NativeBlock | undefined;
    onChange: (value: MapGenerationDimensionOptions['grid']) => void;
}) {
    // 楼层边长按米显示：游戏按格存，一格 NATIVE_CELL 米。
    const size = value?.size ?? (typeof config?.GridSize === 'number' ? config.GridSize : undefined);
    return (
        <NumberOption
            name="floorSize"
            value={size === undefined ? null : size * NATIVE_CELL}
            whole
            min={NATIVE_CELL}
            max={2147483647}
            onChange={value => onChange(value === undefined ? undefined : {size: Math.max(1, Math.round(value / NATIVE_CELL))})}
        />
    );
}
/** 整关（或一间房）的生成设置：检查器和房间面板里只占一行，点开是一个宽弹窗，左边分组、右边这一组的设置。 */
export function MapGenerationPanel({store, roomId}: {store: MapState; roomId?: string}) {
    useMapStore(store, authoringFields);
    const [open, setOpen] = useState(false),
        project = store.doc.project;
    if (!project) return null;
    const count = specifiedCount(project.generation, roomId);
    return (
        <div data-editor-field="generation" data-generation-root="" className="min-w-0">
            <SummaryRow
                icon={Settings2}
                tone="room"
                label={label(roomId ? 'rowRoom' : 'rowLevel')}
                value={count ? t(key + 'rowValue', {count}) : label('rowNative')}
                dialogTitle={label(roomId ? 'rowRoom' : 'rowLevel')}
                dialogSize="xl"
                flush
                open={open}
                onOpenChange={setOpen}
            >
                <GenerationFields
                    store={store}
                    initialRoom={roomId}
                    replaceEntry={() => {
                        setOpen(false);
                        store.replaceEntry();
                    }}
                />
            </SummaryRow>
        </div>
    );
}
/** 已经指定了生成方式的对象数：整关数房间、区域、空间、通道；单间房数它自己的房间与通道设置。 */
function specifiedCount(options: MapGenerationOptions | undefined, roomId?: string): number {
    const set = (value: unknown) => !!value && typeof value === 'object' && Object.keys(value).length > 0;
    if (!options) return 0;
    if (roomId !== undefined) return Number(set(options.rooms?.[roomId])) + Number(set(options.connections?.[roomId]));
    return [options.rooms, options.zones, options.dimensions, options.connections].reduce((sum, rows) => sum + Object.values(rows ?? {}).filter(set).length, 0);
}

function GenerationFields({store, initialRoom, replaceEntry}: {store: MapState; initialRoom?: string; replaceEntry: () => void}) {
    useMapStore(store, authoringFields);
    const {data, error} = useMapSpawnData(store),
        project = store.doc.project!,
        templates = store.doc.nativeTemplates;
    const [roomId, setRoomId] = useState(initialRoom ?? project.entryRoomId ?? project.rooms[0]?.id ?? '');
    const [zoneId, setZoneId] = useState(project.rooms.find(room => room.id === roomId)?.zoneId ?? project.zones[0]?.id ?? '');
    const initialZone = project.zones.find(zone => zone.id === project.rooms.find(room => room.id === initialRoom)?.zoneId);
    const [dimension, setDimension] = useState(
        generationDimensionKey(project.native?.layouts.find(layout => layout.id === initialZone?.layoutId)?.dimensionId ?? null)
    );
    const scope: readonly Group[] = initialRoom !== undefined ? ['rooms', 'areas', 'connections'] : groups;
    const [back, setBack] = useState<Group>(scope[0]);
    const [pick, setPickState] = useState<{kind: 'room' | 'connection' | 'cap' | 'divider'; group: Group; choose: (path: string) => void} | null>(null);
    /** 进选部件的子页前记下是从哪一组来的，退回来时落在同一组。 */
    const setPick = (value: typeof pick) => {
        if (value) setBack(value.group);
        setPickState(value);
    };
    const options = project.generation ?? {},
        room = project.rooms.find(row => row.id === roomId),
        zone = project.zones.find(row => row.id === zoneId);
    const ro = options.rooms?.[roomId] ?? {},
        zo = options.zones?.[zoneId] ?? {},
        di = options.dimensions?.[dimension] ?? {},
        co = options.connections?.[roomId] ?? {};
    // 每次改一个对象的生成选项：交给 `generation.set`，整份经模式校验。
    const setTarget = <T extends object>(scope: 'rooms' | 'zones' | 'dimensions' | 'connections', target: string, current: T, edit: (value: T) => void) => {
        const value = structuredClone(current);
        edit(value);
        return store.command('generation.set', {scope, target, options: value as Record<string, unknown>});
    };
    const roomOption = (edit: (value: MapGenerationRoomOptions) => void) => setTarget('rooms', roomId, ro, edit);
    const zoneOption = (edit: (value: MapGenerationZoneOptions) => void) => setTarget('zones', zoneId, zo, edit);
    const dimensionOption = (edit: (value: MapGenerationDimensionOptions) => void) => setTarget('dimensions', dimension, di, edit);
    const connectionOption = (edit: (value: MapGenerationConnectionOptions) => void) => setTarget('connections', roomId, co, edit);
    const roomChoices = project.rooms.map(row => ({value: row.id, label: roomTitle(project, row, templates)}));
    const dimensionChoices = [
        {value: 'main', label: label('mainDimension')},
        ...(project.native?.dimensions ?? []).map((row, index) => ({value: row.id, label: t(key + 'dimensionName', {n: index + 1})}))
    ];
    const roomDimension = (id: string) => {
        const room = project.rooms.find(row => row.id === id),
            zone = project.zones.find(row => row.id === room?.zoneId);
        return generationDimensionKey(project.native?.layouts.find(row => row.id === zone?.layoutId)?.dimensionId ?? null);
    };
    const template = templates.find(row => row.sourcePrefab === room?.sourcePrefab),
        areas = template?.areas ?? [];
    const areaChoices = areas.map((area, index) => ({value: String(area.path), label: t(key + 'areaName', {letter: String.fromCharCode(65 + index)})}));
    const areaOrder = ro.areaOrder ?? areaChoices.map(row => row.value);
    const resourceChoices = resourceOptions(data, templates, 'room');
    const unavailable = mapGenerationIssues(project, templates).filter(
        issue =>
            issue.roomId === roomId ||
            (issue.zoneId === zoneId && (initialRoom === undefined || issue.roomId === undefined)) ||
            (initialRoom === undefined && issue.path.startsWith('dimensions.' + dimension + '.'))
    );
    const currentSet = data
        ? effectiveComplexResourceSet(project, data, project.rooms.find(room => room.id === project.entryRoomId)?.sourcePrefab ?? '')
        : undefined;
    const nativeDimension = nativeObject(project.native?.dimensions.find(row => row.id === dimension)?.fields.DimensionData);
    const dimensionResource = di.resourceSet ?? nativeDimension?.DimensionResourceSetID;
    const resourceRef = nativeObject(dimensionResource);
    const dimensionSet =
        dimension === 'main'
            ? currentSet
            : resourceRef?.$ref === 'block'
              ? project.native?.blocks.find(row => row.id === resourceRef.id && row.type === 'ComplexResourceSet')?.fields
              : data?.ComplexResourceSet?.Blocks.find(row => row.persistentID === dimensionResource);
    const config = nativeObject(dimensionSet?.LevelGenConfig);
    const setSequence = (kind: 'rooms' | 'connections', paths: string[], cycle: boolean) =>
        zoneOption(value => {
            if (!paths.length) {
                value[kind] = undefined;
                return;
            }
            if (kind === 'rooms')
                value.rooms = reconcileRoomSequenceAddresses(project, zoneId, templates, {cycle, prefabs: paths, addresses: value.rooms?.addresses});
            else value.connections = {cycle, prefabs: paths};
        });
    const pieces = (kind: 'rooms' | 'connections') => {
        const sequence = zo[kind],
            list = sequence?.prefabs ?? [],
            options = kind === 'rooms' ? resourceChoices : resourceOptions(data, templates, 'connection');
        return (
            <section className="grid min-w-0 gap-2" aria-label={label('option.zone.' + kind)}>
                <div className="flex items-center justify-between gap-2">
                    <h3 className="m-0 text-ui font-medium text-fg-1">{label('option.zone.' + kind)}</h3>
                    <IconButton
                        variant="ghost"
                        size="icon-sm"
                        label={t(key + 'addSequence', {kind: label('option.zone.' + kind)})}
                        onClick={() =>
                            setPick({
                                kind: kind === 'rooms' ? 'room' : 'connection',
                                group: 'expansion',
                                choose: path => setSequence(kind, [...list, path], sequence?.cycle ?? true)
                            })
                        }
                        icon={<Plus />}
                    />
                </div>
                {list.map((path, index) => (
                    <div key={index} className="flex min-w-0 items-center gap-2">
                        <PropertyRow label={t(key + 'sequenceStep', {n: index + 1})}>
                            <SelectField
                                inline
                                label={label('choosePiece')}
                                value={path}
                                items={options}
                                onValueChange={path =>
                                    setSequence(
                                        kind,
                                        list.map((value, i) => (i === index ? path : value)),
                                        sequence!.cycle
                                    )
                                }
                            />
                        </PropertyRow>
                        <IconButton
                            variant="ghost"
                            size="icon-sm"
                            label={label('remove')}
                            onClick={() =>
                                setSequence(
                                    kind,
                                    list.filter((_, i) => i !== index),
                                    sequence!.cycle
                                )
                            }
                            icon={<Trash2 />}
                        />
                    </div>
                ))}
                {sequence ? (
                    <Tick name="repeat" value={sequence.cycle} onChange={cycle => setSequence(kind, list, cycle)} />
                ) : (
                    <p className="m-0 text-ui-sm text-fg-3">{label('native')}</p>
                )}
                {kind === 'rooms' && sequence ? (
                    <RoomSequenceAddressFields
                        project={project}
                        zoneId={zoneId}
                        templates={templates}
                        sequence={sequence}
                        onChange={next =>
                            zoneOption(row => {
                                row.rooms = next;
                            })
                        }
                    />
                ) : null}
            </section>
        );
    };
    const seedFields = (kind: 'zone' | 'marker' | 'light') => {
        const value = zo.seeds?.[kind];
        return (
            <NumberOption
                key={kind}
                name={'seed.' + kind}
                value={value?.mode === 'fixed' ? value.value : null}
                whole
                min={-2147483648}
                max={2147483647}
                onChange={value =>
                    zoneOption(row => {
                        row.seeds ??= {};
                        row.seeds[kind] = value === undefined ? undefined : {mode: 'fixed', type: 'int32', value};
                    })
                }
            />
        );
    };
    const list: FieldBrowserField[] = [];
    /** 一项设置；`cluster` 是它依附的那一项（同一组里的短 id）。 */
    const add = (
        target: Group,
        id: string,
        title: string,
        flagged: boolean,
        render: () => ReactNode,
        {wide, cluster}: {wide?: boolean; cluster?: string} = {}
    ) => {
        if (scope.includes(target))
            list.push({
                id: target + ':' + id,
                group: target,
                label: title,
                flagged,
                render,
                wide,
                cluster: cluster === undefined ? undefined : target + ':' + cluster
            });
    };
    const layoutOwner = (target: Group) =>
        zone
            ? add(target, 'layoutOwner', label('layoutOwner'), false, () => (
                  <PropertyRow label={label('layoutOwner')} help={label('layoutOwnerHelp')}>
                      <PropertyText>
                          {(() => {
                              const layout = project.native?.layouts.find(row => row.id === zone.layoutId);
                              return layout
                                  ? [
                                        dimensionChoices.find(row => row.value === generationDimensionKey(layout.dimensionId))?.label,
                                        label('layer.' + layout.layer)
                                    ]
                                        .filter(Boolean)
                                        .join(' · ')
                                  : label('layoutMissing');
                          })()}
                      </PropertyText>
                  </PropertyRow>
              ))
            : undefined;
    // 这几组各管一类对象：每组第一项先选「改哪个」，其余是这个对象的设置。
    const pickRoom = (target: Group, rows: {value: string; label: string}[]) =>
        add(target, 'room', label('room'), false, () => <Choice name="room" value={roomId} options={rows} onChange={setRoomId} />);
    const pickZone = (target: Group) =>
        add(target, 'zone', label('zone'), false, () => (
            <Choice
                name="zone"
                value={zoneId}
                options={project.zones.map(row => ({value: row.id, label: zoneTitle(project, row.id)}))}
                onChange={id => {
                    setZoneId(id);
                    setRoomId(project.rooms.find(row => row.zoneId === id)?.id ?? '');
                }}
            />
        ));
    const pickDimension = (target: Group) =>
        add(target, 'dimension', label('dimension'), false, () => (
            <Choice name="dimension" value={dimension} options={dimensionChoices} onChange={setDimension} />
        ));

    pickDimension('resources');
    add('resources', 'resourceSet', label('resourceSet'), di.resourceSet !== undefined, () => (
        <Choice
            name="resourceSet"
            value={di.resourceSet === undefined ? '' : String(di.resourceSet)}
            options={[
                nativeChoice(),
                ...(data?.ComplexResourceSet?.Blocks ?? []).map((row, index) => ({
                    value: String(row.persistentID),
                    label: t(key + 'environmentSet', {n: index + 1})
                }))
            ]}
            onChange={id =>
                dimensionOption(row => {
                    row.resourceSet = id ? Number(id) : undefined;
                })
            }
        />
    ));

    pickRoom('rooms', roomChoices);
    if (room) {
        add(
            'rooms',
            'fixedPosition',
            label('fixedPosition'),
            !!room.tile,
            () => (
                <Tick
                    name="fixedPosition"
                    value={!!room.tile}
                    onChange={fixed =>
                        store.change(next => {
                            const target = next.rooms.find(row => row.id === room.id)!;
                            if (fixed) {
                                target.tile = {x: 0, z: 0, rotation: 0};
                                return;
                            }
                            if (target.tile) {
                                const options = (next.generation ??= {}),
                                    value = ((options.rooms ??= {})[room.id] ??= {});
                                value.rotation ??= {mode: 'absolute', yaw: target.tile.rotation};
                                value.height ??= target.tile.altitude;
                                value.areaSeeds ??= target.tile.areaSeeds?.map(value => ({mode: 'fixed', type: 'uint32', value}));
                                next.generation = clean(options) as MapGenerationOptions;
                                delete target.tile;
                            }
                        })
                    }
                />
            ),
            {cluster: 'fixedPosition'}
        );
        if (room.tile) {
            // 位置写米：根在关卡里的东西、南北坐标；存储仍是格加偏移（`tileAt`）。
            const [rootX, , rootZ] = roomRoot(room.tile);
            const moveTo = (x: number, z: number) =>
                store.editRoom(room.id, row => {
                    row.tile = tileAt(x, z, row.tile!.rotation, row.tile!);
                });
            add(
                'rooms',
                'positionX',
                label('positionX'),
                true,
                () => (
                    <NumberOption
                        name="positionX"
                        value={rootX}
                        onChange={value => {
                            if (value !== undefined) moveTo(value, rootZ);
                        }}
                    />
                ),
                {cluster: 'fixedPosition'}
            );
            add(
                'rooms',
                'positionZ',
                label('positionZ'),
                true,
                () => (
                    <NumberOption
                        name="positionZ"
                        value={rootZ}
                        onChange={value => {
                            if (value !== undefined) moveTo(rootX, value);
                        }}
                    />
                ),
                {cluster: 'fixedPosition'}
            );
        }
        add(
            'rooms',
            'rotation',
            label('rotation'),
            ro.rotation !== undefined,
            () => (
                <Choice
                    name="rotation"
                    value={ro.rotation?.mode ?? 'native'}
                    options={['native', 'absolute', 'relative', 'random'].map(value => ({value, label: label('rotation.' + value)}))}
                    onChange={mode =>
                        roomOption(row => {
                            row.rotation =
                                mode === 'native'
                                    ? undefined
                                    : mode === 'relative'
                                      ? {
                                            mode,
                                            yaw: 0,
                                            sourceRoomId: room.connection?.fromRoomId ?? project.rooms.find(row => row.id !== room.id)?.id ?? room.id
                                        }
                                      : mode === 'random'
                                        ? {mode, candidates: [0, 90, 180, 270]}
                                        : {mode: 'absolute', yaw: room.tile ? room.tile.rotation : 0};
                        })
                    }
                />
            ),
            {cluster: 'rotation'}
        );
        if (ro.rotation?.mode === 'absolute' || ro.rotation?.mode === 'relative')
            add(
                'rooms',
                'angle',
                label('angle'),
                true,
                () => (
                    <NumberOption
                        name="angle"
                        value={(ro.rotation as {yaw: number}).yaw}
                        min={0}
                        max={359.999999}
                        onChange={value =>
                            roomOption(row => {
                                if (row.rotation?.mode === 'absolute' || row.rotation?.mode === 'relative') row.rotation.yaw = value ?? 0;
                            })
                        }
                    />
                ),
                {cluster: 'rotation'}
            );
        if (ro.rotation?.mode === 'relative')
            add(
                'rooms',
                'relativeRoom',
                label('relativeRoom'),
                true,
                () => (
                    <Choice
                        name="relativeRoom"
                        value={(ro.rotation as {sourceRoomId: string}).sourceRoomId}
                        options={roomChoices.filter(row => row.value !== room.id)}
                        onChange={value =>
                            roomOption(row => {
                                if (row.rotation?.mode === 'relative') row.rotation.sourceRoomId = value;
                            })
                        }
                    />
                ),
                {cluster: 'rotation'}
            );
        if (ro.rotation?.mode === 'random')
            add(
                'rooms',
                'candidates',
                label('rotation.random'),
                true,
                () => (
                    <div className="grid gap-1">
                        {(ro.rotation as {candidates: number[]}).candidates.map((turn, index) => (
                            <div key={index} className="flex items-center gap-1">
                                <NumberOption
                                    name="angle"
                                    value={turn}
                                    min={0}
                                    max={359.999999}
                                    onChange={value =>
                                        roomOption(row => {
                                            if (row.rotation?.mode === 'random') row.rotation.candidates[index] = value ?? 0;
                                        })
                                    }
                                />
                                <IconButton
                                    variant="ghost"
                                    size="icon-sm"
                                    label={label('remove')}
                                    onClick={() =>
                                        roomOption(row => {
                                            if (row.rotation?.mode === 'random' && row.rotation.candidates.length > 1) row.rotation.candidates.splice(index, 1);
                                        })
                                    }
                                    icon={<Trash2 />}
                                />
                            </div>
                        ))}
                        <IconButton
                            variant="ghost"
                            size="icon-sm"
                            label={label('addAngle')}
                            onClick={() =>
                                roomOption(row => {
                                    if (row.rotation?.mode === 'random') {
                                        const next = Math.max(...row.rotation.candidates) + 90;
                                        row.rotation.candidates.push(next >= 360 ? 0 : next);
                                    }
                                })
                            }
                            icon={<Plus />}
                        />
                    </div>
                ),
                {cluster: 'rotation'}
            );
        add('rooms', 'height', label('height'), ro.height !== undefined, () => (
            <NumberOption
                name="height"
                value={ro.height ?? room.tile?.altitude ?? null}
                onChange={value =>
                    roomOption(row => {
                        row.height = value;
                    })
                }
            />
        ));
    }

    pickZone('areas');
    layoutOwner('areas');
    if (zone) {
        add(
            'areas',
            'registered',
            label('registeredAreas'),
            false,
            () => (
                <p className="m-0 text-ui-sm text-fg-2" data-generation-area-count="">
                    {t(key + 'registeredAreas', {
                        count: project.rooms
                            .filter(room => room.zoneId === zoneId)
                            .reduce((sum, room) => sum + (templates.find(row => row.sourcePrefab === room.sourcePrefab)?.areas?.length ?? 0), 0),
                        extensions: zo.expansionCount ?? 0
                    })}
                </p>
            ),
            {wide: true}
        );
        add('areas', 'areaCount', label('areaCount'), zo.areaCount !== undefined, () => (
            <NumberOption
                name="areaCount"
                value={zo.areaCount ?? null}
                whole
                min={0}
                max={2147483647}
                onChange={value =>
                    zoneOption(row => {
                        row.areaCount = value;
                    })
                }
            />
        ));
        add('areas', 'expansionCount', label('expansionCount'), zo.expansionCount !== undefined, () => (
            <NumberOption
                name="expansionCount"
                value={zo.expansionCount ?? null}
                whole
                min={0}
                max={2147483647}
                onChange={value =>
                    zoneOption(row => {
                        row.expansionCount = value;
                    })
                }
            />
        ));
        for (const kind of ['zone', 'marker', 'light'] as const)
            add('areas', 'seed.' + kind, label('seed.' + kind), zo.seeds?.[kind] !== undefined, () => seedFields(kind));
        pickRoom(
            'areas',
            roomChoices.filter(row => project.rooms.find(room => room.id === row.value)?.zoneId === zoneId)
        );
        if (areas.length) {
            add(
                'areas',
                'areaOrder',
                label('areaOrder'),
                !!ro.areaOrder,
                () => (
                    <section className="grid min-w-0 gap-1" aria-label={label('areaOrder')}>
                        <div className="flex items-center justify-between gap-2">
                            <h3 className="m-0 text-ui font-medium text-fg-1">{label('areaOrder')}</h3>
                            {ro.areaOrder ? (
                                <IconButton
                                    size="icon-sm"
                                    variant="ghost"
                                    label={label('resetAreaOrder')}
                                    icon={<RotateCcw />}
                                    onClick={() =>
                                        roomOption(row => {
                                            delete row.areaOrder;
                                        })
                                    }
                                />
                            ) : null}
                        </div>
                        {areaOrder.map((id, index) => (
                            <PropertyRow key={index} label={t(key + 'sequenceStep', {n: index + 1})} data-generation-field="areaOrder">
                                <SelectField
                                    inline
                                    label={t(key + 'sequenceStep', {n: index + 1})}
                                    value={id}
                                    items={areaChoices}
                                    onValueChange={value =>
                                        roomOption(row => {
                                            const order = [...areaOrder],
                                                previous = order.indexOf(value);
                                            if (previous !== -1) order[previous] = order[index];
                                            order[index] = value;
                                            row.areaOrder = order;
                                        })
                                    }
                                />
                            </PropertyRow>
                        ))}
                    </section>
                ),
                {wide: true}
            );
            areas.forEach((area, index) => {
                const seed =
                    ro.areaSeeds?.[index] ??
                    (room?.tile?.areaSeeds?.[index] !== undefined ? {mode: 'fixed' as const, value: room.tile.areaSeeds[index]} : undefined);
                add('areas', 'areaSeed.' + index, areaChoices[index].label + ' ' + label('areaSeed'), seed?.mode === 'fixed', () => (
                    <div data-generation-area={index}>
                        <NumberOption
                            name="areaSeed"
                            title={areaChoices[index].label + ' · ' + label('areaSeed')}
                            value={seed?.mode === 'fixed' ? seed.value : null}
                            whole
                            min={0}
                            max={4294967295}
                            onChange={value =>
                                roomOption(row => {
                                    row.areaSeeds ??= areas.map((_, i) =>
                                        room?.tile?.areaSeeds?.[i] === undefined
                                            ? {mode: 'native'}
                                            : {mode: 'fixed', type: 'uint32', value: room.tile.areaSeeds[i]}
                                    );
                                    row.areaSeeds[index] = value === undefined ? {mode: 'native'} : {mode: 'fixed', type: 'uint32', value};
                                })
                            }
                        />
                    </div>
                ));
            });
        } else add('areas', 'noAreas', label('noAreas'), false, () => <p className="m-0 text-ui-sm text-fg-3">{label('noAreas')}</p>, {wide: true});
    }

    pickRoom('connections', roomChoices);
    if (room) {
        if (!room.connection)
            add('connections', 'noEntry', label('noEntry'), false, () => <p className="m-0 text-ui-sm text-fg-3">{label('noEntry')}</p>, {wide: true});
        else {
            add('connections', 'doorSource', label('doorSource'), co.door !== undefined, () => (
                <Choice
                    name="doorSource"
                    value={co.door ?? ''}
                    options={[
                        {value: '', label: label('doorSource.selected')},
                        {value: 'native', label: label('doorSource.native')}
                    ]}
                    onChange={value =>
                        connectionOption(row => {
                            row.door = value === 'native' ? 'native' : undefined;
                        })
                    }
                />
            ));
            add('connections', 'noDoorProbability', label('noDoorProbability'), co.noDoorProbability !== undefined, () => (
                <NumberOption
                    name="noDoorProbability"
                    value={co.noDoorProbability ?? null}
                    onChange={value =>
                        connectionOption(row => {
                            row.noDoorProbability = value;
                        })
                    }
                />
            ));
            add('connections', 'heightFamily', label('heightFamily'), co.heightFamily !== undefined, () => (
                <Choice
                    name="heightFamily"
                    value={co.heightFamily ?? ''}
                    options={[nativeChoice(), ...['same', 'single-drop', 'double-drop'].map(value => ({value, label: label('heightFamily.' + value)}))]}
                    onChange={value =>
                        connectionOption(row => {
                            row.heightFamily = value ? (value as MapGenerationConnectionOptions['heightFamily']) : undefined;
                        })
                    }
                />
            ));
            for (const side of ['forward', 'right', 'backward', 'left'] as const)
                add('connections', 'direction.' + side, label('direction.' + side), !!co.directions?.[side], () => (
                    <Choice
                        name={'direction.' + side}
                        value={co.directions?.[side] ?? ''}
                        options={[nativeChoice(), ...resourceOptions(data, templates, 'connection')]}
                        onChange={value =>
                            connectionOption(row => {
                                row.directions ??= {};
                                row.directions[side] = value || undefined;
                            })
                        }
                    />
                ));
        }
        roomExits(template).forEach((exit, index) => {
            const id = String(exit.id),
                choice = ro.unpaired?.[id],
                used = project.rooms.some(
                    row =>
                        row.connection &&
                        ((row.id === room.id && row.connection.doorwayId === id) ||
                            (row.connection.fromRoomId === room.id && row.connection.fromDoorwayId === id))
                );
            if (used) return;
            add('connections', 'exit.' + id, t(key + 'exitName', {n: index + 1}), !!choice, () => (
                <div data-generation-exit={index}>
                    <Choice
                        name="unpaired"
                        title={t(key + 'exitName', {n: index + 1})}
                        value={choice?.treatment ?? ''}
                        options={[nativeChoice(), ...['cap', 'divider', 'open'].map(value => ({value, label: label('exit.' + value)}))]}
                        onChange={value => {
                            if (value === 'open' || !value)
                                roomOption(row => {
                                    row.unpaired ??= {};
                                    if (value) row.unpaired[id] = {treatment: 'open'};
                                    else delete row.unpaired[id];
                                });
                            else {
                                // The choice takes effect at once with a default piece; the piece list below changes it.
                                const kind = value as 'cap' | 'divider',
                                    paths = resourceOptions(data, templates, kind).map(row => row.value),
                                    prefab = kind === 'cap' ? openestCap(paths) : paths[0];
                                if (prefab)
                                    roomOption(row => {
                                        row.unpaired ??= {};
                                        row.unpaired[id] = {treatment: kind, prefab};
                                    });
                            }
                        }}
                    />
                    {choice?.prefab ? (
                        <Choice
                            name="exitResource"
                            value={choice.prefab}
                            options={resourceOptions(data, templates, choice.treatment === 'divider' ? 'divider' : 'cap')}
                            onChange={prefab =>
                                roomOption(row => {
                                    row.unpaired![id].prefab = prefab;
                                })
                            }
                        />
                    ) : null}
                </div>
            ));
        });
    }

    pickZone('expansion');
    layoutOwner('expansion');
    if (zone) {
        add('expansion', 'rooms', label('option.zone.rooms'), !!zo.rooms, () => pieces('rooms'), {wide: true});
        add('expansion', 'connections', label('option.zone.connections'), !!zo.connections, () => pieces('connections'), {wide: true});
        add(
            'expansion',
            'heights',
            label('option.zone.heights'),
            !!zo.heights,
            () => (
                <section className="grid min-w-0 gap-2">
                    <h3 className="m-0 text-ui font-medium text-fg-1">{label('option.zone.heights')}</h3>
                    {(zo.heights?.values ?? []).map((value, index) => (
                        <div key={index} className="flex min-w-0 items-center gap-2">
                            <NumberOption
                                name="height"
                                value={value}
                                onChange={value =>
                                    zoneOption(row => {
                                        if (value !== undefined) row.heights!.values[index] = value;
                                    })
                                }
                            />
                            <IconButton
                                variant="ghost"
                                size="icon-sm"
                                label={label('remove')}
                                onClick={() =>
                                    zoneOption(row => {
                                        row.heights!.values.splice(index, 1);
                                        if (!row.heights!.values.length) delete row.heights;
                                    })
                                }
                                icon={<Trash2 />}
                            />
                        </div>
                    ))}
                    <IconButton
                        variant="ghost"
                        size="icon-sm"
                        label={label('addHeight')}
                        onClick={() =>
                            zoneOption(row => {
                                row.heights ??= {cycle: true, values: []};
                                row.heights.values.push(0);
                            })
                        }
                        icon={<Plus />}
                    />
                    {zo.heights ? (
                        <Tick
                            name="repeat"
                            value={zo.heights.cycle}
                            onChange={cycle =>
                                zoneOption(row => {
                                    row.heights!.cycle = cycle;
                                })
                            }
                        />
                    ) : null}
                </section>
            ),
            {wide: true}
        );
        add(
            'expansion',
            'sourceRoom',
            label('sourceRoom'),
            !!zo.source,
            () => (
                <Choice
                    name="sourceRoom"
                    value={zo.source?.roomId ?? ''}
                    options={[
                        nativeChoice(),
                        ...roomChoices.filter(row => {
                            const source = project.rooms.find(room => room.id === row.value),
                                template = templates.find(row => row.sourcePrefab === source?.sourcePrefab);
                            return source?.zoneId !== zoneId && !!template?.areas?.length && roomExits(template).length > 0;
                        })
                    ]}
                    onChange={id => {
                        if (!id) {
                            zoneOption(row => {
                                delete row.source;
                            });
                            return;
                        }
                        const source = project.rooms.find(row => row.id === id),
                            template = templates.find(row => row.sourcePrefab === source?.sourcePrefab),
                            exit = roomExits(template)[0],
                            area = template?.areas?.[0];
                        if (exit && area)
                            zoneOption(row => {
                                row.source = {roomId: id, areaId: String(area.path), exitId: String(exit.id)};
                            });
                    }}
                />
            ),
            {cluster: 'sourceRoom'}
        );
        if (zo.source) {
            const source = project.rooms.find(row => row.id === zo.source!.roomId),
                template = templates.find(row => row.sourcePrefab === source?.sourcePrefab);
            add(
                'expansion',
                'sourceArea',
                label('sourceArea'),
                true,
                () => (
                    <Choice
                        name="sourceArea"
                        value={zo.source!.areaId}
                        options={(template?.areas ?? []).map((area, index) => ({
                            value: String(area.path),
                            label: t(key + 'areaName', {letter: String.fromCharCode(65 + index)})
                        }))}
                        onChange={value =>
                            zoneOption(row => {
                                row.source!.areaId = value;
                            })
                        }
                    />
                ),
                {cluster: 'sourceRoom'}
            );
            add(
                'expansion',
                'sourceExit',
                label('sourceExit'),
                true,
                () => (
                    <Choice
                        name="sourceExit"
                        value={zo.source!.exitId}
                        options={roomExits(template).map((exit, index) => ({value: String(exit.id), label: t(key + 'exitName', {n: index + 1})}))}
                        onChange={value =>
                            zoneOption(row => {
                                row.source!.exitId = value;
                            })
                        }
                    />
                ),
                {cluster: 'sourceRoom'}
            );
        }
    }

    pickDimension('dimensions');
    add(
        'dimensions',
        'grid',
        label('option.dimension.floorSize'),
        !!di.grid,
        () => (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(230px,1fr))] gap-x-6">
                <FloorSizeOption
                    key={dimension}
                    value={di.grid}
                    config={config}
                    onChange={value =>
                        dimensionOption(row => {
                            row.grid = value;
                        })
                    }
                />
            </div>
        ),
        {wide: true}
    );
    add('dimensions', 'dimensionMode', label('dimensionMode'), di.mode !== undefined, () => (
        <Choice
            name="dimensionMode"
            value={di.mode ?? 'native'}
            options={['native', 'static'].map(value => ({value, label: label('mode.' + value)}))}
            onChange={value =>
                dimensionOption(row => {
                    row.mode = value === 'native' ? undefined : (value as 'static');
                })
            }
        />
    ));
    add('dimensions', 'dimensionEnabled', label('dimensionEnabled'), di.enabled !== undefined, () => (
        <Tick
            name="dimensionEnabled"
            value={
                di.enabled ??
                nativeObjects(project.native?.levelFields.DimensionDatas).find(
                    row => row.DimensionIndex === project.native?.dimensions.find(row => row.id === dimension)?.index
                )?.Enabled !== false
            }
            onChange={value =>
                dimensionOption(row => {
                    row.enabled = value;
                })
            }
        />
    ));
    add('dimensions', 'rootRoom', label('rootRoom'), di.rootRoomId !== undefined, () => (
        <Choice
            name="rootRoom"
            value={di.rootRoomId ?? ''}
            options={[nativeChoice(), ...roomChoices.filter(choice => roomDimension(choice.value) === dimension)]}
            onChange={value =>
                dimensionOption(row => {
                    row.rootRoomId = value || undefined;
                })
            }
        />
    ));
    if (dimension === 'main')
        add('dimensions', 'elevatorRoom', label('elevatorRoom'), false, () => (
            <PropertyRow label={label('elevatorRoom')}>
                <div className="flex min-w-0 items-center gap-1">
                    <PropertyText>{roomChoices.find(row => row.value === project.entryRoomId)?.label ?? label('native')}</PropertyText>
                    <IconButton size="icon-sm" variant="ghost" label={label('chooseEntry')} icon={<Settings2 />} onClick={replaceEntry} />
                </div>
            </PropertyRow>
        ));

    const scopeIssues = unavailable;
    const notes = [
        ...(!data ? [{text: label(error ? 'resourceReadFailed' : 'loading'), alert: !!error}] : []),
        ...[...new Set(scopeIssues.map(issue => issue.message))].map(text => ({text, alert: false}))
    ];
    const browser = pick ? null : (
        <FieldBrowser
            groups={scope.map(id => ({id, label: label('group.' + id)}))}
            fields={list}
            flaggedLabel={label('flagged')}
            initialGroup={back}
            summary={
                notes.length ? (
                    <div className="grid gap-1 text-warning">
                        {notes.map(note => (
                            <p key={note.text} className="m-0" role={note.alert ? 'alert' : 'status'}>
                                {note.text}
                            </p>
                        ))}
                    </div>
                ) : undefined
            }
        />
    );
    return (
        <div className="flex min-h-0 flex-1 flex-col" data-generation-dialog="" data-generation-fields="">
            {pick ? (
                <div className="grid min-w-0 content-start gap-4 overflow-y-auto p-5" data-generation-picker={pick.kind}>
                    <Button autoFocus variant="ghost" size="sm" className="justify-self-start" onClick={() => setPick(null)}>
                        {label('backToOptions')}
                    </Button>
                    <Choice
                        name="choosePiece"
                        value=""
                        options={[{value: '', label: label('choosePiece')}, ...resourceOptions(data, templates, pick.kind)]}
                        onChange={path => {
                            if (path) {
                                pick.choose(path);
                                setPick(null);
                            }
                        }}
                    />
                    {!data ? (
                        <p role={error ? 'alert' : 'status'} className="m-0 text-ui-sm text-fg-2">
                            {label(error ? 'resourceReadFailed' : 'loading')}
                        </p>
                    ) : null}
                </div>
            ) : (
                browser
            )}
        </div>
    );
}
function roomExits(template: unknown): Record<string, unknown>[] {
    const descriptor = template && typeof template === 'object' ? ('descriptor' in template ? template.descriptor : null) : null;
    if (!descriptor || typeof descriptor !== 'object' || !('connectors' in descriptor) || !Array.isArray(descriptor.connectors)) return [];
    return descriptor.connectors.filter(row => row && typeof row === 'object' && row.expanderType === 'plug');
}
function resourceOptions(data: NativeGameData | null, templates: MapState['doc']['nativeTemplates'], kind: 'room' | 'connection' | 'cap' | 'divider') {
    const rows = new Map<string, string>();
    for (const set of data?.ComplexResourceSet?.Blocks ?? [])
        for (const [pool, value] of Object.entries(set)) {
            const accepts =
                kind === 'room'
                    ? /^(GeomorphTiles|CustomGeomorphs|ElevatorShafts)/.test(pool)
                    : kind === 'cap'
                      ? /Cap/.test(pool)
                      : kind === 'divider'
                        ? /Divider/.test(pool)
                        : /Plug/.test(pool) && !/Cap|Divider/.test(pool);
            if (!accepts) continue;
            for (const row of nativeObjects(value))
                if (typeof row.Prefab === 'string' && !rows.has(row.Prefab)) {
                    const template = templates.find(template => template.sourcePrefab?.toLowerCase() === String(row.Prefab).toLowerCase());
                    rows.set(
                        row.Prefab,
                        [
                            template
                                ? templateTitle(template)
                                : ((kind === 'cap' ? plugCapName(row.Prefab) : undefined) ?? t(key + 'pieceName', {n: rows.size + 1})),
                            plugOpening(row.Prefab)
                        ]
                            .filter(Boolean)
                            .join(' · ')
                    );
                }
        }
    return [...rows].map(([value, label]) => ({value, label}));
}
