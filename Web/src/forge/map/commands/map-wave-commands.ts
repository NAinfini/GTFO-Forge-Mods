import {z} from 'zod';
import {t} from '../../../shared/i18n/i18n.ts';
import {CommandFailure} from '../../lib/page-commands.ts';
import {deepCopyForgeJson, errorMessage} from '../../json.ts';
import {createNativeEditingView} from '../map-native-authoring.ts';
import {removeMissingWaveHosts, submitWaveEdit} from '../map-wave-hosts.ts';
import {
    createWave,
    defaultWavePopulationId,
    defaultWavePresetId,
    deleteWave,
    editWave,
    nextWaveName,
    requireWave,
    vanillaWavePresets,
    waveReferences,
    wavePresetFields,
    type MapWavePatch
} from '../map-waves.ts';
import {impactLine} from '../map-object-delete.ts';
import {waveRosterCountMax, waveRosterCountValid} from '../map-wave-data.ts';
import {waveRowPatch, waveSubRows, type WaveRowField} from '../map-wave-rows.ts';
import {nativeSingleMax} from '../../native-single.ts';
import type {NativeEditingDocument, NativeGameData} from '../map-native-types.ts';
import type {MapProject, MapWave, MapWaveRosterRow, MapWaveSpawn} from '../map-types.ts';
import {confirmParam, focusObject, levelOf, levelParam, notFound, requireConfirmation, type MapCommand} from './map-command-context.ts';

/** 波次清单：新建、改、删，和「波次清单」面板调同一份 `map-waves.ts`，波次与它的原版数据在同一笔撤销里提交。 */
const gameData = async (_args: unknown, env: {gameData(): Promise<NativeGameData>}) => env.gameData();
function waveEdit<T>(project: MapProject, data: NativeGameData, path: string, edit: (game: NativeEditingDocument) => T): T {
    const before = createNativeEditingView(project, data),
        draft = deepCopyForgeJson(before);
    try {
        const result = edit(draft);
        Object.assign(project, submitWaveEdit(project, before, draft, data, project));
        return result;
    } catch (error) {
        throw error instanceof CommandFailure ? error : new CommandFailure('FAILED', errorMessage(error), path);
    }
}
const rosterParam = z
    .array(
        z
            .strictObject({
                enemy: z
                    .number()
                    .int()
                    .min(1)
                    .describe(
                        'Enemy data block id (EnemyID): site_catalog kind enemies lists them with names and numbers; a roster in level/waves shows the ones in use'
                    ),
                count: z.number().int().min(1).max(waveRosterCountMax).describe('How many')
            })
            .describe('One enemy kind of the list')
    )
    .min(1)
    .describe('Exact list: which enemies and how many of each');
const nameParam = z.string().describe('Name shown in the wave list');
const presetParam = z
    .number()
    .int()
    .min(1)
    .describe(
        'Vanilla wave rhythm (SurvivalWaveSettings id) the wave copies its timing from: site_catalog kind waveRhythms lists them with group size, pauses and whether they stop'
    );
const populationParam = z
    .number()
    .int()
    .min(1)
    .describe('Vanilla enemy tiers (SurvivalWavePopulation id) of a budget wave: site_catalog kind wavePopulations lists which enemy each tier spawns');
type RosterArg = {enemy: number; count: number}[];
const roster = (rows: RosterArg): MapWaveRosterRow[] => rows.map(row => ({enemy: row.enemy, count: row.count}));

const waveAdd: MapCommand = {
    id: 'wave.add',
    workshop: 'map',
    summary:
        "Add a wave to the level's wave list, as Wave list > New wave does: exact (a list of enemies and counts) or random (by budget from vanilla enemy tiers and a vanilla rhythm). Returns the wave id; level/waves lists the waves; event_add, objective_setWaves, reactorWave_set and mechanism wave values use them. wave_row then sets how many come at once, how often, and whether it goes on until stopped.",
    params: z.strictObject({
        level: levelParam,
        name: nameParam.describe('Name shown in the wave list; omitted = the next free default name').optional(),
        mode: z.enum(['exact', 'random']).describe('exact (default): your own list of enemies; random: vanilla enemy tiers and rhythm').optional(),
        roster: rosterParam.optional(),
        preset: presetParam.describe('Vanilla wave rhythm id for a random wave; omitted = the first vanilla alarm rhythm').optional(),
        population: populationParam.describe('Vanilla enemy tiers id for a random wave; omitted = Baseline').optional()
    }),
    example: {name: 'Door alarm', roster: [{enemy: 13, count: 6}]},
    prepare: gameData,
    run: (
        draft,
        {mode = 'exact', ...args}: {level?: string; name?: string; mode?: MapWave['mode']; roster?: RosterArg; preset?: number; population?: number},
        _env,
        data: NativeGameData
    ) => {
        const project = levelOf(draft, args.level),
            name = args.name ?? nextWaveName(project, t('mapWaves.list.defaultName'));
        if (mode === 'exact') {
            if (!args.roster) throw new CommandFailure('BAD_ARGS', 'An exact wave needs roster: the enemies and how many of each', 'roster');
            if (args.preset !== undefined || args.population !== undefined)
                throw new CommandFailure('BAD_ARGS', 'preset and population go with a random wave', args.preset !== undefined ? 'preset' : 'population');
        } else if (args.roster) throw new CommandFailure('BAD_ARGS', 'roster goes with an exact wave', 'roster');
        const id = waveEdit(project, data, 'roster', game =>
            createWave(
                project,
                game,
                data,
                mode === 'exact'
                    ? {name, mode: 'exact', roster: roster(args.roster!)}
                    : {
                          name,
                          mode: 'random',
                          preset: args.preset ?? vanillaWavePresets(data).find(row => row.group === 'alarm')?.id ?? defaultWavePresetId,
                          population: args.population ?? defaultWavePopulationId
                      }
            )
        );
        focusObject(draft, args.level, {category: 'wave', target: id});
        return {id};
    }
};

