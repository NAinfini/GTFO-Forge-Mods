import type {ResourceDomain} from '../../forge/generated/wire.ts';
import {isEvaluatedTier, type CapabilityDefinition, type CapabilityStatus} from '../../forge/contracts.ts';
import {chooseAuthoringBinding, declaredReceiverKinds, usableBindings} from '../../forge/binding-selection.ts';
import type {GraphDocument} from '../../forge/graph-document.ts';
import {graphDocumentDivergences, graphDocumentRegistry, graphHostEventEntityKind, graphHostPorts} from '../../forge/graph-document.ts';
import {validateBehaviorCards, type BehaviorCard} from '../../forge/behavior-cards.ts';
import {deriveCapabilityStatus, unavailableReason, graphAcceptsNodeAuthority, graphAcceptsNodeHost, type CapabilityRefusal} from '../../forge/graph-schema.ts';
import {logicPreviewIsImplemented} from '../../forge/logic-evaluator.ts';
import {logicPrimitiveVersion} from '../../forge/logic-primitives.ts';
import {forgeVariableDeclarationIds} from '../../forge/variable-lowering.ts';
import {nodeCopy, nodeParameterLabel} from '../../forge/logic-node-copy.ts';
import {getLanguage, hasMessage, t} from '../../shared/i18n/i18n.ts';
import {languages} from '../../shared/i18n/languages.ts';
import {defineDataResource} from '../../forge/lib/data-resource.ts';

// The editor and its card reference read the same generated catalogue. Validation stays at this
// boundary so a stale or malformed generated file cannot quietly fall back to a second hand-written
// library hierarchy.
const cardsByCapability = defineDataResource('data/authoring/behavior-cards.json', behaviorCardsJson => {
    const result = validateBehaviorCards(behaviorCardsJson);
    if (!result.ok) throw Error('Invalid behavior card catalog: ' + result.problems.slice(0, 3).join('; '));
    return new Map(result.file.cards.flatMap(card => card.capabilityIds.map(id => [id, card] as const)));
});
export type AuthoringLibraryRole = BehaviorCard['role'];
type AuthoringLibraryTier = BehaviorCard['tier'];
export type AuthoringLibrarySubject = BehaviorCard['subjects'][number];
const authoringLibraryRoles = [
    'when',
    'target',
    'read',
    'condition',
    'calculate',
    'flow',
    'state',
    'action'
] as const satisfies readonly AuthoringLibraryRole[];

/** The authoring card states. Two of them are derived from the registrations the document is
 *  locked to; the third is the registration and the capability's own tier disagreeing, which is
 *  the one case where the mod would run something the editor refuses to wire. */
const authoringCardStatuses = ['exportable', 'mod-not-implemented', 'shape-unsupported'] as const;
type AuthoringCardStatus = (typeof authoringCardStatuses)[number];

export interface AuthoringLibraryEntry {
    capability: CapabilityDefinition;
    /** The binding a placed node records; empty when the release set registers none. */
    bindingId: string;
    name: string;
    summary: string;
    /** The same player vocabulary is used by the sidebar and the connection chooser. */
    searchText: string;
    status: AuthoringCardStatus;
    /** The derived registration status kept for card diagnostics and test probes. */
    registration: CapabilityStatus;
    /** Whether this node's value preview is implemented; a card without one runs only in game. */
    preview: boolean;
    /** The row's own withhold sentence, where the step withholds it. */
    reason: string;
    alternatives: readonly {id: string; name: string}[];
    role: AuthoringLibraryRole;
    tier: AuthoringLibraryTier;
    /** What the card is about (combat, doors and terminals, the screen…), read from the area its id lives in. */
    topic: string;
    subjects: readonly AuthoringLibrarySubject[];
}
/** The area segment of a canonical id (`forge.action.combat.damage` → `combat`): the catalogue files every card under one,
 *  so a card that appears later lands in its group without a hand-kept list. */
const authoringLibraryTopic = (capabilityId: string) => capabilityId.split('.')[2] ?? '';
export interface AuthoringLibraryQuery {
    category?: string | readonly string[];
    search?: string;
    tier?: AuthoringLibraryTier;
    subject?: AuthoringLibrarySubject;
}

const roleForKind = (kind: CapabilityDefinition['kind']): AuthoringLibraryRole =>
    (
        ({
            trigger: 'when',
            selector: 'target',
            state: 'read',
            event: 'read',
            condition: 'condition',
            modifier: 'calculate',
            control: 'flow',
            variable: 'state',
            action: 'action',
            component: 'read'
        }) as const
    )[kind] ?? 'read';
const subjectForDomain = (domain: ResourceDomain): AuthoringLibrarySubject => {
    if (domain === 'weapon') return 'weapon';
    if (domain === 'player') return 'player';
    if (domain === 'enemy') return 'enemy';
    if (domain === 'tool' || domain === 'consumable') return 'equipment';
    if (domain === 'room') return 'map-object';
    if (domain === 'map' || domain === 'session') return 'level';
    return 'logic';
};
/** The host fixes the card subject. A free document follows the domain inferred from its first
 * trigger; before that first trigger it has no subject yet, so all valid trigger subjects remain
 * discoverable instead of the placeholder `logic` domain hiding weapon or enemy events. */
