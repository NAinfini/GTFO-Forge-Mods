import type {GraphParameter, JsonValue} from '../../../forge/contracts.ts';
import type {GraphResourceKind} from '../../../forge/generated/wire.ts';
import {graphDocumentRegistry, resolvedDocumentContracts, type GraphDocument} from '../../../forge/graph-document.ts';
import {sourceGroupValue} from '../../../forge/graph-object-context.ts';
import {errorMessage} from '../../../forge/json.ts';
import {CommandFailure} from '../../../forge/lib/page-commands.ts';
import {nodeDisplayContract} from '../../../forge/logic-node-copy.ts';
import {mapObjectGroups} from '../../../forge/map/map-object-groups.ts';
import type {MapProject} from '../../../forge/map/map-types.ts';
import {matcher, page, type Page} from '../../../shared/editor/assistant/assistant-lists.ts';
import {getLanguage} from '../../../shared/i18n/i18n.ts';
import {audioCatalog, audioParameterPurpose, audioPurposePool, audioSelectionId} from '../../audio/audio-selection.ts';
import {mapObjectChoiceLabel, mapObjectField, sourceCategories} from '../logic-address-field.tsx';
import {literalField} from '../logic-card-field.tsx';
import {savedLevels, vanillaTriggerChoices, vanillaTriggerKind, vanillaWorldObjectFieldKind} from '../logic-vanilla-world-objects.ts';
import {loadResourceKind, type ResourceFieldHost} from '../resource-data.ts';
import {literalValue} from './behavior-commands.ts';

// 行为页面命令要另取数据的列表：地图物体、资源、声音，与检查器的选择器同源；列表里的写法就是命令收的写法。

export interface ListQuery extends Page {
    query?: string;
}
const nodeOf = (document: GraphDocument, id: string) => {
    const node = document.graph.nodes.find(row => row.id === id);
    if (!node) throw new CommandFailure('NOT_FOUND', `There is no card ${id}. behavior_read lists the cards.`, 'node');
    return node;
};
/** The card a list is for: one on the canvas, or one from the library before it is added. */
export interface ListCard {
    node?: string;
    capability?: string;
}
const capabilityOf = (document: GraphDocument, {node, capability}: ListCard) => {
    const id = node ? nodeOf(document, node).capabilityId : capability;
    if (!id) throw new CommandFailure('BAD_ARGS', 'Give node or capability', 'node');
    if (!graphDocumentRegistry(document).getCapability(id)?.graph)
        throw new CommandFailure('NOT_FOUND', `There is no card ${id}. Search with behavior_findCards.`, 'capability');
    return id;
};
/** A field of a card by its id, an input or a setting, as the inspector edits it. */
function fieldOf(document: GraphDocument, card: ListCard, name: string): GraphParameter {
    const id = capabilityOf(document, card),
        meta = graphDocumentRegistry(document).getCapability(id)!.graph!,
        contract = nodeDisplayContract(id, (card.node && resolvedDocumentContracts(document).get(card.node)) || meta);
    const port = contract.inputs.find(row => row.id === name),
        field = port ? literalField(port, contract) : meta.parameters.find(row => row.id === name);
    if (!field) throw new CommandFailure('NOT_FOUND', `Card ${card.node ?? id} has no field ${name}. behavior_card lists its inputs and settings.`, 'field');
    return field;
}

/** The map objects a field, or a trigger's source option, can name: the level the behavior is edited in, else every saved level. */
export async function objectRows(document: GraphDocument, input: ListCard & {field?: string} & ListQuery, host: MapProject | null) {
    const card = capabilityOf(document, input),
        matches = matcher(input.query),
        levels = host ? [host] : await savedLevels();
    const field = input.field && input.field !== 'source' ? fieldOf(document, input, input.field) : null,
        vanilla = input.field ? (field ? vanillaWorldObjectFieldKind(card, field.id) : null) : vanillaTriggerKind(card);
    if (vanilla) {
        const rows = vanillaTriggerChoices(vanilla, levels, host).map(row => ({object: row.value, where: row.label}));
        return page(
            rows.filter(row => matches(row.where)),
            input
        );
    }
    const kinds = input.field === 'source' ? {categories: sourceCategories(card)} : field && mapObjectField(card, field);
    if (!kinds)
        throw new CommandFailure(
            'INVALID',
            input.field ? `${input.node ?? card}.${input.field} does not name a map object.` : 'Give field: this card names no object by itself',
            'field'
        );
    const [{mapObjectChoices}, {fixedItemName}] = await Promise.all([
        import('../../../forge/map/map-object-choices.ts'),
        import('../../../forge/map/map-fixed-placement.ts')
    ]);
    const names = kinds.categories.includes('item')
        ? await (await import('../../../shared/api/native-item-names.ts')).loadItemNames()
        : new Map<number, string>();
    const rows = levels.flatMap(project => [
        ...mapObjectChoices(project)
            .filter(choice => kinds.categories.includes(choice.category) && (!('scanDoorsOnly' in kinds && kinds.scanDoorsOnly) || choice.hasScan))
            .map(choice => ({
                object: choice.address,
                where: [host ? '' : project.name, mapObjectChoiceLabel(choice, itemId => fixedItemName({itemId, publicName: names.get(itemId)}))]
                    .filter(Boolean)
                    .join(' · ')
            })),
        ...(input.field === 'source' && host ? mapObjectGroups(project).map(group => ({object: sourceGroupValue(group), where: group})) : [])
    ]);
    return page(
        rows.filter(row => matches(row.where)),
        input
    );
}

