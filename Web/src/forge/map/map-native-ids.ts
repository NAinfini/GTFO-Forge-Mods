import {t as englishErrorText} from '../../shared/i18n/i18n.ts';
import type {NativeGameData, NativeGameDocument} from './map-native-types.ts';

/**
 * Survival spawning carries a wave's settings and population reference as `UInt16`: `Mastermind.
 * TriggerSurvivalWave` takes `uint`, but the wave object itself stores `ushort settingsID` /
 * `ushort populationDataID` and the position overload truncates the argument to a word before it
 * reaches `SurvivalWave.Spawn`. An ID above 65535 therefore does not point at the block it names —
 * `3000000 & 0xFFFF` is 50880 — so both tables are allocated inside the same 1–65535 window the game
 * can actually address. Every authored clone of either table takes its ID from here, so no two
 * callers can pick the same one or drift past the window.
 */
export type WaveBlockType = 'SurvivalWaveSettings' | 'SurvivalWavePopulation';
export const waveBlockIdLimit = 65_535;
/** The two tables the wave object addresses with 16 bits. Every place that allocates, renumbers or
 *  validates a wave table id asks this list, so the window cannot be widened in one path alone. */
export const waveBlockTypes: readonly string[] = Object.freeze(['SurvivalWaveSettings', 'SurvivalWavePopulation']);
export type WaveBlockIdAllocator = (type: WaveBlockType) => number;

function waveBlockIdSequence(game: Pick<NativeGameDocument, 'blocks'>, data: NativeGameData, type: WaveBlockType): () => number {
    const occupied = new Set<number>();
    for (const blocks of [game.blocks[type], data[type]?.Blocks])
        for (const block of blocks ?? []) {
            const id = block.persistentID;
            if (Number.isInteger(id) && id >= 1 && id <= waveBlockIdLimit) occupied.add(id);
        }
    let next = 1;
    return () => {
        while (next <= waveBlockIdLimit && occupied.has(next)) next++;
        if (next > waveBlockIdLimit) throw Error(englishErrorText('authoringMessages.englisherrors.waveLimit'));
        const id = next++;
        occupied.add(id);
        return id;
    };
}

/** Snapshot both tables once for an append-only operation. Every new wave ID in that operation must
 *  come through this allocator: it reserves each returned ID immediately, before the caller inserts
 *  its block. Cursors are independent per type and never rescan an occupied prefix. Recreate after
 *  removing/renumbering blocks or inserting IDs from another allocator; never cache across edits. */
export function createWaveBlockIdAllocator(game: Pick<NativeGameDocument, 'blocks'>, data: NativeGameData): WaveBlockIdAllocator {
    const allocate: Record<WaveBlockType, () => number> = {
        SurvivalWaveSettings: waveBlockIdSequence(game, data, 'SurvivalWaveSettings'),
        SurvivalWavePopulation: waveBlockIdSequence(game, data, 'SurvivalWavePopulation')
    };
    return type => allocate[type]();
}

/** The ID one authored block takes: the smallest one in 1–65535 neither the authored document nor the
 *  vanilla data already occupies. A window with no free ID is a refusal, never a wrapped-around ID. */
export function nextWaveBlockId(game: Pick<NativeGameDocument, 'blocks'>, data: NativeGameData, type: WaveBlockType): number {
    return waveBlockIdSequence(game, data, type)();
}
