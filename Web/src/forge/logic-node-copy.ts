import {graphEnumSets} from './generated/wire.ts';
import type {CapabilityDefinition, CapabilityGraphContract, ForgeGraphEdge, ForgeGraphNode, GraphPort} from './contracts.ts';
import {getLanguage, hasMessage, t} from '../shared/i18n/i18n.ts';
import {logicPrimitiveVersion} from './logic-primitives.ts';
import {languages} from '../shared/i18n/languages.ts';

/** The text language (forge/text-resource.ts) of the catalog's primary data column. */
const primaryDataColumn = 'Chinese_Simplified';

/** A catalog row carries both languages of its name and its one-sentence explanation as data, so
 *  the card an author sees is written in the language they are reading. A row that declares no
 *  English side keeps the language it has; one that declares nothing falls back to the generic
 *  notice.
 *
 *  Three of the rows a document is locked to carry one language only: the release set's own
 *  registration keeps the runtime's label, a mechanism graph wraps a catalog row into a grouping
 *  name, and a row the catalog has since reshaped keeps the wording it was published with. The
 *  catalog is the half that is written in both languages, so a missing side is read from there
 *  before the visible name falls back to whatever single language the locked row happens to
 *  carry — otherwise an English reader gets the Chinese label of a row that has an English one. */
/** A canonical vocabulary id is not a name in any language: no reader calls a card
 *  `forge.condition.predicate.door`, so a row that carries nothing else is read as the row it
 *  is — unregistered — instead of printing its id where a title belongs. */
const canonicalVocabularyId = /^forge\.[a-z0-9_-]+(?:\.[a-z0-9_-]+)+$/;
function readableName(value: unknown): string | null {
    const text = typeof value === 'string' ? value.trim() : '';
    // 目录 id 不是任何一种语言的名字：它读成 null，调用方再退回通用提示；只有不是 id 的
    // 文字才是可显示的名字。
    return text && !canonicalVocabularyId.test(text) ? text : null;
}
function catalogCardCopy(capability: CapabilityDefinition, language: string) {
    const parameters = capability.parameters,
        catalog = logicPrimitiveVersion(capability.id)?.parameters,
        primary = languages.find(row => row.code === language)?.textLanguage === primaryDataColumn;
    // The definition carries two data columns: `label` / `description` in the catalog's primary text language and `labelEn` / `summaryEn` in
    // English. A language whose text language is the primary one reads the first; every other language reads the English column, so a language
    // added later never shows the primary text. Its own `logic.node.<id>.name` messages come before both.
    const label = primary
        ? (capability.label ?? catalog?.labelEn ?? parameters.labelEn)
        : (capability.labelEn ?? parameters.labelEn ?? catalog?.labelEn ?? capability.label);
    const summary = primary
        ? (parameters.description ?? catalog?.description ?? parameters.summaryEn)
        : (parameters.summaryEn ?? catalog?.summaryEn ?? parameters.description ?? catalog?.description);
    return {label: readableName(label) ?? t('logic.unknownCard', {}, language), summary: readableName(summary) ?? t('logic.importedDescription', {}, language)};
}
/** Presentation copy never changes the version-locked graph or imported contracts. */
export function nodeCopy(capability: CapabilityDefinition, language = getLanguage()) {
    const prefix = 'logic.node.' + capability.id,
        catalog = catalogCardCopy(capability, language);
    return {
        name: hasMessage(prefix + '.name', language) ? t(prefix + '.name', {}, language) : catalog.label,
        summary: hasMessage(prefix + '.summary', language) ? t(prefix + '.summary', {}, language) : catalog.summary
    };
}
/** A card is called what the library calls it, or what its author renamed it to. No running number is added to
 *  two cards of one kind: a position number shifts when an earlier card is deleted, so it would rename cards the
 *  author never touched. Two cards an author wants told apart get their own names. */
