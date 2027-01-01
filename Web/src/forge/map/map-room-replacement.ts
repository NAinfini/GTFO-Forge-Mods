/** A replacement changes one template, never the authored room or edge identities.
 * Analysis is read-only. Commit rechecks the complete mapping and builds a detached
 * project before the editor's single undoable transaction adopts it. */
import {deepCopyForgeJson} from '../json.ts';
import {isStartRoom, isStartTemplate} from './map-placement.ts';
import {roomTitleById} from './map-room-title.ts';
import {dimensionRootPrefab, dimensionRootRoom, staticDimensionZone} from './map-dimension-root.ts';
import type {MapProject, MapRoom, NativeRoomTemplate} from './map-types.ts';
import type {RoomLibraryArchive} from '../room/room-library-model.ts';
import {roomIdentity, validateRoomArchiveShape} from '../room/room-library-model.ts';
import {mergeRoomArchives} from '../room/room-library-sources.ts';
import {linkMapRoom} from './map-room-references.ts';
import {defaultRoomPartBindings} from '../room/room-resolution.ts';
import {roomDoorProfile, roomExpansionCandidate, roomExits, roomPrefab, type RoomDoorProfile} from '../room/room-door-match.ts';
import {
    connectionPlugPrefabs,
    dragGroup,
    fitAtExit,
    isRoomTurn,
    isTileShape,
    moveRoom,
    overlappingRooms,
    placedExits,
    roomAltitudeProfile,
    roomRoot,
    layoutIssues,
    samePlacement,
    turnPoint,
    yawOpposing,
    type MapRoomTile,
    type RoomTurn
} from './map-room-layout.ts';
import {normalizeYaw, sameYaw} from './yaw.ts';
import {roomConnectionIssues} from './map-room-topology.ts';
import {getLanguage, t} from '../../shared/i18n/i18n.ts';

type RoomReplacementReason =
    | 'replacement-room-missing'
    | 'replacement-template-invalid'
    | 'replacement-entry-kind'
    | 'replacement-room-untiled'
    | 'replacement-connection-invalid'
    | 'replacement-door-evidence-missing'
    | 'replacement-no-mapping'
    | 'replacement-choice-required'
    | 'replacement-choice-invalid'
    | 'replacement-template-mismatch';
interface RoomReplacementOption {
    doorwayId: string;
    plugPrefab?: string;
    /** Only when the author lets the rooms after this one follow: where the neighbour on this outgoing connection has to stand for its door
     *  to meet the new doorway. It and every room after it move there rigidly (`moveRoom`). Derived by the analysis, never taken from a caller. */
    move?: MapRoomTile;
}
/** Why a connection does not survive the new template, per connection and per room, for the author (dialog and `room.replaceTemplate`).
 *  `doorwayId` is this room's current doorway on that connection; `roomId` the neighbour on it. */
export type RoomReplacementProblem =
    | {kind: 'offset'; roomId: string; doorwayId: string; dx: number; dz: number; turn: number}
    | {kind: 'no-doorway'; roomId: string; doorwayId: string}
    | {kind: 'overlap'; roomId: string; otherRoomId: string}
    | {kind: 'detached'; roomId: string}
    /** Each of these connections alone finds a doorway, but not all of them at once: they compete for the same doorways. */
    | {kind: 'shared'; roomIds: string[]};
/** A replacement whose moved rooms would collide or come loose: nothing is applied, the problems name the rooms. */
export class RoomReplacementRefusal extends Error {
    constructor(readonly problems: RoomReplacementProblem[]) {
        super('replacement-follow-blocked');
    }
}
interface RoomReplacementMapping extends RoomReplacementOption {
    childRoomId: string;
}
export interface RoomReplacementChoice {
    rotation: RoomTurn;
    mappings: RoomReplacementMapping[];
}
interface RoomReplacementEdge {
    /** Connections are owned by their child room, including this room's incoming edge. */
    childRoomId: string;
    direction: 'incoming' | 'outgoing';
    oldDoorwayId: string;
    options: RoomReplacementOption[];
}
/** An edge with exactly one legal option has nothing to choose: keep `base` and fill those edges. Two or more stay open. */
export function withSoleOptions<O extends object>(
    edges: readonly {childRoomId: string; options: readonly O[]}[],
    base: readonly (O & {childRoomId: string})[] = []
): (O & {childRoomId: string})[] {
    return [
        ...base,
        ...edges
            .filter(edge => edge.options.length === 1 && !base.some(row => row.childRoomId === edge.childRoomId))
            .map(edge => ({childRoomId: edge.childRoomId, ...edge.options[0]!}))
    ];
}
interface RoomReplacementRotation {
    rotation: RoomTurn;
    edges: RoomReplacementEdge[];
    uniqueChoice?: RoomReplacementChoice;
}
interface RoomReplacementAnalysis {
    status: 'unique' | 'ambiguous' | 'impossible';
    reason: RoomReplacementReason | null;
    rotations: RoomReplacementRotation[];
    automaticChoice?: RoomReplacementChoice;
    /** With `replacement-no-mapping`: what goes wrong at the room's current rotation, connection by connection. */
    problems?: RoomReplacementProblem[];
}
/** Prepared through the existing trusted native or saved-room source loader. */
export type RoomReplacementPrepared = {room: MapRoom; roomLibrary: RoomLibraryArchive};
type ProfileOf = (room: MapRoom) => RoomDoorProfile;
const failure = (reason: RoomReplacementReason): RoomReplacementAnalysis => ({status: 'impossible', reason, rotations: []});
const optionEqual = (a: RoomReplacementOption, b: RoomReplacementOption) => a.doorwayId === b.doorwayId && a.plugPrefab === b.plugPrefab;

