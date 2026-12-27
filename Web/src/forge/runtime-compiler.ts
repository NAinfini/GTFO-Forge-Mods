import {forgeEngineManyPortTypes, forgeEngineSetWidth, forgeEngineValuePortTypes, forgeEngineWireLimits, resourceDomains} from './generated/wire.ts';
import type {
    BindingDefinition,
    CapabilityDefinition,
    CapabilityGraphContract,
    CompiledNodeLayout,
    CompiledPortSlot,
    ForgeGraph,
    ForgeGraphEdge,
    ForgeGraphNode,
    GraphCost,
    GraphEffect,
    GraphGate,
    GraphPort,
    JsonValue
} from './contracts.ts';
import {capabilityAcceptsBindingRole, graphCostFields, graphEffectFields, graphGateFields, isEvaluatedTier, evaluatedCapabilityKinds} from './contracts.ts';
import {effectRestored, gateIsScoped, gateScopeDefault} from './card-options.ts';
import {statusRemovalDefault} from './status-profiles.ts';
import {controlShape, forgeControlKind, requireControlBounds, requireControlMode, requireGroupLines} from './control-lowering.ts';
import {
    compiledNodeLayout,
    enumMemberAt,
    enumMemberIndex,
    enumMembersOf,
    isCommonResultPort,
    portCardinality,
    readResourceParameter,
    resolveGraphContract,
    validatePortLiteral,
    type GraphLiteralShape,
    graphHolderSubject
} from './graph-schema.ts';
import {runtimeAudioReference} from './resource-schema.ts';
import {
    ForgeGraphValidationError,
    assertForgeGraph,
    forgeGraphCrossTriggerCode,
    forgeGraphIssueCodes,
    forgeGraphReachablePart,
    forgeGraphSharedNodeIds,
    validateForgeGraph,
    validateReachableForgeAuthoringGraph,
    type ForgeGraphIssue
} from './graph.ts';
import {assertForgeJson, canonicalProjectionJson, errorMessage, isRecord} from './json.ts';
import {derivedMemo} from './derived-memo.ts';
import {logicPrimitiveSeed} from './logic-primitives.ts';
import {ForgeRegistry} from './registry.ts';
import type {
    CompiledForgeEnginePlan,
    ForgePlanAttachment,
    ForgePlanVariableRow,
    ForgeEngineCompileOptions,
    ForgeEngineEntrypoint,
    ForgeEngineEventBound,
    ForgeEngineInputBinding,
    ForgeEngineManifest,
    ForgeEngineNodeKind,
    ForgeEnginePlan,
    ForgeEngineStep
} from './runtime-contracts.ts';
import {forgeEventCommandBounds, forgeEngineNodeKinds} from './runtime-contracts.ts';
import {assertForgeEngineJson, planRuntimeOf, runtimeAttachments, runtimeBudget, runtimePlanVariables, validateForgeEngineManifest} from './runtime-schema.ts';
import {requireRuntime, runtimeFields, runtimeOrder, runtimeStrings, runtimeText} from './runtime-fields.ts';
import {
    declaredPortType,
    forgeVariableCapabilityIds,
    forgeVariableDeclarationIds,
    kernelDeclarationPort,
    kernelRuntimeContract,
    lowerMessageNames,
    lowerVariableDeclarations,
    presentReadContract,
    presentVariableReads,
    isRegisteredVariableScope,
    isRuntimeLevelVariableIdentity,
    runtimeVariableNodeId,
    variableInitialDefaults
} from './variable-lowering.ts';
import {parseMapObjectAddress} from './map-object-address.ts';
import {lowerCandidateScopes} from './candidate-scope-lowering.ts';
import {t} from '../shared/i18n/i18n.ts';
import {lowerTextResource} from './text-resource.ts';
import {formatVersion} from './forge-version.ts';
import {sha256Text} from './lib/hash.ts';

/** The canonical layout bytes of one plan node, as both sides hash them (`ForgeEnginePlan.layoutHash`): the block
 *  id, the input layout and the output layout, each followed by one line feed. A layout is the compact JSON array
 *  of the node's resolved ports in declaration order, every port one object whose keys are in ordinal order —
 *  exactly the bytes the loader's stable form writes for the layout it derives (`RuntimeGraphContracts.Layout`). */
export function forgeEngineLayoutBytes(blockId: string, layout: Pick<CompiledNodeLayout, 'inputs' | 'outputs'>): string {
    const ports = (slots: readonly CompiledPortSlot[]) =>
        JSON.stringify(
            slots.map(slot => ({
                cardinality: slot.cardinality,
                index: slot.index,
                lifetime: slot.lifetime,
                nullable: slot.nullable,
                optional: slot.optional,
                type: slot.type,
                valueSet: slot.valueSet
            }))
        );
    return blockId + '\n' + ports(layout.inputs) + '\n' + ports(layout.outputs) + '\n';
}

/** Whether a plan can move this port's value from one step's frame into another's: every declared
 *  value type, and a collection only in the types that have an element form. Mirrors the loader's
 *  own `MovablePort` (`RuntimePlan.cs`), asked here of an action output a later step reads, because
 *  compiling a slot the loader refuses would ship a plan that cannot load. */
function movableRuntimePort(port: GraphPort): boolean {
    return (
        forgeEngineValuePortTypes.some(type => type === port.type) &&
        (portCardinality(port) === 'one' || forgeEngineManyPortTypes.some(type => type === port.type))
    );
}
function readableActionPort(contract: CapabilityGraphContract, port: GraphPort): boolean {
    return movableRuntimePort(port) || (port.type === 'result' && contract.recipients?.result === port.id);
}
/** An enum literal as the plan carries it: the member's index in the port's set, and for a collection
 *  port the same index for every member, in the order the author listed them. The runtime never sees
 *  a member string. */
function enumLiteralIndices(port: GraphPort, value: JsonValue | undefined): JsonValue {
    if (portCardinality(port) === 'many') return (value as readonly string[]).map(member => enumMemberIndex(port.schema!, member));
    return enumMemberIndex(port.schema!, value as string);
}
/** The inverse, for reading a plan's literal back into the authored graph. */
function enumLiteralMembers(port: GraphPort, value: JsonValue, nodeId: string): JsonValue {
    if (portCardinality(port) !== 'many') return enumMemberAt(port.schema!, value as number);
    requireRuntime(Array.isArray(value), `Invalid runtime collection literal: ${nodeId}.${port.id}`);
    return (value as readonly JsonValue[]).map(index => enumMemberAt(port.schema!, index as number));
}
function sourceIdentity(value: unknown): asserts value is ForgeEngineCompileOptions['resource'] {
    runtimeFields(value, ['id', 'revision'], 'resource');
    runtimeText(value.id, 'resource.id');
    runtimeText(value.revision, 'resource.revision');
}
function optionsContract(input: unknown, manifest: ForgeEngineManifest): ForgeEngineCompileOptions {
    assertForgeJson(input, 'compileOptions');
    runtimeFields(input, ['planId', 'resource', 'limits', 'attachments'], 'compileOptions', ['levelVariables']);
    runtimeText(input.planId, 'planId');
    sourceIdentity(input.resource);
    runtimeBudget(input.limits, manifest.limits);
    // The mount targets are an input of the compile entry, never inferred from the graph: the
    // graph says what a behaviour does, the caller says which world objects it hangs on.
    runtimeAttachments(input.attachments, 'compileOptions.attachments');
    if (input.levelVariables !== undefined) {
        requireRuntime(Array.isArray(input.levelVariables), 'variable-identity: Expected registered level bindings');
        const nodes = new Set<string>();
        for (const row of input.levelVariables) {
            runtimeFields(row, ['node', 'key', 'type', 'initial'], 'compileOptions.levelVariables');
            runtimeText(row.node, 'compileOptions.levelVariables.node');
            runtimeText(row.key, 'compileOptions.levelVariables.key');
            requireRuntime(isRuntimeLevelVariableIdentity(row.key), 'variable-identity: Noncanonical registered variable key');
            runtimeText(row.type, 'compileOptions.levelVariables.type');
            requireRuntime(!nodes.has(row.node), 'variable-identity: Repeated registered declaration binding: ' + row.node);
            nodes.add(row.node);
            runtimePlanVariables([{id: row.key, scope: 'level', type: row.type, initial: row.initial}], 'compileOptions.levelVariables');
        }
    }
    return structuredClone({
        planId: input.planId,
        resource: input.resource,
        limits: input.limits,
        attachments: input.attachments,
        ...(input.levelVariables === undefined ? {} : {levelVariables: input.levelVariables})
    }) as ForgeEngineCompileOptions;
}
function definitionFor(node: ForgeGraphNode, registry: ForgeRegistry): CapabilityDefinition {
    return registry.getCapability(node.capabilityId)!;
}
/**
 * A trigger's structural object address must be covered by the plan's mounts (rule 143.11).
 * Structural resources such as wave definitions are resolved by their resource provider, independently
 * of the object the plan is mounted on. A `map-object` mount covers its own address, and a `level` mount
 * covers every object in the level; `gear-block`/`enemy-type` match by type. The address is optional:
 * a trigger that declares none is claimed by every
 * event of its binding and is judged by the mount alone. A `player` mount's port has to be an entity output
 * of one of the plan's triggers.
 */
function checkTriggerMounts(
    graph: ForgeGraph,
    lowered: ReadonlyMap<string, LoweredNode>,
    kinds: ReadonlyMap<string, ForgeEngineNodeKind | 'trigger'>,
    attachments: readonly ForgePlanAttachment[]
): void {
    const addresses = new Set(attachments.filter(row => row.kind === 'map-object').map(row => row.reference));
    // A level mount hears the level's objects; the trigger address narrows that subscription to one.
    const level = attachments.some(row => row.kind === 'level');
    for (const node of graph.nodes) {
        if (kinds.get(node.id) !== 'trigger') continue;
        for (const parameter of lowered.get(node.id)!.contract.parameters) {
            const value = node.parameters?.[parameter.id];
            if (parameter.type === 'object-address') {
                if (value === undefined || value === null) continue;
                requireRuntime(
                    typeof value === 'string' && (addresses.has(value) || (level && parseMapObjectAddress(value) !== null)),
                    `attachment-address: Trigger object address is not a mounted map object of the plan: ${node.id}.${parameter.id}`
                );
                continue;
            }
        }
    }
    // A player mount runs the behaviour as the player one trigger output names; a port no trigger of the
    // plan has is a mount whose subject never arrives, so it is refused here rather than silently idle.
    const outputs = new Set(
        graph.nodes
            .filter(node => kinds.get(node.id) === 'trigger')
            .flatMap(node =>
                lowered
                    .get(node.id)!
                    .contract.outputs.filter(port => port.type === 'entity')
                    .map(port => port.id)
            )
    );
    for (const row of attachments)
        if (row.kind === 'player')
            requireRuntime(outputs.has(row.port!), `attachment-port: No trigger of the plan reports the mounted player through this output: ${row.port}`);
    for (const row of attachments)
        if (row.kind === 'gear-block' && row.port !== undefined)
            requireRuntime(
                graph.nodes.some(node => kinds.get(node.id) === 'trigger' && graphHolderSubject(lowered.get(node.id)!.contract)?.id === row.port),
                `attachment-port: Equipment holder must name a trigger's canonical single-player subject: ${row.port}`
            );
}
/** A card option block as a plan carries it: the contract's own field order, an explicit null left out. */
function planBlock<T extends object>(block: T, fields: readonly string[]): T {
    const row = block as Record<string, JsonValue>;
    return Object.fromEntries(fields.filter(field => row[field] !== undefined && row[field] !== null).map(field => [field, structuredClone(row[field])])) as T;
}
/** The entry's `gate` as the runtime reads it. The graph validator has already refused every option the
 *  loader would; what is left is what only the compile knows. A booked option needs the scope it is booked
 *  against and the runtime never guesses one, so a card that named none gets its kind's default here
 *  (plan §3.4). A per-instance scope needs a mount that accepts an entity, which the mount list decides. */
