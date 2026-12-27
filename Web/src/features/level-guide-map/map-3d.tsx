import {useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject} from 'react';
import * as THREE from 'three';
import {Info, LocateFixed} from 'lucide-react';
import {Button} from '../../shared/ui/button.tsx';
import {Popover, PopoverContent, PopoverTitle, PopoverTrigger} from '../../shared/ui/popover.tsx';
import {Tabs, TabsList, TabsTrigger, TabsContent} from '../../shared/ui/tabs.tsx';
import {t} from '../../shared/i18n/i18n.ts';
import {SceneLoadProgress} from '../../shared/render/load-progress.ts';
import {ViewportLoadProgress} from '../../shared/render/viewport-load-progress.tsx';
import {createObjectPick} from '../../shared/render/scene-pick.ts';
import {loadFailureReason, type MissingComponent} from './map-assets.ts';
import {sceneEntries as nativeEntries} from './map-scene-panel.tsx';
import {ZoneTacticIcons} from './map-zone-label.tsx';
import {zoneSpot} from './map-ground.ts';
import {createMapView, type MapView} from '../../shared/render/map-view.ts';
import {useViewportInput} from '../../shared/ui/viewport-input/use-viewport-input.ts';
import type {GuideBookmark, ReadyGuideTerrain} from '../../forge/level-guide/guide-terrain.ts';
import {layerColor as guideLayerColor, type MapViewProps, type MapMarkerLayer} from './map-types.ts';
import {terrainGaps, terrainCoverageGaps} from './map-terrain.ts';
import {terrainPoint} from './map-terrain-three.ts';
import {zoneTitle, groupGuideSceneIssues} from './map-model.ts';
import {formatNumber} from './map-format.ts';
import {defensePlacements} from './map-defense.ts';
import {WORLD_NORTH, northOnScreen} from './map-world.ts';
import {GuideCompass} from './map-compass.tsx';
import {GuideMapFog} from './map-fog.tsx';
import {
    loadGuideRoomScene,
    guideBookmarkPose,
    guideDoorSpec,
    guideModelOrder,
    guideSceneManifest,
    type GuideManifestModel,
    type GuideRoomScene,
    type GuideSceneManifest
} from './map-room-scene.ts';
import {GuideDoorMarkers, createBallMarkers, type BallMarker, type DoorMode} from './guide-markers.ts';
import {createGuideBatchedScene, type GuideBatchedScene} from './guide-batched-scene.ts';
import {modelLoader} from '../../shared/render/model-loader.ts';
import {excludeRoomPreviewVolumes} from '../../forge/map/map-room-preview-mesh.ts';
import {mainThreadBudget} from '../../forge/lib/main-thread-budget.ts';
import type {MapConnectorIssue} from '../../shared/render/map-view-connectors.ts';
import {chipName, zoneFacts} from './map-facts.ts';
import {errorMessage} from '../../forge/json.ts';
import {cssVarColor} from '../../shared/visual/token-color.ts';

// 实机地形 3D：相机输入与灯光走地图工坊的视口（map-view）；整关几何不经视口的实例场景，按清单（map-room-scene.ts）一次下载、边收边解析，
// 由 guide-batched-scene.ts 按材质批量成 BatchedMesh 绘制。
// 这里只加攻略自己的东西：区域染色、标注、布防标记和点选。只读：左键点选对象，右键按住环视、WASD 自由飞行。
// 3D 只用来提前看一眼：每个区在哪（区域上方的名字）、区里有什么（资源、任务物品、道具）。路线、小队与敌人只在 2D 动画里。

const tr = (key: string, values?: Record<string, string | number>) => t('levelGuide.levelGuideMap.' + key, values);
const layers = ['main', 'secondary', 'third'] as const;
const defenseColor = {foam: 0x67c3dd, sentry: 0xe0bf75, mine: 0xe77673} as const;
type MarkerLayer = MapMarkerLayer;
const markerColor: Record<MarkerLayer, number> = {
    zones: 0xa8bfd0,
    doors: 0xe9bd75,
    objectives: 0xef8f6b,
    facilities: 0x7fc7ba,
    points: 0x83c99f,
    tactics: 0xf4ad67
};
/** 门与开门条件的颜色：取 2D 门图标的暗底配色（map.css 的 --guide-marker-*；3D 舞台总是暗底），警报与血门用危险红。 */
const doorColor = {
    security: 0x9ebbea,
    apex: 0xee9462,
    bulkhead: 0xca8ebd,
    keycard: 0xf2c94c,
    generator: 0x72a9ff,
    terminal: 0xc2a1ff,
    alarm: 0xff7d94
} as const;
/** 高亮区域的材质向任务层颜色靠拢的比例。 */
const HIGHLIGHT_MIX = 0.22;

type Props = MapViewProps & {terrain: ReadyGuideTerrain};
/** 高亮的区域：批量场景按区域把实例色向任务层颜色靠拢。 */
type Live = {
    balls: Map<string, BallMarker>;
    view: MapView;
    rooms: GuideRoomScene;
    manifest: GuideSceneManifest;
    scene: GuideBatchedScene;
    doors: GuideDoorMarkers;
    markers: THREE.Group;
    /** 每个区域的范围：几何到齐前按摆放位置估计，到齐后换成实际几何。 */
    zoneBounds: Map<string, THREE.Box3>;
    highlight: {zones: Set<string>};
    pick?: (point: {x: number; y: number}) => string | null;
    /** Builds the pick trees of the level's batches in the background (after the view is ready), so the first click does not. */
    warmPick?: (budget: ReturnType<typeof mainThreadBudget>) => Promise<void>;
};

