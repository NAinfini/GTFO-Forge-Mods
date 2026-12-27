/**
 * 「在哪用到」：本机 Rundown 里引用了这把枪 / 这间房 / 这个敌人变体的位置（纯查询 + 一个读取入口）。
 *
 * 只认 Rundown 文档里写下的真实引用，不按名字猜：
 * - 武器：`rundown.weapons` 里 `{kind:'workshop',documentKey}` 与工坊文档键逐字相等。
 * - 房间：关卡的 `project.rooms[].reference.id` 与房间的资源 id 相等。
 * - 行为：关卡工程的行为库里有这份文档（资源 id 就是文档 id），并且有挂载指向它；数的是挂了几个对象。
 * - 敌人：关卡工程里有这份草稿写出的 Enemy 块（`generated:Enemy:<草稿 id>`，由「放进关卡」写入），
 *   区域预算行的 `typeId` 指向它的算作刷在该区域。
 */
import {t} from '../../shared/i18n/i18n.ts';
import {zoneTitle} from '../../forge/map/map-zone-alias.ts';
import {AUTHORED_ENEMY_BLOCK_PREFIX} from '../../forge/enemy/enemy-native-blocks.ts';
import {enemyBudgetTargetKey} from '../../forge/map/map-enemy-mounts.ts';
import {expeditionSlot} from '../../forge/map/map-rundown.ts';
import {mapConsumableItemIds} from '../../forge/map/map-item-references.ts';
import {equipmentProjectSchema, isConsumableProject} from '../../forge/equipment/workshop-data.ts';
import {localWorkshopDocumentId} from '../../forge/rundown-equipment-reference.ts';
import {isRecord} from '../../forge/json.ts';
import type {LocalRecord} from '../../shared/storage/local-records.ts';
import {mapLocationUrl} from '../../forge/page-routes.ts';
import type {MapProject} from '../../forge/map/map-types.ts';
import type {MapRundown} from '../../forge/map/map-document.ts';

export type UseTarget =
    | {
          kind: 'weapon';
          documentKey: string;
          /** Verified Item-backed work address, never an equipment template id. */ itemBlockId?: number;
          sharedItemId?: boolean;
      }
    | {kind: 'room'; referenceId: string}
    | {kind: 'enemy'; draftId: string}
    | {kind: 'behavior'; documentId: string}
    | {kind: 'model'; referenceId: string};

export type UsePlace = 'loadout' | 'level';

export interface UseHit {
    rundownKey: string;
    rundownName: string;
    place: UsePlace;
    /** 关卡自己的名字；装备栏为空串。 */
    name: string;
    /** 关卡槽位（A1、B2…）；没有 tier 的关卡为空串。 */
    slot: string;
    /** 房间：这一关里的实例数；敌人：刷它的区域名；行为：挂了几个对象；武器：空。 */
    count?: number;
    mounts?: number;
    /** 放了几件这个模型作品。 */
    placed?: number;
    zones?: string[];
    href: string;
    equipmentUse?: 'sentry' | 'fixed-item' | 'item-reference' | 'system-item';
    objectName?: string;
    roomName?: string;
    sharedItemId?: boolean;
}

interface RundownRow {
    key: string;
    name: string;
    rundown: MapRundown;
}

function roomCount(project: MapProject, referenceId: string) {
    return project.rooms.filter(room => room.reference?.id === referenceId).length;
}

function enemyZones(project: MapProject, draftId: string): string[] | null {
    const blockId = AUTHORED_ENEMY_BLOCK_PREFIX + draftId;
    const placed = (project.native?.blocks ?? []).some(block => block.id === blockId);
    if (!placed) return null;
    const key = enemyBudgetTargetKey({$ref: 'block', id: blockId});
    return project.zones.filter(zone => zone.enemies.some(row => enemyBudgetTargetKey(row.typeId) === key)).map(zone => zoneTitle(project, zone.id));
}

/** 关卡里直接放置的这件模型作品（任何版本）。 */
function placedModelCount(project: MapProject, referenceId: string): number {
    return [...(project.placedModels ?? []), ...(project.placedModelRules ?? [])].filter(
        row => row.source?.kind === 'composed' && row.source.reference.id === referenceId
    ).length;
}

