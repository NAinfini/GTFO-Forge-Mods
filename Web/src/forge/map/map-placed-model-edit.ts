import {deepCopyForgeJson} from '../json.ts';
import {Quaternion, Vector3} from 'three';
import {unityEulerDegrees, unityTurn} from '../rotation.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {customImageKey} from '../custom-image.ts';
import {roomComponentByLocator} from '../room/room-component-catalog.ts';
import {boardPictureImage, boardPictureName, boardPicturePixels, type BoardPicture} from './map-board-picture.ts';
import {defaultPlacedModelShotCollider, placedModelPrototypes, type MapPlacedModel, type PlacedModelShotCollider} from './map-placed-model.ts';
import type {MapProject} from './map-types.ts';

/** 放置模型属性页里不是单纯赋值的几项：翻面、射击碰撞、图板换图。属性页与 `model.set` 共用。 */

/** The catalog's front axis of a placed vanilla model (what the flip turns about); undefined for models without one. */
export const placedModelFront = (value: MapPlacedModel): readonly number[] | undefined =>
    value.model ? roomComponentByLocator(value.model.sourcePrefab, value.model.sourcePath)?.front : undefined;

/** Turn a placed model half round about a level axis through its collider centre, so a one-sided model faces the other way and keeps
 *  its place: about the upright when it faces sideways, about the x axis when it faces up or down. `front` is the catalog's Unity axis. */
export function flipPlacedModel(value: MapPlacedModel, front: readonly number[]): void {
    // The stored rotation is Unity Euler degrees (what the export writes), not three.js radians.
    const turn = unityTurn(value.rotation),
        centre = new Vector3(...value.collider.center)
            .multiply(new Vector3(...value.scale))
            .applyQuaternion(turn)
            .add(new Vector3(...value.position));
    const level = Math.abs(new Vector3(-front[0]!, front[1], front[2]).applyQuaternion(turn).y) < 0.7,
        axis = level ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0);
    const rotation = unityEulerDegrees(turn.premultiply(new Quaternion().setFromAxisAngle(axis, Math.PI)).toArray());
    value.position = level
        ? [2 * centre.x - value.position[0], value.position[1], 2 * centre.z - value.position[2]]
        : [value.position[0], 2 * centre.y - value.position[1], 2 * centre.z - value.position[2]];
    value.rotation = [rotation[0], rotation[1], rotation[2]];
}

/** A sign or board's rotation (Unity Euler degrees) hung flat on a wall or laid face up on the floor, turned `yaw` degrees about the upright. */
export const placedModelFacingRotation = (facing: 'wall' | 'floor' | undefined, yaw = 0): [number, number, number] =>
    facing === 'floor' ? [-90, 0, yaw] : [0, yaw, 0];

/** Which of the two plain facings a rotation is (without yaw), or 'custom' for any other turn. */
export function placedModelFacing(rotation: readonly number[]): 'wall' | 'floor' | 'custom' {
    const turn = unityTurn(rotation);
    for (const facing of ['wall', 'floor'] as const) if (turn.angleTo(unityTurn(placedModelFacingRotation(facing))) < 1e-4) return facing;
    return 'custom';
}

/** The model's own shot collider, made from the default the first time; an author change marks it manual. */
export function editPlacedModelShotCollider(value: MapPlacedModel, write: (collider: PlacedModelShotCollider) => void): void {
    const collider = (value.shotCollider ??= {
        ...defaultPlacedModelShotCollider,
        center: [...defaultPlacedModelShotCollider.center],
        size: [...defaultPlacedModelShotCollider.size]
    });
    write(collider);
}

/** Put a picture on a placed model, which becomes an image board: the board keeps its size (a new board is 2 m wide and follows the
 *  picture), an automatic name follows the picture, and an uploaded picture's snapshot is stored with the level. */
export function setBoardPicture(project: MapProject, modelId: string, picture: BoardPicture): void {
    const board = project.placedModels?.find(value => value.id === modelId);
    if (!board) throw Error(t('mapShell.transferMissing'));
    const pixels = boardPicturePixels(picture),
        pictureName = boardPictureName(picture);
    const size = board.image?.size ?? ([2, (2 * pixels.height) / pixels.width] as [number, number]);
    const priorReference = board.image?.reference,
        priorModel = board.model,
        priorPreview = board.image?.preview;
    const priorImage =
        priorReference && !priorPreview ? project.images?.find(value => customImageKey(value.reference) === customImageKey(priorReference)) : undefined;
    const defaultName = priorModel
        ? placedModelPrototypes.find(row => row.sourcePrefab === priorModel.sourcePrefab && row.sourcePath === priorModel.sourcePath)
        : undefined;
    const automatic = ['zh', 'en'].some(
        language =>
            (defaultName && board.name === t('mapInspector.placedModel.prototype.' + defaultName.id, {}, language)) ||
            (priorImage && board.name === t('mapPlacedModel.boardName', {name: priorImage.name}, language))
    );
    if (automatic) board.name = t('mapPlacedModel.boardName', {name: pictureName});
    delete board.model;
    delete board.source;
    delete board.appearance;
    delete board.sign;
    board.image = boardPictureImage(picture, size);
    board.collider = {center: [0, 0, 0], size: [size[0], size[1], 0.05]};
    if (picture.kind === 'upload') {
        const upload = picture.image;
        project.images = (project.images ?? []).filter(value => value.reference.id !== upload.reference.id);
        project.images.push(deepCopyForgeJson(upload));
    }
}
