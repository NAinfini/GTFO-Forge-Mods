import {resourceDomains, type ResourceDomain} from './generated/wire.ts';
import {t as authoringText, t} from '../shared/i18n/i18n.ts';
import moduleEnglish from '../../locales/en/behaviorModule.json' with {type: 'json'};
import moduleChinese from '../../locales/zh/behaviorModule.json' with {type: 'json'};
import {behaviorDisplayName} from './behavior-name.ts';
import type {
    CapabilityDefinition,
    CapabilityGraphContract,
    CapabilityKind,
    ForgeGraphEdge,
    ForgeGraphNode,
    ForgeRegistrySeed,
    GraphPort,
    JsonValue,
    ProviderDefinition
} from './contracts.ts';
import {isEvaluatedTier, worldPortTypes} from './contracts.ts';
import {referencedCustomSounds, type CustomSound} from './custom-sound.ts';
import {
    behaviorModuleCapabilityId,
    graphDocumentRegistry,
    isBehaviorModuleCapability,
    pruneGraphModules,
    readGraphDocument,
    type GraphDocument,
    type GraphPosition
} from './graph-document.ts';
import {ForgeGraphValidationError, validateForgeAuthoringGraph, type ForgeGraphIssue} from './graph.ts';
import {resolveGraphContract} from './graph-schema.ts';
import {logicPrimitiveSeed} from './logic-primitives.ts';
import {canonicalProjectionJson, errorMessage} from './json.ts';
import {requireRuntime, runtimeText} from './runtime-fields.ts';
import {formatVersion} from './forge-version.ts';

/** 复合模块（黑盒）：一组节点连同它的输入输出存成一份普通行为文档，别处把这份文档当成一个节点用，
 *  编译时整段展开成扁平计划，运行期不多出任何东西。
 *
 *  插入即复制：模块内容写进用它的行为文件自己的模块表（`GraphDocument.modules`，相同内容只存一份，
 *  嵌套模块也拍平在同一张表里），此后和原模块无关。展开只读这张表，不查本机库，也不查社区。
 *
 *  接口由图自己表达：模块体里有一类边界节点（给出或接收一个端口），它们的契约行写在文档自己的
 *  `contracts` 里。于是一份模块文档单独拿出来就足以重建接口，不需要旁挂的接口表。 */

const behaviorModuleProviderId = 'forge.contract.module';
const behaviorModuleProviderVersion = '1.0.0';
const INPUT_ROW = /^forge\.module\.input_([1-9][0-9]*)$/;
const OUTPUT_ROW = /^forge\.module\.output_([1-9][0-9]*)$/;
const NODE_NAME = /^[A-Za-z][A-Za-z0-9_-]{0,127}$/;
const PORT_NAME = /^[a-z][a-z0-9_]*$/;
const SEPARATOR = '\u0000';

export {behaviorModuleCapabilityId, isBehaviorModuleCapability};
export interface BehaviorModuleDefinition {
    id: string;
    document: GraphDocument;
}
interface BehaviorModuleSelection {
    nodes: readonly string[];
    name: string;
    id?: string;
    ports?: BehaviorModulePortTexts;
}
/** 作者给一个暴露端口起的名字与说明。键是 `节点\u0000端口`：选区里那个开口、或模块体内边界端点的键。 */
interface BehaviorModulePortText {
    name?: string;
    label?: string;
}
export type BehaviorModulePortTexts = Readonly<Record<string, BehaviorModulePortText>>;
/** 界面列端口时的一行：`key` 是改名的键，`inner` 是它代表的卡片端口，界面拿它读出卡片名和端口名。 */
export interface BehaviorModulePortRow {
    key: string;
    side: 'inputs' | 'outputs';
    inner: {node: string; port: string};
    type: GraphPort['type'];
    name: string;
    label: string;
}
/** 一个暴露端口：消费者看到的端口、模块体里承载它的边界节点、它代表的唯一内部端点。 */
interface BehaviorModulePort {
    port: GraphPort;
    boundary: string;
    inner: {node: string; port: string};
    innerPort: GraphPort;
}
interface BehaviorModuleInterface {
    inputs: readonly BehaviorModulePort[];
    outputs: readonly BehaviorModulePort[];
}
/** 选区的开口：从外面接进来的线、必须由调用方填的必填空口、通往外面的线。 */
interface BehaviorModuleBoundaryEntry {
    node: string;
    port: string;
    source?: {node: string; port: string};
    consumers: readonly {node: string; port: string}[];
}
interface BehaviorModuleBoundary {
    inputs: readonly BehaviorModuleBoundaryEntry[];
    outputs: readonly BehaviorModuleBoundaryEntry[];
}

function behaviorModuleProviderRow(): ProviderDefinition {
    return {id: behaviorModuleProviderId, kind: 'native', version: behaviorModuleProviderVersion, dependencies: []};
}
export function isBehaviorModuleBoundaryCapability(capabilityId: string): boolean {
    return INPUT_ROW.test(capabilityId) || OUTPUT_ROW.test(capabilityId);
}
/** 改端口名字前先看端口：`key` 是边界契约行的 id —— `renameBehaviorModulePorts` 用同一个键，
 *  所以界面拿这里的行改完能直接写回去。 */
export function behaviorModulePorts(document: GraphDocument): BehaviorModulePortRow[] {
    const checked = readGraphDocument(document),
        iface = behaviorModuleInterface(checked);
    return (
        [
            ['inputs', iface.inputs],
            ['outputs', iface.outputs]
        ] as const
    ).flatMap(([side, rows]) =>
        rows.map(row => ({
            key: checked.graph.nodes.find(candidate => candidate.id === row.boundary)!.capabilityId,
            side,
            inner: row.inner,
            type: row.port.type,
            name: row.port.name ?? '',
            label: row.port.label ?? ''
        }))
    );
}
/** 选区会暴露哪些端口：保存前先照这个列表问作者端口名字，键就是 `boundaryEntryKey(开口)`。 */
export function selectionModulePorts(source: GraphDocument, selection: readonly string[]): BehaviorModulePortRow[] {
    const parent = readGraphDocument(source),
        boundary = behaviorModuleBoundary(parent, [...new Set(selection)]),
        registry = graphDocumentRegistry(parent);
    return (
        [
            ['inputs', boundary.inputs],
            ['outputs', boundary.outputs]
        ] as const
    ).flatMap(([side, entries]) =>
        entries.map(entry => ({
            key: boundaryEntryKey(entry),
            side,
            inner: {node: entry.node, port: entry.port},
            type: portOf(parent, entry.node, entry.port, side, registry).type,
            name: '',
            label: ''
        }))
    );
}
/** 改端口的显示名与说明：只动边界契约行里的展示元数据，接口本身（端口 id、类型、顺序）不动。 */
export function renameBehaviorModulePorts(input: unknown, text: BehaviorModulePortTexts): BehaviorModuleDefinition {
    const module = readBehaviorModule(input);
    const document = readGraphDocument({
        ...module.document,
        contracts: {
            ...module.document.contracts!,
            capabilities: module.document.contracts!.capabilities.map(row =>
                isBoundaryRow(row) ? {...row, parameters: portParameters(row.parameters, text[row.id])} : row
            )
        }
    });
    return readBehaviorModule(document);
}
export function isBehaviorModule(document: GraphDocument): boolean {
    return interfaceRows(document).length > 0;
}
/** 模块文档的 id 就是文档 id，接口由边界节点现算。
 *  文档的 `contracts` 只锁自己的边界接口：注册表在加载时与节点库合并，所以模块文档不大出一份词表。 */
