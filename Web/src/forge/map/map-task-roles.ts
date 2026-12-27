/** 任务设备（发电机、HSU、上行与下载终端）能占的角色：从这一关已有的目标、门和区域里列出来，不新建任务。
 *  每个角色带它要放进的区域（原生生成只会在那里安排它），作者在别的区域的房间里放会被拒绝，所以界面先说清楚。 */
import {isRecord, errorMessage} from '../json.ts';
import {fixedTaskObjective, fixedTaskRoleKey, generatorClusterZones, downloadTerminalGroup, isFixedTaskObject} from './map-fixed-task-objects.ts';
import {levelLayerData, zoneLayer} from './map-objective-layers.ts';
import {nativeObjects} from './map-native-values.ts';
import type {MapFixedTaskObject, MapProject} from './map-types.ts';
import {zoneTitle} from './map-zone-alias.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {objectiveTypeLabelKey} from './map-objective-zones.ts';

export type TaskDeviceKind = MapFixedTaskObject['kind'];
export const taskDeviceKinds: readonly TaskDeviceKind[] = ['generator', 'generator-cluster', 'hsu', 'uplink-terminal', 'download-terminal'];

export interface TaskRole {
    key: string;
    choice: MapFixedTaskObject;
    /** 属于哪一个任务（或哪扇门、哪个区域）：对话框按它分组。 */
    group: string;
    title: string;
    /** 原生生成会把它放进的区域；空表表示这一关里还没有唯一的区域（不能定点）。 */
    zoneIds: string[];
    /** 已经有点位时它在哪个房间（再放一次是移动它）。 */
    placedRoomId: string | null;
    /** 任务扫描与指引路径留在游戏生成的位置（中央发电机组、HSU、上行终端）：界面要提醒。 */
    scan: boolean;
    /** 自由发电机在作者选好落点后创建自己的原生摆放行。 */
    createPlacement?: boolean;
}

const zoneRef = (value: unknown): string | null => (isRecord(value) && value.$ref === 'zone' && typeof value.id === 'string' ? value.id : null);
const layerName = (layer: 0 | 1 | 2) =>
    t((['mapOutline.objectiveLayerMain', 'mapOutline.objectiveLayerSecondary', 'mapOutline.objectiveLayerOverload'] as const)[layer]);

/** 这一关里某种任务设备能占的全部角色。 */
export function taskRoles(project: MapProject, kind: TaskDeviceKind): TaskRole[] {
    const placed = new Map(
        project.rooms.flatMap(room => (room.fixedItems ?? []).flatMap(item => (isFixedTaskObject(item) ? [[fixedTaskRoleKey(item), room.id] as const] : [])))
    );
    const roles: TaskRole[] = [];
    const push = (choice: MapFixedTaskObject, group: string, title: string, zoneIds: string[], scan = false) => {
        const key = fixedTaskRoleKey(choice);
        roles.push({key, choice, group, title, zoneIds: [...new Set(zoneIds)], placedRoomId: placed.get(key) ?? null, scan});
    };
    if (kind === 'terminal')
        for (const zone of project.zones) {
            nativeObjects(zone.nativeFields.TerminalPlacements).forEach((entry, index) => {
                if (typeof entry.authorId === 'string')
                    push(
                        {kind: 'terminal', role: {scope: 'zone', zoneId: zone.id, placementId: entry.authorId}},
                        t('mapShell.place.groupZones'),
                        t('mapShell.terminal.terminalIn', {zone: zoneTitle(project, zone.id), n: index + 1}),
                        [zone.id]
                    );
            });
        }
    for (const layer of [0, 1, 2] as const) {
        const data = levelLayerData(project, layer);
        if (!data) continue;
        const chains = [
            undefined,
            ...nativeObjects(data.ChainedObjectiveData)
                .map(row => (typeof row?.authorId === 'string' ? row.authorId : null))
                .filter((id): id is string => !!id)
        ];
        chains.forEach((chainId, chainIndex) => {
            const objective = fixedTaskObjective(project, {layer, ...(chainId === undefined ? {} : {chainId})});
            if (!objective) return;
            const type = Number(objective.fields.Type),
                typeKey = objectiveTypeLabelKey(type);
            const group = [
                layerName(layer),
                chainId === undefined ? t('mapShell.place.mainObjective') : t('mapShell.place.chainObjective', {n: chainIndex}),
                typeKey ? t(typeKey) : ''
            ]
                .filter(Boolean)
                .join(' · ');
            const zonesIn = (index: number) => {
                const groups = objective.reference.ZonePlacementDatas;
                return Array.isArray(groups)
                    ? nativeObjects(groups[index])
                          .map(row => zoneRef(row?.LocalIndex))
                          .filter((id): id is string => id !== null)
                    : [];
            };
            const role = {layer, ...(chainId === undefined ? {} : {chainId})};
            if (kind === 'generator' && type === 7) {
                const count = Number(objective.fields.PowerCellsToDistribute) || 0;
                for (let index = 0; index < count; index++)
                    push(
                        {kind: 'generator', role: {scope: 'objective', ...role, index}},
                        group,
                        t('mapShell.place.roleGenerator', {n: index + 1}),
                        zonesIn(index)
                    );
            } else if (kind === 'generator' && type === 9) {
                const count = Number(objective.fields.CentralPowerGenClustser_NumberOfGenerators) || 0;
                for (let index = 0; index < count; index++)
                    push(
                        {kind: 'generator', role: {scope: 'objective', ...role, index}},
                        group,
                        t('mapShell.place.roleClusterGenerator', {n: index + 1}),
                        generatorClusterZones(project, role),
                        true
                    );
            } else if (kind === 'generator-cluster' && type === 9 && chainId === undefined) {
                // 机组可以摆进这一层的任何区域；摆下后那个区域就是机组的区域。
                push(
                    {kind: 'generator-cluster', role: {layer}},
                    group,
                    t('mapShell.place.roleCluster'),
                    project.zones.filter(zone => zoneLayer(project, zone.id) === layer).map(zone => zone.id)
                );
            } else if (kind === 'hsu' && type === 0) {
                push({kind: 'hsu', role}, group, t('mapShell.place.roleHsu'), zonesIn(0), true);
            } else if (kind === 'download-terminal' && type === 12) {
                const count = Number(objective.fields.GatherTerminal_SpawnCount) || 0;
                for (let index = 0; index < count; index++)
                    push(
                        {kind: 'download-terminal', role: {...role, index}},
                        group,
                        t('mapShell.place.roleDownload', {n: index + 1}),
                        zonesIn(downloadTerminalGroup(objective.reference, index))
                    );
            } else if (kind === 'uplink-terminal' && (type === 8 || type === 13)) {
                const count = Number(objective.fields.Uplink_NumberOfTerminals) || 0;
                for (let index = 0; index < count; index++) {
                    push(
                        {kind: 'uplink-terminal', role: {...role, index, endpoint: 'source'}},
                        group,
                        t(type === 13 ? 'mapShell.place.roleUplinkSource' : 'mapShell.place.roleUplink', {n: index + 1}),
                        zonesIn(index),
                        true
                    );
                    if (type === 13)
                        push(
                            {kind: 'uplink-terminal', role: {...role, index, endpoint: 'receiver'}},
                            group,
                            t('mapShell.place.roleUplinkReceiver', {n: index + 1}),
                            zonesIn(index),
                            true
                        );
                }
            }
        });
    }
    if (kind === 'generator') {
        for (const door of project.doors) {
            const zone = project.zones.find(row => row.entryDoorId === door.id);
            if (!door.power || !zone?.parentZoneId) continue;
            push(
                {kind: 'generator', role: {scope: 'door', doorId: door.id}},
                t('mapShell.place.groupDoors'),
                t('mapShell.place.roleDoorGenerator', {door: door.name || zoneTitle(project, zone.id)}),
                [zone.parentZoneId]
            );
        }
        for (const zone of project.zones) {
            nativeObjects(zone.nativeFields.PowerGeneratorPlacements).forEach((entry, index) => {
                if (typeof entry.authorId !== 'string') return;
                push(
                    {kind: 'generator', role: {scope: 'zone', zoneId: zone.id, placementId: entry.authorId}},
                    t('mapShell.place.groupZones'),
                    t('mapPlacement.generatorRole', {zone: zoneTitle(project, zone.id), n: index + 1}),
                    [zone.id]
                );
            });
        }
    }
    return roles;
}

