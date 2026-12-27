import {z} from 'zod';
import {t} from '../../../shared/i18n/i18n.ts';
import {CommandFailure} from '../../lib/page-commands.ts';
import {deepCopyForgeJson} from '../../json.ts';
import type {JsonValue} from '../../contracts.ts';
import {
    addDimension,
    addDimensionJourney,
    addVanillaDimension,
    dimensionJourneys,
    dimensionName,
    dimensionSpaceKinds,
    removeDimension,
    renameDimension,
    setDimensionSpace,
    type DimensionSpaceKind,
    type JourneyEntryHost,
    type JourneyPlan,
    type JourneyReturnMode,
    triggerWarpBehavior,
    triggerZoneHostRequest
} from '../map-dimensions.ts';
import type {GraphDocument} from '../../graph-document.ts';
import {
    applyDimensionEnvironmentPreset,
    dimensionEnvironmentPresets,
    ownDimensionSettings,
    setDimensionEnvironment,
    type DimensionEnvironmentGroup
} from '../map-dimension-environment.ts';
import {attachJourneyCountdown, removeJourneyCountdown, setJourneyCountdownLabel} from '../map-dimension-countdown.ts';
import {addDimensionLanding, landingRoomAccepts, moveDimensionLanding, removeDimensionLanding} from '../map-dimension-landings.ts';
import {clearEntryLanding, clearPlayerLandings, entryLandingId, landingZoneAllowed, setEntryLanding} from '../map-entry-landing.ts';
import {nativeField} from '../native-schema.ts';
import type {NativeGameData} from '../map-native-types.ts';
import type {MapProject, NativeMapProject} from '../map-types.ts';
import type {ObjectiveContext} from '../map-native-objective-context.ts';
import {authorText, authorTextParam, type AuthorText} from '../../text-resource.ts';
import {mapAuthoringLanguage} from '../map-authoring-language.ts';
import {attempt, levelOf, levelParam, nativeProject, notFound, roomOf, zoneOf, type MapCommand} from './map-command-context.ts';

/** 维度与落点的命令：与结构图的维度菜单、新建维度与旅程向导、维度的天色面板、落点面板和进入房间的「降落位置」走同一批函数
 *  （`map-dimensions.ts`、`map-dimension-environment.ts`、`map-dimension-countdown.ts`、`map-dimension-landings.ts`、`map-entry-landing.ts`）。
 *  改动大的函数在草稿的普通副本上跑，成功了整份换回去（命令草稿是代理对象）。 */

/** 在普通副本上跑一次改动，成功后换回草稿。 */
function onCopy<T>(project: MapProject, change: (copy: NativeMapProject) => T): T {
    const copy = deepCopyForgeJson(project);
    const value = change(nativeProject(copy));
    Object.assign(project, copy);
    return value;
}
function dimensionOf(project: MapProject, id: string, path = 'dimension') {
    const row = project.native?.dimensions.find(entry => entry.id === id);
    if (!row) throw notFound('Dimension ' + id, path);
    return row;
}
const dimensionParam = z.string().describe('Dimension id (level/native/dimensions)');
const position = z.array(z.number()).length(3).describe('[x,y,z] in metres in the room');

