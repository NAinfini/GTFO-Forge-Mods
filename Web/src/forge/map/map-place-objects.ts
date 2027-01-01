/** 把一件对象写进工程的唯一实现：放置面板、拖放与地图命令（`commands/map-place-commands.ts`）都调这里，
 *  名字、默认值、成组写入（交互点连同它的外观模型）只有一份。调用方负责事务（`MapState.change` 或命令草稿）。 */
import {deepCopyForgeJson} from '../json.ts';
import {t} from '../../shared/i18n/i18n.ts';
import type {TextResourceContract} from '../text-resource.ts';
import type {ModelAttachmentSource} from '../model-assembly.ts';
import {boardPictureImage, boardPictureName, type BoardPicture} from './map-board-picture.ts';
import {
    createImageBoard,
    createPlacedModel,
    createSourcePlacedModel,
    createTextSign,
    makePlacedModelId,
    type MapPlacedModel,
    type PlacedModelPrototype
} from './map-placed-model.ts';
import {bindInteractionPointToPlacedModel, createInteractionPoint, makeInteractionPointId, type MapInteractionPoint} from './map-interaction-point.ts';
import {defaultInteractionPrompt} from './map-authoring-language.ts';
import {createTriggerZone, makeTriggerZoneId, type MapTriggerZone} from './map-trigger-zone.ts';
import {createSystemObject, setSystemValue, type MapSystemObject} from './map-system-objects.ts';
import {createNativeEditingView, submitNativeEdit} from './map-native-authoring.ts';
import {placeSceneScan} from './map-scan-placement.ts';
import type {NativeGameData} from './map-native-types.ts';
import type {MapProject} from './map-types.ts';
import {removeWithMountedHosts} from './map-mounts.ts';
import {objectDeleteImpact, removeMapObject, type ImpactLine} from './map-object-delete.ts';

type Vec3 = [number, number, number];
export type PlacedModelPick = {prototype: PlacedModelPrototype} | {source: ModelAttachmentSource};

const withPick = (id: string, name: string, roomId: string, pick: PlacedModelPick, position: Vec3): MapPlacedModel =>
    'source' in pick ? createSourcePlacedModel(id, name, roomId, pick.source, position) : createPlacedModel(id, name, roomId, pick.prototype, {position});

/** 房间里放一个模型（房间零件原型或模型库模型）。 */
export function addPlacedModel(project: MapProject, roomId: string, name: string, pick: PlacedModelPick, position: Vec3): MapPlacedModel {
    const model = withPick(makePlacedModelId(), name, roomId, pick, position);
    (project.placedModels ??= []).push(model);
    return model;
}

/** 房间里放一块文字牌。 */
export function addTextSign(
    project: MapProject,
    roomId: string,
    {text, size, rotation, position}: {text: TextResourceContract; size: [number, number]; rotation: Vec3; position: Vec3}
): MapPlacedModel {
    const model = createTextSign(makePlacedModelId(), t('mapMedia.textSign'), roomId, text, size, position);
    model.rotation = [...rotation];
    (project.placedModels ??= []).push(model);
    return model;
}

/** 房间里放一块图片板；上传的图片同时登记到工程的图片表（同一张只留一份）。 */
export function addImageBoard(
    project: MapProject,
    roomId: string,
    {picture, size, rotation, position}: {picture: BoardPicture; size: [number, number]; rotation: Vec3; position: Vec3}
): MapPlacedModel {
    const model = createImageBoard(
        makePlacedModelId(),
        t('mapPlacedModel.boardName', {name: boardPictureName(picture)}),
        roomId,
        boardPictureImage(picture, size),
        position
    );
    model.rotation = [...rotation];
    (project.placedModels ??= []).push(model);
    if (picture.kind === 'upload') {
        const upload = picture.image;
        project.images = (project.images ?? []).filter(row => row.reference.id !== upload.reference.id);
        project.images.push(deepCopyForgeJson(upload));
    }
    return model;
}

const interactionName = (project: MapProject) => t('map.interactionPointLabel', {n: (project.interactionPoints ?? []).length + 1});

/** 一个已放下的模型变成交互点（外观就是这个模型）。 */
export function addInteractionToModel(
    project: MapProject,
    model: MapPlacedModel,
    prompt: TextResourceContract = defaultInteractionPrompt()
): MapInteractionPoint {
    const point = createInteractionPoint(makeInteractionPointId(), interactionName(project), model.roomId, {prompt});
    bindInteractionPointToPlacedModel(point, model);
    (project.interactionPoints ??= []).push(point);
    return point;
}