export function readBehaviorModule(input: unknown): BehaviorModuleDefinition {
    const checked = readGraphDocument(input),
        rows = interfaceRows(checked);
    requireRuntime(rows.length > 0, 'Document is not a behavior module: ' + checked.id);
    const document = readGraphDocument({...checked, contracts: normalizeModuleContracts(checked)});
    const iface = behaviorModuleInterface(document),
        expression = iface.inputs.some(row => row.port.type === 'execution');
    const boundaries = new Set([...iface.inputs, ...iface.outputs].map(row => row.boundary)),
        registry = graphDocumentRegistry(document);
    requireRuntime(
        !(expression && document.graph.nodes.some(node => !boundaries.has(node.id) && registry.getCapability(node.capabilityId)?.kind === 'trigger')),
        'A module with an execution input cannot carry its own trigger: ' + document.id
    );
    validateForgeAuthoringGraph(document.graph, registry);
    return {id: document.id, document};
}
export function behaviorModuleInterface(document: GraphDocument): BehaviorModuleInterface {
    const checked = readGraphDocument(document),
        registry = graphDocumentRegistry(checked),
        authority = checked.graph.authority;
    const rows = interfaceRows(checked).sort((left, right) => order(left.id, right.id)),
        rowIds = new Set(rows.map(row => row.id));
    const inputs: BehaviorModulePort[] = [],
        outputs: BehaviorModulePort[] = [];
    for (const row of rows) {
        const match = INPUT_ROW.exec(row.id) ?? OUTPUT_ROW.exec(row.id)!;
        const direction = INPUT_ROW.test(row.id) ? 'input' : 'output',
            rank = Number(match[1]);
        const node = checked.graph.nodes.find(node => node.capabilityId === row.id);
        requireRuntime(node, 'Module interface row has no boundary node: ' + row.id);
        requireRuntime(
            node.bindingId === '' && Object.keys(node.parameters).length === 0 && !node.promotions?.length,
            'Module boundary node carries authoring data: ' + row.id
        );
        requireRuntime(node.capabilityVersion === row.version, 'Module boundary node version mismatch: ' + row.id);
        const meta = registry.getCapability(row.id)?.graph;
        requireRuntime(meta && meta.parameters.length === 0, 'Module interface row is not canonical: ' + row.id);
        const declared = direction === 'input' ? meta!.outputs : meta!.inputs;
        requireRuntime(
            declared.length === 1 && (direction === 'input' ? meta!.inputs.length === 0 : meta!.outputs.length === 0),
            'Module boundary node must carry exactly one port: ' + row.id
        );
        const execution = declared[0].type === 'execution',
            world = declared[0].type !== 'execution' && (worldPortTypes as readonly string[]).includes(declared[0].type);
        requireRuntime(
            row.kind === (direction === 'input' ? (execution ? 'trigger' : 'selector') : execution ? 'control' : 'trigger'),
            'Module interface row has the wrong kind: ' + row.id
        );
        requireRuntime(
            meta!.execution === (direction === 'input' && !execution ? (world ? 'query' : 'pure') : authority),
            'Module interface row has the wrong tier: ' + row.id
        );
        requireRuntime(
            canonicalProjectionJson(meta!.reads ?? null) === canonicalProjectionJson(direction === 'input' && !execution && world ? ['world'] : null),
            'Module interface row has the wrong reads: ' + row.id
        );
        const edges =
            direction === 'input'
                ? checked.graph.edges.filter(edge => edge.from.node === node!.id)
                : checked.graph.edges.filter(edge => edge.to.node === node!.id);
        requireRuntime(edges.length === 1, 'Module boundary must stand for exactly one body endpoint: ' + row.id);
        const inner = {
            node: direction === 'input' ? edges[0].to.node : edges[0].from.node,
            port: direction === 'input' ? edges[0].to.port : edges[0].from.port
        };
        const innerNode = checked.graph.nodes.find(node => node.id === inner.node);
        requireRuntime(innerNode && !rowIds.has(innerNode.capabilityId), 'Module boundary cannot stand for another boundary: ' + row.id);
        const innerPort = portOf(checked, inner.node, inner.port, direction === 'input' ? 'inputs' : 'outputs', registry);
        requireRuntime(
            canonicalProjectionJson(valuePort(innerPort, declared[0].id)) === canonicalProjectionJson(valuePort(declared[0], declared[0].id)),
            'Module boundary port does not match its body endpoint: ' + row.id
        );
        // 端口的 id 由位置决定（in_1…/out_1…），作者起的名字与说明只是展示元数据：名字挂在端口的
        // `name` 上，调用方因此读到“damage”而不是“in_2”，而接口本身（id、类型、顺序）不受改名影响。
        const text = portText(row),
            port = exposedPort(declared[0], (direction === 'input' ? 'in_' : 'out_') + rank);
        if (text.name) port.name = text.name;
        if (text.label) port.label = text.label;
        requireRuntime(PORT_NAME.test(port.id), 'Invalid module port id: ' + port.id);
        (direction === 'input' ? inputs : outputs).push({port, boundary: node!.id, inner, innerPort});
    }
    requireRuntime(inputs.length + outputs.length > 0, 'Module exposes no input or output');
    return {inputs, outputs};
}
/** 模块域 = 内部节点共同支持的域。域为空说明这段图在任何消费域里都不成立，不能当模块保存。 */
function behaviorModuleDomains(document: GraphDocument): ResourceDomain[] {
    return moduleDomains(graphDocumentRegistry(document), document.graph.nodes, document.id);
}
/** 引用方节点用的契约行：端口就是模块接口，层级由接口与模块体共同决定。边界节点是管道，
 *  它们的层级由接口现算，所以模块的层级只看内部节点。 */
function behaviorModulePlaceholderRow(definition: BehaviorModuleDefinition): CapabilityDefinition {
    const module = readBehaviorModule(definition.document),
        document = module.document,
        iface = behaviorModuleInterface(document);
    const world = [...iface.inputs, ...iface.outputs].some(row => (worldPortTypes as readonly string[]).includes(row.port.type));
    const expression = iface.inputs.some(row => row.port.type === 'execution'),
        sink = iface.outputs.some(row => row.port.type === 'execution');
    const tier = moduleTier(document),
        observes = world || tier === 'query';
    const kind: CapabilityKind = expression ? 'control' : sink || tier === 'executed' ? 'trigger' : observes ? 'selector' : 'modifier';
    const execution: CapabilityGraphContract['execution'] = kind === 'trigger' || kind === 'control' ? document.graph.authority : observes ? 'query' : 'pure';
    const defaultModule = document.name === '' && document.nameSource?.kind === 'module';
    const label = defaultModule ? moduleChinese.untitledName : behaviorDisplayName(document),
        labelEn = defaultModule ? moduleEnglish.untitledName : label;
    return {
        id: behaviorModuleCapabilityId(module.id),
        owner: behaviorModuleProviderId,
        kind,
        label,
        labelEn,
        version: behaviorModuleProviderVersion,
        parameters: {description: label, summary: label, summaryEn: labelEn},
        graph: {
            domains: behaviorModuleDomains(document),
            execution,
            inputs: iface.inputs.map(row => portMetadata(row.port)),
            outputs: iface.outputs.map(row => portMetadata(row.port)),
            parameters: [],
            ...(execution === 'query' && !world ? {reads: ['world'] as const} : {})
        }
    };
}
/** 端口上的作者展示信息（名字与说明）跟着端口走：引用方节点与模块接口看到同一个名字。 */
function portMetadata(port: GraphPort): GraphPort {
    const {name, label, ...rest} = structuredClone(port);
    return {...rest, ...(name ? {name} : {}), ...(label ? {label} : {})};
}
/** 引用行与模块表里那份内容的接口要一致：id、kind、端口与层级。端口的取值契约由 `valuePort` 归一，
 *  所以作者改端口名字或说明不算接口变了。 */
