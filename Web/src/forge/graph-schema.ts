import {
    executionTiers,
    forgeEngineManyPortTypes,
    forgeEngineSetWidth,
    graphCardinalities,
    graphEntityKinds,
    graphEnumSets,
    graphGuardedHandleLifetimes,
    graphHandleKinds,
    graphParameterTypes,
    graphPortTypes,
    graphReadSources,
    graphResourceKinds,
    handleLifetimes,
    recipientTargetKinds,
    resourceDomains,
    valuePortTypes,
    type GraphHandleKind,
    type GraphPortType,
    type GraphResourceKind
} from './generated/wire.ts';
import {validateRecipientPolicy} from './target-schema.ts';
import {resourceHash, validateAuthorAudioReference, validateResourceReference} from './resource-schema.ts';
import {parseEnemyAbilityResourceId} from './enemy/enemy-ability-resources.ts';
import {isTextResource, lowerTextResource} from './text-resource.ts';
import {
    formatMapObjectTarget as formatMapObjectAddress,
    mapObjectCategoryEntityKinds,
    parseMapObjectTarget as parseMapObjectAddress
} from './map-object-address.ts';
import {DOMAIN_REASON_CODE_MAX_LENGTH, DOMAIN_REASON_CODE_PATTERN} from './diagnostic-code.ts';
import {getLanguage, t} from '../shared/i18n/i18n.ts';
import {
    contextRolePorts,
    declarableActorRoles,
    graphEntityKindAccepted,
    graphFactIdentities,
    graphParameterRoles,
    isEvaluatedTier,
    evaluatedCapabilityKinds,
    recipientPolicySchema,
    worldPortTypes
} from './contracts.ts';
import type {
    BindingDefinition,
    CapabilityGraphContract,
    CapabilityKind,
    CapabilityStatus,
    CapabilityUnavailable,
    CompiledNodeLayout,
    CompiledPortSlot,
    GraphParameter,
    GraphPort,
    GraphPortGroup,
    JsonValue
} from './contracts.ts';
import {errorMessage, isFiniteNumber, isRecord} from './json.ts';

const NAME = /^[a-z][a-z0-9_]*$/;
/** A closed member list is spelled the way its source spells it: the shared sets keep native member
 *  names verbatim (`A`..`E` are the rundown tiers), so the pattern fixes the shape, never the case.
 *  A member may qualify its value class with a kind and lifetime (`handle:effect:entity_life`),
 *  or with a resource kind (`resource:zone`): a
 *  member is still a token, never a sentence. */
const MEMBER = /^[A-Za-z][A-Za-z0-9_-]*(?::[a-z][a-z0-9_-]*){0,2}$/;
const FEATURE = /^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+$/;
function requireValue(ok: unknown, message: string): asserts ok {
    if (!ok) throw new Error(message);
}
function fields(value: object, allowed: readonly string[], path: string): void {
    requireValue(isRecord(value), `Invalid object: ${path}`);
    for (const key of Object.keys(value)) requireValue(allowed.includes(key), `Unknown field: ${path}.${key}`);
}
function uniqueIds(rows: readonly {id: string}[], path: string): void {
    requireValue(Array.isArray(rows), `Missing list: ${path}`);
    const ids = new Set<string>();
    for (const row of rows) {
        requireValue(row && typeof row.id === 'string' && NAME.test(row.id), `Invalid member id: ${path}`);
        requireValue(!ids.has(row.id), `Duplicate member id: ${path}.${row.id}`);
        ids.add(row.id);
    }
}
/** One cast for every closed member list; callers stay free of tuple-union noise. */
const enumSet = (name: string): readonly string[] => (graphEnumSets as Record<string, readonly string[]>)[name];
export const enumMembersOf = (p: GraphParameter): readonly string[] => p.values ?? enumSet(p.set!);
/** Absent cardinality means one; comparisons must never see undefined. */
export const portCardinality = (p: GraphPort) => p.cardinality ?? 'one';
/** Full value contract equality. This is identity, not assignability: two repeated ports of one
 *  group, two declarations of one variable and every other place that asks "is this the same
 *  value contract" read this. Two different contracts are compared by `assignableGraphPorts`. */
function samePortValue(a: GraphPort, b: GraphPort): boolean {
    return (
        a.type === b.type &&
        portCardinality(a) === portCardinality(b) &&
        a.schema === b.schema &&
        a.unit === b.unit &&
        a.resourceKind === b.resourceKind &&
        a.handleKind === b.handleKind &&
        a.lifetime === b.lifetime &&
        sameEntityKinds(a.entityKinds, b.entityKinds)
    );
}
/** Two entity ports share one contract when they accept the same set of kinds; the declaration is a
 *  set, so its order carries no meaning. Every other value class compares its own single identity. */
function sameEntityKinds(a: readonly string[] | undefined, b: readonly string[] | undefined): boolean {
    if (a === undefined || b === undefined) return a === b;
    return a.length === b.length && a.every(kind => b.includes(kind));
}
/** A typed port stays a value port whichever structural member is chosen (wire `valueTypeParameterTypes`). */
const isValuePortType = (value: string): value is GraphPortType => valuePortTypes.some(type => type === value);
const isWorldPortType = (value: string): boolean => worldPortTypes.some(type => type === value);
/** The handle kind a structural member names, or undefined for a member that is a plain value type.
 *  A handle contract has two parts, so its member spells both halves —
 *  `handle:<kind>[:<lifetime>]` — and `graphGuardedHandleLifetimes` resolves that complete member.
 *  A qualifier outside that table is not a member this vocabulary offers. */
function guardedHandleKind(member: string): GraphHandleKind | undefined {
    const qualified = member.startsWith('handle:') ? member.slice('handle:'.length) : undefined;
    const kind = qualified?.split(':')[0];
    return kind !== undefined && (graphHandleKinds as readonly string[]).includes(kind) && Object.hasOwn(graphGuardedHandleLifetimes, qualified!)
        ? (kind as GraphHandleKind)
        : undefined;
}
/** A resource structural member carries its kind, just as a handle member does. The schema is
 *  derived from that existing kind, never guessed from an id or borrowed from another resource. */
function guardedResourceKind(member: string): GraphResourceKind | undefined {
    const kind = member.startsWith('resource:') ? member.slice('resource:'.length) : undefined;
    return kind !== undefined && (graphResourceKinds as readonly string[]).includes(kind) ? (kind as GraphResourceKind) : undefined;
}
/** The structural enum parameter a port names, whichever dimension it types. Missing, promotable
 *  and non-enum parameters are all refused here, so both dimensions read one rule; the label names
 *  the dimension the row wrote, because that is what an author has to correct. */
function structuralParameter(meta: CapabilityGraphContract, name: string, field: 'valueTypeParameter' | 'schemaParameter', path: string): GraphParameter {
    const p = meta.parameters.find(q => q.id === name),
        at = `${path}.${name}`;
    requireValue(
        p && p.type === 'enum' && p.role === 'structural',
        `${field === 'valueTypeParameter' ? 'Value type parameter' : 'Schema parameter'} must be a structural enum: ${at}`
    );
    return p;
}
/** The structural enum a port's `valueTypeParameter` names, and so the port's own type. Every member
 *  of that list is checked here: only a structural enum carries the closed member list that types
 *  the port, so the row cannot promise a type the contract will not accept. */
function portTypeParameter(meta: CapabilityGraphContract, spec: GraphPort, path: string): GraphParameter {
    const p = structuralParameter(meta, spec.valueTypeParameter!, 'valueTypeParameter', path);
    const members = enumMembersOf(p);
    requireValue(members.length > 0, `Value type parameter has no member list: ${path}.${p.id}`);
    for (const member of members) {
        const handleKind = guardedHandleKind(member),
            resourceKind = guardedResourceKind(member);
        requireValue(
            handleKind !== undefined || resourceKind !== undefined || isValuePortType(member),
            `Value type parameter member is not a value port type: ${path}.${p.id}.${member}`
        );
        // A `pure` evaluation has no world port in its frame at all, so no member it could resolve
        // to may be one: the tier is declared once and the member is chosen later. A handle stays a world
        // value; a chosen resource kind is a reference the frame carries, which a pure row may pass on.
        requireValue(
            !(meta.execution === 'pure' && (handleKind !== undefined || (resourceKind === undefined && isWorldPortType(member)))),
            `pure-world-port: Pure capability cannot resolve a port to a world type: ${path}.${p.id}.${member}`
        );
    }
    return p;
}
/** The structural enum a port's `schemaParameter` names, and so the member set the port carries.
 *  Only a member that names a shared set is offered: the port's schema is an identity every side
 *  compares, so a member without one would compile a port nothing could read. */
function portSchemaParameter(meta: CapabilityGraphContract, spec: GraphPort, path: string): GraphParameter {
    const p = structuralParameter(meta, spec.schemaParameter!, 'schemaParameter', path);
    requireValue(spec.schema === undefined, `A schema parameter replaces the port's own schema: ${path}.${spec.id}`);
    const members = enumMembersOf(p);
    requireValue(members.length > 0, `Schema parameter has no member list: ${path}.${p.id}`);
    for (const member of members)
        requireValue(Object.hasOwn(graphEnumSets, member), `Schema parameter member is not a shared member set: ${path}.${p.id}.${member}`);
    return p;
}
/** The member one structural parameter resolves to: the written one when the author chose it, the
 *  first member of its own list when an optional parameter was left unwritten (declaration order is
 *  what names the default), and never a member the list does not carry. The label is the dimension
 *  the row wrote, so the refusal names the field the author has to look at. */
