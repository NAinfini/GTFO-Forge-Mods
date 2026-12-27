import type {NativeDataBlock, NativeGameData, NativeGameDocument} from './map-native-types.ts';
import {isImmutableForgeJson, isRecord} from '../json.ts';
import type {MapProject, NativeBlock} from './map-types.ts';

const nativeIndexes = new WeakMap<object, ReadonlyMap<number, NativeDataBlock>>();
/** Only proven immutable tables may keep an index across reads. Editable tables
 * retain first-match semantics and observe in-place replacement or ID edits. */
export function nativeDataBlock(data: NativeGameData, type: string, id: number): NativeDataBlock | undefined {
    const blocks = data[type]?.Blocks;
    if (!blocks) return;
    if (!isImmutableForgeJson(blocks)) return blocks.find(block => block.persistentID === id);
    let index = nativeIndexes.get(blocks);
    if (!index) {
        const entries = new Map<number, NativeDataBlock>();
        for (const block of blocks) if (!entries.has(block.persistentID)) entries.set(block.persistentID, block);
        nativeIndexes.set(blocks, entries);
        index = entries;
    }
    return index.get(id);
}

/** Read a project-owned block over its catalog source; never change a shared catalog block. */
export function projectNativeBlock(project: MapProject, data: NativeGameData, type: string, reference: unknown): NativeBlock | null {
    const ref = isRecord(reference) ? reference : null,
        owner = ref?.$ref === 'block' ? project.native?.blocks.find(row => row.id === ref.id && row.type === type) : undefined;
    const source = data[type]?.Blocks.find(row => row.persistentID === (owner?.sourceId ?? reference));
    return owner ? {...source, ...owner.fields} : (source ?? null);
}

/** Read authored overrides before vanilla data, without loading authoring or export orchestration. */
export function blockFor(game: Pick<NativeGameDocument, 'blocks'>, data: NativeGameData, type: string, id: number): NativeDataBlock | undefined {
    return game.blocks[type]?.find(block => block.persistentID === id) || nativeDataBlock(data, type, id);
}
