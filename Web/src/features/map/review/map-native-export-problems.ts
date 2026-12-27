import {t, localized} from '../../../shared/i18n/i18n.ts';
import type {EditorProblem} from '../../../shared/editor/problems.tsx';
import type {MapRundown} from '../../../forge/map/map-document.ts';
import type {MapProject} from '../../../forge/map/map-types.ts';
import type {NativeGameDocument} from '../../../forge/map/map-native-types.ts';
import {nativeExportDiagnostics, type NativeExportDiagnostic} from '../../../forge/map/map-game.ts';
import {nativeNumber, nativeObject, nativeObjects} from '../../../forge/map/map-native-values.ts';
import {objectiveLayerKeys} from '../../../forge/map/map-native-objective-context.ts';
import {enemyFamilyNames} from '../../../forge/map/map-enemy-candidates.ts';
import {authoredEnemyReference, enemyReferenceLabel} from '../../../forge/map/map-enemy-mounts.ts';
import {zoneTitle} from '../../../forge/map/map-zone-alias.ts';
import {encodeSelection, type MapSelection} from '../state/map-selection.ts';
import {progressionProblemField} from '../level/map-native-progression-selection.ts';
import {zoneForDoor} from '../../../forge/map/map-zone-tree.ts';
import {mapExportIssueTarget} from './map-export-issues.ts';
import {mapBehaviorLedgerField} from '../map-behavior-host.ts';
import {mapProblemCause, mergeMapProblems, objectiveProblemPresentation, type PresentedMapProblem} from './map-problem-presentation.ts';

export function nativeExportIssueSelection(project: MapProject, game: NativeGameDocument, issue: NativeExportDiagnostic): MapSelection | undefined {
    const bindings = game.bindings;
    const enumField = issue.gtfo?.native;
    // The compiler binds each random-distribution rule independently. Follow that identity,
    // not the array index or generated number, across all three native Difficulty fields.
    if (enumField?.generatedDifficulty) {
        const source = enumField.generatedDifficulty,
            zone = project.zones.find(zone => zone.id === source.zoneId);
        const budget = zone?.enemies.find(budget => budget.id === source.budgetId);
        if (zone && budget) return {type: 'enemy-budget', id: budget.id, zoneId: zone.id};
    }
    const objectId = issue.objectId ?? issue.native?.objectId ?? issue.gtfo?.objectId;
    if (objectId) {
        const zone = project.zones.find(zone => zone.enemies.some(budget => budget.id === objectId));
        if (zone) return {type: 'enemy-budget', id: objectId, zoneId: zone.id};
    }
    const authored = mapExportIssueTarget(project, objectId);
    if (objectId) return authored ?? undefined;
    let layoutId = issue.native?.layoutId,
        zoneIndex = issue.native?.zoneIndex,
        terminalIndex = issue.native?.terminalIndex;
    if (enumField?.type === 'LevelLayout' && enumField.id !== null && enumField.path[0] === 'Zones' && typeof enumField.path[1] === 'number') {
        layoutId = enumField.id;
        const zone = nativeObjects(game.blocks.LevelLayout?.find(block => block.persistentID === layoutId)?.Zones)[enumField.path[1]];
        zoneIndex = nativeNumber(zone?.LocalIndex);
        const terminal = enumField.path.indexOf('TerminalPlacements');
        if (terminal >= 0 && typeof enumField.path[terminal + 1] === 'number') terminalIndex = enumField.path[terminal + 1] as number;
    }
    if (layoutId !== undefined && zoneIndex !== undefined && bindings) {
        const owner = Object.entries(bindings.zones).find(
            ([id, value]) => project.zones.some(zone => zone.id === id) && bindings.layouts[value.layoutId]?.id === layoutId && value.index === zoneIndex
        )?.[0];
        if (owner) {
            if (terminalIndex !== undefined) {
                const compiledZone = nativeObjects(game.blocks.LevelLayout?.find(block => block.persistentID === layoutId)?.Zones).find(
                    zone => zone.LocalIndex === zoneIndex
                );
                const id = nativeObjects(compiledZone?.TerminalPlacements)[terminalIndex]?.authorId;
                return typeof id === 'string' ? (mapExportIssueTarget(project, id) ?? undefined) : undefined;
            }
            if (issue.code === 'door-sealed-no-opener') {
                const id = project.zones.find(zone => zone.id === owner)?.entryDoorId;
                return id ? (mapExportIssueTarget(project, id) ?? undefined) : undefined;
            }
            return {type: 'zone', id: owner};
        }
    }
    const objectiveId = issue.native?.objectiveId ?? (enumField?.type === 'WardenObjective' ? enumField.id : undefined);
    if (objectiveId !== undefined && objectiveId !== null) {
        const candidates: MapSelection[] = [],
            requestedLayer = issue.native?.layer;
        let unlocatedReference = false;
        for (const [layer, key] of objectiveLayerKeys.entries()) {
            if (requestedLayer !== undefined && requestedLayer !== layer) continue;
            if ((layer === 1 && game.level.SecondaryLayerEnabled !== true) || (layer === 2 && game.level.ThirdLayerEnabled !== true)) continue;
            const owner = nativeObject(game.level[key]);
            if (nativeObject(owner?.ObjectiveData)?.DataBlockId === objectiveId) candidates.push({type: 'objective', id: layer + ':main'});
            for (const chain of nativeObjects(owner?.ChainedObjectiveData).filter(row => row.DataBlockId === objectiveId)) {
                if (typeof chain.authorId === 'string' && chain.authorId) candidates.push({type: 'objective', id: layer + ':' + chain.authorId});
                else unlocatedReference = true;
            }
        }
        // A shared block can be referenced by several layers or chain rows. A block ID alone
        // does not identify which author row caused the finding, so never select the first one.
        if (candidates.length === 1 && !unlocatedReference) return candidates[0];
    }
    return undefined;
}

