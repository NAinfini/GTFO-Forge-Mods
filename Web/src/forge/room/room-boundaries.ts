import {t} from '../../shared/i18n/i18n.ts';
import {nativeRoomDoorFacts} from './room-door-match.ts';
import {blankRoomStartSource, type BlankRoomDesign} from './blank-room-design.ts';
import {slotLeftOpen} from './connector-keepout.ts';
import {
    connectorSubComplex,
    doorwayOpenings,
    plugOpening,
    roomDoorProfile,
    roomPrefab,
    terrainGroup,
    type PlugDropFamily,
    type RoomDoorProfile,
    type RoomDoorway
} from './room-door-match.ts';
import {resolveSeam} from './room-seam.ts';
import {clearPlugs} from './plug-approach.ts';
import {effectiveComplexResourceSet, nativeCapPrefabs, nativeResourcePrefabs} from '../map/map-native-resource-set.ts';
import {nativeObject} from '../map/map-native-values.ts';
import {connectionSeam} from '../map/map-room-altitude.ts';
import {projectRoomLinks, roomLinkSeam} from '../map/map-room-links.ts';
import {unityLocalToPublished} from '../map/room-pose.ts';
import {withResolvedPlacements} from '../map/map-room-layout.ts';
import type {MapProject, MapRoom, NativeBlock} from '../map/map-types.ts';
import type {NativeGameData} from '../map/map-native-types.ts';

export interface RoomBoundaryPreview {
    dropFamily: PlugDropFamily;
    direction: 'up' | 'down' | 'level';
    gated: boolean;
}
export interface RoomBoundary {
    roomId: string;
    doorwayId: string;
    kind: 'cap' | 'gated' | 'open';
    /** Published room-local metres. The owning room supplies its world placement. */
    position: [number, number, number];
    outward: [number, number, number];
    up?: [number, number, number];
    /** The downstream side of a connection: a player walks through this door into this room. */
    entering?: true;
    dropFamily: PlugDropFamily | null;
    direction: 'up' | 'down' | 'level';
    heightDelta: number;
    opening: {width: number; height: number} | null;
    openings: string[];
    prefab: string | null;
    plugPrefab?: string;
    chosenByGame: boolean;
    pool: string[];
    neighbor?: {roomId: string; doorwayId: string};
    reason?: string;
    gateKind?: 'weak' | 'security' | 'apex' | 'bulkhead';
    gatePrefab?: string;
    gatePool?: string[];
    gateChosenByGame?: true;
    /** A security door's front (bulkhead and apex included) faces the author's source area, independently of the high socket owner. */
    gateSourceSide?: boolean;
    selectedSubComplex?: number;
    /** A paired assembly is built once at the higher socket, while both ports retain their identity. */
    geometryOwner: boolean;
    /** Parts of this room the connection here takes out, so the workshop draws the room as the game builds it. */
    removedParts?: string[];
    /** An unused doorway of a workshop-built room the game closes with flat wall panels: no connector is built here, by design. */
    flatPanel?: true;
}
type BoundaryProject = Pick<MapProject, 'rooms'> & Partial<MapProject>;

function opening(sizes: string[], prefab?: string | null): RoomBoundary['opening'] {
    const selected = plugOpening(prefab),
        values = (selected ? [selected] : sizes).map(size => size.split('x').map(Number));
    return values.length ? {width: Math.max(...values.map(size => size[0])), height: Math.max(...values.map(size => size[1]))} : null;
}
function base(roomId: string, profile: RoomDoorProfile, door: RoomDoorway): RoomBoundary {
    const openings = doorwayOpenings(door);
    return {
        roomId,
        doorwayId: door.id,
        kind: 'cap',
        position: unityLocalToPublished(door.position, profile.center),
        outward: [-door.outward[0], door.outward[1], door.outward[2]],
        ...(door.up ? {up: [-door.up[0], door.up[1], door.up[2]] as [number, number, number]} : {}),
        dropFamily: 0,
        direction: 'level',
        heightDelta: 0,
        opening: opening(openings),
        openings,
        prefab: null,
        chosenByGame: true,
        pool: [],
        geometryOwner: true
    };
}
function capResources(profile: RoomDoorProfile): NativeBlock | undefined {
    const group = nativeRoomDoorFacts.get().groups.find(group => profile.facts?.groups.includes(group.name));
    return group ? {PlugCaps: group.plugCaps, ...group.gates} : undefined;
}
/** What the author said about a doorway nothing connects to: `open`, a cap prefab path, or nothing. `flat` is a workshop-built room:
 *  the game closes its unused doorways with flat wall panels unless a cap is named, or with a vanilla cap where the doorway leaves its
 *  connector slot open as a vanilla geomorph does (`slotOpen`, `slotLeftOpen`). */
