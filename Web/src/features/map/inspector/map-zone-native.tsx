import {mapControlText, mapControlsVisible} from '../../../forge/map/map-fields.ts';

import {MapField, NumberInput} from './map-fields.tsx';
import {MapNativeTextField} from './map-native-text-field.tsx';
import {editZoneGeneratorClusters} from '../../../forge/map/map-generator-clusters.ts';
/** 区域在属性面板里的原生设置：每个区域都有的区域事件（单独一栏，一张「时机 · 效果」列表）；
 *  「基本」里有敌人重生和场景扫描。重生是区域自己的原生字段，直接写 `nativeFields`；
 *  事件和场景扫描要原生视图，走 `NativeAuthoring` 的同一条写入路径。 */
import {lazy, Suspense, useContext, useRef, useState, type ReactNode} from 'react';
import {BellOff, FileText, Footprints, Hand, KeyRound, Orbit, Skull, Terminal, Trash2, Zap, type LucideIcon} from 'lucide-react';
import {t} from '../../../shared/i18n/i18n.ts';
import {Button, IconButton} from '../../../shared/ui/button.tsx';
import {PanelSection} from '../../../shared/ui/panel-section.tsx';
import {parseScanRoutePointId} from '../../../forge/map/map-scan-route.ts';
import {loadPortalRoomFacts} from '../../../forge/map/map-portal-rooms.ts';
import {RespawnSacksPanel} from './map-respawn-sacks.tsx';
import {Combobox, type ComboboxOption} from '../../../shared/ui/combobox.tsx';
import {blockFor} from '../../../forge/map/map-native-lookup.ts';
import {editNativeBlock} from '../../../forge/map/map-native-document.ts';
import {nativeNumber, nativeObject, nativeObjects} from '../../../forge/map/map-native-values.ts';
import {type NativeDataBlock, type NativeEditingDocument, type NativeGameData} from '../../../forge/map/map-native-types.ts';
import {controlEvents, terminalActions, terminalCommandProblem, type ControlEventOptions, type EffectMember} from '../../../forge/map/map-native-commands.ts';
import {
    carryZoneSound,
    zoneEffectFromOptions,
    zoneEffectOptions,
    zoneEventActions,
    zoneEventTiming,
    zoneEventTimings,
    type MapZoneEvent,
    type MapZoneEventTiming
} from '../../../forge/map/map-zone-events.ts';
import {zoneTriggers} from '../../../forge/map/map-native-audio.ts';
import type {MapProject, MapZone, NativeBlock, NativeMapProject} from '../../../forge/map/map-types.ts';
import type {JsonValue} from '../../../forge/contracts.ts';
import type {MapState} from '../state/map-state.ts';
import type {LevelObjectSpec} from '../../../forge/map/map-level-objects.ts';
import {MapDraftContext} from './map-fields.tsx';
import {NativeAuthoring, type NativeAuthoringView} from './map-native-editor.tsx';
import type {NativeEdit, NativeMutate} from './map-native-editor-model.ts';
import {MapAudioField, MapEffectFields, MapEffectSummary, MapSavedEffects} from './map-effect-fields.tsx';
import {SceneScanEditor} from './map-native-scenes.tsx';
import {useNativePanel} from '../state/map-panel-data.ts';
import {TerminalCommandEditor} from './map-native-zone.tsx';
import {inspectNativeEvent} from './map-authoring-panels.tsx';
import {enemyDisplayName} from '../map-wave-roster.tsx';
import {MapBehaviorTriggerRows, mapBehaviorCount} from './map-behavior-mounts.tsx';
import {WhenDoSection, zoneNative, type WhenDoContext, type WhenDoTrigger} from './map-when-do.tsx';
import {errorMessage} from '../../../forge/json.ts';

const RAW = 'raw:';
const isNativeProject = (project: MapProject): project is NativeMapProject => project.native !== undefined;

