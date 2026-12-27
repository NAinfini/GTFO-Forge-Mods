import {behaviorDisplayName} from '../../../forge/behavior-name.ts';
import {doorConditionTerminalLinks} from '../../../forge/map/map-door-condition-relations.ts';
import type {MapProject} from '../../../forge/map/map-types.ts';
import {
    buildMapReferenceIndex,
    powerGeneratorRef,
    referencesFrom,
    referencesTo,
    type MapReferenceEdge,
    type MapReferenceIndex,
    type ObjectRef
} from '../../../forge/map/map-references.ts';
import {levelObjectFor, terminalObjectTarget} from '../../../forge/map/map-level-objects.ts';
import {mountDefinition, mountsOf} from '../../../forge/map/map-mounts.ts';
import {mapObjectAddressTable} from '../../../forge/map/map-object-address.ts';
import {parseMapObjectAddress} from '../../../forge/map-object-address.ts';
import {resolveMapObjectReference} from '../../../forge/map/map-object-address.ts';
import {zoneForDoor} from '../../../forge/map/map-zone-tree.ts';
import {nativeObjects, nativeString} from '../../../forge/map/map-native-values.ts';
import {authoringAddressSource} from '../../../forge/map/map-object-choices.ts';
import {zoneBoundaries} from '../../../forge/map/map-placement.ts';
import {zoneTitle} from '../../../forge/map/map-zone-alias.ts';
import {t} from '../../../shared/i18n/i18n.ts';
import {notify} from '../../../shared/ui/toast.tsx';
import type {MapSelection} from '../state/map-state.ts';
import {errorMessage} from '../../../forge/json.ts';

/**
 * 平面图上「终端 → 它作用的对象」的关系线。两处来源，都只读工程里已有的记录：
 *  - 原生终端命令的事件：引用索引（`buildMapReferenceIndex`）里终端 → 事件 → 门/区域的边，命令名取
 *    事件所在的 `UniqueCommands[i].Command`；
 *  - 挂在终端上的 Forge 行为：行为图参数里写下的地图对象地址字面量（与导出校验读同一种字面量），
 *    按编辑期地址表解析回区域；命令名取行为宿主锁定的命令，没有锁命令时用行为名。
 * 同一终端到同一对象的多条命令合成一条线，悬停时列出全部命令名。
 */

type TerminalLinkTarget =
    | {kind: 'door'; zoneId: string}
    | {kind: 'zone'; zoneId: string}
    | {kind: 'terminal'; zoneId: string; index: number}
    | {kind: 'trigger_zone'; triggerZoneId: string}
    | {kind: 'interaction_point'; pointId: string};
export interface TerminalLink {
    zoneId: string;
    index: number;
    target: TerminalLinkTarget;
    commands: string[];
}

const commandPath = /\.TerminalPlacements\.(\d+)\.UniqueCommands\.(\d+)\.CommandEvents\./;
const terminalLinkTargetKey = (target: TerminalLinkTarget): string =>
    target.kind === 'terminal'
        ? `terminal:${target.zoneId}:${target.index}`
        : target.kind === 'trigger_zone'
          ? 'trigger_zone:' + target.triggerZoneId
          : target.kind === 'interaction_point'
            ? 'interaction_point:' + target.pointId
            : target.kind + ':' + target.zoneId;

/** 门引用落到它守卫的区域：作者建的门按 `entryDoorId`，原版蕴含的门是 `gate:<区域 id>`。 */
function doorZone(project: MapProject, ref: ObjectRef): string | null {
    return ref.id.startsWith('gate:') ? ref.id.slice(5) : zoneForDoor(project, ref.id);
}

