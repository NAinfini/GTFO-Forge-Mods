import type {DragEvent} from 'react';
import type {MapState, MapSelection} from './state/map-state.ts';
import type {MapProject} from '../../forge/map/map-types.ts';
import type {NativeGameData} from '../../forge/map/map-native-types.ts';
import {addRandomBulkheadKey, moveFixedEnemy, moveFixedItem, moveRandomBulkheadKey} from '../../forge/map/map-fixed-placement.ts';
import {copyFixedEnemyInto, copyFixedItemInto} from '../../forge/map/map-object-copy.ts';
import type {FixedItemCatalogEntry} from '../../forge/map/map-fixed-placement.ts';
import {bulkheadKeyRowPrefix, randomItemRows, setRandomItem, setRandomSupply} from '../../forge/map/map-spawn-lists.ts';
import {deepCopyForgeJson, isRecord} from '../../forge/json.ts';
import {startDragPreview} from './canvas/map-drag-preview.ts';
import {t} from '../../shared/i18n/i18n.ts';

export const MAP_OBJECT_DRAG = 'application/x-forge-map-object';
/** Everything the author can pick up in 2D: fixed instances, random rules and door requirements. */
const mapObjectDragTypes = ['enemy', 'enemy-budget', 'fixed-item', 'random-item', 'key', 'power'] as const;
type MapObjectDragType = (typeof mapObjectDragTypes)[number];
export type MapObjectDrag = {type: MapObjectDragType; id: string; zoneId: string; roomId?: string};
export interface MapObjectTransferOptions {
    copy?: boolean;
    roomId?: string;
    position?: number[];
}

const text = (key: string, params?: Record<string, unknown>) => t('mapShell.' + key, params as never);
const newBudgetId = () => 'budget:' + crypto.randomUUID();

/** A payload crosses documents as text, so its shape is checked field by field: an array, a missing
 *  id or an unknown type must fail before any project is read, let alone changed. */
function parseMapObjectDrag(value: unknown): MapObjectDrag {
    if (!isRecord(value)) throw Error(t('mapCanvas.transferInvalid'));
    const {type, id, zoneId, roomId} = value;
    if (typeof type !== 'string' || !(mapObjectDragTypes as readonly string[]).includes(type)) throw Error(t('mapCanvas.transferInvalid'));
    if (typeof id !== 'string' || !id || typeof zoneId !== 'string' || !zoneId) throw Error(t('mapCanvas.transferInvalid'));
    if (roomId !== undefined && (typeof roomId !== 'string' || !roomId)) throw Error(t('mapCanvas.transferInvalid'));
    return {type: type as MapObjectDragType, id, zoneId, ...(roomId === undefined ? {} : {roomId})};
}
/** Ctrl / Cmd / Alt means copy; the drag cursor and the drop both read the same intent. */
export function mapObjectDropEffect(event: {ctrlKey: boolean; metaKey: boolean; altKey: boolean}): 'copy' | 'move' {
    return event.ctrlKey || event.metaKey || event.altKey ? 'copy' : 'move';
}
export function startMapObjectDrag(event: DragEvent, value: MapObjectDrag) {
    event.stopPropagation();
    event.dataTransfer.effectAllowed = 'copyMove';
    event.dataTransfer.setData(MAP_OBJECT_DRAG, JSON.stringify(value));
    startDragPreview(event);
}

/** The one transaction behind 2D drag-and-drop and the object menu. Every branch resolves and
 *  validates the whole transfer before it touches the project, so a rejected operation never
 *  removes the source object. Fixed objects land in the room named by `options.roomId` and take
 *  their position from `options.position`; the store confirms that position in 3D before it writes.
 *
 *  - `enemy` / `fixed-item`: move keeps the instance id and every real attribute; copy mints a new
 *    stable id and clones the attributes and position.
 *  - `enemy-budget`: one random rule is one independent row. A move deletes exactly that row from the
 *    source and inserts the same id in the target; a copy clones every attribute under a new id.
 *    Rows are never merged by type and fixed placements never change a count.
 *  - `random-item`: native supply uses and distribution weights merge into what the target already
 *    has; the source entry is cleared only after a successful move.
 *  - `key` / `power`: move only, door relation preserved, never across the door's layout. */
