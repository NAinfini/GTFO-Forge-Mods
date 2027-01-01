import {z} from 'zod';
import {CommandFailure} from '../../lib/page-commands.ts';
import type {JsonValue} from '../../contracts.ts';
import {nativeSingleMax} from '../../native-single.ts';
import {editNativeBlock} from '../map-native-document.ts';
import {createNativeEditingView} from '../map-native-authoring.ts';
import {listObjectiveContexts, resolveObjectiveContext} from '../map-native-objective-context.ts';
import {nativeNumber, nativeObjects} from '../map-native-values.ts';
import type {NativeEditingDocument, NativeGameData} from '../map-native-types.ts';
import type {MapProject, NativeBlock} from '../map-types.ts';
import {
    objectiveRounds,
    reactorWaveEventText,
    setObjectiveRound,
    setObjectiveRoundOption,
    setReactorWaveEventText,
    uplinkNativeWaits,
    type ObjectiveRoundList,
    type TimedRound
} from '../map-objective-rounds.ts';
import {sceneScans} from '../map-native-scene-scan.ts';
import {appendReactorRound, removeReactorRound} from '../map-waves.ts';
import {assignObjectiveWaves, objectiveWaveList, setObjectiveWaveRows, type ObjectiveWavePlace} from '../map-wave-picker.ts';
import {focusObjective, gameData, levelOf, levelParam, nativeEdit, notFound, zoneOf, type MapCommand, type MapCommandDraft} from './map-command-context.ts';

/** The rounds of an objective, as its panel edits them: the waves of a reactor startup, and the rounds of an uplink or a timed terminal
 *  sequence. The enemies of an objective phase (`objective.setWaves`) are the same kind of list. */
export interface ObjectivePlaceArgs {
    level?: string;
    layer: 0 | 1 | 2;
    chain?: string;
}
export const objectivePlaceParams = {
    level: levelParam,
    layer: z.literal([0, 1, 2]).describe('Objective layer: 0 main, 1 secondary, 2 overload'),
    chain: z.string().describe('Chained objective id; omitted = the layer objective').optional()
} as const;
const seconds = z.number().min(0).max(nativeSingleMax);
const roundParam = z.number().int().min(0);

export function objectiveAt(game: NativeEditingDocument, data: NativeGameData, args: ObjectivePlaceArgs) {
    let objective;
    try {
        objective = resolveObjectiveContext(game, data, {layer: args.layer, ...(args.chain ? {chainId: args.chain} : {})}).objective;
    } catch {
        throw new CommandFailure('NOT_FOUND', 'That objective layer or chained step does not exist in this level', 'args.layer');
    }
    if (!objective) throw new CommandFailure('NOT_FOUND', 'The objective has no type yet; set it with objective_setType first', 'args.layer');
    return objective;
}
const editObjective = (project: MapProject, data: NativeGameData, args: ObjectivePlaceArgs, path: string, change: (objective: NativeBlock) => void) =>
    nativeEdit(project, data, path, game => editNativeBlock(game, data, 'WardenObjective', objectiveAt(game, data, args).persistentID, change));

/** The enemies of one phase or reactor wave: the list itself, then the values every line of it carries. */
export const waveListParams = {
    waves: z.array(z.string().describe('Wave id (map_read "level/waves")')).describe('The waves that come, in order; replaces the list, [] = none').optional(),
    distance: z.number().int().min(0).max(2147483647).describe('How many areas away from the team they spawn; default 2').optional()
} as const;
export function setWaveList(
    project: MapProject,
    data: NativeGameData,
    objectiveId: number,
    place: ObjectiveWavePlace,
    waves: readonly string[] | undefined,
    delay: number | undefined,
    values: Readonly<Record<string, JsonValue | undefined>>
): void {
    const view = createNativeEditingView(project, data),
        current = objectiveWaveList(project, view, data, objectiveId, place).waves.map(wave => wave.id);
    for (const [index, id] of (waves ?? []).entries())
        if (!current.includes(id) && !project.waves?.some(row => row.id === id))
            throw notFound('Wave ' + id + ' (map_read "level/waves")', `args.waves[${index}]`);
    if (waves || delay !== undefined)
        nativeEdit(project, data, 'waves', game => assignObjectiveWaves(project, game, data, objectiveId, place, waves ?? current, {delay}));
    const patch = Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined)) as Record<string, JsonValue>;
    if (!Object.keys(patch).length) return;
    if (!(waves ?? current).length) throw new CommandFailure('BAD_ARGS', 'No enemies come here yet: give waves too', 'args.waves');
    nativeEdit(project, data, 'waves', game => setObjectiveWaveRows(project, game, data, objectiveId, place, patch));
}

