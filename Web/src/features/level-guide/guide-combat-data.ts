import {localText, type LocalText} from '../../shared/i18n/local-text.ts';
import {defaultLanguage} from '../../shared/i18n/languages.ts';
import {defineDataResource} from '../../forge/lib/data-resource.ts';
import {guideEnemyTablePath} from '../../shared/level-guide/guide-enemy-table.ts';
import {createState, type WorkshopCatalog, type WorkshopTemplate} from '../../forge/equipment/workshop-data.ts';
import {builtinEnemyPresets} from '../../forge/enemy/enemy-defaults.ts';
import type {EnemyPreset} from '../../forge/enemy/enemy-presets.ts';
import {isRecord, isFiniteNumber} from '../../forge/json.ts';
import {guideToolNames, officialGuideName} from './guide-tools.ts';
import {calculateWeapon, type CalculatorResult} from '../workshop/weapon-calculator.ts';
import {weaponCalculationContext, type WeaponCalculationContext} from '../workshop/weapon-context.ts';
import {meleeCalculationContext, type MeleeCalculationContext} from '../workshop/melee-calculator.ts';

/** Read-only tutorial projections. Numeric balance remains in the Workshop and enemy catalogs;
 * hit resolution remains in the existing Workshop calculators. No tutorial-specific damage model. */
export type GuideCombatText = LocalText;
/** value null + notApplicable: this kind of item has no such stat (not a data gap); null alone means the source lacks the number. */
export interface GuideCombatField {
    id: string;
    label: GuideCombatText;
    value: number | string | boolean | null;
    unit?: string;
    notApplicable?: true;
}
export interface GuideCombatEquipment {
    id: number;
    internalName: string;
    name: GuideCombatText;
    /** 同一数值行的全部原版外观型号：名字与模型库的发布缩略图（没有就是 null）。第一项是代表型号。 */
    models: GuideCombatModel[];
    slot: 'main' | 'special' | 'tool' | 'melee';
    kind: 'weapon' | 'melee' | 'tool' | 'sentry';
    fields: GuideCombatField[];
    notes: GuideCombatText[];
    stats: Record<string, unknown>;
    calculationContext?: WeaponCalculationContext;
    meleeContext?: MeleeCalculationContext;
}
interface GuideCombatModel {
    templateId: number;
    name: string;
    thumbnail: string | null;
}
export interface GuideCombatEnemy {
    id: string;
    name: GuideCombatText;
    fields: GuideCombatField[];
    notes: GuideCombatText[];
    preset?: EnemyPreset;
    /** 模型库发布的原版敌人缩略图；模型库没有这个敌人时为 null。 */
    thumbnail: string | null;
    variants: Array<{
        id: number;
        name: string;
        health: number | null;
        weakspot: number | null;
        armor: number | null;
        partHealth: number | null;
        stagger: number | null;
        backAllowed: boolean | null;
        backMultiplier: number | null;
    }>;
}
const numeric = (value: unknown): number | null => (isFiniteNumber(value) ? value : null);
const boolean = (value: unknown): boolean | null => (typeof value === 'boolean' ? value : null);
const field = (id: string, label: GuideCombatText, value: GuideCombatField['value'], unit?: string): GuideCombatField => ({
    id,
    label,
    value,
    ...(unit ? {unit} : {})
});
const inapplicable = (id: string, label: GuideCombatText, unit?: string): GuideCombatField => ({...field(id, label, null, unit), notApplicable: true});