function disposeGroup(group: THREE.Group) {
    group.traverse(object => {
        if (object instanceof THREE.Mesh || object instanceof THREE.Line) {
            object.geometry.dispose();
            if (object instanceof THREE.InstancedMesh) object.dispose();
            for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
                for (const value of Object.values(material)) if (value instanceof THREE.Texture) value.dispose();
                material.dispose();
            }
        } else if (object instanceof THREE.Sprite) {
            object.material.map?.dispose();
            object.material.dispose();
        }
    });
    group.removeFromParent();
}
function tag<T extends THREE.Object3D>(object: T, layer: MarkerLayer): T {
    object.userData.guideLayer = layer;
    return object;
}
const ball = (id: string, position: readonly number[], color: number, radius: number): BallMarker => ({id, position: terrainPoint(position), radius, color});
/** dashed：「可能」的标签（虚线框、底色更淡）。Drawn at 2x so the text stays sharp on high-density displays. */
function caption(position: readonly number[], value: string, color = '#d5e0e5', dashed = false) {
    const canvas = document.createElement('canvas');
    canvas.width = 768;
    canvas.height = 128;
    const context = canvas.getContext('2d')!;
    context.scale(2, 2);
    context.fillStyle = dashed ? 'rgba(13,19,23,.7)' : 'rgba(13,19,23,.92)';
    context.fillRect(0, 0, 384, 64);
    context.strokeStyle = color;
    context.lineWidth = dashed ? 3 : 1;
    if (dashed) context.setLineDash([12, 8]);
    context.strokeRect(2, 2, 380, 60);
    context.font = '600 27px sans-serif';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillStyle = '#eef4f5';
    context.fillText(value, 192, 32, 360);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({map: texture, transparent: true, depthTest: false}));
    sprite.position.copy(terrainPoint(position)).add(new THREE.Vector3(0, 0.75, 0));
    sprite.scale.set(3.2, 0.54, 1);
    sprite.renderOrder = 22;
    return sprite;
}
const hex = (color: number) => '#' + color.toString(16).padStart(6, '0');
function visibleZones(props: Pick<Props, 'terrain' | 'dimension' | 'layers'>) {
    return new Set(props.terrain.zones.filter(zone => zone.dimension === props.dimension && props.layers.includes(layers[zone.layer]!)).map(zone => zone.id));
}
function renderedGeometry(object: THREE.Object3D): object is THREE.Mesh | THREE.Line {
    if (!(object instanceof THREE.Mesh || object instanceof THREE.Line)) return false;
    return (Array.isArray(object.material) ? object.material : [object.material]).some(material => material.visible);
}
/** 选中的门、物件或位置点：只框它自己的标记。区域交给视口按房间取景。 */
function markerBounds(state: Live, focus: string): THREE.Box3 | null {
    state.markers.updateWorldMatrix(true, true);
    const box = new THREE.Box3();
    state.markers.traverseVisible(object => {
        if (object.userData.guideAddress === focus && renderedGeometry(object)) box.expandByObject(object, true);
    });
    const door = state.doors.bounds(focus);
    if (door) box.union(door);
    const balls = state.balls.get(focus);
    if (balls) box.union(new THREE.Box3().setFromCenterAndSize(balls.position, new THREE.Vector3().setScalar(balls.radius * 2)));
    return box.isEmpty() ? null : box;
}
function frameGuide(state: Live, target: 'selection' | 'all', focus?: string): boolean {
    if (target === 'selection' && focus) {
        const zone = state.zoneBounds.get(focus);
        if (zone) return state.view.frameBounds(zone);
        const box = markerBounds(state, focus);
        if (box) return state.view.frameBounds(box);
    }
    // 整关斜俯视：和地图工坊同一套取景（按每间房的包围盒；几何还没到的房间用摆放位置估出的范围）。
    return state.view.frameBoxes(state.manifest.cellBoxes.map((box, cell) => state.scene.cellBounds(cell) ?? box));
}
/** 当前维度与任务层里能在场景中定位的全部对象：门、物件、位置点。 */
const sceneEntries = (props: Props, visible: ReadonlySet<string>) => nativeEntries(props, visible);
/** 默认朝向（与 2D 等距图同一约定）：镜头朝西北看（场景里北是 +z、西是 +x），游戏内地图的北落在屏幕右上，东在右下。 */
const DEFAULT_FORWARD = new THREE.Vector3(WORLD_NORTH.x, WORLD_NORTH.y, WORLD_NORTH.z).add(new THREE.Vector3(1, 0, 0)).normalize();
/** 北在屏幕上的方向：取镜头水平朝向（正俯视时取屏幕向上的水平方向）作屏幕「上」，它的右手边作屏幕「右」。 */
function northAngle(camera: THREE.Camera, forward = new THREE.Vector3(), right = new THREE.Vector3()): number {
    camera.getWorldDirection(forward).setY(0);
    if (forward.lengthSq() < 0.0025) forward.setFromMatrixColumn(camera.matrixWorld, 1).setY(0);
    forward.normalize();
    right.set(-forward.z, 0, forward.x);
    return northOnScreen(right, forward);
}
/** 传送到区域里：站在区域标注点、玩家视线高度，保持当前水平朝向。比整关远景更好找东西。 */
function teleportToZone(view: MapView, terrain: ReadyGuideTerrain, zoneId: string): boolean {
    const zone = terrain.zones.find(entry => entry.id === zoneId);
    if (!zone) return false;
    const eye = terrainPoint(zoneSpot(terrain, zone)).add(new THREE.Vector3(0, 1.6, 0));
    const heading = view.camera.getWorldDirection(new THREE.Vector3()).setY(0);
    if (heading.lengthSq() < 1e-6) heading.copy(DEFAULT_FORWARD);
    view.camera.up.set(0, 1, 0);
    view.setCameraPose(eye.toArray(), eye.clone().add(heading.normalize()).toArray());
    return true;
}
function setupMarkers(state: Live, props: Props) {
    const visible = visibleZones(props),
        balls = new Map<MarkerLayer, BallMarker[]>();
    const addBall = (layer: MarkerLayer, marker: BallMarker) => {
        const list = balls.get(layer);
        if (list) list.push(marker);
        else balls.set(layer, [marker]);
        state.balls.set(marker.id, marker);
    };
    for (const zone of props.terrain.zones)
        if (visible.has(zone.id)) {
            const spot = zoneSpot(props.terrain, zone);
            addBall('zones', ball(zone.id, spot, layerHex(zone.layer), 0.18));
        }
    for (const entry of sceneEntries(props, visible)) {
        const door = entry.layer === 'doors' ? props.terrain.doors.find(door => door.id === entry.id) : undefined;
        if (door) {
            addDoor(state, props, door, entry.name);
            continue;
        }
        const color = markerColor[entry.layer];
        addBall(entry.layer, ball(entry.id, entry.position, color, entry.layer === 'objectives' ? 0.32 : 0.24));
        state.markers.add(tag(caption(entry.position, entry.name, hex(color)), entry.layer));
    }
    for (const [layer, list] of balls) state.markers.add(createBallMarkers(layer, list));
}
/** 关键门：门框整圈发光，颜色与 2D 门图标一致（安全门、隔离门、Apex 门各一色）；门顶上方一块门牌写种类与开门条件，左边色条是开门条件的颜色。 */
function addDoor(state: Live, props: Props, door: ReadyGuideTerrain['doors'][number], name: string) {
    const address = door.guideDoor?.address,
        layout = address ? props.model.layout.zones.find(zone => zone.door?.address === address)?.door : undefined;
    const gate = address && props.model.bulkheadGates.has(address) ? 'bulkhead' : layout?.gate === 'apex' ? 'apex' : 'security';
    const color = doorColor[gate],
        spec = guideDoorSpec(door);
    if (!spec) return;
    const terminal = layout?.lock.kind === 'locked' && props.model.relations.some(relation => relation.kind === 'terminal' && relation.target === address);
    const key = address ? props.model.keyIdentities.get(address) : undefined;
    const accent =
        layout?.lock.kind === 'keycard'
            ? (key?.color ?? hex(doorColor.keycard))
            : layout?.lock.kind === 'generator'
              ? hex(doorColor.generator)
              : terminal
                ? hex(doorColor.terminal)
                : layout?.lock.kind === 'locked'
                  ? hex(doorColor.keycard)
                  : layout?.scan?.alarm || layout?.bloodDoor
                    ? hex(doorColor.alarm)
                    : hex(color);
    const label = doorCaption(name, hex(color), accent);
    label.position.copy(terrainPoint(door.position)).add(new THREE.Vector3(0, spec.height * door.scale[1]! + 0.7, 0));
    label.userData.guideAddress = door.id;
    state.doors.add({id: door.id, address, matrix: spec.matrix, width: spec.width, height: spec.height, color: new THREE.Color(color), label});
    state.markers.add(tag(label, 'doors'));
}
/** 门牌：比一般标注大一号、按字数定宽，字不被压扁；底色深、字白，左边色条标开门条件。 */
function doorCaption(value: string, frame: string, accent: string) {
    const font = '600 30px sans-serif',
        canvas = document.createElement('canvas'),
        probe = canvas.getContext('2d')!;
    probe.font = font;
    const width = Math.ceil(probe.measureText(value).width) + 52,
        height = 56;
    canvas.width = width * 2;
    canvas.height = height * 2;
    const context = canvas.getContext('2d')!;
    context.scale(2, 2);
    context.fillStyle = 'rgba(10,15,19,.94)';
    context.beginPath();
    context.roundRect(1, 1, width - 2, height - 2, 8);
    context.fill();
    context.strokeStyle = frame;
    context.lineWidth = 2;
    context.stroke();
    context.fillStyle = accent;
    context.beginPath();
    context.roundRect(9, 12, 7, height - 24, 3);
    context.fill();
    context.font = font;
    context.textBaseline = 'middle';
    context.fillStyle = '#f3f7f8';
    context.fillText(value, 28, height / 2 + 1);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    // 门牌按远近缩放，但屏幕上最高 DOOR_LABEL_PX 像素；远到小于 DOOR_LABEL_MIN 像素就不画（俯瞰全关时门牌不叠成一片），
    // 当前步骤讲到的门例外：至少按 DOOR_LABEL_MIN 像素画出来。
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({map: texture, transparent: true, depthTest: false, sizeAttenuation: false}));
    sprite.renderOrder = 23;
    sprite.userData.guideDoorActive = false;
    const at = new THREE.Vector3(),
        eye = new THREE.Vector3();
    sprite.onBeforeRender = (renderer, _scene, camera) => {
        const span = 2 * Math.tan(THREE.MathUtils.degToRad(camera instanceof THREE.PerspectiveCamera ? camera.fov : 50) / 2),
            screen = renderer.domElement.clientHeight || 1;
        const distance = Math.max(0.1, sprite.getWorldPosition(at).distanceTo(camera.getWorldPosition(eye))),
            active = sprite.userData.guideDoorActive as boolean;
        let px = Math.min(DOOR_LABEL_PX, (DOOR_LABEL_WORLD / (distance * span)) * screen);
        if (active) px = Math.max(px, DOOR_LABEL_MIN) * 1.15;
        else if (px < DOOR_LABEL_MIN) px = 0;
        const tall = (px * span) / screen;
        sprite.scale.set((tall * width) / height, tall, 1);
        sprite.updateMatrixWorld();
    };
    return sprite;
}
const DOOR_LABEL_PX = 30,
    DOOR_LABEL_MIN = 17,
    DOOR_LABEL_WORLD = 0.9;
