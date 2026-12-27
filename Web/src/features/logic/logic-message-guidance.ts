import {addGraphNode, connectGraphNodes, pinGraphBindings, type GraphDocument} from '../../forge/graph-document.ts';

const messageSenderCapability = 'forge.control.message.emit';

/** The shortcut creates a separate ordinary hosted behavior. Its message is the exact text supplied by the author.
 *  Follow the host's existing condition gates so pickup/open/command filtering is not bypassed. */
export function withHostedMessageSender(document: GraphDocument, message: string): GraphDocument {
    const trigger = document.layout.host?.trigger;
    if (!trigger) throw Error('A message sender needs its object trigger');
    let from = {node: trigger, port: 'next'};
    const visited = new Set<string>();
    for (;;) {
        if (visited.has(from.node)) throw Error('Hosted trigger continuation is cyclic');
        visited.add(from.node);
        const edge = document.graph.edges.find(edge => edge.from.node === from.node && edge.from.port === from.port);
        if (!edge) break;
        const node = document.graph.nodes.find(node => node.id === edge.to.node);
        if (node?.capabilityId !== 'forge.control.flow.branch' || edge.to.port !== 'in') throw Error('Unexpected hosted trigger continuation');
        from = {node: node.id, port: 'then'};
    }
    const position = document.layout.nodes[from.node];
    document = addGraphNode(document, messageSenderCapability, '', 'Message', {x: (position?.x ?? 80) + 340, y: position?.y ?? 80});
    document.graph.nodes.find(node => node.id === 'Message')!.parameters.message = message;
    return pinGraphBindings(connectGraphNodes(document, {from, to: {node: 'Message', port: 'in'}}));
}
