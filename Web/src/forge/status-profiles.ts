import {graphEnumSets} from './generated/wire.ts';
import {defineDataResource} from './lib/data-resource.ts';

/** 状态的叠层、免疫与可驱散性由 catalog 的 `statusProfiles` 逐状态声明（FORGE-FRAMEWORK §3.4
 *  统一选项），每一条都引用共享集合 `stack_policy` / `status_immunity` / `status_removal`。
 *  这里只投影成契约的两个问题：作者选了一个状态时，编辑器要给这个状态显示它的声明，编译器要按
 *  这份声明写默认值（运行时不猜）。状态种类的成员表仍只有 `graphEnumSets.status_kind` 一处。 */
interface StatusProfileView {
    /** 这个状态的默认叠层方式，`stack_policy` 的成员。 */
    stack: string;
    /** 免疫的接收者怎么对待新的施加，`status_immunity` 的成员。 */
    immunity: string;
    /** 实例默认怎么结束，`status_removal` 的成员。 */
    removal: string;
}
// 站点只打包每个档案的三个默认值（data/authoring/site-capabilities.json，由目录生成）。
interface CatalogProfile {
    stack?: string;
    immunity?: string;
    removal?: string;
}
/** 一个状态在契约里声明的成员，或没有这一行。声明的成员必须真的属于它自己引用的集合，
 *  否则这个名字读起来像事实而其实没有读者：那种行按没有处理。 */
function member(set: string, value: unknown): string | undefined {
    return typeof value === 'string' && (graphEnumSets as Record<string, readonly string[]>)[set]?.includes(value) ? value : undefined;
}
const views = defineDataResource('data/authoring/site-capabilities.json', value => {
    const profiles = (value as {statusProfiles: Record<string, CatalogProfile>}).statusProfiles;
    const result = new Map<string, StatusProfileView>();
    for (const [kind, profile] of Object.entries(profiles)) {
        if (!graphEnumSets.status_kind.includes(kind as never)) continue;
        const stack = member('stack_policy', profile.stack),
            immunity = member('status_immunity', profile.immunity),
            removal = member('status_removal', profile.removal);
        if (stack && immunity && removal) result.set(kind, {stack, immunity, removal});
    }
    return result;
});
/** 一个声明状态的档案，或没有：没有档案的状态不编默认值，也不显示声明。 */
export const statusProfile = (kind: string): StatusProfileView | undefined => views.get().get(kind);
/** 一个状态默认怎么结束：档案自己的声明，档案不认时用运行时的默认值
 *  （`EffectOptions.Parse`：`removal` 省略即 `until-expiry`）。 */
export const statusRemovalDefault = (kind: string): string => statusProfile(kind)?.removal ?? 'until-expiry';
