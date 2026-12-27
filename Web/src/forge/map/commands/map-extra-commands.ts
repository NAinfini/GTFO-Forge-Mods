import {z} from 'zod';
import {deepCopyForgeJson, errorMessage} from '../../json.ts';
import {CommandFailure} from '../../lib/page-commands.ts';
import type {JsonValue} from '../../contracts.ts';
import type {MapFixedSack, MapProject} from '../map-types.ts';
import {mapTriggerZoneShapes, type MapTriggerZoneShape} from '../map-trigger-zone.ts';
import {createTeleportArea, removeTeleportAreas, teleportAreaResourceId, validateTeleportAreas, type MapTeleportArea} from '../map-teleport-areas.ts';
import {placementRoomFacts} from '../map-validation-placement.ts';
import {placementRoomLocatable} from '../map-room-locators.ts';
import {nativeObjects} from '../map-native-values.ts';
import {FIXED_SACK_LIMIT} from '../map-project-base.ts';
import {levelEntry, levelOf, levelParam, notFound, roomOf, ruleRoleParam, zoneOf, type MapCommand, type MapCommandDraft} from './map-command-context.ts';

/** Teleport zones (where a behaviour can send players), respawn sacks (the look of a zone's respawning) and the companions of a random enemy rule,
 *  edited the way their panels do. */
const vector = (what: string) => z.array(z.number().describe('Metres')).min(3).max(3).describe(what);
const failure = (error: unknown, path: string) => new CommandFailure('BAD_ARGS', errorMessage(error), path);
const areaOf = (project: MapProject, id: string): MapTeleportArea => {
    const area = project.teleportAreas?.find(row => row.id === id || row.name === id);
    if (!area) throw notFound('Teleport zone ' + id, 'area');
    return area;
};
const lookup = (project: MapProject, roomId: string) => {
    roomOf(project, roomId);
    if (!placementRoomLocatable(placementRoomFacts(project).find(row => row.id === roomId)))
        throw new CommandFailure('FAILED', 'This room cannot be placed in the game yet', 'room');
};

