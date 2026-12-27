import type {MapProject, MapWave, NativeBlock} from './map-types.ts';
import {mapObjectCategories, parseMapObjectReference, type MapObjectCategory} from '../map-object-address.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {behaviorDisplayName} from '../behavior-name.ts';
import {isRecord} from '../json.ts';
import {mapObjectReferenceLiterals, referenceCardName} from './map-object-references.ts';
import {mapFeatureMountIds, mountDefinition, removeWithMountedHosts} from './map-mounts.ts';
import {mapObjectChoices, mapObjectChoiceSpec} from './map-object-choices.ts';
import {ensureLevelObject} from './map-level-objects.ts';
import {identityChanges, rewriteIdentities} from './map-object-identity.ts';
import {teleportAreaResourceId} from './map-teleport-areas.ts';
import {mapEnemyRules, mapItemRules} from './map-spawn-rules.ts';
import {compositionWaveLocator, libraryWaveLocator, waveHostKey, waveResourceAddress} from './map-wave-data.ts';
import type {GraphDocument} from '../graph-document.ts';

type MapObjectChoice = ReturnType<typeof mapObjectChoices>[number];

/** Only exact typed references count. Display names and strings that happen to match an id do not. */
export function objectReferenced(value: unknown, projectId: string, ids: ReadonlySet<string>): boolean {
    const reference = parseMapObjectReference(value);
    if (reference) return reference.levelId === projectId && ids.has(reference.objectId);
    if (Array.isArray(value)) return value.some(row => objectReferenced(row, projectId, ids));
    return !!value && typeof value === 'object' && Object.values(value).some(row => objectReferenced(row, projectId, ids));
}
/** 一行影响：`code` 与界面语言无关（文案键加参数），确认回执按它比对；`text` 是当前语言的展示文字。 */
export interface ImpactLine {
    code: string;
    text: string;
}
export const impactLine = (key: Parameters<typeof t>[0], params: Record<string, string | number> = {}): ImpactLine => ({
    code: key + (Object.keys(params).length ? JSON.stringify(params) : ''),
    text: t(key, params as never)
});
export const impactCodes = (rows: readonly ImpactLine[]): string[] => rows.map(row => row.code);
export const impactText = (rows: readonly ImpactLine[]): string => rows.map(row => row.text).join('\n');
export const uniqueImpact = (rows: readonly ImpactLine[]): ImpactLine[] => [...new Map(rows.map(row => [row.code, row])).values()];
const roomChildren = (project: MapProject, rooms: ReadonlySet<string>): {id: string}[] => {
    const inRooms = (row: {roomId: string}) => rooms.has(row.roomId);
    return [
        ...project.rooms
            .filter(room => rooms.has(room.id))
            .flatMap(room => [...room.enemySpawns, ...(room.fixedItems ?? []), ...(room.dimensionLandings ?? []), ...(room.respawnSacks ?? [])]),
        ...(project.placedModels ?? []).filter(inRooms),
        ...(project.interactionPoints ?? []).filter(inRooms),
        ...(project.triggerZones ?? []).filter(inRooms)
    ];
};
/** 一次删除拿走的全部 id：删房间时连同房间里的内容。 */
function deletedIds(project: MapProject, selection: {type: string; id: string}, extraIds: readonly string[]): Set<string> {
    const ids = new Set([selection.id, ...extraIds]);
    if (selection.type === 'room')
        for (const row of roomChildren(project, new Set(project.rooms.filter(room => ids.has(room.id)).map(room => room.id)))) ids.add(row.id);
    return ids;
}
/** 删除前把引用一次改到 `replaceWith` 上（命令与界面共用）；要删的几件里只能有一件被引用。没给就什么也不做。 */
export function replaceDeletedReferences(
    project: MapProject,
    selection: {type: string; id: string},
    extraIds: readonly string[],
    replaceWith: string | undefined
): void {
    if (replaceWith === undefined) return;
    const from = replaceableDeleted(project, selection, extraIds);
    if (!from) throw Error(t('authoringMessages.mapObjectReferences.replaceNothing'));
    replaceObjectReferences(project, from, replaceWith);
}
const roomChildIds = (project: MapProject, rooms: ReadonlySet<string>): {id: string}[] => roomChildren(project, rooms);

