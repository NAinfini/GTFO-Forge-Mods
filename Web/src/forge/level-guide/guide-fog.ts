import {formatVersion} from '../forge-version.ts';
import {isRecord} from '../json.ts';
import {nativeFogPreview} from '../map/map-fog-preview.ts';
import type {NativeGameData, NativeGameDocument} from '../map/map-native-types.ts';
import type {ReadyGuideTerrain} from './guide-terrain.ts';
import {resolveDimensionBaseline, type DimensionBaselineLibrary} from '../map/dimension-baselines.ts';
import {officialLevelCode} from '../map/map-vanilla-dimensions.ts';

/** Resolve the official code from the game's descriptive prefix, not a parallel rundown-ID table. */
function guideFogGame(level: string, data: NativeGameData): NativeGameDocument {
    let match: NativeGameDocument | null = null;
    for (const rundown of data.Rundown.Blocks)
        for (const tier of ['A', 'B', 'C', 'D', 'E']) {
            const entries = rundown['Tier' + tier];
            if (!Array.isArray(entries)) continue;
            for (const [index, entry] of entries.entries()) {
                if (isRecord(entry) && officialLevelCode(entry, index) === level) {
                    if (match) throw Error('Official fog level is ambiguous: ' + level);
                    match = {version: formatVersion, presetId: level, tier, level: entry, blocks: {}};
                }
            }
        }
    if (!match) throw Error('Official fog level is missing: ' + level);
    return match;
}

export function guideFogPreview(terrain: ReadyGuideTerrain, data: NativeGameData, library: DimensionBaselineLibrary, dimension: number) {
    const preview = nativeFogPreview(guideFogGame(terrain.level, data), data, dimension);
    const baseline = resolveDimensionBaseline(library, {
        gameRevision: terrain.gameRevision,
        gameBuild: terrain.gameBuild,
        level: terrain.level,
        generationId: terrain.generationId,
        dimensionIndex: dimension
    });
    return {...preview, baseline, groundY: baseline.groundY};
}
