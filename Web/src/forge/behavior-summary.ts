import {behaviorDisplayName} from './behavior-name.ts';
/**
 * 一份行为的一句大白话：「什么时候 → 做什么」（行为面板的行、挂载弹窗的行）。
 *
 * 只读行为文档自己的图：节点的能力 id 在这份文档锁定的注册表里查种类与名字（`graphDocumentRegistry`、
 * `nodeCopy`，和行为编辑器画卡片用的是同一份），发生时（trigger / event）拼成「什么时候」，
 * 让它做（action）拼成「做什么」，判断（condition）只数个数。这里不猜行为效果：图里没有的就不写。
 */
import {graphDocumentRegistry, type GraphDocument} from './graph-document.ts';
import {nodeCopy} from './logic-node-copy.ts';
import {t} from '../shared/i18n/i18n.ts';
import {errorMessage} from './json.ts';

interface BehaviorChip {
    /** 行为文档 id。 */
    id: string;
    name: string;
    triggers: string[];
    actions: string[];
    conditions: number;
    /** 图读不出来时的原因；此时 triggers / actions 为空。 */
    error?: string;
}

const triggerKinds = new Set(['trigger', 'event']);

function unique(values: string[]) {
    return [...new Set(values)];
}

/** 一份行为文档的「什么时候 / 做什么 / 几个判断」。 */
function summarizeBehaviorDocument(document: GraphDocument): Omit<BehaviorChip, 'id'> {
    let registry;
    try {
        registry = graphDocumentRegistry(document);
    } catch (error) {
        return {name: behaviorDisplayName(document), triggers: [], actions: [], conditions: 0, error: errorMessage(error)};
    }
    const triggers: string[] = [],
        actions: string[] = [];
    let conditions = 0;
    for (const node of document.graph.nodes) {
        const capability = registry.getCapability(node.capabilityId);
        if (!capability) continue;
        if (triggerKinds.has(capability.kind)) triggers.push(nodeCopy(capability).name);
        else if (capability.kind === 'action') actions.push(nodeCopy(capability).name);
        else if (capability.kind === 'condition') conditions++;
    }
    return {name: behaviorDisplayName(document), triggers: unique(triggers), actions: unique(actions), conditions};
}

/** 一份行为里的「什么时候」：发生时卡的名字，图读不出来时为空。 */
export function documentTriggerNames(document: GraphDocument): string[] {
    return summarizeBehaviorDocument(document).triggers;
}

/** 一份行为文档自己的一句话（行为面板的行、挂载弹窗的行）。 */
export function documentSentence(document: GraphDocument): string {
    const summary = summarizeBehaviorDocument(document);
    if (document.nativeHook && !summary.error && !summary.actions.length) return summary.triggers.join(t('glance.listSeparator')) + t('glance.nativeHandled');
    return behaviorSentence({id: document.id, ...summary});
}

/** 芯片的一句话：「造成伤害时 → 治疗（带 1 个判断）」。没有发生时卡的图不会运行，照实说。 */
function behaviorSentence(chip: BehaviorChip): string {
    if (chip.error) return t('glance.behavior.unreadable', {reason: chip.error});
    if (!chip.triggers.length) return t('glance.behavior.noTrigger');
    const separator = t('glance.listSeparator');
    const when = chip.triggers.join(separator),
        then = chip.actions.length ? chip.actions.join(separator) : t('glance.behavior.noAction');
    const sentence = t('glance.behavior.sentence', {when, then});
    return chip.conditions ? sentence + t('glance.behavior.withConditions', {count: chip.conditions}) : sentence;
}
