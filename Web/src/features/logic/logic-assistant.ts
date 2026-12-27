import {behaviorDisplayName} from '../../forge/behavior-name.ts';
import {getLanguage, t} from '../../shared/i18n/i18n.ts';
import {
    afterStepFrames,
    commandRefused,
    commitTypedInput,
    recordOf,
    textOf,
    toolDone,
    toolRefused,
    workshopRun,
    type AssistantToolResult,
    type AssistantWorkshop
} from '../../shared/editor/assistant/assistant-workshop.ts';
import {logicErrorMessage} from './logic-errors.ts';
import type {EditorContext} from '../../shared/editor/definition.ts';
import {graphDocumentRegistry, pinGraphBindings, readGraphDocument, type GraphDocument} from '../../forge/graph-document.ts';
import {nodeCopy, nodeNames, nodeParameterLabel, nodePortLabel} from '../../forge/logic-node-copy.ts';
import {behaviorAssistantTools} from './commands/behavior-assistant-tools.ts';
import {behaviorHost, createBehaviorEnv} from './commands/behavior-command-context.ts';
import {behaviorCommands} from './commands/behavior-commands.ts';
import {
    behaviorProblemRows,
    copiedCards,
    describeCard,
    findCards,
    hostEventRows,
    moduleChangeRows,
    readBehavior,
    summaryOf
} from './commands/behavior-reads.ts';
import type {MapProject} from '../../forge/map/map-types.ts';
import type {GraphResourceKind} from '../../forge/generated/wire.ts';
import {loadResourceKind} from './resource-data.ts';
import {savedLevels, vanillaTriggerChoices, vanillaTriggerKind} from './logic-vanilla-world-objects.ts';
import {behaviorModuleCopy, isBehaviorModuleCapability} from '../../forge/behavior-module.ts';
import {editableBehaviorModuleKey} from './behavior-module-store.ts';
import type {AuthoringLibraryRole} from './logic-library.ts';
import {cardEffectRestored, cardOptionBlock, cardOptionLabel} from './logic-card-option-rows.ts';
import {graphEffectFields, graphGateFields} from '../../forge/contracts.ts';
import type {LogicWorkspaceState} from './logic-workspace.tsx';
import {documentKeyId} from '../../shared/storage/document-store.ts';

/** The export dialog's backup and site_backup: the behavior as a backup file on this computer. */
export async function downloadBehaviorBackup(key: string, document: GraphDocument) {
    const {downloadWorkBackup} = await import('../../shared/storage/all-backup.ts');
    await downloadWorkBackup({kind: 'behavior', id: documentKeyId(key), document}, behaviorDisplayName(document));
}

/** The behavior workshop for page commands: tool calls run as page commands on the open behavior, each one a step of the answer's single
 *  undo; the card it touched is selected and brought to the middle of the canvas, and the caller gets one line. */
export interface BehaviorAssistantSource {
    key: string;
    signal: AbortSignal;
    /** The shell's context at the last render: its `edit` takes the grouped writes, its selection feeds the summary. */
    context(): EditorContext<GraphDocument>;
    /** The behavior as the last write left it; the page refreshes it from the shell at every render. */
    live: {current: GraphDocument};
    /** The canvas, once it has drawn the document the step wrote. */
    workspace(): LogicWorkspaceState | undefined;
    /** The level the behavior is edited in (the map editor's overlay), else null. */
    level(): MapProject | null;
    /** The behavior as the workshop opened it, else null. */
    baseline(): GraphDocument | null;
}

const stepText = (name: string, params: Record<string, unknown> = {}) => t(('logic.assistantStep.' + name) as never, params as never);

