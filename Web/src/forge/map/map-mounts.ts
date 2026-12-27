import {t, t as englishErrorText} from '../../shared/i18n/i18n.ts';
import type {MapProject} from './map-types.ts';
import {type LevelObjectSpec, type MapLevelObject, type MapLevelObjectCategory} from './map-level-objects.ts';
import {parseTerminalObjectTarget} from './map-level-objects.ts';
import {removeBehavior, type BehaviorDefinition} from '../behavior-library.ts';
import {
    behaviorHostMisfit,
    behaviorHostMisfitParams,
    behaviorHostMisfitText,
    behaviorInputTargetValue,
    graphDocumentRegistry,
    readGraphDocument,
    writeBehaviorInputValue,
    type BehaviorHostMisfit,
    type BehaviorInputDefinition,
    type BehaviorMountHost,
    type GraphDocument
} from '../graph-document.ts';
import type {JsonValue} from '../contracts.ts';
import {deepCopyForgeJson, jsonEqual} from '../json.ts';
import {mapObjectCategories, type MapObjectCategory} from '../map-object-address.ts';
import {bulkheadDoorZone} from './map-zone-tree.ts';
import {interiorDoorDefinitions} from './map-interior-doors.ts';
import {authoredWeakDoorRoom} from './map-weak-door.ts';
import {mapEnemyRules, mapItemRules} from './map-spawn-rules.ts';

// 对象挂载层（计划 §3.3「挂载」）：`project.behaviors` 只是行为库，存定义；「哪份行为跑在哪个对象上」
// 只由 `project.mounts` 说出。一条挂载 = 库里的一个引用 id + 一个具名对象 id，关卡本身就是 `level`
// 这个具名对象。同一份行为挂在多个宿主上就是多条挂载，导出时同值的挂载合并成一份计划、多个 attachments。
// 行为声明的「要填的空」（`document.inputs`）每条挂载各填各的：导出时把这条挂载的值写进那几张卡的字段，
// 执行计划格式不变；填了不同值的挂载各编出一份计划。
// 机关放下时同样写成挂载，机关实例（`project.features`）记住哪几条属于哪个部件。

export interface MapMount {
    id: string;
    /** `project.behaviors.references[].id`。 */
    behavior: string;
    /** `project.levelObjects[].id`。 */
    host: string;
    /** 这处挂载给行为「要填的空」填的值，键是 `document.inputs[].id`；没写的空沿用行为里的值。 */
    inputs?: Record<string, JsonValue>;
}
/** 这处挂载上一个空此刻的值：挂载自己填了就是它，否则是行为里那几张卡的当前值。 */
export function mountInputValue(document: GraphDocument, mount: Pick<MapMount, 'inputs'>, input: BehaviorInputDefinition): JsonValue | undefined {
    return mount.inputs && Object.hasOwn(mount.inputs, input.id) ? mount.inputs[input.id] : behaviorInputTargetValue(document, input.targets[0]);
}
/** 挂着这份行为（文档 id）的挂载去掉 `drop` 选中的那几个空的值：行为不再有那个空，或那个空改由别处给值。一个值都不剩的挂载不再带 `inputs`。 */
export function dropMountInputs(project: Pick<MapProject, 'behaviors' | 'mounts'>, documentId: string, drop: (input: string) => boolean): MapMount[] {
    const references = new Set((project.behaviors?.references ?? []).filter(row => row.behavior === documentId).map(row => row.id)),
        mounts = project.mounts ?? [];
    const touched = (mount: MapMount) => references.has(mount.behavior) && !!mount.inputs && Object.keys(mount.inputs).some(drop);
    // Nothing to drop keeps the same table, so an edit that leaves the mounts alone does not look like a mount change.
    if (!mounts.some(touched)) return mounts;
    return mounts.map(mount => {
        if (!touched(mount)) return mount;
        const kept = Object.fromEntries(Object.entries(mount.inputs!).filter(([id]) => !drop(id)));
        const {inputs: _old, ...rest} = mount;
        return Object.keys(kept).length ? {...rest, inputs: kept} : rest;
    });
}
/** 这处挂载实际运行的行为：把挂载填的值写进每个空连着的全部卡字段。没填值就是原文档；填了行为里没有的空
 *  直接点名拒绝，不静默丢掉。 */
