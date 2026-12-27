import type {ForgeEngineLimits, forgeEngineApiVersion, ForgePlanAttachmentKind, ResourceDomain} from './generated/wire.ts';
import type {ForgeRegistrySeed, GraphCostItem, GraphEffect, GraphGate, JsonValue} from './contracts.ts';
import {formatVersion} from './forge-version.ts';

/** Versioned offline wire contract. A manifest describes code, not game approval. */
export interface ForgeEngineIdentity {
    id: string;
    version: string;
    apiVersion: typeof forgeEngineApiVersion;
    gameBuild: string;
}
/** What a plan records of the runtime (contract 1.4): the Forge major it was compiled for and the minor of the build it
 *  was compiled against, which is the conservative lower bound it needs. Never an exact version, API string or game build. */
export interface ForgePlanRuntime {
    id: string;
    major: number;
    minMinor: number;
}
export interface ForgeEngineBudget {
    maxEventsPerTick: number;
    maxCommandsPerTick: number;
    maxQueuedEvents: number;
    maxCausalDepth: number;
}
export interface ForgeEngineBindingSupport {
    bindingId: string;
    verification: 'implementation-only' | 'game-verified';
    requiredPermissions: readonly string[];
}
/** One Forge block field and the provider whose own profile appliers write it, from the merging of the
 *  packages' declarations. A field id has exactly one owner; existence in `catalog/authoring/object-fields.json` and
 *  the block's `forge.` prefix are the release-set check's business, not this wire shape's. */
export interface ForgeEngineDefinitionField {
    fieldId: string;
    providerId: string;
}
export interface ForgeEngineManifest {
    schemaVersion: typeof formatVersion;
    runtime: ForgeEngineIdentity;
    /** Emitted from actual module registrations; never the research catalog. */
    registry: ForgeRegistrySeed;
    /** The Forge block fields the registered appliers write, ordinal by field id. The key is additive: a
     *  manifest without it declares no field, which is the same fact as an empty table — the release set's
     *  own manifest must carry it, and `Tools/Forge/validate-forge-release.ts` checks that it does. */
    definitionFields?: readonly ForgeEngineDefinitionField[];
    bindingSupport: readonly ForgeEngineBindingSupport[];
    /** The action bindings whose module registered a restore callback, ordinal: only these keep a lasting effect,
     *  any other host action's effect must repeat on an interval. Additive like `definitionFields`. */
    effectRestores?: readonly string[];
    limits: ForgeEngineLimits;
}
/** A step is one of four shapes. `action`/`control` execute; `pure` and `query`
 *  only evaluate on demand, and `query` is the one that may read the live world. */
export const forgeEngineNodeKinds = ['action', 'control', 'pure', 'query'] as const;
export type ForgeEngineNodeKind = (typeof forgeEngineNodeKinds)[number];
/** Every end is a dense frame index; the runtime never resolves a port name.
 *  J-003: a slot is filled from a trigger event output, a typed literal, or another earlier
 *  step's output frame in the same entrypoint — never more than one of the three. */
export type ForgeEngineInputBinding =
    | {slot: number; fromEventSlot: number}
    | {slot: number; value: JsonValue}
    | {slot: number; fromStepSlot: {step: number; port: number}};
export interface ForgeEngineStep {
    /** Together with resource and event epochs, identifies the author object.
     *  Diagnostics only: dispatch uses binding/layout indices, never this string. */
    nodeId: string;
    nodeKind: ForgeEngineNodeKind;
    /** Index into ForgeEnginePlan.bindings, resolved at compile time. */
    binding: number;
    /** The block's parameters in declaration order; positional, never keyed. null is unset or promoted. */
    constants: readonly JsonValue[];
    /** Declaration indices of the promoted parameters, strictly increasing. Their input slots follow the
     *  block's own inputs in this order. */
    promoted: readonly number[];
    inputs: readonly ForgeEngineInputBinding[];
    /** One entry per declared execution output port, in declaration order. Each entry is a
     *  step index in this same entrypoint, or null when that path ends here. `pure` and `query`
     *  steps never drive execution, so their successors are always the empty array. */
    successors: readonly (number | null)[];
    /** An action step's duration options, as the card wrote them; absent where it asked for none. */
    effect?: GraphEffect;
    /** An action step's own cost group, as the card wrote it: the policy the loader requires and the
     *  list it pays, in declaration order. Both are absent where the card declares no cost. */
    cost_policy?: 'none' | 'require';
    cost?: readonly GraphCostItem[];
}
/** One mount target of a plan: what the behaviour hangs on. `level` is the whole world and is
 *  matched by the kernel itself; `map-object` is the one kind addressed by (category, address);
 *  `gear-block`/`enemy-type` name an official block or enemy type and match every instance.
 *  `player` is every player of one level (`reference` is the same level identity a `level` mount
 *  carries): the player an event names through `port` becomes the running instance's own subject,
 *  so per-player counters and variables belong to that player. */