function entryGate(node: ForgeGraphNode, trigger: CapabilityGraphContract, attachments: readonly ForgePlanAttachment[]): GraphGate | undefined {
    if (!node.gate) return undefined;
    const authored = gateIsScoped(node.gate) && node.gate.scope == null ? {...node.gate, scope: gateScopeDefault(trigger)} : node.gate;
    const gate = planBlock(authored, graphGateFields);
    requireRuntime(
        gate.scope !== 'instance' || attachments.some(row => row.kind !== 'level'),
        `gate-scope: A per-instance gate needs a mount target that accepts an entity; this plan mounts on the level alone: ${node.id}`
    );
    // A per-shot gate is booked against the shot the triggering fact belongs to, so the trigger row has to say
    // its fact carries that identity; the loader refuses the same plan for the same reason.
    requireRuntime(
        gate.scope !== 'shot' || trigger.factIdentity === 'shot',
        `gate-scope: A per-shot gate needs a trigger whose fact carries a shot identity: ${node.id}`
    );
    // The map export resolves every source to an object address and expands a group into its members; anything
    // else left here is a source the game could not name.
    requireRuntime(
        gate.source === undefined || gate.source.every(address => parseMapObjectAddress(address) !== null),
        `gate-source: A source must name a placed object of this level: ${node.id}`
    );
    return gate;
}
/** The step's `effect` as the runtime reads it. A status write carries the removal policy its own status
 *  profile declares: the card names the status, the catalog says how that status ends, and the runtime
 *  never guesses a default (`StatusContract`: 编译器按卡种写默认值，运行时不猜). A card that named a
 *  policy keeps it — the profile is the fallback, not an override — and a write that declares no status
 *  carries none, because a policy on an anonymous effect is a field nothing could read. */
function stepEffect(node: ForgeGraphNode): GraphEffect | undefined {
    if (!node.effect) return undefined;
    const authored =
        node.effect.status != null && node.effect.removal == null ? {...node.effect, removal: statusRemovalDefault(node.effect.status)} : node.effect;
    const effect = planBlock(authored, graphEffectFields);
    return Object.keys(effect).length ? effect : undefined;
}
/** The step's own cost group as the runtime reads it: the two fields are written as the pair the loader
 *  requires, in the contract's order. A card that named no cost writes neither field and pays nothing. */
function stepCost(node: ForgeGraphNode): GraphCost | undefined {
    if (!node.cost) return undefined;
    const cost = planBlock(node.cost, graphCostFields);
    return Object.keys(cost).length ? cost : undefined;
}
/** The expanded contract plus its dense frame. Nothing downstream sees the authored one. */
interface LoweredNode {
    contract: CapabilityGraphContract;
    layout: CompiledNodeLayout;
}

/** Mirrors PlanFrames.Build: contract-sized input spans keep registered handler offsets stable.
 * Entries reuse one activation arena; every collection and result retains its full contract capacity.
 * Constant storage includes its allocated capacity and the minimum 4096-byte string region. */
function runtimeFrameBytes(entries: readonly ForgeEngineEntrypoint[], contracts: ReadonlyMap<string, CapabilityGraphContract>): number {
    const scalarWidth = (type: string) => (type === 'vector3' ? 3 : type === 'resource' ? 2 : 1);
    const width = (port: GraphPort): number => {
        if (port.type === 'execution') return 0;
        if (port.type === 'result')
            return isCommonResultPort(port)
                ? 1
                : port.fields!.reduce(
                      (sum, field, index) =>
                          sum + (field.type === 'entity' ? 3 : index === 0 && field.type === 'resource' ? 2 : field.type === 'vector3' ? 3 : 1),
                      0
                  );
        return portCardinality(port) === 'many' ? 1 + forgeEngineSetWidth * scalarWidth(port.type) : scalarWidth(port.type);
    };
    let slots = 0,
        constantCount = 0;
    let constantCapacity = Math.max(16, entries.reduce((sum, entry) => sum + entry.steps.length, 0) * 2);
    const strings = new Set<string>();
    const collectStrings = (value: JsonValue, type: string, many: boolean, parameter: boolean): void => {
        if (value === null) return;
        if (many && Array.isArray(value)) {
            for (const item of value) collectStrings(item, type, false, parameter);
            return;
        }
        if (type === 'string' || type === 'object-address') strings.add(value as string);
        else if (type === 'resource') strings.add((value as Record<string, JsonValue>)[parameter ? 'resourceId' : 'id'] as string);
    };
    const constant = (value: JsonValue, type: string, many: boolean, parameter: boolean): void => {
        const count = many && Array.isArray(value) ? 1 + value.length * scalarWidth(type) : scalarWidth(type);
        if (constantCount + count > constantCapacity) constantCapacity = Math.max(constantCount * 2 + 16, constantCount + count);
        constantCount += count;
        collectStrings(value, type, many, parameter);
    };
    for (const entry of entries) {
        const trigger = contracts.get(entry.nodeId)!;
        let entrySlots = trigger.outputs.reduce((sum, port) => sum + width(port), 0);
        for (const step of entry.steps) {
            const contract = contracts.get(step.nodeId)!;
            const rowCapacity = contract.recipients?.cardinality === 'many' ? forgeEngineSetWidth : 1;
            entrySlots +=
                contract.inputs.reduce((sum, port) => sum + width(port), 0) +
                contract.outputs.reduce((sum, port) => sum + width(port) * (port.type === 'result' ? rowCapacity : 1), 0);
            for (const input of step.inputs)
                if ('value' in input) {
                    const port = contract.inputs[input.slot];
                    constant(input.value, port.type, portCardinality(port) === 'many', false);
                }
            for (const [index, parameter] of contract.parameters.entries()) {
                const value = step.constants[index];
                if (!step.promoted.includes(index) && value !== null) constant(value, parameter.type, false, true);
            }
        }
        slots = Math.max(slots, entrySlots);
    }
    const encoder = new TextEncoder();
    return (
        (slots + constantCapacity) * 24 +
        Math.max(
            4096,
            [...strings].reduce((sum, text) => sum + encoder.encode(text).byteLength, 0)
        )
    );
}
/** Mirrors PlanFrames.Budgeted: collections reserve bytes but are not decoded slot-by-slot, and references/rows
 *  carry their own descriptors. Every other scalar contributes its actual frame width on both sides of a step. */
function runtimeStepValueSlots(contract: CapabilityGraphContract): number {
    const slots = (port: GraphPort): number =>
        portCardinality(port) === 'many' || port.type === 'handle' || port.type === 'resource' || port.type === 'result'
            ? 0
            : port.type === 'execution'
              ? 0
              : port.type === 'vector3'
                ? 3
                : 1;
    return [...contract.inputs, ...contract.outputs].reduce((sum, port) => sum + slots(port), 0);
}
/** A step's kind is derived from the capability's own kind and declared tier, never from the
 *  plan file: `trigger`/`action`/`control` are the capability kinds, and any other capability
 *  that declares a value-only tier classifies as `pure`. The kernel's variable, level-object and
 *  message rows classify as `control` because that is what they are at runtime: rows the kernel
 *  walks itself (`RuntimeKernel.IsVariableControl`), registered under a `control` capability kind. */
function classifyNodeKind(kind: CapabilityDefinition['kind'], nodeId: string): Exclude<ForgeEngineNodeKind | 'trigger', 'query'> {
    if (kind === 'trigger') return 'trigger';
    if (kind === 'action') return 'action';
    if (kind === 'control' || kind === 'variable' || kind === 'event') return 'control';
    if ((evaluatedCapabilityKinds as readonly string[]).includes(kind)) return 'pure';
    throw new Error(`node-kind: Unsupported runtime node kind: ${nodeId} (${kind})`);
}
/** The exits the kernel's own table fixes for each kernel row, and the ports it reads by name.
 *  `RuntimePlan.ControlShapes` declares the same facts on the mod side, and a row the plan fills
 *  with another shape is refused by name there too; keeping both spellings proves the two agree
 *  instead of letting a plan ship with the exits of a different control. */
const kernelControlExits: Readonly<Record<string, readonly string[]>> = {
    [forgeVariableCapabilityIds.read]: ['next'],
    [forgeVariableCapabilityIds.write]: ['next'],
    [forgeVariableCapabilityIds.emit]: ['next'],
    [forgeVariableCapabilityIds.logRecord]: ['next'],
    [forgeVariableCapabilityIds.once]: ['first', 'later']
};
/** One `[id, type]` per port the kernel table fixes. A typed `value` port is not restated there:
 *  the row's own `value_type` member resolves it, so only the constant ports are listed. */
const kernelControlPorts: Readonly<Record<string, readonly (readonly [string, string])[]>> = {
    [forgeVariableCapabilityIds.read]: [
        ['subject', 'entity'],
        ['slot', 'integer']
    ],
    [forgeVariableCapabilityIds.write]: [
        ['subject', 'entity'],
        ['slot', 'integer']
    ],
    [forgeVariableCapabilityIds.emit]: [['value', 'number']]
};
function kernelControlShape(capabilityId: string, contract: CapabilityGraphContract, nodeId: string): void {
    const exits = kernelControlExits[capabilityId];
    const executionInputs = contract.inputs.filter(port => port.type === 'execution');
    const executionOutputs = contract.outputs.filter(port => port.type === 'execution');
    requireRuntime(
        executionInputs.length === 1 && !executionInputs[0].optional,
        `control-shape: Runtime ${capabilityId} requires one required execution input: ${nodeId}`
    );
    requireRuntime(
        executionOutputs.length === exits.length && executionOutputs.every((port, index) => port.id === exits[index]),
        `control-shape: Runtime ${capabilityId} exits must be ${exits.join(', ')} in declaration order: ${nodeId}`
    );
    for (const [id, type] of kernelControlPorts[capabilityId] ?? []) {
        const port = contract.inputs.find(row => row.id === id);
        requireRuntime(port?.type === type, `control-shape: Runtime ${capabilityId} requires a ${type} ${id} input: ${nodeId}.${id}`);
    }
}
/**
 * Expansion happens FIRST: port groups are resolved to real
 * ports before any shape rule is applied, so an unexpanded port can never slip through.
 * `nodeKind` replaces the older trigger/action-only linear shape with four shapes
 * (trigger entry, action, control, and an evaluated step: `pure`, or the `query` observation); each
 * carries its own rejection code.
 */
