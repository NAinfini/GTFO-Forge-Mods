import {mapGroupProps, mapControlsIn, mapControlProps} from '../../../forge/map/map-fields.ts';
import {MapField, type Choice} from './map-fields.tsx';
import {FieldHelp} from '../../../shared/ui/field-help.tsx';
/** 目标进程事件：电梯落地、目标激活、目标完成去撤离时各发生什么，以及反应堆每一波、HSU 激活、计时终端每一轮的效果。
 *
 *  两个阶段各有自己的敌人波次、效果与扫描；每一波写成玩家认得的敌人组合与刷怪节奏，效果走和门、终端
 *  同一套效果编辑器。所有改动都写回这个目标自己的原生数据块，不另存一份。 */
import {useMemo, type ReactNode} from 'react';
import {Plus, Trash2} from 'lucide-react';
import {t} from '../../../shared/i18n/i18n.ts';
import {openDialog} from '../../../shared/ui/dialog-host.tsx';
import {DialogShellBody} from '../../../shared/editor/dialog-shell.tsx';
import {effectDialogClass} from './map-zone-event-dialog.tsx';
import {notify} from '../../../shared/ui/toast.tsx';
import {IconButton} from '../../../shared/ui/button.tsx';
import {blockFor} from '../../../forge/map/map-native-lookup.ts';
import {nativeNumber, nativeObjects, nativeString} from '../../../forge/map/map-native-values.ts';
import {type NativeDataBlock, type NativeEditingDocument, type NativeGameData} from '../../../forge/map/map-native-types.ts';
import {controlEffectGroups, controlEvents, type ControlEventOptions, type EffectMember} from '../../../forge/map/map-native-commands.ts';
import {openersByDoor} from '../../../forge/map/map-door-openers.ts';
import type {ResolvedObjectiveContext} from '../../../forge/map/map-native-objective-context.ts';
import {objectiveEventTriggers} from '../../../forge/map/map-native-objective.ts';
import {reactorIssues, reactorTotalSeconds} from '../../../forge/map/map-reactor.ts';
import {reactorWaveEventText, setReactorWaveEventText} from '../../../forge/map/map-objective-rounds.ts';
import {appendReactorRound, removeReactorRoundWaves, writeHostWaves, writeNativeWaveList} from '../../../forge/map/map-waves.ts';
import {
    type MapWaveHost,
    reactorWaveListHosts,
    storedWaveHost,
    waveListHosts,
    waveListNativeRows,
    type WaveListHost
} from '../../../forge/map/map-wave-data.ts';
import {HostWaveList, waveSummary} from '../level/map-wave-list.tsx';
import {assignObjectiveWaves, nativeWavePickerRows, resolveWavePickerIds, wavePickerRows} from '../../../forge/map/map-wave-picker.ts';
import type {MapProject, NativeBlock} from '../../../forge/map/map-types.ts';
import {MapFieldHeading} from '../map-info.tsx';
import {ObjectivePhaseCount} from './map-objective-phase-count.tsx';
import {Tabs, TabsContent, TabsList, TabsTrigger} from '../../../shared/ui/tabs.tsx';
import {PanelSection} from '../../../shared/ui/panel-section.tsx';
import {PropertyRow, PropertyText} from '../../../shared/ui/property-row.tsx';
import {MapSavedEffects, WaveIntelField} from './map-effect-fields.tsx';
import {TerminalCommandEditor} from './map-native-zone.tsx';
import {populationTitle} from '../map-wave-makeup.tsx';
import {wavePlanText} from './map-scout-panel.tsx';
import {editObjective} from '../level/map-startup-panel.tsx';
import {OwnedFogField} from '../environment/map-owned-fog.tsx';
import type {NativeEdit, NativeMutate} from './map-native-editor-model.ts';
import {ObjectiveScanFlow} from './map-objective-scan-flow.tsx';
import type {ObjectiveScanField} from '../../../forge/map/map-scan-coverage.ts';
import type {MapState} from '../state/map-state.ts';
import {errorMessage} from '../../../forge/json.ts';

type Phase = 'activate' | 'exit';
type EventPath = (string | number)[];
const waveKey = {activate: 'WavesOnActivate', exit: 'WavesOnGotoWin'} as const;
const eventKey = {activate: 'EventsOnActivate', exit: 'EventsOnGotoWin'} as const;
/** 反应堆一波里效果的三个时机：游戏按事件的 `Trigger` 分别在预热开始、敌潮开始、验证完成时执行。 */
const reactorTimings = [
    [1, 'reactorEffectsWarmup'],
    [2, 'reactorEffectsWave'],
    [3, 'reactorEffectsDone']
] as const;
/** 定时终端序列每一轮的三个时机：开始、完成、失败。 */
const timedPhases = [
    ['TimedTerminalSequence_EventsOnSequenceStart', 'timedRoundStart'],
    ['TimedTerminalSequence_EventsOnSequenceDone', 'timedRoundDone'],
    ['TimedTerminalSequence_EventsOnSequenceFail', 'timedRoundFail']
] as const;
const ts = (key: string, params?: Record<string, unknown>) => t('mapShell.' + key, params as never);

interface EventsProps {
    store?: MapState;
    project: MapProject;
    game: NativeEditingDocument;
    data: NativeGameData;
    objective: NativeBlock;
    resolved: ResolvedObjectiveContext;
    mutate: NativeMutate;
    signal: AbortSignal;
    /** 效果编辑器认不出的原版事件：交给属性面板按单条事件编辑。 */
    inspect?: (path: EventPath) => void;
}

