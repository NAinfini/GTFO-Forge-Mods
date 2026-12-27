import {forgeEngineApiVersion, forgeEngineLimits, forgeEngineWireLimits, forgePlanAttachmentKinds, type ForgeEngineLimits} from './generated/wire.ts';
import {assertForgeJson, freezeForgeJson, isFiniteNumber} from './json.ts';
import {requireRuntime, runtimeFields, runtimeOrder, runtimeStrings, runtimeText} from './runtime-fields.ts';
import {isCommonResultPort, validateResultFields} from './graph-schema.ts';
import {ForgeRegistry, readForgeRegistrySeed} from './registry.ts';
import type {
    ForgePlanAttachment,
    ForgePlanVariableRow,
    ForgeEngineBindingSupport,
    ForgeEngineBudget,
    ForgeEngineDefinitionField,
    ForgeEngineIdentity,
    ForgeEngineManifest,
    ForgePlanRuntime
} from './runtime-contracts.ts';
import {formatVersion} from './forge-version.ts';

const ID = /^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+$/;
/** A port, parameter or result-field name: one lowercase segment, no dots (`target`, `target_count`). */
const NAME = /^[a-z][a-z0-9_]*$/;
const VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
function runtimeIdentity(value: unknown): asserts value is ForgeEngineIdentity {
    runtimeFields(value, ['id', 'version', 'apiVersion', 'gameBuild'], 'runtime');
    requireRuntime(value.id === 'forge.runtime', 'Unsupported runtime identity');
    runtimeText(value.version, 'runtime.version');
    requireRuntime(VERSION.test(value.version), 'Runtime version must be exact');
    requireRuntime(value.apiVersion === forgeEngineApiVersion, 'Unsupported runtime API version');
    runtimeText(value.gameBuild, 'runtime.gameBuild');
}
/** The runtime a plan compiled against records: the major, and the minor of this build as the lowest it needs (contract 1.4). */
export function planRuntimeOf(identity: ForgeEngineIdentity): ForgePlanRuntime {
    const [major, minor] = identity.version.split('.').map(Number);
    return {id: identity.id, major, minMinor: minor};
}
function runtimeLimits(value: unknown): asserts value is ForgeEngineLimits {
    runtimeFields(value, Object.keys(forgeEngineLimits), 'manifest.limits');
    for (const key of Object.keys(forgeEngineLimits) as (keyof ForgeEngineLimits)[]) {
        const limit = value[key];
        requireRuntime(
            Number.isSafeInteger(limit) && typeof limit === 'number' && limit > 0 && limit <= forgeEngineLimits[key],
            `Runtime manifest budget outside limits: ${key}`
        );
    }
}
const budgetKeys = ['maxEventsPerTick', 'maxCommandsPerTick', 'maxQueuedEvents', 'maxCausalDepth'] as const;
export function runtimeBudget(value: unknown, ceiling: ForgeEngineBudget, path = 'limits'): asserts value is unknown & ForgeEngineBudget {
    runtimeFields(value, budgetKeys, path);
    for (const key of budgetKeys) {
        const limit = value[key];
        requireRuntime(
            Number.isSafeInteger(limit) && (limit as number) > 0 && (limit as number) <= ceiling[key],
            `Runtime budget outside limits: ${path}.${key}`
        );
    }
}
/** One plan's mount-target ceiling: the kernel's own RuntimeLimits.MaxAttachmentsPerPlan.
 *  Export must never be looser than the runtime, or a package ships that is rejected in game. */
const runtimeAttachmentBudget = forgeEngineLimits.maxAttachmentsPerPlan;
/** The mount target of an authoring compile that has no consuming document yet: the whole level,
 *  named by the graph document the plan is compiled from. A standalone behaviour document is
 *  attached to no map object, and nothing in it knows which Rundown slot the behaviour will run in,
 *  so this is the authoring-era spelling — explicitly not the runtime level identity
 *  `<rundown block id>:<tier A-E>:<index>` a shipped plan carries. A shipped plan never uses it:
 *  the map package recompiles the same behaviour through `site/map-forge-plans.ts` with the
 *  consuming document's real mount targets, including the level slot (`site/map-rundown.ts`
 *  `rundownLevelSlots`). */
export function authoringLevelAttachments(planId: string): ForgePlanAttachment[] {
    return [{kind: 'level', reference: planId}];
}
/** One mount target's sort key: (kind, category, reference, port), an absent field sorting as "".
 *  The same key orders the list and detects duplicates, here and in the map package's merge. */
