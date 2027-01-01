import {z} from 'zod';
import {t} from '../../../shared/i18n/i18n.ts';
import {CommandFailure} from '../../lib/page-commands.ts';
import {deepCopyForgeJson, errorMessage, isRecord} from '../../json.ts';
import type {MapProject, NativeMapProject} from '../map-types.ts';
import {removeSystemObjectsOf} from '../map-system-objects.ts';
import {removeWithMountedHosts} from '../map-mounts.ts';
import {supplyDistributionTypes, writeZoneDistribution} from '../map-native-supplies.ts';
import {dropDoorEvents, removeDoor} from '../map-door-kind.ts';
import {bulkheadEntranceZoneId, removeBulkheadLayer} from '../map-objective-layers.ts';
import {createNativeDoorKey, removeNativeDoorKey, setNativeDoorCondition, setNativeDoorPower} from '../map-door-rules.ts';
import {doorLockProblems, type MapDoorLockCondition} from '../map-door-locks.ts';
import {
    analyzeSpawnWaveCascade,
    applyZoneRoomCascadeCleanup,
    impactCodes,
    impactLine,
    objectDeleteImpact,
    pruneDeletedZoneNativeRefs,
    replaceDeletedReferences,
    type ImpactLine
} from '../map-object-delete.ts';
import {setZoneNumber, setZoneNumberStart, zoneAliases, zoneNamedTitle, zoneNumberStart} from '../map-zone-alias.ts';
import {authorTagsParam, removeMapRoom} from './map-room-commands.ts';
import {confirmParam, levelOf, levelParam, notFound, replaceWithParam, requireConfirmation, zoneOf, type MapCommand} from './map-command-context.ts';

/** 删除区域：连同下面的子区域、房间（走 `removeMapRoom`）、入口门（走 `removeDoor`，带走它的钥匙和门事件）、
 *  房间里的传送范围、随机补给与敌人规则、区域事件、系统对象、随机模型规则、触手波次、仅属本区的波次以及挂在它们身上的行为挂载一起删；
 *  仍在别处使用的波次把出怪位置改回默认，存活门的钥匙/电池候选区回退父区域，目标/钥匙分布与多条件门锁中指向本区的条目同步移除。
 *  起始区域、含有通往其他层入口的区域以及极其罕见的异界引用仍拒绝并说明原因。 */
