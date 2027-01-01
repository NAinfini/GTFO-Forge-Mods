import {forgeEngineLimits, type GraphEntityKind, type ResourceDomain} from './generated/wire.ts';
import {sha256Bytes} from './lib/hash.ts';
import {isWorkContentIds, type WorkContentIds} from './content-ids.ts';
import {nativeEquipmentFlows, nativeEquipmentFlowProblem, readNativeEquipmentHook, type NativeEquipmentHook} from './equipment/native-equipment-flow.ts';
import type {
    CapabilityDefinition,
    CapabilityStatus,
    ForgeGraph,
    GraphCost,
    GraphEffect,
    ForgeGraphEdge,
    ForgeGraphNode,
    ForgeRegistrySeed,
    GraphGate,
    GraphParameter,
    GraphPort,
    GraphPortGroup,
    JsonValue
} from './contracts.ts';
import type {ResourceReference} from './resource-contracts.ts';
import {runtimeAudioReference} from './resource-schema.ts';
import {workOriginSchema, type WorkOrigin} from './published-project-identity.ts';
import {capabilityAcceptsBindingRole, graphEffectFields, graphEntityKindAccepted, graphGateFields, isEvaluatedTier} from './contracts.ts';
import {compactCost, compactEffect, compactGate, effectAllowed} from './card-options.ts';
import {
    ForgeGraphValidationError,
    forgeAuthoringGraphSemanticJson,
    forgeGraphInputPairIssues,
    forgeGraphInputPairMissingCode,
    forgeGraphIssueCodes,
    readForgeGraph,
    validateForgeAuthoringGraph,
    type ForgeGraphIssue
} from './graph.ts';
import {pendingChoices, pendingIssue} from './behavior-pending-inputs.ts';
import {logicContractVersion, logicPrimitiveSeed, logicPrimitiveVersion} from './logic-primitives.ts';
import {forgeEngineManifest} from './runtime-manifest.ts';
import {
    assertExportableCapability,
    capabilityRefusal,
    assignableGraphPorts,
    deriveCapabilityStatus,
    enumMembersOf,
    normalizePortGroups,
    portAcceptsLiteral,
    portCardinality,
    portLiteralMembers,
    requireGraphNodePlacement,
    resolveGraphContract,
    validatePortLiteral,
    graphHolderSubject
} from './graph-schema.ts';
import {
    forgeControlKindIds,
    forgePresentCarried,
    forgePresentExit,
    isWhenPresentNode,
    presentGuardedRead,
    presentRegions,
    type PresentRegions
} from './control-lowering.ts';
import {nodeCopy, nodeParameterLabel, nodePortLabel, nodeTerm} from './logic-node-copy.ts';
import {customSoundKey, customSoundReference, readCustomSounds, referencedCustomSounds, type CustomSound} from './custom-sound.ts';
import {getAudioStopEvents} from './audio-field-index.ts';
import {t} from '../shared/i18n/i18n.ts';
import {behaviorDisplayName} from './behavior-name.ts';
import {readBehaviorNameSource, type BehaviorNameSource} from './behavior-name-source.ts';
import {assertForgeJson, isImmutableForgeJson, canonicalProjectionJson, isRecord, isFiniteNumber} from './json.ts';
import {derivedMemoAsync} from './derived-memo.ts';
import {
    mapObjectCategories,
    mapObjectCategoryEntityKinds,
    parseMapObjectTarget as parseMapObjectAddress,
    type MapObjectCategory
} from './map-object-address.ts';
import {ForgeRegistry, readForgeRegistrySeed} from './registry.ts';
import {resolveEntityKindFlow} from './entity-kind-flow.ts';
import {chooseAuthoringBinding, usableBindings, wiredReceiverKinds} from './binding-selection.ts';
import {compileForgeEnginePlan} from './runtime-compiler.ts';
import {resolveGraphObjectReferences, type GraphObjectContext} from './graph-object-context.ts';
import {forgeVariableDeclarationIds, kernelRuntimeContract, presentReadContract, presentVariableReads} from './variable-lowering.ts';
import {type ForgeLevelVariableBinding, type ForgePlanAttachment, type ForgeEngineBudget, type ForgeEngineManifest} from './runtime-contracts.ts';
import {attachmentKey, authoringLevelAttachments, runtimeAttachments, runtimeBudget, validateForgeEngineManifest} from './runtime-schema.ts';
import {requireRuntime, runtimeFields, runtimeOrder, runtimeStrings, runtimeText} from './runtime-fields.ts';
import {formatVersion} from './forge-version.ts';

export interface GraphPosition {
    x: number;
    y: number;
}
interface GraphGroup {
    id: string;
    label: string;
    nodes: string[];
}
/** The object a behaviour was opened from (FORGE-FRAMEWORK §4.1 mount rule): a map object by its
 *  stable level/object reference, a weapon by gear block id, an enemy by enemy type id, and the players of a level
 *  by the fixed ref `playerHostRef`. `trigger` is the trigger
 *  node locked to it: the author cannot delete it, and may change its event only to another trigger
 *  that can observe the same host. `port` is that trigger's output which is the host itself; a
 *  weapon trigger without an equipment output has none, because the weapon mount scopes the whole
 *  card. `command` keys a terminal behaviour to one command name. `back` is the in-site page
 *  that opened it; the host's display name is read from its owning project. The mount itself (which behaviour runs
 *  on which object) stays the owning project's record; this only keeps the editor's lock and
 *  "attached to" header after a reload. */
export interface GraphHost {
    kind: 'map' | EquipmentHostKind | 'enemy' | 'player';
    ref: string;
    trigger: string;
    port?: string;
    command?: string;
    back?: string;
}
/** 装备宿主按装备种类分：枪、工具、消耗品都挂在自己的官方装备块上（`gear-block`），行为按各自的域编译。 */
const equipmentHostKinds = ['weapon', 'tool', 'consumable'] as const;
export type EquipmentHostKind = (typeof equipmentHostKinds)[number];
export const isEquipmentHost = (kind: string): kind is EquipmentHostKind => (equipmentHostKinds as readonly string[]).includes(kind);
const graphHostKinds = ['map', ...equipmentHostKinds, 'enemy', 'player'] as const;
/** The one ref of a `player` host: every player of the level the behaviour is mounted in. A behaviour
 *  document never knows its level — the map's mount table says which level holds it, and the level's
 *  slot (`<rundown block id>:<tier>:<index>`) exists only once the package is exported — so the lock
 *  names "the level it hangs in" rather than a slot that would go stale when the Rundown is reordered.
 *  What varies between two player behaviours is `port`: which player of the event the behaviour runs as. */
export const playerHostRef = 'level';
/** The catalog entity kind a host is, from its address category. The subkind is a
 *  port type only: the runtime snapshot still publishes `gtfo.map_object`, so a host is a door here because
 *  its address says so, and an output declaring the parent still observes it. The table is the address
 *  grammar's own (`mapObjectCategoryEntityKinds`), so the host filter and the card that names an addressed
 *  object answer with one kind per category. */
function graphHostEntityKind(host: Pick<GraphHost, 'kind' | 'ref'>): GraphEntityKind {
    if (isEquipmentHost(host.kind)) return 'gtfo.equipment';
    if (host.kind === 'enemy') return 'gtfo.enemy';
    if (host.kind === 'player') return 'gtfo.player';
    const address = parseMapObjectAddress(host.ref);
    return address ? mapObjectCategoryEntityKinds[address.category] : 'gtfo.map_object';
}
/** The facts only a placed device reports: a sentry, a mine or a glue gun put down, taken back, firing on its own,
 *  running dry or going off (ForgeWeapon `WeaponPlacementContract` / `WeaponDeployableFactsContract`, the shells
 *  behind the `equipment_kind` port). Those devices are tools or consumables built on the sentry / mine / C-foam
 *  templates; a gun or a melee weapon is never placed, so its mount never hears one of these facts. */
const placedDeviceTriggers: ReadonlySet<string> = new Set([
    'forge.trigger.equipment.deploy_completed',
    'forge.trigger.equipment.recall_completed',
    'forge.trigger.equipment.fired',
    'forge.trigger.equipment.ammo_depleted',
    'forge.trigger.equipment.detonated'
]);
const itemPickupTrigger = 'forge.trigger.map.item_pickup';
/** The outputs of one trigger that can observe the host, by the kind of thing the fact is about:
 *  - an entity output declaring the host's own kind, or its parent (the kind a mixed port still carries);
 *  - an output declaring no kind cannot observe any host;
 *  - a weapon never hears a placed device's fact (`placedDeviceTriggers`);
 *  - a placed item is heard through the level by its pickup trigger alone, which names the item by address;
 *  - the players of a level run as one player: an output carrying several (everyone inside a scan) names none. */
export function graphHostPorts(capability: CapabilityDefinition, host: Pick<GraphHost, 'kind' | 'ref'>): {id: string; declared: boolean}[] {
    return hostKindPorts(capability, host.kind, graphHostEntityKind(host), host.kind === 'map' ? parseMapObjectAddress(host.ref)?.category : undefined);
}
function hostKindPorts(
    capability: CapabilityDefinition,
    hostKind: GraphHost['kind'],
    kind: GraphEntityKind,
    category?: MapObjectCategory
): {id: string; declared: boolean}[] {
    if (capability.kind !== 'trigger') return [];
    if (category === 'zone') return [];
    if (category === 'item' && capability.id !== itemPickupTrigger) return [];
    if (hostKind === 'weapon' && placedDeviceTriggers.has(capability.id)) return [];
    const direct = !isEquipmentHost(hostKind) || capability.graph?.domains.includes(hostKind);
    const ports = (direct ? (capability.graph?.outputs ?? []) : []).flatMap(port => {
        if (port.type !== 'entity') return [];
        if (!port.entityKinds?.some(accepted => graphEntityKindAccepted(kind, [accepted]))) return [];
        if (hostKind === 'player' && port.cardinality === 'many') return [];
        return [{id: port.id, declared: true}];
    });
    const holder = isEquipmentHost(hostKind) && capability.graph ? graphHolderSubject(capability.graph) : undefined;
    if (holder && !ports.some(port => port.id === holder.id)) ports.push({id: holder.id, declared: true});
    return ports;
}
/** A player's event observes the equipment through its current holder; the event's player remains its subject. */
export function graphHostEventEntityKind(capability: CapabilityDefinition, host: Pick<GraphHost, 'kind' | 'ref'>, port: string | undefined): GraphEntityKind {
    return isEquipmentHost(host.kind) && capability.graph && port !== undefined && graphHolderSubject(capability.graph)?.id === port
        ? 'gtfo.player'
        : graphHostEntityKind(host);
}
/** 一份行为能挂的地方（合同 §3.3 挂载）：一把武器（官方装备块）、一个敌人变体、一关的全体玩家、整关，或一个
 *  地图对象类别。区域没有自己的运行侧地址，挂在它的入口门上，所以按门判。 */
export type BehaviorMountHost = {kind: EquipmentHostKind | 'enemy' | 'player' | 'level'} | {kind: 'map'; category: MapObjectCategory};
/** 挂不上的原因。`trigger` 点名那一张听不到这个宿主的触发卡。 */
export type BehaviorHostMisfit =
    | {code: 'domain'; domain: ResourceDomain}
    | {code: 'no-trigger'}
    | {code: 'trigger'; node: string; capabilityId: string}
    | {code: 'player-host'}
    | {code: 'player-behavior'}
    | {code: 'item-pickup'}
    | {code: 'no-action'; node: string; capabilityId: string};
function behaviorHostDomain(host: BehaviorMountHost): ResourceDomain {
    return isEquipmentHost(host.kind) || host.kind === 'enemy' ? host.kind : 'map';
}
/** A host decides the subject; a free behaviour uses a domain every trigger can observe. */
function inferredGraphDomain(document: GraphDocument): ResourceDomain {
    const host = document.layout.host;
    if (host) return host.kind === 'map' || host.kind === 'player' ? 'map' : host.kind;
    const registry = graphDocumentRegistry(document),
        domains = document.graph.entrypoints.flatMap(id => {
            const node = document.graph.nodes.find(row => row.id === id);
            return node ? [registry.getCapability(node.capabilityId)?.graph?.domains ?? []] : [];
        });
    if (!domains.length) return document.graph.domain;
    const common = domains[0].filter(domain => domains.every(choices => choices.includes(domain)));
    return common.includes(document.graph.domain)
        ? document.graph.domain
        : (common.find(domain => domain !== 'room' && domain !== 'logic') ?? common.find(domain => domain !== 'room') ?? document.graph.domain);
}
function inferredGraphAuthority(document: GraphDocument): ForgeGraph['authority'] {
    if (document.layout.host) return 'host';
    const first = document.graph.entrypoints[0],
        node = document.graph.nodes.find(row => row.id === first);
    const execution = node && graphDocumentRegistry(document).getCapability(node.capabilityId)?.graph?.execution;
    return execution === 'owner' || execution === 'presentation' ? execution : 'host';
}
/** 挂载的唯一判定：挂载弹窗、工程校验、武器 / 敌人的行为面板和导出都问这一个函数（合同 §3.3「编辑器和编译器
 *  用同一个判定拒绝挂错的地方」）。运行时按事件主体匹配挂载（`RuntimeKernel.MatchesAttachments`）：武器、敌人与
 *  地图对象的挂载只在触发事件的某个实体输出就是这个宿主时才响，所以每一张触发卡都得有一个能是这个宿主的输出
 *  （`graphHostPorts` 的同一条规则）——一张听不到宿主的触发卡挂上去就是一份永远不响的计划。整关按范围匹配，任何
 *  触发都行；全体玩家以宿主锁里的那名玩家运行，只收锁在全体玩家上的行为；定点物品挂在整关上，靠拾取触发里写的
 *  地址只听这一件，所以至少要有一张拾取触发（地址本身在导出时按这一关的物品表核对）。模块卡里的触发要展开后才看得
 *  见，所以不是触发卡的入口不在这里判，导出时展开后的图再判一遍。
 *  没接动作的触发仍可挂载，检查只提醒，编译时省略该入口。 */