/** Saved native-derived rooms carry a prefab reference, not the published socket
 * descriptor. Read the same published evidence used for native map instances. */
export function replacementProfile(candidate: NativeRoomTemplate, profileOf: ProfileOf): RoomDoorProfile {
    const profile = roomDoorProfile(candidate);
    return !profile.doors.length &&
        candidate.room?.reference &&
        !Reflect.has(candidate.room, 'build') &&
        !candidate.room.connectors?.length &&
        !candidate.room.portals?.length &&
        !Reflect.has(candidate, 'descriptor')
        ? profileOf(candidate.room as MapRoom)
        : profile;
}

/** Find at most two solutions to prove uniqueness. This does not truncate the
 * public options: each option is separately tested for a complete matching. */
function solutions(edges: readonly RoomReplacementEdge[], limit: number, fixed?: RoomReplacementMapping): RoomReplacementMapping[][] {
    const ordered = [...edges].sort((a, b) => a.options.length - b.options.length),
        found: RoomReplacementMapping[][] = [];
    const used = new Set<string>(),
        mapping = new Map<string, RoomReplacementMapping>();
    const visit = (index: number) => {
        if (found.length >= limit) return;
        if (index === ordered.length) {
            found.push(edges.map(edge => ({...mapping.get(edge.childRoomId)!})));
            return;
        }
        const edge = ordered[index];
        for (const option of edge.options) {
            if (used.has(option.doorwayId) || (fixed?.childRoomId === edge.childRoomId && !optionEqual(fixed, option))) continue;
            used.add(option.doorwayId);
            mapping.set(edge.childRoomId, {childRoomId: edge.childRoomId, ...option});
            visit(index + 1);
            mapping.delete(edge.childRoomId);
            used.delete(option.doorwayId);
            if (found.length >= limit) return;
        }
    };
    visit(0);
    return found;
}

/** Every buildable doorway pair of one connection with the new template at `tile`, and where the moving end (the neighbour on an outgoing
 *  connection, this room on its incoming one) would have to stand. Uses actual doorway pairs and native plug pools; a retained approved
 *  plug wins over replacing it, otherwise every approved plug is offered to the author. */
function edgePairs(
    project: MapProject,
    room: MapRoom,
    child: MapRoom,
    candidate: RoomDoorProfile,
    tile: MapRoomTile,
    profileOf: ProfileOf
): {option: RoomReplacementOption; tile: MapRoomTile; same: boolean}[] {
    const edge = child.connection!,
        incoming = child.id === room.id;
    const source = incoming ? project.rooms.find(row => row.id === edge.fromRoomId) : room;
    if (!source) return [];
    const sourceTile = incoming ? source.tile : tile,
        targetTile = incoming ? tile : child.tile;
    if (!sourceTile || !targetTile) return [];
    const sourceProfile = roomAltitudeProfile(incoming ? profileOf(source) : candidate, sourceTile),
        targetProfile = roomAltitudeProfile(incoming ? candidate : profileOf(child), targetTile);
    const pairs: {option: RoomReplacementOption; tile: MapRoomTile; same: boolean}[] = [];
    const sourceExits = placedExits(incoming ? profileOf(source) : candidate, sourceTile).exits.filter(
        exit => !incoming || exit.doorway.id === edge.fromDoorwayId
    );
    for (const exit of sourceExits) {
        for (const targetDoor of targetProfile.doors.filter(door => incoming || door.id === edge.doorwayId)) {
            const fits = fitAtExit(sourceProfile, sourceTile, exit, {...targetProfile, doors: [targetDoor]}, edge.kind).fits;
            // Bulkhead roots sit at their own layout origin: the native assembler checks only the doorway pair.
            const fit = fits.find(row => edge.kind === 'bulkhead' || samePlacement(row.tile, targetTile)) ?? fits[0];
            if (!fit) continue;
            const sourceDoor = sourceProfile.doors.find(door => door.id === exit.doorway.id)!;
            const plugs = connectionPlugPrefabs(edge.kind, sourceProfile, targetProfile, sourceDoor, targetDoor);
            if (!plugs.length) continue;
            const plugPrefab = edge.plugPrefab && plugs.includes(edge.plugPrefab.toLowerCase()) ? edge.plugPrefab : undefined;
            pairs.push({
                option: {doorwayId: incoming ? targetDoor.id : sourceDoor.id, ...(plugPrefab ? {plugPrefab} : {})},
                tile: {
                    ...fit.tile,
                    ...(targetTile.altitude !== undefined ? {altitude: targetTile.altitude} : {}),
                    ...(targetTile.areaSeeds ? {areaSeeds: targetTile.areaSeeds} : {})
                },
                same: edge.kind === 'bulkhead' || samePlacement(fit.tile, targetTile)
            });
        }
    }
    return pairs;
}
/** The doorways a connection can take. Normally only where the neighbour stands; with `follow` an outgoing connection may also be met by
 *  moving the neighbour and the rooms after it (the option carries `move`). This room itself never moves: its incoming connection must fit in place. */