export const attachmentKey = (row: ForgePlanAttachment): string =>
    row.kind + '\0' + (row.category ?? '') + '\0' + row.reference + '\0' + (row.port ?? '') + '\0' + (row.level ?? '');
/** A plan's mount targets, read back with the same rules the runtime applies at load time:
 *  non-empty, known kinds, a category exactly for `map-object`, a port exactly for `player`, and
 *  the whole list sorted by (kind, category, reference, port) and duplicate-free. Each refusal
 *  names its own stable code. */
export function runtimeAttachments(value: unknown, path: string): asserts value is ForgePlanAttachment[] {
    requireRuntime(Array.isArray(value) && value.length > 0, `attachment-empty: A plan declares at least one mount target: ${path}`);
    requireRuntime(value.length <= runtimeAttachmentBudget, `attachment-budget: A plan declares more mount targets than the per-plan budget allows: ${path}`);
    for (const row of value) {
        runtimeFields(row, ['kind', 'reference'], path, ['category', 'port', 'level']);
        requireRuntime(
            (forgePlanAttachmentKinds as readonly unknown[]).includes(row.kind),
            `attachment-kind: Unknown plan mount kind: ${path}.${String(row.kind)}`
        );
        // Only a map object is addressed by (category, address); the other kinds name a whole level, block or type.
        requireRuntime(
            row.kind === 'map-object' ? row.category !== undefined : row.category === undefined,
            `attachment-kind: Only a map object carries a category: ${path}.${String(row.kind)}`
        );
        // A gear port names the event's player who must currently hold this equipment instance.
        requireRuntime(
            row.kind === 'player' ? row.port !== undefined : row.kind === 'gear-block' || row.port === undefined,
            `attachment-port: Only player and equipment mounts name a player output: ${path}.${String(row.kind)}`
        );
        runtimeText(row.reference, path + '.reference');
        if (row.kind === 'map-object') runtimeText(row.category, path + '.category');
        if (row.port !== undefined)
            requireRuntime(typeof row.port === 'string' && NAME.test(row.port), `attachment-port: Invalid player mount port: ${path}.port`);
        if (row.level !== undefined)
            requireRuntime(
                row.kind === 'map-object' && typeof row.level === 'string' && /^(?:0|[1-9]\d*):[A-E]:(?:0|[1-9]\d*)$/.test(row.level),
                `attachment-kind: Invalid object mount level: ${path}.level`
            );
    }
    const sorted = [...value].sort((a, b) => runtimeOrder(attachmentKey(a), attachmentKey(b)));
    for (const [index, row] of value.entries()) {
        const detail = row.kind + '/' + (row.category ?? '') + '/' + row.reference + (row.port === undefined ? '' : '/' + row.port);
        requireRuntime(attachmentKey(row) === attachmentKey(sorted[index]), `attachment-order: Plan mount targets are not ordinal-sorted: ${detail}`);
        requireRuntime(
            index === 0 || attachmentKey(row) !== attachmentKey(value[index - 1]),
            `attachment-duplicate: The same mount target is declared twice: ${detail}`
        );
    }
}
/** The scope kinds a plan header's `variables[]` may declare, in the mod's own order
 *  (`VariableScopeKinds.All`). A door, terminal or wave kept
 *  for the whole level is a `level` variable. */
const runtimeVariableScopes = ['level', 'player', 'weapon', 'object', 'enemy', 'module'] as const;
/** The declared value types, in the mod's order (`VariableValueTypes.All`): the header's spelling,
 *  which the read/write rows' port vocabulary spells as number/boolean/string/entity. */
const runtimeVariableTypes = ['number', 'flag', 'text', 'entity', 'handle', 'handle:sound', 'handle:effect:entity_life', 'integer'] as const;
/** The resource kinds a variable may hold, in the mod's order (`VariableValueTypes.ResourceKinds`). A
 *  resource variable's declared type is `resource:<kind>`; its value is a reference of exactly that kind. */
export const runtimeVariableResourceKinds = ['enemy', 'weapon', 'tool'] as const;
const isRuntimeResourceVariableType = (type: string): boolean =>
    type.startsWith('resource:') && (runtimeVariableResourceKinds as readonly string[]).includes(type.slice('resource:'.length));
