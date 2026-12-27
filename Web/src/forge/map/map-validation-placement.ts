import type {MapProject, NativeRoomTemplate} from './map-types.ts';
import {roomLocalFootprints} from './map-room-layout.ts';
import {nativeZoneCoordinates} from './map-native-authoring.ts';
import {roomPartsLoaded} from './map-room-references.ts';
import {triggerZoneIssues, triggerZoneNotes, triggerZoneProblemText} from './map-trigger-zone.ts';
import {interactionPointIssues, interactionPointProblemText} from './map-interaction-point.ts';
import {placedModelIssues, placedModelProblemText, type PlacedModelSourceChecks} from './map-placed-model.ts';
import {placedModelRuleIssues} from './map-placed-model-rules.ts';
import {systemObjectIssues, systemObjectProblemText} from './map-system-objects.ts';
import type {PlacementRoomFacts} from './map-room-locators.ts';
import type {RuntimeZoneCoordinates} from './map-balance-report.ts';
import {type MapIssue, mapTriggerZoneIssuePrefix, mapInteractionPointIssuePrefix, mapSystemObjectIssuePrefix} from './map-issues.ts';
import {zoneOrder} from './map-zone-tree.ts';
import {array} from './map-validation-fields.ts';

/** 房间局部位姿（触发区、定点物品、定点敌人）的编辑期房间事实：面板与 `validateProject` 读的同一份。
 *  三元定位用 `nativeZoneCoordinates` 从工程推导，和导出的区域/房间引用读的是同一组数；作者布局的每间完整房间
 *  （包括起始电梯）都有自己的实例身份，原生布局仍要求唯一的非入口房间。缺 `nativeZone` 时
 *  `placementRoomLocatable` 说「定位不到房间」，而不是静默放行。 */
export function placementRoomFacts(project: MapProject): (PlacementRoomFacts & {name: string})[] {
    let coordinates: Map<string, RuntimeZoneCoordinates>;
    try {
        coordinates = nativeZoneCoordinates(project, {moduleOrder: zoneOrder(project)});
    } catch {
        coordinates = new Map();
    }
    const placeable = new Map<string, number>();
    for (const room of project.rooms) if (room.id !== project.entryRoomId) placeable.set(room.zoneId, (placeable.get(room.zoneId) ?? 0) + 1);
    const authoredZones = new Set(project.zones.filter(zone => project.native?.layouts.some(layout => layout.id === zone.layoutId)).map(zone => zone.id));
    return project.rooms.map(room => ({
        id: room.id,
        zoneId: room.zoneId,
        reference: room.reference,
        sourcePrefab: room.sourcePrefab,
        sourceArea: room.sourceArea,
        nativeZone:
            !authoredZones.has(room.zoneId) && (room.id === project.entryRoomId || placeable.get(room.zoneId) !== 1) ? undefined : coordinates.get(room.zoneId),
        name: room.name
    }));
}

/** 触发区结构错误阻止落盘；房间还不能被运行时定位时允许保存草稿，并保留导出诊断。 */
export function validateTriggerZones(project: MapProject, errors: MapIssue[], warnings: MapIssue[]): void {
    if (project.triggerZones === undefined) return;
    if (!array(project.triggerZones, 'triggerZones', 'triggerZones', errors)) return;
    // 落盘形状的房间只有引用（没有档案可展开）：来源 prefab 在房间定义里，这一形状判断不了能否定位。
    // 这条留给展开后的校验（编辑器存档前、导出闸门），房间存不存在照查。
    const referenceOnly = new Set(project.rooms.filter(room => !roomPartsLoaded(room)).map(room => room.id));
    for (const problem of triggerZoneIssues({rooms: placementRoomFacts(project), triggerZones: project.triggerZones})) {
        const match = /^triggerZones\[(\d+)\]/.exec(problem.path),
            zone = match ? project.triggerZones[Number(match[1])] : null;
        if (problem.code === 'room_unlocatable' && zone !== null && referenceOnly.has(zone.roomId)) continue;
        (problem.code === 'room_unlocatable' ? warnings : errors).push({
            code: mapTriggerZoneIssuePrefix + problem.code,
            message: triggerZoneProblemText(problem, 'zh'),
            path: problem.path,
            params: {...problem.params},
            objectIds: zone ? [zone.id] : [],
            roomIds: zone ? [zone.roomId] : []
        });
    }
    for (const [index, zone] of project.triggerZones.entries())
        for (const note of triggerZoneNotes(zone))
            warnings.push({
                code: mapTriggerZoneIssuePrefix + note.code,
                message: triggerZoneProblemText(note, 'zh'),
                path: `triggerZones[${index}].${note.path}`,
                params: {...note.params},
                objectIds: [zone.id],
                roomIds: [zone.roomId]
            });
}

