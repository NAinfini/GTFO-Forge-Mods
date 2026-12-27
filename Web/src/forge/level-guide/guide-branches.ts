import type {PublicLevelGuide} from './guide-public.ts';

type Route = Extract<PublicLevelGuide['sections']['route'], {status: 'ready'}>;
/** 每组恰好一个选项；未知或缺省 URL 选项使用该组第一项。 */
export function selectedGuideBranches(groups: Route['branchGroups'], requested: readonly string[] = []): string[] {
    return groups.map(group => group.options.find(option => requested.includes(option.id))?.id ?? group.options[0]!.id);
}
