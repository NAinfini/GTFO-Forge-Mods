import {Terminal, Plus, Trash2, KeyRound} from 'lucide-react';
import {Button, IconButton} from '../../../shared/ui/button.tsx';
import {PropertyGroup} from '../../../shared/ui/property-row.tsx';
import {CheckField, ChoiceField, TextField} from './map-fields.tsx';
import {MapPanelSection} from '../map-info.tsx';
import {useNativePanel} from '../state/map-panel-data.ts';
import type {MapState} from '../state/map-state.ts';
import {doorLockConditions, doorLockLabel, doorLockNativePower, doorLockRuntimeRows, type MapDoorLockCondition} from '../../../forge/map/map-door-locks.ts';
import {doorLockDocument} from '../../../forge/map/map-door-lock-behavior.ts';
import {zoneForDoor} from '../../../forge/map/map-zone-tree.ts';
import {mapObjectDoorAddress} from '../../../forge/map/map-object-address.ts';
import {zoneTitle} from '../../../forge/map/map-zone-alias.ts';
import {nativeObjects, nativeString} from '../../../forge/map/map-native-values.ts';
import {blockFor} from '../../../forge/map/map-native-lookup.ts';
import {addTerminalCommand} from '../../../forge/map/map-native-commands.ts';
import {t} from '../../../shared/i18n/i18n.ts';
import {doorLockGeneratorSources} from '../../../forge/map/map-door-lock-generators.ts';
import {openAdd} from '../place/map-add-context.ts';
import {pickAndLinkDoorToTerminal} from './map-terminal-door-link.ts';

const text = (key: string, params?: Record<string, unknown>) => t('mapInspector.multiLocks.' + key, params as never);
function changeDoorConditions(store: MapState, doorId: string, edit: (rows: MapDoorLockCondition[]) => void, rule?: 'all' | 'any'): boolean {
    const door = store.doc.project!.doors.find(row => row.id === doorId)!,
        rows = structuredClone(doorLockConditions(door));
    edit(rows);
    return store.command('door.setLocks', {door: doorId, conditions: rows, ...(rule ? {rule} : {})});
}

