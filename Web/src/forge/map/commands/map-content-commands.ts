import {z} from 'zod';
import {t} from '../../../shared/i18n/i18n.ts';
import {CommandFailure} from '../../lib/page-commands.ts';
import type {MapProject} from '../map-types.ts';
import type {NativeGameData} from '../map-native-types.ts';
import {zoneForDoor} from '../map-zone-tree.ts';
import {createNativeEditingView, createObjective, submitNativeEdit} from '../map-native-authoring.ts';
import {editNativeBlock} from '../map-native-document.ts';
import {nativeNumber, nativeObjects} from '../map-native-values.ts';
import {resolveObjectiveContext} from '../map-native-objective-context.ts';
import {editHsuObjective, editObjectivePlacements} from '../map-native-objective.ts';
import {zonePositions, zonePositionWeights, type ZonePosition} from '../map-zone-position.ts';
import {zonesNumbered} from '../map-zone-alias.ts';
import {createTerminalPlacement} from '../map-native-terminal.ts';
import {deleteTerminalRows} from '../map-terminal-delete.ts';
import {enemyCandidatesForMap, installAuthoredEnemy, placeAuthoredEnemy} from '../map-enemy-candidates.ts';
import type {AuthoredEnemyVariant} from '../../enemy/enemy-native-blocks.ts';
import {budgetTypeId, familyEnemyTypes, familyPopulationType, type EnemyTypeReference} from '../map-enemy-mounts.ts';
import {
    defaultFixedItemAmount,
    spreadDropPoint,
    fixedItemAmountAllowed,
    fixedItemCatalog,
    moveFixedEnemy,
    moveFixedItem,
    placeFixedEnemy,
    placeFixedItem,
    useFixedEnemy
} from '../map-fixed-placement.ts';
import {removeFixedItem} from '../map-fixed-ownership.ts';
import {
    elevatorExtraction,
    extractionAreas,
    extractionExit,
    extractionPoint,
    extractionPointId,
    extractionRadiusValid,
    extractionRoomLocatable,
    moveExtractionPoint,
    nativeExitRooms,
    setRoomExtraction
} from '../map-extraction.ts';
import {roomRoot, tileAt, withResolvedPlacements} from '../map-room-layout.ts';
import {balanceAssumptions, changePartShare} from '../map-balance-settings.ts';
import {scanColorsValid} from '../map-scan-appearance.ts';
import {placementRoomFacts} from '../map-validation-placement.ts';
import {generationDimensionKey, mapGenerationOptionsSchema, type MapGenerationOptions} from '../map-generation-options.ts';
import {objectDeleteImpact, removeMapObject} from '../map-object-delete.ts';
import {generationOptionsParam} from './map-generation-params.ts';
import {itemSpot, loadFloors} from './map-place-commands.ts';
import {waveCommands} from './map-wave-commands.ts';
import {focusTerminal} from './map-terminal-commands.ts';
import {
    confirmParam,
    focusObjective,
    levelOf,
    levelParam,
    notFound,
    replaceWithParam,
    requireConfirmation,
    roomOf,
    ruleRoleParam,
    zoneOf,
    type MapCommand,
    type MapCommandDraft
} from './map-command-context.ts';
import {deepCopyForgeJson, errorMessage} from '../../json.ts';

const position = z.array(z.number().describe('Metres')).min(3).max(3).describe('[x,y,z] in metres inside the room');
const optionalPosition = position.describe('[x,y,z] in metres inside the room; omitted = keep / room default').optional();
const optionalYaw = z.number().describe('Degrees around the vertical axis (Unity yaw); omitted = keep').optional();

// ---- 目标与任务 ----
const objectiveSetType: MapCommand = {
    id: 'objective.setType',
    workshop: 'map',
    summary:
        'Replace the objective of a layer (0 main, 1 secondary, 2 overload) with a fresh objective of a native type (0-15). Everything set on the old one goes with it: texts, events, waves, candidate zones. Layers 1 and 2 exist once a bulkhead door opens them (room_add with door bulkhead builds the layer with its first room and an objective).',
    params: z.strictObject({
        level: levelParam,
        layer: z.literal([0, 1, 2]).describe('Objective layer'),
        chain: z.string().describe('Chained objective id; omitted = the layer objective').optional(),
        type: z.number().int().min(0).max(15).describe('Native objective type; map_fields {query: "WardenObjective.Type"} lists the types by name')
    }),
    example: {layer: 0, type: 1},
    run: (draft, args: {level?: string; layer: 0 | 1 | 2; chain?: string; type: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15}) => {
        createObjective(levelOf(draft, args.level), {layer: args.layer, ...(args.chain ? {chainId: args.chain} : {})}, args.type);
        focusObjective(draft, args.level, args.layer, args.chain);
    }
};

