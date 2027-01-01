/** 波次清单（合同 §4.2.10 的关卡波次库）：本关每条具名波次在这里新建、改名、改敌人和出怪位置，并写明它用在哪里。
 *
 *  作者定的波次只给点数上限和允许出现的敌人
 *  （每个原版档位一种敌人），游戏按当前难度的档位费用记账，只数不固定。导入的原版波次是「按点数」，保留原版的敌人池和节奏。
 *
 *  每个刷怪的地方（警报门整套扫描、第几个扫描、终端命令、区域事件、目标、反应堆、开局与侦察增援）都用
 *  `HostWaveList` 从清单里挑一串波次：有顺序，同一条可以挑好几次。改清单里的一条，用到它的每一处一起变。 */
import {createContext, useCallback, useContext, useMemo, useState, type ReactNode} from 'react';
import {ArrowDown, ArrowRight, ArrowUp, ListOrdered, ListPlus, MapPin, Plus, Trash2, Waves} from 'lucide-react';
import {t} from '../../../shared/i18n/i18n.ts';
import {Button, IconButton} from '../../../shared/ui/button.tsx';
import {ListRow} from '../../../shared/ui/list-row.tsx';
import {LoadingCard} from '../../../shared/ui/loading-state.tsx';
import {NumberField} from '../../../shared/ui/number-field.tsx';
import {SelectField} from '../../../shared/ui/select.tsx';
import {ToggleGroup, ToggleGroupItem} from '../../../shared/ui/toggle-group.tsx';
import {DialogShell, useDialogPrimary} from '../../../shared/editor/dialog-shell.tsx';
import {PairCells, PropertyGroup, PropertyRow} from '../../../shared/ui/property-row.tsx';
import {Switch} from '../../../shared/ui/switch.tsx';
import {Slider} from '../../../shared/ui/slider.tsx';
import {Collapsible, CollapsibleContent, CollapsibleTrigger} from '../../../shared/ui/collapsible.tsx';
import {PanelWarning} from '../../../shared/ui/panel-section.tsx';
import {notify} from '../../../shared/ui/toast.tsx';
import {unlocatableSpawnRooms} from '../../../forge/map/map-wave-anchors.ts';
import {blockFor} from '../../../forge/map/map-native-lookup.ts';
import {nativeEnum} from '../../../forge/map/native-schema.ts';
import {mapFields} from '../../../forge/map/map-fields.ts';
import {nativeSingleMax} from '../../../forge/native-single.ts';
import {usualRangeHint} from '../../../forge/usual-range.ts';
import {nativeNumber, nativeObject, nativeObjects, nativeString} from '../../../forge/map/map-native-values.ts';
import {zoneTitle} from '../../../forge/map/map-zone-alias.ts';
import {listObjectiveContexts} from '../../../forge/map/map-native-objective-context.ts';
import {type NativeEditingDocument, type NativeGameData} from '../../../forge/map/map-native-types.ts';
import {runnableEnemies} from '../../../forge/map/map-enemy-runtime-requirements.ts';
import type {ControlEventOptions} from '../../../forge/map/map-native-commands.ts';
import {WavePresetPicker} from '../environment/map-wave-picker.tsx';
import {wavePickerRows} from '../../../forge/map/map-wave-picker.ts';
import {
    createWave,
    deleteWave,
    editWave,
    nextWaveName,
    viewSettingsId,
    waveForSettingsId,
    wavesForHost,
    writeHostWaves,
    defaultWavePopulationId,
    defaultWavePresetId,
    exactFixedFields,
    exactMemberFields,
    exactRowTiming,
    vanillaWavePresets,
    wavePresetFields,
    type CreateWaveOptions,
    type MapWavePatch
} from '../../../forge/map/map-waves.ts';
import {
    type MapWaveHost,
    eventWaveGroups,
    normalizedWaveStarts,
    setWaveStarts,
    storedWaveHost,
    storedWaveStarts,
    waveCompositionSummary,
    waveRosterCountMax,
    waveRosterCountValid
} from '../../../forge/map/map-wave-data.ts';
import {waveMemberFields} from '../../../forge/map/map-wave-resources.ts';
import {createNativeEditingView} from '../../../forge/map/map-native-authoring.ts';
import {submitWaveEdit, waveHostNativeRows, waveHostPresent} from '../../../forge/map/map-wave-hosts.ts';
import type {MapProject, MapWave, MapWaveRosterRow, MapWaveStart, NativeBlock} from '../../../forge/map/map-types.ts';
import {TextField} from '../inspector/map-fields.tsx';
import type {NativeMutate} from '../inspector/map-native-editor-model.ts';
import {populationTitle} from '../map-wave-makeup.tsx';
import {enemyWork, useMapEffectHost} from '../inspector/map-effect-host.tsx';
import {openObjective} from '../inspector/map-native-editor.tsx';
import {MapFieldHeading} from '../map-info.tsx';
import {enemyDisplayName} from '../map-wave-roster.tsx';
import {waveEstimate, waveEstimateText} from '../inspector/map-scout-panel.tsx';
import {WaveSpawnPicker} from '../map-wave-spawn.tsx';
import type {MapState} from '../state/map-state.ts';
import {scanOrigins, scanOriginLabel, openScanOrigin} from '../map-scan-origins.ts';
import {WaveUseMenu} from './map-wave-use-menu.tsx';
import './map-wave-list.css';
import {eventTerminal, waveHostText, wavePlaceText, wavePlaces} from '../../../forge/map/map-wave-places.ts';
import {RoomLocalPointPicker, type LoadPointRoom} from '../export/map-room-point-picker.tsx';
import {mapRoomCenter} from '../../../forge/map/map-room-locators.ts';
import type {MapRoomPoint} from '../../../forge/map/map-room-point.ts';
import {errorMessage} from '../../../forge/json.ts';

const tw = (key: string, params?: Record<string, unknown>) => t('mapWaves.list.' + key, params as never);
const th = (key: string, params?: Record<string, unknown>) => t('mapWaves.hostList.' + key, params as never);

/** Wave metadata and native projection share the Map editor's single undo transaction. */
export function useWaveMutation(store: MapState, data: NativeGameData): NativeMutate {
    return edit =>
        store.change(project => {
            const before = createNativeEditingView(project, data),
                draft = structuredClone(before);
            edit(draft, project);
            Object.assign(project, submitWaveEdit(project, before, draft, data, project));
        });
}

/** New waves inside an event form stay in that form until its one Save. A budget wave carries its
 *  edited tiers and rhythm beside the options; all are replayed with the resolved enemy ids. */
type PendingWave = {id: string; options: CreateWaveOptions; population?: NativeBlock; settings?: NativeBlock};
export function useWaveDraft(project: MapProject, game: NativeEditingDocument, data: NativeGameData) {
    const [pending, setPending] = useState<PendingWave[]>([]);
    const active = pending.filter(row => !project.waves?.some(wave => wave.id === row.id));
    const build = (edited: MapProject, draft: NativeEditingDocument, row: PendingWave, resolve: (id: number) => number) => {
        const options = row.options,
            id = createWave(edited, draft, data, {...options, roster: options.roster?.map(entry => ({...entry, enemy: resolve(entry.enemy)}))});
        if (row.population || row.settings)
            editWave(edited, draft, data, id, {
                ...(row.settings ? {settingsFields: row.settings} : {}),
                ...(row.population
                    ? {
                          populationFields: Object.fromEntries(
                              Object.entries(row.population).map(([key, value]) => [key, typeof value === 'number' && value ? resolve(value) : value])
                          )
                      }
                    : {})
            });
        edited.waves!.find(wave => wave.id === id)!.id = row.id;
        return id;
    };
    const preview = useMemo(() => {
        if (!active.length) return {project, game};
        const edited = structuredClone(project),
            draft = structuredClone(game),
            stand = firstEnemy(game, data) ?? 0;
        for (const row of active) {
            build(edited, draft, row, id => (enemyWork(id) ? stand : id));
            const wave = edited.waves!.find(wave => wave.id === row.id)!;
            if (row.options.roster) wave.roster = structuredClone(row.options.roster);
        }
        return {project: edited, game: draft};
    }, [project, game, data, pending]);
    const ids = (row: PendingWave) => [
        ...(row.options.roster ?? []).map(entry => entry.enemy),
        ...Object.values(row.population ?? {}).filter((id): id is number => typeof id === 'number' && id > 0)
    ];
    const prepare = (effects: readonly ControlEventOptions[]): ControlEventOptions[] =>
        effects.map(effect => {
            const enemies = active.filter(row => effect.waveIds?.includes(row.id)).flatMap(ids);
            return enemies.length ? {...effect, waveEnemies: enemies} : effect;
        });
    const apply = (draft: NativeEditingDocument, edited: MapProject, before: readonly ControlEventOptions[], after: readonly ControlEventOptions[]) => {
        const resolved = new Map<number, number>();
        before.forEach((effect, index) => effect.waveEnemies?.forEach((id, at) => resolved.set(id, after[index].waveEnemies?.[at] ?? id)));
        for (const row of active.filter(row => after.some(effect => effect.waveIds?.includes(row.id)))) build(edited, draft, row, id => resolved.get(id) ?? id);
    };
    return {
        ...preview,
        prepare,
        apply,
        clear: () => setPending([]),
        create: (options: CreateWaveOptions, population?: NativeBlock, settings?: NativeBlock) => {
            const row: PendingWave = {
                id: `wave:${crypto.randomUUID()}`,
                options: structuredClone(options),
                ...(population ? {population: structuredClone(population)} : {}),
                ...(settings ? {settings: structuredClone(settings)} : {})
            };
            const stand = firstEnemy(game, data) ?? 0;
            // Validate now so the dialog reports a bad roster before the form's one Save.
            build(structuredClone(project), structuredClone(game), row, id => (enemyWork(id) ? stand : id));
            setPending(rows => [...rows, row]);
            return row.id;
        }
    };
}
export const WaveDraftContext = createContext<ReturnType<typeof useWaveDraft> | null>(null);