function parameterMember(parameter: GraphParameter, parameters: Record<string, JsonValue>, at: string, label: string): string {
    const members = enumMembersOf(parameter);
    requireValue(Object.hasOwn(parameters, parameter.id) || parameter.required !== true, `Missing ${label} parameter: ${at}`);
    const value = Object.hasOwn(parameters, parameter.id) ? parameters[parameter.id] : members[0];
    requireValue(typeof value === 'string' && members.includes(value), `Unknown ${label} member: ${at}.${String(value)}`);
    return value;
}
/** The port a typed contract resolves to: the declared type is replaced by the member the author
 *  chose, and that member's own rules are the ones that then apply to the port. An unknown member
 *  and a member outside the value port types are the same authoring mistake.
 *
 *  An optional parameter the author left unwritten resolves to the first member of its own list,
 *  which is the member the row's declaration order names as the default: that is what lets a glue
 *  row like `present` be dropped on a wire without a second answer to a question the wire already
 *  answered. A required parameter with no value is still refused. */
function valueTypePort(meta: CapabilityGraphContract, spec: GraphPort, parameters: Record<string, JsonValue>, path: string): GraphPort {
    const parameter = portTypeParameter(meta, spec, path),
        at = `${path}.${parameter.id}`;
    const member = parameterMember(parameter, parameters, at, 'value type');
    const handleKind = guardedHandleKind(member),
        resourceKind = guardedResourceKind(member);
    const type = handleKind !== undefined ? 'handle' : resourceKind !== undefined ? 'resource' : valuePortTypes.find(candidate => candidate === member);
    if (type === undefined) throw new Error(`Unknown value type member: ${at}.${member}`);
    // A typed port that resolves to an entity, a handle or a named resource may be absent: these
    // are world identities a read publishes as "not there yet" (ruling 158.5), which is exactly what
    // the when-present step exists to guard. Every other member keeps the port's own declaration,
    // nullability included.
    // A pure row only passes a value on (a listed resource, say), so what it hands out is always there.
    const nullable = meta.execution !== 'pure' && (handleKind !== undefined || resourceKind !== undefined || type === 'entity');
    // The declared port deferred its type rules to this member, so the member's own rules are the
    // ones applied; the spread keeps the port's id, cardinality and flags.
    const resolved: GraphPort = {
        ...spec,
        type,
        ...(handleKind !== undefined ? {handleKind, lifetime: graphGuardedHandleLifetimes[member.slice('handle:'.length)]} : {}),
        ...(resourceKind !== undefined ? {resourceKind, schema: 'forge.resource.' + resourceKind} : {}),
        ...(nullable ? {nullable: true} : {})
    };
    if (type !== 'entity') {
        delete resolved.entityKindsFrom;
        delete resolved.entityKindsFromParameter;
    }
    // An option value takes its member set from the port's schema parameter, which is resolved next and
    // checked there; until then the port has no set of its own to check.
    if (!(type === 'enum' && spec.schemaParameter !== undefined)) requirePortTypeContract(resolved, type, path);
    return resolved;
}
/** The same resolution for the schema dimension: the member the author chose becomes the port's
 *  concrete schema, and the port's own type rules are applied to it exactly as if the schema had
 *  been written on the row. This is where a row that covers every member set becomes a contract
 *  naming one, long before a plan exists. */
function schemaTypePort(meta: CapabilityGraphContract, spec: GraphPort, parameters: Record<string, JsonValue>, path: string): GraphPort {
    // A port whose type another parameter chose carries a member set only when that type is an enum:
    // the same port typed as a number or an entity has no set, and the set parameter is not read.
    if (spec.type !== 'enum') {
        const {schemaParameter: _unused, ...plain} = spec;
        return plain;
    }
    const parameter = portSchemaParameter(meta, spec, path),
        at = `${path}.${parameter.id}`;
    const resolved: GraphPort = {...spec, schema: parameterMember(parameter, parameters, at, 'schema')};
    requirePortTypeContract(resolved, resolved.type, path);
    return resolved;
}
/** The kinds an output whose category comes from a map object address parameter carries: the
 *  address's own category decides, so a door, a terminal, a generator or the zone a trigger zone
 *  address names — the same table the host filter reads, because "this object is a door" is one
 *  fact about the address and not two rules. A parameter the caller did not supply (an optional
 *  one, or a partial call from the editor's own port reader) names nothing, so the deferral is
 *  dropped and the port is unbound, which is every kind: a kind is never invented for an address
 *  nobody wrote, and an undeclared output is what refuses the wire into a consumer that takes one
 *  kind only. Mirrors Mods/ForgeEngine RuntimeGraphContracts.KindParameterPort, whose unwritten
 *  case is the same unbound port; its written case stays deferred there, because the runtime loader
 *  holds no address grammar. */
function entityKindParameterPort(meta: CapabilityGraphContract, spec: GraphPort, parameters: Record<string, JsonValue>, path: string): GraphPort {
    const parameterId = spec.entityKindsFromParameter;
    if (parameterId === undefined || spec.type !== 'entity') return spec;
    requireValue(
        meta.parameters.find(row => row.id === parameterId)?.type === 'object-address',
        `Entity kind parameter is not a map object address: ${path}.${parameterId}`
    );
    const value = parameters[parameterId],
        address = typeof value === 'string' ? parseMapObjectAddress(value) : null;
    const {entityKindsFromParameter: _unbound, ...unbound} = spec;
    if (address) return {...unbound, entityKinds: [mapObjectCategoryEntityKinds[address.category]]};
    return unbound;
}
/** Resolves every port typed by a structural parameter, on both sides and in declaration order: the
 *  type dimension first, because the schema dimension is checked against the type it produced and
 *  the kind dimension against the entity type those two can produce. */
function resolvePortTypes(meta: CapabilityGraphContract, parameters: Record<string, JsonValue>): CapabilityGraphContract {
    const side = (ports: readonly GraphPort[], at: string): readonly GraphPort[] =>
        ports.map(p => {
            const typed = p.valueTypeParameter === undefined ? p : valueTypePort(meta, p, parameters, `${at}.${p.id}`);
            const schema = typed.schemaParameter === undefined ? typed : schemaTypePort(meta, typed, parameters, `${at}.${p.id}`);
            return entityKindParameterPort(meta, schema, parameters, `${at}.${p.id}`);
        });
    return {...meta, inputs: side(meta.inputs, 'inputs'), outputs: side(meta.outputs, 'outputs')};
}
/** The rules a port's own type carries, applied to the authority value type so a contract and the
 *  contract a `valueTypeParameter` resolves to are checked by exactly one body. */
function requirePortTypeContract(spec: GraphPort, type: string, path: string): void {
    if (['event', 'result', 'resource', 'policy'].includes(type)) requireValue(Boolean(spec.schema), `Missing port schema: ${path}`);
    // An enum port resolves its schema from the parameter or writes the set itself; the parameter is
    // what the declaration uses while the port has no literal set of its own.
    if (type === 'enum') requireValue(Object.hasOwn(graphEnumSets, spec.schema!), `Enum port needs a shared member set: ${path}`);
    if (type === 'resource')
        requireValue(spec.resourceKind !== undefined && graphResourceKinds.includes(spec.resourceKind), `Resource port needs an explicit kind: ${path}`);
    else requireValue(spec.resourceKind === undefined, `Resource kind on a nonresource port: ${path}`);
    if (type === 'handle')
        requireValue(
            spec.handleKind !== undefined &&
                graphHandleKinds.includes(spec.handleKind) &&
                spec.lifetime !== undefined &&
                handleLifetimes.includes(spec.lifetime),
            `Handle port needs an owner kind and a lifetime: ${path}`
        );
    else requireValue(spec.handleKind === undefined && spec.lifetime === undefined, `Handle metadata on a nonhandle port: ${path}`);
    if (type === 'execution')
        requireValue(!spec.unit && !spec.schema && !spec.nullable && spec.cardinality === undefined, `Execution port cannot carry values: ${path}`);
    if (spec.unit) requireValue(['number', 'integer', 'vector3'].includes(type), `Unit on nonnumeric port: ${path}`);
}
/** Kinds an entity port may declare: at least one, no repeats, every one a runtime kind. Any other
 *  port carrying them would be promising a kind it cannot deliver. */
function requireEntityKinds(p: GraphPort, path: string): void {
    const kinds = p.entityKinds;
    if (kinds === undefined) return;
    requireValue(p.type === 'entity', `Entity kinds on a nonentity port: ${path}`);
    requireValue(Array.isArray(kinds) && kinds.length > 0, `Empty entity kind list: ${path}`);
    requireValue(new Set(kinds).size === kinds.length, `Duplicate entity kind: ${path}`);
    for (const kind of kinds) requireValue((graphEntityKinds as readonly string[]).includes(kind), `Unknown entity kind: ${path}.${String(kind)}`);
}
/** The most columns one result row may declare; the kernel's own `MaximumResultFields`. */
const graphResultFieldBudget = 32;
/** The value types a result-row column may carry; a row is data, never a port or a handle. */
const resultFieldTypes = graphPortTypes.filter(type => !['execution', 'event', 'result', 'policy'].includes(type));
/** The one world-reference kind a row's `target` column carries: exactly the three an action
 *  recipient can be, never a plain value. */
const resultTargetTypes: readonly string[] = recipientTargetKinds;
/** The four columns every result row starts with, in this order. `target` is not fixed to `entity`:
 *  its type and identity metadata are the action recipient's own, and only its id and position are
 *  shared. The kernel reads the same four (`RuntimeGraphContracts.ValidateResultFields`). */
const fixedResultFieldIds = ['target', 'status', 'committed', 'code'] as const;
/** Input-only view of a validated action row frame. The producer retains its concrete schema,
 *  full row descriptor and recipient identity; this view never declares or produces replacement rows. */
