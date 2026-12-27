/** 开局电梯落地后的样子，给降落位置的预览用。几何只有 `catalog/forge-release/elevator-cage.json` 这一个来源：
 *  模组（`EntryLandingApplier`）把同一份文件嵌进 ForgeEngine，按四个座位离座时的水平中心回推落笼终点，
 *  每人落在自己座位正下方，高度取降落点的高度。
 *
 *  文件里的数是电梯笼自己的 Unity 局部米（+z 从笼原点指向座位）。降落点是四个座位的中心，所以这里换成以降落点为原点、
 *  降落朝向为 +z 的发布帧局部坐标：发布帧比 Unity 局部多一个 X 镜像（`room-pose.ts`），x 取反，朝向照发布帧的 yaw 转。 */
import cage from '../../../../catalog/forge-release/elevator-cage.json' with {type: 'json'};

export interface LandingCageLayout {
    /** 四个座位的水平落点 [x, z]，下标是原版玩家序号（0–3）。 */
    seats: readonly (readonly [number, number])[];
}

const centre = cage.seatExit.reduce(([x, z], seat) => [x + seat[0] / cage.seatExit.length, z + seat[1] / cage.seatExit.length], [0, 0]);

export const landingCageLayout: LandingCageLayout = {
    seats: cage.seatExit.map(seat => [centre[0] - seat[0], seat[1] - centre[1]] as const)
};