/** 当前步骤讲到的门（以及悬停、选中的门）加亮；这一步讲门时，其余门压暗，一眼看到要过的是哪扇。 */
function updateDoors(state: Live, props: Props) {
    const stepDoors = props.emphasis?.doors;
    const active = (door: {id: string; address?: string}) =>
        [props.focus, props.hover].some(value => value && (value === door.id || value === door.address)) || (!!door.address && !!stepDoors?.has(door.address));
    const dim = !!stepDoors?.size;
    state.doors.setModes((door): DoorMode => (active(door) ? 'active' : dim ? 'dim' : 'normal'));
    for (const door of state.doors.entries) {
        door.label.material.opacity = door.mode === 'dim' ? 0.55 : 1;
        door.label.userData.guideDoorActive = active(door);
    }
    state.view.requestRender();
}
function applyLayers(state: Live, hidden: ReadonlySet<MarkerLayer>) {
    state.markers.traverse(object => {
        const layer = object.userData.guideLayer as MarkerLayer | undefined;
        if (layer) object.visible = !hidden.has(layer);
    });
    const tactics = state.view.scene.getObjectByName('guide-tactics');
    if (tactics) tactics.visible = !hidden.has('tactics');
    state.view.requestRender();
}
/** 区域按任务层取色：map.css 的 --guide-layer-*，按主题缓存，换主题时自动重读。 */
const layerHex = (layer: ReadyGuideTerrain['zones'][number]['layer']) => cssVarColor(`--guide-layer-${layers[layer]}`).hex;
function zoneTint(terrain: ReadyGuideTerrain, zoneId: string): THREE.Color {
    const zone = terrain.zones.find(value => value.id === zoneId);
    return new THREE.Color(zone ? layerHex(zone.layer) : 0x9badb7);
}
/** 高亮集合变了：批量场景只改有变化的区域的实例色。 */
function updateTint(state: Live, props: Props) {
    const next = new Set<string>([props.focus, props.hover, ...(props.emphasis?.zones ?? [])].filter((id): id is string => !!id && state.zoneBounds.has(id)));
    state.highlight.zones = next;
    state.scene.tint(new Map([...next].map(zone => [zone, zoneTint(props.terrain, zone)])), HIGHLIGHT_MIX);
    state.view.requestRender();
}
function clearTint(state: Live) {
    state.highlight.zones = new Set();
    state.scene.tint(new Map(), HIGHLIGHT_MIX);
}
/** 防守步骤的镜头书签：只把镜头摆到实机导出的机位。布防位置统一由布局的布防标记（showDefense）画，书签里的道具不再画，图上只有一个来源。 */
function showBookmark(state: Live, bookmark: GuideBookmark | undefined, props: Props): void {
    const pose = guideBookmarkPose(props.terrain, bookmark);
    if (!pose) return;
    state.view.setCameraPose(pose.position, pose.target);
}
/** 当前路线当前步骤的布防：画在实机导出的那扇门上。写了一侧时朝那一侧的区域挪开（写了距离按米数，没写时挪约 1.5 米示意）；
 *  没写一侧时沿门的左右并排放，不替它选一侧。封胶是贴在门上的一片半透明板。只画位置标记，不画已部署的模型。 */