/** 一个阶段（开始时 / 完成后）的波次、效果、扫描与雾：页签已经写明是哪个阶段，这里只放内容。 */
function ObjectiveEventsEditor(props: EventsProps & {objectiveId: number; phase: Phase}) {
    const {game, data, objective, objectiveId, phase, mutate} = props;
    const edit = (change: (row: NativeDataBlock) => void) => mutate(draft => editObjective(draft, data, objectiveId, change));
    const scan = (field: Exclude<ObjectiveScanField, 'ChainedPuzzleAtExit'>) => (
        <ObjectiveScanFlow
            store={props.store}
            project={props.project}
            game={game}
            data={data}
            objectiveId={objectiveId}
            field={field}
            layoutId={props.resolved.layoutId}
            mutate={mutate}
            signal={props.signal}
        />
    );
    const timing = (key: string) => (
        <MapField
            control={'objective.timing.' + key}
            value={String(nativeNumber(objective[key]) ?? 0)}
            popupClassName="map-spawn-select"
            onCommit={value =>
                edit(row => {
                    row[key] = Number(value);
                })
            }
        />
    );
    const fog = nativeNumber(objective.FogTransitionDataOnGotoWin) ?? 0,
        landFog = nativeNumber(objective.FogTransitionDataOnElevatorLand) ?? 0;
    const fogField = (control: string, field: string) => (
        <ObjectiveFogField control={control} field={field} game={game} data={data} objective={objective} objectiveId={objectiveId} mutate={mutate} />
    );
    if (phase === 'activate')
        return (
            <div className="map-objective-events grid gap-3" data-objective-phase="activate">
                <section className="map-objective-group grid gap-2" data-objective-land-fog="">
                    {fogField('map-objective-events.objectiveLandFog', 'FogTransitionDataOnElevatorLand')}
                    {landFog ? (
                        <MapField
                            control="map-objective-events.objectiveLandFogDuration"
                            value={nativeNumber(objective.FogTransitionDurationOnElevatorLand) ?? 0}
                            onCommit={value =>
                                edit(row => {
                                    row.FogTransitionDurationOnElevatorLand = value;
                                })
                            }
                        />
                    ) : null}
                </section>
                <ObjectiveWaves {...props} phase="activate" />
                <ObjectiveEffects {...props} phase="activate" />
                <div className="map-objective-fields">
                    {scan('ChainedPuzzleToActive')}
                    {scan('ChainedPuzzleMidObjective')}
                </div>
            </div>
        );
    // 完成后按玩家经历的先后排成一列：敌人、雾、撤离扫描，最后是其他效果。
    return (
        <div className="map-objective-events grid gap-3" data-objective-phase="exit">
            <section className="map-objective-group grid gap-2" data-objective-exit-fog="">
                {fogField('map-objective-events.objectiveExitFog', 'FogTransitionDataOnGotoWin')}
                {fog ? (
                    <MapField
                        control="map-objective-events.objectiveExitFogDuration"
                        value={nativeNumber(objective.FogTransitionDurationOnGotoWin) ?? 0}
                        onCommit={value =>
                            edit(row => {
                                row.FogTransitionDurationOnGotoWin = value;
                            })
                        }
                    />
                ) : null}
            </section>
            {/* 撤离扫描固定是原版撤离扫描，不换成警报扫描；作者要的是扫描时刷哪些敌人（原版 WavesOnGotoWin，时机由 WaveOnGotoWinTrigger 定）。
            出处：catalog/native/native-schema.json 中 WardenObjective.WavesOnGotoWin 是 GenericEnemyWaveData 列表，WaveOnGotoWinTrigger 的枚举
            eRetrieveExitWaveTrigger 为 OnObjectiveCompleted=0、WhenExitScanMakesProgress=1；catalog/gameplay-ledger/vanilla-level.json 记同名字段。 */}
            <section className="map-objective-group grid gap-2" data-objective-exit-scan="">
                <header className="flex items-center gap-1">
                    <h4 className="m-0 text-ui-sm font-semibold">{t('mapInspector.objectiveScanExit')}</h4>
                    {nativeNumber(objective.ChainedPuzzleAtExit) ? (
                        <FieldHelp
                            text={t(
                                'mapExtraction.exitScanNote' +
                                    {point: 'Point', room: 'Room', elevator: 'Elevator'}[props.project.extraction?.kind ?? 'elevator']
                            )}
                        />
                    ) : null}
                </header>
                {nativeNumber(objective.ChainedPuzzleAtExit) ? (
                    <MapField
                        control="map-objective-events.objectiveScanExitSpeed"
                        value={nativeNumber(objective.ChainedPuzzleAtExitScanSpeedMultiplier) ?? 1}
                        onCommit={value =>
                            edit(row => {
                                row.ChainedPuzzleAtExitScanSpeedMultiplier = value;
                            })
                        }
                    />
                ) : null}
                <div className="grid gap-2" data-objective-exit-enemies="">
                    <MapField
                        control="map-objective-events.objectiveExitStopWaves"
                        value={objective.StopAllWavesBeforeGotoWin === true}
                        onCommit={value =>
                            edit(row => {
                                row.StopAllWavesBeforeGotoWin = value;
                            })
                        }
                    />
                    <ObjectiveWaves {...props} phase="exit" timing={timing('WaveOnGotoWinTrigger')} label={t('mapInspector.objectiveExitSection.enemies')} />
                </div>
            </section>
            <ObjectiveEffects {...props} phase="exit" timing={timing('EventsOnGotoWinTrigger')} />
        </div>
    );
}

interface PhaseProps extends EventsProps {
    objectiveId: number;
    phase: Phase;
    timing?: ReactNode;
    label?: string;
}

