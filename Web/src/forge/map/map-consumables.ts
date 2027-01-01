import {deepCopyForgeJson} from '../json.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {consumableItemBlock, consumableProjectSchema, type ConsumableProject} from '../equipment/consumable-data.ts';
import {isConsumableProject, type WorkshopCatalog} from '../equipment/workshop-data.ts';
import {
    equipmentReferenceKey,
    namedEquipmentReference,
    validateWeaponReferences,
    resolveRundownEquipmentSources,
    type ResolvedRundownEquipment,
    type RundownEquipmentReference,
    type WorkshopEquipmentItem
} from '../rundown-equipment-reference.ts';
import {fixedItemCatalog, fixedItemUsesFacts, type FixedItemCatalogEntry} from './map-fixed-placement.ts';
import type {CatalogEntry} from '../lib/catalog-entry.ts';
import type {MapRundown} from './map-document.ts';
import type {MapProject, MapFixedItem, NativeBlock} from './map-types.ts';
import type {NativeDataBlock, NativeDataFile, NativeGameData} from './map-native-types.ts';

export interface MapConsumable {
    item: WorkshopEquipmentItem;
    state: ConsumableProject;
    entry: FixedItemCatalogEntry;
}
/** Item-backed work identity for dependency discovery; the placement picker filters its supported category below. */
export function mapConsumableWorks(items: readonly WorkshopEquipmentItem[]): Pick<MapConsumable, 'item' | 'state'>[] {
    return items.flatMap(item => {
        const parsed = consumableProjectSchema.safeParse(item.state);
        return parsed.success && !item.error && isConsumableProject(parsed.data) ? [{item, state: parsed.data}] : [];
    });
}
export function mapConsumables(items: readonly WorkshopEquipmentItem[], data: Record<string, NativeDataFile | undefined>): MapConsumable[] {
    const base = fixedItemCatalog(data.Item?.Blocks);
    return mapConsumableWorks(items).flatMap(({item, state}) => {
        if (state.equipmentType !== 'consumable') return [];
        const source = base.find(row => row.itemId === state.item && row.category === 'consumable');
        if (!source || data.Item?.Blocks.some(row => row.persistentID === state.blockId)) return [];
        return [
            {
                item,
                state,
                entry: {
                    ...source,
                    itemId: state.blockId,
                    name: state.name,
                    publicName: state.name,
                    amount: state.amount ? {kind: 'count' as const, ...state.amount} : source.amount
                }
            }
        ];
    });
}
/** 内容库里玩家自己做的消耗品：名字是作者起的，数量规则来自作品；放进关卡走地图放置面板（`item_add` 只收原版编号）。 */
export function consumableCatalogEntries(consumables: readonly MapConsumable[]): CatalogEntry[] {
    return consumables.map(row => ({
        kind: 'items',
        id: String(row.entry.itemId),
        name: {zh: row.state.name, en: row.state.name},
        tags: ['item:consumable', 'source:mine'],
        facts: {...fixedItemUsesFacts(row.entry.amount), basedOnItem: row.state.item},
        use: "the player's own consumable: placed from the map's placement panel; item_add takes vanilla ids only"
    }));
}
/** A map's used Item aliases share one lookup. Independent, unused package roots do not.
 * Groups follow the original first-duplicate discovery order and retain each exact source state. */
