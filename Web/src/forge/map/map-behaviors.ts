import {behaviorDisplayName} from '../behavior-name.ts';
import {collectDoorLockBehaviors} from './map-door-lock-behavior.ts';
import {registeredLevelVariableBindings} from './map-variables.ts';
import {readBehaviorLibrary, validateBehaviorConsumerDocument} from '../behavior-library.ts';
import {mountDefinition, mountedDocument, mountMisfit} from './map-mounts.ts';
import {behaviorHostMisfitParams, behaviorHostMisfitText, graphDocumentRegistry, type GraphDocument} from '../graph-document.ts';
import {
    addBehaviorUsage,
    mapLevelAttachments,
    mapObjectAttachments,
    mapPlayerAttachments,
    type BehaviorUsage,
    type ForgeBehaviorSource
} from './map-forge-plans.ts';
import type {ForgePlanAttachment} from '../runtime-contracts.ts';
import type {MapProject, NativeAuthoring} from './map-types.ts';
import type {MapRundown} from './map-document.ts';
import type {NativeBindings} from './map-native-codec.ts';
import {
    MapObjectAddressError,
    mapObjectDoorAddress,
    mapObjectFixedItemAddress,
    mapObjectNamedAddress,
    mapObjectAddressTable,
    validateMapObjectAddressLiteral,
    type MapObjectAddressUse
} from './map-object-address.ts';
import {parseMapObjectAddress, placedModelAddress} from '../map-object-address.ts';
import type {RundownLevelSlot} from './map-rundown.ts';
import {assertTriggerZoneMounts, mapTriggerZoneAttachments} from './map-trigger-zone.ts';
import {assertInteractionPointMounts, mapInteractionPointAttachments} from './map-interaction-point.ts';
import {zoneEventBehaviors} from './map-zone-events.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {mapObjectReferenceProblems, resolveMapObjectReferences} from './map-object-references.ts';
import {mapEnemyRules, mapItemRules, spawnRuleAddress} from './map-spawn-rules.ts';

/** 这一关里作者敌人变体自己的行为：行为挂在变体块上（合同 §4.1），所以收集与校验都读
 *  `native.blocks` 里那一块 Enemy 的 `behaviors`，没有第二份敌人挂载表。 */
function variantBehaviorLibraries(native: NativeAuthoring | undefined): {blockId: string; behaviors: import('../behavior-library.ts').BehaviorLibrary}[] {
    return (native?.blocks ?? []).flatMap(block => (block?.type === 'Enemy' && block.behaviors ? [{blockId: block.id, behaviors: block.behaviors}] : []));
}

/** 存盘与读回时的检查：行为库只核形状（行为还没做完照样能存，revision 与图在导出、发布时固化）。 */
export async function verifyMapBehaviors(value: MapProject | MapRundown): Promise<void> {
    const projects: MapProject[] = 'expeditions' in value ? value.expeditions.map(entry => entry.project) : [value];
    for (const project of projects) {
        if (project.behaviors) readBehaviorLibrary(project.behaviors);
        for (const variant of variantBehaviorLibraries(project.native)) readBehaviorLibrary(variant.behaviors);
    }
}
/** 每条填了值的挂载实际运行的那份行为：导出建使用表时要一并固化（算 revision），`collectMapBehaviors` 才认得它。
 *  没填值的挂载用库里那份，本来就随工程固化。 */
export function mountInputDocuments(projects: readonly Pick<MapProject, 'behaviors' | 'mounts'>[]): GraphDocument[] {
    return projects.flatMap(project =>
        (project.mounts ?? []).flatMap(mount => {
            if (!mount.inputs) return [];
            const stored = mount.inputs && mountDefinition(project, mount.behavior);
            return stored ? [mountedDocument(stored.document, mount)] : [];
        })
    );
}
/** One level as the export compiled it: the project plus the bindings the exported DataBlocks carry,
 *  which are the only coordinates an address may use. `slot` is the level's place in the package
 *  (site/map-rundown.ts `rundownLevelSlots`) — the same derivation the native export writes the
 *  level with, and the only spelling a `level` mount may carry; `id` is the expedition document
 *  identity, used to scope map-object addresses to one level and never written into a plan. */
