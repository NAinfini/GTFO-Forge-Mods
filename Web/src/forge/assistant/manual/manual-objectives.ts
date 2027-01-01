import {scanSeconds} from '../../map/map-scan-preview.ts';
import {nativeNumber, nativeObjects} from '../../map/map-native-values.ts';
import type {NativeDataBlock, NativeGameData} from '../../map/map-native-types.ts';
import type {ManualTopic} from './manual-types.ts';
import {blockOf, call, fmt, idsNote, itemName, levelCountNote, nameOf, num, quantile, spread, table, tally, vanillaLevels} from './manual-data.ts';

/** One objective type: what the players do, what the level must hold, and what is easily forgotten. `values` reads the vanilla blocks of the type. */
interface ObjectiveNote {
    type: number;
    name: string;
    play: string;
    needs: string;
    watch?: string;
    values?: (blocks: readonly NativeDataBlock[], data: NativeGameData) => string;
    calls: readonly string[];
}
const field = (blocks: readonly NativeDataBlock[], name: string): string => spread(blocks.map(block => num(block[name])).filter(value => value > 0));
const items = (blocks: readonly NativeDataBlock[], data: NativeGameData, read: (block: NativeDataBlock) => number[], count: number): string =>
    tally(blocks.flatMap(read).filter(id => id > 0))
        .slice(0, count)
        .map(([id]) => `${id} ${itemName(data, id)}`)
        .join(', ');
const waveValues = (blocks: readonly NativeDataBlock[], name: string): string =>
    spread(blocks.flatMap(block => nativeObjects(block.ReactorWaves).map(wave => num(wave[name]))).filter(value => value > 0));
const form = (args: Record<string, unknown>): string => call('objective_setForm', {layer: 0, ...args});
/** The form alone, for the types after the first that shows the whole call. */
const shortForm = (args: Record<string, unknown>): string => '    form ' + JSON.stringify(args).slice(1, -1);
const placements = (...groups: string[][]): string => call('objective_setPlacements', {layer: 0, groups});

