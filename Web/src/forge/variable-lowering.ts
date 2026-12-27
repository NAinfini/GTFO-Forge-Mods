import {fnv1a32, sha256Bytes} from './lib/hash.ts';
import type {CapabilityDefinition, CapabilityGraphContract, ForgeGraph, ForgeGraphEdge, ForgeGraphNode, JsonValue} from './contracts.ts';
import type {ForgeEngineLevelVariableBinding, ForgePlanVariableRow} from './runtime-contracts.ts';
import {ForgeRegistry} from './registry.ts';
import {forgePresentCarried, isWhenPresentNode} from './control-lowering.ts';
import {resolveGraphContract} from './graph-schema.ts';
import {ForgeGraphValidationError, type ForgeGraphIssue} from './graph.ts';
import {runtimePlanVariables, runtimeVariableResourceKinds} from './runtime-schema.ts';
import {runtimeText} from './runtime-fields.ts';
import {errorMessage, jsonEqual} from './json.ts';

/** The kernel's own variable, latch (`once`) and message rows. The plan ABI has no declaration step:
 *  a declaration is a plan-header row (`variables[]`, one per stable identity and scope), and a read
 *  or write step names it by `name`. A door, a terminal or a running wave kept for the whole level
 *  is an ordinary `level` variable of type entity or handle. This module owns exactly that
 *  translation, so one lowering serves the compiler and the template check instead of each writing
 *  its own.
 *
 *  The authoring contract keeps a handle port from a declaration to its readers (`variable`): it is
 *  the one wire an author draws, and it is what keeps the declaration in the graph
 *  the DAG validator sees. The mod registers it as an optional input too; lowering removes the
 *  declaration and its wire, so in a plan the port is simply unconnected. */
export const forgeVariableCapabilityIds = {
    declare: 'forge.variable.store.declare',
    read: 'forge.variable.store.read',
    write: 'forge.variable.store.write',
    emit: 'forge.control.message.emit',
    logRecord: 'forge.control.log.record',
    messageReceived: 'forge.trigger.status.event_received',
    variableChanged: 'forge.trigger.status.variable_changed',
    once: 'forge.control.flow.once',
    wait: 'forge.control.flow.wait_event'
} as const;

/** A custom message's name, spelled the one way `VariableContracts.IsMessageName` accepts it: the sender's `message`
 *  and the receiver's claim filter must agree, and the loader refuses any other spelling. */
export function isForgeMessageName(value: unknown): value is string {
    return typeof value === 'string' && value.length <= 64 && /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/.test(value);
}

/** What an author wrote as a message name becomes the one spelling the runtime accepts: text trimmed and normalised that
 *  already is a valid name stays as it is, anything else (Chinese, capitals, spaces) is its deterministic double hash,
 *  so the sender and the receiver agree wherever the same text is written. The authored document keeps the text. */
export function forgeMessageInternalName(text: string): string {
    const name = text.trim().normalize('NFC');
    if (isForgeMessageName(name)) return name;
    const hex = (value: number) => value.toString(16).padStart(8, '0');
    return 'msg.h' + hex(fnv1a32(name)) + hex(fnv1a32('\0' + name));
}
const messageNameCapabilities: ReadonlySet<string> = new Set([
    forgeVariableCapabilityIds.emit,
    forgeVariableCapabilityIds.messageReceived,
    forgeVariableCapabilityIds.wait
]);
/** Rewrites every sender, receiver and wait-for-message name to its internal spelling before the graph is validated and compiled.
 *  A blank name stays blank: the graph check refuses it by its own code. */
export function lowerMessageNames(graph: ForgeGraph): ForgeGraph {
    const spelled = (node: ForgeGraphNode) =>
        messageNameCapabilities.has(node.capabilityId) &&
        typeof node.parameters?.message === 'string' &&
        node.parameters.message.trim() !== '' &&
        forgeMessageInternalName(node.parameters.message) !== node.parameters.message;
    if (!graph.nodes.some(spelled)) return graph;
    return {
        ...graph,
        nodes: graph.nodes.map(node =>
            spelled(node) ? {...node, parameters: {...node.parameters, message: forgeMessageInternalName(node.parameters.message as string)}} : node
        )
    };
}
/** The authoring-only declaration row: the plan header is its only runtime form, so no step ever
 *  runs it, and every compile path adds it from the catalog the way it adds a pure built-in. */
