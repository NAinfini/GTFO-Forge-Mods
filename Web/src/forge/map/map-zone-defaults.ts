import {nativeObject, nativeObjects} from './map-native-values.ts';
import type {NativeGameData} from './map-native-types.ts';
import {createTerminalPlacement} from './map-native-terminal.ts';
import {resourceSupplyKinds, setZoneSupplyMulti, writeZoneDistribution, zoneDefaultReference as referenceResource} from './map-native-supplies.ts';
import type {MapProject, NativeBlock} from './map-types.ts';

/** What a newly created zone starts with: the median content of a vanilla Rundown zone, read from
 *  `catalog/authoring/zone-default-reference.json` (built by `Tools/Forge/build-zone-default-reference.ts`).
 *  Everything is written as the same zone fields an author's own terminal, supply and consumable edits write
 *  (random placement inside the zone), so the objects look and delete exactly like hand-placed ones. A field the
 *  zone already carries (a template's supply policy, a transferred terminal) is left as it is. */
export function seedNewZone(project: MapProject, zoneId: string, data: NativeGameData): void {
    const zone = project.zones.find(row => row.id === zoneId);
    if (!zone) throw Error('The new zone is missing: ' + zoneId);
    const fields = zone.nativeFields;
    if (fields.ForbidTerminalsInZone !== true && !nativeObjects(fields.TerminalPlacements).length && referenceResource.get().terminals.count > 0) {
        fields.TerminalPlacements = Array.from({length: referenceResource.get().terminals.count}, () => createTerminalPlacement(data));
        fields.ForbidTerminalsInZone = false;
    }
    for (const kind of resourceSupplyKinds) {
        const multi = (referenceResource.get().supplies.multi as Record<string, number>)[kind];
        if (multi !== undefined && fields[kind + 'Multi'] === undefined) setZoneSupplyMulti(zone, kind, multi);
    }
    const consumables = referenceResource.get().consumables;
    if (fields.ConsumableDistributionInZone === undefined && consumables.items.length) {
        const block: NativeBlock = {
            SpawnsPerZone: consumables.spawnsPerZone,
            ChanceToSpawnInResourceContainer: consumables.chanceToSpawnInResourceContainer,
            SpawnData: consumables.items.map(row => ({ItemID: row.itemId, Weight: row.weight}))
        };
        writeZoneDistribution(project, zone, 'ConsumableDistribution', block);
    }
}

/** The fields `seedNewZone` gives an empty zone, with block references replaced by the block's own fields so they compare by
 *  content: what "not set by the author" means for a zone field. */
export function newZoneFields(data: NativeGameData): NativeBlock {
    const zone = {id: 'zone:new', nativeFields: {}} as MapProject['zones'][number],
        project = {zones: [zone], native: {blocks: []}} as unknown as MapProject;
    seedNewZone(project, zone.id, data);
    return Object.fromEntries(Object.entries(zone.nativeFields).map(([key, value]) => [key, blockContent(project, value)])) as NativeBlock;
}
/** A `{$ref: 'block'}` value as the fields of the block it names in this project; anything else as it is. */
export function blockContent(project: MapProject, value: NativeBlock[string] | undefined): NativeBlock[string] | undefined {
    const ref = nativeObject(value);
    return (ref?.$ref === 'block' && project.native?.blocks.find(row => row.id === ref.id)?.fields) || value;
}