const gameData = async (_args: unknown, env: {gameData(): Promise<NativeGameData>}) => env.gameData();
/** A zone named by its id or by the number the map shows (ZONE N), inside the objective's layer: the objective tools take either. */
const zoneRefParam = z.union([z.string().describe('Zone id'), z.number().int().min(0).describe('Zone number shown on the map (ZONE N)')]);
type ZoneRef = string | number;
interface PlacementArgs {
    level?: string;
    layer: 0 | 1 | 2;
    chain?: string;
    groups?: (ZoneRef | {zone: ZoneRef; where: ZonePosition})[][];
    hsus?: {zone: ZoneRef; count: number}[];
}
const objectiveSetPlacements: MapCommand = {
    id: 'objective.setPlacements',
    workshop: 'map',
    summary:
        "Choose where the objective's devices and items spawn, as Objectives & extraction > Placement saves it. groups: one list of candidate zones per spawned thing (an HSU, a generator, an uplink or download terminal, a carried item, in the objective's own order); the game picks one zone of each list, every zone weighted the same. A candidate may say where in the zone the thing goes; left out, a zone already in that list keeps its place and a new one is anywhere. hsus: for the HSU objective, how many ordinary HSUs each zone gets. Only the given part changes. Zones are ids or zone numbers of the objective's layer.",
    params: z.strictObject({
        level: levelParam,
        layer: z.literal([0, 1, 2]).describe('Objective layer'),
        chain: z.string().describe('Chained objective id; omitted = the layer objective').optional(),
        groups: z
            .array(
                z
                    .array(
                        z.union([
                            zoneRefParam,
                            z
                                .strictObject({
                                    zone: zoneRefParam,
                                    where: z.enum(zonePositions).describe('Part of the zone: any, start (near its entrance), middle or end (deepest)')
                                })
                                .describe('A zone and the part of it')
                        ])
                    )
                    .min(1)
            )
            .describe('Candidate zones, one list per spawned thing')
            .optional(),
        hsus: z
            .array(z.strictObject({zone: zoneRefParam, count: z.number().int().min(0).describe('Ordinary HSUs in this zone')}))
            .describe('HSU objective only: ordinary HSUs per zone; zones left out get none')
            .optional()
    }),
    example: {layer: 0, groups: [['<zone id>']]},
    prepare: gameData,
    run: (draft, args: PlacementArgs, _env, data: NativeGameData) => {
        if (!args.groups && !args.hsus) throw new CommandFailure('BAD_ARGS', 'Give groups, hsus or both', 'args.groups');
        const project = levelOf(draft, args.level),
            context = {layer: args.layer, ...(args.chain ? {chainId: args.chain} : {})},
            before = createNativeEditingView(project, data),
            game = deepCopyForgeJson(before);
        let resolved: ReturnType<typeof resolveObjectiveContext>;
        try {
            resolved = resolveObjectiveContext(game, data, context);
        } catch {
            throw new CommandFailure('NOT_FOUND', 'That objective layer or chained step does not exist in this level', 'args.layer');
        }
        if (!resolved.objective) throw new CommandFailure('NOT_FOUND', 'The objective has no type yet; set it with objective_setType first', 'args.layer');
        const indexOf = (zone: ZoneRef, path: string): number => {
            const found =
                typeof zone === 'number'
                    ? zonesNumbered(project, zone, {layer: args.layer, dimensionIndex: 0})
                    : project.zones.filter(
                          row => row.id === zone && game.bindings.layouts[game.bindings.zones[row.id]?.layoutId ?? '']?.id === resolved.layoutId
                      );
            if (found.length !== 1)
                throw new CommandFailure(
                    'BAD_ARGS',
                    (found.length ? 'Several zones match ' : 'No zone of this objective layer is ') +
                        String(zone) +
                        ' (give a zone id or the zone number of layer ' +
                        args.layer +
                        ')',
                    path
                );
            return game.bindings.zones[found[0]!.id]!.index;
        };
        const placed = (Array.isArray(resolved.reference?.ZonePlacementDatas) ? resolved.reference.ZonePlacementDatas : []).map(row => nativeObjects(row)),
            groups = args.groups?.map((group, at) =>
                group.map((entry, index) => {
                    const {zone, where} = typeof entry === 'object' ? entry : {zone: entry, where: undefined},
                        LocalIndex = indexOf(zone, `args.groups.${at}.${index}`),
                        kept = placed[at]?.find(row => nativeNumber(row.LocalIndex) === LocalIndex && !nativeNumber(row.DimensionIndex));
                    return {DimensionIndex: 0, LocalIndex, Weights: where || !kept?.Weights ? zonePositionWeights(where ?? 'any') : kept.Weights};
                })
            ),
            hsus = args.hsus?.map((row, at) => ({zoneIndex: indexOf(row.zone, `args.hsus.${at}.zone`), count: row.count}));
        try {
            if (groups) editObjectivePlacements(game, data, context, groups);
            if (hsus) {
                if (nativeNumber(resolved.objective.Type) !== 0) throw new CommandFailure('BAD_ARGS', 'hsus is for the HSU objective (type 0)', 'args.hsus');
                editHsuObjective(game, data, context, {hsuPlacements: hsus});
            }
            Object.assign(project, submitNativeEdit(project, before, game, data));
        } catch (error) {
            if (error instanceof CommandFailure) throw error;
            throw new CommandFailure('FAILED', errorMessage(error), 'args.groups');
        }
        focusObjective(draft, args.level, args.layer, args.chain);
        return {groups: groups?.length ?? null, hsuZones: hsus?.filter(row => row.count > 0).length ?? null};
    }
};

// ---- 终端 ----
/** 区域里加一台终端：区域菜单、终端列表与 `terminal.add` 共用这一次原生编辑。返回终端序号。 */
export function addZoneTerminal(project: MapProject, zoneId: string, data: NativeGameData): number {
    const before = createNativeEditingView(project, data),
        draft = deepCopyForgeJson(before);
    const binding = draft.bindings.zones[zoneId];
    if (!binding) throw Error(t('map.changedProject'));
    const layoutId = draft.bindings.layouts[binding.layoutId]?.id;
    if (layoutId === undefined) throw Error(t('map.changedProject'));
    let index = 0;
    editNativeBlock(draft, data, 'LevelLayout', layoutId, root => {
        const zone = nativeObjects(root.Zones).find(row => row.authorId === zoneId);
        if (!zone) throw Error(t('map.changedProject'));
        zone.ForbidTerminalsInZone = false;
        const placements = nativeObjects(zone.TerminalPlacements);
        index = placements.length;
        zone.TerminalPlacements = [...placements, createTerminalPlacement(data)];
    });
    Object.assign(project, submitNativeEdit(project, before, draft, data));
    return index;
}
const terminalAdd: MapCommand = {
    id: 'terminal.add',
    workshop: 'map',
    summary:
        'Add one more terminal to a zone (a zone may already have some); returns its index in the zone and its placement id, the id terminal.place and mechanism slots of kind terminal take.',
    params: z.strictObject({level: levelParam, zone: z.string().describe('Zone id')}),
    example: {zone: '<zone id>'},
    prepare: gameData,
    run: (draft, args: {level?: string; zone: string}, _env, data: NativeGameData) => {
        const project = levelOf(draft, args.level);
        zoneOf(project, args.zone);
        const index = addZoneTerminal(project, args.zone, data);
        focusTerminal(draft, {...args, terminal: index});
        return {index, placement: nativeObjects(zoneOf(project, args.zone).nativeFields.TerminalPlacements)[index]?.authorId};
    }
};
const terminalPlace: MapCommand = {
    id: 'terminal.place',
    workshop: 'map',
    summary: 'Pin a terminal of a zone to an exact room, position and yaw instead of random placement.',
    params: z.strictObject({
        level: levelParam,
        zone: z.string().describe('Zone id'),
        placement: z.string().describe('Terminal placement id (terminal.add / read the zone terminals)'),
        room: z.string().describe('Room id'),
        position,
        yaw: optionalYaw
    }),
    example: {zone: '<zone id>', placement: '<placement id>', room: '<room id>', position: [0, 0, 0]},
    run: (draft, args: {level?: string; zone: string; placement: string; room: string; position: number[]; yaw?: number}) => {
        const project = levelOf(draft, args.level),
            room = roomOf(project, args.room);
        zoneOf(project, args.zone);
        let id: string;
        try {
            id = placeFixedItem(project, args.room, {kind: 'terminal', role: {scope: 'zone', zoneId: args.zone, placementId: args.placement}}, args.position);
        } catch (error) {
            throw new CommandFailure('FAILED', errorMessage(error), 'position');
        }
        if (args.yaw !== undefined) room.fixedItems!.find(row => row.id === id)!.yaw = args.yaw;
        draft.focus?.(args.level, {type: 'fixed-item', id, roomId: room.id});
        return {id};
    }
};
const terminalRemove: MapCommand = {
    id: 'terminal.remove',
    workshop: 'map',
    summary: 'Delete a terminal of a zone by index, or only one of its commands when command is given.',
    params: z.strictObject({
        level: levelParam,
        zone: z.string().describe('Zone id'),
        index: z.number().int().min(0).max(2147483647).describe('Terminal index in the zone'),
        command: z.number().int().min(0).max(2147483647).describe('Command index inside the terminal; omitted = delete the whole terminal').optional()
    }),
    example: {zone: '<zone id>', index: 0},
    prepare: gameData,
    run: (draft, args: {level?: string; zone: string; index: number; command?: number}, _env, data: NativeGameData) => {
        const project = levelOf(draft, args.level),
            zone = zoneOf(project, args.zone);
        if (!nativeObjects(zone.nativeFields.TerminalPlacements)[args.index]) throw notFound('Terminal ' + args.index, 'index');
        const before = createNativeEditingView(project, data),
            edit = deepCopyForgeJson(before);
        deleteTerminalRows(edit, data, args.zone, args.command === undefined ? [args.index] : [args.index, args.command]);
        Object.assign(project, submitNativeEdit(project, before, edit, data));
    }
};