function behaviorModuleLock(capability: CapabilityDefinition): string {
    const graph = capability.graph;
    return canonicalProjectionJson({
        id: capability.id,
        version: capability.version,
        kind: capability.kind,
        graph: {
            ...graph,
            inputs: (graph?.inputs ?? []).map(port => valuePort(port, port.id)),
            outputs: (graph?.outputs ?? []).map(port => valuePort(port, port.id))
        }
    });
}
function behaviorModuleLockedRow(document: GraphDocument, capabilityId: string): CapabilityDefinition | undefined {
    return document.contracts?.capabilities.find(row => row.id === capabilityId && row.owner === behaviorModuleProviderId);
}
/** 选区的开口：跨进来的线、必填空口、跨出去的线。顺序只由节点 id 与端口 id 决定，所以折与展开可逆。 */
function behaviorModuleBoundary(document: GraphDocument, selection: readonly string[]): BehaviorModuleBoundary {
    const checked = readGraphDocument(document),
        inside = new Set(selection),
        registry = graphDocumentRegistry(checked);
    const inputs = new Map<string, BehaviorModuleBoundaryEntry>(),
        outputs = new Map<string, BehaviorModuleBoundaryEntry>();
    for (const node of checked.graph.nodes) {
        if (!inside.has(node.id)) continue;
        requireRuntime(!isBehaviorModuleBoundaryCapability(node.capabilityId), 'Module boundary nodes cannot be part of a module selection: ' + node.id);
        const meta = registry.getCapability(node.capabilityId)?.graph;
        requireRuntime(meta, 'Unknown capability: ' + node.capabilityId);
        const resolved = resolveGraphContract(meta, node.parameters, node.promotions);
        for (const port of resolved.inputs) {
            const edge = checked.graph.edges.find(edge => edge.to.node === node.id && edge.to.port === port.id);
            const literal = Object.hasOwn(node.inputs ?? {}, port.id);
            if (edge && !inside.has(edge.from.node))
                inputs.set(node.id + SEPARATOR + port.id, {node: node.id, port: port.id, source: {node: edge.from.node, port: edge.from.port}, consumers: []});
            else if (!edge && !literal && !port.optional) inputs.set(node.id + SEPARATOR + port.id, {node: node.id, port: port.id, consumers: []});
        }
        for (const port of resolved.outputs) {
            const consumers = checked.graph.edges
                .filter(edge => edge.from.node === node.id && edge.from.port === port.id && !inside.has(edge.to.node))
                .map(edge => ({node: edge.to.node, port: edge.to.port}));
            if (consumers.length) outputs.set(node.id + SEPARATOR + port.id, {node: node.id, port: port.id, consumers});
        }
    }
    const sort = (rows: BehaviorModuleBoundaryEntry[]) => rows.sort((left, right) => order(left.node, right.node) || order(left.port, right.port));
    return {inputs: sort([...inputs.values()]), outputs: sort([...outputs.values()])};
}
/** 把选区存成模块：内部边照抄，跨界的线换成边界节点，接口行锁进模块体自己的 contracts。 */
export function createBehaviorModule(source: GraphDocument, selection: BehaviorModuleSelection): BehaviorModuleDefinition {
    const parent = readGraphDocument(source),
        ids = [...new Set(selection.nodes)],
        name = selection.name.trim();
    requireRuntime(ids.length > 0, 'Select at least one node to save as a module');
    requireRuntime(ids.length === selection.nodes.length, 'Duplicate node in the module selection');
    if (name) runtimeText(name, 'module name');
    const id = selection.id ?? 'module.' + crypto.randomUUID(),
        version = behaviorModuleProviderVersion,
        text = selection.ports ?? {};
    const inside = new Set(ids),
        registry = graphDocumentRegistry(parent);
    requireRuntime(
        !parent.inputs?.some(input => input.targets.some(target => inside.has(target.node))),
        authoringText('authoringMessages.behaviorModule.remove_exposed_fields_from_the_c3bf30', {})
    );
    for (const nodeId of ids)
        requireRuntime(
            parent.graph.nodes.some(node => node.id === nodeId),
            'Unknown module selection node: ' + nodeId
        );
    const boundary = behaviorModuleBoundary(parent, ids);
    requireRuntime(boundary.inputs.length + boundary.outputs.length > 0, 'A module must expose at least one input or output');
    const authority = parent.graph.authority,
        selected = parent.graph.nodes.filter(node => inside.has(node.id));
    const domains = moduleDomains(registry, selected, parent.id),
        taken = new Set(parent.graph.nodes.map(node => node.id));
    const nodes: ForgeGraphNode[] = selected.map(node => structuredClone(node) as ForgeGraphNode);
    const edges: ForgeGraphEdge[] = parent.graph.edges
        .filter(edge => inside.has(edge.from.node) && inside.has(edge.to.node))
        .map(edge => structuredClone(edge) as ForgeGraphEdge);
    const entries = new Set(nodes.filter(node => registry.getCapability(node.capabilityId)?.kind === 'trigger').map(node => node.id));
    const layout: Record<string, GraphPosition> = {},
        names: Record<string, string> = {},
        rows: CapabilityDefinition[] = [];
    const positions = selected.map(node => graphPosition(parent, node.id, parent.graph.nodes.indexOf(node)));
    const minX = Math.min(...positions.map(position => position.x)),
        maxX = Math.max(...positions.map(position => position.x)),
        baseY = Math.min(...positions.map(position => position.y));
    for (const [index, node] of selected.entries()) {
        layout[node.id] = positions[index];
        if (parent.layout.nodeNames?.[node.id]) names[node.id] = parent.layout.nodeNames[node.id];
    }
    for (const [index, entry] of boundary.inputs.entries()) {
        const rowId = 'forge.module.input_' + (index + 1),
            nodeId = uniqueNodeId('Input_' + (index + 1), taken);
        taken.add(nodeId);
        const port = portOf(parent, entry.node, entry.port, 'inputs', registry),
            declared = barePort(port, boundaryPortId(port.type));
        nodes.push({id: nodeId, capabilityId: rowId, capabilityVersion: version, bindingId: '', parameters: {}});
        edges.push({from: {node: nodeId, port: declared.id}, to: {node: entry.node, port: entry.port}});
        layout[nodeId] = {x: minX - 360, y: baseY + index * 160};
        names[nodeId] = entry.port;
        if (declared.type === 'execution') entries.add(nodeId);
        rows.push(boundaryRow(rowId, name || 'Module', version, 'input', port, authority, domains, text[boundaryEntryKey(entry)]));
    }
    for (const [index, entry] of boundary.outputs.entries()) {
        const rowId = 'forge.module.output_' + (index + 1),
            nodeId = uniqueNodeId('Output_' + (index + 1), taken);
        taken.add(nodeId);
        const port = portOf(parent, entry.node, entry.port, 'outputs', registry),
            declared = barePort(port, boundaryPortId(port.type));
        nodes.push({id: nodeId, capabilityId: rowId, capabilityVersion: version, bindingId: '', parameters: {}});
        edges.push({from: {node: entry.node, port: entry.port}, to: {node: nodeId, port: declared.id}});
        layout[nodeId] = {x: maxX + 360, y: baseY + index * 160};
        names[nodeId] = entry.port;
        if (declared.type !== 'execution') entries.add(nodeId);
        rows.push(boundaryRow(rowId, name || 'Module', version, 'output', port, authority, domains, text[boundaryEntryKey(entry)]));
    }
    const contracts = moduleContracts(parent.contracts, rows);
    const moduleSource = withoutContracts(parent);
    delete moduleSource.inputs;
    delete moduleSource.nameSource;
    delete moduleSource.nativeHook;
    const document = pruneGraphModules(
        readGraphDocument({
            ...moduleSource,
            id,
            name,
            ...(name ? {} : {nameSource: {kind: 'module', documentId: parent.id}}),
            graph: {schemaVersion: formatVersion, domain: parent.graph.domain, authority, nodes, edges, entrypoints: [...entries].sort(order)},
            contracts,
            layout: {nodes: layout, notes: '', nodeNames: names}
        })
    );
    return readBehaviorModule(document);
}
/** 把模块内容（连同它嵌套用到的模块）复制进这份文档的模块表：相同内容只存一份；同一个 id 已经是另一份内容就拒绝。 */
function withModuleCopy(document: GraphDocument, module: BehaviorModuleDefinition): GraphDocument {
    const {modules: nested, ...body} = module.document,
        table = new Map((document.modules ?? []).map(row => [row.id, row]));
    for (const row of [body as GraphDocument, ...(nested ?? [])]) {
        const existing = table.get(row.id);
        requireRuntime(
            !existing || canonicalProjectionJson(existing) === canonicalProjectionJson(row),
            authoringText('authoringMessages.behaviorModule.a_behavior_already_holds_a_different_module_with_the_same_id_7c2f4e', {value1: row.id})
        );
        table.set(row.id, row);
    }
    return readGraphDocument({...document, modules: [...table.values()]});
}
/** 粘贴前：片段里的模块卡连同它的模块内容和能力行一起进目标文档（相同内容只存一份，同 id 不同内容拒绝），
 *  这样卡在目标文档里是同一份能力，不会因为目标没有这个模块而被拒。 */
