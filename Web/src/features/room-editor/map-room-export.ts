import {mapRoomBuildExport, type RoomExportLevel} from '../../forge/map/map-room-build-export.ts';
import {roomIdentity, type RoomLibraryArchive} from '../../forge/room/room-library-model.ts';
import {collectRoomFurnishingFiles, roomAttachmentPlacedModel, type FurnishedRoom, type MapPlacedModel} from '../../forge/map/map-placed-model.ts';

/** 地图里每个房间的模型（软装）——自己做的、社区的都一样——按房间作品成一份软装清单（FORGE-FRAMEWORK §3.2 I-RESOLVE、I-ROOM-BUILD，M15、M27）。 */
export function furnishedRooms(level: Pick<RoomExportLevel, 'project' | 'rooms'>, archive: RoomLibraryArchive | undefined): FurnishedRoom[] {
    const rooms: FurnishedRoom[] = [];
    for (const room of level.project.rooms) {
        const record = room.reference && archive?.rooms.find(row => roomIdentity(row.reference) === roomIdentity(room.reference!));
        if (!record?.document.modelAttachments?.length || !level.rooms.get(room.id)) continue;
        rooms.push({roomId: room.id, work: {id: record.reference.id, name: record.document.name}, attachments: record.document.modelAttachments});
    }
    return rooms;
}
/** 软装用到的导入模型文件仍按摆放模型收集（包写入器从 `modelLevels` 收集）；空白房间与改过的原版房间写配方文件，软装写软装清单文件。 */
export async function mapRoomExport<L extends RoomExportLevel>(levels: readonly L[], archive: RoomLibraryArchive | undefined) {
    const furnished = levels.map(level => ({level, rooms: furnishedRooms(level, archive)}));
    const modelLevels = furnished.map(({level, rooms}) => {
        const models: MapPlacedModel[] = rooms.flatMap(room =>
            room.attachments.map(attachment => roomAttachmentPlacedModel(room.roomId, room.work.name, room.roomId, attachment))
        );
        return models.length ? ({...level, project: {...level.project, placedModels: [...(level.project.placedModels ?? []), ...models]}} as L) : level;
    });
    return {
        modelLevels,
        files: {
            ...mapRoomBuildExport(levels, archive),
            ...(await collectRoomFurnishingFiles(furnished.map(({level, rooms}) => ({reference: level.reference, rooms: level.rooms, furnished: rooms}))))
        }
    };
}
