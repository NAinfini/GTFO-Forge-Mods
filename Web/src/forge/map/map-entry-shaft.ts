/** 起始房间是没改过的原版房（又不是电梯井）时补上的原版电梯井。
 *
 *  游戏开局的楼层根必须带 `LG_FloorTransition` 与 `ElevatorShaftLanding`（降落、离座、开局补给笼与电梯撤离都挂在它上面）。
 *  零件拼成的房间（空白新建、复制来的原版房、社区房）当起始房间时自己顶替电梯格（`recipeStartRoom`，配方 `function: start`），
 *  不要井，也不要门洞。只有没改过的原版房要井：这里在编译前把起始房间所在建筑群的一口原版电梯井接在它的一个空门洞上，
 *  井当布局根放回原点，起始房间成为同区域第一间房。作者工程不变；电梯撤离就在这口井，降落位置没设时队伍在井里原位落地。 */
import {blankRoomSource, isBlankRoomResourceKey} from '../room/blank-room-design.ts';
import {emptyRoomArchive} from '../room/room-library-model.ts';
import {loadRoomSources, mergeRoomArchives} from '../room/room-library-sources.ts';
import {nativeMapRoom} from './map-room-library.ts';
import {entryNeedsShaft} from './map-placement.ts';
import {exitFits, layoutIssues, roomProfiles, roomRoot, tileAt} from './map-room-layout.ts';
import {roomConnectionIssues} from './map-room-topology.ts';
import type {MapProject, MapRoom, MapRoomConnection, NativeRoomTemplate} from './map-types.ts';

const complexOf = (prefab: string | undefined) => (prefab && isBlankRoomResourceKey(prefab) ? blankRoomSource : prefab)?.match(/Complex\/([^/]+)\//)?.[1];

/** 井接在哪：起始房间不要井（`entryNeedsShaft`）时 `shaft` 为 null、工程原样；否则工程里补一间只有
 *  原版 prefab 的井（布局检查够用，还没有房间库记录）。没有能接上的空门洞时返回 null。 */
export function entryShaftLayout(
    project: MapProject,
    templates: readonly NativeRoomTemplate[]
): {project: MapProject; shaft: NativeRoomTemplate | null} | null {
    const entry = project.rooms.find(room => room.id === project.entryRoomId);
    if (!entry?.tile || !entryNeedsShaft(entry, templates)) return {project, shaft: null};
    const layoutOf = (room: MapRoom) => project.zones.find(zone => zone.id === room.zoneId)?.layoutId,
        layout = layoutOf(entry),
        complex = complexOf(entry.sourcePrefab);
    const profileOf = roomProfiles(templates as NativeRoomTemplate[]);
    // 同建筑群的井在前：资源集按井选，房间与井同属一套资源。
    const shafts = templates
        .filter(row => row.kind === 'entry' && row.sourcePrefab)
        .sort((a, b) => Number(complexOf(b.sourcePrefab) === complex) - Number(complexOf(a.sourcePrefab) === complex));
    for (const template of shafts) {
        const shaft = {
            id: 'elevator-' + entry.id,
            name: template.name,
            zoneId: entry.zoneId,
            size: template.room?.size ?? [64, 8, 64],
            tags: [],
            items: [],
            enemySpawns: [],
            sourcePrefab: template.sourcePrefab
        } as MapRoom;
        for (const kind of ['none', 'weak'] as MapRoomConnection['kind'][])
            for (const {exit, fit} of exitFits(project, [entry], profileOf(shaft), profileOf, undefined, kind).fits) {
                // 井放回原点（原版电梯在楼层中央格），同一张布局里的房间一起平移。
                const [sx, , sz] = roomRoot(fit.tile);
                const rooms = project.rooms.map(room => {
                    if (!room.tile || layoutOf(room) !== layout) return room;
                    const [x, , z] = roomRoot(room.tile);
                    return {
                        ...room,
                        tile: tileAt(x - sx, z - sz, room.tile.rotation, room.tile),
                        ...(room.id === entry.id ? {connection: {fromRoomId: shaft.id, fromDoorwayId: fit.doorwayId, doorwayId: exit.doorway.id, kind}} : {})
                    };
                });
                const lowered: MapProject = {...project, rooms: [{...shaft, tile: {x: 0, z: 0, rotation: fit.rotation}}, ...rooms], entryRoomId: shaft.id};
                const touched = (ids: readonly string[]) => ids.includes(shaft.id) || ids.includes(entry.id);
                if (
                    !roomConnectionIssues(lowered, {complete: true}).some(issue => touched(issue.roomIds)) &&
                    !layoutIssues(lowered, profileOf).some(issue => touched(issue.roomIds))
                )
                    return {project: lowered, shaft: template};
            }
    }
    return null;
}

// ponytail: one room-source load per page/worker; reload when the published room catalog can change under a session.
let sources: ReturnType<typeof loadRoomSources> | undefined;
/** 导出用的工程：井换成房间库里的原版整间（与编辑器放原版房同一条 `nativeMapRoom`），记录并进工程的房间库。 */
export async function withEntryShaft(project: MapProject, templates: readonly NativeRoomTemplate[]): Promise<MapProject | null> {
    const layout = entryShaftLayout(project, templates);
    if (!layout?.shaft) return layout?.project ?? null;
    const placed = layout.project.rooms[0]!,
        {room, roomLibrary} = await nativeMapRoom(layout.shaft, placed.zoneId, await (sources ??= loadRoomSources()), {roomId: placed.id});
    return {
        ...layout.project,
        rooms: [{...room, id: placed.id, tile: placed.tile}, ...layout.project.rooms.slice(1)],
        roomLibrary: mergeRoomArchives(layout.project.roomLibrary ?? emptyRoomArchive(), roomLibrary)
    };
}