/** 区域「重生与扫描」弹窗：传送房间、敌人重生、发电机组和场景扫描。 */
export function MapZoneNative({store, zone}: {store: MapState; zone: MapZone}) {
    // 次要 / 附加层根区域的隔离门在检查器标题下的链接里（`map-properties.tsx`）。
    return (
        <>
            <NativeAuthoring store={store}>{view => <ZoneNativeFields view={view} store={store} zoneId={zone.id} />}</NativeAuthoring>
            <SceneScansForZone store={store} zoneId={zone.id} />
        </>
    );
}
/** 区域事件：属性面板里单独一栏，每个区域都有。 */
export function MapZoneEvents({store, zone, spec}: {store: MapState; zone: MapZone; spec?: LevelObjectSpec}) {
    return <NativeAuthoring store={store}>{view => <ZoneEventsFields view={view} store={store} zoneId={zone.id} spec={spec} />}</NativeAuthoring>;
}

const nativeZone = ({game, data, project}: Pick<NativeAuthoringView, 'game' | 'data' | 'project'>, zoneId: string) => {
    const binding = game.bindings.zones[zoneId],
        layoutId = binding ? game.bindings.layouts[binding.layoutId]?.id : undefined;
    const layout = layoutId === undefined ? undefined : blockFor(game, data, 'LevelLayout', layoutId);
    const zone = project.zones.find(row => row.id === zoneId);
    return binding && layoutId !== undefined && layout && zone && isNativeProject(project) ? {binding, layoutId, layout, zone, project} : null;
};
/** The portal panel and the portal facts it reads load together, the first time a zone's settings open. */
const MapPortalRoomPanel = lazy(async () => {
    const [{MapPortalRoomPanel}] = await Promise.all([import('./map-portal-room-panel.tsx'), loadPortalRoomFacts()]);
    return {default: MapPortalRoomPanel};
});
function ZoneNativeFields({view, store, zoneId}: {view: NativeAuthoringView; store: MapState; zoneId: string}) {
    const found = nativeZone(view, zoneId);
    if (!found) return null;
    const {game, data, mutate} = view,
        {zone, layoutId, binding} = found;
    return (
        <>
            <Suspense fallback={null}>
                <MapPortalRoomPanel store={store} zoneId={zoneId} />
            </Suspense>
            <ZoneRespawn store={store} zone={zone} game={game} data={data} />
            <PanelSection title={t('mapNativeGeneratorObjectiveUi.zoneClusters')}>
                <NumberInput
                    label={t('mapNativeGeneratorObjectiveUi.clusterCount')}
                    help={t('mapNativeGeneratorObjectiveUi.clusterHelp')}
                    value={nativeNumber(zone.nativeFields.GeneratorClustersInZone) ?? 0}
                    min={-2147483648}
                    max={2147483647}
                    integer
                    step={1}
                    onCommit={count => mutate(draft => editZoneGeneratorClusters(draft, data, layoutId, binding.index, count))}
                />
            </PanelSection>
        </>
    );
}
function SceneScansForZone({store, zoneId}: {store: MapState; zoneId: string}) {
    const {view: game, data, mutate, error} = useNativePanel(store),
        project = store.doc.project;
    if (error) return <p role="alert">{error}</p>;
    if (!game || !data || !project) return null;
    const found = nativeZone({game, data, project}, zoneId);
    if (!found) return null;
    return (
        <SceneScanEditor
            store={store}
            project={found.project}
            game={game}
            data={data}
            layoutId={found.layoutId}
            zoneIndex={found.binding.index}
            mutate={mutate}
            run={task =>
                void Promise.resolve()
                    .then(task)
                    .catch(failure => store.report(failure))
            }
            signal={store.signal}
            created={() => store.guide('sceneScan')}
            inspect={(ownerType, ownerId, path) => inspectNativeEvent(store, ownerType, ownerId, path, zoneId)}
            selectRoutePoint={(id, roomId) =>
                void store.setSelection({id, type: 'scan-point', roomId}).then(ok => {
                    if (!ok) return;
                    if (parseScanRoutePointId(id)?.index === -1) store.show3D();
                    else store.guide('scanRoute', undefined, {label: t('mapShell.guide.placeIn3d'), run: () => store.show3D()});
                })
            }
        />
    );
}
function ZoneEventsFields({view, store, zoneId, spec}: {view: NativeAuthoringView; store: MapState; zoneId: string; spec?: LevelObjectSpec}) {
    const found = nativeZone(view, zoneId);
    if (!found) return null;
    const {game, data, mutate} = view,
        {binding, layoutId, layout, project} = found;
    return (
        <ZoneEvents
            store={store}
            project={project}
            game={game}
            data={data}
            layoutId={layoutId}
            layout={layout}
            zoneId={zoneId}
            zoneIndex={binding.index}
            mutate={mutate}
            spec={spec}
        />
    );
}

