import {z} from 'zod';
import {deepCopyForgeJson} from '../../json.ts';
import {t} from '../../../shared/i18n/i18n.ts';
import {CommandFailure} from '../../lib/page-commands.ts';
import {mergeRoomArchives, portableRoomArchive, trustedRoomSnapshot, type RoomSourceContext} from '../../room/room-library-sources.ts';
import {roomCatalog, roomIdentity, type RoomLibraryArchive} from '../../room/room-library-model.ts';
import {
    analyzeRoomReplacement,
    applyRoomReplacement,
    applyRoomUpgrade,
    replacementCandidate,
    replacementProblemTexts,
    RoomReplacementRefusal,
    withSoleOptions,
    type RoomReplacementPrepared
} from '../map-room-replacement.ts';
import {doorwayUse, roomExpansionCandidate, type RoomDoorProfile} from '../../room/room-door-match.ts';
import {createMapProject} from '../map-project.ts';
import {commitRoomArchive, nativeMapRoom} from '../map-room-library.ts';
import {persistMapProject} from '../map-room-references.ts';
import {isStartRoom, prepareRoomPlacement, setRoomZone, type NewZoneOptions, type RoomPlacement} from '../map-placement.ts';
import {
    attachCandidateProfile,
    attachDoorwayChoices,
    defaultEntrance,
    exitsLeftAfter,
    exitDoorHeight,
    attachSources,
    automaticExitFits,
    type RoomExitAnchor,
    exitDoorOptions,
    layoutReasonKey,
    roomExitStates,
    settleRooms,
    swapEntryDoorway,
    withResolvedPlacements,
    zoneMoveTargets,
    connectionWithKind,
    placeMissingRooms,
    startRoomDrag,
    moveRoom
} from '../map-room-layout.ts';
import {setConnectionKind, type ChangeableDoorKind} from '../map-door-kind.ts';
import {alignedDoorwayPairs, roomLinkId, setRoomLink, type RoomLinkChoice} from '../map-room-links.ts';
import {bulkheadOptionReasonText, bulkheadOptionStates, setBulkheadControllerOption, type BulkheadTargetLayer} from '../map-objective-layers.ts';
import {attachRoomTemplate} from '../map-room-assembly.ts';
import {createObjective} from '../map-native-authoring.ts';
import {doorDropAltitude, roomAltitude as currentRoomAltitude, roomAltitudeStep, setRoomAltitude} from '../map-room-altitude.ts';
import {setConnectionStyle} from '../map-connection-style.ts';
import {analyzeSpawnWaveCascade, applyZoneRoomCascadeCleanup, objectDeleteImpact, replaceDeletedReferences, roomDeleteRefusal} from '../map-object-delete.ts';
import {removeSystemObjectsOf} from '../map-system-objects.ts';
import {removeWithMountedHosts} from '../map-mounts.ts';
import {removeTeleportAreas} from '../map-teleport-areas.ts';
import {extractionRoomId} from '../map-extraction.ts';
import type {NativeGameData} from '../map-native-types.ts';
import type {MapProject, MapRoom, MapRoomConnection, NativeRoomTemplate} from '../map-types.ts';
import {customEntryRoom} from './map-rundown-commands.ts';
import {captureTemplate} from '../map-rundown.ts';
import {roomTitle} from '../map-room-title.ts';
import {confirmParam, levelOf, levelParam, notFound, replaceWithParam, requireConfirmation, roomOf, zoneOf, type MapCommand} from './map-command-context.ts';

type ProfileOf = (room: MapRoom) => RoomDoorProfile;
export type DoorKind = MapRoomConnection['kind'];
/** 安全门与 Apex 门是区域边界：从出口接上时新房间开一个子区域。 */
export const zoneBoundaryDoor = (kind: DoorKind | null): boolean => kind === 'security' || kind === 'apex';

/** 删除房间：清掉房间所属的系统对象、触发区、交互点、传送范围，以及接在它出口上的房间的入口连接
 *  （那些房间留在原格位，成为没接上的草稿房间，由网格检查点名）；挂在被删东西上的行为随之卸下（`removeWithMountedHosts`）。
 *  区域树和边界门留给作者显式删除。有波次在这间房出怪时拒绝并点名（`roomDeleteRefusal`），不自动改换出怪位置。 */
export function removeMapRoom(project: MapProject, id: string, options: {cascadeWaves?: boolean} = {}): void {
    const removed = project.rooms.find(r => r.id === id);
    if (!removed) throw Error(t('authoringMessages.englisherrors.roomMissing'));
    const deletedItems = new Set<string>([...removed.enemySpawns.map(e => e.id), ...(removed.fixedItems ?? []).map(i => i.id), id]);
    const rooms = new Set([id]);
    const wavePlan = options.cascadeWaves === false ? null : analyzeSpawnWaveCascade(project, new Set(), rooms, deletedItems);
    removeWithMountedHosts(project, () => {
        removeRoomRecords(project, id);
        if (wavePlan) applyZoneRoomCascadeCleanup(project, wavePlan, rooms, deletedItems);
    });
}
function removeRoomRecords(project: MapProject, id: string): void {
    removeTeleportAreas(project, area => area.roomId === id);
    project.rooms = project.rooms.filter(r => r.id !== id);
    if (project.placedModels) project.placedModels = project.placedModels.filter(model => model.roomId !== id);
    for (const room of project.rooms) if (room.connection?.fromRoomId === id) delete room.connection;
    if (project.entryRoomId === id) project.entryRoomId = null;
    // 降落点跟着它所在的房间走：那间房删了，降落点一起删，回到原生降落位置。
    if (project.entryLanding?.roomId === id) delete project.entryLanding;
    if (extractionRoomId(project) === id) project.extraction = null;
    if (project.triggerZones) project.triggerZones = project.triggerZones.filter(zone => zone.roomId !== id);
    if (project.interactionPoints) project.interactionPoints = project.interactionPoints.filter(point => point.roomId !== id);
    if (project.roomLinks) {
        project.roomLinks = project.roomLinks.filter(link => link.a.roomId !== id && link.b.roomId !== id);
        if (!project.roomLinks.length) delete project.roomLinks;
    }
    removeSystemObjectsOf(project, {roomIds: [id]});
}

