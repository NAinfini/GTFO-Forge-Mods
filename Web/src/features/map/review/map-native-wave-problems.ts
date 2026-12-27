import {waveAnchorSettingsProblems, waveSpawnWarnings} from '../../../forge/map/map-wave-anchors.ts';
import {t} from '../../../shared/i18n/i18n.ts';
import {compiledGenerationIssues} from '../../../forge/map/map-generation-checks.ts';
import {globalWaveCapWarnings} from '../../../forge/map/map-global-wave-cap.ts';
import {rundownGenerationIssues} from '../../../forge/map/map-generation-rundown.ts';
import {generationProblemRow, mapGenerationFailure} from './map-generation-problems.ts';
import type {MapRundown} from '../../../forge/map/map-document.ts';
import type {EditorProblem} from '../../../shared/editor/problems.tsx';
import type {NativeGameData, NativeEditingDocument} from '../../../forge/map/map-native-types.ts';
import {waveHostLabels} from '../../../forge/map/map-wave-hosts.ts';
import {storedWaveHost} from '../../../forge/map/map-wave-data.ts';
import {mapWaveResources, waveResourceHost, type MapWaveResource} from '../../../forge/map/map-wave-resources.ts';
import {waveReferenceClosure, waveReferenceIssueText, waveResourceReferenceRoots} from '../../../forge/map/map-wave-export.ts';
import {collectNativeEvents} from '../../../forge/map/map-native-event-index.ts';
import {blockFor} from '../../../forge/map/map-native-lookup.ts';
import {createNativeEditingView} from '../../../forge/map/map-native-authoring.ts';
import {waveListField} from '../../../forge/map/map-waves.ts';
import {encodeSelection, type MapSelection} from '../state/map-selection.ts';
import {compileNativeRules} from '../../../forge/map/map-native-rules.ts';
import type {MapExportCompiler} from '../../../forge/map/map-export-compiler.ts';
import {createNativePopulationPlan, type NativePopulationPlan} from '../../../forge/map/map-native-population-plan.ts';
import {NativeEnemyEncodingError, nativeEnemyEncodingProblemText} from '../../../forge/map/map-native-population-buckets.ts';
import {nativeExportDiagnosticProblems} from './map-native-export-problems.ts';
import {nativeExportDiagnostics, nativeExportNumbering} from '../../../forge/map/map-game.ts';
import {rundownLevelProject} from '../../../forge/map/map-rundown.ts';
import {mapCarryItemIds} from '../../../forge/map/map-carry-items.ts';
import type {EnemyBehaviorLevel} from '../../../forge/map/map-enemy-behavior-usage.ts';
import type {NativeWaveCheckContext} from './map-native-wave-check.ts';
import {NativeWavePreparationCache} from './map-native-wave-preparation.ts';
import {mapCheckFailure} from './map-check-failure.ts';
import {nativeBehaviorProblems} from './map-native-behavior-problems.ts';
import {mapProblemRows, mapProblemsFromRows} from './map-problems.ts';
import type {PresentedMapProblem} from './map-problem-presentation.ts';

interface PreparedLevel {
    id: string;
    game?: NativeEditingDocument;
    resources?: MapWaveResource[];
    error?: unknown;
    failed: boolean;
}
interface NativeWavePreparation {
    levels: PreparedLevel[];
    allocationFailure?: NativeEnemyEncodingError;
}
export interface NativeWavePreparationSession {
    cache: NativeWavePreparationCache<NativeWavePreparation>;
    partsRevision: number;
    itemData: NativeGameData | null;
    /** The owner's level compilations: a level whose own inputs and population share did not change is not compiled again. */
    compiler: MapExportCompiler;
}
export const createNativeWavePreparationCache = () => new NativeWavePreparationCache<NativeWavePreparation>();