export function terminalLinks(project: MapProject): TerminalLink[] {
    const links = new Map<string, TerminalLink>();
    const add = (zoneId: string, index: number, target: TerminalLinkTarget, command: string) => {
        if (target.kind === 'zone' && target.zoneId === zoneId) return;
        if (target.kind === 'terminal' && target.zoneId === zoneId && target.index === index) return;
        const key = `${zoneId}:${index}\0${terminalLinkTargetKey(target)}`;
        const link = links.get(key) ?? {zoneId, index, target, commands: []};
        if (command && !link.commands.includes(command)) link.commands.push(command);
        links.set(key, link);
    };
    const terminals = project.zones.flatMap(zone => nativeObjects(zone.nativeFields.TerminalPlacements).map((placement, index) => ({zone, placement, index})));
    for (const link of doorConditionTerminalLinks(project)) for (const command of link.commands) add(link.zoneId, link.index, link.target, command);
    if (!terminals.length) return [];

    const index = buildMapReferenceIndex(project);
    for (const {zone, placement, index: ti} of terminals) {
        for (const source of referencesFrom(index, {type: 'terminal', id: terminalObjectTarget(project, zone.id, ti)})) {
            if (source.kind !== 'event-source') continue;
            const match = commandPath.exec(source.to.id + '.');
            if (!match) continue;
            const command = nativeString(nativeObjects(placement.UniqueCommands)[Number(match[2])]?.Command) ?? '';
            const edges = referencesFrom(index, source.to).filter(edge => !edge.broken);
            const doors = edges
                .filter(edge => edge.kind === 'event-door')
                .map(edge => doorZone(project, edge.to))
                .filter((id): id is string => !!id);
            for (const zoneId of doors) add(zone.id, ti, {kind: 'door', zoneId}, command);
            for (const edge of edges)
                if (edge.kind === 'event-target' && !doors.includes(edge.to.id)) add(zone.id, ti, {kind: 'zone', zoneId: edge.to.id}, command);
        }
    }

    // Forge 行为：只有终端上真的挂了行为才去建地址表（它要走一遍区域编号）。
    const mounted = terminals.flatMap(row => {
        const object = levelObjectFor(project, 'terminal', terminalObjectTarget(project, row.zone.id, row.index));
        return object && mountsOf(project, object.id).length ? [{...row, object}] : [];
    });
    if (!mounted.length) return [...links.values()];
    let table: ReturnType<typeof mapObjectAddressTable>;
    try {
        table = mapObjectAddressTable(authoringAddressSource(project));
    } catch (error) {
        // 面板仍显示已能解析的部分；渲染期间不能直接弹通知，推迟到下一个微任务，同一个 id 的通知只留一条。
        const detail = errorMessage(error);
        queueMicrotask(() => {
            notify(t('mapCanvas.relationsAddressUnavailable', {detail}), {id: 'map-relations-address-table'});
        });
        return [...links.values()];
    }
    for (const {zone, index: ti, object} of mounted)
        for (const mount of mountsOf(project, object.id)) {
            const document = mountDefinition(project, mount.behavior)?.document;
            if (!document) continue;
            const command = String(document.layout?.host?.command ?? '') || behaviorDisplayName(document);
            for (const node of document.graph.nodes)
                for (const value of Object.values(node.parameters ?? {})) {
                    if (typeof value !== 'string') continue;
                    let resolved: string;
                    try {
                        resolved = resolveMapObjectReference(authoringAddressSource(project), value);
                    } catch {
                        continue;
                    }
                    const address = parseMapObjectAddress(resolved),
                        row = address ? table.get(resolved) : undefined;
                    if (address?.category === 'interaction_point') {
                        if ((project.interactionPoints ?? []).some(point => point.id === address.pointId))
                            add(zone.id, ti, {kind: 'interaction_point', pointId: address.pointId}, command);
                        continue;
                    }
                    if (!address || !row) continue;
                    if (address.category === 'door') add(zone.id, ti, {kind: 'door', zoneId: row.zoneId}, command);
                    else if (address.category === 'terminal') add(zone.id, ti, {kind: 'terminal', zoneId: row.zoneId, index: address.placementIndex}, command);
                    else if (address.category === 'trigger_zone') add(zone.id, ti, {kind: 'trigger_zone', triggerZoneId: address.zoneId}, command);
                }
        }
    return [...links.values()];
}

// ---- 关系行：Dock「关系」页、终端 Inspector 的「指令作用」和画布上的关系线读同一组行。
// 终端指令只读上面的 terminalLinks()；钥匙与供电只读引用索引（`buildMapReferenceIndex`）里门上的
// door-key / door-power / power-cell / key-zone / cell-zone 边。这里不遍历第二遍原生事件，也不另建关系图。

/** 一条可点的关系：`key` 在同一个选择下唯一，画布上的关系线与 Dock 的行用同一个 key 互相指认。 */
export interface MapRelationRow {
    key: string;
    title: string;
    detail: string;
    selection: MapSelection;
    link?: TerminalLink;
}
export interface MapSelectionRelations {
    outgoing: MapRelationRow[];
    incoming: MapRelationRow[];
    requirements: MapRelationRow[];
}

const terminalTitle = (project: MapProject, zoneId: string, index: number): string =>
    t('mapShell.terminal.terminalIn', {zone: zoneTitle(project, zoneId), n: index + 1});
