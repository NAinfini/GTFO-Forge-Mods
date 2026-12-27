import {mapControlText, mapControlChoices, mapControlsVisible, mapGroupProps} from '../../../forge/map/map-fields.ts';
import {MapField} from './map-fields.tsx';
import {MapNativeTextField} from './map-native-text-field.tsx';
import {Plus, Trash2} from 'lucide-react';
import {getLanguage, t} from '../../../shared/i18n/i18n.ts';
import {IconButton} from '../../../shared/ui/button.tsx';
import {PanelWarning} from '../../../shared/ui/panel-section.tsx';
import {PropertyGroup} from '../../../shared/ui/property-row.tsx';
import {blockFor} from '../../../forge/map/map-native-lookup.ts';
import {nativeNumber, nativeObject, nativeObjects, nativeString} from '../../../forge/map/map-native-values.ts';
import {type NativeEditingDocument, type NativeGameData} from '../../../forge/map/map-native-types.ts';
import {zoneTitle} from '../../../forge/map/map-zone-alias.ts';
import {listObjectiveContexts} from '../../../forge/map/map-native-objective-context.ts';
import {
    commandOutputRows,
    editCommandOutput,
    addCommandOutput,
    removeCommandOutput,
    passwordCandidateRows,
    editPasswordCandidate,
    SEED_BUILD,
    SEED_SESSION,
    SEED_STATIC,
    addPasswordCandidate,
    removePasswordCandidate,
    setPasswordPartCount,
    setTerminalPasswordMode,
    editTerminalStart,
    setFixedTerminalPassword,
    terminalPasswordValid,
    terminalPasswordMode,
    type TerminalPasswordMode
} from '../../../forge/map/map-terminal-password.ts';
import type {MapProject, NativeBlock} from '../../../forge/map/map-types.ts';
import type {JsonValue} from '../../../forge/contracts.ts';
import {singleTextResource, textLanguageOf} from '../../../forge/text-resource.ts';
import {newTerminalLog} from '../../../forge/map/map-terminal-logs.ts';
import type {MapState} from '../state/map-state.ts';
import {MapFieldHeading, MapPanelSection} from '../map-info.tsx';
import {MapAudioField} from './map-effect-fields.tsx';
import {nativeEnumLabel} from '../../../forge/map/native-schema.ts';
import {Button} from '../../../shared/ui/button.tsx';
import {Empty} from '../../../shared/ui/empty.tsx';
import {reactorBrief} from './map-objective-events.tsx';
const ts = (key: string, params?: Record<string, unknown>) => t('mapShell.terminal.' + key, params as never);

/** 同一份布局（同一层、同一维度）里的区域：区域序号、工程里的区域 id 与那里的终端数。密码段只能落在同一份布局里。 */
export interface LayoutZoneRow {
    zoneId: string;
    index: number;
    terminals: number;
    forbidden: boolean;
}
export function layoutZones(
    view: NativeEditingDocument,
    data: NativeGameData,
    zoneId: string
): {layoutId: number; zones: LayoutZoneRow[]; blocks: NativeBlock[]} | null {
    const binding = view.bindings.zones[zoneId];
    if (!binding) return null;
    const layoutId = view.bindings.layouts[binding.layoutId].id,
        layout = blockFor(view, data, 'LevelLayout', layoutId),
        blocks = nativeObjects(layout?.Zones);
    const zones = Object.entries(view.bindings.zones)
        .filter(([, row]) => row.layoutId === binding.layoutId)
        .map(([id, row]) => {
            const block = blocks.find(zone => zone.authorId === id);
            return {zoneId: id, index: row.index, terminals: nativeObjects(block?.TerminalPlacements).length, forbidden: block?.ForbidTerminalsInZone === true};
        })
        .sort((a, b) => a.index - b.index);
    return {layoutId, zones, blocks};
}