/** 原版或本关以前写下、不在这一串里的波次行：说清是什么，可以移除；要改就从清单里挑波次放进上面那一串。 */
function OtherWaveRows({
    store,
    project,
    game,
    data,
    rows,
    host,
    mutate
}: {
    store?: MapState;
    project: MapProject;
    game: NativeEditingDocument;
    data: NativeGameData;
    rows: WaveListHost[];
    host: MapWaveHost;
    mutate: NativeMutate;
}) {
    if (!rows.length) return null;
    return (
        <div className="grid gap-1" data-objective-other-waves="">
            {rows.map(({index, host: target, row, authored}, at) => {
                const waves = authored ? wavePickerRows(project, game, data, target) : nativeWavePickerRows(target, [row]);
                const assign = (draft: NativeEditingDocument, edited: MapProject, ids: string[]) =>
                    editObjective(draft, data, host.id, () => {
                        const resolved = resolveWavePickerIds(edited, draft, data, waves, ids);
                        if (authored) writeHostWaves(edited, draft, data, target, resolved);
                        else writeNativeWaveList(edited, draft, data, target, row, resolved);
                    });
                return (
                    <HostWaveList
                        key={nativeString(row.authorId) ?? index}
                        store={store}
                        project={project}
                        game={game}
                        data={data}
                        host={target}
                        waves={waves}
                        mutate={mutate}
                        assign={assign}
                        label={t('mapInspector.objectiveWaveTitle', {n: at + 2})}
                        onChange={ids => mutate((draft, edited) => assign(draft, edited, ids))}
                        data-objective-other-wave={String(index)}
                    />
                );
            })}
        </div>
    );
}

/** 一个阶段的敌人波次：从波次清单里挑一串，按顺序刷；整串共用一个开始时间、刷怪距离和是否响警报。 */
function ObjectiveWaves({store, project, game, data, objective, objectiveId, phase, timing, label, mutate}: PhaseProps) {
    const key = waveKey[phase],
        rows = nativeObjects(objective[key]);
    const lists = waveListHosts(project, game, {kind: 'objective', type: 'WardenObjective', id: objectiveId, field: key}, rows);
    const selected = lists.find(row => row.authored) ?? lists[0],
        host: MapWaveHost = selected?.host ?? {kind: 'objective', type: 'WardenObjective', id: objectiveId, field: key, index: 0};
    const first = selected?.row,
        authored = selected?.authored === true;
    const waves = authored ? wavePickerRows(project, game, data, host) : first ? nativeWavePickerRows(host, [first]) : [];
    const others = lists.filter(row => row !== selected),
        delay = host.delay ?? nativeNumber(first?.SpawnDelay) ?? 0;
    const assign = (draft: NativeEditingDocument, edited: MapProject, ids: string[], patch: {delay?: number} = {}) =>
        assignObjectiveWaves(edited, draft, data, objectiveId, key, ids, patch);

    const writeList = (ids: string[], patch: {delay?: number} = {}) => mutate((draft, edited) => assign(draft, edited, ids, patch));
    // 距离与警报写在这一串展开出来的每一行上（重展开时照第一行抄）。
    const setRows = (field: string, value: unknown) =>
        mutate(draft =>
            editObjective(draft, data, objectiveId, row => {
                const selected = waveListNativeRows(storedWaveHost(draft, host), nativeObjects(row[key]), !authored, authored);
                if (!selected.length) throw Error(t('map.changedProject'));
                for (const entry of selected) entry[field] = value as never;
            })
        );
    return (
        <section className="map-objective-group" data-objective-waves={phase}>
            <HostWaveList
                store={store}
                project={project}
                game={game}
                data={data}
                host={host}
                waves={waves}
                mutate={mutate}
                label={label ?? t('mapInspector.objectiveWaves')}
                assign={assign}
                onChange={ids => writeList(ids)}
                data-objective-wave-list={phase}
            />
            {waves.length ? (
                <div className="map-objective-fields">
                    <MapField
                        control="map-objective-events.objectiveWaveDelay"
                        value={delay}
                        onCommit={value =>
                            writeList(
                                waves.map(wave => wave.id),
                                {delay: value}
                            )
                        }
                    />
                    <MapField
                        control="map-objective-events.objectiveWaveDistance"
                        value={nativeNumber(first?.AreaDistance) ?? 2}
                        onCommit={value => setRows('AreaDistance', value)}
                    />
                    <MapField
                        control="map-objective-events.objectiveWaveAlarm"
                        value={first?.TriggerAlarm === true}
                        onCommit={value => setRows('TriggerAlarm', value)}
                    />
                    <WaveIntelField game={game} data={data} value={first?.IntelMessage ?? 0} onChange={value => setRows('IntelMessage', value)} />
                </div>
            ) : null}
            <OtherWaveRows store={store} project={project} game={game} data={data} rows={others} host={host} mutate={mutate} />
            {rows.length && timing ? timing : null}
        </section>
    );
}

/** 一个阶段的效果：已有效果逐条列出可改可删，新加走和门、终端同一个效果编辑器。 */
function ObjectiveEffects({phase, objective, ...props}: PhaseProps) {
    const key = eventKey[phase],
        events = nativeObjects(objective[key]);
    // 游戏按阶段筛选目标事件：新效果带上本表的阶段，否则写成 0 的事件永远不会执行。
    return (
        <EffectList
            {...props}
            title={t('mapInspector.objectiveEffects')}
            label={phaseName(phase === 'activate' ? 'start' : 'done')}
            trigger={key}
            events={events}
            paths={events.map((_, index) => [key, index])}
            attr={phase}
            stamp={event => ({...event, Trigger: objectiveEventTriggers[key]})}
            write={(row, change) => {
                row[key] = change(nativeObjects(row[key]));
            }}
        />
    );
}

