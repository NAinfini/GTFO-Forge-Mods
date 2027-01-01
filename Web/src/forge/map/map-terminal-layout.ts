import {deepCopyForgeJson} from '../json.ts';
import {requiredNativeObjects} from './map-native-values.ts';
import type {NativeDataBlock} from './map-native-types.ts';
import type {NativeBlock} from './map-types.ts';

// GTFO allocates five UniqueCommand slots per terminal (verified in runtime logs).
export const terminalCommandLimit = 5;
export function partitionTerminalCommands(layout: NativeDataBlock): number {
    let added = 0;
    for (const zone of requiredNativeObjects(layout.Zones, 'layout zones')) {
        const placements = requiredNativeObjects(zone.TerminalPlacements, 'terminal placements'),
            next: NativeBlock[] = [];
        for (const terminal of placements) {
            next.push(terminal);
            const commands = requiredNativeObjects(terminal.UniqueCommands, 'terminal commands');
            if (commands.length <= terminalCommandLimit) continue;
            terminal.UniqueCommands = commands.slice(0, terminalCommandLimit);
            for (let offset = terminalCommandLimit; offset < commands.length; offset += terminalCommandLimit) {
                const copy = deepCopyForgeJson(terminal);
                copy.UniqueCommands = commands.slice(offset, offset + terminalCommandLimit);
                copy.LocalLogFiles = [];
                copy.AreaSeedOffset = (typeof terminal.AreaSeedOffset === 'number' ? terminal.AreaSeedOffset : 0) + next.length;
                copy.MarkerSeedOffset = (typeof terminal.MarkerSeedOffset === 'number' ? terminal.MarkerSeedOffset : 0) + next.length;
                next.push(copy);
                added++;
            }
        }
        zone.TerminalPlacements = next;
    }
    return added;
}