export interface TerminalSettingsProps {
    store: MapState;
    view: NativeEditingDocument;
    data: NativeGameData;
    zoneId: string;
    terminalIndex: number;
    terminal: NativeBlock;
    edit: (run: (row: NativeBlock) => void) => boolean;
}

/** 终端「密码」页：不上锁 / 固定 / 自动生成，生成时每段写在哪台终端上。 */
/** 「哪台终端」的选项换成要写进候选的内容：指定第几台，或不指定、按哪种种子在区域里挑。 */
const holderPatch = (value: string) =>
    value === 'any'
        ? {terminalIndex: null, seedType: SEED_BUILD}
        : value === 'session'
          ? {terminalIndex: null, seedType: SEED_SESSION}
          : value === 'static'
            ? {terminalIndex: null, seedType: SEED_STATIC}
            : {terminalIndex: Number(value)};
export function TerminalPassword({store, view, data, zoneId, terminalIndex, terminal, edit}: TerminalSettingsProps) {
    const project = store.doc.project!,
        state = nativeObject(terminal.StartingStateData),
        mode = terminalPasswordMode(terminal);
    const layout = layoutZones(view, data, zoneId);
    if (!state || !layout) return null;
    const selfIndex = layout.zones.find(row => row.zoneId === zoneId)?.index;
    const parts = passwordCandidateRows(terminal);
    const holderZones = layout.zones.filter(row => row.terminals > 0 && !row.forbidden);
    const zoneChoices = holderZones.map(row => [String(row.index), zoneTitle(project, row.zoneId)] as const);
    const terminalChoices = (zoneIndex: number) => {
        const zone = layout.zones.find(row => row.index === zoneIndex);
        return [
            ['any', ts('anyTerminal')] as const,
            ['session', ts('sessionTerminal')] as const,
            ['static', ts('staticTerminal')] as const,
            ...Array.from({length: zone?.terminals ?? 0}, (_, index) => [String(index), ts('terminalNumber', {n: index + 1})] as const).filter(
                ([value]) => !(zoneIndex === selfIndex && value === String(terminalIndex))
            )
        ];
    };
    const addCandidate = (part: number) => {
        const first = holderZones.find(row => row.index !== selfIndex || row.terminals > 1) ?? holderZones[0];
        if (!first) return;
        edit(row => addPasswordCandidate(row, part, {zoneIndex: first.index, terminalIndex: null}));
    };
    // 这一页本身就叫「密码」：不再套一个同名小节，说明放在「要不要密码」那一行的 ⓘ 里。
    return (
        <div className="grid min-w-0 gap-0.5" data-terminal-section="password">
            <MapField
                control="map-terminal-inspector.terminal.passwordMode"
                help={ts('passwordHelp')}
                value={mode}
                onCommit={value => edit(row => setTerminalPasswordMode(row, value as TerminalPasswordMode))}
            />
            {mapControlsVisible('map-terminal-inspector.visible.1', {mode}) ? (
                <>
                    <MapField
                        control="map-terminal-inspector.terminal.password"
                        help={ts('passwordFixedHelp')}
                        value={nativeString(state.Password) ?? ''}
                        validate={value => (terminalPasswordValid(value) ? null : ts('passwordInvalid'))}
                        onCommit={value => edit(row => setFixedTerminalPassword(row, value))}
                    />
                </>
            ) : null}
            {mapControlsVisible('map-terminal-inspector.visible.2', {mode}) ? (
                <>
                    <MapField
                        control="map-terminal-inspector.terminal.partCount"
                        value={parts.length || 1}
                        onCommit={value => edit(row => setPasswordPartCount(row, value))}
                    />
                    {!holderZones.length ? <PanelWarning>{ts('noHolderZones')}</PanelWarning> : null}
                    {parts.map((candidates, part) => (
                        <PropertyGroup
                            key={part}
                            data-password-part={part}
                            title={ts('partTitle', {n: part + 1})}
                            help={ts('partHelp')}
                            actions={
                                <IconButton
                                    size="icon-xs"
                                    className="text-accent-ink"
                                    label={holderZones.length ? ts('addCandidate') : ts('noHolderZones')}
                                    icon={<Plus />}
                                    disabled={!holderZones.length}
                                    onClick={() => addCandidate(part)}
                                />
                            }
                        >
                            {candidates.map((candidate, index) => (
                                <PropertyGroup
                                    key={candidate.authorId ?? candidate.nativeIndex}
                                    data-password-candidate={index}
                                    title={ts('candidateTitle', {n: index + 1})}
                                    meta={zoneChoices.find(([value]) => value === String(candidate.zoneIndex))?.[1]}
                                    actions={
                                        <IconButton
                                            variant="destructive-ghost"
                                            size="icon-xs"
                                            label={ts('removeCandidate')}
                                            icon={<Trash2 />}
                                            onClick={() => edit(row => removePasswordCandidate(row, part, candidate))}
                                        />
                                    }
                                >
                                    <MapField
                                        control="map-terminal-inspector.terminal.holderZone"
                                        value={String(candidate.zoneIndex)}
                                        choices={zoneChoices}
                                        onCommit={value =>
                                            edit(row => editPasswordCandidate(row, part, candidate, {zoneIndex: Number(value), terminalIndex: null}))
                                        }
                                    />
                                    <MapField
                                        control="map-terminal-inspector.terminal.holderTerminal"
                                        value={
                                            candidate.terminalIndex === null
                                                ? candidate.seedType === SEED_SESSION
                                                    ? 'session'
                                                    : candidate.seedType === SEED_STATIC
                                                      ? 'static'
                                                      : 'any'
                                                : String(candidate.terminalIndex)
                                        }
                                        choices={terminalChoices(candidate.zoneIndex)}
                                        onCommit={value => edit(row => editPasswordCandidate(row, part, candidate, holderPatch(value)))}
                                    />
                                    {candidate.seedType === SEED_STATIC ? (
                                        <MapField
                                            control="map-terminal-inspector.terminal.holderSeed"
                                            value={candidate.staticSeed ?? 0}
                                            onCommit={value => edit(row => editPasswordCandidate(row, part, candidate, {staticSeed: value}))}
                                        />
                                    ) : null}
                                </PropertyGroup>
                            ))}
                            {!candidates.length ? <PanelWarning>{ts('partEmpty')}</PanelWarning> : null}
                        </PropertyGroup>
                    ))}
                    <MapField
                        control="map-terminal-inspector.terminal.showLength"
                        value={state.ShowPasswordLength === true}
                        onCommit={value => edit(row => editTerminalStart(row, {ShowPasswordLength: value}))}
                    />
                    <MapField
                        control="map-terminal-inspector.terminal.showPartPositions"
                        value={state.ShowPasswordPartPositions === true}
                        onCommit={value => edit(row => editTerminalStart(row, {ShowPasswordPartPositions: value}))}
                    />
                </>
            ) : null}
            {mapControlsVisible('map-terminal-inspector.visible.3', {mode}) ? (
                <MapNativeTextField
                    control="map-terminal-inspector.terminal.hint"
                    view={view}
                    data={data}
                    project={project}
                    value={state.PasswordHintText}
                    onCommit={value => edit(row => editTerminalStart(row, {PasswordHintText: value}))}
                />
            ) : null}
        </div>
    );
}

