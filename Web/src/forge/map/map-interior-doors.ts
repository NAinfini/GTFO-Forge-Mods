import {formatVersion} from '../forge-version.ts';
import {jsonFileText, deepCopyForgeJson} from '../json.ts';
import {interiorDoorObjectId, parseInteriorDoorObjectId} from '../map-object-address.ts';
import type {BlankRoomDesign} from '../room/blank-room-design.ts';
import {roomIdentity, type RoomConnector, type RoomDefinitionRecord} from '../room/room-library-model.ts';
import type {MapProject} from './map-types.ts';
import {mapPluginFolder} from './map-plugin-folder.ts';
import type {PlacementRoom} from './map-room-locators.ts';

export {parseInteriorDoorObjectId};

const mapInteriorDoorDocumentPath = mapPluginFolder + '/forge/interior-doors.forge';

interface InteriorDoorDefinition {
    objectId: string;
    roomId: string;
    roomName: string;
    zoneId: string;
    connector: RoomConnector;
    /** The locked blank-room design when the door belongs to a recipe room. */
    design?: BlankRoomDesign;
}
type InteriorDoorProject = Pick<MapProject, 'rooms' | 'roomLibrary'>;

const usableInteriorDoor = (connector: RoomConnector, projectRecord: RoomDefinitionRecord): boolean =>
    connector.kind === 'internal' &&
    (projectRecord.document.build ? connector.evidence.kind === 'authored' : projectRecord.document.native !== null && connector.evidence.kind === 'source');

/** Interior doors exist only when the placed room locks the exact definition that proved the connector. */
export function interiorDoorDefinitions(project: InteriorDoorProject): InteriorDoorDefinition[] {
    const rows: InteriorDoorDefinition[] = [],
        roomIds = new Set<string>(),
        objectIds = new Set<string>();
    for (const room of project.rooms) {
        if (roomIds.has(room.id)) throw Error('Interior door room identity is duplicated: ' + room.id);
        roomIds.add(room.id);
        if (!room.reference) continue;
        const identity = roomIdentity(room.reference),
            records = (project.roomLibrary?.rooms ?? []).filter(record => roomIdentity(record.reference) === identity);
        if (records.length > 1) throw Error('Interior door definition is ambiguous: ' + (room.name || room.id));
        const record = records[0];
        if (!record) continue;
        for (const connector of record.document.connectors) {
            if (!usableInteriorDoor(connector, record)) continue;
            const objectId = interiorDoorObjectId(room.id, connector.id);
            if (objectIds.has(objectId)) throw Error('Interior door identity is duplicated: ' + (connector.name || connector.id));
            objectIds.add(objectId);
            rows.push({objectId, roomId: room.id, roomName: room.name, zoneId: room.zoneId, connector, design: record.document.build});
        }
    }
    return rows;
}

export function interiorDoorDefinition(project: InteriorDoorProject, objectId: string): InteriorDoorDefinition | null {
    const identity = parseInteriorDoorObjectId(objectId);
    if (!identity) return null;
    return interiorDoorDefinitions(project).find(row => row.roomId === identity.roomId && row.connector.id === identity.connectorId) ?? null;
}

interface MapInteriorDoorLevel {
    reference: string;
    project: MapProject;
    rooms: ReadonlyMap<string, PlacementRoom>;
}
interface MapInteriorDoorEntry {
    level: string;
    id: string;
    room: PlacementRoom['locator'];
    doorway: {id: string; position: [number, number, number]; forward: [number, number, number]};
}
interface MapInteriorDoorDocument {
    schemaVersion: string;
    entries: MapInteriorDoorEntry[];
}

function interiorDoorDocument(levels: readonly MapInteriorDoorLevel[]): MapInteriorDoorDocument {
    const entries: MapInteriorDoorEntry[] = [],
        entryIds = new Set<string>();
    for (const level of levels) {
        const locatorOwners = new Map<string, string>();
        for (const door of interiorDoorDefinitions(level.project)) {
            const placed = level.rooms.get(door.roomId);
            if (!placed) throw Error(`Interior door room cannot be found in the generated level: ${door.roomName || door.roomId}`);
            const locatorKey = JSON.stringify(placed.locator),
                owner = locatorOwners.get(locatorKey);
            if (owner && owner !== door.roomId) throw Error(`Two interior-door rooms resolve to the same generated room: ${owner}, ${door.roomId}`);
            locatorOwners.set(locatorKey, door.roomId);
            const key = JSON.stringify([level.reference, door.objectId]);
            if (entryIds.has(key)) throw Error('Interior door export identity is duplicated: ' + door.objectId);
            entryIds.add(key);
            const {position, outward} = door.connector,
                center = placed.center;
            entries.push({
                level: level.reference,
                id: door.objectId,
                room: deepCopyForgeJson(placed.locator),
                doorway: {id: door.connector.id, position: [position[0] + center[0], position[1], position[2] + center[2]], forward: [...outward]}
            });
        }
    }
    return {schemaVersion: formatVersion, entries};
}

export function collectInteriorDoorDocuments(levels: readonly MapInteriorDoorLevel[]): Record<string, string> {
    const document = interiorDoorDocument(levels);
    return document.entries.length ? {[mapInteriorDoorDocumentPath]: jsonFileText(document)} : {};
}