const modeIcon = (wave: MapWave) => (wave.mode === 'exact' ? <ListOrdered className="text-hue-enemy" /> : <Waves className="text-hue-enemy" />);
const modeName = (mode: MapWave['mode']) => t('mapWaves.edit.mode.' + mode);
const roomName = (project: MapProject, wave: MapWave) =>
    wave.spawn.kind === 'point' ? (project.rooms.find(room => room.id === (wave.spawn as {roomId: string}).roomId)?.name ?? '') : '';
/** 「我的敌人」作品还没装进关卡时没有游戏里的编号，名字取作品名。 */
const enemyName = (game: NativeEditingDocument, data: NativeGameData, id: number) => enemyWork(id)?.name ?? enemyDisplayName(game, data, id);

/** 一条波次的一行说明：精确名单每行写「每隔几秒刷几只什么敌人」，按预算写敌人种类。 */
export function waveSummary(game: NativeEditingDocument, data: NativeGameData, wave: MapWave, estimatePoints = false): string {
    const base = wave.mode === 'exact' ? blockFor(game, data, 'SurvivalWaveSettings', viewSettingsId(game, wave.settings) ?? 0) : undefined;
    if (base)
        return (wave.roster ?? [])
            .map(row => {
                const timing = exactRowTiming(base, row);
                return tw(row.endless ? 'paceEndless' : 'paceCount', {
                    enemy: enemyName(game, data, row.enemy),
                    count: row.count,
                    group: timing.group,
                    seconds: timing.interval
                });
            })
            .join(' · ');
    return waveCompositionSummary(
        wave,
        id => enemyName(game, data, id),
        () => {
            const population = blockFor(game, data, 'SurvivalWavePopulation', wave.population ?? 0),
                name = populationTitle(game, data, population);
            if (!estimatePoints) return name;
            const id = wave.settings.startsWith('imported:') ? Number(wave.settings.slice(9)) : viewSettingsId(game, wave.settings);
            const estimate = waveEstimateText(waveEstimate([{settings: blockFor(game, data, 'SurvivalWaveSettings', id ?? 0), population}]));
            return [name, estimate].filter(Boolean).join(' · ');
        }
    );
}

/** 跳到用这条波次的那一处：开局与侦察增援由所在面板自己选中（`local`），门、区域和目标在地图上选中并打开。 */
export function openWaveHost(store: MapState, game: NativeEditingDocument, data: NativeGameData, host: MapWaveHost): boolean {
    const project = store.doc.project;
    if (!project) return false;
    const zoneOf = (match: (zone: NativeBlock) => boolean) => {
        for (const layout of game.blocks.LevelLayout ?? [])
            for (const zone of nativeObjects(layout.Zones))
                if (match(zone)) {
                    const id = nativeString(zone.authorId);
                    if (id && project.zones.some(row => row.id === id)) return id;
                }
        return undefined;
    };
    const openZone = (zoneId: string) => {
        void store.setSelection({id: zoneId, type: 'zone'}).then(ok => {
            if (ok) store.openInspectorTab('when');
        });
        return true;
    };
    if (host.kind === 'chained-puzzle' || host.kind === 'scan') {
        const origins = scanOrigins(project, game, data, host.id);
        if (origins.length !== 1) return false;
        openScanOrigin(store, origins[0]);
        return true;
    }
    if (host.type === 'LevelLayout' && host.kind === 'event') {
        // 终端指令里的效果：选中那台终端，指令就在它的检查器里。
        const terminal = eventTerminal(game, data, host),
            terminalZone = nativeString(terminal?.zone.authorId);
        if (terminal && terminalZone && project.zones.some(row => row.id === terminalZone)) {
            void store.setSelection({id: String(terminal.terminal), type: 'terminal', roomId: terminalZone});
            return true;
        }
        const zoneId = host.effectId
            ? zoneOf(zone => JSON.stringify(zone).includes(`"fx/${host.effectId}/`))
            : typeof host.path?.[1] === 'number'
              ? nativeString(nativeObjects(blockFor(game, data, 'LevelLayout', host.id)?.Zones)[host.path[1]]?.authorId)
              : undefined;
        if (zoneId) return openZone(zoneId);
    }
    const objectiveId = host.type === 'WardenObjective' ? host.id : undefined;
    const context =
        objectiveId === undefined
            ? undefined
            : listObjectiveContexts(game, data).find(entry => nativeNumber(entry.reference?.DataBlockId) === objectiveId)?.context;
    if (context) {
        void openObjective(store, context, 'when');
        return true;
    }
    return false;
}

/** 保存一份名单：名单里有还没装进关卡的「我的敌人」作品时，经宿主的同一笔保存先装好作品、换成真实编号再写。 */
function useWaveSave(mutate: NativeMutate | undefined) {
    const host = useMapEffectHost();
    return async (
        enemyIds: readonly number[],
        edit: (draft: NativeEditingDocument, project: MapProject, resolve: (id: number) => number) => void
    ): Promise<boolean> => {
        if (host && enemyIds.some(id => enemyWork(id))) {
            return host.commit([{action: 'reinforcements', zoneIndex: 0, waveEnemies: [...enemyIds]}], (draft, project, [effect]) => {
                const resolved = new Map(enemyIds.map((id, index) => [id, effect.waveEnemies![index]]));
                edit(draft, project, id => resolved.get(id) ?? id);
            });
        }
        let failure: unknown = null;
        if (!mutate) throw Error(t('map.changedProject'));
        const ok = mutate((draft, project) => {
            try {
                edit(draft, project, id => id);
            } catch (error) {
                failure = error;
                throw error;
            }
        });
        if (failure) throw failure;
        return ok;
    };
}

/** 默认的一行：原版第一只能刷出来的敌人。 */
const firstEnemy = (game: NativeEditingDocument, data: NativeGameData) => runnableEnemies(game, data)[0]?.persistentID;
const te = (key: string, params?: Record<string, unknown>) => t('mapWaves.edit.' + key, params as never);

type EnemyItem = {value: string; label: string; group?: string; disabled?: boolean};
/** 敌人下拉的选项：原版能刷的敌人，加上「我的敌人」作品；当前值不在列表里时补在最前，下拉不吞掉数据。 */
function useEnemyItems(game: NativeEditingDocument, data: NativeGameData) {
    const host = useMapEffectHost();
    const items: EnemyItem[] = [
        ...runnableEnemies(game, data).map(enemy => ({
            value: String(enemy.persistentID),
            label: enemyDisplayName(game, data, enemy.persistentID),
            group: t('mapInspector.whenDo.enemiesInGame')
        })),
        ...(host?.works.choices ?? []).map(choice => (Array.isArray(choice) ? {value: choice[0], label: choice[1]} : (choice as EnemyItem)))
    ];
    const itemsFor = (id: number, none = false) => {
        const base = none ? [{value: '0', label: t('mapGameUi.none')}, ...items] : items;
        return base.some(item => item.value === String(id)) ? base : [{value: String(id), label: enemyName(game, data, id)}, ...base];
    };
    const pick = (id: string) => {
        host?.prepare(Number(id));
        return Number(id);
    };
    const preparing = (ids: readonly number[]) => ids.some(id => host?.prepared(id) === 'loading') || !!host?.works.loading;
    const errors = (ids: readonly number[]) => [
        ...new Set(ids.map(id => host?.prepared(id)).filter((state): state is string => !!state && state !== 'loading'))
    ];
    return {items, itemsFor, pick, preparing, errors};
}