const runtimeVariableBudget = 512;
/** The plan header's own name rule (`RuntimeJson.IsId`): a dotted lowercase identifier. One spelling
 *  serves the header's `variables[]` rows and the authoring side that writes them, so a
 *  name the runtime would refuse is refused where the author still sees the field. */
const runtimeDeclarationIdPattern = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/;
export function runtimeDeclarationId(value: unknown): value is string {
    return typeof value === 'string' && runtimeDeclarationIdPattern.test(value);
}
function runtimeDeclarationName(value: unknown, path: string): asserts value is string {
    // The runtime reads a declared name through its own id rule (`RuntimeJson.IsId`): a dotted
    // lowercase identifier. A name outside it is refused here, where the compiler can name the
    // table it came from, instead of at load.
    requireRuntime(runtimeDeclarationId(value), `variable-declare: Invalid declared name: ${path}`);
}
/** One declared value against its own type: a number is finite, a flag is a boolean, text is a
 *  bounded string whose only control character is the line feed, and an entity or handle is null or the identity object
 *  of its own kind. The runtime validates the same payload at load. */
function runtimeVariableValue(value: unknown, type: string, path: string): void {
    if (value === null) {
        requireRuntime(
            type === 'entity' || type === 'handle' || type === 'handle:sound' || type === 'handle:effect:entity_life' || isRuntimeResourceVariableType(type),
            `variable-value: Only an entity, a handle or a resource reference may be null: ${path}`
        );
        return;
    }
    // A resource variable's header value is the document's own reference form, `{id, revision}`; the loader
    // resolves it through the kind's owner, so a reference nothing owns is refused at load, never defaulted.
    if (isRuntimeResourceVariableType(type)) {
        runtimeFields(value, ['id', 'revision'], path);
        runtimeText((value as Record<string, unknown>).id, path + '.id');
        runtimeText((value as Record<string, unknown>).revision, path + '.revision');
        return;
    }
    if (type === 'number') requireRuntime(isFiniteNumber(value), `variable-value: Not a finite number: ${path}`);
    else if (type === 'integer') requireRuntime(typeof value === 'number' && Number.isSafeInteger(value), `variable-value: Not a safe integer: ${path}`);
    else if (type === 'flag') requireRuntime(typeof value === 'boolean', `variable-value: Not a flag: ${path}`);
    else if (type === 'text')
        requireRuntime(
            typeof value === 'string' && new TextEncoder().encode(value).byteLength <= 512 && !/[\u0000-\u0009\u000b-\u001f\u007f]/.test(value),
            `variable-value: Not bounded text: ${path}`
        );
    else if (type === 'entity') {
        runtimeFields(value, ['id', 'worldEpoch', 'lifeEpoch'], path);
        runtimeText((value as Record<string, unknown>).id, path + '.id');
    } else if (type === 'handle' || type === 'handle:sound' || type === 'handle:effect:entity_life')
        runtimeFields(value, ['worldEpoch', 'lifeEpoch', 'local', 'provider'], path);
    else throw new Error(`variable-type: Unknown declared type: ${path}`);
}
/** The plan header's `variables[]`: at most the declared budget, ordinal by name, duplicate-free.
 *  A plan without the table declares no variable, which is why the field itself is optional. */
export function runtimePlanVariables(value: unknown, path: string): asserts value is readonly ForgePlanVariableRow[] | undefined {
    if (value === undefined) return;
    requireRuntime(
        Array.isArray(value) && value.length <= runtimeVariableBudget,
        `variable-declare: A plan declares at most ${runtimeVariableBudget} variables: ${path}`
    );
    const seen = new Set<string>();
    for (const [index, row] of value.entries()) {
        const at = `${path}[${index}]`;
        runtimeFields(row, ['id', 'scope', 'type', 'initial'], at);
        runtimeDeclarationName(row.id, at + '.id');
        requireRuntime(
            typeof row.scope === 'string' && (runtimeVariableScopes as readonly string[]).includes(row.scope),
            `variable-scope: Unknown variable scope: ${at}.${String(row.scope)}`
        );
        requireRuntime(
            typeof row.type === 'string' && ((runtimeVariableTypes as readonly string[]).includes(row.type) || isRuntimeResourceVariableType(row.type)),
            `variable-type: Unknown declared type: ${at}.${String(row.type)}`
        );
        runtimeVariableValue(row.initial, row.type as string, at + '.initial');
        requireRuntime(!seen.has(row.id), `duplicate-variable: The same name is declared twice: ${row.id}`);
        seen.add(row.id);
        requireRuntime(
            index === 0 || row.id > String((value[index - 1] as {id: string}).id),
            `variable-declare: The variable table is not ordinal-sorted: ${row.id}`
        );
    }
}