/** 候选房间实际引用的闭包，核对它的资源都能用（本机库保留历史版本，只有引用到的参与可信校验）。 */
export async function availableRoomArchive(
    sources: RoomSourceContext,
    candidate: RoomLibraryArchive,
    references: RoomLibraryArchive['heads']
): Promise<RoomLibraryArchive> {
    const closure = portableRoomArchive(candidate, references),
        base = await trustedRoomSnapshot(sources, closure),
        library = roomCatalog(closure, base);
    for (const record of [...closure.rooms, ...closure.resources]) library.assertResourceAvailable(record.resource.reference, 'preview');
    return closure;
}
/** 一间原版房间做成可放置的模板工程：房间选择器与 `room.add` 准备的是同一份。 */
export async function prepareNativeRoomSource(
    template: NativeRoomTemplate,
    archive: RoomLibraryArchive,
    sources: RoomSourceContext,
    templates: readonly NativeRoomTemplate[]
): Promise<{source: MapProject; closure: RoomLibraryArchive}> {
    const source = createMapProject();
    const native = await nativeMapRoom(template, source.zones[0].id, sources, {deferParts: true});
    source.rooms = [native.room];
    source.entryRoomId = native.room.id;
    source.extraction = null;
    const candidate = mergeRoomArchives(archive, native.roomLibrary);
    if (isStartRoom(native.room, templates)) throw Error(t('map.entryOnlyOnce'));
    const closure = await availableRoomArchive(sources, candidate, native.room.reference ? [native.room.reference] : []);
    persistMapProject(source, closure);
    return {source, closure};
}
/** A copy of rooms of the level (`captureTemplate`) made into a placeable template: the room picker's "duplicate room" and `room.duplicate`
 *  prepare the same one. The start room cannot be copied. */
export async function prepareCopiedRoomSource(
    copy: MapProject,
    archive: RoomLibraryArchive,
    sources: RoomSourceContext,
    templates: readonly NativeRoomTemplate[]
): Promise<{source: MapProject; closure: RoomLibraryArchive}> {
    const source = deepCopyForgeJson(copy);
    if (source.rooms.some(room => isStartRoom(room, templates))) throw Error(t('map.entryOnlyOnce'));
    // 命令传进来的房间库是草稿代理，房间目录要克隆它，先复制成普通值。
    const library = deepCopyForgeJson(archive),
        candidate = source.roomLibrary ? mergeRoomArchives(library, source.roomLibrary) : library;
    const closure = await availableRoomArchive(
        sources,
        candidate,
        source.rooms.flatMap(room => (room.reference ? [room.reference] : []))
    );
    persistMapProject(source, closure);
    return {source, closure};
}
/** One of the author's saved rooms made into a placeable template: the same instantiation as a saved start room (level.add), then the same
 *  closure check as a vanilla room. */
async function prepareSavedRoomSource(
    saved: Parameters<typeof customEntryRoom>[0],
    archive: RoomLibraryArchive,
    sources: RoomSourceContext
): Promise<{source: MapProject; closure: RoomLibraryArchive}> {
    const source = createMapProject();
    const result = await customEntryRoom(saved, source.zones[0].id, sources);
    source.rooms = [result.room];
    source.entryRoomId = result.room.id;
    source.extraction = null;
    const closure = await availableRoomArchive(sources, mergeRoomArchives(archive, result.roomLibrary), result.room.reference ? [result.room.reference] : []);
    persistMapProject(source, closure);
    return {source, closure};
}

export interface RoomAttachOptions {
    /** 接在哪个出口上；没有时按生成规则在区域里找第一个能接上的格。 */
    from: {roomId: string; doorwayId: string} | null;
    kind: DoorKind | null;
    /** 新房间用哪个门洞接上这个出口；不给时取第一个接得上的；调用方先用 `defaultEntrance` 或作者点的那个定下来。 */
    doorway?: string;
    /** 进哪个区域；`newZone` 时为 null。 */
    zoneId: string | null;
    newZone?: NewZoneOptions;
    defaults?: NativeGameData;
    /** 门到门的高差（米）：新房间的接入门洞比出口门洞高多少。0 就是自动对齐到同一高度；作者填的数不再被改。 */
    doorDrop: number;
}
/** 把模板接进这一关的候选文档：房间选择器的预览和 `room.add` 走同一个函数、同一顺序。 */
export function placeRoomTemplate(project: MapProject, source: MapProject, options: RoomAttachOptions, profileOf: ProfileOf): RoomPlacement {
    const next = prepareRoomPlacement(project, source, options.newZone ? null : options.zoneId, {newZone: options.newZone, defaults: options.defaults});
    if (options.kind !== 'bulkhead') {
        const before = new Set(project.rooms.map(room => room.id)),
            ids = next.project.rooms.filter(room => !before.has(room.id)).map(room => room.id);
        let from: RoomExitAnchor | null = options.from && options.kind ? {...options.from, kind: options.kind} : null;
        // 没点出口、但作者选了门洞：接到第一个能用这个门洞接上的出口，门型按生成规则。
        if (!from && options.doorway) {
            const added = new Set(ids),
                room = next.project.rooms.find(row => row.id === next.roomId)!,
                others = withResolvedPlacements({...next.project, rooms: next.project.rooms.filter(row => !added.has(row.id))}, profileOf);
            const candidate = attachCandidateProfile(others, null, profileOf(room), options.doorDrop, profileOf);
            const {fits, reason} = automaticExitFits(others, attachSources(others, room.zoneId) ?? [], room.zoneId, candidate, profileOf);
            const fit = fits.find(row => row.fit.doorwayId === options.doorway);
            if (!fit) throw Error(t(layoutReasonKey(reason ?? 'no-fitting-room') as never));
            from = {roomId: fit.source.id, doorwayId: fit.exit.doorway.id, kind: fit.kind};
        }
        // 先把新房间放到接入门洞对上出口门洞高度加高差的高度再贴（判定与 `attachCandidateProfile` 同一个量法），
        // 出口所在的房间在地下时也接得上；贴好后下面再按门到门精确落高度。
        const exitY = from ? exitDoorHeight(next.project, from, profileOf) : undefined;
        if (exitY !== undefined) {
            const room = next.project.rooms.find(row => row.id === next.roomId)!,
                profile = profileOf(room),
                door = profile.doors.find(row => row.id === options.doorway) ?? profile.doors.find(row => doorwayUse(profile, row.id).enter);
            if (door) room.tile = {x: 0, z: 0, rotation: 0, altitude: Math.fround(exitY + options.doorDrop - door.position[1])};
        }
        settleRooms(next.project, [next.roomId, ...ids.filter(id => id !== next.roomId)], profileOf, from, null, options.doorway);
        // 高差按门到门算（游戏选连接件看的就是两个门洞的高度），只改这间房的高度，不动门洞；没接上出口时无从量起，按房间高度记。
        setRoomAltitude(next.project, next.roomId, doorDropAltitude(next.project, next.roomId, options.doorDrop, profileOf) ?? options.doorDrop, profileOf);
    }
    return next;
}

