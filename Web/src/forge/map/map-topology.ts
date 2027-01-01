import {projectBulkheadTopology} from './map-objective-layers.ts';
import type {MapProject} from './map-types.ts';

/** 从出生区域沿区域树的边界和次要层、附加层的隔离门能走到的区域；没有出生区域时为 `null`。封死的门只有 `opened(门后区域)` 说会被打开时才通；
 *  层的隔离门封没封死写在层根的进入条件里，由 `opened` 一起判。 */
export function reachableZones(project: MapProject, opened: (zoneId: string) => boolean = () => false): Set<string> | null {
    const root = project.zones.find(zone => zone.parentZoneId === null);
    if (!root) return null;
    const doorById = new Map(project.doors.map(door => [door.id, door]));
    const links = project.zones.flatMap(zone =>
        zone.entryDoorId === null || zone.parentZoneId === null || (doorById.get(zone.entryDoorId)?.sealed && !opened(zone.id))
            ? []
            : [{source: zone.parentZoneId, target: zone.id}]
    );
    for (const door of projectBulkheadTopology(project).doors)
        if (door.kind === 'layer' && door.source !== null && opened(door.target)) links.push({source: door.source, target: door.target});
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
