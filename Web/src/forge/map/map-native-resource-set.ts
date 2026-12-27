import type {MapProject, NativeBlock} from './map-types.ts';
import type {NativeGameData} from './map-native-types.ts';
import {nativeObject, nativeObjects, nativeString} from './map-native-values.ts';

/** The same effective resource set for export and boundary previews, including authored overrides. */
export function effectiveComplexResourceSet(
    project: Pick<MapProject, 'native' | 'generation'>,
    data: NativeGameData,
    entryPrefab: string,
    encode: (fields: NativeBlock) => NativeBlock = fields => fields
): NativeBlock | undefined {
    const expedition = nativeObject(project.native?.levelFields.Expedition);
    if (project.native?.levelFields.Expedition !== undefined && !expedition) return undefined;
    const reference = project.generation?.dimensions?.main?.resourceSet ?? expedition?.ComplexResourceData,
        authored = nativeObject(reference);
    if (authored?.$ref === 'block' && typeof authored.id === 'string') {
        const block = project.native?.blocks.find(row => row.id === authored.id && row.type === 'ComplexResourceSet');
        return block ? encode(block.fields) : undefined;
    }
    const blocks = data.ComplexResourceSet?.Blocks;
    return reference === undefined
        ? blocks?.find(block => nativeObjects(block.ElevatorShafts_1x1).some(row => nativeString(row.Prefab)?.toLowerCase() === entryPrefab.toLowerCase()))
        : typeof reference === 'number'
          ? blocks?.find(block => block.persistentID === reference)
          : undefined;
}

/** LoadFromAssetShards adds each cap to its SubComplex and All; GetRandomPrefab retries All. */
export function nativeCapPrefabs(resources: NativeBlock | undefined, subComplex: number | undefined): string[] {
    return nativeResourcePrefabs(resources, 'PlugCaps', subComplex);
}
export function nativeResourcePrefabs(resources: NativeBlock | undefined, pool: string, subComplex: number | undefined): string[] {
    if (!resources || subComplex === undefined) return [];
    const rows = nativeObjects(resources[pool]),
        own = rows.filter(row => row.SubComplex === subComplex || subComplex === 5);
    return [...new Set((own.length ? own : rows).flatMap(row => (typeof row.Prefab === 'string' ? [row.Prefab.toLowerCase()] : [])))];
}