/** 建下一个目标层（隔离门）的同一次事务：新目标层和它的根区域一起建出来，模板并进那个根区域，并给这一层建一个目标。
 *  房间选择器提交与 `room.add {door: "bulkhead"}` 共用。 */
export function attachObjectiveLayerRoom(
    project: MapProject,
    source: MapProject,
    profileOf: ProfileOf,
    from: {roomId: string; doorwayId: string},
    defaults?: NativeGameData
) {
    const attached = attachRoomTemplate(project, source, profileOf, {from, kind: 'bulkhead', defaults});
    const room = project.rooms.find(row => row.id === attached.entryRoomId),
        zone = project.zones.find(row => row.id === room?.zoneId);
    const layout = project.native?.layouts.find(row => row.id === zone?.layoutId);
    if (!layout || layout.dimensionId || layout.layer === 0) throw Error('The bulkhead room has no objective layer layout');
    createObjective(project, {layer: layout.layer}, 4);
    return attached;
}

/** 出口被门外的房间盖住时，拒绝里点名是哪间房（作者要知道该挪哪间）；没盖住时 null。 */
function coveringRoomText(grid: MapProject, from: {roomId: string; doorwayId: string}, profileOf: ProfileOf): string | null {
    const room = grid.rooms.find(row => row.id === from.roomId),
        state = room && roomExitStates(grid, room, profileOf).exits.find(row => row.exit.doorway.id === from.doorwayId);
    if (state?.state !== 'covered') return null;
    return t('mapShell.layoutReason.exit-coveredBy', {room: grid.rooms.find(row => row.id === state.roomId)?.name || state.roomId});
}
const attachDoorKinds = ['none', 'weak', 'security', 'apex'] as const satisfies readonly ChangeableDoorKind[];
const doorKinds = [...attachDoorKinds, 'bulkhead'] as const;
interface RoomAddArgs {
    level?: string;
    template: string;
    from?: {room: string; doorway: string};
    doorway?: string;
    door?: (typeof doorKinds)[number];
    zone?: string;
    doorName?: string;
    altitude?: number;
}
const roomAdd: MapCommand = {
    id: 'room.add',
    workshop: 'map',
    summary:
        "Add a vanilla room or one of the player's saved rooms. With from, it attaches to that free exit through the given door (none/weak stay in the zone, security/apex open a child zone, bulkhead builds the next objective layer, secondary then overload, as its first room with an objective of its own); without from it goes into zone at the first free cell. When doorway is left out the room is entered as the editor would: through its first doorway that fits and leaves it another exit. The result names the doorway used and otherDoorways, the ones that fit too. A room with a marked entrance is entered only through it. Read fits/<room id>/<doorway id> first to see which rooms attach to an exit and through which doorways.",
    params: z.strictObject({
        level: levelParam,
        template: z.string().describe('Room template id or saved room id (read catalog/rooms; saved rooms are listed there with source mine)'),
        from: z
            .strictObject({room: z.string().describe('Room id'), doorway: z.string().describe('Doorway id of that room (read exits/<room id>)')})
            .describe('Free exit to attach to')
            .optional(),
        doorway: z.string().describe('Doorway id of the new room to attach through; left out, the first that fits and leaves the room another exit').optional(),
        door: z.enum(doorKinds).describe('Door at the exit; required with from').optional(),
        zone: z.string().describe('Target zone without from; omitted = the zone of the first room').optional(),
        doorName: z.string().describe('Name of the new zone door (security/apex)').optional(),
        altitude: z
            .number()
            .describe("Metres the new room's doorway sits above the exit doorway (door to door); 0 or omitted lines the two doorways up")
            .optional()
    }),
    example: {template: '<template id>', from: {room: '<room id>', doorway: '<doorway id>'}, door: 'weak'},
    prepare: async (args: RoomAddArgs, env, draft) => {
        const template = env.templates.find(row => row.id === args.template);
        const saved = template ? null : await env.customEntry(args.template);
        if (saved) return {...(await prepareSavedRoomSource(saved, draft.rundown.roomLibrary!, await env.roomSources())), defaults: await env.gameData()};
        if (!template || !roomExpansionCandidate(template)) throw notFound('Room template ' + args.template, 'template');
        return {
            ...(await prepareNativeRoomSource(template, draft.rundown.roomLibrary!, await env.roomSources(), env.templates)),
            defaults: await env.gameData()
        };
    },
    run: (draft, args: RoomAddArgs, env, prepared: {source: MapProject; closure: RoomLibraryArchive; defaults: NativeGameData}) => {
        // 出口判定读推好格位的网格；放置写进作品本身（与房间选择器相同）。
        const project = levelOf(draft, args.level),
            grid = withResolvedPlacements(project, env.profileOf);
        const origin = args.from ? roomOf(project, args.from.room, 'from.room') : undefined;
        if (origin && !args.door) throw new CommandFailure('BAD_ARGS', 'door is required with from', 'door');
        const from = origin ? {roomId: origin.id, doorwayId: args.from!.doorway} : null,
            kind = args.door ?? null;
        if (from) {
            const option = exitDoorOptions(grid, from, env.profileOf).find(row => row.kind === kind);
            if (!option?.available)
                throw new CommandFailure(
                    'FAILED',
                    coveringRoomText(grid, from, env.profileOf) ?? (option?.reason ? t(option.reason as never) : 'This exit cannot take that door'),
                    'from.doorway'
                );
        }
        if (kind === 'bulkhead') {
            // 隔离门不接在这一层的网格上：与房间选择器提交同一条建层事务。
            if (!from) throw new CommandFailure('BAD_ARGS', 'A bulkhead door needs from', 'from');
            if (args.doorway)
                throw new CommandFailure('BAD_ARGS', 'The first room of an objective layer takes its first doorway that fits; leave doorway out', 'doorway');
            placeMissingRooms(project, env.profileOf);
            const entry = attachObjectiveLayerRoom(project, prepared.source, env.profileOf, from, prepared.defaults).entryRoomId;
            draft.rundown.roomLibrary = commitRoomArchive(draft.rundown.roomLibrary, prepared.closure);
            const zoneId = project.rooms.find(room => room.id === entry)!.zoneId;
            draft.focus?.(args.level, {type: 'room', id: entry});
            return {roomId: entry, zoneId, doorId: null};
        }
        const zoneId = origin ? origin.zoneId : (args.zone ?? project.rooms[0]?.zoneId ?? project.zones[0]!.id);
        zoneOf(project, zoneId);
        // 新房间的门洞：写了照写的，没写取选择器的默认（`defaultEntrance`），结果里带回用了哪个、还有哪些能用。
        const added = prepared.source.rooms.find(room => room.id === prepared.source.entryRoomId) ?? prepared.source.rooms[0]!;
        const profile = env.profileOf(added),
            candidate = attachCandidateProfile(grid, from, profile, args.altitude ?? 0, env.profileOf);
        const sources = from ? [] : (attachSources(grid, zoneId) ?? []);
        const choices = attachDoorwayChoices(grid, from && kind ? {...from, kind} : {zoneId, sources}, candidate, env.profileOf);
        let doorway = args.doorway;
        if (from || sources.length) {
            if (!choices.doorways.length) throw new CommandFailure('FAILED', t(layoutReasonKey(choices.reason ?? 'no-fitting-room') as never), 'template');
            if (doorway && !choices.doorways.includes(doorway))
                throw new CommandFailure(
                    'BAD_ARGS',
                    'Doorway ' + doorway + ' of the new room cannot attach here. Doorways that fit: ' + choices.doorways.join(', '),
                    'doorway'
                );
            doorway ??= defaultEntrance({
                profile,
                fitDoorways: new Set(choices.doorways),
                exitsLeft: id => exitsLeftAfter(grid, profile, candidate, choices.fits.find(row => row.fit.doorwayId === id)!, env.profileOf)
            });
        }
        const newZone =
            origin && zoneBoundaryDoor(kind)
                ? {parentZoneId: origin.zoneId, doorName: args.doorName || t('mapNativeLibrary.newZoneDefaultDoor', {n: project.zones.length + 1})}
                : undefined;
        const placement = placeRoomTemplate(
            project,
            prepared.source,
            {from, kind, ...(doorway ? {doorway} : {}), zoneId: newZone ? null : zoneId, newZone, defaults: prepared.defaults, doorDrop: args.altitude ?? 0},
            env.profileOf
        );
        const placed = placement.project.rooms.find(room => room.id === placement.roomId);
        if (!placed?.tile) throw new CommandFailure('FAILED', 'The room does not fit there', 'template');
        Object.assign(project, deepCopyForgeJson(placement.project));
        draft.rundown.roomLibrary = commitRoomArchive(draft.rundown.roomLibrary, prepared.closure);
        // 开了新区域时带回它的区域门，后面的 door.* 命令在同一批里用 {"$result":n,"key":"doorId"} 引用。
        const doorId = newZone ? (project.zones.find(zone => zone.id === placement.zoneId)?.entryDoorId ?? null) : null;
        draft.focus?.(args.level, {type: 'room', id: placed.id});
        return {
            roomId: placement.roomId,
            zoneId: placement.zoneId,
            doorId,
            ...(doorway ? {doorway, otherDoorways: choices.doorways.filter(id => id !== doorway)} : {})
        };
    }
};

