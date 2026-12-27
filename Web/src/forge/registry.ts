import {assertForgeJson, freezeForgeJson, isImmutableForgeJson, isRecord} from './json.ts';
import {capabilityAcceptsBindingRole, capabilityKinds, isEvaluatedTier} from './contracts.ts';
import {validateCapabilityGraph} from './graph-schema.ts';
import type {BindingDefinition, CapabilityDefinition, CapabilityUse, ForgeRegistrySeed, ProviderDefinition} from './contracts.ts';

const ID = /^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+$/;
const VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const DEPENDENCY = /^([A-Za-z0-9_]+-[A-Za-z0-9_]+)-((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))$/;
const order = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const roles: readonly BindingDefinition['role'][] = ['observe', 'execute', 'evaluate'];

function requireValue(condition: unknown, message: string): asserts condition {
    if (!condition) throw new Error(message);
}
function exactFields(value: unknown, required: readonly string[], optional: readonly string[], path: string): asserts value is Record<string, unknown> {
    requireValue(isRecord(value), `Invalid ${path}`);
    for (const key of Object.keys(value)) requireValue(required.includes(key) || optional.includes(key), `Unknown ${path} field: ${key}`);
    for (const key of required) requireValue(Object.hasOwn(value, key), `Missing ${path} field: ${key}`);
}
/** Shared JSON boundary for runtime manifests and saved authoring contracts. Deep graph semantics
 *  are checked by ForgeRegistry immediately after this structural narrowing. */
function assertForgeRegistrySeed(value: unknown): asserts value is ForgeRegistrySeed {
    assertForgeJson(value, 'registry');
    exactFields(value, ['providers', 'capabilities', 'bindings'], [], 'registry');
    requireValue(Array.isArray(value.providers) && Array.isArray(value.capabilities) && Array.isArray(value.bindings), 'Invalid registry tables');
    for (const row of value.providers) {
        exactFields(row, ['id', 'kind', 'version', 'dependencies'], [], 'provider');
        requireValue(
            typeof row.id === 'string' &&
                typeof row.version === 'string' &&
                (row.kind === 'native' || row.kind === 'adapter' || row.kind === 'extension') &&
                Array.isArray(row.dependencies) &&
                row.dependencies.every(item => typeof item === 'string'),
            'Invalid provider'
        );
    }
    for (const row of value.capabilities) {
        exactFields(row, ['id', 'owner', 'kind', 'label', 'version', 'parameters'], ['labelEn', 'graph', 'unavailable'], 'capability');
        requireValue(
            typeof row.id === 'string' &&
                typeof row.owner === 'string' &&
                typeof row.label === 'string' &&
                typeof row.version === 'string' &&
                capabilityKinds.some(kind => kind === row.kind) &&
                isRecord(row.parameters),
            'Invalid capability'
        );
        requireValue(row.labelEn === undefined || typeof row.labelEn === 'string', 'Invalid capability English label');
        requireValue(row.graph === undefined || isRecord(row.graph), 'Invalid capability graph');
        requireValue(row.unavailable === undefined || isRecord(row.unavailable), 'Invalid capability availability');
    }
    for (const row of value.bindings) {
        exactFields(
            row,
            ['id', 'capabilityId', 'providerId', 'handler', 'role', 'status', 'dependencies', 'requires'],
            ['equipmentAttachment', 'waitable'],
            'binding'
        );
        requireValue(row.waitable === undefined || row.waitable === true, 'Invalid waitable');
        if (Object.hasOwn(row, 'equipmentAttachment')) {
            exactFields(row.equipmentAttachment, ['holder', 'equipment'], [], 'equipmentAttachment');
            requireValue(
                typeof row.equipmentAttachment.holder === 'string' && typeof row.equipmentAttachment.equipment === 'string',
                'Invalid equipmentAttachment'
            );
        }
        requireValue(
            ['id', 'capabilityId', 'providerId', 'handler'].every(key => typeof row[key] === 'string') &&
                (row.role === 'observe' || row.role === 'execute' || row.role === 'evaluate') &&
                (row.status === 'planned' || row.status === 'implemented') &&
                Array.isArray(row.dependencies) &&
                row.dependencies.every(item => typeof item === 'string') &&
                Array.isArray(row.requires) &&
                row.requires.every(item => typeof item === 'string'),
            'Invalid binding'
        );
    }
}
function validId(id: string, location: string) {
    requireValue(typeof id === 'string' && ID.test(id), `Invalid ${location}: ${String(id)}`);
}
function dependencies(values: readonly string[], location: string) {
    requireValue(Array.isArray(values), `Missing dependencies: ${location}`);
    for (const value of values) {
        requireValue(typeof value === 'string' && DEPENDENCY.test(value), `Dependency must pin an exact version: ${location}: ${String(value)}`);
    }
}
function unique<T extends {id: string}>(rows: readonly T[], location: string): Map<string, T> {
    requireValue(Array.isArray(rows), `Missing ${location}`);
    const result = new Map<string, T>();
    for (const row of rows) {
        requireValue(row && typeof row === 'object', `Invalid ${location} entry`);
        if (!checkedRows.has(row)) validId(row.id, location);
        requireValue(!result.has(row.id), `Duplicate ${location}: ${row.id}`);
        result.set(row.id, row);
    }
    return result;
}