export interface RoomSeals {
    flat: boolean;
    choice?: ReadonlyMap<string, string>;
    slotOpen?: ReadonlySet<string>;
}
function cap(roomId: string, profile: RoomDoorProfile, door: RoomDoorway, resources: NativeBlock | undefined, seals?: RoomSeals): RoomBoundary {
    const result = base(roomId, profile, door),
        pool = nativeCapPrefabs(resources, door.subComplex),
        choice = seals?.choice?.get(door.id);
    if (choice === 'open') return {...result, kind: 'open', chosenByGame: false};
    if (choice) return {...result, pool, prefab: choice.toLowerCase(), chosenByGame: false};
    if (seals?.flat && !seals.slotOpen?.has(door.id)) return {...result, chosenByGame: false, flatPanel: true};
    // A workshop room's open slot gets the cap the export settles (`defaultCap`); a vanilla room's cap is the game's pick.
    return {
        ...result,
        pool,
        prefab: defaultCap(pool),
        ...(seals?.flat ? {chosenByGame: false} : {}),
        ...(!pool.length ? {reason: 'cap-pool-unavailable'} : {})
    };
}
/** `leaves` is true on the side of the room the connection leaves: that room's terrain supplies the pool on both sides. */
function pair(
    roomId: string,
    profile: RoomDoorProfile,
    door: RoomDoorway,
    otherId: string,
    other: RoomDoorProfile,
    otherDoor: RoomDoorway,
    gated: boolean,
    sourceAltitude: number,
    targetAltitude: number,
    leaves: boolean,
    pinned?: string,
    chosen?: string | null
): RoomBoundary {
    const source = {...door, position: [door.position[0], door.position[1] + sourceAltitude, door.position[2]] as [number, number, number]},
        target = {...otherDoor, position: [otherDoor.position[0], otherDoor.position[1] + targetAltitude, otherDoor.position[2]] as [number, number, number]};
    const own = {profile, door: source},
        far = {profile: other, door: target},
        seam = resolveSeam({source: leaves ? own : far, target: leaves ? far : own, gated, pinned: pinned ?? null});
    const heightDelta = Math.fround(Math.fround(target.position[1]) - Math.fround(source.position[1])),
        dropFamily = seam.family,
        openings = dropFamily === null ? [] : doorwayOpenings(source, dropFamily).filter(size => doorwayOpenings(target, dropFamily).includes(size)),
        // What the game may pick when nothing is pinned: its own slot (the keep-out layer and the 3D view cover all of them).
        pool = seam.native,
        selected = (pinned ?? chosen)?.toLowerCase(),
        prefab = selected ?? clearPlugs(pool)[0] ?? pool[0] ?? null;
    return {
        ...base(roomId, profile, door),
        kind: gated ? 'gated' : 'open',
        dropFamily,
        direction: dropFamily === 0 || heightDelta === 0 ? 'level' : heightDelta > 0 ? 'up' : 'down',
        heightDelta,
        openings,
        opening: opening(openings, prefab),
        pool,
        prefab,
        ...(pinned ? {plugPrefab: pinned} : {}),
        chosenByGame: !selected,
        neighbor: {roomId: otherId, doorwayId: otherDoor.id},
        geometryOwner: heightDelta < 0 || (heightDelta === 0 && roomId < otherId),
        selectedSubComplex:
            source.subComplex === undefined || target.subComplex === undefined ? undefined : connectorSubComplex(profile, source, other, target),
        ...(dropFamily === null
            ? {reason: 'height-unmeasured'}
            : !pool.length && !selected
              ? {reason: 'connection-pool-unavailable'}
              : pinned && !seam.buildable
                ? {reason: 'selected-prefab-invalid'}
                : {})
    };
}
/** The cap a doorway shows when the game decides (it picks at random per level): the one that hides the least of the room. */
const capOpenness = [
    'reactor_lab_01',
    'tech_04',
    'mining_12',
    'mining_reactor_01',
    'tech_01',
    'mining_05',
    'lab_03',
    'mining_10',
    'gardens_01',
    'mining_11',
    'mining_07',
    'mining_03',
    'mining_08',
    'tech_02',
    'floodways_02',
    'mining_09',
    'tech_03',
    'mining_04',
    'lab_01',
    'gardens_03',
    'floodways_01',
    'mining_06',
    'mining_01',
    'floodways_03',
    'mining_02',
    'gardens_02',
    'lab_02'
];
const capRank = (prefab: string) => {
    const index = capOpenness.findIndex(name => prefab.toLowerCase().endsWith('cap_' + name + '.prefab'));
    return index < 0 ? capOpenness.length : index;
};
/** Of the given caps, the one that hides the least of the room (measured silhouette, least covered first). */
export function openestCap(paths: readonly string[]): string | null {
    return [...paths].sort((a, b) => capRank(a) - capRank(b))[0] ?? null;
}
/** A vanilla cap named by where it belongs: the terrain, its theme and its number (never a bare list position). */
export function plugCapName(prefab: string): string | undefined {
    const match = /\/complex\/(mining|service|tech)\/.*cap_(.+?)_?(\d+)\.prefab$/i.exec(prefab);
    if (!match) return undefined;
    const theme = ['floodways', 'gardens', 'lab', 'reactor'].find(word => match[2]!.includes(word));
    const terrain = t('mapNativeLibrary.terrain' + match[1]![0]!.toUpperCase() + match[1]!.slice(1));
    return t('mapEditor.generation.capName', {
        area: [terrain, theme && t('mapNativeLibrary.roomName.' + theme)].filter(Boolean).join(' · '),
        n: Number(match[3])
    });
}
export function defaultCap(pool: readonly string[]): string | null {
    return openestCap(pool);
}
function withGate(boundary: RoomBoundary, resources: NativeBlock | undefined): RoomBoundary {
    if (boundary.kind !== 'gated') return boundary;
    const size = plugOpening(boundary.prefab) ?? (boundary.gateKind === 'bulkhead' && boundary.openings.length === 1 ? boundary.openings[0] : null),
        prefix = size === '4x4' ? 'Small' : size === '8x4' ? 'Medium' : size === '8x8' ? 'Large' : null,
        kind = boundary.gateKind === 'security' ? 'Security' : boundary.gateKind === 'apex' ? 'Apex' : boundary.gateKind === 'bulkhead' ? 'Bulkhead' : 'Weak',
        // LG_BuildGateJob.Build requests All (5), independently of the plug's transition SubComplex.
        pool = prefix ? nativeResourcePrefabs(resources, prefix + kind + 'Gates', 5) : [];
    return {...boundary, gatePool: pool, gateChosenByGame: true, ...(pool.length ? {gatePrefab: pool[0]} : {})};
}