const isZoneRefValue = (value: unknown, zoneIds: ReadonlySet<string>): boolean =>
    (typeof value === 'string' && zoneIds.has(value)) || (isRecord(value) && value.$ref === 'zone' && typeof value.id === 'string' && zoneIds.has(value.id));

function collectBlockRefs(value: unknown, out: Set<string>): void {
    if (Array.isArray(value)) {
        for (const item of value) collectBlockRefs(item, out);
        return;
    }
    if (!isRecord(value)) return;
    if (value.$ref === 'block' && typeof value.id === 'string') {
        out.add(value.id);
        return;
    }
    for (const child of Object.values(value)) collectBlockRefs(child, out);
}

function collectStrings(value: unknown, out: Set<string>): void {
    if (typeof value === 'string') {
        out.add(value);
        return;
    }
    if (Array.isArray(value)) {
        for (const item of value) collectStrings(item, out);
        return;
    }
    if (isRecord(value)) for (const child of Object.values(value)) collectStrings(child, out);
}

function collectSurvivingReachableBlocks(project: MapProject, zonesToRemove: ReadonlySet<string>, roomsToRemove: ReadonlySet<string>): Set<string> {
    const seeds = new Set<string>();
    for (const zone of project.zones) {
        if (zonesToRemove.has(zone.id)) continue;
        collectBlockRefs(zone.nativeFields, seeds);
        collectBlockRefs(zone.enemies, seeds);
    }
    for (const room of project.rooms) {
        if (roomsToRemove.has(room.id)) continue;
        collectBlockRefs(room.enemySpawns, seeds);
        collectBlockRefs(room.fixedItems, seeds);
    }
    for (const rule of project.placedModelRules ?? []) {
        if (rule.zoneIds.some(id => !zonesToRemove.has(id))) collectBlockRefs(rule, seeds);
    }
    for (const event of project.zoneEvents ?? []) {
        if (!zonesToRemove.has(event.zoneId)) collectBlockRefs(event, seeds);
    }
    collectBlockRefs(project.native?.levelFields, seeds);
    collectBlockRefs(project.native?.layouts, seeds);
    collectBlockRefs(project.native?.dimensions, seeds);
    collectBlockRefs(project.scoutTypeWaves, seeds);
    const blockById = new Map((project.native?.blocks ?? []).map(row => [row.id, row]));
    const queue = [...seeds];
    const visited = new Set(seeds);
    while (queue.length) {
        const id = queue.pop()!;
        const block = blockById.get(id);
        if (!block) continue;
        const nested = new Set<string>();
        collectBlockRefs(block.fields, nested);
        for (const nextId of nested) {
            if (!visited.has(nextId)) {
                visited.add(nextId);
                queue.push(nextId);
            }
        }
    }
    return visited;
}

function containsNativeNumber(value: unknown, target: number): boolean {
    if (value === target) return true;
    if (Array.isArray(value)) return value.some(row => containsNativeNumber(row, target));
    return isRecord(value) && Object.values(value).some(row => containsNativeNumber(row, target));
}

export interface SpawnWaveCascadePlan {
    deletedWaves: MapWave[];
    defaultedWaves: MapWave[];
    orphanedHostKeys: Set<string>;
    orphanedBlockIds: Set<string>;
}

/** 分析删区/删房后的波次与宿主级联：
 *  - 出怪位置落在被删区域或房间内的波次：若无任何存活宿主/行为/触手引用则随之一并删除；若仍被别处使用则把出怪位置改回默认。 */
