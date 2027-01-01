import {z} from 'zod';
import {t} from '../../../shared/i18n/i18n.ts';
import {CommandFailure} from '../../lib/page-commands.ts';
import {authorText, authorTextBlank, authorTextParam, type AuthorText} from '../../text-resource.ts';
import type {NativeGameData} from '../map-native-types.ts';
import type {MapProject, MapRoom} from '../map-types.ts';
import type {ModelAttachmentSource} from '../../model-assembly.ts';
import {
    defaultPlacedModelTextStyle,
    placedModelIssues,
    placedModelProblemText,
    placedModelPrototypes,
    type MapPlacedModel,
    type PlacedModelPrototype,
    type PlacedModelTextStyle
} from '../map-placed-model.ts';
import {triggerZoneProblems, mapTriggerZoneShapes, mapTriggerZoneWhos, triggerZoneAppearanceStyles, type MapTriggerZone} from '../map-trigger-zone.ts';
import {applyInteractionPointEdit, interactionPointProblems} from '../map-interaction-point.ts';
import {systemObjectProblems, setSystemValue} from '../map-system-objects.ts';
import {deleteSceneScan, fixedScanPlacements, moveSceneScan} from '../map-scan-placement.ts';
import {sceneScanSelection} from '../map-selection.ts';
import {dropPoint, placeFixedItem} from '../map-fixed-placement.ts';
import {defaultGroundPoint} from '../map-placement-ground.ts';
import {objectDeleteImpact, removeMapObject} from '../map-object-delete.ts';
import {placementRoomFacts} from '../map-validation-placement.ts';
import {placementRoomLocatable} from '../map-room-locators.ts';
import {mapAuthoringLanguage, defaultInteractionPrompt} from '../map-authoring-language.ts';
import {
    addImageBoard,
    addInteractionDevice,
    addInteractionToModel,
    addPlacedModel,
    addSceneScan,
    addSentry,
    addTextSign,
    addTriggerZone,
    interactionDeviceImpact,
    removeInteractionDeviceInto
} from '../map-place-objects.ts';
import type {SentryToolLock} from '../map-sentry-equipment.ts';
import {changePlacedTaskDeviceRole, createPlacedTaskDevice, type TaskRolePick} from '../map-device-transactions.ts';
import {roleRoomProblem, taskDeviceKinds, taskRolesAt, type TaskDeviceKind} from '../map-task-roles.ts';
import {
    confirmParam,
    levelOf,
    levelParam,
    notFound,
    replaceWithParam,
    requireConfirmation,
    roomOf,
    type MapCommand,
    type MapCommandEnv
} from './map-command-context.ts';
import {errorMessage} from '../../json.ts';
import {base64ToBytes} from '../../base64.ts';
import {createCustomImage, CustomImageError, type CustomImage} from '../../custom-image.ts';
import type {LookArgs} from '../../enemy/commands/enemy-look-commands.ts';
import {editLook, lookParam} from './map-look-params.ts';
import {groupMaximumLength, mapObjectGroupName} from '../map-object-groups.ts';
import {ticksFromSeconds} from '../../tick-time.ts';
import {nativeSingleMax} from '../../native-single.ts';
import {editPlacedModelShotCollider, flipPlacedModel, placedModelFacingRotation, placedModelFront, setBoardPicture} from '../map-placed-model-edit.ts';

/** 地图工坊的放置类命令：模型、文字牌、图片板、交互点、触发区、哨戒炮、容器、扫描与任务设备。
 *  创建走 \`map-place-objects.ts\` / \`placeFixedItem\`（放置面板调同一份），每种配一条改（含移动）和一条删；
 *  容器与任务设备是定点物品，移动和删除用 \`item.move\` / \`item.remove\`。 */
type Vec3 = [number, number, number];
const vec3 = (description: string) => z.array(z.number().describe('Number')).min(3).max(3).describe(description);
const position = vec3('[x,y,z] in metres inside the room');
const optionalPosition = vec3('[x,y,z] in metres inside the room; omitted = a free spot on the floor of the room').optional();
const optionalRotation = vec3('[x,y,z] rotation as Unity Euler angles in degrees; omitted = none').optional();
const optionalScale = vec3('[x,y,z] scale; omitted = 1,1,1').optional();
const roomParam = z.string().describe('Room id');
const facingParam = z.enum(['wall', 'floor']).describe('wall (default) stands upright; floor lies flat').optional();
const yawParam = z.number().describe('Degrees around the vertical axis (Unity yaw); omitted = 0').optional();
// The game reads sizes as Unity floats: a size must stay above zero once rounded to Single (the smallest positive Single) and fit it.
const metres = z.number().min(1.401298464324817e-45).max(nativeSingleMax).describe('Metres');
const sizeParam = z.array(metres).min(2).max(2).describe('[width,height] in metres');
const prototypeIds = placedModelPrototypes.map(row => row.id);
const gameData = async (_args: unknown, env: {gameData(): Promise<NativeGameData>}) => env.gameData();
/** 组名：和检查面板同一个字段与同一条规整（去首尾空白，空字符串去掉组）。 */
const groupParam = z
    .string()
    .max(groupMaximumLength)
    .describe('Group name; objects with the same group are picked together by group selection and trigger source filters. Empty text removes the group')
    .optional();
function setGroup(target: {group?: string}, value: string) {
    const name = mapObjectGroupName(value);
    if (name) target.group = name;
    else delete target.group;
}

/** 能放东西的房间：起始电梯与片段房间不行（与放置面板同一条判定）。 */
function placeableRoom(project: MapProject, id: string): MapRoom {
    const room = roomOf(project, id, 'room');
    if (!placementRoomFacts(project).some(row => row.id === id && placementRoomLocatable(row)))
        throw new CommandFailure('FAILED', t('mapShell.place.roomUnavailable'), 'room');
    return room;
}
const prototypeOf = (id: string): PlacedModelPrototype =>
    placedModelPrototypes.find(row => row.id === id) ??
    (() => {
        throw notFound('Model ' + id + ' (read catalog/models)', 'model');
    })();
