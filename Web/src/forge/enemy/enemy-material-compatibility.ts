import type {EnemyAppearancePart} from './enemy-editor-model.ts';
import type {JsonValue} from '../contracts.ts';
import {isRecord} from '../json.ts';
import {t} from '../../shared/i18n/i18n.ts';

export const ENEMY_LIMB_REGIONS = ['head', 'torso', 'leftArm', 'rightArm', 'leftLeg', 'rightLeg'] as const;

/** Egg_LocalSpace surfaces that each customization prefab (under `Assets/AssetPrefabs/CharacterBuilder/Enemies/`) adds at
 * spawn, in native natural renderer order (the ModelFile prefabs themselves contain only body skins). The native
 * part look (ForgeEnemy EnemyModulePartLook) does not accept Unlit/Egg among the enemy surfaces it replaces, and neither part replacement nor
 * material assembly touches these renderers: parts only hide bone-skinned geometry and the material pass targets the
 * ModelFile's own body skins, so the eggs reach the runtime look scan with their original shader whatever the parts and materials are. */
const EGG_SURFACES: Readonly<Record<string, number>> = {
    'Tank/Customization_Tank.prefab': 8,
    'Birther/Customization_Birther.prefab': 8,
    'Birther/Customization_BirtherBoss.prefab': 8,
    'Birther/Customization_MegaMother.prefab': 16
};

/** Same inheritance used by the native compiler: explicit region, then full, then the region's baseline. */
export function effectiveEnemyRegions(entries: readonly EnemyAppearancePart[] | undefined, baseline: readonly string[]): string[] {
    const full = entries?.find(entry => entry.region === 'full')?.model;
    return ENEMY_LIMB_REGIONS.map((region, index) => entries?.find(entry => entry.region === region)?.model ?? full ?? baseline[index]);
}

/** Refuse a requested look which reaches an Egg shader of the selected customization. Regional body looks do not
 * target tumor renderers; `full` reaches every egg, and `tumorN` reaches the N-th (the runtime addresses eight
 * individually, any additional renderer inherits `full` only). A colour or a glow reaches a shader; invisible only switches the body to its shadow. */
export function enemyAppearanceCompatibilityIssues(
    appearance: {looks?: readonly {target: string; tint?: unknown; glow?: unknown}[]},
    customization?: unknown
): string[] {
    const prefix = 'Assets/AssetPrefabs/CharacterBuilder/Enemies/';
    const surfaces = typeof customization === 'string' && customization.startsWith(prefix) ? EGG_SURFACES[customization.slice(prefix.length)] : undefined;
    const shaded = (appearance.looks ?? []).filter(row => row.tint !== undefined || row.glow !== undefined);
    if (!surfaces || !shaded.length) return [];
    const full = shaded.some(row => row.target === 'full');
    return Array.from({length: surfaces}, (_, index) => index).flatMap(index => {
        const target = index < 8 ? `tumor${index + 1}` : 'full';
        return full || shaded.some(row => row.target === target) ? [t('enemy.appearance.eggShader', {n: index + 1})] : [];
    });
}
/** Saved map blocks cross the same material gate as fresh drafts. Read their current wire fields without
 * rewriting the stored project; every native model alternative must support the requested look. */
export function enemyProfileCompatibilityIssues(
    fields: Readonly<Record<string, JsonValue>>,
    profile: {blocks: Record<string, JsonValue>} | undefined
): string[] {
    if (profile === undefined) return [];
    const invalid = () => Error(t('enemy.appearance.profileInvalid'));
    if (!isRecord(profile) || !isRecord(profile.blocks)) throw invalid();
    const rows = (blockId: string, field: string): Record<string, unknown>[] => {
        const block = profile.blocks[blockId];
        if (block === undefined) return [];
        if (!isRecord(block)) throw invalid();
        const value = block[field];
        if (value === undefined) return [];
        if (!Array.isArray(value)) throw invalid();
        return value.map(row => {
            if (!isRecord(row)) throw invalid();
            return row;
        });
    };
    const looks = rows('forge.enemyAppearance', 'Looks').map(row => {
        if (typeof row.Target !== 'string') throw invalid();
        return {target: row.Target, tint: row.Color, glow: row.Glow};
    });
    if (!looks.length) return [];
    if (!Array.isArray(fields.ModelDatas) || !fields.ModelDatas.length) throw invalid();
    return fields.ModelDatas.flatMap(model => {
        if (!isRecord(model) || typeof model.ModelFile !== 'string') throw invalid();
        return enemyAppearanceCompatibilityIssues({looks}, model.ModelCustomization);
    });
}
