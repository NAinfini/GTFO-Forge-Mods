import {z} from 'zod';
import {CommandFailure} from '../../lib/page-commands.ts';
import {nativeNumber, nativeObjects} from '../map-native-values.ts';
import {enemyRuleId, enemyRuleMaximumCount, itemRuleId, mapEnemyRules, moveZoneEnemies, setEnemyRuleAttached, setItemRuleAttached} from '../map-spawn-rules.ts';
import {systemObjectSelection} from '../map-selection.ts';
import {mapConsumables, type MapConsumable} from '../map-consumables.ts';
import {ensureRundownEquipmentReference} from '../../rundown-equipment-reference.ts';
import type {NativeGameData} from '../map-native-types.ts';
import type {MapProject, NativeBlock} from '../map-types.ts';
import type {ModelAttachmentSource} from '../../model-assembly.ts';
import {chooseZoneLightPreset, setZoneDark, setZoneLight, zoneLightChoice} from '../map-zone-light.ts';
import {nativeLightMaximum} from '../map-global-light.ts';
import {generationRooms} from '../map-room-layout.ts';
import {placementWeights, setZoneStaticCount, zonePlacementModes, zoneStaticCount} from '../map-field-settings.ts';
import {distributionRowId, isMissionItem, randomItemRows, setRandomItem, setRandomSupply, supplyItems} from '../map-spawn-lists.ts';
import {addRandomBulkheadKey, fixedItemCatalog, moveRandomBulkheadKey, removeRandomBulkheadKey} from '../map-fixed-placement.ts';
import {
    createPlacedModelRule,
    makePlacedModelRuleId,
    placedModelRuleMaximumCount,
    removePlacedModelRule,
    setPlacedModelRuleCount,
    setPlacedModelRuleInteraction
} from '../map-placed-model-rules.ts';
import {defaultInteractionPrompt} from '../map-authoring-language.ts';
import {enemyGroupTypes, setZoneEnemyPopulation, zoneEnemyPopulationRows, zoneRowGroupTypes} from '../map-zone-population.ts';
import {
    createSystemObject,
    elevatorCargoMode,
    levelSystemObject,
    mapSystemObjectScope,
    setElevatorCargoMode,
    setSystemObjectMode,
    setSystemValue,
    type MapSystemObject,
    type SystemValue
} from '../map-system-objects.ts';
import {
    confirmParam,
    levelOf,
    levelParam,
    notFound,
    replaceWithParam,
    requireConfirmation,
    ruleRoleParam,
    zoneOf,
    type MapCommand
} from './map-command-context.ts';
import {objectDeleteImpact, removeMapObject} from '../map-object-delete.ts';
import {editLook, lookParam} from './map-look-params.ts';
import type {LookArgs} from '../../enemy/commands/enemy-look-commands.ts';
import {t} from '../../../shared/i18n/i18n.ts';

/** 区域的灯光、环境、随机物资、随机模型规则、敌人种群、随机敌人规则与系统对象：与区域属性页、放置面板和系统对象面板同一批函数
 *  （`map-zone-light.ts`、`map-field-settings.ts`、`map-spawn-lists.ts`、`map-fixed-placement.ts`、`map-placed-model-rules.ts`、
 *  `map-zone-population.ts`、`map-system-objects.ts`）。 */

const zoneParam = z.string().describe('Zone id');
const zoneArgs = <T extends z.ZodRawShape>(shape: T) => z.strictObject({level: levelParam, zone: zoneParam, ...shape});
const failed = (path: string) => (error: unknown) => {
    throw new CommandFailure('FAILED', error instanceof Error ? error.message : String(error), path);
};
function attempt<T>(path: string, work: () => T): T {
    try {
        return work();
    } catch (error) {
        if (error instanceof CommandFailure) throw error;
        return failed(path)(error);
    }
}

// ---- 灯光 ----
const lightRow = z
    .strictObject({
        Category: z.number().int().describe('Light category 0 to 6'),
        On: z.boolean(),
        Chance: z.number().describe('0 to 1'),
        ChanceBroken: z.number().describe('0 to 1'),
        Weight: z.number().min(0),
        IntensityMul: z.number().min(0),
        Color: z.strictObject({r: z.number(), g: z.number(), b: z.number(), a: z.number()})
    })
    .describe('One LightCategorySettings entry; fields the game has beyond these are kept from the entry at the same place');