type NumberKey =
    | 'm_pauseBeforeStart'
    | 'm_pauseBetweenGroups'
    | 'm_populationPointsMinPerGroup'
    | 'm_populationRampOverTime'
    | 'm_wavePauseMin_atCost'
    | 'm_wavePauseMax_atCost'
    | 'm_populationPointsTotal'
    | 'm_populationPointsPerWaveStart'
    | 'm_populationPointsPerWaveEnd'
    | 'm_populationPointsPerGroupStart'
    | 'm_populationPointsPerGroupEnd'
    | 'm_wavePauseMin'
    | 'm_wavePauseMax';
type SetField = (field: string, value: NativeBlock[string]) => void;
/** 字段的含义进 ⓘ；编译器固定的字段在 ⓘ 里再写一句为什么固定。 */
const fieldHelp = (field: string, fixed: boolean) => [te('help.' + field), fixed ? te('fixed.' + field) : undefined].filter(Boolean).join(' ');

/** 一行数字：玩家名、单位写在框后，含义与常见范围进 ⓘ；`fixed` 的只读显示。 */
function SettingNumber({
    label,
    field,
    unit,
    settings,
    set,
    min = 0,
    fixed = false
}: {
    label: string;
    field: NumberKey;
    unit: string;
    settings: NativeBlock;
    set: SetField;
    min?: number;
    fixed?: boolean;
}) {
    const metadata = mapFields().find(row => row.block === 'SurvivalWaveSettings' && row.path === field);
    const range = fixed ? undefined : usualRangeHint(label, {min: metadata?.warnMin, max: metadata?.warnMax}, settings[field]);
    return (
        <PropertyRow
            label={label}
            help={[fieldHelp(field, fixed), range].filter(Boolean).join(' ')}
            data-wave-setting={field}
            data-wave-fixed={fixed ? '' : undefined}
        >
            <NumberField
                inline
                aria-label={label}
                value={nativeNumber(settings[field]) ?? 0}
                unit={unit}
                disabled={fixed}
                min={Math.max(min, metadata?.min ?? -nativeSingleMax)}
                max={metadata?.max ?? nativeSingleMax}
                onValueChange={value => {
                    if (value !== null) set(field, value);
                }}
            />
        </PropertyRow>
    );
}
function SettingPair({
    label,
    fields,
    unit,
    settings,
    set
}: {
    label: string;
    fields: readonly [NumberKey, NumberKey];
    unit: string;
    settings: NativeBlock;
    set: SetField;
}) {
    return (
        <PropertyRow label={label} help={fieldHelp(fields[0], false)} data-wave-setting={fields.join(' ')}>
            <PairCells labels={[te('from'), te('to')]} separator="→">
                {
                    fields.map(field => (
                        <NumberField
                            key={field}
                            inline
                            aria-label={label + ' · ' + te(field === fields[0] ? 'from' : 'to')}
                            value={nativeNumber(settings[field]) ?? 0}
                            unit={unit}
                            min={0}
                            max={nativeSingleMax}
                            onValueChange={value => {
                                if (value !== null) set(field, value);
                            }}
                        />
                    )) as unknown as readonly [ReactNode, ReactNode]
                }
            </PairCells>
        </PropertyRow>
    );
}
function SettingChance({label, field, settings, set}: {label: string; field: string; settings: NativeBlock; set: SetField}) {
    const value = Math.min(1, Math.max(0, nativeNumber(settings[field]) ?? 0));
    return (
        <PropertyRow label={label} help={fieldHelp(field, false)} data-wave-setting={field}>
            <div className="map-wave-chance">
                <Slider
                    thumbLabels={[label]}
                    min={0}
                    max={1}
                    step={0.05}
                    value={value}
                    onValueChange={next => set(field, Array.isArray(next) ? next[0] : next)}
                />
                <span className="tabular-nums">{Math.round(value * 100)}%</span>
            </div>
        </PropertyRow>
    );
}

/** 原版节奏的全部字段，一个不漏：按预算与精确名单的每一行共用同一张表。`skip` 是上面已经单独摆出的基本项，
 *  `fixed` 是编译器固定的字段（只读，ⓘ 里说明原因）；精确名单里点数就是只数，单位写「只」。 */
function WaveSettingsRows({
    settings,
    set,
    exact = false,
    fixed = [],
    skip = [],
    spawnLocked
}: {
    settings: NativeBlock;
    set: SetField;
    exact?: boolean;
    fixed?: readonly string[];
    skip?: readonly string[];
    spawnLocked: boolean;
}) {
    const unitPoints = te(exact ? 'unitCount' : 'unitPoints'),
        unitSeconds = te('unitSeconds');
    const number = (field: NumberKey, label: string, unit: string, min = 0) =>
        skip.includes(field) ? null : (
            <SettingNumber key={field} label={label} field={field} unit={unit} settings={settings} set={set} min={min} fixed={fixed.includes(field)} />
        );
    const spawnTypes = (nativeEnum('SurvivalWaveSpawnType')?.members ?? []).map(member => ({
        value: String(member.value),
        label: pointText('SurvivalWaveSpawnType.' + member.value)
    }));
    const roles = nativeEnum('eEnemyType')?.members ?? [],
        filter = Array.isArray(settings.m_populationFilter) ? (settings.m_populationFilter as number[]) : [];
    const filterFixed = fixed.includes('m_populationFilter');
    return (
        <>
            {number('m_pauseBeforeStart', te('startDelay'), unitSeconds)}
            {number('m_pauseBetweenGroups', te('groupPause'), unitSeconds)}
            {number('m_populationPointsTotal', te(exact ? 'totalCount' : 'total'), unitPoints, -nativeSingleMax)}
            {number('m_populationPointsPerWaveStart', te(exact ? 'waveStartCount' : 'waveStart'), unitPoints)}
            {number('m_populationPointsPerWaveEnd', te(exact ? 'waveEndCount' : 'waveEnd'), unitPoints)}
            {number('m_populationPointsPerGroupStart', te(exact ? 'groupMax' : 'groupStart'), unitPoints, exact ? 1 : 0)}
            {number('m_populationPointsPerGroupEnd', te(exact ? 'groupEndCount' : 'groupEnd'), unitPoints)}
            {number('m_populationPointsMinPerGroup', te('groupNeed'), unitPoints)}
            {number('m_populationRampOverTime', te('ramp'), unitSeconds)}
            {number('m_wavePauseMin_atCost', te('fewCost'), unitPoints)}
            {number('m_wavePauseMax_atCost', te('manyCost'), unitPoints)}
            {number('m_wavePauseMin', te('pauseFew'), unitSeconds)}
            {number('m_wavePauseMax', te('pauseMany'), unitSeconds)}
            {skip.includes('filter') ? null : (
                <>
                    <PropertyRow label={te('filter')} help={fieldHelp('filter', filterFixed)} data-wave-setting="filter">
                        <SelectField
                            inline
                            label={te('filter')}
                            value={String(settings.m_filterType ?? 0)}
                            disabled={filterFixed}
                            items={[0, 1].map(value => ({value: String(value), label: pointText('eEnemyFilterType.' + value)}))}
                            onValueChange={value => set('m_filterType', Number(value))}
                        />
                    </PropertyRow>
                    <ToggleGroup
                        multiple
                        size="sm"
                        className="map-wave-roles"
                        aria-label={te('filterRoles')}
                        value={filter.map(String)}
                        disabled={filterFixed}
                        onValueChange={next =>
                            set(
                                'm_populationFilter',
                                roles.map(role => role.value).filter(value => next.includes(String(value)))
                            )
                        }
                    >
                        {roles.map(role => (
                            <ToggleGroupItem key={role.value} value={String(role.value)}>
                                {tw('role.' + role.value)}
                            </ToggleGroupItem>
                        ))}
                    </ToggleGroup>
                </>
            )}
            <SettingChance label={te('waveDirection')} field="m_chanceToRandomizeSpawnDirectionPerWave" settings={settings} set={set} />
            <SettingChance label={te('groupDirection')} field="m_chanceToRandomizeSpawnDirectionPerGroup" settings={settings} set={set} />
            <PropertyRow
                label={te('override')}
                help={[fieldHelp('m_overrideWaveSpawnType', false), spawnLocked ? pointText('usesSpawnLocation') : undefined].filter(Boolean).join(' ')}
                data-wave-setting="override"
            >
                <Switch
                    inline
                    checked={settings.m_overrideWaveSpawnType === true}
                    disabled={spawnLocked}
                    onCheckedChange={on => set('m_overrideWaveSpawnType', on)}
                />
            </PropertyRow>
            {settings.m_overrideWaveSpawnType === true && !spawnLocked ? (
                <PropertyRow label={te('spawnType')} help={fieldHelp('m_survivalWaveSpawnType', false)}>
                    <SelectField
                        inline
                        label={te('spawnType')}
                        value={String(settings.m_survivalWaveSpawnType ?? 0)}
                        items={spawnTypes}
                        onValueChange={value => set('m_survivalWaveSpawnType', Number(value))}
                    />
                </PropertyRow>
            ) : null}
        </>
    );
}

