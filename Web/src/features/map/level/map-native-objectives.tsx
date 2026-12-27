import {OwnedFogField} from '../environment/map-owned-fog.tsx';
import {releaseCopy} from '../../../forge/map/map-block-copy.ts';
import {createListeners} from '../../../forge/lib/listeners.ts';
import {mapControlText, mapControl, mapControlProps, mapControlChoices, mapControlsIn} from '../../../forge/map/map-fields.ts';
import {ChoiceField, MapDraftContext, MapField} from '../inspector/map-fields.tsx';

import {TimedSequencePanel} from '../review/map-timed-sequence-panel.tsx';
import {UplinkPanel} from '../inspector/map-uplink-panel.tsx';
import {useContext, useEffect, useRef, useState, type ReactNode} from 'react';
import {getLanguage, t} from '../../../shared/i18n/i18n.ts';
import {copyNativeText} from '../../../forge/map/map-native-text.ts';
import {singleTextResource, type TextResourceContract, textLanguageOf} from '../../../forge/text-resource.ts';
import {MapNativeTextField} from '../inspector/map-native-text-field.tsx';
import {fixedItemName} from '../../../forge/map/map-fixed-placement.ts';
import {nativeNumber, nativeObjects, nativeString} from '../../../forge/map/map-native-values.ts';
import type {NativeDataBlock, NativeEditingDocument, NativeGameData, NativeGameDocument} from '../../../forge/map/map-native-types.ts';
import {resolveObjectiveContext, type ObjectiveContext} from '../../../forge/map/map-native-objective-context.ts';
import {
    editActivateHsuObjective,
    editGatherObjective,
    editGeneratorObjective,
    editHsuObjective,
    editObjectivePlacements,
    editRetrieveObjective,
    editTerminalObjective,
    generatorObjective,
    gatherObjective,
    resetObjectiveSupplies,
    retrieveObjective,
    taskTerminalZones,
    terminalObjective
} from '../../../forge/map/map-native-objective.ts';
import {ObjectivePlacements, ZoneDistribution} from '../map-native-placement.tsx';
import type {RunTask} from '../inspector/map-native-zone.tsx';
import {ArrowDown, ArrowUp, Plus, Trash2} from 'lucide-react';
import {Button, IconButton} from '../../../shared/ui/button.tsx';
import {Textarea} from '../../../shared/ui/input.tsx';
import {FieldHelp} from '../../../shared/ui/field-help.tsx';

import type {Choice} from '../inspector/map-fields.tsx';
import {MapDrafts, type MapDraft} from '../state/map-drafts.ts';
import {completeObjectiveSetup, objectiveSetup} from '../map-native-setup.ts';
import type {MapProject, NativeBlock} from '../../../forge/map/map-types.ts';
import {TimedRoundsPanel, UplinkRoundsPanel} from '../inspector/map-objective-rounds-panel.tsx';
import {
    facilityObjectivePatch,
    gatherNumberFields,
    generatorObjectivePatch,
    itemObjectiveModel,
    itemObjectivePatch,
    nativeObjectList,
    objectivePlacementGroups,
    parameterFieldShownValue,
    parameterObjectiveForms,
    parameterObjectivePatch,
    taskTerminalSelection,
    taskTerminalZoneValue,
    terminalObjectivePatch,
    type Mutate,
    type ParameterObjectiveField
} from '../map-native-objective-model.ts';
import {errorMessage} from '../../../forge/json.ts';

/** 原生目标编辑器，按 `WardenObjective.Type` 分两半：
 *  - 目标设备自己的设置（`ObjectiveSettings…`）在右侧 Inspector 里，选中目标时打开；
 *  - 摆放（候选区域组、区域分布）在左侧「目标与撤离 → 任务物放在哪」（`ObjectivePlacementEditor`），只管放在哪、放多少。
 *  目标上的事件（激活、撤离、反应堆每一波、HSU 激活、计时终端每一轮）在 Inspector 的“当……时”，不在这里。
 *
 *  设置改一项写一项（输入框显示的就是数据里的值）；只有任务终端可能顺手新建终端，留一个确认按钮。
 *  判定在 `map-native-objective-model.ts` 的纯函数里。 */

export interface ObjectiveEditorProps {
    /** 原生目标类型，外壳原样传 `WardenObjective.Type`。 */
    type: number;
    game: NativeEditingDocument;
    data: NativeGameData;
    mutate: Mutate;
    run: RunTask;
    target: ObjectiveContext;
    zoneName: (index: number) => string;
    /** Existing document/expedition/objective location; only scopes transient editor input. */
    draftScope: string;
    /** The existing authored project is stable across native-view rebuilds and inspector remounts. */
    draftSource?: MapProject;
    /** Reveal the existing inspector field when a retained hidden draft blocks Save. */
    onDraftFocus?: () => void;
    /** Subscribe to definitive owner-context departure; independent of whether this panel is mounted. */
    watchDraftDeparture?: (retire: () => void) => () => void;
}

export interface ObjectiveSetupProps {
    game: NativeEditingDocument;
    data: NativeGameData;
    target: ObjectiveContext;
    mutate: Mutate;
    run: RunTask;
    zoneName: (index: number) => string;
}

/** 原版物品在选项里的名字：和放置面板同一句（带颜色、阶段或外观后缀）。 */
const itemName = (item: NativeDataBlock) =>
    fixedItemName({itemId: item.persistentID, publicName: nativeString(item.publicName), name: nativeString(item.name)});