interface EffectListProps extends Omit<EventsProps, 'objective'> {
    objectiveId: number;
    title: string;
    /** 弹窗标题里的时机，例如“目标激活时”。 */
    label: string;
    /** 效果编辑器的时机键：只用来给新效果分组，不决定写到哪里。 */
    trigger: string;
    events: NativeBlock[];
    /** 每条效果在目标数据块里的位置，给单条原版事件定位用。 */
    paths: EventPath[];
    write: (objective: NativeDataBlock, change: (rows: NativeBlock[]) => NativeBlock[]) => void;
    /** 新效果写进去之前的最后一步，例如反应堆效果补上它的时机。 */
    stamp?: (event: NativeBlock) => NativeBlock;
    attr: string;
    timing?: ReactNode;
    empty?: string;
}
/** 一列效果：已有效果逐条可改可删，新加走和门、终端同一个效果编辑器；所有写入都落在目标自己的数据块里。 */
function EffectList({
    project,
    game,
    data,
    resolved,
    mutate,
    signal,
    inspect,
    objectiveId,
    title,
    label,
    trigger,
    events,
    paths,
    write,
    stamp,
    attr,
    timing,
    empty
}: EffectListProps) {
    const append = (draft: NativeEditingDocument, edited: MapProject | undefined, rows: NativeBlock[], options: Parameters<typeof controlEvents>[3]) => [
        ...rows,
        ...controlEvents(draft, data, resolved.layoutId, {...options, layer: resolved.layer, project: edited}).map(event => (stamp ? stamp(event) : event))
    ];
    const commit = (draft: NativeEditingDocument, change: (rows: NativeBlock[]) => NativeBlock[]) =>
        editObjective(draft, data, objectiveId, row => write(row, change));
    const replace =
        (member: EffectMember, value: ControlEventOptions | null): NativeEdit =>
        (draft, edited) => {
            const additions = value ? append(draft, edited, [], value) : [];
            commit(draft, rows => [...rows.filter((event, index) => !member(event, index)), ...additions]);
        };
    const add = () =>
        void openDialog(
            signal,
            finish => (
                <DialogShellBody title={t('mapInspector.objectiveEffectAddTitle', {phase: label})} flush>
                    <TerminalCommandEditor
                        project={project}
                        game={game}
                        data={data}
                        layoutId={resolved.layoutId}
                        layout={resolved.layout}
                        state={{}}
                        onCancel={() => finish(null)}
                        scope={{
                            zoneIndex: 0,
                            triggers: [trigger],
                            triggerRows: [[trigger, label]],
                            add: (draft, options) => commit(draft, rows => append(draft, options.project, rows, options))
                        }}
                        run={task => {
                            try {
                                task();
                            } catch (error) {
                                notify(errorMessage(error));
                            }
                        }}
                        mutate={operation => {
                            const ok = mutate(operation);
                            if (ok) finish(null);
                            return ok;
                        }}
                    />
                </DialogShellBody>
            ),
            {size: 'lg', className: effectDialogClass}
        );
    return (
        <section className="map-objective-group" data-objective-effects={attr}>
            <header>
                <MapFieldHeading title={title} help={ts('effectListHelp')} />
                <IconButton size="icon-sm" className="text-accent-ink" label={ts('addEffect')} icon={<Plus />} onClick={add} data-objective-effect-add={attr} />
            </header>
            {events.length ? (
                <MapSavedEffects
                    project={project}
                    game={game}
                    data={data}
                    layoutId={resolved.layoutId}
                    events={events}
                    waves={{type: 'WardenObjective', id: objectiveId, mutate}}
                    onInspect={inspect ? index => inspect(paths[index]) : undefined}
                    onReplace={(member, value) => mutate(replace(member, value))}
                    write={replace}
                />
            ) : (
                <p className="map-help">{empty ?? t('mapInspector.objectiveEffectsEmpty')}</p>
            )}
            {events.length && timing ? timing : null}
        </section>
    );
}

/** 目标激活时的扫描与警报波次：在目标主设置页内联显示，便于 HSU 等目标直接配置扫描点和警报。 */
export function ObjectiveActivationSettings(props: Omit<EventsProps, 'signal'> & {store: MapState; signal?: AbortSignal}) {
    const objectiveId = nativeNumber(props.resolved.reference?.DataBlockId);
    if (objectiveId === undefined) return null;
    const signal = props.signal ?? props.store.signal;
    return (
        <div className="grid min-w-0 gap-3" data-objective-activation-inline="">
            <ObjectiveScanFlow
                store={props.store}
                project={props.project}
                game={props.game}
                data={props.data}
                objectiveId={objectiveId}
                field="ChainedPuzzleToActive"
                layoutId={props.resolved.layoutId}
                mutate={props.mutate}
                signal={signal}
            />
            <ObjectiveWaves {...props} signal={signal} objectiveId={objectiveId} phase="activate" label={t('mapShell.objectivePhaseActivate')} />
        </div>
    );
}

/** 目标宿主的“当……时”：一排时机页签——电梯落地、开始时、完成后，加上这种任务自己才有的时机（反应堆每一波、
 *  激活 HSU 时、计时终端每一轮）。页签上的数字是这一时机已经安排的波次与效果条数。都写回这个目标自己的原生数据块。 */
