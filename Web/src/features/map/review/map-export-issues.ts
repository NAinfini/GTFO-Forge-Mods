import {mapSystemObjectScope, systemObjectZoneId} from '../../../forge/map/map-system-objects.ts';
import type {MapProject} from '../../../forge/map/map-types.ts';
import {nativeObjects} from '../../../forge/map/map-native-values.ts';
import {zoneForDoor} from '../../../forge/map/map-zone-tree.ts';
import {parseTerminalObjectTarget, type MapLevelObject} from '../../../forge/map/map-level-objects.ts';
import {encodeSelection, type MapSelection} from '../state/map-selection.ts';
import type {MapRundown} from '../../../forge/map/map-document.ts';
import type {ProblemField} from '../../../shared/editor/problems.tsx';
import {rundownProblemField} from './map-problem-navigation.ts';

/** The author-visible object an export finding points at. */
export interface MapExportTarget {
    id: string;
    type: 'door' | 'terminal' | 'room' | 'zone' | 'enemy' | 'fixed-item' | 'key' | 'trigger-zone' | 'interaction-point' | 'system-object';
    roomId?: string;
    zoneId?: string;
}

/** 挂着行为的这个具名对象在地图上对应的选中；整关、全体玩家和已不在的对象没有。 */
export function behaviorHostSelection(project: MapProject, host: MapLevelObject): MapSelection | null {
    if (host.category === 'door') return {id: host.target, type: 'door'};
    if (host.category === 'terminal') {
        const target = parseTerminalObjectTarget(project, host.target);
        return target ? {id: String(target.placementIndex), type: 'terminal', roomId: target.zoneId} : null;
    }
    if (host.category === 'shuttlebox' || host.category === 'sentry') return {id: host.target, type: 'system-object'};
    if (host.category === 'enemy') {
        const room = project.rooms.find(row => row.enemySpawns.some(enemy => enemy.id === host.target));
        return room ? {id: host.target, type: 'enemy', roomId: room.id} : null;
    }
    if (host.category === 'model') {
        const model = (project.placedModels ?? []).find(row => row.id === host.target);
        return model ? {id: model.id, type: 'model', roomId: model.roomId} : null;
    }
    if (host.category === 'zone' || host.category === 'trigger_zone' || host.category === 'interaction_point' || host.category === 'item') {
        const target = mapExportIssueTarget(project, host.target);
        return target ? {id: target.id, type: target.type, roomId: target.roomId} : null;
    }
    return null;
}

/** A refusal the running game wrote for the installed Rundown (FORGE-FRAMEWORK §3.2 I-RELOAD) names the author object it is about by
 *  `authorId` (the sidecar row's id, with the document's kind prefix); a refusal without one names them in its text, by their stable
 *  ids. The problem points at the one object of one level the id or such a token names, and at nothing when they name none or more
 *  than one. */
export function mapReloadRejectionField(
    rundown: MapRundown,
    row: {document: string; path: string; detail: string; authorId?: string}
): ProblemField | undefined {
    const authorId = row.authorId?.replace(/^(item|enemy|sack|controller|bulkhead-key|landing):/, '');
    const tokens = new Set(authorId ? [authorId] : (row.detail + ' ' + row.document).split(/[^A-Za-z0-9_:.-]+/).filter(token => token.length >= 6));
    const hits: {level: string; target: MapExportTarget}[] = [];
    for (const level of rundown.expeditions)
        for (const token of tokens) {
            const target = mapExportIssueTarget(level.project, token);
            if (target) hits.push({level: level.id, target});
        }
    if (hits.length !== 1) return undefined;
    return rundownProblemField(hits[0].level, {object: encodeSelection(hits[0].target), page: 'settings', field: ''});
}

// Findings resolve to their actual author object, never to a same-name neighbor.
export function mapExportIssueTarget(project: MapProject, objectId: string | null | undefined): MapExportTarget | null {
    if (!objectId) return null;
    const system = project.systemObjects?.find(row => row.id === objectId);
    if (system) {
        const scope = mapSystemObjectScope[system.kind],
            zoneId = systemObjectZoneId(project, system);
        // Keep the actual object repairable if its room was deleted; do not invent a location.
        return {
            id: system.id,
            type: 'system-object',
            ...(scope === 'room' && project.rooms.some(room => room.id === system.roomId) ? {roomId: system.roomId} : {}),
            ...(scope === 'zone' && zoneId && project.zones.some(zone => zone.id === zoneId) ? {zoneId} : {})
        };
    }
    const triggerZone = (project.triggerZones ?? []).find(row => row.id === objectId);
    if (triggerZone) return {id: triggerZone.id, type: 'trigger-zone', roomId: triggerZone.roomId};
    const interactionPoint = (project.interactionPoints ?? []).find(row => row.id === objectId);
    if (interactionPoint) return {id: interactionPoint.id, type: 'interaction-point', roomId: interactionPoint.roomId};
    const doorZone = zoneForDoor(project, objectId);
    if (doorZone) return {id: objectId, type: 'door'};
    const terminals = project.zones.flatMap(zone =>
        nativeObjects(zone.nativeFields.TerminalPlacements).flatMap((row, index) => (row.authorId === objectId ? [{zone, index}] : []))
    );
    if (terminals.length) return terminals.length === 1 ? {id: String(terminals[0].index), type: 'terminal', roomId: terminals[0].zone.id} : null;
    const zone = project.zones.find(z => z.id === objectId);
    if (zone) return {id: zone.id, type: 'zone'};
    const room = project.rooms.find(r => r.id === objectId);
    if (room) return {id: room.id, type: 'room', roomId: room.id};
    const spawnRoom = project.rooms.find(r => r.enemySpawns.some(spawn => spawn.id === objectId));
    if (spawnRoom) return {id: objectId, type: 'enemy', roomId: spawnRoom.id};
    const itemRoom = project.rooms.find(r => r.fixedItems?.some(item => item.id === objectId));
    if (itemRoom) return {id: objectId, type: 'fixed-item', roomId: itemRoom.id};
    const key = project.pickups.find(row => row.id === objectId);
    if (key) return {id: key.id, type: 'key', zoneId: key.candidateZoneIds.find(id => project.zones.some(zone => zone.id === id))};
    return null;
}