export const forgeVariableDeclarationIds: readonly string[] = [forgeVariableCapabilityIds.declare];

export const forgeVariableIssueCodes = {
    identity: 'variable-identity',
    identityBudget: 'variable-identity-budget',
    type: 'variable-type',
    scope: 'variable-scope',
    initial: 'variable-initial',
    undeclared: 'variable-undeclared',
    value: 'variable-value',
    count: 'variable-count'
} as const;

type VariableIssueTarget = Pick<ForgeGraphIssue, 'parameter' | 'port'>;
function requireVariable(ok: unknown, code: string, node: string, diagnostic: string, target: VariableIssueTarget = {}): asserts ok {
    if (ok) return;
    const field = target.parameter ? 'parameters.' + target.parameter : target.port ? target.port.side + '.' + target.port.id : '';
    throw new ForgeGraphValidationError([{code, node, ...target, path: `graph.nodes.${node}${field ? '.' + field : ''}`, params: {}, diagnostic}]);
}

/** An injective spelling of the resource-local stable node identity, never of its display name or
 * revision. Underscores are escaped too, so literal escape-looking ids cannot collide. Each escaped
 * UTF-16 code unit has exactly four hex digits; even distinct surrogate sequences stay distinct. */
const identitySegment = (id: string) => id.replace(/[^a-z0-9]/g, unit => '_' + unit.charCodeAt(0).toString(16).padStart(4, '0'));
const identityValue = (segment: string) => segment.replace(/_([0-9a-f]{4})/g, (_escape, hex: string) => String.fromCharCode(parseInt(hex, 16)));
function runtimeVariableIdentity(resourceId: string, nodeId: string): string {
    return `var.r${identitySegment(resourceId)}.n${identitySegment(nodeId)}`;
}
/** A bounded identity from the exact source-authorized tuple. JSON preserves tuple boundaries and
 * lone UTF-16 surrogates; display labels, revisions and versions never contribute to the key. */
export async function runtimeLevelVariableIdentity(packageId: string, level: string, id: string): Promise<string> {
    runtimeText(packageId, 'registered variable.package');
    runtimeText(level, 'registered variable.level');
    runtimeText(id, 'registered variable.id');
    const bytes = new TextEncoder().encode(JSON.stringify([packageId, level, id]));
    const digest = await sha256Bytes(bytes);
    return 'var.g' + digest;
}
export const isRuntimeLevelVariableIdentity = (identity: string): boolean => /^var\.g[0-9a-f]{64}$/.test(identity);
/** 地图登记的变量（上面那种 `var.g` 身份）能用的作用域：关卡与玩家。降到计划、从计划重建与地图登记都只问这一处。 */
export const isRegisteredVariableScope = (scope: unknown): boolean => scope === 'level' || scope === 'player';

/** A plan recompiled for validation must restore the original declaration id, not an index-based
 * temporary id. Accept only this resource's canonical spelling; no display-name or legacy path. */
export function runtimeVariableNodeId(resourceId: string, identity: string): string | undefined {
    const prefix = runtimeVariableIdentity(resourceId, '');
    if (!identity.startsWith(prefix)) return undefined;
    const nodeId = identityValue(identity.slice(prefix.length));
    return nodeId && runtimeVariableIdentity(resourceId, nodeId) === identity ? nodeId : undefined;
}

/** The one authoring-only input port per row: the wire from the declaration the step reads at. */
const declarationPorts: Readonly<Record<string, string>> = {
    [forgeVariableCapabilityIds.read]: 'variable',
    [forgeVariableCapabilityIds.write]: 'variable'
};
/** The declaration row each authoring-only port leads back to. */
const declarationFamilies: Readonly<Record<string, string>> = {
    variable: forgeVariableCapabilityIds.declare
};
export function kernelDeclarationPort(capabilityId: string): string | undefined {
    return declarationPorts[capabilityId];
}
function kernelDeclarationCapability(port: string): string | undefined {
    return declarationFamilies[port];
}