export function ObjectiveHostEvents(props: EventsProps) {
    const {resolved, objective} = props,
        objectiveId = nativeNumber(resolved.reference?.DataBlockId),
        type = nativeNumber(objective.Type);
    if (objectiveId === undefined) return <p className="map-help">{ts('startupObjectiveUnavailable')}</p>;
    const landing = nativeObjects(objective.EventsOnElevatorLand),
        hsu = nativeObjects(objective.ActivateHSU_Events);
    // 页签上的数字数作者看得见的条目：一串波次里的每条波次、每个效果各算一条（不数展开出来的原生行）。
    const {project, game, data} = props;
    const effects = (rows: readonly NativeBlock[]) => controlEffectGroups(rows, game, data, project).length;
    const waveEntries = (field: 'WavesOnActivate' | 'WavesOnGotoWin') =>
        waveListHosts(project, game, {kind: 'objective', type: 'WardenObjective', id: objectiveId, field}, nativeObjects(objective[field])).reduce(
            (sum, list) => sum + (list.authored ? wavePickerRows(project, game, data, list.host).length : 1),
            0
        );
    const nested = (key: string) =>
        Array.isArray(objective[key])
            ? objective[key].reduce((sum: number, group) => sum + (Array.isArray(group) ? effects(group as NativeBlock[]) : 0), 0)
            : 0;
    const phases: {id: string; label: string; count: number; content: ReactNode}[] = [
        {
            id: 'landing',
            label: phaseName('landing'),
            count: effects(landing),
            content: (
                <EffectList
                    {...props}
                    objectiveId={objectiveId}
                    title={t('mapInspector.objectiveEffects')}
                    label={phaseName('landing')}
                    trigger="EventsOnElevatorLand"
                    events={landing}
                    paths={landing.map((_, index) => ['EventsOnElevatorLand', index])}
                    attr="landing"
                    write={(row, change) => {
                        row.EventsOnElevatorLand = change(nativeObjects(row.EventsOnElevatorLand));
                    }}
                />
            )
        },
        {
            id: 'start',
            label: phaseName('start'),
            count: waveEntries('WavesOnActivate') + effects(nativeObjects(objective.EventsOnActivate)),
            content: <ObjectiveEventsEditor {...props} objectiveId={objectiveId} phase="activate" />
        },
        {
            id: 'done',
            label: phaseName('done'),
            count: waveEntries('WavesOnGotoWin') + effects(nativeObjects(objective.EventsOnGotoWin)),
            content: <ObjectiveEventsEditor {...props} objectiveId={objectiveId} phase="exit" />
        },
        ...(type === 1 || type === 2
            ? [
                  {
                      id: 'reactor',
                      label: phaseName('reactor'),
                      count: nativeObjects(objective.ReactorWaves).reduce((sum, wave) => sum + effects(nativeObjects(wave.Events)), 0),
                      content: <ReactorWaveEvents {...props} objectiveId={objectiveId} />
                  }
              ]
            : []),
        ...(type === 10
            ? [
                  {
                      id: 'hsu',
                      label: phaseName('hsu'),
                      count: effects(hsu),
                      content: (
                          <EffectList
                              {...props}
                              objectiveId={objectiveId}
                              title={t('mapInspector.hsuActivationEffects')}
                              label={t('mapInspector.hsuActivationEffects')}
                              trigger="ActivateHSU_Events"
                              events={hsu}
                              paths={hsu.map((_, index) => ['ActivateHSU_Events', index])}
                              attr="hsu"
                              write={(row, change) => {
                                  row.ActivateHSU_Events = change(nativeObjects(row.ActivateHSU_Events));
                              }}
                          />
                      )
                  }
              ]
            : []),
        ...(type === 15
            ? [
                  {
                      id: 'rounds',
                      label: phaseName('rounds'),
                      count: timedPhases.reduce((sum, [key]) => sum + nested(key), 0),
                      content: <TimedRounds {...props} objectiveId={objectiveId} />
                  }
              ]
            : [])
    ];
    return (
        <Tabs size="sm" defaultValue="start" data-objective-phases="">
            <TabsList aria-label={t('mapNativeObjectiveUi.phase.label')}>
                {phases.map(phase => (
                    <TabsTrigger key={phase.id} value={phase.id} data-objective-phase-tab={phase.id}>
                        {phase.label}
                        <ObjectivePhaseCount count={phase.count} />
                    </TabsTrigger>
                ))}
            </TabsList>
            {phases.map(phase => (
                <TabsContent key={phase.id} value={phase.id}>
                    {phase.content}
                </TabsContent>
            ))}
        </Tabs>
    );
}
const phaseName = (id: string) => t('mapNativeObjectiveUi.phase.' + id);

/** 反应堆整段的开关：三个亮灯时刻与“完成后不结束目标”，勾选即写回。 */
export function ReactorOptions({data, objective, resolved, mutate}: Pick<EventsProps, 'data' | 'objective' | 'resolved' | 'mutate'>) {
    const objectiveId = nativeNumber(resolved.reference?.DataBlockId);
    if (objectiveId === undefined) return <p className="map-help">{ts('startupObjectiveUnavailable')}</p>;
    return (
        <section className="map-objective-group">
            <div className="map-objective-fields" data-reactor-options="">
                {mapControlsIn('reactor.options').map(control => (
                    <MapField
                        key={control.key}
                        control={control.key}
                        value={objective[control.path!] === true}
                        onCommit={value =>
                            mutate(draft =>
                                editObjective(draft, data, objectiveId, row => {
                                    row[control.path!] = value;
                                })
                            )
                        }
                    />
                ))}
            </div>
        </section>
    );
}

/** 反应堆的波次页：每一波的时长、验证码与敌人；各波上的效果在“当……时”。 */
export function ReactorWaveSettings(props: EventsProps & {zoneName: (index: number) => string}) {
    const objectiveId = nativeNumber(props.resolved.reference?.DataBlockId);
    if (objectiveId === undefined) return <p className="map-help">{ts('startupObjectiveUnavailable')}</p>;
    return <ReactorWaves {...props} objectiveId={objectiveId} />;
}

