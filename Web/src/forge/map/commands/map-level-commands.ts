import {z} from 'zod';
import {CommandFailure} from '../../lib/page-commands.ts';
import type {MapProject} from '../map-types.ts';
import type {NativeEditingDocument, NativeGameData} from '../map-native-types.ts';
import {editNativeBlock} from '../map-native-document.ts';
import {nativeNumber} from '../map-native-values.ts';
import {type ObjectiveContext} from '../map-native-objective-context.ts';
import {
    editActivateHsuObjective,
    editGatherObjective,
    editGeneratorObjective,
    editHsuObjective,
    editPowerCellObjective,
    editRetrieveObjective,
    editSurvivalObjective,
    editTerminalGatherObjective,
    editTerminalObjective,
    editTimedTerminalObjective,
    editUplinkObjective
} from '../map-native-objective.ts';
import type {NativeGameDocument} from '../map-native-types.ts';
import {setStartupLight, startupLightStates, type StartupLightState} from '../map-startup-light.ts';
import {setStartFogPreset} from '../map-native-fog.ts';
import {deleteStartingWaveSchedule, mainObjective, startingWaveSchedules, switchStartingWaves} from '../map-starting-waves.ts';
import {assignWaves, setScoutTypeWave, setZoneScoutWave, startingWaveAuthorPrefix, writeHostWaves} from '../map-waves.ts';
import {scoutEnemyTypeCatalog} from '../map-scout-waves.ts';
import {localized} from '../../../shared/i18n/i18n.ts';
import {objectiveWaveList, resolveWavePickerIds, wavePickerRows} from '../map-wave-picker.ts';
import {createNativeEditingView} from '../map-native-authoring.ts';
import {mapAuthoringLanguage} from '../map-authoring-language.ts';
import {authorText, authorTextBlank, authorTextParam, type AuthorText} from '../../text-resource.ts';
import type {JsonValue} from '../../contracts.ts';
import {objectiveAt, objectivePlaceParams, setWaveList, waveListParams, type ObjectivePlaceArgs} from './map-objective-round-commands.ts';
import type {MapWaveHost} from '../map-wave-data.ts';
import {botLoadoutSlots, nativeBotSlotIndices, removeMapBotSlot, setMapBotSlot, type MapBotSlot} from '../map-bot-slots.ts';
import {carryOnBackDefaults, removeMapCarryOnBack, setMapCarryOnBack} from '../map-carry-on-back.ts';
import {addLevelVariable, editLevelVariable, removeLevelVariable, variableValueTypes, type VariableInitial, type VariableValueType} from '../map-variables.ts';
import {appendChainedObjective, editChainedObjective, moveChainedObjective, chainEntries, removeChainedObjective} from '../map-native-objective.ts';
import type {ChainedObjectiveType} from '../map-objective-zones.ts';
import {graphEnumSets} from '../../generated/wire.ts';
import {nativeSingleMax} from '../../native-single.ts';
import {
    attempt,
    focusObjective,
    gameData,
    levelOf,
    levelParam,
    nativeEdit,
    nativeProject,
    notFound,
    waveOrNone,
    zoneOf,
    type MapCommand
} from './map-command-context.ts';

/** 关卡层面的设置：开局灯光与雾、侦察兵增援、开局增援、目标阶段的波次、机器人槽位、背到背上的大件、关卡全局值。
 *  每条调关卡设置与增援面板同一个函数（`map-startup-light.ts`、`map-native-fog.ts`、`map-starting-waves.ts`、`map-wave-picker.ts`、
 *  `map-bot-slots.ts`、`map-carry-on-back.ts`）。 */

function main(game: NativeEditingDocument, data: NativeGameData) {
    const found = mainObjective(game, data);
    if (!found) throw new CommandFailure('NOT_FOUND', 'The level has no main objective yet (objective_setType)', 'level');
    return found;
}
const waveIdsParam = z.array(z.string().describe('Wave id')).describe('Wave ids from level/waves, in order');

