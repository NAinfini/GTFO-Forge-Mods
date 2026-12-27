import {getLanguage, t} from '../../shared/i18n/i18n.ts';
import {behaviorDisplayName} from '../behavior-name.ts';
import {replaceBehaviorDocument} from '../behavior-library.ts';
import type {JsonValue} from '../contracts.ts';
import {deepCopyForgeJson, isRecord} from '../json.ts';
import {readGraphDocument, type GraphDocument} from '../graph-document.ts';
import {hostLockWritesDocument, lockToHost} from '../graph-host-lock.ts';
import {
    authorText,
    authorTextBlank,
    isTextResource,
    readTextResource,
    singleTextResource,
    textLanguageOf,
    type AuthorText,
    type TextResourceContract
} from '../text-resource.ts';
import {
    authoredTextResource,
    mechanismAbsentParts,
    mechanismBindStored,
    mechanismGateValue,
    textResourceWords,
    mechanismOptionalParts,
    mechanismInstanceMessage,
    mechanismInstancePrefix,
    mechanismMessageCapabilities,
    mechanismRowParts,
    mechanismSlotAsked,
    mechanismValueAuthored,
    mechanismValueFilled,
    mechanismValueText,
    type ForgeMechanism,
    type MechanismCard,
    type MechanismCatalog,
    type MechanismMessage,
    type MechanismPart,
    type MechanismSlot,
    type MechanismValue
} from '../mechanism-library.ts';
import {parseMapObjectReference} from '../map-object-address.ts';
import {instantiateForgeTemplate, templateCopy} from '../template-library.ts';
import {forgeVariableCapabilityIds} from '../variable-lowering.ts';
import {ensureLevelObject, type LevelObjectSpec, type MapLevelObject} from './map-level-objects.ts';
import {
    addMount,
    dropUnmountedBehaviors,
    levelObjectTargetGone,
    mapHostLockable,
    mountDefinition,
    mountInputValue,
    mountProblem,
    mountedDocument,
    pruneLevelObjects,
    setMountInput,
    type MapMount
} from './map-mounts.ts';
import {impactLine, objectReferenced, type ImpactLine} from './map-object-delete.ts';
import {hostRequest, libraryWith, objectAddress} from './map-object-host.ts';
import {removeInteractionDeviceInto} from './map-place-objects.ts';
import {allocateTerminalCommandSlots} from './map-terminal-slots.ts';
import {
    featureEventInput,
    featureEventInputs,
    featureEventObject,
    featureEventParts,
    featureEventPresent,
    removeFeatureEvent,
    renameFeatureEvents,
    writeFeatureEvent
} from './map-feature-events.ts';
import type {MapProject} from './map-types.ts';
import {
    bindBehaviorDeclaration,
    levelDeclaration,
    levelVariablesFor,
    newLevelVariableId,
    freeLevelVariableName,
    type LevelVariableChoice,
    type MapVariable
} from './map-variables.ts';

// 机关实例层（合同 §3.3「机关」）：放下时展开成普通行为、挂载与关卡变量，这里只记「哪几条挂载属于哪个部件」和实例号。
// 格子和数值从挂载读取，不另存；消息范围从消息名推出；导出和运行时不读这张表（`collectMapBehaviors` 只读挂载与行为库）。

export interface MapFeature {
    id: string;
    name: string;
    /** `catalog/mechanisms` 的 id。 */
    mechanism: string;
    /** 实例号：放下和复制时新生成，工程内唯一，本机关内消息名带着它。 */
    token: string;
    mounts: {id: string; part: string}[];
    /** `variables`：这个实例独占的关卡变量（`local`）；`objects`：经表单「放一个」放下的对象。 */
    created: {variables: string[]; objects: string[]};
}
/** 表单交回的东西。`slots` 每个格子一组对象（单选格子就一个）；`messages` 只给 `choice` 消息：字符串是全关名字，null 是本机关内。 */
export interface MechanismFill {
    name: string;
    slots: Readonly<Record<string, readonly LevelObjectSpec[]>>;
    /** 作者读写的数（带 `unit` 的按秒）；进文档时换算。 */
    values?: Readonly<Record<string, JsonValue>>;
    messages?: Readonly<Record<string, string | null>>;
    objects?: readonly string[];
    /** 有行的机关（`mechanism.rows`）：按先后给出每一行。 */
    rows?: readonly MechanismRowFill[];
}
/** 作者填的一行：种类、对象、这一种的几个值（没给的用模板默认）、附带的东西（给玩家看的一句话：一句话写进界面语言那一列，
 *  或与界面同一个多语言文字资源；或一个对象；没给或空着就不挂）。 */
export interface MechanismRowFill {
    kind: string;
    object: LevelObjectSpec;
    values?: Readonly<Record<string, JsonValue>>;
    extras?: Readonly<Record<string, AuthorText | LevelObjectSpec>>;
}
/** 一行此刻的样子，从它的挂载读出来；一句话按存的文字资源整份读回。 */
export interface MapFeatureRow {
    kind: string;
    object: MapFeatureSlotValue;
    values: Record<string, JsonValue>;
    extras: Record<string, TextResourceContract | MapFeatureSlotValue>;
}

const featureOf = (project: Pick<MapProject, 'features'>, id: string): MapFeature => {
    const row = (project.features ?? []).find(value => value.id === id);
    if (!row) throw Error(t('mapFeatures.missingFeature'));
    return row;
};
/** 机关里没有这个格子、数值、消息或行种类：把它有的 id 列出来，不要说成机关定义不在目录里。 */
const unknownPart = (key: 'unknownSlot' | 'unknownValue' | 'unknownMessage' | 'unknownRowKind', id: string, rows: readonly {id: string}[]): Error =>
    Error(t('mapFeatures.' + key, {id, ids: rows.map(row => row.id).join(', ')}));
export const mechanismOf = (catalog: Pick<MechanismCatalog, 'mechanisms'>, id: string): ForgeMechanism => {
    const row = catalog.mechanisms.find(value => value.id === id);
    if (!row) throw Error(t('mapFeatures.missingMechanism'));
    return row;
};
/** 这条挂载属于哪个机关；触发页的「属于机关」和普通复制不带走挂载都读它。 */
export const mapFeatureOfMount = (project: Pick<MapProject, 'features'>, mountId: string): MapFeature | null =>
    (project.features ?? []).find(feature => feature.mounts.some(row => row.id === mountId)) ?? null;

function newToken(project: Pick<MapProject, 'features'>): string {
    const used = new Set((project.features ?? []).map(row => row.token));
    for (;;) {
        const token = 'm' + crypto.randomUUID().replaceAll('-', '').slice(0, 5);
        if (!used.has(token)) return token;
    }
}
const partMounts = (project: MapProject, feature: MapFeature, part: string): MapMount[] => {
    const ids = new Set(feature.mounts.filter(row => row.part === part).map(row => row.id));
    return (project.mounts ?? []).filter(row => ids.has(row.id));
};
/** 部件此刻装着没有：行为部件看挂载，原版事件部件看它那条效果还有没有事件。 */
const partPresent = (project: MapProject, feature: MapFeature, part: string): boolean =>
    partMounts(project, feature, part).length > 0 || featureEventPresent(project, feature.token, part);