/** 原版终端的开机状态只用到两种：待机（0）和开机就循环播放录音日志（10，原版 25 台都带一份有录音的日志）。
 *  别的原版值（例如随密码锁一起出现的 12）原样保留并按原名显示，选别的就换掉。 */

export function TerminalStart({store, view, data, terminal, edit}: TerminalSettingsProps) {
    const state = nativeObject(terminal.StartingStateData);
    if (!state) return null;
    const current = nativeNumber(state.StartingState) ?? 0,
        known = mapControlChoices('map-terminal-inspector.terminal.startState').some(row => Number(row.value) === current);
    const audioLog = nativeObjects(terminal.LocalLogFiles).some(log => (nativeNumber(log.AttachedAudioFile) ?? 0) > 0);
    return (
        <MapPanelSection variant="card" title={ts('startTitle')} help={ts('startHelp')} data-terminal-section="start" data-terminal-state={current}>
            <MapField
                control="map-terminal-inspector.terminal.startState"
                value={String(current)}
                choices={[
                    ...mapControlChoices('map-terminal-inspector.terminal.startState'),
                    ...(known ? [] : [[String(current), ts('stateOther', {name: String(nativeEnumLabel('TERM_State', current) ?? current)})] as const])
                ]}
                onCommit={value => edit(row => editTerminalStart(row, {StartingState: Number(value)}))}
            />
            {current === 10 && !audioLog ? <PanelWarning>{ts('stateAudioLoopNoLog')}</PanelWarning> : null}
            <MapField
                control="map-terminal-inspector.terminal.customInfo"
                value={state.UseCustomInfoText === true}
                onCommit={value => edit(row => editTerminalStart(row, {UseCustomInfoText: value}))}
            />
            {mapControlsVisible('map-terminal-inspector.visible.4', {state}) ? (
                <MapNativeTextField
                    control="map-terminal-inspector.terminal.customInfoText"
                    view={view}
                    data={data}
                    project={store.doc.project!}
                    value={state.CustomInfoText}
                    onCommit={value => edit(row => editTerminalStart(row, {CustomInfoText: value}))}
                />
            ) : null}
            <MapField
                control="map-terminal-inspector.terminal.keepLogCount"
                value={state.KeepShowingLocalLogCount === true}
                onCommit={value => edit(row => editTerminalStart(row, {KeepShowingLocalLogCount: value}))}
            />
            <MapAudioField
                label={mapControlText('map-terminal-inspector.mapShell.terminal.soundEnter')}
                purpose="sound"
                value={nativeNumber(state.AudioEventEnter) ?? 0}
                onChange={id => edit(row => editTerminalStart(row, {AudioEventEnter: id}))}
            />
            <MapAudioField
                label={mapControlText('map-terminal-inspector.mapShell.terminal.soundExit')}
                purpose="sound"
                value={nativeNumber(state.AudioEventExit) ?? 0}
                onChange={id => edit(row => editTerminalStart(row, {AudioEventExit: id}))}
            />
        </MapPanelSection>
    );
}