/** 区域自己的原版时机；入口门时机在门的「触发」页编辑。 */
const zoneTimings = () => zoneTriggers.map(([key, label]) => [key, label] as const);
const zoneTimingIcons: Record<string, LucideIcon> = {
    'zone-enter': Footprints,
    EventsOnPortalWarp: Orbit,
    EventsOnBossDeath: Skull,
    EventsOnTerminalDeactivateAlarm: BellOff,
    EventsOnTrigger: Hand,
    'terminal-command': Terminal,
    'terminal-login': KeyRound,
    'terminal-log-read': FileText
};
/** 列表里一行行为图时机的说法：指定了指令就把指令写进去。 */
const behaviorTimingText = (row: MapZoneEvent) =>
    row.command ? t('mapNativeAudio.timingTerminalCommandNamed', {command: row.command}) : t(zoneEventTiming(row.timing)?.label ?? 'mapShell.event');

/** 区域的时机：「有人第一次进入这个区域」排在最前，再是原版区域时机；终端上的时机只有放了终端的区域才列出来。 */
function zoneWhenTriggers(store: MapState, zoneId: string, terminals: boolean, effects: (timing: string) => ReactNode): WhenDoTrigger[] {
    const row = (id: string, label: string): WhenDoTrigger => ({
        id,
        label: t(label),
        icon: zoneTimingIcons[id] ?? Zap,
        effects: effects(id),
        compose: context => <ZoneTimingComposer store={store} zoneId={zoneId} timing={id} label={t(label)} {...context} />
    });
    return [
        ...zoneEventTimings.filter(timing => timing.scope === 'zone').map(timing => row(timing.id, timing.label)),
        ...zoneTimings().map(([key, label]) => row(key, label)),
        ...(terminals ? zoneEventTimings.filter(timing => timing.scope === 'terminal').map(timing => row(timing.id, timing.label)) : [])
    ];
}

interface ZoneEventsProps {
    store: MapState;
    project: MapProject;
    game: NativeEditingDocument;
    data: NativeGameData;
    layoutId: number;
    layout: NativeDataBlock;
    zoneId: string;
    zoneIndex: number;
    mutate: NativeMutate;
    spec?: LevelObjectSpec;
}
/** 区域自己的事件：一张列表，每行是「时机 · 效果」，只列作者真加过的；「＋」先选时机，再配它要做的事。
 *  门与物体的时机挂在原版事件表上，和门口的时机同一个效果编辑器。「有人第一次进入这个区域」和终端上的时机
 *  存在工程的区域事件表里，导出时翻译成挂在整关上的行为（`map-zone-events.ts`），用同一份效果菜单里的基础效果。
 *  原版进入区域表（LevelEventData：声音、噪音、提示）不再新增，已有的行照旧列出、可改可删。 */