function behaviorMounts(project: MapProject, documentId: string): number {
    const references = new Set((project.behaviors?.references ?? []).filter(row => row.behavior === documentId).map(row => row.id));
    return references.size ? (project.mounts ?? []).filter(row => references.has(row.behavior)).length : 0;
}

/** A placement names an Item block; the loadout and sentry lock name the exact document. These are separate uses. */
function equipmentUses(
    project: MapProject,
    target: Extract<UseTarget, {kind: 'weapon'}>,
    level: UseHit,
    itemSelected: boolean,
    expeditionId: string
): UseHit[] {
    const hits: UseHit[] = [];
    for (const object of project.systemObjects ?? []) {
        const reference = object.tool?.reference;
        if (object.kind === 'sentry' && reference?.documentKey === target.documentKey) {
            const room = project.rooms.find(row => row.id === object.roomId);
            hits.push({
                ...level,
                equipmentUse: 'sentry',
                objectName: object.name,
                roomName: room?.name,
                zones: room ? [zoneTitle(project, room.zoneId)] : undefined
            });
        }
    }
    // An explicit placement reference remains trustworthy when its equipment bytes are
    // unreadable or absent. Link the exact instance, never a same-number/name neighbour.
    for (const [roomIndex, room] of project.rooms.entries())
        for (const [itemIndex, item] of (room.fixedItems ?? []).entries()) {
            if (item.kind !== 'item' || item.reference?.documentKey !== target.documentKey) continue;
            hits.push({
                ...level,
                equipmentUse: 'fixed-item',
                roomName: room.name,
                zones: [zoneTitle(project, room.zoneId)],
                count: 1,
                href: mapLocationUrl('editor', level.rundownKey, expeditionId, undefined, {
                    kind: 'fixed-item',
                    roomId: room.id,
                    objectId: item.id,
                    fieldPath: `rooms[${roomIndex}].fixedItems[${itemIndex}].reference`
                })
            });
        }
    const blockId = target.itemBlockId;
    // The item number locates a use only after the author selected this exact local work.
    if (!itemSelected || !Number.isSafeInteger(blockId) || !blockId || blockId <= 0) return hits;
    const sharedItemId = target.sharedItemId;
    for (const room of project.rooms) {
        const count = (room.fixedItems ?? []).filter(item => item.kind === 'item' && item.reference === undefined && item.itemId === blockId).length;
        if (count) hits.push({...level, equipmentUse: 'fixed-item', roomName: room.name, zones: [zoneTitle(project, room.zoneId)], count, sharedItemId});
    }
    // Reuse the production schema-aware discovery for native distributions, objectives, layouts and zones.
    // Fixed placements were listed precisely above; removing them from this read-only view avoids a duplicate catch-all hit.
    const nativeOnly = {...project, rooms: project.rooms.map(room => ({...room, fixedItems: []}))};
    if (mapConsumableItemIds(nativeOnly).has(blockId)) hits.push({...level, equipmentUse: 'item-reference', sharedItemId});
    for (const object of project.systemObjects ?? []) {
        const used =
            (object.kind === 'item-spawn' && object.mode === 'force' && object.values.forceItem === blockId) ||
            (object.kind === 'elevator-cargo' &&
                object.values.override === true &&
                object.values.disable !== true &&
                Array.isArray(object.values.items) &&
                object.values.items.includes(blockId));
        if (used)
            hits.push({
                ...level,
                equipmentUse: 'system-item',
                objectName: object.name,
                zones: object.zoneId ? [zoneTitle(project, object.zoneId)] : undefined,
                sharedItemId
            });
    }
    return hits;
}