const notes: readonly ObjectiveNote[] = [
    {
        type: 0,
        name: 'HSU sample',
        play: 'find the right HSU among many, scan, take the sample, leave',
        needs: 'ordinary HSUs in the target zone and around it (rooms with place:hsu), the list = where the right one is',
        calls: [call('objective_setPlacements', {layer: 0, groups: [['ZONE']], hsus: [{zone: 'ZONE', count: 6}]})]
    },
    {
        type: 1,
        name: 'Reactor startup',
        play: 'REACTOR_STARTUP at the reactor, survive each wave, type the code with REACTOR_VERIFY',
        needs: 'a reactor room (env:reactor); a code in another zone needs a terminal there',
        values: blocks =>
            `waves ${spread(blocks.map(block => nativeObjects(block.ReactorWaves).length))}, warm-up ${waveValues(blocks, 'Warmup')} s, attack ${waveValues(blocks, 'Wave')} s, verify ${waveValues(blocks, 'Verify')} s`,
        watch: 'new waves have no enemies until you give them some',
        calls: [call('reactorWave_set', {layer: 0, wave: 0, warmup: 30, length: 60, verify: 45, waves: ['WAVE'], codeZone: 'ZONE'})]
    },
    {
        type: 2,
        name: 'Reactor shutdown',
        play: 'REACTOR_SHUTDOWN, then hold out through the scan and the waves you set',
        needs: 'a reactor room; enemies are the start waves (objective_setWaves)',
        calls: [call('objective_setWaves', {layer: 0, phase: 'activate', waves: ['WAVE'], alarm: true})]
    },
    {
        type: 3,
        name: 'Gather items',
        play: 'collect enough small items from boxes and lockers',
        needs: 'containers; spawnCount >= requiredCount, maxPerZone x zones >= spawnCount; zones that allow small pickups',
        values: (blocks, data) =>
            `need ${field(blocks, 'Gather_RequiredCount')} of ${field(blocks, 'Gather_SpawnCount')}, items ${items(blocks, data, block => [num(block.Gather_ItemId)], 3)}`,
        calls: [form({gather: {itemId: 128, requiredCount: 4, spawnCount: 6, maxPerZone: 3}})]
    },
    {
        type: 4,
        name: 'Explore and extract',
        play: 'get to the exit alive',
        needs: 'an exit far from the start, best a vanilla exit room',
        calls: [call('extraction_useRoom', {room: 'ROOM'})]
    },
    {
        type: 5,
        name: 'Task terminal',
        play: 'find the terminal and type the command; what it does is up to its events',
        needs: 'one terminal; give all seven values',
        watch: 'the command alone does nothing: add effects at activate or win',
        calls: [
            shortForm({
                terminal: {
                    createTerminal: true,
                    zoneIndex: 1,
                    command: 'OPEN_FLOODGATE',
                    description: 'Opens the gate',
                    outputs: ['Gate opening'],
                    commandRule: 0,
                    scanId: 0
                }
            })
        ]
    },
    {
        type: 6,
        name: 'Retrieve items',
        play: 'find big items and carry them into the exit scan',
        needs: 'one placement list per item; a clear way back for a carrier',
        values: (blocks, data) =>
            `${spread(blocks.map(block => (Array.isArray(block.Retrieve_Items) ? block.Retrieve_Items.length : 0)))} items: ${items(blocks, data, block => (Array.isArray(block.Retrieve_Items) ? block.Retrieve_Items.map(id => nativeNumber(id) ?? 0) : []), 3)}`,
        calls: [shortForm({retrieve: {items: [154, 154]}}), placements(['ZONE'], ['ZONE'])]
    },
    {
        type: 7,
        name: 'Power cell distribution',
        play: 'the cells come down with the team; carry each to its generator',
        needs: 'one list per cell, in zones that can hold a generator (place:generator)',
        values: blocks => `cells ${field(blocks, 'PowerCellsToDistribute')}`,
        calls: [shortForm({powerCells: {cellCount: 2}})]
    },
    {
        type: 8,
        name: 'Terminal uplink',
        play: 'UPLINK_CONNECT with the address, then UPLINK_VERIFY each code while waves come',
        needs: 'one list per uplink terminal; waves at activate; a room to defend',
        values: blocks => `terminals ${field(blocks, 'Uplink_NumberOfTerminals')}, codes ${field(blocks, 'Uplink_NumberOfVerificationRounds')}`,
        calls: [shortForm({uplink: {terminalCount: 1, verificationRounds: 4}})]
    },
    {
        type: 9,
        name: 'Central generator cluster',
        play: 'bring the cells scattered around to one cluster',
        needs: 'a room with a cluster (place:generator-cluster); at least as many cells as generators',
        values: blocks =>
            `generators ${field(blocks, 'CentralPowerGenClustser_NumberOfGenerators')}, cells ${field(blocks, 'CentralPowerGenClustser_NumberOfPowerCells')}`,
        calls: [shortForm({generator: {generatorCount: 3, cellCount: 3, clusterPlacements: [{zoneIndex: 1, count: 1}], cellZoneGroups: [[1], [1], [1]]}})]
    },
    {
        type: 10,
        name: 'HSU activation',
        play: 'carry an item to a machine, insert it, wait, take the result out',
        needs: 'a zone with the activation machine room; the item before and after',
        values: (blocks, data) =>
            `items ${items(blocks, data, block => [num(block.ActivateHSU_ItemFromStart), num(block.ActivateHSU_ItemAfterActivation)], 3)}`,
        watch: 'events need a moment: changed, inserted or extracted',
        calls: [shortForm({activateHsu: {ActivateHSU_ItemFromStart: 137, ActivateHSU_ItemAfterActivation: 141, ActivateHSU_BringItemInElevator: true}})]
    },
    {
        type: 11,
        name: 'Survival',
        play: 'get ready, then hold out until the clock ends',
        needs: 'both times above 0; waves at activate; supplies near by',
        values: blocks => `ready ${field(blocks, 'Survival_TimeToActivate')} s, survive ${field(blocks, 'Survival_TimeToSurvive')} s`,
        calls: [shortForm({survival: {timeToActivate: 60, timeToSurvive: 300}})]
    },
    {
        type: 12,
        name: 'Terminal download',
        play: 'find the terminals and run the download command on each',
        needs: 'one list per terminal, spawnCount >= requiredCount',
        values: blocks => `need ${field(blocks, 'GatherTerminal_RequiredCount')} of ${field(blocks, 'GatherTerminal_SpawnCount')}`,
        calls: [shortForm({terminalGather: {spawnCount: 3, requiredCount: 2, command: 'DOWNLOAD_LOGS', downloadTime: 20}})]
    },
    {
        type: 13,
        name: 'Corrupted uplink',
        play: 'like 8, but the codes show on a second terminal: two players talk to each other',
        needs: 'two terminals per uplink in the same zone (terminal_add); form as 8',
        values: blocks => `terminals ${field(blocks, 'Uplink_NumberOfTerminals')}, codes ${field(blocks, 'Uplink_NumberOfVerificationRounds')}`,
        calls: []
    },
    {
        type: 14,
        name: 'Empty',
        play: 'whatever your events and behaviors make',
        needs: 'something must end it: the effect complete-objective or win',
        calls: [call('event_add', {when: 'openDoor', zone: 'ZONE', effect: 'complete-objective', targetLayer: 0})]
    },
    {
        type: 15,
        name: 'Timed terminal sequence',
        play: 'start at one terminal, run to the one named, confirm before time is up',
        needs: 'terminals >= receivers + 1; short clear ways between them',
        values: blocks =>
            `rounds ${field(blocks, 'TimedTerminalSequence_NumberOfRounds')}, terminals ${field(blocks, 'TimedTerminalSequence_NumberOfTerminals')}, ${field(blocks, 'TimedTerminalSequence_TimePerRound')} s a round`,
        calls: [shortForm({timedTerminal: {rounds: 3, terminalCount: 2, timePerRound: 120, timeForConfirmation: 15}})]
    }
];

