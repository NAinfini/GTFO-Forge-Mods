import type {EnemyPart} from '../../forge/enemy/enemy-presets.ts';
import type {GuideCombatEnemy, GuideCombatField, GuideCombatText} from './guide-combat-data.ts';

const field = (id: string, label: GuideCombatText, value: GuideCombatField['value'], unit?: string): GuideCombatField => ({
    id,
    label,
    value,
    ...(unit ? {unit} : {})
});

/** Read-only presentation of the existing enemy profiles and Workshop anatomy.
 * Never infer colliders, break rules or rear multipliers from a shared balance block. */
export const guideEnemyStatsCopy = {
    variants: 'guideCombatData.forms_with_different_durability',
    variantHelp: 'guideCombatData.enemies_in_the_same_family_can',
    parts: 'guideCombatData.hit_parts_and_destruction',
    partHelp: 'guideCombatData.combine_a_part_s_multiplier_with',
    coefficientHelp: 'guideCombatData.part_coefficients_apply_to_the_part',
    noPrecision: 'guideCombatData.no_precision_bonus',
    body: 'guideCombatData.torso',
    armoredBody: 'guideCombatData.armored_body_outside_tumors',
    neck: 'guideCombatData.unarmored_neck',
    head: 'guideCombatData.head',
    'left-arm': 'guideCombatData.left_arm',
    'right-arm': 'guideCombatData.right_arm',
    'left-leg': 'guideCombatData.left_leg',
    'right-leg': 'guideCombatData.right_leg',
    frontTumor: 'guideCombatData.front_tumor',
    backTumor: 'guideCombatData.back_tumor',
    tumor: 'guideCombatData.tumor'
};

/** Targeting locations, not new calculator anatomy. Source: the matching reviewed
 * entries in catalog/level-guides/mechanics/enemies.json and their source records.
 * The Nightmare Baby shares balance values, but its weak-point identity is not
 * established by that relationship. Do not inherit the Baby's head rule. */
const aimNotes: Record<string, GuideCombatText> = {
    baby: 'guideCombatData.the_head_is_a_weak_point',
    'zoomer-scout': 'guideCombatData.the_head_is_a_weak_point_2',
    shadow: 'guideCombatData.the_head_is_a_weak_point_3',
    'big-shadow': 'guideCombatData.the_head_is_a_weak_point_4',
    'shadow-scout': 'guideCombatData.the_head_is_a_weak_point_5',
    'nightmare-baby': 'guideCombatData.clear_small_targets_reaching_the_team',
    flyer: 'guideCombatData.the_eye_is_a_weak_point',
    'big-flyer': 'guideCombatData.the_eye_and_tumor_are_targets'
};
export const guideEnemyAimNote = (enemy: GuideCombatEnemy): GuideCombatText | undefined => aimNotes[enemy.id];

/** Part IDs and names are interpreted only for the reviewed canonical presets.
 * Unknown names stay generic rather than leaking a prefab or native field spelling. */
export function guideEnemyPartName(enemy: GuideCombatEnemy, part: EnemyPart): GuideCombatText {
    if (part.id.startsWith('tumor-')) {
        const tumors = enemy.preset?.parts.filter(candidate => candidate.id.startsWith('tumor-')) ?? [];
        const side =
            part.name === 'Front tumor'
                ? guideEnemyStatsCopy.frontTumor
                : part.name.startsWith('Back tumor')
                  ? guideEnemyStatsCopy.backTumor
                  : guideEnemyStatsCopy.tumor;
        return tumors.length > 2 ? {key: 'guideCombatData.numbered_part', params: {name: side, number: {raw: part.id.slice(6)}}} : side;
    }
    if (part.id === 'body')
        return part.name.startsWith('Armored body') || enemy.id === 'nightmare-scout' ? guideEnemyStatsCopy.armoredBody : guideEnemyStatsCopy.body;
    const names: Record<string, GuideCombatText> = {
        head: guideEnemyStatsCopy.head,
        neck: guideEnemyStatsCopy.neck,
        'left-arm': guideEnemyStatsCopy['left-arm'],
        'right-arm': guideEnemyStatsCopy['right-arm'],
        'left-leg': guideEnemyStatsCopy['left-leg'],
        'right-leg': guideEnemyStatsCopy['right-leg']
    };
    return names[part.id] ?? 'guideCombatData.hit_part';
}