export function nodeNames(
    nodes: readonly ForgeGraphNode[],
    lookup: (id: string) => CapabilityDefinition | undefined,
    customNames: Record<string, string> = {}
) {
    return new Map(
        nodes.map(node => {
            if (Object.hasOwn(customNames, node.id)) return [node.id, customNames[node.id]];
            const capability = lookup(node.capabilityId);
            return [node.id, capability ? nodeCopy(capability).name : unregisteredCard(node.capabilityId)];
        })
    );
}
/** A card whose capability no longer resolves still gets a name a reader can read: a locked
 *  document can outlive the row it was built from, and a canonical id is not what any language
 *  calls that card. The id stays readable where a reference belongs — the inspector prints the
 *  locked `capabilityId @ version` — so the title never doubles as one. */
function unregisteredCard(capabilityId: string) {
    const key = 'logic.node.' + capabilityId + '.name';
    return hasMessage(key) ? t(key) : t('logic.unknownCard');
}
/** One id the interface has no message for is data, not interface copy, so it is read as words
 *  instead of the raw id: `custom_payload` shows as `Custom payload`. A canonical vocabulary id
 *  is the exception: it is the catalogue's own spelling, never a term any language uses, so it
 *  reads as the generic notice — an author is owed a word, not `forge.condition.predicate.door`. */
function readableTerm(id: string, locale?: string) {
    const words = id.replace(/[._-]+/g, ' ').trim();
    return words && !canonicalVocabularyId.test(id) ? words[0].toUpperCase() + words.slice(1) : t('logic.unknownTerm', {}, locale);
}
/** The choice a field offers is named per the field that owns it: `logic.option.<field>.<choice>`, where the
 *  field is a parameter id, a literal input's port id, `boolean` for the yes/no every boolean field shares, or
 *  `lifetime` for a port's own lifetime property. Two fields may offer one spelling and mean different things
 *  — `overflow_policy.clamp` fills up to the carry limit while `overheal_policy.clamp` heals up to full health
 *  — so a choice is never keyed by its own name. */
export function nodeTerm(
    group: 'port' | 'parameter' | 'type' | 'cardinality' | 'resourceKind' | 'handleKind' | 'option' | 'domain' | 'authority',
    id: string,
    locale?: string
) {
    const key = `logic.${group}.${group === 'type' && id === 'vector3' ? 'positionVector' : id}`;
    return hasMessage(key, locale) ? t(key, {}, locale) : readableTerm(id, locale);
}
/** Parameter wording follows the card first, as port wording does; shared parameter names remain the default. */
export function nodeParameterLabel(capabilityId: string, id: string) {
    const key = `logic.parameterFor.${capabilityId.replace(/^forge\./, '').replace(/\./g, '_')}.${id}`;
    return hasMessage(key) ? t(key) : nodeTerm('parameter', id);
}
/** Shared enum sets reuse the field vocabulary that already names their members. Other sets have their own copy;
 *  a numbered attribute or a generic comparison input never contributes its field id to the option's name. */