export function removeMapZone(project: MapProject, id: string) {
    const zone = project.zones.find(value => value.id === id);
    if (!zone) throw Error(t('authoringMessages.englisherrors.zoneMissing'));
    const zoneIds = zoneTree(project, id);
    const zones = project.zones.filter(row => zoneIds.has(row.id)),
        roomIds = new Set(project.rooms.filter(room => zoneIds.has(room.zoneId)).map(room => room.id));
    const doorIds = new Set(zones.flatMap(row => (row.entryDoorId ? [row.entryDoorId] : [])));
    if (roomIds.has(project.entryRoomId ?? '')) throw Error(t('authoringMessages.mapRoomCommands.zoneStart'));
    if (
        ([1, 2] as const).some(layer => {
            const entrance = bulkheadEntranceZoneId(project, layer);
            return entrance !== null && zoneIds.has(entrance);
        })
    )
        throw Error(t('authoringMessages.mapRoomCommands.zoneLayerEntrance'));
    const deletedItemIds = new Set<string>([
        ...project.rooms.filter(r => roomIds.has(r.id)).flatMap(r => [...r.enemySpawns.map(e => e.id), ...(r.fixedItems ?? []).map(i => i.id)]),
        ...zoneIds,
        ...roomIds,
        ...doorIds
    ]);
    const parentFallback = zone.parentZoneId && !zoneIds.has(zone.parentZoneId) ? zone.parentZoneId : null;
    const wavePlan = analyzeSpawnWaveCascade(project, zoneIds, roomIds, deletedItemIds);
    const titles = new Map<string, string>([
        ...zones.map(row => [row.id, zoneNamedTitle(project, row.id)] as const),
        ...project.rooms.filter(room => roomIds.has(room.id)).map(room => [room.id, zoneNamedTitle(project, room.zoneId)] as const),
        ...zones.flatMap(row => (row.entryDoorId ? [[row.entryDoorId, zoneNamedTitle(project, row.id)] as const] : []))
    ]);
    removeWithMountedHosts(project, () => {
        for (const row of zones) {
            dropDoorEvents(project, row);
            if (row.entryDoorId && project.doors.some(door => door.id === row.entryDoorId)) removeDoor(project, row.entryDoorId);
        }
        for (const roomId of roomIds) removeMapRoom(project, roomId, {cascadeWaves: false});
        project.zones = project.zones.filter(row => !zoneIds.has(row.id));
        // 区域自己的补给分布块随区域走（归属规则同 `writeZoneDistribution`：别的区域共用的留下）。
        if (project.native) for (const row of zones) for (const type of supplyDistributionTypes) writeZoneDistribution(project, row, type, {SpawnData: []});
        if (project.zoneEvents) {
            project.zoneEvents = project.zoneEvents.filter(row => !zoneIds.has(row.zoneId));
            if (!project.zoneEvents.length) delete project.zoneEvents;
        }
        if (project.placedModelRules) {
            project.placedModelRules = project.placedModelRules
                .map(rule => ({...rule, zoneIds: rule.zoneIds.filter(zoneId => !zoneIds.has(zoneId))}))
                .filter(rule => rule.zoneIds.length);
            if (!project.placedModelRules.length) delete project.placedModelRules;
        }
        removeSystemObjectsOf(project, {zoneIds: [...zoneIds], roomIds: [...roomIds]});
        for (const pickup of project.pickups) {
            const had = pickup.candidateZoneIds.length > 0;
            pickup.candidateZoneIds = pickup.candidateZoneIds.filter(zoneId => !zoneIds.has(zoneId));
            if (had && !pickup.candidateZoneIds.length && parentFallback) pickup.candidateZoneIds = [parentFallback];
        }
        for (const door of project.doors) {
            if (door.power) {
                const had = door.power.candidateZoneIds.length > 0;
                door.power.candidateZoneIds = door.power.candidateZoneIds.filter(zoneId => !zoneIds.has(zoneId));
                if (had && !door.power.candidateZoneIds.length && parentFallback) door.power.candidateZoneIds = [parentFallback];
            }
            if (door.locks) {
                door.locks.conditions = door.locks.conditions.filter(
                    condition =>
                        !(condition.kind === 'terminal' && zoneIds.has(condition.zoneId)) &&
                        !(condition.kind === 'generator' && deletedItemIds.has(condition.objectId))
                );
                if (!door.locks.conditions.length) delete door.locks;
            }
        }
        pruneDeletedZoneNativeRefs(project, zoneIds);
        applyZoneRoomCascadeCleanup(project, wavePlan, roomIds, deletedItemIds);
    });
    const places = zoneReferencePlaces(project, titles);
    if (places.length) throw Error(t('authoringMessages.mapRoomCommands.zoneReferenced', {places: places.join('；')}));
    return zone;
}
/** 删完后别处还指着被删区域（或其中的房间、门）的地方，按作者认得的说法列出：「ZONE 3：主层任务目标的放置区域」。
 *  `titles` 是删除前每个被删 id 所在区域的名字。 */