export function analyzeSpawnWaveCascade(
    project: MapProject,
    zonesToRemove: ReadonlySet<string>,
    roomsToRemove: ReadonlySet<string>,
    deletedIds: ReadonlySet<string>
): SpawnWaveCascadePlan {
    const reachableBlocks = collectSurvivingReachableBlocks(project, zonesToRemove, roomsToRemove);
    const allWaveCarrierBlocks = new Set((project.waves ?? []).flatMap(wave => [wave.settings, ...(wave.members ?? [])]));
    const survivingNativeNumbers = new Set<number>();
    const scanSurvivingNumbers = (value: unknown): void => {
        if (typeof value === 'number') survivingNativeNumbers.add(value);
        else if (Array.isArray(value)) value.forEach(scanSurvivingNumbers);
        else if (isRecord(value)) Object.values(value).forEach(scanSurvivingNumbers);
    };
    for (const zone of project.zones) if (!zonesToRemove.has(zone.id)) scanSurvivingNumbers(zone.nativeFields);
    scanSurvivingNumbers(project.native?.levelFields);
    scanSurvivingNumbers(project.native?.layouts);
    for (const block of project.native?.blocks ?? []) if (reachableBlocks.has(block.id)) scanSurvivingNumbers(block.fields);

    const orphanedHostKeys = new Set<string>();
    const survivingHosts: NonNullable<MapProject['waveHosts']> = [];
    for (const row of project.waveHosts ?? []) {
        const owner = row.host.owner;
        let alive = true;
        if (owner.startsWith('block:')) alive = reachableBlocks.has(owner);
        else {
            const nativeMatch = /^native:[^:]+:(\d+)$/.exec(owner);
            if (nativeMatch) alive = survivingNativeNumbers.has(Number(nativeMatch[1]));
        }
        if (alive) survivingHosts.push(row);
        else orphanedHostKeys.add(waveHostKey(row.host));
    }

    const orphanedBlockIds = new Set<string>();
    for (const block of project.native?.blocks ?? []) {
        if (!allWaveCarrierBlocks.has(block.id) && !reachableBlocks.has(block.id) && block.type !== 'Enemy' && block.type !== 'Text')
            orphanedBlockIds.add(block.id);
    }

    const deadRuleIds = new Set((project.placedModelRules ?? []).filter(rule => rule.zoneIds.every(id => zonesToRemove.has(id))).map(rule => rule.id));
    const deadLevelObjectIds = new Set(
        project.levelObjects.filter(obj => deletedIds.has(obj.target) || (obj.category === 'model-rule' && deadRuleIds.has(obj.target))).map(obj => obj.id)
    );
    const liveBehaviors = new Set<string>();
    const liveLiteralStrings = new Set<string>();
    for (const mount of project.mounts) {
        if (deadLevelObjectIds.has(mount.host)) continue;
        liveBehaviors.add(mount.behavior);
        collectStrings(mount.inputs, liveLiteralStrings);
    }
    for (const entry of project.behaviors?.definitions ?? []) {
        if (liveBehaviors.has(entry.document.id)) collectStrings(entry.document.graph.nodes, liveLiteralStrings);
    }
    for (const event of project.zoneEvents ?? []) {
        if (!zonesToRemove.has(event.zoneId)) collectStrings(event.effects, liveLiteralStrings);
    }

    const deletedWaves: MapWave[] = [];
    const defaultedWaves: MapWave[] = [];
    const survivingCompositionWaveIds = new Set<string>();
    for (const row of survivingHosts) {
        const compAddr = waveResourceAddress(project.id, compositionWaveLocator(waveHostKey(row.host)), 0);
        if (liveLiteralStrings.has(compAddr)) for (const id of row.waves) survivingCompositionWaveIds.add(id);
    }

    for (const wave of project.waves ?? []) {
        const spawnsHere =
            (wave.spawn.kind === 'zone' && zonesToRemove.has(wave.spawn.zoneId)) || ('roomId' in wave.spawn && roomsToRemove.has(wave.spawn.roomId));
        if (!spawnsHere) continue;
        const carriers = [wave.settings, ...(wave.members ?? [])];
        const libAddr = waveResourceAddress(project.id, libraryWaveLocator(wave.id), 0);
        const usedElsewhere =
            survivingHosts.some(row => row.waves.includes(wave.id)) ||
            project.zones.some(zone => !zonesToRemove.has(zone.id) && zone.scoutWave === wave.id) ||
            project.rooms.some(room => !roomsToRemove.has(room.id) && room.enemySpawns.some(enemy => enemy.scoutWave === wave.id)) ||
            Object.values(project.scoutTypeWaves ?? {}).includes(wave.id) ||
            carriers.some(id => reachableBlocks.has(id)) ||
            liveLiteralStrings.has(libAddr) ||
            liveLiteralStrings.has(wave.id) ||
            survivingCompositionWaveIds.has(wave.id);
        if (usedElsewhere) defaultedWaves.push(wave);
        else deletedWaves.push(wave);
    }
    return {deletedWaves, defaultedWaves, orphanedHostKeys, orphanedBlockIds};
}