function edgeOptions(
    project: MapProject,
    room: MapRoom,
    child: MapRoom,
    candidate: RoomDoorProfile,
    tile: MapRoomTile,
    profileOf: ProfileOf,
    follow: boolean
): RoomReplacementOption[] {
    const movable = follow && child.id !== room.id && child.connection!.kind !== 'bulkhead';
    const options: RoomReplacementOption[] = [];
    // A doorway that fits in place wins over moving for it.
    for (const pair of edgePairs(project, room, child, candidate, tile, profileOf).sort((a, b) => +b.same - +a.same)) {
        if (!pair.same && !movable) continue;
        const option = pair.same ? pair.option : {...pair.option, move: pair.tile};
        if (!options.some(other => optionEqual(option, other))) options.push(option);
    }
    return options;
}
/** What goes wrong for each connection at `tile`: no doorway of the new template can take it, or the doors miss each other (by how much,
 *  measured where the moving end would have to stand); and which rooms the new template overlaps where it stands. */
function replacementProblems(
    project: MapProject,
    room: MapRoom,
    incident: readonly MapRoom[],
    candidate: RoomDoorProfile,
    tile: MapRoomTile,
    profileOf: ProfileOf
): RoomReplacementProblem[] {
    const problems: RoomReplacementProblem[] = [];
    for (const child of incident) {
        const edge = child.connection!,
            incoming = child.id === room.id,
            roomId = incoming ? edge.fromRoomId : child.id,
            doorwayId = incoming ? edge.doorwayId : edge.fromDoorwayId,
            moving = incoming ? tile : child.tile!;
        const pairs = edgePairs(project, room, child, candidate, tile, profileOf);
        if (pairs.some(pair => pair.same)) continue;
        const [mx, , mz] = roomRoot(moving);
        const gaps = pairs.map(pair => {
            const [x, , z] = roomRoot(pair.tile);
            return {dx: x - mx, dz: z - mz, turn: normalizeYaw(pair.tile.rotation - moving.rotation)};
        });
        const nearest = gaps.sort((a, b) => Math.hypot(a.dx, a.dz) - Math.hypot(b.dx, b.dz))[0];
        problems.push(nearest ? {kind: 'offset', roomId, doorwayId, ...nearest} : {kind: 'no-doorway', roomId, doorwayId});
    }
    const placed = {...project, rooms: project.rooms.map(row => (row.id === room.id ? {...row, tile} : row))};
    for (const pair of overlappingRooms(placed, [room.id], row => (row.id === room.id ? candidate : profileOf(row))))
        problems.push({kind: 'overlap', roomId: room.id, otherRoomId: pair.otherRoomId});
    return problems;
}
/** One sentence per problem, shared by the replace dialog and `room.replaceTemplate`. Doorways are numbered as in the room's doorway list. */
export function replacementProblemTexts(
    project: MapProject,
    roomId: string,
    problems: readonly RoomReplacementProblem[],
    profileOf: ProfileOf,
    templates: readonly NativeRoomTemplate[] = []
): string[] {
    const roomLabel = (id: string) => roomTitleById(project, templates, id) ?? id;
    const room = project.rooms.find(row => row.id === roomId),
        doors = room ? roomExits(profileOf(room)).doors : [];
    const door = (id: string) => doors.findIndex(row => row.id === id) + 1 || id;
    return problems.map(problem => {
        const key = 'map.replacement.problem.';
        if (problem.kind === 'overlap') return t((key + 'overlap') as never, {room: roomLabel(problem.roomId), other: roomLabel(problem.otherRoomId)} as never);
        if (problem.kind === 'detached') return t((key + 'detached') as never, {room: roomLabel(problem.roomId)} as never);
        if (problem.kind === 'shared')
            return t((key + 'shared') as never, {rooms: new Intl.ListFormat(getLanguage()).format(problem.roomIds.map(roomLabel))} as never);
        const params = {door: door(problem.doorwayId), room: roomLabel(problem.roomId)};
        if (problem.kind === 'no-doorway') return t((key + 'noDoorway') as never, params as never);
        const distance = Math.round(Math.hypot(problem.dx, problem.dz) * 10) / 10;
        return problem.turn
            ? t((key + 'offsetTurn') as never, {...params, distance, degrees: Math.abs(problem.turn)} as never)
            : t((key + 'offset') as never, {...params, distance} as never);
    });
}

/** A saved room can stand in this place at all (single and batch replacement): not an area section, and a static dimension's root keeps its site. */
export function savedReplacementUsable(project: MapProject, roomId: string, saved: MapRoom): boolean {
    const room = project.rooms.find(row => row.id === roomId);
    return !!room && !saved.sourceArea && !(dimensionRootRoom(project, roomId) && staticDimensionZone(project, room.zoneId));
}
/** Which templates the replace-template dialog and `room.replaceTemplate` offer for this room: one rule for both. A vanilla template of another
 *  prefab (the start room takes any start or expansion room, a dimension's first room only legal dimension roots); a saved room other than the
 *  exact version in place (a newer version of the same room counts), where an elevator shaft only replaces the start room. Whether the
 *  connections fit is `analyzeRoomReplacement`'s question. */