const commonResultSchema = 'forge.result.common';
export const isCommonResultPort = (port: Pick<GraphPort, 'type' | 'schema'>): boolean => port.type === 'result' && port.schema === commonResultSchema;
/** One row column's identity metadata. The target column declares exactly the keys its own kind is
 *  validated by — `entityKinds`, `resourceKind` + `schema`, or `handleKind` + `lifetime` — and no
 *  later column declares any of them, because a second world reference in one row would have no
 *  recipient to be isomorphic with. */
function requireResultColumnIdentity(field: Record<string, unknown>, target: boolean, at: string): void {
    const entityKinds = field.entityKinds;
    if (!target)
        requireValue(
            entityKinds === undefined && field.resourceKind === undefined && field.handleKind === undefined && field.lifetime === undefined,
            `result-schema: Only the target column declares world identity: ${at}`
        );
    requireValue(field.type === 'entity' || entityKinds === undefined, `result-schema: Entity kinds belong to an entity result field: ${at}`);
    if (entityKinds !== undefined) {
        requireValue(Array.isArray(entityKinds) && entityKinds.length > 0, `result-schema: Invalid result entity kinds: ${at}`);
        requireValue(
            entityKinds.every(kind => typeof kind === 'string' && (graphEntityKinds as readonly string[]).includes(kind)),
            `result-schema: Unknown result entity kind: ${at}`
        );
        requireValue(new Set(entityKinds).size === entityKinds.length, `result-schema: Duplicate result entity kind: ${at}`);
    }
    requireValue(
        field.type === 'resource'
            ? typeof field.resourceKind === 'string' && (graphResourceKinds as readonly string[]).includes(field.resourceKind)
            : field.resourceKind === undefined,
        `result-schema: Resource identity belongs to a resource target: ${at}`
    );
    requireValue(
        field.type === 'handle'
            ? typeof field.handleKind === 'string' &&
                  (graphHandleKinds as readonly string[]).includes(field.handleKind) &&
                  typeof field.lifetime === 'string' &&
                  (handleLifetimes as readonly string[]).includes(field.lifetime)
            : field.handleKind === undefined && field.lifetime === undefined,
        `result-schema: Handle identity belongs to a handle target: ${at}`
    );
}
/** One of the three fixed columns after `target`: its type, its value set and its non-nullability. */
function requireFixedResultField(field: Record<string, unknown>, type: string, schema: string | undefined, at: string): void {
    requireValue(
        field.type === type && (field.schema ?? undefined) === schema && field.nullable !== true,
        `result-schema: The shared result columns come first in their fixed order: ${at}`
    );
}
/** The row shape one result port declares, checked in the kernel's own order: 4..32 uniquely named
 *  columns, each a known value type with a unit only on a numeric column and a value set exactly on
 *  an enum column (a resource column names the schema its references are authored against), the four
 *  shared columns first, and only the target column naming a world reference. This is the single
 *  implementation of the row contract on this side: `new ForgeRegistry` reads it through
 *  `validateGraphMetadata`, and `runtime-schema.ts` reads the same function when it validates an
 *  imported manifest, so a declaration the runtime refuses is refused here first.
 *  Mirrors RuntimeGraphContracts.ValidateResultFields. */
export function validateResultFields(port: {fields?: unknown}, path: string): void {
    const rows = port.fields;
    requireValue(
        Array.isArray(rows) && rows.length >= fixedResultFieldIds.length && rows.length <= graphResultFieldBudget,
        `result-schema: A result port declares 4..${graphResultFieldBudget} row fields: ${path}`
    );
    const seen = new Set<string>();
    for (const [index, field] of rows.entries()) {
        fields(field, ['id', 'type', 'unit', 'schema', 'nullable', 'entityKinds', 'resourceKind', 'handleKind', 'lifetime'], path);
        requireValue(
            typeof field.id === 'string' && NAME.test(field.id) && !seen.has(field.id),
            `result-schema: Invalid or duplicate result field: ${path}.${String(field.id)}`
        );
        seen.add(field.id as string);
        requireValue(resultFieldTypes.includes(field.type as GraphPortType), `result-schema: Unknown result field type: ${path}.${field.id}`);
        // Only the target column names a world reference: a second identity in one row would have no
        // recipient to be isomorphic with.
        requireValue(
            index === 0 || (field.type !== 'resource' && field.type !== 'handle'),
            `result-schema: Only the target column names a resource or a handle: ${path}.${field.id}`
        );
        if (field.nullable !== undefined)
            requireValue(typeof field.nullable === 'boolean', `result-schema: Invalid result field nullability: ${path}.${field.id}`);
        if (field.unit !== undefined) {
            requireValue(typeof field.unit === 'string' && field.unit.trim().length > 0, `result-schema: Invalid result field unit: ${path}.${field.id}`);
            requireValue(
                ['number', 'integer', 'vector3'].includes(field.type as string),
                `result-schema: Only a numeric result field carries a unit: ${path}.${field.id}`
            );
        }
        if (field.schema !== undefined)
            requireValue(typeof field.schema === 'string' && field.schema.trim().length > 0, `result-schema: Invalid result field schema: ${path}.${field.id}`);
        // An enum column names the shared member set it indexes; a resource column names the schema
        // its references are authored against; every other column must not pretend to either.
        requireValue(
            field.type === 'enum'
                ? typeof field.schema === 'string' && Object.hasOwn(graphEnumSets, field.schema)
                : field.type === 'resource'
                  ? typeof field.schema === 'string'
                  : field.schema === undefined,
            `result-schema: A value set belongs to an enum or a resource result field only: ${path}.${field.id}`
        );
        requireResultColumnIdentity(field, index === 0, path + '.' + String(field.id));
    }
    for (const [index, id] of fixedResultFieldIds.entries())
        requireValue(
            (rows[index] as {id?: unknown}).id === id,
            `result-schema: The shared result columns come first in their fixed order: ${path}.${String(id)}`
        );
    requireValue(
        resultTargetTypes.includes((rows[0] as {type?: unknown}).type as string),
        `result-schema: The target column carries one recipient kind: ${path}.target`
    );
    requireValue((rows[0] as {nullable?: unknown}).nullable !== true, `result-schema: The target column is never nullable: ${path}.target`);
    requireFixedResultField(rows[1] as Record<string, unknown>, 'enum', 'execution_outcome', path + '.status');
    requireFixedResultField(rows[2] as Record<string, unknown>, 'enum', 'commit_state', path + '.committed');
    requireFixedResultField(rows[3] as Record<string, unknown>, 'string', undefined, path + '.code');
}
function port(p: GraphPort, path: string, input = false): void {
    fields(
        p,
        [
            'id',
            'type',
            'when',
            'name',
            'label',
            'valueTypeParameter',
            'schemaParameter',
            'entityKinds',
            'entityKindsFrom',
            'entityKindsFromParameter',
            'actorRole',
            'cardinality',
            'schema',
            'resourceKind',
            'handleKind',
            'lifetime',
            'unit',
            'minimum',
            'maximum',
            'nullable',
            'optional',
            'codes',
            'fields'
        ],
        path
    );
    requireValue(graphPortTypes.includes(p.type), `Invalid port type: ${path}`);
    if (p.when !== undefined) {
        fields(p.when, ['parameter', 'value'], path + '.when');
        requireValue(
            typeof p.when.parameter === 'string' && NAME.test(p.when.parameter) && typeof p.when.value === 'string',
            `Invalid port condition: ${path}`
        );
        requireValue(p.type !== 'execution' && p.type !== 'result', `Only value ports may depend on a mode: ${path}`);
    }
    for (const bound of ['minimum', 'maximum'] as const)
        if (p[bound] !== undefined)
            requireValue(
                (p.type === 'integer' && Number.isSafeInteger(p[bound])) || (p.type === 'number' && Number.isFinite(p[bound])),
                `Invalid port ${bound}: ${path}`
            );
    if (p.minimum !== undefined && p.maximum !== undefined) requireValue(p.minimum <= p.maximum, `Reversed bounds: ${path}`);
    // A result port is the one port that declares a row shape; the columns are checked here, where
    // every registration, catalog row and imported manifest is read.
    requireValue(p.fields === undefined || p.type === 'result', `Row fields on a nonresult port: ${path}`);
    if (isCommonResultPort(p))
        requireValue(
            input && portCardinality(p) === 'one' && !p.nullable && !p.optional && p.fields === undefined && p.codes === undefined,
            `result-schema: The common result view is one required input without replacement row fields: ${path}`
        );
    else if (p.type === 'result') validateResultFields(p, path);
    if (p.codes !== undefined) {
        requireValue(p.type === 'result', `Reason codes on a nonresult port: ${path}`);
        requireValue(Array.isArray(p.codes), `Invalid port codes: ${path}.codes`);
        const seen = new Set<string>();
        for (const code of p.codes) {
            requireValue(
                typeof code === 'string' && code.length <= DOMAIN_REASON_CODE_MAX_LENGTH && DOMAIN_REASON_CODE_PATTERN.test(code),
                `Invalid port code: ${path}.codes`
            );
            requireValue(!seen.has(code), `Duplicate port code: ${path}.codes`);
            seen.add(code);
        }
    }
    for (const key of ['nullable', 'optional'] as const)
        if (p[key] !== undefined) requireValue(typeof p[key] === 'boolean', `Invalid port flag: ${path}.${key}`);
    requireEntityKinds(p, path);
    if (p.entityKindsFrom !== undefined)
        requireValue(p.type === 'entity' && typeof p.entityKindsFrom === 'string' && NAME.test(p.entityKindsFrom), `Invalid entity kind flow: ${path}`);
    if (p.entityKindsFromParameter !== undefined)
        requireValue(
            p.type === 'entity' && typeof p.entityKindsFromParameter === 'string' && NAME.test(p.entityKindsFromParameter),
            `Invalid entity kind parameter: ${path}`
        );
    if (p.actorRole !== undefined)
        requireValue(
            !input && p.type === 'entity' && portCardinality(p) === 'one' && declarableActorRoles.includes(p.actorRole),
            `Invalid actor role: ${path}`
        );
    for (const key of ['schema', 'unit'] as const)
        if (p[key] !== undefined) requireValue(typeof p[key] === 'string' && p[key]!.trim().length > 0, `Invalid port metadata: ${path}.${key}`);
    if (p.cardinality !== undefined) requireValue(graphCardinalities.includes(p.cardinality), `Invalid port cardinality: ${path}`);
    // A port typed by a structural parameter keeps the value-port class it declares and defers its
    // concrete type rules to the member it resolves to: validateGraphMetadata checks the parameter
    // and every member it offers, resolveGraphContract applies the chosen member's own rules.
    if (p.valueTypeParameter !== undefined) {
        requireValue(typeof p.valueTypeParameter === 'string' && NAME.test(p.valueTypeParameter), `Invalid value type parameter: ${path}`);
        requireValue(isValuePortType(p.type), `Typed port must stay a value port: ${path} (${p.type})`);
    }
    // A schema parameter is the same deferral for the port's identity: the enum set arrives from the
    // member, so the declaration carries the parameter and never a set of its own next to it.
    if (p.schemaParameter !== undefined) {
        requireValue(typeof p.schemaParameter === 'string' && NAME.test(p.schemaParameter), `Invalid schema parameter: ${path}`);
        requireValue(p.schema === undefined, `A schema parameter replaces the port's own schema: ${path}`);
    }
    if (p.valueTypeParameter !== undefined || p.schemaParameter !== undefined) return;
    requirePortTypeContract(p, p.type, path);
}
function parameter(meta: CapabilityGraphContract, p: GraphParameter, path: string): void {
    fields(p, ['id', 'type', 'role', 'required', 'minimum', 'maximum', 'values', 'set', 'unit', 'resourceKind', 'schema'], path);
    requireValue(graphParameterTypes.includes(p.type), `Invalid parameter type: ${path}`);
    requireValue(graphParameterRoles.includes(p.role), `Missing parameter role: ${path}`);
    requireValue(typeof p.required === 'boolean', `Missing required flag: ${path}`);
    // A resource reference is a compile-time constant: structural only, and it names the kind it
    // addresses. The kind is what a compiled frame writes beside the id (`{resourceKind, resourceId}`),
    // so a resource parameter without one declares a reference no plan can carry; a parameter of any
    // other type names no kind and no schema. An optional one compiles to a null constant: on a trigger
    // that is "no resource scope", so the trigger hears every event of its binding.
    if (p.type === 'resource') {
        requireValue(p.role === 'structural', `A resource reference cannot be promoted to an input: ${path}`);
        requireValue(p.resourceKind !== undefined && graphResourceKinds.includes(p.resourceKind), `A resource reference names the kind it addresses: ${path}`);
        requireValue(p.schema === undefined, `A resource reference carries no schema of its own: ${path}`);
    } else {
        requireValue(p.resourceKind === undefined && p.schema === undefined, `Resource metadata on a nonresource parameter: ${path}`);
    }
    for (const key of ['minimum', 'maximum'] as const)
        if (p[key] !== undefined) {
            requireValue(['integer', 'number'].includes(p.type) && Number.isFinite(p[key]), `Invalid numeric bound: ${path}`);
            if (p.type === 'integer') requireValue(Number.isSafeInteger(p[key]), `Unsafe integer bound: ${path}`);
        }
    if (p.minimum !== undefined && p.maximum !== undefined) requireValue(p.minimum <= p.maximum, `Reversed bounds: ${path}`);
    if (p.type === 'enum') {
        const members =
            Array.isArray(p.values) &&
            p.values.length > 0 &&
            p.values.every(v => typeof v === 'string' && MEMBER.test(v)) &&
            new Set(p.values).size === p.values.length;
        if (p.set === undefined) {
            requireValue(p.role === 'structural', `Promotable enum must name a shared member set: ${path}`);
            requireValue(members, `Invalid enum: ${path}`);
        } else {
            requireValue(typeof p.set === 'string' && Object.hasOwn(graphEnumSets, p.set), `Unknown shared member set: ${path}`);
            // A promoted port carries its schema, not a subset, so only a structural enum may narrow.
            if (p.values !== undefined) {
                requireValue(p.role === 'structural', `Promotable enum must name a whole shared member set: ${path}`);
                const set = enumSet(p.set),
                    at = members ? p.values.map(v => set.indexOf(v)) : [];
                requireValue(
                    members && at.every((index, i) => index >= 0 && (i === 0 || index > at[i - 1])) && at.length < set.length,
                    `Enum subset must be a proper subset in shared set order: ${path}`
                );
            }
        }
    } else requireValue(p.values === undefined && p.set === undefined, `Values only belong to enum: ${path}`);
    // A map object address is a compile-time reference to an object the map editor placed (rule 143.10):
    // it is written as the canonical address string, never computed, so it is structural-only and can
    // never become a value input. Its own syntax is checked here; whether the level really holds that
    // object is checked at export, where the level's bindings are known.
    if (p.type === 'object-address') {
        requireValue(p.role === 'structural', `A map object address cannot be promoted to an input: ${path}`);
        requireValue(p.set === undefined, `A map object address names no member set: ${path}`);
    }
    if (p.unit !== undefined)
        requireValue(
            ['integer', 'number', 'vector3'].includes(p.type) && typeof p.unit === 'string' && p.unit.trim().length > 0,
            `Unit on nonnumeric parameter: ${path}`
        );
    // A promotable parameter becomes an input port with the same id; a clash is fatal.
    if (p.role === 'value') requireValue(!meta.inputs.some(q => q.id === p.id), `Promotable parameter collides with an input port: ${path}`);
}
/** One tuple is already a complete node. The count may reach below the group's declared base block (`minimum`, also the
 *  count a plan gets when it names none): a lower count drops the last base tuples. Mirrors RuntimeGraphContracts. */
