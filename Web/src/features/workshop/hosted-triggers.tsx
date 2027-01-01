import {t} from '../../shared/i18n/i18n.ts';
import type {EditorContext} from '../../shared/editor/definition.ts';
import type {EditorProblem} from '../../shared/editor/problems.tsx';
import type {BehaviorHost} from '../../shared/editor/behavior-overlay.tsx';
import {documentStoreSource, type EditorDocumentSource} from '../../shared/editor/document.ts';
import {documentKeyId, type DocumentStore} from '../../shared/storage/document-store.ts';
import {equipmentDomain} from '../../forge/equipment/equipment-authoring.ts';
import type {EquipmentProject} from '../../forge/equipment/workshop-data.ts';
import type {WeaponPropertyProfileProject} from '../../forge/weapon/weapon-property-profiles.ts';
import {
    behaviorDocument,
    inspectBehavior,
    replaceBehaviorDocument,
    type BehaviorInspection,
    type BehaviorLibrary,
    BehaviorDocumentReadError,
    behaviorDocumentReadFailureText
} from '../../forge/behavior-library.ts';
import {type EquipmentHostKind, type GraphDocument} from '../../forge/graph-document.ts';
import {behaviorDisplayName} from '../../forge/behavior-name.ts';
import {logicErrorMessage, logicErrorTarget, type LogicErrorTarget} from '../logic/logic-errors.ts';
import type {LogicHostRequest} from '../../forge/graph-host-lock.ts';
import {behaviorOverlayHost} from '../logic/behavior-overlay-host.tsx';
import type {BehaviorTarget} from '../logic/behavior-fit.ts';
import {hostRequest} from '../glance/hosted-behaviors.ts';

// 作品上的「触发」（武器、消耗品、敌人共用）：挂在这件作品上的行为。挂上、编辑、卸下都是宿主作品的一笔编辑，
// 走编辑器外壳的同一条撤销历史；编辑在共享的行为覆盖层里做（target 是挂载记录的 id）。

/** 能挂行为的作品：有名字，有自己的行为库。 */
export interface HostedWork {
    name: string;
    behaviors?: BehaviorLibrary;
}

/** 作品作为行为宿主：它是哪种宿主、锁在哪个宿主上。 */
export interface TriggerHost<D extends HostedWork> {
    domain: (document: D) => EquipmentHostKind | 'enemy';
    /** 行为锁定的宿主；作品现在还当不了宿主（例如块 id 不合格）时为 null。 */
    request: (document: D) => LogicHostRequest | null;
    /** 当不了宿主时的说明。 */
    missing: string;
}

function readProblemTarget(value: string, library?: BehaviorLibrary): {reference: string; target?: LogicErrorTarget} {
    if (library?.references.some(reference => reference.id === value) || !value.startsWith('cardcheck:')) return {reference: value};
    try {
        const located = JSON.parse(value.slice('cardcheck:'.length)) as {reference?: unknown; target?: LogicErrorTarget};
        if (typeof located.reference === 'string' && typeof located.target?.node === 'string') return {reference: located.reference, target: located.target};
    } catch {
        /* A saved reference is an opaque id, including ids that happen to start with this prefix. */
    }
    return {reference: value};
}

/** 行为覆盖层的宿主：target 是挂载记录的 id，读写的是那条记录指向的行为文档。改到一半照样写回，检查与导出拦它。
 *  `weapon` 给出宿主武器的属性档案（只有装备工坊传）：「武器属性档案」卡的选择器按它列出这把枪的档案。 */
export function hostedBehaviorOverlay<D extends HostedWork>(weapon?: (document: D) => WeaponPropertyProfileProject | null): BehaviorHost<D, EditorContext<D>> {
    const source = {
        ...(weapon ? {weapon: (document: D) => weapon(document)} : {}),
        hostName: (document: D) => document.name,
        read: (document: D, target: string) => behaviorDocument(document.behaviors, readProblemTarget(target, document.behaviors).reference),
        initialTarget: (target: string, document?: D) => {
            const located = readProblemTarget(target, document?.behaviors);
            if (located.target) return located.target;
            const behavior = behaviorDocument(document?.behaviors, located.reference);
            return behavior ? logicErrorTarget(inspectBehavior(behavior, behavior.graph.domain, {complete: true}).issues[0]?.issue, behavior) : undefined;
        },
        write: (document: D, target: string, behavior: GraphDocument): D => {
            const library = document.behaviors,
                current = behaviorDocument(library, readProblemTarget(target, library).reference);
            if (!library || current?.id !== behavior.id) return document;
            return {...document, behaviors: replaceBehaviorDocument(library, behavior)};
        }
    };
    return behaviorOverlayHost<D>(source);
}