export function behaviorHostMisfit(document: GraphDocument, host: BehaviorMountHost): BehaviorHostMisfit | null {
    const domain = behaviorHostDomain(host);
    if (document.graph.domain !== 'logic' && document.graph.domain !== domain) return {code: 'domain', domain: document.graph.domain};
    const player = document.layout.host?.kind === 'player';
    if (host.kind === 'player' && !player) return {code: 'player-host'};
    if (host.kind !== 'player' && player) return {code: 'player-behavior'};
    const triggers = document.graph.entrypoints.flatMap(id => document.graph.nodes.filter(node => node.id === id));
    if (!triggers.length) return {code: 'no-trigger'};
    const registry = graphDocumentRegistry(document);
    if (host.kind === 'map' && host.category === 'item') {
        if (!triggers.some(node => node.capabilityId === itemPickupTrigger)) return {code: 'item-pickup'};
    } else if (host.kind !== 'level' && host.kind !== 'player') {
        const entity = host.kind === 'map' ? mapObjectCategoryEntityKinds[host.category] : host.kind === 'enemy' ? 'gtfo.enemy' : 'gtfo.equipment';
        const lock = document.layout.host,
            locked = lock && document.graph.nodes.find(node => node.id === lock.trigger);
        const lockedMeta = locked && registry.getCapability(locked.capabilityId)?.graph;
        const holder =
            isEquipmentHost(host.kind) &&
            lock &&
            isEquipmentHost(lock.kind) &&
            lockedMeta &&
            lock.port !== undefined &&
            graphHolderSubject(lockedMeta)?.id === lock.port;
        for (const node of triggers) {
            const capability = registry.getCapability(node.capabilityId);
            if (capability?.kind !== 'trigger') continue;
            const ports = hostKindPorts(capability, host.kind, entity, host.kind === 'map' ? host.category : undefined);
            const subject = capability.graph && graphHolderSubject(capability.graph);
            if (holder ? !subject : !ports.some(port => !isEquipmentHost(host.kind) || port.id !== subject?.id))
                return {code: 'trigger', node: node.id, capabilityId: node.capabilityId};
        }
    }
    return null;
}
/** 后面什么都没接的触发卡：只作提醒，编译器省略这些入口。 */
export function idleTriggers(document: GraphDocument): ForgeGraphNode[] {
    const registry = graphDocumentRegistry(document);
    return document.graph.entrypoints
        .flatMap(id => document.graph.nodes.filter(node => node.id === id))
        .filter(node => {
            const capability = registry.getCapability(node.capabilityId);
            if (capability?.kind !== 'trigger') return false;
            if (document.nativeHook?.node === node.id) return false;
            const exits = new Set((capability.graph?.outputs ?? []).filter(port => port.type === 'execution').map(port => port.id));
            return !document.graph.edges.some(edge => edge.from.node === node.id && exits.has(edge.from.port));
        });
}
/** 「逐个处理」的每一轮里，某张卡的收件端口接到了和被遍历的列表同一个来源：每一轮都会对整个列表做一次，通常应接「当前目标」。
 *  只作提醒，不阻断：这样接有时是有意的。 */
export interface LoopWholeListUse {
    loop: string;
    node: string;
    port: string;
}
export function loopWholeListUses(document: GraphDocument): LoopWholeListUse[] {
    const registry = graphDocumentRegistry(document),
        uses: LoopWholeListUse[] = [];
    let contracts: ReturnType<typeof resolvedDocumentContracts>;
    try {
        contracts = resolvedDocumentContracts(document, registry);
    } catch {
        return uses;
    }
    const {edges} = document.graph,
        executionOut = (node: string, port: string) => contracts.get(node)?.outputs.find(row => row.id === port)?.type === 'execution';
    for (const loop of document.graph.nodes.filter(node => node.capabilityId === 'forge.control.flow.for_each')) {
        const list = edges.find(edge => edge.to.node === loop.id && edge.to.port === 'candidates')?.from;
        if (!list) continue;
        const body = new Set<string>(),
            queue = edges.filter(edge => edge.from.node === loop.id && edge.from.port === 'body').map(edge => edge.to.node);
        for (let next = queue.pop(); next !== undefined; next = queue.pop()) {
            if (body.has(next) || next === loop.id) continue;
            body.add(next);
            for (const edge of edges) if (edge.from.node === next && executionOut(next, edge.from.port)) queue.push(edge.to.node);
        }
        for (const edge of edges)
            if (
                body.has(edge.to.node) &&
                edge.from.node === list.node &&
                edge.from.port === list.port &&
                contracts.get(edge.to.node)?.inputs.find(row => row.id === edge.to.port)?.type === 'entity'
            )
                uses.push({loop: loop.id, node: edge.to.node, port: edge.to.port});
    }
    return uses;
}
/** 读事件角色的选择卡与它读的事件端口：触发卡有同名输出，或（只限发起者与拥有者）有声明成这个角色的输出，才带得出这个角色
 *  （内核 RuntimeActorRoles 的同一张表）。 */
const actorRoleSelectors: Readonly<Record<string, {role: 'owner' | 'instigator' | 'source' | 'event-target'; port: string; declarable: boolean}>> = {
    'forge.selector.target.owner': {role: 'owner', port: 'owner', declarable: true},
    'forge.selector.target.instigator': {role: 'instigator', port: 'instigator', declarable: true},
    'forge.selector.target.source': {role: 'source', port: 'source', declarable: false},
    'forge.selector.target.event_target': {role: 'event-target', port: 'target', declarable: false}
};
/** 读事件角色的选择卡接在一张（或几张）都带不出这个角色的触发卡后面：游戏里它永远是空的，后面的卡不会生效。
 *  只作提醒，不阻断：空本身是合法结果。 */
export interface AbsentActorRole {
    node: string;
    trigger: string;
    role: 'owner' | 'instigator' | 'source' | 'event-target';
}
export function absentActorRoles(document: GraphDocument): AbsentActorRole[] {
    const registry = graphDocumentRegistry(document),
        {nodes, edges, entrypoints} = document.graph;
    const selectors = nodes.filter(node => Object.hasOwn(actorRoleSelectors, node.capabilityId));
    if (!selectors.length) return [];
    const capabilityOf = new Map(nodes.map(node => [node.id, registry.getCapability(node.capabilityId)]));
    const execution = (edge: ForgeGraphEdge) => capabilityOf.get(edge.from.node)?.graph?.outputs.find(port => port.id === edge.from.port)?.type === 'execution';
    // 每个入口走到的步骤，再加上这些步骤直接或间接读到的卡。
    const reached = entrypoints.map(entry => {
        const found = new Set<string>();
        for (const work = edges.filter(edge => edge.from.node === entry && execution(edge)).map(edge => edge.to.node); work.length; ) {
            const id = work.pop()!;
            if (found.has(id)) continue;
            found.add(id);
            for (const edge of edges) if (edge.from.node === id && execution(edge)) work.push(edge.to.node);
            for (const edge of edges) if (edge.to.node === id && !execution(edge) && edge.from.node !== entry) work.push(edge.from.node);
        }
        return {entry, found};
    });
    const absent: AbsentActorRole[] = [];
    for (const selector of selectors) {
        const {role, port, declarable} = actorRoleSelectors[selector.capabilityId];
        const triggers = reached.filter(row => row.found.has(selector.id)).map(row => row.entry);
        const carries = (trigger: string) =>
            capabilityOf.get(trigger)?.graph?.outputs.some(output => output.id === port || (declarable && output.actorRole === role)) === true;
        if (triggers.length && !triggers.some(carries)) absent.push({node: selector.id, trigger: triggers[0], role});
    }
    return absent;
}
/** 挂不上的原因里要说出的名字：行为、宿主此刻的名字、听不到宿主的那张触发卡（作者起的名字，没起就用卡片自己的
 *  名字）。工程校验把它存进问题的参数，按读者语言再拼成句子。 */
export interface BehaviorHostMisfitParams {
    code: BehaviorHostMisfit['code'];
    behavior: string;
    host: string;
    trigger?: string;
    domain?: ResourceDomain;
}
export function behaviorHostMisfitParams(misfit: BehaviorHostMisfit, document: GraphDocument, host: string): BehaviorHostMisfitParams {
    const params: BehaviorHostMisfitParams = {code: misfit.code, behavior: behaviorDisplayName(document), host};
    if (misfit.code === 'domain') params.domain = misfit.domain;
    if (misfit.code === 'trigger' || misfit.code === 'no-action') {
        const capability = graphDocumentRegistry(document).getCapability(misfit.capabilityId);
        params.trigger = document.layout.nodeNames?.[misfit.node] ?? (capability ? nodeCopy(capability).name : misfit.capabilityId);
    }
    return params;
}
/** 挂不上的原因给玩家读的一句话：挂载弹窗、各编辑器的行为面板、工程校验和导出报的都是这一句。 */
export function behaviorHostMisfitText(params: BehaviorHostMisfitParams, language?: string): string {
    const domain = params.domain ? t('logic.domain.' + params.domain, {}, language) : '';
    return t('logic.hostMisfit.' + params.code, {behavior: params.behavior, host: params.host, trigger: params.trigger ?? '', domain}, language);
}
const terminalCommandPattern = /^[A-Za-z0-9_-]{1,64}$/;
/** 敌人宿主是一份敌人变体，不是原版类型：变体导出时才拿到 `EnemyDataBlock` 的 persistentID
 *  （`enemy/enemy-native-blocks.ts`），所以 ref 是变体的作者身份——草稿 id。 */
const enemyVariantRefPattern = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/;
export function graphHostRefusal(host: Omit<GraphHost, 'trigger'>): string | null {
    if (!graphHostKinds.includes(host.kind)) return 'Unknown host kind';
    if (typeof host.ref !== 'string' || !host.ref) return 'Missing host reference';
    const address = host.kind === 'map' ? parseMapObjectAddress(host.ref) : null;
    if (host.kind === 'map' && !address) return 'Invalid map object address';
    if (address?.category === 'zone') return 'A level zone is not an object a behaviour hangs on';
    // 武器挂在官方装备块上，所以 ref 是游戏编号；敌人挂在作者变体上，所以 ref 是草稿 id。
    if (isEquipmentHost(host.kind) && !/^[1-9][0-9]{0,9}$/.test(host.ref)) return 'Invalid host id';
    if (host.kind === 'enemy' && !enemyVariantRefPattern.test(host.ref)) return 'Invalid enemy variant id';
    if (host.kind === 'player' && host.ref !== playerHostRef) return 'Invalid players host';
    if (host.command !== undefined && (address?.category !== 'terminal' || typeof host.command !== 'string' || !terminalCommandPattern.test(host.command)))
        return 'Invalid terminal command';
    if (host.back !== undefined && (typeof host.back !== 'string' || !host.back.startsWith('/') || host.back.startsWith('//') || host.back.length > 512))
        return 'Invalid host return page';
    return null;
}
/** The locked trigger names a declared host output from `graphHostPorts`; a terminal behaviour
 *  keyed to a command also keeps a trigger that reports the command. */
