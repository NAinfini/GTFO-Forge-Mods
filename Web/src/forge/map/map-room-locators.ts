import {roomRecordPrefab} from '../room/blank-room-recipe.ts';
import {isBlankRoomResourceKey} from '../room/blank-room-design.ts';
import {isRelative} from '../lib/posix-path.ts';
/** 房间在游戏里的定位：包里所有「房间局部位姿」（触发区、定点物品、定点敌人）与 `forge-project.forge` 的
 *  房间引用读的是这同一份推导，模组按定位符在关卡生成后找到房间的世界位姿（`TriggerZoneRoomResolver`）。
 *
 *  模块布局的完整房间沿编译后的生成计划按作者实例登记；原生布局仍要求区域内唯一的完整房间。
 *  作者电梯沿生成计划登记实例；Area 抽取不写定位符。房间版本与来源必须对上已验证的房间库，
 *  主体根房间必须对上 CustomGeomorph，电梯必须对上生成计划的起始实例。
 *
 *  编辑期（`PlacementRoomFacts` / `placementRoomLocatable`）按工程能看到的部分先说同一条规则，作者不用等到导出；
 *  导出期（`compiledRoomLocators`）再对照编译出的关卡布局确认，那是唯一的定论。
 *
 *  房间中心 c 取原生房间目录（`data/maps/rooms.json`）里那条 prefab 的 `coverage.footprint.center`：
 *  `Tools/Models/build-map-rooms.ts` 用 `nativeRoomCenter` 算好（含 1×1 单接口房间的 ±16）再写进目录，
 *  发布帧就是以它为原点，所以导出换算读同一个数。 */
import {runtimeZoneCoordinates} from './map-balance-report.ts';
import type {RuntimeRoomLocator, RuntimeZoneCoordinates} from './map-balance-report.ts';
import {generationRoomChoice} from './map-generation-resolve.ts';
import type {MapProject, NativeRoomTemplate} from './map-types.ts';
import {nativeObjects} from './map-native-values.ts';
import type {NativeDataBlock, NativeEditingDocument, NativeGameData} from './map-native-types.ts';
import type {RoomLibraryArchive} from '../room/room-library-model.ts';
import type {RoomPoseVector} from './room-pose.ts';

export interface PlacementRoom {
    locator: RuntimeRoomLocator;
    center: RoomPoseVector;
}

/** 编辑期判断一个房间能否定位要读到的字段（`MapRoom` 的子集）：房间定义身份、所属区域、来源 prefab，
 *  以及那个区域的原生三元定位（`placementRoomFacts` 负责）。 */
export interface PlacementRoomFacts {
    id: string;
    zoneId: string;
    reference?: {id: string; revision: string};
    sourcePrefab?: string;
    sourceArea?: unknown;
    nativeZone?: RuntimeZoneCoordinates;
}

/** 定位符的取值规则与模组那份语法逐条对齐：作者区域 id 的字符集、房间定义 id 的边界、revision 是
 *  小写十六进制 SHA-256、prefab 是一整条 `Assets/` 路径。任何一条不成立，模组都会按名拒绝。 */
const authorId = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/.test(value);
const roomDefinitionId = (value: unknown): value is string =>
    typeof value === 'string' && value.length > 0 && value.length <= 512 && value.trim() === value && !/[\s/\\\x00-\x1f\x7f]/.test(value);
const revision = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const sourcePrefab = (value: unknown): value is string =>
    typeof value === 'string' &&
    value.length <= 1024 &&
    value.startsWith('Assets/') &&
    // The mod's char.IsControl: C0, DEL and C1.
    !/[\x00-\x1f\x7f-\x9f]/.test(value) &&
    isRelative(value);

/** 编辑期：这个房间能不能写成定位符。 */
export function placementRoomLocatable(room: PlacementRoomFacts | undefined | null): boolean {
    return (
        !!room &&
        authorId(room.id) &&
        authorId(room.zoneId) &&
        !!room.reference &&
        roomDefinitionId(room.reference.id) &&
        revision(room.reference.revision) &&
        sourcePrefab(room.sourcePrefab) &&
        !room.sourceArea &&
        runtimeZoneCoordinates(room.nativeZone)
    );
}

/** 导出期：编译后的一关里能写出定位符的房间。`game` 是 `compileNativeRules` 的结果（区域与布局绑定、编译出的
 *  布局块），`data` 是原版数据块表（编译没改动的布局从这里读）。 */
