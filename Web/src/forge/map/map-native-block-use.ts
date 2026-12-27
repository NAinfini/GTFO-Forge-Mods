import {nativeDependencies, referenceType} from './map-native-references.ts';
import type {NativeGameData, NativeGameDocument} from './map-native-types.ts';

/** Includes all authored blocks, even those not currently reachable from the level. */
export function isExclusiveNativeBlock(game: NativeGameDocument, data: NativeGameData, type: string | null, id: number | null | undefined): boolean {
    if (!type || !id || !game.blocks[type]?.some(block => block.persistentID === id) || data[type]?.Blocks.some(block => block.persistentID === id))
        return false;
    let references = 0;
    const count = (value: unknown, owner: string, path: (string | number)[] = []): void => {
        // 列表项也算引用（`Retrieve_Items` 这类数字列表）：独占判定漏掉它们会把共享块当成独占。
        if (Array.isArray(value)) {
            value.forEach((child, index) => {
                const target = [...path, index];
                if (referenceType(owner, target) === type && child === id) references++;
                else count(child, owner, target);
            });
            return;
        }
        if (!value || typeof value !== 'object') return;
        for (const [key, child] of Object.entries(value)) {
            const target = [...path, key];
            if (referenceType(owner, target) === type && child === id) references++;
            else count(child, owner, target);
        }
    };
    count(game.level, 'Rundown');
    const dependencies = new Map(nativeDependencies(game, data).blocks.map(entry => [entry.type + ':' + entry.id, entry]));
    for (const [blockType, values] of Object.entries(game.blocks)) {
        for (const block of values) dependencies.set(blockType + ':' + block.persistentID, {type: blockType, id: block.persistentID, block});
    }
    for (const {type: blockType, block} of dependencies.values()) count(block, blockType);
    return references === 1;
}