/** Read-only checker preparation. Its views never enter native editing or export preparation. */
async function prepareNativeWaves(
    rundown: MapRundown,
    data: NativeGameData,
    language: string,
    context?: NativeWaveCheckContext,
    compiler?: MapExportCompiler
): Promise<NativeWavePreparation> {
    let populationPlan: NativePopulationPlan | undefined, allocationFailure: NativeEnemyEncodingError | undefined;
    if (context?.catalog && context.templates) {
        try {
            populationPlan = await createNativePopulationPlan(
                {expeditions: rundown.expeditions.filter(level => level.exportEnabled !== false)},
                data,
                language
            );
        } catch (error) {
            context.signal?.throwIfAborted();
            if (!(error instanceof NativeEnemyEncodingError)) throw error;
            allocationFailure = error;
        }
    }
    // One level at a time: each compile holds the level's whole native document while it runs, and the work is CPU-bound on this thread anyway,
    // so running them side by side only multiplied the peak memory. The turn between levels lets an abort message land.
    const prepare = async (level: MapRundown['expeditions'][number]): Promise<PreparedLevel> => {
        if (allocationFailure && level.exportEnabled !== false) return {id: level.id, failed: true};
        try {
            context?.signal?.throwIfAborted();
            const plan = populationPlan?.levelIds.includes(level.id)
                ? populationPlan
                : context?.catalog && context.templates
                  ? await createNativePopulationPlan({expeditions: [level]}, data, language)
                  : undefined;
            const project = rundownLevelProject(rundown, level);
            const game =
                context?.catalog && context.templates && plan && compiler
                    ? await compiler.compile({
                          project,
                          data,
                          catalog: context.catalog,
                          templates: context.templates,
                          language,
                          purpose: 'resource-read',
                          population: {plan, levelId: level.id}
                      })
                    : context?.catalog && context.templates
                      ? await compileNativeRules(
                            project,
                            data,
                            context.catalog,
                            context.templates,
                            language,
                            'resource-read',
                            plan ? {plan, levelId: level.id} : undefined
                        )
                      : createNativeEditingView(level.project, data);
            context?.signal?.throwIfAborted();
            const resources = await mapWaveResources(level.id, level.project, game, data, {origins: 'all'});
            context?.signal?.throwIfAborted();
            return {id: level.id, game, resources, failed: false};
        } catch (error) {
            context?.signal?.throwIfAborted();
            return {id: level.id, error, failed: true};
        }
    };
    const levels: PreparedLevel[] = [];
    for (const level of rundown.expeditions) {
        await new Promise<void>(resolve => setTimeout(resolve, 0));
        levels.push(await prepare(level));
    }
    return {levels, allocationFailure};
}

/** Supply the checklist's existing wave checks with the real native catalogue before download.
 * Other levels have no field in the current editor; never invent a cross-level field address. */
