import type {GraphResourceKind} from '../../forge/generated/wire.ts';
import {behaviorDisplayName} from '../../forge/behavior-name.ts';
import {createListeners} from '../../forge/lib/listeners.ts';
import {createContext, memo, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore} from 'react';
import {useQuery} from '@tanstack/react-query';
import {audioIdFromValue, audioParameterPurpose, readableAudioCatalog, resolveAudioSelection} from '../audio/audio-selection.ts';
import {audioFieldIndexQuery} from './logic-sound-source.ts';
import type {MutableRefObject, ReactNode} from 'react';
import '@xyflow/react/dist/base.css';
// 画布自己的样式跟着画布走：行为编辑器与各宿主页的覆盖层都用这一份。
import './logic-editor.css';
import {isTextResource} from '../../forge/text-resource.ts';
import {
    Background,
    BackgroundVariant,
    ConnectionMode,
    Handle,
    MiniMap,
    Position,
    ReactFlow,
    SelectionMode,
    ViewportPortal,
    useKeyPress,
    useNodesInitialized,
    useReactFlow,
    useStore,
    useStoreApi,
    useUpdateNodeInternals
} from '@xyflow/react';
import type {
    Connection,
    ConnectionLineComponentProps,
    Edge as FlowEdge,
    EdgeProps,
    FinalConnectionState,
    Node as FlowNode,
    NodeChange,
    NodeProps,
    OnConnectStartParams,
    ReactFlowState
} from '@xyflow/react';
import {
    AlignLeft,
    Anchor,
    ArrowLeftRight,
    ArrowRight,
    Box,
    ChevronDown,
    ClipboardPaste,
    Copy,
    CopyPlus,
    Database,
    Filter,
    Frame,
    LayoutGrid,
    Layers,
    LocateFixed,
    LogIn,
    Map as MapIcon,
    Maximize,
    Minus,
    Plug,
    Plus,
    Puzzle,
    Radio,
    Radius,
    Search,
    SlidersHorizontal,
    Spline,
    Sword,
    Trash2,
    TriangleAlert,
    X,
    Zap
} from 'lucide-react';
import type {LucideIcon} from 'lucide-react';
import type {CapabilityDefinition, ForgeGraphEdge as GraphEdge, GraphParameter, GraphPort, JsonValue} from '../../forge/contracts.ts';
import {entityKindsText} from '../../forge/binding-selection.ts';
import {copyGraphNodes, graphEdgeKey, type GraphDocument, type GraphHost, type GraphPosition} from '../../forge/graph-document.ts';
import {customSoundKey, customSoundReference, type CustomSound} from '../../forge/custom-sound.ts';
import {forgeControlKindIds} from '../../forge/control-lowering.ts';
import {forgeGraphIssueCodes} from '../../forge/graph.ts';
import {authoringLibrary, authoringLibrarySubject, libraryTopicRank} from './logic-library.ts';
import {
    authorPorts,
    freeSpot,
    maybeMissing,
    narrowingKinds,
    wireActivationIssue,
    type HeldWire,
    type NarrowingSource,
    type WireInsertion,
    type WireMatch,
    type WireRefusal
} from './logic-wiring.ts';
import {hostEventIsHolder, hostEventName, hostEvents} from './logic-host.ts';
import {useBehaviorHostName} from './behavior-fit.ts';
import {cardOptionSummaryParts} from './logic-card-option-rows.ts';
import type {LogicProblem} from './logic-problems.tsx';
import {logicText as text} from './logic-copy.ts';
import {itemResourceName, resourceEntryLabel} from './resource-picker-dialog.tsx';
import {
    cardResourceKinds,
    knownResourceEntry,
    levelResourceScope,
    requestResourceEntries,
    resourceEntriesVersion,
    subscribeResourceEntries
} from './resource-data.ts';
import {HostLevelContext, MapObjectAddressField, useMapObjectChoiceLabels} from './logic-address-field.tsx';
import {isObjectiveChoiceField, objectiveFieldChoices} from './logic-objective-choices.ts';
import {isTerminalSlotField, terminalSlotChoices} from './logic-terminal-slot-field.tsx';
import {mapObjectPlacementCategories, needsMapObjectSelection, prepareMapObjectPlacement} from './logic-address-placement.ts';
import {logicShellText as shell} from './logic-shell-copy.ts';
import {getLanguage, hasMessage, t} from '../../shared/i18n/i18n.ts';
import {useLanguage} from '../../shared/i18n/use-language.ts';
import {
    nodeCopy,
    nodeEdgeLabel,
    nodeOptionLabel,
    nodeParameterLabel,
    nodePortHelp,
    nodePortLabel,
    nodePortMismatch,
    nodePortType,
    nodeUnit
} from '../../forge/logic-node-copy.ts';
import {isTickUnit, secondsText} from '../../forge/tick-time.ts';
import {isBehaviorModuleCapability} from '../../forge/behavior-module.ts';
import {behaviorModuleText as moduleText} from './behavior-module-copy.ts';
import {RichTooltip, SimpleTooltip, Tooltip, TooltipTrigger, TooltipContent} from '../../shared/ui/tooltip.tsx';
import {CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, PlacementSearch} from '../../shared/ui/command.tsx';
import {Button, IconButton} from '../../shared/ui/button.tsx';
import {Badge} from '../../shared/ui/badge.tsx';
import {Input} from '../../shared/ui/input.tsx';
import {Kbd} from '../../shared/ui/kbd.tsx';
import {DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, PointMenu} from '../../shared/ui/menu.tsx';
import {Toolbar, ToolbarSeparator} from '../../shared/ui/toolbar.tsx';
import {DialogShell} from '../../shared/editor/dialog-shell.tsx';
import {useClearSpot} from './logic-clear-spot.ts';
import {inactiveInputs} from './logic-inactive-inputs.ts';
import {readLogicFile} from './logic-files.ts';
import {LogicNotice} from './logic-errors.ts';
import {cn} from '../../shared/lib/utils.ts';
import type {nativeEquipmentFlows} from '../../forge/equipment/native-equipment-flow.ts';
import {NativeFlowBlock} from './native-flow-block.tsx';
import {focusEditorField} from '../../shared/editor/inspector.tsx';
import {createWirePathSnapshot, wireCrosses, wireMidpoint, wireNearest, wirePath, wirePathMidpoint, type WirePathShape} from './logic-layout.ts';
import type {WireObstacle} from './logic-wire-route.ts';
import {cardParameters, portRowCentre, miniMapThreshold, controlsReserve, canvasMargin, openZoom} from './logic-card-geometry.ts';
import {isEditableTarget as editable, nodeHeight, nodeWidth, portKind, portRows, type LogicWorkspaceState, type PortKind} from './logic-workspace.tsx';

const kindIcons: Record<string, LucideIcon> = {
    trigger: Zap,
    selector: Radius,
    condition: Filter,
    modifier: SlidersHorizontal,
    control: AlignLeft,
    action: Sword,
    variable: Database,
    state: Box,
    event: Radio,
    component: Puzzle,
    module: Layers
};
const hostChip =
    'inline-flex shrink-0 items-center gap-[3px] rounded-key bg-accent/16 px-[5px] text-[10.5px] font-medium leading-4 text-accent-ink [&>svg]:size-2.5';
export const kindIcon = (kind: string | undefined) => kindIcons[kind ?? ''] ?? Box;
/**
 * The design has six card colours (ui.css, "Card kinds") and the graph has eleven kinds, so the ones
 * that read the same on the canvas share one: a modifier shapes the flow, and the kinds that are pure
 * data carry no colour of their own rather than borrowing one that means something else.
 */
const kindColour: Record<string, string> = {
    trigger: 'text-kind-trigger',
    selector: 'text-kind-selector',
    condition: 'text-kind-condition',
    modifier: 'text-kind-flow',
    action: 'text-kind-action',
    module: 'text-kind-module'
};
/** The kind icon every list, card and inspector head starts with, at the kit's 16px icon size. */
export function KindMark({kind, className}: {kind: string | undefined; className?: string}) {
    const Icon = kindIcon(kind);
    return <Icon aria-hidden="true" strokeWidth={2} data-kind={kind} className={cn('size-4 shrink-0', kindColour[kind ?? ''] ?? 'text-fg-3', className)} />;
}
/** The short kind names the chips, group titles and quick add use; the long ones stay in `logic.<kind>`. */
export function kindLabel(kind: string): string {
    switch (kind) {
        case 'trigger':
            return shell('kindTrigger');
        case 'selector':
            return shell('kindSelector');
        case 'condition':
            return shell('kindCondition');
        case 'modifier':
            return shell('kindModifier');
        case 'control':
            return shell('kindControl');
        case 'action':
            return shell('kindAction');
        case 'module':
            return shell('kindModule');
        default:
            return text(kind as 'variable');
    }
}
export const cardKind = (capabilityId: string, kind: string | undefined) => (isBehaviorModuleCapability(capabilityId) ? 'module' : kind);
/** What a library row names under the card: the first two things the author wires or sets. */
export function portSummary(capability: CapabilityDefinition) {
    const graph = capability.graph;
    if (!graph) return '';
    return [
        ...graph.inputs.filter(port => port.type !== 'execution').map(port => nodePortLabel(port, capability.id)),
        ...graph.parameters.map(parameter => nodeParameterLabel(capability.id, parameter.id))
    ]
        .slice(0, 2)
        .join(' · ');
}
/** A port's name, what it holds and its unit, in player words. An option port adds the name of its option set —
 *  the words the set's own picker uses — and the set, payload and schema ids themselves are never printed. */
const enumSetName = (port: GraphPort) =>
    port.type === 'enum' && port.schema && hasMessage('logic.option.enum_set.' + port.schema) ? t('logic.option.enum_set.' + port.schema) : '';
const portTitle = (port: GraphPort, capabilityId: string) =>
    [
        ...new Set(
            [
                nodePortLabel(port, capabilityId),
                port.label,
                nodePortType(port),
                port.unit && nodeUnit(isTickUnit(port.unit) ? 's' : port.unit),
                enumSetName(port)
            ].filter(Boolean)
        )
    ].join(' · ');
/** Why a held wire cannot land on a port or a card, in a few words. */
export function refusalText(refusal: WireRefusal): string {
    switch (refusal) {
        case 'type':
            return shell('wireType');
        case 'kind':
            return shell('wireKind');
        case 'missing':
            return shell('wireMissing');
        case 'address':
            return t('logic.wiring.addressFirst');
        case 'trigger':
            return shell('wireTrigger');
        case 'typeFirst':
            return shell('wireTypeFirst');
    }
}
/** Explain the actual refusal with the two cards' resolved values, rather than calling a mixed target a list problem. */
function connectionRefusalText(ws: LogicWorkspaceState, from: WireEnd, to: WireEnd, refusal: WireRefusal): string {
    const output = ws.portOf(from, 'outputs'),
        input = ws.portOf(to, 'inputs');
    if (refusal === 'type' && output && input) return nodePortMismatch(output, input);
    if (refusal === 'trigger') {
        const execution = new Map(
            ws.rows.map(row => [row.node.id, new Set((row.meta?.graph?.outputs ?? []).filter(port => port.type === 'execution').map(port => port.id))])
        );
        const issue = wireActivationIssue(ws.document.graph, execution, {from, to});
        if (issue)
            return t('logic.wiring.triggerContext', {
                trigger: ws.names.get(issue.params.trigger) ?? '',
                card: ws.names.get(issue.node ?? to.node) ?? '',
                source: ws.names.get(from.node) ?? ''
            });
    }
    if (refusal === 'kind' && output && input) {
        const source = ws.positions.get(from.node)?.node.capabilityId,
            target = ws.positions.get(to.node)?.node.capabilityId;
        if (source === 'forge.trigger.weapon.charge_state' && output.id === 'equipment' && input.entityKinds?.includes('gtfo.player'))
            return t('logic.wiring.chargeUseActor');
        if (target === 'forge.action.map.alarm' && input.id === 'source' && output.entityKinds?.includes('gtfo.map_object.door'))
            return t('logic.wiring.alarmDoorSource');
        return (
            t('logic.wiring.kindMismatch', {offered: entityKindsText(output.entityKinds), accepted: entityKindsText(input.entityKinds)}) +
            (maybeMissing(output, source ?? '') ? ' ' + t('logic.wiring.maybeMissing') : '')
        );
    }
    // A card without a step of its own (a query) has nowhere to put a when-present check.
    if (refusal === 'missing' && !ws.positions.get(to.node)?.meta?.graph?.inputs.some(port => port.type === 'execution')) return shell('wireMissingQuery');
    return refusalText(refusal);
}
/** Moves the keyboard to one field of a card's inspector once that card's page has rendered (it was usually just selected). */
export function focusInspectorField(nodeId: string, field: string) {
    let tries = 15;
    const attempt = () => {
        if (focusEditorField(window.document.querySelector<HTMLElement>(`[data-node-inspector="${CSS.escape(nodeId)}"]`), field) || --tries <= 0) return;
        requestAnimationFrame(attempt);
    };
    requestAnimationFrame(attempt);
}
const bridgeHint = (names: readonly string[]) => (names.length === 1 ? shell('wireBridgeVia', {name: names[0]}) : shell('wireBridgeHint'));
/** What a repair is called: the one card it adds, or for a narrowing both cards and what they keep. */
const repairName = (choice: {capability: CapabilityDefinition; narrow?: NarrowingSource}) =>
    choice.narrow
        ? t('logic.wiring.narrowVia', {source: nodeCopy(choice.narrow.capability).name, filter: nodeCopy(choice.capability).name})
        : nodeCopy(choice.capability).name;
/** Reject with the same player wording as the port hint, before a low-level connection error loses its cause. A refused wire
 *  goes on only when a bridge card is proven for it (the drop's own proof, cached): a cheap candidate that fails its proof is no bridge. */
function linkPorts(ws: LogicWorkspaceState, from: WireEnd, to: WireEnd) {
    const refusal = ws.wireRefusal(from, to);
    if (refusal && (refusal === 'trigger' || !ws.proveBridge(from, to).choices.length)) {
        ws.cancelPending();
        ws.onError(
            new LogicNotice(
                t('glance.labelValue', {
                    label: `${ws.names.get(from.node) ?? t('logic.unknownCard')} · ${ws.portLabel(from, 'outputs')} → ${ws.names.get(to.node) ?? t('logic.unknownCard')} · ${ws.portLabel(to, 'inputs')}`,
                    value: connectionRefusalText(ws, from, to, refusal)
                })
            )
        );
        return;
    }
    ws.link(from, to);
}
const noSubscribe = () => () => {};
/** A card band is one line wide, so anything it prints stops at the width a card can actually show. */
const clipValue = (text: string) => (text.length > 14 ? text.slice(0, 13) + '…' : text);
/** A card prints a short value; the inspector holds the full field. An audio clip reads as the name its author gave
 *  it in this behaviour, never its internal id. */
export function valueText(
    field: Pick<GraphParameter | GraphPort, 'id' | 'type' | 'unit'> & {resourceKind?: string; set?: string; schema?: string},
    value: JsonValue | undefined,
    audio?: readonly CustomSound[],
    capabilityId?: string,
    choices?: ReadonlyMap<string, string>
): string {
    if (value === undefined || value === null || value === '') return '—';
    if (isTextResource(value)) return clipValue(value.texts[value.primaryLanguage] ?? '');
    if (choices?.has(String(value))) return clipValue(choices.get(String(value))!);
    if (field.type === 'object-address') return t('logic.resourceChosen');
    if (capabilityId && isObjectiveChoiceField(capabilityId, field.id))
        return clipValue(objectiveFieldChoices(capabilityId, field.id, null).find(row => row.value === String(value))?.label ?? t('logic.resourceChosen'));
    if (typeof value === 'boolean') return nodeOptionLabel(field, value, capabilityId);
    if (typeof value === 'number') return isTickUnit(field.unit) ? secondsText(value) + ' ' + nodeUnit('s') : String(value);
    if (typeof value === 'string') {
        if (field.type === 'resource') {
            const entry = field.resourceKind ? knownResourceEntry(field.resourceKind, value) : undefined;
            return entry ? clipValue(resourceEntryLabel(entry, field.resourceKind as GraphResourceKind, getLanguage())) : t('logic.resourceChosen');
        }
        return field.type === 'enum' ? nodeOptionLabel(field, value, capabilityId) : clipValue(value);
    }
    if (field.resourceKind === 'audio') {
        const reference = customSoundReference(value),
            clip = reference && audio?.find(row => customSoundKey(row.reference) === customSoundKey(reference));
        return clip ? clipValue(clip.name) : t('logic.customAudio.missingShort');
    }
    if (Array.isArray(value)) {
        // A direction or position reads as its three numbers; a list reads as its values while they fit the band, else as its size.
        if (field.type === 'vector3' && value.length === 3 && value.every(axis => typeof axis === 'number'))
            return clipValue(value.map(axis => String(Number((axis as number).toFixed(2)))).join(', '));
        const joined = value.map(item => valueText(field, item, audio)).join(t('logic.structuredField.listSeparator'));
        return value.length && joined.length <= 14 ? joined : t('logic.structuredField.itemCount', {count: value.length});
    }
    if (typeof value.id === 'string') {
        // A picked game resource reads as its name; until its table is read, a plain table number shows and an address does not.
        if (field.resourceKind === 'item') return clipValue(itemResourceName(value.id));
        const entry = field.resourceKind ? knownResourceEntry(field.resourceKind, value.id) : undefined;
        if (entry) return clipValue(resourceEntryLabel(entry, field.resourceKind as GraphResourceKind, getLanguage()));
        return /^\d+$/.test(value.id) ? '#' + value.id : t('logic.resourceChosen');
    }
    return '…';
}
export function PortMark({port, connected}: {port: GraphPort | undefined; connected: boolean}) {
    const kind = portKind(port);
    return (
        <i className="logic-port-mark" data-port-kind={kind} data-on={connected} aria-hidden="true">
            {kind === 'exec' && (
                <svg viewBox="0 0 10 10">
                    <path d="M1.5 1 L9 5 L1.5 9 Z" />
                </svg>
            )}
        </i>
    );
}
/** The zoom the status bar prints; it reads React Flow's camera, so it sits under the same provider as the canvas. */
export function LogicZoomStatus() {
    const zoom = useStore(state => state.transform[2]);
    return <span className="max-lg:hidden">{shell('zoomStatus', {zoom: String(Math.round(zoom * 100))})}</span>;
}

interface CanvasProps {
    ws: LogicWorkspaceState;
    problems?: readonly LogicProblem[];
    onUndo?: (redo?: boolean) => void;
    onUseTemplate?: () => void;
    onOpenDocument?: (document: GraphDocument) => void;
    /** Filled by the canvas: opens quick add under the pointer (or near the top middle), with a search typed or from an unwired port. */
    addRef?: MutableRefObject<((request?: AddRequest) => void) | null>;
    /** 登记「缩放回 100%」，让画布外的按键与命令面板也能用。 */
    zoomRef?: MutableRefObject<(() => void) | null>;
    children?: ReactNode;
}
/** What an outside control asks quick add for: a search already typed, or a card that wires to this port. */
export interface AddRequest {
    query?: string;
    from?: {node: string; port: string; side: 'inputs' | 'outputs'};
}
type End = {node: string; port: string; side: 'inputs' | 'outputs'};
type PlacementView = ReturnType<ReturnType<typeof useStoreApi>['getState']>;
function canvasView(view: PlacementView) {
    const stage = view.domNode?.getBoundingClientRect();
    const width = stage && stage.width > 0 ? stage.width : view.width,
        height = stage && stage.height > 0 ? stage.height : view.height;
    let left = 24;
    const right = width - 24;
    const library = (
        view.domNode?.closest('[data-behavior-overlay-editor]')?.querySelector('aside') ??
        view.domNode?.closest('[data-slot=editor-shell]')?.querySelector('[data-slot=editor-library-float]')
    )?.getBoundingClientRect();
    // 中等屏幕的卡片库（地图覆盖层和独立行为页）浮在画布左侧；可见范围从它的右边算起。
    if (stage && library && library.left <= stage.left && library.right > stage.left) left = Math.max(left, library.right - stage.left + 24);
    return {left, right, top: 24, bottom: height - 24};
}
/** 新卡优先落在视口内的空位；卡片四周留出端口的操作空间。从输出拉出向右放，从输入拉出向左放。 */
export function canvasCardPosition(ws: LogicWorkspaceState, view: PlacementView, at: GraphPosition, height: number, end?: End): GraphPosition {
    const gap = 40,
        [x, y, zoom] = view.transform;
    const cards = ws.rows.map(row => ({position: row.position, height: Math.max(row.height, view.nodeLookup.get(row.node.id)?.measured.height ?? 0)}));
    const anchor = end && ws.positions.get(end.node);
    const visible = canvasView(view),
        left = (visible.left - x) / zoom,
        top = (visible.top - y) / zoom,
        right = (visible.right - x) / zoom - nodeWidth,
        bottom = (visible.bottom - y) / zoom - height;
    const minX = anchor && end.side === 'outputs' ? Math.max(left, anchor.position.x + nodeWidth + gap) : left;
    const maxX = anchor && end.side === 'inputs' ? Math.min(right, anchor.position.x - nodeWidth - gap) : right;
    const clear = (point: GraphPosition) =>
        cards.every(
            card =>
                point.x >= card.position.x + nodeWidth + gap ||
                point.x + nodeWidth + gap <= card.position.x ||
                point.y >= card.position.y + card.height + gap ||
                point.y + height + gap <= card.position.y
        );
    if (minX <= maxX && top <= bottom) {
        const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
        const xs = [
            clamp(at.x, minX, maxX),
            minX,
            maxX,
            ...cards.flatMap(card => [card.position.x - nodeWidth - gap, card.position.x + nodeWidth + gap])
        ].filter(value => value >= minX && value <= maxX);
        const ys = [
            clamp(at.y, top, bottom),
            top,
            bottom,
            ...cards.flatMap(card => [card.position.y - height - gap, card.position.y + card.height + gap])
        ].filter(value => value >= top && value <= bottom);
        let best: GraphPosition | undefined,
            distance = Infinity;
        for (const x of xs)
            for (const y of ys) {
                const point = {x: Math.round(x), y: Math.round(y)},
                    d = (x - at.x) ** 2 + (y - at.y) ** 2;
                if (d < distance && clear(point)) {
                    best = point;
                    distance = d;
                }
            }
        if (best) return best;
    }
    // 视口已经放满时在最近的空位落下，由放置入口把新卡带进视口，仍保留所有旧卡的位置。
    const position = freeSpot(
        cards,
        {
            x: anchor
                ? end.side === 'outputs'
                    ? Math.max(at.x, anchor.position.x + nodeWidth + gap)
                    : Math.min(at.x, anchor.position.x - nodeWidth - gap)
                : at.x,
            y: at.y
        },
        height,
        nodeWidth,
        gap
    );
    return clear(position) ? position : {x: position.x, y: Math.ceil(Math.max(position.y, ...cards.map(card => card.position.y + card.height + gap)))};
}

