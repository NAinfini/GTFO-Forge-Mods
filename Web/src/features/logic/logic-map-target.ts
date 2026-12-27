import type {GraphPort} from '../../forge/contracts.ts';
import {graphDocumentRegistry, resolvedDocumentContracts, type GraphDocument} from '../../forge/graph-document.ts';
import {graphNodePosition, nodeHeight, nodeWidth} from './logic-card-geometry.ts';
import {parseMapObjectReference} from '../../forge/map-object-address.ts';
import {mapObjectSelectionCategories, prepareMapObjectPlacement} from './logic-address-placement.ts';
import {authoringLibrary} from './logic-library.ts';
import {freeSpot, placeCard, type WireRefusal} from './logic-wiring.ts';

// 给一份行为加一个地图对象目标（地图工坊把画面上点中的门、终端……交给行为时用）：放一张独立的「地图对象」选目标卡，
// 填好地址，连到一张卡的对象输入上。它和作者自己从添加弹窗放的卡完全一样，之后能换、能拆、能删。

const mapObjectTarget = 'forge.selector.target.map_object';

export type MapObjectTargetRefusal =
    /** 这份行为里不能放地图对象卡（宿主或模组支持不允许）。 */
    | 'unavailable'
    /** `into` 指的卡或输入不存在，或那个输入已经连了线。 */
    | 'input'
    /** 地址不是能选的地图对象，或这类对象接不上那个输入。 */
    | WireRefusal
    | 'cancelled'
    | 'stale';

export type MapObjectTargetResult = {document: GraphDocument; node: string; wiredTo: {node: string; port: string} | null} | {refusal: MapObjectTargetRefusal};

/**
 * 给 `document` 加一张指向 `address`（地图对象地址，如 `door:…`）的选目标卡，返回改好的新文档（原文档不变）。
 * - 给了 `into`：连到那张卡的那个输入；接不上就拒绝，不改文档。
 * - 没给：连到第一张还空着、接得上的对象输入，动作的作用对象优先；一个都没有就只放卡，`wiredTo` 为 null。
 * 新卡放在它连的那张卡左边，避开已有的卡。
 */
export function addMapObjectTarget(document: GraphDocument, address: string, into?: {node: string; port: string}): MapObjectTargetResult {
    const entry = authoringLibrary(document).find(row => row.capability.id === mapObjectTarget && row.status === 'exportable');
    if (!entry) return {refusal: 'unavailable'};
    const registry = graphDocumentRegistry(document),
        contracts = resolvedDocumentContracts(document, registry);
    const wired = new Set(document.graph.edges.map(edge => edge.to.node + '\n' + edge.to.port));
    // Every unwired object input, action recipients first, in card order.
    const open = document.graph.nodes
        .flatMap(node => {
            const inputs = contracts.get(node.id)?.inputs ?? [],
                recipient = registry.getCapability(node.capabilityId)?.graph?.recipients?.input;
            return inputs
                .filter(port => port.type === 'entity' && !wired.has(node.id + '\n' + port.id))
                .map(port => ({node: node.id, port, recipient: port.id === recipient}));
        })
        .sort((a, b) => Number(b.recipient) - Number(a.recipient));
    const candidates: readonly {node: string; port: GraphPort}[] = into ? open.filter(row => row.node === into.node && row.port.id === into.port) : open;
    if (into && !candidates.length) return {refusal: 'input'};
    const id = 'Node_' + crypto.randomUUID().replaceAll('-', ''),
        height = nodeHeight(entry.capability);
    const cards = document.graph.nodes.map((node, index) => ({
        position: graphNodePosition(document, node.id, index),
        height: nodeHeight(registry.getCapability(node.capabilityId), node)
    }));
    let firstRefusal: MapObjectTargetRefusal | null = null;
    for (const candidate of candidates) {
        const prepared = prepareMapObjectPlacement(document, document, entry.capability, {...candidate, side: 'inputs'}, address);
        if ('refusal' in prepared) {
            // A bad address refuses every input alike; stop at once instead of trying the rest.
            if (prepared.refusal === 'address' || prepared.refusal === 'cancelled') return {refusal: prepared.refusal};
            firstRefusal ??= prepared.refusal;
            continue;
        }
        const index = document.graph.nodes.findIndex(node => node.id === candidate.node),
            at = graphNodePosition(document, candidate.node, index);
        const position = freeSpot(cards, {x: at.x - nodeWidth - 72, y: at.y}, height, nodeWidth);
        return {
            document: placeCard(document, entry.capability.id, entry.bindingId, id, position, prepared.wire),
            node: id,
            wiredTo: {node: candidate.node, port: candidate.port.id}
        };
    }
    if (into) return {refusal: firstRefusal ?? 'type'};
    // Nothing to wire to: the card is still placed with its object chosen, for the author to connect.
    if (!address) return {refusal: 'cancelled'};
    const parsed = parseMapObjectReference(address);
    if (!parsed || !mapObjectSelectionCategories.includes(parsed.category)) return {refusal: 'address'};
    const last = cards.at(-1),
        position = freeSpot(cards, last ? {x: last.position.x, y: last.position.y + last.height + 48} : {x: 40, y: 40}, height, nodeWidth);
    const placed = placeCard(document, entry.capability.id, entry.bindingId, id, position);
    return {
        document: {
            ...placed,
            graph: {...placed.graph, nodes: placed.graph.nodes.map(node => (node.id === id ? {...node, parameters: {...node.parameters, address}} : node))}
        },
        node: id,
        wiredTo: null
    };
}
