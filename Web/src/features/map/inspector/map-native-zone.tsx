import {mapControlsVisible, mapGroupProps} from '../../../forge/map/map-fields.ts';

import {MapField} from './map-fields.tsx';
import {useContext, useDeferredValue, useMemo, useRef, useState} from 'react';
import {Box, CircleAlert, CircleCheck, DoorOpen, Flag, GitBranch, Lightbulb, Orbit, Plus, Skull, Trash2, Volume2, Zap, type LucideIcon} from 'lucide-react';
import {t} from '../../../shared/i18n/i18n.ts';
import {IconTile} from '../../../shared/visual/pieces.tsx';
import type {Tone} from '../../../shared/visual/tone.ts';
import {
    effectActionGroups,
    terminalActions,
    addTerminalCommand,
    addZoneControl,
    commandTaken,
    terminalCommandDescription,
    terminalCommandProblem,
    type ControlEventOptions
} from '../../../forge/map/map-native-commands.ts';
import {useMapEffectHost, type EffectEdit} from './map-effect-host.tsx';
import {editNativeBlock} from '../../../forge/map/map-native-document.ts';
import {nativeNumber, nativeObjects} from '../../../forge/map/map-native-values.ts';
import {createTerminalPlacement} from '../../../forge/map/map-native-terminal.ts';
import {partitionTerminalCommands, terminalCommandLimit} from '../../../forge/map/map-terminal-layout.ts';
import {doorTriggers} from '../../../forge/map/map-native-audio.ts';
import {Button, IconButton} from '../../../shared/ui/button.tsx';
import {MapDraftContext, TextField, type Choice} from './map-fields.tsx';
import {commandChoices, terminalChoicesWithCreate} from './map-terminal-choices.ts';
import {MapEffectFields, MapEffectSummary, TriggerSourceField, nativeEffect} from './map-effect-fields.tsx';
import {WaveDraftContext, useWaveDraft} from '../level/map-wave-list.tsx';
import {assignEventWaveLists} from '../../../forge/map/map-waves.ts';
import {MapFieldHeading} from '../map-info.tsx';
import type {NativeDataBlock, NativeEditingDocument, NativeGameData} from '../../../forge/map/map-native-types.ts';
import type {MapProject} from '../../../forge/map/map-types.ts';
import type {NativeMutate} from './map-native-editor-model.ts';
import {errorMessage} from '../../../forge/json.ts';

export type RunTask = (task: () => unknown) => void;
type AddEvent = (game: NativeEditingDocument, options: ControlEventOptions, trigger: string) => void;
export interface NativeEditorScope {
    zoneIndex: number;
    terminalIndex?: number;
    triggers?: readonly string[];
    triggerRows?: readonly (readonly [string, string])[];
    sceneScanId?: string;
    allowAdd?: boolean;
    help?: string;
    add?: AddEvent;
    appendTo?: string;
    initialEffect?: Partial<ControlEventOptions>;
    sourceChoices?: readonly string[];
    /** 只能选这几种效果，新效果默认第一种。 */
    actions?: readonly string[];
}
interface TerminalCommandEditorState {
    open?: boolean;
}
export interface TerminalCommandEditorProps {
    project: MapProject;
    game: NativeEditingDocument;
    data: NativeGameData;
    layoutId: number;
    layout: NativeDataBlock;
    mutate: NativeMutate;
    run: RunTask;
    state: TerminalCommandEditorState;
    scope?: NativeEditorScope;
    onCancel?: () => void;
    /** 经宿主保存成功之后（关掉弹窗之类）。 */
    onSaved?: () => void;
}
interface EffectForm {
    zoneIndex: number;
    terminalIndex: number;
    trigger: string;
    command: string;
    description: string;
    appendTo: string;
    rule: number;
    source: string;
    effects: ControlEventOptions[];
}

/** Native CustomTerminalCommand permits an empty CommandEvents list (R8E1 GEN_REDIRECT_CONFIRM).
 *  Create that command in the same native edit transaction; its terminal behavior supplies the effects. */
