// 检查器里每组字段怎么分节：按意思把字段排成几节（耐久的血量、硬直、泡沫……），成对的数合成一行两格。只决定排法，
// 字段本身（名字、说明、能改的范围）仍来自字段表。一组里没排到的字段自动落进最后的「其他」，保证每个字段都能改。
// 字符串是字段：`forge.` 开头的是 Forge 块字段（块与路径连起来），其余是原生字段的参数 id。
import type {EnemyGroup} from '../../forge/enemy/enemy-groups.ts';

interface LayoutPair {
    pair: readonly [string, string];
    /** 行名、两格的读屏名字（`enemy.` 下的文案键）。 */
    label: string;
    cells: readonly [string, string];
    separator?: string;
    /** 跟在上一行后面的从属行（近战的伤害时段）。 */
    indent?: boolean;
}
export type LayoutEntry = string | LayoutPair | {forge: string; label: string};
export interface LayoutSection {
    id: string;
    /** 节名（`enemy.section.` 下的文案键）；不给是一页最上面不带名字的一节。 */
    title?: string;
    /** 节名旁 ⓘ 的文案键：只给规则不明显的节。 */
    help?: string;
    entries: readonly LayoutEntry[];
    /** 归「高级」：同一页里的高级节合在一个默认收起的「高级」里，页上先看到的只有基本项。 */
    advanced?: boolean;
}

const B = 'forge.eec.Ability.Birthing.',
    F = 'forge.eec.Ability.FogSphere.',
    A = 'forge.eec.Model.AnimHandle.',
    FE = 'forge.eec.Detection.Feeler.';
const range = (label: string, a: string, b: string, extra: Partial<LayoutPair> = {}): LayoutPair => ({
    pair: [a, b],
    label,
    cells: ['cell.min', 'cell.max'],
    ...extra
});
const startEnd = (label: string, a: string, b: string): LayoutPair => ({pair: [a, b], label, cells: ['cell.start', 'cell.end']});

