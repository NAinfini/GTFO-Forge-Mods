/** 任务对象的身份来自现有目标和区域；点位不创建新任务或原生对象。 */
import type {MapFixedItem, MapFixedTaskObject, MapProject, MapRoom, NativeBlock} from './map-types.ts';
import {levelLayerData, zoneLayer} from './map-objective-layers.ts';
import {objectiveReference} from './map-native-objective-context.ts';
import {isRecord} from '../json.ts';
import {generatorAuthorKey} from '../map-object-address.ts';
import type {FixedItemProject, FixedPlacementProblem} from './map-fixed-placement.ts';
import {objectiveKey, planObjectives} from './map-objective-zones.ts';

/** 带放入槽、能用「只收这几件物品」的定点物件：原版里只有发电机的电池槽。游戏侧同一张表是 `FixedItem.HasReceptacle`。 */
export function fixedItemHasReceptacle(item: {kind: string}): boolean {
    return item.kind === 'generator';
}
export function isFixedTaskObject<T extends {kind: string}>(item: T): item is Extract<T, {kind: MapFixedTaskObject['kind']}> {
    return (
        item.kind === 'generator' ||
        item.kind === 'generator-cluster' ||
        item.kind === 'hsu' ||
        item.kind === 'uplink-terminal' ||
        item.kind === 'download-terminal' ||
        item.kind === 'terminal'
    );
}
/** 主目标为 0；链式目标按当前作者顺序从 1 起。工程保存稳定 chainId，导出才写原生序号。 */
export function fixedTaskObjective(
    project: Pick<MapProject, 'native'>,
    role: {layer: 0 | 1 | 2; chainId?: string}
): {reference: NativeBlock; fields: NativeBlock; chainIndex: number} | null {
    if (!project.native || ![0, 1, 2].includes(role.layer)) return null;
    const layer = levelLayerData(project, role.layer);
    if (!layer || (role.layer !== 0 && project.native.levelFields[role.layer === 1 ? 'SecondaryLayerEnabled' : 'ThirdLayerEnabled'] !== true)) return null;
    const chain = Array.isArray(layer.ChainedObjectiveData) ? layer.ChainedObjectiveData : [];
    const chainIndex = role.chainId === undefined ? 0 : chain.findIndex(row => isRecord(row) && row.authorId === role.chainId) + 1;
    if (role.chainId !== undefined && chainIndex === 0) return null;
    let reference: NativeBlock | undefined;
    try {
        reference = objectiveReference(project.native.levelFields, role);
    } catch {
        return null;
    }
    const ref = reference?.DataBlockId;
    const block = isRecord(ref) && ref.$ref === 'block' ? project.native.blocks.find(row => row.id === ref.id && row.type === 'WardenObjective') : undefined;
    return reference && block ? {reference, fields: block.fields, chainIndex} : null;
}
export function fixedTaskRoleKey(item: MapFixedTaskObject): string {
    const role = item.role;
    if (item.kind === 'terminal') return `${item.kind}/zone/${item.role.zoneId}/${item.role.placementId}`;
    if (item.kind === 'generator' && 'scope' in role && role.scope === 'door') return `${item.kind}/door/${role.doorId}`;
    if (item.kind === 'generator' && 'scope' in role && role.scope === 'zone') return `${item.kind}/zone/${role.zoneId}/${role.placementId}`;
    if (!('layer' in role)) return '';
    return `${item.kind}/${role.layer}/${role.chainId === undefined ? 'main' : `chain:${role.chainId}`}/${'index' in role ? role.index : 0}/${'endpoint' in role ? role.endpoint : 'source'}`;
}
/** Type 7 的供电容量：区域原生摆放行与本目标的定点设备共用这个投影。
 * 区域角色只是移动原生摆放行，不再加一台；其它目标、坏角色与重复认领不算容量。 */
