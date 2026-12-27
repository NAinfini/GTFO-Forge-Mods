/** 地图对象上的行为（FORGE-FRAMEWORK §4.1 挂载）：行为就存在这一关的行为库里，在编辑器的行为覆盖层里改。
 *
 *  「这份行为挂在这一关的哪个对象上」只由地图工程的 `behaviors`（行为库）+ `mounts`（挂载表）说出。新建一份
 *  行为就是：造一份锁定到对象触发的文档，写进行为库、挂到对象上（一笔撤销），再在覆盖层里打开它接着改；覆盖层
 *  的每一笔改动经外壳写回同一份行为库（`behaviorOverlaySource`）。
 *
 *  作者放置对象的地址按当前区域顺序拼（与导出同一组 `nativeZoneCoordinates` 编号），导出时按挂载表重新解析。
 *  按游戏记录登记的箱柜、上行终端使用记录中的地址；改布局后需重新核对。箱柜编号在重新生成、读档、联机时的
 *  稳定性尚未验证，不能由网站保存或导出成功推断。 */
import {sha256Bytes} from '../../forge/lib/hash.ts';
import {deepCopyForgeJson} from '../../forge/json.ts';
import {
    addGraphNode,
    behaviorInputTargetValue,
    connectGraphNodes,
    graphDocumentRegistry,
    playerHostRef,
    readGraphDocument,
    setGraphNodeInput,
    writeBehaviorInputValue,
    type GraphDocument
} from '../../forge/graph-document.ts';
import {chooseAuthoringBinding, declaredReceiverKinds, usableBindings} from '../../forge/binding-selection.ts';
import {nodeCopy, nodePortLabel} from '../../forge/logic-node-copy.ts';
import {behaviorDocument, replaceBehaviorDocument} from '../../forge/behavior-library.ts';
import type {MapRundown} from '../../forge/map/map-document.ts';
import {bindBehaviorDeclaration} from '../../forge/map/map-variables.ts';
import {nativeObjects} from '../../forge/map/map-native-values.ts';
import {type NativeGameData} from '../../forge/map/map-native-types.ts';
import {hostRequest, objectAddress} from '../../forge/map/map-object-host.ts';
import {
    dropMountInputs,
    levelObjectMountHost,
    mapFeatureMountIds,
    mapHostLockable,
    mountDefinition,
    mountedDocument,
    mountHostName,
    mountsOf,
    type MapMount
} from '../../forge/map/map-mounts.ts';
import {levelObjectFor, type LevelObjectSpec} from '../../forge/map/map-level-objects.ts';
import type {MapProject} from '../../forge/map/map-types.ts';
import type {MapIssue} from '../../forge/map/map-issues.ts';
import type {ProblemField} from '../../shared/editor/problems.tsx';
import type {LogicErrorTarget} from '../logic/logic-errors.ts';
import {addMapObjectTarget, type MapObjectTargetRefusal} from '../logic/logic-map-target.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {behaviorDisplayName} from '../../forge/behavior-name.ts';
import type {BehaviorOverlaySource} from '../logic/behavior-overlay-editor.tsx';
import type {BehaviorTarget} from '../logic/behavior-fit.ts';

/** 这个类别能不能打开带宿主锁的行为编辑器：读唯一的宿主表 `mapBehaviorHosts`（forge/map/map-mounts.ts）。
 *  区域没有独立行为宿主；区域事件挂到整关，不把区域替换成入口门。整关的挂载目标是包里的关卡槽位，不是地图对象地址。
 *  定点发电机按其作者放置身份解析，不使用游戏序号或区域里的第一台。
 *  全体玩家（`player`）锁的是固定的宿主 ref `playerHostRef`（行为挂在哪一关由挂载表说出），锁的是「事件里哪名玩家是
 *  这份行为自己」——救起事件里被救的人与救人的人是两种行为。
 *  传送箱按它在所在区域里的序号编址（`shuttlebox/<维>/<层>/<区>/<序号>`），只听已登记的通用触发（投入物品）。 */
export const addressable = mapHostLockable;

/** 挂载弹窗与行为面板要的「这个对象」：判定用的宿主、名字，和能锁上去的宿主（整关与拼不出地址的对象没有锁）。 */
export function behaviorTarget(project: MapProject, spec: LevelObjectSpec): BehaviorTarget | null {
    if (spec.category === 'zone') return null;
    const host = levelObjectMountHost(spec.category);
    if (!host) return null;
    const located = addressable(spec.category) ? objectAddress(project, spec) : null;
    return {host, name: mountHostName(spec), lock: located && 'address' in located ? hostRequest(spec, located.address) : null};
}
/** 覆盖层里的一份行为：哪一关、行为库里的哪条引用。外壳的撤销历史记整份 Rundown，所以目标带着关卡 id。 */
export const behaviorOverlayTarget = (expeditionId: string, behaviorId: string, initialTarget?: LogicErrorTarget): string =>
    JSON.stringify(initialTarget ? [expeditionId, behaviorId, initialTarget] : [expeditionId, behaviorId]);