export function authoringLibrarySubject(document: GraphDocument): AuthoringLibrarySubject | null {
    const host = document.layout.host;
    if (host) {
        if (host.kind === 'weapon') return 'weapon';
        if (host.kind === 'player') return 'player';
        if (host.kind === 'enemy') return 'enemy';
        if (host.kind === 'tool' || host.kind === 'consumable') return 'equipment';
        return 'map-object';
    }
    const registry = graphDocumentRegistry(document),
        hasTrigger = document.graph.nodes.some(node => registry.getCapability(node.capabilityId)?.kind === 'trigger');
    return !hasTrigger && document.graph.domain === 'logic' ? null : subjectForDomain(document.graph.domain);
}

/** The order the card topics are listed in, the commonest first; the add dialog and the quick add share it. */
const topicOrder = [
    'weapon',
    'combat',
    'player',
    'enemy',
    'equipment',
    'inventory',
    'interaction',
    'map',
    'objective',
    'session',
    'input',
    'status',
    'spatial',
    'space',
    'entity',
    'effect',
    'environment',
    'projectile',
    'bot',
    'presentation',
    'read',
    'condition',
    'calculate',
    'flow',
    'state'
];
export const libraryTopicRank = (topic: string) => topicOrder.indexOf(topic) + 1 || 99;

/** Whether one capability can become a node of this document as it stands: the domain has to
 *  include the document's, and an executed tier has to be the document's own authority while an
 *  evaluated one is always readable. The editor and the placement probe ask this one question. */
export function authoringNodeAvailable(capability: CapabilityDefinition, domain: ResourceDomain, authority: GraphDocument['graph']['authority']): boolean {
    const meta = capability.graph;
    return !!meta && graphAcceptsNodeHost(capability.kind, meta, domain) && graphAcceptsNodeAuthority(authority, meta.execution);
}
/** Search-only player vocabulary: `logic.node.<id>.aliases`, comma-separated, written per language by whoever
 * writes that language. Every language's words are searched, as the names are, so a reader may type either. The words
 * describe the card the library already has; they never create a card, port or alternate execution path. */
const aliasWords = (capabilityId: string) =>
    languages.flatMap(({code}) => {
        const key = 'logic.node.' + capabilityId + '.aliases';
        return hasMessage(key, code)
            ? t(key, {}, code)
                  .split(/[,，、]/)
                  .map(word => word.trim())
                  .filter(Boolean)
            : [];
    }); /** The one search text per card, assembled from the row's own contract: the canonical id, the
 *  catalog's label and one-sentence explanation in both languages, the copy the card actually shows
 *  (a hand-written `logic.node.*` sentence wins there) and the display names of the graph
 *  parameters. A registration keeps only the runtime's Chinese description, so the catalog row fills
 *  in the English copy it no longer carries — reading it here is what lets a reader search in either
 *  language, whichever one they are reading. Search-only aliases add common player vocabulary. */
function searchableText(capability: CapabilityDefinition, card: BehaviorCard | undefined): string {
    const authoring = capability.parameters,
        catalog = logicPrimitiveVersion(capability.id)?.parameters,
        copy = nodeCopy(capability);
    return [
        capability.id,
        ...aliasWords(capability.id),
        capability.label,
        card?.nameZh,
        card?.nameEn,
        card?.helpZh,
        card?.helpEn,
        copy.name,
        copy.summary,
        authoring.labelEn ?? catalog?.labelEn,
        authoring.description ?? catalog?.description,
        authoring.summaryEn ?? catalog?.summaryEn,
        ...(capability.graph?.parameters ?? []).flatMap(parameter => [parameter.id, nodeParameterLabel(capability.id, parameter.id)])
    ]
        .filter((value): value is string => typeof value === 'string' && !!value.trim())
        .join(' ')
        .toLocaleLowerCase();
}
/** What a card is for, in one or two sentences: a hand-written `logic.node.*` sentence, else the catalog card's own help.
 *  The library row, the add search and the card's info mark in the settings column all show this. */
export function cardSummary(capability: CapabilityDefinition): string {
    const card = cardsByCapability.get().get(capability.id);
    if (!card || hasMessage('logic.node.' + capability.id + '.summary')) return nodeCopy(capability).summary;
    return getLanguage().startsWith('zh') ? card.helpZh : card.helpEn;
}
/** The one card projection: every catalog row the document can place, whatever its registration
 *  state. A card is never withheld for being unimplemented — the status says so, and the
 *  document-level gate still refuses the export. */