function requiredObjectiveContext(game: NativeGameDocument, data: NativeGameData, target: ObjectiveContext) {
    const resolved = resolveObjectiveContext(game, data, target);
    if (!resolved.reference || !resolved.objective) throw Error('Missing objective data');
    return {...resolved, reference: resolved.reference, objective: resolved.objective};
}
const emptyText = () => singleTextResource('', textLanguageOf(getLanguage()));

/** 字段值留在组件状态里，所以换目标（层、链式条目或类型）时必须换实例，否则上一个目标的输入会留在
 *  新目标上。旧实现每次重绘整份重建表单；这里由编辑器自己按目标地址重建，外壳不用加 key。 */
function keyedByObjective<P extends {target: ObjectiveContext}>(Editor: (props: P) => ReactNode, identity: (props: P) => string) {
    return function ObjectiveEditorForContext(props: P) {
        return <Editor key={identity(props)} {...props} />;
    };
}
/** 目标编辑器的身份：层、链式条目与目标类型。 */
const objectiveIdentity = (props: ObjectiveEditorProps) => `${props.type}:${props.target.layer}:${props.target.chainId ?? ''}`;

/** 多行文本字段：`map-fields` 的文本字段是单行输入，原生目标的说明、命令输出与有序引用沿用 textarea。
 *  打字时只改输入框，离开输入框时写入一次。 */
function TextareaField({label, help, value, onCommit}: {label: string; help?: ReactNode; value: string; onCommit: (value: string) => void}) {
    const [draft, setDraft] = useState(value),
        [seen, setSeen] = useState(value);
    if (seen !== value) {
        setSeen(value);
        setDraft(value);
    }
    // 说明在标签旁的 ⓘ 里，不在输入框下面。
    return (
        <label className="map-field">
            <span className="flex min-w-0 items-center gap-1">
                {label}
                {help && help !== label ? <FieldHelp text={help} /> : null}
            </span>
            <Textarea
                value={draft}
                onChange={event => setDraft(event.target.value)}
                onBlur={() => {
                    if (draft !== value) onCommit(draft);
                }}
            />
        </label>
    );
}

/** 类型 5 任务终端：区域、任务命令、说明、输出与使用规则，保存一次写入。激活扫描是目标“当……时”里的一项，
 *  保存时照写它现在的值，不在这里另开一个入口。 */
function TerminalObjectiveForm({game, data, mutate, run, target, zoneName}: ObjectiveEditorProps) {
    const {reference, objective} = terminalObjective(game, data, target);
    const zones = taskTerminalZones(game, data, target);
    const [zoneValue, setZoneValue] = useState(() => taskTerminalZoneValue(reference));
    const [command, setCommand] = useState(() => nativeString(objective.SpecialTerminalCommand) ?? '');
    const [description, setDescription] = useState(() => copyNativeText(game, data, objective.SpecialTerminalCommandDesc) ?? emptyText());
    const [outputs, setOutputs] = useState<TextResourceContract[]>(() =>
        Array.isArray(objective.PostCommandOutput) ? objective.PostCommandOutput.map(value => copyNativeText(game, data, value) ?? emptyText()) : []
    );
    const [rule, setRule] = useState(() => String(nativeNumber(objective.SpecialCommandRule) ?? 0));
    const selection = taskTerminalSelection(zones, zoneValue);
    const scan = String(nativeNumber(objective.ChainedPuzzleToActive) ?? 0);
    return (
        <>
            <MapField
                control="map-native-objectives.taskTerminalZone"
                value={zoneValue}
                choices={zones.flatMap(zone => {
                    const index = nativeNumber(zone.LocalIndex);
                    return index === undefined ? [] : [[String(index), zoneName(index)] as Choice];
                })}
                onCommit={setZoneValue}
            />
            <MapField control="map-native-objectives.taskCommand" value={command} onCommit={setCommand} />
            <MapNativeTextField control="map-native-objectives.commandDescription" view={game} data={data} value={description} onCommit={setDescription} />
            <section className="grid min-w-0 gap-2">
                <header className="flex items-center gap-2">
                    <strong className="min-w-0 flex-1 text-ui-sm text-fg-2">
                        {mapControlText('map-native-objectives.mapNativeObjectiveUi.commandOutputOneEntryPerLine')}
                    </strong>
                    <IconButton
                        size="icon-sm"
                        className="text-accent-ink"
                        label={t('mapNativeObjectiveUi.addCommandOutput')}
                        icon={<Plus />}
                        onClick={() => setOutputs(rows => [...rows, emptyText()])}
                    />
                </header>
                {outputs.map((output, index) => (
                    <div key={index} className="flex min-w-0 items-start gap-1">
                        <MapNativeTextField
                            className="min-w-0 flex-1"
                            label={mapControlText('map-native-objectives.mapNativeObjectiveUi.commandOutputOneEntryPerLine') + ' ' + (index + 1)}
                            view={game}
                            data={data}
                            value={output}
                            onCommit={value => setOutputs(rows => rows.map((row, rowIndex) => (rowIndex === index ? value : row)))}
                        />
                        <IconButton
                            size="icon-xs"
                            variant="destructive-ghost"
                            label={t('editorShell.kit.removeItem', {name: String(index + 1)})}
                            icon={<Trash2 />}
                            onClick={() => setOutputs(rows => rows.filter((_, rowIndex) => rowIndex !== index))}
                        />
                    </div>
                ))}
            </section>
            <MapField control="map-native-objectives.useRule" value={rule} onCommit={setRule} />
            <Button
                className="justify-self-start"
                disabled={!selection.selected}
                onClick={() =>
                    run(() =>
                        mutate(draft =>
                            editTerminalObjective(draft, data, target, {
                                ...terminalObjectivePatch({zoneValue, command, description, outputs, rule, scan}),
                                createTerminal: selection.createTerminal
                            })
                        )
                    )
                }
            >
                {selection.label}
            </Button>
        </>
    );
}