const levelSetStartup: MapCommand = {
    id: 'level.setStartup',
    workshop: 'map',
    summary:
        "Set how the level starts, as the level settings do: light default / on / off (an immediate lights-on or lights-off event when the team lands), fog a FogSettings preset id the level starts in (0 = the level's own fog).",
    params: z.strictObject({
        level: levelParam,
        light: z.enum(startupLightStates as [StartupLightState, ...StartupLightState[]]).optional(),
        fog: z.number().int().min(0).describe('FogSettings id; 0 = none').optional()
    }),
    example: {light: 'off'},
    prepare: gameData,
    run: (draft, args: {level?: string; light?: StartupLightState; fog?: number}, _env, data: NativeGameData) => {
        const project = levelOf(draft, args.level);
        if (args.light === undefined && args.fog === undefined) throw new CommandFailure('BAD_ARGS', 'Give light, fog or both', 'light');
        if (args.fog !== undefined) attempt('fog', () => setStartFogPreset(project.environment, data, args.fog!));
        if (args.light !== undefined)
            nativeEdit(project, data, 'light', game => {
                const {objectiveId} = main(game, data);
                editNativeBlock(game, data, 'WardenObjective', objectiveId, objective => setStartupLight(objective, args.light!));
            });
        return {fog: project.environment.fog.preset ?? 0, light: args.light ?? null};
    }
};

const scoutHost: MapWaveHost = {kind: 'scout', type: 'Rundown', id: 0};
const levelSetScoutWaves: MapCommand = {
    id: 'level.setScoutWaves',
    workshop: 'map',
    summary:
        'Choose the waves a scout calls when it sees the team, as the reinforcements panel does. waves: every scout of the level (an empty list goes back to the vanilla scout waves). types: one wave for a kind of scout, zones: one wave for the scouts of a zone. The nearest rule wins: a single placed scout (enemy_set scoutWave), then its zone, then its type, then the level.',
    params: z.strictObject({
        level: levelParam,
        waves: waveIdsParam.optional(),
        types: z
            .array(
                z.strictObject({
                    type: z.string().describe('Scout type key; a wrong one is refused with the list'),
                    wave: z.string().nullable().describe('Wave id (map_read "level/waves"); null = no own wave')
                })
            )
            .optional(),
        zones: z.array(z.strictObject({zone: z.string().describe('Zone id'), wave: z.string().nullable().describe('Wave id; null = no own wave')})).optional()
    }),
    example: {waves: ['<wave id>']},
    prepare: gameData,
    run: (
        draft,
        args: {level?: string; waves?: string[]; types?: {type: string; wave: string | null}[]; zones?: {zone: string; wave: string | null}[]},
        _env,
        data: NativeGameData
    ) => {
        const project = levelOf(draft, args.level),
            {waves} = args;
        if (!waves && !args.types && !args.zones) throw new CommandFailure('BAD_ARGS', 'Give waves, types or zones', 'args.waves');
        const kinds = scoutEnemyTypeCatalog(project);
        args.types?.forEach((row, index) => {
            if (!kinds.some(kind => kind.key === row.type))
                throw new CommandFailure(
                    'BAD_ARGS',
                    'type must be one of: ' + kinds.map(kind => kind.key + ' (' + localized(kind.name) + ')').join(', '),
                    `args.types[${index}].type`
                );
            waveOrNone(project, row.wave, `args.types[${index}].wave`);
            setScoutTypeWave(project, row.type, row.wave);
        });
        args.zones?.forEach((row, index) => {
            zoneOf(project, row.zone, `args.zones[${index}].zone`);
            waveOrNone(project, row.wave, `args.zones[${index}].wave`);
            setZoneScoutWave(project, row.zone, row.wave);
        });
        if (waves)
            nativeEdit(project, data, 'waves', game =>
                writeHostWaves(project, game, data, scoutHost, resolveWavePickerIds(project, game, data, wavePickerRows(project, game, data, scoutHost), waves))
            );
        return {
            ...(waves ? {waves} : {}),
            types: project.scoutTypeWaves ?? {},
            zones: Object.fromEntries(project.zones.flatMap(zone => (zone.scoutWave ? [[zone.id, zone.scoutWave]] : [])))
        };
    }
};