const spawnParam = z
    .strictObject({
        kind: z.enum(['default', 'zone', 'area', 'point', 'named']).describe('default (where the game spawns waves), zone, area, point or named'),
        zone: z.string().describe('Zone id, for zone').optional(),
        room: z.string().describe('Room id, for area and point').optional(),
        area: z.string().describe('Area id of that room, for area').optional(),
        position: z.array(z.number().describe('Metres')).min(3).max(3).describe('[x,y,z] in metres inside the room, for point').optional(),
        name: z.string().describe('Name of event points placed in rooms, for named').optional()
    })
    .describe('Where the wave spawns');
type SpawnArg = {kind: MapWaveSpawn['kind']; zone?: string; room?: string; area?: string; position?: number[]; name?: string};
function spawnOf(project: MapProject, arg: SpawnArg): MapWaveSpawn {
    const need = <T>(value: T | undefined, field: string): T => {
        if (value === undefined) throw new CommandFailure('BAD_ARGS', 'spawn ' + arg.kind + ' needs ' + field, 'spawn.' + field);
        return value;
    };
    const room = () => {
        const id = need(arg.room, 'room');
        if (!project.rooms.some(row => row.id === id)) throw notFound('Room ' + id, 'spawn.room');
        return id;
    };
    if (arg.kind === 'zone') {
        const zoneId = need(arg.zone, 'zone');
        if (!project.zones.some(row => row.id === zoneId)) throw notFound('Zone ' + zoneId, 'spawn.zone');
        return {kind: 'zone', zoneId};
    }
    if (arg.kind === 'area') return {kind: 'area', roomId: room(), areaId: need(arg.area, 'area')};
    if (arg.kind === 'point') {
        const [x, y, z] = need(arg.position, 'position');
        return {kind: 'point', roomId: room(), position: [x!, y!, z!]};
    }
    if (arg.kind === 'named') return {kind: 'named', name: need(arg.name, 'name')};
    return {kind: 'default'};
}
const waveSet: MapCommand = {
    id: 'wave.set',
    workshop: 'map',
    summary:
        'Change a wave of the wave list: rename it, switch exact/random, replace its enemy list, change the tiers or take the timing of a vanilla rhythm, or choose where it spawns. Only the given fields change; every place that uses the wave follows.',
    params: z.strictObject({
        level: levelParam,
        wave: z.string().describe('Wave id (level/waves)'),
        name: nameParam.optional(),
        mode: z.enum(['exact', 'random']).describe('Switch how it spawns').optional(),
        roster: rosterParam.optional(),
        population: populationParam.optional(),
        preset: presetParam.describe('Take the timing of this vanilla rhythm (random waves)').optional(),
        spawn: spawnParam.optional(),
        removeMissing: z
            .literal(true)
            .describe('Take out the uses whose door, objective or device no longer exists (the check lists them); returns how many as removed')
            .optional()
    }),
    example: {wave: '<wave id>', name: 'Second alarm'},
    prepare: gameData,
    run: (
        draft,
        args: {
            level?: string;
            wave: string;
            name?: string;
            mode?: MapWave['mode'];
            roster?: RosterArg;
            population?: number;
            preset?: number;
            spawn?: SpawnArg;
            removeMissing?: true;
        },
        _env,
        data: NativeGameData
    ) => {
        const project = levelOf(draft, args.level);
        if (!project.waves?.some(row => row.id === args.wave)) throw notFound('Wave ' + args.wave + ' (read level/waves)', 'wave');
        const removed = waveEdit(project, data, 'wave', game => {
            const gone = args.removeMissing ? removeMissingWaveHosts(project, game, data, args.wave) : undefined;
            const patch: MapWavePatch = {
                ...(args.name !== undefined ? {name: args.name} : {}),
                ...(args.mode !== undefined ? {mode: args.mode} : {}),
                ...(args.roster ? {roster: roster(args.roster)} : {}),
                ...(args.population !== undefined ? {population: args.population} : {}),
                ...(args.spawn ? {spawn: spawnOf(project, args.spawn)} : {}),
                ...(args.preset !== undefined
                    ? {
                          settingsFields: Object.fromEntries(
                              Object.entries(wavePresetFields(game, data, args.preset)).filter(([key]) => key !== 'internalEnabled')
                          )
                      }
                    : {})
            };
            if (Object.keys(patch).length) editWave(project, game, data, args.wave, patch);
            else if (gone === undefined) throw new CommandFailure('BAD_ARGS', 'Give at least one field to change', 'wave');
            return gone;
        });
        focusObject(draft, args.level, {category: 'wave', target: args.wave});
        return {id: args.wave, ...(removed !== undefined ? {removed} : {})};
    }
};

