import {z} from 'zod';
import {Quaternion, Vector3} from 'three';
import type {WeaponModelAttachment} from '../model-assembly.ts';
import {gunOwnHands} from './gun-hand-shapes.ts';
import {gunHoldPresetForHand, gunHoldPresets, type GunHoldPreset, type GunVector} from './gun-hold.ts';
import {formatVersion} from '../forge-version.ts';

// 整枪模式：顶替部件（`replaces`）是 `BaseItem` 的那件模型附件当整把枪挂在原版底枪上（ForgeVisual `GunMount`，原版网格隐藏，双手贴模型自己的手插槽）；
// 这里只存作者微调与模型自身的事实点，不存手点。
// 持枪预设按这把枪自己的零件定（前部带的左手动画，`gun-hold.json` presets 的 leftAnim）：游戏里双手贴的是底枪自己的手节点，
// 借来的握法和选的手型都不换这些节点，预览和游戏用同一个依据。
// 两只手来自模型自己的 `RightHand` / `LeftHand` 插槽和预设的原版握姿；缺失的左手由规则推导。作者只微调手（`adjust` 的
// offset/angle）和枪口、瞄准点、抛壳口、手电这些模型自身坐标系里的点（附件的位置、旋转、缩放之前，米）。
// 导出时随附件姿态换进装配坐标系，写成 ForgeVisual 的 `forge-gun-grips` 第 2 版（按装配 id），ForgeWeapon 运行时交给
// `GunMountOptions.Grips`。

const finite = z.number().refine(Number.isFinite);
const point = z.tuple([finite, finite, finite]);
const hand = z.strictObject({offset: point.optional(), angle: finite.optional()});
export const wholeGunSchema = z.strictObject({
    muzzle: point.optional(),
    sight: point.optional(),
    shellEject: point.optional(),
    flashlight: point.optional(),
    adjust: z.strictObject({right: hand.optional(), left: hand.optional()}).optional()
});
export type WholeGun = z.infer<typeof wholeGunSchema>;
/** 顶替一个原版零件的模型（如枪管）上的事实点：枪口、左手、瞄准点各可不填，不填就还是原版的；坐标同整枪的模型事实点。 */
export const gunPartPointsSchema = z.strictObject({attachment: z.string(), muzzle: point.optional(), leftHand: point.optional(), sight: point.optional()});
export type GunPartPoints = z.infer<typeof gunPartPointsSchema>;
type WholeGunAttachment = Pick<WeaponModelAttachment, 'id' | 'host' | 'transform' | 'replaces'>;
/** 顶替整把枪（`replaces: 'BaseItem'`）的那件模型附件。 */
export const wholeGunAttachment = <T extends Pick<WeaponModelAttachment, 'replaces'>>(attachments: readonly T[]) =>
    attachments.find(row => row.replaces === 'BaseItem');

type GunParts = Readonly<Record<string, string | null>>;
/** 这组零件的手位正好是某个预设（只有前部缺失、读不到手型时不是）；否则预览按步枪画，游戏不受影响。 */
export const wholeGunExactPreset = (parts: GunParts): GunHoldPreset | undefined => gunHoldPresetForHand(gunOwnHands(parts).left);
/** 这把枪自己的零件对应的持枪预设。 */
export const wholeGunPreset = (parts: GunParts): GunHoldPreset => wholeGunExactPreset(parts) ?? gunHoldPresets.find(preset => preset.id === 'rifle')!;

/** 模型自身坐标系里的点换到装配坐标系（附件的位置、旋转、缩放之后）：运行时模型根就是这个坐标系。 */
export function wholeGunPoint(attachment: Pick<WeaponModelAttachment, 'transform'>, value: GunVector): GunVector {
    const {position, rotation, scale} = attachment.transform;
    const v = new Vector3(value[0] * scale[0], value[1] * scale[1], value[2] * scale[2])
        .applyQuaternion(new Quaternion(...rotation))
        .add(new Vector3(...position));
    return [v.x, v.y, v.z];
}

