import {isRecord} from './json.ts';
import {nativeEnum, nativeRefTarget, type NativeSchemaFile} from './map/native-schema.ts';
import {resolveResourceClosure} from './resource-composition.ts';
import {defineDataResource} from './lib/data-resource.ts';
import {originalResourcesPath} from './lib/data-resource-paths.ts';

interface OriginalBlockReference {
    type: string;
    id: number;
}
export type OriginalAssetReference =
    | {kind: 'prefab'; path: string; bundle: string; shard: string}
    | {kind: 'bundle'; name: string}
    | {kind: 'shard'; bundle: string; name: string};
type OriginalReference = ({kind: 'block'} & OriginalBlockReference) | OriginalAssetReference;
export type OriginalBlockReader = (type: string, id: number) => Record<string, unknown> | undefined;
export const originalPartTypes = [
    'GearFrontPart',
    'GearReceiverPart',
    'GearStockPart',
    'GearSightPart',
    'GearMagPart',
    'GearFlashlightPart',
    'GearToolMainPart',
    'GearToolGripPart',
    'GearToolDeliveryPart',
    'GearToolPayloadPart',
    'GearToolTargetingPart',
    'GearToolScreenPart',
    'GearMeleeHeadPart',
    'GearMeleeNeckPart',
    'GearMeleeHandlePart',
    'GearMeleePommelPart'
] as const;
const fail = (code: string, detail: string): never => {
    throw Error(code + ': ' + detail);
};
const ordinal = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
export const originalAssetKey = (value: OriginalAssetReference) =>
    JSON.stringify(
        value.kind === 'prefab'
            ? {kind: value.kind, path: value.path, bundle: value.bundle, shard: value.shard}
            : value.kind === 'shard'
              ? {kind: value.kind, bundle: value.bundle, name: value.name}
              : {kind: value.kind, name: value.name}
    );

export function readOriginalAssetReference(value: unknown): OriginalAssetReference {
    if (!isRecord(value) || !['prefab', 'bundle', 'shard'].includes(String(value.kind)))
        return fail('weapon-content-closure-asset', 'Invalid native resource kind');
    const keys = value.kind === 'prefab' ? ['kind', 'path', 'bundle', 'shard'] : value.kind === 'shard' ? ['kind', 'bundle', 'name'] : ['kind', 'name'];
    if (Object.keys(value).length !== keys.length || keys.some(key => typeof value[key] !== 'string'))
        return fail('weapon-content-closure-asset', 'Invalid native resource fields');
    return value as OriginalAssetReference;
}
/** The installed-game blocks gear parts reach, projected to their reference fields (Tools/Forge/build-original-resources.ts). */
export interface OriginalResourceData {
    gameRevision: number;
    schemaSha256: string;
    data: Record<string, Record<string, Record<string, unknown>>>;
}
const originalResources = defineDataResource(originalResourcesPath, (value): OriginalResourceData => {
    if (
        !isRecord(value) ||
        Object.keys(value).length !== 3 ||
        !Number.isInteger(value.gameRevision) ||
        typeof value.schemaSha256 !== 'string' ||
        !isRecord(value.data) ||
        !Object.values(value.data).every(rows => isRecord(rows) && Object.values(rows).every(isRecord))
    )
        throw Error('Invalid original resource projection');
    return value as unknown as OriginalResourceData;
});
/** Loads the projection on first use; only a weapon that adds native parts reads it. */
export async function loadOriginalResourceBlocks(): Promise<OriginalBlockReader> {
    const {data} = await originalResources.load();
    return (type, id) => data[type]?.[String(id)];
}