/** 类型 10 特殊 HSU 激活：两个物品引用加五个开关，改一项写一项。激活时的效果在目标的“当……时”。 */
function SpecialHsuObjectiveForm({game, data, mutate, run, target}: ObjectiveEditorProps) {
    const {objective} = requiredObjectiveContext(game, data, target);
    const checkFields = mapControlsIn('hsu.options').filter(row => row.type === 'boolean'),
        itemFields = mapControlsIn('hsu.options').filter(row => row.type === 'choice');
    const checks: Record<string, boolean> = Object.fromEntries(checkFields.map(row => [row.path!, !!objective[row.path!]]));
    const items: Record<string, number> = Object.fromEntries(itemFields.map(row => [row.path!, Number(objective[row.path!] || 0)]));
    const save = (nextChecks: Record<string, boolean>, nextItems: Record<string, number>) =>
        run(() => {
            const patch = facilityObjectivePatch(objective, nextChecks, nextItems);
            if (Object.keys(patch).length) mutate(draft => editActivateHsuObjective(draft, data, target, patch));
        });
    return (
        <>
            {itemFields.map(row => {
                const allItems = data.Item?.Blocks ?? [];
                const catalog = allItems.filter(item => nativeNumber(item.inventorySlot) === 8);
                const choices: Choice[] = [
                    ['0', t('mapNativeFacilityObjectiveUi.0None')],
                    ...catalog.map((item): Choice => [String(item.persistentID), itemName(item)])
                ];
                const value = items[row.path!];
                if (value && !catalog.some(item => item.persistentID === value)) {
                    const missing = allItems.find(item => item.persistentID === value);
                    choices.push([
                        String(value),
                        `${missing ? itemName(missing) : t('mapNativeFacilityObjectiveUi.unknownItem')} · ${t('mapNativeFacilityObjectiveUi.verify')}`
                    ]);
                }
                return (
                    <MapField
                        key={row.key}
                        control={row.key}
                        value={String(value)}
                        choices={choices}
                        onCommit={next => save(checks, {...items, [row.path!]: Number(next)})}
                    />
                );
            })}
            {checkFields.map(row => (
                <MapField key={row.key} control={row.key} value={checks[row.path!]} onCommit={next => save({...checks, [row.path!]: next}, items)} />
            ))}
        </>
    );
}

/** 类型 9 中央发电机组：要接通几台发电机、放几块电池，以及接通过程中的雾变化步骤。
 *  中段扫描在目标的“当……时”，共享机组与电池放在哪在左侧“任务物放在哪”。 */
function GeneratorObjectiveForm({game, data, mutate, run, target}: ObjectiveEditorProps) {
    const {objective} = generatorObjective(game, data, target);
    const current = {
        generators: nativeNumber(objective.CentralPowerGenClustser_NumberOfGenerators) ?? 0,
        cells: nativeNumber(objective.CentralPowerGenClustser_NumberOfPowerCells) ?? 0,
        fogSteps: nativeObjectList(objective.CentralPowerGenClustser_FogDataSteps),
        fogChanged: false
    };
    const save = (change: Partial<typeof current>) =>
        run(() => {
            const edit = generatorObjectivePatch(objective, {...current, ...change});
            if (Object.keys(edit).length) mutate(draft => editGeneratorObjective(draft, data, target, edit));
        });
    const steps = (next: NativeBlock[]) => save({fogSteps: next, fogChanged: true});
    return (
        <>
            <MapField control="map-native-objectives.requiredGenerators" value={current.generators} onCommit={generators => save({generators})} />
            <MapField control="map-native-objectives.powerCells" value={current.cells} onCommit={cells => save({cells})} />
            <section className="grid gap-1" data-generator-fog-steps="">
                <header className="flex items-center gap-2">
                    <strong className="min-w-0 flex-1 text-ui-sm text-fg-2">{t('mapNativeGeneratorObjectiveUi.fogSteps')}</strong>
                    <IconButton
                        size="icon-sm"
                        className="text-accent-ink"
                        label={t('mapNativeGeneratorObjectiveUi.addFogStep')}
                        icon={<Plus />}
                        onClick={() => steps([...current.fogSteps, {m_fogDataId: 0, m_transitionToTime: 0}])}
                    />
                </header>
                {current.fogSteps.map((step, index) => (
                    <div key={index} className="flex items-start gap-1" data-generator-fog-step={index}>
                        <span className="mb-2 w-4 shrink-0 text-ui-sm tabular-nums text-fg-3">{index + 1}</span>
                        <div className="grid min-w-0 flex-1 gap-1">
                            <OwnedFogField
                                label={mapControlText('map-native-objectives.fogPreset')}
                                none={{label: t('mapInspector.objectiveExitFogKeep')}}
                                game={game}
                                data={data}
                                value={nativeNumber(step.m_fogDataId) ?? 0}
                                mutate={mutate}
                                write={(draft, id) =>
                                    editGeneratorObjective(
                                        draft,
                                        data,
                                        target,
                                        generatorObjectivePatch(objective, {
                                            ...current,
                                            fogSteps: current.fogSteps.map((row, at) => (at === index ? {...row, m_fogDataId: id} : row)),
                                            fogChanged: true
                                        })
                                    )
                                }
                            />
                        </div>
                        <div className="w-24 shrink-0">
                            <MapField
                                control="map-native-objectives.transitionTimeSeconds"
                                value={nativeNumber(step.m_transitionToTime) ?? 0}
                                onCommit={value => steps(current.fogSteps.map((row, at) => (at === index ? {...row, m_transitionToTime: value} : row)))}
                            />
                        </div>
                        <IconButton
                            variant="destructive-ghost"
                            size="icon-xs"
                            className="mb-1"
                            label={t('mapNativeGeneratorObjectiveUi.removeStep')}
                            icon={<Trash2 />}
                            onClick={() =>
                                run(() =>
                                    mutate(draft => {
                                        releaseCopy(draft, 'FogSettings', nativeNumber(step.m_fogDataId) ?? 0);
                                        editGeneratorObjective(
                                            draft,
                                            data,
                                            target,
                                            generatorObjectivePatch(objective, {
                                                ...current,
                                                fogSteps: current.fogSteps.filter((_, at) => at !== index),
                                                fogChanged: true
                                            })
                                        );
                                    })
                                )
                            }
                        />
                    </div>
                ))}
            </section>
        </>
    );
}