function readGraphHostTrigger(host: GraphHost, graph: ForgeGraph, registry: ForgeRegistry): void {
    const node = graph.nodes.find(row => row.id === host.trigger),
        capability = node && registry.getCapability(node.capabilityId);
    requireRuntime(capability?.kind === 'trigger', 'Invalid behavior host: the host card is not a trigger');
    const ports = graphHostPorts(capability, host);
    requireRuntime(
        host.port !== undefined && ports.some(port => port.id === host.port),
        'Invalid behavior host: ' + capability.id + ' cannot observe this host through ' + host.port
    );
    if (host.command !== undefined)
        requireRuntime(
            capability.graph?.outputs.some(port => port.id === 'command'),
            'Invalid behavior host: a command behaviour needs the terminal command trigger'
        );
}
/** gate names one trigger option of an entry card; only its probability is a value a mount can fill. */
export interface BehaviorInputTarget {
    node: string;
    kind: 'parameter' | 'input' | 'gate';
    name: string;
    transform?: 'resource-id';
}
export interface BehaviorInputDefinition {
    id: string;
    /** 作者起的名字。没有时这一空来自模板（`template`）：名字是那份模板里同 id 参数的名字，按读者的界面语言显示，文档里不存文字。 */
    label?: string;
    template?: string;
    targets: BehaviorInputTarget[];
    /** Filled with a working default; the mount row keeps it behind its ⓘ. */ advanced?: true;
    /** The kinds of map object this input's picker lists; absent means every kind the card can name. */ accepts?: MapObjectCategory[];
}
export interface GraphDocument {
    format: 'gtfo-forge-behavior';
    schemaVersion: typeof formatVersion;
    id: string;
    name: string;
    /** Empty means the author has not named it; the source supplies the displayed default. */
    nameSource?: BehaviorNameSource;
    /** Editable additions at a referenced native stage; the base action stays in the game. */
    nativeHook?: NativeEquipmentHook;
    graph: ForgeGraph;
    /** Imported metadata is a local authoring snapshot, never server approval. */
    manifest: ForgeEngineManifest | null;
    /** Version-locked authoring definitions without executable bindings. Optional in earlier saved drafts. */
    contracts?: ForgeRegistrySeed;
    /** One value supplied at each mount can fill several authored card fields. */
    inputs?: BehaviorInputDefinition[];
    limits: ForgeEngineBudget;
    layout: {
        nodes: Record<string, GraphPosition>;
        notes: string;
        groups?: GraphGroup[];
        nodeNames?: Record<string, string>;
        /** Bend points a wire passes through, keyed by `graphEdgeKey`; a wire that is gone takes its points with it. */
        reroutes?: Record<string, GraphPosition[]>;
        host?: GraphHost;
    };
    /** 社区作品导入成个人副本时记下的来源发布版本与署名，不进内容哈希；房间、地图、武器、敌人用同一种来源标记。 */
    origin?: WorkOrigin;
    /** 这份行为用到的模块内容：插入时复制进来，相同内容只存一份，嵌套模块拍平在同一张表里，此后和原模块无关。 */
    modules?: GraphDocument[];
    /** 这份行为选用的音频（I-PACK「自定义音频」）：选用时从作者音频库复制进来，卡片以 `{id, revision}` 引用其中一段。 */
    audio?: CustomSound[];
    /** 上一次单独导出或发布用到的号（`WorkContentIds`）；不进内容哈希，不随包发出。 */
    contentIds?: WorkContentIds;
}
export const graphDocumentMaxBytes = 8 * 1024 * 1024;
const graphBudgetKeys = ['maxEventsPerTick', 'maxCommandsPerTick', 'maxQueuedEvents', 'maxCausalDepth'] as const;
function withoutInput(node: ForgeGraphNode, port: string): ForgeGraphNode {
    if (!node.inputs || !Object.hasOwn(node.inputs, port)) return node;
    const {inputs, ...rest} = node,
        kept = {...inputs};
    delete kept[port];
    return Object.keys(kept).length ? {...rest, inputs: kept} : rest;
}
/** The same edge identity the canvas and the history use, written once. */
export function graphEdgeKey(edge: ForgeGraphEdge): string {
    return JSON.stringify([edge.from.node, edge.from.port, edge.to.node, edge.to.port]);
}
export const graphRerouteBudget = 32;
function readGraphPosition(position: unknown, what: string): GraphPosition {
    runtimeFields(position, ['x', 'y'], what);
    const x = position.x,
        y = position.y;
    requireRuntime(isFiniteNumber(x) && Math.abs(x) <= 100000 && isFiniteNumber(y) && Math.abs(y) <= 100000, 'Invalid graph position: ' + what);
    return {x, y};
}
/** A behavior without cards as its file holds it; needs no loaded data, so a command can show it as an example. */
export function blankGraphDocument(id: string, domain: ResourceDomain = 'logic') {
    return {
        format: 'gtfo-forge-behavior',
        schemaVersion: formatVersion,
        id,
        name: '',
        graph: {schemaVersion: formatVersion, domain, authority: 'host', nodes: [], edges: [], entrypoints: []},
        manifest: null,
        limits: Object.fromEntries(graphBudgetKeys.map(key => [key, forgeEngineLimits[key]])),
        layout: {nodes: {}, notes: ''}
    };
}
export const createGraphDocument = (id: string, domain: ResourceDomain = 'logic'): GraphDocument => readGraphDocument(blankGraphDocument(id, domain));
const validatedDocumentSeeds = new WeakMap<object, ReturnType<typeof logicPrimitiveSeed>>();
/** 引用方节点用的能力前缀；后面跟模块文档 id 的 slug。 */
const behaviorModuleUsePrefix = 'forge.module.use_';
export function behaviorModuleCapabilityId(documentId: string): string {
    const slug =
        documentId
            .toLowerCase()
            .replace(/[^a-z0-9_]+/g, '_')
            .replace(/^_+|_+$/g, '') || 'module';
    return behaviorModuleUsePrefix + slug.slice(0, 180);
}
export function isBehaviorModuleCapability(capabilityId: string): boolean {
    return capabilityId.startsWith(behaviorModuleUsePrefix) && capabilityId.length > behaviorModuleUsePrefix.length;
}
function readDocumentModules(input: unknown): GraphDocument[] {
    requireRuntime(Array.isArray(input), 'Behavior modules must be an array');
    const ids = new Set<string>();
    return input.map(row => {
        const module = readGraphDocument(row);
        requireRuntime(!module.modules, 'A stored module cannot hold its own module table: ' + module.id);
        requireRuntime(!ids.has(behaviorModuleCapabilityId(module.id)), 'Duplicate stored module: ' + module.id);
        ids.add(behaviorModuleCapabilityId(module.id));
        return module;
    });
}
/** 模块表只留图里（含嵌套）还用得到的那些。 */
export function pruneGraphModules(document: GraphDocument): GraphDocument {
    const table = new Map((document.modules ?? []).map(row => [behaviorModuleCapabilityId(row.id), row])),
        kept = new Map<string, GraphDocument>();
    const visit = (graph: GraphDocument['graph']) => {
        for (const node of graph.nodes) {
            const row = table.get(node.capabilityId);
            if (row && !kept.has(node.capabilityId)) {
                kept.set(node.capabilityId, row);
                visit(row.graph);
            }
        }
    };
    visit(document.graph);
    const next = structuredClone(document);
    if (kept.size) next.modules = [...kept.values()];
    else delete next.modules;
    return next;
}
/** The longest name a behavior file keeps; the name field and the rename command take the same. */
export const behaviorNameLimit = 512;
export function readGraphDocument(input: unknown): GraphDocument {
    if (isImmutableForgeJson(input) && validatedDocumentSeeds.get(input as object) === logicPrimitiveSeed()) {
        // Keep this reader's editable result contract. Only the already validated,
        // immutable manifest is shared; graph/layout/input edits remain isolated.
        const source = input as GraphDocument,
            document = structuredClone({...source, manifest: null}) as GraphDocument;
        document.manifest = source.manifest;
        validatedDocumentSeeds.set(document, logicPrimitiveSeed());
        return document;
    }
    assertForgeJson(input, 'behavior');
    requireRuntime(new TextEncoder().encode(JSON.stringify(input)).byteLength <= graphDocumentMaxBytes, 'Behavior document size budget exceeded');
    runtimeFields(input, ['format', 'schemaVersion', 'id', 'name', 'graph', 'manifest', 'limits', 'layout'], 'behavior', [
        'contracts',
        'origin',
        'audio',
        'inputs',
        'nameSource',
        'nativeHook',
        'modules',
        'contentIds'
    ]);
    requireRuntime(input.format === 'gtfo-forge-behavior' && input.schemaVersion === formatVersion, 'Unsupported behavior document format');
    runtimeText(input.id, 'behavior.id');
    requireRuntime(
        typeof input.name === 'string' && (input.name === '' || input.name.trim().length > 0) && input.name.length <= behaviorNameLimit,
        'Invalid behavior name'
    );
    const nameSource = input.nameSource === undefined ? undefined : readBehaviorNameSource(input.nameSource);
    const graph = readForgeGraph(input.graph);
    const manifest = input.manifest === null ? null : validateForgeEngineManifest(input.manifest);
    runtimeBudget(input.limits, manifest?.limits ?? forgeEngineLimits);
    runtimeFields(input.layout, ['nodes', 'notes'], 'behavior.layout', ['groups', 'nodeNames', 'reroutes', 'host']);
    requireRuntime(typeof input.layout.notes === 'string' && input.layout.notes.length <= 32768, 'Behavior notes budget exceeded');
    const positions = input.layout.nodes;
    requireRuntime(isRecord(positions), 'Invalid behavior layout');
    const ids = new Set(graph.nodes.map(node => node.id));
    let nodeNames: Record<string, string> | undefined;
    if (input.layout.nodeNames !== undefined) {
        requireRuntime(isRecord(input.layout.nodeNames), 'Invalid node names');
        nodeNames = {};
        for (const [id, name] of Object.entries(input.layout.nodeNames)) {
            requireRuntime(ids.has(id), 'Node name refers to missing node: ' + id);
            requireRuntime(typeof name === 'string' && !!name.trim(), 'Invalid node name: ' + id);
            nodeNames[id] = name;
        }
    }
    const nodePositions: Record<string, GraphPosition> = {};
    for (const [id, position] of Object.entries(positions)) {
        requireRuntime(ids.has(id), 'Layout refers to missing node: ' + id);
        nodePositions[id] = readGraphPosition(position, id);
    }
    // Bend points belong to their wire: every edit that drops a wire drops them here, in the one reader all edits end in.
    let reroutes: Record<string, GraphPosition[]> | undefined;
    if (input.layout.reroutes !== undefined) {
        const raw = input.layout.reroutes;
        requireRuntime(isRecord(raw), 'Invalid wire bend points');
        const edges = new Set(graph.edges.map(graphEdgeKey));
        reroutes = {};
        for (const [key, points] of Object.entries(raw)) {
            requireRuntime(Array.isArray(points) && points.length > 0 && points.length <= graphRerouteBudget, 'Invalid wire bend points: ' + key);
            const parsed = points.map(point => readGraphPosition(point, key));
            if (edges.has(key)) reroutes[key] = parsed;
        }
    }
    let parsedGroups: GraphGroup[] | undefined;
    if (input.layout.groups !== undefined) {
        requireRuntime(Array.isArray(input.layout.groups) && input.layout.groups.length <= 256, 'Graph group budget exceeded');
        const groups = new Set<string>(),
            grouped = new Set<string>();
        parsedGroups = [];
        for (const group of input.layout.groups) {
            runtimeFields(group, ['id', 'label', 'nodes'], 'graph group');
            runtimeText(group.id, 'graph group id');
            requireRuntime(!groups.has(group.id), 'Duplicate graph group');
            groups.add(group.id);
            requireRuntime(typeof group.label === 'string' && !!group.label.trim(), 'Invalid graph group label');
            runtimeStrings(group.nodes, 'graph group nodes');
            requireRuntime(group.nodes.length > 0, 'Empty graph group');
            for (const id of group.nodes) {
                requireRuntime(ids.has(id) && !grouped.has(id), 'Missing or multiply grouped node: ' + id);
                grouped.add(id);
            }
            parsedGroups.push({id: group.id, label: group.label, nodes: [...group.nodes]});
        }
    }
    let parsedHost: GraphHost | undefined;
    if (input.layout.host !== undefined) {
        const host = input.layout.host;
        runtimeFields(host, ['kind', 'ref', 'trigger'], 'behavior.layout.host', ['port', 'command', 'back']);
        requireRuntime((graphHostKinds as readonly unknown[]).includes(host.kind), 'Invalid behavior host: Unknown host kind');
        requireRuntime(typeof host.ref === 'string' && typeof host.trigger === 'string', 'Invalid behavior host fields');
        requireRuntime(host.port === undefined || typeof host.port === 'string', 'Invalid behavior host: Invalid host port');
        requireRuntime(host.command === undefined || typeof host.command === 'string', 'Invalid behavior host: Invalid host command');
        requireRuntime(host.back === undefined || typeof host.back === 'string', 'Invalid behavior host: Invalid host return page');
        const port = typeof host.port === 'string' ? host.port : undefined;
        const command = typeof host.command === 'string' ? host.command : undefined;
        const back = typeof host.back === 'string' ? host.back : undefined;
        parsedHost = {
            kind: host.kind as GraphHost['kind'],
            ref: host.ref,
            trigger: host.trigger,
            ...(port === undefined ? {} : {port}),
            ...(command === undefined ? {} : {command}),
            ...(back === undefined ? {} : {back})
        };
        const refusal = graphHostRefusal(parsedHost);
        requireRuntime(!refusal, 'Invalid behavior host: ' + refusal);
        requireRuntime(graph.entrypoints.includes(parsedHost.trigger), 'Behavior host trigger is missing: ' + parsedHost.trigger);
    }
    const contracts = input.contracts === undefined ? undefined : readForgeRegistrySeed(input.contracts);
    const origin = input.origin === undefined ? undefined : workOriginSchema.parse(input.origin);
    const audio = input.audio === undefined ? undefined : readCustomSounds(input.audio);
    const modules = input.modules === undefined ? undefined : readDocumentModules(input.modules);
    requireRuntime(input.contentIds === undefined || isWorkContentIds(input.contentIds), 'Invalid behavior content numbers');
    const contentIds = input.contentIds as WorkContentIds | undefined;
    const layout: GraphDocument['layout'] = {
        nodes: nodePositions,
        notes: input.layout.notes,
        ...(parsedGroups ? {groups: parsedGroups} : {}),
        ...(nodeNames ? {nodeNames} : {}),
        ...(reroutes && Object.keys(reroutes).length ? {reroutes} : {}),
        ...(parsedHost ? {host: parsedHost} : {})
    };
    const document: GraphDocument = {
        format: 'gtfo-forge-behavior',
        schemaVersion: formatVersion,
        id: input.id,
        name: input.name,
        graph,
        manifest,
        limits: structuredClone(input.limits),
        layout,
        ...(nameSource ? {nameSource} : {}),
        ...(contracts ? {contracts} : {}),
        ...(origin ? {origin} : {}),
        ...(audio?.length ? {audio} : {}),
        // A module copied from a behavior work does not bring that work's numbers along.
        ...(modules?.length ? {modules: modules.map(({contentIds: _contentIds, ...row}) => row)} : {}),
        ...(contentIds && Object.keys(contentIds).length ? {contentIds: {...contentIds}} : {})
    };
    const registry = graphDocumentRegistry(document);
    if (document.layout.host) readGraphHostTrigger(document.layout.host, document.graph, registry);
    // Current author audio references require explicit picker provenance. An unfinished card may
    // omit the clip entirely; opening it does not require a network or library lookup.
    const resolved = resolvedDocumentContracts(document, registry);
    for (const [index, node] of graph.nodes.entries()) {
        const contract = resolved.get(node.id);
        for (const port of contract?.inputs ?? []) {
            const value = node.inputs?.[port.id];
            if (port.resourceKind === 'audio' && value !== undefined) validatePortLiteral(value, port, `graph.nodes[${index}].inputs.${port.id}`, contract);
        }
    }
    document.graph.domain = inferredGraphDomain(document);
    document.graph.authority = inferredGraphAuthority(document);
    for (const node of document.graph.nodes) {
        const meta = registry.getCapability(node.capabilityId)?.graph;
        if (meta && (normalizePortGroups(meta).length || node.promotions?.length)) resolveGraphContract(meta, node.parameters, node.promotions);
    }
    if (input.inputs !== undefined) {
        requireRuntime(Array.isArray(input.inputs) && input.inputs.length <= 64, 'Invalid behavior inputs');
        const ids = new Set<string>(),
            targets = new Set<string>();
        document.inputs = input.inputs.map((row, index) => {
            const at = 'behavior.inputs[' + index + ']';
            runtimeFields(row, ['id', 'targets'], at, ['label', 'template', 'advanced', 'accepts']);
            requireRuntime(row.advanced === undefined || row.advanced === true, 'Invalid behavior input advanced flag: ' + at);
            requireRuntime(
                row.accepts === undefined ||
                    (Array.isArray(row.accepts) &&
                        row.accepts.length > 0 &&
                        row.accepts.every(kind => (mapObjectCategories as readonly unknown[]).includes(kind))),
                'Invalid behavior input accepts: ' + at
            );
            requireRuntime(typeof row.id === 'string' && /^[A-Za-z][A-Za-z0-9_-]{0,127}$/.test(row.id) && !ids.has(row.id), 'Invalid behavior input id: ' + at);
            ids.add(row.id);
            requireRuntime(
                row.template === undefined
                    ? typeof row.label === 'string' && !!row.label.trim()
                    : row.label === undefined && typeof row.template === 'string' && !!row.template && row.template.length <= 128,
                'Invalid behavior input label: ' + at
            );
            requireRuntime(Array.isArray(row.targets) && row.targets.length > 0 && row.targets.length <= 64, 'Invalid behavior input targets: ' + at);
            const parsed: BehaviorInputTarget[] = row.targets.map(target => {
                runtimeFields(target, ['node', 'kind', 'name'], at + '.target', ['transform']);
                requireRuntime(
                    typeof target.node === 'string' &&
                        typeof target.name === 'string' &&
                        /^[a-z][a-z0-9_]*$/.test(target.name) &&
                        (target.kind === 'parameter' || target.kind === 'input' || target.kind === 'gate'),
                    'Invalid behavior input target: ' + at
                );
                requireRuntime(target.transform === undefined || target.transform === 'resource-id', 'Invalid behavior input transform: ' + at);
                const key = JSON.stringify([target.node, target.kind, target.name]);
                requireRuntime(!targets.has(key), 'Duplicate behavior input target: ' + key);
                targets.add(key);
                requireRuntime(
                    document.graph.nodes.some(node => node.id === target.node),
                    'Behavior input targets a missing card: ' + key
                );
                return {node: target.node, kind: target.kind, name: target.name, ...(target.transform ? {transform: target.transform} : {})};
            });
            requireRuntime(!parsed[0].transform, 'The first behavior input target must hold the authored value: ' + row.id);
            // A field the card no longer has stays in the document as written; the check names it (`staleBehaviorInputTargets`).
            const live = parsed.filter(target => behaviorInputTargetAvailable(document, target));
            requireRuntime(
                live.every(target => compatibleBehaviorInputTargets(document, live[0]!, target)),
                'Behavior input targets have incompatible field types: ' + row.id
            );
            const first = live.length ? behaviorInputTargetValue(document, live[0]!) : undefined;
            requireRuntime(
                live.every(
                    target =>
                        canonicalProjectionJson(behaviorInputTargetValue(document, target)) === canonicalProjectionJson(behaviorInputStoredValue(first, target))
                ),
                'Behavior input targets have different values: ' + row.id
            );
            return {
                id: row.id,
                ...(row.template === undefined ? {label: row.label as string} : {template: row.template as string}),
                targets: parsed,
                ...(row.advanced ? {advanced: true as const} : {}),
                ...(row.accepts ? {accepts: [...row.accepts] as MapObjectCategory[]} : {})
            };
        });
    }
    if (input.nativeHook !== undefined) {
        document.nativeHook = readNativeEquipmentHook(input.nativeHook, document.graph);
        requireRuntime(!behaviorHostMisfit(document, {kind: nativeEquipmentFlows[document.nativeHook.id].domain}), nativeEquipmentFlowProblem());
    }
    validatedDocumentSeeds.set(document, logicPrimitiveSeed());
    return document;
}
export function parseGraphDocument(text: string): GraphDocument {
    requireRuntime(new TextEncoder().encode(text).byteLength <= graphDocumentMaxBytes, 'Behavior document size budget exceeded');
    return readGraphDocument(JSON.parse(text));
}
/** Whether the card a behavior input fills still has that field as an input can fill it. A card whose contract changed after the
 *  work was saved may not: the reader keeps the target as written and the check reports it, so one stale field never makes the
 *  whole work unreadable. */