const eventOf = (mechanism: Pick<ForgeMechanism, 'parts'>, part: string) => mechanism.parts.find(row => row.id === part)?.event;
/** 原版事件部件要填的空：定义里的默认，盖上值绑定的和 `base`（复制时原来那份）。宿主是它的宿主格子里那个对象。 */
function writeEventPart(
    project: MapProject,
    catalog: Pick<MechanismCatalog, 'gameData'>,
    mechanism: ForgeMechanism,
    feature: MapFeature,
    part: MechanismPart,
    filled: ReadonlyMap<string, readonly LevelObjectSpec[]>,
    given: (value: MechanismValue) => JsonValue | undefined,
    base: Readonly<Record<string, JsonValue>> = {}
): void {
    const defaults = Object.fromEntries(Object.entries(part.event!.inputs).filter(([, value]) => value !== null)) as Record<string, JsonValue>;
    const {inputs} = partInputs(project, mechanism, part.id, filled, given, {...defaults, ...base});
    const hostSlot = mechanism.slots.find(slot => slot.bind.some(bind => bind.part === part.id && 'as' in bind));
    writeFeatureEvent(project, catalog.gameData, feature.token, part.id, part.event!, hostSlot ? filled.get(hostSlot.id)?.[0] : undefined, inputs);
}
const partDocument = (project: MapProject, feature: MapFeature, part: string): GraphDocument | null => {
    const mount = partMounts(project, feature, part)[0];
    return mount ? (mountDefinition(project, mount.behavior)?.document ?? null) : null;
};
const addressOf = (project: MapProject, spec: LevelObjectSpec): string => {
    const located = objectAddress(project, spec);
    if ('reason' in located) throw Error(located.reason);
    return located.address;
};
/** 文档里所有消息卡的名字按 `change` 改写（含复合模块里的卡）；返回新文档，没变就是原文档。 */
function rewriteMessages(document: GraphDocument, change: (name: string) => string): GraphDocument {
    let changed = false;
    const next = deepCopyForgeJson(document);
    const visit = (value: unknown): void => {
        if (Array.isArray(value)) {
            for (const row of value) visit(row);
            return;
        }
        if (!isRecord(value)) return;
        if (
            typeof value.capabilityId === 'string' &&
            mechanismMessageCapabilities.includes(value.capabilityId) &&
            isRecord(value.parameters) &&
            typeof value.parameters.message === 'string'
        ) {
            const name = change(value.parameters.message);
            if (name !== value.parameters.message) {
                value.parameters.message = name;
                changed = true;
            }
        }
        for (const child of Object.values(value)) visit(child);
    };
    visit(next);
    return changed ? readGraphDocument(next) : document;
}
const withToken = (document: GraphDocument, from: string, to: string): GraphDocument => {
    const prefix = mechanismInstancePrefix(from);
    return rewriteMessages(document, name => (name.startsWith(prefix) ? mechanismInstancePrefix(to) + name.slice(prefix.length) : name));
};
function setCardMessage(document: GraphDocument, node: string, name: string): GraphDocument {
    const next = deepCopyForgeJson(document),
        card = next.graph.nodes.find(row => row.id === node);
    if (!card) throw Error(t('mapFeatures.partChanged', {name: behaviorDisplayName(document)}));
    card.parameters = {...card.parameters, message: name};
    return readGraphDocument(next);
}
function slotFill(slot: MechanismSlot, objects: readonly LevelObjectSpec[] | undefined): readonly LevelObjectSpec[] {
    const label = templateCopy(slot.label);
    if (!objects?.length) {
        if (slot.optional) return [];
        throw Error(t('mapFeatures.slotEmpty', {slot: label}));
    }
    if (!slot.many && objects.length > 1) throw Error(t('mapFeatures.slotOne', {slot: label}));
    const wrong = objects.find(row => !slot.accepts.includes(row.category));
    if (wrong) throw Error(t('mapFeatures.slotKind', {slot: label, object: wrong.name}));
    return objects;
}
/** 单选格子的部件锁到那个对象上（和手挂模板同一条 `lockToHost`）；一组对象共用的文档和整关不锁。原来的锁不留。 */
function lockedToHost(project: MapProject, document: GraphDocument, spec: LevelObjectSpec, many: boolean): GraphDocument {
    const {host: _old, ...layout} = document.layout,
        free = {...document, layout};
    const locked = many || !mapHostLockable(spec.category) ? free : lockToHost(hostRequest(spec, addressOf(project, spec)), free);
    const problem = mountProblem(spec, locked);
    if (problem) throw Error(problem);
    return locked;
}

/** 部件里由空决定的终端指令位，按挂载点名的终端从空位里分配（`except` 的挂载占的位不算）：同一台终端放几个机关不撞位。 */
const withCommandSlots = (
    project: MapProject,
    document: GraphDocument,
    inputs: Readonly<Record<string, JsonValue>>,
    except?: ReadonlySet<string>
): Record<string, JsonValue> => ({...inputs, ...allocateTerminalCommandSlots(project, document, inputs, except)});

/** 部件文档里收发本机关消息的卡换成这个实例的名字：`local` 用实例号，`choice` 用作者给的全关名字（null 为本机关内）。 */
function namedMessages(document: GraphDocument, mechanism: ForgeMechanism, feature: MapFeature, part: string, names: MechanismFill['messages']): GraphDocument {
    for (const message of mechanism.messages)
        for (const card of message.cards.filter(row => row.part === part)) {
            const named = names?.[message.id];
            if (message.scope === 'choice' && named !== undefined && named !== null && !named.trim())
                throw Error(t('mapFeatures.messageEmpty', {message: templateCopy(message.label)}));
            document = setCardMessage(
                document,
                card.node,
                message.scope === 'choice' && named ? named.trim() : mechanismInstanceMessage(feature.token, message.id)
            );
        }
    return document;
}
/** 一个部件要填的空：数值（作者单位换成存的单位）和格子里对象的地址。`many` 格子绑的空每条挂载各填各的（`spread`）。 */
function partInputs(
    project: MapProject,
    mechanism: ForgeMechanism,
    part: string,
    filled: ReadonlyMap<string, readonly LevelObjectSpec[]>,
    given: (value: MechanismValue) => JsonValue | undefined,
    base: Readonly<Record<string, JsonValue>> = {}
): {inputs: Record<string, JsonValue>; spread: {input: string; objects: readonly LevelObjectSpec[]} | null} {
    const inputs: Record<string, JsonValue> = {...base};
    for (const value of mechanism.values)
        for (const bind of value.bind)
            if (bind.part === part) {
                const now = given(value) ?? (inputs[bind.input] === undefined ? value.default : undefined);
                if (now !== undefined && now !== null) inputs[bind.input] = mechanismBindStored(value, bind, now);
                // 资源（波次、目标、敌人）不用模板默认：这个部件装着就必须选了，复制沿用原来那份。
                if (value.resource && !value.optional && !mechanismValueFilled(value, inputs[bind.input]))
                    throw Error(t('mapFeatures.valueEmpty', {value: templateCopy(value.label)}));
            }
    let spread: {input: string; objects: readonly LevelObjectSpec[]} | null = null;
    for (const slot of mechanism.slots)
        for (const bind of slot.bind) {
            if (bind.part !== part || !('input' in bind)) continue;
            if (slot.many) spread = {input: bind.input, objects: filled.get(slot.id)!};
            else inputs[bind.input] = addressOf(project, slotObject(slot, filled));
        }
    return {inputs, spread};
}
/** 单选格子此刻要填的对象：空着的回落格子填它回落到的那个格子的对象。 */
const slotObject = (slot: MechanismSlot, filled: ReadonlyMap<string, readonly LevelObjectSpec[]>): LevelObjectSpec =>
    filled.get(slot.id)![0] ?? filled.get(slot.fallback!)![0]!;
/** 一个部件进库并挂上：宿主是整关或它的宿主格子里的对象；有先后的格子给每条挂载写第几个、一共几个。返回进库的文档。 */
function mountPart(
    project: MapProject,
    mechanism: ForgeMechanism,
    feature: MapFeature,
    part: MechanismPart,
    document: GraphDocument,
    filled: ReadonlyMap<string, readonly LevelObjectSpec[]>,
    planned: ReturnType<typeof partInputs>
): GraphDocument {
    const hostSlot = mechanism.slots.find(slot => slot.bind.some(bind => bind.part === part.id && 'as' in bind));
    const hosts: readonly LevelObjectSpec[] = part.host === 'level' ? [{category: 'level', target: 'level', name: project.name}] : filled.get(hostSlot!.id)!;
    const many = !!hostSlot?.many,
        {inputs, spread} = planned;
    for (const host of hosts) document = lockedToHost(project, document, host, many);
    const {library, behaviorId} = libraryWith(project, document);
    project.behaviors = library;
    hosts.forEach((host, index) => {
        const hostId = ensureLevelObject(project, host).id;
        const ordered = hostSlot?.order ? {...inputs, [hostSlot.order.position]: index + 1, [hostSlot.order.count]: hosts.length} : inputs;
        // 一组对象填进一个空：同一份文档每个对象一条挂载，各填各的。
        for (const row of spread ? spread.objects : [null]) {
            const own = row ? {...ordered, [spread!.input]: addressOf(project, row)} : ordered;
            feature.mounts.push({id: addMount(project, behaviorId, hostId, withCommandSlots(project, document, own)).id, part: part.id});
        }
    });
    return document;
}
/** 新装上的部件的变量卡接到本机关那条关卡变量：已经装着的部件有同一行的卡就接它，否则新建（`local`）或按名字接全关的（`level`）。 */
function joinVariables(
    project: MapProject,
    mechanism: ForgeMechanism,
    feature: MapFeature,
    added: ReadonlyMap<string, GraphDocument>,
    present: (part: string) => GraphDocument | null,
    variableName: (declaration: string) => string
): void {
    for (const variable of mechanism.variables) {
        const fresh = variable.cards.filter(card => added.has(card.part));
        if (!fresh.length) continue;
        const anchor = variable.cards.find(card => !added.has(card.part) && present(card.part));
        let with_: {behavior: string; node: string};
        let rest = fresh;
        if (anchor) with_ = {behavior: present(anchor.part)!.id, node: anchor.node};
        else {
            const [first] = fresh,
                document = added.get(first!.part)!,
                declaration = levelDeclaration(document, first!.node)!;
            const shared = variable.policy === 'level' ? levelVariablesFor(project, declaration.type!).find(row => row.name === declaration.name) : undefined;
            const choice: LevelVariableChoice = shared
                ? {id: shared.id}
                : {name: variable.policy === 'local' ? variableName(declaration.name) : declaration.name};
            const row = bindBehaviorDeclaration(project, document.id, first!.node, choice);
            if (variable.policy === 'local') feature.created.variables.push(row.id);
            with_ = {behavior: document.id, node: first!.node};
            rest = fresh.slice(1);
        }
        for (const card of rest) bindBehaviorDeclaration(project, added.get(card.part)!.id, card.node, {with: with_});
    }
}
/** 放下和复制的共同部分：`documents` 是每个部件一份还没进库的文档。可选格子空着、可选值没填的部件不装。
 *  全部写在传进来的工程上，失败时调用方丢弃草稿。 */
