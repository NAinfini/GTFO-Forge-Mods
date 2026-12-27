import * as THREE from 'three';
import {roomAirWallColors} from '../../forge/room/room-air-wall.ts';

// 作者视口里的半透明标记：游戏里不画任何东西的对象（特效、贴花、出生点、空气墙、只挡玩家的墙、导入时没带来的模型）在这里画成
// 半透明体加描边，让作者看见它放在哪、占多大。房间工坊与地图工坊共用这一处材质与绘制，导出截图时整层藏起来。

export type AuthoringMarkerKind = 'ghost' | 'airWall' | 'playerWall';
const styles: Record<AuthoringMarkerKind, {color: number; opacity: number; emissive: number}> = {
    ghost: {color: 0xe3a85c, opacity: 0.24, emissive: 0.25},
    airWall: {color: roomAirWallColors.all, opacity: 0.28, emissive: 0.3},
    playerWall: {color: roomAirWallColors.players, opacity: 0.28, emissive: 0.3}
};
export const authoringMarkerKinds = Object.keys(styles) as readonly AuthoringMarkerKind[];

/** The translucent body. `opacity` overrides the kind's own for a marker that must stand out more (a 0.5 m stand-in). */
export function authoringMarkerMaterial(kind: AuthoringMarkerKind, opacity?: number): THREE.MeshStandardMaterial {
    const style = styles[kind];
    return new THREE.MeshStandardMaterial({
        color: style.color,
        emissive: style.color,
        emissiveIntensity: style.emissive,
        transparent: true,
        opacity: opacity ?? style.opacity,
        side: THREE.DoubleSide,
        depthWrite: false
    });
}
export function authoringMarkerEdgeMaterial(kind: AuthoringMarkerKind): THREE.LineBasicMaterial {
    return new THREE.LineBasicMaterial({color: styles[kind].color, transparent: true, opacity: 0.95, depthWrite: false});
}

/** Marks an object as part of the authoring layer: pointer rays pass through it and a work capture leaves it out. */
export function markAuthoringOverlay<T extends THREE.Object3D>(object: T): T {
    object.userData.authoringOverlay = true;
    return object;
}
/** The outline of a marker body, drawn with the body's own transform. It never takes a pointer hit: picking is the body's job. */
export function authoringMarkerOutline(edges: THREE.BufferGeometry, material: THREE.LineBasicMaterial): THREE.LineSegments {
    const outline = markAuthoringOverlay(new THREE.LineSegments(edges, material));
    outline.raycast = () => {};
    return outline;
}