export interface MapBehaviorLevel {
    id: string;
    slot: RundownLevelSlot;
    project: MapProject;
    bindings: NativeBindings;
    packageIdentity?: string;
}

/** 一个具名对象在导出期解析出的挂载目标。门、终端与发电机渲染成运行侧的 map-object 地址（发电机用
 *  作者写下的那条，见 `mapObjectNamedAddress`）；触发区用**它自己的作者 id** 拼出的地址（裁定 166.2），
 *  挂载前按同一关的区表核对目标真的在；区域与关卡没有地址，分别挂到该区域的入口门与整关，落回的仍是
 *  运行侧已有的挂载种类。挂载目标一律按对象地址构造（`mapObjectAttachments`），类别就是地址自己的第一段。
 *  「玩家」是这一关的全体玩家：关卡槽位加上行为自己锁定的那个输出（谁是这份行为的主体），所以它是唯一
 *  要读行为文档的类别——同一个「玩家」宿主上的两份行为可以各自以救人的人、被救的人运行。 */
/** 定点物品宿主上的行为靠这张卡片听“这一件”。 */
const itemPickupCapability = 'forge.trigger.map.item_pickup';
export function namedObjectMounts(
    level: MapBehaviorLevel,
    object: {name: string; category: string; target: string},
    document?: Pick<GraphDocument, 'name' | 'layout'> | GraphDocument
): ForgePlanAttachment[] {
    const source = {bindings: level.bindings, project: level.project};
    const scoped = (attachments: ForgePlanAttachment[]) => attachments.map(attachment => ({...attachment, level: level.slot.reference}));
    if (object.category === 'reactor')
        throw new MapObjectAddressError('map-object-address-unavailable', object.name + ': ' + t('logic.behaviorInputs.reactorEventUnavailable'));
    // 传送箱按它所在区域的第几个传送箱编址（`shuttlebox/<维>/<层>/<区>/<序号>`，序号就是导出器写 DumbwaiterPlacements 的先后）。
    if (
        object.category === 'door' ||
        object.category === 'terminal' ||
        object.category === 'generator' ||
        object.category === 'enemy' ||
        object.category === 'shuttlebox' ||
        object.category === 'sentry' ||
        object.category === 'uplink'
    )
        return scoped(mapObjectAttachments(...mapObjectNamedAddress(source, object)));
    if (object.category === 'model') {
        const model = level.project.placedModels?.find(row => row.id === object.target),
            address = placedModelAddress(object.target);
        if (!model || !address)
            throw new MapObjectAddressError(
                'map-object-address-unavailable',
                t('mapPackageUi.namedObjectAddressUnavailable', {name: object.name, category: object.category})
            );
        return scoped(mapObjectAttachments(address));
    }
    if (object.category === 'trigger_zone') {
        const attachments = mapTriggerZoneAttachments(object.target);
        // 挂上去之前核对那个区真的在这一关（并且自己合法）：计划不会带走一条指向别处或已删掉的挂载。
        assertTriggerZoneMounts(
            level,
            attachments.map(attachment => ({behavior: object.name, reference: attachment.reference}))
        );
        return scoped(attachments);
    }
    if (object.category === 'interaction_point') {
        const attachments = mapInteractionPointAttachments(object.target);
        assertInteractionPointMounts(
            level,
            attachments.map(attachment => ({behavior: object.name, reference: attachment.reference}))
        );
        return scoped(attachments);
    }
    if (object.category === 'zone') {
        const zone = level.project.zones.find(row => row.id === object.target);
        if (!zone)
            throw new MapObjectAddressError(
                'map-object-address-unavailable',
                t('mapPackageUi.namedObjectAddressUnavailable', {name: object.name, category: object.category})
            );
        return scoped(mapObjectAttachments(mapObjectDoorAddress(source, zone.id)));
    }
    if (object.category === 'level') return mapLevelAttachments(level.slot.reference);
    if (object.category === 'enemy-rule') {
        // 随机敌人规则（M16）：宿主是这条规则生成的敌人；规则必须还在本关的区域敌人列表里。
        if (!mapEnemyRules(level.project).some(rule => rule.id === object.target))
            throw new MapObjectAddressError(
                'map-object-address-unavailable',
                t('mapPackageUi.namedObjectAddressUnavailable', {name: object.name, category: object.category})
            );
        return scoped(mapObjectAttachments(spawnRuleAddress('enemy-rule', object.target)));
    }
    if (object.category === 'model-rule') {
        // 随机模型规则（M16）：宿主是这条规则放下的每一个模型；规则必须还在本关。
        if (!(level.project.placedModelRules ?? []).some(rule => rule.id === object.target))
            throw new MapObjectAddressError(
                'map-object-address-unavailable',
                t('mapPackageUi.namedObjectAddressUnavailable', {name: object.name, category: object.category})
            );
        return scoped(mapObjectAttachments(spawnRuleAddress('model-rule', object.target)));
    }
    if (object.category === 'item-rule') {
        // 随机物品规则（M16）：宿主是这条规则生成的实例；规则必须还在本关的区域大件分布里。
        if (!mapItemRules(level.project).some(rule => rule.id === object.target))
            throw new MapObjectAddressError(
                'map-object-address-unavailable',
                t('mapPackageUi.namedObjectAddressUnavailable', {name: object.name, category: object.category})
            );
        return scoped(mapObjectAttachments(spawnRuleAddress('item-rule', object.target)));
    }
    if (object.category === 'item') {
        // 定点物品是关卡物品，不是地图对象挂载目标：计划挂在整关上，拾取触发写这件物品的地址，由内核的地址比对只听这一件。
        // 所以行为里每一个拾取触发都必须写着这件物品：没写或写了别的，就是一份听全关物品或别处物品的计划，点名拒绝。
        const address = mapObjectFixedItemAddress(source, object.target);
        if (!document)
            throw new MapObjectAddressError(
                'map-object-address-unavailable',
                t('mapPackageUi.namedObjectAddressUnavailable', {name: object.name, category: object.category})
            );
        const triggers = (document as GraphDocument).graph?.nodes.filter(node => node.capabilityId === itemPickupCapability) ?? [];
        if (!triggers.length || triggers.some(node => node.parameters?.address !== address))
            throw new MapObjectAddressError(
                'map-object-address-unavailable',
                t('mapPackageUi.itemBehaviorAddress', {behavior: behaviorDisplayName(document), name: object.name})
            );
        return mapLevelAttachments(level.slot.reference);
    }
    if (object.category === 'player') {
        if (!document)
            throw new MapObjectAddressError(
                'map-object-address-unavailable',
                t('mapPackageUi.namedObjectAddressUnavailable', {name: object.name, category: object.category})
            );
        return mapPlayerAttachments(level.slot.reference, document);
    }
    throw new MapObjectAddressError(
        'map-object-address-unavailable',
        t('mapPackageUi.namedObjectNoRuntimeAddress', {name: object.name, category: object.category})
    );
}

