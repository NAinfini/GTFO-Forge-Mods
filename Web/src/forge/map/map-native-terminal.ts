import {deepCopyForgeJson} from '../json.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {nativeObject, requiredNativeObjects} from './map-native-values.ts';
import type {NativeGameData} from './map-native-types.ts';
import type {NativeBlock} from './map-types.ts';
import {copyNativeAuthoredValue} from './map-native-codec.ts';

/** LG_ComputerTerminal.IsValidStartState accepts only Sleeping and AudioLoopError. */
export const isValidTerminalStartingState = (value: unknown): value is 0 | 10 => value === 0 || value === 10;

/** A fresh normal terminal; commands remain owned by their respective authors. */
export function createTerminalPlacement(data: NativeGameData): NativeBlock {
    const layouts = data.LevelLayout;
    if (!layouts) throw Error(t('authoringMessages.mapNativeTerminal.missing_native_level_layout_data_3bfb2b'));
    const sample = layouts.Blocks.flatMap(block => requiredNativeObjects(block.Zones, 'layout zones')).flatMap(zone =>
        requiredNativeObjects(zone.TerminalPlacements, 'terminal placements')
    )[0];
    if (!sample) throw Error(t('authoringMessages.mapNativeTerminal.missing_native_terminal_template_d00840'));
    const terminal = deepCopyForgeJson(sample);
    const startingState = nativeObject(terminal.StartingStateData);
    if (!startingState) throw Error(t('authoringMessages.mapNativeTerminal.native_terminal_template_is_missing_60134b'));
    terminal.UniqueCommands = [];
    terminal.LocalLogFiles = [];
    terminal.PlacementWeights = {Start: 1, Middle: 0, End: 0};
    terminal.AreaSeedOffset = 0;
    terminal.MarkerSeedOffset = 0;
    startingState.PasswordProtected = false;
    startingState.StartingState = 0;
    return copyNativeAuthoredValue(terminal);
}