export function replacementCandidate(project: MapProject, roomId: string, candidate: NativeRoomTemplate, templates: readonly NativeRoomTemplate[]): boolean {
    const room = project.rooms.find(row => row.id === roomId);
    if (!room) return false;
    const entry = roomId === project.entryRoomId;
    if (candidate.room?.reference) {
        if (room.reference && roomIdentity(room.reference) === roomIdentity(candidate.room.reference)) return false;
        return savedReplacementUsable(project, roomId, candidate.room as MapRoom) && (entry || !isStartRoom(candidate.room as MapRoom, templates));
    }
    if (roomPrefab(candidate) === roomPrefab(room)) return false;
    const expansion = roomExpansionCandidate(candidate as Parameters<typeof roomExpansionCandidate>[0]);
    return entry ? candidate.kind === 'entry' || expansion : expansion && (!dimensionRootRoom(project, roomId) || dimensionRootPrefab(candidate.sourcePrefab));
}

/** `follow`: the author agreed that the rooms after this one may move along so their doors meet the new doorways again. */
export function analyzeRoomReplacement(
    project: MapProject,
    roomId: string,
    candidate: NativeRoomTemplate,
    profileOf: ProfileOf,
    follow = false
): RoomReplacementAnalysis {
    const room = project.rooms.find(row => row.id === roomId);
    if (!room) return failure('replacement-room-missing');
    if (!roomPrefab(candidate) || candidate.sourceArea || (candidate.kind !== 'room' && candidate.kind !== 'entry'))
        return failure('replacement-template-invalid');
    // 电梯井只能当起始房间；起始房间可以换成任意房间。
    if (room.id !== project.entryRoomId && isStartTemplate(candidate)) return failure('replacement-entry-kind');
    if (!room.tile || !isTileShape(room.tile)) return failure('replacement-room-untiled');
    const incident = project.rooms.filter(child => (child.id === roomId && child.connection) || child.connection?.fromRoomId === roomId);
    if (roomConnectionIssues(project).some(issue => issue.roomIds.includes(roomId))) return failure('replacement-connection-invalid');
    const profile = replacementProfile(candidate, profileOf),
        oldProfile = profileOf(room);
    // 门洞只用来承接这间房现有的连接：没有连接时，没有门洞的房间也能换进来。
    if (!profile.facts || (incident.length && !profile.doors.length) || new Set(profile.doors.map(door => door.id)).size !== profile.doors.length)
        return failure('replacement-door-evidence-missing');
    if (
        incident.some(
            child => !oldProfile.doors.some(door => door.id === (child.id === roomId ? child.connection!.doorwayId : child.connection!.fromDoorwayId))
        )
    )
        return failure('replacement-door-evidence-missing');
    const rotations: RoomReplacementRotation[] = [];
    // 候选转向：让新房间的某扇门正对相邻房间那扇门的朝向（另加当前转向）。
    const turns: number[] = [room.tile.rotation];
    for (const child of incident) {
        const edge = child.connection!,
            incoming = child.id === roomId,
            other = incoming ? project.rooms.find(row => row.id === edge.fromRoomId) : child;
        const door = other?.tile ? profileOf(other).doors.find(row => row.id === (incoming ? edge.fromDoorwayId : edge.doorwayId)) : undefined;
        if (!other?.tile || !door) continue;
        const facing = turnPoint(door.outward, other.tile.rotation);
        for (const own of profile.doors) {
            const yaw = yawOpposing(own.outward, facing);
            if (yaw !== null && !turns.some(turn => sameYaw(turn, yaw))) turns.push(yaw);
        }
    }
    let starved: string[] | null = null;
    for (const rotation of turns) {
        const edges: RoomReplacementEdge[] = incident.map(child => ({
            childRoomId: child.id,
            direction: child.id === roomId ? 'incoming' : 'outgoing',
            oldDoorwayId: child.id === roomId ? child.connection!.doorwayId : child.connection!.fromDoorwayId,
            options: edgeOptions(project, room, child, profile, {...room.tile!, rotation}, profileOf, follow)
        }));
        const matches = solutions(edges, 2);
        if (!matches.length) {
            if (sameYaw(rotation, room.tile!.rotation) && edges.length > 1 && edges.every(edge => edge.options.length))
                starved = edges.map(edge => (edge.direction === 'incoming' ? room.connection!.fromRoomId : edge.childRoomId));
            continue;
        }
        // An individually fitting doorway can still starve another edge. Only
        // offer values that participate in at least one complete injective map.
        for (const edge of edges) edge.options = edge.options.filter(option => solutions(edges, 1, {childRoomId: edge.childRoomId, ...option}).length > 0);
        rotations.push({rotation, edges, ...(matches.length === 1 ? {uniqueChoice: {rotation, mappings: matches[0]}} : {})});
    }
    if (!rotations.length)
        return {
            ...failure('replacement-no-mapping'),
            problems: [
                ...replacementProblems(project, room, incident, profile, room.tile, profileOf),
                ...(starved ? [{kind: 'shared' as const, roomIds: starved}] : [])
            ]
        };
    const automaticChoice = rotations.find(row => sameYaw(row.rotation, room.tile!.rotation))?.uniqueChoice;
    return {
        status: automaticChoice ? 'unique' : 'ambiguous',
        reason: automaticChoice ? null : 'replacement-choice-required',
        rotations,
        ...(automaticChoice ? {automaticChoice} : {})
    };
}

