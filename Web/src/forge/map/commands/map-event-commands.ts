import {z} from 'zod';
import {CommandFailure} from '../../lib/page-commands.ts';
import {deepCopyForgeJson} from '../../json.ts';
import type {CustomSound} from '../../custom-sound.ts';
import {editNativeBlock} from '../map-native-document.ts';
import {createNativeEditingView} from '../map-native-authoring.ts';
import {blockFor} from '../map-native-lookup.ts';
import {nativeNumber, nativeObject} from '../map-native-values.ts';
import {terminalCommandProblem, type ControlEventOptions} from '../map-native-commands.ts';
import {withResolvedPlacements} from '../map-room-layout.ts';
import {mapWaveResources, type MapWaveResource} from '../map-wave-resources.ts';
import {carryZoneSound, zoneEffectFromOptions, zoneEffectOptions, type MapZoneEffect, type MapZoneEvent} from '../map-zone-events.ts';
import {repairObjectiveEvents} from '../map-event-timing.ts';
import {resolveObjectiveContext} from '../map-native-objective-context.ts';
import type {NativeEditingDocument, NativeGameData} from '../map-native-types.ts';
import type {MapProject, NativeBlock} from '../map-types.ts';
import {
    attempt,
    focusObjective,
    gameData,
    levelEntry,
    levelOf,
    levelParam,
    nativeEdit,
    zoneOf,
    type MapCommand,
    type MapCommandDraft,
    type MapCommandEnv
} from './map-command-context.ts';
import {
    behaviorWhen,
    eventCell,
    eventEffects,
    eventTimings,
    eventWhenNames,
    levelEvents,
    momentsOf,
    type EventEffect,
    type EventOwner
} from './map-event-lists.ts';
import {
    effectFieldNames,
    effectFieldParams,
    effectNames,
    effectOptions,
    effectView,
    encodeEffect,
    type EffectContext,
    type EffectValues
} from './map-event-effects.ts';

/** Events: what a zone, a door, a terminal command, a scan or an objective does when something happens. The effects are the ones of the event
 *  dialog, written by the same encoder (`controlEvents`); the timings vanilla event lists do not have are rows of the level's zone events, as in
 *  that dialog. An effect is addressed by its id (`event`), which a change keeps. */
const ownerParams = {
    zone: z.string().describe('Zone id, for the timings that need a zone').optional(),
    terminal: z.number().int().min(0).describe('Terminal index in the zone, for terminalCommand (terminal_add returns it); or give specific').optional(),
    specific: z.string().describe('Id of a specific terminal of the zone, for terminalCommand; or give terminal').optional(),
    command: z.number().int().min(0).describe('Index of the command on that terminal, for terminalCommand (terminalCommand_add returns it)').optional(),
    typed: z.string().describe('Only for terminalCommandTyped: the command word it listens for; omitted = any command').optional(),
    scan: z.string().describe('Id of a placed scan (map_read "scans"), for sceneScanDone').optional(),
    layer: z.literal([0, 1, 2]).describe('Objective layer, for the objective timings: 0 main, 1 secondary, 2 overload').optional(),
    chain: z.string().describe('Chained objective id; omitted = the layer objective').optional(),
    round: z.number().int().min(0).describe('Round, counted from 0, for the timedRound timings').optional(),
    wave: z.number().int().min(0).describe('Reactor wave, counted from 0, for reactorWave').optional(),
    moment: z
        .enum(['warmup', 'wave', 'verified', 'changed', 'inserted', 'extracted'])
        .describe('When in it, required for reactorWave (warmup, wave, verified) and activateHsu (changed, inserted, extracted)')
        .optional()
} as const;
const whenParam = z
    .enum(eventWhenNames as [string, ...string[]])
    .describe('When it runs: ' + eventTimings.map(row => `${row.id} (${row.needs.join(' + ')}: ${row.about})`).join('; '));
type EventArgs = EventOwner & {level?: string; effect?: string; event?: string; index?: number} & EffectValues;
const valuesOf = (args: EventArgs): EffectValues =>
    Object.fromEntries(effectFieldNames.flatMap(name => (args[name] === undefined ? [] : [[name, args[name]]])));