// Display names identify native templates, not a second equipment roster. New templates still appear.
const equipmentNames: Record<string, GuideCombatText> = {
    PistolSemi: 'guideCombatData.pistol',
    PistolBurst: 'guideCombatData.burst_pistol',
    RifleHeavyAuto: 'guideCombatData.heavy_assault_rifle',
    RevolverHEL: 'guideCombatData.hel_revolver',
    Pistolauto: 'guideCombatData.machine_pistol',
    'Autopistol staggering': 'guideCombatData.hel_autopistol',
    BullpupAuto: 'guideCombatData.bullpup_rifle',
    SMGAuto: 'guideCombatData.smg',
    SMGSemi: 'guideCombatData.short_rifle',
    PDWAuto: 'guideCombatData.pdw',
    SMGHeavyAuto: 'guideCombatData.heavy_smg',
    SMGBurst: 'guideCombatData.carbine',
    DMRSemi: 'guideCombatData.dmr',
    DMRBurst: 'guideCombatData.double_tap_rifle',
    RifleAuto: 'guideCombatData.assault_rifle',
    RifleBurst: 'guideCombatData.burst_rifle',
    RifleSemi: 'guideCombatData.rifle',
    ShotgunSemi: 'guideCombatData.shotgun',
    ShotgunAuto: 'guideCombatData.combat_shotgun',
    ShotgunShort: 'guideCombatData.sawed_off_shotgun',
    Scattergun: 'guideCombatData.scattergun',
    ShotgunRanged: 'guideCombatData.choke_mod_shotgun',
    ShotgunHEL: 'guideCombatData.hel_shotgun',
    ShotgunSlug: 'guideCombatData.slug_shotgun',
    RevolverSemi: 'guideCombatData.revolver',
    MachinegunAutoLowRPM: 'guideCombatData.arbalist_machinegun',
    MachinegunAuto: 'guideCombatData.veruta_machinegun',
    MachinegunBurst: 'guideCombatData.burst_cannon',
    HELGun: 'guideCombatData.hel_gun',
    HighCalPistol: 'guideCombatData.high_caliber_pistol',
    Precision_Rifle: 'guideCombatData.precision_rifle',
    SniperSemi: 'guideCombatData.sniper',
    HELRifleSemi: 'guideCombatData.hel_rifle',
    ...guideToolNames
};
const meleeNames: Record<string, GuideCombatText> = {
    Hammer: 'guideCombatData.sledgehammer',
    Knife: 'guideCombatData.knife',
    Bat: 'guideCombatData.bat',
    Spear: 'guideCombatData.spear'
};

export const guideCombatNotes = {
    guns: 'guideCombatData.damage_is_per_projectile_count_pellets',
    melee: 'guideCombatData.separate_light_and_fully_charged_attacks',
    enemies: 'guideCombatData.the_armor_multiplier_applies_only_to',
    tools: 'guideCombatData.each_tool_uses_the_tool_slot'
};
const targetNotes: Record<string, GuideCombatText> = {
    // catalog/level-guides/mechanics/enemies.json: scout-feelers / scout-variants / shadow.
    scout: 'guideCombatData.assign_feeler_observation_and_nearby_threat',
    'shadow-scout': 'guideCombatData.shadow_scout_has_a_head_weak',
    'charger-scout': 'guideCombatData.charger_scout_has_an_ordinary_head',
    'zoomer-scout': 'guideCombatData.zoomer_scout_has_a_head_weak',
    shadow: 'guideCombatData.its_head_is_a_weak_point',
    striker: 'guideCombatData.the_head_breaks_later_pellets_lose',
    'big-striker': 'guideCombatData.its_head_has_only_15_part',
    charger: 'guideCombatData.there_is_no_precision_head_bonus',
    'big-charger': 'guideCombatData.do_not_apply_the_ordinary_giant',
    'nightmare-scout': 'guideCombatData.nightmare_scout_has_an_armored_head',
    mother: 'guideCombatData.hit_rear_tumors_not_the_shell',
    'big-mother': 'guideCombatData.use_its_own_health_and_tumor',
    'mega-mother': 'guideCombatData.manage_both_tumors_and_spawned_enemies',
    tank: 'guideCombatData.rear_tumors_take_useful_damage_the',
    'immortal-tank': 'guideCombatData.draw_the_pursuer_away_from_the',
    snatcher: 'guideCombatData.focus_burst_on_exposed_unarmored_areas',
    squid: 'guideCombatData.concentrate_ranged_fire_during_exposed_tumor'
};
// These prefabs have no precision weak point despite unused generic balance coefficients.
// Cross-check: https://gtfo.wiki.gg/wiki/Weak_Point_Multiplier (2026-10-01).
const noPrecisionWeakPoint = new Set(['charger', 'big-charger', 'charger-scout', 'snatcher', 'immortal-tank', 'nightmare-giant']);