/** 卡片库与画布使用同一放置入口，避让属于创建这一笔编辑，不再另写一笔移动。 */
export function useCanvasPlacement(ws: LogicWorkspaceState): LogicWorkspaceState {
    const store = useStoreApi(),
        flow = useReactFlow();
    const spot = (at: GraphPosition, height = 120) => canvasCardPosition(ws, store.getState(), at, height);
    // The cards an edit is about to add are revealed together with the card they were wired to, once the edit lands:
    // a card added off a port near the edge must not leave that port, or itself, outside the stage.
    // An edit that ended without changing the document (a refused wire, a choice still open) leaves nothing to reveal,
    // so a request only counts for the change that follows it at once.
    const reveal = useRef<{before: ReadonlySet<string>; with: readonly string[]; at: number} | null>(null);
    const expectReveal = (...neighbours: string[]) => {
        reveal.current = {before: new Set(ws.document.graph.nodes.map(node => node.id)), with: neighbours, at: performance.now()};
    };
    useEffect(() => {
        const pending = reveal.current;
        reveal.current = null;
        if (!pending || performance.now() - pending.at > 1000) return;
        const added = ws.document.graph.nodes.filter(node => !pending.before.has(node.id)).map(node => node.id);
        if (!added.length) return;
        requestAnimationFrame(() => {
            const view = store.getState(),
                {
                    transform: [x, y, zoom]
                } = view,
                visible = canvasView(view);
            const boxes = [...added, ...pending.with].flatMap(id => {
                const row = ws.positions.get(id);
                if (!row) return [];
                const measured = view.nodeLookup.get(id)?.measured;
                return [
                    {
                        left: row.position.x,
                        top: row.position.y,
                        right: row.position.x + (measured?.width ?? nodeWidth),
                        bottom: row.position.y + Math.max(row.height, measured?.height ?? 0)
                    }
                ];
            });
            if (!boxes.length) return;
            const inside = (box: (typeof boxes)[number]) =>
                box.left * zoom + x >= visible.left &&
                box.top * zoom + y >= visible.top &&
                box.right * zoom + x <= visible.right &&
                box.bottom * zoom + y <= visible.bottom;
            if (boxes.every(inside)) return;
            // Keep the author's zoom when everything fits at it; zoom out only as far as the cards need.
            const left = Math.min(...boxes.map(box => box.left)),
                top = Math.min(...boxes.map(box => box.top)),
                right = Math.max(...boxes.map(box => box.right)),
                bottom = Math.max(...boxes.map(box => box.bottom));
            const nextZoom = Math.max(
                Math.min(zoom, 0.85),
                Math.min(zoom, (visible.right - visible.left) / (right - left), (visible.bottom - visible.top) / (bottom - top))
            );
            void flow.setViewport({
                x: (visible.left + visible.right) / 2 - ((left + right) / 2) * nextZoom,
                y: (visible.top + visible.bottom) / 2 - ((top + bottom) / 2) * nextZoom,
                zoom: nextZoom
            });
        });
    }, [ws.document]);
    const place: LogicWorkspaceState['place'] = (capability, binding, at, wire) => {
        if (ws.disabled) return;
        const height = nodeHeight(ws.registry.getCapability(capability)),
            position = canvasCardPosition(ws, store.getState(), at, height, wire?.end);
        expectReveal(...(wire ? [wire.end.node] : []));
        ws.place(capability, binding, position, wire);
    };
    const insert: LogicWorkspaceState['insert'] = (capability, binding, edge, position, match) => {
        expectReveal(edge.from.node, edge.to.node);
        ws.insert(capability, binding, edge, position, match);
    };
    const link: LogicWorkspaceState['link'] = (from, to) => {
        expectReveal(from.node, to.node);
        ws.link(from, to);
    };
    const applyRepair: LogicWorkspaceState['applyRepair'] = choice => {
        const edge = ws.repair?.choices.includes(choice) ? choice.document.graph.edges.find(row => row.from.node === ws.repair!.node) : undefined;
        expectReveal(...(edge ? [edge.to.node] : []));
        ws.applyRepair(choice);
    };
    return {...ws, spot, place, insert, link, applyRepair};
}
type MenuEntry =
    | {type: 'separator'}
    | {type: 'header'; label: string}
    | {
          type?: 'item';
          id: string;
          label: string;
          icon?: LucideIcon;
          shortcut?: string;
          detail?: string;
          danger?: boolean;
          disabled?: boolean;
          checked?: boolean;
          data?: Record<`data-${string}`, string | boolean>;
          onSelect: () => void;
      };
/** Quick add at a canvas point; `from` is the held end of a wire, an output pulled forward or an input pulled back, and
 *  `insert` the wire a new card goes into the middle of. */
type Pop = {x: number; y: number; at: GraphPosition; from?: End; insert?: GraphEdge; category?: string; query?: string};
type DropTarget = {end: End; edge?: never} | {edge: GraphEdge; end?: never};
/** The card a quick-add row would place, drawn faintly where it lands, with the wires it would take. */
interface Ghost {
    position: GraphPosition;
    height: number;
    kind: string;
    name: string;
    from?: End;
    insert?: GraphEdge;
    inRow: number;
    outRow: number;
}
type WireEnd = {node: string; port: string};
/** A wire being dragged out of a port: a new wire from an output, one pulled back from a free input, or a wire lifted off its input. */
type Gesture = ({kind: 'out' | 'reverse'; edge?: never} | {kind: 'pluck'; edge: GraphEdge}) & {
    node: string;
    port: string;
    escaped: boolean;
    connected: boolean;
};
type CardNode = FlowNode<{id: string}, 'card'>;
type FrameNode = FlowNode<{group: string}, 'frame'>;
type BaseFlowNode = FlowNode<{flow: keyof typeof nativeEquipmentFlows}, 'base'>;
type AuxNode = FrameNode | BaseFlowNode;
type WireEdge = FlowEdge<{index: number; label: string}, 'wire'>;

/** Ports are React Flow handles named by side: `in:<port>` takes a wire, `out:<port>` gives one. */
const inHandle = (port: string) => 'in:' + port,
    outHandle = (port: string) => 'out:' + port;
const handlePort = (handle: string) => handle.slice(handle.indexOf(':') + 1);
/** Where a port's wire ends, in graph space, from what React Flow measured of the card and the port. */
function anchorOf<NodeType extends FlowNode, EdgeType extends FlowEdge>(
    state: ReactFlowState<NodeType, EdgeType>,
    node: string,
    handle: string
): GraphPosition | null {
    const internal = state.nodeLookup.get(node);
    if (!internal) return null;
    const input = handle.startsWith('in:'),
        bounds = internal.internals.handleBounds?.[input ? 'target' : 'source']?.find(row => row.id === handle);
    if (!bounds) return null;
    const {x, y} = internal.internals.positionAbsolute;
    return {x: x + bounds.x + (input ? 0 : bounds.width), y: y + bounds.y + bounds.height / 2};
}

// --- Interaction store -----------------------------------------------------------------------
// Everything here changes on plain hover and gesture feedback (a held wire, a
// dragged bend, a cut in progress) — far more often than the document itself. Earlier this all sat
// in CanvasContext, so every one of those changes re-rendered every card and wire through the one
// context value. A card or wire now reads only the slice of this store that names its own id, so a
// hover that lights up two cards actually re-renders two cards, not the whole graph.
interface Interaction {
    held: (WireEnd & {side: 'inputs' | 'outputs'}) | null;
    refusals: Map<string, WireRefusal | null>;
    bridges: Map<string, string[]>;
    fitting: Set<string>;
    reverse: WireEnd | null;
    pending: WireEnd | null;
    bendDrag: {edge: string; index: number; point: GraphPosition} | null;
    cutEdges: Set<string>;
    ghostEdge: string | null;
    selectedEdge: string | null;
    selectedBend: {edge: string; index: number} | null;
    plucked: string | null;
    relations: {cards: Set<string>; edges: Set<string>};
    /** The card, port or wire a problem just opened (it clears itself): in the store, not read through `wsRef`, because it changes no document and the memoized cards and wires would never redraw for it. */
    flash: LogicWorkspaceState['flash'];
}
const emptyInteraction: Interaction = {
    flash: null,
    held: null,
    refusals: new Map(),
    bridges: new Map(),
    fitting: new Set(),
    reverse: null,
    pending: null,
    bendDrag: null,
    cutEdges: new Set(),
    ghostEdge: null,
    selectedEdge: null,
    selectedBend: null,
    plucked: null,
    relations: {cards: new Set(), edges: new Set()}
};
function createInteractionStore() {
    let state = emptyInteraction;
    const {subscribe, emit} = createListeners();
    return {
        get: () => state,
        set(next: Interaction) {
            state = next;
            emit();
        },
        subscribe
    };
}
type InteractionStore = ReturnType<typeof createInteractionStore>;
const shallowEqual = <T extends object>(a: T, b: T): boolean => {
    if (a === b) return true;
    const record = a as Record<string, unknown>,
        other = b as Record<string, unknown>,
        keys = Object.keys(record);
    return keys.length === Object.keys(other).length && keys.every(key => Object.is(record[key], other[key]));
};
/** A selector hook with a bail-out: `getSnapshot` only builds a new slice when the store's state
 *  itself changed, and keeps returning the old slice object while `equal` says nothing in it moved —
 *  that stable reference is what lets `useSyncExternalStore` skip the re-render entirely. */
function useInteractionSlice<T extends object>(store: InteractionStore, selector: (state: Interaction) => T): T {
    const cache = useRef<{state: Interaction; value: T} | null>(null);
    const getSnapshot = () => {
        const state = store.get();
        if (cache.current && cache.current.state === state) return cache.current.value;
        const value = selector(state);
        if (cache.current && shallowEqual(cache.current.value, value)) {
            cache.current = {state, value: cache.current.value};
            return cache.current.value;
        }
        cache.current = {state, value};
        return value;
    };
    return useSyncExternalStore(store.subscribe, getSnapshot, getSnapshot);
}
/** A stable function identity that always runs today's closure: passing `fn` itself through context
 *  would change identity (and so the context value) on every render that redefines it. */
function useStableCallback<Args extends unknown[], Result>(fn: (...args: Args) => Result): (...args: Args) => Result {
    const ref = useRef(fn);
    ref.current = fn;
    return useRef((...args: Args): Result => ref.current(...args)).current;
}
interface CardSlice {
    fit: boolean;
    dim: boolean;
    heldSide?: 'inputs' | 'outputs';
    refusals: Map<string, WireRefusal | null>;
    bridges: Map<string, string[]>;
    reverseNode?: string;
    reversePort?: string;
    pendingNode?: string;
    pendingPort?: string;
    related: boolean;
    flashCard: boolean;
    flashSide?: 'inputs' | 'outputs';
    flashPort?: string;
}
function selectCard(state: Interaction, id: string): CardSlice {
    const held = state.held,
        fit = !!held && state.fitting.has(id);
    return {
        fit,
        dim: !!held && held.node !== id && !fit,
        heldSide: held?.side,
        refusals: state.refusals,
        bridges: state.bridges,
        reverseNode: state.reverse?.node,
        reversePort: state.reverse?.port,
        pendingNode: state.pending?.node,
        pendingPort: state.pending?.port,
        related: state.relations.cards.has(id),
        flashCard: state.flash?.node === id,
        flashSide: state.flash?.node === id ? state.flash.port?.side : undefined,
        flashPort: state.flash?.node === id ? state.flash.port?.id : undefined
    };
}
interface WireSlice {
    bendPoint: {edge: string; index: number; point: GraphPosition} | null;
    cut: boolean;
    ghost: boolean;
    selected: boolean;
    plucked: boolean;
    selectedBendIndex: number | null;
    connected: boolean;
    flash: boolean;
}
function selectWire(state: Interaction, key: string, index: number | undefined): WireSlice {
    return {
        flash: index !== undefined && state.flash?.edge === index,
        bendPoint: state.bendDrag?.edge === key ? state.bendDrag : null,
        cut: state.cutEdges.has(key),
        ghost: state.ghostEdge === key,
        selected: state.selectedEdge === key,
        plucked: state.plucked === key,
        selectedBendIndex: state.selectedBend?.edge === key ? state.selectedBend.index : null,
        connected: state.relations.edges.has(key)
    };
}
// --- Canvas context: only the stable part ----------------------------------------------------
interface CanvasContextValue {
    wsRef: React.RefObject<LogicWorkspaceState>;
    interaction: InteractionStore;
    /** `in:<node>:<port>` / `out:<node>:<port>` → the edge on that port, built once per document.graph.edges change. */
    edgeIndex: ReadonlyMap<string, GraphEdge>;
    gesture: React.RefObject<Gesture | null>;
    nodeMenu: (event: React.MouseEvent, id: string) => void;
    bendMenu: (event: React.MouseEvent, key: string, index: number) => void;
    startBend: (event: React.PointerEvent<SVGCircleElement>, edge: GraphEdge, index: number) => void;
    moveBend: (event: React.PointerEvent<SVGCircleElement>) => void;
    finishBend: (event: React.PointerEvent<SVGCircleElement>, cancel?: boolean) => void;
    longPress: React.RefObject<{timer: number; x: number; y: number; fired: boolean} | null>;
    /** Opens the node search from a free port, beside its card. */
    addFrom: (end: End, anchor: Element) => void;
    /** Opens the node search to put a card into the middle of a wire. */
    insertInto: (edge: GraphEdge, clientX: number, clientY: number) => void;
    problems: ReadonlyMap<string, LogicProblem[]>;
    problemMenu: (event: React.MouseEvent, id: string) => void;
    /** Opens the list of events the hosted trigger can listen to instead, beside its chip. */
    hostEventMenu: (anchor: Element) => void;
}
const CanvasContext = createContext<CanvasContextValue | null>(null);
// Only wires subscribe to measured card geometry; dragging a card does not invalidate every card consumer.
const WireObstaclesContext = createContext<readonly WireObstacle[]>([]);
const noBends: readonly GraphPosition[] = [];
const noCardProblems = new Map<string, LogicProblem[]>();
const useCanvas = () => {
    const value = useContext(CanvasContext);
    if (!value) throw Error('Logic canvas context is unavailable');
    return value;
};