const ownerOf = ({when, zone, terminal, specific, command, typed, scan, layer, chain, round, wave, moment}: EventArgs): EventOwner => ({
    when,
    zone,
    terminal,
    specific,
    command,
    typed,
    scan,
    layer,
    chain,
    round,
    wave,
    moment
});

interface Prepared {
    data: NativeGameData;
    clip?: CustomSound;
    waves?: MapWaveResource[];
}
async function prepare(args: EventArgs, env: MapCommandEnv, draft: MapCommandDraft): Promise<Prepared> {
    const data = await env.gameData(),
        audio = args.audio as string | undefined;
    let waves: MapWaveResource[] | undefined;
    if (args.startWave !== undefined) {
        const entry = levelEntry(draft, args.level),
            project = deepCopyForgeJson(entry.project);
        waves = await mapWaveResources(entry.id, project, createNativeEditingView(project, data), data);
    }
    return {data, clip: audio === undefined ? undefined : await env.audioClip(audio), waves};
}
const contextOf = (
    project: MapProject,
    game: NativeEditingDocument,
    env: MapCommandEnv,
    prepared: Prepared,
    origin: EffectContext['origin'],
    behavior: boolean
): EffectContext => ({
    project,
    game,
    data: prepared.data,
    origin,
    behavior,
    grid: () => withResolvedPlacements(project, env.profileOf),
    clip: prepared.clip,
    waves: prepared.waves
});
function focusOwner(draft: MapCommandDraft, level: string | undefined, owner: EventOwner) {
    if (owner.zone) draft.focus?.(level, {type: 'zone', id: owner.zone});
    else if (owner.layer !== undefined) focusObjective(draft, level, owner.layer, owner.chain);
}

// ---- Behavior timings ----
const missing = (args: {event?: string; index?: number}) =>
    new CommandFailure(
        'NOT_FOUND',
        (args.event ? 'Event ' + args.event : 'Event ' + args.index) + ' not found; map_read "events" lists the events of the level',
        args.event ? 'args.event' : 'args.index'
    );
const zoneRow = (project: MapProject, effectId: string): {row: MapZoneEvent; at: number} | null => {
    for (const row of project.zoneEvents ?? []) {
        const at = row.effects.findIndex(effect => effect.id === effectId);
        if (at >= 0) return {row, at};
    }
    return null;
};
function behaviorEffect(ctx: EffectContext, action: string, values: EffectValues, before: ControlEventOptions | null): MapZoneEffect {
    const options = effectOptions(ctx, action, values, before);
    const effect = attempt('args.effect', () => zoneEffectFromOptions(options));
    if (options.audioClip) carryZoneSound(ctx.project, options.audioClip);
    return effect;
}
function addBehaviorEvent(
    project: MapProject,
    owner: EventOwner,
    make: (origin: EffectContext['origin'], game: NativeEditingDocument) => MapZoneEffect,
    game: NativeEditingDocument
) {
    if (!owner.zone) throw new CommandFailure('BAD_ARGS', 'zone is required for ' + owner.when, 'args.zone');
    const zoneId = zoneOf(project, owner.zone, 'args.zone').id,
        timing = behaviorWhen[owner.when]!,
        command = owner.typed?.trim();
    if (command !== undefined) {
        if (timing !== 'terminal-command') throw new CommandFailure('BAD_ARGS', 'typed goes only with terminalCommandTyped', 'args.typed');
        const problem = terminalCommandProblem(command);
        if (problem) throw new CommandFailure('BAD_ARGS', problem, 'args.typed');
    }
    const effect = make(
        attempt('args.zone', () => originOf(game, zoneId)),
        game
    );
    const rows = (project.zoneEvents ??= []),
        same = rows.find(row => row.zoneId === zoneId && row.timing === timing && row.command === command);
    if (same) same.effects.push(effect);
    else rows.push({id: crypto.randomUUID(), zoneId, timing, ...(command ? {command} : {}), effects: [effect]});
    return effect.id;
}
function originOf(game: NativeEditingDocument, zoneId: string): EffectContext['origin'] {
    const zone = game.bindings.zones[zoneId]!,
        layout = game.bindings.layouts[zone.layoutId]!;
    return {layoutId: layout.id, index: zone.index, layer: layout.layer, dimension: layout.dimension};
}

