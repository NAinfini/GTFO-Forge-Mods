import type {ForgeGraph, ForgeGraphEdge, ForgeGraphNode, JsonValue} from './contracts.ts';

/** A roster selector that narrows before it counts: the kernel reads the provider's whole roster, drops what lies
 *  outside the selector's own `zone` and `center`/`radius` (`EnumerateEntityCandidates(kind, scope)`), and only then
 *  holds the rest against the 256-reference ceiling. Each entry is one group of optional inputs that narrows together. */
const narrowedRosters: Readonly<Record<string, readonly (readonly string[])[]>> = {
    'forge.selector.target.enemies': [['zone'], ['center', 'radius']]
};
/** Filters whose keep-test the roster's narrowing contains, and the input group of the roster each one can fill: an
 *  entity in the named zone, or no farther from the centre than the radius. A cone keeps a subset of the sphere of
 *  its own apex and length; the other shapes are left alone. */
const narrowingFilters: Readonly<Record<string, (node: ForgeGraphNode) => readonly (readonly string[])[]>> = {
    'forge.selector.target.zone_members': () => [['zone']],
    'forge.selector.target.shape_overlap': node => (node.parameters.shape === 'sphere' || node.parameters.shape === 'cone' ? [['center', 'radius']] : [])
};

/**
 * Plan flattening step: a roster selector whose only reader is a chain of narrowing filters takes those filters'
 * zone and sphere as its own prefilter, so "All enemies → In range" is counted after the range, not over the
 * whole level. The filters stay in the plan and the prefilter keeps a superset of what they keep, so the result is
 * the same set in the same order wherever the unnarrowed roster fitted; a narrowed roster still over the ceiling is
 * refused whole (`entity-query-budget`), never cut. A group the author already filled on the roster is left as it is.
 * The new wires are appended, so every authored edge keeps its index.
 */
export function lowerCandidateScopes(graph: ForgeGraph): ForgeGraph {
    const nodes = new Map(graph.nodes.map(node => [node.id, node]));
    const literals = new Map<string, Record<string, JsonValue>>();
    const added: ForgeGraphEdge[] = [];
    for (const roster of graph.nodes) {
        const groups = narrowedRosters[roster.capabilityId];
        if (!groups) continue;
        const filled = (port: string) =>
            Object.hasOwn(roster.inputs ?? {}, port) || graph.edges.some(edge => edge.to.node === roster.id && edge.to.port === port);
        const open = groups.filter(group => !group.some(filled));
        for (let at = roster.id; open.length; ) {
            const readers = graph.edges.filter(edge => edge.from.node === at && edge.from.port === 'targets');
            const filter = readers.length === 1 && readers[0].to.port === 'candidates' ? nodes.get(readers[0].to.node) : undefined;
            const offered = filter && narrowingFilters[filter.capabilityId]?.(filter);
            if (!filter || !offered) break;
            for (const group of offered) {
                const index = open.findIndex(row => row.join() === group.join());
                const sources = group.map(port => valueOf(graph, filter, port));
                if (index < 0 || sources.some(source => source === undefined)) continue;
                open.splice(index, 1);
                group.forEach((port, slot) => {
                    const source = sources[slot]!;
                    if ('edge' in source) added.push({from: source.edge.from, to: {node: roster.id, port}});
                    else literals.set(roster.id, {...literals.get(roster.id), [port]: source.literal});
                });
            }
            at = filter.id;
        }
    }
    if (!added.length && !literals.size) return graph;
    return {
        ...graph,
        nodes: graph.nodes.map(node => (literals.has(node.id) ? {...node, inputs: {...node.inputs, ...literals.get(node.id)}} : node)),
        edges: [...graph.edges, ...added]
    };
}

/** The one value a filter input holds: its literal or its single wire. Every reader of the roster up to this filter is
 *  the one before it in the chain, so a wire into the filter cannot come from the roster's own answer (the authored
 *  graph has no cycle) and moving it onto the roster adds none. */
function valueOf(graph: ForgeGraph, node: ForgeGraphNode, port: string): {literal: JsonValue} | {edge: ForgeGraphEdge} | undefined {
    if (Object.hasOwn(node.inputs ?? {}, port)) return {literal: node.inputs![port]};
    const wires = graph.edges.filter(edge => edge.to.node === node.id && edge.to.port === port);
    return wires.length === 1 ? {edge: wires[0]} : undefined;
}