function readOverlayTarget(target: string): {expeditionId: string; behaviorId: string; initialTarget?: LogicErrorTarget} | null {
    try {
        const value: unknown = JSON.parse(target);
        return Array.isArray(value) && typeof value[0] === 'string' && typeof value[1] === 'string'
            ? {expeditionId: value[0], behaviorId: value[1], initialTarget: value[2]}
            : null;
    } catch {
        return null;
    }
}
const behaviorIssuePrefix = 'map-behavior:';
/** 问题列表仍使用自己的 field；地图页接到它后打开行为，卡片与端口的定位交给行为编辑器。 */
export const mapBehaviorIssueField = (behavior: NonNullable<MapIssue['behavior']>): ProblemField => ({
    object: null,
    page: 'settings',
    field: behaviorIssuePrefix + JSON.stringify(behavior)
});
export function readMapBehaviorIssueField(field: string): MapIssue['behavior'] {
    if (!field.startsWith(behaviorIssuePrefix)) return undefined;
    try {
        const value = JSON.parse(field.slice(behaviorIssuePrefix.length));
        return value && typeof value.id === 'string' ? value : undefined;
    } catch {
        return undefined;
    }
}
const behaviorLedgerPrefix = 'behavior-ledger:';
/** 「没挂上的行为」这类提示点开后落到「触发与变量」页的本关行为清单，并选中那一项。 */
export const mapBehaviorLedgerField = (behaviorId: string): ProblemField => ({object: null, page: 'settings', field: behaviorLedgerPrefix + behaviorId});
export const readMapBehaviorLedgerField = (field: string): string | null =>
    field.startsWith(behaviorLedgerPrefix) ? field.slice(behaviorLedgerPrefix.length) : null;
const overlayProject = (rundown: MapRundown, target: string) => {
    const parsed = readOverlayTarget(target),
        entry = parsed && rundown.expeditions.find(row => row.id === parsed.expeditionId);
    return parsed && entry ? {...parsed, project: entry.project} : null;
};
const shownCache = new WeakMap<GraphDocument, {key: string; shown: GraphDocument}>();
/** 地图的行为覆盖层（`behaviorOverlayHost`）：读、写的都是那一关行为库里的那一份，写是同步的不可变更新。 */
export const mapBehaviorOverlaySource: BehaviorOverlaySource<MapRundown> = {
    hostName: (rundown, target) => {
        const found = overlayProject(rundown, target);
        if (!found) return '';
        const {project, behaviorId} = found,
            mount = (project.mounts ?? []).find(row => row.behavior === behaviorId);
        const object = mount && (project.levelObjects ?? []).find(row => row.id === mount.host);
        const document = behaviorDocument(project.behaviors, behaviorId);
        return object ? mountHostName(object) : document ? behaviorDisplayName(document) : '';
    },
    read: (rundown, target) => {
        const found = overlayProject(rundown, target),
            document = found && behaviorDocument(found.project.behaviors, found.behaviorId);
        if (!found || !document) return null;
        // 挂载上作者填的值盖在行为自己的默认值上（导出时也是这样），画布上看到的要是作者填的值。
        const inputs = (found.project.mounts ?? []).find(row => row.behavior === found.behaviorId)?.inputs;
        if (!inputs || !Object.keys(inputs).length) return document;
        const key = JSON.stringify(inputs),
            cached = shownCache.get(document);
        if (cached?.key === key) return cached.shown;
        try {
            const shown = mountedDocument(document, {inputs});
            shownCache.set(document, {key, shown});
            return shown;
        } catch {
            return document;
        }
    },
    write: (rundown, target, behavior) => {
        const found = overlayProject(rundown, target);
        if (!found?.project.behaviors) return rundown;
        // 读出来的是盖上了挂载值的副本：画布上改的值记回挂载，行为库里的原文档保持行为自己的默认值，别处的挂载才不被污染。
        const original = behaviorDocument(found.project.behaviors, found.behaviorId),
            mount = (found.project.mounts ?? []).find(row => row.behavior === found.behaviorId);
        let saved = behavior,
            mounts = found.project.mounts;
        if (original && mount?.inputs && Object.keys(mount.inputs).length) {
            saved = readGraphDocument(deepCopyForgeJson(behavior));
            const inputs = {...mount.inputs};
            for (const id of Object.keys(inputs)) {
                const own = original.inputs?.find(row => row.id === id)?.targets[0],
                    shown = saved.inputs?.find(row => row.id === id)?.targets[0];
                if (!own || !shown) continue;
                const value = behaviorInputTargetValue(saved, shown);
                if (value !== undefined) inputs[id] = value;
                writeBehaviorInputValue(saved, shown, behaviorInputTargetValue(original, own));
            }
            mounts = mounts?.map(row => (row === mount ? {...row, inputs} : row));
        }
        const behaviors = replaceBehaviorDocument(found.project.behaviors, saved);
        // 行为去掉了一个空（例如去掉过期项），挂载在那个空上填的值就没有地方可写了，跟着去掉。
        const declared = new Set((behavior.inputs ?? []).map(row => row.id));
        const kept = mounts ? dropMountInputs({behaviors: found.project.behaviors, mounts}, behavior.id, id => !declared.has(id)) : undefined;
        const project = {...found.project, behaviors, ...(kept ? {mounts: kept} : {})};
        return {...rundown, expeditions: rundown.expeditions.map(row => (row.id === found.expeditionId ? {...row, project} : row))};
    },
    level: (rundown, target) => overlayProject(rundown, target)?.project ?? null,
    bindVariable: (rundown, target, node, choice) => {
        const found = overlayProject(rundown, target);
        if (!found) return rundown;
        const project = structuredClone(found.project),
            document = behaviorDocument(project.behaviors, found.behaviorId);
        if (!document) return rundown;
        bindBehaviorDeclaration(project, document.id, node, choice);
        return {...rundown, expeditions: rundown.expeditions.map(row => (row.id === found.expeditionId ? {...row, project} : row))};
    },
    initialTarget: target => readOverlayTarget(target)?.initialTarget
};

