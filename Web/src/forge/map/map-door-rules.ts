// 门的开启条件（钥匙、电源、锁死）是作者的编辑命令：只改工程，不经过原生编译器。
import {zoneForDoor, zoneParents} from './map-zone-tree.ts';
import {pruneLevelObjects} from './map-mounts.ts';
import {ownedByDoorPower, removeFixedItems} from './map-fixed-ownership.ts';
import type {MapProject, NativeRoomTemplate} from './map-types.ts';
import {t} from '../../shared/i18n/i18n.ts';

/** 门前已经可达的一侧：钥匙与电池的候选区域默认是父区域，门后取件会直接软锁。 */
function boundaryParentZone(project: MapProject, doorId: string): string | null {
    const owner = zoneForDoor(project, doorId);
    return owner ? (zoneParents(project).get(owner)?.zone ?? null) : null;
}

export function createNativeDoorKey(project: MapProject, doorId: string, templates: NativeRoomTemplate[]) {
    const parent = boundaryParentZone(project, doorId),
        door = project.doors.find(door => door.id === doorId);
    if (!parent || !door) throw Error(t('authoringMessages.mapNativeRules.a_key_door_must_connect_5765ee'));
    if (door.sealed || door.power) throw Error(t('authoringMessages.mapNativeRules.a_sealed_door_or_powered_bda726'));
    const existing = project.pickups.find(pickup => pickup.id === door.keyId);
    if (existing?.kind === 'key') {
        door.keyRequired = true;
        return existing;
    }
    const key = {id: `key:${crypto.randomUUID()}`, name: door.name + ' · Key', kind: 'key' as const, candidateZoneIds: [parent]};
    project.pickups.push(key);
    door.keyRequired = true;
    door.keyId = key.id;
    return key;
}

export function removeNativeDoorKey(project: MapProject, doorId: string) {
    const door = project.doors.find(door => door.id === doorId);
    if (!door) throw Error(t('authoringMessages.englisherrors.doorMissing'));
    const keyId = door.keyId;
    door.keyRequired = false;
    door.keyId = null;
    for (const room of project.rooms)
        if (room.fixedItems?.some(item => item.kind === 'door-key' && item.doorId === doorId))
            room.fixedItems = room.fixedItems.filter(item => item.kind !== 'door-key' || item.doorId !== doorId);
    pruneLevelObjects(project);
    const shared = project.doors.some(other => other.keyId === keyId);
    if (!shared) project.pickups = project.pickups.filter(pickup => pickup.id !== keyId || pickup.kind !== 'key');
    return {shared};
}

export function setNativeDoorPower(project: MapProject, doorId: string, templates: NativeRoomTemplate[], enabled: boolean) {
    const door = project.doors.find(door => door.id === doorId);
    if (!door) throw Error(t('authoringMessages.englisherrors.doorMissing'));
    if (!enabled) {
        door.power = null;
        removeFixedItems(project, ownedByDoorPower(doorId));
        return;
    }
    if (door.sealed || door.keyRequired) throw Error(t('authoringMessages.mapNativeRules.a_powered_gate_cannot_also_82ba09'));
    const parent = boundaryParentZone(project, doorId);
    if (!parent) throw Error(t('authoringMessages.mapNativeRules.a_powered_gate_must_connect_047fb0'));
    door.power ??= {cellCount: 1, candidateZoneIds: [parent]};
    for (const id of door.power.candidateZoneIds) project.zones.find(zone => zone.id === id)!.nativeFields.ForceBigPickupsAllocation = true;
}

export function setNativeDoorCondition(project: MapProject, doorId: string, templates: NativeRoomTemplate[], kind: string) {
    if (!['open', 'key', 'powered', 'sealed'].includes(kind)) throw Error(t('authoringMessages.englisherrors.doorCondition'));
    const door = project.doors.find(door => door.id === doorId);
    if (!door) throw Error(t('authoringMessages.englisherrors.doorMissing'));
    if (['key', 'powered'].includes(kind) && !zoneForDoor(project, doorId)) throw Error(t('authoringMessages.englisherrors.doorBoundary'));
    if (kind !== 'key') removeNativeDoorKey(project, doorId);
    if (kind !== 'powered') setNativeDoorPower(project, doorId, templates, false);
    door.sealed = kind === 'sealed';
    if (kind === 'key') createNativeDoorKey(project, doorId, templates);
    if (kind === 'powered') setNativeDoorPower(project, doorId, templates, true);
}
