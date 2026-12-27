import {mapGroupProps, mapControl, mapControlText} from '../../../forge/map/map-fields.ts';
import {MapField} from './map-fields.tsx';
/** 系统对象（传送箱、关卡哨戒炮、物品生成修正、全局波次、电梯货物）的编辑界面，以及红圈样式的入口：
 *  左侧“放置”列出当前区域里的系统对象并新增，整关一份的几种在「整关」里，右侧 Inspector 编辑选中的那一个。
 *  模型、字段表与导出都在 `forge/map/map-system-objects.ts`；这里只把字段画出来，写入一律经过 `setSystemValue`。
 *
 *  红圈样式不是系统对象：它新建一个预设触发区（只盯玩家的球、红色圆面与体积），之后在触发区的
 *  Inspector 里改、在“当……时”里挂行为。维度的跃迁搬运规则（`DimensionWarpRules`）也不是系统对象，由维度的「进出这个维度」画出。 */
import {useEffect, useId, useState, type ReactNode} from 'react';
import {Box, ChevronDown, ChevronRight, Crosshair, PackagePlus, Plus, Radar, RotateCcw, Trash2, Truck, Waves} from 'lucide-react';
import {t} from '../../../shared/i18n/i18n.ts';
import {Button, IconButton} from '../../../shared/ui/button.tsx';
import {PanelSection, PanelWarning, SummaryRow} from '../../../shared/ui/panel-section.tsx';
import {PropertyGroup, PropertyRow} from '../../../shared/ui/property-row.tsx';
import {ListRow} from '../../../shared/ui/list-row.tsx';
import {LoadingCard} from '../../../shared/ui/loading-state.tsx';
import {Input} from '../../../shared/ui/input.tsx';
import {MapSelectField as SelectField} from './map-select-field.tsx';
import {ToggleGroup, ToggleGroupItem} from '../../../shared/ui/toggle-group.tsx';
import {Switch} from '../../../shared/ui/switch.tsx';
import {FieldHelp} from '../../../shared/ui/field-help.tsx';
import {zoneTitle} from '../../../forge/map/map-zone-alias.ts';
import {createRedCircleStyleZone, makeTriggerZoneId} from '../../../forge/map/map-trigger-zone.ts';
import {fixedItemName, type FixedItemCatalogEntry} from '../../../forge/map/map-fixed-placement.ts';
import {
    dimensionWarpRules,
    dimensionWarpSettings,
    dimensionWarpVanilla,
    setDimensionWarpRule,
    elevatorCargoMode,
    enemyTypeSlots,
    levelSystemObject,
    mapSystemObjectScope,
    mapZoneToolSystemObjectKinds,
    createSystemObject,
    setElevatorCargoMode,
    setSystemObjectMode,
    setSystemValue,
    systemFieldSpec,
    systemObjectExportProblems,
    systemObjectFields,
    systemObjectProblemText,
    systemObjectProblems,
    systemObjectsOfZone,
    systemObjectZoneId,
    systemValue,
    type DimensionWarpRule,
    type ElevatorCargoMode,
    type ItemSpawnMode,
    type MapSystemObject,
    type MapSystemObjectKind,
    type SystemFieldSpec,
    type SystemValue
} from '../../../forge/map/map-system-objects.ts';
import type {MapState, MapSelection} from '../state/map-state.ts';
import {roomTitle} from '../../../forge/map/map-room-title.ts';
import {ChoiceField, NumberInput} from './map-fields.tsx';
import {MapFieldHeading} from '../map-info.tsx';
import type {InspectorSettingsPageId} from '../state/map-selection.ts';
import {MapZoneAddRow, MapZoneDropArea, MapZoneToolRow} from '../map-zone-tool.tsx';
import {loadRundownEquipmentCatalog, loadWorkshopEquipment} from '../../../shared/storage/rundown-equipment.ts';
import {equipmentReferenceKey, type WorkshopEquipmentItem} from '../../../forge/rundown-equipment-reference.ts';
import type {WorkshopCatalog} from '../../../forge/equipment/workshop-data.ts';
import {isSentryTool, lockSentryTool, vanillaSentryGear} from '../../../forge/map/map-sentry-equipment.ts';
import {authoringAddressSource, mapObjectChoices} from '../../../forge/map/map-object-choices.ts';
import {formatMapObjectAddress, parseMapObjectAddress, formatMapObjectReference} from '../../../forge/map-object-address.ts';
import {ensureLevelObject} from '../../../forge/map/map-level-objects.ts';
import {addGraphNode, connectGraphNodes, createGraphDocument, pinGraphBindings, setGraphNodeInput} from '../../../forge/graph-document.ts';
import {MapObjectBehaviors} from './map-behavior-mounts.tsx';
import {openAdd} from '../place/map-add-context.ts';
import {defineDataResource} from '../../../forge/lib/data-resource.ts';
import {selectedNativeShuttlebox, hasNativeShuttleboxOverride} from '../map-native-shuttlebox.ts';
import {useNativePanel, useMapSpawnData} from '../state/map-panel-data.ts';
import {MapPlacementList} from '../place/map-placement-list.tsx';
import {nativeObjects} from '../../../forge/map/map-native-values.ts';
import {blockFor} from '../../../forge/map/map-native-lookup.ts';
import {editNativeBlock} from '../../../forge/map/map-native-document.ts';
import {nativeDefaultFor} from '../../../forge/map/native-schema.ts';
import {globalWaveCapWarnings} from '../../../forge/map/map-global-wave-cap.ts';
import {notify, dismiss} from '../../../shared/ui/toast.tsx';
import {errorMessage} from '../../../forge/json.ts';
import type {JsonValue} from '../../../forge/contracts.ts';

const tx = (key: string, params?: Record<string, unknown>) => t('mapShell.systemObjects.' + key, params as never);
const HELP = 'text-ui-sm text-fg-3';
const kindIcons: Record<MapSystemObjectKind, ReactNode> = {
    shuttlebox: <Box />,
    sentry: <Crosshair />,
    'item-spawn': <PackagePlus />,
    'global-wave': <Waves />,
    'elevator-cargo': <Truck />
};
const fieldLabel = (kind: MapSystemObjectKind, key: string): string => mapControlText(`system.${kind}.${key}`);

const selectionOf = (object: MapSystemObject): MapSelection => ({id: object.id, type: 'system-object', roomId: object.roomId, zoneId: object.zoneId});
const choose = (store: MapState, object: MapSystemObject): void => {
    void store.setSelection(selectionOf(object)).then(changed => {
        if (changed) store.inspect();
    });
};
const remove = (store: MapState, object: MapSystemObject): void => {
    void store.setSelection(selectionOf(object), {revealInspector: false}).then(changed => {
        if (changed) store.deleteSelection();
    });
};

