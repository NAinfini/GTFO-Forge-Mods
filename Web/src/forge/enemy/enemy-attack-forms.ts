import {defineDataResource} from '../lib/data-resource.ts';
import type {EnemyAuthoringReference} from './enemy-authoring-reference.ts';
// 攻击形式：原版敌人的 `AI_Abilities` 只能选能力预制件、槽位、冷却和条件，攻击本身做什么写死在预制件里。
// 这张表把游戏里每个能力预制件归到一种玩家看得懂的攻击形式（挥击、触手、射弹……），编辑器按它列「加攻击」的选择、
// 起名字、决定右栏里显示哪些专属与共用数值。游戏能加载的预制件全部列给作者，原版敌人没用过的也在内。
import type {NativeEnemyAbility} from './enemy-authoring-reference.ts';

export const ENEMY_ATTACK_FORMS = ['melee', 'tentacle', 'projectile', 'pounce', 'birthing', 'fogSphere', 'detection', 'doorBreak', 'kraken'] as const;
export type EnemyAttackForm = (typeof ENEMY_ATTACK_FORMS)[number];

/** 预制件资源名去掉目录、`EAB_` 前缀和 `.prefab`。 */
export const attackPrefabBase = (prefab: string) =>
    prefab
        .split('/')
        .pop()!
        .replace(/^EAB_/, '')
        .replace(/\.prefab$/, '');

/** 能力预制件的资源目录：`AbilityPrefab` 写的是这个目录下的完整资源名。 */
const ABILITY_PREFAB_DIR = 'Assets/AssetPrefabs/Characters/Enemies/Abilities/';
/**
 * 游戏里全部能力预制件（去掉 `EAB_` 与 `.prefab`）：GTFO build 20403457 的 sharedassets43.assets 资源表里
 * `Abilities/EAB_*.prefab` 的每一条。`AI_Abilities` 能填的就是这些；原版敌人只用了其中一部分。
 */
const GAME_ABILITY_PREFABS = [
    'Birthing',
    'Birthing_Boss',
    'Birthing_Megamother',
    'Birthing_one',
    'DoorBreakerShooter',
    'DoorBreakerStriker',
    'FogSphere',
    'PouncerDashAttack',
    'ProjectileShooterBig',
    'ProjectileShooterBig_Infection',
    'ProjectileShooterBig_RapidFire',
    'ProjectileShooterSmall',
    'ProjectileShooterSmallBurst',
    'ProjectileShooterSmallFast',
    'ProjectileShooterSmall_2x',
    'ProjectileShooterSmall_ShotgunChoke',
    'ProjectileShooterSmall_Sniper',
    'ProjectileShooterSpread',
    'ProjectileSrikerBig_RapidFire',
    'ScoutDetection',
    'ShadowTentacle',
    'ShadowTentacleBig',
    'SquidBossChangeFog',
    'SquidBossChangeFog_Phase_2',
    'SquidBossProjectileLightAttack',
    'SquidBossProjectileLightAttack_Phase_1',
    'SquidBossProjectileLightAttack_Phase_2',
    'SquidBossProjectileLightAttack_Phase_3',
    'SquidBossProjectileShooter 1',
    'SquidBossProjectileShooter 2',
    'SquidBossProjectileShooter 3',
    'SquidBossProjectileShooter',
    'SquidBossProjectileShooterArtillery',
    'SquidBossProjectileShooterArtillery_Phase 1',
    'SquidBossProjectileShooterArtillery_Phase 2',
    'SquidBossProjectileShooterArtillery_Phase 3',
    'SquidBossProjectileShooterArtillery_Phase 4',
    'SquidBossProjectileShooterArtillery_Phase 5',
    'SquidBossProjectileShooterRaging',
    'SquidBossProjectileShooterRagingArtillery_1',
    'SquidBossProjectileShooterRagingArtillery_1_Phase_1',
    'SquidBossProjectileShooterRagingArtillery_1_Phase_2',
    'SquidBossProjectileShooterRagingArtillery_1_Phase_3',
    'SquidBossProjectileShooterRagingArtillery_1_Phase_4',
    'SquidBossProjectileShooterRagingArtillery_2',
    'SquidBossProjectileShooterRagingArtillery_2_Phase_1',
    'SquidBossProjectileShooterRagingArtillery_2_Phase_2',
    'SquidBossProjectileShooterRagingArtillery_2_Phase_3',
    'SquidBossProjectileShooterRagingArtillery_2_Phase_4',
    'SquidBossProjectileShooterRaging_Phase_2',
    'SquidBossProjectileShooterRaging_Phase_3',
    'SquidBossProjectileShooterRaging_Phase_4',
    'SquidBossProjectileShooterRaging_Phase_5',
    'SquidBossProjectileShooter_Phase_1',
    'SquidBossProjectileShooter_Phase_3',
    'SquidBossProjectileShooter_Phase_4',
    'SquidBossProjectileShooter_Phase_5',
    'SquidBossSpawning',
    'SquidBossSpawningPhase0',
    'SquidBossSpawningPhase0Intro',
    'SquidBossSpawningPhase0Standard',
    'SquidBossSpawningPhase0_1',
    'SquidBossSpawningPhase_1',
    'SquidBossSpawningPhase_2',
    'SquidBossSpawningPhase_3',
    'SquidBossSpawningPhase_4',
    'SquidBossSpawningPhase_5',
    'SquidBossSpawningRaging',
    'SquidBossSpawningRaging_Phase_2',
    'SquidBossSpawningRaging_Phase_3',
    'SquidBossSpawningRaging_Phase_4',
    'SquidBossSpawningRaging_Phase_5',
    'SquidBossTentacleMultiple',
    'SquidBossTentacleMultiple_Phase_2',
    'Squid_Boss_Spawning',
    'StrikerBigTentacle',
    'StrikerBigTentacleMultiple',
    'StrikerBigTentacleMultipleBoss',
    'StrikerChildTentacle',
    'StrikerMelee',
    'StrikerTentacle',
    'TankTentacle'
] as const;