function showDefense(state: Live, props: Props, hidden: ReadonlySet<MarkerLayer>): void {
    const prior = state.view.scene.getObjectByName('guide-tactics');
    if (prior instanceof THREE.Group) disposeGroup(prior);
    const list = props.defense ?? [];
    if (!list.length) {
        state.view.requestRender();
        return;
    }
    const group = new THREE.Group();
    group.name = 'guide-tactics';
    group.visible = !hidden.has('tactics');
    state.view.scene.add(group);
    const {placements} = defensePlacements(props.terrain, props.model.layout.zones, list, visibleZones(props));
    for (const {marker, origin, rotation, at, hasSide, displaySpacing} of placements) {
        const color = defenseColor[marker.kind];
        const originVec = new THREE.Vector3(origin.x, origin.y, origin.z),
            atVec = new THREE.Vector3(at.x, at.y, at.z);
        if (marker.kind === 'foam') {
            const plate = new THREE.Mesh(
                new THREE.PlaneGeometry(2.6, 2.4),
                new THREE.MeshBasicMaterial({color, side: THREE.DoubleSide, transparent: true, opacity: 0.4, depthWrite: false, depthTest: false})
            );
            plate.position.copy(originVec).add(new THREE.Vector3(0, 1.2, 0));
            plate.quaternion.set(rotation.x, rotation.y, rotation.z, rotation.w);
            plate.renderOrder = 20;
            group.add(plate);
        } else if (hasSide) {
            const tie = new THREE.Line(
                new THREE.BufferGeometry().setFromPoints([
                    originVec.clone().add(new THREE.Vector3(0, 0.3, 0)),
                    atVec.clone().add(new THREE.Vector3(0, 0.3, 0))
                ]),
                new THREE.LineBasicMaterial({color, depthTest: false})
            );
            tie.renderOrder = 19;
            group.add(tie);
        }
        const mark = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 8), new THREE.MeshBasicMaterial({color, depthTest: false}));
        mark.position.copy(atVec).add(new THREE.Vector3(0, 0.3, 0));
        mark.renderOrder = 20;
        group.add(mark);
        const label = caption(
            [0, 0, 0],
            t('levelGuide.defense.' + marker.kind) +
                (marker.distance !== null ? ' · ' + formatNumber(marker.distance) + 'm' : '') +
                (displaySpacing ? ' · ' + t('levelGuide.defense.displayOffset') : ''),
            hex(color),
            displaySpacing
        );
        label.position.copy(atVec).add(new THREE.Vector3(0, 1.05, 0));
        group.add(label);
    }
    state.view.requestRender();
}
/** 加载失败的模型：落到用到它的地形块或区域上，列在「地图参考」里。 */
function modelLoadIssues(terrain: ReadyGuideTerrain, rooms: GuideRoomScene, detail: {id?: string; assetId?: string; message?: string}): MissingComponent[] {
    const affected = terrain.pieces.filter(piece =>
        rooms.rooms.some(room => room.items.some(item => item.assetId === detail.assetId && item.id.startsWith(piece.id + '/')))
    );
    return affected.length
        ? affected.map(piece => ({
              id: piece.id,
              category: 'load',
              reason: loadFailureReason(detail.message),
              kind: 'piece',
              assetId: detail.assetId,
              zones: [piece.zoneId],
              dimension: piece.dimension,
              position: piece.position
          }))
        : [
              {
                  id: detail.id ?? 'model-load',
                  category: 'load',
                  reason: loadFailureReason(detail.message),
                  kind: 'props',
                  assetId: detail.assetId,
                  zones: rooms.rooms.filter(room => room.items.some(item => item.assetId === detail.assetId)).map(room => room.zoneId!)
              }
          ];
}
/** 没画出零件的门口（选不出连接件、缺几何、门或模型）只列进「地图参考」；场景里不给门洞、插座占位画框，攻略只标关键门。
 *  对面没有房间模板的门口已由门口解析列入缺失。「地面」问题只是工坊的可走性检查，零件照常画出，不算缺。 */