export interface ForgePlanAttachment {
    kind: ForgePlanAttachmentKind;
    /** The map-object category (`Door`, `Terminal`, …); absent for every other kind. */
    category?: string;
    reference: string;
    /** Only on `player`, where it is required: the trigger output that is the player the event is
     *  about (the behaviour document's `layout.host.port`). A revive names two players — `player`
     *  revived, `rescuer` reviving — so the mount says which one the behaviour runs as. */
    port?: string;
    /** Object mounts are constrained by the canonical level matcher before subject matching. */
    level?: string;
}
export interface ForgeEngineEntrypoint {
    nodeId: string;
    binding: number;
    constants: readonly JsonValue[];
    promoted: readonly number[];
    /** Index into `steps` of the step the trigger's `next` execution output reaches. */
    start: number;
    steps: readonly ForgeEngineStep[];
    /** The trigger card's unified options, with the scope the compiler defaults by card kind; absent where it named none. */
    gate?: GraphGate;
}
export interface ForgeEnginePlan {
    /** 4 is the step-graph plan: nodeKind-typed steps (`action`/`control`/`pure`/`query`),
     *  explicit forward successors whose every execution output — `pulse` and `body` included —
     *  is an ordinary entry, and on-demand evaluation of any earlier step's output. */
    schemaVersion: typeof formatVersion;
    kind: 'forge-engine-plan';
    planId: string;
    resource: {id: string; revision: string};
    runtime: ForgePlanRuntime;
    domain: ResourceDomain;
    /** SHA-256 (lowercase hex) of the port layout this plan's nodes resolve to, in plan order: for every
     *  entrypoint its trigger and then each step, the block id, the canonical input layout and the canonical
     *  output layout, each followed by one line feed (`forgeEngineLayoutBytes`). The loader derives the same
     *  bytes from its own registrations and refuses the whole plan when the hashes differ. */
    layoutHash: string;
    /** Required, non-empty and sorted by (kind, category, reference): a plan that hangs on
     *  nothing can only be a mistake, and one plan has one spelling of its mount list. The
     *  mount targets belong to the plan as a whole — every entrypoint runs for all of them —
     *  and never take part in `planId`. */
    attachments: readonly ForgePlanAttachment[];
    permissions: readonly string[];
    dependencies: readonly string[];
    limits: ForgeEngineBudget;
    /** The binding ids the plan's nodes use, ordinal; a node names its binding by index into this list.
     *  Everything else about a binding comes from the runtime's own registration. */
    bindings: readonly string[];
    entrypoints: readonly ForgeEngineEntrypoint[];
    /** The declaration table the kernel's store is built from. A declaration is a header row,
     *  never a step: `variables[]` holds one scoped variable per row, a door, terminal or running
     *  wave kept for the whole level included. It is ordinal by name, and a plan that declares
     *  none omits it. */
    variables?: readonly ForgePlanVariableRow[];
}
/** One declared variable: the name a step reads it by, the scope kind it lives in, the declared
 *  type's header spelling (`number`/`flag`/`text`/`entity`/`handle`, or `resource:<kind>` for a
 *  chosen enemy, weapon or tool) and the value a fresh entry gets. The runtime validates `initial`
 *  against `type` at load; a resource variable's `initial` is null or the document's `{id, revision}`. */
export interface ForgePlanVariableRow {
    id: string;
    scope: 'level' | 'player' | 'weapon' | 'object' | 'enemy' | 'module';
    type: string;
    initial: JsonValue;
}
export interface ForgeEngineCompileOptions {
    planId: string;
    resource: {id: string; revision: string};
    limits: ForgeEngineBudget;
    /** Supplied by the caller that knows where the behaviour hangs; never inferred from the graph. */
    attachments: readonly ForgePlanAttachment[];
    /** Authoring bindings to registered level declarations, never serialized into the plan ABI. */
    levelVariables?: readonly ForgeEngineLevelVariableBinding[];
}
/** The synchronous compiler consumes only a pre-resolved registered address. */
export interface ForgeEngineLevelVariableBinding {
    node: string;
    key: string;
    type: string;
    initial: JsonValue;
}
/** The consumer's authorized declaration reference, retained outside the runtime plan. */
export interface ForgeLevelVariableBinding {
    node: string;
    package: string;
    level: string;
    id: string;
    type: string;
    initial: JsonValue;
}
export interface ForgeEngineEventEnumFilter {
    port: string;
    member: number;
}
/** What one entrypoint adds to the command bound of the events it can claim: the dispatchable steps (everything
 *  except `pure` and `query`, the definition the loader uses) of one trigger, with every filter applied before
 *  dispatch. `message` is the custom-message subscription; `resourceScope` and `enumFilters` are mutually
 *  exclusive event values; `address` is one map object the trigger is scoped to; and `scopesPerEvent` is how many
 *  distinct object addresses one event can carry (one per entity output port, `Number.MAX_SAFE_INTEGER` for a list
 *  port: JSON-safe, unlike Infinity). */