/** Projection generator and native admission read these same schema-annotated fields, including inactive ones. */
export function projectOriginalResourceBlock(value: Record<string, unknown>, type: string, schema: NativeSchemaFile): Record<string, unknown> {
    const container = (schema.types[type] ?? schema.classes[type])?.fields;
    if (!container) return fail('weapon-content-closure-type', 'Unknown native container ' + type);
    const result: Record<string, unknown> = {};
    for (const field of container) {
        const child = value[field.name];
        if (child === undefined) continue;
        if (
            field.kind === 'ref' ||
            field.kind === 'localizedText' ||
            (type === 'GearPartGeneralData' && ['Model', 'AssetBundle', 'BundleShard'].includes(field.name))
        )
            result[field.name] = child;
        else if (field.kind === 'object' && isRecord(child)) result[field.name] = projectOriginalResourceBlock(child, field.type, schema);
        else if (field.kind === 'list' && Array.isArray(child) && field.item) {
            if (field.item.kind === 'ref' || field.item.kind === 'localizedText') result[field.name] = child;
            else if (field.item.kind === 'object')
                result[field.name] = child.map(row => (isRecord(row) ? projectOriginalResourceBlock(row, field.item!.type, schema) : row));
        }
    }
    return result;
}

export function resolveOriginalResourceClosure(roots: readonly OriginalBlockReference[], schema: NativeSchemaFile, read: OriginalBlockReader) {
    const enumName = (type: string, value: unknown): string => {
        const member = schema.enums[type]?.members.find(row => row.name === value || row.value === value);
        if (!member?.name || (type === 'AssetBundleName' && member.name === 'None')) return fail('weapon-content-closure-asset', 'Invalid ' + type);
        return member.name;
    };
    const nodes = resolveResourceClosure<OriginalReference, {reference: OriginalReference; dependencies: OriginalReference[]}>(
        roots.map(root => ({kind: 'block', ...root})),
        row => JSON.stringify(row),
        (reference, existing) => {
            if (existing) return existing;
            if (reference.kind === 'bundle') return {reference, dependencies: []};
            if (reference.kind === 'shard') return {reference, dependencies: [{kind: 'bundle', name: reference.bundle}]};
            if (reference.kind === 'prefab') return {reference, dependencies: [{kind: 'shard', bundle: reference.bundle, name: reference.shard}]};
            if (
                !Number.isInteger(reference.id) ||
                reference.id <= 0 ||
                reference.id > 0xffffffff ||
                !schema.names[reference.type]?.rows.some(row => row[0] === reference.id)
            )
                return fail('weapon-content-closure-reference', 'Unknown original ' + reference.type + '/' + reference.id);
            const value = read(reference.type, reference.id);
            if (!value) return fail('weapon-content-closure-source-missing', reference.type + '/' + reference.id);
            const dependencies: OriginalReference[] = [];
            const walk = (child: unknown, path: (string | number)[]) => {
                if (Array.isArray(child)) {
                    child.forEach((row, index) => walk(row, [...path, index]));
                    return;
                }
                const target = nativeRefTarget(reference.type, path);
                if (target) {
                    if (typeof child === 'string' && target === 'Text') return;
                    if (typeof child !== 'number' || !Number.isInteger(child) || child < 0 || child > 0xffffffff)
                        return fail('weapon-content-closure-type', reference.type + '/' + reference.id + '.' + path.join('.'));
                    if (child) dependencies.push({kind: 'block', type: target, id: child});
                    return;
                }
                if (!isRecord(child)) return;
                // Exact General-data containers, including tool variant Data entries; no field-name reference inference.
                const selectors = ['Model', 'AssetBundle', 'BundleShard'];
                if (selectors.some(name => Object.hasOwn(child, name))) {
                    const missing = selectors.filter(name => !Object.hasOwn(child, name));
                    if (missing.length)
                        return fail(
                            'weapon-content-closure-asset',
                            'Missing native resource selector: ' +
                                missing.map(name => reference.type + '/' + reference.id + '.' + [...path, name].join('.')).join(', ')
                        );
                    if (typeof child.Model !== 'string' || !/^Assets\/[^\r\n]+\.prefab$/.test(child.Model))
                        return fail('weapon-content-closure-asset', 'Invalid native prefab');
                    dependencies.push({
                        kind: 'prefab',
                        path: child.Model,
                        bundle: enumName('AssetBundleName', child.AssetBundle),
                        shard: enumName('AssetBundleShard', child.BundleShard)
                    });
                }
                for (const [name, row] of Object.entries(child)) walk(row, [...path, name]);
            };
            walk(projectOriginalResourceBlock(value, reference.type, schema), []);
            return {reference, dependencies};
        },
        (_reference, value) => value.dependencies,
        {maxDefinitions: 1024, allowCycles: true}
    );
    return {
        originalReferences: nodes
            .flatMap(({reference}) => (reference.kind === 'block' ? [{type: reference.type, id: reference.id}] : []))
            .sort((a, b) => ordinal(a.type, b.type) || a.id - b.id),
        originalResources: nodes
            .flatMap(({reference}) => (reference.kind !== 'block' ? [reference] : []))
            .sort((a, b) => ordinal(originalAssetKey(a), originalAssetKey(b)))
    };
}