/** 计时终端序列：每一轮各有开始、完成、失败三列效果，轮数跟着目标设置里的轮数走。 */
function TimedRounds(props: EventsProps & {objectiveId: number}) {
    const {objective} = props;
    const rounds = Math.max(
        nativeNumber(objective.TimedTerminalSequence_NumberOfRounds) ?? 0,
        ...timedPhases.map(([key]) => (Array.isArray(objective[key]) ? objective[key].length : 0))
    );
    const roundEvents = (key: string, round: number): NativeBlock[] => {
        const groups = objective[key];
        return Array.isArray(groups) && Array.isArray(groups[round]) ? nativeObjects(groups[round] as NativeBlock[]) : [];
    };
    const writeRound = (row: NativeDataBlock, key: string, round: number, change: (rows: NativeBlock[]) => NativeBlock[]) => {
        const groups = Array.isArray(row[key]) ? [...(row[key] as NativeBlock[][])] : [];
        while (groups.length <= round) groups.push([]);
        groups[round] = change(nativeObjects(groups[round]));
        row[key] = groups;
    };
    if (!rounds) return <p className="map-help">{t('mapInspector.timedRoundsEmpty')}</p>;
    return (
        <ol className="map-objective-waves">
            {Array.from({length: rounds}, (_, round) => (
                <li key={round} className="map-objective-wave" data-timed-round={round}>
                    <header>
                        <strong>{t('mapInspector.timedRoundTitle', {n: round + 1})}</strong>
                    </header>
                    {timedPhases.map(([key, label]) => {
                        const events = roundEvents(key, round);
                        return (
                            <EffectList
                                key={key}
                                {...props}
                                title={ts(label)}
                                label={t('mapInspector.timedRoundTitle', {n: round + 1}) + ' · ' + ts(label)}
                                trigger={key}
                                events={events}
                                paths={events.map((_, index) => [key, round, index])}
                                attr={`${key}:${round}`}
                                write={(row, change) => writeRound(row, key, round, change)}
                            />
                        );
                    })}
                </li>
            ))}
        </ol>
    );
}

/** 反应堆波次写成一份终端日志草稿：一共几波，每波来什么敌人、来多少、在哪刷，验证码在哪看。作者放进终端日志后再改写。 */
export function reactorBrief(game: NativeEditingDocument, data: NativeGameData, objective: NativeBlock, zoneName: (index: number) => string): string {
    const waves = nativeObjects(objective.ReactorWaves);
    return [
        t('mapInspector.reactorBriefTitle', {n: waves.length}),
        ...waves.map((wave, index) =>
            [
                t('mapInspector.reactorBriefWave', {
                    n: index + 1,
                    code:
                        wave.VerifyInOtherZone === true
                            ? t('mapInspector.reactorBriefCodeZone', {zone: zoneName(nativeNumber(wave.ZoneForVerification) ?? 0)})
                            : t('mapInspector.reactorCodeScreen')
                }),
                ...nativeObjects(wave.EnemyWaves).map(group => {
                    const setting = blockFor(game, data, 'SurvivalWaveSettings', nativeNumber(group.WaveSettings) ?? 0);
                    return t('mapInspector.reactorBriefGroup', {
                        enemies: populationTitle(game, data, blockFor(game, data, 'SurvivalWavePopulation', nativeNumber(group.WavePopulation) ?? 0)),
                        amount: setting ? wavePlanText(setting) : '',
                        where: ts(nativeNumber(group.SpawnType) === 1 ? 'reactorSpawnElevator' : 'reactorSpawnNearReactor'),
                        when: Math.round((nativeNumber(group.SpawnTimeRel) ?? 0) * 100)
                    });
                })
            ].join('\n')
        )
    ].join('\n\n');
}