/** 一条终端指令关系的目标换成人话标题与可点的选择；触发区已被删除时没有可选对象，返回 null。 */
function terminalLinkTargetRow(project: MapProject, target: TerminalLinkTarget): {title: string; selection: MapSelection} | null {
    if (target.kind === 'door') {
        const door = zoneBoundaries(project).find(row => row.id === target.zoneId)?.door;
        return {
            title: t('mapShell.terminal.targetDoor', {zone: zoneTitle(project, target.zoneId)}),
            selection: door ? {id: door.id, type: 'door'} : {id: target.zoneId, type: 'zone'}
        };
    }
    if (target.kind === 'zone') return {title: zoneTitle(project, target.zoneId), selection: {id: target.zoneId, type: 'zone'}};
    if (target.kind === 'terminal')
        return {title: terminalTitle(project, target.zoneId, target.index), selection: {id: String(target.index), type: 'terminal', roomId: target.zoneId}};
    if (target.kind === 'interaction_point') {
        const point = (project.interactionPoints ?? []).find(row => row.id === target.pointId);
        return point ? {title: point.name, selection: {id: point.id, type: 'interaction-point', roomId: point.roomId}} : null;
    }
    const area = (project.triggerZones ?? []).find(zone => zone.id === target.triggerZoneId);
    return area ? {title: area.name, selection: {id: area.id, type: 'trigger-zone', roomId: area.roomId}} : null;
}
/** 一台终端的指令作用到的对象：Dock 与终端 Inspector 共用这一份行。 */
export function terminalTargetRows(project: MapProject, zoneId: string, index: number, links = terminalLinks(project)): MapRelationRow[] {
    return links
        .filter(link => link.zoneId === zoneId && link.index === index)
        .flatMap(link => {
            const row = terminalLinkTargetRow(project, link.target);
            return row
                ? [{key: 'out:' + terminalLinkTargetKey(link.target), title: row.title, detail: link.commands.join(' · '), selection: row.selection, link}]
                : [];
        });
}
/** 把选择换成 terminalLinks() 的目标形状，用来反查「谁的指令指向我」；不是终端/门/区域/触发区就没有反查键。 */
function selectionAsTarget(project: MapProject, selection: MapSelection): TerminalLinkTarget | null {
    if (selection.type === 'door') {
        const zoneId = zoneForDoor(project, selection.id);
        return zoneId ? {kind: 'door', zoneId} : null;
    }
    if (selection.type === 'zone') return {kind: 'zone', zoneId: selection.id};
    if (selection.type === 'terminal' && selection.roomId) return {kind: 'terminal', zoneId: selection.roomId, index: Number(selection.id)};
    if (selection.type === 'trigger-zone') return {kind: 'trigger_zone', triggerZoneId: selection.id};
    if (selection.type === 'interaction-point') return {kind: 'interaction_point', pointId: selection.id};
    return null;
}

const liveEdges = (edges: readonly MapReferenceEdge[], kind: MapReferenceEdge['kind']): MapReferenceEdge[] =>
    edges.filter(edge => edge.kind === kind && !edge.broken);
/** 钥匙会出现在哪些区域（key-zone 边）。 */
const keyZones = (index: MapReferenceIndex, keyId: string): string[] =>
    liveEdges(referencesFrom(index, {type: 'key', id: keyId}), 'key-zone').map(edge => edge.to.id);
/** 一扇供电门的电池会出现在哪些区域：发电机的每块电池（power-cell）各自的 cell-zone 边，去重。 */
function cellZones(index: MapReferenceIndex, doorId: string): {count: number; zones: string[]} {
    const cells = liveEdges(referencesTo(index, powerGeneratorRef(doorId)), 'power-cell').map(edge => edge.from);
    return {count: cells.length, zones: [...new Set(cells.flatMap(cell => liveEdges(referencesFrom(index, cell), 'cell-zone').map(edge => edge.to.id)))]};
}
const spawnDetail = (project: MapProject, zones: readonly string[]): string =>
    zones.length ? t('mapCanvas.relationSpawnZones', {zones: zones.map(id => zoneTitle(project, id)).join(' · ')}) : t('mapCanvas.relationSpawnNone');
const doorTitle = (project: MapProject, doorId: string): string => {
    const zoneId = zoneForDoor(project, doorId);
    return zoneId ? t('mapShell.terminal.targetDoor', {zone: zoneTitle(project, zoneId)}) : (project.doors.find(door => door.id === doorId)?.name ?? doorId);
};
/** 电池的引用 id 是 `cell:<门 id>:<序号>`（`powerCellRef`），换回它供电的那扇门。 */
const cellDoor = (cellId: string): string => cellId.slice('cell:'.length, cellId.lastIndexOf(':'));

