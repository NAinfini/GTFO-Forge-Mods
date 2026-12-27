import {unityQuaternion} from '../../forge/rotation.ts';
import {blankRoomDoorOpening, type BlankRoomDesign, type BlankRoomPiece} from '../../forge/room/blank-room-design.ts';
import {
    blankRoomOwnMeshBox,
    blankRoomPieceEntry,
    blankRoomPieceLocalFront,
    blankRoomPieceKind,
    type BlankRoomPieceKind
} from '../../forge/room/blank-room-parts.ts';
import type {RoomComponentEntry} from '../../forge/room/room-component-catalog.ts';
import {blankRoomPieceDraws} from '../../forge/room/room-component-draws.ts';
import {readableName} from '../../forge/library-names.ts';
import {t} from '../../shared/i18n/i18n.ts';
import type {RoomMeasuredShape, RoomSceneModel, RoomScenePart} from './room-editor-scene.ts';

// 空白房间在画布上的样子：零件表里的每一件按它引用的原版组件画；原版预制体画它在游戏里画出的每个网格，模型库里一个都没有才画目录里量出的包围盒。
// 对外出口、区内门和声音边界画成门洞框，点中它就改它自己的字段。

/** Scene id of an exit or interior door. */
export const blankRoomOpeningSceneId = (id: string) => 'opening:' + id;
/** Scene id of a placeholder: the box where an imported package's own model stood. */
export const blankRoomPlaceholderSceneId = (id: string) => 'placeholder:' + id;
export const blankRoomOpeningOfSceneId = (id: string) => (id.startsWith('opening:') ? id.slice('opening:'.length) : null);

export type BlankRoomSceneKind = BlankRoomPieceKind | 'opening' | 'placeholder';
export interface BlankRoomScenePart extends RoomScenePart {
    kind: BlankRoomSceneKind;
    component?: string;
    opening?: string;
}

const surfaceOf = (kind: BlankRoomPieceKind): RoomMeasuredShape['surface'] =>
    kind === 'floor' || kind === 'stairs' || kind === 'ceiling'
        ? 'floor'
        : kind === 'light'
          ? 'lamp'
          : kind === 'airWall' || kind === 'playerWall'
            ? kind
            : 'metal';
/** A translucent 0.5 m marker standing on the piece's origin whatever the piece's scale, for what the game draws no mesh for (a projected
 *  decal, a particle effect, a spawn point) or what the catalog does not know. It never stands in for the object as a solid box. */
function blankRoomMarkerShape(piece: BlankRoomPiece): RoomMeasuredShape {
    const size = piece.scale.map(value => 0.5 / Math.abs(value)) as [number, number, number];
    return {form: 'box', size, center: [0, size[1] / 2, 0], surface: 'ghost'};
}
/** The catalog's render box (else its collision box) as a box in the piece's own frame; a marker when nothing is measured. */
function blankRoomMeasuredShape(piece: BlankRoomPiece, entry: RoomComponentEntry | undefined, kind: BlankRoomPieceKind): RoomMeasuredShape {
    const own = blankRoomOwnMeshBox(piece, entry),
        measured = piece.measured && (piece.measured.render ?? piece.measured.collision);
    const bounds = measured
        ? {minimum: measured.slice(0, 3), maximum: measured.slice(3)}
        : own
          ? {minimum: own.min, maximum: own.max}
          : (entry?.binding?.bounds.render ?? entry?.binding?.bounds.collision ?? entry?.bounds);
    if (!bounds) return blankRoomMarkerShape(piece);
    const size = [0, 1, 2].map(axis => Math.max(0.02, bounds.maximum[axis]! - bounds.minimum[axis]!)) as [number, number, number];
    const center = [0, 1, 2].map(axis => (bounds.maximum[axis]! + bounds.minimum[axis]!) / 2) as [number, number, number];
    return {form: 'box', size, center, surface: surfaceOf(kind)};
}
export const blankRoomKindLabel = (kind: BlankRoomSceneKind) => t('roomEditorPage.pieceKind.' + kind);

/** How far a connector's pick volume reaches along its facing: its plug floor footprint is deeper, the pointer only needs the frame. */
const exitPickDepth = 2;
/** Exit or interior door: where it stands, how it is turned and the box that stands for it. An exit's box is only
 *  a pick volume (its plug or cap model is drawn as a room boundary); interior doors draw their frame. */
