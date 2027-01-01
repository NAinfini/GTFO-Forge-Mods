/** 地图里的定时交互点：作者态保存房间局部位姿、持续 tick 与提示文本，包内按关卡槽位和房间定位符落地。 */
import {formatVersion} from '../forge-version.ts';
import {mapObjectAttachments} from './map-forge-plans.ts';
import {mapPluginFolder} from './map-plugin-folder.ts';
import type {ForgePlanAttachment} from '../runtime-contracts.ts';
import type {RuntimeRoomLocator} from './map-balance-report.ts';
import {placementRoomLocatable} from './map-room-locators.ts';
import type {PlacementRoom, PlacementRoomFacts} from './map-room-locators.ts';
import {unityQuaternion} from '../rotation.ts';
import {nativeSingleMax} from '../native-single.ts';
import {interactionPointAddress} from './map-object-address.ts';
import {parseMapObjectAddress, placedModelKey} from '../map-object-address.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {readTextResource, singleTextResource, textResourceLiteral, type TextResourceContract} from '../text-resource.ts';
import type {MapPlacedModel} from './map-placed-model.ts';
import {placedModelRuleSlotId, type MapPlacedModelRule} from './map-placed-model-rules.ts';
import {isFiniteNumber, isRecord, deepCopyForgeJson} from '../json.ts';
import {groundPoint, placementGround} from './map-placement-ground.ts';
import type {MapRoom} from './map-types.ts';
import {mapObjectGroupValid} from './map-object-groups.ts';

const mapInteractionPointDocumentFile = 'interaction-points.forge';
export const mapInteractionPointDocumentPath = mapPluginFolder + '/forge/' + mapInteractionPointDocumentFile;
const mapInteractionPointLimits = {maxIdLength: 128, maxPosition: nativeSingleMax, maxDuration: 2147483647} as const;

export interface MapInteractionPoint {
    id: string;
    name: string;
    /** `MapProject.rooms[].id`；position / rotation 都是该房间的游戏坐标（预制体根 Unity 局部）。 */
    roomId: string;
    position: [number, number, number];
    /** Unity 欧拉角（度）。 */
    rotation: [number, number, number];
    /** 按住交互所需的运行时 tick 数。 */
    duration: number;
    prompt: TextResourceContract;
    /** 可见装置；运行时交互范围跟随同一关卡内这一个已放置模型。 */
    appearance?: {placedModelId: string};
    /** false：关卡开始时不能交互，等行为打开；不写就是能交互。 */
    enabled?: boolean;
    /** 分组名：「选取同组放置物」和触发器来源筛选按它一次选中整组。 */
    group?: string;
}

type InteractionPointPackageRow = {
    id: string;
    level: string;
    room: RuntimeRoomLocator;
    position: [number, number, number];
    rotation: [number, number, number, number];
    duration: number;
    prompt: string;
    appearance?: {placedModelId: string};
    enabled?: false;
    group?: string;
};
export interface InteractionPointProblem {
    path: string;
    code: string;
    params: Record<string, string | number>;
}

type InteractionPointPlacedModel = Pick<MapPlacedModel, 'id' | 'roomId' | 'position' | 'rotation'>;

const fields = ['id', 'name', 'roomId', 'position', 'rotation', 'duration', 'prompt', 'appearance', 'enabled', 'group'] as const;
const axes = ['x', 'y', 'z'] as const;
const control = /[\u0000-\u001f\u007f-\u009f]/;
const object = (value: unknown): value is Record<string, unknown> => isRecord(value);
const tuple = (value: unknown): value is [number, number, number] => Array.isArray(value) && value.length === 3 && value.every(isFiniteNumber);
const cleanText = (value: unknown, max = Infinity): value is string =>
    typeof value === 'string' && !!value && value.trim() === value && value.length <= max && !control.test(value);

export function makeInteractionPointId(): string {
    const suffix = globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    return 'interaction-point-' + suffix;
}

