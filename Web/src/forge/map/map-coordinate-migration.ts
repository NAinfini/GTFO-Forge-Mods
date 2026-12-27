import {isRecord} from '../json.ts';
import {nativeRoomCatalog} from './map-catalog.ts';
import {nativeRoomCenters} from './map-room-locators.ts';
import {convertRoomPoses, toGameFrame} from './map-view-frame.ts';
import {issue, mapProjectReadError} from './map-issues.ts';
import type {MapProject} from './map-types.ts';
import type {RoomPoseVector} from './room-pose.ts';
import {roomRecordPrefab} from '../room/blank-room-recipe.ts';
import {isBlankRoomResourceKey} from '../room/blank-room-design.ts';
import {roomIdentity, type RoomLibraryArchive} from '../room/room-library-model.ts';

const origin: RoomPoseVector = [0, 0, 0];

/** 旧工程里房间局部位姿存的是视图帧（以房间中心为原点、X 镜像，朝向是弧度，转动是 XYZ 欧拉弧度）；现在存游戏坐标
 *  （预制体根 Unity 局部，米；朝向与转动是 Unity 度数），工程带 `coordinates: 'game'`。这里是旧帧唯一还活着的地方：
 *  读档与导入时把没有这个标记的工程换一次。所有者确认旧文档都已迁完后，整个文件与它的调用一起删掉。
 *  房间中心与视图摆房间、导出定位用同一条规则（`map-room-locators.ts`），读原生房间目录 `data/maps/rooms.json`。 */
export const gameCoordinates = 'game';

/** 一份文档（Rundown 或单个工程；存着的文字或读出来的对象）里是否还有没迁的工程。文字按次数比：每个工程各写一次
 *  `enemyBudgetVersion`，迁过的再各写一次标记。 */
export function needsCoordinateMigration(value: unknown): boolean {
    if (typeof value === 'string') return value.split('"enemyBudgetVersion"').length > value.split('"coordinates":"' + gameCoordinates + '"').length;
    if (!isRecord(value)) return false;
    if (Array.isArray(value.expeditions)) return value.expeditions.some(entry => isRecord(entry) && needsCoordinateMigration(entry.project));
    return Array.isArray(value.rooms) && value.coordinates !== gameCoordinates;
}
/** 读一份可能没迁的文档前，先备好迁移要读的房间目录（同步读档时要用）；文档都迁过了就不读。 */
export async function prepareCoordinateMigration(value: unknown, signal?: AbortSignal): Promise<void> {
    if (needsCoordinateMigration(value)) await nativeRoomCatalog.load(signal);
}

/** 迁移要的房间定义：文档自带的房间清单（作者房间）；原版房间不进清单，从原版目录按引用 id 查。 */
export type CoordinateRoomLibrary = Pick<RoomLibraryArchive, 'rooms'> | undefined;
const nativeRoomPrefix = 'forge.native.room:';

/** 每间房的中心：来源 prefab 取房间自己已挂上的（打开时 RoomResolver.open 挂），没挂的按引用找——原版房间查原版目录，
 *  作者房间查文档自带的清单。拼搭房（`Assets/Forge/Rooms/`）与没有原版来源的零件清单房以预制体根为原点；原版 prefab 必须
 *  在目录里有足迹中心。哪间房取不到就点名拒绝（`room_center_missing`），不猜原点。 */
function migrationCenters(project: MapProject, library: CoordinateRoomLibrary): (roomId: string | undefined) => RoomPoseVector {
    const catalog = nativeRoomCatalog.get(),
        templates = [...catalog.templates, ...catalog.subrooms],
        centers = nativeRoomCenters(templates),
        records = new Map((library?.rooms ?? []).map(record => [roomIdentity(record.reference), record]));
    const missing = (room: string, prefab: string) => mapProjectReadError([issue('room_center_missing', 'rooms', {room, prefab}, [], [room])]);
    const byRoom = new Map(
        project.rooms.map(room => {
            const name = room.name || room.id,
                reference = room.reference;
            let prefab = room.sourcePrefab;
            if (!prefab && reference?.id.startsWith(nativeRoomPrefix)) {
                prefab = templates.find(row => nativeRoomPrefix + row.id === reference.id)?.sourcePrefab;
                if (!prefab) throw missing(name, reference.id);
            } else if (!prefab) {
                const record = reference && records.get(roomIdentity(reference));
                if (!record) throw missing(name, reference ? roomIdentity(reference) : '');
                prefab = roomRecordPrefab(record);
            }
            if (!prefab || isBlankRoomResourceKey(prefab)) return [room.id, origin] as const;
            const center = centers.get(prefab);
            if (!center) throw missing(name, prefab);
            return [room.id, center] as const;
        })
    );
    return roomId => {
        const center = roomId !== undefined && byRoom.get(roomId);
        if (!center) throw missing(String(roomId), '');
        return center;
    };
}

/** 没有标记的工程换成游戏坐标并写上标记；已迁的原样返回。只改形状，不核内容（核对在之后）。`library` 是解析作者房间的清单，
 *  默认取工程自带的。 */
export function migrateProjectCoordinates<T>(project: T, library?: CoordinateRoomLibrary): T {
    if (!isRecord(project) || project.coordinates === gameCoordinates || !Array.isArray(project.rooms)) return project;
    const value = project as unknown as MapProject,
        centerOf = migrationCenters(value, library ?? value.roomLibrary);
    return {...convertRoomPoses(value, toGameFrame, centerOf), coordinates: gameCoordinates} as T;
}

/** 整份文档（Rundown 或单关工程）里没迁的工程各迁一次；Rundown 的房间清单在文档这一层。 */
export function migrateDocumentCoordinates<T>(document: T, library?: CoordinateRoomLibrary): T {
    if (!isRecord(document) || !Array.isArray(document.expeditions)) return migrateProjectCoordinates(document, library);
    const shared = library ?? (document.roomLibrary as CoordinateRoomLibrary);
    const expeditions = document.expeditions.map(entry => (isRecord(entry) ? {...entry, project: migrateProjectCoordinates(entry.project, shared)} : entry));
    return expeditions.every((entry, index) => isRecord(entry) && entry.project === (document.expeditions as unknown[] as {project: unknown}[])[index]!.project)
        ? document
        : ({...document, expeditions} as T);
}
