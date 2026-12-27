import {
    BoxGeometry,
    BufferGeometry,
    EdgesGeometry,
    Float32BufferAttribute,
    Group,
    Matrix4,
    Mesh,
    MeshStandardMaterial,
    Quaternion,
    Vector3,
    DoubleSide
} from 'three';
import {unityQuaternion, unityTurn} from '../../forge/rotation.ts';
import {mirrorRoomQuaternion} from '../../forge/map/room-pose.ts';
import {t} from '../i18n/i18n.ts';
import {roomAirWallMode} from '../../forge/room/room-air-wall.ts';
import {
    authoringMarkerEdgeMaterial,
    authoringMarkerMaterial,
    authoringMarkerOutline,
    markAuthoringOverlay,
    type AuthoringMarkerKind
} from './authoring-marker.ts';
import {blankRoomPieceEntry, blankRoomPieceRenderBox} from '../../forge/room/blank-room-parts.ts';
import type {BlankRoomDesign} from '../../forge/room/blank-room-design.ts';
import type {MapRoomPart} from '../../forge/map/map-types.ts';
import {blankRoomPlacementGround} from '../../forge/map/map-blank-room-ground.ts';
import {loadRoomComponentCatalog} from '../../forge/room/room-component-catalog.ts';
import {blankRoomPieceDraws} from '../../forge/room/room-component-draws.ts';

// A blank room is drawn from its pieces' catalog entries, so the map view loads the room component catalog before it renders.
// (The room editor's component picker does the same; the server and the node tools read the catalog file synchronously.)
await loadRoomComponentCatalog();

/** Unity Euler degrees (Z, then X, then Y) as the X-mirrored published frame's quaternion. */
const publishedTurn = (rotation: readonly number[]) => new Quaternion(...mirrorRoomQuaternion(unityQuaternion(rotation)));

/** Every library mesh the game draws for a blank room's pieces, as map room parts in the room's published frame (the same meshes and
 *  residuals the room workshop canvas draws; ids are unique across rooms), and the pieces they cover. Prefab pieces need their draws loaded first
 *  (loadRoomComponentDraws); `byAsset` is the low model catalog by asset id. `oneSided` marks a piece the game draws from its front only. */
export function blankRoomPieceItems(
    design: BlankRoomDesign,
    roomId: string,
    byAsset: ReadonlyMap<string, {available?: boolean}>
): {items: (MapRoomPart & {oneSided?: true})[]; drawn: Set<string>} {
    const items: (MapRoomPart & {oneSided?: true})[] = [],
        drawn = new Set<string>(),
        pose = new Matrix4(),
        residual = new Matrix4();
    for (const piece of design.parts) {
        if (roomAirWallMode(piece)) continue;
        const entry = blankRoomPieceEntry(piece),
            draws = blankRoomPieceDraws(piece, entry, byAsset);
        if (!draws.length) continue;
        drawn.add(piece.id);
        pose.compose(new Vector3(-piece.position[0], piece.position[1], piece.position[2]), publishedTurn(piece.rotation), new Vector3(...piece.scale));
        draws.forEach((draw, index) => {
            const matrix = draw.geometryTransform ? pose.clone().multiply(residual.fromArray(draw.geometryTransform)) : pose.clone();
            items.push({
                id: roomId + '/' + piece.id + (index ? '#' + index : ''),
                assetId: draw.assetId,
                position: [0, 0, 0],
                rotation: [0, 0, 0],
                scale: [1, 1, 1],
                geometryTransform: matrix.toArray(),
                ...(entry?.front ? {oneSided: true as const} : {})
            });
        });
    }
    return {items, drawn};
}

/** Piece-table layer for the map under the pieces' library meshes (blankRoomPieceItems): the walkable floor and colliding boxes the
 *  placement tools pick, kept invisible, and a measured grey box for a piece whose meshes the library does not publish (`drawn` lists
 *  the pieces the meshes cover). */