/** 放置 · 系统对象：当前区域里摆在房间里的对象与区域规则，末尾是新增。 */
export function MapSystemObjectsPanel({store, zoneId}: {store: MapState; zoneId: string}) {
    const project = store.doc.project!,
        zone = project.zones.find(row => row.id === zoneId);
    if (!zone) return null;
    const rows = systemObjectsOfZone(project, zone.id).filter(row => row.kind !== 'item-spawn'),
        hasRoom = project.rooms.some(room => room.zoneId === zone.id);
    const add = (kind: MapSystemObjectKind) =>
        void store.setSelection({type: 'zone', id: zone.id}).then(ok => {
            if (ok) store.addSystemObject(kind);
        });
    const zoneRooms = new Set(project.rooms.filter(room => room.zoneId === zone.id).map(room => room.id));
    // 红圈样式复用触发区身份和 Inspector。
    const sensors = (project.triggerZones ?? []).filter(row => row.appearance?.style === 'sensor' && zoneRooms.has(row.roomId));
    const sensorSelection = (row: {id: string; roomId: string}): MapSelection => ({id: row.id, type: 'trigger-zone', roomId: row.roomId});
    return (
        <MapZoneDropArea store={store} zone={zone} marker="systems">
            <div className="grid px-1">
                {rows.map(object => (
                    <MapZoneToolRow
                        key={object.id}
                        icon={kindIcons[object.kind]}
                        title={object.name}
                        attrs={{'data-system-object': object.kind}}
                        secondary={object.roomId ? project.rooms.find(room => room.id === object.roomId)?.name : tx('kinds.' + object.kind)}
                        selected={store.sel.selection?.type === 'system-object' && store.sel.selection.id === object.id}
                        onClick={() => choose(store, object)}
                        actions={
                            <IconButton
                                variant="destructive-ghost"
                                label={t('map.delete') + ' ' + object.name}
                                icon={<Trash2 />}
                                size="icon-sm"
                                onClick={() => remove(store, object)}
                            />
                        }
                    />
                ))}
                {sensors.map(row => (
                    <MapZoneToolRow
                        key={row.id}
                        icon={<Radar />}
                        title={row.name}
                        attrs={{'data-red-circle-style': row.id}}
                        secondary={project.rooms.find(room => room.id === row.roomId)?.name}
                        selected={store.sel.selection?.type === 'trigger-zone' && store.sel.selection.id === row.id}
                        onClick={() =>
                            void store.setSelection(sensorSelection(row)).then(changed => {
                                if (changed) store.inspect();
                            })
                        }
                        actions={
                            <IconButton
                                variant="destructive-ghost"
                                label={t('map.delete') + ' ' + row.name}
                                icon={<Trash2 />}
                                size="icon-sm"
                                onClick={() =>
                                    void store.setSelection(sensorSelection(row), {revealInspector: false}).then(changed => {
                                        if (changed) store.deleteSelection();
                                    })
                                }
                            />
                        }
                    />
                ))}
                <ZoneContainerBehaviors key={'container:' + zone.id} store={store} zoneId={zone.id} />
                <RuntimeObjectPicker key={'uplink:' + zone.id} store={store} zoneId={zone.id} category="uplink" />
                {/* 系统对象的新增转到左侧同一个放置入口：哨戒炮选点，传送箱只选区域随机生成。 */}
                {mapZoneToolSystemObjectKinds
                    .filter(kind => kind !== 'item-spawn')
                    .map(kind => (
                        <MapZoneAddRow
                            key={kind}
                            label={tx('add.' + kind)}
                            disabled={mapSystemObjectScope[kind] === 'room' && !hasRoom}
                            onClick={() =>
                                kind === 'sentry' || kind === 'shuttlebox'
                                    ? void store.setSelection({type: 'zone', id: zone.id}, {revealInspector: false}).then(ok => {
                                          if (ok) openAdd(store, {category: kind === 'sentry' ? 'sentries' : 'shuttleboxes', zoneId: zone.id});
                                      })
                                    : add(kind)
                            }
                        />
                    ))}
                <MapZoneAddRow label={tx('add.red-circle-style')} disabled={!hasRoom} onClick={() => addRedCircleStyle(store, zone.id)} />
            </div>
        </MapZoneDropArea>
    );
}

/** 上行终端按游戏记录登记，写回既有具名对象表。柜子只选区域。 */
function RuntimeObjectPicker({store, zoneId, category}: {store: MapState; zoneId: string; category: 'uplink'}) {
    const id = useId(),
        [open, setOpen] = useState(false),
        [adding, setAdding] = useState(false);
    const [selected, setSelected] = useState(''),
        [serial, setSerial] = useState(''),
        [name, setName] = useState(''),
        [error, setError] = useState('');
    const project = store.doc.project!,
        title = t('mapLevelObjects.category.' + category);
    const choices = mapObjectChoices(project).filter(row => row.category === category && row.zoneId === zoneId);
    const chosen = choices.find(row => row.address === selected);
    const object = chosen && project.levelObjects.find(row => row.category === category && row.id === chosen.objectId);
    return (
        <section className="min-w-0" data-runtime-object-picker={category}>
            <ListRow icon={<Box />} title={title} trailing={open ? <ChevronDown /> : <ChevronRight />} aria-expanded={open} onClick={() => setOpen(!open)} />
            {open ? (
                <div className="grid min-w-0 gap-2 px-3 py-2">
                    <RuntimeRecordDetails advanced={false}>
                        <SelectField
                            searchable
                            label={mapControlText('system.choose', {kind: title})}
                            value={chosen ? selected : ''}
                            items={[
                                {value: '', label: t('mapInspector.runtimeObjectChoose', {kind: title})},
                                ...choices.map(row => ({
                                    value: row.address,
                                    label: t('mapInspector.runtimeObjectOption', {name: row.name, number: row.serial})
                                }))
                            ]}
                            onValueChange={setSelected}
                        />
                        {object ? <MapObjectBehaviors store={store} spec={object} triggerList /> : null}
                        <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="justify-self-start"
                            onClick={() => setAdding(!adding)}
                            aria-expanded={adding}
                        >
                            {t('mapInspector.runtimeObjectRegister', {kind: title})}
                        </Button>
                        {adding ? (
                            <form
                                className="grid min-w-0 gap-2"
                                data-runtime-object-register={category}
                                onSubmit={event => {
                                    event.preventDefault();
                                    const {bindings} = authoringAddressSource(project),
                                        zone = bindings.zones[zoneId],
                                        layout = zone && bindings.layouts[zone.layoutId];
                                    const address =
                                        layout && zone
                                            ? formatMapObjectAddress({
                                                  category,
                                                  dimension: layout.dimension,
                                                  layer: layout.layer,
                                                  zone: zone.index,
                                                  serial: Number(serial)
                                              })
                                            : '';
                                    if (!/^(0|[1-9]\d*)$/.test(serial) || !parseMapObjectAddress(address)) {
                                        setError(t('mapInspector.runtimeObjectNumberInvalid'));
                                        return;
                                    }
                                    let selected = '';
                                    if (
                                        store.change(next => {
                                            const object = ensureLevelObject(next, {
                                                category,
                                                target: 'object:' + crypto.randomUUID(),
                                                name: name.trim() || title + ' ' + serial,
                                                locator: {zoneId, serial: Number(serial)}
                                            });
                                            selected = formatMapObjectReference({
                                                levelId: next.id,
                                                category,
                                                objectId: object.id,
                                                name: zoneTitle(next, zoneId) + ' · ' + object.name
                                            });
                                        })
                                    ) {
                                        setSelected(selected);
                                        setAdding(false);
                                        setSerial('');
                                        setName('');
                                        setError('');
                                    }
                                }}
                            >
                                <label htmlFor={id + '-number'} className="text-ui-sm">
                                    {mapControlText('system.registerNumber')}
                                </label>
                                <Input
                                    id={id + '-number'}
                                    inputMode="numeric"
                                    required
                                    value={serial}
                                    aria-describedby={error ? id + '-error' : undefined}
                                    aria-invalid={!!error}
                                    onChange={event => {
                                        setSerial(event.target.value);
                                        setError('');
                                    }}
                                />
                                <label htmlFor={id + '-name'} className="text-ui-sm">
                                    {mapControlText('system.registerName')}
                                </label>
                                <Input
                                    id={id + '-name'}
                                    value={name}
                                    maxLength={mapControl('system.registerName').maxLength ?? undefined}
                                    onChange={event => setName(event.target.value)}
                                />
                                {error ? (
                                    <p id={id + '-error'} role="alert" className="text-ui-sm text-warn">
                                        {error}
                                    </p>
                                ) : null}
                                <Button type="submit" size="sm" variant="secondary" className="justify-self-start">
                                    {t('mapInspector.runtimeObjectUse')}
                                </Button>
                            </form>
                        ) : null}
                    </RuntimeRecordDetails>
                </div>
            ) : null}
        </section>
    );
}