function install(
    project: MapProject,
    catalog: Pick<MechanismCatalog, 'templates' | 'gameData'>,
    mechanism: ForgeMechanism,
    feature: MapFeature,
    documents: ReadonlyMap<string, GraphDocument>,
    fill: MechanismFill,
    variableName: (declaration: string) => string,
    baseInputs: ReadonlyMap<string, Readonly<Record<string, JsonValue>>> = new Map(),
    rowSeeds: ReadonlyMap<string, GraphDocument> = new Map()
): void {
    const given = (value: MechanismValue): JsonValue | undefined => {
        if (fill.values?.[value.id] !== undefined) return fill.values[value.id];
        if (!value.bind.length) return undefined;
        const bind = value.bind[0]!,
            stored = baseInputs.get(bind.part)?.[bind.input];
        return stored === undefined ? undefined : mechanismValueAuthored(value, stored);
    };
    const valueOf = (id: string) => {
        const value = mechanism.values.find(row => row.id === id)!;
        return given(value) ?? value.default;
    };
    // 这次不问的格子（选了门就不问终端）不用填，填了也不用。
    const filled = new Map(mechanism.slots.map(slot => [slot.id, mechanismSlotAsked(mechanism, slot, valueOf) ? slotFill(slot, fill.slots[slot.id]) : []]));
    const absent = mechanismAbsentParts(mechanism, slot => filled.get(slot)!.length > 0, valueOf);
    requireSomePart(mechanism, absent);
    const added = new Map<string, GraphDocument>();
    // 按行挂的部件这里不挂：常驻部件挂好之后由 `applyRows` 按行建。
    const rowParts = mechanismRowParts(mechanism);
    for (const part of mechanism.parts) {
        if (absent.has(part.id) || rowParts.has(part.id)) continue;
        if (part.event) {
            writeEventPart(project, catalog, mechanism, feature, part, filled, value => fill.values?.[value.id], baseInputs.get(part.id));
            continue;
        }
        const document = namedMessages(documents.get(part.id)!, mechanism, feature, part.id, fill.messages);
        const planned = partInputs(project, mechanism, part.id, filled, value => fill.values?.[value.id], baseInputs.get(part.id));
        added.set(part.id, mountPart(project, mechanism, feature, part, document, filled, planned));
    }
    joinVariables(project, mechanism, feature, added, () => null, variableName);
    (project.features ??= []).push(feature);
    if (mechanism.rows) applyRows(project, catalog, mechanism, feature, fill.rows ?? [], rowSeeds);
    syncSilentSenders(project, catalog, mechanism, feature);
}
/** 定义要求至少装一个的那几个部件（`requireAny`）这次一个都不装：拒绝，说那句话。 */
function requireSomePart(mechanism: ForgeMechanism, absent: ReadonlySet<string>): void {
    if (mechanism.requireAny && mechanism.requireAny.parts.every(part => absent.has(part))) throw Error(templateCopy(mechanism.requireAny.message));
}
/** 一张发本机关内消息的卡是不是这次没人收：收这条消息的卡全在没装的部件里（不选门时的「开门」、不选每步警报时的「前进一步」）。 */
function silentSender(project: MapProject, catalog: Pick<MechanismCatalog, 'templates'>, mechanism: ForgeMechanism, feature: MapFeature, card: MechanismCard) {
    const message = mechanism.messages.find(row => row.scope === 'local' && row.cards.some(value => value.part === card.part && value.node === card.node));
    const sends = (row: MechanismCard) => templateNode(catalog, mechanism, row)?.capabilityId === forgeVariableCapabilityIds.emit;
    return !!message && sends(card) && !message.cards.some(row => !sends(row) && partPresent(project, feature, row.part));
}
const templateNode = (catalog: Pick<MechanismCatalog, 'templates'>, mechanism: ForgeMechanism, card: MechanismCard) =>
    catalog.templates
        .find(row => row.id === mechanism.parts.find(part => part.id === card.part)?.template)
        ?.document.graph.nodes.find(node => node.id === card.node);
/** 没人收的本机关消息不发：发它的卡从装着的部件文档里拿掉，前后的执行线直接接上；收它的部件装上后照模板把卡放回原处。
 *  按行挂的部件不在此列（一种部件可能有几份文档）。 */
function syncSilentSenders(project: MapProject, catalog: Pick<MechanismCatalog, 'templates'>, mechanism: ForgeMechanism, feature: MapFeature): void {
    const rowParts = mechanismRowParts(mechanism);
    for (const message of mechanism.messages)
        for (const card of message.cards) {
            if (message.scope !== 'local' || rowParts.has(card.part)) continue;
            const document = partDocument(project, feature, card.part),
                original = templateNode(catalog, mechanism, card);
            if (!document || original?.capabilityId !== forgeVariableCapabilityIds.emit) continue;
            const silent = silentSender(project, catalog, mechanism, feature, card),
                has = document.graph.nodes.some(node => node.id === card.node);
            if (silent === has)
                project.behaviors = replaceBehaviorDocument(
                    project.behaviors!,
                    silent ? withoutCard(document, card.node) : withCard(document, catalog, mechanism, feature, card, message.id)
                );
        }
}
type Edge = GraphDocument['graph']['edges'][number];
const sameEnd = (a: Edge['from'], b: Edge['from']) => a.node === b.node && a.port === b.port;
/** 拿掉一张发消息卡：进它的执行线直接接到它后面。 */
function withoutCard(document: GraphDocument, node: string): GraphDocument {
    const next = deepCopyForgeJson(document),
        edges = next.graph.edges;
    const into = edges.filter(edge => edge.to.node === node && edge.to.port === 'in'),
        out = edges.filter(edge => edge.from.node === node && edge.from.port === 'next');
    next.graph.edges = [
        ...edges.filter(edge => edge.from.node !== node && edge.to.node !== node),
        ...into.flatMap(a => out.map(b => ({from: a.from, to: b.to})))
    ];
    next.graph.nodes = next.graph.nodes.filter(row => row.id !== node);
    if (next.layout.nodes) delete next.layout.nodes[node];
    return readGraphDocument(next);
}
/** 照模板放回那张卡：模板里连着它、另一头还在的线接回去，拿掉时接上的那条直通线去掉。消息名用本实例的。 */
function withCard(
    document: GraphDocument,
    catalog: Pick<MechanismCatalog, 'templates'>,
    mechanism: ForgeMechanism,
    feature: MapFeature,
    card: MechanismCard,
    message: string
): GraphDocument {
    const template = catalog.templates.find(row => row.id === mechanism.parts.find(part => part.id === card.part)!.template)!.document,
        next = deepCopyForgeJson(document),
        node = deepCopyForgeJson(template.graph.nodes.find(row => row.id === card.node)!);
    node.parameters = {...node.parameters, message: mechanismInstanceMessage(feature.token, message)};
    const there = (id: string) => id === card.node || next.graph.nodes.some(row => row.id === id);
    const touching = template.graph.edges.filter(
        edge => (edge.from.node === card.node || edge.to.node === card.node) && there(edge.from.node) && there(edge.to.node)
    );
    const into = touching.filter(edge => edge.to.node === card.node && edge.to.port === 'in'),
        out = touching.filter(edge => edge.from.node === card.node && edge.from.port === 'next');
    next.graph.nodes = [...next.graph.nodes, node];
    next.graph.edges = [
        ...next.graph.edges.filter(edge => !into.some(a => out.some(b => sameEnd(edge.from, a.from) && sameEnd(edge.to, b.to)))),
        ...deepCopyForgeJson(touching)
    ];
    const at = template.layout.nodes?.[card.node];
    if (at) next.layout = {...next.layout, nodes: {...next.layout.nodes, [card.node]: at}};
    return readGraphDocument(next);
}
const newFeature = (project: MapProject, mechanism: ForgeMechanism, fill: MechanismFill): MapFeature => ({
    id: `feature:${crypto.randomUUID()}`,
    name: fill.name,
    mechanism: mechanism.id,
    token: newToken(project),
    mounts: [],
    created: {variables: [], objects: [...(fill.objects ?? [])]}
});

