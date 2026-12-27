import {MapField} from './map-fields.tsx';
import {MapNativeTextField} from './map-native-text-field.tsx';
/** 锁死的门（只能由事件打开）在 Inspector 里的一节：现在有谁会打开它，以及一键“让一台终端开这扇门”——
 *  在门前的一台终端上加一条只能用一次的指令，指令执行时解锁这扇门。生成的是普通终端指令，之后在终端上照常改。 */
import {useState, useSyncExternalStore} from 'react';
import {ArrowRight, KeyRound, MessageSquareWarning, Plus} from 'lucide-react';
import {getLanguage, t} from '../../../shared/i18n/i18n.ts';
import {Button} from '../../../shared/ui/button.tsx';
import {ListRow} from '../../../shared/ui/list-row.tsx';
import {addTerminalCommand, commandTaken, terminalCommandProblem} from '../../../forge/map/map-native-commands.ts';
import {terminalCommandLimit} from '../../../forge/map/map-terminal-layout.ts';
import {blockFor} from '../../../forge/map/map-native-lookup.ts';
import {nativeNumber, nativeObject, nativeObjects, nativeString} from '../../../forge/map/map-native-values.ts';
import {type NativeEditingDocument, type NativeGameData} from '../../../forge/map/map-native-types.ts';
import {copyNativeText} from '../../../forge/map/map-native-text.ts';
import {singleTextResource, type TextResourceContract, textLanguageOf} from '../../../forge/text-resource.ts';
import {onSignPreviewLanguage, signPreviewLanguage} from '../../../shared/render/sign-preview-language.ts';
import {listObjectiveContexts} from '../../../forge/map/map-native-objective-context.ts';
import {
    defaultLockTextId,
    doorOpeners,
    freeCommandName,
    unlockTerminalZones,
    unlockZoneLockText,
    zonesBehindDoor,
    type DoorOpener
} from '../../../forge/map/map-door-openers.ts';
import {zoneForDoor} from '../../../forge/map/map-zone-tree.ts';
import {zoneAliases, zoneAliasText, zoneTitle} from '../../../forge/map/map-zone-alias.ts';
import {resolveZoneText} from '../../../forge/map/map-text-references.ts';
import type {MapDoorLockText} from '../../../forge/map/map-types.ts';
import {setDoorLockText, setDoorProgressionText} from '../../../forge/map/map-native-door.ts';
import type {MapState} from '../state/map-state.ts';
import {useNativePanel} from '../state/map-panel-data.ts';

import {MapPanelSection} from '../map-info.tsx';
import {openCurrentObjective, openObjective} from './map-native-editor.tsx';
import {GameText} from '../../../shared/editor/game-text-color.tsx';
import {errorMessage} from '../../../forge/json.ts';

const ts = (key: string, params?: Record<string, unknown>) => t('mapShell.doorUnlock.' + key, params as never);

/** 原版门进度谜题的文字不由进入条件生成，直接保存在区域的原生字段中。 */
export function DoorProgressionText({store, zoneId}: {store: MapState; zoneId: string}) {
    const {view, data, error, mutate} = useNativePanel(store);
    if (error)
        return (
            <p role="alert" className="map-help">
                {error}
            </p>
        );
    const binding = view?.bindings.zones[zoneId];
    if (!view || !data || !binding) return null;
    const layoutId = view.bindings.layouts[binding.layoutId].id;
    const zone = nativeObjects(blockFor(view, data, 'LevelLayout', layoutId)?.Zones).find(row => row.authorId === zoneId);
    const value = nativeObject(zone?.ProgressionPuzzleToEnter)?.CustomText;
    return (
        <MapNativeTextField
            label={t('mapInspector.doorProgressionText')}
            help={t('mapInspector.doorProgressionTextHelp')}
            value={value}
            view={view}
            data={data}
            project={store.doc.project!}
            onCommit={next => mutate(draft => setDoorProgressionText(draft, data, layoutId, zoneId, next))}
        />
    );
}

