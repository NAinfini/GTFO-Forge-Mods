import {t as englishErrorText} from '../../shared/i18n/i18n.ts';
import {nativeNumber, nativeObject, nativeObjects} from './map-native-values.ts';
import {type NativeGameData} from './map-native-types.ts';
import type {MapProject, MapZone, NativeBlock} from './map-types.ts';
import {bulkheadKeyItemId, bulkheadKeys, resourcePackUses, type FixedItemCatalogEntry} from './map-fixed-placement.ts';
import {setZoneSupplyMulti, writeZoneDistribution} from './map-native-supplies.ts';
import {projectNativeBlock} from './map-native-lookup.ts';

export const supplyItems = [
    {itemId: 101, kind: 'WeaponAmmo'},
    {itemId: 102, kind: 'Health'},
    {itemId: 127, kind: 'ToolAmmo'},
    {itemId: 132, kind: 'Disinfection'}
] as const;
const distributionTypes = ['ConsumableDistribution', 'BigPickupDistribution'] as const;
export const distributionRowId = (type: (typeof distributionTypes)[number], itemId: number) => type + ':' + itemId;
/** `bulkhead-key` 行是一把随机隔离门钥匙：`id` 是 `BulkheadKey:` 加钥匙身份（`bulkheadKeys` 的 `层:组序号`），数量固定为 1。 */
export type RandomItemRow = {id: string; itemId: number; quantity: number; kind: 'supply' | 'distribution' | 'bulkhead-key'; total?: number; field: string};
export const bulkheadKeyRowPrefix = 'BulkheadKey:';
export const isMissionItem = (entry: Pick<FixedItemCatalogEntry, 'category'>): boolean => entry.category !== 'resource' && entry.category !== 'consumable';

/** 关卡级块（ExpeditionBalance、EnemyPopulation）：本关写的引用，否则原版来源关卡的，再否则 1 号（原版默认）。区卡的补给基础量、
 *  平衡分析与结构图都经这一处读。 */
export function projectExpeditionBlock(project: MapProject, data: NativeGameData, type: 'ExpeditionBalance' | 'EnemyPopulation'): NativeBlock | null {
    const expedition = nativeObject(project.native?.levelFields.Expedition),
        source = nativeObject(project.native?.source?.Expedition);
    return projectNativeBlock(project, data, type, expedition?.[type] ?? source?.[type] ?? 1);
}
function supplyBase(project: MapProject, data: NativeGameData, kind: string): number {
    return nativeNumber(projectExpeditionBlock(project, data, 'ExpeditionBalance')?.[kind + 'PerZone']) ?? 0;
}
export function randomItemRows(project: MapProject, zone: MapZone, data: NativeGameData): RandomItemRow[] {
    const rows: RandomItemRow[] = supplyItems.flatMap(({itemId, kind}) => {
        const amount = nativeNumber(zone.nativeFields[kind + 'Multi']) ?? 0;
        return amount > 0
            ? [{id: kind, itemId, quantity: amount * supplyBase(project, data, kind) * resourcePackUses, kind: 'supply' as const, field: kind}]
            : [];
    });
    for (const type of distributionTypes) {
        const distribution = projectNativeBlock(project, data, type, zone.nativeFields[type + 'InZone']),
            total = nativeNumber(distribution?.SpawnsPerZone) ?? 0;
        if (!total) continue;
        for (const entry of nativeObjects(distribution?.SpawnData)) {
            const itemId = nativeNumber(entry.ItemID),
                weight = nativeNumber(entry.Weight) ?? 0;
            if (itemId && weight > 0) rows.push({id: distributionRowId(type, itemId), itemId, quantity: weight, kind: 'distribution', total, field: type});
        }
    }
    for (const layer of [0, 1, 2] as const)
        for (const key of bulkheadKeys(project, layer))
            if (!key.fixedItemId && key.zoneIds.includes(zone.id))
                rows.push({id: bulkheadKeyRowPrefix + key.id, itemId: bulkheadKeyItemId, quantity: 1, kind: 'bulkhead-key', field: 'BulkheadKeyPlacements'});
    return rows;
}
export function setRandomSupply(project: MapProject, zoneId: string, itemId: number, uses: number, data: NativeGameData): void {
    const zone = project.zones.find(row => row.id === zoneId),
        supply = supplyItems.find(row => row.itemId === itemId);
    if (!zone || !supply || !Number.isFinite(uses) || uses < 0) throw Error(englishErrorText('authoringMessages.englisherrors.supplyAmount'));
    const base = supplyBase(project, data, supply.kind);
    if (uses > 0 && base <= 0) throw Error(englishErrorText('authoringMessages.englisherrors.supplyPool'));
    setZoneSupplyMulti(zone, supply.kind, uses ? uses / (base * resourcePackUses) : 0);
}
/** One distribution per native pickup category. Its total and relative weights remain explicit. */
export function setRandomItem(
    project: MapProject,
    zoneId: string,
    item: Pick<FixedItemCatalogEntry, 'itemId' | 'category'>,
    total: number,
    weight: number,
    data: NativeGameData,
    distribution?: string
): void {
    const zone = project.zones.find(row => row.id === zoneId);
    if (!zone || !project.native) throw Error(englishErrorText('authoringMessages.englisherrors.zoneMissing'));
    if (!Number.isInteger(total) || total < 0 || !Number.isFinite(weight) || weight < 0)
        throw Error(englishErrorText('authoringMessages.englisherrors.itemQuantity'));
    const type = distribution ?? (isMissionItem(item) ? 'BigPickupDistribution' : 'ConsumableDistribution'),
        field = type + 'InZone';
    if (!distributionTypes.includes(type as (typeof distributionTypes)[number]))
        throw Error(englishErrorText('authoringMessages.englisherrors.itemDistribution'));
    const previous = projectNativeBlock(project, data, type, zone.nativeFields[field]);
    const fields: NativeBlock = {...previous, SpawnsPerZone: total, SpawnData: nativeObjects(previous?.SpawnData).filter(row => row.ItemID !== item.itemId)};
    if (weight > 0) (fields.SpawnData as NativeBlock[]).push({ItemID: item.itemId, Weight: weight});
    writeZoneDistribution(project, zone, type as (typeof distributionTypes)[number], fields);
}