function behaviorInputTargetAvailable(document: GraphDocument, target: BehaviorInputTarget): boolean {
    const node = document.graph.nodes.find(row => row.id === target.node),
        capability = node && graphDocumentRegistry(document).getCapability(node.capabilityId),
        meta = capability?.graph;
    if (!node || !meta) return false;
    if (target.kind === 'parameter') return meta.parameters.some(parameter => parameter.id === target.name) && !node.promotions?.includes(target.name);
    if (target.kind === 'gate') return target.name === 'probability' && capability.kind === 'trigger';
    let port: GraphPort | undefined;
    try {
        port = resolveGraphContract(meta, node.parameters, node.promotions).inputs.find(row => row.id === target.name);
    } catch {
        return false;
    }
    return (
        !!port &&
        (portAcceptsLiteral(port) || (port.type === 'resource' && portCardinality(port) === 'one')) &&
        !document.graph.edges.some(edge => edge.to.node === node.id && edge.to.port === target.name)
    );
}
/** A behavior-input target naming a field its card no longer offers, as an issue on that card's field at the target's own path. */
export function staleBehaviorInputIssues(document: GraphDocument): ForgeGraphIssue[] {
    return (document.inputs ?? []).flatMap((input, index) =>
        input.targets.flatMap((target, at): ForgeGraphIssue[] => {
            if (behaviorInputTargetAvailable(document, target)) return [];
            const path = `behavior.inputs[${index}].targets[${at}]`,
                diagnostic = `Behavior input targets an unavailable card field: ${input.id} -> ${target.node}.${target.name}`;
            if (target.kind === 'parameter')
                return [{code: forgeGraphIssueCodes.parameterUnknown, path, node: target.node, parameter: target.name, params: {}, diagnostic}];
            if (target.kind === 'gate') return [{code: forgeGraphIssueCodes.optionShape, path, node: target.node, params: {block: 'gate'}, diagnostic}];
            return [{code: forgeGraphIssueCodes.inputUnknown, path, node: target.node, port: {side: 'inputs', id: target.name}, params: {}, diagnostic}];
        })
    );
}
const staleTargetPath = /^behavior\.inputs\[(\d+)\]\.targets\[(\d+)\]$/;
/** A choice its parameter no longer offers: an enum value outside the card's current members. */
function staleOption(document: GraphDocument, issue: Pick<ForgeGraphIssue, 'code' | 'node' | 'parameter'>): boolean {
    if (issue.code !== forgeGraphIssueCodes.parameterInvalid || !issue.parameter) return false;
    const node = document.graph.nodes.find(row => row.id === issue.node),
        parameter =
            node &&
            graphDocumentRegistry(document)
                .getCapability(node.capabilityId)
                ?.graph?.parameters.find(row => row.id === issue.parameter),
        value = node?.parameters[issue.parameter];
    return parameter?.type === 'enum' && typeof value === 'string' && !enumMembersOf(parameter).includes(value);
}
/** What one check issue says is out of date: a field, wire end, promoted parameter or choice the card's current definition no
 *  longer has (the work was saved before the card changed). Null for every other issue. */
export function staleGraphItem(document: GraphDocument, issue: ForgeGraphIssue): 'field' | 'option' | null {
    const target = staleTargetPath.exec(issue.path);
    if (target) return document.inputs?.[Number(target[1])]?.targets[Number(target[2])] ? 'field' : null;
    if (issue.code === forgeGraphIssueCodes.edgePort) return staleEdgeIndex(document, issue) >= 0 ? 'field' : null;
    if (!document.graph.nodes.some(row => row.id === issue.node)) return null;
    if (
        issue.code === forgeGraphIssueCodes.inputUnknown ||
        issue.code === forgeGraphIssueCodes.parameterUnknown ||
        issue.code === forgeGraphIssueCodes.parameterPromotion
    )
        return 'field';
    return staleOption(document, issue) ? 'option' : null;
}
/** The wire whose end `issue` names, found by its end rather than by index: the check may have read an expanded copy of the graph. */
const staleEdgeIndex = (document: GraphDocument, issue: ForgeGraphIssue) =>
    document.graph.edges.findIndex(edge => {
        const end = issue.port?.side === 'outputs' ? edge.from : edge.to;
        return end.node === issue.node && end.port === issue.port?.id;
    });
/** Removes the one out-of-date item `issue` names, in place on an editor draft; nothing else in the work changes. An exposed input
 *  left with no field goes with its last target. */
export function removeStaleGraphItem(document: GraphDocument, issue: ForgeGraphIssue): void {
    const at = staleTargetPath.exec(issue.path),
        target = at && document.inputs?.[Number(at[1])]?.targets[Number(at[2])];
    if (at) {
        if (!target) return;
        const inputs = removeBehaviorInputTarget(document, target).inputs;
        if (inputs) document.inputs = inputs;
        else delete document.inputs;
        return;
    }
    if (issue.code === forgeGraphIssueCodes.edgePort) {
        const index = staleEdgeIndex(document, issue);
        if (index >= 0) document.graph.edges = document.graph.edges.filter((_edge, at) => at !== index);
        return;
    }
    const node = document.graph.nodes.find(row => row.id === issue.node);
    if (!node) return;
    if (issue.code === forgeGraphIssueCodes.inputUnknown && issue.port && node.inputs) {
        delete node.inputs[issue.port.id];
        if (!Object.keys(node.inputs).length) delete node.inputs;
    } else if (issue.code === forgeGraphIssueCodes.parameterPromotion && node.promotions) {
        node.promotions = node.promotions.filter(id => id !== issue.parameter);
        if (!node.promotions.length) delete node.promotions;
    } else if (issue.parameter && (issue.code === forgeGraphIssueCodes.parameterUnknown || staleOption(document, issue)))
        delete node.parameters[issue.parameter];
}
export function behaviorInputTargetValue(document: GraphDocument, target: BehaviorInputTarget): JsonValue | undefined {
    const node = document.graph.nodes.find(row => row.id === target.node);
    return target.kind === 'parameter' ? node?.parameters[target.name] : target.kind === 'gate' ? node?.gate?.probability : node?.inputs?.[target.name];
}
/** The one trigger option a mount can fill: the entry's chance, a number above 0 up to 1. */
export const behaviorGateProbabilityField: GraphParameter = {
    id: 'probability',
    type: 'number',
    role: 'structural',
    required: true,
    minimum: 0,
    maximum: 1,
    unit: 'ratio_0_1'
};
/** Match the complete authored value contract before one mount value may fill both fields. */
function behaviorInputShape(document: GraphDocument, target: BehaviorInputTarget): string | null {
    const node = document.graph.nodes.find(row => row.id === target.node),
        meta = node && graphDocumentRegistry(document).getCapability(node.capabilityId)?.graph;
    if (!node || !meta) return null;
    if (target.kind === 'gate') return target.name === 'probability' ? JSON.stringify({type: 'gate-probability'}) : null;
    const resolved = resolveGraphContract(meta, node.parameters, node.promotions);
    if (target.kind === 'parameter') {
        const field = resolved.parameters.find(row => row.id === target.name);
        if (!field) return null;
        return JSON.stringify({
            type: field.type === 'recipient-policy' ? 'policy' : field.type === 'resource' ? 'resource-parameter' : field.type,
            cardinality: 'one',
            resourceKind: field.resourceKind,
            schema: field.schema,
            unit: field.unit,
            minimum: field.minimum,
            maximum: field.maximum,
            members: field.type === 'enum' ? enumMembersOf(field) : undefined
        });
    }
    const field = resolved.inputs.find(row => row.id === target.name);
    if (!field || !(portAcceptsLiteral(field) || (field.type === 'resource' && portCardinality(field) === 'one'))) return null;
    return JSON.stringify({
        type: field.type === 'resource' ? 'resource-port' : field.type,
        cardinality: portCardinality(field),
        resourceKind: field.resourceKind,
        schema: field.schema,
        unit: field.unit,
        minimum: field.minimum,
        members: field.type === 'enum' ? portLiteralMembers(field, resolved) : undefined
    });
}
export function compatibleBehaviorInputTargets(document: GraphDocument, source: BehaviorInputTarget, target: BehaviorInputTarget): boolean {
    if (target.transform === 'resource-id') {
        const left = behaviorInputShape(document, source),
            right = behaviorInputShape(document, target);
        if (source.transform || !left || !right) return false;
        const from = JSON.parse(left),
            to = JSON.parse(right);
        return from.type === 'resource-port' && to.type === 'resource-parameter' && from.resourceKind === to.resourceKind;
    }
    const left = behaviorInputShape(document, source);
    return left !== null && left === behaviorInputShape(document, target);
}
function behaviorInputStoredValue(value: JsonValue | undefined, target: BehaviorInputTarget): JsonValue | undefined {
    if (value === undefined) return undefined;
    if (target.transform === 'resource-id') {
        requireRuntime(isRecord(value) && typeof value.id === 'string', 'A resource input must name a resource');
        return (value as {id: string}).id;
    }
    return value;
}
/** In-place on an editor draft: all fields exposed as one input keep the same authored default. */
export function writeBehaviorInputValue(document: GraphDocument, target: BehaviorInputTarget, value: JsonValue | undefined): void {
    const input = document.inputs?.find(row => row.targets.some(item => item.node === target.node && item.kind === target.kind && item.name === target.name));
    const changed = (input?.targets ?? [target]).map(item => ({
        item,
        node: document.graph.nodes.find(row => row.id === item.node),
        stored: behaviorInputStoredValue(value, item)
    }));
    for (const {item, node, stored} of changed) {
        requireRuntime(node, 'Behavior input targets a missing card: ' + item.node);
        if (item.kind === 'parameter') {
            const values = {...node.parameters};
            if (stored === undefined) delete values[item.name];
            else values[item.name] = structuredClone(stored);
            node.parameters = values;
        } else if (item.kind === 'gate') {
            const gate: Record<string, JsonValue> = {...(node.gate as Record<string, JsonValue> | undefined)};
            if (stored === undefined) delete gate[item.name];
            else gate[item.name] = structuredClone(stored);
            const compacted = compactGate(gate as GraphGate);
            if (compacted) node.gate = compacted;
            else delete node.gate;
        } else {
            const values = {...node.inputs};
            if (stored === undefined) delete values[item.name];
            else values[item.name] = structuredClone(stored);
            node.inputs = values;
        }
    }
}
/** Expose a card field as one reusable mount input, or join an existing input. */
export function exposeBehaviorInput(document: GraphDocument, target: BehaviorInputTarget, inputId?: string, label?: string): GraphDocument {
    const next = readGraphDocument(document);
    requireRuntime(compatibleBehaviorInputTargets(next, target, target), 'Card field cannot be a behavior input');
    requireRuntime(
        !next.inputs?.some(row => row.targets.some(item => item.node === target.node && item.kind === target.kind && item.name === target.name)),
        'Card field is already an input'
    );
    const existing = inputId ? next.inputs?.find(row => row.id === inputId) : undefined;
    requireRuntime(!inputId || existing, 'Unknown behavior input: ' + inputId);
    if (existing) {
        requireRuntime(compatibleBehaviorInputTargets(next, existing.targets[0], target), 'Behavior input fields have incompatible types');
        writeBehaviorInputValue(next, target, behaviorInputTargetValue(next, existing.targets[0]));
        existing.targets.push({...target});
    } else {
        next.inputs = [
            ...(next.inputs ?? []),
            {id: 'Input_' + crypto.randomUUID().replaceAll('-', ''), label: label?.trim() || behaviorInputTargetLabel(next, target), targets: [{...target}]}
        ];
    }
    return readGraphDocument(next);
}
/** 作者给一个空改名：存作者的这句话，不再跟着模板的名字。 */
export function renameBehaviorInput(document: GraphDocument, inputId: string, label: string): GraphDocument {
    return {
        ...document,
        inputs: document.inputs?.map(row => {
            if (row.id !== inputId) return row;
            const {template: _source, ...named} = row;
            return {...named, label};
        })
    };
}
/** The name the card field already shows, for an input the author did not name. */
function behaviorInputTargetLabel(document: GraphDocument, target: BehaviorInputTarget): string {
    const node = document.graph.nodes.find(row => row.id === target.node);
    if (node && target.kind === 'parameter') return nodeParameterLabel(node.capabilityId, target.name);
    const meta = node && target.kind === 'input' ? graphDocumentRegistry(document).getCapability(node.capabilityId)?.graph : undefined;
    const port = meta && resolveGraphContract(meta, node!.parameters, node!.promotions).inputs.find(row => row.id === target.name);
    return port ? nodePortLabel(port, node!.capabilityId) : nodeTerm('parameter', target.name);
}
export function removeBehaviorInputTarget(document: GraphDocument, target: BehaviorInputTarget): GraphDocument {
    const next = readGraphDocument(document);
    next.inputs = next.inputs
        ?.map(row => ({...row, targets: row.targets.filter(item => item.node !== target.node || item.kind !== target.kind || item.name !== target.name)}))
        .filter(row => row.targets.length);
    if (!next.inputs?.length) delete next.inputs;
    return readGraphDocument(next);
}
/** The date the release set currently runs is the default owner of every document's capability
 *  status, so an author never has to import a manifest by hand to see what a card can do. An
 *  imported manifest stays an overlay: it replaces the runtime registrations, while the catalog
 *  keeps supplying the rows and the authoring shape. */