/** 钥匙与供电关系：选中门看它要的钥匙与电池，选中钥匙或电池看它开哪扇门、会出现在哪，选中区域看哪些钥匙与电池会出现在这里。 */
function requirementRows(project: MapProject, index: MapReferenceIndex, selection: MapSelection): MapRelationRow[] {
    const keyRow = (keyId: string, detail: string): MapRelationRow => ({
        key: 'key:' + keyId,
        title: t('mapCanvas.relationKeyTitle', {name: project.pickups.find(row => row.id === keyId)?.name ?? keyId}),
        detail,
        selection: {id: keyId, type: 'key'}
    });
    const powerRow = (doorId: string, detail: string): MapRelationRow => ({
        key: 'power:' + doorId,
        title: t('mapCanvas.relationPowerTitle', {count: cellZones(index, doorId).count}),
        detail,
        selection: {id: doorId, type: 'power'}
    });
    const doorRow = (doorId: string, detail: string): MapRelationRow => ({
        key: 'door:' + doorId,
        title: doorTitle(project, doorId),
        detail,
        selection: {id: doorId, type: 'door'}
    });
    const zoneRow = (zoneId: string, detail: string): MapRelationRow => ({
        key: 'zone:' + zoneId,
        title: zoneTitle(project, zoneId),
        detail,
        selection: {id: zoneId, type: 'zone'}
    });
    if (selection.type === 'door') {
        const edges = referencesTo(index, {type: 'door', id: selection.id});
        return [
            ...liveEdges(edges, 'door-key').map(edge => keyRow(edge.from.id, spawnDetail(project, keyZones(index, edge.from.id)))),
            ...liveEdges(edges, 'door-power').map(() => powerRow(selection.id, spawnDetail(project, cellZones(index, selection.id).zones)))
        ];
    }
    if (selection.type === 'key') {
        const edges = referencesFrom(index, {type: 'key', id: selection.id});
        return [
            ...liveEdges(edges, 'door-key').map(edge => doorRow(edge.to.id, t('mapCanvas.relationKeyOpens'))),
            ...liveEdges(edges, 'key-zone').map(edge => zoneRow(edge.to.id, t('mapCanvas.relationKeySpawnsHere')))
        ];
    }
    if (selection.type === 'power')
        return [
            ...liveEdges(referencesFrom(index, powerGeneratorRef(selection.id)), 'door-power').map(edge =>
                doorRow(edge.to.id, t('mapCanvas.relationPowerFeeds'))
            ),
            ...cellZones(index, selection.id).zones.map(zoneId => zoneRow(zoneId, t('mapCanvas.relationCellsSpawnHere')))
        ];
    if (selection.type === 'zone') {
        const edges = referencesTo(index, {type: 'zone', id: selection.id});
        return [...new Set(liveEdges(edges, 'key-zone').map(edge => edge.from.id))]
            .map(keyId => keyRow(keyId, t('mapCanvas.relationSpawnsInZone')))
            .concat(
                [...new Set(liveEdges(edges, 'cell-zone').map(edge => cellDoor(edge.from.id)))].map(doorId => powerRow(doorId, doorTitle(project, doorId)))
            );
    }
    return [];
}

/** 当前选择的全部关系：它的指令作用到谁、谁的指令作用到它、它的钥匙与供电。三组都来自已有关系源。 */
export function selectionRelations(project: MapProject, selection: MapSelection | null | undefined): MapSelectionRelations {
    if (!selection) return {outgoing: [], incoming: [], requirements: []};
    const links = terminalLinks(project);
    const outgoing = selection.type === 'terminal' && selection.roomId ? terminalTargetRows(project, selection.roomId, Number(selection.id), links) : [];
    const asTarget = selectionAsTarget(project, selection);
    const incoming: MapRelationRow[] = asTarget
        ? links
              .filter(link => terminalLinkTargetKey(link.target) === terminalLinkTargetKey(asTarget))
              .map(link => ({
                  key: 'in:' + link.zoneId + ':' + link.index,
                  title: terminalTitle(project, link.zoneId, link.index),
                  detail: link.commands.join(' · '),
                  selection: {id: String(link.index), type: 'terminal', roomId: link.zoneId},
                  link
              }))
        : [];
    return {outgoing, incoming, requirements: requirementRows(project, buildMapReferenceIndex(project), selection)};
}