/** 同一份行为（同一个对象）在同一个宿主域里只检查一次：检查面板每次改动都重算，行为没动就不再编译。 */
const inspections = new WeakMap<GraphDocument, Map<string, BehaviorInspection>>();
function inspected(document: GraphDocument, domain: EquipmentHostKind | 'enemy') {
    let byDomain = inspections.get(document);
    if (!byDomain) inspections.set(document, (byDomain = new Map()));
    let result = byDomain.get(domain);
    if (!result) byDomain.set(domain, (result = inspectBehavior(document, domain, {complete: true})));
    return result;
}

/** 导出时编不出来的行为：逐条保留卡片问题，定位到那一行问题，再从行为打开问题卡。行为名跟着作品现在的名字（`hostName`）。 */
export function unfinishedBehaviorProblems(
    library: BehaviorLibrary | undefined,
    domain: EquipmentHostKind | 'enemy',
    hostName: string,
    sources?: ReadonlyMap<string, GraphDocument>
): EditorProblem[] {
    if (!library) return [];
    return library.references.flatMap(reference => {
        // 导出前的检查传进来的是展开了模块的文档。
        const document = sources?.get(reference.id) ?? behaviorDocument(library, reference.id);
        if (!document) return [];
        const inspection = inspected(document, domain);
        if (inspection.compilable) return [];
        return inspection.issues.map((failure, index) => ({
            id: 'behavior:' + reference.id + ':' + index,
            severity: 'blocker' as const,
            message: t('workshop.triggers.unfinished', {
                name: behaviorDisplayName(document, undefined, hostName),
                detail: logicErrorMessage(failure.issue ?? Error(failure.detail), document)
            }),
            field: {object: null, page: 'triggers' as const, field: 'behavior:' + reference.id + ':' + index}
        }));
    });
}

/** 导出前按实际导出的使用表编译一遍武器的行为；返回展开模块后的文档，问题写在触发页。 */
export async function checkWeaponBehaviors(state: EquipmentProject): Promise<{sources: ReadonlyMap<string, GraphDocument>; problems: EditorProblem[]}> {
    const snapshot = structuredClone(state);
    try {
        const {collectBehaviorUsage, compileForgeBehaviorPlans, createBehaviorUsage, equipmentAttachments} = await import('../../forge/map/map-forge-plans.ts');
        const usage = await createBehaviorUsage(snapshot.behaviors);
        collectBehaviorUsage(usage, snapshot.behaviors, equipmentDomain(snapshot), equipmentAttachments(snapshot));
        await compileForgeBehaviorPlans(usage.values());
        const sources = new Map<string, GraphDocument>();
        for (const row of snapshot.behaviors?.references ?? []) {
            const document = behaviorDocument(snapshot.behaviors, row.id);
            if (document) sources.set(row.id, usage.document({document}));
        }
        return {sources, problems: []};
    } catch (error) {
        if (!(error instanceof BehaviorDocumentReadError)) console.error('Weapon behavior check failed:', error);
        return {
            sources: new Map(),
            problems: [
                {
                    id: 'weapon-behaviors',
                    severity: 'blocker',
                    message: error instanceof BehaviorDocumentReadError ? behaviorDocumentReadFailureText(error.context) : t('workshop.triggers.checkFailed'),
                    field: {object: null, page: 'triggers', field: 'behaviors'}
                }
            ]
        };
    }
}

// ---- 装备（武器与消耗品）----

/** 装备库里的一件作品接成编辑器的读写：只收 `accept` 认的那一种（武器或消耗品）。 */
export function equipmentDocumentSource<D extends EquipmentProject>(
    store: DocumentStore<EquipmentProject>,
    key: string,
    accept: (value: EquipmentProject) => value is D
): EditorDocumentSource<D> {
    const base = documentStoreSource(store, key);
    return {
        ...base,
        async load(signal: AbortSignal) {
            const value = await base.load(signal);
            if (!accept(value)) throw Error(t('documents.missing'));
            return value;
        }
    } as unknown as EditorDocumentSource<D>;
}

/** 这件装备作为挂载对象：模板与自己的行为按它判断能不能挂、锁到它身上。 */
export const equipmentBehaviorTarget = (state: EquipmentProject, documentKey: string): BehaviorTarget => ({
    host: {kind: equipmentDomain(state)},
    name: state.name,
    lock: equipmentTriggerHost(documentKey).request(state)
});
/** 装备作为行为宿主：宿主是这件装备的装备块 id，武器锁「伤害生效」，工具与消耗品锁「开始使用」。块 id 不合格时没有宿主。 */
export function equipmentTriggerHost<D extends EquipmentProject>(documentKey: string): TriggerHost<D> {
    return {
        domain: equipmentDomain,
        request: state =>
            hostRequest({
                kind: equipmentDomain(state),
                ref: String(state.blockId),
                back: '/workshop?project=' + encodeURIComponent(documentKeyId(documentKey))
            }),
        missing: t('workshop.validation.blockId')
    };
}
