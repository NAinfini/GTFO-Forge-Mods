/** 有空间意义的字段与它的环色：聚焦字段时画；攻击模式里选中的攻击画它自己的范围。 */
export const RING_FIELDS: Record<string, string> = {
    'detection.weaponDetectionDistanceMin': '#f0b429',
    'detection.weaponDetectionDistanceMax': '#f0b429',
    'detection.movementDetectionDistance': '#4aa3ff',
    'detection.detectionNodeDistanceMax': '#4aa3ff',
    'balancing.EnemyCollisionRadius': '#9aa4b2',
    'behavior.MeleeAttackDistance': '#ef5b5b',
    'balancing.MeleeAttackDamageCheckRadius': '#ff8a5b',
    'behavior.RangedAttackDistance': '#f0b429',
    'behavior.ClosestTargetDistance': '#4aa3ff',
    'behavior.RushTargetDistance': '#ef5b5b',
    'behavior.StrafeDistance': '#9aa4b2'
};
