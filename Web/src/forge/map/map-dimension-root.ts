import {defineDataResource} from '../lib/data-resource.ts';
import type {MapProject, MapRoom} from './map-types.ts';
import {roomDoorways} from '../room/room-door-match.ts';
import {isRecipeRoom, recipeStartRoom, type RoomRecipeRole} from '../room/blank-room-recipe.ts';

const legal = defineDataResource(
    'data/native/dimension-root-prefabs.json',
    value => new Set((value as {prefabs: string[]}).prefabs.map(prefab => prefab.toLowerCase()))
);

/** LG_Floor.CreateFloorTransition builds a dimension from its root room and needs LG_FloorTransition on that prefab. */
export const dimensionRootPrefab = (prefab: string | undefined | null): boolean => !!prefab && legal.get().has(prefab.toLowerCase());

/** The zone is the root zone of an authored dimension (a non-main layout). */
function dimensionRootZone(project: Pick<MapProject, 'zones' | 'native'>, zoneId: string | null | undefined): boolean {
    const layout = project.native?.layouts.find(row => row.id === project.zones.find(zone => zone.id === zoneId)?.layoutId);
    return !!layout?.dimensionId && layout.rootZoneId === zoneId;
}

/** The next room placed into this zone becomes a dimension root: a dimension root zone that has no room yet. */
export const dimensionRootPending = (project: Pick<MapProject, 'zones' | 'native' | 'rooms'>, zoneId: string | null | undefined): boolean =>
    dimensionRootZone(project, zoneId) && !project.rooms.some(room => room.zoneId === zoneId);

/** The zone belongs to a dimension the author set to a ready-made site (static generation): one zone, one doorless site room. */
export function staticDimensionZone(project: Pick<MapProject, 'zones' | 'native' | 'generation'>, zoneId: string | null | undefined): boolean {
    const dimensionId = project.native?.layouts.find(row => row.id === project.zones.find(zone => zone.id === zoneId)?.layoutId)?.dimensionId;
    return !!dimensionId && project.generation?.dimensions?.[dimensionId]?.mode === 'static';
}

/** A ready-made otherworld site: a legal dimension root with no doorway to connect further rooms. */
export const dimensionSitePrefab = (template: {kind?: string; sourceArea?: unknown; sourcePrefab?: string | null}): boolean =>
    template.kind === 'room' && !template.sourceArea && dimensionRootPrefab(template.sourcePrefab) && !roomDoorways(template).length;

/** The room is the first room of an authored dimension's root zone, which the generator builds the dimension from. */
export const dimensionRootRoom = (project: Pick<MapProject, 'zones' | 'native' | 'rooms'>, roomId: string): boolean => {
    const room = project.rooms.find(row => row.id === roomId);
    return !!room && dimensionRootZone(project, room.zoneId) && project.rooms.find(row => row.zoneId === room.zoneId)?.id === room.id;
};

/** Which floor transition a room built from pieces stands in for: the level's start room (`start`) or another dimension's first room
 *  (`dimension`). Being chosen is the map's fact; the room itself carries no role, and a vanilla room has none. */
export function recipeRootRole(project: Pick<MapProject, 'zones' | 'native' | 'rooms' | 'entryRoomId'>, room: MapRoom): RoomRecipeRole | undefined {
    if (recipeStartRoom(project)?.id === room.id) return 'start';
    return isRecipeRoom(room) && dimensionRootRoom(project, room.id) ? 'dimension' : undefined;
}
