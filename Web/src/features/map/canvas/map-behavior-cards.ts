/** 平面图上的行为卡：宿主“当……时”里挂的东西在画布上的另一种视图（FORGE-FRAMEWORK §4.5 C8）。
 *
 *  卡不是第二份行为存储，只读工程里已有的三处“当……时”数据，每张卡回指其中一条作者记录：
 *  - 挂载（`project.mounts`）：一份 Forge 行为挂在门、终端、区域、触发区或定点物品上；卡 id 就是挂载 id。
 *  - 原版事件表：区域、入口门与终端指令上的一张事件表（`collectNativeEvents` 的同一次遍历）；卡 id 是这张表
 *    在区域里的位置。作用对象读引用索引（`buildMapReferenceIndex`）里事件指向的门与区域，不另解析事件。
 *  - 区域事件表（`project.zoneEvents`）：一行时机加效果；卡 id 是那一行的 id，开门类效果的目标区域落到那扇门。
 *  整关与全体玩家不在画布上，挂在它们身上的行为不画卡；目标与扫描上的事件表也还不画（它们没有画布对象）。 */
import type {MapProject} from '../../../forge/map/map-types.ts';
import {mountDefinition} from '../../../forge/map/map-mounts.ts';
import {parseTerminalObjectTarget, terminalObjectTarget, type LevelObjectSpec} from '../../../forge/map/map-level-objects.ts';
import {zoneForDoor, zoneOrder} from '../../../forge/map/map-zone-tree.ts';
import {nativeObjects, nativeString} from '../../../forge/map/map-native-values.ts';
import {collectNativeEvents} from '../../../forge/map/map-native-event-index.ts';
import {doorTriggers, zoneTriggers} from '../../../forge/map/map-native-audio.ts';
import {terminalActions} from '../../../forge/map/map-native-commands.ts';
import {buildMapReferenceIndex, levelEventRef, referencesFrom} from '../../../forge/map/map-references.ts';
import {zoneEventTiming} from '../../../forge/map/map-zone-events.ts';
import {zoneTitle} from '../../../forge/map/map-zone-alias.ts';
import {t} from '../../../shared/i18n/i18n.ts';
import type {MapSelection} from '../state/map-state.ts';
import {terminalDiagramKey} from './map-diagram-objects.ts';

/** 卡与连线落在画布的哪个东西上：区域（标题栏）、区域入口门、终端（区域 + 序号）、定点物品（键同 `mapDiagramObjects`）、触发区、交互点。
 *  终端单列一类：区域 id 自己带冒号，不能从拼好的键里再拆回来。 */
export type DiagramAnchor =
    | {kind: 'zone'; zoneId: string}
    | {kind: 'door'; zoneId: string}
    | {kind: 'terminal'; zoneId: string; index: number}
    | {kind: 'object'; key: string}
    | {kind: 'trigger-zone'; id: string}
    | {kind: 'interaction-point'; id: string};
export const anchorKey = (anchor: DiagramAnchor): string =>
    anchor.kind === 'terminal'
        ? terminalDiagramKey(anchor.zoneId, anchor.index)
        : anchor.kind + ':' + ('zoneId' in anchor ? anchor.zoneId : 'key' in anchor ? anchor.key : anchor.id);

export interface BehaviorCard {
    /** 回指作者记录的稳定 id：挂载 id、`native:<区域>:<事件表位置>`、`zone-event:<行 id>`。画布排版按它存位置。 */
    id: string;
    /** 什么时候：指令、门的时机、区域的时机；Forge 行为是行为名。 */
    title: string;
    /** 做什么：每个效果一行。 */
    effects: string[];
    host: DiagramAnchor;
    /** 效果作用到的对象（不含宿主自己），去重。 */
    targets: DiagramAnchor[];
    /** 宿主所在区域：卡的缺省位置排在这个区域旁边，作者拖过的位置也相对它存。 */
    zoneId: string;
    /** 点卡选中的宿主；`when` 表示打开检查器“当……时”（终端指令的效果在终端自己的设置里编辑）。 */
    selection: MapSelection;
    when: boolean;
    spec: LevelObjectSpec;
    /** Forge 行为：双击打开行为编辑器要的宿主与文档。 */
    behavior?: {spec: LevelObjectSpec; documentId: string};
    /** 原版事件表的原宿主；追加效果仍写回这张表。 */
    native?: {trigger: string; terminalIndex?: number; command?: string; source?: string; sources?: string[]};
    /** 区域事件行的原 ID；追加效果保留同一时机与原有效果。 */
    zoneEventId?: string;
}

