import {mapGenerationIssues, generationRefusalIssue, type MapGenerationIssue} from '../../../forge/map/map-generation-checks.ts';
import {GenerationRefusal} from '../../../forge/map/map-generation-plan.ts';
import type {MapProject, NativeRoomTemplate} from '../../../forge/map/map-types.ts';
import type {EditorProblem} from '../../../shared/editor/problems.tsx';
import {encodeSelection} from '../state/map-selection.ts';
import type {MapProblemRow} from './map-problems.ts';

export function generationProblemRow(issue: MapGenerationIssue): MapProblemRow {
    const selection =
        issue.connectionId && issue.exitId && issue.roomId
            ? {type: 'connector' as const, id: issue.exitId, roomId: issue.roomId}
            : issue.roomId
              ? {type: 'room' as const, id: issue.roomId, roomId: issue.roomId}
              : issue.zoneId
                ? {type: 'zone' as const, id: issue.zoneId}
                : null;
    return {
        code: issue.code,
        text: issue.message,
        objectId: issue.roomId ?? issue.zoneId,
        severity: issue.severity ?? 'blocker',
        diagnostics: [{source: 'generation', detail: issue.code + ' @ ' + issue.path}],
        ...(selection ? {field: {object: encodeSelection(selection), page: 'settings', field: 'generation'}} : {})
    };
}
export function mapGenerationProblemRows(project: MapProject, templates: readonly NativeRoomTemplate[], language: string): MapProblemRow[] {
    return mapGenerationIssues(project, templates, language).map(generationProblemRow);
}
export function mapGenerationFailure(project: MapProject, error: unknown, language: string): EditorProblem[] | null {
    if (!(error instanceof GenerationRefusal)) return null;
    const row = generationProblemRow(generationRefusalIssue(error, project, undefined, language));
    return [
        {
            id: project.id + ':generation:' + error.code + ':' + error.path,
            severity: 'blocker',
            message: row.text,
            field: row.field,
            diagnostics: row.diagnostics
        } as EditorProblem
    ];
}
