// 换底座的计算：把一件作品的改动带到另一只原版敌人身上（弹窗与聊天助手共用）；新底座没有的字段、部位或外形带不过去，逐项记在 dropped。
import {t} from '../../shared/i18n/i18n.ts';
import {
    createDraft,
    draftModelFile,
    prototypeById,
    validateDraft,
    type EnemyDraft,
    type EnemyProfile,
    type ProfilePrototype
} from '../../forge/enemy/enemy-editor-model.ts';
import {ABILITIES_ID} from '../../forge/enemy/enemy-authoring-fields.ts';
import {nativeEnemyField, enemyFieldText} from '../../forge/enemy/enemy-fields.ts';
import {prototypeName, variantName} from './enemy-choice-labels.ts';
import {partName} from './enemy-field-rows.tsx';
import {enemyPartIdsFor, type EnemySources} from './enemy-workspace.ts';
/** 一项带不过去的改动：名字与一个词的原因。 */
export interface Dropped {
    label: string;
    reason: string;
}
export interface Rebased {
    draft: EnemyDraft;
    carried: number;
    dropped: Dropped[];
}

const modelOf = (draft: EnemyDraft, prototype: ProfilePrototype) => {
    try {
        return draftModelFile(draft, prototype);
    } catch {
        return null;
    }
};
const fieldName = (id: string) => {
    const field = nativeEnemyField(id);
    return field ? enemyFieldText(field) : id;
};

/** 以 `prototypeId` / `variant` 为新底座重做这件作品：能对上的改动带过去，其余记进 dropped。新作品的 id 由导入时另发。 */
export function rebaseEnemy(sources: EnemySources, draft: EnemyDraft, prototypeId: string, variantId: string, name: string, now = Date.now()): Rebased {
    const profile: EnemyProfile = sources.profile,
        prototype = prototypeById(profile, prototypeId),
        before = prototypeById(profile, draft.prototypeId);
    const variant = prototype?.variants.find(row => row.enemyIdText === variantId) ?? null;
    if (!prototype || !before) throw Error(t('projects.invalid'));
    const next = createDraft({profile, prototypeId, variant: variant?.isPrimary ? null : variant, name, id: draft.id, now});
    const dropped: Dropped[] = [];
    let carried = 0;
    for (const [id, value] of Object.entries(draft.values)) {
        if (Object.hasOwn(next.baseValues, id)) {
            next.values[id] = structuredClone(value);
            carried++;
        } else dropped.push({label: fieldName(id), reason: t('enemy.rebase.reason.field')});
    }
    const parts = new Set(enemyPartIdsFor(sources, prototype));
    for (const [part, values] of Object.entries(draft.partOverrides ?? {})) {
        const count = Object.keys(values ?? {}).length;
        if (!count) continue;
        if (parts.has(part as never)) {
            next.partOverrides = {...next.partOverrides, [part]: structuredClone(values)};
            carried += count;
        } else dropped.push({label: partName(part as never), reason: t('enemy.rebase.reason.part')});
    }
    for (const id of Object.keys(draft.nativeLimbOverrides ?? {})) {
        if (prototypeId === draft.prototypeId) {
            next.nativeLimbOverrides = {...next.nativeLimbOverrides, [id]: structuredClone(draft.nativeLimbOverrides![id]!)};
            carried++;
        } else dropped.push({label: t('enemy.nativeLimb.name', {number: id}), reason: t('enemy.rebase.reason.part')});
    }
    for (const part of draft.removedParts ?? []) {
        if (parts.has(part)) {
            next.removedParts = [...(next.removedParts ?? []), part];
            carried++;
        } else dropped.push({label: partName(part), reason: t('enemy.rebase.reason.part')});
    }
    if (draft.combatOverrides && Object.keys(draft.combatOverrides).length) {
        next.combatOverrides = structuredClone(draft.combatOverrides);
        carried += Object.keys(draft.combatOverrides).length;
    }
    if (draft.forgeFields) {
        next.forgeFields = structuredClone(draft.forgeFields);
        carried += Object.values(draft.forgeFields).reduce((sum, block) => sum + Object.keys(block).length, 0);
    }
    if (draft.spawningAttacks?.length) {
        // 「刷什么」按攻击列表的位置记；攻击列表带过去了才对得上。
        if (Object.hasOwn(next.values, ABILITIES_ID) || prototypeId === draft.prototypeId) {
            next.spawningAttacks = structuredClone(draft.spawningAttacks);
            carried += draft.spawningAttacks.length;
        } else dropped.push({label: t('enemy.spawning.source'), reason: t('enemy.rebase.reason.attack')});
    }
    if (draft.appearance) {
        if (modelOf(draft, before) === modelOf(next, prototype)) {
            next.appearance = structuredClone(draft.appearance);
            carried++;
        } else dropped.push({label: t('enemy.panel.appearance'), reason: t('enemy.rebase.reason.model')});
    }
    if (draft.sounds) {
        next.sounds = structuredClone(draft.sounds);
        carried += Object.keys(draft.sounds).length;
    }
    if (draft.actions) {
        next.actions = structuredClone(draft.actions);
        carried += Object.keys(draft.actions).length;
    }
    if (draft.behaviors) {
        next.behaviors = structuredClone(draft.behaviors);
        carried += draft.behaviors.references?.length ?? 0;
    }
    if (draft.origin) next.origin = structuredClone(draft.origin);
    const checked = validateDraft(next, profile);
    if (!checked.valid) throw Error(t('enemy.rebase.failed'));
    return {draft: next, carried, dropped};
}

/** 换底座的选项：每只原版敌人的每个版本一项。 */
export function baseChoices(profile: EnemyProfile) {
    return profile.prototypes.flatMap(prototype =>
        [...prototype.variants]
            .sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary))
            .map(variant => ({
                value: prototype.id + '|' + variant.enemyIdText,
                label: variant.isPrimary ? prototypeName(prototype) : variantName(prototype, variant)
            }))
    );
}
export const currentChoice = (draft: EnemyDraft, prototype: ProfilePrototype) =>
    draft.prototypeId + '|' + (draft.sourceVariant?.enemyIdText ?? prototype.variants.find(row => row.isPrimary)?.enemyIdText ?? '');