// ---- 传送区 ----
const teleportAdd: MapCommand = {
    id: 'teleport.add',
    workshop: 'map',
    summary:
        'Add a teleport zone (a volume players can be sent from or to by a behaviour) in a room: name, position, shape and size. Returns its id and resource, the reference a behaviour card takes for it (built from the level id, not the work id).',
    params: z.strictObject({
        level: levelParam,
        name: z.string().describe('Name, unique in the level'),
        room: z.string().describe('Room id'),
        position: vector('[x,y,z] of the centre, metres, in the room'),
        shape: z
            .enum([...mapTriggerZoneShapes])
            .describe('box, sphere, capsule or cylinder; omitted = box')
            .optional(),
        size: vector(
            'Box: width, height, depth. Sphere: diameter in the first number. Capsule and cylinder: diameter first, height second; omitted = 4, 3, 4'
        ).optional()
    }),
    example: {name: 'Exit', room: '<room id>', position: [0, 1.5, 0]},
    run: (draft, args: {level?: string; name: string; room: string; position: number[]; shape?: MapTriggerZoneShape; size?: number[]}) => {
        const entry = levelEntry(draft, args.level),
            project = entry.project;
        lookup(project, args.room);
        try {
            const id = createTeleportArea(project, {
                name: args.name.trim(),
                roomId: args.room,
                position: args.position as [number, number, number],
                ...(args.shape ? {shape: args.shape} : {}),
                ...(args.size ? {size: args.size as [number, number, number]} : {})
            }).id;
            draft.focus?.(args.level, {type: 'room', id: args.room});
            return {id, resource: teleportAreaResourceId(entry.id, id)};
        } catch (error) {
            throw failure(error, 'name');
        }
    }
};
const teleportSet: MapCommand = {
    id: 'teleport.set',
    workshop: 'map',
    summary: 'Change a teleport zone: name, position, shape, size, rotation (degrees), or its landing spot. Give only what changes.',
    params: z.strictObject({
        level: levelParam,
        area: z.string().describe('Teleport zone id or name'),
        name: z.string().describe('New name').optional(),
        position: vector('[x,y,z] of the centre, metres').optional(),
        shape: z
            .enum([...mapTriggerZoneShapes])
            .describe('box, sphere, capsule or cylinder')
            .optional(),
        size: vector('Box: width, height, depth. Sphere: diameter in the first number. Capsule and cylinder: diameter first, height second').optional(),
        rotation: vector('Degrees around x, y, z').optional(),
        landing: z
            .strictObject({position: vector('[x,y,z] metres, in the same room'), yaw: z.number().describe('Degrees')})
            .describe('Where players land when no destination is set; yaw in degrees')
            .optional(),
        clearLanding: z.boolean().describe('true removes the landing spot').optional()
    }),
    example: {area: '<teleport zone id>', size: [6, 3, 6]},
    run: (
        draft,
        args: {
            level?: string;
            area: string;
            name?: string;
            position?: number[];
            shape?: MapTriggerZoneShape;
            size?: number[];
            rotation?: number[];
            landing?: {position: number[]; yaw: number};
            clearLanding?: boolean;
        }
    ) => {
        const project = levelOf(draft, args.level),
            area = areaOf(project, args.area),
            next: MapTeleportArea = {
                ...deepCopyForgeJson(area),
                ...(args.name !== undefined ? {name: args.name.trim()} : {}),
                ...(args.position ? {position: args.position as [number, number, number]} : {}),
                ...(args.shape ? {shape: args.shape} : {}),
                ...(args.size ? {size: args.size as [number, number, number]} : {}),
                ...(args.rotation ? {rotation: args.rotation as [number, number, number]} : {})
            };
        if (args.landing) next.landing = {position: args.landing.position as [number, number, number], yaw: args.landing.yaw};
        if (args.clearLanding) delete next.landing;
        const all = project.teleportAreas!.map(row => (row === area ? next : row));
        try {
            validateTeleportAreas(all, new Set(project.rooms.map(room => room.id)));
        } catch (error) {
            throw failure(error, 'area');
        }
        project.teleportAreas = all;
        draft.focus?.(args.level, {type: 'room', id: next.roomId});
        return {id: next.id};
    }
};
const teleportRemove: MapCommand = {
    id: 'teleport.remove',
    workshop: 'map',
    summary: 'Delete a teleport zone.',
    params: z.strictObject({level: levelParam, area: z.string().describe('Teleport zone id or name')}),
    example: {area: '<teleport zone id>'},
    run: (draft, args: {level?: string; area: string}) => {
        const project = levelOf(draft, args.level),
            area = areaOf(project, args.area);
        removeTeleportAreas(project, row => row === area);
    }
};