interface ObjectiveItemDraftInput {
    value: readonly string[];
    identity: string;
    source: object;
    missing: (token: string) => boolean;
    write: (next: readonly string[], base: readonly string[], owner: string) => boolean;
    reveal?: () => void;
    watchDeparture?: (retire: () => void) => () => void;
}
export const objectiveItemListField = 'retrieve-item-list';
/** The existing draft coordinator owns this transient list, so inspector tabs/drawers may unmount safely.
 * A pending edit retains its original source and writer; new views never silently rebase it. */
class ObjectiveItemDraft implements MapDraft {
    private pending: (ObjectiveItemDraftInput & {values: string[]; base: string[]}) | null = null;
    private listeners = createListeners();
    private stopDeparture: (() => void) | null = null;
    private retired = false;
    error = '';
    focusControl: (() => void) | null = null;
    constructor(
        private owner: MapDrafts,
        private key: string,
        private input: ObjectiveItemDraftInput
    ) {}
    update(input: ObjectiveItemDraftInput) {
        if (!this.retired) this.input = input;
    }
    items = (): readonly string[] => this.pending?.values ?? this.input.value;
    dirty = (): boolean => this.pending !== null;
    private same(left: readonly string[], right: readonly string[]) {
        return left.length === right.length && left.every((entry, index) => entry === right[index]);
    }
    private reason() {
        const draft = this.pending,
            current = this.input;
        if (!draft) return '';
        if (draft.source !== current.source || draft.identity !== current.identity || !this.same(draft.base, current.value))
            return t('mapNativeItemObjectiveUi.listChanged');
        return draft.values.some(current.missing) ? t('mapNativeItemObjectiveUi.repairAllItems') : '';
    }
    private stopWatching() {
        const stop = this.stopDeparture;
        this.stopDeparture = null;
        stop?.();
    }
    private releaseIfClean() {
        if (!this.pending) {
            this.stopWatching();
            if (!this.listeners.size) this.owner.release(this.key, this);
        }
    }
    private changed() {
        this.releaseIfClean();
        this.owner.touch();
        this.listeners.emit();
    }
    private retire = () => {
        if (this.retired) return;
        this.retired = true;
        this.pending = null;
        this.error = '';
        this.stopWatching();
        this.owner.release(this.key, this);
        this.listeners.emit();
    };
    subscribe = (listener: () => void) => {
        if (this.retired) return () => {};
        this.owner.retain(this.key, () => this);
        const off = this.listeners.subscribe(listener);
        return () => {
            off();
            this.releaseIfClean();
        };
    };
    invalid = (): boolean => !!this.reason();
    focus = () => {
        this.error = this.reason() || this.error;
        this.changed();
        this.input.reveal?.();
        this.focusControl?.();
    };
    discard = () => {
        if (this.retired) return;
        this.pending = null;
        this.error = '';
        this.changed();
    };
    commit = (): boolean => {
        if (this.retired) return false;
        const draft = this.pending;
        if (!draft) return true;
        const invalid = this.reason();
        if (invalid) {
            this.error = invalid;
            this.focus();
            return false;
        }
        try {
            const committed = draft.write(draft.values, draft.base, draft.identity);
            if (this.retired) return false;
            if (!committed) {
                this.error = t('mapNativeItemObjectiveUi.applyFailed');
                this.focus();
                return false;
            }
            this.pending = null;
            this.error = '';
            this.changed();
            return true;
        } catch (failure) {
            this.error = errorMessage(failure);
            this.focus();
            return false;
        }
    };
    stage = (update: (current: readonly string[]) => string[]) => {
        if (this.retired) return;
        if (this.owner.retain(this.key, () => this) !== this) {
            this.error = t('mapNativeItemObjectiveUi.listChanged');
            this.changed();
            return;
        }
        const previous = this.pending ?? {...this.input, base: [...this.input.value], values: [...this.input.value]},
            values = update(previous.values);
        this.pending =
            this.same(values, previous.base) &&
            previous.source === this.input.source &&
            previous.identity === this.input.identity &&
            this.same(previous.base, this.input.value)
                ? null
                : {...previous, values};
        this.error = '';
        if (this.pending && !this.stopDeparture) {
            const stop = this.pending.watchDeparture?.(this.retire);
            if (this.retired || !this.pending) stop?.();
            else this.stopDeparture = stop ?? null;
        }
        if (!this.retired) this.changed();
    };
}
function useObjectiveItemDraft(scope: string, input: ObjectiveItemDraftInput) {
    const context = useContext(MapDraftContext),
        fallback = useRef<MapDrafts | null>(null);
    fallback.current ??= new MapDrafts();
    const owner = context ?? fallback.current,
        host = useRef<HTMLElement | null>(null),
        [, redraw] = useState(0);
    const key = 'objective-items:' + JSON.stringify([scope, input.identity]);
    const draft = owner.retain(key, () => new ObjectiveItemDraft(owner, key, input));
    draft.update(input);
    useEffect(() => {
        const focus = () => host.current?.querySelector<HTMLElement>('input,[role="combobox"],button')?.focus();
        draft.focusControl = focus;
        const unsubscribe = draft.subscribe(() => redraw(version => version + 1));
        return () => {
            if (draft.focusControl === focus) draft.focusControl = null;
            unsubscribe();
        };
    }, [draft]);
    return {items: draft.items(), dirty: draft.dirty(), error: draft.error, host, stage: draft.stage, apply: draft.commit, discard: draft.discard};
}