/** 一个部件从模板新建的文档（还没进库）。 */
function freshPart(catalog: Pick<MechanismCatalog, 'templates'>, part: MechanismPart, language?: string): GraphDocument {
    const template = catalog.templates.find(row => row.id === part.template);
    if (!template) throw Error(t('mapFeatures.missingMechanism'));
    return instantiateForgeTemplate(template, crypto.randomUUID(), language);
}
/** 表单与对话给的值写成存的样子：玩家看得到的那句话包成文字资源。 */
const fillValues = (catalog: MechanismCatalog, mechanism: ForgeMechanism, fill: MechanismFill): MechanismFill =>
    fill.values
        ? {
              ...fill,
              values: Object.fromEntries(
                  Object.entries(fill.values).map(([id, given]) => {
                      const row = mechanism.values.find(value => value.id === id);
                      return [id, row ? mechanismValueText(catalog, mechanism, row, given) : given];
                  })
              )
          }
        : fill;
/** 放下一个机关：格子必须填满（表单没填完不创建，所以没有「无挂载的草稿」）。行为、挂载、变量都是普通内容。 */
export function placeMapFeature(project: MapProject, catalog: MechanismCatalog, mechanismId: string, fill: MechanismFill, language?: string): MapFeature {
    const mechanism = mechanismOf(catalog, mechanismId),
        feature = newFeature(project, mechanism, fill);
    const rowParts = mechanismRowParts(mechanism);
    const documents = new Map(mechanism.parts.filter(part => !rowParts.has(part.id) && !part.event).map(part => [part.id, freshPart(catalog, part, language)]));
    install(project, catalog, mechanism, feature, documents, fillValues(catalog, mechanism, fill), name => `${fill.name} · ${name}`);
    return feature;
}
/** 复制到别的地方：新实例号、新文档、新挂载，`local` 变量新建；文档照作者改过的那份复制。格子由表单重选。 */
export function copyMapFeature(project: MapProject, catalog: MechanismCatalog, featureId: string, fill: MechanismFill): MapFeature {
    const source = featureOf(project, featureId),
        mechanism = mechanismOf(catalog, source.mechanism),
        feature = newFeature(project, mechanism, fill);
    const documents = new Map<string, GraphDocument>(),
        baseInputs = new Map<string, Record<string, JsonValue>>(),
        rowSeeds = new Map<string, GraphDocument>();
    const slotInputs = new Set(mechanism.slots.flatMap(slot => slot.bind.flatMap(bind => ('input' in bind ? [bind.part + '\0' + bind.input] : []))));
    const optional = mechanismOptionalParts(mechanism),
        rowParts = mechanismRowParts(mechanism);
    for (const part of mechanism.parts) {
        // 原版事件部件按原来那条效果此刻的空重写一条（宿主由表单重选）。
        if (part.event) {
            baseInputs.set(part.id, featureEventInputs(project, source.token, part.id, part.event));
            continue;
        }
        const document = partDocument(project, source, part.id);
        if (rowParts.has(part.id)) {
            if (document) rowSeeds.set(part.id, withToken({...deepCopyForgeJson(document), id: crypto.randomUUID()}, source.token, feature.token));
            continue;
        }
        // 原来没装的可选部件：表单这次填了就从模板新建一份。
        if (!document) {
            if (!optional.has(part.id)) throw Error(t('mapFeatures.partChanged', {name: source.name}));
            documents.set(part.id, freshPart(catalog, part));
            continue;
        }
        documents.set(part.id, withToken({...deepCopyForgeJson(document), id: crypto.randomUUID()}, source.token, feature.token));
        const kept = Object.entries(partMounts(project, source, part.id)[0]!.inputs ?? {}).filter(([id]) => !slotInputs.has(part.id + '\0' + id));
        if (kept.length) baseInputs.set(part.id, Object.fromEntries(kept));
    }
    const messages = Object.fromEntries(
        mechanism.messages
            .filter(row => row.scope === 'choice')
            .map(row => {
                const now = mapFeatureMessage(project, source, row);
                return [row.id, fill.messages?.[row.id] !== undefined ? fill.messages[row.id]! : now && now.scope === 'level' ? now.name : null];
            })
    );
    const rows = fill.rows ?? (mechanism.rows ? mapFeatureRows(project, source, mechanism).map(rowFillOf) : undefined);
    // 不写进空的选项值没有挂载可抄：按原来装着哪个部件读出来，表单没改就沿用。
    const gates = Object.fromEntries(
        mechanism.values.filter(value => !value.bind.length).map(value => [value.id, mapFeatureValue(project, source, value, mechanism)!])
    );
    const filled = fillValues(catalog, mechanism, fill);
    install(
        project,
        catalog,
        mechanism,
        feature,
        documents,
        {...filled, values: {...gates, ...filled.values}, messages, ...(rows ? {rows} : {})},
        name => name,
        baseInputs,
        rowSeeds
    );
    return feature;
}

export interface MapFeatureSlotValue {
    category: MapLevelObject['category'];
    target: string;
    name: string;
    /** 对象已经不在这一关：面板标红，重选即修复。 */
    gone: boolean;
}
/** 格子此刻的值：`as:'host'` 读挂载的宿主，`input` 读挂载填的地址。全部派生，不另存。回落格子填的和它回落到的格子是同一个对象时算空着，
 *  所以要给 `mechanism`。 */
export function mapFeatureSlotValue(
    project: MapProject,
    feature: MapFeature,
    slot: MechanismSlot,
    mechanism: Pick<ForgeMechanism, 'slots'>
): MapFeatureSlotValue[] {
    const rows = slotRows(project, feature, slot),
        target = slot.fallback ? mechanism.slots.find(row => row.id === slot.fallback) : undefined;
    if (!target) return rows;
    const own = slotRows(project, feature, target)[0];
    return rows.filter(row => !own || row.category !== own.category || row.target !== own.target);
}
function slotRows(project: MapProject, feature: MapFeature, slot: MechanismSlot): MapFeatureSlotValue[] {
    // 读第一条还装着的绑定：由选项决定装不装的部件没装时没有挂载、没有事件。
    const bind = slot.bind.find(row => partPresent(project, feature, row.part)) ?? slot.bind[0]!,
        rows: MapFeatureSlotValue[] = [];
    if ('as' in bind && !partMounts(project, feature, bind.part).length) {
        const object = featureEventObject(project, feature.token, bind.part);
        return object ? [object] : [];
    }
    const mounts = partMounts(project, feature, bind.part);
    // 有先后的格子按每条挂载记的「第几个」排。
    if (slot.order) {
        const position = (mount: MapMount) => Number(mount.inputs?.[slot.order!.position] ?? 0);
        mounts.sort((a, b) => position(a) - position(b));
    }
    for (const mount of mounts) {
        if ('as' in bind) {
            const object = project.levelObjects.find(row => row.id === mount.host);
            if (object) rows.push({category: object.category, target: object.target, name: object.name, gone: levelObjectTargetGone(project, object)});
        } else {
            const document = mountDefinition(project, mount.behavior)?.document,
                input = document?.inputs?.find(row => row.id === bind.input);
            const reference = document && input ? parseMapObjectReference(mountInputValue(document, mount, input)) : null;
            if (reference)
                rows.push({
                    category: reference.category as MapLevelObject['category'],
                    target: reference.objectId,
                    name: reference.name,
                    gone: levelObjectTargetGone(project, {category: reference.category as MapLevelObject['category'], target: reference.objectId})
                });
        }
    }
    return rows;
}
/** 数值此刻的值（作者单位）。不写进空的选项值（`bind` 为空）从装着哪个部件读出来，要给 `mechanism`。 */
export function mapFeatureValue(
    project: MapProject,
    feature: MapFeature,
    value: Pick<MechanismValue, 'bind' | 'unit'> & Partial<MechanismValue>,
    mechanism?: Pick<ForgeMechanism, 'parts' | 'values'>
): JsonValue | undefined {
    if (!value.bind.length) return mechanism ? mechanismGateValue(mechanism, value as MechanismValue, part => partPresent(project, feature, part)) : undefined;
    // 读第一条还装着的绑定：可选部件没装时没有挂载。原版事件部件从它那条效果读。
    const bind = value.bind.find(row => partPresent(project, feature, row.part)) ?? value.bind[0]!,
        mount = partMounts(project, feature, bind.part)[0];
    if (!mount && featureEventPresent(project, feature.token, bind.part)) return featureEventInput(project, feature.token, bind.part, bind.input);
    const document = mount && mountDefinition(project, mount.behavior)?.document,
        input = document?.inputs?.find(row => row.id === bind.input);
    const stored = document && input ? mountInputValue(document, mount!, input) : undefined;
    return stored === undefined ? undefined : mechanismValueAuthored(value, stored);
}
/** 消息此刻的名字和范围：名字带本实例前缀就是本机关内。 */
export function mapFeatureMessage(project: MapProject, feature: MapFeature, message: MechanismMessage): {scope: 'local' | 'level'; name: string} | null {
    // 读第一张还装着的卡：可选部件没装时它的卡不在。
    const card = message.cards.find(row => partDocument(project, feature, row.part)) ?? message.cards[0]!,
        node = partDocument(project, feature, card.part)?.graph.nodes.find(row => row.id === card.node);
    const name = node?.parameters?.message;
    if (typeof name !== 'string') return null;
    return {scope: name.startsWith(mechanismInstancePrefix(feature.token)) ? 'local' : 'level', name};
}
/** 作者在流程图里改掉了定义绑定的空或卡：对应的格子显示「已改动，请拆开」。 */
export function mapFeatureEdited(project: MapProject, feature: MapFeature, mechanism: ForgeMechanism): {slots: string[]; values: string[]; messages: string[]} {
    // 没装的可选部件不算改动：它本来就没有挂载。
    // 没装的可选部件、没有行用到的按行部件都不算改动：它们本来就没有挂载。
    const optional = mechanismOptionalParts(mechanism),
        rowParts = mechanismRowParts(mechanism),
        missing = (part: string) => !partPresent(project, feature, part) && (optional.has(part) || rowParts.has(part));
    // 原版事件部件的空都在那条效果上：效果还在就算有（作者在效果表单里删掉它才算改动）。
    const hasInput = (part: string, input: string) =>
        missing(part) ||
        (eventOf(mechanism, part) ? partPresent(project, feature, part) : false) ||
        (partMounts(project, feature, part).length > 0 &&
            partMounts(project, feature, part).every(mount => mountDefinition(project, mount.behavior)?.document.inputs?.some(row => row.id === input)));
    const cardNode = (card: MechanismCard) => partDocument(project, feature, card.part)?.graph.nodes.find(row => row.id === card.node);
    // 没人收时拿掉的发消息卡（`syncSilentSenders`）不算改动：装着的部件里没有一张收这条本机关消息的卡。
    const unheard = (message: MechanismMessage) =>
        message.scope === 'local' &&
        !message.cards.some(card => {
            const node = cardNode(card);
            return node && node.capabilityId !== forgeVariableCapabilityIds.emit;
        });
    const hasCard = (part: string, node: string) => missing(part) || !!cardNode({part, node});
    return {
        slots: mechanism.slots
            .filter(slot =>
                slot.bind.some(bind => ('as' in bind ? !missing(bind.part) && !partPresent(project, feature, bind.part) : !hasInput(bind.part, bind.input)))
            )
            .map(row => row.id),
        values: mechanism.values.filter(value => value.bind.some(bind => !hasInput(bind.part, bind.input))).map(row => row.id),
        messages: mechanism.messages.filter(message => !unheard(message) && message.cards.some(card => !hasCard(card.part, card.node))).map(row => row.id)
    };
}