export function addedPartResourceRoots(content: Record<string, unknown>): OriginalBlockReference[] {
    const document = content.fields;
    if (!isRecord(document) || !Array.isArray(document.weapons)) return [];
    const roots: OriginalBlockReference[] = [];
    for (const weapon of document.weapons) {
        if (!isRecord(weapon) || !isRecord(weapon.blocks)) continue;
        const customization = weapon.blocks['forge.gearPartCustomization.Block'];
        if (!isRecord(customization) || customization.AddedParts === undefined) continue;
        if (!Array.isArray(customization.AddedParts) || customization.AddedParts.length > 16)
            return fail('weapon-content-added-part-reference', 'Invalid added parts');
        for (const part of customization.AddedParts) {
            const component = isRecord(part) ? nativeEnum('eGearComponent')?.members.find(row => row.value === part.PartType)?.name : undefined;
            const type = 'Gear' + component;
            if (!isRecord(part) || !(originalPartTypes as readonly string[]).includes(type) || typeof part.PartID !== 'number')
                return fail('weapon-content-added-part-reference', 'Invalid native part');
            roots.push({type, id: part.PartID});
        }
    }
    return roots;
}

/** Read direct declarations from typed authored fields, never from the caller's declaration list. */
export function authoredOriginalResourceRoots(content: Record<string, unknown>, schema: NativeSchemaFile): OriginalBlockReference[] {
    if (!Array.isArray(content.blocks)) return [];
    const own = new Map(
        content.blocks.flatMap(row => (isRecord(row) && typeof row.id === 'string' && typeof row.type === 'string' ? [[row.id, row.type] as const] : []))
    );
    const references = new Map<string, OriginalBlockReference>();
    const reference = (value: unknown, type: string) => {
        if (isRecord(value) && value.$ref === 'block') {
            if (Object.keys(value).length !== 2 || typeof value.id !== 'string' || own.get(value.id) !== type)
                return fail('weapon-content-closure-type', 'Wrong native type: ' + type);
            return;
        }
        if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 0xffffffff)
            return fail('weapon-content-closure-type', 'Invalid numeric ' + type + ' reference');
        if (value) {
            if (!schema.names[type]?.rows.some(row => row[0] === value))
                return fail('weapon-content-closure-reference', 'Unknown original ' + type + '/' + value);
            references.set(type + '/' + value, {type, id: value});
        }
    };
    const noReferences = (value: unknown): void => {
        if (Array.isArray(value)) value.forEach(noReferences);
        else if (isRecord(value)) {
            if (Object.hasOwn(value, '$ref')) return fail('weapon-content-closure-type', 'Reference outside a typed native field');
            Object.values(value).forEach(noReferences);
        }
    };
    const walk = (value: unknown, type: string, path: (string | number)[] = []): void => {
        if (Array.isArray(value)) {
            value.forEach((row, index) => walk(row, type, [...path, index]));
            return;
        }
        const target = nativeRefTarget(type, path);
        if (target) {
            if (typeof value === 'string' && target === 'Text') return;
            reference(value, target);
            return;
        }
        if (isRecord(value)) {
            if (Object.hasOwn(value, '$ref')) return fail('weapon-content-closure-type', 'Reference outside a typed native field');
            for (const [key, child] of Object.entries(value)) walk(child, type, [...path, key]);
        }
    };
    for (const block of content.blocks) {
        if (!isRecord(block) || typeof block.type !== 'string' || !isRecord(block.fields)) return fail('weapon-content-closure-type', 'Invalid native block');
        const {GearJSON, ...fields} = block.fields;
        walk(block.type === 'PlayerOfflineGear' ? fields : block.fields, block.type);
        if (block.type !== 'PlayerOfflineGear') continue;
        if (!isRecord(GearJSON) || !isRecord(GearJSON.Packet) || !isRecord(GearJSON.Packet.Comps))
            return fail('weapon-content-closure-type', 'Invalid gear components');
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
        for (const component of Object.values(GearJSON.Packet.Comps)) {
            if (!isRecord(component)) {
                noReferences(component);
                continue;
            }
            const name = schema.enums.eGearComponent?.members.find(row => row.value === component.c)?.name;
            if (!name || name === 'None' || name === 'FireMode' || name.endsWith('Type')) {
                noReferences(component.v);
                continue;
            }
            const type =
                aliases[name] ??
                (name.startsWith('Decal')
                    ? 'GearDecal'
                    : name.endsWith('Perk') || name.startsWith('PlatformPerk')
                      ? 'GearPerk'
                      : name.includes('Attachment')
                        ? 'GearPartAttachment'
                        : 'Gear' + name);
            reference(component.v, type);
            for (const [key, value] of Object.entries(component)) if (key !== 'c' && key !== 'v') noReferences(value);
        }
        for (const [key, value] of Object.entries(GearJSON)) if (key !== 'Packet') noReferences(value);
        for (const [key, value] of Object.entries(GearJSON.Packet)) if (key !== 'Comps') noReferences(value);
    }
    if (isRecord(content.fields) && Array.isArray(content.fields.weapons))
        for (const weapon of content.fields.weapons) {
            if (!isRecord(weapon) || !isRecord(weapon.blocks)) return fail('weapon-content-closure-type', 'Invalid Forge weapon fields');
            const primary = content.blocks.filter(row => isRecord(row) && typeof row.id === 'string' && !row.id.includes('#'));
            const main = primary.length === 1 && isRecord(primary[0]) ? primary[0] : undefined;
            if (!main || (main.type !== 'Item' && main.type !== 'PlayerOfflineGear'))
                return fail('weapon-content-closure-type', 'Invalid equipment main block');
            const selector = main.type === 'Item' ? 'itemId' : 'offlineId',
                other = main.type === 'Item' ? 'offlineId' : 'itemId';
            const selected = weapon[selector];
            if (Object.hasOwn(weapon, other) || !isRecord(selected) || selected.$ref !== 'block' || selected.id !== main.id)
                return fail('weapon-content-closure-type', 'Forge weapon fields must select their own main block');
            reference(selected, main.type);
            for (const [block, fields] of Object.entries(weapon.blocks)) {
                if (!isRecord(fields)) return fail('weapon-content-closure-type', 'Invalid Forge weapon fields');
                for (const [key, value] of Object.entries(fields)) {
                    if (block === 'forge.etc.Sentry' && key === 'ArchetypeID') reference(value, 'Archetype');
                    else if (block === 'forge.vanilla.flashlight' && key === 'm_settingsID') reference(value, 'FlashlightSettings');
                    else noReferences(value);
                }
            }
        }
    for (const root of addedPartResourceRoots(content)) reference(root.id, root.type);
    return [...references.values()];
}
