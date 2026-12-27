/** 「移到这里」用的落点：人所在的位置（当前视角），不是相机那一点本身。房间工坊和地图工坊共用。 */
type Vec3 = readonly [number, number, number];
export type ViewPlacementKind = 'ground' | 'surface' | 'ahead';
export interface ViewPlacement {
    point: [number, number, number];
    kind: ViewPlacementKind;
}
/** 从 origin 沿 direction 打一条射线，返回第一个可见表面上的命中点；没命中是 null。 */
export type ViewCast = (origin: Vec3, direction: Vec3) => Vec3 | null;
/** 相机正前方的距离（米），往下找地面；视线与地面都没有结果时落在相机前方的这个距离。 */
export const viewPlacementReach = 2,
    viewPlacementAhead = 4;

/**
 * 1. 相机正前方约 2 米（水平方向）处往下找地面，`ground`；
 * 2. 下面没有地面，就放在视线击中的表面上，`surface`；
 * 3. 都没有，就放在相机前方固定距离处，`ahead`。
 * y 向上。
 */
export function viewPlacement(eye: Vec3, forward: Vec3, cast: ViewCast): ViewPlacement {
    const flat = Math.hypot(forward[0], forward[2]),
        level: Vec3 = flat > 1e-3 ? [forward[0] / flat, 0, forward[2] / flat] : forward;
    const above: Vec3 = [eye[0] + level[0] * viewPlacementReach, eye[1] + level[1] * viewPlacementReach, eye[2] + level[2] * viewPlacementReach];
    const ground = cast(above, [0, -1, 0]);
    if (ground) return {point: [ground[0], ground[1], ground[2]], kind: 'ground'};
    const surface = cast(eye, forward);
    if (surface) return {point: [surface[0], surface[1], surface[2]], kind: 'surface'};
    return {
        point: [eye[0] + forward[0] * viewPlacementAhead, eye[1] + forward[1] * viewPlacementAhead, eye[2] + forward[2] * viewPlacementAhead],
        kind: 'ahead'
    };
}

/** 把包围盒的底部中心搬到 target 所需的平移（y 向上）。 */
export function translationToStand(box: {min: Vec3; max: Vec3}, target: Vec3): [number, number, number] {
    return [target[0] - (box.min[0] + box.max[0]) / 2, target[1] - box.min[1], target[2] - (box.min[2] + box.max[2]) / 2];
}