function countParameter(meta: CapabilityGraphContract, id: string, minimum: number, maximum: number, path: string): void {
    const count = meta.parameters.find(p => p.id === id);
    requireValue(
        count?.type === 'integer' &&
            count.role === 'structural' &&
            !count.required &&
            count.minimum !== undefined &&
            count.minimum >= 1 &&
            count.minimum <= minimum &&
            count.maximum === maximum,
        `Invalid variable port count: ${path}`
    );
    requireValue(
        Number.isSafeInteger(minimum) && Number.isSafeInteger(maximum) && minimum >= 1 && maximum > minimum && maximum <= 32,
        `Invalid variable port bounds: ${path}`
    );
}
/** Base indices are declared, not implied: the whole block exists at `minimum`. */
function portGroup(meta: CapabilityGraphContract, spec: GraphPortGroup, path: string): void {
    fields(spec, ['id', 'side', 'parameter', 'minimum', 'maximum', 'basePortIds', 'slots'], path);
    requireValue(typeof spec.id === 'string' && NAME.test(spec.id), `Invalid port group id: ${path}`);
    requireValue(spec.side === 'inputs' || spec.side === 'outputs', `Invalid variable port side: ${path}`);
    requireValue(Array.isArray(spec.slots) && spec.slots.length >= 1 && spec.slots.length <= 8, `Invalid port group tuple: ${path}`);
    uniqueIds(spec.slots, path + '.slots');
    for (const slot of spec.slots) port(slot, path + '.slots.' + slot.id);
    requireValue(
        spec.slots.every(slot => !slot.optional && !slot.nullable),
        `Variable ports cannot be optional: ${path}`
    );
    countParameter(meta, spec.parameter, spec.minimum, spec.maximum, path);
    if (meta.execution === 'pure') requireValue(!spec.slots.some(slot => slot.type === 'execution'), `Pure node cannot drive execution: ${path}`);
    const width = spec.slots.length,
        baseIds = spec.basePortIds;
    if (baseIds !== undefined)
        requireValue(
            Array.isArray(baseIds) &&
                baseIds.length === spec.minimum * width &&
                baseIds.every(id => typeof id === 'string' && NAME.test(id)) &&
                new Set(baseIds).size === baseIds.length,
            `Invalid port group base ids: ${path}`
        );
    const side = meta[spec.side],
        ids = side.map(p => p.id),
        start = ids.indexOf(baseIds?.[0] ?? `${spec.slots[0].id}_1`);
    requireValue(start >= 0, `Missing port group base block: ${path}`);
    for (let i = 1; i <= spec.minimum; i++)
        for (const [j, slot] of spec.slots.entries()) {
            const base = side[start + (i - 1) * width + j],
                at = `${path}.${slot.id}_${i}`;
            requireValue(base && base.id === (baseIds?.[(i - 1) * width + j] ?? `${slot.id}_${i}`), `Port group base must be tuple major: ${at}`);
            requireValue(samePortValue(base, slot) && !base.optional && !base.nullable, `Variable ports must share one value contract: ${at}`);
        }
    for (let i = spec.minimum + 1; i <= spec.maximum; i++)
        for (const slot of spec.slots) {
            const id = `${slot.id}_${i}`;
            requireValue(id.length <= 256, `Variable port name exceeds budget: ${path}.${id}`);
            requireValue(!ids.includes(id), `Variable port id collision: ${path}.${id}`);
        }
}
/** Every port a contract declares, whatever form declares it. The tier rule is about the whole
 *  contract, so a port group slot counts exactly like an input. */
