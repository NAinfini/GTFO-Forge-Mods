import {CommandFailure} from '../../lib/page-commands.ts';
import {t} from '../../../shared/i18n/i18n.ts';
import type {JsonValue} from '../../contracts.ts';
import {behaviorOnlyActions, controlEffectGroups, hasBulkheadRoot, terminalActions, type ControlEventOptions} from '../map-native-commands.ts';
import {hostOrigin, zoneBinding} from '../map-event-hosts.ts';
import {eventMoments} from '../map-event-timing.ts';
import {doorTriggers} from '../map-native-audio.ts';
import {blockFor} from '../map-native-lookup.ts';
import {objectiveEventTriggers} from '../map-native-objective.ts';
import {listObjectiveContexts, resolveObjectiveContext} from '../map-native-objective-context.ts';
import {sceneScans} from '../map-native-scene-scan.ts';
import {nativeNumber, nativeObjects, nativeString} from '../map-native-values.ts';
import type {NativeEditingDocument, NativeGameData} from '../map-native-types.ts';
import type {MapProject, NativeBlock} from '../map-types.ts';
import type {MapZoneEventTiming} from '../map-zone-events.ts';
import {notFound, zoneOf} from './map-command-context.ts';

/** The event lists a level has, each under one timing name: where it is stored, which trigger value its events carry, and what is in it. The event
 *  commands and the `events` reading path go through this one table. */
const zoneWhen = {
    approachDoor: 'EventsOnApproachDoor',
    unlockDoor: 'EventsOnUnlockDoor',
    openDoor: 'EventsOnOpenDoor',
    doorScanStart: 'EventsOnDoorScanStart',
    doorScanDone: 'EventsOnDoorScanDone',
    terminalAlarmOff: 'EventsOnTerminalDeactivateAlarm',
    trigger: 'EventsOnTrigger',
    bossDeath: 'EventsOnBossDeath',
    portalWarp: 'EventsOnPortalWarp'
} as const;
const objectiveWhen = {elevatorLand: 'EventsOnElevatorLand', activate: 'EventsOnActivate', win: 'EventsOnGotoWin'} as const;
const roundWhen = {
    timedRoundStart: 'TimedTerminalSequence_EventsOnSequenceStart',
    timedRoundDone: 'TimedTerminalSequence_EventsOnSequenceDone',
    timedRoundFail: 'TimedTerminalSequence_EventsOnSequenceFail'
} as const;
const momentWhen = {reactorWave: eventMoments.ReactorWaves, activateHsu: eventMoments.ActivateHSU_Events} as const;
/** Timings the vanilla event lists do not have: rows of the level's zone events, exported as behaviors. */
export const behaviorWhen: Readonly<Record<string, MapZoneEventTiming>> = {
    enterZone: 'zone-enter',
    enterZoneEach: 'zone-enter-each',
    leaveZone: 'zone-leave',
    terminalCommandTyped: 'terminal-command',
    terminalLogin: 'terminal-login',
    terminalLogRead: 'terminal-log-read'
};
/** Every timing with what it needs and when it runs: the `when` parameter's words and the timing rows of `catalog/events`. */
export const eventTimings: readonly {id: string; needs: readonly string[]; about: string}[] = [
    {id: 'approachDoor', needs: ['zone'], about: "someone first comes near the zone's entry door"},
    {id: 'unlockDoor', needs: ['zone'], about: "the zone's entry door is unlocked"},
    {id: 'openDoor', needs: ['zone'], about: "the zone's entry door opens"},
    {id: 'doorScanStart', needs: ['zone'], about: "the scan of the zone's entry door starts"},
    {id: 'doorScanDone', needs: ['zone'], about: "the scan of the zone's entry door is finished"},
    {id: 'terminalAlarmOff', needs: ['zone'], about: "a terminal switches off the alarm of the zone's entry door"},
    {id: 'trigger', needs: ['zone', 'source'], about: 'an object built into a room of the zone is triggered; source names the object'},
    {id: 'bossDeath', needs: ['zone'], about: 'a boss dies in the zone'},
    {id: 'portalWarp', needs: ['zone'], about: 'a portal in the zone warps the team'},
    {id: 'terminalCommand', needs: ['zone', 'terminal or specific', 'command'], about: "one of the terminal's own commands (terminalCommand_add) is run"},
    {id: 'enterZone', needs: ['zone'], about: 'someone enters the zone for the first time; runs once'},
    {id: 'enterZoneEach', needs: ['zone'], about: 'each time someone enters the zone'},
    {id: 'leaveZone', needs: ['zone'], about: 'each time someone leaves the zone'},
    {id: 'terminalCommandTyped', needs: ['zone'], about: 'a command is typed on any terminal of the zone; typed limits it to one command'},
    {id: 'terminalLogin', needs: ['zone'], about: 'someone logs in on a terminal of the zone'},
    {id: 'terminalLogRead', needs: ['zone'], about: 'someone reads a log on a terminal of the zone'},
    {id: 'sceneScanDone', needs: ['scan'], about: 'a scan placed in the level (map_read "scans") is finished'},
    {id: 'elevatorLand', needs: ['layer'], about: 'the elevator lands'},
    {id: 'activate', needs: ['layer'], about: 'the objective starts'},
    {
        id: 'win',
        needs: ['layer'],
        about: 'the objective is done, or the extraction scan makes progress: the setting WardenObjective.EventsOnGotoWinTrigger (native_setOption) picks which'
    },
    {id: 'timedRoundStart', needs: ['layer', 'round'], about: 'a round of a timed terminal sequence starts'},
    {id: 'timedRoundDone', needs: ['layer', 'round'], about: 'a round of a timed terminal sequence is done'},
    {id: 'timedRoundFail', needs: ['layer', 'round'], about: 'a round of a timed terminal sequence fails'},
    {id: 'reactorWave', needs: ['layer', 'wave', 'moment'], about: 'a reactor wave reaches the moment: warmup, wave (the enemies come) or verified'},
    {
        id: 'activateHsu',
        needs: ['layer', 'moment'],
        about: 'the HSU (or neonate machine) reaches the moment: changed (its state changes), inserted (the item is in) or extracted (the item is taken out)'
    }
];
export const eventWhenNames = eventTimings.map(row => row.id);