const levelSetStartingWaves: MapCommand = {
    id: 'level.setStartingWaves',
    workshop: 'map',
    summary:
        'Set one schedule of starting reinforcements (waves that come after the team lands), as the reinforcements panel does. Without schedule a new schedule is added; with schedule (an id this command returns) its waves, delay (seconds after landing) and alarm change, and an empty wave list deletes it. Returns every schedule.',
    params: z.strictObject({
        level: levelParam,
        schedule: z.string().describe('Schedule id; omitted = add a new one').optional(),
        waves: waveIdsParam,
        delay: z.number().min(0).max(nativeSingleMax).describe('Seconds after landing').optional(),
        alarm: z.boolean().describe('Whether the alarm sounds').optional()
    }),
    example: {waves: ['<wave id>'], delay: 30},
    prepare: gameData,
    run: (draft, args: {level?: string; schedule?: string; waves: string[]; delay?: number; alarm?: boolean}, _env, data: NativeGameData) => {
        const project = levelOf(draft, args.level);
        return nativeEdit(project, data, 'schedule', game => {
            const {objective, objectiveId} = main(game, data);
            if (args.schedule === undefined) {
                if (!args.waves.length) throw new CommandFailure('BAD_ARGS', 'A new schedule needs at least one wave', 'waves');
                const effectId = crypto.randomUUID();
                project.waveHosts = assignWaves(
                    project,
                    game,
                    data,
                    {kind: 'starting', type: 'WardenObjective', id: objectiveId, effectId, delay: 0, alarm: false},
                    [args.waves[0]]
                ).waveHosts;
                const created = startingWaveSchedules(project, game, data, objective).find(row => row.id === startingWaveAuthorPrefix + effectId);
                if (created && (args.waves.length > 1 || args.delay !== undefined || args.alarm !== undefined))
                    editNativeBlock(game, data, 'WardenObjective', objectiveId, next => {
                        project.waveHosts = switchStartingWaves(project, game, data, next, created, args.waves, {
                            delay: args.delay,
                            alarm: args.alarm
                        }).waveHosts;
                    });
            } else {
                const selected = startingWaveSchedules(project, game, data, objective).find(row => row.id === args.schedule);
                if (!selected) throw notFound('Schedule ' + args.schedule, 'schedule');
                editNativeBlock(game, data, 'WardenObjective', objectiveId, next => {
                    if (!args.waves.length) deleteStartingWaveSchedule(project, game, data, next, selected);
                    else
                        project.waveHosts = switchStartingWaves(project, game, data, next, selected, args.waves, {
                            delay: args.delay,
                            alarm: args.alarm
                        }).waveHosts;
                });
            }
            const after = mainObjective(game, data);
            return {
                schedules: after
                    ? startingWaveSchedules(project, game, data, after.objective).map(row => ({
                          id: row.id,
                          waves: row.waveIds ?? [],
                          delay: row.delay,
                          alarm: row.alarm
                      }))
                    : []
            };
        });
    }
};

interface ObjectiveWavesArgs extends ObjectivePlaceArgs {
    phase: 'activate' | 'exit';
    waves?: string[];
    delay?: number;
    distance?: number;
    alarm?: boolean;
    message?: AuthorText;
}
const objectiveSetWaves: MapCommand = {
    id: 'objective.setWaves',
    workshop: 'map',
    summary:
        'Set the enemies of an objective phase, as the objective panel does: activate (when the objective starts) or exit (when it is done and the team heads out; the setting WardenObjective.WaveOnGotoWinTrigger decides whether they come at once or with the exit scan). Only the given fields change. The waves of a reactor startup are reactorWave_set.',
    params: z.strictObject({
        ...objectivePlaceParams,
        phase: z.enum(['activate', 'exit']),
        ...waveListParams,
        delay: z.number().min(0).max(nativeSingleMax).describe('Seconds before the waves come').optional(),
        alarm: z.boolean().describe('Whether the alarm sounds while they come').optional(),
        message: authorTextParam('A line shown on screen when they come; "" removes it').optional()
    }),
    example: {layer: 0, phase: 'activate', waves: ['<wave id>']},
    prepare: gameData,
    run: (draft, args: ObjectiveWavesArgs, _env, data: NativeGameData) => {
        const project = levelOf(draft, args.level),
            objectiveId = objectiveAt(createNativeEditingView(project, data), data, args).persistentID,
            place = args.phase === 'activate' ? 'WavesOnActivate' : 'WavesOnGotoWin';
        setWaveList(project, data, objectiveId, place, args.waves, args.delay, {
            AreaDistance: args.distance,
            TriggerAlarm: args.alarm,
            IntelMessage:
                args.message === undefined
                    ? undefined
                    : authorTextBlank(args.message)
                      ? 0
                      : (authorText(args.message, mapAuthoringLanguage()) as unknown as JsonValue)
        });
        focusObjective(draft, args.level, args.layer, args.chain);
        const {waves, first, host} = objectiveWaveList(project, createNativeEditingView(project, data), data, objectiveId, place);
        return {
            waves: waves.map(wave => wave.id),
            ...(first ? {delay: host.delay ?? first.SpawnDelay ?? 0, distance: first.AreaDistance ?? null, alarm: first.TriggerAlarm === true} : {})
        };
    }
};