function addTerminalBehaviorCommand(
    game: NativeEditingDocument,
    data: NativeGameData,
    layoutId: number,
    value: Pick<EffectForm, 'zoneIndex' | 'terminalIndex' | 'command' | 'rule' | 'description'>
): void {
    const command = value.command.trim(),
        problem = terminalCommandProblem(command);
    if (problem) throw Error(problem);
    if (![0, 1, 2].includes(value.rule)) throw Error(t('authoringMessages.mapNativeCommands.choose_a_valid_command_usage_753910'));
    editNativeBlock(game, data, 'LevelLayout', layoutId, layout => {
        const zone = nativeObjects(layout.Zones).find(row => nativeNumber(row.LocalIndex) === value.zoneIndex);
        if (!zone) throw Error(t('authoringMessages.mapNativeCommands.the_terminal_zone_does_not_1dfac0'));
        const terminals = nativeObjects(zone.TerminalPlacements);
        if (!Number.isInteger(value.terminalIndex) || value.terminalIndex < 0 || value.terminalIndex > terminals.length)
            throw Error(t('authoringMessages.mapNativeCommands.choose_a_terminal_in_this_6be1dd'));
        if (commandTaken(terminals[value.terminalIndex], command)) throw Error(t('mapShell.terminalCommand.taken', {command}));
        const terminal = terminals[value.terminalIndex] ?? createTerminalPlacement(data),
            commands = nativeObjects(terminal.UniqueCommands);
        if (commands.length >= terminalCommandLimit) throw Error(t('authoringMessages.mapNativeCommands.this_terminal_is_full_five_019ddc'));
        terminal.UniqueCommands = [
            ...commands,
            {
                Command: command,
                CommandDesc: value.description.trim() || t('mapNativeCommandUi.behaviorOnlyCommandDescription'),
                PostCommandOutputs: [],
                CommandEvents: [],
                SpecialCommandRule: value.rule
            }
        ];
        if (value.terminalIndex === terminals.length) terminals.push(terminal);
        zone.TerminalPlacements = terminals;
        zone.ForbidTerminalsInZone = false;
    });
}

/** 效果按用途分组的含义色与图标：列表里一眼认出是刷怪、开门、灯光还是声音。 */
const effectGroupLooks: Record<string, {icon: LucideIcon; tone: Tone}> = {
    'mapNativeCommands.groupEnemies': {icon: Skull, tone: 'enemy'},
    'mapNativeCommands.groupDoors': {icon: DoorOpen, tone: 'mechanism'},
    'mapNativeCommands.groupEnvironment': {icon: Lightbulb, tone: 'info'},
    'mapNativeCommands.groupSceneObjects': {icon: Box, tone: 'room'},
    'mapNativeCommands.groupDimensions': {icon: Orbit, tone: 'behavior'},
    'mapNativeCommands.groupSoundText': {icon: Volume2, tone: 'audio'},
    'mapNativeCommands.groupObjective': {icon: Flag, tone: 'guide'},
    'mapNativeCommands.groupFlow': {icon: GitBranch, tone: 'neutral'}
};
const effectLook = (action: string) =>
    effectGroupLooks[effectActionGroups.find(([, actions]) => actions.includes(action))?.[0] ?? ''] ?? {icon: Zap, tone: 'neutral' as Tone};

/** One trigger, a list of independent effects, one atomic write to the native event arrays.
 *  在「当…时做…」的宿主里（`MapEffectHostContext`）保存经宿主走：选了「我的敌人」作品的效果在同一笔改动里先装好作品；
 *  保存前就用同一套写入在工程副本上试一遍，写不进去的原因（缺引用、原生数据不合法）直接列在保存按钮上方。 */
