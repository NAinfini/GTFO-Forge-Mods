import {defineDataResource} from '../lib/data-resource.ts';
import {isRecord, deepCopyForgeJson} from '../json.ts';
import type {JsonValue} from '../contracts.ts';
import {t as englishErrorText} from '../../shared/i18n/i18n.ts';
import {isNativeBlock, nativeNumber, nativeObject, nativeObjects} from './map-native-values.ts';
import {projectNativeBlock} from './map-native-lookup.ts';
import type {NativeGameData} from './map-native-types.ts';
import {bulkheadKeyItemId} from './map-fixed-placement.ts';
import type {MapZone} from './map-project.ts';
import type {MapProject, NativeBlock} from './map-types.ts';

/** What a vanilla zone holds at its median (`catalog/authoring/zone-default-reference.json`); loaded with the map editor's panel data. */
export const zoneDefaultReference = defineDataResource(
    'data/authoring/zone-default-reference.json',
    value =>
        value as {
            terminals: {count: number};
            supplies: {multi: Record<string, number>};
            consumables: {spawnsPerZone: number; chanceToSpawnInResourceContainer: number; items: {itemId: number; weight: number}[]};
        }
);
const containerShareField = 'ChanceToSpawnInResourceContainer';
export const resourceSupplyKinds = ['Health', 'WeaponAmmo', 'ToolAmmo', 'Disinfection'] as const;
const supplyAllocationFields = ['AllowResourceContainerAllocation', 'AllowSmallPickupsAllocation', 'ForceBigPickupsAllocation'] as const;
export const supplyDistributionTypes = ['ConsumableDistribution', 'BigPickupDistribution'] as const;
export const nativeSupplyFields = [
    ...resourceSupplyKinds.flatMap(kind => [kind + 'Multi', kind + 'Placement']),
    ...supplyAllocationFields,
    ...supplyDistributionTypes.map(type => type + 'InZone'),
    'ResourceContainerClustersInZone'
];

const placementWeights = ['Start', 'Middle', 'End'] as const;
/** 一份分布块的 `SpawnData` 里有没有 Bulkhead 钥匙行：Bulkhead 钥匙（146）只由原版 `BulkheadKeyPlacements`
 *  生成，随机分布放出来的 146 没有开门证据，导出按这一条作者级拒绝。 */
export function hasBulkheadKeyDistributionRow(fields: unknown): boolean {
    const rows = isRecord(fields) && Array.isArray(fields.SpawnData) ? fields.SpawnData : [];
    return rows.some(row => isRecord(row) && row.ItemID === bulkheadKeyItemId);
}

export function hasNativeSupplies(fields: NativeBlock): boolean {
    return nativeSupplyFields.some(key => {
        if (!key.endsWith('Placement')) return Boolean(fields[key]);
        const placement = nativeObject(fields[key]);
        return placementWeights.some(weight => (nativeNumber(placement?.[weight]) ?? 0) !== 0);
    });
}

/** A zone's pack multiplier for one resource kind. A positive amount also lets the zone place packs in resource
 *  containers and, only while it is absent, gives it the default Start/Middle/End policy; an author's policy stays. */
export function setZoneSupplyMulti(zone: MapZone, kind: (typeof resourceSupplyKinds)[number], multi: number): void {
    zone.nativeFields[kind + 'Multi'] = multi;
    if (multi > 0) {
        zone.nativeFields.AllowResourceContainerAllocation = true;
        zone.nativeFields[kind + 'Placement'] ??= {Start: 1, Middle: 1, End: 1};
    }
}

/** Write a zone's own pickup distribution block. The block is copy-on-write: another zone may reference the same
 *  one, so a zone owns a block named after itself. An empty SpawnData removes the distribution. */