export function mountedDocument(document: GraphDocument, mount: Pick<MapMount, 'inputs'>): GraphDocument {
    // 命令里的文档和挂载是草稿代理：先抄成普通 JSON，读文档时才能复制。
    const entries = Object.entries(deepCopyForgeJson(mount.inputs ?? {}));
    if (!entries.length) return document;
    const next = readGraphDocument(deepCopyForgeJson(document));
    for (const [id, value] of entries) {
        const input = next.inputs?.find(row => row.id === id);
        if (!input) throw Error(englishErrorText('authoringMessages.englisherrors.mountObjectMissing'));
        writeBehaviorInputValue(next, input.targets[0], value);
    }
    return readGraphDocument(next);
}
/** 行为宿主表：「哪些具名对象能挂行为」只有这一张（工程校验、导出、检查器的触发页、画布菜单都读它）。
 *  键是能挂行为的类别：导出期能解析出运行侧挂载目标（`map-behaviors.ts` 的 `namedObjectMounts`），波次没有运行侧挂载地址，不在表里。
 *  `lock`：作者能不能从这个对象直接打开锁定到它的行为编辑器——全体玩家锁 `playerHostRef`，其余按对象地址锁定事件对象；
 *  整关的挂载目标是包里的关卡槽位，区域挂在它的入口门上，反应堆的行为在别处挂，这几类没有对象锁。定点敌人按作者地址锁定：
 *  ForgeMap 只认生成时登记的那一只（世界纪元与生命一致），死亡或被替换后不改指别的敌人。 */
export const mapBehaviorHosts = {
    level: {lock: false},
    player: {lock: true},
    door: {lock: true},
    terminal: {lock: true},
    generator: {lock: true},
    enemy: {lock: true},
    trigger_zone: {lock: true},
    interaction_point: {lock: true},
    model: {lock: true},
    zone: {lock: false},
    item: {lock: true},
    shuttlebox: {lock: true},
    sentry: {lock: true},
    reactor: {lock: false},
    uplink: {lock: true},
    'item-rule': {lock: true},
    'enemy-rule': {lock: true},
    'model-rule': {lock: true}
} as const satisfies Partial<Record<MapLevelObjectCategory, {lock: boolean}>>;
export const mapMountHostCategories = Object.keys(mapBehaviorHosts) as readonly (keyof typeof mapBehaviorHosts)[];
export const mapMountHostAllowed = (category: string): boolean => Object.hasOwn(mapBehaviorHosts, category);
/** 这个类别能不能从对象打开带宿主锁的行为编辑器（`mapBehaviorHosts[category].lock`）。 */
export const mapHostLockable = (category: string): boolean => mapMountHostAllowed(category) && mapBehaviorHosts[category as keyof typeof mapBehaviorHosts].lock;
/** 具名对象作为挂载宿主是什么：整关、全体玩家，或一个地图对象类别。区域挂在它的入口门上（`namedObjectMounts`），
 *  所以按门判。没有运行侧挂载目标的类别是 null。 */