const dimensionAdd: MapCommand = {
    id: 'dimension.add',
    workshop: 'map',
    summary:
        'Add a dimension (the graph\'s "+"): a space of your own (space site = a ready vanilla arena site, build = rooms you attach to its start room) or one that refers to a vanilla dimension (vanilla, its block id; it follows the game until dimension.own). Returns its id. How players get in and back is dimension.addJourney.',
    params: z.strictObject({
        level: levelParam,
        name: z.string().describe('Name; omitted = Dimension N').optional(),
        space: z
            .enum(Object.keys(dimensionSpaceKinds) as [DimensionSpaceKind, ...DimensionSpaceKind[]])
            .describe('site or build; default build')
            .optional(),
        vanilla: z.number().int().min(0).describe('Vanilla Dimension block id to refer to instead of a space of your own').optional()
    }),
    example: {name: 'The other side', space: 'build'},
    prepare: (_args, env) => env.gameData(),
    run: (draft, args: {level?: string; name?: string; space?: DimensionSpaceKind; vanilla?: number}, _env, data: NativeGameData) => {
        if (args.vanilla !== undefined && (args.space !== undefined || args.name !== undefined))
            throw new CommandFailure('BAD_ARGS', 'A vanilla dimension takes neither name nor space', 'vanilla');
        const dimension = onCopy(levelOf(draft, args.level), project => {
            if (args.vanilla !== undefined) return addVanillaDimension(project, data, args.vanilla);
            const id = addDimension(project, data, args.name?.trim() || t('mapOutline.dimensionName', {n: project.native.dimensions.length + 2}));
            setDimensionSpace(project, id, args.space ?? 'build');
            return id;
        });
        return {dimension};
    }
};
const dimensionRename: MapCommand = {
    id: 'dimension.rename',
    workshop: 'map',
    summary: 'Rename a dimension of your own (a dimension that refers to a vanilla one is renamed after dimension.own).',
    params: z.strictObject({level: levelParam, dimension: dimensionParam, name: z.string().trim().min(1).describe('New name')}),
    example: {dimension: '<dimension id>', name: 'Hive'},
    run: (draft, args: {level?: string; dimension: string; name: string}) => {
        const project = levelOf(draft, args.level);
        dimensionOf(project, args.dimension);
        renameDimension(project, args.dimension, args.name);
    }
};
const dimensionRemove: MapCommand = {
    id: 'dimension.remove',
    workshop: 'map',
    summary: 'Delete a dimension with its zones and rooms. Refused while something else still refers to it (the failure says what).',
    params: z.strictObject({level: levelParam, dimension: dimensionParam}),
    example: {dimension: '<dimension id>'},
    run: (draft, args: {level?: string; dimension: string}) => {
        const project = levelOf(draft, args.level);
        dimensionOf(project, args.dimension);
        onCopy(project, copy => removeDimension(copy, args.dimension));
    }
};
const dimensionOwn: MapCommand = {
    id: 'dimension.own',
    workshop: 'map',
    summary:
        "Copy the vanilla dimension a dimension refers to into the level's own data, so its name, weather and other settings can change. No change for a dimension of your own.",
    params: z.strictObject({level: levelParam, dimension: dimensionParam}),
    example: {dimension: '<dimension id>'},
    prepare: (_args, env) => env.gameData(),
    run: (draft, args: {level?: string; dimension: string}, _env, data: NativeGameData) => {
        const project = levelOf(draft, args.level);
        dimensionOf(project, args.dimension);
        ownDimensionSettings(project, args.dimension, data);
    }
};
const presetGroup = (group: DimensionEnvironmentGroup) => z.enum(Object.keys(dimensionEnvironmentPresets[group]) as [string, ...string[]]);
const dimensionSetWeather: MapCommand = {
    id: 'dimension.setWeather',
    workshop: 'map',
    summary:
        "Set the sky, sandstorm and other DimensionData of a dimension of your own (a vanilla one first needs dimension.own): sky and sandstorm copy a vanilla preset; values sets any DimensionData field by its game name (e.g. DimensionFogData = the FogSettings id of the dimension's fog, IsOutside, LightAzimuth, LightElevation, LightIntensity, AmbientIntensity, Exposure, CloudsCoverage, Sandstorm, SandstormMinFog, DustColor). Presets apply first. level/native/blocks holds the dimension's data block to read back.",
    params: z.strictObject({
        level: levelParam,
        dimension: dimensionParam,
        sky: presetGroup('sky').describe('Sky preset: indoor, noon, day, dusk or dark').optional(),
        sandstorm: presetGroup('sandstorm').describe('Sandstorm preset: none, light or heavy').optional(),
        values: z
            .record(z.string(), z.union([z.number(), z.boolean(), z.string(), z.strictObject({r: z.number(), g: z.number(), b: z.number(), a: z.number()})]))
            .describe('DimensionData fields by game name, each with a value of its game type (number, boolean, colour object {r,g,b,a})')
            .optional()
    }),
    example: {dimension: '<dimension id>', sky: 'dusk', values: {DimensionFogData: 0}},
    prepare: (_args, env) => env.gameData(),
    run: (
        draft,
        args: {level?: string; dimension: string; sky?: string; sandstorm?: string; values?: Record<string, JsonValue>},
        _env,
        data: NativeGameData
    ) => {
        const project = levelOf(draft, args.level);
        dimensionOf(project, args.dimension);
        for (const field of Object.keys(args.values ?? {}))
            if (!nativeField('DimensionData', [field])) throw new CommandFailure('BAD_ARGS', 'DimensionData has no field ' + field, 'values.' + field);
        if (args.sky) applyDimensionEnvironmentPreset(project, args.dimension, data, 'sky', args.sky);
        if (args.sandstorm) applyDimensionEnvironmentPreset(project, args.dimension, data, 'sandstorm', args.sandstorm);
        if (args.values) setDimensionEnvironment(project, args.dimension, args.values);
    }
};

