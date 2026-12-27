import {useContext, useRef, useState} from 'react';
import {DoorOpen, Plus, Trash2} from 'lucide-react';
import {t} from '../../../shared/i18n/i18n.ts';
import {Button, IconButton} from '../../../shared/ui/button.tsx';
import {PropertyGroup} from '../../../shared/ui/property-row.tsx';
import {nativeObjects, nativeString} from '../../../forge/map/map-native-values.ts';
import {blockFor} from '../../../forge/map/map-native-lookup.ts';
import {specificTerminalRow, editSpecificTerminal} from '../../../forge/map/map-native-zone-lists.ts';
import {assignNativeAuthorIds} from '../../../forge/map/map-native-codec.ts';
import {commandTaken, controlEvents, terminalCommandProblem, type ControlEventOptions, type EffectMember} from '../../../forge/map/map-native-commands.ts';
import {terminalCommandLimit} from '../../../forge/map/map-terminal-layout.ts';
import type {NativeBlock} from '../../../forge/map/map-types.ts';
import type {NativeEditingDocument} from '../../../forge/map/map-native-types.ts';
import type {MapState} from '../state/map-state.ts';
import {useNativePanel} from '../state/map-panel-data.ts';
import {MapDraftContext} from './map-fields.tsx';
import {TerminalPassword, TerminalStart, TerminalCommandFields, TerminalLogs} from './map-terminal-presenter.tsx';
import {TerminalCommandEditor} from './map-native-zone.tsx';
import {MapSavedEffects} from './map-effect-fields.tsx';
import type {NativeEdit} from './map-native-editor-model.ts';
import {MapEffectHostContext, useMapEffectHostValue} from './map-effect-host.tsx';
import {pickAndLinkTerminalToDoor} from './map-terminal-door-link.ts';