/** 精确名单：每种敌人一行「敌人｜只数｜删除」，行下是这一行（一条单种类子波次）自己的节奏：一直刷、每次刷几只、每次间隔，
 *  「高级」展开原版全部字段。`base` 是这条波次的节奏底稿，没改的字段用它。 */
function RosterEditor({
    game,
    data,
    value,
    onChange,
    base,
    spawnLocked
}: {
    game: NativeEditingDocument;
    data: NativeGameData;
    value: MapWaveRosterRow[];
    onChange: (value: MapWaveRosterRow[]) => void;
    base: NativeBlock;
    spawnLocked: boolean;
}) {
    const enemies = useEnemyItems(game, data),
        ids = value.map(row => row.enemy);
    const next = enemies.items.find(item => !item.disabled && !ids.includes(Number(item.value)));
    const set = (index: number, patch: Partial<MapWaveRosterRow>) => onChange(value.map((row, at) => (at === index ? {...row, ...patch} : row)));
    const setting = (index: number, patch: Record<string, number | boolean>) => set(index, {settings: {...value[index].settings, ...patch}});
    return (
        <div className="grid min-w-0 gap-2">
            <div className="map-wave-enemy-rows" aria-label={te('roster')} data-wave-roster="">
                {value.map((row, index) => {
                    const name = enemyName(game, data, row.enemy),
                        effective = exactMemberFields(base, row, spawnLocked),
                        timing = exactRowTiming(base, row);
                    return (
                        <PropertyGroup
                            key={index}
                            data-wave-roster-row={index}
                            title={te('rosterEnemy', {n: index + 1})}
                            meta={name}
                            actions={
                                <IconButton
                                    variant="destructive-ghost"
                                    size="icon-xs"
                                    label={tw('removeEnemy', {name})}
                                    icon={<Trash2 />}
                                    disabled={value.length === 1}
                                    onClick={() => onChange(value.filter((_, at) => at !== index))}
                                />
                            }
                        >
                            <PropertyRow label={te('rosterEnemyField')}>
                                <SelectField
                                    inline
                                    searchable
                                    label={te('rosterEnemy', {n: index + 1})}
                                    items={enemies.itemsFor(row.enemy).map(item => ({
                                        ...item,
                                        disabled: item.disabled || (item.value !== String(row.enemy) && ids.includes(Number(item.value)))
                                    }))}
                                    value={String(row.enemy)}
                                    popupClassName="map-spawn-select"
                                    onValueChange={id => set(index, {enemy: enemies.pick(id)})}
                                />
                            </PropertyRow>
                            <PropertyRow label={te('rosterCountField')}>
                                <NumberField
                                    inline
                                    aria-label={te('rosterCount', {name})}
                                    value={row.count}
                                    min={1}
                                    max={waveRosterCountMax}
                                    step={1}
                                    unit={te('unitCount')}
                                    disabled={row.endless === true}
                                    format={{maximumFractionDigits: 0, useGrouping: false}}
                                    onValueChange={count => {
                                        if (waveRosterCountValid(count)) set(index, {count});
                                    }}
                                />
                            </PropertyRow>
                            <PropertyRow label={te('endless')} help={te('help.rowEndless')} data-wave-row-endless={index}>
                                <Switch
                                    inline
                                    checked={row.endless === true}
                                    onCheckedChange={on =>
                                        onChange(
                                            value.map((entry, at) => {
                                                if (at !== index) return entry;
                                                const {endless: _endless, ...rest} = entry;
                                                return on ? {...rest, endless: true} : rest;
                                            })
                                        )
                                    }
                                />
                            </PropertyRow>
                            <PropertyRow label={te('groupMax')} help={te('help.rowGroup')} data-wave-row-group={index}>
                                <NumberField
                                    inline
                                    aria-label={te('groupMax') + ' · ' + name}
                                    value={nativeNumber(effective.m_populationPointsPerGroupStart) ?? 1}
                                    min={1}
                                    max={waveRosterCountMax}
                                    step={1}
                                    unit={te('unitCount')}
                                    format={{maximumFractionDigits: 0, useGrouping: false}}
                                    onValueChange={count => {
                                        if (waveRosterCountValid(count)) setting(index, {m_populationPointsPerGroupStart: count});
                                    }}
                                />
                            </PropertyRow>
                            <PropertyRow label={te('interval')} help={te('help.rowInterval')} data-wave-row-interval={index}>
                                <NumberField
                                    inline
                                    aria-label={te('interval') + ' · ' + name}
                                    value={timing.interval}
                                    min={0}
                                    max={nativeSingleMax}
                                    unit={te('unitSeconds')}
                                    onValueChange={seconds => {
                                        if (seconds !== null) setting(index, {m_wavePauseMin: seconds, m_wavePauseMax: seconds});
                                    }}
                                />
                            </PropertyRow>
                            {timing.actual !== timing.interval ? (
                                <p className="m-0 text-ui-sm text-warning-ink" data-wave-row-actual={index}>
                                    {te('rowActualInterval', {actual: timing.actual, spawn: timing.spawnSeconds})}
                                </p>
                            ) : null}
                            <PropertyGroup collapsible defaultOpen={false} title={te('advanced')} data-wave-row-advanced={index}>
                                <WaveSettingsRows
                                    settings={effective}
                                    set={(field, value) => setting(index, {[field]: value as number | boolean})}
                                    exact
                                    fixed={exactFixedFields}
                                    spawnLocked={spawnLocked}
                                />
                            </PropertyGroup>
                        </PropertyGroup>
                    );
                })}
            </div>
            <Button
                size="sm"
                variant="secondary"
                className="w-fit"
                disabled={!next}
                data-wave-roster-add=""
                onClick={() => {
                    if (next) onChange([...value, {enemy: enemies.pick(next.value), count: 1}]);
                }}
            >
                <Plus />
                {te('rosterAdd')}
            </Button>
            {enemies.preparing(ids) ? <LoadingCard label={t('enemy.mapLibraryLoading')} className="min-h-0 py-2" /> : null}
            {enemies.errors(ids).map(error => (
                <p key={error} role="alert" className="m-0 text-ui-sm text-danger-ink">
                    {error}
                </p>
            ))}
        </div>
    );
}

/** 按预算的五档敌人：普通在最前且必填（为空时原版会退回刷固定敌人）。 */
const tierOrder = [1, 0, 2, 3, 4] as const;
function TierEditor({
    game,
    data,
    population,
    onChange
}: {
    game: NativeEditingDocument;
    data: NativeGameData;
    population: NativeBlock;
    onChange: (field: string, enemy: number) => void;
}) {
    const enemies = useEnemyItems(game, data);
    return (
        <div className="map-wave-tiers" data-wave-tiers="">
            {tierOrder.map(role => {
                const field = waveMemberFields[role],
                    id = nativeNumber(population[field]) ?? 0,
                    missing = role === 1 && !id;
                return (
                    <PropertyRow key={role} label={tw('role.' + role)} data-wave-tier={role} data-invalid={missing ? '' : undefined}>
                        <SelectField
                            inline
                            searchable
                            label={tw('role.' + role)}
                            items={enemies.itemsFor(id, role !== 1)}
                            value={String(id)}
                            required={role === 1}
                            popupClassName="map-spawn-select"
                            onValueChange={value => onChange(field, enemies.pick(value))}
                        />
                    </PropertyRow>
                );
            })}
            {!nativeNumber(population.WaveRoleStandard) ? (
                <p role="alert" className="m-0 text-ui-sm text-danger-ink" data-wave-standard-missing="">
                    {t('mapProject.wave_standard')}
                </p>
            ) : null}
        </div>
    );
}
/** 高级里的快捷操作：选一个敌人，五档一次填成它。 */
function FillAllTiers({game, data, onChange}: {game: NativeEditingDocument; data: NativeGameData; onChange: (field: string, enemy: number) => void}) {
    const enemies = useEnemyItems(game, data);
    return (
        <PropertyRow label={te('fillAll')} help={te('help.fillAll')} data-wave-fill-all="">
            <SelectField
                inline
                searchable
                label={te('fillAll')}
                value=""
                popupClassName="map-spawn-select"
                items={[{value: '', label: te('fillAllPick'), disabled: true}, ...enemies.items]}
                onValueChange={value => {
                    if (!value) return;
                    const enemy = enemies.pick(value);
                    for (const field of Object.values(waveMemberFields)) onChange(field, enemy);
                }}
            />
        </PropertyRow>
    );
}

