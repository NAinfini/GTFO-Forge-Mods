import {selectedGuideBranches} from '../../forge/level-guide/guide-branches.ts';
import type {PublicLevelGuide} from '../../forge/level-guide/guide-public.ts';
import {guideMapUrl} from '../../shared/level-guide/guide-data.ts';
import type {MapStep} from '../level-guide-map/map-steps.ts';

type ReadyGuideRoute = Extract<PublicLevelGuide['sections']['route'], {status: 'ready'}>;

/** 与攻略图共用分支选择和原始步骤身份；筛选后的行号不能用于匹配物品配对。 */
export function guideRouteSteps(route: ReadyGuideRoute, requested: readonly string[], mapSteps: readonly MapStep[] = []) {
    const branches = selectedGuideBranches(route.branchGroups, requested);
    const byKey = new Map(mapSteps.map(step => [step.key, step]));
    return route.steps.flatMap((step, index) => {
        if (step.branch && !step.branch.options.some(option => branches.includes(option))) return [];
        const key = 'walk-' + index;
        return [{key, step, mapStep: byKey.get(key)}];
    });
}

/** 攻略正文与地图入口携带同一组 branch= 选项。 */
export function guideRouteMapUrl(level: string, branches: readonly string[], options: Parameters<typeof guideMapUrl>[1] = {}) {
    const selected = {...options, branch: branches.join(',')};
    return guideMapUrl(level, selected);
}