function blankRoomOpenings(design: BlankRoomDesign) {
    const rows: {
        id: string;
        kind: 'exit' | 'interior';
        label: string;
        position: [number, number, number];
        rotation: [number, number, number];
        shape: RoomMeasuredShape;
    }[] = [];
    for (const [index, exit] of design.exits.entries()) {
        const opening = blankRoomDoorOpening[exit.size];
        rows.push({
            id: exit.id,
            kind: 'exit',
            label: t('roomEditorPage.blankExitEdge', {number: index + 1}),
            position: [...exit.position],
            rotation: [exit.pitch ?? 0, exit.yaw, exit.roll ?? 0],
            shape: {form: 'box', size: [opening.width, opening.height, exitPickDepth], center: [0, opening.height / 2, 0], surface: 'pick'}
        });
    }
    for (const [index, d] of (design.interiorDoors ?? []).entries())
        rows.push({
            id: d.id,
            kind: 'interior',
            label: t('roomEditorPage.blankInteriorNumber', {number: index + 1}),
            position: [...d.position],
            rotation: [...d.rotation],
            shape: {
                form: 'box',
                size: [blankRoomDoorOpening[d.size].width, blankRoomDoorOpening[d.size].height, 0.3],
                center: [0, blankRoomDoorOpening[d.size].height / 2, 0],
                surface: 'interiorDoor'
            }
        });
    return rows;
}

/** A piece's name in the part list: its kind (「墙」), else its component's own name (「Prop Gardens Planters Dirt」), else 「未知零件」. */
function blankRoomPieceName(kind: BlankRoomPieceKind, entry: RoomComponentEntry | undefined, piece: BlankRoomPiece): string {
    if (kind !== 'other') return blankRoomKindLabel(kind);
    if (!entry) {
        // A part split out of a prefab with no model of its own (a light, a marker) is named after the vanilla object it clones.
        const own = piece.measured
            ? piece.node?.path
                  .split('/')
                  .filter(segment => !/^(?:[.~!>]|\+.*)$/.test(segment))
                  .at(-1)
                  ?.replace(/^LG_PrefabSpawner_/, '')
                  .replace(/#\d+$/, '')
            : undefined;
        return own ? readableName(own) : t('roomEditorPage.pieceKind.unknown');
    }
    return entry.nameKey ? t(entry.nameKey) : readableName(entry.nativeName ?? entry.id);
}
/** Every piece and opening of a blank room as room-canvas parts, numbered per name in table order: 「墙 · 3」. */
export function blankRoomSceneParts(design: BlankRoomDesign, models: readonly Pick<RoomSceneModel, 'assetId' | 'available'>[]): BlankRoomScenePart[] {
    const byAsset = new Map(models.map(model => [model.assetId, model]));
    const numbers = new Map<string, number>();
    const parts: BlankRoomScenePart[] = design.parts.map((piece: BlankRoomPiece) => {
        const entry = blankRoomPieceEntry(piece),
            kind = blankRoomPieceKind(piece, entry),
            name = blankRoomPieceName(kind, entry, piece),
            number = (numbers.get(name) ?? 0) + 1;
        numbers.set(name, number);
        const [first, ...more] = blankRoomPieceDraws(piece, entry, byAsset);
        const local = {
            position: [...piece.position] as [number, number, number],
            rotation: unityQuaternion(piece.rotation),
            scale: [...piece.scale] as [number, number, number]
        };
        return {
            id: piece.id,
            parent: null,
            kind,
            component: piece.component,
            label: name + ' · ' + number,
            local,
            geometryTransform: first?.geometryTransform ?? null,
            assetId: first?.model.assetId ?? '',
            available: !!first,
            ...(more.length ? {extraMeshes: more.map(draw => ({assetId: draw.model.assetId, geometryTransform: draw.geometryTransform}))} : {}),
            // A part the catalog does not know has no mesh and no measured size: a translucent marker keeps it visible and selectable.
            ...(first ? {} : {measured: entry || piece.measured ? blankRoomMeasuredShape(piece, entry, kind) : blankRoomMarkerShape(piece)}),
            ...(piece.appearance ? {appearance: piece.appearance} : {}),
            ...(entry?.front ? {front: blankRoomPieceLocalFront(piece, entry)} : {})
        };
    });
    for (const row of blankRoomOpenings(design))
        parts.push({
            id: blankRoomOpeningSceneId(row.id),
            parent: null,
            kind: 'opening',
            opening: row.id,
            label: row.label,
            local: {position: row.position, rotation: unityQuaternion(row.rotation), scale: [1, 1, 1]},
            geometryTransform: null,
            assetId: '',
            available: false,
            measured: row.shape
        });
    for (const item of design.placeholders ?? [])
        parts.push({
            id: blankRoomPlaceholderSceneId(item.id),
            parent: null,
            kind: 'placeholder',
            label: blankRoomKindLabel('placeholder') + ' · ' + item.name,
            local: {position: [...item.position], rotation: unityQuaternion(item.rotation), scale: [1, 1, 1]},
            geometryTransform: null,
            assetId: '',
            available: false,
            fixed: true,
            measured: {form: 'box', size: [...item.size], center: [0, 0, 0], surface: 'ghost'}
        });
    return parts;
}
