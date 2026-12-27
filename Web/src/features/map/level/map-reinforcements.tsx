import {CheckField, ChoiceField, MapField} from '../inspector/map-fields.tsx';
/** 敌人增援：波次清单、整关按时间刷的开局增援，和被侦察兵叫来的增援，一处编辑。
 *
 *  左栏只列清单与新建入口，选中行的详情由 Inspector 渲染。「开局增援」是电梯落地后按秒数刷出的每一组，每组从
 *  波次清单里挑一串波次；「侦察兵增援」是整关所有侦察兵共用的叫援，同样从清单里挑。 */
import {useState} from 'react';
import {Trash2} from 'lucide-react';
import {localized, t} from '../../../shared/i18n/i18n.ts';
import {Button, IconButton} from '../../../shared/ui/button.tsx';
import {nativeNumber} from '../../../forge/map/map-native-values.ts';
import {blockFor} from '../../../forge/map/map-native-lookup.ts';
import {createNativeEditingView} from '../../../forge/map/map-native-authoring.ts';
import {type NativeEditingDocument, type NativeGameData} from '../../../forge/map/map-native-types.ts';
import {runnableEnemies} from '../../../forge/map/map-enemy-runtime-requirements.ts';
import {listObjectiveContexts, resolveObjectiveContext, type ObjectiveContext} from '../../../forge/map/map-native-objective-context.ts';
import {
    deleteStartingWaveSchedule,
    mainObjective,
    startingWaveSchedules,
    switchStartingWaves,
    type StartingWaveSchedule
} from '../../../forge/map/map-starting-waves.ts';
import {assignWaves, requireWave, setScoutTypeWave, startingWaveAuthorPrefix, waveUsage, writeHostWaves} from '../../../forge/map/map-waves.ts';
import {scoutEnemyTypeCatalog} from '../../../forge/map/map-scout-waves.ts';
import {zoneTitle} from '../../../forge/map/map-zone-alias.ts';
import {enemyTitle} from '../map-object-labels.ts';
import {type MapWaveHost} from '../../../forge/map/map-wave-data.ts';
import type {MapProject, MapWave} from '../../../forge/map/map-types.ts';
import {levelRowId} from '../../../forge/map/map-selection.ts';

import {MapInfo} from '../map-info.tsx';
import {ListDetail, ListDetailPane, type ListDetailGroup} from '../inspector/map-list-detail.tsx';
import {levelRowOf, levelRowKeptReferences, setLevelRowKeptReferences, setLevelRowHeading, type LevelRowHeading} from '../inspector/map-inspector-slot.ts';
import {NativeEditorController} from '../inspector/map-native-editor.tsx';
import type {NativeMutate} from '../inspector/map-native-editor-model.ts';
import {MapEffectHostContext, useMapEffectHostValue} from '../inspector/map-effect-host.tsx';
import {scoutRowText} from '../inspector/map-scout-panel.tsx';
import {WaveRoster} from '../map-wave-roster.tsx';
import {populationRows} from '../map-wave-makeup.tsx';
import {useMapStore, type MapState} from '../state/map-state.ts';
import {editObjective} from './map-startup-panel.tsx';
import {HostWaveList, NewWaveDialog, WaveSettings, useWaveMutation, waveSummary} from './map-wave-list.tsx';
import {nativeWavePickerRows, resolveWavePickerIds, wavePickerRows} from '../../../forge/map/map-wave-picker.ts';

const SCOUTS = 'scouts';

