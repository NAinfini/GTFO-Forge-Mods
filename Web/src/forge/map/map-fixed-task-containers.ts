import {isRecord} from '../json.ts';
import {nativeItemName} from '../equipment/native-item-name.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {fixedTaskObjective} from './map-fixed-task-objects.ts';
import {levelLayerData, zoneLayer} from './map-objective-layers.ts';
import {planObjectives} from './map-objective-zones.ts';
import type {FixedItemProject, FixedPlacementProblem, FixedItemCatalogEntry} from './map-fixed-placement.ts';
import type {MapFixedItem, MapProject, MapRoom} from './map-types.ts';

/** Native elevator supply is claimed explicitly; it never joins the regional task pool. */
export const objectiveCargoKey = (cargo: {layer: number; chainId?: string; index: number}) => JSON.stringify([cargo.layer, cargo.chainId ?? null, cargo.index]);
export function objectiveCargoProblems(project: FixedItemProject, item: MapFixedItem, room: MapRoom | undefined, path: string): FixedPlacementProblem[] {
    const problems: FixedPlacementProblem[] = [],
        fail = (code: string) => problems.push({code, path: path ? `${path}.objectiveCargo` : 'objectiveCargo', params: {}});
    if (!('objectiveCargo' in item)) return problems;
    const cargo = item.objectiveCargo;
    if (
        item.kind !== 'item' ||
        !isRecord(cargo) ||
        !Object.keys(cargo).every(key => ['layer', 'chainId', 'index'].includes(key)) ||
        ![0, 1, 2].includes(cargo.layer) ||
        !Number.isSafeInteger(cargo.index) ||
        cargo.index < 0 ||
        (cargo.chainId !== undefined && (typeof cargo.chainId !== 'string' || !cargo.chainId.length))
    ) {
        fail('fixed_cargo_role');
        return problems;
    }
    const task = fixedTaskObjective(project, cargo),
        count = task?.fields.PowerCellsToDistribute;
    if (
        task?.fields.Type !== 7 ||
        !Number.isSafeInteger(count) ||
        Number(count) <= cargo.index ||
        item.itemId !== 131 ||
        item.amount !== 0 ||
        item.reference !== undefined
    )
        fail('fixed_cargo_missing');
    const owner = room ?? project.rooms.find(row => row.fixedItems?.some(entry => entry.id === item.id));
    const zone = project.zones.find(row => row.id === owner?.zoneId),
        layout = project.native?.layouts.find(row => row.id === zone?.layoutId);
    // Vanilla Type 7 cargo is supplied in the primary dimension of its objective layer.
    if (!owner || layout?.layer !== cargo.layer || layout.dimensionId) fail('fixed_cargo_zone');
    if (typeof item.containerId !== 'string' || !item.containerId.length) fail('fixed_container_missing');
    if (
        project.rooms
            .flatMap(row => row.fixedItems ?? [])
            .some(
                row =>
                    row.id !== item.id &&
                    row.kind === 'item' &&
                    isRecord(row.objectiveCargo) &&
                    objectiveCargoKey(row.objectiveCargo) === objectiveCargoKey(cargo)
            )
    )
        fail('fixed_cargo_duplicate');
    return problems;
}
function taskContainers(project: FixedItemProject, zoneId: string) {
    return project.rooms
        .filter(room => room.zoneId === zoneId)
        .flatMap(room =>
            (room.fixedItems ?? []).filter(
                (item): item is Extract<MapFixedItem, {kind: 'container'}> => item.kind === 'container' && item.taskItemsOnly === true
            )
        );
}

/** Capacity of the original task supply that can actually select this zone. Cargo is a separate vanilla
 * route: Type 7, GenericItemFromStart and Type 10 elevator supply never enter this regional allocation. */