export function createInteractionPoint(id: string, name: string, roomId: string, overrides: Partial<MapInteractionPoint> = {}): MapInteractionPoint {
    return {
        id,
        name,
        roomId,
        position: tuple(overrides.position) ? [...overrides.position] : [0, 0, 0],
        rotation: tuple(overrides.rotation) ? [...overrides.rotation] : [0, 0, 0],
        duration: Number.isSafeInteger(overrides.duration) ? overrides.duration! : 60,
        prompt: overrides.prompt ? deepCopyForgeJson(overrides.prompt) : singleTextResource(name),
        ...(overrides.appearance ? {appearance: deepCopyForgeJson(overrides.appearance)} : {})
    };
}

export function interactionPointProblems(
    value: unknown,
    rooms?: ReadonlyMap<string, PlacementRoomFacts & {name?: string}>,
    placedModelIds?: ReadonlySet<string>
): InteractionPointProblem[] {
    if (!object(value)) return [{path: '', code: 'object', params: {}}];
    const problems: InteractionPointProblem[] = [];
    for (const field of Object.keys(value))
        if (!fields.includes(field as (typeof fields)[number])) problems.push({path: field, code: 'unknown_field', params: {field}});
    const id = typeof value.id === 'string' ? value.id : '';
    if (
        !id ||
        id.trim() !== id ||
        id.length > mapInteractionPointLimits.maxIdLength ||
        id === 'interaction_point' ||
        id.includes(':') ||
        id.includes('/') ||
        control.test(id)
    )
        problems.push({path: 'id', code: 'id_invalid', params: {id, max: mapInteractionPointLimits.maxIdLength}});
    if (!cleanText(value.name)) problems.push({path: 'name', code: 'name_invalid', params: {}});
    if (typeof value.roomId !== 'string' || !value.roomId) problems.push({path: 'roomId', code: 'room_missing', params: {room: String(value.roomId)}});
    else if (rooms) {
        const room = rooms.get(value.roomId);
        if (!room) problems.push({path: 'roomId', code: 'room_missing', params: {room: value.roomId}});
        else if (!placementRoomLocatable(room)) problems.push({path: 'roomId', code: 'room_unlocatable', params: {room: room.name || room.id}});
    }
    for (const field of ['position', 'rotation'] as const) {
        const vector = value[field];
        if (!tuple(vector)) {
            problems.push({path: field, code: 'vector', params: {field}});
            continue;
        }
        for (const [index, axis] of axes.entries())
            if (field === 'position' && Math.abs(vector[index]) > mapInteractionPointLimits.maxPosition)
                problems.push({
                    path: `position.${axis}`,
                    code: 'position_range',
                    params: {axis, max: mapInteractionPointLimits.maxPosition, value: String(vector[index])}
                });
    }
    if (
        typeof value.duration !== 'number' ||
        !Number.isSafeInteger(value.duration) ||
        value.duration < 1 ||
        value.duration > mapInteractionPointLimits.maxDuration
    )
        problems.push({path: 'duration', code: 'duration_range', params: {min: 1, max: mapInteractionPointLimits.maxDuration, value: String(value.duration)}});
    try {
        readTextResource(value.prompt);
    } catch {
        problems.push({path: 'prompt', code: 'prompt_invalid', params: {}});
    }
    if (value.enabled !== undefined && typeof value.enabled !== 'boolean') problems.push({path: 'enabled', code: 'enabled_invalid', params: {}});
    if (value.group !== undefined && !mapObjectGroupValid(value.group)) problems.push({path: 'group', code: 'group_invalid', params: {}});
    if (value.appearance === undefined) problems.push({path: 'appearance', code: 'appearance_missing', params: {}});
    else if (
        !object(value.appearance) ||
        Object.keys(value.appearance).some(field => field !== 'placedModelId') ||
        typeof value.appearance.placedModelId !== 'string' ||
        placedModelKey(value.appearance.placedModelId) === null
    )
        problems.push({path: 'appearance', code: 'appearance_invalid', params: {}});
    else if (placedModelIds && !placedModelIds.has(value.appearance.placedModelId))
        problems.push({path: 'appearance.placedModelId', code: 'appearance_model_missing', params: {}});
    return problems;
}

