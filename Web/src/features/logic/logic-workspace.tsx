import {useEffect, useMemo, useRef, useState} from 'react';
import {useReactFlow, useStoreApi} from '@xyflow/react';
import {getLanguage} from '../../shared/i18n/i18n.ts';
import type {CapabilityDefinition, ForgeGraphEdge, GraphCost, GraphPort, JsonValue} from '../../forge/contracts.ts';
import {
    type GraphDocument,
    type GraphDroppedValue,
    type GraphPosition,
    copyGraphNodes,
    exposeBehaviorInput,
    graphBindingRefusal,
    graphDocumentRegistry,
    graphPresentRegions,
    graphEdgeKey,
    graphRerouteBudget,
    graphNodeCapabilityStatuses,
    graphNodePortGroups,
    groupGraphNodes,
    parseGraphDocument,
    pasteGraphNodes,
    pinGraphBindings,
    removeBehaviorInputTarget,
    removeDanglingGraphEdges,
    setGraphNodePromotion,
    type BehaviorInputTarget,
    resolvedDocumentContracts
} from '../../forge/graph-document.ts';
import {inspectBehavior} from '../../forge/behavior-library.ts';
import {type CardOptionBlock} from './logic-card-option-rows.ts';
import {forgeGraphInputPairMissingCode} from '../../forge/graph.ts';
import {presentGuardedRead} from '../../forge/control-lowering.ts';
import {
    candidateWire,
    documentExecutionPorts,
    existingWireRefusal,
    freeSpot,
    insertCard,
    insertionWire,
    placeCard,
    wireRepairSearch,
    type HeldWire,
    type PlacedWire,
    type WireInsertion,
    type WireMatch,
    type WirePort,
    type WireRefusal,
    type WireRepair,
    type WireRepairCandidate
} from './logic-wiring.ts';
import {behaviorCommands} from './commands/behavior-commands.ts';
import {behaviorHost, createBehaviorEnv} from './commands/behavior-command-context.ts';
import type {CommandStep} from '../../forge/lib/page-commands.ts';
import {cardRelations} from './logic-relations.ts';
import {useBehaviorHostName} from './behavior-fit.ts';
import {nodeDisplayContract, nodeNames, nodePortLabel, nodeTerm} from '../../forge/logic-node-copy.ts';
import {logicText as text} from './logic-copy.ts';
import {LogicNotice, type LogicErrorTarget} from './logic-errors.ts';
import {
    behaviorModuleCopy,
    behaviorModulePorts,
    createBehaviorModule,
    foldBehaviorModule,
    isBehaviorModule,
    isBehaviorModuleCapability,
    readBehaviorModule,
    renameBehaviorModulePorts,
    type BehaviorModuleDefinition,
    type BehaviorModulePortTexts,
    withClipboardModules
} from '../../forge/behavior-module.ts';
import {editableBehaviorModuleKey, saveBehaviorModule} from './behavior-module-store.ts';
import {behaviorModuleText as moduleText} from './behavior-module-copy.ts';
import {recordRecentCapability} from './logic-recent.ts';
import {behaviorPermissions} from './logic-problems.tsx';
import {logicShellText as shell} from './logic-shell-copy.ts';
import {notify} from '../../shared/ui/toast.tsx';
import {pickLogicAudio} from './logic-sound-source.ts';
import {nodeWidth, nodeHeight, graphNodePosition, placeRepairCards} from './logic-card-geometry.ts';
export {nodeWidth, nodeHeight, portRows, portKind, type PortKind} from './logic-card-geometry.ts';
const editable = (target: EventTarget | null) => target instanceof Element && !!target.closest('input,select,textarea,[contenteditable=true]');
export const isEditableTarget = editable;
const clampPoint = (point: GraphPosition) => ({
    x: Math.round(Math.max(-99000, Math.min(99000, point.x))),
    y: Math.round(Math.max(-99000, Math.min(99000, point.y)))
});

export interface WorkspaceOptions {
    document: GraphDocument;
    disabled: boolean;
    selected: string | null;
    onSelect: (id: string | null) => void;
    onChange: (document: GraphDocument, mergeKey?: string) => void;
    onError: (error: unknown) => void;
    signal?: AbortSignal;
    onModulesSaved?: () => void;
    /** Brings the inspector forward where only one region is visible. */
    onInspect?: () => void;
    /** Opens another saved behaviour (a module body) by its store key, in this tab. */
    onOpenDocument: (key: string) => void;
}
export type LogicWorkspaceState = ReturnType<typeof useLogicWorkspace>;
type Edge = GraphDocument['graph']['edges'][number];
/** One wire an edit swept: the edge itself and the two names an author reads, the card and the port
 *  on each end as they were the moment the wire went. A card the edit also deleted still names
 *  itself here from the document the edit started from — it has none in the one the edit produced. */
export interface RemovedWire {
    edge: ForgeGraphEdge;
    from: string;
    to: string;
}
/** The wires the last edit swept, and whether a port change or a card deletion left them hanging.
 *  The sweep is part of that edit's single undo step; this only tells the author what went. */
export interface RemovedWires {
    cause: 'ports' | 'cards';
    wires: readonly RemovedWire[];
    /** Values typed into inputs the same edit took away, read while their ports still resolve. */
    values: readonly RemovedValue[];
}
export interface RemovedValue extends GraphDroppedValue {
    /** The card and port label, as the wire list names an end. */
    to: string;
    field?: GraphPort;
    capabilityId: string;
}