export function withClipboardModules(target: GraphDocument, fragment: GraphDocument): GraphDocument {
    const source = readGraphDocument(fragment);
    let next = readGraphDocument(target);
    for (const id of new Set(source.graph.nodes.map(node => node.capabilityId).filter(isBehaviorModuleCapability))) {
        const row = behaviorModuleLockedRow(source, id);
        requireRuntime(row, authoringText('authoringMessages.behaviorModule.clipboard_module_row_missing_3a8d21', {value1: id}));
        const prior = behaviorModuleLockedRow(next, id);
        requireRuntime(
            !prior || behaviorModuleLock(prior) === behaviorModuleLock(row),
            authoringText('authoringMessages.behaviorModule.clipboard_capability_lock_mismatch_9e5b70', {value1: id})
        );
        const contracts = explicitContracts(next.contracts, [row]);
        next = withModuleCopy(readGraphDocument({...withoutContracts(next), ...(contracts ? {contracts} : {})}), behaviorModuleCopy(source, id));
    }
    return next;
}
/** 反方向：把选区换成“用这个模块”的一个节点，模块内容复制进文档自己的模块表，跨界的线接到它的端口上。 */
export function foldBehaviorModule(
    source: GraphDocument,
    selection: readonly string[],
    definition: BehaviorModuleDefinition,
    position?: GraphPosition
): GraphDocument {
    const parent = readGraphDocument(source),
        module = readBehaviorModule(definition.document),
        iface = behaviorModuleInterface(module.document);
    const ids = [...new Set(selection)];
    requireRuntime(ids.length === selection.length, 'Duplicate node in the module selection');
    requireRuntime(
        !parent.inputs?.some(input => input.targets.some(target => ids.includes(target.node))),
        authoringText('authoringMessages.behaviorModule.remove_exposed_fields_from_the_c3bf30', {})
    );
    for (const id of ids)
        requireRuntime(
            parent.graph.nodes.some(node => node.id === id),
            'Unknown module selection node: ' + id
        );
    const boundary = behaviorModuleBoundary(parent, ids);
    requireRuntime(boundary.inputs.length + boundary.outputs.length > 0, 'A module must expose at least one input or output');
    requireRuntime(
        boundary.inputs.length === iface.inputs.length && boundary.outputs.length === iface.outputs.length,
        'Module interface does not match the selection: ' + module.id
    );
    for (const [index, entry] of boundary.inputs.entries())
        requireRuntime(
            sameValueContract(portOf(parent, entry.node, entry.port, 'inputs'), iface.inputs[index].port),
            'Module input port does not match the selection: ' + iface.inputs[index].port.id
        );
    for (const [index, entry] of boundary.outputs.entries())
        requireRuntime(
            sameValueContract(portOf(parent, entry.node, entry.port, 'outputs'), iface.outputs[index].port),
            'Module output port does not match the selection: ' + iface.outputs[index].port.id
        );
    const inside = new Set(ids),
        row = behaviorModulePlaceholderRow(module),
        taken = new Set(parent.graph.nodes.filter(node => !inside.has(node.id)).map(node => node.id));
    const nodeId = uniqueNodeId('Module_' + behaviorModuleCapabilityId(module.id).slice('forge.module.use_'.length, 'forge.module.use_'.length + 32), taken);
    const edges: ForgeGraphEdge[] = parent.graph.edges
        .filter(edge => !inside.has(edge.from.node) && !inside.has(edge.to.node))
        .map(edge => structuredClone(edge) as ForgeGraphEdge);
    for (const [index, entry] of boundary.inputs.entries())
        if (entry.source) edges.push({from: {...entry.source}, to: {node: nodeId, port: iface.inputs[index].port.id}});
    for (const [index, entry] of boundary.outputs.entries())
        for (const consumer of entry.consumers) edges.push({from: {node: nodeId, port: iface.outputs[index].port.id}, to: {...consumer}});
    const nodes: ForgeGraphNode[] = [
        ...parent.graph.nodes.filter(node => !inside.has(node.id)).map(node => structuredClone(node) as ForgeGraphNode),
        {id: nodeId, capabilityId: row.id, capabilityVersion: row.version, bindingId: '', parameters: {}}
    ];
    const entrypoints = parent.graph.entrypoints.filter(id => !inside.has(id));
    if (row.kind === 'trigger') entrypoints.push(nodeId);
    const layout: Record<string, GraphPosition> = {...parent.layout.nodes},
        names: Record<string, string> = {...parent.layout.nodeNames};
    const selected = parent.graph.nodes.filter(node => inside.has(node.id)).map(node => graphPosition(parent, node.id, parent.graph.nodes.indexOf(node)));
    layout[nodeId] = position ?? {
        x: Math.round(selected.reduce((sum, row) => sum + row.x, 0) / selected.length),
        y: Math.round(selected.reduce((sum, row) => sum + row.y, 0) / selected.length)
    };
    for (const node of parent.graph.nodes)
        if (inside.has(node.id)) {
            delete layout[node.id];
            delete names[node.id];
        }
    if (module.document.name) names[nodeId] = module.document.name;
    const containingGroup = parent.layout.groups?.find(group => ids.every(id => group.nodes.includes(id)));
    const groups = parent.layout.groups
        ?.map(group => ({...group, nodes: [...group.nodes.filter(id => !inside.has(id)), ...(group === containingGroup ? [nodeId] : [])]}))
        .filter(group => group.nodes.length);
    const contracts = explicitContracts(parent.contracts, [row]);
    const next = withModuleCopy(
        pruneGraphModules(
            readGraphDocument({
                ...withoutContracts(parent),
                graph: {...parent.graph, nodes, edges, entrypoints},
                ...(contracts ? {contracts} : {}),
                layout: {...parent.layout, nodes: layout, nodeNames: names, ...(groups ? {groups} : {})}
            })
        ),
        module
    );
    // 折之前就不完整的行为图照旧不完整（编辑器会照常报缺哪个输入），这里不替作者判断。
    if (!authoringIssue(parent)) {
        try {
            validateForgeAuthoringGraph(next.graph, graphDocumentRegistry(next));
        } catch (error) {
            throw Error(authoringText('authoringMessages.behaviorModule.the_behavior_is_invalid_after_cb6dbe', {}) + message(error));
        }
    }
    return next;
}
/** 一份单独拿出来的模块：表里那份内容，连同它嵌套用到的模块（打开编辑、另存到工坊时用）。 */
export function behaviorModuleCopy(document: GraphDocument, capabilityId: string): BehaviorModuleDefinition {
    const checked = readGraphDocument(document),
        row = (checked.modules ?? []).find(row => behaviorModuleCapabilityId(row.id) === capabilityId);
    requireRuntime(row, 'Module is not available: ' + capabilityId);
    return readBehaviorModule(pruneGraphModules(readGraphDocument({...row, modules: checked.modules!.filter(other => other.id !== row.id)})));
}
/** 编译期展开：模块节点换回它的内部图，嵌套模块先展开，循环引用与接口不一致直接拒绝。
 *  拒绝指到这份文档里的那张模块卡（嵌套模块的问题也算在最外层那张卡上），不静默丢掉节点。 */