export function levelObjectMountHost(category: string): BehaviorMountHost | null {
    if (category === 'level' || category === 'player') return {kind: category};
    if (category === 'zone') return {kind: 'map', category: 'door'};
    return (mapObjectCategories as readonly string[]).includes(category) && mapMountHostAllowed(category)
        ? {kind: 'map', category: category as MapObjectCategory}
        : null;
}
/** 一份行为挂到这个类别的宿主上会不会响：挂载弹窗、工程校验与导出都读这一条（`behaviorHostMisfit`）。 */
export function mountMisfit(category: string, document: GraphDocument, {exporting = false}: {exporting?: boolean} = {}): BehaviorHostMisfit | null {
    const host = levelObjectMountHost(category);
    const misfit = host ? behaviorHostMisfit(document, host) : null;
    // 草稿可以先挂到对象上再接线，导出仍执行完整检查。
    return !exporting && (misfit?.code === 'no-trigger' || misfit?.code === 'no-action') ? null : misfit;
}
/** 名字始终指向作者实际选中的对象。 */
export const mountHostName = (spec: Pick<LevelObjectSpec, 'category' | 'name'>): string =>
    spec.category === 'player'
        ? t('map.behaviorHostPlayersName')
        : spec.name; /** 挂在这里不会运行的原因，和工程校验、导出说的是同一句（`mountMisfit`）；能运行是 null。 */
export function mountProblem(spec: Pick<LevelObjectSpec, 'category' | 'name'>, document: GraphDocument): string | null {
    if (spec.category === 'zone') return t('mapInspector.behaviorHostZoneLevel');
    const misfit = mountMisfit(spec.category, document);
    return misfit ? behaviorHostMisfitText(behaviorHostMisfitParams(misfit, document, mountHostName(spec))) : null;
}
export const mapMountLimit = 256;
/** 机关持有的挂载：这几条只由机关改，普通的卸下、复制、连带删除都跳过。 */
export const mapFeatureMountIds = (project: Pick<MapProject, 'features'>): Set<string> =>
    new Set((project.features ?? []).flatMap(feature => feature.mounts.map(row => row.id)));

/** 具名对象引用的作者身份是否还在这一关；终端按摆放身份查找当前区域和序号。
 *  登记的原生编号对象在导出时核对其声明和所属区域。 */
export function levelObjectTargetGone(
    project: Pick<
        MapProject,
        | 'doors'
        | 'zones'
        | 'rooms'
        | 'triggerZones'
        | 'interactionPoints'
        | 'placedModels'
        | 'placedModelRules'
        | 'systemObjects'
        | 'native'
        | 'roomLibrary'
        | 'entryRoomId'
    >,
    object: Pick<MapLevelObject, 'category' | 'target'>
): boolean {
    switch (object.category) {
        case 'door':
            return (
                !project.doors.some(door => door.id === object.target) &&
                !bulkheadDoorZone(project, object.target) &&
                !interiorDoorDefinitions(project).some(door => door.objectId === object.target) &&
                !authoredWeakDoorRoom(project, object.target)
            );
        case 'zone':
            return !project.zones.some(zone => zone.id === object.target);
        case 'trigger_zone':
            return !(project.triggerZones ?? []).some(zone => zone.id === object.target);
        case 'interaction_point':
            return !(project.interactionPoints ?? []).some(point => point.id === object.target);
        case 'model':
            return !(project.placedModels ?? []).some(model => model.id === object.target);
        case 'enemy':
            return !project.rooms.some(room => room.enemySpawns.some(enemy => enemy.id === object.target));
        case 'item':
            return !project.rooms.some(room => (room.fixedItems ?? []).some(item => item.id === object.target));
        case 'item-rule':
            return !mapItemRules(project).some(rule => rule.id === object.target);
        case 'enemy-rule':
            return !mapEnemyRules(project).some(rule => rule.id === object.target);
        case 'model-rule':
            return !(project.placedModelRules ?? []).some(rule => rule.id === object.target);
        case 'shuttlebox':
            return !(project.systemObjects ?? []).some(row => row.kind === 'shuttlebox' && row.id === object.target);
        case 'sentry':
            return !(project.systemObjects ?? []).some(row => row.kind === 'sentry' && row.id === object.target);
        case 'terminal': {
            const target = parseTerminalObjectTarget(project, object.target),
                zone = target && project.zones.find(row => row.id === target.zoneId);
            const placements = zone?.nativeFields.TerminalPlacements;
            return !Array.isArray(placements) || !placements[target!.placementIndex];
        }
        default:
            return false;
    }
}
/** 只回收没有挂载的失效名字。被使用的宿主与挂载保留，检查点名缺失对象，草稿可修复与撤销。 */
export function pruneLevelObjects(project: MapProject): void {
    const mounted = new Set(project.mounts.map(row => row.host));
    const gone = new Set(
        (project.levelObjects ?? []).filter(object => !mounted.has(object.id) && levelObjectTargetGone(project, object)).map(object => object.id)
    );
    if (!gone.size) return;
    project.levelObjects = project.levelObjects.filter(object => !gone.has(object.id));
}
/** 删对象的唯一收尾：`remove` 删掉对象本身；这次删除新弄丢目标的具名对象连同挂在上面的挂载一起去掉，只剩触发的空行为
 *  一并去掉，做过内容的行为留在行为库。机关持有的挂载和宿主留着：格子标红，重选即修复。原先就已失效、作者留着待修的不碰。
 *  返回卸下的挂载。 */