/** 类型 3/6 收集与取回物品：物品字段是原生引用，作者块按工程编号写回 `$ref`。 */
function ItemObjectiveForm({type, game, data, mutate, run, target, draftScope, draftSource, onDraftFocus, watchDraftDeparture}: ObjectiveEditorProps) {
    const {objective} = (type === 3 ? gatherObjective : retrieveObjective)(game, data, target);
    const model = itemObjectiveModel(game, data, type),
        gathered = type === 3;
    const current = {
        numbers: Object.fromEntries(gatherNumberFields.map(([key, native]) => [key, Number(objective[native] ?? 0)])) as Record<string, number>,
        override: !!objective.OverrideNoRequiredItemsForExit,
        itemToken: gathered ? model.tokenOf(objective.Gather_ItemId) : undefined,
        itemsText: gathered ? undefined : (Array.isArray(objective.Retrieve_Items) ? objective.Retrieve_Items : []).map(model.tokenOf).join('\n')
    };
    // Display names are separate from the unchanged reference tokens passed to the model.
    const labelOf = (token: string) => {
        const authorId = model.authorOf(token);
        if (authorId) {
            const item = model.authoredBlock(authorId);
            if (!item) return t('mapNativeItemObjectiveUi.missingItem');
            const name =
                nativeString(item.publicName) ||
                nativeString(item.name) ||
                t('mapNativeItemObjectiveUi.unnamedCustomItem', {number: model.authoredItems.findIndex(([id]) => id === authorId) + 1});
            return (
                name +
                ' · ' +
                t('mapNativeItemObjectiveUi.authoredItem') +
                (nativeNumber(item.inventorySlot) === (gathered ? 7 : 8) ? '' : ' · ' + t('mapNativeItemObjectiveUi.slotMismatchVerify'))
            );
        }
        return model.catalog.has(Number(token)) ? model.labelOf(token) : t('mapNativeItemObjectiveUi.missingItem');
    };
    const missingItem = (token: string) => {
        const authorId = model.authorOf(token);
        return authorId ? !model.authoredBlock(authorId) : !model.catalog.has(Number(token));
    };
    const tokens = model
        .choices()
        .map(choiceValue)
        .filter(token => !missingItem(token));
    const choices: Choice[] = tokens.map(token => [token, labelOf(token)]);
    const [pick, setPick] = useState(() => tokens[0] ?? '');
    const selectedPick = tokens.includes(pick) ? pick : (tokens[0] ?? '');
    const itemToken = current.itemToken ?? '',
        itemsText = current.itemsText ?? '',
        storedItems = itemsText ? itemsText.split('\n') : [];
    const itemChoices = (token: string): Choice[] => (tokens.includes(token) ? choices : [...choices, [token, labelOf(token)]]);
    const save = (change: Partial<typeof current>) =>
        run(() => {
            const patch = itemObjectivePatch(model, type, objective, {...current, ...change});
            if (Object.keys(patch).length)
                mutate(draft => {
                    if (gathered) editGatherObjective(draft, data, target, patch);
                    else editRetrieveObjective(draft, data, target, patch);
                });
        });
    const objectiveOwner = (view: NativeEditingDocument, id: number) =>
        Object.entries(view.bindings.blocks).find(([, binding]) => binding.type === 'WardenObjective' && binding.id === id)?.[0] ?? String(id);
    const list = useObjectiveItemDraft(draftScope, {
        value: storedItems,
        identity: objectiveOwner(game, objective.persistentID),
        source: draftSource ?? game,
        missing: missingItem,
        reveal: onDraftFocus,
        watchDeparture: watchDraftDeparture,
        write: (items, base, owner) =>
            mutate(draft => {
                const live = retrieveObjective(draft, data, target).objective,
                    liveModel = itemObjectiveModel(draft, data, type);
                const original = (Array.isArray(live.Retrieve_Items) ? live.Retrieve_Items : []).map(liveModel.tokenOf);
                if (
                    objectiveOwner(draft, live.persistentID) !== owner ||
                    original.length !== base.length ||
                    original.some((token, index) => token !== base[index])
                )
                    throw Error(t('mapNativeItemObjectiveUi.listChanged'));
                const patch = itemObjectivePatch(liveModel, type, live, {itemsText: items.join('\n'), override: !!live.OverrideNoRequiredItemsForExit});
                if (Object.keys(patch).length) editRetrieveObjective(draft, data, target, patch);
            })
    });
    const items = list.items;
    const moveItem = (index: number, offset: number) =>
        list.stage(items => {
            const next = [...items];
            [next[index], next[index + offset]] = [next[index + offset], next[index]];
            return next;
        });
    return (
        <>
            {gathered ? (
                <>
                    <div data-editor-field="map-native-objectives.itemID" data-map-control="map-native-objectives.itemID">
                        <ChoiceField
                            label={t('mapNativeItemObjectiveUi.itemID')}
                            value={itemToken}
                            choices={itemChoices(itemToken)}
                            onCommit={value => save({itemToken: value})}
                        />
                    </div>
                    {mapControlsIn('objective.gather').map(control => (
                        <MapField
                            key={control.key}
                            control={control.key}
                            value={current.numbers[control.stateKey!]}
                            onCommit={value => save({numbers: {...current.numbers, [control.stateKey!]: value}})}
                        />
                    ))}
                </>
            ) : (
                <>
                    <section
                        ref={list.host}
                        onKeyDown={event => {
                            if (event.key === 'Escape' && list.dirty) {
                                event.preventDefault();
                                event.stopPropagation();
                                list.discard();
                            }
                        }}
                        className="grid min-w-0 gap-2"
                        data-editor-field={objectiveItemListField}
                        data-map-control="map-native-objectives.mapNativeItemObjectiveUi.orderedItemIDsOnePerLineDuplicates"
                        aria-label={t('mapNativeItemObjectiveUi.orderedItems')}
                    >
                        {items.length ? (
                            <ol className="m-0 grid list-none gap-2 p-0">
                                {items.map((token, index) => {
                                    const item = labelOf(token),
                                        number = index + 1,
                                        missing = missingItem(token);
                                    return (
                                        <li key={index} className="grid min-w-0 gap-1 rounded-control border border-line p-2" data-objective-item={index}>
                                            <ChoiceField
                                                label={t('mapNativeItemObjectiveUi.itemNumber', {number})}
                                                value={token}
                                                choices={itemChoices(token)}
                                                searchable
                                                onCommit={value => list.stage(items => items.map((entry, at) => (at === index ? value : entry)))}
                                            />
                                            {missing ? (
                                                <p role="status" className="map-help text-warn">
                                                    {t('mapNativeItemObjectiveUi.missingItemHelp')}
                                                </p>
                                            ) : null}
                                            <div className="flex flex-wrap justify-end gap-1">
                                                <IconButton
                                                    size="icon-sm"
                                                    label={t('mapNativeItemObjectiveUi.moveItemUp', {number, item})}
                                                    icon={<ArrowUp />}
                                                    disabled={index === 0}
                                                    onClick={() => moveItem(index, -1)}
                                                />
                                                <IconButton
                                                    size="icon-sm"
                                                    label={t('mapNativeItemObjectiveUi.moveItemDown', {number, item})}
                                                    icon={<ArrowDown />}
                                                    disabled={index === items.length - 1}
                                                    onClick={() => moveItem(index, 1)}
                                                />
                                                <IconButton
                                                    variant="destructive-ghost"
                                                    size="icon-sm"
                                                    label={t('mapNativeItemObjectiveUi.removeItem', {number, item})}
                                                    icon={<Trash2 />}
                                                    onClick={() => list.stage(items => items.filter((_, at) => at !== index))}
                                                />
                                            </div>
                                        </li>
                                    );
                                })}
                            </ol>
                        ) : (
                            <p className="map-help">{t('mapNativeItemObjectiveUi.noItems')}</p>
                        )}
                        <div className="flex items-end gap-1">
                            <div
                                className="min-w-0 flex-1"
                                data-editor-field="map-native-objectives.catalogItem"
                                data-map-control="map-native-objectives.catalogItem"
                            >
                                <ChoiceField
                                    label={t('mapNativeItemObjectiveUi.catalogItem')}
                                    value={selectedPick}
                                    choices={choices}
                                    searchable
                                    disabled={!choices.length}
                                    onCommit={setPick}
                                />
                            </div>
                            <IconButton
                                size="icon-sm"
                                className="mb-0.5 text-accent-ink"
                                label={t('mapNativeItemObjectiveUi.appendItem')}
                                icon={<Plus />}
                                disabled={!selectedPick}
                                onClick={() => list.stage(items => [...items, selectedPick])}
                            />
                        </div>
                        {list.error ? (
                            <p role="alert" className="map-help text-danger-ink">
                                {list.error}
                            </p>
                        ) : null}
                        {list.dirty ? (
                            <div className="flex flex-wrap items-center gap-2">
                                <Button size="sm" onClick={list.apply}>
                                    {t('mapNativeItemObjectiveUi.applyItems')}
                                </Button>
                                <Button size="sm" variant="secondary" onClick={list.discard}>
                                    {t('mapNativeItemObjectiveUi.discardItems')}
                                </Button>
                                <span className="map-help" role="status">
                                    {t('mapNativeItemObjectiveUi.pendingItems')}
                                </span>
                            </div>
                        ) : null}
                    </section>
                </>
            )}
            <MapField
                control="map-native-objectives.doNotRequireObjectiveItemsForExtraction"
                value={current.override}
                onCommit={override => save({override})}
            />
        </>
    );
}

