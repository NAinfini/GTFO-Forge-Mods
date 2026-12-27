import type {GraphEntityKind} from './generated/wire.ts';
import type {CapabilityGraphContract, ForgeGraphEdge, ForgeGraphNode, GraphPort} from './contracts.ts';

/** Preserves a declared output's entity-kind bound through collection/guard glue and an explicit filter constraint
 * (the filter's `kind`: enemy or player).
 * No consumer-driven narrowing: an unknown producer remains unknown. */
export function resolveEntityKindFlow(
    contracts: ReadonlyMap<string, CapabilityGraphContract>,
    edges: readonly ForgeGraphEdge[],
    nodes: readonly ForgeGraphNode[]
): Map<string, CapabilityGraphContract> {
    const filterKinds: Readonly<Record<string, readonly GraphEntityKind[]>> = {enemy: ['gtfo.enemy'], player: ['gtfo.player']};
    const kindFilters = new Map(
        nodes.flatMap(node =>
            node.capabilityId === 'forge.selector.target.filter' && typeof node.parameters.kind === 'string' && filterKinds[node.parameters.kind]
                ? [[node.id, filterKinds[node.parameters.kind]!] as const]
                : []
        )
    );
    const drivers = new Map<string, ForgeGraphEdge[]>();
    const key = (node: string, port: string) => node + '\0' + port;
    for (const edge of edges) {
        const id = key(edge.to.node, edge.to.port),
            list = drivers.get(id) ?? [];
        list.push(edge);
        drivers.set(id, list);
    }
    const cache = new Map<string, readonly GraphEntityKind[] | undefined>(),
        visiting = new Set<string>();
    function kinds(node: string, portId: string): readonly GraphEntityKind[] | undefined {
        const id = key(node, portId);
        if (cache.has(id)) return cache.get(id);
        if (visiting.has(id)) return undefined;
        const meta = contracts.get(node),
            port = meta?.outputs.find(p => p.id === portId);
        if (!port || port.type !== 'entity') return undefined;
        if (portId === 'targets' && kindFilters.has(node)) return kindFilters.get(node);
        if (!port.entityKindsFrom) return port.entityKinds;
        visiting.add(id);
        const input = meta!.inputs.find(p => p.id === port.entityKindsFrom),
            incoming = drivers.get(key(node, port.entityKindsFrom));
        const result =
            input?.type !== 'entity'
                ? undefined
                : incoming?.length === 1
                  ? kinds(incoming[0].from.node, incoming[0].from.port)
                  : incoming?.length
                    ? undefined
                    : input.entityKinds;
        visiting.delete(id);
        cache.set(id, result);
        return result;
    }
    return new Map(
        [...contracts].map(([id, meta]) => [
            id,
            {
                ...meta,
                outputs: meta.outputs.map((port): GraphPort => {
                    if (!port.entityKindsFrom || port.type !== 'entity') return port;
                    const bound = kinds(id, port.id),
                        {entityKinds: _, ...rest} = port;
                    return bound ? {...rest, entityKinds: bound} : rest;
                })
            }
        ])
    );
}