/** 整枪模式哪里不能导出：返回每条问题的翻译键（有模型顶替整把枪时才查）。 */
export function wholeGunProblems(wholeGun: WholeGun | undefined, attachments: readonly WholeGunAttachment[], gun: boolean): string[] {
    const attachment = wholeGunAttachment(attachments);
    if (!attachment) return wholeGun ? ['workshop.wholeGun.modelMissing'] : [];
    return gun ? [] : ['workshop.wholeGun.notGun'];
}

/** 零件模型的事实点与跟随节点的模型哪里不能导出（翻译键）。 */
export function gunPointProblems(
    points: GunPartPoints | undefined,
    followers: readonly string[] | undefined,
    attachments: readonly WholeGunAttachment[]
): string[] {
    const problems: string[] = [];
    if (points && !attachments.some(row => row.id === points.attachment && row.replaces !== undefined && row.replaces !== 'BaseItem'))
        problems.push('workshop.partPoints.noPart');
    if (
        followers?.some((id, index) => followers.indexOf(id) !== index || !attachments.some(row => row.id === id && row.replaces === undefined)) ||
        (followers?.length && !wholeGunAttachment(attachments))
    )
        problems.push('workshop.follow.noWholeGun');
    return problems;
}

/** 枪口还是原版枪的位置时的提醒（翻译键）：换了整把枪或前部却没设枪口，枪口火光和子弹还从原版的位置出来；不挡导出。 */
export function gunMuzzleHint(
    wholeGun: WholeGun | undefined,
    points: GunPartPoints | undefined,
    attachments: readonly WholeGunAttachment[]
): string | undefined {
    if (wholeGunAttachment(attachments)) return wholeGun?.muzzle ? undefined : 'workshop.wholeGun.muzzleUnset';
    const front = attachments.find(row => row.replaces === 'FrontPart');
    return front && !(points?.attachment === front.id && points.muzzle) ? 'workshop.partPoints.muzzleUnset' : undefined;
}

/** 导出：`forge-gun-grips` 第 2 版，只有这一行（键是顶替整把枪的装配 id）；手不写进包，写的是预设、作者设的模型事实点与 `adjust` 微调。 */
export function exportGunGrips(saved: WholeGun | undefined, attachments: readonly WholeGunAttachment[], parts: GunParts) {
    const attachment = wholeGunAttachment(attachments);
    if (!attachment) return null;
    const preset = wholeGunPreset(parts);
    const wholeGun = saved ?? {};
    const at = (value: GunVector) => wholeGunPoint(attachment, value);
    const adjust = Object.fromEntries(
        (['right', 'left'] as const).flatMap(side => {
            const row = wholeGun.adjust?.[side];
            if (!row || (!row.offset?.some(Boolean) && !row.angle)) return [];
            return [[side, {...(row.offset?.some(Boolean) ? {offset: [...row.offset]} : {}), ...(row.angle ? {angle: row.angle} : {})}]];
        })
    );
    return {
        format: 'forge-gun-grips',
        schemaVersion: formatVersion,
        models: {
            [attachment.id]: {
                preset: preset.id,
                ...(wholeGun.muzzle ? {muzzle: at(wholeGun.muzzle)} : {}),
                ...(wholeGun.sight ? {sight: at(wholeGun.sight)} : {}),
                ...(wholeGun.shellEject ? {shellEject: at(wholeGun.shellEject)} : {}),
                ...(wholeGun.flashlight ? {flashlight: at(wholeGun.flashlight)} : {}),
                ...(Object.keys(adjust).length ? {adjust} : {})
            }
        }
    };
}

/** 导出：`forge-gun-part-points` 第 1 版（键是顶替零件的装配 id）；一个点都没填就不写。 */
export function exportGunPartPoints(points: GunPartPoints | undefined, attachments: readonly WholeGunAttachment[]) {
    const attachment = points && attachments.find(row => row.id === points.attachment);
    if (!points || !attachment) return null;
    const row = Object.fromEntries(
        (['muzzle', 'leftHand', 'sight'] as const).flatMap(key => (points[key] ? [[key, wholeGunPoint(attachment, points[key])]] : []))
    );
    return Object.keys(row).length ? {format: 'forge-gun-part-points', schemaVersion: formatVersion, models: {[attachment.id]: row}} : null;
}
