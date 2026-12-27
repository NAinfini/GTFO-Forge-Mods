import {mapControlsVisible} from '../../../forge/map/map-fields.ts';
import {mapControlChoices, mapControlText} from '../../../forge/map/map-fields.ts';

import {MapField} from './map-fields.tsx';
import {MapNativeTextField} from './map-native-text-field.tsx';
/** 门口警报面板：安全扫描（原版扫描 / 自定义扫描二选一，见 `ScanSource`）、检查点门、血门，以及门上各时刻的效果。
 *
 *  原版进门条件由互相独立的几项组成：门的类型、进入谜题、警报扫描、血门（219 个原版区域同时有谜题和扫描）。
 *  这里的每一项都只改写入口区域的原生字段，经 `submitNativeEdit` 落进原生 AST，工程文档里没有第二份门或警报模型。
 *
 *  读原生数据是异步的（`nativeEditor.context()`），读失败在页面上报出来；面板要的那份原生视图跟着
 *  工程走：工程换一次就是一次新的读，读到的那一刻的文档才作数。
 */
import {DoorOpen, Droplets, MapPin, ScanLine, Trash2} from 'lucide-react';
import {ObjectRow} from './map-object-row.tsx';
import {doorTriggers} from '../../../forge/map/map-native-audio.ts';
import {controlEvents, type ControlEventOptions, type EffectMember} from '../../../forge/map/map-native-commands.ts';
import {MapAudioField, MapSavedEffects} from './map-effect-fields.tsx';
import {MapEffectHostContext, useMapEffectHostValue} from './map-effect-host.tsx';
import {WhenDoSection, zoneNative, type WhenDoTrigger} from './map-when-do.tsx';
import {useWaveMutation} from '../level/map-wave-list.tsx';
import {ScanWaveLists} from './map-scan-waves.tsx';
import {MapPanelSection} from '../map-info.tsx';
import {TerminalCommandEditor} from './map-native-zone.tsx';
import {useQuery} from '@tanstack/react-query';
import {blockFor} from '../../../forge/map/map-native-lookup.ts';
import {editNativeBlock} from '../../../forge/map/map-native-document.ts';
import {EnemyGroupSettings} from './map-enemy-group-settings.tsx';
import {EnemyGroupPicker} from './map-enemy-group-picker.tsx';
import {ownedCopyOf} from '../../../forge/map/map-block-copy.ts';
import {nativeNumber, nativeObject, nativeObjects} from '../../../forge/map/map-native-values.ts';
import {type NativeDataBlock, type NativeEditingDocument, type NativeGameData} from '../../../forge/map/map-native-types.ts';
import {zoneTitle} from '../../../forge/map/map-zone-alias.ts';
import {ownScan, setScanCoverage} from '../../../forge/map/map-scan-coverage.ts';
import {zoneEntryRoom} from '../../../forge/map/map-room-topology.ts';
import {createNativeEditingView, submitNativeEdit} from '../../../forge/map/map-native-authoring.ts';
import {loadGameText} from '../../../forge/map/map-native-text.ts';
import {
    applyScanMode,
    clearDoorScan,
    doorEntrance,
    doorScanMode,
    editDoorAlarm,
    editDoorZone,
    setDoorBloodWave,
    setDoorCheckpoint,
    setDoorScanSource,
    type DoorScanMode
} from '../../../forge/map/map-native-door.ts';
import {bloodDoorOf, enemyGroupChoices, enemyGroupLabels, type BloodDoorState} from '../../../forge/map/map-blood-door.ts';
import {scanSourceMode, type ScanSourceChoice} from '../../../forge/map/map-scan-source.ts';
import {ScanSource} from './map-scan-picker.tsx';
import {ScanCoverageFields} from './map-scan-coverage-fields.tsx';
import {t} from '../../../shared/i18n/i18n.ts';
import {Button} from '../../../shared/ui/button.tsx';
import type {ReactNode} from 'react';
import {FieldBrowser, type FieldBrowserField, type FieldBrowserGroup} from '../../../shared/editor/dialog-layouts.tsx';
import {type Choice} from './map-fields.tsx';
import {enemyDisplayName} from '../map-wave-roster.tsx';
import type {MapProject, NativeBlock} from '../../../forge/map/map-types.ts';
import type {NativeEdit, NativeMutate} from './map-native-editor-model.ts';
import type {MapState} from '../state/map-state.ts';
import {errorMessage} from '../../../forge/json.ts';

/** 工程对象换一次就是一份新文档：查询键里放它的代号，而不是整份工程——react-query 会对键做深哈希，
 *  每次渲染都哈希一份工程代价太大。WeakMap 只按对象身份记一笔，工程被回收时代号也一起走。 */