function ZoneEvents({store, project, game, data, layoutId, layout, zoneId, zoneIndex, mutate, spec}: ZoneEventsProps) {
    const zones = nativeObjects(layout.Zones),
        zoneRow = zones.findIndex(row => row.authorId === zoneId),
        zone = zones[zoneRow];
    if (!zone) return null;
    const editZone = (edit: (zone: NativeBlock) => void) =>
        mutate(draft =>
            editNativeBlock(draft, data, 'LevelLayout', layoutId, root => {
                const target = nativeObjects(root.Zones).find(row => row.authorId === zoneId);
                if (!target) throw Error(t('map.changedProject'));
                edit(target);
            })
        );
    const enter = nativeObjects(zone.EventsOnEnter),
        terminals = nativeObjects(zone.TerminalPlacements).length > 0;
    const editEnter = (index: number, edit: (row: NativeBlock) => void) =>
        editZone(target => {
            const row = nativeObjects(target.EventsOnEnter)[index];
            if (!row) throw Error(t('map.changedProject'));
            edit(row);
        });
    const lists = zoneTimings()
        .map(([trigger, label]) => ({trigger, label, events: nativeObjects(zone[trigger])}))
        .filter(row => row.events.length);
    const behaviorRows = (project.zoneEvents ?? []).filter(row => row.zoneId === zoneId);
    const count =
        enter.length +
        lists.reduce((sum, row) => sum + row.events.length, 0) +
        behaviorRows.reduce((sum, row) => sum + row.effects.length, 0) +
        (spec ? mapBehaviorCount(store, spec) : 0);
    const write =
        (trigger: string) =>
        (member: EffectMember, value: ControlEventOptions | null): NativeEdit =>
        (draft, edited) => {
            if (value && trigger === 'EventsOnTrigger' && !value.source?.trim()) throw Error(t('mapNativeCommands.triggerSourceRequired'));
            const additions = value ? controlEvents(draft, data, layoutId, {...value, zoneIndex, project: edited}) : [];
            editNativeBlock(draft, data, 'LevelLayout', layoutId, root => {
                const target = nativeObjects(root.Zones).find(row => row.authorId === zoneId);
                if (!target) throw Error(t('map.changedProject'));
                target[trigger] = [...nativeObjects(target[trigger]).filter((event, index) => !member(event, index)), ...additions];
            });
        };
    const effects = (timing: string) => {
        const list = lists.find(row => row.trigger === timing),
            behaviors = behaviorRows.filter(row => row.timing === timing);
        const enterRows = timing === zoneEventTimings[0].id ? enter : [];
        if (!list && !behaviors.length && !enterRows.length) return undefined;
        return (
            <>
                {enterRows.map((row, index) => (
                    <EnterEventRow
                        key={'enter:' + index}
                        value={row}
                        index={index}
                        project={project}
                        game={game}
                        data={data}
                        edit={edit => editEnter(index, edit)}
                        remove={() =>
                            editZone(target => {
                                target.EventsOnEnter = nativeObjects(target.EventsOnEnter).filter((_, i) => i !== index);
                            })
                        }
                    />
                ))}
                {list ? (
                    <MapSavedEffects
                        project={project}
                        game={game}
                        data={data}
                        layoutId={layoutId}
                        events={list.events}
                        onInspect={index => inspectNativeEvent(store, 'LevelLayout', layoutId, ['Zones', zoneRow, list.trigger, index], zoneId)}
                        onReplace={(member, value) => mutate(write(list.trigger)(member, value))}
                        write={write(list.trigger)}
                    />
                ) : null}
                {behaviors.length ? (
                    <BehaviorEventRows project={project} game={game} data={data} layoutId={layoutId} zoneIndex={zoneIndex} rows={behaviors} mutate={mutate} />
                ) : null}
            </>
        );
    };
    return (
        <WhenDoSection
            store={store}
            count={count}
            triggers={() => zoneWhenTriggers(store, zoneId, terminals, effects)}
            data-zone-events={zoneId}
            data-map-object-behaviors={spec?.category}
        >
            {spec ? <MapBehaviorTriggerRows store={store} spec={spec} /> : null}
        </WhenDoSection>
    );
}