const zoneIdAt = (game: NativeEditingDocument, layoutId: number | undefined, index: number) =>
    Object.entries(game.bindings.zones).find(([, zone]) => zone.index === index && game.bindings.layouts[zone.layoutId]?.id === layoutId)?.[0] ?? index;
function zoneIndexOf(project: MapProject, data: NativeGameData, args: ObjectivePlaceArgs, zone: string, path: string): number {
    zoneOf(project, zone, path);
    const game = createNativeEditingView(project, data),
        {layoutId} = resolveObjectiveContext(game, data, {layer: args.layer, ...(args.chain ? {chainId: args.chain} : {})}),
        binding = game.bindings.zones[zone];
    if (!binding || game.bindings.layouts[binding.layoutId]?.id !== layoutId)
        throw new CommandFailure('BAD_ARGS', 'Zone ' + zone + ' is not in the layer of this objective', path);
    return binding.index;
}

/** The rounds of every objective that has some, with the values `reactorWave_set` and `objective_setRound` change. */
interface ObjectiveRoundsView {
    layer: 0 | 1 | 2;
    chain?: string;
    kind: 'reactor' | ObjectiveRoundList;
    scanPrompt?: string;
    noRepeat?: boolean;
    rounds: Record<string, unknown>[];
}
export function readObjectiveRounds(project: MapProject, game: NativeEditingDocument, data: NativeGameData): ObjectiveRoundsView[] {
    return listObjectiveContexts(game, data).flatMap(({context, objective, layoutId}): ObjectiveRoundsView[] => {
        if (!objective) return [];
        const type = nativeNumber(objective.Type),
            at = {layer: context.layer, ...(context.chainId ? {chain: context.chainId} : {})},
            rounds = objectiveRounds(objective);
        if (type === 1)
            return [
                {
                    ...at,
                    kind: 'reactor',
                    rounds: nativeObjects(objective.ReactorWaves).map((wave, index) => {
                        const list = objectiveWaveList(project, game, data, objective.persistentID, {round: index}),
                            text = reactorWaveEventText(wave);
                        return {
                            wave: index,
                            warmup: wave.Warmup,
                            length: wave.Wave,
                            verify: wave.Verify,
                            warmupFail: wave.WarmupFail,
                            verifyFail: wave.VerifyFail,
                            verifyBy: text === undefined ? 'code' : 'event',
                            ...(text ? {verifyText: text} : {}),
                            codeZone: wave.VerifyInOtherZone === true ? zoneIdAt(game, layoutId, nativeNumber(wave.ZoneForVerification) ?? 0) : null,
                            waves: list.waves.map(row => row.id),
                            ...(list.first
                                ? {
                                      arriveAt: Math.round((nativeNumber(list.first.SpawnTimeRel) ?? 0) * 100),
                                      distance: list.first.AreaDistance,
                                      from: list.first.SpawnType === 1 ? 'elevator' : 'reactor'
                                  }
                                : {})
                        };
                    })
                }
            ];
        const kind: ObjectiveRoundList | null = type === 8 || type === 13 ? 'uplink' : type === 15 ? 'timed' : null;
        if (!kind) return [];
        const count = nativeNumber(kind === 'uplink' ? objective.Uplink_NumberOfVerificationRounds : objective.TimedTerminalSequence_NumberOfRounds) ?? 0;
        return [
            {
                ...at,
                kind,
                ...(rounds.scanPrompt ? {scanPrompt: rounds.scanPrompt} : {}),
                ...(kind === 'timed' ? {noRepeat: rounds.noRepeat === true} : {}),
                rounds: Array.from({length: count}, (_, round) => {
                    const {authorId: _author, ...own} = (rounds[kind]?.find(row => row.round === round) ?? {}) as Partial<TimedRound> & {authorId?: string};
                    return {
                        ...(kind === 'uplink'
                            ? uplinkNativeWaits
                            : {seconds: objective.TimedTerminalSequence_TimePerRound, confirmSeconds: objective.TimedTerminalSequence_TimeForConfirmation}),
                        ...own,
                        ...(own.receiverZones ? {receiverZones: own.receiverZones.map(index => zoneIdAt(game, layoutId, index))} : {}),
                        round
                    };
                })
            }
        ];
    });
}

