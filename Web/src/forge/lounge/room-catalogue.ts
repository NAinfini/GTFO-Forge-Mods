import type {LoungeRoomPoint, LoungeZone} from '../api-contract.ts';
import {furnitureOf, restAnchors, standPoint} from './furniture.ts';
import {LoungeGeometry} from './geometry.ts';
import {leanSpots} from './lean.ts';
import {LoungeNavigation} from './navigation.ts';
import {loungeLayout, type LoungeLayout, type Rect} from './layout.ts';
import {placeProps, type PlacedProp} from './props.ts';

/**
 * Everything the server enforces about the lounge rooms, derived from the one layout: each room's floor (for
 * "is this a place someone can stand"), where people arrive, and every seat, bed, terminal, kitchen, lean spot and box
 * with its position and facing. The page reads the same derivation, so a seat is where its furniture is drawn.
 */
interface LoungeFloor {
    rects: readonly Rect[];
    cut?: {back?: number; front?: number; left?: number; right?: number};
    holes: readonly Rect[];
    spawn: readonly [number, number];
}
/**
 * A point people take or stand at. `z` is the height the figure is drawn at (a bed's mattress, an upper bunk). A lean spot
 * (lean.ts) has the height of the surface leaned on (`surface`) and the furniture it leans on, or no prop for a wall.
 */
interface CataloguePoint {
    id: string;
    roomId: LoungeZone;
    kind: LoungeRoomPoint['kind'];
    u: number;
    v: number;
    z: number;
    heading: number;
    propId: string | null;
    surface?: number;
}
interface CatalogueContainer {
    id: string;
    roomId: LoungeZone;
    u: number;
    v: number;
    propId: string;
}
export interface LoungeRoomCatalogue {
    floors: Readonly<Record<LoungeZone, LoungeFloor>>;
    points: readonly CataloguePoint[];
    containers: readonly CatalogueContainer[];
}

function roomCatalogue(geometry: LoungeGeometry, props: readonly PlacedProp[]): LoungeRoomCatalogue {
    const floors = {} as Record<LoungeZone, LoungeFloor>;
    for (const zone of geometry.zones) {
        const holes: Rect[] = [];
        if (zone.pit) holes.push(zone.pit);
        if (zone.sealed) holes.push([zone.sealed.u0, zone.sealed.v0, zone.sealed.u1, zone.sealed.v1]);
        floors[zone.id] = {
            rects: zone.rects,
            ...(zone.cut ? {cut: zone.cut} : {}),
            holes,
            spawn: [zone.rects[0][0] + zone.focus[0], zone.rects[0][1] + zone.focus[1]]
        };
    }
    const points: CataloguePoint[] = [],
        containers: CatalogueContainer[] = [];
    const roomOf = (u: number, v: number, what: string) => {
        const zone = geometry.zoneAt(u, v);
        if (!zone) throw Error('Lounge point is not inside a room: ' + what);
        return zone;
    };
    for (const prop of props) {
        if (!prop.place) continue;
        const spec = furnitureOf(prop.slug);
        if (spec.seats || spec.beds) {
            for (const anchor of restAnchors({...prop, place: prop.place}))
                points.push({
                    id: anchor.id,
                    roomId: roomOf(anchor.u, anchor.v, anchor.id),
                    kind: anchor.kind,
                    u: anchor.u,
                    v: anchor.v,
                    z: anchor.z,
                    heading: anchor.heading,
                    propId: prop.id
                });
            continue;
        }
        const stand = standPoint(prop),
            roomId = roomOf(stand.u, stand.v, prop.place);
        if (spec.screen || spec.kitchen)
            points.push({
                id: prop.place,
                roomId,
                kind: spec.screen ? 'terminal' : 'kitchen',
                u: stand.u,
                v: stand.v,
                z: 0,
                heading: stand.heading,
                propId: prop.id
            });
        else containers.push({id: prop.place, roomId, u: stand.u, v: stand.v, propId: prop.id});
    }
    // Lean spots keep clear of every place above and of the spots people stand at to open a prop's own panel.
    const nav = new LoungeNavigation(
        geometry,
        props.filter(prop => !prop.walkable).map(prop => prop.footprint)
    );
    const avoid = [...points, ...containers]
        .map(row => [row.u, row.v] as const)
        .concat(
            props
                .filter(prop => prop.uses.length)
                .map(prop => {
                    const stand = standPoint(prop);
                    return [stand.u, stand.v] as const;
                })
        );
    const counts = new Map<LoungeZone, number>();
    for (const spot of leanSpots(geometry, props, nav, avoid)) {
        const n = (counts.get(spot.zone) ?? 0) + 1;
        counts.set(spot.zone, n);
        points.push({
            id: `${spot.zone}-lean-${n}`,
            roomId: spot.zone,
            kind: 'lean',
            u: spot.u,
            v: spot.v,
            z: 0,
            heading: spot.heading,
            propId: spot.propId,
            surface: spot.surface
        });
    }
    return {floors, points, containers};
}

let built: LoungeRoomCatalogue | null = null;
/** The catalogue of the lounge layout (built once). */
export function loungeRoomCatalogue(layout: LoungeLayout = loungeLayout): LoungeRoomCatalogue {
    if (layout !== loungeLayout) {
        const geometry = new LoungeGeometry(layout);
        return roomCatalogue(geometry, placeProps(geometry));
    }
    if (!built) {
        const geometry = new LoungeGeometry(layout);
        built = roomCatalogue(geometry, placeProps(geometry));
    }
    return built;
}