/** 先读好房间的地面，没给落点的放置才落在房间里的空地上；读不出时放置照常（落点退回房间平面中心，所有者裁定）。 */
export const loadFloors = async (env: MapCommandEnv, rooms: Iterable<string | undefined>) => {
    for (const room of new Set(rooms))
        if (room)
            try {
                await env.roomGround(room);
            } catch (error) {
                // The drop point falls back to the room centre (owner ruling): say why once.
                console.warn(
                    `Placement: the floor of room ${room} could not be read (${errorMessage(error)}); objects without a position go to the room centre.`
                );
            }
};
/** 没给落点的放置先读好那间房的地面（和 interaction.add 同一条路）。 */
const floorsFor = async (args: {room?: string; position?: unknown}, env: MapCommandEnv) => {
    if (args.position === undefined) await loadFloors(env, [args.room]);
};
/** 没给落点时落在房间地面的空地上：模型、字牌、图片板按房里已有几件错开；定点物品按房里已有几件错开。 */
const modelSpot = (project: MapProject, room: MapRoom) => dropPoint(room, (project.placedModels ?? []).filter(row => row.roomId === room.id).length) as Vec3;
export const itemSpot = (room: MapRoom) => dropPoint(room, room.fixedItems?.length ?? 0) as Vec3;
/** 文字颜色、字号、行宽、底色、底色不透明度与留白：和检查面板同一个字段，给的几项盖在现有（或默认）样式上，再按存档规则核对。 */
const textStyleParam = z
    .strictObject({
        color: z.string().describe('Text colour #rrggbb').optional(),
        fontSize: z.number().min(0).describe('Font size; the default is 3').optional(),
        lineWidth: z.number().min(0.01).describe('Line width in metres before the text wraps').optional(),
        backgroundColor: z.string().describe('Background colour #rrggbb').optional(),
        backgroundOpacity: z.number().min(0).max(1).describe('Background opacity, 0 = no background, 1 = opaque').optional(),
        backgroundPadding: z.number().min(0).describe('Metres of background around the text').optional()
    })
    .describe('Text colours and size, as the inspector sets them; only the given fields change');
type TextStyleArg = Partial<PlacedModelTextStyle>;
function setTextStyle(model: MapPlacedModel, patch: TextStyleArg) {
    const next = {...(model.textStyle ?? {...defaultPlacedModelTextStyle, ...(model.sign ? {backgroundOpacity: 1} : {})}), ...patch};
    const problems = placedModelIssues({placedModels: [{...model, textStyle: next}]}).filter(row => row.path.startsWith('textStyle'));
    if (problems.length) throw new CommandFailure('BAD_ARGS', problems.map(row => placedModelProblemText(row)).join(' '), 'textStyle');
    model.textStyle = next;
}
/** 房间里放一个交互装置：interaction.add 与机关表单的「放一个」共用；不给外观就用默认的控制台；不给位置就落在房间里一块露天的地面上。
 *  交互点要玩家走过去按住，落在地板下或机器里就用不了：找不到这样的点时拒绝（`interaction_floor_missing`），不退回房间中心。 */
export function placeInteractionDevice(
    project: MapProject,
    roomId: string,
    position?: Vec3,
    text = defaultInteractionPrompt(),
    look: Look = {prototype: prototypeOf('station-control')}
) {
    const room = placeableRoom(project, roomId);
    let spot = position;
    if (!spot)
        try {
            spot = defaultGroundPoint(room, undefined, (project.interactionPoints ?? []).filter(row => row.roomId === roomId).length);
        } catch {
            throw failPlacement(Error('interaction_floor_missing'), 'position');
        }
    return addInteractionDevice(project, roomId, t('mapAdd.interaction'), look, spot, text).point;
}
const modelName = (prototype: PlacedModelPrototype) => t('mapInspector.placedModel.prototype.' + prototype.id);
const modelOf = (project: MapProject, id: string, path = 'id'): MapPlacedModel =>
    (project.placedModels ?? []).find(row => row.id === id) ??
    (() => {
        throw notFound('Model ' + id, path);
    })();
const failPlacement = (error: unknown, path: string) => {
    const codes = errorMessage(error)
        .split(',')
        .map(code => code.trim());
    return new CommandFailure(
        'FAILED',
        codes.every(code => /^[a-z_]+$/.test(code)) ? codes.map(code => t('mapProject.' + code, {amount: '', door: ''})).join(' ') : codes.join(', '),
        path
    );
};

// ---- 模型、文字牌、图片板 ----
const sourceParam = z
    .string()
    .describe("A model from the model library or one of the player's saved models (read catalog/modelSources for the ids); instead of model")
    .optional();
/** 模型的两种来源二选一：房间零件（model）或模型库/本机模型（source）；来源快照就绪后命令才提交。 */
type Look = {prototype: PlacedModelPrototype} | {source: ModelAttachmentSource};
const lookOf = async (args: {model?: string; source?: string}, env: MapCommandEnv, fallback?: string): Promise<Look> => {
    if (args.model !== undefined && args.source !== undefined) throw new CommandFailure('BAD_ARGS', 'Give model or source, not both', 'source');
    if (args.source !== undefined) return {source: await env.modelSource(args.source)};
    const id = args.model ?? fallback;
    if (id === undefined) throw new CommandFailure('BAD_ARGS', 'Give model or source', 'model');
    return {prototype: prototypeOf(id)};
};
const lookName = (look: Look) =>
    'prototype' in look ? modelName(look.prototype) : look.source.kind === 'composed' ? look.source.snapshot.name : look.source.locator.resourceName;