const roomDuplicate: MapCommand = {
    id: 'room.duplicate',
    workshop: 'map',
    summary:
        "Place a copy of a room of the level (its parts, models and objects, without the zone's rules), as the room panel's duplicate does: attach it at a free exit (from + door) or in a zone, like room.add. The start room cannot be copied. Returns the new room id.",
    params: z.strictObject({
        level: levelParam,
        room: z.string().describe('Room id to copy'),
        from: z
            .strictObject({room: z.string().describe('Room id'), doorway: z.string().describe('Doorway id of that room (read exits/<room id>)')})
            .describe('Free exit to attach the copy to')
            .optional(),
        doorway: z.string().describe('Doorway id of the copy to attach through; left out, the first that fits and leaves the copy another exit').optional(),
        door: z.enum(doorKinds).describe('Door at the exit; required with from').optional(),
        zone: z.string().describe('Target zone without from').optional(),
        doorName: z.string().describe('Name of the new zone door (security/apex)').optional(),
        altitude: z.number().describe("Metres the copy's doorway sits above the exit doorway; 0 or omitted lines them up").optional()
    }),
    example: {room: '<room id>', from: {room: '<room id>', doorway: '<doorway id>'}, door: 'none'},
    prepare: async (args: RoomAddArgs & {room: string}, env, draft) => {
        const project = levelOf(draft, args.level),
            room = roomOf(project, args.room);
        if (room.id === project.entryRoomId) throw new CommandFailure('FAILED', t('map.entryOnlyOnce'), 'room');
        // captureTemplate 用 structuredClone 复制工程，命令里的工程是草稿代理，先复制成普通值。
        const copy = captureTemplate(deepCopyForgeJson(project), [room.id], room.name, {
            zoneRules: false,
            roomName: row => roomTitle(project, row, env.templates),
            outsideReferences: 'keep'
        });
        return {
            ...(await prepareCopiedRoomSource(copy, draft.rundown.roomLibrary!, await env.roomSources(), env.templates)),
            defaults: await env.gameData()
        };
    },
    run: (draft, args: RoomAddArgs & {room: string}, env, prepared: {source: MapProject; closure: RoomLibraryArchive; defaults: NativeGameData}, step) =>
        roomAdd.run(draft, {...args, template: args.room}, env, prepared, step)
};

interface RoomArgs {
    level?: string;
    room: string;
}
/** 一次删几间房时要确认的影响：几间房合成一份清单（与删除前的作品对照，与删区同一种写法）；`replaceWith` 见 `objectDeleteImpact`。 */
export const roomsDeleteImpact = (project: MapProject, ids: readonly string[], replaceWith?: string) =>
    ids.length ? objectDeleteImpact(project, {type: 'room', id: ids[0]}, ids, replaceWith) : [];