/** The card a successful call concerns, as the canvas selects it. */
function focusOf(
    command: string,
    input: Record<string, unknown>,
    value: unknown
): {card: string; wire?: {from: {node: string; port: string}; to: {node: string; port: string}}} | null {
    const result = recordOf(value);
    switch (command) {
        case 'behavior.addCard':
            return textOf(result.node) ? {card: textOf(result.node)} : null;
        case 'behavior.connect': {
            const to = recordOf(input.to),
                from = recordOf(input.from);
            return {
                card: textOf(to.node),
                wire: {from: {node: textOf(from.node), port: textOf(from.port)}, to: {node: textOf(to.node), port: textOf(to.port)}}
            };
        }
        case 'behavior.disconnect':
            return {card: textOf(recordOf(input.to).node)};
        case 'behavior.setInput':
        case 'behavior.setParameter':
        case 'behavior.setOption':
        case 'behavior.renameCard':
        case 'behavior.exposeInput':
        case 'behavior.unexposeInput':
        case 'behavior.promoteParameter':
        case 'behavior.setCost':
        case 'behavior.setSound':
        case 'behavior.setVanillaTrigger':
        case 'behavior.useGlobalTarget':
            return {card: textOf(input.node)};
        case 'behavior.insertCard':
        case 'behavior.bridgeWire':
        case 'behavior.narrowRecipients':
            return textOf(result.node) ? {card: textOf(result.node)} : null;
        case 'behavior.saveModule':
            return textOf(result.card) ? {card: textOf(result.card)} : null;
        case 'behavior.swapHost':
            return textOf(result.trigger) ? {card: textOf(result.trigger)} : null;
        case 'behavior.paste': {
            const cards = result.cards;
            return Array.isArray(cards) && typeof cards[0] === 'string' ? {card: cards[0]} : null;
        }
        case 'behavior.duplicateCards': {
            const cards = result.cards;
            return Array.isArray(cards) && typeof cards[0] === 'string' ? {card: cards[0]} : null;
        }
        case 'behavior.groupCards':
            return Array.isArray(input.cards) && typeof input.cards[0] === 'string' ? {card: input.cards[0]} : null;
        default:
            return null;
    }
}