function nodeShape(definition: CapabilityDefinition, node: ForgeGraphNode, nodeId: string, presentRead = false): LoweredNode {
    const meta = definition.graph!;
    const promotions = node.promotions ?? [];
    const resolved = resolveGraphContract(meta, node.parameters, promotions);
    const contract = presentRead ? presentReadContract(resolved) : resolved;
    const executionInputs = contract.inputs.filter(port => port.type === 'execution');
    const executionOutputs = contract.outputs.filter(port => port.type === 'execution');
    let values: readonly GraphPort[];
    const kind = classifyNodeKind(definition.kind, nodeId);
    if (kind === 'trigger') {
        requireRuntime(contract.inputs.length === 0, `Runtime trigger inputs are unsupported: ${nodeId}`);
        // A trigger declares no inputs, so the only things it can be told are compile-time constants:
        // which author definition it subscribes to (a structural resource reference), which map
        // object it is attached to (a structural map object address, rule 143.11), and which member
        // of a closed set it observes (a structural enum, `forge.trigger.input.key`'s `key`). All
        // reach the plan as constants the loader resolves; a threshold or any other filter belongs to
        // a comparison step in the plan.
        for (const parameter of contract.parameters)
            requireRuntime(
                parameter.role === 'structural' &&
                    (parameter.type === 'resource' ||
                        parameter.type === 'object-address' ||
                        parameter.type === 'enum' ||
                        // The strings a trigger takes: the custom message an entry listens for, and the variable a
                        // variable-changed entry watches (lowering has already turned it into that declaration's identity).
                        (definition.id === forgeVariableCapabilityIds.messageReceived && parameter.id === 'message' && parameter.type === 'string') ||
                        (definition.id === forgeVariableCapabilityIds.variableChanged && parameter.id === 'name' && parameter.type === 'string')),
                `Trigger parameters require implemented filtering: ${nodeId}.${parameter.id}`
            );
        requireRuntime(executionOutputs.length === 1, `Runtime trigger requires one execution output: ${nodeId}`);
        values = contract.outputs;
    } else if (kind === 'action') {
        requireRuntime(
            executionInputs.length === 1 && !executionInputs[0].optional,
            `action-shape: Runtime action requires one required execution input: ${nodeId}`
        );
        requireRuntime(executionOutputs.length <= 1, `action-shape: Runtime action has unsupported execution output branches: ${nodeId}`);
        values = contract.inputs;
    } else if (kind === 'control') {
        if (kernelControlExits[node.capabilityId] !== undefined) kernelControlShape(node.capabilityId, contract, nodeId);
        else controlShape(node.capabilityId, contract, nodeId);
        // A kernel row publishes values from its own frame (`value`, `written`, `wave`), so its
        // outputs are checked exactly like an input: an unsupported port type would be one no
        // frame could carry.
        values = [...contract.inputs, ...contract.outputs];
    } else {
        // A `pure` evaluation has no world in its frame at all; a `query` one reads the world
        // through the budgeted query interface and still writes nothing. Neither drives execution.
        requireRuntime(executionInputs.length === 0 && executionOutputs.length === 0, `pure-shape: Runtime evaluated step cannot drive execution: ${nodeId}`);
        requireRuntime(
            meta.execution !== 'pure' || ![...contract.inputs, ...contract.outputs].some(port => port.type === 'entity' || port.type === 'handle'),
            `pure-world-port: Runtime pure step cannot read or produce a world port: ${nodeId}`
        );
        values = [...contract.inputs, ...contract.outputs];
    }
    for (const port of values) {
        if (port.type === 'execution') continue;
        // A result input refers to the producer's row frame, not a movable scalar or collection.
        if (
            (kind === 'action' || kind === 'control' || (kind === 'pure' && contract.execution === 'query' && isCommonResultPort(port))) &&
            contract.inputs.includes(port) &&
            port.type === 'result' &&
            portCardinality(port) === 'one'
        )
            continue;
        requireRuntime(
            forgeEngineValuePortTypes.some(type => type === port.type),
            `Unsupported runtime data port: ${nodeId}.${port.id} (${port.type})`
        );
        // A set used to be its own port type; it must never pass as its single-value form.
        requireRuntime(
            portCardinality(port) === 'one' || forgeEngineManyPortTypes.some(type => type === port.type),
            `Unsupported runtime collection port: ${nodeId}.${port.id} (${port.type} many)`
        );
    }
    for (const parameter of contract.parameters)
        requireRuntime(parameter.type !== 'recipient-policy', `Unsupported runtime parameter: ${nodeId}.${parameter.id} (recipient-policy)`);
    return {contract, layout: compiledNodeLayout(meta, node.parameters, promotions)};
}
/** The evaluated tier a step's own contract declares: `pure` keeps its zero world access, a
 *  `query` reads the world on demand, and a hand-written capability claiming either while
 *  declaring execution ports is refused by the contract rule before this is ever asked. */
function evaluatedKind(meta: CapabilityGraphContract, nodeId: string): ForgeEngineNodeKind {
    requireRuntime(isEvaluatedTier(meta.execution), `query-authority: Runtime evaluated step declares a non-evaluated tier: ${nodeId}`);
    return meta.execution === 'query' ? 'query' : 'pure';
}
/** The runtime export plus every pure built-in it does not already register, for authoring-time checks. */
const authoringRegistries = new WeakMap<ForgeEngineManifest, ForgeRegistry>();
function authoringRegistry(manifest: ForgeEngineManifest): ForgeRegistry {
    const cached = authoringRegistries.get(manifest);
    if (cached) return cached;
    const builtIns = logicPrimitiveSeed(),
        capabilities = new Set(manifest.registry.capabilities.map(row => row.id)),
        providers = new Set(manifest.registry.providers.map(row => row.id));
    // Only these four kernel rows have declaration wires in the authoring form. Restore that form
    // before validation, but require its lowered ABI to match the actual release and retain its pins.
    const registered = manifest.registry.capabilities.map(definition => {
        if (!kernelDeclarationPort(definition.id)) return definition;
        const authored = builtIns.capabilities.find(row => row.id === definition.id);
        requireRuntime(
            authored &&
                authored.version === definition.version &&
                canonicalProjectionJson(kernelRuntimeContract(authored).graph) === canonicalProjectionJson(kernelRuntimeContract(definition).graph),
            `variable-contract-mismatch: ${definition.id}`
        );
        return {...definition, kind: authored!.kind, graph: authored!.graph};
    });
    // A declaration is not a step, so the runtime registers no row for it: the plan header carries
    // the declaration. It still has to be authorable, which is why it is added here the same way a
    // pure built-in is — and only when the release does not already register one.
    const authoring = builtIns.capabilities.filter(
        definition => !capabilities.has(definition.id) && (definition.graph?.execution === 'pure' || forgeVariableDeclarationIds.includes(definition.id))
    );
    const owners = builtIns.providers.filter(provider => !providers.has(provider.id) && authoring.some(definition => definition.owner === provider.id));
    const registry = new ForgeRegistry({
        providers: [...manifest.registry.providers, ...owners],
        capabilities: [...registered, ...authoring],
        bindings: manifest.registry.bindings
    });
    authoringRegistries.set(manifest, registry);
    return registry;
}
/** Compilation and plan read-back share the same immutable kernel projection. */
const kernelRegistries = new WeakMap<ForgeEngineManifest, ForgeRegistry>();
function kernelRegistry(manifest: ForgeEngineManifest): ForgeRegistry {
    const cached = kernelRegistries.get(manifest);
    if (cached) return cached;
    const registry = new ForgeRegistry({...manifest.registry, capabilities: manifest.registry.capabilities.map(kernelRuntimeContract)});
    kernelRegistries.set(manifest, registry);
    return registry;
}
/** `step-order`: Kahn's algorithm, ties broken by the smallest `nodeId` ordinal.
 *  Shared by the compiler (which only ever feeds it an acyclic local graph) and the validator
 *  (which must detect a cycle in an untrusted plan and reject it under the same code). */
function kahnOrder(ids: readonly string[], edges: readonly (readonly [string, string])[], compareIds = runtimeOrder): string[] {
    const indegree = new Map(ids.map(id => [id, 0]));
    const forward = new Map(ids.map(id => [id, [] as string[]]));
    for (const [from, to] of edges) {
        forward.get(from)!.push(to);
        indegree.set(to, indegree.get(to)! + 1);
    }
    const queue = ids.filter(id => indegree.get(id) === 0).sort(compareIds);
    const order: string[] = [];
    // queue[head..] stays sorted: a new id is inserted after its equals (the order a stable re-sort gave) instead of re-sorting everything.
    for (let head = 0; head < queue.length; head++) {
        const id = queue[head]!;
        order.push(id);
        for (const next of forward.get(id)!) {
            indegree.set(next, indegree.get(next)! - 1);
            if (indegree.get(next) === 0) {
                let low = head + 1,
                    high = queue.length;
                while (low < high) {
                    const middle = (low + high) >> 1;
                    if (compareIds(queue[middle]!, next) <= 0) low = middle + 1;
                    else high = middle;
                }
                queue.splice(low, 0, next);
            }
        }
    }
    requireRuntime(order.length === ids.length, 'step-order: Runtime step graph contains a cycle');
    return order;
}

export const forgeEngineCompileIssueCodes = {
    failure: 'forge.runtime.compile',
    binding: 'forge.runtime.compile.binding',
    structure: 'forge.runtime.compile.structure',
    frameBudget: 'forge.runtime.compile.frame-bytes-budget',
    frameSlotBudget: 'forge.runtime.compile.frame-slot-budget',
    executionFanout: 'forge.runtime.compile.execution-fanout',
    control: 'forge.runtime.compile.control',
    port: 'forge.runtime.compile.port',
    mount: 'forge.runtime.compile.mount',
    emptyEntrypoint: 'forge.runtime.compile.empty-entrypoint',
    entrypointBudget: 'forge.runtime.compile.budget.entrypoints',
    stringBudget: 'forge.runtime.compile.budget.string',
    stepsBudget: 'forge.runtime.compile.budget.steps',
    totalStepsBudget: 'forge.runtime.compile.budget.total-steps',
    commandBudget: 'forge.runtime.compile.budget.commands'
} as const;
type CompileIssueLocation = {path?: string; node?: string; port?: ForgeGraphIssue['port']; edge?: number; parameter?: string; params?: Record<string, string>};
/** Compile-only refusals use the graph issue envelope too, so authoring callers never recover a card or
 * field from diagnostic prose. The original sentence remains `message` for logs and existing gates. */
class ForgeEngineCompileError extends ForgeGraphValidationError {
    constructor(
        public readonly issue: ForgeGraphIssue,
        cause?: unknown
    ) {
        super([issue]);
        this.name = 'ForgeEngineCompileError';
        if (cause !== undefined) this.cause = cause;
    }
}
const compileDiagnostic = (error: unknown) => errorMessage(error);
function compileError(code: string, diagnostic: string, location: CompileIssueLocation = {}, cause?: unknown): ForgeEngineCompileError {
    const {
        node,
        port,
        parameter,
        path = parameter && node
            ? `graph.nodes.${node}.parameters.${parameter}`
            : port && node
              ? `graph.nodes.${node}.${port.side}.${port.id}`
              : node
                ? `graph.nodes.${node}`
                : 'compile',
        params = {},
        ...target
    } = location;
    return new ForgeEngineCompileError({code, path, node, port, parameter, params, diagnostic, ...target}, cause);
}
function requireCompile(ok: unknown, code: string, diagnostic: string, location: CompileIssueLocation = {}): asserts ok {
    if (!ok) throw compileError(code, diagnostic, location);
}

/**
 * Lowers a validated graph to the step-graph plan ABI the runtime reads (schemaVersion 1).
 * Callers must supply a trusted manifest from actual runtime registrations, plus the mount
 * targets the behaviour hangs on.
 */