/** A map room's unused doorways: the author's choice in the generation options, and the flat panels a workshop-built room gets by default. */
function mapRoomSeals(project: BoundaryProject, room: MapRoom): RoomSeals {
    const choice = new Map<string, string>();
    for (const [id, row] of Object.entries(project.generation?.rooms?.[room.id]?.unpaired ?? {})) {
        if (row.treatment === 'open') choice.set(id, 'open');
        else if (row.treatment === 'cap' && row.prefab) choice.set(id, row.prefab);
    }
    const design = (room as MapRoom & {build?: BlankRoomDesign}).build;
    return {
        flat: !!roomPrefab(room)?.startsWith('assets/forge/rooms/'),
        choice,
        slotOpen: new Set(design?.exits.filter(exit => slotLeftOpen(design, exit)).map(exit => exit.id))
    };
}

/** Every external port, derived only from current project state and the existing native doorway selector. */
export function resolveMapBoundaries(
    project: BoundaryProject,
    profileOf: (room: MapRoom) => RoomDoorProfile = roomDoorProfile,
    data?: NativeGameData
): RoomBoundary[] {
    const profiles = new Map(project.rooms.map(room => [room.id, profileOf(room)])),
        rooms = new Map(project.rooms.map(room => [room.id, room])),
        entry = rooms.get(project.entryRoomId ?? '') ?? project.rooms[0],
        entryProfile = entry && profiles.get(entry.id);
    const selected = nativeObject(project.native?.levelFields.Expedition)?.ComplexResourceData,
        authored = nativeObject(selected),
        own =
            authored?.$ref === 'block' && typeof authored.id === 'string'
                ? project.native?.blocks.find(row => row.id === authored.id && row.type === 'ComplexResourceSet')?.fields
                : undefined,
        group = typeof selected === 'number' ? nativeRoomDoorFacts.get().groups.find(group => group.resourceId === selected) : undefined;
    const entryPrefab = roomPrefab(entry),
        resources =
            data && entryPrefab
                ? effectiveComplexResourceSet(
                      {native: project.native},
                      data,
                      entryPrefab.startsWith('assets/forge/rooms/') ? blankRoomStartSource : entryPrefab
                  )
                : (own ?? (group ? {PlugCaps: group.plugCaps, ...group.gates} : undefined));
    const usesOverride = selected !== undefined || !!data;
    const results = new Map<string, RoomBoundary>(),
        key = (roomId: string, doorwayId: string) => JSON.stringify([roomId, doorwayId]);
    for (const room of project.rooms) {
        const profile = profiles.get(room.id)!,
            seals = mapRoomSeals(project, room);
        for (const door of profile.doors.filter(door => door.expander === 'plug'))
            results.set(key(room.id, door.id), cap(room.id, profile, door, usesOverride ? resources : capResources(entryProfile ?? profile), seals));
    }
    const used = new Set<string>();
    const heightOf = (room: MapRoom) => project.generation?.rooms?.[room.id]?.height ?? room.tile?.altitude ?? 0;
    for (const room of project.rooms) {
        const edge = room.connection,
            from = edge && rooms.get(edge.fromRoomId);
        if (!edge) continue;
        if (!from) {
            const boundary = results.get(key(room.id, edge.doorwayId));
            if (boundary)
                Object.assign(boundary, {
                    kind: edge.kind === 'none' ? 'open' : 'gated',
                    prefab: edge.plugPrefab ?? null,
                    plugPrefab: edge.plugPrefab,
                    pool: [],
                    reason: 'connection-room-missing',
                    neighbor: {roomId: edge.fromRoomId, doorwayId: edge.fromDoorwayId}
                });
            continue;
        }
        const a = profiles.get(from.id)!,
            b = profiles.get(room.id)!,
            source = a.doors.find(door => door.id === edge.fromDoorwayId && door.expander === 'plug'),
            target = b.doors.find(door => door.id === edge.doorwayId && door.expander === 'plug');
        if (!source || !target) {
            for (const id of [key(from.id, edge.fromDoorwayId), key(room.id, edge.doorwayId)]) {
                const boundary = results.get(id);
                if (boundary)
                    Object.assign(boundary, {
                        kind: edge.kind === 'none' ? 'open' : 'gated',
                        prefab: edge.plugPrefab ?? null,
                        plugPrefab: edge.plugPrefab,
                        pool: [],
                        reason: 'connection-port-missing'
                    });
            }
            continue;
        }
        const fromKey = key(from.id, source.id),
            toKey = key(room.id, target.id);
        if (used.has(fromKey) || used.has(toKey)) {
            for (const id of [fromKey, toKey]) {
                const boundary = results.get(id);
                if (boundary) boundary.reason = 'port-used-twice';
            }
            continue;
        }
        used.add(fromKey);
        used.add(toKey);
        // The connector export settles (`resolveSeam`), so the workshop draws and checks the one the game builds. A project with no identity (a guide map) has none to settle.
        const seam = connectionSeam(project, room, profileOf),
            locked = edge.plugPrefab ? undefined : seam?.plug;
        const left = pair(from.id, a, source, room.id, b, target, edge.kind !== 'none', heightOf(from), heightOf(room), true, edge.plugPrefab, locked),
            right = pair(room.id, b, target, from.id, a, source, edge.kind !== 'none', heightOf(room), heightOf(from), false, edge.plugPrefab, locked);
        right.entering = true;
        if (left.heightDelta === 0) {
            left.geometryOwner = true;
            right.geometryOwner = false;
        }
        if (edge.kind !== 'none')
            for (const boundary of [left, right])
                boundary.gateKind = edge.kind === 'security' || edge.kind === 'apex' || edge.kind === 'bulkhead' ? edge.kind : 'weak';
        // LG_BuildSecurityDoorLockJob.CheckFlip turns every security door (apex and bulkhead included) to face its source area.
        if (edge.kind === 'security' || edge.kind === 'apex' || edge.kind === 'bulkhead')
            for (const boundary of [left, right]) boundary.gateSourceSide = boundary === left;
        // LG_BuildPlugJob supplies the WithGate assembly's alignment to LG_BuildGateJob for bulkheads too; unpinned, it also picks the assembly.
        if (edge.kind === 'bulkhead' && !edge.plugPrefab && !locked) for (const boundary of [left, right]) boundary.reason ??= 'bulkhead-runtime-selected';
        for (const boundary of [left, right]) {
            const parts = seam?.clearance.find(row => row.roomId === boundary.roomId)?.removed;
            if (parts?.length) boundary.removedParts = parts;
        }
        const nativeResources = usesOverride ? resources : capResources(entryProfile ?? a);
        results.set(fromKey, withGate(left, nativeResources));
        results.set(toKey, withGate(right, nativeResources));
    }
    // A loop's doorways draw as caps; its connector still takes the parts out of both rooms.
    if (project.id !== undefined && project.zones && project.rooms.every(room => room.tile)) {
        const full = project as MapProject,
            grid = withResolvedPlacements(full, profileOf);
        for (const link of projectRoomLinks(full, grid, profileOf))
            for (const row of roomLinkSeam(grid, link, profileOf)?.clearance ?? []) {
                const boundary = results.get(key(row.roomId, row.doorwayId));
                if (boundary && row.removed.length) boundary.removedParts = row.removed;
            }
    }
    return [...results.values()];
}

/** Preview one hypothetical neighbour per socket; this state never becomes a room definition or export. */
export function resolveRoomBoundaries(
    roomId: string,
    profile: RoomDoorProfile,
    previews: ReadonlyMap<string, RoomBoundaryPreview> = new Map(),
    seals?: RoomSeals
): RoomBoundary[] {
    return profile.doors
        .filter(door => door.expander === 'plug')
        .map(door => {
            const preview = previews.get(door.id);
            if (!preview) return cap(roomId, profile, door, capResources(profile), seals);
            const step = terrainGroup(profile.facts?.complexClass)?.altitudeOffset,
                delta = preview.dropFamily === 0 ? 0 : step === undefined ? NaN : step * preview.dropFamily * (preview.direction === 'down' ? -1 : 1),
                result = pair(roomId, profile, door, 'preview-neighbor', profile, door, preview.gated, 0, delta, true);
            return withGate({...result, geometryOwner: true, gateKind: preview.gated ? 'weak' : undefined}, capResources(profile));
        });
}