/** Everything the canvas, the inspector, the outline and the dock share about one open behaviour:
 *  selection, the wire in hand and every edit that goes through them. The camera is React Flow's; this
 *  hook only asks it to fit, centre or reveal, so it must run under a ReactFlowProvider. */
export function useLogicWorkspace({
    document,
    disabled,
    selected,
    onSelect,
    onChange: write,
    onError,
    signal,
    onInspect,
    onModulesSaved,
    onOpenDocument
}: WorkspaceOptions) {
    const hostName = useBehaviorHostName(document.layout.host);
    // Templates and every author edit resolve the same bindings, after the recipient wires exist.
    const onChange = (next: GraphDocument, mergeKey?: string) => write(pinGraphBindings(next), mergeKey);
    useEffect(() => {
        if (disabled) return;
        try {
            const pinned = pinGraphBindings(document);
            if (pinned.graph.nodes.some((node, index) => node.bindingId !== document.graph.nodes[index].bindingId)) write(pinned);
        } catch (error) {
            onError(error);
        }
    }, [document, disabled]);
    const language = getLanguage();
    const flow = useReactFlow(),
        flowStore = useStoreApi();
    const registry = useMemo(() => graphDocumentRegistry(document), [document.manifest, document.contracts]);
    const inspection = useMemo(() => inspectBehavior(document, document.graph.domain), [document]);
    // Every field the check finds empty: a required input or parameter, or the first of a pair that needs one of its two
    // (「文字」 or a chosen text). The card's 「还缺」 line and the inspector's banner both read this one set.
    const missingFields = useMemo(
        () =>
            new Set(
                inspection.issues.flatMap(({issue}) => {
                    const empty =
                        issue?.code === 'forge.graph.input.required' ||
                        issue?.code === 'forge.graph.parameter.missing' ||
                        issue?.code === forgeGraphInputPairMissingCode;
                    if (!empty || !issue.node) return [];
                    return issue.parameter ? [issue.node + ':parameter:' + issue.parameter] : issue.port ? [issue.node + ':input:' + issue.port.id] : [];
                })
            ),
        [inspection]
    );
    const statuses = useMemo(() => graphNodeCapabilityStatuses(document, registry), [document.graph.nodes, registry]);
    const [pending, setPending] = useState<{node: string; port: string} | null>(null);
    const [selectedEdge, setSelectedEdge] = useState<string | null>(null),
        [plucked, setPlucked] = useState<string | null>(null);
    const [edgeMenu, setEdgeMenu] = useState<{edge: string; x: number; y: number} | null>(null);
    const [removed, setRemoved] = useState<RemovedWires | null>(null);
    // The port, wire or card a problem just opened; it flashes once and clears.
    const [flash, setFlash] = useState<(LogicErrorTarget & {at: number}) | null>(null);
    useEffect(() => {
        if (!flash) return;
        const timer = window.setTimeout(() => setFlash(null), 1600);
        return () => window.clearTimeout(timer);
    }, [flash]);
    const [moduleDialog, setModuleDialog] = useState<'save' | null>(null);
    const [selectedBend, setSelectedBend] = useState<{edge: string; index: number} | null>(null);
    const [selection, setSelection] = useState<string[]>([]);
    const selectedNodes = selected
        ? (selection.includes(selected) ? selection : [selected]).filter(id => document.graph.nodes.some(node => node.id === id))
        : [];
    const latest = useRef(document);
    latest.current = document;
    /** Only ambiguous conversions need a choice; changing the document invalidates those candidates. */
    const [repair, setRepair] = useState<{choices: WireRepair[]; base: GraphDocument; node: string} | null>(null);
    useEffect(() => {
        setRepair(null);
    }, [document]);
    const chosenEdge = document.graph.edges.find(edge => graphEdgeKey(edge) === selectedEdge);
    useEffect(() => {
        setPending(null);
        setSelectedEdge(null);
        setRepair(null);
        setPlucked(null);
        setEdgeMenu(null);
        setRemoved(null);
        setSelectedBend(null);
    }, [document.id]);
    const resolvedContracts = useMemo(() => resolvedDocumentContracts(document, registry), [document.graph, registry]);
    const hosted = !!document.layout.host;
    // `document` only gets a new reference on a real edit (the parent's `document` state, not this
    // hook's own return value, changes it) — memoizing here is what keeps a hover- or selection-only
    // re-render, where `document` itself is unchanged, from handing every React Flow node a freshly
    // built `data` object it would otherwise treat as changed and re-render for.
    const rows = useMemo(
        () =>
            document.graph.nodes.map((node, index) => {
                const position = graphNodePosition(document, node.id, index);
                const definition = registry.getCapability(node.capabilityId),
                    groups = graphNodePortGroups(document, node.id, registry);
                const meta = definition?.graph ? {...definition, graph: nodeDisplayContract(node.capabilityId, resolvedContracts.get(node.id)!)} : definition;
                // These rows drive React Flow's nodes and measured wire obstacles. A work
                // title/notes edit must not recreate every card. Card labels, exposed
                // inputs, audio and host decorations still invalidate their projection.
                return {node, meta, groups, position, height: nodeHeight(meta, node)};
            }),
        [
            document.graph.nodes,
            document.layout.nodes,
            document.layout.nodeNames,
            document.layout.host,
            document.inputs,
            document.audio,
            registry,
            resolvedContracts,
            language
        ]
    );
    const positions = useMemo(() => new Map(rows.map(row => [row.node.id, row])), [rows]);
    const names = useMemo(
        () => nodeNames(document.graph.nodes, id => registry.getCapability(id), document.layout.nodeNames),
        [document.graph.nodes, document.layout.nodeNames, registry, language]
    );
    const portOf = (endpoint: {node: string; port: string}, side: 'inputs' | 'outputs') =>
        positions.get(endpoint.node)?.meta?.graph?.[side].find(port => port.id === endpoint.port);
    const portLabel = (endpoint: {node: string; port: string}, side: 'inputs' | 'outputs') => {
        const port = portOf(endpoint, side);
        return port ? nodePortLabel(port, positions.get(endpoint.node)!.node.capabilityId) : nodeTerm('port', endpoint.port);
    };
    /** A wire an edit is about to sweep, read while its two ends still resolve: the card each end
     *  belongs to (or its last name, for one the same edit deletes) and the port label on that side. */
    const describeEdge = (edge: ForgeGraphEdge): RemovedWire => ({
        edge,
        from: `${names.get(edge.from.node) ?? edge.from.node} · ${portLabel(edge.from, 'outputs')}`,
        to: `${names.get(edge.to.node) ?? edge.to.node} · ${portLabel(edge.to, 'inputs')}`
    });
    const describeValue = (row: GraphDroppedValue): RemovedValue => ({
        ...row,
        to: `${names.get(row.node) ?? row.node} · ${portLabel(row, 'inputs')}`,
        field: portOf(row, 'inputs'),
        capabilityId: positions.get(row.node)?.node.capabilityId ?? ''
    });
    const reportRemoved = (cause: RemovedWires['cause'], edges: readonly ForgeGraphEdge[], dropped: readonly GraphDroppedValue[] = []) => {
        if (edges.length || dropped.length) setRemoved({cause, wires: edges.map(describeEdge), values: dropped.map(describeValue)});
    };
    // The notice names wires and values that are gone; once every one of them is back — the undo that took the edit back
    // restores them with it — there is nothing left to tell, so it goes by itself.
    useEffect(() => {
        if (!removed) return;
        const present = new Set(document.graph.edges.map(graphEdgeKey)),
            inputs = new Map(document.graph.nodes.map(node => [node.id, node.inputs]));
        if (removed.wires.every(row => present.has(graphEdgeKey(row.edge))) && removed.values.every(row => inputs.get(row.node)?.[row.port] !== undefined))
            setRemoved(null);
    }, [document.graph]);
    const pendingPort = pending ? portOf(pending, 'outputs') : undefined;
    // What a held wire is checked against: each when-present check's cards, and each card's step outputs.
    const wiring = useMemo(
        () => ({present: graphPresentRegions(document, registry), execution: documentExecutionPorts(document, resolvedContracts)}),
        [document.graph, registry]
    );
    // The cards and wires the selection is tied to, lit together on the canvas.
    const selectionKey = selectedNodes.join('\n');
    const relations = useMemo(() => cardRelations(document.graph, selectedNodes), [document.graph, selectionKey]);
    /** Why an output cannot feed an input between two cards on the canvas, or null when the wire can go. */
    function wireRefusal(from: {node: string; port: string}, to: {node: string; port: string}): WireRefusal | null {
        const output = portOf(from, 'outputs'),
            input = portOf(to, 'inputs');
        if (!output || !input) return 'type';
        return existingWireRefusal(
            document.graph,
            wiring.execution,
            {node: from.node, port: output},
            {node: to.node, port: input},
            presentGuardedRead(wiring.present, from, to.node)
        );
    }
    /** Highlighting and snapping read the cheap candidate list of every port a held wire passes; only
     * a drop proves the candidates of the one port it lands on as real edits. Both answers are cached
     * until an edit or lifting a different wire starts a new search. */
    const {bridgeFor, proveBridge} = useMemo(() => {
        const base = plucked ? {...document, graph: {...document.graph, edges: document.graph.edges.filter(edge => graphEdgeKey(edge) !== plucked)}} : document;
        const cache = new Map<string, {node: string; choices: WireRepairCandidate[]; proven?: WireRepair[]}>();
        let search: ReturnType<typeof wireRepairSearch> | undefined;
        const lookup = (from: {node: string; port: string}, to: {node: string; port: string}) => {
            const edge = {from: {node: from.node, port: from.port}, to: {node: to.node, port: to.port}},
                key = graphEdgeKey(edge);
            search ??= wireRepairSearch(base);
            let result = cache.get(key);
            if (!result) {
                result = {node: freshId(), choices: search.candidates(edge)};
                cache.set(key, result);
            }
            return {edge, result, search};
        };
        return {
            bridgeFor: (from: {node: string; port: string}, to: {node: string; port: string}) => lookup(from, to).result,
            proveBridge: (from: {node: string; port: string}, to: {node: string; port: string}) => {
                const {edge, result, search} = lookup(from, to);
                result.proven ??= search.prove(edge, result.choices, result.node, {x: 0, y: 0});
                return {node: result.node, choices: result.proven};
            }
        };
    }, [document, plucked]);
    /** The held end as the library search reads it. */
    function heldWire(end: {node: string; port: string; side: 'inputs' | 'outputs'}): HeldWire | undefined {
        const port = portOf(end, end.side);
        return port && {node: end.node, port, side: end.side};
    }
    const candidate = (capability: CapabilityDefinition, held: HeldWire): WireMatch =>
        candidateWire(capability, held, document.graph, wiring.execution, 'Node_candidate');
    /** The whole graph in view, never closer than 100%. */
    function fitGraph() {
        void flow.fitView({padding: 0.12, maxZoom: 1, minZoom: 0.1});
    }
    /** The middle of what the stage shows, in graph space. */
    function viewCentre(): GraphPosition {
        const {
            width,
            height,
            transform: [x, y, zoom]
        } = flowStore.getState();
        return {x: (width / 2 - x) / zoom, y: (height / 2 - y) / zoom};
    }
    /** Puts a card in the middle of the stage; a card taller than the stage keeps its title in view. */
    function centreOn(row: {position: GraphPosition; height: number}, zoom = flowStore.getState().transform[2]) {
        const view = flowStore.getState().height / zoom;
        void flow.setCenter(row.position.x + nodeWidth / 2, row.height + 64 > view ? row.position.y - 40 + view / 2 : row.position.y + row.height / 2, {zoom});
    }
    /** A card placed beside the selection can land past the stage's edge; the camera follows it only then. */
    function keepInView(position: GraphPosition, height = 120) {
        requestAnimationFrame(() => {
            const {
                    width,
                    height: stage,
                    transform: [x, y, zoom]
                } = flowStore.getState(),
                left = position.x * zoom + x,
                top = position.y * zoom + y;
            if (left < 0 || top < 0 || left + nodeWidth * zoom > width || top + height * zoom > stage) centreOn({position, height});
        });
    }
    const chosen = rows.find(row => row.node.id === selected);
    function select(ids: string[]) {
        setSelection(ids);
        onSelect(ids.at(-1) ?? null);
    }
    function pick(id: string, toggle = false) {
        setSelectedEdge(null);
        select(toggle ? (selectedNodes.includes(id) ? selectedNodes.filter(value => value !== id) : [...selectedNodes, id]) : [id]);
    }
    function clearSelection() {
        setPending(null);
        setPlucked(null);
        setSelectedEdge(null);
        setSelectedBend(null);
        select([]);
    }
    function selectAll() {
        setSelectedEdge(null);
        select(document.graph.nodes.map(node => node.id));
    }
    /** Every edit of a card or a wire runs as a behavior page command, the same one the page commands calls; the canvas words a refusal
     *  from the error the command met (`commandEnv.raised`), not from the registry's flattened message. */
    const commandEnv = useMemo(createBehaviorEnv, []);
    function attempt(steps: CommandStep[], mergeKey?: string): {ok: true; values: unknown[]} | {ok: false; error: unknown} {
        commandEnv.raised = undefined;
        const result = behaviorCommands.batchSync(
            behaviorHost(
                () => latest.current,
                next => onChange(next, mergeKey),
                commandEnv
            ),
            steps
        );
        return result.ok ? {ok: true, values: result.value} : {ok: false, error: commandEnv.raised ?? Error(result.error.message)};
    }
    function runCommands(steps: CommandStep[], mergeKey?: string): unknown[] | undefined {
        const result = attempt(steps, mergeKey);
        if (result.ok) return result.values;
        onError(result.error);
        return undefined;
    }
    /** The wires a command swept along with its edit, to name to the author. */
    const sweptWires = (values: readonly unknown[]): ForgeGraphEdge[] =>
        values.flatMap(value => (value as {removedWires?: ForgeGraphEdge[]}).removedWires ?? []);
    const sweptValues = (values: readonly unknown[]): GraphDroppedValue[] =>
        values.flatMap(value => (value as {removedValues?: GraphDroppedValue[]}).removedValues ?? []);
    function rename(id: string, name: string) {
        runCommands([{command: 'behavior.renameCard', args: {node: id, name}}]);
    }
    function pickEdge(edge: Edge) {
        setPending(null);
        setSelectedBend(null);
        setSelectedEdge(graphEdgeKey(edge));
        select([]);
    }
    /** Locate both ends without editing the document or selecting either card instead of the wire. */
    function focusEdge(edge: Edge) {
        const key = graphEdgeKey(edge);
        if (!document.graph.edges.some(row => graphEdgeKey(row) === key)) return;
        const from = positions.get(edge.from.node),
            to = positions.get(edge.to.node);
        if (!from || !to) return;
        pickEdge(edge);
        void flow.fitView({nodes: [{id: from.node.id}, {id: to.node.id}], padding: 0.18, minZoom: 0.1, maxZoom: 1});
    }
    function focusNode(id: string) {
        const row = positions.get(id);
        if (!row) return;
        pick(id);
        centreOn(row);
    }
    /** A problem opens its card: selected, centred at a readable zoom, its inspector shown, and the port or wire it names flashed. */
    function reveal(target: LogicErrorTarget) {
        const row = positions.get(target.node);
        if (!row) return;
        pick(target.node);
        onInspect?.();
        setFlash(null);
        // The stage may have just been shown or resized by the page, so it is measured on the next frame.
        requestAnimationFrame(() => {
            centreOn(row, Math.max(flowStore.getState().transform[2], 0.8));
            setFlash({...target, at: Date.now()});
        });
    }
    /** Selects a card and brings its inspector forward. */
    function inspect(id: string) {
        pick(id);
        onInspect?.();
    }
    /** 选中并把光标放进检查器抬头的名字里；检查器刚打开时等它画出来（最多几帧）。 */
    function editName(id: string) {
        pick(id);
        onInspect?.();
        const focus = (tries: number) => {
            const field = window.document.querySelector<HTMLInputElement>('[data-logic-node-name]');
            if (field && !field.disabled) {
                field.focus();
                field.select();
            } else if (tries > 0) requestAnimationFrame(() => focus(tries - 1));
        };
        requestAnimationFrame(() => focus(10));
    }
    /** An edit that takes a port away or changes its type also drops the wires that no longer fit, in the same undo step,
     *  and names each one that went. */
    const update = (mutate: (next: GraphDocument) => void, key?: string) => {
        try {
            const next = structuredClone(document);
            mutate(next);
            const cleaned = removeDanglingGraphEdges(next, undefined, document);
            reportRemoved('ports', cleaned.removed, cleaned.dropped);
            onChange(cleaned.document, key);
        } catch (error) {
            onError(error);
        }
    };
    /** Every wire removal goes through here, so one gesture stays one document change and one undo. */
    function removeEdges(match: (edge: Edge) => boolean) {
        const gone = document.graph.edges.filter(match);
        if (disabled || !gone.length) return;
        setSelectedEdge(null);
        setEdgeMenu(null);
        setPlucked(null);
        setPending(null);
        const values = runCommands(gone.map(edge => ({command: 'behavior.disconnect', args: {from: edge.from, to: edge.to}})));
        if (values) reportRemoved('ports', sweptWires(values));
    }
    function removeEdge() {
        removeEdges(edge => graphEdgeKey(edge) === selectedEdge);
    }
    /** The menu sits at the pointer but stays on screen. */
    function openEdgeMenu(edge: string, x: number, y: number) {
        setSelectedEdge(edge);
        setPending(null);
        setPlucked(null);
        setEdgeMenu({edge, x: Math.round(Math.min(x, window.innerWidth - 228)), y: Math.round(Math.min(y, window.innerHeight - 132))});
    }
    function closeEdgeMenu() {
        setEdgeMenu(null);
        setSelectedEdge(null);
    }
    /** Wires one output to one input, whichever end the author started from. A wire lifted off an input moves:
     *  it leaves that input in the same edit, and put back where it came from it costs no document change. */
    function link(from: {node: string; port: string}, to: {node: string; port: string}) {
        if (disabled) return;
        if (wireRefusal(from, to) === 'trigger') {
            cancelPending();
            onError(new LogicNotice(shell('wireTrigger')));
            return;
        }
        const edge: ForgeGraphEdge = {from: {node: from.node, port: from.port}, to: {node: to.node, port: to.port}},
            {node, port} = to,
            occupied = document.graph.edges.find(row => row.to.node === node && row.to.port === port);
        const lifted = plucked ? document.graph.edges.find(row => graphEdgeKey(row) === plucked) : undefined;
        if (occupied && lifted && occupied === lifted) {
            setPending(null);
            setPlucked(null);
            return;
        }
        const attempted = attempt([
            ...(lifted ? [{command: 'behavior.disconnect', args: {from: lifted.from, to: lifted.to}}] : []),
            {command: 'behavior.connect', args: {from: edge.from, to: edge.to}}
        ]);
        if (attempted.ok) {
            setPending(null);
            setPlucked(null);
            setRepair(null);
            return;
        }
        const error = attempted.error;
        const target = positions.get(to.node)!,
            {node: id, choices} = proveBridge(edge.from, edge.to);
        setPending(null);
        setPlucked(null);
        if (choices.length) {
            placeChoices(choices, id, target.position);
            // A conversion that only reads the same value is applied at once; a narrowing changes which objects
            // arrive, so the author always picks it.
            if (choices.length === 1 && !choices[0].narrow) {
                onChange(choices[0].document);
                select([id]);
                setRepair(null);
                return;
            }
            setRepair({choices, base: document, node: id});
            return;
        }
        // A refused wire with no proven bridge was answered by the caller (logic-canvas linkPorts); what is left is a refusal the port rules do not explain.
        setRepair(null);
        onError(error);
    }
    /** Puts each repair's new card just left of the card it feeds; a narrowing's source set goes just left of its filter, clear of the cards already there. */
    function placeChoices(choices: readonly WireRepair[], id: string, beside: GraphPosition) {
        for (const choice of choices) placeRepairCards(choice, id, beside, rows);
    }
    /** A card whose module its receivers do not decide: offers the filter cards that narrow what reaches it to one kind (players or
     *  enemies), each already wired in; the author picks one in the same panel a refused wire opens. Only a narrowing that does decide the module is offered. */
    function repairBinding(nodeId: string): boolean {
        const row = positions.get(nodeId),
            port = row?.meta?.graph?.recipients?.input,
            edge = port && document.graph.edges.find(item => item.to.node === nodeId && item.to.port === port);
        if (disabled || !row || !edge) return false;
        const id = freshId(),
            choices = wireRepairSearch(document)
                .forBinding(edge, id, {x: 0, y: 0})
                .filter(choice => !graphBindingRefusal(choice.document, nodeId));
        if (!choices.length) return false;
        placeChoices(choices, id, row.position);
        setRepair({choices, base: document, node: id});
        return true;
    }
    /** With nothing in hand an input's own wire is what the click picks up; it stays in the document until it lands. */
    function selectPort(node: string, side: 'inputs' | 'outputs', port: string, connected: ForgeGraphEdge | undefined) {
        if (side === 'outputs') {
            setRepair(null);
            setSelectedEdge(null);
            setPlucked(null);
            setPending(pending?.node === node && pending.port === port ? null : {node, port});
        } else if (pending) link(pending, {node, port});
        else if (connected) pluck(connected);
        else pick(node);
    }
    /** Lifts a wire off its input; it stays in the document until it lands somewhere, is put back or is dropped. */
    function pluck(edge: ForgeGraphEdge) {
        setRepair(null);
        setSelectedEdge(null);
        setPlucked(graphEdgeKey(edge));
        setPending({node: edge.from.node, port: edge.from.port});
    }
    function cancelPending() {
        setPending(null);
        setPlucked(null);
        setRepair(null);
    }
    /** Inserting the reader or guard and both wires is one undoable edit. */
    function applyRepair(choice: WireRepair) {
        if (!repair || disabled || repair.base !== document) return;
        onChange(choice.document);
        select([repair.node]);
        setRepair(null);
    }
    function dismissRepair() {
        setRepair(null);
        setPending(null);
        setPlucked(null);
    }
    /** Cards dragged or nudged together land in one edit. */
    function moveNodes(moved: Record<string, GraphPosition>) {
        if (disabled || !Object.keys(moved).length) return;
        update(next => {
            for (const [id, position] of Object.entries(moved)) next.layout.nodes[id] = clampPoint(position);
        }, 'move-selection');
    }
    function nudge(dx: number, dy: number) {
        moveNodes(
            Object.fromEntries(
                selectedNodes.map(id => {
                    const row = positions.get(id)!;
                    return [id, {x: row.position.x + dx, y: row.position.y + dy}];
                })
            )
        );
    }
    /** A bend goes into the hop of the wire the caller found nearest, so the wire keeps its course. */
    function addBend(key: string, point: GraphPosition, hop: number) {
        if (disabled) return;
        const points = document.layout.reroutes?.[key] ?? [];
        if (points.length >= graphRerouteBudget) {
            onError(new LogicNotice(shell('bendBudget', {count: String(graphRerouteBudget)})));
            return;
        }
        update(next => {
            next.layout.reroutes = {...next.layout.reroutes, [key]: [...points.slice(0, hop), clampPoint(point), ...points.slice(hop)]};
        });
        setSelectedEdge(key);
        setSelectedBend({edge: key, index: hop});
    }
    function moveBend(key: string, index: number, point: GraphPosition) {
        if (disabled) return;
        update(next => {
            const points = [...next.layout.reroutes![key]];
            points[index] = clampPoint(point);
            next.layout.reroutes = {...next.layout.reroutes, [key]: points};
        });
    }
    function removeBend(key: string, index: number) {
        if (disabled) return;
        update(next => {
            const reroutes = {...next.layout.reroutes},
                points = (reroutes[key] ?? []).filter((_, at) => at !== index);
            if (points.length) reroutes[key] = points;
            else delete reroutes[key];
            next.layout.reroutes = reroutes;
        });
        setSelectedBend(null);
    }
    /** The same arrangement the official templates are written with, as one undoable edit; bend points drawn for the old places go with it.
     */
    async function arrange() {
        if (disabled || !rows.length) return;
        commandEnv.raised = undefined;
        const result = await behaviorCommands.batch(
            behaviorHost(
                () => latest.current,
                next => onChange(next),
                commandEnv
            ),
            [{command: 'behavior.arrange', args: {}}]
        );
        if (!result.ok) onError(commandEnv.raised ?? Error(result.error.message));
    }
    const permissions = useMemo(() => behaviorPermissions(document), [document]);
    const freshId = () => 'Node_' + crypto.randomUUID().replaceAll('-', '');
    /** Pasted cards keep their arrangement; given a point, their top-left card lands there. */
    function paste(fragment: GraphDocument, at?: GraphPosition) {
        if (disabled) return;
        try {
            const corners = Object.values(fragment.layout.nodes),
                offset =
                    at && corners.length
                        ? {x: Math.round(at.x - Math.min(...corners.map(row => row.x))), y: Math.round(at.y - Math.min(...corners.map(row => row.y)))}
                        : undefined;
            const result = pasteGraphNodes(withClipboardModules(document, fragment), fragment, freshId, offset);
            onChange(result.document);
            select(result.nodes);
        } catch (error) {
            onError(error);
        }
    }
    function duplicate() {
        if (selectedNodes.length) paste(copyGraphNodes(document, selectedNodes));
    }
    /** A hosted behaviour's locked trigger stays: the rest of the selection goes, and the author is told why that card did not. */
    function removeSelection(ids = selectedNodes) {
        if (disabled || !ids.length) return;
        const host = document.layout.host,
            kept = host && ids.includes(host.trigger) ? host : undefined,
            gone = kept ? ids.filter(id => id !== kept.trigger) : ids;
        if (kept) notify(shell('hostLocked', {name: hostName}), {id: 'logic-host'});
        if (!gone.length) return;
        const values = runCommands([{command: 'behavior.removeCards', args: {cards: gone}}]);
        if (!values) return;
        reportRemoved('cards', sweptWires(values));
        select(kept ? [kept.trigger] : []);
    }
    /** The hosted trigger listens to another event of the same host; the wires it cannot keep are named like any other removal. */
    function swapHost(event: {capabilityId: string; port: string}) {
        if (disabled) return;
        const values = runCommands([{command: 'behavior.swapHost', args: {capability: event.capabilityId, port: event.port}}]);
        if (values) reportRemoved('ports', sweptWires(values));
    }
    function groupSelection() {
        if (disabled || !selectedNodes.length) return;
        try {
            onChange(groupGraphNodes(document, selectedNodes, freshId(), text('newGroup')));
        } catch (error) {
            onError(error);
        }
    }
    /** One parameter value, from the inspector or the card. A structural parameter can reshape the card's ports, so it goes
     *  through `update` and the wires it takes away are counted. Repeated edits of one field merge into one undo step. */
    function setParameter(nodeId: string, parameterId: string, value: JsonValue | undefined) {
        if (disabled) return;
        const values = runCommands(
            [{command: 'behavior.setParameter', args: {node: nodeId, parameter: parameterId, ...(value === undefined ? {} : {value: JSON.stringify(value)})}}],
            'parameter:' + nodeId + ':' + parameterId
        );
        if (values) reportRemoved('ports', sweptWires(values), sweptValues(values));
    }
    function exposeInput(target: BehaviorInputTarget, inputId?: string, label?: string) {
        if (disabled) return;
        try {
            onChange(exposeBehaviorInput(document, target, inputId, label));
        } catch (error) {
            onError(error);
        }
    }
    function unexposeInput(target: BehaviorInputTarget) {
        if (disabled) return;
        try {
            onChange(removeBehaviorInputTarget(document, target));
        } catch (error) {
            onError(error);
        }
    }
    /** One literal typed into a free input, from the inspector or the card; the document refuses a value the port cannot take. */
    function setInput(nodeId: string, portId: string, value: JsonValue | undefined) {
        if (disabled) return;
        runCommands(
            [{command: 'behavior.setInput', args: {node: nodeId, input: portId, ...(value === undefined ? {} : {value: JSON.stringify(value)})}}],
            'input:' + nodeId + ':' + portId
        );
    }
    /** Picks the audio pack and one of its events for a play card. The chosen pack is copied into the behaviour, so
     *  renaming or deleting it in the library later leaves this behaviour playing it; packs no card uses any more leave with the pick. */
    async function pickAudio(nodeId: string, portId: string, source: 'mine' = 'mine') {
        if (disabled) return;
        const {showAudioPickerDialog} = await import('../audio/audio-picker-dialog.tsx');
        try {
            await pickLogicAudio(document, nodeId, portId, {
                signal: signal ?? new AbortController().signal,
                source,
                current: () => latest.current,
                pick: showAudioPickerDialog,
                change: (next, mergeKey) => {
                    const kept = new Set(next.graph.edges.map(graphEdgeKey));
                    reportRemoved(
                        'ports',
                        latest.current.graph.edges.filter(edge => !kept.has(graphEdgeKey(edge)))
                    );
                    onChange(next, mergeKey);
                }
            });
        } catch (error) {
            onError(error);
        }
    }
    /** One gate option of a trigger or effect option of an action, from the card or the inspector; undefined clears it.
     *  Repeated edits of one field merge into one undo step, like a parameter. */
    function setOption(nodeId: string, block: CardOptionBlock, field: string, value: JsonValue | undefined) {
        if (disabled) return;
        runCommands(
            [{command: 'behavior.setOption', args: {node: nodeId, option: field, ...(value === undefined ? {} : {value: JSON.stringify(value)})}}],
            'option:' + nodeId + ':' + block + ':' + field
        );
    }
    /** The whole cost group of an action card, from the inspector: the list is the edit, so adding,
     *  changing and removing a row are each one undoable change. */
    function setCost(nodeId: string, cost: GraphCost | undefined) {
        if (disabled) return;
        const items = (cost?.cost ?? []).map(row => ({...row.resource, amount: row.amount}));
        runCommands([{command: 'behavior.setCost', args: {node: nodeId, ...(cost?.cost_policy === 'none' ? {policy: 'none'} : {items})}}], 'cost:' + nodeId);
    }
    function promote(nodeId: string, parameterId: string, promoted: boolean) {
        try {
            onChange(setGraphNodePromotion(document, nodeId, parameterId, promoted));
        } catch (error) {
            onError(error);
        }
    }
    /** Places a card. With a wire in hand the search already chose the new card's port and the value type it starts with,
     *  and the wire is connected in the same edit from whichever end was held. */
    function place(capabilityId: string, bindingId: string, position: GraphPosition, wire?: PlacedWire) {
        if (disabled) return;
        const id = wire?.existingNode ?? freshId();
        try {
            onChange(placeCard(document, capabilityId, bindingId, id, position, wire));
            recordRecentCapability(capabilityId);
            setPending(null);
            setPlucked(null);
            select([id]);
            if (wire?.existingNode) focusNode(id);
            else keepInView(position);
        } catch (error) {
            onError(error);
        }
    }
    /** Where a card the editor positions itself lands: the asked point, or just below the cards already there.
     *  A point the author dropped on is kept as it is. */
    const spot = (position: GraphPosition, height = 120) => freeSpot(rows, position, height, nodeWidth);
    /** The two ends of a wire on the canvas, as the insert search reads them. */
    function wireEnds(edge: ForgeGraphEdge): {from: WirePort; to: HeldWire} | undefined {
        const output = portOf(edge.from, 'outputs'),
            to = heldWire({...edge.to, side: 'inputs'});
        return output && to ? {from: {node: edge.from.node, port: output}, to} : undefined;
    }
    /** Whether a library card can go into the middle of a wire; asked of the graph without it, since the card replaces it. */
    function insertion(capability: CapabilityDefinition, edge: ForgeGraphEdge): WireInsertion {
        const ends = wireEnds(edge);
        if (!ends) return {refusal: 'type'};
        const key = graphEdgeKey(edge),
            graph = {...document.graph, edges: document.graph.edges.filter(row => graphEdgeKey(row) !== key)};
        return insertionWire(capability, ends.from, ends.to, graph, wiring.execution, 'Node_candidate');
    }
    /** Splits a wire with a new card, one undoable edit. */
    function insert(
        capabilityId: string,
        bindingId: string,
        edge: ForgeGraphEdge,
        position: GraphPosition,
        match: Exclude<WireInsertion, {refusal: WireRefusal}>
    ) {
        if (disabled) return;
        const id = freshId();
        try {
            onChange(insertCard(document, edge, capabilityId, bindingId, id, position, match));
            recordRecentCapability(capabilityId);
            setSelectedEdge(null);
            setEdgeMenu(null);
            select([id]);
        } catch (error) {
            onError(error);
        }
    }
    async function clipboard(read = false) {
        try {
            if (read) {
                const snapshot = document,
                    raw = await navigator.clipboard.readText();
                if (latest.current === snapshot) paste(parseGraphDocument(raw));
            } else await navigator.clipboard.writeText(JSON.stringify(copyGraphNodes(document, selectedNodes)));
        } catch (error) {
            onError(error);
        }
    }
    /** A module reference node, and the module body when this document is one. */
    const moduleNode = chosen && isBehaviorModuleCapability(chosen.node.capabilityId) ? chosen.node : null;
    const moduleBody = useMemo(() => {
        try {
            return isBehaviorModule(document) ? readBehaviorModule(document) : null;
        } catch {
            return null;
        }
    }, [document]);
    async function finishModuleSave(ports: BehaviorModulePortTexts, name: string) {
        if (disabled || !selectedNodes.length) return;
        const parent = latest.current,
            members = [...selectedNodes];
        try {
            const module = createBehaviorModule(parent, {nodes: members, name, ports});
            await saveBehaviorModule(module.document, signal);
            onModulesSaved?.();
            onChange(foldBehaviorModule(parent, members, module));
            select([]);
            notify(moduleText('save'), {type: 'success', id: 'logic-module'});
        } catch (error) {
            onError(error);
        }
    }
    /** One port's name or description; ids, types and order stay. */
    function renameModulePort(key: string, text: {name: string; label: string}) {
        if (disabled || !moduleBody) return;
        try {
            onChange(renameBehaviorModulePorts(moduleBody.document, {[key]: text}).document, 'module-port:' + key);
        } catch (error) {
            onError(error);
        }
    }
    /** Opens a copy of a module in its own document; editing that copy does not change this behaviour. */
    async function openModule(module?: BehaviorModuleDefinition) {
        const target = module ?? (moduleNode ? behaviorModuleCopy(latest.current, moduleNode.capabilityId) : undefined);
        if (!target) return;
        try {
            onOpenDocument(await editableBehaviorModuleKey(target, signal));
        } catch (error) {
            onError(error);
        }
    }
    return {
        document,
        disabled,
        registry,
        statuses,
        rows,
        positions,
        names,
        missingFields,
        pending,
        pendingPort,
        selectedEdge,
        chosenEdge,
        plucked,
        edgeMenu,
        removed,
        setRemoved,
        repair,
        moduleDialog,
        setModuleDialog,
        pickAudio,
        selectedNodes,
        chosen,
        relations,
        execution: wiring.execution,
        flash,
        permissions,
        moduleNode,
        moduleBody,
        fitGraph,
        viewCentre,
        centreOn,
        portOf,
        portLabel,
        select,
        pick,
        clearSelection,
        selectAll,
        rename,
        pickEdge,
        focusEdge,
        focusNode,
        reveal,
        inspect,
        editName,
        update,
        removeEdges,
        removeEdge,
        openEdgeMenu,
        closeEdgeMenu,
        link,
        pluck,
        selectPort,
        cancelPending,
        setPending,
        wireRefusal,
        bridgeFor,
        proveBridge,
        heldWire,
        candidate,
        selectedBend,
        setSelectedBend,
        addBend,
        moveBend,
        removeBend,
        arrange,
        applyRepair,
        dismissRepair,
        repairBinding,
        moveNodes,
        nudge,
        paste,
        duplicate,
        removeSelection,
        swapHost,
        groupSelection,
        runCommands,
        setParameter,
        setInput,
        exposeInput,
        unexposeInput,
        setOption,
        setCost,
        hosted,
        promote,
        place,
        insertion,
        insert,
        spot,
        clipboard,
        finishModuleSave,
        renameModulePort,
        openModule,
        modulePorts: () => (moduleBody ? behaviorModulePorts(moduleBody.document) : []),
        onChange,
        onError,
        signal,
        latest
    };
}