export function graphDocumentManifest(document: GraphDocument): ForgeEngineManifest {
    return document.manifest ?? forgeEngineManifest();
}
/** Reports runtime/authoring drift without changing Primitive semantics. Authoring ports
 * remain canonical; mismatched runtime registrations and stale explicit snapshots block
 * playable export while the document remains available for repair. */
// The contract version and the Primitive seed are module constants, so the result is decided by the document's own contract rows
// and its manifest. Frozen snapshots of both (a committed document shares its unchanged contracts) key the cache by identity; a
// mutable one is compared afresh. A frozen row's semantics text is likewise written once.
const noContracts = {};
const divergenceCache = new WeakMap<object, WeakMap<ForgeEngineManifest, ReadonlySet<string>>>();
const rowSemantics = new WeakMap<CapabilityDefinition, string>(),
    kernelSemantics = new WeakMap<CapabilityDefinition, string>();
function cachedSemantics(cache: WeakMap<CapabilityDefinition, string>, row: CapabilityDefinition, contract: () => CapabilityDefinition): string {
    let text = cache.get(row);
    if (text === undefined) {
        const projected = contract();
        text = canonicalProjectionJson({kind: projected.kind, graph: projected.graph ?? null});
        if (isImmutableForgeJson(row)) cache.set(row, text);
    }
    return text;
}
const semantics = (row: CapabilityDefinition) => cachedSemantics(rowSemantics, row, () => row);
export function graphDocumentDivergences(document: GraphDocument): ReadonlySet<string> {
    const manifest = graphDocumentManifest(document),
        contracts = document.contracts;
    const cacheable = (contracts === undefined || isImmutableForgeJson(contracts)) && (manifest === forgeEngineManifest() || isImmutableForgeJson(manifest));
    const byManifest = cacheable ? divergenceCache.get(contracts ?? noContracts) : undefined,
        cached = byManifest?.get(manifest);
    if (cached) return new Set(cached);
    const expected = mergeAuthoringContracts(contracts),
        byId = new Map(expected.capabilities.map(c => [c.id, c]));
    const divergences = new Set(
        manifest.registry.capabilities.flatMap(runtime => {
            const authoring = byId.get(runtime.id);
            // A variable read/write registers its kernel form, without the authoring-only declaration wire.
            return authoring && cachedSemantics(kernelSemantics, authoring, () => kernelRuntimeContract(authoring)) !== semantics(runtime) ? [runtime.id] : [];
        })
    );
    // Explicit saved contracts are not a way to override the current canonical semantics.
    // Preserve the document for repair; report drift rather than silently changing its nodes.
    for (const row of contracts?.capabilities ?? []) {
        const canonical = logicPrimitiveVersion(row.id, logicContractVersion);
        if (canonical && semantics(canonical) !== semantics(row)) divergences.add(row.id);
    }
    if (cacheable) {
        const key = contracts ?? noContracts,
            rows = divergenceCache.get(key) ?? new WeakMap<ForgeEngineManifest, ReadonlySet<string>>();
        rows.set(manifest, new Set(divergences));
        divergenceCache.set(key, rows);
    }
    return divergences;
}
/** 锁进文档的作者契约只写它自己多出来的行（模块边界接口、机制图行）；节点库是加载路径上的默认
 *  注册状态，一份只锁边界接口的模块文档因此不必把整份词表抄进自己的字节里。 */
function mergeAuthoringContracts(explicit: ForgeRegistrySeed | undefined): ForgeRegistrySeed {
    if (!explicit) return logicPrimitiveSeed();
    const seed = logicPrimitiveSeed(),
        providers = new Map(seed.providers.map(row => [row.id, row])),
        capabilities = new Map(seed.capabilities.map(row => [row.id, row]));
    for (const row of explicit.providers) providers.set(row.id, row);
    for (const row of explicit.capabilities) capabilities.set(row.id, row);
    // A locked contract may add rows, never runtime registrations; the seed's own bindings travel
    // through so `graphDocumentRegistry` refuses them instead of dropping them silently.
    return {providers: [...providers.values()], capabilities: [...capabilities.values()], bindings: explicit.bindings};
}
/** Documents with no added contracts share the immutable release/catalog projection. Derived
 *  documents retain their own projection, sharing the validated rows they did not change. */
const baseRegistries = new WeakMap<ForgeEngineManifest['registry'], ForgeRegistry>();
const contractRegistries = new WeakMap<ForgeRegistrySeed, {runtime: ForgeEngineManifest['registry']; registry: ForgeRegistry}>();
const documentRegistries = new WeakMap<
    GraphDocument,
    {contracts: ForgeRegistrySeed | undefined; runtime: ForgeEngineManifest['registry']; registry: ForgeRegistry}
>();
export function graphDocumentRegistry(document: GraphDocument): ForgeRegistry {
    const runtime = graphDocumentManifest(document).registry,
        cached = documentRegistries.get(document);
    if (cached && cached.contracts === document.contracts && cached.runtime === runtime) return cached.registry;
    const shared = document.contracts === undefined && isImmutableForgeJson(runtime),
        base = shared ? baseRegistries.get(runtime) : undefined;
    if (base) return base;
    // An edit that left the added contracts alone keeps that very object (a committed document shares unchanged
    // branches), so the next version of the document gets the same registry and its cards' checks stay cached.
    const locked = document.contracts !== undefined && isImmutableForgeJson(document.contracts) && isImmutableForgeJson(runtime);
    const kept = locked ? contractRegistries.get(document.contracts!) : undefined;
    if (kept?.runtime === runtime) {
        documentRegistries.set(document, {contracts: document.contracts, runtime, registry: kept.registry});
        return kept.registry;
    }
    const contracts = mergeAuthoringContracts(document.contracts);
    runtimeFields(contracts, ['providers', 'capabilities', 'bindings'], 'behavior.contracts');
    requireRuntime(Array.isArray(contracts.bindings) && contracts.bindings.length === 0, 'Authoring contracts cannot install runtime bindings');
    new ForgeRegistry(contracts);
    function merge<T extends {id: string}>(left: readonly T[], right: readonly T[]): T[] {
        const records = new Map(left.map(row => [row.id, row]));
        for (const row of right) records.set(row.id, row);
        return [...records.values()];
    }
    // Authoring/Primitive contracts define ports. Runtime bindings report implementation only.
    // A disagreement stays visible and blocks export; it never redraws a card with runtime's ports.
    const registry = new ForgeRegistry({
        providers: merge(contracts.providers, runtime.providers),
        capabilities: merge(runtime.capabilities, contracts.capabilities),
        bindings: runtime.bindings
    });
    if (shared) baseRegistries.set(runtime, registry);
    if (locked) contractRegistries.set(document.contracts!, {runtime, registry});
    documentRegistries.set(document, {contracts: document.contracts, runtime, registry});
    return registry;
}
/** Each node whose capability has a graph contract, with that contract resolved for its parameters; a contract that cannot resolve is skipped. */
export function* resolvedNodeContracts(document: GraphDocument): Generator<{node: ForgeGraphNode; contract: ReturnType<typeof resolveGraphContract>}> {
    const registry = graphDocumentRegistry(document);
    for (const node of document.graph.nodes) {
        const graph = registry.getCapability(node.capabilityId)?.graph;
        if (!graph) continue;
        let contract: ReturnType<typeof resolveGraphContract>;
        try {
            contract = resolveGraphContract(graph, node.parameters, node.promotions);
        } catch {
            continue;
        }
        yield {node, contract};
    }
}
export function addGraphNode(document: GraphDocument, capabilityId: string, bindingId: string, id: string, position: GraphPosition): GraphDocument {
    const next = readGraphDocument(document),
        registry = graphDocumentRegistry(next);
    const binding = registry.listBindings(capabilityId).find(row => row.id === bindingId);
    if (bindingId) requireRuntime(binding, 'Unknown selected binding: ' + bindingId);
    const capability = registry.getCapability(capabilityId),
        meta = capability?.graph;
    requireRuntime(capability && meta, 'Capability has no typed graph contract: ' + capabilityId);
    if (capability.kind === 'trigger' && !next.layout.host && !next.graph.entrypoints.length) {
        // A consumer domain the document was created for (a weapon's or a consumable's own behaviour, one that
        // `behaviorHostDomain` names) stays when the first trigger can be heard there; any other document takes
        // the trigger's first concrete domain.
        const consumer = next.graph.domain === 'map' || next.graph.domain === 'enemy' || isEquipmentHost(next.graph.domain);
        if (!consumer || !meta.domains.includes(next.graph.domain))
            next.graph.domain =
                meta.domains.find(domain => domain !== 'room' && domain !== 'logic') ?? meta.domains.find(domain => domain !== 'room') ?? next.graph.domain;
        next.graph.authority = meta.execution === 'owner' || meta.execution === 'presentation' ? meta.execution : 'host';
    }
    requireGraphNodePlacement(capability.kind, meta, next.graph.authority, next.graph.domain, capabilityId);
    // The same per-tier role rule as graph validation: a pure node is `evaluate`,
    // a query node reads the world through `observe` or `evaluate`. `meta.execution` was just
    // checked to be the node's evaluated tier, so it is the tier this rule is asked with.
    const evaluated = meta.execution === 'pure' || meta.execution === 'query';
    requireRuntime(
        !binding || capability.kind === 'trigger' || capabilityAcceptsBindingRole(capability.kind, meta.execution, binding.role),
        meta.execution === 'query'
            ? 'Query graph node requires an observe or evaluate binding'
            : evaluated
              ? 'Pure graph node requires an evaluate binding'
              : 'Observation binding cannot execute a node'
    );
    // A required structural enum types the card's ports, so the card cannot exist without a member: it starts
    // on the first member of its list (the declaration order names the default) and the author changes it on the card.
    const parameters = Object.fromEntries(
        meta.parameters
            .filter(row => row.type === 'enum' && row.role === 'structural' && row.required === true)
            .flatMap(row => {
                const first = enumMembersOf(row)[0];
                return first === undefined ? [] : [[row.id, first]];
            })
    );
    next.graph.nodes = [...next.graph.nodes, {id, capabilityId, capabilityVersion: capability.version, bindingId, parameters}];
    if (capability.kind === 'trigger') next.graph.entrypoints = [...next.graph.entrypoints, id];
    next.layout.nodes = {...next.layout.nodes, [id]: {...position}};
    return readGraphDocument(next);
}
/** One node's resolved contract, looked up once per call instead of once per port. */
export function resolvedDocumentContracts(document: GraphDocument, registry = graphDocumentRegistry(document)) {
    const contracts = new Map<string, ReturnType<typeof resolveGraphContract>>();
    for (const node of document.graph.nodes) {
        const meta = registry.getCapability(node.capabilityId)?.graph;
        if (meta) contracts.set(node.id, resolveGraphContract(meta, node.parameters, node.promotions));
    }
    const flowed = resolveEntityKindFlow(contracts, document.graph.edges, document.graph.nodes);
    for (const id of presentVariableReads(document.graph)) {
        const contract = flowed.get(id);
        if (contract) flowed.set(id, presentReadContract(contract));
    }
    return flowed;
}
/** 还没钉模组支持的卡按放卡时同一条规则钉上（`chooseAuthoringBinding`），收件人种类取这张卡已经接好
 *  的线：模板落进工程后和手放的卡一样能编译。定不下来的卡保持空，由导出闸门点名，作者自己选。 */
export function pinGraphBindings(document: GraphDocument): GraphDocument {
    const checked = readGraphDocument(document),
        registry = graphDocumentRegistry(checked),
        divergences = graphDocumentDivergences(checked);
    const contracts = resolvedDocumentContracts(checked, registry);
    let changed = false;
    const nodes = checked.graph.nodes.map(node => {
        const capability = node.bindingId ? undefined : registry.getCapability(node.capabilityId);
        if (!capability || divergences.has(capability.id)) return node;
        const choice = chooseAuthoringBinding(
            registry,
            capability,
            usableBindings(registry, capability),
            wiredReceiverKinds(checked.graph.edges, contracts, capability.graph, node.id)
        );
        if (!choice.bindingId) return node;
        changed = true;
        return {...node, bindingId: choice.bindingId};
    });
    return changed ? readGraphDocument({...checked, graph: {...checked.graph, nodes}}) : checked;
}
/** 一张卡为什么没有模组支持，写成作者读得懂、带做法的话；有模组可选时是空。和 `pinGraphBindings` 用同一条规则。 */
export function graphBindingRefusal(document: GraphDocument, nodeId: string): string {
    const registry = graphDocumentRegistry(document),
        node = document.graph.nodes.find(row => row.id === nodeId),
        capability = node && registry.getCapability(node.capabilityId);
    if (!capability) return '';
    return chooseAuthoringBinding(
        registry,
        capability,
        usableBindings(registry, capability),
        wiredReceiverKinds(document.graph.edges, resolvedDocumentContracts(document, registry), capability.graph, nodeId)
    ).refusal;
}
function resolvedNodeContract(document: GraphDocument, registry: ForgeRegistry, node: ForgeGraphNode): ReturnType<typeof resolveGraphContract> | undefined {
    return resolvedDocumentContracts(document, registry).get(node.id);
}
/** A map-object selector whose address is not chosen yet declares no object kind on its output: its wires wait for the pick
 *  instead of being refused or dropped. The one place that exception is decided. */