/** Random native cabinets have no author address. A normal level behavior captures any cabinet in this zone. */
function ZoneContainerBehaviors({store, zoneId}: {store: MapState; zoneId: string}) {
    const [open, setOpen] = useState(false),
        project = store.doc.project!;
    return (
        <section data-zone-container-behaviors={zoneId}>
            <ListRow
                icon={<Box />}
                title={t('mapInspector.zoneContainers')}
                trailing={open ? <ChevronDown /> : <ChevronRight />}
                aria-expanded={open}
                onClick={() => setOpen(!open)}
            />
            {open ? (
                <div className="grid gap-2 px-3 py-2">
                    <ContainerGenerationFields store={store} zoneId={zoneId} />
                    <p className={HELP}>{t('mapInspector.zoneContainersHelp')}</p>
                    <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        data-zone-container-open-behavior=""
                        onClick={() => {
                            let document = addGraphNode(
                                createGraphDocument(crypto.randomUUID(), 'map'),
                                'forge.trigger.interaction.container_state',
                                '',
                                'Container',
                                {x: 80, y: 80}
                            );
                            document.graph.nodes.find(row => row.id === 'Container')!.parameters = {
                                resource: formatMapObjectReference({levelId: project.id, category: 'zone', objectId: zoneId, name: zoneTitle(project, zoneId)})
                            };
                            document = addGraphNode(document, 'forge.condition.predicate.compare', '', 'Opened', {x: 400, y: 220});
                            document.graph.nodes.find(row => row.id === 'Opened')!.parameters = {value_type: 'enum', enum_set: 'container_state'};
                            document = setGraphNodeInput(document, 'Opened', 'operator', 'eq');
                            document = setGraphNodeInput(document, 'Opened', 'right', 'open');
                            document = connectGraphNodes(document, {from: {node: 'Container', port: 'state'}, to: {node: 'Opened', port: 'left'}});
                            document = addGraphNode(document, 'forge.control.flow.branch', '', 'OnOpen', {x: 700, y: 80});
                            document = connectGraphNodes(document, {from: {node: 'Container', port: 'next'}, to: {node: 'OnOpen', port: 'in'}});
                            document = connectGraphNodes(document, {from: {node: 'Opened', port: 'value'}, to: {node: 'OnOpen', port: 'condition'}});
                            void store.openObjectBehavior({category: 'level', target: 'level', name: project.name}, {template: pinGraphBindings(document)});
                        }}
                    >
                        {t('mapInspector.containerOpened')}
                    </Button>
                </div>
            ) : null}
        </section>
    );
}

/** A new level can request native container clusters before any game object has an ID. */
function ContainerGenerationFields({store, zoneId}: {store: MapState; zoneId: string}) {
    const {view, data, mutate, error} = useNativePanel(store);
    if (error) return <p role="alert">{error}</p>;
    if (!view || !data) return <LoadingCard label={t('mapInspector.moreSettings.loading')} className="min-h-0 py-2" />;
    const binding = view.bindings.zones[zoneId],
        layoutId = binding && view.bindings.layouts[binding.layoutId]?.id;
    const zone = layoutId === undefined ? undefined : nativeObjects(blockFor(view, data, 'LevelLayout', layoutId)?.Zones).find(row => row.authorId === zoneId);
    if (!zone || layoutId === undefined) return <p role="alert">{t('map.changedProject')}</p>;
    const write = (field: string, value: boolean | number) =>
        mutate(draft =>
            editNativeBlock(draft, data, 'LevelLayout', layoutId, root => {
                const current = nativeObjects(root.Zones).find(row => row.authorId === zoneId);
                if (!current) throw Error(t('map.changedProject'));
                current[field] = value;
            })
        );
    const enabled = zone.AllowResourceContainerAllocation ?? nativeDefaultFor('ExpeditionZoneData', ['AllowResourceContainerAllocation']);
    const clusters = zone.ResourceContainerClustersInZone ?? nativeDefaultFor('ExpeditionZoneData', ['ResourceContainerClustersInZone']);
    if (typeof enabled !== 'boolean' || typeof clusters !== 'number') return <p role="alert">{t('map.changedProject')}</p>;
    return (
        <div className="grid gap-1" data-container-generation="">
            <p className={HELP}>{t('mapInspector.containerGenerationHelp')}</p>
            <MapField
                control="native.map.LevelLayout.Zones.AllowResourceContainerAllocation"
                value={enabled}
                onCommit={value => write('AllowResourceContainerAllocation', value)}
            />
            <MapField
                control="native.map.LevelLayout.Zones.ResourceContainerClustersInZone"
                value={clusters}
                onCommit={value => write('ResourceContainerClustersInZone', value)}
            />
        </div>
    );
}
function RuntimeRecordDetails({advanced, children}: {advanced: boolean; children: ReactNode}) {
    return advanced ? (
        <details className="grid min-w-0 gap-2" data-container-runtime-details="">
            <summary className="cursor-pointer text-ui-sm text-fg-3">{t('mapInspector.runtimeObjectAdvanced')}</summary>
            {children}
        </details>
    ) : (
        children
    );
}