function gunFields(template: WorkshopTemplate, result: CalculatorResult): GuideCombatField[] {
    const s = template.stats as Record<string, unknown>;
    const pellets = s.Shotgun === true ? numeric(s.ShotgunBulletCount) : 1;
    return [
        field('damage', 'guideCombatData.damage_per_projectile', numeric(s.Damage), 'HP'),
        field('pellets', 'guideCombatData.projectiles_per_shot', pellets),
        field('shotDamage', 'guideCombatData.full_hit_base_damage', numeric(result.shotDamage), 'HP'),
        field('precision', 'guideCombatData.precision_multiplier', numeric(s.PrecisionDamageMulti), '×'),
        field('stagger', 'guideCombatData.stagger_multiplier', numeric(s.StaggerDamageMulti), '×'),
        field('magazine', 'guideCombatData.magazine_size', numeric(result.effectiveClipSize)),
        field('totalAmmo', 'guideCombatData.maximum_ammo_including_magazine', numeric(result.totalAmmo)),
        field('falloffStart', 'guideCombatData.falloff_starts', numeric(s['DamageFalloff.x']), 'm'),
        field('falloffEnd', 'guideCombatData.falloff_endpoint', numeric(s['DamageFalloff.y']), 'm'),
        field('reload', 'guideCombatData.full_reload_time', numeric(result.reloadTime), 's'),
        field('reloadFill', 'guideCombatData.ammo_refill_time', numeric(result.reloadFillTime), 's'),
        field('shotDelay', 'guideCombatData.shot_delay', numeric(s.ShotDelay), 's'),
        field('charge', 'guideCombatData.firing_charge', numeric(s.SpecialChargetupTime), 's'),
        field('cooldown', 'guideCombatData.firing_cooldown', numeric(s.SpecialCooldownTime), 's'),
        field('burst', 'guideCombatData.shots_per_burst', s.FireMode === 'Burst' ? numeric(s.BurstShotCount) : 1),
        s.FireMode === 'Burst'
            ? field('burstDelay', 'guideCombatData.burst_delay', numeric(s.BurstDelay), 's')
            : inapplicable('burstDelay', 'guideCombatData.burst_delay', 's'),
        field('piercing', 'guideCombatData.piercing_target_limit', s.PiercingBullets === true ? numeric(s.PiercingDamageCountLimit) : 1)
    ];
}

function meleeFields(template: WorkshopTemplate, catalog: WorkshopCatalog): GuideCombatField[] {
    const s = template.stats as Record<string, unknown>;
    const archetype: Record<string, unknown> | undefined = isRecord(template.archetype) ? template.archetype : undefined;
    const animation = catalog.meleeAnimationSets.find(row => row.persistentID === archetype?.MeleeAnimationSet);
    const fields: GuideCombatField[] = [];
    for (const [suffix, stat, unit] of [
        ['AttackDamage', 'guideCombatData.stat_damage', 'HP'],
        ['PrecisionMulti', 'guideCombatData.stat_precision', '×'],
        ['StaggerMulti', 'guideCombatData.stat_stagger', '×'],
        ['BackstabberMulti', 'guideCombatData.stat_backstab', '×'],
        ['SleeperMulti', 'guideCombatData.stat_sleeper', '×'],
        ['EnvironmentMulti', 'guideCombatData.stat_environment', '×']
    ] as const)
        for (const [prefix, part] of [
            ['Light', 'guideCombatData.light'],
            ['Charged', 'guideCombatData.charged']
        ] as const) {
            fields.push(field(prefix + suffix, {key: 'guideCombatData.melee_stat', params: {prefix: part, stat}}, numeric(s[prefix + suffix]), unit));
        }
    fields.push(
        field('chargeTime', 'guideCombatData.full_charge_time', numeric(animation?.MaxDamageChargeTime), 's'),
        field('autoAttackTime', 'guideCombatData.automatic_release_time', numeric(animation?.AutoAttackTime), 's'),
        field('range', 'guideCombatData.attack_reach', numeric(s.CameraDamageRayLength), 'm'),
        field(
            'stamina',
            'guideCombatData.charged_stamina_cost',
            numeric(s['ChargedAttackStaminaCost.baseStaminaCostInCombat']) === null
                ? null
                : (s['ChargedAttackStaminaCost.baseStaminaCostInCombat'] as number) * 100,
            '%'
        ),
        field('runSpeed', 'guideCombatData.running_speed_while_charging', numeric(s.PlayerRunSpeedMultiWhileCharging), '×'),
        field('multiHit', 'guideCombatData.can_hit_multiple_enemies', boolean(s.CanHitMultipleEnemies))
    );
    return fields;
}