const projectRevisions = new WeakMap<object, number>();
let revisionCounter = 0;
function projectRevision(project: object): number {
    let revision = projectRevisions.get(project);
    if (revision === undefined) projectRevisions.set(project, (revision = ++revisionCounter));
    return revision;
}

export interface MapDoorAlarmProps {
    store: MapState;
    project: MapProject;
    signal: AbortSignal;
    zoneId: string;
    section?: 'settings' | 'triggers';
    /** 读原生关卡数据：nativeEditor.context() 的 data。 */
    loadContext: () => Promise<{data: NativeGameData}>;
    change: (update: (project: MapProject) => void) => boolean;
    /** 打开一条看不懂的原生事件：属主是入口区域所在的布局，路径指到那条事件。 */
    inspect: (layoutId: number, path: (string | number)[]) => void;
    /** 选中一个移动扫描的路线点（画布上拖它）。 */
    selectRoutePoint?: (id: string, roomId: string) => void;
    /** 在画布上方提示下一步（`mapShell.guide.<key>`）。 */
    guide?: (key: string) => void;
    /** 设置页摘要弹窗标题里的门名。 */
    object?: string;
    /** 触发页：门自己的标准时机各一行，排在同一张表里原版时机后面。 */
    own?: ReactNode;
    ownCount?: number;
}

/** 一次读到的门：原生视图、绑定的区域，以及这扇门的原生区域与它的扫描（没有扫描就是没有警报门）。 */
export interface DoorAlarmLoad {
    data: NativeGameData;
    view: NativeEditingDocument;
    binding: NativeEditingDocument['bindings']['zones'][string];
    layoutId: number;
    zone: NativeBlock;
    scan: NativeDataBlock | undefined;
}

/** 读一次门的原生数据。主层的 0 号区域是出生区域，原版没有它的入口门，所以这里读不出门；
 *  次要 / 附加层的 0 号区域从隔离门进入，读到的就是隔离门。 */
async function loadDoorAlarm(project: MapProject, zoneId: string, loadContext: MapDoorAlarmProps['loadContext']): Promise<DoorAlarmLoad> {
    // The alarm texts may be copied from vanilla, so the full text table loads with the panel.
    const [{data}] = await Promise.all([loadContext(), loadGameText()]);
    const view = createNativeEditingView(project, data),
        binding = view.bindings.zones[zoneId]!;
    const {layoutId} = doorEntrance(view, zoneId),
        layout = blockFor(view, data, 'LevelLayout', layoutId);
    const zone = nativeObjects(layout?.Zones).find(row => nativeNumber(row.LocalIndex) === binding.index);
    if (!zone) throw Error('Native entrance zone is missing');
    const scanId = nativeNumber(zone.ChainedPuzzleToEnter);
    const scan = scanId === undefined ? undefined : blockFor(view, data, 'ChainedPuzzle', scanId);
    return {data, view, binding, layoutId, zone, scan};
}

export function MapDoorAlarm(props: MapDoorAlarmProps) {
    const {project, zoneId, section = 'settings', loadContext} = props;
    // 工程一改就是另一个键，读出来的是那一刻的文档；旧条目立刻收走（视图里有整份原生关卡数据）。
    const query = useQuery({
        queryKey: ['map-door-alarm', zoneId, projectRevision(project)],
        queryFn: () => loadDoorAlarm(project, zoneId, loadContext),
        retry: false,
        staleTime: 0,
        gcTime: 0,
        // 每改一笔工程就换一次键：同一扇门读新文档的那一小段时间里继续显示上一份，门的弹窗不会因为「正在读取」被卸掉。
        placeholderData: (previous, previousQuery) => (previousQuery?.queryKey[1] === zoneId ? previous : undefined)
    });
    const loaded = query.data;
    if (loaded) return <DoorAlarmFields {...props} section={section} loaded={loaded} />;
    // 原生门事件读不出来（例如出生区域没有入口门）时，门自己的标准时机照样在表里。
    if (section === 'triggers' && props.own)
        return (
            <WhenDoSection store={props.store} count={props.ownCount ?? 0} triggers={() => []} own={props.own}>
                <p className={query.error ? 'text-ui-sm text-fg-3' : 'map-help'}>
                    {query.error ? errorMessage(query.error) : t('mapDoorInspector.loadingDoorScan')}
                </p>
            </WhenDoSection>
        );
    return (
        <MapPanelSection title={t(section === 'triggers' ? 'mapInspector.triggerList' : 'mapDoorInspector.entranceConditions')} icon={<ScanLine />}>
            <p className={query.error ? 'text-ui-sm text-danger' : 'map-help'} role={query.error ? 'alert' : undefined}>
                {query.error ? errorMessage(query.error) : t('mapDoorInspector.loadingDoorScan')}
            </p>
        </MapPanelSection>
    );
}