/** Reject stale, partial, duplicate and fabricated selections before touching a
 * project. A caller can retain the original object on any failure, including a
 * resource/archive failure, without rolling back partially rewritten children. */
function lockedReplacementGeometry(roomId: string, prepared: RoomReplacementPrepared, candidate: NativeRoomTemplate, profileOf: ProfileOf): MapRoom {
    validateRoomArchiveShape(prepared.roomLibrary);
    const reference = prepared.room.reference,
        record = reference ? prepared.roomLibrary.rooms.find(row => roomIdentity(row.reference) === roomIdentity(reference)) : undefined;
    const local =
        record &&
        candidate.id === roomIdentity(record.reference) &&
        candidate.room?.reference &&
        roomIdentity(candidate.room.reference) === roomIdentity(record.reference);
    const native =
        record &&
        record.resource.source.kind === 'native' &&
        record.resource.source.sourceId === candidate.id &&
        record.document.native?.templateId === candidate.id;
    if (
        !record ||
        (!local && !native) ||
        (!local && roomPrefab(record.document) !== roomPrefab(candidate)) ||
        record.document.native?.sourceArea ||
        roomPrefab(prepared.room) !== roomPrefab(candidate)
    )
        throw Error('replacement-template-mismatch' satisfies RoomReplacementReason);
    // Re-materialize from the locked record, never from caller-supplied geometry. Default part identities follow the room they land in.
    const bindings = prepared.room.bindings,
        kept = bindings && !defaultRoomPartBindings(prepared.room.id, record, bindings) ? deepCopyForgeJson(bindings) : undefined;
    const geometry = linkMapRoom({id: roomId, name: prepared.room.name, zoneId: prepared.room.zoneId}, record, prepared.roomLibrary, kept);
    // An authored room goes into the game only as a part list; its doorways are its own exits.
    if (local && !record.document.build) throw Error('replacement-template-mismatch' satisfies RoomReplacementReason);
    // Both representations must identify the same sockets. Their geometry frames
    // are not interchangeable: the published elevator descriptor uses its native
    // grid socket while the room document carries the narrower visual footprint.
    const analyzedDoors = replacementProfile(candidate, profileOf).doors,
        lockedDoors = record.document.connectors.length ? record.document.connectors : native ? profileOf(geometry).doors : [];
    if (analyzedDoors.length !== lockedDoors.length || analyzedDoors.some(door => !lockedDoors.some(locked => locked.id === door.id)))
        throw Error('replacement-template-mismatch' satisfies RoomReplacementReason);
    if (local && JSON.stringify(roomDoorProfile(geometry)) !== JSON.stringify(roomDoorProfile(candidate)))
        throw Error('replacement-template-mismatch' satisfies RoomReplacementReason);
    return geometry;
}
/** `archive` holds the room's current geometry: a name still equal to that geometry's own name was never changed by the author and
 *  follows the new template; a name the author gave stays. */