function objectives(data: NativeGameData): string {
    const used = objectivesOf(data);
    const parts = notes.map(note => {
        const blocks = used.filter(block => num(block.Type) === note.type),
            values = blocks.length && note.values ? ` Vanilla: ${note.values(blocks, data)}.` : '';
        return `**${note.type} ${note.name}** (${blocks.length}x): ${note.play}. Needs ${note.needs}.${values}${note.watch ? ` Mind: ${note.watch}.` : ''}${note.calls.map(line => '\n' + line).join('')}`;
    });
    return `${idsNote} zoneIndex is the zone's place in its layer, from 0.

Set the type first: it clears everything the old objective had. Then form, places, waves, texts. form = the form part of objective_setForm (whole call at 3). List = one list of candidate zones in objective_setPlacements per device or item (at 6). Three numbers = lowest / median / highest. ${levelCountNote(data)}
${call('objective_setType', {layer: 0, type: 3})}

${parts.join('\n')}

After every change read map_read problems: it names what the objective still lacks. Enemies at the start and on the way out, the exit, side layers and several steps in a row: topic exit-layers.`;
}
const objectivesOf = (data: NativeGameData): NativeDataBlock[] =>
    vanillaLevels(data).flatMap(level => level.layers.flatMap(layer => (layer.objective ? [layer.objective] : [])));