function DoorAlarmFields({
    store,
    project,
    signal,
    zoneId,
    section,
    change,
    inspect,
    selectRoutePoint,
    guide,
    object = '',
    own,
    ownCount = 0,
    loaded
}: MapDoorAlarmProps & {section: 'settings' | 'triggers'; loaded: DoorAlarmLoad}) {
    const {data, view, binding, layoutId, zone, scan} = loaded;
    // 每一笔都在提交那一刻的工程上做：新建波次之后紧接着选中它时，渲染时拿到的工程里还没有这条波次。
    const mutate: NativeMutate = operation =>
        change(candidate => {
            const before = createNativeEditingView(candidate, data),
                draft = structuredClone(before);
            operation(draft, candidate);
            Object.assign(candidate, submitNativeEdit(candidate, before, draft, data));
        });
    const edit = (update: (row: NativeDataBlock) => void) => mutate(draft => editDoorAlarm(draft, data, layoutId, binding.index, 'scan', update));
    const layout = blockFor(view, data, 'LevelLayout', layoutId)!,
        zoneRow = nativeObjects(layout.Zones).findIndex(row => row.authorId === zone.authorId);
    const mode = doorScanMode(scan);
    const editZone = (update: (zone: NativeBlock) => void) => mutate(draft => editDoorZone(draft, data, layoutId, binding.index, update));
    const choose = (choice: ScanSourceChoice) => {
        const ok = mutate((draft, edited) => setDoorScanSource(draft, data, layoutId, binding.index, edited, choice));
        if (ok) guide?.(choice.mode === 'custom' ? 'door.customScan' : 'door.scan');
        return ok;
    };
    const setKind = (next: Exclude<DoorScanMode, 'none'>) => {
        if (edit(row => applyScanMode(row, data, next)) && next !== 'scan') guide?.(next === 'alarm' ? 'door.alarm' : 'door.errorAlarm');
    };
    // 门上某个时机的一组效果换成新值（或删掉）：列表里改、删，和叠加的警报波次都用这一份写法。
    const replaceIn =
        (trigger: string) =>
        (member: EffectMember, value: ControlEventOptions | null): NativeEdit =>
        (draft, edited) => {
            const additions = value ? controlEvents(draft, data, layoutId, {...value, zoneIndex: binding.index, project: edited}) : [];
            const target = nativeObjects(blockFor(draft, data, 'LevelLayout', layoutId)!.Zones).find(row => row.authorId === zone.authorId);
            if (!target) throw Error(t('map.changedProject'));
            target[trigger] = [...nativeObjects(target[trigger]).filter((event, index) => !member(event, index)), ...additions];
        };
    if (section === 'triggers') {
        const nativeCount = doorTriggers.reduce((sum, [key]) => sum + nativeObjects(zone[key]).length, 0);
        const effects = (trigger: string) =>
            nativeObjects(zone[trigger]).length ? (
                <MapSavedEffects
                    project={project}
                    game={view}
                    data={data}
                    layoutId={layoutId}
                    events={nativeObjects(zone[trigger])}
                    onInspect={index => inspect(layoutId, ['Zones', zoneRow, trigger, index])}
                    onReplace={(member, value) => mutate(replaceIn(trigger)(member, value))}
                    write={(member, value) => replaceIn(trigger)(member, value)}
                />
            ) : undefined;
        return <WhenDoSection store={store} count={nativeCount + ownCount} triggers={() => doorWhenTriggers(store, zoneId, !!scan, effects)} own={own} />;
    }
    // 设置页是门的编号第 3–5 项摘要：3 扫描、4 扫描位置、5 门后遭遇，各自点开一个弹窗。
    const choice = (control: string, value: string) => mapControlChoices(control).find(row => row.value === value)?.label ?? value;
    const custom = !!scan && mode !== 'none',
        vanilla = scanSourceMode(data, scan?.persistentID) === 'vanilla';
    const placement = zone.UseStaticBioscanPointsInZone === true ? 'static' : 'random';
    const blood = bloodDoorOf(zone),
        bloodKind = !blood.enabled ? 'none' : blood.front || blood.area ? 'blood' : 'fake';
    const alarm = !!scan && (mode === 'alarm' || mode === 'error');
    const label = (key: string) => t('mapInspector.objectRow.door.' + key);
    return (
        <>
            <ObjectRow
                id="door-scan"
                object={object}
                index={3}
                icon={ScanLine}
                tone="mechanism"
                label={label('scan')}
                size="xl"
                flush
                data-door-scan-mode={mode}
                value={[
                    mode === 'none' ? label('scanNone') : choice('map-door-alarm.scanSource.kind', mode),
                    zone.IsCheckpointDoor === true ? label('checkpoint') : null
                ]
                    .filter(Boolean)
                    .join(' · ')}
            >
                <FieldBrowser
                    layout="scroll"
                    flaggedLabel={t('mapDoorInspector.browser.filled')}
                    groups={[
                        {id: 'scan', label: t('mapDoorInspector.browser.scan'), hue: 'mechanism'},
                        ...(custom
                            ? [
                                  {id: 'alarm', label: t('mapDoorInspector.browser.alarm'), hue: 'enemy' as const},
                                  /* 逐个扫描：一行一个扫描（原版每个扫描组件一行）。每个扫描自己的位置、圈数与文字以后接在这一组里。 */
                                  {
                                      id: 'perScan',
                                      label: t('mapDoorInspector.browser.perScan'),
                                      hue: 'room' as const,
                                      help: t('mapDoorInspector.browser.perScanHint')
                                  }
                              ]
                            : []),
                        {id: 'door', label: t('mapDoorInspector.browser.door'), hue: 'map'}
                    ]}
                    fields={[
                        {
                            id: 'source',
                            group: 'scan',
                            label: t('mapInspector.scanSource.label'),
                            wide: true,
                            flagged: !!scan,
                            render: () => (
                                <div data-door-scan-mode={mode}>
                                    <ScanSource game={view} data={data} signal={signal} scan={scan} choose={choose} edit={edit} />
                                </div>
                            )
                        },
                        ...(custom
                            ? [
                                  {
                                      id: 'kind',
                                      group: 'alarm',
                                      label: mapControlText('map-door-alarm.scanSource.kind'),
                                      flagged: true,
                                      render: () => (
                                          <MapField
                                              control="map-door-alarm.scanSource.kind"
                                              value={mode}
                                              onCommit={value => setKind(value as Exclude<DoorScanMode, 'none'>)}
                                          />
                                      )
                                  },
                                  {
                                      id: 'alarmFields',
                                      group: 'alarm',
                                      label: mapControlText('map-door-alarm.doorAlarm.alarmName'),
                                      keywords: t('mapDoorInspector.browser.alarmKeywords'),
                                      wide: true,
                                      render: () => (
                                          <div className="grid gap-2">
                                              <ScanAlarmFields
                                                  game={view}
                                                  project={project}
                                                  data={data}
                                                  scan={scan}
                                                  mode={mode as Exclude<DoorScanMode, 'none'>}
                                                  edit={edit}
                                              />
                                          </div>
                                      )
                                  },
                                  ...(mode === 'error'
                                      ? [
                                            {
                                                id: 'shutoff',
                                                group: 'alarm',
                                                label: mapControlText('map-door-alarm.doorAlarm.shutoff'),
                                                wide: true,
                                                render: () => (
                                                    <AlarmShutoff
                                                        project={project}
                                                        view={view}
                                                        data={data}
                                                        layoutId={layoutId}
                                                        zoneIndex={binding.index}
                                                        zone={zone}
                                                        mutate={mutate}
                                                    />
                                                )
                                            }
                                        ]
                                      : []),
                                  {
                                      id: 'coverage',
                                      group: 'perScan',
                                      label: t('mapDoorInspector.browser.perScan'),
                                      wide: true,
                                      render: () =>
                                          nativeObjects(scan.ChainedPuzzle).length ? (
                                              <ScanCoverageFields
                                                  store={store}
                                                  project={project}
                                                  view={view}
                                                  scan={scan}
                                                  entryRoomId={zoneEntryRoom(project, zoneId)?.id}
                                                  selectRoutePoint={selectRoutePoint}
                                                  commit={rows => {
                                                      let puzzle = '';
                                                      const ok = mutate((draft, edited) => {
                                                          puzzle = ownScan(edited, draft, data, {kind: 'door', layoutId, zoneIndex: binding.index});
                                                          setScanCoverage(edited, draft, data, puzzle, rows);
                                                      });
                                                      return ok ? puzzle : null;
                                                  }}
                                              />
                                          ) : (
                                              <p className="map-help" data-scan-each-empty="">
                                                  {t('mapDoorInspector.browser.perScanEmpty')}
                                              </p>
                                          )
                                  }
                              ]
                            : []),
                        {
                            id: 'checkpoint',
                            group: 'door',
                            label: mapControlText('map-door-alarm.checkpointDoor'),
                            flagged: zone.IsCheckpointDoor === true,
                            render: () => (
                                <MapField
                                    control="map-door-alarm.checkpointDoor"
                                    value={zone.IsCheckpointDoor === true}
                                    onCommit={value => mutate(draft => setDoorCheckpoint(draft, data, layoutId, binding.index, value))}
                                />
                            )
                        },
                        ...(scan
                            ? [
                                  {
                                      id: 'remove',
                                      group: 'door',
                                      label: t('mapInspector.scanSource.remove'),
                                      render: () => (
                                          <Button
                                              size="sm"
                                              variant="destructive-ghost"
                                              className="justify-self-start"
                                              data-door-scan-remove=""
                                              onClick={() => mutate((draft, edited) => clearDoorScan(draft, data, layoutId, binding.index, edited))}
                                          >
                                              <Trash2 />
                                              {t('mapInspector.scanSource.remove')}
                                          </Button>
                                      )
                                  }
                              ]
                            : [])
                    ]}
                />
            </ObjectRow>
            <ObjectRow
                id="door-scan-placement"
                object={object}
                index={4}
                icon={MapPin}
                tone="mechanism"
                label={label('scanPlacement')}
                disabledReason={custom || vanilla ? undefined : label('scanPlacementNone')}
                value={custom || vanilla ? choice('map-door-alarm.doorAlarm.where', placement) : label('scanNone')}
            >
                {custom && !vanilla ? (
                    <ScanPlacement scan={scan} zone={zone} edit={edit} editZone={editZone} />
                ) : (
                    <ScanPlacement zone={zone} editZone={editZone} />
                )}
            </ObjectRow>
            <ObjectRow
                id="door-encounter"
                object={object}
                index={5}
                icon={Droplets}
                tone="enemy"
                label={label('encounter')}
                size="xl"
                flush
                data-blood-door={bloodKind}
                value={[choice('map-door-alarm.doorAlarm.behind', bloodKind), alarm ? label('alarmWaves') : null].filter(Boolean).join(' · ')}
            >
                <DoorEncounterBrowser
                    view={view}
                    data={data}
                    blood={blood}
                    commit={value => mutate(draft => setDoorBloodWave(draft, data, layoutId, binding.index, value))}
                    mutate={mutate}
                    write={(draft, value) => setDoorBloodWave(draft, data, layoutId, binding.index, value)}
                    editGroup={(id, update) => mutate(draft => editNativeBlock(draft, data, 'EnemyGroup', id, update))}
                    alarmWaves={
                        alarm ? (
                            <AlarmWaves store={store} project={project} view={view} data={data} layoutId={layoutId} zoneIndex={binding.index} scan={scan!} />
                        ) : null
                    }
                />
            </ObjectRow>
        </>
    );
}

