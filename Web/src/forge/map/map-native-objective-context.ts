import {t as englishErrorText} from '../../shared/i18n/i18n.ts';
import {blockFor} from './map-native-lookup.ts';
import type {NativeDataBlock, NativeGameData, NativeGameDocument} from './map-native-types.ts';
import type {NativeBlock} from './map-types.ts';
import {isRecord} from '../json.ts';

export interface ObjectiveContext {
    layer: 0 | 1 | 2;
    chainId?: string;
}
export const objectiveLayerKeys = ['MainLayerData', 'SecondaryLayerData', 'ThirdLayerData'] as const;
export const objectiveLayoutKeys = ['LevelLayoutData', 'SecondaryLayout', 'ThirdLayout'] as const;

/** A chained objective entry is one authored native block reference plus its own completion rule. */
interface ObjectiveChainEntry {
    authorId: string;
    fields: NativeBlock;
}
export interface ObjectiveChain {
    main: NativeBlock | null;
    entries: ObjectiveChainEntry[];
}
type ObjectiveContextLayer = 0 | 1 | 2;
export interface ResolvedObjectiveContext {
    context: ObjectiveContext;
    reference: NativeBlock | undefined;
    objective: NativeDataBlock | undefined;
    layout: NativeDataBlock;
    layoutId: number;
    layer: ObjectiveContextLayer;
}

/** Layer data exists on both the authored Rundown fields and the compiled view; `undefined` is a real gap. */
export function objectiveLayerOf(level: NativeBlock, context: ObjectiveContext): NativeBlock | undefined {
    const value = level[objectiveLayerKeys[context.layer]];
    return isRecord(value) ? value : undefined;
}
export function objectiveReference(level: NativeBlock, context: ObjectiveContext): NativeBlock | undefined {
    const layer = objectiveLayerOf(level, context);
    if (!layer) return undefined;
    if (context.chainId !== undefined) {
        const entries = layer.ChainedObjectiveData;
        const reference = Array.isArray(entries) ? entries.find(candidate => isRecord(candidate) && candidate.authorId === context.chainId) : undefined;
        if (!isRecord(reference)) throw Error(englishErrorText('authoringMessages.englisherrors.objectiveChainMissing'));
        return reference;
    }
    return isRecord(layer.ObjectiveData) ? layer.ObjectiveData : undefined;
}
export function resolveObjectiveContext(game: NativeGameDocument, data: NativeGameData, context: ObjectiveContext): ResolvedObjectiveContext {
    if ((context.layer === 1 && game.level.SecondaryLayerEnabled !== true) || (context.layer === 2 && game.level.ThirdLayerEnabled !== true))
        throw Error(englishErrorText('authoringMessages.englisherrors.objectiveLayer'));
    const reference = objectiveReference(game.level, context),
        rawLayoutId = game.level[objectiveLayoutKeys[context.layer]];
    if (typeof rawLayoutId !== 'number' || !Number.isSafeInteger(rawLayoutId) || rawLayoutId <= 0)
        throw Error(englishErrorText('authoringMessages.englisherrors.objectiveLayer'));
    const layout = blockFor(game, data, 'LevelLayout', rawLayoutId);
    if (!layout) throw Error(englishErrorText('authoringMessages.englisherrors.objectiveLayer'));
    const objectiveId = reference?.DataBlockId;
    const objective = typeof objectiveId === 'number' ? blockFor(game, data, 'WardenObjective', objectiveId) : undefined;
    return {context, reference, objective, layout, layoutId: rawLayoutId, layer: context.layer};
}
export function listObjectiveContexts(game: NativeGameDocument, data: NativeGameData): ResolvedObjectiveContext[] {
    const result: ResolvedObjectiveContext[] = [];
    for (const layer of [0, 1, 2] as const) {
        if ((layer === 1 && game.level.SecondaryLayerEnabled !== true) || (layer === 2 && game.level.ThirdLayerEnabled !== true)) continue;
        result.push(resolveObjectiveContext(game, data, {layer}));
        const layerData = game.level[objectiveLayerKeys[layer]];
        const chained = isRecord(layerData) && Array.isArray(layerData.ChainedObjectiveData) ? layerData.ChainedObjectiveData : [];
        for (const reference of chained) {
            if (!isRecord(reference) || typeof reference.authorId !== 'string')
                throw Error(englishErrorText('authoringMessages.englisherrors.objectiveChainMissing'));
            result.push(resolveObjectiveContext(game, data, {layer, chainId: reference.authorId}));
        }
    }
    return result;
}