function doorwayIssues(rooms: GuideRoomScene, issues: readonly MapConnectorIssue[], reported: Set<string>, dimension: number): MissingComponent[] {
    const {spots} = rooms.doorways,
        rows: MissingComponent[] = [];
    for (const issue of issues) {
        if (issue.reason === 'surface') continue;
        const at = spots.get(JSON.stringify([issue.roomId, issue.doorwayId]));
        if (!at || reported.has(at.id)) continue;
        reported.add(at.id);
        rows.push({
            id: 'doorway/' + at.id,
            category: 'object',
            reason: 'asset',
            kind: 'door',
            zones: [at.zone],
            dimension,
            position: [-at.position.x, at.position.y, at.position.z],
            assetId: issue.assetId
        });
    }
    return rows;
}
/** 点选与悬停。悬停只认标记点：房间几何铺满整个画面，按房间悬停会让详情卡一直挡住视野；房间仍可点击选中（已画出的部分）。 */
function bindPicking(state: Live, visible: ReadonlySet<string>, signal: AbortSignal, callbacks: RefObject<Props>) {
    const ray = new THREE.Raycaster(),
        point = new THREE.Vector2(),
        canvas = state.view.renderer.domElement,
        pickMarkers = createObjectPick(),
        pickAll = createObjectPick();
    ray.firstHitOnly = true;
    const markers: THREE.Object3D[] = [];
    state.markers.traverse(object => {
        if (object instanceof THREE.Mesh && (object.userData.guideAddress || object.userData.guideAddresses)) markers.push(object);
    });
    const target = (object: THREE.Object3D) => object.visible && renderedGeometry(object);
    const pick = (at: {x: number; y: number}, markersOnly = false) => {
        const bounds = canvas.getBoundingClientRect();
        point.set((at.x / bounds.width) * 2 - 1, 1 - (at.y / bounds.height) * 2);
        ray.setFromCamera(point, state.view.camera);
        const hits = markersOnly ? pickMarkers(ray, markers, target) : pickAll(ray, [...markers, ...state.scene.root.children], target);
        for (const hit of hits) {
            const address = (hit.object.userData.guideAddress ?? hit.object.userData.guideAddresses?.[hit.instanceId!]) as string | undefined;
            if (address) return address;
            if (markersOnly) continue;
            const zone = state.scene.hitZone(hit);
            if (zone && visible.has(zone)) return zone;
        }
        return null;
    };
    state.pick = at => pick(at);
    state.warmPick = budget => pickAll.prepare([...markers, ...state.scene.root.children].filter(target), budget);
    let last: string | null = null;
    const move = (event: PointerEvent) => {
        if (event.buttons !== 0) return;
        const bounds = canvas.getBoundingClientRect(),
            address = pick({x: event.clientX - bounds.left, y: event.clientY - bounds.top}, true);
        if (address === last) return;
        last = address;
        callbacks.current.onHover(address ? {address, x: event.clientX, y: event.clientY} : null);
        canvas.style.cursor = address ? 'pointer' : 'grab';
    };
    const leave = () => {
        last = null;
        callbacks.current.onHover(null);
    };
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerleave', leave);
    signal.addEventListener(
        'abort',
        () => {
            canvas.removeEventListener('pointermove', move);
            canvas.removeEventListener('pointerleave', leave);
        },
        {once: true}
    );
}
/** 3D 视图：实机地形与对象，镜头、悬停与选中都在这里；对象面板在 map-scene-panel.tsx。 */
export default function GuideMap3D(props: Props) {
    const host = useRef<HTMLDivElement>(null),
        current = useRef<Live | null>(null),
        callbacks = useRef(props);
    callbacks.current = props;
    // ready：第一批（房间固定结构与门口）画出来了；complete：全部模型到齐。
    const [error, setError] = useState(''),
        [missing, setMissing] = useState<MissingComponent[]>([]),
        [ready, setReady] = useState(false),
        [complete, setComplete] = useState(false),
        [retry, setRetry] = useState(0);
    const hidden = props.hiddenMarkers ?? new Set<MarkerLayer>();
    const hiddenRef = useRef(hidden);
    hiddenRef.current = hidden;
    const terrain = props.terrain,
        dimension = props.dimension,
        layerKey = props.layers.join('|');
    const loadProgress = useMemo(() => new SceneLoadProgress(), [terrain, dimension, layerKey]);
    // Only whether loading is active matters here; the progress panel subscribes to the detail itself, so a progress tick does not re-render the whole 3D view.
    const progressActive = useSyncExternalStore(
        loadProgress.subscribe,
        () => loadProgress.getSnapshot().active,
        () => loadProgress.getSnapshot().active
    );
    const input = useViewportInput({
        mode: '3d',
        viewOnly: true,
        boxSelect: false,
        hitTest: point => {
            const id = current.current?.pick?.(point) ?? null;
            return id ? {kind: 'object', id, selected: id === callbacks.current.focus} : {kind: 'empty'};
        },
        hasSelection: () => !!callbacks.current.focus,
        onAction: action => {
            const state = current.current;
            if (!state) return;
            if (action.type === 'select') {
                if (action.id) callbacks.current.onSelect(action.id);
                else callbacks.current.onClear?.();
                return;
            }
            if (action.type === 'focus') {
                frameGuide(state, action.target, callbacks.current.focus);
                return;
            }
            state.view.handleInput(action);
        }
    });
    useEffect(() => {
        const element = host.current;
        if (!element) return;
        const controller = new AbortController(),
            signal = controller.signal;
        setError('');
        setMissing([]);
        setReady(false);
        setComplete(false);
        loadProgress.begin();
        performance.clearMarks('guide-3d-first-paint');
        performance.clearMarks('guide-3d-view-ready');
        const addMissing = (issues: readonly MissingComponent[]) => {
            if (!signal.aborted && issues.length)
                setMissing(rows => [
                    ...rows,
                    ...issues.filter(issue => !rows.some(row => row.id === issue.id && row.reason === issue.reason && row.assetId === issue.assetId))
                ]);
        };
        // 画布先出来：视口、模型加载器（贴图转码器）与房间、门口数据并行准备。场景几何不经视口的实例场景，直接按清单进批量场景。
        const view = createMapView(element, {models: [], loadProgress, readOnly: true, externalInput: true});
        input.viewportRef(view.renderer.domElement);
        const loader = modelLoader(view.renderer, loadProgress);
        loader.register(parser => ({
            name: 'FORGE_room_preview_volumes',
            beforeRoot: async () => {
                excludeRoomPreviewVolumes(parser.json);
            }
        }));
        let state: Live | null = null,
            stopFollow = () => {};
        void (async () => {
            try {
                const latest = callbacks.current,
                    visible = visibleZones(latest);
                const roomScene = await loadGuideRoomScene(terrain, dimension ?? 0, visible, signal, loadProgress);
                signal.throwIfAborted();
                setMissing(roomScene.missing);
                const manifest = await guideSceneManifest(roomScene, signal);
                signal.throwIfAborted();
                const batched = createGuideBatchedScene({
                    zoneNames: manifest.zones,
                    cellCount: manifest.cellBoxes.length,
                    renderer: view.renderer,
                    camera: view.camera,
                    scene: view.scene
                });
                view.scene.add(batched.root);
                state = {
                    view,
                    rooms: roomScene,
                    manifest,
                    scene: batched,
                    balls: new Map(),
                    doors: new GuideDoorMarkers(),
                    markers: new THREE.Group(),
                    zoneBounds: new Map(manifest.zoneBoxes),
                    highlight: {zones: new Set()}
                };
                current.current = state;
                state.markers.name = 'guide-objects';
                state.markers.add(state.doors.group);
                view.scene.add(state.markers);
                // 首帧看到整关（斜俯视，按清单算出的房间范围取景）；下载顺序按这个机位排：离镜头近、在画面里的房间先到。
                frameGuide(state, 'all');
                const order = guideModelOrder(manifest.models, view.camera);
                // 镜头移动后重新决定哪些摆放画（站在关卡里只画 48 米内，俯瞰时不画小到看不见的，画面外的房间格不画）。
                // 画完一帧后看镜头动没动；挑出的摆放变了就再画一帧。
                const follow = () => {
                    if (batched.update(view.camera, view.renderer.domElement.clientHeight || 1)) view.requestRender();
                };
                stopFollow = view.onFrame(follow);
                follow();
                for (const row of manifest.unavailable)
                    addMissing(modelLoadIssues(terrain, roomScene, {id: row.id, assetId: row.assetId, message: 'unavailable'}));
                const reportedDoorways = new Set(roomScene.doorways.unknown.map(spot => spot.id));
                addMissing(doorwayIssues(roomScene, manifest.connectorIssues, reportedDoorways, dimension ?? 0));
                setupMarkers(state, callbacks.current);
                updateTint(state, callbacks.current);
                updateDoors(state, callbacks.current);
                applyLayers(state, hiddenRef.current);
                const bookmark = callbacks.current.guide?.bookmarks.find(value => value.stepKey === callbacks.current.pinnedStep);
                if (bookmark) showBookmark(state, bookmark, callbacks.current);
                showDefense(state, callbacks.current, hiddenRef.current);
                // 缺占地的区域与没有地形路线的门逐个列出（可定位）；其余缺口按类计数。
                const plan = callbacks.current.model.plan,
                    listed = new Set(['terrain-path', 'terrain-footprint', 'terrain-template']);
                addMissing([
                    ...(plan ? terrainGaps(callbacks.current.model.layout.zones, plan, new Set(callbacks.current.model.byAddress.keys())) : []),
                    ...terrainCoverageGaps(terrain.coverage, plan ? listed : undefined)
                ]);
                bindPicking(state, visible, signal, callbacks);
                // 一次下载整关：模型与贴图按上面的顺序边收边解析，每个模型解析完就把它的全部摆放加进批量场景（每片不超过 8 ms 就让出主线程）。
                const byUrl = new Map(order.map(model => [new URL(model.url, location.href).href, model])),
                    budget = mainThreadBudget(signal, 8);
                const structure = order.filter(model => model.structure).length;
                let settled = 0,
                    failed = 0,
                    structureSettled = 0,
                    painted = false,
                    drawn = false;
                // 性能测量：first-paint 是第一批几何进场景画出来；ready 是房间固定结构与门口全部画出来。
                const paint = () => {
                    if (painted) return;
                    painted = true;
                    void batched.settled().then(() => {
                        if (signal.aborted) return;
                        view.requestRender();
                        setReady(true);
                    });
                };
                const draw = () => {
                    if (drawn) return;
                    drawn = true;
                    void batched.settled().then(() => {
                        if (signal.aborted) return;
                        view.requestRender();
                        performance.mark('guide-3d-first-paint', {detail: {...batched.stats}});
                    });
                };
                const progress = (model: GuideManifestModel, ok: boolean) => {
                    settled++;
                    if (!ok) failed++;
                    if (model.structure) structureSettled++;
                    loadProgress.scene(order.length, settled, failed);
                    if (structureSettled >= structure) paint();
                };
                loadProgress.scene(order.length, 0, 0);
                if (!structure) paint();
                await loader.streamModels(
                    order.map(model => model.url),
                    {
                        signal,
                        onModel: async (url, gltf) => {
                            const model = byUrl.get(url)!;
                            try {
                                await batched.addModel(gltf.scene, model.instances, budget);
                            } finally {
                                gltf.scene.traverse(node => {
                                    if (node instanceof THREE.Mesh) node.geometry.dispose();
                                    if (node instanceof THREE.SkinnedMesh) node.skeleton.dispose();
                                });
                            }
                            view.requestRender();
                            draw();
                            progress(model, true);
                        },
                        onError: (url, cause) => {
                            const model = byUrl.get(url);
                            if (!model) return;
                            addMissing(
                                modelLoadIssues(terrain, roomScene, {
                                    id: url,
                                    assetId: model.assetId,
                                    message: errorMessage(cause)
                                })
                            );
                            addMissing(doorwayIssues(roomScene, manifest.connectorAssets.get(model.assetId) ?? [], reportedDoorways, dimension ?? 0));
                            progress(model, false);
                        }
                    }
                );
                signal.throwIfAborted();
                await batched.settled();
                signal.throwIfAborted();
                if (!batched.stats.instances) throw Error('guide-3d-unavailable');
                draw();
                paint();
                // 全部到齐：区域范围换成实际几何的范围（迷雾参考面、按区取景用）。
                state.zoneBounds = new Map(
                    manifest.zones.map(zone => [zone, batched.zoneBounds(zone) ?? manifest.zoneBoxes.get(zone)!] as const).filter(([, box]) => !!box)
                );
                // 性能测量的就绪点：全部模型与贴图已经放进场景。
                loadProgress.finish();
                setReady(true);
                setComplete(true);
                performance.mark('guide-3d-view-ready', {detail: {...batched.stats}});
                void state.warmPick?.(mainThreadBudget(signal, 8)).catch(() => {} /* 预建失败不报：第一次点击时 pick 会照常现建 */);
            } catch (cause) {
                if (!signal.aborted) {
                    const unavailable = cause instanceof Error && cause.message === 'guide-3d-unavailable';
                    if (!unavailable) console.error('Guide terrain load failed', cause);
                    loadProgress.finish(true);
                    setError(tr(unavailable ? 'terrainUnavailable' : 'terrainFailed.' + loadFailureReason(cause)));
                }
            }
        })();
        return () => {
            controller.abort();
            stopFollow();
            if (state && current.current === state) {
                const tactics = state.view.scene.getObjectByName('guide-tactics');
                if (tactics instanceof THREE.Group) disposeGroup(tactics);
                clearTint(state);
                disposeGroup(state.markers);
                state.scene.dispose();
                current.current = null;
            }
            input.viewportRef(null);
            loader.dispose();
            view.dispose();
            callbacks.current.onHover(null);
        };
    }, [terrain, dimension, layerKey, retry]);
    useEffect(() => {
        if (current.current) {
            updateTint(current.current, props);
            updateDoors(current.current, props);
        }
    }, [props.emphasis, props.focus, props.hover, terrain]);
    useEffect(() => {
        const update = () => {
            const state = current.current;
            if (!state) return;
            // 主题换了：染色副本按新的任务层颜色重建。
            const zones = state.highlight.zones;
            clearTint(state);
            state.highlight.zones = new Set();
            updateTint(state, {...callbacks.current, emphasis: {...callbacks.current.emphasis, zones}} as Props);
            for (const node of state.markers.children)
                if (node instanceof THREE.InstancedMesh && node.userData.guideLayer === 'zones') {
                    (node.userData.guideAddresses as string[]).forEach((id, index) => {
                        const zone = callbacks.current.terrain.zones.find(zone => zone.id === id);
                        if (zone) node.setColorAt(index, new THREE.Color(layerHex(zone.layer)));
                    });
                    if (node.instanceColor) node.instanceColor.needsUpdate = true;
                }
            state.view.requestRender();
        };
        window.addEventListener('forge-theme-changed', update);
        return () => window.removeEventListener('forge-theme-changed', update);
    }, []);
    useEffect(() => {
        if (current.current) applyLayers(current.current, hidden);
    }, [hidden]);
    useEffect(() => {
        const state = current.current;
        if (!state) return;
        showBookmark(
            state,
            props.guide?.bookmarks.find(value => value.stepKey === props.pinnedStep),
            props
        );
    }, [props.guide, props.pinnedStep]);
    useEffect(() => {
        if (current.current) showDefense(current.current, props, hiddenRef.current);
    }, [props.defense]);
    useEffect(() => {
        const state = current.current,
            location = props.location;
        if (!state || !location || location.dimension !== props.dimension) return;
        // 去一个区（选中步骤、在列表里定位区域）：斜俯视框住整个区，不站进区里贴着墙看。
        if (state.zoneBounds.has(location.id) && frameGuide(state, 'selection', location.id)) return;
        if (teleportToZone(state.view, props.terrain, location.id)) return;
        const target = terrainPoint(location.position);
        state.view.setCameraPose(
            target
                .clone()
                .addScaledVector(DEFAULT_FORWARD, -10)
                .add(new THREE.Vector3(0, 6, 0))
                .toArray(),
            target.toArray()
        );
    }, [props.location, ready]);
    return (
        <div className="gm3 relative h-full min-h-0 w-full overflow-hidden bg-stage-3d" role="group" aria-label={tr('threeCanvas')}>
            <div ref={host} className="absolute inset-0" />
            {progressActive && !ready && <ViewportLoadProgress progress={loadProgress} />}
            {error && !ready && (
                <div
                    role="alert"
                    className="absolute left-1/2 top-1/2 z-10 flex w-[min(22rem,calc(100%-2rem))] -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-3 rounded-[var(--ui-radius-toolbar)] border border-[var(--ui-line)] bg-[var(--ui-bg-panel)] p-5 text-center shadow-lg"
                >
                    <p className="m-0 font-medium text-danger-ink">{error}</p>
                    <div className="flex flex-wrap justify-center gap-2">
                        <Button variant="secondary" onClick={() => setRetry(value => value + 1)}>
                            {tr('retry')}
                        </Button>
                    </div>
                </div>
            )}
            {!props.preview && (
                <GuideSceneReference
                    props={props}
                    missing={missing}
                    current={current}
                    error={error}
                    ready={complete}
                    retry={retry}
                    onRetry={() => setRetry(value => value + 1)}
                />
            )}
            {ready && <ZoneLabels props={props} current={current} />}
            {ready && !props.preview && (
                <Compass3D
                    current={current}
                    onReset={() => {
                        const state = current.current;
                        if (state) frameGuide(state, 'all');
                    }}
                />
            )}
        </div>
    );
}