/** 添加红圈样式：在这个区域的当前房间（不在这个区域就取区域的第一个房间）新建一个预设触发区，选中它并进入 3D 定位。
 *  原版没有能直接拿来当“警报”的卡（刷波要作者先选一道波次），所以不自动挂行为：作者在“当……时”里挂上自己的反应。 */
function addRedCircleStyle(store: MapState, zoneId: string): void {
    void store.setSelection({type: 'zone', id: zoneId}).then(ok => {
        const project = store.doc.project;
        if (!ok || !project) return;
        const current = store.currentRoom(),
            room = current?.zoneId === zoneId ? current : project.rooms.find(row => row.zoneId === zoneId);
        if (!room) return;
        const count = (project.triggerZones ?? []).filter(row => row.appearance?.style === 'sensor').length;
        const sensor = createRedCircleStyleZone(makeTriggerZoneId(), t('mapTriggerZone.redCircleStyle') + ' ' + (count + 1), room.id);
        if (
            store.change(
                next => {
                    (next.triggerZones ??= []).push(sensor);
                },
                {select: {id: sensor.id, type: 'trigger-zone', roomId: room.id}}
            )
        )
            store.beginPointPlacement({created: true});
    });
}

/** 「整关 › 刷怪节奏」直接编辑本关唯一的全局波次或电梯货物。 */
export function LevelSystemObjectEditor({store, kind}: {store: MapState; kind: 'global-wave' | 'elevator-cargo'}) {
    const project = store.doc.project,
        object = project && levelSystemObject(project, kind);
    if (!project) return null;
    // 还没有时一行摘要：值是「按游戏原样」，点一下建出来；建好后字段就地展开。
    // 删除先选中它再删（以前这里直接删「当前选中」，选中别的东西时会删错）。
    // 标题与说明在弹窗标题上（`levelSystemObjectHelp`），正文不再重复一层组标题。
    return (
        <div className="grid min-w-0 gap-2" data-level-system-editor={kind}>
            {/* 就地建出来，不选中：选中会在右侧再打开同一组字段（同一份设置出现两处）。 */}
            {!object ? (
                <SummaryRow
                    label={tx('add.' + kind)}
                    value={tx('vanilla')}
                    onClick={() =>
                        store.change(next => {
                            (next.systemObjects ??= []).push(createSystemObject(kind, tx('kinds.' + kind), {}));
                        })
                    }
                />
            ) : (
                <>
                    {kind === 'global-wave' ? <GlobalWaveCapNotice store={store} /> : null}
                    <Summary object={object} />
                    <SystemObjectPage store={store} object={object} page={kind === 'global-wave' ? 'basic' : 'settings'} />
                    {kind === 'global-wave' ? (
                        <>
                            <MapFieldHeading {...mapGroupProps('mapShell.settingsTabs.weights')} />
                            <SystemObjectPage store={store} object={object} page="weights" />
                        </>
                    ) : null}
                    <Button variant="destructive-ghost" size="sm" className="justify-self-start" onClick={() => remove(store, object)}>
                        <Trash2 aria-hidden="true" />
                        {t('map.delete') + ' ' + tx('kinds.' + kind)}
                    </Button>
                </>
            )}
        </div>
    );
}
/** 整关系统对象弹窗标题旁的说明。 */
export const levelSystemObjectHelp = (kind: 'global-wave' | 'elevator-cargo') => tx('notes.' + kind);
function GlobalWaveCapNotice({store}: {store: MapState}) {
    const {data} = useMapSpawnData(store),
        project = store.doc.project;
    const warning = project
        ? globalWaveCapWarnings(project, undefined, data ?? undefined)
              .map(row => row.text)
              .join('\n')
        : '';
    useEffect(() => {
        if (warning) notify(warning, {type: 'warning', id: 'map-global-wave-cap'});
        return () => {
            dismiss('map-global-wave-cap');
        };
    }, [warning]);
    return null;
}

/** 一个维度的两项跃迁搬运规则（原版 `DimensionData` 字段），画在左栏这个维度的「进出这个维度」里：作者编辑哪个维度就改哪个。
 *  左栏很窄，所以开关在前、名字在后可以折行；开关就是导出进游戏的值，与原版默认不同时名字下写原版值并给一个恢复按钮。 */
export function DimensionWarpRules({store, dimensionId}: {store: MapState; dimensionId: string}) {
    const project = store.doc.project,
        row = project && dimensionWarpSettings(project).find(entry => entry.dimensionId === dimensionId);
    if (!row) return null;
    const set = (rule: DimensionWarpRule, value: boolean) => {
        store.change(next => setDimensionWarpRule(next, dimensionId, rule, value));
    };
    return (
        <div className="grid min-w-0 gap-1" data-dimension-warp-rules={dimensionId}>
            <MapFieldHeading title={tx('warpTitle')} help={tx('warpHelp')} />
            {row.editable ? (
                dimensionWarpRules.map(rule => <WarpRuleRow key={rule} rule={rule} value={row.values[rule]} set={value => set(rule, value)} />)
            ) : (
                <p className={HELP}>{tx('warpDimensionMissing')}</p>
            )}
        </div>
    );
}
function WarpRuleRow({rule, value, set}: {rule: DimensionWarpRule; value: boolean; set: (value: boolean) => void}) {
    const id = useId(),
        vanilla = dimensionWarpVanilla[rule],
        changed = value !== vanilla;
    return (
        <div className="flex min-h-row min-w-0 items-center gap-2" data-dimension-warp-rule={rule} data-changed={changed || undefined}>
            <Switch aria-labelledby={id} checked={value} onCheckedChange={next => set(next === true)} />
            <span className="grid min-w-0 flex-1">
                <span id={id} className="text-ui text-fg-1">
                    {tx('warpRules.' + rule)}
                </span>
                {changed ? (
                    <span className="text-ui-sm tabular-nums text-fg-4">{t('editorShell.kit.original', {value: tx(vanilla ? 'warpOn' : 'warpOff')})}</span>
                ) : null}
            </span>
            {changed ? <IconButton size="icon-xs" label={t('common.action.restore')} icon={<RotateCcw />} onClick={() => set(vanilla)} /> : null}
            <FieldHelp text={tx('warpRuleHelp.' + rule)} />
        </div>
    );
}