export function authoringLibrary(document: GraphDocument, query: AuthoringLibraryQuery = {}): AuthoringLibraryEntry[] {
    const registry = graphDocumentRegistry(document),
        divergences = graphDocumentDivergences(document);
    const categories = typeof query.category === 'string' ? (query.category ? [query.category] : []) : (query.category ?? []),
        search = (query.search ?? '').trim().toLocaleLowerCase();
    const entries: AuthoringLibraryEntry[] = [],
        host = document.layout.host;
    const hasTrigger = document.graph.nodes.some(node => registry.getCapability(node.capabilityId)?.kind === 'trigger');
    for (const capability of registry.listCapabilities()) {
        const meta = capability.graph;
        const firstTrigger = !host && !hasTrigger && document.graph.domain === 'logic' && capability.kind === 'trigger';
        const firstDomain =
            firstTrigger && meta
                ? (meta.domains.find(domain => domain !== 'room' && domain !== 'logic') ??
                  meta.domains.find(domain => domain !== 'room') ??
                  document.graph.domain)
                : document.graph.domain;
        const firstAuthority =
            firstTrigger && meta && (meta.execution === 'owner' || meta.execution === 'presentation') ? meta.execution : document.graph.authority;
        if (!authoringNodeAvailable(capability, firstDomain, firstAuthority)) continue;
        // 挂在对象上的行为只列听得到这个对象的「发生时」卡：别的触发卡放进来，整份行为挂在这里就不会运行（`behaviorHostMisfit`）。
        if (host && capability.kind === 'trigger' && !graphHostPorts(capability, host).length) continue;
        const card = cardsByCapability.get().get(capability.id),
            role = card?.role ?? roleForKind(capability.kind),
            tier = card?.tier ?? 'extra';
        // Subject is a browsing group, not a graph-validity rule. Callers that render the mounted
        // subject opt into it; full-library search and automatic wiring must still see every card
        // that the document's domain, authority and ports can actually use.
        if (query.subject && card && !card.subjects.includes(query.subject)) continue;
        if (query.tier && tier !== query.tier) continue;
        if (categories.length && !categories.some(category => category === role || category === capability.kind)) continue;
        // One text per row is what the search matches, so a key the reader types may come from the
        // catalog in either language, from the card's own copy, or from a parameter it edits.
        const searchText = searchableText(capability, card);
        if (search && !searchText.includes(search)) continue;
        const bindings = registry.listBindings(capability.id),
            usable = usableBindings(registry, capability).filter(binding => binding.status === 'implemented');
        const registration = deriveCapabilityStatus(bindings);
        // The row carries the name the card will have on the canvas, so the reader finds the same words in both places;
        // the catalog's own one-line help says what the card is for.
        const name = nodeCopy(capability).name,
            summary = cardSummary(capability);
        // A release that registers the capability but cannot take this document's tier is a real
        // contradiction — the mod runs something the editor refuses to wire — so it is reported as
        // the shape and never silently shown as exportable. The same holds for a row the
        // registration and the catalog describe differently: nothing here may place a step the
        // compiled plan and the game would read as two different nodes.
        const divergent = divergences.has(capability.id);
        const authoringOnly = forgeVariableDeclarationIds.includes(capability.id);
        const status: AuthoringCardStatus =
            authoringOnly && !divergent
                ? 'exportable'
                : registration !== 'bound-implemented'
                  ? 'mod-not-implemented'
                  : usable.length && !divergent && !capability.unavailable
                    ? 'exportable'
                    : 'shape-unsupported';
        // A withheld row explains itself where the author meets it, and names the cards that do the
        // job instead; the names are the library's own, so a click can find that card.
        const refusal: CapabilityRefusal | undefined = capability.unavailable
            ? {key: capability.unavailable.key, reason: unavailableReason(capability.unavailable), alternatives: capability.unavailable.alternatives ?? []}
            : undefined;
        // 钉给这张卡片的模组支持：只有一个模组实现时就是它，几个模组实现时由收件人的实体种类决定。
        // 卡片还没接线，端口自己也不声明种类时定不下来——保留为未解析，等接线与校验指出准确位置，
        // 不能按发行顺序替作者把治疗钉到敌人模组上（`chooseAuthoringBinding`）。
        const receiverKinds =
            host && capability.kind === 'trigger' && graphHostPorts(capability, host).some(port => port.id === 'target')
                ? [graphHostEventEntityKind(capability, host, 'target')]
                : declaredReceiverKinds(meta);
        const choice = divergent ? {bindingId: '', refusal: ''} : chooseAuthoringBinding(registry, capability, usable, receiverKinds);
        entries.push({
            capability,
            bindingId: choice.bindingId,
            name,
            summary,
            searchText,
            status,
            registration,
            role,
            tier,
            topic: authoringLibraryTopic(capability.id),
            subjects: card?.subjects ?? [subjectForDomain(document.graph.domain)],
            preview: isEvaluatedTier(meta!.execution) && logicPreviewIsImplemented(capability.id, capability.kind),
            reason: divergent ? t('logic.releaseSetDivergence') : (refusal?.reason ?? ''),
            alternatives: (refusal?.alternatives ?? []).map(id => {
                const row = registry.getCapability(id);
                return {id, name: row ? nodeCopy(row).name : t('logic.unknownCard')};
            })
        });
    }
    return entries.sort(
        (a, b) =>
            Number(a.tier === 'extra') - Number(b.tier === 'extra') ||
            authoringLibraryRoles.indexOf(a.role) - authoringLibraryRoles.indexOf(b.role) ||
            Number(!!b.bindingId) - Number(!!a.bindingId) ||
            a.name.localeCompare(b.name, getLanguage())
    );
}
