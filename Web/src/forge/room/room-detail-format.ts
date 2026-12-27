// 房间明细（`data/maps/rooms/<id>-<修订>.json`）的发布形状：`room.items` 写成一张表，资产 id 只写一份、每件零件一行，
// 读的时候还原成原来的对象数组。发布工具只经 `compactRoomDetail` 写，网站和工具只经 `expandRoomDetail` 读。
// The published shape of a room detail: `room.items` is one table (each asset id once, one row per placed item); readers get the
// original object array back. Publishers write through compactRoomDetail only, every reader goes through expandRoomDetail.

type Vector = [number, number, number];
/** One placed item: the id is `<idPrefix>-surface-<n>` (n from 1), extra fields (e.g. `geometryTransform`) follow the transform. */
export interface RoomDetailItem {
    id: string;
    assetId: string;
    position: Vector;
    rotation: Vector;
    scale: Vector;
    [extra: string]: unknown;
}
/** A row: asset index, position, rotation, scale (10 numbers), then an object of the item's extra fields when it has any. */
type ItemRow = (number | Record<string, unknown>)[];
interface ItemTable {
    idPrefix: string;
    assets: string[];
    rows: ItemRow[];
}
type Room = Record<string, unknown>;

const itemId = (prefix: string, index: number) => `${prefix}-surface-${index + 1}`;
/** The same keys in the same order, with `from` replaced by `to` where it stood. */
const renamed = (object: Room, from: string, to: string, value: unknown) =>
    Object.fromEntries(Object.entries(object).map(([key, current]) => (key === from ? [to, value] : [key, current])));

export function compactRoomDetail(detail: {room: object}): Record<string, unknown> {
    const room = detail.room as Room,
        items = room.items as RoomDetailItem[],
        idPrefix = items.length ? items[0]!.id.slice(0, -'-surface-1'.length) : String(room.id),
        assets: string[] = [],
        index = new Map<string, number>();
    const rows = items.map(({id, assetId, position, rotation, scale, ...extra}, n) => {
        if (id !== itemId(idPrefix, n)) throw Error(`Room item id is not ${itemId(idPrefix, n)}: ${id}`);
        let asset = index.get(assetId);
        if (asset === undefined) index.set(assetId, (asset = assets.push(assetId) - 1));
        const row: ItemRow = [asset, ...position, ...rotation, ...scale];
        if (Object.keys(extra).length) row.push(extra);
        return row;
    });
    const table: ItemTable = {idPrefix, assets, rows};
    return {...detail, room: renamed(room, 'items', 'itemTable', table)};
}

export function expandRoomDetail<T>(value: T): T {
    const room = (value as {room?: Room}).room;
    const table = room?.itemTable as ItemTable | undefined;
    if (!room || !table) return value;
    const items = table.rows.map((row, n): RoomDetailItem => {
        const v = row as number[];
        return {
            id: itemId(table.idPrefix, n),
            assetId: table.assets[v[0]!]!,
            position: [v[1]!, v[2]!, v[3]!],
            rotation: [v[4]!, v[5]!, v[6]!],
            scale: [v[7]!, v[8]!, v[9]!],
            ...(row[10] as Record<string, unknown> | undefined)
        };
    });
    return {...value, room: renamed(room, 'itemTable', 'items', items)};
}