export function LogicCanvas({ws: workspace, problems = [], onUndo, onUseTemplate, onOpenDocument, addRef, zoomRef, children}: CanvasProps) {
    const ws = useCanvasPlacement(workspace);
    const {document, disabled, rows, names, selectedNodes, pending} = ws,
        language = useLanguage();
    const flow = useReactFlow<CardNode | AuxNode, WireEdge>(),
        store = useStoreApi<CardNode | AuxNode, WireEdge>();
    const wsRef = useRef(ws);
    wsRef.current = ws;
    const [interaction] = useState(createInteractionStore);
    const [fileOver, setFileOver] = useState(false);
    const [droppedFile, setDroppedFile] = useState<{document: GraphDocument; at: GraphPosition} | null>(null);
    const [menu, setMenu] = useState<{x: number; y: number; items: MenuEntry[]; label: string} | null>(null);
    const [pop, setPop] = useState<Pop | null>(null);
    // An input dragged back toward an output; an output in hand lives in ws.pending.
    const [reverse, setReverse] = useState<WireEnd | null>(null);
    const gesture = useRef<Gesture | null>(null);
    const lastPointer = useRef<{x: number; y: number} | null>(null),
        stage = useRef<HTMLElement>(null);
    // A held wire without a drag (picked with Enter) follows the pointer.
    const [pointer, setPointer] = useState<GraphPosition | null>(null);
    const spaceHeld = useKeyPress('Space');
    // Frame once after every card is measured; the first ResizeObserver batch may contain only one.
    // An empty document keeps its camera when the first card lands.
    // The overview map earns a button only on a graph too big to read at a glance; it opens on request so it never covers cards.
    const mapAvailable = rows.length > miniMapThreshold,
        [mapOpen, setMapOpen] = useState(false),
        showMiniMap = mapAvailable && mapOpen;
    const frameOnOpen = useRef(rows.length > 0),
        nodesInitialized = useNodesInitialized();
    useEffect(() => {
        if (!frameOnOpen.current || !nodesInitialized || !flow.viewportInitialized) return;
        frameOnOpen.current = false;
        const box = stage.current?.getBoundingClientRect();
        if (!box) return;
        // The whole graph opens when it fits at a readable size; otherwise the main line does: the trigger in the top left
        // corner and as much of the run that follows it as stays readable, never less than the first card it reaches.
        // The zoom controls (bottom left) and, when shown, the overview map (bottom right) are kept clear of cards.
        const graph = ws.document.graph,
            margin = canvasMargin,
            bottom = controlsReserve;
        const width = box.width - 2 * margin,
            height = box.height - margin - bottom;
        const reach = ws.document.nativeHook ? baseFlowReach : 0;
        const frame = (ids: string[] | null) => {
            const bounds = flow.getNodesBounds(
                ids ??
                    flow
                        .getNodes()
                        .filter(node => node.type === 'card')
                        .map(node => node.id)
            );
            return {x: bounds.x - reach, y: bounds.y, width: bounds.width + reach, height: bounds.height};
        };
        const zoomFor = (bounds: {width: number; height: number}) => Math.min(1, width / Math.max(1, bounds.width), height / Math.max(1, bounds.height));
        const entry = graph.entrypoints[0] ?? graph.nodes.find(node => ws.positions.get(node.id)?.meta?.kind === 'trigger')?.id ?? graph.nodes[0]?.id;
        let bounds = frame(null),
            zoom = zoomFor(bounds);
        if (zoom < openZoom && entry) {
            // The run in the order it reaches its cards.
            const run = [entry];
            for (let at = 0; at < run.length; at++)
                for (const edge of graph.edges)
                    if (edge.from.node === run[at] && !run.includes(edge.to.node) && ws.portOf(edge.from, 'outputs')?.type === 'execution')
                        run.push(edge.to.node);
            let shown = Math.min(2, run.length);
            while (shown < run.length && zoomFor(frame(run.slice(0, shown + 1))) >= openZoom) shown++;
            bounds = frame(run.slice(0, shown));
            zoom = Math.max(openZoom, zoomFor(bounds));
            void flow.setViewport({x: margin - bounds.x * zoom, y: margin - bounds.y * zoom, zoom});
            return;
        }
        void flow.setViewport({
            x: margin + Math.max(0, (width - bounds.width * zoom) / 2) - bounds.x * zoom,
            y: margin + Math.max(0, (height - bounds.height * zoom) / 2) - bounds.y * zoom,
            zoom
        });
    }, [nodesInitialized, flow.viewportInitialized]);
    const connected = (side: 'inputs' | 'outputs', node: string, port: string) =>
        document.graph.edges.find(edge =>
            side === 'inputs' ? edge.to.node === node && edge.to.port === port : edge.from.node === node && edge.from.port === port
        );
    // A held wire is checked once against every port on the other side: cards with a port that takes it light up, the rest dim.
    const held = reverse ? {...reverse, side: 'inputs' as const} : pending ? {...pending, side: 'outputs' as const} : null;
    const {refusals, bridges, fitting} = useMemo(() => {
        const refusals = new Map<string, WireRefusal | null>(),
            bridges = new Map<string, string[]>(),
            fitting = new Set<string>();
        if (held)
            for (const {node, meta} of rows)
                if (node.id !== held.node)
                    for (const port of authorPorts(meta?.graph?.[held.side === 'outputs' ? 'inputs' : 'outputs'] ?? [])) {
                        const end = {node: node.id, port: port.id},
                            from = held.side === 'outputs' ? held : end,
                            to = held.side === 'outputs' ? end : held,
                            key = node.id + ':' + port.id;
                        const refusal = ws.wireRefusal(from, to);
                        refusals.set(key, refusal);
                        if (refusal && refusal !== 'trigger') {
                            const choices = ws.bridgeFor(from, to).choices;
                            if (choices.length) bridges.set(key, choices.map(repairName));
                        }
                        if (refusal === null || bridges.has(key)) fitting.add(node.id);
                    }
        return {refusals, bridges, fitting};
    }, [held?.side, held?.node, held?.port, ws.bridgeFor, language]);

    // Cards and frames are React Flow nodes. Their places come from the document; a drag in progress overrides them until it lands as one edit.
    const [drag, setDrag] = useState<Record<string, GraphPosition> | null>(null);
    const [sizes, setSizes] = useState<Map<string, {width: number; height: number}>>(() => new Map());
    const placed = (id: string, position: GraphPosition) => drag?.[id] ?? position;
    const obstacles = useMemo<readonly WireObstacle[]>(
        () =>
            rows.map(row => ({
                ...placed(row.node.id, row.position),
                width: sizes.get(row.node.id)?.width ?? nodeWidth,
                height: sizes.get(row.node.id)?.height ?? row.height
            })),
        [rows, sizes, drag]
    );
    const frames = useMemo(
        () =>
            (document.layout.groups ?? []).flatMap(group => {
                const members = group.nodes
                    .map(id => ws.positions.get(id))
                    .filter(row => !!row)
                    .map(row => ({id: row.node.id, position: placed(row.node.id, row.position), height: row.height}));
                if (!members.length) return [];
                const x = Math.min(...members.map(row => row.position.x)) - 14,
                    y = Math.min(...members.map(row => row.position.y)) - 40;
                const right = Math.max(...members.map(row => row.position.x + nodeWidth)) + 14,
                    bottom = Math.max(...members.map(row => row.position.y + row.height)) + 14;
                return [{group, members: members.map(row => row.id), x, y, width: right - x, height: bottom - y}];
            }),
        [document.layout.groups, rows, drag]
    );
    // React Flow retains an unchanged internal node only while its author node keeps
    // the same reference. A drag changes the moved cards, not every card's data object.
    const cards = useMemo(
        () =>
            rows.map(
                ({node, position}): CardNode => ({
                    id: node.id,
                    type: 'card',
                    position,
                    data: {id: node.id},
                    selected: selectedNodes.includes(node.id),
                    draggable: !disabled,
                    dragHandle: '.logic-node-title',
                    measured: sizes.get(node.id)
                })
            ),
        [rows, selectedNodes.join('\n'), sizes, disabled]
    );
    // An equipment work's resident flow comes before the stage the card stands for: a block that stays beside it and cannot be moved or removed.
    const hook = document.nativeHook,
        hookCard = hook ? ws.positions.get(hook.node) : undefined,
        hookAt = hookCard ? placed(hookCard.node.id, hookCard.position) : undefined;
    const baseFlow = useMemo(
        (): BaseFlowNode[] =>
            hook && hookAt
                ? [
                      {
                          id: 'base-flow',
                          type: 'base',
                          position: {x: hookAt.x - baseFlowReach, y: hookAt.y},
                          data: {flow: hook.id},
                          draggable: false,
                          selectable: false,
                          connectable: false,
                          deletable: false,
                          focusable: false,
                          width: baseFlowWidth
                      }
                  ]
                : [],
        [hook?.id, hookAt?.x, hookAt?.y]
    );
    const nodes = useMemo(
        (): (CardNode | AuxNode)[] => [
            ...baseFlow,
            ...frames.map(
                ({group, x, y, width, height}): FrameNode => ({
                    id: 'frame:' + group.id,
                    type: 'frame',
                    position: {x, y},
                    width,
                    height,
                    data: {group: group.id},
                    selectable: false,
                    draggable: !disabled,
                    dragHandle: '[data-group-grip]',
                    zIndex: -1,
                    style: {pointerEvents: 'none'},
                    measured: {width, height}
                })
            ),
            ...cards.map(card => (drag?.[card.id] ? {...card, position: drag[card.id]} : card))
        ],
        [baseFlow, frames, cards, drag, disabled]
    );
    const edges = useMemo(
        () =>
            document.graph.edges.map((edge, index): WireEdge => {
                const label = nodeEdgeLabel(edge, names, ws.portLabel);
                return {
                    id: graphEdgeKey(edge),
                    type: 'wire',
                    source: edge.from.node,
                    sourceHandle: outHandle(edge.from.port),
                    target: edge.to.node,
                    targetHandle: inHandle(edge.to.port),
                    selectable: false,
                    focusable: false,
                    ariaLabel: label,
                    data: {index, label}
                };
                // portLabel is recreated by the workspace on every render. Its labels read
                // positions and names; depend on those values so an unrelated title edit
                // does not replace every wire and repeat React Flow's layout work.
            }),
        [document.graph.edges, names, ws.positions, language]
    );
    // A card looked up its own wire by scanning every edge on every port on every render; one lookup built
    // per edge-list change replaces that scan.
    const edgeIndex = useMemo(() => {
        const map = new Map<string, GraphEdge>();
        for (const edge of document.graph.edges) {
            map.set('in:' + edge.to.node + ':' + edge.to.port, edge);
            map.set('out:' + edge.from.node + ':' + edge.from.port, edge);
        }
        return map;
    }, [document.graph.edges]);

    // The selection is the workspace's: React Flow's click, Ctrl or Shift click and marquee only report changes to it.
    const chosen = useRef(selectedNodes);
    chosen.current = selectedNodes;
    /** A marquee keeps the selection it started with when Ctrl, Cmd or Shift was held, and puts it back on Esc. */
    const sweep = useRef<{base: string[]; add: boolean; hits: Set<string>; active: boolean} | null>(null);
    function choose(ids: string[]) {
        chosen.current = ids;
        ws.select(ids);
    }
    function onNodesChange(changes: NodeChange<CardNode | AuxNode>[]) {
        let selection: string[] | null = null,
            moved: Record<string, GraphPosition> | null = null,
            landed = false,
            measured: Map<string, {width: number; height: number}> | null = null;
        const active = sweep.current?.active ? sweep.current : null;
        for (const change of changes) {
            if (change.type === 'select') {
                if (change.id.startsWith('frame:')) continue;
                if (active) {
                    if (change.selected) active.hits.add(change.id);
                    else active.hits.delete(change.id);
                    continue;
                }
                const next: string[] = selection ?? [...chosen.current];
                selection = change.selected ? (next.includes(change.id) ? next : [...next, change.id]) : next.filter((id: string) => id !== change.id);
            } else if (change.type === 'position') {
                if (change.position) {
                    moved ??= {...drag};
                    if (change.id.startsWith('frame:')) {
                        const frame = frames.find(row => 'frame:' + row.group.id === change.id);
                        // The frame moved from where the cards now are, so every card it holds moves by the same step.
                        if (frame)
                            for (const id of frame.members) {
                                const position = ws.positions.get(id)?.position;
                                if (!position) continue;
                                const now = moved[id] ?? position;
                                moved[id] = {x: now.x + change.position.x - frame.x, y: now.y + change.position.y - frame.y};
                            }
                    } else moved[change.id] = change.position;
                }
                if (change.dragging === false) landed = true;
            } else if (change.type === 'dimensions' && change.dimensions) {
                measured ??= new Map(sizes);
                measured.set(change.id, change.dimensions);
            }
        }
        if (active) choose(active.add ? [...new Set([...active.base, ...active.hits])] : [...active.hits]);
        else if (selection) choose(selection);
        if (measured) setSizes(measured);
        if (landed) {
            const final = {...drag, ...moved};
            setDrag(null);
            ws.moveNodes(Object.fromEntries(Object.entries(final).filter(([id]) => ws.positions.has(id))));
        } else if (moved) setDrag(moved);
    }

    function openQuickAdd(
        clientX: number,
        clientY: number,
        from?: End,
        options: {at?: GraphPosition; insert?: GraphEdge; category?: string; query?: string} = {}
    ) {
        if (disabled) return;
        setMenu(null);
        setPop({
            x: clientX,
            y: clientY,
            at: options.at ?? flow.screenToFlowPosition({x: clientX, y: clientY}),
            from,
            insert: options.insert,
            category: options.category,
            query: options.query
        });
    }
    /** Quick add under the pointer when it is over the canvas, else near the top middle. */
    function addAtPointer(request: AddRequest = {}) {
        const {query, from} = request;
        if (from) {
            const anchor = stage.current?.querySelector(`[data-port="${CSS.escape(from.node + ':' + from.side + ':' + from.port)}"]`);
            if (anchor) {
                ws.focusNode(from.node);
                addFrom(from, anchor);
                return;
            }
        }
        const box = stage.current?.getBoundingClientRect();
        if (!box) return;
        const point = lastPointer.current,
            inside = !!point && point.x >= box.left && point.x <= box.right && point.y >= box.top && point.y <= box.bottom;
        openQuickAdd(inside ? point!.x : box.left + Math.max(12, box.width / 2 - 170), inside ? point!.y : box.top + Math.min(96, box.height / 5), undefined, {
            query
        });
    }
    useEffect(() => {
        if (!addRef) return;
        addRef.current = addAtPointer;
        return () => {
            addRef.current = null;
        };
    });
    useEffect(() => {
        if (!zoomRef) return;
        zoomRef.current = () => void flow.zoomTo(1);
        return () => {
            zoomRef.current = null;
        };
    }, [zoomRef, flow]);
    /** Contextual next-step actions search for a fitting card beside the port that needs it. */
    function addFrom(end: End, anchor: Element) {
        const row = ws.positions.get(end.node);
        if (!row) return;
        const rect = anchor.getBoundingClientRect(),
            index = Math.max(
                0,
                authorPorts(row.meta?.graph?.[end.side] ?? []).findIndex(port => port.id === end.port)
            );
        const y = row.position.y + portRowCentre(index) - portRowCentre(0);
        openQuickAdd(end.side === 'outputs' ? rect.right + 8 : rect.left - 348, rect.top, end, {
            at: end.side === 'outputs' ? {x: row.position.x + nodeWidth + 72, y} : {x: row.position.x - 24, y}
        });
    }
    /** A wire's "+" searches for a card that takes its value and hands it on, and lands it where the wire's middle was. */
    function insertInto(edge: GraphEdge, clientX: number, clientY: number) {
        const state = store.getState(),
            key = graphEdgeKey(edge),
            from = anchorOf(state, edge.from.node, outHandle(edge.from.port)),
            to = anchorOf(state, edge.to.node, inHandle(edge.to.port));
        if (ws.edgeMenu) ws.closeEdgeMenu();
        openQuickAdd(clientX, clientY, undefined, {
            insert: edge,
            at: from && to ? wireMidpoint(from, to, document.layout.reroutes?.[key] ?? [], obstacles) : flow.screenToFlowPosition({x: clientX, y: clientY})
        });
    }
    // Problems by card; the badge shows the worst, its menu offers the fix each one has.
    const cardProblems = useMemo(() => {
        const found = new Map<string, LogicProblem[]>();
        for (const problem of problems) if (problem.target) found.set(problem.target.node, [...(found.get(problem.target.node) ?? []), problem]);
        // The full document is still checked. Root-only issues and a fresh
        // empty result do not change any card's badge or menu.
        return found.size ? found : noCardProblems;
    }, [problems]);
    function problemMenu(event: React.MouseEvent, id: string) {
        event.preventDefault();
        event.stopPropagation();
        setMenu({x: event.clientX, y: event.clientY, label: shell('problemMenu'), items: fixItems(id)});
    }
    /** Each problem on a card, by its message, and the fix it offers; the card's own context menu lists the same. */
    function fixItems(id: string): MenuEntry[] {
        const rows = cardProblems.get(id) ?? [],
            items: MenuEntry[] = [];
        for (const [index, problem] of rows.entries()) {
            const target = problem.target;
            if (!target) continue;
            if (index) items.push({type: 'separator'});
            items.push({type: 'header', label: problem.message});
            const port = problem.target?.port;
            if (problem.code === forgeGraphIssueCodes.inputRequired && port) {
                const anchor = stage.current?.querySelector(`[data-port="${CSS.escape(id + ':inputs:' + port.id)}"]`);
                items.push({
                    id: 'connect:' + problem.id,
                    label: shell('fixConnect'),
                    icon: Plug,
                    disabled: disabled || !anchor,
                    onSelect: () => {
                        if (anchor) addFrom({node: id, port: port.id, side: 'inputs'}, anchor);
                    }
                });
                items.push({id: 'value:' + problem.id, label: shell('fixValue'), icon: SlidersHorizontal, onSelect: () => ws.reveal(target)});
            } else if (problem.code === forgeGraphIssueCodes.bindingMismatch) {
                // Which module runs the card is not decided by what reaches it: offer the filter that makes it one kind, already wired.
                const filter = t('logic.node.forge.selector.target.filter.name');
                items.push({
                    id: 'filter:' + problem.id,
                    label: shell('fixFilter', {filter}),
                    icon: Filter,
                    disabled,
                    onSelect: () => {
                        if (!ws.repairBinding(id)) ws.onError(new LogicNotice(shell('fixFilterNone', {filter})));
                    }
                });
                items.push({id: 'locate:' + problem.id, label: shell('fixLocate'), icon: LocateFixed, onSelect: () => ws.reveal(target)});
            } else items.push({id: 'locate:' + problem.id, label: shell('fixLocate'), icon: LocateFixed, onSelect: () => ws.reveal(target)});
        }
        return items;
    }
    // The card a quick-add row would place, drawn where it would land until the search closes.
    const [ghost, setGhost] = useState<Ghost | null>(null);
    useEffect(() => {
        if (!pop) setGhost(null);
    }, [pop]);
    /** The wire nearest a graph point, within reach, and the hop between its bends that passes closest. */
    function edgeNear(at: GraphPosition, reach = 24) {
        const state = store.getState();
        let best: {key: string; hop: number; distance: number} | null = null;
        for (const edge of document.graph.edges) {
            const key = graphEdgeKey(edge),
                from = anchorOf(state, edge.from.node, outHandle(edge.from.port)),
                to = anchorOf(state, edge.to.node, inHandle(edge.to.port));
            if (!from || !to) continue;
            const near = wireNearest(from, to, document.layout.reroutes?.[key] ?? [], at, obstacles);
            if (near.distance < (best?.distance ?? reach)) best = {key, ...near};
        }
        return best;
    }
    function targetAt(element: EventTarget | null, point: GraphPosition): DropTarget | null {
        const port = element instanceof Element ? element.closest<HTMLElement>('[data-port]') : null;
        const parts = port?.dataset.port?.match(/^(.+):(inputs|outputs):(.+)$/);
        if (parts) return {end: {node: parts[1], side: parts[2] as End['side'], port: parts[3]}};
        if (element instanceof Element && element.closest('.react-flow__node')) return null;
        const near = edgeNear(point, 12 / flow.getZoom()),
            edge = near && document.graph.edges.find(row => graphEdgeKey(row) === near.key);
        return edge ? {edge} : null;
    }
    // Only a behavior file can be dropped on the canvas: cards are added with the add dialog or the quick add on a held wire.
    function dragOver(event: React.DragEvent<HTMLElement>) {
        if (!event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = disabled ? 'none' : 'copy';
        setFileOver(!disabled);
    }
    async function drop(event: React.DragEvent<HTMLElement>) {
        if (!event.dataTransfer.types.includes('Files')) return;
        // Even a temporarily locked editor must not let the browser navigate to the dropped file.
        event.preventDefault();
        setFileOver(false);
        if (disabled || !event.dataTransfer.files.length) return;
        const at = flow.screenToFlowPosition({x: event.clientX, y: event.clientY});
        try {
            if (event.dataTransfer.files.length !== 1) throw Error(shell('dropOneFile'));
            const snapshot = ws.document,
                imported = await readLogicFile(event.dataTransfer.files[0]);
            if (ws.signal?.aborted || ws.latest.current.id !== snapshot.id) return;
            setDroppedFile({document: imported, at});
        } catch (error) {
            ws.onError(error);
        }
    }
    function addBendAt(key: string, clientX: number, clientY: number) {
        const edge = document.graph.edges.find(row => graphEdgeKey(row) === key),
            state = store.getState();
        if (!edge) return;
        const at = flow.screenToFlowPosition({x: clientX, y: clientY}),
            from = anchorOf(state, edge.from.node, outHandle(edge.from.port)),
            to = anchorOf(state, edge.to.node, inHandle(edge.to.port));
        ws.addBend(key, at, from && to ? wireNearest(from, to, document.layout.reroutes?.[key] ?? [], at, obstacles).hop : 0);
    }

    // Wires: React Flow drags them out of the handles, finds the nearest port and asks isValidConnection; the workspace's wire rule answers.
    function onConnectStart(_event: MouseEvent | TouchEvent, {nodeId, handleId, handleType}: OnConnectStartParams) {
        if (!nodeId || !handleId) return;
        const port = handlePort(handleId);
        setPop(null);
        setMenu(null);
        if (ws.edgeMenu) ws.closeEdgeMenu();
        if (handleType === 'source') {
            gesture.current = {kind: 'out', node: nodeId, port, escaped: false, connected: false};
            setReverse(null);
            ws.cancelPending();
            ws.setPending({node: nodeId, port});
            return;
        }
        const edge = connected('inputs', nodeId, port);
        if (edge) {
            gesture.current = {kind: 'pluck', node: nodeId, port, edge, escaped: false, connected: false};
            setReverse(null);
            ws.pluck(edge);
        } else {
            gesture.current = {kind: 'reverse', node: nodeId, port, escaped: false, connected: false};
            ws.cancelPending();
            setReverse({node: nodeId, port});
        }
    }
    /** The port the pointer is over or nearest to, whichever end the drag started from. */
    function candidate(connection: Connection | FlowEdge, active: Gesture) {
        const fromInput = active.kind !== 'out',
            node = fromInput ? connection.source : connection.target,
            handle = fromInput ? connection.sourceHandle : connection.targetHandle;
        return handle ? {node, port: handlePort(handle), input: handle.startsWith('in:')} : null;
    }
    function isValidConnection(connection: Connection | FlowEdge) {
        const active = gesture.current,
            current = wsRef.current;
        if (!active || active.escaped) return false;
        const end = candidate(connection, active);
        if (!end) return false;
        if (end.input === (active.kind === 'reverse')) return false;
        const from = active.kind === 'reverse' ? end : active.kind === 'pluck' ? active.edge.from : active,
            to = active.kind === 'reverse' ? active : end;
        const refusal = current.wireRefusal(from, to);
        return !refusal || (refusal !== 'trigger' && current.bridgeFor(from, to).choices.length > 0);
    }
    function onConnect(connection: Connection) {
        const active = gesture.current,
            current = wsRef.current;
        if (!active || active.escaped) return;
        const end = candidate(connection, active);
        if (!end) return;
        active.connected = true;
        const held = {node: active.node, port: active.port},
            other = {node: end.node, port: end.port};
        if (active.kind === 'reverse') {
            setReverse(null);
            linkPorts(current, other, held);
        } else if (active.kind === 'pluck') linkPorts(current, active.edge.from, other);
        else linkPorts(current, held, other);
    }
    /** Every wire let go over empty canvas asks what to add there, whichever end it was dragged from. One
     *  lifted off its input drops on the way, so the search fills the input it just left. Anywhere else it goes back. */
    function onConnectEnd(event: MouseEvent | TouchEvent, _state: FinalConnectionState) {
        const active = gesture.current,
            current = wsRef.current;
        gesture.current = null;
        setReverse(null);
        if (!active || active.escaped || active.connected) return;
        const point = 'changedTouches' in event ? event.changedTouches[0] : event,
            target = window.document.elementFromPoint(point.clientX, point.clientY);
        const end = targetAt(target, flow.screenToFlowPosition({x: point.clientX, y: point.clientY}))?.end;
        if (end) {
            const from = active.kind === 'reverse' ? end : active.kind === 'pluck' ? active.edge.from : active,
                to = active.kind === 'reverse' ? active : end;
            if (end.side === (active.kind === 'reverse' ? 'outputs' : 'inputs')) {
                linkPorts(current, from, to);
                return;
            }
        }
        const empty = !!target?.classList.contains('react-flow__pane');
        if (!empty) {
            current.cancelPending();
            return;
        }
        // The wire drops by the input it was lifted off, which an input holds at most one of.
        if (active.kind === 'pluck') current.removeEdges(edge => edge.to.node === active.node && edge.to.port === active.port);
        openQuickAdd(point.clientX, point.clientY, {node: active.node, port: active.port, side: active.kind === 'out' ? 'outputs' : 'inputs'});
    }
    /** Esc drops whatever the pointer is doing, even while a button is still down. */
    function escapeGesture(): boolean {
        const state = store.getState();
        if (gesture.current && state.connection.inProgress) {
            gesture.current.escaped = true;
            state.cancelConnection();
            ws.cancelPending();
            setReverse(null);
            return true;
        }
        if (sweep.current?.active && state.userSelectionActive) {
            const {base} = sweep.current;
            sweep.current = null;
            store.setState({userSelectionActive: false, userSelectionRect: null, nodesSelectionActive: false});
            choose(base);
            return true;
        }
        if (cut.current) {
            cut.current = null;
            setCutView(null);
            return true;
        }
        if (bend.current) {
            bend.current = null;
            setBendDrag(null);
            return true;
        }
        return false;
    }
    useEffect(() => {
        const key = (event: KeyboardEvent) => {
            if (event.key === 'Escape' && escapeGesture()) {
                event.preventDefault();
                event.stopPropagation();
            }
        };
        window.addEventListener('keydown', key, true);
        return () => window.removeEventListener('keydown', key, true);
    });

    // Ctrl + right drag draws a cut line; every wire it crosses goes in one edit.
    const cut = useRef<{from: GraphPosition; to: GraphPosition; pointerId: number} | null>(null),
        justCut = useRef(false);
    const [cutView, setCutView] = useState<{from: GraphPosition; to: GraphPosition} | null>(null);
    const cutEdges = useMemo(() => {
        const found = new Set<string>();
        if (!cutView) return found;
        const state = store.getState();
        for (const edge of document.graph.edges) {
            const key = graphEdgeKey(edge),
                from = anchorOf(state, edge.from.node, outHandle(edge.from.port)),
                to = anchorOf(state, edge.to.node, inHandle(edge.to.port));
            if (from && to && wireCrosses(from, to, document.layout.reroutes?.[key] ?? [], cutView.from, cutView.to, obstacles)) found.add(key);
        }
        return found;
    }, [cutView, document, obstacles]);
    const cutCrossed = useRef(new Set<string>());
    useEffect(() => {
        if (!cutView) {
            cutCrossed.current = new Set();
            return;
        }
        for (const key of cutEdges) cutCrossed.current.add(key);
    }, [cutEdges, cutView]);
    function startCut(event: React.PointerEvent<HTMLElement>) {
        if (disabled || !event.ctrlKey || event.button !== 2) return false;
        event.preventDefault();
        event.stopPropagation();
        ws.closeEdgeMenu();
        setMenu(null);
        const at = flow.screenToFlowPosition({x: event.clientX, y: event.clientY});
        try {
            event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
            /* a synthetic pointer has nothing to capture */
        }
        cut.current = {from: at, to: at, pointerId: event.pointerId};
        cutCrossed.current = new Set();
        setCutView({from: at, to: at});
        return true;
    }
    function finishCut(event: React.PointerEvent<HTMLElement>) {
        const active = cut.current;
        if (!active || active.pointerId !== event.pointerId) return false;
        cut.current = null;
        setCutView(null);
        justCut.current = true;
        window.setTimeout(() => {
            justCut.current = false;
        }, 300);
        if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
        const gone = new Set([...cutCrossed.current, ...cutEdges]);
        if (gone.size) ws.removeEdges(edge => gone.has(graphEdgeKey(edge)));
        return true;
    }

    // Bend points drag on their own; the wire follows, and the move lands as one edit.
    const bend = useRef<{pointerId: number; start: {x: number; y: number}; edge: string; index: number; moved: boolean} | null>(null);
    const [bendDrag, setBendDrag] = useState<{edge: string; index: number; point: GraphPosition} | null>(null);
    function startBend(event: React.PointerEvent<SVGCircleElement>, edge: GraphEdge, index: number) {
        if (event.button !== 0 || disabled || event.altKey) return;
        event.stopPropagation();
        event.currentTarget.setPointerCapture(event.pointerId);
        const key = graphEdgeKey(edge);
        bend.current = {pointerId: event.pointerId, start: {x: event.clientX, y: event.clientY}, edge: key, index, moved: false};
        ws.pickEdge(edge);
        ws.setSelectedBend({edge: key, index});
    }
    function moveBend(event: React.PointerEvent<SVGCircleElement>) {
        const active = bend.current;
        if (!active || active.pointerId !== event.pointerId) return;
        if (!active.moved && Math.hypot(event.clientX - active.start.x, event.clientY - active.start.y) < 3) return;
        active.moved = true;
        setBendDrag({edge: active.edge, index: active.index, point: flow.screenToFlowPosition({x: event.clientX, y: event.clientY})});
    }
    function finishBend(event: React.PointerEvent<SVGCircleElement>, cancelled = false) {
        const active = bend.current;
        if (!active || active.pointerId !== event.pointerId) return;
        bend.current = null;
        setBendDrag(null);
        if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
        if (!cancelled && active.moved) ws.moveBend(active.edge, active.index, flow.screenToFlowPosition({x: event.clientX, y: event.clientY}));
    }
    const longPress = useRef<{timer: number; x: number; y: number; fired: boolean} | null>(null);

    function nodeMenu(event: React.MouseEvent, id: string) {
        event.preventDefault();
        if (!selectedNodes.includes(id)) ws.pick(id);
        const ids = selectedNodes.includes(id) ? selectedNodes : [id],
            row = ws.positions.get(id),
            module = row && isBehaviorModuleCapability(row.node.capabilityId);
        setMenu({
            x: event.clientX,
            y: event.clientY,
            label: shell('nodeMenu'),
            items: [
                {type: 'header', label: names.get(id) ?? ''},
                {id: 'inspect', label: text('inspect'), icon: SlidersHorizontal, onSelect: () => ws.inspect(id)},
                {id: 'rename', label: shell('rename'), shortcut: 'F2', icon: Frame, onSelect: () => ws.editName(id)},
                {
                    id: 'copy',
                    label: text('copyNodes'),
                    icon: Copy,
                    shortcut: 'Ctrl C',
                    disabled,
                    onSelect: () => {
                        ws.select(ids);
                        void ws.clipboard();
                    }
                },
                {id: 'duplicate', label: text('duplicateNodes'), icon: CopyPlus, shortcut: 'Ctrl D', disabled, onSelect: () => ws.duplicate()},
                {id: 'group', label: shell('addFrame'), icon: Frame, shortcut: 'Shift F', disabled, onSelect: () => ws.groupSelection()},
                {type: 'separator'},
                {id: 'module-save', label: moduleText('save'), icon: Layers, shortcut: 'Ctrl G', disabled, onSelect: () => ws.setModuleDialog('save')},
                ...(module ? ([{id: 'module-open', label: moduleText('open'), icon: LogIn, onSelect: () => void ws.openModule()}] as MenuEntry[]) : []),
                ...(cardProblems.has(id) ? ([{type: 'separator'}, ...fixItems(id)] as MenuEntry[]) : []),
                {type: 'separator'},
                {id: 'delete', label: text('delete'), icon: Trash2, shortcut: 'Del', danger: true, disabled, onSelect: () => ws.removeSelection(ids)}
            ]
        });
    }
    function canvasMenu(event: React.MouseEvent | MouseEvent) {
        event.preventDefault();
        if (event.ctrlKey || justCut.current || cut.current) return;
        const {clientX, clientY} = event,
            at = flow.screenToFlowPosition({x: clientX, y: clientY}),
            near = edgeNear(at);
        setMenu({
            x: clientX,
            y: clientY,
            label: shell('canvasMenu'),
            items: [
                {type: 'header', label: shell('canvasAt', {x: String(Math.round(at.x)), y: String(Math.round(at.y))})},
                {id: 'add', label: shell('addHere'), icon: Search, shortcut: 'A', disabled, onSelect: () => openQuickAdd(clientX, clientY)},
                {id: 'paste', label: text('pasteNodes'), icon: ClipboardPaste, shortcut: 'Ctrl V', disabled, onSelect: () => void ws.clipboard(true)},
                {
                    id: 'group',
                    label: shell('addFrame'),
                    icon: Frame,
                    shortcut: 'Shift F',
                    disabled: disabled || !selectedNodes.length,
                    onSelect: () => ws.groupSelection()
                },
                {
                    id: 'bend',
                    label: shell('addBend'),
                    icon: Spline,
                    disabled: disabled || !near,
                    onSelect: () => {
                        if (near) ws.addBend(near.key, at, near.hop);
                    }
                },
                {
                    id: 'insert',
                    label: shell('insertCard'),
                    icon: Plus,
                    disabled: disabled || !near,
                    onSelect: () => {
                        const edge = near && document.graph.edges.find(row => graphEdgeKey(row) === near.key);
                        if (edge) insertInto(edge, clientX, clientY);
                    }
                },
                {type: 'separator'},
                {
                    id: 'module-save',
                    label: shell('moduleFromSelection'),
                    icon: Layers,
                    shortcut: 'Ctrl G',
                    disabled: disabled || !selectedNodes.length,
                    onSelect: () => ws.setModuleDialog('save')
                },
                {
                    id: 'arrange',
                    label: shell('arrange'),
                    icon: LayoutGrid,
                    shortcut: 'Shift A',
                    disabled: disabled || !rows.length,
                    onSelect: () => ws.arrange()
                },
                {id: 'select-all', label: shell('selectAll'), shortcut: 'Ctrl A', onSelect: () => ws.selectAll()},
                {id: 'fit', label: shell('fit'), icon: Maximize, shortcut: 'Home', onSelect: () => ws.fitGraph()}
            ]
        });
    }
    function bendMenu(event: React.MouseEvent, key: string, index: number) {
        event.preventDefault();
        event.stopPropagation();
        setMenu({
            x: event.clientX,
            y: event.clientY,
            label: shell('bendMenu'),
            items: [
                {
                    id: 'bend-remove',
                    label: shell('removeBend'),
                    icon: Trash2,
                    shortcut: 'Del',
                    danger: true,
                    disabled,
                    onSelect: () => ws.removeBend(key, index)
                }
            ]
        });
    }

    /** F frames the selection, or everything when nothing is selected. */
    function focusSelection() {
        if (!selectedNodes.length) {
            ws.fitGraph();
            return;
        }
        void flow.fitView({nodes: selectedNodes.map(id => ({id})), padding: 0.2, maxZoom: 1, minZoom: 0.85});
    }
    /** Arrow keys move the view, a screenful step at a time with Shift. */
    function panBy(dx: number, dy: number) {
        const {x, y, zoom} = flow.getViewport();
        void flow.setViewport({x: x - dx, y: y - dy, zoom});
    }
    function onKeyDown(event: React.KeyboardEvent) {
        if (editable(event.target)) return;
        const mod = event.ctrlKey || event.metaKey,
            key = event.key.toLowerCase(),
            arrow = {ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1]}[event.key];
        if (event.key === 'Escape') {
            if (pop) {
                setPop(null);
                return;
            }
            if (ws.edgeMenu) {
                ws.closeEdgeMenu();
                return;
            }
            if (ws.repair) {
                ws.dismissRepair();
                return;
            }
            if (pending || reverse) {
                ws.cancelPending();
                setReverse(null);
                return;
            }
            ws.clearSelection();
            return;
        }
        if (event.code === 'Space' && !mod && !event.altKey) {
            event.preventDefault();
            return;
        }
        if (event.key === 'Home') {
            event.preventDefault();
            ws.fitGraph();
            return;
        }
        if (!mod && event.key === '0' && !event.altKey && !event.shiftKey) {
            event.preventDefault();
            void flow.zoomTo(1);
            return;
        }
        if (!mod && !event.altKey && !event.shiftKey && key === 'f') {
            event.preventDefault();
            focusSelection();
            return;
        }
        if (event.key === 'F2' && selectedNodes.length) {
            event.preventDefault();
            ws.editName(selectedNodes.at(-1)!);
            return;
        }
        if (!mod && (event.key === '+' || event.key === '=')) {
            event.preventDefault();
            void flow.zoomIn();
            return;
        }
        if (!mod && (event.key === '-' || event.key === '_')) {
            event.preventDefault();
            void flow.zoomOut();
            return;
        }
        if (arrow && !mod) {
            event.preventDefault();
            if (event.altKey) {
                if (!disabled && selectedNodes.length) {
                    const step = event.shiftKey ? 40 : 4;
                    ws.nudge(arrow[0] * step, arrow[1] * step);
                }
            } else {
                const step = event.shiftKey ? 240 : 60;
                panBy(arrow[0] * step, arrow[1] * step);
            }
            return;
        }
        if (mod && key === 'z') {
            event.preventDefault();
            onUndo?.(event.shiftKey);
            return;
        }
        if (mod && key === 'y') {
            event.preventDefault();
            onUndo?.(true);
            return;
        }
        if (mod && key === 'a') {
            event.preventDefault();
            ws.selectAll();
            return;
        }
        if (disabled) return;
        if (event.key === 'Delete' || event.key === 'Backspace') {
            event.preventDefault();
            // The focused card may be the one removed; the stage keeps the keyboard so Ctrl Z undoes right away.
            stage.current?.focus({preventScroll: true});
            if (ws.selectedBend) ws.removeBend(ws.selectedBend.edge, ws.selectedBend.index);
            else if (ws.chosenEdge) ws.removeEdge();
            else ws.removeSelection();
        } else if (!mod && event.shiftKey && key === 'a') {
            event.preventDefault();
            void ws.arrange();
        } else if (!mod && !event.altKey && key === 'a') {
            event.preventDefault();
            addAtPointer();
        } else if (!mod && event.shiftKey && key === 'f' && selectedNodes.length) {
            event.preventDefault();
            ws.groupSelection();
        } else if (mod && key === 'd' && selectedNodes.length) {
            event.preventDefault();
            ws.duplicate();
        } else if (mod && key === 'g' && selectedNodes.length) {
            event.preventDefault();
            ws.setModuleDialog('save');
        }
    }
    /** Pasted cards land with their top-left card under the pointer, or where they were copied when the pointer is elsewhere. */
    function pastePoint() {
        const box = stage.current?.getBoundingClientRect(),
            point = lastPointer.current;
        return box && point && point.x >= box.left && point.x <= box.right && point.y >= box.top && point.y <= box.bottom
            ? flow.screenToFlowPosition(point)
            : undefined;
    }

    const hinting = !!(ws.chosenEdge || pending || reverse);
    // Connection hints follow the camera; selection tools stay docked to the canvas.
    useStore(state => (hinting ? state.transform : null));
    const dragging = !!drag,
        marqueeing = useStore(state => state.userSelectionActive),
        inProgress = useStore(state => state.connection.inProgress);
    const target = useStore(state =>
        state.connection.inProgress && state.connection.toHandle ? state.connection.toHandle.nodeId + '\n' + state.connection.toHandle.id : ''
    );
    const [targetNode, targetHandle] = target.split('\n');
    const targetRefusal = target && held ? refusals.get(targetNode + ':' + handlePort(targetHandle ?? '')) : undefined;
    const targetBridge = target && held ? bridges.get(targetNode + ':' + handlePort(targetHandle ?? '')) : undefined;
    // Every floating note on the stage sits where it covers no card, control or the pointer (`useClearSpot`): the
    // connection hint prefers the top edge, the repair and removed-wire notices and the next-step notice the bottom.
    const hint = useRef<HTMLDivElement>(null),
        hintAt = useClearSpot(stage, hint, lastPointer, 'top');
    const notices = useRef<HTMLDivElement>(null),
        noticesAt = useClearSpot(stage, notices, lastPointer, 'bottom');
    const tip = ws.chosenEdge ? (
        <>
            <span>
                {text('edgeSelected')}: {names.get(ws.chosenEdge.from.node)} → {names.get(ws.chosenEdge.to.node)} · {ws.portLabel(ws.chosenEdge.to, 'inputs')}
            </span>
            <Button type="button" size="sm" variant="destructive" data-delete-selected-edge disabled={disabled} onClick={ws.removeEdge}>
                <Trash2 />
                {text('removeEdge')}
            </Button>
        </>
    ) : pending || reverse ? (
        <>
            <span className="text-accent-ink">
                {reverse
                    ? `${names.get(reverse.node)} · ${ws.portLabel(reverse, 'inputs')}`
                    : `${names.get(pending!.node)} · ${ws.portLabel(pending!, 'outputs')}`}
            </span>
            <Badge variant="neutral" size="md" data-logic-fit-count={fitting.size}>
                {shell('connectFits', {count: String(fitting.size)})}
            </Badge>
            {targetBridge ? (
                <span className="flex items-center gap-1.5 text-fg-1" data-logic-bridge-hint>
                    <ArrowLeftRight className="size-3.5 shrink-0" />
                    {bridgeHint(targetBridge)}
                </span>
            ) : targetRefusal ? (
                <span className="text-fg-2" data-logic-refusal={targetRefusal}>
                    {names.get(targetNode)} · {refusalText(targetRefusal)}
                </span>
            ) : ws.plucked ? (
                <span data-logic-edge-held>{text('edgeHeld')}</span>
            ) : (
                <span className="text-fg-3">{shell('connectHint')}</span>
            )}
            <IconButton
                label={text('cancelConnection')}
                icon={<X />}
                size="icon-sm"
                onClick={() => {
                    ws.cancelPending();
                    setReverse(null);
                }}
            />
        </>
    ) : null;

    const ghostEdge = ghost?.insert ? graphEdgeKey(ghost.insert) : null;
    // The hosted trigger's event list opens under its chip.
    const [eventPick, setEventPick] = useState<{x: number; y: number} | null>(null);
    function hostEventMenu(anchor: Element) {
        if (disabled) return;
        setMenu(null);
        const rect = anchor.getBoundingClientRect();
        setEventPick({x: rect.left, y: rect.bottom + 6});
    }
    // Every render recomputes a fresh interaction snapshot from today's local gesture state and ws — cheap,
    // since it is just references and a couple of primitives — and pushes it to the store after the commit.
    // A card or wire that reads it back through `useInteractionSlice` only re-renders when ITS OWN slice of
    // this snapshot actually differs from the last one it saw, no matter how often this effect runs.
    useLayoutEffect(() => {
        interaction.set({
            held,
            refusals,
            bridges,
            fitting,
            reverse,
            pending: pending ?? null,
            bendDrag,
            cutEdges,
            ghostEdge,
            selectedEdge: ws.selectedEdge,
            selectedBend: ws.selectedBend,
            plucked: ws.plucked,
            relations: ws.relations,
            flash: ws.flash
        });
    });
    const stableNodeMenu = useStableCallback(nodeMenu),
        stableBendMenu = useStableCallback(bendMenu),
        stableAddFrom = useStableCallback(addFrom),
        stableInsertInto = useStableCallback(insertInto);
    const stableStartBend = useStableCallback(startBend),
        stableMoveBend = useStableCallback(moveBend),
        stableFinishBend = useStableCallback(finishBend);
    const stableProblemMenu = useStableCallback(problemMenu),
        stableHostEventMenu = useStableCallback(hostEventMenu),
        stableFitGraph = useStableCallback(() => ws.fitGraph());
    const mapToggle = useMemo(() => (mapAvailable ? {open: mapOpen, toggle: () => setMapOpen(open => !open)} : undefined), [mapAvailable, mapOpen]);
    // The context value itself only changes when the problem list changes — a rare, edit-driven
    // event — never on hover or a gesture, which now flow through the interaction store above instead.
    const context = useMemo<CanvasContextValue>(
        () => ({
            wsRef,
            interaction,
            edgeIndex,
            gesture,
            nodeMenu: stableNodeMenu,
            bendMenu: stableBendMenu,
            startBend: stableStartBend,
            moveBend: stableMoveBend,
            finishBend: stableFinishBend,
            longPress,
            addFrom: stableAddFrom,
            insertInto: stableInsertInto,
            problems: cardProblems,
            problemMenu: stableProblemMenu,
            hostEventMenu: stableHostEventMenu
        }),
        [edgeIndex, cardProblems]
    );
    return (
        <WireObstaclesContext.Provider value={obstacles}>
            <CanvasContext.Provider value={context}>
                <section
                    ref={stage}
                    className="logic-stage @container/logic-stage"
                    data-panel="graph"
                    aria-label={text('graph')}
                    tabIndex={0}
                    onKeyDown={onKeyDown}
                    onCopy={event => {
                        if (editable(event.target) || !selectedNodes.length) return;
                        event.preventDefault();
                        event.clipboardData.setData('text/plain', JSON.stringify(copyGraphNodes(document, selectedNodes)));
                    }}
                    onCut={event => {
                        if (disabled || editable(event.target) || !selectedNodes.length) return;
                        event.preventDefault();
                        event.clipboardData.setData('text/plain', JSON.stringify(copyGraphNodes(document, selectedNodes)));
                        ws.removeSelection();
                    }}
                    onPaste={event => {
                        if (disabled || editable(event.target)) return;
                        event.preventDefault();
                        try {
                            ws.paste(JSON.parse(event.clipboardData.getData('text/plain')), pastePoint());
                        } catch (error) {
                            ws.onError(error);
                        }
                    }}
                    onPointerDownCapture={event => {
                        if (startCut(event)) return;
                        if (!editable(event.target) && !stage.current?.contains(window.document.activeElement)) stage.current?.focus({preventScroll: true});
                        if (event.button === 0)
                            sweep.current = {base: [...selectedNodes], add: event.ctrlKey || event.metaKey || event.shiftKey, hits: new Set(), active: false};
                    }}
                    onPointerMoveCapture={event => {
                        lastPointer.current = {x: event.clientX, y: event.clientY};
                        if (cut.current && cut.current.pointerId === event.pointerId) {
                            event.preventDefault();
                            const to = flow.screenToFlowPosition({x: event.clientX, y: event.clientY});
                            cut.current.to = to;
                            setCutView({from: cut.current.from, to});
                        } else if (pending && !inProgress) setPointer(flow.screenToFlowPosition({x: event.clientX, y: event.clientY}));
                    }}
                    onPointerUpCapture={event => {
                        finishCut(event);
                    }}
                    onPointerCancelCapture={() => {
                        if (cut.current) {
                            cut.current = null;
                            setCutView(null);
                        }
                    }}
                    onMouseDownCapture={event => {
                        if (event.button === 1) event.preventDefault();
                    }}
                    onContextMenuCapture={event => {
                        if (event.ctrlKey || justCut.current || cut.current) {
                            event.preventDefault();
                            event.stopPropagation();
                        }
                    }}
                    onDoubleClick={event => {
                        if (event.target instanceof Element && event.target.classList.contains('react-flow__pane')) openQuickAdd(event.clientX, event.clientY);
                    }}
                    onDragOver={dragOver}
                    onDrop={event => void drop(event)}
                    onDragLeave={event => {
                        if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) {
                            setFileOver(false);
                        }
                    }}
                >
                    <ReactFlow<CardNode | AuxNode, WireEdge>
                        className="logic-flow"
                        aria-label={text('panCanvas')}
                        data-pan-ready={spaceHeld}
                        data-cutting={!!cutView || undefined}
                        nodes={nodes}
                        edges={edges}
                        nodeTypes={nodeTypes}
                        edgeTypes={edgeTypes}
                        onNodesChange={onNodesChange}
                        proOptions={hiddenAttribution}
                        connectionMode={ConnectionMode.Loose}
                        connectionRadius={28}
                        connectionDragThreshold={6}
                        connectOnClick={false}
                        connectionLineComponent={WireInHand}
                        isValidConnection={isValidConnection}
                        onConnectStart={onConnectStart}
                        onConnect={onConnect}
                        onConnectEnd={onConnectEnd}
                        panOnDrag={[1]}
                        panActivationKeyCode="Space"
                        selectionOnDrag
                        selectionKeyCode="Shift"
                        multiSelectionKeyCode={['Control', 'Meta', 'Shift']}
                        selectionMode={SelectionMode.Partial}
                        onSelectionStart={() => {
                            const active = sweep.current;
                            if (!active) return;
                            active.active = true;
                            active.hits = new Set();
                            choose(active.add ? active.base : []);
                        }}
                        onSelectionEnd={() => {
                            sweep.current = null;
                        }}
                        zoomOnScroll
                        zoomOnDoubleClick={false}
                        minZoom={0.1}
                        maxZoom={2}
                        deleteKeyCode={null}
                        disableKeyboardA11y
                        nodesFocusable={false}
                        edgesFocusable={false}
                        elementsSelectable
                        nodesDraggable={!disabled && !spaceHeld}
                        nodesConnectable={!disabled}
                        elevateNodesOnSelect
                        ariaLabelConfig={silentDescriptions}
                        onPaneClick={() => {
                            if (ws.plucked && !inProgress) ws.removeEdges(edge => graphEdgeKey(edge) === ws.plucked);
                            else ws.clearSelection();
                            stage.current?.focus({preventScroll: true});
                        }}
                        onPaneContextMenu={canvasMenu}
                        onNodeContextMenu={(event, node) => {
                            if (node.type === 'card') nodeMenu(event, node.id);
                            else canvasMenu(event);
                        }}
                    >
                        <Background variant={BackgroundVariant.Lines} gap={24} lineWidth={1} color="var(--logic-grid)" />
                        {showMiniMap && (
                            <MiniMap
                                className="@max-[640px]/logic-stage:hidden"
                                ariaLabel={text('miniMap')}
                                style={{width: 168, height: 104}}
                                pannable
                                zoomable
                                nodeClassName={node => (node.type === 'frame' ? 'frame' : node.selected ? 'sel' : '')}
                                nodeBorderRadius={8}
                            />
                        )}
                        <ViewportPortal>
                            {cutView && (
                                <svg className="pointer-events-none absolute left-0 top-0 overflow-visible" width={1} height={1} aria-hidden="true">
                                    <line
                                        className="stroke-danger [stroke-width:2] [stroke-dasharray:8_6] [stroke-linecap:round]"
                                        data-graph-cut
                                        x1={cutView.from.x}
                                        y1={cutView.from.y}
                                        x2={cutView.to.x}
                                        y2={cutView.to.y}
                                    />
                                </svg>
                            )}
                            {pending && !inProgress && pointer && <HeldWireLine to={pointer} />}
                            {ghost && <GhostCard ghost={ghost} />}
                        </ViewportPortal>
                    </ReactFlow>
                    {!rows.length && !pop && (
                        <div className="logic-starter" data-logic-starter data-canvas-obstacle>
                            <p className="logic-starter-title">{text('starterTitle')}</p>
                            {onUseTemplate && (
                                <Button disabled={disabled} data-logic-starter-step="template" onClick={onUseTemplate}>
                                    <Layers />
                                    {t('logic.useTemplate')}
                                </Button>
                            )}
                            <Button
                                variant="ghost"
                                size="sm"
                                className="text-fg-3"
                                disabled={disabled}
                                data-logic-starter-step="add"
                                onClick={event => {
                                    const rect = event.currentTarget.getBoundingClientRect();
                                    openQuickAdd(rect.left, rect.bottom + 8);
                                }}
                            >
                                <Kbd>A</Kbd>
                                {shell('addCard')}
                            </Button>
                        </div>
                    )}
                    {tip && (
                        <div
                            ref={hint}
                            className="absolute left-3 top-3 z-6 flex w-max max-w-[min(360px,calc(100%_-_24px))] flex-wrap items-center gap-x-2.5 gap-y-1 rounded-control border border-line bg-popover px-2.5 py-2 text-ui-sm leading-normal shadow-e2 data-[placed=false]:invisible [&>span]:min-w-0 [&>span]:truncate"
                            role="status"
                            data-logic-connection-hint
                            data-placed={!!hintAt}
                            style={hintAt ?? undefined}
                        >
                            {tip}
                        </div>
                    )}
                    {selectedNodes.length > 0 && !pending && !reverse && !marqueeing && !dragging && !disabled && (
                        <Toolbar
                            className="absolute bottom-3 left-1/2 z-5 w-max max-w-[calc(100%_-_24px)] -translate-x-1/2 flex-wrap justify-center @max-[640px]/logic-stage:bottom-14"
                            data-canvas-obstacle
                            data-logic-selection-tools
                            label={shell('selectionTools')}
                            variant="floating"
                        >
                            {ws.moduleNode && selectedNodes.length === 1 && (
                                <>
                                    <SimpleTooltip label={moduleText('openHint')}>
                                        <Button type="button" size="sm" variant="secondary" data-logic-module="open" onClick={() => void ws.openModule()}>
                                            <LogIn />
                                            {moduleText('open')}
                                        </Button>
                                    </SimpleTooltip>
                                    <ToolbarSeparator />
                                </>
                            )}
                            <IconButton label={shell('addFrame')} icon={<Frame />} size="icon-sm" data-logic-group onClick={ws.groupSelection} />
                            <IconButton
                                label={moduleText('save')}
                                icon={<Layers />}
                                size="icon-sm"
                                data-logic-module="save"
                                onClick={() => ws.setModuleDialog('save')}
                            />
                            <IconButton label={text('copyNodes')} icon={<Copy />} size="icon-sm" onClick={() => void ws.clipboard()} />
                            <IconButton label={text('duplicateNodes')} icon={<CopyPlus />} size="icon-sm" data-logic-duplicate onClick={ws.duplicate} />
                            <IconButton
                                label={text('delete')}
                                icon={<Trash2 />}
                                size="icon-sm"
                                variant="destructive-ghost"
                                onClick={() => ws.removeSelection()}
                            />
                        </Toolbar>
                    )}
                    <div
                        ref={notices}
                        className="absolute left-3 top-3 z-6 flex w-[min(500px,calc(100%_-_24px))] flex-col gap-1.5 data-[placed=false]:invisible"
                        data-logic-notices
                        data-placed={!!noticesAt}
                        style={noticesAt ?? undefined}
                    >
                        {ws.removed && (
                            <div
                                className="pointer-events-auto flex w-full max-w-[500px] flex-col gap-2 rounded-control border border-info/45 bg-popover p-3 text-ui-sm leading-normal text-fg-1 shadow-e2"
                                data-canvas-obstacle
                                role="status"
                                data-logic-removed-edges={ws.removed.wires.length}
                                data-logic-removed-cause={ws.removed.cause}
                            >
                                <div className="flex items-start gap-3">
                                    <span className="min-w-0 flex-1">
                                        {[
                                            ws.removed.wires.length &&
                                                t(ws.removed.cause === 'cards' ? 'logic.edgesRemovedWithCards' : 'logic.edgesRemoved', {
                                                    count: String(ws.removed.wires.length)
                                                }),
                                            ws.removed.values.length && t('logic.valuesRemoved', {count: String(ws.removed.values.length)})
                                        ]
                                            .filter(Boolean)
                                            .join(' ')}
                                    </span>
                                    <Button className="shrink-0" size="sm" variant="outline" onClick={() => ws.setRemoved(null)}>
                                        {text('edgesRemovedDismiss')}
                                    </Button>
                                </div>
                                <ul className="m-0 flex max-h-40 list-none flex-col gap-1 overflow-y-auto p-0 text-fg-2">
                                    {ws.removed.wires.map(row => {
                                        const key = graphEdgeKey(row.edge);
                                        return (
                                            <li key={key} data-logic-removed-edge={key} className="flex min-w-0 items-baseline gap-1.5">
                                                <span className="min-w-0 truncate" title={row.from}>
                                                    {row.from}
                                                </span>
                                                <span aria-hidden="true" className="shrink-0 text-fg-3">
                                                    →
                                                </span>
                                                <span className="min-w-0 truncate" title={row.to}>
                                                    {row.to}
                                                </span>
                                            </li>
                                        );
                                    })}
                                    {ws.removed.values.map(row => {
                                        const shown = valueText(row.field ?? {id: row.port, type: 'string'}, row.value, undefined, row.capabilityId);
                                        return (
                                            <li
                                                key={row.node + '\u0000' + row.port}
                                                data-logic-removed-value={row.node + '.' + row.port}
                                                className="flex min-w-0 items-baseline gap-1.5"
                                            >
                                                <span className="min-w-0 truncate" title={row.to}>
                                                    {row.to}
                                                </span>
                                                <span aria-hidden="true" className="shrink-0 text-fg-3">
                                                    =
                                                </span>
                                                <span className="min-w-0 truncate" title={shown}>
                                                    {shown}
                                                </span>
                                            </li>
                                        );
                                    })}
                                </ul>
                            </div>
                        )}
                        {ws.repair && (
                            <div
                                className="pointer-events-auto flex w-full max-w-[500px] flex-col gap-2 rounded-control border border-line bg-popover p-3 text-ui-sm leading-normal text-fg-1 shadow-e2"
                                data-canvas-obstacle
                                role="group"
                                aria-label={shell('wireBridgeMany')}
                                data-graph-repair
                            >
                                <div className="flex items-start gap-3">
                                    <span className="min-w-0 flex-1">{shell('wireBridgeMany')}</span>
                                    <IconButton
                                        label={text('repairDismiss')}
                                        icon={<X />}
                                        size="icon-sm"
                                        variant="ghost"
                                        data-graph-repair-dismiss
                                        onClick={ws.dismissRepair}
                                    />
                                </div>
                                <div className="flex max-h-56 flex-col gap-1 overflow-y-auto">
                                    {ws.repair.choices.map(choice => (
                                        <Button
                                            key={choice.capability.id + (choice.narrow ? ':' + choice.narrow.capability.id : '')}
                                            size="sm"
                                            variant="outline"
                                            className="h-auto justify-start whitespace-normal py-2 text-left"
                                            data-graph-repair-apply={choice.capability.id}
                                            data-graph-repair-narrow={choice.narrow?.capability.id}
                                            onClick={() => ws.applyRepair(choice)}
                                        >
                                            <Plus className="shrink-0" />
                                            <span className="grid gap-0.5">
                                                <span>{repairName(choice)}</span>
                                                {choice.narrow && (
                                                    <span className="text-fg-2">
                                                        {t('logic.wiring.narrowNote', {kinds: entityKindsText(narrowingKinds(choice.narrow))})}
                                                    </span>
                                                )}
                                            </span>
                                        </Button>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>
                    <div
                        className="pointer-events-none absolute bottom-3 left-3 right-3 z-5 flex flex-col items-start gap-2 [&>*]:pointer-events-auto"
                        data-logic-canvas-controls
                    >
                        <ZoomControls onFit={stableFitGraph} map={mapToggle} />
                    </div>
                    {fileOver && (
                        <div
                            data-logic-file-drop
                            className="pointer-events-none absolute inset-3 z-20 grid place-items-center rounded-control border-2 border-dashed border-accent bg-accent-soft/90 text-ui text-accent-soft-ink"
                        >
                            {shell('dropFileHint')}
                        </div>
                    )}
                    <DialogShell
                        size="md"
                        open={!!droppedFile}
                        onOpenChange={open => {
                            if (!open) setDroppedFile(null);
                        }}
                        title={shell('dropFileTitle')}
                        description={shell('dropFileDescription', {name: droppedFile ? behaviorDisplayName(droppedFile.document) : ''})}
                        bodyClassName="hidden"
                        secondary={
                            onOpenDocument ? (
                                <Button
                                    variant="outline"
                                    data-logic-file-merge
                                    disabled={disabled}
                                    onClick={() => {
                                        if (droppedFile) {
                                            ws.paste(droppedFile.document, droppedFile.at);
                                            setDroppedFile(null);
                                        }
                                    }}
                                >
                                    {shell('dropFileMerge')}
                                </Button>
                            ) : undefined
                        }
                        primary={
                            onOpenDocument
                                ? {
                                      label: shell('dropFileOpen'),
                                      disabled,
                                      data: {'data-logic-file-open': ''},
                                      onClick: () => {
                                          if (droppedFile) {
                                              onOpenDocument(droppedFile.document);
                                              setDroppedFile(null);
                                          }
                                      }
                                  }
                                : {
                                      label: shell('dropFileMerge'),
                                      disabled,
                                      data: {'data-logic-file-merge': ''},
                                      onClick: () => {
                                          if (droppedFile) {
                                              ws.paste(droppedFile.document, droppedFile.at);
                                              setDroppedFile(null);
                                          }
                                      }
                                  }
                        }
                    >
                        {null}
                    </DialogShell>
                    {children}
                    <PointMenu
                        open={!!ws.edgeMenu}
                        point={ws.edgeMenu ? {x: ws.edgeMenu.x, y: ws.edgeMenu.y} : null}
                        onOpenChange={open => {
                            if (!open) ws.closeEdgeMenu();
                        }}
                    >
                        <DropdownMenuGroup>
                            <DropdownMenuLabel>{text('edgeMenu')}</DropdownMenuLabel>
                            <DropdownMenuItem
                                data-logic-edge-menu-insert
                                disabled={disabled}
                                onClick={() => {
                                    const open = ws.edgeMenu,
                                        edge = open && document.graph.edges.find(row => graphEdgeKey(row) === open.edge);
                                    if (open && edge) insertInto(edge, open.x, open.y);
                                }}
                            >
                                <Plus />
                                {shell('insertCard')}
                            </DropdownMenuItem>
                            <DropdownMenuItem
                                data-logic-edge-menu-bend
                                disabled={disabled}
                                shortcut={<span>{shell('doubleClick')}</span>}
                                onClick={() => {
                                    const open = ws.edgeMenu;
                                    if (open) {
                                        ws.closeEdgeMenu();
                                        addBendAt(open.edge, open.x, open.y);
                                    }
                                }}
                            >
                                <Spline />
                                {shell('addBend')}
                            </DropdownMenuItem>
                        </DropdownMenuGroup>
                        <DropdownMenuSeparator />
                        <DropdownMenuGroup>
                            <DropdownMenuItem
                                variant="danger"
                                data-logic-edge-menu-delete
                                shortcut={<Kbd>Alt</Kbd>}
                                onClick={() => {
                                    const open = ws.edgeMenu;
                                    if (open) ws.removeEdges(edge => graphEdgeKey(edge) === open.edge);
                                }}
                            >
                                <Trash2 />
                                {text('removeEdge')}
                            </DropdownMenuItem>
                            <DropdownMenuItem data-logic-edge-menu-close shortcut={<Kbd>Esc</Kbd>} onClick={ws.closeEdgeMenu}>
                                <X />
                                {text('cancelConnection')}
                            </DropdownMenuItem>
                        </DropdownMenuGroup>
                    </PointMenu>
                    <CanvasPointMenu menu={menu} onClose={() => setMenu(null)} />
                    {eventPick && (
                        <HostEventPicker
                            ws={ws}
                            at={eventPick}
                            onClose={() => {
                                setEventPick(null);
                                stage.current?.focus({preventScroll: true});
                            }}
                        />
                    )}
                    {pop && (
                        <QuickAdd
                            ws={ws}
                            pop={pop}
                            onPreview={setGhost}
                            onClose={() => {
                                setPop(null);
                                setGhost(null);
                                if (pop.from) ws.cancelPending();
                                stage.current?.focus({preventScroll: true});
                            }}
                        />
                    )}
                </section>
            </CanvasContext.Provider>
        </WireObstaclesContext.Provider>
    );
}

/** All canvas, card and problem context actions share Base UI's collision-aware point menu,
 * roving keyboard focus and destructive styling. */
function CanvasPointMenu({menu, onClose}: {menu: {x: number; y: number; items: MenuEntry[]; label: string} | null; onClose: () => void}) {
    const searchable = (menu?.items.filter(item => 'id' in item).length ?? 0) > 10;
    const sections: ReactNode[] = [];
    let group: Extract<MenuEntry, {id: string}>[] = [],
        label = menu ? {text: menu.label, hidden: true} : null,
        key = 0;
    const action = (item: Extract<MenuEntry, {id: string}>) =>
        searchable ? (
            <CommandItem
                key={item.id}
                value={item.label + ' ' + item.id}
                disabled={item.disabled}
                {...item.data}
                icon={item.icon ? <item.icon /> : undefined}
                description={item.detail}
                shortcut={item.shortcut ? <Kbd>{item.shortcut}</Kbd> : item.checked ? <span>✓</span> : undefined}
                variant={item.danger ? 'danger' : 'default'}
                onSelect={() => {
                    onClose();
                    item.onSelect();
                }}
            >
                {item.label}
            </CommandItem>
        ) : (
            <DropdownMenuItem
                key={item.id}
                variant={item.danger ? 'danger' : 'default'}
                disabled={item.disabled}
                {...item.data}
                shortcut={item.shortcut ? <Kbd>{item.shortcut}</Kbd> : item.checked ? <span>✓</span> : undefined}
                onClick={() => {
                    onClose();
                    item.onSelect();
                }}
            >
                {item.icon ? <item.icon /> : <span aria-hidden="true" className="size-4" />}
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                {item.detail && <span className="ml-auto shrink-0 text-label text-fg-3">{item.detail}</span>}
            </DropdownMenuItem>
        );
    const flush = () => {
        if (!label && !group.length) return;
        const heading = label;
        sections.push(
            searchable ? (
                <CommandGroup key={'group:' + key++} heading={heading && !heading.hidden ? heading.text : undefined}>
                    {group.map(action)}
                </CommandGroup>
            ) : (
                <DropdownMenuGroup key={'group:' + key++}>
                    {heading && <DropdownMenuLabel className={heading.hidden ? 'sr-only' : undefined}>{heading.text}</DropdownMenuLabel>}
                    {group.map(action)}
                </DropdownMenuGroup>
            )
        );
        group = [];
        label = null;
    };
    for (const item of menu?.items ?? []) {
        if (item.type === 'separator') {
            flush();
            if (!searchable) sections.push(<DropdownMenuSeparator key={'separator:' + key++} />);
        } else if (item.type === 'header') {
            flush();
            label = {text: item.label, hidden: false};
        } else group.push(item);
    }
    flush();
    if (searchable)
        return (
            <PlacementSearch
                open={!!menu}
                point={menu ? {x: menu.x, y: menu.y} : null}
                label={menu?.label ?? ''}
                onOpenChange={open => {
                    if (!open) onClose();
                }}
            >
                <CommandInput autoFocus aria-label={menu?.label} placeholder={menu?.label} />
                <CommandList>
                    <CommandEmpty>{t('roomEditorPage.noMatch')}</CommandEmpty>
                    {sections}
                </CommandList>
            </PlacementSearch>
        );
    return (
        <PointMenu
            open={!!menu}
            point={menu ? {x: menu.x, y: menu.y} : null}
            onOpenChange={open => {
                if (!open) onClose();
            }}
        >
            {sections}
        </PointMenu>
    );
}

/** The canvas library's own link in the corner reads as part of the tool to a player; its MIT licence does not require it. */
const hiddenAttribution = {hideAttribution: true};
/** Cards, ports and wires carry their own labels and the stage owns the keyboard, so React Flow's built-in
 *  keyboard descriptions (English, referenced by nothing once its keyboard selection is off) stay empty. */
const silentDescriptions = {'node.a11yDescription.default': '', 'node.a11yDescription.keyboardDisabled': '', 'edge.a11yDescription.default': ''};
/** Zoom out, back to 100%, zoom in and fit, with the zoom React Flow is at. Memoised: a card drag re-renders the
 *  canvas on every step, and these controls do not depend on it. */
const ZoomControls = memo(function ZoomControls({onFit, map}: {onFit: () => void; map?: {open: boolean; toggle: () => void}}) {
    const flow = useReactFlow(),
        zoom = useStore(state => state.transform[2]);
    return (
        <Toolbar className="[&_[data-slot=button]]:size-[26px] [&_[data-slot=button]]:min-h-0" data-canvas-obstacle label={text('zoom')} variant="floating">
            <IconButton label={text('zoomOut')} icon={<Minus />} size="icon-sm" onClick={() => void flow.zoomOut()} />
            <SimpleTooltip label={text('resetView')}>
                <button
                    type="button"
                    className="h-[26px] min-w-[46px] rounded-key border-0 bg-transparent px-1 font-mono text-[11px] tabular-nums text-fg-2 hover:bg-raised hover:text-fg-1"
                    aria-label={text('resetView')}
                    onClick={() => void flow.zoomTo(1)}
                >
                    {Math.round(zoom * 100)}%
                </button>
            </SimpleTooltip>
            <IconButton label={text('zoomIn')} icon={<Plus />} size="icon-sm" onClick={() => void flow.zoomIn()} />
            <ToolbarSeparator />
            <IconButton label={text('fitView')} icon={<Maximize />} size="icon-sm" onClick={onFit} />
            {map && (
                <IconButton
                    label={text('miniMap')}
                    icon={<MapIcon />}
                    size="icon-sm"
                    aria-pressed={map.open}
                    data-logic-minimap-toggle
                    className="aria-pressed:bg-accent-soft aria-pressed:text-accent-soft-ink"
                    onClick={map.toggle}
                />
            )}
        </Toolbar>
    );
});

/** The wire in hand while a port is dragged. A lifted wire still starts at its output, a wire pulled back from an input ends there. */
function WireInHand({fromX, fromY, toX, toY, fromHandle, connectionStatus}: ConnectionLineComponentProps<CardNode | AuxNode>) {
    const obstacles = useContext(WireObstaclesContext),
        {wsRef, gesture} = useCanvas(),
        ws = wsRef.current,
        store = useStoreApi<CardNode | AuxNode, WireEdge>(),
        active = gesture.current,
        loose = {x: toX, y: toY};
    let from: GraphPosition | null = anchorOf(store.getState(), fromHandle.nodeId, fromHandle.id ?? '') ?? {x: fromX, y: fromY},
        to = loose,
        kind: PortKind;
    if (fromHandle.type === 'source') kind = portKind(ws.portOf({node: fromHandle.nodeId, port: handlePort(fromHandle.id ?? '')}, 'outputs'));
    else if (active?.kind === 'pluck') {
        from = anchorOf(store.getState(), active.edge.from.node, outHandle(active.edge.from.port));
        kind = portKind(ws.portOf(active.edge.from, 'outputs'));
    } else {
        to = from;
        from = loose;
        kind = portKind(ws.portOf({node: fromHandle.nodeId, port: handlePort(fromHandle.id ?? '')}, 'inputs'));
    }
    if (!from) return null;
    return (
        <path className="logic-edge-line" data-pending data-wire={kind} data-snapped={connectionStatus === 'valid'} d={wirePath(from, to, [], obstacles).d} />
    );
}
/** A wire picked up with the keyboard follows the pointer until a port takes it. */
function HeldWireLine({to}: {to: GraphPosition}) {
    const obstacles = useContext(WireObstaclesContext),
        {wsRef} = useCanvas(),
        ws = wsRef.current,
        from = useStore(
            state => (ws.pending ? anchorOf(state, ws.pending.node, outHandle(ws.pending.port)) : null),
            (a, b) => a?.x === b?.x && a?.y === b?.y
        );
    if (!from) return null;
    return (
        <svg className="pointer-events-none absolute left-0 top-0 overflow-visible" width={1} height={1} aria-hidden="true">
            <path className="logic-edge-line" data-pending data-wire={portKind(ws.pendingPort)} d={wirePath(from, to, [], obstacles).d} />
        </svg>
    );
}

// React Flow's own EdgeWrapper re-renders whenever its internal store's edge lookup entry changes
// reference, which happens for every edge on layout-unrelated updates elsewhere in the graph. Since this
// component reads every bit of interaction state it needs from the store via `useInteractionSlice` (not
// from these props), pin its own re-render to just the props it actually draws from: pinning it here,
// not upstream, is what keeps an unrelated card's hover from re-executing every wire in the graph.
// The shared accessible label is also a prop: renaming a card or port or changing language must refresh the hit path.
const WireView = memo(
    function WireView({id, sourceX, sourceY, targetX, targetY, data}: EdgeProps<WireEdge>) {
        const obstacles = useContext(WireObstaclesContext),
            {wsRef, interaction} = useCanvas();
        const obstaclesRef = useRef(obstacles);
        obstaclesRef.current = obstacles;
        const {bendPoint} = useInteractionSlice(interaction, state => ({bendPoint: state.bendDrag?.edge === id ? state.bendDrag : null}));
        const stored = wsRef.current.document.layout.reroutes?.[id] ?? noBends;
        const bends = useMemo(() => (bendPoint ? stored.map((point, at) => (at === bendPoint.index ? bendPoint.point : point)) : stored), [stored, bendPoint]);
        const [snapshot] = useState(createWirePathSnapshot);
        const path = useMemo(
            () => snapshot({x: sourceX, y: sourceY}, {x: targetX, y: targetY}, bends, obstacles),
            [sourceX, sourceY, targetX, targetY, bends, obstacles]
        );
        return (
            <WireShape
                id={id}
                sourceX={sourceX}
                sourceY={sourceY}
                targetX={targetX}
                targetY={targetY}
                data={data}
                path={path}
                bends={bends}
                obstacles={obstaclesRef}
                document={wsRef.current.document}
                disabled={wsRef.current.disabled}
                language={getLanguage()}
            />
        );
    },
    (prev, next) =>
        prev.id === next.id &&
        prev.sourceX === next.sourceX &&
        prev.sourceY === next.sourceY &&
        prev.targetX === next.targetX &&
        prev.targetY === next.targetY &&
        prev.data?.index === next.data?.index &&
        prev.data?.label === next.data?.label
);

type WireShapeProps = Pick<EdgeProps<WireEdge>, 'id' | 'sourceX' | 'sourceY' | 'targetX' | 'targetY' | 'data'> & {
    path: WirePathShape;
    bends: readonly GraphPosition[];
    obstacles: React.RefObject<readonly WireObstacle[]>;
    document: GraphDocument;
    disabled: boolean;
    language: ReturnType<typeof getLanguage>;
};
/** Obstacle changes still resolve the same route. Only a changed drawing or interaction
 * needs the SVG subtree; handlers read today's obstacles even when the drawing is retained. */
const WireShape = memo(function WireShape({id, sourceX, sourceY, targetX, targetY, data, path, bends, obstacles, document, disabled}: WireShapeProps) {
    const {wsRef, interaction, startBend, moveBend, finishBend, bendMenu, longPress, insertInto} = useCanvas(),
        ws = wsRef.current,
        flow = useReactFlow();
    const {cut, ghost, selected, plucked, selectedBendIndex, connected, flash} = useInteractionSlice(interaction, state => selectWire(state, id, data?.index));
    const names = ws.names,
        index = data?.index ?? -1,
        edge = document.graph.edges[index];
    const stored = document.layout.reroutes?.[id] ?? noBends;
    if (!edge || !data || graphEdgeKey(edge) !== id) return null;
    const key = id,
        from = {x: sourceX, y: sourceY},
        to = {x: targetX, y: targetY},
        {d} = path,
        kind = portKind(ws.portOf(edge.from, 'outputs'));
    const cancelLongPress = () => {
        if (longPress.current) {
            window.clearTimeout(longPress.current.timer);
            if (!longPress.current.fired) longPress.current = null;
        }
    };
    const middle = wirePathMidpoint(path),
        insertLabel = `${shell('insertCard')}: ${names.get(edge.from.node)} → ${names.get(edge.to.node)}`;
    return (
        <g className="group/wire" data-selected={selected}>
            <path
                className="logic-edge-line"
                data-wire={kind}
                data-graph-edge={index}
                data-selected={selected}
                data-connected={connected}
                data-replaced={ghost || undefined}
                data-plucked={plucked}
                data-cut={cut || undefined}
                data-flash={flash || undefined}
                data-route-obscured={path.obscured || undefined}
                style={{strokeDasharray: path.obscured ? '5 4' : undefined}}
                d={d}
            />
            <path
                className="cursor-pointer fill-none stroke-transparent outline-none [pointer-events:stroke] [stroke-width:14] focus-visible:stroke-accent/30 focus-visible:[stroke-width:8] [@media(pointer:coarse)]:[stroke-width:22]"
                data-edge-hit={index}
                d={d}
                tabIndex={disabled ? -1 : 0}
                role="button"
                aria-label={path.obscured ? data.label + ' · ' + shell('wireObscured') : data.label}
                aria-pressed={selected}
                onPointerDown={event => {
                    if (event.button !== 0) return;
                    cancelLongPress();
                    const {clientX: x, clientY: y} = event;
                    longPress.current = {
                        x,
                        y,
                        fired: false,
                        timer: window.setTimeout(() => {
                            if (longPress.current) longPress.current.fired = true;
                            wsRef.current.openEdgeMenu(key, x, y);
                        }, 500)
                    };
                }}
                onPointerMove={event => {
                    const active = longPress.current;
                    if (active && !active.fired && Math.hypot(event.clientX - active.x, event.clientY - active.y) > 8) {
                        window.clearTimeout(active.timer);
                        longPress.current = null;
                    }
                }}
                onPointerUp={cancelLongPress}
                onPointerLeave={cancelLongPress}
                onClick={event => {
                    if (longPress.current?.fired) {
                        longPress.current = null;
                        return;
                    }
                    const current = wsRef.current;
                    if (event.altKey) {
                        event.preventDefault();
                        current.removeEdges(row => graphEdgeKey(row) === key);
                        return;
                    }
                    event.currentTarget.focus();
                    if (key === current.selectedEdge && !current.selectedBend && event.detail < 2) current.openEdgeMenu(key, event.clientX, event.clientY);
                    else current.pickEdge(edge);
                }}
                onDoubleClick={event => {
                    event.preventDefault();
                    event.stopPropagation();
                    const at = flow.screenToFlowPosition({x: event.clientX, y: event.clientY});
                    wsRef.current.addBend(key, at, wireNearest(from, to, stored, at, obstacles.current).hop);
                }}
                onKeyDown={event => {
                    if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        event.stopPropagation();
                        wsRef.current.pickEdge(edge);
                    } else if (event.key === 'Delete' || event.key === 'Backspace') {
                        event.preventDefault();
                        event.stopPropagation();
                        wsRef.current.removeEdges(row => graphEdgeKey(row) === key);
                    }
                }}
                onContextMenu={event => {
                    event.preventDefault();
                    event.stopPropagation();
                    wsRef.current.openEdgeMenu(key, event.clientX, event.clientY);
                }}
            />
            {bends.map((point, at) => (
                <circle
                    key={at}
                    className="cursor-move fill-panel stroke-port-idle [pointer-events:all] [stroke-width:2] data-[wire=exec]:stroke-port-exec data-[selected=true]:fill-accent data-[selected=true]:stroke-accent!"
                    data-wire={kind}
                    data-reroute={at}
                    data-selected={selectedBendIndex === at}
                    cx={point.x}
                    cy={point.y}
                    r={5}
                    role="button"
                    tabIndex={disabled ? -1 : 0}
                    aria-label={shell('bendPoint', {index: String(at + 1)}) + ': ' + names.get(edge.from.node) + ' → ' + names.get(edge.to.node)}
                    onPointerDown={event => startBend(event, edge, at)}
                    onPointerMove={moveBend}
                    onPointerUp={event => finishBend(event)}
                    onPointerCancel={event => finishBend(event, true)}
                    onClick={event => {
                        if (event.altKey) wsRef.current.removeBend(key, at);
                    }}
                    onDoubleClick={event => {
                        event.stopPropagation();
                        wsRef.current.removeBend(key, at);
                    }}
                    onKeyDown={event => {
                        if (event.key === 'Delete' || event.key === 'Backspace') {
                            event.preventDefault();
                            event.stopPropagation();
                            wsRef.current.removeBend(key, at);
                        }
                    }}
                    onContextMenu={event => bendMenu(event, key, at)}
                />
            ))}
            {path.obscured && (
                <Tooltip>
                    <TooltipTrigger
                        render={
                            <g
                                data-wire-obscured
                                data-selected={selected}
                                role="button"
                                aria-pressed={selected}
                                tabIndex={disabled ? -1 : 0}
                                aria-label={shell('wireObscured') + ' · ' + data.label}
                                className="group/obscured cursor-pointer outline-none [pointer-events:all]"
                                transform={`translate(${middle.x} ${middle.y})`}
                                onPointerDown={event => event.stopPropagation()}
                                onClick={event => {
                                    event.stopPropagation();
                                    wsRef.current.pickEdge(edge);
                                }}
                                onKeyDown={event => {
                                    if (event.key === 'Enter' || event.key === ' ') {
                                        event.preventDefault();
                                        event.stopPropagation();
                                        wsRef.current.pickEdge(edge);
                                    }
                                }}
                            >
                                <circle
                                    r={10}
                                    className="fill-panel stroke-accent [stroke-width:1.5] group-focus-visible/obscured:[stroke-width:3] group-data-[selected=true]/obscured:fill-accent-soft group-data-[selected=true]/obscured:[stroke-width:2.5]"
                                />
                                <text textAnchor="middle" dominantBaseline="central" className="fill-accent-ink text-ui-sm font-bold" aria-hidden="true">
                                    !
                                </text>
                            </g>
                        }
                    />
                    <TooltipContent>{shell('wireObscured')}</TooltipContent>
                </Tooltip>
            )}
            {!disabled && !path.obscured && (
                <Tooltip>
                    <TooltipTrigger
                        render={
                            <g
                                className="group/add cursor-pointer opacity-0 outline-none transition-opacity duration-120 [pointer-events:all] group-hover/wire:opacity-100 group-data-[selected=true]/wire:opacity-100 focus-visible:opacity-100"
                                data-edge-add={index}
                                transform={`translate(${middle.x} ${middle.y})`}
                                role="button"
                                tabIndex={0}
                                aria-label={insertLabel}
                                onPointerDown={event => event.stopPropagation()}
                                onClick={event => {
                                    event.stopPropagation();
                                    insertInto(edge, event.clientX, event.clientY);
                                }}
                                onKeyDown={event => {
                                    if (event.key !== 'Enter' && event.key !== ' ') return;
                                    event.preventDefault();
                                    event.stopPropagation();
                                    const rect = event.currentTarget.getBoundingClientRect();
                                    insertInto(edge, rect.right + 8, rect.top);
                                }}
                            >
                                <circle
                                    className="fill-panel stroke-accent [stroke-width:1.5] group-hover/add:fill-active group-hover/add:[stroke-width:2] group-focus-visible/add:fill-active group-focus-visible/add:[stroke-width:2]"
                                    r={9}
                                />
                                <path className="stroke-accent-ink [stroke-width:1.6] [stroke-linecap:round]" d="M-4 0H4M0 -4V4" />
                            </g>
                        }
                    />
                    <TooltipContent>{insertLabel}</TooltipContent>
                </Tooltip>
            )}
        </g>
    );
});

// Same reasoning as WireView above, for cards: React Flow's own NodeWrapper re-renders whenever
// `nodeLookup.get(id)` yields a new object reference, which happens for every node on updates that have
// nothing to do with this card. Everything this component actually reads — hover, drag, selection,
// refusals, problems — comes from the interaction store or context, not these props, so the props
// worth reacting to are just `id` and `selected`; a custom comparator makes that the sole trigger for
// re-executing the body, instead of inheriting whatever churn React Flow's own store produces upstream.
const CardView = memo(
    function CardView({id, selected}: NodeProps<CardNode>) {
        const {wsRef, interaction, edgeIndex, nodeMenu, problems, problemMenu, hostEventMenu, gesture} = useCanvas(),
            ws = wsRef.current;
        const {document, disabled, names} = ws,
            row = ws.positions.get(id),
            updateInternals = useUpdateNodeInternals();
        // An input the card's settings leave without effect is not drawn unless a wire still reaches it.
        const inactive = row ? inactiveInputs(row.node) : null;
        const inputs = authorPorts(row?.meta?.graph?.inputs ?? []).filter(port => !inactive?.has(port.id) || edgeIndex.has('in:' + id + ':' + port.id)),
            outputs = authorPorts(row?.meta?.graph?.outputs ?? []);
        // The handles are measured with the card; a port that changes without the card changing size needs a new measure.
        const signature = [...inputs.map(port => 'in:' + port.id), ...outputs.map(port => 'out:' + port.id)].join(),
            measured = useRef(signature);
        useEffect(() => {
            if (measured.current !== signature) {
                measured.current = signature;
                updateInternals(id);
            }
        }, [signature]);
        const snapped = useStore(state =>
            state.connection.inProgress && state.connection.isValid && state.connection.toHandle?.nodeId === id ? (state.connection.toHandle.id ?? '') : ''
        );
        // The port the wire in hand is over, whether it can land there or not: a refused port says why right beside it.
        const aimed = useStore(state => (state.connection.inProgress && state.connection.toHandle?.nodeId === id ? (state.connection.toHandle.id ?? '') : ''));
        // This is the one thing that changes on plain hover: reading only this card's slice (not the whole
        // context) is what keeps a hover from re-rendering every other card on the graph.
        const {fit, dim, heldSide, refusals, bridges, reverseNode, reversePort, pendingNode, pendingPort, related, flashCard, flashSide, flashPort} =
            useInteractionSlice(interaction, state => selectCard(state, id));
        // A card holding a picked game resource (a wave, a table row) prints its name: it asks for that table once and redraws when it is read.
        // Only a card with such a field listens; every other card stays out of the resource tables' updates.
        const holdsResource = [...(row?.meta?.graph?.parameters ?? []), ...inputs].some(field => field.resourceKind);
        useSyncExternalStore(holdsResource ? subscribeResourceEntries : noSubscribe, resourceEntriesVersion, resourceEntriesVersion);
        const hostLevel = useContext(HostLevelContext);
        const objectLabels = useMapObjectChoiceLabels(row?.meta?.graph?.parameters.some(field => field.type === 'object-address') ? hostLevel : null);
        // A chosen game sound prints its name, read from the same sound list the picker uses.
        const soundFields = row
            ? [...(row.meta?.graph?.inputs ?? []), ...(row.meta?.graph?.parameters ?? [])].flatMap(field => {
                  const purpose = audioParameterPurpose(row.node.capabilityId, field);
                  return purpose ? [{id: field.id, purpose}] : [];
              })
            : [];
        const soundIndex = useQuery({...audioFieldIndexQuery, enabled: soundFields.length > 0});
        const soundOptions = soundIndex.data ? readableAudioCatalog(soundIndex.data) : [];
        const soundNames = (fieldId: string) => {
            const field = soundFields.find(entry => entry.id === fieldId);
            if (!field || !row) return undefined;
            const chosen = audioIdFromValue(row.node.inputs?.[fieldId] ?? row.node.parameters[fieldId]),
                name = chosen === undefined ? undefined : resolveAudioSelection(soundOptions, field.purpose, chosen)?.displayName;
            return name ? new Map([[String(chosen), name]]) : undefined;
        };
        const valueChoices = (field: {id: string; type: string}) =>
            soundNames(field.id) ??
            (field.type === 'object-address'
                ? objectLabels
                : row && isObjectiveChoiceField(row.node.capabilityId, field.id)
                  ? new Map(
                        objectiveFieldChoices(row.node.capabilityId, field.id, hostLevel, row.node.parameters, row.node.inputs).map(choice => [
                            choice.value,
                            choice.label
                        ])
                    )
                  : row && isTerminalSlotField(row.node.capabilityId, field.id)
                    ? new Map(terminalSlotChoices(document, id, hostLevel).choices.map(choice => [String(choice.value), choice.label]))
                    : undefined);
        const hostName = useBehaviorHostName(document.layout.host?.trigger === id ? document.layout.host : undefined);
        const wantedKinds = row
            ? cardResourceKinds(
                  [
                      ...(row.meta?.graph?.parameters ?? []).map(field => [field, row.node.parameters?.[field.id]] as const),
                      ...inputs.map(field => [field, row.node.inputs?.[field.id]] as const)
                  ],
                  hostLevel
              ).join()
            : '';
        const resourceScope = hostLevel ? levelResourceScope(hostLevel) : null;
        useEffect(() => {
            for (const kind of wantedKinds ? wantedKinds.split(',') : []) requestResourceEntries(kind as GraphResourceKind, hostLevel);
        }, [wantedKinds, hostLevel, resourceScope]);
        if (!row) return null;
        const {node, meta} = row,
            look = cardKind(node.capabilityId, meta?.kind);
        const edgeOn = (side: 'inputs' | 'outputs', port: string) => edgeIndex.get((side === 'inputs' ? 'in:' : 'out:') + id + ':' + port);
        const refusalOf = (side: 'inputs' | 'outputs', port: string) =>
            heldSide !== undefined && heldSide !== side ? refusals.get(id + ':' + port) : undefined;
        const bridgeOf = (side: 'inputs' | 'outputs', port: string) => (heldSide !== undefined && heldSide !== side ? bridges.get(id + ':' + port) : undefined);
        const tooltip = (side: 'inputs' | 'outputs', port: GraphPort, connected: boolean, child: React.ReactElement) => {
            const refusal = refusalOf(side, port.id),
                bridge = bridgeOf(side, port.id),
                own = side === 'outputs' && hosted && port.id === hostOut;
            return (
                <Tooltip>
                    <TooltipTrigger data-tooltip-local render={child} />
                    <TooltipContent
                        layout="rich"
                        side={side === 'inputs' ? 'left' : 'right'}
                        className="max-w-80"
                        tone={refusal && !bridge ? 'warn' : 'default'}
                    >
                        <div className="flex items-center gap-2">
                            <span className="size-2.5 shrink-0 [&_.logic-port-mark]:static!">
                                <PortMark port={port} connected={connected} />
                            </span>
                            <strong className="min-w-0 flex-1 text-ui-sm font-medium text-fg-1">{nodePortLabel(port, node.capabilityId)}</strong>
                            <span className="shrink-0 text-[11px] text-fg-3">
                                {connected
                                    ? shell('portConnected')
                                    : side === 'inputs'
                                      ? ws.missingFields.has(id + ':input:' + port.id)
                                          ? text('required')
                                          : port.optional
                                            ? text('optional')
                                            : null
                                      : null}
                            </span>
                        </div>
                        <p className="mt-1 text-[11px] text-fg-3">{nodePortType(port)}</p>
                        <p className="mt-1 text-ui-sm leading-snug text-fg-2">
                            {own
                                ? shell(holder ? 'hostThisHintHolder' : hostWording(hosted, 'hostThisHint'), {
                                      name: hostName,
                                      port: nodePortLabel(port, node.capabilityId)
                                  })
                                : nodePortHelp(port, node.capabilityId, side)}
                        </p>
                        {bridge ? (
                            <p className="mt-1 flex items-center gap-1.5 text-ui-sm text-fg-1">
                                <ArrowLeftRight className="size-3 shrink-0" />
                                {bridgeHint(bridge)}
                            </p>
                        ) : (
                            refusal && <p className="mt-1 text-ui-sm text-fg-2">{refusalText(refusal)}</p>
                        )}
                        <p className="mt-2 flex items-center gap-1.5 text-[11px] text-fg-3">
                            {shell('portUseHint')} <Kbd>Enter</Kbd>
                        </p>
                    </TooltipContent>
                </Tooltip>
            );
        };
        const issues = problems.get(node.id) ?? [],
            worst = issues.some(row => row.severity === 'error') ? 'error' : issues.some(row => row.severity === 'warning') ? 'warn' : 'info';
        // The trigger a hosted behaviour was opened with: its host output is "this object", fixed by the mount.
        const host = document.layout.host,
            hosted = host?.trigger === node.id ? host : undefined,
            hostOut = hosted?.port ?? null;
        const holder = !!hosted && !!meta && hostEventIsHolder(meta, hosted, hosted.port);
        const flashed = (side: 'inputs' | 'outputs', port: string) => (flashSide === side && flashPort === port) || undefined;
        /** Pointer clicks and keyboard activation use the same connection and refusal path. */
        const selectPort = (side: 'inputs' | 'outputs', port: string, edge: GraphEdge | undefined) => {
            if (disabled) return;
            if (side === 'inputs' && ws.pending) linkPorts(ws, ws.pending, {node: id, port});
            else ws.selectPort(id, side, port, edge);
        };
        const click = (side: 'inputs' | 'outputs', port: string, edge: GraphEdge | undefined) => (event: React.MouseEvent) => {
            event.stopPropagation();
            selectPort(side, port, edge);
        };
        const keys = (side: 'inputs' | 'outputs', port: string, edge: GraphEdge | undefined) => (event: React.KeyboardEvent) => {
            if (event.key !== 'Enter' && event.key !== ' ') return;
            event.preventDefault();
            event.stopPropagation();
            selectPort(side, port, edge);
        };
        const own = (record: Record<string, JsonValue> | undefined, key: string) => !!record && Object.prototype.hasOwnProperty.call(record, key);
        const optionValues = meta ? cardOptionSummaryParts(node, meta) : [];
        /** The reason with both cards' actual values, read from the gesture that holds the wire. */
        const aimedRefusalText = (port: string, refusal: WireRefusal) => {
            const held = gesture.current;
            if (!held) return refusalText(refusal);
            if (held.kind === 'reverse') return connectionRefusalText(ws, {node: id, port}, {node: held.node, port: held.port}, refusal);
            return connectionRefusalText(ws, held.kind === 'pluck' ? held.edge.from : {node: held.node, port: held.port}, {node: id, port}, refusal);
        };
        // A required field the author exposed as an input and has not chosen yet is a choice waiting (guidance), not a red gap.
        const waiting = new Set(
            issues.flatMap(row => (row.pending && row.target ? [row.target.port ? 'input:' + row.target.port.id : 'parameter:' + row.target.parameter] : []))
        );
        return (
            <article
                className="logic-node"
                data-graph-node={node.id}
                data-kind={meta?.kind}
                data-look={look}
                data-hosted={hosted ? true : undefined}
                data-capability-status={ws.statuses.get(node.id)}
                data-selected={selected}
                data-flash={flashCard || undefined}
                data-fit={fit || undefined}
                data-dim={dim || undefined}
                data-related={related || undefined}
            >
                {look === 'module' && (
                    <div className="absolute -top-1.5 left-1 -z-1 h-full w-[200px] rounded-control border border-line bg-page" aria-hidden="true" />
                )}
                {issues.length > 0 && (
                    <RichTooltip
                        icon={TriangleAlert}
                        tone={worst}
                        title={shell('problemBadge', {count: String(issues.length)})}
                        rows={issues.map(issue => ({
                            label: issue.message,
                            tone: issue.severity === 'error' ? 'error' : issue.severity === 'warning' ? 'warn' : 'info'
                        }))}
                        moreLabel={count => shell('tooltipMore', {count: String(count)})}
                    >
                        <button
                            type="button"
                            className="nodrag nopan group/problem absolute -left-3 -top-3 z-3 grid size-6 min-w-6 cursor-pointer place-items-center rounded-full border-0 bg-transparent p-0 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
                            data-severity={worst}
                            data-node-problems={issues.length}
                            aria-label={shell('problemBadge', {count: String(issues.length)})}
                            onClick={event => problemMenu(event, node.id)}
                            onContextMenu={event => problemMenu(event, node.id)}
                        >
                            <span
                                aria-hidden
                                className="size-2.5 rounded-full border-2 border-page bg-danger group-data-[severity=warn]/problem:bg-warn group-data-[severity=info]/problem:bg-info"
                            />
                            <span className="sr-only">{issues.length}</span>
                        </button>
                    </RichTooltip>
                )}
                <div className="logic-node-head">
                    <button
                        type="button"
                        className="logic-node-title"
                        data-node-title={node.id}
                        aria-pressed={selected}
                        onDoubleClick={() => ws.editName(node.id)}
                        onContextMenu={event => nodeMenu(event, node.id)}
                        onKeyDown={event => {
                            if (event.key === 'F2') {
                                event.preventDefault();
                                event.stopPropagation();
                                ws.editName(node.id);
                            } else if (event.key === 'Delete' && !disabled) {
                                event.preventDefault();
                                event.stopPropagation();
                                event.currentTarget.closest<HTMLElement>('.logic-stage')?.focus({preventScroll: true});
                                ws.removeSelection(ws.selectedNodes.includes(node.id) ? ws.selectedNodes : [node.id]);
                            } else if ((event.key === 'Enter' || event.key === ' ') && !ws.selectedNodes.includes(node.id)) {
                                event.preventDefault();
                                event.stopPropagation();
                                ws.pick(node.id);
                            }
                        }}
                    >
                        <KindMark kind={look} />
                        <span className="min-w-0 truncate text-fg-1" data-node-name>
                            {hosted && meta ? hostEventName(meta, hosted, hosted.port) : names.get(node.id)}
                        </span>
                    </button>
                    {/* The lock sits on the title bar; a trigger not keyed to a terminal command can change which event it listens to. */}
                    {hosted && (
                        <SimpleTooltip label={shell(hosted.command === undefined ? 'hostTriggerHint' : 'hostTriggerCommandHint', {name: hostName})}>
                            {hosted.command === undefined && !disabled ? (
                                <button
                                    type="button"
                                    className={cn(hostChip, 'nodrag nopan cursor-pointer border-0 hover:bg-accent/30 focus-visible:bg-accent/30')}
                                    data-node-host={hosted.kind + ':' + hosted.ref}
                                    data-host-event-open
                                    aria-haspopup="dialog"
                                    aria-label={shell('hostSwap') + ' · ' + shell('hostTriggerHint', {name: hostName})}
                                    onClick={event => {
                                        event.stopPropagation();
                                        hostEventMenu(event.currentTarget);
                                    }}
                                >
                                    <Anchor aria-hidden="true" />
                                    {shell('hostSwap')}
                                    <ChevronDown aria-hidden="true" />
                                </button>
                            ) : (
                                <span className={hostChip} data-node-host={hosted.kind + ':' + hosted.ref}>
                                    <Anchor aria-hidden="true" />
                                    {shell('hostTrigger')}
                                </span>
                            )}
                        </SimpleTooltip>
                    )}
                </div>
                <div className="py-1.5">
                    {Array.from({length: portRows(meta)}, (_, index) => {
                        const input = inputs[index],
                            output = outputs[index];
                        const inEdge = input && edgeOn('inputs', input.id),
                            outEdge = output && edgeOn('outputs', output.id);
                        const missing = input && ws.missingFields.has(node.id + ':input:' + input.id);
                        const inRefusal = input && refusalOf('inputs', input.id),
                            outRefusal = output && refusalOf('outputs', output.id);
                        const inBridge = input && bridgeOf('inputs', input.id),
                            outBridge = output && bridgeOf('outputs', output.id);
                        const inMode = inBridge ? 'bridge' : inRefusal === null ? 'direct' : undefined,
                            outMode = outBridge ? 'bridge' : outRefusal === null ? 'direct' : undefined;
                        return (
                            <div className="relative flex h-[26px] items-center gap-1.5 whitespace-nowrap px-3 text-ui-sm text-fg-2" key={index}>
                                {input &&
                                    tooltip(
                                        'inputs',
                                        input,
                                        !!inEdge,
                                        <div
                                            className="logic-port nodrag nopan"
                                            data-side="in"
                                            data-port={`${node.id}:inputs:${input.id}`}
                                            data-port-type={input.type}
                                            data-port-kind={portKind(input)}
                                            data-connected={!!inEdge}
                                            data-connectable={!!inMode}
                                            data-connection-mode={inMode}
                                            data-snap={snapped === inHandle(input.id) || undefined}
                                            data-flash={flashed('inputs', input.id)}
                                            data-missing={missing || undefined}
                                            data-pending={(input && waiting.has('input:' + input.id)) || undefined}
                                            data-refusal={inRefusal ?? undefined}
                                            role="button"
                                            tabIndex={disabled ? -1 : 0}
                                            aria-label={`${names.get(node.id)} ${text('inputs')} ${portTitle(input, node.capabilityId)}`}
                                            aria-description={inBridge ? bridgeHint(inBridge) : undefined}
                                            aria-pressed={reverseNode === node.id && reversePort === input.id}
                                            aria-disabled={disabled || (reverseNode !== undefined && !(reverseNode === node.id && reversePort === input.id))}
                                            onClick={click('inputs', input.id, inEdge)}
                                            onKeyDown={keys('inputs', input.id, inEdge)}
                                        >
                                            <Handle type="target" position={Position.Left} id={inHandle(input.id)} isConnectable={!disabled}>
                                                <PortMark port={input} connected={!!inEdge} />
                                            </Handle>
                                            <span>{nodePortLabel(input, node.capabilityId)}</span>
                                            {inBridge && <ArrowLeftRight data-port-bridge aria-hidden="true" className="ml-1.5 size-3 shrink-0" />}
                                            {!inEdge && own(node.inputs, input.id) && (
                                                <strong
                                                    className="ml-1.5 max-w-20 shrink-0 truncate font-mono text-ui-sm font-medium text-fg-1"
                                                    data-port-value={input.id}
                                                >
                                                    {valueText(input, node.inputs?.[input.id], document.audio, node.capabilityId, valueChoices(input))}
                                                </strong>
                                            )}
                                            {input.optional && !inEdge && !own(node.inputs, input.id) && (
                                                <small
                                                    className="mx-0.5 ml-1 h-4 shrink-0 rounded-[3px] border border-line px-1 text-[10px] leading-[14px] text-fg-3"
                                                    data-port-note="optional"
                                                >
                                                    {text('optional')}
                                                </small>
                                            )}
                                            {missing && (
                                                <small className="logic-required" data-port-note="required">
                                                    {text('required')}
                                                </small>
                                            )}
                                            {aimed === inHandle(input.id) && inRefusal && !inBridge && (
                                                <em className="logic-port-refusal" role="status" data-logic-port-refusal={inRefusal}>
                                                    {aimedRefusalText(input.id, inRefusal)}
                                                </em>
                                            )}
                                        </div>
                                    )}
                                {output &&
                                    tooltip(
                                        'outputs',
                                        output,
                                        !!outEdge,
                                        <div
                                            className="logic-port nodrag nopan"
                                            data-side="out"
                                            data-port={`${node.id}:outputs:${output.id}`}
                                            data-port-type={output.type}
                                            data-port-kind={portKind(output)}
                                            data-connected={!!outEdge}
                                            data-connectable={!!outMode}
                                            data-connection-mode={outMode}
                                            data-snap={snapped === outHandle(output.id) || undefined}
                                            data-flash={flashed('outputs', output.id)}
                                            data-refusal={outRefusal ?? undefined}
                                            role="button"
                                            tabIndex={disabled ? -1 : 0}
                                            aria-label={`${names.get(node.id)} ${text('outputs')} ${portTitle(output, node.capabilityId)}`}
                                            aria-description={outBridge ? bridgeHint(outBridge) : undefined}
                                            aria-pressed={pendingNode === node.id && pendingPort === output.id}
                                            aria-disabled={disabled}
                                            onClick={click('outputs', output.id, outEdge)}
                                            onKeyDown={keys('outputs', output.id, outEdge)}
                                        >
                                            {output.id === hostOut ? (
                                                <span className={hostChip} data-this-object>
                                                    <Anchor aria-hidden="true" />
                                                    {shell(holder ? 'hostThisHolder' : hostWording(hosted!, 'hostThis'))}
                                                </span>
                                            ) : (
                                                <span>{nodePortLabel(output, node.capabilityId)}</span>
                                            )}
                                            {outBridge && <ArrowLeftRight data-port-bridge aria-hidden="true" className="ml-1.5 size-3 shrink-0" />}
                                            {maybeMissing(output, node.capabilityId) && (
                                                <small
                                                    className="mx-0.5 mr-1 h-4 shrink-0 rounded-[3px] border border-line px-1 text-[10px] leading-[14px] text-fg-3"
                                                    data-port-note="maybe-missing"
                                                >
                                                    {shell('portMaybeMissing')}
                                                </small>
                                            )}
                                            {aimed === outHandle(output.id) && outRefusal && !outBridge && (
                                                <em className="logic-port-refusal" role="status" data-logic-port-refusal={outRefusal}>
                                                    {aimedRefusalText(output.id, outRefusal)}
                                                </em>
                                            )}
                                            <Handle type="source" position={Position.Right} id={outHandle(output.id)} isConnectable={!disabled}>
                                                <PortMark port={output} connected={!!outEdge} />
                                            </Handle>
                                        </div>
                                    )}
                            </div>
                        );
                    })}
                    {cardParameters(meta, node).map(parameter => {
                        const unfilled = ws.missingFields.has(node.id + ':parameter:' + parameter.id);
                        return (
                            <div
                                key={parameter.id}
                                className="flex h-[26px] min-w-0 items-center justify-between gap-2 px-3 text-ui-sm"
                                data-node-parameter={parameter.id}
                                data-missing={unfilled || undefined}
                                data-pending={waiting.has('parameter:' + parameter.id) || undefined}
                            >
                                <span className="min-w-0 truncate text-fg-2">{nodeParameterLabel(node.capabilityId, parameter.id)}</span>
                                {unfilled && (
                                    <small className="logic-required" data-field-required>
                                        {text('required')}
                                    </small>
                                )}
                                <strong className="max-w-24 shrink-0 truncate font-mono font-medium text-fg-1">
                                    {valueText(parameter, node.parameters[parameter.id], document.audio, node.capabilityId, valueChoices(parameter))}
                                </strong>
                            </div>
                        );
                    })}
                    {optionValues.map((value, index) => (
                        <div key={index} className="h-[26px] truncate px-3 text-ui-sm leading-[26px] text-fg-2" data-node-option>
                            {value}
                        </div>
                    ))}
                </div>
            </article>
        );
    },
    (prev, next) => prev.id === next.id && prev.selected === next.selected
);

/** A frame sits behind the cards it holds; only its head takes the pointer, and its grip moves every card in it. */
function FrameView({data}: NodeProps<FrameNode>) {
    const {wsRef} = useCanvas(),
        ws = wsRef.current,
        {disabled} = ws,
        group = ws.document.layout.groups?.find(row => row.id === data.group);
    if (!group) return null;
    return (
        <div className="pointer-events-none box-border size-full rounded-[10px] border border-info/35 bg-info/5" data-graph-group={group.id}>
            <div className="pointer-events-auto flex h-8 items-center gap-0.5 pl-1.5 pr-1">
                <IconButton
                    className="size-6 shrink-0 cursor-grab text-info [&_svg]:size-3.5"
                    data-group-grip
                    label={text('moveGroup')}
                    icon={<Frame />}
                    size="icon-sm"
                />
                <Input
                    key={group.label}
                    className="nodrag h-6 min-w-0 flex-1 border-transparent bg-transparent px-1 text-ui-sm font-semibold text-info focus:border-line focus:bg-page"
                    aria-label={text('groupName')}
                    defaultValue={group.label}
                    disabled={disabled}
                    onBlur={event => {
                        const label = event.target.value.trim();
                        if (label && label !== group.label) ws.runCommands([{command: 'behavior.renameGroup', args: {group: group.id, name: label}}]);
                        else event.target.value = group.label;
                    }}
                />
                <IconButton
                    variant="destructive-ghost"
                    className="nodrag size-6 shrink-0 [&_svg]:size-3.5"
                    size="icon-sm"
                    disabled={disabled}
                    label={text('ungroup')}
                    icon={<X />}
                    onClick={() => ws.runCommands([{command: 'behavior.ungroup', args: {group: group.id}}])}
                />
            </div>
        </div>
    );
}
/** The resident flow's block sits this far left of its stage card; the connector fills the gap. */
const baseFlowWidth = nodeWidth,
    baseFlowReach = nodeWidth + 44;
function BaseFlowView({data}: NodeProps<BaseFlowNode>) {
    return (
        <div className="relative" data-base-flow-node="">
            <NativeFlowBlock flow={data.flow} />
            <span aria-hidden="true" className="absolute left-full top-1/2 flex w-11 -translate-y-1/2 items-center text-fg-3">
                <span className="h-px flex-1 bg-current" />
                <ArrowRight className="-ml-1 size-3" />
            </span>
        </div>
    );
}
const nodeTypes = {card: CardView, frame: FrameView, base: BaseFlowView};
const edgeTypes = {wire: WireView};

/** The card a quick-add row would place, faint, with the wires it would take: from the held port, or both ends of the wire it splits. */
function GhostCard({ghost}: {ghost: Ghost}) {
    const state = useStoreApi().getState(),
        obstacles = useContext(WireObstaclesContext),
        {position, height} = ghost;
    const left = {x: position.x - 9, y: position.y + portRowCentre(ghost.inRow)},
        right = {x: position.x + nodeWidth + 9, y: position.y + portRowCentre(ghost.outRow)};
    const wires: {from: GraphPosition; to: GraphPosition}[] = [];
    if (ghost.from) {
        const end = anchorOf(state, ghost.from.node, ghost.from.side === 'outputs' ? outHandle(ghost.from.port) : inHandle(ghost.from.port));
        if (end) wires.push(ghost.from.side === 'outputs' ? {from: end, to: left} : {from: right, to: end});
    }
    if (ghost.insert) {
        const from = anchorOf(state, ghost.insert.from.node, outHandle(ghost.insert.from.port)),
            to = anchorOf(state, ghost.insert.to.node, inHandle(ghost.insert.to.port));
        if (from) wires.push({from, to: left});
        if (to) wires.push({from: right, to});
    }
    return (
        <>
            <svg className="pointer-events-none absolute left-0 top-0 overflow-visible opacity-70" width={1} height={1} aria-hidden="true">
                {wires.map((wire, index) => (
                    <path key={index} className="logic-edge-line" data-pending d={wirePath(wire.from, wire.to, [], obstacles).d} />
                ))}
            </svg>
            <div
                className="pointer-events-none absolute left-0 top-0 box-border rounded-control border border-dashed border-accent bg-panel/55 opacity-85"
                data-look={ghost.kind}
                data-logic-ghost
                aria-hidden="true"
                style={{transform: `translate(${position.x}px,${position.y}px)`, width: nodeWidth, height}}
            >
                <div className="flex h-8 items-center gap-[7px] overflow-hidden whitespace-nowrap px-2 text-ui-sm font-semibold text-fg-2">
                    <KindMark kind={ghost.kind} />
                    <span className="min-w-0 truncate">{ghost.name}</span>
                </div>
            </div>
        </>
    );
}

type QuickMatch = WireMatch | WireInsertion | undefined;
const refusalOfMatch = (match: QuickMatch) => (match && 'refusal' in match ? match.refusal : undefined);
/** Search-to-place at a canvas point. With a wire in hand, from either end, it lists the cards that can take the wire; into the
 *  middle of a wire, the cards that take its value and hand it on. The cards that cannot are counted, and listed with the reason
 *  on request or when searched for. Placing connects the wire in the same edit (splitting it when inserting), a card pulled back
 *  from an input lands left of the card it feeds, and the row under the pointer or keys is drawn on the canvas where it lands. */
const quickAddKindOrder = ['trigger', 'action', 'selector', 'condition', 'control', 'modifier', 'module'];
const quickAddProviderOrder = ['selector', 'modifier', 'condition', 'trigger', 'action', 'control', 'module'];
function QuickAdd({ws, pop, onPreview, onClose}: {ws: LogicWorkspaceState; pop: Pop; onPreview: (ghost: Ghost | null) => void; onClose: () => void}) {
    const language = useLanguage();
    const store = useStoreApi();
    const [query, setQuery] = useState(pop.query ?? ''),
        [active, setActive] = useState(0),
        [showRefused, setShowRefused] = useState(false),
        list = useRef<HTMLDivElement>(null);
    const held = pop.from && ws.heldWire(pop.from),
        insert = pop.insert;
    const [addressChoice, setAddressChoice] = useState<{
        entry: ReturnType<typeof authoringLibrary>[number];
        position: GraphPosition;
        document: GraphDocument;
        held: HeldWire;
    } | null>(null);
    const allowedCategories = useMemo(() => (addressChoice ? mapObjectPlacementCategories(addressChoice.held.port) : undefined), [addressChoice]);
    // A value that may be missing is checked first, so the when-present card leads the list.
    const guardPort = held?.side === 'outputs' ? held : insert ? {node: insert.from.node, port: ws.portOf(insert.from, 'outputs')} : undefined;
    const guard = !!guardPort?.port && maybeMissing(guardPort.port, ws.positions.get(guardPort.node)!.node.capabilityId);
    const rows = useMemo(() => {
        const entries = authoringLibrary(ws.document, {search: query, category: pop.category})
            .filter(entry => entry.status === 'exportable')
            .map(entry => ({
                entry,
                match: (held ? ws.candidate(entry.capability, held) : insert ? ws.insertion(entry.capability, insert) : undefined) as QuickMatch
            }));
        const selectable = (row: (typeof entries)[number]) =>
            !refusalOfMatch(row.match) || needsMapObjectSelection(row.entry.capability, held, row.match && 'refusal' in row.match ? row.match : undefined);
        const good = entries.filter(selectable),
            bad = entries.filter(row => !selectable(row));
        // Cards for what the behaviour is attached to come first, grouped by what they do: when, do, choose targets, then the rest.
        // Cards for other objects follow in one group.
        const subject = authoringLibrarySubject(ws.document),
            away = (row: (typeof entries)[number]) => !!subject && !row.entry.subjects.includes(subject);
        const rank = (row: (typeof entries)[number]) => (guard && row.entry.capability.id === forgeControlKindIds.present ? 0 : away(row) ? 2 : 1);
        const kindOf = (row: (typeof entries)[number]) => cardKind(row.entry.capability.id, row.entry.capability.kind) ?? '';
        // Feeding a value into a card asks for cards that hand one over, so targets and calculations lead there.
        const order = held?.side === 'inputs' && held.port?.type !== 'execution' ? quickAddProviderOrder : quickAddKindOrder;
        const kindRank = (row: (typeof entries)[number]) => {
            const index = order.indexOf(kindOf(row));
            return index < 0 ? order.length : index;
        };
        const group = (row: (typeof entries)[number]) =>
            rank(row) === 0 ? shell('quickAddCheckFirst') : rank(row) === 2 ? shell('pickerElsewhere') : kindLabel(kindOf(row));
        // Within a group the everyday cards lead, then the topics in library order.
        const ordered = [...good].sort(
            (a, b) =>
                rank(a) - rank(b) ||
                (rank(a) === 1 ? kindRank(a) - kindRank(b) : 0) ||
                Number(a.entry.tier === 'extra') - Number(b.entry.tier === 'extra') ||
                libraryTopicRank(a.entry.topic) - libraryTopicRank(b.entry.topic) ||
                a.entry.topic.localeCompare(b.entry.topic) ||
                a.entry.name.localeCompare(b.entry.name)
        );
        const shown = ordered.slice(0, 80).map((row, index, all) => ({...row, title: index === 0 || group(all[index - 1]) !== group(row) ? group(row) : null}));
        return {good: shown, bad: bad.slice(0, 40), badCount: bad.length, count: good.length};
    }, [ws.document, query, pop.from, pop.insert, pop.category, language]);
    useEffect(() => {
        list.current?.querySelector('[data-active=true]')?.scrollIntoView({block: 'nearest'});
    }, [active]);
    type Row = (typeof rows.good)[number];
    /** Cards land clear of the existing cards, upstream of an input or downstream of an output;
     *  insertion starts from the middle of the wire it splits. */
    function landing(row: Row): {position: GraphPosition; height: number} {
        const height = nodeHeight(row.entry.capability);
        if (insert) return {position: ws.spot({x: pop.at.x - nodeWidth / 2, y: pop.at.y - portRowCentre(0)}, height), height};
        return {position: canvasCardPosition(ws, store.getState(), {x: pop.at.x, y: pop.at.y - 16}, height, pop.from), height};
    }
    const rowOf = (row: Row, side: 'inputs' | 'outputs', port: string | undefined) =>
        Math.max(
            0,
            authorPorts(row.entry.capability.graph?.[side] ?? []).findIndex(value => value.id === port)
        );
    // The active row is drawn on the canvas where it would land.
    const current = rows.good[active];
    useEffect(() => {
        if (addressChoice || !current || (current.match && 'port' in current.match && current.match.existingNode)) {
            onPreview(null);
            return;
        }
        const {position, height} = landing(current),
            match = current.match;
        const port = match && 'port' in match ? match.port : undefined;
        onPreview({
            position,
            height,
            kind: current.entry.capability.kind,
            name: current.entry.name,
            from: pop.from,
            insert,
            inRow: match && 'input' in match ? rowOf(current, 'inputs', match.input) : pop.from?.side === 'outputs' ? rowOf(current, 'inputs', port) : 0,
            outRow: match && 'output' in match ? rowOf(current, 'outputs', match.output) : pop.from?.side === 'inputs' ? rowOf(current, 'outputs', port) : 0
        });
    }, [current?.entry.capability.id, ws.document, addressChoice]);
    const choose = (row: Row | undefined) => {
        if (!row) return;
        const {position} = landing(row),
            match = row.match;
        if (held && needsMapObjectSelection(row.entry.capability, held, match && 'refusal' in match ? match : undefined)) {
            setAddressChoice({entry: row.entry, position, document: ws.document, held});
            return;
        }
        onClose();
        if (insert) {
            if (match && 'input' in match) ws.insert(row.entry.capability.id, row.entry.bindingId, insert, position, match);
            return;
        }
        ws.place(
            row.entry.capability.id,
            row.entry.bindingId,
            position,
            pop.from && match && 'port' in match ? {end: pop.from, port: match.port, parameters: match.parameters, existingNode: match.existingNode} : undefined
        );
    };
    if (addressChoice)
        return (
            <PlacementSearch
                open
                closeOnPick={false}
                point={{x: pop.x, y: pop.y}}
                label={addressChoice.entry.name}
                onOpenChange={open => {
                    if (!open) onClose();
                }}
            >
                <div
                    className="grid gap-2 p-3"
                    data-quick-add-address
                    onKeyDown={event => {
                        if (event.key !== 'Escape') event.stopPropagation();
                    }}
                >
                    <p className="m-0 text-ui-sm text-fg-2">{t('logic.wiring.addressFirst')}</p>
                    <MapObjectAddressField
                        capabilityId={addressChoice.entry.capability.id}
                        allowedCategories={allowedCategories}
                        value={undefined}
                        label={nodeParameterLabel(addressChoice.entry.capability.id, 'address')}
                        disabled={ws.disabled}
                        onError={ws.onError}
                        onChange={address => {
                            const result = prepareMapObjectPlacement(
                                addressChoice.document,
                                ws.document,
                                addressChoice.entry.capability,
                                addressChoice.held,
                                address
                            );
                            if ('refusal' in result) {
                                if (result.refusal === 'stale') onClose();
                                else if (result.refusal !== 'cancelled') ws.onError(new LogicNotice(refusalText(result.refusal)));
                                return;
                            }
                            onClose();
                            ws.place(addressChoice.entry.capability.id, addressChoice.entry.bindingId, addressChoice.position, result.wire);
                        }}
                    />
                    <Button size="sm" variant="ghost" onClick={onClose}>
                        {shell('keyCancel')}
                    </Button>
                </div>
            </PlacementSearch>
        );
    const portName = held && pop.from ? ws.portLabel(pop.from, pop.from.side) : '';
    const count = String(rows.count);
    const heading = insert
        ? shell('quickAddInsert', {from: ws.names.get(insert.from.node) ?? '', to: ws.names.get(insert.to.node) ?? '', count})
        : !held
          ? shell('quickAddCount', {count})
          : held.side === 'outputs'
            ? shell('quickAddFor', {port: portName, count})
            : shell('quickAddFrom', {port: portName, count});
    const refusedShown = !!query || showRefused;
    const sections: {title: string; items: Row[]}[] = [];
    for (const row of rows.good) {
        if (row.title || !sections.length) sections.push({title: row.title ?? '', items: []});
        sections.at(-1)!.items.push(row);
    }
    let index = -1;
    return (
        <PlacementSearch
            open
            closeOnPick={false}
            point={{x: pop.x, y: pop.y}}
            label={shell('quickAdd')}
            onOpenChange={open => {
                if (!open) onClose();
            }}
        >
            <CommandInput
                autoFocus
                value={query}
                aria-label={shell('quickAdd')}
                placeholder={shell('quickAdd')}
                spellCheck={false}
                onValueChange={value => {
                    setQuery(value);
                    setActive(0);
                }}
                onKeyDown={event => {
                    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && event.key !== 'Home' && event.key !== 'End') return;
                    // The Command list owns keyboard selection. After it moves, mirror the selected row only for
                    // the ghost preview rather than replacing the Command component's key handling.
                    requestAnimationFrame(() => {
                        const selected = list.current?.querySelector('[data-slot=command-item][data-highlighted][data-quick-add]') as HTMLElement | null;
                        const index = rows.good.findIndex(row => row.entry.capability.id === selected?.dataset.quickAdd);
                        if (index >= 0) setActive(index);
                    });
                }}
            />
            <p
                className="m-0 flex items-center gap-1.5 px-3.5 pb-1.5 text-ui-sm text-fg-3"
                data-quick-add-side={pop.from?.side}
                data-quick-add-insert={insert ? graphEdgeKey(insert) : undefined}
            >
                <span className="size-[7px] shrink-0 rounded-full bg-fg-3 data-[on=true]:bg-accent" data-on={!!(held || insert)} />
                {heading}
            </p>
            <CommandList ref={list} className="max-h-[min(360px,calc(100dvh_-_156px))]">
                <CommandEmpty>{text('noNodes')}</CommandEmpty>
                {sections.map(section => (
                    <CommandGroup key={section.title} heading={section.title}>
                        {section.items.map(row => {
                            index += 1;
                            const at = index;
                            return (
                                <CommandItem
                                    key={row.entry.capability.id}
                                    value={`${row.entry.name} ${row.entry.capability.id} ${portSummary(row.entry.capability)}`}
                                    keywords={[row.entry.searchText]}
                                    icon={<KindMark kind={row.entry.capability.kind} />}
                                    description={
                                        needsMapObjectSelection(row.entry.capability, held, row.match && 'refusal' in row.match ? row.match : undefined)
                                            ? t('logic.wiring.addressFirst')
                                            : row.match && 'port' in row.match && row.match.existingNode
                                              ? t('logic.wiring.reuseTrigger', {name: ws.names.get(row.match.existingNode) ?? row.entry.name})
                                              : portSummary(row.entry.capability)
                                    }
                                    data-quick-add={row.entry.capability.id}
                                    data-active={at === active}
                                    onMouseMove={() => setActive(at)}
                                    onFocus={() => setActive(at)}
                                    onSelect={() => choose(row)}
                                >
                                    {row.entry.name}
                                </CommandItem>
                            );
                        })}
                    </CommandGroup>
                ))}
                {rows.badCount > 0 && !query && (
                    <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="w-full justify-start text-fg-3 [&_svg]:size-3.5"
                        aria-expanded={showRefused}
                        data-quick-add-refused-toggle={rows.badCount}
                        onClick={event => {
                            event.stopPropagation();
                            setShowRefused(value => !value);
                        }}
                    >
                        <ChevronDown />
                        {shell(showRefused ? 'quickAddRefusedHide' : 'quickAddRefusedShow', {count: String(rows.badCount)})}
                    </Button>
                )}
                {refusedShown && (
                    <CommandGroup heading={shell('quickAddRefusedHeading', {count: String(rows.badCount)})}>
                        {rows.bad.map(row => {
                            const refusal = refusalOfMatch(row.match)!;
                            return (
                                <CommandItem
                                    key={row.entry.capability.id}
                                    disabled
                                    value={`refused ${row.entry.name} ${row.entry.capability.id}`}
                                    keywords={[row.entry.searchText]}
                                    icon={<KindMark kind={row.entry.capability.kind} />}
                                    description={portSummary(row.entry.capability)}
                                    title={refusalText(refusal)}
                                    className="cursor-default opacity-55"
                                    data-quick-add-refused={row.entry.capability.id}
                                >
                                    {row.entry.name}
                                </CommandItem>
                            );
                        })}
                    </CommandGroup>
                )}
            </CommandList>
            {current?.entry.summary && (
                <p className="m-0 line-clamp-2 border-t border-line px-3.5 py-1.5 text-ui-sm leading-snug text-fg-2" data-quick-add-summary="">
                    {current.entry.summary}
                </p>
            )}
            <div className="flex items-center gap-1.5 whitespace-nowrap border-t border-line px-3 py-2 text-[11px] text-fg-3 [&_[data-slot=kbd]:not(:first-child)]:ml-1.5">
                <Kbd>↑↓</Kbd>
                {shell('keySelect')}
                <Kbd>Enter</Kbd>
                {shell(held || insert ? 'keyPlaceConnect' : 'keyPlace')}
                <Kbd>Esc</Kbd>
                {shell('keyCancel')}
            </div>
        </PlacementSearch>
    );
}

/** A host lock's words for "this object". The players of a level are no object: the behaviour runs once per player,
 *  as the player the event names, so those lines read `<key>Player` ("this player") instead. */
function hostWording(
    host: Pick<GraphHost, 'kind'>,
    key: 'hostThis' | 'hostThisHint' | 'hostEventThis' | 'hostSwapNone' | 'hostEventsDeclared' | 'hostEventsOpen'
) {
    return host.kind === 'player' ? (`${key}Player` as const) : key;
}
/** The events a hosted trigger can listen to instead: every trigger this behaviour can place that sees the same host, one row
 *  per output that can be the host. Outputs that name the host's kind come first; outputs that take any object follow. Picking
 *  one swaps the card in one edit, still locked to the host, with the wires it can keep. */
function HostEventPicker({ws, at, onClose}: {ws: LogicWorkspaceState; at: {x: number; y: number}; onClose: () => void}) {
    const {document, registry} = ws,
        host = document.layout.host!,
        current = document.graph.nodes.find(node => node.id === host.trigger);
    const hostName = useBehaviorHostName(host);
    const [query, setQuery] = useState('');
    const all = useMemo(
        () =>
            hostEvents(document)
                .map(event => {
                    const capability = registry.getCapability(event.capabilityId)!,
                        output = capability.graph?.outputs.find(port => port.id === event.port);
                    return {
                        event,
                        name: hostEventName(capability, host, event.port),
                        port: output ? nodePortLabel(output, capability.id) : '',
                        holder: hostEventIsHolder(capability, host, event.port),
                        current: event.capabilityId === current?.capabilityId && event.port === host.port
                    };
                })
                .sort(
                    (a, b) =>
                        Number(b.event.declared) - Number(a.event.declared) ||
                        Number(b.current) - Number(a.current) ||
                        a.name.localeCompare(b.name) ||
                        a.port.localeCompare(b.port)
                ),
        [document, registry]
    );
    const search = query.trim().toLocaleLowerCase();
    const rows = all.filter(row => !search || (row.name + ' ' + row.port + ' ' + row.event.capabilityId).toLocaleLowerCase().includes(search));
    function choose(row: (typeof rows)[number]) {
        onClose();
        if (!row.current) ws.swapHost(row.event);
    }
    const detail = (row: (typeof all)[number]) => shell(row.holder ? 'hostEventThisHolder' : hostWording(host, 'hostEventThis'), {port: row.port});
    return (
        <PlacementSearch
            open
            point={at}
            label={shell('hostSwap')}
            onOpenChange={open => {
                if (!open) onClose();
            }}
        >
            <CommandInput autoFocus value={query} aria-label={shell('hostSwap')} placeholder={shell('hostSwap')} spellCheck={false} onValueChange={setQuery} />
            <p className="m-0 flex items-center gap-1.5 px-3.5 pb-1.5 text-ui-sm text-fg-3" data-host-events={host.kind + ':' + host.ref}>
                <Anchor className="size-3 text-accent-ink" aria-hidden="true" />
                {shell('hostSwapHeading', {name: hostName, count: String(all.length)})}
            </p>
            <CommandList>
                <CommandEmpty>{shell(hostWording(host, 'hostSwapNone'))}</CommandEmpty>
                {[true, false].map(declared => {
                    const items = rows.filter(row => row.event.declared === declared);
                    return items.length ? (
                        <CommandGroup key={String(declared)} heading={shell(hostWording(host, declared ? 'hostEventsDeclared' : 'hostEventsOpen'))}>
                            {items.map(row => (
                                <CommandItem
                                    key={row.event.capabilityId + ':' + row.event.port}
                                    value={`${row.name} ${row.port} ${row.event.capabilityId}`}
                                    icon={<KindMark kind="trigger" />}
                                    description={(row.current ? '✓ ' : '') + detail(row)}
                                    data-host-event={row.event.capabilityId + ':' + row.event.port}
                                    data-current={row.current || undefined}
                                    onSelect={() => choose(row)}
                                >
                                    {row.name}
                                </CommandItem>
                            ))}
                        </CommandGroup>
                    ) : null;
                })}
            </CommandList>
            <div className="flex items-center gap-1.5 whitespace-nowrap border-t border-line px-3 py-2 text-[11px] text-fg-3 [&_[data-slot=kbd]:not(:first-child)]:ml-1.5">
                <Kbd>↑↓</Kbd>
                {shell('keySelect')}
                <Kbd>Enter</Kbd>
                {shell('hostSwap')}
                <Kbd>Esc</Kbd>
                {shell('keyCancel')}
            </div>
        </PlacementSearch>
    );
}
