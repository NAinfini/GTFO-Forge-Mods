import {isRecord} from '../json.ts';
import {createListeners} from '../lib/listeners.ts';
import {readOptionalPublicData} from '../public-data.ts';
import type {GroundTriangle, PlacementGround} from './map-placement-ground.ts';
import type {MapRoom, NativeRoomTemplate} from './map-types.ts';
import type {RoomPoseVector} from './room-pose.ts';

/** Where a vanilla dimension site may be warped to (Tools/Forge/extract-dimension-site-floors.py): the site prefab root's Unity-local
 *  frame, one row per clustered voxel node, [pillar centre x, pillar centre z, height in centimetres]. */
export interface DimensionSiteFloor {
    template: string;
    footprint: {size: [number, number]; center: [number, number]};
    nodes: [number, number, number][];
}
export const dimensionSiteFloorPath = (template: string) => 'data/maps/rooms/dimension-floors/' + template + '.json';

export function readDimensionSiteFloor(value: unknown): DimensionSiteFloor {
    if (!isRecord(value) || value.format !== 'forge-dimension-site-floor' || value.version !== '1.0.0' || !Array.isArray(value.nodes))
        throw Error('Invalid dimension site floor');
    return value as unknown as DimensionSiteFloor;
}

/** The site's floor in game coordinates (the prefab root's Unity-local frame, like every stored position): a 1 m square per node, as two triangles sharing the diagonal from vertex 0 to
 *  vertex 2 (what `pillarLanding` reads). */
export function dimensionSiteGround(floor: DimensionSiteFloor): PlacementGround {
    const triangles: GroundTriangle[] = [];
    const corner = (x: number, y: number, z: number): RoomPoseVector => [x, y, z];
    for (const [x, z, centimetres] of floor.nodes) {
        const y = centimetres / 100;
        const [a, b, c, d]: RoomPoseVector[] = [
            corner(x - 0.5, y, z - 0.5),
            corner(x + 0.5, y, z - 0.5),
            corner(x + 0.5, y, z + 0.5),
            corner(x - 0.5, y, z + 0.5)
        ];
        triangles.push([...a, ...b, ...c], [...a, ...c, ...d]);
    }
    return {triangles, walls: []};
}

/** 一间房是哪个现成场地：按预制体找不带源区域的那份模板（与放置地面的读法相同）。 */
export const dimensionSiteTemplate = (
    room: Pick<MapRoom, 'sourcePrefab'>,
    templates: readonly Pick<NativeRoomTemplate, 'id' | 'sourcePrefab' | 'sourceArea'>[]
) => (room.sourcePrefab ? templates.find(row => row.sourcePrefab === room.sourcePrefab && !row.sourceArea)?.id : undefined);

// 场地可落脚范围按需读：发布清单里有这份数据的场地读一次记下，没有的记 null。读失败不记，下次再读。
const siteGrounds = new Map<string, PlacementGround | null>(),
    reading = new Map<string, Promise<void>>(),
    siteListeners = createListeners();
let siteRevision = 0;
export const dimensionSiteFloorRevision = () => siteRevision;
export const subscribeDimensionSiteFloor = siteListeners.subscribe;

/** 读这些房间所属场地的可落脚范围（只读发布清单里有的）。 */
export async function loadDimensionSiteFloors(rooms: readonly Pick<MapRoom, 'sourcePrefab'>[], templates: readonly NativeRoomTemplate[]): Promise<void> {
    const ids = new Set(rooms.map(room => dimensionSiteTemplate(room, templates)).filter((id): id is string => !!id && !siteGrounds.has(id)));
    await Promise.all(
        [...ids].map(id => {
            let pending = reading.get(id);
            if (!pending) {
                pending = readOptionalPublicData<unknown>(dimensionSiteFloorPath(id))
                    .then(value => {
                        siteGrounds.set(id, value === null ? null : dimensionSiteGround(readDimensionSiteFloor(value)));
                        siteRevision++;
                        siteListeners.emit();
                    })
                    .finally(() => reading.delete(id));
                reading.set(id, pending);
            }
            return pending;
        })
    );
}
/** 判这间房落点用的场地可落脚范围：undefined 是还没读到，null 是这间房不是有数据的现成场地。 */
export function dimensionSiteFloor(room: Pick<MapRoom, 'sourcePrefab'>, templates: readonly NativeRoomTemplate[]): PlacementGround | null | undefined {
    const id = dimensionSiteTemplate(room, templates);
    return id ? siteGrounds.get(id) : null;
}