function installGeometry(next: MapProject, roomId: string, geometry: MapRoom, archive?: RoomLibraryArchive | null): void {
    const room = next.rooms.find(row => row.id === roomId)!,
        reference = room.reference,
        old = reference && archive?.rooms.find(row => roomIdentity(row.reference) === roomIdentity(reference));
    if (old && room.name === old.document.name) room.name = geometry.name;
    const templateFields = ['size', 'items', 'sourcePrefab', 'sourceArea', 'reference', 'bindings', 'overrides', 'connectors', 'build', 'origin'] as const;
    for (const key of templateFields) Reflect.deleteProperty(room, key);
    for (const key of templateFields)
        if (key !== 'origin' && Object.hasOwn(geometry, key)) Reflect.set(room, key, deepCopyForgeJson(Reflect.get(geometry, key)));
    // This instance now uses the selected locked geometry, not its previous published pack.
}
export function applyRoomReplacement(
    project: MapProject,
    roomId: string,
    prepared: RoomReplacementPrepared,
    candidate: NativeRoomTemplate,
    profileOf: ProfileOf,
    choice?: RoomReplacementChoice,
    archive: RoomLibraryArchive | null | undefined = project.roomLibrary,
    follow = false
): MapProject {
    const analysis = analyzeRoomReplacement(project, roomId, candidate, profileOf, follow);
    if (analysis.status === 'impossible') throw Error(analysis.reason!);
    const selected = choice ?? analysis.automaticChoice;
    if (!selected) throw Error('replacement-choice-required' satisfies RoomReplacementReason);
    const rotation = analysis.rotations.find(row => sameYaw(row.rotation, selected.rotation));
    if (
        !rotation ||
        selected.mappings.length !== rotation.edges.length ||
        new Set(selected.mappings.map(row => row.childRoomId)).size !== rotation.edges.length ||
        new Set(selected.mappings.map(row => row.doorwayId)).size !== rotation.edges.length ||
        rotation.edges.some(
            edge => !selected.mappings.some(mapping => mapping.childRoomId === edge.childRoomId && edge.options.some(option => optionEqual(option, mapping)))
        )
    )
        throw Error('replacement-choice-invalid' satisfies RoomReplacementReason);
    const geometry = lockedReplacementGeometry(roomId, prepared, candidate, profileOf),
        next = deepCopyForgeJson(project);
    installGeometry(next, roomId, geometry, archive);
    const room = next.rooms.find(row => row.id === roomId)!;
    room.tile = {...room.tile!, rotation: selected.rotation};
    for (const mapping of selected.mappings) {
        const child = next.rooms.find(row => row.id === mapping.childRoomId)!,
            edge = child.connection!;
        if (child.id === roomId) edge.doorwayId = mapping.doorwayId;
        else edge.fromDoorwayId = mapping.doorwayId;
        if (mapping.plugPrefab) edge.plugPrefab = mapping.plugPrefab;
        else delete edge.plugPrefab;
    }
    // The rooms after a connection that only meets by moving go there rigidly, the way dragging a room carries them (their objects
    // are room-local and come along). Where they would land is the analysis's own answer for the chosen doorway.
    const moved: string[] = [];
    for (const mapping of selected.mappings) {
        const move = rotation.edges.find(edge => edge.childRoomId === mapping.childRoomId)!.options.find(option => optionEqual(option, mapping))!.move;
        if (!move) continue;
        const child = next.rooms.find(row => row.id === mapping.childRoomId)!,
            group = dragGroup(next, child).map(row => row.id);
        moveRoom(next, {roomId: child.id, group}, {tile: move});
        moved.push(...group);
    }
    if (moved.length) {
        // All or nothing: a moved room that now overlaps another room or comes loose refuses the whole replacement, naming them.
        const readProfile = (row: MapRoom) => (row.id === roomId ? replacementProfile(candidate, profileOf) : profileOf(row));
        const pairKey = (row: {roomId: string; otherRoomId: string}) => [row.roomId, row.otherRoomId].sort().join('\n');
        const before = new Set(overlappingRooms(project, moved, profileOf).map(pairKey));
        const detachedBefore = new Set(layoutIssues(project, profileOf).flatMap(issue => (issue.code === 'room-detached' ? issue.roomIds : [])));
        const problems: RoomReplacementProblem[] = [
            ...overlappingRooms(next, moved, readProfile)
                .filter(row => !before.has(pairKey(row)))
                .map(row => ({kind: 'overlap' as const, ...row})),
            ...layoutIssues(next, readProfile)
                .filter(issue => issue.code === 'room-detached' && !detachedBefore.has(issue.roomIds[0]!))
                .map(issue => ({kind: 'detached' as const, roomId: issue.roomIds[0]!}))
        ];
        if (problems.length) throw new RoomReplacementRefusal(problems);
    }
    // A standalone project carries its own archive; inside a rundown the editor adopts
    // prepared.roomLibrary at the rundown boundary, so nesting one here breaks saving.
    if (next.roomLibrary) next.roomLibrary = mergeRoomArchives(next.roomLibrary, prepared.roomLibrary);
    if (roomConnectionIssues(next).some(issue => issue.roomIds.includes(roomId))) throw Error('replacement-connection-invalid' satisfies RoomReplacementReason);
    return next;
}

/** 把一间自建房升到同一间房的新版本（替换流程的一种）：所有连接都能接上时与替换完全相同；接不上全部时，房间在原地、原朝向换上新版本，
 *  沿用原门洞号还能接上的连接保留，其余连接断开，并逐条交回作者（`released`，与替换失败时同一份问题句子），绝不静默丢掉。 */