const roomRemove: MapCommand = {
    id: 'room.remove',
    workshop: 'map',
    summary:
        'Delete rooms with their enemies, items, models and trigger zones. Rooms attached to their exits stay as unattached drafts. The start room cannot be deleted.',
    params: z.strictObject({
        level: levelParam,
        rooms: z.array(z.string().describe('Room id')).describe('Room ids'),
        replaceWith: replaceWithParam,
        confirm: confirmParam
    }),
    example: {rooms: ['<room id>']},
    run: (draft, args: {level?: string; rooms: string[]; replaceWith?: string; confirm?: string[]}) => {
        const project = levelOf(draft, args.level);
        args.rooms.forEach((id, index) => {
            roomOf(project, id, 'rooms[' + index + ']');
            if (project.entryRoomId === id) throw new CommandFailure('FAILED', t('mapCanvas.menu.entryDelete'), 'rooms[' + index + ']');
        });
        const refusal = roomDeleteRefusal(project, args.rooms);
        if (refusal) throw new CommandFailure('FAILED', refusal, 'rooms');
        requireConfirmation(roomsDeleteImpact(project, args.rooms, args.replaceWith), args.confirm);
        if (args.rooms.length) replaceDeletedReferences(project, {type: 'room', id: args.rooms[0]}, args.rooms, args.replaceWith);
        for (const id of args.rooms) removeMapRoom(project, id);
    }
};
const roomAltitude: MapCommand = {
    id: 'room.setAltitude',
    workshop: 'map',
    summary: 'Set a room height in metres.',
    params: z.strictObject({
        level: levelParam,
        room: z.string().describe('Room id'),
        altitude: z.number().describe('Room height in metres; decimals allowed')
    }),
    example: {room: '<room id>', altitude: 1},
    run: (draft, args: RoomArgs & {altitude: number}, env) => {
        const project = levelOf(draft, args.level);
        roomOf(project, args.room);
        setRoomAltitude(project, args.room, args.altitude, env.profileOf);
        draft.focus?.(args.level, {type: 'room', id: args.room});
    }
};
/** 整区升降：区里每间房按它自己地形的一档（科技 3 m、矿区 6 m、服务区 2.5 m）一起加减，每间都走 `setRoomAltitude`。
 *  区里房间相对高差不变，区入口那条连接的高差变一档，仍在原版楼梯档上。有一间量不出档就整次拒绝，工程不变。 */
const zoneShiftAltitude: MapCommand = {
    id: 'zone.shiftAltitude',
    workshop: 'map',
    summary:
        'Raise or lower every room of a zone together by whole terrain steps (tech 3 m, mining 6 m, service 2.5 m); each room goes through room.setAltitude.',
    params: z.strictObject({
        level: levelParam,
        zone: z.string().describe('Zone id'),
        steps: z.number().int().describe('Whole steps; negative lowers')
    }),
    example: {zone: '<zone id>', steps: 1},
    run: (draft, args: {level?: string; zone: string; steps: number}, env) => {
        const project = levelOf(draft, args.level);
        zoneOf(project, args.zone);
        const rooms = project.rooms.filter(room => room.zoneId === args.zone && room.tile);
        if (!rooms.length) throw new CommandFailure('FAILED', t('mapInspector.roomHeight.zoneEmpty'), 'zone');
        const moves = rooms.map(room => {
            const step = roomAltitudeStep(env.profileOf(room));
            if (step === null) throw new CommandFailure('FAILED', t('mapInspector.roomHeight.zoneNoStep'), 'zone');
            return {room, altitude: currentRoomAltitude(room) + args.steps * step};
        });
        // 先写上整区的高度，再逐间走 `setRoomAltitude`：它按最终高度复核钉住的连接件，区内两间房之间的钉不会因中途只挪了半区被清掉。
        for (const move of moves) move.room.tile!.altitude = move.altitude;
        for (const move of moves) setRoomAltitude(project, move.room.id, move.altitude, env.profileOf);
        draft.focus?.(args.level, {type: 'zone', id: args.zone});
        return {rooms: moves.length};
    }
};
const roomConnectionStyle: MapCommand = {
    id: 'room.setConnectionStyle',
    workshop: 'map',
    summary:
        'Pin the connection prefab of the door this room is entered through, or null for the automatic choice. map_read connections/<room id> lists the prefabs it takes.',
    params: z.strictObject({
        level: levelParam,
        room: z.string().describe('Room id'),
        prefab: z.string().describe('Connection prefab path; omitted = game choice').optional()
    }),
    example: {room: '<room id>'},
    run: (draft, args: RoomArgs & {prefab?: string}, env) => {
        const project = levelOf(draft, args.level);
        roomOf(project, args.room);
        setConnectionStyle(project, args.room, args.prefab ?? null, env.profileOf);
        draft.focus?.(args.level, {type: 'room', id: args.room});
    }
};
const roomSetEntryDoorway: MapCommand = {
    id: 'room.setEntryDoorway',
    workshop: 'map',
    summary:
        'Re-attach a connected room through another of its doorways. The upstream exit and the door kind stay; rooms downstream move with it, and the result lists them. A room with a marked entrance keeps it.',
    params: z.strictObject({
        level: levelParam,
        room: z.string().describe('Room id'),
        doorway: z.string().describe('Doorway id of that room (read exits/<room id>)')
    }),
    example: {room: '<room id>', doorway: '<doorway id>'},
    run: (draft, args: RoomArgs & {doorway: string}, env) => {
        const project = levelOf(draft, args.level);
        roomOf(project, args.room);
        const swap = swapEntryDoorway(withResolvedPlacements(project, env.profileOf), args.room, args.doorway, env.profileOf);
        if (!swap.ok) throw new CommandFailure('FAILED', t(layoutReasonKey(swap.reason) as never), 'doorway');
        Object.assign(project, swap.project);
        draft.focus?.(args.level, {type: 'room', id: args.room});
        return {moved: swap.moved};
    }
};
const roomMoveToZone: MapCommand = {
    id: 'room.moveToZone',
    workshop: 'map',
    summary: 'Move a room into another zone it can join without moving on the grid.',
    params: z.strictObject({level: levelParam, room: z.string().describe('Room id'), zone: z.string().describe('Target zone id')}),
    example: {room: '<room id>', zone: '<zone id>'},
    run: (draft, args: RoomArgs & {zone: string}, env) => {
        const project = levelOf(draft, args.level),
            grid = withResolvedPlacements(project, env.profileOf);
        roomOf(project, args.room);
        zoneOf(project, args.zone);
        if (!zoneMoveTargets(grid, args.room, env.profileOf).includes(args.zone)) throw new CommandFailure('FAILED', t('map.exitZoneNotAllowed'), 'zone');
        // 换区域前先把推出来的格位落定，房间不会因为换区域而在网格上挪位。
        const tiles = new Map(grid.rooms.map(row => [row.id, row.tile]));
        for (const room of project.rooms) if (!room.tile && tiles.get(room.id)) room.tile = tiles.get(room.id);
        setRoomZone(project, args.room, args.zone);
        draft.focus?.(args.level, {type: 'room', id: args.room});
    }
};

