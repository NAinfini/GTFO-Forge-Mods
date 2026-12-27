import {readWeaponFileSets, weaponDocument, type WeaponFileSet} from './weapon-package-files.ts';
import {contentDataBlockId} from '../../forge/content-pack.ts';
import {ensureContentIds, issuedContentId} from '../../forge/content-ids.ts';
import {canonicalizeNativeValue, loadNativeSchema, nativeEnum, nativeRefTarget} from '../../forge/map/native-schema.ts';
import {isRecord} from '../../forge/json.ts';
import {
    exportWeaponSurfaces,
    isConsumableProject,
    weaponNativeOriginal,
    type EquipmentProject,
    type WorkshopCatalog
} from '../../forge/equipment/workshop-data.ts';
import {itemProjectBase} from '../../forge/equipment/consumable-data.ts';
import {weaponNativeTables} from '../../forge/equipment/weapon-native-tables.ts';
import {compileModelAttachments, type NativeModelBindingResolver} from '../../forge/model-assembly.ts';
import {exportGunGrips, exportGunPartPoints} from '../../forge/equipment/whole-gun.ts';
import {formatVersion} from '../../forge/forge-version.ts';

// eGearComponent values come from native-schema.json; these table targets are the ones read by
// GearPartExtraAssets.GeneralData, confirmed by native-runtime.json and the game dump.
const addedPartTypes: Record<string, string> = {
    FrontPart: 'GearFrontPart',
    ReceiverPart: 'GearReceiverPart',
    StockPart: 'GearStockPart',
    SightPart: 'GearSightPart',
    MagPart: 'GearMagPart',
    FlashlightPart: 'GearFlashlightPart',
    ToolMainPart: 'GearToolMainPart',
    ToolGripPart: 'GearToolGripPart',
    ToolDeliveryPart: 'GearToolDeliveryPart',
    ToolPayloadPart: 'GearToolPayloadPart',
    ToolTargetingPart: 'GearToolTargetingPart',
    ToolScreenPart: 'GearToolScreenPart',
    MeleeHeadPart: 'GearMeleeHeadPart',
    MeleeNeckPart: 'GearMeleeNeckPart',
    MeleeHandlePart: 'GearMeleeHandlePart',
    MeleePommelPart: 'GearMeleePommelPart'
};

/** Compile the same single-work fragments used by the game-package writer. GearJSON is an object here,
 * so its owned component references survive until the consumer resolves and encodes the native string. */
export async function compiledWeaponContent(id: string, catalog: WorkshopCatalog, state: EquipmentProject, modelBindingResolver?: NativeModelBindingResolver) {
    const set = readWeaponFileSets(catalog, [state])[0]!;
    return compiledWeaponContentFromFileSet(id, catalog, set, modelBindingResolver);
}

/** Rundown export already read the selected work's fragments once. Reuse that exact snapshot so the
 * standalone and Rundown paths share one compiler without regenerating native fragments. */