/** 场景缺口的一句话：分开说地形缺了几处、摆设缺了几件（缺口清单在弹层里）。都没有时返回 null。 */
function missingSummary(missing: readonly MissingComponent[]): string | null {
    let terrain = 0,
        objects = 0;
    for (const issue of missing) {
        if (issue.category === 'terrain') terrain += issue.count ?? 1;
        else objects += issue.count ?? 1;
    }
    const parts = [
        terrain ? tr('missingTerrain', {count: formatNumber(terrain)}) : '',
        objects ? tr('missingObjects', {count: formatNumber(objects)}) : ''
    ].filter(Boolean);
    return parts.length ? parts.join(' · ') : null;
}

function GuideSceneReference({
    props,
    missing,
    current,
    error,
    ready,
    retry,
    onRetry
}: {
    props: Props;
    missing: readonly MissingComponent[];
    current: RefObject<Live | null>;
    error: string;
    ready: boolean;
    retry: number;
    onRetry: () => void;
}) {
    const [open, setOpen] = useState(false),
        [tab, setTab] = useState('resources');
    // 角落只放一个小按钮「地图参考」；缺了哪些模型写在悬停提示和弹层里，不在画面上挂一条计数横幅。
    const summary = missingSummary(missing);
    const reference = (fog: ReactNode | null) => (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger
                render={
                    <Button
                        variant="ghost"
                        size="sm"
                        title={summary ?? undefined}
                        aria-label={summary ? tr('sceneReference') + ' · ' + summary : undefined}
                        className="absolute right-3 top-3 z-20 bg-panel/80 text-fg-2"
                    />
                }
            >
                <Info aria-hidden="true" />
                {tr('sceneReference')}
                {summary && <span aria-hidden="true" className="size-1.5 rounded-full bg-warn" />}
            </PopoverTrigger>
            <PopoverContent align="end" className="w-96 gap-3">
                <PopoverTitle>{tr('sceneReference')}</PopoverTitle>
                <Tabs className="shrink-0" value={fog ? tab : 'resources'} onValueChange={value => setTab(String(value))}>
                    {fog && (
                        <TabsList aria-label={tr('sceneReference')}>
                            <TabsTrigger value="resources">{tr('resourceStatus')}</TabsTrigger>
                            <TabsTrigger value="fog">{tr('fogReference')}</TabsTrigger>
                        </TabsList>
                    )}
                    <TabsContent value="resources" keepMounted>
                        {error && (
                            <ul className="list-none p-0 text-danger" aria-label={tr('resourceStatus')}>
                                <li>{error}</li>
                            </ul>
                        )}
                        {missing.length ? (
                            <GuideSceneIssues props={props} missing={missing} current={current} />
                        ) : (
                            <p role="status">{tr(ready ? 'resourcesReady' : 'resourcesLoading')}</p>
                        )}
                        {(error || missing.some(row => row.reason === 'network')) && (
                            <Button variant="secondary" onClick={onRetry}>
                                {tr('retry')}
                            </Button>
                        )}
                    </TabsContent>
                    {fog && (
                        <TabsContent value="fog" keepMounted>
                            {fog}
                        </TabsContent>
                    )}
                </Tabs>
            </PopoverContent>
        </Popover>
    );
    return ready && current.current ? (
        <GuideMapFog
            key={props.terrain.generationId + ':' + props.dimension + ':' + props.layers.join(',') + ':' + retry}
            view={current.current.view}
            terrain={props.terrain}
            dimension={props.dimension ?? 0}
            visible={visibleZones(props)}
            zoneBounds={current.current.zoneBounds}
        >
            {reference}
        </GuideMapFog>
    ) : (
        reference(null)
    );
}