export const newerRoomVersion = (room: Pick<MapRoom, 'reference'>, candidate: NativeRoomTemplate): boolean => {
    const reference = candidate.room?.reference;
    return !!room.reference && !!reference && room.reference.id === reference.id && roomIdentity(room.reference) !== roomIdentity(reference);
};
/** 升级时哪些连接留下、哪些断开（只读）：在原位、原朝向，沿用原门洞号能接上的留下。弹窗预览与提交读同一份。 */
export function planRoomUpgrade(
    project: MapProject,
    roomId: string,
    candidate: NativeRoomTemplate,
    profileOf: ProfileOf
): {kept: RoomReplacementMapping[]; released: RoomReplacementProblem[]; releasedRooms: string[]} {
    const room = project.rooms.find(row => row.id === roomId);
    if (!room) throw Error('replacement-room-missing' satisfies RoomReplacementReason);
    if (!newerRoomVersion(room, candidate)) throw Error('replacement-template-mismatch' satisfies RoomReplacementReason);
    if (!room.tile || !isTileShape(room.tile)) throw Error('replacement-room-untiled' satisfies RoomReplacementReason);
    if (roomConnectionIssues(project).some(issue => issue.roomIds.includes(roomId)))
        throw Error('replacement-connection-invalid' satisfies RoomReplacementReason);
    const profile = replacementProfile(candidate, profileOf),
        incident = project.rooms.filter(child => (child.id === roomId && child.connection) || child.connection?.fromRoomId === roomId);
    const kept: RoomReplacementMapping[] = [],
        released: RoomReplacementProblem[] = [],
        releasedRooms: string[] = [];
    for (const child of incident) {
        const incoming = child.id === roomId,
            doorwayId = incoming ? child.connection!.doorwayId : child.connection!.fromDoorwayId;
        const option = edgeOptions(project, room, child, profile, room.tile, profileOf, false).find(row => row.doorwayId === doorwayId);
        if (option) {
            kept.push({childRoomId: child.id, ...option});
            continue;
        }
        releasedRooms.push(child.id);
        const problems = replacementProblems(project, room, [child], profile, room.tile, profileOf).filter(problem => problem.kind !== 'overlap');
        released.push(...(problems.length ? problems : [{kind: 'no-doorway' as const, roomId: incoming ? child.connection!.fromRoomId : child.id, doorwayId}]));
    }
    return {kept, released, releasedRooms};
}
export function applyRoomUpgrade(
    project: MapProject,
    roomId: string,
    prepared: RoomReplacementPrepared,
    candidate: NativeRoomTemplate,
    profileOf: ProfileOf,
    archive: RoomLibraryArchive | null | undefined = project.roomLibrary
): {project: MapProject; released: RoomReplacementProblem[]} {
    const {kept, released, releasedRooms} = planRoomUpgrade(project, roomId, candidate, profileOf);
    if (analyzeRoomReplacement(project, roomId, candidate, profileOf).status === 'unique')
        return {project: applyRoomReplacement(project, roomId, prepared, candidate, profileOf, undefined, archive), released: []};
    const incident = [...kept.map(row => row.childRoomId), ...releasedRooms];
    const geometry = lockedReplacementGeometry(roomId, prepared, candidate, profileOf),
        next = deepCopyForgeJson(project);
    installGeometry(next, roomId, geometry, archive);
    for (const childId of incident) {
        const row = next.rooms.find(value => value.id === childId)!,
            mapping = kept.find(value => value.childRoomId === childId);
        if (!mapping) {
            delete row.connection;
            continue;
        }
        if (mapping.plugPrefab) row.connection!.plugPrefab = mapping.plugPrefab;
        else delete row.connection!.plugPrefab;
    }
    if (next.roomLibrary) next.roomLibrary = mergeRoomArchives(next.roomLibrary, prepared.roomLibrary);
    if (roomConnectionIssues(next).some(issue => issue.roomIds.includes(roomId))) throw Error('replacement-connection-invalid' satisfies RoomReplacementReason);
    return {project: next, released};
}

export interface RoomBatchReplacement {
    roomId: string;
    template: NativeRoomTemplate;
    prepared: RoomReplacementPrepared;
    rotation: RoomTurn;
}
interface RoomBatchConnection {
    fromDoorwayId: string;
    doorwayId: string;
    plugPrefab?: string;
}
export interface RoomBatchMapping extends RoomBatchConnection {
    childRoomId: string;
}
interface RoomBatchEdge {
    childRoomId: string;
    sourceRoomId: string;
    options: RoomBatchConnection[];
}
const batchOptionEqual = (a: RoomBatchConnection, b: RoomBatchConnection) =>
    a.fromDoorwayId === b.fromDoorwayId && a.doorwayId === b.doorwayId && a.plugPrefab === b.plugPrefab;

/** Both ends of an edge use the proposed locked geometry. No intermediate mixed
 * terrain is committed, and no room is moved to make a failed pairing work. */