/** Inspector 头部：对象名，上下文是种类与它所在的房间 / 区域。 */
export function systemObjectHeading(store: MapState): {kind: string; title: string; context: string} | null {
    const project = store.doc.project,
        object = project?.systemObjects?.find(row => row.id === store.sel.selection?.id);
    if (!project || !object) return null;
    const zoneId = systemObjectZoneId(project, object),
        room = project.rooms.find(row => row.id === object.roomId);
    return {
        kind: 'system-object',
        title: object.name,
        context: [tx('kinds.' + object.kind), room?.name, zoneId && project.zones.some(row => row.id === zoneId) ? zoneTitle(project, zoneId) : '']
            .filter(Boolean)
            .join(' · ')
    };
}

/** 房间与区域对象在 Inspector 里只有一张“设置”；整关对象（全局波次、电梯货物）的字段在左栏。 */
const pagesOf: Record<MapSystemObjectKind, readonly InspectorSettingsPageId[]> = {
    shuttlebox: ['settings'],
    sentry: ['settings'],
    'item-spawn': ['settings'],
    'global-wave': ['settings'],
    'elevator-cargo': ['settings']
};
export function systemObjectSettingsPages(store: MapState): {id: InspectorSettingsPageId; content: ReactNode}[] {
    const object = store.doc.project?.systemObjects?.find(row => row.id === store.sel.selection?.id);
    if (!object) return [];
    // 整关一份的对象只在左栏「整关」里编辑（全局波次、电梯货物各是一行）：这里给一个跳过去的入口，不再画第二份字段。
    if (mapSystemObjectScope[object.kind] === 'level') {
        const row = object.kind === 'global-wave' ? 'global-wave' : 'cargo';
        return [
            {
                id: 'settings',
                content: (
                    <div id="selection-form" className="grid min-w-0 gap-1" data-system-object-form={object.kind}>
                        <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            className="justify-self-start"
                            data-system-object-home={row}
                            onClick={() => void store.openLevelRow(row)}
                        >
                            {tx(row === 'global-wave' ? 'levelHomeOpen.global-wave' : 'levelHomeOpen.elevator-cargo')}
                        </Button>
                    </div>
                )
            }
        ];
    }
    return pagesOf[object.kind].map((page, index) => ({
        id: page,
        content: (
            <div id={index ? 'selection-form-' + page : 'selection-form'} className="grid min-w-0 gap-0.5" data-system-object-form={object.kind}>
                {page === pagesOf[object.kind][0] ? <Summary object={object} /> : null}
                <SystemObjectPage store={store} object={object} page={page} />
            </div>
        )
    }));
}

/** 标题下常驻的验证摘要：结构错误与导出前必须补上的项，一条一行。这种对象是什么在名字那一行的 ⓘ 里。 */
function Summary({object}: {object: MapSystemObject}) {
    const problems = [...systemObjectProblems(object), ...systemObjectExportProblems(object)];
    return (
        <>
            {problems.map((problem, index) => (
                <PanelWarning key={problem.code + index} data-system-object-problem={problem.code}>
                    {systemObjectProblemText(problem)}
                </PanelWarning>
            ))}
        </>
    );
}

