import {nativeEnemyField, type EnemyFieldGroup} from './enemy-fields.ts';
import {editableParameters, isEdited, resetParameter, type EnemyDraft, type ProfilePrototype} from './enemy-editor-model.ts';
import {enemyForgeFields, withEnemyForgeValue} from './enemy-forge-fields.ts';

/** 敌人的全部分组：「改动」与宽弹窗的分类就是这个顺序（部位与耐久挨着，攻防一眼看全；外观很少改，放在下面）。
 *  字段表里的「摆放」字段（整只与部位的位置、朝向、缩放）跟着外观一起改，没有单独一组。 */
export const ENEMY_GROUPS = ['parts', 'durability', 'size', 'movement', 'attack', 'senses', 'wake', 'sound', 'action', 'spawn', 'appearance'] as const;
export type EnemyGroup = (typeof ENEMY_GROUPS)[number];
/** 字段表分组所在的那一页：摆放在外观页。 */
export const panelGroup = (group: EnemyFieldGroup | string): EnemyGroup => (group === 'placement' ? 'appearance' : (group as EnemyGroup));
/** 声音字段的字段表分组还是它描述的事件（受伤、移动、攻击、唤醒），页面上都在「声音」一页。 */
export const soundField = (parameterId: string) => parameterId.startsWith('sfx.');
export function parameterGroup(id: string): EnemyGroup {
    const field = nativeEnemyField(id);
    if (!field) throw Error('Unknown enemy control: ' + id);
    return soundField(id) ? 'sound' : panelGroup(field.editor.group);
}

/** 把一组整个还原成原版：这一组的字段与 Forge 字段，以及只属于这一组的覆盖（部位、出生空间、声音、动作、外观连同拼装与摆放）。 */
export function resetEnemyGroup(draft: EnemyDraft, prototype: ProfilePrototype, group: EnemyGroup, now: number): EnemyDraft {
    let next = draft;
    for (const row of editableParameters(prototype)) if (parameterGroup(row.id) === group && isEdited(next, row.id)) next = resetParameter(next, row.id, now);
    let forgeFields = next.forgeFields;
    for (const field of enemyForgeFields())
        if (field.editor.group === group) forgeFields = withEnemyForgeValue(forgeFields, field.block, field.path, undefined);
    next = {...next, updatedAt: now};
    if (forgeFields) next.forgeFields = forgeFields;
    else delete next.forgeFields;
    if (group === 'parts') {
        delete next.partOverrides;
        delete next.nativeLimbOverrides;
        delete next.combatOverrides;
    }
    if (group === 'spawn') delete next.spawnRequirements;
    if (group === 'sound') delete next.sounds;
    if (group === 'action') delete next.actions;
    if (group === 'appearance') delete next.appearance;
    return next;
}
