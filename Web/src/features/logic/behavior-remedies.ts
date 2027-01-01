import {graphBindingRefusal, resolvedDocumentContracts, type GraphDocument} from '../../forge/graph-document.ts';
import {portAcceptsLiteral} from '../../forge/graph-schema.ts';
import {forgeGraphIssueCodes} from '../../forge/graph.ts';
import type {MapProject} from '../../forge/map/map-types.ts';
import type {ProblemRemedy} from '../../shared/editor/assistant/assistant-workshop.ts';
import {behaviorProblems} from './logic-problems.tsx';

/** The page commands that settle one row of the behavior check, by what the row points at; empty when none does. */
export function behaviorRemedies(document: GraphDocument, level: MapProject | null, id: string): ProblemRemedy[] {
    const row = behaviorProblems(document, level).find(item => item.id === id);
    if (!row) return [];
    if (row.stale) return [{tool: 'behavior_removeStale', args: {problem: id}}];
    const target = row.target,
        node = target?.node;
    if (!target || !node) return [];
    const card: ProblemRemedy = {tool: 'behavior_card', args: {node}};
    if (id.startsWith('host-event:'))
        return node === document.layout.host?.trigger
            ? [{tool: 'behavior_hostEvents'}, {tool: 'behavior_swapHost'}]
            : [{tool: 'behavior_removeCards', args: {cards: [node]}}];
    if (id.startsWith('audio:')) return [{tool: 'behavior_sounds'}, {tool: 'behavior_setSound', args: {node}}];
    if (row.code === forgeGraphIssueCodes.optionInvalid) return [card, {tool: 'behavior_setOption', args: {node}}];
    const wire = target.edge === undefined ? undefined : document.graph.edges[target.edge];
    if (wire) {
        const ends = {from: {...wire.from}, to: {...wire.to}};
        return [
            {tool: 'behavior_repairs', args: ends},
            {tool: 'behavior_bridgeWire', args: ends},
            {tool: 'behavior_disconnect', args: ends}
        ];
    }
    const contract = resolvedDocumentContracts(document).get(node),
        recipients = contract?.recipients?.input,
        wireInto = (port: string | undefined) => document.graph.edges.find(edge => edge.to.node === node && edge.to.port === port);
    if (wireInto(recipients) && graphBindingRefusal(document, node))
        return [
            {tool: 'behavior_repairs', args: {node}},
            {tool: 'behavior_narrowRecipients', args: {node}}
        ];
    if (target.parameter) return [card, {tool: 'behavior_setParameter', args: {node, parameter: target.parameter}}];
    if (target.port?.side === 'inputs') {
        const id = target.port.id,
            wired = wireInto(id);
        if (wired) return [card, {tool: 'behavior_disconnect', args: {from: {...wired.from}, to: {...wired.to}}}];
        const port = contract?.inputs.find(item => item.id === id),
            to = {node, port: id},
            connect = {tool: 'behavior_connect', args: {to}};
        if (port?.type === 'execution') return [connect];
        return port && (port.type === 'resource' || portAcceptsLiteral(port))
            ? [card, {tool: 'behavior_setInput', args: {node, input: id}}, connect]
            : [card, connect, {tool: 'behavior_addCard', args: {feeds: to}}];
    }
    const remove = {tool: 'behavior_removeCards', args: {cards: [node]}},
        start = contract?.inputs.find(port => port.type === 'execution');
    if (row.code === forgeGraphIssueCodes.nodeUnreachable && start) return [{tool: 'behavior_connect', args: {to: {node, port: start.id}}}, remove];
    return [card, remove];
}