export function mapConsumableAliasConflicts(projects: readonly ConsumableProject[]): {blockId: number; states: ConsumableProject[]}[] {
    const groups = new Map<number, ConsumableProject[]>(),
        conflicts: {blockId: number; states: ConsumableProject[]}[] = [];
    for (const state of projects) {
        const previous = groups.get(state.blockId);
        if (previous) {
            previous.push(state);
            if (previous.length === 2) conflicts.push({blockId: state.blockId, states: previous});
        } else groups.set(state.blockId, [state]);
    }
    return conflicts;
}
/** 地图校验用与装备导出同一件物品的数值；原版枚举保留地图数据的数值形式。这里只补校验视图，正式物品行由同身份的依赖内容包安装，不归地图所有。 */
export function mapDataWithConsumables(data: NativeGameData, catalog: WorkshopCatalog | null, states: readonly unknown[]): NativeGameData {
    const rows: NativeDataBlock[] = [],
        items = data.Item?.Blocks ?? [];
    const projects = states.flatMap(value => {
        const parsed = consumableProjectSchema.safeParse(value);
        return parsed.success && isConsumableProject(parsed.data) ? [parsed.data] : [];
    });
    const conflict = mapConsumableAliasConflicts(projects)[0];
    if (conflict) throw Error(`Duplicate consumable ID: ${conflict.blockId}: ${conflict.states[0]!.name} / ${conflict.states[1]!.name}`);
    for (const state of projects) {
        const base = items.find(row => row.persistentID === state.item);
        if (!catalog || !base || items.some(row => row.persistentID === state.blockId) || rows.some(row => row.persistentID === state.blockId))
            throw Error(t('authoringMessages.mapConsumables.consumable_item_conflicts_or_has_beccd2'));
        const block = consumableItemBlock(catalog, state) as NativeBlock;
        rows.push({
            ...base,
            persistentID: state.blockId,
            name: state.name,
            publicName: block.publicName,
            ConsumableAmmoMin: block.ConsumableAmmoMin,
            ConsumableAmmoMax: block.ConsumableAmmoMax
        });
    }
    return rows.length ? {...data, Item: {...data.Item, Blocks: [...items, ...rows]}} : data;
}

/** A placed work keeps the existing exact equipment reference; numeric aliases never select it. */
export function mapFixedItemEquipmentReferences(project: Pick<MapProject, 'rooms'>): RundownEquipmentReference[] {
    const references = new Map<string, RundownEquipmentReference>();
    for (const room of project.rooms)
        for (const item of room.fixedItems ?? []) {
            if (item.kind !== 'item' || item.reference === undefined) continue;
            const key = equipmentReferenceKey(item.reference);
            references.set(key, item.reference);
        }
    return [...references.values()].map(reference => deepCopyForgeJson(reference));
}
/** Every reference a level holds besides the Rundown pool. Rewriting goes through here so no holder is missed. */
function projectEquipmentHolders(project: Pick<MapProject, 'rooms' | 'systemObjects'>): {reference: RundownEquipmentReference}[] {
    const holders: {reference: RundownEquipmentReference}[] = [];
    for (const room of project.rooms)
        for (const item of room.fixedItems ?? []) if (item.kind === 'item' && item.reference) holders.push(item as {reference: RundownEquipmentReference});
    for (const object of project.systemObjects ?? []) if (object.tool) holders.push(object.tool);
    return holders;
}
export function projectEquipmentReferences(project: Pick<MapProject, 'rooms' | 'systemObjects'>): RundownEquipmentReference[] {
    return projectEquipmentHolders(project).map(row => deepCopyForgeJson(row.reference));
}
/** Point every matching reference of a level at another workshop document. */
export function rewriteProjectEquipment(project: Pick<MapProject, 'rooms' | 'systemObjects'>, documentKeys: ReadonlyMap<string, string>): void {
    for (const holder of projectEquipmentHolders(project)) {
        const documentKey = documentKeys.get(holder.reference.documentKey);
        if (documentKey) holder.reference = {...holder.reference, documentKey};
    }
}
export function mapRundownEquipmentReferences(rundown: Pick<MapRundown, 'weapons'> & Partial<Pick<MapRundown, 'expeditions'>>): RundownEquipmentReference[] {
    validateWeaponReferences(rundown.weapons ?? []);
    const references = new Map((rundown.weapons ?? []).map(reference => [equipmentReferenceKey(reference), reference]));
    for (const level of rundown.expeditions ?? [])
        for (const reference of mapFixedItemEquipmentReferences(level.project)) references.set(equipmentReferenceKey(reference), reference);
    const result = [...references.values()];
    validateWeaponReferences(result);
    return deepCopyForgeJson(result);
}
/** Changes only the export snapshot. The saved number remains a diagnostic snapshot until an author edits the placement. */
export function resolveMapFixedItemReferences(rundown: Pick<MapRundown, 'expeditions'>, items: readonly WorkshopEquipmentItem[]): void {
    const updates: {item: Extract<MapFixedItem, {kind: 'item'}>; itemId: number}[] = [];
    for (const level of rundown.expeditions)
        for (const room of level.project.rooms)
            for (const item of room.fixedItems ?? []) {
                if (item.kind !== 'item' || item.reference === undefined) continue;
                const source = mapFixedItemEquipmentSource(item, items)!;
                updates.push({item, itemId: source.state.blockId});
            }
    for (const {item, itemId} of updates) item.itemId = itemId;
}
/** Resolve against the caller's exact source snapshot, including prospective validated repair states.
 * A shape-valid reference alone is never evidence that renumbering can exempt this occurrence. */