function zoneReferencePlaces(project: MapProject, titles: ReadonlyMap<string, string>): string[] {
    if (!project.native) return [];
    const rows: string[] = [];
    const visit = (value: unknown, path: string, where: (path: string) => string): void => {
        if (typeof value === 'string') {
            if (titles.has(value)) rows.push(titles.get(value) + '：' + where(path));
        } else if (Array.isArray(value)) value.forEach((row, index) => visit(row, path + '.' + index, where));
        else if (isRecord(value)) for (const [key, child] of Object.entries(value)) visit(child, path + '.' + key, where);
    };
    const layer = (path: string) =>
        t(
            path.includes('ThirdLayer')
                ? 'authoringMessages.mapRoomCommands.layerThird'
                : path.includes('SecondaryLayer')
                  ? 'authoringMessages.mapRoomCommands.layerSecond'
                  : 'authoringMessages.mapRoomCommands.layerMain'
        );
    visit(project.native.levelFields, '', path =>
        path.includes('ObjectiveData')
            ? t('authoringMessages.mapRoomCommands.placeObjective', {layer: layer(path)})
            : path.includes('BulkheadKeyPlacements')
              ? t('authoringMessages.mapRoomCommands.placeBulkheadKey', {layer: layer(path)})
              : t('authoringMessages.mapRoomCommands.placeLevel')
    );
    visit(project.native.blocks, '', () => t('authoringMessages.mapRoomCommands.placeLevel'));
    visit(project.native.dimensions, '', () => t('authoringMessages.mapRoomCommands.placeLevel'));
    for (const row of project.zones)
        visit(row.nativeFields, '', () => t('authoringMessages.mapRoomCommands.placeZone', {zone: zoneNamedTitle(project, row.id)}));
    return [...new Set(rows)];
}
function zoneTree(project: MapProject, id: string): Set<string> {
    const zoneIds = new Set([id]);
    for (let grew = true; grew; ) {
        grew = false;
        for (const row of project.zones)
            if (row.parentZoneId && zoneIds.has(row.parentZoneId) && !zoneIds.has(row.id)) {
                zoneIds.add(row.id);
                grew = true;
            }
    }
    return zoneIds;
}
/** 目标层的根区域（隔离门后面那一层）：删它就是删整层。 */
export function bulkheadLayerOf(project: MapProject, zoneId: string): 1 | 2 | null {
    const zone = project.zones.find(row => row.id === zoneId),
        layout = project.native?.layouts.find(row => row.id === zone?.layoutId);
    return layout && (layout.layer === 1 || layout.layer === 2) && !layout.dimensionId && layout.rootZoneId === zoneId ? layout.layer : null;
}
/** 起始区域（树根）留着；其余区域连同里面的东西一起删。 */
export const zoneDeletable = (project: MapProject, zoneId: string): boolean => {
    const zone = project.zones.find(row => row.id === zoneId);
    return !!zone && (!!zone.parentZoneId || bulkheadLayerOf(project, zoneId) !== null);
};
/** 删区域会一起删掉或波及的东西：逐个点名的子区、区域里的房间与房间里的内容，以及指着区域、入口门和其中东西的行为。 */
export function zoneDeleteImpact(project: MapProject, zoneId: string, replaceWith?: string): ImpactLine[] {
    const {selection, ids, rooms} = zoneDeletion(project, zoneId),
        zoneIds = zoneTree(project, zoneId),
        children = project.zones.filter(row => row.id !== zoneId && ids.includes(row.id)).map(row => zoneNamedTitle(project, row.id));
    const droppedRules = (project.placedModelRules ?? []).filter(rule => rule.zoneIds.every(id => zoneIds.has(id))).length;
    const lockDoors = project.doors.filter(
        door =>
            !ids.includes(door.id) &&
            door.locks?.conditions.some(c => (c.kind === 'terminal' && zoneIds.has(c.zoneId)) || (c.kind === 'generator' && ids.includes(c.objectId)))
    ).length;
    const objectivePreview = deepCopyForgeJson({native: project.native, zones: project.zones.filter(z => !zoneIds.has(z.id))}) as MapProject;
    const objectiveCleaned = pruneDeletedZoneNativeRefs(objectivePreview, zoneIds);
    return [
        ...(children.length ? [impactLine('mapAdd.deleteChildZones', {names: children.join('、')})] : []),
        ...(rooms ? [impactLine('mapAdd.deleteZoneRooms', {count: rooms})] : []),
        ...(droppedRules ? [impactLine('mapAdd.deleteZoneRules', {count: droppedRules})] : []),
        ...(objectiveCleaned ? [impactLine('mapAdd.deleteZoneObjectives', {count: objectiveCleaned})] : []),
        ...(lockDoors ? [impactLine('mapAdd.deleteZoneDoorLocks', {count: lockDoors})] : []),
        ...objectDeleteImpact(project, selection, ids, replaceWith)
    ];
}
/** 删区前先在副本上试删：删不掉时返回原因（同 `removeMapZone` 的拒绝），界面不弹确认就直接告诉作者。 */
export function zoneDeleteRefusal(project: MapProject, zoneId: string): string | null {
    const layer = bulkheadLayerOf(project, zoneId),
        copy = deepCopyForgeJson(project);
    try {
        if (layer !== null) removeBulkheadLayer(copy as NativeMapProject, layer);
        else removeMapZone(copy, zoneId);
        return null;
    } catch (error) {
        return errorMessage(error);
    }
}
/** 删掉这几间房后会变成空区、可以顺手一起删的区：区里的房间全在这次删除里，区不是起始区、不是整层的根，也没有子区。 */
export function zonesLeftEmpty(project: MapProject, roomIds: readonly string[]): string[] {
    const ids = new Set(roomIds);
    return project.zones
        .filter(
            zone =>
                !!zone.parentZoneId &&
                bulkheadLayerOf(project, zone.id) === null &&
                !project.zones.some(row => row.parentZoneId === zone.id) &&
                project.rooms.some(room => room.zoneId === zone.id) &&
                project.rooms.every(room => room.zoneId !== zone.id || ids.has(room.id))
        )
        .map(zone => zone.id);
}
/** 删房后接着删空区的命令步：确认清单按删完房的作品算，与 `zone.remove` 在同一批里看到的一致。 */
export function emptyZoneSteps(
    project: MapProject,
    roomIds: readonly string[],
    replaceWith: string | undefined,
    zoneIds: readonly string[]
): {command: string; args: Record<string, unknown>}[] {
    if (!zoneIds.length) return [];
    const after = deepCopyForgeJson(project);
    replaceDeletedReferences(after, {type: 'room', id: roomIds[0]}, roomIds, replaceWith);
    for (const id of roomIds) removeMapRoom(after, id);
    return zoneIds.map(zone => {
        const confirm = impactCodes(zoneDeleteImpact(after, zone));
        // 删不掉的区不在预演里删，由批里的 zone.remove 报出原因，整批不提交。
        if (zoneDeleteRefusal(after, zone) === null) removeMapZone(after, zone);
        return {command: 'zone.remove', args: {zone, confirm}};
    });
}
/** 删区域直接拿走的东西：区域树里的区域、它们的入口门和房间（房间里的内容由 `objectDeleteImpact` 补上），按删房间的写法给出。 */
export function zoneDeletion(project: MapProject, zoneId: string) {
    const zones = zoneTree(project, zoneId),
        rooms = project.rooms.filter(room => zones.has(room.zoneId)).map(room => room.id);
    return {
        selection: rooms.length ? {type: 'room', id: rooms[0]} : {type: 'zone', id: zoneId},
        ids: [...zones, ...project.zones.flatMap(row => (zones.has(row.id) && row.entryDoorId ? [row.entryDoorId] : [])), ...rooms],
        rooms: rooms.length
    };
}