export function removeWithMountedHosts(project: MapProject, remove: () => void): MapMount[] {
    const goneBefore = new Set((project.levelObjects ?? []).filter(object => levelObjectTargetGone(project, object)).map(object => object.id));
    remove();
    const lost = new Set(
        (project.levelObjects ?? []).filter(object => !goneBefore.has(object.id) && levelObjectTargetGone(project, object)).map(object => object.id)
    );
    const owned = mapFeatureMountIds(project),
        dropped = (project.mounts ?? []).filter(mount => lost.has(mount.host) && !owned.has(mount.id));
    project.mounts = (project.mounts ?? []).filter(mount => !dropped.includes(mount));
    dropEmptyUnmountedBehaviors(
        project,
        dropped.map(mount => mount.behavior)
    );
    pruneLevelObjects(project);
    return dropped;
}

const newMountId = () => `mount:${crypto.randomUUID()}`;

export function mountsOf(project: Pick<MapProject, 'mounts'>, hostId: string): MapMount[] {
    return (project.mounts ?? []).filter(row => row.host === hostId);
}
/** 一条挂载指向的定义：引用 id → 引用指向的文档 → 库里那份定义。找不到返回 null，由校验点名。 */
export function mountDefinition(project: Pick<MapProject, 'behaviors'>, behaviorId: string): BehaviorDefinition | null {
    // 行为库本身坏了（核对报行为资料问题）也只是找不到：挂载照常报「找不到行为」，不在这里抛程序错误。
    const library = project.behaviors,
        references = Array.isArray(library?.references) ? library.references : [],
        definitions = Array.isArray(library?.definitions) ? library.definitions : [],
        behavior = references.find(row => row.id === behaviorId)?.behavior;
    return behavior === undefined ? null : (definitions.find(row => row.document?.id === behavior) ?? null);
}
/** 库里存着、却没有任何挂载的行为：不导出，问题面板提示「行为未挂载」。 */
export function unmountedBehaviors(project: Pick<MapProject, 'behaviors' | 'mounts'>): string[] {
    const mounted = new Set((project.mounts ?? []).map(row => row.behavior));
    return (project.behaviors?.references ?? []).map(row => row.id).filter(id => !mounted.has(id));
}
/** 把这几份行为里已经没有任何挂载的从行为库里去掉：一处改挂到别的行为副本之后，被换下的那份不留成孤儿。
 *  行为文档随之离开行为库时，关卡变量里登记到它的声明卡的绑定一并摘掉（变量本身留着）：所有删行为的路径走这一处。 */