/** 表单里的草稿：节奏与五档只存相对原版底稿有改动的字段，名单整份存。 */
interface WaveDraft {
    settings: NativeBlock;
    population: NativeBlock;
    roster: MapWaveRosterRow[];
}
/** 新建与编辑共用的一张表单：基本项在上，原版其余字段收进「高级」；不负责保存。
 *  `settingsBase` 与 `populationBase` 是未改动时的原版底稿，`draft` 是改动。 */
function WaveForm({
    game,
    data,
    mode,
    spawnLocked,
    settingsBase,
    populationBase,
    draft,
    onDraft
}: {
    game: NativeEditingDocument;
    data: NativeGameData;
    mode: MapWave['mode'];
    spawnLocked: boolean;
    settingsBase: NativeBlock;
    populationBase: NativeBlock;
    draft: WaveDraft;
    onDraft: (update: (current: WaveDraft) => WaveDraft) => void;
}) {
    const settings: NativeBlock = {...settingsBase, ...draft.settings},
        population: NativeBlock = {...populationBase, ...draft.population};
    const set = (part: 'settings' | 'population', field: string, value: NativeBlock[string]) =>
        onDraft(current => {
            const original = part === 'settings' ? settingsBase : populationBase,
                next = {...current[part]};
            if (JSON.stringify(original?.[field]) === JSON.stringify(value)) delete next[field];
            else next[field] = value;
            return {...current, [part]: next};
        });
    const setting: SetField = (field, value) => set('settings', field, value);
    const exact = mode === 'exact';
    const endless = (nativeNumber(settings.m_populationPointsTotal) ?? -1) <= 0;
    return (
        <div className="grid min-w-0 gap-3" data-wave-editor={mode}>
            {exact ? (
                <RosterEditor
                    game={game}
                    data={data}
                    value={draft.roster}
                    base={settingsBase}
                    spawnLocked={spawnLocked}
                    onChange={next => onDraft(current => ({...current, roster: next}))}
                />
            ) : (
                <>
                    <TierEditor game={game} data={data} population={population} onChange={(field, enemy) => set('population', field, enemy)} />
                    <PropertyRow label={te('endless')} help={te('help.budgetEndless')} data-wave-setting="endless">
                        <Switch
                            inline
                            checked={endless}
                            onCheckedChange={on => {
                                // Turning endless off keeps the base's own total; a base that was endless itself starts at 40 points.
                                const base = nativeNumber(settingsBase.m_populationPointsTotal) ?? 0;
                                setting('m_populationPointsTotal', on ? -1 : base >= 1 ? base : 40);
                            }}
                        />
                    </PropertyRow>
                    {!endless ? (
                        <SettingNumber label={te('total')} field="m_populationPointsTotal" unit={te('unitPoints')} settings={settings} set={setting} min={1} />
                    ) : null}
                    <SettingPair
                        label={te('wavePoints')}
                        fields={['m_populationPointsPerWaveStart', 'm_populationPointsPerWaveEnd']}
                        unit={te('unitPoints')}
                        settings={settings}
                        set={setting}
                    />
                    <SettingNumber label={te('startDelay')} field="m_pauseBeforeStart" unit={te('unitSeconds')} settings={settings} set={setting} />
                    <Collapsible data-wave-advanced="">
                        <CollapsibleTrigger>{te('advanced')}</CollapsibleTrigger>
                        <CollapsibleContent>
                            <div className="grid min-w-0 gap-2 pt-1">
                                <FillAllTiers game={game} data={data} onChange={(field, enemy) => set('population', field, enemy)} />
                                <WaveSettingsRows
                                    settings={settings}
                                    set={setting}
                                    spawnLocked={spawnLocked}
                                    skip={['m_pauseBeforeStart', 'm_populationPointsTotal', 'm_populationPointsPerWaveStart', 'm_populationPointsPerWaveEnd']}
                                />
                                <div data-wave-setting="preset">
                                    <WavePresetPicker
                                        label={te('preset')}
                                        data={data}
                                        onPick={id => {
                                            const fields = wavePresetFields(game, data, id);
                                            for (const [key, value] of Object.entries(fields)) if (key !== 'internalEnabled') setting(key, value);
                                        }}
                                    />
                                </div>
                            </div>
                        </CollapsibleContent>
                    </Collapsible>
                </>
            )}
        </div>
    );
}

/** 一条已建好的波次的敌人与节奏：改动留在表里，「保存」一次写进清单。 */
function WaveDraftEditor({game, data, wave, mutate}: {game: NativeEditingDocument; data: NativeGameData; wave: MapWave; mutate: NativeMutate}) {
    const settingsBase = blockFor(game, data, 'SurvivalWaveSettings', viewSettingsId(game, wave.settings) ?? 0);
    const populationBase: NativeBlock | undefined = wave.mode === 'random' ? blockFor(game, data, 'SurvivalWavePopulation', wave.population ?? 0) : {};
    const saved: WaveDraft = {settings: {}, population: {}, roster: structuredClone(wave.roster ?? [])};
    const [draft, setDraft] = useState<WaveDraft>(saved),
        [error, setError] = useState(''),
        save = useWaveSave(mutate);
    if (!settingsBase || !populationBase) return <PanelWarning>{pointText('missing')}</PanelWarning>;
    const exact = wave.mode === 'exact',
        roster = draft.roster;
    const changed = JSON.stringify(draft) !== JSON.stringify(saved);
    const blocked = exact ? !roster.length : !nativeNumber({...populationBase, ...draft.population}.WaveRoleStandard);
    const commit = () => {
        setError('');
        const patch: MapWavePatch = {
            ...(!exact && Object.keys(draft.settings).length ? {settingsFields: draft.settings} : {}),
            ...(Object.keys(draft.population).length ? {populationFields: draft.population} : {})
        };
        void save(
            exact ? roster.map(row => row.enemy) : Object.values(draft.population).filter((id): id is number => typeof id === 'number'),
            (edited, project, resolve) =>
                editWave(project, edited, data, wave.id, {
                    ...patch,
                    ...(exact && JSON.stringify(roster) !== JSON.stringify(wave.roster)
                        ? {roster: roster.map(row => ({...row, enemy: resolve(row.enemy)}))}
                        : {}),
                    ...(patch.populationFields
                        ? {
                              populationFields: Object.fromEntries(
                                  Object.entries(patch.populationFields).map(([key, id]) => [key, typeof id === 'number' && id ? resolve(id) : id])
                              )
                          }
                        : {})
                })
        )
            .then(ok => {
                if (!ok) setError(pointText('saveFailed'));
            })
            .catch(failure => setError(errorMessage(failure)));
    };
    return (
        <>
            <WaveForm
                game={game}
                data={data}
                mode={wave.mode}
                spawnLocked={wave.spawn.kind !== 'default'}
                settingsBase={settingsBase}
                populationBase={populationBase}
                draft={draft}
                onDraft={update => {
                    setError('');
                    setDraft(update);
                }}
            />
            {error ? (
                <p role="alert" className="m-0 text-ui-sm text-danger-ink">
                    {error}
                </p>
            ) : null}
            {changed ? (
                <div className="flex flex-wrap gap-1" data-wave-save="">
                    <Button size="sm" disabled={blocked} onClick={commit}>
                        {te('save')}
                    </Button>
                    <Button
                        size="sm"
                        variant="destructive-ghost"
                        onClick={() => {
                            setError('');
                            setDraft(saved);
                        }}
                    >
                        {tw('reset')}
                    </Button>
                </div>
            ) : null}
        </>
    );
}