function compileForgeEnginePlanUnchecked(
    input: unknown,
    runtimeManifest: unknown,
    compileOptions: unknown,
    literalShape: GraphLiteralShape = 'author'
): CompiledForgeEnginePlan {
    const manifest = validateForgeEngineManifest(runtimeManifest);
    const options = optionsContract(compileOptions, manifest);
    // Two registries, two contracts, and neither is a second source of truth: the authoring one is
    // what the author drew (a declaration carries the wire its readers hang on), the runtime one is
    // what the plan ABI has (no declaration step at all — a reader names its declaration instead).
    const registry = kernelRegistry(manifest);
    // Disconnected drafts are not plan inputs. Source identities and references are checked before
    // slicing; only the kept execution and data closure is validated and lowered.
    const authoring = authoringRegistry(manifest);
    // The one read of the input, without a copy: later steps take the graph the step before produced, and
    // `validateForgeGraph` checks the lowered graph against the runtime registry.
    assertForgeGraph(input);
    const sourceGraph = lowerMessageNames(input);
    for (const row of options.levelVariables ?? [])
        requireRuntime(
            sourceGraph.nodes.some(node => node.id === row.node && node.capabilityId === forgeVariableCapabilityIds.declare),
            'variable-identity: Registered binding names no declaration: ' + row.node
        );
    const registeredInitials = new Map((options.levelVariables ?? []).map(row => [row.node, row.initial]));
    const authored = validateReachableForgeAuthoringGraph(
        forgeGraphReachablePart(sourceGraph, authoring),
        authoring,
        options.attachments,
        literalShape,
        presentVariableReads(sourceGraph, registeredInitials)
    );
    // Declarations become the plan header here, before the runtime graph is validated: a
    // declaration is not a step, so it never reaches `validateForgeGraph`'s binding rule.
    const declared = lowerVariableDeclarations(authored.graph, authoring, options.resource.id, options.levelVariables);
    // A roster read only through narrowing filters is counted after their zone or sphere, not over the whole level.
    const ir = validateForgeGraph(lowerCandidateScopes(declared.graph), registry, options.attachments, literalShape, declared.presentReads);
    const graph = ir.graph;
    // Rule 142.5: the plan file itself is still the host's own plan — v4 admits no other plan
    // authority — while a host plan may contain `presentation` steps the host sends to the audience
    // they address. `validateForgeGraph` already applied the composition table, so there is no
    // second, host-only rule here.
    requireCompile(
        graph.entrypoints.length <= manifest.limits.maxEntrypoints,
        forgeEngineCompileIssueCodes.entrypointBudget,
        'Runtime entrypoint budget exceeded'
    );

    const nodes = new Map(graph.nodes.map(node => [node.id, node]));
    const definitions = new Map(graph.nodes.map(node => [node.id, definitionFor(node, registry)]));
    const bindingsById = new Map(manifest.registry.bindings.map(binding => [binding.id, binding]));
    const lowered = new Map<string, LoweredNode>();
    const kindOf = new Map<string, ForgeEngineNodeKind | 'trigger'>();
    for (const node of graph.nodes) {
        const definition = definitions.get(node.id)!;
        let loweredNode: LoweredNode;
        try {
            loweredNode = nodeShape(definition, node, node.id, declared.presentReads.has(node.id));
        } catch (error) {
            throw compileError(forgeEngineCompileIssueCodes.structure, compileDiagnostic(error), {node: node.id}, error);
        }
        lowered.set(node.id, loweredNode);
        // `pure` and `query` are the capability's own declared tier, and only an evaluated
        // capability may carry one; everything else is classified by its kind.
        const evaluated = isEvaluatedTier(loweredNode.contract.execution);
        const kind = evaluated ? evaluatedKind(loweredNode.contract, node.id) : classifyNodeKind(definition.kind, node.id);
        kindOf.set(node.id, kind);
        // Registration rule, checked again at the point of use. `observe` and `evaluate`
        // are both read-only roles; a query reads the live world, a pure evaluation does not.
        const binding = bindingsById.get(node.bindingId)!;
        if (kind !== 'trigger') {
            const accepts = (role: typeof binding.role) => capabilityAcceptsBindingRole(definition.kind, loweredNode.contract.execution, role);
            requireCompile(
                accepts(binding.role),
                forgeEngineCompileIssueCodes.binding,
                `binding-role: Runtime ${kind} step requires a${kind === 'query' ? 'n observe or evaluate' : kind === 'pure' ? 'n evaluate' : 'n execute'} binding: ${node.id}`,
                {node: node.id}
            );
        }
        for (const [key, value] of [...Object.entries(node.parameters), ...Object.entries(node.inputs ?? {})]) {
            if (typeof value === 'string')
                requireCompile(
                    value.length <= forgeEngineWireLimits.maxStringValueLength,
                    forgeEngineCompileIssueCodes.stringBudget,
                    `Runtime string value budget exceeded: ${node.id}.${key}`,
                    Object.hasOwn(node.parameters, key) ? {node: node.id, parameter: key} : {node: node.id, port: {side: 'inputs', id: key}}
                );
        }
    }

    // Binding ids resolve to dense indices here; the runtime never looks one up by name.
    const endingUses = graph.nodes.flatMap(node =>
        (node.effect?.end_on ?? []).map(capabilityId => {
            const binding = manifest.registry.bindings.find(row => row.capabilityId === capabilityId);
            requireCompile(binding, forgeEngineCompileIssueCodes.binding, `effect-end-on: Trigger has no binding: ${capabilityId}`, {node: node.id});
            return {capabilityId, bindingId: binding.id};
        })
    );
    // The loader's `effect-unsupported`: an action whose module keeps no restore callback may only repeat for the duration.
    if (manifest.effectRestores)
        for (const node of graph.nodes)
            if (node.effect && node.effect.interval === undefined && !effectRestored(manifest, node.bindingId))
                throw compileError(
                    forgeGraphIssueCodes.optionInvalid,
                    `effect-unsupported: Action keeps no restore callback, so its effect needs an interval: ${node.id}`,
                    {
                        path: `graph.nodes.${node.id}.effect.interval`,
                        node: node.id,
                        params: {block: 'effect', field: 'interval', optionCode: 'effect-unsupported'}
                    }
                );
    const idleEntryIds = new Set(
        graph.entrypoints.filter(
            id =>
                !graph.edges.some(
                    edge => edge.from.node === id && lowered.get(id)!.contract.outputs.some(port => port.id === edge.from.port && port.type === 'execution')
                )
        )
    );
    const usage = registry.resolveUsage([
        ...graph.nodes.filter(node => !idleEntryIds.has(node.id)).map(node => ({capabilityId: node.capabilityId, bindingId: node.bindingId})),
        ...endingUses
    ]);
    const bindingIndex = new Map(usage.bindingIds.map((id, index) => [id, index]));
    const bindingSlot = (nodeId: string, bindingId: string): number => {
        const index = bindingIndex.get(bindingId);
        requireCompile(index !== undefined, forgeEngineCompileIssueCodes.binding, `Runtime node has no resolved binding: ${nodeId}`, {node: nodeId});
        return index;
    };

    // Execution edges, keyed by the FROM node's own execution output port (at most one edge
    // per port). Every other edge is a data read, keyed by its consuming node.
    const executionByPort = new Map<string, Map<string, string>>();
    const dataInputs = new Map<string, ForgeGraphEdge[]>();
    for (const edge of graph.edges) {
        const fromPort = lowered.get(edge.from.node)!.contract.outputs.find(port => port.id === edge.from.port)!;
        if (fromPort.type === 'execution') {
            const perNode = executionByPort.get(edge.from.node) ?? new Map<string, string>();
            requireCompile(
                !perNode.has(edge.from.port),
                forgeEngineCompileIssueCodes.executionFanout,
                `Runtime execution branch requires control lowering: ${edge.from.node}`,
                {node: edge.from.node, port: {side: 'outputs', id: edge.from.port}}
            );
            perNode.set(edge.from.port, edge.to.node);
            executionByPort.set(edge.from.node, perNode);
        } else {
            const edges = dataInputs.get(edge.to.node) ?? [];
            edges.push(edge);
            dataInputs.set(edge.to.node, edges);
        }
    }
    // A step runs at most once per dispatch, so one execution output carries one edge; a control
    // declares one output per path it may take, and lowering resolves each one separately.
    for (const [nodeId, perNode] of executionByPort) {
        if (kindOf.get(nodeId) === 'control') continue;
        for (const [port] of perNode)
            requireCompile(perNode.size <= 1, forgeEngineCompileIssueCodes.structure, `Runtime execution branch requires control lowering: ${nodeId}.${port}`, {
                node: nodeId,
                port: {side: 'outputs', id: port}
            });
    }
    // A control's counts and its shape are judged with its wires in view: which inputs a `repeat` or
    // a `for_each` fills decides the shape it runs in, and the counts it may carry follow from that.
    for (const node of graph.nodes) {
        const control = kindOf.get(node.id) === 'control' ? forgeControlKind(node.capabilityId) : undefined;
        if (control === undefined) continue;
        const filled = (port: string) => Object.hasOwn(node.inputs ?? {}, port) || (dataInputs.get(node.id) ?? []).some(edge => edge.to.port === port);
        try {
            requireControlBounds(
                control,
                lowered.get(node.id)!.contract,
                node.parameters,
                node.inputs ?? {},
                node.id,
                filled,
                control === 'wait_event' ? registry.waitableBindings() : []
            );
            requireControlMode(control, node.id, filled, port => graph.edges.some(edge => edge.from.node === node.id && edge.from.port === port));
            if (control === 'group')
                requireGroupLines(
                    node.id,
                    (from, port) =>
                        graph.edges
                            .filter(
                                edge =>
                                    edge.from.node === from &&
                                    (port === undefined
                                        ? lowered.get(from)?.contract.outputs.some(row => row.id === edge.from.port && row.type === 'execution') === true
                                        : edge.from.port === port)
                            )
                            .map(edge => edge.to.node),
                    id => lowered.get(id)?.contract.execution
                );
        } catch (error) {
            throw compileError(forgeEngineCompileIssueCodes.control, compileDiagnostic(error), {node: node.id}, error);
        }
    }
    const claimed = new Set<string>();
    // The evaluated nodes that read no run at all — the same set the graph rule keeps an edge out
    // of: every entrypoint may carry its own copy of such a node, so a plan is not made to share a
    // row across activations for a value that is identical in each of them.
    const executionPortIds = new Map(
        [...nodes.keys()].map(
            id =>
                [
                    id,
                    new Set(
                        lowered
                            .get(id)!
                            .contract.outputs.filter(port => port.type === 'execution')
                            .map(port => port.id)
                    )
                ] as const
        )
    );
    const sharedIds = forgeGraphSharedNodeIds(graph, executionPortIds);
    // Author ids stay on the first instance. Every later entry-local copy needs its own plan id:
    // the loader's identity set covers all entries, while their slot tables are independent.
    // Retained declarations also reserve their author ids: plan validation reconstructs them
    // from the variable header even though lowering removes their execution rows.
    const occupiedIds = new Set(authored.graph.nodes.map(node => node.id));
    let totalSteps = 0;
    const entrypoints: ForgeEngineEntrypoint[] = [];
    const eventBounds: ForgeEngineEventBound[] = [];
    const layoutBytes: string[] = [];
    const frameContracts = new Map([...lowered].map(([id, row]) => [id, row.contract]));
    for (const entryId of graph.entrypoints) {
        const entry = nodes.get(entryId)!;
        const entryContract = lowered.get(entryId)!.contract;
        const entryExecPort = entryContract.outputs.find(port => port.type === 'execution')!;
        const startNodeId = executionByPort.get(entryId)?.get(entryExecPort.id);
        let gate: ReturnType<typeof entryGate>;
        try {
            gate = entryGate(entry, entryContract, options.attachments);
        } catch (error) {
            throw compileError(forgeEngineCompileIssueCodes.mount, compileDiagnostic(error), {node: entryId}, error);
        }
        if (startNodeId === undefined) continue;

        // Successors may converge: each arrival executes the target, without a join barrier.
        const stepSet = new Set<string>([startNodeId]);
        const incomingExecution = new Map<string, string[]>();
        for (const [from, perNode] of executionByPort)
            for (const target of perNode.values()) incomingExecution.set(target, [...(incomingExecution.get(target) ?? []), from]);
        for (const stack = [startNodeId]; stack.length; ) {
            const id = stack.pop()!;
            for (const target of executionByPort.get(id)?.values() ?? [])
                if (!stepSet.has(target)) {
                    stepSet.add(target);
                    stack.push(target);
                }
        }
        for (const id of stepSet) {
            requireCompile(!claimed.has(id), forgeEngineCompileIssueCodes.structure, `Runtime shared action requires join lowering: ${id}`, {node: id});
            requireCompile(
                kindOf.get(id) === 'action' || kindOf.get(id) === 'control',
                forgeEngineCompileIssueCodes.structure,
                `Runtime execution target is not an action or control: ${id}`,
                {node: id}
            );
        }
        // Every evaluated step reachable through the data edges above, directly or through another
        // evaluated step. `pure` and `query` are both memoized on-demand reads and reach the plan
        // only through the data edges of the steps that consume them. A control step's value outputs
        // (`index`, `item`, `timer`) are ordinary earlier-step reads, not memoized rows.
        const memoSet = new Set<string>();
        const observed = (id: string) => isEvaluatedTier(lowered.get(id)!.contract.execution);
        const growMemo = (consumer: string): void => {
            for (const edge of dataInputs.get(consumer) ?? []) {
                if (edge.from.node === entryId) continue; // a direct trigger-event read, not a step.
                // A step input reads a slot of its own entry: an evaluated step, a control's own value
                // output (`index`, `item`, `remaining`), or an action's declared output the runtime
                // publishes into the same activation slot table (`wave_handle`, `written`). Another
                // entry's trigger is none of those — it carries neither a step slot nor this entry's
                // event — so the read names no slot, the same refusal the loader states for an index
                // outside the step array (`from-step-slot`, the loader's own code for it). The
                // authoring decision itself is shared with the graph validator, which refuses the edge
                // by the entrypoint it would cross; here the message names the slot that is missing.
                const source = kindOf.get(edge.from.node);
                requireCompile(
                    observed(edge.from.node) || source === 'control' || source === 'action',
                    forgeGraphCrossTriggerCode,
                    `${forgeGraphCrossTriggerCode}: Runtime input must read a step slot of this entry: ${consumer}.${edge.to.port}`,
                    {node: consumer, port: {side: 'inputs', id: edge.to.port}}
                );
                if (source === 'action') {
                    const output = lowered.get(edge.from.node)!.contract.outputs.find(port => port.id === edge.from.port)!;
                    requireCompile(
                        readableActionPort(lowered.get(edge.from.node)!.contract, output),
                        forgeEngineCompileIssueCodes.port,
                        `unsupported-input-port: Runtime cannot move this action output into a step input: ${consumer}.${edge.to.port}`,
                        {node: consumer, port: {side: 'inputs', id: edge.to.port}}
                    );
                }
                if (!observed(edge.from.node) || memoSet.has(edge.from.node)) continue;
                memoSet.add(edge.from.node);
                growMemo(edge.from.node);
            }
        };
        for (const id of stepSet) growMemo(id);
        // A newly admitted merge must not read a row produced only on another path. Evaluated
        // nodes are lazy, so prove their inputs at the executable reader that demands them.
        const afterMerge = new Set([...stepSet].filter(id => new Set((incomingExecution.get(id) ?? []).filter(from => stepSet.has(from))).size > 1));
        for (const work = [...afterMerge]; work.length; ) {
            for (const next of executionByPort.get(work.pop()!)?.values() ?? [])
                if (!afterMerge.has(next)) {
                    afterMerge.add(next);
                    work.push(next);
                }
        }
        const withoutProducer = new Map<string, Set<string>>();
        const reachableWithout = (producer: string): Set<string> => {
            if (withoutProducer.has(producer)) return withoutProducer.get(producer)!;
            const found = new Set<string>(),
                work = startNodeId === producer ? [] : [startNodeId];
            while (work.length) {
                const id = work.pop()!;
                if (found.has(id)) continue;
                found.add(id);
                for (const next of executionByPort.get(id)?.values() ?? []) if (next !== producer) work.push(next);
            }
            withoutProducer.set(producer, found);
            return found;
        };
        for (const reader of afterMerge) {
            const visited = new Set<string>();
            const checkInputs = (node: string): void => {
                if (visited.has(node)) return;
                visited.add(node);
                for (const edge of dataInputs.get(node) ?? []) {
                    const producer = edge.from.node;
                    if (producer === entryId) continue;
                    if (observed(producer)) checkInputs(producer);
                    else
                        requireCompile(
                            !reachableWithout(producer).has(reader),
                            forgeEngineCompileIssueCodes.structure,
                            `convergence-input: A merged input may read an unexecuted producer: ${reader} <- ${producer}`,
                            {node: reader}
                        );
                }
            };
            checkInputs(reader);
        }
        for (const id of memoSet)
            requireCompile(
                !claimed.has(id) || sharedIds.has(id),
                forgeEngineCompileIssueCodes.structure,
                `Runtime shared evaluated step requires join lowering: ${id}`,
                {node: id}
            );

        // `step-order`: Kahn's algorithm over {stepSet ∪ memoSet}, edges = execution successors
        // and fromStepSlot reads only (never the entry's own event edges).
        const localIds = [...stepSet, ...memoSet];
        const instanceIds = new Map(
            localIds.map(id => {
                let instanceId = id;
                if (claimed.has(id)) {
                    let copy = 1;
                    do {
                        const suffix = '_Copy_' + copy++;
                        instanceId = id.slice(0, 128 - suffix.length) + suffix;
                    } while (occupiedIds.has(instanceId));
                    occupiedIds.add(instanceId);
                }
                return [id, instanceId] as const;
            })
        );
        const localEdges: (readonly [string, string])[] = [];
        for (const id of stepSet) for (const target of executionByPort.get(id)?.values() ?? []) if (stepSet.has(target)) localEdges.push([id, target]);
        // Every data read constrains the order, whichever tier its source is: a control step's own
        // value output (`value`, `written`, `wave`) is read by a later step exactly like a `pure`
        // node's frame is, so leaving those edges out would let a consumer be scheduled before the
        // step that publishes what it reads.
        const localSet = new Set(localIds);
        for (const id of localIds) for (const edge of dataInputs.get(id) ?? []) if (localSet.has(edge.from.node)) localEdges.push([edge.from.node, id]);
        let order: string[];
        try {
            order = kahnOrder(localIds, localEdges, (a, b) => runtimeOrder(instanceIds.get(a)!, instanceIds.get(b)!));
        } catch (error) {
            throw compileError(forgeEngineCompileIssueCodes.structure, compileDiagnostic(error), {node: entryId}, error);
        }
        const indexOf = new Map(order.map((id, index) => [id, index]));

        const steps: ForgeEngineStep[] = order.map(id => {
            const node = nodes.get(id)!,
                {contract, layout} = lowered.get(id)!,
                kind = kindOf.get(id) as ForgeEngineNodeKind;
            const valueSlots = runtimeStepValueSlots(contract);
            requireCompile(
                valueSlots <= manifest.limits.maxValueSlotsPerStep,
                forgeEngineCompileIssueCodes.frameSlotBudget,
                `frame-slot-budget: ${id} needs ${valueSlots} value slots, above the ${manifest.limits.maxValueSlotsPerStep} per-step budget.`,
                {node: id, params: {slots: String(valueSlots), max: String(manifest.limits.maxValueSlotsPerStep)}}
            );
            // One successor per declared execution output, in declaration order, for every step kind.
            // A control's `next` continues the walk and its `pulse`/`body` output names the step the
            // next activation starts from: both are ordinary forward entries, and the kernel owns the
            // return, so the plan carries no region, no `iterations` and no reordering.
            const successorOf = (port: GraphPort): number | null => {
                const target = executionByPort.get(id)?.get(port.id);
                return target === undefined ? null : indexOf.get(target)!;
            };
            const successors = contract.outputs.filter(port => port.type === 'execution').map(successorOf);
            const inputs: ForgeEngineInputBinding[] = [];
            const targetPorts = contract.inputs;
            for (const edge of (dataInputs.get(id) ?? []).sort((a, b) => runtimeOrder(a.to.port, b.to.port))) {
                const slot = targetPorts.findIndex(port => port.id === edge.to.port);
                requireCompile(slot >= 0, forgeEngineCompileIssueCodes.port, `Unknown runtime port: ${id}.${edge.to.port}`, {
                    node: id,
                    port: {side: 'inputs', id: edge.to.port}
                });
                if (isCommonResultPort(targetPorts[slot])) {
                    const producer = lowered.get(edge.from.node)?.contract;
                    requireCompile(
                        kindOf.get(edge.from.node) === 'action' &&
                            producer?.recipients?.result === edge.from.port &&
                            producer.outputs.some(port => port.id === edge.from.port && port.type === 'result'),
                        forgeEngineCompileIssueCodes.port,
                        `result-source: Common result input must read an action's declared result: ${id}.${edge.to.port}`,
                        {node: id, port: {side: 'inputs', id: edge.to.port}}
                    );
                }
                if (edge.from.node === entryId) {
                    const fromEventSlot = entryContract.outputs.findIndex(port => port.id === edge.from.port);
                    requireCompile(fromEventSlot >= 0, forgeEngineCompileIssueCodes.port, `Unknown runtime port: ${id}.${edge.to.port}`, {
                        node: id,
                        port: {side: 'inputs', id: edge.to.port}
                    });
                    // Missing event values can feed optional or nullable inputs. A required non-null
                    // input still needs a when-present step's guarded value; enum_switch accepts the
                    // missing value directly and routes it through otherwise. An unwired instigator states that
                    // nobody caused the effect, so a value the event may omit cannot stand in for it unguarded.
                    requireCompile(
                        !entryContract.outputs[fromEventSlot].optional ||
                            (targetPorts[slot].optional && targetPorts[slot].id !== 'instigator') ||
                            targetPorts[slot].nullable,
                        forgeEngineCompileIssueCodes.port,
                        `Optional event output cannot drive required runtime input: ${id}.${edge.to.port}`,
                        {node: id, port: {side: 'inputs', id: edge.to.port}}
                    );
                    inputs.push({slot, fromEventSlot});
                } else {
                    const sourceContract = lowered.get(edge.from.node)!.contract;
                    const port = sourceContract.outputs.findIndex(row => row.id === edge.from.port);
                    requireCompile(port >= 0, forgeEngineCompileIssueCodes.port, `Unknown runtime port: ${id}.${edge.to.port}`, {
                        node: id,
                        port: {side: 'inputs', id: edge.to.port}
                    });
                    const step = indexOf.get(edge.from.node)!;
                    requireCompile(
                        step < indexOf.get(id)!,
                        forgeEngineCompileIssueCodes.structure,
                        `from-step-slot: Runtime evaluated source must precede its consumer: ${id}.${edge.to.port}`,
                        {node: id, port: {side: 'inputs', id: edge.to.port}}
                    );
                    inputs.push({slot, fromStepSlot: {step, port}});
                }
            }
            // Graph validation already typed each literal and refused one beside a wire.
            for (const [port, value] of Object.entries(node.inputs ?? {})) {
                const slot = targetPorts.findIndex(row => row.id === port);
                requireCompile(slot >= 0, forgeEngineCompileIssueCodes.port, `Unknown runtime port: ${id}.${port}`, {
                    node: id,
                    port: {side: 'inputs', id: port}
                });
                const target = targetPorts[slot];
                inputs.push({
                    slot,
                    value:
                        target.type === 'enum'
                            ? enumLiteralIndices(target, value)
                            : target.type === 'string'
                              ? lowerTextResource(value)
                              : target.type === 'resource' && target.resourceKind === 'audio' && literalShape === 'author'
                                ? {...runtimeAudioReference(value, id + '.' + port)}
                                : value
                });
            }
            inputs.sort((a, b) => a.slot - b.slot);
            const effect = stepEffect(node),
                cost = stepCost(node);
            frameContracts.set(instanceIds.get(id)!, contract);
            return {
                nodeId: instanceIds.get(id)!,
                nodeKind: kind,
                binding: bindingSlot(id, node.bindingId),
                constants: layout.constants,
                promoted: layout.promoted,
                inputs,
                successors,
                ...(effect ? {effect} : {}),
                ...(cost ? {cost_policy: cost.cost_policy, ...(cost.cost ? {cost: cost.cost} : {})} : {})
            };
        });
        requireCompile(
            steps.length <= manifest.limits.maxStepsPerEntrypoint,
            forgeEngineCompileIssueCodes.stepsBudget,
            `Runtime steps per entrypoint budget exceeded: ${entryId}`,
            {node: entryId}
        );
        for (const id of localIds) claimed.add(id);
        totalSteps += steps.length;
        const entryLayout = lowered.get(entryId)!.layout;
        entrypoints.push({
            nodeId: entryId,
            binding: bindingSlot(entryId, entry.bindingId),
            constants: entryLayout.constants,
            promoted: entryLayout.promoted,
            start: indexOf.get(startNodeId)!,
            steps,
            ...(gate ? {gate} : {})
        });
        // The layout hash covers the plan's nodes in plan order: this entry's trigger, then its steps.
        layoutBytes.push(
            forgeEngineLayoutBytes(entry.capabilityId, entryLayout),
            ...order.map(id => forgeEngineLayoutBytes(nodes.get(id)!.capabilityId, lowered.get(id)!.layout))
        );
        // The loader's definition of what an event can dispatch: every step but `pure` and `query`.
        const message = entry.parameters?.message,
            entityPorts = entryContract.outputs.filter(port => port.type === 'entity');
        const addressParameter = entryContract.parameters.find(parameter => parameter.type === 'object-address');
        const address = addressParameter && entry.parameters?.[addressParameter.id];
        let resourceScope: string | undefined;
        const enumFilters: {port: string; member: number}[] = [];
        for (const [index, parameter] of entryContract.parameters.entries()) {
            const compiled = entryLayout.constants[index];
            if (compiled === null || parameter.role !== 'structural') continue;
            if (parameter.type === 'resource' && ['wave', 'chained-puzzle', 'item', 'zone', 'objective'].includes(parameter.resourceKind ?? '')) {
                requireCompile(
                    resourceScope === undefined,
                    forgeEngineCompileIssueCodes.structure,
                    `trigger-resource-count: A trigger may declare only one resource scope: ${entryId}`,
                    {node: entryId}
                );
                resourceScope = readResourceParameter(parameter, compiled, `${entryId}.${parameter.id}`);
            }
            if (parameter.type !== 'enum') continue;
            const output = entryContract.outputs.find(port => port.type === 'enum' && port.id === parameter.id);
            if (!output) continue;
            const member = enumMembersOf(parameter)[compiled as number];
            enumFilters.push({port: output.id, member: enumMemberIndex(output.schema!, member)});
        }
        eventBounds.push({
            binding: entry.bindingId,
            capability: entry.capabilityId,
            ...(entry.capabilityId === forgeVariableCapabilityIds.messageReceived && typeof message === 'string' ? {message} : {}),
            ...(resourceScope === undefined ? {} : {resourceScope}),
            ...(enumFilters.length ? {enumFilters} : {}),
            ...(typeof address === 'string' ? {address} : {}),
            // 列表端口不设上限。用最大安全整数而不是 Infinity：Infinity 过 JSON（派生缓存）会变成 null，`slice(0, null)` 得到空数组，浏览器和服务端算出的预算就不一样。
            scopesPerEvent: entityPorts.some(port => portCardinality(port) === 'many') ? Number.MAX_SAFE_INTEGER : entityPorts.length,
            steps: steps.filter(step => step.nodeKind !== 'pure' && step.nodeKind !== 'query').length
        });
    }
    requireCompile(totalSteps <= manifest.limits.maxTotalSteps, forgeEngineCompileIssueCodes.totalStepsBudget, 'Runtime total steps budget exceeded');
    const frameBytes = runtimeFrameBytes(entrypoints, frameContracts);
    requireCompile(
        frameBytes <= manifest.limits.maxDispatchFrameBytes,
        forgeEngineCompileIssueCodes.frameBudget,
        `frame-bytes-budget: The plan's frames need ${frameBytes} bytes, above the ${manifest.limits.maxDispatchFrameBytes} byte budget.`,
        {params: {bytes: String(frameBytes), max: String(manifest.limits.maxDispatchFrameBytes)}}
    );
    requireCompile(claimed.size + graph.entrypoints.length === nodes.size, forgeEngineCompileIssueCodes.structure, 'Runtime graph contains unlowered nodes');
    try {
        checkTriggerMounts(graph, lowered, kindOf, options.attachments);
    } catch (error) {
        throw compileError(forgeEngineCompileIssueCodes.mount, compileDiagnostic(error), {}, error);
    }
    // The entries one event claims all run for it: the same bound the loader applies (forgeEventCommandBounds).
    for (const bound of forgeEventCommandBounds(eventBounds))
        requireCompile(bound.steps <= options.limits.maxCommandsPerTick, forgeEngineCompileIssueCodes.commandBudget, 'Runtime event exceeds command budget');

    const support = usage.bindingIds.map(id => manifest.bindingSupport.find(support => support.bindingId === id)!);
    // Installing a pack grants its permissions; there is no host authorization parameter.
    // The plan's permissions are exactly the binding closure's declared union (permission-lock).
    const permissions = [...new Set(support.flatMap(support => support.requiredPermissions))].sort(runtimeOrder);
    runtimeStrings(permissions, 'permissions');
    runtimeStrings(usage.dependencies, 'dependencies');
    const plan: ForgeEnginePlan = {
        schemaVersion: formatVersion,
        kind: 'forge-engine-plan',
        planId: options.planId,
        resource: options.resource,
        runtime: planRuntimeOf(manifest.runtime),
        domain: graph.domain,
        layoutHash: sha256Text(layoutBytes.join('')),
        attachments: options.attachments,
        permissions,
        dependencies: usage.dependencies,
        limits: options.limits,
        bindings: usage.bindingIds,
        entrypoints,
        // The header table the kernel declares its store from. A plan that declares nothing omits it
        // rather than writing an empty array the loader would have to accept as well.
        ...(declared.variables.length ? {variables: declared.variables} : {})
    };
    assertForgeEngineJson(plan, 'runtimePlan');
    return {kind: 'compiled-runtime-plan', plan, semanticJson: canonicalProjectionJson(plan), bindingSupport: support, eventBounds};
}