/** 草稿里仍可保留的问题；其中只有缺少可见装置不会阻止导出。 */
export const interactionPointProblemAdvisory = (problem: InteractionPointProblem): boolean =>
    problem.code === 'room_unlocatable' || problem.code === 'appearance_missing';
export const interactionPointProblemBlocksExport = (problem: InteractionPointProblem): boolean => problem.code !== 'appearance_missing';

/** 选择可见装置时把作者态位姿吸附到装置；之后导出仍会读取装置的最新位姿。 */
export function bindInteractionPointToPlacedModel(point: MapInteractionPoint, model: InteractionPointPlacedModel): void {
    point.appearance = {placedModelId: model.id};
    point.roomId = model.roomId;
    point.position = [...model.position];
    point.rotation = [...model.rotation];
}

/** 模型上的交互键：绑定在这个模型上的交互点（一个模型至多一个，见 `bindInteractionPointToPlacedModel`）。 */
export const modelInteractionPoint = (project: {interactionPoints?: readonly MapInteractionPoint[]}, modelId: string): MapInteractionPoint | undefined =>
    project.interactionPoints?.find(point => point.appearance?.placedModelId === modelId);

/** 打开模型的交互键：创建并绑定一个交互点，位姿跟着模型；已经有就不重复创建。 */
export function enableModelInteraction(
    project: {interactionPoints?: MapInteractionPoint[]},
    model: InteractionPointPlacedModel,
    name: string,
    prompt: TextResourceContract
): MapInteractionPoint {
    const existing = modelInteractionPoint(project, model.id);
    if (existing) return existing;
    const point = createInteractionPoint(makeInteractionPointId(), name, model.roomId, {prompt});
    bindInteractionPointToPlacedModel(point, model);
    (project.interactionPoints ??= []).push(point);
    return point;
}

/** 关掉模型的交互键。交互键上挂着行为（交互点是行为的宿主或被行为引用）时不静默丢掉：返回 false，由调用方说明。 */
export function disableModelInteraction(
    project: {
        interactionPoints?: MapInteractionPoint[];
        levelObjects?: readonly {id: string; category: string; target: string}[];
        mounts?: readonly {host: string}[];
    },
    modelId: string
): boolean {
    const point = modelInteractionPoint(project, modelId);
    if (!point) return true;
    const hosts = (project.levelObjects ?? []).filter(object => object.category === 'interaction_point' && object.target === point.id);
    if (hosts.some(host => (project.mounts ?? []).some(mount => mount.host === host.id))) return false;
    project.interactionPoints = project.interactionPoints!.filter(row => row.id !== point.id);
    return true;
}

/** 游戏从玩家相机找交互物，相机周围约 1.2 m 的球里才选得中（PlayerInteraction 的 m_searchRadius / m_proximityRadius，
 *  Mods/ForgeEngine/Map/Native/Interactions/PlayerInteractionReach.cs）；站着时相机约在脚下 1.6 m。所以交互物要在它那层地面之上、
 *  且不高出地面 1.6 + 1.2 m。地面取房间地面里高度离交互物最近的那一层（编辑器摆放用的同一个判定）。 */
const interactionReachTop = 2.8;
/** 交互物离它那层地面的高度；超出游戏可选中范围时返回该高度，选得中或还没有可判的地面时返回 null。 */
export function interactionPointReachProblem(room: MapRoom, position: readonly number[]): number | null {
    const ground = placementGround(room),
        floor = ground && groundPoint(room, ground, position[0]!, position[2]!, position[1]!);
    if (!floor) return null;
    const height = position[1]! - floor[1];
    return height < 0 || height > interactionReachTop ? Math.round(height * 100) / 100 : null;
}