/** 反应堆波次：条数就是波数。每一波写清预热、敌潮与验证的时长，验证码在哪看，这一波刷哪些敌人、刷多少、在哪刷。 */
function ReactorWaves(props: EventsProps & {objectiveId: number; zoneName: (index: number) => string}) {
    const {store, project, game, data, objective, objectiveId, resolved, mutate, zoneName} = props;
    const waves = nativeObjects(objective.ReactorWaves);
    const write = (change: (rows: NativeBlock[]) => void) =>
        mutate(draft =>
            editObjective(draft, data, objectiveId, row => {
                const rows = nativeObjects(row.ReactorWaves);
                change(rows);
                row.ReactorWaves = rows;
            })
        );
    const editWave = (index: number, change: (wave: NativeBlock) => void) =>
        write(rows => {
            const wave = rows[index];
            if (!wave) throw Error(t('map.changedProject'));
            change(wave);
        });
    const setWave = (index: number, field: string, value: unknown) =>
        editWave(index, wave => {
            wave[field] = value as never;
        });
    // 新的一波照上一波的节奏与敌人抄一份（效果不抄，验证码回到屏幕上显示）；第一波用原版反应堆常见的时长。
    const add = () => mutate((draft, edited) => editObjective(draft, data, objectiveId, () => appendReactorRound(edited, draft, objectiveId)));
    // 验证码所在区域：只列能放验证码的区域（有终端、不禁止终端），标出几台终端；游戏在其中挑一台写日志。
    const layoutZones = nativeObjects(resolved.layout?.Zones);
    const codeZones = layoutZones.flatMap(zone => {
        const index = nativeNumber(zone.LocalIndex),
            terminals = nativeObjects(zone.TerminalPlacements).length;
        return index === undefined || zone.ForbidTerminalsInZone === true || !terminals
            ? []
            : [{index, label: t('mapInspector.reactorCodeZoneOption', {zone: zoneName(index), n: terminals})}];
    });
    const codeZoneChoices = (current: number): Choice[] => [
        ...codeZones.map(row => [String(row.index), row.label] as Choice),
        ...(codeZones.some(row => row.index === current)
            ? []
            : [[String(current), t('mapInspector.reactorCodeZoneUnusable', {zone: zoneName(current)})] as Choice])
    ];
    const total = reactorTotalSeconds(objective);
    // 每一波验证码那一处的问题就地说清；导出检查读同一份规则。
    const openers = useMemo(() => openersByDoor(Object.entries(game.blocks).flatMap(([type, rows]) => rows.map(block => ({type, block})))), [game]);
    const issues = reactorIssues(objective, objectiveId, layoutZones, resolved.layer, openers);
    return (
        <PanelSection
            {...mapGroupProps('mapInspector.reactorWaves')}
            data-reactor-waves=""
            count={waves.length}
            actions={
                <IconButton
                    size="icon-sm"
                    className="text-accent-ink"
                    label={t('mapInspector.reactorWaveAdd')}
                    icon={<Plus />}
                    onClick={add}
                    data-reactor-wave-add=""
                />
            }
        >
            {waves.length ? (
                <PropertyRow label={ts('reactorRunTime')}>
                    <PropertyText>{t('mapInspector.secondsValue', {seconds: total})}</PropertyText>
                </PropertyRow>
            ) : null}
            {waves?.length ? (
                <ol className="map-objective-waves">
                    {waves.map((wave, index) => {
                        const groups = nativeObjects(wave.EnemyWaves),
                            other = wave.VerifyInOtherZone === true;
                        const lists = reactorWaveListHosts(project, game, objectiveId, index, groups),
                            selected = lists.find(row => row.authored) ?? lists[0];
                        const host: MapWaveHost = selected?.host ?? {kind: 'reactor', type: 'WardenObjective', id: objectiveId, wave: index, enemy: 0};
                        const first = selected?.row,
                            authored = selected?.authored === true,
                            others = lists.filter(row => row !== selected);
                        const listWaves = authored ? wavePickerRows(project, game, data, host) : first ? nativeWavePickerRows(host, [first]) : [];
                        const assign = (draft: NativeEditingDocument, edited: MapProject, ids: string[]) =>
                            editObjective(draft, data, objectiveId, () => {
                                const resolved = resolveWavePickerIds(edited, draft, data, listWaves, ids);
                                if (authored) writeHostWaves(edited, draft, data, host, resolved);
                                else writeNativeWaveList(edited, draft, data, host, first, resolved);
                            });
                        const writeList = (ids: string[]) => mutate((draft, edited) => assign(draft, edited, ids));
                        const setGroup = (field: string, value: unknown) =>
                            editWave(index, row => {
                                const selected = waveListNativeRows(storedWaveHost(game, host), nativeObjects(row.EnemyWaves), !authored, authored);
                                if (!selected.length) throw Error(t('map.changedProject'));
                                for (const entry of selected) entry[field] = value as never;
                            });
                        // The header and the editable list describe the same occurrences. Lowered native rows
                        // can be finite-one carriers or disabled runtime starts, not an enemy-count estimate.
                        const summary = lists
                            .flatMap(({host: groupHost, row, authored}) =>
                                authored ? wavePickerRows(project, game, data, groupHost) : nativeWavePickerRows(groupHost, [row])
                            )
                            .map(wave => waveSummary(game, data, wave, true))
                            .join(' / ');
                        return (
                            <li key={index} className="map-objective-wave" data-reactor-wave={index}>
                                <header>
                                    <strong>{t('mapInspector.objectiveWaveTitle', {n: index + 1})}</strong>
                                    <span data-reactor-wave-summary="">{summary || t('mapInspector.objectiveWaveNoEnemies')}</span>
                                    <IconButton
                                        variant="destructive-ghost"
                                        size="icon-xs"
                                        label={t('mapInspector.objectiveWaveRemove', {n: index + 1})}
                                        icon={<Trash2 />}
                                        onClick={() =>
                                            mutate((draft, edited) =>
                                                editObjective(draft, data, objectiveId, row => {
                                                    const rows = nativeObjects(row.ReactorWaves);
                                                    rows.splice(index, 1);
                                                    row.ReactorWaves = rows;
                                                    removeReactorRoundWaves(edited, draft, objectiveId, index);
                                                })
                                            )
                                        }
                                    />
                                </header>
                                <div className="map-objective-fields">
                                    <MapField
                                        control="map-objective-events.reactorWarmup"
                                        value={nativeNumber(wave.Warmup) ?? 0}
                                        onCommit={value => setWave(index, 'Warmup', value)}
                                    />
                                    <MapField
                                        control="map-objective-events.reactorWaveLength"
                                        value={nativeNumber(wave.Wave) ?? 0}
                                        onCommit={value => setWave(index, 'Wave', value)}
                                    />
                                    <MapField
                                        control="map-objective-events.reactorVerify"
                                        value={nativeNumber(wave.Verify) ?? 0}
                                        onCommit={value => setWave(index, 'Verify', value)}
                                    />
                                    <MapField
                                        control="map-objective-events.reactorWarmupFail"
                                        value={nativeNumber(wave.WarmupFail) ?? 0}
                                        onCommit={value => setWave(index, 'WarmupFail', value)}
                                    />
                                    <MapField
                                        control="map-objective-events.reactorVerifyFail"
                                        value={nativeNumber(wave.VerifyFail) ?? 0}
                                        onCommit={value => setWave(index, 'VerifyFail', value)}
                                    />
                                </div>
                                <div className="map-objective-fields">
                                    <MapField
                                        control="map-objective-events.reactorVerifyBy"
                                        value={reactorWaveEventText(wave) === undefined ? 'code' : 'event'}
                                        onCommit={value => editWave(index, row => setReactorWaveEventText(row, value === 'event' ? '' : undefined))}
                                    />
                                    {reactorWaveEventText(wave) !== undefined ? (
                                        <MapField
                                            control="map-objective-events.reactorVerifyText"
                                            value={reactorWaveEventText(wave)!}
                                            onCommit={value => editWave(index, row => setReactorWaveEventText(row, value))}
                                        />
                                    ) : null}
                                    <MapField
                                        control="map-objective-events.reactorCodeWhere"
                                        value={other ? 'terminal' : 'screen'}
                                        onCommit={value => setWave(index, 'VerifyInOtherZone', value === 'terminal')}
                                    />
                                    {other ? (
                                        <MapField
                                            control="map-objective-events.reactorCodeZone"
                                            value={String(nativeNumber(wave.ZoneForVerification) ?? 0)}
                                            choices={codeZoneChoices(nativeNumber(wave.ZoneForVerification) ?? 0)}
                                            popupClassName="map-spawn-select"
                                            onCommit={value => setWave(index, 'ZoneForVerification', Number(value))}
                                        />
                                    ) : null}
                                </div>
                                {reactorWaveEventText(wave) !== undefined ? <p className="map-help">{t('mapShell.objectiveRounds.reactorEventHelp')}</p> : null}
                                {other ? <p className="map-help">{t('mapInspector.reactorCodeTerminalUnverified')}</p> : null}
                                {issues
                                    .filter(issue => 'wave' in issue && issue.wave === index)
                                    .map(issue => (
                                        <p key={issue.code} role="alert" className="map-help" data-reactor-issue={issue.code}>
                                            {issue.code === 'reactor-verify-zone-locked'
                                                ? t('mapInspector.reactorIssueLocked', {zone: zoneName(issue.door)})
                                                : ts(issue.code === 'reactor-verify-zone-terminal' ? 'reactorIssueTerminal' : 'reactorIssueMissing')}
                                        </p>
                                    ))}
                                <section className="map-objective-group" data-reactor-enemies={index}>
                                    <HostWaveList
                                        store={store}
                                        project={project}
                                        game={game}
                                        data={data}
                                        host={host}
                                        waves={listWaves}
                                        mutate={mutate}
                                        label={mapGroupProps('mapInspector.reactorEnemies').title}
                                        assign={assign}
                                        onChange={writeList}
                                        data-reactor-wave-list={String(index)}
                                    />
                                    {listWaves.length ? (
                                        <div className="map-objective-fields">
                                            <MapField
                                                control="map-objective-events.reactorEnemyWhen"
                                                value={Math.round((nativeNumber(first?.SpawnTimeRel) ?? 0) * 100)}
                                                onCommit={value => setGroup('SpawnTimeRel', value / 100)}
                                            />
                                            <MapField
                                                control="map-objective-events.objectiveWaveDistance.2"
                                                value={nativeNumber(first?.AreaDistance) ?? 2}
                                                onCommit={value => setGroup('AreaDistance', value)}
                                            />
                                            <MapField
                                                control="map-objective-events.reactorEnemyWhere"
                                                value={String(nativeNumber(first?.SpawnType) ?? 0)}
                                                onCommit={value => setGroup('SpawnType', Number(value))}
                                            />
                                        </div>
                                    ) : null}
                                    <OtherWaveRows store={store} project={project} game={game} data={data} rows={others} host={host} mutate={mutate} />
                                </section>
                            </li>
                        );
                    })}
                </ol>
            ) : (
                <p className="map-help">{t('mapInspector.reactorWavesEmpty')}</p>
            )}
        </PanelSection>
    );
}

