import type {ForgeGraph} from '../../forge/contracts.ts';
import {graphEdgeKey} from '../../forge/graph-document.ts';
import {forgeVariableDeclarationIds, kernelDeclarationPort} from '../../forge/variable-lowering.ts';

/** What a selection is tied to on the canvas: every card and wire it touches, and, through a variable or level-object
 *  declaration it is or reads from, every other card that reads or writes the same entry. */
export function cardRelations(graph: ForgeGraph, selected: readonly string[]): {cards: Set<string>; edges: Set<string>} {
    const chosen = new Set(selected),
        cards = new Set<string>(),
        edges = new Set<string>(),
        byId = new Map(graph.nodes.map(node => [node.id, node]));
    const declarationPortOf = (id: string) => {
        const node = byId.get(id);
        return node ? kernelDeclarationPort(node.capabilityId) : undefined;
    };
    const declarations = new Set<string>();
    for (const id of chosen) {
        const node = byId.get(id);
        if (!node) continue;
        if (forgeVariableDeclarationIds.includes(node.capabilityId)) declarations.add(id);
        const port = declarationPortOf(id);
        if (port) for (const edge of graph.edges) if (edge.to.node === id && edge.to.port === port) declarations.add(edge.from.node);
    }
    for (const edge of graph.edges) {
        const touches = chosen.has(edge.from.node) || chosen.has(edge.to.node);
        const shares = declarations.has(edge.from.node) && declarationPortOf(edge.to.node) === edge.to.port;
        if (touches || shares) {
            edges.add(graphEdgeKey(edge));
            cards.add(edge.from.node);
            cards.add(edge.to.node);
        }
    }
    for (const id of chosen) cards.delete(id);
    return {cards, edges};
}