/** 清理原生结构中指向被删区域的候选定位与事件，并返回清理条数。 */
export function pruneDeletedZoneNativeRefs(project: MapProject, zoneIds: ReadonlySet<string>): number {
    let cleaned = 0;
    const stripPlacementGroups = (groups: unknown): unknown => {
        if (!Array.isArray(groups)) return groups;
        const nextGroups: unknown[] = [];
        for (const group of groups) {
            if (!Array.isArray(group)) {
                nextGroups.push(group);
                continue;
            }
            const nextItems = group.filter(item => {
                if (isRecord(item) && isZoneRefValue(item.LocalIndex, zoneIds)) {
                    cleaned++;
                    return false;
                }
                return true;
            });
            if (nextItems.length) nextGroups.push(nextItems);
        }
        return nextGroups;
    };
    const stripZoneObject = (value: unknown): void => {
        if (Array.isArray(value)) {
            for (let i = value.length - 1; i >= 0; i--) {
                const item = value[i];
                if (isRecord(item) && (isZoneRefValue(item.LocalIndex, zoneIds) || isZoneRefValue(item.ZoneIndex, zoneIds))) {
                    value.splice(i, 1);
                    cleaned++;
                } else stripZoneObject(item);
            }
            return;
        }
        if (!isRecord(value)) return;
        for (const [key, child] of Object.entries(value)) {
            if ((key === 'ZonePlacementDatas' || key === 'BulkheadKeyPlacements') && Array.isArray(child)) {
                (value as NativeBlock)[key] = stripPlacementGroups(child) as NativeBlock[string];
            } else if ((key === 'TerminalZoneSelectionDatas' || key === 'ZoneGuards') && Array.isArray(child)) {
                (value as NativeBlock)[key] = child.filter(item => {
                    if (isRecord(item) && (isZoneRefValue(item.LocalIndex, zoneIds) || isZoneRefValue(item.ZoneIndex, zoneIds))) {
                        cleaned++;
                        return false;
                    }
                    return true;
                }) as NativeBlock[string];
            } else if (key === 'VerifyInOtherZone' && child === true && isZoneRefValue(value.ZoneForVerification, zoneIds)) {
                (value as NativeBlock).VerifyInOtherZone = false;
                (value as NativeBlock).ZoneForVerification = 0;
                cleaned++;
            } else if ((key.startsWith('Events') || key === 'CommandEvents' || key.includes('_Events')) && Array.isArray(child)) {
                (value as NativeBlock)[key] = child.filter(event => {
                    if (isRecord(event) && isZoneRefValue(event.LocalIndex, zoneIds)) {
                        cleaned++;
                        return false;
                    }
                    return true;
                }) as NativeBlock[string];
            } else stripZoneObject(child);
        }
    };
    if (project.native) {
        stripZoneObject(project.native.levelFields);
        stripZoneObject(project.native.layouts);
        stripZoneObject(project.native.dimensions);
        for (const block of project.native.blocks) stripZoneObject(block.fields);
    }
    for (const zone of project.zones) if (!zoneIds.has(zone.id)) stripZoneObject(zone.nativeFields);
    return cleaned;
}