const PREFAB_FORMS = {
    StrikerMelee: 'melee',
    StrikerTentacle: 'tentacle',
    TankTentacle: 'tentacle',
    StrikerBigTentacle: 'tentacle',
    StrikerBigTentacleMultiple: 'tentacle',
    StrikerBigTentacleMultipleBoss: 'tentacle',
    StrikerChildTentacle: 'tentacle',
    ShadowTentacle: 'tentacle',
    ShadowTentacleBig: 'tentacle',
    ProjectileShooterSmall: 'projectile',
    ProjectileShooterSmallFast: 'projectile',
    ProjectileShooterSpread: 'projectile',
    ProjectileShooterSmall_2x: 'projectile',
    ProjectileShooterSmallBurst: 'projectile',
    ProjectileShooterSmall_ShotgunChoke: 'projectile',
    ProjectileShooterSmall_Sniper: 'projectile',
    ProjectileShooterBig: 'projectile',
    ProjectileShooterBig_RapidFire: 'projectile',
    ProjectileShooterBig_Infection: 'projectile',
    ProjectileSrikerBig_RapidFire: 'projectile',
    PouncerDashAttack: 'pounce',
    Birthing: 'birthing',
    Birthing_Boss: 'birthing',
    Birthing_Megamother: 'birthing',
    Birthing_one: 'birthing',
    FogSphere: 'fogSphere',
    ScoutDetection: 'detection',
    DoorBreakerStriker: 'doorBreak',
    DoorBreakerShooter: 'doorBreak'
} as const satisfies Record<string, Exclude<EnemyAttackForm, 'kraken'>>;

/** 克拉肯的射击、炮击、刷怪、换雾、光弹、触手各阶段：名字拆成种类、变体、阶段，界面再拼成中文。 */
interface KrakenAttackLabel {
    kind: 'shoot' | 'ragingShoot' | 'artillery' | 'ragingArtillery' | 'spawn' | 'ragingSpawn' | 'changeFog' | 'lightAttack' | 'tentacles';
    variant?: number;
    phase?: number;
    tag?: 'intro' | 'standard' | 'alt';
}
const KRAKEN_NAME =
    /^Squid(_?)Boss_?(ProjectileShooter|ProjectileLightAttack|Spawning|ChangeFog|TentacleMultiple)(RagingArtillery|Artillery|Raging)?(?:[ _](\d+))?(?:[ _]?Phase[ _]?(\d+))?(?:_(\d+))?(Intro|Standard)?$/;
