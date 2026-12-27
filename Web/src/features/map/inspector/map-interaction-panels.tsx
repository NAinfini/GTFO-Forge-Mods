import {Command, Copy, Hand, Plus, SquareDashed, Terminal, Trash2} from 'lucide-react';
import {t} from '../../../shared/i18n/i18n.ts';
import {IconButton} from '../../../shared/ui/button.tsx';
import {Badge} from '../../../shared/ui/badge.tsx';
import {terminalObjectTarget} from '../../../forge/map/map-level-objects.ts';
import {mountedBehaviorCount} from '../map-behavior-host.ts';
import {nativeObjects, nativeString} from '../../../forge/map/map-native-values.ts';
import type {MapProject, NativeBlock} from '../../../forge/map/map-types.ts';
import {MapZoneAddRow, MapZoneDropArea, MapZoneToolRow} from '../map-zone-tool.tsx';
import type {MapState, MapSelection} from '../state/map-state.ts';
import {roomTitleById} from '../../../forge/map/map-room-title.ts';

const choose = (store: MapState, selection: MapSelection): void => {
    void store.setSelection(selection).then(changed => {
        if (changed) store.inspect();
    });
};
const remove = (store: MapState, selection: MapSelection): void => {
    void store.setSelection(selection, {revealInspector: false}).then(changed => {
        if (changed) store.deleteSelection();
    });
};

/** 区域里的触发区：房间属于这个区域的那些。 */
export const zoneTriggerAreas = (project: MapProject, zoneId: string) =>
    (project.triggerZones ?? []).filter(trigger => project.rooms.find(room => room.id === trigger.roomId)?.zoneId === zoneId);

/** 区域里的按住交互点：房间属于这个区域的那些。 */
export const zoneInteractionPoints = (project: MapProject, zoneId: string) =>
    (project.interactionPoints ?? []).filter(point => project.rooms.find(room => room.id === point.roomId)?.zoneId === zoneId);

/** 当前区域的触发区与按住交互点。新增时先选中区域，再进入 3D 摆放。 */
export function MapTriggerAreasPanel({
    store,
    zoneId,
    onAdd,
    onAddInteractionPoint
}: {
    store: MapState;
    zoneId: string;
    onAdd: () => void;
    onAddInteractionPoint: () => void;
}) {
    const project = store.doc.project!,
        zone = project.zones.find(row => row.id === zoneId);
    if (!zone) return null;
    const rows = zoneTriggerAreas(project, zone.id),
        points = zoneInteractionPoints(project, zone.id),
        hasRooms = project.rooms.some(room => room.zoneId === zone.id);
    const inZone = (then: () => void) => () =>
        void store.setSelection({type: 'zone', id: zone.id}).then(ok => {
            if (ok) then();
        });
    const pointBehaviors = (id: string) => mountedBehaviorCount(project, 'interaction_point', id);
    return (
        <MapZoneDropArea store={store} zone={zone} marker="triggers">
            <div className="grid px-1">
                {rows.map(row => {
                    const selection: MapSelection = {id: row.id, type: 'trigger-zone', roomId: row.roomId};
                    return (
                        <MapZoneToolRow
                            key={row.id}
                            icon={<SquareDashed />}
                            title={row.name}
                            secondary={roomTitleById(project, store.doc.nativeTemplates, row.roomId)}
                            selected={store.sel.selection?.id === row.id}
                            onClick={() => choose(store, selection)}
                            actions={
                                <IconButton
                                    variant="destructive-ghost"
                                    label={t('map.delete') + ' ' + row.name}
                                    icon={<Trash2 />}
                                    size="icon-sm"
                                    onClick={() => remove(store, selection)}
                                />
                            }
                        />
                    );
                })}
                <MapZoneAddRow label={t('mapInspector.addOneTriggerArea')} disabled={!hasRooms} onClick={inZone(onAdd)} />
                {points.map(row => {
                    const selection: MapSelection = {id: row.id, type: 'interaction-point', roomId: row.roomId};
                    return (
                        <MapZoneToolRow
                            key={row.id}
                            icon={<Hand />}
                            title={row.name}
                            secondary={roomTitleById(project, store.doc.nativeTemplates, row.roomId)}
                            selected={store.sel.selection?.id === row.id}
                            onClick={() => choose(store, selection)}
                            trailing={
                                pointBehaviors(row.id) ? (
                                    <Badge variant="accent" data-behavior-count>
                                        {t('mapInspector.behaviorHostCount', {count: pointBehaviors(row.id)})}
                                    </Badge>
                                ) : undefined
                            }
                            actions={
                                <>
                                    <IconButton
                                        label={t('mapInteractionPoint.duplicate') + ' · ' + row.name}
                                        icon={<Copy />}
                                        size="icon-sm"
                                        onClick={() => store.duplicateInteractionPoint(row.id)}
                                    />
                                    <IconButton
                                        variant="destructive-ghost"
                                        label={t('map.delete') + ' ' + row.name}
                                        icon={<Trash2 />}
                                        size="icon-sm"
                                        onClick={() => remove(store, selection)}
                                    />
                                </>
                            }
                        />
                    );
                })}
                <MapZoneAddRow label={t('map.addInteractionPoint')} disabled={!hasRooms} onClick={inZone(onAddInteractionPoint)} />
            </div>
        </MapZoneDropArea>
    );
}