export const PAGE_LAYOUT: Partial<Record<EnemyGroup, readonly LayoutSection[]>> = {
    durability: [
        {
            id: 'health',
            title: 'health',
            entries: [
                'balancing.Health.HealthMax',
                'balancing.Health.WeakspotDamageMulti',
                'balancing.Health.ArmorDamageMulti',
                'balancing.Health.BodypartHealth',
                'balancing.AllowDamgeBonusFromBehind'
            ]
        },
        {
            id: 'hitreact',
            title: 'hitreact',
            advanced: true,
            entries: ['balancing.Health.DamageUntilHitreact', 'balancing.Health.HitreactOnLimbDestruction', 'balancing.ForbidTwitchHit']
        },
        {id: 'glue', title: 'glue', advanced: true, entries: ['balancing.GlueTolerance', 'balancing.GlueFadeOutTime']},
        {
            id: 'push',
            title: 'push',
            advanced: true,
            entries: ['balancing.CanBePushed', 'balancing.EnemyCollisionMinimumMoveSpeedModifier', 'balancing.EnemyCollisionPlayerMovementReduction']
        }
    ],
    size: [
        {id: 'whole', title: 'sizeWhole', entries: ['enemyData.ModelDatas[0].SizeRange', 'balancing.EnemyCollisionRadius']},
        {
            id: 'scale',
            title: 'partScale',
            advanced: true,
            entries: [
                'enemyData.ModelDatas[0].HeadScale',
                'enemyData.ModelDatas[0].NeckScale',
                'enemyData.ModelDatas[0].ChestScale',
                'enemyData.ModelDatas[0].ArmScale',
                'enemyData.ModelDatas[0].LegScale'
            ]
        }
    ],
    movement: [
        {id: 'gait', title: 'gait', entries: ['movement.AnimationControllers', 'movement.GlobalAnimSpeedMulti', 'movement.PathMoveAnimSpeedMulti']},
        {
            id: 'speed',
            title: 'speed',
            entries: [
                {pair: [A + 'WalkSpeed', A + 'RunSpeed'], label: 'pair.moveSpeed', cells: ['cell.walk', 'cell.run'], separator: '·'},
                {pair: [A + 'StrafeWalkSpeed', A + 'StrafeRunSpeed'], label: 'pair.strafeSpeed', cells: ['cell.walk', 'cell.run'], separator: '·'},
                A + 'ClimbSpeed',
                A + 'JumpMoveSpeed',
                A + 'InPlayerRoomSpeed',
                A + 'NeedsArmsToMove'
            ]
        },
        {
            id: 'turning',
            title: 'turning',
            advanced: true,
            entries: [
                'movement.RotationLerp',
                'movement.RotationLerpWhenNotMoving',
                'movement.PathMoveAnimDampTime',
                'movement.BlendIntoAttackAnim',
                'movement.BlendIntoScreamAnim'
            ]
        },
        {
            id: 'route',
            title: 'route',
            advanced: true,
            entries: ['movement.AllowClimbDownLadders', 'movement.MoveSlowerWhenInPlayerRoom', 'movement.MoveSlowerWithinTargetDistance']
        },
        {
            id: 'flight',
            title: 'flight',
            entries: [
                'behavior.IsFlyer',
                'behavior.Flyer_SpeedMultipler',
                'behavior.Flyer_Acceleration',
                'behavior.Flyer_Deceleration',
                'behavior.Flyer_YawThreshold',
                'behavior.Flyer_PitchThreshold',
                'behavior.Flyer_RollThreshold'
            ]
        },
        {
            id: 'flightCombat',
            title: 'flightCombat',
            advanced: true,
            entries: [
                {
                    pair: ['behavior.Flyer_LightDamageForce', 'behavior.Flyer_HeavyDamageForce'],
                    label: 'pair.damageForce',
                    cells: ['cell.light', 'cell.heavy'],
                    separator: '·'
                },
                'behavior.Flyer_AttackChargeDuration',
                'behavior.Flyer_AttackDuration',
                'behavior.Flyer_BackToMovementAfterAttack',
                'behavior.Flyer_RecoilForce',
                'behavior.Flyer_RecoilTorque',
                'behavior.Flyer_DeathDealy'
            ]
        },
        {
            id: 'boss',
            title: 'boss',
            advanced: true,
            entries: [
                'behavior.Flyer_BossEnemyID',
                'behavior.Flyer_BossSpawnWaveID',
                'behavior.Flyer_EstimatedDistanceFromBoss',
                'behavior.Flyer_SpawnOutOfBossStateDuration'
            ]
        }
    ],
    attack: [
        {
            id: 'melee',
            title: 'melee',
            help: 'meleeTimingHelp',
            entries: [
                'balancing.MeleeAttackDamage',
                'balancing.MeleeAttackDamageCheckRadius',
                'behavior.MeleeAttackDistance',
                A + 'AllowMelee180',
                {forge: A + 'MeleeAttackFwd.Duration', label: 'melee.forward'},
                {
                    pair: [A + 'MeleeAttackFwd.DamageStart', A + 'MeleeAttackFwd.DamageEnd'],
                    label: 'cell.damageWindow',
                    cells: ['forgeFields.pair.timingDamageStart', 'forgeFields.pair.timingDamageEnd'],
                    indent: true
                },
                {forge: A + 'MeleeAttackBwd', label: 'melee.backward'}
            ]
        },
        {
            id: 'ranged',
            title: 'ranged',
            entries: [
                'balancing.TentacleAttackDamage',
                'behavior.RangedAttackDistance',
                A + 'TentacleAttackWindUpLen',
                'balancing.UseVisibilityRaycastDuringTentacleAttack',
                'balancing.TentacleAttackDamageRadiusIfNoTunnelCheck',
                'behavior.ClosestTargetDistance',
                'behavior.RushTargetDistance'
            ]
        },
        {id: 'scream', title: 'screamVoice', advanced: true, entries: ['behavior.ScreamStateDelay', 'enemyData.EnemySpottedDialogId']},
        {
            id: 'pacing',
            title: 'pacing',
            advanced: true,
            entries: [
                'behavior.StrafeDistance',
                'behavior.HowOftenToStrafe',
                'behavior.MoveTowardsTargetDuration',
                'behavior.MoveCloserDelayAfterAttack',
                'behavior.StartWalkDuration',
                'behavior.StartWalkTimeoutUntilNext'
            ]
        },
        {
            id: 'birthing',
            title: 'birthing',
            help: 'forgeFields.groupHelp.birthing',
            entries: [B + 'ChildrenCost', B + 'ChildrenPerBirthMin', B + 'ChildrenMax']
        },
        {
            id: 'fogSphere',
            title: 'fogSphere',
            help: 'forgeFields.groupHelp.fogSphere',
            entries: [
                F + 'Duration',
                startEnd('pair.fogColor', F + 'ColorMin', F + 'ColorMax'),
                startEnd('pair.fogDensity', F + 'DensityMin', F + 'DensityMax'),
                startEnd('pair.fogDensityAmount', F + 'DensityAmountMin', F + 'DensityAmountMax'),
                startEnd('pair.fogIntensity', F + 'IntensityMin', F + 'IntensityMax'),
                startEnd('pair.fogRange', F + 'RangeMin', F + 'RangeMax')
            ]
        }
    ],
    senses: [
        {id: 'detection', entries: ['detection.detectionNodeDistanceMax', 'forge.eec.Model.Shadow.RequireTagForDetection']},
        {
            id: 'tentacles',
            title: 'tentacles',
            entries: [
                'balancing.ScoutTentacleCount',
                'balancing.ScoutTentacleAngleMinMax',
                'balancing.ScoutTentacleSourceExpansionOffset',
                'balancing.ScoutTentaclesMoveOutMultiplier',
                'balancing.ScoutTentaclesMoveInTime',
                'balancing.ScoutTentaclesMoveInDetectedTime'
            ]
        },
        {
            id: 'feeler',
            title: 'feeler',
            entries: [
                {pair: [FE + 'NormalColor', FE + 'DetectColor'], label: 'pair.feelerColor', cells: ['cell.normal', 'cell.detected'], separator: '·'},
                FE + 'Distance',
                FE + 'StepDistance',
                FE + 'TendrilAngleOffset',
                FE + 'TendrilStepAngle',
                FE + 'TendrilOutTimer'
            ]
        },
        {
            id: 'scoutScream',
            title: 'scoutScream',
            entries: [
                {
                    pair: ['forge.eec.Ability.ScoutScream.ChargeupColor', 'forge.eec.Ability.ScoutScream.ScreamColor'],
                    label: 'pair.screamColor',
                    cells: ['cell.charge', 'cell.burst'],
                    separator: '·'
                },
                'forge.eec.Detection.Screaming.ImmortalDuringScream'
            ]
        }
    ],
    wake: [
        {
            id: 'noise',
            title: 'noise',
            entries: [
                {
                    pair: ['detection.weaponDetectionDistanceMin', 'detection.weaponDetectionDistanceMax'],
                    label: 'pair.gunfireDistance',
                    cells: ['cell.nearest', 'cell.farthest']
                },
                'forge.enemyWake.GunfireWakes',
                'detection.movementDetectionDistance',
                'forge.enemyWake.SneakDistance'
            ]
        },
        {id: 'alert', title: 'alert', entries: ['detection.detectionBuildupSpeed', 'detection.detectionCooldownSpeed', 'forge.enemyWake.DamageWakes']}
    ],
    // 声音表（`EnemySoundTable`）之外只能换别的游戏声音的字段。
    sound: [
        {
            id: 'otherSound',
            title: 'otherSound',
            advanced: true,
            entries: ['sfx.hibernateIdleInterval', 'sfx.SFX_ID_BigTentacleStart', 'sfx.SFX_ID_BigTentacleTipLoop', 'sfx.SFX_ID_BigTentacleEnd']
        }
    ],
    spawn: [{id: 'cost', title: 'cost', help: 'spawnCostHelp', entries: ['forge.eec.Property.SpawnCost.SpawnCost', 'forge.enemySpawn.CostTowardsCap']}]
};

const M = 'forge.eec.Model.Marker.';
/** 「外观」页下面的头顶标记：颜色、大小、睡着时能不能标记，和闪烁两节；图标形状（Icon）是五个图形按钮，在 `MarkerSection` 里自己画。 */
export const MARKER_LAYOUT: readonly LayoutSection[] = [
    {id: 'marker', entries: [M + 'MarkerColor', M + 'SpriteScale', M + 'AllowMarkingOnHibernate']},
    {
        id: 'markerBlink',
        title: 'markerBlink',
        entries: [M + 'Blink', M + 'BlinkIn', M + 'BlinkDuration', range('pair.blinkDelay', M + 'BlinkMinDelay', M + 'BlinkMaxDelay')]
    }
];

/** 一项排法里提到的全部字段。 */
export function layoutFields(entry: LayoutEntry): readonly string[] {
    if (typeof entry === 'string') return [entry];
    if ('pair' in entry) return entry.pair;
    if ('forge' in entry) return [entry.forge];
    return [];
}
