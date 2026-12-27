import type {MapProject} from './map-types.ts';
import {zoneForDoor} from './map-zone-tree.ts';
import {nativeObjects} from './map-native-values.ts';

/** 仅投影作者保存的条件来源；画布与关系面板继续使用既有走线。 */
export function doorConditionTerminalLinks(project: MapProject) {
    return project.doors.flatMap(door => {
        const zoneId = zoneForDoor(project, door.id);
        if (!zoneId) return [];
        return (door.locks?.conditions ?? []).flatMap(condition =>
            condition.kind === 'terminal' &&
            nativeObjects(project.zones.find(zone => zone.id === condition.zoneId)?.nativeFields.TerminalPlacements)[condition.terminalIndex]
                ? [{zoneId: condition.zoneId, index: condition.terminalIndex, target: {kind: 'door' as const, zoneId}, commands: [condition.command]}]
                : []
        );
    });
}
export function doorConditionGeneratorDoors(project: MapProject, itemId: string): string[] {
    return project.doors
        .filter(door => door.locks?.conditions.some(condition => condition.kind === 'generator' && condition.objectId === itemId))
        .map(door => door.id);
}
