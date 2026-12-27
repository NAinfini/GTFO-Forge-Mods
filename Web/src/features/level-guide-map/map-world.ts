// 攻略坐标与场景坐标（glTF 帧，米）共用的常量与指北换算。只有纯计算，不碰 three.js 与 DOM。

/** 攻略画布单位 / 米（与实机地形投影同一比例）。 */
export const PLAN_UNITS_PER_METRE = 8;
export type Vec3 = {x: number; y: number; z: number};
/** 游戏内地图的北：Unity +Z（游戏 Tab 地图 CM_PageMap 的 WorldNorth=(0,0,1)，WorldEast=(1,0,0)）。场景用 glTF 帧（x 取反），北仍是 +z，东是 -x。 */
export const WORLD_NORTH: Vec3 = {x: 0, y: 0, z: 1};
const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;
/** 北在屏幕上的方向：从屏幕正上方顺时针转过的角度（弧度）。right、up 是屏幕向右、向上在场景里的方向（不必单位长）。 */
export const northOnScreen = (right: Vec3, up: Vec3) => Math.atan2(dot(right, WORLD_NORTH), dot(up, WORLD_NORTH));