/** 编号选项的取值：`Choice` 既可以是元组也可以是对象。 */
function choiceValue(choice: Choice): string {
    return 'value' in choice ? choice.value : String(choice[0]);
}

/** 选项字段的取值不在选项表里时补一条“原生值”：数据里的取值不能被下拉吞掉。 */
function parameterOptionChoices(control: string, value: number): Choice[] {
    const choices: Choice[] = mapControlChoices(control);
    if (!choices.some(choice => choiceValue(choice) === String(value))) choices.push([String(value), t('mapNativeTimedObjectiveUi.nativeValue') + value]);
    return choices;
}

/** 类型 7/8/11/12/13/14/15：按字段表渲染目标参数，文本字段可能是 Text 块引用。 */
function ParameterObjectiveForm({type, game, data, mutate, run, target, zoneName}: ObjectiveEditorProps) {
    const {reference, objective, layout} = requiredObjectiveContext(game, data, target);
    const zones = nativeObjects(layout.Zones);
    const uplink = type === 8 || type === 13;
    // 上行的终端数与验证轮数在上行卡片里改，这里只留出怪方位。
    const {edit} = parameterObjectiveForms[type];
    const fields: ParameterObjectiveField[] = mapControlsIn(`objective.type.${type}`)
        .filter(row => !uplink || row.stateKey === 'waveSpawnType')
        .map(row => ({
            key: row.stateKey!,
            native: row.path!,
            labelKey: row.key,
            kind: parameterObjectiveForms[type].fields.find(field => field.key === row.stateKey)?.kind ?? row.valueKind
        }));
    const draftValue = (field: ParameterObjectiveField, value: unknown) =>
        field.kind === 'resource' ? parameterFieldShownValue(game, data, field, value) : field.kind === 'text' ? String(value ?? '') : Number(value ?? 0);
    const values: Record<string, unknown> = Object.fromEntries(fields.map(field => [field.key, draftValue(field, objective[field.native])]));
    const setValue = (key: string, value: unknown) =>
        run(() => {
            const patch = parameterObjectivePatch(game, data, fields, objective, {...values, [key]: value});
            if (Object.keys(patch).length) mutate(draft => edit?.(draft, data, target, patch));
        });
    return (
        <>
            {uplink ? (
                <UplinkPanel
                    type={type}
                    game={game}
                    data={data}
                    target={target}
                    reference={reference}
                    objective={objective}
                    zones={zones}
                    zoneName={zoneName}
                    mutate={mutate}
                />
            ) : null}
            {uplink ? <UplinkRoundsPanel game={game} data={data} target={target} objective={objective} mutate={mutate} /> : null}
            {fields.map(field => {
                const control = field.labelKey,
                    metadata = mapControl(control);
                if (field.kind === 'resource')
                    return (
                        <MapNativeTextField
                            key={field.key}
                            control={control}
                            value={values[field.key]}
                            view={game}
                            data={data}
                            onCommit={value => setValue(field.key, value)}
                        />
                    );
                if (metadata.type === 'textarea')
                    return (
                        <TextareaField
                            key={field.key}
                            {...mapControlProps(control)}
                            value={String(values[field.key] ?? '')}
                            onCommit={value => setValue(field.key, value)}
                        />
                    );
                if (metadata.type === 'choice')
                    return (
                        <MapField
                            key={field.key}
                            control={control}
                            value={String(values[field.key] ?? 0)}
                            choices={parameterOptionChoices(control, Number(values[field.key] ?? 0))}
                            onCommit={value => setValue(field.key, Number(value))}
                        />
                    );
                return <MapField key={field.key} control={control} value={Number(values[field.key] ?? 0)} onCommit={value => setValue(field.key, value)} />;
            })}
            {type === 15 ? (
                <TimedSequencePanel data={data} target={target} reference={reference} objective={objective} zones={zones} zoneName={zoneName} mutate={mutate} />
            ) : null}
            {type === 15 ? (
                <TimedRoundsPanel
                    game={game}
                    data={data}
                    target={target}
                    objective={objective}
                    mutate={mutate}
                    zoneName={zoneName}
                    poolZones={[
                        ...new Set(
                            objectivePlacementGroups(reference.ZonePlacementDatas)
                                .flat()
                                .map(candidate => candidate.LocalIndex)
                        )
                    ]}
                />
            ) : null}
        </>
    );
}