const done = (draft: MapCommandDraft, args: ObjectivePlaceArgs) => focusObjective(draft, args.level, args.layer, args.chain);
const reactorRounds = (game: NativeEditingDocument, data: NativeGameData, args: ObjectivePlaceArgs) => {
    const objective = objectiveAt(game, data, args);
    if (nativeNumber(objective.Type) !== 1) throw new CommandFailure('BAD_ARGS', 'Only a reactor startup objective (type 1) has waves', 'args.layer');
    return {id: objective.persistentID, rounds: nativeObjects(objective.ReactorWaves)};
};
const reactorAt = (project: MapProject, data: NativeGameData, args: ObjectivePlaceArgs & {wave: number}) => {
    const {id, rounds} = reactorRounds(createNativeEditingView(project, data), data, args);
    if (args.wave >= rounds.length) throw notFound('Reactor wave ' + args.wave + ' (there are ' + rounds.length + ', counted from 0)', 'args.wave');
    return id;
};

const reactorWaveAdd: MapCommand = {
    id: 'reactorWave.add',
    workshop: 'map',
    summary:
        'Add a wave at the end of a reactor startup objective, as its waves panel does: a copy of the last wave (times and enemies, without its effects), or the vanilla times and no enemies for the first one. Returns its number (from 0); set it with reactorWave_set, read all with map_read "objectiveRounds".',
    params: z.strictObject(objectivePlaceParams),
    example: {layer: 0},
    prepare: gameData,
    run: (draft, args: ObjectivePlaceArgs, _env, data: NativeGameData) => {
        const project = levelOf(draft, args.level);
        const wave = nativeEdit(project, data, 'layer', game => {
            const {id, rounds} = reactorRounds(game, data, args);
            editNativeBlock(game, data, 'WardenObjective', id, () => appendReactorRound(project, game, id));
            return rounds.length;
        });
        done(draft, args);
        return {wave};
    }
};