export async function compiledWeaponContentFromFileSet(
    id: string,
    catalog: WorkshopCatalog,
    set: WeaponFileSet,
    modelBindingResolver?: NativeModelBindingResolver
) {
    const schema = await loadNativeSchema(),
        {state} = set;
    // The actual project structure selects the native main table. Both Item-backed hacking tools
    // and offline-gear tools use the weapon content domain; a displayed category cannot identify it.
    const item = isConsumableProject(state),
        primaryType = item ? 'Item' : 'PlayerOfflineGear';
    const template = item ? undefined : catalog.templates.find(row => row.id === state.templateId)!;
    const sources: Record<string, number | undefined> = item
        ? {Item: itemProjectBase(catalog, state.item)?.item}
        : {
              PlayerOfflineGear: template!.gear.persistentID,
              GearCategory: template!.category.persistentID,
              Archetype: template!.archetype?.persistentID,
              MeleeArchetype: template!.archetype?.persistentID,
              Recoil: template!.archetype && 'RecoilDataID' in template!.archetype ? Number(template!.archetype.RecoilDataID) : undefined
          };
    if (!isConsumableProject(state))
        for (const table of weaponNativeTables()) {
            const source = weaponNativeOriginal(catalog, template!, state, table)?.persistentID;
            if (typeof source === 'number') sources[table.kind] = source;
        }
    const blocks = Object.entries(set.parts).flatMap(([file, text]) => {
        const type = file.match(/^DataBlocks\/GameData_(\w+)DataBlock_bin\.json$/)?.[1];
        if (!type) return [];
        const value: unknown = JSON.parse(text);
        if (!isRecord(value) || !Array.isArray(value.Blocks) || value.Blocks.length !== 1 || !isRecord(value.Blocks[0]))
            throw Error('Expected one authored weapon block: ' + type);
        const {persistentID, Index: _index, ...fields} = value.Blocks[0];
        if (persistentID !== state.blockId) throw Error('Weapon block identity differs: ' + type);
        const sourceId = sources[type];
        const blockId = contentDataBlockId(id, type, primaryType);
        // Item's publicName remains its visible title. Its registered name is the stable identity,
        // matching ForgeWeapon's native materialization and allowing equal visible titles.
        if (item) fields.name = blockId;
        return [{id: blockId, type, ...(sourceId ? {sourceId} : {}), fields}];
    });
    const own = new Map(blocks.map(block => [block.type, block.id]));
    if (item ? blocks.length !== 1 || !own.has('Item') : !own.has('PlayerOfflineGear') || !own.has('GearCategory'))
        throw Error('Invalid authored equipment main blocks.');
    // The site issues the numbers and keeps them unique per native table; only an original row that already holds an issued number needs checking here.
    await ensureContentIds(
        blocks.map(block => ({id: block.id, type: block.type})),
        state.contentIds
    );
    const vanilla = Object.entries(catalog.exportBlocks).flatMap(([type, file]) => file.Blocks.map(row => ({type, id: row.persistentID})));
    for (const block of blocks) {
        const number = issuedContentId(block.id, block.type);
        if (vanilla.some(row => row.type === block.type && row.id === number))
            throw Error(`content-id-collision: ${block.id} conflicts with vanilla:${block.type}/${number}`);
    }
    const originals = new Map<string, {type: string; id: number}>();
    const ref = (type: string, value: number, owned = true): unknown => {
        const stable = owned && value === state.blockId ? own.get(type) : undefined;
        if (stable) return {$ref: 'block', id: stable};
        if (value !== 0) originals.set(type + ':' + value, {type, id: value});
        return value;
    };
    const rewrite = (value: unknown, type: string, path: (string | number)[] = []): unknown => {
        const target = nativeRefTarget(type, path);
        if (target && typeof value === 'number') return ref(target, value);
        if (Array.isArray(value)) return value.map((child, index) => rewrite(child, type, [...path, index]));
        if (isRecord(value)) return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, rewrite(child, type, [...path, key])]));
        return value;
    };
    const componentType = (value: number): string | null => {
        const name = nativeEnum('eGearComponent')?.members.find(row => row.value === value)?.name;
        if (!name || name === 'None' || name === 'FireMode' || name.endsWith('Type')) return null;
        const aliases: Record<string, string> = {
            Category: 'GearCategory',
            BaseItem: 'Item',
            AudioSetting: 'WeaponAudio',
            MuzzleFlash: 'WeaponMuzzleFlash',
            ShellCasing: 'WeaponShellCasing',
            Pattern: 'GearPattern',
            Palette: 'GearPalette',
            ItemFPSSettings: 'ItemFPSSettings'
        };
        return (
            aliases[name] ??
            (name.startsWith('Decal')
                ? 'GearDecal'
                : name.endsWith('Perk') || name.startsWith('PlatformPerk')
                  ? 'GearPerk'
                  : name.includes('Attachment')
                    ? 'GearPartAttachment'
                    : 'Gear' + name)
        );
    };
    for (const block of blocks) {
        block.fields = rewrite(block.fields, block.type) as Record<string, unknown>;
        canonicalizeNativeValue(block.type, block.fields);
        if (block.type !== 'PlayerOfflineGear') continue;
        const gear: unknown = JSON.parse(String(block.fields.GearJSON));
        if (!isRecord(gear) || !isRecord(gear.Packet) || !isRecord(gear.Packet.Comps)) throw Error('Invalid authored gear packet.');
        for (const component of Object.values(gear.Packet.Comps))
            if (isRecord(component) && typeof component.c === 'number' && typeof component.v === 'number') {
                const type = componentType(component.c);
                if (type) component.v = ref(type, component.v);
            }
        block.fields.GearJSON = gear;
    }
    const document = weaponDocument(set);
    if (document) {
        const entry = document.weapons[0]! as unknown as Record<string, unknown>;
        entry[item ? 'itemId' : 'offlineId'] = {$ref: 'block', id};
        const fields = entry.blocks as Record<string, Record<string, unknown>>;
        for (const values of Object.values(fields)) {
            if (values.ArchetypeID === state.blockId) values.ArchetypeID = ref('Archetype', state.blockId);
            if (values.m_settingsID === state.blockId) values.m_settingsID = ref('FlashlightSettings', state.blockId);
        }
        const added = fields['forge.gearPartCustomization.Block']?.AddedParts;
        if (Array.isArray(added))
            for (const part of added) {
                const name =
                    isRecord(part) && typeof part.PartType === 'number'
                        ? nativeEnum('eGearComponent')?.members.find(row => row.value === part.PartType)?.name
                        : null;
                const type = name ? addedPartTypes[name] : undefined;
                if (
                    !isRecord(part) ||
                    !type ||
                    !schema.types[type] ||
                    typeof part.PartID !== 'number' ||
                    !Number.isInteger(part.PartID) ||
                    part.PartID <= 0 ||
                    part.PartID > 0xffff ||
                    !schema.names[type]?.rows.some(row => row[0] === part.PartID)
                )
                    throw Error('weapon-content-added-part-reference: invalid original part type or ID.');
                // AddedParts select unmodified original models, even when an editor number equals an owned row.
                ref(type, part.PartID, false);
            }
    }
    const models = await compileModelAttachments(state.modelAttachments ?? [], 'weapon', modelBindingResolver);
    // The whole gun: ForgeVisual's grip table for the one library model that stands for the gun (forge-gun-grips schema 2).
    const weapon = isConsumableProject(state) ? null : state;
    const gunGrips = weapon && exportGunGrips(weapon.wholeGun, weapon.modelAttachments ?? [], weapon.parts);
    const gunPartPoints = weapon && exportGunPartPoints(weapon.partPoints, weapon.modelAttachments ?? []);
    return {
        schemaVersion: formatVersion,
        blocks: blocks.sort((a, b) => (a.type < b.type ? -1 : a.type > b.type ? 1 : 0)),
        originalReferences: [...originals.values()].sort((a, b) => (a.type < b.type ? -1 : a.type > b.type ? 1 : 0) || a.id - b.id),
        ...(document ? {fields: document} : {}),
        ...exportWeaponSurfaces(catalog, state),
        ...(models.modelAssemblies.length ? models : {}),
        ...(gunGrips ? {gunGrips} : {}),
        ...(gunPartPoints ? {gunPartPoints} : {}),
        ...(weapon?.handShapes ? {gunHands: {...weapon.handShapes}} : {}),
        ...(weapon?.gunFollowers?.length ? {gunFollowers: [...weapon.gunFollowers]} : {})
    };
}