/** 翻译成行为图的区域事件：一个效果一行，点开就地用同一份效果菜单编辑（只列这些时机用得了的效果），删掉一行的最后一个效果时整行一起删。 */
function BehaviorEventRows({
    project,
    game,
    data,
    layoutId,
    zoneIndex,
    rows,
    mutate
}: {
    project: MapProject;
    game: NativeEditingDocument;
    data: NativeGameData;
    layoutId: number;
    zoneIndex: number;
    rows: MapZoneEvent[];
    mutate: NativeMutate;
}) {
    const [editing, setEditing] = useState<{id: string; value: ControlEventOptions} | null>(null),
        current = useRef(editing);
    current.current = editing;
    const drafts = useContext(MapDraftContext);
    const write = (rowId: string, effectId: string, value: ControlEventOptions | null) =>
        mutate((draft, edited) => {
            const row = edited.zoneEvents?.find(candidate => candidate.id === rowId);
            if (!row) throw Error(t('map.changedProject'));
            if (value) {
                const effect = zoneEffectFromOptions({...value, effectId});
                row.effects = row.effects.map(candidate => (candidate.id === effectId ? effect : candidate));
                if (value.audioClip) carryZoneSound(edited, value.audioClip);
            } else {
                row.effects = row.effects.filter(candidate => candidate.id !== effectId);
                if (!row.effects.length) {
                    edited.zoneEvents = edited.zoneEvents!.filter(candidate => candidate.id !== rowId);
                    if (!edited.zoneEvents.length) delete edited.zoneEvents;
                }
            }
        });
    return (
        <div className="map-saved-effects">
            {rows.flatMap(row =>
                row.effects.map(effect => {
                    const selected = editing?.id === effect.id,
                        options = zoneEffectOptions(effect, project, zoneIndex);
                    return (
                        <section className="map-saved-effect" key={effect.id} data-zone-behavior-event={row.id}>
                            <div className="map-saved-effect-row">
                                <button type="button" aria-expanded={selected} onClick={() => setEditing(selected ? null : {id: effect.id, value: options})}>
                                    <span className="map-saved-effect-timing">{behaviorTimingText(row)}</span>
                                    <strong>{t(terminalActions.find(action => action[0] === effect.action)?.[1] ?? 'mapShell.event')}</strong>
                                    <MapEffectSummary value={options} game={game} data={data} />
                                </button>
                                <IconButton
                                    variant="destructive-ghost"
                                    label={t('mapShell.removeEffect')}
                                    icon={<Trash2 />}
                                    size="icon-xs"
                                    onClick={() => write(row.id, effect.id, null)}
                                />
                            </div>
                            {selected ? (
                                <div className="map-effect-edit">
                                    <MapEffectFields
                                        project={project}
                                        game={game}
                                        data={data}
                                        layoutId={layoutId}
                                        value={editing.value}
                                        actions={zoneEventActions}
                                        onChange={value => {
                                            current.current = {id: effect.id, value};
                                            setEditing(current.current);
                                        }}
                                    />
                                    <div className="map-effect-save">
                                        <Button size="sm" variant="secondary" onClick={() => setEditing(null)}>
                                            {t('map.cancel')}
                                        </Button>
                                        <Button
                                            size="sm"
                                            onClick={() => {
                                                if (drafts && !drafts.commitAll().ok) return;
                                                if (write(row.id, effect.id, current.current!.value)) setEditing(null);
                                            }}
                                        >
                                            {t('mapShell.saveEffects')}
                                        </Button>
                                    </div>
                                </div>
                            ) : null}
                        </section>
                    );
                })
            )}
        </div>
    );
}

/** 选好时机之后的第二步：原版时机写进这个区域的原生事件表；第一次进入和终端时机写成一行区域事件、导出时翻译成行为图。
 *  「输入指令时」可以只认一条指令，指令名就在这里填。 */