export function createBehaviorAssistant(source: BehaviorAssistantSource): AssistantWorkshop {
    const env = createBehaviorEnv({level: source.level, baseline: source.baseline});
    const document = () => source.live.current;
    // A call that names a card, a port or an option the behavior does not have reads "a card" / "an item" in the step line, never the raw id.
    const cardName = (id: string) => {
        const doc = document();
        return nodeNames(doc.graph.nodes, row => graphDocumentRegistry(doc).getCapability(row), doc.layout.nodeNames).get(id) ?? stepText('someCard');
    };
    const portName = (node: string, port: string, side: 'inputs' | 'outputs') => {
        const doc = document(),
            card = doc.graph.nodes.find(row => row.id === node),
            capability =
                card &&
                graphDocumentRegistry(doc)
                    .getCapability(card.capabilityId)
                    ?.graph?.[side].find(row => row.id === port);
        return capability && card ? nodePortLabel(capability, card.capabilityId) : stepText('someField');
    };
    const optionName = (node: string, option: string) => {
        const doc = document(),
            card = doc.graph.nodes.find(row => row.id === node),
            block = card && cardOptionBlock(graphDocumentRegistry(doc).getCapability(card.capabilityId), card, cardEffectRestored(doc, card));
        const fields: readonly string[] = block === 'gate' ? graphGateFields : block === 'effect' ? graphEffectFields : [];
        return block && fields.includes(option) ? cardOptionLabel(block, option) : stepText('someField');
    };
    /** The line the step line shows for a call, worded with the names on the canvas; a failed call keeps the same words behind "not done". */
    function describe(name: string, input: Record<string, unknown>): string {
        const from = recordOf(input.from),
            to = recordOf(input.to);
        switch (name) {
            case 'behavior_findCards':
                return stepText('findCards', {query: textOf(input.query)});
            case 'behavior_card':
                return stepText('card', {name: textOf(input.node) ? cardName(textOf(input.node)) : nodeCopyName(textOf(input.capability))});
            case 'behavior_read':
                return stepText('read');
            case 'behavior_addCard':
                return stepText('addCard', {name: nodeCopyName(textOf(input.capability))});
            case 'behavior_connect':
                return stepText('connect', {from: cardName(textOf(from.node)), to: cardName(textOf(to.node))});
            case 'behavior_disconnect':
                return stepText('disconnect', {from: cardName(textOf(from.node)), to: cardName(textOf(to.node))});
            case 'behavior_setInput':
                return stepText('setInput', {card: cardName(textOf(input.node)), field: portName(textOf(input.node), textOf(input.input), 'inputs')});
            case 'behavior_setParameter': {
                const doc = document(),
                    card = doc.graph.nodes.find(row => row.id === textOf(input.node)),
                    parameter = textOf(input.parameter);
                const known =
                    card &&
                    graphDocumentRegistry(doc)
                        .getCapability(card.capabilityId)
                        ?.graph?.parameters.some(row => row.id === parameter);
                return stepText('setParameter', {
                    card: cardName(textOf(input.node)),
                    field: known ? nodeParameterLabel(card.capabilityId, parameter) : stepText('someField')
                });
            }
            case 'behavior_setOption':
                return stepText('setOption', {card: cardName(textOf(input.node)), field: optionName(textOf(input.node), textOf(input.option))});
            case 'behavior_removeCards':
                return stepText('removeCards', {count: String(Array.isArray(input.cards) ? input.cards.length : 0)});
            case 'behavior_renameCard':
                return stepText('renameCard', {name: textOf(input.name) || cardName(textOf(input.node))});
            case 'behavior_arrange':
                return stepText('arrange');
            case 'behavior_rename':
                return stepText('rename', {name: textOf(input.name) || behaviorDisplayName(document())});
            case 'behavior_setNotes':
                return stepText('setNotes');
            case 'behavior_duplicateCards':
                return stepText('duplicateCards', {count: String(Array.isArray(input.cards) ? input.cards.length : 0)});
            case 'behavior_groupCards':
                return stepText('groupCards', {name: textOf(input.name)});
            case 'behavior_exposeInput':
            case 'behavior_unexposeInput': {
                const kind = textOf(input.kind),
                    node = textOf(input.node),
                    fieldId = textOf(input.name);
                const doc = document(),
                    card = doc.graph.nodes.find(row => row.id === node);
                const field =
                    kind === 'input'
                        ? portName(node, fieldId, 'inputs')
                        : kind === 'parameter' && card
                          ? nodeParameterLabel(card.capabilityId, fieldId)
                          : kind === 'gate'
                            ? optionName(node, fieldId)
                            : stepText('someField');
                return stepText(name === 'behavior_exposeInput' ? 'exposeInput' : 'unexposeInput', {card: cardName(node), field});
            }
            case 'behavior_promoteParameter':
                return stepText('promoteParameter', {card: cardName(textOf(input.node))});
            case 'behavior_ungroup':
                return stepText('ungroup');
            case 'behavior_renameGroup':
                return stepText('renameGroup', {name: textOf(input.name)});
            case 'behavior_setCost':
            case 'behavior_narrowRecipients':
            case 'behavior_setSound':
            case 'behavior_setVanillaTrigger':
            case 'behavior_useGlobalTarget':
            case 'behavior_vanillaObjects':
                return stepText(name.slice('behavior_'.length), {card: cardName(textOf(input.node))});
            case 'behavior_insertCard':
                return stepText('insertCard', {name: nodeCopyName(textOf(input.capability))});
            case 'behavior_bridgeWire':
                return stepText('bridgeWire', {from: cardName(textOf(from.node)), to: cardName(textOf(to.node))});
            case 'behavior_saveModule':
                return stepText('saveModule', {count: String(Array.isArray(input.cards) ? input.cards.length : 0), name: textOf(input.name)});
            case 'behavior_renameModulePort':
                return stepText('renameModulePort', {name: textOf(input.name)});
            case 'behavior_copyCards':
                return stepText('copyCards', {count: String(Array.isArray(input.cards) ? input.cards.length : 0)});
            case 'behavior_resources':
                return stepText('resources', {kind: textOf(input.kind)});
            case 'behavior_swapHost':
            case 'behavior_revertModuleChange':
            case 'behavior_removeStale':
            case 'behavior_paste':
            case 'behavior_hostEvents':
            case 'behavior_sounds':
            case 'behavior_moduleChanges':
            case 'behavior_moduleCopy':
                return stepText(name.slice('behavior_'.length));
            default:
                return stepText('unknown');
        }
    }
    const nodeCopyName = (capability: string) => {
        const found = graphDocumentRegistry(document()).getCapability(capability);
        return found ? nodeCopy(found).name : stepText('someCard');
    };
    const reads = {
        behavior_findCards: (input: Record<string, unknown>) =>
            toolDone(
                findCards(document(), textOf(input.query), (textOf(input.role) || undefined) as AuthoringLibraryRole | undefined),
                describe('behavior_findCards', input)
            ),
        behavior_read: (input: Record<string, unknown>) =>
            toolDone(
                textOf(input.path) === 'problems' ? {problems: behaviorProblemRows(document())} : readBehavior(document()),
                describe('behavior_read', input)
            ),
        behavior_card: (input: Record<string, unknown>): AssistantToolResult => {
            const line = describe('behavior_card', input);
            if (!textOf(input.node) && !textOf(input.capability)) return toolRefused('BAD_ARGS', 'Give node or capability.', line);
            const result = describeCard(document(), {node: textOf(input.node) || undefined, capability: textOf(input.capability) || undefined});
            return result.ok ? toolDone(result.value, line) : commandRefused(line, result.error);
        },
        behavior_hostEvents: (input: Record<string, unknown>) => toolDone(hostEventRows(document()), describe('behavior_hostEvents', input)),
        behavior_copyCards: (input: Record<string, unknown>): AssistantToolResult => {
            const line = describe('behavior_copyCards', input),
                result = copiedCards(document(), Array.isArray(input.cards) ? input.cards.filter(row => typeof row === 'string') : []);
            return result.ok ? toolDone(result.value, line) : commandRefused(line, result.error);
        },
        behavior_moduleChanges: (input: Record<string, unknown>): AssistantToolResult => {
            const line = describe('behavior_moduleChanges', input),
                result = moduleChangeRows(document(), source.baseline());
            return result.ok ? toolDone(result.value, line) : commandRefused(line, result.error);
        },
        // The same list the editor's resource picker reads for this field (`loadResourceKind`).
        behavior_resources: async (input: Record<string, unknown>): Promise<AssistantToolResult> => {
            const line = describe('behavior_resources', input),
                kind = textOf(input.kind) as GraphResourceKind,
                node = document().graph.nodes.find(row => row.id === textOf(input.node));
            if (textOf(input.node) && !node) return toolRefused('NOT_FOUND', `There is no card ${textOf(input.node)}.`, line);
            const table = await loadResourceKind(kind, {
                level: source.level() ?? undefined,
                ...(node ? {capabilityId: node.capabilityId} : {}),
                ...(textOf(input.port) ? {port: textOf(input.port)} : {})
            });
            if (!table) return toolRefused('NOT_FOUND', `There is no list of ${kind} here.`, line);
            // The picker's own wording of each entry.
            const {resourceEntryLabel} = await import('./resource-picker-dialog.tsx'),
                language = getLanguage();
            const query = textOf(input.query).toLocaleLowerCase(),
                rows = table.entries
                    .map(row => ({id: row.id, revision: row.revision, name: resourceEntryLabel(row, kind, language)}))
                    .filter(row => !query || (row.name + ' ' + row.id).toLocaleLowerCase().includes(query));
            return toolDone({total: rows.length, resources: rows.slice(0, 60)}, line);
        },
        behavior_sounds: async (input: Record<string, unknown>) => {
            const {listAudioLibrary} = await import('../../shared/storage/audio-library.ts'),
                library = await listAudioLibrary(),
                saved = new Set(library.clips.map(row => row.reference.id));
            return toolDone(
                {
                    sounds: [
                        ...library.clips.map(row => ({id: row.reference.id, name: row.name, seconds: row.seconds})),
                        ...(document().audio ?? [])
                            .filter(row => !saved.has(row.reference.id))
                            .map(row => ({id: row.reference.id, name: row.name, seconds: row.seconds, carried: true}))
                    ],
                    ...(library.unreadable.length ? {unreadable: library.unreadable.length} : {})
                },
                describe('behavior_sounds', input)
            );
        },
        behavior_vanillaObjects: async (input: Record<string, unknown>): Promise<AssistantToolResult> => {
            const line = describe('behavior_vanillaObjects', input),
                node = document().graph.nodes.find(row => row.id === textOf(input.node)),
                kind = node && vanillaTriggerKind(node.capabilityId);
            if (!kind) return toolRefused('INVALID', `Card ${textOf(input.node)} does not listen to the game's world objects.`, line);
            const host = source.level(),
                choices = vanillaTriggerChoices(kind, host ? [] : await savedLevels(), host);
            return toolDone({objects: choices.map(row => ({object: row.value, where: row.label}))}, line);
        },
        behavior_moduleCopy: async (input: Record<string, unknown>): Promise<AssistantToolResult> => {
            const line = describe('behavior_moduleCopy', input),
                node = document().graph.nodes.find(row => row.id === textOf(input.node));
            if (!node || !isBehaviorModuleCapability(node.capabilityId))
                return toolRefused('INVALID', `Card ${textOf(input.node)} is not a module card.`, line);
            const key = await editableBehaviorModuleKey(behaviorModuleCopy(document(), node.capabilityId), source.signal);
            return toolDone({workshop: 'behavior', work: key}, line);
        }
    };

    /** Commands run on the live document and commit as one edit of the shell's group (one undo step per answer or per forge.batch). */
    const hostFor = (group: string) =>
        behaviorHost(
            () => source.live.current,
            next => {
                const written = readGraphDocument(pinGraphBindings(next));
                let applied = false;
                source.context().edit(
                    () => {
                        applied = true;
                        return written;
                    },
                    {group}
                );
                if (!applied) throw Error('The work cannot be changed right now.');
                source.live.current = written;
            },
            env
        );

    return {
        workshop: 'behavior',
        signal: source.signal,
        documentKey: () => source.key,
        title: () => behaviorDisplayName(document()),
        // A field the author half typed is settled (it commits when it loses focus) before a page command edits.
        prepare: commitTypedInput,
        summary: async () => summaryOf(document(), source.context().selection),
        batch: (steps, group) => {
            env.raised = undefined;
            return behaviorCommands.batch(hostFor(group), steps);
        },
        backup: () => downloadBehaviorBackup(source.key, document()),
        registry: behaviorAssistantTools.registry,
        run: workshopRun({
            spec: behaviorAssistantTools,
            reads,
            line: describe,
            unknown: () => stepText('unknown'),
            command: async (id, input, group) => {
                env.raised = undefined;
                const result = await behaviorCommands.batch(hostFor(group), [{command: id, args: input}]);
                // The registry flattens the error the command met to a message; the canvas words its own refusals from the original, so the step row does too.
                return result.ok
                    ? {ok: true, value: result.value[0], warnings: result.warnings}
                    : {ok: false, error: result.error, reason: env.raised === undefined ? undefined : logicErrorMessage(env.raised, document())};
            },
            show: async (id, input, value) => {
                const focus = focusOf(id, input, value);
                const show = () => {
                    const workspace = source.workspace();
                    if (!workspace || !focus) return;
                    if (
                        focus.wire &&
                        workspace.document.graph.edges.some(
                            edge =>
                                edge.from.node === focus.wire!.from.node &&
                                edge.from.port === focus.wire!.from.port &&
                                edge.to.node === focus.wire!.to.node &&
                                edge.to.port === focus.wire!.to.port
                        )
                    )
                        workspace.focusEdge(focus.wire);
                    else workspace.focusNode(focus.card);
                };
                // The canvas draws the written document first; then the card it touched comes to the middle, and the eye gets a moment on it.
                await afterStepFrames(source.signal, 0);
                if (focus) show();
                else if (id === 'behavior.arrange') source.workspace()?.fitGraph();
                await afterStepFrames(source.signal);
                return focus ? show : null;
            },
            thrown: (error, name, input) => ({line: describe(name, input), reason: logicErrorMessage(error, document())})
        })
    };
}