export const pendingMapObjectAddress = (capabilityId: string, output: GraphPort): boolean =>
    capabilityId === 'forge.selector.target.map_object' && !output.entityKinds;
/** A value typed into an input that an edit took away, as it was before the edit. */
export interface GraphDroppedValue {
    node: string;
    port: string;
    value: JsonValue;
}
type GraphNodeContracts = ReadonlyMap<string, ReturnType<typeof resolveGraphContract> | undefined>;
function graphNodeContracts(document: GraphDocument, registry: ReturnType<typeof graphDocumentRegistry>): GraphNodeContracts {
    return new Map(
        document.graph.nodes.map(node => {
            const meta = registry.getCapability(node.capabilityId)?.graph;
            return [node.id, meta ? resolveGraphContract(meta, node.parameters, node.promotions) : undefined];
        })
    );
}
/** Whether a wire's two ports still exist (`exists`), or also fit each other by their own types (`fits`). */
function edgeFit(document: GraphDocument, contracts: GraphNodeContracts, rule: 'exists' | 'fits') {
    const ownType = (port: GraphPort, other: GraphPort, pending: boolean): [GraphPort, GraphPort] =>
        port.entityKindsFrom || pending
            ? [
                  {...port, entityKinds: undefined},
                  {...other, entityKinds: undefined}
              ]
            : [port, other];
    const nodes = new Map(document.graph.nodes.map(node => [node.id, node]));
    return (edge: ForgeGraphEdge) => {
        const output = contracts.get(edge.from.node)?.outputs.find(port => port.id === edge.from.port);
        const input = contracts.get(edge.to.node)?.inputs.find(port => port.id === edge.to.port);
        if (!output || !input) return false;
        if (rule === 'exists') return true;
        const pending = pendingMapObjectAddress(nodes.get(edge.from.node)?.capabilityId ?? '', output);
        return graphEdgeRefusal(...ownType(output, input, pending), true) === null;
    };
}
/** Rule 147.5: a wire whose endpoint port no longer exists, or whose two ports no longer fit, is
 *  dropped with the edit that did it, so a parameter edit (fewer ports, another value type) can never
 *  leave a wire the connection rule would refuse. Fitting is `graphEdgeRefusal`, the rule
 *  `connectGraphNodes` applies when the wire is drawn, asked of the ports' own types only: whether a
 *  possibly missing value sits inside a when-present check, and the object kind a guard or a list
 *  passes on from the wire feeding it, follow from the other wires, so those stay the validator's to
 *  report and deleting one wire never sweeps another. A node the registry can no longer resolve offers
 *  no ports, which drops the wires of a capability the current registration set took away instead of
 *  keeping an edge nobody can name. A value typed into an input that no longer exists goes the same
 *  way. The dropped wires and values come back with the document because removing them silently reads
 *  to an author as their own work vanishing. With `before` (the document the edit started from), a wire
 *  that already did not fit there is not this edit's doing: it stays while both its ports still exist,
 *  for the check to report, so deleting an unrelated card never takes an older wire with it. */
export function removeDanglingGraphEdges(
    document: GraphDocument,
    registry = graphDocumentRegistry(document),
    before?: GraphDocument
): {document: GraphDocument; removed: ForgeGraphEdge[]; dropped: GraphDroppedValue[]} {
    const next = readGraphDocument(document),
        contracts = graphNodeContracts(next, registry),
        fits = edgeFit(next, contracts, 'fits'),
        exists = edgeFit(next, contracts, 'exists');
    let refusedBefore = new Set<string>();
    if (before) {
        const fitted = edgeFit(before, graphNodeContracts(before, registry), 'fits');
        refusedBefore = new Set(before.graph.edges.filter(edge => !fitted(edge)).map(graphEdgeKey));
    }
    const keep = (edge: ForgeGraphEdge) => fits(edge) || (refusedBefore.has(graphEdgeKey(edge)) && exists(edge));
    const kept = next.graph.edges.filter(keep),
        keptSet = new Set(kept),
        removed = next.graph.edges.filter(edge => !keptSet.has(edge));
    next.graph.edges = kept;
    const gone = new Set<string>(),
        dropped: GraphDroppedValue[] = [];
    next.graph.nodes = next.graph.nodes.map(node => {
        const inputs = contracts.get(node.id)?.inputs;
        if (!inputs) return node;
        return Object.keys(node.inputs ?? {})
            .filter(port => !inputs.some(row => row.id === port))
            .reduce((current, port) => {
                gone.add(node.id + '\u0000' + port);
                dropped.push({node: node.id, port, value: node.inputs![port]!});
                return withoutInput(current, port);
            }, node);
    });
    // A port that was exposed as a behavior input goes with its value: `connectGraphNodes` prunes the same way, and a target left behind
    // makes every later read of the document refuse it.
    if (next.inputs && gone.size) {
        next.inputs = next.inputs
            .map(row => ({...row, targets: row.targets.filter(item => item.kind !== 'input' || !gone.has(item.node + '\u0000' + item.name))}))
            .filter(row => row.targets.length);
        if (!next.inputs.length) delete next.inputs;
    }
    return {document: next, removed, dropped};
}
/** Rule 147.1: connecting into an input that is already driven replaces that wire in one edit —
 *  the removed edge and the new one are one document change, so one undo puts the old wire back. */
export function replaceGraphNodeInput(document: GraphDocument, remove: ForgeGraphEdge, edge: ForgeGraphEdge): GraphDocument {
    const next = readGraphDocument(document),
        key = graphEdgeKey(remove);
    requireRuntime(
        next.graph.edges.some(row => graphEdgeKey(row) === key),
        'Graph edge does not exist: ' + key
    );
    const replaced = {...next, graph: {...next.graph, edges: next.graph.edges.filter(row => graphEdgeKey(row) !== key)}};
    return connectGraphNodes(replaced, edge);
}
/** The `present` region of every when-present step (rule 142.3, dominance per ruling 158.2), keyed
 *  by that step: the steps every execution path reaches through its `present` exit. The guard's
 *  own inputs are not in it — they are read before it tests anything — and neither is a step the
 *  `missing` path can also reach, because the value read there may be absent. A `pure` or `query`
 *  card is in it when every card reading it is in the same region. `presentGuardedRead` asks it. */
export function graphPresentRegions(document: GraphDocument, registry = graphDocumentRegistry(document)): PresentRegions {
    const contracts = resolvedDocumentContracts(document, registry);
    const isExecution = (edge: ForgeGraphEdge) => contracts.get(edge.from.node)?.outputs.find(port => port.id === edge.from.port)?.type === 'execution';
    const execution = document.graph.edges.filter(isExecution),
        reads = document.graph.edges.filter(edge => !isExecution(edge));
    const nodes = new Map(document.graph.nodes.map(node => [node.id, node]));
    const gates = new Map<string, string>();
    for (const edge of execution)
        if (edge.from.port === forgePresentExit && isWhenPresentNode(nodes.get(edge.from.node)!.capabilityId)) gates.set(edge.from.node, edge.to.node);
    const evaluated = new Set([...contracts].filter(([, contract]) => isEvaluatedTier(contract.execution)).map(([id]) => id));
    return presentRegions(
        [...nodes.keys()],
        gates,
        execution.map(edge => [edge.from.node, edge.to.node] as const),
        reads.map(edge => [edge.from.node, edge.to.node] as const),
        evaluated
    );
}
/** One repairable refusal: the repair the editor offers, and what it is called in the panel. */
interface GraphEdgeRepair {
    id: 'when-present';
    label: string;
}
interface GraphEdgeRefusal {
    message: string;
    repairs: readonly GraphEdgeRepair[];
}
/** Rule 142.7: a refused connection carries the fix that would make it legal, so the editor offers
 *  a button instead of a sentence. A possibly missing value into a required input is repaired by
 *  the when-present step (rule 142.3); a set that would have to fill one input is not repaired by
 *  inserting anything, so it carries no repair at all rather than a button that would not help. */
function graphEdgeRefusal(output: GraphPort, into: GraphPort, present: boolean): GraphEdgeRefusal | null {
    if (assignableGraphPorts(output, into, present)) return null;
    if (assignableGraphPorts(output, into, true))
        return {
            message: 'Incompatible graph ports: a possibly missing value needs a when-present step',
            repairs: [{id: 'when-present', label: forgeControlKindIds.present}]
        };
    return {message: 'Incompatible graph ports', repairs: []};
}
/** Find the existing execution edge a when-present repair can guard. A read/calculation has no
 * execution input: it is evaluated by its readers. Only one unambiguous executed consumer may be
 * rewired automatically; unused reads, cycles and reads shared by several steps need an explicit
 * authored control path instead. No query gains an execution port or a nullable exemption. */
export function graphWhenPresentDriver(document: GraphDocument, targetId: string, contracts = resolvedDocumentContracts(document)): ForgeGraphEdge | undefined {
    const consumers = new Set<string>(),
        visiting = new Set<string>(),
        visited = new Set<string>();
    const edgesFrom = new Map<string, ForgeGraphEdge[]>();
    for (const edge of document.graph.edges) {
        const row = edgesFrom.get(edge.from.node);
        if (row) row.push(edge);
        else edgesFrom.set(edge.from.node, [edge]);
    }
    const visit = (id: string): boolean => {
        if (visiting.has(id)) return false;
        if (visited.has(id)) return true;
        const contract = contracts.get(id);
        if (!contract) return false;
        if (!isEvaluatedTier(contract.execution)) {
            consumers.add(id);
            return true;
        }
        visiting.add(id);
        const readers = (edgesFrom.get(id) ?? []).filter(edge => contract.outputs.some(port => port.id === edge.from.port && port.type !== 'execution'));
        if (!readers.length || !readers.every(edge => visit(edge.to.node))) return false;
        visiting.delete(id);
        visited.add(id);
        return true;
    };
    if (!visit(targetId) || consumers.size !== 1) return undefined;
    const [consumer] = consumers,
        entries = contracts.get(consumer)!.inputs.filter(port => port.type === 'execution');
    if (entries.length !== 1) return undefined;
    const drivers = document.graph.edges.filter(edge => edge.to.node === consumer && edge.to.port === entries[0].id);
    return drivers.length === 1 ? drivers[0] : undefined;
}
/** Insert the when-present step on the existing execution path, and carry only its checked value
 * into the refused input. For a query, that path belongs to its single executed consumer. The
 * ordinary dominance check must prove that every read of the query is inside the present region. */
export function insertWhenPresent(document: GraphDocument, edge: ForgeGraphEdge, id: string, position: GraphPosition): GraphDocument {
    const next = readGraphDocument(document),
        registry = graphDocumentRegistry(next);
    const source = next.graph.nodes.find(node => node.id === edge.from.node),
        target = next.graph.nodes.find(node => node.id === edge.to.node);
    requireRuntime(source && target, 'Unknown edge node');
    requireRuntime(!next.graph.nodes.some(node => node.id === id), 'Graph node already exists: ' + id);
    const output = resolvedNodeContract(next, registry, source)?.outputs.find(port => port.id === edge.from.port);
    const input = resolvedNodeContract(next, registry, target)?.inputs.find(port => port.id === edge.to.port);
    requireRuntime(
        output &&
            input &&
            graphEdgeRefusal(output, input, presentGuardedRead(graphPresentRegions(next, registry), edge.from, target.id))?.repairs.some(
                repair => repair.id === 'when-present'
            ),
        'The when-present step does not repair this connection'
    );
    // The step the refused input was already entered from. Without one there is no path to guard, so
    // the repair is refused by name instead of producing a graph whose guard is never entered.
    const driver = graphWhenPresentDriver(next, target.id);
    requireRuntime(driver, 'The when-present step has no unambiguous execution predecessor to stand between: ' + target.id);
    const present = addGraphNode(next, forgeControlKindIds.present, '', id, position);
    // Resolve the inserted guard from the value being guarded, before any connection
    // inspects its ports. A missing structural type is an unfinished draft, not a
    // default entity cast; custom guard contracts without that parameter stay unchanged.
    const guard = present.graph.nodes.find(node => node.id === id)!;
    const guardContract = graphDocumentRegistry(present).getCapability(guard.capabilityId)?.graph;
    const typeParameter = guardContract?.inputs.find(port => port.id === 'value')?.valueTypeParameter;
    if (typeParameter)
        guard.parameters[typeParameter] =
            output.type === 'handle' ? 'handle:' + output.handleKind : output.type === 'resource' ? 'resource:' + output.resourceKind : output.type;
    const entered = connectGraphNodes(present, {from: {...driver.from}, to: {node: id, port: 'in'}});
    const guarded = connectGraphNodes(entered, {from: {...edge.from}, to: {node: id, port: 'value'}});
    // The two edges the guard replaces: the step that entered the refused input now enters the guard,
    // and whatever already drove the refused input gives way to the value the guard carries — a wire
    // replaces a wire the same way a wire replaces a literal in `connectGraphNodes`.
    const replaced = (row: ForgeGraphEdge) =>
        (row.to.node === edge.to.node && row.to.port === edge.to.port) ||
        (row.to.node === driver.to.node && row.to.port === driver.to.port && row.from.node === driver.from.node && row.from.port === driver.from.port);
    const freed = {...guarded, graph: {...guarded.graph, edges: guarded.graph.edges.filter(row => !replaced(row))}};
    const rewired = connectGraphNodes(freed, {from: {node: id, port: forgePresentExit}, to: {...driver.to}});
    return connectGraphNodes(rewired, {from: {node: id, port: forgePresentCarried}, to: {...edge.to}});
}
/** The one connection edit: the same assignability rule the validators and the compiler apply. */
export function connectGraphNodes(document: GraphDocument, edge: ForgeGraphEdge): GraphDocument {
    const next = readGraphDocument(document),
        registry = graphDocumentRegistry(next);
    const source = next.graph.nodes.find(node => node.id === edge.from.node),
        target = next.graph.nodes.find(node => node.id === edge.to.node);
    requireRuntime(source && target, 'Unknown edge node');
    const output = resolvedNodeContract(next, registry, source)?.outputs.find(port => port.id === edge.from.port);
    const input = resolvedNodeContract(next, registry, target)?.inputs.find(port => port.id === edge.to.port);
    requireRuntime(output && input, 'Unknown edge port');
    // Only the value a when-present step forwards, read inside that step's own region, may go into a
    // required input although its contract says it may be missing; every other source keeps the rule.
    const refusal = graphEdgeRefusal(output, input, presentGuardedRead(graphPresentRegions(next, registry), edge.from, target.id));
    if (refusal) requireRuntime(false, refusal.message);
    // The card's own literal/id pairing, asked the way the graph validator asks it: filling the second
    // entry of a pair is refused at the wire instead of leaving a document the compiler refuses later.
    // The edge being written counts as its own entry — it is not in `next.graph.edges` yet — so the
    // other entry is what decides, whether it is a wire or a literal.
    const pairIssue = forgeGraphInputPairIssues(
        target.capabilityId,
        target,
        port => port === edge.to.port || next.graph.edges.some(row => row.to.node === target.id && row.to.port === port)
    ).find(issue => issue.code !== forgeGraphInputPairMissingCode);
    // A missing text or id is a draft problem, not a reason to refuse an unrelated wire.
    if (pairIssue) requireRuntime(false, pairIssue.diagnostic);
    requireRuntime(
        !next.graph.edges.some(row => row.to.node === edge.to.node && row.to.port === edge.to.port),
        'Graph input already connected; remove its existing edge first'
    );
    next.graph.edges = [...next.graph.edges, structuredClone(edge)];
    // Wiring an input replaces the literal typed into it.
    next.graph.nodes = next.graph.nodes.map(node => (node.id === target.id ? withoutInput(node, edge.to.port) : node));
    if (next.inputs) {
        next.inputs = next.inputs
            .map(row => ({...row, targets: row.targets.filter(item => item.node !== target.id || item.kind !== 'input' || item.name !== edge.to.port)}))
            .filter(row => row.targets.length);
        if (!next.inputs.length) delete next.inputs;
    }
    return readGraphDocument(next);
}
/** A node's variable port groups, at most one per side; single slots and typed tuples both
 *  report as groups. Each group's count parameter is an ordinary parameter: editing it is how the
 *  group gains or loses ports. */
