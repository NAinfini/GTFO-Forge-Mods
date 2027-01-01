import type {MapProject} from './map-types.ts';
import {mapTriggerZoneLimits, triggerZoneIssues, triggerZonePackageRow, type MapTriggerZone, type TriggerZoneLevel} from './map-trigger-zone.ts';
import {createForgeEngineResource, runtimeResourceFileName, writeForgeEngineResource} from '../runtime-resources.ts';
import {assertForgeJson, isRecord, deepCopyForgeJson} from '../json.ts';
import type {JsonValue} from '../contracts.ts';
import {mapPluginFolder} from './map-plugin-folder.ts';
import {hashResourceContent} from '../resource-schema.ts';
import {t as authoringText} from '../../shared/i18n/i18n.ts';

/** 传送范围只有体积与位置；复用触发区的房间坐标转换，不登记触发区或另一套调度。 */
export type MapTeleportArea = Pick<MapTriggerZone, 'id' | 'name' | 'roomId' | 'shape' | 'size' | 'position' | 'rotation'> & {
    /** 可选落点：与范围同一房间的位置（游戏坐标，米）和朝向（Unity 度数，绕竖轴）。行为里选了范围又没接目的地时，玩家落在这里。 */
    landing?: {position: [number, number, number]; yaw: number};
};
export type TeleportAreaLevel = Omit<TriggerZoneLevel, 'project'> & {project: Pick<MapProject, 'teleportAreas'>};
export type TeleportAreaPickerLevel = Pick<TeleportAreaLevel, 'id' | 'project'> & Partial<Pick<TeleportAreaLevel, 'reference' | 'rooms'>>;
export const teleportAreaResourceId = (levelId: string, areaId: string) => 'teleport-area:' + levelId + ':' + areaId;
const volume = ({landing: _landing, ...area}: MapTeleportArea): MapTriggerZone => ({...area, who: 'player', blocksPlayers: false});

type NewTeleportArea = Pick<MapTeleportArea, 'name' | 'roomId'> & Partial<Omit<MapTeleportArea, 'name' | 'roomId'>>;
const areaId = () => 'teleport-area-' + (globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);

/** 编辑器与作者脚本共用的创建入口；校验成功后才写入工程。 */
export function createTeleportArea(project: MapProject, input: NewTeleportArea): MapTeleportArea {
    const area: MapTeleportArea = {
        shape: 'box',
        size: [4, 3, 4],
        position: [0, 1.5, 0],
        rotation: [0, 0, 0],
        ...deepCopyForgeJson(input),
        id: input.id ?? areaId()
    };
    validateTeleportAreas([...(project.teleportAreas ?? []), area], new Set(project.rooms.map(room => room.id)));
    (project.teleportAreas ??= []).push(area);
    return area;
}

/** 删掉 `remove` 选中的传送范围，返回删掉的那些。编辑器、作者脚本和删房间 / 区域共用；引用它们的卡照旧标红，重选即修复。 */
export function removeTeleportAreas(project: Pick<MapProject, 'teleportAreas'>, remove: (area: MapTeleportArea) => boolean): MapTeleportArea[] {
    const areas = project.teleportAreas ?? [],
        removed = areas.filter(remove),
        remaining = areas.filter(area => !removed.includes(area));
    if (remaining.length) project.teleportAreas = remaining;
    else delete project.teleportAreas;
    return removed;
}