const KRAKEN_KINDS: Record<string, KrakenAttackLabel['kind']> = {
    ProjectileShooter: 'shoot',
    ProjectileShooterRaging: 'ragingShoot',
    ProjectileShooterArtillery: 'artillery',
    ProjectileShooterRagingArtillery: 'ragingArtillery',
    Spawning: 'spawn',
    SpawningRaging: 'ragingSpawn',
    ChangeFog: 'changeFog',
    ProjectileLightAttack: 'lightAttack',
    TentacleMultiple: 'tentacles'
};
export function krakenAttackLabel(base: string): KrakenAttackLabel | undefined {
    const match = KRAKEN_NAME.exec(base);
    if (!match) return undefined;
    const kind = KRAKEN_KINDS[match[2]! + (match[3] ?? '')];
    if (!kind) return undefined;
    const variant = match[4] ?? match[6];
    // `Squid_Boss_Spawning` 与 `SquidBossSpawning` 是游戏里两个不同的预制件，带下划线的那个记作「另一版」。
    const tag = match[7] === 'Intro' ? 'intro' : match[7] === 'Standard' ? 'standard' : match[1] ? 'alt' : undefined;
    return {
        kind,
        ...(variant !== undefined ? {variant: Number(variant)} : {}),
        ...(match[5] !== undefined ? {phase: Number(match[5])} : {}),
        ...(tag ? {tag} : {})
    };
}

/** 一个预制件属于哪种攻击形式；原版参考里没见过的是 undefined。 */
export function attackForm(prefab: string): EnemyAttackForm | undefined {
    const base = attackPrefabBase(prefab);
    if (Object.hasOwn(PREFAB_FORMS, base)) return PREFAB_FORMS[base as keyof typeof PREFAB_FORMS];
    return krakenAttackLabel(base) ? 'kraken' : undefined;
}

/** 排法里的一节：`group` 是左栏页（攻击或感知），`id` 是 `PAGE_LAYOUT[group]` 里的节 id。 */
export interface EnemyAttackSectionRef {
    group: 'attack' | 'senses';
    id: string;
}
/**
 * 一种攻击形式在右栏里除了启用与冷却以外的数值。专属参数只属于这一条攻击（生崽的数量、雾球的颜色……）；
 * 共用数值是游戏里所有同形式攻击都读的同一份（触手伤害、近战伤害），右栏单独成一节并写明「所有……共用」。
 */
interface EnemyAttackFormValues {
    /** 专属参数的节。 */
    own: readonly EnemyAttackSectionRef[];
    /** 共用字段（原生字段 id 或 `forge.` 块字段）。 */
    shared: readonly string[];
    /** 共用的整节（`PAGE_LAYOUT.attack` 的节 id）。 */
    sharedSections: readonly string[];
}
const A = 'forge.eec.Model.AnimHandle.';
const attackSections = (...ids: string[]) => ids.map(id => ({group: 'attack' as const, id}));
export const ATTACK_FORM_VALUES: Record<EnemyAttackForm, EnemyAttackFormValues> = {
    melee: {
        own: [],
        shared: ['balancing.MeleeAttackDamage', 'balancing.MeleeAttackDamageCheckRadius', 'behavior.MeleeAttackDistance'],
        sharedSections: ['melee']
    },
    tentacle: {
        own: [],
        shared: [
            'balancing.TentacleAttackDamage',
            'balancing.UseVisibilityRaycastDuringTentacleAttack',
            'behavior.RangedAttackDistance',
            A + 'TentacleAttackWindUpLen'
        ],
        sharedSections: []
    },
    projectile: {own: [], shared: ['behavior.RangedAttackDistance'], sharedSections: []},
    pounce: {own: [], shared: [], sharedSections: []},
    birthing: {own: attackSections('birthing'), shared: [], sharedSections: []},
    fogSphere: {own: attackSections('fogSphere'), shared: [], sharedSections: []},
    detection: {own: ['tentacles', 'feeler', 'scoutScream'].map(id => ({group: 'senses' as const, id})), shared: [], sharedSections: []},
    doorBreak: {own: [], shared: [], sharedSections: []},
    kraken: {own: [], shared: [], sharedSections: []}
};