/** 门上的时机怎么说：「…时」，隔离门和安全门都用「这扇门」。 */
const doorTriggerLabel = (trigger: string) => t('mapInspector.whenDo.door.' + trigger);
/** 门的五个原版时机。门上还没有扫描时，两个扫描时机照样能加，ⓘ 里说它们现在不会发生。 */
function doorWhenTriggers(store: MapState, zoneId: string, scan: boolean, effects: (trigger: string) => ReactNode): WhenDoTrigger[] {
    return doorTriggers.map(
        ([trigger]): WhenDoTrigger => ({
            id: trigger,
            label: doorTriggerLabel(trigger),
            icon: trigger.includes('Scan') ? ScanLine : DoorOpen,
            effects: effects(trigger),
            hint: !scan && trigger.includes('Scan') ? t('mapInspector.whenDo.doorNoScanHint') : undefined,
            compose: ({view, data, mutate, finish}) => {
                const native = zoneNative(view, data, zoneId);
                if (!native)
                    return (
                        <p role="alert" className="m-0 text-ui-sm text-danger-ink">
                            {t('map.changedProject')}
                        </p>
                    );
                return (
                    <TerminalCommandEditor
                        project={store.doc.project!}
                        game={view}
                        data={data}
                        layoutId={native.layoutId}
                        layout={native.layout}
                        state={{}}
                        scope={{
                            zoneIndex: native.index,
                            triggers: [trigger],
                            triggerRows: [[trigger, doorTriggerLabel(trigger)]],
                            add: (draft, options, key) => {
                                const additions = controlEvents(draft, data, native.layoutId, {...options, zoneIndex: native.index});
                                editDoorZone(draft, data, native.layoutId, native.index, row => {
                                    row[key] = [...nativeObjects(row[key]), ...additions];
                                });
                            }
                        }}
                        onCancel={finish}
                        onSaved={finish}
                        run={store.runEdit}
                        mutate={mutate}
                    />
                );
            }
        })
    );
}