/** Native build 20403457 / revision 34873: Item / Player data, serialized mine components,
 * and verified constructor writes. Resource quantities below explicitly mean a 20% refill,
 * not a claim about the number of uses in every resource pack. */
function supportToolFields(template: WorkshopTemplate): GuideCombatField[] {
    const name = template.internalName,
        cost = numeric(template.baseItem.ClassAmmoCostFactor);
    const ammo = (unit: string) => [
        // PlayerAmmoStorage.GetBulletMaxCap uses Mathf.RoundToInt(pool / cost).
        // Neither reviewed native cost produces a half-integer tie.
        field('maxAmmo', 'guideCombatData.displayed_count_at_full_tool_ammo', cost !== null && cost > 0 ? Math.round(150 / cost) : null, unit),
        field('refill', 'guideCombatData.units_for_a_20_tool_ammo', cost !== null && cost > 0 ? 30 / cost : null, unit)
    ];
    if (name === 'Bio_Tracker')
        return [field('cooldown', 'guideCombatData.tag_cooldown', 8.5, 's'), field('usesAmmo', 'guideCombatData.uses_tool_ammo', false)];
    if (name === 'Mine_Deployer')
        return [
            field('damage', 'guideCombatData.maximum_base_blast_damage', 35, 'HP'),
            field('minDamage', 'guideCombatData.minimum_base_blast_damage', 15, 'HP'),
            ...ammo(''),
            field('blastRadius', 'guideCombatData.blast_radius', 2.5, 'm'),
            field('blastNear', 'guideCombatData.forward_near_distance', 3, 'm'),
            field('blastLength', 'guideCombatData.forward_maximum_distance', 15, 'm'),
            field('triggerLength', 'guideCombatData.maximum_trigger_laser_distance', 20, 'm')
        ];
    if (name === 'Glue_distance')
        return [
            ...ammo(''),
            field('fullCharge', 'guideCombatData.units_in_a_fully_charged_burst', 12),
            field('chargeTime', 'guideCombatData.full_charge_time', 2.5, 's'),
            inapplicable('damage', 'guideCombatData.direct_damage', 'HP')
        ];
    return [];
}