export function mapFixedItemEquipmentSource(
    item: MapFixedItem,
    items: readonly WorkshopEquipmentItem[]
): (ResolvedRundownEquipment & {state: ConsumableProject}) | undefined {
    if (item.kind !== 'item' || item.reference === undefined) return;
    const source = resolveRundownEquipmentSources({weapons: [item.reference]}, items)[0]!;
    if (!isConsumableProject(source.state)) throw Error(t('mapInspector.itemSource.wrongKind', {name: source.state.name}));
    return {...source, state: source.state};
}

/** Apply an explicit source choice to exactly one placed item and register its package dependency. */
export function bindMapFixedItemReference(
    rundown: Pick<MapRundown, 'weapons' | 'expeditions'>,
    levelId: string,
    roomId: string,
    placementId: string,
    reference: RundownEquipmentReference,
    items: readonly WorkshopEquipmentItem[]
): void {
    const level = rundown.expeditions.find(row => row.id === levelId),
        room = level?.project.rooms.find(row => row.id === roomId);
    const item = room?.fixedItems?.find(row => row.id === placementId);
    if (item?.kind !== 'item') throw Error(t('mapInspector.itemSource.placementMissing'));
    const source = resolveRundownEquipmentSources({weapons: [reference]}, items)[0]!;
    if (!isConsumableProject(source.state)) throw Error(t('mapInspector.itemSource.wrongKind', {name: source.state.name}));
    const references = mapRundownEquipmentReferences(rundown);
    if (!references.some(row => equipmentReferenceKey(row) === equipmentReferenceKey(reference))) references.push(deepCopyForgeJson(reference));
    validateWeaponReferences(references);
    const named = namedEquipmentReference(reference, source.state.name);
    item.reference = named;
    item.itemId = source.state.blockId;
    const selected = (rundown.weapons ??= []);
    if (!selected.some(row => equipmentReferenceKey(row) === equipmentReferenceKey(reference))) selected.push(deepCopyForgeJson(named));
}

/** Read a validated picker row by the exact source identity, never its display name or Item alias. */
export function mapFixedItemConsumable(item: MapFixedItem, items: readonly MapConsumable[]): MapConsumable | undefined {
    if (item.kind !== 'item' || !item.reference) return;
    const key = equipmentReferenceKey(item.reference),
        matches = items.filter(row => equipmentReferenceKey(row.item.reference) === key);
    return matches.length === 1 ? matches[0] : undefined;
}
export function mapFixedItemEquipmentName(item: MapFixedItem, items: readonly MapConsumable[]): string | undefined {
    if (item.kind !== 'item' || !item.reference) return;
    return mapFixedItemConsumable(item, items)?.state.name ?? item.reference.displayName;
}
