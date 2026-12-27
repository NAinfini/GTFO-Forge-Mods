import {z} from 'zod';
import {isWorkContentIds, type WorkContentIds} from '../content-ids.ts';
import {attachBehavior, emptyBehaviorLibrary, readBehaviorLibrary, replaceBehaviorDocument, type BehaviorLibrary} from '../behavior-library.ts';
import {
    addGraphNode,
    createGraphDocument,
    graphDocumentRegistry,
    readGraphDocument,
    behaviorHostMisfit,
    behaviorHostMisfitParams,
    behaviorHostMisfitText,
    type EquipmentHostKind
} from '../graph-document.ts';
import {logicPrimitiveSeed} from '../logic-primitives.ts';
import {nativeEquipmentFlows, nativeEquipmentFlowProblem, type NativeEquipmentFlowReference, type NativeEquipmentStage} from './native-equipment-flow.ts';
import {errorMessage, jsonEqual} from '../json.ts';
import {readModelAttachments} from '../model-assembly.ts';

/** 装备工程（武器与消耗品）共用的名字：玩家看得见的名字，非空、不带控制字符。 */
export const equipmentNameSchema = z
    .string()
    .min(1)
    .refine(value => !!value.trim() && !/[\u0000-\u001f\u007f]/.test(value));
/** 装备工程在选装备界面上的说明：作者写的一段文字，原样写进游戏（不随玩家的游戏语言切换），非空；游戏文本没有长度上限。 */
export const equipmentDescriptionSchema = z.string().refine(value => !!value.trim());
/** 编辑中的说明收成可保存的样子：去掉首尾空白；空了就是「用原版说明」。 */
export function cleanEquipmentDescription(value: string): string | undefined {
    return value.trim() || undefined;
}
/** 装备工程挂的行为库：形状由行为库自己判定。 */
export const equipmentBehaviorsSchema = z.custom<BehaviorLibrary>(value => {
    try {
        readBehaviorLibrary(value);
        return true;
    } catch {
        return false;
    }
});
/** 装备在游戏里的块编号：导出的原生块用它作 persistentID，也是行为挂载的装备块地址。 */
export const equipmentBlockIdSchema = z.number().int().min(1).max(4294967295);
/** 单件导出时作品自己记下的号表（稳定内容 ID → 号），发号时作为 known 传入。 */
export const workContentIdsSchema = z.custom<WorkContentIds>(isWorkContentIds);

const nativeViews = new WeakMap<object, Map<string, BehaviorLibrary>>();
/** Every preset and player work starts with the same editable views of the resident native flow.
 * No native Fire, ammo deduction, hit or damage action is synthesized here. */
export function createEquipmentBehaviors(reference: NativeEquipmentFlowReference): BehaviorLibrary {
    const seed = logicPrimitiveSeed();
    let views = nativeViews.get(seed);
    if (!views) {
        views = new Map();
        nativeViews.set(seed, views);
    }
    let library = views.get(reference.id);
    if (!library) {
        library = emptyBehaviorLibrary();
        const flow = nativeEquipmentFlows[reference.id];
        for (const stage of flow.stages as readonly NativeEquipmentStage[]) {
            const id = 'forge.equipment.flow.' + reference.id + '.' + stage.id,
                node = 'when';
            let document = createGraphDocument(id, flow.domain);
            const binding = graphDocumentRegistry(document)
                .listBindings(stage.trigger)
                .find(row => row.status === 'implemented' && row.role === 'observe');
            if (!binding) throw Error(nativeEquipmentFlowProblem());
            document = addGraphNode(document, stage.trigger, binding.id, node, {x: 0, y: 0});
            // The shared host rule reads canonical ports. A missing equipment source is explicit in the
            // timeline; it must never be replaced by the actor, and no second capability table is kept.
            const misfit = behaviorHostMisfit(document, {kind: flow.domain});
            if (misfit?.code === 'trigger') continue;
            if (misfit) throw Error(nativeEquipmentFlowProblem());
            document = readGraphDocument({...document, nameSource: {kind: 'card', id: stage.trigger}, nativeHook: {...reference, stage: stage.id, node}});
            library = attachBehavior(library, document, flow.domain, id);
        }
        views.set(reference.id, library);
    }
    return structuredClone(library);
}
/** The native timeline and the additions are two views of the same equipment work. Unsupported
 * equipment attribution remains explicit, rather than attaching an unrelated actor's event. */
export function equipmentFlowView(state: {nativeFlow: NativeEquipmentFlowReference; behaviors?: BehaviorLibrary}) {
    const flow = nativeEquipmentFlows[state.nativeFlow.id];
    const supported = new Set(createEquipmentBehaviors(state.nativeFlow).definitions.map(row => row.document.nativeHook!.stage));
    return (flow.stages as readonly NativeEquipmentStage[]).map(stage => ({
        ...stage,
        ...(!supported.has(stage.id) ? {unavailable: 'equipment-source' as const} : {}),
        behaviors:
            state.behaviors?.definitions
                .filter(row => row.document.nativeHook?.id === state.nativeFlow.id && row.document.nativeHook.stage === stage.id)
                .map(row => row.document) ?? []
    }));
}