const selectorCapability = 'forge.selector.target.map_object';
/** 拉到门上缺省接的效果。 */
export const doorOpenCapability = 'forge.action.map.door_open';
const authoringBinding = (document: GraphDocument, capabilityId: string): string => {
    const registry = graphDocumentRegistry(document),
        capability = registry.getCapability(capabilityId);
    if (!capability?.graph) throw Error(t('authoringMessages.englisherrors.behaviorCardMissing'));
    return chooseAuthoringBinding(registry, capability, usableBindings(registry, capability), declaredReceiverKinds(capability.graph)).bindingId;
};
/** The original R7B3 HSU objective's EventsOnGotoWin[1] uses this finite Striker pair.
 * Verify the event and both source blocks before offering it; a changed game-data set must not
 * turn the shortcut into a plausible-looking wave that cannot run. */
export async function vanillaTriggerWave(data: NativeGameData): Promise<{id: string; revision: string}> {
    const objective = data.WardenObjective?.Blocks.find(row => row.persistentID === 131);
    const event = nativeObjects(objective?.EventsOnGotoWin)[1];
    const pair = event?.EnemyWaveData;
    const settings = data.SurvivalWaveSettings?.Blocks.find(row => row.persistentID === 53);
    const population = data.SurvivalWavePopulation?.Blocks.find(row => row.persistentID === 18);
    if (
        objective?.name !== 'HSU_DNA_R7B3' ||
        event?.Type !== 9 ||
        !pair ||
        typeof pair !== 'object' ||
        Array.isArray(pair) ||
        pair.WaveSettings !== 53 ||
        pair.WavePopulation !== 18 ||
        !settings ||
        !population ||
        !(typeof settings.m_populationPointsTotal === 'number' && settings.m_populationPointsTotal > 0) ||
        settings.m_overrideWaveSpawnType !== false ||
        population.WaveRoleStandard !== 13
    )
        throw Error(t('mapInspector.quickTriggerWaveMissing'));
    const bytes = new TextEncoder().encode(JSON.stringify([settings, population]));
    return {id: '53:18', revision: 'sha256:' + (await sha256Bytes(bytes))};
}
/** The shortcut writes the same trigger, action and resource literal as the behaviour canvas. The trigger
 *  carries the card's own "only the first time" option, so a second player walking in does not start a
 *  second wave. */