function exitAndLayers(data: NativeGameData): string {
    const levels = vanillaLevels(data),
        layers = levels.flatMap(level => level.layers),
        used = objectivesOf(data),
        chained = layers.reduce((sum, layer) => sum + nativeObjects(layer.data.ChainedObjectiveData).length, 0),
        count = (layer: number) => layers.filter(row => row.layer === layer).length;
    const speeds = used.filter(block => num(block.ChainedPuzzleAtExit)).map(block => num(block.ChainedPuzzleAtExitScanSpeedMultiplier)),
        exits = tally(used.map(block => num(block.ChainedPuzzleAtExit)).filter(id => id > 0));
    const seconds = (id: number, speed: number): string => {
        const block = blockOf(data, 'ChainedPuzzle', id);
        try {
            const value = block ? scanSeconds(block, 4) : null;
            return value && speed > 0 ? fmt(value / speed, 0) + ' s' : '-';
        } catch {
            return '-'; // the scan circle facts are not loaded
        }
    };
    const usual = exits[0]?.[0] ?? 0,
        exitWaves = used.filter(block => nativeObjects(block.WavesOnGotoWin).length > 0),
        startWaves = used.filter(block => nativeObjects(block.WavesOnActivate).length > 0),
        late = exitWaves.filter(block => num(block.WaveOnGotoWinTrigger) === 1).length,
        rhythms = tally(exitWaves.flatMap(block => nativeObjects(block.WavesOnGotoWin).map(row => num(row.WaveSettings)))).slice(0, 4),
        controllers = levels.filter(level => nativeObjects(level.layers[0]!.data.BulkheadDoorControllerPlacements).length).length;
    return `${idsNote} ${levelCountNote(data)}

## Enemies around the objective

activate = when the objective starts (${startWaves.length} of ${used.length} vanilla objectives send waves then), exit = when it is done and the team heads out (${exitWaves.length}). Most used on the way out: rhythm ${rhythms.map(([id, times]) => `${id} ${nameOf(blockOf(data, 'SurvivalWaveSettings', id))} (${times}x)`).join(', ')}.
${call('objective_setWaves', {layer: 0, phase: 'activate', waves: ['WAVE'], alarm: true})}
${call('objective_setWaves', {layer: 0, phase: 'exit', waves: ['WAVE'], distance: 2, delay: 5, alarm: true, message: 'Get out'})}
Exit waves come at once, or only when the exit scan moves on (${late} of ${exitWaves.length}): 0 or 1 here. The next switch ends everything still running first, so the way out starts clean:
${call('native_setOption', {setting: 'WardenObjective.WaveOnGotoWinTrigger', layer: 0, value: 1})}
${call('native_setToggle', {setting: 'WardenObjective.StopAllWavesBeforeGotoWin', layer: 0, value: true})}
Anything else at the end is an event with when "win": fog, lights, a door that opens a short way back.

## The exit

The team leaves by the elevator it came with, or by a vanilla exit room (rooms with the tag role:extraction). Elevator = the known way back, good after a deep level that changed behind the team; exit room = always forward.
${call('extraction_useElevator', {})}
${call('extraction_useRoom', {room: 'ROOM'})}
Exit scan: nearly always ${usual} ${nameOf(blockOf(data, 'ChainedPuzzle', usual))}. A multiplier sets how long the team must hold there; with four players:

${table(
    ['multiplier', 'time', 'meaning'],
    [
        [fmt(quantile(speeds, 0.1)), seconds(usual, quantile(speeds, 0.1)), 'a last stand (hardest tenth)'],
        [fmt(quantile(speeds, 0.5)), seconds(usual, quantile(speeds, 0.5)), 'middle of vanilla'],
        [fmt(quantile(speeds, 0.9)), seconds(usual, quantile(speeds, 0.9)), 'out quickly']
    ]
)}

${call('native_setNumber', {setting: 'WardenObjective.ChainedPuzzleAtExitScanSpeedMultiplier', layer: 0, value: 0.5})}
${call('scan_setSource', {host: {layer: 0, field: 'ChainedPuzzleAtExit'}, source: 'vanilla', preset: usual})}

## Texts

Header = title, MainObjective = the order; map_fields {"query":"WardenObjective text"} lists the hint lines of each phase.
${call('native_setText', {setting: 'WardenObjective.MainObjective', layer: 0, value: 'Find the data and get out'})}

## Three layers

Main (0) in all ${count(0)} levels, secondary (1) in ${count(1)}, overload (2) in ${count(2)}. Only the main one is needed to win; the others are extra, usually harder and shorter. A layer starts with a room behind a bulkhead door (${controllers} levels open them at a controller, topic doors-keys):
${call('room_add', {template: 'TEMPLATE', from: {room: 'ROOM', doorway: 'DOORWAY'}, door: 'bulkhead'})}
${call('objective_setType', {layer: 1, type: 8})}

## Steps in a row

A layer can hold several objectives one after the other (${chained} extra steps in all vanilla levels). The answer gives the chain id; every objective command takes it as chain.
${call('objective_addChained', {layer: 0, type: 5})}
${call('objective_setChained', {layer: 0, chain: 'CHAIN', winCondition: 0})}`;
}

export const objectiveTopics: readonly ManualTopic[] = [
    {
        id: 'objectives',
        title: 'Objectives',
        summary: 'All 16 objective types: what players do, what the level needs, usual values, the calls.',
        text: objectives
    },
    {
        id: 'exit-layers',
        title: 'Exit, objective waves, layers and steps',
        summary: 'Enemies at the start and on the way out, elevator or exit room, exit scan time, secondary and overload, chained steps.',
        text: exitAndLayers
    }
];