/** Recover only a verified saved Item address. Malformed works leave the numeric-use query explicitly incomplete. */
export function equipmentUseTarget(
    target: Extract<UseTarget, {kind: 'weapon'}>,
    rows: readonly LocalRecord[]
): {target: Extract<UseTarget, {kind: 'weapon'}>; incompleteEquipment: boolean} {
    const id = localWorkshopDocumentId(target.documentKey);
    if (!id) return {target: {kind: 'weapon', documentKey: target.documentKey}, incompleteEquipment: true};
    const row = rows.find(row => row.id === id);
    const parsed = equipmentProjectSchema.safeParse(row?.data);
    if (!parsed.success) return {target: {kind: 'weapon', documentKey: target.documentKey}, incompleteEquipment: true};
    if (!isConsumableProject(parsed.data)) return {target: {kind: 'weapon', documentKey: target.documentKey}, incompleteEquipment: false};
    const blockId = parsed.data.blockId;
    const sharedItemId = rows.some(other => other.id !== id && isRecord(other.data) && Object.hasOwn(other.data, 'item') && other.data.blockId === blockId);
    return {
        target: {kind: 'weapon', documentKey: target.documentKey, itemBlockId: blockId, ...(sharedItemId ? {sharedItemId: true} : {})},
        incompleteEquipment: false
    };
}

/** 一份 Rundown 里所有引用到目标的位置。 */
export function findUsesInRundown({key, name, rundown}: RundownRow, target: UseTarget): UseHit[] {
    const hits: UseHit[] = [],
        base = {rundownKey: key, rundownName: name};
    const itemSelected = target.kind === 'weapon' && (rundown.weapons ?? []).some(row => row.documentKey === target.documentKey);
    if (target.kind === 'weapon') {
        if (itemSelected) hits.push({...base, place: 'loadout', name: '', slot: '', href: mapLocationUrl('rundown', key, undefined, 'equipment')});
    }
    for (const expedition of rundown.expeditions) {
        const project = expedition.project,
            level = {
                ...base,
                place: 'level' as const,
                name: project.name,
                slot: expeditionSlot(rundown, expedition.id),
                href: mapLocationUrl('editor', key, expedition.id)
            };
        if (target.kind === 'weapon') hits.push(...equipmentUses(project, target, level, itemSelected, expedition.id));
        else if (target.kind === 'room') {
            const count = roomCount(project, target.referenceId);
            if (count) hits.push({...level, count});
        } else if (target.kind === 'behavior') {
            const mounts = behaviorMounts(project, target.documentId);
            if (mounts) hits.push({...level, mounts});
        } else if (target.kind === 'model') {
            const placed = placedModelCount(project, target.referenceId);
            if (placed) hits.push({...level, placed});
        } else {
            const zones = enemyZones(project, target.draftId);
            if (zones) hits.push({...level, zones});
        }
    }
    return hits;
}

/** 多份 Rundown 的引用位置，按传入顺序。 */
export function findUses(rows: readonly RundownRow[], target: UseTarget): UseHit[] {
    return rows.flatMap(row => findUsesInRundown(row, target));
}

export interface WhereUsedResult {
    hits: UseHit[];
    unreadable: string[];
    /** The broken work did not provide a trustworthy Item address. */ incompleteEquipment?: boolean;
}

/** 读本机全部 Rundown 并查询。读不出的 Rundown 单独列出，不静默跳过；存储只在这次读取里打开，读完即关。 */
export async function loadWhereUsed(target: UseTarget): Promise<WhereUsedResult> {
    let incompleteEquipment = false;
    if (target.kind === 'weapon') {
        try {
            const {openEquipmentRecords} = await import('../../shared/storage/workshop-projects.ts'),
                records = await openEquipmentRecords();
            try {
                ({target, incompleteEquipment} = equipmentUseTarget(target, await records.list()));
            } finally {
                records.close();
            }
        } catch {
            target = {kind: 'weapon', documentKey: target.documentKey};
            incompleteEquipment = true;
        }
    }
    const {loadNativeSchema} = await import('../../forge/map/native-schema.ts');
    await loadNativeSchema();
    const {readSavedRundowns} = await import('../../shared/storage/document-library.ts');
    const {saved, unreadable} = await readSavedRundowns(),
        rows: RundownRow[] = saved.map(row => ({key: row.key, name: row.name || row.rundown.name || t('glance.uses.unnamedRundown'), rundown: row.rundown}));
    return {
        hits: findUses(rows, target),
        unreadable: unreadable.map(row => row.name || t('glance.uses.unnamedRundown')),
        ...(incompleteEquipment ? {incompleteEquipment: true} : {})
    };
}
