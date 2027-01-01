import {deepCopyForgeJson} from '../json.ts';
import {formatVersion} from '../forge-version.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {fixedGroundProblem, placementGround} from './map-placement-ground.ts';
import {editNativeBlock} from './map-native-document.ts';
import {blockFor} from './map-native-lookup.ts';
import {nativeObjects} from './map-native-values.ts';
import {removeSceneScan, sceneScan, sceneScans, type SceneScanPlacement} from './map-native-scene-scan.ts';
import {createNativeEditingView, submitNativeEdit} from './map-native-authoring.ts';
import {ownScan, scanViewId, type ScanCoverageLevel} from './map-scan-coverage.ts';
import {finiteSingle} from './map-room-point.ts';
import {mapPluginFolder} from './map-plugin-folder.ts';
import type {MapProject} from './map-types.ts';
import type {NativeEditingDocument, NativeGameData} from './map-native-types.ts';

const scanPlacementPath = mapPluginFolder + '/forge/scan-placements.forge';
const scanPlacementFilter = (id: string) => 'ForgeScan_' + id.replace(/[^a-zA-Z0-9_-]/g, '_');
const validFilter = (filter: unknown): filter is string => typeof filter === 'string' && /^ForgeScan_[A-Za-z0-9_-]{1,200}$/.test(filter);

/** A scan stands on the floor of its room: the ground must be loaded and the point must lie on it. */
function assertScanPoint(room: MapProject['rooms'][number], position: readonly number[]): void {
    if (position.length !== 3 || !position.every(finiteSingle) || !placementGround(room) || fixedGroundProblem(room, position))
        throw Error(t('mapNativeSceneScanUi.floorRequired'));
}

/** The existing scene spawn row owns both identity and the room-local authored pose. No second scan object. */
export function placeSceneScan(
    project: MapProject,
    game: NativeEditingDocument,
    data: NativeGameData,
    roomId: string,
    scanId: number,
    position: number[]
): string {
    const room = project.rooms.find(row => row.id === roomId),
        binding = room && game.bindings.zones[room.zoneId];
    const layoutId = binding && game.bindings.layouts[binding.layoutId]?.id;
    if (!room || !binding || layoutId === undefined || !blockFor(game, data, 'ChainedPuzzle', scanId)) throw Error(t('mapNativeSceneScanUi.invalidPlacement'));
    assertScanPoint(room, position);
    const id = crypto.randomUUID();
    const placement: SceneScanPlacement = {
        authorId: id,
        ChainedPuzzle: scanId,
        WorldEventObjectFilter: scanPlacementFilter(id),
        EventsOnScanDone: [],
        authorPlacement: {roomId, position: [position[0]!, position[1]!, position[2]!]}
    };
    editNativeBlock(game, data, 'LevelLayout', layoutId, layout => {
        const zone = nativeObjects(layout.Zones).find(row => row.LocalIndex === binding.index);
        if (!zone) throw Error(t('mapNativeSceneScanUi.invalidPlacement'));
        zone.WorldEventChainedPuzzleDatas = [...nativeObjects(zone.WorldEventChainedPuzzleDatas), placement];
    });
    const puzzle = ownScan(project, game, data, {kind: 'scene', placementId: id});
    editNativeBlock(game, data, 'ChainedPuzzle', scanViewId(game, puzzle)!, scan => {
        scan.UseRandomPositions = false;
    });
    return id;
}

/** Placed scans (the ones with an authored room and point): id, room and point. */
export function fixedScanPlacements(
    project: MapProject,
    data: NativeGameData
): {id: string; roomId: string; zoneId: string; position: [number, number, number]; scan: number | null}[] {
    return sceneScans(createNativeEditingView(project, data), data).flatMap(({placement}) => {
        const placed = placement.authorPlacement,
            room = placed && project.rooms.find(row => row.id === placed.roomId);
        return placed && room && placement.authorId
            ? [
                  {
                      id: placement.authorId,
                      roomId: placed.roomId,
                      zoneId: room.zoneId,
                      position: placed.position,
                      scan: typeof placement.ChainedPuzzle === 'number' ? placement.ChainedPuzzle : null
                  }
              ]
            : [];
    });
}

