import {t} from '../../../shared/i18n/i18n.ts';
import {parseTerminalObjectTarget, type LevelObjectSpec} from '../../../forge/map/map-level-objects.ts';
import {doorLockConditions} from '../../../forge/map/map-door-locks.ts';
import {addTerminalCommand, commandTaken, controlEvents} from '../../../forge/map/map-native-commands.ts';
import {assignNativeAuthorIds} from '../../../forge/map/map-native-codec.ts';
import {editSpecificTerminal} from '../../../forge/map/map-native-zone-lists.ts';
import {blockFor} from '../../../forge/map/map-native-lookup.ts';
import {nativeObjects, nativeString} from '../../../forge/map/map-native-values.ts';
import {bulkheadDoorZone} from '../../../forge/map/map-zone-tree.ts';
import type {MapProject, NativeBlock} from '../../../forge/map/map-types.ts';
import {pickMechanismObject} from '../mechanism/mechanism-pick.tsx';
import {mutateNative} from '../state/map-panel-data.ts';
import type {MapState} from '../state/map-state.ts';

function doorZoneFromPickedSpec(project: MapProject, picked: LevelObjectSpec): string | null {
    if (picked.category !== 'door') return null;
    const entryZone = project.zones.find(zone => zone.entryDoorId === picked.target);
    if (entryZone) return entryZone.id;
    const bulkhead = bulkheadDoorZone(project, picked.target);
    if (bulkhead) return bulkhead;
    return project.zones.some(zone => zone.id === picked.target) ? picked.target : null;
}

function nextUnlockCommandName(terminal: NativeBlock | undefined, doorZoneLocalIndex: number): string {
    const base = 'UNLOCK_Z' + (doorZoneLocalIndex + 1);
    if (!terminal || !commandTaken(terminal, base)) return base;
    for (let suffix = 2; ; suffix++) {
        const candidate = base + '_' + suffix;
        if (!commandTaken(terminal, candidate)) return candidate;
    }
}

/** 在指定终端上新增一条「解锁所选区域门」的原版指令，返回写入的指令名；取消或无目标时返回 null。 */
export async function linkTerminalToDoor(
    store: MapState,
    terminalZoneId: string,
    terminalIndex: number,
    doorZoneId: string,
    specificTerminalId?: string
): Promise<string | null> {
    let createdCommand: string | null = null;
    const ok = await mutateNative(store, (draft, _project, data) => {
        const terminalBinding = draft.bindings.zones[terminalZoneId],
            doorBinding = draft.bindings.zones[doorZoneId];
        if (!terminalBinding || !doorBinding) throw Error(t('map.changedProject'));
        const layoutId = draft.bindings.layouts[terminalBinding.layoutId].id,
            terminalLayoutLayer = draft.bindings.layouts[terminalBinding.layoutId].layer,
            doorLayoutLayer = draft.bindings.layouts[doorBinding.layoutId].layer;

        if (specificTerminalId) {
            const events = controlEvents(draft, data, layoutId, {
                zoneIndex: terminalBinding.index,
                action: 'unlock-door',
                targetZone: doorBinding.index,
                layer: terminalLayoutLayer,
                doorLayer: doorLayoutLayer
            });
            editSpecificTerminal(draft, data, layoutId, terminalZoneId, specificTerminalId, row => {
                const command = nextUnlockCommandName(row, doorBinding.index);
                createdCommand = command;
                const current = nativeObjects(row.UniqueCommands);
                row.UniqueCommands = [
                    ...current,
                    {
                        Command: command,
                        CommandDesc: '',
                        SpecialCommandRule: 1,
                        PostCommandOutputs: [],
                        CommandEvents: events
                    }
                ];
                assignNativeAuthorIds(row);
            });
            return;
        }

        const layout = blockFor(draft, data, 'LevelLayout', layoutId);
        const zone = nativeObjects(layout?.Zones).find(row => row.authorId === terminalZoneId);
        const terminal = nativeObjects(zone?.TerminalPlacements)[terminalIndex];
        const command = nextUnlockCommandName(terminal, doorBinding.index);
        createdCommand = command;
        addTerminalCommand(draft, data, layoutId, {
            zoneIndex: terminalBinding.index,
            terminalIndex,
            command,
            action: 'unlock-door',
            targetZone: doorBinding.index,
            layer: terminalLayoutLayer,
            doorLayer: doorLayoutLayer,
            commandRule: 1
        });
        const refreshedZone = nativeObjects(blockFor(draft, data, 'LevelLayout', layoutId)?.Zones).find(row => row.authorId === terminalZoneId);
        const added = nativeObjects(nativeObjects(refreshedZone?.TerminalPlacements)[terminalIndex]?.UniqueCommands).find(
            row => nativeString(row.Command) === command
        );
        if (added && !Array.isArray(added.CommandEvents)) added.CommandEvents = [];
    });
    return ok ? createdCommand : null;
}

/** 从终端出发：在画布上点选一扇门并自动生成解锁门指令。 */
export async function pickAndLinkTerminalToDoor(store: MapState, terminalZoneId: string, terminalIndex: number, specificTerminalId?: string): Promise<boolean> {
    const picked = await pickMechanismObject(store, t('mapInspector.linkTerminalPickDoor'), ['door']);
    if (!picked || !store.doc.project) return false;
    const doorZoneId = doorZoneFromPickedSpec(store.doc.project, picked);
    if (!doorZoneId) {
        store.report(Error(t('mapInspector.linkDoorMissingZone')));
        return false;
    }
    try {
        return !!(await linkTerminalToDoor(store, terminalZoneId, terminalIndex, doorZoneId, specificTerminalId));
    } catch (error) {
        store.report(error);
        return false;
    }
}

/** 从门出发：在画布上点选一台终端，自动写入开门终端条件并在该终端上生成解锁指令。 */
export async function pickAndLinkDoorToTerminal(store: MapState, doorId: string, doorZoneId: string): Promise<boolean> {
    const picked = await pickMechanismObject(store, t('mapInspector.linkDoorPickTerminal'), ['terminal']);
    if (!picked || !store.doc.project) return false;
    const parsed = parseTerminalObjectTarget(store.doc.project, picked.target);
    if (!parsed) {
        store.report(Error(t('mapInspector.linkTerminalNotFound')));
        return false;
    }
    try {
        const command = await linkTerminalToDoor(store, parsed.zoneId, parsed.placementIndex, doorZoneId);
        if (!command) return false;
        const door = store.doc.project.doors.find(row => row.id === doorId);
        if (!door) return true;
        const rows = structuredClone(doorLockConditions(door));
        if (
            !rows.some(row => row.kind === 'terminal' && row.zoneId === parsed.zoneId && row.terminalIndex === parsed.placementIndex && row.command === command)
        ) {
            rows.push({
                id: crypto.randomUUID(),
                kind: 'terminal',
                zoneId: parsed.zoneId,
                terminalIndex: parsed.placementIndex,
                command
            });
            store.command('door.setLocks', {door: doorId, conditions: rows});
        }
        return true;
    } catch (error) {
        store.report(error);
        return false;
    }
}