/** 行为图里写死的一个地图对象地址字面量：哪个节点、哪个参数、地址本身。规则只有这一处——字符串
 *  参数里能解析成规范地址的就是字面量，别的字符串（话术、终端命令名、消息名）解析不出地址，跳过。
 *  关卡级校验（`assertMapObjectAddressLiterals`）与房间实例的挂载校验读同一份。 */
function mapObjectAddressLiterals(document: GraphDocument): {node: string; parameter: string; address: string}[] {
    const found: {node: string; parameter: string; address: string}[] = [];
    const registry = graphDocumentRegistry(document);
    for (const node of document.graph.nodes)
        for (const [parameter, value] of Object.entries(node.parameters ?? {}))
            if (
                registry
                    .getCapability(node.capabilityId)
                    ?.graph?.parameters.some(row => row.id === parameter && (row.type === 'object-address' || row.type === 'resource')) &&
                typeof value === 'string' &&
                parseMapObjectAddress(value) !== null
            )
                found.push({node: node.id, parameter, address: value});
    return found;
}

/** 行为图里写死的地图对象地址字面量（规则 143.10）：每关拿自己的地址表校验一遍，地址指向的对象
 *  不在这关就是点名拒绝，而不是把字面量当成任意对象。同一份行为被两关共用时两关各校验一遍，所以
 *  「计划里写死的地址在某一关不存在」也在这里挡住。返回空表才算全部通过。 */
