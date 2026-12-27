import {GenerationRefusal} from './map-generation-plan.ts';
import {nativeObject, nativeObjects, nativeNumber} from './map-native-values.ts';
import {nativeBlockIdentity} from './map-native-identity.ts';
import {blockFor} from './map-native-lookup.ts';
import type {MapProject} from './map-types.ts';
import type {NativeEditingDocument, NativeGameData} from './map-native-types.ts';

/** Native fields are produced in the same compile, then frozen as the plan's input; no tuner input path. */
export function applyGenerationNativeOptions(project: MapProject, game: NativeEditingDocument, data: NativeGameData): void {
    for (const [id, option] of Object.entries(project.generation?.zones ?? {})) {
        const binding = game.bindings.zones[id],
            layout = binding && game.bindings.layouts[binding.layoutId];
        const zone = nativeObjects(game.blocks.LevelLayout?.find(row => row.persistentID === layout?.id)?.Zones).find(row => row.LocalIndex === binding?.index);
        if (!zone) continue;
        for (const [kind, field] of [
            ['zone', 'SubSeed'],
            ['marker', 'MarkerSubSeed'],
            ['light', 'LightsSubSeed']
        ] as const) {
            const seed = option.seeds?.[kind];
            if (seed?.mode === 'fixed') zone[field] = seed.value;
        }
    }
    for (const [key, option] of Object.entries(project.generation?.dimensions ?? {})) {
        if (!option.grid && option.resourceSet === undefined) continue;
        const index = key === 'main' ? 0 : project.native?.dimensions.find(row => row.id === key)?.index;
        const declaration = nativeObjects(game.level.DimensionDatas).find(row => row.DimensionIndex === index);
        const dimension = game.blocks.Dimension?.find(row => row.persistentID === declaration?.DimensionData);
        const settings = nativeObject(dimension?.DimensionData),
            expedition = nativeObject(game.level.Expedition);
        if (index !== 0 && !settings) throw new GenerationRefusal('gen-reference-missing', key);
        const current = index === 0 ? nativeNumber(expedition?.ComplexResourceData) : nativeNumber(settings?.DimensionResourceSetID);
        const id = option.resourceSet ?? current;
        const source = id === undefined ? undefined : blockFor(game, data, 'ComplexResourceSet', id);
        if (!source) throw new GenerationRefusal('gen-resource-missing', key);
        const set = structuredClone(source),
            identity = 'generated:ComplexResourceSet:generation:' + key;
        const number = nativeBlockIdentity(
            'ComplexResourceSet',
            project.id + '/' + identity,
            data,
            new Set((game.blocks.ComplexResourceSet ?? []).map(row => 'ComplexResourceSet:' + row.persistentID))
        );
        set.persistentID = number;
        set.name = identity;
        const config = nativeObject(set.LevelGenConfig);
        if (config && option.grid) config.GridSize = option.grid.size;
        (game.blocks.ComplexResourceSet ??= []).push(set);
        game.bindings.blocks[identity] = {type: 'ComplexResourceSet', id: number, sourceId: option.resourceSet ?? source.persistentID};
        if (index === 0 && expedition) expedition.ComplexResourceData = number;
        else if (settings) settings.DimensionResourceSetID = number;
    }
}