function copy<T>(value: T): T {
    return isImmutableForgeJson(value) ? value : structuredClone(value);
}
const checkedRows = new WeakMap<object, 'provider' | 'capability' | 'binding'>();
const registrySnapshots = new WeakMap<ForgeRegistrySeed, ForgeRegistry>();

export interface ResolvedForgeUsage {
    capabilityIds: string[];
    bindingIds: string[];
    providerIds: string[];
    dependencies: string[];
}

/**
 * One semantic definition, many explicit runtime bindings. This class consumes
 * trusted registry snapshots; it does not approve uploaded packages or load DLLs.
 * No default provider fallback: a missing/planned binding blocks compilation.
 */
export class ForgeRegistry {
    /** Validated immutable rows; a writer must copy only the row/metadata it edits. */
    readonly seed: ForgeRegistrySeed;
    private readonly providers: Map<string, ProviderDefinition>;
    private readonly capabilities: Map<string, CapabilityDefinition>;
    private readonly bindings: Map<string, BindingDefinition>;

    constructor(seed: ForgeRegistrySeed) {
        const cached = registrySnapshots.get(seed);
        if (cached) {
            this.seed = seed;
            this.providers = cached.providers;
            this.capabilities = cached.capabilities;
            this.bindings = cached.bindings;
            return;
        }
        // Validate before cloning: structuredClone accepts several non-JSON types.
        assertForgeJson(seed, 'registry');
        // A derived registry shares proven immutable rows; only its additions need snapshots.
        const snapshot: ForgeRegistrySeed = {providers: seed.providers.map(copy), capabilities: seed.capabilities.map(copy), bindings: seed.bindings.map(copy)};
        this.providers = unique(snapshot.providers, 'provider');
        this.capabilities = unique(snapshot.capabilities, 'capability');
        this.bindings = unique(snapshot.bindings, 'binding');
        for (const provider of this.providers.values()) {
            if (checkedRows.get(provider) === 'provider') continue;
            requireValue(['native', 'adapter', 'extension'].includes(provider.kind), `Invalid provider kind: ${provider.id}`);
            requireValue(VERSION.test(provider.version), `Invalid provider version: ${provider.id}`);
            dependencies(provider.dependencies, provider.id);
            requireValue(provider.kind === 'native' || !provider.id.startsWith('forge.'), `Reserved native provider namespace: ${provider.id}`);
        }
        for (const capability of this.capabilities.values()) {
            const owner = this.providers.get(capability.owner);
            requireValue(owner, `Missing capability owner: ${capability.id}`);
            if (checkedRows.get(capability) !== 'capability') {
                requireValue(capabilityKinds.includes(capability.kind), `Invalid capability kind: ${capability.id}`);
                requireValue(VERSION.test(capability.version), `Invalid capability version: ${capability.id}`);
                requireValue(typeof capability.label === 'string' && capability.label.trim(), `Missing capability label: ${capability.id}`);
                requireValue(isRecord(capability.parameters), `Missing parameter metadata: ${capability.id}`);
                // Every new action needs the same recipient contract as a base action.
                if (capability.graph !== undefined) validateCapabilityGraph(capability.kind, capability.graph, capability.id);
            }
            // Associations can change in a derived registry even when the row itself cannot.
            if (capability.id.startsWith('forge.')) {
                requireValue(owner.kind === 'native' && owner.id.startsWith('forge.'), `Reserved canonical namespace: ${capability.id}`);
            } else {
                requireValue(capability.id.startsWith(owner.id + '.'), `Capability outside owner namespace: ${capability.id}`);
            }
        }
        for (const binding of this.bindings.values()) {
            const provider = this.providers.get(binding.providerId);
            requireValue(provider, `Missing binding provider: ${binding.id}`);
            requireValue(binding.id.startsWith(provider.id + '.'), `Binding outside provider namespace: ${binding.id}`);
            requireValue(this.capabilities.has(binding.capabilityId), `Missing binding capability: ${binding.id}`);
            if (checkedRows.get(binding) !== 'binding') {
                requireValue(typeof binding.handler === 'string' && binding.handler.trim(), `Missing binding handler: ${binding.id}`);
                requireValue(['observe', 'execute', 'evaluate'].includes(binding.role), `binding-role: Invalid binding role: ${binding.id}`);
                requireValue(['planned', 'implemented'].includes(binding.status), `Invalid binding status: ${binding.id}`);
                dependencies(binding.dependencies, binding.id);
                requireValue(Array.isArray(binding.requires), `Missing binding requirements: ${binding.id}`);
            }
            const capability = this.capabilities.get(binding.capabilityId)!;
            if (binding.equipmentAttachment) {
                requireValue(capability.kind === 'trigger', `attachment-port: ${binding.id}`);
                for (const [name, kind] of [
                    [binding.equipmentAttachment.holder, 'gtfo.player'],
                    [binding.equipmentAttachment.equipment, 'gtfo.equipment']
                ] as const) {
                    const port = capability.graph?.outputs.find(port => port.id === name);
                    requireValue(
                        port?.type === 'entity' && port.cardinality !== 'many' && !port.when && port.entityKinds?.includes(kind),
                        `attachment-port: ${binding.id}.${name}`
                    );
                }
            }
            // Registration rejects a role the capability's own tier does not accept;
            // the rule itself is written once in contracts.ts. An evaluated capability is refused
            // at registration, where a graph-only rule could be bypassed by a direct binding edit.
            const tier = capability.graph?.execution;
            if (binding.role === 'evaluate' || (tier !== undefined && isEvaluatedTier(tier))) {
                const accepted = roles.filter(role => capabilityAcceptsBindingRole(capability.kind, tier ?? 'host', role));
                requireValue(
                    accepted.includes(binding.role),
                    `binding-role: A ${tier ?? 'host'} ${capability.kind} accepts ${accepted.join(' or ')}: ${binding.id}`
                );
            }
            if (binding.waitable)
                requireValue(
                    binding.role === 'observe' && capability.kind === 'trigger',
                    `binding-role: Only an observed trigger can be waitable: ${binding.id}`
                );
            if (capability.kind === 'trigger' && capability.id.startsWith('forge.') && provider.kind !== 'native') {
                requireValue(binding.role === 'observe', `Canonical trigger scheduling belongs to Forge: ${binding.id}`);
            }
            for (const id of binding.requires) requireValue(this.bindings.has(id), `Missing required binding: ${binding.id} -> ${id}`);
        }
        // Validate every dependency edge, including unused cycles in the catalog.
        const visiting = new Set<string>(),
            visited = new Set<string>();
        const visit = (id: string) => {
            requireValue(!visiting.has(id), `Binding dependency cycle: ${id}`);
            if (visited.has(id)) return;
            visiting.add(id);
            for (const next of this.bindings.get(id)!.requires) visit(next);
            visiting.delete(id);
            visited.add(id);
        };
        for (const id of this.bindings.keys()) visit(id);
        this.seed = freezeForgeJson(snapshot);
        for (const [kind, rows] of [
            ['provider', snapshot.providers],
            ['capability', snapshot.capabilities],
            ['binding', snapshot.bindings]
        ] as const)
            for (const row of rows) checkedRows.set(row, kind);
        registrySnapshots.set(this.seed, this);
    }

