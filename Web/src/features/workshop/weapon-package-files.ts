import {t as authoringText} from '../../shared/i18n/i18n.ts';
import {
    equipmentBehavior,
    equipmentType,
    exportFiles,
    extraPartSources,
    isConsumableProject,
    type EquipmentProject,
    type WorkshopCatalog,
    type WorkshopState
} from '../../forge/equipment/workshop-data.ts';
import {weaponPropertyProfileFiles} from '../../forge/weapon/weapon-property-profiles.ts';
import {loadNativeSchema} from '../../forge/map/native-schema.ts';
import {weaponDocumentFile, weaponToolDocument, weaponToolExportValues, type WeaponToolValues} from '../../forge/equipment/weapon-tool-fields.ts';
import {fireNoiseBlock, fireNoiseExportBlock} from '../../forge/equipment/weapon-fire-noise.ts';
import {thermalSightBlock, thermalSightExportBlock} from '../../forge/equipment/weapon-thermal-sight.ts';
import {isRecord, jsonFileText} from '../../forge/json.ts';
import {
    gearPartBlockFields,
    gearPartExportBlock,
    isGearPartBlockId,
    type GearPartExtraSource,
    type WeaponFieldDocument
} from '../../forge/equipment/gear-part-transforms.ts';
import {itemProjectBase} from '../../forge/equipment/consumable-data.ts';
import {flashlightMountExport} from '../../forge/equipment/flashlight-mount.ts';
import type {NativeDataFile} from '../../forge/map/map-native-types.ts';
import {formatVersion} from '../../forge/forge-version.ts';

interface NativeBlock extends Record<string, unknown> {
    persistentID: number;
}
interface NativeTable extends Record<string, unknown> {
    Blocks: NativeBlock[];
    LastPersistentID: number;
}
/** `tools`：这件作品要导出的工具块（哨戒总有一块，指向它自己导出的原型）；ForgeEngine 的武器部分按作品自己的编号找，
 *  普通装备是装备块 ID，消耗品是它自己导出的那一行物品。 */
export interface WeaponFileSet {
    state: EquipmentProject;
    parts: Record<string, string>;
    type: {key: string};
    extras: GearPartExtraSource[];
    tools?: WeaponToolValues;
    fixedSlot?: 'HackingTool';
}

const nativeBlock = (value: unknown): NativeBlock => {
    if (!isRecord(value) || typeof value.persistentID !== 'number' || !Number.isInteger(value.persistentID))
        throw Error(authoringText('authoringMessages.weaponPackageFiles.the_game_data_entry_has_3c3880', {}));
    return {...value, persistentID: value.persistentID};
};
const nativeTable = (value: unknown): NativeTable => {
    if (!isRecord(value) || !Array.isArray(value.Blocks))
        throw Error(authoringText('authoringMessages.weaponPackageFiles.the_complete_game_data_table_3282c5', {}));
    const blocks = value.Blocks.map(nativeBlock);
    const last = typeof value.LastPersistentID === 'number' && Number.isInteger(value.LastPersistentID) ? value.LastPersistentID : 0;
    return {...structuredClone(value), Blocks: blocks, LastPersistentID: last};
};
const exportedBlocks = (contents: string): NativeBlock[] => {
    const parsed: unknown = JSON.parse(contents);
    if (!isRecord(parsed) || !Array.isArray(parsed.Blocks))
        throw Error(authoringText('authoringMessages.weaponPackageFiles.the_exported_game_data_table_37fc6b', {}));
    return parsed.Blocks.map(nativeBlock);
};

/** Every selected project's exported fragments, read exactly once. */
export function readWeaponFileSets(catalog: WorkshopCatalog, states: readonly EquipmentProject[]): WeaponFileSet[] {
    return states.map(state => {
        const parts = exportFiles(catalog, state);
        if (isConsumableProject(state)) {
            const fixedSlot =
                state.equipmentType === 'tool' && itemProjectBase(catalog, state.item)?.inventorySlot === 'HackingTool' ? ('HackingTool' as const) : undefined;
            return {
                state,
                parts,
                type: {key: state.equipmentType},
                extras: [],
                ...(state.toolFields ? {tools: state.toolFields} : {}),
                ...(fixedSlot ? {fixedSlot} : {})
            };
        }
        // exportFiles 已确认模板存在且有装备行为。
        const template = catalog.templates.find(row => row.id === state.templateId)!;
        const tools = weaponToolExportValues(equipmentBehavior(template).key, state.blockId, state.toolFields);
        return {state, parts, type: equipmentType(state), extras: extraPartSources(catalog, state), ...(tools ? {tools} : {})};
    });
}

/** The part block id each component slot currently holds, keyed by native component. */