export async function nativeWaveExportProblems(
    rundown: MapRundown,
    data: NativeGameData,
    language: string,
    expeditionId?: string,
    context?: NativeWaveCheckContext,
    preparation?: NativeWavePreparationSession,
    authoredByLevel: ReadonlyMap<string, readonly PresentedMapProblem[]> = new Map()
): Promise<EditorProblem[]> {
    const authored = new Map(authoredByLevel);
    const authorRows = (level: MapRundown['expeditions'][number]) => {
        let rows = authored.get(level.id);
        if (!rows) {
            const templates = context?.templates ?? [];
            rows = mapProblemsFromRows(
                level.project,
                mapProblemRows(
                    rundownLevelProject(rundown, level),
                    templates,
                    language,
                    rundown.roomLibrary,
                    undefined,
                    undefined,
                    undefined,
                    undefined,
                    mapCarryItemIds(rundown.carryItems)
                ),
                templates
            );
            authored.set(level.id, rows);
        }
        return rows;
    };
    context?.signal?.throwIfAborted();
    const load = async () => {
        const value = await prepareNativeWaves(rundown, data, language, context, preparation?.compiler);
        preparation?.compiler.forgetUnused();
        return value;
    };
    const prepared = preparation
        ? await preparation.cache.read(
              rundown,
              data,
              language,
              context,
              preparation.partsRevision,
              preparation.itemData,
              load,
              result => !result.allocationFailure && result.levels.every(level => !level.failed)
          )
        : await load();
    context?.signal?.throwIfAborted();
    const {allocationFailure} = prepared;
    // The export's package-wide block numbering (the wave anchors read the settings numbers it assigns): taken level by level in Rundown order, as the export does.
    const exportedIds = new Map<string, ReadonlyMap<string, number>>(),
        numberingFailures = new Map<string, unknown>();
    if (context?.catalog && context.templates && !allocationFailure) {
        const numbering = nativeExportNumbering(data);
        for (const [index, level] of rundown.expeditions.entries()) {
            const snapshot = prepared.levels[index];
            if (level.exportEnabled === false || !snapshot?.game) continue;
            try {
                exportedIds.set(level.id, new Map(numbering.forLevel(snapshot.game).ids));
            } catch (error) {
                numberingFailures.set(level.id, error);
            }
        }
    }
    const compiled: Omit<EnemyBehaviorLevel, 'slot'>[] = [];
    const levels = await Promise.all(
        rundown.expeditions.map(async (level, index) => {
            try {
                if (allocationFailure && level.exportEnabled !== false)
                    return allocationFailure.problems.map((problem, index): EditorProblem => {
                        const sources = 'groups' in problem ? problem.groups : 'group' in problem ? [problem.group] : [problem.left, problem.right];
                        const owner = sources.find(
                            source =>
                                source.levelId === level.id &&
                                source.budgetId &&
                                level.project.zones.some(zone => zone.enemies.some(budget => budget.id === source.budgetId))
                        );
                        return {
                            id: `${level.id}:native-allocation:${index}`,
                            severity: 'blocker',
                            where: level.project.name,
                            message: nativeEnemyEncodingProblemText(problem, language),
                            ...(owner?.budgetId && (expeditionId === undefined || level.id === expeditionId)
                                ? {
                                      field: {
                                          object: encodeSelection({type: 'enemy-budget', id: owner.budgetId, zoneId: owner.zoneId}),
                                          page: 'settings',
                                          field: ''
                                      }
                                  }
                                : {})
                        };
                    });
                const snapshot = prepared.levels[index];
                if (snapshot.failed) throw snapshot.error;
                const game = snapshot.game!,
                    resources = snapshot.resources!;
                const authoredCaps = new Set(globalWaveCapWarnings(level.project, language).map(row => row.code + ':' + row.objectId));
                const caps = globalWaveCapWarnings(level.project, language, data)
                    .filter(row => !authoredCaps.has(row.code + ':' + row.objectId))
                    .map(
                        (row): EditorProblem => ({
                            id: level.id + ':' + row.code,
                            severity: 'warning',
                            message: row.text,
                            where: level.project.name,
                            field: {object: encodeSelection({type: 'system-object', id: row.objectId}), page: 'settings', field: ''}
                        })
                    );
                // These private native facts are read-only. All behavior roots, source reads, labels
                // and diagnostic field locations below use the exact current project and Rundown.
                compiled.push({id: level.id, project: rundownLevelProject(rundown, level), game, waves: resources});
                const {issues} = waveReferenceClosure(waveResourceReferenceRoots(resources, game, false, language), game, data);
                const waveProblems = issues.map((issue, index): EditorProblem => {
                    const row = resources.find(row => row.address === issue.resource),
                        wave = level.project.waves?.find(wave => wave.id === issue.wave);
                    let selection: MapSelection | undefined;
                    if (row?.composition && !row.assignment) selection = {type: 'level-row', id: 'reinforcements/' + row.composition.id};
                    else if (row) {
                        const host = row.assignment ? {...row.assignment.host, id: row.ownerId} : waveResourceHost(row, level.project, game, data);
                        const root = row.ownerType === 'Rundown' ? game.level : blockFor(game, data, row.ownerType, row.ownerId);
                        const path = row.path.at(-1) === 'EnemyWaveData' ? row.path.slice(0, -1) : row.path;
                        const entry = root
                            ? collectNativeEvents(row.ownerType, row.ownerId, root).find(entry =>
                                  host.effectId
                                      ? String(entry.event.authorId ?? '').startsWith(`fx/${host.effectId}/`)
                                      : JSON.stringify(entry.path) === JSON.stringify(path)
                              )
                            : undefined;
                        const context = waveHostLabels(level.project, row.assignment?.host ?? storedWaveHost(game, host), entry, language);
                        const terminal = entry?.path.includes('TerminalPlacements') ? context.terminal : undefined;
                        selection = terminal
                            ? {type: 'terminal-command', id: JSON.stringify([terminal.index, terminal.command]), zoneId: terminal.zoneId}
                            : context.layer !== undefined
                              ? {type: 'objective', id: context.layer + ':main'}
                              : entry?.zoneId
                                ? {type: 'zone', id: entry.zoneId}
                                : wave
                                  ? {type: 'level-row', id: 'reinforcements/' + wave.id}
                                  : undefined;
                    }
                    return {
                        id: `${level.id}:wave_reference_missing:${issue.wave}:${index}`,
                        severity: 'blocker',
                        message: waveReferenceIssueText(issue, language),
                        where: issue.name,
                        ...(selection && (expeditionId === undefined || level.id === expeditionId)
                            ? {
                                  field: {
                                      object: encodeSelection(selection),
                                      page: selection.type === 'level-row' ? ('settings' as const) : ('triggers' as const),
                                      field: selection.type === 'level-row' && wave ? waveListField(wave.id) : ''
                                  }
                              }
                            : {})
                    };
                });
                const generation = context?.templates ? compiledGenerationIssues(level.project, game, context.templates, language) : [];
                const generationSources = new Set(generation.map(issue => JSON.stringify([issue.code, issue.roomId ?? issue.zoneId, issue.path])));
                const diagnostics =
                    context?.catalog && context.templates ? nativeExportDiagnostics(level, game, data, {templates: context.templates, language}) : null;
                const native = diagnostics
                    ? nativeExportDiagnosticProblems(
                          level,
                          game,
                          {
                              ...diagnostics,
                              issues: diagnostics.issues.filter(
                                  issue =>
                                      issue.source !== 'rules' ||
                                      !generationSources.has(JSON.stringify([issue.code, issue.objectId ?? null, issue.rule?.fieldPath ?? null]))
                              )
                          },
                          {language, expeditionId}
                      )
                    : [];
                const spawnWarnings = waveSpawnWarnings({project: rundownLevelProject(rundown, level), game, data}, language).map(
                    (row): EditorProblem => ({
                        id: level.id + ':wave_spawn_points:' + row.id,
                        severity: 'warning',
                        message: row.text,
                        where: level.project.name,
                        ...(expeditionId === undefined || expeditionId === level.id
                            ? {field: {object: encodeSelection({type: 'zone', id: row.zoneId}), page: 'settings', field: ''}}
                            : {})
                    })
                );
                // The export's wave anchor gate: a library wave whose settings number the package cannot write stops the export.
                if (numberingFailures.has(level.id)) throw numberingFailures.get(level.id);
                const anchorProblems = exportedIds.has(level.id)
                    ? waveAnchorSettingsProblems({
                          project: rundownLevelProject(rundown, level),
                          game,
                          exportedIds: exportedIds.get(level.id)!,
                          waveOrigins: resources
                      }).map(
                          (problem, index): EditorProblem => ({
                              id: `${level.id}:wave_anchor_settings:${problem.waveId}:${index}`,
                              severity: 'blocker',
                              where: problem.waveName,
                              message: t(
                                  problem.code === 'missing' ? 'mapProject.wave_anchor_settings_missing' : 'mapProject.wave_anchor_settings_id',
                                  {
                                      level: level.project.name || level.id,
                                      wave: problem.waveName,
                                      settings: String(problem.value ?? ''),
                                      minimum: problem.minimum,
                                      maximum: problem.maximum
                                  },
                                  language
                              ),
                              ...(expeditionId === undefined || expeditionId === level.id
                                  ? {
                                        field: {
                                            object: encodeSelection({type: 'level-row', id: 'reinforcements/' + problem.waveId}),
                                            page: 'settings' as const,
                                            field: waveListField(problem.waveId)
                                        }
                                    }
                                  : {})
                          })
                      )
                    : [];
                return [
                    ...caps,
                    ...anchorProblems,
                    ...spawnWarnings,
                    ...waveProblems,
                    ...native,
                    ...generation.map((issue, index): PresentedMapProblem => {
                        const row = generationProblemRow(issue);
                        return {
                            id: level.id + ':generation:' + index,
                            severity: issue.severity ?? 'blocker',
                            message: row.text,
                            where: level.project.name,
                            diagnostics: row.diagnostics,
                            ...(expeditionId === undefined || expeditionId === level.id ? {field: row.field} : {})
                        };
                    })
                ];
            } catch (error) {
                context?.signal?.throwIfAborted();
                const generationFailure = mapGenerationFailure(level.project, error, language);
                if (generationFailure)
                    return generationFailure.map(row => (expeditionId === undefined || expeditionId === level.id ? row : {...row, field: undefined}));
                if (error instanceof NativeEnemyEncodingError)
                    return error.problems.map((problem, index) => ({
                        id: `${level.id}:native-allocation:${index}`,
                        severity: 'blocker' as const,
                        where: level.project.name,
                        message: nativeEnemyEncodingProblemText(problem, language)
                    }));
                return mapCheckFailure(level, authorRows(level), language, error, 'waves').map(row =>
                    expeditionId === undefined || expeditionId === level.id ? row : {...row, field: undefined, fixAction: undefined}
                );
            }
        })
    );
    compiled.sort(
        (left, right) => rundown.expeditions.findIndex(level => level.id === left.id) - rundown.expeditions.findIndex(level => level.id === right.id)
    );
    const problems: PresentedMapProblem[] = levels.flat();
    if (context?.catalog && context.templates) {
        for (const {projectId, issue} of await rundownGenerationIssues(
            rundown,
            compiled.filter(level => rundown.expeditions.find(entry => entry.id === level.id)?.exportEnabled !== false),
            data,
            language
        )) {
            const level = rundown.expeditions.find(level => level.project.id === projectId)!;
            const row = generationProblemRow(issue);
            problems.push({
                id: level.id + ':generation-merge:' + issue.code,
                severity: issue.severity ?? 'blocker',
                message: row.text,
                where: level.project.name,
                diagnostics: row.diagnostics,
                ...(expeditionId === undefined || expeditionId === level.id ? {field: row.field} : {})
            });
        }
    }
    if (context?.catalog && context.templates && compiled.length)
        problems.push(...(await nativeBehaviorProblems(rundown, compiled, data, language, context, expeditionId, authorRows)));
    return problems;
}