/** 改格子：一笔改全部绑定的宿主或要填的空。一组对象按差异增删挂载，没动的对象挂载不变。 */
export function setMapFeatureSlot(
    project: MapProject,
    catalog: MechanismCatalog,
    featureId: string,
    slotId: string,
    objects: readonly LevelObjectSpec[]
): void {
    const feature = featureOf(project, featureId),
        mechanism = mechanismOf(catalog, feature.mechanism);
    const slot = mechanism.slots.find(row => row.id === slotId);
    if (!slot) throw unknownPart('unknownSlot', slotId, mechanism.slots);
    slotFill(slot, objects);
    // 空着的回落格子填的是这个格子的对象：这个格子换了，它们跟着换。空着的回落格子自己填回落到的那个对象。
    const followers = mechanism.slots.filter(row => row.fallback === slotId && !mapFeatureSlotValue(project, feature, row, mechanism).length);
    const fallback = slot.fallback && !objects.length ? mechanism.slots.find(row => row.id === slot.fallback) : undefined;
    if (fallback) objects = mapFeatureSlotValue(project, feature, fallback, mechanism).map(specOf);
    const sync = optionalPartSync(project, catalog, feature, mechanism, {slots: {[slotId]: objects}, values: {}});
    for (const bind of slot.bind) {
        const mounts = partMounts(project, feature, bind.part),
            first = mounts[0];
        // 刚拿掉或这次才装的可选部件：前者没挂载可改，后者装的时候已经用了这批对象。
        if (sync.skip.has(bind.part)) continue;
        // 原版事件部件：移到新宿主上重写一条，空沿用此刻的。
        const event = eventOf(mechanism, bind.part);
        if (event) {
            if (!featureEventPresent(project, feature.token, bind.part)) throw Error(t('mapFeatures.partChanged', {name: feature.name}));
            writeFeatureEvent(
                project,
                catalog.gameData,
                feature.token,
                bind.part,
                event,
                objects[0],
                featureEventInputs(project, feature.token, bind.part, event)
            );
            continue;
        }
        if (!first) throw Error(t('mapFeatures.partChanged', {name: feature.name}));
        const add = (host: string, inputs?: Record<string, JsonValue>) =>
            feature.mounts.push({id: addMount(project, first.behavior, host, inputs).id, part: bind.part});
        const drop = (mount: MapMount) => {
            project.mounts = project.mounts.filter(row => row.id !== mount.id);
            feature.mounts = feature.mounts.filter(row => row.id !== mount.id);
        };
        if ('as' in bind) {
            const document = mountDefinition(project, first.behavior)!.document;
            const locked = lockedToHost(project, document, objects[0]!, !!slot.many);
            for (const object of objects) lockedToHost(project, document, object, !!slot.many);
            if (project.behaviors) project.behaviors = replaceBehaviorDocument(project.behaviors, locked);
            const wanted = objects.map(object => ensureLevelObject(project, object).id);
            if (!slot.many) {
                first.host = wanted[0]!;
                continue;
            }
            for (const mount of mounts) if (!wanted.includes(mount.host)) drop(mount);
            for (const host of wanted) if (!mounts.some(mount => mount.host === host)) add(host, first.inputs);
            // 有先后的格子：按这次的顺序重写每条挂载的第几个和一共几个。
            if (slot.order)
                for (const mount of partMounts(project, feature, bind.part)) {
                    setMountInput(project, mount.id, slot.order.position, wanted.indexOf(mount.host) + 1);
                    setMountInput(project, mount.id, slot.order.count, wanted.length);
                }
        } else {
            const addresses = objects.map(object => addressOf(project, object)),
                document = mountDefinition(project, first.behavior)!.document;
            if (!slot.many) {
                for (const mount of mounts) {
                    setMountInput(project, mount.id, bind.input, addresses[0]!);
                    for (const [input, value] of Object.entries(withCommandSlots(project, document, mount.inputs ?? {}, new Set([mount.id]))))
                        setMountInput(project, mount.id, input, value);
                }
                continue;
            }
            for (const mount of mounts) if (!addresses.includes(mount.inputs?.[bind.input] as string)) drop(mount);
            for (const address of addresses)
                if (!mounts.some(mount => mount.inputs?.[bind.input] === address))
                    add(first.host, withCommandSlots(project, document, {...first.inputs, [bind.input]: address}));
        }
    }
    sync.install();
    for (const row of followers) setMapFeatureSlot(project, catalog, featureId, row.id, []);
    pruneLevelObjects(project);
}
/** 改数值（一笔可以改几个：选项换成要装新部件的那一项时，连同新部件要的值一起给）：写进所有绑定挂载的空；写不进卡字段的值在这里拒绝，
 *  不留到导出。可选值清空（null 或空文字）时它绑的部件拿掉，填上时装上；选项值按 `when` 拿掉或装上它决定的部件。
 *  `slots`：选项换成要装新部件的那一项、而新部件挂在一个这次才问的格子上时（触发方式改成门），同一笔给那个格子的对象。 */
export function setMapFeatureValue(
    project: MapProject,
    catalog: MechanismCatalog,
    featureId: string,
    given: Readonly<Record<string, JsonValue>>,
    slots: Readonly<Record<string, readonly LevelObjectSpec[]>> = {}
): void {
    const feature = featureOf(project, featureId),
        mechanism = mechanismOf(catalog, feature.mechanism);
    const values = Object.entries(given).map(([id, authored]) => {
        const row = mechanism.values.find(entry => entry.id === id);
        if (!row) throw unknownPart('unknownValue', id, mechanism.values);
        const value = mechanismValueText(catalog, mechanism, row, authored);
        if (row.choices && !row.choices.some(choice => choice.id === value)) throw Error(t('mapFeatures.valueChoice', {value: templateCopy(row.label)}));
        if (!row.optional && !mechanismValueFilled(row, value)) throw Error(t('mapFeatures.valueEmpty', {value: templateCopy(row.label)}));
        return {row, value};
    });
    for (const [id, objects] of Object.entries(slots)) {
        const slot = mechanism.slots.find(row => row.id === id);
        if (!slot) throw unknownPart('unknownSlot', id, mechanism.slots);
        slotFill(slot, objects);
    }
    const sync = optionalPartSync(project, catalog, feature, mechanism, {slots, values: Object.fromEntries(values.map(({row, value}) => [row.id, value]))});
    // 原版事件部件一个部件重写一次：此刻的空盖上这次改的。
    const events = new Map<string, Record<string, JsonValue>>();
    for (const {row, value} of values)
        for (const bind of row.bind) {
            if (sync.skip.has(bind.part)) continue;
            const event = eventOf(mechanism, bind.part);
            if (event) {
                if (!events.has(bind.part)) events.set(bind.part, featureEventInputs(project, feature.token, bind.part, event));
                events.get(bind.part)![bind.input] = mechanismBindStored(row, bind, value);
                continue;
            }
            for (const mount of partMounts(project, feature, bind.part)) {
                setMountInput(project, mount.id, bind.input, mechanismBindStored(row, bind, value));
                mountedDocument(mountDefinition(project, mount.behavior)!.document, mount);
            }
        }
    for (const [part, inputs] of events) {
        const object = featureEventObject(project, feature.token, part);
        writeFeatureEvent(project, catalog.gameData, feature.token, part, eventOf(mechanism, part)!, object ?? undefined, inputs);
    }
    sync.install();
    pruneLevelObjects(project);
}
/** 一次改格子或数值前后，可选部件要不要装：先把这次起不再装的部件连行为、挂载、变量绑定一起拿掉，
 *  `install` 再把这次起要装的部件从模板装上（用此刻的格子、数值和消息名）。`skip` 是两种部件，调用方不再去改它们的挂载。 */
