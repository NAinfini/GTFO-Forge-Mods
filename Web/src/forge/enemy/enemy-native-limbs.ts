import {deepCopyForgeJson, isRecord} from '../json.ts';
import {vanillaEnemyField} from '../vanilla-values.ts';
import {sourceEnemyId} from './enemy-authoring-fields.ts';
import {draftModelFile, type EnemyDraft, type ProfilePrototype} from './enemy-editor-model.ts';

export type NativeEnemyLimbType = 'normal' | 'weakspot' | 'armor';
export interface NativeEnemyLimbOverride {
    type?: NativeEnemyLimbType;
    multiplier?: number;
}
interface NativeEnemyLimb {
    id: number;
    type: NativeEnemyLimbType;
    weakspotMultiplier?: number;
    armorMultiplier?: number;
    /** 采集到的这个部位所在的游戏对象名（人形敌人里就是骨骼名）；采集给出不止一个名字时没有。 */
    object?: string;
}
const prefix = 'enemy.forge.eec.Model.Limb.Limbs.';
const nativeType = (value: unknown): NativeEnemyLimbType | undefined =>
    value === 'Normal' ? 'normal' : value === 'Weakspot' ? 'weakspot' : value === 'Armor' ? 'armor' : undefined;
export const nativeLimbAddress = (id: number) => `native_${id}`;

/** Exact captured identities only. A conflicting capture never supplies a scalar. */
export function nativeEnemyLimbs(draft: EnemyDraft, prototype: ProfilePrototype): NativeEnemyLimb[] {
    const enemyId = sourceEnemyId(prototype, draft.sourceVariant),
        model = draftModelFile(draft, prototype);
    const field = vanillaEnemyField(enemyId, prefix + 'LimbType', undefined, {model});
    const ids = [
        ...new Set(
            (field?.runtimeReadings ?? []).flatMap(row =>
                row.dataBlockId === Number(enemyId) && row.context.model === model && row.context.limbId !== undefined ? [row.context.limbId] : []
            )
        )
    ].sort((a, b) => a - b);
    return ids.flatMap(id => {
        const type = nativeType(vanillaEnemyField(enemyId, prefix + 'LimbType', undefined, {model, limbId: id})?.value);
        if (!type) return [];
        const rows = vanillaEnemyField(enemyId, prefix + 'CustomMulti', undefined, {model, limbId: id})?.runtimeReadings ?? [];
        const member = (name: string) => {
            const values = rows.flatMap(row =>
                !row.conflict && isRecord(row.rawValue) && typeof row.rawValue[name] === 'number' ? [row.rawValue[name] as number] : []
            );
            return values.length && values.every(value => Number.isFinite(value) && value === values[0]) ? values[0] : undefined;
        };
        const objects = [
            ...new Set(
                (field?.runtimeReadings ?? []).flatMap(row =>
                    row.dataBlockId === Number(enemyId) && row.context.model === model && row.context.limbId === id && row.context.part
                        ? [row.context.part]
                        : []
                )
            )
        ];
        return [
            {
                id,
                type,
                weakspotMultiplier: member('m_weakspotDamageMulti'),
                armorMultiplier: member('m_armorDamageMulti'),
                ...(objects.length === 1 ? {object: objects[0]!} : {})
            }
        ];
    });
}

export function nativeLimbValue(draft: EnemyDraft, limb: NativeEnemyLimb): {type: NativeEnemyLimbType; multiplier: number | undefined} {
    const own = draft.nativeLimbOverrides?.[String(limb.id)],
        type = own?.type ?? limb.type;
    return {type, multiplier: type === 'normal' ? 1 : (own?.multiplier ?? (type === 'weakspot' ? limb.weakspotMultiplier : limb.armorMultiplier))};
}

export function nativeLimbOverrideProblems(draft: EnemyDraft, prototype: ProfilePrototype): string[] {
    if (draft.nativeLimbOverrides === undefined) return [];
    if (!isRecord(draft.nativeLimbOverrides)) return ['nativeLimbOverrides'];
    const limbs = nativeEnemyLimbs(draft, prototype),
        issues: string[] = [];
    for (const [key, value] of Object.entries(draft.nativeLimbOverrides)) {
        const limb = limbs.find(limb => String(limb.id) === key);
        if (
            !limb ||
            !isRecord(value) ||
            !Object.keys(value).length ||
            Object.keys(value).some(key => key !== 'type' && key !== 'multiplier') ||
            (value.type !== undefined && !['normal', 'weakspot', 'armor'].includes(value.type as string)) ||
            (value.multiplier !== undefined &&
                (typeof value.multiplier !== 'number' || value.multiplier < 0 || !Number.isFinite(Math.fround(value.multiplier))))
        )
            issues.push(key);
        else if ((value.type ?? limb.type) === 'normal' && value.multiplier !== undefined) issues.push(key);
    }
    return issues;
}

export function setNativeLimbValue(
    draft: EnemyDraft,
    prototype: ProfilePrototype,
    id: number,
    field: keyof NativeEnemyLimbOverride,
    value: NativeEnemyLimbType | number | undefined,
    now: number
): EnemyDraft {
    const limb = nativeEnemyLimbs(draft, prototype).find(limb => limb.id === id);
    if (!limb) throw Error('native-limb-unavailable');
    const next = {...draft, updatedAt: now},
        overrides = deepCopyForgeJson(draft.nativeLimbOverrides ?? {}),
        own = {...overrides[String(id)]};
    if (field === 'type') {
        if (value === undefined || value === limb.type) delete own.type;
        else own.type = value as NativeEnemyLimbType;
        if ((own.type ?? limb.type) === 'normal') delete own.multiplier;
    } else {
        const type = own.type ?? limb.type,
            baseline = type === 'weakspot' ? limb.weakspotMultiplier : type === 'armor' ? limb.armorMultiplier : 1;
        if (value === undefined || value === baseline) delete own.multiplier;
        else own.multiplier = value as number;
    }
    if (Object.keys(own).length) overrides[String(id)] = own;
    else delete overrides[String(id)];
    if (Object.keys(overrides).length) next.nativeLimbOverrides = overrides;
    else delete next.nativeLimbOverrides;
    if (nativeLimbOverrideProblems(next, prototype).length) throw Error('native-limb-override-invalid');
    return next;
}

/** 原版部位总数（含 0 号）：作者部件的编号接在它后面，行为里的「部位被打断」按这个编号选。 */
export function nativeEnemyLimbCount(draft: EnemyDraft, prototype: ProfilePrototype): number | null {
    const enemyId = sourceEnemyId(prototype, draft.sourceVariant),
        model = draftModelFile(draft, prototype);
    const ids = (vanillaEnemyField(enemyId, prefix + 'LimbType', undefined, {model})?.runtimeReadings ?? []).flatMap(row =>
        row.dataBlockId === Number(enemyId) && row.context.model === model && row.context.limbId !== undefined ? [row.context.limbId] : []
    );
    return ids.length ? Math.max(...ids) + 1 : null;
}
