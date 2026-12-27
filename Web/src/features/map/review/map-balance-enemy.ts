import {enemyCombatProfile} from '../../../forge/enemy/enemy-combat-projection.ts';
import type {EnemyProfileExport} from '../../../forge/enemy/enemy-native-blocks.ts';
import {nativeLimbDamageCap} from '../../../forge/combat/native-damage.ts';
import {builtinEnemyPresets, builtinEnemyNativeIds} from '../../../forge/enemy/enemy-defaults.ts';
import {nativeNumber, nativeObject} from '../../../forge/map/map-native-values.ts';
import type {NativeDataBlock, NativeGameData} from '../../../forge/map/map-native-types.ts';
import type {NativeBlock} from '../../../forge/map/map-types.ts';
import type {EnemyPreset} from '../../../forge/enemy/enemy-presets.ts';

// Native IDs use game revision 34873, pinned by the enemy authoring profile builder.
// Unmapped variants need explicit modelling and are reported instead of guessed.
const nativePresets: Record<number, [number, string]> = Object.fromEntries(
    Object.entries(builtinEnemyNativeIds).map(([preset, [enemy, balance]]) => [enemy, [balance, preset]])
);
// Hibernate variants in the pinned map catalog use these same balancing blocks.
Object.assign(nativePresets, {24: [13, 'striker'], 26: [11, 'shooter'], 28: [16, 'giant']});
const presetFor = (enemyId: number) => {
    const match = nativePresets[enemyId];
    return match ? {balancingId: match[0], preset: builtinEnemyPresets.find(p => p.id === match[1]) ?? null} : null;
};

export function nativeBalanceEnemyProblem(block: NativeDataBlock): string | null {
    const match = presetFor(block.persistentID);
    if (!match?.preset) return 'unsupportedEnemyModel';
    return nativeNumber(block.BalancingDataId) === match.balancingId ? null : 'changedEnemyBalancing';
}

/** 原版敌人的伤害模型：只认已核对过部位的类型，而且它引用的必须还是原版那块平衡数据。 */
export function nativeBalanceEnemy(block: NativeDataBlock): EnemyPreset | null {
    const match = presetFor(block.persistentID);
    if (!match?.preset || nativeNumber(block.BalancingDataId) !== match.balancingId) return null;
    return structuredClone(match.preset);
}

const health = (block: NativeBlock | NativeDataBlock | null | undefined) => nativeObject(block?.Health);
const ratio = (changed: unknown, original: unknown) =>
    typeof changed === 'number' && typeof original === 'number' && Number.isFinite(changed) && Number.isFinite(original) && changed >= 0 && original > 0
        ? changed / original
        : 1;
export function authoredBalanceEnemyProblem(
    sourceEnemyId: number,
    balancing: NativeBlock | null,
    data: NativeGameData,
    profile?: EnemyProfileExport
): string | null {
    const match = presetFor(sourceEnemyId);
    if (!match?.preset) return 'unsupportedEnemyModel';
    const original = health(data.EnemyBalancing?.Blocks.find(block => block.persistentID === match.balancingId)),
        changed = health(balancing);
    if (!original) return 'missingOriginalEnemyBalancing';
    if (!changed) return 'missingAuthoredEnemyBalancing';
    for (const [field, reason] of [
        ['HealthMax', 'invalidEnemyHealth'],
        ['BodypartHealth', 'invalidEnemyPartHealth'],
        ['WeakspotDamageMulti', 'invalidEnemyWeakspot'],
        ['ArmorDamageMulti', 'invalidEnemyArmor']
    ] as const) {
        const before = original[field],
            after = changed[field];
        if (typeof before !== 'number' || !Number.isFinite(before) || before < 0) return reason + 'Original';
        if (typeof after !== 'number' || !Number.isFinite(after) || after < 0) return reason + 'Authored';
        if (before === 0 && after !== 0) return reason + 'Scaling';
    }
    try {
        enemyCombatProfile(match.preset, profile, Number(changed.WeakspotDamageMulti), Number(changed.ArmorDamageMulti));
    } catch {
        return 'invalidEnemyProfile';
    }
    return null;
}

/** 作者变体的伤害模型：部位结构沿用它复制的原版类型，生命值、部位生命、弱点与护甲倍率按变体的
 *  EnemyBalancing 相对原版那块的比例缩放。原版类型没有伤害模型时返回 null。 */
export function authoredBalanceEnemy(
    sourceEnemyId: number,
    balancing: NativeBlock | null,
    data: NativeGameData,
    id: string,
    name: string,
    profile?: EnemyProfileExport
): EnemyPreset | null {
    const match = presetFor(sourceEnemyId);
    if (!match?.preset || authoredBalanceEnemyProblem(sourceEnemyId, balancing, data, profile)) return null;
    const original = health(data.EnemyBalancing?.Blocks.find(block => block.persistentID === match.balancingId)),
        changed = health(balancing);
    const preset = structuredClone(match.preset);
    if (!changed || !original) return null;
    const hp = ratio(changed.HealthMax, original.HealthMax),
        limb = ratio(changed.BodypartHealth, original.BodypartHealth);
    const weakspot = ratio(changed.WeakspotDamageMulti, original.WeakspotDamageMulti),
        armor = ratio(changed.ArmorDamageMulti, original.ArmorDamageMulti);
    const scaled = {
        ...preset,
        id,
        name,
        ...(balancing?.AllowDamgeBonusFromBehind === false ? {backDamageMultiplier: 1} : {}),
        hp: Math.max(preset.hp * hp, 1e-6),
        parts: preset.parts.map(part => ({
            ...part,
            multiplier: part.weakspot ? part.multiplier * weakspot : part.multiplier < 1 ? part.multiplier * armor : part.multiplier,
            ...(part.destroyedMultiplier !== undefined && part.destroyedMultiplier < 1 ? {destroyedMultiplier: part.destroyedMultiplier * armor} : {}),
            ...(part.hp !== undefined
                ? {
                      hp: Math.max(part.hp * limb, 1e-6),
                      ...(part.maxDamage === undefined ? {} : {maxDamage: nativeLimbDamageCap(Math.max(part.hp * limb, 1e-6))})
                  }
                : {})
        }))
    };
    return enemyCombatProfile(scaled, profile, Number(changed.WeakspotDamageMulti), Number(changed.ArmorDamageMulti));
}
