import type {EditorProblem, ProblemField} from '../../../shared/editor/problems.tsx';
import type {MapProject} from '../../../forge/map/map-types.ts';
import type {MapObjectiveIssue} from '../../../forge/map/map-objective-checks.ts';
import {objectiveRepair, objectiveRepairField} from '../map-objective-repair.ts';
import {encodeSelection} from '../state/map-selection.ts';
import {isRecord} from '../../../forge/json.ts';

/** Plain data: the checker runs in a worker and its result is structured-cloned. */
export interface MapProblemPresentation extends Pick<EditorProblem, 'fixAction' | 'waitingChecks' | 'diagnostics'> {
    causeKey?: string;
}
export type PresentedMapProblem = EditorProblem & MapProblemPresentation;
export const mapProblemCause = (project: MapProject, code: string, owner: unknown) => JSON.stringify([project.id, code, owner]);

export function objectiveProblemPresentation(
    project: MapProject,
    issue: MapObjectiveIssue,
    language: string
): MapProblemPresentation & {field: ProblemField; causeKey: string} {
    const {context, code} = issue;
    const object = encodeSelection({type: 'objective', id: `${context.layer}:${context.chainId ?? 'main'}`});
    const field: ProblemField = {object, page: 'settings', field: 'objective-requirements'};
    const repair = objectiveRepair(issue, language);
    return {
        ...(repair
            ? {
                  fixAction: {
                      kind: 'field' as const,
                      label: repair.label,
                      field:
                          repair.kind === 'task'
                              ? {object: null, page: 'settings' as const, field: 'goal-task'}
                              : {...field, field: objectiveRepairField(issue)}
                  }
              }
            : {}),
        causeKey: mapProblemCause(project, code, [context.layer, context.chainId ?? null, issue.objectiveIndex, issue.objectId, issue.path ?? null]),
        field,
        diagnostics: [{source: 'objective', detail: issue.message}]
    };
}

/** Counts and native point distributions are both random; fixed placements are independent. */
export function hasPositiveRandomDistribution(project: MapProject): boolean {
    return project.zones.some(
        zone =>
            zone.enemies.some(enemy => enemy.count > 0) ||
            (Array.isArray(zone.nativeFields.EnemySpawningInZone) &&
                zone.nativeFields.EnemySpawningInZone.some(
                    row =>
                        isRecord(row) &&
                        typeof row.Distribution === 'number' &&
                        row.Distribution > 0 &&
                        typeof row.DistributionValue === 'number' &&
                        row.DistributionValue > 0
                ))
    );
}

/** Only equal causes in the same project merge; an equally worded finding in another task stays separate. */
export function mergeMapProblems(problems: readonly EditorProblem[]): PresentedMapProblem[] {
    const rows: PresentedMapProblem[] = [],
        byCause = new Map<string, PresentedMapProblem>();
    for (const input of problems) {
        const problem = input as PresentedMapProblem,
            key = problem.causeKey;
        const previous = key ? byCause.get(key) : undefined;
        if (!previous) {
            const row = {...problem};
            rows.push(row);
            if (key) byCause.set(key, row);
            continue;
        }
        if (problem.severity === 'blocker' || (problem.severity === 'warning' && previous.severity === 'info')) previous.severity = problem.severity;
        previous.field ??= problem.field;
        previous.fixAction ??= problem.fixAction;
        const diagnostics = [...(previous.diagnostics ?? []), ...(problem.diagnostics ?? [])];
        if (diagnostics.length)
            previous.diagnostics = diagnostics.filter(
                (row, index) => diagnostics.findIndex(other => other.source === row.source && other.detail === row.detail) === index
            );
        const waiting = [...(previous.waitingChecks ?? []), ...(problem.waitingChecks ?? [])];
        if (waiting.length)
            previous.waitingChecks = waiting.filter((row, index) => waiting.findIndex(other => other.id === row.id && other.message === row.message) === index);
    }
    return rows;
}