interface RoomReplaceArgs {
    level?: string;
    room: string;
    template: string;
    rotation?: number;
    connections?: {room: string; doorway: string; plug?: string}[];
    follow?: boolean;
    upgrade?: boolean;
}
const replacementText = (reason: string) => t(('map.replacement.reason.' + reason) as never);
const roomReplaceTemplate: MapCommand = {
    id: 'room.replaceTemplate',
    workshop: 'map',
    summary:
        "Swap a placed room's template (a vanilla room, or one of the player's saved rooms, including a newer saved version of the same room) while keeping the room, its zone, connections and placed objects. The start room takes any start or expansion room. Every existing connection must fit the new template where the room stands; when exactly one way fits at the current rotation it is used, otherwise nothing changes and the failure lists the rotations and the doorways each connection can take: pass rotation and connections. When no doorway meets a connection where the neighbour stands, the failure says, connection by connection, which doorway misses which room and by how much, or which room the new template overlaps. With follow the rooms after this one move along (rigidly, with everything in them) so their doors meet again; ask the player first. If a moved room would overlap another room or come loose, nothing changes and the failure names them.",
    params: z.strictObject({
        level: levelParam,
        room: z.string().describe('Room id'),
        template: z.string().describe('Room template id or saved room id (read catalog/rooms; saved rooms are listed there with source mine)'),
        rotation: z.number().describe('Rotation of the new room in degrees; omitted = the current one').optional(),
        connections: z
            .array(
                z.strictObject({
                    room: z.string().describe('Id of the neighbouring room on that connection'),
                    doorway: z.string().describe('Doorway id of the new template that connection uses'),
                    plug: z.string().describe('Connection prefab to keep; omitted = game choice').optional()
                })
            )
            .describe('Doorway for each connection; connections with a single option may be left out')
            .optional(),
        follow: z.boolean().describe('Let the rooms after this one move along so their doors meet the new doorways; default false').optional(),
        upgrade: z
            .boolean()
            .describe(
                'Only for the newest saved version of this same room (template = its saved room id): the room stays where it stands; connections whose doorway the new version still has there are kept, the others are disconnected and returned as released for the player to reconnect. Ask the player first'
            )
            .optional()
    }),
    example: {room: '<room id>', template: '<template id>'},
    prepare: async (args: RoomReplaceArgs, env, draft) => {
        const project = levelOf(draft, args.level),
            room = roomOf(project, args.room),
            sources = await env.roomSources();
        const native = env.templates.find(row => row.id === args.template);
        let template: NativeRoomTemplate, prepared: RoomReplacementPrepared;
        if (native) {
            template = native;
            prepared = await nativeMapRoom(native, room.zoneId, sources);
        } else {
            // A saved room by its work id: the same lookup and closure check as room.add, so the head (newest) version is the one offered.
            const saved = await env.customEntry(args.template),
                anchor = saved && (saved.project.rooms.find(row => row.id === saved.project.entryRoomId) ?? saved.project.rooms[0]);
            if (!saved || !anchor?.reference || !saved.project.roomLibrary) throw notFound('Room template ' + args.template, 'template');
            prepared = {room: anchor, roomLibrary: await availableRoomArchive(sources, saved.project.roomLibrary, [anchor.reference])};
            template = {id: roomIdentity(anchor.reference), name: anchor.name, kind: isStartRoom(anchor, env.templates) ? 'entry' : 'room', room: anchor};
        }
        if (!replacementCandidate(project, room.id, template, env.templates))
            throw new CommandFailure(
                'FAILED',
                room.id !== project.entryRoomId && template.kind === 'entry' ? replacementText('replacement-entry-kind') : replacementText('unknown'),
                'template'
            );
        return {template, prepared};
    },
    run: (draft, args: RoomReplaceArgs, env, prepared: {template: NativeRoomTemplate; prepared: RoomReplacementPrepared}) => {
        const project = levelOf(draft, args.level),
            room = roomOf(project, args.room);
        if (args.upgrade) {
            let upgraded: ReturnType<typeof applyRoomUpgrade>;
            try {
                upgraded = applyRoomUpgrade(
                    deepCopyForgeJson(project),
                    room.id,
                    prepared.prepared,
                    prepared.template,
                    env.profileOf,
                    draft.rundown.roomLibrary
                );
            } catch (error) {
                const reason = error instanceof Error ? error.message : '';
                if (!reason.startsWith('replacement-')) throw error;
                throw new CommandFailure('FAILED', replacementText(reason), 'template');
            }
            const released = replacementProblemTexts(project, room.id, upgraded.released, env.profileOf);
            Object.assign(project, upgraded.project);
            draft.rundown.roomLibrary = commitRoomArchive(draft.rundown.roomLibrary, prepared.prepared.roomLibrary);
            draft.focus?.(args.level, {type: 'room', id: room.id});
            return {roomId: room.id, released};
        }
        const analysis = analyzeRoomReplacement(project, room.id, prepared.template, env.profileOf, args.follow === true);
        const problems = (list: Parameters<typeof replacementProblemTexts>[2]) => replacementProblemTexts(project, room.id, list, env.profileOf).join(' ');
        if (analysis.status === 'impossible')
            throw new CommandFailure(
                'FAILED',
                [replacementText(analysis.reason ?? 'unknown'), problems(analysis.problems ?? [])].filter(Boolean).join(' '),
                'template'
            );
        // 连接按相邻房间点名：进来的那条是父房间，出去的是子房间。
        const neighbour = (childRoomId: string) => (childRoomId === room.id ? room.connection!.fromRoomId : childRoomId);
        const options = analysis.rotations
            .map(
                row =>
                    row.rotation +
                    '°: ' +
                    row.edges.map(edge => neighbour(edge.childRoomId) + ' → ' + edge.options.map(option => option.doorwayId).join('/')).join(', ')
            )
            .join('; ');
        let choice = args.rotation === undefined && !args.connections ? analysis.automaticChoice : undefined;
        if (!choice) {
            const rotation = analysis.rotations.find(row => row.rotation === (args.rotation ?? room.tile?.rotation));
            if (!rotation)
                throw new CommandFailure(
                    'BAD_ARGS',
                    replacementText('replacement-choice-required') + ' Rotations and doorways that fit: ' + options,
                    'rotation'
                );
            const given = (args.connections ?? []).map(row => {
                const edge = rotation.edges.find(edge => neighbour(edge.childRoomId) === row.room);
                if (!edge) throw new CommandFailure('BAD_ARGS', 'Room ' + row.room + ' is not connected to this room', 'connections');
                return {childRoomId: edge.childRoomId, doorwayId: row.doorway, ...(row.plug ? {plugPrefab: row.plug} : {})};
            });
            choice = {rotation: rotation.rotation, mappings: withSoleOptions(rotation.edges, given)};
        }
        let next: MapProject;
        try {
            // The draft is a live proxy; the replacement builds its detached result from a plain copy.
            next = applyRoomReplacement(
                deepCopyForgeJson(project),
                room.id,
                prepared.prepared,
                prepared.template,
                env.profileOf,
                choice,
                draft.rundown.roomLibrary,
                args.follow === true
            );
        } catch (error) {
            if (error instanceof RoomReplacementRefusal)
                throw new CommandFailure('FAILED', replacementText(error.message) + ' ' + problems(error.problems), 'follow');
            const reason = error instanceof Error ? error.message : '';
            if (!reason.startsWith('replacement-')) throw error;
            throw new CommandFailure('FAILED', replacementText(reason) + ' Rotations and doorways that fit: ' + options, 'connections');
        }
        Object.assign(project, next);
        draft.rundown.roomLibrary = commitRoomArchive(draft.rundown.roomLibrary, prepared.prepared.roomLibrary);
        draft.focus?.(args.level, {type: 'room', id: room.id});
        return {roomId: room.id, rotation: choice.rotation};
    }
};