/** 编辑器的房间、2D/3D 标记与保存副本读取同一装置位姿，不改写传入的历史对象。 */
export function interactionPointAtModelPose(point: MapInteractionPoint, models: readonly InteractionPointPlacedModel[]): MapInteractionPoint {
    const model = point.appearance ? models.find(row => row.id === point.appearance!.placedModelId) : undefined;
    return model ? {...point, roomId: model.roomId, position: [...model.position], rotation: [...model.rotation]} : point;
}

/** 面板提交保留对象身份供撤销栈追踪，同时让“清除装置”真的删除可选字段。 */
export function applyInteractionPointEdit(target: MapInteractionPoint, next: MapInteractionPoint): void {
    if (next.appearance === undefined) delete target.appearance;
    if (next.enabled === undefined) delete target.enabled;
    if (next.group === undefined) delete target.group;
    Object.assign(target, next);
}

export function interactionPointProblemText(problem: InteractionPointProblem, locale?: string): string {
    return t('mapInteractionPoint.problem.' + problem.code, problem.params, locale);
}

export function interactionPointIssues(project: {
    rooms?: readonly (PlacementRoomFacts & {name?: string})[];
    interactionPoints?: readonly unknown[];
    placedModels?: readonly unknown[];
}): InteractionPointProblem[] {
    const points = project.interactionPoints ?? [],
        problems: InteractionPointProblem[] = [];
    const rooms = project.rooms ? new Map(project.rooms.map(room => [room.id, room])) : undefined,
        seen = new Set<string>();
    const placedModelIds = new Set<string>();
    for (const value of project.placedModels ?? []) if (object(value) && typeof value.id === 'string') placedModelIds.add(value.id);
    for (const [index, point] of points.entries()) {
        const id = object(point) && typeof point.id === 'string' ? point.id : '';
        if (id && seen.has(id)) problems.push({path: `interactionPoints[${index}].id`, code: 'duplicate_id', params: {id}});
        if (id) seen.add(id);
        for (const problem of interactionPointProblems(point, rooms, placedModelIds))
            problems.push({...problem, path: `interactionPoints[${index}]${problem.path ? '.' + problem.path : ''}`});
    }
    return problems;
}

export interface InteractionPointLevel {
    id: string;
    reference: string;
    rooms: ReadonlyMap<string, PlacementRoom>;
    project: {interactionPoints?: readonly MapInteractionPoint[]; placedModels?: readonly MapPlacedModel[]; placedModelRules?: readonly MapPlacedModelRule[]};
}

function interactionPointRoomOf(level: InteractionPointLevel, roomId: string): PlacementRoom {
    const room = level.rooms.get(roomId);
    if (!room) throw Error(t('mapInteractionPoint.roomUnlocatable', {room: String(roomId)}));
    return room;
}

function interactionPointPackageRow(level: InteractionPointLevel, point: MapInteractionPoint): InteractionPointPackageRow {
    const placedModel = point.appearance ? (level.project.placedModels ?? []).find(model => model.id === point.appearance!.placedModelId) : undefined;
    if (point.appearance && !placedModel) throw Error(t('mapInteractionPoint.problem.appearance_model_missing'));
    const pose = placedModel ?? point,
        room = interactionPointRoomOf(level, pose.roomId);
    return {
        id: point.id,
        level: level.reference,
        room: deepCopyForgeJson(room.locator),
        position: [...pose.position] as [number, number, number],
        rotation: unityQuaternion(pose.rotation),
        duration: point.duration,
        prompt: textResourceLiteral(point.prompt),
        ...(point.appearance ? {appearance: deepCopyForgeJson(point.appearance)} : {}),
        ...(point.enabled === false ? {enabled: false as const} : {}),
        ...(point.group ? {group: point.group} : {})
    };
}

