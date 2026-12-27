import {z} from 'zod';
import {CommandFailure} from '../../lib/page-commands.ts';
import {mapControlChoices} from '../map-fields.ts';
import {editNativeBlock} from '../map-native-document.ts';
import {createNativeEditingView, submitNativeEdit} from '../map-native-authoring.ts';
import {resolveObjectiveContext} from '../map-native-objective-context.ts';
import {nativeNumber, nativeObject, nativeObjects} from '../map-native-values.ts';
import {controlEffectGroups, controlEvents, effectMember, type ControlEventOptions} from '../map-native-commands.ts';
import type {NativeBlock, MapProject} from '../map-types.ts';
import type {NativeEditingDocument, NativeGameData} from '../map-native-types.ts';
import {t} from '../../../shared/i18n/i18n.ts';
import {errorMessage} from '../../json.ts';
import {zoneAliases, zonesIn, zonesNumbered} from '../map-zone-alias.ts';
import {focusObjective, levelParam, levelOf, zoneOf, type MapCommand, type MapCommandDraft} from './map-command-context.ts';

/** Events: the effects a zone, a door, a terminal alarm or an objective runs when something happens. The effect type, the delay, the target
 *  zone and the other numbers are the same fields the event dialog edits; which waves a Spawn waves effect spawns goes through the dialog's
 *  effect writer (`controlEvents`). Level-entry events (`EventsOnEnter`) have their own shape and stay in the dialog. */
const zoneWhen = {
    approachDoor: 'EventsOnApproachDoor',
    unlockDoor: 'EventsOnUnlockDoor',
    doorScanStart: 'EventsOnDoorScanStart',
    doorScanDone: 'EventsOnDoorScanDone',
    terminalAlarmOff: 'EventsOnTerminalDeactivateAlarm',
    trigger: 'EventsOnTrigger',
    bossDeath: 'EventsOnBossDeath'
} as const;
/** The objective's event lists, as its events panel shows them: the phases, the exit trigger, a timed terminal sequence's rounds, and each
 *  reactor wave's own list (`reactorWave` with wave; the event's trigger field says when in the wave it runs). */
const objectiveWhen = {
    elevatorLand: 'EventsOnElevatorLand',
    activate: 'EventsOnActivate',
    win: 'EventsOnGotoWin',
    exitTrigger: 'EventsOnGotoWinTrigger',
    timedRoundStart: 'TimedTerminalSequence_EventsOnSequenceStart',
    timedRoundDone: 'TimedTerminalSequence_EventsOnSequenceDone',
    timedRoundFail: 'TimedTerminalSequence_EventsOnSequenceFail',
    reactorWave: 'ReactorWaves'
} as const;
const whenNames = [...Object.keys(zoneWhen), ...Object.keys(objectiveWhen)];
/** The event fields the assistant may set, by the name the panel shows; the value is a number or a switch. */
const eventFields = {
    trigger: ['Trigger', 'number'],
    delay: ['Delay', 'number'],
    duration: ['Duration', 'number'],
    targetLayer: ['Layer', 'number'],
    targetDimension: ['DimensionIndex', 'number'],
    targetZone: ['LocalIndex', 'number'],
    count: ['Count', 'number'],
    enemyId: ['EnemyID', 'number'],
    soundId: ['SoundID', 'number'],
    dialogueId: ['DialogueID', 'number'],
    fogPreset: ['FogSetting', 'number'],
    fogSeconds: ['FogTransitionDuration', 'number'],
    scan: ['ChainPuzzle', 'number'],
    terminalCommand: ['TerminalCommand', 'number'],
    terminalRule: ['TerminalCommandRule', 'number'],
    enabled: ['Enabled', 'switch'],
    clearDimension: ['ClearDimension', 'switch'],
    useFixedScanPoints: ['UseStaticBioscanPoints', 'switch']
} as const;
type EventField = keyof typeof eventFields;

const gameData = async (_args: unknown, env: {gameData(): Promise<NativeGameData>}) => env.gameData();
const ownerParams = {
    when: z
        .enum(whenNames)
        .describe(
            'When it runs. Zone: approachDoor, unlockDoor, doorScanStart, doorScanDone, terminalAlarmOff, trigger, bossDeath (give zone). Objective (give layer): elevatorLand, activate, win, exitTrigger, timedRoundStart, timedRoundDone, timedRoundFail (a timed terminal sequence), reactorWave (give wave; the trigger field picks when in the wave)'
        ),
    zone: z.string().describe('Zone id, for the zone timings').optional(),
    layer: z.literal([0, 1, 2]).describe('Objective layer, for the objective timings').optional(),
    chain: z.string().describe('Chained objective id; omitted = the layer objective').optional(),
    wave: z.number().int().min(0).max(2147483647).describe('Reactor wave index, for reactorWave').optional()
} as const;
interface Owner {
    level?: string;
    when: string;
    zone?: string;
    layer?: 0 | 1 | 2;
    chain?: string;
    wave?: number;
}