/** The author's tags of a room or zone (the inspector's tag field): free words like "main route" or "supply".
 *  Each tag is not blank; the list and each tag have no length cap. */
export const authorTagsParam = z
    .array(z.string().trim().min(1))
    .describe('The whole tag list, replacing the old one; empty clears. Free words, e.g. main route, supply, optional');
const roomSetTags: MapCommand = {
    id: 'room.setTags',
    workshop: 'map',
    summary: "Set a room's author tags (what the room is for in this level); level/rooms and catalog/objects show and search them.",
    params: z.strictObject({level: levelParam, room: z.string().describe('Room id'), tags: authorTagsParam}),
    example: {room: '<room id>', tags: ['supply']},
    run: (draft, args: RoomArgs & {tags: string[]}) => {
        roomOf(levelOf(draft, args.level), args.room).tags = [...new Set(args.tags)];
        draft.focus?.(args.level, {type: 'room', id: args.room});
    }
};
const roomRename: MapCommand = {
    id: 'room.rename',
    workshop: 'map',
    summary: "Rename a room (the name field of the room's inspector); an empty name goes back to the template name.",
    params: z.strictObject({level: levelParam, room: z.string().describe('Room id'), name: z.string().describe('New name')}),
    example: {room: '<room id>', name: 'Generator hall'},
    run: (draft, args: RoomArgs & {name: string}) => {
        roomOf(levelOf(draft, args.level), args.room).name = args.name;
        draft.focus?.(args.level, {type: 'room', id: args.room});
    }
};
/** 换房间进入门的门型（属性面板「连接方式」与「门型」）：只换门型、切出新区域或并回父区域，与界面同一个 `setConnectionKind`。
 *  并回时撤掉的门、钥匙、挂载和留下的区域设置照实回给调用方（界面在通知里列出，一次撤销整体恢复）。 */