type Edit = (update: (object: MapSystemObject) => void) => boolean;
/** 补给行的高级设置复用原来的物品生成读取器；对象 id 和运行日志回指不变。 */
export function SupplyAdvanced({store, zoneId, itemId}: {store: MapState; zoneId: string; itemId?: number}) {
    const packType = ({101: 'AmmoWeapon', 102: 'Health', 127: 'AmmoTool', 132: 'Disinfection'} as Record<number, string>)[itemId ?? 0];
    const rows = systemObjectsOfZone(store.doc.project!, zoneId).filter(
        row =>
            row.kind === 'item-spawn' &&
            (itemId === undefined ||
                (row.mode === 'force' ? systemValue(row, 'forceItem') === itemId : !!packType && systemValue(row, 'packType') === packType))
    );
    const add = (mode: ItemSpawnMode) =>
        store.change(next => {
            const object = createSystemObject('item-spawn', t('mapInspector.environmentFields.' + (mode === 'resource' ? 'preferEmpty' : 'forceSpawn')), {
                zoneId
            });
            setSystemObjectMode(object, mode);
            if (mode === 'resource') setSystemValue(object, 'packType', packType);
            else setSystemValue(object, 'forceItem', itemId!);
            (next.systemObjects ??= []).push(object);
        });
    if (itemId === undefined && !rows.length) return null;
    // 高级组：在物品的设置页默认收起（面板里唯一可以收起的一类组）。每条修正一个小标题、它的数值和删除；末尾是还没加的那一两种。
    // 区域内容列表里（`itemId` 不给）它本身已在一个展开的分区里，不再折叠一层，只列出修正、点一行去改。
    return (
        <PanelSection
            collapsible={itemId !== undefined}
            title={t('mapInspector.environmentFields.advanced')}
            count={rows.length || undefined}
            data-supply-advanced=""
        >
            {rows.map(object =>
                itemId === undefined ? (
                    <div key={object.id} className="grid min-w-0" data-supply-modifier={object.id}>
                        <ListRow title={object.name} trailing={<ChevronRight />} onClick={() => choose(store, object)} />
                    </div>
                ) : (
                    <PropertyGroup
                        key={object.id}
                        data-supply-modifier={object.id}
                        title={t('mapInspector.environmentFields.' + (object.mode === 'force' ? 'forceSpawn' : 'preferEmpty'))}
                        actions={
                            <IconButton
                                variant="destructive-ghost"
                                size="icon-xs"
                                label={t('map.delete')}
                                icon={<Trash2 />}
                                onClick={() =>
                                    store.change(next => {
                                        next.systemObjects = next.systemObjects?.filter(row => row.id !== object.id);
                                    })
                                }
                            />
                        }
                    >
                        {(object.mode === 'force' ? ['forceCount'] : ['amount', 'copies']).map(key => (
                            <SystemField
                                key={key}
                                store={store}
                                object={object}
                                spec={systemFieldSpec(object.kind, key)!}
                                set={(key, value) => store.editSystemObject(object.id, next => setSystemValue(next, key, value))}
                            />
                        ))}
                    </PropertyGroup>
                )
            )}
            {itemId !== undefined ? (
                <div className="flex flex-wrap gap-1 pt-1">
                    {packType && !rows.some(row => row.mode !== 'force') ? (
                        <Button size="sm" variant="ghost" onClick={() => add('resource')}>
                            <Plus />
                            {t('mapInspector.addSupplyRule', {rule: t('mapInspector.environmentFields.preferEmpty')})}
                        </Button>
                    ) : null}
                    {!rows.some(row => row.mode === 'force') ? (
                        <Button size="sm" variant="ghost" onClick={() => add('force')}>
                            <Plus />
                            {t('mapInspector.addSupplyRule', {rule: t('mapInspector.environmentFields.forceSpawn')})}
                        </Button>
                    ) : null}
                </div>
            ) : null}
        </PanelSection>
    );
}
function SystemObjectPage({store, object, page}: {store: MapState; object: MapSystemObject; page: InspectorSettingsPageId}) {
    const edit: Edit = update => store.editSystemObject(object.id, update);
    const set = (key: string, value: SystemValue | undefined) => edit(next => setSystemValue(next, key, value));
    const field = (key: string) => <SystemField key={key} store={store} object={object} spec={systemFieldSpec(object.kind, key)!} set={set} />;
    const fields = (keys: readonly string[]) => keys.filter(key => systemObjectFields(object).some(spec => spec.key === key)).map(field);
    // 这种对象是什么写在名字那一行的 ⓘ 里；删除（与房间对象的「在 3D 中摆放」）在面板头「⋯」里。
    const name = (
        <MapField
            control="map-system-objects.systemObjects.name"
            help={tx('notes.' + object.kind)}
            value={object.name}
            onCommit={value =>
                edit(next => {
                    next.name = value.trim();
                })
            }
        />
    );
    switch (object.kind) {
        case 'shuttlebox':
            return (
                <>
                    {name}
                    {store.doc.project && object.zoneId && hasNativeShuttleboxOverride(store.doc.project, object.zoneId) ? (
                        <PanelWarning data-shuttlebox-inactive="">{t('mapInspector.shuttleboxInactiveHelp')}</PanelWarning>
                    ) : null}
                    <ZoneChoice store={store} object={object} edit={edit} />
                    <MapFieldHeading title={tx('randomWeights')} help={tx('randomWeightsHelp')} />
                    {fields(['weightStart', 'weightMiddle', 'weightEnd'])}
                    {fields(['areaSeed', 'markerSeed'])}
                </>
            );
        case 'sentry':
            return (
                <>
                    {name}
                    <Placement store={store} object={object} edit={edit} />
                    <SentryGear object={object} edit={edit} />
                    {fields(['initialAmmo', 'ammoCap'])}
                </>
            );
        case 'item-spawn': {
            const mode = object.mode ?? 'resource';
            return (
                <>
                    {name}
                    <ZoneChoice store={store} object={object} edit={edit} />
                    <PropertyRow label={tx('itemSpawnMode')} help={tx('modeHelp.' + mode)} width="wide">
                        <ToggleGroup
                            variant="segmented"
                            size="sm"
                            className="w-full"
                            aria-label={tx('itemSpawnMode')}
                            value={[mode]}
                            onValueChange={next => {
                                if (next[0] === 'resource' || next[0] === 'force') edit(row => setSystemObjectMode(row, next[0] as ItemSpawnMode));
                            }}
                        >
                            <ToggleGroupItem value="resource" data-system-mode="resource">
                                {tx('modes.resource')}
                            </ToggleGroupItem>
                            <ToggleGroupItem value="force" data-system-mode="force">
                                {tx('modes.force')}
                            </ToggleGroupItem>
                        </ToggleGroup>
                    </PropertyRow>
                    {mode === 'resource' ? (
                        fields(['packType', 'amount', 'copies'])
                    ) : (
                        <>
                            {fields(['forceItem', 'forceCount'])}
                            <MapFieldHeading title={tx('fields.item-spawn.forceWeights')} help={tx('randomWeightsHelp')} />
                            <NumberTable
                                object={object}
                                spec={systemFieldSpec('item-spawn', 'forceWeights')!}
                                labels={['start', 'middle', 'end'].map(slot => tx('weightSlots.' + slot))}
                                set={set}
                            />
                        </>
                    )}
                </>
            );
        }
        case 'global-wave':
            if (page === 'basic')
                return (
                    <>
                        {['allowedTotalCost', 'heatCooldown', 'maxHeat'].map(key => (
                            <OptionalValue key={key} object={object} spec={systemFieldSpec(object.kind, key)!} set={set} />
                        ))}
                        <p className="map-help" role="status" data-global-wave-cap>
                            {capEstimateText(systemValue(object, 'allowedTotalCost'))}
                        </p>
                    </>
                );
            return (
                <>
                    {['baseWeights', 'heatsAtStart'].map(key => (
                        <OptionalValue key={key} object={object} spec={systemFieldSpec(object.kind, key)!} set={set} table />
                    ))}
                </>
            );
        case 'elevator-cargo': {
            const mode = elevatorCargoMode(object);
            return (
                <>
                    <MapField
                        control="map-system-objects.systemObjects.cargoMode"
                        help={tx('notes.' + object.kind)}
                        value={mode}
                        onCommit={value => edit(next => setElevatorCargoMode(next, value as ElevatorCargoMode))}
                    />
                    {mode === 'override' ? (
                        <ItemList store={store} object={object} spec={systemFieldSpec(object.kind, 'items')!} set={set} addLabel={tx('addCargoItem')} />
                    ) : null}
                </>
            );
        }
    }
}

/** 同屏上限按点数算：每只敌人按档位扣点（游戏的 EnemyCostManager，原版两套费用表 15 / 25 点，档位单价相同）。
 *  只数随抽到的档位变：全是 2 点的头目最少，全是 0.75 点的弱小最多。 */
const birthReference = defineDataResource(
    'data/catalogs/enemy-birth-reference.json',
    value =>
        value as {
            costSuppliers: {allowedTotalCost: number; costs: {cost: number}[]}[];
        }
);
const enemyCosts = () => birthReference.get().costSuppliers[0].costs.map(row => row.cost);
function capEstimate(points: number): {points: number; min: number; max: number} {
    return {points, min: Math.floor(points / Math.max(...enemyCosts())), max: Math.floor(points / Math.min(...enemyCosts()))};
}
function capEstimateText(value: SystemValue | undefined): string {
    if (typeof value === 'number' && value <= 0) return tx('capPoints', {points: value});
    if (typeof value === 'number') return tx('capEstimate', capEstimate(value));
    const [low, high] = birthReference.get().costSuppliers.map(row => capEstimate(row.allowedTotalCost));
    return tx('capEstimateVanilla', {low: low.points, lowMin: low.min, lowMax: low.max, high: high.points, highMin: high.min, highMax: high.max});
}