/** Where an event list sits in the native view: what the effect writer (`controlEvents`) needs to encode effects for it. */
interface EventHost {
    game: NativeEditingDocument;
    layoutId: number;
    zoneIndex?: number;
    layer?: 0 | 1 | 2;
}
/** Runs `edit` on the event list the owner names (a zone's field in its layout, or the objective block), committed through `submitNativeEdit`. */
function withEvents<T>(
    command: MapCommandDraft,
    project: MapProject,
    data: NativeGameData,
    owner: Owner,
    edit: (events: NativeBlock[], write: (events: NativeBlock[]) => void, host: EventHost) => T
): T {
    const view = createNativeEditingView(project, data),
        draft = structuredClone(view);
    let result!: T;
    if (owner.when in zoneWhen) {
        if (!owner.zone) throw new CommandFailure('BAD_ARGS', 'zone is required for ' + owner.when, 'args.zone');
        const field = zoneWhen[owner.when as keyof typeof zoneWhen],
            zoneId = zoneOf(project, owner.zone, 'zone').id,
            binding = draft.bindings.zones[zoneId],
            layoutId = binding && draft.bindings.layouts[binding.layoutId]?.id;
        if (!binding || layoutId === undefined) throw new CommandFailure('FAILED', t('map.changedProject'), 'args.zone');
        editNativeBlock(draft, data, 'LevelLayout', layoutId, root => {
            const zone = nativeObjects(root.Zones).find(row => row.authorId === zoneId);
            if (!zone) throw new CommandFailure('FAILED', t('map.changedProject'), 'args.zone');
            result = edit(
                nativeObjects(zone[field]) as NativeBlock[],
                events => {
                    zone[field] = events;
                },
                {game: draft, layoutId, zoneIndex: binding.index}
            );
        });
        command.focus?.(owner.level, {type: 'zone', id: zoneId});
    } else {
        if (owner.layer === undefined) throw new CommandFailure('BAD_ARGS', 'layer is required for ' + owner.when, 'args.layer');
        const field = objectiveWhen[owner.when as keyof typeof objectiveWhen];
        let resolved: ReturnType<typeof resolveObjectiveContext> | undefined;
        try {
            resolved = resolveObjectiveContext(draft, data, {layer: owner.layer, ...(owner.chain ? {chainId: owner.chain} : {})});
        } catch {
            resolved = undefined;
        }
        const id = resolved?.objective?.persistentID;
        if (!resolved || id === undefined)
            throw new CommandFailure('NOT_FOUND', 'That objective layer or chained step does not exist in this level', 'args.layer');
        focusObjective(command, owner.level, owner.layer, owner.chain);
        editNativeBlock(draft, data, 'WardenObjective', id, block => {
            const host = {game: draft, layoutId: resolved.layoutId, layer: resolved.layer};
            if (field === 'ReactorWaves') {
                if (owner.wave === undefined) throw new CommandFailure('BAD_ARGS', 'wave is required for reactorWave', 'args.wave');
                const waves = nativeObjects(block.ReactorWaves),
                    wave = waves[owner.wave];
                if (!wave) throw new CommandFailure('NOT_FOUND', 'Reactor wave ' + owner.wave + ' not found; the objective has ' + waves.length, 'args.wave');
                result = edit(
                    nativeObjects(wave.Events) as NativeBlock[],
                    events => {
                        wave.Events = events;
                        block.ReactorWaves = waves;
                    },
                    host
                );
                return;
            }
            result = edit(
                nativeObjects(block[field]) as NativeBlock[],
                events => {
                    block[field] = events;
                },
                host
            );
        });
    }
    Object.assign(project, submitNativeEdit(project, view, draft, data));
    return result;
}
const validType = (type: number) => mapControlChoices('native.eventType').some(row => Number(row.value) === type);