/** Move a placed scan to a floor point of a room in the same zone. */
export function moveSceneScan(project: MapProject, data: NativeGameData, placementId: string, roomId: string, position: readonly number[]): void {
    const view = createNativeEditingView(project, data),
        draft = deepCopyForgeJson(view);
    const {layoutId, zoneIndex, placement} = sceneScan(draft, data, placementId);
    const room = project.rooms.find(row => row.id === roomId),
        binding = room && draft.bindings.zones[room.zoneId];
    if (!room || !placement.authorPlacement || !binding || binding.index !== zoneIndex || draft.bindings.layouts[binding.layoutId]?.id !== layoutId)
        throw Error(t('mapNativeSceneScanUi.invalidPlacement'));
    assertScanPoint(room, position);
    editNativeBlock(draft, data, 'LevelLayout', layoutId, layout => {
        const zone = nativeObjects(layout.Zones).find(row => row.LocalIndex === zoneIndex),
            row = nativeObjects(zone?.WorldEventChainedPuzzleDatas).find(item => item.authorId === placementId);
        if (!row) throw Error(t('mapNativeSceneScanUi.invalidPlacement'));
        row.authorPlacement = {roomId, position: [position[0]!, position[1]!, position[2]!]};
    });
    Object.assign(project, submitNativeEdit(project, view, draft, data));
}

/** Delete a placed scan together with the custom scan block it owns. */
export function deleteSceneScan(project: MapProject, data: NativeGameData, placementId: string): void {
    const view = createNativeEditingView(project, data),
        draft = deepCopyForgeJson(view);
    removeSceneScan(project, draft, data, placementId);
    Object.assign(project, submitNativeEdit(project, view, draft, data));
}

/** Called by the existing scan document export. Addresses use the same fixed-placement locator compiler. */
export function collectScanPlacementDocuments(levels: readonly ScanCoverageLevel[]): Record<string, string> {
    const scans = [];
    for (const level of levels) {
        const ids = new Set<string>(),
            filters = new Set<string>();
        for (const {layoutId, zoneIndex, placement} of sceneScans(level.game, level.data)) {
            if (placement.authorPlacement === undefined) continue;
            const {roomId, position} = placement.authorPlacement,
                id = placement.authorId,
                room = level.project.rooms.find(row => row.id === roomId),
                pose = level.rooms.get(roomId);
            const binding = room && level.game.bindings?.zones[room.zoneId];
            const filter = placement.WorldEventObjectFilter,
                puzzle = placement.ChainedPuzzle,
                scan = puzzle && blockFor(level.game, level.data, 'ChainedPuzzle', puzzle);
            if (
                !id ||
                ids.has(id) ||
                !validFilter(filter) ||
                filters.has(filter) ||
                !pose ||
                !binding ||
                binding.index !== zoneIndex ||
                level.game.bindings?.layouts[binding.layoutId]?.id !== layoutId ||
                !Array.isArray(position) ||
                position.length !== 3 ||
                !position.every(finiteSingle) ||
                (room && fixedGroundProblem(room, position)) ||
                !scan ||
                scan.UseRandomPositions !== false
            )
                throw Error(t('mapNativeSceneScanUi.invalidPlacement'));
            ids.add(id);
            filters.add(filter);
            for (const entry of level.project.scanCoverage ?? []) {
                if (scanViewId(level.game, entry.puzzle) !== puzzle) continue;
                for (const point of entry.rows.flatMap(row => row.route?.points ?? [])) {
                    if (level.project.rooms.find(candidate => candidate.id === point.roomId)?.zoneId !== room!.zoneId)
                        throw Error(t('mapNativeSceneScanUi.invalidPlacement'));
                }
            }
            const p_u = [...position] as [number, number, number];
            if (scans.length >= 512) throw Error(t('mapNativeSceneScanUi.invalidPlacement'));
            scans.push({
                level: level.reference,
                id,
                filter,
                chainedPuzzleId: level.exportedIds.get('ChainedPuzzle:' + puzzle) ?? puzzle,
                locator: pose.locator,
                p_u
            });
        }
    }
    return scans.length ? {[scanPlacementPath]: JSON.stringify({schemaVersion: formatVersion, scans}, null, 2) + '\n'} : {};
}
