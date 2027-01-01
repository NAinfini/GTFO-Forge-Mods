/** 「触发」页（消耗品在左侧栏，装备在触发模式的检查器顶上）：这件装备原版基础流程的各段，按时间先后。每段前一把锁，表示游戏照常处理这一段；
 *  点一段打开挂在这一段上的那份行为（行为覆盖层），在原版那一步之后接自己的卡。挂了卡的段带计数。 */
import {Lock} from 'lucide-react';
import {equipmentFlowView} from '../../forge/equipment/equipment-authoring.ts';
import {nativeEquipmentFlowName} from '../../forge/equipment/native-equipment-flow.ts';
import type {EquipmentProject} from '../../forge/equipment/workshop-data.ts';
import {nodeCopy} from '../../forge/logic-node-copy.ts';
import {logicPrimitiveVersion} from '../../forge/logic-primitives.ts';
import type {EditorContext} from '../../shared/editor/definition.ts';
import {t, getLanguage} from '../../shared/i18n/i18n.ts';
import {cn} from '../../shared/lib/utils.ts';
import {PanelBody, PanelSection} from '../../shared/ui/panel-section.tsx';

/** 一段的名字：它的原版触发卡的名字，去掉括号里的补充说明。 */
export function stageName(trigger: string): string {
    const primitive = logicPrimitiveVersion(trigger);
    return primitive ? nodeCopy(primitive, getLanguage()).name.replace(/\s*[（(][^（()）]*[）)]$/, '') : trigger;
}

/** `className` 换外框留白：检查器自己有留白，放在检查器里时不再加一层。 */
export function FlowStages<D extends EquipmentProject>({context, className = 'p-3 pb-6'}: {context: EditorContext<D>; className?: string}) {
    const state = context.document,
        stages = equipmentFlowView(state);
    const referenceOf = (id: string) => state.behaviors?.references.find(row => row.behavior === id)?.id;
    return (
        <PanelBody className={className} data-flow-stages={state.nativeFlow.id}>
            <PanelSection title={nativeEquipmentFlowName(state.nativeFlow.id)} help={t('workshop.flow.help')}>
                <ol className="m-0 grid list-none gap-0.5 p-0">
                    {stages.map(stage => {
                        const document = stage.behaviors[0],
                            reference = document ? referenceOf(document.id) : undefined;
                        const added = stage.behaviors.reduce((sum, row) => sum + Math.max(0, row.graph.nodes.length - 1), 0);
                        const name = stageName(stage.trigger);
                        return (
                            <li key={stage.id}>
                                <button
                                    type="button"
                                    data-flow-stage={stage.id}
                                    disabled={!reference}
                                    onClick={() => {
                                        if (reference) context.openBehavior(reference);
                                    }}
                                    title={reference ? t('workshop.flow.open', {stage: name}) : t('workshop.flow.unavailable')}
                                    className={cn(
                                        'flex min-h-row w-full min-w-0 items-center gap-2 rounded-control px-2 py-1.5 text-left text-ui text-fg-1 outline-none hover:bg-hover',
                                        'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-solid focus-visible:outline-accent disabled:text-fg-4 disabled:hover:bg-transparent'
                                    )}
                                >
                                    <Lock aria-hidden className="size-3.5 shrink-0 text-fg-3" />
                                    <span className="min-w-0 flex-1 truncate">{name}</span>
                                    {added > 0 && (
                                        <span
                                            className="shrink-0 rounded-full bg-accent-soft px-1.5 text-ui-sm tabular-nums text-accent-soft-ink"
                                            aria-label={t('workshop.flow.added', {count: added})}
                                        >
                                            {added}
                                        </span>
                                    )}
                                </button>
                            </li>
                        );
                    })}
                </ol>
            </PanelSection>
        </PanelBody>
    );
}
