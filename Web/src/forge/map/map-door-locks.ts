import {formatVersion} from '../forge-version.ts';
import type {MapDoor, MapProject, NativeBlock} from './map-types.ts';
import type {NativeBindings} from './map-native-codec.ts';
import type {NativeEditingDocument} from './map-native-types.ts';
import {nativeNumber, nativeObjects} from './map-native-values.ts';
import {mapObjectDoorAddress, mapObjectGeneratorAddress, mapObjectTerminalAddresses} from './map-object-address.ts';
import {zoneForDoor} from './map-zone-tree.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {zoneTitle} from './map-zone-alias.ts';
import {doorLockGeneratorSources} from './map-door-lock-generators.ts';
import {mapPluginFolder} from './map-plugin-folder.ts';

export type MapDoorLockCondition =
    | {id: string; kind: 'key'}
    | {id: string; kind: 'generator'; objectId: string}
    | {id: string; kind: 'terminal'; zoneId: string; terminalIndex: number; command: string};
export interface MapDoorLocks {
    rule: 'all' | 'any';
    conditions: MapDoorLockCondition[];
}
const doorLockPath = mapPluginFolder + '/forge/door-locks.forge';
export class DoorLockError extends Error {
    constructor(
        public readonly code: string,
        message: string
    ) {
        super(message);
    }
}
export function doorLockConditions(door: MapDoor): MapDoorLockCondition[] {
    return door.locks?.conditions ?? (door.keyRequired ? [{id: 'key', kind: 'key'}] : door.power ? [{id: 'power', kind: 'generator', objectId: ''}] : []);
}
export function doorLockProblems(value: unknown): string[] {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return ['door-lock-document'];
    const row = value as MapDoorLocks;
    if (!['all', 'any'].includes(row.rule) || !Array.isArray(row.conditions)) return ['door-lock-document'];
    if (Object.keys(row).some(key => !['rule', 'conditions'].includes(key))) return ['door-lock-document'];
    const ids = new Set<string>();
    let keys = 0;
    for (const condition of row.conditions) {
        if (!condition || typeof condition !== 'object' || typeof condition.id !== 'string' || !condition.id || ids.has(condition.id))
            return ['door-lock-condition'];
        ids.add(condition.id);
        const fields =
            condition.kind === 'key'
                ? ['id', 'kind']
                : condition.kind === 'generator'
                  ? ['id', 'kind', 'objectId']
                  : condition.kind === 'terminal'
                    ? ['id', 'kind', 'zoneId', 'terminalIndex', 'command']
                    : [];
        if (!fields.length || Object.keys(condition).some(key => !fields.includes(key))) return ['door-lock-condition'];
        if (condition.kind === 'key') keys++;
        if (condition.kind === 'generator' && typeof condition.objectId !== 'string') return ['door-lock-condition'];
        if (
            condition.kind === 'terminal' &&
            (typeof condition.zoneId !== 'string' ||
                !Number.isInteger(condition.terminalIndex) ||
                condition.terminalIndex < 0 ||
                typeof condition.command !== 'string' ||
                !condition.command.trim() ||
                /\s/.test(condition.command))
        )
            return ['door-lock-condition'];
    }
    return keys > 1 ? ['door-lock-multiple-keys'] : [];
}
/** A generator condition without a chosen source uses the game's own power cell: alone on the door, or as the one unsourced
 *  generator of an any-rule with no key. */
export const doorLockNativePower = (locks: MapDoorLocks): boolean =>
    (locks.conditions.length === 1 && locks.conditions[0].kind === 'generator' && !locks.conditions[0].objectId) ||
    (locks.rule === 'any' &&
        !locks.conditions.some(row => row.kind === 'key') &&
        locks.conditions.filter(row => row.kind === 'generator' && !row.objectId).length === 1);