/** 应用波次、宿主、回环、扫描覆盖、随机规则与触手映射的级联收尾清理。 */
export function applyZoneRoomCascadeCleanup(
    project: MapProject,
    plan: SpawnWaveCascadePlan,
    roomsToRemove: ReadonlySet<string>,
    deletedItemIds: ReadonlySet<string>
): void {
    const deletedWaveIds = new Set(plan.deletedWaves.map(w => w.id));
    const defaultedWaveIds = new Set(plan.defaultedWaves.map(w => w.id));
    if (project.waves) {
        project.waves = project.waves
            .filter(w => !deletedWaveIds.has(w.id))
            .map(w => (defaultedWaveIds.has(w.id) ? {...w, spawn: {kind: 'default' as const}} : w));
        if (!project.waves.length) delete project.waves;
    }
    if (project.waveHosts) {
        project.waveHosts = project.waveHosts
            .filter(row => !plan.orphanedHostKeys.has(waveHostKey(row.host)))
            .map(row => ({...row, waves: row.waves.filter(id => !deletedWaveIds.has(id))}))
            .filter(row => row.waves.length);
        if (!project.waveHosts.length) delete project.waveHosts;
    }
    if (project.waveStarts) {
        const liveHostKeys = new Set((project.waveHosts ?? []).map(row => waveHostKey(row.host)));
        project.waveStarts = project.waveStarts.filter(row => liveHostKeys.has(waveHostKey(row.host)));
        if (!project.waveStarts.length) delete project.waveStarts;
    }
    if (project.scoutTypeWaves) {
        for (const [key, waveId] of Object.entries(project.scoutTypeWaves)) if (deletedWaveIds.has(waveId)) delete project.scoutTypeWaves[key];
        if (!Object.keys(project.scoutTypeWaves).length) delete project.scoutTypeWaves;
    }
    if (project.native?.blocks) {
        const dropBlockIds = new Set<string>(plan.orphanedBlockIds);
        for (const wave of plan.deletedWaves) {
            dropBlockIds.add(wave.settings);
            for (const member of wave.members ?? []) dropBlockIds.add(member);
        }
        // Keep only blocks still referenced or non-orphaned.
        const stillReferenced = new Set<string>();
        const waveCarriersLeft = new Set((project.waves ?? []).flatMap(w => [w.settings, ...(w.members ?? [])]));
        for (const zone of project.zones) collectBlockRefs(zone.nativeFields, stillReferenced);
        collectBlockRefs(project.native.levelFields, stillReferenced);
        collectBlockRefs(project.native.layouts, stillReferenced);
        collectBlockRefs(project.native.dimensions, stillReferenced);
        project.native.blocks = project.native.blocks.filter(
            block => !dropBlockIds.has(block.id) || stillReferenced.has(block.id) || waveCarriersLeft.has(block.id)
        );
    }
    if (project.roomLinks && roomsToRemove.size) {
        project.roomLinks = project.roomLinks.filter(link => !roomsToRemove.has(link.a.roomId) && !roomsToRemove.has(link.b.roomId));
        if (!project.roomLinks.length) delete project.roomLinks;
    }
    if (project.scanCoverage && (roomsToRemove.size || deletedItemIds.size)) {
        project.scanCoverage = project.scanCoverage
            .map(entry => ({
                ...entry,
                rows: entry.rows.flatMap(row => {
                    if (row.position && roomsToRemove.has(row.position.roomId)) return [];
                    const next = {...row};
                    if (next.route) {
                        const pts = next.route.points.filter(p => !roomsToRemove.has(p.roomId));
                        if (pts.length >= 2) next.route = {...next.route, points: pts};
                        else delete next.route;
                    }
                    if (next.requiredItems) {
                        const items = next.requiredItems.filter(id => !deletedItemIds.has(id));
                        if (items.length) next.requiredItems = items;
                        else delete next.requiredItems;
                    }
                    return [next];
                })
            }))
            .filter(entry => entry.rows.length);
        if (!project.scanCoverage.length) delete project.scanCoverage;
    }
    const validRuleIds = new Set([...mapItemRules(project).map(r => r.id), ...mapEnemyRules(project).map(r => r.id)]);
    if (project.randomRuleAttached) {
        for (const id of Object.keys(project.randomRuleAttached)) if (!validRuleIds.has(id)) delete project.randomRuleAttached[id];
        if (!Object.keys(project.randomRuleAttached).length) delete project.randomRuleAttached;
    }
    if (project.randomRuleCount) {
        for (const id of Object.keys(project.randomRuleCount)) if (!validRuleIds.has(id)) delete project.randomRuleCount[id];
        if (!Object.keys(project.randomRuleCount).length) delete project.randomRuleCount;
    }
    void containsNativeNumber;
}