/** Merge all fragments into one complete table per native DataBlock kind. A kind the weapons write replaces the
 *  `base` table of that kind; the other base tables pass through unchanged. */
export function mergeNativeTables(
    catalog: WorkshopCatalog | null,
    base: Readonly<Record<string, NativeDataFile>>,
    sets: readonly WeaponFileSet[]
): {tables: Record<string, NativeDataFile>; weapons: {name: string; id: number; type: string}[]} {
    if (sets.length && !catalog) throw Error(authoringText('authoringMessages.weaponPackageFiles.the_weapon_catalog_is_missing_fee0ea', {}));
    const merged: Record<string, NativeDataFile> = {...base},
        tables = new Map<string, NativeTable>(),
        emitted = new Map<string, string>(),
        weapons: {name: string; id: number; type: string}[] = [],
        seen = new Set<number>();
    for (const {state, parts, type} of sets) {
        if (!catalog) throw Error(authoringText('authoringMessages.weaponPackageFiles.the_weapon_catalog_is_missing_fee0ea', {}));
        if (seen.has(state.blockId))
            throw Error(authoringText('authoringMessages.weaponPackageFiles.weapon_id_is_duplicated_change_6baac7', {value1: state.blockId}));
        seen.add(state.blockId);
        // 消耗品没有武器模板：它只带自己那一行物品。
        const template = isConsumableProject(state) ? null : catalog.templates.find(row => row.id === state.templateId);
        if (template === undefined)
            throw Error(authoringText('authoringMessages.weaponPackageFiles.the_weapon_template_is_missing_3791c7', {value1: state.name}));
        for (const [path, contents] of Object.entries(parts)) {
            const match = path.match(/^DataBlocks\/GameData_(\w+)DataBlock_bin\.json$/);
            if (!match) continue;
            const kind = match[1];
            if (!kind) continue;
            const original = catalog.exportBlocks[kind as keyof typeof catalog.exportBlocks];
            if (!original) throw Error(authoringText('authoringMessages.weaponPackageFiles.complete_vanilla_data_is_missing_1483de', {value1: kind}));
            if (!tables.has(kind)) tables.set(kind, nativeTable(original));
            const table = tables.get(kind);
            if (!table) throw Error(authoringText('authoringMessages.weaponPackageFiles.the_game_data_table_could_3309d2', {}));
            for (const block of exportedBlocks(contents)) {
                const key = kind + ':' + block.persistentID,
                    encoded = JSON.stringify(block);
                const previous = emitted.get(key);
                if (previous !== undefined) {
                    if (previous !== encoded)
                        throw Error(
                            authoringText('authoringMessages.weaponPackageFiles.id_conflicts_with_settings_shared_88ca3e', {
                                value1: state.name,
                                value2: kind,
                                value3: block.persistentID
                            })
                        );
                    continue;
                }
                const index = table.Blocks.findIndex(row => row.persistentID === block.persistentID);
                if (index >= 0 && JSON.stringify(table.Blocks[index]) !== encoded)
                    throw Error(
                        authoringText('authoringMessages.weaponPackageFiles.id_conflicts_with_vanilla_data_e8af5b', {
                            value1: state.name,
                            value2: kind,
                            value3: block.persistentID
                        })
                    );
                if (index < 0) table.Blocks.push(block);
                emitted.set(key, encoded);
            }
        }
        weapons.push({name: state.name, id: state.blockId, type: type.key});
    }
    for (const [kind, table] of tables) {
        table.LastPersistentID = Math.max(table.LastPersistentID, ...table.Blocks.map(block => block.persistentID));
        merged[kind] = table as NativeDataFile;
    }
    return {tables: merged, weapons};
}

/** 这把武器自己的手电设置行：只在作者改过手电、导出真的复制了一行时存在，新行 id 就是武器块 id。 */
const flashlightTableFile = 'DataBlocks/GameData_FlashlightSettingsDataBlock_bin.json';
const shipsFlashlightRow = ({parts}: WeaponFileSet) => parts[flashlightTableFile] !== undefined;

/** 一件作品在 Forge 武器文档里的唯一条目：枪声噪声半径、部件姿态、手电设置行引用与工具块共用这一条（模组一个对象只认一个条目），
 *  都没有就是 null。普通装备按装备块 ID 认，消耗品按它自己导出的物品编号认。块按 id 排序，逐次导出逐字相同。 */