function ZoneTimingComposer({
    store,
    zoneId,
    timing,
    label,
    view,
    data,
    mutate,
    finish
}: {store: MapState; zoneId: string; timing: string; label: string} & WhenDoContext) {
    const [taskError, setTaskError] = useState(''),
        [command, setCommand] = useState(''),
        rowId = useRef(crypto.randomUUID()),
        state = useRef({});
    const native = zoneNative(view, data, zoneId),
        project = store.doc.project,
        behavior = zoneEventTiming(timing);
    if (!native || !project)
        return (
            <p role="alert" className="m-0 text-ui-sm text-danger-ink">
                {t('map.changedProject')}
            </p>
        );
    // 行为图时机：这次保存的所有效果进同一行，行号在打开时定下。
    const addBehaviorEffect = (draft: NativeEditingDocument, options: ControlEventOptions) => {
        const edited = options.project;
        if (!edited) throw Error(t('map.changedProject'));
        const rows = (edited.zoneEvents ??= []);
        let row = rows.find(candidate => candidate.id === rowId.current);
        if (!row) {
            row = {
                id: rowId.current,
                zoneId,
                timing: timing as MapZoneEventTiming,
                ...(timing === 'terminal-command' && command ? {command} : {}),
                effects: []
            };
            rows.push(row);
        }
        row.effects.push(zoneEffectFromOptions(options));
        if (options.audioClip) carryZoneSound(edited, options.audioClip);
    };
    const run = (task: () => unknown) => {
        setTaskError('');
        try {
            task();
        } catch (failure) {
            setTaskError(errorMessage(failure));
        }
    };
    const save = (edit: Parameters<NativeMutate>[0]) => {
        const ok = mutate(edit);
        if (ok) finish();
        return ok;
    };
    return (
        <>
            {taskError ? (
                <p className="m-0 text-ui-sm text-danger-ink" role="alert">
                    {taskError}
                </p>
            ) : null}
            {timing === 'terminal-command' ? (
                <div className="map-effect-context">
                    <MapField
                        control="map-zone-native.onlyThisCommand"
                        value={command}
                        placeholder="START_DEFENCE"
                        validate={text => (!text.trim() ? null : terminalCommandProblem(text))}
                        onCommit={text => setCommand(text.trim())}
                    />
                </div>
            ) : null}
            <TerminalCommandEditor
                project={project}
                game={view}
                data={data}
                layoutId={native.layoutId}
                layout={native.layout}
                state={state.current}
                onCancel={finish}
                onSaved={finish}
                run={run}
                mutate={save}
                scope={
                    behavior
                        ? {zoneIndex: native.index, triggers: [timing], triggerRows: [[timing, label]], actions: zoneEventActions, add: addBehaviorEffect}
                        : {zoneIndex: native.index, triggers: [timing], triggerRows: [[timing, label]]}
                }
            />
        </>
    );
}