export function DoorUnlockSources({store, doorId}: {store: MapState; doorId: string}) {
    const {view, data, error, mutate} = useNativePanel(store),
        project = store.doc.project!;
    const [open, setOpen] = useState(false),
        [choice, setChoice] = useState(''),
        [name, setName] = useState('');
    const zoneId = zoneForDoor(project, doorId);
    if (error)
        return (
            <p role="alert" className="map-help">
                {error}
            </p>
        );
    if (!view || !data || !zoneId) return null;
    const binding = view.bindings.zones[zoneId];
    if (!binding) return null;
    const layoutKey = binding.layoutId,
        {id: layoutId, layer, dimension} = view.bindings.layouts[layoutKey];
    const openers = doorOpeners(view, binding.index, layer, dimension);
    const behind = zonesBehindDoor(project, zoneId);
    // 门前、同一层的区域：已有的每台终端，以及“在这个区域新放一台”。
    const layout = blockFor(view, data, 'LevelLayout', layoutId);
    const candidates = Object.entries(view.bindings.zones)
        .filter(([id, row]) => row.layoutId === layoutKey && !behind.has(id))
        .flatMap(([id, row]) => {
            const zone = nativeObjects(layout?.Zones).find(block => block.authorId === id);
            if (!zone || zone.ForbidTerminalsInZone === true) return [];
            const terminals = nativeObjects(zone.TerminalPlacements);
            // 重名只按一台终端算：每台终端只避开自己已有的指令，新终端没有指令。
            return [
                ...terminals.map((terminal, index) => ({
                    value: `${row.index}:${index}`,
                    label: ts('terminalIn', {zone: zoneTitle(project, id), n: index + 1}),
                    group: zoneTitle(project, id),
                    existing: true,
                    terminal,
                    names: nativeObjects(terminal.UniqueCommands).map(command => nativeString(command.Command) ?? ''),
                    full: nativeObjects(terminal.UniqueCommands).length >= terminalCommandLimit
                })),
                {
                    value: `${row.index}:${terminals.length}`,
                    label: ts('newTerminalIn', {zone: zoneTitle(project, id)}),
                    group: zoneTitle(project, id),
                    terminal: undefined,
                    names: [] as string[],
                    full: false,
                    existing: false
                }
            ];
        });
    const selected = candidates.find(row => row.value === choice) ?? candidates.find(row => row.existing && !row.full) ?? candidates.find(row => !row.full);
    const command = name || (selected ? freeCommandName(new Set(selected.names)) : '');
    const label = (row: DoorOpener) =>
        row.source === 'terminal'
            ? ts('byTerminal', {command: row.command ?? '', zone: row.zoneId ? zoneTitle(project, row.zoneId) : '', n: (row.terminalIndex ?? 0) + 1})
            : row.source === 'objective'
              ? ts('byObjective')
              : row.source === 'zone'
                ? ts('byZone', {zone: row.zoneId ? zoneTitle(project, row.zoneId) : ''})
                : row.source === 'scan'
                  ? ts('byScan')
                  : ts('byDimension');
    const go = (row: DoorOpener) => {
        if (row.source === 'terminal' && row.zoneId && row.terminalIndex !== undefined) {
            const zone = nativeObjects(layout?.Zones).find(block => block.authorId === row.zoneId);
            const commandIndex = nativeObjects(nativeObjects(zone?.TerminalPlacements)[row.terminalIndex]?.UniqueCommands).findIndex(
                item => nativeString(item.Command) === row.command
            );
            void store.setSelection({type: 'terminal-command', id: JSON.stringify([row.terminalIndex, commandIndex]), zoneId: row.zoneId});
        } else if (row.source === 'objective') {
            const context = listObjectiveContexts(view, data).find(entry => nativeNumber(entry.reference?.DataBlockId) === row.ownerId)?.context;
            void (context ? openObjective(store, context, 'when') : openCurrentObjective(store, 'when'));
        } else if (row.zoneId)
            void store.setSelection({id: row.zoneId, type: 'zone'}).then(ok => {
                if (ok) store.openInspectorTab('when');
            });
    };
    const create = () => {
        if (!selected) return;
        const [zoneIndex, terminalIndex] = selected.value.split(':').map(Number);
        const terminalZone = Object.entries(view.bindings.zones).find(([, row]) => row.layoutId === layoutKey && row.index === zoneIndex)?.[0];
        if (
            !mutate(draft =>
                addTerminalCommand(draft, data, layoutId, {
                    zoneIndex,
                    terminalIndex,
                    command,
                    action: 'unlock-door',
                    targetZone: binding.index,
                    layer,
                    commandRule: 1
                })
            )
        )
            return;
        setOpen(false);
        setName('');
        if (terminalZone)
            void store.setSelection({id: String(terminalIndex), type: 'terminal', roomId: terminalZone}).then(ok => {
                if (ok) store.guide('doorTerminal', {command, zone: zoneTitle(project, terminalZone)});
            });
    };
    const terminalZones = unlockTerminalZones(openers).map(index => {
        const id = Object.entries(view.bindings.zones).find(([, row]) => row.layoutId === layoutKey && row.index === index)?.[0];
        return id ? zoneTitle(project, id) : zoneAliasText(undefined);
    });
    return (
        <>
            <DoorLockText store={store} doorId={doorId} view={view} data={data} terminalZones={terminalZones} />
            <MapPanelSection title={ts('title')} icon={<KeyRound />} help={ts('help')} count={openers.length} data-door-openers="">
                {openers.length ? (
                    <div className="grid gap-1">
                        {openers.map((row, index) => (
                            <ListRow
                                key={index}
                                title={label(row)}
                                secondary={ts(row.type === 1 ? 'opens' : 'unlocks')}
                                trailing={<ArrowRight />}
                                onClick={() => go(row)}
                            />
                        ))}
                    </div>
                ) : (
                    <p role="alert" className="map-help">
                        {ts('none')}
                    </p>
                )}
                {open ? (
                    <div className="grid gap-2" data-door-terminal-form="">
                        <MapField
                            control="map-door-unlock.doorUnlock.terminal"
                            value={selected?.value ?? ''}
                            choices={candidates.map(row => ({value: row.value, label: row.label, group: row.group, disabled: row.full}))}
                            popupClassName="map-spawn-select"
                            onCommit={setChoice}
                        />
                        <MapField
                            control="map-door-unlock.doorUnlock.command"
                            value={command}
                            validate={value =>
                                terminalCommandProblem(value) ??
                                (commandTaken(selected?.terminal, value) ? t('mapShell.terminalCommand.taken', {command: value.trim()}) : null)
                            }
                            onCommit={value => setName(value.trim())}
                        />
                        <div className="flex flex-wrap gap-1">
                            <Button size="sm" disabled={!selected} onClick={create}>
                                {ts('create')}
                            </Button>
                            <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
                                {t('map.cancel')}
                            </Button>
                        </div>
                    </div>
                ) : (
                    <Button
                        size="sm"
                        variant="secondary"
                        className="justify-self-start"
                        disabled={!candidates.length}
                        disabledReason={candidates.length ? undefined : ts('noTerminalZone')}
                        onClick={() => setOpen(true)}
                        data-door-terminal-open=""
                    >
                        <Plus />
                        {ts('openFromTerminal')}
                    </Button>
                )}
            </MapPanelSection>
        </>
    );
}