export function expandBehaviorModules(source: GraphDocument): GraphDocument {
    return expandBehaviorModulesTraced(source).document;
}
/** 同一次展开，另带每张展开出来的内部卡来自这份文档里的哪张模块卡：展开后的图（编译器）报的问题按它指回
 *  作者画布上的那张模块卡，不指向画布上不存在的内部卡。 */
export function expandBehaviorModulesTraced(source: GraphDocument): {document: GraphDocument; origins: ReadonlyMap<string, string>} {
    const parent = readGraphDocument(source),
        cards = parent.graph.nodes.filter(node => isBehaviorModuleCapability(node.capabilityId)),
        origins = new Map<string, string>();
    if (!cards.length) return {document: withoutModuleTable(parent), origins};
    const modules: ModuleTable = new Map((parent.modules ?? []).map(row => [behaviorModuleCapabilityId(row.id), row])),
        before = authoringIssue(parent);
    let current = parent;
    for (const card of cards) {
        const known = new Set(current.graph.nodes.map(node => node.id));
        try {
            current = inlineModule(current, card.id, modules, []);
        } catch (error) {
            throw moduleCardError(moduleCard(parent, card.id), message(error), error instanceof ModuleFieldError ? error.field : {reason: 'invalid'});
        }
        for (const node of current.graph.nodes) if (!known.has(node.id)) origins.set(node.id, card.id);
    }
    // A reusable source module keeps its own boundary; only nested use rows disappear.
    const flat = withoutModuleTable(current);
    const expanded = isBehaviorModule(parent)
        ? readBehaviorModule({
              ...flat,
              contracts: {...flat.contracts!, capabilities: flat.contracts!.capabilities.filter(row => !isBehaviorModuleCapability(row.id))}
          }).document
        : stripModuleContracts(flat);
    if (before) return {document: expanded, origins};
    try {
        validateForgeAuthoringGraph(expanded.graph, graphDocumentRegistry(expanded));
    } catch (error) {
        if (error instanceof ForgeGraphValidationError) throw new ForgeGraphValidationError(error.issues.map(issue => moduleOriginIssue(issue, origins)));
        throw Error(authoringText('authoringMessages.behaviorModule.the_behavior_is_invalid_after_8a9134', {}) + message(error));
    }
    return {document: expanded, origins};
}
/** 展开后的图上的一条问题，指回作者画布：内部卡的问题算在它所属的模块卡上（内部卡的口和参数作者看不见，不带），
 *  线的序号只在展开后的图里有效，一律不带。 */
export function moduleOriginIssue(issue: ForgeGraphIssue, origins: ReadonlyMap<string, string>): ForgeGraphIssue {
    const {edge: _edge, ...rest} = issue,
        card = issue.node === undefined ? undefined : origins.get(issue.node);
    if (card === undefined) return rest;
    const {port: _port, parameter: _parameter, ...located} = rest;
    return {...located, node: card};
}
/** 拒绝指向的那张卡：哪份行为里的哪个模块节点，名字取作者在画布上看到的卡名。 */
interface ModuleCard {
    node: string;
    name: string;
    behavior: string;
}
function moduleCard(document: GraphDocument, nodeId: string): ModuleCard {
    const node = document.graph.nodes.find(row => row.id === nodeId);
    return {
        node: nodeId,
        behavior: behaviorDisplayName(document),
        name: document.layout.nodeNames?.[nodeId] || (node ? behaviorModuleLockedRow(document, node.capabilityId)?.label : undefined) || nodeId
    };
}
/** 模块卡出问题的原因，以及出在这张卡自己的哪个口上；没有口就是整张卡的问题。 */
type BehaviorModuleCardReason = 'unavailable' | 'cycle' | 'input-unconnected' | 'port-missing' | 'inputs-in-body' | 'invalid';
interface BehaviorModuleCardField {
    reason: BehaviorModuleCardReason;
    port?: {side: 'inputs' | 'outputs'; id: string};
}
/** 展开或解析模块时的拒绝：`node` 是作者画布上的那张模块卡，编辑器按 `field` 选中它并打开出问题的口。 */
export class BehaviorModuleCardError extends Error {
    constructor(
        message: string,
        readonly node: string,
        readonly field: BehaviorModuleCardField
    ) {
        super(message);
        this.name = 'BehaviorModuleCardError';
    }
}
/** 展开内部的拒绝原因；最外层那张卡的口只在最外层展开时才是作者看得见的口。 */
class ModuleFieldError extends Error {
    constructor(
        message: string,
        readonly field: BehaviorModuleCardField
    ) {
        super(message);
    }
}
const unavailable: BehaviorModuleCardField = {reason: 'unavailable'};
function requireModule(ok: unknown, message: string, field: BehaviorModuleCardField, stack: readonly string[]): asserts ok {
    if (!ok) throw new ModuleFieldError(message, stack.length && field.port ? {reason: 'invalid'} : field);
}
/** The error retains the node for diagnostics; its displayed message uses card names. */
function moduleCardError(card: ModuleCard, detail: string, field: BehaviorModuleCardField): BehaviorModuleCardError {
    return new BehaviorModuleCardError(t('behaviorModule.cardError', {behavior: card.behavior, name: card.name, detail}), card.node, field);
}
/** 展开用的模块表：按引用节点的能力 id 找内容，内容到用时才校验。 */
type ModuleTable = ReadonlyMap<string, GraphDocument>;
/** How deep modules may sit inside modules when a behavior is expanded for compilation. */
export const behaviorModuleMaxNesting = 16;
function withoutModuleTable(document: GraphDocument): GraphDocument {
    const {modules: _modules, ...rest} = document;
    return readGraphDocument(rest);
}
function inlineModules(document: GraphDocument, library: ModuleTable, stack: readonly string[]): GraphDocument {
    let current = document;
    for (const node of document.graph.nodes.filter(row => isBehaviorModuleCapability(row.capabilityId)))
        current = inlineModule(current, node.id, library, stack);
    return current;
}
/** 模块行（接口行与引用方行）在展开后的图里已经没有意义，全部收回；契约只剩真实能力。
 *  只在整棵树展开完之后做一次：中间层还要用接口行读自己的接口。 */