/** 门与场景扫描共用同一份清单入口；门的作品选择与保存沿用自己的宿主上下文。 */
function AlarmWaves({
    store,
    project,
    view,
    data,
    layoutId,
    zoneIndex,
    scan
}: {
    store: MapState;
    project: MapProject;
    view: NativeEditingDocument;
    data: NativeGameData;
    layoutId: number;
    zoneIndex: number;
    scan: NativeDataBlock;
}) {
    const host = useMapEffectHostValue(store, data),
        live = store.doc.project ?? project;
    const mutate = useWaveMutation(store, data);
    return (
        <MapEffectHostContext.Provider value={host}>
            <ScanWaveLists
                project={live}
                game={view}
                data={data}
                scan={scan}
                owner={{kind: 'door', layoutId, zoneIndex}}
                mutate={mutate}
                data-door-alarm-enemies=""
            />
        </MapEffectHostContext.Provider>
    );
}

/** 血门：门一开，门口那一组立刻扑上来，区域里再按次数刷另一组（原版 `ActiveEnemyWave`）。
 *  打开时先用原版最常见的一对组（门口 30、区域里 31 × 1，原版 28 扇血门这样配），数据里没有就留空让作者选。 */
function DoorEncounterBrowser({
    view,
    data,
    blood,
    commit,
    mutate,
    write,
    editGroup,
    alarmWaves
}: {
    view: NativeEditingDocument;
    data: NativeGameData;
    blood: BloodDoorState;
    mutate: NativeMutate;
    write: (draft: NativeEditingDocument, value: {enabled: boolean; front?: number | null; area?: {group: number; count: number} | null}) => void;
    commit: (value: {enabled: boolean; front?: number | null; area?: {group: number; count: number} | null}) => boolean;
    editGroup: (id: number, update: (group: NativeDataBlock) => void) => boolean;
    alarmWaves: ReactNode;
}) {
    const groups = enemyGroupChoices(data, view),
        labels = enemyGroupLabels(
            groups.filter(group => !ownedCopyOf(view, 'EnemyGroup', group.id)),
            id => enemyDisplayName(view, data, id)
        ),
        has = (id: number) => groups.some(group => group.id === id);
    const owned = (id: number) => ownedCopyOf(view, 'EnemyGroup', id);
    // 本关自有的一份不在选项里，名字取它来源的那组。
    const groupLabel = (id: number) => labels.get(id) ?? labels.get(owned(id)?.sourceId ?? -1) ?? String(id);
    // 假血门：门上是血门的样子与动静，但门前门后都不刷敌人（原版字段这样写，未实测）。要插电池才开，就在上方“进入谜题”选发电机，两者各管各的。
    const fake = !blood.front && !blood.area,
        kind = !blood.enabled ? 'none' : !fake ? 'blood' : 'fake';
    const select = (value: string) =>
        value === 'none'
            ? commit({enabled: false})
            : value === 'blood'
              ? commit({enabled: true, front: blood.front ?? (has(30) ? 30 : null), area: blood.area ?? (has(31) ? {group: 31, count: 1} : null)})
              : commit({enabled: true, front: null, area: null});
    const shown = mapControlsVisible('map-door-alarm.visible.2', {kind});
    const groupIds = shown
        ? [...new Set([blood.front, blood.area?.group].filter((id): id is number => typeof id === 'number'))].filter(
              id => owned(id) && blockFor(view, data, 'EnemyGroup', id)
          )
        : [];
    // 门后遭遇（血门）一组；警报会刷的波次一组（只有警报扫描才有）；用到的敌人组各自的设置一组。
    const browserGroups: FieldBrowserGroup[] = [
        {id: 'behind', label: t('mapDoorInspector.browser.behind'), hue: 'enemy'},
        ...(alarmWaves ? [{id: 'alarmWaves', label: t('mapInspector.objectRow.door.alarmWaves'), hue: 'behavior' as const}] : []),
        ...(groupIds.length ? [{id: 'groups', label: t('mapDoorInspector.browser.enemyGroups'), hue: 'room' as const, count: String(groupIds.length)}] : [])
    ];
    const fields: FieldBrowserField[] = [
        {
            id: 'kind',
            group: 'behind',
            label: mapControlText('map-door-alarm.doorAlarm.behind'),
            flagged: kind !== 'none',
            render: () => (
                <div data-blood-door={kind}>
                    <MapField control="map-door-alarm.doorAlarm.behind" value={kind} onCommit={select} />
                    {kind === 'fake' ? <p className="map-help">{t('mapInspector.doorAlarm.fakeHelp')}</p> : null}
                </div>
            )
        },
        ...(shown
            ? [
                  {
                      id: 'front',
                      group: 'behind',
                      label: mapControlText('map-door-alarm.bloodDoorFront'),
                      flagged: !!blood.front,
                      render: () => (
                          <EnemyGroupPicker
                              label={mapControlText('map-door-alarm.bloodDoorFront')}
                              none={t('mapDoorInspector.bloodDoorNoGroup')}
                              view={view}
                              data={data}
                              groups={groups}
                              labels={labels}
                              value={blood.front ?? 0}
                              mutate={mutate}
                              apply={(draft, id) => write(draft, {enabled: true, front: id || null, area: blood.area})}
                          />
                      )
                  },
                  {
                      id: 'area',
                      group: 'behind',
                      label: mapControlText('map-door-alarm.bloodDoorArea'),
                      flagged: !!blood.area,
                      render: () => (
                          <EnemyGroupPicker
                              label={mapControlText('map-door-alarm.bloodDoorArea')}
                              none={t('mapDoorInspector.bloodDoorNoGroup')}
                              view={view}
                              data={data}
                              groups={groups}
                              labels={labels}
                              value={blood.area?.group ?? 0}
                              mutate={mutate}
                              apply={(draft, id) =>
                                  write(draft, {enabled: true, front: blood.front, area: id ? {group: id, count: blood.area?.count ?? 1} : null})
                              }
                          />
                      )
                  },
                  ...(blood.area
                      ? [
                            {
                                id: 'areaCount',
                                group: 'behind',
                                label: mapControlText('map-door-alarm.bloodDoorAreaCount'),
                                flagged: true,
                                render: () => (
                                    <MapField
                                        control="map-door-alarm.bloodDoorAreaCount"
                                        value={blood.area!.count}
                                        onCommit={count => commit({enabled: true, front: blood.front, area: {group: blood.area!.group, count}})}
                                    />
                                )
                            }
                        ]
                      : [])
              ]
            : []),
        ...(alarmWaves
            ? [{id: 'alarmWaves', group: 'alarmWaves', label: t('mapInspector.objectRow.door.alarmWaves'), wide: true, render: () => <>{alarmWaves}</>}]
            : []),
        ...groupIds.map(
            (id): FieldBrowserField => ({
                id: 'group' + id,
                group: 'groups',
                label: groupLabel(id),
                wide: true,
                render: () => (
                    <EnemyGroupSettings
                        game={view}
                        data={data}
                        group={blockFor(view, data, 'EnemyGroup', id)!}
                        label={groupLabel(id)}
                        edit={update => editGroup(id, update)}
                    />
                )
            })
        )
    ];
    return <FieldBrowser layout="scroll" groups={browserGroups} fields={fields} flaggedLabel={t('mapDoorInspector.browser.filled')} />;
}