function ScoutOverridesSection({store, project}: {store: MapState; project: MapProject}) {
    const waves = project.waves ?? [];
    const typeChoices = scoutEnemyTypeCatalog(project);
    const waveOptions = [{value: '', label: t('mapLevel.scoutInheritWave')}, ...waves.map(wave => ({value: wave.id, label: wave.name}))];
    const waveName = (id: string) => waves.find(wave => wave.id === id)?.name ?? id;
    const zoneOverrides = project.zones.filter(zone => zone.scoutWave);
    const fixedOverrides = project.rooms.flatMap(room => room.enemySpawns.filter(enemy => enemy.scoutWave).map(enemy => ({room, enemy})));
    return (
        <div className="grid min-w-0 gap-3 border-t border-border/60 pt-3" data-scout-overrides="">
            <section className="grid min-w-0 gap-2" data-scout-type-waves="">
                <h4 className="m-0 text-ui font-medium">{t('mapLevel.scoutTypeWavesTitle')}</h4>
                {typeChoices.length ? (
                    typeChoices.map(entry => (
                        <ChoiceField
                            key={entry.key}
                            label={localized(entry.name)}
                            value={project.scoutTypeWaves?.[entry.key] ?? ''}
                            choices={waveOptions}
                            onCommit={value => store.change(next => setScoutTypeWave(next, entry.key, value || null))}
                        />
                    ))
                ) : (
                    <p className="map-help">{t('mapLevel.scoutTypeWavesEmpty')}</p>
                )}
            </section>
            <section className="grid min-w-0 gap-2" data-scout-override-list="">
                <h4 className="m-0 text-ui font-medium">{t('mapLevel.scoutActiveOverridesTitle')}</h4>
                {zoneOverrides.length || fixedOverrides.length ? (
                    <div className="grid min-w-0 gap-1">
                        {zoneOverrides.map(zone => (
                            <Button
                                key={zone.id}
                                variant="ghost"
                                size="sm"
                                className="justify-between"
                                onClick={() => void store.setSelection({type: 'zone', id: zone.id})}
                            >
                                <span>
                                    {t('mapLevel.scoutOverrideKindZone')} · {zoneTitle(project, zone.id)}
                                </span>
                                <span className="text-muted-foreground">{waveName(zone.scoutWave!)}</span>
                            </Button>
                        ))}
                        {fixedOverrides.map(({room, enemy}) => (
                            <Button
                                key={enemy.id}
                                variant="ghost"
                                size="sm"
                                className="justify-between"
                                onClick={() => void store.setSelection({type: 'enemy', id: enemy.id, roomId: room.id})}
                            >
                                <span>
                                    {t('mapLevel.scoutOverrideKindFixed')} · {enemyTitle(store, enemy)}
                                </span>
                                <span className="text-muted-foreground">{waveName(enemy.scoutWave!)}</span>
                            </Button>
                        ))}
                    </div>
                ) : (
                    <p className="map-help">{t('mapLevel.scoutActiveOverridesEmpty')}</p>
                )}
            </section>
        </div>
    );
}
/** 右栏 Inspector 里这一面板的行（`level-row` 的前缀）。 */
const PANEL = 'reinforcements';
const scoutHost: MapWaveHost = {kind: 'scout', type: 'Rundown', id: 0};

/** 这一组用的波次（按顺序）；导入的原版行没有清单条目时为空。 */
const scheduleWaves = (project: MapProject, schedule: StartingWaveSchedule): MapWave[] =>
    (schedule.waveIds ?? []).flatMap(id => {
        try {
            return [requireWave(project, id)];
        } catch {
            return [];
        }
    }); // 只服务显示：悬空的波次编号不显示；写入这一组时 map-starting-waves 已对每个编号 requireWave，悬空编号在那里报错。
/** 导入行直接显示原版人口与点数，不把行数当成敌人只数。 */
const scheduleDisplayWaves = (project: MapProject, schedule: StartingWaveSchedule): MapWave[] => {
    const waves = scheduleWaves(project, schedule);
    return waves.length ? waves : nativeWavePickerRows({kind: 'starting', type: 'WardenObjective', id: 0}, schedule.rows);
};
/** 第几秒开始；0 秒写「开局立即」。 */
const secondsText = (seconds: number) => (seconds === 0 ? t('mapWaves.time.now') : t('mapWaves.time.at', {seconds: Number(seconds.toFixed(2))}));
/** 列表与详情的标题：清单里的波次名；导入的原始行没有波次名，就列敌人。 */
function startingTitle(project: MapProject, game: NativeEditingDocument, data: NativeGameData, schedule: StartingWaveSchedule): string {
    const waves = scheduleWaves(project, schedule);
    return waves.length
        ? waves.map(wave => wave.name).join(' · ')
        : scheduleDisplayWaves(project, schedule)
              .map(wave => waveSummary(game, data, wave))
              .join(' · ') || t('mapLevel.importedWave');
}
function startingRowText(project: MapProject, game: NativeEditingDocument, data: NativeGameData, schedule: StartingWaveSchedule): string {
    const what = scheduleDisplayWaves(project, schedule)
        .map(wave => waveSummary(game, data, wave))
        .join(' · ');
    return [what, secondsText(schedule.delay)].filter(Boolean).join(' · ');
}