function stripModuleContracts(document: GraphDocument): GraphDocument {
    const contracts = normalizeContracts(document.contracts),
        next = {...document};
    if (contracts) next.contracts = contracts;
    else delete next.contracts;
    return readGraphDocument(next);
}
function inlineModule(document: GraphDocument, nodeId: string, library: ModuleTable, stack: readonly string[]): GraphDocument {
    const node = document.graph.nodes.find(row => row.id === nodeId);
    requireRuntime(node, 'Unknown module node: ' + nodeId);
    const key = node.capabilityId;
    requireModule(!stack.includes(key), 'Module cycle: ' + [...stack, key].join(' → '), {reason: 'cycle'}, stack);
    // A chain of modules inside modules is expanded recursively; past this depth it is refused by name instead of exhausting the stack.
    requireModule(stack.length < behaviorModuleMaxNesting, 'Modules are nested more than ' + behaviorModuleMaxNesting + ' deep', {reason: 'invalid'}, stack);
    const locked = behaviorModuleLockedRow(document, node.capabilityId);
    requireModule(locked, 'Module node is missing its locked contract: ' + nodeId, unavailable, stack);
    let definition: BehaviorModuleDefinition;
    const stored = library.get(node.capabilityId);
    requireModule(stored, 'Module is not available: ' + key, unavailable, stack);
    try {
        definition = readBehaviorModule(stored);
    } catch (error) {
        throw new ModuleFieldError(message(error), unavailable);
    }
    requireModule(
        behaviorModuleLock(locked) === behaviorModuleLock(behaviorModulePlaceholderRow(definition)),
        'Module card disagrees with its stored content: ' + key,
        unavailable,
        stack
    );
    const body = inlineModules(definition.document, library, [...stack, key]),
        iface = behaviorModuleInterface(body);
    requireModule(
        !body.inputs?.length,
        authoringText('authoringMessages.behaviorModule.convert_the_module_s_exposed_87eb32', {}),
        {reason: 'inputs-in-body'},
        stack
    );
    const boundaries = new Set([...iface.inputs, ...iface.outputs].map(row => row.boundary));
    const interior = body.graph.nodes.filter(row => !boundaries.has(row.id));
    const taken = new Set(document.graph.nodes.filter(row => row.id !== nodeId).map(row => row.id)),
        rename = new Map<string, string>();
    for (const row of interior) {
        const id = uniqueNodeId(row.id, taken);
        taken.add(id);
        rename.set(row.id, id);
    }
    const wires = new Map<string, {source: {node: string; port: string}; target: {node: string; port: string}}>();
    for (const edge of document.graph.edges) {
        if (edge.to.node !== nodeId) continue;
        const entry = iface.inputs.find(row => row.port.id === edge.to.port);
        requireModule(
            entry,
            'Unknown module input port: ' + nodeId + '.' + edge.to.port,
            {reason: 'port-missing', port: {side: 'inputs', id: edge.to.port}},
            stack
        );
        wires.set(entry.port.id, {source: {...edge.from}, target: {node: rename.get(entry.inner.node)!, port: entry.inner.port}});
    }
    const literals = new Map<string, JsonValue>();
    for (const [port, value] of Object.entries(node.inputs ?? {})) {
        const entry = iface.inputs.find(row => row.port.id === port);
        requireModule(entry, 'Unknown module input literal: ' + nodeId + '.' + port, {reason: 'port-missing', port: {side: 'inputs', id: port}}, stack);
        literals.set(rename.get(entry.inner.node)! + SEPARATOR + entry.inner.port, value);
    }
    for (const entry of iface.inputs)
        requireModule(
            wires.has(entry.port.id) || literals.has(rename.get(entry.inner.node)! + SEPARATOR + entry.inner.port) || entry.innerPort.optional,
            'Module input is not connected: ' + nodeId + '.' + entry.port.id,
            {reason: 'input-unconnected', port: {side: 'inputs', id: entry.port.id}},
            stack
        );
    const offset = moduleOffset(document, nodeId, body, interior);
    const nodes: ForgeGraphNode[] = document.graph.nodes.filter(row => row.id !== nodeId).map(row => structuredClone(row) as ForgeGraphNode);
    const layout: Record<string, GraphPosition> = {...document.layout.nodes},
        names: Record<string, string> = {...document.layout.nodeNames};
    delete layout[nodeId];
    delete names[nodeId];
    for (const row of interior) {
        const id = rename.get(row.id)!,
            copy = structuredClone(row) as ForgeGraphNode;
        copy.id = id;
        const inputs = {...(copy.inputs ?? {})};
        for (const entry of iface.inputs) {
            if (rename.get(entry.inner.node) !== id) continue;
            const value = literals.get(id + SEPARATOR + entry.inner.port);
            if (value !== undefined) inputs[entry.inner.port] = value;
        }
        if (Object.keys(inputs).length) copy.inputs = inputs;
        else delete copy.inputs;
        nodes.push(copy);
        const position = graphPosition(body, row.id, 0);
        layout[id] = {x: Math.round(position.x + offset.x), y: Math.round(position.y + offset.y)};
        if (body.layout.nodeNames?.[row.id]) names[id] = body.layout.nodeNames[row.id];
    }
    const edges: ForgeGraphEdge[] = document.graph.edges
        .filter(edge => edge.from.node !== nodeId && edge.to.node !== nodeId)
        .map(edge => structuredClone(edge) as ForgeGraphEdge);
    // 模块体内部的线照抄（边界节点之间的线由下面的跨界改接代替）。
    for (const edge of body.graph.edges)
        if (rename.has(edge.from.node) && rename.has(edge.to.node))
            edges.push({from: {node: rename.get(edge.from.node)!, port: edge.from.port}, to: {node: rename.get(edge.to.node)!, port: edge.to.port}});
    for (const entry of iface.inputs) {
        const wire = wires.get(entry.port.id);
        if (wire) edges.push({from: wire.source, to: wire.target});
    }
    for (const edge of document.graph.edges) {
        if (edge.from.node !== nodeId) continue;
        const entry = iface.outputs.find(row => row.port.id === edge.from.port);
        requireModule(
            entry,
            'Unknown module output port: ' + nodeId + '.' + edge.from.port,
            {reason: 'port-missing', port: {side: 'outputs', id: edge.from.port}},
            stack
        );
        edges.push({from: {node: rename.get(entry.inner.node)!, port: entry.inner.port}, to: {...edge.to}});
    }
    const entrypoints = document.graph.entrypoints.filter(id => id !== nodeId);
    if (document.graph.entrypoints.includes(nodeId)) for (const id of body.graph.entrypoints) if (rename.has(id)) entrypoints.push(rename.get(id)!);
    const groups = document.layout.groups?.map(group =>
        group.nodes.includes(nodeId)
            ? {...group, nodes: [...new Set(group.nodes.filter(id => id !== nodeId).concat(interior.map(row => rename.get(row.id)!)))]}
            : group
    );
    const audio = mergeModuleAudio(document.audio ?? [], referencedCustomSounds({audio: body.audio, graph: {...body.graph, nodes: interior}}));
    const inputs = document.inputs?.map(input => ({
        ...input,
        targets: input.targets.map(target => {
            if (target.node !== nodeId) return target;
            const entry = target.kind === 'input' && iface.inputs.find(row => row.port.id === target.name);
            requireModule(
                entry,
                authoringText('authoringMessages.behaviorModule.an_exposed_module_field_has_c6348c', {}),
                {reason: 'port-missing', ...(target.kind === 'input' ? {port: {side: 'inputs' as const, id: target.name}} : {})},
                stack
            );
            return {...target, node: rename.get(entry.inner.node)!, name: entry.inner.port};
        })
    }));
    return readGraphDocument({
        ...document,
        graph: {...document.graph, nodes, edges, entrypoints: [...new Set(entrypoints)]},
        contracts: mergeBodyContracts(document.contracts, body.contracts),
        layout: {...document.layout, nodes: layout, nodeNames: names, ...(groups ? {groups} : {})},
        ...(inputs ? {inputs} : {}),
        ...(audio.length ? {audio} : {})
    });
}
/** 模块体里卡片引用的音频随展开并进宿主文档：按 {id, revision} 只收一次；宿主已有同一 id 的另一版就是
 *  两份内容争同一段音频，明确拒绝而不是挑一份。合并后的段数与总量仍由文档读取时的音频上限判定。 */
