import {z} from 'zod';
import {CommandFailure} from '../../lib/page-commands.ts';
import {authorText, authorTextParam, type AuthorText} from '../../text-resource.ts';
import type {JsonValue} from '../../contracts.ts';
import type {MapProject} from '../map-types.ts';
import type {NativeGameData} from '../map-native-types.ts';
import {fixedTaskObjective} from '../map-fixed-task-objects.ts';
import {
    fixedEnemyIntents,
    fixedEnemyIsScout,
    placeFixedObjectiveBattery,
    setFixedContainerLock,
    setFixedEnemy,
    setFixedItem,
    type FixedEnemyIntent,
    type FixedItemPatch
} from '../map-fixed-placement.ts';
import {bindMapFixedItemReference} from '../map-consumables.ts';
import {duplicateMapObject, type MapObjectCopyType} from '../map-object-copy.ts';
import {zoneForDoor} from '../map-zone-tree.ts';
import {setZoneDoorBuild, zoneHasEntranceGate, type WeakLockType} from '../map-door-build.ts';
import {doorEntrance, setDoorCheckpoint, setDoorLockText, setDoorProgressionText} from '../map-native-door.ts';
import {mapAuthoringLanguage} from '../map-authoring-language.ts';
import {
    attempt,
    focusObject,
    gameData,
    levelEntry,
    levelOf,
    levelParam,
    nativeEdit,
    notFound,
    waveOrNone,
    zoneOf,
    type MapCommand,
    type MapEquipmentWork
} from './map-command-context.ts';

/** 定点敌人与定点物品的属性页、门的进入设置（检查点门、提示文字、开局强开、安全门翻面、区内弱门锁）。门口扫描在 map-scan-commands.ts。
 *  每条都调属性页同一个函数（`map-fixed-placement.ts`、`map-door-build.ts`、`map-native-door.ts`）。 */

const enemySet: MapCommand = {
    id: 'enemy.set',
    workshop: 'map',
    summary:
        'Change a fixed enemy as its inspector does: type (a native enemy type of its family, or work:<block id> of an enemy work already in this level, read level/native/blocks) how it starts (hibernate, aggressive, patrolling, or scout for scouts) and, for a scout, the wave it calls (scoutWave). A new type recomputes the start state first. Several ids change together, as a multiple selection does.',
    params: z.strictObject({
        level: levelParam,
        ids: z.array(z.string().describe('Fixed enemy id')).min(1).describe('The fixed enemies to change'),
        type: z.string().describe('Native enemy type id, or work:<enemy block id>').optional(),
        intent: z.enum(fixedEnemyIntents).describe('How it starts').optional(),
        scoutWave: z
            .string()
            .nullable()
            .describe('Scouts only: the wave it calls (map_read "level/waves"); null = the wave of its zone, type or level')
            .optional()
    }),
    example: {ids: ['<enemy id>'], intent: 'patrolling'},
    run: (draft, args: {level?: string; ids: string[]; type?: string; intent?: FixedEnemyIntent; scoutWave?: string | null}) => {
        const project = levelOf(draft, args.level);
        if (args.type === undefined && args.intent === undefined && args.scoutWave === undefined)
            throw new CommandFailure('BAD_ARGS', 'Give type, intent or scoutWave', 'type');
        if (args.scoutWave !== undefined) waveOrNone(project, args.scoutWave, 'scoutWave');
        const typeId = args.type === undefined ? undefined : args.type.startsWith('work:') ? {$ref: 'block' as const, id: args.type.slice(5)} : args.type;
        args.ids.forEach((id, index) => {
            attempt('ids[' + index + ']', () => setFixedEnemy(project, id, {typeId, intent: args.intent}));
            if (args.scoutWave === undefined) return;
            const enemy = project.rooms.flatMap(room => room.enemySpawns).find(row => row.id === id)!;
            if (args.scoutWave && enemy.intent !== 'scout' && !fixedEnemyIsScout(enemy.typeId, project))
                throw new CommandFailure('BAD_ARGS', 'Enemy ' + id + ' is not a scout, so it calls no wave', 'scoutWave');
            setFixedEnemy(project, id, {scoutWave: args.scoutWave});
        });
        focusObject(draft, args.level, {category: 'enemy', target: args.ids.at(-1)!});
        const enemies = project.rooms.flatMap(room => room.enemySpawns);
        return {enemies: args.ids.map(id => enemies.find(enemy => enemy.id === id))};
    }
};