/** 房间对象的位置：房间、坐标与朝向（房间内的米与度）；在 3D 里点选在面板头「⋯」里。 */
function Placement({store, object, edit}: {store: MapState; object: MapSystemObject; edit: Edit}) {
    return (
        <>
            <RoomChoice store={store} object={object} edit={edit} label={t('mapInspector.moveEnemyRoom')} />
            <MapField
                control="map-system-objects.position"
                value={object.position ?? [0, 0, 0]}
                onCommit={value =>
                    edit(next => {
                        next.position = [value[0] ?? 0, value[1] ?? 0, value[2] ?? 0];
                    })
                }
            />
            <MapField
                control="map-system-objects.yaw"
                value={Number((object.yaw ?? 0).toFixed(2))}
                onCommit={value =>
                    edit(next => {
                        next.yaw = value;
                    })
                }
            />
        </>
    );
}
/** 区域对象（传送箱、物品生成修正）属于哪个区域。 */
function ZoneChoice({store, object, edit}: {store: MapState; object: MapSystemObject; edit: Edit}) {
    return (
        <MapField
            control="map-system-objects.systemObjects.zone"
            value={object.zoneId ?? ''}
            choices={store.doc.project!.zones.map(zone => [zone.id, zoneTitle(store.doc.project!, zone.id)] as [string, string])}
            onCommit={value =>
                edit(next => {
                    next.zoneId = value;
                })
            }
        />
    );
}
function RoomChoice({store, object, edit, label}: {store: MapState; object: MapSystemObject; edit: Edit; label: string}) {
    return (
        <ChoiceField
            searchable
            label={label}
            value={object.roomId ?? ''}
            choices={store.doc.project!.rooms.map(room => [room.id, roomTitle(store.doc.project!, room, store.doc.nativeTemplates)] as [string, string])}
            onCommit={value =>
                edit(next => {
                    next.roomId = value;
                })
            }
        />
    );
}

/** 一个字段：按类型画成开关、数字、文字、颜色、下拉或物品选择。 */
function SystemField({
    store,
    object,
    spec,
    set
}: {
    store: MapState;
    object: MapSystemObject;
    spec: SystemFieldSpec;
    set: (key: string, value: SystemValue | undefined) => boolean;
}) {
    const control = `system.${object.kind}.${spec.key}`,
        metadata = mapControl(control),
        value = systemValue(object, spec.key);
    if (metadata.optionsSource === 'Item')
        return <ItemChoice store={store} label={mapControlText(control)} value={Number(value ?? 0)} onCommit={next => set(spec.key, next)} />;
    switch (metadata.type) {
        case 'boolean':
            return <MapField control={control} value={value === true} onCommit={next => set(spec.key, next)} />;
        case 'number':
            return <MapField control={control} value={Number(value ?? spec.default ?? 0)} onCommit={next => set(spec.key, next)} />;
        case 'choice':
            return <MapField control={control} value={String(value ?? '')} onCommit={next => set(spec.key, next)} />;
        default:
            return null;
    }
}

/** 原版物品表：第一次用到时读一次（store 读到后 emit，这里跟着重画）。 */
function useItemCatalog(store: MapState): {catalog: readonly FixedItemCatalogEntry[] | null; error: string | null} {
    const [error, setError] = useState<string | null>(null);
    useEffect(() => {
        if (store.doc.itemCatalog || !store.doc.native || error) return;
        void store.doc.loadItemCatalog().catch(failure => setError(errorMessage(failure)));
    }, [store, store.doc.itemCatalog, error]);
    return {catalog: store.doc.itemCatalog, error};
}
const itemLabel = (entry: FixedItemCatalogEntry) => fixedItemName(entry);
function itemChoices(catalog: readonly FixedItemCatalogEntry[], value: number, none: boolean): {value: string; label: string}[] {
    const rows = catalog.map(entry => ({value: String(entry.itemId), label: itemLabel(entry)}));
    if (value > 0 && !catalog.some(entry => entry.itemId === value)) rows.unshift({value: String(value), label: tx('unknownItem')});
    return none ? [{value: '0', label: tx('noItem')}, ...rows] : rows;
}
function ItemChoice({store, label, value, onCommit}: {store: MapState; label: string; value: number; onCommit: (value: number) => boolean}) {
    const {catalog, error} = useItemCatalog(store);
    if (error) return <p className="text-ui-sm text-danger">{t('mapInspector.itemCatalogError', {detail: error})}</p>;
    if (!catalog) return <p className={HELP}>{t('mapInspector.itemCatalogLoading')}</p>;
    return <ChoiceField searchable label={label} value={String(value)} choices={itemChoices(catalog, value, true)} onCommit={next => onCommit(Number(next))} />;
}

/** 一串物品（电梯货物）：每行一个下拉与删除，末尾新增一行（默认物品表第一件）。 */
function ItemList({
    store,
    object,
    spec,
    set,
    addLabel
}: {
    store: MapState;
    object: MapSystemObject;
    spec: SystemFieldSpec;
    set: (key: string, value: SystemValue | undefined) => boolean;
    addLabel: string;
}) {
    const {catalog, error} = useItemCatalog(store),
        items = (systemValue(object, spec.key) as readonly number[] | undefined) ?? [];
    if (error) return <p className="text-ui-sm text-danger">{t('mapInspector.itemCatalogError', {detail: error})}</p>;
    if (!catalog) return <p className={HELP}>{t('mapInspector.itemCatalogLoading')}</p>;
    const write = (next: number[]) => set(spec.key, next);
    return (
        <div className="grid min-w-0 gap-0.5" data-system-list={spec.key}>
            <div className="flex min-w-0 items-center justify-between gap-1">
                <MapFieldHeading title={fieldLabel(object.kind, spec.key)} />
                <IconButton
                    size="icon-xs"
                    label={addLabel}
                    icon={<Plus />}
                    disabled={!catalog.length || items.length >= (spec.maxItems ?? 16)}
                    onClick={() => write([...items, catalog[0].itemId])}
                />
            </div>
            {items.map((item, index) => (
                <div key={index} className="flex min-w-0 items-center gap-1">
                    <MapField
                        control="map-system-objects.systemObjects.itemN"
                        params={{n: index + 1}}
                        className="min-w-0 flex-1"
                        value={String(item)}
                        choices={itemChoices(catalog, item, false)}
                        onCommit={next => write(items.map((row, at) => (at === index ? Number(next) : row)))}
                    />
                    <IconButton
                        variant="destructive-ghost"
                        label={t('map.delete')}
                        icon={<Trash2 />}
                        size="icon-xs"
                        onClick={() => write(items.filter((_, at) => at !== index))}
                    />
                </div>
            ))}
        </div>
    );
}