/** 底部「波次」表一行的五个字段：和表格调同一份 `waveSubRows` / `waveRowPatch`，按给的顺序逐项写。 */
const rowFields = ['count', 'endless', 'group', 'interval', 'wait'] as const satisfies readonly WaveRowField[];
const waveRow: MapCommand = {
    id: 'wave.row',
    workshop: 'map',
    summary:
        'Change the spawning of one row of a wave, as the Waves table at the bottom does: an exact wave has one row per enemy kind (row = its position in the roster, from 0), a random wave has one row (omit row). Only the given fields change.',
    params: z.strictObject({
        level: levelParam,
        wave: z.string().describe('Wave id (level/waves)'),
        row: z.number().int().min(0).describe('Position of the enemy in an exact wave roster, from 0; omit for a random wave').optional(),
        endless: z.boolean().describe('true = keeps spawning until stopped; false = stops after count').optional(),
        count: z
            .number()
            .int()
            .min(1)
            .describe('How many enemies (exact row, at most ' + waveRosterCountMax + ') or total points (random wave) before it stops')
            .optional(),
        group: z.number().int().min(1).describe('Enemies per group (exact row) or points per wave (random wave)').optional(),
        interval: z.number().min(0).max(nativeSingleMax).describe('Seconds between groups').optional(),
        wait: z.number().min(0).max(nativeSingleMax).describe('Seconds before the first group').optional()
    }),
    example: {wave: '<wave id>', row: 0, endless: true, interval: 8},
    prepare: gameData,
    run: (
        draft,
        args: {level?: string; wave: string; row?: number} & Partial<Record<(typeof rowFields)[number], number | boolean>>,
        _env,
        data: NativeGameData
    ) => {
        const project = levelOf(draft, args.level);
        const wave = project.waves?.find(row => row.id === args.wave);
        if (!wave) throw notFound('Wave ' + args.wave + ' (read level/waves)', 'wave');
        const given = rowFields.filter(field => args[field] !== undefined);
        if (!given.length) throw new CommandFailure('BAD_ARGS', 'Give at least one field to change', 'wave');
        if ((wave.mode === 'exact') !== (args.row !== undefined))
            throw new CommandFailure('BAD_ARGS', wave.mode === 'exact' ? 'An exact wave needs row' : 'A random wave has one row; omit row', 'row');
        if (wave.mode === 'exact' && args.row! >= (wave.roster?.length ?? 0)) throw notFound('Row ' + args.row + ' of wave ' + args.wave, 'row');
        for (const field of ['count', 'group'] as const)
            if (wave.mode === 'exact' && args[field] !== undefined && !waveRosterCountValid(args[field] as number))
                throw new CommandFailure('BAD_ARGS', field + ' is at most ' + waveRosterCountMax, field);
        waveEdit(project, data, 'wave', game => {
            for (const field of given) {
                const current = requireWave(project, args.wave),
                    row = waveSubRows(game, data, current)[args.row ?? 0]!;
                editWave(project, game, data, args.wave, waveRowPatch(row, field, args[field]!));
            }
        });
        focusObject(draft, args.level, {category: 'wave', target: args.wave});
        return {id: args.wave};
    }
};

const waveRemove: MapCommand = {
    id: 'wave.remove',
    workshop: 'map',
    summary: 'Delete a wave from the wave list. A wave still in use is also taken out of every place that uses it; that needs confirm with the impact list.',
    params: z.strictObject({level: levelParam, wave: z.string().describe('Wave id (level/waves)'), confirm: confirmParam}),
    example: {wave: '<wave id>'},
    prepare: gameData,
    run: (draft, args: {level?: string; wave: string; confirm?: string[]}, _env, data: NativeGameData) => {
        const project = levelOf(draft, args.level);
        if (!project.waves?.some(row => row.id === args.wave)) throw notFound('Wave ' + args.wave + ' (read level/waves)', 'wave');
        const users = waveReferences(project, createNativeEditingView(project, data), args.wave, data).length;
        requireConfirmation(users ? [impactLine('mapWaves.list.deleteUsers', {name: requireWave(project, args.wave).name, n: users})] : [], args.confirm);
        waveEdit(project, data, 'wave', game => deleteWave(project, game, data, args.wave, {removeFromUsers: true}));
    }
};

export const waveCommands: readonly MapCommand[] = [waveAdd, waveSet, waveRow, waveRemove];