/** 目标设备自己的设置，按目标类型选编辑器；反应堆（1/2）由 Inspector 分成“基本 / 波次”两页，不在这张表里。
 *  普通 HSU（0）除了放在哪没有别的设置。表外的类型返回 null。 */
export function hasObjectiveSettings(type: number): boolean {
    return type in objectiveSettingsEditors;
}
export function ObjectiveSettingsEditor(props: ObjectiveEditorProps) {
    const Editor = objectiveSettingsEditors[props.type];
    return Editor ? <Editor key={objectiveIdentity(props)} {...props} /> : null;
}
const objectiveSettingsEditors: Partial<Record<number, (props: ObjectiveEditorProps) => ReactNode>> = {
    3: ItemObjectiveForm,
    5: TerminalObjectiveForm,
    6: ItemObjectiveForm,
    7: ParameterObjectiveForm,
    8: ParameterObjectiveForm,
    9: GeneratorObjectiveForm,
    10: SpecialHsuObjectiveForm,
    11: ParameterObjectiveForm,
    12: ParameterObjectiveForm,
    13: ParameterObjectiveForm,
    14: ParameterObjectiveForm,
    15: ParameterObjectiveForm
};

/** 有候选区域组或区域分布要摆的目标类型；任务终端、上行、计时序列与生存目标的位置在它们自己的设置里。 */
export const hasObjectivePlacement = (type: number): boolean => [0, 1, 2, 3, 6, 7, 9, 10, 12, 14].includes(type);
/** 左侧「任务物放在哪」：这个目标的设备与任务物放在哪、放多少——普通 HSU 与中央发电机组按区域数量分布，
 *  其余按候选区域组。 */