type WeaponDocument = Omit<WeaponFieldDocument, 'weapons'> & {
    weapons: (WeaponFieldDocument['weapons'][number] & {fixedSlot?: 'HackingTool'; displayName?: string})[];
};
export function weaponDocument(set: WeaponFileSet): WeaponDocument | null {
    const {state} = set;
    const item = isConsumableProject(state);
    const blocks: Record<string, unknown> = {...weaponToolDocument(item ? {itemId: state.blockId} : {offlineId: state.blockId}, set.tools)?.weapons[0]?.blocks};
    const noise = item ? null : fireNoiseExportBlock(state.fireNoise);
    if (noise) blocks[fireNoiseBlock] = noise;
    const thermal = item ? null : thermalSightExportBlock(state.thermalSight);
    if (thermal) blocks[thermalSightBlock] = thermal;
    const pose = gearPartExportBlock(state, set.extras);
    if (pose) blocks['forge.gearPartCustomization.Block'] = gearPartBlockFields(pose);
    if (shipsFlashlightRow(set)) {
        const row = exportedBlocks(set.parts[flashlightTableFile]!);
        if (row.length !== 1 || row[0]!.persistentID !== set.state.blockId)
            throw Error(authoringText('authoringMessages.weaponPackageFiles.exactly_one_flashlight_settings_entry_3ebf67', {value1: set.state.name}));
        blocks['forge.vanilla.flashlight'] = {m_settingsID: set.state.blockId};
    }
    const mount = item ? null : flashlightMountExport(state.flashlightMount);
    if (mount) blocks['forge.vanilla.flashlight'] = {...(blocks['forge.vanilla.flashlight'] as Record<string, unknown> | undefined), ...mount};
    if (!Object.keys(blocks).length && !set.fixedSlot) return null;
    return {
        schemaVersion: formatVersion,
        weapons: [
            {
                ...(item ? {itemId: state.blockId} : {offlineId: state.blockId}),
                displayName: state.name,
                ...(set.fixedSlot ? {fixedSlot: set.fixedSlot} : {}),
                blocks: Object.fromEntries(
                    Object.keys(blocks)
                        .sort()
                        .map(key => [key, blocks[key]])
                )
            }
        ]
    };
}

/** 作品带的武器属性档案写成运行资源：`<root>/forge/resources/<revision>.resource.forge`。单件武器内容包与 Rundown 包
 *  都从这里取，同一档案在两种包里是同一个文件、同一个 id/revision。同一个包里两件作品不能用同一个档案 id 装不同的值。 */
export async function weaponPropertyProfilePackageFiles(root: string, states: readonly EquipmentProject[]): Promise<Record<string, string>> {
    const owners = states.filter((state): state is WorkshopState => !isConsumableProject(state) && !!state.propertyProfiles?.length);
    if (!owners.length) return {};
    const schema = await loadNativeSchema(),
        files: Record<string, string> = {},
        paths = new Map<string, string>();
    for (const state of owners)
        for (const [path, text] of Object.entries(await weaponPropertyProfileFiles(state, schema, root))) {
            const resource: unknown = JSON.parse(text),
                id = isRecord(resource) && isRecord(resource.reference) ? resource.reference.id : undefined;
            if (typeof id !== 'string') throw Error(authoringText('workshop.profiles.problem.package', {weapon: state.name}));
            const previous = paths.get(id);
            if (previous !== undefined && previous !== path) throw Error(authoringText('workshop.profiles.problem.package', {weapon: state.name}));
            paths.set(id, path);
            files[path] = text;
        }
    return files;
}

/** ForgeEngine (its weapon part) is needed when a weapon document (fire noise, poses, added parts, the flashlight row or tool
 *  values) ships. A consumable's own item row alone is a plain vanilla-format block and needs no Forge reader. */
export function gearPartAttachmentKinds(sets: readonly WeaponFileSet[]): string[] {
    return sets.some(set => weaponDocument(set) !== null) ? ['gear-block'] : [];
}

/** Write one canonical Forge weapon document per work, into the `forge/weapons/` family the mod scans. Equipment
 *  files are named by the block id and keyed by the same offline gear id; a consumable's file is `item-<its own
 *  item id>` and keyed by that item id. Two works of the same tool kind each get their own document. */
export function placeGearPartTransforms(files: Record<string, string>, root: string, sets: readonly WeaponFileSet[]): void {
    const written = new Map<string, string>();
    for (const set of sets) {
        const {state} = set;
        const blockId = String(state.blockId);
        if (!isGearPartBlockId(blockId))
            throw Error(authoringText('authoringMessages.weaponPackageFiles.equipment_id_must_be_a_ce3f3f', {value1: state.name, value2: blockId}));
        const document = weaponDocument(set);
        if (!document) continue;
        const target = `${root}/${weaponDocumentFile(isConsumableProject(state) ? 'item-' + blockId : blockId)}`;
        if (written.has(target))
            throw Error(
                authoringText('authoringMessages.weaponPackageFiles.two_projects_export_equipment_id_90edd2', {
                    value1: blockId,
                    value2: written.get(target),
                    value3: state.name
                })
            );
        written.set(target, state.name);
        files[target] = jsonFileText(document);
    }
}
