import type {MapRoom, MapZone} from '../../forge/map/map-types.ts';

/** Hover identity shared by the zone tree, the plan view and the 3D view. */
export type MapHoverTarget = {type: 'room' | 'zone'; id: string};
export type MapHoverHighlight = {rooms: Set<string>; zones: Set<string>; neighborRooms: Set<string>};

/**
 * Hovered object is drawn at full strength and the zone it belongs to is drawn as its context,
 * so "where does this room generate" is readable without a second inventory. Rooms are only
 * related through their zone: the zone tree is the only relationship the project still has.
 */
export function mapHoverHighlight(project: {rooms: MapRoom[]; zones: MapZone[]} | null | undefined, target?: MapHoverTarget | null): MapHoverHighlight {
    const highlight: MapHoverHighlight = {rooms: new Set(), zones: new Set(), neighborRooms: new Set()};
    if (!project || !target?.id) return highlight;
    if (target.type === 'zone') {
        if (!project.zones.some(zone => zone.id === target.id)) return highlight;
        highlight.zones.add(target.id);
        for (const room of project.rooms) if (room.zoneId === target.id) highlight.rooms.add(room.id);
        return highlight;
    }
    const room = project.rooms.find(value => value.id === target.id);
    if (!room) return highlight;
    highlight.rooms.add(target.id);
    highlight.zones.add(room.zoneId);
    for (const peer of project.rooms) if (peer.zoneId === room.zoneId && peer.id !== room.id) highlight.neighborRooms.add(peer.id);
    return highlight;
}

export function sameMapHoverTarget(a: MapHoverTarget | null | undefined, b: MapHoverTarget | null | undefined): boolean {
    return a === b || (!!a && !!b && a.type === b.type && a.id === b.id);
}