const modelPlace: MapCommand = {
    id: 'model.place',
    workshop: 'map',
    summary:
        'Place a model in a room: a room-part model (model, read catalog/models) or a model from the model library or a saved model of the player (source, read catalog/modelSources); returns the model id. Models carry a text label only through model.set.',
    params: z.strictObject({
        level: levelParam,
        room: roomParam,
        model: z.enum(prototypeIds).describe('Room-part model id (read catalog/models)').optional(),
        source: sourceParam,
        name: z.string().describe('Name; omitted = the model name').optional(),
        position: optionalPosition,
        rotation: optionalRotation,
        scale: optionalScale
    }),
    example: {room: '<room id>', model: 'station-control', position: [0, 0, 0]},
    prepare: async (args: {room: string; model?: string; source?: string; position?: Vec3}, env: MapCommandEnv) => {
        await floorsFor(args, env);
        return lookOf(args, env);
    },
    run: (
        draft,
        args: {level?: string; room: string; model?: string; source?: string; name?: string; position?: Vec3; rotation?: Vec3; scale?: Vec3},
        _env,
        look: Look
    ) => {
        const project = levelOf(draft, args.level);
        const room = placeableRoom(project, args.room);
        const model = addPlacedModel(project, args.room, args.name ?? lookName(look), look, args.position ?? modelSpot(project, room));
        if (args.rotation) model.rotation = [...args.rotation];
        if (args.scale) model.scale = [...args.scale];
        draft.focus?.(args.level, {type: 'model', id: model.id, roomId: model.roomId});
        return {id: model.id};
    }
};
const signAdd: MapCommand = {
    id: 'sign.add',
    workshop: 'map',
    summary: 'Place a text sign in a room; returns the model id. Change its text, colours, size or pose later with model.set.',
    params: z.strictObject({
        level: levelParam,
        room: roomParam,
        text: authorTextParam('The sign text'),
        size: sizeParam.describe('[width,height] in metres; omitted = [2,1]').optional(),
        position: optionalPosition,
        facing: facingParam,
        yaw: yawParam,
        textStyle: textStyleParam.optional()
    }),
    example: {room: '<room id>', text: 'DANGER', position: [0, 1.5, 0]},
    prepare: floorsFor,
    run: (
        draft,
        args: {
            level?: string;
            room: string;
            text: AuthorText;
            size?: [number, number];
            position?: Vec3;
            facing?: 'wall' | 'floor';
            yaw?: number;
            textStyle?: TextStyleArg;
        }
    ) => {
        const project = levelOf(draft, args.level);
        const room = placeableRoom(project, args.room);
        if (authorTextBlank(args.text)) throw new CommandFailure('BAD_ARGS', 'text is empty', 'text');
        const model = addTextSign(project, args.room, {
            text: authorText(args.text, mapAuthoringLanguage()),
            size: args.size ?? [2, 1],
            rotation: placedModelFacingRotation(args.facing, args.yaw),
            position: args.position ?? modelSpot(project, room)
        });
        if (args.textStyle) setTextStyle(model, args.textStyle);
        draft.focus?.(args.level, {type: 'model', id: model.id, roomId: model.roomId});
        return {id: model.id};
    }
};
const pictureFileParam = z.string().describe('A new picture: the content of a PNG, JPEG or WebP file as base64 text; instead of image').optional();
const pictureNameParam = z.string().describe('Name of the new picture, with file').optional();
type PictureFileArgs = {file?: string; name?: string};
/** The picture of a `file` argument, checked and measured as the picture dialog does. */
async function uploadedPicture({file, name}: PictureFileArgs): Promise<CustomImage | null> {
    if (file === undefined) return null;
    try {
        return await createCustomImage({name: name?.trim() || t('customImage.defaultName'), bytes: base64ToBytes(file)});
    } catch (error) {
        throw new CommandFailure('BAD_ARGS', error instanceof CustomImageError ? t(('customImage.error.' + error.code) as never) : errorMessage(error), 'file');
    }
}
const imageBoardAdd: MapCommand = {
    id: 'imageBoard.add',
    workshop: 'map',
    summary:
        'Place a board showing a picture: file uploads a new one (kept in the level; catalog/images then lists it), image takes one already in the level. Returns the model id. The height follows the picture unless given.',
    params: z.strictObject({
        level: levelParam,
        room: roomParam,
        image: z.string().describe('Picture id (read catalog/images); instead of file').optional(),
        file: pictureFileParam,
        name: pictureNameParam,
        width: metres.describe('Board width in metres'),
        height: metres.describe('Board height in metres; omitted = keeps the picture proportions').optional(),
        position: optionalPosition,
        facing: facingParam,
        yaw: yawParam
    }),
    example: {room: '<room id>', image: '<picture id>', width: 2},
    prepare: async (args: {room: string; position?: Vec3; image?: string} & PictureFileArgs, env: MapCommandEnv) => {
        if ((args.image === undefined) === (args.file === undefined)) throw new CommandFailure('BAD_ARGS', 'Give image or file, one of them', 'image');
        await floorsFor(args, env);
        return uploadedPicture(args);
    },
    run: (
        draft,
        args: {level?: string; room: string; image?: string; width: number; height?: number; position?: Vec3; facing?: 'wall' | 'floor'; yaw?: number},
        _env,
        uploaded: CustomImage | null
    ) => {
        const project = levelOf(draft, args.level);
        const room = placeableRoom(project, args.room);
        const image = uploaded ?? (project.images ?? []).find(row => row.reference.id === args.image);
        if (!image) throw notFound('Picture ' + args.image + ' (read catalog/images)', 'image');
        const model = addImageBoard(project, args.room, {
            picture: {kind: 'upload', image},
            size: [args.width, args.height ?? (args.width * image.height) / image.width],
            rotation: placedModelFacingRotation(args.facing, args.yaw),
            position: args.position ?? modelSpot(project, room)
        });
        draft.focus?.(args.level, {type: 'model', id: model.id, roomId: model.roomId});
        return {id: model.id};
    }
};
const modelSet: MapCommand = {
    id: 'model.set',
    workshop: 'map',
    summary:
        'Change a placed model, sign or image board: move it to a room or position, rotate or scale it, rename it, set its group name, change its text label and its colours, resize a sign or board, put a picture on it, change its colour and glow (look), flip it, or change its collision box and the box shots hit. Only the given fields change.',
    params: z.strictObject({
        level: levelParam,
        id: z.string().describe('Model id (model.place, sign.add or imageBoard.add return it)'),
        name: z.string().describe('New name').optional(),
        group: groupParam,
        source: sourceParam.describe(
            "Swap the look for a model from the model library or the player's saved models (catalog/modelSources); a sign or image board becomes that model"
        ),
        room: roomParam.describe('Move to this room').optional(),
        position: vec3('[x,y,z] in metres inside the room').optional(),
        rotation: optionalRotation,
        scale: optionalScale,
        text: authorTextParam('Sign text, or the label shown on a model; an empty text removes the label of a model (a sign needs text)').optional(),
        size: sizeParam.describe('[width,height] in metres, for a sign or an image board').optional(),
        textStyle: textStyleParam.optional(),
        image: z.string().describe('Show this picture (catalog/images): the model becomes an image board, as the inspector\'s "Change picture"').optional(),
        file: pictureFileParam,
        look: lookParam,
        flip: z
            .literal(true)
            .describe("Turn a one-sided vanilla model half round so it faces the other way, keeping its place (the inspector's Flip)")
            .optional(),
        collider: z
            .strictObject({center: vec3('[x,y,z] centre in metres').optional(), size: vec3('[x,y,z] size in metres').optional()})
            .describe('The collision box players walk against; only the given part changes')
            .optional(),
        shotCollider: z
            .strictObject({
                enabled: z.boolean().describe('Whether shots hit the model (needed by a "when shot" behavior)').optional(),
                center: vec3('[x,y,z] centre in metres').optional(),
                size: vec3('[x,y,z] size in metres').optional()
            })
            .describe('The box shots hit; only the given part changes')
            .optional()
    }),
    example: {id: '<model id>', position: [1, 0, 1]},
    prepare: async (args: {source?: string; image?: string} & PictureFileArgs, env: MapCommandEnv) => {
        if ([args.source, args.image, args.file].filter(value => value !== undefined).length > 1)
            throw new CommandFailure('BAD_ARGS', 'Give one of source, image and file', 'image');
        return {source: args.source === undefined ? null : await env.modelSource(args.source), uploaded: await uploadedPicture(args)};
    },
    run: (
        draft,
        args: {
            level?: string;
            id: string;
            name?: string;
            look?: LookArgs;
            group?: string;
            source?: string;
            room?: string;
            position?: Vec3;
            rotation?: Vec3;
            scale?: Vec3;
            text?: AuthorText;
            size?: [number, number];
            textStyle?: TextStyleArg;
            image?: string;
            flip?: true;
            collider?: {center?: Vec3; size?: Vec3};
            shotCollider?: {enabled?: boolean; center?: Vec3; size?: Vec3};
        },
        _env,
        {source, uploaded}: {source: ModelAttachmentSource | null; uploaded: CustomImage | null}
    ) => {
        const project = levelOf(draft, args.level),
            model = modelOf(project, args.id);
        if (uploaded || args.image !== undefined) {
            const image = uploaded ?? (project.images ?? []).find(row => row.reference.id === args.image);
            if (!image) throw notFound('Picture ' + args.image + ' (read catalog/images)', 'image');
            setBoardPicture(project, model.id, {kind: 'upload', image});
        }
        if (source) {
            delete model.model;
            delete model.image;
            delete model.sign;
            model.source = source;
        }
        if (args.look) {
            if (!model.source) throw new CommandFailure('BAD_ARGS', 'look is for a library or saved model (source)', 'look');
            editLook(model, args.look);
        }
        if (args.room !== undefined) {
            placeableRoom(project, args.room);
            model.roomId = args.room;
        }
        if (args.name !== undefined) model.name = args.name;
        if (args.group !== undefined) setGroup(model, args.group);
        if (args.position) model.position = [...args.position];
        if (args.rotation) model.rotation = [...args.rotation];
        if (args.scale) model.scale = [...args.scale];
        if (args.text !== undefined) {
            if (authorTextBlank(args.text)) {
                if (model.sign) throw new CommandFailure('BAD_ARGS', 'A sign needs text', 'text');
                delete model.text;
                delete model.textStyle;
            } else model.text = authorText(args.text, model.text?.primaryLanguage ?? mapAuthoringLanguage());
        }
        if (args.size) {
            const [width, height] = args.size;
            if (model.sign) {
                model.sign.size = [width, height];
                model.collider = {center: [...model.collider.center], size: [width, height, model.collider.size[2]]};
            } else if (model.image) {
                model.image.size = [width, height];
                model.collider = {center: [...model.collider.center], size: [width, height, model.collider.size[2]]};
            } else throw new CommandFailure('BAD_ARGS', 'size applies to signs and image boards only', 'size');
        }
        if (args.textStyle) setTextStyle(model, args.textStyle);
        if (args.flip) {
            const front = placedModelFront(model);
            if (!front) throw new CommandFailure('BAD_ARGS', 'Only a vanilla model with a known front can be flipped', 'flip');
            flipPlacedModel(model, front);
        }
        if (args.collider) {
            const {center, size} = args.collider;
            model.collider = {center: [...(center ?? model.collider.center)] as Vec3, size: [...(size ?? model.collider.size)] as Vec3};
        }
        if (args.shotCollider) {
            const {enabled, center, size} = args.shotCollider;
            editPlacedModelShotCollider(model, value => {
                if (enabled !== undefined) value.enabled = enabled;
                if (center) value.center = [...center] as Vec3;
                if (size) value.size = [...size] as Vec3;
                value.manual = true;
            });
        }
        draft.focus?.(args.level, {type: 'model', id: model.id, roomId: model.roomId});
        return {id: model.id, collider: model.collider, shotCollider: model.shotCollider ?? null};
    }
};
const modelRemove: MapCommand = {
    id: 'model.remove',
    workshop: 'map',
    summary: 'Delete a placed model, sign or image board. Interaction points that use it as their look keep working without it.',
    params: z.strictObject({level: levelParam, id: z.string().describe('Model id'), replaceWith: replaceWithParam, confirm: confirmParam}),
    example: {id: '<model id>'},
    run: (draft, args: {level?: string; id: string; replaceWith?: string; confirm?: string[]}) => {
        const project = levelOf(draft, args.level),
            selection = {type: 'model', id: args.id};
        modelOf(project, args.id);
        requireConfirmation(objectDeleteImpact(project, selection, [], args.replaceWith), args.confirm);
        removeMapObject(project, selection, [], args.replaceWith, () => {
            project.placedModels = (project.placedModels ?? []).filter(row => row.id !== args.id);
            // The impact said those interaction points need another look: they lose this one and stay where they are.
            for (const point of project.interactionPoints ?? []) if (point.appearance?.placedModelId === args.id) delete point.appearance;
        });
    }
};