type ObjectiveForm = (game: NativeGameDocument, data: NativeGameData, context: ObjectiveContext, patch: never) => void;
const count = z.number().int().min(0).max(2147483647);
const seconds = z.number().min(0).max(nativeSingleMax);
const text = z.union([z.number().int().min(0).describe('Text id'), z.string().describe('Plain text')]);
const zoneCounts = z.array(z.strictObject({zoneIndex: count.describe('Zone local index'), count}));
const itemRef = z.number().int().min(1).describe('Item id');
/** 每种目标表单的字段：与目标检查器同一组函数收的补丁（发电机的雾步骤也在这里，和检查器同一个 editGeneratorObjective）；事件走 event_*。 */
const objectiveForms = {
    terminal: {
        edit: editTerminalObjective,
        params: z.strictObject({
            createTerminal: z.boolean(),
            zoneIndex: count,
            command: z.string(),
            description: text,
            outputs: z.array(text),
            commandRule: z.number().int(),
            scanId: z.number().int().min(0)
        })
    },
    generator: {
        edit: editGeneratorObjective,
        params: z.strictObject({
            generatorCount: count.optional(),
            cellCount: count.optional(),
            midScanId: z.number().int().min(0).optional(),
            fogSteps: z
                .array(
                    z.strictObject({m_fogDataId: count.describe('FogSettings id, 0 = none'), m_transitionToTime: seconds.describe('Seconds to blend into it')})
                )
                .describe('The fog steps as the generators come on, in order; replaces the whole list')
                .optional(),
            clusterPlacements: zoneCounts.optional(),
            cellZoneGroups: z.array(z.array(count)).optional()
        })
    },
    gather: {
        edit: editGatherObjective,
        params: z.strictObject({
            requiredCount: count.optional(),
            itemId: itemRef.optional(),
            spawnCount: count.optional(),
            maxPerZone: count.optional(),
            overrideNoRequiredItemsForExit: z.boolean().optional()
        })
    },
    retrieve: {
        edit: editRetrieveObjective,
        params: z.strictObject({items: z.array(itemRef).optional(), overrideNoRequiredItemsForExit: z.boolean().optional()})
    },
    survival: {
        edit: editSurvivalObjective,
        params: z.strictObject({
            timeToActivate: seconds.optional(),
            timeToSurvive: seconds.optional(),
            timerTitle: text.optional(),
            timerToActivateTitle: text.optional()
        })
    },
    uplink: {
        edit: editUplinkObjective,
        params: z.strictObject({verificationRounds: count.optional(), terminalCount: count.optional(), waveSpawnType: z.number().int().optional()})
    },
    timedTerminal: {
        edit: editTimedTerminalObjective,
        params: z.strictObject({
            rounds: count.optional(),
            terminalCount: count.optional(),
            timePerRound: seconds.optional(),
            timeForConfirmation: seconds.optional(),
            useSourceFilter: z.boolean().optional(),
            sourceFilter: z.string().optional()
        })
    },
    hsu: {edit: editHsuObjective, params: z.strictObject({hsuPlacements: zoneCounts.optional()})},
    activateHsu: {
        edit: editActivateHsuObjective,
        params: z.strictObject({
            ActivateHSU_ItemFromStart: z.number().int().min(0).optional(),
            ActivateHSU_ItemAfterActivation: z.number().int().min(0).optional(),
            ActivateHSU_BringItemInElevator: z.boolean().optional(),
            ActivateHSU_MarkItemInElevatorAsWardenObjective: z.boolean().optional(),
            ActivateHSU_StopEnemyWavesOnActivation: z.boolean().optional(),
            ActivateHSU_ObjectiveCompleteAfterInsertion: z.boolean().optional(),
            ActivateHSU_RequireItemAfterActivationInExitScan: z.boolean().optional()
        })
    },
    powerCells: {edit: editPowerCellObjective, params: z.strictObject({cellCount: count.optional()})},
    terminalGather: {
        edit: editTerminalGatherObjective,
        params: z.strictObject({
            spawnCount: count.optional(),
            requiredCount: count.optional(),
            command: z.string().optional(),
            commandHelp: text.optional(),
            downloadingText: text.optional(),
            downloadCompleteText: text.optional(),
            downloadTime: z.number().min(-1).max(nativeSingleMax).describe('Seconds; -1 = the game default').optional()
        })
    }
} as const;
type ObjectiveFormName = keyof typeof objectiveForms;
const objectiveSetForm: MapCommand = {
    id: 'objective.setForm',
    workshop: 'map',
    summary:
        "Fill in an objective's own form, as the objective inspector does: give the one field named after the objective's type (terminal, generator, gather, retrieve, survival, uplink, timedTerminal, hsu, activateHsu, powerCells, terminalGather) with only the values to change (terminal needs all of its values). Texts are a text id or plain words. Its events go through event_*; the generator's fog steps are its fogSteps.",
    params: z.strictObject({
        level: levelParam,
        layer: z.number().int().min(0).max(2).describe('Objective layer: 0 main, 1 secondary, 2 overload'),
        chain: z.string().describe('Chained objective entry id; omitted = the layer objective').optional(),
        ...(Object.fromEntries(Object.entries(objectiveForms).map(([name, form]) => [name, form.params.optional()])) as {
            [K in ObjectiveFormName]: z.ZodOptional<(typeof objectiveForms)[K]['params']>;
        })
    }),
    example: {layer: 0, survival: {timeToSurvive: 120}},
    prepare: gameData,
    run: (
        draft,
        args: {level?: string; layer: number; chain?: string} & Partial<Record<ObjectiveFormName, Record<string, unknown>>>,
        _env,
        data: NativeGameData
    ) => {
        const project = levelOf(draft, args.level),
            context: ObjectiveContext = {layer: args.layer as 0 | 1 | 2, ...(args.chain ? {chainId: args.chain} : {})};
        const given = (Object.keys(objectiveForms) as ObjectiveFormName[]).filter(name => args[name] !== undefined);
        if (given.length !== 1) throw new CommandFailure('BAD_ARGS', 'Give exactly one form', 'layer');
        const form = given[0]!;
        nativeEdit(project, data, form, game => (objectiveForms[form].edit as ObjectiveForm)(game, data, context, args[form] as never));
        focusObjective(draft, args.level, context.layer, context.chainId);
        return {form};
    }
};
const slotParam = z
    .number()
    .int()
    .min(0)
    .max(nativeBotSlotIndices.length - 1)
    .describe('Player slot 0-3');
