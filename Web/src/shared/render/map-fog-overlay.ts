import * as THREE from 'three';
import {t} from '../i18n/i18n.ts';
import type {MapRoom} from '../../forge/map/map-types.ts';
import type {RoomWorldPlacement} from '../../forge/map/map-room-layout.ts';
import type {fogRepellerReferences, FogPreviewStage} from '../../forge/map/map-fog-preview.ts';
import type {DimensionBaselineIdentity} from '../../forge/map/dimension-baselines.ts';

export interface FogReferenceBounds {
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
}

/** Same normalized placement frame as the author viewport; no per-room ground offset is added to fog height. */
export function fogReferenceBounds(rooms: readonly MapRoom[], placements: ReadonlyMap<string, RoomWorldPlacement>): FogReferenceBounds | null {
    let result: FogReferenceBounds | null = null;
    for (const room of rooms) {
        const placement = placements.get(room.id);
        if (!placement) continue;
        const turn = placement.rotation % 180 !== 0,
            width = room.size[turn ? 2 : 0],
            depth = room.size[turn ? 0 : 2];
        if (!Number.isFinite(width) || !Number.isFinite(depth)) continue;
        const [x, , z] = placement.position,
            box = {minX: x! - width! / 2, maxX: x! + width! / 2, minZ: z! - depth! / 2, maxZ: z! + depth! / 2};
        result = result
            ? {
                  minX: Math.min(result.minX, box.minX),
                  maxX: Math.max(result.maxX, box.maxX),
                  minZ: Math.min(result.minZ, box.minZ),
                  maxZ: Math.max(result.maxZ, box.maxZ)
              }
            : box;
    }
    return result;
}