export function blankRoomMesh(design: BlankRoomDesign, roomId: string, drawn: ReadonlySet<string>): Group {
    const group = new Group();
    group.name = 'Blank room preview';
    /** A translucent authoring body with its outline: the one layer the room and map views draw what the game draws nothing for with. */
    const marker = (geometry: BoxGeometry, kind: AuthoringMarkerKind, opacity?: number) => {
        const body = markAuthoringOverlay(new Mesh(geometry, authoringMarkerMaterial(kind, opacity)));
        body.add(authoringMarkerOutline(new EdgesGeometry(geometry), authoringMarkerEdgeMaterial(kind)));
        return body;
    };
    // The pick surfaces stand where the library meshes are drawn, so they write neither colour nor depth.
    const pick = new MeshStandardMaterial({colorWrite: false, depthWrite: false, side: DoubleSide});
    const {triangles, walls} = blankRoomPlacementGround(design);
    const geometry = new BufferGeometry();
    geometry.setAttribute(
        'position',
        new Float32BufferAttribute(
            // The ground is in game coordinates; the view's frame is X-mirrored (a blank room's centre is its origin).
            triangles.flatMap(triangle => triangle.map((value, index) => (index % 3 ? value : -value))),
            3
        )
    );
    geometry.computeVertexNormals();
    const ground = new Mesh(geometry, pick);
    ground.userData.mapEntity = {id: roomId, type: 'room', roomId, surface: 'ground'};
    group.add(ground);
    for (const [x, y, z, width, height, depth] of walls) {
        const mesh = new Mesh(new BoxGeometry(Math.max(width, 0.05), Math.max(height, 0.05), Math.max(depth, 0.05)), pick);
        mesh.position.set(-(x + width / 2), y + height / 2, z + depth / 2);
        mesh.userData.mapEntity = {id: roomId, type: 'room', roomId, surface: 'solid'};
        group.add(mesh);
    }
    // A known piece the library publishes no mesh for, though the catalog measures it: its render box in grey. The view's frame is
    // the room's X-mirrored one.
    const stand = new MeshStandardMaterial({color: 0x75808b, roughness: 1});
    for (const piece of design.parts) {
        if (drawn.has(piece.id) || roomAirWallMode(piece)) continue;
        const box = blankRoomPieceEntry(piece) && blankRoomPieceRenderBox(piece);
        if (!box) continue;
        const mesh = new Mesh(new BoxGeometry(...([0, 1, 2].map(axis => Math.max(box.max[axis]! - box.min[axis]!, 0.02)) as [number, number, number])), stand);
        mesh.position.set(-(box.min[0] + box.max[0]) / 2, (box.min[1] + box.max[1]) / 2, (box.min[2] + box.max[2]) / 2);
        mesh.userData.mapEntity = {id: roomId, type: 'room', roomId, surface: 'solid'};
        group.add(mesh);
    }
    // Where an imported package's own model stood (not imported): a translucent box, display only. Same mirrored frame.
    if (design.placeholders?.length) {
        for (const item of design.placeholders) {
            const mesh = marker(new BoxGeometry(...item.size), 'ghost');
            mesh.position.set(-item.position[0], item.position[1], item.position[2]);
            mesh.quaternion.copy(publishedTurn(item.rotation));
            mesh.userData.mapEntity = {id: roomId, type: 'room', roomId};
            mesh.userData.mapPlaceholder = t('roomEditorPage.pieceKind.placeholder') + ' · ' + item.name;
            group.add(mesh);
        }
    }
    // Parts the catalog does not know: a translucent 0.5 m marker at each, so the author can see and find them. Same mirrored frame.
    for (const piece of design.parts) {
        if (blankRoomPieceEntry(piece)) continue;
        const mesh = marker(new BoxGeometry(0.5, 0.5, 0.5), 'ghost', 0.5);
        mesh.position.set(-piece.position[0], piece.position[1] + 0.25, piece.position[2]);
        mesh.userData.mapEntity = {id: roomId, type: 'room', roomId};
        mesh.userData.mapPlaceholder = t('roomEditorPage.pieceKind.unknown');
        group.add(mesh);
    }
    // Air walls: invisible in the game, so a translucent box (cyan blocks everyone, pink only players), display only. Same mirrored frame.
    for (const piece of design.parts) {
        const mode = roomAirWallMode(piece),
            bounds = mode && blankRoomPieceEntry(piece)?.bounds;
        if (!mode || !bounds) continue;
        const size = [0, 1, 2].map(axis => (bounds.maximum[axis]! - bounds.minimum[axis]!) * Math.abs(piece.scale[axis]!)) as [number, number, number];
        const mesh = marker(new BoxGeometry(...size), mode === 'all' ? 'airWall' : 'playerWall');
        const turn = unityTurn(piece.rotation);
        const centre = new Vector3(
            ...([0, 1, 2].map(axis => ((bounds.maximum[axis]! + bounds.minimum[axis]!) / 2) * piece.scale[axis]!) as [number, number, number])
        ).applyQuaternion(turn);
        mesh.position.set(-(piece.position[0] + centre.x), piece.position[1] + centre.y, piece.position[2] + centre.z);
        mesh.quaternion.set(turn.x, -turn.y, -turn.z, turn.w);
        mesh.userData.mapEntity = {id: roomId, type: 'room', roomId};
        mesh.userData.mapPlaceholder = t('roomEditorPage.pieceKind.' + (mode === 'all' ? 'airWall' : 'playerWall'));
        group.add(mesh);
    }
    return group;
}