export function compileForgeEnginePlan(
    input: unknown,
    runtimeManifest: unknown,
    compileOptions: unknown,
    literalShape: GraphLiteralShape = 'author'
): CompiledForgeEnginePlan {
    try {
        // Only checked JSON inputs have a content identity; anything else compiles (and is refused) directly.
        let plain = typeof runtimeManifest === 'object' && runtimeManifest !== null;
        if (plain)
            try {
                assertForgeJson(input, 'runtimePlan input');
                assertForgeJson(compileOptions, 'runtimePlan options');
                assertForgeJson(runtimeManifest, 'runtimePlan manifest');
            } catch {
                plain = false;
            }
        const compile = () => compileForgeEnginePlanUnchecked(input, runtimeManifest, compileOptions, literalShape);
        return plain ? derivedMemo('runtime-plan', [runtimeManifest as object], () => [input, compileOptions, literalShape], compile) : compile();
    } catch (error) {
        if (error instanceof ForgeGraphValidationError) throw error;
        throw compileError(forgeEngineCompileIssueCodes.failure, compileDiagnostic(error), {}, error);
    }
}

/** The refusal codes a player can act on, each with the sentence that says what to change. The compile and
 *  export gates keep their `code: detail` messages for diagnostics (I-DIAG shares the codes with the loader);
 *  this is the one place such a message becomes the export failure a player reads. */