const eventAdd: MapCommand = {
    id: 'event.add',
    workshop: 'map',
    summary:
        'Add an event (an effect that runs when something happens) to a zone or an objective; returns its index in that list. Effect types are listed by map_fields with query "events".',
    params: z.strictObject({
        level: levelParam,
        ...ownerParams,
        type: z.number().int().min(0).describe('Effect type number (map_fields, query "events")'),
        delay: z.number().min(0).describe('Seconds before it runs. Default 0').optional(),
        duration: z.number().min(0).describe('Seconds it lasts, for effects that last. Default 0').optional()
    }),
    example: {when: 'trigger', zone: '<zone id>', type: 4},
    prepare: gameData,
    run: (draft, args: Owner & {type: number; delay?: number; duration?: number}, _env, data: NativeGameData) => {
        if (!validType(args.type)) throw new CommandFailure('BAD_ARGS', 'Unknown effect type; map_fields with query "events" lists them', 'args.type');
        const event: NativeBlock = {
            authorId: 'event:' + crypto.randomUUID(),
            Type: args.type,
            Condition: {ConditionIndex: -1, IsTrue: false},
            Trigger: 0,
            Layer: 0,
            DimensionIndex: 0,
            LocalIndex: 0,
            Delay: args.delay ?? 0,
            Duration: args.duration ?? 0
        };
        return withEvents(draft, levelOf(draft, args.level), data, args, (events, write) => {
            write([...events, event]);
            return {index: events.length};
        });
    }
};
const eventSet: MapCommand = {
    id: 'event.set',
    workshop: 'map',
    summary:
        'Change one number or switch of an event, or its effect type (field "type"). Numbers are what the event dialog shows: seconds, block ids, and for targetZone the zone number the map shows (ZONE N) in the layer and dimension of the event\'s targetLayer and targetDimension (set those first). Give number for number fields and on for switches.',
    params: z.strictObject({
        level: levelParam,
        ...ownerParams,
        index: z.number().int().min(0).describe('Event index in that list'),
        field: z.enum(['type', ...Object.keys(eventFields)]).describe('Which part of the event'),
        number: z.number().describe('New value of a number field').optional(),
        on: z.boolean().describe('New value of a switch field').optional()
    }),
    example: {when: 'trigger', zone: '<zone id>', index: 0, field: 'delay', number: 5},
    prepare: gameData,
    run: (draft, args: Owner & {index: number; field: 'type' | EventField; number?: number; on?: boolean}, _env, data: NativeGameData) => {
        const spec = args.field === 'type' ? (['Type', 'number'] as const) : eventFields[args.field];
        if (
            (spec[1] === 'number' && (typeof args.number !== 'number' || args.on !== undefined)) ||
            (spec[1] === 'switch' && (typeof args.on !== 'boolean' || args.number !== undefined))
        )
            throw new CommandFailure(
                'BAD_ARGS',
                spec[1] === 'number' ? 'This field takes number' : 'This field takes on',
                'args.' + (spec[1] === 'number' ? 'number' : 'on')
            );
        if (args.field === 'type' && !validType(args.number!)) throw new CommandFailure('BAD_ARGS', 'Unknown effect type', 'args.number');
        if (spec[1] === 'number' && !Number.isInteger(args.number) && !['delay', 'duration', 'fogSeconds'].includes(args.field))
            throw new CommandFailure('BAD_ARGS', 'This field takes whole numbers', 'args.number');
        const project = levelOf(draft, args.level);
        return withEvents(draft, project, data, args, (events, write, host) => {
            const event = events[args.index];
            if (!event) throw new CommandFailure('NOT_FOUND', 'Event ' + args.index + ' not found; the list has ' + events.length, 'args.index');
            let value: number | boolean = spec[1] === 'number' ? args.number! : args.on!,
                before = event[spec[0]] ?? null;
            if (args.field === 'targetZone') {
                // The event stores the zone's place in its layout; the author names it by the number the map shows (ZONE N).
                const where = {layer: nativeNumber(event.Layer) ?? 0, dimensionIndex: nativeNumber(event.DimensionIndex) ?? 0},
                    there = zonesIn(project, where),
                    found = zonesNumbered(project, args.number!, where);
                if (found.length !== 1) {
                    const aliases = zoneAliases(project),
                        numbers = there.flatMap(zone => aliases.get(zone.id) ?? []);
                    throw new CommandFailure(
                        'BAD_ARGS',
                        (found.length ? 'Several zones are numbered ' : 'No zone is numbered ') +
                            args.number +
                            ` in layer ${where.layer}, dimension ${where.dimensionIndex} (the event's targetLayer and targetDimension); zone numbers there: ${numbers.join(', ') || 'none'}`,
                        'args.number'
                    );
                }
                value = host.game.bindings.zones[found[0]!.id]!.index;
                const previous = there.find(zone => host.game.bindings.zones[zone.id]?.index === nativeNumber(event.LocalIndex));
                before = previous ? (zoneAliases(project).get(previous.id) ?? null) : null;
            }
            write(events.map((row, index) => (index === args.index ? {...row, [spec[0]]: value} : row)));
            return {before};
        });
    }
};
const eventRemove: MapCommand = {
    id: 'event.remove',
    workshop: 'map',
    summary: 'Remove one event from a zone or an objective list; later events move up by one.',
    params: z.strictObject({level: levelParam, ...ownerParams, index: z.number().int().min(0).describe('Event index in that list')}),
    example: {when: 'trigger', zone: '<zone id>', index: 0},
    prepare: gameData,
    run: (draft, args: Owner & {index: number}, _env, data: NativeGameData) =>
        withEvents(draft, levelOf(draft, args.level), data, args, (events, write) => {
            if (!events[args.index]) throw new CommandFailure('NOT_FOUND', 'Event ' + args.index + ' not found; the list has ' + events.length, 'args.index');
            write(events.filter((_, index) => index !== args.index));
            return {removed: args.index};
        })
};
const eventSetWaves: MapCommand = {
    id: 'event.setWaves',
    workshop: 'map',
    summary:
        "Make an event spawn waves of the level's wave list, as the event dialog's Spawn waves effect does: the waves in order (wave ids from level/waves or wave_add) and how they come. The event (with the rows of its effect) is rewritten as one Spawn waves effect at the end of the list; returns its new indexes.",
    params: z.strictObject({
        level: levelParam,
        ...ownerParams,
        index: z.number().int().min(0).describe('Index of the event (or of any event of the same effect) in that list'),
        waves: z.array(z.string().describe('Wave id')).min(1).describe('The waves, in order'),
        spawnDelay: z.number().min(0).describe('Seconds before the enemies appear; omitted = keep').optional(),
        areaDistance: z.number().int().min(0).describe('How many areas away from the players they spawn; omitted = keep').optional(),
        triggerAlarm: z.boolean().describe('Whether it also sounds the alarm; omitted = keep').optional()
    }),
    example: {when: 'trigger', zone: '<zone id>', index: 0, waves: ['<wave id>']},
    prepare: gameData,
    run: (
        draft,
        args: Owner & {index: number; waves: string[]; spawnDelay?: number; areaDistance?: number; triggerAlarm?: boolean},
        _env,
        data: NativeGameData
    ) => {
        const project = levelOf(draft, args.level);
        args.waves.forEach((id, at) => {
            if (!project.waves?.some(row => row.id === id))
                throw new CommandFailure('NOT_FOUND', 'Wave ' + id + ' not found (read level/waves)', 'args.waves.' + at);
        });
        return withEvents(draft, project, data, args, (events, write, host) => {
            const event = events[args.index];
            if (!event) throw new CommandFailure('NOT_FOUND', 'Event ' + args.index + ' not found; the list has ' + events.length, 'args.index');
            const group = controlEffectGroups(events, host.game, data, project).find(row => row.indices.includes(args.index))!,
                member = effectMember(group),
                wave = nativeObject(event.EnemyWaveData);
            const before: ControlEventOptions = group.options ?? {
                zoneIndex: host.zoneIndex ?? 0,
                targetZone: nativeNumber(event.LocalIndex) ?? 0,
                layer: nativeNumber(event.Layer) ?? 0,
                delay: nativeNumber(event.Delay) ?? 0,
                action: 'reinforcements'
            };
            const waveData = {
                AreaDistance: nativeNumber(wave?.AreaDistance) ?? 1,
                SpawnDelay: nativeNumber(wave?.SpawnDelay) ?? 0,
                TriggerAlarm: wave?.TriggerAlarm === true,
                ...before.waveData,
                ...(args.areaDistance !== undefined ? {AreaDistance: args.areaDistance} : {}),
                ...(args.spawnDelay !== undefined ? {SpawnDelay: args.spawnDelay} : {}),
                ...(args.triggerAlarm !== undefined ? {TriggerAlarm: args.triggerAlarm} : {})
            };
            let additions: NativeBlock[];
            try {
                additions = controlEvents(host.game, data, host.layoutId, {
                    ...before,
                    effectId: undefined,
                    action: 'reinforcements',
                    waveIds: [...args.waves],
                    waveData,
                    project,
                    ...(host.zoneIndex !== undefined ? {zoneIndex: host.zoneIndex} : {}),
                    ...(host.layer !== undefined ? {layer: host.layer} : {})
                }).map(row => ({...row, Trigger: event.Trigger ?? row.Trigger}));
            } catch (error) {
                throw new CommandFailure('FAILED', errorMessage(error), 'args.waves');
            }
            const kept = events.filter((row, index) => !member(row, index));
            write([...kept, ...additions]);
            return {indexes: additions.map((_, at) => kept.length + at)};
        });
    }
};
export const eventCommands: readonly MapCommand[] = [eventAdd, eventSet, eventRemove, eventSetWaves];