/** 原版进入区域事件的一个子组（`Noise`、`Intel`、`Sound`）：缺了就补一个空的再写。 */
const part = (row: NativeBlock, key: string): NativeBlock => {
    const value = nativeObject(row[key]);
    if (value) return value;
    const fresh: NativeBlock = {};
    row[key] = fresh;
    return fresh;
};
/** 列表里的一条进入区域事件：收起时一行说清延迟之后做哪几件事，点开就地编辑。 */
function EnterEventRow({
    value,
    index,
    edit,
    remove,
    project,
    game,
    data
}: {value: NativeBlock; index: number; edit: (edit: (row: NativeBlock) => void) => boolean; remove: () => void} & Pick<
    ZoneEventsProps,
    'project' | 'game' | 'data'
>) {
    const [open, setOpen] = useState(false);
    const noise = nativeObject(value.Noise),
        intel = nativeObject(value.Intel),
        sound = nativeObject(value.Sound);
    const parts = [
        sound?.Enabled === true ? t('mapNativeAudio.enterPlaySound') : '',
        noise?.Enabled === true ? t('mapNativeAudio.enterNoise') : '',
        intel?.Enabled === true ? t('mapNativeAudio.enterMessage') : ''
    ].filter(Boolean);
    return (
        <section className="map-saved-effect" data-enter-event={index}>
            <div className="map-saved-effect-row">
                <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
                    <span className="map-saved-effect-timing">{t('mapNativeAudio.enterZone')}</span>
                    <strong>{parts.length ? parts.join(' · ') : t('mapNativeAudio.enterNothing')}</strong>
                    <span>{t('mapInspector.effectDelaySummary', {seconds: nativeNumber(value.Delay) ?? 0})}</span>
                </button>
                <IconButton variant="destructive-ghost" label={t('mapNativeAudio.removeEnterEvent')} icon={<Trash2 />} size="icon-xs" onClick={remove} />
            </div>
            {open ? (
                <div className="map-effect-edit">
                    <EnterEvent value={value} edit={edit} project={project} game={game} data={data} />
                </div>
            ) : null}
        </section>
    );
}
/** 进入区域时的一条：延迟之后，放一段声音、在玩家周围发出惊动敌人的噪音、显示一行提示，三件事各自开关。 */
function EnterEvent({
    value,
    edit,
    project,
    game,
    data
}: {value: NativeBlock; edit: (edit: (row: NativeBlock) => void) => boolean} & Pick<ZoneEventsProps, 'project' | 'game' | 'data'>) {
    const noise = nativeObject(value.Noise),
        intel = nativeObject(value.Intel),
        sound = nativeObject(value.Sound);
    return (
        <div className="map-zone-enter-event">
            <MapField
                control="map-zone-native.effectDelaySeconds"
                value={nativeNumber(value.Delay) ?? 0}
                onCommit={delay =>
                    edit(row => {
                        row.Delay = delay;
                    })
                }
            />
            <MapField
                control="map-zone-native.enterPlaySound"
                value={sound?.Enabled === true}
                onCommit={on =>
                    edit(row => {
                        part(row, 'Sound').Enabled = on;
                    })
                }
            />
            {sound?.Enabled === true ? (
                <MapAudioField
                    label={mapControlText('map-zone-native.mapNativeAudio.enterSound')}
                    purpose="sound"
                    value={nativeNumber(sound.SoundEvent) ?? 0}
                    onChange={id =>
                        edit(row => {
                            part(row, 'Sound').SoundEvent = id;
                        })
                    }
                />
            ) : null}
            <MapField
                control="map-zone-native.enterNoise"
                value={noise?.Enabled === true}
                onCommit={on =>
                    edit(row => {
                        const target = part(row, 'Noise');
                        target.Enabled = on;
                        if (on && !(nativeNumber(target.RadiusMax) ?? 0)) {
                            target.RadiusMin = 0;
                            target.RadiusMax = 50;
                        }
                    })
                }
            />
            {mapControlsVisible('map-zone-native.visible.3', {noise}) ? (
                <div className="map-effect-timing">
                    <MapField
                        control="map-zone-native.noiseRadiusMin"
                        value={nativeNumber(noise?.RadiusMin) ?? 0}
                        onCommit={radius =>
                            edit(row => {
                                part(row, 'Noise').RadiusMin = radius;
                            })
                        }
                    />
                    <MapField
                        control="map-zone-native.noiseRadiusMax"
                        value={nativeNumber(noise?.RadiusMax) ?? 0}
                        onCommit={radius =>
                            edit(row => {
                                part(row, 'Noise').RadiusMax = radius;
                            })
                        }
                    />
                </div>
            ) : null}
            <MapField
                control="map-zone-native.enterMessage"
                value={intel?.Enabled === true}
                onCommit={on =>
                    edit(row => {
                        part(row, 'Intel').Enabled = on;
                    })
                }
            />
            {mapControlsVisible('map-zone-native.visible.4', {intel}) ? (
                <MapNativeTextField
                    control="map-zone-native.enterMessageText"
                    value={intel?.IntelMessage}
                    view={game}
                    data={data}
                    project={project}
                    onCommit={text =>
                        edit(row => {
                            part(row, 'Intel').IntelMessage = text;
                        })
                    }
                />
            ) : null}
        </div>
    );
}