const planRefusalKeys: Record<string, string> = {
    'audio-stop-reference': 'logic.failure.audioStop',
    'frame-bytes-budget': 'mapPackageUi.planRefusalBudget',
    'frame-slot-budget': 'mapPackageUi.planRefusalBudget',
    'empty-entrypoint': 'mapPackageUi.planRefusalEmptyEntry',
    'attachment-empty': 'mapPackageUi.attachmentEmpty',
    'attachment-budget': 'mapPackageUi.attachmentBudget'
};
/** A behavior that could not be turned into a plan, told to the player: the refusal code picks the sentence,
 *  a step budget says the behavior is too big, and anything else points back to the behavior editor, whose
 *  problem list names the card. The internal message itself never reaches the player. */
export function runtimePlanRefusalText(message: string, behavior: string, language?: string): string {
    const code = /^([a-z]+(?:-[a-z]+)+): /.exec(message)?.[1];
    const key =
        (code && planRefusalKeys[code]) ??
        (/^Unknown audio clip: /.test(message)
            ? 'mapPackageUi.planRefusalAudio'
            : /budget exceeded|exceeds command budget/.test(message)
              ? 'mapPackageUi.planRefusalBudget'
              : 'mapPackageUi.planRefusalGeneric');
    return t('mapPackageUi.behaviorPlanCompileFailed', {name: behavior, message: t(key, {}, language)}, language);
}

/** A plan node's positional constants read back into the keyed parameter bag and promotion list its block was
 *  compiled from; null is the compiled spelling of "not authored", and no parameter type accepts null as a value. */
function planNodeParameters(
    graph: CapabilityGraphContract,
    constants: unknown,
    promoted: unknown,
    nodeId: string
): {parameters: {[key: string]: JsonValue}; promotions: string[]} {
    const spec = graph.parameters;
    requireRuntime(Array.isArray(constants) && constants.length === spec.length, `Runtime constant frame mismatch: ${nodeId}`);
    requireRuntime(
        Array.isArray(promoted) &&
            promoted.every((index, at) => Number.isSafeInteger(index) && index >= 0 && index < spec.length && (at === 0 || index > promoted[at - 1])),
        `Runtime promotion frame mismatch: ${nodeId}`
    );
    const parameters: {[key: string]: JsonValue} = {};
    for (const [index, parameter] of spec.entries()) {
        const compiled = constants[index] as JsonValue;
        if (promoted.includes(index)) {
            requireRuntime(compiled === null, `Promoted runtime constant must be null: ${nodeId}.${parameter.id}`);
            continue;
        }
        requireRuntime(compiled !== null || !parameter.required, `Missing runtime constant: ${nodeId}.${parameter.id}`);
        if (compiled === null) continue;
        // An enum constant is an index into the parameter's own member list; a resource constant is
        // the compiled two-field reference, read back into the id the author named.
        let value = compiled;
        if (parameter.type === 'enum') {
            const members = enumMembersOf(parameter);
            requireRuntime(
                Number.isSafeInteger(compiled) && (compiled as number) >= 0 && (compiled as number) < members.length,
                `Enum member index out of range: ${nodeId}.${parameter.id}`
            );
            value = members[compiled as number];
        } else if (parameter.type === 'resource') value = readResourceParameter(parameter, compiled, `${nodeId}.${parameter.id}`);
        Object.defineProperty(parameters, parameter.id, {value, enumerable: true, writable: true, configurable: true});
    }
    return {parameters, promotions: promoted.map((index: number) => spec[index].id)};
}
/** The resolved input ports of one plan node (an entrypoint or a step row), in slot order, for a reader that has
 *  to know what a compiled literal is: the plan itself carries no port description. Undefined where this runtime
 *  registers no such binding. */