/** Derive the complete roster from native slots. Cosmetic melee models share one stat row. */
export function buildGuideCombatEquipment(catalog: WorkshopCatalog): {
    guns: GuideCombatEquipment[];
    melee: GuideCombatEquipment[];
    tools: GuideCombatEquipment[];
} {
    const guns: GuideCombatEquipment[] = [],
        melee: GuideCombatEquipment[] = [],
        tools: GuideCombatEquipment[] = [];
    const meleeRows = new Map<number, GuideCombatEquipment>();
    for (const template of catalog.templates) {
        if (!['weapon', 'melee', 'tool', 'sentry'].includes(template.kind)) continue;
        const kind = template.kind as GuideCombatEquipment['kind'];
        const slot = ({GearStandard: 'main', GearSpecial: 'special', GearClass: 'tool', GearMelee: 'melee'} as const)[
            template.baseItem.inventorySlot as 'GearStandard' | 'GearSpecial' | 'GearClass' | 'GearMelee'
        ];
        if (!slot) throw Error('Tutorial equipment has an unknown inventory slot');
        const archetype: Record<string, unknown> | undefined = isRecord(template.archetype) ? template.archetype : undefined;
        const family = kind === 'melee' ? meleeNames[String(archetype?.name)] : equipmentNames[template.internalName];
        const model: GuideCombatModel = {templateId: template.id, name: template.name, thumbnail: template.thumbnail ? '/' + template.thumbnail : null};
        const row: GuideCombatEquipment = {
            id: template.id,
            internalName: template.internalName,
            name: family ? (typeof family === 'string' ? officialGuideName({en: localText(family, defaultLanguage)}, family) : family) : {raw: template.name},
            models: [model],
            slot,
            kind,
            fields: [],
            notes: [],
            stats: template.stats
        };
        if (kind === 'melee') {
            const key = numeric(archetype?.persistentID);
            if (key === null) throw Error('Tutorial melee has no native archetype');
            const previous = meleeRows.get(key);
            if (previous) {
                previous.models.push(model);
                continue;
            }
            row.fields = meleeFields(template, catalog);
            row.meleeContext = meleeCalculationContext(catalog, template, {});
            row.notes = [guideCombatNotes.melee];
            meleeRows.set(key, row);
            melee.push(row);
        } else if (kind === 'weapon' || kind === 'sentry') {
            let context: WeaponCalculationContext = {clipMultiplier: 1, reloadMultiplier: 1};
            try {
                context = weaponCalculationContext(catalog, createState(catalog, template.id), template);
            } catch {
                context = {...context, error: 'partDataUnavailable'};
            }
            row.calculationContext = context;
            const result = calculateWeapon(template.stats, undefined, {mode: 'body', partId: '', distance: 0, accuracy: 100}, kind, context);
            row.fields = gunFields(template, result);
            if (kind === 'sentry') {
                const s = template.stats as Record<string, unknown>;
                // Sentries consume a tool pool, not a handheld magazine/reserve. Do not display invented capacity/TTK.
                row.fields = row.fields.filter(value => !['magazine', 'totalAmmo', 'reload', 'reloadFill', 'charge', 'cooldown'].includes(value.id));
                row.fields.push(
                    field('detectionRange', 'guideCombatData.detection_range', numeric(s.Sentry_DetectionMaxRange), 'm'),
                    field('targetingDelay', 'guideCombatData.target_acquisition', numeric(s.Sentry_StartFireDelay), 's'),
                    field('tagCost', 'guideCombatData.tagged_target_ammo_cost', numeric(s.Sentry_CostOfBulletTagMulti), '×'),
                    field('tagDelay', 'guideCombatData.tagged_target_shot_delay_multiplier', numeric(s.Sentry_ShotDelayTagMulti), '×'),
                    field('tagLock', 'guideCombatData.tagged_target_acquisition_multiplier', numeric(s.Sentry_StartFireDelayTagMulti), '×')
                );
                row.notes = ['guideCombatData.firing_values_exclude_turning_obstruction_reacquisition'];
                tools.push(row);
            } else {
                row.notes = [guideCombatNotes.guns];
                guns.push(row);
            }
        } else {
            row.fields = supportToolFields(template);
            row.notes = [guideCombatNotes.tools];
            if (template.internalName === 'Mine_Deployer') row.notes.push('guideCombatData.blast_values_show_base_settings_actual');
            tools.push(row);
        }
    }
    // 近战的代表外观取原版编号最小的型号（默认发放的那一把），其余外观按编号排在后面。
    for (const row of melee) row.models.sort((a, b) => a.templateId - b.templateId);
    return {guns, melee, tools};
}

/** Native ApplyDamageFromBehindBonus, build 20403457, RVA 0x1382120:
 * no allowance => 1; otherwise 1 + Clamp01(Dot(forward, hitDirection) + 0.25),
 * with unmodified backstabberMulti=1. This proves the maximum, not an anatomy. */
const nativeBackMultiplier = (allowed: unknown): number | null => (allowed === true ? 2 : allowed === false ? 1 : null);

/** The profile's generic armor/weak-point coefficients do not prove that its prefab has that collider.
 * Only existing reviewed anatomy presets are exposed to the damage calculator. */