/** 一条指令执行后终端逐行打出来的字：行的样子（普通、失败、转圈、进度、警告）、文字与停留秒数。 */
function CommandOutputs({
    project,
    view,
    data,
    command,
    update
}: {
    project: MapProject;
    view: NativeEditingDocument;
    data: NativeGameData;
    command: NativeBlock;
    update: (run: (row: NativeBlock) => void) => boolean;
}) {
    const lines = commandOutputRows(command);
    return (
        <MapPanelSection
            title={ts('outputsTitle')}
            help={ts('outputsHelp')}
            count={lines.length}
            data-command-outputs=""
            actions={
                <IconButton
                    size="icon-sm"
                    className="text-accent-ink"
                    label={ts('addLine')}
                    icon={<Plus />}
                    onClick={() =>
                        update(row => addCommandOutput(row, {lineType: 0, output: singleTextResource('', textLanguageOf(getLanguage())), seconds: 0}))
                    }
                />
            }
        >
            {lines.map((line, index) => (
                <PropertyGroup
                    key={line.authorId ?? line.nativeIndex}
                    data-command-output={index}
                    title={ts('lineTitle', {n: index + 1})}
                    meta={mapControlChoices('map-terminal-inspector.terminal.lineType').find(row => row.value === String(line.lineType))?.label}
                    actions={
                        <IconButton
                            variant="destructive-ghost"
                            size="icon-xs"
                            label={ts('removeLine', {n: index + 1})}
                            icon={<Trash2 />}
                            onClick={() => update(row => removeCommandOutput(row, line))}
                        />
                    }
                >
                    <MapField
                        control="map-terminal-inspector.terminal.lineType"
                        value={String(line.lineType)}
                        onCommit={value => update(row => editCommandOutput(row, line, {lineType: Number(value)}))}
                    />
                    <MapField
                        control="map-terminal-inspector.terminal.lineSeconds"
                        value={line.seconds}
                        onCommit={value => update(row => editCommandOutput(row, line, {seconds: value}))}
                    />
                    <MapNativeTextField
                        control="map-terminal-inspector.terminal.lineText"
                        view={view}
                        data={data}
                        project={project}
                        value={line.output}
                        onCommit={value => update(row => editCommandOutput(row, line, {output: value}))}
                    />
                </PropertyGroup>
            ))}
            {!lines.length ? <p className="map-help">{ts('outputsEmpty')}</p> : null}
        </MapPanelSection>
    );
}