/** Keep every gap and its location, with one readable row per zone, kind and cause. */
function GuideSceneIssues({props, missing, current}: {props: Props; missing: readonly MissingComponent[]; current: RefObject<Live | null>}) {
    const groups = groupGuideSceneIssues(
        missing.flatMap(issue => (issue.zones.length ? [...new Set(issue.zones)].map(zone => ({...issue, zones: [zone]})) : [issue]))
    );
    const zones = [...new Set(groups.map(group => group.zone))];
    return (
        <ul className="m-0 mt-2 list-none space-y-3 p-0" aria-label={tr('resourceStatus')}>
            {zones.map(id => {
                const zone = id === null ? undefined : props.model.layout.zones.find(zone => zone.address === id);
                return (
                    <li key={id ?? 'shared'}>
                        {id && props.terrain.zones.some(zone => zone.id === id) ? (
                            <button
                                type="button"
                                className="text-accent-ink underline-offset-4 hover:underline"
                                onClick={() => {
                                    const view = current.current?.view;
                                    if (view && id) teleportToZone(view, props.terrain, id);
                                }}
                            >
                                {zone ? zoneTitle(zone) : t('guideScene.sharedArea')}
                            </button>
                        ) : (
                            <span>{zone ? zoneTitle(zone) : t('guideScene.sharedArea')}</span>
                        )}
                        <ul className="m-0 list-none space-y-1 p-0">
                            {groups
                                .filter(group => group.zone === id)
                                .map(group => (
                                    <li key={group.kind + ':' + group.reason}>
                                        <span>
                                            {t('guideScene.kind.' + group.kind)} × {formatNumber(group.count)}
                                        </span>
                                        <p className="m-0 text-ui-xs text-fg-3">{t('guideScene.reason.' + group.reason)}</p>
                                    </li>
                                ))}
                        </ul>
                    </li>
                );
            })}
        </ul>
    );
}