function declaredPorts(meta: CapabilityGraphContract): readonly GraphPort[] {
    const groups = meta.portGroups ?? [];
    return [...meta.inputs, ...meta.outputs, ...groups.flatMap(group => group.slots)];
}
/** The reads a contract declares, in declaration order. One rule for `pure` and `query`: a
 *  capability that reads any of these is an observation, whatever ports it happens to carry. */
function reads(meta: CapabilityGraphContract): readonly string[] {
    return meta.reads ?? [];
}
function readsWorld(meta: CapabilityGraphContract): boolean {
    return declaredPorts(meta).some(port => isWorldPortType(port.type)) || reads(meta).length > 0;
}
/** The closed list, checked where the contract is registered: an unknown source or a repeated one
 *  is a contract error, not a capability that quietly reads less than it says. `reads` describes an
 *  observation, so only the two evaluated tiers may declare it. */
function readSources(meta: CapabilityGraphContract, path: string): void {
    const declared = meta.reads;
    if (declared === undefined) return;
    requireValue(Array.isArray(declared) && declared.length > 0, `Empty read declaration: ${path}.reads`);
    for (const source of declared)
        requireValue((graphReadSources as readonly string[]).includes(source), `Unknown read source: ${path}.reads.${String(source)}`);
    requireValue(new Set(declared).size === declared.length, `Duplicate read source: ${path}.reads`);
    requireValue(isEvaluatedTier(meta.execution), `Read declaration on an executed capability: ${path}.reads`);
}
/** The one plan-wide execution policy of rule 142.5: graph authority belongs to the plan, the
 *  authority a node runs under is its capability's `execution`, and this is the whole composition
 *  rule.
 *
 *  - `pure` and `query` are evaluated wherever they are placed: a pure computation and a budgeted
 *    world read belong to no machine in particular.
 *  - a `host` or `owner` step commits on the machine that owns the world, so only a `host` graph
 *    (the host's own advance) and an `owner` graph (the one owner that drives it) may contain one.
 *  - a `presentation` step is decided on the host and executed locally by the recipient it
 *    addresses, so every authority may contain one — including a host graph, which is how a host
 *    behaviour shows a viewer something: the host sends it through its presentation sessions.
 *
 *  The mod runtime holds the same table (`RuntimePlan.cs` `expectedAuthority`): a `control` step is
 *  the kernel's own walker, `pure`/`query` are the evaluated tiers, and an action is `host`,
 *  `presentation` or `owner` — the host walks an owner step, resolves the holder and sends it the
 *  intent, so a host behaviour reloads or rewrites the shots of the weapon a player holds. */
const graphAuthorities = ['host', 'owner', 'presentation'] as const;
export function graphAcceptsNodeAuthority(authority: string, execution: string): boolean {
    if (isEvaluatedTier(execution as CapabilityGraphContract['execution'])) return true;
    if (execution === 'presentation') return (graphAuthorities as readonly string[]).includes(authority);
    if (execution === 'owner') return authority === 'host' || authority === 'owner';
    return execution === authority;
}
/** The canonical single-player subject is the only event output that may name an equipment holder. */
export function graphHolderSubject(meta: CapabilityGraphContract): GraphPort | undefined {
    return meta.outputs.find(
        port =>
            port.id === meta.subject &&
            port.type === 'entity' &&
            portCardinality(port) === 'one' &&
            port.entityKinds?.some(kind => graphEntityKindAccepted('gtfo.player', [kind]))
    );
}
export type GraphHostAttachment = {kind: string; port?: string};
/** Authoring checks available host relations; compilation checks the actual mounts supplied by the consumer. */
export function graphAcceptsNodeHost(
    kind: CapabilityKind,
    meta: CapabilityGraphContract,
    domain: string,
    attachments?: readonly GraphHostAttachment[]
): boolean {
    if (kind !== 'trigger') return true;
    const gear = domain === 'weapon' || domain === 'tool' || domain === 'consumable';
    if (!attachments) return meta.domains.some(value => value === domain) || (gear && graphHolderSubject(meta) !== undefined);
    return attachments.some(row =>
        row.kind === 'gear-block' && row.port !== undefined ? gear && graphHolderSubject(meta)?.id === row.port : meta.domains.some(value => value === domain)
    );
}
/** Both placement rules for one node, asked once: a trigger by its host domain, everything else by
 *  its tier and the graph's authority. */