export function compiledRoomLocators(
    project: MapProject,
    archive: RoomLibraryArchive | null | undefined,
    game: NativeEditingDocument,
    data: NativeGameData
): Map<string, RuntimeRoomLocator> {
    const rooms = new Map<string, RuntimeRoomLocator>();
    for (const zone of project.zones) {
        const binding = game.bindings.zones[zone.id],
            layout = binding && game.bindings.layouts[binding.layoutId];
        if (!binding || !layout) throw Error('Missing native zone binding: ' + zone.id);
        const authored = project.native?.layouts.some(row => row.id === zone.layoutId) === true;
        const planned = game.rules?.generation?.plan;
        // 起始房间不是电梯井时，编译补的电梯井不在作者工程里（`withEntryShaft`）：起始房间就是这个区域的第一间房。
        const elevator = planned?.rooms.find(row => row.rootRole === 'elevator')?.id ?? project.entryRoomId;
        const candidates = project.rooms.filter(room => room.zoneId === zone.id && (room.id !== elevator || (authored && !!planned)));
        if (!candidates.length || (!authored && candidates.length !== 1)) continue;
        const byId = (block: NativeDataBlock) => block.persistentID === layout.id;
        const block = game.blocks.LevelLayout?.find(byId) ?? data.LevelLayout?.Blocks.find(byId);
        const generated = nativeObjects(block?.Zones).find(value => value.LocalIndex === binding.index);
        const body = candidates.find(room => room.id === project.entryRoomId && room.id !== elevator) ?? candidates.find(room => room.id !== elevator);
        if (!generated || (body && generated.CustomGeomorph !== body.sourcePrefab)) continue;
        for (const room of candidates) {
            if (!room.reference || room.sourceArea) continue;
            const reference = room.reference;
            const record = archive?.rooms.find(row => row.reference.id === reference.id && row.reference.revision === reference.revision);
            const prefab = record && roomRecordPrefab(record);
            // 作者版本锁定原版来源 prefab；改过零件时生成计划换成它的原版房配方，定位符跟着计划资源的资源键。
            if (!prefab || room.sourcePrefab !== prefab) continue;
            const plannedRoom = planned?.rooms.find(row => row.id === room.id);
            const placedPrefab = planned && plannedRoom ? generationRoomChoice(planned, plannedRoom).resource.prefabPath : prefab;
            if (room.id === elevator && (!plannedRoom || plannedRoom.rootRole !== 'elevator' || placedPrefab !== prefab)) continue;
            const locator: RuntimeRoomLocator = {
                ...(authored ? {kind: 'authored-geomorph-in-zone' as const, instanceId: room.id} : {kind: 'unique-geomorph-in-zone' as const}),
                zoneAuthorId: zone.id,
                dimension: layout.dimension,
                layer: layout.layer,
                localIndex: binding.index,
                room: {...reference},
                sourcePrefab: placedPrefab
            };
            if (placementRoomLocatable({id: room.id, zoneId: zone.id, reference: locator.room, sourcePrefab: placedPrefab, nativeZone: locator}))
                rooms.set(room.id, locator);
        }
    }
    return rooms;
}

/** 原生房间目录里每条 prefab 的房间中心（预制体根 Unity 局部，y 恒为 0）。 */
export function nativeRoomCenters(templates: readonly NativeRoomTemplate[]): Map<string, RoomPoseVector> {
    const centers = new Map<string, RoomPoseVector>();
    for (const template of templates ?? []) {
        const center = template?.coverage?.footprint?.center;
        if (typeof template?.sourcePrefab === 'string' && Array.isArray(center) && center.length === 2 && center.every(Number.isFinite))
            centers.set(template.sourcePrefab, [center[0], 0, center[1]]);
    }
    return centers;
}

/** 一间房的中心（预制体根 Unity 局部）：原生房间取目录里那条 prefab 的足迹中心，其余（自建房、找不到的）是原点。 */
export function mapRoomCenter(room: {sourcePrefab?: string} | undefined, templates: readonly NativeRoomTemplate[]): RoomPoseVector {
    return (room?.sourcePrefab && nativeRoomCenters(templates).get(room.sourcePrefab)) || [0, 0, 0];
}

/** 一关里能换算位姿的房间：有定位符，并且目录里有它那条 prefab 的中心。缺一样都不能写房间局部位姿。
 */
export function placementRooms(locators: ReadonlyMap<string, RuntimeRoomLocator>, templates: NativeRoomTemplate[]): Map<string, PlacementRoom> {
    const rooms = new Map<string, PlacementRoom>(),
        centers = nativeRoomCenters(templates);
    for (const [roomId, locator] of locators) {
        const center = centers.get(locator.sourcePrefab);
        if (center || isBlankRoomResourceKey(locator.sourcePrefab)) rooms.set(roomId, {locator, center: center ?? [0, 0, 0]});
    }
    return rooms;
}