const containerLocks = {none: 'None', melee: 'Melee', hack: 'Hackable'} as const;
const itemSet: MapCommand = {
    id: 'item.set',
    workshop: 'map',
    summary:
        'Change a fixed item, container or task device as its inspector does; only the given fields change. amount: resource packs a share of a full pack (0 to 1), consumables their uses. startsOff: a fog repeller placed switched off. containerType box or locker, taskItemsOnly and lock (none, melee = smash it, hack) for a container. container: put an item or a key card into a container of the same zone (null = on the floor). hideBody hides the vanilla look. accepts (the carry item ids its slot takes, from catalog/items) and group (generators counted together) for objects with an insert slot.',
    params: z.strictObject({
        level: levelParam,
        id: z.string().describe('Fixed item id'),
        amount: z.number().min(0).describe('Share of a full pack or uses').optional(),
        startsOff: z.boolean().optional(),
        containerType: z.enum(['box', 'locker']).optional(),
        taskItemsOnly: z.boolean().optional(),
        lock: z.enum(['none', 'melee', 'hack']).describe('Lock on a container').optional(),
        container: z.string().nullable().describe('Container item id; null = on the floor').optional(),
        hideBody: z.boolean().optional(),
        accepts: z.array(z.number().int().describe('Item id')).describe('Every item id the slot takes; empty = the vanilla rule').optional(),
        group: z.string().nullable().describe('Group name; null or empty = none').optional()
    }),
    example: {id: '<item id>', amount: 0.6},
    run: (draft, args: {level?: string; id: string; container?: string | null; lock?: keyof typeof containerLocks} & Omit<FixedItemPatch, 'containerId'>) => {
        const project = levelOf(draft, args.level),
            {level: _level, id, container, lock, ...patch} = args;
        attempt('id', () => setFixedItem(project, id, {...patch, ...(container !== undefined ? {containerId: container} : {})}));
        if (lock) attempt('lock', () => setFixedContainerLock(project, id, {lockedFromStart: lock !== 'none', weakLockType: containerLocks[lock]}));
        focusObject(draft, args.level, {category: 'item', target: id});
        return {item: project.rooms.flatMap(room => room.fixedItems ?? []).find(row => row.id === id)};
    }
};

const containerSetPowerCell: MapCommand = {
    id: 'container.setPowerCell',
    workshop: 'map',
    summary:
        "Put one of the power cells a power cell objective (type 7) hands out into a container of that objective's layer, as the container's inspector does; a cell already placed moves there. Returns the cell's item id (item_remove takes it out again).",
    params: z.strictObject({
        level: levelParam,
        container: z.string().describe('Container item id'),
        cell: z.number().int().min(0).describe('Which cell, counted from 0; the objective hands out PowerCellsToDistribute of them'),
        layer: z.literal([0, 1, 2]).describe('Objective layer'),
        chain: z.string().describe('Chained objective id; omitted = the layer objective').optional()
    }),
    example: {container: '<container id>', cell: 0, layer: 0},
    run: (draft, args: {level?: string; container: string; cell: number; layer: 0 | 1 | 2; chain?: string}) => {
        const project = levelOf(draft, args.level),
            room = project.rooms.find(row => row.fixedItems?.some(item => item.id === args.container && item.kind === 'container')),
            holder = room?.fixedItems!.find(item => item.id === args.container);
        if (!room || !holder) throw notFound('Container ' + args.container, 'container');
        const count = Number(
            fixedTaskObjective(project, {layer: args.layer, ...(args.chain ? {chainId: args.chain} : {})})?.fields.PowerCellsToDistribute ?? 0
        );
        if (args.cell >= count) throw notFound(`Power cell ${args.cell} (this objective hands out ${count})`, 'cell');
        const id = attempt('container', () =>
            placeFixedObjectiveBattery(
                project,
                room.id,
                {layer: args.layer, ...(args.chain ? {chainId: args.chain} : {}), index: args.cell, containerId: holder.id},
                holder.position
            )
        );
        focusObject(draft, args.level, {category: 'item', target: id});
        return {id};
    }
};