/** 刷法切换：精确名单 / 按预算，切换就是一次可撤销的编辑。 */
function WaveModeToggle({value, onChange, disabled}: {value: MapWave['mode']; onChange: (mode: MapWave['mode']) => void; disabled?: boolean}) {
    return (
        <ToggleGroup
            variant="segmented"
            size="sm"
            className="map-wave-kinds"
            aria-label={te('modeLabel')}
            value={[value]}
            disabled={disabled}
            onValueChange={next => {
                if ((next[0] === 'exact' || next[0] === 'random') && next[0] !== value) onChange(next[0]);
            }}
        >
            <ToggleGroupItem value="exact" data-wave-mode="exact">
                <ListOrdered />
                {te('mode.exact')}
            </ToggleGroupItem>
            <ToggleGroupItem value="random" data-wave-mode="random">
                <Waves />
                {te('mode.random')}
            </ToggleGroupItem>
        </ToggleGroup>
    );
}
/** 切到精确名单时的第一行：沿用按预算里的普通档敌人。 */
function defaultRoster(game: NativeEditingDocument, data: NativeGameData, wave?: MapWave): MapWaveRosterRow[] {
    const standard = wave?.mode === 'random' ? nativeNumber(blockFor(game, data, 'SurvivalWavePopulation', wave.population ?? 0)?.WaveRoleStandard) : undefined;
    const enemy = standard || firstEnemy(game, data);
    return enemy ? [{enemy, count: 4}] : [];
}

/** 选中一条波次时检查器里的设置：名字、刷法、敌人与节奏、出怪位置、用在哪里，一节一节往下排；删除在最后，还在用时先列出会受影响的地方。 */
export function WaveSettings({
    store,
    project,
    game,
    data,
    wave,
    hosts,
    mutate,
    onDeleted,
    openLocal
}: {
    store: MapState;
    project: MapProject;
    game: NativeEditingDocument;
    data: NativeGameData;
    wave: MapWave;
    hosts: readonly MapWaveHost[];
    mutate: NativeMutate;
    onDeleted: () => void;
    /** 开局与触手增援就在同一个面板里：由面板自己选中那一行。 */
    openLocal?: (host: MapWaveHost) => boolean;
}) {
    const edit = (patch: MapWavePatch) => mutate((draft, edited) => editWave(edited, draft, data, wave.id, patch));
    const places = wavePlaces(hosts);
    const [confirming, setConfirming] = useState(false);
    const [pickingPoint, setPickingPoint] = useState(false);
    const loadRoom = useCallback<LoadPointRoom>(
        async target => {
            await store.doc.loadItemCatalog();
            const room = await store.doc.expandedRoom(target);
            return {room, models: store.doc.catalog, center: mapRoomCenter(room, store.doc.nativeTemplates)};
        },
        [store]
    );
    const remove = (fromUsers = false) => {
        if (places.length && !fromUsers) {
            setConfirming(true);
            return;
        }
        let deleted = false;
        if (
            mutate((draft, edited) => {
                deleted = deleteWave(edited, draft, data, wave.id, {removeFromUsers: fromUsers}).deleted;
            }) &&
            deleted
        )
            onDeleted();
    };
    const open = (host: MapWaveHost) => {
        if (!(openLocal?.(host) ?? false) && !openWaveHost(store, game, data, host)) notify(tw('jumpMissing'));
    };
    const placeList = (
        <div className="grid gap-1" data-wave-list-places="">
            {places.map((host, index) => {
                const origins = host.kind === 'scan' || host.kind === 'chained-puzzle' ? scanOrigins(project, game, data, host.id) : [];
                if (origins.length)
                    return (
                        <div key={index} className="grid gap-1">
                            {origins.map((origin, at) => (
                                <ListRow
                                    key={at}
                                    title={scanOriginLabel(project, origin)}
                                    trailing={<ArrowRight />}
                                    onClick={() => openScanOrigin(store, origin)}
                                    data-wave-list-place={host.kind}
                                />
                            ))}
                        </div>
                    );
                return waveHostPresent(host, game, data, project) ? (
                    <ListRow
                        key={index}
                        title={wavePlaceText(project, game, data, host)}
                        trailing={<ArrowRight />}
                        onClick={() => open(host)}
                        data-wave-list-place={host.kind}
                    />
                ) : (
                    <div key={index} className="flex min-w-0 items-center gap-2 py-1" data-wave-list-place={host.kind}>
                        <div className="grid min-w-0 flex-1 gap-1">
                            <strong className="text-ui-sm">{wavePlaceText(project, game, data, host)}</strong>
                            <span className="text-ui-sm text-danger-ink">{t('mapWaves.list.missingHost')}</span>
                        </div>
                        <IconButton
                            size="icon-xs"
                            variant="destructive-ghost"
                            label={t('mapWaves.list.removeMissingHost')}
                            icon={<Trash2 />}
                            data-wave-list-remove-missing=""
                            onClick={() => mutate((draft, edited) => writeHostWaves(edited, draft, data, host, []))}
                        />
                    </div>
                );
            })}
        </div>
    );
    const editorKey =
        wave.id +
        JSON.stringify([
            wave.mode,
            wave.roster,
            blockFor(game, data, 'SurvivalWaveSettings', viewSettingsId(game, wave.settings) ?? 0),
            wave.mode === 'random' ? blockFor(game, data, 'SurvivalWavePopulation', wave.population ?? 0) : null,
            wave.spawn.kind
        ]);
    return (
        <div className="grid min-w-0 gap-4" data-wave-list-detail={wave.id}>
            <TextField stacked label={tw('name')} value={wave.name} required onCommit={name => edit({name})} />
            {/* 用在哪里排在名字后面：一条波次没挂到任何地方就不会刷，这里先看见、当场挂上。 */}
            <section className="grid min-w-0 gap-2" data-wave-list-usage="">
                <MapFieldHeading title={places.length ? tw('placesUsed', {n: places.length}) : tw('places')} />
                {places.length ? (
                    placeList
                ) : (
                    <p className="m-0 text-ui-sm text-fg-3" role="note">
                        {tw('unusedStatus')}
                    </p>
                )}
                <WaveUseMenu project={project} game={game} data={data} wave={wave} unused={!places.length} mutate={mutate} />
            </section>
            <section className="grid min-w-0 gap-2" data-wave-list-enemies={wave.mode}>
                <WaveModeToggle value={wave.mode} onChange={mode => edit(mode === 'exact' ? {mode, roster: defaultRoster(game, data, wave)} : {mode})} />
                <WaveDraftEditor key={editorKey} game={game} data={data} wave={wave} mutate={mutate} />
            </section>
            <section className="grid min-w-0 gap-2" data-wave-list-spawn="">
                <MapFieldHeading title={tw('spawnTitle')} />
                {unlocatableSpawnRooms(project).some(row => row.wave.id === wave.id) ? (
                    <PanelWarning data-wave-list-problem="spawn-room">
                        {t('mapWaves.check.pointRoom', {wave: wave.name, room: roomName(project, wave)})}
                    </PanelWarning>
                ) : null}
                <WaveSpawnPicker
                    project={project}
                    templates={store.doc.nativeTemplates}
                    data={data}
                    spawn={wave.spawn}
                    onChange={spawn => edit({spawn})}
                    loadRoom={loadRoom}
                />
                {wave.spawn.kind === 'point' ? (
                    <>
                        <Button size="sm" variant="secondary" className="w-fit" data-wave-point-edit onClick={() => setPickingPoint(true)}>
                            <MapPin />
                            {tw('pickSpawnPoint')}
                        </Button>
                        {pickingPoint ? (
                            <DialogShell size="lg" open onOpenChange={setPickingPoint} title={wave.name} footer>
                                <WavePointPicker
                                    loadRoom={loadRoom}
                                    project={project}
                                    spawn={wave.spawn}
                                    save={position => {
                                        if (edit({spawn: {kind: 'point', roomId: wave.spawn.kind === 'point' ? wave.spawn.roomId : '', position}}))
                                            setPickingPoint(false);
                                    }}
                                />
                            </DialogShell>
                        ) : null}
                    </>
                ) : null}
            </section>
            <Button size="sm" variant="destructive-ghost" className="w-fit" onClick={() => remove()} data-wave-list-delete="">
                <Trash2 />
                {tw('delete')}
            </Button>
            {confirming ? (
                <DialogShell
                    size="sm"
                    open
                    onOpenChange={setConfirming}
                    title={tw('deleteTitle', {name: wave.name})}
                    description={tw('deleteUsers', {name: wave.name, n: places.length})}
                    primary={{label: tw('deleteEverywhere'), onClick: () => remove(true), data: {'data-wave-list-delete-confirm': ''}}}
                >
                    <ul className="map-wave-delete-users">
                        {places.map((host, index) => (
                            <li key={index}>{wavePlaceText(project, game, data, host)}</li>
                        ))}
                    </ul>
                </DialogShell>
            ) : null}
        </div>
    );
}
function WavePointPicker({
    loadRoom,
    project,
    spawn,
    save
}: {
    loadRoom: LoadPointRoom;
    project: MapProject;
    spawn: Extract<MapWave['spawn'], {kind: 'point'}>;
    save: (position: [number, number, number]) => void;
}) {
    const room = project.rooms.find(row => row.id === spawn.roomId);
    const [point, setPoint] = useState<MapRoomPoint>({roomId: spawn.roomId, position: [...spawn.position], yaw: 0});
    useDialogPrimary({label: tw('saveSpawnPoint'), disabled: !room, onClick: () => save(point.position), data: {'data-wave-point-save': ''}});
    return room ? <RoomLocalPointPicker project={project} room={room} point={point} onChange={setPoint} loadRoom={loadRoom} placement /> : null;
}
const pointText = (key: string) => t('mapWaves.points.' + key);