// ---- 敌人与波次 ----
/** 区域随机敌人规则：一次创建就是一条独立规则，同类型允许重复，绝不并进已有的行。没给家族时取放置库里第一个能刷的。 */
export function addZoneEnemyRule(
    project: MapProject,
    zoneId: string,
    families: readonly string[],
    {family, count = 5, typeId, role}: {family?: string; count?: number; typeId?: EnemyTypeReference; role?: number} = {}
): string {
    const zone = zoneOf(project, zoneId),
        candidates = enemyCandidatesForMap(project, null);
    const available = families
        .filter(id => !family || id === family)
        .flatMap((id): {enemyId: string; typeId?: EnemyTypeReference}[] => [
            ...(!familyEnemyTypes(id).length || familyPopulationType(id) ? [{enemyId: id}] : []),
            ...candidates.filter(candidate => candidate.family === id).map(candidate => ({enemyId: id, typeId: budgetTypeId(id, candidate.value)}))
        ])[0];
    if (!available) throw new CommandFailure('NOT_FOUND', t('map.noResults'), 'family');
    const write = typeId ?? available.typeId,
        reference = typeof write === 'string' ? write : write ? {$ref: 'block' as const, id: write.id} : undefined;
    const id = 'budget-' + crypto.randomUUID();
    zone.enemies.push({id, enemyId: available.enemyId, ...(reference === undefined ? {} : {typeId: reference}), ...(role === undefined ? {} : {role}), count});
    return id;
}
const enemyAddRule: MapCommand = {
    id: 'enemy.addZoneRule',
    workshop: 'map',
    summary:
        'Add a random enemy rule to a zone: count enemies of a family spawned anywhere in the zone. Every family the game can spawn works, including ones vanilla only sends in waves; for those, role says how they spawn.',
    params: z.strictObject({
        level: levelParam,
        zone: z.string().describe('Zone id'),
        family: z.string().describe('Enemy family id (read catalog/enemies); omitted = the first available').optional(),
        count: z.number().int().min(0).max(2147483647).describe('How many; omitted = 5').optional(),
        type: z.string().describe('Enemy type id (game data block id); omitted = the family default').optional(),
        role: ruleRoleParam.optional()
    }),
    example: {zone: '<zone id>', family: 'striker', count: 6},
    run: (draft, args: {level?: string; zone: string; family?: string; count?: number; type?: string; role?: number}, env) => {
        const id = addZoneEnemyRule(levelOf(draft, args.level), args.zone, env.enemyFamilies, {
            family: args.family,
            count: args.count,
            typeId: args.type,
            role: args.role
        });
        draft.focus?.(args.level, {type: 'enemy-budget', id, zoneId: args.zone});
        return {id};
    }
};
const enemyUseWork: MapCommand = {
    id: 'enemy.useWork',
    workshop: 'map',
    summary:
        "Put one of the player's enemy works, or a community enemy, into a zone as its random enemies, as the enemy workshop's 'use in level' does: it adds a random enemy rule of count of that enemy to the zone (a rule of it already there takes the count instead). With rule, it switches that rule to this enemy instead, as the rule's enemy picker does, and adds nothing. Without zone it only brings the enemy into the level (behaviors and waves can then pick it) and adds no rule; an enemy the level already has is updated to the newest version of its work that way, and everything that uses it follows (the fix for an outdated enemy in forge.check). The work goes into the level, so its export carries it; the result's enemy is its data block id.",
    params: z.strictObject({
        level: levelParam,
        zone: z.string().describe('Zone id; omitted = only bring the enemy into the level, no random enemy rule').optional(),
        work: z
            .string()
            .describe(
                "Enemy work id, the one site_open and site_create give and catalog/enemies lists with source mine; or a site_community enemy id (copied into the player's works first)"
            ),
        count: z.number().int().min(1).max(2147483647).describe('How many in the rule; omitted = 1. Not with rule').optional(),
        rule: z.string().describe('Random enemy rule id to switch to this enemy; omitted = the rule above').optional()
    }),
    example: {zone: '<zone id>', work: '<enemy work id>', count: 4},
    prepare: (args: {work: string}, env) => env.enemyWork(args.work),
    run: (draft, args: {level?: string; zone?: string; count?: number; rule?: string}, _env, variant: AuthoredEnemyVariant) => {
        const project = levelOf(draft, args.level);
        if (args.zone === undefined) {
            if (args.count !== undefined || args.rule !== undefined)
                throw new CommandFailure('BAD_ARGS', 'count and rule need a zone', args.count !== undefined ? 'count' : 'rule');
            installAuthoredEnemy(project, variant);
            return {enemy: variant.blockId};
        }
        zoneOf(project, args.zone);
        if (args.rule !== undefined && args.count !== undefined) throw new CommandFailure('BAD_ARGS', 'count does not go with rule', 'count');
        if (args.rule !== undefined && !project.zones.find(row => row.id === args.zone)!.enemies.some(row => row.id === args.rule))
            throw notFound('Enemy rule ' + args.rule, 'rule');
        const placed = placeAuthoredEnemy(project, args.zone, variant, args.rule, args.rule === undefined ? (args.count ?? 1) : undefined);
        Object.assign(project, placed.project);
        draft.focus?.(args.level, {type: 'enemy-budget', id: placed.budget, zoneId: args.zone});
        return {rule: placed.budget, enemy: variant.blockId};
    }
};
const enemyRemoveRule: MapCommand = {
    id: 'enemy.removeZoneRule',
    workshop: 'map',
    summary: 'Delete a random enemy rule.',
    params: z.strictObject({level: levelParam, id: z.string().describe('Rule id')}),
    example: {id: '<rule id>'},
    run: (draft, args: {level?: string; id: string}) => {
        const project = levelOf(draft, args.level);
        if (!project.zones.some(zone => zone.enemies.some(row => row.id === args.id))) throw notFound('Enemy rule ' + args.id, 'id');
        for (const zone of project.zones) zone.enemies = zone.enemies.filter(row => row.id !== args.id);
    }
};
const enemyPlace: MapCommand = {
    id: 'enemy.place',
    workshop: 'map',
    summary:
        "Place a fixed enemy in a room, sleeping: a vanilla family (the type defaults to its main type), or one of the player's enemy works or a community enemy (work, as the enemy workshop's 'use in level' as a fixed enemy does; the work goes into the level). Without position it stands on the free floor spot farthest from the room's other fixed enemies, so several spread over the room; map_read floor/<room id> lists floor points to choose from. A given position is written as given.",
    params: z.strictObject({
        level: levelParam,
        room: z.string().describe('Room id'),
        family: z.string().describe('Enemy family id (read catalog/enemies, source vanilla); instead of work').optional(),
        work: z.string().describe('Enemy work id (catalog/enemies, source mine) or a site_community enemy id; instead of family').optional(),
        position: position.describe('[x,y,z] in metres inside the room; omitted = spread over the floor').optional(),
        type: z.string().describe('Native enemy type id, with family only').optional()
    }),
    example: {room: '<room id>', family: 'striker', position: [0, 0, 2]},
    prepare: async (args: {room: string; family?: string; work?: string; position?: number[]}, env) => {
        if ((args.family === undefined) === (args.work === undefined)) throw new CommandFailure('BAD_ARGS', 'Give exactly one of family or work', 'family');
        if (args.position === undefined) await loadFloors(env, [args.room]);
        return args.work === undefined ? null : env.enemyWork(args.work);
    },
    run: (
        draft,
        args: {level?: string; room: string; family?: string; work?: string; position?: number[]; type?: string},
        env,
        variant: AuthoredEnemyVariant | null
    ) => {
        const project = levelOf(draft, args.level),
            room = roomOf(project, args.room),
            at =
                args.position ??
                spreadDropPoint(
                    room,
                    room.enemySpawns.map(enemy => enemy.position)
                );
        if (variant) {
            if (args.type !== undefined) throw new CommandFailure('BAD_ARGS', 'type goes with family only', 'type');
            try {
                const id = useFixedEnemy(project, variant, room.id, 1, at, 0)[0]!;
                draft.focus?.(args.level, {type: 'enemy', id, roomId: room.id});
                return {id, enemy: variant.blockId};
            } catch (error) {
                throw new CommandFailure('FAILED', errorMessage(error), 'work');
            }
        }
        if (!env.enemyFamilies.includes(args.family!)) throw notFound('Enemy family ' + args.family, 'family');
        const id = placeFixedEnemy(project, room.id, args.family!, at, args.type);
        draft.focus?.(args.level, {type: 'enemy', id, roomId: room.id});
        return {id};
    }
};
const enemyMove: MapCommand = {
    id: 'enemy.move',
    workshop: 'map',
    summary: 'Move a fixed enemy to a room and position (position omitted keeps it relative to the room).',
    params: z.strictObject({
        level: levelParam,
        id: z.string().describe('Enemy id'),
        room: z.string().describe('Target room id'),
        position: optionalPosition,
        yaw: optionalYaw
    }),
    example: {id: '<enemy id>', room: '<room id>', position: [1, 0, 1]},
    run: (draft, args: {level?: string; id: string; room: string; position?: number[]; yaw?: number}) => {
        const project = levelOf(draft, args.level),
            room = roomOf(project, args.room);
        moveFixedEnemy(project, args.id, args.room, args.position);
        if (args.yaw !== undefined) room.enemySpawns.find(enemy => enemy.id === args.id)!.yaw = args.yaw;
        draft.focus?.(args.level, {type: 'enemy', id: args.id, roomId: room.id});
    }
};
const enemyRemove: MapCommand = {
    id: 'enemy.remove',
    workshop: 'map',
    summary: 'Delete a fixed enemy.',
    params: z.strictObject({level: levelParam, id: z.string().describe('Enemy id'), replaceWith: replaceWithParam, confirm: confirmParam}),
    example: {id: '<enemy id>'},
    run: (draft, args: {level?: string; id: string; replaceWith?: string; confirm?: string[]}) => {
        const project = levelOf(draft, args.level),
            room = project.rooms.find(row => row.enemySpawns.some(enemy => enemy.id === args.id)),
            selection = {type: 'enemy', id: args.id};
        if (!room) throw notFound('Enemy ' + args.id, 'id');
        requireConfirmation(objectDeleteImpact(project, selection, [], args.replaceWith), args.confirm);
        removeMapObject(project, selection, [], args.replaceWith, () => {
            room.enemySpawns = room.enemySpawns.filter(enemy => enemy.id !== args.id);
        });
    }
};