export function DoorConditions({store, doorId, hideTitle = false}: {store: MapState; doorId: string; hideTitle?: boolean}) {
    const project = store.doc.project!,
        door = project.doors.find(row => row.id === doorId)!;
    const {view, data, mutate, error} = useNativePanel(store),
        conditions = doorLockConditions(door);
    const zoneId = zoneForDoor(project, doorId),
        parent = project.zones.find(row => row.id === zoneId)?.parentZoneId;
    const terminalZone = parent ?? project.zones[0]?.id ?? '';
    const change = (edit: (rows: MapDoorLockCondition[]) => void, rule?: 'all' | 'any') => changeDoorConditions(store, doorId, edit, rule);
    const add = (kind: MapDoorLockCondition['kind']) =>
        change(rows =>
            rows.push(
                kind === 'key'
                    ? {id: crypto.randomUUID(), kind}
                    : kind === 'generator'
                      ? {id: crypto.randomUUID(), kind, objectId: ''}
                      : {id: crypto.randomUUID(), kind, zoneId: terminalZone, terminalIndex: 0, command: 'UNLOCK_DOOR'}
            )
        );
    const generators = doorLockGeneratorSources(project).map(row => ({
        value: row.id,
        label:
            zoneTitle(project, row.zoneId) +
            ' · ' +
            text('generator') +
            ' ' +
            (row.index + 1) +
            ' · ' +
            t(row.fixed ? 'mapShell.fixedPlacement' : 'mapShell.randomGeneration')
    }));
    const update = (id: string, patch: Record<string, string | number>) => change(rows => Object.assign(rows.find(row => row.id === id)!, patch));
    const create = (condition: Extract<MapDoorLockCondition, {kind: 'terminal'}>) => {
        if (!view || !data) return;
        const binding = view.bindings.zones[condition.zoneId],
            doorBinding = view.bindings.zones[zoneId!];
        if (!binding || !doorBinding) return;
        mutate(draft => {
            const layoutId = draft.bindings.layouts[binding.layoutId].id;
            addTerminalCommand(draft, data, layoutId, {
                zoneIndex: binding.index,
                terminalIndex: condition.terminalIndex,
                command: condition.command,
                action: 'unlock-door',
                targetZone: doorBinding.index,
                layer: draft.bindings.layouts[binding.layoutId].layer,
                // The door may sit in another layer than the terminal.
                doorLayer: draft.bindings.layouts[doorBinding.layoutId].layer,
                commandRule: 1
            });
            const layout = blockFor(draft, data, 'LevelLayout', layoutId),
                zone = nativeObjects(layout?.Zones).find(row => row.authorId === condition.zoneId);
            const command = nativeObjects(nativeObjects(zone?.TerminalPlacements)[condition.terminalIndex]?.UniqueCommands).find(
                row => nativeString(row.Command) === condition.command
            );
            if (command) command.CommandEvents = [];
        });
    };
    const editable = () => {
        if (!view) return;
        try {
            const address = mapObjectDoorAddress({project, bindings: view.bindings}, zoneId!);
            const row = doorLockRuntimeRows(project, view.bindings, '1:A:0').find(row => row.door === address);
            if (row)
                void store.openObjectBehavior(
                    {category: 'level', target: 'level', name: project.name},
                    project.behaviors?.definitions.some(entry => entry.document.id === row.planId)
                        ? {documentId: row.planId}
                        : {template: doorLockDocument(row)}
                );
        } catch (error) {
            store.report(error);
        }
    };
    const body = (
        <>
            <ChoiceField
                label={text('rule')}
                value={door.locks?.rule ?? 'all'}
                choices={['all', 'any'].map(value => ({value, label: text(value)}))}
                onCommit={value => change(() => {}, value as 'all' | 'any')}
            />
            {(['key', 'generator', 'terminal'] as const).map(kind => (
                <CheckField
                    key={kind}
                    label={text(kind)}
                    checked={conditions.some(row => row.kind === kind)}
                    onCommit={checked =>
                        checked
                            ? add(kind)
                            : change(rows => {
                                  for (let i = rows.length - 1; i >= 0; i--) if (rows[i].kind === kind) rows.splice(i, 1);
                              })
                    }
                />
            ))}
            {conditions.map(condition => (
                <PropertyGroup
                    key={condition.id}
                    data-door-condition={condition.kind}
                    title={doorLockLabel(condition)}
                    actions={
                        <IconButton
                            label={text('remove')}
                            icon={<Trash2 />}
                            variant="destructive-ghost"
                            size="icon-xs"
                            onClick={() =>
                                change(rows =>
                                    rows.splice(
                                        rows.findIndex(row => row.id === condition.id),
                                        1
                                    )
                                )
                            }
                        />
                    }
                >
                    {condition.kind === 'generator' ? (
                        <>
                            <ChoiceField
                                label={text('source')}
                                value={condition.objectId}
                                choices={[
                                    {
                                        value: '',
                                        label: doorLockNativePower({rule: door.locks?.rule ?? 'all', conditions})
                                            ? t('mapInspector.multiLocks.generator')
                                            : text('missingSource')
                                    },
                                    ...generators
                                ]}
                                onCommit={value => update(condition.id, {objectId: value})}
                            />
                            <Button size="sm" variant="secondary" className="justify-self-start" onClick={() => openAdd(store, {category: 'devices'})}>
                                {text('placeGenerator')}
                            </Button>
                        </>
                    ) : condition.kind === 'terminal' ? (
                        <>
                            <ChoiceField
                                label={text('terminalZone')}
                                value={condition.zoneId}
                                choices={project.zones.map(zone => ({value: zone.id, label: zoneTitle(project, zone.id)}))}
                                onCommit={value => update(condition.id, {zoneId: value})}
                            />
                            <ChoiceField
                                label={text('terminalIndex')}
                                value={String(condition.terminalIndex)}
                                choices={Array.from(
                                    {
                                        length:
                                            nativeObjects(project.zones.find(zone => zone.id === condition.zoneId)?.nativeFields.TerminalPlacements).length + 1
                                    },
                                    (_, index) => ({value: String(index), label: String(index + 1)})
                                )}
                                onCommit={value => update(condition.id, {terminalIndex: Number(value)})}
                            />
                            <TextField label={text('command')} value={condition.command} onCommit={value => update(condition.id, {command: value.trim()})} />
                            <Button
                                size="sm"
                                variant="secondary"
                                className="justify-self-start"
                                disabled={
                                    !view ||
                                    !data ||
                                    nativeObjects(
                                        nativeObjects(project.zones.find(zone => zone.id === condition.zoneId)?.nativeFields.TerminalPlacements)[
                                            condition.terminalIndex
                                        ]?.UniqueCommands
                                    ).some(row => typeof row.Command === 'string' && row.Command.toLowerCase() === condition.command.toLowerCase())
                                }
                                onClick={() => create(condition)}
                            >
                                {text('createCommand')}
                            </Button>
                        </>
                    ) : null}
                </PropertyGroup>
            ))}
            {conditions.some(row => row.kind === 'key') && conditions.length > 1 && (door.locks?.rule ?? 'all') === 'all' ? (
                <p className="map-help">{text('keyLater')}</p>
            ) : null}
            {error ? <p role="alert">{error}</p> : null}
            <div className="flex flex-wrap gap-1">
                <Button size="sm" variant="ghost" onClick={() => add('generator')}>
                    <Plus />
                    {text('generator')}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => add('terminal')}>
                    <Plus />
                    {text('terminal')}
                </Button>
                {zoneId ? (
                    <Button size="sm" variant="secondary" data-door-link-terminal="" onClick={() => void pickAndLinkDoorToTerminal(store, doorId, zoneId)}>
                        <Terminal />
                        {t('mapInspector.linkDoorToTerminal')}
                    </Button>
                ) : null}
            </div>
            {conditions.length > 1 ? (
                <Button size="sm" variant="secondary" onClick={editable}>
                    {text('showBehavior')}
                </Button>
            ) : null}
        </>
    );
    return hideTitle ? (
        <div className="grid min-w-0 gap-1.5" data-door-conditions="">
            {body}
        </div>
    ) : (
        <MapPanelSection title={text('title')} icon={<KeyRound />} data-door-conditions="">
            {body}
        </MapPanelSection>
    );
}

/** 放置区与门检查器共用这一条入口：选中门后直接打开它的开门条件，不另建钥匙或摆放规则。 */
export async function openDoorKeyFlow(store: MapState, doorId: string): Promise<boolean> {
    if (!store.doc.project?.doors.some(door => door.id === doorId) || !(await store.setSelection({id: doorId, type: 'door'}))) return false;
    store.openInspectorTab('lockPuzzle');
    return true;
}