/** The one handle member a variable can hold, spelled the way the mod's `VariableValueTypes.EffectHandlePort`
 *  names it: a guarded `effect` handle (a running wave or alarm) with the encounter lifetime. */
const variableHandlePortType = 'handle:effect';
/** One declaration as the plan header carries it. `type` is the header's own spelling, which the
 *  mod documents as the port vocabulary's other spelling (`RuntimeVariables.cs`): number→number,
 *  boolean→flag, string→text, entity→entity, handle:effect→handle. */
const variableResourceTypes: readonly string[] = runtimeVariableResourceKinds.map(kind => 'resource:' + kind);
export const variableHeaderTypes: Readonly<Record<string, string>> = {
    integer: 'integer',
    number: 'number',
    boolean: 'flag',
    string: 'text',
    entity: 'entity',
    [variableHandlePortType]: 'handle',
    'handle:sound': 'handle:sound',
    'handle:effect:entity_life': 'handle:effect:entity_life',
    // A chosen enemy, weapon or tool: the header and the read/write rows spell the type the same way (`resource:<kind>`).
    ...Object.fromEntries(variableResourceTypes.map(type => [type, type]))
};
/** The value a fresh entry gets when the author set none, keyed by the read/write port vocabulary.
 *  The header always carries one: the mod validates it against the declared type at load, and an
 *  entity or a handle starts empty. */
export const variableInitialDefaults: Readonly<Record<string, JsonValue>> = {
    integer: 0,
    number: 0,
    boolean: false,
    string: '',
    entity: null,
    [variableHandlePortType]: null,
    'handle:sound': null,
    'handle:effect:entity_life': null,
    // Nothing is chosen until a write chooses it: reading it unchosen is an absent value a `present` step guards.
    ...Object.fromEntries(variableResourceTypes.map(type => [type, null]))
};
/** The header type's spelling back in the read/write rows' port vocabulary, which is the other half
 *  of the same rule: `flag`/`text`/`handle` are the header's names for `boolean`/`string`/`handle:effect`. */
export function declaredPortType(headerType: string): string {
    return headerType === 'flag' ? 'boolean' : headerType === 'text' ? 'string' : headerType === 'handle' ? variableHandlePortType : headerType;
}

interface LoweredVariableDeclarations {
    graph: ForgeGraph;
    variables: readonly ForgePlanVariableRow[];
    /** The reads of the lowered graph whose value is always there (see `holdsDefault`). */
    presentReads: ReadonlySet<string>;
}

/** A chosen enemy, weapon or tool declared with a default is always one: the runtime refuses a write of nothing
 *  to it, so every read of it is a value, and the author does not need a when-present step in front of it. A
 *  resource variable with no default starts unchosen and stays possibly missing. */
const holdsDefault = (headerType: string, initial: JsonValue | undefined): boolean => headerType.startsWith('resource:') && initial != null;

/** The reads of an authored graph whose declaration holds a default. `registered` carries the initial value a
 *  level registration gives a declaration card, which replaces the card's own literal exactly as lowering does. */
export function presentVariableReads(graph: ForgeGraph, registered: ReadonlyMap<string, JsonValue> = new Map()): ReadonlySet<string> {
    const nodes = new Map(graph.nodes.map(node => [node.id, node]));
    const present = new Set<string>();
    for (const edge of graph.edges) {
        if (edge.to.port !== 'variable' || edge.from.port !== 'variable') continue;
        const reader = nodes.get(edge.to.node),
            declaration = nodes.get(edge.from.node);
        if (reader?.capabilityId !== forgeVariableCapabilityIds.read || declaration?.capabilityId !== forgeVariableCapabilityIds.declare) continue;
        const type = declaration.parameters.value_type;
        const initial = registered.has(declaration.id) ? registered.get(declaration.id) : declaration.inputs?.initial;
        if (typeof type === 'string' && holdsDefault(variableHeaderTypes[type] ?? '', initial)) present.add(reader.id);
    }
    return present;
}