/** 扫描分组里的警报名、HUD 只在近处显示，以及响警报时的开始 / 结束声（门的扫描和场景扫描共用）。 */
export function ScanAlarmFields({
    game,
    project,
    data,
    scan,
    mode,
    edit
}: {
    game: NativeEditingDocument;
    project?: MapProject;
    data: NativeGameData;
    scan: NativeDataBlock;
    mode: Exclude<DoorScanMode, 'none'>;
    edit: (update: (row: NativeDataBlock) => void) => boolean;
}) {
    return (
        <>
            <MapNativeTextField
                control="map-door-alarm.doorAlarm.alarmName"
                value={scan.PublicAlarmName}
                view={game}
                data={data}
                project={project}
                onCommit={value =>
                    edit(row => {
                        row.PublicAlarmName = value;
                    })
                }
            />
            <MapField
                control="map-door-alarm.scanHudNearOnly"
                value={scan.OnlyShowHUDWhenPlayerIsClose === true}
                onCommit={value =>
                    edit(row => {
                        row.OnlyShowHUDWhenPlayerIsClose = value;
                    })
                }
            />
            {mode === 'alarm' || mode === 'error' ? (
                <section className="grid gap-1" data-door-alarm-sound="">
                    <MapAudioField
                        label={mapControlText('map-door-alarm.mapInspector.doorAlarm.soundStart')}
                        purpose="sound"
                        value={nativeNumber(scan.AlarmSoundStart) ?? 0}
                        onChange={id =>
                            edit(row => {
                                row.AlarmSoundStart = id;
                            })
                        }
                    />
                    <MapAudioField
                        label={mapControlText('map-door-alarm.mapInspector.doorAlarm.soundStop')}
                        purpose="sound"
                        value={nativeNumber(scan.AlarmSoundStop) ?? 0}
                        onChange={id =>
                            edit(row => {
                                row.AlarmSoundStop = id;
                            })
                        }
                    />
                    <p className="map-help">{t('mapInspector.doorAlarm.soundHelp')}</p>
                </section>
            ) : null}
        </>
    );
}