/** 敌人重生：开关在标题行，开着时给间隔、比例、离玩家的距离、是否要玩家离开，以及不重生的敌人。 */
function ZoneRespawn({store, zone, game, data}: {store: MapState; zone: MapZone; game: NativeEditingDocument; data: NativeGameData}) {
    const fields = zone.nativeFields,
        on = fields.EnemyRespawning === true;
    const set = (key: string, value: JsonValue) =>
        store.change(next => {
            next.zones.find(row => row.id === zone.id)!.nativeFields[key] = value;
        });
    const excluded: JsonValue[] = Array.isArray(fields.EnemyRespawnExcludeList) ? fields.EnemyRespawnExcludeList : [];
    // 名单里除了敌人编号也可能有导入的其它写法：原样保留，按位置认它。
    const entryKey = (entry: JsonValue, index: number) => (typeof entry === 'number' ? String(entry) : RAW + index);
    const enemies: ComboboxOption[] = [
        ...excluded.flatMap((entry, index) =>
            typeof entry === 'number' ? [] : [{value: RAW + index, label: String(nativeObject(entry)?.id ?? JSON.stringify(entry))}]
        ),
        ...[...new Map([...(data.Enemy?.Blocks ?? []), ...(game.blocks.Enemy ?? [])].map(row => [row.persistentID, row])).keys()].map(id => ({
            value: String(id),
            label: enemyDisplayName(game, data, id)
        }))
    ];
    // 开关在组标题行；开着时才有间隔、比例、距离与不重生的敌人。
    return (
        <>
            <PanelSection
                title={t('mapNativeTuning.enemyRespawning')}
                help={t('mapNativeTuning.enemyRespawningHelp')}
                data-zone-respawn={on ? 'on' : 'off'}
                toggle={{checked: on, onCheckedChange: value => void set('EnemyRespawning', value)}}
            >
                {mapControlsVisible('map-zone-native.visible.5', {on}) ? (
                    <>
                        <MapField
                            control="map-zone-native.respawnInterval"
                            value={nativeNumber(fields.EnemyRespawnTimeInterval) ?? 10}
                            onCommit={value => set('EnemyRespawnTimeInterval', value)}
                        />
                        <MapField
                            control="map-zone-native.respawnCount"
                            value={Math.round((nativeNumber(fields.EnemyRespawnCountMultiplier) ?? 1) * 100)}
                            onCommit={value => set('EnemyRespawnCountMultiplier', value / 100)}
                        />
                        <MapField
                            control="map-zone-native.respawnRoomDistance"
                            value={nativeNumber(fields.EnemyRespawnRoomDistance) ?? 2}
                            onCommit={value => set('EnemyRespawnRoomDistance', value)}
                        />
                        <MapField
                            control="map-zone-native.respawnRequireOtherZone"
                            value={fields.EnemyRespawnRequireOtherZone !== false}
                            onCommit={value => set('EnemyRespawnRequireOtherZone', value)}
                        />
                        <Combobox
                            multiple
                            className="map-zone-respawn-excluded"
                            label={mapControlText('zone.respawnExcluded')}
                            placeholder={t('mapNativeTuning.respawnExcludeAdd')}
                            emptyText={t('mapNativeTuning.respawnExcludeNoMatch')}
                            clearLabel={t('mapNativeTuning.respawnExcludeClear')}
                            openLabel={t('mapNativeTuning.respawnExcludeShow')}
                            removeLabel={t('mapNativeTuning.respawnExcludeRemove')}
                            items={enemies}
                            value={excluded.map(entryKey)}
                            onValueChange={next =>
                                set(
                                    'EnemyRespawnExcludeList',
                                    next.map(value => (value.startsWith(RAW) ? excluded[Number(value.slice(RAW.length))] : Number(value)))
                                )
                            }
                        />
                    </>
                ) : null}
            </PanelSection>
            <RespawnSacksPanel store={store} zone={zone} />
        </>
    );
}