// ---- Native event lists ----
/** Rewrites one native list: `edit` gets its events and gives the new ones; the block is copied for the level when it is still a vanilla one. */
function editList<T>(
    project: MapProject,
    data: NativeGameData,
    owner: EventOwner,
    edit: (events: NativeBlock[], cell: ReturnType<typeof eventCell>, game: NativeEditingDocument) => {events: NativeBlock[]; result: T}
): T {
    return nativeEdit(project, data, 'args.when', game => {
        const cell = eventCell(project, game, data, owner),
            root = blockFor(game, data, cell.type, cell.id)!;
        const {events, result} = edit(cell.read(root), cell, game);
        editNativeBlock(game, data, cell.type, cell.id, block => cell.write(block, events));
        return result;
    });
}
/** The effect an `event` id names, or the one an index of a list belongs to. */
function findEffect(project: MapProject, data: NativeGameData, args: EventArgs): EventEffect {
    const game = createNativeEditingView(project, data);
    if (args.event !== undefined) {
        const found = levelEvents(project, game, data).find(row => row.id === args.event);
        if (!found) throw missing(args);
        return found;
    }
    if (args.when === undefined || args.index === undefined)
        throw new CommandFailure('BAD_ARGS', 'Give event (an id map_read "events" lists), or when with its place and index', 'args.event');
    const owner = ownerOf(args),
        cell = eventCell(project, game, data, owner),
        found = eventEffects(owner, cell.read(blockFor(game, data, cell.type, cell.id)!), game, data, project).find(row => row.indexes.includes(args.index!));
    if (!found) throw missing(args);
    return found;
}
/** Native fields of an event the effect form cannot hold as a whole that can still be set on their own. */
const rawFields: Partial<Record<keyof EffectValues, string>> = {
    delay: 'Delay',
    object: 'WorldEventObjectFilter',
    source: 'WorldEventTriggerObjectFilter',
    on: 'Enabled',
    count: 'Count',
    enemy: 'EnemyID',
    fog: 'FogSetting',
    transition: 'FogTransitionDuration',
    sound: 'SoundID',
    subtitle: 'SoundSubtitle',
    dialogue: 'DialogueID',
    clearDimension: 'ClearDimension'
};
function rawPatch(events: NativeBlock[], values: EffectValues): NativeBlock[] {
    const names = Object.keys(values) as (keyof EffectValues)[],
        other = names.find(name => !rawFields[name]);
    if (other)
        throw new CommandFailure(
            'FAILED',
            `This imported event holds values the effect settings cannot express, so only ${Object.keys(rawFields).join(', ')} can be changed on it. Remove it with event_remove and add the effect anew with event_add`,
            'args.' + other
        );
    return events.map(event => ({...event, ...Object.fromEntries(names.map(name => [rawFields[name]!, values[name] as never]))}));
}

