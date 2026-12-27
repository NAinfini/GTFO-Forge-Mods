import {t as englishErrorText} from '../i18n/i18n.ts';
import {assertForgeJson, freezeForgeJson, isRecord} from '../../forge/json.ts';
import {expandRoomDetail} from '../../forge/room/room-detail-format.ts';
import {readPublicData} from '../../forge/public-data.ts';
import {assetPaths} from '../../forge/asset-paths.ts';
import {registerNativeRoomSlots} from '../../forge/room/native-room-slots.ts';

export interface NativeRoomDetailTarget {
    id: string;
    geometryHash: string;
    detail?: string;
    sourcePrefab?: string;
    coverage?: {footprint?: {center?: readonly number[]}};
    room?: {items?: readonly unknown[]};
}
interface NativeRoomDetail {
    id: string;
    geometryHash: string;
    room: Record<string, unknown> & {items: unknown[]};
}

// 原版房间目录只带摘要；房间明细（物件列表）按需取，同一个模板并发请求只发一次。
// The native room catalogue carries summaries; a room's detail is fetched on demand, once per concurrent request.
function parseDetail(published: unknown, template: NativeRoomDetailTarget): NativeRoomDetail {
    assertForgeJson(published, 'native room detail');
    const value = expandRoomDetail(published);
    if (
        !isRecord(value) ||
        value.id !== template.id ||
        value.geometryHash !== template.geometryHash ||
        !isRecord(value.room) ||
        !Array.isArray(value.room.items)
    ) {
        throw Error(englishErrorText('authoringMessages.englisherrors.roomDetail'));
    }
    return {id: value.id, geometryHash: value.geometryHash, room: {...value.room, items: freezeForgeJson(value.room.items)}};
}

export async function loadNativeRoom<T extends NativeRoomDetailTarget>(template: T): Promise<T> {
    if (template.room?.items) return template;
    const detailPath = template.detail;
    if (!detailPath || !detailPath.startsWith(assetPaths.maps + '/rooms/') || !/^[A-Za-z0-9._-]+\.json$/.test(detailPath.slice(assetPaths.maps.length + 7)))
        throw Error(englishErrorText('authoringMessages.englisherrors.roomDetail'));
    const raw = await readPublicData(detailPath),
        detail = parseDetail(raw, template);
    // 房间自带的摆放位随明细一起到：登记后地图与房间工坊同步可读。
    if (template.sourcePrefab && isRecord(raw) && isRecord(raw.descriptor) && Array.isArray(raw.descriptor.placements)) {
        const center = template.coverage?.footprint?.center;
        registerNativeRoomSlots(template.sourcePrefab, raw.descriptor.placements, center?.length === 2 ? [center[0]!, 0, center[1]!] : [0, 0, 0]);
    }
    return {...template, room: detail.room};
}
