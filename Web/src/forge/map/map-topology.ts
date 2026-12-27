import type {MapProject} from './map-types.ts';

/** 从出生区域沿区域树的边界能走到的区域；没有出生区域时为 `null`。封死的门只有 `opened(门后区域)` 说会被打开时才通。 */
export function reachableZones(project: MapProject, opened: (zoneId: string) => boolean = () => false): Set<string> | null {
    const root = project.zones.find(zone => zone.parentZoneId === null);
    if (!root) return null;
    const doorById = new Map(project.doors.map(door => [door.id, door]));
    const links = project.zones.flatMap(zone =>
        zone.entryDoorId === null || zone.parentZoneId === null || (doorById.get(zone.entryDoorId)?.sealed && !opened(zone.id))
            ? []
            : [{source: zone.parentZoneId, target: zone.id}]
    );
    const reached = new Set([root.id]),
        queue = [root.id];
    while (queue.length) {
        const zoneId = queue.shift();
        if (zoneId === undefined) break;
        for (const link of links) {
            const next = link.source === zoneId ? link.target : link.target === zoneId ? link.source : null;
            if (next && !reached.has(next)) {
                reached.add(next);
                queue.push(next);
            }
        }
    }
    return reached;
}