export function assertForgeEngineJson(value: unknown, path: string): void {
    assertForgeJson(value, path);
    function depth(item: unknown, nesting: number): void {
        if (item === null || typeof item !== 'object') return;
        requireRuntime(nesting < forgeEngineWireLimits.maxJsonDepth, `Runtime JSON nesting budget exceeded: ${path}`);
        for (const child of Object.values(item)) depth(child, nesting + 1);
    }
    depth(value, 0);
    requireRuntime(
        new TextEncoder().encode(JSON.stringify(value)).byteLength <= forgeEngineWireLimits.maxJsonBytes,
        `Runtime JSON size budget exceeded: ${path}`
    );
}

const validatedManifests = new WeakSet<ForgeEngineManifest>();
/** Structural validation does not authenticate who supplied this manifest. Only immutable
 *  normalized outputs are reused; raw/mutable inputs always undergo every boundary check. */
export function validateForgeEngineManifest(input: unknown): ForgeEngineManifest {
    if (input !== null && typeof input === 'object' && validatedManifests.has(input as ForgeEngineManifest)) return input as ForgeEngineManifest;
    assertForgeEngineJson(input, 'runtimeManifest');
    runtimeFields(input, ['schemaVersion', 'runtime', 'registry', 'bindingSupport', 'limits'], 'manifest', ['definitionFields', 'effectRestores']);
    requireRuntime(input.schemaVersion === formatVersion, 'Unsupported runtime manifest schema');
    runtimeIdentity(input.runtime);
    const runtime = structuredClone(input.runtime),
        registrySeed = readForgeRegistrySeed(input.registry);
    runtimeLimits(input.limits);
    const limits = structuredClone(input.limits);
    for (const key of ['providers', 'capabilities', 'bindings'] as const) {
        requireRuntime(registrySeed[key].length <= 2048, `Runtime registration budget exceeded: ${key}`);
    }
    for (const provider of registrySeed.providers) runtimeFields(provider, ['id', 'kind', 'version', 'dependencies'], 'provider');
    for (const capability of registrySeed.capabilities)
        runtimeFields(capability, ['id', 'owner', 'kind', 'label', 'version', 'parameters'], 'capability', ['labelEn', 'graph', 'unavailable']);
    for (const binding of registrySeed.bindings)
        runtimeFields(binding, ['id', 'capabilityId', 'providerId', 'handler', 'role', 'status', 'dependencies', 'requires'], 'binding', [
            'equipmentAttachment',
            'waitable'
        ]);
    const registry = new ForgeRegistry(registrySeed);
    for (const provider of registrySeed.providers) {
        runtimeText(provider.id, 'provider.id');
        runtimeText(provider.version, 'provider.version');
        runtimeStrings(provider.dependencies, 'provider.dependencies');
    }
    // The declared Forge block fields, ordinal by field id: one field id has one owner, and an owner must be a
    // provider this same manifest registered. Absence declares no field — the release set's own manifest is
    // required to carry the key by `Tools/Forge/validate-forge-release.ts`, which also owns whether each field
    // exists with a `forge.` block.
    const definitionFields: ForgeEngineDefinitionField[] = [];
    if (input.definitionFields !== undefined) {
        requireRuntime(Array.isArray(input.definitionFields), 'Invalid runtime definition fields');
        let previous = '';
        for (const entry of input.definitionFields as unknown[]) {
            runtimeFields(entry, ['fieldId', 'providerId'], 'manifest.definitionFields');
            runtimeText(entry.fieldId, 'manifest.definitionFields.fieldId');
            runtimeText(entry.providerId, 'manifest.definitionFields.providerId');
            requireRuntime(previous === '' || previous < entry.fieldId, `Runtime definition fields must be ordinal by field id: ${entry.fieldId}`);
            requireRuntime(
                registrySeed.providers.some(provider => provider.id === entry.providerId),
                `Unknown runtime definition field provider: ${entry.providerId}`
            );
            definitionFields.push({fieldId: entry.fieldId, providerId: entry.providerId});
            previous = entry.fieldId;
        }
    }
    for (const capability of registrySeed.capabilities) {
        runtimeText(capability.id, 'capability.id');
        runtimeText(capability.version, 'capability.version');
        if (capability.graph) {
            for (const port of [...capability.graph.inputs, ...capability.graph.outputs]) {
                runtimeText(port.id, 'port.id');
                if (port.schema !== undefined) runtimeText(port.schema, 'port.schema');
                if (port.unit !== undefined) runtimeText(port.unit, 'port.unit');
                // A result port is the only place a row shape is declared: several actions may
                // reuse one schema, so the shape belongs to the port, never to the plan.
                // Registry validation already confined the common view to a required input; only
                // concrete producers declare the full target-specific row descriptor.
                if (port.type === 'result' && !isCommonResultPort(port)) validateResultFields(port, capability.id + '.' + port.id);
            }
            for (const parameter of capability.graph.parameters) {
                runtimeText(parameter.id, 'parameter.id');
                if (parameter.values !== undefined) runtimeStrings(parameter.values, 'parameter.values');
            }
        }
    }
    const registrations = new Map(registrySeed.bindings.map(binding => [binding.id, binding]));
    for (const binding of registrations.values()) {
        runtimeText(binding.id, 'binding.id');
        runtimeText(binding.handler, 'binding.handler');
        runtimeStrings(binding.dependencies, 'binding.dependencies');
        runtimeStrings(binding.requires, 'binding.requires');
    }
    requireRuntime(
        Array.isArray(input.bindingSupport) && input.bindingSupport.length === registrations.size,
        'Runtime support must cover each actual registration exactly once'
    );
    const seen = new Set<string>(),
        bindingSupport: ForgeEngineBindingSupport[] = [];
    for (const support of input.bindingSupport) {
        runtimeFields(support, ['bindingId', 'verification', 'requiredPermissions'], 'manifest.bindingSupport');
        runtimeText(support.bindingId, 'manifest.bindingSupport.bindingId');
        runtimeText(support.verification, 'manifest.bindingSupport.verification');
        const binding = registrations.get(support.bindingId);
        requireRuntime(binding && !seen.has(support.bindingId), `Unknown or duplicate runtime support: ${support.bindingId}`);
        seen.add(support.bindingId);
        requireRuntime(binding.status === 'implemented', `Runtime registration is not implemented: ${support.bindingId}`);
        requireRuntime(
            support.verification === 'implementation-only' || support.verification === 'game-verified',
            `Invalid runtime verification: ${support.bindingId}`
        );
        runtimeStrings(support.requiredPermissions, 'requiredPermissions');
        requireRuntime(
            support.requiredPermissions.every(permission => ID.test(permission)),
            `Invalid runtime permission: ${support.bindingId}`
        );
        bindingSupport.push({bindingId: support.bindingId, verification: support.verification, requiredPermissions: [...support.requiredPermissions]});
    }
    // A restore callback belongs to an implemented action binding this manifest registers, listed once in ordinal order.
    const effectRestores: string[] = [];
    if (input.effectRestores !== undefined) {
        runtimeStrings(input.effectRestores, 'manifest.effectRestores');
        for (const id of input.effectRestores) {
            const binding = registrations.get(id);
            requireRuntime(
                binding?.role === 'execute' && registrySeed.capabilities.some(row => row.id === binding.capabilityId && row.kind === 'action'),
                `Unknown runtime effect restore: ${id}`
            );
            requireRuntime(!effectRestores.length || effectRestores.at(-1)! < id, `Runtime effect restores must be ordinal and unique: ${id}`);
            effectRestores.push(id);
        }
    }
    // The registry remains responsible for transitive binding and package conflicts.
    for (const binding of registrations.values()) registry.resolveUsage([{capabilityId: binding.capabilityId, bindingId: binding.id}]);
    // An authoring document round-trips byte for byte, so a manifest that declared no table keeps no table: the
    // normalized value is returned only where the input had one. The release set's own manifest is required to
    // carry the key by `Tools/Forge/validate-forge-release.ts`.
    const snapshot: ForgeEngineManifest = freezeForgeJson({
        schemaVersion: formatVersion,
        runtime,
        registry: registrySeed,
        ...(input.definitionFields === undefined ? {} : {definitionFields}),
        bindingSupport,
        ...(input.effectRestores === undefined ? {} : {effectRestores}),
        limits
    });
    validatedManifests.add(snapshot);
    return snapshot;
}