/** 玩家走到锁死的门前看到的那句话：原版最常用的一句、写明在哪台终端解锁、或作者自己写。 */
function DoorLockText({
    store,
    doorId,
    view,
    data,
    terminalZones
}: {
    store: MapState;
    doorId: string;
    view: NativeEditingDocument;
    data: NativeGameData;
    terminalZones: string[];
}) {
    const activeLanguage = useSyncExternalStore(onSignPreviewLanguage, signPreviewLanguage, signPreviewLanguage);
    const door = store.doc.project!.doors.find(row => row.id === doorId);
    if (!door) return null;
    const lock = door.lockText,
        kind = lock?.kind ?? 'default';
    let vanilla: TextResourceContract | undefined, error: string | undefined;
    if (kind === 'default')
        try {
            vanilla = copyNativeText(view, data, defaultLockTextId(data));
        } catch (reason) {
            error = errorMessage(reason);
        }
    const text =
        lock?.kind === 'custom' ? lock.text : kind === 'terminal' ? singleTextResource(terminalZones.length ? unlockZoneLockText(terminalZones) : '') : vanilla;
    let shown = text?.texts[activeLanguage ?? text.primaryLanguage] ?? text?.texts[text.primaryLanguage] ?? '';
    if (kind === 'custom')
        try {
            shown = resolveZoneText(shown, zoneAliases(store.doc.project!));
        } catch (reason) {
            shown = '';
            error = errorMessage(reason);
        }
    const set = (next: MapDoorLockText | undefined) => store.change(p => setDoorLockText(p, doorId, next));
    return (
        <MapPanelSection title={ts('lockTitle')} icon={<MessageSquareWarning />} help={ts('lockHelp')} data-door-lock-text={kind}>
            <MapField
                control="map-door-unlock.doorUnlock.lockKind"
                value={kind}
                onCommit={value =>
                    set(
                        value === 'terminal'
                            ? {kind: 'terminal'}
                            : value === 'custom'
                              ? {kind: 'custom', text: text ?? singleTextResource('', textLanguageOf(getLanguage()))}
                              : undefined
                    )
                }
            />
            {lock?.kind === 'custom' ? (
                <MapNativeTextField
                    control="map-door-unlock.doorUnlock.lockCustomText"
                    value={lock.text}
                    view={view}
                    data={data}
                    project={store.doc.project!}
                    onCommit={value => set({kind: 'custom', text: value})}
                />
            ) : null}
            {error ? (
                <p role="alert" className="map-help">
                    {error}
                </p>
            ) : null}
            {shown ? (
                <GameText text={shown} data-door-lock-preview="" />
            ) : kind === 'terminal' ? (
                <p role="alert" className="map-help">
                    {ts('lockNoTerminal')}
                </p>
            ) : null}
            {kind === 'custom' ? <p className="map-help">{ts('lockCustomHelp')}</p> : null}
        </MapPanelSection>
    );
}