function mergeModuleAudio(host: readonly CustomSound[], incoming: readonly CustomSound[]): CustomSound[] {
    const merged = [...host];
    for (const clip of incoming) {
        const existing = merged.find(row => row.reference.id === clip.reference.id);
        if (!existing) {
            merged.push(clip);
            continue;
        }
        requireRuntime(
            existing.reference.revision === clip.reference.revision,
            t('authoringMessages.behaviorModule.module_audio_clip_has_a_d3b2fd', {value1: clip.name, value2: clip.name, value3: clip.reference.id})
        );
    }
    return merged;
}
function moduleOffset(document: GraphDocument, nodeId: string, body: GraphDocument, interior: readonly ForgeGraphNode[]): GraphPosition {
    const anchor = graphPosition(
        document,
        nodeId,
        document.graph.nodes.findIndex(row => row.id === nodeId)
    );
    if (!interior.length) return {x: 0, y: 0};
    const positions = interior.map((row, index) => graphPosition(body, row.id, index));
    return {
        x: anchor.x - positions.reduce((sum, row) => sum + row.x, 0) / positions.length,
        y: anchor.y - positions.reduce((sum, row) => sum + row.y, 0) / positions.length
    };
}
function interfaceRows(document: GraphDocument): CapabilityDefinition[] {
    return (document.contracts?.capabilities ?? []).filter(isBoundaryRow);
}
function isBoundaryRow(row: CapabilityDefinition): boolean {
    return row.owner === behaviorModuleProviderId && (INPUT_ROW.test(row.id) || OUTPUT_ROW.test(row.id));
}
/** 模块自己的契约：边界的接口行、它引用的模块行，以及文档自己带进来的额外能力行（机制图之类）；
 *  整份节点库不写进文档，它在加载时由 `graphDocumentRegistry` 合进来。 */
function normalizeModuleContracts(document: GraphDocument): ForgeRegistrySeed {
    const seed = logicPrimitiveSeed(),
        capabilityIds = new Set(seed.capabilities.map(row => row.id)),
        providerIds = new Set(seed.providers.map(row => row.id));
    const capabilities = (document.contracts?.capabilities ?? []).filter(row => row.owner === behaviorModuleProviderId || !capabilityIds.has(row.id));
    const providers = (document.contracts?.providers ?? []).filter(row => row.id !== behaviorModuleProviderId && !providerIds.has(row.id));
    return {providers: [behaviorModuleProviderRow(), ...providers], capabilities, bindings: []};
}
/** 节点库是加载路径上的默认注册状态，写进文档的契约不该重复它：只留下文档真正多出来的行
 *  （模块边界行、模块引用行、机制图这类自带契约的行）。 */
function withoutSeededVocabulary(seed: ForgeRegistrySeed): ForgeRegistrySeed {
    const catalog = logicPrimitiveSeed(),
        capabilityIds = new Set(catalog.capabilities.map(row => row.id)),
        providerIds = new Set(catalog.providers.map(row => row.id));
    return {
        ...seed,
        providers: seed.providers.filter(row => !providerIds.has(row.id)),
        capabilities: seed.capabilities.filter(row => !capabilityIds.has(row.id))
    };
}
/** 展开收尾：图里已经没有模块节点，模块 provider 与它名下的行（边界行、引用行）一起收回。 */
function withoutModuleRows(seed: ForgeRegistrySeed): ForgeRegistrySeed {
    return {
        ...seed,
        providers: seed.providers.filter(row => row.id !== behaviorModuleProviderId),
        capabilities: seed.capabilities.filter(row => row.owner !== behaviorModuleProviderId)
    };
}
/** 把模块行加进文档契约：节点库本身不写进文档，只写它多出来的行加这一层要锁的模块行。 */
function applyModuleRows(base: ForgeRegistrySeed | undefined, rows: readonly CapabilityDefinition[]): ForgeRegistrySeed {
    const seed = withoutSeededVocabulary(base ?? logicPrimitiveSeed()),
        byId = new Map(seed.capabilities.map(row => [row.id, row]));
    for (const row of rows) byId.set(row.id, row);
    return {
        ...seed,
        providers: [...seed.providers.filter(row => row.id !== behaviorModuleProviderId), behaviorModuleProviderRow()],
        capabilities: [...byId.values()],
        bindings: []
    };
}
function boundaryRow(
    id: string,
    label: string,
    version: string,
    direction: 'input' | 'output',
    port: GraphPort,
    authority: GraphDocument['graph']['authority'],
    domains: readonly ResourceDomain[],
    text?: BehaviorModulePortText
): CapabilityDefinition {
    const execution = port.type === 'execution',
        world = !execution && (worldPortTypes as readonly string[]).includes(port.type);
    const declared = barePort(port, boundaryPortId(port.type));
    const kind: CapabilityKind = direction === 'input' ? (execution ? 'trigger' : 'selector') : execution ? 'control' : 'trigger';
    const graph: CapabilityGraphContract =
        direction === 'input'
            ? {
                  domains,
                  execution: execution ? authority : world ? 'query' : 'pure',
                  inputs: [],
                  outputs: [declared],
                  parameters: [],
                  ...(world ? {reads: ['world'] as const} : {})
              }
            : {domains, execution: authority, inputs: [declared], outputs: [], parameters: []};
    return {id, owner: behaviorModuleProviderId, kind, label, version, parameters: portParameters({description: label, summary: label}, text), graph};
}
/** 边界节点上唯一的那个端口名：执行口叫 exec，其余叫 value。 */
function boundaryPortId(type: GraphPort['type']): string {
    return type === 'execution' ? 'exec' : 'value';
}
/** 选区的开口在这份图里的键：节点 id 与端口 id 一起才认得出一个开口（UI 与这里用同一个键）。 */
function boundaryEntryKey(entry: {node: string; port: string}): string {
    return entry.node + SEPARATOR + entry.port;
}
/** 边界行里作者写的端口名字与说明：只是展示元数据，接口本身（id、类型、顺序）不看它。 */
function portText(row: CapabilityDefinition): BehaviorModulePortText {
    const name = row.parameters.portName,
        label = row.parameters.portLabel;
    return {...(typeof name === 'string' && name ? {name} : {}), ...(typeof label === 'string' && label ? {label} : {})};
}
/** 端口名字与说明是展示元数据：`name` 缺省表示“没改”，空串表示“清掉作者写的这一项”。 */
function portParameters(base: {[key: string]: JsonValue}, text?: BehaviorModulePortText): {[key: string]: JsonValue} {
    if (!text) return {...base};
    const next: {[key: string]: JsonValue} = {...base},
        name = text.name?.trim(),
        label = text.label?.trim();
    requireRuntime((name ?? '').length <= 80 && (label ?? '').length <= 280, 'Module port text is too long');
    if (text.name !== undefined) {
        if (name) next.portName = name;
        else delete next.portName;
    }
    if (text.label !== undefined) {
        if (label) next.portLabel = label;
        else delete next.portLabel;
    }
    return next;
}
/** 边界节点上的端口声明：值契约照抄，位置信息（id、可缺席、解析参数）不跟着走。 */
function barePort(port: GraphPort, id: string): GraphPort {
    const next: GraphPort = structuredClone(port);
    delete next.optional;
    delete next.valueTypeParameter;
    next.id = id;
    return next;
}
/** 消费者看到的端口：id 换成作者起的名字（默认 in_<n> / out_<n>），和边界节点一样不带可缺席，输入必须被接上。 */
function exposedPort(port: GraphPort, id: string): GraphPort {
    return barePort(port, id);
}
/** 只比“这个端口是什么值”：id 与作者写的名字/说明都不算契约。 */
function valuePort(port: GraphPort, id: string): GraphPort {
    const next = barePort(port, id);
    delete next.name;
    delete next.label;
    return next;
}
function sameValueContract(left: GraphPort, right: GraphPort): boolean {
    return canonicalProjectionJson(valuePort(left, '')) === canonicalProjectionJson(valuePort(right, ''));
}
function portOf(document: GraphDocument, node: string, port: string, side: 'inputs' | 'outputs', registry = graphDocumentRegistry(document)): GraphPort {
    const row = document.graph.nodes.find(row => row.id === node);
    requireRuntime(row, 'Unknown module node: ' + node);
    const meta = registry.getCapability(row.capabilityId)?.graph;
    requireRuntime(meta, 'Unknown capability: ' + row.capabilityId);
    const found = resolveGraphContract(meta, row.parameters, row.promotions)[side].find(candidate => candidate.id === port);
    requireRuntime(found, 'Unknown graph port: ' + node + '.' + port);
    return found;
}
function moduleDomains(registry: ReturnType<typeof graphDocumentRegistry>, nodes: readonly ForgeGraphNode[], id: string): ResourceDomain[] {
    let domains = [...resourceDomains];
    for (const node of nodes) {
        const meta = registry.getCapability(node.capabilityId)?.graph;
        requireRuntime(meta, 'Unknown capability: ' + node.capabilityId);
        domains = domains.filter(domain => meta.domains.includes(domain));
    }
    requireRuntime(domains.length > 0, 'Module nodes share no consumer domain: ' + id);
    return domains;
}
/** 边界节点是接口的管道，不算模块自身的层级；这里只看真正干活的内部节点。 */
function moduleTier(document: GraphDocument): 'pure' | 'query' | 'executed' {
    const registry = graphDocumentRegistry(document);
    let tier: 'pure' | 'query' | 'executed' = 'pure';
    for (const node of document.graph.nodes) {
        if (isBehaviorModuleBoundaryCapability(node.capabilityId)) continue;
        const meta = registry.getCapability(node.capabilityId)?.graph;
        requireRuntime(meta, 'Unknown capability: ' + node.capabilityId);
        if (!isEvaluatedTier(meta.execution)) tier = 'executed';
        else if (meta.execution === 'query' && tier === 'pure') tier = 'query';
    }
    return tier;
}
/** 文档里没有 contracts 时不能把它当字段写回去：显式的 undefined 不是合法 JSON。 */
function withoutContracts(document: GraphDocument): Omit<GraphDocument, 'contracts'> {
    const {contracts, ...rest} = document;
    return rest;
}
/** 写进文档的契约：模块行是必须的，节点库本身不是。基准里除了模块行之外没有别的东西时就不写
 *  contracts（读出来与“从来没有 contracts”完全一样），否则只写那部分真实能力加模块行。 */