/** Present the compiler's diagnostic snapshot without changing its severity or losing a risk. */
export function nativeExportDiagnosticProblems(
    entry: Pick<MapRundown['expeditions'][number], 'id' | 'project'>,
    game: NativeGameDocument,
    {issues}: Pick<ReturnType<typeof nativeExportDiagnostics>, 'issues'>,
    {language = 'zh', expeditionId}: {language?: string; expeditionId?: string} = {}
): EditorProblem[] {
    const occurrences = new Map<string, number>(),
        generatedOwners = new Set<string>();
    const rows = issues.flatMap((issue): PresentedMapProblem[] => {
        if (issue.source === 'rules' && issue.rule?.informational) return [];
        const rule = issue.rule;
        if (rule) {
            const presentation = rule.objective
                ? objectiveProblemPresentation(entry.project, rule.objective, language)
                : {
                      causeKey: mapProblemCause(entry.project, rule.code, rule.objectId),
                      ...(rule.objectId && mapExportIssueTarget(entry.project, rule.objectId)
                          ? {field: progressionProblemField(entry.project, mapExportIssueTarget(entry.project, rule.objectId)!)}
                          : {})
                  };
            const cause = presentation.causeKey;
            const n = occurrences.get(cause) ?? 0;
            occurrences.set(cause, n + 1);
            return [
                {
                    id: entry.id + ':rules:' + JSON.stringify([cause, rule.fieldPath ?? null, n]),
                    severity: issue.severity === 'error' ? 'blocker' : 'warning',
                    message: issue.message,
                    where: entry.project.name,
                    ...presentation,
                    diagnostics: [{source: issue.source, detail: issue.message}],
                    ...(expeditionId !== undefined && expeditionId !== entry.id ? {field: undefined, fixAction: undefined} : {})
                }
            ];
        }
        if (issue.code === 'behavior-unmounted' && issue.objectId)
            return [
                {
                    id: `${entry.id}:behavior-unmounted:${issue.objectId}`,
                    severity: 'warning',
                    where: entry.project.name,
                    message: issue.message,
                    ...(expeditionId === undefined || expeditionId === entry.id ? {field: mapBehaviorLedgerField(issue.objectId)} : {})
                }
            ];
        const selection = nativeExportIssueSelection(entry.project, game, issue);
        const generated = issue.gtfo?.native?.generatedDifficulty !== undefined && selection?.type === 'enemy-budget';
        // Three native fields describe one generated distribution. Show one card only when all
        // findings resolve to that exact current author identity; keep every raw package finding.
        const generatedOwner = generated && selection?.type === 'enemy-budget' ? encodeSelection(selection) : undefined;
        if (generatedOwner) {
            if (generatedOwners.has(generatedOwner)) return [];
            generatedOwners.add(generatedOwner);
        }
        const zoneId =
            selection?.zoneId ??
            (selection?.type === 'zone'
                ? selection.id
                : selection?.type === 'terminal'
                  ? selection.roomId
                  : selection?.type === 'door'
                    ? zoneForDoor(entry.project, selection.id)
                    : undefined);
        const zone = zoneId ? entry.project.zones.find(zone => zone.id === zoneId) : undefined;
        const budget = selection?.type === 'enemy-budget' ? zone?.enemies.find(row => row.id === selection.id) : undefined;
        const family = budget ? enemyFamilyNames()[budget.enemyId] : undefined;
        const authoredEnemy = budget?.typeId === undefined ? null : authoredEnemyReference(budget.typeId);
        const enemy = authoredEnemy
            ? enemyReferenceLabel(entry.project, authoredEnemy)
            : family
              ? localized({zh: family.zh, en: family.en}, language)
              : budget
                ? t('map.zoneEnemies', {}, language)
                : undefined;
        const where = [entry.project.name, zone ? zoneTitle(entry.project, zone.id) : undefined, enemy].filter(Boolean).join(' · ');
        const native = issue.gtfo?.native;
        const address = generatedOwner ? 'generated-difficulty' : native ? JSON.stringify([native.type, native.path]) : (issue.gtfo?.path ?? null);
        const key = JSON.stringify([issue.source, issue.code, selection ? encodeSelection(selection) : null, address]);
        const n = occurrences.get(key) ?? 0;
        occurrences.set(key, n + 1);
        return [
            {
                id: `${entry.id}:native:${key}:${n}`,
                severity: issue.severity === 'error' ? 'blocker' : 'warning',
                where,
                message: issue.message,
                ...(selection && (expeditionId === undefined || expeditionId === entry.id) ? {field: progressionProblemField(entry.project, selection)} : {})
            }
        ];
    });
    return mergeMapProblems(rows);
}
