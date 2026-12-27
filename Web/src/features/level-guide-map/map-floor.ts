import type {Point} from './map-types.ts';

// 能站的地面：烘焙的行走面（含门洞地面）。一个画布点下面有行走面就能站人；
// 低处、高处的行走面一样能站（高差只用明暗表现），只有真正没有行走面的地方是空。
// 时间表里所有人物、敌人、箱柜的位置都放到这上面：站不住的点挪到最近能站的地方，两点之间的直线跨过空处时沿地面格子绕过去。
// 只在有烘焙地面时用；示意布局与教程按区域矩形站位，不需要它。

export type GuideFloor = {
    /** 画布点能站人；给了区域时只认这一区的行走面与门洞。 */
    standable(point: Point, zone?: string): boolean;
    /** 离 point 最近的能站的点：先找这一区的，找不到再找任何行走面（都找不到时原样返回）。 */
    nearest(point: Point, zone?: string): Point;
    /** 从 a 走到 b：直线都在行走面上时原样两点；跨过空处时沿地面格子绕过去（含两端）；烘焙地面断开（楼梯、接缝）时跨过最短的空处；太远或跨维度时原样两点。 */
    path(a: Point, b: Point): Point[];
    /** path 跨过的空处（烘焙地面断开、行走面之间没有连着的路）：每段是从地面走到地面的格子折线，去重。用来查地面数据缺口。 */
    readonly bridges: readonly GuideBridge[];
};
type GuideBridge = {points: readonly Point[]; metres: number};