export function graphNodePortGroups(document: GraphDocument, id: string, registry = graphDocumentRegistry(document)): readonly GraphPortGroup[] {
    const node = document.graph.nodes.find(row => row.id === id),
        graph = node && registry.getCapability(node.capabilityId)?.graph;
    return graph ? normalizePortGroups(graph) : [];
}
/** Promotion trades an authored literal for an input port with the same value contract.
 *  Demotion drops the wire into that port and does not invent a literal, so a required parameter reads as unset. */
export function setGraphNodePromotion(document: GraphDocument, id: string, parameterId: string, promoted: boolean): GraphDocument {
    const next = readGraphDocument(document),
        node = next.graph.nodes.find(row => row.id === id);
    requireRuntime(node, 'Unknown graph node: ' + id);
    requireRuntime(
        !next.inputs?.some(input => input.targets.some(target => target.node === id && target.kind === 'parameter' && target.name === parameterId)),
        'Remove the behavior input before changing this card field'
    );
    requireRuntime(
        graphDocumentRegistry(next)
            .getCapability(node.capabilityId)
            ?.graph?.parameters.some(row => row.id === parameterId && row.role === 'value'),
        'Parameter is not promotable: ' + parameterId
    );
    const {promotions: current = [], ...rest} = node,
        promotions = current.filter(row => row !== parameterId),
        parameters = {...node.parameters};
    if (promoted) {
        promotions.push(parameterId);
        delete parameters[parameterId];
    } else next.graph.edges = next.graph.edges.filter(edge => edge.to.node !== id || edge.to.port !== parameterId);
    next.graph.nodes = next.graph.nodes.map(row =>
        row.id === id ? withoutInput({...rest, parameters, ...(promotions.length ? {promotions} : {})}, parameterId) : row
    );
    return readGraphDocument(next);
}
/** A literal fills an unconnected input; a wired input never also carries one. */
export function setGraphNodeInput(document: GraphDocument, id: string, portId: string, value: JsonValue | undefined): GraphDocument {
    const next = readGraphDocument(document),
        node = next.graph.nodes.find(row => row.id === id);
    requireRuntime(node, 'Unknown graph node: ' + id);
    const meta = graphDocumentRegistry(next).getCapability(node.capabilityId)?.graph;
    const resolved = meta && resolveGraphContract(meta, node.parameters, node.promotions),
        port = resolved?.inputs.find(row => row.id === portId);
    requireRuntime(port, 'Unknown graph input: ' + id + '.' + portId);
    if (value !== undefined) {
        requireRuntime(
            !next.graph.edges.some(edge => edge.to.node === id && edge.to.port === portId),
            'Graph input already connected; remove its existing edge first'
        );
        validatePortLiteral(value, port, id + '.' + portId, resolved);
    }
    writeBehaviorInputValue(next, {node: id, kind: 'input', name: portId}, value);
    return readGraphDocument(next);
}
/** One option of a card's `gate` (a trigger) or `effect` (an action), undefined to clear it. The block is kept
 *  as a draft — a value the loader would refuse stays so the card can say why — but never carries what says
 *  nothing: an option a cleared one depended on goes with it, and an empty block goes altogether. */
export function setGraphNodeOption(document: GraphDocument, id: string, block: 'gate' | 'effect', field: string, value: JsonValue | undefined): GraphDocument {
    const next = readGraphDocument(document),
        node = next.graph.nodes.find(row => row.id === id);
    requireRuntime(node, 'Unknown graph node: ' + id);
    const kind = graphDocumentRegistry(next).getCapability(node.capabilityId)?.kind;
    requireRuntime(block === 'gate' ? kind === 'trigger' : kind === 'action', `Graph node carries no ${block} options: ${id}`);
    requireRuntime(
        (block === 'gate' ? graphGateFields : graphEffectFields).some(row => row === field),
        `Unknown ${block} option: ${field}`
    );
    const current: Record<string, JsonValue> = {...(node[block] as Record<string, JsonValue> | undefined)};
    if (value === undefined) delete current[field];
    else current[field] = structuredClone(value);
    const compacted = block === 'gate' ? compactGate(current as GraphGate) : compactEffect(current as GraphEffect);
    next.graph.nodes = next.graph.nodes.map(row => {
        if (row.id !== id) return row;
        const {[block]: _, ...rest} = row;
        return compacted ? {...rest, [block]: compacted} : rest;
    });
    return readGraphDocument(next);
}
/** One card parameter, undefined to clear it. A structural parameter can reshape the card's ports, so the wires that no longer fit
 *  go in the same edit and come back with the document, for the caller to name. */
export function setGraphNodeParameter(
    document: GraphDocument,
    id: string,
    parameterId: string,
    value: JsonValue | undefined
): ReturnType<typeof removeDanglingGraphEdges> {
    const next = readGraphDocument(document),
        node = next.graph.nodes.find(row => row.id === id);
    requireRuntime(node, 'Unknown graph node: ' + id);
    requireRuntime(
        graphDocumentRegistry(next)
            .getCapability(node.capabilityId)
            ?.graph?.parameters.some(row => row.id === parameterId),
        `Unknown graph parameter: ${id}.${parameterId}`
    );
    writeBehaviorInputValue(next, {node: id, kind: 'parameter', name: parameterId}, value);
    return removeDanglingGraphEdges(next, undefined, document);
}
/** One action step's cost group, undefined to clear it. The list is the whole edit: rows are added,
 *  removed and changed through the same document path, so a cost declaration is never half-written. */
export function setGraphNodeCost(document: GraphDocument, id: string, cost: GraphCost | undefined): GraphDocument {
    const next = readGraphDocument(document),
        node = next.graph.nodes.find(row => row.id === id);
    requireRuntime(node, 'Unknown graph node: ' + id);
    const meta = graphDocumentRegistry(next).getCapability(node.capabilityId);
    requireRuntime(effectAllowed(meta), `Action card carries no cost options: ${id}`);
    const compacted = compactCost(cost);
    next.graph.nodes = next.graph.nodes.map(row => {
        if (row.id !== id) return row;
        const {cost: _, ...rest} = row;
        return compacted ? {...rest, cost: compacted} : rest;
    });
    return readGraphDocument(next);
}
/** The development export's mount targets, derived from the document's own host lock (FORGE-FRAMEWORK
 *  §4.1): the behaviour hangs on the object it was opened from, and the author never picks the mount a
 *  second time. A map object address is its own `(category, address)` pair, a weapon is the official
 *  gear block it is built from. An enemy host lock names the author's variant (a draft id, never an
 *  official type number), so no runtime `enemy-type` reference exists here: the number the game matches
 *  is assigned when the enemy package exports the variant, and mounting the draft id would ship a plan
 *  that can never dispatch. A players host lock keeps the whole-level spelling and adds its host output.
 *  A document with no host lock keeps the authoring-era whole-level mount. */
export function developmentAttachments(document: GraphDocument, scope = document.id): ForgePlanAttachment[] {
    const host = document.layout.host;
    if (!host) return authoringLevelAttachments(scope);
    if (host.kind === 'map') {
        const address = parseMapObjectAddress(host.ref);
        requireRuntime(address, 'Invalid behavior host: Invalid map object address');
        // A placed item is heard through the level (its trigger names the item), never mounted as a map object.
        if (address.category === 'item') return authoringLevelAttachments(scope);
        return [{kind: 'map-object', category: address.category, reference: host.ref}];
    }
    if (isEquipmentHost(host.kind)) return equipmentBehaviorAttachments(document, host.ref);
    // The players of a level carry the level's identity, which a standalone document does not have: like the
    // un-hosted compile it uses the authoring-era spelling, and the map package writes the real slot.
    if (host.kind === 'player') {
        requireRuntime(host.port, 'Invalid behavior host: the trigger does not name the host');
        return [{kind: 'player', reference: scope, port: host.port}];
    }
    requireRuntime(false, 'attachment-kind: An enemy behaviour hangs on the variant the enemy package exports, not on a host lock');
}
/** Preserve one behaviour's equipment relation when its consumer supplies the actual gear block. */
export function equipmentBehaviorAttachments(document: GraphDocument, reference: string): ForgePlanAttachment[] {
    const registry = graphDocumentRegistry(document),
        host = document.layout.host;
    const locked = host && isEquipmentHost(host.kind) ? document.graph.nodes.find(node => node.id === host.trigger) : undefined;
    const meta = locked && registry.getCapability(locked.capabilityId)?.graph;
    if (!meta || host?.port === undefined || graphHolderSubject(meta)?.id !== host.port) return [{kind: 'gear-block', reference}];
    const ports = new Set(
        document.graph.entrypoints.map(id => {
            const node = document.graph.nodes.find(row => row.id === id),
                graph = node && registry.getCapability(node.capabilityId)?.graph;
            const subject = graph && graphHolderSubject(graph);
            requireRuntime(subject, `attachment-port: Equipment holder event has no canonical single-player subject: ${id}`);
            return subject.id;
        })
    );
    return [...ports].sort(runtimeOrder).map(port => ({kind: 'gear-block', reference, port}));
}
/** Keyed by node id and derived from the registrations this document actually carries. A variable or
 *  level-object declaration has no entry: it has no binding by design and the compiler lowers it into the
 *  plan header, so the same rows the export gate skips never read as waiting for mod support. */
export function graphNodeCapabilityStatuses(document: GraphDocument, registry = graphDocumentRegistry(document)): Map<string, CapabilityStatus> {
    return new Map(
        document.graph.nodes
            .filter(node => !forgeVariableDeclarationIds.includes(node.capabilityId))
            .map(node => [node.id, deriveCapabilityStatus(registry.listBindings(node.capabilityId))])
    );
}
/** Rule 147.5: nodes go first, then the ports that shrank or changed type decide which wires are
 *  left hanging — deleting a node is just the extreme case of the same edit, so one function
 *  reports both and nothing else removes a wire with a node. */