const eventAdd: MapCommand = {
    id: 'event.add',
    workshop: 'map',
    summary:
        'Add an effect that runs when something happens: at a zone, its door or terminals, a terminal command, a placed scan, or an objective. Give when with the place it needs, effect, and the settings that effect uses (read catalog/events for the effects with the settings each uses and needs, and the timings). Returns event, the id event_set and event_remove take; map_read "events" shows the result.',
    params: z.strictObject({
        level: levelParam,
        when: whenParam,
        ...ownerParams,
        effect: z.enum(effectNames).describe('What happens; catalog/events/effects describes each and names the settings it uses and needs'),
        ...effectFieldParams
    }),
    example: {when: 'openDoor', zone: '<zone id>', effect: 'lights-off', delay: 2, message: 'Power failure'},
    prepare,
    run: (draft, args: EventArgs & {effect: string}, env, prepared: Prepared) => {
        const project = levelOf(draft, args.level),
            values = valuesOf(args),
            owner = ownerOf(args);
        focusOwner(draft, args.level, owner);
        if (owner.when in behaviorWhen) {
            const game = createNativeEditingView(project, prepared.data);
            return {
                event: addBehaviorEvent(
                    project,
                    owner,
                    (origin, view) => behaviorEffect(contextOf(project, view, env, prepared, origin, true), args.effect, values, null),
                    game
                )
            };
        }
        const moments = momentsOf(owner.when);
        if (moments.length && !owner.moment)
            throw new CommandFailure('BAD_ARGS', `${owner.when} needs moment: ${moments.join(', ')}; without it the game never runs the event`, 'args.moment');
        if ((owner.when === 'trigger') !== (values.source !== undefined))
            throw new CommandFailure(
                'BAD_ARGS',
                'source names the triggered object: it is required for the timing trigger and goes with no other',
                'args.source'
            );
        return editList(project, prepared.data, owner, (events, cell, game) => {
            const id = crypto.randomUUID(),
                ctx = contextOf(project, game, env, prepared, cell.origin, false),
                added = encodeEffect(ctx, {...effectOptions(ctx, args.effect, values, null), effectId: id}, cell.trigger);
            return {events: [...events, ...added], result: {event: id, indexes: added.map((_, at) => events.length + at)}};
        });
    }
};
const eventPick = {
    event: z.string().describe('Id of the effect: event_add returns it, map_read "events" lists them').optional(),
    index: z.number().int().min(0).describe('Instead of event: the index in the list that when and its place name').optional()
} as const;
const eventSet: MapCommand = {
    id: 'event.set',
    workshop: 'map',
    summary:
        'Change an effect in place: give only the settings to change, or effect to turn it into another one (delay, message, onlyWhen and source stay). moment moves a reactor or HSU event to another moment. To move it to another timing, remove it and add it there. The id stays.',
    params: z.strictObject({
        level: levelParam,
        ...eventPick,
        when: whenParam.optional(),
        ...ownerParams,
        effect: z.enum(effectNames).describe('Another effect; omitted = keep the effect').optional(),
        ...effectFieldParams
    }),
    example: {event: '<event id>', delay: 5},
    prepare,
    run: (draft, args: EventArgs, env, prepared: Prepared) => {
        const project = levelOf(draft, args.level),
            values = valuesOf(args),
            {data} = prepared;
        const zone = args.event === undefined ? null : zoneRow(project, args.event);
        if (zone) {
            const game = createNativeEditingView(project, data),
                origin = attempt('args.event', () => originOf(game, zone.row.zoneId)),
                before = zoneEffectOptions(zone.row.effects[zone.at]!, project, origin.index),
                ctx = contextOf(project, game, env, prepared, origin, true);
            zone.row.effects[zone.at] = behaviorEffect(ctx, args.effect ?? before.action, values, {...before, layer: before.layer ?? origin.layer});
            focusOwner(draft, args.level, {when: '', zone: zone.row.zoneId});
            return {event: args.event};
        }
        const found = findEffect(project, data, args),
            moment = args.moment ?? found.owner.moment,
            owner = {...found.owner, moment};
        focusOwner(draft, args.level, owner);
        return editList(project, data, owner, (events, cell, game) => {
            const action = args.effect ?? found.action,
                first = events[found.indexes[0]!]!,
                wave = nativeObject(first.EnemyWaveData),
                trigger = moment ? cell.trigger : (nativeNumber(first.Trigger) ?? cell.trigger);
            // A vanilla wave event names wave tables instead of waves of the level: giving it waves keeps how they come.
            const before: ControlEventOptions | null =
                found.options ??
                (values.waves !== undefined && action === 'reinforcements'
                    ? {
                          action: 'reinforcements',
                          zoneIndex: cell.origin.index,
                          delay: nativeNumber(first.Delay) ?? 0,
                          waveData: {
                              AreaDistance: nativeNumber(wave?.AreaDistance) ?? 1,
                              SpawnDelay: nativeNumber(wave?.SpawnDelay) ?? 0,
                              TriggerAlarm: wave?.TriggerAlarm === true,
                              IntelMessage: wave?.IntelMessage ?? 0
                          }
                      }
                    : null);
            const id = found.id ?? crypto.randomUUID();
            let next: NativeBlock[];
            if (before || args.effect) {
                const ctx = contextOf(project, game, env, prepared, cell.origin, false);
                next = encodeEffect(ctx, {...effectOptions(ctx, action!, values, before), effectId: id.replaceAll('/', '-')}, trigger);
            } else next = rawPatch(found.events, values).map(event => ({...event, Trigger: trigger}));
            const at = found.indexes[0]!,
                kept = events.filter((_, index) => !found.indexes.includes(index));
            return {
                events: [...kept.slice(0, at), ...next, ...kept.slice(at)],
                result: {event: before || args.effect ? id.replaceAll('/', '-') : found.id, indexes: next.map((_, offset) => at + offset)}
            };
        });
    }
};
const eventRemove: MapCommand = {
    id: 'event.remove',
    workshop: 'map',
    summary: 'Remove an effect with all its events. Give event, or when with its place and index.',
    params: z.strictObject({level: levelParam, ...eventPick, when: whenParam.optional(), ...ownerParams}),
    example: {event: '<event id>'},
    prepare: gameData,
    run: (draft, args: EventArgs, _env, data: NativeGameData) => {
        const project = levelOf(draft, args.level),
            zone = args.event === undefined ? null : zoneRow(project, args.event);
        if (zone) {
            zone.row.effects.splice(zone.at, 1);
            if (!zone.row.effects.length) project.zoneEvents = project.zoneEvents!.filter(row => row !== zone.row);
            if (!project.zoneEvents!.length) delete project.zoneEvents;
            focusOwner(draft, args.level, {when: '', zone: zone.row.zoneId});
            return {removed: args.event};
        }
        const found = findEffect(project, data, args);
        focusOwner(draft, args.level, found.owner);
        return editList(project, data, found.owner, events => ({
            events: events.filter((_, index) => !found.indexes.includes(index)),
            result: {removed: found.id ?? args.index}
        }));
    }
};
/** The button of the objective's timing problems and this command run `repairObjectiveEvents`. */
const objectiveRepairEvents: MapCommand = {
    id: 'objective.repairEvents',
    workshop: 'map',
    summary:
        "Repair the timing of an objective's events that the check panel reports as never running: reactor events without a moment run when the wave comes, HSU events without one when the item is taken out, landing events run on landing, and exit effects stored in the timing setting move back to the exit list. Returns how many places changed. event_set moment picks another moment afterwards.",
    params: z.strictObject({
        level: levelParam,
        layer: z.literal([0, 1, 2]).describe('Objective layer: 0 main, 1 secondary, 2 overload'),
        chain: z.string().describe('Chained objective id; omitted = the layer objective').optional()
    }),
    example: {layer: 0},
    prepare: gameData,
    run: (draft, args: {level?: string; layer: 0 | 1 | 2; chain?: string}, _env, data: NativeGameData) => {
        const project = levelOf(draft, args.level);
        focusObjective(draft, args.level, args.layer, args.chain);
        return nativeEdit(project, data, 'args.layer', game => {
            const id = resolveObjectiveContext(game, data, {layer: args.layer, ...(args.chain ? {chainId: args.chain} : {})}).objective?.persistentID;
            if (id === undefined) throw new CommandFailure('NOT_FOUND', 'That objective layer or chained step does not exist in this level', 'args.layer');
            return {repaired: repairObjectiveEvents(game, data, id)};
        });
    }
};
export const eventCommands: readonly MapCommand[] = [eventAdd, eventSet, eventRemove, objectiveRepairEvents];