/** The contract of a read whose value is always there: the value output stops being nullable. */
export function presentReadContract(contract: CapabilityGraphContract): CapabilityGraphContract {
    return {
        ...contract,
        outputs: contract.outputs.map(port => {
            if (port.id !== 'value') return port;
            const {nullable: _missing, ...rest} = port;
            return rest;
        })
    };
}

/** One declaration node, resolved from its own parameters and literals. */
interface Declaration {
    nodeId: string;
    name: string;
    label: unknown;
    headerType: string;
    scope: ForgePlanVariableRow['scope'];
    initial: JsonValue;
}

const headerOrder = (a: {id: string}, b: {id: string}): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const isDeclaration = (capabilityId: string): boolean => capabilityId === forgeVariableCapabilityIds.declare;
/** One structural parameter of a declaration node, read as the contract's own member list allows:
 *  a value the contract does not offer is refused here rather than written into a plan header. */
function memberParameter(definition: CapabilityDefinition | undefined, node: ForgeGraphNode, id: string): string | undefined {
    const value = node.parameters?.[id];
    return typeof value === 'string' && definition?.graph?.parameters.find(row => row.id === id)?.values?.includes(value) === true ? value : undefined;
}
/** The value types a variable read or write can move: the port vocabulary a `g-var` node's
 *  `value_type` offers, the mod's `VariableValueTypes.PortTypes` plus its one guarded handle member. */
const variablePortTypes: readonly string[] = [
    'number',
    'boolean',
    'string',
    'entity',
    variableHandlePortType,
    'handle:sound',
    'handle:effect:entity_life',
    'integer',
    ...variableResourceTypes
];

/** Resolve the declaration's type before checking literals and edges; never overwrite an explicit type.
 * Structural, binding and declaration-family validation still runs on the complete authored graph. */
export function inferVariableDeclarationTypes(graph: ForgeGraph): ForgeGraph {
    const nodes = new Map(graph.nodes.map(node => [node.id, node]));
    const declarations = new Map(
        graph.edges.filter(edge => edge.to.port === 'variable' && edge.from.port === 'variable').map(edge => [edge.to.node, nodes.get(edge.from.node)])
    );
    return {
        ...graph,
        nodes: graph.nodes.map(node => {
            if (
                node.parameters.value_type !== undefined ||
                (node.capabilityId !== forgeVariableCapabilityIds.read && node.capabilityId !== forgeVariableCapabilityIds.write)
            )
                return node;
            const declaration = declarations.get(node.id);
            const type = declaration?.parameters.value_type;
            return declaration?.capabilityId === forgeVariableCapabilityIds.declare && typeof type === 'string' && variablePortTypes.includes(type)
                ? {...node, parameters: {...node.parameters, value_type: type}}
                : node;
        })
    };
}

/** The declared type as a port type, checked against the rows that can move it: the step's value
 *  port has to be the same member the declaration names, and the runtime refuses the read of a
 *  differently typed variable by name (`variable-type`). An authoring contract that does not type
 *  its value port (only a release registration does) can prove the numeric case alone, so anything
 *  else is refused here instead of shipping a plan the loader resolves differently. */