/** 在某个房间放这种设备时能选的全部角色：发电机还可以不属于任何目标，带一行自己的区域摆放（放在哪个房间就属于那间房的区域）。 */
export function taskRolesAt(project: MapProject, kind: TaskDeviceKind, roomId: string): TaskRole[] {
    const room = project.rooms.find(row => row.id === roomId);
    return [
        ...taskRoles(project, kind),
        ...(kind === 'generator' && room
            ? [
                  {
                      key: 'generator/new-zone/' + room.zoneId,
                      choice: {kind: 'generator', role: {scope: 'zone', zoneId: room.zoneId, placementId: ''}} as MapFixedTaskObject,
                      group: t('mapNativePlacementUi.generatorIndependentGroup'),
                      title: t('mapNativePlacementUi.generatorIndependent'),
                      zoneIds: [room.zoneId],
                      placedRoomId: null,
                      scan: false,
                      createPlacement: true
                  }
              ]
            : [])
    ];
}

/** 这个角色能不能放进这个房间；不能时给一句玩家读得懂的原因。 */
export function roleRoomProblem(project: MapProject, role: TaskRole, roomId: string): string | null {
    const room = project.rooms.find(row => row.id === roomId);
    if (!room) return t('mapShell.place.roleNoRoom');
    if (role.createPlacement) return null;
    if (!role.zoneIds.length) return t('mapShell.place.roleNoZone');
    // 候选区域有几个时，放进其中一个区域的房间就把任务定在那个区域（`pinFixedTaskObjectZone`）。
    if (!role.zoneIds.includes(room.zoneId) || ('layer' in role.choice.role && zoneLayer(project, room.zoneId) !== role.choice.role.layer))
        return t('mapShell.place.roleWrongZone', {zones: roleZones(project, role)});
    if (
        (role.choice.kind === 'uplink-terminal' || role.choice.kind === 'download-terminal') &&
        project.zones.find(zone => zone.id === room.zoneId)?.nativeFields.ForbidTerminalsInZone === true
    )
        return t('mapShell.place.roleTerminalForbidden');
    return null;
}
export const roleZones = (project: MapProject, role: TaskRole): string => role.zoneIds.map(id => zoneTitle(project, id)).join('、');

/** 放置失败时 `placeFixedItem` 抛出的诊断代码，换成玩家的话（与导出检查同一份 `mapProject` 文案）。 */
export function placementErrorText(error: unknown): string {
    const text = errorMessage(error);
    const codes = text.split(',').map(code => code.trim());
    return codes.every(code => /^[a-z_]+$/.test(code)) ? codes.map(code => t('mapProject.' + code, {amount: '', door: ''})).join(' ') : text;
}

/** 一台已放下的任务设备说自己是哪一台（大纲、检查器抬头读它）；角色在这一关里已经不存在时返回 null。 */
export function taskObjectRole(project: MapProject, item: MapFixedTaskObject): TaskRole | null {
    const key = fixedTaskRoleKey(item);
    return taskRoles(project, item.kind).find(role => role.key === key) ?? null;
}