const botSlotSet: MapCommand = {
    id: 'botSlot.set',
    workshop: 'map',
    summary:
        'Set a player slot of the level, as the bot slots panel does: bot true lets a bot fill it (with an optional character 0-3 and loadout of PlayerOfflineGear ids per gear slot), false keeps it free of bots. The whole slot row is replaced. Read back at level/botSlots.',
    params: z.strictObject({
        level: levelParam,
        slot: slotParam,
        bot: z.boolean(),
        character: slotParam.describe('Character 0-3, with bot true').optional(),
        loadout: z
            .partialRecord(z.enum(botLoadoutSlots as [string, ...string[]]), z.number().int().min(1).max(0xffffffff))
            .describe('PlayerOfflineGear id per gear slot, with bot true')
            .optional()
    }),
    example: {slot: 1, bot: true, character: 2},
    run: (draft, args: {level?: string} & MapBotSlot) => {
        const project = levelOf(draft, args.level);
        const {level: _level, ...row} = args;
        attempt('slot', () => setMapBotSlot(project, row));
        return {botSlots: project.botSlots ?? []};
    }
};
const botSlotRemove: MapCommand = {
    id: 'botSlot.remove',
    workshop: 'map',
    summary: 'Clear the setting of a player slot so it keeps the lobby setting.',
    params: z.strictObject({level: levelParam, slot: slotParam}),
    example: {slot: 1},
    run: (draft, args: {level?: string; slot: number}) => {
        const project = levelOf(draft, args.level);
        removeMapBotSlot(project, args.slot);
        return {botSlots: project.botSlots ?? []};
    }
};