export interface EventOwner {
    when: string;
    zone?: string;
    terminal?: number;
    specific?: string;
    command?: number;
    typed?: string;
    scan?: string;
    layer?: 0 | 1 | 2;
    chain?: string;
    round?: number;
    wave?: number;
    moment?: string;
}
/** One native event list: the block it is in, the place its effects are encoded for, and the trigger value its events need to run. */
export interface EventCell {
    type: 'LevelLayout' | 'WardenObjective';
    id: number;
    origin: {layoutId: number; index: number; layer: number; dimension: number};
    trigger: number;
    read(root: NativeBlock): NativeBlock[];
    write(root: NativeBlock, events: NativeBlock[]): void;
}
const need = <T>(value: T | undefined, name: string, when: string): T => {
    if (value === undefined) throw new CommandFailure('BAD_ARGS', name + ' is required for ' + when, 'args.' + name);
    return value;
};
const rowsOf = (value: JsonValue | undefined) => nativeObjects(value) as NativeBlock[];

export function eventCell(project: MapProject, game: NativeEditingDocument, data: NativeGameData, owner: EventOwner): EventCell {
    const {when} = owner;
    if (when === 'sceneScanDone') {
        const id = need(owner.scan, 'scan', when),
            row = sceneScans(game, data).find(scan => scan.placement.authorId === id),
            zoneId =
                row &&
                Object.entries(game.bindings.zones).find(([, zone]) => zone.index === row.zoneIndex && layoutIdOf(game, zone.layoutId) === row.layoutId)?.[0];
        if (!row || !zoneId) throw new CommandFailure('NOT_FOUND', 'Scan ' + id + ' not found; map_read "scans" lists the placed scans', 'args.scan');
        return zoneCell(game, zoneId, 0, zone => {
            const scan = rowsOf(zone.WorldEventChainedPuzzleDatas).find(entry => entry.authorId === id);
            if (!scan) throw notFound('Scan ' + id, 'args.scan');
            return [scan, 'EventsOnScanDone'];
        });
    }
    if (when in zoneWhen || when === 'terminalCommand') {
        const zoneId = zoneOf(project, need(owner.zone, 'zone', when), 'args.zone').id;
        if (when === 'terminalCommand') {
            const at = need(owner.command, 'command', when);
            if ((owner.terminal === undefined) === (owner.specific === undefined))
                throw new CommandFailure('BAD_ARGS', 'Give terminal or specific (one of the two) for terminalCommand', 'args.terminal');
            return zoneCell(game, zoneId, 0, zone => {
                const terminal =
                    owner.specific === undefined
                        ? rowsOf(zone.TerminalPlacements)[owner.terminal!]
                        : rowsOf(zone.SpecificTerminalSpawnDatas).find(row => row.authorId === owner.specific);
                if (!terminal)
                    throw notFound('Terminal ' + (owner.specific ?? owner.terminal), owner.specific === undefined ? 'args.terminal' : 'args.specific');
                const command = rowsOf(terminal.UniqueCommands)[at];
                if (!command)
                    throw new CommandFailure(
                        'NOT_FOUND',
                        'Command ' + at + ' not found; this terminal has ' + rowsOf(terminal.UniqueCommands).length + '. Add one with terminalCommand_add',
                        'args.command'
                    );
                return [command, 'CommandEvents'];
            });
        }
        const field = zoneWhen[when as keyof typeof zoneWhen],
            origin = zoneBinding(game, zoneId);
        if (doorTriggers.some(([key]) => key === field) && origin.index === 0 && !hasBulkheadRoot(game, data, origin.layer, origin.layoutId))
            throw new CommandFailure('BAD_ARGS', 'The start zone has no entry door, so ' + when + ' never happens there', 'args.zone');
        return zoneCell(game, zoneId, 0, zone => [zone, field]);
    }
    const layer = need(owner.layer, 'layer', when),
        context = {layer, ...(owner.chain ? {chainId: owner.chain} : {})};
    let id: number | undefined;
    try {
        id = resolveObjectiveContext(game, data, context).objective?.persistentID;
    } catch {
        id = undefined;
    }
    if (id === undefined) throw new CommandFailure('NOT_FOUND', 'That objective layer or chained step does not exist in this level', 'args.layer');
    const base = {type: 'WardenObjective' as const, id, origin: hostOrigin(game, data, {kind: 'objective', objective: context, phase: 'start'})};
    if (when in objectiveWhen) {
        const field = objectiveWhen[when as keyof typeof objectiveWhen];
        return {
            ...base,
            trigger: field === 'EventsOnElevatorLand' ? 0 : objectiveEventTriggers[field],
            read: root => rowsOf(root[field]),
            write: (root, events) => {
                root[field] = events;
            }
        };
    }
    if (when in roundWhen) {
        const field = roundWhen[when as keyof typeof roundWhen],
            round = need(owner.round, 'round', when),
            rounds = nativeNumber(blockFor(game, data, 'WardenObjective', id)?.TimedTerminalSequence_NumberOfRounds) ?? 0;
        if (round >= rounds) throw new CommandFailure('NOT_FOUND', 'Round ' + round + ' not found; the objective has ' + rounds, 'args.round');
        return {
            ...base,
            trigger: 0,
            read: root => (Array.isArray(root[field]) ? rowsOf((root[field] as JsonValue[])[round]) : []),
            write: (root, events) => {
                const lists = Array.isArray(root[field]) ? (root[field] as JsonValue[]) : [];
                while (lists.length <= round) lists.push([]);
                lists[round] = events;
                root[field] = lists;
            }
        };
    }
    const moments = momentWhen[when as keyof typeof momentWhen] as Record<string, number> | undefined;
    if (!moments) throw new CommandFailure('BAD_ARGS', when + ' is not an event list', 'args.when');
    if (owner.moment !== undefined && !(owner.moment in moments))
        throw new CommandFailure('BAD_ARGS', 'moment of ' + when + ' is one of ' + Object.keys(moments).join(', '), 'args.moment');
    const trigger = owner.moment === undefined ? 0 : moments[owner.moment]!;
    if (when === 'activateHsu')
        return {
            ...base,
            trigger,
            read: root => rowsOf(root.ActivateHSU_Events),
            write: (root, events) => {
                root.ActivateHSU_Events = events;
            }
        };
    const at = need(owner.wave, 'wave', when),
        waveOf = (root: NativeBlock) => {
            const waves = rowsOf(root.ReactorWaves);
            if (!waves[at]) throw new CommandFailure('NOT_FOUND', 'Reactor wave ' + at + ' not found; the objective has ' + waves.length, 'args.wave');
            return waves[at]!;
        };
    return {
        ...base,
        trigger,
        read: root => rowsOf(waveOf(root).Events),
        write: (root, events) => {
            waveOf(root).Events = events;
        }
    };
}
const layoutIdOf = (game: NativeEditingDocument, layout: string) => game.bindings.layouts[layout]?.id;
function zoneCell(game: NativeEditingDocument, zoneId: string, trigger: number, holder: (zone: NativeBlock) => readonly [NativeBlock, string]): EventCell {
    const origin = zoneBinding(game, zoneId);
    const inZone = (root: NativeBlock) => {
        const zone = rowsOf(root.Zones).find(row => row.authorId === zoneId);
        if (!zone) throw new CommandFailure('FAILED', t('map.changedProject'), 'args.zone');
        return holder(zone);
    };
    return {
        type: 'LevelLayout',
        id: origin.layoutId,
        origin,
        trigger,
        read: root => {
            const [row, field] = inZone(root);
            return rowsOf(row[field]);
        },
        write: (root, events) => {
            const [row, field] = inZone(root);
            row[field] = events;
        }
    };
}
/** `reactorWave` and `activateHsu` events run only at a moment; adding one without it would write an event the game never runs. */
export const momentsOf = (when: string): readonly string[] => Object.keys(momentWhen[when as keyof typeof momentWhen] ?? {});
const momentOf = (when: string, event: NativeBlock): string | undefined =>
    Object.entries(momentWhen[when as keyof typeof momentWhen] ?? {}).find(([, value]) => value === event.Trigger)?.[0];

