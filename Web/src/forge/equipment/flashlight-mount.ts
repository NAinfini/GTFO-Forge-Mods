import {z} from 'zod';
import {gearPartMaximumMagnitude, normalizedEulerDegrees, type GearPartVector} from './gear-part-transforms.ts';
// 手电配件的光源位置与外壳显示：模组 `Mods/ForgeEngine/Weapon/Native/Content/GearPartFlashlightApplier.cs` 与网站共用的唯一数据合同。
// 光仍然是原版手电配件的原版光源（亮度、颜色、角度、电量、开关与联机都照原版），这里只动它的挂点：
//   - `light`：挂点在手电配件本地坐标里的位置（米）与欧拉角（度），位置与朝向一起写；
//   - `hideShell`：不画原版手电模型，配件物体本身保持启用（挂点与光在它下面）。
// 导出进武器文档的 `forge.vanilla.flashlight` 块（与手电设置行共用一个块）：
//   { "HideShell": true, "LightPosition": [x,y,z], "LightRotation": [x,y,z] }
// 缺省项表示"文档没说"，游戏保持原样。

/** 手电配件的原生组件号（`eGearComponent.FlashlightPart`）。 */
export const flashlightPartComponent = 25;
/** 光源挂点在配件本地坐标里没改过时的位置与朝向：配件原点，朝前（游戏里 +Z）。预览与"恢复"用同一组数。 */
export const flashlightLightDefault: {position: GearPartVector; rotation: GearPartVector} = {position: [0, 0, 0], rotation: [0, 0, 0]};

const finite = z.number().refine(value => Number.isFinite(value) && Math.abs(value) <= gearPartMaximumMagnitude);
const vector = z.tuple([finite, finite, finite]);
export const flashlightMountSchema = z.strictObject({
    hideShell: z.boolean().optional(),
    light: z.strictObject({position: vector, rotation: vector}).optional()
});
export type FlashlightMount = z.infer<typeof flashlightMountSchema>;

/** 空的挂点设置从状态里删掉，不留空对象。 */
export function withFlashlightMount<T extends {flashlightMount?: FlashlightMount}>(
    state: T,
    mount: FlashlightMount
): Omit<T, 'flashlightMount'> & {flashlightMount?: FlashlightMount} {
    const {flashlightMount: _old, ...rest} = state;
    const next: FlashlightMount = {...(mount.hideShell ? {hideShell: true} : {}), ...(mount.light ? {light: mount.light} : {})};
    return Object.keys(next).length ? {...rest, flashlightMount: next} : rest;
}

/** 导出块里的三项；欧拉角折进 [0,360)，与部件姿态同一种写法。没有任何设置返回 null。 */
export function flashlightMountExport(mount: FlashlightMount | undefined): Record<string, unknown> | null {
    if (!mount) return null;
    const block: Record<string, unknown> = {};
    if (mount.hideShell) block.HideShell = true;
    if (mount.light) {
        block.LightPosition = [...mount.light.position];
        block.LightRotation = mount.light.rotation.map(normalizedEulerDegrees);
    }
    return Object.keys(block).length ? block : null;
}
