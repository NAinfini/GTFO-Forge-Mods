import type {NativeAuthoring} from './map-types.ts';
import type {NativeDataBlock, NativeGameData} from './map-native-types.ts';
import {encodeNativeFields, type NativeBindings} from './map-native-codec.ts';
import {nativeNumber, nativeObject} from './map-native-values.ts';
import {nativeDataBlock} from './map-native-lookup.ts';

/** The module compiler's existing base, not the optional source-preset metadata on a project. */
export const nativeCompilerBasePreset = Object.freeze({id: '31:A:0', rundownId: 31, tier: 'A', index: 0});

/** Resolve the same effective population for the editor and compiler. Only an absent selection
 * inherits the compiler base expedition's actual reference. An explicit bad/empty selection
 * never borrows another population, and reading this projection never edits the author source. */
export function resolveNativeEnemyPopulation(
    authoring: Pick<NativeAuthoring, 'levelFields' | 'blocks'>,
    data: NativeGameData,
    bindings: NativeBindings
): {inherited: boolean; block: NativeDataBlock | undefined} {
    const expedition = nativeObject(authoring.levelFields.Expedition);
    if (authoring.levelFields.Expedition !== undefined && !expedition) return {inherited: false, block: undefined};
    let reference = expedition?.EnemyPopulation;
    const inherited = reference === undefined;
    if (inherited) {
        const tier = nativeDataBlock(data, 'Rundown', nativeCompilerBasePreset.rundownId)?.['Tier' + nativeCompilerBasePreset.tier];
        const level = Array.isArray(tier) ? nativeObject(tier[nativeCompilerBasePreset.index]) : undefined;
        reference = nativeObject(level?.Expedition)?.EnemyPopulation;
    }
    const owned = nativeObject(reference);
    if (!inherited && owned?.$ref === 'block' && typeof owned.id === 'string') {
        const source = authoring.blocks.find(block => block.id === owned.id && block.type === 'EnemyPopulation'),
            binding = bindings.blocks[owned.id];
        return {
            inherited,
            block: source && binding?.type === 'EnemyPopulation' ? {...encodeNativeFields(source.fields, bindings), persistentID: binding.id} : undefined
        };
    }
    const id = nativeNumber(reference);
    return {
        inherited,
        block: id !== undefined && Number.isInteger(id) && id > 0 ? nativeDataBlock(data, 'EnemyPopulation', id) : undefined
    };
}