export function powerCellGeneratorCount(project: FixedItemProject, context: {layer: 0 | 1 | 2; chainId?: string}): number {
    if (fixedTaskObjective(project, context)?.fields.Type !== 7) return 0;
    const layout = project.native?.layouts.find(row => row.layer === context.layer && !row.dimensionId);
    const count = project.zones
        .filter(zone => zone.layoutId === layout?.id)
        .reduce((sum, zone) => sum + rows(zone.nativeFields.PowerGeneratorPlacements).length, 0);
    const roles = new Set<string>();
    for (const room of project.rooms)
        for (const item of room.fixedItems ?? []) {
            if (item.kind !== 'generator' || item.role.scope !== 'objective' || item.role.layer !== context.layer || item.role.chainId !== context.chainId)
                continue;
            if (fixedTaskObjectProblems(project, item, '', room).some(problem => problem.severity !== 'warning')) continue;
            roles.add(fixedTaskRoleKey(item));
        }
    return count + roles.size;
}
const zoneRef = (value: unknown): string | null => (isRecord(value) && value.$ref === 'zone' && typeof value.id === 'string' ? value.id : null);
const rows = (value: unknown): NativeBlock[] => (Array.isArray(value) ? value.filter(isRecord).map(row => row as NativeBlock) : []);

/** GatherTerminal cycles the placement groups; SpawnCount is independent of RequiredCount. */
export function downloadTerminalGroup(reference: NativeBlock, index: number): number {
    const groups = reference.ZonePlacementDatas;
    return Array.isArray(groups) && groups.length ? index % groups.length : 0;
}

/** 机组的候选组放电池；设备区域始终读共用的角色投影。 */
export function generatorClusterZones(project: FixedItemProject, role: {layer: 0 | 1 | 2; chainId?: string}): string[] {
    return (
        planObjectives(project as MapProject)
            .find(objective => objective.key === objectiveKey(role))
            ?.zones.filter(zone => zone.role === 'device')
            .map(zone => zone.zoneId) ?? []
    );
}

/** 固定点选中一个原有候选区域，让原生生成先在那个区域安排对象。失败时调用方恢复原数组。 */
export function pinFixedTaskObjectZone(project: FixedItemProject, item: MapFixedItem & MapFixedTaskObject, room: MapRoom): () => void {
    if (!isRecord(item.role) || !('layer' in item.role)) return () => {};
    const objective = fixedTaskObjective(project, item.role);
    if (!objective) return () => {};
    if (item.kind === 'generator-cluster') {
        // 机组摆在哪个区域，这一层的机组就出在那个区域：那个区域记一个，同层其它区域清零。
        const layer = item.role.layer;
        if (objective.fields.Type !== 9 || zoneLayer(project, room.zoneId) !== layer) return () => {};
        const zones = project.zones.filter(zone => zoneLayer(project, zone.id) === layer),
            old = zones.map(zone => zone.nativeFields.GeneratorClustersInZone);
        for (const zone of zones)
            zone.nativeFields.GeneratorClustersInZone = zone.id === room.zoneId ? Math.max(1, Number(zone.nativeFields.GeneratorClustersInZone) || 0) : 0;
        return () =>
            zones.forEach((zone, index) => {
                if (old[index] === undefined) delete zone.nativeFields.GeneratorClustersInZone;
                else zone.nativeFields.GeneratorClustersInZone = old[index];
            });
    }
    if (item.kind === 'generator' && objective.fields.Type === 9) return () => {};
    const group =
        item.kind === 'download-terminal'
            ? downloadTerminalGroup(objective.reference, item.role.index)
            : item.kind === 'hsu'
              ? 0
              : 'index' in item.role
                ? item.role.index
                : 0;
    const groups = objective.reference.ZonePlacementDatas;
    if (!Array.isArray(groups) || !Array.isArray(groups[group])) return () => {};
    const old = groups[group],
        chosen = rows(old).filter(row => zoneRef(row.LocalIndex) === room.zoneId);
    if (!chosen.length) return () => {};
    groups[group] = chosen;
    return () => {
        groups[group] = old;
    };
}

