import type {GraphEntityKind} from './generated/wire.ts';
import {capabilityAcceptsBindingRole} from './contracts.ts';
import type {BindingDefinition, CapabilityDefinition, CapabilityGraphContract, ForgeGraphEdge} from './contracts.ts';
import type {ForgeRegistry} from './registry.ts';
import {t} from '../shared/i18n/i18n.ts';

/** One card's module support: the binding a node records, or why no binding could be chosen. Two
 *  facts stay apart, because they refuse differently — a capability no release registers is the
 *  editor's "not implemented yet" state, while a capability several modules register but this step
 *  does not decide between is a choice the author still has to make. */
interface AuthoringBindingChoice {
    /** The binding a node records. Empty in both refused cases; `refusal` tells them apart. */
    bindingId: string;
    /** Why nothing was recorded although the release set does implement the capability, in the author's language with what to do. Empty otherwise. */
    refusal: string;
}

/** The bindings that can run one capability at the tier the capability itself declares. The rule
 *  lives in `capabilityAcceptsBindingRole`; this names the set every caller asks about, so "which
 *  module can run this card" is read once instead of restated per editor surface. */
export function usableBindings(registry: ForgeRegistry, capability: CapabilityDefinition): BindingDefinition[] {
    const graph = capability.graph;
    if (!graph) return [];
    return registry.listBindings(capability.id).filter(binding => capabilityAcceptsBindingRole(capability.kind, graph.execution, binding.role));
}

/** The entity kinds the capability's own recipient port declares. A card the author has not wired
 *  yet has only its contract to go on, and a port that declares no kinds accepts every kind: this
 *  answers "not determined" for every card that does not itself name the receivers it acts on. */
export function declaredReceiverKinds(graph: CapabilityGraphContract | undefined): readonly GraphEntityKind[] | undefined {
    if (!graph) return undefined;
    const port = graph.recipients?.input;
    return port === undefined ? undefined : graph.inputs.find(input => input.id === port)?.entityKinds;
}

/** The entity kinds one node's recipient port really carries, resolved from the graph the node is
 *  already wired into: the single driver's own output kinds. `contracts` is the document's resolved
 *  contract table, so a kind forwarded through glue (`entityKindsFrom`) arrives here already bound.
 *  A port with no single driver, or one whose driver declares no kinds, is not determined — the same
 *  answer the graph's own wiring gives a reader, never a widened guess. */
export function wiredReceiverKinds(
    edges: readonly ForgeGraphEdge[],
    contracts: ReadonlyMap<string, CapabilityGraphContract>,
    graph: CapabilityGraphContract | undefined,
    nodeId: string
): readonly GraphEntityKind[] | undefined {
    const port = graph?.recipients?.input;
    if (port === undefined) return undefined;
    const drivers = edges.filter(edge => edge.to.node === nodeId && edge.to.port === port);
    if (drivers.length !== 1) return undefined;
    const driver = contracts.get(drivers[0].from.node)?.outputs.find(output => output.id === drivers[0].from.port);
    return driver?.type === 'entity' ? driver.entityKinds : undefined;
}

/** The providers that own one entity kind: the modules whose binding implements the selector that
 *  yields exactly this kind without being handed any entity. That enumeration path is the one a
 *  module registers for the references it owns — `Mods/ForgeEngine/DEVELOPERS.md` calls
 *  `forge.selector.target.players` 「`gtfo.player` 唯一的列举路径」 — and a step about receivers can
 *  only run where their references were resolved, which is what decides between the several modules
 *  that implement one canonical capability. Every owner is returned, so a kind two modules claim is
 *  refused rather than guessed. */
function entityKindOwners(registry: ForgeRegistry, kind: GraphEntityKind): ReadonlySet<string> {
    const owners = new Set<string>();
    for (const capability of registry.listCapabilities()) {
        const graph = capability.graph;
        if (capability.kind !== 'selector' || !graph) continue;
        if (graph.inputs.some(input => input.type === 'entity')) continue;
        if (!graph.outputs.some(output => output.type === 'entity' && output.entityKinds?.length === 1 && output.entityKinds[0] === kind)) continue;
        for (const binding of registry.listBindings(capability.id)) owners.add(binding.providerId);
    }
    return owners;
}

/** Which module runs one card, from the bindings {@link usableBindings} already named. A capability
 *  one module implements is that module, whatever the step receives; a capability several modules
 *  implement is decided by the entity kind of the step's receivers — the kind its own recipient port
 *  carries — and never by release order. Where that kind does not decide, nothing is pinned and the
 *  refusal says what is missing: an unpinned node is refused by name at the export gate and the
 *  author picks the module, while a silently wrong pin runs the step in a module that cannot resolve
 *  those receivers. */
export function chooseAuthoringBinding(
    registry: ForgeRegistry,
    capability: CapabilityDefinition,
    usable: readonly BindingDefinition[],
    receiverKinds: readonly GraphEntityKind[] | undefined
): AuthoringBindingChoice {
    if (usable.length < 2) return {bindingId: usable[0]?.id ?? '', refusal: ''};
    const kinds = [...new Set(receiverKinds ?? [])].sort();
    const port = capability.graph?.recipients?.input;
    const why = (key: string, kindsShown?: readonly GraphEntityKind[]) => ({
        bindingId: '',
        refusal: t('logic.cardcheck.binding.' + key, {...splitAdvice(), kinds: kindsShown ? entityKindsText(kindsShown) : ''})
    });
    if (!kinds.length) return why(port === undefined ? 'pickYourself' : 'undetermined');
    if (kinds.length > 1) return why('severalKinds', kinds);
    const owners = entityKindOwners(registry, kinds[0]);
    const matches = usable.filter(binding => owners.has(binding.providerId));
    if (matches.length === 1) return {bindingId: matches[0].id, refusal: ''};
    return why(matches.length > 1 ? 'severalMods' : 'noMod', kinds);
}

const namedEntityKinds = new Set([
    'gtfo.player',
    'gtfo.enemy',
    'gtfo.equipment',
    'gtfo.map_object',
    'gtfo.map_object.door',
    'gtfo.map_object.terminal',
    'gtfo.map_object.generator',
    'gtfo.map_object.trigger_zone',
    'gtfo.level_object',
    'gtfo.level_object.container',
    'gtfo.zone',
    'gtfo.level'
]);
/** A set of entity kinds in the author's words ("players, enemies"); no kinds is "objects whose kind is not determined". The one wording the wire hints and the card check share. */
export const entityKindsText = (kinds: readonly GraphEntityKind[] | undefined): string =>
    kinds?.length
        ? [...new Set(kinds.map(kind => t('logic.wiring.kind.' + (namedEntityKinds.has(kind) ? kind : 'other'))))].join(t('logic.wiring.kindSeparator'))
        : t('logic.wiring.unknownKind');
/** The names the "split a mixed target with the filter card" advice points at, read from the card's and the option's own copy. */
const splitAdvice = () => ({
    filter: t('logic.node.forge.selector.target.filter.name'),
    kind: t('logic.parameter.kind'),
    player: t('logic.option.kind.player'),
    enemy: t('logic.option.kind.enemy')
});