export function writeZoneDistribution(project: MapProject, zone: MapZone, type: (typeof supplyDistributionTypes)[number], fields: NativeBlock): void {
    const field = type + 'InZone';
    if (!project.native) throw Error('Target project is missing native authoring data');
    const current = nativeObject(zone.nativeFields[field]),
        baseId = 'supplies:' + zone.id + ':' + type;
    const shared = (id: string) => project.zones.some(row => row.id !== zone.id && nativeObject(row.nativeFields[field])?.id === id);
    if (!nativeObjects(fields.SpawnData).length) {
        // The distribution is gone: the block this zone owned goes with it (a block another zone shares stays).
        zone.nativeFields[field] = 0;
        const ownedId = current?.$ref === 'block' && typeof current.id === 'string' && current.id.startsWith(baseId) && !shared(current.id) ? current.id : null;
        if (ownedId) project.native.blocks = project.native.blocks.filter(row => row.id !== ownedId);
        return;
    }
    // A block made from scratch starts at the vanilla zone value; 0 would put every consumable on the floor.
    if (type === 'ConsumableDistribution') fields[containerShareField] ??= zoneDefaultReference.get().consumables.chanceToSpawnInResourceContainer;
    delete fields.persistentID;
    delete fields.authorId;
    let ownerId = current?.$ref === 'block' && typeof current.id === 'string' && current.id.startsWith(baseId) && !shared(current.id) ? current.id : baseId;
    while (shared(ownerId)) ownerId = baseId + ':' + crypto.randomUUID();
    const owner = project.native.blocks.find(row => row.id === ownerId);
    if (owner) owner.fields = fields;
    else project.native.blocks.push({id: ownerId, type, fields});
    zone.nativeFields[field] = {$ref: 'block', id: ownerId};
    zone.nativeFields[type === 'BigPickupDistribution' ? 'ForceBigPickupsAllocation' : 'AllowSmallPickupsAllocation'] = true;
}

/** A zone's share of random consumables that go into resource containers (0..1; the rest lie on the floor); `undefined` while the zone has no random consumable. */
export function zoneContainerShare(project: MapProject, data: NativeGameData, zone: MapZone): number | undefined {
    const block = projectNativeBlock(project, data, 'ConsumableDistribution', zone.nativeFields.ConsumableDistributionInZone);
    return nativeObjects(block?.SpawnData).length ? (nativeNumber(block?.[containerShareField]) ?? 0) : undefined;
}
export function setZoneContainerShare(project: MapProject, data: NativeGameData, zone: MapZone, share: number): void {
    const block = projectNativeBlock(project, data, 'ConsumableDistribution', zone.nativeFields.ConsumableDistributionInZone);
    if (!block || !nativeObjects(block.SpawnData).length) throw Error(englishErrorText('authoringMessages.englisherrors.containerShare'));
    writeZoneDistribution(project, zone, 'ConsumableDistribution', {...block, [containerShareField]: share});
}

export function copyTemplateSupplies(project: MapProject, targetZone: MapZone, template: MapProject, newZone: boolean): void {
    const sources = template.zones.filter(zone => hasNativeSupplies(zone.nativeFields));
    if (!sources.length) return;
    if (!newZone)
        throw Error(
            'This template carries a zone supply policy. Add it as a new zone or configure supplies in the existing zone; the template was not changed.'
        );
    if (sources.length !== 1) throw Error('A new zone can inherit only one template supply policy');

    const fields: NativeBlock = {};
    for (const key of nativeSupplyFields) {
        const value = sources[0].nativeFields[key];
        if (value !== undefined) fields[key] = deepCopyForgeJson(value);
    }

    const needed = new Set<string>();
    const visit = (value: JsonValue): void => {
        if (Array.isArray(value)) {
            for (const child of value) visit(child);
            return;
        }
        if (!isNativeBlock(value)) return;
        if (value.$ref === 'block') {
            if (typeof value.id !== 'string') throw Error('Template supply has an invalid distribution reference');
            if (needed.has(value.id)) return;
            const block = template.native?.blocks.find(candidate => candidate.id === value.id);
            if (!block) throw Error('Template supply references a missing distribution');
            needed.add(block.id);
            visit(block.fields);
            return;
        }
        for (const child of Object.values(value)) visit(child);
    };
    visit(fields);

    Object.assign(targetZone.nativeFields, fields);
    if (!needed.size) return;
    if (!project.native) throw Error('Target project is missing native authoring data');
    const blocks = template.native?.blocks.filter(block => needed.has(block.id));
    if (!blocks || blocks.length !== needed.size) throw Error('Template supply references a missing distribution');
    project.native.blocks.push(...blocks.map(block => deepCopyForgeJson(block)));
}