    getCapability(id: string): CapabilityDefinition | undefined {
        return this.capabilities.get(id);
    }

    listCapabilities(): CapabilityDefinition[] {
        return [...this.capabilities.values()].sort((a, b) => order(a.id, b.id));
    }
    /** The trigger bindings their provider declared waitable: the events a `wait_event` step may name, in id order. */
    waitableBindings(): string[] {
        return [...this.bindings.values()]
            .filter(row => row.waitable)
            .map(row => row.id)
            .sort(order);
    }
    listBindings(capabilityId: string): BindingDefinition[] {
        return [...this.bindings.values()].filter(row => row.capabilityId === capabilityId).sort((a, b) => order(a.id, b.id));
    }
    resolveUsage(uses: readonly CapabilityUse[], baseDependencies: readonly string[] = []): ResolvedForgeUsage {
        dependencies(baseDependencies, 'project');
        const selected = new Map<string, BindingDefinition>();
        const add = (id: string) => {
            if (selected.has(id)) return;
            const binding = this.bindings.get(id);
            requireValue(binding, `Missing selected binding: ${id}`);
            requireValue(binding.status === 'implemented', `Binding is not implemented: ${id}`);
            selected.set(id, binding);
            for (const required of binding.requires) add(required);
        };
        for (const use of uses) {
            const binding = this.bindings.get(use.bindingId);
            requireValue(binding && binding.capabilityId === use.capabilityId, `Binding/capability mismatch: ${use.bindingId} -> ${use.capabilityId}`);
            add(use.bindingId);
        }
        const resolvedDependencies = new Map<string, string>();
        const addDependency = (pin: string) => {
            const match = DEPENDENCY.exec(pin)!;
            const name = match[1].toLowerCase(),
                previous = resolvedDependencies.get(name);
            requireValue(previous === undefined || previous === pin, `Conflicting dependency versions: ${match[1]}: ${previous} / ${match[2]}`);
            resolvedDependencies.set(name, pin);
        };
        baseDependencies.forEach(addDependency);
        for (const binding of selected.values()) {
            this.providers.get(binding.providerId)!.dependencies.forEach(addDependency);
            binding.dependencies.forEach(addDependency);
        }
        const sortedUnique = (values: string[]) => [...new Set(values)].sort(order);
        return {
            capabilityIds: sortedUnique([...selected.values()].map(row => row.capabilityId)),
            bindingIds: [...selected.keys()].sort(order),
            providerIds: sortedUnique([...selected.values()].map(row => row.providerId)),
            dependencies: [...resolvedDependencies.values()].sort(order)
        };
    }
}

/** External contracts retain the complete strict boundary; the returned snapshot is read-only. */
export function readForgeRegistrySeed(value: unknown): ForgeRegistrySeed {
    assertForgeRegistrySeed(value);
    return new ForgeRegistry(value).seed;
}
