import {degreesFromQuaternion, quaternionFromDegrees} from '../../forge/rotation.ts';
import {
    expandComposedModel,
    type ComposedModel,
    type ComposedModelPart,
    type ModelPartAppearance,
    type ModelSlotLook,
    type ModelSurfaceLook
} from '../../forge/composed-model.ts';
import {deepCopyForgeJson} from '../../forge/json.ts';
import {t} from '../../shared/i18n/i18n.ts';

type Pose = ComposedModelPart['transform'];
type Vector = [number, number, number];

/** 放进一件存好的模型：展开成这一层的零件和一个分组，整组平移到 `at`，此后和那件模型没有关系。 */
export const nestModel = (root: ComposedModel, nested: ComposedModel, at: Vector | null) =>
    expandComposedModel(root, nested, part =>
        at
            ? {...part.transform, position: [part.transform.position[0] + at[0], part.transform.position[1] + at[1], part.transform.position[2] + at[2]]}
            : part.transform
    );
export const deleteModelPart = (root: ComposedModel, id: string): ComposedModel => ({...root, parts: root.parts.filter(part => part.id !== id)});
export const addModelPart = (root: ComposedModel, part: ComposedModelPart): ComposedModel => ({...root, parts: [...root.parts, part]});
export const updateModelPart = (root: ComposedModel, id: string, change: (part: ComposedModelPart) => ComposedModelPart): ComposedModel => ({
    ...root,
    parts: root.parts.map(part => (part.id === id ? change(part) : part))
});
/** 一次改所选的全部零件的外观：给值就写上，给 null 就恢复原版；所有项都没了就不写外观字段。 */
/** 改选中零件的颜色、发光、隐形；给了 `slot` 就只改这一材质槽自己的项（没写的项沿用整件），`every` 是整件连同每个槽自己的项。`null` 是还原这一项。 */
export function setModelPartsAppearance(
    root: ComposedModel,
    ids: readonly string[],
    change: {tint?: ModelPartAppearance['tint'] | null; glow?: ModelPartAppearance['glow'] | null; invisible?: boolean | null},
    slot?: number | 'every'
): ComposedModel {
    const chosen = new Set(ids);
    const apply = (target: ModelSurfaceLook) => {
        for (const field of ['tint', 'glow', 'invisible'] as const) {
            const next = change[field];
            if (next === null) delete target[field];
            else if (next !== undefined) (target as Record<string, unknown>)[field] = deepCopyForgeJson(next);
        }
    };
    return {
        ...root,
        parts: root.parts.map(part => {
            if (!chosen.has(part.id)) return part;
            const look: ModelPartAppearance = deepCopyForgeJson(part.appearance ?? {});
            if (slot === undefined || slot === 'every') apply(look);
            if (slot === 'every' && look.slots) {
                look.slots.forEach(apply);
                look.slots = look.slots.filter(row => Object.keys(row).length > 1);
                if (!look.slots.length) delete look.slots;
            }
            if (typeof slot === 'number') {
                const rows = (look.slots ?? []).filter(row => row.index !== slot),
                    own: ModelSlotLook = {...look.slots?.find(row => row.index === slot), index: slot};
                apply(own);
                if (Object.keys(own).length > 1) rows.push(own);
                rows.sort((a, b) => a.index - b.index);
                if (rows.length) look.slots = rows;
                else delete look.slots;
            }
            const {appearance: _, ...rest} = part;
            return Object.keys(look).length ? {...rest, appearance: look} : rest;
        })
    };
}
/** A copy of one part, appended at the end with its own identity. */
export function duplicateModelPart(root: ComposedModel, id: string): {model: ComposedModel; id: string} | null {
    const part = root.parts.find(row => row.id === id);
    if (!part) return null;
    const copy = deepCopyForgeJson(part);
    copy.id = 'part:' + crypto.randomUUID();
    return {model: addModelPart(root, copy), id: copy.id};
}
/** 不能把一件作品放进它自己。 */
export const nestingRefusal = (model: ComposedModel, id: string): string | undefined =>
    model.reference.id === id ? t('modelWorkshop.containsCurrent') : undefined;
/** The outer box of a part in the work's frame (the viewport measures it). */
export interface PartBox {
    min: readonly number[];
    max: readonly number[];
}
export type AlignHow = 'center' | 'floor' | 'rotation';
/** The parts of a group, those of the groups inside it included. */
export function modelGroupParts(root: ComposedModel, group: string): string[] {
    const inner = new Set([group]);
    for (let size = 0; size !== inner.size; ) {
        size = inner.size;
        for (const row of root.groups ?? []) if (row.parent !== undefined && inner.has(row.parent)) inner.add(row.id);
    }
    return root.parts.filter(part => part.group !== undefined && inner.has(part.group)).map(part => part.id);
}
/** Aligns one part to the origin (`goal` null) or to another part: centre over it on the floor plane, bottom level with its bottom (or the floor), or its rotation.
 *  Throws when a box it needs is not measured yet. */
export function alignModelPart(
    root: ComposedModel,
    id: string,
    how: AlignHow,
    own: PartBox | null,
    goal: {id: string; box: PartBox | null} | null
): ComposedModel {
    if (how === 'rotation') {
        const rotation: Pose['rotation'] = goal ? [...root.parts.find(row => row.id === goal.id)!.transform.rotation] : [0, 0, 0, 1];
        return updateModelPart(root, id, row => ({...row, transform: {...row.transform, rotation}}));
    }
    const target = goal?.box ?? null;
    if (!own || (goal && !target)) throw Error(t('modelWorkshop.alignUnmeasured'));
    const center = (box: PartBox, index: number) => (box.min[index]! + box.max[index]!) / 2;
    const delta: Vector =
        how === 'center'
            ? [(target ? center(target, 0) : 0) - center(own, 0), 0, (target ? center(target, 2) : 0) - center(own, 2)]
            : [0, (target ? target.min[1]! : 0) - own.min[1]!, 0];
    return updateModelPart(root, id, row => ({
        ...row,
        transform: {...row.transform, position: row.transform.position.map((value, index) => Math.round((value + delta[index]!) * 1e4) / 1e4 || 0) as Vector}
    }));
}
/** The pose editor shows rotation as degrees about X, Y, Z; the work stores the quaternion. */
const clean = (value: number) => Math.round(value * 1000) / 1000 || 0;
export function rotationDegrees(rotation: Pose['rotation']): Vector {
    return degreesFromQuaternion(rotation).map(clean) as Vector;
}
export function rotationFromDegrees(degrees: Vector): Pose['rotation'] {
    return quaternionFromDegrees(degrees);
}
