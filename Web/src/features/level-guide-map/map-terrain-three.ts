import * as THREE from 'three';

/** 原版 Unity 左手系 → 本站 glTF 发布帧；同 room-pose.ts 的 X 镜像。 */
export function terrainPoint(point: readonly number[]): THREE.Vector3 {
    return new THREE.Vector3(-point[0]!, point[1]!, point[2]!);
}

export function terrainRotation(rotation: readonly number[]): THREE.Quaternion {
    return new THREE.Quaternion(rotation[0]!, -rotation[1]!, -rotation[2]!, rotation[3]!).normalize();
}