/** 3D 的指北针：视口每画一帧按镜头朝向转（只在角度变了时重画）；点一下回到默认斜视机位（北朝右上）。只在视口就绪后挂载。 */
function Compass3D({current, onReset}: {current: RefObject<Live | null>; onReset: () => void}) {
    const [angle, setAngle] = useState(0);
    useEffect(() => {
        const view = current.current?.view;
        if (!view) return;
        let shown = 0;
        const forward = new THREE.Vector3(),
            right = new THREE.Vector3();
        const update = () => {
            const next = northAngle(view.camera, forward, right);
            if (Math.abs(shown - next) <= 0.008) return;
            shown = next;
            setAngle(next);
        };
        update();
        return view.onFrame(update);
    }, [current]);
    return <GuideCompass className="gm3-compass" angle={angle} onReset={onReset} />;
}
function ZoneLabels({props, current}: {props: Props; current: RefObject<Live | null>}) {
    const root = useRef<HTMLDivElement>(null);
    const visible = visibleZones(props),
        zones = props.model.zones.filter(row => visible.has(row.zone.address));
    useEffect(() => {
        const state = current.current;
        if (!state) return;
        let lastHost: HTMLDivElement | null = null,
            lastWidth = 0,
            lastHeight = 0;
        let labels: {node: HTMLElement; spot: THREE.Vector3}[] = [];
        const projected = new THREE.Vector3(),
            sizes = new WeakMap<HTMLElement, [number, number]>(),
            seen = new THREE.Matrix4(),
            seenProjection = new THREE.Matrix4();
        const update = () => {
            const host = root.current;
            if (host) {
                const canvas = state.view.renderer.domElement,
                    width = canvas.clientWidth,
                    height = canvas.clientHeight,
                    camera = state.view.camera;
                // Labels only move with the camera, the canvas size or a freshly mounted label layer; an unchanged view costs nothing per frame.
                if (
                    host === lastHost &&
                    width === lastWidth &&
                    height === lastHeight &&
                    seen.equals(camera.matrixWorld) &&
                    seenProjection.equals(camera.projectionMatrix)
                )
                    return;
                // 标签节点和它们的区域标注点只在标签层换了以后找一遍，不是镜头每动一帧都查。
                if (host !== lastHost)
                    labels = zones.flatMap(row => {
                        const node = host.querySelector<HTMLElement>(`[data-zone-label="${row.zone.address}"]`),
                            zone = props.terrain.zones.find(entry => entry.id === row.zone.address);
                        return node && zone ? [{node, spot: terrainPoint(zoneSpot(props.terrain, zone)).add(new THREE.Vector3(0, 2.2, 0))}] : [];
                    });
                lastHost = host;
                lastWidth = width;
                lastHeight = height;
                seen.copy(camera.matrixWorld);
                seenProjection.copy(camera.projectionMatrix);
                const placed: {node: HTMLElement; x: number; y: number; depth: number}[] = [],
                    offscreen: HTMLElement[] = [];
                for (const {node, spot} of labels) {
                    // 区域名挂在区域标注点上方（实机位置），不取 2D 排版框的角。
                    const at = projected.copy(spot).project(state.view.camera);
                    if (at.z < -1 || at.z > 1 || Math.abs(at.x) > 1.1 || Math.abs(at.y) > 1.1) offscreen.push(node);
                    else placed.push({node, x: Math.round(((at.x + 1) / 2) * width), y: Math.round(((1 - at.y) / 2) * height), depth: at.z});
                }
                // 标签互相压住时只留离镜头近的那个；拉近后被让掉的标签自然回来。尺寸先读完，再统一改显隐和位置，一帧里不强制排版。
                for (const {node} of placed)
                    if (!node.hidden) {
                        const facts = node.lastElementChild as HTMLElement | null;
                        sizes.set(node, [Math.max(node.offsetWidth, facts?.offsetWidth ?? 0), node.offsetHeight + (facts?.offsetHeight ?? 0) + 4]);
                    }
                for (const node of offscreen) node.hidden = true;
                const taken: {left: number; top: number; right: number; bottom: number}[] = [];
                for (const {node, x: anchor, y} of placed.sort((a, b) => a.depth - b.depth)) {
                    // 靠右边的区：标签整块往左收进画面，不被右栏切掉。
                    const [w, h] = sizes.get(node) ?? [180, 64],
                        x = Math.max(0, Math.min(anchor, width - w - 8)),
                        box = {left: x, top: y, right: x + w, bottom: y + h};
                    node.hidden = false;
                    node.style.transform = `translate(${x}px,${y}px)`;
                    if (taken.some(other => box.left < other.right && box.right > other.left && box.top < other.bottom && box.bottom > other.top)) {
                        node.hidden = true;
                        continue;
                    }
                    taken.push(box);
                }
            }
        };
        // 视口每画一帧看一次；标签层隐藏后重新挂上时没有新帧，所以依赖里带上隐藏项，挂上就立刻摆一次。
        update();
        return state.view.onFrame(update);
    }, [props.model, props.terrain, props.dimension, props.layers, props.hiddenMarkers]);
    if (props.hiddenMarkers?.has('zones')) return null;
    return (
        <div ref={root} className="gm3-zone-labels">
            {zones.map(row => (
                <div
                    key={row.zone.address}
                    data-zone-label={row.zone.address}
                    data-layer={row.zone.layer}
                    className="gm3-zone-label"
                    style={{'--layer': guideLayerColor(row.zone.layer)} as never}
                >
                    <button type="button" onClick={() => props.onSelect(row.zone.address)}>
                        {zoneTitle(row.zone)}
                    </button>
                    <button
                        type="button"
                        className="gm3-zone-teleport"
                        aria-label={tr('teleportTo', {zone: zoneTitle(row.zone)})}
                        title={tr('teleportTo', {zone: zoneTitle(row.zone)})}
                        onClick={() => {
                            const view = current.current?.view;
                            if (view) teleportToZone(view, props.terrain, row.zone.address);
                        }}
                    >
                        <LocateFixed aria-hidden="true" />
                    </button>
                    {!props.hiddenMarkers?.has('tactics') && (
                        <ZoneTacticIcons tactic={props.zoneTactics?.get(row.zone.address)} advice={row.zone.sneakRecommended === true} />
                    )}
                    <div className="absolute left-0 top-full mt-1 flex w-max max-w-64 flex-wrap gap-x-2 gap-y-1 rounded-control bg-panel/90 px-2 py-1 text-ui-sm text-fg-2 pointer-events-none [&>span]:whitespace-nowrap">
                        {zoneFacts(row.zone, props.model)
                            .filter(fact => fact.group === 'resources' || fact.key === 'terminal')
                            .map(fact => {
                                const Icon = fact.icon,
                                    title = fact.resource ? tr('detail.resource.' + fact.resource) : tr('terrainObject.terminal');
                                return (
                                    <span key={fact.key} className="inline-flex items-center gap-1" title={title} aria-label={title + ' ' + fact.text}>
                                        <Icon className="size-3.5" aria-hidden="true" />
                                        {fact.text}
                                    </span>
                                );
                            })}
                        {/* 同名物品合成一条（三张 Personnel ID 写「× 3」，不列三行「× 1」）。 */}
                        {[
                            ...props.model.chips
                                .filter(chip => chip.zone === row.zone.address)
                                .reduce((names, chip) => {
                                    const name = chipName(chip, chip.itemIndex === undefined ? undefined : props.model.layout.items[chip.itemIndex]);
                                    return names.set(name, (names.get(name) ?? 0) + chip.count);
                                }, new Map<string, number>())
                        ].map(([name, count]) => (
                            <span key={name}>
                                {name} × {formatNumber(count)}
                            </span>
                        ))}
                    </div>
                </div>
            ))}
        </div>
    );
}