export function requireGraphNodePlacement(
    kind: CapabilityKind,
    meta: CapabilityGraphContract,
    authority: string,
    domain: string,
    at: string,
    attachments?: readonly GraphHostAttachment[]
): void {
    requireValue(graphAcceptsNodeHost(kind, meta, domain, attachments), `Capability domain mismatch: ${at}`);
    requireValue(graphAcceptsNodeAuthority(authority, meta.execution), `Capability authority mismatch: ${at}`);
}
export function validateGraphMetadata(meta: CapabilityGraphContract, path: string): void {
    fields(meta, ['domains', 'execution', 'inputs', 'outputs', 'parameters', 'reads', 'recipients', 'portGroups', 'factIdentity', 'subject'], path);
    requireValue(Array.isArray(meta.domains) && meta.domains.length > 0, `Missing graph domains: ${path}`);
    requireValue(new Set(meta.domains).size === meta.domains.length && meta.domains.every(d => resourceDomains.includes(d)), `Invalid graph domains: ${path}`);
    requireValue(executionTiers.includes(meta.execution), `Invalid graph authority: ${path}`);
    if (meta.factIdentity !== undefined)
        requireValue((graphFactIdentities as readonly unknown[]).includes(meta.factIdentity), `Invalid fact identity: ${path}`);
    uniqueIds(meta.inputs, path + '.inputs');
    uniqueIds(meta.outputs, path + '.outputs');
    uniqueIds(meta.parameters, path + '.parameters');
    for (const [side, ports] of [
        ['inputs', meta.inputs],
        ['outputs', meta.outputs]
    ] as const)
        for (const p of ports) port(p, path + '.' + side + '.' + p.id, side === 'inputs');
    for (const p of [...meta.inputs, ...meta.outputs])
        if (p.when !== undefined) {
            const parameter = meta.parameters.find(row => row.id === p.when!.parameter);
            requireValue(isEvaluatedTier(meta.execution) && !meta.portGroups?.length, `Port conditions belong to a fixed evaluated contract: ${path}.${p.id}`);
            requireValue(
                parameter?.type === 'enum' && parameter.role === 'structural' && parameter.required === true && enumMembersOf(parameter).includes(p.when.value),
                `Port condition needs a member of a required structural enum: ${path}.${p.id}`
            );
        }
    if (meta.subject !== undefined) {
        requireValue(
            typeof meta.subject === 'string' && NAME.test(meta.subject) && meta.subject.trim() === meta.subject,
            `subject-contract: Invalid trigger subject: ${path}.subject`
        );
        // Resolve against the declared base outputs, never a parameter-expanded port list: the
        // event subject belongs to the capability's fact, independently of any authored instance.
        const subject = meta.outputs.find(p => p.id === meta.subject);
        requireValue(subject?.type === 'entity', `subject-contract: Trigger subject must name a base entity output: ${path}.subject`);
        requireValue(
            subject.valueTypeParameter === undefined &&
                subject.schemaParameter === undefined &&
                subject.entityKindsFrom === undefined &&
                subject.entityKindsFromParameter === undefined,
            `subject-contract: Trigger subject must have a static entity contract: ${path}.subject`
        );
    }
    for (const p of meta.inputs) requireValue(p.entityKindsFrom === undefined, `Entity kind flow belongs on outputs: ${path}.${p.id}`);
    for (const p of meta.outputs)
        if (p.entityKindsFrom !== undefined) {
            const source = meta.inputs.find(input => input.id === p.entityKindsFrom);
            requireValue(
                source?.type === 'entity' && p.entityKinds === undefined,
                `Entity kind flow needs one entity input and no competing fixed bound: ${path}.${p.id}`
            );
        }
    // A kind named by an address parameter is the same deferral one step further: the parameter is a
    // map object address, its category is the subkind the resolved port carries, and the declaration
    // therefore writes no bound of its own. It belongs on an output for the same reason the forwarded
    // kind does: what a producer carries is decided where the value is produced, never by a consumer.
    for (const p of meta.inputs) requireValue(p.entityKindsFromParameter === undefined, `Entity kind parameter belongs on outputs: ${path}.${p.id}`);
    for (const p of meta.outputs)
        if (p.entityKindsFromParameter !== undefined) {
            const source = meta.parameters.find(parameter => parameter.id === p.entityKindsFromParameter);
            requireValue(
                source?.type === 'object-address' && p.entityKinds === undefined,
                `Entity kind parameter needs one map object address parameter and no competing fixed bound: ${path}.${p.id}`
            );
        }
    // `pure-world-port` is about the tier, not about who consumes the port: a pure evaluation has
    // no entity, resource or handle in its frame at all, so it can neither observe nor affect the
    // world. An observation that needs one of them declares `query` instead.
    readSources(meta, path);
    if (meta.execution === 'pure') requireValue(!readsWorld(meta), `pure-world-port: Pure capability cannot declare a world port: ${path}`);
    // No implicit source/owner fallback: a context role is never a wire that may deliver nobody. It may
    // be left unwired where the row's own contract declares it optional — environmental damage has no
    // dealer, and leaving the port out is the author's explicit statement of that, not a fallback the
    // compiler fills in. Nullable stays refused: a wire that may hand the row nobody is ambiguous.
    for (const p of meta.inputs)
        if ((contextRolePorts as readonly string[]).includes(p.id)) requireValue(!p.nullable, `Context role input must be explicit: ${path}.inputs.${p.id}`);
    if (meta.recipients !== undefined) {
        const spec = meta.recipients;
        fields(spec, ['input', 'target', 'cardinality', 'requires', 'result', 'handle'], path + '.recipients');
        requireValue(typeof spec.input === 'string', `Missing recipient input: ${path}`);
        requireValue(recipientTargetKinds.includes(spec.target), `Invalid recipient target kind: ${path}`);
        requireValue(graphCardinalities.includes(spec.cardinality), `Invalid recipient cardinality: ${path}`);
        const input = meta.inputs.find(p => p.id === spec.input);
        requireValue(input && input.type === spec.target, `Recipient input must carry the declared recipient kind: ${path}`);
        requireValue(portCardinality(input) === spec.cardinality, `Recipient cardinality mismatch: ${path}`);
        // A recipient port may be optional where the recipients do not decide what the action reaches (the level's
        // alarm stop, the expedition's end, a noise at a position): left unwired, the handler runs with no recipient
        // and writes no row. Nullable stays refused, as for the context roles above.
        requireValue(!input.nullable, `Recipient input must be non-null: ${path}`);
        requireValue(
            Array.isArray(spec.requires) && spec.requires.length <= 128 && new Set(spec.requires).size === spec.requires.length,
            `Invalid recipient requirements: ${path}`
        );
        for (const capability of spec.requires)
            requireValue(typeof capability === 'string' && capability.length <= 256 && FEATURE.test(capability), `Invalid recipient capability: ${path}`);
        const result = meta.outputs.find(p => p.id === spec.result);
        requireValue(result && result.type === 'result' && !result.optional && !result.nullable, `Action requires one required result output: ${path}`);
        // The row's `target` column is the recipient input's own identity, not a second declaration
        // of it: same kind, same entity kinds, same resource kind and schema, same handle kind and
        // lifetime. Each row names one recipient, so the column copies no cardinality and is never
        // nullable. A column that disagrees is refused here, at registration, exactly where the
        // runtime refuses it (`RuntimeGraphContracts.RequireResultTarget`).
        const target = result.fields?.[0];
        requireValue(target !== undefined && target.id === 'target', `Action result row starts with its target column: ${path}`);
        requireValue(target.type === spec.target, `Result target column must carry the recipient kind: ${path}.${target.id}`);
        requireValue(target.nullable !== true, `Result target column is one non-null recipient: ${path}.${target.id}`);
        requireValue(
            sameEntityKinds(target.entityKinds, input.entityKinds),
            `Result target column must copy the recipient input's entity kinds: ${path}.${target.id}`
        );
        requireValue(
            target.resourceKind === input.resourceKind && target.schema === input.schema,
            `Result target column must copy the recipient input's resource identity: ${path}.${target.id}`
        );
        requireValue(
            target.handleKind === input.handleKind && target.lifetime === input.lifetime,
            `Result target column must copy the recipient input's handle identity: ${path}.${target.id}`
        );
        if (spec.handle !== undefined) {
            const handle = meta.outputs.find(p => p.id === spec.handle);
            requireValue(handle && handle.type === 'handle', `Persistent effect requires a handle output: ${path}`);
        }
    }
    if (meta.execution === 'pure' || meta.execution === 'query')
        requireValue(![...meta.inputs, ...meta.outputs].some(p => p.type === 'execution'), `Evaluated node cannot drive execution: ${path}`);
    for (const p of meta.parameters) parameter(meta, p, path + '.parameters.' + p.id);
    const groups = meta.portGroups;
    if (groups !== undefined) {
        requireValue(Array.isArray(groups) && groups.length > 0 && groups.length <= 2, `Invalid port groups: ${path}`);
        uniqueIds(groups, path + '.portGroups');
        for (const spec of groups) {
            portGroup(meta, spec, path + '.portGroups.' + spec.id);
            requireValue(groups.filter(other => other.side === spec.side).length === 1, `One variable port group per side: ${path}.portGroups.${spec.id}`);
        }
    }
    // A port typed by a structural parameter hands its concrete type rules to the member it
    // resolves to, so what is checked here is the parameter itself and every member it offers —
    // a port group slot is a typed port exactly like a plain input.
    for (const p of declaredPorts(meta)) {
        if (p.valueTypeParameter !== undefined) portTypeParameter(meta, p, `${path}.ports.${p.id}`);
        if (p.schemaParameter !== undefined) portSchemaParameter(meta, p, `${path}.ports.${p.id}`);
    }
}
/** Kind rules live with the contract so every Registry applies exactly the same ones. */
export function validateCapabilityGraph(kind: CapabilityKind, meta: CapabilityGraphContract, path: string): void {
    validateGraphMetadata(meta, path);
    // `query-authority`: an observation is `pure` only while nothing in it touches the world, and
    // is `query` as soon as one port does. The two halves are checked separately so a mislabelled
    // row reports which way it is wrong rather than failing one generic rule.
    if ((evaluatedCapabilityKinds as readonly string[]).includes(kind)) {
        requireValue(isEvaluatedTier(meta.execution), `query-authority: Query capability must be evaluated, not executed: ${path}`);
        requireValue(readsWorld(meta) === (meta.execution === 'query'), `query-authority: Query capability tier and its world ports disagree: ${path}`);
    }
    // A value read answers about the live world on demand, so it is always a `query` step and never a
    // pure computation: the two evaluated tiers are not interchangeable for it.
    if (kind === 'state') requireValue(meta.execution === 'query', `query-authority: A value read is always a query step: ${path}`);
    if (['trigger', 'action', 'control'].includes(kind))
        requireValue(!isEvaluatedTier(meta.execution), `executable-authority: Executable capability cannot be evaluated: ${path}`);
    // An owner step runs on the holder's machine and answers through its result row; a handle it minted would live
    // on the holder's kernel where the plan that dispatched the step cannot cancel it.
    if (meta.execution === 'owner')
        requireValue(
            !meta.outputs.some(p => p.type === 'handle') && meta.recipients?.handle === undefined,
            `executable-authority: An owner capability cannot declare a handle output: ${path}`
        );
    if (kind === 'trigger') requireValue(!meta.inputs.some(p => p.type === 'execution'), `Trigger cannot have execution input: ${path}`);
    // A fact identity is a fact about the event a trigger publishes, so nothing else may declare one: an
    // action's or a selector's output is not an event another card's gate is booked against.
    requireValue(kind === 'trigger' || meta.factIdentity === undefined, `Only a trigger carries a fact identity: ${path}`);
    requireValue(kind === 'trigger' || meta.subject === undefined, `subject-contract: Only a trigger carries a subject: ${path}`);
    requireValue(kind === 'action' || meta.recipients === undefined, `Recipient contract belongs to an action: ${path}`);
    // Every action, not only the ones that happen to take an entity.
    if (kind === 'action') requireValue(meta.recipients, `Action requires an explicit recipient contract: ${path}`);
}
/** The declared groups drive both authoring controls and port expansion. */
export function normalizePortGroups(meta: CapabilityGraphContract): readonly GraphPortGroup[] {
    return meta.portGroups ?? [];
}
/** Editing-time literal promoted to a runtime input; the value contract is identical. A map object
 *  address is never promoted: it names an object the export resolves, so it stays structural. */