function portTypeOf(definition: CapabilityDefinition, node: ForgeGraphNode, declaration: Declaration): string | undefined {
    const portType = declaredPortType(declaration.headerType);
    requireVariable(
        variablePortTypes.includes(portType),
        forgeVariableIssueCodes.type,
        node.id,
        `variable-type: ${node.id} reads a ${declaration.headerType}, which a variable read/write cannot move: ${declaration.name}`,
        {parameter: 'value_type'}
    );
    const parameter = definition.graph?.parameters.find(row => row.id === 'value_type');
    const typed =
        definition.graph?.outputs.some(port => port.valueTypeParameter === 'value_type') ||
        definition.graph?.inputs.some(port => port.valueTypeParameter === 'value_type');
    if (!parameter && !typed) {
        requireVariable(
            portType === 'number',
            forgeVariableIssueCodes.type,
            node.id,
            `variable-type: ${node.id} reads a ${declaration.headerType} variable through a contract that only proves the numeric case: ${declaration.name}`,
            {parameter: 'value_type'}
        );
        return undefined;
    }
    if (parameter)
        requireVariable(
            parameter.values?.includes(portType) === true,
            forgeVariableIssueCodes.type,
            node.id,
            `variable-type: ${node.id} reads a ${declaration.headerType} variable, which its value port cannot carry: ${declaration.name}`,
            {parameter: 'value_type'}
        );
    return portType;
}

/**
 * Resolves every declaration in the graph and rewrites its readers onto it. The result is the
 * graph the runtime sees (declarations and their authoring wires removed, each reader's `name` and
 * `value_type` filled in), plus the header table.
 *
 *  `registry` is the AUTHORING registry — the one whose definitions still carry the declaration
 *  ports — because that is the contract the graph was validated against.
 */