/** The resources of one kind, as the editor's resource picker lists them for this field. */
export async function resourceRows(
    document: GraphDocument,
    input: ListCard & {kind: GraphResourceKind; port?: string} & ListQuery,
    host: Pick<ResourceFieldHost, 'level' | 'weapon'>
) {
    const card = input.node || input.capability ? capabilityOf(document, input) : null;
    const table = await loadResourceKind(input.kind, {
        ...host,
        ...(card ? {capabilityId: card} : {}),
        ...(input.port ? {port: input.port} : {})
    });
    if (!table) throw new CommandFailure('NOT_FOUND', `There is no list of ${input.kind} here.`, 'kind');
    // The picker's own wording of each entry.
    const {resourceEntryLabel} = await import('../resource-picker-dialog.tsx'),
        language = getLanguage(),
        matches = matcher(input.query);
    return page(
        table.entries
            .map(row => ({id: row.id, revision: row.revision, name: resourceEntryLabel(row, input.kind, language)}))
            .filter(row => matches(row.name, row.id)),
        input
    );
}

/** Sounds a card can take: the player's own, game sounds by the use of the field, or published ones. */
export async function soundRows(
    document: GraphDocument,
    input: ListCard & {from?: 'mine' | 'game' | 'community'; field?: string; after?: string} & ListQuery,
    signal: AbortSignal
) {
    const matches = matcher(input.query);
    if (input.from === 'community') {
        const {listCommunitySounds} = await import('../../audio/sound-files.ts'),
            found = await listCommunitySounds(input.query?.trim() ?? '', signal, input.after ?? '');
        return {items: found.items.map(row => ({id: row.id, name: row.name})), ...(found.next ? {next: found.next} : {})};
    }
    if (input.from === 'game') {
        const purpose = input.field ? audioParameterPurpose(capabilityOf(document, input), fieldOf(document, input, input.field)) : 'sound';
        if (!purpose) throw new CommandFailure('INVALID', `${input.node ?? input.capability}.${input.field} does not take a game sound.`, 'field');
        const {loadAudioCatalog} = await import('../../audio/audio-data.ts');
        return page(
            audioPurposePool(audioCatalog(await loadAudioCatalog()), purpose)
                .filter(row => matches(row.displayName, row.name, ...row.searchNames))
                .map(row => ({id: audioSelectionId(row, purpose), name: row.displayName})),
            input
        );
    }
    const {listAudioLibrary} = await import('../../../shared/storage/audio-library.ts'),
        library = await listAudioLibrary(),
        saved = new Set(library.clips.map(row => row.reference.id));
    const rows = [
        ...library.clips.map(row => ({id: row.reference.id, name: row.name, seconds: row.seconds})),
        ...(document.audio ?? [])
            .filter(row => !saved.has(row.reference.id))
            .map(row => ({id: row.reference.id, name: row.name, seconds: row.seconds, carried: true}))
    ];
    return {
        ...page(
            rows.filter(row => matches(row.name)),
            input
        ),
        ...(library.unreadable.length ? {unreadable: library.unreadable.length} : {})
    };
}

/** What a card gives for sample values, computed as the inspector's preview does; inputs already filled or wired keep what they have. */
export async function tryCard(document: GraphDocument, id: string, values: Readonly<Record<string, string>>) {
    const node = nodeOf(document, id),
        contract = resolvedDocumentContracts(document).get(id),
        wired = new Set(document.graph.edges.filter(edge => edge.to.node === id).map(edge => edge.to.port));
    const [{previewLogicNodeGraph}, {sampleFromName}] = await Promise.all([import('../../../forge/logic-preview.ts'), import('../logic-node-preview.tsx')]);
    const samples: Record<string, JsonValue> = {};
    for (const [name, text] of Object.entries(values)) {
        const port = contract?.inputs.find(row => row.id === name && row.type !== 'execution');
        if (!port) throw new CommandFailure('NOT_FOUND', `Card ${id} has no input ${name}. behavior_card lists its inputs.`, 'values');
        if (wired.has(name) || Object.hasOwn(node.inputs ?? {}, name))
            throw new CommandFailure('BAD_ARGS', `${name} already has ${wired.has(name) ? 'a wire' : 'a value'}; samples are only for free inputs.`, 'values');
        const named = port.type === 'entity' || port.type === 'resource',
            value = literalValue(text, named || port.type === 'string' || port.type === 'enum', port.type === 'vector3');
        const sample = (item: JsonValue) => (named && typeof item === 'string' ? sampleFromName(port, item) : item);
        const read = Array.isArray(value) && port.cardinality === 'many' ? value.map(item => sample(item) ?? null) : sample(value);
        if (read !== undefined) samples[name] = read;
    }
    try {
        const {outputs, notes} = previewLogicNodeGraph(document, id, samples);
        return {outputs, ...(notes.length ? {notes} : {})};
    } catch (error) {
        throw new CommandFailure('INVALID', 'This card cannot be worked out on its own: ' + errorMessage(error), 'node');
    }
}