export function withTriggerWave(document: GraphDocument, wave: {id: string; revision: string}): GraphDocument {
    const trigger = document.layout.host?.trigger;
    if (!trigger) throw Error(t('authoringMessages.englisherrors.behaviorTriggerMissing'));
    let next = readGraphDocument(structuredClone(document));
    next.graph.nodes.find(node => node.id === trigger)!.gate = {once: true};
    next = addGraphNode(next, 'forge.action.map.wave_start', authoringBinding(next, 'forge.action.map.wave_start'), 'Wave', {x: 460, y: 80});
    next = setGraphNodeInput(next, 'Wave', 'wave', wave);
    return connectGraphNodes(next, {from: {node: trigger, port: 'next'}, to: {node: 'Wave', port: 'in'}});
}
/** 行为编辑器拒绝放这张选目标卡时给作者看的话：每一种拒绝都有一句，拒绝种类变了这里编译不过。 */
const targetRefusalKey: Record<MapObjectTargetRefusal, string> = {
    unavailable: 'unavailable',
    input: 'input',
    type: 'mismatch',
    typeFirst: 'mismatch',
    kind: 'mismatch',
    missing: 'mismatch',
    trigger: 'mismatch',
    address: 'address',
    cancelled: 'cancelled',
    stale: 'stale'
};
const placedTarget = (result: ReturnType<typeof addMapObjectTarget>) => {
    if ('refusal' in result) throw Error(t('mapInspector.behaviorTargetRefused.' + targetRefusalKey[result.refusal]));
    return result;
};
/** 给行为加一张指向地图对象的选目标卡（和作者在行为编辑器里自己放的同一张），有 `action` 时先放那张动作卡，
 *  选目标卡接进它收效果对象的输入，动作挂在宿主触发后面。 */
export function withEffectTarget(document: GraphDocument, target: {address: string; action?: string}): GraphDocument {
    if (!target.action) return placedTarget(addMapObjectTarget(document, target.address)).document;
    const unique = (base: string) => {
        let id = base,
            index = 2;
        while (document.graph.nodes.some(node => node.id === id)) id = base + index++;
        return id;
    };
    const effectId = unique('Effect');
    const y = 380 + document.graph.nodes.filter(node => node.capabilityId === selectorCapability).length * 180;
    const recipient = graphDocumentRegistry(document).getCapability(target.action)?.graph?.recipients?.input;
    if (!recipient) throw Error(t('authoringMessages.englisherrors.behaviorRecipient'));
    let next = addGraphNode(document, target.action, authoringBinding(document, target.action), effectId, {x: 1060, y: y - 120});
    next = placedTarget(addMapObjectTarget(next, target.address, {node: effectId, port: recipient})).document;
    const branch = ['OnCommand', 'OnPickup', 'OnOpen'].find(id => next.graph.nodes.some(node => node.id === id));
    const trigger = next.layout.host?.trigger ?? next.graph.entrypoints[0];
    if (!branch && !trigger) return next;
    return connectGraphNodes(next, {from: branch ? {node: branch, port: 'then'} : {node: trigger, port: 'next'}, to: {node: effectId, port: 'in'}});
}
/** 全体玩家上的一份行为从哪个事件开始、以事件里的哪名玩家运行，例如「玩家被救起 · 救人的人」。两边都读卡片与
 *  端口自己的话术（`nodeCopy`、`nodePortLabel`），所以和行为编辑器里「换事件」列出的是同一句。别的宿主是 null。 */
export function playerHostEventLabel(document: GraphDocument): string | null {
    const host = document.layout.host;
    if (host?.kind !== 'player' || !host.port) return null;
    const node = document.graph.nodes.find(row => row.id === host.trigger),
        capability = node && graphDocumentRegistry(document).getCapability(node.capabilityId);
    const port = capability?.graph?.outputs.find(row => row.id === host.port);
    return capability && port ? nodeCopy(capability).name + ' · ' + nodePortLabel(port, capability.id) : null;
}

/** 对象身上挂的全部行为。机关持有的挂载（`feature`）同样列出，这里不能单独卸下：改格子或拆开。
 *  `event` 只在全体玩家上有：同一个宿主上的几份行为靠它分出各自以谁的身份运行。 */
export interface MountedBehavior {
    mount: MapMount;
    name: string;
    document: GraphDocument | null;
    command: string | null;
    event: string | null;
    feature: boolean;
}
export function mountedBehaviors(project: MapProject, spec: Pick<LevelObjectSpec, 'category' | 'target'>): MountedBehavior[] {
    const object = levelObjectFor(project, spec.category, spec.target);
    if (!object) return [];
    const featureOwned = mapFeatureMountIds(project);
    return mountsOf(project, object.id).map(mount => {
        const document = mountDefinition(project, mount.behavior)?.document ?? null;
        return {
            mount,
            name: document ? behaviorDisplayName(document) : mount.behavior,
            document,
            command: document?.layout.host?.command ?? null,
            event: document ? playerHostEventLabel(document) : null,
            feature: featureOwned.has(mount.id)
        };
    });
}
/** 画布与列表上的角标：这个对象挂了几份行为。 */
export const mountedBehaviorCount = (project: MapProject, category: LevelObjectSpec['category'], target: string): number => {
    const object = levelObjectFor(project, category, target);
    return object ? mountsOf(project, object.id).length : 0;
};