function dispose(group: THREE.Group) {
    group.traverse(node => {
        if (node instanceof THREE.Mesh || node instanceof THREE.Line) node.geometry.dispose();
        if (node instanceof THREE.Mesh || node instanceof THREE.Line || node instanceof THREE.Sprite) {
            for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
                if (material instanceof THREE.SpriteMaterial) material.map?.dispose();
                material.dispose();
            }
        }
    });
    group.clear();
}
function label(value: string) {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 48;
    const ctx = canvas.getContext('2d')!;
    ctx.font = '24px sans-serif';
    canvas.width = Math.max(256, Math.ceil(ctx.measureText(value).width) + 32);
    ctx.fillStyle = '#171e22';
    ctx.fillRect(0, 0, canvas.width, 48);
    ctx.fillStyle = '#eaf0f2';
    ctx.font = '24px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(value, canvas.width / 2, 33);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    // A ruler label keeps a readable screen size when the camera passes its edge.
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({map: texture, depthTest: false, sizeAttenuation: false}));
    sprite.scale.set((0.1 * canvas.width) / 256, 0.019, 1);
    return sprite;
}
/** Reference annotations only. They have no mapEntity and never participate in selection/ground raycasts. */
export function createMapFogOverlay(scene: THREE.Scene) {
    const group = new THREE.Group(),
        surface = new THREE.Group(),
        repellers = new THREE.Group();
    group.name = 'map-fog-reference';
    surface.name = 'map-fog-surface';
    repellers.name = 'map-fog-repellers';
    group.add(surface, repellers);
    scene.add(group);
    group.renderOrder = 30;
    group.traverse(node => {
        node.raycast = () => {};
    });
    return {
        group,
        surface(
            bounds: FogReferenceBounds | null,
            height: number | null,
            color: string,
            stage?: FogPreviewStage,
            groundY: number | null = null,
            frameOriginY = 0,
            identity?: DimensionBaselineIdentity
        ) {
            dispose(surface);
            surface.userData = {height: null};
            surface.position.y = -frameOriginY;
            if (!bounds || height === null || !Number.isFinite(height)) return;
            const width = Math.max(1, bounds.maxX - bounds.minX),
                depth = Math.max(1, bounds.maxZ - bounds.minZ);
            const plane = new THREE.Mesh(
                new THREE.PlaneGeometry(width, depth),
                new THREE.MeshBasicMaterial({color, transparent: true, opacity: 0.13, side: THREE.DoubleSide, depthWrite: false, depthTest: false, fog: false})
            );
            plane.rotation.x = -Math.PI / 2;
            plane.position.set((bounds.minX + bounds.maxX) / 2, height, (bounds.minZ + bounds.maxZ) / 2);
            plane.renderOrder = 30;
            const edge = new THREE.LineLoop(
                new THREE.BufferGeometry().setFromPoints([
                    new THREE.Vector3(bounds.minX, height, bounds.minZ),
                    new THREE.Vector3(bounds.maxX, height, bounds.minZ),
                    new THREE.Vector3(bounds.maxX, height, bounds.maxZ),
                    new THREE.Vector3(bounds.minX, height, bounds.maxZ)
                ]),
                new THREE.LineBasicMaterial({color, transparent: true, opacity: 0.9, depthTest: false, fog: false})
            );
            const x = bounds.minX,
                z = bounds.minZ,
                points = [new THREE.Vector3(x, height - 3, z), new THREE.Vector3(x, height + 3, z)];
            for (let delta = -3; delta <= 3; delta++) points.push(new THREE.Vector3(x, height + delta, z), new THREE.Vector3(x + 0.65, height + delta, z));
            const ruler = new THREE.LineSegments(
                new THREE.BufferGeometry().setFromPoints(points),
                new THREE.LineBasicMaterial({color: 0xeaf0f2, depthTest: false, fog: false})
            );
            const title = label(
                t('fogHeight.unverifiedLabel') +
                    ' · ' +
                    (groundY === null
                        ? `${Number(height.toFixed(3))} m`
                        : `${Number(groundY.toFixed(3))} + ${Number((height - groundY).toFixed(3))} = ${Number(height.toFixed(3))} m`)
            );
            title.position.set(x + 2, height + 0.6, z);
            const unit = label('1 m');
            unit.position.set(x + 2, height + 2, z);
            surface.add(plane, edge, ruler, title, unit);
            surface.userData = {
                height,
                heightFrame: groundY === null ? 'dimension-relative' : 'world',
                groundY,
                frameOriginY,
                identity: identity ?? null,
                verification: 'unverified',
                stage: stage?.id,
                source: stage?.source,
                ownerLayer: stage?.ownerLayer,
                ownerChainId: stage?.ownerChainId,
                round: stage?.round,
                hostId: stage?.hostId,
                behaviorReference: stage?.behaviorReference,
                behaviorNode: stage?.behaviorNode
            };
            plane.userData = {...surface.userData};
            surface.traverse(node => {
                node.raycast = () => {};
                node.renderOrder = 31;
            });
        },
        repellers(rows: ReturnType<typeof fogRepellerReferences>, placements: ReadonlyMap<string, RoomWorldPlacement>, visible: boolean) {
            dispose(repellers);
            repellers.visible = visible;
            if (!visible) return;
            for (const row of rows) {
                const placement = placements.get(row.roomId);
                if (!placement) continue;
                const position = new THREE.Vector3()
                    .fromArray(row.position)
                    .applyAxisAngle(new THREE.Vector3(0, 1, 0), -THREE.MathUtils.degToRad(placement.rotation))
                    .add(new THREE.Vector3(...placement.position));
                // A cross is a position marker, never a substitute for an unverified native radius.
                const marker =
                    row.radius !== null
                        ? new THREE.Mesh(
                              new THREE.SphereGeometry(row.radius, 16, 12),
                              new THREE.MeshBasicMaterial({
                                  color: 0x57c7d9,
                                  wireframe: true,
                                  transparent: true,
                                  opacity: 0.45,
                                  depthTest: false,
                                  depthWrite: false,
                                  fog: false
                              })
                          )
                        : new THREE.LineSegments(
                              new THREE.BufferGeometry().setFromPoints([
                                  new THREE.Vector3(-0.3, 0, 0),
                                  new THREE.Vector3(0.3, 0, 0),
                                  new THREE.Vector3(0, -0.3, 0),
                                  new THREE.Vector3(0, 0.3, 0),
                                  new THREE.Vector3(0, 0, -0.3),
                                  new THREE.Vector3(0, 0, 0.3)
                              ]),
                              new THREE.LineBasicMaterial({color: 0x57c7d9, depthTest: false, fog: false})
                          );
                marker.position.copy(position);
                marker.userData = {referenceId: row.id, referenceRadius: row.radius, referenceKind: row.kind, referenceBasis: row.basis, source: row.source};
                marker.raycast = () => {};
                marker.renderOrder = 32;
                repellers.add(marker);
                const title = label(
                    t('mapViewport.fog.' + row.kind) +
                        ' · ' +
                        (row.radius === null ? t('mapViewport.fog.rangeUnverified') : t('mapViewport.fog.radius.' + row.basis, {radius: row.radius}))
                );
                title.position.copy(position).add(new THREE.Vector3(0, 0.6, 0));
                title.raycast = () => {};
                title.renderOrder = 33;
                repellers.add(title);
            }
        },
        dispose() {
            dispose(surface);
            dispose(repellers);
            group.removeFromParent();
        }
    };
}