function optionalPartSync(
    project: MapProject,
    catalog: MechanismCatalog,
    feature: MapFeature,
    mechanism: ForgeMechanism,
    change: {slots: Readonly<Record<string, readonly LevelObjectSpec[]>>; values: Readonly<Record<string, JsonValue>>}
): {skip: Set<string>; install: () => void} {
    const slots = new Map(
        mechanism.slots.map(slot => [
            slot.id,
            change.slots[slot.id] ??
                mapFeatureSlotValue(project, feature, slot, mechanism).map(row => ({category: row.category, target: row.target, name: row.name}))
        ])
    );
    // 此刻的值在拿掉部件之前读好：拿掉的可能正是装着这个值的部件（触发方式从终端换成门时，秒数原来只在终端那条效果上）。
    const values = new Map(
        mechanism.values.map(value => [
            value.id,
            change.values[value.id] !== undefined ? change.values[value.id] : (mapFeatureValue(project, feature, value, mechanism) ?? value.default)
        ])
    );
    const valueOf = (value: MechanismValue): JsonValue | undefined => values.get(value.id);
    const absent = mechanismAbsentParts(
        mechanism,
        slot => slots.get(slot)!.length > 0,
        id => values.get(id)
    );
    requireSomePart(mechanism, absent);
    const optional = mechanismOptionalParts(mechanism),
        present = (part: string) => partPresent(project, feature, part);
    const dropped = mechanism.parts.filter(part => absent.has(part.id) && present(part.id)).map(part => part.id),
        added = mechanism.parts.filter(part => optional.has(part.id) && !absent.has(part.id) && !present(part.id));
    // 消息名在拿掉部件之前读：拿掉的可能正是唯一装着那条消息的部件。
    const names = Object.fromEntries(
        mechanism.messages
            .filter(row => row.scope === 'choice')
            .map(row => {
                const now = mapFeatureMessage(project, feature, row);
                return [row.id, now && now.scope === 'level' ? now.name : null];
            })
    );
    for (const part of dropped) dropPart(project, feature, part);
    return {
        skip: new Set([...dropped, ...added.map(part => part.id), ...[...optional.keys()].filter(part => absent.has(part))]),
        install: () => {
            const documents = new Map<string, GraphDocument>();
            for (const part of added) {
                if (part.event) {
                    writeEventPart(project, catalog, mechanism, feature, part, slots, valueOf);
                    continue;
                }
                const document = namedMessages(freshPart(catalog, part), mechanism, feature, part.id, names);
                documents.set(part.id, mountPart(project, mechanism, feature, part, document, slots, partInputs(project, mechanism, part.id, slots, valueOf)));
            }
            joinVariables(
                project,
                mechanism,
                feature,
                documents,
                part => partDocument(project, feature, part),
                name => `${feature.name} · ${name}`
            );
            syncSilentSenders(project, catalog, mechanism, feature);
        }
    };
}
/** 拿掉一个部件：它的挂载、只有它用的行为、指向那份文档的变量绑定；本机关新建的变量没人绑了也一起删。 */
function dropPart(project: MapProject, feature: MapFeature, part: string): void {
    removeFeatureEvent(project, feature.token, part);
    const owned = new Set(feature.mounts.filter(row => row.part === part).map(row => row.id));
    const behaviors = new Set(project.mounts.filter(row => owned.has(row.id)).map(row => row.behavior));
    project.mounts = project.mounts.filter(row => !owned.has(row.id));
    feature.mounts = feature.mounts.filter(row => !owned.has(row.id));
    dropUnmountedBehaviors(project, behaviors);
    project.variables = project.variables.filter(row => !(feature.created.variables.includes(row.id) && !row.bindings?.length));
    feature.created.variables = feature.created.variables.filter(id => project.variables.some(row => row.id === id));
}
/** 选消息范围：null 是本机关内，字符串是全关名字。只改卡上的 `message`，不存范围字段。 */
export function setMapFeatureMessage(
    project: MapProject,
    catalog: Pick<MechanismCatalog, 'mechanisms'>,
    featureId: string,
    messageId: string,
    name: string | null
): void {
    const feature = featureOf(project, featureId),
        messages = mechanismOf(catalog, feature.mechanism).messages,
        message = messages.find(row => row.id === messageId);
    if (!message || message.scope !== 'choice')
        throw unknownPart(
            'unknownMessage',
            messageId,
            messages.filter(row => row.scope === 'choice')
        );
    if (name !== null && !name.trim()) throw Error(t('mapFeatures.messageEmpty', {message: templateCopy(message.label)}));
    // 没装的可选部件、没有行用到的按行部件没有文档，跳过。
    const mechanism = mechanismOf(catalog, feature.mechanism),
        optional = mechanismOptionalParts(mechanism),
        rowParts = mechanismRowParts(mechanism);
    for (const card of message.cards) {
        const document = partDocument(project, feature, card.part);
        if (!document && (optional.has(card.part) || rowParts.has(card.part))) continue;
        if (!document) throw Error(t('mapFeatures.partChanged', {name: feature.name}));
        project.behaviors = replaceBehaviorDocument(
            project.behaviors!,
            setCardMessage(document, card.node, name ? name.trim() : mechanismInstanceMessage(feature.token, message.id))
        );
    }
}

// ---- 行（`mechanism.rows`）：每行是一条种类部件的挂载，加上它带的几条附带部件的挂载 ----

const levelHost = (project: MapProject): LevelObjectSpec => ({category: 'level', target: 'level', name: project.name});
const specOf = (row: MapFeatureSlotValue): LevelObjectSpec => ({category: row.category, target: row.target, name: row.name});
const rowFillOf = (row: MapFeatureRow): MechanismRowFill => ({
    kind: row.kind,
    object: specOf(row.object),
    values: row.values,
    extras: Object.fromEntries(Object.entries(row.extras).map(([id, value]) => [id, isTextResource(value) ? value : specOf(value)]))
});
const mountRead = (project: MapProject, mount: MapMount, id: string): JsonValue | undefined => {
    const document = mountDefinition(project, mount.behavior)?.document,
        input = document?.inputs?.find(row => row.id === id);
    return document && input ? mountInputValue(document, mount, input) : undefined;
};
const objectOf = (project: MapProject, category: MapLevelObject['category'], target: string, name: string): MapFeatureSlotValue => ({
    category,
    target,
    name,
    gone: levelObjectTargetGone(project, {category, target})
});
/** 这个机关此刻的行，按先后。全部从挂载读：种类看是哪个部件的挂载，对象是挂载的宿主，第几行是 `index` 那个空。 */
export function mapFeatureRows(project: MapProject, feature: MapFeature, mechanism: ForgeMechanism): MapFeatureRow[] {
    const definition = mechanism.rows;
    if (!definition) return [];
    const at = (mount: MapMount) => (definition.index ? Number(mountRead(project, mount, definition.index)) : 0);
    const rows = definition.kinds.flatMap(kind =>
        partMounts(project, feature, kind.part).flatMap(mount => {
            const host = project.levelObjects.find(row => row.id === mount.host);
            if (!host) return [];
            const values = Object.fromEntries(
                kind.values.flatMap(value => {
                    const now = mountRead(project, mount, value.input);
                    return now === undefined ? [] : [[value.id, now]];
                })
            );
            return [{at: at(mount), order: feature.mounts.findIndex(row => row.id === mount.id), kind: kind.id, host, values}];
        })
    );
    return rows
        .sort((a, b) => a.at - b.at || a.order - b.order)
        .map(row => ({
            kind: row.kind,
            object: objectOf(project, row.host.category, row.host.target, row.host.name),
            values: row.values,
            extras: Object.fromEntries(
                definition.extras.flatMap((extra): [string, TextResourceContract | MapFeatureSlotValue][] => {
                    const mount = partMounts(project, feature, extra.part).find(value => at(value) === row.at),
                        now = mount && mountRead(project, mount, extra.input);
                    if (now === undefined) return [];
                    if (!extra.accepts)
                        return [[extra.id, isTextResource(now) ? readTextResource(now) : singleTextResource(String(now), textLanguageOf(getLanguage()))]];
                    const reference = parseMapObjectReference(now);
                    return reference
                        ? [[extra.id, objectOf(project, reference.category as MapLevelObject['category'], reference.objectId, reference.name)]]
                        : [];
                })
            )
        }));
}
/** 把机关的行换成 `rows`：增、删、改、排序都是这一个动作。文档一种部件一份，按需建、没行用了就去掉（作者在流程图里改过的那份只要还有行用就留着）；
 *  挂载每行重建。`seeds` 是复制机关时带过来的文档，建文档时先用它。 */
