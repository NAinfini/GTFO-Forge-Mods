import {nativeNumber, nativeObject, nativeObjects} from '../../../forge/map/map-native-values.ts';
import {bulkheadKeyGroups, levelLayerKeys} from '../../../forge/map/map-objective-layers.ts';
import {zoneTitle} from '../../../forge/map/map-zone-alias.ts';
import type {MapProject, NativeBlock} from '../../../forge/map/map-types.ts';
import {t} from '../../../shared/i18n/i18n.ts';
import type {MapProblemRow} from './map-problems.ts';

/** Each allocation group describes one item's alternatives. A terminal in any alternative suffices. */
export function itemTerminalProblems(project: MapProject, language: string): MapProblemRow[] {
    const rows: MapProblemRow[] = [],
        zones = new Map(project.zones.map(zone => [zone.id, zone]));
    const check = (id: string, item: string, candidates: readonly string[]) => {
        const candidatesInMap = [...new Set(candidates)].flatMap(id => {
            const zone = zones.get(id);
            return zone ? [zone] : [];
        });
        if (
            !candidatesInMap.length ||
            candidatesInMap.some(zone => zone.nativeFields.ForbidTerminalsInZone !== true && nativeObjects(zone.nativeFields.TerminalPlacements).length > 0)
        )
            return;
        rows.push({
            code: 'item_no_terminal:' + id,
            severity: 'warning',
            objectId: candidatesInMap[0].id,
            text: t('mapReview.itemNoTerminal', {item, zones: candidatesInMap.map(zone => zoneTitle(project, zone.id)).join(' / ')}, language)
        });
    };
    const candidateIds = (group: NativeBlock[]) =>
        group.flatMap(row => {
            const ref = nativeObject(row.LocalIndex);
            return ref?.$ref === 'zone' && typeof ref.id === 'string' ? [ref.id] : [];
        });
    for (const key of project.pickups) check(key.id, t('mapReview.terminalCheckKey', {name: key.name}, language), key.candidateZoneIds);
    for (const door of project.doors)
        if (door.power && door.power.cellCount > 0)
            check(door.id, t('mapReview.terminalCheckBattery', {name: door.name}, language), door.power.candidateZoneIds);
    if (!project.native) return rows;
    for (const layer of [0, 1, 2] as const) {
        if (layer > 0 && project.native.levelFields[layer === 1 ? 'SecondaryLayerEnabled' : 'ThirdLayerEnabled'] !== true) continue;
        for (const [index, group] of bulkheadKeyGroups(project, layer).entries())
            check('bulkhead:' + layer + ':' + index, t('mapReview.terminalCheckBulkheadKey', {index: index + 1}, language), candidateIds(group));
        const layerData = nativeObject(project.native.levelFields[levelLayerKeys[layer]]);
        for (const [index, reference] of [nativeObject(layerData?.ObjectiveData), ...nativeObjects(layerData?.ChainedObjectiveData)].entries()) {
            if (!reference) continue;
            const ref = nativeObject(reference.DataBlockId);
            const objective = ref?.$ref === 'block' ? project.native.blocks.find(block => block.id === ref.id && block.type === 'WardenObjective') : undefined;
            const type = nativeNumber(objective?.fields.Type);
            // Collection, retrieval, distributed power cells and generator-cluster cells use item allocations.
            // Terminal, reactor and extraction destinations are not item candidates.
            if (type === undefined || ![3, 6, 7, 9].includes(type)) continue;
            const fields = objective!.fields;
            const amount =
                type === 6
                    ? Array.isArray(fields.Retrieve_Items)
                        ? fields.Retrieve_Items.length
                        : undefined
                    : nativeNumber(
                          fields[type === 3 ? 'Gather_SpawnCount' : type === 7 ? 'PowerCellsToDistribute' : 'CentralPowerGenClustser_NumberOfPowerCells']
                      );
            if (amount !== undefined && amount <= 0) continue;
            const groups = reference.ZonePlacementDatas;
            if (!Array.isArray(groups)) continue;
            for (const [groupIndex, group] of groups.entries())
                if (Array.isArray(group))
                    check(
                        levelLayerKeys[layer] + ':' + index + ':' + groupIndex,
                        t('mapReview.terminalCheckObjectiveItem', {index: groupIndex + 1}, language),
                        candidateIds(nativeObjects(group))
                    );
        }
    }
    return rows;
}