/** The existing terminal panels edit this exact specific-terminal row. No runtime terminal address is invented. */
export function SpecificTerminalDetails({store, zoneId, id, close}: {store: MapState; zoneId: string; id: string; close: () => void}) {
    const {view, data, error, mutate} = useNativePanel(store),
        drafts = useContext(MapDraftContext),
        [composing, setComposing] = useState<string | null>(null),
        composer = useRef({});
    const host = useMapEffectHostValue(store, data, () => setComposing(null));
    if (error) return <p role="alert">{error}</p>;
    const project = store.doc.project,
        binding = view?.bindings.zones[zoneId];
    if (!project || !view || !data || !binding) return null;
    const layoutId = view.bindings.layouts[binding.layoutId].id,
        layout = blockFor(view, data, 'LevelLayout', layoutId);
    if (!layout) return null;
    const terminal = specificTerminalRow(view, data, layoutId, zoneId, id),
        commands = nativeObjects(terminal.UniqueCommands);
    const editRow = (draft: NativeEditingDocument, edit: (row: NativeBlock) => void) => editSpecificTerminal(draft, data, layoutId, zoneId, id, edit);
    const edit = (change: (row: NativeBlock) => void) => mutate(draft => editRow(draft, change));
    const commandById = (row: NativeBlock, commandId: string) => {
        const command = nativeObjects(row.UniqueCommands).find(candidate => candidate.authorId === commandId);
        if (!command) throw Error(t('map.changedProject'));
        return command;
    };
    const updateCommand = (commandId: string, change: (row: NativeBlock) => void) =>
        edit(row => {
            const command = commandById(row, commandId);
            change(command);
            const name = nativeString(command.Command) ?? '',
                problem = terminalCommandProblem(name);
            if (problem) throw Error(problem);
            if (commandTaken({...row, UniqueCommands: nativeObjects(row.UniqueCommands).filter(other => other !== command)}, name))
                throw Error(t('mapShell.terminalCommand.taken', {command: name}));
        });
    const add = () => {
        if (drafts && !drafts.commitAll().ok) return;
        edit(row => {
            const current = nativeObjects(row.UniqueCommands);
            if (current.length >= terminalCommandLimit) throw Error(t('mapShell.terminal.commandLimit', {limit: terminalCommandLimit}));
            let name = 'COMMAND';
            for (let n = 2; commandTaken(row, name); n++) name = 'COMMAND_' + n;
            row.UniqueCommands = [...current, {Command: name, CommandDesc: '', SpecialCommandRule: 0, PostCommandOutputs: [], CommandEvents: []}];
            assignNativeAuthorIds(row);
        });
    };
    const props = {store, view, data, zoneId, terminalIndex: -1, terminal, edit};
    const write =
        (commandId: string) =>
        (member: EffectMember, value: ControlEventOptions | null): NativeEdit =>
        (draft, edited) => {
            const additions = value ? controlEvents(draft, data, layoutId, {...value, zoneIndex: binding.index, project: edited}) : [];
            editRow(draft, row => {
                const command = commandById(row, commandId);
                command.CommandEvents = [...nativeObjects(command.CommandEvents).filter((event, index) => !member(event, index)), ...additions];
            });
        };
    const composingCommand = commands.find(command => command.authorId === composing);
    return (
        <MapEffectHostContext.Provider value={host}>
            <div className="grid min-w-0 gap-3" data-specific-terminal-details={id}>
                <Button
                    size="sm"
                    variant="secondary"
                    className="justify-self-start"
                    data-specific-terminal-link-door=""
                    onClick={() => void pickAndLinkTerminalToDoor(store, zoneId, -1, id)}
                >
                    <DoorOpen />
                    {t('mapInspector.linkTerminalToDoor')}
                </Button>
                <PropertyGroup collapsible defaultOpen={false} title={t('mapShell.terminal.startTitle')}>
                    <TerminalStart {...props} />
                </PropertyGroup>
                <PropertyGroup collapsible defaultOpen={false} title={t('mapShell.terminal.passwordMode')}>
                    <TerminalPassword {...props} />
                </PropertyGroup>
                <PropertyGroup collapsible defaultOpen={false} title={t('mapInspector.terminalLogs')}>
                    <TerminalLogs project={project} view={view} data={data} layoutId={layoutId} terminal={terminal} edit={edit} />
                </PropertyGroup>
                <PropertyGroup collapsible defaultOpen={false} title={t('map.moreSettings.list.commands')}>
                    <div className="grid gap-1">
                        <Button size="sm" variant="secondary" disabled={commands.length >= terminalCommandLimit} onClick={add}>
                            <Plus />
                            {t('mapShell.addCommand')}
                        </Button>
                        {commands.map((command, index) => {
                            const commandId = nativeString(command.authorId);
                            if (!commandId) return null;
                            return (
                                <PropertyGroup
                                    key={commandId}
                                    collapsible
                                    data-specific-terminal-command={commandId}
                                    title={nativeString(command.Command)}
                                    actions={
                                        <IconButton
                                            icon={<Trash2 />}
                                            size="icon-xs"
                                            variant="destructive-ghost"
                                            label={t('map.delete')}
                                            onClick={() =>
                                                edit(row => {
                                                    row.UniqueCommands = nativeObjects(row.UniqueCommands).filter(
                                                        candidate => candidate.authorId !== commandId
                                                    );
                                                })
                                            }
                                        />
                                    }
                                >
                                    <TerminalCommandFields
                                        project={project}
                                        view={view}
                                        data={data}
                                        command={command}
                                        update={change => updateCommand(commandId, change)}
                                    />
                                    <MapSavedEffects
                                        project={project}
                                        game={view}
                                        data={data}
                                        layoutId={layoutId}
                                        events={nativeObjects(command.CommandEvents)}
                                        timing={nativeString(command.Command) ?? ''}
                                        onInspect={eventIndex => {
                                            const zoneIndex = nativeObjects(layout.Zones).findIndex(row => row.authorId === zoneId),
                                                terminalIndex = nativeObjects(nativeObjects(layout.Zones)[zoneIndex].SpecificTerminalSpawnDatas).findIndex(
                                                    row => row.authorId === id
                                                );
                                            void store
                                                .setSelection({
                                                    type: 'native-event',
                                                    id: JSON.stringify([
                                                        'LevelLayout',
                                                        layoutId,
                                                        [
                                                            'Zones',
                                                            zoneIndex,
                                                            'SpecificTerminalSpawnDatas',
                                                            terminalIndex,
                                                            'UniqueCommands',
                                                            index,
                                                            'CommandEvents',
                                                            eventIndex
                                                        ]
                                                    ]),
                                                    zoneId
                                                })
                                                .then(ok => {
                                                    if (ok) close();
                                                });
                                        }}
                                        onReplace={(member, value) => mutate(write(commandId)(member, value))}
                                        write={write(commandId)}
                                    />
                                    <Button
                                        size="sm"
                                        variant="secondary"
                                        className="justify-self-start"
                                        onClick={() => {
                                            if (!drafts || drafts.commitAll().ok) setComposing(commandId);
                                        }}
                                    >
                                        <Plus />
                                        {t('mapShell.addEffect')}
                                    </Button>
                                </PropertyGroup>
                            );
                        })}
                    </div>
                </PropertyGroup>
                {composingCommand ? (
                    <TerminalCommandEditor
                        key={composing!}
                        project={project}
                        game={view}
                        data={data}
                        layoutId={layoutId}
                        layout={layout}
                        mutate={mutate}
                        state={composer.current}
                        run={store.runEdit}
                        onCancel={() => setComposing(null)}
                        onSaved={() => setComposing(null)}
                        scope={{
                            zoneIndex: binding.index,
                            triggers: ['specific-command'],
                            triggerRows: [['specific-command', nativeString(composingCommand.Command) ?? '']],
                            add: (draft, options) => {
                                const events = controlEvents(draft, data, layoutId, options);
                                editRow(draft, row => {
                                    const command = commandById(row, composing!);
                                    command.CommandEvents = [...nativeObjects(command.CommandEvents), ...events];
                                });
                            }
                        }}
                    />
                ) : null}
            </div>
        </MapEffectHostContext.Provider>
    );
}