const actionLabel = (match: (row: [string, string, number]) => boolean): string => t(terminalActions.find(match)?.[1] ?? 'mapShell.event');
const unique = (host: DiagramAnchor, targets: readonly DiagramAnchor[]): DiagramAnchor[] => {
    const seen = new Set([anchorKey(host)]);
    return targets.filter(target => {
        const key = anchorKey(target);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    });
};
const doorAnchor = (project: MapProject, doorId: string): {kind: 'door'; zoneId: string} | null => {
    const zoneId = doorId.startsWith('gate:') ? doorId.slice(5) : zoneForDoor(project, doorId);
    return zoneId ? {kind: 'door', zoneId} : null;
};
const roomOfItem = (project: MapProject, itemId: string) => project.rooms.find(room => (room.fixedItems ?? []).some(item => item.id === itemId));
const roomOfTrigger = (project: MapProject, triggerId: string) =>
    project.rooms.find(room => room.id === (project.triggerZones ?? []).find(zone => zone.id === triggerId)?.roomId);
const roomOfInteractionPoint = (project: MapProject, pointId: string) =>
    project.rooms.find(room => room.id === (project.interactionPoints ?? []).find(point => point.id === pointId)?.roomId);

/** 挂载的宿主：画布上的落点、所在区域、点卡要选中的对象。 */
function mountHost(project: MapProject, category: string, target: string): {anchor: DiagramAnchor; zoneId: string; selection: MapSelection} | null {
    if (category === 'door') {
        const zoneId = zoneForDoor(project, target);
        return zoneId ? {anchor: {kind: 'door', zoneId}, zoneId, selection: {id: target, type: 'door'}} : null;
    }
    if (category === 'terminal') {
        const parsed = parseTerminalObjectTarget(project, target);
        return parsed
            ? {
                  anchor: {kind: 'terminal', zoneId: parsed.zoneId, index: parsed.placementIndex},
                  zoneId: parsed.zoneId,
                  selection: {id: String(parsed.placementIndex), type: 'terminal', roomId: parsed.zoneId}
              }
            : null;
    }
    if (category === 'zone')
        return project.zones.some(zone => zone.id === target)
            ? {anchor: {kind: 'zone', zoneId: target}, zoneId: target, selection: {id: target, type: 'zone'}}
            : null;
    if (category === 'trigger_zone') {
        const room = roomOfTrigger(project, target);
        return room ? {anchor: {kind: 'trigger-zone', id: target}, zoneId: room.zoneId, selection: {id: target, type: 'trigger-zone', roomId: room.id}} : null;
    }
    if (category === 'interaction_point') {
        const room = roomOfInteractionPoint(project, target);
        return room
            ? {anchor: {kind: 'interaction-point', id: target}, zoneId: room.zoneId, selection: {id: target, type: 'interaction-point', roomId: room.id}}
            : null;
    }
    if (category === 'item') {
        const room = roomOfItem(project, target);
        return room ? {anchor: {kind: 'object', key: target}, zoneId: room.zoneId, selection: {id: target, type: 'fixed-item', roomId: room.id}} : null;
    }
    return null;
}

/** 挂载指向的宿主对象与行为文档；任一缺失就不画卡。 */
function mountSource(project: MapProject, mount: NonNullable<MapProject['mounts']>[number]) {
    const object = (project.levelObjects ?? []).find(row => row.id === mount.host),
        document = mountDefinition(project, mount.behavior)?.document;
    return object && document ? {object, document} : null;
}