export function assertMapObjectAddressLiterals(usage: Map<string, ForgeBehaviorSource>, levels: readonly MapBehaviorLevel[]): Map<string, string[]> {
    const failures = new Map<string, string[]>();
    const fail = (level: MapBehaviorLevel, message: string) => {
        const rows = failures.get(level.id) ?? [];
        if (!rows.includes(message)) rows.push(message);
        failures.set(level.id, rows);
    };
    // 每关的地址表只依赖这一关，整个校验里算一次。
    const tables = new Map<MapBehaviorLevel, ReturnType<typeof mapObjectAddressTable>>();
    const check = (level: MapBehaviorLevel, address: string) => {
        const source = {bindings: level.bindings, project: level.project};
        return validateMapObjectAddressLiteral(source, address, () => {
            let table = tables.get(level);
            if (!table) {
                table = mapObjectAddressTable(source);
                tables.set(level, table);
            }
            return table;
        });
    };
    for (const row of usage.values()) {
        const consumers = levels.filter(level => !row.mapObjectLevels || row.mapObjectLevels.includes(level.project.id));
        const problems = mapObjectReferenceProblems(row.document, levels, row.mapObjectLevels);
        for (const problem of problems)
            for (const level of levels) if (!row.mapObjectLevels || row.mapObjectLevels.includes(level.project.id)) fail(level, problem.message);
        if (problems.length) continue;
        const document = resolveMapObjectReferences(row.document, levels, row.mapObjectLevels);
        for (const literal of mapObjectAddressLiterals(document)) {
            // 定点物品只在它自己那一关：挂在物品上的行为在挂载时逐关核对；别处写死的物品地址只要求某一关真有这一件。
            if (parseMapObjectAddress(literal.address)?.category === 'item') {
                const refusals = consumers.map(level => check(level, literal.address));
                if (refusals.length && refusals.every(Boolean))
                    for (const [index, level] of consumers.entries())
                        fail(level, `${behaviorDisplayName(row.document)} · ${literal.node}.${literal.parameter}：${refusals[index]!.message}`);
                continue;
            }
            for (const level of consumers) {
                const refusal = check(level, literal.address);
                if (refusal) fail(level, `${behaviorDisplayName(row.document)} · ${literal.node}.${literal.parameter}：${refusal.message}`);
            }
        }
    }
    return failures;
}

/** Collects every distinct (domain, resource) behavior a rundown's map documents actually use
 *  into a shared usage map, so the caller can compile them once each into shippable Forge Engine
 *  plans instead of blocking export.
 *
 *  A map document's behaviors hang only where its `mounts` put them (site/map-mounts.ts): each mount
 *  names one library reference and one named object, and the named object resolves to its runtime
 *  target — a `level` object to the level's slot in the exported package (`<rundown block id>:<tier>:
 *  <index>`), doors and terminals to map-object addresses. A library behavior no mount names is not
 *  exported; the project check reports it as unmounted. Rooms carry no behaviors.
 *
 *  The same document mounted on several hosts becomes one plan with one mount per host, and every
 *  address used per level is reported back so the caller can refuse an address two levels share.
 *
 *  Enemy libraries belong to retained work copies, not to this map mount table. The package
 *  collects their behaviors only after the shared native/wave dependency closure reaches the
 *  Enemy block (`collectReachableEnemyBehaviors`); deleting its last use leaves the work intact.
 *
 *  `references` is every level an object reference may name. It defaults to `levels`; the check
 *  collects one level at a time while a reference still resolves against the whole Rundown. */