const enumOptionFields: Readonly<Record<string, string>> = {
    compare_operator: 'operator',
    rounding_mode: 'mode',
    damage_kind: 'damage_kind',
    status_kind: 'status',
    query_shape: 'shape',
    empty_policy: 'empty',
    equipment_action: 'action',
    lifetime_scope: 'lifetime',
    variable_value_type: 'value_type',
    recipient_relation: 'relation',
    recipient_life_state: 'life_state',
    value_operation: 'operation',
    coordinate_space: 'space',
    pulse_start: 'first_pulse',
    agent_modifier: 'attribute',
    scan_state: 'state',
    charge_phase: 'phase',
    aim_phase: 'phase',
    shot_outcome: 'outcome',
    status_immunity: 'immunity_policy',
    key_code: 'key',
    player_attack_kind: 'attack_kind',
    infection_cause: 'cause',
    enemy_attack_phase: 'phase',
    enemy_noise_type: 'noise_type',
    enemy_alarm_phase: 'phase',
    enemy_grab_kind: 'grab_kind',
    enemy_hitreact: 'reaction',
    enemy_detection_type: 'how',
    scout_scream_phase: 'phase',
    enemy_attack_kind: 'attack_kind',
    agent_mode: 'spawn_mode',
    device_category: 'device_filter',
    enemy_limb_type: 'limb_type',
    backpack_item_status: 'backpack_status'
};
export function nodeOptionLabel(field: {id: string; set?: string; schema?: string}, value: string | boolean, capabilityId?: string) {
    if (field.id === 'value_type' && value === 'handle:effect:entity_life')
        return `${nodeTerm('option', 'value_type.handle:effect')} · ${t('logic.handleLifetime', {scope: nodeTerm('option', 'lifetime.entity_life')})}`;
    const card = capabilityId && `logic.optionFor.${capabilityId.replace(/^forge\./, '').replace(/\./g, '_')}.${field.id}.${value}`;
    if (card && hasMessage(card)) return t(card);
    // A numbered value slot (`type_3`, `set_3`) offers the same choices as the unnumbered value-type and option-set fields.
    const numbered = /^(type|set)_\d+$/.exec(field.id);
    if (numbered && typeof value === 'string') return nodeTerm('option', (numbered[1] === 'type' ? 'value_type.' : 'enum_set.') + value);
    const own = `logic.option.${field.id}.${value}`;
    if (typeof value !== 'boolean' && hasMessage(own)) return t(own);
    const set = field.set ?? field.schema;
    if (typeof value === 'boolean') return nodeTerm('option', 'boolean.' + value);
    return set ? enumMemberName(set, value) : nodeTerm('option', field.id + '.' + value);
}
/** One member of a shared option set in player words, in `locale` (the site language when omitted): a template
 *  written in several languages names each option in each language's own words. */
export function enumMemberName(set: string, member: string, locale?: string) {
    return nodeTerm('option', (enumOptionFields[set] ?? 'set.' + set) + '.' + member, locale);
}
/** A port's unit (`tick`, `m`, `deg`…) in player language. Units are a closed catalog vocabulary, so a missing one is the i18n audit's error, not a raw id. */
export function nodeUnit(id: string) {
    return t(`logic.unit.${id}`);
}
/** Every dimension compatibility checks is shown, so a rejected wire names something the player can see. */
export function nodePortType(port: GraphPort) {
    return [
        nodeTerm('type', port.type),
        port.type === 'enum' && port.schema && nodeOptionLabel({id: 'enum_set'}, port.schema),
        port.cardinality === 'many' && nodeTerm('cardinality', 'many'),
        port.resourceKind && nodeTerm('resourceKind', port.resourceKind),
        port.handleKind && nodeTerm('handleKind', port.handleKind),
        port.lifetime && t('logic.handleLifetime', {scope: nodeTerm('option', 'lifetime.' + port.lifetime)})
    ]
        .filter(Boolean)
        .join(' · ');
}
/** Explain the two actual port contracts without changing the rule that refused their connection. */
export function nodePortMismatch(output: GraphPort, input: GraphPort) {
    return `${t('logicShell.wireType')} · ${t('logic.outputs')}: ${nodePortType(output)} → ${t('logic.inputs')}: ${nodePortType(input)}`;
}
/** The library's outer edge and our selectable path describe the same named endpoints. */
export function nodeEdgeLabel(
    edge: ForgeGraphEdge,
    names: ReadonlyMap<string, string>,
    portLabel: (end: ForgeGraphEdge['from'], side: 'inputs' | 'outputs') => string
) {
    return `${t('logic.selectEdge')}: ${names.get(edge.from.node) ?? t('logic.unknownCard')} · ${portLabel(edge.from, 'outputs')} → ${names.get(edge.to.node) ?? t('logic.unknownCard')} · ${portLabel(edge.to, 'inputs')}`;
}
/** One port's label, read from the card that carries it first: two cards may give one port id different meanings
 *  — `body` is the repeated step of a control card and the body text of the objective card — so a card that words
 *  an entry its own way writes it under `logic.portFor.<card>.<port>`, where the card is named the way a binding
 *  names it: without the `forge.` prefix and with its dots spelled as underscores. A card that words nothing
 *  answers null, and the shared `logic.port.<port>` label every other card reads is used instead. */