// ---- 原版里这些预制件怎么用 ----

/** 原版里某个敌人用过的一条能力。 */
interface VanillaUse {
    enemy: string;
    ability: NativeEnemyAbility;
}
/** 「加攻击」里的一张卡：一个预制件一张，不按「哪只敌人 × 冷却」各出一行。 */
export interface EnemyAttackCard {
    base: string;
    /** 预制件的完整资源名（原版写法）。 */
    prefab: string;
    form: EnemyAttackForm;
    /** 原版用过它的敌人（数据块编号），按原版顺序；原版没有敌人用过时为空。 */
    users: readonly string[];
    /** 原版把它放在哪些槽位（`AgentAbility`），用得多的在前；原版没用过的预制件取同形式攻击用过的槽位。 */
    slots: readonly number[];
}
const tally = <T>(values: readonly T[], key: (value: T) => string) => {
    const counts = new Map<string, {value: T; count: number}>();
    for (const value of values) {
        const id = key(value),
            row = counts.get(id);
        if (row) row.count++;
        else counts.set(id, {value, count: 1});
    }
    return [...counts.values()];
};
function slotsOf(rows: readonly VanillaUse[]): number[] {
    return tally(
        rows.map(row => row.ability.AbilityType),
        String
    )
        .sort((a, b) => b.count - a.count || a.value - b.value)
        .map(row => row.value);
}
export const enemyAttackCards = () => attackResource.get().cards;
export const attackCardOf = (prefab: string) => attackResource.get().cardsByBase.get(attackPrefabBase(prefab));

/** 这只原版敌人自己用不用这个预制件。 */
export const enemyUsesAttack = (enemyId: string, card: Pick<EnemyAttackCard, 'users'>) => card.users.includes(enemyId);

/**
 * 这只敌人的身体做不做得了这种攻击。扑击的预制件出手是空的（build 20403457，`EAB_PouncerDashAttack.Trigger`），扑过去的是扑击者自己的
 * 行为，别的身体加了什么也不会发生；反过来扑击者的行为从不使用攻击槽，给它加别的攻击也不会出手。破门不走攻击槽，不在此列。
 */
export function attackFitsBody(enemyId: string, card: Pick<EnemyAttackCard, 'users' | 'form'>): boolean {
    if (enemyUsesAttack(enemyId, card) || card.form === 'doorBreak') return true;
    return card.form !== 'pounce' && !enemyAttackCards().some(own => own.form === 'pounce' && enemyUsesAttack(enemyId, own));
}
/** 这只敌人能加的攻击。 */
export const enemyAttackCardsFor = (enemyId: string) => enemyAttackCards().filter(card => attackFitsBody(enemyId, card));

/**
 * 加上这种攻击时照搬的原版写法：这只敌人原版就有，就用它自己的那一条；否则取原版里用得最多的槽位，
 * 在这个槽位里取不带条件的、最常见的冷却（只有带条件的写法时才带条件）。原版没有敌人用过的预制件照搬同形式里用得最多的那条攻击，
 * 只换预制件。
 */
export function attackStartingRow(card: EnemyAttackCard, enemyId: string): NativeEnemyAbility {
    const resource = attackResource.get();
    const rows = resource.usesByBase.get(card.base);
    if (!rows) {
        const model = formModelCard(card);
        const row = model ? attackStartingRow(model, enemyId) : {Enabled: true, AbilityPrefab: card.prefab, AbilityType: 0, Cooldown: 1};
        return {...row, AbilityPrefab: card.prefab};
    }
    const own = rows.find(row => row.enemy === enemyId);
    if (own) return startRow(own.ability);
    const slot = card.slots[0]!,
        inSlot = rows.filter(row => row.ability.AbilityType === slot);
    const plain = inSlot.filter(row => !row.ability.AbilityConditions?.length),
        pool = plain.length ? plain : inSlot;
    const best = tally(pool, row => row.ability.Cooldown + '\u0000' + (row.ability.AbilityConditions ?? []).join(',')).sort((a, b) => b.count - a.count)[0]!
        .value;
    return startRow(best.ability);
}
/** 同形式里原版用得最多的那种攻击：原版没有敌人用过的预制件照搬它的写法。 */
const formModelCard = (card: EnemyAttackCard) =>
    attackResource
        .get()
        .cards.filter(other => other.form === card.form && other.users.length)
        .sort((a, b) => b.users.length - a.users.length)[0];