// ---- 交互点 ----
const prompt = (text: AuthorText) => authorText(text, mapAuthoringLanguage());
const interactionAdd: MapCommand = {
    id: 'interaction.add',
    workshop: 'map',
    summary:
        'Add an interaction point players can hold a button on. Either place a new device (model, with position) in a room, or turn an already placed model into one (existingModel). Returns the interaction id; attach what it does as behavior.',
    params: z.strictObject({
        level: levelParam,
        room: roomParam.describe('Room id (needed unless existingModel is given)').optional(),
        model: z.enum(prototypeIds).describe('Look of a new device (catalog/models); omitted = station-control').optional(),
        source: sourceParam.describe("Look of a new device from the model library or the player's saved models (catalog/modelSources); instead of model"),
        existingModel: z.string().describe('Id of a placed model to use as the look instead of creating one').optional(),
        position: vec3('[x,y,z] in metres inside the room; omitted = a free spot on the floor of the room').optional(),
        prompt: authorTextParam('Text shown to the player; omitted = the default prompt').optional()
    }),
    example: {room: '<room id>', position: [0, 0, 0]},
    prepare: async (args: {room?: string; model?: string; source?: string; existingModel?: string; position?: Vec3}, env: MapCommandEnv) => {
        if (args.existingModel !== undefined) return null;
        if (args.position === undefined) await loadFloors(env, [args.room]);
        return lookOf(args, env, 'station-control');
    },
    run: (
        draft,
        args: {level?: string; room?: string; model?: string; source?: string; existingModel?: string; position?: Vec3; prompt?: AuthorText},
        _env,
        look: Look | null
    ) => {
        const project = levelOf(draft, args.level),
            text = args.prompt === undefined ? defaultInteractionPrompt() : prompt(args.prompt);
        if (args.existingModel !== undefined) {
            if (args.room !== undefined || args.model !== undefined || args.source !== undefined || args.position !== undefined)
                throw new CommandFailure('BAD_ARGS', 'existingModel cannot be combined with room, model, source or position', 'existingModel');
            const model = modelOf(project, args.existingModel, 'existingModel');
            if ((project.interactionPoints ?? []).some(row => row.appearance?.placedModelId === model.id))
                throw new CommandFailure('FAILED', 'That model already is an interaction point', 'existingModel');
            const point = addInteractionToModel(project, model, text);
            draft.focus?.(args.level, {type: 'interaction-point', id: point.id, roomId: point.roomId});
            return {id: point.id};
        }
        if (!args.room) throw new CommandFailure('BAD_ARGS', 'room is required', 'room');
        const point = placeInteractionDevice(project, args.room, args.position, text, look!);
        draft.focus?.(args.level, {type: 'interaction-point', id: point.id, roomId: point.roomId});
        return {id: point.id, model: point.appearance?.placedModelId};
    }
};
const interactionSet: MapCommand = {
    id: 'interaction.set',
    workshop: 'map',
    summary:
        'Change an interaction point: its name, prompt text, hold time in seconds, whether it can be used from the start, its group name, or move it to a room or position (a point with a model look follows the model; move the model with model.set). Only the given fields change.',
    params: z.strictObject({
        level: levelParam,
        id: z.string().describe('Interaction id'),
        name: z.string().describe('New name').optional(),
        prompt: authorTextParam('New prompt text').optional(),
        duration: z.number().int().min(1).max(2147483647).describe('Hold time in seconds').optional(),
        enabled: z.boolean().describe('false = cannot be used when the level starts until a behavior turns it on; true (default) = usable').optional(),
        group: groupParam,
        room: roomParam.describe('Move to this room').optional(),
        position: vec3('[x,y,z] in metres inside the room').optional(),
        rotation: optionalRotation
    }),
    example: {id: '<interaction id>', duration: 5},
    run: (
        draft,
        args: {
            level?: string;
            id: string;
            name?: string;
            prompt?: AuthorText;
            duration?: number;
            enabled?: boolean;
            group?: string;
            room?: string;
            position?: Vec3;
            rotation?: Vec3;
        }
    ) => {
        const project = levelOf(draft, args.level),
            point = (project.interactionPoints ?? []).find(row => row.id === args.id);
        if (!point) throw notFound('Interaction point ' + args.id, 'id');
        if (args.room !== undefined) placeableRoom(project, args.room);
        const next = {
            ...point,
            ...(args.name !== undefined ? {name: args.name} : {}),
            ...(args.prompt !== undefined ? {prompt: prompt(args.prompt)} : {}),
            ...(args.duration !== undefined ? {duration: ticksFromSeconds(args.duration)} : {}),
            ...(args.room !== undefined ? {roomId: args.room} : {}),
            ...(args.position ? {position: [...args.position] as Vec3} : {}),
            ...(args.rotation ? {rotation: [...args.rotation] as Vec3} : {})
        };
        // Same storage as the inspector: usable and ungrouped are the absent fields.
        if (args.enabled === true) delete next.enabled;
        else if (args.enabled === false) next.enabled = false;
        if (args.group !== undefined) setGroup(next, args.group);
        const problems = interactionPointProblems(
            next,
            new Map(placementRoomFacts(project).map(row => [row.id, row])),
            new Set((project.placedModels ?? []).map(row => row.id))
        ).filter(row => row.code !== 'appearance_missing');
        if (problems.length) throw new CommandFailure('BAD_ARGS', problems.map(row => row.path + ': ' + row.code).join('; '), problems[0]!.path);
        applyInteractionPointEdit(point, next);
        draft.focus?.(args.level, {type: 'interaction-point', id: point.id, roomId: point.roomId});
        return {id: point.id};
    }
};
const interactionRemove: MapCommand = {
    id: 'interaction.remove',
    workshop: 'map',
    summary: 'Delete an interaction point. Its look model stays unless deleteModel is true.',
    params: z.strictObject({
        level: levelParam,
        id: z.string().describe('Interaction id'),
        deleteModel: z.boolean().describe('Also delete its look model; default false').optional(),
        replaceWith: replaceWithParam,
        confirm: confirmParam
    }),
    example: {id: '<interaction id>'},
    run: (draft, args: {level?: string; id: string; deleteModel?: boolean; replaceWith?: string; confirm?: string[]}) => {
        const project = levelOf(draft, args.level);
        if (!(project.interactionPoints ?? []).some(row => row.id === args.id)) throw notFound('Interaction point ' + args.id, 'id');
        const appearance = args.deleteModel ? 'delete' : 'keep';
        requireConfirmation(interactionDeviceImpact(project, args.id, appearance, args.replaceWith), args.confirm);
        try {
            removeInteractionDeviceInto(project, args.id, appearance, args.replaceWith);
        } catch (error) {
            throw new CommandFailure('FAILED', errorMessage(error), 'id');
        }
    }
};