/** 交互点结构错误阻止落盘；房间还不能被运行时定位时允许保存草稿，并保留导出诊断。 */
export function validateInteractionPoints(project: MapProject, errors: MapIssue[], warnings: MapIssue[]): void {
    if (project.interactionPoints === undefined) return;
    if (!array(project.interactionPoints, 'interactionPoints', 'interactionPoints', errors)) return;
    const referenceOnly = new Set(project.rooms.filter(room => !roomPartsLoaded(room)).map(room => room.id));
    for (const problem of interactionPointIssues({
        rooms: placementRoomFacts(project),
        interactionPoints: project.interactionPoints,
        placedModels: project.placedModels
    })) {
        const match = /^interactionPoints\[(\d+)\]/.exec(problem.path),
            point = match ? project.interactionPoints[Number(match[1])] : null;
        if (problem.code === 'room_unlocatable' && point !== null && referenceOnly.has(point.roomId)) continue;
        (problem.code === 'room_unlocatable' || problem.code === 'appearance_missing' ? warnings : errors).push({
            code: mapInteractionPointIssuePrefix + problem.code,
            message: interactionPointProblemText(problem, 'zh'),
            path: problem.path,
            params: {...problem.params},
            objectIds: point?.id ? [point.id] : [],
            roomIds: point?.roomId ? [point.roomId] : []
        });
    }
}

/** 随机模型点规则：结构、区域引用、件数与模型来源。 */
function validatePlacedModelRules(project: MapProject, errors: MapIssue[]): void {
    if (project.placedModelRules === undefined) return;
    if (!array(project.placedModelRules, 'placedModelRules', 'placedModelRules', errors)) return;
    for (const problem of placedModelRuleIssues(project)) {
        const match = /^placedModelRules\[(\d+)\]/.exec(problem.path),
            rule = match ? project.placedModelRules[Number(match[1])] : null;
        errors.push({
            code: 'placed_model.' + problem.code,
            message: placedModelProblemText(problem),
            path: problem.path,
            params: {...problem.params},
            objectIds: rule?.id ? [rule.id] : [],
            roomIds: []
        });
    }
}

/** 缺图的条目交给 `imageMissing`：检查算错误，读取算提醒。 */
export function validatePlacedModels(
    project: MapProject,
    errors: MapIssue[],
    warnings: MapIssue[],
    imageMissing: (issue: MapIssue) => void,
    sourceChecks?: PlacedModelSourceChecks
): void {
    validatePlacedModelRules(project, errors);
    if (project.placedModels === undefined) return;
    if (!array(project.placedModels, 'placedModels', 'placedModels', errors)) return;
    const referenceOnly = new Set(project.rooms.filter(room => !roomPartsLoaded(room)).map(room => room.id));
    for (const problem of placedModelIssues({rooms: placementRoomFacts(project), placedModels: project.placedModels, images: project.images}, sourceChecks)) {
        const match = /^placedModels\[(\d+)\]/.exec(problem.path),
            model = match ? project.placedModels[Number(match[1])] : null;
        if (problem.code === 'room_unlocatable' && model !== null && referenceOnly.has(model.roomId)) continue;
        const row: MapIssue = {
            code: 'placed_model.' + problem.code,
            message: placedModelProblemText(problem),
            path: problem.path,
            params: {...problem.params},
            objectIds: model?.id ? [model.id] : [],
            roomIds: model?.roomId ? [model.roomId] : []
        };
        // A missing picture remains openable for repair, and blocks playable export/checks at its board.
        if (problem.code === 'image_missing') imageMissing(row);
        else (problem.code === 'room_unlocatable' ? warnings : errors).push(row);
    }
}

/** 系统对象（map-system-objects.ts）：结构、字段值与所在房间 / 区域都在，错了阻止落盘；导出条件（物品已选等）留给导出闸门。 */
export function validateSystemObjects(project: MapProject, errors: MapIssue[]): void {
    if (project.systemObjects === undefined) return;
    if (!array(project.systemObjects, 'systemObjects', 'systemObjects', errors)) return;
    for (const problem of systemObjectIssues(project)) {
        const match = /^systemObjects\[(\d+)\]/.exec(problem.path),
            object = match ? project.systemObjects[Number(match[1])] : null;
        errors.push({
            code: mapSystemObjectIssuePrefix + problem.code,
            message: systemObjectProblemText(problem, 'zh'),
            path: problem.path,
            params: {...problem.params},
            objectIds: object?.id ? [object.id] : [],
            roomIds: object?.roomId ? [object.roomId] : []
        });
    }
}

/** 摆放提醒（不阻断）：定点物品的水平位置落在房间占地之外（`roomLocalFootprints`，自建房读零件外框，不按 0 居中；高度不查，
 *  货架与楼层都合法）。定点敌人放在哪里就在哪里生成，不提醒（所有者裁定）。 */
export function mapPlacementIssues(project: MapProject, templates: readonly NativeRoomTemplate[]) {
    const issues: {code: string; objectId: string; roomId: string; key: string}[] = [];
    const footprint = roomLocalFootprints(templates, project.roomLibrary);
    const outside = (room: MapProject['rooms'][number], position: readonly number[]) => {
        const {center, size} = footprint(room);
        return Math.abs(position[0] - center[0]) > size[0] / 2 || Math.abs(position[2] - center[1]) > size[1] / 2;
    };
    for (const room of project.rooms) {
        for (const item of room.fixedItems ?? [])
            if (outside(room, item.position)) issues.push({code: 'item-outside-room', objectId: item.id, roomId: room.id, key: 'mapPlacement.itemOutsideRoom'});
    }
    return issues;
}