/** 这几间房现在不再因为波次出怪位置而硬性拒绝删除；改为在删除时自动级联清理或改回默认位置。 */
export function roomDeleteRefusal(_project: MapProject, _roomIds: readonly string[]): string | null {
    return null;
}
/** 删一件东西的统一做法（命令与界面共用）：先按 `replaceWith` 改引用，再执行 `remove`，卸下因此没了宿主的挂载。 */
export function removeMapObject(
    project: MapProject,
    selection: {type: string; id: string},
    extraIds: readonly string[],
    replaceWith: string | undefined,
    remove: () => void
): void {
    replaceDeletedReferences(project, selection, extraIds, replaceWith);
    removeWithMountedHosts(project, remove);
}
/** 删除一件东西（连同 `extraIds` 里一起删的）的影响清单。删房间时 `extraIds` 里的房间一并按房间算：里面的内容、
 *  后继房间的连接、传送范围合成一行各一条。`replaceWith` 见 `objectReferenceImpact`。 */
export function objectDeleteImpact(
    project: MapProject,
    selection: {type: string; id: string},
    extraIds: readonly string[] = [],
    replaceWith?: string
): ImpactLine[] {
    const rows: ImpactLine[] = [];
    if (selection.type === 'room' && !project.rooms.some(row => row.id === selection.id)) return [];
    const ids = deletedIds(project, selection, extraIds);
    if (selection.type === 'room') {
        const rooms = new Set(project.rooms.filter(row => ids.has(row.id)).map(row => row.id)),
            children = roomChildren(project, rooms);
        if (children.length) rows.push(impactLine('mapAdd.deleteRoomContents', {count: children.length}));
        const connections = project.rooms.filter(row => !rooms.has(row.id) && rooms.has(row.connection?.fromRoomId ?? '')).length;
        if (connections) rows.push(impactLine('mapAdd.deleteRoomConnections', {count: connections}));
        rows.push(...teleportAreaImpact(project, rooms));
        const zones = new Set(extraIds.filter(id => project.zones.some(z => z.id === id)));
        const cascade = analyzeSpawnWaveCascade(project, zones, rooms, ids);
        if (cascade.deletedWaves.length)
            rows.push(impactLine('mapAdd.deleteZoneWaves', {count: cascade.deletedWaves.length, names: cascade.deletedWaves.map(w => w.name).join('、')}));
        if (cascade.defaultedWaves.length)
            rows.push(impactLine('mapAdd.resetZoneWaves', {count: cascade.defaultedWaves.length, names: cascade.defaultedWaves.map(w => w.name).join('、')}));
    }
    const appearances = (project.interactionPoints ?? []).filter(row => row.appearance && ids.has(row.appearance.placedModelId) && !ids.has(row.id));
    if (appearances.length) rows.push(impactLine('mapAdd.deleteAppearances', {count: appearances.length}));
    return [...rows, ...objectReferenceImpact(project, ids, replaceWith)];
}

/** 引用了这些对象的地方逐条列给作者：挂在它们身上的行为（随删除卸下），以及哪一关、哪份行为的哪张卡、哪处挂载填的空还指着它们
 *  （留着标红，重选即修复，不静默改指）。给了 `replaceWith`（同类对象的 id）就合成一行「这些引用改到它上面」。 */