const objectiveParam = z
    .strictObject({
        layer: z.literal([0, 1, 2]).describe('Objective layer: 0 main, 1 secondary, 2 overload'),
        chain: z.string().describe('Chained objective id').optional()
    })
    .describe('An objective of the level');
const objectiveOf = (value: {layer: 0 | 1 | 2; chain?: string}): ObjectiveContext => ({layer: value.layer, ...(value.chain ? {chainId: value.chain} : {})});
const entryKinds = ['terminal', 'door', 'scan', 'zone-enter', 'trigger-zone', 'objective-start', 'objective-complete'] as const;
interface JourneyArgs {
    level?: string;
    dimension: string;
    entry: {
        kind: (typeof entryKinds)[number];
        zone?: string;
        command?: string;
        sceneScan?: string;
        triggerZone?: string;
        objective?: {layer: 0 | 1 | 2; chain?: string};
    };
    mode: JourneyReturnMode;
    objective?: {layer: 0 | 1 | 2; chain?: string};
    returnZone?: string;
    returnCommand?: string;
    seconds?: number;
    landingZone?: string;
    hints?: {enter?: AuthorText; back?: AuthorText};
    countdown?: boolean;
    countdownLabel?: AuthorText;
}
const dimensionAddJourney: MapCommand = {
    id: 'dimension.addJourney',
    workshop: 'map',
    summary:
        "Add a way into a dimension and back (the new-dimension wizard's journey), written as ordinary game events on its hosts. entry: terminal (a command typed on a terminal of zone), door (zone's door opens), scan (zone's door scan, or a scene scan with sceneScan), zone-enter (players enter zone), trigger-zone (a player walks into triggerZone, written as a behavior on it), objective-start / objective-complete. mode: objective (back when objective completes), condition (back by returnCommand on a terminal in returnZone, default the dimension's start zone), timed (a flash: back after seconds; not with zone-enter or trigger-zone), one-way. landingZone is where objective and condition returns land (omitted = where the game puts them). countdown shows a top countdown for a timed journey (terminal and door entries only). Returns the journey id; edit the events it wrote with event_set later.",
    params: z.strictObject({
        level: levelParam,
        dimension: dimensionParam,
        entry: z
            .strictObject({
                kind: z.enum(entryKinds).describe('How players get in'),
                zone: z.string().describe('Zone id of the terminal, door, scan or zone (terminal, door, scan, zone-enter)').optional(),
                command: z.string().describe('Terminal command the players type (terminal)').optional(),
                sceneScan: z.string().describe('Scene scan id (scan; read scans); omitted = the zone door scan').optional(),
                triggerZone: z.string().describe('Trigger zone id (trigger-zone; read level/triggerZones)').optional(),
                objective: objectiveParam.optional()
            })
            .describe('How players get in'),
        mode: z.enum(['objective', 'condition', 'timed', 'one-way']).describe('How players come back'),
        objective: objectiveParam.describe('objective mode: the objective whose completion sends them back').optional(),
        returnZone: z.string().describe('condition mode: zone in the dimension with the return terminal').optional(),
        returnCommand: z.string().describe('condition mode: the return terminal command').optional(),
        seconds: z.number().positive().describe('timed mode: seconds in the dimension').optional(),
        landingZone: z.string().describe('objective / condition mode: zone where they land coming back').optional(),
        hints: z
            .strictObject({enter: authorTextParam('Hint shown on entering').optional(), back: authorTextParam('Hint shown coming back').optional()})
            .describe('timed mode: the two hints')
            .optional(),
        countdown: z.boolean().describe('timed mode: show a countdown at the top').optional(),
        countdownLabel: authorTextParam('Countdown title').optional()
    }),
    example: {dimension: '<dimension id>', entry: {kind: 'terminal', zone: '<zone id>', command: 'WARP'}, mode: 'timed', seconds: 60},
    prepare: async (args: JourneyArgs, env, draft) => {
        const project = levelOf(draft, args.level);
        dimensionOf(project, args.dimension);
        const hosted =
            args.entry.kind === 'trigger-zone' && args.entry.triggerZone
                ? await env.hostedBehavior(
                      attempt('entry.triggerZone', () => triggerZoneHostRequest(project, args.entry.triggerZone!)),
                      t('mapShell.journey.triggerBehaviorName', {dimension: dimensionName(project, args.dimension)})
                  )
                : null;
        return {data: await env.gameData(), templates: env.mechanisms().templates, hosted};
    },
    run: (
        draft,
        args: JourneyArgs,
        _env,
        prepared: {data: NativeGameData; templates: Parameters<typeof attachJourneyCountdown>[1]; hosted: GraphDocument | null}
    ) => {
        const project = levelOf(draft, args.level);
        dimensionOf(project, args.dimension);
        for (const [key, zone] of [
            ['entry.zone', args.entry.zone],
            ['returnZone', args.returnZone],
            ['landingZone', args.landingZone]
        ] as const)
            if (zone !== undefined) zoneOf(project, zone, key);
        const {kind} = args.entry,
            need = (value: string | undefined, path: string) => {
                if (!value?.trim()) throw new CommandFailure('BAD_ARGS', path + ' is required for this entry', path);
                return value;
            };
        let entry: JourneyEntryHost;
        if (kind === 'objective-start' || kind === 'objective-complete') {
            if (!args.entry.objective) throw new CommandFailure('BAD_ARGS', 'entry.objective is required for this entry', 'entry.objective');
            entry = {kind: 'objective', objective: objectiveOf(args.entry.objective), phase: kind === 'objective-start' ? 'start' : 'complete'};
        } else if (kind === 'trigger-zone') {
            const triggerZoneId = need(args.entry.triggerZone, 'entry.triggerZone'),
                hosted = prepared.hosted!;
            entry = {kind, triggerZoneId, behavior: (nodeId, dimension) => triggerWarpBehavior(hosted, nodeId, dimension)};
        } else if (kind === 'terminal') entry = {kind, zoneId: need(args.entry.zone, 'entry.zone'), command: need(args.entry.command, 'entry.command')};
        else if (kind === 'scan')
            entry = {kind, zoneId: need(args.entry.zone, 'entry.zone'), ...(args.entry.sceneScan ? {sceneScanId: args.entry.sceneScan} : {})};
        else entry = {kind, zoneId: need(args.entry.zone, 'entry.zone')};
        if (args.countdown && (args.mode !== 'timed' || (kind !== 'terminal' && kind !== 'door')))
            throw new CommandFailure('BAD_ARGS', 'countdown goes with a timed journey entered by a terminal or a door', 'countdown');
        if (args.mode === 'timed' && args.seconds === undefined) throw new CommandFailure('BAD_ARGS', 'seconds is required for a timed journey', 'seconds');
        if (args.mode === 'objective' && !args.objective) throw new CommandFailure('BAD_ARGS', 'objective is required for an objective journey', 'objective');
        if (args.mode === 'condition') need(args.returnCommand, 'returnCommand');
        const hint = (text: AuthorText | undefined) => (text === undefined ? undefined : authorText(text, mapAuthoringLanguage()));
        const plan: JourneyPlan = {
            dimensionId: args.dimension,
            entry,
            mode: args.mode,
            ...(args.mode === 'objective' ? {objective: objectiveOf(args.objective!)} : {}),
            ...(args.mode === 'condition' ? {returnCommand: args.returnCommand, ...(args.returnZone ? {returnZoneId: args.returnZone} : {})} : {}),
            ...(args.mode === 'timed'
                ? {seconds: args.seconds, ...(args.hints ? {hints: {enter: hint(args.hints.enter), back: hint(args.hints.back)}} : {})}
                : {}),
            ...(args.landingZone && (args.mode === 'objective' || args.mode === 'condition') ? {landingZoneId: args.landingZone} : {})
        };
        const journey = onCopy(project, copy => {
            const id = addDimensionJourney(copy, prepared.data, plan);
            if (args.countdown) {
                setJourneyCountdownLabel(copy, id, hint(args.countdownLabel));
                attachJourneyCountdown(copy, prepared.templates, id, dimensionName(copy, args.dimension));
            }
            return id;
        });
        return {journey};
    }
};
const dimensionSetCountdown: MapCommand = {
    id: 'dimension.setCountdown',
    workshop: 'map',
    summary:
        "Show or hide the top countdown of a timed journey (the journey list's countdown switch). It starts at the journey's seconds; only journeys entered by a terminal command or a door can have one.",
    params: z.strictObject({
        level: levelParam,
        journey: z.string().describe('Journey id (dimension.addJourney returns it)'),
        on: z.boolean().describe('Show the countdown'),
        label: authorTextParam('Countdown title; omitted keeps the stored one').optional()
    }),
    example: {journey: '<journey id>', on: true},
    prepare: async (_args, env) => env.mechanisms().templates,
    run: (draft, args: {level?: string; journey: string; on: boolean; label?: AuthorText}, _env, templates: Parameters<typeof attachJourneyCountdown>[1]) => {
        const project = levelOf(draft, args.level);
        onCopy(project, copy => {
            removeJourneyCountdown(copy, args.journey);
            if (args.label !== undefined) setJourneyCountdownLabel(copy, args.journey, authorText(args.label, mapAuthoringLanguage()));
            if (!args.on) return;
            const journey = dimensionJourneys(copy).find(row => row.id === args.journey);
            if (!journey) throw notFound('Journey ' + args.journey, 'journey');
            attachJourneyCountdown(copy, templates, args.journey, typeof journey.dimensionId === 'string' ? dimensionName(copy, journey.dimensionId) : '');
        });
    }
};