// ---- 触发区 ----
const triggerFields = {
    shape: z.enum(mapTriggerZoneShapes).describe('box (default), sphere, capsule or cylinder').optional(),
    size: vec3('[x,y,z] full size in metres: a box uses all three, a sphere only x (the diameter), a capsule x (diameter) and y (total height)').optional(),
    rotation: optionalRotation,
    who: z.enum(mapTriggerZoneWhos).describe('Who sets it off: player, enemy or both (default)').optional(),
    blocksPlayers: z.boolean().describe('Players cannot walk through it; default false').optional()
} as const;
type TriggerFields = {shape?: MapTriggerZone['shape']; size?: Vec3; rotation?: Vec3; who?: MapTriggerZone['who']; blocksPlayers?: boolean};
const triggerAdd: MapCommand = {
    id: 'trigger.add',
    workshop: 'map',
    summary: 'Place an invisible trigger zone in a room that reports when players or enemies enter it; returns the zone id. Attach what happens as behavior.',
    params: z.strictObject({
        level: levelParam,
        room: roomParam,
        name: z.string().describe('Name; omitted = a default name').optional(),
        position: optionalPosition,
        ...triggerFields
    }),
    example: {room: '<room id>', shape: 'sphere', size: [4, 4, 4]},
    prepare: floorsFor,
    run: (draft, args: {level?: string; room: string; name?: string; position?: Vec3} & TriggerFields) => {
        const project = levelOf(draft, args.level);
        const room = placeableRoom(project, args.room);
        const zone = addTriggerZone(project, args.room, args.name ?? t('mapAdd.trigger'), {
            position: args.position ?? (dropPoint(room, (project.triggerZones ?? []).filter(row => row.roomId === args.room).length) as Vec3),
            shape: args.shape,
            size: args.size,
            rotation: args.rotation,
            who: args.who,
            blocksPlayers: args.blocksPlayers
        });
        draft.focus?.(args.level, {type: 'trigger-zone', id: zone.id, roomId: zone.roomId});
        return {id: zone.id};
    }
};
const triggerSet: MapCommand = {
    id: 'trigger.set',
    workshop: 'map',
    summary:
        'Change a trigger zone: move it, resize or reshape it, change who sets it off, switch it on or off, show or hide it, or give it a coloured look. Only the given fields change.',
    params: z.strictObject({
        level: levelParam,
        id: z.string().describe('Trigger zone id'),
        name: z.string().describe('New name').optional(),
        room: roomParam.describe('Move to this room').optional(),
        position: vec3('[x,y,z] in metres inside the room').optional(),
        ...triggerFields,
        enabled: z.boolean().describe('Whether it reacts at all').optional(),
        visible: z.boolean().describe('Whether players see it in the game').optional(),
        appearance: z
            .strictObject({
                style: z.enum(triggerZoneAppearanceStyles).describe('outline, solid or sensor'),
                color: z.string().describe('#RRGGBB'),
                // 游戏按 Single 读；不透明度 0–1、发光 0–4 之外照样加载，只是画出来饱和（检查面板给提示）。
                opacity: z.number().min(-nativeSingleMax).max(nativeSingleMax).describe('0 to 1; outside that the look saturates'),
                glow: z.number().min(-nativeSingleMax).max(nativeSingleMax).describe('0 = none; above 4 the colour no longer brightens')
            })
            .describe('Coloured look in the game')
            .optional()
    }),
    example: {id: '<trigger id>', who: 'player'},
    run: (
        draft,
        args: {
            level?: string;
            id: string;
            name?: string;
            room?: string;
            position?: Vec3;
            enabled?: boolean;
            visible?: boolean;
            appearance?: NonNullable<MapTriggerZone['appearance']>;
        } & TriggerFields
    ) => {
        const project = levelOf(draft, args.level),
            zone = (project.triggerZones ?? []).find(row => row.id === args.id);
        if (!zone) throw notFound('Trigger zone ' + args.id, 'id');
        if (args.room !== undefined) {
            placeableRoom(project, args.room);
            zone.roomId = args.room;
        }
        if (args.name !== undefined) zone.name = args.name;
        if (args.position) zone.position = [...args.position];
        if (args.shape) zone.shape = args.shape;
        if (args.size) zone.size = [...args.size];
        if (args.rotation) zone.rotation = [...args.rotation];
        if (args.who) zone.who = args.who;
        if (args.blocksPlayers !== undefined) zone.blocksPlayers = args.blocksPlayers;
        if (args.enabled !== undefined) zone.enabled = args.enabled;
        if (args.visible !== undefined) zone.visible = args.visible;
        if (args.appearance) zone.appearance = {...args.appearance};
        const problems = triggerZoneProblems(zone).filter(row => row.severity !== 'note');
        if (problems.length) throw new CommandFailure('BAD_ARGS', problems.map(row => row.path + ': ' + row.code).join('; '), problems[0]!.path);
        draft.focus?.(args.level, {type: 'trigger-zone', id: zone.id, roomId: zone.roomId});
        return {id: zone.id};
    }
};
const triggerRemove: MapCommand = {
    id: 'trigger.remove',
    workshop: 'map',
    summary: 'Delete a trigger zone.',
    params: z.strictObject({level: levelParam, id: z.string().describe('Trigger zone id'), replaceWith: replaceWithParam, confirm: confirmParam}),
    example: {id: '<trigger id>'},
    run: (draft, args: {level?: string; id: string; replaceWith?: string; confirm?: string[]}) => {
        const project = levelOf(draft, args.level),
            selection = {type: 'trigger-zone', id: args.id};
        if (!(project.triggerZones ?? []).some(row => row.id === args.id)) throw notFound('Trigger zone ' + args.id, 'id');
        requireConfirmation(objectDeleteImpact(project, selection, [], args.replaceWith), args.confirm);
        removeMapObject(project, selection, [], args.replaceWith, () => {
            project.triggerZones = (project.triggerZones ?? []).filter(row => row.id !== args.id);
        });
    }
};

