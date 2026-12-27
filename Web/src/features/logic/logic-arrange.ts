import {elkLayout} from '../../shared/lib/elk-layout.ts';
import {graphDocumentRegistry, resolvedDocumentContracts, type GraphDocument, type GraphPosition} from '../../forge/graph-document.ts';
import {canvasMargin, controlsReserve, graphNodePosition, mapReserve, miniMapThreshold, nodeHeight, nodeWidth, readableZoom} from './logic-card-geometry.ts';

/** One arrangement for every card graph: the official templates are written with it (Tools/Forge/layout-templates.ts) and
 *  「整理」uses it on the author's own work. Cards stand in columns by wire depth, left to right (elkjs's layered layout),
 *  so a data card sits in the column before the card it feeds; spacing is fixed. A graph much wider than a canvas is
 *  folded into bands of whole columns, one under the other, so it opens readable instead of as a thin strip. */
const columnGap = 56,
    rowGap = 28,
    bandGap = 72,
    targetAspect = 1.3;
const columnPitch = nodeWidth + columnGap;
/** The editor's canvas between its side panels at a 1600 px and a 1280 px wide window, and the zoom an opened graph
 *  must keep there to stay readable. */
const readableOn = [
    {width: 866, height: 767, zoom: 0.8},
    {width: 639, height: 667, zoom: readableZoom}
].map(canvas => ({
    zoom: canvas.zoom,
    width: canvas.width - 2 * canvasMargin,
    height: canvas.height - canvasMargin - controlsReserve,
    map: mapReserve - controlsReserve
}));

export async function compactGraphLayout(document: GraphDocument): Promise<Record<string, GraphPosition>> {
    if (!document.graph.nodes.length) return {};
    const registry = graphDocumentRegistry(document),
        contracts = resolvedDocumentContracts(document, registry);
    const heights = new Map<string, number>();
    for (const node of document.graph.nodes) {
        const definition = registry.getCapability(node.capabilityId),
            contract = contracts.get(node.id);
        heights.set(node.id, nodeHeight(definition?.graph && contract ? {...definition, graph: contract} : definition, node));
    }
    const laid = await elkLayout({
        id: 'root',
        layoutOptions: {
            'elk.algorithm': 'layered',
            'elk.direction': 'RIGHT',
            'elk.spacing.nodeNode': String(rowGap),
            'elk.layered.spacing.nodeNodeBetweenLayers': String(columnGap),
            'elk.padding': '[top=0,left=0,bottom=0,right=0]'
        },
        children: document.graph.nodes.map(node => ({id: node.id, width: nodeWidth, height: heights.get(node.id)!})),
        edges: document.graph.edges.flatMap((edge, index) =>
            edge.from.node !== edge.to.node && heights.has(edge.from.node) && heights.has(edge.to.node)
                ? [{id: 'e' + index, sources: [edge.from.node], targets: [edge.to.node]}]
                : []
        )
    });
    // elk reports top-left corners; columns are its layers, read back from the x it gave each card.
    const at = new Map((laid.children ?? []).map(child => [child.id, child]));
    const placed = document.graph.nodes.map(node => ({id: node.id, x: at.get(node.id)?.x ?? 0, y: at.get(node.id)?.y ?? 0, height: heights.get(node.id)!}));
    const firstX = Math.min(...placed.map(card => card.x)),
        column = new Map(placed.map(card => [card.id, Math.round((card.x - firstX) / columnPitch)]));
    const columns = Math.max(...column.values()) + 1;
    // Choose how many columns a band holds so the whole block comes closest to a canvas's proportions.
    const fold = (perBand: number) => {
        const bands = Math.ceil(columns / perBand),
            tops: number[] = [],
            spans: {top: number; bottom: number}[] = [];
        for (let band = 0; band < bands; band++) {
            const cards = placed.filter(card => Math.floor(column.get(card.id)! / perBand) === band);
            spans.push({top: Math.min(...cards.map(card => card.y)), bottom: Math.max(...cards.map(card => card.y + card.height))});
        }
        let y = 0;
        for (const span of spans) {
            tops.push(y);
            y += span.bottom - span.top + bandGap;
        }
        return {perBand, tops, spans, width: Math.min(perBand, columns) * columnPitch - columnGap, height: y - bandGap};
    };
    // Fold as little as possible: the fewest bands that still open readable on the editor's canvas at a laptop and at
    // a desktop width (see readableOn). Every fold adds wires that run back to the next band's start. A graph that
    // fits neither way is folded to the canvas's proportions instead.
    const folds = Array.from({length: columns}, (_, index) => fold(columns - index));
    const map = document.graph.nodes.length > miniMapThreshold;
    let best = folds.find(layout =>
        readableOn.every(canvas => Math.min(1, canvas.width / layout.width, (canvas.height - (map ? canvas.map : 0)) / layout.height) >= canvas.zoom)
    );
    if (!best) {
        const score = (layout: ReturnType<typeof fold>) => Math.abs(Math.log(layout.width / layout.height / targetAspect));
        best = folds.reduce((chosen, layout) => (score(layout) < score(chosen) ? layout : chosen));
    }
    // A shorter last band slides right as far as it helps: wires that carry on from the band above then come down
    // beside their card instead of running back across the whole width.
    const bandOf = (id: string) => Math.floor(column.get(id)! / best.perBand),
        lastBand = Math.ceil(columns / best.perBand) - 1;
    const spare = best.perBand * (lastBand + 1) - columns;
    const backtrack = (shift: number) =>
        document.graph.edges.reduce((sum, edge) => {
            if (!heights.has(edge.from.node) || !heights.has(edge.to.node) || bandOf(edge.to.node) !== lastBand || bandOf(edge.from.node) === lastBand)
                return sum;
            return sum + Math.max(0, (column.get(edge.from.node)! % best.perBand) + 1 - ((column.get(edge.to.node)! % best.perBand) + shift));
        }, 0);
    let shift = 0;
    for (let candidate = 1; candidate <= spare; candidate++) if (backtrack(candidate) < backtrack(shift)) shift = candidate;
    const corners = document.graph.nodes.map((node, index) => graphNodePosition(document, node.id, index));
    const left = Math.min(...corners.map(at => at.x)),
        top = Math.min(...corners.map(at => at.y));
    return Object.fromEntries(
        placed.map(card => {
            const at = column.get(card.id)!,
                band = Math.floor(at / best.perBand);
            return [
                card.id,
                {
                    x: Math.round(left + ((at % best.perBand) + (band === lastBand ? shift : 0)) * columnPitch),
                    y: Math.round(top + best.tops[band] + card.y - best.spans[band].top)
                }
            ];
        })
    );
}

/** A document whose cards have no stored place yet (a tutorial example is written without one) is arranged once, as it is created. */
export async function withArrangedCards(document: GraphDocument): Promise<GraphDocument> {
    if (document.graph.nodes.every(node => document.layout.nodes[node.id])) return document;
    const next = structuredClone(document);
    next.layout.nodes = await compactGraphLayout({...next, layout: {...next.layout, nodes: {}}});
    delete next.layout.reroutes;
    return next;
}