function taskContainerDemand(project: FixedItemProject, zoneId: string): {count: number; itemIds: number[]; smallItemIds: number[]; carryItemIds: number[]} {
    let count = 0;
    const itemIds = new Set<number>(),
        smallItemIds = new Set<number>(),
        carryItemIds = new Set<number>();
    const zone = project.zones.find(row => row.id === zoneId),
        layout = project.native?.layouts.find(row => row.id === zone?.layoutId),
        dimension = (layout?.dimensionId ? project.native?.dimensions.find(row => row.id === layout.dimensionId)?.index : 0) ?? 0;
    /** 一组候选摆放里有没有这个区（同一维度）。 */
    const selectsZone = (group: unknown): group is unknown[] =>
        Array.isArray(group) &&
        group.some(
            row =>
                isRecord(row) &&
                isRecord(row.LocalIndex) &&
                row.LocalIndex.$ref === 'zone' &&
                row.LocalIndex.id === zoneId &&
                (row.DimensionIndex ?? 0) === dimension
        );
    for (const objective of planObjectives(project as MapProject)) {
        if (objective.type !== 3 && objective.type !== 6 && objective.type !== 9) continue;
        const task = fixedTaskObjective(project, objective.context);
        if (!task) continue;
        const raw = task.reference.ZonePlacementDatas;
        if (!Array.isArray(raw) || !raw.length) continue;
        const ids =
            objective.type === 3
                ? [Number(task.fields.Gather_ItemId)]
                : objective.type === 9
                  ? [131]
                  : Array.isArray(task.fields.Retrieve_Items)
                    ? task.fields.Retrieve_Items.map(Number)
                    : [];
        const total =
            objective.type === 3
                ? Number(task.fields.Gather_SpawnCount)
                : objective.type === 9
                  ? Number(task.fields.CentralPowerGenClustser_NumberOfPowerCells)
                  : ids.length;
        const max = objective.type === 3 ? Number(task.fields.Gather_MaxPerZone) : 99;
        // Native SelectZoneFromPlacementAndKeepTrackOnCount advances the candidate group cyclically.
        // Each matching candidate zone must fit the maximum it can receive from each group, not every item
        // in the objective. Repeated candidates in one group are still one possible receiving zone.
        let possible = 0;
        const possibleIds = new Set<number>();
        for (const [index, group] of raw.entries())
            if (selectsZone(group)) {
                const assigned = Math.max(0, Math.ceil((total - index) / raw.length));
                // With one candidate the native saturated group still needs a receiver; do not truncate supply.
                const candidates = new Set(group.flatMap(row => (isRecord(row) && isRecord(row.LocalIndex) ? [row.LocalIndex.id] : [])));
                const supply = candidates.size === 1 ? assigned : Math.min(assigned, max);
                possible += supply;
                if (supply > 0) for (const id of objective.type === 6 ? ids.filter((_, item) => item % raw.length === index) : ids) possibleIds.add(id);
            }
        if (possible > 0) {
            count += possible;
            for (const id of possibleIds) {
                itemIds.add(id);
                (objective.type === 3 ? smallItemIds : carryItemIds).add(id);
            }
        }
    }
    const layer = zoneLayer(project, zoneId);
    if (layer !== null) {
        const groups = levelLayerData(project, layer)?.BulkheadKeyPlacements;
        if (Array.isArray(groups))
            for (const group of groups)
                if (selectsZone(group)) {
                    count++;
                    itemIds.add(146);
                }
    }
    for (const door of project.doors) {
        const key = (project as Partial<MapProject>).pickups?.find(row => row.id === door.keyId);
        if (door.keyRequired && key?.candidateZoneIds.includes(zoneId)) {
            count++;
        }
        if (door.power?.candidateZoneIds.includes(zoneId)) {
            count += door.power.cellCount;
            itemIds.add(131);
            carryItemIds.add(131);
        }
    }
    return {count, itemIds: [...itemIds], smallItemIds: [...smallItemIds], carryItemIds: [...carryItemIds]};
}

export function taskContainerProblems(
    project: FixedItemProject,
    item: MapFixedItem,
    room: MapRoom | undefined,
    catalog: readonly FixedItemCatalogEntry[] | null,
    path: string
): FixedPlacementProblem[] {
    const problems: FixedPlacementProblem[] = [],
        at = (field: string) => (path ? `${path}.${field}` : field);
    if ('lock' in item) {
        const lock = item.lock;
        if (
            item.kind !== 'container' ||
            !isRecord(lock) ||
            Object.keys(lock).length !== 2 ||
            typeof lock.lockedFromStart !== 'boolean' ||
            !['None', 'Melee', 'Hackable'].includes(lock.weakLockType) ||
            lock.lockedFromStart !== (lock.weakLockType !== 'None')
        )
            problems.push({code: 'fixed_container_lock', path: at('lock'), params: {}});
    }
    if ('taskItemsOnly' in item && (item.kind !== 'container' || typeof item.taskItemsOnly !== 'boolean'))
        problems.push({code: 'fixed_task_container_flag', path: at('taskItemsOnly'), params: {}});
    if (item.kind !== 'container' || item.taskItemsOnly !== true || !room) return problems;
    const boxes = taskContainers(project, room.zoneId),
        demand = taskContainerDemand(project, room.zoneId);
    const rows = project.rooms.flatMap(row => row.fixedItems ?? []);
    const reserved = rows.filter(row => row.containerId && boxes.some(box => box.id === row.containerId)).length;
    const capacity = boxes.reduce((sum, box) => sum + (box.containerType === 'box' ? 3 : 6), 0);
    if (!Number.isSafeInteger(demand.count) || demand.count < 0) problems.push({code: 'fixed_task_container_count', path: at('taskItemsOnly'), params: {}});
    else if (demand.count + reserved > capacity)
        problems.push({code: 'fixed_task_container_full', path: at('taskItemsOnly'), params: {count: demand.count, reserved, slots: capacity}});
    if (catalog)
        for (const id of demand.itemIds) {
            const entry = catalog.find(row => row.itemId === id);
            if (
                !entry ||
                (demand.carryItemIds.includes(id) && entry.category !== 'carry') ||
                (demand.smallItemIds.includes(id) && entry.category !== 'objective')
            )
                problems.push({
                    code: 'fixed_task_container_item',
                    path: at('taskItemsOnly'),
                    params: {itemId: id, name: nativeItemName(id, t('mapPlacement.category.mission'))}
                });
        }
    // A floor relocation of the same native key would undo the regional-only policy at FactoryDone.
    for (const owner of project.rooms.filter(row => row.zoneId === room.zoneId))
        for (const row of owner.fixedItems ?? [])
            if (row.kind === 'door-key' || (row.kind === 'item' && row.itemId === 146)) {
                if (!row.containerId || !boxes.some(box => box.id === row.containerId) || row.kind === 'item')
                    problems.push({code: 'fixed_task_container_key_point', path: at('taskItemsOnly'), params: {}});
            }
    return problems;
}