const actionOfType = new Map<number, string>();
for (const [action, , type] of terminalActions)
    if (!behaviorOnlyActions.has(action) && !['wave', 'enemy-wave', 'lights-cycle'].includes(action) && !actionOfType.has(type)) actionOfType.set(type, action);
/** One effect of a list: the events it is stored as, and its settings when the effect form can hold every value of them. */
export interface EventEffect {
    owner: EventOwner;
    /** What event_set and event_remove take as `event`; an imported event without an id is named by its timing and index. */
    id: string | null;
    indexes: number[];
    events: NativeBlock[];
    action: string | null;
    options: ControlEventOptions | null;
}
export function eventEffects(owner: EventOwner, events: NativeBlock[], game: NativeEditingDocument, data: NativeGameData, project: MapProject): EventEffect[] {
    return controlEffectGroups(events, game, data, project).map(group => {
        const members = group.indices.map(index => events[index]!),
            first = members[0]!,
            imported = group.id.startsWith('imported:'),
            action =
                group.options?.action ??
                nativeString(first.authorId)?.match(/^fx\/[^/]+\/([^/]+)\//)?.[1] ??
                actionOfType.get(nativeNumber(first.Type) ?? -1) ??
                null;
        // A vanilla event has no effect identity; read as one it is editable like an authored effect as long as no value is lost.
        const options =
            group.options ??
            (imported && action ? (controlEffectGroups([{...first, authorId: `fx/imported/${action}/0/0`}], game, data, project)[0]?.options ?? null) : null);
        const moment = momentOf(owner.when, first);
        return {
            owner: moment ? {...owner, moment} : owner,
            id: imported ? (nativeString(first.authorId) ?? null) : group.id,
            indexes: group.indices,
            events: members,
            action,
            options
        };
    });
}
/** Every native event of the level, list by list. */
export function levelEvents(project: MapProject, game: NativeEditingDocument, data: NativeGameData): EventEffect[] {
    const owners: EventOwner[] = [];
    for (const zone of project.zones) {
        const binding = game.bindings.zones[zone.id],
            layout = binding && blockFor(game, data, 'LevelLayout', layoutIdOf(game, binding.layoutId) ?? 0),
            row = rowsOf(layout?.Zones).find(entry => entry.authorId === zone.id);
        if (!row) continue;
        for (const [when, field] of Object.entries(zoneWhen)) if (rowsOf(row[field]).length) owners.push({when, zone: zone.id});
        const commands = (terminal: NativeBlock, pick: Partial<EventOwner>) =>
            rowsOf(terminal.UniqueCommands).forEach((entry, command) => {
                if (rowsOf(entry.CommandEvents).length) owners.push({when: 'terminalCommand', zone: zone.id, ...pick, command});
            });
        rowsOf(row.TerminalPlacements).forEach((terminal, index) => commands(terminal, {terminal: index}));
        for (const terminal of rowsOf(row.SpecificTerminalSpawnDatas)) {
            const specific = nativeString(terminal.authorId);
            if (specific) commands(terminal, {specific});
        }
        for (const scan of rowsOf(row.WorldEventChainedPuzzleDatas)) {
            const id = nativeString(scan.authorId);
            if (id && rowsOf(scan.EventsOnScanDone).length) owners.push({when: 'sceneScanDone', scan: id});
        }
    }
    const seen = new Set<number>();
    for (const {context, objective} of listObjectiveContexts(game, data)) {
        if (!objective || seen.has(objective.persistentID)) continue;
        seen.add(objective.persistentID);
        const base = {layer: context.layer as 0 | 1 | 2, ...(context.chainId ? {chain: context.chainId} : {})};
        for (const [when, field] of Object.entries(objectiveWhen)) if (rowsOf(objective[field]).length) owners.push({when, ...base});
        const rounds = nativeNumber(objective.TimedTerminalSequence_NumberOfRounds) ?? 0;
        for (const [when, field] of Object.entries(roundWhen))
            (Array.isArray(objective[field]) ? objective[field] : []).forEach((events, round) => {
                if (round < rounds && rowsOf(events).length) owners.push({when, ...base, round});
            });
        rowsOf(objective.ReactorWaves).forEach((wave, index) => {
            if (rowsOf(wave.Events).length) owners.push({when: 'reactorWave', ...base, wave: index});
        });
        if (rowsOf(objective.ActivateHSU_Events).length) owners.push({when: 'activateHsu', ...base});
    }
    return owners.flatMap(owner => {
        const cell = eventCell(project, game, data, owner),
            root = blockFor(game, data, cell.type, cell.id);
        return root ? eventEffects(owner, cell.read(root), game, data, project) : [];
    });
}