interface ZoneArgs {
    level?: string;
    zone: string;
}
const zoneRename: MapCommand = {
    id: 'zone.rename',
    workshop: 'map',
    summary: 'Name a zone (shown after its zone number); an empty name clears it.',
    params: z.strictObject({level: levelParam, zone: z.string().describe('Zone id'), name: z.string().describe('Name; empty clears')}),
    example: {zone: '<zone id>', name: 'Reactor wing'},
    run: (draft, args: ZoneArgs & {name: string}) => {
        const zone = zoneOf(levelOf(draft, args.level), args.zone),
            value = args.name.trim();
        if (value) zone.name = value;
        else delete zone.name;
        draft.focus?.(args.level, {type: 'zone', id: zone.id});
    }
};
const zoneSetTags: MapCommand = {
    id: 'zone.setTags',
    workshop: 'map',
    summary: "Set a zone's author tags (what the zone is for in this level); level/zones and catalog/objects show and search them.",
    params: z.strictObject({level: levelParam, zone: z.string().describe('Zone id'), tags: authorTagsParam}),
    example: {zone: '<zone id>', tags: ['main route']},
    run: (draft, args: ZoneArgs & {tags: string[]}) => {
        zoneOf(levelOf(draft, args.level), args.zone).tags = [...new Set(args.tags)];
        draft.focus?.(args.level, {type: 'zone', id: args.zone});
    }
};
const zoneSetNumber: MapCommand = {
    id: 'zone.setNumber',
    workshop: 'map',
    summary:
        'Fix the number a zone shows in game (ZONE N on doors, terminals, the HUD and the map). null (or the automatic number) goes back to the automatic number, which follows build order from the layer start.',
    params: z.strictObject({
        level: levelParam,
        zone: z.string().describe('Zone id'),
        number: z.number().int().min(0).nullable().describe('The zone number; null = automatic')
    }),
    example: {zone: '<zone id>', number: 14},
    run: (draft, args: ZoneArgs & {number: number | null}) => {
        const project = levelOf(draft, args.level);
        zoneOf(project, args.zone);
        const before = zoneAliases(project).get(args.zone) ?? null;
        setZoneNumber(project, args.zone, args.number);
        draft.focus?.(args.level, {type: 'zone', id: args.zone});
        return {before, after: zoneAliases(project).get(args.zone) ?? null};
    }
};
const levelSetZoneNumberStart: MapCommand = {
    id: 'level.setZoneNumberStart',
    workshop: 'map',
    summary:
        'Set the number the automatic zone numbers of a layer start at (its first zone; the rest count up in build order). Zones with a fixed number (zone_setNumber) keep it. null = the default, 1.',
    params: z.strictObject({
        level: levelParam,
        layer: z.literal([0, 1, 2]).describe('0 main, 1 secondary, 2 overload. Default 0').optional(),
        start: z.number().int().min(0).nullable().describe('First automatic zone number; null = default')
    }),
    example: {start: 11},
    run: (draft, args: {level?: string; layer?: 0 | 1 | 2; start: number | null}) => {
        const project = levelOf(draft, args.level),
            layer = args.layer ?? 0;
        if (!project.native?.layouts.some(row => row.layer === layer && !row.dimensionId))
            throw new CommandFailure('NOT_FOUND', 'This level has no layer ' + layer, 'args.layer');
        const before = zoneNumberStart(project, layer);
        setZoneNumberStart(project, layer, args.start);
        return {before, after: zoneNumberStart(project, layer)};
    }
};
const zoneRemove: MapCommand = {
    id: 'zone.remove',
    workshop: 'map',
    summary: 'Delete a zone with its child zones, rooms, entry door, keys and rules. A bulkhead layer root deletes the whole layer. The start zone stays.',
    params: z.strictObject({level: levelParam, zone: z.string().describe('Zone id'), replaceWith: replaceWithParam, confirm: confirmParam}),
    example: {zone: '<zone id>'},
    run: (draft, args: ZoneArgs & {replaceWith?: string; confirm?: string[]}) => {
        const project = levelOf(draft, args.level);
        zoneOf(project, args.zone);
        if (!zoneDeletable(project, args.zone)) throw new CommandFailure('FAILED', t('map.zoneKeepOne'), 'zone');
        requireConfirmation(zoneDeleteImpact(project, args.zone, args.replaceWith), args.confirm);
        const layer = bulkheadLayerOf(project, args.zone),
            name = zoneNamedTitle(project, args.zone);
        const {selection, ids} = zoneDeletion(project, args.zone);
        replaceDeletedReferences(project, selection, ids, args.replaceWith);
        if (layer !== null) removeBulkheadLayer(project as NativeMapProject, layer);
        else removeMapZone(project, args.zone);
        return {name};
    }
};
const doorConditions = ['open', 'key', 'powered', 'sealed'] as const;
const doorSetCondition: MapCommand = {
    id: 'door.setCondition',
    workshop: 'map',
    summary: 'Set how a zone door opens: open, key (adds a key card), powered (needs a power cell) or sealed.',
    params: z.strictObject({level: levelParam, door: z.string().describe('Door id'), condition: z.enum(doorConditions).describe('Opening condition')}),
    example: {door: '<door id>', condition: 'key'},
    run: (draft, args: {level?: string; door: string; condition: (typeof doorConditions)[number]}, env) => {
        const project = levelOf(draft, args.level);
        if (!project.doors.some(door => door.id === args.door)) throw notFound('Door ' + args.door, 'door');
        setNativeDoorCondition(project, args.door, [...env.templates], args.condition);
        const door = project.doors.find(row => row.id === args.door)!;
        draft.focus?.(args.level, {type: 'door', id: door.id});
        return {keyId: door.keyId ?? null};
    }
};

