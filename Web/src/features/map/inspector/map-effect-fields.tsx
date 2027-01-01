import {loadAudioNames} from '../../audio/audio-names.ts';
import {mapControl, mapControlHelp, mapControlChoices, mapControlText, mapControlsVisible} from '../../../forge/map/map-fields.ts';

import {MapField, MapDraftContext, type Choice} from './map-fields.tsx';
import {createContext, useContext, useEffect, useMemo, useRef, useState} from 'react';
import {Clock3, Music, Timer, Trash2} from 'lucide-react';
import {PropertyRow, PropertyText} from '../../../shared/ui/property-row.tsx';
import {SelectField} from '../../../shared/ui/select.tsx';
import {levelObjectiveLayerChoices} from '../../logic/logic-objective-choices.ts';
import {getLanguage, t, localized} from '../../../shared/i18n/i18n.ts';
import {Button, IconButton} from '../../../shared/ui/button.tsx';
import {notify} from '../../../shared/ui/toast.tsx';
import {Combobox} from '../../../shared/ui/combobox.tsx';
import {blockFor} from '../../../forge/map/map-native-lookup.ts';
import {nativeNumber, nativeObject, nativeObjects, nativeString} from '../../../forge/map/map-native-values.ts';
import {type NativeEditingDocument, type NativeGameData} from '../../../forge/map/map-native-types.ts';
import {runnableEnemies} from '../../../forge/map/map-enemy-runtime-requirements.ts';
import {
    behaviorOnlyActions,
    controlEffectGroups,
    dimensionActions,
    effectMember,
    sceneObjectNames,
    triggerSourceNames,
    terminalActions,
    type ControlEffectGroup,
    type ControlEventOptions,
    type EffectMember,
    type SwitchState
} from '../../../forge/map/map-native-commands.ts';
import type {MapProject, MapWave, MapWaveStart, NativeBlock, NativeMapProject} from '../../../forge/map/map-types.ts';
import {setWaveStarts, storedWaveHost, storedWaveStarts, type MapWaveHost} from '../../../forge/map/map-wave-data.ts';
import {nativeAudioCatalog} from '../../../forge/map/map-native-audio.ts';
import type {CustomSound} from '../../../forge/custom-sound.ts';
import type {AudioSource} from '../../../forge/resource-contracts.ts';
import {sceneScanHosts, sceneScans} from '../../../forge/map/map-native-scene-scan.ts';
import {zoneAliases, zoneAliasText, zoneTitle} from '../../../forge/map/map-zone-alias.ts';
import {enemyDisplayName} from '../map-wave-roster.tsx';
import {scanPresetLabels} from '../../../forge/map/map-scan-names.ts';
import {useMapEffectHost, type MapEffectHost} from './map-effect-host.tsx';
import {waveById, assignEventWaveLists, writeHostWaves} from '../../../forge/map/map-waves.ts';
import {HostWaveList, WaveDraftContext, useWaveDraft} from '../level/map-wave-list.tsx';
import {resolveWavePickerIds, wavePickerRows} from '../../../forge/map/map-wave-picker.ts';
import {collectNativeEvents} from '../../../forge/map/map-native-event-index.ts';
import {waveHostNativeRows} from '../../../forge/map/map-wave-hosts.ts';
import {dimensionName} from '../../../forge/map/map-dimensions.ts';
import type {NativeEdit, NativeMutate} from './map-native-editor-model.ts';
import {FogFields, NativeFogPicker, fogChanges} from '../level/map-environment-panel.tsx';
import {readNativeFog, writeNativeFog} from '../../../forge/map/map-native-fog.ts';
import type {FogSettings} from '../../../forge/map/map-environment.ts';
import {noiseRadiusDefault} from '../../../forge/map/map-zone-events.ts';
import {TextResourceField} from './text-resource-field.tsx';
import {copyNativeText, nativeTextResource} from '../../../forge/map/map-native-text.ts';
import {MapNativeTextField} from './map-native-text-field.tsx';
import type {JsonValue} from '../../../forge/contracts.ts';
import {mapWaveResources, type MapWaveResource} from '../../../forge/map/map-wave-resources.ts';
import {nativeAchievementKeys} from '../../../forge/map/map-native-achievements.ts';
import {EventPositionField} from './map-event-position-field.tsx';
import {errorMessage} from '../../../forge/json.ts';

/** 维度的名字：作者起过名就用名字，没起过名用序号。 */
function dimensionLabel(project: MapProject, index: number): string {
    const row = project.native?.dimensions.find(dimension => dimension.index === index),
        name = row ? dimensionName(project, row.id).trim() : '';
    return name && name !== String(index) ? name : t('mapNativeCommandUi.dimensionN', {n: index});
}
export function MapEffectSummary({value, game, data}: {value: ControlEventOptions; game: NativeEditingDocument; data: NativeGameData}) {
    const text = nativeTextResource(game, data, value.message),
        message = text?.texts[text.primaryLanguage];
    return (
        <span className="map-effect-preview">
            <span className="map-effect-delay">
                <Clock3 aria-hidden="true" />
                <span>{t('mapInspector.delayLabel')}</span>
                <b>{t('mapInspector.secondsValue', {seconds: value.delay ?? 0})}</b>
            </span>
            {value.action === 'timer-add' ? (
                <span className="map-effect-delay">
                    <Timer aria-hidden="true" />
                    <b>{t('mapNativeCommandUi.timerAddSummary', {seconds: value.seconds ?? 0})}</b>
                </span>
            ) : null}
            {value.source ? <span className="map-effect-message">{t('mapNativeCommandUi.triggerSourceSummary', {name: value.source})}</span> : null}
            {message ? <span className="map-effect-message">{message}</span> : null}
            {value.action === 'reinforcements' && value.waveIds?.length && value.project ? (
                <span className="map-effect-message" data-effect-wave-name="">
                    {value.waveIds.map(id => waveById(value.project!, id)?.name ?? t('mapInspector.whenDo.waveMissing')).join(' · ')}
                </span>
            ) : null}
        </span>
    );
}

/** 原生事件是唯一的真源：一组效果按一条来改、来删。刷波次的效果只记它用清单里的哪条波次，
 *  波次自己的敌人、节奏和出怪位置在「刷怪节奏 › 波次清单」里改，侧栏不嵌第二个波次编辑器。
 *  `waves` 不再读取：目标与场景扫描的调用方还在传，由它们的负责方删掉后把这个字段一起去掉。 */