export interface ForgeEngineEventBound {
    binding: string;
    capability: string;
    message?: string;
    resourceScope?: string;
    enumFilters?: readonly ForgeEngineEventEnumFilter[];
    address?: string;
    scopesPerEvent: number;
    steps: number;
}
export interface CompiledForgeEnginePlan {
    kind: 'compiled-runtime-plan';
    plan: ForgeEnginePlan;
    semanticJson: string;
    /** Each selected binding retains its actual validation limit. */
    bindingSupport: readonly ForgeEngineBindingSupport[];
    /** One row per entrypoint; the plan's own command check and the Rundown export check both sum these. */
    eventBounds: readonly ForgeEngineEventBound[];
}

/** The most commands one event can dispatch across `bounds` (the entrypoints of any number of plans). Resource
 *  identities and structural enum members are single event values, so incompatible entries never add. For each
 *  compatible group every unaddressed entry runs, while addressed entries contribute only the largest address
 *  groups one event can carry. This is also the loader's admission rule. */
export function forgeEventCommandBounds(bounds: readonly ForgeEngineEventBound[]): {binding: string; capability: string; message?: string; steps: number}[] {
    const addressBound = (rows: readonly ForgeEngineEventBound[], scopesPerEvent: number): number => {
        let unscoped = 0;
        const scoped = new Map<string, number>();
        for (const row of rows) {
            if (row.address === undefined) unscoped += row.steps;
            else scoped.set(row.address, (scoped.get(row.address) ?? 0) + row.steps);
        }
        return (
            unscoped +
            [...scoped.values()]
                .sort((a, b) => b - a)
                .slice(0, scopesPerEvent)
                .reduce((sum, steps) => sum + steps, 0)
        );
    };
    const resourceKey = '\u0000resource';
    const filterValue = (row: ForgeEngineEventBound, key: string): string | number | undefined =>
        key === resourceKey ? row.resourceScope : row.enumFilters?.find(filter => filter.port === key)?.member;
    const compatibleBound = (rows: readonly ForgeEngineEventBound[], scopesPerEvent: number): number => {
        const values = new Map<string, Set<string | number>>();
        const add = (key: string, value: string | number): void => {
            let members = values.get(key);
            if (!members) values.set(key, (members = new Set()));
            members.add(value);
        };
        for (const row of rows) {
            if (row.resourceScope !== undefined) add(resourceKey, row.resourceScope);
            for (const filter of row.enumFilters ?? []) add(filter.port, filter.member);
        }
        const split = [...values].find(([, members]) => members.size > 1);
        if (!split) return addressBound(rows, scopesPerEvent);
        const [key, members] = split;
        return Math.max(
            ...[...members].map(member =>
                compatibleBound(
                    rows.filter(row => {
                        const value = filterValue(row, key);
                        return value === undefined || value === member;
                    }),
                    scopesPerEvent
                )
            )
        );
    };
    const buckets = new Map<string, {binding: string; capability: string; message?: string; scopesPerEvent: number; rows: ForgeEngineEventBound[]}>();
    for (const bound of bounds) {
        const key = `${bound.binding}\u0000${bound.message ?? ''}`;
        let bucket = buckets.get(key);
        if (!bucket)
            buckets.set(
                key,
                (bucket = {
                    binding: bound.binding,
                    capability: bound.capability,
                    ...(bound.message === undefined ? {} : {message: bound.message}),
                    scopesPerEvent: bound.scopesPerEvent,
                    rows: []
                })
            );
        bucket.scopesPerEvent = Math.max(bucket.scopesPerEvent, bound.scopesPerEvent);
        bucket.rows.push(bound);
    }
    return [...buckets.values()].map(bucket => ({
        binding: bucket.binding,
        capability: bucket.capability,
        ...(bucket.message === undefined ? {} : {message: bucket.message}),
        steps: compatibleBound(bucket.rows, bucket.scopesPerEvent)
    }));
}