export interface MapTerminalCommandRow {
    key: string;
    zoneId: string;
    terminalIndex: number;
    terminalAuthorId: string | null;
    commandIndex: number;
    command: NativeBlock;
}
function terminalCommandRows(store: MapState, zoneId = store.sel.zoneId ?? ''): MapTerminalCommandRow[] {
    const zone = store.doc.project?.zones.find(candidate => candidate.id === zoneId);
    return nativeObjects(zone?.nativeFields.TerminalPlacements).flatMap((terminal, terminalIndex) => {
        const terminalAuthorId = nativeString(terminal.authorId) ?? null;
        return nativeObjects(terminal.UniqueCommands).map((command, commandIndex) => ({
            key: zoneId + ':' + terminalIndex + ':' + commandIndex,
            zoneId,
            terminalIndex,
            terminalAuthorId,
            commandIndex,
            command
        }));
    });
}
export interface MapTerminalPanelProps {
    store: MapState;
    zoneId: string;
    selectedCommandKey?: string | null;
    onAddTerminal: (zoneId: string) => void;
    onDeleteTerminal: (zoneId: string, terminalIndex: number) => void;
    onAddCommand: (zoneId: string, terminalIndex: number, terminalAuthorId: string | null) => void;
    onEditCommand: (row: MapTerminalCommandRow) => void;
    onDeleteCommand?: (row: MapTerminalCommandRow) => void;
}
/** 当前区域的终端，每台终端下面是它的指令。 */
export function MapTerminalPanel({
    store,
    zoneId,
    selectedCommandKey = null,
    onAddTerminal,
    onDeleteTerminal,
    onAddCommand,
    onEditCommand,
    onDeleteCommand
}: MapTerminalPanelProps) {
    const zone = store.doc.project?.zones.find(row => row.id === zoneId);
    if (!zone) return null;
    const terminals = nativeObjects(zone.nativeFields.TerminalPlacements),
        commands = terminalCommandRows(store, zone.id);
    const behaviors = (index: number) => mountedBehaviorCount(store.doc.project!, 'terminal', terminalObjectTarget(store.doc.project!, zone.id, index));
    return (
        <MapZoneDropArea store={store} zone={zone} marker="terminals">
            <div className="grid px-1">
                {terminals.map((terminal, index) => {
                    const name = t('map.terminalLabel', {n: index + 1}),
                        authorId = nativeString(terminal.authorId) ?? null,
                        own = commands.filter(row => row.terminalIndex === index);
                    const selected =
                        store.sel.selection?.type === 'terminal' && store.sel.selection.id === String(index) && store.sel.selection.roomId === zone.id;
                    return (
                        <div key={authorId ?? index} className="grid" data-terminal-index={index}>
                            <MapZoneToolRow
                                icon={<Terminal />}
                                title={name}
                                secondary={t('mapInspector.commandCount', {count: own.length})}
                                selected={selected}
                                trailing={
                                    behaviors(index) ? (
                                        <Badge variant="accent" data-behavior-count>
                                            {t('mapInspector.behaviorHostCount', {count: behaviors(index)})}
                                        </Badge>
                                    ) : undefined
                                }
                                onClick={() => choose(store, {type: 'terminal', id: String(index), roomId: zone.id})}
                                actions={
                                    <>
                                        <IconButton
                                            label={t('mapShell.addCommand') + ' · ' + name}
                                            icon={<Plus />}
                                            size="icon-sm"
                                            onClick={() => onAddCommand(zone.id, index, authorId)}
                                        />
                                        <IconButton
                                            variant="destructive-ghost"
                                            label={t('map.delete') + ' ' + name}
                                            icon={<Trash2 />}
                                            size="icon-sm"
                                            onClick={() => onDeleteTerminal(zone.id, index)}
                                        />
                                    </>
                                }
                            />
                            {own.map(row => {
                                const command = nativeString(row.command.Command)?.trim() || t('mapInspector.unnamedCommand');
                                return (
                                    <MapZoneToolRow
                                        key={row.key}
                                        depth={1}
                                        icon={<Command />}
                                        title={command}
                                        selected={selectedCommandKey === row.key}
                                        onClick={() => onEditCommand(row)}
                                        actions={
                                            onDeleteCommand ? (
                                                <IconButton
                                                    variant="destructive-ghost"
                                                    label={t('map.delete') + ' ' + command}
                                                    icon={<Trash2 />}
                                                    size="icon-sm"
                                                    onClick={() => onDeleteCommand(row)}
                                                />
                                            ) : undefined
                                        }
                                    />
                                );
                            })}
                        </div>
                    );
                })}
                <MapZoneAddRow label={t('mapInspector.addTerminal')} onClick={() => onAddTerminal(zone.id)} />
            </div>
        </MapZoneDropArea>
    );
}