/** 事件效果表单所在的宿主事件块（布局或目标）：给了它，「刷波次」的名单就能设开始时机，并随表单的一次保存写进工程；没给（保存走不到工程）就不显示这个选项。 */
const EventWaveOwnerContext = createContext<{type: string; id: number} | null>(null);
export function MapSavedEffects({
    project,
    game,
    data,
    layoutId,
    events,
    timing,
    onReplace,
    write,
    onInspect,
    waves
}: {
    project: MapProject;
    game: NativeEditingDocument;
    data: NativeGameData;
    layoutId: number;
    events: NativeBlock[];
    timing?: string;
    onReplace: (member: EffectMember, value: ControlEventOptions | null) => boolean;
    /** 宿主给了保存入口（`MapEffectHostContext`）时，改好的效果经它保存：选了「我的敌人」作品也在同一笔改动里装进关卡。 */
    write?: (member: EffectMember, value: ControlEventOptions) => NativeEdit;
    onInspect?: (index: number) => void;
    waves?: {type: string; id: number; mutate: NativeMutate};
}) {
    const [editing, setEditing] = useState<{id: string; value: ControlEventOptions} | null>(null),
        current = useRef(editing);
    current.current = editing;
    const [failure, setFailure] = useState(''),
        [saving, setSaving] = useState(false),
        pending = useRef(false);
    const drafts = useContext(MapDraftContext),
        host = useMapEffectHost(),
        groups = controlEffectGroups(events, game, data, project);
    const waveDraft = useWaveDraft(project, game, data);
    const [imported, setImported] = useState<{
        group: string;
        host: MapWaveHost;
        ids: string[];
        rows: MapWave[];
        sources: (number | null)[];
        starts: MapWaveStart[];
        snapshot: string;
    } | null>(null);
    // 保存走工程的两条路（宿主的一笔保存、目标 / 场景自己的保存）里，效果所在的事件块；另一条路写不到开始时机。
    const startOwner = write && (host || waves) ? (waves ? {type: waves.type, id: waves.id} : {type: 'LevelLayout', id: layoutId}) : null;
    const applyStarts = (draft: NativeEditingDocument, edited: MapProject, effect: ControlEventOptions) => {
        if (!startOwner || !effect.effectId || !effect.waveStarts) return;
        setWaveStarts(edited, storedWaveHost(draft, {kind: 'event', type: startOwner.type, id: startOwner.id, effectId: effect.effectId}), effect.waveStarts);
    };
    const openImported = (group: string, event: NativeBlock) => {
        try {
            for (const type of ['LevelLayout', 'WardenObjective'])
                for (const block of [...new Map([...(data[type]?.Blocks ?? []), ...(game.blocks[type] ?? [])].map(row => [row.persistentID, row])).values()]) {
                    const entry = collectNativeEvents(type, block.persistentID, block).find(entry => entry.event === event);
                    if (entry) {
                        const target: MapWaveHost = {
                            kind: 'event',
                            type,
                            id: block.persistentID,
                            ...(nativeString(event.authorId)?.match(/^fx\/[^/]+\/reinforcements\//) ? {effectId: group} : {path: entry.path})
                        };
                        const rows = wavePickerRows(project, game, data, target),
                            ids = rows.map(wave => wave.id);
                        waveDraft.clear();
                        setFailure('');
                        setEditing(null);
                        setImported({
                            group,
                            host: target,
                            ids,
                            rows: structuredClone(rows),
                            sources: ids.map((_, index) => index),
                            starts: storedWaveStarts(project, storedWaveHost(game, target), ids.length),
                            snapshot: JSON.stringify(waveHostNativeRows(target, game, data).map(row => row.node))
                        });
                        return;
                    }
                }
            notify(t('map.changedProject'));
        } catch (error) {
            notify(errorMessage(error));
        }
    };
    const save = (member: EffectMember, value: ControlEventOptions) => {
        if (drafts && !drafts.commitAll().ok) return;
        setFailure('');
        const fail = (error: unknown) => setFailure(errorMessage(error));
        const prepared = waveDraft.prepare([value]);
        if (!host && waves && write) {
            try {
                if (
                    waves.mutate((draft, edited) => {
                        waveDraft.apply(draft, edited, prepared, prepared);
                        write(member, nativeEffect(value, edited, draft))(draft, edited);
                        assignEventWaveLists(edited, draft, data, value.effectId ? [value.effectId] : []);
                        applyStarts(draft, edited, value);
                    })
                ) {
                    waveDraft.clear();
                    setEditing(null);
                }
            } catch (error) {
                fail(error);
            }
            return;
        }
        if (!host || !write) {
            try {
                if (onReplace(member, nativeEffect(value, project, game))) setEditing(null);
            } catch (error) {
                fail(error);
            }
            return;
        }
        void host
            .commit(prepared, (draft, edited, [resolved]) => {
                waveDraft.apply(draft, edited, prepared, [resolved]);
                write(member, nativeEffect(resolved, edited, draft))(draft, edited);
                assignEventWaveLists(edited, draft, data, resolved.effectId ? [resolved.effectId] : []);
                applyStarts(draft, edited, {...resolved, waveStarts: value.waveStarts});
            })
            .then(ok => {
                if (ok) {
                    waveDraft.clear();
                    setEditing(null);
                }
            }, fail);
    };
    const saveImported = () => {
        if (pending.current || !imported || (drafts && !drafts.commitAll().ok)) return;
        const mutate = host?.mutate ?? waves?.mutate;
        if (!mutate) return;
        setFailure('');
        const fail = (error: unknown) => setFailure(errorMessage(error));
        const shown = imported.rows,
            prepared = waveDraft.prepare([{action: 'reinforcements', zoneIndex: 0, waveIds: imported.ids}]);
        const apply = (draft: NativeEditingDocument, edited: MapProject, resolved: readonly ControlEventOptions[]) => {
            if (JSON.stringify(waveHostNativeRows(imported.host, draft, data).map(row => row.node)) !== imported.snapshot) throw Error(t('map.changedProject'));
            waveDraft.apply(draft, edited, prepared, resolved);
            writeHostWaves(edited, draft, data, imported.host, resolveWavePickerIds(edited, draft, data, shown, imported.ids), imported.sources);
            setWaveStarts(edited, storedWaveHost(draft, imported.host), imported.starts);
        };
        const done = (ok: boolean) => {
            if (ok) {
                waveDraft.clear();
                setImported(null);
            }
        };
        const finish = () => {
            pending.current = false;
            setSaving(false);
        };
        pending.current = true;
        setSaving(true);
        if (host)
            void host
                .commit(prepared, (draft, edited, resolved) => apply(draft, edited, resolved))
                .then(done, fail)
                .finally(finish);
        else
            try {
                done(mutate((draft, edited) => apply(draft, edited, prepared)));
            } catch (error) {
                fail(error);
            } finally {
                finish();
            }
    };
    return (
        <div className="map-saved-effects">
            {groups.map(group => {
                const options = formEffect(group),
                    event = events[group.indices[0]],
                    isWave = !!nativeString(event.authorId)?.match(/^fx\/[^/]+\/reinforcements\//),
                    title = isWave
                        ? t('mapShell.reinforcements')
                        : t(terminalActions.find(row => row[0] === options?.action || (!options && row[2] === event.Type))?.[1] ?? 'mapShell.event');
                const selected = editing?.id === group.id;
                const importedHost = imported?.group === group.id ? imported.host : null;
                const importedRows = imported?.group === group.id ? imported.rows : [];
                const importedWaves =
                    imported?.group === group.id
                        ? imported.ids.flatMap(id => {
                              const row = waveById(waveDraft.project, id) ?? importedRows.find(row => row.id === id);
                              return row ? [row] : [];
                          })
                        : [];
                const importedMutate = host?.mutate ?? waves?.mutate;
                return (
                    <section className="map-saved-effect" key={group.id}>
                        <div className="map-saved-effect-row">
                            <button
                                type="button"
                                disabled={saving}
                                onClick={() => {
                                    if (options) {
                                        waveDraft.clear();
                                        setFailure('');
                                        setImported(null);
                                        setEditing({id: group.id, value: structuredClone(options)});
                                    } else if ((isWave || event.Type === 9) && (host || waves)) openImported(group.id, event);
                                    else onInspect?.(group.indices[0]);
                                }}
                            >
                                {timing ? <span className="map-saved-effect-timing">{timing}</span> : null}
                                <strong>{title}</strong>
                                {options ? (
                                    <MapEffectSummary value={options} game={game} data={data} />
                                ) : (
                                    <span>{t('mapInspector.effectDelaySummary', {seconds: nativeNumber(event.Delay) ?? 0})}</span>
                                )}
                            </button>
                            <IconButton
                                variant="destructive-ghost"
                                label={t('mapShell.removeEffect')}
                                icon={<Trash2 />}
                                size="icon-xs"
                                disabled={saving}
                                onClick={() => {
                                    if (onReplace(effectMember(group), null)) {
                                        waveDraft.clear();
                                        setFailure('');
                                        setEditing(null);
                                        setImported(null);
                                    }
                                }}
                            />
                        </div>
                        {importedHost && importedMutate ? (
                            <WaveDraftContext.Provider value={waveDraft}>
                                <fieldset className="map-effect-edit" disabled={saving}>
                                    <HostWaveList
                                        project={waveDraft.project}
                                        game={waveDraft.game}
                                        data={data}
                                        host={importedHost}
                                        waves={importedWaves}
                                        label={t('mapInspector.whenDo.wave')}
                                        onChange={() => {}}
                                        starts={imported!.starts}
                                        onChangeStaged={(ids, starts, indices) =>
                                            setImported(current =>
                                                current
                                                    ? {...current, ids, starts, sources: indices.map(index => (index === null ? null : current.sources[index]))}
                                                    : null
                                            )
                                        }
                                    />
                                    {failure ? (
                                        <p role="alert" className="m-0 text-ui-sm text-danger-ink">
                                            {failure}
                                        </p>
                                    ) : null}
                                    <div className="map-effect-save">
                                        <Button
                                            size="sm"
                                            variant="secondary"
                                            onClick={() => {
                                                setFailure('');
                                                waveDraft.clear();
                                                setImported(null);
                                            }}
                                        >
                                            {t('map.cancel')}
                                        </Button>
                                        <Button size="sm" onClick={saveImported}>
                                            {t('mapShell.saveEffects')}
                                        </Button>
                                    </div>
                                </fieldset>
                            </WaveDraftContext.Provider>
                        ) : null}
                        {selected ? (
                            <WaveDraftContext.Provider value={waveDraft}>
                                <EventWaveOwnerContext.Provider value={startOwner}>
                                    <div className="map-effect-edit">
                                        <MapEffectFields
                                            project={waveDraft.project}
                                            game={waveDraft.game}
                                            data={data}
                                            layoutId={layoutId}
                                            value={editing.value}
                                            onChange={value => {
                                                current.current = {id: group.id, value};
                                                setEditing(current.current);
                                            }}
                                        />
                                        {failure ? (
                                            <p role="alert" className="m-0 text-ui-sm text-danger-ink">
                                                {failure}
                                            </p>
                                        ) : null}
                                        <div className="map-effect-save">
                                            <Button
                                                size="sm"
                                                variant="secondary"
                                                onClick={() => {
                                                    setFailure('');
                                                    waveDraft.clear();
                                                    setEditing(null);
                                                }}
                                            >
                                                {t('map.cancel')}
                                            </Button>
                                            <Button size="sm" onClick={() => save(effectMember(group), current.current!.value)}>
                                                {t('mapShell.saveEffects')}
                                            </Button>
                                        </div>
                                    </div>
                                </EventWaveOwnerContext.Provider>
                            </WaveDraftContext.Provider>
                        ) : null}
                    </section>
                );
            })}
        </div>
    );
}

/** 敌人选单：游戏里能刷出来的敌人，加上宿主给的「我的敌人」作品（还没装进关卡的作品保存时才装）。 */
function enemyChoices(game: NativeEditingDocument, data: NativeGameData, host: MapEffectHost | null): Choice[] {
    const enemies = runnableEnemies(game, data).map(
        (enemy): Choice => ({
            value: String(enemy.persistentID),
            label: enemyDisplayName(game, data, enemy.persistentID),
            group: t('mapInspector.whenDo.enemiesInGame')
        })
    );
    return [...enemies, ...(host?.works.choices ?? [])];
}

/** 「刷波次」写进原生事件的样子：清单里的每种波次（按预算、按点数）都按同一条有序列表展开
 *  （`waveIds`，见 `map-native-commands.ts` 的增援编码）。没选波次是缺了引用，保存时报出来。 */
export function nativeEffect(effect: ControlEventOptions, project: MapProject, _game: NativeEditingDocument): ControlEventOptions {
    if (effect.action !== 'reinforcements') return effect;
    const waveIds = effect.waveIds ?? [];
    if (!waveIds.length || waveIds.some(id => !waveById(project, id))) throw Error(t('mapInspector.whenDo.chooseWave'));
    return {...effect, waveIds, waveEnemies: undefined};
}
/** 存好的一组效果在表单里的样子。 */
const formEffect = (group: ControlEffectGroup): ControlEventOptions | null => group.options;

/** 刷哪些波次：从本关的波次清单里挑一串，按顺序刷，同一条可以挑好几次；清单里没有合适的，旁边「新建波次」建一条就接在后面。
 *  波次的敌人、节奏和出怪位置都在「刷怪节奏 › 波次清单」里改，这里不嵌第二个波次编辑器。 */
const eventWaveHost: MapWaveHost = {kind: 'event', type: 'LevelLayout', id: 0};
function WavePickField({
    project,
    game,
    data,
    value,
    update
}: {
    project: MapProject;
    game: NativeEditingDocument;
    data: NativeGameData;
    value: ControlEventOptions;
    update: (patch: Partial<ControlEventOptions>) => void;
}) {
    const host = useMapEffectHost(),
        staged = useContext(WaveDraftContext),
        owner = useContext(EventWaveOwnerContext),
        live = staged?.project ?? host?.store.doc.project ?? project;
    const waves = (value.waveIds ?? []).flatMap(id => {
        const wave = waveById(live, id);
        return wave ? [wave] : [];
    });
    // 效果一选「刷波次」就有自己的编号，开始时机按「事件块 + 这条效果」存，保存时一起写进工程；没有事件块的表单不显示开始时机。
    const eventHost: MapWaveHost = owner
        ? {kind: 'event', type: owner.type, id: owner.id, ...(value.effectId ? {effectId: value.effectId} : {})}
        : eventWaveHost;
    const saved = owner && value.effectId ? storedWaveStarts(live, storedWaveHost(game, eventHost), waves.length) : undefined;
    return (
        <HostWaveList
            project={live}
            game={game}
            data={data}
            host={eventHost}
            waves={waves}
            mutate={host?.mutate}
            label={t('mapInspector.whenDo.wave')}
            onChange={waveIds => update({waveIds})}
            data-effect-wave={waves.map(wave => wave.id).join(' ')}
            {...(owner
                ? {
                      starts: value.waveStarts ?? saved,
                      onChangeStaged: (waveIds: string[], waveStarts: MapWaveStart[]) =>
                          update({waveIds, waveStarts, effectId: value.effectId ?? crypto.randomUUID()})
                  }
                : {})}
        />
    );
}

/** 效果选单按用途分组；没进任何组的（旧的单敌人波次）不在选单里出现。`allowed` 给了时只留这几种；
 *  没给时是原版事件表的效果，只有行为图才做得到的效果不列。 */
const effectActionChoices = (allowed?: readonly string[]): Choice[] =>
    mapControlChoices('map-effect-fields.action')
        .filter(row => (allowed ? allowed.includes(row.value) : !behaviorOnlyActions.has(row.value)))
        .map(row => (row.value === 'reinforcements' ? {...row, label: t('mapShell.reinforcements')} : row));
/** 没有参数或参数一眼看不出后果的效果：说清楚它在游戏里会发生什么。 */
const outcomeHelp: Partial<Record<string, string>> = {
    'complete-objective': 'mapNativeCommandUi.completeObjectiveHelp',
    win: 'mapNativeCommandUi.instantWinHelp',
    'win-on-death': 'mapNativeCommandUi.winOnDeathHelp',
    'lights-zone-toggle': 'mapNativeCommandUi.zoneLightsToggleHelp',
    'reset-timer': 'mapNativeCommandUi.resetTimerHelp',
    'event-break': 'mapNativeCommandUi.eventBreakHelp',
    'step-objective': 'mapNativeCommandUi.stepObjectiveHelp',
    'clear-dimension': 'mapNativeCommandUi.clearDimensionHelp',
    'stop-cycle': 'mapNativeCommandUi.stopCycleHelp'
};
/** 每种效果的场景物体候选取自原版里同类效果指名过的物体；点亮物体原版没有用例，候选取场景动画和导航标记用过的物体。 */
const objectTypes: Record<string, readonly number[]> = {
    'spawn-on-point': [16],
    animation: [15],
    'nav-marker': [17],
    'light-object': [15, 17, 23],
    'terminal-command': [21],
    'dimension-flash': [7, 8],
    'dimension-warp': [7, 8]
};
/** 终端命令显隐能指的命令：终端自己的五条自定义命令，和原版关卡里真的隐藏或开放过的内置命令（`TERM_Command`）。 */

/** 换一种效果时补上它自己的起始值；已经填过的同名值（延迟、提示文字）保留。 */
function actionDefaults(
    action: string,
    value: ControlEventOptions,
    dimensions: number[],
    fog: NativeBlock | undefined,
    enemyId: number | undefined
): Partial<ControlEventOptions> {
    return {
        waveEnemies: undefined,
        ...((action === 'fog' || action === 'fog-cycle') && fog ? {fog: structuredClone(fog)} : {}),
        ...(action === 'timer-add' ? {seconds: 60} : action === 'dimension-flash' ? {seconds: 10} : action === 'lights-zone' ? {seconds: 0} : {}),
        ...(action === 'spawn-on-point' || action === 'step-objective' ? {count: 1} : {}),
        ...(action === 'spawn-on-point' && !value.enemyId && enemyId ? {enemyId} : {}),
        ...(['lights-zone', 'animation', 'nav-marker', 'light-object', 'terminal-command'].includes(action) ? {enabled: true} : {}),
        ...(dimensionActions.has(action) ? {dimension: value.dimension || dimensions[0] || 0, clearDimension: false} : {}),
        ...(action === 'terminal-command' ? {terminalCommand: 38, terminalRule: 0} : {}),
        ...(action !== 'scan' ? {newSceneScan: undefined, staticPoints: undefined} : {}),
        ...(action === 'set-switch' ? {switchState: {index: 0, on: true}, when: undefined} : {switchState: undefined}),
        ...(action === 'fog-cycle' || action === 'stop-cycle' ? {cycle: {slot: 0, states: -1, seconds: 30, startDelay: 0}} : {}),
        ...(action === 'noise' ? {noiseRadius: value.noiseRadius ?? noiseRadiusDefault, noiseRadiusMin: value.noiseRadiusMin ?? 0} : {})
    };
}

/** 房间物体名：从候选里挑，或者直接输入房间里物体的名字。 */
const TYPED_OBJECT = '\u0000typed:';
interface ObjectNameProps {
    game: NativeEditingDocument;
    data: NativeGameData;
    label: string;
    value: string;
    onChange: (value: string) => void;
}
/** 场景物体：候选是原版关卡里同类效果指名过的物体。 */
function SceneObjectField({types, ...props}: ObjectNameProps & {types: readonly number[]}) {
    const {game, data} = props,
        names = useMemo(() => sceneObjectNames(game, data, types), [game, data, types]);
    return <ObjectNameField {...props} names={names} help={mapControlHelp('effect.object.sceneObject')} />;
}
/** 触发源：「区域里的物体被触发」时，被触发的是哪个房间物体；候选是原版关卡用过的触发源。 */
export function TriggerSourceField(props: Omit<ObjectNameProps, 'label'>) {
    const {game, data} = props,
        names = useMemo(() => triggerSourceNames(game, data), [game, data]);
    return (
        <ObjectNameField {...props} label={mapControlText('effect.object.triggerSource')} names={names} help={mapControlHelp('effect.object.triggerSource')} />
    );
}
function ObjectNameField({names, label, help, value, onChange}: Omit<ObjectNameProps, 'game' | 'data'> & {names: string[]; help: string}) {
    const [query, setQuery] = useState(value);
    useEffect(() => {
        setQuery(value);
    }, [value]);
    const typed = query.trim().slice(0, mapControl('effect.object.sceneObject').maxLength ?? undefined);
    const items = [...(value && !names.includes(value) ? [value] : []), ...names].map(name => ({value: name, label: name}));
    if (typed && !items.some(item => item.value === typed))
        items.push({value: TYPED_OBJECT + typed, label: t('mapNativeCommandUi.useObjectName', {name: typed})});
    return (
        <div className="grid gap-1">
            <Combobox
                label={label}
                placeholder={t('mapNativeCommandUi.sceneObjectPlaceholder')}
                emptyText={t('mapNativeCommandUi.sceneObjectEmpty')}
                clearLabel={t('mapNativeCommandUi.sceneObjectClear')}
                openLabel={t('mapNativeCommandUi.sceneObjectShow')}
                itemToString={item => (item.value.startsWith(TYPED_OBJECT) ? item.value.slice(TYPED_OBJECT.length) : item.label)}
                items={items}
                value={value || null}
                inputValue={query}
                onInputValueChange={setQuery}
                onValueChange={next => {
                    const name = next?.startsWith(TYPED_OBJECT) ? next.slice(TYPED_OBJECT.length) : (next ?? '');
                    setQuery(name);
                    if (name !== value) onChange(name);
                }}
            />
            <p className="map-help">{help}</p>
        </div>
    );
}

/** 地图效果「播放声音」还可以选作者自己的自定义声音：`sound` 是当前选中的声音，`carried` 是工程已经带着的声音。 */
interface CustomAudioChoice {
    sound?: CustomSound;
    carried: readonly CustomSound[];
    onChoose: (sound: CustomSound, source: AudioSource) => void;
}
/** 一段游戏声音或角色对话：显示音频库里的名字，按钮打开共用的声音选择器挑选、试听。
 *  门、终端、扫描和区域的每个时机都经这里选音频，没有只给某一种时机用的音频入口。
 *  给了 `custom` 时同一个按钮的选择器还带「我的」和「社区」两页，选作者自己的音频；没有第二个入口。 */
export function MapAudioField({
    purpose,
    label,
    value,
    onChange,
    custom
}: {
    purpose: 'sound' | 'dialogue';
    label: string;
    value: number;
    onChange: (id: number) => void;
    custom?: CustomAudioChoice;
}) {
    const life = useRef<AbortController | null>(null),
        [name, setName] = useState('');
    useEffect(() => {
        const own = new AbortController();
        life.current = own;
        return () => own.abort();
    }, []);
    useEffect(() => {
        if (!value || custom?.sound) {
            setName('');
            return;
        }
        let live = true;
        void loadAudioNames().then(
            names => {
                if (live) setName(names.get(`${purpose === 'dialogue' ? 'dialogue' : 'event'}:${value}`) ?? '');
            },
            () => {}
        );
        return () => {
            live = false;
        };
    }, [value, purpose, custom?.sound]);
    const pick = async () => {
        const {showAudioPickerDialog} = await import('../../audio/audio-picker-dialog.tsx');
        const next = await showAudioPickerDialog(
            custom
                ? {
                      purpose,
                      name: label,
                      value: value || undefined,
                      signal: life.current!.signal,
                      tabs: ['game', 'mine', 'community'],
                      tab: custom.sound ? 'mine' : 'game',
                      carried: custom.carried,
                      chosen: custom.sound?.reference
                  }
                : {purpose, name: label, value: value || undefined, signal: life.current!.signal}
        );
        if (next?.kind === 'game') onChange(next.id);
        else if (next?.kind === 'sound') custom?.onChoose(next.sound, next.source);
    };
    const shown = custom?.sound ? custom.sound.name : value ? name || String(value) : t('mapNativeAudio.noAudioChosen');
    // 一行：标签、现在选的音频名和打开选择器的图标。
    return (
        <PropertyRow label={label} width="wide" data-audio-id={value ? String(value) : ''} data-custom-audio={custom?.sound?.reference.id ?? ''}>
            <span className="flex w-full min-w-0 items-center justify-end gap-0.5">
                <PropertyText className={value || custom?.sound ? undefined : 'text-fg-3'}>{shown}</PropertyText>
                <IconButton size="icon-sm" label={t('audioPicker.pick')} icon={<Music />} onClick={() => void pick()} />
            </span>
        </PropertyRow>
    );
}

/** 两种状态的开关：开 / 关、播放 / 复位、显示 / 隐藏，用下拉框而不是勾选框，选项名直接读出来。 */
function StateField({control, value, onChange}: {control: string; value: boolean; onChange: (value: boolean) => void}) {
    return <MapField control={control} value={value ? 'on' : 'off'} onCommit={next => onChange(next === 'on')} />;
}

/** 「启动扫描」：启动一个已装好的场景扫描，或在关卡里空闲的扫描点上新装一个（先装成所选原版扫描，保存时才装）。
 *  改成自定义扫描、轮数、覆盖、警报与完成后的效果都在它所在区域的「场景扫描」里改；这里只多一个原版事件自带的「用固定扫描点」。 */
const NEW_SCAN = 'new:';
function StartScanFields({
    project,
    game,
    data,
    value,
    update
}: {
    project: MapProject;
    game: NativeEditingDocument;
    data: NativeGameData;
    value: ControlEventOptions;
    update: (patch: Partial<ControlEventOptions>) => void;
}) {
    const zoneOf = (layoutId: number, zoneIndex: number) =>
        Object.entries(game.bindings.zones).find(([, row]) => row.index === zoneIndex && game.bindings.layouts[row.layoutId]?.id === layoutId)?.[0];
    // A placed scan is named as the outline names it (standalone scan n, numbered within its zone) and a free host as the
    // scene-scan list does (original scan point n), never by the native object filter the game uses to find them.
    const scans = sceneScans(game, data);
    const placed = scans.flatMap(row => {
        const id = row.placement.authorId,
            zoneId = zoneOf(row.layoutId, row.zoneIndex);
        const name = t('mapInspector.resourceBehaviorScanNumber', {
            n: scans.filter(other => other.layoutId === row.layoutId && other.zoneIndex === row.zoneIndex).indexOf(row) + 1
        });
        return typeof id === 'string' && row.placement.ChainedPuzzle ? [{id, zoneId, label: (zoneId ? zoneTitle(project, zoneId) + ' · ' : '') + name}] : [];
    });
    const hosts = project.native ? sceneScanHosts(project as NativeMapProject, game, data).filter(host => host.available) : [];
    const fresh = value.newSceneScan,
        selected = fresh ? NEW_SCAN + fresh.hostKey : (value.sceneScanId ?? '');
    const choices: Choice[] = [
        ...placed.map((row): Choice => ({value: row.id, label: row.label, group: t('mapNativeCommandUi.scanPlaced')})),
        ...hosts.map(
            (host): Choice => ({
                value: NEW_SCAN + host.key,
                group: t('mapNativeCommandUi.scanNew'),
                label:
                    zoneTitle(project, host.zoneId) +
                    ' · ' +
                    t('mapNativeSceneScanUi.originalPoint', {n: hosts.filter(other => other.zoneId === host.zoneId).indexOf(host) + 1})
            })
        )
    ];
    const choose = (next: string) => {
        const host = next.startsWith(NEW_SCAN) ? hosts.find(row => row.key === next.slice(NEW_SCAN.length)) : undefined;
        update(
            host
                ? {sceneScanId: undefined, newSceneScan: {layoutId: host.layoutId, zoneIndex: host.zoneIndex, hostKey: host.key, scanId: host.scanId}}
                : {sceneScanId: next, newSceneScan: undefined}
        );
    };
    const presetLabels = scanPresetLabels(data.ChainedPuzzle?.Blocks ?? []);
    const presets: Choice[] = (data.ChainedPuzzle?.Blocks ?? []).map((row): Choice => [String(row.persistentID), presetLabels.get(row.persistentID)!]);
    const home = fresh ? zoneOf(fresh.layoutId, fresh.zoneIndex) : placed.find(row => row.id === value.sceneScanId)?.zoneId;
    if (!choices.length) return <p className="map-help">{t('mapNativeCommandUi.scanNone')}</p>;
    return (
        <>
            <MapField control="map-effect-fields.scanToStart" value={selected} popupClassName="map-spawn-select" choices={choices} onCommit={choose} />
            {fresh ? (
                <>
                    <MapField
                        control="map-effect-fields.scanSource.vanilla"
                        value={String(fresh.scanId)}
                        popupClassName="map-spawn-select"
                        choices={presets}
                        onCommit={scanId => update({newSceneScan: {...fresh, scanId: Number(scanId)}})}
                    />
                </>
            ) : null}
            <MapField control="map-effect-fields.scanStaticPoints" value={value.staticPoints === true} onCommit={staticPoints => update({staticPoints})} />
            {home ? <p className="map-help">{t('mapNativeCommandUi.scanEditWhere', {zone: zoneTitle(project, home)})}</p> : null}
        </>
    );
}

/** 关卡开关的编号与状态：设置开关时是要写入的状态，给其他效果把关时是要求的状态。 */
function SwitchFields({value, stateControl, onChange}: {value: SwitchState; stateControl: string; onChange: (value: SwitchState) => void}) {
    return (
        <div className="map-effect-timing">
            <MapField control="map-effect-fields.switchNumber" value={value.index} onCommit={index => onChange({...value, index})} />
            <StateField control={stateControl} value={value.on} onChange={on => onChange({...value, on})} />
        </div>
    );
}

/** `actions` 给了时只列这几种效果（翻译成行为图的时机只能用翻译得成卡片的那几种），维度效果也不再问落点和先清维度。 */
export function MapEffectFields({
    project,
    game,
    data,
    layoutId,
    value,
    onChange,
    lockedAction = false,
    actions
}: {
    project: MapProject;
    game: NativeEditingDocument;
    data: NativeGameData;
    layoutId: number;
    value: ControlEventOptions;
    onChange: (value: ControlEventOptions) => void;
    lockedAction?: boolean;
    actions?: readonly string[];
}) {
    const update = (patch: Partial<ControlEventOptions>) => onChange({...value, ...patch}),
        action = value.action,
        host = useMapEffectHost();
    const audio = useMemo(() => (action === 'sound' ? nativeAudioCatalog(data, game) : null), [data, game, action]);
    const zones = nativeObjects(blockFor(game, data, 'LevelLayout', layoutId)?.Zones);
    const aliases = zoneAliases(project);
    const zoneChoice = (zone: NativeBlock) => {
        const title = zoneAliasText(typeof zone.authorId === 'string' ? aliases.get(zone.authorId) : undefined);
        const name = typeof zone.name === 'string' ? zone.name.trim() : '';
        return [String(zone.LocalIndex), title + (name ? ' · ' + name : '')] as const;
    };
    // 全部维度，含引用原版、在这一关里没有布局的维度。
    const dimensions = Object.values(game.bindings.dimensions)
        .map(row => row.index)
        .sort((a, b) => a - b);
    // 门效果的目标门：宿主布局里的门照旧，另加别层现实世界里的门；次要 / 附加层的区域 0 是那一层的隔离门
    // （原版 R8C1 主要层终端开附加层就是这样写的）。值是「层:区域」，门在宿主层时 `doorLayer` 不写。
    const hostLayer = Object.values(game.bindings.layouts).find(row => row.id === layoutId)?.layer ?? 0;
    const layerLabel = (layer: number) => t(layer === 0 ? 'mapNativeChecks.main' : layer === 1 ? 'mapNativeChecks.secondary' : 'mapNativeChecks.overload');
    const doorChoices = [
        ...zones.map(zone => {
            const [index, label] = zoneChoice(zone);
            return {value: `${hostLayer}:${index}`, label, group: layerLabel(hostLayer)};
        }),
        ...Object.values(game.bindings.layouts)
            .filter(row => row.dimension === 0 && row.layer !== hostLayer)
            .sort((a, b) => a.layer - b.layer)
            .flatMap(row =>
                nativeObjects(blockFor(game, data, 'LevelLayout', row.id)?.Zones)
                    .filter(zone => zone.LocalIndex !== 0 || row.layer !== 0)
                    .map(zone => {
                        const [index, label] = zoneChoice(zone);
                        return {
                            value: `${row.layer}:${index}`,
                            label: zone.LocalIndex === 0 ? t('mapNativeCommandUi.bulkheadDoorOf', {layer: layerLabel(row.layer)}) : label,
                            group: layerLabel(row.layer)
                        };
                    })
            )
    ];
    const behavior = actions?.includes('start-wave') === true;
    const fogAction = action === 'fog' || action === 'fog-cycle',
        cycle = value.cycle ?? {slot: 0, states: -1, seconds: 30, startDelay: 0};
    const fog = value.fog ?? blockFor(game, data, 'FogSettings', value.fogId ?? nativeNumber(nativeObject(game.level.Expedition)?.FogSettings) ?? 0);
    const fogBaseId = value.fogId ?? nativeNumber(nativeObject(game.level.Expedition)?.FogSettings) ?? 0,
        fogBase = blockFor(game, data, 'FogSettings', fogBaseId);
    const fogValue = fog ? readNativeFog(fog) : null,
        changeFog = (next: FogSettings) => {
            if (!fog) return;
            if (fogBase && !fogChanges(next, readNativeFog(fogBase))) {
                update({fog: undefined});
                return;
            }
            const copy = structuredClone(fog);
            writeNativeFog(copy, next);
            update({fog: copy});
        };
    return (
        <div className="map-effect-fields">
            <MapField
                control="map-effect-fields.action"
                value={action}
                disabled={lockedAction}
                popupClassName="map-spawn-select"
                choices={effectActionChoices(actions)}
                onCommit={action =>
                    update({
                        action,
                        ...actionDefaults(action, value, dimensions, fog, runnableEnemies(game, data)[0]?.persistentID),
                        ...(behavior && action === 'fog' ? {fogId: data.FogSettings?.Blocks[0]?.persistentID, fog: undefined} : {})
                    })
                }
            />
            {action === 'start-wave' ? (
                <ZoneEventWaveField project={project} game={game} data={data} value={value.waveResource} onChange={waveResource => update({waveResource})} />
            ) : null}
            <MapField control="map-effect-fields.effectDelaySeconds" value={value.delay ?? 0} onCommit={delay => update({delay})} />
            {action === 'complete-objective' && (
                <PropertyRow label={t('logic.objectiveChoice.layer')}>
                    <SelectField
                        inline
                        label={t('logic.objectiveChoice.layer')}
                        value={String(value.doorLayer ?? value.layer ?? 0)}
                        items={levelObjectiveLayerChoices(project).map(row => ({
                            value: String(['main', 'secondary', 'third'].indexOf(row.value)),
                            label: row.label
                        }))}
                        onValueChange={next => update({layer: Number(next), doorLayer: Number(next)})}
                    />
                </PropertyRow>
            )}
            {value.source !== undefined ? <TriggerSourceField game={game} data={data} value={value.source} onChange={source => update({source})} /> : null}
            {action === 'reinforcements' ? (
                <>
                    <WavePickField project={project} game={game} data={data} value={value} update={update} />
                    <NativeWaveRequestFields
                        game={game}
                        data={data}
                        value={value.waveData ?? {}}
                        onChange={patch => update({waveData: {...value.waveData, ...patch}})}
                    />
                </>
            ) : null}
            {mapControlsVisible('map-effect-fields.visible.2', {action}) ? (
                <MapField
                    control="map-effect-fields.blackoutDurationSeconds"
                    value={value.blackoutDuration ?? 5}
                    onCommit={blackoutDuration => update({blackoutDuration})}
                />
            ) : null}
            {action.endsWith('-door') ? (
                <MapField
                    control="map-effect-fields.targetZoneDoorOrScan"
                    value={`${value.doorLayer ?? hostLayer}:${value.targetZone ?? value.zoneIndex}`}
                    popupClassName="map-spawn-select"
                    choices={doorChoices}
                    onCommit={choice => {
                        const [layer, targetZone] = choice.split(':').map(Number);
                        update({targetZone, doorLayer: layer === hostLayer ? undefined : layer});
                    }}
                />
            ) : null}
            {mapControlsVisible('map-effect-fields.visible.3', {action}) ? (
                <MapField
                    control="map-effect-fields.lightsZone"
                    value={String(value.targetZone ?? value.zoneIndex)}
                    popupClassName="map-spawn-select"
                    choices={zones.map(zoneChoice)}
                    onCommit={targetZone => update({targetZone: Number(targetZone)})}
                />
            ) : null}
            {mapControlsVisible('map-effect-fields.visible.4', {action}) ? (
                <div className="map-effect-timing">
                    <StateField
                        control="map-effect-fields.mapNativeCommandUi.zoneLightsState"
                        value={value.enabled === true}
                        onChange={enabled => update({enabled})}
                    />
                    <MapField control="map-effect-fields.lightsTransitionSeconds" value={value.seconds ?? 0} onCommit={seconds => update({seconds})} />
                </div>
            ) : null}
            {mapControlsVisible('map-effect-fields.visible.5', {action}) ? (
                <>
                    <MapField
                        control="map-effect-fields.enemyType.2"
                        value={String(value.enemyId ?? '')}
                        popupClassName="map-spawn-select"
                        choices={enemyChoices(game, data, host)}
                        onCommit={enemyId => {
                            host?.prepare(Number(enemyId));
                            update({enemyId: Number(enemyId)});
                        }}
                    />
                    <MapField control="map-effect-fields.spawnCount" value={value.count ?? 1} onCommit={count => update({count})} />
                </>
            ) : null}
            {action === 'spawn-on-point' && (
                <EventPositionField
                    project={project}
                    rooms={project.rooms.filter(room => {
                        const zone = game.bindings.zones[room.zoneId];
                        return zone && game.bindings.layouts[zone.layoutId]?.id === layoutId;
                    })}
                    value={value.position ?? [0, 0, 0]}
                    onChange={position => update({position})}
                />
            )}
            {action === 'achievement' && (
                <PropertyRow label={t('mapNativeCommandUi.achievement')}>
                    <SelectField
                        inline
                        label={t('mapNativeCommandUi.achievement')}
                        value={value.achievementKey ?? ''}
                        onValueChange={achievementKey => update({achievementKey})}
                        items={[
                            {value: '', label: t('mapNativeCommandUi.achievementChoose')},
                            ...nativeAchievementKeys(data).map(key => ({
                                value: key,
                                label: t('mapNativeCommandUi.achievementNumber', {n: key.replace(/^ACH_/, '')})
                            }))
                        ]}
                    />
                </PropertyRow>
            )}
            {objectTypes[action] && !(actions && dimensionActions.has(action)) ? (
                <SceneObjectField
                    game={game}
                    data={data}
                    types={objectTypes[action]}
                    value={value.object ?? ''}
                    onChange={object => update({object})}
                    label={mapControlText(
                        'effect.object.' +
                            (action === 'terminal-command'
                                ? 'terminalObject'
                                : action === 'spawn-on-point'
                                  ? 'spawnObject'
                                  : dimensionActions.has(action)
                                    ? 'landingObject'
                                    : 'sceneObject')
                    )}
                />
            ) : null}
            {action === 'animation' ? (
                <StateField
                    control="map-effect-fields.mapNativeCommandUi.animationState"
                    value={value.enabled === true}
                    onChange={enabled => update({enabled})}
                />
            ) : null}
            {action === 'nav-marker' ? (
                <StateField control="map-effect-fields.mapNativeCommandUi.markerState" value={value.enabled === true} onChange={enabled => update({enabled})} />
            ) : null}
            {action === 'light-object' ? (
                <StateField
                    control="map-effect-fields.mapNativeCommandUi.objectLightState"
                    value={value.enabled === true}
                    onChange={enabled => update({enabled})}
                />
            ) : null}
            {mapControlsVisible('map-effect-fields.visible.6', {action}) ? (
                <>
                    <MapField
                        control="map-effect-fields.terminalCommand"
                        value={String(value.terminalCommand ?? 38)}
                        popupClassName="map-spawn-select"
                        onCommit={terminalCommand => update({terminalCommand: Number(terminalCommand)})}
                    />
                    <StateField
                        control="map-effect-fields.mapNativeCommandUi.terminalCommandState"
                        value={value.enabled === true}
                        onChange={enabled => update({enabled})}
                    />
                    <MapField
                        control="map-effect-fields.shownCommandUsage"
                        value={String(value.terminalRule ?? 0)}
                        onCommit={rule => update({terminalRule: Number(rule)})}
                    />
                </>
            ) : null}
            {dimensionActions.has(action) ? (
                <MapField
                    control="map-effect-fields.dimension"
                    value={String(value.dimension ?? 0)}
                    popupClassName="map-spawn-select"
                    choices={[...new Set([0, ...dimensions, value.dimension ?? 0])].map(index => [
                        String(index),
                        index === 0 ? t('mapNativeCommandUi.reality') : dimensionLabel(project, index)
                    ])}
                    onCommit={dimension => update({dimension: Number(dimension), landingZone: undefined})}
                />
            ) : null}
            {mapControlsVisible('map-effect-fields.visible.7', {action}) ? (
                <MapField control="map-effect-fields.flashSeconds" value={value.seconds ?? 10} onCommit={seconds => update({seconds})} />
            ) : null}
            {!actions && (action === 'dimension-flash' || action === 'dimension-warp') ? (
                <MapField
                    control="map-effect-fields.clearDimensionFirst"
                    value={value.clearDimension === true}
                    onCommit={clearDimension => update({clearDimension})}
                />
            ) : null}
            {mapControlsVisible('map-effect-fields.visible.9', {action}) ? (
                <>
                    <div className="map-effect-timing">
                        <MapField
                            control="map-effect-fields.noiseRadiusMin"
                            value={value.noiseRadiusMin ?? 0}
                            onCommit={noiseRadiusMin => update({noiseRadiusMin})}
                        />
                        <MapField
                            control="map-effect-fields.noiseRadiusMax"
                            value={value.noiseRadius ?? noiseRadiusDefault}
                            onCommit={noiseRadius => update({noiseRadius})}
                        />
                    </div>
                </>
            ) : null}
            {mapControlsVisible('map-effect-fields.visible.10', {action}) ? (
                <MapField control="map-effect-fields.objectiveSteps" value={value.count ?? 1} onCommit={count => update({count})} />
            ) : null}
            {action === 'set-switch' ? (
                <SwitchFields
                    value={value.switchState ?? {index: 0, on: true}}
                    stateControl="effect.switch.set"
                    onChange={switchState => update({switchState})}
                />
            ) : null}
            {mapControlsVisible('map-effect-fields.visible.11', {action}) ? (
                <MapField control="map-effect-fields.cycleSlot" value={String(cycle.slot)} onCommit={slot => update({cycle: {...cycle, slot: Number(slot)}})} />
            ) : null}
            {mapControlsVisible('map-effect-fields.visible.12', {action}) ? (
                <>
                    <p className="map-help">{t('mapNativeCommandUi.fogCycleHelp')}</p>
                    <div className="map-effect-timing">
                        <MapField
                            control="map-effect-fields.cycleStateSeconds"
                            value={cycle.seconds}
                            onCommit={seconds => update({cycle: {...cycle, seconds}})}
                        />
                        <MapField
                            control="map-effect-fields.cycleStartDelay"
                            value={cycle.startDelay}
                            onCommit={startDelay => update({cycle: {...cycle, startDelay}})}
                        />
                    </div>
                    <MapField
                        control="map-effect-fields.cycleForever"
                        value={cycle.states === -1}
                        onCommit={forever => update({cycle: {...cycle, states: forever ? -1 : 2}})}
                    />
                    {mapControlsVisible('map-effect-fields.visible.13', {cycle}) ? (
                        <MapField control="map-effect-fields.cycleStates" value={cycle.states} onCommit={states => update({cycle: {...cycle, states}})} />
                    ) : null}
                </>
            ) : null}
            {action === 'scan' ? <StartScanFields project={project} game={game} data={data} value={value} update={update} /> : null}
            {action === 'sound' ? (
                <MapAudioField
                    label={mapControlText('map-effect-fields.mapNativeCommands.playGameSound')}
                    purpose="sound"
                    value={value.soundId ?? 0}
                    onChange={id =>
                        update({
                            soundId: id,
                            audioClip: undefined,
                            audioSource: undefined,
                            subtitleId: audio!.sounds.find(sound => sound.id === id)?.subtitleId ?? 0
                        })
                    }
                    custom={{
                        sound: value.audioClip,
                        carried: value.project?.audio ?? [],
                        onChoose: (sound, source) => update({audioClip: sound, audioSource: source, soundId: 0, subtitleId: 0})
                    }}
                />
            ) : null}
            {action === 'dialogue' ? (
                <MapAudioField
                    label={mapControlText('map-effect-fields.mapNativeCommands.playCharacterDialogue')}
                    purpose="dialogue"
                    value={value.dialogueId ?? 0}
                    onChange={id => update({dialogueId: id})}
                />
            ) : null}
            {mapControlsVisible('map-effect-fields.visible.14', {action}) ? (
                <MapField control="map-effect-fields.timerSeconds" value={value.seconds ?? 60} onCommit={seconds => update({seconds})} />
            ) : null}
            {mapControlsVisible('map-effect-fields.visible.15', {action}) ? (
                <>
                    <TextResourceField
                        label={mapControlText('map-effect-fields.subObjectiveHeader')}
                        value={copyNativeText(game, data, value.header)}
                        onChange={header => update({header})}
                    />
                    <TextResourceField
                        label={mapControlText('map-effect-fields.subObjectiveText')}
                        value={copyNativeText(game, data, value.subObjective)}
                        onChange={subObjective => update({subObjective})}
                    />
                </>
            ) : null}
            {outcomeHelp[action] ? <p className="map-help">{t(outcomeHelp[action])}</p> : null}
            <TextResourceField
                label={mapControlText(action === 'message' ? 'effect.messageText' : 'effect.messageOptional')}
                value={copyNativeText(game, data, value.message)}
                onChange={message => update({message})}
            />
            {action === 'dimension-flash' ? (
                <TextResourceField
                    label={t('mapNativeCommandUi.flashReturnMessage')}
                    value={copyNativeText(game, data, value.returnMessage)}
                    onChange={returnMessage => update({returnMessage})}
                />
            ) : null}
            {fogAction ? (
                <NativeFogPicker
                    label={mapControlText('map-effect-fields.fogPreset')}
                    data={data}
                    blocks={behavior ? undefined : game.blocks.FogSettings}
                    value={fogBaseId}
                    fog={value.fog && fogBase ? (fogValue ?? undefined) : undefined}
                    base={fogBase ? readNativeFog(fogBase) : undefined}
                    onPick={fogId => update({fogId, fog: undefined})}
                    onTune={behavior ? undefined : block => update({fogId: block.persistentID, fog: structuredClone(block)})}
                    onRevert={() => update({fog: undefined})}
                />
            ) : null}
            {fogAction && fogValue ? (
                <>
                    <MapField
                        control="map-effect-fields.fogTransitionSeconds"
                        value={value.fogTransition ?? 3}
                        onCommit={fogTransition => update({fogTransition})}
                    />
                    {behavior || !value.fog ? null : <FogFields fog={fogValue} base={fogBase ? readNativeFog(fogBase) : undefined} onCommit={changeFog} />}
                </>
            ) : null}
            {mapControlsVisible('map-effect-fields.visible.18', {action}) ? (
                <section className="map-effect-gate">
                    <MapField
                        control="map-effect-fields.switchGate"
                        value={!!value.when}
                        onCommit={gated => update({when: gated ? {index: 0, on: true} : undefined})}
                    />
                    {value.when ? <SwitchFields value={value.when} stateControl="effect.switch.required" onChange={when => update({when})} /> : null}
                </section>
            ) : null}
        </div>
    );
}

/** Existing native request fields, shared by terminal/door events and objective hosts. */
export function WaveIntelField({
    game,
    data,
    value,
    onChange
}: {
    game: NativeEditingDocument;
    data: NativeGameData;
    value: unknown;
    onChange: (value: JsonValue) => void;
}) {
    const root = 'event.WardenObjectiveEventData.EnemyWaveData.IntelMessage';
    return (
        <div data-wave-intel>
            <MapNativeTextField control={root} view={game} data={data} value={value} onCommit={onChange} />
        </div>
    );
}
function NativeWaveRequestFields({
    game,
    data,
    value,
    onChange
}: {
    game: NativeEditingDocument;
    data: NativeGameData;
    value: NonNullable<ControlEventOptions['waveData']>;
    onChange: (patch: NonNullable<ControlEventOptions['waveData']>) => void;
}) {
    const root = 'event.WardenObjectiveEventData.EnemyWaveData.';
    return (
        <section className="grid gap-1" data-native-wave-request>
            <MapField control={root + 'AreaDistance'} value={value.AreaDistance ?? 1} onCommit={AreaDistance => onChange({AreaDistance})} />
            <MapField control={root + 'SpawnDelay'} value={value.SpawnDelay ?? 0} onCommit={SpawnDelay => onChange({SpawnDelay})} />
            <MapField control={root + 'TriggerAlarm'} value={value.TriggerAlarm === true} onCommit={TriggerAlarm => onChange({TriggerAlarm})} />
            <MapField
                control={root + 'WorldEventObjectFilterSpawnPoint'}
                value={value.WorldEventObjectFilterSpawnPoint ?? ''}
                onCommit={WorldEventObjectFilterSpawnPoint => onChange({WorldEventObjectFilterSpawnPoint: WorldEventObjectFilterSpawnPoint || undefined})}
            />
            <WaveIntelField game={game} data={data} value={value.IntelMessage ?? 0} onChange={IntelMessage => onChange({IntelMessage})} />
        </section>
    );
}

function ZoneEventWaveField({
    project,
    game,
    data,
    value,
    onChange
}: {
    project: MapProject;
    game: NativeEditingDocument;
    data: NativeGameData;
    value: ControlEventOptions['waveResource'];
    onChange: (value: NonNullable<ControlEventOptions['waveResource']>) => void;
}) {
    const [rows, setRows] = useState<MapWaveResource[]>([]),
        [error, setError] = useState('');
    useEffect(() => {
        let live = true;
        void mapWaveResources('preview', project, game, data).then(
            rows => {
                if (live) {
                    setRows(rows);
                    setError('');
                }
            },
            error => {
                if (live) setError(errorMessage(error));
            }
        );
        return () => {
            live = false;
        };
    }, [project, game, data]);
    const key = (row: {host: string; ordinal: number}) => JSON.stringify([row.host, row.ordinal]);
    return (
        <>
            {error ? <p role="alert">{error}</p> : null}
            <MapField
                control="map-effect-fields.spawnWave"
                value={value ? key(value) : ''}
                choices={[
                    ['', t('mapShell.waveSpawn.libraryNone')],
                    ...rows.map(row => ({
                        value: key(row),
                        label: localized({zh: row.nameZh, en: row.name}) + (row.unreadable ? ' · ' + row.unreadable : ''),
                        disabled: !!row.unreadable
                    }))
                ]}
                onCommit={value => {
                    const row = rows.find(row => key(row) === value);
                    if (row?.unreadable) {
                        setError(row.unreadable);
                        return false;
                    }
                    if (row) {
                        setError('');
                        onChange({host: row.host, ordinal: row.ordinal});
                    }
                }}
            />
        </>
    );
}