/** `map_read "events"`: every effect of the level with its id, when it runs and its settings, in the words event_add takes. */
export function readLevelEvents(project: MapProject, data: NativeGameData, env: Pick<MapCommandEnv, 'profileOf'>) {
    const game = createNativeEditingView(project, data),
        grid = () => withResolvedPlacements(project, env.profileOf),
        whenOf = Object.fromEntries(Object.entries(behaviorWhen).map(([when, timing]) => [timing, when]));
    const native = levelEvents(project, game, data).map(row => {
        const {origin} = eventCell(project, game, data, row.owner);
        return {
            event: row.id,
            ...row.owner,
            indexes: row.indexes,
            ...(row.options
                ? effectView(row.options, {project, game, data, origin, behavior: false, grid})
                : {effect: row.action, stored: row.events, note: 'Imported event with values the effect settings cannot express: read stored'})
        };
    });
    const behaviors = (project.zoneEvents ?? []).flatMap(row => {
        if (!game.bindings.zones[row.zoneId]) return [];
        const origin = originOf(game, row.zoneId);
        return row.effects.map(effect => ({
            event: effect.id,
            when: whenOf[row.timing],
            zone: row.zoneId,
            ...(row.command ? {typed: row.command} : {}),
            ...effectView(zoneEffectOptions(effect, project, origin.index), {project, game, data, origin, behavior: true, grid})
        }));
    });
    return [...native, ...behaviors];
}