export function forgeEnginePlanInputPorts(bindings: unknown, node: Record<string, unknown>, runtimeManifest: unknown): readonly GraphPort[] | undefined {
    const bindingId = Array.isArray(bindings) && Number.isSafeInteger(node.binding) ? bindings[node.binding as number] : undefined;
    const manifest = validateForgeEngineManifest(runtimeManifest);
    const binding = manifest.registry.bindings.find(row => row.id === bindingId);
    const graph = binding && kernelRegistry(manifest).getCapability(binding.capabilityId)?.graph;
    if (!graph) return undefined;
    const {parameters, promotions} = planNodeParameters(graph, node.constants, node.promoted, String(node.nodeId));
    return resolveGraphContract(graph, parameters, promotions).inputs;
}
/** Reconstruct the same authoring IR and recompile; never trust pins, kinds or order in a file.
 *  The recompile derives permissions from the binding closure, so a plan whose stored
 *  `permissions` differ from that union fails the semanticJson comparison below (permission-lock).
 *  The codes that only exist on the raw plan shape (`node-kind`, `successor-shape`,
 *  `pure-successor`, `successor-index`, `from-step-port`, `from-step-slot`,
 *  `step-order`, `unreachable-step`, `entry-start`, `empty-entrypoint`, and the five mount codes)
 *  are asserted directly here, since compiling from a graph never re-derives them. Everything
 *  else — action/control/pure shape, binding roles, literal/slot typing, permission and budget
 *  accounting — is caught generically by the final recompile-and-compare. */