export function objectReferenceImpact(project: MapProject, ids: ReadonlySet<string>, replaceWith?: string): ImpactLine[] {
    const owned = mapFeatureMountIds(project),
        hosts = new Set(project.levelObjects.filter(row => ids.has(row.target)).map(row => row.id)),
        mounts = project.mounts.filter(row => hosts.has(row.host) && !owned.has(row.id)),
        level = project.name;
    const cards = cardReferences(project, document =>
        mapObjectReferenceLiterals(document)
            .filter(literal => objectReferenced(literal.value, project.id, ids))
            .map(literal => literal.node)
    );
    const inputs = project.mounts
        .filter(row => objectReferenced(row.inputs, project.id, ids))
        .map(row => {
            const document = mountDefinition(project, row.behavior)?.document;
            return impactLine('mapAdd.deleteInputReference', {
                level,
                behavior: document ? behaviorDisplayName(document) : row.behavior,
                host: project.levelObjects.find(object => object.id === row.host)?.name ?? row.host
            });
        });
    if (replaceWith !== undefined) {
        const from = [...ids].filter(id => objectReferenceImpact(project, new Set([id])).length);
        if (from.length !== 1) throw Error(t('authoringMessages.mapObjectReferences.replaceNothing'));
        const target = replacementChoices(project, from[0]).find(row => row.value === replaceWith);
        if (!target) throw Error(t('authoringMessages.mapObjectReferences.replaceMismatch'));
        const count = mounts.length + cards.reduce((sum, row) => sum + row.count, 0) + inputs.length;
        return [impactLine('mapAdd.deleteReplaceReferences', {count, name: target.label})];
    }
    return [...(mounts.length ? [impactLine('mapAdd.deleteMounts', {count: mounts.length})] : []), ...cardReferenceLines(project, cards), ...inputs];
}

/** 本关每份行为里 `nodes` 挑出的卡：哪份行为、哪张卡；同名的几处合在一起记处数。 */
function cardReferences(project: MapProject, nodes: (document: GraphDocument) => readonly string[]): {behavior: string; card: string; count: number}[] {
    const counts = new Map<string, {behavior: string; card: string; count: number}>();
    for (const {document} of project.behaviors?.definitions ?? [])
        for (const node of new Set(nodes(document))) {
            const behavior = behaviorDisplayName(document),
                card = referenceCardName(document, node),
                key = JSON.stringify([behavior, card]);
            const row = counts.get(key) ?? {behavior, card, count: 0};
            row.count++;
            counts.set(key, row);
        }
    return [...counts.values()];
}
/** 每处一行：哪一关、哪份行为、哪张卡（同名几处一行写处数）。 */
function cardReferenceLines(project: MapProject, rows: readonly {behavior: string; card: string; count: number}[]): ImpactLine[] {
    return rows.map(({behavior, card, count}) =>
        count > 1
            ? impactLine('mapAdd.deleteCardReferences', {level: project.name, behavior, card, count})
            : impactLine('mapAdd.deleteCardReference', {level: project.name, behavior, card})
    );
}
const holds = (value: unknown, id: string): boolean =>
    value === id ||
    (Array.isArray(value) ? value.some(row => holds(row, id)) : !!value && typeof value === 'object' && Object.values(value).some(row => holds(row, id)));
/** 删这些房间会一起删掉的传送范围，以及选了它们的卡（标红，重选即修复）。 */
function teleportAreaImpact(project: MapProject, roomIds: ReadonlySet<string>): ImpactLine[] {
    const areas = (project.teleportAreas ?? []).filter(area => roomIds.has(area.roomId));
    if (!areas.length) return [];
    const resources = areas.map(area => teleportAreaResourceId(project.id, area.id));
    return [
        impactLine('mapAdd.deleteTeleportAreas', {names: areas.map(area => area.name).join('、')}),
        ...cardReferenceLines(
            project,
            cardReferences(project, document =>
                document.graph.nodes.filter(node => resources.some(id => holds(node.parameters, id) || holds(node.inputs, id))).map(node => node.id)
            )
        )
    ];
}