// ---- 物品与钥匙 ----
/** 钥匙与电池沿用原生生成区域：只能改到同一生成布局里的区域。门挂在区域边界上，钥匙与电池按「门所属区域」的布局判定。 */
export function moveMapRequirement(project: MapProject, kind: 'key' | 'power', id: string, zoneId: string) {
    const zone = project.zones.find(zone => zone.id === zoneId);
    if (!zone) throw Error(t('authoringMessages.mapAuthoringCommands.zone_is_missing_2a1022'));
    const ownerFor = (doorId: string | null | undefined) => project.zones.find(candidate => candidate.id === zoneForDoor(project, doorId));
    if (kind === 'key') {
        const key = project.pickups.find(key => key.id === id),
            door = project.doors.find(door => door.keyId === id);
        if (!key || !door) throw Error(t('authoringMessages.mapAuthoringCommands.key_association_changed_0285e0'));
        if (ownerFor(door.id)?.layoutId !== zone.layoutId) throw Error(t('authoringMessages.mapAuthoringCommands.key_must_stay_in_the_3ae312'));
        key.candidateZoneIds = [zoneId];
    } else {
        const door = project.doors.find(door => door.id === id);
        if (!door?.power || !door.power.cellCount || ownerFor(door.id)?.layoutId !== zone.layoutId)
            throw Error(t('authoringMessages.mapAuthoringCommands.cell_must_stay_in_the_7e0ad0'));
        door.power.candidateZoneIds = [zoneId];
        zone.nativeFields.ForceBigPickupsAllocation = true;
    }
}
const keyAdd: MapCommand = {
    id: 'key.add',
    workshop: 'map',
    summary: 'Add a key card that spawns in a zone (open a door with door.setCondition key to use it).',
    params: z.strictObject({level: levelParam, zone: z.string().describe('Spawn zone id; omitted = no zone yet').optional()}),
    example: {zone: '<zone id>'},
    run: (draft, args: {level?: string; zone?: string}) => {
        const project = levelOf(draft, args.level);
        if (args.zone) zoneOf(project, args.zone);
        const id = 'key-' + crypto.randomUUID();
        project.pickups.push({id, name: t('map.keyLabel', {n: project.pickups.length + 1}), kind: 'key', candidateZoneIds: args.zone ? [args.zone] : []});
        draft.focus?.(args.level, {type: 'key', id, zoneId: args.zone});
        return {id};
    }
};
const keyRemove: MapCommand = {
    id: 'key.remove',
    workshop: 'map',
    summary: 'Delete a key card; doors that used it keep their lock but lose the card.',
    params: z.strictObject({level: levelParam, id: z.string().describe('Key id')}),
    example: {id: '<key id>'},
    run: (draft, args: {level?: string; id: string}) => {
        const project = levelOf(draft, args.level);
        if (!project.pickups.some(row => row.id === args.id && row.kind === 'key')) throw notFound('Key ' + args.id, 'id');
        project.pickups = project.pickups.filter(row => row.id !== args.id);
        for (const door of project.doors) if (door.keyId === args.id) door.keyId = null;
    }
};
const keySet: MapCommand = {
    id: 'key.set',
    workshop: 'map',
    summary: 'Rename a key card and/or replace the zones it may spawn in.',
    params: z.strictObject({
        level: levelParam,
        id: z.string().describe('Key id'),
        name: z.string().describe('New name').optional(),
        zones: z.array(z.string().describe('Zone id')).describe('All zones the key may spawn in').optional()
    }),
    example: {id: '<key id>', name: 'Red key'},
    run: (draft, args: {level?: string; id: string; name?: string; zones?: string[]}) => {
        const project = levelOf(draft, args.level),
            key = project.pickups.find(row => row.id === args.id);
        if (!key) throw notFound('Key ' + args.id, 'id');
        args.zones?.forEach((zone, index) => zoneOf(project, zone, 'zones[' + index + ']'));
        if (args.name !== undefined) key.name = args.name;
        if (args.zones) key.candidateZoneIds = [...new Set(args.zones)];
        draft.focus?.(args.level, {type: 'key', id: key.id, zoneId: key.candidateZoneIds[0]});
    }
};
const keyPlace: MapCommand = {
    id: 'key.place',
    workshop: 'map',
    summary:
        "Put the key card of a locked door at a fixed spot in a room instead of a random one in its zones, as the place panel's key card does (a second call moves it). The door must need a key (door_setCondition key). Returns the fixed item id; item_move and item_remove take it.",
    params: z.strictObject({
        level: levelParam,
        door: z.string().describe('Door id of the door the card opens'),
        room: z.string().describe('Room id'),
        position: position.describe('[x,y,z] in metres inside the room; omitted = a free spot on the floor').optional(),
        yaw: optionalYaw
    }),
    example: {door: '<door id>', room: '<room id>', position: [0, 0, 0]},
    prepare: async (args: {room: string; position?: number[]}, env) => {
        if (args.position === undefined) await loadFloors(env, [args.room]);
    },
    run: (draft, args: {level?: string; door: string; room: string; position?: number[]; yaw?: number}) => {
        const project = levelOf(draft, args.level),
            room = roomOf(project, args.room);
        if (!project.doors.some(row => row.id === args.door)) throw notFound('Door ' + args.door, 'door');
        let id: string;
        try {
            id = placeFixedItem(project, args.room, {kind: 'door-key', doorId: args.door}, args.position ?? itemSpot(room));
        } catch (error) {
            throw new CommandFailure('FAILED', errorMessage(error), 'door');
        }
        if (args.yaw !== undefined) room.fixedItems!.find(item => item.id === id)!.yaw = args.yaw;
        draft.focus?.(args.level, {type: 'fixed-item', id, roomId: room.id});
        return {id};
    }
};
const requirementMove: MapCommand = {
    id: 'requirement.move',
    workshop: 'map',
    summary: 'Move where a door key (key id) or its power cells (door id) spawn, within the same layout.',
    params: z.strictObject({
        level: levelParam,
        kind: z.enum(['key', 'power']).describe('key or power'),
        id: z.string().describe('Key id, or door id for power'),
        zone: z.string().describe('Spawn zone id')
    }),
    example: {kind: 'key', id: '<key id>', zone: '<zone id>'},
    run: (draft, args: {level?: string; kind: 'key' | 'power'; id: string; zone: string}) => {
        moveMapRequirement(levelOf(draft, args.level), args.kind, args.id, args.zone);
        draft.focus?.(args.level, {type: args.kind, id: args.id, zoneId: args.zone});
    }
};
const itemAdd: MapCommand = {
    id: 'item.add',
    workshop: 'map',
    summary:
        'Place a vanilla pickup (resource pack, ammo, tool refill, consumable) at a position in a room. Read catalog/items for the item ids and their amounts; returns the new item id.',
    params: z.strictObject({
        level: levelParam,
        room: z.string().describe('Room id'),
        item: z.number().int().min(1).describe('Item id (read catalog/items)'),
        amount: z
            .number()
            .min(0)
            .describe('Resource packs: share of a full pack (0 to 1); consumables: uses within the item range; omitted = a full pack or the most uses')
            .optional(),
        position: position.describe('[x,y,z] in metres inside the room; omitted = a free spot on the floor').optional(),
        yaw: optionalYaw
    }),
    example: {room: '<room id>', item: 102, position: [0, 0, 0]},
    prepare: async (args: {room: string; position?: number[]}, env) => {
        if (args.position === undefined) await loadFloors(env, [args.room]);
        return env.gameData();
    },
    run: (draft, args: {level?: string; room: string; item: number; amount?: number; position?: number[]; yaw?: number}, _env, data: NativeGameData) => {
        const project = levelOf(draft, args.level),
            room = roomOf(project, args.room);
        const entry = fixedItemCatalog(data.Item?.Blocks).find(row => row.itemId === args.item);
        if (!entry) throw notFound('Item ' + args.item + ' (read catalog/items)', 'item');
        const amount = args.amount ?? defaultFixedItemAmount(entry.amount);
        if (!fixedItemAmountAllowed(entry.amount, amount))
            throw new CommandFailure('BAD_ARGS', 'amount ' + amount + ' is outside what this item allows', 'amount');
        const id = placeFixedItem(project, args.room, {kind: 'item', itemId: args.item, amount}, args.position ?? itemSpot(room));
        if (args.yaw !== undefined) room.fixedItems!.find(item => item.id === id)!.yaw = args.yaw;
        draft.focus?.(args.level, {type: 'fixed-item', id, roomId: room.id});
        return {id};
    }
};
const itemMove: MapCommand = {
    id: 'item.move',
    workshop: 'map',
    summary: 'Move a fixed item (pickup, container or task device) to a room and position.',
    params: z.strictObject({
        level: levelParam,
        id: z.string().describe('Item id'),
        room: z.string().describe('Target room id'),
        position: optionalPosition,
        yaw: optionalYaw
    }),
    example: {id: '<item id>', room: '<room id>', position: [0, 0, 0]},
    run: (draft, args: {level?: string; id: string; room: string; position?: number[]; yaw?: number}) => {
        const project = levelOf(draft, args.level),
            room = roomOf(project, args.room);
        moveFixedItem(project, args.id, args.room, args.position);
        if (args.yaw !== undefined) room.fixedItems!.find(item => item.id === args.id)!.yaw = args.yaw;
        draft.focus?.(args.level, {type: 'fixed-item', id: args.id, roomId: room.id});
    }
};
const itemRemove: MapCommand = {
    id: 'item.remove',
    workshop: 'map',
    summary: 'Delete a fixed item (pickup, container or task device).',
    params: z.strictObject({level: levelParam, id: z.string().describe('Item id'), replaceWith: replaceWithParam, confirm: confirmParam}),
    example: {id: '<item id>'},
    run: (draft, args: {level?: string; id: string; replaceWith?: string; confirm?: string[]}) => {
        const project = levelOf(draft, args.level),
            selection = {type: 'fixed-item', id: args.id};
        if (!project.rooms.some(room => room.fixedItems?.some(item => item.id === args.id))) throw notFound('Item ' + args.id, 'id');
        requireConfirmation(objectDeleteImpact(project, selection, [], args.replaceWith), args.confirm);
        removeMapObject(project, selection, [], args.replaceWith, () => removeFixedItem(project, args.id));
    }
};