/** 原版哪些敌人用这种攻击、各放在哪个槽位；原版没用过的预制件取同形式里用得最多的那种攻击。 */
export function attackVanillaUses(prefab: string): readonly {enemy: string; slot: number}[] {
    const card = attackCardOf(prefab),
        model = card && !card.users.length ? formModelCard(card) : card;
    return (model ? (attackResource.get().usesByBase.get(model.base) ?? []) : []).map(row => ({enemy: row.enemy, slot: row.ability.AbilityType}));
}
const startRow = (ability: NativeEnemyAbility): NativeEnemyAbility => ({
    Enabled: true,
    AbilityPrefab: ability.AbilityPrefab,
    AbilityType: ability.AbilityType,
    Cooldown: ability.Cooldown,
    ...(ability.AbilityConditions?.length ? {AbilityConditions: [...ability.AbilityConditions]} : {})
});

const attackResource = defineDataResource('data/authoring/enemy-authoring-reference.json', value => {
    const reference = value as EnemyAuthoringReference;
    if (reference.format !== 'forge-enemy-authoring-reference') throw Error('Invalid enemy authoring reference');
    const usesByBase = (() => {
        const map = new Map<string, VanillaUse[]>();
        for (const enemy of reference.enemies)
            for (const ability of enemy.abilities) {
                const base = attackPrefabBase(ability.AbilityPrefab),
                    rows = map.get(base) ?? [];
                rows.push({enemy: enemy.id, ability});
                map.set(base, rows);
            }
        return map;
    })();

    // 游戏里的全部预制件各一张卡；原版参考里若出现游戏资源表之外的预制件（游戏更新后），也照样给卡。
    const bases = [...new Set([...GAME_ABILITY_PREFABS, ...usesByBase.keys()])];
    const used: EnemyAttackCard[] = [],
        unused: {base: string; form: EnemyAttackForm}[] = [];
    for (const base of bases) {
        const rows = usesByBase.get(base),
            prefab = rows?.[0]!.ability.AbilityPrefab ?? ABILITY_PREFAB_DIR + 'EAB_' + base + '.prefab',
            form = attackForm(prefab);
        if (!form) {
            console.warn('[enemy-attack-forms] ability prefab has no attack form, not offered:', prefab);
            continue;
        }
        if (rows) used.push({base, prefab, form, users: [...new Set(rows.map(row => row.enemy))], slots: slotsOf(rows)});
        else unused.push({base, form});
    }
    const formSlots = (form: EnemyAttackForm) => slotsOf(used.filter(card => card.form === form).flatMap(card => usesByBase.get(card.base)!));
    const cards: readonly EnemyAttackCard[] = [
        ...used,
        ...unused.map(({base, form}) => ({base, prefab: ABILITY_PREFAB_DIR + 'EAB_' + base + '.prefab', form, users: [], slots: formSlots(form)}))
    ];
    const cardsByBase = new Map(cards.map(card => [card.base, card]));
    const slotValues = reference.enums.AgentAbility.map(row => row.value).sort((a, b) => a - b);
    return {cards, cardsByBase, usesByBase, slotValues};
});

/**
 * 攻击能放的全部槽位：`AgentAbility` 的每个成员。游戏在 `EnemyAbilities.Setup`（build 20403457）里按
 * `Enum.GetValues(AgentAbility).Length` 开数组、拿 `AbilityType` 当下标，超出 0…成员数−1 就抛越界异常，敌人建不起来；
 * 范围内的值都收。普通敌人只从近处、远处两个攻击槽出手，换到别的身体上也一样。
 */
export const attackSlotValues = (): readonly number[] => attackResource.get().slotValues;
/** 这个预制件在原版里有没有放进过这个槽位（任何敌人）。 */
export function attackSlotVanilla(prefab: string, slot: number): boolean {
    const card = attackCardOf(prefab);
    return !!card?.users.length && card.slots.includes(slot);
}