export function validateTeleportAreas(value: unknown, roomIds?: ReadonlySet<string>): asserts value is MapTeleportArea[] {
    if (!Array.isArray(value)) throw Error(authoringText('authoringMessages.teleportAreas.list'));
    const names = new Set<string>();
    for (const area of value) {
        if (
            !isRecord(area) ||
            Object.keys(area).some(key => !['id', 'name', 'roomId', 'shape', 'size', 'position', 'rotation', 'landing'].includes(key)) ||
            typeof area.name !== 'string' ||
            !area.name.trim() ||
            names.has(area.name.trim()) ||
            (roomIds && !roomIds.has(String(area.roomId)))
        )
            throw Error(authoringText('authoringMessages.teleportAreas.roomAndName'));
        const landing = area.landing;
        if (
            landing !== undefined &&
            (!isRecord(landing) ||
                Object.keys(landing).some(key => key !== 'position' && key !== 'yaw') ||
                !Number.isFinite(landing.yaw) ||
                !Array.isArray(landing.position) ||
                landing.position.length !== 3 ||
                landing.position.some(value => !Number.isFinite(value) || Math.abs(value as number) > mapTriggerZoneLimits.maxPosition))
        )
            throw Error(authoringText('authoringMessages.teleportAreas.landing'));
        names.add(area.name.trim());
    }
    const problems = triggerZoneIssues({triggerZones: value.map(area => volume(area as MapTeleportArea))});
    if (problems.length) throw Error(authoringText('authoringMessages.teleportAreas.shape', {paths: problems.map(row => row.path).join(', ')}));
}

/** 选择器和导出调用同一函数，引用修订包含名称、体积与实际导出的房间定位和局部位姿。 */
async function mapTeleportAreaResources(level: TeleportAreaLevel) {
    const areas = level.project.teleportAreas ?? [];
    validateTeleportAreas(areas);
    return Promise.all(
        areas.map(async area => {
            const placed = triggerZonePackageRow({...level, project: {}}, volume(area));
            const geometry: Record<string, JsonValue> =
                area.shape === 'box'
                    ? {shape: 'box', extents: placed.size.map(size => size / 2)}
                    : area.shape === 'sphere'
                      ? {shape: 'sphere', radius: placed.size[0] / 2}
                      : area.shape === 'cylinder'
                        ? {shape: 'cylinder', radius: placed.size[0] / 2, height: placed.size[1]}
                        : {shape: 'capsule', radius: placed.size[0] / 2, height: placed.size[1]};
            const room: unknown = placed.room;
            assertForgeJson(room, 'teleport area room');
            // 落点与范围同一个房间换算，所以经同一个出口：只换位置与朝向。
            const spot =
                area.landing &&
                triggerZonePackageRow({...level, project: {}}, {...volume(area), position: area.landing.position, rotation: [0, area.landing.yaw, 0]});
            // ponytail: landing containment in the area is judged in game against the sampled landing, not here.
            const payload = {
                ...geometry,
                name: area.name,
                placement: {
                    level: level.reference,
                    room,
                    position: placed.position,
                    rotation: placed.rotation,
                    ...(spot ? {landing: {position: spot.position, rotation: spot.rotation}} : {})
                }
            };
            return createForgeEngineResource(teleportAreaResourceId(level.id, area.id), 'area_field', payload);
        })
    );
}

export async function collectTeleportAreaDocuments(levels: readonly TeleportAreaLevel[]): Promise<Record<string, string>> {
    const files: Record<string, string> = {},
        ids = new Set<string>();
    for (const level of levels)
        for (const resource of await mapTeleportAreaResources(level)) {
            if (ids.has(resource.reference.id)) throw Error(authoringText('authoringMessages.teleportAreas.duplicate'));
            ids.add(resource.reference.id);
            files[mapPluginFolder + '/' + runtimeResourceFileName(resource.reference)] = writeForgeEngineResource(resource);
        }
    return files;
}

/** 选择的是本关区域的 id。生成前的修订只记录作者数据；导出时按实际房间定位重新固化，不能把它直接写成运行资源。 */
export async function teleportAreaPickerSource(level: TeleportAreaPickerLevel) {
    if (level.reference && level.rooms)
        return {
            kind: 'area_field' as const,
            vanillaSource: null,
            entries: (await mapTeleportAreaResources({...level, reference: level.reference, rooms: level.rooms})).map(resource => ({
                ...resource.reference,
                name: resource.payload.name,
                nameZh: resource.payload.name
            }))
        };
    const areas = level.project.teleportAreas ?? [];
    validateTeleportAreas(areas);
    return {
        kind: 'area_field' as const,
        vanillaSource: null,
        entries: await Promise.all(
            areas.map(async area => {
                const id = teleportAreaResourceId(level.id, area.id);
                return {id, revision: await hashResourceContent({id, area}), name: area.name, nameZh: area.name};
            })
        )
    };
}