// ---- 撤离 ----
const extractionMove: MapCommand = {
    id: 'extraction.move',
    workshop: 'map',
    summary: 'Put the extraction point in a room at a position and yaw.',
    params: z.strictObject({level: levelParam, room: z.string().describe('Room id'), position, yaw: optionalYaw}),
    example: {room: '<room id>', position: [0, 0, 0], yaw: 0},
    run: (draft, args: {level?: string; room: string; position: number[]; yaw?: number}) => {
        const project = levelOf(draft, args.level),
            room = roomOf(project, args.room);
        if (!extractionRoomLocatable(placementRoomFacts(project), args.room))
            throw new CommandFailure('FAILED', t('mapRules.extractionUnlocatable', {room: room.name}), 'room');
        moveExtractionPoint(project, args.room, args.position, args.yaw, draft.rundown.roomLibrary);
        draft.focus?.(args.level, {type: 'extraction-point', id: extractionPointId, roomId: room.id});
    }
};

const pointOf = (project: MapProject) =>
    extractionPoint(project) ??
    (() => {
        throw new CommandFailure('NOT_FOUND', 'The level has no extraction point (use extraction.move first)', 'level');
    })();
const extractionSetArea: MapCommand = {
    id: 'extraction.setArea',
    workshop: 'map',
    summary: 'Choose the area of the extraction room that holds the extraction point.',
    params: z.strictObject({level: levelParam, area: z.string().describe('Area id of the extraction room')}),
    example: {area: '<area id>'},
    run: (draft, args: {level?: string; area: string}) => {
        const project = levelOf(draft, args.level),
            point = pointOf(project);
        if (!extractionAreas(project, point.roomId, draft.rundown.roomLibrary).some(area => area.id === args.area)) throw notFound('Area ' + args.area, 'area');
        point.areaId = args.area;
        draft.focus?.(args.level, {type: 'extraction-point', id: extractionPointId, roomId: point.roomId});
    }
};
const exitOf = (project: MapProject) =>
    extractionExit(project) ??
    (() => {
        throw new CommandFailure('NOT_FOUND', 'The level extracts at the start elevator (use extraction.move or extraction.useRoom first)', 'level');
    })();
