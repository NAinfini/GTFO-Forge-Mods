import {emptyBlankRoomDesign, type BlankRoomDesign} from './blank-room-design.ts';
import {laySegment, type BlankRoomSegment} from './blank-room-tools.ts';
import square8 from './prefabs/square-8x8.json' with {type: 'json'};
import rect16x8 from './prefabs/rect-16x8.json' with {type: 'json'};
import square24 from './prefabs/square-24x24.json' with {type: 'json'};
import rect32x16 from './prefabs/rect-32x16.json' with {type: 'json'};
import square32 from './prefabs/square-32x32.json' with {type: 'json'};
import rect64x16 from './prefabs/rect-64x16.json' with {type: 'json'};
import rect64x32 from './prefabs/rect-64x32.json' with {type: 'json'};
import square64 from './prefabs/square-64x64.json' with {type: 'json'};

// 预制件：方形、长方形各一段，带一扇门。新建房间时用铺段工具铺成零件表，复制成作者自己的房间，之后逐件改；
// 预制件本身只是铺段参数。之后它们会作为房间作品放进社区，作者从社区拿；这里是仓库里的原稿。

interface RoomPrefabRecord {
    id: string;
    segment: BlankRoomSegment;
}
export interface RoomPrefab extends RoomPrefabRecord {
    /** 「宽×长」，米。 */
    label: string;
    width: number;
    length: number;
}
export type RoomPrefabId = string;

// 按长边、再按宽排；最大的一间正好占满一格 64×64（合同 §3.2 I-ROOM-BUILD 的铺段上限）。
const records = [square8, rect16x8, square24, rect32x16, square32, rect64x16, rect64x32, square64] as readonly RoomPrefabRecord[];
export const roomPrefabs: readonly RoomPrefab[] = records.map(row => ({
    ...row,
    width: row.segment.width,
    length: row.segment.length,
    label: `${row.segment.width}×${row.segment.length}`
}));
/** The prefab's pieces, laid fresh each time. */
export function roomPrefabDesign(prefab: RoomPrefabRecord): BlankRoomDesign {
    return laySegment(emptyBlankRoomDesign(), prefab.segment);
}