export function interactionPointDocument(levels: readonly InteractionPointLevel[]): {schemaVersion: string; points: InteractionPointPackageRow[]} {
    const points: InteractionPointPackageRow[] = [],
        seen = new Set<string>();
    for (const level of levels) {
        const problems = interactionPointIssues({interactionPoints: level.project.interactionPoints, placedModels: level.project.placedModels}).filter(
            interactionPointProblemBlocksExport
        );
        if (problems.length)
            throw Error(
                t('mapInteractionPoint.exportRefused', {
                    level: level.id,
                    problems: problems.map(problem => `${problem.path}: ${interactionPointProblemText(problem)}`).join('; ')
                })
            );
        for (const point of level.project.interactionPoints ?? []) {
            if (seen.has(point.id)) throw Error(t('mapInteractionPoint.exportDuplicate', {id: point.id, level: level.id}));
            seen.add(point.id);
            points.push(interactionPointPackageRow(level, point));
        }
        // A random model rule with its interaction key on gives every slot it may place a point on that slot's model root;
        // the room is the slot's document room, and the game follows the model to the spot it draws.
        for (const rule of level.project.placedModelRules ?? []) {
            if (!rule.interaction) continue;
            const room = [...level.rooms.values()].find(row => rule.zoneIds.includes(row.locator.zoneAuthorId));
            if (!room) throw Error(t('mapPlacedModel.exportRuleNoRoom', {level: level.id, name: rule.name}));
            for (let slot = 0; slot < rule.count; slot++) {
                const placedModelId = placedModelRuleSlotId(rule.id, slot),
                    id = placedModelId + '-key';
                if (seen.has(id)) throw Error(t('mapInteractionPoint.exportDuplicate', {id, level: level.id}));
                seen.add(id);
                points.push({
                    id,
                    level: level.reference,
                    room: deepCopyForgeJson(room.locator),
                    // 这条点只为钥匙存在，位置随模型走；写房间中心。
                    position: [...room.center],
                    rotation: [0, 0, 0, 1],
                    duration: rule.interaction.duration,
                    prompt: textResourceLiteral(rule.interaction.prompt),
                    appearance: {placedModelId}
                });
            }
        }
    }
    return {schemaVersion: formatVersion, points};
}

export function collectInteractionPointDocuments(levels: readonly InteractionPointLevel[]): Record<string, string> {
    return {[mapInteractionPointDocumentPath]: JSON.stringify(interactionPointDocument(levels), null, 2) + '\n'};
}

function interactionPointById(level: {project?: {interactionPoints?: readonly MapInteractionPoint[]}}, id: string): MapInteractionPoint | null {
    return (level.project?.interactionPoints ?? []).find(point => point.id === id) ?? null;
}

export function mapInteractionPointAttachments(pointId: string): ForgePlanAttachment[] {
    const address = interactionPointAddress(pointId);
    if (address === null) throw Error(t('mapInteractionPoint.problem.id_invalid', {id: String(pointId), max: mapInteractionPointLimits.maxIdLength}));
    return mapObjectAttachments(address);
}

export function assertInteractionPointMounts(
    level: {project: {interactionPoints?: readonly MapInteractionPoint[]; placedModels?: readonly MapPlacedModel[]}},
    uses: readonly {behavior: string; reference: string}[]
): void {
    const placedModelIds = new Set((level.project.placedModels ?? []).map(model => model.id));
    for (const use of uses) {
        const parsed = parseMapObjectAddress(use.reference);
        const point = parsed?.category === 'interaction_point' ? interactionPointById(level, parsed.pointId) : null;
        if (!point) throw Error(t('mapInteractionPoint.referenceUnknown', {behavior: use.behavior, id: use.reference}));
        const problems = interactionPointProblems(point, undefined, placedModelIds).filter(interactionPointProblemBlocksExport);
        if (problems.length)
            throw Error(
                t('mapInteractionPoint.referenceRefused', {
                    behavior: use.behavior,
                    id: use.reference,
                    problems: problems.map(problem => interactionPointProblemText(problem)).join('; ')
                })
            );
    }
}
