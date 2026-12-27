import type {PublicLevelLayout} from '../../forge/level-guide/guide-layout.ts';
import type {PublicLevelGuide, PublicPlan, PublicText} from '../../forge/level-guide/guide-public.ts';
import type {GuideAnimationFile, GuideStrategyKind} from '../../forge/level-guide/guide-source.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {pick} from '../../shared/level-guide/guide-data.ts';
import {objectZone, zoneTitle} from './map-model.ts';
import type {MapStep} from './map-steps.ts';
import {enemyName, formatNumber} from './map-format.ts';
import type {MapModel} from './map-types.ts';

// 所选路线的逐区打法与布防位置，地图（2D、3D）、详情与播放共用这一份。
// 区域建议（sneakRecommended）是区域本身的属性，与路线打法分开，直接读布局。

/** 打法的读法：只按 approach 归类；待审记录不带任何已决定的行动。conditional 表示有等条件发生才处理的敌人。 */
type TacticKind = 'clear' | 'sneak' | 'mixed';
export type ZoneTacticView = {
    zone: string;
    kind: TacticKind;
    conditional: boolean;
    note: PublicText;
    kills: {names: PublicText[]; scope: 'zone' | 'path' | 'first-room'; required: boolean; condition: PublicText | null}[];
    spared: PublicText[];
};
export type DefenseView = NonNullable<PublicLevelLayout['defenseMarkers']>[number];

/** 通关流程的路线键是 walk；过法用它在「过法对比」里的 id。 */
export const routeKey = (plan: PublicPlan | undefined) => plan?.strategy ?? 'walk';

/** 所选路线的逐区打法（按区域地址）。敌人名字取动画投影给这条路线这个区域的原生敌种名（官方中文名与英文名）；
 *  动画不可用时退回布局里这个区域同一敌种编号的敌种名，都没有时写「未知敌人」，不把内部编号给玩家看。 */
export function routeZoneTactics(
    guide: PublicLevelGuide | undefined,
    plan: PublicPlan | undefined,
    animation: GuideAnimationFile | null | undefined,
    layout: PublicLevelLayout | null | undefined
): Map<string, ZoneTacticView> {
    const map = guide?.sections.map.status === 'ready' ? guide.sections.map : null;
    const list = plan ? plan.zoneTactics : (map?.zoneTactics ?? []),
        route = routeKey(plan);
    const result = new Map<string, ZoneTacticView>();
    for (const entry of list) {
        if (entry.review !== 'reviewed' || !entry.approach.length) continue;
        const kinds = animation?.zoneTactics.find(value => value.route === route && value.zone === entry.zone.address)?.enemyKinds ?? [];
        const groups = layout?.zones.find(zone => zone.address === entry.zone.address)?.enemies ?? [];
        // 叫不出名字的敌种不写（不显示「待核对」之类的兜底字样）。
        const name = (id: number): PublicText[] => {
            const found = kinds.find(kind => kind.id === id)?.name;
            if (found) return [found];
            const type = groups.find(group => group.enemyIds.includes(id))?.types[0];
            if (!type) return [];
            const text = enemyName(type);
            return [{zh: text, en: text}];
        };
        const kind: TacticKind = entry.approach.length > 1 ? 'mixed' : entry.approach[0]!;
        result.set(entry.zone.address, {
            zone: entry.zone.address,
            kind,
            note: entry.note,
            conditional: entry.kills.some(kill => !!kill.condition),
            kills: entry.kills.map(kill => ({
                names: kill.enemyIds.flatMap(name),
                scope: kill.scope,
                required: kill.required,
                condition: kill.condition?.text ?? null
            })),
            spared: entry.spared.flatMap(name)
        });
    }
    return result;
}

/** 当前路线、当前步骤的布防位置。step 为 null 的布防属于整条路线（计划），只在没有选中步骤时显示，不贴到每一步上。
 *  stepNumber 是通关流程的步骤序号（从 1 起）；过法的阶段不是流程步骤，只显示计划范围的布防。 */
export function routeDefense(layout: PublicLevelLayout, route: string, stepNumber: number | null): DefenseView[] {
    return (layout.defenseMarkers ?? []).filter(marker => marker.route === route && marker.step === stepNumber);
}
/** 通关流程步骤 key（walk-<原始下标>）对应的流程序号；其他路线的阶段没有序号。 */
export function stepNumberOf(key: string | undefined): number | null {
    const match = /^walk-(\d+)$/.exec(key ?? '');
    return match ? Number(match[1]) + 1 : null;
}
/** 布防的一侧与距离：「ZONE 542 一侧 · 离门约 3 米」，没写的不补。 */
export function defensePlace(model: MapModel, marker: DefenseView): string {
    const side = marker.side ? model.byAddress.get(marker.side)?.zone : undefined;
    return [
        side ? t('levelGuide.defense.side', {zone: zoneTitle(side)}) : '',
        marker.distance !== null ? t('levelGuide.defense.distance', {distance: formatNumber(marker.distance)}) : ''
    ]
        .filter(Boolean)
        .join(' · ');
}
/** 布防说明：种类、在哪一侧、离门多远、攻略原文。地图悬停与 3D 共用。 */
export function defenseTitle(model: MapModel, marker: DefenseView): string {
    return [t('levelGuide.defense.' + marker.kind), defensePlace(model, marker), pick(marker.note)].filter(Boolean).join('\n');
}
/** 不是通关方法的过法（防守方案、可选目标）是建议，不是路线：挂到它的标注第一次落进的那一步（战术标注优先，其次路线终点），
 *  作为这一步的建议显示。挂不上任何一步时挂在最后一步。 */
export type StepAdvice = {id: string; kind: GuideStrategyKind; title: PublicText; steps: PublicText[]; risk: PublicText};
export function stepAdvice(guide: PublicLevelGuide | undefined, model: MapModel, steps: readonly Pick<MapStep, 'key' | 'zones'>[]): Map<string, StepAdvice[]> {
    const result = new Map<string, StepAdvice[]>();
    if (!steps.length || guide?.sections.strategies.status !== 'ready') return result;
    const plans = guide.sections.map.status === 'ready' ? guide.sections.map.plans : [];
    for (const option of guide.sections.strategies.options) {
        if (option.kind === 'completion-method') continue;
        const plan = plans.find(entry => entry.strategy === option.id);
        const anchors = [...(plan?.tactics.map(tactic => tactic.at) ?? []), ...(plan?.route.slice(-1).map(point => point.at) ?? [])]
            .map(object => objectZone(model, object))
            .filter((zone): zone is string => !!zone);
        const step = anchors.map(zone => steps.find(entry => entry.zones.includes(zone))).find(Boolean) ?? steps.at(-1)!;
        const list = result.get(step.key) ?? [];
        list.push({id: option.id, kind: option.kind, title: option.title, steps: option.steps, risk: option.risk});
        result.set(step.key, list);
    }
    return result;
}
/** 一扇门在所选路线上的全部布防（含各步骤与计划），详情里列出。 */
export function doorDefense(layout: PublicLevelLayout, route: string, door: string): DefenseView[] {
    return (layout.defenseMarkers ?? []).filter(marker => marker.route === route && marker.door === door);
}