export function promotedPort(p: GraphParameter): GraphPort {
    requireValue(p.type !== 'object-address', `A map object address cannot be promoted to an input: ${p.id}`);
    const type: GraphPortType = p.type === 'recipient-policy' ? 'policy' : p.type;
    const schema = p.type === 'recipient-policy' ? recipientPolicySchema : p.type === 'enum' ? p.set! : undefined;
    return {id: p.id, type, ...(schema ? {schema} : {}), ...(p.unit ? {unit: p.unit} : {}), ...(p.required ? {} : {optional: true})};
}
/** The same resolved ports drive rendering, connection edits, validation and preview. */
export function resolveGraphContract(
    meta: CapabilityGraphContract,
    parameters: Record<string, JsonValue>,
    promotions: readonly string[] = []
): CapabilityGraphContract {
    if ([...meta.inputs, ...meta.outputs].some(port => port.when !== undefined)) {
        const active = (ports: readonly GraphPort[]): GraphPort[] =>
            ports.flatMap(port => {
                if (!port.when) return [port];
                const parameter = meta.parameters.find(row => row.id === port.when!.parameter);
                requireValue(
                    parameter?.type === 'enum' &&
                        parameter.role === 'structural' &&
                        parameter.required === true &&
                        enumMembersOf(parameter).includes(port.when.value),
                    `Invalid port condition: ${port.id}`
                );
                const selected = parameterMember(parameter, parameters, parameter.id, 'port mode');
                const {when, ...resolved} = port;
                return selected === when.value ? [resolved] : [];
            });
        meta = {...meta, inputs: active(meta.inputs), outputs: active(meta.outputs)};
    }
    let result = meta;
    for (const group of meta.portGroups ?? []) {
        const count = meta.parameters.find(p => p.id === group.parameter)!;
        const size = Object.hasOwn(parameters, group.parameter) ? parameters[group.parameter] : group.minimum;
        validateGraphParameters({[group.parameter]: size}, [count], 'port group ' + group.id);
        const side = result[group.side],
            width = group.slots.length,
            start = side.findIndex(p => p.id === (group.basePortIds?.[0] ?? `${group.slots[0].id}_1`));
        const end = start + group.minimum * width,
            extra: GraphPort[] = [];
        for (let i = group.minimum + 1; i <= (size as number); i++) for (const slot of group.slots) extra.push({...slot, id: `${slot.id}_${i}`});
        // A count below the base block keeps only its first tuples.
        const kept = Math.min(end, start + (size as number) * width);
        const ports = [...side.slice(0, kept), ...extra, ...side.slice(end)];
        result = group.side === 'inputs' ? {...result, inputs: ports} : {...result, outputs: ports};
    }
    // Every port typed by a structural parameter is resolved here, including expanded group slots.
    result = resolvePortTypes(result, parameters);
    if (!promotions.length) return result;
    const promoted = new Set(promotions);
    requireValue(promoted.size === promotions.length, 'Duplicate parameter promotion');
    // A promotion naming a parameter the card no longer has adds no port; the graph check names it (`forge.graph.parameter.promotion`).
    for (const id of promoted) {
        const p = result.parameters.find(q => q.id === id);
        requireValue(!p || p.role === 'value', `Parameter is not promotable: ${id}`);
    }
    // Declaration order, not authoring order: the compiled frame must not depend on click order.
    const ports = result.parameters.filter(p => promoted.has(p.id)).map(promotedPort);
    uniqueIds([...result.inputs, ...ports], 'promoted inputs');
    return {...result, inputs: [...result.inputs, ...ports], parameters: result.parameters.filter(p => !promoted.has(p.id))};
}
export function validateGraphParameters(
    values: {[key: string]: JsonValue},
    spec: readonly GraphParameter[],
    path: string,
    promotions: readonly string[] = []
): void {
    const promoted = new Set(promotions);
    for (const id of promoted) {
        const p = spec.find(q => q.id === id);
        requireValue(p && p.role === 'value', `Parameter is not promotable: ${path}.${id}`);
    }
    fields(
        values,
        spec.filter(p => !promoted.has(p.id)).map(p => p.id),
        path
    );
    for (const p of spec) {
        if (promoted.has(p.id)) continue;
        const present = Object.hasOwn(values, p.id),
            value = values[p.id],
            at = path + '.' + p.id;
        requireValue(present || !p.required, `Missing graph parameter: ${at}`);
        if (!present) continue;
        if (p.type === 'number' || p.type === 'integer') {
            requireValue(isFiniteNumber(value), `Invalid numeric parameter: ${at}`);
            if (p.type === 'integer') requireValue(Number.isSafeInteger(value), `Invalid integer parameter: ${at}`);
            requireValue((p.minimum === undefined || value >= p.minimum) && (p.maximum === undefined || value <= p.maximum), `Parameter outside bounds: ${at}`);
        } else if (p.type === 'vector3')
            requireValue(Array.isArray(value) && value.length === 3 && value.every(v => isFiniteNumber(v)), `Invalid vector: ${at}`);
        else if (p.type === 'enum') requireValue(typeof value === 'string' && enumMembersOf(p).includes(value), `Invalid enum value: ${at}`);
        else if (p.type === 'recipient-policy') validateRecipientPolicy(value);
        // A structural resource names a provider-owned definition independently of the plan mount.
        else if (p.type === 'resource') requireValue(typeof value === 'string' && value.trim().length > 0, `Invalid resource reference: ${at}`);
        // A map object address is a compile-time constant naming an object the map editor placed
        // (rule 143.10). The written text is the one canonical spelling the runtime's own address
        // record parses, so a name, a display label or an id from another editor is refused here
        // rather than compiled into a plan that would mount on nothing. Whether the level actually
        // holds that object is checked at export, against the level's own bindings.
        else if (p.type === 'object-address') {
            const parsed = typeof value === 'string' ? parseMapObjectAddress(value) : null;
            requireValue(parsed, `Invalid map object address: ${at}`);
            requireValue(formatMapObjectAddress(parsed) === value, `Map object address is not canonical: ${at}`);
        } else
            requireValue(
                typeof value === p.type || (p.type === 'string' && ['text', 'template'].includes(p.id) && isTextResource(value)),
                `Invalid parameter type: ${at}`
            );
    }
}
/** What an edge delivers into an input: a value of the output's contract, movable by one widening
 *  step. `integer` widens to `number` (a count is a number; a number is never a count), a present
 *  single value may fill a set as its only member, and a unit travels only where the two sides agree
 *  or where the consuming side declares none. Enum sets, resource kinds, handle kinds and lifetimes
 *  are identities: a widened one would silently retarget a step at another object. */
function assignableGraphPort(out: GraphPort, into: GraphPort): boolean {
    if (out.type !== into.type && !(out.type === 'integer' && into.type === 'number')) return false;
    if (isCommonResultPort(into)) {
        if (
            isCommonResultPort(out) ||
            !out.schema ||
            portCardinality(out) !== 'one' ||
            portCardinality(into) !== 'one' ||
            into.fields !== undefined ||
            into.codes !== undefined ||
            into.nullable ||
            into.optional
        )
            return false;
        try {
            validateResultFields(out, 'result source');
        } catch {
            return false;
        }
        return true;
    }
    if (out.schema !== into.schema) return false;
    if (out.resourceKind !== into.resourceKind || out.handleKind !== into.handleKind || out.lifetime !== into.lifetime) return false;
    // Kinds narrow into kinds: every kind the output may carry has to be one the input accepts — the
    // same kind, or a subkind whose parent it accepts. An input with no declaration accepts them all,
    // which is what keeps the generic ports — a selector's target, a comparison's operand, a
    // `for_each` item — wired to every source. An unspecified output is any known entity, not proof
    // of the consumer's subtype.
    if (
        out.type === 'entity' &&
        into.entityKinds !== undefined &&
        !(out.entityKinds ?? graphEntityKinds).every(kind => graphEntityKindAccepted(kind, into.entityKinds!))
    )
        return false;
    if (out.unit !== undefined && into.unit !== undefined && out.unit !== into.unit) return false;
    if (out.type === 'execution' || out.type === 'event' || out.type === 'result') return portCardinality(out) === portCardinality(into);
    const outWidth = portCardinality(out),
        intoWidth = portCardinality(into);
    if (outWidth === 'one' && intoWidth === 'many') return !out.nullable;
    return outWidth === intoWidth;
}
/**
 * The one connection rule every surface shares: the editor's line, the document edit, the graph
 * validators, the template check and the compiler all ask this.
 *
 * `present` says the read is a guarded one (rule 142.3, `presentGuardedRead`): the `value` a
 * when-present step forwards, read inside that same step's `present` region, is known to be there,
 * so it may go into a required input — and, being there, it fills a set as its only member just as
 * a non-empty single value does. Every other possibly missing source stays strict wherever it is
 * read, which is what keeps it from reaching a required input without its own test.
 */
export function assignableGraphPorts(output: GraphPort, input: GraphPort, present = false): boolean {
    const missing = output.nullable === true || output.optional === true;
    if (missing && !present && input.nullable !== true) return false;
    return assignableGraphPort(missing && present ? {...output, nullable: false, optional: false} : output, input);
}
/** The eight value dimensions one port declares, in the order a refusal names them. `cardinality`
 *  is read through `portCardinality`, because an absent cardinality means one; `entityKinds` is a
 *  set, so a refusal prints it as its own member list rather than as one stringified value. */
export const portDimensions = ['type', 'cardinality', 'schema', 'unit', 'resourceKind', 'handleKind', 'lifetime', 'entityKinds'] as const;
/** Entity, resource, handle, event and result values exist only at run time, so only these can be typed in. */
const literalPortTypes = ['boolean', 'integer', 'number', 'string', 'enum', 'vector3', 'policy'] as const;
/** A literal fills the port it is written on: the single-value form of a literal type, or — on a
 *  collection of one — an array of those values. `entity` and `handle` keep their runtime identity
 *  even in a collection, so a collection of either is filled by a wire, never by a literal. */
export function portAcceptsLiteral(p: GraphPort): boolean {
    // A single resource is filled by its own reference field; a list of them is a list of those references.
    if (p.type === 'resource') return portCardinality(p) === 'many';
    if (!(literalPortTypes as readonly string[]).includes(p.type)) return false;
    return portCardinality(p) === 'one' || (forgeEngineManyPortTypes as readonly string[]).includes(p.type);
}
/** One compiled resource reference: `{id, revision}`, the document naming the instance by its own
 *  id and the revision it was authored against. A resource PORT takes a literal because a reference
 *  to an author-defined block (a wave, an objective, an audio clip, an area field) is data the plan
 *  may compile; the port's own `resourceKind` is what the reference is resolved through at load, so
 *  the literal carries no kind of its own. A resource that only exists at run time (a zone a query
 *  resolved) arrives through the port that produced it instead — one of the two sources, never both. */
function validateResourceLiteral(value: JsonValue, path: string): void {
    requireValue(isRecord(value), `Invalid resource reference: ${path}`);
    const row = value as {[key: string]: JsonValue};
    requireValue(
        Object.keys(row).length === 2 && Object.hasOwn(row, 'id') && Object.hasOwn(row, 'revision'),
        `Resource reference must be {id, revision}: ${path}`
    );
    requireValue(typeof row.id === 'string' && row.id.trim().length > 0, `Invalid resource reference id: ${path}`);
    requireValue(typeof row.revision === 'string' && row.revision.trim().length > 0, `Invalid resource reference revision: ${path}`);
}
/** The compiled spelling of one resource parameter in a frame's constant pool: the kind the row declares
 *  written beside the id the author named — the same two fields a frame's own resource value carries. A
 *  resource PORT literal stays the document's `{id, revision}` form, which the loader resolves through the
 *  kind's owner; the two spellings are never interchangeable. */