export function lowerVariableDeclarations(
    graph: ForgeGraph,
    registry: ForgeRegistry,
    resourceId: string,
    levelVariables: readonly ForgeEngineLevelVariableBinding[] = []
): LoweredVariableDeclarations {
    const declarations = new Map<string, Declaration>();
    const registered = new Map(levelVariables.map(row => [row.node, row]));
    requireVariable(
        registered.size === levelVariables.length,
        forgeVariableIssueCodes.identity,
        levelVariables.at(-1)?.node ?? '',
        'variable-identity: A declaration has more than one registered level binding'
    );
    for (const node of graph.nodes) {
        if (!isDeclaration(node.capabilityId)) continue;
        requireVariable(
            typeof resourceId === 'string' && resourceId.length > 0 && !declarations.has(node.id),
            forgeVariableIssueCodes.identity,
            node.id,
            `variable-identity: Missing resource identity or repeated declaration identity: ${node.id}`
        );
        const definition = registry.getCapability(node.capabilityId);
        const valueType = memberParameter(definition, node, 'value_type');
        const headerType = valueType === undefined ? undefined : variableHeaderTypes[valueType];
        requireVariable(
            headerType !== undefined,
            forgeVariableIssueCodes.type,
            node.id,
            `variable-type: Unknown declared type: ${node.id}.${String(node.parameters?.value_type)}`,
            {parameter: 'value_type'}
        );
        const scope = memberParameter(definition, node, 'scope') as ForgePlanVariableRow['scope'] | undefined;
        requireVariable(
            scope !== undefined,
            forgeVariableIssueCodes.scope,
            node.id,
            `variable-scope: Unknown variable scope: ${node.id}.${String(node.parameters?.scope)}`,
            {parameter: 'scope'}
        );
        const global = registered.get(node.id);
        requireVariable(
            !global || isRegisteredVariableScope(scope),
            forgeVariableIssueCodes.scope,
            node.id,
            `variable-scope: A map-registered variable requires level or player scope: ${node.id}`,
            {parameter: 'scope'}
        );
        requireVariable(
            !global || global.type === headerType,
            forgeVariableIssueCodes.type,
            node.id,
            `variable-type: Registered level declaration has another type: ${node.id}`,
            {parameter: 'value_type'}
        );
        requireVariable(
            !global || isRuntimeLevelVariableIdentity(global.key),
            forgeVariableIssueCodes.identity,
            node.id,
            `variable-identity: Noncanonical registered variable identity: ${node.id}`
        );
        const name = global ? global.key : runtimeVariableIdentity(resourceId, node.id);
        // RuntimeJson.Id accepts at most 256 characters. Display text is not a runtime input.
        requireVariable(
            name.length <= 256,
            forgeVariableIssueCodes.identityBudget,
            node.id,
            `variable-identity-budget: Variable identity exceeds the runtime's 256 character limit: ${node.id}`
        );
        requireVariable(
            !graph.edges.some(edge => edge.to.node === node.id && edge.to.port === 'initial'),
            forgeVariableIssueCodes.initial,
            node.id,
            `variable-initial: A declaration requires a compile-time literal initial value: ${node.id}`,
            {port: {side: 'inputs', id: 'initial'}}
        );
        const initial = (
            global
                ? global.initial
                : node.inputs && Object.hasOwn(node.inputs, 'initial')
                  ? node.inputs.initial
                  : variableInitialDefaults[declaredPortType(headerType!)]
        ) as JsonValue;
        const declaration: Declaration = {nodeId: node.id, name, label: node.parameters?.name, headerType: headerType!, scope: scope!, initial};
        // Reuse the loader's value contract. Identity, scope and type are resolved above, so a
        // refusal of this single-row header belongs to the authored initial-value field.
        try {
            runtimePlanVariables([{id: name, scope: scope!, type: headerType!, initial}], 'variables');
        } catch (error) {
            requireVariable(false, forgeVariableIssueCodes.value, node.id, errorMessage(error), {
                port: {side: 'inputs', id: 'initial'}
            });
        }
        declarations.set(node.id, declaration);
    }

    const incoming = new Map<string, ForgeGraphEdge[]>();
    for (const edge of graph.edges) incoming.set(edge.to.node, [...(incoming.get(edge.to.node) ?? []), edge]);
    const nodes: ForgeGraphNode[] = [],
        edges: ForgeGraphEdge[] = [],
        presentReads = new Set<string>();
    // Every read of a default-holding variable is collected before any write is judged, so the verdict does not depend on node order.
    for (const node of graph.nodes) {
        if (node.capabilityId !== forgeVariableCapabilityIds.read) continue;
        const wired = (incoming.get(node.id) ?? []).find(edge => edge.to.port === declarationPorts[node.capabilityId]);
        const declaration = wired && declarations.get(wired.from.node);
        if (declaration && holdsDefault(declaration.headerType, declaration.initial)) presentReads.add(node.id);
    }
    for (const node of graph.nodes) {
        if (isDeclaration(node.capabilityId)) continue;
        // A trigger takes no wire, so a variable-changed entry names the variable it watches by the name the author
        // gave it; exactly one declaration in the graph must carry that name, and the entry then filters on its identity.
        if (node.capabilityId === forgeVariableCapabilityIds.variableChanged) {
            const named = [...declarations.values()].filter(row => row.label === node.parameters?.name);
            requireVariable(
                named.length === 1,
                forgeVariableIssueCodes.undeclared,
                node.id,
                `variable-undeclared: ${node.id} watches ${String(node.parameters?.name)}, which ${named.length ? 'more than one declaration' : 'no declaration'} in this graph is named`,
                {parameter: 'name'}
            );
            nodes.push({...node, parameters: {...node.parameters, name: named[0]!.name}});
            continue;
        }
        const port = declarationPorts[node.capabilityId];
        if (port === undefined) {
            nodes.push(node);
            continue;
        }
        const definition = registry.getCapability(node.capabilityId);
        // Authoring references the declaration by its wire. Runtime plans are validated separately;
        // display names never resolve a reference or merge two distinct declarations.
        const wired = (incoming.get(node.id) ?? []).find(edge => edge.to.port === port);
        const declaration = wired && declarations.get(wired.from.node);
        requireVariable(
            declaration !== undefined && kernelDeclarationCapability(port) === forgeVariableCapabilityIds.declare,
            forgeVariableIssueCodes.undeclared,
            node.id,
            `variable-undeclared: ${node.id} reads a ${port} that no matching declaration declares${wired ? ': ' + wired.from.node : ''}`,
            {port: {side: 'inputs', id: port}}
        );
        const parameters: Record<string, JsonValue> = {...node.parameters, name: declaration!.name};
        if (holdsDefault(declaration!.headerType, declaration!.initial) && node.capabilityId !== forgeVariableCapabilityIds.read)
            requireVariable(
                writesAValue(node, graph, registry, incoming.get(node.id) ?? [], presentReads),
                forgeVariableIssueCodes.value,
                node.id,
                `variable-value: ${node.id} writes nothing, or a value that may be missing, to ${declaration!.name}, which has a default and always holds a value`,
                {port: {side: 'inputs', id: 'value'}}
            );
        const valueType = portTypeOf(definition!, node, declaration!);
        requireVariable(
            valueType === undefined || node.parameters?.value_type === undefined || node.parameters.value_type === valueType,
            forgeVariableIssueCodes.type,
            node.id,
            `variable-type: ${node.id} declares ${String(node.parameters?.value_type)} but ${declaration!.name} stores ${valueType}`,
            {parameter: 'value_type'}
        );
        if (valueType !== undefined) parameters.value_type = valueType;
        nodes.push({...node, parameters});
    }
    const removed = new Set(declarations.keys());
    for (const edge of graph.edges) if (!removed.has(edge.from.node) && !removed.has(edge.to.node)) edges.push(edge);
    // Ordinal by name, so one plan has one spelling of its header whatever order the author drew.
    const headers = new Map<string, ForgePlanVariableRow>();
    for (const row of declarations.values()) {
        const header = {id: row.name, scope: row.scope, type: row.headerType, initial: row.initial},
            previous = headers.get(row.name);
        requireVariable(
            !previous || jsonEqual(previous, header),
            forgeVariableIssueCodes.identity,
            row.nodeId,
            `variable-identity: Registered declarations disagree: ${row.nodeId}`
        );
        headers.set(row.name, header);
    }
    const variables = [...headers.values()].sort(headerOrder);
    // Rows are already individually valid, injectively named and sorted. The complete table adds
    // the loader's declaration-count limit; do not maintain a second copy of that limit here.
    try {
        runtimePlanVariables(variables, 'variables');
    } catch (error) {
        requireVariable(false, forgeVariableIssueCodes.count, [...declarations.keys()].at(-1)!, errorMessage(error));
    }
    const entrypoints = graph.entrypoints.filter(id => !removed.has(id));
    return {graph: {...graph, nodes, edges, entrypoints}, variables, presentReads};
}