const doorLockBehaviorId = (project: MapProject, door: MapDoor) => 'door-locks:' + project.id + ':' + door.id;
export function doorLockLabel(condition: MapDoorLockCondition): string {
    return condition.kind === 'terminal'
        ? t('mapInspector.multiLocks.terminalName', {command: condition.command})
        : t('mapInspector.multiLocks.' + condition.kind);
}
export interface DoorLockRuntimeRow {
    level: string;
    door: string;
    rule: 'all' | 'any';
    planId: string;
    conditions: {id: string; kind: string; label: string; address: string; command?: string}[];
    remainingTemplate: string;
    keyLabel: string;
    keyConditionId?: string;
    keyPuzzle?: NativeBlock;
}
export function doorLockRuntimeRows(project: MapProject, bindings: NativeBindings, level: string): DoorLockRuntimeRow[] {
    const source = {project, bindings};
    const rows: DoorLockRuntimeRow[] = [];
    for (const door of project.doors) {
        if (!door.locks || !door.locks.conditions.length) continue;
        const problem = doorLockProblems(door.locks)[0];
        if (problem) throw new DoorLockError(problem, t('mapInspector.multiLocks.invalid'));
        const conditions = door.locks.conditions;
        if (conditions.length === 1 && conditions[0].kind === 'generator' && !conditions[0].objectId) continue;
        const zoneId = zoneForDoor(project, door.id);
        if (!zoneId) throw new DoorLockError('door-lock-door-missing', t('mapInspector.multiLocks.invalid'));
        const address = mapObjectDoorAddress(source, zoneId);
        const nativePower = doorLockNativePower(door.locks);
        const facts = conditions
            .filter(
                (row): row is Exclude<MapDoorLockCondition, {kind: 'key'}> => row.kind !== 'key' && !(nativePower && row.kind === 'generator' && !row.objectId)
            )
            .map(condition => {
                const target =
                    condition.kind === 'generator'
                        ? mapObjectGeneratorAddress(source, condition.objectId)
                        : mapObjectTerminalAddresses(source, condition.zoneId)[condition.terminalIndex];
                if (!target)
                    throw new DoorLockError(
                        condition.kind === 'generator' ? 'door-lock-generator-missing' : 'door-lock-terminal-missing',
                        t('mapInspector.multiLocks.missingSource')
                    );
                const generator = condition.kind === 'generator' ? doorLockGeneratorSources(project).find(row => row.id === condition.objectId) : null;
                if (condition.kind === 'generator' && !generator)
                    throw new DoorLockError('door-lock-generator-not-independent', t('mapInspector.multiLocks.independentRequired'));
                let commandName: string | undefined;
                if (condition.kind === 'terminal') {
                    const zone = project.zones.find(row => row.id === condition.zoneId);
                    const command = nativeObjects(nativeObjects(zone?.nativeFields.TerminalPlacements)[condition.terminalIndex]?.UniqueCommands).find(
                        row => typeof row.Command === 'string' && row.Command.toLowerCase() === condition.command.toLowerCase()
                    );
                    if (!command) throw new DoorLockError('door-lock-terminal-command-missing', t('mapInspector.multiLocks.missingSource'));
                    commandName = String(command.Command);
                }
                return {
                    id: condition.id,
                    kind: condition.kind,
                    label: doorLockLabel(condition) + (generator ? ' ' + (generator.index + 1) + ' · ' + zoneTitle(project, generator.zoneId) : ''),
                    address: target,
                    ...(commandName ? {command: commandName} : {})
                };
            });
        const row: DoorLockRuntimeRow = {
            level,
            door: address,
            rule: door.locks.rule,
            planId: doorLockBehaviorId(project, door),
            conditions: facts,
            remainingTemplate: t('mapInspector.multiLocks.remaining', {conditions: '{conditions}'}),
            keyLabel: t('mapInspector.multiLocks.key')
        };
        const nativeKey = conditions.find(row => row.kind === 'key');
        if (nativeKey) row.keyConditionId = nativeKey.id;
        if (door.locks.rule === 'all' && conditions.length > 1 && nativeKey) {
            const key = project.pickups.find(row => row.id === door.keyId);
            if (key?.kind !== 'key') throw new DoorLockError('door-lock-key-missing', t('mapInspector.multiLocks.missingSource'));
            const owner = bindings.zones[zoneId];
            const placements = key.candidateZoneIds.map(id => {
                const zone = bindings.zones[id];
                if (!zone || zone.layoutId !== owner.layoutId) throw new DoorLockError('door-lock-key-placement', t('mapInspector.multiLocks.missingSource'));
                return {LocalIndex: zone.index, Weights: {Start: 1, Middle: 1, End: 1}};
            });
            row.keyPuzzle = {PuzzleType: 1, CustomText: 0, PlacementCount: 1, ZonePlacementData: placements};
        }
        rows.push(row);
    }
    return rows;
}
/** 单锁保留原版投影；多条件只改同一扇门的进度字段，不碰扫描/血门/检查点。 */
export function applyDoorLocks(project: MapProject, game: NativeEditingDocument): void {
    if (game.rules)
        game.rules.compositeDoorLocks = project.doors.flatMap(door => {
            const zone = zoneForDoor(project, door.id);
            return zone && door.locks?.conditions.some(condition => condition.kind === 'terminal' || (condition.kind === 'generator' && condition.objectId))
                ? [mapObjectDoorAddress({project, bindings: game.bindings}, zone)]
                : [];
        });
    for (const door of project.doors) {
        if (!door.locks?.conditions.length) continue;
        const zoneId = zoneForDoor(project, door.id),
            binding = zoneId && game.bindings.zones[zoneId];
        if (!binding) continue;
        const layout = game.blocks.LevelLayout?.find(row => row.persistentID === game.bindings.layouts[binding.layoutId].id);
        const zone = nativeObjects(layout?.Zones).find(row => nativeNumber(row.LocalIndex) === binding.index);
        if (!zone) continue;
        const hasKey = door.locks.conditions.some(row => row.kind === 'key');
        const nativePower =
            door.locks.conditions.some(row => row.kind === 'generator' && !row.objectId) &&
            (door.locks.conditions.length === 1 || (door.locks.rule === 'any' && !hasKey));
        if ((door.locks.conditions.length > 1 && door.locks.rule === 'all') || (!hasKey && !nativePower)) {
            zone.ProgressionPuzzleToEnter = {
                PuzzleType: 3,
                CustomText: t('mapInspector.multiLocks.remaining', {conditions: door.locks.conditions.map(doorLockLabel).join(' / ')}),
                PlacementCount: 1,
                ZonePlacementData: []
            };
        }
        // 所选指令的开门由同一行为处理，原有其它效果完整保留。
        for (const condition of door.locks.conditions)
            if (condition.kind === 'terminal') {
                const terminalBinding = game.bindings.zones[condition.zoneId];
                if (!terminalBinding) continue;
                const terminalLayout = game.blocks.LevelLayout?.find(row => row.persistentID === game.bindings.layouts[terminalBinding.layoutId].id);
                const terminalZone = nativeObjects(terminalLayout?.Zones).find(row => nativeNumber(row.LocalIndex) === terminalBinding.index);
                const command = nativeObjects(nativeObjects(terminalZone?.TerminalPlacements)[condition.terminalIndex]?.UniqueCommands).find(
                    row => typeof row.Command === 'string' && row.Command.toLowerCase() === condition.command.toLowerCase()
                );
                if (command)
                    command.CommandEvents = nativeObjects(command.CommandEvents).filter(
                        event =>
                            !(
                                nativeNumber(event.Type) === 2 &&
                                nativeNumber(event.LocalIndex) === binding.index &&
                                (nativeNumber(event.Layer) ?? 0) === game.bindings.layouts[binding.layoutId].layer
                            )
                    );
            }
    }
}
export function collectDoorLockDocuments(levels: readonly {project: MapProject; bindings: NativeBindings; reference: string}[]): Record<string, string> {
    const doors = levels.flatMap(row => doorLockRuntimeRows(row.project, row.bindings, row.reference));
    const generators = levels.flatMap(level =>
        doorLockGeneratorSources(level.project).map(row => ({
            level: level.reference,
            address: mapObjectGeneratorAddress({project: level.project, bindings: level.bindings}, row.id)!,
            placement: {index: row.index, count: row.count, placementId: row.placementId}
        }))
    );
    return {
        ...(doors.length ? {[doorLockPath]: JSON.stringify({schemaVersion: formatVersion, doors})} : {}),
        ...(generators.length ? {[mapPluginFolder + '/forge/generator-sources.forge']: JSON.stringify({schemaVersion: formatVersion, generators})} : {})
    };
}
