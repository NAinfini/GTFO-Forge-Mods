import type {MapProject} from '../../forge/map/map-types.ts';
import {t} from '../i18n/i18n.ts';

/** 预览只复制房间自身的几何。边界墙、门与通道由共享边界解析器按真实连接口绘制。 */
function roomPreviewGeometry(project: Partial<MapProject> & {rooms: MapProject['rooms']}) {
    return project.rooms.map(room => {
        if (!room.items) throw Error(t('contentPack.roomSource.invalid'));
        return {...room, items: [...room.items]};
    });
}

/** 保留异步入口给缩略图与区域预览；不再向房间中心塞入虚构门模型。 */
export async function loadRoomPreviewGeometry(project: Partial<MapProject> & {rooms: MapProject['rooms']}) {
    return roomPreviewGeometry(project);
}
