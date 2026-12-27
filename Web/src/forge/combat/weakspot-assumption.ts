import type {EnemyPreset} from '../enemy/enemy-presets.ts';

/** Author's fraction of landed projectiles that hit a weakspot, independent of native aiming direction.
 * Split each group by its existing author weights. An absent group cannot receive hits. */
export function weakspotHitPreset(preset: EnemyPreset, rate: number): EnemyPreset {
    const weakWeight = preset.parts.reduce((sum, part) => sum + (part.weakspot ? part.weight : 0), 0);
    const bodyWeight = preset.parts.reduce((sum, part) => sum + (!part.weakspot ? part.weight : 0), 0);
    const share = !weakWeight ? 0 : !bodyWeight ? 1 : rate;
    return {
        ...preset,
        parts: preset.parts.map(part => ({
            ...part,
            weight:
                part.weight <= 0
                    ? 0
                    : part.weakspot
                      ? weakWeight
                          ? (share * part.weight) / weakWeight
                          : 0
                      : bodyWeight
                        ? ((1 - share) * part.weight) / bodyWeight
                        : 0
        }))
    };
}