interface GuideEnemyPartStats {
    id: string;
    name: GuideCombatText;
    fields: GuideCombatField[];
}
export function guideEnemyPartStats(enemy: GuideCombatEnemy): GuideEnemyPartStats[] {
    return (enemy.preset?.parts ?? []).map(part => ({
        id: part.id,
        name: guideEnemyPartName(enemy, part),
        fields: [
            field('multiplier', 'guideCombatData.part_damage_multiplier', part.multiplier, '×'),
            field('precision', 'guideCombatData.applies_weapon_precision', part.weakspot),
            ...(part.hp === undefined ? [] : [field('health', 'guideCombatData.part_durability', part.hp, 'HP')]),
            ...(part.maxDamage === undefined ? [] : [field('cap', 'guideCombatData.damage_cap_per_hit', part.maxDamage, 'HP')]),
            ...(part.destroyedMultiplier === undefined
                ? []
                : [field('destroyed', 'guideCombatData.part_multiplier_after_destruction', part.destroyedMultiplier, '×')]),
            ...(part.destroyedMaxDamage === undefined
                ? []
                : [field('destroyedCap', 'guideCombatData.damage_cap_per_hit_after_destruction', part.destroyedMaxDamage, 'HP')])
        ]
    }));
}

/** IDs are retained for source reconciliation, never shown as a player-facing name.
 * Optional durability fields come from the same variant override/primary-value merge
 * as the enemy editor. Missing fields are omitted, never replaced by guessed values. */
interface GuideEnemyVariantStats {
    id: number;
    name: string;
    health: number | null;
    weakspot: number | null;
    armor?: number | null;
    partHealth?: number | null;
    stagger?: number | null;
    backAllowed?: boolean | null;
    backMultiplier?: number | null;
}
interface GuideEnemyVariantGroup {
    ids: number[];
    name: GuideCombatText;
    health: number | null;
    fields: GuideCombatField[];
}
export function guideEnemyVariantGroups(enemy: GuideCombatEnemy): GuideEnemyVariantGroup[] {
    const groups = new Map<string, GuideEnemyVariantGroup>();
    const hasPrecision = typeof enemy.fields.find(value => value.id === 'weakspot')?.value === 'number';
    for (const variant of enemy.variants as GuideEnemyVariantStats[]) {
        const fields = [
            field('health', 'guideCombatData.health', variant.health, 'HP'),
            ...(hasPrecision ? [field('weakspot', 'guideCombatData.weak_point_damage_coefficient', variant.weakspot, '×')] : []),
            ...(variant.armor === undefined ? [] : [field('armor', 'guideCombatData.armor_damage_coefficient', variant.armor, '×')]),
            ...(variant.partHealth === undefined ? [] : [field('partHealth', 'guideCombatData.reference_part_durability', variant.partHealth, 'HP')]),
            ...(variant.stagger === undefined ? [] : [field('stagger', 'guideCombatData.stagger_threshold', variant.stagger, 'HP')]),
            ...(variant.backAllowed === undefined ? [] : [field('backAllowed', 'guideCombatData.back_bonus_allowed', variant.backAllowed)]),
            ...(variant.backMultiplier === undefined
                ? []
                : [field('backMultiplier', 'guideCombatData.maximum_unboosted_rear_hit_multiplier', variant.backMultiplier, '×')])
        ];
        const key = JSON.stringify(fields.map(value => [value.id, value.value]));
        const existing = groups.get(key);
        if (existing) existing.ids.push(variant.id);
        else groups.set(key, {ids: [variant.id], name: enemy.name, health: variant.health, fields});
    }
    return [...groups.values()];
}