/** 关卡哨戒炮用哪一种原版哨戒炮：选项来自装备目录里的原版哨戒炮（第一次用到时读一次）。 */
export type SentryToolChoice = {item: WorkshopEquipmentItem; catalog: WorkshopCatalog};
export async function loadSentryGear() {
    const catalog = await loadRundownEquipmentCatalog();
    const gear = vanillaSentryGear(catalog);
    const tools = (await loadWorkshopEquipment(catalog)).filter(item => isSentryTool(item.state, catalog)).map(item => ({item}));
    return {catalog, gear, tools};
}
function SentryGear({object, edit}: {object: MapSystemObject; edit: Edit}) {
    const [gear, setGear] = useState<Awaited<ReturnType<typeof loadSentryGear>> | null>(null),
        [error, setError] = useState<string | null>(null);
    useEffect(() => {
        let live = true;
        void loadSentryGear().then(
            rows => {
                if (live) setGear(rows);
            },
            failure => {
                if (live) setError(errorMessage(failure));
            }
        );
        return () => {
            live = false;
        };
    }, []);
    const value = Number(systemValue(object, 'gearId') ?? 0);
    if (!gear)
        return (
            <p className={error ? 'text-ui-sm text-danger' : HELP} role={error ? 'alert' : undefined}>
                {error ? tx('sentryGearError', {detail: error}) : tx('sentryGearLoading')}
            </p>
        );
    const selected = object.tool ? 'tool:' + equipmentReferenceKey(object.tool.reference) : String(value);
    const choices = [
        {value: '0', label: tx('sentryGearNone')},
        ...gear.gear.map(row => ({value: String(row.id), label: tx('sentryGearVanilla', {name: row.name})})),
        ...gear.tools.map(({item}) => ({value: 'tool:' + equipmentReferenceKey(item.reference), label: tx('sentryGearMine', {name: item.name})}))
    ];
    if (!choices.some(row => row.value === selected))
        choices.push({value: selected, label: object.tool ? tx('sentryGearMissing', {name: object.tool.name}) : tx('unknownItem')});
    const current = object.tool && gear.tools.find(row => equipmentReferenceKey(row.item.reference) === equipmentReferenceKey(object.tool!.reference));
    const lockedProblem = object.tool ? (!current ? tx('problem.sentry_tool_missing', {name: object.tool.name}) : null) : null;
    const chooseTool = async (item: WorkshopEquipmentItem, catalog: WorkshopCatalog) => {
        try {
            const tool = await lockSentryTool(item, catalog);
            edit(next => {
                next.tool = tool;
                delete next.values.gearId;
            });
            setError(null);
        } catch (failure) {
            setError(errorMessage(failure));
        }
    };
    return (
        <>
            <ChoiceField
                searchable
                label={fieldLabel('sentry', 'gearId')}
                value={selected}
                choices={choices}
                onCommit={next => {
                    const tool = gear.tools.find(row => 'tool:' + equipmentReferenceKey(row.item.reference) === next);
                    if (tool) {
                        void chooseTool(tool.item, gear.catalog);
                        return;
                    }
                    if (next.startsWith('tool:')) return false;
                    setError(null);
                    return edit(target => {
                        delete target.tool;
                        setSystemValue(target, 'gearId', Number(next));
                    });
                }}
            />
            {lockedProblem || error ? (
                <p role="alert" className="text-ui-sm text-danger">
                    {lockedProblem ?? error}
                </p>
            ) : null}
        </>
    );
}

/** 可选的值：勾上才写，不勾用游戏原值。`table` 时是五类敌人表（五个数按原版敌人类型的顺序，一类一行），否则是一个数。
 *  负点数草稿交给 setSystemValue 拒绝，由 store 的 toast 说明原因。 */
function OptionalValue({
    object,
    spec,
    set,
    table
}: {
    object: MapSystemObject;
    spec: SystemFieldSpec;
    set: (key: string, value: SystemValue | undefined) => boolean;
    table?: boolean;
}) {
    const value = systemValue(object, spec.key);
    return (
        <div className="grid min-w-0 gap-0.5" data-system-optional={spec.key}>
            <MapField
                control={`system.${object.kind}.${spec.key}.enabled`}
                help={tx('gameValue')}
                value={value !== undefined}
                onCommit={on => set(spec.key, on ? spec.default : undefined)}
            />
            {value === undefined ? null : table ? (
                <NumberTable object={object} spec={spec} labels={enemyTypeSlots.map(slot => tx('enemyTypes.' + slot))} set={set} />
            ) : (
                <MapField control={`system.${object.kind}.${spec.key}`} value={Number(value)} onCommit={next => set(spec.key, next)} />
            )}
        </div>
    );
}
/** 一串按位置排的数（开始 / 中段 / 末尾的权重、五类敌人）：一个位置一行，标签就是位置名。 */
function NumberTable({
    object,
    spec,
    labels,
    set
}: {
    object: MapSystemObject;
    spec: SystemFieldSpec;
    labels: readonly string[];
    set: (key: string, value: SystemValue | undefined) => boolean;
}) {
    const values = ((systemValue(object, spec.key) ?? spec.default) as readonly number[] | undefined) ?? [];
    return (
        <div className="grid min-w-0 gap-0.5" data-system-table={spec.key}>
            {labels.map((label, index) => (
                <NumberInput
                    key={index}
                    label={label}
                    value={values[index] ?? 0}
                    min={mapControl(`system.${object.kind}.${spec.key}`).min}
                    max={mapControl(`system.${object.kind}.${spec.key}`).max}
                    onCommit={next =>
                        set(
                            spec.key,
                            labels.map((_, at) => (at === index ? next : (values[at] ?? 0)))
                        )
                    }
                />
            ))}
        </div>
    );
}

/** The outline and diagram open the existing native request row, including after a reorder. */
export function NativeShuttleboxSettings({store}: {store: MapState}) {
    const {view, data, mutate, error} = useNativePanel(store),
        project = store.doc.project;
    if (error) return <p role="alert">{error}</p>;
    if (!view || !data) return <LoadingCard label={t('mapInspector.moreSettings.loading')} className="min-h-0 py-2" />;
    const selected = project ? selectedNativeShuttlebox(project, store.sel.selection) : undefined,
        binding = selected ? view.bindings.zones[selected.zoneId] : undefined;
    const layoutId = binding && view.bindings.layouts[binding.layoutId]?.id;
    const zone =
        selected && layoutId !== undefined
            ? nativeObjects(blockFor(view, data, 'LevelLayout', layoutId)?.Zones).find(row => row.authorId === selected.zoneId)
            : undefined;
    if (!selected || !zone || layoutId === undefined) return <p role="alert">{t('map.changedProject')}</p>;
    const modify = (edit: (current: JsonValue | undefined) => JsonValue) =>
        mutate(draft =>
            editNativeBlock(draft, data, 'LevelLayout', layoutId, root => {
                const current = nativeObjects(root.Zones).find(row => row.authorId === selected.zoneId);
                if (!current || !nativeObjects(current.DumbwaiterPlacements).some(row => row.authorId === selected.entryId))
                    throw Error(t('map.changedProject'));
                current.DumbwaiterPlacements = edit(current.DumbwaiterPlacements);
            })
        );
    return (
        <MapPlacementList
            field="DumbwaiterPlacements"
            label={selected.name}
            value={zone.DumbwaiterPlacements}
            entryId={selected.entryId}
            write={value => modify(() => value)}
            modify={modify}
        />
    );
}