function ObjectivePlacementForm(props: ObjectiveEditorProps) {
    const {type, game, data, mutate, run, target, zoneName} = props,
        draftScope = JSON.stringify([props.draftScope, objectiveIdentity(props)]);
    const {reference, objective, layout} = requiredObjectiveContext(game, data, target);
    const zones = nativeObjects(layout.Zones);
    if (!hasObjectivePlacement(type)) return null;
    const groups = objectivePlacementGroups(reference.ZonePlacementDatas);
    const save = (rows: Parameters<typeof editObjectivePlacements>[3]) => mutate(draft => editObjectivePlacements(draft, data, target, rows));
    return (
        <>
            {type === 0 ? (
                <ZoneDistribution
                    draftScope={draftScope}
                    zones={zones}
                    fieldName="HSUsInZone"
                    title={t('mapNativeFacilityObjectiveUi.normalHSUDistribution')}
                    help={t('mapNativeFacilityObjectiveUi.normalHSUDistributionHelp')}
                    zoneName={zoneName}
                    run={run}
                    onSave={rows => mutate(draft => editHsuObjective(draft, data, target, {hsuPlacements: rows}))}
                />
            ) : null}
            {type === 9 ? (
                <>
                    <p>{t('mapNativeGeneratorObjectiveUi.theseSharedGeneratorClustersBelongToThe')}</p>
                    <ObjectivePlacements
                        draftScope={draftScope}
                        groups={groups}
                        zones={zones}
                        zoneName={zoneName}
                        run={run}
                        resetCount={nativeNumber(objective.CentralPowerGenClustser_NumberOfPowerCells) ?? 0}
                        resetLabel={t('mapNativeGeneratorObjectiveUi.resetPowerCellSupply')}
                        onSave={save}
                        onReset={rows => mutate(draft => editGeneratorObjective(draft, data, target, {cellZoneGroups: rows}))}
                    />
                </>
            ) : (
                <ObjectivePlacements
                    draftScope={draftScope}
                    groups={groups}
                    zones={zones}
                    zoneName={zoneName}
                    run={run}
                    onSave={save}
                    onReset={rows => mutate(draft => resetObjectiveSupplies(draft, data, target, rows))}
                />
            )}
        </>
    );
}

/** 类型 3/6/9 的缺口补齐：把目标自己写的数量与候选组一次补成显式摆放。 */
function ObjectiveSetupForm({game, data, target, mutate, run, zoneName}: ObjectiveSetupProps) {
    const [deviceZone, setDeviceZone] = useState('');
    const [supplyZone, setSupplyZone] = useState('');
    const [include, setInclude] = useState(true);
    const status = objectiveSetup(game, data, target);
    if (!status) return null;
    const {layout} = resolveObjectiveContext(game, data, target);
    const zoneChoices: Choice[] = [
        {value: '', label: t('mapNativeSetupUi.chooseAZone')},
        ...nativeObjects(layout.Zones).flatMap(zone => {
            const index = nativeNumber(zone.LocalIndex);
            return index === undefined ? [] : [[String(index), zoneName(index)] as Choice];
        })
    ];
    const clusterPicker = status.type === 9 && status.required > 0 && !status.clusters;
    const supplyPicker = !!status.needsPlacement;
    const settled = !status.missing && !status.needsPlacement && (status.type !== 9 || status.required === 0 || status.clusters);
    return (
        <fieldset>
            <legend>{t('mapNativeSetupUi.requiredDevicesAndItems')}</legend>
            <p>
                {status.type === 9
                    ? t('mapNativeSetupUi.generatorObjectiveCounts', {generators: status.required, cells: status.supply, groups: status.groups})
                    : t('mapNativeSetupUi.requiredSuppliesGroups', {required: status.required, supply: status.supply, groups: status.groups})}
            </p>
            {status.type === 9 ? <p>{t('mapNativeSetupUi.clusterSpawnRequests', {clusters: status.clusters})}</p> : null}
            {settled ? null : (
                <>
                    {clusterPicker ? (
                        <MapField control="map-native-objectives.clusterZone" value={deviceZone} choices={zoneChoices} onCommit={setDeviceZone} />
                    ) : null}
                    {supplyPicker ? (
                        <MapField control="map-native-objectives.randomItemSpawnZone" value={supplyZone} choices={zoneChoices} onCommit={setSupplyZone} />
                    ) : null}
                    {status.missing ? <p>{t('mapNativeSetupUi.deficitOnlyNote', {missing: status.missing})}</p> : null}
                    <MapField control="map-native-objectives.completeThisObjectiveSSupplyUncheckWhenOtherSour" value={include} onCommit={setInclude} />
                    <Button
                        disabled={(clusterPicker && !deviceZone) || (include && supplyPicker && !supplyZone)}
                        onClick={() =>
                            run(() =>
                                mutate(draft =>
                                    completeObjectiveSetup(draft, data, target, {
                                        deviceZone: clusterPicker && deviceZone ? Number(deviceZone) : undefined,
                                        supplyZones: supplyPicker && supplyZone ? [Number(supplyZone)] : [],
                                        includeSupply: include
                                    })
                                )
                            )
                        }
                    >
                        {t('mapNativeSetupUi.completeSelectedDeviceAndItemSetup')}
                    </Button>
                </>
            )}
        </fieldset>
    );
}

// 外壳渲染这些导出：同一份 props，换目标时由上面的包装重建实例。
export const ObjectivePlacementEditor = keyedByObjective(ObjectivePlacementForm, objectiveIdentity);
export const ObjectiveSetup = keyedByObjective(ObjectiveSetupForm, props => `setup:${props.target.layer}:${props.target.chainId ?? ''}`);