function explicitContracts(base: ForgeRegistrySeed | undefined, rows: readonly CapabilityDefinition[]): ForgeRegistrySeed | undefined {
    const merged = applyModuleRows(base, rows);
    return isPrimitiveSeed(merged) ? undefined : merged;
}
/** The node library's canonical text is written once per loaded seed; contracts of another size never equal it. */
const seedTexts = new WeakMap<ForgeRegistrySeed, string>();
function isPrimitiveSeed(contracts: ForgeRegistrySeed): boolean {
    const seed = logicPrimitiveSeed();
    if (contracts.capabilities.length !== seed.capabilities.length || contracts.providers.length !== seed.providers.length) return false;
    let text = seedTexts.get(seed);
    if (text === undefined) seedTexts.set(seed, (text = canonicalProjectionJson(seed)));
    return canonicalProjectionJson(contracts) === text;
}
/** 模块文档的契约：基准里真正多出来的行 + 自己的边界行。边界行是文档读出接口的唯一依据，所以
 *  永远写进去，而整份节点库不写。 */
function moduleContracts(base: ForgeRegistrySeed | undefined, rows: readonly CapabilityDefinition[]): ForgeRegistrySeed {
    return applyModuleRows(explicitContracts(base, []), rows);
}
/** 展开后图里用得到的真实能力行要跟着走（模块体可能自带额外契约）。模块行与模块 provider 留着，
 *  等这一层所有模块节点都展开完，再由 stripModuleContracts 一起收回。 */
function mergeBodyContracts(base: ForgeRegistrySeed | undefined, incoming: ForgeRegistrySeed | undefined): ForgeRegistrySeed {
    const merged = applyModuleRows(base, []),
        catalog = new Set(logicPrimitiveSeed().capabilities.map(row => row.id)),
        byId = new Map(merged.capabilities.map(row => [row.id, row]));
    for (const row of incoming?.capabilities ?? []) if (!isBoundaryRow(row) && !catalog.has(row.id)) byId.set(row.id, row);
    const providers = [...merged.providers, ...(incoming?.providers ?? [])];
    return {providers: [...new Map(providers.map(row => [row.id, row])).values()], capabilities: [...byId.values()], bindings: []};
}
/** 文档里已经没有边界行/模块引用行时把 contracts 收回 undefined，这样“展开后”与“从来没折过”
 *  的文档逐字相同（修订号也因此相同）。 */
function normalizeContracts(contracts: ForgeRegistrySeed | undefined): ForgeRegistrySeed | undefined {
    if (!contracts) return undefined;
    const normalized = withoutModuleRows(contracts);
    if (isPrimitiveSeed(normalized)) return undefined;
    return normalized.providers.length || normalized.capabilities.length ? normalized : undefined;
}
function uniqueNodeId(candidate: string, taken: Set<string>): string {
    const base = ('N_' + candidate.replace(/[^A-Za-z0-9_-]/g, '_')).replace(/^N_([A-Za-z])/, '$1').slice(0, 120);
    if (NODE_NAME.test(base) && !taken.has(base)) return base;
    for (let index = 2; ; index++) {
        const next = (base + '_' + index).slice(0, 128);
        if (NODE_NAME.test(next) && !taken.has(next)) return next;
    }
}
function graphPosition(document: GraphDocument, id: string, index: number): GraphPosition {
    return document.layout.nodes[id] ?? {x: 40 + (index % 3) * 336, y: 40 + Math.floor(index / 3) * 240};
}
function authoringIssue(document: GraphDocument): string | undefined {
    try {
        validateForgeAuthoringGraph(document.graph, graphDocumentRegistry(document));
        return undefined;
    } catch (error) {
        return message(error);
    }
}
function order(left: string, right: string): number {
    return left < right ? -1 : left > right ? 1 : 0;
}
function message(error: unknown): string {
    return errorMessage(error);
}