// ---- 刷怪袋 ----
const sackOf = (project: MapProject, id: string) => {
    for (const room of project.rooms) {
        const sack = room.respawnSacks?.find(row => row.id === id);
        if (sack) return {room, sack};
    }
    throw notFound('Respawn sack ' + id, 'sack');
};
const sackFields = {
    variant: z.enum(['large', 'small']).describe('large or small sack').optional(),
    position: vector('[x,y,z] metres in the room').optional(),
    yaw: z.number().describe('Facing in degrees').optional(),
    scale: z.number().min(0.01).describe('Size factor, above 0; 1 = normal').optional()
} as const;
type SackArgs = {variant?: MapFixedSack['variant']; position?: number[]; yaw?: number; scale?: number};
const sackAdd: MapCommand = {
    id: 'sack.add',
    workshop: 'map',
    summary: "Add a respawn sack (the look of a zone's enemy respawning) in a room of a zone that has enemy respawning on; at most 64 per room.",
    params: z.strictObject({level: levelParam, room: z.string().describe('Room id'), ...sackFields, position: vector('[x,y,z] metres in the room')}),
    example: {room: '<room id>', position: [0, 0, 0]},
    run: (draft, args: {level?: string; room: string} & SackArgs) => {
        const project = levelOf(draft, args.level),
            room = roomOf(project, args.room);
        if (zoneOf(project, room.zoneId).nativeFields.EnemyRespawning !== true)
            throw new CommandFailure('FAILED', 'Turn on enemy respawning for the zone of this room first (setting LevelLayout.Zones.EnemyRespawning)', 'room');
        if ((room.respawnSacks?.length ?? 0) >= FIXED_SACK_LIMIT)
            throw new CommandFailure('LIMIT', 'A room holds at most ' + FIXED_SACK_LIMIT + ' respawn sacks', 'room');
        const id = 'sack:' + crypto.randomUUID();
        (room.respawnSacks ??= []).push({
            id,
            position: args.position as [number, number, number],
            yaw: args.yaw ?? 0,
            scale: args.scale ?? 1,
            variant: args.variant ?? 'large'
        });
        draft.focus?.(args.level, {type: 'room', id: room.id});
        return {id};
    }
};
const sackSet: MapCommand = {
    id: 'sack.set',
    workshop: 'map',
    summary: 'Change a respawn sack: variant, position, facing (degrees) or scale. Give only what changes.',
    params: z.strictObject({level: levelParam, id: z.string().describe('Sack id'), ...sackFields}),
    example: {id: '<sack id>', scale: 1.5},
    run: (draft, args: {level?: string; id: string} & SackArgs) => {
        const {room, sack} = sackOf(levelOf(draft, args.level), args.id);
        if (args.variant) sack.variant = args.variant;
        if (args.position) sack.position = args.position as [number, number, number];
        if (args.yaw !== undefined) sack.yaw = args.yaw;
        if (args.scale !== undefined) sack.scale = args.scale;
        draft.focus?.(args.level, {type: 'room', id: room.id});
    }
};
const sackMove: MapCommand = {
    id: 'sack.move',
    workshop: 'map',
    summary: 'Move a respawn sack to another room of the same zone.',
    params: z.strictObject({level: levelParam, id: z.string().describe('Sack id'), room: z.string().describe('Target room id, in the same zone')}),
    example: {id: '<sack id>', room: '<room id>'},
    run: (draft, args: {level?: string; id: string; room: string}) => {
        const project = levelOf(draft, args.level),
            {room, sack} = sackOf(project, args.id),
            target = roomOf(project, args.room);
        if (target.zoneId !== room.zoneId) throw new CommandFailure('BAD_ARGS', 'The sack stays in its zone: choose a room of the same zone', 'room');
        if (target === room) return;
        if ((target.respawnSacks?.length ?? 0) >= FIXED_SACK_LIMIT)
            throw new CommandFailure('LIMIT', 'A room holds at most ' + FIXED_SACK_LIMIT + ' respawn sacks', 'room');
        room.respawnSacks = room.respawnSacks!.filter(row => row.id !== sack.id);
        (target.respawnSacks ??= []).push(sack);
        draft.focus?.(args.level, {type: 'room', id: target.id});
    }
};
const sackRemove: MapCommand = {
    id: 'sack.remove',
    workshop: 'map',
    summary: 'Delete a respawn sack.',
    params: z.strictObject({level: levelParam, id: z.string().describe('Sack id')}),
    example: {id: '<sack id>'},
    run: (draft, args: {level?: string; id: string}) => {
        const {room, sack} = sackOf(levelOf(draft, args.level), args.id);
        room.respawnSacks = room.respawnSacks!.filter(row => row.id !== sack.id);
        if (!room.respawnSacks.length) delete room.respawnSacks;
    }
};

