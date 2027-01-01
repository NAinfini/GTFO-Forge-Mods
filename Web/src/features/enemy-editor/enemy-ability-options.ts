// 「加攻击」选择框的数据与攻击的名字：每种攻击形式一个分类，同一个预制件只出一张卡。
import {CloudFog, Crosshair, DoorOpen, Egg, PawPrint, Radar, Skull, Swords, Worm, type LucideIcon} from 'lucide-react';
import {t} from '../../shared/i18n/i18n.ts';
import type {PickerCategory, PickerItem} from '../../shared/ui/add-picker.tsx';
import type {Tone} from '../../shared/visual/tone.ts';
import {enemyReference} from '../../forge/enemy/enemy-authoring-fields.ts';
import type {NativeEnemyAbility} from '../../forge/enemy/enemy-authoring-reference.ts';
import {
    attackCardOf,
    attackForm,
    attackPrefabBase,
    attackSlotVanilla,
    attackStartingRow,
    enemyAttackCardsFor,
    enemyUsesAttack,
    krakenAttackLabel,
    ENEMY_ATTACK_FORMS,
    type EnemyAttackCard,
    type EnemyAttackForm
} from '../../forge/enemy/enemy-attack-forms.ts';
import {abilitySlotLabel} from './enemy-choice-labels.ts';

/** 首领条件可新增，其他已有条件也显示；只改作者点选的值，不重建整列。 */
export function abilityConditionOptions(current: readonly number[] = []) {
    const boss = enemyReference().enums.AbilityCondition.filter(row => row.name.startsWith('Boss'));
    return [
        ...boss,
        ...[...new Set(current)]
            .filter(value => !boss.some(row => row.value === value))
            .map(value => ({
                value,
                name: enemyReference().enums.AbilityCondition.find(row => row.value === value)?.name
            }))
    ];
}

export function toggleAbilityCondition(current: readonly number[] | undefined, value: number): number[] {
    const values = current ?? [];
    return values.includes(value) ? values.filter(condition => condition !== value) : [...values, value];
}

// ---- 名字与外观 ----

export const FORM_LOOK: Record<EnemyAttackForm, {icon: LucideIcon; tone: Tone}> = {
    melee: {icon: Swords, tone: 'danger'},
    tentacle: {icon: Worm, tone: 'behavior'},
    projectile: {icon: Crosshair, tone: 'warn'},
    pounce: {icon: PawPrint, tone: 'tier-4'},
    birthing: {icon: Egg, tone: 'ok'},
    fogSphere: {icon: CloudFog, tone: 'info'},
    detection: {icon: Radar, tone: 'model'},
    doorBreak: {icon: DoorOpen, tone: 'neutral'},
    kraken: {icon: Skull, tone: 'enemy'}
};

export const attackFormLabel = (form: EnemyAttackForm) => t('enemy.attackForm.' + form);
export const attackFormHelp = (form: EnemyAttackForm) => t('enemy.attackForm.' + form + '.help');

/** 一条攻击的名字：原版预制件对应的玩家叫法；没见过的预制件退回槽位名。 */
export function attackName(ability: Pick<NativeEnemyAbility, 'AbilityPrefab' | 'AbilityType'>): string {
    const base = attackPrefabBase(ability.AbilityPrefab),
        label = krakenAttackLabel(base);
    if (label) {
        const parts = [
            label.variant !== undefined ? t('enemy.attackKraken.variant', {number: label.variant}) : '',
            label.phase !== undefined ? t('enemy.attackKraken.phase', {number: label.phase}) : '',
            label.tag ? t('enemy.attackKraken.' + label.tag) : ''
        ].filter(Boolean);
        return [t('enemy.attackKraken.' + label.kind), ...parts].join(' · ');
    }
    return attackForm(ability.AbilityPrefab) ? t('enemy.attackName.' + base) : abilitySlotLabel(ability.AbilityType);
}

/** 槽位下拉里一项的字：普通敌人只用近处和远处两个攻击槽，巡逻兵另用侦测槽，其余槽位谁都不会用。 */
export function attackSlotOption(prefab: string, slot: number): string {
    const label = abilitySlotLabel(slot);
    return slot === 1 || slot === 2 || attackSlotVanilla(prefab, slot) ? label : label + ' · ' + t('enemy.attackSlotUnused');
}

// ---- 选择框 ----

export interface AttackFace {
    name: string;
    thumb: string | null;
}
interface AttackPickerInput {
    /** 这只敌人的底座（原版数据块编号）。 */
    ownId: string;
    current: readonly NativeEnemyAbility[];
    /** 原版敌人（数据块编号）的名字与缩略图。 */
    face: (enemyId: string) => AttackFace;
}

/** 左边的分类：这只敌人做得了的每种攻击形式一类。 */
export function attackPickerCategories(ownId: string): PickerCategory[] {
    const tiers = [
        {id: 'own', label: t('enemy.attackPick.tierOwn')},
        {id: 'other', label: t('enemy.attackPick.tierOther')},
        {id: 'unused', label: t('enemy.attackPick.tierUnused')}
    ];
    return ENEMY_ATTACK_FORMS.filter(form => enemyAttackCardsFor(ownId).some(card => card.form === form)).map(form => ({
        id: form,
        label: attackFormLabel(form),
        ...FORM_LOOK[form],
        tiers
    }));
}

const listJoin = (names: readonly string[]) => names.join(t('enemy.listSeparator'));
function cardItem(card: EnemyAttackCard, input: AttackPickerInput): PickerItem {
    const own = enemyUsesAttack(input.ownId, card),
        row = attackStartingRow(card, input.ownId);
    const faces = card.users.map(input.face),
        names = [...new Set(faces.map(face => face.name))];
    const have = input.current.some(item => attackPrefabBase(item.AbilityPrefab) === card.base);
    const thumb = (own ? input.face(input.ownId) : faces.find(face => face.thumb))?.thumb ?? null;
    const shown = names.length > 5 ? listJoin(names.slice(0, 5)) + t('enemy.attackPick.more', {count: names.length - 5}) : listJoin(names);
    const unused = !card.users.length;
    return {
        id: card.base,
        category: card.form,
        tier: own ? 'own' : unused ? 'unused' : 'other',
        name: attackName(row),
        detail: unused
            ? t('enemy.attackPick.detailUnused', {cooldown: String(row.Cooldown)})
            : t('enemy.attackPick.detail', {cooldown: String(row.Cooldown), count: names.length}),
        thumbnail: thumb,
        keywords: [attackFormLabel(card.form), ...names].join(' '),
        facts: [
            {label: t('enemy.attackPick.factWhat'), value: attackFormHelp(card.form)},
            {label: t(unused ? 'enemy.attackPick.factCooldownBorrowed' : 'enemy.attackPick.factCooldown'), value: String(row.Cooldown)},
            ...(card.slots.length > 1 ? [{label: t('enemy.attackPick.factSlots'), value: listJoin(card.slots.map(abilitySlotLabel))}] : []),
            {label: t('enemy.attackPick.factUsers'), value: unused ? t('enemy.attackPick.noUsers') : shown}
        ],
        badges: have ? [{label: t('enemy.attackPick.has'), tone: 'ok' as Tone}] : []
    };
}
export function attackPickerItems(input: AttackPickerInput): PickerItem[] {
    return enemyAttackCardsFor(input.ownId).map(card => cardItem(card, input));
}
/** 选中的那张卡加上时照搬的原版写法。 */
export const attackPickedRow = (base: string, ownId: string) => {
    const card = attackCardOf(base);
    return card ? attackStartingRow(card, ownId) : undefined;
};