/** 房间里放一个交互设备：外观模型加一个交互点，成对写入。 */
export function addInteractionDevice(
    project: MapProject,
    roomId: string,
    name: string,
    pick: PlacedModelPick,
    position: Vec3,
    prompt: TextResourceContract = defaultInteractionPrompt()
): {model: MapPlacedModel; point: MapInteractionPoint} {
    const model = withPick(makePlacedModelId(), name, roomId, pick, position);
    const point = createInteractionPoint(makeInteractionPointId(), interactionName(project), roomId, {position, prompt});
    bindInteractionPointToPlacedModel(point, model);
    (project.placedModels ??= []).push(model);
    (project.interactionPoints ??= []).push(point);
    return {model, point};
}

/** 房间里放一个触发区。 */
export function addTriggerZone(project: MapProject, roomId: string, name: string, overrides: Partial<MapTriggerZone>): MapTriggerZone {
    const zone = createTriggerZone(makeTriggerZoneId(), name, roomId, overrides);
    (project.triggerZones ??= []).push(zone);
    return zone;
}

/** 房间里放一台关卡哨戒炮：原版哨戒炮写装备编号，自制哨戒炮带着已锁定的作品版本。 */
export function addSentry(
    project: MapProject,
    roomId: string,
    position: Vec3,
    gear: {gearId: number} | {tool: NonNullable<MapSystemObject['tool']>}
): MapSystemObject {
    const count = (project.systemObjects ?? []).filter(row => row.kind === 'sentry').length;
    const object = createSystemObject('sentry', t('mapShell.systemObjects.kinds.sentry') + ' ' + (count + 1), {roomId});
    object.position = [...position];
    if ('tool' in gear) object.tool = gear.tool;
    else setSystemValue(object, 'gearId', gear.gearId);
    (project.systemObjects ??= []).push(object);
    return object;
}

/** 房间里放一个场景扫描（原版扫描预设），返回扫描摆放的作者 id。 */
export function addSceneScan(project: MapProject, data: NativeGameData, roomId: string, scanId: number, position: number[]): string {
    const view = createNativeEditingView(project, data),
        draft = deepCopyForgeJson(view);
    const id = placeSceneScan(project, draft, data, roomId, scanId, position);
    Object.assign(project, submitNativeEdit(project, view, draft, data));
    return id;
}

/** 交互点与它的外观模型是两个运行期身份、一个作者对象。 */
export function interactionAppearance(project: MapProject, id: string): MapPlacedModel | undefined {
    const point = project.interactionPoints?.find(row => row.id === id);
    return point?.appearance ? project.placedModels?.find(row => row.id === point.appearance!.placedModelId) : undefined;
}

/** 删交互点前给作者看的影响清单；`delete` 时外观模型一并算进去。 */
export function interactionDeviceImpact(project: MapProject, id: string, appearance: 'keep' | 'delete' = 'delete', replaceWith?: string): ImpactLine[] {
    if (!project.interactionPoints?.some(row => row.id === id)) return [];
    return objectDeleteImpact(project, {id, type: 'interaction-point'}, interactionDeleteExtra(project, id, appearance), replaceWith);
}
/** 删交互点时一起删的：`delete` 时它的外观模型。 */
export function interactionDeleteExtra(project: MapProject, id: string, appearance: 'keep' | 'delete'): string[] {
    const model = interactionAppearance(project, id);
    return appearance === 'delete' && model ? [model.id] : [];
}

/** 删交互点（`delete` 时连外观模型）；给了 `replaceWith` 先把引用改到那个同类对象上。 */
export function removeInteractionDeviceInto(project: MapProject, id: string, appearance: 'keep' | 'delete', replaceWith?: string): void {
    const point = project.interactionPoints?.find(row => row.id === id);
    if (!point) throw Error(t('mapShell.transferMissing'));
    const model = interactionAppearance(project, id);
    if (appearance === 'delete' && model && (project.interactionPoints ?? []).some(row => row.id !== id && row.appearance?.placedModelId === model.id))
        throw Error(t('mapOutline.sharedAppearanceDelete'));
    removeMapObject(project, {id, type: 'interaction-point'}, interactionDeleteExtra(project, id, appearance), replaceWith, () => {
        project.interactionPoints = project.interactionPoints!.filter(row => row.id !== id);
        if (appearance === 'delete' && model) project.placedModels = project.placedModels!.filter(row => row.id !== model.id);
    });
}