// ---- 哨戒炮 ----
/** 哨戒炮的炮：原版装备编号（gear）或作者自己的哨戒炮工具作品（tool，锁定当前版本）二选一；就绪后命令才提交。 */
const gearOf = async (
    args: {gear?: number; tool?: string},
    env: MapCommandEnv,
    required: boolean
): Promise<{gearId: number} | {tool: SentryToolLock} | null> => {
    if (args.gear !== undefined && args.tool !== undefined) throw new CommandFailure('BAD_ARGS', 'Give gear or tool, not both', 'tool');
    if (args.gear === undefined && args.tool === undefined) {
        if (required) throw new CommandFailure('BAD_ARGS', 'Give gear or tool', 'gear');
        return null;
    }
    const gear = await env.sentryGear();
    if (args.gear !== undefined) {
        if (!gear.vanilla.some(row => row.id === args.gear)) throw notFound('Sentry ' + args.gear + ' (read catalog/sentries)', 'gear');
        return {gearId: args.gear};
    }
    const mine = gear.mine.find(row => row.key === args.tool);
    if (!mine) throw notFound('Sentry tool ' + args.tool + ' (read catalog/sentries)', 'tool');
    return {tool: structuredClone(mine.lock)};
};
const toolParam = z.string().describe("One of the player's own sentry tools (read catalog/sentries, list mine); instead of gear").optional();
const sentryAdd: MapCommand = {
    id: 'sentry.add',
    workshop: 'map',
    summary: 'Place a level sentry gun in a room (read catalog/sentries for the gun ids); returns the sentry id.',
    params: z.strictObject({
        level: levelParam,
        room: roomParam,
        gear: z.number().int().min(1).describe('Vanilla sentry gun id (read catalog/sentries)').optional(),
        tool: toolParam,
        position: optionalPosition
    }),
    example: {room: '<room id>', gear: 1, position: [0, 0, 0]},
    prepare: async (args: {room: string; gear?: number; tool?: string; position?: Vec3}, env: MapCommandEnv) => {
        await floorsFor(args, env);
        return gearOf(args, env, true);
    },
    run: (
        draft,
        args: {level?: string; room: string; gear?: number; tool?: string; position?: Vec3},
        _env,
        pick: {gearId: number} | {tool: SentryToolLock} | null
    ) => {
        const project = levelOf(draft, args.level);
        const room = placeableRoom(project, args.room),
            taken = (project.systemObjects ?? []).filter(row => row.roomId === args.room).length;
        const object = addSentry(project, room.id, args.position ?? (dropPoint(room, taken) as Vec3), pick!);
        draft.focus?.(args.level, {type: 'system-object', id: object.id, roomId: object.roomId});
        return {id: object.id};
    }
};
const sentryOf = (project: MapProject, id: string) =>
    (project.systemObjects ?? []).find(row => row.id === id && row.kind === 'sentry') ??
    (() => {
        throw notFound('Sentry ' + id, 'id');
    })();