const itemSetSource: MapCommand = {
    id: 'item.setSource',
    workshop: 'map',
    summary:
        "Make a fixed pickup one of the player's own consumable works (the inspector's Item source): the work joins the rundown's equipment and the pickup takes its item. Read catalog/equipment for the work keys.",
    params: z.strictObject({
        level: levelParam,
        id: z.string().describe('Fixed item id (a pickup)'),
        work: z.string().describe('Equipment work key (catalog/equipment, kind consumable)')
    }),
    example: {id: '<item id>', work: '<work key>'},
    prepare: (_args, env) => env.equipmentWorks(),
    run: (draft, args: {level?: string; id: string; work: string}, _env, works: readonly MapEquipmentWork[]) => {
        const entry = levelEntry(draft, args.level),
            room = entry.project.rooms.find(row => row.fixedItems?.some(item => item.id === args.id));
        if (!room) throw notFound('Item ' + args.id, 'id');
        const work = works.find(row => row.key === args.work);
        if (!work) throw notFound('Equipment work ' + args.work + ' (read catalog/equipment)', 'work');
        attempt('work', () =>
            bindMapFixedItemReference(
                draft.rundown,
                entry.id,
                room.id,
                args.id,
                work.item.reference,
                works.map(row => row.item)
            )
        );
        focusObject(draft, args.level, {category: 'item', target: args.id});
        return {item: room.fixedItems!.find(item => item.id === args.id)};
    }
};

