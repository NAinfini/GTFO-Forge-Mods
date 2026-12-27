import type {ResourceDomain} from './generated/wire.ts';
import {graphDocumentRegistry, graphHostPorts, readGraphDocument, type GraphDocument, type GraphHost} from './graph-document.ts';
import {parseMapObjectTarget} from './map-object-address.ts';
import {t} from '../shared/i18n/i18n.ts';

/** 对象编辑器在本页覆盖层里打开行为，事件必须能经声明的实体输出观察到宿主（§4.1）。
 *  `event` 选择初始触发及宿主输出口，省略时使用宿主默认事件；`command` 将终端行为锁到指定命令。 */
export type LogicHostRequest = Omit<GraphHost, 'trigger' | 'port'> & {event?: {capabilityId: string; port?: string}};

/** The players of a level are a map host: the level's mount table holds the behaviour, so it compiles and ships with the map. */
export const hostDomains: Record<GraphHost['kind'], ResourceDomain> = {
    map: 'map',
    weapon: 'weapon',
    tool: 'tool',
    consumable: 'consumable',
    enemy: 'enemy',
    player: 'map'
};
export const itemPickupEvent = {capabilityId: 'forge.trigger.map.item_pickup', port: 'item'} as const;
export const modelShotEvent = {capabilityId: 'forge.trigger.combat.shot_resolved', port: 'target'} as const;

/** 这类宿主的这张触发卡要把宿主地址写进 `address`：物品的拾取、模型的中弹。 */
const writesHostAddress = (category: string | undefined, capabilityId: string): boolean =>
    (category === 'item' && capabilityId === itemPickupEvent.capabilityId) || (category === 'model' && capabilityId === modelShotEvent.capabilityId);
/** 宿主决定的触发参数在新建、挂载和换事件时保持一致。 */
export function hostParameters(host: Pick<GraphHost, 'kind' | 'ref'>, capabilityId: string): Record<string, string> {
    if (host.kind !== 'map') return {};
    return writesHostAddress(parseMapObjectTarget(host.ref)?.category, capabilityId) ? {address: host.ref} : {};
}
/** 锁到这个类别的宿主会改文档（写宿主地址）：这样的文档一份只能锁一个对象，不能几个对象共用。 */
export const hostLockWritesDocument = (category: string, document: GraphDocument): boolean =>
    document.graph.nodes.some(node => writesHostAddress(category, node.capabilityId));

/** 从模板新建的行为锁到宿主上：第一张能听到宿主的触发卡作锁（输出里优先点名宿主种类的那个），图一点不改。
 *  没有这样一张卡、或行为不是给这种宿主做的，就拒绝——这份行为挂到这里不会运行。 */
export function lockToHost(request: LogicHostRequest, document: GraphDocument): GraphDocument {
    const {event: _event, ...host} = request,
        domain = hostDomains[host.kind];
    if (document.graph.domain !== 'logic' && document.graph.domain !== domain) throw Error(t('logic.hostMisfit.wrongKind'));
    const registry = graphDocumentRegistry(document);
    for (const id of document.graph.entrypoints) {
        const node = document.graph.nodes.find(row => row.id === id),
            capability = node && registry.getCapability(node.capabilityId);
        const ports = capability ? graphHostPorts(capability, host) : [];
        if (!ports.length) continue;
        const saved = document.layout.host;
        const port = saved?.trigger === id && ports.some(row => row.id === saved.port) ? saved.port! : (ports.find(row => row.declared) ?? ports[0]).id;
        const nodes = document.graph.nodes.map(row => {
            const parameters = hostParameters(host, row.capabilityId);
            return Object.keys(parameters).length ? {...row, parameters: {...row.parameters, ...parameters}} : row;
        });
        return readGraphDocument({
            ...document,
            graph: {...document.graph, nodes},
            layout: {
                ...document.layout,
                host: {
                    kind: host.kind,
                    ref: host.ref,
                    trigger: id,
                    port,
                    ...(host.command === undefined ? {} : {command: host.command}),
                    ...(host.back === undefined ? {} : {back: host.back})
                }
            }
        });
    }
    throw Error(t('logic.hostMisfit.noObserver'));
}