/** Shared command parameters edit the supplied native row, independent of the terminal placement list. */
export function TerminalCommandFields({
    project,
    view,
    data,
    command,
    update
}: {
    project: MapProject;
    view: NativeEditingDocument;
    data: NativeGameData;
    command: NativeBlock;
    update: (run: (row: NativeBlock) => void) => boolean;
}) {
    return (
        <>
            <MapField
                control="map-authoring-panels.inGameCommand"
                value={nativeString(command.Command) ?? ''}
                onCommit={value => update(row => (row.Command = value.trim()))}
            />
            <MapNativeTextField
                control="map-authoring-panels.commandDescription"
                view={view}
                data={data}
                project={project}
                value={command.CommandDesc}
                onCommit={value => update(row => (row.CommandDesc = value))}
            />
            <MapField
                control="map-authoring-panels.commandUsage"
                value={String(command.SpecialCommandRule ?? 0)}
                onCommit={value => update(row => (row.SpecialCommandRule = Number(value)))}
            />
            <CommandOutputs project={project} view={view} data={data} command={command} update={update} />
        </>
    );
}

/** 终端里的日志文件：玩家在终端上列出、读取的那些文件。文件名和正文都能改；这一层是反应堆目标时，
 *  可以把反应堆波次写成一份日志草稿再改。 */