function applyRows(
    project: MapProject,
    catalog: Pick<MechanismCatalog, 'templates'>,
    mechanism: ForgeMechanism,
    feature: MapFeature,
    rows: readonly MechanismRowFill[],
    seeds: ReadonlyMap<string, GraphDocument> = new Map()
): void {
    const definition = mechanism.rows!,
        label = templateCopy(definition.label);
    if (!rows.length) throw Error(t('mapFeatures.rowsEmpty', {rows: label}));
    const rowParts = mechanismRowParts(mechanism),
        behaviors = new Map<string, string>();
    const templateOf = (part: string) => {
        const template = catalog.templates.find(row => row.id === mechanism.parts.find(value => value.id === part)!.template);
        if (!template) throw Error(t('mapFeatures.missingMechanism'));
        return template;
    };
    // 一种部件各行共用一份文档；要把宿主写进文档的宿主（物品）一个对象一份，各自锁到那个对象上。
    const keyOf = (part: string, host: Pick<LevelObjectSpec, 'category' | 'target'>) =>
        hostLockWritesDocument(host.category, templateOf(part).document) ? [part, host.category, host.target].join('\0') : part;
    for (const mount of feature.mounts.filter(row => rowParts.has(row.part))) {
        const row = project.mounts.find(value => value.id === mount.id),
            host = row && project.levelObjects.find(value => value.id === row.host);
        if (row && host && !behaviors.has(keyOf(mount.part, host))) behaviors.set(keyOf(mount.part, host), row.behavior);
    }
    const before = new Set(behaviors.values()),
        owned = new Set(feature.mounts.filter(row => rowParts.has(row.part)).map(row => row.id));
    project.mounts = (project.mounts ?? []).filter(row => !owned.has(row.id));
    feature.mounts = feature.mounts.filter(row => !owned.has(row.id));
    const behaviorOf = (part: string, host: LevelObjectSpec): string => {
        const key = keyOf(part, host),
            own = key !== part,
            known = behaviors.get(key);
        if (known) {
            const problem = mountProblem(host, mountDefinition(project, known)!.document);
            if (problem) throw Error(problem);
            return known;
        }
        const template = templateOf(part),
            seed = seeds.get(part);
        let document = seed ? {...deepCopyForgeJson(seed), id: own ? crypto.randomUUID() : seed.id} : instantiateForgeTemplate(template, crypto.randomUUID());
        for (const message of mechanism.messages)
            for (const card of message.cards.filter(row => row.part === part)) {
                const shared = message.scope === 'choice' ? mapFeatureMessage(project, feature, message) : null;
                document = setCardMessage(document, card.node, shared?.scope === 'level' ? shared.name : mechanismInstanceMessage(feature.token, message.id));
            }
        document = lockedToHost(project, document, host, !own);
        const {library, behaviorId} = libraryWith(project, document);
        project.behaviors = library;
        for (const variable of mechanism.variables) {
            const first = variable.cards[0]!,
                owner = partDocument(project, feature, first.part);
            for (const card of variable.cards.filter(row => row.part === part))
                if (owner) bindBehaviorDeclaration(project, document.id, card.node, {with: {behavior: owner.id, node: first.node}});
        }
        behaviors.set(key, behaviorId);
        return behaviorId;
    };
    // 机关的值是从已有挂载读出来的（编辑中的草稿对象），写进新挂载前先取成普通值。
    const shared = (part: string): Record<string, JsonValue> =>
        Object.fromEntries(
            mechanism.values.flatMap(value => {
                const now = mapFeatureValue(project, feature, value);
                return now === undefined
                    ? []
                    : value.bind
                          .filter(bind => bind.part === part)
                          .map(bind => [bind.input, JSON.parse(JSON.stringify(mechanismBindStored(value, bind, now))) as JsonValue]);
            })
        );
    const mount = (part: string, host: LevelObjectSpec, inputs: Record<string, JsonValue>) => {
        const behavior = behaviorOf(part, host);
        const own = withCommandSlots(project, mountDefinition(project, behavior)!.document, {...shared(part), ...inputs});
        feature.mounts.push({id: addMount(project, behavior, ensureLevelObject(project, host).id, own).id, part});
    };
    rows.forEach((row, position) => {
        const kind = definition.kinds.find(value => value.id === row.kind);
        if (!kind) throw unknownPart('unknownRowKind', row.kind, definition.kinds);
        if (!kind.accepts.includes(row.object.category)) throw Error(t('mapFeatures.slotKind', {slot: templateCopy(kind.label), object: row.object.name}));
        const index = definition.index ? {[definition.index]: position + 1} : {};
        const values = Object.fromEntries(kind.values.flatMap(value => (row.values?.[value.id] === undefined ? [] : [[value.input, row.values[value.id]!]])));
        mount(kind.part, row.object, {...index, ...values});
        // 这一行在整关上的搭档（开局登记指令）：对象地址和这一行的值照填。
        if (kind.companion) mount(kind.companion.part, levelHost(project), {[kind.companion.address]: addressOf(project, row.object), ...values});
        for (const extra of definition.extras) {
            const given = row.extras?.[extra.id];
            const text = typeof given === 'string' || isTextResource(given);
            if (given === undefined || (text && authorTextBlank(given as AuthorText))) continue;
            if (text !== !extra.accepts || (!text && !extra.accepts!.includes((given as LevelObjectSpec).category)))
                throw Error(
                    t('mapFeatures.slotKind', {slot: templateCopy(extra.label), object: text ? templateCopy(extra.label) : (given as LevelObjectSpec).name})
                );
            // 给玩家看的一句话存成文字资源（一句话写进界面语言那一列）；对象写它的地址。
            mount(extra.part, levelHost(project), {
                ...index,
                [extra.input]: text
                    ? (authorText(given as AuthorText, textLanguageOf(getLanguage())) as unknown as JsonValue)
                    : addressOf(project, given as LevelObjectSpec)
            });
        }
    });
    // 没有行再用的那几份文档连同它们登记的变量绑定一起走。
    dropUnmountedBehaviors(project, before);
    pruneLevelObjects(project);
}
export function setMapFeatureRows(project: MapProject, catalog: MechanismCatalog, featureId: string, rows: readonly MechanismRowFill[]): void {
    const feature = featureOf(project, featureId),
        mechanism = mechanismOf(catalog, feature.mechanism);
    if (!mechanism.rows) throw Error(t('mapFeatures.missingMechanism'));
    applyRows(project, catalog, mechanism, feature, rows);
}

/** 拆开：只删这条记录，行为、挂载、变量全留。带实例号的内部消息名换成可读名字（`<机关名> · <消息名>`），避开本关已有的名字。
 *  定义不在了（`catalog` 里查不到）时消息名用消息 id，拆开本身不依赖定义。 */
export function splitMapFeature(project: MapProject, catalog: Pick<MechanismCatalog, 'mechanisms'>, featureId: string): void {
    const feature = featureOf(project, featureId),
        mechanism = catalog.mechanisms.find(row => row.id === feature.mechanism);
    const prefix = mechanismInstancePrefix(feature.token),
        behaviors = new Set(
            feature.mounts.flatMap(row => {
                const mount = project.mounts.find(value => value.id === row.id);
                return mount ? [mount.behavior] : [];
            })
        );
    const used = new Set<string>();
    for (const row of project.behaviors?.definitions ?? [])
        rewriteMessages(row.document, name => {
            used.add(name);
            return name;
        });
    const readable = new Map<string, string>();
    const nameOf = (internal: string) => {
        const known = readable.get(internal);
        if (known) return known;
        const id = internal.slice(prefix.length),
            message = mechanism?.messages.find(row => row.id === id);
        const base = `${feature.name} · ${message ? templateCopy(message.label) : id}`;
        let name = base,
            index = 1;
        while (used.has(name)) name = `${base} (${++index})`;
        used.add(name);
        readable.set(internal, name);
        return name;
    };
    for (const id of behaviors) {
        const document = mountDefinition(project, id)?.document;
        if (document)
            project.behaviors = replaceBehaviorDocument(
                project.behaviors!,
                rewriteMessages(document, name => (name.startsWith(prefix) ? nameOf(name) : name))
            );
    }
    // 原版事件部件写的效果换成普通效果 id：之后就是作者自己的效果。
    renameFeatureEvents(project, feature.token, null);
    project.features = project.features.filter(row => row !== feature);
}