/** 一次删除拿走的东西里被引用的那一件：只有一件被引用时，才能把引用一次换到另一个同类对象上。 */
export function replaceableDeleted(project: MapProject, selection: {type: string; id: string}, extraIds: readonly string[] = []): string | null {
    const referenced = [...deletedIds(project, selection, extraIds)].filter(id => objectReferenceImpact(project, new Set([id])).length);
    return referenced.length === 1 ? referenced[0] : null;
}
const choiceLabel = (row: MapObjectChoice): string => [row.zone, row.name].filter(Boolean).join(' · ');
/** 引用里这个对象的类别：对象还在就读地图对象表，已经删了就读具名对象或引用本身。 */
function referencedCategory(project: MapProject, id: string): MapObjectCategory | null {
    const live = mapObjectChoices(project).find(row => row.objectId === id);
    if (live) return live.category;
    const object = project.levelObjects.find(row => row.target === id);
    if (object && (mapObjectCategories as readonly string[]).includes(object.category)) return object.category as MapObjectCategory;
    for (const {document} of project.behaviors?.definitions ?? [])
        for (const literal of mapObjectReferenceLiterals(document)) {
            const reference = parseMapObjectReference(literal.value);
            if (reference?.levelId === project.id && reference.objectId === id) return reference.category;
        }
    for (const mount of project.mounts) {
        let found: MapObjectCategory | null = null;
        const visit = (value: unknown): void => {
            const reference = parseMapObjectReference(value);
            if (reference) {
                if (reference.levelId === project.id && reference.objectId === id) found = reference.category;
            } else if (value && typeof value === 'object') Object.values(value).forEach(visit);
        };
        visit(mount.inputs);
        if (found) return found;
    }
    return null;
}
/** 可以替换 `id` 的同类对象，带给作者看的名字（区域 · 名字）。 */
export function replacementChoices(project: MapProject, id: string): {value: string; label: string}[] {
    const category = referencedCategory(project, id);
    return category
        ? mapObjectChoices(project)
              .filter(row => row.category === category && row.objectId !== id)
              .map(row => ({value: row.objectId, label: choiceLabel(row)}))
        : [];
}
/** 把指向 `fromId` 的引用一次改到同类对象 `toId` 上：卡的参数与输入、宿主、挂载填的空走既有的地址改写
 *  （`rewriteIdentities`，名字跟着新对象）；挂在 `fromId` 上的行为挂到 `toId` 上。机关持有的挂载不动（格子标红，重选即修复）。 */
export function replaceObjectReferences(project: MapProject, fromId: string, toId: string) {
    const category = referencedCategory(project, fromId),
        target = mapObjectChoices(project).find(row => row.objectId === toId);
    if (!category || !target || target.category !== category || toId === fromId) throw Error(t('authoringMessages.mapObjectReferences.replaceMismatch'));
    const ids = identityChanges(new Map([[fromId, toId]])),
        names = new Map([[toId, parseMapObjectReference(target.address)?.name ?? choiceLabel(target)]]);
    for (const {document} of project.behaviors?.definitions ?? []) {
        document.graph.nodes = rewriteIdentities(document.graph.nodes, ids, {names});
        if (document.layout.host) document.layout.host = rewriteIdentities(document.layout.host, ids, {names});
    }
    for (const mount of project.mounts) if (mount.inputs) mount.inputs = rewriteIdentities(mount.inputs, ids, {names});
    const owned = mapFeatureMountIds(project),
        hosts = new Set(project.levelObjects.filter(row => row.target === fromId).map(row => row.id)),
        moving = project.mounts.filter(row => hosts.has(row.host) && !owned.has(row.id));
    const spec = mapObjectChoiceSpec(target);
    if (moving.length) {
        const host = ensureLevelObject(project, spec).id;
        for (const mount of moving) mount.host = host;
    }
    return spec;
}
