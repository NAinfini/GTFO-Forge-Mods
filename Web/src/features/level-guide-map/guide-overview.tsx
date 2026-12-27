import {ArrowRight, Flag, KeyRound, Route, LogOut} from 'lucide-react';
import {mapObjectIcons} from './guide-icons.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {pick} from '../../shared/level-guide/guide-data.ts';
import {zoneTitle} from './map-model.ts';
import {guideEndingZone, guideObjectiveCompletionZone, type MapStep} from './map-steps.ts';
import {pairId} from './map-pairs.ts';
import {guideRounds} from './guide-rounds.tsx';
import type {MapModel} from './map-types.ts';

const tr = (key: string, values?: Record<string, string | number>) => t('levelGuide.guidePage.' + key, values);
// 只有这三类任务的目标就是物品本身；其余类型（含带运送物的反应堆、限时序列）按任务类型命名。
const itemGoals: Record<string, string> = {GatherSmallItems: 'collectGoal', RetrieveBigItems: 'retrieveGoal', ActivateSmallHSU: 'processGoal'};

/** 完成需求只取原生目标计数；投放与候选设备数不能代替需求，轮数只取原生轮次。 */
function guideOverview(model: MapModel, steps: readonly MapStep[], objectiveTargets?: ReadonlySet<string>) {
    const layerTyped = new Set((model.layout.objectiveNeeds ?? []).filter(need => need.type !== 'Empty').map(need => need.target));
    const roundCounts = new Map<string, number>();
    for (const row of guideRounds(model, steps)) roundCounts.set(row.source, Math.max(roundCounts.get(row.source) ?? 0, row.round));
    const scopes = new Set<string>(steps.map(step => step.scope).filter(scope => scope !== 'shared'));
    const needs = (model.layout.objectiveNeeds ?? []).filter(
        need =>
            (need.type !== 'Empty' || (need.title && !layerTyped.has(need.target))) &&
            (objectiveTargets ? objectiveTargets.has(need.target) : scopes.has(need.target.split('/')[1]!))
    );
    const goals = needs.map(need => {
        const items = model.layout.items.filter(item => item.target === need.target && item.kind === 'objective-item');
        const names = [...new Set(items.flatMap(item => (item.item ? [item.item.name] : [])))];
        const noun = names.join(' / '),
            itemGoal = itemGoals[need.type];
        const action = need.type === 'Empty' ? pick(need.title!) : tr('goal.' + need.type);
        const count = need.requiredCount;
        const rounds = need.type === 'Survival' ? undefined : roundCounts.get(need.target);
        return {
            layer: need.target.split('/')[1]!,
            text:
                (noun && itemGoal ? tr(itemGoal, {item: noun}) : action) +
                (count !== null ? ' ×' + count : '') +
                (rounds ? tr('roundCount', {count: rounds}) : '')
        };
    });
    // 一关有多个任务层时，每个目标标明属于哪一层，主要与次要目标不混写。
    const layered = new Set(goals.map(goal => goal.layer)).size > 1;
    const goalTexts = [...new Set(goals.map(goal => (layered ? t('levelGuide.levelGuideMap.layer.' + goal.layer) + '：' + goal.text : goal.text)))];
    const pairKinds = [...new Set(steps.flatMap(step => step.pairs.map(entry => entry.pair.kind)))];
    const pairs = new Map(steps.flatMap(step => step.pairs.map(entry => [pairId(entry.pair), entry.pair] as const)));
    const keys = pairKinds.map(kind => t('levelGuide.item.kind.' + kind) + ' ×' + [...pairs.values()].filter(pair => pair.kind === kind).length);
    const kinds = new Set(steps.flatMap(step => step.motion.acts.map(act => act.kind)));
    const stages = ['search', 'scan', 'terminal', 'objective'].filter(kind => kinds.has(kind as never)).map(kind => tr('overviewStage.' + kind));
    const goal = guideObjectiveCompletionZone(model.layout, steps.at(-1)?.targets ?? []),
        ending = goal ? null : guideEndingZone(model.layout),
        zone = ending ? model.byAddress.get(ending)?.zone : undefined;
    return {goals: goalTexts, keys, stages, ending: zone ? zoneTitle(zone) : ''};
}

export function GuideOverview({
    model,
    steps,
    objectiveTargets,
    fog = ''
}: {
    model: MapModel;
    steps: MapStep[];
    objectiveTargets?: ReadonlySet<string>;
    fog?: string;
}) {
    const line = guideOverview(model, steps, objectiveTargets),
        segments = [
            {icon: Flag, tone: 'goal', text: line.goals.join(' + ')},
            ...(line.keys.length ? [{icon: KeyRound, tone: 'item', text: line.keys.join(' / ')}] : []),
            ...(line.stages.length ? [{icon: Route, tone: 'stage', text: line.stages.join(' · ')}] : []),
            ...(fog ? [{icon: mapObjectIcons.fogFull, tone: 'fog', text: fog}] : []),
            ...(line.ending ? [{icon: LogOut, tone: 'exit', text: tr('extractAt', {zone: line.ending})}] : [])
        ].filter(segment => segment.text);
    return (
        <div className="gm-overview" tabIndex={0} aria-label={tr('overview')} data-guide-overview="">
            <ol>
                {segments.map(({icon: Glyph, tone, text}, index) => (
                    <li key={tone} data-overview-tone={tone}>
                        {index > 0 && <ArrowRight className="gm-overview-arrow" aria-hidden="true" />}
                        <Glyph aria-hidden="true" />
                        <span>{text}</span>
                    </li>
                ))}
            </ol>
        </div>
    );
}