const doorTiming = new Map<string, string>(doorTriggers),
    zoneTiming = new Map<string, string>([...zoneTriggers, ['EventsOnEnter', 'mapNativeAudio.timingZoneEnter']]);
/** 区域、入口门与终端指令上的原版事件表，一张表一张卡。 */
function nativeCards(project: MapProject): BehaviorCard[] {
    const index = buildMapReferenceIndex(project),
        cards: BehaviorCard[] = [];
    for (const layout of project.native?.layouts ?? []) {
        // 与引用索引同一种拼法：区域按它在布局里的顺序排、`authorId` 写成区域 id，事件位置才对得上索引里的事件。
        const zones = project.zones.filter(zone => zone.layoutId === layout.id);
        const lists = new Map<
            string,
            {zoneId: string; path: (string | number)[]; collection: string; events: {type: unknown; path: (string | number)[]; source: string}[]}
        >();
        for (const entry of collectNativeEvents('LevelLayout', 0, {name: layout.id, Zones: zones.map(zone => ({...zone.nativeFields, authorId: zone.id}))})) {
            if (typeof entry.zoneId !== 'string' || entry.source === 'scan' || entry.path[2] === 'SpecificTerminalSpawnDatas') continue;
            const listPath = entry.path.slice(0, -1),
                key = listPath.join('.');
            const list = lists.get(key) ?? {zoneId: entry.zoneId, path: listPath, collection: entry.collection, events: []};
            list.events.push({type: entry.event.Type, path: entry.path, source: nativeString(entry.event.WorldEventTriggerObjectFilter) ?? ''});
            lists.set(key, list);
        }
        for (const [, list] of lists) {
            const zone = project.zones.find(row => row.id === list.zoneId);
            if (!zone) continue;
            const targets: DiagramAnchor[] = [];
            for (const event of list.events) {
                const edges = referencesFrom(index, levelEventRef('LevelLayout', 0, event.path)).filter(edge => !edge.broken);
                const doors = edges.filter(edge => edge.kind === 'event-door').flatMap(edge => doorAnchor(project, edge.to.id) ?? []);
                targets.push(...doors);
                // 开门类事件的区域就是那扇门守着的区域：连到门就够了，不再另连一次区域。
                for (const edge of edges)
                    if (edge.kind === 'event-target' && !doors.some(door => door.zoneId === edge.to.id)) targets.push({kind: 'zone', zoneId: edge.to.id});
            }
            const effects = list.events.map(event =>
                typeof event.type === 'number' ? actionLabel(row => row[2] === event.type && row[2] >= 0) : t('mapCanvas.behaviorCardEnterEffect')
            );
            if (list.collection === 'EventsOnEnter') {
                const layoutZones = zoneOrder(project).filter(id =>
                    project.zones.some(candidate => candidate.id === id && candidate.layoutId === zone.layoutId)
                );
                for (const row of (project.zoneEvents ?? []).filter(row => row.zoneId === zone.id && row.timing === 'zone-enter'))
                    for (const effect of row.effects) {
                        effects.push(actionLabel(action => action[0] === effect.action));
                        const target = effect.targetZone === undefined ? undefined : layoutZones[effect.targetZone];
                        if (target) targets.push({kind: 'door', zoneId: target});
                    }
            }
            const id = 'native:' + zone.id + ':' + list.path.slice(2).join('.');
            if (list.path[2] === 'TerminalPlacements') {
                const terminal = Number(list.path[3]),
                    command =
                        nativeString(
                            nativeObjects(nativeObjects(zone.nativeFields.TerminalPlacements)[terminal]?.UniqueCommands)[Number(list.path[5])]?.Command
                        ) ?? '';
                const host: DiagramAnchor = {kind: 'terminal', zoneId: zone.id, index: terminal};
                cards.push({
                    id,
                    title: t('mapCanvas.behaviorCardCommand', {command}),
                    effects,
                    host,
                    targets: unique(host, targets),
                    zoneId: zone.id,
                    selection: {id: String(terminal), type: 'terminal', roomId: zone.id},
                    when: false,
                    spec: {category: 'terminal', target: terminalObjectTarget(project, zone.id, terminal), name: command},
                    native: command ? {trigger: 'terminal', terminalIndex: terminal, command} : undefined
                });
                continue;
            }
            const door = doorTiming.get(list.collection),
                label = door ?? zoneTiming.get(list.collection);
            if (!label) continue;
            const host: DiagramAnchor = door ? {kind: 'door', zoneId: zone.id} : {kind: 'zone', zoneId: zone.id};
            const sources = [...new Set(list.events.map(event => event.source).filter(Boolean))];
            const native =
                (list.collection === 'EventsOnEnter' || [...doorTriggers, ...zoneTriggers].some(([key]) => key === list.collection)) &&
                (list.collection !== 'EventsOnTrigger' || sources.length > 0)
                    ? {
                          trigger: list.collection,
                          ...(list.collection === 'EventsOnTrigger' ? {source: sources.length === 1 ? sources[0] : undefined, sources} : {})
                      }
                    : undefined;
            cards.push({
                id,
                title: t(label),
                effects,
                host,
                targets: unique(host, targets),
                zoneId: zone.id,
                selection: door && zone.entryDoorId ? {id: zone.entryDoorId, type: 'door'} : {id: zone.id, type: 'zone'},
                when: true,
                spec:
                    door && zone.entryDoorId
                        ? {category: 'door', target: zone.entryDoorId, name: zoneTitle(project, zone.id)}
                        : {category: 'zone', target: zone.id, name: zoneTitle(project, zone.id)},
                native
            });
        }
    }
    return cards;
}