export function cardPortLabel(capabilityId: string, portId: string, locale?: string): string | null {
    const key = `logic.portFor.${capabilityId.replace(/^forge\./, '').replace(/\./g, '_')}.${portId}`;
    return hasMessage(key, locale) ? t(key, {}, locale) : null;
}
export function nodePortLabel(port: GraphPort, capabilityId: string) {
    // 作者给端口起的名字与说明优先显示（复合模块把作者的名字挂在 `name` 上），其余端口照 id 认。
    if (port.name) return port.name;
    if (port.label) return port.label;
    // The card's own wording for this entry wins over the wording a port's shape would pick: a card that says what
    // its entry means is more specific than a rule about how the entry is typed.
    const card = cardPortLabel(capabilityId, port.id);
    if (card) return card;
    // A field resource is a reusable volume definition, not a property called "field".
    if (port.resourceKind === 'area_field') return nodeTerm('resourceKind', 'area_field');
    const expanded = /^(step|input|branch|attribute|amount)_(\d+)$/.exec(port.id);
    if (expanded)
        return t(
            (
                {
                    step: 'logic.numberedStep',
                    input: 'logic.numberedInput',
                    branch: 'logic.numberedBranch',
                    attribute: 'logic.numberedAttribute',
                    amount: 'logic.numberedAmount'
                } as const
            )[expanded[1] as 'step' | 'input' | 'branch' | 'attribute' | 'amount'],
            {number: expanded[2]}
        );
    return port.id === 'value' && port.type === 'boolean'
        ? t('logic.booleanResult')
        : port.id === 'value' && port.type === 'vector3'
          ? t('logic.vectorResult')
          : nodeTerm('port', port.id);
}

/** A display-only copy of an enum switch's resolved exits. The selected input schema supplies the same
 * member order the compiler uses; only labels change, never ids, types, counts or the source contract. */
export function nodeDisplayContract(capabilityId: string, contract: CapabilityGraphContract): CapabilityGraphContract {
    if (capabilityId !== 'forge.control.flow.enum_switch') return contract;
    const value = contract.inputs.find(port => port.id === 'value' && port.type === 'enum');
    if (!value?.schema || !Object.hasOwn(graphEnumSets, value.schema)) return contract;
    const members = graphEnumSets[value.schema as keyof typeof graphEnumSets];
    let changed = false;
    const outputs = contract.outputs.map(port => {
        const branch = port.type === 'execution' && /^case_([1-9][0-9]*)$/.exec(port.id);
        const member = branch ? members[Number(branch[1]) - 1] : undefined;
        if (member === undefined || port.name || port.label) return port;
        changed = true;
        return {...port, label: nodeOptionLabel({id: 'value', schema: value.schema}, member)};
    });
    return changed ? {...contract, outputs} : contract;
}

/** Explain a connection in the card's context, then by the actual value contract for all other cards. */
export function nodePortHelp(port: GraphPort, capabilityId: string, side: 'inputs' | 'outputs') {
    const key = `logic.node.${capabilityId}.${side}.${port.id}.help`;
    if (hasMessage(key)) return t(key);
    const kind =
        port.type === 'execution'
            ? 'execution'
            : port.type === 'entity'
              ? port.cardinality === 'many'
                  ? 'objects'
                  : 'object'
              : port.resourceKind === 'area_field'
                ? 'areaField'
                : port.type === 'resource'
                  ? 'resource'
                  : port.type === 'handle'
                    ? 'handle'
                    : port.type === 'vector3' && port.unit === 'm'
                      ? 'position'
                      : 'value';
    return t(`logic.portHelp.${side}.${kind}`, {type: nodePortType(port)});
}

/** Optional authored guidance for a parameter; no raw parameter identifier is shown as help. */
export function nodeParameterHelp(id: string) {
    const key = 'logic.parameterHelp.' + id;
    return hasMessage(key) ? t(key) : '';
}