const doorRename: MapCommand = {
    id: 'door.rename',
    workshop: 'map',
    summary: 'Rename a zone door.',
    params: z.strictObject({level: levelParam, door: z.string().describe('Door id'), name: z.string().describe('New name')}),
    example: {door: '<door id>', name: 'Lab door'},
    run: (draft, args: {level?: string; door: string; name: string}) => {
        const door = levelOf(draft, args.level).doors.find(row => row.id === args.door);
        if (!door) throw notFound('Door ' + args.door, 'door');
        door.name = args.name;
        draft.focus?.(args.level, {type: 'door', id: door.id});
    }
};
const doorSetPower: MapCommand = {
    id: 'door.setPower',
    workshop: 'map',
    summary: 'Set how many power cells a powered door needs and the zones they may spawn in.',
    params: z.strictObject({
        level: levelParam,
        door: z.string().describe('Door id (the door must be powered; see door.setCondition)'),
        cells: z.number().int().min(0).max(2147483647).describe('Number of cells; 0 clears the spawn zones').optional(),
        zones: z.array(z.string().describe('Zone id')).describe('All zones the cells may spawn in').optional()
    }),
    example: {door: '<door id>', cells: 2},
    run: (draft, args: {level?: string; door: string; cells?: number; zones?: string[]}) => {
        const project = levelOf(draft, args.level),
            door = project.doors.find(row => row.id === args.door);
        if (!door) throw notFound('Door ' + args.door, 'door');
        if (!door.power) throw new CommandFailure('FAILED', 'The door is not powered; use door.setCondition powered first', 'door');
        const power = door.power;
        args.zones?.forEach((zone, index) => zoneOf(project, zone, 'zones[' + index + ']'));
        if (args.cells !== undefined) {
            power.cellCount = args.cells;
            if (!args.cells) power.candidateZoneIds = [];
        }
        if (args.zones && (args.cells === undefined ? power.cellCount : args.cells)) {
            const added = args.zones.filter(zone => !power.candidateZoneIds.includes(zone));
            power.candidateZoneIds = [...new Set(args.zones)];
            for (const zone of added) zoneOf(project, zone).nativeFields.ForceBigPickupsAllocation = true;
        }
        draft.focus?.(args.level, {type: 'door', id: door.id});
    }
};
const doorSetLocks: MapCommand = {
    id: 'door.setLocks',
    workshop: 'map',
    summary:
        'Replace the lock conditions of a zone door (key, power generator or terminal command rows) and how they combine; a key row adds the key card, a lone power row adds power cells.',
    params: z.strictObject({
        level: levelParam,
        door: z.string().describe('Door id'),
        conditions: z
            .array(
                z
                    .strictObject({
                        id: z.string().describe('Row id, unique on this door (any short word)'),
                        kind: z.enum(['key', 'generator', 'terminal']).describe('What opens this lock'),
                        objectId: z.string().describe('generator: the generator object id').optional(),
                        zoneId: z.string().describe('terminal: zone id of the terminal').optional(),
                        terminalIndex: z.number().int().min(0).describe('terminal: index of the terminal in that zone').optional(),
                        command: z.string().describe('terminal: the command the player types').optional()
                    })
                    .describe(
                        'One lock row. key: a key card; generator: a placed power generator (objectId); terminal: a command typed on a terminal (zoneId, terminalIndex, command)'
                    )
            )
            .describe('All condition rows the door should have; [] removes the locks'),
        rule: z.enum(['all', 'any']).describe('all = every row must be met; omitted = keep the current rule (all for a door without locks)').optional()
    }),
    example: {door: '<door id>', conditions: [{id: 'key', kind: 'key'}]},
    run: (draft, args: {level?: string; door: string; conditions: MapDoorLockCondition[]; rule?: 'all' | 'any'}, env) => {
        const project = levelOf(draft, args.level),
            target = project.doors.find(row => row.id === args.door);
        if (!target) throw notFound('Door ' + args.door, 'door');
        const problems = doorLockProblems({rule: args.rule ?? target.locks?.rule ?? 'all', conditions: args.conditions});
        if (problems.length) throw new CommandFailure('BAD_ARGS', problems[0]!, 'conditions');
        target.locks = {rule: args.rule ?? target.locks?.rule ?? 'all', conditions: deepCopyForgeJson(args.conditions)};
        target.sealed = false;
        target.power = null;
        if (target.locks.conditions.some(row => row.kind === 'key')) {
            const existing = project.pickups.some(row => row.id === target.keyId && row.kind === 'key');
            const key = createNativeDoorKey(project, args.door, [...env.templates]);
            if (!existing) key.name = t('map.fixedDoorKeyLabel', {door: target.name});
        } else if (target.keyRequired) removeNativeDoorKey(project, args.door);
        const power = target.locks.conditions.find(row => row.kind === 'generator');
        if ((target.locks.conditions.length === 1 || (target.locks.rule === 'any' && !target.keyRequired)) && power?.kind === 'generator' && !power.objectId)
            setNativeDoorPower(project, args.door, [...env.templates], true);
        else target.power = null;
        if (!target.locks.conditions.length) delete target.locks;
        draft.focus?.(args.level, {type: 'door', id: target.id});
    }
};

export const zoneCommands: readonly MapCommand[] = [
    zoneRename,
    zoneSetTags,
    zoneSetNumber,
    levelSetZoneNumberStart,
    zoneRemove,
    doorSetCondition,
    doorSetLocks,
    doorSetPower,
    doorRename
];