function compileResourceParameter(p: GraphParameter, value: JsonValue, path: string): JsonValue {
    requireValue(p.resourceKind !== undefined, `A resource reference names the kind it addresses: ${path}`);
    requireValue(typeof value === 'string' && value.trim().length > 0, `Invalid resource reference: ${path}`);
    return {resourceKind: p.resourceKind, resourceId: value};
}
/** Inverse of `compileResourceParameter`, for reading a plan's constant frame back into an authored graph. */
export function readResourceParameter(p: GraphParameter, value: JsonValue, path: string): string {
    requireValue(isRecord(value), `Invalid compiled resource reference: ${path}`);
    const row = value as {[key: string]: JsonValue};
    requireValue(
        Object.keys(row).length === 2 && row.resourceKind === p.resourceKind && typeof row.resourceId === 'string' && row.resourceId.trim().length > 0,
        `Compiled resource reference must be {resourceKind, resourceId}: ${path}`
    );
    return row.resourceId as string;
}
/** The members a literal on an enum input may take: the port's shared set, with the one rule a
 *  resolved contract adds. A comparison whose operands resolved to option values or flags only answers
 *  equal or not equal, so its operator offers those two; the runtime refuses the ordering operators there. */
export function portLiteralMembers(p: GraphPort, meta?: Pick<CapabilityGraphContract, 'inputs'>): readonly string[] {
    const members = enumSet(p.schema!) ?? [];
    const optionOperands =
        p.schema === 'compare_operator' && meta?.inputs.some(q => q.valueTypeParameter !== undefined && (q.type === 'enum' || q.type === 'boolean')) === true;
    return optionOperands ? members.filter(member => member === 'eq' || member === 'ne') : members;
}
export type GraphLiteralShape = 'author' | 'runtime';
export function validatePortLiteral(
    value: JsonValue,
    p: GraphPort,
    path: string,
    meta?: Pick<CapabilityGraphContract, 'inputs'>,
    shape: GraphLiteralShape = 'author'
): void {
    if (p.type === 'resource' && portCardinality(p) === 'one') {
        if (p.resourceKind === 'audio') {
            if (shape === 'author') validateAuthorAudioReference(value, path);
            else {
                validateResourceLiteral(value, path);
                try {
                    validateResourceReference(value);
                } catch (error) {
                    throw Error(errorMessage(error) + ': ' + path);
                }
            }
        } else {
            validateResourceLiteral(value, path);
            if (p.resourceKind === 'ability') {
                const row = value as {id: JsonValue; revision: JsonValue};
                requireValue(typeof row.id === 'string' && parseEnemyAbilityResourceId(row.id) !== null, `Invalid enemy ability resource id: ${path}`);
                requireValue(typeof row.revision === 'string' && resourceHash.test(row.revision), `Invalid enemy ability resource revision: ${path}`);
            }
        }
        return;
    }
    requireValue(portAcceptsLiteral(p), `Input cannot take a literal: ${path}`);
    // A collection is the same value repeated: every element obeys the single-value rule below, and
    // the loader's own element cap is enforced here so a plan it would refuse is never compiled.
    if (portCardinality(p) === 'many') {
        requireValue(Array.isArray(value) && value.length <= forgeEngineSetWidth, `Invalid collection input: ${path}`);
        for (let index = 0; index < value.length; index++) validatePortLiteral(value[index], {...p, cardinality: 'one'}, `${path}[${index}]`, meta, shape);
        return;
    }
    if (p.type === 'number' || p.type === 'integer') {
        requireValue(isFiniteNumber(value), `Invalid numeric input: ${path}`);
        if (p.type === 'integer') requireValue(Number.isSafeInteger(value), `Invalid integer input: ${path}`);
        if (p.minimum !== undefined) requireValue(value >= p.minimum, `Input below minimum ${p.minimum}: ${path}`);
        if (p.maximum !== undefined) requireValue(value <= p.maximum, `Input above maximum ${p.maximum}: ${path}`);
    } else if (p.type === 'vector3') {
        requireValue(Array.isArray(value) && value.length === 3 && value.every(v => isFiniteNumber(v)), `Invalid vector input: ${path}`);
        // A 0–1 vector (a colour) holds every component inside the unit range, as the game reads it.
        if (p.unit === 'ratio_0_1')
            requireValue(
                value.every(v => (v as number) >= 0 && (v as number) <= 1),
                `Input outside 0–1: ${path}`
            );
    } else if (p.type === 'enum') {
        const members = portLiteralMembers(p, meta);
        requireValue(typeof value === 'string' && members.includes(value), `Invalid enum input: ${path}`);
    } else if (p.type === 'policy') validateRecipientPolicy(value);
    else requireValue(typeof value === p.type || (p.type === 'string' && isTextResource(value)), `Invalid input type: ${path}`);
}
/** Compile-time member index; the runtime never sees the member string. */
export function enumMemberIndex(set: string, member: string): number {
    const members = enumSet(set);
    requireValue(members, `Unknown enum set: ${set}`);
    const index = members.indexOf(member);
    requireValue(index >= 0, `Unknown enum member: ${set}.${member}`);
    return index;
}
/** Inverse of enumMemberIndex, for reading a compiled plan back into an authored graph. */
export function enumMemberAt(set: string, index: number): string {
    const members = enumSet(set);
    requireValue(members, `Unknown enum set: ${set}`);
    requireValue(Number.isSafeInteger(index) && index >= 0 && index < members.length, `Enum member index out of range: ${set}[${index}]`);
    return members[index];
}
function valueSetIndex(p: GraphPort): number {
    if (p.type === 'enum') return Object.keys(graphEnumSets).indexOf(p.schema!);
    if (p.type === 'resource') return graphResourceKinds.indexOf(p.resourceKind!);
    if (p.type === 'handle') return graphHandleKinds.indexOf(p.handleKind!);
    return -1;
}
/** Compile-time expansion: variable ports resolved, every identity a dense index. */
export function compiledNodeLayout(
    meta: CapabilityGraphContract,
    parameters: Record<string, JsonValue>,
    promotions: readonly string[] = []
): CompiledNodeLayout {
    const resolved = resolveGraphContract(meta, parameters, promotions),
        promoted = new Set(promotions);
    const slot = (p: GraphPort, index: number): CompiledPortSlot => ({
        index,
        type: graphPortTypes.indexOf(p.type),
        cardinality: graphCardinalities.indexOf(portCardinality(p)),
        valueSet: valueSetIndex(p),
        lifetime: p.lifetime === undefined ? -1 : handleLifetimes.indexOf(p.lifetime),
        optional: p.optional === true,
        nullable: p.nullable === true
    });
    // Only parameters that resolve port types/schemas need a materialized default. An optional
    // choice such as an audio preset remains absent; choosing its first member is a real value.
    const shapeParameters = new Set(
        declaredPorts(meta).flatMap(port => [port.valueTypeParameter, port.schemaParameter].filter((id): id is string => id !== undefined))
    );
    const memberIndexOf = (p: GraphParameter, value: JsonValue): number => {
        const index = enumMembersOf(p).indexOf(value as string);
        requireValue(index >= 0, `Unknown enum member: ${p.id}.${String(value)}`);
        return index;
    };
    const constant = (p: GraphParameter): JsonValue => {
        const value = Object.hasOwn(parameters, p.id)
            ? parameters[p.id]
            : p.type === 'enum' && !p.required && shapeParameters.has(p.id)
              ? enumMembersOf(p)[0]
              : undefined;
        if (value === undefined || value === null) return null;
        if (p.type === 'enum') return memberIndexOf(p, value);
        if (p.type === 'resource') return compileResourceParameter(p, value, p.id);
        return p.type === 'string' ? lowerTextResource(value) : value;
    };
    const constants = meta.parameters.map(p => (!promoted.has(p.id) && (Object.hasOwn(parameters, p.id) || p.required !== true) ? constant(p) : null));
    const indices = meta.parameters.flatMap((p, index) => (promoted.has(p.id) ? [index] : []));
    return {inputs: resolved.inputs.map(slot), outputs: resolved.outputs.map(slot), constants, promoted: indices};
}
/** Status is derived from real registrations. A definition never asserts its own. */
export function deriveCapabilityStatus(bindings: readonly BindingDefinition[]): CapabilityStatus {
    if (bindings.some(binding => binding.status === 'implemented')) return 'bound-implemented';
    return bindings.length > 0 ? 'bound-planned' : 'contract-only';
}
/** Contract-only and planned nodes stay authorable and savable, never exportable. */
export function capabilityStatusIsExportable(status: CapabilityStatus): boolean {
    return status === 'bound-implemented';
}
/** The withhold reason in the language the reader is using; both sentences are contract data. */
export function unavailableReason(unavailable: CapabilityUnavailable): string {
    return ({zh: unavailable.reasonZh, en: unavailable.reasonEn} as Record<string, string>)[getLanguage()] ?? unavailable.reasonEn;
}
/** What an author reads instead of a bare status: the row's own reason key and sentence, plus how
 *  the editor already names the capabilities that replace it. */
export interface CapabilityRefusal {
    key: string;
    reason: string;
    alternatives: readonly string[];
}
/** Builds the refusal from a row's contract. `name` resolves an alternative through whatever names
 *  the caller's registry already holds, so this module never keeps a second name table. */
export function capabilityRefusal(unavailable: CapabilityUnavailable | undefined, name: (id: string) => string): CapabilityRefusal | undefined {
    return unavailable && {key: unavailable.key, reason: unavailableReason(unavailable), alternatives: (unavailable.alternatives ?? []).map(name)};
}
/** A row with a withhold reason refuses with that reason and its alternatives; a row without one
 *  keeps the plain status message. Both refuse, so an unregistered row is never exported. */
export function assertExportableCapability(status: CapabilityStatus, path: string, refusal?: CapabilityRefusal): void {
    if (capabilityStatusIsExportable(status)) return;
    if (!refusal) throw new Error(`Capability has no implemented binding: ${path} (${status})`);
    throw new Error(
        t(refusal.alternatives.length ? 'logic.exportRefusedWithheldAlternatives' : 'logic.exportRefusedWithheld', {
            path,
            key: refusal.key,
            reason: refusal.reason,
            alternatives: refusal.alternatives.join(', ')
        })
    );
}
