import type {MapDoor, MapZone, MapProject} from './map-types.ts';
import {t} from '../../shared/i18n/i18n.ts';

// Every authored layout owns a separate zone tree, including generated dimensions.
function zonesFor(project: MapProject): MapZone[] {
    const layouts = project.native?.layouts;
    return layouts?.length ? project.zones.filter(zone => layouts.some(layout => zone.layoutId === layout.id)) : project.zones;
}
/** 从出生区域开始的区域拓扑序；缺失或循环的父关系不会让调用方拿到截断的树。 */
export function zoneOrder(project: MapProject): string[] {
    const byId = new Map(zonesFor(project).map(zone => [zone.id, zone])),
        children = new Map<string | null, string[]>();
    for (const zone of byId.values()) {
        const siblings = children.get(zone.parentZoneId) ?? [];
        siblings.push(zone.id);
        children.set(zone.parentZoneId, siblings);
    }
    const order = [...(children.get(null) ?? [])];
    for (let index = 0; index < order.length; index++) for (const child of children.get(order[index]) ?? []) order.push(child);
    if (order.length !== byId.size) throw new Error(t('authoringMessages.mapProject.zone_parent_is_cyclic_or_352ed0'));
    return order;
}
/** 每个非出生区域到其父区域的边界：父区域加进入它自己的门。 */
export function zoneParents(project: MapProject): Map<string, {zone: string; door: MapDoor | null}> {
    const parents = new Map<string, {zone: string; door: MapDoor | null}>(),
        zones = new Map<string, MapZone>(),
        doors = new Map<string, MapDoor>();
    for (const zone of project.zones) if (!zones.has(zone.id)) zones.set(zone.id, zone);
    for (const door of project.doors) if (!doors.has(door.id)) doors.set(door.id, door);
    for (const id of zoneOrder(project)) {
        const zone = zones.get(id);
        if (zone?.parentZoneId) parents.set(id, {zone: zone.parentZoneId, door: zone.entryDoorId ? (doors.get(zone.entryDoorId) ?? null) : null});
    }
    return parents;
}
export function zoneDepth(project: MapProject): Map<string, number> {
    const depth = new Map<string, number>(),
        zones = new Map<string, MapZone>();
    for (const zone of project.zones) if (!zones.has(zone.id)) zones.set(zone.id, zone);
    for (const id of zoneOrder(project)) {
        const zone = zones.get(id);
        depth.set(id, zone?.parentZoneId ? (depth.get(zone.parentZoneId) ?? 0) + 1 : 0);
    }
    return depth;
}
/** 门挂在哪条区域边界上；没有区域声明它的门不属于区域树。隔离门（`bulkheadDoorId`）是次要 / 附加层根区域的入口。 */
export function zoneForDoor(project: MapProject, doorId: string | null | undefined): string | null {
    if (!doorId) return null;
    return project.zones.find(zone => zone.entryDoorId === doorId)?.id ?? bulkheadDoorZone(project, doorId);
}
/** 隔离门不是一条 `MapDoor`：它是次要 / 附加层根区域的入口（原版写在那个根区域上）。选中它时用这个编号指它。 */
const BULKHEAD_DOOR = 'bulkhead:';
export const bulkheadDoorId = (rootZoneId: string): string => BULKHEAD_DOOR + rootZoneId;
/** 隔离门编号指着的根区域；不是隔离门、或那一层已经没了时为 null。 */
export function bulkheadDoorZone(project: Pick<MapProject, 'native' | 'zones'>, doorId: string | null | undefined): string | null {
    if (!doorId?.startsWith(BULKHEAD_DOOR)) return null;
    const zoneId = doorId.slice(BULKHEAD_DOOR.length);
    return project.native?.layouts.some(layout => layout.rootZoneId === zoneId && layout.layer > 0 && !layout.dimensionId) &&
        project.zones.some(zone => zone.id === zoneId)
        ? zoneId
        : null;
}