function buildGuideCombatEnemies(table: unknown): GuideCombatEnemy[] {
    if (!isRecord(table) || table.format !== 'forge-guide-enemies' || !Array.isArray(table.enemies)) throw Error('Enemy reference data unavailable');
    const labels = enemyNames.get().families as Record<string, Record<string, string>>;
    const ids = new Set<string>();
    return table.enemies.map(raw => {
        if (
            !isRecord(raw) ||
            typeof raw.id !== 'string' ||
            typeof raw.displayName !== 'string' ||
            !isRecord(raw.values) ||
            !Array.isArray(raw.variants) ||
            ids.has(raw.id)
        )
            throw Error('Invalid enemy reference row');
        ids.add(raw.id);
        const values = new Map(Object.entries(raw.values));
        const preset = builtinEnemyPresets.find(candidate => candidate.id === (raw.id === 'big-striker' ? 'giant' : raw.id));
        const health = numeric(values.get('balancing.Health.HealthMax'));
        if (health === null || health <= 0) throw Error('Enemy reference health unavailable');
        // Stale catalogs must not silently supply a different HP to a tutorial calculation.
        if (preset && preset.hp !== health) throw Error('Enemy reference and damage calculator disagree');
        const fields = [
            field('health', 'guideCombatData.health', health, 'HP'),
            noPrecisionWeakPoint.has(raw.id)
                ? inapplicable('weakspot', 'guideCombatData.weak_point_damage_coefficient', '×')
                : field('weakspot', 'guideCombatData.weak_point_damage_coefficient', numeric(values.get('balancing.Health.WeakspotDamageMulti')), '×'),
            field('armor', 'guideCombatData.armor_damage_coefficient', numeric(values.get('balancing.Health.ArmorDamageMulti')), '×'),
            field('partHealth', 'guideCombatData.reference_part_durability', numeric(values.get('balancing.Health.BodypartHealth')), 'HP'),
            field('stagger', 'guideCombatData.stagger_threshold', numeric(values.get('balancing.Health.DamageUntilHitreact')), 'HP'),
            field('backAllowed', 'guideCombatData.back_bonus_allowed', boolean(values.get('balancing.AllowDamgeBonusFromBehind'))),
            field(
                'backMultiplier',
                'guideCombatData.maximum_unboosted_rear_hit_multiplier',
                nativeBackMultiplier(values.get('balancing.AllowDamgeBonusFromBehind')),
                '×'
            )
        ];
        const variants = raw.variants.map(variant => {
            if (!isRecord(variant) || numeric(variant.enemyId) === null || typeof variant.name !== 'string') throw Error('Invalid enemy reference variant');
            const overrides = isRecord(variant.values) ? variant.values : {};
            const value = (id: string) => (Object.prototype.hasOwnProperty.call(overrides, id) ? overrides[id] : values.get(id));
            return {
                id: variant.enemyId as number,
                name: variant.name,
                health: numeric(variant.healthMax),
                weakspot: numeric(variant.weakspotDamageMulti),
                armor: numeric(value('balancing.Health.ArmorDamageMulti')),
                partHealth: numeric(value('balancing.Health.BodypartHealth')),
                stagger: numeric(value('balancing.Health.DamageUntilHitreact')),
                backAllowed: boolean(value('balancing.AllowDamgeBonusFromBehind')),
                backMultiplier: nativeBackMultiplier(value('balancing.AllowDamgeBonusFromBehind'))
            };
        });
        const targetNote = targetNotes[raw.id];
        return {
            id: raw.id,
            name: labels[raw.id] ? {data: labels[raw.id]!} : {raw: raw.displayName},
            fields,
            notes: targetNote ? [targetNote] : [],
            variants,
            thumbnail: typeof raw.thumbnail === 'string' ? raw.thumbnail : null,
            ...(preset ? {preset} : {})
        };
    });
}

/** The Scout entries in the enemy guide describe patrols, not dormant enemies.
 * Restrict only the reviewed Scout presets; do not infer sleep behavior from boss size or armor. */
const awakeOnlyGuideEnemies = new Set(['scout', 'charger-scout', 'nightmare-scout']);
export const guideCombatAllowsSleeping = (enemy: Pick<GuideCombatEnemy, 'id'>): boolean => !awakeOnlyGuideEnemies.has(enemy.id);

const enemyNames = defineDataResource('data/catalogs/map-enemy-names.json', value => value as {families: Record<string, {zh: string; en: string}>});
export const guideCombatEnemies = defineDataResource(guideEnemyTablePath, buildGuideCombatEnemies);