export function analyzeRoomBatchReplacement(
    project: MapProject,
    changes: readonly RoomBatchReplacement[],
    profileOf: ProfileOf,
    archive: RoomLibraryArchive | null | undefined = project.roomLibrary
) {
    const ids = new Set(changes.map(row => row.roomId));
    if (!ids.size || ids.size !== changes.length || roomConnectionIssues(project).length) throw Error('replacement-connection-invalid');
    // Replaced parts are discarded by the same locked geometry installation.
    // Do not copy their old expanded meshes just to immediately overwrite them.
    const next = deepCopyForgeJson({...project, rooms: project.rooms.map(room => (ids.has(room.id) ? {...room, items: []} : room))}),
        profiles = new Map<string, RoomDoorProfile>();
    for (const change of changes) {
        const room = project.rooms.find(row => row.id === change.roomId);
        if (!room?.tile || !isTileShape(room.tile) || !isRoomTurn(change.rotation)) throw Error('replacement-room-untiled');
        if (room.id !== project.entryRoomId && isStartTemplate(change.template)) throw Error('replacement-entry-kind');
        if (change.template.sourceArea || !['room', 'entry'].includes(change.template.kind)) throw Error('replacement-template-invalid');
        installGeometry(next, room.id, lockedReplacementGeometry(room.id, change.prepared, change.template, profileOf), archive);
        next.rooms.find(row => row.id === room.id)!.tile = {...room.tile, rotation: change.rotation};
        profiles.set(room.id, replacementProfile(change.template, profileOf));
        if (next.roomLibrary) next.roomLibrary = mergeRoomArchives(next.roomLibrary, change.prepared.roomLibrary);
    }
    const readProfile = (room: MapRoom) => profiles.get(room.id) ?? profileOf(room),
        edges: RoomBatchEdge[] = [];
    for (const child of next.rooms) {
        const edge = child.connection;
        if (!edge || (!ids.has(child.id) && !ids.has(edge.fromRoomId))) continue;
        const source = next.rooms.find(row => row.id === edge.fromRoomId)!;
        if (!source.tile || !child.tile) throw Error('replacement-room-untiled');
        const a = roomAltitudeProfile(readProfile(source), source.tile),
            b = roomAltitudeProfile(readProfile(child), child.tile),
            options: RoomBatchConnection[] = [];
        for (const exit of placedExits(readProfile(source), source.tile).exits) {
            if (!ids.has(source.id) && exit.doorway.id !== edge.fromDoorwayId) continue;
            for (const door of b.doors) {
                if (!ids.has(child.id) && door.id !== edge.doorwayId) continue;
                if (
                    !fitAtExit(a, source.tile, exit, {...b, doors: [door]}, edge.kind).fits.some(
                        fit => edge.kind === 'bulkhead' || samePlacement(fit.tile, child.tile!)
                    )
                )
                    continue;
                const plugs = connectionPlugPrefabs(edge.kind, a, b, a.doors.find(row => row.id === exit.doorway.id)!, door);
                if (!plugs.length) continue;
                const plugPrefab = edge.plugPrefab && plugs.includes(edge.plugPrefab.toLowerCase()) ? edge.plugPrefab : undefined;
                const option = {fromDoorwayId: exit.doorway.id, doorwayId: door.id, ...(plugPrefab ? {plugPrefab} : {})};
                if (!options.some(row => batchOptionEqual(row, option))) options.push(option);
            }
        }
        edges.push({childRoomId: child.id, sourceRoomId: source.id, options});
    }
    const solve = (limit: number, fixed?: RoomBatchMapping) => {
        const used = new Set(
            next.rooms
                .filter(room => room.connection && !edges.some(edge => edge.childRoomId === room.id))
                .flatMap(room => [room.connection!.fromRoomId + '\n' + room.connection!.fromDoorwayId, room.id + '\n' + room.connection!.doorwayId])
        );
        const found: RoomBatchMapping[][] = [],
            selected: RoomBatchMapping[] = [],
            ordered = [...edges].sort((a, b) => a.options.length - b.options.length);
        const visit = (index: number) => {
            if (found.length >= limit) return;
            if (index === ordered.length) {
                found.push([...selected]);
                return;
            }
            const edge = ordered[index];
            for (const option of edge.options) {
                if (fixed?.childRoomId === edge.childRoomId && !batchOptionEqual(fixed, option)) continue;
                const a = edge.sourceRoomId + '\n' + option.fromDoorwayId,
                    b = edge.childRoomId + '\n' + option.doorwayId;
                if (used.has(a) || used.has(b)) continue;
                used.add(a);
                used.add(b);
                selected.push({...option, childRoomId: edge.childRoomId});
                visit(index + 1);
                selected.pop();
                used.delete(a);
                used.delete(b);
            }
        };
        visit(0);
        return found;
    };
    const matches = solve(2);
    if (matches.length) for (const edge of edges) edge.options = edge.options.filter(option => solve(1, {...option, childRoomId: edge.childRoomId}).length > 0);
    return {project: next, profileOf: readProfile, edges, possible: matches.length > 0, automaticMappings: matches.length === 1 ? matches[0] : undefined};
}
export function applyRoomBatchReplacement(
    project: MapProject,
    changes: readonly RoomBatchReplacement[],
    profileOf: ProfileOf,
    mappings?: readonly RoomBatchMapping[],
    archive: RoomLibraryArchive | null | undefined = project.roomLibrary
): MapProject {
    const review = analyzeRoomBatchReplacement(project, changes, profileOf, archive);
    if (!review.possible) throw Error('replacement-no-mapping');
    const selected = mappings ?? review.automaticMappings;
    if (!selected || selected.length !== review.edges.length || new Set(selected.map(row => row.childRoomId)).size !== selected.length)
        throw Error('replacement-choice-invalid');
    for (const edge of review.edges) {
        const mapping = selected.find(row => row.childRoomId === edge.childRoomId);
        if (!mapping || !edge.options.some(row => batchOptionEqual(row, mapping))) throw Error('replacement-choice-invalid');
        const child = review.project.rooms.find(row => row.id === edge.childRoomId)!;
        child.connection = {
            ...child.connection!,
            fromDoorwayId: mapping.fromDoorwayId,
            doorwayId: mapping.doorwayId,
            ...(mapping.plugPrefab ? {plugPrefab: mapping.plugPrefab} : {})
        };
        if (!mapping.plugPrefab) delete child.connection.plugPrefab;
    }
    if (roomConnectionIssues(review.project).length || layoutIssues(review.project, review.profileOf).length) throw Error('replacement-connection-invalid');
    return review.project;
}
