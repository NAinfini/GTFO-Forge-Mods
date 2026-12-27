/** UFloat16 encodes each bullet hit against the enemy's maximum health, including player bullets.
 * This encoding does not establish how the receiver accumulates floating-point health. */
const nativeDamageSteps = 65535;
export const nativeDamageCode = (damage: number, healthMax: number): number => Math.trunc(Math.min(1, Math.max(0, damage / healthMax)) * nativeDamageSteps);
export const nativeDamageValue = (code: number, healthMax: number): number => (code / nativeDamageSteps) * healthMax;
/** Only native capped limbs use this rule. Ordinary limbs do not acquire a cap. */
export const nativeLimbDamageCap = (limbHealthMax: number): number => limbHealthMax + 1;