const carryOnBackSet: MapCommand = {
    id: 'carryOnBack.set',
    workshop: 'map',
    summary:
        'Let a kind of big pickup be carried on the back, as the level settings do: item is the native item id (catalog/items), key the key that swaps it to the back, moveSpeed the speed factor while carried, holdSeconds how long picking it up takes (omitted = the game time). Read back at level/carryOnBack.',
    params: z.strictObject({
        level: levelParam,
        item: z.number().int().min(1).describe('Native item id'),
        key: z
            .enum(graphEnumSets.key_code as unknown as [string, ...string[]])
            .describe('Key code')
            .optional(),
        moveSpeed: z.number().min(1.401298464324817e-45).max(nativeSingleMax).describe('Move speed factor').optional(),
        holdSeconds: z.number().min(0).max(nativeSingleMax).describe('Seconds to pick up').optional()
    }),
    example: {item: 131, key: 'v', moveSpeed: 0.7},
    run: (draft, args: {level?: string; item: number; key?: string; moveSpeed?: number; holdSeconds?: number}) => {
        const project = levelOf(draft, args.level);
        const current = project.carryOnBack?.find(row => row.itemId === args.item);
        attempt('item', () =>
            setMapCarryOnBack(project, {
                itemId: args.item,
                key: args.key ?? current?.key ?? carryOnBackDefaults.key,
                moveSpeed: args.moveSpeed ?? current?.moveSpeed ?? carryOnBackDefaults.moveSpeed,
                ...((args.holdSeconds ?? current?.holdSeconds) !== undefined ? {holdSeconds: args.holdSeconds ?? current?.holdSeconds} : {})
            })
        );
        return {carryOnBack: project.carryOnBack ?? []};
    }
};
const carryOnBackRemove: MapCommand = {
    id: 'carryOnBack.remove',
    workshop: 'map',
    summary: 'Stop a kind of big pickup from being carried on the back.',
    params: z.strictObject({level: levelParam, item: z.number().int().min(1).describe('Native item id')}),
    example: {item: 131},
    run: (draft, args: {level?: string; item: number}) => {
        const project = levelOf(draft, args.level);
        removeMapCarryOnBack(project, args.item);
        return {carryOnBack: project.carryOnBack ?? []};
    }
};

const variableType = z.enum(variableValueTypes as unknown as [VariableValueType, ...VariableValueType[]]);
const initialParam = z
    .union([z.number(), z.boolean(), z.string(), z.strictObject({id: z.string(), revision: z.string()}), z.null()])
    .describe('Starting value of the type (a number, true/false, text, or {id, revision} of a chosen resource; null = unchosen)');
const levelVariableAdd: MapCommand = {
    id: 'levelVariable.add',
    workshop: 'map',
    summary:
        'Add a level value (a value every behavior of the level can share), as the level values dialog does: without name it gets the next free default name, without type it is a number starting at 0. behavior_bindVariable binds behavior cards to it. Read back at level/variables.',
    params: z.strictObject({level: levelParam, name: z.string().optional(), type: variableType.optional(), initial: initialParam.optional()}),
    example: {name: 'Generators on', type: 'number', initial: 0},
    run: (draft, args: {level?: string; name?: string; type?: VariableValueType; initial?: VariableInitial}) => ({
        id: attempt('name', () => addLevelVariable(levelOf(draft, args.level), args))
    })
};
const levelVariableSet: MapCommand = {
    id: 'levelVariable.set',
    workshop: 'map',
    summary: 'Rename a level value or change its type and starting value, as the level values dialog does; a new type without initial starts unchosen.',
    params: z.strictObject({
        level: levelParam,
        id: z.string(),
        name: z.string().optional(),
        type: variableType.optional(),
        initial: initialParam.optional()
    }),
    example: {id: '<value id>', initial: 3},
    run: (draft, args: {level?: string; id: string; name?: string; type?: VariableValueType; initial?: VariableInitial}) => {
        const {level: _level, id, ...patch} = args;
        return {variable: attempt('id', () => editLevelVariable(levelOf(draft, args.level), id, patch))};
    }
};
const levelVariableRemove: MapCommand = {
    id: 'levelVariable.remove',
    workshop: 'map',
    summary: 'Delete a level value; behavior cards bound to it fall back to their own value.',
    params: z.strictObject({level: levelParam, id: z.string()}),
    example: {id: '<value id>'},
    run: (draft, args: {level?: string; id: string}) => {
        attempt('id', () => removeLevelVariable(levelOf(draft, args.level), args.id));
        return {id: args.id};
    }
};

// ---- 链式目标 ----
const layerParam = z.literal([0, 1, 2]).describe('Objective layer: 0 main, 1 secondary, 2 overload');
const chainList = (project: MapProject, layer: 0 | 1 | 2) =>
    chainEntries(project, layer).map((entry, index) => ({index, chain: entry.authorId, winCondition: entry.WinCondition ?? 0}));