type ReactorWaveArgs = ObjectivePlaceArgs & {
    wave: number;
    warmup?: number;
    length?: number;
    verify?: number;
    warmupFail?: number;
    verifyFail?: number;
    verifyBy?: 'code' | 'event';
    verifyText?: string;
    codeZone?: string | null;
    waves?: string[];
    distance?: number;
    arriveAt?: number;
    from?: 'reactor' | 'elevator';
};
const reactorWaveSet: MapCommand = {
    id: 'reactorWave.set',
    workshop: 'map',
    summary:
        'Change one wave of a reactor startup objective: its times, how it is verified, and which enemies attack, when and from where. Only the given fields change. What happens at its warm-up, attack and verification is event_add with when reactorWave.',
    params: z.strictObject({
        ...objectivePlaceParams,
        wave: roundParam.describe('Reactor wave, from 0 (map_read "objectiveRounds")'),
        warmup: seconds.describe('Seconds of warm-up before the attack; vanilla about 20').optional(),
        length: seconds.describe('Seconds the attack lasts; vanilla about 60').optional(),
        verify: seconds.describe('Seconds the team has to verify; vanilla about 45').optional(),
        warmupFail: seconds.describe('Seconds of warm-up when the wave starts again after a failure in the warm-up').optional(),
        verifyFail: seconds.describe('Seconds of warm-up when the wave starts again after a failed verification').optional(),
        verifyBy: z
            .enum(['code', 'event'])
            .describe(
                'code: type the code at the reactor; event: no code, a behavior with the action "Complete reactor verification" passes the wave; running out of time fails as usual'
            )
            .optional(),
        verifyText: z.string().describe('With verifyBy event: the line on screen in this wave; "" = the default line').optional(),
        codeZone: z
            .string()
            .nullable()
            .describe(
                'Zone id whose terminal holds the code (the zone needs a terminal and must be reachable by then); null = the code is on the reactor screen'
            )
            .optional(),
        ...waveListParams,
        arriveAt: z.number().min(0).max(100).describe('When the enemies come, in percent of the attack length: 0 = at once').optional(),
        from: z
            .enum(['reactor', 'elevator'])
            .describe('reactor: from the spot nearest the reactor with no players in between; elevator: from the elevator zone')
            .optional()
    }),
    example: {layer: 0, wave: 0, warmup: 30, length: 90, verify: 45},
    prepare: gameData,
    run: (draft, args: ReactorWaveArgs, _env, data: NativeGameData) => {
        const project = levelOf(draft, args.level),
            id = reactorAt(project, data, args),
            place = {round: args.wave};
        if (args.verifyText !== undefined && args.verifyBy === 'code')
            throw new CommandFailure('BAD_ARGS', 'verifyText goes with verifyBy event', 'args.verifyText');
        const codeZone = args.codeZone ? zoneIndexOf(project, data, args, args.codeZone, 'args.codeZone') : undefined;
        editObjective(project, data, args, 'wave', objective => {
            const wave = nativeObjects(objective.ReactorWaves)[args.wave]!;
            for (const [key, field] of [
                ['warmup', 'Warmup'],
                ['length', 'Wave'],
                ['verify', 'Verify'],
                ['warmupFail', 'WarmupFail'],
                ['verifyFail', 'VerifyFail']
            ] as const)
                if (args[key] !== undefined) wave[field] = args[key];
            if (args.verifyBy === 'code') setReactorWaveEventText(wave, undefined);
            else if (args.verifyBy === 'event' || args.verifyText !== undefined)
                setReactorWaveEventText(wave, args.verifyText ?? reactorWaveEventText(wave) ?? '');
            if (args.codeZone !== undefined) {
                wave.VerifyInOtherZone = args.codeZone !== null;
                wave.ZoneForVerification = codeZone ?? 0;
            }
        });
        setWaveList(project, data, id, place, args.waves, undefined, {
            AreaDistance: args.distance,
            SpawnTimeRel: args.arriveAt === undefined ? undefined : args.arriveAt / 100,
            SpawnType: args.from === undefined ? undefined : args.from === 'elevator' ? 1 : 0
        });
        done(draft, args);
        const after = readObjectiveRounds(project, createNativeEditingView(project, data), data);
        return after.find(row => row.layer === args.layer && row.chain === args.chain)!.rounds[args.wave];
    }
};

const reactorWaveRemove: MapCommand = {
    id: 'reactorWave.remove',
    workshop: 'map',
    summary: 'Delete one wave of a reactor startup objective with its enemies and effects; later waves move up by one.',
    params: z.strictObject({...objectivePlaceParams, wave: roundParam.describe('Reactor wave, from 0')}),
    example: {layer: 0, wave: 0},
    prepare: gameData,
    run: (draft, args: ObjectivePlaceArgs & {wave: number}, _env, data: NativeGameData) => {
        const project = levelOf(draft, args.level),
            id = reactorAt(project, data, args);
        nativeEdit(project, data, 'wave', game => editNativeBlock(game, data, 'WardenObjective', id, () => removeReactorRound(project, game, id, args.wave)));
        done(draft, args);
    }
};

type RoundArgs = ObjectivePlaceArgs & {
    round?: number;
    startSeconds?: number | null;
    completeSeconds?: number | null;
    restoreSeconds?: number | null;
    seconds?: number | null;
    confirmSeconds?: number | null;
    receiverZones?: string[];
    endScan?: string | null;
    scanPrompt?: string;
    noRepeat?: boolean;
};
const wait = (about: string) =>
    seconds
        .nullable()
        .describe(about + "; null = the objective's own value")
        .optional();