export function validateForgeEnginePlan(input: unknown, runtimeManifest: unknown): CompiledForgeEnginePlan {
    assertForgeEngineJson(input, 'runtimePlan');
    runtimeFields(
        input,
        [
            'schemaVersion',
            'kind',
            'planId',
            'resource',
            'runtime',
            'domain',
            'layoutHash',
            'permissions',
            'dependencies',
            'limits',
            'bindings',
            'entrypoints',
            'attachments'
        ],
        'runtimePlan',
        ['variables']
    );
    requireRuntime(input.schemaVersion === formatVersion && input.kind === 'forge-engine-plan', 'plan-version: Unsupported runtime plan schema');
    requireRuntime(
        typeof input.layoutHash === 'string' && /^[0-9a-f]{64}$/.test(input.layoutHash),
        'layout-mismatch: The plan layout hash is not a SHA-256 digest'
    );
    requireRuntime(
        resourceDomains.some(domain => domain === input.domain),
        'Unknown runtime plan domain'
    );
    runtimeAttachments(input.attachments, 'runtimePlan.attachments');
    runtimePlanVariables(input.variables, 'runtimePlan.variables');
    const manifest = validateForgeEngineManifest(runtimeManifest);
    requireRuntime(
        canonicalProjectionJson(input.runtime) === canonicalProjectionJson(planRuntimeOf(manifest.runtime)),
        'runtime-version: The plan records a different Forge major or minimum minor than this runtime'
    );
    // The runtime contract of every kernel row: its authoring contract without the declaration
    // port, which is what a plan's step frame is built from and what the loader re-derives.
    const registry = kernelRegistry(manifest);
    runtimeStrings(input.permissions, 'permissions');
    runtimeStrings(input.dependencies, 'dependencies');
    requireRuntime(Array.isArray(input.bindings) && input.bindings.length <= 2048, 'Runtime binding pin budget exceeded');
    requireRuntime(Array.isArray(input.entrypoints) && input.entrypoints.length <= manifest.limits.maxEntrypoints, 'Runtime entrypoint budget exceeded');
    // The pin table is positional: a step names its binding by index, never by string.
    const pins: BindingDefinition[] = [],
        pinned = new Set<string>();
    for (const bindingId of input.bindings) {
        runtimeText(bindingId, 'runtimePlan.binding');
        const binding = manifest.registry.bindings.find(binding => binding.id === bindingId);
        requireRuntime(binding && !pinned.has(binding.id), `Unknown or duplicate runtime binding pin: ${bindingId}`);
        pinned.add(binding.id);
        pins.push(binding);
    }
    const nodes: ForgeGraphNode[] = [],
        edges: ForgeGraphEdge[] = [],
        entries: string[] = [];
    // The header table is rebuilt into the authoring graph a recompile starts from: a
    // declaration is not a step, so the plan carries it as a header row, and the recompile has to
    // see the same declaration its readers name. The reader's own wire is added back only when the
    // authoring contract still declares that port — the runtime contract has no declaration port.
    const authoring = authoringRegistry(manifest);
    const declaredBy = new Map<string, {nodeId: string; port: string}>();
    const header: readonly ForgePlanVariableRow[] = input.variables ?? [];
    const levelVariables: NonNullable<ForgeEngineCompileOptions['levelVariables']>[number][] = [];
    const occupiedNodeIds = new Set(
        (input.entrypoints as Record<string, unknown>[]).flatMap(entry => [
            entry?.nodeId,
            ...(Array.isArray(entry?.steps) ? entry.steps.map(step => step?.nodeId) : [])
        ])
    );
    const resource = input.resource;
    const resourceId = isRecord(resource) && 'id' in resource && typeof resource.id === 'string' ? resource.id : undefined;
    requireRuntime(header.length === 0 || resourceId !== undefined, 'variable-identity: The runtime plan resource has no id');
    for (const row of header) {
        requireRuntime(row.id.length <= 256, `variable-identity-budget: Variable identity exceeds the runtime's 256 character limit: ${row.id}`);
        const local = resourceId && runtimeVariableNodeId(resourceId, row.id);
        if (local) occupiedNodeIds.add(local);
    }
    for (const row of header) {
        const capabilityId = forgeVariableCapabilityIds.declare;
        const definition = authoring.getCapability(capabilityId);
        requireRuntime(definition, `variable-declare: The variable table needs an authoring contract: ${capabilityId}`);
        const valueType = declaredPortType(row.type);
        const parameters: {[key: string]: JsonValue} = {name: row.id, value_type: valueType, scope: row.scope};
        // The header always carries an initial value; the declaration node carries one only when it
        // is not the fresh entry's own default, which is what makes the round trip byte-identical.
        const initial = row.initial;
        const inputs = canonicalProjectionJson(initial) !== canonicalProjectionJson(variableInitialDefaults[valueType] ?? null) ? {initial} : undefined;
        // The declaration card's own id comes back from the canonical runtime identity, so a
        // recompile derives the same identity again; a non-canonical row has no declaration to rebuild.
        const shared = isRuntimeLevelVariableIdentity(row.id);
        requireRuntime(!shared || isRegisteredVariableScope(row.scope), `variable-scope: Registered identity requires level or player scope: ${row.id}`);
        let nodeId = runtimeVariableNodeId(resourceId!, row.id);
        if (shared) {
            let index = levelVariables.length;
            while (occupiedNodeIds.has('RegisteredVariable_' + index)) index++;
            nodeId = 'RegisteredVariable_' + index;
            occupiedNodeIds.add(nodeId);
            levelVariables.push({node: nodeId, key: row.id, type: row.type, initial: row.initial});
        }
        requireRuntime(nodeId !== undefined, `variable-identity: Variable identity is not canonical for this resource: ${row.id}`);
        nodes.push({
            id: nodeId,
            capabilityId,
            capabilityVersion: definition!.version,
            bindingId: authoring.listBindings(capabilityId)[0]?.id ?? '',
            parameters,
            ...(inputs ? {inputs} : {})
        });
        declaredBy.set(row.id, {nodeId, port: 'variable'});
    }
    const planNodeIds = new Set<string>();
    function appendNode(
        row: Record<string, unknown>,
        isStep: boolean
    ): LoweredNode & {definition: CapabilityDefinition; node: ForgeGraphNode; kind: ForgeEngineNodeKind | 'trigger'} {
        runtimeText(row.nodeId, 'nodeId');
        requireRuntime(!planNodeIds.has(row.nodeId), `duplicate-node: Duplicate graph node: ${row.nodeId}`);
        planNodeIds.add(row.nodeId);
        requireRuntime(
            Number.isSafeInteger(row.binding) && (row.binding as number) >= 0 && (row.binding as number) < pins.length,
            `Unknown runtime binding index: ${row.nodeId}`
        );
        const pin = pins[row.binding as number];
        const definition = registry.getCapability(pin.capabilityId)!;
        requireRuntime(definition.graph, `Runtime binding has no graph contract: ${pin.id}`);
        // A plan's own `nodeKind` is never trusted: the step's kind is re-derived from the
        // capability's declared tier and kind, and a mismatch is refused by name below.
        const kind = isEvaluatedTier(definition.graph.execution)
            ? evaluatedKind(definition.graph, row.nodeId as string)
            : classifyNodeKind(definition.kind, row.nodeId as string);
        if (isStep) {
            requireRuntime(forgeEngineNodeKinds.includes(row.nodeKind as ForgeEngineNodeKind), `node-kind: Invalid runtime step kind: ${row.nodeId}`);
            requireRuntime(row.nodeKind === kind, `node-kind: Runtime step kind does not match its capability: ${row.nodeId}`);
        }
        const {parameters, promotions} = planNodeParameters(definition.graph, row.constants, row.promoted, row.nodeId as string);
        const node: ForgeGraphNode = {
            id: row.nodeId as string,
            capabilityId: pin.capabilityId,
            capabilityVersion: definition.version,
            bindingId: pin.id,
            parameters,
            ...(promotions.length ? {promotions} : {})
        };
        nodes.push(node);
        return {definition, node, kind, ...nodeShape(definition, node, row.nodeId as string)};
    }
    let totalSteps = 0;
    for (const entry of input.entrypoints) {
        runtimeFields(entry, ['nodeId', 'binding', 'constants', 'promoted', 'start', 'steps'], 'runtimePlan.entrypoint', ['gate']);
        const {contract: entryContract, kind: entryKind, node: entryNode} = appendNode(entry, false);
        // The options are read back as authored; the recompile below judges them and must write the same block.
        if (entry.gate !== undefined) entryNode.gate = structuredClone(entry.gate) as GraphGate;
        requireRuntime(entryKind === 'trigger', 'Runtime entrypoint must be a trigger');
        requireRuntime(Array.isArray(entry.steps), 'Invalid runtime steps');
        requireRuntime(entry.steps.length > 0, `empty-entrypoint: Runtime entrypoint has no steps: ${entry.nodeId}`);
        requireRuntime(entry.steps.length <= manifest.limits.maxStepsPerEntrypoint, 'Runtime steps per entrypoint budget exceeded');
        const entryId = entry.nodeId as string;
        entries.push(entryId);

        // Pass A: materialize every step's node and resolved contract; indices below refer to
        // its position in this raw, as-yet-unverified `entry.steps` array.
        const stepRows = (entry.steps as Record<string, unknown>[]).map(step => {
            runtimeFields(step, ['nodeId', 'nodeKind', 'binding', 'constants', 'promoted', 'inputs', 'successors'], 'runtimePlan.step', [
                'effect',
                'cost_policy',
                'cost'
            ]);
            const {definition, contract, node, kind} = appendNode(step, true);
            if (step.effect !== undefined) node.effect = structuredClone(step.effect) as GraphEffect;
            // The cost group is read back as authored, in the plan's own two fields; the recompile below
            // judges it and must write the same pair.
            if (step.cost_policy !== undefined || step.cost !== undefined)
                node.cost = {
                    cost_policy: step.cost_policy as GraphCost['cost_policy'],
                    ...(step.cost === undefined ? {} : {cost: structuredClone(step.cost) as GraphCost['cost']})
                };
            // A reader of a declaration names it; the authoring graph it is recompiled from hangs
            // that reader on the declaration's own wire, so the wire is restored here — but only
            // when the authoring contract still has the port, which the runtime one has not.
            const port = kernelDeclarationPort(definition.id);
            if (port !== undefined) {
                const declaration = declaredBy.get(String(node.parameters?.name ?? ''));
                requireRuntime(declaration, `variable-undeclared: Runtime step names a variable no header row declares: ${node.id}`);
                requireRuntime(
                    declaration!.port === port,
                    `variable-type: ${node.id} reads a ${port} the header does not declare: ${String(node.parameters?.name ?? '')}`
                );
                const authoringDefinition = authoring.getCapability(definition.id);
                const authoringContract = authoringDefinition?.graph ? resolveGraphContract(authoringDefinition.graph, node.parameters ?? {}) : undefined;
                if (authoringContract?.inputs.some(input => input.id === port))
                    edges.push({from: {node: declaration!.nodeId, port}, to: {node: node.id, port}});
            }
            return {definition, contract, node, kind: kind as ForgeEngineNodeKind, raw: step};
        });

        requireRuntime(
            Number.isSafeInteger(entry.start) && (entry.start as number) >= 0 && (entry.start as number) < stepRows.length,
            `entry-start: Runtime entrypoint start out of range: ${entryId}`
        );
        const startRow = stepRows[entry.start as number];
        requireRuntime(
            startRow.kind === 'action' || startRow.kind === 'control',
            `entry-start: Runtime entrypoint start must be an action or control step: ${entryId}`
        );
        const entryExecPort = entryContract.outputs.find(port => port.type === 'execution')!;
        const startExecPort = startRow.contract.inputs.find(port => port.type === 'execution')!;
        edges.push({from: {node: entryId, port: entryExecPort.id}, to: {node: startRow.node.id, port: startExecPort.id}});

        const orderEdges: (readonly [string, string])[] = [],
            successorEdges: (readonly [string, string])[] = [];
        // Pass B: resolve `successors` and `inputs` against the other steps in this same entry.
        for (const [index, row] of stepRows.entries()) {
            const execOutputs = row.contract.outputs.filter(port => port.type === 'execution');
            const successors = row.raw.successors;
            requireRuntime(Array.isArray(successors), `successor-shape: Runtime step successors are missing: ${row.node.id}`);
            // `pure-successor` outranks `successor-shape`: an evaluated step's frame holds no
            // execution output at all, so every non-empty array is the evaluated rule, never a
            // shape mismatch. This covers both the `pure` and the `query` tier.
            if (row.kind === 'pure' || row.kind === 'query')
                requireRuntime(successors.length === 0, `pure-successor: Runtime evaluated step must have no successors: ${row.node.id}`);
            requireRuntime(
                successors.length === execOutputs.length,
                `successor-shape: Runtime step successors do not match its execution outputs: ${row.node.id}`
            );
            for (const [slot, target] of successors.entries()) {
                if (target === null) continue;
                requireRuntime(
                    Number.isSafeInteger(target) && (target as number) >= 0 && (target as number) < stepRows.length,
                    `successor-shape: Runtime successor index out of range: ${row.node.id}`
                );
                requireRuntime((target as number) > index, `successor-index: Runtime successor must point to a later step: ${row.node.id}`);
                const targetRow = stepRows[target as number];
                requireRuntime(
                    targetRow.kind === 'action' || targetRow.kind === 'control',
                    `successor-index: Runtime successor target is not an action or control step: ${row.node.id}`
                );
                orderEdges.push([row.node.id, targetRow.node.id]);
                successorEdges.push([row.node.id, targetRow.node.id]);
                const targetExecPort = targetRow.contract.inputs.find(port => port.type === 'execution')!;
                edges.push({from: {node: row.node.id, port: execOutputs[slot].id}, to: {node: targetRow.node.id, port: targetExecPort.id}});
            }
            requireRuntime(Array.isArray(row.raw.inputs) && row.raw.inputs.length <= row.contract.inputs.length, 'Invalid runtime step inputs');
            for (const source of row.raw.inputs as Record<string, unknown>[]) {
                const literal = Object.hasOwn(Object(source), 'value'),
                    fromEvent = Object.hasOwn(Object(source), 'fromEventSlot'),
                    fromStep = Object.hasOwn(Object(source), 'fromStepSlot');
                requireRuntime(
                    [literal, fromEvent, fromStep].filter(Boolean).length === 1,
                    `literal-with-event-source: Runtime step input must name exactly one source: ${row.node.id}`
                );
                runtimeFields(
                    source,
                    literal ? ['slot', 'value'] : fromEvent ? ['slot', 'fromEventSlot'] : ['slot', 'fromStepSlot'],
                    'runtimePlan.step.inputs'
                );
                const target = Number.isSafeInteger(source.slot) ? row.contract.inputs[source.slot as number] : undefined;
                if (literal) {
                    requireRuntime(target && !Object.hasOwn(row.node.inputs ?? {}, target.id), `Unknown or duplicate runtime literal slot: ${row.node.id}`);
                    requireRuntime(!isCommonResultPort(target), `result-source: Common result input cannot take a literal: ${row.node.id}.${target.id}`);
                    const value = target.type === 'enum' ? enumLiteralMembers(target, source.value as JsonValue, row.node.id) : (source.value as JsonValue);
                    validatePortLiteral(value, target, `runtimePlan.step.${row.node.id}.inputs.${target.id}`, row.contract, 'runtime');
                    row.node.inputs = {...row.node.inputs, [target.id]: value};
                } else if (fromEvent) {
                    const event = Number.isSafeInteger(source.fromEventSlot) ? entryContract.outputs[source.fromEventSlot as number] : undefined;
                    requireRuntime(target && event, `Unknown runtime port slot: ${row.node.id}`);
                    requireRuntime(!isCommonResultPort(target), `result-source: Common result input cannot read an event: ${row.node.id}.${target.id}`);
                    edges.push({from: {node: entryId, port: event.id}, to: {node: row.node.id, port: target.id}});
                } else {
                    const ref = source.fromStepSlot as Record<string, unknown>;
                    runtimeFields(ref, ['step', 'port'], 'runtimePlan.step.inputs.fromStepSlot');
                    // A step reads any earlier step's output, whatever its kind: `pure`/`query`
                    // evaluations, a control's own value output (`timer`, `index`, `item`) and an
                    // action's declared result alike. An index that names no step in this entry names
                    // no slot at all, which is the same refusal the loader states for it.
                    requireRuntime(
                        Number.isSafeInteger(ref.step) && (ref.step as number) >= 0 && (ref.step as number) < stepRows.length,
                        `from-step-slot: Runtime input must read a step slot of this entry: ${row.node.id}`
                    );
                    const sourceRow = stepRows[ref.step as number];
                    const sourcePort =
                        Number.isSafeInteger(ref.port) && (ref.port as number) >= 0 && (ref.port as number) < sourceRow.contract.outputs.length
                            ? sourceRow.contract.outputs[ref.port as number]
                            : undefined;
                    requireRuntime(
                        sourcePort && sourcePort.type !== 'execution',
                        `from-step-port: Runtime input references an unknown or execution output: ${row.node.id}`
                    );
                    if (target && isCommonResultPort(target))
                        requireRuntime(
                            sourceRow.kind === 'action' && sourceRow.contract.recipients?.result === sourcePort.id && sourcePort.type === 'result',
                            `result-source: Common result input must read an action's declared result: ${row.node.id}.${target.id}`
                        );
                    // An action's outputs kept their v2 treatment only while nothing read them; the
                    // read makes the port one the plan has to move, and the loader judges it by the
                    // same rule every declared input is judged by.
                    requireRuntime(
                        sourceRow.kind !== 'action' || readableActionPort(sourceRow.contract, sourcePort!),
                        `unsupported-input-port: Runtime cannot move this action output into a step input: ${row.node.id}.${target ? target.id : ''}`
                    );
                    // Direction last, which is where the loader asks it too: what the read names is
                    // judged by the port it names, and only a read that names a real value is then a
                    // question of whether that value is already there when the step runs.
                    requireRuntime((ref.step as number) < index, `from-step-slot: Runtime source must precede its consumer: ${row.node.id}`);
                    requireRuntime(target, `Unknown runtime port slot: ${row.node.id}`);
                    orderEdges.push([sourceRow.node.id, row.node.id]);
                    edges.push({from: {node: sourceRow.node.id, port: sourcePort.id}, to: {node: row.node.id, port: target.id}});
                }
            }
        }
        // `step-order`: recompute the same Kahn order and demand an exact match.
        const recomputed = kahnOrder(
            stepRows.map(row => row.node.id),
            orderEdges
        );
        requireRuntime(
            canonicalProjectionJson(recomputed) === canonicalProjectionJson(stepRows.map(row => row.node.id)),
            `step-order: Runtime steps are not in topological order: ${entryId}`
        );

        // `unreachable-step`: every action/control step reachable from `start`; every evaluated
        // step (`pure` or `query`) read, directly or transitively, by a reachable step.
        const kindById = new Map(stepRows.map(row => [row.node.id, row.kind] as const));
        const evaluatedStep = (id: string): boolean => kindById.get(id) === 'pure' || kindById.get(id) === 'query';
        // Reachability walks the successors only: an action reading an earlier action's output is not run by that read.
        const fromStepEdges = orderEdges.filter(([from]) => evaluatedStep(from));
        const reachable = new Set<string>([startRow.node.id]);
        for (const stack = [startRow.node.id]; stack.length; ) {
            const id = stack.pop()!;
            for (const [from, to] of successorEdges)
                if (from === id && !reachable.has(to)) {
                    reachable.add(to);
                    stack.push(to);
                }
        }
        for (const row of stepRows)
            if (row.kind === 'action' || row.kind === 'control')
                requireRuntime(reachable.has(row.node.id), `unreachable-step: Runtime step is not reachable from start: ${row.node.id}`);
        const used = new Set<string>();
        for (const stack = [...reachable]; stack.length; ) {
            const id = stack.pop()!;
            for (const [from, to] of fromStepEdges)
                if (to === id && !used.has(from)) {
                    used.add(from);
                    stack.push(from);
                }
        }
        for (const row of stepRows)
            if (row.kind === 'pure' || row.kind === 'query')
                requireRuntime(used.has(row.node.id), `unreachable-step: Runtime evaluated step is not used: ${row.node.id}`);

        totalSteps += stepRows.length;
        requireRuntime(totalSteps <= manifest.limits.maxTotalSteps, 'Runtime total steps budget exceeded');
    }
    // The native plan reader accepts zero entries (RuntimeJson.Rows); an existing entry still
    // requires real steps. No-op plans have no binding, dependency or permission closure.
    if (!entries.length) {
        const options = optionsContract({planId: input.planId, resource: input.resource, limits: input.limits, attachments: input.attachments}, manifest);
        const plan: ForgeEnginePlan = {
            schemaVersion: formatVersion,
            kind: 'forge-engine-plan',
            planId: options.planId,
            resource: options.resource,
            runtime: planRuntimeOf(manifest.runtime),
            domain: input.domain as ForgeGraph['domain'],
            layoutHash: sha256Text(''),
            attachments: options.attachments,
            permissions: [],
            dependencies: [],
            limits: options.limits,
            bindings: [],
            entrypoints: [],
            ...(input.variables?.length ? {variables: structuredClone(input.variables)} : {})
        };
        const semanticJson = canonicalProjectionJson(plan);
        requireRuntime(semanticJson === canonicalProjectionJson(input), 'Runtime plan differs from its locked graph compilation');
        return {kind: 'compiled-runtime-plan', plan, semanticJson, bindingSupport: [], eventBounds: []};
    }
    const graph: ForgeGraph = {
        schemaVersion: formatVersion,
        domain: input.domain as ForgeGraph['domain'],
        authority: 'host',
        nodes,
        edges,
        entrypoints: entries
    };
    const result = compileForgeEnginePlan(
        graph,
        manifest,
        {
            planId: input.planId,
            resource: input.resource,
            limits: input.limits,
            attachments: input.attachments as ForgePlanAttachment[],
            ...(levelVariables.length ? {levelVariables} : {})
        },
        'runtime'
    );
    requireRuntime(
        result.plan.layoutHash === input.layoutHash,
        'layout-mismatch: The plan layout hash differs from the layout its blocks resolve to on this runtime'
    );
    requireRuntime(result.semanticJson === canonicalProjectionJson(input), 'Runtime plan differs from its locked graph compilation');
    return result;
}