/** New definition and its assignment are made in the same save callback. */
export function NewWaveDialog({
    open,
    onOpenChange,
    project,
    game,
    data,
    mutate,
    onCreated,
    assign
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    project: MapProject;
    game: NativeEditingDocument;
    data: NativeGameData;
    mutate?: NativeMutate;
    onCreated: (waveId: string) => void;
    assign?: (draft: NativeEditingDocument, project: MapProject, waveId: string) => void;
}) {
    return open ? (
        <DialogShell open onOpenChange={onOpenChange} title={tw('newTitle')} footer size="lg">
            <NewWaveBody project={project} game={game} data={data} mutate={mutate} onCreated={onCreated} assign={assign} close={() => onOpenChange(false)} />
        </DialogShell>
    ) : null;
}
function NewWaveBody({
    project,
    game,
    data,
    mutate,
    onCreated,
    assign,
    close
}: {
    project: MapProject;
    game: NativeEditingDocument;
    data: NativeGameData;
    mutate?: NativeMutate;
    onCreated: (waveId: string) => void;
    assign?: (draft: NativeEditingDocument, project: MapProject, waveId: string) => void;
    close: () => void;
}) {
    const staged = useContext(WaveDraftContext);
    const [name, setName] = useState(() => nextWaveName(project, tw('defaultName')));
    const [mode, setMode] = useState<MapWave['mode']>('exact');
    const presets = useMemo(() => vanillaWavePresets(data), [data]);
    // 精确名单每行抄标准节奏底稿；按预算默认套第一条原版警报节奏（原版警报多数一直刷），其余字段在「高级」里改。
    const alarmPreset = presets.find(row => row.group === 'alarm')?.id ?? defaultWavePresetId;
    const exactBase = blockFor(game, data, 'SurvivalWaveSettings', defaultWavePresetId),
        budgetBase = blockFor(game, data, 'SurvivalWaveSettings', alarmPreset);
    const populationBase = blockFor(game, data, 'SurvivalWavePopulation', defaultWavePopulationId);
    const [form, setForm] = useState<WaveDraft>(() => ({settings: {}, population: {}, roster: defaultRoster(game, data)}));
    const [error, setError] = useState(''),
        save = useWaveSave(mutate);
    const exact = mode === 'exact',
        settingsBase = exact ? exactBase : budgetBase;
    const create = () => {
        let id = '';
        setError('');
        const options: CreateWaveOptions = exact ? {name, mode, roster: form.roster} : {name, mode, preset: alarmPreset, population: defaultWavePopulationId};
        const settingsFields = !exact && Object.keys(form.settings).length ? form.settings : undefined,
            populationFields = !exact && Object.keys(form.population).length ? form.population : undefined;
        if (staged) {
            try {
                id = staged.create(options, populationFields, settingsFields);
                close();
                onCreated(id);
            } catch (failure) {
                setError(errorMessage(failure));
            }
            return;
        }
        void save(
            exact ? form.roster.map(row => row.enemy) : Object.values(form.population).filter((enemy): enemy is number => typeof enemy === 'number'),
            (draft, edited, resolve) => {
                id = createWave(edited, draft, data, exact ? {...options, roster: form.roster.map(row => ({...row, enemy: resolve(row.enemy)}))} : options);
                if (settingsFields || populationFields)
                    editWave(edited, draft, data, id, {
                        ...(settingsFields ? {settingsFields} : {}),
                        ...(populationFields
                            ? {
                                  populationFields: Object.fromEntries(
                                      Object.entries(populationFields).map(([key, value]) => [key, typeof value === 'number' && value ? resolve(value) : value])
                                  )
                              }
                            : {})
                    });
                assign?.(draft, edited, id);
            }
        )
            .then(ok => {
                if (ok && id) {
                    close();
                    onCreated(id);
                }
            })
            .catch(failure => setError(errorMessage(failure)));
    };
    const standardMissing = !exact && !nativeNumber({...populationBase, ...form.population}.WaveRoleStandard);
    return (
        <div className="grid min-w-0 gap-2" data-new-wave>
            <TextField
                label={tw('name')}
                value={name}
                required
                onCommit={next => {
                    setName(next.trim());
                }}
            />
            <PropertyRow label={te('modeLabel')} width="wide">
                <WaveModeToggle value={mode} onChange={setMode} />
            </PropertyRow>
            {settingsBase && populationBase ? (
                <WaveForm
                    game={game}
                    data={data}
                    mode={mode}
                    spawnLocked={false}
                    settingsBase={settingsBase}
                    populationBase={populationBase}
                    draft={form}
                    onDraft={update => {
                        setError('');
                        setForm(update);
                    }}
                />
            ) : (
                <PanelWarning>{pointText('missing')}</PanelWarning>
            )}
            {error ? (
                <p role="alert" className="text-ui-sm text-danger">
                    {error}
                </p>
            ) : null}
            <NewWavePrimary disabled={!name.trim() || !settingsBase || (exact ? !form.roster.length : standardMissing)} onCreate={create} />
        </div>
    );
}
/** 底栏的「新建」：表单挂在弹窗里面，用 `useDialogPrimary` 把主按钮交给外壳。 */
function NewWavePrimary({disabled, onCreate}: {disabled: boolean; onCreate: () => void}) {
    useDialogPrimary({label: tw('create'), onClick: onCreate, disabled, data: {'data-new-wave-create': ''}});
    return null;
}

/** 一处刷怪的地方用哪些波次：从清单里挑，同一条可以挑好几次；第 2 条起每条选开始时机（同时、上一条开始后几秒、上一条刷完后、上一条清空后）；拖动排序，垃圾桶移除，旁边能直接新建一条。
 *  `onChange` 交回整串新顺序（库波次 id）。这一处游戏还刷不了时（第几个扫描，或要 Forge 运行时才刷的组合）
 *  说一句，不拦作者。 */