function focusExit(draft: MapCommandDraft, level: string | undefined, exit: ReturnType<typeof exitOf>) {
    draft.focus?.(level, exit.kind === 'point' ? {type: 'extraction-point', id: extractionPointId, roomId: exit.roomId} : {type: 'room', id: exit.roomId});
}
const extractionSetRadius: MapCommand = {
    id: 'extraction.setRadius',
    workshop: 'map',
    summary: 'Set the extraction scan radius in metres; omitted = the scan preset circle.',
    params: z.strictObject({
        level: levelParam,
        radius: z
            .number()
            .refine(extractionRadiusValid, 'Above 0, and its square must fit a Single (the game stores both)')
            .describe('Metres; omitted = preset')
            .optional()
    }),
    example: {radius: 5},
    run: (draft, args: {level?: string; radius?: number}) => {
        const exit = exitOf(levelOf(draft, args.level));
        if (args.radius === undefined) delete exit.radius;
        else if (extractionRadiusValid(args.radius)) exit.radius = args.radius;
        else throw new CommandFailure('BAD_ARGS', 'radius is not a valid scan radius', 'radius');
        focusExit(draft, args.level, exit);
    }
};
const extractionSetColors: MapCommand = {
    id: 'extraction.setColors',
    workshop: 'map',
    summary: 'Set the extraction scan colours ({mode 1-6, color [r,g,b,a]} rows); omitted = the preset colours.',
    params: z.strictObject({
        level: levelParam,
        colors: z
            .array(
                z
                    .strictObject({
                        mode: z.number().int().min(1).max(6).describe('Scan state the colour is for (1-6); each mode at most once'),
                        color: z.array(z.number().describe('Channel')).min(4).max(4).describe('[r,g,b,a], 1 = full channel')
                    })
                    .describe('One colour row')
            )
            .max(6)
            .describe('Scan colour rows; omitted or [] = the preset colours')
            .optional()
    }),
    example: {},
    run: (draft, args: {level?: string; colors?: unknown}) => {
        const exit = exitOf(levelOf(draft, args.level));
        if (args.colors === undefined || (Array.isArray(args.colors) && !args.colors.length)) delete exit.colors;
        else if (scanColorsValid(args.colors)) exit.colors = args.colors;
        else throw new CommandFailure('BAD_ARGS', 'colors is not a valid scan colour list', 'colors');
        focusExit(draft, args.level, exit);
    }
};
const extractionUseRoom: MapCommand = {
    id: 'extraction.useRoom',
    workshop: 'map',
    summary: "Extract at the room's own vanilla exit; only a vanilla exit room (its geomorph carries the native exit) qualifies.",
    params: z.strictObject({level: levelParam, room: z.string().describe('Room id of a vanilla exit room')}),
    example: {room: '<room id>'},
    run: (draft, args: {level?: string; room: string}) => {
        const project = levelOf(draft, args.level),
            room = roomOf(project, args.room);
        if (!nativeExitRooms(project).includes(room)) throw new CommandFailure('FAILED', t('mapExtraction.roomNoNativeExit', {room: room.name}), 'room');
        setRoomExtraction(project, room.id);
        draft.focus?.(args.level, {type: 'room', id: room.id});
    }
};
const extractionUseElevator: MapCommand = {
    id: 'extraction.useElevator',
    workshop: 'map',
    summary: 'Extract at the start elevator instead of a point in a room.',
    params: z.strictObject({level: levelParam}),
    example: {},
    run: (draft, args: {level?: string}) => {
        const project = levelOf(draft, args.level);
        project.extraction = elevatorExtraction();
        if (project.entryRoomId) draft.focus?.(args.level, {type: 'room', id: project.entryRoomId});
    }
};