export function collectMapBehaviors(
    usage: BehaviorUsage,
    levels: readonly MapBehaviorLevel[],
    references: readonly MapBehaviorLevel[] = levels
): MapObjectAddressUse[] {
    const uses: MapObjectAddressUse[] = [],
        recorded = new Set<string>();
    for (const level of levels) {
        const record = (address: string, scope?: string) => {
            const key = level.id + '\0' + address;
            if (recorded.has(key)) return;
            recorded.add(key);
            uses.push({levelId: level.id, levelName: level.project?.name || level.id, address, ...(scope ? {scope} : {})});
        };
        // 挂载表是地图行为唯一的挂载记录：作者手挂的、功能生成的都在这里。挂载目标由具名对象说出，
        // 不从触发端口猜；同一份行为挂在几个宿主上仍走同一个使用表，只编译一份计划、多个 attachments。
        // Keep every saved draft shape-checked, but execute only the mounted document below,
        // after its own input overrides. An unrelated unfinished library draft is not an export root.
        if (level.project.behaviors !== undefined) readBehaviorLibrary(level.project.behaviors);
        const hostTargets = new Map<string, ForgePlanAttachment[]>();
        for (const mount of level.project.mounts ?? []) {
            const host = (level.project.levelObjects ?? []).find(row => row.id === mount.host);
            if (!host)
                throw new MapObjectAddressError(
                    'map-object-address-unavailable',
                    t('mapPackageUi.namedObjectAddressUnavailable', {name: String(mount.host), category: 'mount'})
                );
            const stored = mountDefinition(level.project, mount.behavior);
            if (!stored) throw Error(t('mapPackageUi.mountBehaviorMissing', {behavior: mount.behavior, host: host.name}));
            // 这处挂载填的值写进卡字段：同值的挂载仍是同一份文档、同一份计划，不同值各成一份（`mountInputDocuments`
            // 在建表时已把它们固化）。
            const definition = {document: mountedDocument(stored.document, mount)};
            validateBehaviorConsumerDocument(definition.document, 'map');
            // 宿主核对与挂载目标读展开后的图：拾取触发这类卡可能就在某个复合模块里。
            const authored = usage.document(definition);
            const document = resolveMapObjectReferences(authored, references, [level.project.id]);
            // 挂载的唯一判定（`behaviorHostMisfit`）：工程校验与挂载弹窗问的是同一条，这里再问一遍展开后的图。
            if (!document.graph.entrypoints.length) throw Error(t('map.behaviorEmpty', {name: behaviorDisplayName(document)}));
            const misfit = mountMisfit(host.category, document, {exporting: true});
            if (misfit?.code === 'no-action') throw Error(t('map.behaviorEmpty', {name: behaviorDisplayName(document)}));
            if (misfit) throw Error(behaviorHostMisfitText(behaviorHostMisfitParams(misfit, document, host.name)));
            // 「玩家」的端口是每份行为自己的，所以不进按宿主缓存的目标表。
            let attachments = host.category === 'player' || host.category === 'item' ? namedObjectMounts(level, host, document) : hostTargets.get(host.id);
            if (!attachments) {
                attachments = namedObjectMounts(level, host);
                hostTargets.set(host.id, attachments);
                for (const address of attachments) record(address.reference, address.level);
            }
            const levelVariables = registeredLevelVariableBindings(level.project, level.id, document, level.packageIdentity);
            addBehaviorUsage(
                usage,
                'map',
                {...definition, mapObjectLevels: [level.project.id], ...(levelVariables.length ? {levelVariables} : {})},
                attachments
            );
        }
    }
    return uses;
}

/** Zone events use the same behavior/plan pipeline as authored behaviors. */
export async function collectMapZoneEventBehaviors(
    usage: BehaviorUsage,
    levels: readonly MapBehaviorLevel[],
    waveOrigins: ReadonlyMap<string, readonly import('./map-wave-resources.ts').MapWaveResource[]> = new Map()
): Promise<void> {
    await collectDoorLockBehaviors(usage, levels);
    for (const level of levels) {
        // 区域事件里终端上的时机：每行一张挂在整关上的行为图（`map-zone-events.ts`）。
        for (const row of await zoneEventBehaviors({bindings: level.bindings, project: level.project}, waveOrigins.get(level.id)))
            addBehaviorUsage(usage, 'map', {...row, mapObjectLevels: [level.project.id]}, mapLevelAttachments(level.slot.reference));
    }
}

/** Only mounted map references join the initial resolver. Enemy work libraries are resolved
 * separately when their blocks enter the package dependency closure, never merely because saved. */
export function mapBehaviorExportInputs(projects: readonly MapProject[]) {
    return projects.map(project => {
        const used = new Set((project.mounts ?? []).map(mount => mount.behavior));
        const references = project.behaviors?.references.filter(row => used.has(row.id)) ?? [];
        const definitions = project.behaviors?.definitions.filter(row => references.some(reference => reference.behavior === row.document.id)) ?? [];
        return {behaviors: {format: 'gtfo-forge-behavior-library' as const, references, definitions}};
    });
}