/** 删除会动到什么：只有它独占的才走，别处还在用的留下并如实列出。确认框和命令的确认回执读同一份。 */
export interface MapFeatureRemoval {
    mounts: string[];
    behaviors: {id: string; name: string}[];
    keptBehaviors: {id: string; name: string}[];
    variables: MapVariable[];
    keptVariables: MapVariable[];
    objects: {id: string; name: string}[];
    keptObjects: {id: string; name: string}[];
    /** 写了原版效果的部件：效果一起移走（作者往同一条指令上另加的效果留下）。 */
    events: string[];
}
export function mapFeatureRemoval(project: MapProject, featureId: string): MapFeatureRemoval {
    const feature = featureOf(project, featureId),
        owned = new Set(feature.mounts.map(row => row.id));
    const others = project.mounts.filter(row => !owned.has(row.id)),
        used = new Set(others.map(row => row.behavior));
    const named = (id: string) => {
        const document = mountDefinition(project, id)?.document;
        return {id, name: document ? behaviorDisplayName(document) : id};
    };
    const rows = [...new Set(project.mounts.filter(row => owned.has(row.id)).map(row => row.behavior))];
    const behaviors = rows.filter(id => !used.has(id)).map(named),
        keptBehaviors = rows.filter(id => used.has(id)).map(named);
    const gone = new Set(
        behaviors.flatMap(row => {
            const document = mountDefinition(project, row.id)?.document;
            return document ? [document.id] : [];
        })
    );
    const lost = (row: MapVariable) => (row.bindings ?? []).some(binding => gone.has(binding.behavior));
    const emptied = (row: MapVariable) => lost(row) && (row.bindings ?? []).every(binding => gone.has(binding.behavior));
    const variables = project.variables.filter(emptied);
    const keptVariables = project.variables.filter(row => feature.created.variables.includes(row.id) && !emptied(row));
    const remainingBehaviors = (project.behaviors?.definitions ?? []).filter(row => !gone.has(row.document.id)).map(row => row.document);
    const created = feature.created.objects.flatMap(id => {
        const name = objectName(project, id);
        return name ? [{id, name}] : [];
    });
    const stays = (id: string) => {
        const hosts = new Set(project.levelObjects.filter(row => row.target === id).map(row => row.id));
        return others.some(row => hosts.has(row.host)) || objectReferenced([remainingBehaviors, others.map(row => row.inputs)], project.id, new Set([id]));
    };
    return {
        mounts: [...owned],
        behaviors,
        keptBehaviors,
        variables,
        keptVariables,
        objects: created.filter(row => !stays(row.id)),
        keptObjects: created.filter(row => stays(row.id)),
        events: featureEventParts(project, feature.token)
    };
}
const objectName = (project: MapProject, id: string): string | undefined =>
    project.interactionPoints?.find(row => row.id === id)?.name ??
    project.triggerZones?.find(row => row.id === id)?.name ??
    project.placedModels?.find(row => row.id === id)?.name;
export function mapFeatureRemovalImpact(project: MapProject, featureId: string): ImpactLine[] {
    const plan = mapFeatureRemoval(project, featureId),
        names = (rows: readonly {name: string}[]) => rows.map(row => row.name).join(t('map.listSeparator'));
    return [
        ...(plan.behaviors.length ? [impactLine('mapFeatures.removeBehaviors', {names: names(plan.behaviors)})] : []),
        ...(plan.variables.length ? [impactLine('mapFeatures.removeVariables', {names: names(plan.variables)})] : []),
        ...(plan.objects.length ? [impactLine('mapFeatures.removeObjects', {names: names(plan.objects)})] : []),
        ...(plan.events.length ? [impactLine('mapFeatures.removeEvents', {count: plan.events.length})] : []),
        ...(plan.keptBehaviors.length ? [impactLine('mapFeatures.keepBehaviors', {names: names(plan.keptBehaviors)})] : []),
        ...(plan.keptVariables.length ? [impactLine('mapFeatures.keepVariables', {names: names(plan.keptVariables)})] : []),
        ...(plan.keptObjects.length ? [impactLine('mapFeatures.keepObjects', {names: names(plan.keptObjects)})] : [])
    ];
}
/** 删除机关：按 `mapFeatureRemoval` 回收；挂载走了以后没人再用的宿主具名行也一并去掉，工程回到放下之前。 */
export function removeMapFeature(project: MapProject, featureId: string): MapFeatureRemoval {
    const plan = mapFeatureRemoval(project, featureId),
        owned = new Set(plan.mounts);
    const hosts = new Set(project.mounts.filter(row => owned.has(row.id)).map(row => row.host));
    project.mounts = project.mounts.filter(row => !owned.has(row.id));
    dropUnmountedBehaviors(
        project,
        plan.behaviors.map(row => row.id)
    );
    const removed = new Set(plan.variables.map(row => row.id));
    project.variables = project.variables.filter(row => !removed.has(row.id));
    const token = featureOf(project, featureId).token;
    for (const part of plan.events) removeFeatureEvent(project, token, part);
    project.features = project.features.filter(row => row.id !== featureId);
    for (const {id} of plan.objects) {
        if (project.interactionPoints?.some(row => row.id === id)) removeInteractionDeviceInto(project, id, 'delete');
        else {
            if (project.triggerZones) project.triggerZones = project.triggerZones.filter(row => row.id !== id);
            if (project.placedModels) project.placedModels = project.placedModels.filter(row => row.id !== id);
        }
    }
    // 具名行是放下时才有的就一起走：工程里别处还点得到它的 id 才留下。
    const rest = JSON.stringify({...project, levelObjects: []});
    project.levelObjects = project.levelObjects.filter(row => !hosts.has(row.id) || rest.includes(JSON.stringify(row.id)));
    pruneLevelObjects(project);
    return plan;
}
/** 随房间放进目标工程的机关（`map-placement.ts`，身份已换好）：换实例号；挂整关或全体玩家的部件接到目标工程的那一行；
 *  `local` 变量新建一条，其余接目标工程同名的那条，没有再建。改的是模板副本和目标工程。 */
export function adoptMapFeatures(target: MapProject, template: MapProject): void {
    const features = template.features ?? [];
    if (!features.length) return;
    const documents = new Set<string>();
    for (const feature of features) {
        const token = newToken({features: [...(target.features ?? []), ...features]}),
            owned = new Set(feature.mounts.map(row => row.id));
        for (const mount of (template.mounts ?? []).filter(row => owned.has(row.id))) {
            const document = mountDefinition(template, mount.behavior)?.document;
            if (document) {
                documents.add(document.id);
                template.behaviors = replaceBehaviorDocument(template.behaviors!, withToken(document, feature.token, token));
            }
            const host = template.levelObjects.find(row => row.id === mount.host);
            if (host?.category === 'level' || host?.category === 'player')
                mount.host = ensureLevelObject(target, {
                    category: host.category,
                    target: host.target,
                    name: host.category === 'level' ? target.name : host.name
                }).id;
        }
        // 原版事件部件的效果在房间带过来的区域字段里，效果 id 跟着换实例号。
        renameFeatureEvents(template, feature.token, token);
        feature.token = token;
    }
    const local = new Set(features.flatMap(feature => feature.created.variables)),
        moved = new Map<string, string>();
    for (const row of (template.variables ?? []).filter(value => value.scope === 'level' && value.bindings?.some(binding => documents.has(binding.behavior)))) {
        const shared = local.has(row.id) ? undefined : levelVariablesFor(target, row.type).find(value => value.name === row.name);
        const added: MapVariable = shared
            ? {...shared, bindings: [...(shared.bindings ?? []), ...(row.bindings ?? [])]}
            : {...row, id: newLevelVariableId(), name: freeLevelVariableName(target, row.name)};
        target.variables = shared ? target.variables.map(value => (value.id === shared.id ? added : value)) : [...target.variables, added];
        moved.set(row.id, added.id);
        for (const binding of row.bindings ?? []) {
            const document = template.behaviors?.definitions.find(value => value.document.id === binding.behavior)?.document,
                next = document && deepCopyForgeJson(document);
            const card = next?.graph.nodes.find(value => value.id === binding.node);
            if (next && card) {
                card.parameters = {...card.parameters, name: added.name};
                template.behaviors = replaceBehaviorDocument(template.behaviors!, next);
            }
        }
    }
    for (const feature of features) feature.created.variables = feature.created.variables.map(id => moved.get(id) ?? id);
    template.levelObjects = template.levelObjects.filter(row => row.category !== 'level' && row.category !== 'player');
}