/** 装备的资源域，也是它挂行为时的宿主种类。 */
export function equipmentDomain(state: {equipmentType: string}): EquipmentHostKind {
    return state.equipmentType === 'consumable' ? 'consumable' : state.equipmentType === 'tool' ? 'tool' : 'weapon';
}
/**
 * 挂的行为必须能挂在这件装备上（宿主种类由装备类型决定）：挂错宿主的存不进来。行为还没做完（触发后面没接动作、
 * 必填的输入没填）照样能存，作者在行为覆盖层里一步步接；检查与导出拦它。schema 的 superRefine 与改分类共用这一条。
 */
export function equipmentBehaviorIssue(state: {
    equipmentType: string;
    name?: string;
    nativeFlow?: NativeEquipmentFlowReference;
    behaviors?: BehaviorLibrary;
}): string | null {
    if (state.nativeFlow && nativeEquipmentFlows[state.nativeFlow.id].domain !== equipmentDomain(state)) return nativeEquipmentFlowProblem();
    if (!state.behaviors) return null;
    try {
        const library = readBehaviorLibrary(state.behaviors),
            host = {kind: equipmentDomain(state)};
        for (const {document} of library.definitions) {
            if (document.nativeHook && state.nativeFlow && document.nativeHook.id !== state.nativeFlow.id) return nativeEquipmentFlowProblem();
            const misfit = behaviorHostMisfit(document, host);
            if (misfit && misfit.code !== 'no-action') return behaviorHostMisfitText(behaviorHostMisfitParams(misfit, document, state.name ?? ''));
        }
        return null;
    } catch (error) {
        return errorMessage(error);
    }
}
/** 武器与消耗品两个 schema 的 superRefine 共用：行为宿主与模型挂件两项检查。 */
export function refineEquipment(value: Parameters<typeof equipmentBehaviorIssue>[0] & {modelAttachments?: unknown}, context: z.RefinementCtx): void {
    const issue = equipmentBehaviorIssue(value);
    if (issue) context.addIssue({code: 'custom', path: ['behaviors'], message: issue});
    if (value.modelAttachments !== undefined)
        try {
            readModelAttachments(value.modelAttachments, 'weapon');
        } catch (error) {
            context.addIssue({code: 'custom', path: ['modelAttachments'], message: errorMessage(error)});
        }
}
/** 武器之间改分类（主武器 / 副武器 / 工具 / 近战）是一次明确的编辑，撤销历史保留原分类。消耗品是另一种工程，不经这里。 */
export function changeEquipmentType<T extends {equipmentType: string; nativeFlow?: NativeEquipmentFlowReference; behaviors?: BehaviorLibrary}>(
    state: T,
    type: T['equipmentType']
): T {
    if (!['main', 'special', 'melee', 'tool'].includes(type)) throw Error('Unknown equipment type');
    const next = {...structuredClone(state), equipmentType: type};
    // An explicit template replacement changes untouched timeline views with the native definition.
    // Edited behaviors or publication evidence are never discarded to make an incompatible switch fit.
    if (next.nativeFlow && next.behaviors) {
        const stale = next.behaviors.definitions.filter(row => row.document.nativeHook && row.document.nativeHook.id !== next.nativeFlow!.id);
        const ids = new Set<string>(),
            flow = nativeEquipmentFlows[next.nativeFlow.id];
        for (const {document} of stale) {
            const original = createEquipmentBehaviors(document.nativeHook!),
                definition = original.definitions.find(row => row.document.id === document.id);
            const references = (library: BehaviorLibrary) => library.references.filter(ref => ref.behavior === document.id);
            if (definition && jsonEqual(document, definition.document) && jsonEqual(references(next.behaviors), references(original))) {
                ids.add(document.id);
                continue;
            }
            // An edited common stage (for example damage on a melee weapon and a firearm) keeps its graph,
            // layout and reference ids. Only the native delegation changes; the ordinary edit drops an obsolete publication lock.
            const stage = flow.stages.find(stage => stage.id === document.nativeHook!.stage),
                anchor = document.graph.nodes.find(row => row.id === document.nativeHook!.node);
            if (stage?.trigger === anchor?.capabilityId && document.graph.domain === flow.domain)
                next.behaviors = replaceBehaviorDocument(
                    next.behaviors,
                    readGraphDocument({...document, nativeHook: {...document.nativeHook!, ...next.nativeFlow}})
                );
        }
        if (ids.size) {
            const present = new Set(
                next.behaviors.definitions
                    .filter(row => !ids.has(row.document.id) && row.document.nativeHook?.id === next.nativeFlow!.id)
                    .map(row => row.document.nativeHook!.stage)
            );
            const fresh = createEquipmentBehaviors(next.nativeFlow);
            const additions = fresh.definitions.filter(row => !present.has(row.document.nativeHook!.stage)),
                addedIds = new Set(additions.map(row => row.document.id));
            next.behaviors = readBehaviorLibrary({
                ...next.behaviors,
                definitions: [...next.behaviors.definitions.filter(row => !ids.has(row.document.id)), ...additions],
                references: [
                    ...next.behaviors.references.filter(row => !row.behavior || !ids.has(row.behavior)),
                    ...fresh.references.filter(row => row.behavior && addedIds.has(row.behavior))
                ]
            });
        }
    }
    const issue = equipmentBehaviorIssue(next);
    if (issue) throw Error(issue);
    return next;
}
