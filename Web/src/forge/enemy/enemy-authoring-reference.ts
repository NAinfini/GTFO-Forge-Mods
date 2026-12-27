/**
 * The shape of `Tools/Models/enemy-authoring-reference.json`: the vanilla values the enemy editor opens beyond the
 * authoring profiles. `Tools/Models/build-enemy-types.ts` writes it from the DataBlock dump and the published
 * `EnemyDetection` / `EnemySFX` game data; the editor offers only what appears in it.
 */

/** One vanilla `AbilityData` of `Enemy.AI_Abilities`, in its native spelling. */
export interface NativeEnemyAbility {
    Enabled: boolean;
    AbilityPrefab: string;
    AbilityType: number;
    Cooldown: number;
    AbilityConditions?: number[];
}
export const ENEMY_TENTACLE_FIELDS = [
    'ScoutTentacleCount',
    'ScoutTentacleAngleMinMax',
    'ScoutTentaclesMoveOutMultiplier',
    'ScoutTentaclesMoveInTime',
    'ScoutTentaclesMoveInDetectedTime',
    'ScoutTentacleSourceExpansionOffset'
] as const;
export const ENEMY_DETECTION_FIELDS = [
    'weaponDetectionDistanceMin',
    'weaponDetectionDistanceMax',
    'detectionNodeDistanceMax',
    'movementDetectionDistance',
    'detectionBuildupSpeed',
    'detectionCooldownSpeed'
] as const;
/** 原版 EnemySFX 里能选的声音位：每一位的选项是原版敌人真有的那些值（0 是无声）。原版从没配过的两位（别人看的蓄力声、空中跳跃声）不开放。 */
export const ENEMY_SOUND_FIELDS = [
    'SFX_ID_walk',
    'SFX_ID_run',
    'SFX_ID_heartbeatPulse',
    'SFX_ID_hibernateIdle',
    'SFX_ID_hibernateWakeUp',
    'SFX_ID_hibernateDie',
    'SFX_ID_hibernateDetectionStart',
    'SFX_ID_scream',
    'SFX_ID_stuckInGlue',
    'SFX_ID_releaseFromGlue',
    'SFX_ID_attackWindUp',
    'SFX_ID_attackFire',
    'SFX_ID_hurtSmall',
    'SFX_ID_hurtBig',
    'SFX_ID_die',
    'SFX_ID_JumpStart',
    'SFX_ID_JumpLand',
    'SFX_ID_BigTentacleStart',
    'SFX_ID_BigTentacleTipLoop',
    'SFX_ID_BigTentacleEnd'
] as const;
/** 睡眠呼吸声两次之间隔多少秒（最短、最长）：声音块里唯一的数值位。 */
export const ENEMY_SOUND_INTERVAL_FIELD = 'hibernateIdleInterval';
type EnemyTentacleField = (typeof ENEMY_TENTACLE_FIELDS)[number];
type EnemyDetectionField = (typeof ENEMY_DETECTION_FIELDS)[number];
export type EnemySoundField = (typeof ENEMY_SOUND_FIELDS)[number];

export interface EnemyReferenceEnemy {
    id: string;
    name: string;
    modelFile: string;
    customization: string;
    balancingId: number;
    detectionId: number;
    sfxId: number;
    abilities: NativeEnemyAbility[];
}
type EnemyReferenceBalancing = {id: number; name: string} & Record<Exclude<EnemyTentacleField, 'ScoutTentacleAngleMinMax'>, number> & {
        ScoutTentacleAngleMinMax: {x: number; y: number};
    };
type EnemyReferenceDetection = {id: number; name: string} & Record<EnemyDetectionField, number>;
type EnemyReferenceSfx = {id: number; name: string} & Record<EnemySoundField, number> & {[ENEMY_SOUND_INTERVAL_FIELD]: {x: number; y: number}};

export interface EnemyAuthoringReference {
    format: 'forge-enemy-authoring-reference';
    gameRevision: string;
    source: {file: string; sha256: string};
    /** `AgentAbility` and `AbilityCondition` as the committed native schema names them. */
    enums: {AgentAbility: {name: string; value: number}[]; AbilityCondition: {name: string; value: number}[]};
    enemies: EnemyReferenceEnemy[];
    balancing: EnemyReferenceBalancing[];
    detection: EnemyReferenceDetection[];
    sfx: EnemyReferenceSfx[];
    /** Vanilla model files whose published preview names ForgeEnemy's 19 core bones in one skin: the only models
     *  whose parts and materials can move between enemies. */
    coreSkeletonModels: string[];
}