const sentrySet: MapCommand = {
    id: 'sentry.set',
    workshop: 'map',
    summary: 'Change a level sentry gun: rename it, swap its gun, or move it to a room or position. Only the given fields change.',
    params: z.strictObject({
        level: levelParam,
        id: z.string().describe('Sentry id'),
        name: z.string().describe('New name').optional(),
        gear: z.number().int().min(1).describe('Vanilla sentry gun id (read catalog/sentries)').optional(),
        tool: toolParam,
        room: roomParam.describe('Move to this room').optional(),
        position: vec3('[x,y,z] in metres inside the room').optional()
    }),
    example: {id: '<sentry id>', position: [1, 0, 0]},
    prepare: (args: {gear?: number; tool?: string}, env: MapCommandEnv) => gearOf(args, env, false),
    run: (
        draft,
        args: {level?: string; id: string; name?: string; gear?: number; tool?: string; room?: string; position?: Vec3},
        _env,
        pick: {gearId: number} | {tool: SentryToolLock} | null
    ) => {
        const project = levelOf(draft, args.level),
            object = sentryOf(project, args.id);
        if (args.room !== undefined) {
            placeableRoom(project, args.room);
            object.roomId = args.room;
        }
        if (args.name !== undefined) object.name = args.name;
        if (args.position) object.position = [...args.position];
        if (pick && 'gearId' in pick) {
            delete object.tool;
            setSystemValue(object, 'gearId', pick.gearId);
        } else if (pick) {
            object.tool = pick.tool;
            delete object.values.gearId;
        }
        const problems = systemObjectProblems(object, {rooms: new Set(project.rooms.map(row => row.id)), zones: new Set(project.zones.map(row => row.id))});
        if (problems.length) throw new CommandFailure('BAD_ARGS', problems.map(row => row.path + ': ' + row.code).join('; '), problems[0]!.path);
        draft.focus?.(args.level, {type: 'system-object', id: object.id, roomId: object.roomId});
        return {id: object.id};
    }
};
const sentryRemove: MapCommand = {
    id: 'sentry.remove',
    workshop: 'map',
    summary: 'Delete a level sentry gun.',
    params: z.strictObject({level: levelParam, id: z.string().describe('Sentry id'), replaceWith: replaceWithParam, confirm: confirmParam}),
    example: {id: '<sentry id>'},
    run: (draft, args: {level?: string; id: string; replaceWith?: string; confirm?: string[]}) => {
        const project = levelOf(draft, args.level),
            selection = {type: 'system-object', id: args.id};
        sentryOf(project, args.id);
        requireConfirmation(objectDeleteImpact(project, selection, [], args.replaceWith), args.confirm);
        removeMapObject(project, selection, [], args.replaceWith, () => {
            project.systemObjects = (project.systemObjects ?? []).filter(row => row.id !== args.id);
            if (!project.systemObjects.length) delete project.systemObjects;
        });
    }
};

// ---- 容器 ----
const containerAdd: MapCommand = {
    id: 'container.add',
    workshop: 'map',
    summary: 'Place a storage container (box or locker) in a room; returns the item id (move or delete it with item.move / item.remove).',
    params: z.strictObject({
        level: levelParam,
        room: roomParam,
        type: z.enum(['box', 'locker']).describe('box or locker (catalog/containers)'),
        position: optionalPosition,
        yaw: yawParam
    }),
    example: {room: '<room id>', type: 'locker', position: [0, 0, 0]},
    prepare: floorsFor,
    run: (draft, args: {level?: string; room: string; type: 'box' | 'locker'; position?: Vec3; yaw?: number}) => {
        const project = levelOf(draft, args.level),
            room = placeableRoom(project, args.room);
        let id: string;
        try {
            id = placeFixedItem(project, args.room, {kind: 'container', containerType: args.type}, args.position ?? itemSpot(room));
        } catch (error) {
            throw failPlacement(error, 'position');
        }
        if (args.yaw !== undefined) room.fixedItems!.find(row => row.id === id)!.yaw = args.yaw;
        draft.focus?.(args.level, {type: 'fixed-item', id, roomId: room.id});
        return {id};
    }
};