/** 放在更换目标的确认页：列出这次会影响的每条开局增援，并让作者决定是否迁移。 */
export function ObjectiveStartingWavesChange({
    project,
    game,
    data,
    target,
    keep,
    onKeepChange
}: {
    project: MapProject;
    game: NativeEditingDocument;
    data: NativeGameData;
    target: ObjectiveContext;
    keep: boolean;
    onKeepChange: (keep: boolean) => void;
}) {
    const objective = resolveObjectiveContext(game, data, target).objective;
    const schedules = objective ? startingWaveSchedules(project, game, data, objective) : [];
    if (!schedules.length) return null;
    return (
        <section className="grid gap-3" data-objective-starting-waves-change>
            <p>{t('mapProject.wave_objective_replace', {count: schedules.length})}</p>
            <ul className="grid gap-2">
                {schedules.map(schedule => (
                    <li key={schedule.id}>
                        {startingTitle(project, game, data, schedule)} · {secondsText(schedule.delay)}
                    </li>
                ))}
            </ul>
            <CheckField label={t('mapProject.wave_objective_keep')} checked={keep} onCommit={onKeepChange} />
            <p className="map-help" role="status">
                {t(keep ? 'mapProject.wave_objective_migrate' : 'mapProject.wave_objective_remove')}
            </p>
        </section>
    );
}

/** 标题与选中摘要都直接读工程，改名或左栏卸载不会留下旧标题。 */
export function reinforcementsHeading(store: MapState): LevelRowHeading | null {
    const project = store.doc.project,
        id = levelRowOf(store.sel.selection, PANEL);
    if (project && levelRowOf(store.sel.selection, 'scans') !== null)
        return {title: t('mapInspector.resourceBehaviorScan'), context: t('mapInspector.resourceBehaviorTitle')};
    if (!project || id === null) return null;
    const context = t('mapLevel.enemyReinforcements'),
        wave = project.waves?.find(row => row.id === id);
    if (wave) return {title: wave.name, context};
    if (id === SCOUTS) return {title: t('mapLevel.scoutReinforcements'), context};
    const controller = store.doc.native;
    if (!(controller instanceof NativeEditorController) || !controller.loaded) return null;
    const data = controller.data,
        game = createNativeEditingView(project, data),
        main = mainObjective(game, data);
    const schedule = main && startingWaveSchedules(project, game, data, main.objective).find(row => row.id === id);
    return schedule ? {title: startingTitle(project, game, data, schedule), context} : null;
}

/** 选中一条增援或一条波次：检查器打开它的详情（底部抽屉的波次表也走这里）。 */
export const chooseReinforcement = (store: MapState, id: string) => {
    setLevelRowHeading(() => reinforcementsHeading(store));
    void store.setSelection({type: 'level-row', id: levelRowId(PANEL, id)});
};
const neighbour = (before: readonly string[], after: readonly string[], id: string) => after[Math.min(Math.max(0, before.indexOf(id)), after.length - 1)];

export function ReinforcementsEditor({store, project, game, data}: {store: MapState; project: MapProject; game: NativeEditingDocument; data: NativeGameData}) {
    const host = useMapEffectHostValue(store, data);
    const waveMutate = useWaveMutation(store, data);
    useMapStore(store, s => [s.sel.selection] as const);
    const [creatingStarting, setCreatingStarting] = useState(false),
        [startingId, setStartingId] = useState('');
    const main = mainObjective(game, data);
    const schedules = main ? startingWaveSchedules(project, game, data, main.objective) : [];
    const enemies = runnableEnemies(game, data);
    const add = () => {
        if (!main) return;
        setStartingId(crypto.randomUUID());
        setCreatingStarting(true);
    };
    const scoutWaves = wavePickerRows(project, game, data, scoutHost);
    const groups: ListDetailGroup[] = [
        {
            id: 'starting',
            title: t('mapLevel.startingWaves'),
            rows: schedules.map(schedule => ({
                id: schedule.id,
                title: startingTitle(project, game, data, schedule),
                secondary: startingRowText(project, game, data, schedule),
                trailing: schedule.alarm ? <small>{t('mapLevel.waveAlarmShort')}</small> : undefined,
                attrs: {'data-starting-wave': schedule.id}
            })),
            add: {label: t('mapLevel.addStartingWave'), onClick: add, disabled: !main || !enemies.length},
            empty: !main ? t('mapShell.startupObjectiveUnavailable') : undefined
        },
        {
            id: SCOUTS,
            title: t('mapLevel.scoutReinforcements'),
            rows: [
                {
                    id: SCOUTS,
                    title: t('mapLevel.editScoutReinforcements'),
                    secondary: scoutWaves.length ? scoutWaves.map(wave => wave.name).join(' · ') : scoutRowText(game, data),
                    attrs: {'data-scout-row': 'true'}
                }
            ]
        }
    ];
    const inspected = levelRowOf(store.sel.selection, PANEL);
    const choose = (id: string) => chooseReinforcement(store, id);
    // 检查面板定位一条波次是把焦点送到它那一行（`waveListField`）：行拿到焦点就选中它，详情跟着打开。
    return (
        <MapEffectHostContext.Provider value={host}>
            <div
                className="contents"
                onFocus={event => {
                    const id = (event.target as HTMLElement).closest('[data-list-detail-row]')?.getAttribute('data-list-detail-row');
                    if (id && id !== inspected) choose(id);
                }}
            >
                <ListDetail label={t('mapLevel.enemyReinforcements')} groups={groups} selected={inspected} onSelect={choose}>
                    {null}
                </ListDetail>
                <NewWaveDialog
                    open={creatingStarting}
                    onOpenChange={setCreatingStarting}
                    project={project}
                    game={game}
                    data={data}
                    mutate={waveMutate}
                    assign={(draft, edited, waveId) => {
                        if (main)
                            edited.waveHosts = assignWaves(
                                edited,
                                draft,
                                data,
                                {kind: 'starting', type: 'WardenObjective', id: main.objectiveId, effectId: startingId, delay: 0, alarm: false},
                                [waveId]
                            ).waveHosts;
                    }}
                    onCreated={() => {
                        setLevelRowKeptReferences(store, 0);
                        choose(startingWaveAuthorPrefix + startingId);
                    }}
                />
            </div>
        </MapEffectHostContext.Provider>
    );
}