/** 扫描圈放在哪：原版在区域里按距离随机挑点，或用区域里预先摆好的固定扫描点（只有部分房间有，未实测）。
 *  随机与固定是门后区域的字段，两种扫描都能选；随机挑点的两个距离写在扫描块上，只有自定义扫描（给了 `scan` 与 `edit`）能改。 */
function ScanPlacement({
    scan,
    zone,
    edit,
    editZone
}: {
    scan?: NativeDataBlock;
    zone: NativeBlock;
    edit?: (update: (row: NativeDataBlock) => void) => boolean;
    editZone: (update: (zone: NativeBlock) => void) => boolean;
}) {
    const mode = zone.UseStaticBioscanPointsInZone === true ? 'static' : 'random';
    return (
        <section className="map-panel-section" data-scan-placement={mode}>
            <MapField
                control="map-door-alarm.doorAlarm.where"
                value={mode}
                onCommit={value =>
                    editZone(row => {
                        row.UseStaticBioscanPointsInZone = value === 'static';
                    })
                }
            />
            {mode === 'random' && scan && edit ? (
                <div className="map-field-pair">
                    <MapField
                        control="map-door-alarm.doorAlarm.fromDoor"
                        value={nativeNumber(scan.WantedDistanceFromStartPos) ?? 0}
                        onCommit={value =>
                            edit(row => {
                                row.UseRandomPositions = true;
                                row.WantedDistanceFromStartPos = value;
                            })
                        }
                    />
                    <MapField
                        control="map-door-alarm.doorAlarm.between"
                        value={nativeNumber(scan.WantedDistanceBetweenPuzzleComponents) ?? 0}
                        onCommit={value =>
                            edit(row => {
                                row.UseRandomPositions = true;
                                row.WantedDistanceBetweenPuzzleComponents = value;
                            })
                        }
                    />
                </div>
            ) : mode === 'static' ? (
                <p className="map-help">{t('mapInspector.doorAlarm.staticUnverified')}</p>
            ) : null}
        </section>
    );
}

