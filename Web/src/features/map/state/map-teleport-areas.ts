import type {MapProject} from '../../../forge/map/map-types.ts';
import type {MapTeleportArea} from '../../../forge/map/map-teleport-areas.ts';
import {removeTeleportAreas, validateTeleportAreas} from '../../../forge/map/map-teleport-areas.ts';

export function editTeleportArea(project: MapProject, id: string, patch: Partial<Omit<MapTeleportArea, 'id'>>): boolean {
    const areas = project.teleportAreas ?? [],
        index = areas.findIndex(area => area.id === id);
    if (index < 0) return false;
    const updated = {...areas[index], ...structuredClone(patch)};
    validateTeleportAreas(
        areas.map((area, at) => (at === index ? updated : area)),
        new Set(project.rooms.map(room => room.id))
    );
    areas[index] = updated;
    return true;
}

export const deleteTeleportArea = (project: MapProject, id: string): boolean => removeTeleportAreas(project, area => area.id === id).length > 0;