/** Whether a write to a default-holding variable puts a value there: a typed-in literal, or a wire from a value
 *  that is never missing — a card output that is not nullable, a when-present step's forwarded value, or a read
 *  of another variable that holds a default. Anything else may write nothing, which the runtime refuses.
 *  `presentReads` holds every such read of the graph before the first write is judged. */
function writesAValue(
    node: ForgeGraphNode,
    graph: ForgeGraph,
    registry: ForgeRegistry,
    wires: readonly ForgeGraphEdge[],
    presentReads: ReadonlySet<string>
): boolean {
    const driver = wires.find(edge => edge.to.port === 'value');
    if (!driver) return node.inputs?.value != null;
    const source = graph.nodes.find(candidate => candidate.id === driver.from.node);
    if (!source) return false;
    if (isWhenPresentNode(source.capabilityId) && driver.from.port === forgePresentCarried) return true;
    if (presentReads.has(source.id) && driver.from.port === 'value') return true;
    const meta = registry.getCapability(source.capabilityId)?.graph;
    if (!meta) return false;
    const port = resolveGraphContract(meta, source.parameters, source.promotions).outputs.find(row => row.id === driver.from.port);
    return port !== undefined && port.nullable !== true && port.optional !== true;
}

/** The runtime contract of one kernel row. The mod registers the reviewed card's own ports,
 *  domains and optional `name`/`value_type`, including the optional declaration port; the only
 *  difference is the kind: variable nodes are an authoring category because the editor wires them
 *  to declarations, while the kernel executes the lowered rows as controls once the declaration
 *  wire has become a plan-header name. */
export function kernelRuntimeContract(definition: CapabilityDefinition): CapabilityDefinition {
    return declarationPorts[definition.id] === undefined ? definition : {...definition, kind: 'control'};
}
