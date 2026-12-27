import type {MapProject, MapRoom, MapDimensionLanding, NativeRoomTemplate} from './map-types.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {isFiniteNumber} from '../json.ts';
import {groundPoint, groundPointNear, fixedGroundProblem, pillarLanding, placementGround, rememberPlacementGround} from './map-placement-ground.ts';
import {dimensionSiteFloor, loadDimensionSiteFloors} from './map-dimension-site-floor.ts';
import {loadPlacementGround, type PlacementAssetReader} from './map-placement-ground-loader.ts';
import {materializeMapRoom} from './map-room-references.ts';
import type {MapModelSource} from './map-catalog.ts';

/** Native player slots: FixedPlacement.MaximumLandingSlots (Placement/FixedPlacementContract.cs).
 * Shared by authoring, validation and export; these are slot addresses, not a balance limit. */
export const dimensionLandingSlots = 4;
/** 主维度（现实）的落点组：开局每位玩家离座后站的点（导出进 `entry-landing.forge`，见 `map-entry-landing.ts`）；
 *  其余维度的落点组是传送进那个维度时的站位。两者同一份房间数据、同一套界面与落脚判定。 */
export const mainLandingDimension = '';
/** 房间的落点组：维度 id，主维度为 `mainLandingDimension`；房间或它的区域找不到时为 null。 */
export function landingDimensionId(project: Pick<MapProject, 'rooms' | 'zones' | 'native'>, roomId: string): string | null {
    const room = project.rooms.find(row => row.id === roomId),
        zone = project.zones.find(row => row.id === room?.zoneId);
    if (!zone) return null;
    return project.native?.layouts.find(row => row.id === zone.layoutId)?.dimensionId ?? mainLandingDimension;
}
export function dimensionLandingRows(project: Pick<MapProject, 'rooms' | 'zones' | 'native'>, dimensionId: string) {
    return project.rooms
        .filter(room => landingDimensionId(project, room.id) === dimensionId)
        .flatMap(room => (room.dimensionLandings ?? []).map(landing => ({room, landing})));
}
export function landingTitle(landing: MapDimensionLanding): string {
    return landing.name ?? t('mapInspector.landings.player', {n: landing.slot + 1});
}
/** 游戏会不会接受传送到这个落点（TryWarpTo 只把玩家送到区域里能落脚的地方；开局点同一口径）。检查器、向导、问题面板和导出共用这一个判定：
 *  有可落脚数据的现成场地按场地的 1 m 落脚柱判（`pillarLanding`），其余房间按房间地面判（`fixedGroundProblem`）。
 *  `site` 说明按哪一种判的；`nearest` 是吸附去的点（场地是最近的可落脚点，房间是最近的地面）。还没有可判的数据时为 null。 */
export function landingFloor(
    room: MapRoom,
    position: readonly number[],
    templates: readonly NativeRoomTemplate[]
): {valid: boolean; site: boolean; nearest: [number, number, number] | null} | null {
    const site = dimensionSiteFloor(room, templates);
    if (site) return {...pillarLanding(site, position), site: true};
    if (site === undefined) return null;
    const ground = placementGround(room);
    if (!ground) return null;
    if (!fixedGroundProblem(room, position)) return {valid: true, site: false, nearest: null};
    // 吸附往下落：先找正下方的地面，再找不高于这个点的最近空地，免得高处的点被吸到电梯井这类构件的顶盖上；
    // 下面一处地面都没有才找最近的空地。地面上一个空位都没有时 nearest 为 null：只报问题，不给吸附点。
    const [x, y, z] = position as [number, number, number];
    return {
        valid: false,
        site: false,
        nearest: groundPoint(room, ground, x, z, y, true) ?? groundPointNear(ground, 0, position, true) ?? groundPointNear(ground, 0, position)
    };
}
/** 判落点要的地面先读进来：问题面板与导出跑在后台线程里，读不到页面上记下的地面，所以在那里各自读一遍。
 *  现成场地读场地可落脚数据，其余有落点的房间读房间地面。读不出时抛错：导出因此拒绝（判不了的落点不放行），
 *  问题面板那边整批不判，与检查器读不到地面时同一口径。 */
export async function loadLandingFloors(
    project: Pick<MapProject, 'rooms' | 'roomLibrary'>,
    templates: readonly NativeRoomTemplate[],
    models: readonly MapModelSource[],
    readAsset?: PlacementAssetReader
): Promise<void> {
    const rooms = project.rooms.filter(room => room.dimensionLandings?.length);
    await loadDimensionSiteFloors(rooms, templates);
    await Promise.all(
        rooms
            .filter(room => dimensionSiteFloor(room, templates) === null && !placementGround(room))
            // 读出的地面也按存档里那份房间记一份，`landingFloor` 拿到的是哪一份都认得。
            .map(async room =>
                rememberPlacementGround(room, await loadPlacementGround(materializeMapRoom(room, project.roomLibrary!), templates, models, readAsset))
            )
    );
}
export function landingRoomAccepts(project: MapProject, roomId: string, slot: number, id?: string): boolean {
    const dimension = landingDimensionId(project, roomId);
    return (
        dimension !== null &&
        Number.isInteger(slot) &&
        slot >= 0 &&
        slot < dimensionLandingSlots &&
        !dimensionLandingRows(project, dimension).some(row => row.landing.id !== id && row.landing.slot === slot)
    );
}
export function addDimensionLanding(project: MapProject, roomId: string, slot: number): string {
    if (!landingRoomAccepts(project, roomId, slot)) throw Error(t('mapInspector.landings.unavailable'));
    const room = project.rooms.find(row => row.id === roomId)!;
    const landing: MapDimensionLanding = {id: 'landing:' + crypto.randomUUID(), slot, position: [0, 0, 0], yaw: 0};
    // 开局落点二选一：给玩家放点就是选了「每人落点」，整队降落位置随之不再存在。
    if (landingDimensionId(project, roomId) === mainLandingDimension) delete project.entryLanding;
    (room.dimensionLandings ??= []).push(landing);
    return landing.id;
}
export function moveDimensionLanding(project: MapProject, id: string, roomId: string, position: number[]): void {
    const owner = project.rooms.find(row => row.dimensionLandings?.some(point => point.id === id));
    const landing = owner?.dimensionLandings?.find(point => point.id === id),
        room = project.rooms.find(row => row.id === roomId);
    if (!owner || !landing || !room || !landingRoomAccepts(project, roomId, landing.slot, id)) throw Error(t('mapInspector.landings.unavailable'));
    if (position.length !== 3 || !position.every(value => isFiniteNumber(value))) throw Error(t('mapInspector.numberRequired'));
    landing.position = [position[0], position[1], position[2]];
    if (owner !== room) {
        owner.dimensionLandings = owner.dimensionLandings!.filter(row => row.id !== id);
        (room.dimensionLandings ??= []).push(landing);
    }
}
export function removeDimensionLanding(project: MapProject, id: string): MapRoom | undefined {
    const room = project.rooms.find(row => row.dimensionLandings?.some(point => point.id === id));
    if (room) room.dimensionLandings = room.dimensionLandings!.filter(row => row.id !== id);
    return room;
}