const roundFields = {
    uplink: ['startSeconds', 'completeSeconds', 'restoreSeconds', 'endScan'],
    timed: ['seconds', 'confirmSeconds', 'receiverZones', 'endScan']
} as const;
const objectiveSetRound: MapCommand = {
    id: 'objective.setRound',
    workshop: 'map',
    summary:
        'Change one round of an uplink objective (startSeconds, completeSeconds, restoreSeconds, endScan) or of a timed terminal sequence (seconds, confirmSeconds, receiverZones, endScan), as its rounds panel does. How many rounds there are is objective_setForm. noRepeat and scanPrompt hold for the whole objective and need no round.',
    params: z.strictObject({
        ...objectivePlaceParams,
        round: roundParam.describe('Round, from 0 (map_read "objectiveRounds")').optional(),
        startSeconds: wait('Uplink: seconds before verifying starts, vanilla 5'),
        completeSeconds: wait('Uplink: seconds after a correct code, vanilla 6'),
        restoreSeconds: wait('Uplink: seconds after a wrong code, vanilla 6'),
        seconds: wait('Timed sequence: seconds this round lasts'),
        confirmSeconds: wait('Timed sequence: seconds to confirm this round'),
        receiverZones: z
            .array(z.string().describe('Zone id'))
            .describe('Timed sequence: the zones whose terminal may receive this round; [] = any candidate zone of the objective')
            .optional(),
        endScan: z
            .string()
            .nullable()
            .describe('Id of a placed scan (map_read "scans") the team must stand in to end this round; one scan serves one round; null = none')
            .optional(),
        scanPrompt: z.string().describe('The line shown while a round waits for its scan; "" = the default line').optional(),
        noRepeat: z.boolean().describe('Timed sequence: never use the same receiving terminal twice').optional()
    }),
    example: {layer: 0, round: 0, endScan: null},
    prepare: gameData,
    run: (draft, args: RoundArgs, _env, data: NativeGameData) => {
        const project = levelOf(draft, args.level),
            game = createNativeEditingView(project, data),
            objective = objectiveAt(game, data, args),
            type = nativeNumber(objective.Type),
            list: ObjectiveRoundList | null = type === 8 || type === 13 ? 'uplink' : type === 15 ? 'timed' : null;
        if (!list) throw new CommandFailure('BAD_ARGS', 'Only an uplink (type 8 or 13) or a timed terminal sequence (type 15) has these rounds', 'args.layer');
        const every = [...new Set([...roundFields.uplink, ...roundFields.timed])],
            given = every.filter(key => args[key] !== undefined),
            foreign = given.find(key => !(roundFields[list] as readonly string[]).includes(key));
        if (foreign)
            throw new CommandFailure('BAD_ARGS', foreign + ' does not belong to this objective; it takes ' + roundFields[list].join(', '), 'args.' + foreign);
        if (args.noRepeat !== undefined && list !== 'timed') throw new CommandFailure('BAD_ARGS', 'noRepeat is for a timed terminal sequence', 'args.noRepeat');
        if (!given.length && args.noRepeat === undefined && args.scanPrompt === undefined)
            throw new CommandFailure('BAD_ARGS', 'Give at least one field to change: ' + roundFields[list].join(', ') + ', scanPrompt', 'args.round');
        const count = nativeNumber(list === 'uplink' ? objective.Uplink_NumberOfVerificationRounds : objective.TimedTerminalSequence_NumberOfRounds) ?? 0;
        if (given.length && args.round === undefined) throw new CommandFailure('BAD_ARGS', 'Give round, from 0', 'args.round');
        if (args.round !== undefined && args.round >= count)
            throw notFound('Round ' + args.round + ' (there are ' + count + ', counted from 0; objective_setForm changes how many)', 'args.round');
        if (args.endScan && !sceneScans(game, data).some(row => row.placement.authorId === args.endScan))
            throw notFound('Scan ' + args.endScan + ' (map_read "scans"; scan_add places one)', 'args.endScan');
        const receivers = args.receiverZones?.map((zone, index) => zoneIndexOf(project, data, args, zone, `args.receiverZones[${index}]`));
        editObjective(project, data, args, 'round', row => {
            if (given.length)
                setObjectiveRound(row, list, args.round!, {
                    ...Object.fromEntries(given.map(key => [key, args[key] ?? undefined])),
                    ...(receivers ? {receiverZones: receivers.sort((a, b) => a - b)} : {})
                });
            if (args.noRepeat !== undefined) setObjectiveRoundOption(row, {noRepeat: args.noRepeat || undefined});
            if (args.scanPrompt !== undefined) setObjectiveRoundOption(row, {scanPrompt: args.scanPrompt || undefined});
        });
        done(draft, args);
        return readObjectiveRounds(project, createNativeEditingView(project, data), data).find(row => row.layer === args.layer && row.chain === args.chain);
    }
};

export const objectiveRoundCommands: readonly MapCommand[] = [reactorWaveAdd, reactorWaveSet, reactorWaveRemove, objectiveSetRound];