export function TerminalCommandEditor({project, game, data, layoutId, layout, mutate, run, scope, onCancel, onSaved}: TerminalCommandEditorProps) {
    const zones = nativeObjects(layout.Zones),
        drafts = useContext(MapDraftContext),
        host = useMapEffectHost(),
        [failure, setFailure] = useState('');
    const waveDraft = useWaveDraft(project, game, data);
    const [form, setForm] = useState<EffectForm>(() => ({
        zoneIndex: scope?.zoneIndex ?? nativeNumber(zones[0]?.LocalIndex) ?? 0,
        terminalIndex: scope?.terminalIndex ?? 0,
        trigger: scope?.triggers?.[0] ?? 'terminal',
        command: '',
        description: '',
        appendTo: scope?.appendTo ?? '',
        rule: 0,
        source: scope?.sourceChoices?.length === 1 ? scope.sourceChoices[0] : '',
        effects: [
            {
                effectId: crypto.randomUUID(),
                zoneIndex: scope?.zoneIndex ?? 0,
                action: scope?.sceneScanId ? 'scan' : (scope?.actions?.[0] ?? 'lights-on'),
                sceneScanId: scope?.sceneScanId,
                delay: 0,
                ...scope?.initialEffect
            }
        ]
    }));
    const current = useRef(form);
    current.current = form;
    const [selectedId, setSelectedId] = useState(form.effects[0]?.effectId);
    const selected = form.effects.find(effect => effect.effectId === selectedId) ?? form.effects[0];
    const update = (patch: Partial<EffectForm>) => {
        current.current = {...current.current, ...patch};
        setForm(current.current);
    };
    const chooseEffect = (id: string | undefined) => {
        if (!drafts || drafts.commitAll().ok) setSelectedId(id);
    };
    const addEffect = () => {
        if (drafts && !drafts.commitAll().ok) return;
        const effect = {
            effectId: crypto.randomUUID(),
            zoneIndex: current.current.zoneIndex,
            action: scope?.sceneScanId ? 'scan' : (scope?.actions?.[0] ?? 'lights-off'),
            sceneScanId: scope?.sceneScanId,
            delay: 0
        };
        update({effects: [...current.current.effects, effect]});
        setSelectedId(effect.effectId);
    };
    const triggerRows = scope?.triggerRows ?? [
        ['terminal', t('mapNativeCommandUi.executeTerminalCommand')],
        ...doorTriggers.map(([key, label]) => [key, t(label)])
    ];
    const triggers: Choice[] = triggerRows
        .filter(([key]) => !scope?.triggers || scope.triggers.includes(key))
        .map(([value, label]) => ({value, label, disabled: !scope?.add && doorTriggers.some(([key]) => key === value) && form.zoneIndex === 0}));
    const overloaded = zones.some(zone =>
        nativeObjects(zone.TerminalPlacements).some(terminal => nativeObjects(terminal.UniqueCommands).length > terminalCommandLimit)
    );
    const existingCommand = nativeObjects(
        nativeObjects(zones.find(zone => zone.LocalIndex === form.zoneIndex)?.TerminalPlacements)[form.terminalIndex]?.UniqueCommands
    ).find(command => command.Command === form.appendTo);
    const behaviorOnly = !scope?.add && form.trigger === 'terminal' && !form.appendTo;
    const layer =
        game.level.SecondaryLayerEnabled && game.level.SecondaryLayout === layoutId
            ? 1
            : game.level.ThirdLayerEnabled && game.level.ThirdLayout === layoutId
              ? 2
              : 0;
    /** 这一组效果写进原生事件表：宿主保存、保存前的检查与没有宿主时的旧入口都用这一份。 */
    const editFor =
        (value: EffectForm): EffectEdit =>
        (draft, project, effects) => {
            waveDraft.apply(draft, project, waveDraft.prepare(value.effects), effects);
            const command = value.command.trim();
            effects.forEach((effect, index) => {
                const options = {...nativeEffect(effect, project, draft), project, zoneIndex: value.zoneIndex, layer};
                if (scope?.add) scope.add(draft, options, value.trigger);
                else if (value.trigger === 'terminal')
                    addTerminalCommand(draft, data, layoutId, {
                        ...options,
                        terminalIndex: value.terminalIndex,
                        command,
                        commandRule: value.rule,
                        description: value.description,
                        appendTo: value.appendTo || (index ? command : '')
                    });
                else addZoneControl(draft, data, layoutId, {...options, trigger: value.trigger, source: value.source});
            });
            assignEventWaveLists(
                project,
                draft,
                data,
                effects.filter(effect => effect.action === 'reinforcements').flatMap(effect => (effect.effectId ? [effect.effectId] : []))
            );
        };
    const deferred = useDeferredValue(form);
    const problem = useMemo(
        () => (host && deferred.effects.length ? host.check(waveDraft.prepare(deferred.effects), editFor(deferred)) : null),
        [host, deferred, project, game, waveDraft.project]
    );
    const commit = () =>
        run(() => {
            if (drafts && !drafts.commitAll().ok) return;
            const value = current.current;
            setFailure('');
            if (!value.effects.length) {
                if (behaviorOnly && mutate(draft => addTerminalBehaviorCommand(draft, data, layoutId, value))) update({appendTo: value.command.trim()});
                return;
            }
            const done = (ok: boolean) => {
                if (ok) {
                    update({effects: []});
                    onSaved?.();
                }
            };
            if (host) {
                void host.commit(waveDraft.prepare(value.effects), editFor(value)).then(done, error => setFailure(errorMessage(error)));
                return;
            }
            done(mutate((draft, project) => editFor(value)(draft, project, waveDraft.prepare(value.effects))));
        });
    return (
        <div className="map-effect-composer">
            <div className="map-effect-context">
                {!scope && overloaded ? (
                    <>
                        <p role="alert">{t('mapNativeCommandUi.terminalCommandLimitExceededExportIsBlockedSplit')}</p>
                        <Button
                            variant="secondary"
                            onClick={() => run(() => mutate(draft => editNativeBlock(draft, data, 'LevelLayout', layoutId, partitionTerminalCommands)))}
                        >
                            {t('mapNativeCommandUi.splitOverloadedTerminalsFiveCommandsEach')}
                        </Button>
                    </>
                ) : null}
                {!scope ? (
                    <MapField
                        control="map-native-zone.zone"
                        value={String(form.zoneIndex)}
                        popupClassName="map-spawn-select"
                        choices={zones.map(zone => [String(zone.LocalIndex), String(zone.name ?? t('map.zone') + ' ' + zone.LocalIndex)])}
                        onCommit={zoneIndex => update({zoneIndex: Number(zoneIndex), terminalIndex: 0, appendTo: ''})}
                    />
                ) : null}
                {mapControlsVisible('map-native-zone.visible.2', {triggers}) ? (
                    <MapField
                        control="map-native-zone.effectTrigger"
                        value={form.trigger}
                        choices={triggers}
                        popupClassName="map-spawn-select"
                        onCommit={trigger => update({trigger})}
                    />
                ) : null}
                {form?.trigger === 'EventsOnTrigger' && scope?.sourceChoices && scope?.sourceChoices?.length > 1 ? (
                    <MapField
                        control="map-native-zone.triggerSource"
                        value={form.source}
                        choices={[['', t('mapNativeCommands.triggerSourceRequired')], ...scope.sourceChoices.map(source => [source, source] as const)]}
                        onCommit={source => update({source})}
                    />
                ) : form.trigger === 'EventsOnTrigger' ? (
                    <TriggerSourceField game={game} data={data} value={form.source} onChange={source => update({source})} />
                ) : null}
                {mapControlsVisible('map-native-zone.visible.4', {form}) ? (
                    <div className="map-effect-command">
                        {mapControlsVisible('map-native-zone.visible.5', {scope}) ? (
                            <MapField
                                control="map-native-zone.terminal"
                                value={String(form.terminalIndex)}
                                popupClassName="map-spawn-select"
                                choices={terminalChoicesWithCreate(layout, form.zoneIndex)}
                                onCommit={terminalIndex => update({terminalIndex: Number(terminalIndex), appendTo: ''})}
                            />
                        ) : null}
                        {!scope?.appendTo && commandChoices(layout, form.zoneIndex, form.terminalIndex).length > 1 ? (
                            <MapField
                                control="map-native-zone.command"
                                value={form.appendTo}
                                popupClassName="map-spawn-select"
                                choices={commandChoices(layout, form.zoneIndex, form.terminalIndex)}
                                onCommit={appendTo => update({appendTo})}
                            />
                        ) : null}
                        {!form?.appendTo ? (
                            <>
                                <MapField
                                    control="map-native-zone.inGameCommand"
                                    value={form.command}
                                    placeholder="START_DEFENCE"
                                    validate={text =>
                                        terminalCommandProblem(text) ??
                                        (commandTaken(
                                            nativeObjects(zones.find(zone => zone.LocalIndex === form.zoneIndex)?.TerminalPlacements)[form.terminalIndex],
                                            text
                                        )
                                            ? t('mapShell.terminalCommand.taken', {command: text.trim()})
                                            : null)
                                    }
                                    onCommit={command => update({command: command.trim()})}
                                />
                                <MapField
                                    control="map-native-zone.commandUsage"
                                    value={String(form.rule)}
                                    popupClassName="map-spawn-select"
                                    onCommit={rule => update({rule: Number(rule)})}
                                />
                                {!scope?.add && form.trigger === 'terminal' ? (
                                    <TextField
                                        label={t('mapShell.terminalCommand.description')}
                                        help={t('mapShell.terminalCommand.descriptionHelp')}
                                        value={form.description}
                                        maxLength={null}
                                        placeholder={
                                            form.effects[0]
                                                ? terminalCommandDescription(game, data, {...form.effects[0], project})
                                                : t('mapNativeCommandUi.behaviorOnlyCommandDescription')
                                        }
                                        onCommit={description => update({description})}
                                    />
                                ) : null}
                            </>
                        ) : (
                            <>
                                <div className="map-effect-existing-command">
                                    <strong>{form.appendTo}</strong>
                                    <span>{t('mapShell.appendEffects')}</span>
                                </div>
                                <div className="map-effect-existing-command">
                                    <span>{t('mapNativeCommandUi.commandUsage')}</span>
                                    <output>
                                        {t(
                                            existingCommand?.SpecialCommandRule === 1
                                                ? 'mapShell.commandOnce'
                                                : existingCommand?.SpecialCommandRule === 2
                                                  ? 'mapShell.commandOnceRemove'
                                                  : 'mapShell.commandRepeatable'
                                        )}
                                    </output>
                                </div>
                            </>
                        )}
                    </div>
                ) : null}
            </div>
            <div className="map-effect-workspace">
                <section className="map-effect-browser" aria-label={t('mapShell.commandEffects')}>
                    <header>
                        <MapFieldHeading {...mapGroupProps('mapShell.commandEffects')} />
                        <span className="map-spawn-count">{form.effects.length}</span>
                    </header>
                    <div className="map-effect-list">
                        {form.effects.map(effect => (
                            <div
                                className="map-effect-option"
                                key={effect.effectId}
                                data-effect-row={effect.effectId}
                                data-selected={selected?.effectId === effect.effectId || undefined}
                            >
                                <button type="button" aria-pressed={selected?.effectId === effect.effectId} onClick={() => chooseEffect(effect.effectId)}>
                                    <IconTile size="sm" {...effectLook(effect.action)} />
                                    <span>
                                        <strong>{t(terminalActions.find(row => row[0] === effect.action)?.[1] ?? 'mapShell.event')}</strong>
                                        <MapEffectSummary value={{...effect, project: waveDraft.project}} game={waveDraft.game} data={data} />
                                    </span>
                                </button>
                                <IconButton
                                    variant="destructive-ghost"
                                    label={t('mapShell.removeEffect')}
                                    icon={<Trash2 />}
                                    size="icon-xs"
                                    onClick={() => update({effects: current.current.effects.filter(row => row.effectId !== effect.effectId)})}
                                />
                            </div>
                        ))}
                    </div>
                    <Button size="sm" variant="secondary" onClick={addEffect}>
                        <Plus />
                        {t('mapShell.addEffect')}
                    </Button>
                </section>
                <section className="map-effect-detail" aria-label={t('mapShell.effectDetails')} data-effect-id={selected?.effectId}>
                    <WaveDraftContext.Provider value={waveDraft}>
                        {selected ? (
                            <MapEffectFields
                                key={selected.effectId}
                                project={waveDraft.project}
                                game={waveDraft.game}
                                data={data}
                                layoutId={layoutId}
                                value={selected}
                                lockedAction={!!scope?.sceneScanId}
                                actions={scope?.actions}
                                onChange={value => update({effects: current.current.effects.map(row => (row.effectId === selected.effectId ? value : row))})}
                            />
                        ) : (
                            <p className="map-panel-empty">{t(behaviorOnly ? 'mapNativeCommandUi.behaviorOnlyCommandHelp' : 'mapShell.noEffects')}</p>
                        )}
                    </WaveDraftContext.Provider>
                </section>
            </div>
            {host && form.effects.length ? (
                <p
                    className="m-0 flex items-start gap-2 rounded-control border border-line bg-raised px-3 py-2 text-ui-sm text-fg-2 [&_svg]:mt-0.5 [&_svg]:size-4 [&_svg]:shrink-0"
                    role={problem || failure ? 'alert' : 'status'}
                    data-effect-check={problem || failure ? 'blocked' : 'ok'}
                >
                    {problem || failure ? (
                        <>
                            <CircleAlert aria-hidden="true" className="text-danger-ink" />
                            <span>{failure || problem}</span>
                        </>
                    ) : (
                        <>
                            <CircleCheck aria-hidden="true" className="text-ok-ink" />
                            <span>{t('mapInspector.whenDo.checkOk')}</span>
                        </>
                    )}
                </p>
            ) : failure ? (
                <p
                    role="alert"
                    className="m-0 flex items-start gap-2 rounded-control border border-line bg-raised px-3 py-2 text-ui-sm text-fg-2 [&_svg]:mt-0.5 [&_svg]:size-4 [&_svg]:shrink-0"
                >
                    <CircleAlert aria-hidden="true" className="text-danger-ink" />
                    <span>{failure}</span>
                </p>
            ) : null}
            <div className="map-effect-save">
                {onCancel ? (
                    <Button variant="secondary" onClick={onCancel}>
                        {t('map.cancel')}
                    </Button>
                ) : null}
                <Button disabled={scope?.allowAdd === false || (!form.effects.length && !behaviorOnly)} onClick={commit}>
                    {t('mapShell.saveEffects')}
                </Button>
            </div>
        </div>
    );
}