// ---- 扫描 ----
const scanAdd: MapCommand = {
    id: 'scan.add',
    workshop: 'map',
    summary:
        'Place a bioscan (a scene scan) on the floor of a room using a vanilla scan preset (read catalog/scans for the ids); returns the scan id. Attach what starts it and what it does when done as behavior.',
    params: z.strictObject({
        level: levelParam,
        room: roomParam,
        scan: z.number().int().min(1).describe('Scan preset id (read catalog/scans)'),
        position: position.describe('[x,y,z] in metres on the floor of the room: a point of map_read "floor/<room id>"; a spot without floor is refused')
    }),
    example: {room: '<room id>', scan: 1, position: [0, 0, 0]},
    prepare: async (args: {room: string}, env: MapCommandEnv) => {
        await env.roomGround(args.room);
        return env.gameData();
    },
    run: (draft, args: {level?: string; room: string; scan: number; position: Vec3}, _env, data: NativeGameData) => {
        const project = levelOf(draft, args.level);
        const room = placeableRoom(project, args.room);
        try {
            const id = addSceneScan(project, data, room.id, args.scan, args.position);
            draft.focus?.(args.level, map => sceneScanSelection(map, id));
            return {id};
        } catch (error) {
            throw new CommandFailure('FAILED', errorMessage(error), 'position');
        }
    }
};
const scanSet: MapCommand = {
    id: 'scan.set',
    workshop: 'map',
    summary:
        "Move a placed scan to another room of its zone or another floor position. Its steps are changed on the scan's own data block (scans lists it as scan): the list setting ChainedPuzzle.ChainedPuzzle with native_listAdd, native_listSet and native_listRemove.",
    params: z.strictObject({
        level: levelParam,
        id: z.string().describe('Scan id (scan.add returns it; read scans)'),
        room: roomParam.describe('New room, in the same zone').optional(),
        position: vec3('[x,y,z] in metres on the floor of the room').optional()
    }),
    example: {id: '<scan id>', position: [1, 0, 1]},
    prepare: async (args: {level?: string; id: string; room?: string}, env: MapCommandEnv, draft) => {
        const data = await env.gameData(),
            current = fixedScanPlacements(levelOf(draft, args.level), data).find(row => row.id === args.id);
        for (const room of new Set([current?.roomId, args.room])) if (room) await env.roomGround(room);
        return data;
    },
    run: (draft, args: {level?: string; id: string; room?: string; position?: Vec3}, _env, data: NativeGameData) => {
        const project = levelOf(draft, args.level);
        const current = fixedScanPlacements(project, data).find(row => row.id === args.id);
        if (!current) throw notFound('Scan ' + args.id, 'id');
        const room = args.room ?? current.roomId;
        placeableRoom(project, room);
        try {
            moveSceneScan(project, data, args.id, room, args.position ?? current.position);
        } catch (error) {
            throw new CommandFailure('FAILED', errorMessage(error), 'position');
        }
        draft.focus?.(args.level, map => sceneScanSelection(map, args.id));
        return {id: args.id};
    }
};
const scanRemove: MapCommand = {
    id: 'scan.remove',
    workshop: 'map',
    summary: 'Delete a placed scan.',
    params: z.strictObject({level: levelParam, id: z.string().describe('Scan id')}),
    example: {id: '<scan id>'},
    prepare: gameData,
    run: (draft, args: {level?: string; id: string}, _env, data: NativeGameData) => {
        const project = levelOf(draft, args.level);
        if (!fixedScanPlacements(project, data).some(row => row.id === args.id)) throw notFound('Scan ' + args.id, 'id');
        deleteSceneScan(project, data, args.id);
    }
};

// ---- 任务设备 ----
const deviceParam = z.enum(taskDeviceKinds).describe('generator, generator-cluster, hsu, uplink-terminal or download-terminal (catalog/devices)');
function roleOf(project: MapProject, device: TaskDeviceKind, roomId: string, key: string) {
    const roles = taskRolesAt(project, device, roomId);
    if (!roles.length)
        throw new CommandFailure('FAILED', 'This level has no task that needs a ' + device + '; set the objective first (objective.setType)', 'device');
    const role = roles.find(row => row.key === key);
    if (!role) throw notFound('Role ' + key + ' (read catalog/devices)', 'role');
    const problem = roleRoomProblem(project, role, roomId);
    if (problem) throw new CommandFailure('FAILED', problem, 'room');
    return role;
}
const missionDeviceAdd: MapCommand = {
    id: 'missionDevice.add',
    workshop: 'map',
    summary:
        "Place a task device (generator, HSU, uplink or download terminal) for one of the level's tasks. Read catalog/devices for the roles each device can take and the zone the room must be in; returns the item id (move or delete it with item.move / item.remove).",
    params: z.strictObject({
        level: levelParam,
        device: deviceParam,
        role: z.string().describe('Role key (read catalog/devices)'),
        room: roomParam,
        position: optionalPosition
    }),
    example: {device: 'generator', role: '<role key>', room: '<room id>', position: [0, 0, 0]},
    prepare: floorsFor,
    run: (draft, args: {level?: string; device: TaskDeviceKind; role: string; room: string; position?: Vec3}) => {
        const project = levelOf(draft, args.level),
            room = placeableRoom(project, args.room);
        const role = roleOf(project, args.device, args.room, args.role);
        const pick: TaskRolePick = {choice: role.choice, roomId: args.room, createPlacement: role.createPlacement};
        try {
            const id = createPlacedTaskDevice(project, pick, args.position ?? itemSpot(room));
            draft.focus?.(args.level, {type: 'fixed-item', id, roomId: room.id});
            return {id};
        } catch (error) {
            throw failPlacement(error, 'position');
        }
    }
};
const missionDeviceSetRole: MapCommand = {
    id: 'missionDevice.setRole',
    workshop: 'map',
    summary: 'Give a placed task device another role (and room) while keeping it the same device. Read catalog/devices for the roles.',
    params: z.strictObject({
        level: levelParam,
        id: z.string().describe('Item id of the task device'),
        device: deviceParam,
        role: z.string().describe('New role key (read catalog/devices)'),
        room: roomParam.describe('Room the device stands in afterwards'),
        position: optionalPosition
    }),
    example: {id: '<item id>', device: 'generator', role: '<role key>', room: '<room id>'},
    run: (draft, args: {level?: string; id: string; device: TaskDeviceKind; role: string; room: string; position?: Vec3}) => {
        const project = levelOf(draft, args.level);
        placeableRoom(project, args.room);
        const role = roleOf(project, args.device, args.room, args.role);
        try {
            changePlacedTaskDeviceRole(
                project,
                args.id,
                {choice: role.choice, roomId: args.room, createPlacement: role.createPlacement},
                args.position as Vec3 | undefined
            );
        } catch (error) {
            throw failPlacement(error, 'role');
        }
        draft.focus?.(args.level, {type: 'fixed-item', id: args.id, roomId: args.room});
        return {id: args.id};
    }
};

export const placeCommands: readonly MapCommand[] = [
    modelPlace,
    signAdd,
    imageBoardAdd,
    modelSet,
    modelRemove,
    interactionAdd,
    interactionSet,
    interactionRemove,
    triggerAdd,
    triggerSet,
    triggerRemove,
    sentryAdd,
    sentrySet,
    sentryRemove,
    containerAdd,
    scanAdd,
    scanSet,
    scanRemove,
    missionDeviceAdd,
    missionDeviceSetRole
];