// ---- 伴随敌人 ----
const ruleOf = (draft: MapCommandDraft, {level, rule: id}: {level?: string; rule: string}) => {
    const project = levelOf(draft, level);
    for (const zone of project.zones) {
        const rule = zone.enemies.find(row => row.id === id);
        if (rule) {
            draft.focus?.(level, {type: 'enemy-budget', id, zoneId: zone.id});
            return rule;
        }
    }
    throw notFound('Enemy rule ' + id, 'rule');
};
const companionRows = (rule: ReturnType<typeof ruleOf>) => nativeObjects(rule.companions) as Record<string, JsonValue>[];
const companionAt = (rows: readonly unknown[], index: number) => {
    if (!(index in rows)) throw new CommandFailure('NOT_FOUND', 'Companion ' + index + ' not found; the rule has ' + rows.length, 'index');
};
const familyOf = (families: readonly string[], family: string) => {
    if (!families.includes(family)) throw new CommandFailure('NOT_FOUND', 'Enemy family ' + family + ' not found (read catalog/enemies)', 'family');
    return family;
};
const companionAdd: MapCommand = {
    id: 'enemy.addCompanion',
    workshop: 'map',
    summary: 'Add a companion to a random enemy rule: count more enemies of a family that spawn with each group. Returns its index.',
    params: z.strictObject({
        level: levelParam,
        rule: z.string().describe('Enemy rule id'),
        family: z.string().describe('Enemy family id (read catalog/enemies)'),
        count: z.number().int().min(0).max(2147483647).describe('How many; omitted = 1').optional(),
        role: ruleRoleParam.optional()
    }),
    example: {rule: '<rule id>', family: 'shooter'},
    run: (draft, args: {level?: string; rule: string; family: string; count?: number; role?: number}, env) => {
        const rule = ruleOf(draft, args),
            rows = companionRows(rule);
        rule.companions = [
            ...rows,
            {enemyId: familyOf(env.enemyFamilies, args.family), count: args.count ?? 1, ...(args.role === undefined ? {} : {role: args.role})}
        ];
        return {index: rows.length};
    }
};
const companionSet: MapCommand = {
    id: 'enemy.setCompanion',
    workshop: 'map',
    summary: 'Change a companion of an enemy rule: its family, count or spawn role.',
    params: z.strictObject({
        level: levelParam,
        rule: z.string().describe('Enemy rule id'),
        index: z.number().int().min(0).describe('Companion index'),
        family: z.string().describe('Enemy family id').optional(),
        count: z.number().int().min(0).max(2147483647).describe('How many').optional(),
        role: ruleRoleParam.optional()
    }),
    example: {rule: '<rule id>', index: 0, count: 2},
    run: (draft, args: {level?: string; rule: string; index: number; family?: string; count?: number; role?: number}, env) => {
        const rule = ruleOf(draft, args),
            rows = companionRows(rule);
        companionAt(rows, args.index);
        rule.companions = rows.map((row, at) =>
            at !== args.index
                ? row
                : {
                      ...row,
                      ...(args.family ? {enemyId: familyOf(env.enemyFamilies, args.family)} : {}),
                      ...(args.count !== undefined ? {count: args.count} : {}),
                      ...(args.role !== undefined ? {role: args.role} : {})
                  }
        );
    }
};
const companionRemove: MapCommand = {
    id: 'enemy.removeCompanion',
    workshop: 'map',
    summary: 'Remove a companion from an enemy rule.',
    params: z.strictObject({level: levelParam, rule: z.string().describe('Enemy rule id'), index: z.number().int().min(0).describe('Companion index')}),
    example: {rule: '<rule id>', index: 0},
    run: (draft, args: {level?: string; rule: string; index: number}) => {
        const rule = ruleOf(draft, args),
            rows = companionRows(rule);
        companionAt(rows, args.index);
        const remaining = rows.filter((_, at) => at !== args.index);
        if (remaining.length) rule.companions = remaining;
        else delete rule.companions;
    }
};
export const extraCommands: readonly MapCommand[] = [
    teleportAdd,
    teleportSet,
    teleportRemove,
    sackAdd,
    sackSet,
    sackMove,
    sackRemove,
    companionAdd,
    companionSet,
    companionRemove
];