// ---- 生成选项 ----
const generationScopes = ['rooms', 'zones', 'dimensions', 'connections'] as const;
const generationSet: MapCommand = {
    id: 'generation.set',
    workshop: 'map',
    summary:
        'Change the generation options of one room, zone, dimension ("main" or dimension id) or room connection. Only the given fields change; clear takes fields back to native generation; with neither, everything of the target goes back to native. Returns its options.',
    params: z.strictObject({
        level: levelParam,
        scope: z.enum(generationScopes).describe('What the options apply to'),
        target: z.string().describe('Room, zone or dimension id'),
        options: generationOptionsParam,
        clear: z.array(z.string().describe('A field of options')).describe('Fields to take back to native generation').optional()
    }),
    example: {scope: 'zones', target: '<zone id>'},
    run: (draft, args: {level?: string; scope: (typeof generationScopes)[number]; target: string; options?: Record<string, unknown>; clear?: string[]}) => {
        const project = levelOf(draft, args.level);
        if (args.scope === 'rooms' || args.scope === 'connections') roomOf(project, args.target, 'target');
        else if (args.scope === 'zones') zoneOf(project, args.target, 'target');
        else if (args.target !== generationDimensionKey(null) && !project.native?.dimensions.some(row => row.id === args.target))
            throw notFound('Dimension ' + args.target, 'target');
        const current = project.generation?.[args.scope]?.[args.target] as Record<string, unknown> | undefined,
            kept = args.options || args.clear ? Object.fromEntries(Object.entries(current ?? {}).filter(([key]) => !args.clear?.includes(key))) : {};
        setGenerationOptions(project, args.scope, args.target, {...kept, ...args.options});
        if (args.scope !== 'dimensions') draft.focus?.(args.level, {type: args.scope === 'zones' ? 'zone' : 'room', id: args.target});
        return {options: project.generation?.[args.scope]?.[args.target] ?? null};
    }
};
/** 写一个对象的生成选项：空值去掉，整份经模式校验；改完没有任何选项时整块去掉。 */
export function setGenerationOptions(project: MapProject, scope: (typeof generationScopes)[number], target: string, options: object | undefined): void {
    const next = clean({
        ...project.generation,
        [scope]: {...project.generation?.[scope], [target]: options && Object.keys(options).length ? options : undefined}
    }) as Record<string, Record<string, unknown>>;
    for (const key of generationScopes) if (next[key] && !Object.keys(next[key]!).length) delete next[key];
    const parsed = mapGenerationOptionsSchema.safeParse(next);
    if (!parsed.success)
        throw new CommandFailure('BAD_ARGS', parsed.error.issues.map(issue => issue.path.join('.') + ': ' + issue.message).join('; '), 'options');
    if (Object.keys(next).length) project.generation = next as MapGenerationOptions;
    else delete project.generation;
}
/** 不再固定一间房的格位：它的转向、高度与各块种子记进生成选项，格位由生成规则推。 */
export function releaseRoomTile(project: MapProject, roomId: string): void {
    const target = project.rooms.find(row => row.id === roomId);
    if (!target?.tile) return;
    const options = (project.generation ??= {}),
        value = ((options.rooms ??= {})[roomId] ??= {});
    value.rotation ??= {mode: 'absolute', yaw: target.tile.rotation};
    value.height ??= target.tile.altitude;
    value.areaSeeds ??= target.tile.areaSeeds?.map(value => ({mode: 'fixed', type: 'uint32', value}));
    project.generation = clean(options) as MapGenerationOptions;
    delete target.tile;
}
const roomSetPosition: MapCommand = {
    id: 'room.setPosition',
    workshop: 'map',
    summary:
        "Pin a room to an exact spot of the level (the generation options' fixed position), or release it so the generator finds its place. Only this room moves, its connections are not re-fitted: forge.check says when a doorway no longer meets. To move a room to another exit with the rooms behind it use room_reattach; for its height room_setAltitude.",
    params: z.strictObject({
        level: levelParam,
        room: z.string().describe('Room id'),
        x: z.number().describe('East-west position of the room origin in metres (level/rooms at)').optional(),
        z: z.number().describe('North-south position in metres').optional(),
        rotation: z.number().describe('Degrees around the vertical axis; most doorways only meet at multiples of 90').optional(),
        release: z.literal(true).describe('Take the fixed position off').optional()
    }),
    example: {room: '<room id>', x: 64, z: 128},
    run: (draft, args: {level?: string; room: string; x?: number; z?: number; rotation?: number; release?: true}, env) => {
        const project = levelOf(draft, args.level),
            room = roomOf(project, args.room);
        if (args.release) {
            if (args.x !== undefined || args.z !== undefined || args.rotation !== undefined)
                throw new CommandFailure('BAD_ARGS', 'release does not go with a position', 'release');
            releaseRoomTile(project, room.id);
        } else {
            const tile = room.tile ?? withResolvedPlacements(project, env.profileOf).rooms.find(row => row.id === room.id)?.tile ?? {x: 0, z: 0, rotation: 0},
                [x, , z] = roomRoot(tile);
            room.tile = deepCopyForgeJson(tileAt(args.x ?? x, args.z ?? z, args.rotation ?? tile.rotation, tile));
        }
        draft.focus?.(args.level, {type: 'room', id: room.id, roomId: room.id});
        if (!room.tile) return {fixed: false};
        const [x, y, z] = roomRoot(room.tile);
        return {fixed: true, at: [x, y, z], rotation: room.tile.rotation};
    }
};
// ---- 平衡假设 ----
interface BalanceArgs {
    level?: string;
    accuracy?: number;
    distance?: number;
    players?: number;
    meleeShare?: number;
    sentryShare?: number;
    specialShare?: number;
    zones?: {zone: string; melee: number | null}[];
    hits?: {enemy: string; part: string; share: number}[];
}
const shareParam = z.number().min(0).max(1);
const balanceSet: MapCommand = {
    id: 'balance.set',
    workshop: 'map',
    summary:
        'Change what the ammo estimate (map_read "balance") assumes about how the team plays, as the balance page does. It only changes the estimate, nothing in the game. Shares are 0 to 1.',
    params: z.strictObject({
        level: levelParam,
        accuracy: shareParam.describe('Share of bullets that hit').optional(),
        distance: z.number().min(0).max(1000).describe('Fighting distance in metres').optional(),
        players: z.number().int().min(1).max(4).describe('Players').optional(),
        meleeShare: shareParam.describe('Share of kills by melee, which cost no ammo').optional(),
        sentryShare: shareParam.describe('Share of kills by sentries (tool ammo)').optional(),
        specialShare: shareParam.describe('Share of the shot kills made with the special weapon').optional(),
        zones: z
            .array(z.strictObject({zone: z.string().describe('Zone id'), melee: shareParam.nullable().describe('Melee share there; null = the level value')}))
            .describe('Zones with a melee share of their own')
            .optional(),
        hits: z
            .array(
                z.strictObject({
                    enemy: z.string().describe('Enemy key (map_read "balance" assumptions.hitShares)'),
                    part: z.string().describe('Body part id listed there'),
                    share: shareParam.describe('Share of the hits that land there; the other parts share the rest as they did')
                })
            )
            .describe('Where the bullets that hit land')
            .optional()
    }),
    example: {accuracy: 0.6, meleeShare: 0.5},
    run: (draft, args: BalanceArgs) => {
        const project = levelOf(draft, args.level),
            {level: _level, zones, hits, ...given} = args,
            next = {...deepCopyForgeJson(balanceAssumptions(project.balance)), ...given};
        for (const [index, row] of (zones ?? []).entries()) {
            zoneOf(project, row.zone, `zones[${index}].zone`);
            if (row.melee === null) delete next.zoneMeleeShare[row.zone];
            else next.zoneMeleeShare[row.zone] = row.melee;
        }
        for (const [index, row] of (hits ?? []).entries()) {
            const parts = next.hitShares[row.enemy];
            if (!parts || !Object.hasOwn(parts, row.part)) throw notFound(`Body part ${row.part} of ${row.enemy}`, `hits[${index}]`);
            try {
                next.hitShares[row.enemy] = changePartShare(parts, row.part, row.share);
            } catch (error) {
                throw new CommandFailure('BAD_ARGS', errorMessage(error), `hits[${index}].share`);
            }
        }
        project.balance = next;
        const {hitShares: _hits, ...rest} = next;
        return rest;
    }
};
export function clean(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(clean);
    if (value && typeof value === 'object')
        return Object.fromEntries(
            Object.entries(value)
                .filter(([, v]) => v !== undefined)
                .map(([k, v]) => [k, clean(v)])
        );
    return value;
}

export const contentCommands: readonly MapCommand[] = [
    objectiveSetType,
    objectiveSetPlacements,
    terminalAdd,
    terminalPlace,
    terminalRemove,
    enemyAddRule,
    enemyUseWork,
    enemyRemoveRule,
    enemyPlace,
    enemyMove,
    enemyRemove,
    keyAdd,
    keySet,
    keyPlace,
    keyRemove,
    requirementMove,
    itemAdd,
    itemMove,
    itemRemove,
    extractionMove,
    extractionSetArea,
    extractionSetRadius,
    extractionSetColors,
    extractionUseRoom,
    extractionUseElevator,
    generationSet,
    roomSetPosition,
    balanceSet,
    ...waveCommands
];
