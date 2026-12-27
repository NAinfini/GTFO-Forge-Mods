import {issuedContentId} from './content-ids.ts';
import {isRecord} from './json.ts';
import type {PackedZipFiles} from './lib/zip-codec.ts';
import {nativeEnum} from './map/native-schema.ts';
import {mapPluginFolder} from './map/map-plugin-folder.ts';
import type {OfficialGearSlot} from './map/rundown-official-equipment.ts';
import {formatVersion} from './forge-version.ts';

const pickerSlots: Record<OfficialGearSlot, string> = {GearStandard: 'StandardGear', GearSpecial: 'SpecialGear', GearClass: 'ToolGear', GearMelee: 'MeleeGear'};

/** The selected loadout pool is a real starting-equipment dependency of each enabled level.
 * Project backups and unrelated content entries are not usage. Explicit native and placed-item
 * references keep their existing closure; this projection supplies only the implicit pool edge. */
export function rundownEquipmentUsageFiles(
    packageId: string,
    files: Pick<PackedZipFiles, 'paths' | 'text'>,
    pool: readonly {id: number; slot: OfficialGearSlot}[]
): Record<string, string> {
    if (!pool.length) return {};
    const folder = `BepInEx/plugins/${packageId}/`,
        decode = (path: string) => JSON.parse(files.text(path));
    const document = decode(folder + 'forge/rundown.forge');
    const root = document.blocks.find((row: {id: string}) => row.id === document.rundown)?.data;
    if (!isRecord(root)) throw Error('content-entry-missing: Rundown equipment root');
    const gears = new Map<number, {id: string; fields: Record<string, unknown>}>();
    const add = (id: string, fields: Record<string, unknown>) => gears.set(issuedContentId(id, 'PlayerOfflineGear'), {id, fields});
    for (const row of document.blocks) if (row.type === 'PlayerOfflineGear') add(row.id, row.data);
    for (const path of files.paths())
        if (path.startsWith(folder + 'forge/content/weapon/') && path.endsWith('.forge')) {
            const entry = decode(path);
            const primary = entry.content.blocks.find((row: {id: string; type: string}) => row.id === entry.id && row.type === 'PlayerOfflineGear');
            if (primary) add(primary.id, primary.fields);
        }
    const selected = pool
        .map(row => {
            const gear = gears.get(row.id);
            if (!gear) throw Error('content-entry-missing: loadout equipment ' + row.id);
            return {...gear, slot: row.slot};
        })
        .filter(row => row.fields.internalEnabled !== false && row.fields.Type === 'StandardInventory');
    const nativeId = (value: unknown) =>
        isRecord(value) && typeof value.$ref === 'string' ? issuedContentId(value.$ref === 'block' ? String(value.id) : value.$ref, 'GearCategory') : value;
    const category = (fields: Record<string, unknown>) => {
        const gear = typeof fields.GearJSON === 'string' ? JSON.parse(fields.GearJSON) : fields.GearJSON;
        const component = nativeEnum('eGearComponent')?.members.find(row => row.name === 'Category')?.value;
        if (component === undefined) throw Error('content-entry-missing: native gear category');
        if (!isRecord(gear) || !isRecord(gear.Packet) || !isRecord(gear.Packet.Comps)) return;
        const value = Object.values(gear.Packet.Comps).find(row => isRecord(row) && row.c === component);
        return isRecord(value) ? nativeId(value.v) : undefined;
    };
    const levels: {level: string; references: {$ref: string}[]}[] = [];
    for (const tier of ['A', 'B', 'C', 'D', 'E']) {
        const entries = root['Tier' + tier];
        if (!Array.isArray(entries)) continue;
        for (const [index, level] of entries.entries()) {
            if (!isRecord(level) || level.Enabled === false) continue;
            const references = selected
                .filter(gear => {
                    if (level.UseGearPicker !== true) return true;
                    const picked = isRecord(level.GearPicker) ? nativeId(level.GearPicker[pickerSlots[gear.slot]]) : undefined;
                    return typeof picked === 'number' && picked > 0 && picked === category(gear.fields);
                })
                .map(gear => gear.id)
                .sort()
                .filter((id, index, ids) => index === 0 || id !== ids[index - 1])
                .map(id => ({$ref: id}));
            if (references.length) levels.push({level: issuedContentId(document.rundown, 'Rundown') + ':' + tier + ':' + index, references});
        }
    }
    return levels.length ? {[mapPluginFolder + '/forge/equipment-usage.forge']: JSON.stringify({schemaVersion: formatVersion, levels}) + '\n'} : {};
}
