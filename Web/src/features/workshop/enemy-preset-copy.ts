import {getLanguage, t, localized} from '../../shared/i18n/i18n.ts';
import {enemyFamilyNames} from '../../forge/map/map-enemy-candidates.ts';
import type {EnemyPart, EnemyPreset} from '../../forge/enemy/enemy-presets.ts';

const familyOf: Record<string, string> = {giant: 'big-striker'};
export function presetName(preset: EnemyPreset) {
    return enemyFamilyNames()[familyOf[preset.id] ?? preset.id] ?? {zh: preset.name, en: preset.name};
}

export function presetLabel(preset: EnemyPreset) {
    return localized(presetName(preset));
}

const partNames: Record<string, string> = {
    Torso: 'body',
    'Torso mass': 'body',
    'Left arm': 'leftArm',
    'Right arm': 'rightArm',
    'Left leg': 'leftLeg',
    'Right leg': 'rightLeg',
    Head: 'head',
    'Head (no precision bonus)': 'headNoBonus',
    'Invisible neck (unarmored)': 'neck',
    'Armored body (all non-tumor zones)': 'armoredBody',
    'Front tumor': 'frontTumor',
    'Back tumor': 'backTumor'
};
/** Builtin anatomy is interface copy. Authored names remain exactly as the author saved them. */
export function presetPartLabel(part: EnemyPart, builtin: boolean) {
    if (!builtin) return part.name;
    const key = partNames[part.name];
    if (key) return t('workshop.presetPart.' + key);
    const numbered = /^Back tumor (\d+)$/.exec(part.name);
    return numbered ? t('workshop.presetPart.numberedBackTumor', {number: numbered[1]}) : part.name;
}