const objectiveAddChained: MapCommand = {
    id: 'objective.addChained',
    workshop: 'map',
    summary:
        "Append a chained objective to a layer (the objective layers panel's add step): a fresh objective of a native type (0-15) that runs after the ones before it. Returns its chain id, which the objective tools take as chain.",
    params: z.strictObject({level: levelParam, layer: layerParam, type: z.number().int().min(0).max(15).describe('Native objective type')}),
    example: {layer: 0, type: 1},
    run: (draft, args: {level?: string; layer: 0 | 1 | 2; type: ChainedObjectiveType}) => {
        const project = levelOf(draft, args.level);
        const chain = attempt('layer', () => appendChainedObjective(nativeProject(project), args.layer, args.type, 'objective:' + crypto.randomUUID()));
        focusObjective(draft, args.level, args.layer, chain);
        return {chain, chains: chainList(project, args.layer)};
    }
};
const objectiveRemoveChained: MapCommand = {
    id: 'objective.removeChained',
    workshop: 'map',
    summary: 'Delete a chained objective step from a layer.',
    params: z.strictObject({level: levelParam, layer: layerParam, chain: z.string().describe('Chain id')}),
    example: {layer: 0, chain: '<chain id>'},
    run: (draft, args: {level?: string; layer: 0 | 1 | 2; chain: string}) => {
        const project = levelOf(draft, args.level);
        attempt('chain', () => removeChainedObjective(nativeProject(project), args.layer, args.chain));
        focusObjective(draft, args.level, args.layer);
        return {chains: chainList(project, args.layer)};
    }
};
const objectiveMoveChained: MapCommand = {
    id: 'objective.moveChained',
    workshop: 'map',
    summary: 'Move a chained objective step to another position in its layer (to = its index afterwards).',
    params: z.strictObject({
        level: levelParam,
        layer: layerParam,
        chain: z.string().describe('Chain id'),
        to: z.number().int().min(0).max(2147483647).describe('Index it should have afterwards')
    }),
    example: {layer: 0, chain: '<chain id>', to: 0},
    run: (draft, args: {level?: string; layer: 0 | 1 | 2; chain: string; to: number}) => {
        const project = levelOf(draft, args.level),
            from = chainList(project, args.layer).findIndex(row => row.chain === args.chain);
        if (from < 0) throw notFound('Chained objective ' + args.chain, 'chain');
        if (args.to !== from) attempt('to', () => moveChainedObjective(nativeProject(project), args.layer, args.chain, args.to - from));
        focusObjective(draft, args.level, args.layer, args.chain);
        return {chains: chainList(project, args.layer)};
    }
};
const objectiveSetChained: MapCommand = {
    id: 'objective.setChained',
    workshop: 'map',
    summary:
        "Set how a chained step is won (the step inspector's win condition): 0 when its own objective is done, 1 when the players reach the extraction. Where its things spawn is objective.setPlacements with chain.",
    params: z.strictObject({
        level: levelParam,
        layer: layerParam,
        chain: z.string().describe('Chain id'),
        winCondition: z.literal([0, 1]).describe('0 objective done, 1 extraction reached')
    }),
    example: {layer: 0, chain: '<chain id>', winCondition: 0},
    prepare: gameData,
    run: (draft, args: {level?: string; layer: 0 | 1 | 2; chain: string; winCondition: 0 | 1}, _env, data: NativeGameData) => {
        const project = levelOf(draft, args.level);
        attempt('chain', () => editChainedObjective(nativeProject(project), data, {layer: args.layer, chainId: args.chain}, {winCondition: args.winCondition}));
        focusObjective(draft, args.level, args.layer, args.chain);
        return {chains: chainList(project, args.layer)};
    }
};

export const levelCommands: readonly MapCommand[] = [
    levelSetStartup,
    levelSetScoutWaves,
    levelSetStartingWaves,
    objectiveSetWaves,
    objectiveSetForm,
    botSlotSet,
    botSlotRemove,
    carryOnBackSet,
    carryOnBackRemove,
    levelVariableAdd,
    levelVariableSet,
    levelVariableRemove,
    objectiveAddChained,
    objectiveRemoveChained,
    objectiveMoveChained,
    objectiveSetChained
];