/** 错误警报：扫完也不停，要在某台终端上关掉。这台终端是门后区域或别的区域里的一台（`TurnOffAlarmOnTerminal` 与 `TerminalPuzzleZone`）。 */
function AlarmShutoff({
    project,
    view,
    data,
    layoutId,
    zoneIndex,
    zone,
    mutate
}: {
    project: MapProject;
    view: NativeEditingDocument;
    data: NativeGameData;
    layoutId: number;
    zoneIndex: number;
    zone: NativeBlock;
    mutate: NativeMutate;
}) {
    const enabled = zone.TurnOffAlarmOnTerminal === true,
        target = nativeObject(zone.TerminalPuzzleZone);
    const layoutKey = Object.entries(view.bindings.layouts).find(([, row]) => row.id === layoutId)?.[0];
    const layout = blockFor(view, data, 'LevelLayout', layoutId);
    const choices: Choice[] = Object.entries(view.bindings.zones)
        .filter(([, row]) => row.layoutId === layoutKey)
        .flatMap(([id, row]) => {
            const block = nativeObjects(layout?.Zones).find(item => item.authorId === id),
                count = nativeObjects(block?.TerminalPlacements).length;
            if (!count || block?.ForbidTerminalsInZone === true) return [];
            return [
                {value: `${row.index}:any`, label: t('mapShell.terminal.anyTerminalIn', {zone: zoneTitle(project, id)}), group: zoneTitle(project, id)},
                ...Array.from(
                    {length: count},
                    (_, index): Choice => ({
                        value: `${row.index}:${index}`,
                        label: t('mapShell.terminal.terminalIn', {zone: zoneTitle(project, id), n: index + 1}),
                        group: zoneTitle(project, id)
                    })
                )
            ];
        });
    const value =
        enabled && target
            ? `${nativeNumber(target.LocalIndex) ?? 0}:${nativeNumber(target.SeedType) === 0 ? (nativeNumber(target.TerminalIndex) ?? 0) : 'any'}`
            : '';
    const commit = (next: string) =>
        mutate(draft =>
            editDoorZone(draft, data, layoutId, zoneIndex, row => {
                const [local, terminal] = next.split(':');
                row.TurnOffAlarmOnTerminal = true;
                row.TerminalPuzzleZone =
                    terminal === 'any'
                        ? {LocalIndex: Number(local), SeedType: 2, TerminalIndex: 0, StaticSeed: 0}
                        : {LocalIndex: Number(local), SeedType: 0, TerminalIndex: Number(terminal), StaticSeed: 0};
            })
        );
    return (
        <div className="grid gap-1" data-alarm-shutoff={enabled ? 'on' : 'off'}>
            <MapField
                control="map-door-alarm.doorAlarm.shutoff"
                value={value}
                choices={[{value: '', label: t('mapInspector.doorAlarm.shutoffNone')}, ...choices]}
                popupClassName="map-spawn-select"
                onCommit={next => {
                    if (next) commit(next);
                    else
                        mutate(draft =>
                            editDoorZone(draft, data, layoutId, zoneIndex, row => {
                                row.TurnOffAlarmOnTerminal = false;
                            })
                        );
                }}
            />
            {!enabled ? (
                <p role="alert" className="map-help">
                    {t('mapInspector.doorAlarm.shutoffMissing')}
                </p>
            ) : null}
            {!choices.length ? <p className="map-help">{t('mapInspector.doorAlarm.shutoffNoTerminal')}</p> : null}
        </div>
    );
}
