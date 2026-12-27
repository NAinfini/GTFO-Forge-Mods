// 一关现在的状态，关卡卡片、列表和概况页「导出前」共用：刚开始（只有电梯）时数还差几步；之后看检查结果。
import type {MapExpedition} from '../../../forge/map/map-document.ts';
import {objectiveTypeLabelKey, planObjectives} from '../../../forge/map/map-objective-zones.ts';
import type {MapProject} from '../../../forge/map/map-types.ts';
import type {EditorProblem} from '../../../shared/editor/problems.tsx';
import type {MapReadProblem} from '../review/map-native-wave-check.ts';
import type {LevelStatus} from './expedition-board.tsx';

export function levelStartSteps(project: MapProject) {
    const main = planObjectives(project).find(row => row.context.layer === 0 && !row.context.chainId);
    return {
        entry: project.rooms.some(room => room.id === project.entryRoomId),
        objective: !!main && objectiveTypeLabelKey(main.type) !== null,
        extraction: project.extraction !== null
    };
}

/** 这一关挡导出或该改的问题（不含只在来源上的提示和还在读取的行）。 */
export const levelProblems = (rows: readonly EditorProblem[]) => rows.filter(row => !(row as MapReadProblem).sourceOnly && row.readState !== 'loading');

export function levelStatus(entry: MapExpedition, rows: readonly EditorProblem[]): LevelStatus {
    if (rows.some(row => row.readState === 'loading')) return {kind: 'checking'};
    if (entry.project.rooms.length <= 1) {
        const missing = Object.values(levelStartSteps(entry.project)).filter(done => !done).length;
        if (missing) return {kind: 'fresh', missing};
    }
    const problems = levelProblems(rows);
    return problems.length ? {kind: 'problems', count: problems.length, first: problems[0]!.message} : {kind: 'ready'};
}
