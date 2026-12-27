import {t} from '../../../shared/i18n/i18n.ts';
import type {MapProject} from '../../../forge/map/map-types.ts';
import {ForgeGraphValidationError} from '../../../forge/graph.ts';
import {NativeRuleValidationError} from '../../../forge/map/map-rule-diagnostics.ts';
import {mapProblemCause, mergeMapProblems, objectiveProblemPresentation, type PresentedMapProblem} from './map-problem-presentation.ts';
import {errorMessage} from '../../../forge/json.ts';

/** A compiler refusal caused by an authoring blocker is a dependent check, not a second repair. */
export function mapCheckFailure(
    level: {id: string; project: MapProject},
    authored: readonly PresentedMapProblem[],
    language: string,
    error: unknown,
    stage: 'waves' | 'behavior'
): PresentedMapProblem[] {
    const detail = errorMessage(error);
    const failures = error instanceof ForgeGraphValidationError ? error.issues.map(issue => issue.diagnostic) : detail.split('\n').filter(Boolean);
    const ruleCauses =
        error instanceof NativeRuleValidationError
            ? new Set(
                  error.issues.map(issue =>
                      issue.objective
                          ? objectiveProblemPresentation(level.project, issue.objective, language).causeKey
                          : mapProblemCause(level.project, issue.code, issue.objectId)
                  )
              )
            : undefined;
    const matched = authored.filter(
        row =>
            row.severity === 'blocker' &&
            (ruleCauses
                ? row.causeKey !== undefined && ruleCauses.has(row.causeKey)
                : failures.some(failure => row.diagnostics?.some(entry => entry.detail === failure) || row.message === failure))
    );
    const known = new Set(matched.flatMap(row => [row.message, ...(row.diagnostics ?? []).map(entry => entry.detail)]));
    const rows: PresentedMapProblem[] = matched.map(row => ({
        ...row,
        id: level.id + ':' + row.id + ':' + stage,
        message: row.message,
        waitingChecks: [{id: level.id + ':' + stage, message: t('mapNativeChecks.waiting.' + stage, {}, language)}],
        diagnostics: [...(row.diagnostics ?? []), {source: stage, detail}]
    }));
    const unresolved = ruleCauses
        ? [...ruleCauses].some(cause => !matched.some(row => row.causeKey === cause))
        : !failures.length || failures.some(failure => !known.has(failure));
    if (unresolved)
        rows.push({
            id: `${level.id}:${stage}:data-unavailable`,
            severity: 'blocker',
            where: level.project.name,
            message: t('mapNativeChecks.failed.' + stage, {}, language),
            readState: 'failed',
            diagnostics: [{source: stage, detail}]
        } as (typeof rows)[number]);
    return mergeMapProblems(rows);
}