/** 区域事件表的一行一张卡：开门、解锁、锁门的目标区域按同一布局里的区域序号落到那扇门。 */
function zoneEventCards(project: MapProject): BehaviorCard[] {
    return (project.zoneEvents ?? []).flatMap(row => {
        const zone = project.zones.find(candidate => candidate.id === row.zoneId);
        if (!zone || (row.timing === 'zone-enter' && nativeObjects(zone.nativeFields.EventsOnEnter).length)) return [];
        // 序号与导出同一种编法：按区域顺序（`zoneOrder`）在这个布局里数。
        const layoutZones = zoneOrder(project).filter(id => project.zones.some(candidate => candidate.id === id && candidate.layoutId === zone.layoutId)),
            host: DiagramAnchor = {kind: 'zone', zoneId: zone.id};
        const targets = row.effects.flatMap(effect => {
            const target = effect.targetZone === undefined ? undefined : layoutZones[effect.targetZone];
            return target ? [{kind: 'door', zoneId: target} as DiagramAnchor] : [];
        });
        const title = row.command ? t('mapCanvas.behaviorCardCommand', {command: row.command}) : t(zoneEventTiming(row.timing)?.label ?? 'mapShell.event');
        return [
            {
                id: 'zone-event:' + row.id,
                title,
                effects: row.effects.map(effect => actionLabel(action => action[0] === effect.action)),
                host,
                targets: unique(host, targets),
                zoneId: zone.id,
                selection: {id: zone.id, type: 'zone'},
                when: true,
                spec: {category: 'zone', target: zone.id, name: zoneTitle(project, zone.id)},
                zoneEventId: row.id
            }
        ];
    });
}

/** 行为卡的张数：原版事件表、区域事件行，加上宿主还在、文档还在的每个挂载（整关与全体玩家身上的也算）。
 *  只数有没有卡，不解析挂载的作用对象：关卡概览每次编辑都要数一遍。 */
export function behaviorCardCount(project: MapProject): number {
    let count = nativeCards(project).length + zoneEventCards(project).length;
    for (const mount of project.mounts ?? []) {
        const object = mountSource(project, mount)?.object;
        if (object && (object.category === 'level' || object.category === 'player' || mountHost(project, object.category, object.target))) count++;
    }
    return count;
}