export function transferMapObject(
    project: MapProject,
    value: MapObjectDrag,
    zoneId: string,
    data: NativeGameData,
    items: readonly FixedItemCatalogEntry[],
    options: MapObjectTransferOptions = {}
): MapSelection {
    const copy = !!options.copy,
        position = options.position;
    const zone = project.zones.find(row => row.id === zoneId),
        source = project.zones.find(row => row.id === value.zoneId);
    if (!zone || !source) throw Error(t('mapCanvas.transferZoneMissing'));

    if (value.type === 'enemy' || value.type === 'fixed-item') {
        const owner = project.rooms.find(room =>
            value.type === 'enemy' ? room.enemySpawns.some(enemy => enemy.id === value.id) : room.fixedItems?.some(item => item.id === value.id)
        );
        if (!owner || owner.zoneId !== source.id || (value.roomId !== undefined && value.roomId !== owner.id)) throw Error(text('transferMissing'));
        const target = options.roomId
            ? project.rooms.find(room => room.id === options.roomId && room.zoneId === zone.id)
            : (project.rooms.find(room => room.zoneId === zone.id && room.id !== project.entryRoomId) ?? project.rooms.find(room => room.zoneId === zone.id));
        if (!target) throw Error(t('mapCanvas.transferRoomMissing'));
        if (value.type === 'enemy') {
            const spawn = owner.enemySpawns.find(row => row.id === value.id)!;
            const point = position ?? spawn.position;
            if (!copy) {
                moveFixedEnemy(project, value.id, target.id, point);
                return {type: 'enemy', id: value.id, roomId: target.id};
            }
            const created = copyFixedEnemyInto(project, owner.id, spawn.id);
            if (!created) throw Error(text('transferMissing'));
            moveFixedEnemy(project, created.id, target.id, point);
            return {...created, roomId: target.id};
        }
        const item = owner.fixedItems!.find(row => row.id === value.id)!;
        const point = position ?? item.position;
        if (copy) {
            const created = copyFixedItemInto(project, owner.id, item.id);
            if (!created) throw Error(t('mapCanvas.transferCopyRequirement'));
            moveFixedItem(project, created.id, target.id, point);
            return {...created, roomId: target.id};
        }
        if (item.kind === 'door-key' && source.layoutId !== zone.layoutId) throw Error(t('mapCanvas.transferDoorKeyLayout'));
        moveFixedItem(project, value.id, target.id, point);
        return {type: 'fixed-item', id: value.id, roomId: target.id};
    }

    if (value.type === 'enemy-budget') {
        // One rule is one independent row: nothing here reads the zone's other rows or its fixed
        // placements, so a transfer can never merge two rules or invent a random remainder.
        const index = source.enemies.findIndex(row => row.id === value.id);
        if (index < 0) throw Error(text('transferMissing'));
        const budget = source.enemies[index];
        if (copy) {
            const clone = deepCopyForgeJson(budget);
            clone.id = newBudgetId();
            // In the same zone the copy sits right after the rule it came from, so the author sees
            // the new icon beside its source instead of at the end of the zone.
            if (source.id === zone.id) source.enemies.splice(index + 1, 0, clone);
            else zone.enemies.push(clone);
            return {type: 'enemy-budget', id: clone.id, zoneId};
        }
        if (source.id === zone.id) return {type: 'enemy-budget', id: budget.id, zoneId};
        // A cross-zone move carries the row itself: exact delete from the source, same id in the
        // target. The source keeps no ghost row and the target gets no second rule for the type.
        source.enemies.splice(index, 1);
        zone.enemies.push(budget);
        return {type: 'enemy-budget', id: budget.id, zoneId};
    }

    if (value.type === 'key' || value.type === 'power') {
        const owner =
            value.type === 'key' ? project.pickups.find(row => row.id === value.id) : (project.doors.find(row => row.id === value.id)?.power ?? undefined);
        if (!owner || !owner.candidateZoneIds.includes(source.id)) throw Error(text('transferMissing'));
        if (copy) throw Error(t('mapCanvas.transferCopyRequirement'));
        if (source.id === zone.id) return {type: value.type, id: value.id, zoneId};
        // Native key/cell placement lists address one layout. Crossing that boundary would target
        // an unrelated zone number at runtime, so keep the authoring operation explicit.
        if (source.layoutId !== zone.layoutId) throw Error(t('mapCanvas.transferKeyLayout'));
        owner.candidateZoneIds = [...new Set(owner.candidateZoneIds.map(id => (id === source.id ? zone.id : id)))];
        return {type: value.type, id: value.id, zoneId};
    }

    const row = randomItemRows(project, source, data).find(entry => entry.id === value.id);
    if (!row) throw Error(text('transferMissing'));
    if (!copy && source.id === zone.id) return {type: 'random-item', id: row.id, zoneId};
    if (row.kind === 'bulkhead-key') {
        // 一把钥匙是一个钥匙组：挪动改它的候选区域（跨层时换层并换身份），复制是在目标区域另加一把。
        const keyId = row.id.slice(bulkheadKeyRowPrefix.length);
        return {
            type: 'random-item',
            id: bulkheadKeyRowPrefix + (copy ? addRandomBulkheadKey(project, zone.id) : moveRandomBulkheadKey(project, keyId, zone.id)),
            zoneId
        };
    }
    if (row.kind === 'supply') {
        const existing = randomItemRows(project, zone, data).find(entry => entry.kind === 'supply' && entry.itemId === row.itemId);
        setRandomSupply(project, zoneId, row.itemId, (existing?.quantity ?? 0) + row.quantity, data);
        if (!copy) setRandomSupply(project, source.id, row.itemId, 0, data);
        return {type: 'random-item', id: row.id, zoneId};
    }
    const item = items.find(entry => entry.itemId === row.itemId);
    if (!item) throw Error(t('mapCanvas.transferMissingItem'));
    const peers = randomItemRows(project, zone, data).filter(entry => entry.field === row.field);
    // One distribution per native pickup category: keep the target's request count and other
    // items, and merge the weight of the item that is being transferred.
    setRandomItem(
        project,
        zoneId,
        item,
        peers[0]?.total ?? row.total ?? 0,
        (peers.find(entry => entry.itemId === row.itemId)?.quantity ?? 0) + row.quantity,
        data,
        row.field
    );
    if (!copy) setRandomItem(project, source.id, item, row.total ?? 0, 0, data, row.field);
    return {type: 'random-item', id: row.id, zoneId};
}

/** A drop only validates the payload: the store owns the draft guard, the single undo entry and the
 *  3D placement confirmation for fixed objects. The event is consumed here so one drop runs once. */
export function dropMapObject(event: DragEvent, store: MapState, zoneId: string, data: NativeGameData | null, roomId?: string): void {
    if (!event.dataTransfer.types.includes(MAP_OBJECT_DRAG)) return;
    event.preventDefault();
    event.stopPropagation();
    if (!data) {
        store.report(Error(t('mapCanvas.transferLoading')));
        return;
    }
    let value: MapObjectDrag;
    try {
        value = parseMapObjectDrag(JSON.parse(event.dataTransfer.getData(MAP_OBJECT_DRAG)));
    } catch {
        store.report(Error(t('mapCanvas.transferInvalid')));
        return;
    }
    void store.transferObject(value, zoneId, data, {copy: mapObjectDropEffect(event) === 'copy', roomId}).catch(error => store.report(error));
}