export function dropUnmountedBehaviors(project: MapProject, behaviorIds: Iterable<string>): void {
    const mounted = new Set((project.mounts ?? []).map(row => row.behavior)),
        gone = new Set<string>();
    for (const id of new Set(behaviorIds)) {
        if (!project.behaviors || mounted.has(id)) continue;
        const document = mountDefinition(project, id)?.document;
        project.behaviors = removeBehavior(project.behaviors, id);
        if (document && !project.behaviors.definitions.some(row => row.document.id === document.id)) gone.add(document.id);
    }
    if (gone.size && project.variables)
        project.variables = project.variables.map(row =>
            row.bindings?.some(binding => gone.has(binding.behavior)) ? {...row, bindings: row.bindings.filter(binding => !gone.has(binding.behavior))} : row
        );
}
/** 卸下或删对象之后，没人挂、也没有任何动作的空行为（只剩触发）一并去掉；做过内容的留在行为库，由本关行为清单列出来。 */
export function dropEmptyUnmountedBehaviors(project: MapProject, behaviorIds: Iterable<string>): void {
    const empty = [...new Set(behaviorIds)].filter(id => {
        const document = mountDefinition(project, id)?.document;
        if (!document) return false;
        const registry = graphDocumentRegistry(document);
        return !document.graph.nodes.some(node => registry.getCapability(node.capabilityId)?.kind === 'action');
    });
    dropUnmountedBehaviors(project, empty);
}
/** 挂载值的唯一写入核对：这些值由导出用的同一个写入器（`mountedDocument`）写进行为文档的普通拷贝，写不进就在这里拒绝。
 *  草稿是代理，值和文档都先抄成普通 JSON。行为不在库里时没有可核对的空，由校验报「找不到行为」。 */
function checkedMountInputs(project: MapProject, behaviorId: string, inputs: Record<string, JsonValue>): Record<string, JsonValue> {
    const plain = deepCopyForgeJson(inputs),
        document = mountDefinition(project, behaviorId)?.document;
    if (document) mountedDocument(document, {inputs: plain});
    return plain;
}
/** 挂上一份库里的行为。同一份行为、同一个宿主、同样的空只有一条挂载，重复挂返回已有那条；
 *  空填得不一样就是不同的挂载（机关的「一组物品」格子：一份文档，一个物品一条）。 */
export function addMount(project: MapProject, behaviorId: string, hostId: string, inputs?: Record<string, JsonValue>): MapMount {
    const rows = (project.mounts ??= []),
        filled = inputs && Object.keys(inputs).length ? checkedMountInputs(project, behaviorId, inputs) : undefined;
    const existing = rows.find(row => row.behavior === behaviorId && row.host === hostId && jsonEqual(row.inputs, filled));
    if (existing) return existing;
    const created: MapMount = {id: newMountId(), behavior: behaviorId, host: hostId, ...(filled ? {inputs: filled} : {})};
    rows.push(created);
    return created;
}
/** 给一条挂载的一个空填值；`undefined` 是清掉挂载自己的值，回到行为里的值。 */
export function setMountInput(project: MapProject, mountId: string, inputId: string, value: JsonValue | undefined): void {
    const row = (project.mounts ?? []).find(mount => mount.id === mountId);
    if (!row) throw Error(englishErrorText('authoringMessages.englisherrors.mountObjectMissing'));
    const inputs = {...row.inputs};
    if (value === undefined) delete inputs[inputId];
    else inputs[inputId] = value;
    if (Object.keys(inputs).length) row.inputs = checkedMountInputs(project, row.behavior, inputs);
    else delete row.inputs;
}
/** 卸下一条挂载。行为定义留在库里：卸下不是删除，库里没人挂的行为由问题面板提示。宿主已不在这一关、又没别的挂载时，具名行一起去掉。 */
export function removeMount(project: MapProject, mountId: string): MapMount | null {
    const row = (project.mounts ?? []).find(value => value.id === mountId) ?? null;
    if (row) {
        project.mounts = project.mounts.filter(value => value.id !== mountId);
        pruneLevelObjects(project);
    }
    return row;
}
