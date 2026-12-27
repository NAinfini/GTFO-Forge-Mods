import {blockFor} from '../../forge/map/map-native-lookup.ts';
import {listObjectiveContexts, type ObjectiveContext} from '../../forge/map/map-native-objective-context.ts';
import {nativeNumber, nativeObjects} from '../../forge/map/map-native-values.ts';
import type {NativeEditingDocument, NativeGameData} from '../../forge/map/map-native-types.ts';
import type {ObjectiveScanField} from '../../forge/map/map-scan-coverage.ts';
import type {MapProject} from '../../forge/map/map-types.ts';
import {objectiveKey, planObjectives} from '../../forge/map/map-objective-zones.ts';
import {zoneTitle} from '../../forge/map/map-zone-alias.ts';
import {t} from '../../shared/i18n/i18n.ts';
import type {MapState} from './state/map-state.ts';

const objectiveScanFields = ['ChainedPuzzleToActive', 'ChainedPuzzleMidObjective', 'ChainedPuzzleAtExit'] as const satisfies readonly ObjectiveScanField[];
export type ScanOrigin =
    | {kind: 'door'; doorId: string}
    | {kind: 'scene'; zoneId: string; placementId: string; index: number}
    | {kind: 'objective'; context: ObjectiveContext; field: ObjectiveScanField};

export const objectiveScanLabel = (field: ObjectiveScanField) =>
    t(
        'mapInspector.' +
            (
                {
                    ChainedPuzzleToActive: 'objectiveScanActivate',
                    ChainedPuzzleMidObjective: 'objectiveScanMid',
                    ChainedPuzzleAtExit: 'objectiveScanExit'
                } as const
            )[field]
    );

export function scanOriginLabel(project: MapProject, origin: ScanOrigin): string {
    if (origin.kind === 'door') return project.doors.find(door => door.id === origin.doorId)!.name;
    if (origin.kind === 'scene') return t('mapFlow.scan.sceneOrigin', {zone: zoneTitle(project, origin.zoneId), n: origin.index + 1});
    const layer = t(
        (['mapOutline.objectiveLayerMain', 'mapOutline.objectiveLayerSecondary', 'mapOutline.objectiveLayerOverload'] as const)[origin.context.layer]
    );
    const n =
        planObjectives(project)
            .filter(row => row.context.layer === origin.context.layer)
            .findIndex(row => row.key === objectiveKey(origin.context)) + 1;
    return t('mapFlow.scan.taskOrigin', {task: t('mapNativeObjectiveUi.taskPlace', {layer, n: Math.max(1, n)}), scan: objectiveScanLabel(origin.field)});
}
export function openScanOrigin(store: MapState, origin: ScanOrigin): void {
    const selection =
        origin.kind === 'objective'
            ? {id: objectiveKey(origin.context), type: 'objective' as const}
            : origin.kind === 'door'
              ? {id: origin.doorId, type: 'door' as const}
              : {id: origin.zoneId, type: 'zone' as const};
    void store.setSelection(selection).then(ok => {
        if (ok) store.openInspectorTab(origin.kind === 'door' ? 'install' : 'when');
    });
}

/** Follow actual host references. Shared scans retain every origin; missing hosts never resolve to a nearby object. */
export function scanOrigins(project: MapProject, game: NativeEditingDocument, data: NativeGameData, scanId: number): ScanOrigin[] {
    const origins: ScanOrigin[] = [];
    for (const zone of project.zones) {
        const binding = game.bindings.zones[zone.id],
            layout = binding && game.bindings.layouts[binding.layoutId];
        const row = layout && nativeObjects(blockFor(game, data, 'LevelLayout', layout.id)?.Zones).find(row => nativeNumber(row.LocalIndex) === binding.index);
        if (!row) continue;
        if (nativeNumber(row.ChainedPuzzleToEnter) === scanId && zone.entryDoorId && project.doors.some(door => door.id === zone.entryDoorId))
            origins.push({kind: 'door', doorId: zone.entryDoorId});
        nativeObjects(row.WorldEventChainedPuzzleDatas).forEach((scan, index) => {
            if (nativeNumber(scan.ChainedPuzzle) === scanId && typeof scan.authorId === 'string')
                origins.push({kind: 'scene', zoneId: zone.id, placementId: scan.authorId, index});
        });
    }
    for (const entry of listObjectiveContexts(game, data))
        for (const field of objectiveScanFields)
            if (nativeNumber(entry.objective?.[field]) === scanId) origins.push({kind: 'objective', context: entry.context, field});
    return origins;
}
