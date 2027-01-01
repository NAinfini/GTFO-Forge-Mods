import type {BehaviorInputDefinition, BehaviorInputTarget, GraphDocument} from './graph-document.ts';
import {forgeGraphEffectInputRequiredCode, forgeGraphIssueCodes, forgeGraphTeleportDestinationCode, type ForgeGraphIssue} from './graph.ts';

/** The refusals that say an input is still empty; a teleport is satisfied by any one of its three. */
const emptyInputCodes: ReadonlySet<string> = new Set([
    forgeGraphIssueCodes.parameterMissing,
    forgeGraphIssueCodes.inputRequired,
    forgeGraphEffectInputRequiredCode,
    forgeGraphTeleportDestinationCode
]);
const teleportTargets = ['destination', 'area', 'dimension'];

/** An exposed behavior input that is still empty. The author picks it where the behavior is used (a level's wave, area or door),
 *  so it is a choice still to make, not a mistake. One rule for every behavior, template or hand-made: the problem list reads it
 *  to show guidance, and the pack export reads it to ship the input as a parameter. */
export interface PendingChoice {
    node: string;
    kind: 'input' | 'parameter';
    name: string;
    /** 这个空本身：显示时按读者语言取它的名字。 */
    input: BehaviorInputDefinition;
}

export function pendingChoices(document: GraphDocument): PendingChoice[] {
    const nodes = new Map(document.graph.nodes.map(node => [node.id, node])),
        wired = new Set(document.graph.edges.map(edge => edge.to.node + '\n' + edge.to.port));
    return (document.inputs ?? []).flatMap(input =>
        input.targets
            // An entry's chance left empty is no gate at all (the entry always fires), never a field that blocks export.
            .filter((target): target is BehaviorInputTarget & {kind: 'input' | 'parameter'} => target.kind !== 'gate')
            .filter(
                target =>
                    (target.kind === 'parameter' ? nodes.get(target.node)?.parameters[target.name] : nodes.get(target.node)?.inputs?.[target.name]) ===
                        undefined &&
                    (target.kind === 'parameter' || !wired.has(target.node + '\n' + target.name))
            )
            .map(target => ({node: target.node, kind: target.kind, name: target.name, input}))
    );
}

/** What a compiler issue is in front of unchosen inputs: the empty field itself, or a wire that cannot be typed until the field is chosen.
 *  `edges` are the edges the issue's index refers to (the compiler's own, expanded graph). Any other issue is a real mistake. */
export function pendingIssue(
    issue: ForgeGraphIssue,
    choices: readonly PendingChoice[],
    edges: GraphDocument['graph']['edges'],
    edgeIndex: number | undefined = issue.edge
): {kind: 'field'; choice: PendingChoice} | {kind: 'wait'; choice: PendingChoice; edge: number} | null {
    if (!choices.length || !issue.node) return null;
    if (emptyInputCodes.has(issue.code)) {
        const choice = choices.find(
            row =>
                row.node === issue.node &&
                (issue.parameter
                    ? row.kind === 'parameter' && row.name === issue.parameter
                    : issue.port?.side === 'inputs' &&
                      row.kind === 'input' &&
                      (row.name === issue.port.id || (issue.code === forgeGraphTeleportDestinationCode && teleportTargets.includes(row.name))))
        );
        return choice ? {kind: 'field', choice} : null;
    }
    const edge = issue.code === forgeGraphIssueCodes.edgeIncompatible && edgeIndex !== undefined ? edges[edgeIndex] : undefined;
    const choice = edge && choices.find(row => row.node === edge.from.node || row.node === edge.to.node);
    return choice ? {kind: 'wait', choice, edge: edgeIndex!} : null;
}