// ---- 落点 ----
const landingAdd: MapCommand = {
    id: 'landing.add',
    workshop: 'map',
    summary: `Add a per-player landing point in a room: in a dimension, where that player arrives on a warp into it; in the main dimension, where that player stands at the start (it replaces a team landing). slot is the player slot from 0 (the game has four), one point per slot per dimension. Returns its id.`,
    params: z.strictObject({
        level: levelParam,
        room: z.string().describe('Room id'),
        slot: z.number().int().min(0).describe('Player slot'),
        position,
        yaw: z.number().describe('Facing in Unity degrees; default 0').optional(),
        name: z.string().describe('Name; omitted = Player N').optional()
    }),
    example: {room: '<room id>', slot: 0, position: [0, 0, 0]},
    run: (draft, args: {level?: string; room: string; slot: number; position: number[]; yaw?: number; name?: string}) => {
        const project = levelOf(draft, args.level),
            room = roomOf(project, args.room);
        const id = addDimensionLanding(project, args.room, args.slot);
        moveDimensionLanding(project, id, args.room, args.position);
        const landing = room.dimensionLandings!.find(row => row.id === id)!;
        landing.yaw = args.yaw ?? 0;
        if (args.name?.trim()) landing.name = args.name.trim();
        draft.focus?.(args.level, {type: 'dimension-landing', id, roomId: room.id});
        return {id};
    }
};
const landingSet: MapCommand = {
    id: 'landing.set',
    workshop: 'map',
    summary: 'Move a landing point to another room of the same dimension or position, turn it, rename it or give it to another player slot.',
    params: z.strictObject({
        level: levelParam,
        id: z.string().describe('Landing point id'),
        room: z.string().describe('Room id').optional(),
        position: position.optional(),
        yaw: z.number().describe('Facing in Unity degrees').optional(),
        slot: z.number().int().min(0).describe('Player slot').optional(),
        name: z.string().describe('Name; empty = Player N').optional()
    }),
    example: {id: '<landing id>', position: [1, 0, 2]},
    run: (draft, args: {level?: string; id: string; room?: string; position?: number[]; yaw?: number; slot?: number; name?: string}) => {
        const project = levelOf(draft, args.level),
            owner = project.rooms.find(row => row.dimensionLandings?.some(point => point.id === args.id));
        if (!owner) throw notFound('Landing point ' + args.id, 'id');
        const landing = owner.dimensionLandings!.find(point => point.id === args.id)!;
        if (args.slot !== undefined) {
            if (!landingRoomAccepts(project, args.room ?? owner.id, args.slot, args.id))
                throw new CommandFailure('FAILED', t('mapInspector.landings.unavailable'), 'slot');
            landing.slot = args.slot;
        }
        if (args.room !== undefined || args.position !== undefined) {
            if (args.room !== undefined) roomOf(project, args.room);
            moveDimensionLanding(project, args.id, args.room ?? owner.id, args.position ?? landing.position);
        }
        if (args.yaw !== undefined) landing.yaw = args.yaw;
        if (args.name !== undefined) {
            if (args.name.trim()) landing.name = args.name.trim();
            else delete landing.name;
        }
        draft.focus?.(args.level, {type: 'dimension-landing', id: args.id, roomId: args.room ?? owner.id});
    }
};
const landingRemove: MapCommand = {
    id: 'landing.remove',
    workshop: 'map',
    summary: 'Delete a landing point.',
    params: z.strictObject({level: levelParam, id: z.string().describe('Landing point id')}),
    example: {id: '<landing id>'},
    run: (draft, args: {level?: string; id: string}) => {
        if (!removeDimensionLanding(levelOf(draft, args.level), args.id)) throw notFound('Landing point ' + args.id, 'id');
    }
};
const entryLandingSet: MapCommand = {
    id: 'entryLanding.set',
    workshop: 'map',
    summary:
        "Set how the team lands at the start (the start room's Landing position): elevator (the vanilla landing), team (everyone at one point of a room of the main dimension; position and yaw as given, it may float or sit in the shaft) or players (each player at their own landing point: then add them with landing.add in main-dimension rooms). Switching drops the data of the other modes.",
    params: z.strictObject({
        level: levelParam,
        mode: z.enum(['elevator', 'team', 'players']).describe('elevator, team or players'),
        room: z.string().describe('team: room id; omitted = the current landing room or the start room').optional(),
        position: position.describe('team: [x,y,z] in metres in that room (read floor/<room id>)').optional(),
        yaw: z.number().describe('team: facing in Unity degrees; omitted keeps the current one').optional()
    }),
    example: {mode: 'team', room: '<room id>', position: [0, 0, 2]},
    run: (draft, args: {level?: string; mode: 'elevator' | 'team' | 'players'; room?: string; position?: number[]; yaw?: number}) => {
        const project = levelOf(draft, args.level);
        if (args.mode !== 'team') {
            if (args.room !== undefined || args.position !== undefined || args.yaw !== undefined)
                throw new CommandFailure('BAD_ARGS', 'room, position and yaw go with mode team', 'mode');
            clearEntryLanding(project);
            if (args.mode === 'elevator') clearPlayerLandings(project);
            if (project.entryRoomId) draft.focus?.(args.level, {type: 'room', id: project.entryRoomId});
            return;
        }
        const room = args.room ?? project.entryLanding?.roomId ?? project.entryRoomId;
        if (!room) throw new CommandFailure('FAILED', 'The level has no start room', 'room');
        if (!landingZoneAllowed(project, roomOf(project, room).zoneId))
            throw new CommandFailure('FAILED', 'The team lands in a room of the main dimension', 'room');
        const at = args.position ?? (project.entryLanding?.roomId === room ? project.entryLanding.position : undefined);
        if (!at) throw new CommandFailure('BAD_ARGS', 'position is required for a new landing room', 'position');
        setEntryLanding(project, at, args.yaw ?? project.entryLanding?.yaw ?? 0, room);
        draft.focus?.(args.level, {type: 'entry-landing', id: entryLandingId, roomId: room});
    }
};

export const dimensionCommands: readonly MapCommand[] = [
    dimensionAdd,
    dimensionRename,
    dimensionRemove,
    dimensionOwn,
    dimensionSetWeather,
    dimensionAddJourney,
    dimensionSetCountdown,
    landingAdd,
    landingSet,
    landingRemove,
    entryLandingSet
];