/** 阻断错误与提醒共用数据 API。扫描提醒不阻断导出，错误才阻断。 */
export function fixedTaskObjectProblems(
    project: FixedItemProject,
    item: MapFixedItem & MapFixedTaskObject,
    path: string,
    room?: MapRoom
): FixedPlacementProblem[] {
    const result: FixedPlacementProblem[] = [],
        at = (field: string) => (path ? `${path}.${field}` : field);
    const fail = (code: string) => result.push({code, path: at('role'), params: {}});
    const owner = room ?? project.rooms.find(row => row.fixedItems?.some(candidate => candidate.id === item.id));
    if (!isRecord(item.role)) {
        fail('fixed_object_role');
        return result;
    }
    const role = item.role;
    let allowedZones: string[] | null = null,
        scan = false,
        dimensionMatches = true;
    const known = (keys: string[]) => Object.keys(role).every(key => keys.includes(key));
    if (item.kind === 'terminal') {
        const role = item.role;
        if (!known(['scope', 'zoneId', 'placementId']) || role.scope !== 'zone' || typeof role.zoneId !== 'string' || typeof role.placementId !== 'string') {
            fail('fixed_object_role');
            return result;
        }
        const zone = project.zones.find(row => row.id === role.zoneId),
            placements = rows(zone?.nativeFields.TerminalPlacements);
        if (!zone || !placements.some(row => row.authorId === role.placementId)) fail('fixed_object_role_missing');
        else if (placements.filter(row => row.authorId === role.placementId).length !== 1 || rows(zone.nativeFields.SpecificTerminalSpawnDatas).length)
            fail('fixed_object_terminal_ambiguous');
        else if (zone.nativeFields.ForbidTerminalsInZone === true) fail('fixed_object_room_zone');
        else allowedZones = [zone.id];
    } else if (item.kind === 'generator' && 'scope' in role && role.scope !== 'objective') {
        if (role.scope === 'door') {
            if (!known(['scope', 'doorId']) || typeof role.doorId !== 'string') {
                fail('fixed_object_role');
                return result;
            }
            const door = project.doors.find(row => row.id === role.doorId);
            const zone = project.zones.find(row => row.entryDoorId === role.doorId);
            if (!door?.power || !zone?.parentZoneId) fail('fixed_object_role_missing');
            else allowedZones = [zone.parentZoneId];
        } else if (role.scope === 'zone') {
            if (
                !known(['scope', 'zoneId', 'placementId']) ||
                typeof role.zoneId !== 'string' ||
                (role.placementId !== undefined && typeof role.placementId !== 'string')
            ) {
                fail('fixed_object_role');
                return result;
            }
            const zone = project.zones.find(row => row.id === role.zoneId),
                raw = zone?.nativeFields.PowerGeneratorPlacements,
                placements = rows(raw);
            if (!zone) fail('fixed_object_role_missing');
            else if (
                raw !== undefined &&
                (!Array.isArray(raw) || raw.some(row => !isRecord(row) || (row.authorId !== undefined && typeof row.authorId !== 'string')))
            )
                fail('fixed_object_role');
            else if (typeof role.placementId !== 'string' || !role.placementId.startsWith('author:') || generatorAuthorKey(role.placementId) === null)
                fail('fixed_object_generator_identity_missing');
            else if (!placements.some(row => row.authorId === role.placementId)) fail('fixed_object_role_missing');
            else if (placements.filter(row => row.authorId === role.placementId).length !== 1) fail('fixed_object_generator_ambiguous');
            else allowedZones = [zone.id];
        } else fail('fixed_object_role');
    } else if ('layer' in role) {
        const keys =
            item.kind === 'generator'
                ? ['scope', 'layer', 'chainId', 'index']
                : item.kind === 'generator-cluster'
                  ? ['layer']
                  : item.kind === 'hsu'
                    ? ['layer', 'chainId']
                    : item.kind === 'download-terminal'
                      ? ['layer', 'chainId', 'index']
                      : ['layer', 'chainId', 'index', 'endpoint'];
        if (
            !known(keys) ||
            !Number.isInteger(role.layer) ||
            ![0, 1, 2].includes(role.layer) ||
            (role.chainId !== undefined && typeof role.chainId !== 'string') ||
            (item.kind === 'generator' && (!('scope' in role) || role.scope !== 'objective')) ||
            (item.kind !== 'hsu' && item.kind !== 'generator-cluster' && (!('index' in role) || !Number.isSafeInteger(role.index) || role.index < 0)) ||
            (item.kind === 'uplink-terminal' && (!('endpoint' in role) || !['source', 'receiver'].includes(role.endpoint)))
        ) {
            fail('fixed_object_role');
            return result;
        }
        const objective = fixedTaskObjective(project, role),
            type = objective?.fields.Type;
        let count = 0,
            group = 0,
            endpointValid = true;
        if (item.kind === 'generator' && type === 7) {
            count = Number(objective!.fields.PowerCellsToDistribute);
            group = 'index' in role ? role.index : 0;
        } else if (item.kind === 'generator' && type === 9) {
            count = Number(objective!.fields.CentralPowerGenClustser_NumberOfGenerators);
            scan = true;
        } else if (item.kind === 'generator-cluster' && type === 9) {
            count = 1;
        } else if (item.kind === 'hsu' && type === 0) {
            count = 1;
            scan = true;
        } else if (item.kind === 'download-terminal' && type === 12) {
            count = Number(objective!.fields.GatherTerminal_SpawnCount);
            group = downloadTerminalGroup(objective!.reference, item.role.index);
        } else if (item.kind === 'uplink-terminal' && (type === 8 || type === 13)) {
            count = Number(objective!.fields.Uplink_NumberOfTerminals);
            group = 'index' in role ? role.index : 0;
            scan = true;
            endpointValid = 'endpoint' in role && ['source', 'receiver'].includes(role.endpoint) && !(role.endpoint === 'receiver' && type !== 13);
        }
        const index = 'index' in role ? role.index : 0;
        if (!objective || !endpointValid || !Number.isSafeInteger(count) || count <= 0 || !Number.isSafeInteger(index) || index < 0 || index >= count)
            fail('fixed_object_role_missing');
        else {
            const cluster = (item.kind === 'generator' || item.kind === 'generator-cluster') && type === 9;
            const groups = objective.reference.ZonePlacementDatas;
            const placements = rows(Array.isArray(groups) ? groups[group] : undefined);
            allowedZones = cluster
                ? generatorClusterZones(project, role)
                : placements.map(row => zoneRef(row.LocalIndex)).filter((id): id is string => id !== null);
            if (item.kind !== 'generator-cluster' && new Set(allowedZones).size !== 1) fail('fixed_object_zone_choice');
            if (owner && !cluster && allowedZones.includes(owner.zoneId)) {
                const zone = project.zones.find(zone => zone.id === owner.zoneId),
                    layout = project.native?.layouts.find(layout => layout.id === zone?.layoutId);
                const dimension = layout?.dimensionId ? project.native?.dimensions.find(value => value.id === layout.dimensionId)?.index : 0;
                dimensionMatches = placements.some(row => zoneRef(row.LocalIndex) === owner.zoneId && (row.DimensionIndex ?? 0) === dimension);
                if (item.kind === 'uplink-terminal' && item.role.endpoint === 'receiver' && dimensionMatches) {
                    // The original linker claims an unused ordinary terminal in the source's zone.
                    // Moving a receiver cannot create that missing native object.
                    const sources = Array.isArray(groups)
                        ? groups
                              .slice(0, count)
                              .filter(group => rows(group).some(row => zoneRef(row.LocalIndex) === owner.zoneId && (row.DimensionIndex ?? 0) === dimension))
                              .length
                        : 0;
                    if (rows(zone?.nativeFields.TerminalPlacements).length < sources * 2)
                        result.push({code: 'fixed_object_receiver_missing', path: at('role'), params: {count: sources * 2}});
                }
            }
        }
    } else fail('fixed_object_role');
    // An unresolved role has no assigned zone to compare. Repair its identity first;
    // a correctly resolved role reports at most one genuine room-membership failure.
    if (
        owner &&
        allowedZones?.length &&
        (!allowedZones.includes(owner.zoneId) ||
            !dimensionMatches ||
            ('layer' in role && zoneLayer(project, owner.zoneId) !== role.layer) ||
            ((item.kind === 'uplink-terminal' || item.kind === 'download-terminal') &&
                project.zones.find(zone => zone.id === owner.zoneId)?.nativeFields.ForbidTerminalsInZone === true))
    )
        fail('fixed_object_room_zone');
    const key = fixedTaskRoleKey(item);
    if (
        allowedZones !== null &&
        project.rooms.some(row =>
            row.fixedItems?.some(candidate => candidate.id !== item.id && isFixedTaskObject(candidate) && fixedTaskRoleKey(candidate) === key)
        )
    )
        fail('fixed_object_role_duplicate');
    if (item.amount !== 0) fail('fixed_item_amount');
    if (scan && !result.length) result.push({code: 'fixed_object_scan_position', path: at('role'), params: {}, severity: 'warning'});
    return result;
}