export function TerminalLogs({
    project,
    view,
    data,
    layoutId,
    terminal,
    edit
}: {
    project: MapProject;
    view: NativeEditingDocument;
    data: NativeGameData;
    layoutId: number;
    terminal: NativeBlock;
    edit: (run: (row: NativeBlock) => void) => boolean;
}) {
    const logs = nativeObjects(terminal.LocalLogFiles);
    const write = (change: (rows: NativeBlock[]) => void) =>
        edit(row => {
            const rows = nativeObjects(row.LocalLogFiles);
            change(rows);
            row.LocalLogFiles = rows;
        });
    const set = (index: number, field: string, value: JsonValue) =>
        write(rows => {
            rows[index] = {...rows[index], [field]: value};
        });
    let reactors: NativeBlock[] = [];
    try {
        reactors = listObjectiveContexts(view, data).flatMap(entry =>
            entry.layoutId === layoutId && entry.objective && nativeObjects(entry.objective.ReactorWaves).length ? [entry.objective] : []
        );
    } catch {
        reactors = [];
    }
    const zoneName = (index: number) => {
        const id = Object.entries(view.bindings.zones).find(
            ([, binding]) => view.bindings.layouts[binding.layoutId]?.id === layoutId && binding.index === index
        )?.[0];
        return id ? zoneTitle(project, id) : String(index);
    };
    return (
        <section className="grid gap-2" data-terminal-logs="">
            <div className="flex min-w-0 items-center gap-1">
                <span className="min-w-0 flex-1">
                    <MapFieldHeading {...mapGroupProps('mapInspector.terminalLogs')} />
                </span>
                {logs?.length ? (
                    <IconButton
                        size="icon-sm"
                        className="text-accent-ink"
                        label={t('mapInspector.terminalLogAdd')}
                        icon={<Plus />}
                        onClick={() =>
                            write(rows => {
                                rows.push(newTerminalLog());
                            })
                        }
                        data-terminal-log-add=""
                    />
                ) : null}
            </div>
            {logs?.length ? (
                logs.map((log, index) => (
                    <PropertyGroup
                        key={index}
                        data-terminal-log={index}
                        title={t('mapInspector.terminalLogTitle', {n: index + 1})}
                        meta={nativeString(log.FileName) || undefined}
                        actions={
                            <IconButton
                                variant="destructive-ghost"
                                size="icon-xs"
                                label={t('mapInspector.terminalLogRemove', {name: nativeString(log.FileName) ?? ''})}
                                icon={<Trash2 />}
                                onClick={() =>
                                    write(rows => {
                                        rows.splice(index, 1);
                                    })
                                }
                            />
                        }
                    >
                        <MapField
                            control="map-authoring-panels.terminalLogName"
                            value={nativeString(log.FileName) ?? ''}
                            validate={value => (value.trim() ? null : t('mapInspector.terminalLogNameRequired'))}
                            onCommit={value => set(index, 'FileName', value.trim().toUpperCase())}
                        />
                        <MapNativeTextField
                            control="map-authoring-panels.terminalLogContent"
                            view={view}
                            data={data}
                            project={project}
                            value={log.FileContent}
                            onCommit={value => set(index, 'FileContent', value)}
                        />
                        {/* 语音日志：读日志时可以播一段原版录音，播完再接一句队员对话。 */}
                        <MapAudioField
                            label={mapControlText('map-authoring-panels.mapShell.terminal.logAudio')}
                            purpose="sound"
                            value={nativeNumber(log.AttachedAudioFile) ?? 0}
                            onChange={id =>
                                write(rows => {
                                    rows[index] = {...rows[index], AttachedAudioFile: id};
                                })
                            }
                        />
                        {nativeNumber(log.AttachedAudioFile) ? (
                            <MapAudioField
                                label={mapControlText('map-authoring-panels.mapShell.terminal.logDialogue')}
                                purpose="dialogue"
                                value={nativeNumber(log.PlayerDialogToTriggerAfterAudio) ?? 0}
                                onChange={id =>
                                    write(rows => {
                                        rows[index] = {...rows[index], PlayerDialogToTriggerAfterAudio: id};
                                    })
                                }
                            />
                        ) : null}
                    </PropertyGroup>
                ))
            ) : (
                <Empty
                    variant="inline"
                    title={t('mapInspector.terminalLogsEmpty')}
                    actions={
                        <Button
                            size="sm"
                            variant="secondary"
                            onClick={() =>
                                write(rows => {
                                    rows.push(newTerminalLog());
                                })
                            }
                            data-terminal-log-add=""
                        >
                            <Plus aria-hidden="true" />
                            {t('mapInspector.terminalLogAdd')}
                        </Button>
                    }
                />
            )}
            {reactors.length ? (
                <div className="flex flex-wrap gap-1">
                    {reactors.map((objective, index) => (
                        <Button
                            key={index}
                            variant="secondary"
                            size="sm"
                            data-terminal-log-reactor=""
                            onClick={() =>
                                write(rows => {
                                    rows.push(newTerminalLog(reactorBrief(view, data, objective, zoneName)));
                                })
                            }
                        >
                            <Plus />
                            {t('mapInspector.terminalLogReactor')}
                        </Button>
                    ))}
                </div>
            ) : null}
        </section>
    );
}
