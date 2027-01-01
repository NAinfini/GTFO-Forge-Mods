import type {CapabilityDefinition, ForgeGraphNode, GraphPort} from '../../forge/contracts.ts';
import {graphEdgeKey, resolvedDocumentContracts, type GraphDocument, type GraphPosition} from '../../forge/graph-document.ts';
import {cardOptionSummaryParts} from './logic-card-option-rows.ts';
import {settledParameter} from './logic-inactive-inputs.ts';
import {authorPorts, freeSpot, narrowingSourceId, type WireRepair} from './logic-wiring.ts';

/** Card geometry. The stylesheet draws the same numbers (logic-editor.css); arrange, frames and the minimap read them from here.
 *  Wires end where React Flow measures each port. */
export const nodeWidth = 240;
const rowPitch = 26;
/** The canvas keeps this much clear around a graph it frames, and its bottom edge clear of the zoom controls, or of the
 *  overview map once a graph has more cards than fit at a glance. */
export const canvasMargin = 32,
    miniMapThreshold = 12,
    controlsReserve = 64,
    mapReserve = 136;
/** The smallest zoom a folded arrangement must still fit at (Tools/Forge/layout-templates.ts lays the templates out with it). */
export const readableZoom = 0.65;
/** A graph never opens smaller than this: below it a card's small labels drop under about 9.5 px. A larger graph opens on
 *  its trigger and the run that follows it. */
export const openZoom = 0.85;
/** Where a port's row crosses the card edge, from the card's top: border, title, body padding, then one pitch per row. */
export const portRowCentre = (row: number) => 1 + 32 + 6 + row * rowPitch + 13;
/** A place on the canvas as the document keeps it: whole numbers inside its bounds. */
export const clampPoint = (point: GraphPosition): GraphPosition => ({
    x: Math.round(Math.max(-99000, Math.min(99000, point.x))),
    y: Math.round(Math.max(-99000, Math.min(99000, point.y)))
});
export const graphNodePosition = (document: GraphDocument, id: string, index: number): GraphPosition =>
    document.layout.nodes[id] ?? {x: 40 + (index % 3) * 304, y: 40 + Math.floor(index / 3) * 200};
export type PortKind = 'exec' | 'target' | 'number' | 'bool' | 'pos' | 'text' | 'other';
export const portKind = (port: GraphPort | undefined): PortKind =>
    !port
        ? 'other'
        : port.type === 'execution'
          ? 'exec'
          : port.type === 'entity'
            ? 'target'
            : port.type === 'number' || port.type === 'integer'
              ? 'number'
              : port.type === 'boolean'
                ? 'bool'
                : port.type === 'vector3'
                  ? 'pos'
                  : port.type === 'string' || port.type === 'enum'
                    ? 'text'
                    : 'other';
export const portRows = (meta: CapabilityDefinition | undefined) =>
    Math.max(1, authorPorts(meta?.graph?.inputs ?? []).length, authorPorts(meta?.graph?.outputs ?? []).length);
/** The settings a card face lists: the required ones and those with a value. An optional setting left empty is only in
 *  the settings panel, so a card shows what this behavior actually uses instead of a column of dashes. */
export const cardParameters = (meta: CapabilityDefinition | undefined, node?: Pick<ForgeGraphNode, 'parameters'>) =>
    (meta?.graph?.parameters ?? []).filter(parameter => {
        const value = node?.parameters?.[parameter.id];
        return !settledParameter(parameter, value) && (parameter.required || (value !== undefined && value !== null && value !== ''));
    });
export const nodeHeight = (meta: CapabilityDefinition | undefined, node?: ForgeGraphNode) =>
    1 + 32 + 6 + rowPitch * (portRows(meta) + cardParameters(meta, node).length + (node && meta ? cardOptionSummaryParts(node, meta).length : 0)) + 6 + 1;

/** Where a repair's new cards land, written into its document: the bridge just left of the card it feeds, a narrowing's
 *  source set just left of the bridge, each clear of `cards`. Bend points of the wire the repair replaced go with it. The
 *  canvas and the bridge commands lay a repair out the same way. */
export function placeRepairCards(choice: WireRepair, id: string, beside: GraphPosition, cards: readonly {position: GraphPosition; height: number}[]): void {
    const keys = new Set(choice.document.graph.edges.map(graphEdgeKey)),
        node = choice.document.graph.nodes.find(row => row.id === id)!,
        contracts = resolvedDocumentContracts(choice.document);
    choice.document.layout.reroutes = Object.fromEntries(Object.entries(choice.document.layout.reroutes ?? {}).filter(([key]) => keys.has(key)));
    const height = nodeHeight({...choice.capability, graph: contracts.get(id)}, node),
        at = freeSpot(cards, {x: beside.x - nodeWidth - 40, y: beside.y}, height, nodeWidth);
    choice.document.layout.nodes[id] = at;
    if (!choice.narrow) return;
    const source = narrowingSourceId(id),
        row = choice.document.graph.nodes.find(item => item.id === source)!;
    choice.document.layout.nodes[source] = freeSpot(
        [...cards, {position: at, height}],
        {x: at.x - nodeWidth - 40, y: at.y},
        nodeHeight({...choice.narrow.capability, graph: contracts.get(source)}, row),
        nodeWidth
    );
}