/** 常驻 Inspector 的详情：只从工程与 store 的选中 id 解析，不保存另一份行选择。 */
export function ReinforcementsDetail({store, project, game, data}: {store: MapState; project: MapProject; game: NativeEditingDocument; data: NativeGameData}) {
    const host = useMapEffectHostValue(store, data),
        waveMutate = useWaveMutation(store, data);
    useMapStore(store, s => [s.sel.selection, levelRowKeptReferences(s)] as const);
    const id = levelRowOf(store.sel.selection, PANEL),
        main = mainObjective(game, data);
    const schedules = main ? startingWaveSchedules(project, game, data, main.objective) : [];
    const wave = (project.waves ?? []).find(row => row.id === id),
        selected = schedules.find(row => row.id === id);
    const scoutWaves = wavePickerRows(project, game, data, scoutHost),
        kept = levelRowKeptReferences(store);
    const choose = (id: string) => chooseReinforcement(store, id);
    const afterWaveDelete = () => {
        const edited = store.doc.project;
        if (!edited || !wave) return;
        const draft = createNativeEditingView(edited, data),
            objective = mainObjective(draft, data);
        const starting = objective ? startingWaveSchedules(edited, draft, data, objective.objective) : [];
        choose(
            neighbour(
                (project.waves ?? []).map(row => row.id),
                (edited.waves ?? []).map(row => row.id),
                wave.id
            ) ??
                starting[0]?.id ??
                SCOUTS
        );
    };
    const openLocal = (wavehost: MapWaveHost) => {
        if (wavehost.kind === 'scout') {
            choose(SCOUTS);
            return true;
        }
        if (wavehost.kind === 'starting' && wavehost.id === main?.objectiveId) {
            const schedule = wavehost.effectId
                ? schedules.find(row => row.id === startingWaveAuthorPrefix + wavehost.effectId)
                : schedules.find(row => wavehost.index !== undefined && row.indices.includes(wavehost.index));
            if (schedule) {
                choose(schedule.id);
                return true;
            }
        }
        return false;
    };
    // 一次提交后从修改后的真实行确定新 id；原版行转成作者组、新建波次或删除最后一条都走同一处。
    let references = 0;
    const startingMutate: NativeMutate = edit => {
        if (!selected || !main) return false;
        references = 0;
        let nextId: string | undefined;
        const ok = waveMutate((draft, edited) => {
            edit(draft, edited);
            const nextMain = mainObjective(draft, data),
                next = nextMain ? startingWaveSchedules(edited, draft, data, nextMain.objective) : [];
            nextId = selected.custom ? next.find(row => row.id === selected.id)?.id : next.find(row => !schedules.some(before => before.id === row.id))?.id;
            nextId ??=
                neighbour(
                    schedules.map(row => row.id),
                    next.map(row => row.id),
                    selected.id
                ) ??
                edited.waves?.[0]?.id ??
                SCOUTS;
        });
        if (ok) {
            setLevelRowKeptReferences(store, references);
            choose(nextId!);
        }
        return ok;
    };
    const assignStarting = (draft: NativeEditingDocument, edited: MapProject, waveIds: readonly string[], rows: {delay?: number; alarm?: boolean} = {}) => {
        if (!main || !selected) return;
        editObjective(draft, data, main.objectiveId, next => {
            if (!waveIds.length) references = deleteStartingWaveSchedule(edited, draft, data, next, selected).references.length;
            else edited.waveHosts = switchStartingWaves(edited, draft, data, next, selected, waveIds, rows).waveHosts;
        });
    };
    const write = (waveIds: readonly string[], rows: {delay?: number; alarm?: boolean} = {}) =>
        startingMutate((draft, edited) => assignStarting(draft, edited, waveIds, rows));
    return (
        <MapEffectHostContext.Provider value={host}>
            <div id="selection-form" className="grid min-w-0" data-inspector-detail={PANEL}>
                {kept ? (
                    <p className="map-help" role="status" data-starting-wave-kept="">
                        {t('mapLevel.startingWaveKept', {count: kept})}
                    </p>
                ) : null}
                {wave ? (
                    <ListDetailPane key={wave.id} label={wave.name} title={wave.name} status={waveSummary(game, data, wave)} data-wave-list-summary={wave.id}>
                        <WaveSettings
                            store={store}
                            project={project}
                            game={game}
                            data={data}
                            wave={wave}
                            hosts={waveUsage(project, game, data).get(wave.id) ?? []}
                            mutate={waveMutate}
                            openLocal={openLocal}
                            onDeleted={afterWaveDelete}
                        />
                    </ListDetailPane>
                ) : id === SCOUTS ? (
                    <ListDetailPane
                        label={t('mapLevel.scoutReinforcements')}
                        title={t('mapLevel.scoutReinforcements')}
                        status={scoutWaves.length ? scoutWaves.map(wave => wave.name).join(' · ') : scoutRowText(game, data)}
                        data-scout-detail="true"
                    >
                        <p className="map-help" data-scout-priority-hint="">
                            {t('mapLevel.scoutPriorityHint')}
                        </p>
                        <HostWaveList
                            project={project}
                            game={game}
                            data={data}
                            host={scoutHost}
                            waves={scoutWaves}
                            mutate={waveMutate}
                            label={t('mapWaves.hostList.scoutTitle')}
                            assign={(draft, edited, ids) =>
                                writeHostWaves(edited, draft, data, scoutHost, resolveWavePickerIds(edited, draft, data, scoutWaves, ids))
                            }
                            onChange={waveIds => waveMutate((draft, edited) => writeHostWaves(edited, draft, data, scoutHost, waveIds))}
                            data-scout-waves=""
                        />
                        <ScoutOverridesSection store={store} project={project} />
                    </ListDetailPane>
                ) : selected && main ? (
                    <ListDetailPane
                        label={startingTitle(project, game, data, selected)}
                        title={startingTitle(project, game, data, selected)}
                        status={startingRowText(project, game, data, selected)}
                        data-starting-wave-detail={selected.id}
                        actions={
                            <>
                                {!selected.custom ? <MapInfo title={t('mapLevel.importedWave')}>{t('mapLevel.importedWaveHelp')}</MapInfo> : null}
                                <IconButton
                                    variant="destructive-ghost"
                                    label={t('map.delete') + ' ' + startingTitle(project, game, data, selected)}
                                    icon={<Trash2 />}
                                    size="icon-sm"
                                    onClick={() => write([])}
                                />
                            </>
                        }
                    >
                        <HostWaveList
                            project={project}
                            game={game}
                            data={data}
                            waves={scheduleWaves(project, selected)}
                            mutate={startingMutate}
                            label={t('mapWaves.hostList.startingTitle')}
                            host={
                                selected.custom
                                    ? {
                                          kind: 'starting',
                                          type: 'WardenObjective',
                                          id: main.objectiveId,
                                          effectId: selected.id.slice(startingWaveAuthorPrefix.length),
                                          delay: selected.delay,
                                          alarm: selected.alarm
                                      }
                                    : null
                            }
                            assign={assignStarting}
                            onChange={write}
                            data-starting-waves={selected.id}
                        >
                            {!selected.custom ? (
                                <WaveRoster
                                    game={game}
                                    data={data}
                                    rows={selected.rows.flatMap(row =>
                                        populationRows(blockFor(game, data, 'SurvivalWavePopulation', nativeNumber(row.WavePopulation) ?? 0))
                                    )}
                                />
                            ) : null}
                        </HostWaveList>
                        <MapField
                            control="map-reinforcements.waveStartDelay"
                            value={selected.delay}
                            onCommit={delay => write(selected.waveIds ?? [], {delay})}
                        />
                        <MapField control="map-reinforcements.waveAlarm" value={selected.alarm} onCommit={alarm => write(selected.waveIds ?? [], {alarm})} />
                    </ListDetailPane>
                ) : null}
            </div>
        </MapEffectHostContext.Provider>
    );
}
