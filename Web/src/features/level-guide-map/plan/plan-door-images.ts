import {loadLibraryCards} from '../../../forge/library-cards.ts';
import type {PlanLink} from './plan-types.ts';

/** 门在模型库清单里的身份：门型 + 尺寸（「security-door-8x4」）。地图与攻略的平面图用同一张门预览图。 */
export const planDoorImageId = (kind: PlanLink['kind'], width: 4 | 8) => `${kind}-door-${width}x4`;

/** 门的游戏内预览图（模型库身份 → 站内 URL）。门不是可摆放的模型，预览图只在模型库清单里。 */
export async function loadPlanDoorImages(signal?: AbortSignal): Promise<ReadonlyMap<string, string>> {
    const found = new Map<string, string>();
    for (const card of await loadLibraryCards(signal))
        if (card.thumbnail && /-door-[48]x4$/.test(card.id)) found.set(card.id, '/' + card.thumbnail.replace(/^\//, ''));
    return found;
}