const roomSetDoorKind: MapCommand = {
    id: 'room.setDoorKind',
    workshop: 'map',
    summary:
        "Change the door a room is entered through: none or weak keep it in its zone (a security or apex door turned into one merges its zone back into the parent zone), security or apex split the room and the rooms behind it into a new child zone. Only kinds the doorway can take are accepted (exits/<room id> of the room before lists them). A merge removes that zone's door, its key cards and the behaviors on it; the result lists them.",
    params: z.strictObject({
        level: levelParam,
        room: z.string().describe('Room id'),
        kind: z.enum(attachDoorKinds).describe('none, weak, security or apex')
    }),
    example: {room: '<room id>', kind: 'security'},
    prepare: (_args, env) => env.gameData(),
    run: (draft, args: RoomArgs & {kind: ChangeableDoorKind}, env, defaults: NativeGameData) => {
        const project = levelOf(draft, args.level),
            room = roomOf(project, args.room);
        if (room.connection?.kind === args.kind) return {outcome: 'kind', zoneId: room.zoneId};
        const grid = withResolvedPlacements(project, env.profileOf),
            cell = grid.rooms.find(row => row.id === room.id)!;
        if (!connectionWithKind(grid, cell, args.kind, env.profileOf))
            throw new CommandFailure('FAILED', 'This doorway cannot take a ' + args.kind + ' door', 'kind');
        const candidate = deepCopyForgeJson(project),
            tiles = new Map(grid.rooms.map(row => [row.id, row.tile]));
        for (const row of candidate.rooms) if (!row.tile && tiles.get(row.id)) row.tile = tiles.get(row.id);
        const change = setConnectionKind(candidate, room.id, args.kind, env.profileOf, {
            doorName: t('map.doorLabel', {n: project.doors.length + 1}),
            defaults
        });
        persistMapProject(candidate, draft.rundown.roomLibrary!);
        Object.assign(project, candidate);
        draft.focus?.(args.level, {type: 'room', id: room.id});
        return change;
    }
};
/** 结构图的「改挂」：把房间连同它后面的房间接到另一扇空门洞上（`startRoomDrag` 算出的能接门洞，`moveRoom` 落位），与界面同一对函数。 */
const roomReattach: MapCommand = {
    id: 'room.reattach',
    workshop: 'map',
    summary:
        'Re-attach a room, with the rooms behind it, to another free exit (the graph\'s "Re-attach"): it keeps its door kind and moves rigidly so its entrance meets that exit. The start room cannot move. When the exit takes no doorway of the room, nothing changes.',
    params: z.strictObject({
        level: levelParam,
        room: z.string().describe('Room id of the room to move'),
        to: z
            .strictObject({room: z.string().describe('Room id'), doorway: z.string().describe('Doorway id of that room (read exits/<room id>)')})
            .describe('The free exit to attach to')
    }),
    example: {room: '<room id>', to: {room: '<room id>', doorway: '<doorway id>'}},
    run: (draft, args: RoomArgs & {to: {room: string; doorway: string}}, env) => {
        const project = levelOf(draft, args.level);
        roomOf(project, args.room);
        roomOf(project, args.to.room, 'to.room');
        const grid = withResolvedPlacements(project, env.profileOf),
            drag = startRoomDrag(grid, args.room, env.profileOf);
        if (!drag) throw new CommandFailure('FAILED', 'This room cannot be moved (the start room, a layer root or a room without a cell)', 'room');
        const snap = drag.attach(args.to.room, args.to.doorway);
        if (!snap) throw new CommandFailure('FAILED', t('map.exitZoneNotAllowed'), 'to.doorway');
        const tiles = new Map(grid.rooms.map(row => [row.id, row.tile]));
        for (const room of project.rooms) if (!room.tile && tiles.get(room.id)) room.tile = tiles.get(room.id);
        moveRoom(project, drag, {tile: snap.tile, connection: snap.connection});
        draft.focus?.(args.level, {type: 'room', id: args.room});
        return {moved: drag.group};
    }
};
/** 两间房对齐的一对门洞：封住（默认）或连成回环（无门 / 弱门），与属性面板和结构图的回环选择同一个 `setRoomLink`。 */
const roomLink: MapCommand = {
    id: 'room.link',
    workshop: 'map',
    summary:
        "Choose what a doorway that lines up with another room's doorway does: sealed (the default) or a loop through no door or a weak door. exits/<room id> shows such doorways with meets (the other room and doorway, and the current choice).",
    params: z.strictObject({
        level: levelParam,
        room: z.string().describe('Room id'),
        doorway: z.string().describe('Doorway id of that room that meets another room'),
        choice: z.enum(['sealed', 'none', 'weak']).describe('sealed, none (open loop) or weak (loop through a weak door)')
    }),
    example: {room: '<room id>', doorway: '<doorway id>', choice: 'weak'},
    run: (draft, args: RoomArgs & {doorway: string; choice: RoomLinkChoice}, env) => {
        const project = levelOf(draft, args.level);
        roomOf(project, args.room);
        const grid = withResolvedPlacements(project, env.profileOf),
            pairs = alignedDoorwayPairs(grid, env.profileOf);
        const pair = pairs.find(([a, b]) => [a, b].some(end => end.roomId === args.room && end.doorwayId === args.doorway));
        if (!pair) throw new CommandFailure('FAILED', 'This doorway does not line up with a doorway of another room', 'doorway');
        setRoomLink(project, {a: pair[0], b: pair[1]}, args.choice, new Set(pairs.map(([a, b]) => roomLinkId(a, b))));
        const other = pair[0].roomId === args.room && pair[0].doorwayId === args.doorway ? pair[1] : pair[0];
        draft.focus?.(args.level, {type: 'room', id: args.room});
        return {meets: {room: other.roomId, doorway: other.doorwayId}, choice: args.choice};
    }
};
/** 隔离门控制器开哪几扇门（主要 / 次要 / 附加），与检查器同一个 `setBulkheadControllerOption`；回读三项的状态。 */
const bulkheadLayers = ['main', 'secondary', 'overload'] as const;
const zoneSetBulkheadController: MapCommand = {
    id: 'zone.setBulkheadController',
    workshop: 'map',
    summary:
        "Set which bulkhead doors the bulkhead controller in a zone opens: main (a child zone of its own layer; name it with child when several fit), secondary or overload (the layer is built from this zone; only while that layer's first room is not attached elsewhere). Returns the three options with checked and, when one cannot change, why.",
    params: z.strictObject({
        level: levelParam,
        zone: z.string().describe('Zone id of the zone with the bulkhead controller'),
        layer: z.enum(bulkheadLayers).describe('main, secondary or overload'),
        on: z.boolean().describe('Open this door from the controller'),
        child: z.string().describe('For main: the child zone whose door it is; needed when several fit').optional()
    }),
    example: {zone: '<zone id>', layer: 'secondary', on: true},
    run: (draft, args: {level?: string; zone: string; layer: (typeof bulkheadLayers)[number]; on: boolean; child?: string}) => {
        const project = levelOf(draft, args.level);
        zoneOf(project, args.zone);
        if (args.child !== undefined) zoneOf(project, args.child, 'child');
        setBulkheadControllerOption(project, args.zone, bulkheadLayers.indexOf(args.layer) as BulkheadTargetLayer, args.on, args.child);
        draft.focus?.(args.level, {type: 'zone', id: args.zone});
        return {
            options: bulkheadOptionStates(project, args.zone).map(row => ({
                layer: bulkheadLayers[row.key],
                checked: row.checked,
                ...(row.child ? {child: row.child} : {}),
                ...(row.reason ? {locked: bulkheadOptionReasonText(row.reason)} : {})
            }))
        };
    }
};
export const roomCommands: readonly MapCommand[] = [
    roomAdd,
    roomDuplicate,
    roomRename,
    roomSetDoorKind,
    roomReattach,
    roomLink,
    zoneSetBulkheadController,
    roomRemove,
    roomReplaceTemplate,
    roomAltitude,
    zoneShiftAltitude,
    roomConnectionStyle,
    roomSetEntryDoorway,
    roomMoveToZone,
    roomSetTags
];