const zoneSetLight: MapCommand = {
    id: 'zone.setLight',
    workshop: 'map',
    summary:
        "Set a zone's lights (the zone's Lighting section): preset picks a vanilla LightSettings block (0 = the template room's own light) and drops any tuning; tune copies the categories of the current block into the zone so they can be changed (read them back at level/zones/<n>/light); rows writes the tuned categories (the whole list); dark switches all its lights off (intensity 0 on the current block) or back on. Applied in that order.",
    params: zoneArgs({
        preset: z.number().int().min(0).describe('LightSettings block id; 0 = the template light').optional(),
        tune: z.boolean().describe('Start tuning from the current block').optional(),
        rows: z.array(lightRow).min(1).describe('The whole tuned category list (after tune, or on a zone already tuned)').optional(),
        dark: z.boolean().describe('true = lights off, false = back to the block').optional()
    }),
    example: {zone: '<zone id>', preset: 12},
    prepare: (_args, env) => env.gameData(),
    run: (draft, args: {level?: string; zone: string; preset?: number; tune?: boolean; rows?: NativeBlock[]; dark?: boolean}, _env, data: NativeGameData) => {
        const project = levelOf(draft, args.level),
            zone = zoneOf(project, args.zone),
            blocks = data.LightSettings?.Blocks ?? [];
        if (args.preset !== undefined) {
            if (args.preset && !blocks.some(row => row.persistentID === args.preset)) throw notFound('LightSettings block ' + args.preset, 'preset');
            chooseZoneLightPreset(project, args.zone, args.preset);
        }
        if (args.tune) {
            const base = zoneLightChoice(zone, data, generationRooms(project, zone.id)[0]?.sourcePrefab);
            if (!base) throw new CommandFailure('FAILED', 'The zone has no light block to tune from; pick a preset first', 'tune');
            attempt('tune', () =>
                setZoneLight(project, args.zone, {base, rows: nativeObjects(blocks.find(row => row.persistentID === base)?.LightCategorySettings)})
            );
        }
        if (args.rows) {
            const base = zone.light?.base ?? zoneLightChoice(zone, data, generationRooms(project, zone.id)[0]?.sourcePrefab);
            if (!base) throw new CommandFailure('FAILED', 'The zone has no light block to tune from; pick a preset first', 'rows');
            const before = zone.light?.rows ?? nativeObjects(blocks.find(row => row.persistentID === base)?.LightCategorySettings);
            attempt('rows', () =>
                setZoneLight(project, args.zone, {base, rows: args.rows!.map((row, index) => ({...JSON.parse(JSON.stringify(before[index] ?? {})), ...row}))})
            );
        }
        if (args.dark !== undefined) setZoneDark(project, args.zone, args.dark, blocks);
        draft.focus?.(args.level, {type: 'zone', id: zone.id});
        return {preset: zoneLightChoice(zone, data, generationRooms(project, zone.id)[0]?.sourcePrefab), tuned: !!zone.light};
    }
};
const zoneSetGlobalLight: MapCommand = {
    id: 'zone.setGlobalLight',
    workshop: 'map',
    summary:
        "Override the level's global light in one zone (the zone's Global light override): brightness and color each override it, null removes that override. Read back at level/zones/<n>/globalLight.",
    params: zoneArgs({
        brightness: z.number().min(0).max(nativeLightMaximum).nullable().describe('Brightness; null = no override').optional(),
        color: z
            .string()
            .regex(/^#[0-9a-fA-F]{6}$/)
            .nullable()
            .describe('#rrggbb; null = no override')
            .optional()
    }),
    example: {zone: '<zone id>', brightness: 0.05},
    run: (draft, args: {level?: string; zone: string; brightness?: number | null; color?: string | null}) => {
        const zone = zoneOf(levelOf(draft, args.level), args.zone),
            next = {...zone.globalLight};
        if (args.brightness !== undefined) {
            if (args.brightness === null) delete next.brightness;
            else next.brightness = args.brightness;
        }
        if (args.color !== undefined) {
            if (args.color === null) delete next.color;
            else next.color = args.color.toLowerCase();
        }
        if (next.brightness === undefined && next.color === undefined) delete zone.globalLight;
        else zone.globalLight = next;
        draft.focus?.(args.level, {type: 'zone', id: zone.id});
        return {globalLight: zone.globalLight ?? null};
    }
};

// ---- 环境 ----
type ZonePlacementMode = (typeof zonePlacementModes)[number];
const zoneSetEnvironment: MapCommand = {
    id: 'zone.setEnvironment',
    workshop: 'map',
    summary:
        "Set a zone's environment (the zone's Environment section): spawns sets how many of a static spawn the zone gets (id 1 infection spitters, 3 egg sacks, 9 parasites; 0 removes them); stations replaces the disinfection stations, one entry per station: where in the zone it goes (any, start, middle or end), or {position, areaSeed, markerSeed} to also set its area and marker seed offsets; corpses sets how many corpses lie in the zone. Other numbers are settings (map_fields).",
    params: zoneArgs({
        spawns: z
            .array(z.strictObject({id: z.literal([1, 3, 9]).describe('1 spitters, 3 egg sacks, 9 parasites'), count: z.number().int().min(0).max(2147483647)}))
            .max(3)
            .describe('Counts to set')
            .optional(),
        stations: z
            .array(
                z.union([
                    z.enum(zonePlacementModes),
                    z.strictObject({
                        position: z.enum(zonePlacementModes),
                        areaSeed: z.number().int().min(-2147483648).max(2147483647).describe('AreaSeedOffset').optional(),
                        markerSeed: z.number().int().min(-2147483648).max(2147483647).describe('MarkerSeedOffset').optional()
                    })
                ])
            )
            .describe('Every disinfection station of the zone, in order')
            .optional(),
        corpses: z.number().int().min(0).max(2147483647).describe('CorpsesInZone').optional()
    }),
    example: {zone: '<zone id>', spawns: [{id: 1, count: 3}], stations: ['end']},
    prepare: (_args, env) => env.gameData(),
    run: (
        draft,
        args: {
            level?: string;
            zone: string;
            spawns?: {id: number; count: number}[];
            stations?: (ZonePlacementMode | {position: ZonePlacementMode; areaSeed?: number; markerSeed?: number})[];
            corpses?: number;
        },
        _env,
        data: NativeGameData
    ) => {
        const zone = zoneOf(levelOf(draft, args.level), args.zone);
        for (const [index, row] of (args.spawns ?? []).entries()) attempt('spawns[' + index + ']', () => setZoneStaticCount(zone, row.id, row.count, data));
        if (args.stations) {
            const before = nativeObjects(zone.nativeFields.DisinfectionStationPlacements);
            zone.nativeFields.DisinfectionStationPlacements = args.stations.map((row, index) => {
                const station = typeof row === 'string' ? {position: row} : row;
                return {
                    ...(before[index] ?? {AreaSeedOffset: 0, MarkerSeedOffset: 0}),
                    PlacementWeights: placementWeights(station.position),
                    ...(station.areaSeed !== undefined ? {AreaSeedOffset: station.areaSeed} : {}),
                    ...(station.markerSeed !== undefined ? {MarkerSeedOffset: station.markerSeed} : {})
                };
            });
        }
        if (args.corpses !== undefined) zone.nativeFields.CorpsesInZone = args.corpses;
        draft.focus?.(args.level, {type: 'zone', id: zone.id});
        return {
            spawns: [1, 3, 9].map(id => ({id, count: zoneStaticCount(zone, id)})),
            stations: nativeObjects(zone.nativeFields.DisinfectionStationPlacements),
            corpses: nativeNumber(zone.nativeFields.CorpsesInZone) ?? 0
        };
    }
};

// ---- 随机物资 ----
const zoneSetItemRuleAttached: MapCommand = {
    id: 'zone.setItemRuleAttached',
    workshop: 'map',
    summary:
        "Choose how many of a zone's random big pickups of one item carry the level object behaviors are mounted on, as the zone panel's random item rule does (the rest are plain pickups). A rule whose zone draws other big pickups too can only attach to all. Read back at level/randomRuleAttached.",
    params: zoneArgs({item: z.number().int().min(1).describe('Big pickup item id'), attached: z.number().int().min(0).describe('How many carry it')}),
    example: {zone: '<zone id>', item: 131, attached: 1},
    run: (draft, args: {level?: string; zone: string; item: number; attached: number}) => {
        const project = levelOf(draft, args.level),
            zone = zoneOf(project, args.zone),
            id = itemRuleId(zone.id, args.item);
        if (!id) throw new CommandFailure('BAD_ARGS', 'This zone id cannot name a rule', 'zone');
        attempt('attached', () => setItemRuleAttached(project, id, args.attached));
        draft.focus?.(args.level, {type: 'random-item', id: distributionRowId('BigPickupDistribution', args.item), zoneId: zone.id});
        return {rule: id, attached: project.randomRuleAttached?.[id] ?? null};
    }
};
const groupTypeWords = (types: Iterable<number>) => [...types].map(type => type + ' ' + enemyGroupTypes[type]).join(', '),
    rowGroupTypes = groupTypeWords(zoneRowGroupTypes),
    groupTypeParam = z
        .number()
        .int()
        .describe(
            'EnemyGroup type (eEnemyGroupType): ' + groupTypeWords(enemyGroupTypes.keys()) + '. Zone rows take only ' + [...zoneRowGroupTypes].join(', ')
        );
const zoneSetEnemyRuleAttached: MapCommand = {
    id: 'zone.setEnemyRuleAttached',
    workshop: 'map',
    summary:
        "Choose how many enemies of one of a zone's random enemy rows (zone_setPopulation: a group type and difficulty) carry the behaviors mounted on that row: count says how many the row is taken to spawn, attached how many of them carry them. null for both = every one it spawns does. Returns the rule's id, the target behavior_mount takes with category enemy-rule.",
    params: zoneArgs({
        groupType: groupTypeParam,
        difficulty: z.number().int().min(0).describe('EnemyGroup difficulty of the row'),
        count: z.number().int().min(1).max(enemyRuleMaximumCount).nullable().describe('How many the row spawns; null = not limited'),
        attached: z.number().int().min(0).nullable().describe('How many of them carry the behaviors; at most count, null with count null')
    }),
    example: {zone: '<zone id>', groupType: 0, difficulty: 0, count: 6, attached: 2},
    run: (draft, args: {level?: string; zone: string; groupType: number; difficulty: number; count: number | null; attached: number | null}) => {
        const project = levelOf(draft, args.level),
            zone = zoneOf(project, args.zone),
            id = enemyRuleId(zone.id, args.groupType, args.difficulty),
            rule = mapEnemyRules(project).find(row => row.id === id);
        if (!rule) {
            const rows = mapEnemyRules(project).filter(row => row.zoneId === zone.id);
            throw new CommandFailure(
                'NOT_FOUND',
                'This zone has no random enemy row of that group type and difficulty; it has ' +
                    (rows.map(row => `groupType ${row.groupType} difficulty ${row.difficulty}`).join(', ') || 'none (zone_setPopulation adds them)'),
                'groupType'
            );
        }
        if ((args.count === null) !== (args.attached === null))
            throw new CommandFailure('BAD_ARGS', 'Give count and attached together, or null for both', 'attached');
        attempt('attached', () => setEnemyRuleAttached(project, rule.id, args.count === null ? null : {count: args.count, attached: args.attached!}));
        draft.focus?.(args.level, {type: 'enemy-rule', id: rule.id, zoneId: zone.id});
        return {rule: rule.id, count: args.count, attached: args.attached};
    }
};
const zoneSetRespawnExcluded: MapCommand = {
    id: 'zone.setRespawnExcluded',
    workshop: 'map',
    summary:
        "Choose which enemies do not come back in a zone whose enemies respawn (the zone's enemy respawning switch and its numbers are settings map_fields finds). The list replaces the old one; empty = all come back.",
    params: zoneArgs({
        enemies: z.array(z.number().int().min(1).describe('Enemy data block id (site_catalog kind enemies)')).describe('Enemies that stay dead')
    }),
    example: {zone: '<zone id>', enemies: [20]},
    prepare: (_args, env) => env.gameData(),
    run: (draft, args: {level?: string; zone: string; enemies: number[]}, _env, data: NativeGameData) => {
        const project = levelOf(draft, args.level),
            zone = zoneOf(project, args.zone);
        const known = new Set(
            [...(data.Enemy?.Blocks ?? []), ...(project.native?.blocks ?? []).filter(row => row.type === 'Enemy').map(row => row.fields)].map(
                row => row.persistentID
            )
        );
        args.enemies.forEach((id, index) => {
            if (!known.has(id)) throw notFound('Enemy ' + id, `enemies[${index}]`);
        });
        zone.nativeFields.EnemyRespawnExcludeList = [...new Set(args.enemies)];
        draft.focus?.(args.level, {type: 'zone', id: zone.id});
        return {respawning: zone.nativeFields.EnemyRespawning === true, excluded: zone.nativeFields.EnemyRespawnExcludeList};
    }
};
const zoneSetRandomItem: MapCommand = {
    id: 'zone.setRandomItem',
    workshop: 'map',
    summary: `Set a random pickup of a zone (the zone's random supplies and items, as the place panel adds them): for ammo, medipacks, tool refills and disinfection (items ${supplyItems.map(row => row.itemId).join(', ')}) amount is the total uses spread over the zone; for any other item amount is its weight in the zone's random draw and total how many draws the zone makes for its kind (consumables or big pickups; omitted keeps it, or 1 more when the item is new). amount 0 removes it. work (instead of item) takes one of your own consumables (catalog/equipment, kind consumable) and adds it to the rundown's equipment. Returns the zone's random rows.`,
    params: zoneArgs({
        item: z.number().int().min(1).describe('Item id (catalog/items)').optional(),
        work: z.string().describe('Your own consumable: its catalog/equipment key').optional(),
        amount: z.number().min(0).describe('Supply: total uses; other items: weight; 0 removes'),
        total: z.number().int().min(0).max(2147483647).describe('Other items: draws of its kind in the zone').optional()
    }),
    example: {zone: '<zone id>', item: 102, amount: 10},
    prepare: async (args: {work?: string}, env) => {
        const data = await env.gameData();
        if (args.work === undefined) return {data, consumable: undefined};
        const work = (await env.equipmentWorks()).find(row => row.key === args.work && row.kind === 'consumable');
        if (!work) throw notFound('Consumable work ' + args.work + ' (read catalog/equipment)', 'work');
        const consumable = mapConsumables([work.item], data)[0];
        if (!consumable) throw new CommandFailure('FAILED', 'This consumable cannot be placed (its base item is missing or its id is taken)', 'work');
        return {data, consumable};
    },
    run: (
        draft,
        args: {level?: string; zone: string; item?: number; work?: string; amount: number; total?: number},
        _env,
        {data, consumable}: {data: NativeGameData; consumable: MapConsumable | undefined}
    ) => {
        const project = levelOf(draft, args.level),
            zone = zoneOf(project, args.zone);
        if ((args.item === undefined) === (args.work === undefined)) throw new CommandFailure('BAD_ARGS', 'Give item or work', 'item');
        if (consumable) {
            ensureRundownEquipmentReference(draft.rundown, consumable.item.reference);
            const rows = randomItemRows(project, zone, data),
                current = rows.find(row => row.itemId === consumable.entry.itemId && row.kind === 'distribution'),
                total = args.total ?? (rows.find(row => row.field === 'ConsumableDistribution')?.total ?? 0) + (current ? 0 : 1);
            attempt('amount', () => setRandomItem(project, args.zone, consumable.entry, total, args.amount, data, 'ConsumableDistribution'));
        } else if (supplyItems.some(row => row.itemId === args.item)) {
            if (args.total !== undefined) throw new CommandFailure('BAD_ARGS', 'total does not go with a supply item', 'total');
            attempt('amount', () => setRandomSupply(project, args.zone, args.item!, args.amount, data));
        } else {
            const entry = fixedItemCatalog(data.Item?.Blocks).find(row => row.itemId === args.item);
            if (!entry) throw notFound('Item ' + args.item + ' (read catalog/items)', 'item');
            const rows = randomItemRows(project, zone, data),
                current = rows.find(row => row.itemId === args.item && row.kind === 'distribution');
            const field = current?.field ?? (isMissionItem(entry) ? 'BigPickupDistribution' : 'ConsumableDistribution'),
                total = args.total ?? (rows.find(row => row.field === field)?.total ?? 0) + (current ? 0 : 1);
            attempt('amount', () => setRandomItem(project, args.zone, entry, total, args.amount, data, field));
        }
        const rows = randomItemRows(project, zone, data);
        const item = rows.find(row => row.itemId === (consumable?.entry.itemId ?? args.item) && row.kind !== 'bulkhead-key');
        draft.focus?.(args.level, item ? {type: 'random-item', id: item.id, zoneId: zone.id} : {type: 'zone', id: zone.id});
        return {rows};
    }
};
const bulkheadKeyAdd: MapCommand = {
    id: 'bulkheadKey.add',
    workshop: 'map',
    summary: "Add a random bulkhead key that spawns in a zone (as the place panel's bulkhead key in random spawns); returns its row id.",
    params: zoneArgs({}),
    example: {zone: '<zone id>'},
    run: (draft, args: {level?: string; zone: string}) => {
        const project = levelOf(draft, args.level);
        zoneOf(project, args.zone);
        const id = attempt('zone', () => addRandomBulkheadKey(project, args.zone));
        draft.focus?.(args.level, {type: 'zone', id: args.zone});
        return {id};
    }
};
const bulkheadKeyMove: MapCommand = {
    id: 'bulkheadKey.move',
    workshop: 'map',
    summary: 'Move a random bulkhead key to another zone of a main route layer; returns its new id.',
    params: zoneArgs({id: z.string().describe('Bulkhead key id (bulkheadKey.add returns it; zone_setRandomItem rows list BulkheadKey:<id>)')}),
    example: {zone: '<zone id>', id: '<key id>'},
    run: (draft, args: {level?: string; zone: string; id: string}) => {
        const project = levelOf(draft, args.level);
        zoneOf(project, args.zone);
        const id = attempt('id', () => moveRandomBulkheadKey(project, args.id, args.zone));
        draft.focus?.(args.level, {type: 'zone', id: args.zone});
        return {id};
    }
};
const bulkheadKeyRemove: MapCommand = {
    id: 'bulkheadKey.remove',
    workshop: 'map',
    summary: 'Delete a random bulkhead key.',
    params: z.strictObject({level: levelParam, id: z.string().describe('Bulkhead key id')}),
    example: {id: '<key id>'},
    run: (draft, args: {level?: string; id: string}) => {
        const project = levelOf(draft, args.level);
        attempt('id', () => removeRandomBulkheadKey(project, args.id));
    }
};

// ---- 随机模型规则 ----
const ruleOf = (project: MapProject, id: string) => {
    const rule = project.placedModelRules?.find(row => row.id === id);
    if (!rule) throw notFound('Model rule ' + id, 'id');
    return rule;
};
const ruleCount = z.number().int().min(1).max(placedModelRuleMaximumCount);
const modelRuleAdd: MapCommand = {
    id: 'modelRule.add',
    workshop: 'map',
    summary:
        "Add a random model rule (the place panel's model in random spawns): count copies of a library or saved model (catalog/modelSources) on free model slots of the zones. Returns its id; level/placedModelRules reads it back.",
    params: z.strictObject({
        level: levelParam,
        zones: z.array(zoneParam).min(1).describe('Zones it spawns in'),
        source: z.string().describe('Model id (catalog/modelSources)'),
        name: z.string().describe('Name; omitted = the model name').optional(),
        count: ruleCount.describe('How many; default 1').optional()
    }),
    example: {zones: ['<zone id>'], source: '<model id>', count: 3},
    prepare: async (args: {source: string}, env) => ({
        source: await env.modelSource(args.source),
        name: (await env.modelChoices()).find(row => row.id === args.source)?.name ?? args.source
    }),
    run: (
        draft,
        args: {level?: string; zones: string[]; source: string; name?: string; count?: number},
        _env,
        prepared: {source: ModelAttachmentSource; name: string}
    ) => {
        const project = levelOf(draft, args.level);
        args.zones.forEach((zone, index) => zoneOf(project, zone, 'zones[' + index + ']'));
        const rule = createPlacedModelRule(
            makePlacedModelRuleId(),
            args.name?.trim() || prepared.name,
            [...new Set(args.zones)],
            prepared.source,
            args.count ?? 1
        );
        (project.placedModelRules ??= []).push(rule);
        draft.focus?.(args.level, {type: 'model-rule', id: rule.id, zoneId: rule.zoneIds[0]});
        return {id: rule.id};
    }
};
const modelRuleSet: MapCommand = {
    id: 'modelRule.set',
    workshop: 'map',
    summary:
        'Change a random model rule: name, how many, whether each model it places has an interaction key (behaviors then hear it), and the colour and glow of its models (look).',
    params: z.strictObject({
        level: levelParam,
        id: z.string().describe('Model rule id'),
        name: z.string().describe('New name').optional(),
        count: ruleCount.describe('How many').optional(),
        interaction: z.boolean().describe('Give each model an interaction key').optional(),
        look: lookParam
    }),
    example: {id: '<rule id>', count: 4},
    run: (draft, args: {level?: string; id: string; name?: string; count?: number; interaction?: boolean; look?: LookArgs}) => {
        const project = levelOf(draft, args.level),
            rule = ruleOf(project, args.id);
        if (args.name !== undefined) rule.name = args.name;
        if (args.count !== undefined) setPlacedModelRuleCount(project, args.id, args.count);
        if (args.look) editLook(rule, args.look);
        if (args.interaction !== undefined) setPlacedModelRuleInteraction(project, args.id, args.interaction ? defaultInteractionPrompt() : null);
        draft.focus?.(args.level, {type: 'model-rule', id: rule.id, zoneId: rule.zoneIds[0]});
    }
};
const modelRuleRemove: MapCommand = {
    id: 'modelRule.remove',
    workshop: 'map',
    summary: 'Delete a random model rule.',
    params: z.strictObject({level: levelParam, id: z.string().describe('Model rule id')}),
    example: {id: '<rule id>'},
    run: (draft, args: {level?: string; id: string}) => {
        const project = levelOf(draft, args.level);
        ruleOf(project, args.id);
        removePlacedModelRule(project, args.id);
    }
};

// ---- 敌人种群与随机敌人规则 ----
const zoneSetPopulation: MapCommand = {
    id: 'zone.setPopulation',
    workshop: 'map',
    summary:
        "Replace a zone's native enemy population rows (EnemySpawningInZone, the zone's enemy population panel): each row spawns enemy groups of a group type and difficulty (EnemyGroup Type and Difficulty values, see map_fields EnemyGroup), distributed by mode (0 none, 1 force one, 2 relative to the zone size) with its value. An empty list clears them.",
    params: zoneArgs({
        rows: z
            .array(
                z.strictObject({
                    groupType: groupTypeParam,
                    difficulty: z.number().int().min(0).describe('EnemyGroup difficulty'),
                    distribution: z.number().int().min(0).describe('0 none, 1 force one, 2 relative'),
                    value: z.number().min(0).describe('Relative amount, or the stored value')
                })
            )
            .describe('Every row, in order')
    }),
    example: {zone: '<zone id>', rows: [{groupType: 0, difficulty: 0, distribution: 2, value: 1}]},
    run: (draft, args: {level?: string; zone: string; rows: {groupType: number; difficulty: number; distribution: number; value: number}[]}) => {
        const project = levelOf(draft, args.level),
            zone = zoneOf(project, args.zone);
        args.rows.forEach((row, index) => {
            if (!zoneRowGroupTypes.has(row.groupType))
                throw new CommandFailure(
                    'BAD_ARGS',
                    'groupType ' + row.groupType + ' does not go in a zone row; it is one of ' + rowGroupTypes,
                    'rows[' + index + '].groupType'
                );
        });
        attempt('rows', () =>
            setZoneEnemyPopulation(
                project,
                args.zone,
                args.rows.map(row => ({GroupType: row.groupType, Difficulty: row.difficulty, Distribution: row.distribution, DistributionValue: row.value}))
            )
        );
        draft.focus?.(args.level, {type: 'zone', id: zone.id});
        return {rows: zoneEnemyPopulationRows(zone)};
    }
};
const enemySetZoneRule: MapCommand = {
    id: 'enemy.setZoneRule',
    workshop: 'map',
    summary:
        'Change a random enemy rule in place (the rule panel): family (its type goes back to the family default), type, count, where in the zone (placement, 0 = anywhere), which zone (zone: the rule moves with its companions and behaviors) and the spawn role of an enemy vanilla never places in a zone (role). Companions have their own tools.',
    params: z.strictObject({
        level: levelParam,
        id: z.string().describe('Rule id'),
        zone: zoneParam.describe('Move the rule to this zone').optional(),
        family: z.string().describe('Enemy family id (catalog/enemies)').optional(),
        type: z.string().nullable().describe('Enemy type id (game data block id); null = the family default').optional(),
        count: z.number().int().min(0).max(2147483647).describe('How many').optional(),
        placement: z.number().int().min(0).describe('Where in the zone (map_fields "enemy placement"); 0 = anywhere').optional(),
        role: ruleRoleParam.optional()
    }),
    example: {id: '<rule id>', count: 8},
    run: (
        draft,
        args: {level?: string; id: string; zone?: string; family?: string; type?: string | null; count?: number; placement?: number; role?: number},
        env
    ) => {
        const project = levelOf(draft, args.level),
            rule = project.zones.flatMap(row => row.enemies).find(row => row.id === args.id);
        if (!rule) throw notFound('Enemy rule ' + args.id, 'id');
        if (args.family !== undefined) {
            if (!env.enemyFamilies.includes(args.family)) throw notFound('Enemy family ' + args.family, 'family');
            rule.enemyId = args.family;
            delete rule.typeId;
        }
        if (args.type === null) delete rule.typeId;
        else if (args.type !== undefined) rule.typeId = args.type;
        if (args.count !== undefined) rule.count = args.count;
        if (args.placement !== undefined) {
            if (args.placement === 0) delete rule.placement;
            else rule.placement = args.placement;
        }
        if (args.role !== undefined) rule.role = args.role;
        if (args.zone !== undefined) moveZoneEnemies(project, rule.id, zoneOf(project, args.zone).id);
        const zoneId = project.zones.find(row => row.enemies.some(enemy => enemy.id === args.id))!.id;
        draft.focus?.(args.level, {type: 'enemy-budget', id: rule.id, zoneId});
        return {
            rule: {
                id: rule.id,
                zone: zoneId,
                family: rule.enemyId,
                type: rule.typeId ?? null,
                count: rule.count,
                placement: rule.placement ?? 0,
                role: rule.role ?? null
            }
        };
    }
};

// ---- 系统对象 ----
const systemKinds = ['shuttlebox', 'item-spawn', 'elevator-cargo'] as const;
const systemValueParam = z.union([z.boolean(), z.number(), z.string(), z.array(z.number()), z.array(z.string()), z.null()]);
const valuesParam = z
    .record(z.string(), systemValueParam)
    .describe(
        'Fields by key; null puts one back to its default. shuttlebox: weightStart, weightMiddle, weightEnd, areaSeed, markerSeed; item-spawn resource: packType (Health, AmmoWeapon, AmmoTool, Disinfection), amount, copies; item-spawn force: forceItem (item id), forceCount, forceWeights [start,middle,end]; elevator-cargo: items (item ids, with cargo override)'
    );
function objectOf(project: MapProject, id: string): MapSystemObject {
    const object = project.systemObjects?.find(row => row.id === id);
    if (!object) throw notFound('System object ' + id, 'id');
    return object;
}
function writeValues(object: MapSystemObject, values: Record<string, SystemValue | null> | undefined): void {
    for (const [key, value] of Object.entries(values ?? {})) attempt('values.' + key, () => setSystemValue(object, key, value ?? undefined));
}
const systemObjectAdd: MapCommand = {
    id: 'systemObject.add',
    workshop: 'map',
    summary:
        "Add a system object (place panel, System objects): shuttlebox (a dumbwaiter in zone), item-spawn (a supply rule in zone: mode resource = more resource packs, force = a consumable that always spawns) or elevator-cargo (the level's elevator cargo; one per level, an existing one is returned and changed). Returns its id; level/systemObjects reads it back.",
    params: z.strictObject({
        level: levelParam,
        kind: z.enum(systemKinds).describe('shuttlebox, item-spawn or elevator-cargo'),
        zone: zoneParam.describe('Zone id (shuttlebox, item-spawn)').optional(),
        name: z.string().describe('Name; omitted = the kind and a number').optional(),
        mode: z.enum(['resource', 'force']).describe('item-spawn: which rule; default resource').optional(),
        cargo: z.enum(['vanilla', 'disabled', 'override']).describe('elevator-cargo: keep, empty, or replace with items').optional(),
        values: valuesParam.optional()
    }),
    example: {kind: 'item-spawn', zone: '<zone id>', mode: 'force', values: {forceItem: 102, forceCount: 2}},
    run: (
        draft,
        args: {
            level?: string;
            kind: (typeof systemKinds)[number];
            zone?: string;
            name?: string;
            mode?: 'resource' | 'force';
            cargo?: 'vanilla' | 'disabled' | 'override';
            values?: Record<string, SystemValue | null>;
        }
    ) => {
        const project = levelOf(draft, args.level),
            scope = mapSystemObjectScope[args.kind];
        if (args.mode !== undefined && args.kind !== 'item-spawn') throw new CommandFailure('BAD_ARGS', 'mode goes with item-spawn', 'mode');
        if (args.cargo !== undefined && args.kind !== 'elevator-cargo') throw new CommandFailure('BAD_ARGS', 'cargo goes with elevator-cargo', 'cargo');
        if (scope === 'zone') {
            if (!args.zone) throw new CommandFailure('BAD_ARGS', 'zone is required for ' + args.kind, 'zone');
            zoneOf(project, args.zone);
        } else if (args.zone !== undefined) throw new CommandFailure('BAD_ARGS', args.kind + ' belongs to the level, not a zone', 'zone');
        let object = scope === 'level' ? levelSystemObject(project, args.kind) : undefined;
        const existing = !!object;
        if (!object) {
            const count = (project.systemObjects ?? []).filter(row => row.kind === args.kind).length;
            const name = args.name?.trim() || t('mapShell.systemObjects.kinds.' + args.kind) + (scope === 'level' ? '' : ' ' + (count + 1));
            (project.systemObjects ??= []).push(createSystemObject(args.kind, name, {zoneId: args.zone}));
            object = project.systemObjects.at(-1)!;
        } else if (args.name?.trim()) object.name = args.name.trim();
        if (args.mode) setSystemObjectMode(object, args.mode);
        if (args.cargo) setElevatorCargoMode(object, args.cargo);
        writeValues(object, args.values);
        const id = object.id;
        draft.focus?.(args.level, map => systemObjectSelection(map, id));
        return {id, ...(existing ? {existing: true} : {})};
    }
};
const systemObjectSet: MapCommand = {
    id: 'systemObject.set',
    workshop: 'map',
    summary:
        'Change a system object (shuttlebox, item-spawn, elevator-cargo; sentries have sentry_set): name, item-spawn mode, elevator cargo mode and field values.',
    params: z.strictObject({
        level: levelParam,
        id: z.string().describe('System object id'),
        name: z.string().describe('New name').optional(),
        mode: z.enum(['resource', 'force']).describe("item-spawn: which rule (the other rule's values are dropped)").optional(),
        cargo: z.enum(['vanilla', 'disabled', 'override']).describe('elevator-cargo mode').optional(),
        values: valuesParam.optional()
    }),
    example: {id: '<object id>', values: {weightEnd: 2}},
    run: (
        draft,
        args: {
            level?: string;
            id: string;
            name?: string;
            mode?: 'resource' | 'force';
            cargo?: 'vanilla' | 'disabled' | 'override';
            values?: Record<string, SystemValue | null>;
        }
    ) => {
        const object = objectOf(levelOf(draft, args.level), args.id);
        if (args.name !== undefined) object.name = args.name;
        if (args.mode) attempt('mode', () => setSystemObjectMode(object, args.mode!));
        if (args.cargo) {
            if (object.kind !== 'elevator-cargo') throw new CommandFailure('BAD_ARGS', 'cargo goes with elevator-cargo', 'cargo');
            setElevatorCargoMode(object, args.cargo);
        }
        writeValues(object, args.values);
        draft.focus?.(args.level, map => systemObjectSelection(map, args.id));
        return {
            values: object.values,
            ...(object.mode ? {mode: object.mode} : {}),
            ...(object.kind === 'elevator-cargo' ? {cargo: elevatorCargoMode(object)} : {})
        };
    }
};
const systemObjectRemove: MapCommand = {
    id: 'systemObject.remove',
    workshop: 'map',
    summary: 'Delete a system object; when something still uses it the call answers CONFIRM_REQUIRED with the impact list.',
    params: z.strictObject({level: levelParam, id: z.string().describe('System object id'), replaceWith: replaceWithParam, confirm: confirmParam}),
    example: {id: '<object id>'},
    run: (draft, args: {level?: string; id: string; replaceWith?: string; confirm?: string[]}) => {
        const project = levelOf(draft, args.level),
            selection = {type: 'system-object', id: args.id};
        objectOf(project, args.id);
        requireConfirmation(objectDeleteImpact(project, selection, [], args.replaceWith), args.confirm);
        removeMapObject(project, selection, [], args.replaceWith, () => {
            project.systemObjects = (project.systemObjects ?? []).filter(row => row.id !== args.id);
            if (!project.systemObjects.length) delete project.systemObjects;
        });
    }
};

export const zoneContentCommands: readonly MapCommand[] = [
    zoneSetLight,
    zoneSetGlobalLight,
    zoneSetEnvironment,
    zoneSetItemRuleAttached,
    zoneSetEnemyRuleAttached,
    zoneSetRespawnExcluded,
    zoneSetRandomItem,
    bulkheadKeyAdd,
    bulkheadKeyMove,
    bulkheadKeyRemove,
    modelRuleAdd,
    modelRuleSet,
    modelRuleRemove,
    zoneSetPopulation,
    enemySetZoneRule,
    systemObjectAdd,
    systemObjectSet,
    systemObjectRemove
];
