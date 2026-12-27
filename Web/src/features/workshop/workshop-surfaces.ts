// 整把枪与原版零件的表面（颜色、发光、透明度）：零件自己写了的项盖过整把枪的，其余沿用整把枪。
// 预览、改动列表与问题列表读同一份；游戏端是否生效看 forge/game-support.ts。
import {nestedModelAppearance, type ModelPartAppearance} from '../../forge/composed-model.ts';
import type {EquipmentProject} from '../../forge/equipment/workshop-data.ts';
import {modelLookGlows} from '../../shared/render/model-glow.ts';
import {isConsumableProject} from '../../forge/equipment/workshop-data.ts';

type Surfaces = NonNullable<Extract<EquipmentProject, {surfaces?: unknown}>['surfaces']>;

const surfacesOf = (state: EquipmentProject): Surfaces | undefined => (isConsumableProject(state) ? undefined : state.surfaces);

/** 预览里某个部位（或新加部件）最终的表面。 */
export function gearSurface(state: EquipmentProject, slot: string): ModelPartAppearance | undefined {
    const surfaces = surfacesOf(state);
    return nestedModelAppearance(surfaces?.parts?.[slot], surfaces?.whole);
}

/** 有任何一处发光：预览要开发光渲染。 */
export function sourcesGlow(state: EquipmentProject): boolean {
    const surfaces = surfacesOf(state);
    return !!surfaces && [surfaces.whole, ...Object.values(surfaces.parts ?? {})].some(look => modelLookGlows(look));
}

/** 写回一处表面（`slot` 为 null 是整把枪）；什么都没写就去掉那一项，整张表空了就去掉整个字段。 */
export function withGearSurface<T extends EquipmentProject>(state: T, slot: string | null, look: ModelPartAppearance | undefined): T {
    if (isConsumableProject(state)) return state;
    const current = state.surfaces ?? {},
        parts = {...current.parts};
    let whole = current.whole;
    if (slot === null) whole = look;
    else if (look) parts[slot] = look;
    else delete parts[slot];
    const next = {...(whole ? {whole} : {}), ...(Object.keys(parts).length ? {parts} : {})};
    const {surfaces: _old, ...rest} = state;
    return (Object.keys(next).length ? {...rest, surfaces: next} : rest) as T;
}
