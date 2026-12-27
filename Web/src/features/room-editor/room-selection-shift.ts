import type {ResourceTransform} from '../../forge/resource-contracts.ts';
import {editBlankRoomDesign} from '../../forge/room/blank-room-document.ts';
import type {RoomDocument} from '../../forge/room/room-library-model.ts';

// 一批对象整体平移：多选或成组时，右栏的「整体位置」。位置是这批对象原点的中心；填一个新的中心，每件按同一个差平移，相对位置和朝向不变。
// 拖动「移到这里」和这里的数值输入共用同一份平移。

export interface Movers {
    pieces: readonly string[];
    decorations: readonly string[];
}

export const moverCount = (movers: Movers) => movers.pieces.length + movers.decorations.length;

/** 房间坐标里这批对象原点的中心。 */
export function moversCentre(
    document: RoomDocument,
    movers: Movers,
    live?: ReadonlyMap<string, ResourceTransform> | null,
    decorationKey: (id: string) => string = id => id
): [number, number, number] | null {
    const points: number[][] = [];
    const pieces = new Map((document.build?.parts ?? []).map(piece => [piece.id, piece]));
    for (const id of movers.pieces) {
        const piece = pieces.get(id);
        if (piece) points.push([...(live?.get(id)?.position ?? piece.position)]);
    }
    const decorations = new Map((document.modelAttachments ?? []).map(row => [row.id, row]));
    for (const id of movers.decorations) {
        const row = decorations.get(id);
        if (row) points.push([...(live?.get(decorationKey(id))?.position ?? row.transform.position)]);
    }
    if (!points.length) return null;
    return [0, 1, 2].map(axis => points.reduce((sum, point) => sum + point[axis]!, 0) / points.length) as [number, number, number];
}

/** 把这批对象整体平移 `offset` 米，一次编辑。 */
export function shiftMovers(document: RoomDocument, movers: Movers, offset: readonly [number, number, number]): RoomDocument {
    let next = document;
    const shift = (position: readonly number[]) => position.map((value, axis) => Math.fround(value + offset[axis]!)) as [number, number, number];
    if (movers.decorations.length) {
        const ids = new Set(movers.decorations);
        next = {
            ...next,
            modelAttachments: (next.modelAttachments ?? []).map(row =>
                ids.has(row.id) ? {...row, transform: {...row.transform, position: shift(row.transform.position)}} : row
            )
        };
    }
    if (movers.pieces.length) {
        const ids = new Set(movers.pieces);
        next = editBlankRoomDesign(next, value => {
            for (const row of value.parts) if (ids.has(row.id)) row.position = shift(row.position);
        }).document;
    }
    return next;
}
