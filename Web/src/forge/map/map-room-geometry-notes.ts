import {isBlankRoomResourceKey} from '../room/blank-room-design.ts';
import type {MapProject} from './map-types.ts';

/** 按房间分别说明游戏怎么生成：没改动的原版房间照原版生成；改过的房间按作者的零件清单构建。 */
export function roomGeometryNoteKeys(project: Pick<MapProject, 'rooms'>): ('mapRules.geometryPreview' | 'roomEditorPage.blankNativeWarning')[] {
    const authored = project.rooms.filter(room => isBlankRoomResourceKey(room.sourcePrefab)).length;
    return [
        ...(authored < project.rooms.length ? ['mapRules.geometryPreview' as const] : []),
        ...(authored > 0 ? ['roomEditorPage.blankNativeWarning' as const] : [])
    ];
}