export function HostWaveList({
    store,
    project,
    game,
    data,
    host,
    waves,
    onChange,
    onChangeIndexed,
    mutate,
    assign,
    assignIndexed,
    starts: stagedStarts,
    onChangeStaged,
    label,
    help: _help,
    stack = false,
    children,
    ...attrs
}: {
    store?: MapState;
    /** 同时叠加的列表（警报）：新建按钮写成「再叠一波」。 */
    stack?: boolean;
    project: MapProject;
    game: NativeEditingDocument;
    data: NativeGameData;
    /** 用来判断这一串游戏自己刷不刷得出来；还没有落点时给 null。 */
    host: MapWaveHost | null;
    waves: readonly MapWave[];
    onChange: (waveIds: string[]) => boolean | void;
    onChangeIndexed?: (waveIds: string[], sourceIndices: readonly (number | null)[]) => boolean | void;
    /** 新建波次用的那一笔保存；没有时不显示「新建波次」。 */
    mutate?: NativeMutate;
    label: string;
    help?: string;
    children?: ReactNode;
    /** 一份先在表单里改、随表单的一次保存才写进工程的名单（事件效果表单）：名单和开始时机都由表单持有，每次改动把整份新状态交回去。 */
    starts?: readonly MapWaveStart[];
    onChangeStaged?: (waveIds: string[], starts: MapWaveStart[], sourceIndices: readonly (number | null)[]) => void;
    assign?: (draft: NativeEditingDocument, project: MapProject, waveIds: string[]) => void;
    assignIndexed?: (draft: NativeEditingDocument, project: MapProject, waveIds: string[], sourceIndices: readonly (number | null)[]) => void;
    [key: `data-${string}`]: string | undefined;
}) {
    const [creating, setCreating] = useState(false),
        [choice, setChoice] = useState(0),
        effectHost = useMapEffectHost(),
        navigation = store ?? effectHost?.store;
    const staged = useContext(WaveDraftContext),
        named = (staged?.project ?? project).waves ?? [],
        ids = waves.map(wave => wave.id);
    // 原版带来的一行（还没进波次清单）也能再挑一次：保存时由调用方的 `resolveWavePickerIds` 收进清单。
    const library = [...named, ...waves.filter((wave, index) => !named.some(row => row.id === wave.id) && ids.indexOf(wave.id) === index)];
    const indices = ids.map((_, index) => index);
    // 表单持有开始时机时，每一条跟着它的新位置走，新加的一条「同时」开始。
    const together: MapWaveStart = {kind: 'together'};
    const carry = (sourceIndices: readonly (number | null)[]) =>
        normalizedWaveStarts(
            sourceIndices.map(from => (from === null ? together : (stagedStarts?.[from] ?? together))),
            sourceIndices.length
        );
    const change = (ids: string[], sourceIndices: readonly (number | null)[]) => {
        if (onChangeStaged) {
            onChangeStaged(ids, carry(sourceIndices), sourceIndices);
            return;
        }
        return mutate && (assignIndexed || assign)
            ? mutate((draft, edited) => (assignIndexed ? assignIndexed(draft, edited, ids, sourceIndices) : assign!(draft, edited, ids)))
            : onChangeIndexed
              ? onChangeIndexed(ids, sourceIndices)
              : onChange(ids);
    };
    const add = (waveId: string) => {
        if (waveId) change([...ids, waveId], [...indices, null]);
        setChoice(count => count + 1);
    };
    // Starts are saved per host; a form that edits its list before saving (no real host yet) starts every entry together.
    const startHost =
        !onChangeStaged && host && (host.id !== 0 || host.kind === 'scout') && mutate && !staged && !onChangeIndexed && waves.length > 1 ? host : null;
    const starts = onChangeStaged
        ? waves.length > 1
            ? normalizedWaveStarts(stagedStarts, waves.length)
            : undefined
        : startHost
          ? storedWaveStarts(project, storedWaveHost(game, startHost), waves.length)
          : undefined;
    const setStart = (index: number, start: MapWaveStart) => {
        if (!starts) return;
        const next = [...starts];
        next[index] = start;
        if (onChangeStaged) {
            onChangeStaged(ids, next, indices);
            return;
        }
        if (!startHost) return;
        mutate!((draft, edited) => {
            setWaveStarts(edited, storedWaveHost(draft, startHost), next);
            writeHostWaves(edited, draft, data, startHost, ids, indices);
        });
    };
    const move = (index: number, step: number) => {
        const next = [...ids],
            order = [...indices];
        [next[index], next[index + step]] = [next[index + step], next[index]];
        [order[index], order[index + step]] = [order[index + step], order[index]];
        change(next, order);
    };
    return (
        <section className="map-host-waves" {...attrs}>
            <MapFieldHeading title={label} />
            {waves.length ? (
                <ol className="map-host-wave-rows" aria-label={label}>
                    {waves.map((wave, index) => (
                        <li key={index} data-host-wave={wave.id} data-host-wave-index={index}>
                            <span className="map-host-wave-order">{index + 1}</span>
                            {modeIcon(wave)}
                            {navigation && project.waves?.some(row => row.id === wave.id) ? (
                                <button
                                    type="button"
                                    className="map-host-wave-copy min-w-0 text-left hover:text-accent-ink"
                                    data-host-wave-open={wave.id}
                                    aria-label={t('mapFlow.wave.edit', {name: wave.name})}
                                    onClick={() => void navigation.setSelection({type: 'level-row', id: 'reinforcements/' + wave.id})}
                                >
                                    <strong>{wave.name}</strong>
                                    <small>{waveSummary(staged?.game ?? game, data, wave)}</small>
                                </button>
                            ) : (
                                <div className="map-host-wave-copy">
                                    <strong>{wave.name}</strong>
                                    <small>{waveSummary(staged?.game ?? game, data, wave)}</small>
                                </div>
                            )}
                            <div className="map-host-wave-actions">
                                {navigation && wave.spawn.kind === 'point' ? (
                                    <IconButton
                                        size="icon-xs"
                                        label={t('mapFlow.wave.selectPoint', {name: wave.name})}
                                        icon={<MapPin />}
                                        data-host-wave-point={wave.id}
                                        onClick={() =>
                                            void navigation.setSelection({
                                                type: 'wave-point',
                                                id: wave.id,
                                                roomId: wave.spawn.kind === 'point' ? wave.spawn.roomId : undefined
                                            })
                                        }
                                    />
                                ) : null}
                                <IconButton
                                    size="icon-xs"
                                    label={th('moveUp', {name: wave.name})}
                                    icon={<ArrowUp />}
                                    disabled={index === 0}
                                    onClick={() => move(index, -1)}
                                />
                                <IconButton
                                    size="icon-xs"
                                    label={th('moveDown', {name: wave.name})}
                                    icon={<ArrowDown />}
                                    disabled={index === waves.length - 1}
                                    onClick={() => move(index, 1)}
                                />
                                <IconButton
                                    size="icon-xs"
                                    variant="destructive-ghost"
                                    label={th('remove', {name: wave.name})}
                                    icon={<Trash2 />}
                                    onClick={() =>
                                        change(
                                            ids.filter((_, at) => at !== index),
                                            indices.filter(at => at !== index)
                                        )
                                    }
                                />
                            </div>
                            {starts && index > 0 ? <WaveStartPicker name={wave.name} value={starts[index]} onChange={start => setStart(index, start)} /> : null}
                        </li>
                    ))}
                </ol>
            ) : null}
            <div className="map-host-wave-picker">
                <SelectField
                    key={choice}
                    className="min-w-0 flex-1"
                    label={th('pick')}
                    value=""
                    popupClassName="map-spawn-select"
                    searchable={library.length > 8}
                    items={[
                        {value: '', label: library.length ? th('pick') : th('libraryEmpty'), disabled: true},
                        ...library.map(wave => ({value: wave.id, label: wave.name, group: modeName(wave.mode)}))
                    ]}
                    onValueChange={add}
                />
                {mutate || staged ? (
                    stack ? (
                        <Button size="sm" variant="secondary" className="shrink-0" data-host-wave-new="" onClick={() => setCreating(true)}>
                            <ListPlus />
                            {th(waves.length ? 'stack' : 'stackFirst')}
                        </Button>
                    ) : (
                        <IconButton size="icon-sm" label={tw('add')} icon={<ListPlus />} data-host-wave-new="" onClick={() => setCreating(true)} />
                    )
                ) : null}
            </div>
            {children}
            {mutate || staged ? (
                <NewWaveDialog
                    open={creating}
                    onOpenChange={setCreating}
                    project={staged?.project ?? project}
                    game={staged?.game ?? game}
                    data={data}
                    mutate={mutate}
                    assign={(draft, edited, waveId) =>
                        assignIndexed
                            ? assignIndexed(draft, edited, [...ids, waveId], [...indices, null])
                            : assign
                              ? assign(draft, edited, [...ids, waveId])
                              : host && (host.id !== 0 || host.kind === 'scout')
                                ? writeHostWaves(edited, draft, data, host, [...ids, waveId], [...indices, null])
                                : undefined
                    }
                    onCreated={waveId => {
                        if (staged || (!assign && !assignIndexed && (!host || (host.id === 0 && host.kind !== 'scout')))) {
                            if (onChangeStaged) change([...ids, waveId], [...indices, null]);
                            else if (onChangeIndexed) onChangeIndexed([...ids, waveId], [...indices, null]);
                            else onChange([...ids, waveId]);
                        }
                    }}
                />
            ) : null}
        </section>
    );
}
const startKinds = ['together', 'after-start', 'after-exhausted', 'after-cleared'] as const;
/** 第 2 条起的开始时机；「上一条开始后」旁边跟秒数。 */
function WaveStartPicker({name, value, onChange}: {name: string; value: MapWaveStart; onChange: (start: MapWaveStart) => void}) {
    return (
        <div className="map-host-wave-start" data-host-wave-start={value.kind}>
            <div>
                <SelectField
                    inline
                    label={th('startLabel', {name})}
                    value={value.kind}
                    items={startKinds.map(kind => ({value: kind, label: th('start.' + kind)}))}
                    onValueChange={kind => {
                        if (kind !== value.kind)
                            onChange(kind === 'after-start' ? {kind, seconds: 10} : {kind: kind as Exclude<MapWaveStart['kind'], 'after-start'>});
                    }}
                />
            </div>
            {value.kind === 'after-start' ? (
                <div>
                    <NumberField
                        inline
                        aria-label={th('startSeconds', {name})}
                        value={value.seconds}
                        min={0}
                        unit={t('mapWaves.edit.unitSeconds')}
                        onValueChange={seconds => {
                            if (seconds !== null && seconds !== value.seconds) onChange({kind: 'after-start', seconds});
                        }}
                    />
                </div>
            ) : null}
        </div>
    );
}
