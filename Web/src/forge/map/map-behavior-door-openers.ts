import type {MapProject} from './map-types.ts';
import type {NativeBindings} from './map-native-codec.ts';
import {mountDefinition, mountedDocument} from './map-mounts.ts';
import {parseMapObjectReference} from '../map-object-address.ts';
import {mapObjectDoorAddress, mapObjectIdentities} from './map-object-address.ts';
import {zoneForDoor} from './map-zone-tree.ts';
import {behaviorDisplayName} from '../behavior-name.ts';

const selector = 'forge.selector.target.map_object';
/** 会打开门的两张卡：「开门或关门」的开门、「上锁 / 解锁门」的解锁。解锁走门自己的 `UseChainedPuzzleOrUnlock`
 *  （ForgeMap `DoorTerminalActions.UnlockOutcome`），门还有没解的扫描时先进入扫描，其余情况把门设为已解锁。 */
const openingKind = (capabilityId: string, parameters: Record<string, unknown>): 'open' | 'unlock' | null =>
    capabilityId === 'forge.action.map.door_open' && parameters.operation !== 'close'
        ? 'open'
        : capabilityId === 'forge.action.map.door_lock' && parameters.operation === 'unlock'
          ? 'unlock'
          : null;

/** 一张开门卡：它打开的原生门地址、卡的种类，以及行为所挂宿主所在的区域（整关与全体玩家宿主没有区域，是 null）。 */
interface BehaviorDoorOpener {
    door: string;
    kind: 'open' | 'unlock';
    hostZoneId: string | null;
}

/** 作者挂在关卡对象上的行为图里，「开门」「解锁门」卡的 `doors` 口直接接着地图对象选择卡时，那张选择卡点名的门。
 *  只认这一种直接接法：经变量、列表或别的查询转手的门在导出前算不出来，不算进去（检查仍会提示）。
 *  门是原生门地址（`door/<维>/<层>/<区>/security`），与 `game.rules.compositeDoorLocks` 同一拼写。 */
export function behaviorDoorOpenerHosts(project: MapProject, bindings: NativeBindings): BehaviorDoorOpener[] {
    const rows = new Map<string, BehaviorDoorOpener>();
    const address = (value: unknown): string | null => {
        if (typeof value === 'string' && value.startsWith('door/')) return value;
        const reference = parseMapObjectReference(value);
        if (!reference || reference.category !== 'door' || reference.levelId !== project.id) return null;
        const zoneId = zoneForDoor(project, reference.objectId);
        if (!zoneId) return null;
        try {
            return mapObjectDoorAddress({project, bindings}, zoneId);
        } catch {
            return null;
        }
    };
    let identities: ReturnType<typeof mapObjectIdentities> | undefined;
    const hostZone = (hostId: string): string | null => {
        const object = project.levelObjects.find(row => row.id === hostId);
        if (!object || object.category === 'level' || object.category === 'player') return null;
        if (object.category === 'zone') return project.zones.some(zone => zone.id === object.target) ? object.target : null;
        identities ??= mapObjectIdentities({project, bindings});
        return identities.find(row => row.category === object.category && row.objectId === object.target)?.zoneId ?? object.locator?.zoneId ?? null;
    };
    // 宿主没有区域（挂在整关上）时，改看走到这张开门卡的入口：入口触发器点名的地图对象各在哪个区域，玩家就在那里触发。
    // 有一个入口的对象定不了区域，就仍是 null。
    const objectZone = (value: unknown): string | null => {
        const reference = parseMapObjectReference(value);
        if (!reference || reference.levelId !== project.id) return null;
        identities ??= mapObjectIdentities({project, bindings});
        return identities.find(row => row.category === reference.category && row.objectId === reference.objectId)?.zoneId ?? null;
    };
    for (const {mount, document} of mountedGraphs(project)) {
        const graph = document.graph;
        const nodes = new Map(graph.nodes.map(node => [node.id, node]));
        const entryZones = (nodeId: string): (string | null)[] =>
            graph.entrypoints
                .filter(entry => {
                    const seen = new Set([entry]),
                        queue = [entry];
                    while (queue.length) {
                        const at = queue.pop()!;
                        for (const edge of graph.edges)
                            if (edge.from.node === at && !seen.has(edge.to.node)) {
                                seen.add(edge.to.node);
                                queue.push(edge.to.node);
                            }
                    }
                    return seen.has(nodeId);
                })
                .map(entry => objectZone(nodes.get(entry)?.parameters.address));
        for (const edge of graph.edges) {
            const target = nodes.get(edge.to.node),
                source = nodes.get(edge.from.node);
            if (edge.to.port !== 'doors' || !target || !source || source.capabilityId !== selector) continue;
            const kind = openingKind(target.capabilityId, target.parameters);
            const door = kind && address(source.parameters.address);
            if (!kind || !door) continue;
            const own = hostZone(mount.host),
                zones = own ? [own] : entryZones(target.id);
            for (const hostZoneId of zones.length && !zones.includes(null) ? zones : [null])
                rows.set(`${door}|${kind}|${hostZoneId ?? ''}`, {door, kind, hostZoneId});
        }
    }
    return [...rows.values()].sort(
        (a, b) => a.door.localeCompare(b.door) || a.kind.localeCompare(b.kind) || (a.hostZoneId ?? '').localeCompare(b.hostZoneId ?? '')
    );
}

export function behaviorDoorOpeners(project: MapProject, bindings: NativeBindings): string[] {
    return [...new Set(behaviorDoorOpenerHosts(project, bindings).map(row => row.door))].sort();
}

/** 开门、解锁门卡的 `doors` 口接的不是地图对象选择卡（经合并、筛选、触发者等别的卡片转手）的行为名：这些卡开哪扇门在导出前算不出来。 */
export function unresolvedBehaviorDoorOpeners(project: MapProject, language?: string): string[] {
    const names = new Set<string>();
    for (const {document} of mountedGraphs(project)) {
        const nodes = new Map(document.graph.nodes.map(node => [node.id, node]));
        const unresolved = document.graph.edges.some(edge => {
            const target = nodes.get(edge.to.node),
                source = nodes.get(edge.from.node);
            return (
                edge.to.port === 'doors' && !!target && !!source && source.capabilityId !== selector && !!openingKind(target.capabilityId, target.parameters)
            );
        });
        if (unresolved) names.add(behaviorDisplayName(document, language));
    }
    return [...names].sort();
}

/** 每条挂载展开后的行为图（挂载填的空已写进去）；读不出的跳过。 */
function* mountedGraphs(project: MapProject) {
    for (const mount of project.mounts ?? []) {
        const definition = mountDefinition(project, mount.behavior);
        if (!definition) continue;
        let document;
        try {
            document = mountedDocument(definition.document, mount);
        } catch {
            continue;
        }
        yield {mount, document};
    }
}