export function removeGraphNodesAndDanglingEdges(document: GraphDocument, ids: readonly string[]): {document: GraphDocument; removed: ForgeGraphEdge[]} {
    const gone = new Set(ids),
        attached = document.graph.edges.filter(edge => gone.has(edge.from.node) || gone.has(edge.to.node));
    const cleaned = removeDanglingGraphEdges(removeGraphNodes(document, ids), undefined, document);
    return {document: cleaned.document, removed: [...attached, ...cleaned.removed]};
}
function removeGraphNodes(document: GraphDocument, ids: readonly string[]): GraphDocument {
    const next = readGraphDocument(document),
        removed = new Set(ids);
    next.graph.nodes = next.graph.nodes.filter(node => !removed.has(node.id));
    next.graph.edges = next.graph.edges.filter(edge => !removed.has(edge.from.node) && !removed.has(edge.to.node));
    next.graph.entrypoints = next.graph.entrypoints.filter(id => !removed.has(id));
    next.layout.nodes = Object.fromEntries(Object.entries(next.layout.nodes).filter(([id]) => !removed.has(id)));
    if (next.layout.nodeNames) next.layout.nodeNames = Object.fromEntries(Object.entries(next.layout.nodeNames).filter(([id]) => !removed.has(id)));
    if (next.layout.groups)
        next.layout.groups = next.layout.groups
            .map(group => ({...group, nodes: group.nodes.filter(id => !removed.has(id))}))
            .filter(group => group.nodes.length);
    if (next.inputs) {
        next.inputs = next.inputs
            .map(input => ({...input, targets: input.targets.filter(target => !removed.has(target.node))}))
            .filter(input => input.targets.length);
        if (!next.inputs.length) delete next.inputs;
    }
    return next.modules ? pruneGraphModules(next) : next;
}
export function renameGraphNode(document: GraphDocument, id: string, name: string): GraphDocument {
    const next = readGraphDocument(document);
    requireRuntime(
        next.graph.nodes.some(node => node.id === id),
        'Node name refers to missing node: ' + id
    );
    const label = name.trim();
    if (label === (next.layout.nodeNames?.[id] ?? '')) return next;
    next.layout.nodeNames = {...next.layout.nodeNames};
    if (label) next.layout.nodeNames = {...next.layout.nodeNames, [id]: label};
    else delete next.layout.nodeNames[id];
    return readGraphDocument(next);
}
export function groupGraphNodes(document: GraphDocument, ids: readonly string[], id: string, label: string): GraphDocument {
    const next = readGraphDocument(document),
        members = new Set(ids);
    requireRuntime(members.size === ids.length && members.size > 0, 'Invalid group selection');
    const groups = (next.layout.groups ?? [])
        .map(group => ({...group, nodes: group.nodes.filter(id => !members.has(id))}))
        .filter(group => group.nodes.length && group.id !== id);
    next.layout.groups = [...groups, {id, label, nodes: [...ids]}];
    return readGraphDocument(next);
}
/** Clipboard fragments retain exact contracts but contain only selected nodes and internal edges. */
export function copyGraphNodes(document: GraphDocument, ids: readonly string[]): GraphDocument {
    const selected = new Set(ids);
    requireRuntime(selected.size > 0, 'Select nodes to copy');
    requireRuntime(
        ids.every(id => document.graph.nodes.some(node => node.id === id)),
        'Unknown clipboard node'
    );
    const copied = removeGraphNodes(
        document,
        document.graph.nodes.filter(node => !selected.has(node.id)).map(node => node.id)
    );
    if (copied.layout.host && !selected.has(copied.layout.host.trigger)) delete copied.layout.host;
    if (copied.nativeHook && !selected.has(copied.nativeHook.node)) delete copied.nativeHook;
    return readGraphDocument(copied);
}
export function pasteGraphNodes(
    document: GraphDocument,
    fragment: GraphDocument,
    newId: () => string,
    offset: GraphPosition = {x: 48, y: 48}
): {document: GraphDocument; nodes: string[]} {
    const next = readGraphDocument(document),
        copied = readGraphDocument(fragment),
        targetRegistry = graphDocumentRegistry(next),
        sourceRegistry = graphDocumentRegistry(copied);
    // Only a fragment that carries a trigger has a kind of its own; a pure action fragment is checked card by card when the document is read back.
    requireRuntime(
        !copied.graph.entrypoints.length || (next.graph.domain === copied.graph.domain && next.graph.authority === copied.graph.authority),
        t('authoringMessages.graphDocument.pasted_trigger_kind_mismatch', {})
    );
    const audio = new Map((next.audio ?? []).map(custom => [custom.reference.id, custom]));
    for (const custom of referencedCustomSounds(copied)) {
        const prior = audio.get(custom.reference.id);
        requireRuntime(
            !prior || (customSoundKey(prior.reference) === customSoundKey(custom.reference) && prior.data === custom.data),
            t('authoringMessages.graphDocument.clipboard_audio_lock_mismatch_6d1f82', {value1: custom.reference.id})
        );
        if (!prior) audio.set(custom.reference.id, custom);
    }
    if (audio.size) next.audio = [...audio.values()];
    const ids = new Map<string, string>();
    for (const node of copied.graph.nodes) {
        requireRuntime(
            canonicalProjectionJson(targetRegistry.getCapability(node.capabilityId)) ===
                canonicalProjectionJson(sourceRegistry.getCapability(node.capabilityId)),
            t('authoringMessages.graphDocument.clipboard_capability_lock_mismatch_2b7c94', {value1: node.capabilityId})
        );
        if (node.bindingId) {
            const source = sourceRegistry.listBindings(node.capabilityId).find(row => row.id === node.bindingId),
                target = targetRegistry.listBindings(node.capabilityId).find(row => row.id === node.bindingId);
            requireRuntime(
                source &&
                    target &&
                    canonicalProjectionJson(source) === canonicalProjectionJson(target) &&
                    canonicalProjectionJson(next.manifest?.runtime) === canonicalProjectionJson(copied.manifest?.runtime),
                t('authoringMessages.graphDocument.clipboard_runtime_binding_lock_mismatch_4f0a63', {})
            );
            const lock = (value: GraphDocument) => [
                value.manifest?.registry.providers.find(row => row.id === source.providerId),
                value.manifest?.bindingSupport.find(row => row.bindingId === node.bindingId)
            ];
            requireRuntime(
                canonicalProjectionJson(lock(next)) === canonicalProjectionJson(lock(copied)),
                t('authoringMessages.graphDocument.clipboard_provider_lock_mismatch_8c4e15', {})
            );
        }
        ids.set(node.id, newId());
    }
    next.graph.nodes = [...next.graph.nodes, ...copied.graph.nodes.map(node => ({...node, id: ids.get(node.id)!}))];
    next.graph.edges = [
        ...next.graph.edges,
        ...copied.graph.edges.map(edge => ({
            from: {node: ids.get(edge.from.node)!, port: edge.from.port},
            to: {node: ids.get(edge.to.node)!, port: edge.to.port}
        }))
    ];
    next.graph.entrypoints = [...next.graph.entrypoints, ...copied.graph.entrypoints.map(id => ids.get(id)!)];
    for (const [index, node] of copied.graph.nodes.entries()) {
        const position = copied.layout.nodes[node.id] ?? {x: 40 + (index % 3) * 336, y: 40 + Math.floor(index / 3) * 240};
        next.layout.nodes[ids.get(node.id)!] = {x: position.x + offset.x, y: position.y + offset.y};
        if (copied.layout.nodeNames && Object.hasOwn(copied.layout.nodeNames, node.id))
            next.layout.nodeNames = {...next.layout.nodeNames, [ids.get(node.id)!]: copied.layout.nodeNames[node.id]};
    }
    for (const [key, points] of Object.entries(copied.layout.reroutes ?? {})) {
        const [from, fromPort, to, toPort] = JSON.parse(key) as string[];
        next.layout.reroutes = {
            ...next.layout.reroutes,
            [graphEdgeKey({from: {node: ids.get(from)!, port: fromPort}, to: {node: ids.get(to)!, port: toPort}})]: points.map(point => ({
                x: point.x + offset.x,
                y: point.y + offset.y
            }))
        };
    }
    if (copied.layout.groups?.length)
        next.layout.groups = [
            ...(next.layout.groups ?? []),
            ...copied.layout.groups.map(group => ({...group, id: newId(), nodes: group.nodes.map(id => ids.get(id)!)}))
        ];
    if (copied.inputs?.length)
        next.inputs = [
            ...(next.inputs ?? []),
            ...copied.inputs.map(input => ({
                ...input,
                id: 'Input_' + crypto.randomUUID().replaceAll('-', ''),
                targets: input.targets.map(target => ({...target, node: ids.get(target.node)!}))
            }))
        ];
    return {document: readGraphDocument(next), nodes: [...ids.values()]};
}
/** An exposed input nobody has chosen yet is chosen by the level that uses the behavior, so it does not stop the document from having an identity:
 *  the choice is part of the mount. Any other graph issue still does, and a mount that leaves the input unchosen is refused when it is compiled. */
function authoringSemanticJson(document: GraphDocument): string {
    const registry = graphDocumentRegistry(document);
    try {
        return validateForgeAuthoringGraph(document.graph, registry).semanticJson;
    } catch (error) {
        const choices = error instanceof ForgeGraphValidationError ? pendingChoices(document) : [];
        if (!choices.length) throw error;
        return forgeAuthoringGraphSemanticJson(document.graph, registry, (issue, edges) => pendingIssue(issue, choices, edges) !== null);
    }
}
/** The revision is a pure function of the document's content (and the contracts the compiler identity covers). */
export function graphDocumentRevision(document: GraphDocument): Promise<string> {
    return derivedMemoAsync(
        'graph-revision',
        [],
        () => document,
        () => computeGraphDocumentRevision(document)
    );
}
async function computeGraphDocumentRevision(document: GraphDocument): Promise<string> {
    const checked = readGraphDocument(document);
    const semanticGraph = JSON.parse(authoringSemanticJson(checked)) as ForgeGraph;
    const registry = graphDocumentRegistry(checked),
        contracts = resolvedDocumentContracts(checked, registry);
    for (const node of semanticGraph.nodes) {
        const contract = contracts.get(node.id);
        for (const port of contract?.inputs ?? []) {
            if (port.resourceKind !== 'audio') continue;
            const value = node.inputs?.[port.id];
            if (value !== undefined) node.inputs![port.id] = {...runtimeAudioReference(value, node.id + '.' + port.id)};
        }
    }
    // 音频只在存在时进哈希：没有音频的旧文档 revision 不变，而改音频的行为会换 revision，锁着旧
    // 版本的引用因此能区分新旧音频，不会因为图没变就沿用旧的一段。
    const gearHost = checked.layout.host && isEquipmentHost(checked.layout.host.kind) ? checked.layout.host : undefined;
    const holderPorts = gearHost ? equipmentBehaviorAttachments(checked, gearHost.ref).flatMap(row => row.port ?? []) : [];
    const semantic = canonicalProjectionJson({
        graph: semanticGraph,
        manifest: checked.manifest,
        contracts: checked.contracts ?? null,
        limits: checked.limits,
        ...(checked.nativeHook ? {nativeHook: checked.nativeHook} : {}),
        ...(holderPorts.length ? {equipmentHolderOutputs: holderPorts} : {}),
        ...(checked.inputs?.length ? {inputs: checked.inputs} : {}),
        ...(checked.audio?.length ? {audio: checked.audio} : {}),
        ...(checked.modules?.length ? {modules: checked.modules.map(({origin: _origin, ...row}) => row)} : {})
    });
    return sha256Bytes(new TextEncoder().encode(semantic));
}
async function sha256hex(text: string): Promise<string> {
    return sha256Bytes(new TextEncoder().encode(text));
}
/** The only plan identity rule, including every final mount address and attach point.
 *  Development exports use the document's explicit authoring mount; packages supply native addresses. */
export async function forgePlanId(
    domain: ResourceDomain,
    reference: ResourceReference,
    attachments: readonly ForgePlanAttachment[],
    levelVariables: readonly ForgeLevelVariableBinding[] = []
): Promise<string> {
    const mounts = [...attachments].sort((a, b) => runtimeOrder(attachmentKey(a), attachmentKey(b)));
    runtimeAttachments(mounts, 'plan identity');
    const registered = levelVariables.length ? [...levelVariables].sort((a, b) => runtimeOrder(a.node, b.node)) : undefined;
    return sha256hex(
        canonicalProjectionJson({
            domain,
            resource: {id: reference.id, revision: reference.revision},
            attachments: mounts,
            ...(registered ? {levelVariables: registered} : {})
        })
    );
}
export const graphAudioStopIssueCode = 'forge.graph.audio.stop-reference';
/** A stop literal names a published game stop event; a clip literal names a custom sound this behaviour carries (a custom sound is stopped through the handle its play card returns).
 *  The plan ships the reference,
 *  so a card pointing at nothing would be a play with no audio pack behind it. The refusal ends in
 *  the node id, which is where the editor's error target points. The editor's problem list reports
 *  the same condition per card while the author works (`useLogicProblems`). */
export function assertGraphAudioReferences(document: GraphDocument, registry = graphDocumentRegistry(document)): void {
    const audio = new Set((document.audio ?? []).map(clip => customSoundKey(clip.reference))),
        contracts = resolvedDocumentContracts(document, registry);
    const stops = document.graph.nodes.filter(node => node.capabilityId === 'forge.action.presentation.audio_stop' && node.inputs?.sound !== undefined);
    if (stops.length) {
        const native = getAudioStopEvents();
        const issues = stops
            .filter(node => !native.has(node.inputs!.sound as number))
            .map(node => ({
                code: graphAudioStopIssueCode,
                path: `graph.nodes[${document.graph.nodes.indexOf(node)}].inputs.sound`,
                node: node.id,
                port: {side: 'inputs' as const, id: 'sound'},
                params: {},
                diagnostic: 'audio-stop-reference: ' + node.id
            }));
        if (issues.length) throw new ForgeGraphValidationError(issues);
    }
    for (const node of document.graph.nodes) {
        const contract = contracts.get(node.id);
        for (const port of contract?.inputs ?? []) {
            if (port.resourceKind !== 'audio') continue;
            // A wired or still-unset input is the compiler's own required-input rule, not this one.
            const literal = node.inputs?.[port.id];
            if (literal === undefined) continue;
            const reference = customSoundReference(literal);
            requireRuntime(reference !== undefined && audio.has(customSoundKey(reference)), 'Unknown audio clip: ' + node.id);
        }
    }
}
/** The export gate for one behaviour document: every node whose capability no module implements
 *  blocks the export. A row the step withholds refuses with its own reason key, its sentence and
 *  the capabilities that replace it, named the way the editor already names them; a row with no
 *  reason keeps the plain status message. A variable or level-object declaration has no binding by
 *  design: the compiler lowers it into the plan header, so it never needs one. */
export function assertExportableGraphDocument(document: GraphDocument, registry = graphDocumentRegistry(document)): void {
    if (document.nativeHook) {
        readNativeEquipmentHook(document.nativeHook, document.graph);
        requireRuntime(!behaviorHostMisfit(document, {kind: nativeEquipmentFlows[document.nativeHook.id].domain}), nativeEquipmentFlowProblem());
    }
    const divergences = graphDocumentDivergences(document);
    assertGraphAudioReferences(document, registry);
    for (const node of document.graph.nodes) {
        // Ends on the node id, so the editor's error reader (`logicErrorTarget`) names the card it refuses.
        requireRuntime(
            !divergences.has(node.capabilityId),
            'Authoring/runtime capability contract mismatch: ' + node.capabilityId + ' on graph node: ' + node.id
        );
        if (forgeVariableDeclarationIds.includes(node.capabilityId)) continue;
        const capability = registry.getCapability(node.capabilityId);
        assertExportableCapability(
            deriveCapabilityStatus(registry.listBindings(node.capabilityId)),
            'graph node ' + node.id,
            capabilityRefusal(capability?.unavailable, id => {
                const row = registry.getCapability(id);
                return row ? nodeCopy(row).name : id;
            })
        );
    }
}
/** Development export only. Uploaded snapshots cannot grant public distribution or game approval.
 *  The plan hangs on the mount targets the document's own host lock names (a map object, a gear
 *  block) — the author picks the host once, where the behaviour was opened — and a document with no
 *  host lock keeps the authoring-era whole-level mount. Shipping re-compiles the same behaviour with
 *  the consumer's own mount targets, which is where an author variant's number is assigned. */
export async function compileGraphDocument(document: GraphDocument, context?: GraphObjectContext) {
    const checked = resolveGraphObjectReferences(readGraphDocument(document), context);
    assertExportableGraphDocument(checked);
    const revision = await graphDocumentRevision(checked),
        attachments = developmentAttachments(checked);
    const planId = await forgePlanId(checked.graph.domain, {id: checked.id, revision}, attachments);
    return compileForgeEnginePlan(checked.graph, graphDocumentManifest(checked), {
        planId,
        resource: {id: checked.id, revision},
        limits: checked.limits,
        attachments
    });
}