/** 反应堆每一波三个时机上的效果：宿主是反应堆目标，所以列在它的“当……时”，按波次分组；波数在设置里的波次页改。 */
function ReactorWaveEvents(props: EventsProps & {objectiveId: number}) {
    const waves = nativeObjects(props.objective.ReactorWaves);
    return (
        <section className="map-objective-group" data-reactor-wave-events="">
            <header>
                <MapFieldHeading {...mapGroupProps('mapInspector.reactorWaves')} />
            </header>
            {waves.length ? (
                <ol className="map-objective-waves">
                    {waves.map((wave, index) => (
                        <li key={index} className="map-objective-wave" data-reactor-wave-events={index}>
                            <header>
                                <strong>{t('mapInspector.objectiveWaveTitle', {n: index + 1})}</strong>
                            </header>
                            {reactorTimings.map(([trigger, label]) => {
                                const all = nativeObjects(wave.Events),
                                    mine = all.flatMap((event, at) => (nativeNumber(event.Trigger) === trigger ? [{event, at}] : []));
                                return (
                                    <EffectList
                                        key={trigger}
                                        {...props}
                                        title={ts(label)}
                                        label={t('mapInspector.objectiveWaveTitle', {n: index + 1}) + ' · ' + ts(label)}
                                        trigger={`ReactorWaves/${trigger}`}
                                        events={mine.map(row => row.event)}
                                        paths={mine.map(row => ['ReactorWaves', index, 'Events', row.at])}
                                        attr={`reactor:${index}:${trigger}`}
                                        empty={t('mapInspector.reactorEffectsEmpty')}
                                        stamp={event => ({...event, Trigger: trigger})}
                                        write={(row, change) => {
                                            const rows = nativeObjects(row.ReactorWaves),
                                                target = rows[index];
                                            if (!target) throw Error(t('map.changedProject'));
                                            const events = nativeObjects(target.Events);
                                            target.Events = [
                                                ...events.filter(event => nativeNumber(event.Trigger) !== trigger),
                                                ...change(events.filter(event => nativeNumber(event.Trigger) === trigger))
                                            ];
                                            row.ReactorWaves = rows;
                                        }}
                                    />
                                );
                            })}
                        </li>
                    ))}
                </ol>
            ) : (
                <p className="map-help">{t('mapInspector.reactorWavesEmpty')}</p>
            )}
        </section>
    );
}

/** 目标的一处换雾（落地、去撤离）：画廊选原版雾，可「以它为起点调整」。 */
function ObjectiveFogField({
    control,
    field,
    game,
    data,
    objective,
    objectiveId,
    mutate
}: {
    control: string;
    field: string;
    game: NativeEditingDocument;
    data: NativeGameData;
    objective: NativeBlock;
    objectiveId: number;
    mutate: NativeMutate;
}) {
    return (
        <OwnedFogField
            label={mapControlProps(control).label}
            none={{label: t('mapInspector.objectiveExitFogKeep')}}
            game={game}
            data={data}
            value={nativeNumber(objective[field]) ?? 0}
            mutate={mutate}
            write={(draft, id) =>
                editObjective(draft, data, objectiveId, row => {
                    row[field] = id;
                })
            }
        />
    );
}