// ---- 门 ----
export const doorZone = (project: MapProject, doorId: string) => {
    const zoneId = zoneForDoor(project, doorId);
    if (!zoneId) throw notFound('Door ' + doorId, 'door');
    return zoneOf(project, zoneId);
};
interface DoorSetArgs {
    level?: string;
    door: string;
    checkpoint?: boolean;
    progressText?: AuthorText;
    lockText?: 'default' | 'terminal' | AuthorText;
    openAtStart?: boolean;
    flipSecurity?: boolean;
}
const doorSet: MapCommand = {
    id: 'door.set',
    workshop: 'map',
    summary:
        "Set a zone door's entrance options, as the door inspector does: checkpoint (a checkpoint door: the team restarts here), progressText (the text shown while the door is locked by its progression puzzle), lockText (what a door that only events open says: default = the vanilla line, terminal = names the terminals that open it, or your own words), openAtStart (the door is already open when the level starts) and flipSecurity (build the security door the other way round). Only the given fields change.",
    params: z.strictObject({
        level: levelParam,
        door: z.string().describe('Door id (a zone door or bulkhead:<zone id>)'),
        checkpoint: z.boolean().optional(),
        progressText: authorTextParam('Progression puzzle text').optional(),
        lockText: z
            .union([z.enum(['default', 'terminal']), authorTextParam('Your own words')])
            .describe('default, terminal, or your own words')
            .optional(),
        openAtStart: z.boolean().optional(),
        flipSecurity: z.boolean().optional()
    }),
    example: {door: '<door id>', checkpoint: true},
    prepare: async (args: DoorSetArgs, env) => (args.checkpoint !== undefined || args.progressText !== undefined ? env.gameData() : null),
    run: (draft, args: DoorSetArgs, _env, data: NativeGameData | null) => {
        const project = levelOf(draft, args.level),
            zone = doorZone(project, args.door);
        if (data && (args.checkpoint !== undefined || args.progressText !== undefined))
            nativeEdit(project, data, 'door', game => {
                const {layoutId, zoneIndex} = doorEntrance(game, zone.id);
                if (args.checkpoint !== undefined) setDoorCheckpoint(game, data, layoutId, zoneIndex, args.checkpoint);
                if (args.progressText !== undefined)
                    setDoorProgressionText(game, data, layoutId, zone.id, authorText(args.progressText, mapAuthoringLanguage()) as unknown as JsonValue);
            });
        if (args.lockText !== undefined) {
            if (!project.doors.some(row => row.id === args.door)) throw new CommandFailure('BAD_ARGS', 'lockText is for a zone door', 'lockText');
            attempt('lockText', () =>
                setDoorLockText(
                    project,
                    args.door,
                    args.lockText === 'default'
                        ? undefined
                        : args.lockText === 'terminal'
                          ? {kind: 'terminal'}
                          : {kind: 'custom', text: authorText(args.lockText!, mapAuthoringLanguage())}
                )
            );
        }
        if (args.openAtStart !== undefined || args.flipSecurity !== undefined) {
            if (!zoneHasEntranceGate(zone)) throw new CommandFailure('BAD_ARGS', 'This zone has no entrance door', 'door');
            attempt('door', () => setZoneDoorBuild(project, zone.id, {openAtStart: args.openAtStart, flipSecurity: args.flipSecurity}));
        }
        draft.focus?.(args.level, {type: 'door', id: args.door});
        return {zone: zone.id, doorBuild: zone.doorBuild ?? null, lockText: project.doors.find(row => row.id === args.door)?.lockText ?? null};
    }
};
const zoneSetWeakLock: MapCommand = {
    id: 'zone.setWeakLock',
    workshop: 'map',
    summary: 'Set the lock of the weak doors inside a zone (between its own rooms): 0 none, 1 melee (can be smashed), 2 hackable; null lets the game decide.',
    params: z.strictObject({level: levelParam, zone: z.string().describe('Zone id'), lock: z.literal([0, 1, 2]).nullable()}),
    example: {zone: '<zone id>', lock: 1},
    run: (draft, args: {level?: string; zone: string; lock: WeakLockType | null}) => {
        const project = levelOf(draft, args.level),
            zone = zoneOf(project, args.zone);
        attempt('lock', () => setZoneDoorBuild(project, zone.id, {weakLock: args.lock}));
        draft.focus?.(args.level, {type: 'zone', id: zone.id});
        return {doorBuild: zone.doorBuild ?? null};
    }
};
const objectDuplicate: MapCommand = {
    id: 'object.duplicate',
    workshop: 'map',
    summary:
        'Duplicate objects in place (same room, same spot), as the duplicate button does: fixed enemies, items and containers (with their contents), placed models, interaction devices, trigger zones, and zone enemy rows (enemy-budget, with zone). Their behaviors come along. Objective-only items cannot be copied. Returns the copies.',
    params: z.strictObject({
        level: levelParam,
        objects: z
            .array(
                z.strictObject({
                    type: z.enum(['enemy', 'fixed-item', 'model', 'interaction-point', 'trigger-zone', 'enemy-budget']),
                    id: z.string(),
                    zone: z.string().describe('Zone id, with enemy-budget').optional()
                })
            )
            .min(1)
    }),
    example: {objects: [{type: 'enemy', id: '<enemy id>'}]},
    run: (draft, args: {level?: string; objects: {type: MapObjectCopyType; id: string; zone?: string}[]}) => {
        const project = levelOf(draft, args.level);
        return {
            copies: args.objects.map((row, at) => {
                const copy = attempt(`objects.${at}`, () => duplicateMapObject(project, {type: row.type, id: row.id, zoneId: row.zone}));
                if (!copy) throw new CommandFailure('FAILED', row.type + ' ' + row.id + ' cannot be duplicated (missing or objective-only)', `objects.${at}`);
                draft.focus?.(args.level, copy);
                return copy;
            })
        };
    }
};

export const objectCommands: readonly MapCommand[] = [enemySet, itemSet, containerSetPowerCell, itemSetSource, doorSet, zoneSetWeakLock, objectDuplicate];
