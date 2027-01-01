// Generated from Docs/forge-contract/primitive/primitives.json and Docs/forge-contract/behavior/operators.json by Tools/Forge/build-primitive-runtime.ts. Do not edit; not tracked in Git (pnpm generate:ephemeral).
#nullable enable
using System;

namespace ForgeEngine.Framework;

/// <summary>The step the kernel walks for a control row; <see cref="None"/> on every other row.</summary>
public enum ControlOp : byte { None, Branch, Cancel, Delay, EnumSwitch, ForEach, Group, Once, Present, Ramp, Repeat, Restart, Sequence, WaitEvent, LogRecord, MessageEmit, VariableStoreRead, VariableStoreWrite }

/// <summary>Every block, ordered by id: a block's <c>Index</c> is its position in <see cref="Rows"/>. The port constants of a
/// block are positions in its declared inputs, outputs and parameters.</summary>
public static partial class Blocks
{
    public const int Count = 352;

    private static readonly BlockRow[] Table =
    {
        new(ActionBotOrder.Id, "forge.module.gtfo.player", "action", ControlOp.None, "host", new[] { "bot.order" }, new[] { ResultCode.ActionForbiddenByNativeRules, ResultCode.AlreadyActive, ResultCode.AnchorMissing, ResultCode.AuthorityOrPhase, ResultCode.BotNotABot, ResultCode.NotAlive, ResultCode.OrderRequested, ResultCode.OrderUnsupported, ResultCode.TooManyTargets }),
        new(ActionCombatAttackInterrupt.Id, "forge.module.gtfo.enemy", "action", ControlOp.None, "host", new[] { "attack.interrupt" }, new[] { ResultCode.AttackInterruptForbidden, ResultCode.AttackStateUnreadable, ResultCode.AuthorityOrPhase, ResultCode.EnemyNotAttacking, ResultCode.HealthReceiverOwnerMismatch, ResultCode.HitreactGateException, ResultCode.MissingHealthReceiver, ResultCode.MissingLocomotion, ResultCode.NativeCommitException, ResultCode.NoHitreactEntry, ResultCode.NotAlive, ResultCode.PlayerDirectoryMissing, ResultCode.ReadbackException, ResultCode.ReceiverChangedDuringCommit, ResultCode.UnexpectedReactionReadback, ResultCode.UnsupportedRecipient }),
        new(ActionCombatAttributeApply.Id, "forge.contract.combat", "action", ControlOp.None, "host", new[] { "attribute.modify" }, new[] { ResultCode.AmountOutOfRange, ResultCode.AttributeNoOp, ResultCode.AttributeUnknown, ResultCode.AttributeUnsupported, ResultCode.AuthorityOrPhase, ResultCode.CapReached, ResultCode.HandleBudget, ResultCode.InvalidCap, ResultCode.ModifierBudget, ResultCode.ModifierIdExhausted, ResultCode.ModifierNoEffect, ResultCode.ModifierReadbackUnavailable, ResultCode.NativeClearException, ResultCode.NativeCommitException, ResultCode.NotAlive, ResultCode.OperationUnsupported, ResultCode.ReadbackException, ResultCode.ReadbackUnconfirmed, ResultCode.ReceiverChangedDuringCommit, ResultCode.TooManyTargets, ResultCode.UnsupportedRecipient }),
        new(ActionCombatBulletProjectile.Id, "forge.module.gtfo.weapon", "action", ControlOp.None, "host", new[] { "weapon.projectile" }, new[] { ResultCode.AmountOutOfRange, ResultCode.AuthorityOrPhase, ResultCode.BulletProjectileCapacity, ResultCode.BulletProjectileEquipmentUnresolved, ResultCode.BulletProjectileGravityOutOfRange, ResultCode.BulletProjectileHitSizeOutOfRange, ResultCode.BulletProjectileHomingRateInvalid, ResultCode.BulletProjectileHomingUnresolved, ResultCode.BulletProjectileIgnoreTooMany, ResultCode.BulletProjectileIgnoreUnresolved, ResultCode.BulletProjectileLifetimeInvalid, ResultCode.BulletProjectileSourceUnresolved, ResultCode.BulletProjectileSpawnUnavailable, ResultCode.BulletProjectileSpawnUnconfirmed, ResultCode.BulletProjectileSpeedRequired, ResultCode.HandleBudget, ResultCode.ParameterInvalid, ResultCode.RangeOutOfRange, ResultCode.SourceMissing, ResultCode.SpeedOutOfRange, ResultCode.VectorInvalid }),
        new(ActionCombatDamage.Id, "forge.contract.combat", "action", ControlOp.None, "host", new[] { "health.damage" }, new[] { ResultCode.AdapterCollisionThroughNativeBullet, ResultCode.AdapterDotThroughNativeBullet, ResultCode.AdapterEnvironmentThroughNativeBullet, ResultCode.AdapterFallThroughNativeBullet, ResultCode.AdapterReflectionThroughNativeBullet, ResultCode.AmountOutOfRange, ResultCode.AuthorityOrPhase, ResultCode.DamageAmountNativeMismatch, ResultCode.DamageKindUnsupported, ResultCode.DamageNotObserved, ResultCode.DoorDamageCommitted, ResultCode.DoorDamageTypeUnknown, ResultCode.DoorDestroyed, ResultCode.DoorIdentityMismatch, ResultCode.DoorNotDamageable, ResultCode.DoorSourcePositionUnusable, ResultCode.DoorUnavailable, ResultCode.EnemyPositionUnavailable, ResultCode.ExplosionMultipliersUnsupported, ResultCode.HealthReceiverOwnerMismatch, ResultCode.HitOriginInvalid, ResultCode.HitOriginUnsupported, ResultCode.InstigatorMissing, ResultCode.InvalidHealthState, ResultCode.InvalidLimb, ResultCode.LimbUnsupported, ResultCode.MissingHealthReceiver, ResultCode.NativeCommitException, ResultCode.NoHealthChange, ResultCode.NoHealthLeft, ResultCode.NotAlive, ResultCode.PlayerDirectoryMissing, ResultCode.PrecisionMultiOutOfRange, ResultCode.PrecisionUnsupported, ResultCode.PreflightException, ResultCode.ReadbackException, ResultCode.ReceiverChangedDuringCommit, ResultCode.ReceiverIgnoresDamage, ResultCode.SourceInvalid, ResultCode.StaggerMultiOutOfRange, ResultCode.StaggerUnsupported, ResultCode.StaleOrUnsupportedInstigator, ResultCode.StateChangedBeforeCommit, ResultCode.TooManyTargets, ResultCode.UnexpectedHealthReadback, ResultCode.UnexpectedHealthRise, ResultCode.UnsupportedRecipient }),
        new(ActionCombatDamageRule.Id, "forge.module.gtfo.enemy", "action", ControlOp.None, "host", new[] { "health.damage" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.DamageKindInvalid, ResultCode.FactorOutOfRange, ResultCode.FlatOutOfRange, ResultCode.FloorOutOfRange, ResultCode.HealthReceiverOwnerMismatch, ResultCode.HealthReceiverUnavailable, ResultCode.InvalidHealthState, ResultCode.MissingField, ResultCode.MissingHealthReceiver, ResultCode.NativeCommitException, ResultCode.NotAlive, ResultCode.PolicyUnsupported, ResultCode.ReadbackException, ResultCode.ReceiverChangedDuringCommit, ResultCode.SourceFilterInvalid, ResultCode.SourceFilterUnavailable, ResultCode.StaleSourceFilter, ResultCode.StateBaselineUnavailable, ResultCode.TooManyTargets, ResultCode.UnexpectedStateReadback, ResultCode.UnsupportedRecipient }),
        new(ActionCombatEffectVolume.Id, "forge.module.gtfo.enemy", "action", ControlOp.None, "host", new[] { "effect.volume" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.ContentsUnknown, ResultCode.EnemyPositionUnavailable, ResultCode.FogInnerRadiusUnsupported, ResultCode.FogShieldUnsupported, ResultCode.FollowFlagInvalid, ResultCode.ModificationUnknown, ResultCode.NativeCommitException, ResultCode.NotAlive, ResultCode.RadiusOutOfRange, ResultCode.ReceiverChangedDuringCommit, ResultCode.ScaleOutOfRange, ResultCode.TooManyTargets, ResultCode.UnsupportedRecipient, ResultCode.VolumePlaced, ResultCode.VolumePlacedUndrawn }),
        new(ActionCombatFoaming.Id, "forge.contract.combat", "action", ControlOp.None, "host", new[] { "foam.apply" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.BubbleAmountOutOfRange, ResultCode.DoorIdentityMismatch, ResultCode.DurationOutOfRange, ResultCode.DurationUnsupported, ResultCode.GlueAtCapacity, ResultCode.GlueBudget, ResultCode.GlueReceiverOwnerMismatch, ResultCode.GlueUnseen, ResultCode.MissingGlueReceiver, ResultCode.NativeCommitException, ResultCode.NotAlive, ResultCode.ReadbackException, ResultCode.ReceiverChangedDuringCommit, ResultCode.SourceMissing, ResultCode.StrengthOutOfRange, ResultCode.StrengthUnsupported, ResultCode.TooManyTargets, ResultCode.UnexpectedGlueReadback, ResultCode.UnsupportedRecipient, ResultCode.VolumeOutOfRange }),
        new(ActionCombatHeal.Id, "forge.contract.combat", "action", ControlOp.None, "host", new[] { "health.heal" }, new[] { ResultCode.AmountOutOfRange, ResultCode.AuthorityOrPhase, ResultCode.CancelRegenUnsupported, ResultCode.HealthReceiverOwnerMismatch, ResultCode.InvalidCap, ResultCode.InvalidHealthState, ResultCode.MissingHealthReceiver, ResultCode.NativeCommitException, ResultCode.NotAlive, ResultCode.OverhealPolicyUnsupported, ResultCode.PlayerHealException, ResultCode.PlayerHealingMissing, ResultCode.PreflightException, ResultCode.QuantizationFailed, ResultCode.ReadbackException, ResultCode.ReceiverChangedDuringCommit, ResultCode.StateChangedBeforeCommit, ResultCode.TooManyTargets, ResultCode.UnexpectedHealthReadback, ResultCode.UnsupportedRecipient, ResultCode.WouldOverheal }),
        new(ActionCombatHitscanShot.Id, "forge.module.gtfo.weapon", "action", ControlOp.None, "host", new[] { "weapon.hitscan" }, new[] { ResultCode.AmountOutOfRange, ResultCode.AuthorityOrPhase, ResultCode.HitscanCountOutOfRange, ResultCode.HitscanHitUnconfirmed, ResultCode.HitscanIgnoreUnresolved, ResultCode.HitscanOffsetsInvalid, ResultCode.HitscanRangeRequired, ResultCode.HitscanShapingOutOfRange, ResultCode.HitscanSourceUnresolved, ResultCode.HitscanSpreadOutOfRange, ResultCode.ParameterInvalid, ResultCode.RangeOutOfRange, ResultCode.SourceMissing, ResultCode.VectorInvalid }),
        new(ActionCombatImpulse.Id, "forge.module.gtfo.player", "action", ControlOp.None, "owner", new[] { "combat.impulse" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.EnemyPositionUnavailable, ResultCode.HealthReceiverOwnerMismatch, ResultCode.ImpulseApplied, ResultCode.ImpulseDirectionInvalid, ResultCode.ImpulseStrengthRequired, ResultCode.InvalidCap, ResultCode.MissingHealthReceiver, ResultCode.NativeCommitException, ResultCode.NotAlive, ResultCode.OwnerNotAddressed, ResultCode.PushSubmittedUnobserved, ResultCode.ReadbackException, ResultCode.ReceiverChangedDuringCommit, ResultCode.StrengthOutOfRange, ResultCode.TooManyTargets, ResultCode.UnsupportedRecipient }),
        new(ActionCombatProjectileLaunch.Id, "forge.module.gtfo.weapon", "action", ControlOp.None, "host", new[] { "weapon.projectile" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.ProjectileCountOutOfRange, ResultCode.ProjectileProfileUnknown, ResultCode.ProjectileSpawnUnavailable, ResultCode.ProjectileSpawnUnconfirmed, ResultCode.ProjectileSpreadOutOfRange, ResultCode.SourceMissing, ResultCode.VectorInvalid }),
        new(ActionCombatRevive.Id, "forge.contract.combat", "action", ControlOp.None, "host", new[] { "health.revive" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.NativeCommitException, ResultCode.NotAlive, ResultCode.NotDowned, ResultCode.ReadbackException, ResultCode.ReceiverChangedDuringCommit, ResultCode.ReviveNotObserved, ResultCode.SourceMissing, ResultCode.TooManyTargets, ResultCode.UnsupportedRecipient }),
        new(ActionCombatStagger.Id, "forge.module.gtfo.enemy", "action", ControlOp.None, "host", new[] { "motion.stagger" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.HealthReceiverOwnerMismatch, ResultCode.HitreactGateException, ResultCode.ImmunityPolicyUnsupported, ResultCode.MissingHealthReceiver, ResultCode.MissingLocomotion, ResultCode.NativeCommitException, ResultCode.NoHitreactEntry, ResultCode.NotAlive, ResultCode.PlayerDirectoryMissing, ResultCode.ReactionUnsupported, ResultCode.ReadbackException, ResultCode.ReceiverChangedDuringCommit, ResultCode.StaggerImmune, ResultCode.UnexpectedReactionReadback, ResultCode.UnsupportedRecipient }),
        new(ActionEffectCancel.Id, "forge.contract.combat", "action", ControlOp.None, "host", Array.Empty<string>(), new[] { ResultCode.AlreadyEnded, ResultCode.AuthorityOrPhase, ResultCode.HandleCancelFailed, ResultCode.MissingField, ResultCode.NativeClearException, ResultCode.OwnerCancelFailed, ResultCode.OwnerCancelPending, ResultCode.StaleHandle, ResultCode.TooManyTargets }),
        new(ActionEnemyAbility.Id, "forge.module.gtfo.enemy", "action", ControlOp.None, "host", new[] { "ai.ability" }, new[] { ResultCode.AbilitiesDisabled, ResultCode.AbilityDisappeared, ResultCode.AbilityKindUnsupported, ResultCode.AbilityMissing, ResultCode.AbilityNotRegistered, ResultCode.AbilityRefused, ResultCode.AuthorityOrPhase, ResultCode.NativeCommitException, ResultCode.NotAlive, ResultCode.ReadbackException, ResultCode.ReceiverChangedDuringCommit, ResultCode.ReceiverUnavailable, ResultCode.UnsupportedRecipient }),
        new(ActionEnemyAwaken.Id, "forge.module.gtfo.enemy", "action", ControlOp.None, "host", new[] { "ai.wake" }, new[] { ResultCode.AlreadyAwake, ResultCode.AuthorityOrPhase, ResultCode.BehaviorUnavailable, ResultCode.NativeCommitException, ResultCode.NotAlive, ResultCode.ReadbackException, ResultCode.ReceiverChangedDuringCommit, ResultCode.SourceChangedDuringCommit, ResultCode.SourceMissing, ResultCode.SourcePositionUnavailable, ResultCode.StaleOrUnsupportedSource, ResultCode.UnsupportedRecipient, ResultCode.WakeDirectionInvalid, ResultCode.WakeDirectionUnavailable, ResultCode.WakeLocked, ResultCode.WakeReceiverMissing, ResultCode.WakeUnseen }),
        new(ActionEnemyKill.Id, "forge.module.gtfo.enemy", "action", ControlOp.None, "host", new[] { "gtfo.enemy.life.write" }, new[] { ResultCode.AlreadyDead, ResultCode.AuthorityOrPhase, ResultCode.DeathUnseen, ResultCode.HealthReceiverUnavailable, ResultCode.MissingHealthReceiver, ResultCode.NativeCommitException, ResultCode.ReadbackException, ResultCode.ReceiverChangedDuringCommit, ResultCode.UnsupportedRecipient }),
        new(ActionEnemyKnockdown.Id, "forge.module.gtfo.enemy", "action", ControlOp.None, "host", new[] { "ai.control" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.MissingLocomotion, ResultCode.NativeCommitException, ResultCode.NoKnockdownState, ResultCode.NotAlive, ResultCode.ReadbackException, ResultCode.ReceiverChangedDuringCommit, ResultCode.UnexpectedStateReadback, ResultCode.UnsupportedRecipient }),
        new(ActionEnemyLimbSet.Id, "forge.module.gtfo.enemy", "action", ControlOp.None, "host", new[] { "health.damage" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.LimbIdAmbiguous, ResultCode.LimbIdOutOfRange, ResultCode.LimbMultiplierInvalid, ResultCode.LimbTypeInvalid, ResultCode.LimbUnavailable, ResultCode.NativeCommitException, ResultCode.NotAlive, ResultCode.ReadbackException, ResultCode.ReceiverChangedDuringCommit, ResultCode.UnexpectedLimbReadback, ResultCode.UnsupportedRecipient }),
        new(ActionEnemyMark.Id, "forge.module.gtfo.enemy", "action", ControlOp.None, "presentation", new[] { "marker.place" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.DurationOutOfRange, ResultCode.EnemyModelUnavailable, ResultCode.InvalidColor, ResultCode.MarkerLayerUnavailable, ResultCode.MarkerPlaced, ResultCode.MarkerUnplaced, ResultCode.NativeCommitException, ResultCode.NotAlive, ResultCode.ReceiverChangedDuringCommit, ResultCode.UnsupportedRecipient, ResultCode.VisibilityUnsupported }),
        new(ActionEnemyMoveTo.Id, "forge.module.gtfo.enemy", "action", ControlOp.None, "host", new[] { "ai.navigate" }, new[] { ResultCode.AreaFieldUnloaded, ResultCode.AreaReferenceInvalid, ResultCode.ArrivalToleranceOutOfRange, ResultCode.ArrivalToleranceUnsupported, ResultCode.AuthorityOrPhase, ResultCode.DestinationInvalid, ResultCode.DestinationUnreachable, ResultCode.NativeCommitException, ResultCode.NavigationUnavailable, ResultCode.NotAlive, ResultCode.ReadbackException, ResultCode.ReceiverChangedDuringCommit, ResultCode.SpeedOutOfRange, ResultCode.StateBaselineUnavailable, ResultCode.UnexpectedArrivalToleranceReadback, ResultCode.UnexpectedGoalReadback, ResultCode.UnexpectedSpeedReadback, ResultCode.UnexpectedStateReadback, ResultCode.UnsupportedRecipient }),
        new(ActionEnemyNoiseEmit.Id, "forge.module.gtfo.enemy", "action", ControlOp.None, "host", new[] { "ai.noise" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.InvalidPosition, ResultCode.NativeCommitException, ResultCode.NoiseNodeUnavailable, ResultCode.NoiseRadiusEmpty, ResultCode.NoiseTypeUnsupported, ResultCode.OriginUnsupported, ResultCode.PlayerDirectoryMissing, ResultCode.RadiusMinOutOfRange, ResultCode.RadiusOutOfRange, ResultCode.SourceContextUnavailable, ResultCode.SourceMissing, ResultCode.SourcePositionUnavailable }),
        new(ActionEnemyPhaseSet.Id, "forge.module.gtfo.enemy", "action", ControlOp.None, "host", new[] { "ai.phase" }, new[] { ResultCode.AiOwnerMismatch, ResultCode.AuthorityOrPhase, ResultCode.MissingPhaseReceiver, ResultCode.NativeCommitException, ResultCode.NotAPhaseReceiver, ResultCode.PhaseMismatch, ResultCode.PhaseOutOfRange, ResultCode.ReadbackException, ResultCode.ReceiverChangedDuringCommit, ResultCode.StateBaselineUnavailable, ResultCode.UnexpectedPhaseReadback, ResultCode.UnexpectedStateReadback, ResultCode.UnsupportedRecipient }),
        new(ActionEnemyRemove.Id, "forge.module.gtfo.enemy", "action", ControlOp.None, "host", new[] { "gtfo.enemy.removal.write" }, new[] { ResultCode.AlreadyDead, ResultCode.AuthorityOrPhase, ResultCode.NativeCommitException, ResultCode.ReadbackException, ResultCode.RemovalUnseen, ResultCode.ReplicatorUnavailable, ResultCode.UnsupportedRecipient }),
        new(ActionEnemySleep.Id, "forge.module.gtfo.enemy", "action", ControlOp.None, "host", new[] { "ai.sleep" }, new[] { ResultCode.AlreadyHibernating, ResultCode.AuthorityOrPhase, ResultCode.BehaviorUnavailable, ResultCode.BossHibernationUnsupported, ResultCode.NativeCommitException, ResultCode.NotAlive, ResultCode.NotIdle, ResultCode.ReadbackException, ResultCode.ReceiverChangedDuringCommit, ResultCode.SleepPolicyUnsupported, ResultCode.SleepUnseen, ResultCode.UnsupportedRecipient }),
        new(ActionEnemySpawn.Id, "forge.module.gtfo.map", "action", ControlOp.None, "host", new[] { "spawn.enemy" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.EnemySpawnArenaMissing, ResultCode.EnemySpawnIdentityUnavailable, ResultCode.EnemySpawnModeInvalid, ResultCode.EnemySpawnNativeUnknown, ResultCode.EnemySpawnNavigationUnavailable, ResultCode.EnemySpawnPoseInvalid, ResultCode.EnemySpawnPositionIllegal, ResultCode.EnemySpawnPreflightRefused, ResultCode.EnemySpawnTypeInvalid, ResultCode.EnemySpawnZoneUnavailable, ResultCode.EnemySpawned }),
        new(ActionEnemyStationary.Id, "forge.module.gtfo.enemy", "action", ControlOp.None, "host", new[] { "gtfo.enemy.behavior.write" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.NativeCommitException, ResultCode.ReadbackException, ResultCode.ReceiverChangedDuringCommit, ResultCode.StateBaselineUnavailable, ResultCode.StationaryChanged, ResultCode.StationaryEnabledRequired, ResultCode.StationaryEnemyDead, ResultCode.StationaryStateUnavailable, ResultCode.UnexpectedStateReadback, ResultCode.UnsupportedRecipient }),
        new(ActionEnemyTarget.Id, "forge.module.gtfo.enemy", "action", ControlOp.None, "host", new[] { "ai.target" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.EnemyStateUnavailable, ResultCode.NativeCommitException, ResultCode.NotAlive, ResultCode.ReadbackException, ResultCode.ReceiverChangedDuringCommit, ResultCode.TargetNotAPlayer, ResultCode.TargetUnavailable, ResultCode.UnexpectedStateReadback, ResultCode.UnsupportedRecipient }),
        new(ActionEnemyWakeLock.Id, "forge.module.gtfo.enemy", "action", ControlOp.None, "host", new[] { "gtfo.enemy.behavior.write" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.NativeCommitException, ResultCode.ReadbackException, ResultCode.ReceiverChangedDuringCommit, ResultCode.StateBaselineUnavailable, ResultCode.UnexpectedStateReadback, ResultCode.UnsupportedRecipient, ResultCode.WakeLockChanged, ResultCode.WakeLockEnabledRequired, ResultCode.WakeLockEnemyDead, ResultCode.WakeLockStateUnavailable }),
        new(ActionInventoryDetonate.Id, "forge.module.gtfo.weapon", "action", ControlOp.None, "host", new[] { "inventory.detonate" }, new[] { ResultCode.AlreadyDetonating, ResultCode.AuthorityOrPhase, ResultCode.DetonatePlacerUnknown, ResultCode.DetonateSourceUnavailable, ResultCode.DetonateUnsupportedDevice, ResultCode.DetonateWriteRefused, ResultCode.DetonationNotObserved, ResultCode.MissingField, ResultCode.NativeCommitException, ResultCode.TooManyTargets, ResultCode.UnsupportedRecipient }),
        new(ActionInventoryEquipGear.Id, "forge.module.gtfo.weapon", "action", ControlOp.None, "owner", new[] { "inventory.equip" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.EquipGearAlreadyHeld, ResultCode.EquipGearAssetsLoadFailed, ResultCode.EquipGearAssetsLoadTimeout, ResultCode.EquipGearAssetsLoading, ResultCode.EquipGearBusy, ResultCode.EquipGearDepartureNotReplaced, ResultCode.EquipGearReadbackUnavailable, ResultCode.EquipGearSlotLeased, ResultCode.EquipGearSlotUnsupported, ResultCode.EquipGearSourceInvalid, ResultCode.EquipGearUnconfirmed, ResultCode.EquipGearUnresolved, ResultCode.NativeCommitException, ResultCode.NoRecipients, ResultCode.OwnerNotAddressed, ResultCode.ReceiverChangedDuringCommit, ResultCode.RuntimeNotReady, ResultCode.TargetHasNoBackpack, ResultCode.UnsupportedRecipient }),
        new(ActionInventoryGive.Id, "forge.module.gtfo.weapon", "action", ControlOp.None, "host", new[] { "inventory.give" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.ChargesOutOfRange, ResultCode.CommitUnreadBack, ResultCode.InventoryInsufficient, ResultCode.ItemReplicatorUnavailable, ResultCode.ItemResourceUnresolved, ResultCode.ItemSlotUnsupported, ResultCode.NativeCommitException, ResultCode.QuantityOutOfRange, ResultCode.ReceiverChangedDuringCommit, ResultCode.SlotOccupied, ResultCode.StateChangedBeforeCommit, ResultCode.TargetHasNoBackpack, ResultCode.TooManyTargets, ResultCode.UnsupportedRecipient }),
        new(ActionInventoryRecallSentry.Id, "forge.module.gtfo.weapon", "action", ControlOp.None, "host", new[] { "inventory.recall_sentry" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.NativeCommitException, ResultCode.RecallSentryNonePlaced, ResultCode.RecallSentrySourceUnavailable, ResultCode.RecallSentryUnconfirmed, ResultCode.RecallSentryUnresolved, ResultCode.TooManyTargets, ResultCode.UnsupportedRecipient }),
        new(ActionMapAlarm.Id, "forge.module.gtfo.map", "action", ControlOp.None, "host", new[] { "alarm.control" }, new[] { ResultCode.AlarmAlreadyActive, ResultCode.AlarmAlreadySolved, ResultCode.AlarmLevelStartUnsupported, ResultCode.AlarmModeUnknown, ResultCode.AlarmNotFound, ResultCode.AlarmScopeUnknown, ResultCode.AlarmStarted, ResultCode.AlarmStopped, ResultCode.AlarmTargetNotAddressable, ResultCode.AuthorityOrPhase, ResultCode.HandleUnavailable, ResultCode.NativeCommitException, ResultCode.ReadbackUnconfirmed, ResultCode.TooManyTargets }),
        new(ActionMapDeviceDisable.Id, "forge.module.gtfo.map", "action", ControlOp.None, "presentation", new[] { "device.emp" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.DeviceCategoryUnavailable, ResultCode.DeviceDisabled, ResultCode.DeviceFilterUnknown, ResultCode.DeviceNotDisabled, ResultCode.DevicePlayerRemote, ResultCode.DeviceReceiverMissing, ResultCode.DeviceRefreshed, ResultCode.DeviceRestored, ResultCode.DeviceSwitchboardMissing, ResultCode.DeviceUnavailable, ResultCode.DurationOutOfRange, ResultCode.EnvironmentZoneMissing, ResultCode.NativeCommitException, ResultCode.OperationUnsupported, ResultCode.TooManyTargets, ResultCode.UnsupportedRecipient }),
        new(ActionMapDoorAlarm.Id, "forge.module.gtfo.map", "action", ControlOp.None, "host", new[] { "door.lock" }, new[] { ResultCode.AlarmAmbiguous, ResultCode.AlarmNotFound, ResultCode.AlarmResourceNotChainedPuzzle, ResultCode.AlarmUnavailable, ResultCode.AuthorityOrPhase, ResultCode.DoorAlarmAlreadyPulled, ResultCode.DoorAlarmAlreadySet, ResultCode.DoorAlarmNoScan, ResultCode.DoorAlarmReplaced, ResultCode.DoorAlarmRestored, ResultCode.DoorAlarmUnknownOperation, ResultCode.DoorIdentityMismatch, ResultCode.DoorNoLockComponent, ResultCode.NativeCommitException, ResultCode.ReadbackUnconfirmed, ResultCode.ResourceIdEmpty, ResultCode.ScanResourceMissing, ResultCode.TooManyTargets, ResultCode.UnsupportedRecipient }),
        new(ActionMapDoorLock.Id, "forge.module.gtfo.map", "action", ControlOp.None, "host", new[] { "door.lock" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.DoorAlreadyLocked, ResultCode.DoorIdentityMismatch, ResultCode.DoorLockAlreadyReady, ResultCode.DoorLockIssued, ResultCode.DoorLockKeyMissing, ResultCode.DoorNoLockComponent, ResultCode.DoorNoSyncComponent, ResultCode.DoorNotLocked, ResultCode.DoorUnknownLockOperation, ResultCode.DoorUnlockIssued, ResultCode.NativeCommitException, ResultCode.TooManyTargets, ResultCode.UnsupportedRecipient }),
        new(ActionMapDoorOpen.Id, "forge.module.gtfo.map", "action", ControlOp.None, "host", new[] { "door.control" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.DoorAlreadyClosed, ResultCode.DoorAlreadyOpen, ResultCode.DoorCloseIssued, ResultCode.DoorClosedBroken, ResultCode.DoorDestroyed, ResultCode.DoorForceUnsupported, ResultCode.DoorIdentityMismatch, ResultCode.DoorInteractionNotAllowed, ResultCode.DoorLocked, ResultCode.DoorOpenIssued, ResultCode.DoorUnavailable, ResultCode.DoorUnknownPolicy, ResultCode.NativeCommitException, ResultCode.TooManyTargets, ResultCode.UnsupportedRecipient }),
        new(ActionMapExpeditionEnd.Id, "forge.module.gtfo.map", "action", ControlOp.None, "host", new[] { "expedition.end" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.ExpeditionEndingUnknown, ResultCode.ExpeditionFailIssued, ResultCode.ExpeditionInstantWinIssued, ResultCode.ExpeditionWinOnDeathIssued, ResultCode.MapSessionUnavailable, ResultCode.NativeCommitException }),
        new(ActionMapExtractionEnable.Id, "forge.module.gtfo.map", "action", ControlOp.None, "host", new[] { "extraction.control" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.ExtractionEnabledRequired, ResultCode.ExtractionNativeReadbackUnconfirmed, ResultCode.ExtractionTargetMissing, ResultCode.NativeCommitException, ResultCode.ObjectiveUnavailable, ResultCode.TooManyTargets }),
        new(ActionMapExtractionMove.Id, "forge.module.gtfo.map", "action", ControlOp.None, "host", new[] { "extraction.control" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.ExtractionMoveUnconfirmed, ResultCode.ExtractionMoved, ResultCode.ExtractionPositionOffLevel, ResultCode.ExtractionPositionRequired, ResultCode.ExtractionScanFinished, ResultCode.ExtractionScanRunning, ResultCode.ExtractionScanUnsupported, ResultCode.ExtractionTargetMissing, ResultCode.NativeCommitException, ResultCode.ObjectiveUnavailable }),
        new(ActionMapGeneratorReset.Id, "forge.module.gtfo.map", "action", ControlOp.None, "host", new[] { "forge.module.gtfo.map.generator.reset" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.GeneratorAlreadyUnpowered, ResultCode.GeneratorReset, ResultCode.GeneratorResetNotReached, ResultCode.GeneratorResetTargetMissing, ResultCode.NativeCommitException, ResultCode.TooManyTargets, ResultCode.UnsupportedRecipient }),
        new(ActionMapInteractionState.Id, "forge.module.gtfo.map", "action", ControlOp.None, "host", new[] { "map.interaction_state" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.DoorInteractionLedgerFull, ResultCode.DoorInteractionUnreadable, ResultCode.DoorInteractionsDisabled, ResultCode.DoorInteractionsEnabled, ResultCode.MapStateInteractionPart, ResultCode.MapStateReadbackPending, ResultCode.MapStateUnknownInteraction, ResultCode.MapStateUnknownOperation, ResultCode.MapStateUnsupportedRecipient, ResultCode.NativeCommitException, ResultCode.TerminalAwake, ResultCode.TerminalSleeping, ResultCode.TooManyTargets }),
        new(ActionMapItemRemove.Id, "forge.module.gtfo.map", "action", ControlOp.None, "host", new[] { "forge.module.gtfo.map.item.remove" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.ItemRemoveLevelItemUnsupported, ResultCode.ItemRemoveNotGone, ResultCode.ItemRemoveTargetMissing, ResultCode.ItemRemoved, ResultCode.NativeCommitException, ResultCode.TooManyTargets, ResultCode.UnsupportedRecipient }),
        new(ActionMapItemSpawn.Id, "forge.module.gtfo.map", "action", ControlOp.None, "host", new[] { "spawn.item" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.ItemBlockMissing, ResultCode.ItemModeMissing, ResultCode.ItemModeUnknown, ResultCode.ItemPoseInvalid, ResultCode.ItemPositionNoCourseNode, ResultCode.ItemResourceRequired, ResultCode.ItemSpawnRefused, ResultCode.ItemSpawnResultUnavailable, ResultCode.ItemSpawned, ResultCode.ItemsNotReady, ResultCode.NativeCommitException }),
        new(ActionMapObjectVisibility.Id, "forge.module.gtfo.map", "action", ControlOp.None, "host", new[] { "map.object_visibility" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.MapStateReadbackPending, ResultCode.MapStateUnknownOperation, ResultCode.MapStateUnsupportedRecipient, ResultCode.NativeCommitException, ResultCode.TooManyTargets }),
        new(ActionMapObjectivePhase.Id, "forge.module.gtfo.map", "action", ControlOp.None, "host", new[] { "objective.phase" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.ObjectiveChainCompletionUnconfirmed, ResultCode.ObjectiveEventStepUnsupported, ResultCode.ObjectiveLayerUnknown, ResultCode.ObjectivePhaseIssued, ResultCode.ObjectivePhaseUnknown, ResultCode.ObjectiveReactorTargetAmbiguous, ResultCode.ObjectiveReactorWaveOutOfRange, ResultCode.ObjectiveReactorWaveTableUnavailable, ResultCode.ObjectiveReactorWaveUnconfirmed, ResultCode.ObjectiveTargetShapeUnsupported, ResultCode.ObjectiveTargetUnsupported, ResultCode.ObjectiveUnavailable, ResultCode.ObjectiveUnknownTarget, ResultCode.ObjectiveWaveState, ResultCode.ObjectiveWinConditionIssued }),
        new(ActionMapObjectiveProgress.Id, "forge.module.gtfo.map", "action", ControlOp.None, "host", new[] { "objective.progress" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.NativeCommitException, ResultCode.ObjectiveLayerUnknown, ResultCode.ObjectiveProgressIssued, ResultCode.ObjectiveStepsInvalid, ResultCode.ObjectiveTargetUnsupported, ResultCode.ObjectiveUnavailable }),
        new(ActionMapObjectiveState.Id, "forge.module.gtfo.map", "action", ControlOp.None, "host", new[] { "objective.state" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.ObjectiveDiscoverIssued, ResultCode.ObjectiveExitWaveIssued, ResultCode.ObjectiveExtraTimeIssued, ResultCode.ObjectiveExtraTimeUnsupported, ResultCode.ObjectiveItemIdUnsupported, ResultCode.ObjectiveItemSolvedIssued, ResultCode.ObjectiveLayerUnknown, ResultCode.ObjectiveSolveOnDeathIssued, ResultCode.ObjectiveStartIssued, ResultCode.ObjectiveStateUnknown, ResultCode.ObjectiveSubObjectiveIssued, ResultCode.ObjectiveSubObjectiveUnknown, ResultCode.ObjectiveSubObjectiveUnsupported, ResultCode.ObjectiveTargetShapeUnsupported, ResultCode.ObjectiveTargetUnsupported, ResultCode.ObjectiveUnavailable, ResultCode.ObjectiveUnknownTarget }),
        new(ActionMapObjectiveTimer.Id, "forge.module.gtfo.map", "action", ControlOp.None, "host", new[] { "objective.timer" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.MapSessionUnavailable, ResultCode.NativeCommitException, ResultCode.ObjectiveTargetUnsupported, ResultCode.ObjectiveTimerIssued, ResultCode.ObjectiveTimerOperationUnknown, ResultCode.ObjectiveTimerSecondsInvalid }),
        new(ActionMapPowerState.Id, "forge.module.gtfo.map", "action", ControlOp.None, "host", new[] { "power.state" }, new[] { ResultCode.AlreadyInState, ResultCode.AuthorityOrPhase, ResultCode.NativeCommitException, ResultCode.PowerCut, ResultCode.PowerEnabledRequired, ResultCode.PowerEnvironmentUnavailable, ResultCode.PowerRestored, ResultCode.PowerTargetUnsupported, ResultCode.PowerZoneMissing, ResultCode.ReadbackUnconfirmed, ResultCode.TooManyTargets }),
        new(ActionMapReactorVerify.Id, "forge.module.gtfo.map", "action", ControlOp.None, "host", new[] { "objective.state" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.ObjectiveLayerUnknown, ResultCode.ObjectiveReactorNotWaiting, ResultCode.ObjectiveReactorTargetAmbiguous, ResultCode.ObjectiveReactorVerifyUnconfirmed, ResultCode.ObjectiveTargetShapeUnsupported, ResultCode.ObjectiveTargetUnsupported, ResultCode.ObjectiveUnavailable, ResultCode.ObjectiveUnknownTarget }),
        new(ActionMapScanState.Id, "forge.module.gtfo.map", "action", ControlOp.None, "host", new[] { "scan.control" }, new[] { ResultCode.AlarmAlreadyActive, ResultCode.AlarmAlreadySolved, ResultCode.AlarmAmbiguous, ResultCode.AlarmNoCores, ResultCode.AlarmNotFound, ResultCode.AlarmResourceNotChainedPuzzle, ResultCode.AlarmUnavailable, ResultCode.AuthorityOrPhase, ResultCode.ChainedPuzzleManagerUnavailable, ResultCode.NativeCommitException, ResultCode.ReadbackUnconfirmed, ResultCode.ResourceIdEmpty, ResultCode.ScanCompleted, ResultCode.ScanOperationUnknown, ResultCode.ScanReset, ResultCode.ScanResourceMissing, ResultCode.ScanStarted }),
        new(ActionMapSetModelPosition.Id, "forge.module.gtfo.map", "action", ControlOp.None, "host", new[] { "map.placed_model.position" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.ModelPositionUpdated, ResultCode.ModelTransformAxisRequired, ResultCode.ModelTransformCommitFailed, ResultCode.ModelTransformDurationInvalid, ResultCode.ModelTransformModeInvalid, ResultCode.ModelTransformTargetMissing, ResultCode.ModelTransformValueInvalid, ResultCode.TooManyTargets, ResultCode.TransitionRestarted, ResultCode.TransitionStarted, ResultCode.UnsupportedRecipient }),
        new(ActionMapSetModelRotation.Id, "forge.module.gtfo.map", "action", ControlOp.None, "host", new[] { "map.placed_model.rotation" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.ModelRotationUpdated, ResultCode.ModelTransformAxisRequired, ResultCode.ModelTransformCommitFailed, ResultCode.ModelTransformDurationInvalid, ResultCode.ModelTransformModeInvalid, ResultCode.ModelTransformTargetMissing, ResultCode.ModelTransformValueInvalid, ResultCode.TooManyTargets, ResultCode.TransitionRestarted, ResultCode.TransitionStarted, ResultCode.UnsupportedRecipient }),
        new(ActionMapSetModelScale.Id, "forge.module.gtfo.map", "action", ControlOp.None, "host", new[] { "map.placed_model.scale" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.ModelScaleUpdated, ResultCode.ModelTransformAxisRequired, ResultCode.ModelTransformCommitFailed, ResultCode.ModelTransformDurationInvalid, ResultCode.ModelTransformModeInvalid, ResultCode.ModelTransformTargetMissing, ResultCode.ModelTransformValueInvalid, ResultCode.TooManyTargets, ResultCode.TransitionRestarted, ResultCode.TransitionStarted, ResultCode.UnsupportedRecipient }),
        new(ActionMapTerminalCommand.Id, "forge.module.gtfo.map", "action", ControlOp.None, "host", new[] { "terminal.command" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.NativeCommitException, ResultCode.TerminalCommandEmpty, ResultCode.TerminalCommandNotAllowed, ResultCode.TerminalCommandSent, ResultCode.TerminalCommandUnknown, ResultCode.TerminalIdentityMismatch, ResultCode.TerminalInterpreterUnavailable, ResultCode.TerminalManagerUnavailable, ResultCode.TerminalUnavailable, ResultCode.TooManyTargets, ResultCode.UnsupportedRecipient }),
        new(ActionMapTerminalContent.Id, "forge.module.gtfo.map", "action", ControlOp.None, "host", new[] { "terminal.content" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.MapRuntimeHostMissing, ResultCode.NativeCommitException, ResultCode.PlayerTextLanguageMissing, ResultCode.PlayerTextLanguageUnavailable, ResultCode.TerminalContentCommandAbsent, ResultCode.TerminalContentCommandAddedRecorded, ResultCode.TerminalContentCommandAlreadyHidden, ResultCode.TerminalContentCommandAlreadyShown, ResultCode.TerminalContentCommandConflict, ResultCode.TerminalContentCommandHidden, ResultCode.TerminalContentCommandNameInvalid, ResultCode.TerminalContentCommandPresentRecorded, ResultCode.TerminalContentCommandRemoved, ResultCode.TerminalContentCommandShown, ResultCode.TerminalContentKindUnknown, ResultCode.TerminalContentLogAbsentRecorded, ResultCode.TerminalContentLogAddedRecorded, ResultCode.TerminalContentLogBodyRequired, ResultCode.TerminalContentLogConflict, ResultCode.TerminalContentLogHiddenRecorded, ResultCode.TerminalContentLogPresentRecorded, ResultCode.TerminalContentLogRemovedRecorded, ResultCode.TerminalContentLogShownRecorded, ResultCode.TerminalContentLogTableUnavailable, ResultCode.TerminalContentNameRequired, ResultCode.TerminalContentNumberRequired, ResultCode.TerminalContentOperationUnknown, ResultCode.TerminalContentRuleUnknown, ResultCode.TerminalContentVisibilityUnconfirmed, ResultCode.TerminalContentWriteUnconfirmed, ResultCode.TerminalIdentityMismatch, ResultCode.TerminalInterpreterUnavailable, ResultCode.TerminalLedgerFull, ResultCode.TerminalLedgerUnavailable, ResultCode.TerminalUnavailable, ResultCode.TextResourceMissing, ResultCode.TooManyTargets, ResultCode.UnsupportedRecipient }),
        new(ActionMapTerminalOutput.Id, "forge.module.gtfo.map", "action", ControlOp.None, "host", new[] { "terminal.output" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.MapRuntimeHostMissing, ResultCode.NativeCommitException, ResultCode.PlayerTextLanguageMissing, ResultCode.PlayerTextLanguageUnavailable, ResultCode.TerminalIdentityMismatch, ResultCode.TerminalLedgerFull, ResultCode.TerminalLedgerUnavailable, ResultCode.TerminalLinePrintedRecorded, ResultCode.TerminalSeverityUnknown, ResultCode.TerminalTextEmpty, ResultCode.TerminalUnavailable, ResultCode.TextResourceMissing, ResultCode.TooManyTargets, ResultCode.UnsupportedRecipient }),
        new(ActionMapTimedRoundTime.Id, "forge.module.gtfo.map", "action", ControlOp.None, "host", new[] { "objective.timer" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.ObjectiveLayerUnknown, ResultCode.ObjectiveTargetUnsupported, ResultCode.ObjectiveTimedRoundNotRunning }),
        new(ActionMapTriggerZoneMovement.Id, "forge.module.gtfo.map", "action", ControlOp.None, "host", Array.Empty<string>(), new[] { ResultCode.AuthorityOrPhase, ResultCode.Completed, ResultCode.NativeCommitException, ResultCode.TooManyTargets, ResultCode.TriggerZoneInput, ResultCode.TriggerZoneMissing, ResultCode.TriggerZoneRouteMissing }),
        new(ActionMapTriggerZoneResize.Id, "forge.module.gtfo.map", "action", ControlOp.None, "host", Array.Empty<string>(), new[] { ResultCode.AuthorityOrPhase, ResultCode.Completed, ResultCode.NativeCommitException, ResultCode.TooManyTargets, ResultCode.TriggerZoneInput, ResultCode.TriggerZoneMissing }),
        new(ActionMapTriggerZoneState.Id, "forge.module.gtfo.map", "action", ControlOp.None, "host", Array.Empty<string>(), new[] { ResultCode.AuthorityOrPhase, ResultCode.Completed, ResultCode.NativeCommitException, ResultCode.TooManyTargets, ResultCode.TriggerZoneInput, ResultCode.TriggerZoneMissing }),
        new(ActionMapWaveStart.Id, "forge.module.gtfo.map", "action", ControlOp.None, "host", new[] { "wave.control" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.HandleUnavailable, ResultCode.NativeCommitException, ResultCode.ResourceUnavailable, ResultCode.StaleHandle, ResultCode.WaveCourseNodeUnavailable, ResultCode.WaveHostAmbiguous, ResultCode.WaveHostCompleted, ResultCode.WaveHostReferenceUnavailable, ResultCode.WaveMastermindUnavailable, ResultCode.WaveMemberRefused, ResultCode.WaveRejectedByMastermind, ResultCode.WaveRequestUnavailable, ResultCode.WaveResourceMissing, ResultCode.WaveResourceNotWave, ResultCode.WaveStartAlreadyStarted, ResultCode.WaveStartNotObserved, ResultCode.WaveStarted }),
        new(ActionMapWaveStop.Id, "forge.module.gtfo.map", "action", ControlOp.None, "host", new[] { "wave.control" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.NativeCommitException, ResultCode.StaleHandle, ResultCode.WaveHandleMissing, ResultCode.WaveStopNotObserved, ResultCode.WaveStopped }),
        new(ActionMapWorldEventCondition.Id, "forge.module.gtfo.map", "action", ControlOp.None, "host", new[] { "objective.condition" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.NativeCommitException, ResultCode.WorldEventConditionInvalid, ResultCode.WorldEventConditionTargetInvalid, ResultCode.WorldEventConditionUnavailable, ResultCode.WorldEventConditionUnconfirmed, ResultCode.WorldEventSolvedInvalid }),
        new(ActionPlayerActionLock.Id, "forge.module.gtfo.player", "action", ControlOp.None, "host", new[] { "player.input" }, new[] { ResultCode.ActionLockActionsRequired, ResultCode.ActionLockActionsUnknown, ResultCode.ActionLockDurationInvalid, ResultCode.ActionLockRequested, ResultCode.ActionLockSlotUnavailable, ResultCode.ActionLockUnavailable, ResultCode.AuthorityOrPhase, ResultCode.HandleBudget, ResultCode.NativeCommitException, ResultCode.ReceiverChangedDuringCommit, ResultCode.TooManyTargets, ResultCode.UnsupportedRecipient }),
        new(ActionPlayerDimension.Id, "forge.module.gtfo.map", "action", ControlOp.None, "host", new[] { "player.dimension" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.DimensionClearIssued, ResultCode.DimensionFlashIssued, ResultCode.DimensionIndexInvalid, ResultCode.DimensionModeUnknown, ResultCode.DimensionPlayerInvalid, ResultCode.DimensionTeamRequired, ResultCode.MapSessionUnavailable, ResultCode.NativeCommitException, ResultCode.TooManyTargets, ResultCode.UnsupportedRecipient }),
        new(ActionPlayerDown.Id, "forge.module.gtfo.player", "action", ControlOp.None, "host", new[] { "gtfo.player.health.write" }, new[] { ResultCode.AlreadyDown, ResultCode.AuthorityOrPhase, ResultCode.DownNotObserved, ResultCode.HealthReceiverOwnerMismatch, ResultCode.InvalidHealthState, ResultCode.MissingHealthReceiver, ResultCode.NativeCommitException, ResultCode.NotAlive, ResultCode.ReceiverChangedDuringCommit, ResultCode.RevivePolicyUnsupported, ResultCode.TooManyTargets, ResultCode.UnsupportedRecipient }),
        new(ActionPlayerInfectionChange.Id, "forge.module.gtfo.player", "action", ControlOp.None, "host", new[] { "infection.modify" }, new[] { ResultCode.AmountOutOfRange, ResultCode.AuthorityOrPhase, ResultCode.CapOutOfRange, ResultCode.InfectionReceiverOwnerMismatch, ResultCode.MissingInfectionReceiver, ResultCode.NativeCommitException, ResultCode.NotAlive, ResultCode.OperationUnsupported, ResultCode.ReadbackException, ResultCode.ReceiverChangedDuringCommit, ResultCode.StateChangedBeforeCommit, ResultCode.TooManyTargets, ResultCode.UnexpectedInfectionReadback, ResultCode.UnsupportedRecipient }),
        new(ActionPlayerSetTextLanguage.Id, "forge.module.gtfo.player", "action", ControlOp.None, "presentation", new[] { "player.text_language" }, new[] { ResultCode.NativeCommitException, ResultCode.ReadbackException, ResultCode.RecipientNotLocal, ResultCode.TextLanguageChanged, ResultCode.TextLanguageInvalid, ResultCode.TextLanguageReadbackMismatch, ResultCode.TextLanguageUnavailable, ResultCode.TooManyTargets, ResultCode.UnsupportedRecipient }),
        new(ActionPlayerStaminaChange.Id, "forge.module.gtfo.player", "action", ControlOp.None, "owner", new[] { "stamina.modify" }, new[] { ResultCode.AmountOutOfRange, ResultCode.AuthorityOrPhase, ResultCode.InvalidCap, ResultCode.NativeCommitException, ResultCode.OperationUnsupported, ResultCode.OwnerNotAddressed, ResultCode.StaminaChanged, ResultCode.StaminaCombatCostRequiresSpend, ResultCode.UnsupportedRecipient }),
        new(ActionPlayerTeleport.Id, "forge.module.gtfo.player", "action", ControlOp.None, "owner", new[] { "player.teleport" }, new[] { ResultCode.AreaFieldUnloaded, ResultCode.AreaLandingUnavailable, ResultCode.AreaReferenceInvalid, ResultCode.AuthorityOrPhase, ResultCode.DestinationInvalid, ResultCode.DestinationOutsideArea, ResultCode.DestinationUnavailable, ResultCode.DimensionOutOfRange, ResultCode.NativeCommitException, ResultCode.NotAlive, ResultCode.OwnerNotAddressed, ResultCode.ReadbackException, ResultCode.ReceiverChangedDuringCommit, ResultCode.RotationMissing, ResultCode.TooManyTargets, ResultCode.UnsupportedRecipient, ResultCode.WarpNotObserved, ResultCode.WarpStateRefused }),
        new(ActionPlayerVoice.Id, "forge.module.gtfo.map", "action", ControlOp.None, "host", new[] { "presentation.voice" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.NativeCommitException, ResultCode.PlayerSpeakerUnsupported, ResultCode.ReadbackUnconfirmed, ResultCode.TooManyTargets, ResultCode.UnsupportedRecipient, ResultCode.VoiceIdRequired }),
        new(ActionPresentationAnimationTrigger.Id, "forge.module.gtfo.map", "action", ControlOp.None, "host", new[] { "presentation.animation" }, new[] { ResultCode.AlreadyInState, ResultCode.AnimationQueryBudget, ResultCode.AnimationReset, ResultCode.AnimationTriggered, ResultCode.AuthorityOrPhase, ResultCode.EnvironmentTargetUnsupported, ResultCode.LevelEventUnavailable, ResultCode.NativeCommitException, ResultCode.ReadbackUnconfirmed, ResultCode.TooManyTargets, ResultCode.WorldEventObjectFilterRequired, ResultCode.WorldEventObjectFilterTooLong }),
        new(ActionPresentationAudioPlay.Id, "forge.module.presentation", "action", ControlOp.None, "presentation", new[] { "presentation.audio" }, new[] { ResultCode.AudioClipFilterUnsupported, ResultCode.AudioEngineUnavailable, ResultCode.AudioFollowConflict, ResultCode.AudioFollowUnavailable, ResultCode.AudioPostFailed, ResultCode.AudioSoundConflict, ResultCode.AudioSoundInvalid, ResultCode.AudioSoundNotLoaded, ResultCode.AudioSourceInvalid, ResultCode.LevelEventPresented, ResultCode.LevelEventUnavailable, ResultCode.MapRuntimeHostMissing, ResultCode.NativeCommitException, ResultCode.PlayerTextLanguageMissing, ResultCode.PlayerTextLanguageUnavailable, ResultCode.SoundClipPlayed, ResultCode.SoundFollowing, ResultCode.SoundIdRequired, ResultCode.SoundPlayedAtPoint, ResultCode.SoundPositionFilterConflict, ResultCode.SoundPositionInvalid, ResultCode.SoundSubtitleTooLong, ResultCode.TextResourceMissing, ResultCode.TooManyTargets, ResultCode.UnsupportedRecipient }),
        new(ActionPresentationAudioStop.Id, "forge.module.presentation", "action", ControlOp.None, "presentation", new[] { "presentation.audio" }, new[] { ResultCode.AlarmSoundAddressInvalid, ResultCode.AlarmSoundSourceConflict, ResultCode.AlarmSoundStopException, ResultCode.AlarmSoundStopSubmitted, ResultCode.AlarmSoundUnavailable, ResultCode.LevelEventPresented, ResultCode.LevelEventUnavailable, ResultCode.NativeCommitException, ResultCode.SoundIdRequired, ResultCode.TooManyTargets, ResultCode.UnsupportedRecipient }),
        new(ActionPresentationCameraShake.Id, "forge.module.gtfo.player", "action", ControlOp.None, "presentation", new[] { "presentation.camera" }, new[] { ResultCode.CameraShakeAmplitudeOutOfRange, ResultCode.CameraShakeAmplitudeRequired, ResultCode.CameraShakeDirectionInvalid, ResultCode.CameraShakeDurationRequired, ResultCode.CameraShakeFrequencyOutOfRange, ResultCode.CameraShakeIssued, ResultCode.CameraShakeOutOfRange, ResultCode.CameraShakeRadiusInvalid, ResultCode.CameraUnavailable, ResultCode.DurationOutOfRange, ResultCode.NativeCommitException, ResultCode.TooManyTargets, ResultCode.UnsupportedRecipient }),
        new(ActionPresentationDimensionEnvironment.Id, "forge.module.gtfo.map", "action", ControlOp.None, "presentation", Array.Empty<string>(), new[] { ResultCode.DimensionEntryRange, ResultCode.DimensionEntryType, ResultCode.DimensionEntryUnsupported, ResultCode.DimensionEnvironmentApplied, ResultCode.DimensionIndexInvalid, ResultCode.DimensionNotFound, ResultCode.DimensionRequired, ResultCode.NativeCommitException, ResultCode.TooManyTargets, ResultCode.UnsupportedRecipient }),
        new(ActionPresentationEffectPlay.Id, "forge.module.presentation", "action", ControlOp.None, "presentation", new[] { "presentation.effect" }, new[] { ResultCode.EffectDirectionInvalid, ResultCode.EffectDirectionRequired, ResultCode.EffectEndInvalid, ResultCode.EffectEndRequired, ResultCode.EffectEndUnsupported, ResultCode.EffectHeldBudget, ResultCode.EffectPlayed, ResultCode.EffectPositionRequired, ResultCode.EffectPresetRequired, ResultCode.EffectSizeInvalid, ResultCode.EffectSizeUnsupported, ResultCode.LevelEventUnavailable, ResultCode.NativeCommitException, ResultCode.TooManyTargets, ResultCode.UnsupportedRecipient }),
        new(ActionPresentationFog.Id, "forge.module.gtfo.map", "action", ControlOp.None, "host", new[] { "presentation.fog" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.EnvironmentTargetUnsupported, ResultCode.FogPresetRequired, ResultCode.FogTransitionIssued, ResultCode.LevelEventUnavailable, ResultCode.LightTransitionInvalid, ResultCode.NativeCommitException, ResultCode.ReadbackUnconfirmed, ResultCode.TooManyTargets }),
        new(ActionPresentationFogCycle.Id, "forge.module.gtfo.map", "action", ControlOp.None, "host", new[] { "presentation.fog" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.EnvironmentTargetUnsupported, ResultCode.FogCycleModeUnsupported, ResultCode.FogCycleNativePending, ResultCode.FogCycleSlotRequired, ResultCode.FogPresetRequired, ResultCode.LevelEventIssued, ResultCode.LevelEventUnavailable, ResultCode.LightTransitionInvalid, ResultCode.NativeCommitException, ResultCode.ReadbackUnconfirmed, ResultCode.TooManyTargets }),
        new(ActionPresentationFogRepeller.Id, "forge.module.gtfo.map", "action", ControlOp.None, "host", new[] { "presentation.fog" }, new[] { ResultCode.AlreadyInState, ResultCode.AuthorityOrPhase, ResultCode.FogRepellerEnabledRequired, ResultCode.FogRepellerStarted, ResultCode.FogRepellerStateNotReached, ResultCode.FogRepellerStopped, ResultCode.FogRepellerTargetMissing, ResultCode.FogRepellerTargetUnsupported, ResultCode.NativeCommitException, ResultCode.TooManyTargets, ResultCode.UnsupportedRecipient }),
        new(ActionPresentationHudMarker.Id, "forge.module.gtfo.map", "action", ControlOp.None, "presentation", new[] { "presentation.marker" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.HudMarkerNotAddressed, ResultCode.MapRuntimeHostMissing, ResultCode.MarkerDurationInvalid, ResultCode.MarkerEnabledRequired, ResultCode.MarkerHidden, ResultCode.MarkerInstanceFilterUnsupported, ResultCode.MarkerLayerUnavailable, ResultCode.MarkerObjectUnavailable, ResultCode.MarkerPlacementRefused, ResultCode.MarkerPointScopeRequired, ResultCode.MarkerPositionInvalid, ResultCode.MarkerQueryBudget, ResultCode.MarkerShown, ResultCode.MarkerStyleInvalid, ResultCode.MarkerStyleStateUnavailable, ResultCode.MarkerTargetRequired, ResultCode.MarkerTargetUnavailable, ResultCode.MarkerTextMustBeSingleLine, ResultCode.MarkerTextUnavailable, ResultCode.PlayerTextLanguageMissing, ResultCode.PlayerTextLanguageUnavailable, ResultCode.TooManyTargets, ResultCode.UnsupportedRecipient, ResultCode.WorldEventObjectFilterRequired, ResultCode.WorldEventObjectFilterTooLong }),
        new(ActionPresentationHudMessage.Id, "forge.module.presentation", "action", ControlOp.None, "presentation", new[] { "presentation.hud" }, new[] { ResultCode.HudColorInvalid, ResultCode.HudTextSizeInvalid, ResultCode.IntelTextRequired, ResultCode.LevelEventPresented, ResultCode.LevelEventUnavailable, ResultCode.NativeCommitException, ResultCode.PlayerTextLanguageMissing, ResultCode.PlayerTextLanguageUnavailable, ResultCode.SoundSubtitleTooLong, ResultCode.TextResourceMissing, ResultCode.TooManyTargets, ResultCode.UnsupportedRecipient }),
        new(ActionPresentationHudValue.Id, "forge.module.presentation", "action", ControlOp.None, "presentation", new[] { "presentation.hud" }, new[] { ResultCode.HudAudienceNotAddressed, ResultCode.HudAudienceUnsupported, ResultCode.HudColorInvalid, ResultCode.HudColorUnsupported, ResultCode.HudFormUnsupported, ResultCode.HudLabelTooLong, ResultCode.HudLayerUnavailable, ResultCode.HudPlacementBusy, ResultCode.HudPlacementUnsupported, ResultCode.HudSelfOverheadUnsupported, ResultCode.HudValuePresented, ResultCode.HudValueRequired, ResultCode.HudVisibleRequired, ResultCode.HudWriteException, ResultCode.PlayerTextLanguageMissing, ResultCode.PlayerTextLanguageUnavailable, ResultCode.TeammateOverheadMissing, ResultCode.TeammateOverheadUnavailable, ResultCode.TextResourceMissing, ResultCode.TooManyTargets, ResultCode.UnsupportedRecipient }),
        new(ActionPresentationInteractionText.Id, "forge.module.gtfo.map", "action", ControlOp.None, "presentation", new[] { "presentation.interaction_text" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.InteractionTextApplied, ResultCode.InteractionTextCleared, ResultCode.InteractionTextMissingText, ResultCode.InteractionTextModeUnknown, ResultCode.InteractionTextRefreshInvalid, ResultCode.InteractionTextStyleUnknown, ResultCode.InteractionTextTooLong, ResultCode.NativeCommitException, ResultCode.TextResourceMissing, ResultCode.TooManyTargets, ResultCode.UnsupportedRecipient }),
        new(ActionPresentationLightColor.Id, "forge.module.gtfo.map", "action", ControlOp.None, "host", new[] { "presentation.light" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.EnvironmentTargetUnsupported, ResultCode.EnvironmentZoneMissing, ResultCode.GlobalLightLevelUnavailable, ResultCode.GlobalLightScheduled, ResultCode.GlobalLightUnavailable, ResultCode.GlobalLightZoneUnavailable, ResultCode.LevelEventUnavailable, ResultCode.LightBrightnessInvalid, ResultCode.LightCategoryUnsupported, ResultCode.LightColorInvalid, ResultCode.LightColorLedgerFull, ResultCode.LightColorLedgerUnavailable, ResultCode.LightColorNoLights, ResultCode.LightColorRequired, ResultCode.LightColorScheduled, ResultCode.LightTransitionInvalid, ResultCode.LightingScopeUnsupported, ResultCode.NativeCommitException, ResultCode.TooManyTargets }),
        new(ActionPresentationLighting.Id, "forge.module.gtfo.map", "action", ControlOp.None, "host", new[] { "presentation.light" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.EnvironmentCountInvalid, ResultCode.EnvironmentPositionInvalid, ResultCode.EnvironmentTargetUnsupported, ResultCode.LevelEventIssued, ResultCode.LevelEventUnavailable, ResultCode.LightingExpeditionArgumentUnsupported, ResultCode.LightingModeUnsupported, ResultCode.LightingNativePending, ResultCode.LightingScopeUnsupported, ResultCode.NativeCommitException, ResultCode.ReadbackUnconfirmed, ResultCode.TooManyTargets }),
        new(ActionPresentationModelText.Id, "forge.module.gtfo.map", "action", ControlOp.None, "presentation", new[] { "presentation.model_text" }, new[] { ResultCode.ModelTextLanguageInvalid, ResultCode.ModelTextMissing, ResultCode.ModelTextModelKind, ResultCode.ModelTextModelStale, ResultCode.ModelTextReadbackMismatch, ResultCode.ModelTextReadbackUnavailable, ResultCode.NativeCommitException, ResultCode.RecipientNotLocal, ResultCode.TooManyTargets, ResultCode.UnsupportedRecipient }),
        new(ActionPresentationObjectiveList.Id, "forge.module.gtfo.map", "action", ControlOp.None, "host", new[] { "objective.text" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.MapRuntimeHostMissing, ResultCode.ObjectiveEntryInvalid, ResultCode.ObjectiveLayerScopeRequired, ResultCode.ObjectiveLayerUnknown, ResultCode.ObjectiveLevelUnavailable, ResultCode.ObjectivePriorityInvalid, ResultCode.ObjectiveTargetUnsupported, ResultCode.ObjectiveTextNativeUnavailable, ResultCode.ObjectiveTextPairInvalid, ResultCode.ObjectiveTextRequired, ResultCode.ObjectiveWorldStale, ResultCode.PlayerTextLanguageMissing, ResultCode.PlayerTextLanguageUnavailable, ResultCode.TextResourceMissing }),
        new(ActionPresentationObjectiveMain.Id, "forge.module.gtfo.map", "action", ControlOp.None, "host", new[] { "objective.text" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.MapRuntimeHostMissing, ResultCode.ObjectiveLayerUnknown, ResultCode.ObjectiveLevelUnavailable, ResultCode.ObjectiveTargetUnsupported, ResultCode.ObjectiveTextNativeUnavailable, ResultCode.ObjectiveTextPairInvalid, ResultCode.ObjectiveTextRequired, ResultCode.ObjectiveWorldStale, ResultCode.PlayerTextLanguageMissing, ResultCode.PlayerTextLanguageUnavailable, ResultCode.TextResourceMissing }),
        new(ActionPresentationPointLight.Id, "forge.module.presentation", "action", ControlOp.None, "presentation", new[] { "presentation.effect" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.NativeCommitException, ResultCode.PointLightInvalidInput, ResultCode.PointLightPlayed, ResultCode.PointLightPoolFull, ResultCode.TooManyTargets, ResultCode.UnsupportedRecipient }),
        new(ActionPresentationScreenLiquid.Id, "forge.module.gtfo.player", "action", ControlOp.None, "presentation", new[] { "presentation.screen" }, new[] { ResultCode.NativeCommitException, ResultCode.ScreenLiquidApplied, ResultCode.ScreenLiquidNotApplied, ResultCode.ScreenLiquidPresetRequired, ResultCode.ScreenLiquidPresetUnknown, ResultCode.ScreenLiquidViewerUnsupported, ResultCode.TooManyTargets, ResultCode.UnsupportedRecipient }),
        new(ActionPresentationSuccessScreen.Id, "forge.module.gtfo.map", "action", ControlOp.None, "presentation", new[] { "presentation.screen" }, new[] { ResultCode.MapRuntimeHostMissing, ResultCode.NativeCommitException, ResultCode.PlayerTextLanguageMissing, ResultCode.PlayerTextLanguageUnavailable, ResultCode.SuccessScreenEmpty, ResultCode.SuccessScreenMusicInvalid, ResultCode.SuccessScreenUnavailable, ResultCode.SuccessScreenViewerRemote, ResultCode.SuccessScreenWritten, ResultCode.TextResourceMissing, ResultCode.TooManyTargets, ResultCode.UnsupportedRecipient }),
        new(ActionPresentationTextStyle.Id, "forge.module.gtfo.map", "action", ControlOp.None, "presentation", new[] { "presentation.text_style" }, new[] { ResultCode.ModelTextMissing, ResultCode.ModelTextModelStale, ResultCode.ModelTextReadbackMismatch, ResultCode.ModelTextReadbackUnavailable, ResultCode.NativeCommitException, ResultCode.RecipientNotLocal, ResultCode.TextStyleEmpty, ResultCode.TextStyleInvalid, ResultCode.TextStyleNotShown, ResultCode.TooManyTargets, ResultCode.UnsupportedRecipient }),
        new(ActionPresentationWorldLabel.Id, "forge.module.gtfo.map", "action", ControlOp.None, "presentation", new[] { "presentation.marker" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.MapRuntimeHostMissing, ResultCode.MarkerBackgroundInvalid, ResultCode.MarkerBackgroundShaderUnavailable, ResultCode.MarkerCameraUnavailable, ResultCode.MarkerColorInvalid, ResultCode.MarkerContentRequired, ResultCode.MarkerEnabledRequired, ResultCode.MarkerFacingInvalid, ResultCode.MarkerHidden, ResultCode.MarkerIconShaderUnavailable, ResultCode.MarkerIconUnavailable, ResultCode.MarkerPlacementRefused, ResultCode.MarkerPointScopeRequired, ResultCode.MarkerPositionInvalid, ResultCode.MarkerRotationInvalid, ResultCode.MarkerShown, ResultCode.MarkerSizeInvalid, ResultCode.MarkerStyleInvalid, ResultCode.MarkerTargetRequired, ResultCode.MarkerTargetUnavailable, ResultCode.MarkerTextInvalid, ResultCode.MarkerTextUnavailable, ResultCode.PlayerTextLanguageMissing, ResultCode.PlayerTextLanguageUnavailable, ResultCode.TooManyTargets, ResultCode.UnsupportedRecipient, ResultCode.WorldLabelNotAddressed }),
        new(ActionSessionCheckpointSave.Id, "forge.module.gtfo.map", "action", ControlOp.None, "host", Array.Empty<string>(), new[] { ResultCode.AuthorityOrPhase, ResultCode.CheckpointAnchorInvalid, ResultCode.CheckpointParticipantsRequired, ResultCode.CheckpointReloading, ResultCode.CheckpointStoreIssued, ResultCode.CheckpointStoreNotObserved, ResultCode.CheckpointUnavailable, ResultCode.NativeCommitException, ResultCode.TooManyTargets, ResultCode.UnsupportedRecipient }),
        new(ActionSessionFailRule.Id, "forge.module.gtfo.map", "action", ControlOp.None, "host", new[] { "session.fail" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.FailRuleEnabledRequired, ResultCode.FailRulePolicyUnknown, ResultCode.FailRuleSet, ResultCode.FailRuleSubjectMissing, ResultCode.FailRuleUnavailable, ResultCode.TooManyTargets, ResultCode.UnsupportedRecipient }),
        new(ActionWeaponAmmoAdd.Id, "forge.module.gtfo.weapon", "action", ControlOp.None, "owner", new[] { "ammo.pool" }, new[] { ResultCode.AmmoChangeUnobserved, ResultCode.AmmoPolicyUnknown, ResultCode.AmmoPoolEmpty, ResultCode.AmmoPoolHasNoGift, ResultCode.AmmoPoolInsufficient, ResultCode.AmmoPoolOverflow, ResultCode.AmmoPoolUnavailable, ResultCode.AmmoReadbackException, ResultCode.AmmoRecipientUnknown, ResultCode.AmmoTypeUnknown, ResultCode.AmmoUnitUnknown, ResultCode.AmountOutOfRange, ResultCode.AuthorityOrPhase, ResultCode.NativeCommitException }),
        new(ActionWeaponAutoFire.Id, "forge.module.gtfo.weapon.holder", "action", ControlOp.None, "owner", new[] { "weapon.clip" }, new[] { ResultCode.FireHolderChanged, ResultCode.FireInputUnavailable, ResultCode.FireLifetimeEnded, ResultCode.FireNativeUpdateThrew, ResultCode.FireRefused, ResultCode.FireRefusedBusy, ResultCode.FireRefusedCooldown, ResultCode.FireRefusedEmpty, ResultCode.FireRefusedReload, ResultCode.FireRequestActive, ResultCode.FireRequestPending, ResultCode.HolderSessionEnded, ResultCode.OwnerNotAddressed, ResultCode.ReadbackUnconfirmed }),
        new(ActionWeaponClipSet.Id, "forge.module.gtfo.weapon.holder", "action", ControlOp.None, "owner", new[] { "weapon.clip" }, new[] { ResultCode.ClipOverCapacity, ResultCode.ClipPolicyUnsupported, ResultCode.ClipReadback, ResultCode.ClipReadbackPartial, ResultCode.ClipReserveEmpty, ResultCode.ClipReserveReadback, ResultCode.ClipSyncFailed, ResultCode.NativeCommitException, ResultCode.OwnerNotAddressed }),
        new(ActionWeaponDebugSwitch.Id, "forge.module.gtfo.weapon", "action", ControlOp.None, "host", new[] { "weapon.debug" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.DebugSwitchReadFailed, ResultCode.DebugSwitchReadback, ResultCode.DebugSwitchWriteFailed, ResultCode.MissingField, ResultCode.SwitchUnsupported, ResultCode.TooManyTargets, ResultCode.WeaponDebugSourceUnavailable }),
        new(ActionWeaponFireRate.Id, "forge.module.gtfo.weapon", "action", ControlOp.None, "host", new[] { "weapon.fire_rate" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.InputUnsupported, ResultCode.ModuleUnregistered, ResultCode.OverrideApplied, ResultCode.OverrideBlockMissing, ResultCode.OverrideBudget, ResultCode.OverrideFieldUnknown, ResultCode.OverrideRestoreUnconfirmed, ResultCode.OverrideWriteFailed, ResultCode.OverrideWriteRolledBack, ResultCode.OverrideWriteUnconfirmed, ResultCode.OwnerUnsupportedReceiver, ResultCode.WeaponModeUnsupported, ResultCode.WeaponRateBaseUndefined, ResultCode.WeaponRateUnrepresentable }),
        new(ActionWeaponProperty.Id, "forge.module.gtfo.weapon", "action", ControlOp.None, "host", new[] { "weapon.property" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.InputUnsupported, ResultCode.ModuleUnregistered, ResultCode.OverrideApplied, ResultCode.OverrideBlockMissing, ResultCode.OverrideBudget, ResultCode.OverrideFieldUnknown, ResultCode.OverrideRestoreUnconfirmed, ResultCode.OverrideWriteFailed, ResultCode.OverrideWriteRolledBack, ResultCode.OverrideWriteUnconfirmed, ResultCode.OwnerUnsupportedReceiver, ResultCode.WeaponModeUnsupported, ResultCode.WeaponRateBaseUndefined, ResultCode.WeaponRateUnrepresentable }),
        new(ActionWeaponPropertyProfile.Id, "forge.module.gtfo.weapon", "action", ControlOp.None, "host", new[] { "weapon.profile" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.HandleBudget, ResultCode.InputUnsupported, ResultCode.MissingField, ResultCode.OverrideBlockMissing, ResultCode.OverrideBudget, ResultCode.OverrideRestoreUnconfirmed, ResultCode.OverrideWriteFailed, ResultCode.OverrideWriteRolledBack, ResultCode.OverrideWriteUnconfirmed, ResultCode.OwnerUnsupportedReceiver, ResultCode.ProfileApplied, ResultCode.ProfileDurationInvalid, ResultCode.ProfileResourceUnsupported, ResultCode.ProfileUnknown, ResultCode.ProfileWriteRefused, ResultCode.WeaponProfileSourceUnavailable }),
        new(ActionWeaponRecoil.Id, "forge.module.gtfo.weapon", "action", ControlOp.None, "host", new[] { "weapon.recoil" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.InputUnsupported, ResultCode.OverrideApplied, ResultCode.OverrideBlockMissing, ResultCode.OverrideBudget, ResultCode.OverrideFieldUnknown, ResultCode.OverrideRestoreUnconfirmed, ResultCode.OverrideWriteFailed, ResultCode.OverrideWriteRolledBack, ResultCode.OverrideWriteUnconfirmed, ResultCode.OwnerUnsupportedReceiver }),
        new(ActionWeaponReload.Id, "forge.module.gtfo.weapon.holder", "action", ControlOp.None, "owner", new[] { "weapon.reload" }, new[] { ResultCode.ClipPolicyUnsupported, ResultCode.NativeCommitException, ResultCode.OwnerNotAddressed, ResultCode.ReloadRefused }),
        new(ActionWeaponShotRule.Id, "forge.module.gtfo.weapon", "action", ControlOp.None, "owner", new[] { "weapon.hitscan" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.OwnerNotAddressed, ResultCode.ParameterInvalid, ResultCode.ShotRuleAimUnresolved, ResultCode.ShotRuleCapacity, ResultCode.ShotRuleDurationInvalid, ResultCode.ShotRuleWeaponNotHitscan }),
        new(ActionWeaponSpread.Id, "forge.module.gtfo.weapon", "action", ControlOp.None, "host", new[] { "weapon.spread" }, new[] { ResultCode.AuthorityOrPhase, ResultCode.InputUnsupported, ResultCode.OverrideApplied, ResultCode.OverrideBlockMissing, ResultCode.OverrideBudget, ResultCode.OverrideFieldUnknown, ResultCode.OverrideRestoreUnconfirmed, ResultCode.OverrideWriteFailed, ResultCode.OverrideWriteRolledBack, ResultCode.OverrideWriteUnconfirmed, ResultCode.OwnerUnsupportedReceiver, ResultCode.WeaponModeUnsupported }),
        new(ConditionListContains.Id, "forge.module.trigger", "condition", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(ConditionListIsEmpty.Id, "forge.module.trigger", "condition", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(ConditionPredicateAll.Id, "forge.module.trigger", "condition", ControlOp.None, "pure", Array.Empty<string>(), Array.Empty<string>()),
        new(ConditionPredicateCompare.Id, "forge.module.trigger", "condition", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(ConditionPredicatePower.Id, "forge.module.gtfo.map", "condition", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(ConditionPredicateScan.Id, "forge.module.gtfo.map", "condition", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(ControlFlowBranch.Id, "forge.contract.control", "control", ControlOp.Branch, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(ControlFlowCancel.Id, "forge.contract.control", "control", ControlOp.Cancel, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(ControlFlowDelay.Id, "forge.contract.control", "control", ControlOp.Delay, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(ControlFlowEnumSwitch.Id, "forge.contract.control", "control", ControlOp.EnumSwitch, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(ControlFlowForEach.Id, "forge.contract.control", "control", ControlOp.ForEach, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(ControlFlowGroup.Id, "forge.contract.control", "control", ControlOp.Group, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(ControlFlowOnce.Id, "forge.contract.variables", "control", ControlOp.Once, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(ControlFlowPresent.Id, "forge.contract.control", "control", ControlOp.Present, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(ControlFlowRamp.Id, "forge.contract.control", "control", ControlOp.Ramp, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(ControlFlowRepeat.Id, "forge.contract.control", "control", ControlOp.Repeat, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(ControlFlowRestart.Id, "forge.contract.control", "control", ControlOp.Restart, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(ControlFlowSequence.Id, "forge.contract.control", "control", ControlOp.Sequence, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(ControlFlowWaitEvent.Id, "forge.contract.variables", "control", ControlOp.WaitEvent, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(ControlLogRecord.Id, "forge.contract.variables", "control", ControlOp.LogRecord, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(ControlMessageEmit.Id, "forge.contract.variables", "control", ControlOp.MessageEmit, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(ModifierListCount.Id, "forge.module.trigger", "modifier", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(ModifierListElementAt.Id, "forge.module.trigger", "modifier", ControlOp.None, "pure", Array.Empty<string>(), Array.Empty<string>()),
        new(ModifierTextFragment.Id, "forge.module.trigger", "modifier", ControlOp.None, "pure", Array.Empty<string>(), Array.Empty<string>()),
        new(ModifierValueAdd.Id, "forge.module.trigger", "modifier", ControlOp.None, "pure", Array.Empty<string>(), Array.Empty<string>()),
        new(ModifierValueClamp.Id, "forge.module.trigger", "modifier", ControlOp.None, "pure", Array.Empty<string>(), Array.Empty<string>()),
        new(ModifierValueConstant.Id, "forge.module.trigger", "modifier", ControlOp.None, "pure", Array.Empty<string>(), Array.Empty<string>()),
        new(ModifierValueDirection.Id, "forge.module.trigger", "modifier", ControlOp.None, "pure", Array.Empty<string>(), Array.Empty<string>()),
        new(ModifierValueDistance.Id, "forge.module.trigger", "modifier", ControlOp.None, "pure", Array.Empty<string>(), Array.Empty<string>()),
        new(ModifierValueMapRange.Id, "forge.module.trigger", "modifier", ControlOp.None, "pure", Array.Empty<string>(), Array.Empty<string>()),
        new(ModifierValueRandomRange.Id, "forge.module.trigger", "modifier", ControlOp.None, "pure", Array.Empty<string>(), Array.Empty<string>()),
        new(ModifierValueText.Id, "forge.module.trigger", "modifier", ControlOp.None, "pure", Array.Empty<string>(), Array.Empty<string>()),
        new(QueryCombatHitContext.Id, "forge.module.gtfo.weapon", "state", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(QueryEffectActive.Id, "forge.contract.observation", "state", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(QueryEnemyGroup.Id, "forge.module.gtfo.enemy", "state", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(QueryEnemyInCombat.Id, "forge.module.gtfo.enemy", "state", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(QueryEnemyLimb.Id, "forge.module.gtfo.enemy", "state", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(QueryEnemyPhase.Id, "forge.module.gtfo.enemy", "state", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(QueryEnemySleeping.Id, "forge.module.gtfo.enemy", "state", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(QueryEnemyStationary.Id, "forge.module.gtfo.enemy", "state", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(QueryEnemyTagged.Id, "forge.module.gtfo.enemy", "state", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(QueryEnemyType.Id, "forge.module.gtfo.enemy", "state", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(QueryEnemyTypeIn.Id, "forge.module.gtfo.enemy", "state", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(QueryEnemyWakeLocked.Id, "forge.module.gtfo.enemy", "state", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(QueryEntityDimension.Id, "forge.module.gtfo.map", "state", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(QueryEntityEyePosition.Id, "forge.contract.observation", "state", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(QueryEntityHealth.Id, "forge.contract.observation", "state", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(QueryEntityKind.Id, "forge.module.trigger", "state", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(QueryEntityLifeState.Id, "forge.contract.observation", "state", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(QueryEntityOwner.Id, "forge.contract.observation", "state", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(QueryEntityPosition.Id, "forge.contract.observation", "state", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(QueryEntityZone.Id, "forge.module.trigger", "state", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(QueryEnvironmentFogAt.Id, "forge.module.gtfo.map", "state", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(QueryEnvironmentState.Id, "forge.module.gtfo.map", "state", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(QueryEquipmentAmmo.Id, "forge.module.gtfo.weapon", "state", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(QueryMapAlarmState.Id, "forge.module.gtfo.map", "state", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(QueryMapDoorState.Id, "forge.module.gtfo.map", "state", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(QueryMapExtraction.Id, "forge.module.gtfo.map", "state", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(QueryMapFogRepeller.Id, "forge.module.gtfo.map", "state", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(QueryMapInteractionState.Id, "forge.module.gtfo.map", "state", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(QueryMapItemType.Id, "forge.module.gtfo.map", "state", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(QueryMapTerminalContent.Id, "forge.module.gtfo.map", "state", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(QueryMapTriggerZoneMembers.Id, "forge.module.gtfo.map", "state", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(QueryMapWaveState.Id, "forge.module.gtfo.map", "state", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(QueryMapWorldEventCondition.Id, "forge.module.gtfo.map", "state", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(QueryObjectiveState.Id, "forge.module.gtfo.map", "state", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(QueryPlayerAim.Id, "forge.module.gtfo.player", "state", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(QueryPlayerBackpackSlot.Id, "forge.module.gtfo.player", "state", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(QueryPlayerCarriedItem.Id, "forge.module.gtfo.player", "state", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(QueryPlayerInfection.Id, "forge.module.gtfo.player", "state", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(QueryPlayerItemCount.Id, "forge.module.gtfo.weapon", "state", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(QueryPlayerMovementState.Id, "forge.module.gtfo.player", "state", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(QueryPlayerStamina.Id, "forge.module.gtfo.player", "state", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(QueryPlayerTextLanguage.Id, "forge.module.gtfo.player", "state", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(QueryPlayerTool.Id, "forge.module.gtfo.player", "state", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(QueryPlayerWieldedGear.Id, "forge.module.gtfo.player", "state", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(QueryProjectileState.Id, "forge.module.gtfo.weapon", "state", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(QueryResultRead.Id, "forge.module.trigger", "state", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(QuerySpaceForwardPositions.Id, "forge.module.gtfo.map", "state", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(QuerySpaceLineOfSight.Id, "forge.module.trigger", "state", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(QuerySpacePointInArea.Id, "forge.module.gtfo.map", "state", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(QueryWeaponGate.Id, "forge.module.gtfo.weapon", "state", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(QueryWeaponProfile.Id, "forge.module.gtfo.weapon", "state", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(SelectorTargetArea.Id, "forge.module.trigger", "selector", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(SelectorTargetChain.Id, "forge.module.trigger", "selector", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(SelectorTargetDistinct.Id, "forge.module.trigger", "selector", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(SelectorTargetEnemies.Id, "forge.module.gtfo.enemy", "selector", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(SelectorTargetEventTarget.Id, "forge.module.trigger", "selector", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(SelectorTargetFilter.Id, "forge.module.trigger", "selector", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(SelectorTargetInstigator.Id, "forge.module.trigger", "selector", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(SelectorTargetLimit.Id, "forge.module.trigger", "selector", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(SelectorTargetMapObject.Id, "forge.module.gtfo.map", "selector", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(SelectorTargetNearest.Id, "forge.module.trigger", "selector", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(SelectorTargetObjectGroup.Id, "forge.module.gtfo.map", "selector", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(SelectorTargetOwner.Id, "forge.module.trigger", "selector", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(SelectorTargetPartition.Id, "forge.module.trigger", "selector", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(SelectorTargetPlayers.Id, "forge.module.gtfo.player", "selector", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(SelectorTargetRandom.Id, "forge.module.trigger", "selector", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(SelectorTargetSelf.Id, "forge.module.trigger", "selector", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(SelectorTargetShapeOverlap.Id, "forge.module.trigger", "selector", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(SelectorTargetSort.Id, "forge.module.trigger", "selector", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(SelectorTargetSource.Id, "forge.module.trigger", "selector", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(SelectorTargetUnion.Id, "forge.module.trigger", "selector", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(SelectorTargetZone.Id, "forge.module.gtfo.map", "selector", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(SelectorTargetZoneMembers.Id, "forge.module.trigger", "selector", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerCombatAimState.Id, "forge.module.gtfo.weapon", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerCombatAmmoChanged.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerCombatBurstEnded.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerCombatBurstStarted.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerCombatDamageApplied.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerCombatDryFire.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerCombatHealthChanged.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerCombatHitCandidate.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerCombatKilled.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerCombatLimbBroken.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerCombatMeleeHit.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerCombatMeleePush.Id, "forge.module.gtfo.weapon", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerCombatReloadCompleted.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerCombatReloadStarted.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerCombatReloadTransferred.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerCombatShotCommitted.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerCombatShotResolved.Id, "forge.module.gtfo.weapon", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerCombatStaggered.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerEnemyAbilityInterrupted.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerEnemyAbilityUsed.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerEnemyAlarmRaised.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerEnemyAttackPerformed.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerEnemyAwakened.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerEnemyCombatEntered.Id, "forge.module.gtfo.enemy", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerEnemyCombatLeft.Id, "forge.module.gtfo.enemy", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerEnemyDeathStarted.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerEnemyFogReleased.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerEnemyGaveBirth.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerEnemyGlued.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerEnemyGrabbedPlayer.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerEnemyHeardNoise.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerEnemyKnockdownRecovering.Id, "forge.module.gtfo.enemy", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerEnemyKnockedDown.Id, "forge.module.gtfo.enemy", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerEnemyMeleeAttack.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerEnemyPhaseChanged.Id, "forge.module.gtfo.enemy", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerEnemyProjectileExpired.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerEnemyProjectileFired.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerEnemyProjectileHitWorld.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerEnemyReleasedPlayer.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerEnemyScoutDetection.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerEnemyScoutScream.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerEnemyScreamed.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerEnemySleeperDetecting.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerEnemySpawned.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerEnemyTagged.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerEnemyTargetAcquired.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerEnemyTargetLost.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerEnemyZoneChanged.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerEntityDespawned.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerEquipmentAmmoDepleted.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerEquipmentDeployCompleted.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerEquipmentDetonated.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerEquipmentDropped.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerEquipmentFired.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerEquipmentFlashlight.Id, "forge.module.gtfo.weapon", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerEquipmentPickedUp.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerEquipmentRecallCompleted.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerEquipmentStackChanged.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerEquipmentThrowReleased.Id, "forge.module.gtfo.weapon", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerEquipmentUseCompleted.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerEquipmentUseFailed.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerEquipmentUseStarted.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerInputEquipped.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerInputFire.Id, "forge.module.gtfo.player", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerInputHeld.Id, "forge.module.gtfo.player", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerInputKey.Id, "forge.module.gtfo.player", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerInputPing.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerInputUnequipped.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerInteractionContainerState.Id, "forge.module.gtfo.map", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerInteractionDoorBroken.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerInteractionDoorNoise.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerInteractionDoorScan.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerInteractionDoorState.Id, "forge.module.gtfo.map", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerInteractionHoldCancelled.Id, "forge.module.gtfo.map", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerInteractionHoldCompleted.Id, "forge.module.gtfo.map", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerInteractionHoldProgress.Id, "forge.module.gtfo.map", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerInteractionHoldStarted.Id, "forge.module.gtfo.map", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerInteractionItemPlaced.Id, "forge.module.gtfo.map", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerInteractionItemRemoved.Id, "forge.module.gtfo.map", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerInteractionLockBroken.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerInteractionLockState.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerInteractionTerminalCommand.Id, "forge.module.gtfo.map", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerInteractionTerminalLogRead.Id, "forge.module.gtfo.map", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerInteractionTerminalResult.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerInteractionTerminalSession.Id, "forge.module.gtfo.map", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerInteractionWorldEventInteract.Id, "forge.module.gtfo.map", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerInteractionWorldEventLookat.Id, "forge.module.gtfo.map", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerMapFogChanged.Id, "forge.module.gtfo.map", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerMapGeneratorCell.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerMapGeneratorCluster.Id, "forge.module.gtfo.map", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerMapItemPickup.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerMapPortalWarped.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerMapSpitterExploded.Id, "forge.module.gtfo.map", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerMapZoneEntered.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerMapZoneLightsChanged.Id, "forge.module.gtfo.map", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerObjectiveAlarmStarted.Id, "forge.module.gtfo.map", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerObjectiveAlarmStopped.Id, "forge.module.gtfo.map", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerObjectiveHsuSampled.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerObjectiveReactorWave.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerObjectiveRoundCompleted.Id, "forge.module.gtfo.map", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerObjectiveScanCompleted.Id, "forge.module.gtfo.map", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerObjectiveScanMembership.Id, "forge.module.gtfo.map", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerObjectiveScanStarted.Id, "forge.module.gtfo.map", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerObjectiveStateChanged.Id, "forge.module.gtfo.map", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerObjectiveTimedRoundFailed.Id, "forge.module.gtfo.map", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerObjectiveTimedRoundStarted.Id, "forge.module.gtfo.map", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerObjectiveWaveCleared.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerObjectiveWaveExhausted.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerObjectiveWaveSpawned.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerObjectiveWaveStarted.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerPlayerBackpackSlotChanged.Id, "forge.module.gtfo.player", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerPlayerCarriedItemChanged.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerPlayerDied.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerPlayerDowned.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerPlayerInfectionChanged.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerPlayerLowHealth.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerPlayerMovementStateChanged.Id, "forge.module.gtfo.player", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerPlayerRespawned.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerPlayerReviveCancelled.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerPlayerReviveStarted.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerPlayerRevived.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerPlayerSupplyUsed.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerPlayerTeleported.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerSessionCheckpointRestored.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerSessionExpeditionEnded.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerSessionExpeditionStarted.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerSessionLeft.Id, "forge.contract.trigger", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerSpatialEntered.Id, "forge.module.gtfo.map", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerSpatialExited.Id, "forge.module.gtfo.map", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerStatusEnded.Id, "forge.contract.status", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerStatusEventReceived.Id, "forge.contract.variables", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerStatusVariableChanged.Id, "forge.contract.variables", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(TriggerWeaponChargeState.Id, "forge.module.gtfo.weapon", "trigger", ControlOp.None, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(VariableStoreDeclare.Id, "forge.contract.variables", "variable", ControlOp.None, "query", Array.Empty<string>(), Array.Empty<string>()),
        new(VariableStoreRead.Id, "forge.contract.variables", "control", ControlOp.VariableStoreRead, "host", Array.Empty<string>(), Array.Empty<string>()),
        new(VariableStoreWrite.Id, "forge.contract.variables", "control", ControlOp.VariableStoreWrite, "host", Array.Empty<string>(), Array.Empty<string>())
    };

    private static ReadOnlySpan<byte> CapabilityJson(int index) => index switch
    {
        0 => """{"id":"forge.action.bot.order","owner":"forge.module.gtfo.player","kind":"action","label":"给机器人下指令","version":"1.0.0","parameters":{"description":"对指定的机器人下一条指令（跟随、前往、攻击、使用枪械、近战、救援、解锁），可设优先级；游戏拒绝时给出失败结果。","summary":"对指定的机器人下一条指令（跟随、前往、攻击、使用枪械、近战、救援、解锁），可设优先级；游戏拒绝时给出失败结果。","summaryEn":"Gives the named bots one order (follow, travel, attack, use a firearm, melee, revive, unlock), with an optional priority; reports a failure when the game refuses it.","labelEn":"Order a bot","support":"authoring-contract-only"},"graph":{"domains":["map","room","player","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"bots","type":"entity","cardinality":"many","entityKinds":["gtfo.player"]},{"id":"anchor","type":"entity","optional":true},{"id":"position","type":"vector3","unit":"m","optional":true}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.bot.order","codes":["action-forbidden-by-native-rules","already-active","anchor-missing","authority-or-phase","bot-not-a-bot","not-alive","order-requested","order-unsupported","too-many-targets"],"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.player"]},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"},{"id":"target_count","type":"integer"}]}],"parameters":[{"id":"order","type":"enum","role":"structural","required":true,"values":["follow","travel","attack","use_firearm","melee","revive","unlock"]},{"id":"priority","type":"integer","role":"structural","required":false}],"recipients":{"input":"bots","target":"entity","cardinality":"many","requires":["bot.order"],"result":"result"}}}"""u8,
        1 => """{"id":"forge.action.combat.attack_interrupt","owner":"forge.module.gtfo.enemy","kind":"action","label":"打断敌人的攻击","version":"1.0.0","parameters":{"description":"打断一次可被打断的攻击。","summary":"打断一次可被打断的攻击。","summaryEn":"Interrupts an attack that allows interruption.","labelEn":"Interrupt attack","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"enemies","type":"entity","cardinality":"many","entityKinds":["gtfo.enemy"]},{"id":"source","type":"entity","entityKinds":["gtfo.player","gtfo.enemy","gtfo.equipment"]}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.combat.attack_interrupt","codes":["attack-interrupt-forbidden","attack-state-unreadable","authority-or-phase","enemy-not-attacking","health-receiver-owner-mismatch","hitreact-gate-exception","missing-health-receiver","missing-locomotion","native-commit-exception","no-hitreact-entry","not-alive","player-directory-missing","readback-exception","receiver-changed-during-commit","unexpected-reaction-readback","unsupported-recipient"],"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.enemy"]},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"},{"id":"target_count","type":"integer"}]}],"parameters":[],"recipients":{"input":"enemies","target":"entity","cardinality":"many","requires":["attack.interrupt"],"result":"result"}}}"""u8,
        2 => """{"id":"forge.action.combat.attribute_apply","owner":"forge.contract.combat","kind":"action","label":"应用属性修正","version":"1.0.0","parameters":{"description":"给目标加一组带来源的属性修正，一次可写多项（例如移速加加速度），效果结束时全部恢复。","summary":"给目标加一组带来源的属性修正，一次可写多项（例如移速加加速度），效果结束时全部恢复。","summaryEn":"Adds sourced modifiers to one or more of a target's attributes in one step (e.g. movement speed plus acceleration); all of them are restored when the effect ends.","labelEn":"Apply attribute modifier","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"targets","type":"entity","cardinality":"many","entityKinds":["gtfo.player"]},{"id":"source","type":"entity","entityKinds":["gtfo.player","gtfo.enemy","gtfo.equipment"]},{"id":"attribute_1","type":"enum","schema":"agent_modifier"},{"id":"amount_1","type":"number"},{"id":"cap","type":"number","optional":true}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.combat.attribute_apply","codes":["amount-out-of-range","attribute-no-op","attribute-unknown","attribute-unsupported","authority-or-phase","cap-reached","handle-budget","invalid-cap","modifier-budget","modifier-id-exhausted","modifier-no-effect","modifier-readback-unavailable","native-clear-exception","native-commit-exception","not-alive","operation-unsupported","readback-exception","readback-unconfirmed","receiver-changed-during-commit","too-many-targets","unsupported-recipient"],"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.player"]},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"},{"id":"amount","type":"number"},{"id":"target_count","type":"integer"}]},{"id":"modifier","type":"handle","handleKind":"effect","lifetime":"entity_life"}],"parameters":[{"id":"operation","type":"enum","role":"structural","required":true,"values":["add","subtract"],"set":"value_operation"},{"id":"modifier_count","type":"integer","role":"structural","required":false,"minimum":1,"maximum":32}],"portGroups":[{"id":"modifiers","side":"inputs","parameter":"modifier_count","minimum":1,"maximum":32,"slots":[{"id":"attribute","type":"enum","schema":"agent_modifier"},{"id":"amount","type":"number"}]}],"recipients":{"input":"targets","target":"entity","cardinality":"many","requires":["attribute.modify"],"result":"result","handle":"modifier"}}}"""u8,
        3 => """{"id":"forge.action.combat.bullet_projectile","owner":"forge.module.gtfo.weapon","kind":"action","label":"发射可调子弹","version":"1.0.0","parameters":{"description":"放出一枚会飞的子弹，速度和重力在这里设定，打到目标按武器命中结算伤害（伤害不接时为 0），可弹跳、穿透与追踪；追踪要同时接追踪目标和转向速度。只想用游戏现成的弹体，用「发射游戏自带弹体」。","summary":"放出一枚会飞的子弹，速度和重力在这里设定，打到目标按武器命中结算伤害（伤害不接时为 0），可弹跳、穿透与追踪；追踪要同时接追踪目标和转向速度。只想用游戏现成的弹体，用「发射游戏自带弹体」。","summaryEn":"Launches a flying bullet whose speed and gravity you set here; it deals weapon hit damage to what it strikes (0 when no damage is wired) and can ricochet, pierce and home. Homing needs both a homing target and a turn rate. For the game's own projectiles, use Launch a built-in projectile.","labelEn":"Launch a custom bullet","support":"authoring-contract-only"},"graph":{"domains":["weapon","tool"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"source","type":"entity","entityKinds":["gtfo.player","gtfo.equipment"]},{"id":"origin","type":"vector3","unit":"m"},{"id":"direction","type":"vector3"},{"id":"amount","type":"number","unit":"hp","optional":true},{"id":"speed","type":"number","unit":"m_per_s","optional":true},{"id":"gravity","type":"number","unit":"m_per_s2","optional":true},{"id":"lifetime","type":"integer","unit":"tick","optional":true},{"id":"range","type":"number","unit":"m","optional":true},{"id":"hit_size","type":"number","unit":"m","optional":true},{"id":"homing_target","type":"entity","entityKinds":["gtfo.enemy","gtfo.player"],"optional":true},{"id":"homing_rate","type":"number","unit":"deg_per_s","optional":true},{"id":"ignore","type":"entity","cardinality":"many","optional":true}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.combat.bullet_projectile","codes":["amount-out-of-range","authority-or-phase","bullet-projectile-capacity","bullet-projectile-equipment-unresolved","bullet-projectile-gravity-out-of-range","bullet-projectile-hit-size-out-of-range","bullet-projectile-homing-rate-invalid","bullet-projectile-homing-unresolved","bullet-projectile-ignore-too-many","bullet-projectile-ignore-unresolved","bullet-projectile-lifetime-invalid","bullet-projectile-source-unresolved","bullet-projectile-spawn-unavailable","bullet-projectile-spawn-unconfirmed","bullet-projectile-speed-required","handle-budget","parameter-invalid","range-out-of-range","source-missing","speed-out-of-range","vector-invalid"],"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.player","gtfo.equipment"]},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"}]},{"id":"projectile","type":"handle","handleKind":"projectile","lifetime":"encounter"}],"parameters":[{"id":"profile","type":"enum","role":"structural","required":true,"values":["targeting_small","targeting_medium","targeting_large","semi_targeting_quick","not_targeting_small_fast","glue_flying","infection_bomb"]},{"id":"ricochet_count","type":"integer","role":"structural","required":false},{"id":"pierce_count","type":"integer","role":"structural","required":false},{"id":"run_hit_triggers","type":"boolean","role":"structural","required":false}],"recipients":{"input":"source","target":"entity","cardinality":"one","requires":["weapon.projectile"],"result":"result"}}}"""u8,
        4 => """{"id":"forge.action.combat.damage","owner":"forge.contract.combat","kind":"action","label":"造成伤害","version":"1.0.0","parameters":{"description":"对你选中的目标扣血，实际扣多少由对方的护甲和规则决定。","summary":"对你选中的目标扣血，实际扣多少由对方的护甲和规则决定。","summaryEn":"Takes health off the targets you picked; armour and rules decide how much actually lands.","labelEn":"Deal damage","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"targets","type":"entity","cardinality":"many"},{"id":"source","type":"entity","entityKinds":["gtfo.player","gtfo.enemy","gtfo.equipment"],"optional":true},{"id":"instigator","type":"entity","entityKinds":["gtfo.player","gtfo.enemy"],"optional":true},{"id":"amount","type":"number","unit":"hp"},{"id":"damage_kind","type":"enum","schema":"damage_kind"},{"id":"limb","type":"integer","optional":true},{"id":"precision_multi","type":"number","optional":true},{"id":"stagger_multi","type":"number","optional":true},{"id":"hit_origin","type":"vector3","unit":"m","optional":true}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.combat.damage","codes":["adapter-collision-through-native-bullet","adapter-dot-through-native-bullet","adapter-environment-through-native-bullet","adapter-fall-through-native-bullet","adapter-reflection-through-native-bullet","amount-out-of-range","authority-or-phase","damage-amount-native-mismatch","damage-kind-unsupported","damage-not-observed","door-damage-committed","door-damage-type-unknown","door-destroyed","door-identity-mismatch","door-not-damageable","door-source-position-unusable","door-unavailable","enemy-position-unavailable","explosion-multipliers-unsupported","health-receiver-owner-mismatch","hit-origin-invalid","hit-origin-unsupported","instigator-missing","invalid-health-state","invalid-limb","limb-unsupported","missing-health-receiver","native-commit-exception","no-health-change","no-health-left","not-alive","player-directory-missing","precision-multi-out-of-range","precision-unsupported","preflight-exception","readback-exception","receiver-changed-during-commit","receiver-ignores-damage","source-invalid","stagger-multi-out-of-range","stagger-unsupported","stale-or-unsupported-instigator","state-changed-before-commit","too-many-targets","unexpected-health-readback","unexpected-health-rise","unsupported-recipient"],"fields":[{"id":"target","type":"entity"},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"},{"id":"target_count","type":"integer"}]}],"parameters":[],"recipients":{"input":"targets","target":"entity","cardinality":"many","requires":["health.damage"],"result":"result"}}}"""u8,
        5 => """{"id":"forge.action.combat.damage_rule","owner":"forge.module.gtfo.enemy","kind":"action","label":"设定伤害规则","version":"1.0.0","parameters":{"description":"给明确的目标安装持久伤害规则：免疫、保底血量或按倍率变化；保底血量只在选保底时填，倍率只在按倍率变化时填。按倍率变化时可再减去固定数值（先乘倍率、再减固定值，不低于 0；倍率 0 即全免）；可按来源和伤害种类限定，其他伤害照常。清除或取消规则后恢复原版结算。","summary":"给明确的目标安装持久伤害规则：免疫、保底血量或按倍率变化；保底血量只在选保底时填，倍率只在按倍率变化时填。按倍率变化时可再减去固定数值（先乘倍率、再减固定值，不低于 0；倍率 0 即全免）；可按来源和伤害种类限定，其他伤害照常。清除或取消规则后恢复原版结算。","summaryEn":"Installs a standing rule on explicit recipients: immunity, a health floor, or scaling. The floor is needed only for a health floor and the factor only for scaling; scaling applies the factor first, then an optional flat amount, never below 0 (factor 0 blocks everything). It can be restricted to one source and damage kind. Other hits remain unchanged; clearing or cancelling removes the rule.","labelEn":"Set damage rule","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"targets","type":"entity","cardinality":"many","entityKinds":["gtfo.player","gtfo.enemy"]},{"id":"floor","type":"number","unit":"hp","optional":true},{"id":"factor","type":"number","optional":true},{"id":"source","type":"entity","entityKinds":["gtfo.player","gtfo.enemy"],"optional":true},{"id":"damage_kind","type":"enum","schema":"damage_kind","optional":true},{"id":"flat","type":"number","unit":"hp","optional":true}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.combat.damage_rule","codes":["authority-or-phase","damage-kind-invalid","factor-out-of-range","flat-out-of-range","floor-out-of-range","health-receiver-owner-mismatch","health-receiver-unavailable","invalid-health-state","missing-field","missing-health-receiver","native-commit-exception","not-alive","policy-unsupported","readback-exception","receiver-changed-during-commit","source-filter-invalid","source-filter-unavailable","stale-source-filter","state-baseline-unavailable","too-many-targets","unexpected-state-readback","unsupported-recipient"],"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.player","gtfo.enemy"]},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"},{"id":"rejected","type":"number","unit":"hp"},{"id":"target_count","type":"integer"}]},{"id":"rejected","type":"number","unit":"hp"}],"parameters":[{"id":"policy","type":"enum","role":"structural","required":true,"values":["immune","floor","scale","clear"]}],"recipients":{"input":"targets","target":"entity","cardinality":"many","requires":["health.damage"],"result":"result"}}}"""u8,
        6 => """{"id":"forge.action.combat.effect_volume","owner":"forge.module.gtfo.enemy","kind":"action","label":"生成效果球","version":"1.0.0","parameters":{"description":"在选中的敌人处生成一个球形效果区（生命、感染或雾），可以跟着敌人移动，效果结束时消失。","summary":"在选中的敌人处生成一个球形效果区（生命、感染或雾），可以跟着敌人移动，效果结束时消失。","summaryEn":"Creates a sphere of effect (health, infection or fog) at the chosen enemies; it can follow them and disappears when the effect ends.","labelEn":"Create an effect sphere","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"anchors","type":"entity","cardinality":"many","entityKinds":["gtfo.enemy"]}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.combat.effect_volume","codes":["authority-or-phase","contents-unknown","enemy-position-unavailable","fog-inner-radius-unsupported","fog-shield-unsupported","follow-flag-invalid","modification-unknown","native-commit-exception","not-alive","radius-out-of-range","receiver-changed-during-commit","scale-out-of-range","too-many-targets","unsupported-recipient","volume-placed","volume-placed-undrawn"],"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.enemy"]},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"},{"id":"target_count","type":"integer"}]},{"id":"volumes","type":"handle","handleKind":"effect","lifetime":"entity_life"}],"parameters":[{"id":"contents","type":"enum","role":"structural","required":true,"values":["all","health","infection","fog"]},{"id":"modification","type":"enum","role":"structural","required":true,"values":["inflict","shield"]},{"id":"scale","type":"number","role":"value","required":true},{"id":"radius_min","type":"number","unit":"m","role":"value","required":true},{"id":"radius_max","type":"number","unit":"m","role":"value","required":true},{"id":"follow_anchor","type":"boolean","role":"value","required":false}],"recipients":{"input":"anchors","target":"entity","cardinality":"many","requires":["effect.volume"],"result":"result","handle":"volumes"}}}"""u8,
        7 => """{"id":"forge.action.combat.foaming","owner":"forge.contract.combat","kind":"action","label":"给敌人或门上泡沫","version":"1.0.0","parameters":{"description":"给选中的敌人或门上泡沫，敌人和门各按自己的规则；气泡的泡沫量可以单独给。","summary":"给选中的敌人或门上泡沫，敌人和门各按自己的规则；气泡的泡沫量可以单独给。","summaryEn":"Foams the chosen enemies or doors, each under its own rules; the bubble amount can be given separately.","labelEn":"Apply foam","support":"authoring-contract-only"},"graph":{"domains":["enemy","weapon","tool","consumable","player"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"targets","type":"entity","cardinality":"many","entityKinds":["gtfo.enemy","gtfo.map_object.door"]},{"id":"source","type":"entity","entityKinds":["gtfo.player","gtfo.enemy","gtfo.equipment"]},{"id":"volume","type":"number"},{"id":"strength","type":"number"},{"id":"duration","type":"integer","unit":"tick"},{"id":"bubble_amount","type":"number","optional":true}],"outputs":[{"id":"next","type":"execution"},{"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.enemy","gtfo.map_object.door"]},{"id":"status","schema":"execution_outcome","type":"enum"},{"id":"committed","schema":"commit_state","type":"enum"},{"id":"code","type":"string"},{"id":"amount","type":"number"},{"id":"target_count","type":"integer"}],"codes":["authority-or-phase","bubble-amount-out-of-range","door-identity-mismatch","duration-out-of-range","duration-unsupported","glue-at-capacity","glue-budget","glue-receiver-owner-mismatch","glue-unseen","missing-glue-receiver","native-commit-exception","not-alive","readback-exception","receiver-changed-during-commit","source-missing","strength-out-of-range","strength-unsupported","too-many-targets","unexpected-glue-readback","unsupported-recipient","volume-out-of-range"],"id":"result","schema":"forge.result.combat.foaming","type":"result"},{"handleKind":"effect","id":"foam","lifetime":"encounter","type":"handle"}],"parameters":[],"recipients":{"input":"targets","target":"entity","cardinality":"many","requires":["foam.apply"],"result":"result","handle":"foam"}}}"""u8,
        8 => """{"id":"forge.action.combat.heal","owner":"forge.contract.combat","kind":"action","label":"恢复生命","version":"1.0.0","parameters":{"description":"给你选中的目标回血。溢出规则：截断只回到上限；丢弃是会溢出就整次不治疗。","summary":"给你选中的目标回血。溢出规则：截断只回到上限；丢弃是会溢出就整次不治疗。","summaryEn":"Puts health back on the targets you picked. Clamp stops at maximum health; discard skips the whole heal if it would overflow.","labelEn":"Restore health","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"targets","type":"entity","cardinality":"many"},{"id":"source","type":"entity","entityKinds":["gtfo.player","gtfo.enemy","gtfo.map_object","gtfo.level_object","gtfo.level","gtfo.zone","gtfo.equipment"]},{"id":"amount","type":"number","unit":"hp"},{"id":"cap","type":"number","unit":"hp","optional":true}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.combat.heal","codes":["amount-out-of-range","authority-or-phase","cancel-regen-unsupported","health-receiver-owner-mismatch","invalid-cap","invalid-health-state","missing-health-receiver","native-commit-exception","not-alive","overheal-policy-unsupported","player-heal-exception","player-healing-missing","preflight-exception","quantization-failed","readback-exception","receiver-changed-during-commit","state-changed-before-commit","too-many-targets","unexpected-health-readback","unsupported-recipient","would-overheal"],"fields":[{"id":"target","type":"entity"},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"},{"id":"amount","type":"number","unit":"hp"},{"id":"target_count","type":"integer"}]}],"parameters":[{"id":"overheal_policy","type":"enum","role":"structural","required":true,"values":["clamp","discard"]},{"id":"cancel_regen","type":"boolean","role":"structural","required":false}],"recipients":{"input":"targets","target":"entity","cardinality":"many","requires":["health.heal"],"result":"result"}}}"""u8,
        9 => """{"id":"forge.action.combat.hitscan_shot","owner":"forge.module.gtfo.weapon","kind":"action","label":"打出射线","version":"1.0.0","parameters":{"description":"从你给的起点和方向打出射线，按游戏自己的命中规则结算；伤害不接时为 0，只产生命中。一次可以打很多条，可以带散布和逐发偏移；可以列出不许打中的目标，也可以决定能不能打到自己。","summary":"从你给的起点和方向打出射线，按游戏自己的命中规则结算；伤害不接时为 0，只产生命中。一次可以打很多条，可以带散布和逐发偏移；可以列出不许打中的目标，也可以决定能不能打到自己。","summaryEn":"Fires rays from an origin and direction and resolves each hit by the game’s own rules; with no damage wired it deals 0 and only reports hits. Up to 64 rays at once, with spread and per-ray offsets, a list of targets to spare and a choice of whether the shooter can be hit.","labelEn":"Fire hitscan rays","support":"authoring-contract-only"},"graph":{"domains":["weapon"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"source","type":"entity","entityKinds":["gtfo.player","gtfo.equipment"]},{"id":"origin","type":"vector3","unit":"m","optional":true},{"id":"direction","type":"vector3","optional":true},{"id":"count","type":"integer","optional":true,"minimum":1},{"id":"amount","type":"number","unit":"hp","optional":true},{"id":"spread","type":"number","unit":"deg","optional":true},{"id":"range","type":"number","unit":"m","optional":true},{"id":"ignore","type":"entity","cardinality":"many","optional":true},{"id":"aim_offset_scale","type":"number","optional":true},{"id":"wall_handling_distance","type":"number","unit":"m","optional":true}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.combat.hitscan_shot","codes":["amount-out-of-range","authority-or-phase","hitscan-count-out-of-range","hitscan-hit-unconfirmed","hitscan-ignore-unresolved","hitscan-offsets-invalid","hitscan-range-required","hitscan-shaping-out-of-range","hitscan-source-unresolved","hitscan-spread-out-of-range","parameter-invalid","range-out-of-range","source-missing","vector-invalid"],"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.player","gtfo.equipment"]},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"},{"id":"hits","type":"integer"}]}],"parameters":[{"id":"offsets","type":"string","role":"structural","required":false},{"id":"include_self","type":"boolean","role":"structural","required":false},{"id":"ignore_falloff","type":"boolean","role":"structural","required":false},{"id":"run_hit_triggers","type":"boolean","role":"structural","required":false},{"id":"wall_handling","type":"enum","role":"structural","required":false,"values":["none","avoid","ricochet"]},{"id":"directional_bonus","type":"boolean","role":"structural","required":false}],"recipients":{"input":"source","target":"entity","cardinality":"one","requires":["weapon.hitscan"],"result":"result"}}}"""u8,
        10 => """{"id":"forge.action.combat.impulse","owner":"forge.module.gtfo.player","kind":"action","label":"推开","version":"1.0.0","parameters":{"description":"把选中的玩家或敌人朝一个方向推开，只推不伤；可以单独压低或限制上下和水平的推力。推敌人时游戏不回报敌人实际被推了多远。","summary":"把选中的玩家或敌人朝一个方向推开，只推不伤；可以单独压低或限制上下和水平的推力。推敌人时游戏不回报敌人实际被推了多远。","summaryEn":"Pushes the chosen players or enemies in a direction without dealing damage; the vertical part and the horizontal and vertical push can be scaled or capped. For enemies the game does not report how far they actually moved.","labelEn":"Push","support":"authoring-contract-only"},"graph":{"domains":["map","room","weapon","tool","consumable","player","logic"],"execution":"owner","inputs":[{"id":"in","type":"execution"},{"id":"targets","type":"entity","cardinality":"many","entityKinds":["gtfo.player","gtfo.enemy"]},{"id":"direction","type":"vector3"},{"id":"strength","type":"number","minimum":0},{"id":"vertical_scale","type":"number","optional":true},{"id":"horizontal_cap","type":"number","optional":true},{"id":"vertical_cap","type":"number","optional":true}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.combat.impulse","codes":["authority-or-phase","enemy-position-unavailable","health-receiver-owner-mismatch","impulse-applied","impulse-direction-invalid","impulse-strength-required","invalid-cap","missing-health-receiver","native-commit-exception","not-alive","owner-not-addressed","push-submitted-unobserved","readback-exception","receiver-changed-during-commit","strength-out-of-range","too-many-targets","unsupported-recipient"],"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.player","gtfo.enemy"]},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"},{"id":"target_count","type":"integer"}]}],"parameters":[{"id":"normalize","type":"boolean","role":"structural","required":false}],"recipients":{"input":"targets","target":"entity","cardinality":"many","requires":["combat.impulse"],"result":"result"}}}"""u8,
        11 => """{"id":"forge.action.combat.projectile_launch","owner":"forge.module.gtfo.weapon","kind":"action","label":"发射游戏自带弹体","version":"1.0.0","parameters":{"description":"从起点朝一个方向发射游戏里现成的弹体（菜花类敌人的弹、泡沫、感染弹等），飞行和效果按那种弹体自己的规则，可以连发并带散布。接上追踪目标时，会追踪的弹体追那个玩家或敌人，所有人看到的追踪对象一致；目标已经不在场就不发射。要自己定速度、弹跳、穿透和转向，用「发射可调子弹」。","summary":"从起点朝一个方向发射游戏里现成的弹体（菜花类敌人的弹、泡沫、感染弹等），飞行和效果按那种弹体自己的规则，可以连发并带散布。接上追踪目标时，会追踪的弹体追那个玩家或敌人，所有人看到的追踪对象一致；目标已经不在场就不发射。要自己定速度、弹跳、穿透和转向，用「发射可调子弹」。","summaryEn":"Launches one of the game's own projectiles (Shooter shots, foam, infection bombs and so on) from a point in a direction; it flies and acts by that projectile's own rules, and can repeat with spread. With a homing target wired, a projectile that homes follows that player or enemy, and everyone sees it follow the same one; a target that is no longer there stops the launch. To set speed, ricochet, pierce and turning yourself, use Launch a custom bullet.","labelEn":"Launch a built-in projectile","support":"authoring-contract-only"},"graph":{"domains":["weapon","tool","consumable","enemy","map"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"origin","type":"vector3","unit":"m"},{"id":"direction","type":"vector3"},{"entityKinds":["gtfo.player","gtfo.enemy","gtfo.equipment"],"id":"source","type":"entity"},{"entityKinds":["gtfo.player","gtfo.enemy"],"id":"homing_target","type":"entity","optional":true}],"outputs":[{"id":"next","type":"execution"},{"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.player","gtfo.enemy","gtfo.equipment"]},{"id":"status","schema":"execution_outcome","type":"enum"},{"id":"committed","schema":"commit_state","type":"enum"},{"id":"code","type":"string"},{"id":"target_count","type":"integer","nullable":true}],"id":"result","schema":"forge.result.combat.projectile_launch","codes":["authority-or-phase","projectile-count-out-of-range","projectile-profile-unknown","projectile-spawn-unavailable","projectile-spawn-unconfirmed","projectile-spread-out-of-range","source-missing","vector-invalid"],"type":"result"}],"parameters":[{"id":"profile","required":true,"role":"structural","type":"enum","values":["targeting_small","targeting_medium","targeting_large","semi_targeting_quick","not_targeting_small_fast","glue_flying","infection_bomb"]},{"id":"count","required":false,"role":"structural","type":"integer","minimum":1},{"id":"spread","required":false,"role":"structural","type":"number","minimum":0}],"recipients":{"cardinality":"one","input":"source","requires":["weapon.projectile"],"result":"result","target":"entity"}}}"""u8,
        12 => """{"id":"forge.action.combat.revive","owner":"forge.contract.combat","kind":"action","label":"救起倒地玩家","version":"1.0.0","parameters":{"description":"由指定的救援者把倒地的玩家扶起来；不重生、不传送，恢复多少生命按原版规则。","summary":"由指定的救援者把倒地的玩家扶起来；不重生、不传送，恢复多少生命按原版规则。","summaryEn":"The chosen rescuer picks a downed player back up; no respawn and no teleport, and the health restored follows the game’s own rules.","labelEn":"Revive","support":"authoring-contract-only"},"graph":{"domains":["map","enemy","weapon","tool","consumable","player"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"targets","type":"entity","cardinality":"many","entityKinds":["gtfo.player"]},{"id":"source","type":"entity","entityKinds":["gtfo.player"]}],"outputs":[{"id":"next","type":"execution"},{"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.player"]},{"id":"status","schema":"execution_outcome","type":"enum"},{"id":"committed","schema":"commit_state","type":"enum"},{"id":"code","type":"string"},{"id":"target_count","type":"integer"}],"id":"result","codes":["authority-or-phase","native-commit-exception","not-alive","not-downed","readback-exception","receiver-changed-during-commit","revive-not-observed","source-missing","too-many-targets","unsupported-recipient"],"schema":"forge.result.combat.revive","type":"result"}],"parameters":[],"recipients":{"input":"targets","target":"entity","cardinality":"many","requires":["health.revive"],"result":"result"}}}"""u8,
        13 => """{"id":"forge.action.combat.stagger","owner":"forge.module.gtfo.enemy","kind":"action","label":"让敌人硬直 / 击倒","version":"1.0.0","parameters":{"description":"请求让目标打出硬直；地面敌人没有微硬直，选「微」时按轻硬直执行。","summary":"请求让目标打出硬直；地面敌人没有微硬直，选「微」时按轻硬直执行。","summaryEn":"Asks for a target to be staggered; ground enemies have no minimal stagger, so a minimal one plays as light.","labelEn":"Stagger","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"targets","type":"entity","cardinality":"many"},{"id":"source","type":"entity","entityKinds":["gtfo.player","gtfo.enemy","gtfo.equipment"]}],"outputs":[{"id":"next","type":"execution"},{"codes":["authority-or-phase","health-receiver-owner-mismatch","hitreact-gate-exception","immunity-policy-unsupported","missing-health-receiver","missing-locomotion","native-commit-exception","no-hitreact-entry","not-alive","player-directory-missing","reaction-unsupported","readback-exception","receiver-changed-during-commit","stagger-immune","unexpected-reaction-readback","unsupported-recipient"],"fields":[{"id":"target","type":"entity"},{"id":"status","schema":"execution_outcome","type":"enum"},{"id":"committed","schema":"commit_state","type":"enum"},{"id":"code","type":"string"},{"id":"reaction","type":"string"},{"id":"target_count","type":"integer"}],"id":"result","schema":"forge.result.combat.stagger","type":"result"}],"parameters":[{"id":"reaction","type":"enum","role":"structural","required":true,"values":["micro","light","heavy"]},{"id":"immunity_policy","type":"enum","role":"structural","required":true,"set":"status_immunity"}],"recipients":{"input":"targets","target":"entity","cardinality":"many","requires":["motion.stagger"],"result":"result"}}}"""u8,
        14 => """{"id":"forge.action.effect.cancel","owner":"forge.contract.combat","kind":"action","label":"取消效果","version":"1.0.0","parameters":{"description":"提前结束指定的增益或减益效果，并给出实际取消的数量。","summary":"提前结束指定的增益或减益效果，并给出实际取消的数量。","summaryEn":"Ends the chosen buff or debuff effects early and reports how many actually ended.","labelEn":"Cancel effects","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"handles","type":"handle","cardinality":"many","handleKind":"effect","lifetime":"entity_life"}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.effect.cancel","codes":["already-ended","authority-or-phase","handle-cancel-failed","missing-field","native-clear-exception","owner-cancel-failed","owner-cancel-pending","stale-handle","too-many-targets"],"fields":[{"id":"target","type":"handle","handleKind":"effect","lifetime":"entity_life"},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"},{"id":"target_count","type":"integer"}]},{"id":"cancelled","type":"integer"}],"parameters":[],"recipients":{"input":"handles","target":"handle","cardinality":"many","requires":[],"result":"result"}}}"""u8,
        15 => """{"id":"forge.action.enemy.ability","owner":"forge.module.gtfo.enemy","kind":"action","label":"让敌人放技能","version":"1.0.0","parameters":{"description":"调用敌人已注册的能力，作用于敌人当前的目标。","summary":"调用敌人已注册的能力，作用于敌人当前的目标。","summaryEn":"Makes an enemy use one of its abilities on its current target.","labelEn":"Make enemy use ability","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","tool","consumable"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"enemies","type":"entity","cardinality":"many","entityKinds":["gtfo.enemy"]},{"id":"ability","type":"resource","resourceKind":"ability","schema":"forge.resource.ability"}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.enemy.ability","codes":["abilities-disabled","ability-disappeared","ability-kind-unsupported","ability-missing","ability-not-registered","ability-refused","authority-or-phase","native-commit-exception","not-alive","readback-exception","receiver-changed-during-commit","receiver-unavailable","unsupported-recipient"],"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.enemy"]},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"},{"id":"target_count","type":"integer"}]}],"parameters":[{"id":"target_policy","type":"enum","role":"structural","required":true,"values":["current"]}],"recipients":{"input":"enemies","target":"entity","cardinality":"many","requires":["ai.ability"],"result":"result"}}}"""u8,
        16 => """{"id":"forge.action.enemy.awaken","owner":"forge.module.gtfo.enemy","kind":"action","label":"唤醒敌人","version":"1.0.0","parameters":{"description":"把睡着的敌人叫醒，醒来时会朝向接入的对象。","summary":"把睡着的敌人叫醒，醒来时会朝向接入的对象。","summaryEn":"Wakes a sleeping enemy, turning it toward the object you wire in.","labelEn":"Awaken enemy","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","tool","consumable"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"enemies","type":"entity","cardinality":"many","entityKinds":["gtfo.enemy"]},{"id":"source","type":"entity"},{"id":"reason","type":"string","optional":true}],"outputs":[{"id":"next","type":"execution"},{"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.enemy"]},{"id":"status","schema":"execution_outcome","type":"enum"},{"id":"committed","schema":"commit_state","type":"enum"},{"id":"code","type":"string"},{"id":"target_count","type":"integer"}],"id":"result","schema":"forge.result.enemy.awaken","codes":["already-awake","authority-or-phase","behavior-unavailable","native-commit-exception","not-alive","readback-exception","receiver-changed-during-commit","source-changed-during-commit","source-missing","source-position-unavailable","stale-or-unsupported-source","unsupported-recipient","wake-direction-invalid","wake-direction-unavailable","wake-locked","wake-receiver-missing","wake-unseen"],"type":"result"}],"parameters":[],"recipients":{"input":"enemies","target":"entity","cardinality":"many","requires":["ai.wake"],"result":"result"}}}"""u8,
        17 => """{"id":"forge.action.enemy.kill","owner":"forge.module.gtfo.enemy","kind":"action","label":"直接杀死敌人","version":"1.0.0","parameters":{"description":"直接杀死目标敌人。","summary":"直接杀死目标敌人。","summaryEn":"Kills the target enemies outright.","labelEn":"Kill enemy","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","tool","consumable","player"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"targets","type":"entity","cardinality":"many","entityKinds":["gtfo.enemy"]}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.enemy.kill","codes":["already-dead","authority-or-phase","death-unseen","health-receiver-unavailable","missing-health-receiver","native-commit-exception","readback-exception","receiver-changed-during-commit","unsupported-recipient"],"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.enemy"]},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"},{"id":"target_count","type":"integer"}]}],"parameters":[],"recipients":{"input":"targets","target":"entity","cardinality":"many","requires":["gtfo.enemy.life.write"],"result":"result"}}}"""u8,
        18 => """{"id":"forge.action.enemy.knockdown","owner":"forge.module.gtfo.enemy","kind":"action","label":"让敌人倒地","version":"1.0.0","parameters":{"description":"请求这只敌人的原版倒地状态；没有该状态的敌人明确拒绝，时长沿用原版。","summary":"请求这只敌人的原版倒地状态；没有该状态的敌人明确拒绝，时长沿用原版。","summaryEn":"Requests this enemy's native knockdown state. Enemies without that state are refused; native timing is retained.","labelEn":"Knock down enemy","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"enemies","type":"entity","entityKinds":["gtfo.enemy"],"cardinality":"many"}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.enemy.knockdown","fields":[{"id":"target","type":"entity","entityKinds":["gtfo.enemy"]},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"},{"id":"target_count","type":"integer"}],"codes":["authority-or-phase","missing-locomotion","native-commit-exception","no-knockdown-state","not-alive","readback-exception","receiver-changed-during-commit","unexpected-state-readback","unsupported-recipient"]}],"parameters":[],"recipients":{"input":"enemies","target":"entity","cardinality":"many","requires":["ai.control"],"result":"result"}}}"""u8,
        19 => """{"id":"forge.action.enemy.limb_set","owner":"forge.module.gtfo.enemy","kind":"action","label":"改敌人的指定部位","version":"1.0.0","parameters":{"description":"改敌人一个指定部位的伤害类型、弱点倍率和护甲倍率，改完会确认生效。","summary":"改敌人一个指定部位的伤害类型、弱点倍率和护甲倍率，改完会确认生效。","summaryEn":"Changes one enemy body part’s damage type, weak-spot multiplier and armour multiplier, and checks the change took.","labelEn":"Change enemy limb","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"enemies","type":"entity","entityKinds":["gtfo.enemy"],"cardinality":"many"},{"id":"limb_id","type":"integer","unit":"index","minimum":0},{"id":"weakspot_multiplier","type":"number","minimum":0},{"id":"armor_multiplier","type":"number","minimum":0},{"id":"limb_type","type":"enum","schema":"enemy_limb_type"}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.enemy.limb_set","fields":[{"id":"target","type":"entity","entityKinds":["gtfo.enemy"]},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"},{"id":"limb_id","type":"integer","unit":"index"},{"id":"target_count","type":"integer"}],"codes":["authority-or-phase","limb-id-ambiguous","limb-id-out-of-range","limb-multiplier-invalid","limb-type-invalid","limb-unavailable","native-commit-exception","not-alive","readback-exception","receiver-changed-during-commit","unexpected-limb-readback","unsupported-recipient"]}],"parameters":[],"recipients":{"input":"enemies","target":"entity","cardinality":"many","requires":["health.damage"],"result":"result"}}}"""u8,
        20 => """{"id":"forge.action.enemy.mark","owner":"forge.module.gtfo.enemy","kind":"action","label":"标记敌人","version":"1.0.0","parameters":{"description":"给敌人打上标记，可以指定颜色和时长。","summary":"给敌人打上标记，可以指定颜色和时长。","summaryEn":"Marks enemies, with an optional colour and duration.","labelEn":"Mark enemy","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player"],"execution":"presentation","inputs":[{"id":"in","type":"execution"},{"id":"targets","type":"entity","cardinality":"many"},{"id":"color","type":"vector3","unit":"ratio_0_1"},{"id":"opacity","type":"number","unit":"ratio_0_1","optional":true,"minimum":0,"maximum":1},{"id":"duration","type":"integer","unit":"tick","optional":true,"minimum":0}],"outputs":[{"id":"next","type":"execution"},{"fields":[{"id":"target","type":"entity"},{"id":"status","schema":"execution_outcome","type":"enum"},{"id":"committed","schema":"commit_state","type":"enum"},{"id":"code","type":"string"},{"id":"duration","type":"integer","unit":"tick"},{"id":"target_count","type":"integer"}],"id":"result","schema":"forge.result.enemy.mark","codes":["authority-or-phase","duration-out-of-range","enemy-model-unavailable","invalid-color","marker-layer-unavailable","marker-placed","marker-unplaced","native-commit-exception","not-alive","receiver-changed-during-commit","unsupported-recipient","visibility-unsupported"],"type":"result"},{"handleKind":"effect","id":"marker","lifetime":"encounter","type":"handle"}],"parameters":[{"id":"visibility_policy","type":"enum","role":"structural","required":true,"values":["team"]}],"recipients":{"input":"targets","target":"entity","cardinality":"many","requires":["marker.place"],"result":"result","handle":"marker"}}}"""u8,
        21 => """{"id":"forge.action.enemy.move_to","owner":"forge.module.gtfo.enemy","kind":"action","label":"让敌人移动到某处","version":"1.0.0","parameters":{"description":"让敌人导航到一个合法位置。","summary":"让敌人导航到一个合法位置。","summaryEn":"Sends an enemy walking to a legal spot.","labelEn":"Move enemy to","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","tool","consumable"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"enemies","type":"entity","cardinality":"many","entityKinds":["gtfo.enemy"]},{"id":"destination","type":"vector3","unit":"m"},{"id":"area","type":"resource","resourceKind":"area_field","schema":"forge.resource.area_field","optional":true},{"id":"speed","type":"number","unit":"m_per_s","minimum":0},{"id":"arrival_tolerance","type":"number","unit":"m"}],"outputs":[{"id":"next","type":"execution"},{"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.enemy"]},{"id":"status","schema":"execution_outcome","type":"enum"},{"id":"committed","schema":"commit_state","type":"enum"},{"id":"code","type":"string"},{"id":"speed","type":"number"},{"id":"target_count","type":"integer"}],"id":"result","schema":"forge.result.enemy.move_to","codes":["area-field-unloaded","area-reference-invalid","arrival-tolerance-out-of-range","arrival-tolerance-unsupported","authority-or-phase","destination-invalid","destination-unreachable","native-commit-exception","navigation-unavailable","not-alive","readback-exception","receiver-changed-during-commit","speed-out-of-range","state-baseline-unavailable","unexpected-arrival-tolerance-readback","unexpected-goal-readback","unexpected-speed-readback","unexpected-state-readback","unsupported-recipient"],"type":"result"}],"parameters":[],"recipients":{"input":"enemies","target":"entity","cardinality":"many","requires":["ai.navigate"],"result":"result"}}}"""u8,
        22 => """{"id":"forge.action.enemy.noise_emit","owner":"forge.module.gtfo.enemy","kind":"action","label":"发出声音","version":"1.0.0","parameters":{"description":"在世界里制造一个会传播的声音。从给定位置发声时来源可以不接。","summary":"在世界里制造一个会传播的声音。从给定位置发声时来源可以不接。","summaryEn":"Makes a noise in the world that spreads. A noise made at a given position needs no source.","labelEn":"Emit noise","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","tool","consumable"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"source","type":"entity","optional":true},{"id":"position","type":"vector3","unit":"m","optional":true},{"id":"radius","type":"number","unit":"m","minimum":0.01},{"id":"radius_min","type":"number","unit":"m","optional":true,"minimum":0}],"outputs":[{"id":"next","type":"execution"},{"fields":[{"id":"target","type":"entity"},{"id":"status","schema":"execution_outcome","type":"enum"},{"id":"committed","schema":"commit_state","type":"enum"},{"id":"code","type":"string"},{"id":"radius","type":"number","unit":"m"}],"id":"result","schema":"forge.result.enemy.noise_emit","codes":["authority-or-phase","invalid-position","native-commit-exception","noise-node-unavailable","noise-radius-empty","noise-type-unsupported","origin-unsupported","player-directory-missing","radius-min-out-of-range","radius-out-of-range","source-context-unavailable","source-missing","source-position-unavailable"],"type":"result"}],"parameters":[{"id":"cross_door","type":"boolean","role":"structural","required":false},{"id":"origin","type":"enum","role":"structural","required":false,"values":["position","source"]},{"id":"noise_type","type":"enum","role":"value","required":false,"set":"enemy_noise_type"}],"recipients":{"input":"source","target":"entity","cardinality":"one","requires":["ai.noise"],"result":"result"}}}"""u8,
        23 => """{"id":"forge.action.enemy.phase_set","owner":"forge.module.gtfo.enemy","kind":"action","label":"切换首领阶段","version":"1.0.0","parameters":{"description":"把克拉肯切到 0–5 号阶段；阶段决定它挑哪一组招式。只对克拉肯有效。","summary":"把克拉肯切到 0–5 号阶段；阶段决定它挑哪一组招式。只对克拉肯有效。","summaryEn":"Switches the Kraken to phase 0–5; the phase decides which set of attacks it picks. Works on the Kraken only.","labelEn":"Set boss phase","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","tool","consumable"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"enemies","type":"entity","cardinality":"many","entityKinds":["gtfo.enemy"]},{"id":"phase","type":"integer","minimum":0,"maximum":5},{"id":"expected_phase","type":"integer","minimum":0,"maximum":5,"optional":true}],"outputs":[{"id":"next","type":"execution"},{"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.enemy"]},{"id":"status","schema":"execution_outcome","type":"enum"},{"id":"committed","schema":"commit_state","type":"enum"},{"id":"code","type":"string"},{"id":"phase","type":"integer"},{"id":"target_count","type":"integer"}],"id":"result","schema":"forge.result.enemy.phase_set","codes":["ai-owner-mismatch","authority-or-phase","missing-phase-receiver","native-commit-exception","not-a-phase-receiver","phase-mismatch","phase-out-of-range","readback-exception","receiver-changed-during-commit","state-baseline-unavailable","unexpected-phase-readback","unexpected-state-readback","unsupported-recipient"],"type":"result"}],"parameters":[],"recipients":{"input":"enemies","target":"entity","cardinality":"many","requires":["ai.phase"],"result":"result"}}}"""u8,
        24 => """{"id":"forge.action.enemy.remove","owner":"forge.module.gtfo.enemy","kind":"action","label":"直接移除敌人","version":"1.0.0","parameters":{"description":"直接把敌人从关卡里移除，不走死亡流程；已经死了的敌人算成功，不做处理。要杀死它请用伤害卡或击杀卡。","summary":"直接把敌人从关卡里移除，不走死亡流程；已经死了的敌人算成功，不做处理。要杀死它请用伤害卡或击杀卡。","summaryEn":"Removes enemies from the level without the death sequence; enemies already dead count as done and are left alone. To kill one, use a damage or kill card.","labelEn":"Remove an enemy","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","tool","consumable","player"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"cardinality":"many","entityKinds":["gtfo.enemy"],"id":"targets","type":"entity"}],"outputs":[{"id":"next","type":"execution"},{"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.enemy"]},{"id":"status","schema":"execution_outcome","type":"enum"},{"id":"committed","schema":"commit_state","type":"enum"},{"id":"code","type":"string"},{"id":"target_count","type":"integer"}],"id":"result","schema":"forge.result.enemy.remove","codes":["already-dead","authority-or-phase","native-commit-exception","readback-exception","removal-unseen","replicator-unavailable","unsupported-recipient"],"type":"result"}],"parameters":[],"recipients":{"cardinality":"many","input":"targets","requires":["gtfo.enemy.removal.write"],"result":"result","target":"entity"}}}"""u8,
        25 => """{"id":"forge.action.enemy.sleep","owner":"forge.module.gtfo.enemy","kind":"action","label":"让敌人休眠","version":"1.0.0","parameters":{"description":"让醒着的敌人重新睡下；首领不行。","summary":"让醒着的敌人重新睡下；首领不行。","summaryEn":"Puts an awake enemy back to sleep; bosses cannot be.","labelEn":"Put enemy to sleep","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","tool","consumable"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"enemies","type":"entity","cardinality":"many","entityKinds":["gtfo.enemy"]}],"outputs":[{"id":"next","type":"execution"},{"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.enemy"]},{"id":"status","schema":"execution_outcome","type":"enum"},{"id":"committed","schema":"commit_state","type":"enum"},{"id":"code","type":"string"},{"id":"target_count","type":"integer"}],"id":"result","schema":"forge.result.enemy.sleep","codes":["already-hibernating","authority-or-phase","behavior-unavailable","boss-hibernation-unsupported","native-commit-exception","not-alive","not-idle","readback-exception","receiver-changed-during-commit","sleep-policy-unsupported","sleep-unseen","unsupported-recipient"],"type":"result"}],"parameters":[{"id":"sleep_policy","type":"enum","role":"structural","required":true,"values":["immediate","when_idle"]}],"recipients":{"input":"enemies","target":"entity","cardinality":"many","requires":["ai.sleep"],"result":"result"}}}"""u8,
        26 => """{"id":"forge.action.enemy.spawn","owner":"forge.module.gtfo.map","kind":"action","label":"生成敌人","version":"1.0.0","parameters":{"description":"在指定区域生成所选种类的敌人，生成后能拿到这只敌人。位置和朝向可以不接：不接位置时在该区域里按原版出怪的挑法随机挑一个这种敌人站得下的位置，不接朝向时随机朝向；区域里没有这样的位置、位置不合法或场景还没准备好时拒绝。","summary":"在指定区域生成所选种类的敌人，生成后能拿到这只敌人。位置和朝向可以不接：不接位置时在该区域里按原版出怪的挑法随机挑一个这种敌人站得下的位置，不接朝向时随机朝向；区域里没有这样的位置、位置不合法或场景还没准备好时拒绝。","summaryEn":"Spawns the chosen enemy in the given zone and hands you that enemy. Position and direction are optional: with no position it picks a random spot in the zone the way the game places its own enemies, one this enemy fits in, and with no direction it faces a random way. It is refused when the zone has no such spot, the spot is illegal or the scene is not ready.","labelEn":"Spawn enemy","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","player","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"zone","type":"entity","entityKinds":["gtfo.zone"]},{"id":"enemy","type":"resource","resourceKind":"enemy","schema":"forge.resource.enemy"},{"id":"position","type":"vector3","optional":true},{"id":"direction","type":"vector3","optional":true}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.enemy.spawn","codes":["authority-or-phase","enemy-spawn-arena-missing","enemy-spawn-identity-unavailable","enemy-spawn-mode-invalid","enemy-spawn-native-unknown","enemy-spawn-navigation-unavailable","enemy-spawn-pose-invalid","enemy-spawn-position-illegal","enemy-spawn-preflight-refused","enemy-spawn-type-invalid","enemy-spawn-zone-unavailable","enemy-spawned"],"fields":[{"id":"target","type":"resource","resourceKind":"enemy","schema":"forge.resource.enemy"},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"},{"id":"spawned","type":"entity","nullable":true}]},{"id":"spawned","type":"entity","entityKinds":["gtfo.enemy"],"nullable":true}],"parameters":[{"id":"mode","type":"enum","role":"structural","required":true,"set":"agent_mode"}],"recipients":{"input":"enemy","target":"resource","cardinality":"one","requires":["spawn.enemy"],"result":"result"}}}"""u8,
        27 => """{"id":"forge.action.enemy.stationary","owner":"forge.module.gtfo.enemy","kind":"action","label":"设置敌人静止","version":"1.0.0","parameters":{"description":"只限制选中的敌人生命不能移动；睡着与醒着照常，被打或被惊动照样醒，能攻击，保留原版伤害、部位与死亡；关闭后恢复原版移动。","summary":"只限制选中的敌人生命不能移动；睡着与醒着照常，被打或被惊动照样醒，能攻击，保留原版伤害、部位与死亡；关闭后恢复原版移动。","summaryEn":"Only stop the selected enemy life from moving. It stays asleep or awake as before, still wakes when hit or alerted, can attack, and keeps native damage, limbs and death. Disable to restore native movement.","labelEn":"Set enemy stationary","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","player","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"enemies","type":"entity","cardinality":"many","entityKinds":["gtfo.enemy"]},{"id":"enabled","type":"boolean"}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.enemy.stationary","codes":["authority-or-phase","native-commit-exception","readback-exception","receiver-changed-during-commit","state-baseline-unavailable","stationary-changed","stationary-enabled-required","stationary-enemy-dead","stationary-state-unavailable","unexpected-state-readback","unsupported-recipient"],"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.enemy"]},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"},{"id":"enabled","type":"boolean"}]}],"parameters":[],"recipients":{"input":"enemies","target":"entity","cardinality":"many","requires":["gtfo.enemy.behavior.write"],"result":"result"}}}"""u8,
        28 => """{"id":"forge.action.enemy.target","owner":"forge.module.gtfo.enemy","kind":"action","label":"让敌人去追某个玩家","version":"1.0.0","parameters":{"description":"让选中的敌人去追一名指定的玩家。","summary":"让选中的敌人去追一名指定的玩家。","summaryEn":"Makes the chosen enemies chase one chosen player.","labelEn":"Make enemies chase a player","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","tool","consumable","player"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"enemies","type":"entity","cardinality":"many","entityKinds":["gtfo.enemy"]},{"id":"target","type":"entity","entityKinds":["gtfo.player"]}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.enemy.target","codes":["authority-or-phase","enemy-state-unavailable","native-commit-exception","not-alive","readback-exception","receiver-changed-during-commit","target-not-a-player","target-unavailable","unexpected-state-readback","unsupported-recipient"],"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.enemy"]},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"},{"id":"target_count","type":"integer"}]}],"parameters":[],"recipients":{"input":"enemies","target":"entity","cardinality":"many","requires":["ai.target"],"result":"result"}}}"""u8,
        29 => """{"id":"forge.action.enemy.wake_lock","owner":"forge.module.gtfo.enemy","kind":"action","label":"设置敌人能否醒来","version":"1.0.0","parameters":{"description":"锁住后，休眠中的敌人不会被枪声、受击、玩家靠近、唤醒状态或唤醒动作叫醒，仍照常受伤、死亡；关闭、敌人死亡或世界结束后恢复原版。与设置敌人静止互相独立。","summary":"锁住后，休眠中的敌人不会被枪声、受击、玩家靠近、唤醒状态或唤醒动作叫醒，仍照常受伤、死亡；关闭、敌人死亡或世界结束后恢复原版。与设置敌人静止互相独立。","summaryEn":"Lock selected sleeping enemies so gunfire, damage, players nearby and the awaken action cannot wake them. They still take damage and die. Disable, death or world end restores native waking. Independent of the stationary action.","labelEn":"Set whether enemy can wake","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","player","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"enemies","type":"entity","cardinality":"many","entityKinds":["gtfo.enemy"]},{"id":"enabled","type":"boolean"}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.enemy.wake_lock","codes":["authority-or-phase","native-commit-exception","readback-exception","receiver-changed-during-commit","state-baseline-unavailable","unexpected-state-readback","unsupported-recipient","wake-lock-changed","wake-lock-enabled-required","wake-lock-enemy-dead","wake-lock-state-unavailable"],"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.enemy"]},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"},{"id":"enabled","type":"boolean"}]}],"parameters":[],"recipients":{"input":"enemies","target":"entity","cardinality":"many","requires":["gtfo.enemy.behavior.write"],"result":"result"}}}"""u8,
        30 => """{"id":"forge.action.inventory.detonate","owner":"forge.module.gtfo.weapon","kind":"action","label":"引爆已部署的装置","version":"1.0.0","parameters":{"description":"让已经放下的地雷立刻起爆，不等它自己的探测。","summary":"让已经放下的地雷立刻起爆，不等它自己的探测。","summaryEn":"Sets off a mine that is already on the ground.","labelEn":"Detonate device","support":"authoring-contract-only"},"graph":{"domains":["map","room","tool","consumable"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"devices","type":"entity","cardinality":"many"}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.inventory.detonate","codes":["already-detonating","authority-or-phase","detonate-placer-unknown","detonate-source-unavailable","detonate-unsupported-device","detonate-write-refused","detonation-not-observed","missing-field","native-commit-exception","too-many-targets","unsupported-recipient"],"fields":[{"id":"target","type":"entity"},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"},{"id":"target_count","type":"integer"}]}],"parameters":[],"recipients":{"input":"devices","target":"entity","cardinality":"many","requires":["inventory.detonate"],"result":"result"}}}"""u8,
        31 => """{"id":"forge.action.inventory.equip_gear","owner":"forge.module.gtfo.weapon","kind":"action","label":"换上指定装备（武器、工具）","version":"1.0.0","parameters":{"description":"把指定的武器或工具换到玩家身上，或者换回出发时选的那一件。","summary":"把指定的武器或工具换到玩家身上，或者换回出发时选的那一件。","summaryEn":"Puts the chosen weapon or tool on the player, or puts back the one they started with.","labelEn":"Equip gear","support":"authoring-contract-only"},"graph":{"domains":["weapon","tool","player"],"execution":"owner","inputs":[{"id":"in","type":"execution"},{"id":"recipient","type":"entity","entityKinds":["gtfo.player"]},{"id":"weapon","type":"resource","resourceKind":"weapon","schema":"forge.resource.weapon","optional":true},{"id":"tool","type":"resource","resourceKind":"tool","schema":"forge.resource.tool","optional":true}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.inventory.equip_gear","codes":["authority-or-phase","equip-gear-already-held","equip-gear-assets-load-failed","equip-gear-assets-load-timeout","equip-gear-assets-loading","equip-gear-busy","equip-gear-departure-not-replaced","equip-gear-readback-unavailable","equip-gear-slot-leased","equip-gear-slot-unsupported","equip-gear-source-invalid","equip-gear-unconfirmed","equip-gear-unresolved","native-commit-exception","no-recipients","owner-not-addressed","receiver-changed-during-commit","runtime-not-ready","target-has-no-backpack","unsupported-recipient"],"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.player"]},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"},{"id":"slot","type":"string","nullable":true},{"id":"gear_id","type":"integer","nullable":true},{"id":"clip","type":"integer","nullable":true},{"id":"reserve","type":"number","nullable":true}]}],"parameters":[{"id":"departure_slot","type":"enum","role":"structural","required":false,"values":["standard","special","melee","tool"]}],"recipients":{"input":"recipient","target":"entity","cardinality":"one","requires":["inventory.equip"],"result":"result"}}}"""u8,
        32 => """{"id":"forge.action.inventory.give","owner":"forge.module.gtfo.weapon","kind":"action","label":"给予 / 扣除物品（口袋物品、消耗品、资源包）","version":"1.0.0","parameters":{"description":"给玩家物品；数量为负时扣除，不够时给出明确结果。","summary":"给玩家物品；数量为负时扣除，不够时给出明确结果。","summaryEn":"Gives items; a negative quantity takes them away and reports clearly when there are not enough.","labelEn":"Give item","support":"authoring-contract-only"},"graph":{"domains":["map","tool","consumable","player"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"inventories","type":"entity","cardinality":"many","entityKinds":["gtfo.player"]},{"id":"item","type":"resource","resourceKind":"item","schema":"forge.resource.item"},{"id":"quantity","type":"integer"},{"id":"charges","type":"integer","optional":true}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.inventory.give","codes":["authority-or-phase","charges-out-of-range","commit-unread-back","inventory-insufficient","item-replicator-unavailable","item-resource-unresolved","item-slot-unsupported","native-commit-exception","quantity-out-of-range","receiver-changed-during-commit","slot-occupied","state-changed-before-commit","target-has-no-backpack","too-many-targets","unsupported-recipient"],"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.player"]},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"},{"id":"target_count","type":"integer"},{"id":"quantity","type":"integer","nullable":true}]}],"parameters":[],"recipients":{"input":"inventories","target":"entity","cardinality":"many","requires":["inventory.give"],"result":"result"}}}"""u8,
        33 => """{"id":"forge.action.inventory.recall_sentry","owner":"forge.module.gtfo.weapon","kind":"action","label":"收回玩家放下的哨戒炮","version":"1.0.0","parameters":{"description":"把指定玩家放下的哨戒炮收回背包，弹药和工具槽和自己捡起来一样。","summary":"把指定玩家放下的哨戒炮收回背包，弹药和工具槽和自己捡起来一样。","summaryEn":"Sends the sentries the chosen players placed back to their backpacks, with ammo and tool slot as if picked up by hand.","labelEn":"Recall placed sentries","support":"authoring-contract-only"},"graph":{"domains":["map","room","tool"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"players","type":"entity","cardinality":"many","entityKinds":["gtfo.player"]}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.inventory.recall_sentry","fields":[{"id":"target","type":"entity","entityKinds":["gtfo.player"]},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"},{"id":"target_count","type":"integer"}],"codes":["authority-or-phase","native-commit-exception","recall-sentry-none-placed","recall-sentry-source-unavailable","recall-sentry-unconfirmed","recall-sentry-unresolved","too-many-targets","unsupported-recipient"]}],"parameters":[],"recipients":{"input":"players","target":"entity","cardinality":"many","requires":["inventory.recall_sentry"],"result":"result"}}}"""u8,
        34 => """{"id":"forge.action.map.alarm","owner":"forge.module.gtfo.map","kind":"action","label":"开始 / 关闭警报","version":"1.0.0","parameters":{"description":"拉起或解除安全门或区域入口门上的警报，范围可选本对象、本区域或整关。本对象和本区域必须接目标；整关只能解除，这时目标可以不接。要按扫描本身启动或重置，用「启动、强制完成或重置扫描」；只有这张卡拉起的警报能用「警报是否还开着」读回。","summary":"拉起或解除安全门或区域入口门上的警报，范围可选本对象、本区域或整关。本对象和本区域必须接目标；整关只能解除，这时目标可以不接。要按扫描本身启动或重置，用「启动、强制完成或重置扫描」；只有这张卡拉起的警报能用「警报是否还开着」读回。","summaryEn":"Raises or clears the alarm on a security door or a zone's entrance door, scoped to the object, the zone or the whole level. The object and zone scopes need a target; the whole level can only be cleared, and then the target can be left unconnected. To start or reset a scan itself, use the scan card; only alarms raised here can be read back with Alarm state.","labelEn":"Start / stop alarm","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"targets","type":"entity","cardinality":"many","optional":true}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.map.alarm","codes":["alarm-already-active","alarm-already-solved","alarm-level-start-unsupported","alarm-mode-unknown","alarm-not-found","alarm-scope-unknown","alarm-started","alarm-stopped","alarm-target-not-addressable","authority-or-phase","handle-unavailable","native-commit-exception","readback-unconfirmed","too-many-targets"],"fields":[{"id":"target","type":"entity"},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"},{"id":"target_count","type":"integer"}]},{"id":"alarm_handle","type":"handle","handleKind":"effect","lifetime":"encounter","cardinality":"many","nullable":true,"optional":true}],"parameters":[{"id":"mode","type":"enum","role":"structural","required":true,"values":["start","stop"]},{"id":"scope","type":"enum","role":"structural","required":true,"values":["local","zone","level"]}],"recipients":{"input":"targets","target":"entity","cardinality":"many","requires":["alarm.control"],"result":"result","handle":"alarm_handle"}}}"""u8,
        35 => """{"id":"forge.action.map.device_disable","owner":"forge.module.gtfo.map","kind":"action","label":"在一段时长内让电子设备失效","version":"1.0.0","parameters":{"description":"让区域的灯，或玩家的手电筒、界面、地图、生物追踪器，在一段时长内失效，到期或选「恢复」时回到原状。「停用」必须填失效时长，「恢复」不填；设备类别留空表示全部。","summary":"让区域的灯，或玩家的手电筒、界面、地图、生物追踪器，在一段时长内失效，到期或选「恢复」时回到原状。「停用」必须填失效时长，「恢复」不填；设备类别留空表示全部。","summaryEn":"Disables a zone's lights, or a player's flashlight, interface, map and bio tracker, for a set time; they return to how they were when the time runs out or on Restore. Disable needs a duration and Restore takes none; leave the device type empty for all of them.","labelEn":"Disable devices for a while","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","player","logic"],"execution":"presentation","inputs":[{"id":"in","type":"execution"},{"id":"targets","type":"entity","cardinality":"many"},{"id":"device_filter","type":"enum","schema":"device_category","cardinality":"many","optional":true},{"id":"duration","type":"integer","unit":"tick","optional":true}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.map.device_disable","codes":["authority-or-phase","device-category-unavailable","device-disabled","device-filter-unknown","device-not-disabled","device-player-remote","device-receiver-missing","device-refreshed","device-restored","device-switchboard-missing","device-unavailable","duration-out-of-range","environment-zone-missing","native-commit-exception","operation-unsupported","too-many-targets","unsupported-recipient"],"fields":[{"id":"target","type":"entity"},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"},{"id":"target_count","type":"integer"}]}],"parameters":[{"id":"operation","type":"enum","role":"structural","required":true,"values":["disable","restore"]}],"recipients":{"input":"targets","target":"entity","cardinality":"many","requires":["device.emp"],"result":"result"}}}"""u8,
        36 => """{"id":"forge.action.map.door_alarm","owner":"forge.module.gtfo.map","kind":"action","label":"更换门的警报","version":"1.0.0","parameters":{"description":"把还没被拉过的扫描门换成关卡里另一套扫描，或换回门原来的警报；门上的文字跟着变。","summary":"把还没被拉过的扫描门换成关卡里另一套扫描，或换回门原来的警报；门上的文字跟着变。","summaryEn":"Swaps the scan on a door nobody has started yet for another scan placed in the level, or puts the door's own alarm back; the door's text follows.","labelEn":"Change a door's alarm","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"doors","type":"entity","cardinality":"many","entityKinds":["gtfo.map_object.door"]},{"id":"scan","type":"resource","resourceKind":"chained-puzzle","schema":"forge.resource.chained-puzzle","optional":true}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.map.door_alarm","codes":["alarm-ambiguous","alarm-not-found","alarm-resource-not-chained-puzzle","alarm-unavailable","authority-or-phase","door-alarm-already-pulled","door-alarm-already-set","door-alarm-no-scan","door-alarm-replaced","door-alarm-restored","door-alarm-unknown-operation","door-identity-mismatch","door-no-lock-component","native-commit-exception","readback-unconfirmed","resource-id-empty","scan-resource-missing","too-many-targets","unsupported-recipient"],"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.map_object.door"]},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"},{"id":"target_count","type":"integer"}]}],"parameters":[{"id":"operation","type":"enum","role":"structural","required":false,"values":["replace","restore"]}],"recipients":{"input":"doors","target":"entity","cardinality":"many","requires":["door.lock"],"result":"result"}}}"""u8,
        37 => """{"id":"forge.action.map.door_lock","owner":"forge.module.gtfo.map","kind":"action","label":"上锁 / 解锁门","version":"1.0.0","parameters":{"description":"给门上锁或解锁。","summary":"给门上锁或解锁。","summaryEn":"Locks or unlocks a door.","labelEn":"Lock or unlock door","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"doors","type":"entity","cardinality":"many","entityKinds":["gtfo.map_object.door"]}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.map.door_lock","codes":["authority-or-phase","door-already-locked","door-identity-mismatch","door-lock-already-ready","door-lock-issued","door-lock-key-missing","door-no-lock-component","door-no-sync-component","door-not-locked","door-unknown-lock-operation","door-unlock-issued","native-commit-exception","too-many-targets","unsupported-recipient"],"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.map_object.door"]},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"},{"id":"target_count","type":"integer"}]}],"parameters":[{"id":"operation","type":"enum","role":"structural","required":false,"values":["lock","unlock"]}],"recipients":{"input":"doors","target":"entity","cardinality":"many","requires":["door.lock"],"result":"result"}}}"""u8,
        38 => """{"id":"forge.action.map.door_open","owner":"forge.module.gtfo.map","kind":"action","label":"开门或关门","version":"1.0.0","parameters":{"description":"请求打开或关上门。","summary":"请求打开或关上门。","summaryEn":"Asks a door to open or close.","labelEn":"Open or close a door","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"doors","type":"entity","cardinality":"many","entityKinds":["gtfo.map_object.door"]}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.map.door_open","codes":["authority-or-phase","door-already-closed","door-already-open","door-close-issued","door-closed-broken","door-destroyed","door-force-unsupported","door-identity-mismatch","door-interaction-not-allowed","door-locked","door-open-issued","door-unavailable","door-unknown-policy","native-commit-exception","too-many-targets","unsupported-recipient"],"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.map_object.door"]},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"},{"id":"target_count","type":"integer"}]}],"parameters":[{"id":"operation","type":"enum","role":"structural","required":false,"values":["open","close"]},{"id":"bypass_policy","type":"enum","role":"structural","required":false,"values":["respect","force"]}],"recipients":{"input":"doors","target":"entity","cardinality":"many","requires":["door.control"],"result":"result"}}}"""u8,
        39 => """{"id":"forge.action.map.expedition_end","owner":"forge.module.gtfo.map","kind":"action","label":"结束远征","version":"1.0.0","parameters":{"description":"以选定的结局结束远征：立即通关、全队倒地也算通关，或立即判失败；对全队生效，玩家可以不接；接了也只作为结果里的目标。","summary":"以选定的结局结束远征：立即通关、全队倒地也算通关，或立即判失败；对全队生效，玩家可以不接；接了也只作为结果里的目标。","summaryEn":"Ends the expedition with the chosen outcome: win now, win even if the whole team goes down, or fail now. It applies to everyone, so the player can be left unconnected; a connected player only names the result row.","labelEn":"End the expedition","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"participants","type":"entity","entityKinds":["gtfo.player"],"optional":true}],"outputs":[{"id":"next","type":"execution"},{"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.player"]},{"id":"status","schema":"execution_outcome","type":"enum"},{"id":"committed","schema":"commit_state","type":"enum"},{"id":"code","type":"string"},{"id":"target_count","type":"integer"}],"id":"result","schema":"forge.result.map.expedition_end","codes":["authority-or-phase","expedition-ending-unknown","expedition-fail-issued","expedition-instant-win-issued","expedition-win-on-death-issued","map-session-unavailable","native-commit-exception"],"type":"result"}],"parameters":[{"id":"ending","type":"enum","role":"structural","required":true,"values":["instant_win","win_on_death","fail"]}],"recipients":{"input":"participants","target":"entity","cardinality":"one","requires":["expedition.end"],"result":"result"}}}"""u8,
        40 => """{"id":"forge.action.map.extraction_enable","owner":"forge.module.gtfo.map","kind":"action","label":"设置撤离可用状态","version":"1.0.0","parameters":{"description":"把整层自己的出口条件装上或卸下。","summary":"把整层自己的出口条件装上或卸下。","summaryEn":"Arms or disarms a layer's own extraction win condition.","labelEn":"Set extraction enabled","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"extractions","type":"entity","cardinality":"many","entityKinds":["gtfo.level_object"]},{"id":"enabled","type":"boolean"}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.map.extraction_enable","fields":[{"id":"target","type":"entity","entityKinds":["gtfo.level_object"]},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"},{"id":"target_count","type":"integer"}],"codes":["authority-or-phase","extraction-enabled-required","extraction-native-readback-unconfirmed","extraction-target-missing","native-commit-exception","objective-unavailable","too-many-targets"]}],"parameters":[],"recipients":{"input":"extractions","target":"entity","cardinality":"many","requires":["extraction.control"],"result":"result"}}}"""u8,
        41 => """{"id":"forge.action.map.extraction_move","owner":"forge.module.gtfo.map","kind":"action","label":"移动撤离点","version":"1.0.0","parameters":{"description":"把撤离扫描搬到新位置，标记和目标文字跟着改；已经开始或完成的扫描不能搬。","summary":"把撤离扫描搬到新位置，标记和目标文字跟着改；已经开始或完成的扫描不能搬。","summaryEn":"Moves the extraction scan, its marker and the objective's zone text to a new point. A scan already started or finished cannot move.","labelEn":"Move extraction","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"extraction","type":"entity","entityKinds":["gtfo.level_object"]},{"id":"position","type":"vector3","unit":"m"}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.map.extraction_move","fields":[{"id":"target","type":"entity","entityKinds":["gtfo.level_object"]},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"},{"id":"target_count","type":"integer"}],"codes":["authority-or-phase","extraction-move-unconfirmed","extraction-moved","extraction-position-off-level","extraction-position-required","extraction-scan-finished","extraction-scan-running","extraction-scan-unsupported","extraction-target-missing","native-commit-exception","objective-unavailable"]}],"parameters":[],"recipients":{"input":"extraction","target":"entity","cardinality":"one","requires":["extraction.control"],"result":"result"}}}"""u8,
        42 => """{"id":"forge.action.map.generator_reset","owner":"forge.module.gtfo.map","kind":"action","label":"重置发电机","version":"1.0.0","parameters":{"description":"把发电机恢复到未供电状态并取出电池。","summary":"把发电机恢复到未供电状态并取出电池。","summaryEn":"Returns a generator to unpowered and takes its cell out.","labelEn":"Reset generator","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"cardinality":"many","entityKinds":["gtfo.map_object"],"id":"generators","type":"entity"}],"outputs":[{"id":"next","type":"execution"},{"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.map_object"]},{"id":"status","schema":"execution_outcome","type":"enum"},{"id":"committed","schema":"commit_state","type":"enum"},{"id":"code","type":"string"},{"id":"target_count","type":"integer"}],"id":"result","schema":"forge.result.map.generator_reset","type":"result","codes":["authority-or-phase","generator-already-unpowered","generator-reset","generator-reset-not-reached","generator-reset-target-missing","native-commit-exception","too-many-targets","unsupported-recipient"]}],"parameters":[],"recipients":{"cardinality":"many","input":"generators","requires":["forge.module.gtfo.map.generator.reset"],"result":"result","target":"entity"}}}"""u8,
        43 => """{"id":"forge.action.map.interaction_state","owner":"forge.module.gtfo.map","kind":"action","label":"设置地图对象的可交互状态","version":"1.0.0","parameters":{"description":"设置地图对象的可交互状态：整体启用或停用，门的开门与钥匙卡与撬锁与消息四项可以单独开关，以及终端休眠并移出使用者。","summary":"设置地图对象的可交互状态：整体启用或停用，门的开门与钥匙卡与撬锁与消息四项可以单独开关，以及终端休眠并移出使用者。","summaryEn":"Sets what a map object allows: overall enable or disable, or one of a door's four own interactions; a terminal sleeps and ejects its user.","labelEn":"Set map-object interaction state","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"cardinality":"many","entityKinds":["gtfo.map_object"],"id":"targets","type":"entity"}],"outputs":[{"id":"next","type":"execution"},{"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.map_object"]},{"id":"status","schema":"execution_outcome","type":"enum"},{"id":"committed","schema":"commit_state","type":"enum"},{"id":"code","type":"string"},{"id":"target_count","type":"integer"}],"id":"result","schema":"forge.result.map.interaction_state","codes":["authority-or-phase","door-interaction-ledger-full","door-interaction-unreadable","door-interactions-disabled","door-interactions-enabled","map-state-interaction-part","map-state-readback-pending","map-state-unknown-interaction","map-state-unknown-operation","map-state-unsupported-recipient","native-commit-exception","terminal-awake","terminal-sleeping","too-many-targets"],"type":"result"}],"parameters":[{"id":"operation","required":true,"role":"structural","type":"enum","values":["enable","disable"]},{"id":"interaction","type":"enum","role":"structural","required":false,"values":["all","open","use_key","hacking","custom_message"]}],"recipients":{"cardinality":"many","input":"targets","requires":["map.interaction_state"],"result":"result","target":"entity"}}}"""u8,
        44 => """{"id":"forge.action.map.item_remove","owner":"forge.module.gtfo.map","kind":"action","label":"移除物品","version":"1.0.0","parameters":{"description":"移除地图里已生成的物品。","summary":"移除地图里已生成的物品。","summaryEn":"Removes items that were spawned in the map.","labelEn":"Remove item","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"cardinality":"many","entityKinds":["gtfo.level_object"],"id":"items","type":"entity"}],"outputs":[{"id":"next","type":"execution"},{"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.level_object"]},{"id":"status","schema":"execution_outcome","type":"enum"},{"id":"committed","schema":"commit_state","type":"enum"},{"id":"code","type":"string"},{"id":"target_count","type":"integer"}],"id":"result","schema":"forge.result.map.item_remove","type":"result","codes":["authority-or-phase","item-remove-level-item-unsupported","item-remove-not-gone","item-remove-target-missing","item-removed","native-commit-exception","too-many-targets","unsupported-recipient"]}],"parameters":[],"recipients":{"cardinality":"many","input":"items","requires":["forge.module.gtfo.map.item.remove"],"result":"result","target":"entity"}}}"""u8,
        45 => """{"id":"forge.action.map.item_spawn","owner":"forge.module.gtfo.map","kind":"action","label":"生成物品","version":"1.0.0","parameters":{"description":"在指定位置生成一件物品。","summary":"在指定位置生成一件物品。","summaryEn":"Spawns one item at a position.","labelEn":"Spawn item","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"item","type":"resource","resourceKind":"item","schema":"forge.resource.item"},{"id":"position","type":"vector3"},{"id":"rotation","type":"vector3"}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.map.item_spawn","codes":["authority-or-phase","item-block-missing","item-mode-missing","item-mode-unknown","item-pose-invalid","item-position-no-course-node","item-resource-required","item-spawn-refused","item-spawn-result-unavailable","item-spawned","items-not-ready","native-commit-exception"],"fields":[{"id":"target","type":"resource","resourceKind":"item","schema":"forge.resource.item"},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"},{"id":"spawned","type":"entity","nullable":true}]},{"id":"spawned","type":"entity","nullable":true,"entityKinds":["gtfo.level_object"]}],"parameters":[{"id":"mode","type":"enum","role":"structural","required":true,"values":["first_person","third_person","pickup","instance"]}],"recipients":{"input":"item","target":"resource","cardinality":"one","requires":["spawn.item"],"result":"result"}}}"""u8,
        46 => """{"id":"forge.action.map.object_visibility","owner":"forge.module.gtfo.map","kind":"action","label":"显示或隐藏放置物","version":"1.0.0","parameters":{"description":"让放置的模型或交互点出现或消失。隐藏的交互点不能再用，重新显示后恢复原样；所有玩家看到的一致。","summary":"让放置的模型或交互点出现或消失。隐藏的交互点不能再用，重新显示后恢复原样；所有玩家看到的一致。","summaryEn":"Makes placed models or interaction points appear or disappear. A hidden interaction point cannot be used until it is shown again; every player sees the same.","labelEn":"Show or hide placed objects","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"cardinality":"many","entityKinds":["gtfo.map_object"],"id":"targets","type":"entity"}],"outputs":[{"id":"next","type":"execution"},{"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.map_object"]},{"id":"status","schema":"execution_outcome","type":"enum"},{"id":"committed","schema":"commit_state","type":"enum"},{"id":"code","type":"string"},{"id":"target_count","type":"integer"}],"id":"result","schema":"forge.result.map.object_visibility","codes":["authority-or-phase","map-state-readback-pending","map-state-unknown-operation","map-state-unsupported-recipient","native-commit-exception","too-many-targets"],"type":"result"}],"parameters":[{"id":"operation","required":true,"role":"structural","type":"enum","values":["show","hide"]}],"recipients":{"cardinality":"many","input":"targets","requires":["map.object_visibility"],"result":"result","target":"entity"}}}"""u8,
        47 => """{"id":"forge.action.map.objective_phase","owner":"forge.module.gtfo.map","kind":"action","label":"完成或推进目标","version":"1.0.0","parameters":{"description":"切换任务目标的阶段。","summary":"切换任务目标的阶段。","summaryEn":"Moves an objective to another phase.","labelEn":"Complete or advance an objective","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"objectives","type":"resource","resourceKind":"objective","schema":"forge.resource.objective"},{"id":"phase","type":"string"},{"id":"wave_index","type":"integer","optional":true},{"id":"wave_progress","type":"number","optional":true}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.map.objective_phase","codes":["authority-or-phase","objective-chain-completion-unconfirmed","objective-event-step-unsupported","objective-layer-unknown","objective-phase-issued","objective-phase-unknown","objective-reactor-target-ambiguous","objective-reactor-wave-out-of-range","objective-reactor-wave-table-unavailable","objective-reactor-wave-unconfirmed","objective-target-shape-unsupported","objective-target-unsupported","objective-unavailable","objective-unknown-target","objective-wave-state","objective-win-condition-issued"],"fields":[{"id":"target","type":"resource","resourceKind":"objective","schema":"forge.resource.objective"},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"}]}],"parameters":[{"id":"chain","type":"integer","role":"structural","required":true},{"id":"event_break_index","type":"integer","role":"structural","required":false},{"id":"event_index","type":"integer","role":"structural","required":false}],"recipients":{"input":"objectives","target":"resource","cardinality":"one","requires":["objective.phase"],"result":"result"}}}"""u8,
        48 => """{"id":"forge.action.map.objective_progress","owner":"forge.module.gtfo.map","kind":"action","label":"推进目标进度","version":"1.0.0","parameters":{"description":"按指定步数推进进度型目标。","summary":"按指定步数推进进度型目标。","summaryEn":"Advances a progression objective by the requested number of steps.","labelEn":"Advance objective progress","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"objectives","type":"resource","resourceKind":"objective","schema":"forge.resource.objective"},{"id":"steps","type":"integer"}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.map.objective_progress","codes":["authority-or-phase","native-commit-exception","objective-layer-unknown","objective-progress-issued","objective-steps-invalid","objective-target-unsupported","objective-unavailable"],"fields":[{"id":"target","type":"resource","resourceKind":"objective","schema":"forge.resource.objective"},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"},{"id":"layer","type":"string"},{"id":"steps","type":"integer"}]}],"parameters":[],"recipients":{"input":"objectives","target":"resource","cardinality":"one","requires":["objective.progress"],"result":"result"}}}"""u8,
        49 => """{"id":"forge.action.map.objective_state","owner":"forge.module.gtfo.map","kind":"action","label":"修改目标状态","version":"1.0.0","parameters":{"description":"改变任务目标的状态。","summary":"改变任务目标的状态。","summaryEn":"Changes an objective's state.","labelEn":"Change objective state","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"objectives","type":"resource","resourceKind":"objective","schema":"forge.resource.objective"},{"id":"state","type":"string"}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.map.objective_state","codes":["authority-or-phase","objective-discover-issued","objective-exit-wave-issued","objective-extra-time-issued","objective-extra-time-unsupported","objective-item-id-unsupported","objective-item-solved-issued","objective-layer-unknown","objective-solve-on-death-issued","objective-start-issued","objective-state-unknown","objective-sub-objective-issued","objective-sub-objective-unknown","objective-sub-objective-unsupported","objective-target-shape-unsupported","objective-target-unsupported","objective-unavailable","objective-unknown-target"],"fields":[{"id":"target","type":"resource","resourceKind":"objective","schema":"forge.resource.objective"},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"}]}],"parameters":[{"id":"chain","type":"integer","role":"structural","required":true},{"id":"sub_objective","type":"integer","role":"structural","required":false},{"id":"item_id","type":"integer","role":"structural","required":false},{"id":"extra_time","type":"number","role":"structural","required":false}],"recipients":{"input":"objectives","target":"resource","cardinality":"one","requires":["objective.state"],"result":"result"}}}"""u8,
        50 => """{"id":"forge.action.map.objective_timer","owner":"forge.module.gtfo.map","kind":"action","label":"目标倒计时加时或重置","version":"1.0.0","parameters":{"description":"给目标倒计时加时间，或者把它重置回起点。","summary":"给目标倒计时加时间，或者把它重置回起点。","summaryEn":"Adds time to the objective countdown, or puts it back to the start.","labelEn":"Add to or reset the objective timer","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"objectives","type":"resource","resourceKind":"objective","schema":"forge.resource.objective"},{"id":"seconds","type":"number","unit":"tick"}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.map.objective_timer","codes":["authority-or-phase","map-session-unavailable","native-commit-exception","objective-target-unsupported","objective-timer-issued","objective-timer-operation-unknown","objective-timer-seconds-invalid"],"fields":[{"id":"target","type":"resource","resourceKind":"objective","schema":"forge.resource.objective"},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"}]}],"parameters":[{"id":"operation","type":"enum","role":"structural","required":true,"values":["add","reset"]}],"recipients":{"input":"objectives","target":"resource","cardinality":"one","requires":["objective.timer"],"result":"result"}}}"""u8,
        51 => """{"id":"forge.action.map.power_state","owner":"forge.module.gtfo.map","kind":"action","label":"区域或全关断电与来电","version":"1.0.0","parameters":{"description":"把选中区域的灯光切到断电或来电状态，可一次选多个区域；开为来电，关为断电。这张卡只切区域的灯光供电，不另外控制门和终端。","summary":"把选中区域的灯光切到断电或来电状态，可一次选多个区域；开为来电，关为断电。这张卡只切区域的灯光供电，不另外控制门和终端。","summaryEn":"Switches the chosen zones' lights to blackout or powered, several zones at once: on restores power, off cuts it. This card only changes the zone's light power and does not control doors or terminals separately.","labelEn":"Turn power off or on","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"zones","type":"entity","cardinality":"many","entityKinds":["gtfo.zone"]},{"id":"enabled","type":"boolean"}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.map.power_state","codes":["already-in-state","authority-or-phase","native-commit-exception","power-cut","power-enabled-required","power-environment-unavailable","power-restored","power-target-unsupported","power-zone-missing","readback-unconfirmed","too-many-targets"],"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.zone"]},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"},{"id":"target_count","type":"integer"}]}],"parameters":[],"recipients":{"input":"zones","target":"entity","cardinality":"many","requires":["power.state"],"result":"result"}}}"""u8,
        52 => """{"id":"forge.action.map.reactor_verify","owner":"forge.module.gtfo.map","kind":"action","label":"完成反应堆验证","version":"1.0.0","parameters":{"description":"让反应堆当前等待验证的这一波直接通过，和输入正确的验证码效果相同。","summary":"让反应堆当前等待验证的这一波直接通过，和输入正确的验证码效果相同。","summaryEn":"Passes the wave the reactor is waiting on, the same as typing the correct code.","labelEn":"Complete reactor verification","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"objectives","type":"resource","resourceKind":"objective","schema":"forge.resource.objective"}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.map.reactor_verify","codes":["authority-or-phase","objective-layer-unknown","objective-reactor-not-waiting","objective-reactor-target-ambiguous","objective-reactor-verify-unconfirmed","objective-target-shape-unsupported","objective-target-unsupported","objective-unavailable","objective-unknown-target"],"fields":[{"id":"target","type":"resource","resourceKind":"objective","schema":"forge.resource.objective"},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"}]}],"parameters":[{"id":"chain","type":"integer","role":"structural","required":true}],"recipients":{"input":"objectives","target":"resource","cardinality":"one","requires":["objective.state"],"result":"result"}}}"""u8,
        53 => """{"id":"forge.action.map.scan_state","owner":"forge.module.gtfo.map","kind":"action","label":"启动、强制完成或重置扫描","version":"1.0.0","parameters":{"description":"启动、强制完成或重置一个扫描。要按门或区域拉起、解除警报并能读回，用「开始 / 关闭警报」。","summary":"启动、强制完成或重置一个扫描。要按门或区域拉起、解除警报并能读回，用「开始 / 关闭警报」。","summaryEn":"Starts, force-completes or resets a scan. To raise or clear an alarm by door or zone and read it back, use Start / stop alarm.","labelEn":"Start, force-complete or reset a scan","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"scan","type":"resource","resourceKind":"chained-puzzle","schema":"forge.resource.chained-puzzle"}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.map.scan_state","codes":["alarm-already-active","alarm-already-solved","alarm-ambiguous","alarm-no-cores","alarm-not-found","alarm-resource-not-chained-puzzle","alarm-unavailable","authority-or-phase","chained-puzzle-manager-unavailable","native-commit-exception","readback-unconfirmed","resource-id-empty","scan-completed","scan-operation-unknown","scan-reset","scan-resource-missing","scan-started"],"fields":[{"id":"target","type":"resource","resourceKind":"chained-puzzle","schema":"forge.resource.chained-puzzle"},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"}]}],"parameters":[{"id":"mode","type":"enum","role":"structural","required":true,"values":["start","force_complete","reset"]}],"recipients":{"input":"scan","target":"resource","cardinality":"one","requires":["scan.control"],"result":"result"}}}"""u8,
        54 => """{"id":"forge.action.map.set_model_position","owner":"forge.module.gtfo.map","kind":"action","label":"设置模型位置","version":"1.0.0","parameters":{"description":"沿模型初始摆放时的自身 X、Y、Z 轴移动放置模型。可只填写需要的轴并选择增量或设为；用时为 0 时立即改变，大于 0 时线性移动，再次触发会从当前位置重新开始。","summary":"沿模型初始摆放时的自身 X、Y、Z 轴移动放置模型。可只填写需要的轴并选择增量或设为；用时为 0 时立即改变，大于 0 时线性移动，再次触发会从当前位置重新开始。","summaryEn":"Move placed models along their own X, Y and Z axes from their initial placement. Set any axes and choose Add or Set; zero seconds applies immediately, while a longer change moves linearly and restarts from the current position when triggered again.","labelEn":"Set model position","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"models","type":"entity","entityKinds":["gtfo.map_object"],"cardinality":"many"},{"id":"x","type":"number","unit":"m","optional":true},{"id":"y","type":"number","unit":"m","optional":true},{"id":"z","type":"number","unit":"m","optional":true},{"id":"duration","type":"number","unit":"tick","minimum":0}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.map.set_model_position","fields":[{"id":"target","type":"entity","entityKinds":["gtfo.map_object"]},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"},{"id":"target_count","type":"integer"}],"codes":["authority-or-phase","model-position-updated","model-transform-axis-required","model-transform-commit-failed","model-transform-duration-invalid","model-transform-mode-invalid","model-transform-target-missing","model-transform-value-invalid","too-many-targets","transition-restarted","transition-started","unsupported-recipient"]}],"parameters":[{"id":"mode","type":"enum","role":"structural","required":false,"values":["increment","set"]}],"recipients":{"input":"models","target":"entity","cardinality":"many","requires":["map.placed_model.position"],"result":"result"}}}"""u8,
        55 => """{"id":"forge.action.map.set_model_rotation","owner":"forge.module.gtfo.map","kind":"action","label":"设置模型转动","version":"1.0.0","parameters":{"description":"让放置模型绕自身 X、Y、Z 轴转动，以初始朝向为基准。可只填写需要的轴并选择增量或设为；用时为 0 时立即改变，大于 0 时线性转动，再次触发会从当前朝向重新开始。","summary":"让放置模型绕自身 X、Y、Z 轴转动，以初始朝向为基准。可只填写需要的轴并选择增量或设为；用时为 0 时立即改变，大于 0 时线性转动，再次触发会从当前朝向重新开始。","summaryEn":"Turn placed models around their own X, Y and Z axes from their initial rotation. Set any axes and choose Add or Set; zero seconds applies immediately, while a longer change turns linearly and restarts from the current rotation when triggered again.","labelEn":"Set model rotation","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"models","type":"entity","entityKinds":["gtfo.map_object"],"cardinality":"many"},{"id":"x","type":"number","unit":"deg","optional":true},{"id":"y","type":"number","unit":"deg","optional":true},{"id":"z","type":"number","unit":"deg","optional":true},{"id":"duration","type":"number","unit":"tick","minimum":0}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.map.set_model_rotation","fields":[{"id":"target","type":"entity","entityKinds":["gtfo.map_object"]},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"},{"id":"target_count","type":"integer"}],"codes":["authority-or-phase","model-rotation-updated","model-transform-axis-required","model-transform-commit-failed","model-transform-duration-invalid","model-transform-mode-invalid","model-transform-target-missing","model-transform-value-invalid","too-many-targets","transition-restarted","transition-started","unsupported-recipient"]}],"parameters":[{"id":"mode","type":"enum","role":"structural","required":false,"values":["increment","set"]}],"recipients":{"input":"models","target":"entity","cardinality":"many","requires":["map.placed_model.rotation"],"result":"result"}}}"""u8,
        56 => """{"id":"forge.action.map.set_model_scale","owner":"forge.module.gtfo.map","kind":"action","label":"设置模型缩放","version":"1.0.0","parameters":{"description":"沿模型自身 X、Y、Z 轴调整大小，以初始大小为基准。可只填写需要的轴并选择增量或设为；用时为 0 时立即改变，大于 0 时线性缩放，再次触发会从当前大小重新开始。","summary":"沿模型自身 X、Y、Z 轴调整大小，以初始大小为基准。可只填写需要的轴并选择增量或设为；用时为 0 时立即改变，大于 0 时线性缩放，再次触发会从当前大小重新开始。","summaryEn":"Resize placed models on their own X, Y and Z axes relative to their initial size. Set any axes and choose Add or Set; zero seconds applies immediately, while a longer change scales linearly and restarts from the current size when triggered again.","labelEn":"Set model scale","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"models","type":"entity","entityKinds":["gtfo.map_object"],"cardinality":"many"},{"id":"x","type":"number","unit":"ratio","optional":true},{"id":"y","type":"number","unit":"ratio","optional":true},{"id":"z","type":"number","unit":"ratio","optional":true},{"id":"duration","type":"number","unit":"tick","minimum":0}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.map.set_model_scale","fields":[{"id":"target","type":"entity","entityKinds":["gtfo.map_object"]},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"},{"id":"target_count","type":"integer"}],"codes":["authority-or-phase","model-scale-updated","model-transform-axis-required","model-transform-commit-failed","model-transform-duration-invalid","model-transform-mode-invalid","model-transform-target-missing","model-transform-value-invalid","too-many-targets","transition-restarted","transition-started","unsupported-recipient"]}],"parameters":[{"id":"mode","type":"enum","role":"structural","required":false,"values":["increment","set"]}],"recipients":{"input":"models","target":"entity","cardinality":"many","requires":["map.placed_model.scale"],"result":"result"}}}"""u8,
        57 => """{"id":"forge.action.map.terminal_command","owner":"forge.module.gtfo.map","kind":"action","label":"让终端执行一条命令","version":"1.0.0","parameters":{"description":"让终端执行一条允许的命令；终端收到命令才算成功。","summary":"让终端执行一条允许的命令；终端收到命令才算成功。","summaryEn":"Has a terminal run one allowed command; it succeeds once the terminal receives it.","labelEn":"Run a terminal command","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"terminals","type":"entity","cardinality":"many","entityKinds":["gtfo.map_object.terminal"]},{"id":"command","type":"string"},{"id":"arguments","type":"string"}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.map.terminal_command","codes":["authority-or-phase","native-commit-exception","terminal-command-empty","terminal-command-not-allowed","terminal-command-sent","terminal-command-unknown","terminal-identity-mismatch","terminal-interpreter-unavailable","terminal-manager-unavailable","terminal-unavailable","too-many-targets","unsupported-recipient"],"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.map_object.terminal"]},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"},{"id":"target_count","type":"integer"}]}],"parameters":[],"recipients":{"input":"terminals","target":"entity","cardinality":"many","requires":["terminal.command"],"result":"result"}}}"""u8,
        58 => """{"id":"forge.action.map.terminal_content","owner":"forge.module.gtfo.map","kind":"action","label":"增删终端指令与日志","version":"1.0.0","parameters":{"description":"运行期给终端增删一条命令或日志文件；命令执行后可以发出具名事件。","summary":"运行期给终端增删一条命令或日志文件；命令执行后可以发出具名事件。","summaryEn":"Adds or edits one terminal command or log file at runtime; a command can emit a named event when it runs.","labelEn":"Edit terminal commands and logs","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"cardinality":"many","entityKinds":["gtfo.map_object.terminal"],"id":"terminals","type":"entity"},{"id":"text","optional":true,"type":"string"}],"outputs":[{"id":"next","type":"execution"},{"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.map_object.terminal"]},{"id":"status","schema":"execution_outcome","type":"enum"},{"id":"committed","schema":"commit_state","type":"enum"},{"id":"code","type":"string"},{"id":"target_count","type":"integer"}],"id":"result","schema":"forge.result.map.terminal_content","codes":["authority-or-phase","map-runtime-host-missing","native-commit-exception","player-text-language-missing","player-text-language-unavailable","terminal-content-command-absent","terminal-content-command-added-recorded","terminal-content-command-already-hidden","terminal-content-command-already-shown","terminal-content-command-conflict","terminal-content-command-hidden","terminal-content-command-name-invalid","terminal-content-command-present-recorded","terminal-content-command-removed","terminal-content-command-shown","terminal-content-kind-unknown","terminal-content-log-absent-recorded","terminal-content-log-added-recorded","terminal-content-log-body-required","terminal-content-log-conflict","terminal-content-log-hidden-recorded","terminal-content-log-present-recorded","terminal-content-log-removed-recorded","terminal-content-log-shown-recorded","terminal-content-log-table-unavailable","terminal-content-name-required","terminal-content-number-required","terminal-content-operation-unknown","terminal-content-rule-unknown","terminal-content-visibility-unconfirmed","terminal-content-write-unconfirmed","terminal-identity-mismatch","terminal-interpreter-unavailable","terminal-ledger-full","terminal-ledger-unavailable","terminal-unavailable","text-resource-missing","too-many-targets","unsupported-recipient"],"type":"result"}],"parameters":[{"id":"kind","required":true,"role":"structural","type":"enum","values":["command","log"]},{"id":"operation","required":true,"role":"structural","type":"enum","values":["add","remove","show","hide"]},{"id":"slot","required":false,"role":"structural","type":"integer"},{"id":"name","required":false,"role":"structural","type":"string"},{"id":"rule","required":false,"role":"structural","type":"enum","values":["normal","only_once","only_once_delete"]},{"id":"sound","required":false,"role":"structural","type":"integer"}],"recipients":{"cardinality":"many","input":"terminals","requires":["terminal.content"],"result":"result","target":"entity"}}}"""u8,
        59 => """{"id":"forge.action.map.terminal_output","owner":"forge.module.gtfo.map","kind":"action","label":"终端打印一行文字","version":"1.0.0","parameters":{"description":"往终端上打印一段文字（可以用中英双语文本）。","summary":"往终端上打印一段文字（可以用中英双语文本）。","summaryEn":"Prints a line onto a terminal (a stored text shows in each player’s language).","labelEn":"Print to terminal","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"terminals","type":"entity","cardinality":"many","entityKinds":["gtfo.map_object.terminal"]},{"id":"text","type":"string","optional":true},{"id":"text_id","type":"resource","resourceKind":"text","schema":"forge.resource.text","optional":true}],"outputs":[{"id":"next","type":"execution"},{"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.map_object.terminal"]},{"id":"status","schema":"execution_outcome","type":"enum"},{"id":"committed","schema":"commit_state","type":"enum"},{"id":"code","type":"string"},{"id":"target_count","type":"integer"}],"id":"result","schema":"forge.result.map.terminal_output","codes":["authority-or-phase","map-runtime-host-missing","native-commit-exception","player-text-language-missing","player-text-language-unavailable","terminal-identity-mismatch","terminal-ledger-full","terminal-ledger-unavailable","terminal-line-printed-recorded","terminal-severity-unknown","terminal-text-empty","terminal-unavailable","text-resource-missing","too-many-targets","unsupported-recipient"],"type":"result"}],"parameters":[{"id":"severity","type":"enum","role":"structural","required":true,"values":["info","warning","error"]}],"recipients":{"input":"terminals","target":"entity","cardinality":"many","requires":["terminal.output"],"result":"result"}}}"""u8,
        60 => """{"id":"forge.action.map.timed_round_time","owner":"forge.module.gtfo.map","kind":"action","label":"定时终端本轮加减时间","version":"1.0.0","parameters":{"description":"给定时终端当前这一轮加或减时间；减时间时不会低于设定的下限。","summary":"给定时终端当前这一轮加或减时间；减时间时不会低于设定的下限。","summaryEn":"Adds or removes time on the current timed-terminal round; removing never goes below the floor you set.","labelEn":"Add or remove time on the timed-terminal round","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"objectives","type":"resource","resourceKind":"objective","schema":"forge.resource.objective"},{"id":"seconds","type":"number","unit":"tick"},{"id":"minimum_seconds","type":"number","unit":"tick"}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.map.timed_round_time","codes":["authority-or-phase","objective-layer-unknown","objective-target-unsupported","objective-timed-round-not-running"],"fields":[{"id":"target","type":"resource","resourceKind":"objective","schema":"forge.resource.objective"},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"}]}],"parameters":[{"id":"chain","type":"integer","role":"structural","required":true}],"recipients":{"input":"objectives","target":"resource","cardinality":"one","requires":["objective.timer"],"result":"result"}}}"""u8,
        61 => """{"id":"forge.action.map.trigger_zone_movement","owner":"forge.module.gtfo.map","kind":"action","label":"移动触发区","version":"1.0.0","parameters":{"description":"开始、暂停、继续或回到路线起点；没有路线时明确拒绝。","summary":"开始、暂停、继续或回到路线起点；没有路线时明确拒绝。","summaryEn":"Start, pause, resume or reset a trigger zone route; zones without a route return a refusal.","labelEn":"Move trigger zones","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"zones","type":"entity","entityKinds":["gtfo.map_object"],"cardinality":"many"}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.map.trigger_zone_movement","codes":["authority-or-phase","completed","native-commit-exception","too-many-targets","trigger-zone-input","trigger-zone-missing","trigger-zone-route-missing"],"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.map_object"]},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"}]}],"parameters":[{"id":"mode","type":"enum","role":"structural","required":true,"values":["start","pause","resume","reset"]}],"recipients":{"input":"zones","target":"entity","cardinality":"many","requires":[],"result":"result"}}}"""u8,
        62 => """{"id":"forge.action.map.trigger_zone_resize","owner":"forge.module.gtfo.map","kind":"action","label":"改变触发区大小","version":"1.0.0","parameters":{"description":"把点名的触发区在给定时长内变到给定尺寸；时长为零时立即改变。","summary":"把点名的触发区在给定时长内变到给定尺寸；时长为零时立即改变。","summaryEn":"Resizes the named trigger zones over the given time; zero applies at once.","labelEn":"Resize trigger zones","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"zones","type":"entity","entityKinds":["gtfo.map_object"],"cardinality":"many"},{"id":"size","type":"vector3","unit":"m"},{"id":"duration","type":"number","unit":"tick"}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.map.trigger_zone_resize","codes":["authority-or-phase","completed","native-commit-exception","too-many-targets","trigger-zone-input","trigger-zone-missing"],"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.map_object"]},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"}]}],"parameters":[],"recipients":{"input":"zones","target":"entity","cardinality":"many","requires":[],"result":"result"}}}"""u8,
        63 => """{"id":"forge.action.map.trigger_zone_state","owner":"forge.module.gtfo.map","kind":"action","label":"开关触发区","version":"1.0.0","parameters":{"description":"分别开关检测与显示范围；可点名多个触发区，或按作者填写的组名操作。","summary":"分别开关检测与显示范围；可点名多个触发区，或按作者填写的组名操作。","summaryEn":"Switch detection and range visibility for selected trigger zones or a named group.","labelEn":"Switch trigger zones","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"zones","type":"entity","entityKinds":["gtfo.map_object"],"cardinality":"many"}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.map.trigger_zone_state","codes":["authority-or-phase","completed","native-commit-exception","too-many-targets","trigger-zone-input","trigger-zone-missing"],"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.map_object"]},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"}]}],"parameters":[{"id":"detect","type":"enum","role":"structural","required":true,"values":["on","off","unchanged"]},{"id":"show","type":"enum","role":"structural","required":true,"values":["show","hide","unchanged"]}],"recipients":{"input":"zones","target":"entity","cardinality":"many","requires":[],"result":"result"}}}"""u8,
        64 => """{"id":"forge.action.map.wave_start","owner":"forge.module.gtfo.map","kind":"action","label":"开始刷怪波次","version":"1.0.0","parameters":{"description":"开始一波具名的敌人。","summary":"开始一波具名的敌人。","summaryEn":"Starts a named wave of enemies.","labelEn":"Start wave","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"wave","type":"resource","resourceKind":"wave","schema":"forge.resource.wave"}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.map.wave_start","codes":["authority-or-phase","handle-unavailable","native-commit-exception","resource-unavailable","stale-handle","wave-course-node-unavailable","wave-host-ambiguous","wave-host-completed","wave-host-reference-unavailable","wave-mastermind-unavailable","wave-member-refused","wave-rejected-by-mastermind","wave-request-unavailable","wave-resource-missing","wave-resource-not-wave","wave-start-already-started","wave-start-not-observed","wave-started"],"fields":[{"id":"target","type":"resource","resourceKind":"wave","schema":"forge.resource.wave"},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"}]},{"id":"wave_handle","type":"handle","handleKind":"effect","lifetime":"encounter"}],"parameters":[],"recipients":{"input":"wave","target":"resource","cardinality":"one","requires":["wave.control"],"result":"result","handle":"wave_handle"}}}"""u8,
        65 => """{"id":"forge.action.map.wave_stop","owner":"forge.module.gtfo.map","kind":"action","label":"停止指定的刷怪波次","version":"1.0.0","parameters":{"description":"停掉一波敌人，还没刷出来的不再刷。","summary":"停掉一波敌人，还没刷出来的不再刷。","summaryEn":"Stops a wave; enemies not yet spawned are cancelled.","labelEn":"Stop wave","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"waves","type":"handle","handleKind":"effect","lifetime":"encounter"}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.map.wave_stop","codes":["authority-or-phase","native-commit-exception","stale-handle","wave-handle-missing","wave-stop-not-observed","wave-stopped"],"fields":[{"id":"target","type":"handle","handleKind":"effect","lifetime":"encounter"},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"}]}],"parameters":[],"recipients":{"input":"waves","target":"handle","cardinality":"one","requires":["wave.control"],"result":"result"}}}"""u8,
        66 => """{"id":"forge.action.map.world_event_condition","owner":"forge.module.gtfo.map","kind":"action","label":"设置世界事件条件","version":"1.0.0","parameters":{"description":"设置或清除一个世界事件条件槽。","summary":"设置或清除一个世界事件条件槽。","summaryEn":"Sets or clears one world-event condition slot.","labelEn":"Set world-event condition","support":"authoring-contract-only"},"graph":{"domains":["map","room","tool","consumable"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"condition_slot","type":"resource","resourceKind":"objective","schema":"forge.resource.objective"}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.map.world_event_condition","fields":[{"id":"target","type":"resource","resourceKind":"objective","schema":"forge.resource.objective"},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"},{"id":"condition","type":"integer"},{"id":"solved","type":"boolean"}],"codes":["authority-or-phase","native-commit-exception","world-event-condition-invalid","world-event-condition-target-invalid","world-event-condition-unavailable","world-event-condition-unconfirmed","world-event-solved-invalid"]}],"parameters":[{"id":"solved","type":"boolean","role":"structural","required":true}],"recipients":{"input":"condition_slot","target":"resource","cardinality":"one","requires":["objective.condition"],"result":"result"}}}"""u8,
        67 => """{"id":"forge.action.player.action_lock","owner":"forge.module.gtfo.player","kind":"action","label":"冻结玩家操作","version":"1.0.0","parameters":{"description":"在一段时长内冻结玩家（不能移动和操作），到期或取消时恢复。","summary":"在一段时长内冻结玩家（不能移动和操作），到期或取消时恢复。","summaryEn":"Freezes the players (no movement or controls) for a duration, and restores them when the effect ends or is cancelled.","labelEn":"Lock player actions","support":"authoring-contract-only"},"graph":{"domains":["map","room","weapon","tool","consumable","player"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"targets","type":"entity","cardinality":"many"},{"id":"duration","type":"integer","unit":"tick"}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.player.action_lock","codes":["action-lock-actions-required","action-lock-actions-unknown","action-lock-duration-invalid","action-lock-requested","action-lock-slot-unavailable","action-lock-unavailable","authority-or-phase","handle-budget","native-commit-exception","receiver-changed-during-commit","too-many-targets","unsupported-recipient"],"fields":[{"id":"target","type":"entity"},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"},{"id":"target_count","type":"integer"}]},{"id":"handle","type":"handle","handleKind":"effect","lifetime":"entity_life"}],"parameters":[{"id":"actions","type":"enum","role":"structural","required":true,"values":["all"]}],"recipients":{"input":"targets","target":"entity","cardinality":"many","requires":["player.input"],"result":"result","handle":"handle"}}}"""u8,
        68 => """{"id":"forge.action.player.dimension","owner":"forge.module.gtfo.map","kind":"action","label":"全队闪入维度或清空维度","version":"1.0.0","parameters":{"description":"把整队闪一下另一个维度，或者清空一个维度。闪入时玩家列表必须是全队；维度 0 是现实，1–20 是各个维度。要把玩家传送进维度，用「传送玩家」并接上维度。","summary":"把整队闪一下另一个维度，或者清空一个维度。闪入时玩家列表必须是全队；维度 0 是现实，1–20 是各个维度。要把玩家传送进维度，用「传送玩家」并接上维度。","summaryEn":"Flashes the team into another dimension, or clears a dimension. A flash needs the whole team in the player list; dimension 0 is reality and 1–20 are the other dimensions. To move players into a dimension, use Teleport player with its dimension.","labelEn":"Flash the team into a dimension, or clear one","support":"authoring-contract-only"},"graph":{"domains":["map","room","player","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"players","type":"entity","cardinality":"many","entityKinds":["gtfo.player"]},{"id":"dimension","type":"integer"}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.player.dimension","codes":["authority-or-phase","dimension-clear-issued","dimension-flash-issued","dimension-index-invalid","dimension-mode-unknown","dimension-player-invalid","dimension-team-required","map-session-unavailable","native-commit-exception","too-many-targets","unsupported-recipient"],"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.player"]},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"},{"id":"target_count","type":"integer"}]}],"parameters":[{"id":"mode","type":"enum","role":"structural","required":true,"values":["flash","clear"]}],"recipients":{"input":"players","target":"entity","cardinality":"many","requires":["player.dimension"],"result":"result"}}}"""u8,
        69 => """{"id":"forge.action.player.down","owner":"forge.module.gtfo.player","kind":"action","label":"让玩家倒地","version":"1.0.0","parameters":{"description":"立刻让目标玩家倒地。救援规则选「不可救起」时，玩家直接死亡。","summary":"立刻让目标玩家倒地。救援规则选「不可救起」时，玩家直接死亡。","summaryEn":"Puts the target players down at once. With rescue set to “cannot be revived”, they die outright.","labelEn":"Down a player","support":"authoring-contract-only"},"graph":{"domains":["map","player","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"cardinality":"many","id":"targets","type":"entity"}],"outputs":[{"id":"next","type":"execution"},{"fields":[{"id":"target","type":"entity"},{"id":"status","schema":"execution_outcome","type":"enum"},{"id":"committed","schema":"commit_state","type":"enum"},{"id":"code","type":"string"},{"id":"target_count","type":"integer"}],"id":"result","schema":"forge.result.player.down","codes":["already-down","authority-or-phase","down-not-observed","health-receiver-owner-mismatch","invalid-health-state","missing-health-receiver","native-commit-exception","not-alive","receiver-changed-during-commit","revive-policy-unsupported","too-many-targets","unsupported-recipient"],"type":"result"}],"parameters":[{"id":"revive_policy","required":true,"role":"structural","type":"enum","values":["allowed","denied"]}],"recipients":{"cardinality":"many","input":"targets","requires":["gtfo.player.health.write"],"result":"result","target":"entity"}}}"""u8,
        70 => """{"id":"forge.action.player.infection_change","owner":"forge.module.gtfo.player","kind":"action","label":"改变感染值","version":"1.0.0","parameters":{"description":"按设为、增加或减少改变感染值。0.1 代表 10 个百分点，可选上限在提交前限制本次变化；增加会被玩家的感染抗性削减，设为和减少直接得到所填的值（仍在 0–1 之内）。","summary":"按设为、增加或减少改变感染值。0.1 代表 10 个百分点，可选上限在提交前限制本次变化；增加会被玩家的感染抗性削减，设为和减少直接得到所填的值（仍在 0–1 之内）。","summaryEn":"Set, add or subtract infection using 0–1 units: 0.1 means 10 percentage points. An optional ceiling limits this request; adding is reduced by the player’s infection resistance, while set and subtract land on exactly the value written (still within 0–1).","labelEn":"Change infection","support":"authoring-contract-only"},"graph":{"domains":["map","room","tool","consumable","player","enemy"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"targets","type":"entity","cardinality":"many","entityKinds":["gtfo.player"]},{"id":"amount","type":"number","unit":"ratio_0_1"},{"id":"cap","type":"number","unit":"ratio_0_1","optional":true}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.player.infection_change","codes":["amount-out-of-range","authority-or-phase","cap-out-of-range","infection-receiver-owner-mismatch","missing-infection-receiver","native-commit-exception","not-alive","operation-unsupported","readback-exception","receiver-changed-during-commit","state-changed-before-commit","too-many-targets","unexpected-infection-readback","unsupported-recipient"],"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.player"]},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"},{"id":"target_count","type":"integer"}]}],"parameters":[{"id":"operation","type":"enum","role":"structural","required":true,"values":["set","add","subtract"],"set":"value_operation"},{"id":"enable_fx","type":"boolean","role":"structural","required":false}],"recipients":{"input":"targets","target":"entity","cardinality":"many","requires":["infection.modify"],"result":"result"}}}"""u8,
        71 => """{"id":"forge.action.player.set_text_language","owner":"forge.module.gtfo.player","kind":"action","label":"设置玩家文字语言","version":"1.0.0","parameters":{"description":"为选中的玩家设置文字语言，或恢复跟随其游戏语言。已经显示的文字会立即刷新。","summary":"为选中的玩家设置文字语言，或恢复跟随其游戏语言。已经显示的文字会立即刷新。","summaryEn":"Choose the text language for selected players, or follow each player’s game language. Visible text refreshes immediately.","labelEn":"Set player text language","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"presentation","inputs":[{"id":"in","type":"execution"},{"id":"recipients","type":"entity","cardinality":"many","entityKinds":["gtfo.player"]},{"id":"language","type":"enum","schema":"text_language_setting"}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.player.set_text_language","fields":[{"id":"target","type":"entity","entityKinds":["gtfo.player"]},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"},{"id":"language","type":"enum","schema":"text_language","nullable":true}],"codes":["native-commit-exception","readback-exception","recipient-not-local","text-language-changed","text-language-invalid","text-language-readback-mismatch","text-language-unavailable","too-many-targets","unsupported-recipient"]}],"parameters":[],"recipients":{"input":"recipients","target":"entity","cardinality":"many","requires":["player.text_language"],"result":"result"}}}"""u8,
        72 => """{"id":"forge.action.player.stamina_change","owner":"forge.module.gtfo.player","kind":"action","label":"增减玩家体力","version":"1.0.0","parameters":{"description":"按设为、增加或减少改变玩家体力；体力是 0 到 1 的比例，超出部分被截断。重置自然回复计时和「战斗中的量」只配合「减少」、且不接上限时使用。","summary":"按设为、增加或减少改变玩家体力；体力是 0 到 1 的比例，超出部分被截断。重置自然回复计时和「战斗中的量」只配合「减少」、且不接上限时使用。","summaryEn":"Sets, adds to or takes from player stamina; stamina is a 0 to 1 ratio and out-of-range amounts are clamped. Restarting the recovery timers and the in-combat amount only work with subtract and no cap.","labelEn":"Change player stamina","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player"],"execution":"owner","inputs":[{"id":"in","type":"execution"},{"entityKinds":["gtfo.player"],"id":"target","type":"entity"},{"id":"amount","type":"number","unit":"ratio_0_1"},{"id":"cap","type":"number","unit":"ratio_0_1","optional":true},{"id":"amount_in_combat","type":"number","unit":"ratio_0_1","optional":true}],"outputs":[{"id":"next","type":"execution"},{"codes":["amount-out-of-range","authority-or-phase","invalid-cap","native-commit-exception","operation-unsupported","owner-not-addressed","stamina-changed","stamina-combat-cost-requires-spend","unsupported-recipient"],"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.player"]},{"id":"status","schema":"execution_outcome","type":"enum"},{"id":"committed","schema":"commit_state","type":"enum"},{"id":"code","type":"string"},{"id":"amount","type":"number"},{"id":"value","type":"number","unit":"ratio_0_1"}],"id":"result","schema":"forge.result.player.stamina_change","type":"result"}],"parameters":[{"id":"operation","required":true,"role":"structural","type":"enum","values":["set","add","subtract"]},{"id":"reset_recovery","type":"boolean","role":"value","required":false},{"id":"reset_recovery_in_combat","type":"boolean","role":"value","required":false}],"recipients":{"cardinality":"one","input":"target","requires":["stamina.modify"],"result":"result","target":"entity"}}}"""u8,
        73 => """{"id":"forge.action.player.teleport","owner":"forge.module.gtfo.player","kind":"action","label":"传送玩家","version":"1.0.0","parameters":{"description":"把玩家传送到一个坐标或本关的传送范围，可以指定朝向，不指定时保持原来的朝向；也可以传送进另一个维度：接上维度、不填位置时落在那个维度的落点上。","summary":"把玩家传送到一个坐标或本关的传送范围，可以指定朝向，不指定时保持原来的朝向；也可以传送进另一个维度：接上维度、不填位置时落在那个维度的落点上。","summaryEn":"Teleports players to a position or to one of this level’s teleport areas, optionally facing a direction (otherwise they keep their facing); with a dimension and no position, they land on that dimension’s landing point.","labelEn":"Teleport player","support":"authoring-contract-only"},"graph":{"domains":["map","room","tool","consumable","player"],"execution":"owner","inputs":[{"id":"in","type":"execution"},{"id":"players","type":"entity","cardinality":"many","entityKinds":["gtfo.player"]},{"id":"destination","type":"vector3","unit":"m","optional":true},{"id":"rotation","type":"vector3","unit":"deg","optional":true},{"id":"area","type":"resource","resourceKind":"area_field","schema":"forge.resource.area_field","optional":true},{"id":"dimension","type":"integer","optional":true}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.player.teleport","codes":["area-field-unloaded","area-landing-unavailable","area-reference-invalid","authority-or-phase","destination-invalid","destination-outside-area","destination-unavailable","dimension-out-of-range","native-commit-exception","not-alive","owner-not-addressed","readback-exception","receiver-changed-during-commit","rotation-missing","too-many-targets","unsupported-recipient","warp-not-observed","warp-state-refused"],"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.player"]},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"},{"id":"target_count","type":"integer"}]}],"parameters":[],"recipients":{"input":"players","target":"entity","cardinality":"many","requires":["player.teleport"],"result":"result"}}}"""u8,
        74 => """{"id":"forge.action.player.voice","owner":"forge.module.gtfo.map","kind":"action","label":"播放玩家语音","version":"1.0.0","parameters":{"description":"让指定的玩家角色说一句话，所有人都听得到；只由房主请求一次。结果里只有游戏当场开始播这一句才算成功，同一句正在播或游戏没接受时结果是未确认。","summary":"让指定的玩家角色说一句话，所有人都听得到；只由房主请求一次。结果里只有游戏当场开始播这一句才算成功，同一句正在播或游戏没接受时结果是未确认。","summaryEn":"Has the named player character say one voice line that everyone hears; only the host asks, once. The result is a success only when the game starts that line right away; if the same line is already playing or the game does not take it, the result is unconfirmed.","labelEn":"Player voice","support":"authoring-contract-only"},"graph":{"domains":["map","player","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"speaker","type":"entity","entityKinds":["gtfo.player"]},{"id":"voice","type":"integer"}],"outputs":[{"id":"next","type":"execution"},{"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.player"]},{"id":"status","schema":"execution_outcome","type":"enum"},{"id":"committed","schema":"commit_state","type":"enum"},{"id":"code","type":"string"}],"id":"result","schema":"forge.result.player.voice","codes":["authority-or-phase","native-commit-exception","player-speaker-unsupported","readback-unconfirmed","too-many-targets","unsupported-recipient","voice-id-required"],"type":"result"}],"parameters":[],"recipients":{"input":"speaker","target":"entity","cardinality":"one","requires":["presentation.voice"],"result":"result"}}}"""u8,
        75 => """{"id":"forge.action.presentation.animation_trigger","owner":"forge.module.gtfo.map","kind":"action","label":"触发场景动画或对象显隐","version":"1.0.0","parameters":{"description":"播放或复位区域里的原版场景动画。","summary":"播放或复位区域里的原版场景动画。","summaryEn":"Plays or resets a vanilla scene animation in a zone.","labelEn":"Scene animation","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"zone","type":"entity","entityKinds":["gtfo.zone"]},{"id":"filter","type":"string"},{"id":"enabled","type":"boolean"}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.presentation.animation_trigger","codes":["already-in-state","animation-query-budget","animation-reset","animation-triggered","authority-or-phase","environment-target-unsupported","level-event-unavailable","native-commit-exception","readback-unconfirmed","too-many-targets","world-event-object-filter-required","world-event-object-filter-too-long"],"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.zone"]},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"}]}],"parameters":[],"recipients":{"input":"zone","target":"entity","cardinality":"one","requires":["presentation.animation"],"result":"result"}}}"""u8,
        76 => """{"id":"forge.action.presentation.audio_play","owner":"forge.module.presentation","kind":"action","label":"播放音效","version":"1.0.0","parameters":{"description":"给选中的玩家播放一个声音：游戏自带的音效，或作品里带的自定义声音（普通音频文件）。可以放在一个点、跟着一个对象，或全局播放；可带一行字幕。播放后给出声音句柄，交给「停止声音」。","summary":"给选中的玩家播放一个声音：游戏自带的音效，或作品里带的自定义声音（普通音频文件）。可以放在一个点、跟着一个对象，或全局播放；可带一行字幕。播放后给出声音句柄，交给「停止声音」。","summaryEn":"Plays a sound for the chosen players: one of the game’s own sounds, or a custom sound file shipped with the work. It can sit at a point, follow an object or play everywhere, with an optional subtitle line. It hands back a sound handle for Stop a sound.","labelEn":"Play a sound","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player"],"execution":"presentation","inputs":[{"id":"in","type":"execution"},{"id":"viewers","type":"entity","cardinality":"many","entityKinds":["gtfo.player"]},{"id":"sound","type":"integer","optional":true},{"id":"subtitle","type":"string","optional":true},{"id":"filter","type":"string","optional":true},{"id":"position","type":"vector3","unit":"m","optional":true},{"id":"follow","type":"entity","entityKinds":["gtfo.player","gtfo.enemy","gtfo.map_object"],"optional":true},{"id":"clip","type":"resource","resourceKind":"audio","schema":"forge.resource.audio","optional":true}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.presentation.audio_play","codes":["audio-clip-filter-unsupported","audio-engine-unavailable","audio-follow-conflict","audio-follow-unavailable","audio-post-failed","audio-sound-conflict","audio-sound-invalid","audio-sound-not-loaded","audio-source-invalid","level-event-presented","level-event-unavailable","map-runtime-host-missing","native-commit-exception","player-text-language-missing","player-text-language-unavailable","sound-clip-played","sound-following","sound-id-required","sound-played-at-point","sound-position-filter-conflict","sound-position-invalid","sound-subtitle-too-long","text-resource-missing","too-many-targets","unsupported-recipient"],"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.player"]},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"},{"id":"target_count","type":"integer"}]},{"id":"sound","type":"handle","handleKind":"sound","lifetime":"encounter"}],"parameters":[],"recipients":{"input":"viewers","target":"entity","cardinality":"many","requires":["presentation.audio"],"result":"result"}}}"""u8,
        77 => """{"id":"forge.action.presentation.audio_stop","owner":"forge.module.presentation","kind":"action","label":"停止播放中的声音","version":"1.0.0","parameters":{"description":"停止一个正在播放的声音：游戏声音用它配对的停止事件，自定义声音用「播放声音」给出的句柄。","summary":"停止一个正在播放的声音：游戏声音用它配对的停止事件，自定义声音用「播放声音」给出的句柄。","summaryEn":"Stops a playing sound: a game sound by its paired stop event, a custom sound by the handle Play a sound gave back.","labelEn":"Stop a sound","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player"],"execution":"presentation","inputs":[{"id":"in","type":"execution"},{"id":"viewers","type":"entity","cardinality":"many","entityKinds":["gtfo.player"]},{"id":"sound","type":"integer","optional":true},{"id":"filter","type":"string","optional":true},{"id":"instance","type":"handle","handleKind":"sound","lifetime":"encounter","optional":true}],"outputs":[{"id":"next","type":"execution"},{"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.player"]},{"id":"status","schema":"execution_outcome","type":"enum"},{"id":"committed","schema":"commit_state","type":"enum"},{"id":"code","type":"string"}],"id":"result","schema":"forge.result.presentation.audio_stop","codes":["alarm-sound-address-invalid","alarm-sound-source-conflict","alarm-sound-stop-exception","alarm-sound-stop-submitted","alarm-sound-unavailable","level-event-presented","level-event-unavailable","native-commit-exception","sound-id-required","too-many-targets","unsupported-recipient"],"type":"result"}],"parameters":[],"recipients":{"input":"viewers","target":"entity","cardinality":"many","requires":["presentation.audio"],"result":"result"}}}"""u8,
        78 => """{"id":"forge.action.presentation.camera_shake","owner":"forge.module.gtfo.player","kind":"action","label":"给玩家加镜头震动","version":"1.0.0","parameters":{"description":"给范围内的玩家加镜头震动，强度、频率、时长与内外半径可调；半径要配合「中心」才有效，不接中心时每个玩家都会震。","summary":"给范围内的玩家加镜头震动，强度、频率、时长与内外半径可调；半径要配合「中心」才有效，不接中心时每个玩家都会震。","summaryEn":"Shakes the camera for the players in range, with adjustable strength, frequency, duration and falloff radii; the radii only count with a centre wired in, and without one every chosen player shakes.","labelEn":"Shake the camera","support":"authoring-contract-only"},"graph":{"domains":["map","room","weapon","tool","consumable","player","enemy"],"execution":"presentation","inputs":[{"id":"in","type":"execution"},{"cardinality":"many","entityKinds":["gtfo.player"],"id":"viewers","type":"entity"},{"id":"center","optional":true,"type":"vector3","unit":"m"}],"outputs":[{"id":"next","type":"execution"},{"codes":["camera-shake-amplitude-out-of-range","camera-shake-amplitude-required","camera-shake-direction-invalid","camera-shake-duration-required","camera-shake-frequency-out-of-range","camera-shake-issued","camera-shake-out-of-range","camera-shake-radius-invalid","camera-unavailable","duration-out-of-range","native-commit-exception","too-many-targets","unsupported-recipient"],"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.player"]},{"id":"status","schema":"execution_outcome","type":"enum"},{"id":"committed","schema":"commit_state","type":"enum"},{"id":"code","type":"string"},{"id":"amplitude","type":"number"},{"id":"target_count","type":"integer"}],"id":"result","schema":"forge.result.presentation.camera_shake","type":"result"}],"parameters":[{"id":"amplitude","required":true,"role":"structural","type":"number","minimum":0},{"id":"frequency","required":false,"role":"structural","type":"number","unit":"hz","minimum":0},{"id":"duration","required":true,"role":"structural","type":"number","unit":"tick","minimum":1},{"id":"inner_radius","required":false,"role":"structural","type":"number","unit":"m","minimum":0},{"id":"radius","required":false,"role":"structural","type":"number","unit":"m","minimum":0},{"id":"direction","required":false,"role":"structural","type":"vector3"}],"recipients":{"cardinality":"many","input":"viewers","requires":["presentation.camera"],"result":"result","target":"entity"}}}"""u8,
        79 => """{"id":"forge.action.presentation.dimension_environment","owner":"forge.module.gtfo.map","kind":"action","label":"修改维度室外环境","version":"1.0.0","parameters":{"description":"改一个维度是否算室外，以及它的光照、大气、云和沙暴参数；没接的项保持原样。","summary":"改一个维度是否算室外，以及它的光照、大气、云和沙暴参数；没接的项保持原样。","summaryEn":"Changes whether a dimension counts as outside and its lighting, atmosphere, clouds and sandstorm settings; anything you leave unwired keeps its current value.","labelEn":"Change a dimension's outside environment","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"presentation","inputs":[{"id":"in","type":"execution"},{"id":"viewers","type":"entity","cardinality":"many","entityKinds":["gtfo.player"]},{"id":"dimension","type":"integer"},{"id":"is_outside","type":"boolean","optional":true},{"id":"light_azimuth","type":"number","unit":"deg","optional":true},{"id":"light_elevation","type":"number","unit":"deg","optional":true},{"id":"light_intensity","type":"number","optional":true,"minimum":0},{"id":"ambient_intensity","type":"number","optional":true,"minimum":0},{"id":"reflections_intensity","type":"number","optional":true,"minimum":0},{"id":"godray_range","type":"number","optional":true,"minimum":0},{"id":"godray_exponent","type":"number","optional":true,"minimum":0},{"id":"atmosphere","type":"integer","optional":true},{"id":"atmosphere_density","type":"number","optional":true,"minimum":0},{"id":"exposure","type":"number","optional":true,"minimum":0},{"id":"aerial_scale","type":"number","optional":true,"minimum":0},{"id":"mie_scattering","type":"number","optional":true,"minimum":0},{"id":"mie_g","type":"number","optional":true,"minimum":-0.99,"maximum":0.99},{"id":"multiple_scattering","type":"number","optional":true,"minimum":0},{"id":"clouds","type":"integer","optional":true},{"id":"clouds_coverage","type":"number","optional":true,"minimum":0},{"id":"clouds_density","type":"number","optional":true,"minimum":0},{"id":"clouds_sharpness","type":"number","optional":true,"minimum":0},{"id":"clouds_shadow_opacity","type":"number","unit":"ratio_0_1","optional":true,"minimum":0,"maximum":1},{"id":"clouds_timescale","type":"number","optional":true},{"id":"clouds_crawling","type":"number","optional":true},{"id":"clouds_fade","type":"number","optional":true,"minimum":0},{"id":"sandstorm","type":"boolean","optional":true},{"id":"sandstorm_edge_a","type":"number","unit":"ratio_0_1","optional":true,"minimum":0,"maximum":1},{"id":"sandstorm_edge_b","type":"number","unit":"ratio_0_1","optional":true,"minimum":0,"maximum":1},{"id":"sandstorm_min_fog","type":"number","unit":"ratio_0_1","optional":true,"minimum":0,"maximum":1}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.presentation.dimension_environment","codes":["dimension-entry-range","dimension-entry-type","dimension-entry-unsupported","dimension-environment-applied","dimension-index-invalid","dimension-not-found","dimension-required","native-commit-exception","too-many-targets","unsupported-recipient"],"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.player"]},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"},{"id":"target_count","type":"integer"}]}],"parameters":[],"recipients":{"input":"viewers","target":"entity","cardinality":"many","requires":[],"result":"result"}}}"""u8,
        80 => """{"id":"forge.action.presentation.effect_play","owner":"forge.module.presentation","kind":"action","label":"播放特效","version":"1.0.0","parameters":{"description":"在指定位置与方向给选中的玩家播放一个原版或 Forge 自带特效；只是画面，不造成伤害。","summary":"在指定位置与方向给选中的玩家播放一个原版或 Forge 自带特效；只是画面，不造成伤害。","summaryEn":"Plays one game or Forge effect at the given position and direction for the chosen players; visual only, no damage.","labelEn":"Play effect","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player"],"execution":"presentation","inputs":[{"id":"in","type":"execution"},{"id":"viewers","type":"entity","cardinality":"many","entityKinds":["gtfo.player"]},{"id":"position","type":"vector3","unit":"m"},{"id":"direction","type":"vector3","optional":true},{"id":"end","type":"vector3","unit":"m","optional":true},{"id":"size","type":"number","unit":"m","optional":true}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.presentation.effect_play","codes":["effect-direction-invalid","effect-direction-required","effect-end-invalid","effect-end-required","effect-end-unsupported","effect-held-budget","effect-played","effect-position-required","effect-preset-required","effect-size-invalid","effect-size-unsupported","level-event-unavailable","native-commit-exception","too-many-targets","unsupported-recipient"],"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.player"]},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"}]}],"parameters":[{"id":"preset","type":"enum","role":"structural","required":true,"values":["mine_explosion","glue_mine_explosion","bullet_tracer","bullet_impact_concrete","bullet_impact_metal","bullet_impact_sheet_metal","bullet_impact_glass","bullet_impact_wood","bullet_impact_plastic","bullet_impact_mud","bullet_impact_gravel","blood_impact","blood_burst","torch_cutting","elevator_sparks","lock_melter","infection_spit","flyer_death","flyer_big_death","flyer_teleport","flyer_big_teleport","flesh_bulb_pop","flesh_bulb_pop_boss","muzzle_flash_rifle","muzzle_flash_pistol","muzzle_flash_shotgun","muzzle_flash_smg","muzzle_flash_sentry","forge_energy_beam","forge_lightning_arc","forge_blast_tracer","forge_plasma_discharge","forge_plasma_orb","forge_plasma_explosion","forge_explosion","forge_flame","forge_flame_impact","forge_sparks","forge_black_hole"]}],"recipients":{"input":"viewers","target":"entity","cardinality":"many","requires":["presentation.effect"],"result":"result"}}}"""u8,
        81 => """{"id":"forge.action.presentation.fog","owner":"forge.module.gtfo.map","kind":"action","label":"切换区域雾","version":"1.0.0","parameters":{"description":"把区域所在维度的雾换成另一种，可设过渡时长。","summary":"把区域所在维度的雾换成另一种，可设过渡时长。","summaryEn":"Switches the fog of a zone’s dimension to another one, with an optional transition.","labelEn":"Change zone fog","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"zone","type":"entity","entityKinds":["gtfo.zone"]},{"id":"fog","type":"integer"},{"id":"transition","optional":true,"type":"number","unit":"tick","minimum":0}],"outputs":[{"id":"next","type":"execution"},{"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.zone"]},{"id":"status","schema":"execution_outcome","type":"enum"},{"id":"committed","schema":"commit_state","type":"enum"},{"id":"code","type":"string"}],"id":"result","schema":"forge.result.presentation.fog","codes":["authority-or-phase","environment-target-unsupported","fog-preset-required","fog-transition-issued","level-event-unavailable","light-transition-invalid","native-commit-exception","readback-unconfirmed","too-many-targets"],"type":"result"}],"parameters":[],"recipients":{"cardinality":"one","input":"zone","requires":["presentation.fog"],"result":"result","target":"entity"}}}"""u8,
        82 => """{"id":"forge.action.presentation.fog_cycle","owner":"forge.module.gtfo.map","kind":"action","label":"开始或停止循环雾","version":"1.0.0","parameters":{"description":"开始或停止一段循环雾。","summary":"开始或停止一段循环雾。","summaryEn":"Starts or stops a repeating fog cycle.","labelEn":"Repeating fog","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"zone","type":"entity","entityKinds":["gtfo.zone"]},{"id":"fog","type":"integer","optional":true},{"id":"transition","type":"number","unit":"tick","optional":true,"minimum":0},{"id":"state_duration","type":"number","unit":"tick","optional":true},{"id":"start_delay","type":"number","unit":"tick","optional":true},{"id":"sound","type":"integer","optional":true}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.presentation.fog_cycle","codes":["authority-or-phase","environment-target-unsupported","fog-cycle-mode-unsupported","fog-cycle-native-pending","fog-cycle-slot-required","fog-preset-required","level-event-issued","level-event-unavailable","light-transition-invalid","native-commit-exception","readback-unconfirmed","too-many-targets"],"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.zone"]},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"}]}],"parameters":[{"id":"mode","type":"enum","role":"structural","required":true,"values":["start","stop"]},{"id":"slot","type":"integer","role":"structural","required":true},{"id":"states","type":"integer","role":"structural","required":false}],"recipients":{"input":"zone","target":"entity","cardinality":"one","requires":["presentation.fog"],"result":"result"}}}"""u8,
        83 => """{"id":"forge.action.presentation.fog_repeller","owner":"forge.module.gtfo.map","kind":"action","label":"开关驱雾器球体","version":"1.0.0","parameters":{"description":"对驱雾器对象开启或停止驱雾球体。","summary":"对驱雾器对象开启或停止驱雾球体。","summaryEn":"Starts or stops a fog repeller sphere on the named repeller objects.","labelEn":"Toggle fog repeller sphere","support":"authoring-contract-only"},"graph":{"domains":["map","room","player","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"repellers","type":"entity","cardinality":"many"},{"id":"enabled","type":"boolean"}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.presentation.fog_repeller","codes":["already-in-state","authority-or-phase","fog-repeller-enabled-required","fog-repeller-started","fog-repeller-state-not-reached","fog-repeller-stopped","fog-repeller-target-missing","fog-repeller-target-unsupported","native-commit-exception","too-many-targets","unsupported-recipient"],"fields":[{"id":"target","type":"entity"},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"}]}],"parameters":[],"recipients":{"input":"repellers","target":"entity","cardinality":"many","requires":["presentation.fog"],"result":"result"}}}"""u8,
        84 => """{"id":"forge.action.presentation.hud_marker","owner":"forge.module.gtfo.map","kind":"action","label":"显示或移除导航标记","version":"1.0.0","parameters":{"description":"在对象、房间或世界坐标显示带一行文字的原版图标标记，隔墙可见；可指定给哪些玩家看、显示多久，到时自动消失；对象失效时移除。","summary":"在对象、房间或世界坐标显示带一行文字的原版图标标记，隔墙可见；可指定给哪些玩家看、显示多久，到时自动消失；对象失效时移除。","summaryEn":"Show a vanilla icon and one line of text on an object, a room or a world point, visible through walls. Optionally limit it to chosen players and a duration after which it disappears. Remove it when the object is lost.","labelEn":"Show or remove a HUD marker","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player"],"execution":"presentation","inputs":[{"id":"in","type":"execution"},{"id":"zone","type":"entity"},{"id":"filter","type":"string","optional":true},{"id":"enabled","type":"boolean"},{"id":"style","type":"enum","optional":true,"schema":"native_marker_style"},{"id":"text","type":"string","optional":true},{"id":"position","type":"vector3","optional":true},{"id":"offset","type":"vector3","optional":true},{"id":"viewers","type":"entity","cardinality":"many","entityKinds":["gtfo.player"],"optional":true},{"id":"duration","type":"number","unit":"tick","optional":true}],"outputs":[{"id":"next","type":"execution"},{"fields":[{"id":"target","type":"entity"},{"id":"status","schema":"execution_outcome","type":"enum"},{"id":"committed","schema":"commit_state","type":"enum"},{"id":"code","type":"string"}],"id":"result","schema":"forge.result.presentation.hud_marker","codes":["authority-or-phase","hud-marker-not-addressed","map-runtime-host-missing","marker-duration-invalid","marker-enabled-required","marker-hidden","marker-instance-filter-unsupported","marker-layer-unavailable","marker-object-unavailable","marker-placement-refused","marker-point-scope-required","marker-position-invalid","marker-query-budget","marker-shown","marker-style-invalid","marker-style-state-unavailable","marker-target-required","marker-target-unavailable","marker-text-must-be-single-line","marker-text-unavailable","player-text-language-missing","player-text-language-unavailable","too-many-targets","unsupported-recipient","world-event-object-filter-required","world-event-object-filter-too-long"],"type":"result"}],"parameters":[],"recipients":{"cardinality":"one","input":"zone","requires":["presentation.marker"],"result":"result","target":"entity"}}}"""u8,
        85 => """{"id":"forge.action.presentation.hud_message","owner":"forge.module.presentation","kind":"action","label":"显示提示","version":"1.0.0","parameters":{"description":"给选中的玩家显示一行提示；选好的文本会按各自的语言显示，可以改文字颜色和字号。","summary":"给选中的玩家显示一行提示；选好的文本会按各自的语言显示，可以改文字颜色和字号。","summaryEn":"Shows a message to the players you pick; a stored text shows in each player’s language, and you can set its colour and size.","labelEn":"Show a message","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player"],"execution":"presentation","inputs":[{"id":"in","type":"execution"},{"id":"viewers","type":"entity","cardinality":"many","entityKinds":["gtfo.player"]},{"id":"text","type":"string","optional":true},{"id":"text_id","type":"resource","resourceKind":"text","schema":"forge.resource.text","optional":true}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.presentation.hud_message","codes":["hud-color-invalid","hud-text-size-invalid","intel-text-required","level-event-presented","level-event-unavailable","native-commit-exception","player-text-language-missing","player-text-language-unavailable","sound-subtitle-too-long","text-resource-missing","too-many-targets","unsupported-recipient"],"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.player"]},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"},{"id":"target_count","type":"integer"}]}],"parameters":[{"id":"color","type":"string","role":"structural","required":false},{"id":"size","type":"number","role":"structural","required":false,"unit":"ratio"}],"recipients":{"input":"viewers","target":"entity","cardinality":"many","requires":["presentation.hud"],"result":"result"}}}"""u8,
        86 => """{"id":"forge.action.presentation.hud_value","owner":"forge.module.presentation","kind":"action","label":"在玩家界面显示数值","version":"1.0.0","parameters":{"description":"把数值或文字显示在玩家界面上：血条旁、队友头顶、屏幕正上方、屏幕中下的进度条，或自己指定的位置和大小。","summary":"把数值或文字显示在玩家界面上：血条旁、队友头顶、屏幕正上方、屏幕中下的进度条，或自己指定的位置和大小。","summaryEn":"Shows a value or text on the player's interface: next to the health bar, above a teammate, the top of the screen, a progress bar at lower centre, or a position and size you choose.","labelEn":"Show a value on the HUD","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player"],"execution":"presentation","inputs":[{"id":"in","type":"execution"},{"id":"viewers","type":"entity","cardinality":"many","entityKinds":["gtfo.player"]},{"id":"value","type":"number","optional":true},{"id":"maximum","type":"number","optional":true},{"id":"label","type":"string","optional":true},{"id":"visible","type":"boolean"},{"id":"text","type":"string","optional":true}],"outputs":[{"id":"next","type":"execution"},{"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.player"]},{"id":"status","schema":"execution_outcome","type":"enum"},{"id":"committed","schema":"commit_state","type":"enum"},{"id":"code","type":"string"}],"id":"result","schema":"forge.result.presentation.hud_value","codes":["hud-audience-not-addressed","hud-audience-unsupported","hud-color-invalid","hud-color-unsupported","hud-form-unsupported","hud-label-too-long","hud-layer-unavailable","hud-placement-busy","hud-placement-unsupported","hud-self-overhead-unsupported","hud-value-presented","hud-value-required","hud-visible-required","hud-write-exception","player-text-language-missing","player-text-language-unavailable","teammate-overhead-missing","teammate-overhead-unavailable","text-resource-missing","too-many-targets","unsupported-recipient"],"type":"result"}],"parameters":[{"id":"placement","type":"enum","role":"structural","required":true,"values":["status_bar","teammate_overhead","top_center","interaction","screen"]},{"id":"form","type":"enum","role":"structural","required":true,"values":["number","number_of_max","percent","time","bar","text","segments"]},{"id":"audience","type":"enum","role":"structural","required":true,"values":["team","self"]},{"id":"color","type":"string","role":"structural","required":false},{"id":"element","type":"string","role":"structural","required":false},{"id":"anchor","type":"enum","role":"structural","required":false,"values":["top_left","top","top_right","left","middle","right","bottom_left","bottom","bottom_right"]},{"id":"x","type":"number","role":"structural","required":false},{"id":"y","type":"number","role":"structural","required":false},{"id":"width","type":"number","role":"structural","required":false},{"id":"height","type":"number","role":"structural","required":false},{"id":"text_px","type":"number","role":"structural","required":false},{"id":"low_color","type":"string","role":"structural","required":false},{"id":"low_below","type":"number","role":"structural","required":false},{"id":"rate","type":"number","role":"structural","required":false}],"recipients":{"input":"viewers","target":"entity","cardinality":"many","requires":["presentation.hud"],"result":"result"}}}"""u8,
        87 => """{"id":"forge.action.presentation.interaction_text","owner":"forge.module.gtfo.map","kind":"action","label":"改写交互提示文字","version":"1.0.0","parameters":{"description":"替换、加前后缀或按故障样式改写交互提示文字；只对终端和自己放的交互点有效，门不支持。","summary":"替换、加前后缀或按故障样式改写交互提示文字；只对终端和自己放的交互点有效，门不支持。","summaryEn":"Replaces, prefixes, suffixes or glitches the interaction prompt text; it works on terminals and interaction points you placed, not on doors.","labelEn":"Rewrite the interaction prompt","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"presentation","inputs":[{"id":"in","type":"execution"},{"cardinality":"many","entityKinds":["gtfo.map_object"],"id":"targets","type":"entity"},{"id":"text","optional":true,"type":"string"}],"outputs":[{"id":"next","type":"execution"},{"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.map_object"]},{"id":"status","schema":"execution_outcome","type":"enum"},{"id":"committed","schema":"commit_state","type":"enum"},{"id":"code","type":"string"},{"id":"text","type":"string"},{"id":"target_count","type":"integer"}],"id":"result","schema":"forge.result.presentation.interaction_text","codes":["authority-or-phase","interaction-text-applied","interaction-text-cleared","interaction-text-missing-text","interaction-text-mode-unknown","interaction-text-refresh-invalid","interaction-text-style-unknown","interaction-text-too-long","native-commit-exception","text-resource-missing","too-many-targets","unsupported-recipient"],"type":"result"}],"parameters":[{"id":"mode","required":true,"role":"structural","type":"enum","values":["replace","prefix","suffix","glitch","clear"]},{"id":"style","required":false,"role":"structural","type":"enum","values":["hex","decrypt"]},{"id":"refresh_interval","required":false,"role":"structural","type":"number","unit":"tick"}],"recipients":{"cardinality":"many","input":"targets","requires":["presentation.interaction_text"],"result":"result","target":"entity"}}}"""u8,
        88 => """{"id":"forge.action.presentation.light_color","owner":"forge.module.gtfo.map","kind":"action","label":"更改灯光颜色","version":"1.0.0","parameters":{"description":"把指定区域或整关的受支持灯光改成给定的颜色与亮度，过渡时长决定渐变快慢；灯光类别决定动哪一批灯。亮度是原版强度的倍数，1.5 就是原版的 1.5 倍，重复设置不会叠加。","summary":"把指定区域或整关的受支持灯光改成给定的颜色与亮度，过渡时长决定渐变快慢；灯光类别决定动哪一批灯。亮度是原版强度的倍数，1.5 就是原版的 1.5 倍，重复设置不会叠加。","summaryEn":"Recolor supported lights in the named zones or across the expedition, fading over the given transition when one is set; the light category selects which lights are addressed. Brightness is relative to the level's own strength: 1.5 is one and a half times the original, and setting it again does not stack.","labelEn":"Change light color","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"zones","type":"entity","cardinality":"many","entityKinds":["gtfo.zone"]},{"id":"color","type":"vector3","unit":"ratio_0_1","optional":true},{"id":"brightness","type":"number","optional":true,"minimum":0},{"id":"transition","type":"number","unit":"tick","optional":true}],"outputs":[{"id":"next","type":"execution"},{"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.zone"]},{"id":"status","schema":"execution_outcome","type":"enum"},{"id":"committed","schema":"commit_state","type":"enum"},{"id":"code","type":"string"}],"id":"result","schema":"forge.result.presentation.light_color","codes":["authority-or-phase","environment-target-unsupported","environment-zone-missing","global-light-level-unavailable","global-light-scheduled","global-light-unavailable","global-light-zone-unavailable","level-event-unavailable","light-brightness-invalid","light-category-unsupported","light-color-invalid","light-color-ledger-full","light-color-ledger-unavailable","light-color-no-lights","light-color-required","light-color-scheduled","light-transition-invalid","lighting-scope-unsupported","native-commit-exception","too-many-targets"],"type":"result"}],"parameters":[{"id":"scope","type":"enum","role":"structural","required":true,"values":["zones","expedition"]},{"id":"category","type":"enum","role":"structural","required":false,"values":["general","special","emergency","independent","door","sign","door_important","ambient"]}],"recipients":{"input":"zones","target":"entity","cardinality":"many","requires":["presentation.light"],"result":"result"}}}"""u8,
        89 => """{"id":"forge.action.presentation.lighting","owner":"forge.module.gtfo.map","kind":"action","label":"开关区域灯光","version":"1.0.0","parameters":{"description":"把选中区域（或整个远征）的灯打开、关掉或切换；想让灯从某处起逐段亮灭，要同时填过渡时长和「分几段」。","summary":"把选中区域（或整个远征）的灯打开、关掉或切换；想让灯从某处起逐段亮灭，要同时填过渡时长和「分几段」。","summaryEn":"Turns the lights of the chosen zones (or the whole expedition) on, off or toggles them; to switch them section by section from a point, set both the transition and the number of sections.","labelEn":"Switch zone lights","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"cardinality":"many","entityKinds":["gtfo.zone"],"id":"zones","type":"entity"},{"id":"transition","optional":true,"type":"number","unit":"tick"},{"id":"position","optional":true,"type":"vector3"},{"id":"count","optional":true,"type":"integer"}],"outputs":[{"id":"next","type":"execution"},{"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.zone"]},{"id":"status","schema":"execution_outcome","type":"enum"},{"id":"committed","schema":"commit_state","type":"enum"},{"id":"code","type":"string"}],"id":"result","schema":"forge.result.presentation.lighting","codes":["authority-or-phase","environment-count-invalid","environment-position-invalid","environment-target-unsupported","level-event-issued","level-event-unavailable","lighting-expedition-argument-unsupported","lighting-mode-unsupported","lighting-native-pending","lighting-scope-unsupported","native-commit-exception","readback-unconfirmed","too-many-targets"],"type":"result"}],"parameters":[{"id":"scope","required":true,"role":"structural","type":"enum","values":["zones","expedition"]},{"id":"mode","required":true,"role":"structural","type":"enum","values":["on","off","toggle"]}],"recipients":{"cardinality":"many","input":"zones","requires":["presentation.light"],"result":"result","target":"entity"}}}"""u8,
        90 => """{"id":"forge.action.presentation.model_text","owner":"forge.module.gtfo.map","kind":"action","label":"向玩家显示模型文字","version":"1.0.0","parameters":{"description":"向选中的玩家显示这个模型的指定语言文字，缺少该语言时使用模型的主语言。","summary":"向选中的玩家显示这个模型的指定语言文字，缺少该语言时使用模型的主语言。","summaryEn":"Show the selected language of this model to selected players, using its primary language when that column is missing.","labelEn":"Show model text to players","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"presentation","inputs":[{"id":"in","type":"execution"},{"id":"model","type":"entity"},{"id":"recipients","type":"entity","cardinality":"many","entityKinds":["gtfo.player"]},{"id":"language","type":"enum","schema":"text_language"},{"id":"text","type":"string","optional":true}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.presentation.model_text","fields":[{"id":"target","type":"entity","entityKinds":["gtfo.player"]},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"}],"codes":["model-text-language-invalid","model-text-missing","model-text-model-kind","model-text-model-stale","model-text-readback-mismatch","model-text-readback-unavailable","native-commit-exception","recipient-not-local","too-many-targets","unsupported-recipient"]}],"parameters":[],"recipients":{"input":"recipients","target":"entity","cardinality":"many","requires":["presentation.model_text"],"result":"result"}}}"""u8,
        91 => """{"id":"forge.action.presentation.objective_list","owner":"forge.module.gtfo.map","kind":"action","label":"改任务列表","version":"1.0.0","parameters":{"description":"用自己命名的条目更新任务列表。填写标题和正文、排序值，并选择所属层或跨层显示；同一关卡中同名条目会更新同一条，不按第几条定位。","summary":"用自己命名的条目更新任务列表。填写标题和正文、排序值，并选择所属层或跨层显示；同一关卡中同名条目会更新同一条，不按第几条定位。","summaryEn":"Update an author-named objective list entry. Provide a heading, body, ordering value and layer visibility. The same name updates the same entry within the current level; displayed row numbers are not identities.","labelEn":"Change objective list","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"objectives","type":"resource","resourceKind":"objective","schema":"forge.resource.objective"},{"id":"header","type":"string","optional":true},{"id":"body","type":"string","optional":true},{"id":"header_id","type":"resource","resourceKind":"text","schema":"forge.resource.text","optional":true},{"id":"body_id","type":"resource","resourceKind":"text","schema":"forge.resource.text","optional":true},{"id":"priority","type":"integer"},{"id":"layer_independent","type":"boolean"},{"id":"visible","type":"boolean","optional":true}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.presentation.objective_list","fields":[{"id":"target","type":"resource","resourceKind":"objective","schema":"forge.resource.objective"},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"},{"id":"layer","type":"string"},{"id":"header","type":"string"},{"id":"body","type":"string"},{"id":"entry","type":"string"},{"id":"priority","type":"integer"},{"id":"layer_independent","type":"boolean"}],"codes":["authority-or-phase","map-runtime-host-missing","objective-entry-invalid","objective-layer-scope-required","objective-layer-unknown","objective-level-unavailable","objective-priority-invalid","objective-target-unsupported","objective-text-native-unavailable","objective-text-pair-invalid","objective-text-required","objective-world-stale","player-text-language-missing","player-text-language-unavailable","text-resource-missing"]}],"parameters":[{"id":"entry","type":"string","role":"structural","required":true}],"recipients":{"input":"objectives","target":"resource","cardinality":"one","requires":["objective.text"],"result":"result"}}}"""u8,
        92 => """{"id":"forge.action.presentation.objective_main","owner":"forge.module.gtfo.map","kind":"action","label":"改主任务","version":"1.0.0","parameters":{"description":"按主要、次要或附加层改主任务文字。填写文字或选已有多语言文字；不会推进任务，也不能隐藏任务。","summary":"按主要、次要或附加层改主任务文字。填写文字或选已有多语言文字；不会推进任务，也不能隐藏任务。","summaryEn":"Change the main objective text for the selected layer. Enter text or choose localized text. This changes presentation only and cannot hide objectives.","labelEn":"Change main objective","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"objectives","type":"resource","resourceKind":"objective","schema":"forge.resource.objective"},{"id":"text","type":"string","optional":true},{"id":"text_id","type":"resource","resourceKind":"text","schema":"forge.resource.text","optional":true}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.presentation.objective_main","fields":[{"id":"target","type":"resource","resourceKind":"objective","schema":"forge.resource.objective"},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"},{"id":"layer","type":"string"},{"id":"text","type":"string"}],"codes":["authority-or-phase","map-runtime-host-missing","objective-layer-unknown","objective-level-unavailable","objective-target-unsupported","objective-text-native-unavailable","objective-text-pair-invalid","objective-text-required","objective-world-stale","player-text-language-missing","player-text-language-unavailable","text-resource-missing"]}],"parameters":[],"recipients":{"input":"objectives","target":"resource","cardinality":"one","requires":["objective.text"],"result":"result"}}}"""u8,
        93 => """{"id":"forge.action.presentation.point_light","owner":"forge.module.presentation","kind":"action","label":"放出临时点光源","version":"1.0.0","parameters":{"description":"在一个位置给指定观众亮起一盏临时点光源，颜色、亮度、半径与时长可设，到时自动熄灭。","summary":"在一个位置给指定观众亮起一盏临时点光源，颜色、亮度、半径与时长可设，到时自动熄灭。","summaryEn":"Lights a temporary point light at a position for the chosen viewers, with its colour, brightness, range and duration; it goes out on its own.","labelEn":"Flash a point light","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player"],"execution":"presentation","inputs":[{"id":"in","type":"execution"},{"id":"viewers","type":"entity","cardinality":"many","entityKinds":["gtfo.player"]},{"id":"position","type":"vector3","unit":"m"},{"id":"color","type":"vector3","unit":"ratio_0_1"},{"id":"intensity","type":"number"},{"id":"range","type":"number","unit":"m"},{"id":"duration","type":"number","unit":"tick","minimum":1}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.presentation.point_light","codes":["authority-or-phase","native-commit-exception","point-light-invalid-input","point-light-played","point-light-pool-full","too-many-targets","unsupported-recipient"],"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.player"]},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"}]}],"parameters":[],"recipients":{"input":"viewers","target":"entity","cardinality":"many","requires":["presentation.effect"],"result":"result"}}}"""u8,
        94 => """{"id":"forge.action.presentation.screen_liquid","owner":"forge.module.gtfo.player","kind":"action","label":"在屏幕上播放液体表现","version":"1.0.0","parameters":{"description":"给选中的玩家在屏幕上播放一次液体效果（血、黏液、水）。","summary":"给选中的玩家在屏幕上播放一次液体效果（血、黏液、水）。","summaryEn":"Plays one screen-liquid effect (blood, goo, water) on the chosen players’ screens.","labelEn":"Splash liquid on the screen","support":"authoring-contract-only"},"graph":{"domains":["map","room","weapon","tool","consumable","player","enemy"],"execution":"presentation","inputs":[{"id":"in","type":"execution"},{"cardinality":"many","entityKinds":["gtfo.player"],"id":"viewers","type":"entity"}],"outputs":[{"id":"next","type":"execution"},{"codes":["native-commit-exception","screen-liquid-applied","screen-liquid-not-applied","screen-liquid-preset-required","screen-liquid-preset-unknown","screen-liquid-viewer-unsupported","too-many-targets","unsupported-recipient"],"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.player"]},{"id":"status","schema":"execution_outcome","type":"enum"},{"id":"committed","schema":"commit_state","type":"enum"},{"id":"code","type":"string"},{"id":"preset","type":"string"},{"id":"target_count","type":"integer"}],"id":"result","schema":"forge.result.presentation.screen_liquid","type":"result"}],"parameters":[{"id":"preset","required":true,"role":"structural","type":"enum","values":["enemy_blood_big_blood_bomb","enemy_blood_small_random_streak","enemy_blood_squirt","shooter_goo","spitter_jizz","elevator_rain","water_drizzle","water_drip","player_blood","disinfection_pack_apply","disinfection_station_apply","infection_sweat","player_blood_small_damage","player_blood_big_damage","player_blood_downed","anemone_goo"]}],"recipients":{"cardinality":"many","input":"viewers","requires":["presentation.screen"],"result":"result","target":"entity"}}}"""u8,
        95 => """{"id":"forge.action.presentation.success_screen","owner":"forge.module.gtfo.map","kind":"action","label":"改写通关结算画面","version":"1.0.0","parameters":{"description":"把通关结算画面的标题文字和结算音乐换成你给的内容。","summary":"把通关结算画面的标题文字和结算音乐换成你给的内容。","summaryEn":"Overrides the title and the music of the level's clear screen.","labelEn":"Override the success screen","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"presentation","inputs":[{"id":"in","type":"execution"},{"id":"viewers","type":"entity","cardinality":"many"},{"id":"title","type":"string","optional":true},{"id":"music","type":"integer","optional":true},{"id":"title_id","type":"resource","resourceKind":"text","schema":"forge.resource.text","optional":true}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.presentation.success_screen","codes":["map-runtime-host-missing","native-commit-exception","player-text-language-missing","player-text-language-unavailable","success-screen-empty","success-screen-music-invalid","success-screen-unavailable","success-screen-viewer-remote","success-screen-written","text-resource-missing","too-many-targets","unsupported-recipient"],"fields":[{"id":"target","type":"entity"},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"},{"id":"target_count","type":"integer"}]}],"parameters":[],"recipients":{"input":"viewers","target":"entity","cardinality":"many","requires":["presentation.screen"],"result":"result"}}}"""u8,
        96 => """{"id":"forge.action.presentation.text_style","owner":"forge.module.gtfo.map","kind":"action","label":"改一条已显示的文字","version":"1.0.0","parameters":{"description":"改一条已经显示的关卡文字：文字颜色、背景颜色和透明度，也可以换成新文字。","summary":"改一条已经显示的关卡文字：文字颜色、背景颜色和透明度，也可以换成新文字。","summaryEn":"Changes a level text already on show: its text color, its background color and opacity, and optionally the text itself.","labelEn":"Restyle a shown text","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"presentation","inputs":[{"id":"in","type":"execution"},{"id":"target","type":"entity"},{"id":"viewers","type":"entity","cardinality":"many","entityKinds":["gtfo.player"]},{"id":"text","type":"string","optional":true},{"id":"color","type":"vector3","optional":true},{"id":"background_color","type":"vector3","optional":true},{"id":"background_opacity","type":"number","optional":true,"minimum":0,"maximum":1}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.presentation.text_style","fields":[{"id":"target","type":"entity","entityKinds":["gtfo.player"]},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"}],"codes":["model-text-missing","model-text-model-stale","model-text-readback-mismatch","model-text-readback-unavailable","native-commit-exception","recipient-not-local","text-style-empty","text-style-invalid","text-style-not-shown","too-many-targets","unsupported-recipient"]}],"parameters":[],"recipients":{"input":"viewers","target":"entity","cardinality":"many","requires":["presentation.text_style"],"result":"result"}}}"""u8,
        97 => """{"id":"forge.action.presentation.world_label","owner":"forge.module.gtfo.map","kind":"action","label":"显示或移除立体牌","version":"1.0.0","parameters":{"description":"在对象上方或世界坐标显示文字与原版图标；可选朝向、大小、颜色和偏移，会被墙挡住。","summary":"在对象上方或世界坐标显示文字与原版图标；可选朝向、大小、颜色和偏移，会被墙挡住。","summaryEn":"Show text and a vanilla icon above an object or at a world point. Choose which way the sign faces, its size and color, and its distance from the attachment. Walls hide the sign.","labelEn":"Show or remove a world sign","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player"],"execution":"presentation","inputs":[{"id":"in","type":"execution"},{"id":"target","type":"entity"},{"id":"viewers","type":"entity","cardinality":"many","entityKinds":["gtfo.player"]},{"id":"enabled","type":"boolean"},{"id":"style","type":"enum","optional":true,"schema":"native_marker_style"},{"id":"text","type":"string","optional":true},{"id":"position","type":"vector3","optional":true},{"id":"offset","type":"vector3","optional":true},{"id":"text_resource","type":"resource","optional":true,"resourceKind":"text","schema":"forge.resource.text"},{"id":"size","type":"number","optional":true,"minimum":0.01},{"id":"color","type":"vector3","optional":true},{"id":"rotation","type":"vector3","optional":true},{"id":"background_color","type":"vector3","optional":true},{"id":"background_opacity","type":"number","optional":true,"minimum":0,"maximum":1},{"id":"background_padding","type":"number","optional":true,"minimum":0}],"outputs":[{"id":"next","type":"execution"},{"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.player"]},{"id":"status","schema":"execution_outcome","type":"enum"},{"id":"committed","schema":"commit_state","type":"enum"},{"id":"code","type":"string"}],"id":"result","schema":"forge.result.presentation.world_label","codes":["authority-or-phase","map-runtime-host-missing","marker-background-invalid","marker-background-shader-unavailable","marker-camera-unavailable","marker-color-invalid","marker-content-required","marker-enabled-required","marker-facing-invalid","marker-hidden","marker-icon-shader-unavailable","marker-icon-unavailable","marker-placement-refused","marker-point-scope-required","marker-position-invalid","marker-rotation-invalid","marker-shown","marker-size-invalid","marker-style-invalid","marker-target-required","marker-target-unavailable","marker-text-invalid","marker-text-unavailable","player-text-language-missing","player-text-language-unavailable","too-many-targets","unsupported-recipient","world-label-not-addressed"],"type":"result"}],"parameters":[{"id":"facing","type":"enum","role":"structural","required":true,"values":["camera","fixed"]}],"recipients":{"cardinality":"many","input":"viewers","requires":["presentation.marker"],"result":"result","target":"entity"}}}"""u8,
        98 => """{"id":"forge.action.session.checkpoint_save","owner":"forge.module.gtfo.map","kind":"action","label":"立即保存一个检查点","version":"1.0.0","parameters":{"description":"立刻存一个检查点，之后团灭从这里重来；锚点是重来时检查点门的位置。参与者只用来确认至少有一名活着的玩家，存档对全队生效。每次执行都会整存一次，频繁触发请配合冷却。","summary":"立刻存一个检查点，之后团灭从这里重来；锚点是重来时检查点门的位置。参与者只用来确认至少有一名活着的玩家，存档对全队生效。每次执行都会整存一次，频繁触发请配合冷却。","summaryEn":"Saves a checkpoint right away so a later team wipe restarts from here; the anchor is where the checkpoint door sits on restart. Participants only confirm that someone is alive; the save covers the whole team. Each run saves the whole world, so pair frequent triggers with a cooldown.","labelEn":"Save a checkpoint now","support":"authoring-contract-only"},"graph":{"domains":["map","room","player","session","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"participants","type":"entity","cardinality":"many","entityKinds":["gtfo.player"]},{"id":"anchor","type":"vector3","unit":"m"}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.session.checkpoint_save","codes":["authority-or-phase","checkpoint-anchor-invalid","checkpoint-participants-required","checkpoint-reloading","checkpoint-store-issued","checkpoint-store-not-observed","checkpoint-unavailable","native-commit-exception","too-many-targets","unsupported-recipient"],"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.player"]},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"},{"id":"target_count","type":"integer"}]}],"parameters":[],"recipients":{"input":"participants","target":"entity","cardinality":"many","requires":[],"result":"result"}}}"""u8,
        99 => """{"id":"forge.action.session.fail_rule","owner":"forge.module.gtfo.map","kind":"action","label":"设置本关失败口径","version":"1.0.0","parameters":{"description":"改变本关的失败口径：全队倒地、任一人倒地或指定组全灭。关掉「全队倒地」后要自己设计失败或救援的出口，否则全员倒地时关卡不会结束。","summary":"改变本关的失败口径：全队倒地、任一人倒地或指定组全灭。关掉「全队倒地」后要自己设计失败或救援的出口，否则全员倒地时关卡不会结束。","summaryEn":"Changes what counts as a failure for this level: the whole team down, any one player down, or a chosen group wiped. If you turn off the whole-team rule, build your own failure or rescue path, or a fully downed team leaves the level stuck.","labelEn":"Set the failure rule","support":"authoring-contract-only"},"graph":{"domains":["map","room","player","session","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"subject","type":"entity","cardinality":"many"},{"id":"enabled","type":"boolean"}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.session.fail_rule","codes":["authority-or-phase","fail-rule-enabled-required","fail-rule-policy-unknown","fail-rule-set","fail-rule-subject-missing","fail-rule-unavailable","too-many-targets","unsupported-recipient"],"fields":[{"id":"target","type":"entity"},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"},{"id":"target_count","type":"integer"}]}],"parameters":[{"id":"policy","type":"enum","role":"structural","required":true,"values":["team-wipe","any-player-down","bound-group-wiped"]}],"recipients":{"input":"subject","target":"entity","cardinality":"many","requires":["session.fail"],"result":"result"}}}"""u8,
        100 => """{"id":"forge.action.weapon.ammo_add","owner":"forge.module.gtfo.weapon","kind":"action","label":"往弹药池补充弹药","version":"1.0.0","parameters":{"description":"加弹药；数量为负时扣除，不够时给出明确结果。资源包次数和手上的消耗品只能扣除。","summary":"加弹药；数量为负时扣除，不够时给出明确结果。资源包次数和手上的消耗品只能扣除。","summaryEn":"Adds ammunition; a negative amount takes it away and reports clearly when there is not enough. Resource pack uses and the held consumable can only be taken away.","labelEn":"Add ammo","support":"authoring-contract-only"},"graph":{"domains":["map","weapon","tool","consumable"],"execution":"owner","inputs":[{"id":"in","type":"execution"},{"entityKinds":["gtfo.player"],"id":"player","type":"entity"},{"id":"amount","type":"integer"}],"outputs":[{"id":"next","type":"execution"},{"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.player"]},{"id":"status","schema":"execution_outcome","type":"enum"},{"id":"committed","schema":"commit_state","type":"enum"},{"id":"code","type":"string"},{"id":"amount","type":"integer"}],"id":"result","schema":"forge.result.weapon.ammo_add","codes":["ammo-change-unobserved","ammo-policy-unknown","ammo-pool-empty","ammo-pool-has-no-gift","ammo-pool-insufficient","ammo-pool-overflow","ammo-pool-unavailable","ammo-readback-exception","ammo-recipient-unknown","ammo-type-unknown","ammo-unit-unknown","amount-out-of-range","authority-or-phase","native-commit-exception"],"type":"result"}],"parameters":[{"id":"ammo_type","required":true,"role":"structural","type":"enum","values":["standard","special","class","resource_pack_rel","current_consumable"]},{"id":"overflow_policy","required":true,"role":"structural","type":"enum","values":["clamp","reject"]},{"id":"unit","required":false,"role":"structural","type":"enum","values":["rounds","raw"]}],"recipients":{"cardinality":"one","input":"player","requires":["ammo.pool"],"result":"result","target":"entity"}}}"""u8,
        101 => """{"id":"forge.action.weapon.auto_fire","owner":"forge.module.gtfo.weapon.holder","kind":"action","label":"让武器开一枪","version":"1.0.0","parameters":{"description":"让武器按原版规则开一枪，然后交回玩家操作；要连射就把它放进「重复」。","summary":"让武器按原版规则开一枪，然后交回玩家操作；要连射就把它放进「重复」。","summaryEn":"Fires the weapon once by its own rules, then hands it back to the player; put it inside Repeat for a burst.","labelEn":"Fire the weapon once","support":"authoring-contract-only"},"graph":{"domains":["weapon","tool","consumable"],"execution":"owner","inputs":[{"id":"in","type":"execution"},{"entityKinds":["gtfo.equipment"],"id":"equipment","type":"entity"}],"outputs":[{"id":"next","type":"execution"},{"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.equipment"]},{"id":"status","schema":"execution_outcome","type":"enum"},{"id":"committed","schema":"commit_state","type":"enum"},{"id":"code","type":"string"}],"id":"result","schema":"forge.result.weapon.auto_fire","codes":["fire-holder-changed","fire-input-unavailable","fire-lifetime-ended","fire-native-update-threw","fire-refused","fire-refused-busy","fire-refused-cooldown","fire-refused-empty","fire-refused-reload","fire-request-active","fire-request-pending","holder-session-ended","owner-not-addressed","readback-unconfirmed"],"type":"result"}],"parameters":[{"id":"required_state","required":true,"role":"structural","type":"enum","values":["none","aiming","charging"]}],"recipients":{"cardinality":"one","input":"equipment","requires":["weapon.clip"],"result":"result","target":"entity"}}}"""u8,
        102 => """{"id":"forge.action.weapon.clip_set","owner":"forge.module.gtfo.weapon.holder","kind":"action","label":"设置弹匣子弹数","version":"1.0.0","parameters":{"description":"把武器的弹匣设成指定数量，或者直接装满。","summary":"把武器的弹匣设成指定数量，或者直接装满。","summaryEn":"Sets a weapon's clip to a chosen amount, or fills it.","labelEn":"Set the clip","support":"authoring-contract-only"},"graph":{"domains":["weapon","tool","consumable"],"execution":"owner","inputs":[{"id":"in","type":"execution"},{"id":"equipment","type":"entity","entityKinds":["gtfo.equipment"]},{"id":"amount","optional":true,"type":"integer"}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.weapon.clip_set","codes":["clip-over-capacity","clip-policy-unsupported","clip-readback","clip-readback-partial","clip-reserve-empty","clip-reserve-readback","clip-sync-failed","native-commit-exception","owner-not-addressed"],"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.equipment"]},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"},{"id":"clip","type":"integer"}]}],"parameters":[{"id":"clip_policy","type":"enum","role":"structural","required":true,"values":["set","fill"]},{"id":"overflow_policy","type":"enum","role":"structural","required":false,"values":["clamp","exceed"]},{"id":"source_pool","type":"enum","role":"structural","required":false,"values":["none","reserve"]}],"recipients":{"input":"equipment","target":"entity","cardinality":"one","requires":["weapon.clip"],"result":"result"}}}"""u8,
        103 => """{"id":"forge.action.weapon.debug_switch","owner":"forge.module.gtfo.weapon","kind":"action","label":"武器调试开关","version":"1.0.0","parameters":{"description":"打开或关掉一项武器调试开关：超级武器、无限弹药或后坐力。","summary":"打开或关掉一项武器调试开关：超级武器、无限弹药或后坐力。","summaryEn":"Turns one vanilla weapon debug switch on or off: super weapons, infinite ammo or recoil.","labelEn":"Weapon debug switch","support":"authoring-contract-only"},"graph":{"domains":["weapon","tool","consumable","player","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"subject","type":"entity","cardinality":"many"},{"id":"enabled","type":"boolean"}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.weapon.debug_switch","codes":["authority-or-phase","debug-switch-read-failed","debug-switch-readback","debug-switch-write-failed","missing-field","switch-unsupported","too-many-targets","weapon-debug-source-unavailable"],"fields":[{"id":"target","type":"entity"},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"}]}],"parameters":[{"id":"switch","type":"enum","role":"structural","required":true,"values":["super_weapons","infinite_ammo","recoil"]}],"recipients":{"input":"subject","target":"entity","cardinality":"many","requires":["weapon.debug"],"result":"result"}}}"""u8,
        104 => """{"id":"forge.action.weapon.fire_rate","owner":"forge.module.gtfo.weapon","kind":"action","label":"改变射速","version":"1.0.0","parameters":{"description":"在持续时长内改变这把武器的射速（发/秒），到期恢复。由主机决定，在持枪人的机器上生效。","summary":"在持续时长内改变这把武器的射速（发/秒），到期恢复。由主机决定，在持枪人的机器上生效。","summaryEn":"Changes this weapon’s fire rate (shots per second) for the duration, then restores it. The host decides it, and it takes effect on the machine of the player holding the gun.","labelEn":"Change fire rate","support":"authoring-contract-only"},"graph":{"domains":["weapon","tool","consumable"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"equipment","type":"entity","entityKinds":["gtfo.equipment"]},{"id":"rate","type":"number","unit":"shots_per_s"},{"id":"duration","type":"integer","unit":"tick"},{"id":"cap","optional":true,"type":"number"}],"outputs":[{"id":"next","type":"execution"},{"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.equipment"]},{"id":"status","schema":"execution_outcome","type":"enum"},{"id":"committed","schema":"commit_state","type":"enum"},{"id":"code","type":"string"},{"id":"rate","type":"number","unit":"shots_per_s"}],"id":"result","schema":"forge.result.weapon.fire_rate","codes":["authority-or-phase","input-unsupported","module-unregistered","override-applied","override-block-missing","override-budget","override-field-unknown","override-restore-unconfirmed","override-write-failed","override-write-rolled-back","override-write-unconfirmed","owner-unsupported-receiver","weapon-mode-unsupported","weapon-rate-base-undefined","weapon-rate-unrepresentable"],"type":"result"},{"handleKind":"effect","id":"modifier","lifetime":"entity_life","type":"handle"}],"parameters":[{"id":"operation","required":false,"role":"structural","type":"enum","values":["set","add","multiply","minimum","maximum"]}],"recipients":{"input":"equipment","target":"entity","cardinality":"one","requires":["weapon.fire_rate"],"result":"result","handle":"modifier"}}}"""u8,
        105 => """{"id":"forge.action.weapon.property","owner":"forge.module.gtfo.weapon","kind":"action","label":"修改武器属性","version":"1.0.0","parameters":{"description":"临时修改一项受支持的武器属性。由主机决定，在持枪人的机器上生效。","summary":"临时修改一项受支持的武器属性。由主机决定，在持枪人的机器上生效。","summaryEn":"Temporarily changes one supported weapon property. The host decides it, and it takes effect on the machine of the player holding the gun.","labelEn":"Change weapon property","support":"authoring-contract-only"},"graph":{"domains":["weapon","tool","consumable"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"equipment","type":"entity","entityKinds":["gtfo.equipment"]},{"id":"value","type":"number"}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.weapon.property","codes":["authority-or-phase","input-unsupported","module-unregistered","override-applied","override-block-missing","override-budget","override-field-unknown","override-restore-unconfirmed","override-write-failed","override-write-rolled-back","override-write-unconfirmed","owner-unsupported-receiver","weapon-mode-unsupported","weapon-rate-base-undefined","weapon-rate-unrepresentable"],"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.equipment"]},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"},{"id":"field","type":"string"},{"id":"value","type":"number"}]},{"id":"property","type":"handle","handleKind":"effect","lifetime":"entity_life"}],"parameters":[{"id":"field","type":"enum","role":"structural","required":true,"values":["fire_rate","burst_count","spread_cone","spread_movement_scale","spread_aim_scale","recoil_horizontal","recoil_vertical","recoil_recovery","recoil_camera_kick","reload_time","melee_charge_time"]},{"id":"operation","type":"enum","role":"structural","required":true,"values":["set","add","subtract"]}],"recipients":{"input":"equipment","target":"entity","cardinality":"one","requires":["weapon.property"],"result":"result","handle":"property"}}}"""u8,
        106 => """{"id":"forge.action.weapon.property_profile","owner":"forge.module.gtfo.weapon","kind":"action","label":"武器属性档案（射速/散布/后坐力）","version":"1.0.0","parameters":{"description":"把一把武器的射速、散布与后坐力一次性换成另一套配置，到期恢复原值。由主机决定，在持枪人的机器上生效。","summary":"把一把武器的射速、散布与后坐力一次性换成另一套配置，到期恢复原值。由主机决定，在持枪人的机器上生效。","summaryEn":"Swaps a weapon's fire rate, spread and recoil to another profile at once, and restores the original when the effect ends. The host decides it, and it takes effect on the machine of the player holding the gun.","labelEn":"Swap a weapon property profile","support":"authoring-contract-only"},"graph":{"domains":["weapon","tool","consumable"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"equipment","type":"entity","entityKinds":["gtfo.equipment"]},{"id":"duration","type":"integer","unit":"tick"}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.weapon.property_profile","codes":["authority-or-phase","handle-budget","input-unsupported","missing-field","override-block-missing","override-budget","override-restore-unconfirmed","override-write-failed","override-write-rolled-back","override-write-unconfirmed","owner-unsupported-receiver","profile-applied","profile-duration-invalid","profile-resource-unsupported","profile-unknown","profile-write-refused","weapon-profile-source-unavailable"],"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.equipment"]},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"}]},{"id":"profile_handle","type":"handle","handleKind":"effect","lifetime":"entity_life"}],"parameters":[{"id":"profile","type":"resource","role":"structural","required":true,"resourceKind":"profile"},{"id":"end_burst","type":"boolean","role":"structural","required":false},{"id":"end_charge","type":"boolean","role":"structural","required":false},{"id":"end_firing","type":"boolean","role":"structural","required":false}],"recipients":{"input":"equipment","target":"entity","cardinality":"one","requires":["weapon.profile"],"result":"result","handle":"profile_handle"}}}"""u8,
        107 => """{"id":"forge.action.weapon.recoil","owner":"forge.module.gtfo.weapon","kind":"action","label":"应用后坐力","version":"1.0.0","parameters":{"description":"改写这把武器的后坐力数值；放在持续效果里时，效果结束就恢复。由主机决定，在持枪人的机器上生效。","summary":"改写这把武器的后坐力数值；放在持续效果里时，效果结束就恢复。由主机决定，在持枪人的机器上生效。","summaryEn":"Rewrites this weapon’s recoil values; inside a lasting effect they are restored when the effect ends. The host decides it, and it takes effect on the machine of the player holding the gun.","labelEn":"Apply recoil","support":"authoring-contract-only"},"graph":{"domains":["weapon","tool","consumable"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"equipment","type":"entity","entityKinds":["gtfo.equipment"]},{"id":"horizontal","type":"number"},{"id":"vertical","type":"number"},{"id":"recovery","type":"number"},{"id":"camera_kick","type":"number"},{"id":"cap","optional":true,"type":"number"}],"outputs":[{"id":"next","type":"execution"},{"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.equipment"]},{"id":"status","schema":"execution_outcome","type":"enum"},{"id":"committed","schema":"commit_state","type":"enum"},{"id":"code","type":"string"},{"id":"horizontal","type":"number"}],"id":"result","schema":"forge.result.weapon.recoil","codes":["authority-or-phase","input-unsupported","override-applied","override-block-missing","override-budget","override-field-unknown","override-restore-unconfirmed","override-write-failed","override-write-rolled-back","override-write-unconfirmed","owner-unsupported-receiver"],"type":"result"}],"parameters":[],"recipients":{"input":"equipment","target":"entity","cardinality":"one","requires":["weapon.recoil"],"result":"result"}}}"""u8,
        108 => """{"id":"forge.action.weapon.reload","owner":"forge.module.gtfo.weapon.holder","kind":"action","label":"强制换弹","version":"1.0.0","parameters":{"description":"让武器开始换弹，可以调快或调慢这一次；结果里的弹匣数是开始换弹那一刻的数量。","summary":"让武器开始换弹，可以调快或调慢这一次；结果里的弹匣数是开始换弹那一刻的数量。","summaryEn":"Starts a reload on the weapon, optionally faster or slower this time; the clip in the result is the count when the reload began.","labelEn":"Reload","support":"authoring-contract-only"},"graph":{"domains":["weapon","tool","consumable"],"execution":"owner","inputs":[{"id":"in","type":"execution"},{"id":"equipment","type":"entity","entityKinds":["gtfo.equipment"]},{"id":"speed_multiplier","optional":true,"type":"number"},{"id":"cap","optional":true,"type":"number"}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.weapon.reload","codes":["clip-policy-unsupported","native-commit-exception","owner-not-addressed","reload-refused"],"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.equipment"]},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"},{"id":"clip","type":"integer"}]}],"parameters":[],"recipients":{"input":"equipment","target":"entity","cardinality":"one","requires":["weapon.reload"],"result":"result"}}}"""u8,
        109 => """{"id":"forge.action.weapon.shot_rule","owner":"forge.module.gtfo.weapon","kind":"action","label":"改写武器自己的弹道","version":"1.0.0","parameters":{"description":"一段时间内改写这把武器自己打出的每一发：穿墙、瞄向指定目标的部位，或者不结算这一发好另发替代弹道。","summary":"一段时间内改写这把武器自己打出的每一发：穿墙、瞄向指定目标的部位，或者不结算这一发好另发替代弹道。","summaryEn":"For a while, changes every shot this weapon fires: shoot through walls, aim at a chosen body part, or skip the original hit and fire a replacement shot.","labelEn":"Rewrite the weapon's own shots","support":"authoring-contract-only"},"graph":{"domains":["weapon"],"execution":"owner","inputs":[{"id":"in","type":"execution"},{"id":"equipment","type":"entity","entityKinds":["gtfo.equipment"]},{"id":"aim_at","type":"entity","entityKinds":["gtfo.enemy","gtfo.player"],"optional":true},{"id":"duration","type":"integer","unit":"tick","optional":true}],"outputs":[{"id":"next","type":"execution"},{"id":"result","type":"result","schema":"forge.result.weapon.shot_rule","codes":["authority-or-phase","owner-not-addressed","parameter-invalid","shot-rule-aim-unresolved","shot-rule-capacity","shot-rule-duration-invalid","shot-rule-weapon-not-hitscan"],"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.equipment"]},{"id":"status","type":"enum","schema":"execution_outcome"},{"id":"committed","type":"enum","schema":"commit_state"},{"id":"code","type":"string"}]}],"parameters":[{"id":"walls","type":"enum","role":"structural","required":true,"values":["block","pierce_reachable","pierce_open_doors"]},{"id":"aim_part","type":"enum","role":"structural","required":false,"values":["aim_target","body","weakspot","closest_limb"]},{"id":"suppress","type":"boolean","role":"structural","required":false}],"recipients":{"input":"equipment","target":"entity","cardinality":"one","requires":["weapon.hitscan"],"result":"result"}}}"""u8,
        110 => """{"id":"forge.action.weapon.spread","owner":"forge.module.gtfo.weapon","kind":"action","label":"改变散布","version":"1.0.0","parameters":{"description":"改写这把武器的散布（腰射、瞄准散布和散布锥角）；放在持续效果里时，效果结束就恢复。由主机决定，在持枪人的机器上生效。","summary":"改写这把武器的散布（腰射、瞄准散布和散布锥角）；放在持续效果里时，效果结束就恢复。由主机决定，在持枪人的机器上生效。","summaryEn":"Rewrites this weapon’s spread (hip-fire, aim spread and cone); inside a lasting effect it is restored when the effect ends. The host decides it, and it takes effect on the machine of the player holding the gun.","labelEn":"Change spread","support":"authoring-contract-only"},"graph":{"domains":["weapon","tool","consumable"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"equipment","type":"entity","entityKinds":["gtfo.equipment"]},{"id":"cone","optional":true,"type":"number","unit":"deg"},{"id":"movement_scale","optional":true,"type":"number"},{"id":"aim_scale","optional":true,"type":"number"},{"id":"spread_multiplier","optional":true,"type":"number"},{"id":"cap","optional":true,"type":"number"}],"outputs":[{"id":"next","type":"execution"},{"fields":[{"id":"target","type":"entity","entityKinds":["gtfo.equipment"]},{"id":"status","schema":"execution_outcome","type":"enum"},{"id":"committed","schema":"commit_state","type":"enum"},{"id":"code","type":"string"},{"id":"cone","type":"number","unit":"deg","nullable":true}],"id":"result","schema":"forge.result.weapon.spread","codes":["authority-or-phase","input-unsupported","override-applied","override-block-missing","override-budget","override-field-unknown","override-restore-unconfirmed","override-write-failed","override-write-rolled-back","override-write-unconfirmed","owner-unsupported-receiver","weapon-mode-unsupported"],"type":"result"}],"parameters":[],"recipients":{"input":"equipment","target":"entity","cardinality":"one","requires":["weapon.spread"],"result":"result"}}}"""u8,
        111 => """{"id":"forge.condition.list.contains","owner":"forge.module.trigger","kind":"condition","label":"列表包含","version":"1.0.0","parameters":{"description":"指定的实体在这个候选列表里时通过。","summary":"指定的实体在这个候选列表里时通过。","summaryEn":"Passes when the chosen entity is a member of the candidate list.","labelEn":"List contains","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"query","inputs":[{"id":"items","type":"entity","cardinality":"many"},{"id":"item","type":"entity"}],"outputs":[{"id":"value","type":"boolean"}],"parameters":[],"reads":["world"]}}"""u8,
        112 => """{"id":"forge.condition.list.is_empty","owner":"forge.module.trigger","kind":"condition","label":"列表为空","version":"1.0.0","parameters":{"description":"候选列表没有任何成员时通过。","summary":"候选列表没有任何成员时通过。","summaryEn":"Passes when the candidate list has no members.","labelEn":"List is empty","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"query","inputs":[{"id":"items","type":"entity","cardinality":"many"}],"outputs":[{"id":"value","type":"boolean"}],"parameters":[],"reads":["world"]}}"""u8,
        113 => """{"id":"forge.condition.predicate.all","owner":"forge.module.trigger","kind":"condition","label":"逻辑（与 / 或 / 非）","version":"1.0.0","parameters":{"description":"全部满足、任一满足，或把条件取反。","summary":"全部满足、任一满足，或把条件取反。","summaryEn":"All conditions hold, any condition holds, or the condition inverted.","labelEn":"Logic (and / or / not)","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"pure","inputs":[{"id":"a","type":"boolean"},{"id":"b","type":"boolean"}],"outputs":[{"id":"value","type":"boolean"}],"parameters":[{"id":"input_count","type":"integer","role":"structural","required":false,"minimum":1,"maximum":32},{"id":"operation","type":"enum","role":"structural","required":false,"values":["all","any","not"]}],"portGroups":[{"id":"input_count","side":"inputs","parameter":"input_count","minimum":2,"maximum":32,"basePortIds":["a","b"],"slots":[{"id":"input","type":"boolean"}]}]}}"""u8,
        114 => """{"id":"forge.condition.predicate.compare","owner":"forge.module.trigger","kind":"condition","label":"比较","version":"1.0.0","parameters":{"description":"按选定关系比较两个值：数字可以带容差，文字按顺序比较，对象只判是不是同一个，选项值和开关只比较等于或不等于。","summary":"按选定关系比较两个值：数字可以带容差，文字按顺序比较，对象只判是不是同一个，选项值和开关只比较等于或不等于。","summaryEn":"Compares two values: numbers with an optional tolerance, text in order, object references by identity, option values and flags only as equal or not equal.","labelEn":"Compare","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"query","inputs":[{"id":"left","type":"entity","valueTypeParameter":"value_type","schemaParameter":"enum_set"},{"id":"right","type":"entity","valueTypeParameter":"value_type","schemaParameter":"enum_set"},{"id":"operator","type":"enum","schema":"compare_operator"},{"id":"tolerance","type":"number","optional":true}],"outputs":[{"id":"value","type":"boolean"}],"parameters":[{"id":"value_type","type":"enum","role":"structural","required":false,"values":["number","integer","string","entity","enum","boolean"]},{"id":"enum_set","type":"enum","role":"structural","required":false,"values":["compare_operator","boundary_mode","rounding_mode","command_phase","execution_outcome","interaction_phase","damage_kind","ai_state","status_kind","stack_policy","query_shape","empty_policy","equipment_action","lifetime_scope","variable_value_type","recipient_sort","recipient_anchor","recipient_relation","recipient_life_state","value_operation","coordinate_space","pulse_start","commit_state","agent_modifier","rundown_tier","door_state","door_query_state","door_phase","equipment_kind","supply_kind","pickup_kind","scan_state","container_state","door_lock_cause","enemy_group_state","charge_phase","aim_phase","shot_outcome","player_movement_state","enemy_group_type","status_immunity","status_removal","key_code","key_phase","enemy_spawn_origin","objective_change","ammo_change_reason","player_attack_kind","infection_cause","enemy_detection_type","enemy_attack_kind","enemy_attack_phase","scout_scream_phase","enemy_alarm_phase","enemy_grab_kind","agent_mode","enemy_hitreact","enemy_noise_type","enemy_limb_type","backpack_item_status","objective_status","item_kind","enemy_ability_end_reason","melee_push_phase","objective_type","objective_sub_status","expedition_end","use_failure_reason","object_kind","deployable_removal_reason","enemy_group_kind","status_end_reason"]}],"reads":["world"]}}"""u8,
        115 => """{"id":"forge.condition.predicate.power","owner":"forge.module.gtfo.map","kind":"condition","label":"发电机供电状态","version":"1.0.0","parameters":{"description":"读发电机是否插着电池（是否成立），以及它所在的发电机组已接通几台、一共几台。","summary":"读发电机是否插着电池（是否成立），以及它所在的发电机组已接通几台、一共几台。","summaryEn":"Reads whether the generator has a power cell (Result), and how many generators of its group are connected out of the total.","labelEn":"Generator power","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"query","inputs":[{"id":"generator","type":"resource","resourceKind":"generator","schema":"forge.resource.generator"}],"outputs":[{"id":"value","type":"boolean"},{"id":"connected","type":"integer"},{"id":"total","type":"integer"}],"parameters":[]}}"""u8,
        116 => """{"id":"forge.condition.predicate.scan","owner":"forge.module.gtfo.map","kind":"condition","label":"读取扫描状态和人数","version":"1.0.0","parameters":{"description":"判断扫描的状态和站进去的人数。","summary":"判断扫描的状态和站进去的人数。","summaryEn":"Checks a scan's state and how many players are standing in it.","labelEn":"Read scan state and participants","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"query","inputs":[{"id":"scan","type":"resource","resourceKind":"chained-puzzle","schema":"forge.resource.chained-puzzle"}],"outputs":[{"id":"value","type":"boolean"},{"id":"state","type":"enum","schema":"scan_state"},{"id":"progress","type":"number","unit":"ratio"},{"id":"count","type":"integer","minimum":0}],"parameters":[{"id":"state","type":"enum","role":"structural","required":true,"values":["disabled","active","solved"]}]}}"""u8,
        117 => """{"id":"forge.control.flow.branch","owner":"forge.contract.control","kind":"control","label":"分支","version":"1.0.0","parameters":{"description":"条件成立走一边，不成立走另一边。","summary":"条件成立走一边，不成立走另一边。","summaryEn":"Sends the run one way if the condition holds and the other way if it does not.","labelEn":"Branch","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"condition","type":"boolean"}],"outputs":[{"id":"then","type":"execution"},{"id":"otherwise","type":"execution"}],"parameters":[]}}"""u8,
        118 => """{"id":"forge.control.flow.cancel","owner":"forge.contract.control","kind":"control","label":"取消计时器或动作组","version":"1.0.0","parameters":{"description":"取消接进来的计时器或动作组，连同它启动的步骤一起停下。","summary":"取消接进来的计时器或动作组，连同它启动的步骤一起停下。","summaryEn":"Cancels the timer or group you wire in, together with the steps it started.","labelEn":"Cancel timer or group","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"task","type":"handle","handleKind":"timer","lifetime":"encounter"}],"outputs":[{"id":"next","type":"execution"},{"id":"cancelled","type":"integer"}],"parameters":[]}}"""u8,
        119 => """{"id":"forge.control.flow.delay","owner":"forge.contract.control","kind":"control","label":"等待后继续","version":"1.0.0","parameters":{"description":"等一段时间再继续。","summary":"等一段时间再继续。","summaryEn":"Waits a while before carrying on.","labelEn":"Wait, then continue","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"duration","type":"integer","unit":"tick"}],"outputs":[{"id":"next","type":"execution"},{"id":"timer","type":"handle","handleKind":"timer","lifetime":"encounter"}],"parameters":[]}}"""u8,
        120 => """{"id":"forge.control.flow.enum_switch","owner":"forge.contract.control","kind":"control","label":"按枚举分支","version":"1.0.0","parameters":{"description":"按枚举值走对应分支，其余取值走「其他」出口。","summary":"按枚举值走对应分支，其余取值走「其他」出口。","summaryEn":"Takes the branch matching the enum value; every other value takes the Otherwise exit.","labelEn":"Switch on an enum","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"value","type":"enum","schemaParameter":"enum_set","nullable":true}],"outputs":[{"id":"case_1","type":"execution"},{"id":"case_2","type":"execution"},{"id":"otherwise","type":"execution"}],"parameters":[{"id":"enum_set","type":"enum","role":"structural","required":true,"values":["compare_operator","boundary_mode","rounding_mode","command_phase","execution_outcome","interaction_phase","damage_kind","ai_state","status_kind","stack_policy","query_shape","empty_policy","equipment_action","lifetime_scope","variable_value_type","recipient_sort","recipient_anchor","recipient_relation","recipient_life_state","value_operation","coordinate_space","pulse_start","commit_state","agent_modifier","rundown_tier","door_state","door_query_state","door_phase","equipment_kind","supply_kind","pickup_kind","scan_state","container_state","door_lock_cause","enemy_group_state","charge_phase","aim_phase","shot_outcome","player_movement_state","enemy_group_type","status_immunity","status_removal","key_code","key_phase","enemy_spawn_origin","objective_change","ammo_change_reason","player_attack_kind","infection_cause","enemy_detection_type","enemy_attack_kind","enemy_attack_phase","scout_scream_phase","enemy_alarm_phase","enemy_grab_kind","agent_mode","enemy_hitreact","enemy_noise_type","enemy_limb_type","backpack_item_status","objective_status","item_kind","enemy_ability_end_reason","melee_push_phase","objective_type","objective_sub_status","expedition_end","use_failure_reason","object_kind","deployable_removal_reason","enemy_group_kind","status_end_reason"]},{"id":"case_count","type":"integer","role":"structural","required":false,"minimum":2,"maximum":32}],"portGroups":[{"id":"cases","side":"outputs","parameter":"case_count","minimum":2,"maximum":32,"slots":[{"id":"case","type":"execution"}]}]}}"""u8,
        121 => """{"id":"forge.control.flow.for_each","owner":"forge.contract.control","kind":"control","label":"逐个处理","version":"1.0.0","parameters":{"description":"对一组目标或一组位置逐个各跑一遍，带预算上限；位置不够时可以从头循环。","summary":"对一组目标或一组位置逐个各跑一遍，带预算上限；位置不够时可以从头循环。","summaryEn":"Runs once for each target or each position in a list, within a work budget; a short position list can start over.","labelEn":"For each","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"candidates","type":"entity","cardinality":"many","optional":true},{"id":"positions","type":"vector3","cardinality":"many","optional":true},{"id":"budget","type":"integer","minimum":1,"maximum":1024}],"outputs":[{"id":"next","type":"execution"},{"id":"body","type":"execution"},{"id":"item","type":"entity","entityKindsFrom":"candidates"},{"id":"position","type":"vector3","unit":"m"},{"id":"index","type":"integer"}],"parameters":[{"id":"shortfall","type":"enum","role":"structural","required":false,"values":["stop","repeat"]}]}}"""u8,
        122 => """{"id":"forge.control.flow.group","owner":"forge.contract.control","kind":"control","label":"一组动作","version":"1.0.0","parameters":{"description":"把几条线当作一组：全部做完再继续；可以限时、失败后重试、限制同时跑几组，也能整组一起取消。","summary":"把几条线当作一组：全部做完再继续；可以限时、失败后重试、限制同时跑几组，也能整组一起取消。","summaryEn":"Treats several lines as one group: continues once all of them finish; can time out, retry after a failure, cap how many groups run at once, and be cancelled as a whole.","labelEn":"Action group","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"time_limit","type":"integer","unit":"tick","optional":true,"minimum":1},{"id":"attempts","type":"integer","optional":true,"minimum":1,"maximum":1024},{"id":"retry_delay","type":"integer","unit":"tick","optional":true,"minimum":0},{"id":"max_active","type":"integer","optional":true,"minimum":1}],"outputs":[{"id":"body","type":"execution"},{"id":"done","type":"execution"},{"id":"failed","type":"execution"},{"id":"timed_out","type":"execution"},{"id":"full","type":"execution"},{"id":"group","type":"handle","handleKind":"timer","lifetime":"encounter"},{"id":"attempt","type":"integer"}],"parameters":[]}}"""u8,
        123 => """{"id":"forge.control.flow.once","owner":"forge.contract.variables","kind":"control","label":"只执行一次","version":"1.0.0","parameters":{"description":"整关只放行第一次：不管这张卡挂在哪个对象上、被谁触发、接在哪张触发卡后面，本关第一次走「首次」，之后都走「后续」。同一张卡接在几张触发卡后面时合起来只算一次。要每名玩家或每个对象各一次，请用触发卡的「只触发一次」并在「按谁计数」里选。","summary":"整关只放行第一次：不管这张卡挂在哪个对象上、被谁触发、接在哪张触发卡后面，本关第一次走「首次」，之后都走「后续」。同一张卡接在几张触发卡后面时合起来只算一次。要每名玩家或每个对象各一次，请用触发卡的「只触发一次」并在「按谁计数」里选。","summaryEn":"Lets only the level’s first run through: whatever the card is attached to, whoever triggers it and whichever trigger card leads to it, the first run takes “First time” and every later run takes “Later”. A card that follows several trigger cards still lets only one run through in total. For once per player or per object, use the trigger’s “Only once” option and pick “Counted per”.","labelEn":"Run once","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","session","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"}],"outputs":[{"id":"first","type":"execution"},{"id":"later","type":"execution"}],"parameters":[]}}"""u8,
        124 => """{"id":"forge.control.flow.present","owner":"forge.contract.control","kind":"control","label":"有值时","version":"1.0.0","parameters":{"description":"只有当这个值真的存在时才走这条路；不存在时走另一条。","summary":"只有当这个值真的存在时才走这条路；不存在时走另一条。","summaryEn":"Runs one path when the value exists and the other when it does not.","labelEn":"Run only if the value is there","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"value","type":"entity","valueTypeParameter":"value_type","nullable":true,"optional":true,"schemaParameter":"enum_set"}],"outputs":[{"id":"present","type":"execution"},{"id":"missing","type":"execution"},{"id":"value","type":"entity","valueTypeParameter":"value_type","nullable":true,"entityKindsFrom":"value","schemaParameter":"enum_set"}],"parameters":[{"id":"value_type","type":"enum","role":"structural","required":true,"values":["number","integer","boolean","string","entity","vector3","handle:timer","handle:subscription","handle:effect","handle:sound","resource:zone","handle:effect:entity_life","enum","resource:enemy","resource:weapon","resource:tool","resource:chained-puzzle"]},{"id":"enum_set","type":"enum","role":"structural","required":false,"values":["compare_operator","boundary_mode","rounding_mode","command_phase","execution_outcome","interaction_phase","damage_kind","ai_state","status_kind","stack_policy","query_shape","empty_policy","equipment_action","lifetime_scope","variable_value_type","recipient_sort","recipient_anchor","recipient_relation","recipient_life_state","value_operation","coordinate_space","pulse_start","commit_state","agent_modifier","rundown_tier","door_state","door_query_state","door_phase","equipment_kind","supply_kind","pickup_kind","scan_state","container_state","door_lock_cause","enemy_group_state","charge_phase","aim_phase","shot_outcome","player_movement_state","enemy_group_type","status_immunity","status_removal","key_code","key_phase","enemy_spawn_origin","objective_change","ammo_change_reason","player_attack_kind","infection_cause","enemy_detection_type","enemy_attack_kind","enemy_attack_phase","scout_scream_phase","enemy_alarm_phase","enemy_grab_kind","agent_mode","enemy_hitreact","enemy_noise_type","enemy_limb_type","backpack_item_status","objective_status","item_kind","enemy_ability_end_reason","melee_push_phase","objective_type","objective_sub_status","expedition_end","use_failure_reason","object_kind","deployable_removal_reason","enemy_group_kind","status_end_reason"]}]}}"""u8,
        125 => """{"id":"forge.control.flow.ramp","owner":"forge.contract.control","kind":"control","label":"按曲线过渡（可回落）","version":"1.0.0","parameters":{"description":"在给定时间内把一个值从起点走到终点并持续输出，走完后按回落设置退回起点；过渡、回落前等待和回落三段合计最长约 34 秒。","summary":"在给定时间内把一个值从起点走到终点并持续输出，走完后按回落设置退回起点；过渡、回落前等待和回落三段合计最长约 34 秒。","summaryEn":"Walks a value from a start to an end over a duration while publishing it, then releases it back to the start as set; the ramp, the wait before release and the release together last at most about 34 seconds.","labelEn":"Ramp a value over time","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"from","type":"number"},{"id":"to","type":"number"},{"id":"duration","type":"integer","unit":"tick","minimum":1,"maximum":1024},{"id":"exponent","type":"number"},{"id":"release_duration","type":"integer","unit":"tick","minimum":0,"maximum":1024},{"id":"release_delay","type":"integer","unit":"tick","minimum":0,"maximum":1024}],"outputs":[{"id":"next","type":"execution"},{"id":"value","type":"number"},{"id":"handle","type":"handle","handleKind":"effect","lifetime":"entity_life"}],"parameters":[{"id":"mode","type":"enum","role":"structural","required":true,"values":["continuous","stepped"]}]}}"""u8,
        126 => """{"id":"forge.control.flow.repeat","owner":"forge.contract.control","kind":"control","label":"重复 / 每隔 N 秒","version":"1.0.0","parameters":{"description":"重复固定次数；填了间隔就每隔这么久跑一次，可选第一次是否立刻跑，不填次数就一直跑到被取消。","summary":"重复固定次数；填了间隔就每隔这么久跑一次，可选第一次是否立刻跑，不填次数就一直跑到被取消。","summaryEn":"Repeats a fixed number of times; with an interval it runs every interval, optionally right away, and without a count it runs until cancelled.","labelEn":"Repeat / every N seconds","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"interval","type":"integer","unit":"tick","optional":true},{"id":"count","type":"integer","optional":true,"minimum":1,"maximum":1024}],"outputs":[{"id":"next","type":"execution"},{"id":"body","type":"execution"},{"id":"index","type":"integer"},{"id":"timer","type":"handle","handleKind":"timer","lifetime":"encounter"}],"parameters":[{"id":"first_pulse","type":"enum","role":"structural","required":false,"set":"pulse_start"}]}}"""u8,
        127 => """{"id":"forge.control.flow.restart","owner":"forge.contract.control","kind":"control","label":"重启计时器（滚动窗口）","version":"1.0.0","parameters":{"description":"把一个还在跑的计时器从现在重新开始，用来做滚动窗口。","summary":"把一个还在跑的计时器从现在重新开始，用来做滚动窗口。","summaryEn":"Restarts a live timer from now, which is the rolling window a flow needs.","labelEn":"Restart timer","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"task","type":"handle","handleKind":"timer","lifetime":"encounter"}],"outputs":[{"id":"next","type":"execution"},{"id":"restarted","type":"boolean"}],"parameters":[]}}"""u8,
        128 => """{"id":"forge.control.flow.sequence","owner":"forge.contract.control","kind":"control","label":"按顺序执行","version":"1.0.0","parameters":{"description":"按你排好的顺序一步步往下执行。","summary":"按你排好的顺序一步步往下执行。","summaryEn":"Runs each step in the order you laid out.","labelEn":"Run in sequence","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"}],"outputs":[{"id":"step_1","type":"execution"},{"id":"step_2","type":"execution"}],"parameters":[{"id":"step_count","type":"integer","role":"structural","required":false,"minimum":2,"maximum":32}],"portGroups":[{"id":"step_count","side":"outputs","parameter":"step_count","minimum":2,"maximum":32,"basePortIds":["step_1","step_2"],"slots":[{"id":"step","type":"execution"}]}]}}"""u8,
        129 => """{"id":"forge.control.flow.wait_event","owner":"forge.contract.variables","kind":"control","label":"等待指定事件","version":"1.0.0","parameters":{"description":"等一条指定名字的消息或所选的一类事件再继续，不看是谁发出的；超时走另一条路。","summary":"等一条指定名字的消息或所选的一类事件再继续，不看是谁发出的；超时走另一条路。","summaryEn":"Waits for a named message or the chosen kind of event, whoever sends it, or takes the timeout path.","labelEn":"Wait for an event","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","session","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"}],"outputs":[{"id":"received","type":"execution"},{"id":"timeout","type":"execution"},{"id":"message","type":"string"},{"id":"payload","nullable":true,"type":"number"}],"parameters":[{"id":"target","required":true,"role":"structural","type":"string"},{"id":"message","required":false,"role":"structural","type":"string"},{"id":"timeout","required":false,"role":"structural","type":"integer","unit":"tick"}]}}"""u8,
        130 => """{"id":"forge.control.log.record","owner":"forge.contract.variables","kind":"control","label":"记录一条结果","version":"1.0.0","parameters":{"description":"往日志写一条作者自填的记录：房间、项目名和结果。","summary":"往日志写一条作者自填的记录：房间、项目名和结果。","summaryEn":"Writes an author-filled record to the log: a room, an item name and a result.","labelEn":"Record a result","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","session","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"}],"outputs":[{"id":"next","type":"execution"}],"parameters":[{"id":"room","type":"string","role":"structural","required":true},{"id":"item","type":"string","role":"structural","required":true},{"id":"result","type":"enum","role":"structural","required":true,"values":["pass","fail","blocked"]}]}}"""u8,
        131 => """{"id":"forge.control.message.emit","owner":"forge.contract.variables","kind":"control","label":"发消息","version":"1.0.0","parameters":{"description":"发出一条带名字的消息，可附一个数值；「收到消息」按名字接收。","summary":"发出一条带名字的消息，可附一个数值；「收到消息」按名字接收。","summaryEn":"Sends a named message, optionally with one number; Received message picks it up by name.","labelEn":"Send message","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","session","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"value","type":"number","nullable":true,"optional":true}],"outputs":[{"id":"next","type":"execution"}],"parameters":[{"id":"message","type":"string","role":"structural","required":true}]}}"""u8,
        132 => """{"id":"forge.modifier.list.count","owner":"forge.module.trigger","kind":"modifier","label":"列表数量","version":"1.0.0","parameters":{"description":"数出候选列表里有几个成员。","summary":"数出候选列表里有几个成员。","summaryEn":"Counts how many members a candidate list holds.","labelEn":"Count a list","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"query","inputs":[{"id":"items","type":"entity","cardinality":"many"}],"outputs":[{"id":"value","type":"integer"}],"parameters":[],"reads":["world"]}}"""u8,
        133 => """{"id":"forge.modifier.list.element_at","owner":"forge.module.trigger","kind":"modifier","label":"按序号取列表项","version":"1.0.0","parameters":{"description":"按序号从列表里取一项（序号从 0 开始），列表可以是文字、整数、数值、开关、三维坐标（位置或颜色），或敌人、武器、工具种类；序号带小数时向下取整，要别的取整方式先接「计算」的取整；序号越界时按所选方式取边界、回绕，或明确报错。","summary":"按序号从列表里取一项（序号从 0 开始），列表可以是文字、整数、数值、开关、三维坐标（位置或颜色），或敌人、武器、工具种类；序号带小数时向下取整，要别的取整方式先接「计算」的取整；序号越界时按所选方式取边界、回绕，或明确报错。","summaryEn":"Picks one item out of a list of text, whole numbers, numbers, switches, 3D values (positions or colours), or enemy, weapon or tool types by index (starting at 0); an index with a fraction is rounded down (round it with Calculate first for another rule); an index outside the list takes the nearest end, wraps around, or fails with an error.","labelEn":"Pick one item from a list","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"pure","inputs":[{"id":"items","type":"string","valueTypeParameter":"value_type","cardinality":"many"},{"id":"index","type":"number"}],"outputs":[{"id":"value","type":"string","valueTypeParameter":"value_type"}],"parameters":[{"id":"value_type","type":"enum","role":"structural","required":false,"values":["string","integer","number","boolean","resource:enemy","resource:weapon","resource:tool","vector3"]},{"id":"clamp","type":"enum","role":"structural","required":true,"values":["clamp","wrap","refuse"]}]}}"""u8,
        134 => """{"id":"forge.modifier.text.fragment","owner":"forge.module.trigger","kind":"modifier","label":"替换原版文本片段","version":"1.0.0","parameters":{"description":"把一段文字模板里的原版片段占位换成你给的文字。","summary":"把一段文字模板里的原版片段占位换成你给的文字。","summaryEn":"Replaces a native text fragment placeholder in a template with the text you give.","labelEn":"Fill in a native text fragment","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","session","logic"],"execution":"pure","inputs":[{"id":"template","type":"string"},{"id":"value","type":"string"}],"outputs":[{"id":"value","type":"string"}],"parameters":[{"id":"fragment","type":"enum","role":"structural","required":true,"values":["ALL_ITEMS","ALL_ITEMS_PRISONER","COUNT_CURRENT","COUNT_CURRENT_PRISONER","COUNT_REQUIRED","COUNT_REQUIRED_PRISONER","ELEVATOR_ZONE","EXTRACTION_ZONE","EXTRACTION_ZONE_PRISONER","ITEM_SERIAL","ITEM_SERIAL_PRISONER","ITEM_ZONE","ITEM_ZONE_PRISONER","KEY_MAP","KEY_OBJECTIVES","RETRIEVE_FIRST_ITEM","SPECIAL_COMMAND","SPECIAL_COMMAND_PRISONER","UPLINK_ADDRESS","UPLINK_ADDRESS_PRISONER","ZONE_0","ZONE_1","ZONE_10","ZONE_11","ZONE_12","ZONE_13","ZONE_14","ZONE_15","ZONE_16","ZONE_17","ZONE_18","ZONE_19","ZONE_2","ZONE_20","ZONE_3","ZONE_4","ZONE_5","ZONE_6","ZONE_7","ZONE_8","ZONE_9"]}]}}"""u8,
        135 => """{"id":"forge.modifier.value.add","owner":"forge.module.trigger","kind":"modifier","label":"计算","version":"1.0.0","parameters":{"description":"按选定运算计算：加减乘除、取最大最小、绝对值或取整。","summary":"按选定运算计算：加减乘除、取最大最小、绝对值或取整。","summaryEn":"Calculates with the chosen operation: add, subtract, multiply, divide, minimum, maximum, absolute value or round.","labelEn":"Calculate","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"pure","inputs":[{"id":"a","type":"number"},{"id":"b","type":"number"}],"outputs":[{"id":"value","type":"number"}],"parameters":[{"id":"input_count","type":"integer","role":"structural","required":false,"minimum":1,"maximum":32},{"id":"operation","type":"enum","role":"structural","required":false,"values":["add","subtract","multiply","divide","minimum","maximum","absolute","round"]},{"id":"zero_policy","type":"enum","role":"structural","required":false,"values":["reject","zero","passthrough"]},{"id":"mode","type":"enum","role":"structural","required":false,"set":"rounding_mode"}],"portGroups":[{"id":"input_count","side":"inputs","parameter":"input_count","minimum":2,"maximum":32,"basePortIds":["a","b"],"slots":[{"id":"input","type":"number"}]}]}}"""u8,
        136 => """{"id":"forge.modifier.value.clamp","owner":"forge.module.trigger","kind":"modifier","label":"限制数值范围","version":"1.0.0","parameters":{"description":"把数值卡在上下限之间。","summary":"把数值卡在上下限之间。","summaryEn":"Keeps a number between a floor and a ceiling.","labelEn":"Clamp a number","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"pure","inputs":[{"id":"value","type":"number"},{"id":"minimum","type":"number"},{"id":"maximum","type":"number"}],"outputs":[{"id":"value","type":"number"}],"parameters":[]}}"""u8,
        137 => """{"id":"forge.modifier.value.constant","owner":"forge.module.trigger","kind":"modifier","label":"数字（固定值）","version":"1.0.0","parameters":{"description":"给出一个固定的数。","summary":"给出一个固定的数。","summaryEn":"Gives out a fixed number.","labelEn":"Constant","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"pure","inputs":[],"outputs":[{"id":"value","type":"number"}],"parameters":[{"id":"value","type":"number","role":"value","required":true}]}}"""u8,
        138 => """{"id":"forge.modifier.value.direction","owner":"forge.module.trigger","kind":"modifier","label":"两点方向","version":"1.0.0","parameters":{"description":"给出从第一个位置指向第二个位置的单位向量，长度永远是 1。","summary":"给出从第一个位置指向第二个位置的单位向量，长度永远是 1。","summaryEn":"Gives the unit vector pointing from the first position to the second; its length is always 1.","labelEn":"Direction between two points","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"pure","inputs":[{"id":"from","type":"vector3","unit":"m"},{"id":"to","type":"vector3","unit":"m"}],"outputs":[{"id":"value","type":"vector3"}],"parameters":[]}}"""u8,
        139 => """{"id":"forge.modifier.value.distance","owner":"forge.module.trigger","kind":"modifier","label":"两点距离","version":"1.0.0","parameters":{"description":"按两个位置算出以米为单位的距离。","summary":"按两个位置算出以米为单位的距离。","summaryEn":"Computes the distance in metres between two positions.","labelEn":"Distance between two points","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"pure","inputs":[{"id":"from","type":"vector3","unit":"m"},{"id":"to","type":"vector3","unit":"m"}],"outputs":[{"id":"value","type":"number","unit":"m"}],"parameters":[]}}"""u8,
        140 => """{"id":"forge.modifier.value.map_range","owner":"forge.module.trigger","kind":"modifier","label":"区间映射（含指数曲线与越界策略）","version":"1.0.0","parameters":{"description":"把一个输入值按它落在输入区间里的位置映射到输出区间，可以加指数曲线、翻转与越界策略。输出的最小值必须不大于最大值，要倒过来请打开「翻转」。","summary":"把一个输入值按它落在输入区间里的位置映射到输出区间，可以加指数曲线、翻转与越界策略。输出的最小值必须不大于最大值，要倒过来请打开「翻转」。","summaryEn":"Maps an input value’s position inside an input range onto an output range, with an optional curve, flip and out-of-range policy. The output minimum may not exceed the maximum; turn on Flip to reverse it.","labelEn":"Map a value into a range","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"pure","inputs":[{"id":"value","type":"number"},{"id":"input_min","type":"number"},{"id":"input_max","type":"number"},{"id":"input_floor","type":"number"},{"id":"input_ceiling","type":"number"},{"id":"output_min","type":"number"},{"id":"output_max","type":"number"},{"id":"exponent","type":"number"},{"id":"flip","type":"boolean"}],"outputs":[{"id":"value","type":"number"}],"parameters":[{"id":"input_unit","type":"enum","role":"structural","required":true,"values":["absolute","relative","normalized"]},{"id":"bounds","type":"enum","role":"structural","required":true,"values":["clamp","allow","reject"]}]}}"""u8,
        141 => """{"id":"forge.modifier.value.random_range","owner":"forge.module.trigger","kind":"modifier","label":"随机数","version":"1.0.0","parameters":{"description":"在一个区间里随机取数；不填种子时每次触发各取一个新数，填了种子就每次都是同一个数。","summary":"在一个区间里随机取数；不填种子时每次触发各取一个新数，填了种子就每次都是同一个数。","summaryEn":"Rolls a number in a range; with no seed every trigger rolls a new number, and with a seed it rolls the same number every time.","labelEn":"Random range","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"pure","inputs":[{"id":"minimum","type":"number"},{"id":"maximum","type":"number"},{"id":"seed","type":"integer","minimum":0,"maximum":4294967295,"optional":true}],"outputs":[{"id":"value","type":"number"}],"parameters":[]}}"""u8,
        142 => """{"id":"forge.modifier.value.text","owner":"forge.module.trigger","kind":"modifier","label":"拼接文字","version":"1.0.0","parameters":{"description":"把一段模板文字和最多 8 个值拼成一句话：数字、文字、开关和选项都能插进去，按每位玩家的语言显示。","summary":"把一段模板文字和最多 8 个值拼成一句话：数字、文字、开关和选项都能插进去，按每位玩家的语言显示。","summaryEn":"Joins a template sentence and up to 8 values into a line of text: numbers, text, flags and options, shown in each player's language.","labelEn":"Build a line of text","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","session","logic"],"execution":"pure","inputs":[{"id":"template","type":"string"},{"id":"value_1","type":"number","optional":true,"valueTypeParameter":"type_1","schemaParameter":"set_1"},{"id":"value_2","type":"number","optional":true,"valueTypeParameter":"type_2","schemaParameter":"set_2"},{"id":"value_3","type":"number","optional":true,"valueTypeParameter":"type_3","schemaParameter":"set_3"},{"id":"value_4","type":"number","optional":true,"valueTypeParameter":"type_4","schemaParameter":"set_4"},{"id":"value_5","type":"number","optional":true,"valueTypeParameter":"type_5","schemaParameter":"set_5"},{"id":"value_6","type":"number","optional":true,"valueTypeParameter":"type_6","schemaParameter":"set_6"},{"id":"value_7","type":"number","optional":true,"valueTypeParameter":"type_7","schemaParameter":"set_7"},{"id":"value_8","type":"number","optional":true,"valueTypeParameter":"type_8","schemaParameter":"set_8"}],"outputs":[{"id":"value","type":"string"}],"parameters":[{"id":"type_1","type":"enum","role":"structural","required":false,"values":["number","integer","string","boolean","enum"]},{"id":"set_1","type":"enum","role":"structural","required":false,"values":["compare_operator","boundary_mode","rounding_mode","command_phase","execution_outcome","interaction_phase","damage_kind","ai_state","status_kind","stack_policy","query_shape","empty_policy","equipment_action","lifetime_scope","variable_value_type","recipient_sort","recipient_anchor","recipient_relation","recipient_life_state","value_operation","coordinate_space","pulse_start","commit_state","agent_modifier","rundown_tier","door_state","door_query_state","door_phase","equipment_kind","supply_kind","pickup_kind","scan_state","container_state","door_lock_cause","enemy_group_state","charge_phase","aim_phase","shot_outcome","player_movement_state","enemy_group_type","status_immunity","status_removal","key_code","key_phase","enemy_spawn_origin","objective_change","ammo_change_reason","player_attack_kind","infection_cause","enemy_detection_type","enemy_attack_kind","enemy_attack_phase","scout_scream_phase","enemy_alarm_phase","enemy_grab_kind","agent_mode","enemy_hitreact","enemy_noise_type","enemy_limb_type","backpack_item_status","objective_status","item_kind","enemy_ability_end_reason","melee_push_phase","use_failure_reason","object_kind","deployable_removal_reason","enemy_group_kind","status_end_reason"]},{"id":"type_2","type":"enum","role":"structural","required":false,"values":["number","integer","string","boolean","enum"]},{"id":"set_2","type":"enum","role":"structural","required":false,"values":["compare_operator","boundary_mode","rounding_mode","command_phase","execution_outcome","interaction_phase","damage_kind","ai_state","status_kind","stack_policy","query_shape","empty_policy","equipment_action","lifetime_scope","variable_value_type","recipient_sort","recipient_anchor","recipient_relation","recipient_life_state","value_operation","coordinate_space","pulse_start","commit_state","agent_modifier","rundown_tier","door_state","door_query_state","door_phase","equipment_kind","supply_kind","pickup_kind","scan_state","container_state","door_lock_cause","enemy_group_state","charge_phase","aim_phase","shot_outcome","player_movement_state","enemy_group_type","status_immunity","status_removal","key_code","key_phase","enemy_spawn_origin","objective_change","ammo_change_reason","player_attack_kind","infection_cause","enemy_detection_type","enemy_attack_kind","enemy_attack_phase","scout_scream_phase","enemy_alarm_phase","enemy_grab_kind","agent_mode","enemy_hitreact","enemy_noise_type","enemy_limb_type","backpack_item_status","objective_status","item_kind","enemy_ability_end_reason","melee_push_phase","use_failure_reason","object_kind","deployable_removal_reason","enemy_group_kind","status_end_reason"]},{"id":"type_3","type":"enum","role":"structural","required":false,"values":["number","integer","string","boolean","enum"]},{"id":"set_3","type":"enum","role":"structural","required":false,"values":["compare_operator","boundary_mode","rounding_mode","command_phase","execution_outcome","interaction_phase","damage_kind","ai_state","status_kind","stack_policy","query_shape","empty_policy","equipment_action","lifetime_scope","variable_value_type","recipient_sort","recipient_anchor","recipient_relation","recipient_life_state","value_operation","coordinate_space","pulse_start","commit_state","agent_modifier","rundown_tier","door_state","door_query_state","door_phase","equipment_kind","supply_kind","pickup_kind","scan_state","container_state","door_lock_cause","enemy_group_state","charge_phase","aim_phase","shot_outcome","player_movement_state","enemy_group_type","status_immunity","status_removal","key_code","key_phase","enemy_spawn_origin","objective_change","ammo_change_reason","player_attack_kind","infection_cause","enemy_detection_type","enemy_attack_kind","enemy_attack_phase","scout_scream_phase","enemy_alarm_phase","enemy_grab_kind","agent_mode","enemy_hitreact","enemy_noise_type","enemy_limb_type","backpack_item_status","objective_status","item_kind","enemy_ability_end_reason","melee_push_phase","use_failure_reason","object_kind","deployable_removal_reason","enemy_group_kind","status_end_reason"]},{"id":"type_4","type":"enum","role":"structural","required":false,"values":["number","integer","string","boolean","enum"]},{"id":"set_4","type":"enum","role":"structural","required":false,"values":["compare_operator","boundary_mode","rounding_mode","command_phase","execution_outcome","interaction_phase","damage_kind","ai_state","status_kind","stack_policy","query_shape","empty_policy","equipment_action","lifetime_scope","variable_value_type","recipient_sort","recipient_anchor","recipient_relation","recipient_life_state","value_operation","coordinate_space","pulse_start","commit_state","agent_modifier","rundown_tier","door_state","door_query_state","door_phase","equipment_kind","supply_kind","pickup_kind","scan_state","container_state","door_lock_cause","enemy_group_state","charge_phase","aim_phase","shot_outcome","player_movement_state","enemy_group_type","status_immunity","status_removal","key_code","key_phase","enemy_spawn_origin","objective_change","ammo_change_reason","player_attack_kind","infection_cause","enemy_detection_type","enemy_attack_kind","enemy_attack_phase","scout_scream_phase","enemy_alarm_phase","enemy_grab_kind","agent_mode","enemy_hitreact","enemy_noise_type","enemy_limb_type","backpack_item_status","objective_status","item_kind","enemy_ability_end_reason","melee_push_phase","use_failure_reason","object_kind","deployable_removal_reason","enemy_group_kind","status_end_reason"]},{"id":"type_5","type":"enum","role":"structural","required":false,"values":["number","integer","string","boolean","enum"]},{"id":"set_5","type":"enum","role":"structural","required":false,"values":["compare_operator","boundary_mode","rounding_mode","command_phase","execution_outcome","interaction_phase","damage_kind","ai_state","status_kind","stack_policy","query_shape","empty_policy","equipment_action","lifetime_scope","variable_value_type","recipient_sort","recipient_anchor","recipient_relation","recipient_life_state","value_operation","coordinate_space","pulse_start","commit_state","agent_modifier","rundown_tier","door_state","door_query_state","door_phase","equipment_kind","supply_kind","pickup_kind","scan_state","container_state","door_lock_cause","enemy_group_state","charge_phase","aim_phase","shot_outcome","player_movement_state","enemy_group_type","status_immunity","status_removal","key_code","key_phase","enemy_spawn_origin","objective_change","ammo_change_reason","player_attack_kind","infection_cause","enemy_detection_type","enemy_attack_kind","enemy_attack_phase","scout_scream_phase","enemy_alarm_phase","enemy_grab_kind","agent_mode","enemy_hitreact","enemy_noise_type","enemy_limb_type","backpack_item_status","objective_status","item_kind","enemy_ability_end_reason","melee_push_phase","use_failure_reason","object_kind","deployable_removal_reason","enemy_group_kind","status_end_reason"]},{"id":"type_6","type":"enum","role":"structural","required":false,"values":["number","integer","string","boolean","enum"]},{"id":"set_6","type":"enum","role":"structural","required":false,"values":["compare_operator","boundary_mode","rounding_mode","command_phase","execution_outcome","interaction_phase","damage_kind","ai_state","status_kind","stack_policy","query_shape","empty_policy","equipment_action","lifetime_scope","variable_value_type","recipient_sort","recipient_anchor","recipient_relation","recipient_life_state","value_operation","coordinate_space","pulse_start","commit_state","agent_modifier","rundown_tier","door_state","door_query_state","door_phase","equipment_kind","supply_kind","pickup_kind","scan_state","container_state","door_lock_cause","enemy_group_state","charge_phase","aim_phase","shot_outcome","player_movement_state","enemy_group_type","status_immunity","status_removal","key_code","key_phase","enemy_spawn_origin","objective_change","ammo_change_reason","player_attack_kind","infection_cause","enemy_detection_type","enemy_attack_kind","enemy_attack_phase","scout_scream_phase","enemy_alarm_phase","enemy_grab_kind","agent_mode","enemy_hitreact","enemy_noise_type","enemy_limb_type","backpack_item_status","objective_status","item_kind","enemy_ability_end_reason","melee_push_phase","use_failure_reason","object_kind","deployable_removal_reason","enemy_group_kind","status_end_reason"]},{"id":"type_7","type":"enum","role":"structural","required":false,"values":["number","integer","string","boolean","enum"]},{"id":"set_7","type":"enum","role":"structural","required":false,"values":["compare_operator","boundary_mode","rounding_mode","command_phase","execution_outcome","interaction_phase","damage_kind","ai_state","status_kind","stack_policy","query_shape","empty_policy","equipment_action","lifetime_scope","variable_value_type","recipient_sort","recipient_anchor","recipient_relation","recipient_life_state","value_operation","coordinate_space","pulse_start","commit_state","agent_modifier","rundown_tier","door_state","door_query_state","door_phase","equipment_kind","supply_kind","pickup_kind","scan_state","container_state","door_lock_cause","enemy_group_state","charge_phase","aim_phase","shot_outcome","player_movement_state","enemy_group_type","status_immunity","status_removal","key_code","key_phase","enemy_spawn_origin","objective_change","ammo_change_reason","player_attack_kind","infection_cause","enemy_detection_type","enemy_attack_kind","enemy_attack_phase","scout_scream_phase","enemy_alarm_phase","enemy_grab_kind","agent_mode","enemy_hitreact","enemy_noise_type","enemy_limb_type","backpack_item_status","objective_status","item_kind","enemy_ability_end_reason","melee_push_phase","use_failure_reason","object_kind","deployable_removal_reason","enemy_group_kind","status_end_reason"]},{"id":"type_8","type":"enum","role":"structural","required":false,"values":["number","integer","string","boolean","enum"]},{"id":"set_8","type":"enum","role":"structural","required":false,"values":["compare_operator","boundary_mode","rounding_mode","command_phase","execution_outcome","interaction_phase","damage_kind","ai_state","status_kind","stack_policy","query_shape","empty_policy","equipment_action","lifetime_scope","variable_value_type","recipient_sort","recipient_anchor","recipient_relation","recipient_life_state","value_operation","coordinate_space","pulse_start","commit_state","agent_modifier","rundown_tier","door_state","door_query_state","door_phase","equipment_kind","supply_kind","pickup_kind","scan_state","container_state","door_lock_cause","enemy_group_state","charge_phase","aim_phase","shot_outcome","player_movement_state","enemy_group_type","status_immunity","status_removal","key_code","key_phase","enemy_spawn_origin","objective_change","ammo_change_reason","player_attack_kind","infection_cause","enemy_detection_type","enemy_attack_kind","enemy_attack_phase","scout_scream_phase","enemy_alarm_phase","enemy_grab_kind","agent_mode","enemy_hitreact","enemy_noise_type","enemy_limb_type","backpack_item_status","objective_status","item_kind","enemy_ability_end_reason","melee_push_phase","use_failure_reason","object_kind","deployable_removal_reason","enemy_group_kind","status_end_reason"]}]}}"""u8,
        143 => """{"id":"forge.query.combat.hit_context","owner":"forge.module.gtfo.weapon","kind":"state","label":"本次命中的上下文","version":"1.0.0","parameters":{"description":"读出触发这次行为的那一次命中的上下文：背刺比例、角度、距离、这次射击是否开启了穿透、距离衰减和命中点。把「子弹即将命中」的命中编号接进来；霰弹的每颗弹丸、等待之后读到的都是这一次。","summary":"读出触发这次行为的那一次命中的上下文：背刺比例、角度、距离、这次射击是否开启了穿透、距离衰减和命中点。把「子弹即将命中」的命中编号接进来；霰弹的每颗弹丸、等待之后读到的都是这一次。","summaryEn":"Reads the context of the very hit that triggered the behavior: backstab ratio, angle, distance, whether this shot had piercing on, falloff and where it landed. Wire in the hit number of Hit about to land; every shotgun pellet, and a read after a wait, gets this same hit.","labelEn":"Hit context of this hit","support":"authoring-contract-only"},"graph":{"domains":["enemy","weapon","tool","consumable","player"],"execution":"query","inputs":[{"id":"source","type":"entity"},{"id":"target","type":"entity"},{"id":"hit","type":"integer","nullable":true}],"outputs":[{"id":"backstab_ratio","type":"number","unit":"ratio"},{"id":"angle","type":"number","unit":"deg"},{"id":"distance","type":"number","unit":"m"},{"id":"through_wall","type":"boolean"},{"id":"falloff","type":"number"},{"id":"position","type":"vector3","unit":"m"},{"id":"anchored_position","type":"vector3","unit":"m","nullable":true}],"parameters":[],"reads":["world"]}}"""u8,
        144 => """{"id":"forge.query.effect.active","owner":"forge.contract.observation","kind":"state","label":"这个效果还在生效吗","version":"1.0.0","parameters":{"description":"读一个已经生效的效果现在还在不在。","summary":"读一个已经生效的效果现在还在不在。","summaryEn":"Reads whether an effect that is already running is still active.","labelEn":"Effect still active","support":"authoring-contract-only"},"graph":{"domains":["logic"],"execution":"query","inputs":[{"id":"effect","type":"handle","handleKind":"effect","lifetime":"entity_life"}],"outputs":[{"id":"active","type":"boolean"}],"parameters":[],"reads":["kernel"]}}"""u8,
        145 => """{"id":"forge.query.enemy.group","owner":"forge.module.gtfo.enemy","kind":"state","label":"读取敌人小组","version":"1.0.0","parameters":{"description":"读取敌人所属小组的状态、类型和巡逻受阻情况。","summary":"读取敌人所属小组的状态、类型和巡逻受阻情况。","summaryEn":"Reads the state, type and patrol frustration of the group an enemy belongs to.","labelEn":"Enemy group","support":"authoring-contract-only"},"graph":{"domains":["map","enemy","logic"],"execution":"query","inputs":[{"id":"enemy","type":"entity","entityKinds":["gtfo.enemy"]}],"outputs":[{"id":"state","type":"enum","schema":"enemy_group_state"},{"id":"group_type","type":"enum","schema":"enemy_group_kind"},{"id":"patrol_frustration","type":"number"}],"parameters":[]}}"""u8,
        146 => """{"id":"forge.query.enemy.in_combat","owner":"forge.module.gtfo.enemy","kind":"state","label":"敌人是否在战斗","version":"1.0.0","parameters":{"description":"读取这只敌人是否处于原版战斗行为及其子状态；获得或失去目标与这个读数独立。","summary":"读取这只敌人是否处于原版战斗行为及其子状态；获得或失去目标与这个读数独立。","summaryEn":"Reads whether this enemy is in a native combat behavior, including combat substates; target acquisition is independent.","labelEn":"Enemy in combat","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","logic"],"execution":"query","inputs":[{"id":"enemy","type":"entity","entityKinds":["gtfo.enemy"]}],"outputs":[{"id":"value","type":"boolean"}],"parameters":[]}}"""u8,
        147 => """{"id":"forge.query.enemy.limb","owner":"forge.module.gtfo.enemy","kind":"state","label":"敌人的指定部位","version":"1.0.0","parameters":{"description":"读取一个明确部位的原版伤害类型、弱点倍率和护甲倍率；部位不存在时明确拒绝。","summary":"读取一个明确部位的原版伤害类型、弱点倍率和护甲倍率；部位不存在时明确拒绝。","summaryEn":"Reads one exact native limb's damage type and weakspot and armor multipliers; a missing limb is refused.","labelEn":"Enemy limb","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","logic"],"execution":"query","inputs":[{"id":"enemy","type":"entity","entityKinds":["gtfo.enemy"]},{"id":"limb_id","type":"integer","unit":"index","minimum":0}],"outputs":[{"id":"limb_type","type":"enum","schema":"enemy_limb_type"},{"id":"weakspot_multiplier","type":"number"},{"id":"armor_multiplier","type":"number"}],"parameters":[]}}"""u8,
        148 => """{"id":"forge.query.enemy.phase","owner":"forge.module.gtfo.enemy","kind":"state","label":"首领当前阶段","version":"1.0.0","parameters":{"description":"读首领敌人当前处在第几阶段。","summary":"读首领敌人当前处在第几阶段。","summaryEn":"Reads the current phase of a boss enemy.","labelEn":"Enemy boss phase","support":"authoring-contract-only"},"graph":{"domains":["enemy","map","logic"],"execution":"query","inputs":[{"id":"enemy","type":"entity","entityKinds":["gtfo.enemy"]}],"outputs":[{"id":"phase","type":"integer"}],"parameters":[]}}"""u8,
        149 => """{"id":"forge.query.enemy.sleeping","owner":"forge.module.gtfo.enemy","kind":"state","label":"敌人是否休眠","version":"1.0.0","parameters":{"description":"读一个敌人是否处于休眠；休眠中的首领也算。","summary":"读一个敌人是否处于休眠；休眠中的首领也算。","summaryEn":"Reads whether one enemy is asleep; a sleeping boss counts too.","labelEn":"Enemy sleeping","support":"authoring-contract-only"},"graph":{"domains":["map","enemy","logic"],"execution":"query","inputs":[{"id":"enemy","type":"entity","entityKinds":["gtfo.enemy"]}],"outputs":[{"id":"value","type":"boolean"}],"parameters":[]}}"""u8,
        150 => """{"id":"forge.query.enemy.stationary","owner":"forge.module.gtfo.enemy","kind":"state","label":"敌人是否静止","version":"1.0.0","parameters":{"description":"读出敌人当前是否被设为静止；已死或已消失的敌人读不到。","summary":"读出敌人当前是否被设为静止；已死或已消失的敌人读不到。","summaryEn":"Reads whether an enemy is currently set to stay still; dead or vanished enemies cannot be read.","labelEn":"Enemy stationary state","support":"authoring-contract-only"},"graph":{"domains":["map","enemy","logic"],"execution":"query","inputs":[{"id":"enemy","type":"entity","entityKinds":["gtfo.enemy"]}],"outputs":[{"id":"value","type":"boolean"}],"parameters":[]}}"""u8,
        151 => """{"id":"forge.query.enemy.tagged","owner":"forge.module.gtfo.enemy","kind":"state","label":"敌人是否被标记","version":"1.0.0","parameters":{"description":"读一个敌人是否被生物追踪器标记，以及标记还剩多久。","summary":"读一个敌人是否被生物追踪器标记，以及标记还剩多久。","summaryEn":"Reads whether one enemy carries a tracker tag and how long it has left.","labelEn":"Enemy tagged state","support":"authoring-contract-only"},"graph":{"domains":["map","enemy","logic"],"execution":"query","inputs":[{"id":"enemy","type":"entity","entityKinds":["gtfo.enemy"]}],"outputs":[{"id":"value","type":"boolean"},{"id":"remaining","type":"number","unit":"tick"}],"parameters":[]}}"""u8,
        152 => """{"id":"forge.query.enemy.type","owner":"forge.module.gtfo.enemy","kind":"state","label":"敌人类型","version":"1.0.0","parameters":{"description":"读一个敌人的类型标识，以及它出现时的状态：沉睡、直接进攻，还是其他状态。","summary":"读一个敌人的类型标识，以及它出现时的状态：沉睡、直接进攻，还是其他状态。","summaryEn":"Reads one enemy's official type id, and the state it entered the level in: asleep, already aggressive, or another state.","labelEn":"Enemy type","support":"authoring-contract-only"},"graph":{"domains":["map","enemy","logic"],"execution":"query","inputs":[{"id":"enemy","type":"entity","entityKinds":["gtfo.enemy"]}],"outputs":[{"id":"value","type":"string"},{"id":"spawn_origin","type":"enum","schema":"enemy_spawn_origin"}],"parameters":[]}}"""u8,
        153 => """{"id":"forge.query.enemy.type_in","owner":"forge.module.gtfo.enemy","kind":"state","label":"敌人是不是其中一种","version":"1.0.0","parameters":{"description":"看一个敌人是不是你选的敌人之一：可以选原版敌人、自己在敌人工坊做的敌人，或一整类敌人（比如白皮，休眠的和波次里的都算）。","summary":"看一个敌人是不是你选的敌人之一：可以选原版敌人、自己在敌人工坊做的敌人，或一整类敌人（比如白皮，休眠的和波次里的都算）。","summaryEn":"Checks whether an enemy is one of the enemies you picked: a vanilla enemy, one you made in the Enemy Workshop, or a whole kind (Striker counts sleeping and wave Strikers alike).","labelEn":"Enemy is one of","support":"authoring-contract-only"},"graph":{"domains":["map","enemy","logic"],"execution":"query","inputs":[{"id":"enemy","type":"entity","entityKinds":["gtfo.enemy"]},{"id":"types","type":"resource","cardinality":"many","resourceKind":"enemy","schema":"forge.resource.enemy"}],"outputs":[{"id":"value","type":"boolean"}],"parameters":[]}}"""u8,
        154 => """{"id":"forge.query.enemy.wake_locked","owner":"forge.module.gtfo.enemy","kind":"state","label":"敌人是否不能醒来","version":"1.0.0","parameters":{"description":"读出敌人当前是否被设为不能醒来；敌人睡着或醒着都能读，已死或已消失的敌人读不到。","summary":"读出敌人当前是否被设为不能醒来；敌人睡着或醒着都能读，已死或已消失的敌人读不到。","summaryEn":"Reads whether an enemy is currently set so it cannot wake, asleep or awake; dead or vanished enemies cannot be read.","labelEn":"Enemy cannot-wake state","support":"authoring-contract-only"},"graph":{"domains":["map","enemy","logic"],"execution":"query","inputs":[{"id":"enemy","type":"entity","entityKinds":["gtfo.enemy"]}],"outputs":[{"id":"value","type":"boolean"}],"parameters":[]}}"""u8,
        155 => """{"id":"forge.query.entity.dimension","owner":"forge.module.gtfo.map","kind":"state","label":"对象当前所在维度","version":"1.0.0","parameters":{"description":"读一个对象当前所在的维度。","summary":"读一个对象当前所在的维度。","summaryEn":"Reads the dimension an entity currently occupies.","labelEn":"Entity dimension","support":"authoring-contract-only"},"graph":{"domains":["map","logic"],"execution":"query","inputs":[{"id":"entity","type":"entity"}],"outputs":[{"id":"dimension","type":"integer"}],"parameters":[]}}"""u8,
        156 => """{"id":"forge.query.entity.eye_position","owner":"forge.contract.observation","kind":"state","label":"读取眼睛位置","version":"1.0.0","parameters":{"description":"读玩家或敌人眼睛所在的位置，蹲下、倒地时跟着变；其它对象没有眼睛，读不到。","summary":"读玩家或敌人眼睛所在的位置，蹲下、倒地时跟着变；其它对象没有眼睛，读不到。","summaryEn":"Reads where a player's or enemy's eyes are, following crouching and being downed; other objects have no eyes and cannot be read.","labelEn":"Read eye position","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"query","inputs":[{"id":"entity","type":"entity"}],"outputs":[{"id":"position","type":"vector3","unit":"m"}],"parameters":[]}}"""u8,
        157 => """{"id":"forge.query.entity.health","owner":"forge.contract.observation","kind":"state","label":"生命值（玩家 / 敌人）","version":"1.0.0","parameters":{"description":"读一个玩家或敌人的当前生命、最大生命和生命比例。","summary":"读一个玩家或敌人的当前生命、最大生命和生命比例。","summaryEn":"Reads the current health, maximum health and health fraction of a player or enemy.","labelEn":"Health","support":"authoring-contract-only"},"graph":{"domains":["map","enemy","player","logic"],"execution":"query","inputs":[{"id":"entity","type":"entity","entityKinds":["gtfo.player","gtfo.enemy"]}],"outputs":[{"id":"value","type":"number","unit":"hp"},{"id":"maximum","type":"number","unit":"hp"},{"id":"fraction","type":"number"}],"parameters":[]}}"""u8,
        158 => """{"id":"forge.query.entity.kind","owner":"forge.module.trigger","kind":"state","label":"对象种类","version":"1.0.0","parameters":{"description":"读出对象属于哪一大类：玩家、敌人、地图物件、关卡物件或装备；门、终端等都算地图物件。结果是五个选项之一，接到「比较」后在下拉里选要比的种类；只想按种类分开目标时，用「按一项属性分成两堆」选「种类」更方便。","summary":"读出对象属于哪一大类：玩家、敌人、地图物件、关卡物件或装备；门、终端等都算地图物件。结果是五个选项之一，接到「比较」后在下拉里选要比的种类；只想按种类分开目标时，用「按一项属性分成两堆」选「种类」更方便。","summaryEn":"Reads which broad kind an object is: player, enemy, map object, level object or equipment; doors, terminals and the like are all map objects. The answer is one of five options: wire it into Compare and pick the kind to compare with from the list. To split targets by kind, Split in two with Kind is easier.","labelEn":"Object kind","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"query","inputs":[{"id":"entity","type":"entity"}],"outputs":[{"id":"kind","type":"enum","schema":"object_kind"}],"parameters":[],"reads":["world"]}}"""u8,
        159 => """{"id":"forge.query.entity.life_state","owner":"forge.contract.observation","kind":"state","label":"生死状态","version":"1.0.0","parameters":{"description":"读取玩家或敌人的当前生命状态（存活、倒地、死亡）。","summary":"读取玩家或敌人的当前生命状态（存活、倒地、死亡）。","summaryEn":"Reads the current life state of a player or enemy (alive, downed, or dead).","labelEn":"Entity life state","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"query","inputs":[{"id":"entity","type":"entity"}],"outputs":[{"id":"state","type":"enum","schema":"recipient_life_state"}],"parameters":[]}}"""u8,
        160 => """{"id":"forge.query.entity.owner","owner":"forge.contract.observation","kind":"state","label":"读取对象的主人","version":"1.0.0","parameters":{"description":"查询对象当前所属者；没有所属者时输出缺失，不凭名称猜测。","summary":"查询对象当前所属者；没有所属者时输出缺失，不凭名称猜测。","summaryEn":"Reads the entity that currently owns this object; if it has no owner, the output is absent.","labelEn":"Object owner","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"query","inputs":[{"id":"entity","type":"entity"}],"outputs":[{"id":"owner","type":"entity","nullable":true}],"parameters":[]}}"""u8,
        161 => """{"id":"forge.query.entity.position","owner":"forge.contract.observation","kind":"state","label":"读取对象位置","version":"1.0.0","parameters":{"description":"读任意一个实体的位置，不只是玩家和敌人。","summary":"读任意一个实体的位置，不只是玩家和敌人。","summaryEn":"Reads where any entity stands, not only players and enemies.","labelEn":"Read object position","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"query","inputs":[{"id":"entity","type":"entity"}],"outputs":[{"id":"position","type":"vector3","unit":"m"}],"parameters":[]}}"""u8,
        162 => """{"id":"forge.query.entity.zone","owner":"forge.module.trigger","kind":"state","label":"对象所在区域","version":"1.0.0","parameters":{"description":"读取实体当前所在的区域；读不到时明确失败。","summary":"读取实体当前所在的区域；读不到时明确失败。","summaryEn":"Reads the zone an entity is in; an entity whose zone cannot be read fails explicitly.","labelEn":"Entity zone","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"query","inputs":[{"id":"entity","type":"entity"}],"outputs":[{"id":"zone","type":"resource","resourceKind":"zone","schema":"forge.resource.zone"}],"parameters":[],"reads":["world"]}}"""u8,
        163 => """{"id":"forge.query.environment.fog_at","owner":"forge.module.gtfo.map","kind":"state","label":"这个位置在不在雾里","version":"1.0.0","parameters":{"description":"读一个位置现在在不在雾里：这个位置低于雾面，并且不在驱雾器范围内。判断人在不在雾里时接「读取眼睛位置」，和原版一样按头算：头露出雾面就不算在雾里。","summary":"读一个位置现在在不在雾里：这个位置低于雾面，并且不在驱雾器范围内。判断人在不在雾里时接「读取眼睛位置」，和原版一样按头算：头露出雾面就不算在雾里。","summaryEn":"Reads whether a position is in fog now: below the fog surface and outside any fog repeller's range. To judge a person, wire in Read eye position: like the base game it goes by the head, so someone whose head is above the fog surface is not in fog.","labelEn":"Is this position in fog","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player"],"execution":"query","inputs":[{"id":"position","type":"vector3"},{"id":"dimension","type":"integer"}],"outputs":[{"id":"in_fog","type":"boolean"},{"id":"fog","type":"integer"}],"parameters":[],"reads":["world"]}}"""u8,
        164 => """{"id":"forge.query.environment.state","owner":"forge.module.gtfo.map","kind":"state","label":"区域的雾、雾高度与灯光","version":"1.0.0","parameters":{"description":"读区域的雾、雾高度、灯是否开着和灯的数量。","summary":"读区域的雾、雾高度、灯是否开着和灯的数量。","summaryEn":"Reads a zone's fog, fog height, whether its lights are on and how many lights it has.","labelEn":"Environment state","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player"],"execution":"query","inputs":[{"id":"zone","type":"entity","entityKinds":["gtfo.zone"]}],"outputs":[{"id":"fog","type":"integer"},{"id":"light","type":"boolean"},{"id":"height","type":"number","unit":"m"},{"id":"count","type":"integer"}],"parameters":[],"reads":["world"]}}"""u8,
        165 => """{"id":"forge.query.equipment.ammo","owner":"forge.module.gtfo.weapon","kind":"state","label":"装备剩余弹药","version":"1.0.0","parameters":{"description":"读一件装备的弹匣、弹匣容量和备用弹药。","summary":"读一件装备的弹匣、弹匣容量和备用弹药。","summaryEn":"Reads one equipment's magazine, magazine size and reserve ammo.","labelEn":"Equipment ammo","support":"authoring-contract-only"},"graph":{"domains":["map","weapon","logic"],"execution":"query","inputs":[{"id":"equipment","type":"entity","entityKinds":["gtfo.equipment"]}],"outputs":[{"id":"clip","type":"integer"},{"id":"clip_max","type":"integer"},{"id":"reserve","type":"integer"}],"parameters":[]}}"""u8,
        166 => """{"id":"forge.query.map.alarm_state","owner":"forge.module.gtfo.map","kind":"state","label":"警报是否还开着","version":"1.0.0","parameters":{"description":"读一个已经拉起的警报现在还开着没有。","summary":"读一个已经拉起的警报现在还开着没有。","summaryEn":"Reads whether an alarm that was raised is still running.","labelEn":"Alarm state","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"query","inputs":[{"id":"alarm","type":"handle","handleKind":"effect","lifetime":"encounter"}],"outputs":[{"id":"active","type":"boolean"}],"parameters":[],"reads":["world"]}}"""u8,
        167 => """{"id":"forge.query.map.door_state","owner":"forge.module.gtfo.map","kind":"state","label":"门状态（关、开、上锁、要扫描、被打破）","version":"1.0.0","parameters":{"description":"读一扇门的状态：关、开、上锁、要扫描、被打破。","summary":"读一扇门的状态：关、开、上锁、要扫描、被打破。","summaryEn":"Reads one door's state: closed, open, locked, waiting for a scan, or broken.","labelEn":"Door state","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"query","inputs":[{"id":"door","type":"entity","entityKinds":["gtfo.map_object.door"]}],"outputs":[{"id":"state","schema":"door_query_state","type":"enum"},{"id":"detail","schema":"door_state","type":"enum"},{"id":"locked","type":"boolean"},{"id":"key","nullable":true,"type":"string"},{"id":"puzzle","nullable":true,"resourceKind":"chained-puzzle","schema":"forge.resource.chained-puzzle","type":"resource"},{"id":"glued","type":"boolean"},{"id":"stuck","type":"boolean"},{"id":"is_bloody","type":"boolean"}],"parameters":[],"reads":["world"]}}"""u8,
        168 => """{"id":"forge.query.map.extraction","owner":"forge.module.gtfo.map","kind":"state","label":"撤离点是否已启用","version":"1.0.0","parameters":{"description":"读一个撤离点现在是不是已经启用。","summary":"读一个撤离点现在是不是已经启用。","summaryEn":"Reads whether an extraction point is currently enabled.","labelEn":"Extraction enabled","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"query","inputs":[{"id":"extraction","type":"entity","entityKinds":["gtfo.level_object"]}],"outputs":[{"id":"enabled","type":"boolean"}],"parameters":[]}}"""u8,
        169 => """{"id":"forge.query.map.fog_repeller","owner":"forge.module.gtfo.map","kind":"state","label":"驱雾器是否还开着","version":"1.0.0","parameters":{"description":"读一个驱雾器是不是还开着。","summary":"读一个驱雾器是不是还开着。","summaryEn":"Reads whether one fog repeller is still running.","labelEn":"Fog repeller running","support":"authoring-contract-only"},"graph":{"domains":["map","logic"],"execution":"query","inputs":[{"id":"repeller","type":"entity"}],"outputs":[{"id":"enabled","type":"boolean"}],"parameters":[]}}"""u8,
        170 => """{"id":"forge.query.map.interaction_state","owner":"forge.module.gtfo.map","kind":"state","label":"这个交互现在能不能用","version":"1.0.0","parameters":{"description":"读一个终端或一扇门的某个交互项现在能不能用。","summary":"读一个终端或一扇门的某个交互项现在能不能用。","summaryEn":"Reads whether one interaction on a terminal or door is currently available.","labelEn":"Interaction available","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"query","inputs":[{"id":"target","type":"entity","entityKinds":["gtfo.map_object"]}],"outputs":[{"id":"enabled","type":"boolean"}],"parameters":[{"id":"interaction","type":"enum","role":"structural","required":false,"values":["all","open","use_key","hacking","custom_message"]}]}}"""u8,
        171 => """{"id":"forge.query.map.item_type","owner":"forge.module.gtfo.map","kind":"state","label":"物品种类","version":"1.0.0","parameters":{"description":"读一件物品是哪一类（大件搬运物、钥匙卡、小件拾取物、资源包、消耗品、神器、商品或其他），并给出它的原版物品编号。","summary":"读一件物品是哪一类（大件搬运物、钥匙卡、小件拾取物、资源包、消耗品、神器、商品或其他），并给出它的原版物品编号。","summaryEn":"Reads which type an item is (large carry item, key card, small pickup, resource pack, consumable, artifact, commodity or other) and gives its game item number.","labelEn":"Item type","support":"authoring-contract-only"},"graph":{"domains":["map","room","tool","consumable","logic"],"execution":"query","inputs":[{"id":"item","type":"entity","entityKinds":["gtfo.level_object"]}],"outputs":[{"id":"kind","type":"enum","schema":"item_kind"},{"id":"item_id","type":"integer"}],"parameters":[],"reads":["world"]}}"""u8,
        172 => """{"id":"forge.query.map.terminal_content","owner":"forge.module.gtfo.map","kind":"state","label":"终端上有没有这条命令或日志","version":"1.0.0","parameters":{"description":"读终端上有没有某条命令或某篇日志，以及它在不在可读列表里。","summary":"读终端上有没有某条命令或某篇日志，以及它在不在可读列表里。","summaryEn":"Reads whether a terminal command or log is present, and whether it is visible.","labelEn":"Terminal command or log present","support":"authoring-contract-only"},"graph":{"domains":["map","logic"],"execution":"query","inputs":[{"id":"terminal","type":"entity","entityKinds":["gtfo.map_object.terminal"]},{"id":"text","type":"string"}],"outputs":[{"id":"present","type":"boolean"},{"id":"visible","type":"boolean"}],"parameters":[{"id":"kind","type":"enum","role":"structural","required":true,"values":["command","log"]}]}}"""u8,
        173 => """{"id":"forge.query.map.trigger_zone_members","owner":"forge.module.gtfo.map","kind":"state","label":"触发区里现在有谁","version":"1.0.0","parameters":{"description":"读一个触发区此刻有哪些玩家或敌人在里面，按走进去的先后排列。","summary":"读一个触发区此刻有哪些玩家或敌人在里面，按走进去的先后排列。","summaryEn":"Reads who is currently inside a trigger zone (players and enemies), ordered by when they entered.","labelEn":"Who is in a trigger zone","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"query","inputs":[{"id":"zone","type":"entity","entityKinds":["gtfo.map_object"]}],"outputs":[{"id":"targets","type":"entity","cardinality":"many","entityKinds":["gtfo.player","gtfo.enemy"]}],"parameters":[],"reads":["world"]}}"""u8,
        174 => """{"id":"forge.query.map.wave_state","owner":"forge.module.gtfo.map","kind":"state","label":"刷怪波次是否仍在运行","version":"1.0.0","parameters":{"description":"读这条生存波次事件是否仍在运行，包含两轮刷怪之间的等待；停止事件不表示它生成的敌人已全部死亡。","summary":"读这条生存波次事件是否仍在运行，包含两轮刷怪之间的等待；停止事件不表示它生成的敌人已全部死亡。","summaryEn":"Reads whether this survival-wave event is still running, including pauses between spawn cycles. Stopping the event does not mean its spawned enemies are all dead.","labelEn":"Wave running","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"query","inputs":[{"id":"wave","type":"handle","handleKind":"effect","lifetime":"encounter"}],"outputs":[{"id":"active","type":"boolean"}],"parameters":[],"reads":["world"]}}"""u8,
        175 => """{"id":"forge.query.map.world_event_condition","owner":"forge.module.gtfo.map","kind":"state","label":"世界事件条件是否满足","version":"1.0.0","parameters":{"description":"读关卡里某个世界事件条件槽现在是否已满足。","summary":"读关卡里某个世界事件条件槽现在是否已满足。","summaryEn":"Reads whether one world event condition slot is currently satisfied.","labelEn":"World event condition","support":"authoring-contract-only"},"graph":{"domains":["map","logic"],"execution":"query","inputs":[{"id":"condition_slot","type":"resource","resourceKind":"objective","schema":"forge.resource.objective"}],"outputs":[{"id":"solved","type":"boolean"}],"parameters":[],"reads":["world"]}}"""u8,
        176 => """{"id":"forge.query.objective.state","owner":"forge.module.gtfo.map","kind":"state","label":"目标状态与倒计时","version":"1.0.0","parameters":{"description":"读某一层目标的当前状态、链位置，和状态里带的倒计时数值。","summary":"读某一层目标的当前状态、链位置，和状态里带的倒计时数值。","summaryEn":"Reads one objective layer's current state, chain position and the countdown value it carries.","labelEn":"Objective state and countdown","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"query","inputs":[{"id":"objective","type":"resource","resourceKind":"objective","schema":"forge.resource.objective"},{"id":"terminal","type":"entity","entityKinds":["gtfo.map_object.terminal"],"optional":true}],"outputs":[{"id":"kind","type":"enum","schema":"objective_type"},{"id":"timed","type":"boolean"},{"id":"phase","type":"enum","schema":"objective_status"},{"id":"sub_phase","type":"enum","schema":"objective_sub_status"},{"id":"chain_index","type":"integer"},{"id":"start_time","type":"number","unit":"tick"},{"id":"solve_on_death","type":"boolean"},{"id":"exit_wave_triggered","type":"boolean"},{"id":"items_solved","type":"integer"},{"id":"required_items","type":"integer"},{"id":"remaining","type":"number","unit":"tick","nullable":true},{"id":"progress","type":"string","nullable":true},{"id":"round","type":"string","nullable":true},{"id":"connected_terminal","type":"entity","entityKinds":["gtfo.map_object.terminal"],"nullable":true}],"parameters":[],"reads":["world"]}}"""u8,
        177 => """{"id":"forge.query.player.aim","owner":"forge.module.gtfo.player","kind":"state","label":"玩家瞄准方向","version":"1.0.0","parameters":{"description":"读一个玩家此刻的瞄准起点和瞄准方向。","summary":"读一个玩家此刻的瞄准起点和瞄准方向。","summaryEn":"Reads where a player is aiming from and the direction they are aiming in.","labelEn":"Player aim","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"query","inputs":[{"id":"player","type":"entity","entityKinds":["gtfo.player"]}],"outputs":[{"id":"origin","type":"vector3","unit":"m"},{"id":"direction","type":"vector3"}],"parameters":[],"reads":["world"]}}"""u8,
        178 => """{"id":"forge.query.player.backpack_slot","owner":"forge.module.gtfo.player","kind":"state","label":"玩家背包里的一个槽位","version":"1.0.0","parameters":{"description":"读取指定原版背包槽位是否有物品、物品编号、状态和是否已载入；空槽位有明确读数。","summary":"读取指定原版背包槽位是否有物品、物品编号、状态和是否已载入；空槽位有明确读数。","summaryEn":"Reads one backpack slot: whether it holds an item, the item number, its status and whether the item is spawned.","labelEn":"Player backpack slot","support":"authoring-contract-only"},"graph":{"domains":["map","player","logic"],"execution":"query","inputs":[{"id":"player","type":"entity","entityKinds":["gtfo.player"]},{"id":"slot","type":"integer","unit":"index","minimum":0}],"outputs":[{"id":"occupied","type":"boolean"},{"id":"item_id","type":"integer","nullable":true},{"id":"status","type":"enum","nullable":true,"schema":"backpack_item_status"},{"id":"loaded","type":"boolean"},{"id":"gear_id","type":"integer","nullable":true}],"parameters":[]}}"""u8,
        179 => """{"id":"forge.query.player.carried_item","owner":"forge.module.gtfo.player","kind":"state","label":"玩家背着的大件物品","version":"1.0.0","parameters":{"description":"读一个玩家背着的大件物品，没背时为空。","summary":"读一个玩家背着的大件物品，没背时为空。","summaryEn":"Reads the expedition item one player carries, empty when nothing is carried.","labelEn":"Carried item","support":"authoring-contract-only"},"graph":{"domains":["map","player","logic"],"execution":"query","inputs":[{"id":"player","type":"entity","entityKinds":["gtfo.player"]}],"outputs":[{"id":"item","type":"entity","nullable":true}],"parameters":[]}}"""u8,
        180 => """{"id":"forge.query.player.infection","owner":"forge.module.gtfo.player","kind":"state","label":"玩家感染值","version":"1.0.0","parameters":{"description":"读一个玩家当前的感染值。","summary":"读一个玩家当前的感染值。","summaryEn":"Reads one player's current infection value.","labelEn":"Player infection","support":"authoring-contract-only"},"graph":{"domains":["map","player","logic"],"execution":"query","inputs":[{"id":"player","type":"entity","entityKinds":["gtfo.player"]}],"outputs":[{"id":"value","type":"number","unit":"ratio_0_1"}],"parameters":[]}}"""u8,
        181 => """{"id":"forge.query.player.item_count","owner":"forge.module.gtfo.weapon","kind":"state","label":"玩家口袋里某种物品有几件","version":"1.0.0","parameters":{"description":"读一个玩家口袋里某种物品有几件。","summary":"读一个玩家口袋里某种物品有几件。","summaryEn":"Reads how many of one item a player carries in the pocket.","labelEn":"Pocket item count","support":"authoring-contract-only"},"graph":{"domains":["player","logic"],"execution":"query","inputs":[{"id":"holder","type":"entity","entityKinds":["gtfo.player"]},{"id":"item","type":"resource","resourceKind":"item","schema":"forge.resource.item"}],"outputs":[{"id":"count","type":"integer"}],"parameters":[]}}"""u8,
        182 => """{"id":"forge.query.player.movement_state","owner":"forge.module.gtfo.player","kind":"state","label":"读取玩家移动状态","version":"1.0.0","parameters":{"description":"读出玩家当前的移动状态与已经持续多久。","summary":"读出玩家当前的移动状态与已经持续多久。","summaryEn":"Reads a player’s current movement state and how long it has lasted.","labelEn":"Player movement state","support":"authoring-contract-only"},"graph":{"domains":["map","player","logic"],"execution":"query","inputs":[{"entityKinds":["gtfo.player"],"id":"player","type":"entity"}],"outputs":[{"id":"state","schema":"player_movement_state","type":"enum"},{"id":"since","type":"number","unit":"tick"}],"parameters":[],"reads":["world"]}}"""u8,
        183 => """{"id":"forge.query.player.stamina","owner":"forge.module.gtfo.player","kind":"state","label":"玩家体力","version":"1.0.0","parameters":{"description":"读一个玩家当前的体力值、上限与比例。其他玩家的体力是他们的机器隔一会儿报一次的，刚改完马上读，可能还是改之前的数。","summary":"读一个玩家当前的体力值、上限与比例。其他玩家的体力是他们的机器隔一会儿报一次的，刚改完马上读，可能还是改之前的数。","summaryEn":"Reads a player's current stamina, its maximum and the ratio between them. Another player's stamina is reported by their machine every so often, so a read right after a change may still show the old value.","labelEn":"Player stamina","support":"authoring-contract-only"},"graph":{"domains":["map","player","logic"],"execution":"query","inputs":[{"id":"player","type":"entity","entityKinds":["gtfo.player"]}],"outputs":[{"id":"value","type":"number","unit":"ratio_0_1"},{"id":"maximum","type":"number"},{"id":"fraction","type":"number"}],"parameters":[],"reads":["world"]}}"""u8,
        184 => """{"id":"forge.query.player.text_language","owner":"forge.module.gtfo.player","kind":"state","label":"玩家文字语言","version":"1.0.0","parameters":{"description":"读取一个玩家当前使用的文字语言，包括其个人选择或游戏语言。","summary":"读取一个玩家当前使用的文字语言，包括其个人选择或游戏语言。","summaryEn":"Read one player’s effective text language, including their personal choice or game language.","labelEn":"Player text language","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"query","inputs":[{"id":"player","type":"entity","entityKinds":["gtfo.player"]}],"outputs":[{"id":"language","type":"enum","schema":"text_language"}],"parameters":[],"reads":["world"]}}"""u8,
        185 => """{"id":"forge.query.player.tool","owner":"forge.module.gtfo.player","kind":"state","label":"当前手持装备弹药池与口袋物品","version":"1.0.0","parameters":{"description":"读一个玩家手上物品的职业弹药池，和背包里的消耗品堆叠。","summary":"读一个玩家手上物品的职业弹药池，和背包里的消耗品堆叠。","summaryEn":"Reads the class-ammunition pool of the item one player holds and the consumable stacks in the backpack.","labelEn":"Held equipment ammo pool and pocket items","support":"authoring-contract-only"},"graph":{"domains":["map","player","logic"],"execution":"query","inputs":[{"id":"player","type":"entity","entityKinds":["gtfo.player"]}],"outputs":[{"id":"item","type":"entity","nullable":true},{"id":"ammo","type":"integer"},{"id":"ammo_max","type":"integer"},{"id":"count","type":"integer"},{"id":"stacks","type":"integer"}],"parameters":[]}}"""u8,
        186 => """{"id":"forge.query.player.wielded_gear","owner":"forge.module.gtfo.player","kind":"state","label":"读取手持装备和槽位","version":"1.0.0","parameters":{"description":"读一个玩家手上拿着的装备，空着手时为空。","summary":"读一个玩家手上拿着的装备，空着手时为空。","summaryEn":"Reads the equipment one player is holding, empty when the hands are free.","labelEn":"Read held equipment and slot","support":"authoring-contract-only"},"graph":{"domains":["map","player","logic"],"execution":"query","inputs":[{"id":"player","type":"entity","entityKinds":["gtfo.player"]}],"outputs":[{"id":"equipment","type":"entity","entityKinds":["gtfo.equipment"],"nullable":true},{"id":"slot","type":"integer","unit":"index","minimum":0}],"parameters":[]}}"""u8,
        187 => """{"id":"forge.query.projectile.state","owner":"forge.module.gtfo.weapon","kind":"state","label":"飞行子弹现在在哪","version":"1.0.0","parameters":{"description":"读一枚飞行中的子弹此刻在哪、朝哪飞、还在不在；子弹消失后只回答不在了。","summary":"读一枚飞行中的子弹此刻在哪、朝哪飞、还在不在；子弹消失后只回答不在了。","summaryEn":"Reads where one flying bullet is now, which way it flies and whether it still exists; once it is gone the answer is only that it is gone.","labelEn":"Flying bullet state","support":"authoring-contract-only"},"graph":{"domains":["weapon","tool","logic"],"execution":"query","inputs":[{"id":"projectile","type":"handle","handleKind":"projectile","lifetime":"encounter"}],"outputs":[{"id":"position","type":"vector3","unit":"m","nullable":true},{"id":"direction","type":"vector3","nullable":true},{"id":"alive","type":"boolean"}],"parameters":[]}}"""u8,
        188 => """{"id":"forge.query.result.read","owner":"forge.module.trigger","kind":"state","label":"读取动作结果","version":"1.0.0","parameters":{"description":"查看这次动作的结果行数，或按明确索引读取一行的状态、是否确认生效与原因。不确定是否生效时保持未确定；索引越界会明确报错。","summary":"查看这次动作的结果行数，或按明确索引读取一行的状态、是否确认生效与原因。不确定是否生效时保持未确定；索引越界会明确报错。","summaryEn":"Counts the rows this action produced, or reads one explicitly selected row’s status, whether it took effect and reason. An unknown result stays unknown; an out-of-range index is an explicit read failure.","labelEn":"Read action result","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"query","inputs":[{"id":"result","type":"result","schema":"forge.result.common"},{"id":"row_index","type":"integer","minimum":0,"when":{"parameter":"mode","value":"row"}}],"outputs":[{"id":"count","type":"integer"},{"id":"status","type":"enum","schema":"execution_outcome","when":{"parameter":"mode","value":"row"}},{"id":"committed","type":"boolean","nullable":true,"when":{"parameter":"mode","value":"row"}},{"id":"code","type":"string","when":{"parameter":"mode","value":"row"}}],"parameters":[{"id":"mode","type":"enum","role":"structural","required":true,"values":["count","row"]}],"reads":["kernel"]}}"""u8,
        189 => """{"id":"forge.query.space.forward_positions","owner":"forge.module.gtfo.map","kind":"state","label":"前方合法随机位置","version":"1.0.0","parameters":{"description":"在前方的方盒或扇形范围里找几个能走到的随机位置，带出找到的位置和数量，以及是否因为尝试次数用完而没找够。方盒填宽度（米），扇形填张开角度（度）。","summary":"在前方的方盒或扇形范围里找几个能走到的随机位置，带出找到的位置和数量，以及是否因为尝试次数用完而没找够。方盒填宽度（米），扇形填张开角度（度）。","summaryEn":"Finds random reachable positions in a box or sector ahead, with the positions, how many were found, and whether the attempts ran out first. A box takes a width in metres, a sector an opening angle in degrees.","labelEn":"Legal random positions ahead","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"query","inputs":[{"id":"dimension","type":"integer"},{"id":"origin","type":"vector3"},{"id":"direction","type":"vector3"},{"id":"near","type":"number","unit":"m"},{"id":"far","type":"number","unit":"m"},{"id":"width","type":"number","unit":"m","optional":true},{"id":"angle","type":"number","unit":"deg","optional":true,"minimum":0,"maximum":180},{"id":"count","type":"number","minimum":0,"maximum":128},{"id":"attempts","type":"number","minimum":0,"maximum":4096},{"id":"seed","type":"number"}],"outputs":[{"id":"positions","type":"vector3","cardinality":"many"},{"id":"actual_count","type":"integer"},{"id":"exhausted","type":"boolean"}],"parameters":[{"id":"shape","type":"enum","role":"structural","required":true,"values":["box","sector"]}],"reads":["world"]}}"""u8,
        190 => """{"id":"forge.query.space.line_of_sight","owner":"forge.module.trigger","kind":"state","label":"两点之间看得见吗","version":"1.0.0","parameters":{"description":"判断两点之间有没有被地形挡住，可按哨戒炮索敌的遮挡规则判断。","summary":"判断两点之间有没有被地形挡住，可按哨戒炮索敌的遮挡规则判断。","summaryEn":"Tells whether terrain blocks the line between two points, optionally with the sentry gun detection rule.","labelEn":"Line of sight","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"query","reads":["world"],"inputs":[{"id":"from","type":"vector3","unit":"m"},{"id":"to","type":"vector3","unit":"m"}],"outputs":[{"id":"visible","type":"boolean"}],"parameters":[{"id":"blockers","type":"enum","role":"structural","required":true,"values":["world","sentry_detection"]}]}}"""u8,
        191 => """{"id":"forge.query.space.point_in_area","owner":"forge.module.gtfo.map","kind":"state","label":"位置在命名范围内","version":"1.0.0","parameters":{"description":"判断一个位置是否在作者点名的范围里；范围跟着房间的位置和朝向走，边界判断与范围对象本身一致。","summary":"判断一个位置是否在作者点名的范围里；范围跟着房间的位置和朝向走，边界判断与范围对象本身一致。","summaryEn":"Tests whether a position is inside the named area; the area follows its room’s position and rotation, and the edge test matches the area object itself.","labelEn":"Position inside named area","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"query","inputs":[{"id":"field","type":"entity","entityKinds":["gtfo.map_object"]},{"id":"position","type":"vector3"}],"outputs":[{"id":"inside","type":"boolean"}],"parameters":[],"reads":["world"]}}"""u8,
        192 => """{"id":"forge.query.weapon.gate","owner":"forge.module.gtfo.weapon","kind":"state","label":"读取武器能否操作","version":"1.0.0","parameters":{"description":"读出当前装备现在能否切枪、换弹、跑动、交互、瞄准；只读，不改武器。","summary":"读出当前装备现在能否切枪、换弹、跑动、交互、瞄准；只读，不改武器。","summaryEn":"Reads whether the held equipment can switch, reload, run, interact or aim right now; read only.","labelEn":"Can the weapon do it","support":"authoring-contract-only"},"graph":{"domains":["weapon","tool","consumable","player","logic"],"execution":"query","inputs":[{"id":"equipment","type":"entity","entityKinds":["gtfo.equipment"]}],"outputs":[{"id":"value","type":"boolean"}],"parameters":[{"id":"gate","type":"enum","role":"structural","required":true,"values":["switch","reload","run","interact","aim"]}],"reads":["world"]}}"""u8,
        193 => """{"id":"forge.query.weapon.profile","owner":"forge.module.gtfo.weapon","kind":"state","label":"武器散布与后坐参数","version":"1.0.0","parameters":{"description":"读一件武器当前的散布锥角、移动散布、瞄准散布、后坐力与回复参数。","summary":"读一件武器当前的散布锥角、移动散布、瞄准散布、后坐力与回复参数。","summaryEn":"Reads one weapon’s spread cone, movement and aim spread, recoil and recovery values.","labelEn":"Weapon recoil and spread profile","support":"authoring-contract-only"},"graph":{"domains":["weapon","logic"],"execution":"query","inputs":[{"id":"equipment","type":"entity","entityKinds":["gtfo.equipment"]}],"outputs":[{"id":"spread_cone","type":"number","unit":"deg"},{"id":"spread_movement_scale","type":"number"},{"id":"spread_aim_scale","type":"number"},{"id":"recoil_horizontal","type":"number"},{"id":"recoil_vertical","type":"number"},{"id":"recoil_recovery","type":"number"},{"id":"recoil_camera_kick","type":"number"}],"parameters":[]}}"""u8,
        194 => """{"id":"forge.selector.target.area","owner":"forge.module.trigger","kind":"selector","label":"按范围定义筛选目标","version":"1.0.0","parameters":{"description":"从候选对象中选出位于指定范围内的对象；范围以给定的位置为中心。","summary":"从候选对象中选出位于指定范围内的对象；范围以给定的位置为中心。","summaryEn":"Keeps candidates inside the chosen range, centered on the supplied position.","labelEn":"Filter by an area definition","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"query","inputs":[{"id":"field","type":"resource","resourceKind":"area_field","schema":"forge.resource.area_field"},{"id":"candidates","type":"entity","cardinality":"many"},{"id":"center","type":"vector3","unit":"m"}],"outputs":[{"id":"targets","type":"entity","cardinality":"many","entityKindsFrom":"candidates"}],"parameters":[{"id":"empty","type":"enum","role":"structural","required":true,"set":"empty_policy"},{"id":"unloaded","type":"enum","role":"structural","required":true,"set":"empty_policy"}]}}"""u8,
        195 => """{"id":"forge.selector.target.chain","owner":"forge.module.trigger","kind":"selector","label":"有次数与去重规则的连锁目标","version":"1.0.0","parameters":{"description":"像连锁闪电一样一跳一跳往下选。","summary":"像连锁闪电一样一跳一跳往下选。","summaryEn":"Hops from target to target like chain lightning.","labelEn":"Chain","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"query","inputs":[{"id":"origin","type":"entity"},{"id":"candidates","type":"entity","cardinality":"many"},{"id":"hops","type":"integer","minimum":1,"maximum":64},{"id":"radius","type":"number","unit":"m"}],"outputs":[{"id":"targets","type":"entity","cardinality":"many","entityKindsFrom":"candidates"}],"parameters":[{"id":"empty","type":"enum","role":"structural","required":true,"set":"empty_policy"}]}}"""u8,
        196 => """{"id":"forge.selector.target.distinct","owner":"forge.module.trigger","kind":"selector","label":"去掉重复目标","version":"1.0.0","parameters":{"description":"去掉重复的目标。","summary":"去掉重复的目标。","summaryEn":"Drops duplicate targets.","labelEn":"Distinct","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"query","inputs":[{"id":"candidates","type":"entity","cardinality":"many"}],"outputs":[{"id":"targets","type":"entity","cardinality":"many","entityKindsFrom":"candidates"}],"parameters":[{"id":"empty","type":"enum","role":"structural","required":true,"set":"empty_policy"}]}}"""u8,
        197 => """{"id":"forge.selector.target.enemies","owner":"forge.module.gtfo.enemy","kind":"selector","label":"全部敌人","version":"1.0.0","parameters":{"description":"读取当前世界中身份有效的敌人集合；不把敌人种类等同于敌对关系。","summary":"读取当前世界中身份有效的敌人集合；不把敌人种类等同于敌对关系。","summaryEn":"Lists current enemy-kind entities without assuming hostility.","labelEn":"All enemies","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"query","inputs":[{"id":"zone","type":"resource","resourceKind":"zone","schema":"forge.resource.zone","optional":true},{"id":"center","type":"vector3","unit":"m","optional":true},{"id":"radius","type":"number","unit":"m","optional":true}],"outputs":[{"id":"targets","type":"entity","cardinality":"many","entityKinds":["gtfo.enemy"]}],"parameters":[]}}"""u8,
        198 => """{"id":"forge.selector.target.event_target","owner":"forge.module.trigger","kind":"selector","label":"事件作用的对象","version":"1.0.0","parameters":{"description":"选中事件里被作用的那个对象。","summary":"选中事件里被作用的那个对象。","summaryEn":"Picks the thing the event acted on.","labelEn":"Event target","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"query","inputs":[],"outputs":[{"id":"target","type":"entity","nullable":true}],"parameters":[]}}"""u8,
        199 => """{"id":"forge.selector.target.filter","owner":"forge.module.trigger","kind":"selector","label":"筛选目标","version":"1.0.0","parameters":{"description":"用一套目标规则筛掉不要的。","summary":"用一套目标规则筛掉不要的。","summaryEn":"Filters candidates through a targeting rule.","labelEn":"Filter targets","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"query","inputs":[{"id":"anchor","type":"entity"},{"cardinality":"many","id":"candidates","type":"entity"},{"id":"player_slot","type":"integer","optional":true}],"outputs":[{"cardinality":"many","id":"targets","type":"entity","entityKindsFrom":"candidates"}],"parameters":[{"id":"kind","required":false,"role":"structural","type":"enum","values":["any","enemy","player"]},{"id":"relation","required":false,"role":"structural","set":"recipient_relation","type":"enum"},{"id":"state","required":false,"role":"structural","type":"enum","values":["any","sleeping","awake"]},{"id":"dimension","required":false,"role":"structural","type":"integer"},{"id":"damageable_doors","required":false,"role":"structural","type":"boolean"},{"id":"include_self","required":false,"role":"structural","type":"boolean"},{"id":"empty","required":true,"role":"structural","set":"empty_policy","type":"enum"},{"id":"include_bots","type":"boolean","role":"structural","required":false},{"id":"slot_overflow","type":"enum","role":"structural","required":false,"values":["none","fill_present"]}]}}"""u8,
        200 => """{"id":"forge.selector.target.instigator","owner":"forge.module.trigger","kind":"selector","label":"引发者","version":"1.0.0","parameters":{"description":"选中触发卡带出的引发者；触发卡没有带出引发者时为空。","summary":"选中触发卡带出的引发者；触发卡没有带出引发者时为空。","summaryEn":"Picks the instigator the trigger carries; empty when the trigger carries none.","labelEn":"Instigator","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"query","inputs":[],"outputs":[{"id":"target","type":"entity","nullable":true}],"parameters":[]}}"""u8,
        201 => """{"id":"forge.selector.target.limit","owner":"forge.module.trigger","kind":"selector","label":"限制最多目标数","version":"1.0.0","parameters":{"description":"最多留下这么多个。","summary":"最多留下这么多个。","summaryEn":"Keeps at most this many.","labelEn":"Limit","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"query","inputs":[{"id":"candidates","type":"entity","cardinality":"many"},{"id":"max_targets","type":"integer","minimum":1,"maximum":256}],"outputs":[{"id":"targets","type":"entity","cardinality":"many","entityKindsFrom":"candidates"}],"parameters":[{"id":"empty","type":"enum","role":"structural","required":true,"set":"empty_policy"}]}}"""u8,
        202 => """{"id":"forge.selector.target.map_object","owner":"forge.module.gtfo.map","kind":"selector","label":"选一个物品","version":"1.0.0","parameters":{"description":"选中本关的门、终端、发电机、触发区、传送箱或区域。选择区域时，雾和灯光效果作用于该区域；所选对象必须存在。","summary":"选中本关的门、终端、发电机、触发区、传送箱或区域。选择区域时，雾和灯光效果作用于该区域；所选对象必须存在。","summaryEn":"Selects a door, terminal, generator, trigger zone, shuttlebox or zone in this level. Fog and lighting affect the chosen zone. The selected object must exist.","labelEn":"Pick an object on the map","support":"authoring-contract-only"},"graph":{"domains":["map","room","tool","consumable","logic"],"execution":"query","inputs":[],"outputs":[{"id":"target","type":"entity","entityKindsFromParameter":"address"}],"parameters":[{"id":"address","type":"object-address","role":"structural","required":true}]}}"""u8,
        203 => """{"id":"forge.selector.target.nearest","owner":"forge.module.trigger","kind":"selector","label":"最近 / 最远的目标","version":"1.0.0","parameters":{"description":"按距离取最近或最远的几个。","summary":"按距离取最近或最远的几个。","summaryEn":"Picks the nearest or farthest few by distance.","labelEn":"Nearest or farthest targets","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"query","inputs":[{"id":"anchor","type":"entity"},{"id":"candidates","type":"entity","cardinality":"many"},{"id":"max_targets","type":"integer","minimum":1,"maximum":256}],"outputs":[{"id":"targets","type":"entity","cardinality":"many","entityKindsFrom":"candidates"}],"parameters":[{"id":"empty","type":"enum","role":"structural","required":true,"set":"empty_policy"},{"id":"direction","type":"enum","role":"structural","required":false,"values":["nearest","farthest"]}]}}"""u8,
        204 => """{"id":"forge.selector.target.object_group","owner":"forge.module.gtfo.map","kind":"selector","label":"选取同组放置物","version":"1.0.0","parameters":{"description":"按组名选取本关已放置的同组触发区、放置模型和交互点；本关没有这个组时会说明原因。","summary":"按组名选取本关已放置的同组触发区、放置模型和交互点；本关没有这个组时会说明原因。","summaryEn":"Selects every placed trigger zone, model and interaction point of a named group in this level; a group with nothing placed returns a refusal.","labelEn":"Select placed objects in a group","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"query","inputs":[],"outputs":[{"id":"targets","type":"entity","entityKinds":["gtfo.map_object"],"cardinality":"many"}],"parameters":[{"id":"group","type":"string","role":"structural","required":true}]}}"""u8,
        205 => """{"id":"forge.selector.target.owner","owner":"forge.module.trigger","kind":"selector","label":"所属者","version":"1.0.0","parameters":{"description":"选中触发卡带出的所属者（例如「变量改变时」带出的变量主人）；触发卡没有带出所属者时为空。","summary":"选中触发卡带出的所属者（例如「变量改变时」带出的变量主人）；触发卡没有带出所属者时为空。","summaryEn":"Picks the owner the trigger carries (for example whose variable changed); empty when the trigger carries none.","labelEn":"Owner","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"query","inputs":[],"outputs":[{"id":"target","type":"entity","nullable":true}],"parameters":[]}}"""u8,
        206 => """{"id":"forge.selector.target.partition","owner":"forge.module.trigger","kind":"selector","label":"按一项属性分成两堆","version":"1.0.0","parameters":{"description":"按种类、阵营、生死或标签把目标分成两堆：先选按哪一项分，再在「要匹配的值」里选一个，符合的进一堆，其余进另一堆。","summary":"按种类、阵营、生死或标签把目标分成两堆：先选按哪一项分，再在「要匹配的值」里选一个，符合的进一堆，其余进另一堆。","summaryEn":"Splits targets into two piles by kind, side, life state or tag: pick what to split on, pick the value to match, and the matches go in one pile and the rest in the other.","labelEn":"Split in two","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"query","inputs":[{"id":"candidates","type":"entity","cardinality":"many"},{"id":"key","type":"string"}],"outputs":[{"id":"matched","type":"entity","cardinality":"many","entityKindsFrom":"candidates"},{"id":"rest","type":"entity","cardinality":"many","entityKindsFrom":"candidates"}],"parameters":[{"id":"field","type":"enum","role":"structural","required":true,"values":["kind","faction","life_state","tag"]},{"id":"empty","type":"enum","role":"structural","required":true,"set":"empty_policy"}]}}"""u8,
        207 => """{"id":"forge.selector.target.players","owner":"forge.module.gtfo.player","kind":"selector","label":"全部玩家","version":"1.0.0","parameters":{"description":"读取当前世界中身份有效的玩家集合；关系与范围由后续选择器处理。","summary":"读取当前世界中身份有效的玩家集合；关系与范围由后续选择器处理。","summaryEn":"Lists current player entities. Relations and spatial filtering are separate operations.","labelEn":"All players","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"query","inputs":[],"outputs":[{"id":"targets","type":"entity","cardinality":"many","entityKinds":["gtfo.player"]}],"parameters":[]}}"""u8,
        208 => """{"id":"forge.selector.target.random","owner":"forge.module.trigger","kind":"selector","label":"从候选里随机取 N 个","version":"1.0.0","parameters":{"description":"随机挑几个，可按权重抽取；固定种子时每次都抽中同一批，选「每次触发重新抽」时每次触发各抽一批。","summary":"随机挑几个，可按权重抽取；固定种子时每次都抽中同一批，选「每次触发重新抽」时每次触发各抽一批。","summaryEn":"Picks a few at random, optionally by weight; a fixed seed gives the same pick every time, and New draw each trigger picks again for every trigger.","labelEn":"Random","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"query","inputs":[{"id":"candidates","type":"entity","cardinality":"many"},{"id":"count","type":"integer","minimum":1,"maximum":256},{"id":"seed","type":"integer","minimum":0,"maximum":4294967295},{"id":"weights","type":"number","cardinality":"many","optional":true}],"outputs":[{"id":"targets","type":"entity","cardinality":"many","entityKindsFrom":"candidates"}],"parameters":[{"id":"seed_mode","type":"enum","role":"structural","required":true,"values":["fixed","session"]},{"id":"empty","type":"enum","role":"structural","required":true,"set":"empty_policy"},{"id":"allow_repeats","type":"boolean","role":"structural","required":false}]}}"""u8,
        209 => """{"id":"forge.selector.target.self","owner":"forge.module.trigger","kind":"selector","label":"这个对象本身","version":"1.0.0","parameters":{"description":"选中这块逻辑挂在的东西本身。","summary":"选中这块逻辑挂在的东西本身。","summaryEn":"Picks the thing this logic is attached to.","labelEn":"Self","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"query","inputs":[],"outputs":[{"id":"target","type":"entity"}],"parameters":[]}}"""u8,
        210 => """{"id":"forge.selector.target.shape_overlap","owner":"forge.module.trigger","kind":"selector","label":"范围内的目标","version":"1.0.0","parameters":{"description":"用球、锥、盒、柱或胶囊圈一片范围找东西。","summary":"用球、锥、盒、柱或胶囊圈一片范围找东西。","summaryEn":"Picks everything inside a sphere, cone, box, cylinder or capsule.","labelEn":"Targets in an area","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"query","inputs":[{"id":"candidates","type":"entity","cardinality":"many"},{"id":"center","type":"vector3","unit":"m"},{"id":"radius","type":"number","unit":"m"},{"id":"angle","type":"number","unit":"deg"},{"id":"height","type":"number","unit":"m"},{"id":"extents","type":"vector3","unit":"m"},{"id":"direction","type":"vector3","optional":true}],"outputs":[{"id":"targets","type":"entity","cardinality":"many","entityKindsFrom":"candidates"}],"parameters":[{"id":"shape","type":"enum","role":"structural","required":true,"set":"query_shape"},{"id":"empty","type":"enum","role":"structural","required":true,"set":"empty_policy"}]}}"""u8,
        211 => """{"id":"forge.selector.target.sort","owner":"forge.module.trigger","kind":"selector","label":"排序目标","version":"1.0.0","parameters":{"description":"按距离、生命或角度给候选排序，并选择升序或降序。","summary":"按距离、生命或角度给候选排序，并选择升序或降序。","summaryEn":"Orders candidates by distance, health or angle, ascending or descending.","labelEn":"Sort","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"query","inputs":[{"id":"candidates","type":"entity","cardinality":"many"},{"id":"anchor","type":"entity","optional":true},{"id":"direction","type":"vector3","optional":true}],"outputs":[{"id":"targets","type":"entity","cardinality":"many","entityKindsFrom":"candidates"}],"parameters":[{"id":"key","type":"enum","role":"structural","required":true,"values":["distance","health","angle"]},{"id":"order","type":"enum","role":"structural","required":true,"values":["ascending","descending"]},{"id":"empty","type":"enum","role":"structural","required":true,"set":"empty_policy"}]}}"""u8,
        212 => """{"id":"forge.selector.target.source","owner":"forge.module.trigger","kind":"selector","label":"直接来源","version":"1.0.0","parameters":{"description":"选中直接造成这件事的东西。","summary":"选中直接造成这件事的东西。","summaryEn":"Picks whatever directly caused this.","labelEn":"Source","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"query","inputs":[],"outputs":[{"id":"target","type":"entity","nullable":true}],"parameters":[]}}"""u8,
        213 => """{"id":"forge.selector.target.union","owner":"forge.module.trigger","kind":"selector","label":"目标集合运算（并 / 交 / 差）","version":"1.0.0","parameters":{"description":"两组目标取并集、交集或差集。","summary":"两组目标取并集、交集或差集。","summaryEn":"Union, intersection or difference of two target sets.","labelEn":"Set operation","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"query","inputs":[{"id":"a","type":"entity","cardinality":"many"},{"id":"b","type":"entity","cardinality":"many"}],"outputs":[{"id":"targets","type":"entity","cardinality":"many"}],"parameters":[{"id":"empty","type":"enum","role":"structural","required":true,"set":"empty_policy"},{"id":"operation","type":"enum","role":"structural","required":false,"values":["union","intersection","difference"]}]}}"""u8,
        214 => """{"id":"forge.selector.target.zone","owner":"forge.module.gtfo.map","kind":"selector","label":"所在区域","version":"1.0.0","parameters":{"description":"选中某个对象所在的区域，或按维度、楼层和区域号点名一个区域。","summary":"选中某个对象所在的区域，或按维度、楼层和区域号点名一个区域。","summaryEn":"Picks the zone something is in, or names one by dimension, layer and zone number.","labelEn":"Zone","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"query","inputs":[{"id":"anchor","type":"entity","optional":true},{"id":"dimension_index","type":"integer","optional":true},{"id":"local_index","type":"integer","optional":true}],"outputs":[{"id":"zone","type":"resource","resourceKind":"zone","schema":"forge.resource.zone","nullable":true}],"parameters":[{"id":"layer_type","type":"enum","role":"structural","required":false,"values":["main","secondary","third"]}]}}"""u8,
        215 => """{"id":"forge.selector.target.zone_members","owner":"forge.module.trigger","kind":"selector","label":"区域内的对象","version":"1.0.0","parameters":{"description":"从候选里挑出位于指定区域内的实体。","summary":"从候选里挑出位于指定区域内的实体。","summaryEn":"Picks the candidates that are inside the chosen zone.","labelEn":"Entities inside a zone","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"query","inputs":[{"id":"candidates","type":"entity","cardinality":"many"},{"id":"zone","type":"resource","resourceKind":"zone","schema":"forge.resource.zone"},{"id":"area","type":"integer","optional":true}],"outputs":[{"id":"targets","type":"entity","cardinality":"many","entityKindsFrom":"candidates"}],"parameters":[{"id":"empty","type":"enum","role":"structural","required":true,"set":"empty_policy"}]}}"""u8,
        216 => """{"id":"forge.trigger.combat.aim_state","owner":"forge.module.gtfo.weapon","kind":"trigger","label":"瞄准状态变化（进入 / 退出）","version":"1.0.0","parameters":{"description":"武器进入或退出瞄准时触发。","summary":"武器进入或退出瞄准时触发。","summaryEn":"Fires when a weapon enters or leaves aiming down sights.","labelEn":"Aim state changed","support":"authoring-contract-only"},"graph":{"domains":["map","weapon","tool","consumable","player"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"entityKinds":["gtfo.equipment"],"id":"equipment","type":"entity"},{"entityKinds":["gtfo.player"],"id":"actor","type":"entity"},{"id":"phase","type":"enum","schema":"aim_phase"}],"parameters":[],"subject":"equipment"}}"""u8,
        217 => """{"id":"forge.trigger.combat.ammo_changed","owner":"forge.contract.trigger","kind":"trigger","label":"备用弹药变化","version":"1.0.0","parameters":{"description":"背包里的备用弹药变了；换弹把备弹装进弹匣时记为消耗。弹匣里的子弹变化看「开火（每一发）」。","summary":"背包里的备用弹药变了；换弹把备弹装进弹匣时记为消耗。弹匣里的子弹变化看「开火（每一发）」。","summaryEn":"Fires when reserve ammo in the backpack changes; reloading into the magazine counts as spending. For the magazine itself, use Fired (each shot).","labelEn":"Reserve ammo changed","support":"authoring-contract-only"},"graph":{"domains":["map","enemy","weapon","tool","consumable","player"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"actor","type":"entity","entityKinds":["gtfo.player"]},{"id":"equipment","type":"entity","entityKinds":["gtfo.equipment"]},{"id":"pool","type":"resource","resourceKind":"pool","schema":"forge.resource.pool"},{"id":"value","type":"integer"},{"id":"delta","type":"integer"},{"id":"reason","type":"enum","schema":"ammo_change_reason"}],"parameters":[],"subject":"equipment"}}"""u8,
        218 => """{"id":"forge.trigger.combat.burst_ended","owner":"forge.contract.trigger","kind":"trigger","label":"连发结束","version":"1.0.0","parameters":{"description":"一串连发结束，带出武器设定的连发发数（提前松手时不等于实际打出的发数）。","summary":"一串连发结束，带出武器设定的连发发数（提前松手时不等于实际打出的发数）。","summaryEn":"Fires when a burst sequence ends, carrying the weapon’s set burst length (not the shots actually fired if released early).","labelEn":"Burst ended","support":"authoring-contract-only"},"graph":{"domains":["map","enemy","weapon","tool","consumable","player"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"source","type":"entity","entityKinds":["gtfo.player"]},{"id":"equipment","type":"entity","entityKinds":["gtfo.equipment"]},{"id":"count","type":"integer"}],"parameters":[],"subject":"equipment"}}"""u8,
        219 => """{"id":"forge.trigger.combat.burst_started","owner":"forge.contract.trigger","kind":"trigger","label":"连发开始","version":"1.0.0","parameters":{"description":"一串连发开始。","summary":"一串连发开始。","summaryEn":"Fires when a burst sequence starts.","labelEn":"Burst started","support":"authoring-contract-only"},"graph":{"domains":["map","enemy","weapon","tool","consumable","player"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"source","type":"entity","entityKinds":["gtfo.player"]},{"id":"equipment","type":"entity","entityKinds":["gtfo.equipment"]},{"id":"count","type":"integer"}],"parameters":[],"subject":"equipment"}}"""u8,
        220 => """{"id":"forge.trigger.combat.damage_applied","owner":"forge.contract.trigger","kind":"trigger","label":"受到伤害","version":"1.0.0","parameters":{"description":"伤害真的打上去了，数字是实际值。","summary":"伤害真的打上去了，数字是实际值。","summaryEn":"Fires when damage is really applied; the number is what actually landed.","labelEn":"Damage taken","support":"authoring-contract-only"},"graph":{"domains":["map","enemy","weapon","tool","consumable","player"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"source","type":"entity","actorRole":"instigator","entityKinds":["gtfo.player","gtfo.enemy"],"nullable":true},{"id":"equipment","type":"entity","entityKinds":["gtfo.equipment"],"nullable":true,"optional":true},{"id":"target","type":"entity","entityKinds":["gtfo.player","gtfo.enemy"]},{"id":"amount","type":"number","unit":"hp"},{"id":"damage_kind","type":"enum","schema":"damage_kind","nullable":true,"optional":true},{"id":"limb","type":"integer","nullable":true,"optional":true},{"id":"friendly_fire","type":"boolean","nullable":true,"optional":true},{"id":"attack_kind","type":"enum","schema":"player_attack_kind","optional":true},{"id":"position","type":"vector3","unit":"m","optional":true}],"parameters":[],"subject":"target"}}"""u8,
        221 => """{"id":"forge.trigger.combat.dry_fire","owner":"forge.contract.trigger","kind":"trigger","label":"空膛扣扳机","version":"1.0.0","parameters":{"description":"想开枪但没子弹。","summary":"想开枪但没子弹。","summaryEn":"Fires when a shot is attempted with no ammo left.","labelEn":"Dry fire","support":"authoring-contract-only"},"graph":{"domains":["map","enemy","weapon","tool","consumable","player"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"actor","type":"entity","entityKinds":["gtfo.player"]},{"id":"equipment","type":"entity","entityKinds":["gtfo.equipment"]}],"parameters":[],"subject":"equipment"}}"""u8,
        222 => """{"id":"forge.trigger.combat.health_changed","owner":"forge.contract.trigger","kind":"trigger","label":"生命值变化","version":"1.0.0","parameters":{"description":"生命值变了。","summary":"生命值变了。","summaryEn":"Fires when health changes.","labelEn":"Health changed","support":"authoring-contract-only"},"graph":{"domains":["map","enemy","weapon","tool","consumable","player"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"target","type":"entity","entityKinds":["gtfo.player","gtfo.enemy"]},{"id":"value","type":"number","unit":"hp"},{"id":"delta","type":"number","unit":"hp"},{"id":"max","type":"number","unit":"hp"},{"id":"ratio","type":"number","unit":"ratio"},{"id":"source","type":"entity","entityKinds":["gtfo.player","gtfo.enemy"],"nullable":true,"optional":true}],"parameters":[],"subject":"target"}}"""u8,
        223 => """{"id":"forge.trigger.combat.hit_candidate","owner":"forge.contract.trigger","kind":"trigger","label":"子弹即将命中","version":"1.0.0","parameters":{"description":"产生了一个待确认的命中，还没结算伤害。","summary":"产生了一个待确认的命中，还没结算伤害。","summaryEn":"Fires when a possible hit is found, before any damage is worked out.","labelEn":"Hit about to land","support":"authoring-contract-only"},"graph":{"domains":["map","enemy","weapon","tool","consumable","player"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"source","type":"entity","entityKinds":["gtfo.player","gtfo.enemy"]},{"id":"equipment","type":"entity","entityKinds":["gtfo.equipment"]},{"id":"target","type":"entity","optional":true,"entityKinds":["gtfo.player","gtfo.enemy","gtfo.map_object"]},{"id":"limb","type":"integer","nullable":true},{"id":"position","type":"vector3","unit":"m"},{"id":"hit","type":"integer","nullable":true}],"parameters":[],"factIdentity":"shot","subject":"target"}}"""u8,
        224 => """{"id":"forge.trigger.combat.killed","owner":"forge.contract.trigger","kind":"trigger","label":"被打死","version":"1.0.0","parameters":{"description":"一次伤害把敌人打死时触发，带出伤害来源和伤害类型。玩家倒地用「玩家倒地」；只关心敌人死了、不管怎么死的，用「敌人死亡（任何原因）」。","summary":"一次伤害把敌人打死时触发，带出伤害来源和伤害类型。玩家倒地用「玩家倒地」；只关心敌人死了、不管怎么死的，用「敌人死亡（任何原因）」。","summaryEn":"Fires when a hit kills an enemy, carrying the damage source and kind. For a player going down, use Player downed; if you only care that an enemy died, whatever the cause, use Enemy died (any cause).","labelEn":"Killed by damage","support":"authoring-contract-only"},"graph":{"domains":["map","enemy","weapon","tool","consumable","player"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"target","type":"entity","entityKinds":["gtfo.player","gtfo.enemy"]},{"id":"source","type":"entity","entityKinds":["gtfo.player","gtfo.enemy"],"nullable":true,"optional":true},{"id":"damage_kind","type":"enum","schema":"damage_kind","nullable":true,"optional":true},{"id":"limb","type":"integer","nullable":true,"optional":true},{"id":"position","type":"vector3","unit":"m","optional":true},{"id":"equipment","type":"entity","entityKinds":["gtfo.equipment"],"nullable":true,"optional":true}],"parameters":[],"subject":"target"}}"""u8,
        225 => """{"id":"forge.trigger.combat.limb_broken","owner":"forge.contract.trigger","kind":"trigger","label":"敌人部位被打爆","version":"1.0.0","parameters":{"description":"某个可破坏部位被打断了。","summary":"某个可破坏部位被打断了。","summaryEn":"Fires when a breakable body part is destroyed.","labelEn":"Limb broken","support":"authoring-contract-only"},"graph":{"domains":["map","enemy","weapon","tool","consumable","player"],"execution":"host","inputs":[],"outputs":[{"id":"equipment","type":"entity","entityKinds":["gtfo.equipment"],"nullable":true,"optional":true},{"id":"next","type":"execution"},{"id":"target","type":"entity","entityKinds":["gtfo.enemy"]},{"id":"limb","type":"integer","nullable":true}],"parameters":[],"subject":"target"}}"""u8,
        226 => """{"id":"forge.trigger.combat.melee_hit","owner":"forge.contract.trigger","kind":"trigger","label":"近战击中","version":"1.0.0","parameters":{"description":"一次近战挥击打中了目标。","summary":"一次近战挥击打中了目标。","summaryEn":"Fires for each target one melee swing hits.","labelEn":"Melee hit","support":"authoring-contract-only"},"graph":{"domains":["map","enemy","weapon","tool","consumable","player"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"source","type":"entity","entityKinds":["gtfo.player","gtfo.enemy"]},{"id":"target","type":"entity","entityKinds":["gtfo.player","gtfo.enemy"]},{"id":"limb","type":"integer","nullable":true},{"id":"damage","type":"number","unit":"hp"},{"id":"charged","type":"boolean","nullable":true},{"id":"equipment","type":"entity","entityKinds":["gtfo.equipment"],"nullable":true,"optional":true}],"parameters":[],"subject":"target"}}"""u8,
        227 => """{"id":"forge.trigger.combat.melee_push","owner":"forge.module.gtfo.weapon","kind":"trigger","label":"近战推击（准备 / 推出 / 推中）","version":"1.0.0","parameters":{"description":"近战武器进入推击准备、推出推击或推中目标。","summary":"近战武器进入推击准备、推出推击或推中目标。","summaryEn":"Fires when a melee push is wound up, released, or connects with a target.","labelEn":"Melee push","support":"authoring-contract-only"},"graph":{"domains":["map","enemy","weapon","tool","consumable","player"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"actor","type":"entity","entityKinds":["gtfo.player"]},{"id":"equipment","type":"entity","entityKinds":["gtfo.equipment"]},{"id":"phase","type":"enum","schema":"melee_push_phase"},{"id":"target","type":"entity","nullable":true,"entityKinds":["gtfo.player","gtfo.enemy"]}],"parameters":[],"subject":"equipment"}}"""u8,
        228 => """{"id":"forge.trigger.combat.reload_completed","owner":"forge.contract.trigger","kind":"trigger","label":"换弹完成","version":"1.0.0","parameters":{"description":"装填结束。","summary":"装填结束。","summaryEn":"Fires when reloading ends.","labelEn":"Reload completed","support":"authoring-contract-only"},"graph":{"domains":["map","enemy","weapon","tool","consumable","player"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"actor","type":"entity","entityKinds":["gtfo.player"]},{"id":"equipment","type":"entity","entityKinds":["gtfo.equipment"]}],"parameters":[],"subject":"equipment"}}"""u8,
        229 => """{"id":"forge.trigger.combat.reload_started","owner":"forge.contract.trigger","kind":"trigger","label":"换弹开始","version":"1.0.0","parameters":{"description":"开始装填。","summary":"开始装填。","summaryEn":"Fires when reloading starts.","labelEn":"Reload started","support":"authoring-contract-only"},"graph":{"domains":["map","enemy","weapon","tool","consumable","player"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"actor","type":"entity","entityKinds":["gtfo.player"]},{"id":"equipment","type":"entity","entityKinds":["gtfo.equipment"]}],"parameters":[],"subject":"equipment"}}"""u8,
        230 => """{"id":"forge.trigger.combat.reload_transferred","owner":"forge.contract.trigger","kind":"trigger","label":"弹药进入弹匣","version":"1.0.0","parameters":{"description":"子弹真的进弹匣了。","summary":"子弹真的进弹匣了。","summaryEn":"Fires when ammo actually moves into the magazine.","labelEn":"Ammo transferred","support":"authoring-contract-only"},"graph":{"domains":["map","enemy","weapon","tool","consumable","player"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"actor","type":"entity","entityKinds":["gtfo.player"]},{"id":"equipment","type":"entity","entityKinds":["gtfo.equipment"]},{"id":"amount","type":"integer"}],"parameters":[],"subject":"equipment"}}"""u8,
        231 => """{"id":"forge.trigger.combat.shot_committed","owner":"forge.contract.trigger","kind":"trigger","label":"开火（每一发）","version":"1.0.0","parameters":{"description":"确实打出了一发。","summary":"确实打出了一发。","summaryEn":"Fires when one shot has really been fired.","labelEn":"Shot committed","support":"authoring-contract-only"},"graph":{"domains":["map","enemy","weapon","tool","consumable","player"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"source","type":"entity","entityKinds":["gtfo.player"]},{"id":"equipment","type":"entity","entityKinds":["gtfo.equipment"]},{"id":"index","type":"integer"}],"parameters":[],"subject":"equipment"}}"""u8,
        232 => """{"id":"forge.trigger.combat.shot_resolved","owner":"forge.module.gtfo.weapon","kind":"trigger","label":"子弹命中或落空","version":"1.0.0","parameters":{"description":"一发弹道走完后触发：命中可受伤目标、打在世界表面，或者落空，并带出位置与法线。","summary":"一发弹道走完后触发：命中可受伤目标、打在世界表面，或者落空，并带出位置与法线。","summaryEn":"Fires when one bullet finishes resolving: it hit a damageable target, hit the world with a position and normal, or hit nothing.","labelEn":"Bullet hit or miss","support":"authoring-contract-only"},"graph":{"domains":["map","weapon","tool","consumable","player"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"entityKinds":["gtfo.player"],"id":"source","nullable":true,"type":"entity"},{"entityKinds":["gtfo.equipment"],"id":"equipment","type":"entity"},{"id":"outcome","type":"enum","schema":"shot_outcome"},{"id":"target","nullable":true,"type":"entity","entityKinds":["gtfo.player","gtfo.enemy","gtfo.map_object"]},{"id":"position","nullable":true,"type":"vector3","unit":"m"},{"id":"normal","nullable":true,"type":"vector3"},{"id":"hit_count","type":"integer"}],"parameters":[{"id":"address","type":"object-address","role":"structural","required":false}],"subject":"equipment"}}"""u8,
        233 => """{"id":"forge.trigger.combat.staggered","owner":"forge.contract.trigger","kind":"trigger","label":"敌人被打硬直或被击倒","version":"1.0.0","parameters":{"description":"目标真的被打出了硬直。","summary":"目标真的被打出了硬直。","summaryEn":"Fires when a target is actually staggered.","labelEn":"Staggered","support":"authoring-contract-only"},"graph":{"domains":["map","enemy","weapon","tool","consumable","player"],"execution":"host","inputs":[],"outputs":[{"id":"equipment","type":"entity","entityKinds":["gtfo.equipment"],"nullable":true,"optional":true},{"id":"next","type":"execution"},{"id":"target","type":"entity","entityKinds":["gtfo.enemy"]},{"id":"source","type":"entity","entityKinds":["gtfo.player","gtfo.enemy"],"optional":true},{"id":"hit_type","type":"enum","schema":"enemy_hitreact"}],"parameters":[],"subject":"target"}}"""u8,
        234 => """{"id":"forge.trigger.enemy.ability_interrupted","owner":"forge.contract.trigger","kind":"trigger","label":"用卡发起的敌人技能被中途结束","version":"1.0.0","parameters":{"description":"用「调用敌人能力」发起的技能被下一次调用顶掉，或敌人在技能进行中消失时触发；原版的硬直、死亡和其他打断不触发。","summary":"用「调用敌人能力」发起的技能被下一次调用顶掉，或敌人在技能进行中消失时触发；原版的硬直、死亡和其他打断不触发。","summaryEn":"Fires when an ability started with the enemy-ability card is replaced by a later call, or the enemy disappears mid-ability; the game’s own staggers, deaths and other interruptions do not fire it.","labelEn":"Card-started enemy ability ended early","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"enemy","type":"entity","entityKinds":["gtfo.enemy"]},{"id":"ability","type":"resource","resourceKind":"ability","schema":"forge.resource.ability"},{"id":"reason","type":"enum","schema":"enemy_ability_end_reason"}],"parameters":[],"subject":"enemy"}}"""u8,
        235 => """{"id":"forge.trigger.enemy.ability_used","owner":"forge.contract.trigger","kind":"trigger","label":"敌人使用技能","version":"1.0.0","parameters":{"description":"敌人开始一次攻击类技能（菜花和肉球射击、白皮触须、坦克等）时触发，带出技能类型、目标与时长；吼叫、放雾、生小怪不算，贴脸挥击用「敌人近身挥击」。要按技能挑选，接「比较」看技能类型。","summary":"敌人开始一次攻击类技能（菜花和肉球射击、白皮触须、坦克等）时触发，带出技能类型、目标与时长；吼叫、放雾、生小怪不算，贴脸挥击用「敌人近身挥击」。要按技能挑选，接「比较」看技能类型。","summaryEn":"Fires when an enemy starts an attack ability (shooter and flyer shots, striker tentacles, tanks and so on), with the ability type, target and duration; screams, fog and spawning do not count, and a close-range swing is Enemy melee swing. To react to one ability only, compare the ability type.","labelEn":"Enemy used an ability","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"entityKinds":["gtfo.enemy"],"id":"enemy","type":"entity"},{"id":"ability","resourceKind":"ability","schema":"forge.resource.ability","type":"resource"},{"id":"target","optional":true,"type":"entity","entityKinds":["gtfo.player","gtfo.enemy"]},{"id":"duration","optional":true,"type":"integer","unit":"tick"},{"id":"target_position","type":"vector3","unit":"m","optional":true},{"id":"position","type":"vector3","unit":"m","optional":true},{"id":"attack_kind","type":"enum","schema":"enemy_attack_kind","optional":true}],"parameters":[],"subject":"enemy"}}"""u8,
        236 => """{"id":"forge.trigger.enemy.alarm_raised","owner":"forge.contract.trigger","kind":"trigger","label":"敌人拉响警报","version":"1.0.0","parameters":{"description":"带警报能力的敌人开始蓄力、或真正拉响警报时各触发一次；带出拉警报的敌人和阶段。","summary":"带警报能力的敌人开始蓄力、或真正拉响警报时各触发一次；带出拉警报的敌人和阶段。","summaryEn":"Fires when an alarm enemy starts charging up and again when it sounds the alarm, with the enemy and the phase.","labelEn":"Enemy raised an alarm","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"enemy","type":"entity","entityKinds":["gtfo.enemy"]},{"id":"phase","type":"enum","schema":"enemy_alarm_phase"}],"parameters":[],"subject":"enemy"}}"""u8,
        237 => """{"id":"forge.trigger.enemy.attack_performed","owner":"forge.contract.trigger","kind":"trigger","label":"敌人攻击蓄势 / 出手","version":"1.0.0","parameters":{"description":"白皮、菜花、坦克等的攻击开始蓄势、以及真正打出去时各触发一次；带出这只敌人、阶段、攻击目标和出手时瞄准的位置。","summary":"白皮、菜花、坦克等的攻击开始蓄势、以及真正打出去时各触发一次；带出这只敌人、阶段、攻击目标和出手时瞄准的位置。","summaryEn":"Fires when a striker, shooter or tank attack starts winding up and again when it strikes, with the enemy, the phase, its target and, on the strike, the aimed point.","labelEn":"Enemy attack wind-up / strike","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"enemy","type":"entity","entityKinds":["gtfo.enemy"]},{"id":"phase","type":"enum","schema":"enemy_attack_phase"},{"id":"target","type":"entity","optional":true,"entityKinds":["gtfo.player","gtfo.enemy"]},{"id":"position","type":"vector3","unit":"m","optional":true}],"parameters":[],"subject":"enemy"}}"""u8,
        238 => """{"id":"forge.trigger.enemy.awakened","owner":"forge.contract.trigger","kind":"trigger","label":"敌人由休眠转为清醒","version":"1.0.0","parameters":{"description":"敌人从睡眠中醒来。","summary":"敌人从睡眠中醒来。","summaryEn":"Fires when a sleeping enemy wakes up.","labelEn":"Enemy awakened","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"enemy","type":"entity","entityKinds":["gtfo.enemy"]},{"id":"waker","type":"entity","entityKinds":["gtfo.player"],"optional":true},{"id":"propagated","type":"boolean","optional":true},{"id":"cause","type":"enum","schema":"enemy_detection_type","optional":true}],"parameters":[],"subject":"enemy"}}"""u8,
        239 => """{"id":"forge.trigger.enemy.combat_entered","owner":"forge.module.gtfo.enemy","kind":"trigger","label":"敌人进入战斗","version":"1.0.0","parameters":{"description":"这只敌人从非战斗行为切换到原版战斗行为时触发。","summary":"这只敌人从非战斗行为切换到原版战斗行为时触发。","summaryEn":"Fires when this enemy changes from a noncombat behavior into native combat.","labelEn":"Enemy entered combat","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"enemy","type":"entity","entityKinds":["gtfo.enemy"]}],"parameters":[],"subject":"enemy"}}"""u8,
        240 => """{"id":"forge.trigger.enemy.combat_left","owner":"forge.module.gtfo.enemy","kind":"trigger","label":"敌人离开战斗","version":"1.0.0","parameters":{"description":"这只敌人离开原版战斗行为时触发；战斗中换目标不算离开战斗。","summary":"这只敌人离开原版战斗行为时触发；战斗中换目标不算离开战斗。","summaryEn":"Fires when this enemy leaves native combat; switching combat targets does not count.","labelEn":"Enemy left combat","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"enemy","type":"entity","entityKinds":["gtfo.enemy"]}],"parameters":[],"subject":"enemy"}}"""u8,
        241 => """{"id":"forge.trigger.enemy.death_started","owner":"forge.contract.trigger","kind":"trigger","label":"敌人死亡（任何原因）","version":"1.0.0","parameters":{"description":"敌人进入死亡时触发，被打死或其他原因都算；不带凶手。要知道是谁、用什么打死的，用「敌人被打死」。","summary":"敌人进入死亡时触发，被打死或其他原因都算；不带凶手。要知道是谁、用什么打死的，用「敌人被打死」。","summaryEn":"Fires when an enemy enters death for any reason; it does not carry a killer. To know who killed it and how, use Enemy killed by damage.","labelEn":"Enemy died (any cause)","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"enemy","type":"entity","entityKinds":["gtfo.enemy"]}],"parameters":[],"subject":"enemy"}}"""u8,
        242 => """{"id":"forge.trigger.enemy.fog_released","owner":"forge.contract.trigger","kind":"trigger","label":"敌人放出雾团","version":"1.0.0","parameters":{"description":"敌人放出一团雾；带出放雾的敌人和它当时的位置。","summary":"敌人放出一团雾；带出放雾的敌人和它当时的位置。","summaryEn":"Fires when an enemy releases a fog sphere, with the enemy and where it stood.","labelEn":"Enemy released a fog sphere","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"enemy","type":"entity","entityKinds":["gtfo.enemy"]},{"id":"position","type":"vector3","unit":"m"}],"parameters":[],"subject":"enemy"}}"""u8,
        243 => """{"id":"forge.trigger.enemy.gave_birth","owner":"forge.contract.trigger","kind":"trigger","label":"母体刷小怪","version":"1.0.0","parameters":{"description":"母体每刷出一只小怪触发一次；带出母体和刚刷出的小怪。","summary":"母体每刷出一只小怪触发一次；带出母体和刚刷出的小怪。","summaryEn":"Fires every time a mother spawns a child, with the mother and the new child.","labelEn":"Mother spawned a child","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"enemy","type":"entity","entityKinds":["gtfo.enemy"]},{"id":"child","type":"entity","entityKinds":["gtfo.enemy"]}],"parameters":[],"subject":"enemy"}}"""u8,
        244 => """{"id":"forge.trigger.enemy.glued","owner":"forge.contract.trigger","kind":"trigger","label":"敌人被胶住","version":"1.0.0","parameters":{"description":"胶打到敌人身上，带上这一次和累计的胶量，并说明这次胶落下时敌人是不是在休眠。","summary":"胶打到敌人身上，带上这一次和累计的胶量，并说明这次胶落下时敌人是不是在休眠。","summaryEn":"Fires when glue lands on an enemy, with this hit's volume, the running total, and whether the enemy was asleep when this glue landed.","labelEn":"Enemy glued","support":"authoring-contract-only"},"graph":{"domains":["map","enemy","weapon","tool","consumable","player"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"enemy","type":"entity","entityKinds":["gtfo.enemy"]},{"id":"volume","type":"number"},{"id":"total","type":"number"},{"id":"from_hibernate","type":"boolean"}],"parameters":[],"subject":"enemy"}}"""u8,
        245 => """{"id":"forge.trigger.enemy.grabbed_player","owner":"forge.contract.trigger","kind":"trigger","label":"敌人抓住玩家","version":"1.0.0","parameters":{"description":"狗扑住玩家、或坦克的舌头卷住玩家时触发；带出抓人的敌人、被抓的玩家和抓取方式。","summary":"狗扑住玩家、或坦克的舌头卷住玩家时触发；带出抓人的敌人、被抓的玩家和抓取方式。","summaryEn":"Fires when a snatcher pounces on a player or a tank's tongue catches one, with the enemy, the player and how they were grabbed.","labelEn":"Enemy grabbed a player","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"enemy","type":"entity","entityKinds":["gtfo.enemy"]},{"id":"player","type":"entity","entityKinds":["gtfo.player"]},{"id":"grab_kind","type":"enum","schema":"enemy_grab_kind"}],"parameters":[],"subject":"enemy"}}"""u8,
        246 => """{"id":"forge.trigger.enemy.heard_noise","owner":"forge.contract.trigger","kind":"trigger","label":"敌人听到声音","version":"1.0.0","parameters":{"description":"睡着或巡逻的敌人听到一次声音；带出这只敌人、发出声音的玩家、声音位置、声音类别和远近比例（0 近 1 远）。","summary":"睡着或巡逻的敌人听到一次声音；带出这只敌人、发出声音的玩家、声音位置、声音类别和远近比例（0 近 1 远）。","summaryEn":"Fires when a sleeping or patrolling enemy hears a noise, with the enemy, the player who made it, where it was, what kind of noise it was and how far away (0 near, 1 far).","labelEn":"Enemy heard a noise","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"enemy","type":"entity","entityKinds":["gtfo.enemy"]},{"id":"maker","type":"entity","entityKinds":["gtfo.player"],"optional":true},{"id":"position","type":"vector3","unit":"m"},{"id":"noise_type","type":"enum","schema":"enemy_noise_type"},{"id":"distance","type":"number","unit":"ratio"}],"parameters":[],"subject":"enemy"}}"""u8,
        247 => """{"id":"forge.trigger.enemy.knockdown_recovering","owner":"forge.module.gtfo.enemy","kind":"trigger","label":"敌人开始起身时","version":"1.0.0","parameters":{"description":"这只敌人进入原版起身状态时触发；不把起身开始当作动画已经结束。","summary":"这只敌人进入原版起身状态时触发；不把起身开始当作动画已经结束。","summaryEn":"Fires when this enemy begins native knockdown recovery; it does not claim that the animation has finished.","labelEn":"Enemy began recovering","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"enemy","type":"entity","entityKinds":["gtfo.enemy"]}],"parameters":[],"subject":"enemy"}}"""u8,
        248 => """{"id":"forge.trigger.enemy.knocked_down","owner":"forge.module.gtfo.enemy","kind":"trigger","label":"敌人倒地时","version":"1.0.0","parameters":{"description":"这只敌人进入原版倒地状态时触发。","summary":"这只敌人进入原版倒地状态时触发。","summaryEn":"Fires when this enemy enters its native knockdown state.","labelEn":"Enemy knocked down","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"enemy","type":"entity","entityKinds":["gtfo.enemy"]}],"parameters":[],"subject":"enemy"}}"""u8,
        249 => """{"id":"forge.trigger.enemy.melee_attack","owner":"forge.contract.trigger","kind":"trigger","label":"敌人近身挥击","version":"1.0.0","parameters":{"description":"敌人贴脸挥出一记近战（含向前扑击）；带出出手的敌人、它锁定的目标，以及这一下是不是向前扑。","summary":"敌人贴脸挥出一记近战（含向前扑击）；带出出手的敌人、它锁定的目标，以及这一下是不是向前扑。","summaryEn":"Fires when an enemy swings a melee strike up close, with the enemy, the target it holds and whether it lunged forward.","labelEn":"Enemy melee swing","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"enemy","type":"entity","entityKinds":["gtfo.enemy"]},{"id":"target","type":"entity","optional":true,"entityKinds":["gtfo.player","gtfo.enemy"]},{"id":"forward","type":"boolean"}],"parameters":[],"subject":"enemy"}}"""u8,
        250 => """{"id":"forge.trigger.enemy.phase_changed","owner":"forge.module.gtfo.enemy","kind":"trigger","label":"首领阶段变化时","version":"1.0.0","parameters":{"description":"首领的真实阶段变化后触发，给出变化前后的阶段编号。","summary":"首领的真实阶段变化后触发，给出变化前后的阶段编号。","summaryEn":"Fires after this boss's actual phase changes, carrying the previous and current phase numbers.","labelEn":"Boss phase changed","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"enemy","type":"entity","entityKinds":["gtfo.enemy"]},{"id":"previous_phase","type":"integer"},{"id":"phase","type":"integer"}],"parameters":[],"subject":"enemy"}}"""u8,
        251 => """{"id":"forge.trigger.enemy.projectile_expired","owner":"forge.contract.trigger","kind":"trigger","label":"敌人弹丸寿命到期","version":"1.0.0","parameters":{"description":"敌人射出的弹丸飞到头自行消失时触发一次；带出消失位置和射出它的敌人。","summary":"敌人射出的弹丸飞到头自行消失时触发一次；带出消失位置和射出它的敌人。","summaryEn":"Fires when an enemy projectile runs out its lifetime and disappears, with where it vanished and the enemy that fired it.","labelEn":"Enemy projectile expired","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"shooter","type":"entity","optional":true,"entityKinds":["gtfo.enemy"]},{"id":"position","type":"vector3","unit":"m"}],"parameters":[]}}"""u8,
        252 => """{"id":"forge.trigger.enemy.projectile_fired","owner":"forge.contract.trigger","kind":"trigger","label":"敌人射出弹丸","version":"1.0.0","parameters":{"description":"远程敌人每射出一发弹丸触发一次；带出这一发瞄准的目标。","summary":"远程敌人每射出一发弹丸触发一次；带出这一发瞄准的目标。","summaryEn":"Fires for every projectile a ranged enemy shoots, with the target that shot was aimed at.","labelEn":"Enemy fired a projectile","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"shooter","type":"entity","entityKinds":["gtfo.enemy"]},{"id":"target","type":"entity","optional":true,"entityKinds":["gtfo.player","gtfo.enemy"]}],"parameters":[]}}"""u8,
        253 => """{"id":"forge.trigger.enemy.projectile_hit_world","owner":"forge.contract.trigger","kind":"trigger","label":"敌人弹丸撞到世界","version":"1.0.0","parameters":{"description":"敌人射出的弹丸撞到墙或地面时触发一次；带出撞击点、表面朝向和射出它的敌人。","summary":"敌人射出的弹丸撞到墙或地面时触发一次；带出撞击点、表面朝向和射出它的敌人。","summaryEn":"Fires when an enemy projectile hits a wall or the floor, with the impact point, the surface normal and the enemy that fired it.","labelEn":"Enemy projectile hit the world","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"shooter","type":"entity","optional":true,"entityKinds":["gtfo.enemy"]},{"id":"position","type":"vector3","unit":"m"},{"id":"normal","type":"vector3"}],"parameters":[]}}"""u8,
        254 => """{"id":"forge.trigger.enemy.released_player","owner":"forge.contract.trigger","kind":"trigger","label":"敌人放开玩家","version":"1.0.0","parameters":{"description":"狗把抓住的玩家吐出来，或坦克的舌头松开玩家；带出放人的敌人，狗吐人时还带出吐出方向点。","summary":"狗把抓住的玩家吐出来，或坦克的舌头松开玩家；带出放人的敌人，狗吐人时还带出吐出方向点。","summaryEn":"Fires when a snatcher spits a captured player out or a tank's tongue lets go, with the enemy and, for a snatcher, the spit-out point.","labelEn":"Enemy released a player","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"enemy","type":"entity","entityKinds":["gtfo.enemy"]},{"id":"position","type":"vector3","unit":"m","optional":true}],"parameters":[],"subject":"enemy"}}"""u8,
        255 => """{"id":"forge.trigger.enemy.scout_detection","owner":"forge.contract.trigger","kind":"trigger","label":"触手扫到目标","version":"1.0.0","parameters":{"description":"触手的触须扫到了东西。","summary":"触手的触须扫到了东西。","summaryEn":"Fires when a scout's tendrils detect something.","labelEn":"Scout detection","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"enemy","type":"entity","entityKinds":["gtfo.enemy"]},{"id":"target","type":"entity","nullable":true,"optional":true,"entityKinds":["gtfo.player","gtfo.enemy"]},{"id":"position","type":"vector3","unit":"m"}],"parameters":[],"subject":"enemy"}}"""u8,
        256 => """{"id":"forge.trigger.enemy.scout_scream","owner":"forge.contract.trigger","kind":"trigger","label":"触手尖叫","version":"1.0.0","parameters":{"description":"触手的尖叫进入下一个阶段时触发。","summary":"触手的尖叫进入下一个阶段时触发。","summaryEn":"Fires as a scout's scream moves through its stages.","labelEn":"Scout scream","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"enemy","type":"entity","entityKinds":["gtfo.enemy"]},{"id":"phase","type":"enum","schema":"scout_scream_phase"},{"id":"target","type":"entity","entityKinds":["gtfo.player"],"optional":true}],"parameters":[],"subject":"enemy"}}"""u8,
        257 => """{"id":"forge.trigger.enemy.screamed","owner":"forge.contract.trigger","kind":"trigger","label":"敌人吼叫","version":"1.0.0","parameters":{"description":"清醒的敌人开始吼叫（含肉球的吼叫）；带出吼叫的敌人和它锁定的目标。","summary":"清醒的敌人开始吼叫（含肉球的吼叫）；带出吼叫的敌人和它锁定的目标。","summaryEn":"Fires when an awake enemy starts a scream, flyers included, with the enemy and the target it holds.","labelEn":"Enemy screamed","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"enemy","type":"entity","entityKinds":["gtfo.enemy"]},{"id":"target","type":"entity","optional":true,"entityKinds":["gtfo.player","gtfo.enemy"]}],"parameters":[],"subject":"enemy"}}"""u8,
        258 => """{"id":"forge.trigger.enemy.sleeper_detecting","owner":"forge.contract.trigger","kind":"trigger","label":"睡着的怪开始 / 停止察觉","version":"1.0.0","parameters":{"description":"睡着的怪开始察觉玩家（身上发光、心跳加快），或察觉平息；带出这只怪、是否正在察觉和察觉位置。","summary":"睡着的怪开始察觉玩家（身上发光、心跳加快），或察觉平息；带出这只怪、是否正在察觉和察觉位置。","summaryEn":"Fires when a sleeping enemy starts sensing a player (glow and heartbeat speed up) or calms down again, with the enemy, whether it is sensing and where.","labelEn":"Sleeper detection started or stopped","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"enemy","type":"entity","entityKinds":["gtfo.enemy"]},{"id":"detecting","type":"boolean"},{"id":"position","type":"vector3","unit":"m","optional":true}],"parameters":[],"subject":"enemy"}}"""u8,
        259 => """{"id":"forge.trigger.enemy.spawned","owner":"forge.contract.trigger","kind":"trigger","label":"敌人生成完成","version":"1.0.0","parameters":{"description":"敌人刚生成出来时触发，带出这只敌人、位置、出生状态和种类编号。","summary":"敌人刚生成出来时触发，带出这只敌人、位置、出生状态和种类编号。","summaryEn":"Fires when an enemy has just spawned, with the enemy, its position, spawn state and type number.","labelEn":"Enemy spawned","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"enemy","type":"entity","entityKinds":["gtfo.enemy"]},{"id":"position","type":"vector3","unit":"m","optional":true},{"id":"spawn_mode","type":"enum","schema":"agent_mode","optional":true},{"id":"enemy_type","type":"string","optional":true}],"parameters":[],"subject":"enemy"}}"""u8,
        260 => """{"id":"forge.trigger.enemy.tagged","owner":"forge.contract.trigger","kind":"trigger","label":"敌人被生物追踪器标记","version":"1.0.0","parameters":{"description":"一个敌人被生物追踪器标记，或者标记消失。","summary":"一个敌人被生物追踪器标记，或者标记消失。","summaryEn":"Fires when an enemy is tagged by a tracker, or loses the tag.","labelEn":"Enemy tagged","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","tool","consumable","player"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"enemy","type":"entity","entityKinds":["gtfo.enemy"]},{"id":"tagged","type":"boolean"}],"parameters":[],"subject":"enemy"}}"""u8,
        261 => """{"id":"forge.trigger.enemy.target_acquired","owner":"forge.contract.trigger","kind":"trigger","label":"敌人获得攻击目标","version":"1.0.0","parameters":{"description":"敌人锁定了一个攻击目标。","summary":"敌人锁定了一个攻击目标。","summaryEn":"Fires when an enemy locks onto a target.","labelEn":"Target acquired","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"enemy","type":"entity","entityKinds":["gtfo.enemy"]},{"id":"target","type":"entity","nullable":true,"optional":true,"entityKinds":["gtfo.player","gtfo.enemy"]},{"id":"how","type":"enum","schema":"enemy_detection_type","optional":true}],"parameters":[],"subject":"enemy"}}"""u8,
        262 => """{"id":"forge.trigger.enemy.target_lost","owner":"forge.contract.trigger","kind":"trigger","label":"敌人失去攻击目标","version":"1.0.0","parameters":{"description":"敌人跟丢了目标。","summary":"敌人跟丢了目标。","summaryEn":"Fires when an enemy loses its target.","labelEn":"Target lost","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"enemy","type":"entity","entityKinds":["gtfo.enemy"]},{"id":"target","type":"entity","nullable":true,"optional":true,"entityKinds":["gtfo.player","gtfo.enemy"]}],"parameters":[],"subject":"enemy"}}"""u8,
        263 => """{"id":"forge.trigger.enemy.zone_changed","owner":"forge.contract.trigger","kind":"trigger","label":"敌人进入新区域","version":"1.0.0","parameters":{"description":"清醒的敌人走进了另一个区域；带出这只敌人和它现在所在的区域。","summary":"清醒的敌人走进了另一个区域；带出这只敌人和它现在所在的区域。","summaryEn":"Fires when an awake enemy moves into a different zone, with the enemy and the zone it is now in.","labelEn":"Enemy entered a new zone","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"enemy","type":"entity","entityKinds":["gtfo.enemy"]},{"id":"zone","type":"entity","entityKinds":["gtfo.zone"]}],"parameters":[],"subject":"enemy"}}"""u8,
        264 => """{"id":"forge.trigger.entity.despawned","owner":"forge.contract.trigger","kind":"trigger","label":"部署物被移除","version":"1.0.0","parameters":{"description":"部署物（哨戒炮、地雷等）被收回、消失或被摧毁时触发；「原因」是三个选项之一：被收回、消失或被摧毁，接到「比较」后在下拉里选。敌人和地图物件被移除不会触发。","summary":"部署物（哨戒炮、地雷等）被收回、消失或被摧毁时触发；「原因」是三个选项之一：被收回、消失或被摧毁，接到「比较」后在下拉里选。敌人和地图物件被移除不会触发。","summaryEn":"Fires when a deployable (sentry, mine and the like) is picked back up, despawns or is destroyed; Reason is one of three options: picked back up, despawned or destroyed. Wire it into Compare and pick from the list. Enemies and map objects being removed do not fire it.","labelEn":"Deployable removed","support":"authoring-contract-only"},"graph":{"domains":["map","weapon","tool","consumable","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"entity","type":"entity","entityKinds":["gtfo.equipment"]},{"id":"reason","type":"enum","schema":"deployable_removal_reason"}],"parameters":[],"subject":"entity"}}"""u8,
        265 => """{"id":"forge.trigger.equipment.ammo_depleted","owner":"forge.contract.trigger","kind":"trigger","label":"部署物弹药耗尽","version":"1.0.0","parameters":{"description":"哨戒炮的弹药打完了。","summary":"哨戒炮的弹药打完了。","summaryEn":"Fires when a sentry gun runs out of ammunition.","labelEn":"Deployable out of ammunition","support":"authoring-contract-only"},"graph":{"domains":["map","weapon","tool","consumable"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"device","type":"entity","entityKinds":["gtfo.equipment"]},{"id":"actor","type":"entity","entityKinds":["gtfo.player"],"nullable":true}],"parameters":[],"subject":"device"}}"""u8,
        266 => """{"id":"forge.trigger.equipment.deploy_completed","owner":"forge.contract.trigger","kind":"trigger","label":"部署成功","version":"1.0.0","parameters":{"description":"部署物成功放好了。","summary":"部署物成功放好了。","summaryEn":"Fires when a deployable has been placed successfully.","labelEn":"Deployed","support":"authoring-contract-only"},"graph":{"domains":["map","weapon","tool","consumable"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"actor","type":"entity","actorRole":"owner","entityKinds":["gtfo.player"],"nullable":true},{"id":"deployed","type":"entity","entityKinds":["gtfo.equipment"]},{"id":"equipment_kind","type":"enum","schema":"equipment_kind","nullable":true},{"id":"position","type":"vector3","unit":"m","optional":true}],"parameters":[],"subject":"deployed"}}"""u8,
        267 => """{"id":"forge.trigger.equipment.detonated","owner":"forge.contract.trigger","kind":"trigger","label":"绊雷爆炸","version":"1.0.0","parameters":{"description":"爆炸地雷爆炸了（泡沫地雷不算）。","summary":"爆炸地雷爆炸了（泡沫地雷不算）。","summaryEn":"Fires when an explosive mine detonates (foam mines do not count).","labelEn":"Mine detonated","support":"authoring-contract-only"},"graph":{"domains":["weapon","tool","consumable"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"device","type":"entity","entityKinds":["gtfo.equipment"]},{"id":"position","type":"vector3","unit":"m"}],"parameters":[],"subject":"device"}}"""u8,
        268 => """{"id":"forge.trigger.equipment.dropped","owner":"forge.contract.trigger","kind":"trigger","label":"物品被丢下","version":"1.0.0","parameters":{"description":"玩家丢下了东西。","summary":"玩家丢下了东西。","summaryEn":"Fires when a player drops something.","labelEn":"Dropped","support":"authoring-contract-only"},"graph":{"domains":["weapon","tool","consumable"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"actor","type":"entity","entityKinds":["gtfo.player"]},{"id":"item","type":"entity","entityKinds":["gtfo.equipment"]},{"id":"position","type":"vector3","unit":"m","optional":true}],"parameters":[],"subject":"item"}}"""u8,
        269 => """{"id":"forge.trigger.equipment.fired","owner":"forge.contract.trigger","kind":"trigger","label":"部署物开火","version":"1.0.0","parameters":{"description":"哨戒炮或者胶枪打出一发。","summary":"哨戒炮或者胶枪打出一发。","summaryEn":"Fires when a sentry gun or a glue gun takes a shot.","labelEn":"Deployable fired","support":"authoring-contract-only"},"graph":{"domains":["weapon","tool","consumable","map"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"device","type":"entity","entityKinds":["gtfo.equipment"]},{"id":"actor","type":"entity","entityKinds":["gtfo.player"],"nullable":true},{"id":"equipment_kind","type":"enum","schema":"equipment_kind"},{"id":"equipment_action","type":"enum","schema":"equipment_action","nullable":true},{"id":"ammo","type":"integer","nullable":true}],"parameters":[],"subject":"device"}}"""u8,
        270 => """{"id":"forge.trigger.equipment.flashlight","owner":"forge.module.gtfo.weapon","kind":"trigger","label":"手电开 / 关","version":"1.0.0","parameters":{"description":"玩家把手电打开或关掉。","summary":"玩家把手电打开或关掉。","summaryEn":"Fires when a player turns their flashlight on or off.","labelEn":"Flashlight toggled","support":"authoring-contract-only"},"graph":{"domains":["map","weapon","tool","consumable","player"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"actor","type":"entity","entityKinds":["gtfo.player"]},{"id":"equipment","type":"entity","entityKinds":["gtfo.equipment"]},{"id":"on","type":"boolean"}],"parameters":[],"subject":"equipment"}}"""u8,
        271 => """{"id":"forge.trigger.equipment.picked_up","owner":"forge.contract.trigger","kind":"trigger","label":"拾取完成","version":"1.0.0","parameters":{"description":"玩家捡起了东西。","summary":"玩家捡起了东西。","summaryEn":"Fires when a player picks something up.","labelEn":"Picked up","support":"authoring-contract-only"},"graph":{"domains":["weapon","tool","consumable","map","room","player","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"actor","type":"entity","entityKinds":["gtfo.player"]},{"id":"item","type":"entity","entityKinds":["gtfo.equipment"]}],"parameters":[],"subject":"item"}}"""u8,
        272 => """{"id":"forge.trigger.equipment.recall_completed","owner":"forge.contract.trigger","kind":"trigger","label":"部署物回收完成","version":"1.0.0","parameters":{"description":"回收完成，资源也还回来了。","summary":"回收完成，资源也还回来了。","summaryEn":"Fires when a recall completes and the resources come back.","labelEn":"Recall completed","support":"authoring-contract-only"},"graph":{"domains":["map","weapon","tool","consumable"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"actor","type":"entity","entityKinds":["gtfo.player"]},{"id":"deployed","type":"entity","entityKinds":["gtfo.equipment"]},{"id":"equipment_kind","type":"enum","schema":"equipment_kind","nullable":true}],"parameters":[],"subject":"deployed"}}"""u8,
        273 => """{"id":"forge.trigger.equipment.stack_changed","owner":"forge.contract.trigger","kind":"trigger","label":"物品堆叠数量变化","version":"1.0.0","parameters":{"description":"同一物品的背包堆叠数量发生变化时触发，并给出当前数量与变化量。","summary":"同一物品的背包堆叠数量发生变化时触发，并给出当前数量与变化量。","summaryEn":"Fires when the backpack count of the same item changes, with current count and delta.","labelEn":"Stack changed","support":"authoring-contract-only"},"graph":{"domains":["weapon","tool","consumable"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"actor","type":"entity","entityKinds":["gtfo.player"]},{"id":"item","type":"entity","entityKinds":["gtfo.equipment"]},{"id":"count","type":"integer"},{"id":"delta","type":"integer"}],"parameters":[],"subject":"item"}}"""u8,
        274 => """{"id":"forge.trigger.equipment.throw_released","owner":"forge.module.gtfo.weapon","kind":"trigger","label":"投掷物出手","version":"1.0.0","parameters":{"description":"玩家把手持的投掷物放出手。","summary":"玩家把手持的投掷物放出手。","summaryEn":"Fires when a player releases a thrown item, carrying its release velocity.","labelEn":"Thrown item released","support":"authoring-contract-only"},"graph":{"domains":["map","weapon","tool","consumable","player"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"actor","type":"entity","entityKinds":["gtfo.player"]},{"id":"item","type":"entity","entityKinds":["gtfo.equipment"]},{"id":"velocity","type":"vector3","unit":"m_per_s"}],"parameters":[],"subject":"item"}}"""u8,
        275 => """{"id":"forge.trigger.equipment.use_completed","owner":"forge.contract.trigger","kind":"trigger","label":"装备使用完成","version":"1.0.0","parameters":{"description":"使用完成并生效：医疗、弹药、工具包被应用，或针剂开始注射。按住途中松手取消的使用不会触发。","summary":"使用完成并生效：医疗、弹药、工具包被应用，或针剂开始注射。按住途中松手取消的使用不会触发。","summaryEn":"Fires when a use takes effect: a medical, ammo or tool pack is applied, or a syringe starts injecting. A hold released early does not fire it.","labelEn":"Use completed","support":"authoring-contract-only"},"graph":{"domains":["weapon","tool","consumable"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"actor","type":"entity","entityKinds":["gtfo.player"]},{"id":"equipment","type":"entity","entityKinds":["gtfo.equipment"]}],"parameters":[],"subject":"equipment"}}"""u8,
        276 => """{"id":"forge.trigger.equipment.use_failed","owner":"forge.contract.trigger","kind":"trigger","label":"装备使用失败","version":"1.0.0","parameters":{"description":"使用失败，并告诉你原因。弹匣空了打不出去走「空膛扣扳机」，不是这一条。","summary":"使用失败，并告诉你原因。弹匣空了打不出去走「空膛扣扳机」，不是这一条。","summaryEn":"Fires when a use fails, and reports why. A shot refused for an empty magazine is Dry fire.","labelEn":"Use failed","support":"authoring-contract-only"},"graph":{"domains":["weapon","tool","consumable"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"actor","type":"entity","entityKinds":["gtfo.player"]},{"id":"equipment","type":"entity","entityKinds":["gtfo.equipment"]},{"id":"reason","type":"enum","schema":"use_failure_reason"}],"parameters":[],"subject":"equipment"}}"""u8,
        277 => """{"id":"forge.trigger.equipment.use_started","owner":"forge.contract.trigger","kind":"trigger","label":"装备使用开始","version":"1.0.0","parameters":{"description":"使用动作开始。","summary":"使用动作开始。","summaryEn":"Fires when the use animation starts.","labelEn":"Use started","support":"authoring-contract-only"},"graph":{"domains":["weapon","tool","consumable"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"actor","type":"entity","entityKinds":["gtfo.player"]},{"id":"equipment","type":"entity","entityKinds":["gtfo.equipment"]}],"parameters":[],"subject":"equipment"}}"""u8,
        278 => """{"id":"forge.trigger.input.equipped","owner":"forge.contract.trigger","kind":"trigger","label":"装备切入","version":"1.0.0","parameters":{"description":"玩家切到了某件装备。","summary":"玩家切到了某件装备。","summaryEn":"Fires when a player switches to a piece of equipment.","labelEn":"Equipped","support":"authoring-contract-only"},"graph":{"domains":["map","weapon","tool","consumable","player"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"actor","type":"entity","entityKinds":["gtfo.player"]},{"id":"equipment","type":"entity","entityKinds":["gtfo.equipment"]}],"parameters":[],"subject":"equipment"}}"""u8,
        279 => """{"id":"forge.trigger.input.fire","owner":"forge.module.gtfo.player","kind":"trigger","label":"玩家按下开火键","version":"1.0.0","parameters":{"description":"玩家按下开火键，跟随玩家自己的键位；带出这个玩家。","summary":"玩家按下开火键，跟随玩家自己的键位；带出这个玩家。","summaryEn":"Fires when a player presses their fire button, whatever it is bound to, with that player.","labelEn":"Fire pressed","support":"authoring-contract-only"},"graph":{"domains":["weapon","tool","consumable","player","map","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"player","type":"entity","entityKinds":["gtfo.player"]}],"parameters":[],"subject":"player"}}"""u8,
        280 => """{"id":"forge.trigger.input.held","owner":"forge.module.gtfo.player","kind":"trigger","label":"长按交互键够久","version":"1.0.0","parameters":{"description":"任何长按交互（开门、拾取、破解等）完成时触发，带出这个交互要求按住的时长。","summary":"任何长按交互（开门、拾取、破解等）完成时触发，带出这个交互要求按住的时长。","summaryEn":"Fires when any timed interaction (doors, pickups, hacking and so on) completes, with the hold time that interaction required.","labelEn":"Interaction held","support":"authoring-contract-only"},"graph":{"domains":["map","weapon","tool","consumable","player"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"actor","type":"entity","entityKinds":["gtfo.player"]},{"id":"elapsed","type":"integer","unit":"tick"}],"parameters":[{"id":"action","type":"enum","role":"structural","required":true,"set":"equipment_action","values":["interact"]}],"subject":"actor"}}"""u8,
        281 => """{"id":"forge.trigger.input.key","owner":"forge.module.gtfo.player","kind":"trigger","label":"玩家按键","version":"1.0.0","parameters":{"description":"玩家按下或松开键盘 / 鼠标上的某个键；带出这个玩家，以及这一次是按下还是松开。客机玩家的按键也会送到主机。","summary":"玩家按下或松开键盘 / 鼠标上的某个键；带出这个玩家，以及这一次是按下还是松开。客机玩家的按键也会送到主机。","summaryEn":"Fires when a player presses or releases a key, with the player and which edge it was. Keys pressed on other players’ machines count too.","labelEn":"Key pressed","support":"authoring-contract-only"},"graph":{"domains":["weapon","tool","consumable","player","map","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"player","type":"entity","entityKinds":["gtfo.player"]},{"id":"key","type":"enum","schema":"key_code"},{"id":"phase","type":"enum","schema":"key_phase"}],"parameters":[{"id":"key","type":"enum","role":"structural","required":true,"set":"key_code"}],"subject":"player"}}"""u8,
        282 => """{"id":"forge.trigger.input.ping","owner":"forge.contract.trigger","kind":"trigger","label":"玩家发出标记（Ping）","version":"1.0.0","parameters":{"description":"一个玩家按下标记键，带上他标出的位置。","summary":"一个玩家按下标记键，带上他标出的位置。","summaryEn":"Fires when a player pings, with the position they marked.","labelEn":"Player pinged","support":"authoring-contract-only"},"graph":{"domains":["map","room","player","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"player","type":"entity","entityKinds":["gtfo.player"]},{"id":"position","type":"vector3","unit":"m"}],"parameters":[],"subject":"player"}}"""u8,
        283 => """{"id":"forge.trigger.input.unequipped","owner":"forge.contract.trigger","kind":"trigger","label":"装备切出","version":"1.0.0","parameters":{"description":"玩家把某件装备收起来了。","summary":"玩家把某件装备收起来了。","summaryEn":"Fires when a player puts a piece of equipment away.","labelEn":"Unequipped","support":"authoring-contract-only"},"graph":{"domains":["map","weapon","tool","consumable","player"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"actor","type":"entity","entityKinds":["gtfo.player"]},{"id":"equipment","type":"entity","entityKinds":["gtfo.equipment"]}],"parameters":[],"subject":"equipment"}}"""u8,
        284 => """{"id":"forge.trigger.interaction.container_state","owner":"forge.module.gtfo.map","kind":"trigger","label":"区域内柜子状态变化时","version":"1.0.0","parameters":{"description":"所选区域内任一柜子改变状态，输出本局柜子实例、所在区域和原版编号。后续卡片直接接捕获的柜子。","summary":"所选区域内任一柜子改变状态，输出本局柜子实例、所在区域和原版编号。后续卡片直接接捕获的柜子。","summaryEn":"Any container in the selected zone changes state; outputs its current instance, zone and native number.","labelEn":"When a container in a zone changes state","support":"authoring-contract-only"},"graph":{"domains":["map","room","tool","consumable"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"container","type":"entity","entityKinds":["gtfo.level_object.container"]},{"id":"zone","type":"entity","entityKinds":["gtfo.zone"]},{"id":"serial","type":"integer"},{"id":"state","type":"enum","schema":"container_state"}],"parameters":[{"id":"resource","type":"resource","role":"structural","required":true,"resourceKind":"zone"}],"subject":"container"}}"""u8,
        285 => """{"id":"forge.trigger.interaction.door_broken","owner":"forge.contract.trigger","kind":"trigger","label":"门被破坏","version":"1.0.0","parameters":{"description":"门被攻击，或者被打坏。","summary":"门被攻击，或者被打坏。","summaryEn":"Fires when a door is attacked, or when it breaks.","labelEn":"Door broken","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"door","type":"entity","entityKinds":["gtfo.map_object.door"]},{"id":"phase","type":"enum","schema":"door_phase"},{"id":"zone","type":"resource","resourceKind":"zone","schema":"forge.resource.zone","optional":true},{"id":"position","type":"vector3","unit":"m"},{"id":"attacker","type":"entity","entityKinds":["gtfo.player","gtfo.enemy"],"optional":true},{"id":"health","type":"number","optional":true},{"id":"health_max","type":"number","optional":true}],"parameters":[],"subject":"door"}}"""u8,
        286 => """{"id":"forge.trigger.interaction.door_noise","owner":"forge.contract.trigger","kind":"trigger","label":"门发出噪声","version":"1.0.0","parameters":{"description":"门的破坏效果实际向游戏噪声系统提交一次噪声，只对地图编辑器里放置的门触发。开关声效不会触发。","summary":"门的破坏效果实际向游戏噪声系统提交一次噪声，只对地图编辑器里放置的门触发。开关声效不会触发。","summaryEn":"A door destruction effect actually submits noise to the game noise system. Only doors placed in the map editor fire it; opening and closing sound effects do not.","labelEn":"Door emits noise","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"door","type":"entity","entityKinds":["gtfo.map_object.door"]},{"id":"position","type":"vector3","unit":"m"},{"id":"radius_min","type":"number","unit":"m"},{"id":"radius_max","type":"number","unit":"m"},{"id":"noise_type","type":"enum","schema":"enemy_noise_type"}],"parameters":[],"subject":"door"}}"""u8,
        287 => """{"id":"forge.trigger.interaction.door_scan","owner":"forge.contract.trigger","kind":"trigger","label":"门的扫描开始或完成","version":"1.0.0","parameters":{"description":"门的扫描开始或者完成。","summary":"门的扫描开始或者完成。","summaryEn":"Fires when a door's scan starts or completes.","labelEn":"Door scan","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"door","type":"entity","entityKinds":["gtfo.map_object.door"]},{"id":"phase","type":"enum","schema":"interaction_phase"},{"id":"status","type":"enum","schema":"door_state"},{"id":"actor","type":"entity","entityKinds":["gtfo.player"],"nullable":true},{"id":"scan_index","type":"integer","nullable":true}],"parameters":[],"subject":"door"}}"""u8,
        288 => """{"id":"forge.trigger.interaction.door_state","owner":"forge.module.gtfo.map","kind":"trigger","label":"门的开关状态改变","version":"1.0.0","parameters":{"description":"门的开关状态变了。","summary":"门的开关状态变了。","summaryEn":"Fires when a door changes state.","labelEn":"Door state changed","support":"authoring-contract-only"},"graph":{"domains":["map","room","tool","consumable"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"door","type":"entity","entityKinds":["gtfo.map_object.door"]},{"id":"state","type":"enum","schema":"door_state"},{"id":"phase","type":"enum","schema":"interaction_phase","optional":true},{"id":"actor","type":"entity","actorRole":"instigator","entityKinds":["gtfo.player"],"nullable":true}],"parameters":[{"id":"address","type":"object-address","role":"structural","required":false}],"subject":"door"}}"""u8,
        289 => """{"id":"forge.trigger.interaction.hold_cancelled","owner":"forge.module.gtfo.map","kind":"trigger","label":"取消按住交互","version":"1.0.0","parameters":{"description":"玩家在完成前取消指定交互点的按住操作时触发。","summary":"玩家在完成前取消指定交互点的按住操作时触发。","summaryEn":"Fires when a player cancels holding at the chosen interaction point before completion.","labelEn":"Hold interaction cancelled","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"point","type":"entity","entityKinds":["gtfo.map_object"]},{"id":"player","type":"entity","entityKinds":["gtfo.player"]},{"id":"progress","type":"number","unit":"ratio"}],"parameters":[],"subject":"point"}}"""u8,
        290 => """{"id":"forge.trigger.interaction.hold_completed","owner":"forge.module.gtfo.map","kind":"trigger","label":"完成按住交互","version":"1.0.0","parameters":{"description":"玩家在交互点按住足够时间、完成操作时触发；选了交互点就只看那一个。","summary":"玩家在交互点按住足够时间、完成操作时触发；选了交互点就只看那一个。","summaryEn":"Fires when a player holds long enough to complete an interaction; with a point chosen, only that point counts.","labelEn":"Hold interaction completed","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"point","type":"entity","entityKinds":["gtfo.map_object"]},{"id":"player","type":"entity","actorRole":"instigator","entityKinds":["gtfo.player"]},{"id":"progress","type":"number","unit":"ratio"}],"parameters":[{"id":"address","type":"object-address","role":"structural","required":false}],"subject":"point"}}"""u8,
        291 => """{"id":"forge.trigger.interaction.hold_progress","owner":"forge.module.gtfo.map","kind":"trigger","label":"按住交互进度","version":"1.0.0","parameters":{"description":"玩家在指定交互点持续按住时触发，并给出完成进度。","summary":"玩家在指定交互点持续按住时触发，并给出完成进度。","summaryEn":"Fires while a player keeps holding at the chosen interaction point, reporting progress toward completion.","labelEn":"Hold interaction progress","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"point","type":"entity","entityKinds":["gtfo.map_object"]},{"id":"player","type":"entity","entityKinds":["gtfo.player"]},{"id":"progress","type":"number","unit":"ratio"}],"parameters":[],"subject":"point"}}"""u8,
        292 => """{"id":"forge.trigger.interaction.hold_started","owner":"forge.module.gtfo.map","kind":"trigger","label":"开始按住交互","version":"1.0.0","parameters":{"description":"玩家在指定交互点开始按住时触发。","summary":"玩家在指定交互点开始按住时触发。","summaryEn":"Fires when a player starts holding at the chosen interaction point.","labelEn":"Hold interaction started","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"point","type":"entity","entityKinds":["gtfo.map_object"]},{"id":"player","type":"entity","entityKinds":["gtfo.player"]},{"id":"progress","type":"number","unit":"ratio"}],"parameters":[],"subject":"point"}}"""u8,
        293 => """{"id":"forge.trigger.interaction.item_placed","owner":"forge.module.gtfo.map","kind":"trigger","label":"物品放进槽位或传送箱","version":"1.0.0","parameters":{"description":"指定物品被放入交互对象时触发。","summary":"指定物品被放入交互对象时触发。","summaryEn":"Fires when the chosen item is placed into an interactive object.","labelEn":"Item placed in a slot or transfer box","support":"authoring-contract-only"},"graph":{"domains":["map","room","tool","consumable"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"host","type":"entity","entityKinds":["gtfo.map_object.item_slot","gtfo.map_object.shuttlebox"]},{"id":"item","type":"entity","entityKinds":["gtfo.level_object"]},{"id":"actor","type":"entity","entityKinds":["gtfo.player"]}],"parameters":[],"subject":"item"}}"""u8,
        294 => """{"id":"forge.trigger.interaction.item_removed","owner":"forge.module.gtfo.map","kind":"trigger","label":"物品从槽位或传送箱取走","version":"1.0.0","parameters":{"description":"指定物品被从交互对象中取走时触发。","summary":"指定物品被从交互对象中取走时触发。","summaryEn":"Fires when the chosen item is removed from an interactive object.","labelEn":"Item removed from a slot or transfer box","support":"authoring-contract-only"},"graph":{"domains":["map","room","tool","consumable"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"host","type":"entity","entityKinds":["gtfo.map_object.item_slot"]},{"id":"item","type":"entity","entityKinds":["gtfo.level_object"]},{"id":"actor","type":"entity","entityKinds":["gtfo.player"]}],"parameters":[],"subject":"item"}}"""u8,
        295 => """{"id":"forge.trigger.interaction.lock_broken","owner":"forge.contract.trigger","kind":"trigger","label":"门锁被砸开或破解","version":"1.0.0","parameters":{"description":"门锁被砸开或被破解。","summary":"门锁被砸开或被破解。","summaryEn":"Fires when a door's lock is smashed or hacked.","labelEn":"Door lock broken","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"door","type":"entity","entityKinds":["gtfo.map_object.door"]},{"id":"cause","type":"enum","schema":"door_lock_cause"}],"parameters":[],"subject":"door"}}"""u8,
        296 => """{"id":"forge.trigger.interaction.lock_state","owner":"forge.contract.trigger","kind":"trigger","label":"锁或钥匙条件状态变化","version":"1.0.0","parameters":{"description":"锁上了、解锁了，或钥匙条件变了。","summary":"锁上了、解锁了，或钥匙条件变了。","summaryEn":"Fires when a lock is engaged, released, or its key condition changes.","labelEn":"Lock state changed","support":"authoring-contract-only"},"graph":{"domains":["map","room","tool","consumable"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"door","type":"entity","entityKinds":["gtfo.map_object.door"]},{"id":"locked","type":"boolean"},{"id":"key","type":"string"},{"id":"actor","type":"entity","entityKinds":["gtfo.player"],"nullable":true}],"parameters":[],"subject":"door"}}"""u8,
        297 => """{"id":"forge.trigger.interaction.terminal_command","owner":"forge.module.gtfo.map","kind":"trigger","label":"终端命令被接受","version":"1.0.0","parameters":{"description":"终端接受了一条命令。","summary":"终端接受了一条命令。","summaryEn":"Fires when a terminal accepts a typed command.","labelEn":"Terminal command accepted","support":"authoring-contract-only"},"graph":{"domains":["map","room","tool","consumable"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"terminal","type":"entity","entityKinds":["gtfo.map_object.terminal"]},{"id":"actor","type":"entity","entityKinds":["gtfo.player"],"optional":true},{"id":"command","type":"string"}],"parameters":[{"id":"address","type":"object-address","role":"structural","required":false}],"subject":"terminal"}}"""u8,
        298 => """{"id":"forge.trigger.interaction.terminal_log_read","owner":"forge.module.gtfo.map","kind":"trigger","label":"终端日志被读取","version":"1.0.0","parameters":{"description":"玩家读取一条终端日志时触发，带出终端、文件与玩家。","summary":"玩家读取一条终端日志时触发，带出终端、文件与玩家。","summaryEn":"Fires when a player reads a terminal log, reporting the terminal, the file and the player.","labelEn":"Terminal log read","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"terminal","type":"entity","entityKinds":["gtfo.map_object.terminal"]},{"id":"file","type":"string"},{"id":"actor","type":"entity","entityKinds":["gtfo.player"]}],"parameters":[{"id":"address","type":"object-address","role":"structural","required":false}],"subject":"terminal"}}"""u8,
        299 => """{"id":"forge.trigger.interaction.terminal_result","owner":"forge.contract.trigger","kind":"trigger","label":"终端命令执行结果","version":"1.0.0","parameters":{"description":"终端命令跑完，带结果。","summary":"终端命令跑完，带结果。","summaryEn":"Fires when a terminal command finishes, with its result.","labelEn":"Terminal command result","support":"authoring-contract-only"},"graph":{"domains":["map","room","tool","consumable"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"terminal","type":"entity","entityKinds":["gtfo.map_object.terminal"]},{"id":"command","type":"string"},{"id":"outcome","type":"enum","schema":"execution_outcome"}],"parameters":[],"subject":"terminal"}}"""u8,
        300 => """{"id":"forge.trigger.interaction.terminal_session","owner":"forge.module.gtfo.map","kind":"trigger","label":"玩家登上 / 离开终端","version":"1.0.0","parameters":{"description":"玩家进入或退出终端。","summary":"玩家进入或退出终端。","summaryEn":"Fires when a player starts or stops using a terminal.","labelEn":"Terminal session changed","support":"authoring-contract-only"},"graph":{"domains":["map","room","tool","consumable"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"terminal","type":"entity","entityKinds":["gtfo.map_object.terminal"]},{"id":"actor","type":"entity","entityKinds":["gtfo.player"],"optional":true},{"id":"active","type":"boolean"}],"parameters":[],"subject":"terminal"}}"""u8,
        301 => """{"id":"forge.trigger.interaction.world_event_interact","owner":"forge.module.gtfo.map","kind":"trigger","label":"世界事件对象被交互","version":"1.0.0","parameters":{"description":"玩家与世界事件对象（按钮、开关等）交互时触发。对象被重置时也会再触发一次，这时「已触发」为否；接动作前先判断「已触发」，否则重置时会多执行一次。","summary":"玩家与世界事件对象（按钮、开关等）交互时触发。对象被重置时也会再触发一次，这时「已触发」为否；接动作前先判断「已触发」，否则重置时会多执行一次。","summaryEn":"Fires when a player interacts with a world-event object such as a button or switch. It also fires once when the object resets, and then Triggered is off; check Triggered before the action, or the reset runs it once more.","labelEn":"World-event object interacted","support":"authoring-contract-only"},"graph":{"domains":["map","room","tool","consumable"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"key","type":"string"},{"id":"triggered","type":"boolean"},{"id":"source","type":"entity","entityKinds":["gtfo.player"]},{"id":"zone","type":"resource","resourceKind":"zone","schema":"forge.resource.zone"},{"id":"position","type":"vector3","unit":"m"}],"parameters":[],"subject":"source"}}"""u8,
        302 => """{"id":"forge.trigger.interaction.world_event_lookat","owner":"forge.module.gtfo.map","kind":"trigger","label":"世界事件对象被注视","version":"1.0.0","parameters":{"description":"玩家在对象设定的距离内注视世界事件对象时触发。对象被重置时也会再触发一次，这时「已触发」为否；接动作前先判断「已触发」，否则重置时会多执行一次。","summary":"玩家在对象设定的距离内注视世界事件对象时触发。对象被重置时也会再触发一次，这时「已触发」为否；接动作前先判断「已触发」，否则重置时会多执行一次。","summaryEn":"Fires when a player looks at a world-event object from within the distance the object sets. It also fires once when the object resets, and then Triggered is off; check Triggered before the action, or the reset runs it once more.","labelEn":"World-event object looked at","support":"authoring-contract-only"},"graph":{"domains":["map","room","tool","consumable"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"key","type":"string"},{"id":"triggered","type":"boolean"},{"id":"source","type":"entity","entityKinds":["gtfo.player"]},{"id":"zone","type":"resource","resourceKind":"zone","schema":"forge.resource.zone"},{"id":"position","type":"vector3","unit":"m"},{"id":"lookat_distance","type":"number","optional":true}],"parameters":[],"subject":"source"}}"""u8,
        303 => """{"id":"forge.trigger.map.fog_changed","owner":"forge.module.gtfo.map","kind":"trigger","label":"雾开始变化","version":"1.0.0","parameters":{"description":"关卡开始切换到另一种雾。","summary":"关卡开始切换到另一种雾。","summaryEn":"Fires when the level starts changing to another fog.","labelEn":"Fog change started","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"fog","type":"integer"},{"id":"duration","type":"number","unit":"tick"}],"parameters":[]}}"""u8,
        304 => """{"id":"forge.trigger.map.generator_cell","owner":"forge.contract.trigger","kind":"trigger","label":"发电机电池变化","version":"1.0.0","parameters":{"description":"发电机的电池被插上或拔下。","summary":"发电机的电池被插上或拔下。","summaryEn":"Fires when a power cell is inserted into or removed from a generator.","labelEn":"Generator cell changed","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"generator","type":"entity","entityKinds":["gtfo.map_object.generator"]},{"id":"cell","type":"string","optional":true},{"id":"item","type":"entity","entityKinds":["gtfo.level_object"],"optional":true},{"id":"inserted","type":"boolean"},{"id":"actor","type":"entity","entityKinds":["gtfo.player"],"optional":true},{"id":"connected","type":"integer"},{"id":"total","type":"integer"},{"id":"powered","type":"boolean"}],"parameters":[],"subject":"generator"}}"""u8,
        305 => """{"id":"forge.trigger.map.generator_cluster","owner":"forge.module.gtfo.map","kind":"trigger","label":"发电机组全部接通","version":"1.0.0","parameters":{"description":"这一组发电机全部接通了。","summary":"这一组发电机全部接通了。","summaryEn":"Fires when every generator of a group is powered.","labelEn":"Generator cluster connected","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"cluster","type":"entity","entityKinds":["gtfo.map_object.generator"]},{"id":"connected","type":"integer"},{"id":"total","type":"integer"}],"parameters":[],"subject":"cluster"}}"""u8,
        306 => """{"id":"forge.trigger.map.item_pickup","owner":"forge.contract.trigger","kind":"trigger","label":"物品被捡起或放回","version":"1.0.0","parameters":{"description":"关卡里的物品被谁捡起来，或者又被放回地上。","summary":"关卡里的物品被谁捡起来，或者又被放回地上。","summaryEn":"Fires when a level item is picked up by a player or put back down.","labelEn":"Item picked up or placed","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"item","type":"entity","entityKinds":["gtfo.level_object"]},{"id":"picked_up","type":"boolean"},{"id":"actor","type":"entity","entityKinds":["gtfo.player"],"optional":true}],"parameters":[{"id":"address","type":"object-address","role":"structural","required":false}],"subject":"item"}}"""u8,
        307 => """{"id":"forge.trigger.map.portal_warped","owner":"forge.contract.trigger","kind":"trigger","label":"穿过维度门","version":"1.0.0","parameters":{"description":"维度门把全队送到了另一个维度；带出这扇门、到达的维度和来源维度。","summary":"维度门把全队送到了另一个维度；带出这扇门、到达的维度和来源维度。","summaryEn":"Fires when a dimension gate sends the whole team to another dimension, with the gate, the dimension reached and the one left.","labelEn":"Warped through a dimension gate","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"portal","type":"entity","entityKinds":["gtfo.map_object.portal"]},{"id":"dimension","type":"integer"},{"id":"previous","type":"integer"}],"parameters":[],"subject":"portal"}}"""u8,
        308 => """{"id":"forge.trigger.map.spitter_exploded","owner":"forge.module.gtfo.map","kind":"trigger","label":"墙上喷吐囊爆开","version":"1.0.0","parameters":{"description":"地图上的感染喷吐囊被触发，爆开了。","summary":"地图上的感染喷吐囊被触发，爆开了。","summaryEn":"Fires when an infection spitter on the level is set off and bursts.","labelEn":"Wall spitter burst","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"position","type":"vector3","unit":"m"}],"parameters":[]}}"""u8,
        309 => """{"id":"forge.trigger.map.zone_entered","owner":"forge.contract.trigger","kind":"trigger","label":"玩家进入区域","version":"1.0.0","parameters":{"description":"有玩家走进了新的区域；选了区域就只看这个区域。带出这名玩家和走进的区域。","summary":"有玩家走进了新的区域；选了区域就只看这个区域。带出这名玩家和走进的区域。","summaryEn":"Fires when a player walks into a new zone, or only the chosen zone; outputs the player and the zone entered.","labelEn":"Player entered a zone","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"player","type":"entity","entityKinds":["gtfo.player"]},{"id":"zone","type":"resource","resourceKind":"zone","schema":"forge.resource.zone"}],"parameters":[{"id":"resource","type":"resource","role":"structural","required":false,"resourceKind":"zone"}],"subject":"player"}}"""u8,
        310 => """{"id":"forge.trigger.map.zone_lights_changed","owner":"forge.module.gtfo.map","kind":"trigger","label":"区域灯光开关","version":"1.0.0","parameters":{"description":"某个区域的灯被打开或关闭。","summary":"某个区域的灯被打开或关闭。","summaryEn":"Fires when the lights of a zone are switched on or off.","labelEn":"Zone lights switched","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"zone","type":"resource","resourceKind":"zone","schema":"forge.resource.zone"},{"id":"on","type":"boolean"}],"parameters":[]}}"""u8,
        311 => """{"id":"forge.trigger.objective.alarm_started","owner":"forge.module.gtfo.map","kind":"trigger","label":"警报拉响","version":"1.0.0","parameters":{"description":"一个带警报的扫描被启动，警报开始响了。","summary":"一个带警报的扫描被启动，警报开始响了。","summaryEn":"Fires when a scan that carries an alarm is started and the alarm begins to sound.","labelEn":"Alarm started","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"source","type":"entity","nullable":true,"entityKinds":["gtfo.map_object"]},{"id":"alarm","type":"handle","handleKind":"effect","lifetime":"encounter"},{"id":"puzzle","type":"resource","resourceKind":"chained-puzzle","schema":"forge.resource.chained-puzzle"}],"parameters":[],"subject":"source"}}"""u8,
        312 => """{"id":"forge.trigger.objective.alarm_stopped","owner":"forge.module.gtfo.map","kind":"trigger","label":"警报停止","version":"1.0.0","parameters":{"description":"警报停了。","summary":"警报停了。","summaryEn":"Fires when an alarm stops.","labelEn":"Alarm stopped","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"source","type":"entity","nullable":true,"entityKinds":["gtfo.map_object"]},{"id":"alarm","type":"handle","handleKind":"effect","lifetime":"encounter"},{"id":"outcome","type":"enum","schema":"execution_outcome"}],"parameters":[{"id":"resource","type":"resource","role":"structural","required":true,"resourceKind":"chained-puzzle"}],"subject":"source"}}"""u8,
        313 => """{"id":"forge.trigger.objective.hsu_sampled","owner":"forge.contract.trigger","kind":"trigger","label":"HSU 取样完成","version":"1.0.0","parameters":{"description":"HSU 的目标物品已经被取出来了。","summary":"HSU 的目标物品已经被取出来了。","summaryEn":"Fires when the objective item has been taken out of the HSU.","labelEn":"HSU sample taken","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"objective","type":"resource","resourceKind":"objective","schema":"forge.resource.objective"},{"id":"container","type":"resource","resourceKind":"item","schema":"forge.resource.item","optional":true}],"parameters":[]}}"""u8,
        314 => """{"id":"forge.trigger.objective.reactor_wave","owner":"forge.contract.trigger","kind":"trigger","label":"反应堆每一波","version":"1.0.0","parameters":{"description":"反应堆目标推进到下一格。","summary":"反应堆目标推进到下一格。","summaryEn":"Fires when a reactor objective advances to the next step of its own chain.","labelEn":"Reactor wave advanced","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"wave","type":"integer"},{"id":"previous","type":"integer"}],"parameters":[]}}"""u8,
        315 => """{"id":"forge.trigger.objective.round_completed","owner":"forge.module.gtfo.map","kind":"trigger","label":"上传或定时终端完成一轮","version":"1.0.0","parameters":{"description":"上传或定时终端完成了一轮，输出这是第几轮。","summary":"上传或定时终端完成了一轮，输出这是第几轮。","summaryEn":"An uplink or timed-terminal round finished; gives the round number.","labelEn":"Uplink or timed-terminal round completed","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"objective","type":"resource","resourceKind":"objective","schema":"forge.resource.objective"},{"id":"round","type":"integer"}],"parameters":[]}}"""u8,
        316 => """{"id":"forge.trigger.objective.scan_completed","owner":"forge.module.gtfo.map","kind":"trigger","label":"扫描完成","version":"1.0.0","parameters":{"description":"扫描完成。","summary":"扫描完成。","summaryEn":"Fires when a scan completes.","labelEn":"Scan completed","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"}],"parameters":[{"id":"resource","type":"resource","role":"structural","required":true,"resourceKind":"chained-puzzle"}]}}"""u8,
        317 => """{"id":"forge.trigger.objective.scan_membership","owner":"forge.module.gtfo.map","kind":"trigger","label":"扫描进度变化","version":"1.0.0","parameters":{"description":"扫描的完成度变了，站进扫描圈的人也一并报出。一组同时开的扫描里，还会报出是第几个点、这个点的完成度。","summary":"扫描的完成度变了，站进扫描圈的人也一并报出。一组同时开的扫描里，还会报出是第几个点、这个点的完成度。","summaryEn":"Fires when a scan's completion fraction changes, together with who is standing in the scan. In a group it also says which point changed and how far that point is.","labelEn":"Scan progress","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"progress","type":"number","unit":"ratio"},{"id":"point","type":"integer"},{"id":"point_progress","type":"number","unit":"ratio"},{"id":"participants","type":"entity","cardinality":"many","entityKinds":["gtfo.player"]},{"id":"count","type":"integer"}],"parameters":[{"id":"resource","type":"resource","role":"structural","required":true,"resourceKind":"chained-puzzle"}]}}"""u8,
        318 => """{"id":"forge.trigger.objective.scan_started","owner":"forge.module.gtfo.map","kind":"trigger","label":"扫描开始","version":"1.0.0","parameters":{"description":"扫描开始了。","summary":"扫描开始了。","summaryEn":"Fires when a scan starts.","labelEn":"Scan started","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"scan_index","type":"integer","nullable":true}],"parameters":[{"id":"resource","type":"resource","role":"structural","required":true,"resourceKind":"chained-puzzle"}]}}"""u8,
        319 => """{"id":"forge.trigger.objective.state_changed","owner":"forge.module.gtfo.map","kind":"trigger","label":"目标变化","version":"1.0.0","parameters":{"description":"所选目标层的状态、阶段或计数变了。","summary":"所选目标层的状态、阶段或计数变了。","summaryEn":"The chosen objective layer's state, phase or item count changed.","labelEn":"Objective changed","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"change","type":"enum","schema":"objective_change"},{"id":"state","type":"enum","schema":"objective_status"},{"id":"previous","type":"enum","schema":"objective_status"},{"id":"phase","type":"integer"},{"id":"previous_phase","type":"integer"},{"id":"count","type":"integer"},{"id":"total","type":"integer"}],"parameters":[{"id":"resource","type":"resource","role":"structural","required":true,"resourceKind":"objective"}]}}"""u8,
        320 => """{"id":"forge.trigger.objective.timed_round_failed","owner":"forge.module.gtfo.map","kind":"trigger","label":"定时终端一轮超时","version":"1.0.0","parameters":{"description":"定时终端的这一轮超时失败了，输出轮次。","summary":"定时终端的这一轮超时失败了，输出轮次。","summaryEn":"A timed-terminal round ran out of time; gives the round number.","labelEn":"Timed-terminal round timed out","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"objective","type":"resource","resourceKind":"objective","schema":"forge.resource.objective"},{"id":"round","type":"integer"}],"parameters":[]}}"""u8,
        321 => """{"id":"forge.trigger.objective.timed_round_started","owner":"forge.module.gtfo.map","kind":"trigger","label":"定时终端一轮开始","version":"1.0.0","parameters":{"description":"定时终端的这一轮开始了，接收终端已选定，输出轮次和它所在的区域。","summary":"定时终端的这一轮开始了，接收终端已选定，输出轮次和它所在的区域。","summaryEn":"A timed-terminal round began and its receiver is chosen; gives the round and the receiver's zone.","labelEn":"Timed-terminal round started","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"objective","type":"resource","resourceKind":"objective","schema":"forge.resource.objective"},{"id":"round","type":"integer"},{"id":"zone","type":"resource","resourceKind":"zone","schema":"forge.resource.zone","optional":true}],"parameters":[]}}"""u8,
        322 => """{"id":"forge.trigger.objective.wave_cleared","owner":"forge.contract.trigger","kind":"trigger","label":"刷怪波次清空","version":"1.0.0","parameters":{"description":"这一波的刷怪额度已用完，并且刷出来的敌人全被清光。额度没用完时，杀光已刷出的敌人不会触发。","summary":"这一波的刷怪额度已用完，并且刷出来的敌人全被清光。额度没用完时，杀光已刷出的敌人不会触发。","summaryEn":"Fires when the wave has spent its whole spawn budget and every enemy it spawned is gone. Killing everything spawned so far does not fire while budget is left.","labelEn":"Wave cleared","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"}],"parameters":[{"id":"resource","type":"resource","role":"structural","required":true,"resourceKind":"wave"}]}}"""u8,
        323 => """{"id":"forge.trigger.objective.wave_exhausted","owner":"forge.contract.trigger","kind":"trigger","label":"波次生成预算耗尽","version":"1.0.0","parameters":{"description":"这一波的刷怪额度用完了。","summary":"这一波的刷怪额度用完了。","summaryEn":"Fires when a wave has spent its whole spawn budget.","labelEn":"Wave budget exhausted","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"count","type":"integer"}],"parameters":[{"id":"resource","type":"resource","role":"structural","required":true,"resourceKind":"wave"}]}}"""u8,
        324 => """{"id":"forge.trigger.objective.wave_spawned","owner":"forge.contract.trigger","kind":"trigger","label":"一波敌人刷出","version":"1.0.0","parameters":{"description":"这一波的一批敌人已经刷出来了。","summary":"这一波的一批敌人已经刷出来了。","summaryEn":"Fires when a batch of that wave has finished spawning.","labelEn":"Wave batch spawned","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"spawned","type":"entity","cardinality":"many","entityKinds":["gtfo.enemy"]},{"id":"count","type":"integer"}],"parameters":[{"id":"resource","type":"resource","role":"structural","required":true,"resourceKind":"wave"}],"subject":"spawned"}}"""u8,
        325 => """{"id":"forge.trigger.objective.wave_started","owner":"forge.contract.trigger","kind":"trigger","label":"命名波次开始","version":"1.0.0","parameters":{"description":"一波敌人开始刷。","summary":"一波敌人开始刷。","summaryEn":"Fires when a named wave starts spawning.","labelEn":"Wave started","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"}],"parameters":[{"id":"resource","type":"resource","role":"structural","required":true,"resourceKind":"wave"}]}}"""u8,
        326 => """{"id":"forge.trigger.player.backpack_slot_changed","owner":"forge.module.gtfo.player","kind":"trigger","label":"玩家背包槽位变化时","version":"1.0.0","parameters":{"description":"玩家任一背包槽位的内容或状态真正改变后触发，带出是哪个槽位和变化前后的物品编号。","summary":"玩家任一背包槽位的内容或状态真正改变后触发，带出是哪个槽位和变化前后的物品编号。","summaryEn":"Fires after the actual contents or status of a player's backpack slot change; carries which slot it was and the previous and current item numbers.","labelEn":"Player backpack slot changed","support":"authoring-contract-only"},"graph":{"domains":["map","player","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"player","type":"entity","entityKinds":["gtfo.player"]},{"id":"slot","type":"integer","unit":"index","minimum":0},{"id":"previous_item_id","type":"integer","nullable":true},{"id":"occupied","type":"boolean"},{"id":"item_id","type":"integer","nullable":true},{"id":"status","type":"enum","nullable":true,"schema":"backpack_item_status"},{"id":"loaded","type":"boolean"},{"id":"gear_id","type":"integer","nullable":true},{"id":"previous_gear_id","type":"integer","nullable":true}],"parameters":[],"subject":"player"}}"""u8,
        327 => """{"id":"forge.trigger.player.carried_item_changed","owner":"forge.contract.trigger","kind":"trigger","label":"玩家大件物品变化","version":"1.0.0","parameters":{"description":"玩家搬着的大件东西换了。","summary":"玩家搬着的大件东西换了。","summaryEn":"Fires when the large item a player is carrying changes.","labelEn":"Carried item changed","support":"authoring-contract-only"},"graph":{"domains":["map","room","player","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"player","type":"entity","entityKinds":["gtfo.player"]},{"id":"item","type":"entity","nullable":true,"entityKinds":["gtfo.equipment"]}],"parameters":[],"subject":"player"}}"""u8,
        328 => """{"id":"forge.trigger.player.died","owner":"forge.contract.trigger","kind":"trigger","label":"玩家死亡","version":"1.0.0","parameters":{"description":"玩家血量归零、倒下时触发。原版没有比倒地更进一步的死亡，和「玩家倒地」是同一刻。","summary":"玩家血量归零、倒下时触发。原版没有比倒地更进一步的死亡，和「玩家倒地」是同一刻。","summaryEn":"Fires when a player's health reaches zero and they go down. The game has no death beyond being downed, so this is the same moment as Player downed.","labelEn":"Player died","support":"authoring-contract-only"},"graph":{"domains":["map","room","player","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"player","type":"entity","entityKinds":["gtfo.player"]}],"parameters":[],"subject":"player"}}"""u8,
        329 => """{"id":"forge.trigger.player.downed","owner":"forge.contract.trigger","kind":"trigger","label":"玩家倒地","version":"1.0.0","parameters":{"description":"玩家倒地了。","summary":"玩家倒地了。","summaryEn":"Fires when a player goes down.","labelEn":"Player downed","support":"authoring-contract-only"},"graph":{"domains":["map","room","player","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"player","type":"entity","entityKinds":["gtfo.player"]}],"parameters":[],"subject":"player"}}"""u8,
        330 => """{"id":"forge.trigger.player.infection_changed","owner":"forge.contract.trigger","kind":"trigger","label":"感染值变化","version":"1.0.0","parameters":{"description":"一个玩家的感染值发生变化。","summary":"一个玩家的感染值发生变化。","summaryEn":"Fires when a player's infection value changes.","labelEn":"Infection changed","support":"authoring-contract-only"},"graph":{"domains":["map","room","player","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"player","type":"entity","entityKinds":["gtfo.player"]},{"id":"value","type":"number","unit":"ratio_0_1"},{"id":"delta","type":"number","unit":"ratio_0_1"},{"id":"cause","type":"enum","schema":"infection_cause"}],"parameters":[],"subject":"player"}}"""u8,
        331 => """{"id":"forge.trigger.player.low_health","owner":"forge.contract.trigger","kind":"trigger","label":"玩家进入低血量","version":"1.0.0","parameters":{"description":"一个玩家掉进低血量的那一刻。","summary":"一个玩家掉进低血量的那一刻。","summaryEn":"Fires the moment a player drops into low health.","labelEn":"Player low health","support":"authoring-contract-only"},"graph":{"domains":["map","room","player","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"player","type":"entity","entityKinds":["gtfo.player"]}],"parameters":[],"subject":"player"}}"""u8,
        332 => """{"id":"forge.trigger.player.movement_state_changed","owner":"forge.module.gtfo.player","kind":"trigger","label":"玩家移动状态变化","version":"1.0.0","parameters":{"description":"玩家的移动姿态发生变化，带出新状态与上一个状态。","summary":"玩家的移动姿态发生变化，带出新状态与上一个状态。","summaryEn":"Fires when a player's stance changes, carrying the new and previous state.","labelEn":"Player movement state changed","support":"authoring-contract-only"},"graph":{"domains":["map","player","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"player","type":"entity","entityKinds":["gtfo.player"]},{"id":"state","type":"enum","schema":"player_movement_state"},{"id":"previous","type":"enum","schema":"player_movement_state"}],"parameters":[],"subject":"player"}}"""u8,
        333 => """{"id":"forge.trigger.player.respawned","owner":"forge.contract.trigger","kind":"trigger","label":"玩家重生完成","version":"1.0.0","parameters":{"description":"玩家重生完成。","summary":"玩家重生完成。","summaryEn":"Fires when a player has respawned.","labelEn":"Player respawned","support":"authoring-contract-only"},"graph":{"domains":["map","room","player","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"player","type":"entity","entityKinds":["gtfo.player"]},{"id":"position","type":"vector3","unit":"m"}],"parameters":[],"subject":"player"}}"""u8,
        334 => """{"id":"forge.trigger.player.revive_cancelled","owner":"forge.contract.trigger","kind":"trigger","label":"救援被打断","version":"1.0.0","parameters":{"description":"救援被打断。","summary":"救援被打断。","summaryEn":"Fires when a revive is interrupted.","labelEn":"Revive cancelled","support":"authoring-contract-only"},"graph":{"domains":["map","room","player","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"player","type":"entity","entityKinds":["gtfo.player"]},{"id":"rescuer","type":"entity","entityKinds":["gtfo.player"],"nullable":true}],"parameters":[],"subject":"player"}}"""u8,
        335 => """{"id":"forge.trigger.player.revive_started","owner":"forge.contract.trigger","kind":"trigger","label":"救援开始","version":"1.0.0","parameters":{"description":"有人开始救人。","summary":"有人开始救人。","summaryEn":"Fires when someone starts reviving a downed player.","labelEn":"Revive started","support":"authoring-contract-only"},"graph":{"domains":["map","room","player","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"player","type":"entity","entityKinds":["gtfo.player"]},{"id":"rescuer","type":"entity","entityKinds":["gtfo.player"]}],"parameters":[],"subject":"player"}}"""u8,
        336 => """{"id":"forge.trigger.player.revived","owner":"forge.contract.trigger","kind":"trigger","label":"玩家被救起","version":"1.0.0","parameters":{"description":"玩家被救起来了。","summary":"玩家被救起来了。","summaryEn":"Fires when a player is revived.","labelEn":"Player revived","support":"authoring-contract-only"},"graph":{"domains":["map","room","player","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"player","type":"entity","entityKinds":["gtfo.player"]},{"id":"rescuer","type":"entity","entityKinds":["gtfo.player"],"nullable":true}],"parameters":[],"subject":"player"}}"""u8,
        337 => """{"id":"forge.trigger.player.supply_used","owner":"forge.contract.trigger","kind":"trigger","label":"补给被使用","version":"1.0.0","parameters":{"description":"一个玩家用掉一份补给。","summary":"一个玩家用掉一份补给。","summaryEn":"Fires when a player applies a supply.","labelEn":"Supply used","support":"authoring-contract-only"},"graph":{"domains":["map","room","consumable","player","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"player","type":"entity","entityKinds":["gtfo.player"]},{"id":"supply_kind","type":"enum","schema":"supply_kind"}],"parameters":[],"subject":"player"}}"""u8,
        338 => """{"id":"forge.trigger.player.teleported","owner":"forge.contract.trigger","kind":"trigger","label":"玩家传送完成","version":"1.0.0","parameters":{"description":"玩家被传送了，带出传送前后的位置。位置由那名玩家自己的机器在传送完成时读出，客机玩家的传送也会触发。","summary":"玩家被传送了，带出传送前后的位置。位置由那名玩家自己的机器在传送完成时读出，客机玩家的传送也会触发。","summaryEn":"Fires when a player has been teleported, carrying where they stood before and after. The player's own machine reads both once the teleport is done, so a client player's teleport fires it too.","labelEn":"Player teleported","support":"authoring-contract-only"},"graph":{"domains":["map","room","player","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"player","type":"entity","entityKinds":["gtfo.player"]},{"id":"from","type":"vector3","unit":"m"},{"id":"to","type":"vector3","unit":"m"}],"parameters":[],"subject":"player"}}"""u8,
        339 => """{"id":"forge.trigger.session.checkpoint_restored","owner":"forge.contract.trigger","kind":"trigger","label":"读档回到检查点","version":"1.0.0","parameters":{"description":"检查点回档完成。","summary":"检查点回档完成。","summaryEn":"Fires when a checkpoint restore has finished.","labelEn":"Checkpoint restored","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"}],"parameters":[]}}"""u8,
        340 => """{"id":"forge.trigger.session.expedition_ended","owner":"forge.contract.trigger","kind":"trigger","label":"远征成功、失败或退出","version":"1.0.0","parameters":{"description":"远征结束，无论是通关、团灭还是退出。","summary":"远征结束，无论是通关、团灭还是退出。","summaryEn":"Fires when the expedition ends, whether cleared, wiped or abandoned.","labelEn":"Expedition ended","support":"authoring-contract-only"},"graph":{"domains":["map","session","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"outcome","type":"enum","schema":"expedition_end"}],"parameters":[]}}"""u8,
        341 => """{"id":"forge.trigger.session.expedition_started","owner":"forge.contract.trigger","kind":"trigger","label":"关卡开始","version":"1.0.0","parameters":{"description":"远征正式开始，倒计时和敌人开始跑。","summary":"远征正式开始，倒计时和敌人开始跑。","summaryEn":"Fires the moment the expedition really begins and the world starts running.","labelEn":"Expedition started","support":"authoring-contract-only"},"graph":{"domains":["map","room","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"map","type":"resource","resourceKind":"map","schema":"forge.resource.map"}],"parameters":[]}}"""u8,
        342 => """{"id":"forge.trigger.session.left","owner":"forge.contract.trigger","kind":"trigger","label":"玩家离开会话","version":"1.0.0","parameters":{"description":"有玩家离开了本局，或被移出本局。","summary":"有玩家离开了本局，或被移出本局。","summaryEn":"Fires when a player leaves the session or is removed from it.","labelEn":"Player left session","support":"authoring-contract-only"},"graph":{"domains":["map","session","player","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"player","type":"entity","entityKinds":["gtfo.player"]},{"id":"kicked","type":"boolean"}],"parameters":[],"subject":"player"}}"""u8,
        343 => """{"id":"forge.trigger.spatial.entered","owner":"forge.module.gtfo.map","kind":"trigger","label":"目标进入触发区","version":"1.0.0","parameters":{"description":"玩家或敌人走进了你指定的触发区。","summary":"玩家或敌人走进了你指定的触发区。","summaryEn":"Fires when a player or an enemy walks into the trigger zone you picked.","labelEn":"Entered trigger zone","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"zone","type":"entity","entityKinds":["gtfo.map_object.trigger_zone"]},{"id":"target","type":"entity","entityKinds":["gtfo.player","gtfo.enemy"]}],"parameters":[],"subject":"target"}}"""u8,
        344 => """{"id":"forge.trigger.spatial.exited","owner":"forge.module.gtfo.map","kind":"trigger","label":"目标离开触发区","version":"1.0.0","parameters":{"description":"玩家或敌人走出了你指定的触发区。","summary":"玩家或敌人走出了你指定的触发区。","summaryEn":"Fires when a player or an enemy walks out of the trigger zone you picked.","labelEn":"Left trigger zone","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"zone","type":"entity","entityKinds":["gtfo.map_object.trigger_zone"]},{"id":"target","type":"entity","entityKinds":["gtfo.player","gtfo.enemy"]}],"parameters":[],"subject":"target"}}"""u8,
        345 => """{"id":"forge.trigger.status.ended","owner":"forge.contract.status","kind":"trigger","label":"状态结束（到期、取消或被驱散）","version":"1.0.0","parameters":{"description":"某个接收者身上的一个声明状态因为到期、取消或被驱散而结束，带出接收者、状态种类与结束原因。","summary":"某个接收者身上的一个声明状态因为到期、取消或被驱散而结束，带出接收者、状态种类与结束原因。","summaryEn":"Fires when a declared status on one recipient ends because it expired, was cancelled or was dispelled, carrying the recipient, the status kind and the reason it ended.","labelEn":"Status ended","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"target","type":"entity","entityKinds":["gtfo.player","gtfo.enemy","gtfo.map_object","gtfo.level_object","gtfo.level","gtfo.zone","gtfo.equipment"]},{"id":"status","type":"enum","schema":"status_kind"},{"id":"reason","type":"enum","schema":"status_end_reason"}],"parameters":[],"subject":"target"}}"""u8,
        346 => """{"id":"forge.trigger.status.event_received","owner":"forge.contract.variables","kind":"trigger","label":"收到消息","version":"1.0.0","parameters":{"description":"收到一条自定义消息：别的行为用「发送消息」发出的那一条。","summary":"收到一条自定义消息：别的行为用「发送消息」发出的那一条。","summaryEn":"Fires when a custom message arrives from another behaviour's send step.","labelEn":"Received message","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","session","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"message","type":"string"},{"id":"value","type":"number","nullable":true}],"parameters":[{"id":"message","type":"string","role":"structural","required":true}]}}"""u8,
        347 => """{"id":"forge.trigger.status.variable_changed","owner":"forge.contract.variables","kind":"trigger","label":"变量改变时","version":"1.0.0","parameters":{"description":"某个变量被写入不同的值时触发，带出变量名和这个变量是谁的。","summary":"某个变量被写入不同的值时触发，带出变量名和这个变量是谁的。","summaryEn":"Fires when a variable is written with a different value, carrying its name and whose variable it is.","labelEn":"Variable changed","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","session","logic"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"id":"name","type":"string"},{"id":"owner","type":"entity","optional":true,"entityKinds":["gtfo.player","gtfo.enemy","gtfo.equipment","gtfo.map_object","gtfo.level_object","gtfo.zone"]}],"parameters":[{"id":"name","type":"string","role":"structural","required":true}],"subject":"owner"}}"""u8,
        348 => """{"id":"forge.trigger.weapon.charge_state","owner":"forge.module.gtfo.weapon","kind":"trigger","label":"蓄力状态变化（开始 / 进行 / 结束 / 挥出）","version":"1.0.0","parameters":{"description":"武器蓄力开始、进行、结束或真正挥出时触发，带出当前蓄力比例。","summary":"武器蓄力开始、进行、结束或真正挥出时触发，带出当前蓄力比例。","summaryEn":"Fires when a weapon starts charging, charges, finishes or swings, reporting the current charge ratio.","labelEn":"Weapon charge state changed","support":"authoring-contract-only"},"graph":{"domains":["map","weapon","tool","consumable","player"],"execution":"host","inputs":[],"outputs":[{"id":"next","type":"execution"},{"entityKinds":["gtfo.equipment"],"id":"equipment","type":"entity"},{"id":"phase","type":"enum","schema":"charge_phase"},{"id":"ratio","optional":true,"type":"number"},{"id":"actor","type":"entity","entityKinds":["gtfo.player"]}],"parameters":[],"subject":"equipment"}}"""u8,
        349 => """{"id":"forge.variable.store.declare","owner":"forge.contract.variables","kind":"variable","label":"记住数值","version":"1.0.0","parameters":{"description":"创建一个用来记住数值或对象的变量，指定初始值以及在哪些地方保留它。","summary":"创建一个用来记住数值或对象的变量，指定初始值以及在哪些地方保留它。","summaryEn":"Creates a variable to remember a value or object, with a starting value and a choice of where to keep it.","labelEn":"Remember value","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"query","inputs":[{"id":"initial","type":"number","valueTypeParameter":"value_type","optional":true}],"outputs":[{"id":"variable","type":"handle","handleKind":"request","lifetime":"session"}],"parameters":[{"id":"name","type":"string","role":"structural","required":true},{"id":"value_type","type":"enum","role":"structural","required":true,"values":["number","boolean","string","entity","handle:effect","handle:sound","handle:effect:entity_life","integer","resource:enemy","resource:weapon","resource:tool"]},{"id":"scope","type":"enum","role":"structural","required":true,"values":["level","player","weapon","object","enemy","module"]}]}}"""u8,
        350 => """{"id":"forge.variable.store.read","owner":"forge.contract.variables","kind":"control","label":"读取数值","version":"1.0.0","parameters":{"description":"读出变量当前的值。","summary":"读出变量当前的值。","summaryEn":"Reads the variable's current value.","labelEn":"Read value","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"variable","type":"handle","handleKind":"request","lifetime":"session","optional":true},{"id":"subject","type":"entity","nullable":true,"optional":true},{"id":"slot","type":"integer","nullable":true,"optional":true}],"outputs":[{"id":"next","type":"execution"},{"id":"value","type":"number","valueTypeParameter":"value_type"}],"parameters":[{"id":"name","type":"string","role":"structural","required":false},{"id":"value_type","type":"enum","role":"structural","required":false,"values":["number","boolean","string","entity","handle:effect","handle:sound","handle:effect:entity_life","integer","resource:enemy","resource:weapon","resource:tool"]}]}}"""u8,
        351 => """{"id":"forge.variable.store.write","owner":"forge.contract.variables","kind":"control","label":"更新数值","version":"1.0.0","parameters":{"description":"在权限允许时写入变量。","summary":"在权限允许时写入变量。","summaryEn":"Writes to the variable when allowed.","labelEn":"Update value","support":"authoring-contract-only"},"graph":{"domains":["map","room","enemy","weapon","tool","consumable","player","logic"],"execution":"host","inputs":[{"id":"in","type":"execution"},{"id":"variable","type":"handle","handleKind":"request","lifetime":"session","optional":true},{"id":"subject","type":"entity","nullable":true,"optional":true},{"id":"slot","type":"integer","nullable":true,"optional":true},{"id":"value","type":"number","valueTypeParameter":"value_type","nullable":true,"optional":true}],"outputs":[{"id":"next","type":"execution"},{"id":"written","type":"boolean"},{"id":"previous","type":"number","valueTypeParameter":"value_type","nullable":true,"optional":true}],"parameters":[{"id":"name","type":"string","role":"structural","required":false},{"id":"value_type","type":"enum","role":"structural","required":false,"values":["number","boolean","string","entity","handle:effect","handle:sound","handle:effect:entity_life","integer","resource:enemy","resource:weapon","resource:tool"]}]}}"""u8,
        _ => throw new ArgumentOutOfRangeException(nameof(index))
    };

    public static class ActionBotOrder
    {
        public const string Id = "forge.action.bot.order";
        public const int Index = 0;
        public const int InIn = 0, InBots = 1, InAnchor = 2, InPosition = 3;
        public const int OutNext = 0, OutResult = 1;
        public const int ParamOrder = 0, ParamPriority = 1;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowTargetCount = 4;
    }

    public static class ActionCombatAttackInterrupt
    {
        public const string Id = "forge.action.combat.attack_interrupt";
        public const int Index = 1;
        public const int InIn = 0, InEnemies = 1, InSource = 2;
        public const int OutNext = 0, OutResult = 1;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowTargetCount = 4;
    }

    public static class ActionCombatAttributeApply
    {
        public const string Id = "forge.action.combat.attribute_apply";
        public const int Index = 2;
        public const int InIn = 0, InTargets = 1, InSource = 2, InAttribute1 = 3, InAmount1 = 4, InCap = 5;
        public const int OutNext = 0, OutResult = 1, OutModifier = 2;
        public const int ParamOperation = 0, ParamModifierCount = 1;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowAmount = 4, RowTargetCount = 5;
    }

    public static class ActionCombatBulletProjectile
    {
        public const string Id = "forge.action.combat.bullet_projectile";
        public const int Index = 3;
        public const int InIn = 0, InSource = 1, InOrigin = 2, InDirection = 3, InAmount = 4, InSpeed = 5, InGravity = 6, InLifetime = 7, InRange = 8, InHitSize = 9, InHomingTarget = 10, InHomingRate = 11, InIgnore = 12;
        public const int OutNext = 0, OutResult = 1, OutProjectile = 2;
        public const int ParamProfile = 0, ParamRicochetCount = 1, ParamPierceCount = 2, ParamRunHitTriggers = 3;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3;
    }

    public static class ActionCombatDamage
    {
        public const string Id = "forge.action.combat.damage";
        public const int Index = 4;
        public const int InIn = 0, InTargets = 1, InSource = 2, InInstigator = 3, InAmount = 4, InDamageKind = 5, InLimb = 6, InPrecisionMulti = 7, InStaggerMulti = 8, InHitOrigin = 9;
        public const int OutNext = 0, OutResult = 1;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowTargetCount = 4;
    }

    public static class ActionCombatDamageRule
    {
        public const string Id = "forge.action.combat.damage_rule";
        public const int Index = 5;
        public const int InIn = 0, InTargets = 1, InFloor = 2, InFactor = 3, InSource = 4, InDamageKind = 5, InFlat = 6;
        public const int OutNext = 0, OutResult = 1, OutRejected = 2;
        public const int ParamPolicy = 0;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowRejected = 4, RowTargetCount = 5;
    }

    public static class ActionCombatEffectVolume
    {
        public const string Id = "forge.action.combat.effect_volume";
        public const int Index = 6;
        public const int InIn = 0, InAnchors = 1;
        public const int OutNext = 0, OutResult = 1, OutVolumes = 2;
        public const int ParamContents = 0, ParamModification = 1, ParamScale = 2, ParamRadiusMin = 3, ParamRadiusMax = 4, ParamFollowAnchor = 5;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowTargetCount = 4;
    }

    public static class ActionCombatFoaming
    {
        public const string Id = "forge.action.combat.foaming";
        public const int Index = 7;
        public const int InIn = 0, InTargets = 1, InSource = 2, InVolume = 3, InStrength = 4, InDuration = 5, InBubbleAmount = 6;
        public const int OutNext = 0, OutResult = 1, OutFoam = 2;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowAmount = 4, RowTargetCount = 5;
    }

    public static class ActionCombatHeal
    {
        public const string Id = "forge.action.combat.heal";
        public const int Index = 8;
        public const int InIn = 0, InTargets = 1, InSource = 2, InAmount = 3, InCap = 4;
        public const int OutNext = 0, OutResult = 1;
        public const int ParamOverhealPolicy = 0, ParamCancelRegen = 1;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowAmount = 4, RowTargetCount = 5;
    }

    public static class ActionCombatHitscanShot
    {
        public const string Id = "forge.action.combat.hitscan_shot";
        public const int Index = 9;
        public const int InIn = 0, InSource = 1, InOrigin = 2, InDirection = 3, InCount = 4, InAmount = 5, InSpread = 6, InRange = 7, InIgnore = 8, InAimOffsetScale = 9, InWallHandlingDistance = 10;
        public const int OutNext = 0, OutResult = 1;
        public const int ParamOffsets = 0, ParamIncludeSelf = 1, ParamIgnoreFalloff = 2, ParamRunHitTriggers = 3, ParamWallHandling = 4, ParamDirectionalBonus = 5;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowHits = 4;
    }

    public static class ActionCombatImpulse
    {
        public const string Id = "forge.action.combat.impulse";
        public const int Index = 10;
        public const int InIn = 0, InTargets = 1, InDirection = 2, InStrength = 3, InVerticalScale = 4, InHorizontalCap = 5, InVerticalCap = 6;
        public const int OutNext = 0, OutResult = 1;
        public const int ParamNormalize = 0;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowTargetCount = 4;
    }

    public static class ActionCombatProjectileLaunch
    {
        public const string Id = "forge.action.combat.projectile_launch";
        public const int Index = 11;
        public const int InIn = 0, InOrigin = 1, InDirection = 2, InSource = 3, InHomingTarget = 4;
        public const int OutNext = 0, OutResult = 1;
        public const int ParamProfile = 0, ParamCount = 1, ParamSpread = 2;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowTargetCount = 4;
    }

    public static class ActionCombatRevive
    {
        public const string Id = "forge.action.combat.revive";
        public const int Index = 12;
        public const int InIn = 0, InTargets = 1, InSource = 2;
        public const int OutNext = 0, OutResult = 1;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowTargetCount = 4;
    }

    public static class ActionCombatStagger
    {
        public const string Id = "forge.action.combat.stagger";
        public const int Index = 13;
        public const int InIn = 0, InTargets = 1, InSource = 2;
        public const int OutNext = 0, OutResult = 1;
        public const int ParamReaction = 0, ParamImmunityPolicy = 1;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowReaction = 4, RowTargetCount = 5;
    }

    public static class ActionEffectCancel
    {
        public const string Id = "forge.action.effect.cancel";
        public const int Index = 14;
        public const int InIn = 0, InHandles = 1;
        public const int OutNext = 0, OutResult = 1, OutCancelled = 2;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowTargetCount = 4;
    }

    public static class ActionEnemyAbility
    {
        public const string Id = "forge.action.enemy.ability";
        public const int Index = 15;
        public const int InIn = 0, InEnemies = 1, InAbility = 2;
        public const int OutNext = 0, OutResult = 1;
        public const int ParamTargetPolicy = 0;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowTargetCount = 4;
    }

    public static class ActionEnemyAwaken
    {
        public const string Id = "forge.action.enemy.awaken";
        public const int Index = 16;
        public const int InIn = 0, InEnemies = 1, InSource = 2, InReason = 3;
        public const int OutNext = 0, OutResult = 1;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowTargetCount = 4;
    }

    public static class ActionEnemyKill
    {
        public const string Id = "forge.action.enemy.kill";
        public const int Index = 17;
        public const int InIn = 0, InTargets = 1;
        public const int OutNext = 0, OutResult = 1;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowTargetCount = 4;
    }

    public static class ActionEnemyKnockdown
    {
        public const string Id = "forge.action.enemy.knockdown";
        public const int Index = 18;
        public const int InIn = 0, InEnemies = 1;
        public const int OutNext = 0, OutResult = 1;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowTargetCount = 4;
    }

    public static class ActionEnemyLimbSet
    {
        public const string Id = "forge.action.enemy.limb_set";
        public const int Index = 19;
        public const int InIn = 0, InEnemies = 1, InLimbId = 2, InWeakspotMultiplier = 3, InArmorMultiplier = 4, InLimbType = 5;
        public const int OutNext = 0, OutResult = 1;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowLimbId = 4, RowTargetCount = 5;
    }

    public static class ActionEnemyMark
    {
        public const string Id = "forge.action.enemy.mark";
        public const int Index = 20;
        public const int InIn = 0, InTargets = 1, InColor = 2, InOpacity = 3, InDuration = 4;
        public const int OutNext = 0, OutResult = 1, OutMarker = 2;
        public const int ParamVisibilityPolicy = 0;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowDuration = 4, RowTargetCount = 5;
    }

    public static class ActionEnemyMoveTo
    {
        public const string Id = "forge.action.enemy.move_to";
        public const int Index = 21;
        public const int InIn = 0, InEnemies = 1, InDestination = 2, InArea = 3, InSpeed = 4, InArrivalTolerance = 5;
        public const int OutNext = 0, OutResult = 1;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowSpeed = 4, RowTargetCount = 5;
    }

    public static class ActionEnemyNoiseEmit
    {
        public const string Id = "forge.action.enemy.noise_emit";
        public const int Index = 22;
        public const int InIn = 0, InSource = 1, InPosition = 2, InRadius = 3, InRadiusMin = 4;
        public const int OutNext = 0, OutResult = 1;
        public const int ParamCrossDoor = 0, ParamOrigin = 1, ParamNoiseType = 2;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowRadius = 4;
    }

    public static class ActionEnemyPhaseSet
    {
        public const string Id = "forge.action.enemy.phase_set";
        public const int Index = 23;
        public const int InIn = 0, InEnemies = 1, InPhase = 2, InExpectedPhase = 3;
        public const int OutNext = 0, OutResult = 1;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowPhase = 4, RowTargetCount = 5;
    }

    public static class ActionEnemyRemove
    {
        public const string Id = "forge.action.enemy.remove";
        public const int Index = 24;
        public const int InIn = 0, InTargets = 1;
        public const int OutNext = 0, OutResult = 1;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowTargetCount = 4;
    }

    public static class ActionEnemySleep
    {
        public const string Id = "forge.action.enemy.sleep";
        public const int Index = 25;
        public const int InIn = 0, InEnemies = 1;
        public const int OutNext = 0, OutResult = 1;
        public const int ParamSleepPolicy = 0;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowTargetCount = 4;
    }

    public static class ActionEnemySpawn
    {
        public const string Id = "forge.action.enemy.spawn";
        public const int Index = 26;
        public const int InIn = 0, InZone = 1, InEnemy = 2, InPosition = 3, InDirection = 4;
        public const int OutNext = 0, OutResult = 1, OutSpawned = 2;
        public const int ParamMode = 0;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowSpawned = 4;
    }

    public static class ActionEnemyStationary
    {
        public const string Id = "forge.action.enemy.stationary";
        public const int Index = 27;
        public const int InIn = 0, InEnemies = 1, InEnabled = 2;
        public const int OutNext = 0, OutResult = 1;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowEnabled = 4;
    }

    public static class ActionEnemyTarget
    {
        public const string Id = "forge.action.enemy.target";
        public const int Index = 28;
        public const int InIn = 0, InEnemies = 1, InTarget = 2;
        public const int OutNext = 0, OutResult = 1;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowTargetCount = 4;
    }

    public static class ActionEnemyWakeLock
    {
        public const string Id = "forge.action.enemy.wake_lock";
        public const int Index = 29;
        public const int InIn = 0, InEnemies = 1, InEnabled = 2;
        public const int OutNext = 0, OutResult = 1;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowEnabled = 4;
    }

    public static class ActionInventoryDetonate
    {
        public const string Id = "forge.action.inventory.detonate";
        public const int Index = 30;
        public const int InIn = 0, InDevices = 1;
        public const int OutNext = 0, OutResult = 1;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowTargetCount = 4;
    }

    public static class ActionInventoryEquipGear
    {
        public const string Id = "forge.action.inventory.equip_gear";
        public const int Index = 31;
        public const int InIn = 0, InRecipient = 1, InWeapon = 2, InTool = 3;
        public const int OutNext = 0, OutResult = 1;
        public const int ParamDepartureSlot = 0;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowSlot = 4, RowGearId = 5, RowClip = 6, RowReserve = 7;
    }

    public static class ActionInventoryGive
    {
        public const string Id = "forge.action.inventory.give";
        public const int Index = 32;
        public const int InIn = 0, InInventories = 1, InItem = 2, InQuantity = 3, InCharges = 4;
        public const int OutNext = 0, OutResult = 1;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowTargetCount = 4, RowQuantity = 5;
    }

    public static class ActionInventoryRecallSentry
    {
        public const string Id = "forge.action.inventory.recall_sentry";
        public const int Index = 33;
        public const int InIn = 0, InPlayers = 1;
        public const int OutNext = 0, OutResult = 1;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowTargetCount = 4;
    }

    public static class ActionMapAlarm
    {
        public const string Id = "forge.action.map.alarm";
        public const int Index = 34;
        public const int InIn = 0, InTargets = 1;
        public const int OutNext = 0, OutResult = 1, OutAlarmHandle = 2;
        public const int ParamMode = 0, ParamScope = 1;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowTargetCount = 4;
    }

    public static class ActionMapDeviceDisable
    {
        public const string Id = "forge.action.map.device_disable";
        public const int Index = 35;
        public const int InIn = 0, InTargets = 1, InDeviceFilter = 2, InDuration = 3;
        public const int OutNext = 0, OutResult = 1;
        public const int ParamOperation = 0;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowTargetCount = 4;
    }

    public static class ActionMapDoorAlarm
    {
        public const string Id = "forge.action.map.door_alarm";
        public const int Index = 36;
        public const int InIn = 0, InDoors = 1, InScan = 2;
        public const int OutNext = 0, OutResult = 1;
        public const int ParamOperation = 0;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowTargetCount = 4;
    }

    public static class ActionMapDoorLock
    {
        public const string Id = "forge.action.map.door_lock";
        public const int Index = 37;
        public const int InIn = 0, InDoors = 1;
        public const int OutNext = 0, OutResult = 1;
        public const int ParamOperation = 0;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowTargetCount = 4;
    }

    public static class ActionMapDoorOpen
    {
        public const string Id = "forge.action.map.door_open";
        public const int Index = 38;
        public const int InIn = 0, InDoors = 1;
        public const int OutNext = 0, OutResult = 1;
        public const int ParamOperation = 0, ParamBypassPolicy = 1;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowTargetCount = 4;
    }

    public static class ActionMapExpeditionEnd
    {
        public const string Id = "forge.action.map.expedition_end";
        public const int Index = 39;
        public const int InIn = 0, InParticipants = 1;
        public const int OutNext = 0, OutResult = 1;
        public const int ParamEnding = 0;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowTargetCount = 4;
    }

    public static class ActionMapExtractionEnable
    {
        public const string Id = "forge.action.map.extraction_enable";
        public const int Index = 40;
        public const int InIn = 0, InExtractions = 1, InEnabled = 2;
        public const int OutNext = 0, OutResult = 1;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowTargetCount = 4;
    }

    public static class ActionMapExtractionMove
    {
        public const string Id = "forge.action.map.extraction_move";
        public const int Index = 41;
        public const int InIn = 0, InExtraction = 1, InPosition = 2;
        public const int OutNext = 0, OutResult = 1;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowTargetCount = 4;
    }

    public static class ActionMapGeneratorReset
    {
        public const string Id = "forge.action.map.generator_reset";
        public const int Index = 42;
        public const int InIn = 0, InGenerators = 1;
        public const int OutNext = 0, OutResult = 1;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowTargetCount = 4;
    }

    public static class ActionMapInteractionState
    {
        public const string Id = "forge.action.map.interaction_state";
        public const int Index = 43;
        public const int InIn = 0, InTargets = 1;
        public const int OutNext = 0, OutResult = 1;
        public const int ParamOperation = 0, ParamInteraction = 1;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowTargetCount = 4;
    }

    public static class ActionMapItemRemove
    {
        public const string Id = "forge.action.map.item_remove";
        public const int Index = 44;
        public const int InIn = 0, InItems = 1;
        public const int OutNext = 0, OutResult = 1;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowTargetCount = 4;
    }

    public static class ActionMapItemSpawn
    {
        public const string Id = "forge.action.map.item_spawn";
        public const int Index = 45;
        public const int InIn = 0, InItem = 1, InPosition = 2, InRotation = 3;
        public const int OutNext = 0, OutResult = 1, OutSpawned = 2;
        public const int ParamMode = 0;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowSpawned = 4;
    }

    public static class ActionMapObjectVisibility
    {
        public const string Id = "forge.action.map.object_visibility";
        public const int Index = 46;
        public const int InIn = 0, InTargets = 1;
        public const int OutNext = 0, OutResult = 1;
        public const int ParamOperation = 0;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowTargetCount = 4;
    }

    public static class ActionMapObjectivePhase
    {
        public const string Id = "forge.action.map.objective_phase";
        public const int Index = 47;
        public const int InIn = 0, InObjectives = 1, InPhase = 2, InWaveIndex = 3, InWaveProgress = 4;
        public const int OutNext = 0, OutResult = 1;
        public const int ParamChain = 0, ParamEventBreakIndex = 1, ParamEventIndex = 2;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3;
    }

    public static class ActionMapObjectiveProgress
    {
        public const string Id = "forge.action.map.objective_progress";
        public const int Index = 48;
        public const int InIn = 0, InObjectives = 1, InSteps = 2;
        public const int OutNext = 0, OutResult = 1;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowLayer = 4, RowSteps = 5;
    }

    public static class ActionMapObjectiveState
    {
        public const string Id = "forge.action.map.objective_state";
        public const int Index = 49;
        public const int InIn = 0, InObjectives = 1, InState = 2;
        public const int OutNext = 0, OutResult = 1;
        public const int ParamChain = 0, ParamSubObjective = 1, ParamItemId = 2, ParamExtraTime = 3;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3;
    }

    public static class ActionMapObjectiveTimer
    {
        public const string Id = "forge.action.map.objective_timer";
        public const int Index = 50;
        public const int InIn = 0, InObjectives = 1, InSeconds = 2;
        public const int OutNext = 0, OutResult = 1;
        public const int ParamOperation = 0;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3;
    }

    public static class ActionMapPowerState
    {
        public const string Id = "forge.action.map.power_state";
        public const int Index = 51;
        public const int InIn = 0, InZones = 1, InEnabled = 2;
        public const int OutNext = 0, OutResult = 1;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowTargetCount = 4;
    }

    public static class ActionMapReactorVerify
    {
        public const string Id = "forge.action.map.reactor_verify";
        public const int Index = 52;
        public const int InIn = 0, InObjectives = 1;
        public const int OutNext = 0, OutResult = 1;
        public const int ParamChain = 0;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3;
    }

    public static class ActionMapScanState
    {
        public const string Id = "forge.action.map.scan_state";
        public const int Index = 53;
        public const int InIn = 0, InScan = 1;
        public const int OutNext = 0, OutResult = 1;
        public const int ParamMode = 0;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3;
    }

    public static class ActionMapSetModelPosition
    {
        public const string Id = "forge.action.map.set_model_position";
        public const int Index = 54;
        public const int InIn = 0, InModels = 1, InX = 2, InY = 3, InZ = 4, InDuration = 5;
        public const int OutNext = 0, OutResult = 1;
        public const int ParamMode = 0;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowTargetCount = 4;
    }

    public static class ActionMapSetModelRotation
    {
        public const string Id = "forge.action.map.set_model_rotation";
        public const int Index = 55;
        public const int InIn = 0, InModels = 1, InX = 2, InY = 3, InZ = 4, InDuration = 5;
        public const int OutNext = 0, OutResult = 1;
        public const int ParamMode = 0;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowTargetCount = 4;
    }

    public static class ActionMapSetModelScale
    {
        public const string Id = "forge.action.map.set_model_scale";
        public const int Index = 56;
        public const int InIn = 0, InModels = 1, InX = 2, InY = 3, InZ = 4, InDuration = 5;
        public const int OutNext = 0, OutResult = 1;
        public const int ParamMode = 0;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowTargetCount = 4;
    }

    public static class ActionMapTerminalCommand
    {
        public const string Id = "forge.action.map.terminal_command";
        public const int Index = 57;
        public const int InIn = 0, InTerminals = 1, InCommand = 2, InArguments = 3;
        public const int OutNext = 0, OutResult = 1;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowTargetCount = 4;
    }

    public static class ActionMapTerminalContent
    {
        public const string Id = "forge.action.map.terminal_content";
        public const int Index = 58;
        public const int InIn = 0, InTerminals = 1, InText = 2;
        public const int OutNext = 0, OutResult = 1;
        public const int ParamKind = 0, ParamOperation = 1, ParamSlot = 2, ParamName = 3, ParamRule = 4, ParamSound = 5;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowTargetCount = 4;
    }

    public static class ActionMapTerminalOutput
    {
        public const string Id = "forge.action.map.terminal_output";
        public const int Index = 59;
        public const int InIn = 0, InTerminals = 1, InText = 2, InTextId = 3;
        public const int OutNext = 0, OutResult = 1;
        public const int ParamSeverity = 0;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowTargetCount = 4;
    }

    public static class ActionMapTimedRoundTime
    {
        public const string Id = "forge.action.map.timed_round_time";
        public const int Index = 60;
        public const int InIn = 0, InObjectives = 1, InSeconds = 2, InMinimumSeconds = 3;
        public const int OutNext = 0, OutResult = 1;
        public const int ParamChain = 0;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3;
    }

    public static class ActionMapTriggerZoneMovement
    {
        public const string Id = "forge.action.map.trigger_zone_movement";
        public const int Index = 61;
        public const int InIn = 0, InZones = 1;
        public const int OutNext = 0, OutResult = 1;
        public const int ParamMode = 0;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3;
    }

    public static class ActionMapTriggerZoneResize
    {
        public const string Id = "forge.action.map.trigger_zone_resize";
        public const int Index = 62;
        public const int InIn = 0, InZones = 1, InSize = 2, InDuration = 3;
        public const int OutNext = 0, OutResult = 1;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3;
    }

    public static class ActionMapTriggerZoneState
    {
        public const string Id = "forge.action.map.trigger_zone_state";
        public const int Index = 63;
        public const int InIn = 0, InZones = 1;
        public const int OutNext = 0, OutResult = 1;
        public const int ParamDetect = 0, ParamShow = 1;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3;
    }

    public static class ActionMapWaveStart
    {
        public const string Id = "forge.action.map.wave_start";
        public const int Index = 64;
        public const int InIn = 0, InWave = 1;
        public const int OutNext = 0, OutResult = 1, OutWaveHandle = 2;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3;
    }

    public static class ActionMapWaveStop
    {
        public const string Id = "forge.action.map.wave_stop";
        public const int Index = 65;
        public const int InIn = 0, InWaves = 1;
        public const int OutNext = 0, OutResult = 1;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3;
    }

    public static class ActionMapWorldEventCondition
    {
        public const string Id = "forge.action.map.world_event_condition";
        public const int Index = 66;
        public const int InIn = 0, InConditionSlot = 1;
        public const int OutNext = 0, OutResult = 1;
        public const int ParamSolved = 0;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowCondition = 4, RowSolved = 5;
    }

    public static class ActionPlayerActionLock
    {
        public const string Id = "forge.action.player.action_lock";
        public const int Index = 67;
        public const int InIn = 0, InTargets = 1, InDuration = 2;
        public const int OutNext = 0, OutResult = 1, OutHandle = 2;
        public const int ParamActions = 0;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowTargetCount = 4;
    }

    public static class ActionPlayerDimension
    {
        public const string Id = "forge.action.player.dimension";
        public const int Index = 68;
        public const int InIn = 0, InPlayers = 1, InDimension = 2;
        public const int OutNext = 0, OutResult = 1;
        public const int ParamMode = 0;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowTargetCount = 4;
    }

    public static class ActionPlayerDown
    {
        public const string Id = "forge.action.player.down";
        public const int Index = 69;
        public const int InIn = 0, InTargets = 1;
        public const int OutNext = 0, OutResult = 1;
        public const int ParamRevivePolicy = 0;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowTargetCount = 4;
    }

    public static class ActionPlayerInfectionChange
    {
        public const string Id = "forge.action.player.infection_change";
        public const int Index = 70;
        public const int InIn = 0, InTargets = 1, InAmount = 2, InCap = 3;
        public const int OutNext = 0, OutResult = 1;
        public const int ParamOperation = 0, ParamEnableFx = 1;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowTargetCount = 4;
    }

    public static class ActionPlayerSetTextLanguage
    {
        public const string Id = "forge.action.player.set_text_language";
        public const int Index = 71;
        public const int InIn = 0, InRecipients = 1, InLanguage = 2;
        public const int OutNext = 0, OutResult = 1;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowLanguage = 4;
    }

    public static class ActionPlayerStaminaChange
    {
        public const string Id = "forge.action.player.stamina_change";
        public const int Index = 72;
        public const int InIn = 0, InTarget = 1, InAmount = 2, InCap = 3, InAmountInCombat = 4;
        public const int OutNext = 0, OutResult = 1;
        public const int ParamOperation = 0, ParamResetRecovery = 1, ParamResetRecoveryInCombat = 2;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowAmount = 4, RowValue = 5;
    }

    public static class ActionPlayerTeleport
    {
        public const string Id = "forge.action.player.teleport";
        public const int Index = 73;
        public const int InIn = 0, InPlayers = 1, InDestination = 2, InRotation = 3, InArea = 4, InDimension = 5;
        public const int OutNext = 0, OutResult = 1;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowTargetCount = 4;
    }

    public static class ActionPlayerVoice
    {
        public const string Id = "forge.action.player.voice";
        public const int Index = 74;
        public const int InIn = 0, InSpeaker = 1, InVoice = 2;
        public const int OutNext = 0, OutResult = 1;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3;
    }

    public static class ActionPresentationAnimationTrigger
    {
        public const string Id = "forge.action.presentation.animation_trigger";
        public const int Index = 75;
        public const int InIn = 0, InZone = 1, InFilter = 2, InEnabled = 3;
        public const int OutNext = 0, OutResult = 1;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3;
    }

    public static class ActionPresentationAudioPlay
    {
        public const string Id = "forge.action.presentation.audio_play";
        public const int Index = 76;
        public const int InIn = 0, InViewers = 1, InSound = 2, InSubtitle = 3, InFilter = 4, InPosition = 5, InFollow = 6, InClip = 7;
        public const int OutNext = 0, OutResult = 1, OutSound = 2;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowTargetCount = 4;
    }

    public static class ActionPresentationAudioStop
    {
        public const string Id = "forge.action.presentation.audio_stop";
        public const int Index = 77;
        public const int InIn = 0, InViewers = 1, InSound = 2, InFilter = 3, InInstance = 4;
        public const int OutNext = 0, OutResult = 1;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3;
    }

    public static class ActionPresentationCameraShake
    {
        public const string Id = "forge.action.presentation.camera_shake";
        public const int Index = 78;
        public const int InIn = 0, InViewers = 1, InCenter = 2;
        public const int OutNext = 0, OutResult = 1;
        public const int ParamAmplitude = 0, ParamFrequency = 1, ParamDuration = 2, ParamInnerRadius = 3, ParamRadius = 4, ParamDirection = 5;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowAmplitude = 4, RowTargetCount = 5;
    }

    public static class ActionPresentationDimensionEnvironment
    {
        public const string Id = "forge.action.presentation.dimension_environment";
        public const int Index = 79;
        public const int InIn = 0, InViewers = 1, InDimension = 2, InIsOutside = 3, InLightAzimuth = 4, InLightElevation = 5, InLightIntensity = 6, InAmbientIntensity = 7, InReflectionsIntensity = 8, InGodrayRange = 9, InGodrayExponent = 10, InAtmosphere = 11, InAtmosphereDensity = 12, InExposure = 13, InAerialScale = 14, InMieScattering = 15, InMieG = 16, InMultipleScattering = 17, InClouds = 18, InCloudsCoverage = 19, InCloudsDensity = 20, InCloudsSharpness = 21, InCloudsShadowOpacity = 22, InCloudsTimescale = 23, InCloudsCrawling = 24, InCloudsFade = 25, InSandstorm = 26, InSandstormEdgeA = 27, InSandstormEdgeB = 28, InSandstormMinFog = 29;
        public const int OutNext = 0, OutResult = 1;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowTargetCount = 4;
    }

    public static class ActionPresentationEffectPlay
    {
        public const string Id = "forge.action.presentation.effect_play";
        public const int Index = 80;
        public const int InIn = 0, InViewers = 1, InPosition = 2, InDirection = 3, InEnd = 4, InSize = 5;
        public const int OutNext = 0, OutResult = 1;
        public const int ParamPreset = 0;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3;
    }

    public static class ActionPresentationFog
    {
        public const string Id = "forge.action.presentation.fog";
        public const int Index = 81;
        public const int InIn = 0, InZone = 1, InFog = 2, InTransition = 3;
        public const int OutNext = 0, OutResult = 1;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3;
    }

    public static class ActionPresentationFogCycle
    {
        public const string Id = "forge.action.presentation.fog_cycle";
        public const int Index = 82;
        public const int InIn = 0, InZone = 1, InFog = 2, InTransition = 3, InStateDuration = 4, InStartDelay = 5, InSound = 6;
        public const int OutNext = 0, OutResult = 1;
        public const int ParamMode = 0, ParamSlot = 1, ParamStates = 2;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3;
    }

    public static class ActionPresentationFogRepeller
    {
        public const string Id = "forge.action.presentation.fog_repeller";
        public const int Index = 83;
        public const int InIn = 0, InRepellers = 1, InEnabled = 2;
        public const int OutNext = 0, OutResult = 1;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3;
    }

    public static class ActionPresentationHudMarker
    {
        public const string Id = "forge.action.presentation.hud_marker";
        public const int Index = 84;
        public const int InIn = 0, InZone = 1, InFilter = 2, InEnabled = 3, InStyle = 4, InText = 5, InPosition = 6, InOffset = 7, InViewers = 8, InDuration = 9;
        public const int OutNext = 0, OutResult = 1;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3;
    }

    public static class ActionPresentationHudMessage
    {
        public const string Id = "forge.action.presentation.hud_message";
        public const int Index = 85;
        public const int InIn = 0, InViewers = 1, InText = 2, InTextId = 3;
        public const int OutNext = 0, OutResult = 1;
        public const int ParamColor = 0, ParamSize = 1;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowTargetCount = 4;
    }

    public static class ActionPresentationHudValue
    {
        public const string Id = "forge.action.presentation.hud_value";
        public const int Index = 86;
        public const int InIn = 0, InViewers = 1, InValue = 2, InMaximum = 3, InLabel = 4, InVisible = 5, InText = 6;
        public const int OutNext = 0, OutResult = 1;
        public const int ParamPlacement = 0, ParamForm = 1, ParamAudience = 2, ParamColor = 3, ParamElement = 4, ParamAnchor = 5, ParamX = 6, ParamY = 7, ParamWidth = 8, ParamHeight = 9, ParamTextPx = 10, ParamLowColor = 11, ParamLowBelow = 12, ParamRate = 13;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3;
    }

    public static class ActionPresentationInteractionText
    {
        public const string Id = "forge.action.presentation.interaction_text";
        public const int Index = 87;
        public const int InIn = 0, InTargets = 1, InText = 2;
        public const int OutNext = 0, OutResult = 1;
        public const int ParamMode = 0, ParamStyle = 1, ParamRefreshInterval = 2;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowText = 4, RowTargetCount = 5;
    }

    public static class ActionPresentationLightColor
    {
        public const string Id = "forge.action.presentation.light_color";
        public const int Index = 88;
        public const int InIn = 0, InZones = 1, InColor = 2, InBrightness = 3, InTransition = 4;
        public const int OutNext = 0, OutResult = 1;
        public const int ParamScope = 0, ParamCategory = 1;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3;
    }

    public static class ActionPresentationLighting
    {
        public const string Id = "forge.action.presentation.lighting";
        public const int Index = 89;
        public const int InIn = 0, InZones = 1, InTransition = 2, InPosition = 3, InCount = 4;
        public const int OutNext = 0, OutResult = 1;
        public const int ParamScope = 0, ParamMode = 1;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3;
    }

    public static class ActionPresentationModelText
    {
        public const string Id = "forge.action.presentation.model_text";
        public const int Index = 90;
        public const int InIn = 0, InModel = 1, InRecipients = 2, InLanguage = 3, InText = 4;
        public const int OutNext = 0, OutResult = 1;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3;
    }

    public static class ActionPresentationObjectiveList
    {
        public const string Id = "forge.action.presentation.objective_list";
        public const int Index = 91;
        public const int InIn = 0, InObjectives = 1, InHeader = 2, InBody = 3, InHeaderId = 4, InBodyId = 5, InPriority = 6, InLayerIndependent = 7, InVisible = 8;
        public const int OutNext = 0, OutResult = 1;
        public const int ParamEntry = 0;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowLayer = 4, RowHeader = 5, RowBody = 6, RowEntry = 7, RowPriority = 8, RowLayerIndependent = 9;
    }

    public static class ActionPresentationObjectiveMain
    {
        public const string Id = "forge.action.presentation.objective_main";
        public const int Index = 92;
        public const int InIn = 0, InObjectives = 1, InText = 2, InTextId = 3;
        public const int OutNext = 0, OutResult = 1;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowLayer = 4, RowText = 5;
    }

    public static class ActionPresentationPointLight
    {
        public const string Id = "forge.action.presentation.point_light";
        public const int Index = 93;
        public const int InIn = 0, InViewers = 1, InPosition = 2, InColor = 3, InIntensity = 4, InRange = 5, InDuration = 6;
        public const int OutNext = 0, OutResult = 1;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3;
    }

    public static class ActionPresentationScreenLiquid
    {
        public const string Id = "forge.action.presentation.screen_liquid";
        public const int Index = 94;
        public const int InIn = 0, InViewers = 1;
        public const int OutNext = 0, OutResult = 1;
        public const int ParamPreset = 0;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowPreset = 4, RowTargetCount = 5;
    }

    public static class ActionPresentationSuccessScreen
    {
        public const string Id = "forge.action.presentation.success_screen";
        public const int Index = 95;
        public const int InIn = 0, InViewers = 1, InTitle = 2, InMusic = 3, InTitleId = 4;
        public const int OutNext = 0, OutResult = 1;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowTargetCount = 4;
    }

    public static class ActionPresentationTextStyle
    {
        public const string Id = "forge.action.presentation.text_style";
        public const int Index = 96;
        public const int InIn = 0, InTarget = 1, InViewers = 2, InText = 3, InColor = 4, InBackgroundColor = 5, InBackgroundOpacity = 6;
        public const int OutNext = 0, OutResult = 1;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3;
    }

    public static class ActionPresentationWorldLabel
    {
        public const string Id = "forge.action.presentation.world_label";
        public const int Index = 97;
        public const int InIn = 0, InTarget = 1, InViewers = 2, InEnabled = 3, InStyle = 4, InText = 5, InPosition = 6, InOffset = 7, InTextResource = 8, InSize = 9, InColor = 10, InRotation = 11, InBackgroundColor = 12, InBackgroundOpacity = 13, InBackgroundPadding = 14;
        public const int OutNext = 0, OutResult = 1;
        public const int ParamFacing = 0;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3;
    }

    public static class ActionSessionCheckpointSave
    {
        public const string Id = "forge.action.session.checkpoint_save";
        public const int Index = 98;
        public const int InIn = 0, InParticipants = 1, InAnchor = 2;
        public const int OutNext = 0, OutResult = 1;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowTargetCount = 4;
    }

    public static class ActionSessionFailRule
    {
        public const string Id = "forge.action.session.fail_rule";
        public const int Index = 99;
        public const int InIn = 0, InSubject = 1, InEnabled = 2;
        public const int OutNext = 0, OutResult = 1;
        public const int ParamPolicy = 0;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowTargetCount = 4;
    }

    public static class ActionWeaponAmmoAdd
    {
        public const string Id = "forge.action.weapon.ammo_add";
        public const int Index = 100;
        public const int InIn = 0, InPlayer = 1, InAmount = 2;
        public const int OutNext = 0, OutResult = 1;
        public const int ParamAmmoType = 0, ParamOverflowPolicy = 1, ParamUnit = 2;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowAmount = 4;
    }

    public static class ActionWeaponAutoFire
    {
        public const string Id = "forge.action.weapon.auto_fire";
        public const int Index = 101;
        public const int InIn = 0, InEquipment = 1;
        public const int OutNext = 0, OutResult = 1;
        public const int ParamRequiredState = 0;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3;
    }

    public static class ActionWeaponClipSet
    {
        public const string Id = "forge.action.weapon.clip_set";
        public const int Index = 102;
        public const int InIn = 0, InEquipment = 1, InAmount = 2;
        public const int OutNext = 0, OutResult = 1;
        public const int ParamClipPolicy = 0, ParamOverflowPolicy = 1, ParamSourcePool = 2;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowClip = 4;
    }

    public static class ActionWeaponDebugSwitch
    {
        public const string Id = "forge.action.weapon.debug_switch";
        public const int Index = 103;
        public const int InIn = 0, InSubject = 1, InEnabled = 2;
        public const int OutNext = 0, OutResult = 1;
        public const int ParamSwitch = 0;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3;
    }

    public static class ActionWeaponFireRate
    {
        public const string Id = "forge.action.weapon.fire_rate";
        public const int Index = 104;
        public const int InIn = 0, InEquipment = 1, InRate = 2, InDuration = 3, InCap = 4;
        public const int OutNext = 0, OutResult = 1, OutModifier = 2;
        public const int ParamOperation = 0;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowRate = 4;
    }

    public static class ActionWeaponProperty
    {
        public const string Id = "forge.action.weapon.property";
        public const int Index = 105;
        public const int InIn = 0, InEquipment = 1, InValue = 2;
        public const int OutNext = 0, OutResult = 1, OutProperty = 2;
        public const int ParamField = 0, ParamOperation = 1;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowField = 4, RowValue = 5;
    }

    public static class ActionWeaponPropertyProfile
    {
        public const string Id = "forge.action.weapon.property_profile";
        public const int Index = 106;
        public const int InIn = 0, InEquipment = 1, InDuration = 2;
        public const int OutNext = 0, OutResult = 1, OutProfileHandle = 2;
        public const int ParamProfile = 0, ParamEndBurst = 1, ParamEndCharge = 2, ParamEndFiring = 3;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3;
    }

    public static class ActionWeaponRecoil
    {
        public const string Id = "forge.action.weapon.recoil";
        public const int Index = 107;
        public const int InIn = 0, InEquipment = 1, InHorizontal = 2, InVertical = 3, InRecovery = 4, InCameraKick = 5, InCap = 6;
        public const int OutNext = 0, OutResult = 1;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowHorizontal = 4;
    }

    public static class ActionWeaponReload
    {
        public const string Id = "forge.action.weapon.reload";
        public const int Index = 108;
        public const int InIn = 0, InEquipment = 1, InSpeedMultiplier = 2, InCap = 3;
        public const int OutNext = 0, OutResult = 1;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowClip = 4;
    }

    public static class ActionWeaponShotRule
    {
        public const string Id = "forge.action.weapon.shot_rule";
        public const int Index = 109;
        public const int InIn = 0, InEquipment = 1, InAimAt = 2, InDuration = 3;
        public const int OutNext = 0, OutResult = 1;
        public const int ParamWalls = 0, ParamAimPart = 1, ParamSuppress = 2;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3;
    }

    public static class ActionWeaponSpread
    {
        public const string Id = "forge.action.weapon.spread";
        public const int Index = 110;
        public const int InIn = 0, InEquipment = 1, InCone = 2, InMovementScale = 3, InAimScale = 4, InSpreadMultiplier = 5, InCap = 6;
        public const int OutNext = 0, OutResult = 1;
        public const int RowTarget = 0, RowStatus = 1, RowCommitted = 2, RowCode = 3, RowCone = 4;
    }

    public static class ConditionListContains
    {
        public const string Id = "forge.condition.list.contains";
        public const int Index = 111;
        public const int InItems = 0, InItem = 1;
        public const int OutValue = 0;
    }

    public static class ConditionListIsEmpty
    {
        public const string Id = "forge.condition.list.is_empty";
        public const int Index = 112;
        public const int InItems = 0;
        public const int OutValue = 0;
    }

    public static class ConditionPredicateAll
    {
        public const string Id = "forge.condition.predicate.all";
        public const int Index = 113;
        public const int InA = 0, InB = 1;
        public const int OutValue = 0;
        public const int ParamInputCount = 0, ParamOperation = 1;
    }

    public static class ConditionPredicateCompare
    {
        public const string Id = "forge.condition.predicate.compare";
        public const int Index = 114;
        public const int InLeft = 0, InRight = 1, InOperator = 2, InTolerance = 3;
        public const int OutValue = 0;
        public const int ParamValueType = 0, ParamEnumSet = 1;
    }

    public static class ConditionPredicatePower
    {
        public const string Id = "forge.condition.predicate.power";
        public const int Index = 115;
        public const int InGenerator = 0;
        public const int OutValue = 0, OutConnected = 1, OutTotal = 2;
    }

    public static class ConditionPredicateScan
    {
        public const string Id = "forge.condition.predicate.scan";
        public const int Index = 116;
        public const int InScan = 0;
        public const int OutValue = 0, OutState = 1, OutProgress = 2, OutCount = 3;
        public const int ParamState = 0;
    }

    public static class ControlFlowBranch
    {
        public const string Id = "forge.control.flow.branch";
        public const int Index = 117;
        public const int InIn = 0, InCondition = 1;
        public const int OutThen = 0, OutOtherwise = 1;
    }

    public static class ControlFlowCancel
    {
        public const string Id = "forge.control.flow.cancel";
        public const int Index = 118;
        public const int InIn = 0, InTask = 1;
        public const int OutNext = 0, OutCancelled = 1;
    }

    public static class ControlFlowDelay
    {
        public const string Id = "forge.control.flow.delay";
        public const int Index = 119;
        public const int InIn = 0, InDuration = 1;
        public const int OutNext = 0, OutTimer = 1;
    }

    public static class ControlFlowEnumSwitch
    {
        public const string Id = "forge.control.flow.enum_switch";
        public const int Index = 120;
        public const int InIn = 0, InValue = 1;
        public const int OutCase1 = 0, OutCase2 = 1, OutOtherwise = 2;
        public const int ParamEnumSet = 0, ParamCaseCount = 1;
    }

    public static class ControlFlowForEach
    {
        public const string Id = "forge.control.flow.for_each";
        public const int Index = 121;
        public const int InIn = 0, InCandidates = 1, InPositions = 2, InBudget = 3;
        public const int OutNext = 0, OutBody = 1, OutItem = 2, OutPosition = 3, OutIndex = 4;
        public const int ParamShortfall = 0;
    }

    public static class ControlFlowGroup
    {
        public const string Id = "forge.control.flow.group";
        public const int Index = 122;
        public const int InIn = 0, InTimeLimit = 1, InAttempts = 2, InRetryDelay = 3, InMaxActive = 4;
        public const int OutBody = 0, OutDone = 1, OutFailed = 2, OutTimedOut = 3, OutFull = 4, OutGroup = 5, OutAttempt = 6;
    }

    public static class ControlFlowOnce
    {
        public const string Id = "forge.control.flow.once";
        public const int Index = 123;
        public const int InIn = 0;
        public const int OutFirst = 0, OutLater = 1;
    }

    public static class ControlFlowPresent
    {
        public const string Id = "forge.control.flow.present";
        public const int Index = 124;
        public const int InIn = 0, InValue = 1;
        public const int OutPresent = 0, OutMissing = 1, OutValue = 2;
        public const int ParamValueType = 0, ParamEnumSet = 1;
    }

    public static class ControlFlowRamp
    {
        public const string Id = "forge.control.flow.ramp";
        public const int Index = 125;
        public const int InIn = 0, InFrom = 1, InTo = 2, InDuration = 3, InExponent = 4, InReleaseDuration = 5, InReleaseDelay = 6;
        public const int OutNext = 0, OutValue = 1, OutHandle = 2;
        public const int ParamMode = 0;
    }

    public static class ControlFlowRepeat
    {
        public const string Id = "forge.control.flow.repeat";
        public const int Index = 126;
        public const int InIn = 0, InInterval = 1, InCount = 2;
        public const int OutNext = 0, OutBody = 1, OutIndex = 2, OutTimer = 3;
        public const int ParamFirstPulse = 0;
    }

    public static class ControlFlowRestart
    {
        public const string Id = "forge.control.flow.restart";
        public const int Index = 127;
        public const int InIn = 0, InTask = 1;
        public const int OutNext = 0, OutRestarted = 1;
    }

    public static class ControlFlowSequence
    {
        public const string Id = "forge.control.flow.sequence";
        public const int Index = 128;
        public const int InIn = 0;
        public const int OutStep1 = 0, OutStep2 = 1;
        public const int ParamStepCount = 0;
    }

    public static class ControlFlowWaitEvent
    {
        public const string Id = "forge.control.flow.wait_event";
        public const int Index = 129;
        public const int InIn = 0;
        public const int OutReceived = 0, OutTimeout = 1, OutMessage = 2, OutPayload = 3;
        public const int ParamTarget = 0, ParamMessage = 1, ParamTimeout = 2;
    }

    public static class ControlLogRecord
    {
        public const string Id = "forge.control.log.record";
        public const int Index = 130;
        public const int InIn = 0;
        public const int OutNext = 0;
        public const int ParamRoom = 0, ParamItem = 1, ParamResult = 2;
    }

    public static class ControlMessageEmit
    {
        public const string Id = "forge.control.message.emit";
        public const int Index = 131;
        public const int InIn = 0, InValue = 1;
        public const int OutNext = 0;
        public const int ParamMessage = 0;
    }

    public static class ModifierListCount
    {
        public const string Id = "forge.modifier.list.count";
        public const int Index = 132;
        public const int InItems = 0;
        public const int OutValue = 0;
    }

    public static class ModifierListElementAt
    {
        public const string Id = "forge.modifier.list.element_at";
        public const int Index = 133;
        public const int InItems = 0, InIndex = 1;
        public const int OutValue = 0;
        public const int ParamValueType = 0, ParamClamp = 1;
    }

    public static class ModifierTextFragment
    {
        public const string Id = "forge.modifier.text.fragment";
        public const int Index = 134;
        public const int InTemplate = 0, InValue = 1;
        public const int OutValue = 0;
        public const int ParamFragment = 0;
    }

    public static class ModifierValueAdd
    {
        public const string Id = "forge.modifier.value.add";
        public const int Index = 135;
        public const int InA = 0, InB = 1;
        public const int OutValue = 0;
        public const int ParamInputCount = 0, ParamOperation = 1, ParamZeroPolicy = 2, ParamMode = 3;
    }

    public static class ModifierValueClamp
    {
        public const string Id = "forge.modifier.value.clamp";
        public const int Index = 136;
        public const int InValue = 0, InMinimum = 1, InMaximum = 2;
        public const int OutValue = 0;
    }

    public static class ModifierValueConstant
    {
        public const string Id = "forge.modifier.value.constant";
        public const int Index = 137;
        public const int OutValue = 0;
        public const int ParamValue = 0;
    }

    public static class ModifierValueDirection
    {
        public const string Id = "forge.modifier.value.direction";
        public const int Index = 138;
        public const int InFrom = 0, InTo = 1;
        public const int OutValue = 0;
    }

    public static class ModifierValueDistance
    {
        public const string Id = "forge.modifier.value.distance";
        public const int Index = 139;
        public const int InFrom = 0, InTo = 1;
        public const int OutValue = 0;
    }

    public static class ModifierValueMapRange
    {
        public const string Id = "forge.modifier.value.map_range";
        public const int Index = 140;
        public const int InValue = 0, InInputMin = 1, InInputMax = 2, InInputFloor = 3, InInputCeiling = 4, InOutputMin = 5, InOutputMax = 6, InExponent = 7, InFlip = 8;
        public const int OutValue = 0;
        public const int ParamInputUnit = 0, ParamBounds = 1;
    }

    public static class ModifierValueRandomRange
    {
        public const string Id = "forge.modifier.value.random_range";
        public const int Index = 141;
        public const int InMinimum = 0, InMaximum = 1, InSeed = 2;
        public const int OutValue = 0;
    }

    public static class ModifierValueText
    {
        public const string Id = "forge.modifier.value.text";
        public const int Index = 142;
        public const int InTemplate = 0, InValue1 = 1, InValue2 = 2, InValue3 = 3, InValue4 = 4, InValue5 = 5, InValue6 = 6, InValue7 = 7, InValue8 = 8;
        public const int OutValue = 0;
        public const int ParamType1 = 0, ParamSet1 = 1, ParamType2 = 2, ParamSet2 = 3, ParamType3 = 4, ParamSet3 = 5, ParamType4 = 6, ParamSet4 = 7, ParamType5 = 8, ParamSet5 = 9, ParamType6 = 10, ParamSet6 = 11, ParamType7 = 12, ParamSet7 = 13, ParamType8 = 14, ParamSet8 = 15;
    }

    public static class QueryCombatHitContext
    {
        public const string Id = "forge.query.combat.hit_context";
        public const int Index = 143;
        public const int InSource = 0, InTarget = 1, InHit = 2;
        public const int OutBackstabRatio = 0, OutAngle = 1, OutDistance = 2, OutThroughWall = 3, OutFalloff = 4, OutPosition = 5, OutAnchoredPosition = 6;
    }

    public static class QueryEffectActive
    {
        public const string Id = "forge.query.effect.active";
        public const int Index = 144;
        public const int InEffect = 0;
        public const int OutActive = 0;
    }

    public static class QueryEnemyGroup
    {
        public const string Id = "forge.query.enemy.group";
        public const int Index = 145;
        public const int InEnemy = 0;
        public const int OutState = 0, OutGroupType = 1, OutPatrolFrustration = 2;
    }

    public static class QueryEnemyInCombat
    {
        public const string Id = "forge.query.enemy.in_combat";
        public const int Index = 146;
        public const int InEnemy = 0;
        public const int OutValue = 0;
    }

    public static class QueryEnemyLimb
    {
        public const string Id = "forge.query.enemy.limb";
        public const int Index = 147;
        public const int InEnemy = 0, InLimbId = 1;
        public const int OutLimbType = 0, OutWeakspotMultiplier = 1, OutArmorMultiplier = 2;
    }

    public static class QueryEnemyPhase
    {
        public const string Id = "forge.query.enemy.phase";
        public const int Index = 148;
        public const int InEnemy = 0;
        public const int OutPhase = 0;
    }

    public static class QueryEnemySleeping
    {
        public const string Id = "forge.query.enemy.sleeping";
        public const int Index = 149;
        public const int InEnemy = 0;
        public const int OutValue = 0;
    }

    public static class QueryEnemyStationary
    {
        public const string Id = "forge.query.enemy.stationary";
        public const int Index = 150;
        public const int InEnemy = 0;
        public const int OutValue = 0;
    }

    public static class QueryEnemyTagged
    {
        public const string Id = "forge.query.enemy.tagged";
        public const int Index = 151;
        public const int InEnemy = 0;
        public const int OutValue = 0, OutRemaining = 1;
    }

    public static class QueryEnemyType
    {
        public const string Id = "forge.query.enemy.type";
        public const int Index = 152;
        public const int InEnemy = 0;
        public const int OutValue = 0, OutSpawnOrigin = 1;
    }

    public static class QueryEnemyTypeIn
    {
        public const string Id = "forge.query.enemy.type_in";
        public const int Index = 153;
        public const int InEnemy = 0, InTypes = 1;
        public const int OutValue = 0;
    }

    public static class QueryEnemyWakeLocked
    {
        public const string Id = "forge.query.enemy.wake_locked";
        public const int Index = 154;
        public const int InEnemy = 0;
        public const int OutValue = 0;
    }

    public static class QueryEntityDimension
    {
        public const string Id = "forge.query.entity.dimension";
        public const int Index = 155;
        public const int InEntity = 0;
        public const int OutDimension = 0;
    }

    public static class QueryEntityEyePosition
    {
        public const string Id = "forge.query.entity.eye_position";
        public const int Index = 156;
        public const int InEntity = 0;
        public const int OutPosition = 0;
    }

    public static class QueryEntityHealth
    {
        public const string Id = "forge.query.entity.health";
        public const int Index = 157;
        public const int InEntity = 0;
        public const int OutValue = 0, OutMaximum = 1, OutFraction = 2;
    }

    public static class QueryEntityKind
    {
        public const string Id = "forge.query.entity.kind";
        public const int Index = 158;
        public const int InEntity = 0;
        public const int OutKind = 0;
    }

    public static class QueryEntityLifeState
    {
        public const string Id = "forge.query.entity.life_state";
        public const int Index = 159;
        public const int InEntity = 0;
        public const int OutState = 0;
    }

    public static class QueryEntityOwner
    {
        public const string Id = "forge.query.entity.owner";
        public const int Index = 160;
        public const int InEntity = 0;
        public const int OutOwner = 0;
    }

    public static class QueryEntityPosition
    {
        public const string Id = "forge.query.entity.position";
        public const int Index = 161;
        public const int InEntity = 0;
        public const int OutPosition = 0;
    }

    public static class QueryEntityZone
    {
        public const string Id = "forge.query.entity.zone";
        public const int Index = 162;
        public const int InEntity = 0;
        public const int OutZone = 0;
    }

    public static class QueryEnvironmentFogAt
    {
        public const string Id = "forge.query.environment.fog_at";
        public const int Index = 163;
        public const int InPosition = 0, InDimension = 1;
        public const int OutInFog = 0, OutFog = 1;
    }

    public static class QueryEnvironmentState
    {
        public const string Id = "forge.query.environment.state";
        public const int Index = 164;
        public const int InZone = 0;
        public const int OutFog = 0, OutLight = 1, OutHeight = 2, OutCount = 3;
    }

    public static class QueryEquipmentAmmo
    {
        public const string Id = "forge.query.equipment.ammo";
        public const int Index = 165;
        public const int InEquipment = 0;
        public const int OutClip = 0, OutClipMax = 1, OutReserve = 2;
    }

    public static class QueryMapAlarmState
    {
        public const string Id = "forge.query.map.alarm_state";
        public const int Index = 166;
        public const int InAlarm = 0;
        public const int OutActive = 0;
    }

    public static class QueryMapDoorState
    {
        public const string Id = "forge.query.map.door_state";
        public const int Index = 167;
        public const int InDoor = 0;
        public const int OutState = 0, OutDetail = 1, OutLocked = 2, OutKey = 3, OutPuzzle = 4, OutGlued = 5, OutStuck = 6, OutIsBloody = 7;
    }

    public static class QueryMapExtraction
    {
        public const string Id = "forge.query.map.extraction";
        public const int Index = 168;
        public const int InExtraction = 0;
        public const int OutEnabled = 0;
    }

    public static class QueryMapFogRepeller
    {
        public const string Id = "forge.query.map.fog_repeller";
        public const int Index = 169;
        public const int InRepeller = 0;
        public const int OutEnabled = 0;
    }

    public static class QueryMapInteractionState
    {
        public const string Id = "forge.query.map.interaction_state";
        public const int Index = 170;
        public const int InTarget = 0;
        public const int OutEnabled = 0;
        public const int ParamInteraction = 0;
    }

    public static class QueryMapItemType
    {
        public const string Id = "forge.query.map.item_type";
        public const int Index = 171;
        public const int InItem = 0;
        public const int OutKind = 0, OutItemId = 1;
    }

    public static class QueryMapTerminalContent
    {
        public const string Id = "forge.query.map.terminal_content";
        public const int Index = 172;
        public const int InTerminal = 0, InText = 1;
        public const int OutPresent = 0, OutVisible = 1;
        public const int ParamKind = 0;
    }

    public static class QueryMapTriggerZoneMembers
    {
        public const string Id = "forge.query.map.trigger_zone_members";
        public const int Index = 173;
        public const int InZone = 0;
        public const int OutTargets = 0;
    }

    public static class QueryMapWaveState
    {
        public const string Id = "forge.query.map.wave_state";
        public const int Index = 174;
        public const int InWave = 0;
        public const int OutActive = 0;
    }

    public static class QueryMapWorldEventCondition
    {
        public const string Id = "forge.query.map.world_event_condition";
        public const int Index = 175;
        public const int InConditionSlot = 0;
        public const int OutSolved = 0;
    }

    public static class QueryObjectiveState
    {
        public const string Id = "forge.query.objective.state";
        public const int Index = 176;
        public const int InObjective = 0, InTerminal = 1;
        public const int OutKind = 0, OutTimed = 1, OutPhase = 2, OutSubPhase = 3, OutChainIndex = 4, OutStartTime = 5, OutSolveOnDeath = 6, OutExitWaveTriggered = 7, OutItemsSolved = 8, OutRequiredItems = 9, OutRemaining = 10, OutProgress = 11, OutRound = 12, OutConnectedTerminal = 13;
    }

    public static class QueryPlayerAim
    {
        public const string Id = "forge.query.player.aim";
        public const int Index = 177;
        public const int InPlayer = 0;
        public const int OutOrigin = 0, OutDirection = 1;
    }

    public static class QueryPlayerBackpackSlot
    {
        public const string Id = "forge.query.player.backpack_slot";
        public const int Index = 178;
        public const int InPlayer = 0, InSlot = 1;
        public const int OutOccupied = 0, OutItemId = 1, OutStatus = 2, OutLoaded = 3, OutGearId = 4;
    }

    public static class QueryPlayerCarriedItem
    {
        public const string Id = "forge.query.player.carried_item";
        public const int Index = 179;
        public const int InPlayer = 0;
        public const int OutItem = 0;
    }

    public static class QueryPlayerInfection
    {
        public const string Id = "forge.query.player.infection";
        public const int Index = 180;
        public const int InPlayer = 0;
        public const int OutValue = 0;
    }

    public static class QueryPlayerItemCount
    {
        public const string Id = "forge.query.player.item_count";
        public const int Index = 181;
        public const int InHolder = 0, InItem = 1;
        public const int OutCount = 0;
    }

    public static class QueryPlayerMovementState
    {
        public const string Id = "forge.query.player.movement_state";
        public const int Index = 182;
        public const int InPlayer = 0;
        public const int OutState = 0, OutSince = 1;
    }

    public static class QueryPlayerStamina
    {
        public const string Id = "forge.query.player.stamina";
        public const int Index = 183;
        public const int InPlayer = 0;
        public const int OutValue = 0, OutMaximum = 1, OutFraction = 2;
    }

    public static class QueryPlayerTextLanguage
    {
        public const string Id = "forge.query.player.text_language";
        public const int Index = 184;
        public const int InPlayer = 0;
        public const int OutLanguage = 0;
    }

    public static class QueryPlayerTool
    {
        public const string Id = "forge.query.player.tool";
        public const int Index = 185;
        public const int InPlayer = 0;
        public const int OutItem = 0, OutAmmo = 1, OutAmmoMax = 2, OutCount = 3, OutStacks = 4;
    }

    public static class QueryPlayerWieldedGear
    {
        public const string Id = "forge.query.player.wielded_gear";
        public const int Index = 186;
        public const int InPlayer = 0;
        public const int OutEquipment = 0, OutSlot = 1;
    }

    public static class QueryProjectileState
    {
        public const string Id = "forge.query.projectile.state";
        public const int Index = 187;
        public const int InProjectile = 0;
        public const int OutPosition = 0, OutDirection = 1, OutAlive = 2;
    }

    public static class QueryResultRead
    {
        public const string Id = "forge.query.result.read";
        public const int Index = 188;
        public const int InResult = 0, InRowIndex = 1;
        public const int OutCount = 0, OutStatus = 1, OutCommitted = 2, OutCode = 3;
        public const int ParamMode = 0;
    }

    public static class QuerySpaceForwardPositions
    {
        public const string Id = "forge.query.space.forward_positions";
        public const int Index = 189;
        public const int InDimension = 0, InOrigin = 1, InDirection = 2, InNear = 3, InFar = 4, InWidth = 5, InAngle = 6, InCount = 7, InAttempts = 8, InSeed = 9;
        public const int OutPositions = 0, OutActualCount = 1, OutExhausted = 2;
        public const int ParamShape = 0;
    }

    public static class QuerySpaceLineOfSight
    {
        public const string Id = "forge.query.space.line_of_sight";
        public const int Index = 190;
        public const int InFrom = 0, InTo = 1;
        public const int OutVisible = 0;
        public const int ParamBlockers = 0;
    }

    public static class QuerySpacePointInArea
    {
        public const string Id = "forge.query.space.point_in_area";
        public const int Index = 191;
        public const int InField = 0, InPosition = 1;
        public const int OutInside = 0;
    }

    public static class QueryWeaponGate
    {
        public const string Id = "forge.query.weapon.gate";
        public const int Index = 192;
        public const int InEquipment = 0;
        public const int OutValue = 0;
        public const int ParamGate = 0;
    }

    public static class QueryWeaponProfile
    {
        public const string Id = "forge.query.weapon.profile";
        public const int Index = 193;
        public const int InEquipment = 0;
        public const int OutSpreadCone = 0, OutSpreadMovementScale = 1, OutSpreadAimScale = 2, OutRecoilHorizontal = 3, OutRecoilVertical = 4, OutRecoilRecovery = 5, OutRecoilCameraKick = 6;
    }

    public static class SelectorTargetArea
    {
        public const string Id = "forge.selector.target.area";
        public const int Index = 194;
        public const int InField = 0, InCandidates = 1, InCenter = 2;
        public const int OutTargets = 0;
        public const int ParamEmpty = 0, ParamUnloaded = 1;
    }

    public static class SelectorTargetChain
    {
        public const string Id = "forge.selector.target.chain";
        public const int Index = 195;
        public const int InOrigin = 0, InCandidates = 1, InHops = 2, InRadius = 3;
        public const int OutTargets = 0;
        public const int ParamEmpty = 0;
    }

    public static class SelectorTargetDistinct
    {
        public const string Id = "forge.selector.target.distinct";
        public const int Index = 196;
        public const int InCandidates = 0;
        public const int OutTargets = 0;
        public const int ParamEmpty = 0;
    }

    public static class SelectorTargetEnemies
    {
        public const string Id = "forge.selector.target.enemies";
        public const int Index = 197;
        public const int InZone = 0, InCenter = 1, InRadius = 2;
        public const int OutTargets = 0;
    }

    public static class SelectorTargetEventTarget
    {
        public const string Id = "forge.selector.target.event_target";
        public const int Index = 198;
        public const int OutTarget = 0;
    }

    public static class SelectorTargetFilter
    {
        public const string Id = "forge.selector.target.filter";
        public const int Index = 199;
        public const int InAnchor = 0, InCandidates = 1, InPlayerSlot = 2;
        public const int OutTargets = 0;
        public const int ParamKind = 0, ParamRelation = 1, ParamState = 2, ParamDimension = 3, ParamDamageableDoors = 4, ParamIncludeSelf = 5, ParamEmpty = 6, ParamIncludeBots = 7, ParamSlotOverflow = 8;
    }

    public static class SelectorTargetInstigator
    {
        public const string Id = "forge.selector.target.instigator";
        public const int Index = 200;
        public const int OutTarget = 0;
    }

    public static class SelectorTargetLimit
    {
        public const string Id = "forge.selector.target.limit";
        public const int Index = 201;
        public const int InCandidates = 0, InMaxTargets = 1;
        public const int OutTargets = 0;
        public const int ParamEmpty = 0;
    }

    public static class SelectorTargetMapObject
    {
        public const string Id = "forge.selector.target.map_object";
        public const int Index = 202;
        public const int OutTarget = 0;
        public const int ParamAddress = 0;
    }

    public static class SelectorTargetNearest
    {
        public const string Id = "forge.selector.target.nearest";
        public const int Index = 203;
        public const int InAnchor = 0, InCandidates = 1, InMaxTargets = 2;
        public const int OutTargets = 0;
        public const int ParamEmpty = 0, ParamDirection = 1;
    }

    public static class SelectorTargetObjectGroup
    {
        public const string Id = "forge.selector.target.object_group";
        public const int Index = 204;
        public const int OutTargets = 0;
        public const int ParamGroup = 0;
    }

    public static class SelectorTargetOwner
    {
        public const string Id = "forge.selector.target.owner";
        public const int Index = 205;
        public const int OutTarget = 0;
    }

    public static class SelectorTargetPartition
    {
        public const string Id = "forge.selector.target.partition";
        public const int Index = 206;
        public const int InCandidates = 0, InKey = 1;
        public const int OutMatched = 0, OutRest = 1;
        public const int ParamField = 0, ParamEmpty = 1;
    }

    public static class SelectorTargetPlayers
    {
        public const string Id = "forge.selector.target.players";
        public const int Index = 207;
        public const int OutTargets = 0;
    }

    public static class SelectorTargetRandom
    {
        public const string Id = "forge.selector.target.random";
        public const int Index = 208;
        public const int InCandidates = 0, InCount = 1, InSeed = 2, InWeights = 3;
        public const int OutTargets = 0;
        public const int ParamSeedMode = 0, ParamEmpty = 1, ParamAllowRepeats = 2;
    }

    public static class SelectorTargetSelf
    {
        public const string Id = "forge.selector.target.self";
        public const int Index = 209;
        public const int OutTarget = 0;
    }

    public static class SelectorTargetShapeOverlap
    {
        public const string Id = "forge.selector.target.shape_overlap";
        public const int Index = 210;
        public const int InCandidates = 0, InCenter = 1, InRadius = 2, InAngle = 3, InHeight = 4, InExtents = 5, InDirection = 6;
        public const int OutTargets = 0;
        public const int ParamShape = 0, ParamEmpty = 1;
    }

    public static class SelectorTargetSort
    {
        public const string Id = "forge.selector.target.sort";
        public const int Index = 211;
        public const int InCandidates = 0, InAnchor = 1, InDirection = 2;
        public const int OutTargets = 0;
        public const int ParamKey = 0, ParamOrder = 1, ParamEmpty = 2;
    }

    public static class SelectorTargetSource
    {
        public const string Id = "forge.selector.target.source";
        public const int Index = 212;
        public const int OutTarget = 0;
    }

    public static class SelectorTargetUnion
    {
        public const string Id = "forge.selector.target.union";
        public const int Index = 213;
        public const int InA = 0, InB = 1;
        public const int OutTargets = 0;
        public const int ParamEmpty = 0, ParamOperation = 1;
    }

    public static class SelectorTargetZone
    {
        public const string Id = "forge.selector.target.zone";
        public const int Index = 214;
        public const int InAnchor = 0, InDimensionIndex = 1, InLocalIndex = 2;
        public const int OutZone = 0;
        public const int ParamLayerType = 0;
    }

    public static class SelectorTargetZoneMembers
    {
        public const string Id = "forge.selector.target.zone_members";
        public const int Index = 215;
        public const int InCandidates = 0, InZone = 1, InArea = 2;
        public const int OutTargets = 0;
        public const int ParamEmpty = 0;
    }

    public static class TriggerCombatAimState
    {
        public const string Id = "forge.trigger.combat.aim_state";
        public const int Index = 216;
        public const int OutNext = 0, OutEquipment = 1, OutActor = 2, OutPhase = 3;
    }

    public static class TriggerCombatAmmoChanged
    {
        public const string Id = "forge.trigger.combat.ammo_changed";
        public const int Index = 217;
        public const int OutNext = 0, OutActor = 1, OutEquipment = 2, OutPool = 3, OutValue = 4, OutDelta = 5, OutReason = 6;
    }

    public static class TriggerCombatBurstEnded
    {
        public const string Id = "forge.trigger.combat.burst_ended";
        public const int Index = 218;
        public const int OutNext = 0, OutSource = 1, OutEquipment = 2, OutCount = 3;
    }

    public static class TriggerCombatBurstStarted
    {
        public const string Id = "forge.trigger.combat.burst_started";
        public const int Index = 219;
        public const int OutNext = 0, OutSource = 1, OutEquipment = 2, OutCount = 3;
    }

    public static class TriggerCombatDamageApplied
    {
        public const string Id = "forge.trigger.combat.damage_applied";
        public const int Index = 220;
        public const int OutNext = 0, OutSource = 1, OutEquipment = 2, OutTarget = 3, OutAmount = 4, OutDamageKind = 5, OutLimb = 6, OutFriendlyFire = 7, OutAttackKind = 8, OutPosition = 9;
    }

    public static class TriggerCombatDryFire
    {
        public const string Id = "forge.trigger.combat.dry_fire";
        public const int Index = 221;
        public const int OutNext = 0, OutActor = 1, OutEquipment = 2;
    }

    public static class TriggerCombatHealthChanged
    {
        public const string Id = "forge.trigger.combat.health_changed";
        public const int Index = 222;
        public const int OutNext = 0, OutTarget = 1, OutValue = 2, OutDelta = 3, OutMax = 4, OutRatio = 5, OutSource = 6;
    }

    public static class TriggerCombatHitCandidate
    {
        public const string Id = "forge.trigger.combat.hit_candidate";
        public const int Index = 223;
        public const int OutNext = 0, OutSource = 1, OutEquipment = 2, OutTarget = 3, OutLimb = 4, OutPosition = 5, OutHit = 6;
    }

    public static class TriggerCombatKilled
    {
        public const string Id = "forge.trigger.combat.killed";
        public const int Index = 224;
        public const int OutNext = 0, OutTarget = 1, OutSource = 2, OutDamageKind = 3, OutLimb = 4, OutPosition = 5, OutEquipment = 6;
    }

    public static class TriggerCombatLimbBroken
    {
        public const string Id = "forge.trigger.combat.limb_broken";
        public const int Index = 225;
        public const int OutEquipment = 0, OutNext = 1, OutTarget = 2, OutLimb = 3;
    }

    public static class TriggerCombatMeleeHit
    {
        public const string Id = "forge.trigger.combat.melee_hit";
        public const int Index = 226;
        public const int OutNext = 0, OutSource = 1, OutTarget = 2, OutLimb = 3, OutDamage = 4, OutCharged = 5, OutEquipment = 6;
    }

    public static class TriggerCombatMeleePush
    {
        public const string Id = "forge.trigger.combat.melee_push";
        public const int Index = 227;
        public const int OutNext = 0, OutActor = 1, OutEquipment = 2, OutPhase = 3, OutTarget = 4;
    }

    public static class TriggerCombatReloadCompleted
    {
        public const string Id = "forge.trigger.combat.reload_completed";
        public const int Index = 228;
        public const int OutNext = 0, OutActor = 1, OutEquipment = 2;
    }

    public static class TriggerCombatReloadStarted
    {
        public const string Id = "forge.trigger.combat.reload_started";
        public const int Index = 229;
        public const int OutNext = 0, OutActor = 1, OutEquipment = 2;
    }

    public static class TriggerCombatReloadTransferred
    {
        public const string Id = "forge.trigger.combat.reload_transferred";
        public const int Index = 230;
        public const int OutNext = 0, OutActor = 1, OutEquipment = 2, OutAmount = 3;
    }

    public static class TriggerCombatShotCommitted
    {
        public const string Id = "forge.trigger.combat.shot_committed";
        public const int Index = 231;
        public const int OutNext = 0, OutSource = 1, OutEquipment = 2, OutIndex = 3;
    }

    public static class TriggerCombatShotResolved
    {
        public const string Id = "forge.trigger.combat.shot_resolved";
        public const int Index = 232;
        public const int OutNext = 0, OutSource = 1, OutEquipment = 2, OutOutcome = 3, OutTarget = 4, OutPosition = 5, OutNormal = 6, OutHitCount = 7;
        public const int ParamAddress = 0;
    }

    public static class TriggerCombatStaggered
    {
        public const string Id = "forge.trigger.combat.staggered";
        public const int Index = 233;
        public const int OutEquipment = 0, OutNext = 1, OutTarget = 2, OutSource = 3, OutHitType = 4;
    }

    public static class TriggerEnemyAbilityInterrupted
    {
        public const string Id = "forge.trigger.enemy.ability_interrupted";
        public const int Index = 234;
        public const int OutNext = 0, OutEnemy = 1, OutAbility = 2, OutReason = 3;
    }

    public static class TriggerEnemyAbilityUsed
    {
        public const string Id = "forge.trigger.enemy.ability_used";
        public const int Index = 235;
        public const int OutNext = 0, OutEnemy = 1, OutAbility = 2, OutTarget = 3, OutDuration = 4, OutTargetPosition = 5, OutPosition = 6, OutAttackKind = 7;
    }

    public static class TriggerEnemyAlarmRaised
    {
        public const string Id = "forge.trigger.enemy.alarm_raised";
        public const int Index = 236;
        public const int OutNext = 0, OutEnemy = 1, OutPhase = 2;
    }

    public static class TriggerEnemyAttackPerformed
    {
        public const string Id = "forge.trigger.enemy.attack_performed";
        public const int Index = 237;
        public const int OutNext = 0, OutEnemy = 1, OutPhase = 2, OutTarget = 3, OutPosition = 4;
    }

    public static class TriggerEnemyAwakened
    {
        public const string Id = "forge.trigger.enemy.awakened";
        public const int Index = 238;
        public const int OutNext = 0, OutEnemy = 1, OutWaker = 2, OutPropagated = 3, OutCause = 4;
    }

    public static class TriggerEnemyCombatEntered
    {
        public const string Id = "forge.trigger.enemy.combat_entered";
        public const int Index = 239;
        public const int OutNext = 0, OutEnemy = 1;
    }

    public static class TriggerEnemyCombatLeft
    {
        public const string Id = "forge.trigger.enemy.combat_left";
        public const int Index = 240;
        public const int OutNext = 0, OutEnemy = 1;
    }

    public static class TriggerEnemyDeathStarted
    {
        public const string Id = "forge.trigger.enemy.death_started";
        public const int Index = 241;
        public const int OutNext = 0, OutEnemy = 1;
    }

    public static class TriggerEnemyFogReleased
    {
        public const string Id = "forge.trigger.enemy.fog_released";
        public const int Index = 242;
        public const int OutNext = 0, OutEnemy = 1, OutPosition = 2;
    }

    public static class TriggerEnemyGaveBirth
    {
        public const string Id = "forge.trigger.enemy.gave_birth";
        public const int Index = 243;
        public const int OutNext = 0, OutEnemy = 1, OutChild = 2;
    }

    public static class TriggerEnemyGlued
    {
        public const string Id = "forge.trigger.enemy.glued";
        public const int Index = 244;
        public const int OutNext = 0, OutEnemy = 1, OutVolume = 2, OutTotal = 3, OutFromHibernate = 4;
    }

    public static class TriggerEnemyGrabbedPlayer
    {
        public const string Id = "forge.trigger.enemy.grabbed_player";
        public const int Index = 245;
        public const int OutNext = 0, OutEnemy = 1, OutPlayer = 2, OutGrabKind = 3;
    }

    public static class TriggerEnemyHeardNoise
    {
        public const string Id = "forge.trigger.enemy.heard_noise";
        public const int Index = 246;
        public const int OutNext = 0, OutEnemy = 1, OutMaker = 2, OutPosition = 3, OutNoiseType = 4, OutDistance = 5;
    }

    public static class TriggerEnemyKnockdownRecovering
    {
        public const string Id = "forge.trigger.enemy.knockdown_recovering";
        public const int Index = 247;
        public const int OutNext = 0, OutEnemy = 1;
    }

    public static class TriggerEnemyKnockedDown
    {
        public const string Id = "forge.trigger.enemy.knocked_down";
        public const int Index = 248;
        public const int OutNext = 0, OutEnemy = 1;
    }

    public static class TriggerEnemyMeleeAttack
    {
        public const string Id = "forge.trigger.enemy.melee_attack";
        public const int Index = 249;
        public const int OutNext = 0, OutEnemy = 1, OutTarget = 2, OutForward = 3;
    }

    public static class TriggerEnemyPhaseChanged
    {
        public const string Id = "forge.trigger.enemy.phase_changed";
        public const int Index = 250;
        public const int OutNext = 0, OutEnemy = 1, OutPreviousPhase = 2, OutPhase = 3;
    }

    public static class TriggerEnemyProjectileExpired
    {
        public const string Id = "forge.trigger.enemy.projectile_expired";
        public const int Index = 251;
        public const int OutNext = 0, OutShooter = 1, OutPosition = 2;
    }

    public static class TriggerEnemyProjectileFired
    {
        public const string Id = "forge.trigger.enemy.projectile_fired";
        public const int Index = 252;
        public const int OutNext = 0, OutShooter = 1, OutTarget = 2;
    }

    public static class TriggerEnemyProjectileHitWorld
    {
        public const string Id = "forge.trigger.enemy.projectile_hit_world";
        public const int Index = 253;
        public const int OutNext = 0, OutShooter = 1, OutPosition = 2, OutNormal = 3;
    }

    public static class TriggerEnemyReleasedPlayer
    {
        public const string Id = "forge.trigger.enemy.released_player";
        public const int Index = 254;
        public const int OutNext = 0, OutEnemy = 1, OutPosition = 2;
    }

    public static class TriggerEnemyScoutDetection
    {
        public const string Id = "forge.trigger.enemy.scout_detection";
        public const int Index = 255;
        public const int OutNext = 0, OutEnemy = 1, OutTarget = 2, OutPosition = 3;
    }

    public static class TriggerEnemyScoutScream
    {
        public const string Id = "forge.trigger.enemy.scout_scream";
        public const int Index = 256;
        public const int OutNext = 0, OutEnemy = 1, OutPhase = 2, OutTarget = 3;
    }

    public static class TriggerEnemyScreamed
    {
        public const string Id = "forge.trigger.enemy.screamed";
        public const int Index = 257;
        public const int OutNext = 0, OutEnemy = 1, OutTarget = 2;
    }

    public static class TriggerEnemySleeperDetecting
    {
        public const string Id = "forge.trigger.enemy.sleeper_detecting";
        public const int Index = 258;
        public const int OutNext = 0, OutEnemy = 1, OutDetecting = 2, OutPosition = 3;
    }

    public static class TriggerEnemySpawned
    {
        public const string Id = "forge.trigger.enemy.spawned";
        public const int Index = 259;
        public const int OutNext = 0, OutEnemy = 1, OutPosition = 2, OutSpawnMode = 3, OutEnemyType = 4;
    }

    public static class TriggerEnemyTagged
    {
        public const string Id = "forge.trigger.enemy.tagged";
        public const int Index = 260;
        public const int OutNext = 0, OutEnemy = 1, OutTagged = 2;
    }

    public static class TriggerEnemyTargetAcquired
    {
        public const string Id = "forge.trigger.enemy.target_acquired";
        public const int Index = 261;
        public const int OutNext = 0, OutEnemy = 1, OutTarget = 2, OutHow = 3;
    }

    public static class TriggerEnemyTargetLost
    {
        public const string Id = "forge.trigger.enemy.target_lost";
        public const int Index = 262;
        public const int OutNext = 0, OutEnemy = 1, OutTarget = 2;
    }

    public static class TriggerEnemyZoneChanged
    {
        public const string Id = "forge.trigger.enemy.zone_changed";
        public const int Index = 263;
        public const int OutNext = 0, OutEnemy = 1, OutZone = 2;
    }

    public static class TriggerEntityDespawned
    {
        public const string Id = "forge.trigger.entity.despawned";
        public const int Index = 264;
        public const int OutNext = 0, OutEntity = 1, OutReason = 2;
    }

    public static class TriggerEquipmentAmmoDepleted
    {
        public const string Id = "forge.trigger.equipment.ammo_depleted";
        public const int Index = 265;
        public const int OutNext = 0, OutDevice = 1, OutActor = 2;
    }

    public static class TriggerEquipmentDeployCompleted
    {
        public const string Id = "forge.trigger.equipment.deploy_completed";
        public const int Index = 266;
        public const int OutNext = 0, OutActor = 1, OutDeployed = 2, OutEquipmentKind = 3, OutPosition = 4;
    }

    public static class TriggerEquipmentDetonated
    {
        public const string Id = "forge.trigger.equipment.detonated";
        public const int Index = 267;
        public const int OutNext = 0, OutDevice = 1, OutPosition = 2;
    }

    public static class TriggerEquipmentDropped
    {
        public const string Id = "forge.trigger.equipment.dropped";
        public const int Index = 268;
        public const int OutNext = 0, OutActor = 1, OutItem = 2, OutPosition = 3;
    }

    public static class TriggerEquipmentFired
    {
        public const string Id = "forge.trigger.equipment.fired";
        public const int Index = 269;
        public const int OutNext = 0, OutDevice = 1, OutActor = 2, OutEquipmentKind = 3, OutEquipmentAction = 4, OutAmmo = 5;
    }

    public static class TriggerEquipmentFlashlight
    {
        public const string Id = "forge.trigger.equipment.flashlight";
        public const int Index = 270;
        public const int OutNext = 0, OutActor = 1, OutEquipment = 2, OutOn = 3;
    }

    public static class TriggerEquipmentPickedUp
    {
        public const string Id = "forge.trigger.equipment.picked_up";
        public const int Index = 271;
        public const int OutNext = 0, OutActor = 1, OutItem = 2;
    }

    public static class TriggerEquipmentRecallCompleted
    {
        public const string Id = "forge.trigger.equipment.recall_completed";
        public const int Index = 272;
        public const int OutNext = 0, OutActor = 1, OutDeployed = 2, OutEquipmentKind = 3;
    }

    public static class TriggerEquipmentStackChanged
    {
        public const string Id = "forge.trigger.equipment.stack_changed";
        public const int Index = 273;
        public const int OutNext = 0, OutActor = 1, OutItem = 2, OutCount = 3, OutDelta = 4;
    }

    public static class TriggerEquipmentThrowReleased
    {
        public const string Id = "forge.trigger.equipment.throw_released";
        public const int Index = 274;
        public const int OutNext = 0, OutActor = 1, OutItem = 2, OutVelocity = 3;
    }

    public static class TriggerEquipmentUseCompleted
    {
        public const string Id = "forge.trigger.equipment.use_completed";
        public const int Index = 275;
        public const int OutNext = 0, OutActor = 1, OutEquipment = 2;
    }

    public static class TriggerEquipmentUseFailed
    {
        public const string Id = "forge.trigger.equipment.use_failed";
        public const int Index = 276;
        public const int OutNext = 0, OutActor = 1, OutEquipment = 2, OutReason = 3;
    }

    public static class TriggerEquipmentUseStarted
    {
        public const string Id = "forge.trigger.equipment.use_started";
        public const int Index = 277;
        public const int OutNext = 0, OutActor = 1, OutEquipment = 2;
    }

    public static class TriggerInputEquipped
    {
        public const string Id = "forge.trigger.input.equipped";
        public const int Index = 278;
        public const int OutNext = 0, OutActor = 1, OutEquipment = 2;
    }

    public static class TriggerInputFire
    {
        public const string Id = "forge.trigger.input.fire";
        public const int Index = 279;
        public const int OutNext = 0, OutPlayer = 1;
    }

    public static class TriggerInputHeld
    {
        public const string Id = "forge.trigger.input.held";
        public const int Index = 280;
        public const int OutNext = 0, OutActor = 1, OutElapsed = 2;
        public const int ParamAction = 0;
    }

    public static class TriggerInputKey
    {
        public const string Id = "forge.trigger.input.key";
        public const int Index = 281;
        public const int OutNext = 0, OutPlayer = 1, OutKey = 2, OutPhase = 3;
        public const int ParamKey = 0;
    }

    public static class TriggerInputPing
    {
        public const string Id = "forge.trigger.input.ping";
        public const int Index = 282;
        public const int OutNext = 0, OutPlayer = 1, OutPosition = 2;
    }

    public static class TriggerInputUnequipped
    {
        public const string Id = "forge.trigger.input.unequipped";
        public const int Index = 283;
        public const int OutNext = 0, OutActor = 1, OutEquipment = 2;
    }

    public static class TriggerInteractionContainerState
    {
        public const string Id = "forge.trigger.interaction.container_state";
        public const int Index = 284;
        public const int OutNext = 0, OutContainer = 1, OutZone = 2, OutSerial = 3, OutState = 4;
        public const int ParamResource = 0;
    }

    public static class TriggerInteractionDoorBroken
    {
        public const string Id = "forge.trigger.interaction.door_broken";
        public const int Index = 285;
        public const int OutNext = 0, OutDoor = 1, OutPhase = 2, OutZone = 3, OutPosition = 4, OutAttacker = 5, OutHealth = 6, OutHealthMax = 7;
    }

    public static class TriggerInteractionDoorNoise
    {
        public const string Id = "forge.trigger.interaction.door_noise";
        public const int Index = 286;
        public const int OutNext = 0, OutDoor = 1, OutPosition = 2, OutRadiusMin = 3, OutRadiusMax = 4, OutNoiseType = 5;
    }

    public static class TriggerInteractionDoorScan
    {
        public const string Id = "forge.trigger.interaction.door_scan";
        public const int Index = 287;
        public const int OutNext = 0, OutDoor = 1, OutPhase = 2, OutStatus = 3, OutActor = 4, OutScanIndex = 5;
    }

    public static class TriggerInteractionDoorState
    {
        public const string Id = "forge.trigger.interaction.door_state";
        public const int Index = 288;
        public const int OutNext = 0, OutDoor = 1, OutState = 2, OutPhase = 3, OutActor = 4;
        public const int ParamAddress = 0;
    }

    public static class TriggerInteractionHoldCancelled
    {
        public const string Id = "forge.trigger.interaction.hold_cancelled";
        public const int Index = 289;
        public const int OutNext = 0, OutPoint = 1, OutPlayer = 2, OutProgress = 3;
    }

    public static class TriggerInteractionHoldCompleted
    {
        public const string Id = "forge.trigger.interaction.hold_completed";
        public const int Index = 290;
        public const int OutNext = 0, OutPoint = 1, OutPlayer = 2, OutProgress = 3;
        public const int ParamAddress = 0;
    }

    public static class TriggerInteractionHoldProgress
    {
        public const string Id = "forge.trigger.interaction.hold_progress";
        public const int Index = 291;
        public const int OutNext = 0, OutPoint = 1, OutPlayer = 2, OutProgress = 3;
    }

    public static class TriggerInteractionHoldStarted
    {
        public const string Id = "forge.trigger.interaction.hold_started";
        public const int Index = 292;
        public const int OutNext = 0, OutPoint = 1, OutPlayer = 2, OutProgress = 3;
    }

    public static class TriggerInteractionItemPlaced
    {
        public const string Id = "forge.trigger.interaction.item_placed";
        public const int Index = 293;
        public const int OutNext = 0, OutHost = 1, OutItem = 2, OutActor = 3;
    }

    public static class TriggerInteractionItemRemoved
    {
        public const string Id = "forge.trigger.interaction.item_removed";
        public const int Index = 294;
        public const int OutNext = 0, OutHost = 1, OutItem = 2, OutActor = 3;
    }

    public static class TriggerInteractionLockBroken
    {
        public const string Id = "forge.trigger.interaction.lock_broken";
        public const int Index = 295;
        public const int OutNext = 0, OutDoor = 1, OutCause = 2;
    }

    public static class TriggerInteractionLockState
    {
        public const string Id = "forge.trigger.interaction.lock_state";
        public const int Index = 296;
        public const int OutNext = 0, OutDoor = 1, OutLocked = 2, OutKey = 3, OutActor = 4;
    }

    public static class TriggerInteractionTerminalCommand
    {
        public const string Id = "forge.trigger.interaction.terminal_command";
        public const int Index = 297;
        public const int OutNext = 0, OutTerminal = 1, OutActor = 2, OutCommand = 3;
        public const int ParamAddress = 0;
    }

    public static class TriggerInteractionTerminalLogRead
    {
        public const string Id = "forge.trigger.interaction.terminal_log_read";
        public const int Index = 298;
        public const int OutNext = 0, OutTerminal = 1, OutFile = 2, OutActor = 3;
        public const int ParamAddress = 0;
    }

    public static class TriggerInteractionTerminalResult
    {
        public const string Id = "forge.trigger.interaction.terminal_result";
        public const int Index = 299;
        public const int OutNext = 0, OutTerminal = 1, OutCommand = 2, OutOutcome = 3;
    }

    public static class TriggerInteractionTerminalSession
    {
        public const string Id = "forge.trigger.interaction.terminal_session";
        public const int Index = 300;
        public const int OutNext = 0, OutTerminal = 1, OutActor = 2, OutActive = 3;
    }

    public static class TriggerInteractionWorldEventInteract
    {
        public const string Id = "forge.trigger.interaction.world_event_interact";
        public const int Index = 301;
        public const int OutNext = 0, OutKey = 1, OutTriggered = 2, OutSource = 3, OutZone = 4, OutPosition = 5;
    }

    public static class TriggerInteractionWorldEventLookat
    {
        public const string Id = "forge.trigger.interaction.world_event_lookat";
        public const int Index = 302;
        public const int OutNext = 0, OutKey = 1, OutTriggered = 2, OutSource = 3, OutZone = 4, OutPosition = 5, OutLookatDistance = 6;
    }

    public static class TriggerMapFogChanged
    {
        public const string Id = "forge.trigger.map.fog_changed";
        public const int Index = 303;
        public const int OutNext = 0, OutFog = 1, OutDuration = 2;
    }

    public static class TriggerMapGeneratorCell
    {
        public const string Id = "forge.trigger.map.generator_cell";
        public const int Index = 304;
        public const int OutNext = 0, OutGenerator = 1, OutCell = 2, OutItem = 3, OutInserted = 4, OutActor = 5, OutConnected = 6, OutTotal = 7, OutPowered = 8;
    }

    public static class TriggerMapGeneratorCluster
    {
        public const string Id = "forge.trigger.map.generator_cluster";
        public const int Index = 305;
        public const int OutNext = 0, OutCluster = 1, OutConnected = 2, OutTotal = 3;
    }

    public static class TriggerMapItemPickup
    {
        public const string Id = "forge.trigger.map.item_pickup";
        public const int Index = 306;
        public const int OutNext = 0, OutItem = 1, OutPickedUp = 2, OutActor = 3;
        public const int ParamAddress = 0;
    }

    public static class TriggerMapPortalWarped
    {
        public const string Id = "forge.trigger.map.portal_warped";
        public const int Index = 307;
        public const int OutNext = 0, OutPortal = 1, OutDimension = 2, OutPrevious = 3;
    }

    public static class TriggerMapSpitterExploded
    {
        public const string Id = "forge.trigger.map.spitter_exploded";
        public const int Index = 308;
        public const int OutNext = 0, OutPosition = 1;
    }

    public static class TriggerMapZoneEntered
    {
        public const string Id = "forge.trigger.map.zone_entered";
        public const int Index = 309;
        public const int OutNext = 0, OutPlayer = 1, OutZone = 2;
        public const int ParamResource = 0;
    }

    public static class TriggerMapZoneLightsChanged
    {
        public const string Id = "forge.trigger.map.zone_lights_changed";
        public const int Index = 310;
        public const int OutNext = 0, OutZone = 1, OutOn = 2;
    }

    public static class TriggerObjectiveAlarmStarted
    {
        public const string Id = "forge.trigger.objective.alarm_started";
        public const int Index = 311;
        public const int OutNext = 0, OutSource = 1, OutAlarm = 2, OutPuzzle = 3;
    }

    public static class TriggerObjectiveAlarmStopped
    {
        public const string Id = "forge.trigger.objective.alarm_stopped";
        public const int Index = 312;
        public const int OutNext = 0, OutSource = 1, OutAlarm = 2, OutOutcome = 3;
        public const int ParamResource = 0;
    }

    public static class TriggerObjectiveHsuSampled
    {
        public const string Id = "forge.trigger.objective.hsu_sampled";
        public const int Index = 313;
        public const int OutNext = 0, OutObjective = 1, OutContainer = 2;
    }

    public static class TriggerObjectiveReactorWave
    {
        public const string Id = "forge.trigger.objective.reactor_wave";
        public const int Index = 314;
        public const int OutNext = 0, OutWave = 1, OutPrevious = 2;
    }

    public static class TriggerObjectiveRoundCompleted
    {
        public const string Id = "forge.trigger.objective.round_completed";
        public const int Index = 315;
        public const int OutNext = 0, OutObjective = 1, OutRound = 2;
    }

    public static class TriggerObjectiveScanCompleted
    {
        public const string Id = "forge.trigger.objective.scan_completed";
        public const int Index = 316;
        public const int OutNext = 0;
        public const int ParamResource = 0;
    }

    public static class TriggerObjectiveScanMembership
    {
        public const string Id = "forge.trigger.objective.scan_membership";
        public const int Index = 317;
        public const int OutNext = 0, OutProgress = 1, OutPoint = 2, OutPointProgress = 3, OutParticipants = 4, OutCount = 5;
        public const int ParamResource = 0;
    }

    public static class TriggerObjectiveScanStarted
    {
        public const string Id = "forge.trigger.objective.scan_started";
        public const int Index = 318;
        public const int OutNext = 0, OutScanIndex = 1;
        public const int ParamResource = 0;
    }

    public static class TriggerObjectiveStateChanged
    {
        public const string Id = "forge.trigger.objective.state_changed";
        public const int Index = 319;
        public const int OutNext = 0, OutChange = 1, OutState = 2, OutPrevious = 3, OutPhase = 4, OutPreviousPhase = 5, OutCount = 6, OutTotal = 7;
        public const int ParamResource = 0;
    }

    public static class TriggerObjectiveTimedRoundFailed
    {
        public const string Id = "forge.trigger.objective.timed_round_failed";
        public const int Index = 320;
        public const int OutNext = 0, OutObjective = 1, OutRound = 2;
    }

    public static class TriggerObjectiveTimedRoundStarted
    {
        public const string Id = "forge.trigger.objective.timed_round_started";
        public const int Index = 321;
        public const int OutNext = 0, OutObjective = 1, OutRound = 2, OutZone = 3;
    }

    public static class TriggerObjectiveWaveCleared
    {
        public const string Id = "forge.trigger.objective.wave_cleared";
        public const int Index = 322;
        public const int OutNext = 0;
        public const int ParamResource = 0;
    }

    public static class TriggerObjectiveWaveExhausted
    {
        public const string Id = "forge.trigger.objective.wave_exhausted";
        public const int Index = 323;
        public const int OutNext = 0, OutCount = 1;
        public const int ParamResource = 0;
    }

    public static class TriggerObjectiveWaveSpawned
    {
        public const string Id = "forge.trigger.objective.wave_spawned";
        public const int Index = 324;
        public const int OutNext = 0, OutSpawned = 1, OutCount = 2;
        public const int ParamResource = 0;
    }

    public static class TriggerObjectiveWaveStarted
    {
        public const string Id = "forge.trigger.objective.wave_started";
        public const int Index = 325;
        public const int OutNext = 0;
        public const int ParamResource = 0;
    }

    public static class TriggerPlayerBackpackSlotChanged
    {
        public const string Id = "forge.trigger.player.backpack_slot_changed";
        public const int Index = 326;
        public const int OutNext = 0, OutPlayer = 1, OutSlot = 2, OutPreviousItemId = 3, OutOccupied = 4, OutItemId = 5, OutStatus = 6, OutLoaded = 7, OutGearId = 8, OutPreviousGearId = 9;
    }

    public static class TriggerPlayerCarriedItemChanged
    {
        public const string Id = "forge.trigger.player.carried_item_changed";
        public const int Index = 327;
        public const int OutNext = 0, OutPlayer = 1, OutItem = 2;
    }

    public static class TriggerPlayerDied
    {
        public const string Id = "forge.trigger.player.died";
        public const int Index = 328;
        public const int OutNext = 0, OutPlayer = 1;
    }

    public static class TriggerPlayerDowned
    {
        public const string Id = "forge.trigger.player.downed";
        public const int Index = 329;
        public const int OutNext = 0, OutPlayer = 1;
    }

    public static class TriggerPlayerInfectionChanged
    {
        public const string Id = "forge.trigger.player.infection_changed";
        public const int Index = 330;
        public const int OutNext = 0, OutPlayer = 1, OutValue = 2, OutDelta = 3, OutCause = 4;
    }

    public static class TriggerPlayerLowHealth
    {
        public const string Id = "forge.trigger.player.low_health";
        public const int Index = 331;
        public const int OutNext = 0, OutPlayer = 1;
    }

    public static class TriggerPlayerMovementStateChanged
    {
        public const string Id = "forge.trigger.player.movement_state_changed";
        public const int Index = 332;
        public const int OutNext = 0, OutPlayer = 1, OutState = 2, OutPrevious = 3;
    }

    public static class TriggerPlayerRespawned
    {
        public const string Id = "forge.trigger.player.respawned";
        public const int Index = 333;
        public const int OutNext = 0, OutPlayer = 1, OutPosition = 2;
    }

    public static class TriggerPlayerReviveCancelled
    {
        public const string Id = "forge.trigger.player.revive_cancelled";
        public const int Index = 334;
        public const int OutNext = 0, OutPlayer = 1, OutRescuer = 2;
    }

    public static class TriggerPlayerReviveStarted
    {
        public const string Id = "forge.trigger.player.revive_started";
        public const int Index = 335;
        public const int OutNext = 0, OutPlayer = 1, OutRescuer = 2;
    }

    public static class TriggerPlayerRevived
    {
        public const string Id = "forge.trigger.player.revived";
        public const int Index = 336;
        public const int OutNext = 0, OutPlayer = 1, OutRescuer = 2;
    }

    public static class TriggerPlayerSupplyUsed
    {
        public const string Id = "forge.trigger.player.supply_used";
        public const int Index = 337;
        public const int OutNext = 0, OutPlayer = 1, OutSupplyKind = 2;
    }

    public static class TriggerPlayerTeleported
    {
        public const string Id = "forge.trigger.player.teleported";
        public const int Index = 338;
        public const int OutNext = 0, OutPlayer = 1, OutFrom = 2, OutTo = 3;
    }

    public static class TriggerSessionCheckpointRestored
    {
        public const string Id = "forge.trigger.session.checkpoint_restored";
        public const int Index = 339;
        public const int OutNext = 0;
    }

    public static class TriggerSessionExpeditionEnded
    {
        public const string Id = "forge.trigger.session.expedition_ended";
        public const int Index = 340;
        public const int OutNext = 0, OutOutcome = 1;
    }

    public static class TriggerSessionExpeditionStarted
    {
        public const string Id = "forge.trigger.session.expedition_started";
        public const int Index = 341;
        public const int OutNext = 0, OutMap = 1;
    }

    public static class TriggerSessionLeft
    {
        public const string Id = "forge.trigger.session.left";
        public const int Index = 342;
        public const int OutNext = 0, OutPlayer = 1, OutKicked = 2;
    }

    public static class TriggerSpatialEntered
    {
        public const string Id = "forge.trigger.spatial.entered";
        public const int Index = 343;
        public const int OutNext = 0, OutZone = 1, OutTarget = 2;
    }

    public static class TriggerSpatialExited
    {
        public const string Id = "forge.trigger.spatial.exited";
        public const int Index = 344;
        public const int OutNext = 0, OutZone = 1, OutTarget = 2;
    }

    public static class TriggerStatusEnded
    {
        public const string Id = "forge.trigger.status.ended";
        public const int Index = 345;
        public const int OutNext = 0, OutTarget = 1, OutStatus = 2, OutReason = 3;
    }

    public static class TriggerStatusEventReceived
    {
        public const string Id = "forge.trigger.status.event_received";
        public const int Index = 346;
        public const int OutNext = 0, OutMessage = 1, OutValue = 2;
        public const int ParamMessage = 0;
    }

    public static class TriggerStatusVariableChanged
    {
        public const string Id = "forge.trigger.status.variable_changed";
        public const int Index = 347;
        public const int OutNext = 0, OutName = 1, OutOwner = 2;
        public const int ParamName = 0;
    }

    public static class TriggerWeaponChargeState
    {
        public const string Id = "forge.trigger.weapon.charge_state";
        public const int Index = 348;
        public const int OutNext = 0, OutEquipment = 1, OutPhase = 2, OutRatio = 3, OutActor = 4;
    }

    public static class VariableStoreDeclare
    {
        public const string Id = "forge.variable.store.declare";
        public const int Index = 349;
        public const int InInitial = 0;
        public const int OutVariable = 0;
        public const int ParamName = 0, ParamValueType = 1, ParamScope = 2;
    }

    public static class VariableStoreRead
    {
        public const string Id = "forge.variable.store.read";
        public const int Index = 350;
        public const int InIn = 0, InVariable = 1, InSubject = 2, InSlot = 3;
        public const int OutNext = 0, OutValue = 1;
        public const int ParamName = 0, ParamValueType = 1;
    }

    public static class VariableStoreWrite
    {
        public const string Id = "forge.variable.store.write";
        public const int Index = 351;
        public const int InIn = 0, InVariable = 1, InSubject = 2, InSlot = 3, InValue = 4;
        public const int OutNext = 0, OutWritten = 1, OutPrevious = 2;
        public const int ParamName = 0, ParamValueType = 1;
    }
}

/// <summary>Every result code a block may answer with. Which of them one block may answer is that block's own list, plus the
/// words every block shares (committed, missing-field, no-targets, partial, stale-entity).</summary>
public static class ResultCode
{
    public const string AbilitiesDisabled = "abilities-disabled";
    public const string AbilityDisappeared = "ability-disappeared";
    public const string AbilityKindUnsupported = "ability-kind-unsupported";
    public const string AbilityMissing = "ability-missing";
    public const string AbilityNotRegistered = "ability-not-registered";
    public const string AbilityRefused = "ability-refused";
    public const string ActionForbiddenByNativeRules = "action-forbidden-by-native-rules";
    public const string ActionLockActionsRequired = "action-lock-actions-required";
    public const string ActionLockActionsUnknown = "action-lock-actions-unknown";
    public const string ActionLockDurationInvalid = "action-lock-duration-invalid";
    public const string ActionLockRequested = "action-lock-requested";
    public const string ActionLockSlotUnavailable = "action-lock-slot-unavailable";
    public const string ActionLockUnavailable = "action-lock-unavailable";
    public const string AdapterCollisionThroughNativeBullet = "adapter-collision-through-native-bullet";
    public const string AdapterDotThroughNativeBullet = "adapter-dot-through-native-bullet";
    public const string AdapterEnvironmentThroughNativeBullet = "adapter-environment-through-native-bullet";
    public const string AdapterFallThroughNativeBullet = "adapter-fall-through-native-bullet";
    public const string AdapterReflectionThroughNativeBullet = "adapter-reflection-through-native-bullet";
    public const string AiOwnerMismatch = "ai-owner-mismatch";
    public const string AlarmAlreadyActive = "alarm-already-active";
    public const string AlarmAlreadySolved = "alarm-already-solved";
    public const string AlarmAmbiguous = "alarm-ambiguous";
    public const string AlarmLevelStartUnsupported = "alarm-level-start-unsupported";
    public const string AlarmModeUnknown = "alarm-mode-unknown";
    public const string AlarmNoCores = "alarm-no-cores";
    public const string AlarmNotFound = "alarm-not-found";
    public const string AlarmResourceNotChainedPuzzle = "alarm-resource-not-chained-puzzle";
    public const string AlarmScopeUnknown = "alarm-scope-unknown";
    public const string AlarmSoundAddressInvalid = "alarm-sound-address-invalid";
    public const string AlarmSoundSourceConflict = "alarm-sound-source-conflict";
    public const string AlarmSoundStopException = "alarm-sound-stop-exception";
    public const string AlarmSoundStopSubmitted = "alarm-sound-stop-submitted";
    public const string AlarmSoundUnavailable = "alarm-sound-unavailable";
    public const string AlarmStarted = "alarm-started";
    public const string AlarmStopped = "alarm-stopped";
    public const string AlarmTargetNotAddressable = "alarm-target-not-addressable";
    public const string AlarmUnavailable = "alarm-unavailable";
    public const string AlreadyActive = "already-active";
    public const string AlreadyAwake = "already-awake";
    public const string AlreadyDead = "already-dead";
    public const string AlreadyDetonating = "already-detonating";
    public const string AlreadyDown = "already-down";
    public const string AlreadyEnded = "already-ended";
    public const string AlreadyHibernating = "already-hibernating";
    public const string AlreadyInState = "already-in-state";
    public const string AmmoChangeUnobserved = "ammo-change-unobserved";
    public const string AmmoPolicyUnknown = "ammo-policy-unknown";
    public const string AmmoPoolEmpty = "ammo-pool-empty";
    public const string AmmoPoolHasNoGift = "ammo-pool-has-no-gift";
    public const string AmmoPoolInsufficient = "ammo-pool-insufficient";
    public const string AmmoPoolOverflow = "ammo-pool-overflow";
    public const string AmmoPoolUnavailable = "ammo-pool-unavailable";
    public const string AmmoReadbackException = "ammo-readback-exception";
    public const string AmmoRecipientUnknown = "ammo-recipient-unknown";
    public const string AmmoTypeUnknown = "ammo-type-unknown";
    public const string AmmoUnitUnknown = "ammo-unit-unknown";
    public const string AmountOutOfRange = "amount-out-of-range";
    public const string AnchorMissing = "anchor-missing";
    public const string AnimationQueryBudget = "animation-query-budget";
    public const string AnimationReset = "animation-reset";
    public const string AnimationTriggered = "animation-triggered";
    public const string AreaFieldUnloaded = "area-field-unloaded";
    public const string AreaLandingUnavailable = "area-landing-unavailable";
    public const string AreaReferenceInvalid = "area-reference-invalid";
    public const string ArrivalToleranceOutOfRange = "arrival-tolerance-out-of-range";
    public const string ArrivalToleranceUnsupported = "arrival-tolerance-unsupported";
    public const string AttackInterruptForbidden = "attack-interrupt-forbidden";
    public const string AttackStateUnreadable = "attack-state-unreadable";
    public const string AttributeNoOp = "attribute-no-op";
    public const string AttributeUnknown = "attribute-unknown";
    public const string AttributeUnsupported = "attribute-unsupported";
    public const string AudioClipFilterUnsupported = "audio-clip-filter-unsupported";
    public const string AudioEngineUnavailable = "audio-engine-unavailable";
    public const string AudioFollowConflict = "audio-follow-conflict";
    public const string AudioFollowUnavailable = "audio-follow-unavailable";
    public const string AudioPostFailed = "audio-post-failed";
    public const string AudioSoundConflict = "audio-sound-conflict";
    public const string AudioSoundInvalid = "audio-sound-invalid";
    public const string AudioSoundNotLoaded = "audio-sound-not-loaded";
    public const string AudioSourceInvalid = "audio-source-invalid";
    public const string AuthorityOrPhase = "authority-or-phase";
    public const string BehaviorUnavailable = "behavior-unavailable";
    public const string BossHibernationUnsupported = "boss-hibernation-unsupported";
    public const string BotNotABot = "bot-not-a-bot";
    public const string BubbleAmountOutOfRange = "bubble-amount-out-of-range";
    public const string BulletProjectileCapacity = "bullet-projectile-capacity";
    public const string BulletProjectileEquipmentUnresolved = "bullet-projectile-equipment-unresolved";
    public const string BulletProjectileGravityOutOfRange = "bullet-projectile-gravity-out-of-range";
    public const string BulletProjectileHitSizeOutOfRange = "bullet-projectile-hit-size-out-of-range";
    public const string BulletProjectileHomingRateInvalid = "bullet-projectile-homing-rate-invalid";
    public const string BulletProjectileHomingUnresolved = "bullet-projectile-homing-unresolved";
    public const string BulletProjectileIgnoreTooMany = "bullet-projectile-ignore-too-many";
    public const string BulletProjectileIgnoreUnresolved = "bullet-projectile-ignore-unresolved";
    public const string BulletProjectileLifetimeInvalid = "bullet-projectile-lifetime-invalid";
    public const string BulletProjectileSourceUnresolved = "bullet-projectile-source-unresolved";
    public const string BulletProjectileSpawnUnavailable = "bullet-projectile-spawn-unavailable";
    public const string BulletProjectileSpawnUnconfirmed = "bullet-projectile-spawn-unconfirmed";
    public const string BulletProjectileSpeedRequired = "bullet-projectile-speed-required";
    public const string CameraShakeAmplitudeOutOfRange = "camera-shake-amplitude-out-of-range";
    public const string CameraShakeAmplitudeRequired = "camera-shake-amplitude-required";
    public const string CameraShakeDirectionInvalid = "camera-shake-direction-invalid";
    public const string CameraShakeDurationRequired = "camera-shake-duration-required";
    public const string CameraShakeFrequencyOutOfRange = "camera-shake-frequency-out-of-range";
    public const string CameraShakeIssued = "camera-shake-issued";
    public const string CameraShakeOutOfRange = "camera-shake-out-of-range";
    public const string CameraShakeRadiusInvalid = "camera-shake-radius-invalid";
    public const string CameraUnavailable = "camera-unavailable";
    public const string CancelRegenUnsupported = "cancel-regen-unsupported";
    public const string CapOutOfRange = "cap-out-of-range";
    public const string CapReached = "cap-reached";
    public const string ChainedPuzzleManagerUnavailable = "chained-puzzle-manager-unavailable";
    public const string ChargesOutOfRange = "charges-out-of-range";
    public const string CheckpointAnchorInvalid = "checkpoint-anchor-invalid";
    public const string CheckpointParticipantsRequired = "checkpoint-participants-required";
    public const string CheckpointReloading = "checkpoint-reloading";
    public const string CheckpointStoreIssued = "checkpoint-store-issued";
    public const string CheckpointStoreNotObserved = "checkpoint-store-not-observed";
    public const string CheckpointUnavailable = "checkpoint-unavailable";
    public const string ClipOverCapacity = "clip-over-capacity";
    public const string ClipPolicyUnsupported = "clip-policy-unsupported";
    public const string ClipReadback = "clip-readback";
    public const string ClipReadbackPartial = "clip-readback-partial";
    public const string ClipReserveEmpty = "clip-reserve-empty";
    public const string ClipReserveReadback = "clip-reserve-readback";
    public const string ClipSyncFailed = "clip-sync-failed";
    public const string CommitUnreadBack = "commit-unread-back";
    public const string Committed = "committed";
    public const string Completed = "completed";
    public const string ContentsUnknown = "contents-unknown";
    public const string DamageAmountNativeMismatch = "damage-amount-native-mismatch";
    public const string DamageKindInvalid = "damage-kind-invalid";
    public const string DamageKindUnsupported = "damage-kind-unsupported";
    public const string DamageNotObserved = "damage-not-observed";
    public const string DeathUnseen = "death-unseen";
    public const string DebugSwitchReadFailed = "debug-switch-read-failed";
    public const string DebugSwitchReadback = "debug-switch-readback";
    public const string DebugSwitchWriteFailed = "debug-switch-write-failed";
    public const string DestinationInvalid = "destination-invalid";
    public const string DestinationOutsideArea = "destination-outside-area";
    public const string DestinationUnavailable = "destination-unavailable";
    public const string DestinationUnreachable = "destination-unreachable";
    public const string DetonatePlacerUnknown = "detonate-placer-unknown";
    public const string DetonateSourceUnavailable = "detonate-source-unavailable";
    public const string DetonateUnsupportedDevice = "detonate-unsupported-device";
    public const string DetonateWriteRefused = "detonate-write-refused";
    public const string DetonationNotObserved = "detonation-not-observed";
    public const string DeviceCategoryUnavailable = "device-category-unavailable";
    public const string DeviceDisabled = "device-disabled";
    public const string DeviceFilterUnknown = "device-filter-unknown";
    public const string DeviceNotDisabled = "device-not-disabled";
    public const string DevicePlayerRemote = "device-player-remote";
    public const string DeviceReceiverMissing = "device-receiver-missing";
    public const string DeviceRefreshed = "device-refreshed";
    public const string DeviceRestored = "device-restored";
    public const string DeviceSwitchboardMissing = "device-switchboard-missing";
    public const string DeviceUnavailable = "device-unavailable";
    public const string DimensionClearIssued = "dimension-clear-issued";
    public const string DimensionEntryRange = "dimension-entry-range";
    public const string DimensionEntryType = "dimension-entry-type";
    public const string DimensionEntryUnsupported = "dimension-entry-unsupported";
    public const string DimensionEnvironmentApplied = "dimension-environment-applied";
    public const string DimensionFlashIssued = "dimension-flash-issued";
    public const string DimensionIndexInvalid = "dimension-index-invalid";
    public const string DimensionModeUnknown = "dimension-mode-unknown";
    public const string DimensionNotFound = "dimension-not-found";
    public const string DimensionOutOfRange = "dimension-out-of-range";
    public const string DimensionPlayerInvalid = "dimension-player-invalid";
    public const string DimensionRequired = "dimension-required";
    public const string DimensionTeamRequired = "dimension-team-required";
    public const string DoorAlarmAlreadyPulled = "door-alarm-already-pulled";
    public const string DoorAlarmAlreadySet = "door-alarm-already-set";
    public const string DoorAlarmNoScan = "door-alarm-no-scan";
    public const string DoorAlarmReplaced = "door-alarm-replaced";
    public const string DoorAlarmRestored = "door-alarm-restored";
    public const string DoorAlarmUnknownOperation = "door-alarm-unknown-operation";
    public const string DoorAlreadyClosed = "door-already-closed";
    public const string DoorAlreadyLocked = "door-already-locked";
    public const string DoorAlreadyOpen = "door-already-open";
    public const string DoorCloseIssued = "door-close-issued";
    public const string DoorClosedBroken = "door-closed-broken";
    public const string DoorDamageCommitted = "door-damage-committed";
    public const string DoorDamageTypeUnknown = "door-damage-type-unknown";
    public const string DoorDestroyed = "door-destroyed";
    public const string DoorForceUnsupported = "door-force-unsupported";
    public const string DoorIdentityMismatch = "door-identity-mismatch";
    public const string DoorInteractionLedgerFull = "door-interaction-ledger-full";
    public const string DoorInteractionNotAllowed = "door-interaction-not-allowed";
    public const string DoorInteractionUnreadable = "door-interaction-unreadable";
    public const string DoorInteractionsDisabled = "door-interactions-disabled";
    public const string DoorInteractionsEnabled = "door-interactions-enabled";
    public const string DoorLockAlreadyReady = "door-lock-already-ready";
    public const string DoorLockIssued = "door-lock-issued";
    public const string DoorLockKeyMissing = "door-lock-key-missing";
    public const string DoorLocked = "door-locked";
    public const string DoorNoLockComponent = "door-no-lock-component";
    public const string DoorNoSyncComponent = "door-no-sync-component";
    public const string DoorNotDamageable = "door-not-damageable";
    public const string DoorNotLocked = "door-not-locked";
    public const string DoorOpenIssued = "door-open-issued";
    public const string DoorSourcePositionUnusable = "door-source-position-unusable";
    public const string DoorUnavailable = "door-unavailable";
    public const string DoorUnknownLockOperation = "door-unknown-lock-operation";
    public const string DoorUnknownPolicy = "door-unknown-policy";
    public const string DoorUnlockIssued = "door-unlock-issued";
    public const string DownNotObserved = "down-not-observed";
    public const string DurationOutOfRange = "duration-out-of-range";
    public const string DurationUnsupported = "duration-unsupported";
    public const string EffectDirectionInvalid = "effect-direction-invalid";
    public const string EffectDirectionRequired = "effect-direction-required";
    public const string EffectEndInvalid = "effect-end-invalid";
    public const string EffectEndRequired = "effect-end-required";
    public const string EffectEndUnsupported = "effect-end-unsupported";
    public const string EffectHeldBudget = "effect-held-budget";
    public const string EffectPlayed = "effect-played";
    public const string EffectPositionRequired = "effect-position-required";
    public const string EffectPresetRequired = "effect-preset-required";
    public const string EffectSizeInvalid = "effect-size-invalid";
    public const string EffectSizeUnsupported = "effect-size-unsupported";
    public const string EnemyModelUnavailable = "enemy-model-unavailable";
    public const string EnemyNotAttacking = "enemy-not-attacking";
    public const string EnemyPositionUnavailable = "enemy-position-unavailable";
    public const string EnemySpawnArenaMissing = "enemy-spawn-arena-missing";
    public const string EnemySpawnIdentityUnavailable = "enemy-spawn-identity-unavailable";
    public const string EnemySpawnModeInvalid = "enemy-spawn-mode-invalid";
    public const string EnemySpawnNativeUnknown = "enemy-spawn-native-unknown";
    public const string EnemySpawnNavigationUnavailable = "enemy-spawn-navigation-unavailable";
    public const string EnemySpawnPoseInvalid = "enemy-spawn-pose-invalid";
    public const string EnemySpawnPositionIllegal = "enemy-spawn-position-illegal";
    public const string EnemySpawnPreflightRefused = "enemy-spawn-preflight-refused";
    public const string EnemySpawnTypeInvalid = "enemy-spawn-type-invalid";
    public const string EnemySpawnZoneUnavailable = "enemy-spawn-zone-unavailable";
    public const string EnemySpawned = "enemy-spawned";
    public const string EnemyStateUnavailable = "enemy-state-unavailable";
    public const string EnvironmentCountInvalid = "environment-count-invalid";
    public const string EnvironmentPositionInvalid = "environment-position-invalid";
    public const string EnvironmentTargetUnsupported = "environment-target-unsupported";
    public const string EnvironmentZoneMissing = "environment-zone-missing";
    public const string EquipGearAlreadyHeld = "equip-gear-already-held";
    public const string EquipGearAssetsLoadFailed = "equip-gear-assets-load-failed";
    public const string EquipGearAssetsLoadTimeout = "equip-gear-assets-load-timeout";
    public const string EquipGearAssetsLoading = "equip-gear-assets-loading";
    public const string EquipGearBusy = "equip-gear-busy";
    public const string EquipGearDepartureNotReplaced = "equip-gear-departure-not-replaced";
    public const string EquipGearReadbackUnavailable = "equip-gear-readback-unavailable";
    public const string EquipGearSlotLeased = "equip-gear-slot-leased";
    public const string EquipGearSlotUnsupported = "equip-gear-slot-unsupported";
    public const string EquipGearSourceInvalid = "equip-gear-source-invalid";
    public const string EquipGearUnconfirmed = "equip-gear-unconfirmed";
    public const string EquipGearUnresolved = "equip-gear-unresolved";
    public const string ExpeditionEndingUnknown = "expedition-ending-unknown";
    public const string ExpeditionFailIssued = "expedition-fail-issued";
    public const string ExpeditionInstantWinIssued = "expedition-instant-win-issued";
    public const string ExpeditionWinOnDeathIssued = "expedition-win-on-death-issued";
    public const string ExplosionMultipliersUnsupported = "explosion-multipliers-unsupported";
    public const string ExtractionEnabledRequired = "extraction-enabled-required";
    public const string ExtractionMoveUnconfirmed = "extraction-move-unconfirmed";
    public const string ExtractionMoved = "extraction-moved";
    public const string ExtractionNativeReadbackUnconfirmed = "extraction-native-readback-unconfirmed";
    public const string ExtractionPositionOffLevel = "extraction-position-off-level";
    public const string ExtractionPositionRequired = "extraction-position-required";
    public const string ExtractionScanFinished = "extraction-scan-finished";
    public const string ExtractionScanRunning = "extraction-scan-running";
    public const string ExtractionScanUnsupported = "extraction-scan-unsupported";
    public const string ExtractionTargetMissing = "extraction-target-missing";
    public const string FactorOutOfRange = "factor-out-of-range";
    public const string FailRuleEnabledRequired = "fail-rule-enabled-required";
    public const string FailRulePolicyUnknown = "fail-rule-policy-unknown";
    public const string FailRuleSet = "fail-rule-set";
    public const string FailRuleSubjectMissing = "fail-rule-subject-missing";
    public const string FailRuleUnavailable = "fail-rule-unavailable";
    public const string FireHolderChanged = "fire-holder-changed";
    public const string FireInputUnavailable = "fire-input-unavailable";
    public const string FireLifetimeEnded = "fire-lifetime-ended";
    public const string FireNativeUpdateThrew = "fire-native-update-threw";
    public const string FireRefused = "fire-refused";
    public const string FireRefusedBusy = "fire-refused-busy";
    public const string FireRefusedCooldown = "fire-refused-cooldown";
    public const string FireRefusedEmpty = "fire-refused-empty";
    public const string FireRefusedReload = "fire-refused-reload";
    public const string FireRequestActive = "fire-request-active";
    public const string FireRequestPending = "fire-request-pending";
    public const string FlatOutOfRange = "flat-out-of-range";
    public const string FloorOutOfRange = "floor-out-of-range";
    public const string FogCycleModeUnsupported = "fog-cycle-mode-unsupported";
    public const string FogCycleNativePending = "fog-cycle-native-pending";
    public const string FogCycleSlotRequired = "fog-cycle-slot-required";
    public const string FogInnerRadiusUnsupported = "fog-inner-radius-unsupported";
    public const string FogPresetRequired = "fog-preset-required";
    public const string FogRepellerEnabledRequired = "fog-repeller-enabled-required";
    public const string FogRepellerStarted = "fog-repeller-started";
    public const string FogRepellerStateNotReached = "fog-repeller-state-not-reached";
    public const string FogRepellerStopped = "fog-repeller-stopped";
    public const string FogRepellerTargetMissing = "fog-repeller-target-missing";
    public const string FogRepellerTargetUnsupported = "fog-repeller-target-unsupported";
    public const string FogShieldUnsupported = "fog-shield-unsupported";
    public const string FogTransitionIssued = "fog-transition-issued";
    public const string FollowFlagInvalid = "follow-flag-invalid";
    public const string GeneratorAlreadyUnpowered = "generator-already-unpowered";
    public const string GeneratorReset = "generator-reset";
    public const string GeneratorResetNotReached = "generator-reset-not-reached";
    public const string GeneratorResetTargetMissing = "generator-reset-target-missing";
    public const string GlobalLightLevelUnavailable = "global-light-level-unavailable";
    public const string GlobalLightScheduled = "global-light-scheduled";
    public const string GlobalLightUnavailable = "global-light-unavailable";
    public const string GlobalLightZoneUnavailable = "global-light-zone-unavailable";
    public const string GlueAtCapacity = "glue-at-capacity";
    public const string GlueBudget = "glue-budget";
    public const string GlueReceiverOwnerMismatch = "glue-receiver-owner-mismatch";
    public const string GlueUnseen = "glue-unseen";
    public const string HandleBudget = "handle-budget";
    public const string HandleCancelFailed = "handle-cancel-failed";
    public const string HandleUnavailable = "handle-unavailable";
    public const string HealthReceiverOwnerMismatch = "health-receiver-owner-mismatch";
    public const string HealthReceiverUnavailable = "health-receiver-unavailable";
    public const string HitOriginInvalid = "hit-origin-invalid";
    public const string HitOriginUnsupported = "hit-origin-unsupported";
    public const string HitreactGateException = "hitreact-gate-exception";
    public const string HitscanCountOutOfRange = "hitscan-count-out-of-range";
    public const string HitscanHitUnconfirmed = "hitscan-hit-unconfirmed";
    public const string HitscanIgnoreUnresolved = "hitscan-ignore-unresolved";
    public const string HitscanOffsetsInvalid = "hitscan-offsets-invalid";
    public const string HitscanRangeRequired = "hitscan-range-required";
    public const string HitscanShapingOutOfRange = "hitscan-shaping-out-of-range";
    public const string HitscanSourceUnresolved = "hitscan-source-unresolved";
    public const string HitscanSpreadOutOfRange = "hitscan-spread-out-of-range";
    public const string HolderSessionEnded = "holder-session-ended";
    public const string HudAudienceNotAddressed = "hud-audience-not-addressed";
    public const string HudAudienceUnsupported = "hud-audience-unsupported";
    public const string HudColorInvalid = "hud-color-invalid";
    public const string HudColorUnsupported = "hud-color-unsupported";
    public const string HudFormUnsupported = "hud-form-unsupported";
    public const string HudLabelTooLong = "hud-label-too-long";
    public const string HudLayerUnavailable = "hud-layer-unavailable";
    public const string HudMarkerNotAddressed = "hud-marker-not-addressed";
    public const string HudPlacementBusy = "hud-placement-busy";
    public const string HudPlacementUnsupported = "hud-placement-unsupported";
    public const string HudSelfOverheadUnsupported = "hud-self-overhead-unsupported";
    public const string HudTextSizeInvalid = "hud-text-size-invalid";
    public const string HudValuePresented = "hud-value-presented";
    public const string HudValueRequired = "hud-value-required";
    public const string HudVisibleRequired = "hud-visible-required";
    public const string HudWriteException = "hud-write-exception";
    public const string ImmunityPolicyUnsupported = "immunity-policy-unsupported";
    public const string ImpulseApplied = "impulse-applied";
    public const string ImpulseDirectionInvalid = "impulse-direction-invalid";
    public const string ImpulseStrengthRequired = "impulse-strength-required";
    public const string InfectionReceiverOwnerMismatch = "infection-receiver-owner-mismatch";
    public const string InputUnsupported = "input-unsupported";
    public const string InstigatorMissing = "instigator-missing";
    public const string IntelTextRequired = "intel-text-required";
    public const string InteractionTextApplied = "interaction-text-applied";
    public const string InteractionTextCleared = "interaction-text-cleared";
    public const string InteractionTextMissingText = "interaction-text-missing-text";
    public const string InteractionTextModeUnknown = "interaction-text-mode-unknown";
    public const string InteractionTextRefreshInvalid = "interaction-text-refresh-invalid";
    public const string InteractionTextStyleUnknown = "interaction-text-style-unknown";
    public const string InteractionTextTooLong = "interaction-text-too-long";
    public const string InvalidCap = "invalid-cap";
    public const string InvalidColor = "invalid-color";
    public const string InvalidHealthState = "invalid-health-state";
    public const string InvalidLimb = "invalid-limb";
    public const string InvalidPosition = "invalid-position";
    public const string InventoryInsufficient = "inventory-insufficient";
    public const string ItemBlockMissing = "item-block-missing";
    public const string ItemModeMissing = "item-mode-missing";
    public const string ItemModeUnknown = "item-mode-unknown";
    public const string ItemPoseInvalid = "item-pose-invalid";
    public const string ItemPositionNoCourseNode = "item-position-no-course-node";
    public const string ItemRemoveLevelItemUnsupported = "item-remove-level-item-unsupported";
    public const string ItemRemoveNotGone = "item-remove-not-gone";
    public const string ItemRemoveTargetMissing = "item-remove-target-missing";
    public const string ItemRemoved = "item-removed";
    public const string ItemReplicatorUnavailable = "item-replicator-unavailable";
    public const string ItemResourceRequired = "item-resource-required";
    public const string ItemResourceUnresolved = "item-resource-unresolved";
    public const string ItemSlotUnsupported = "item-slot-unsupported";
    public const string ItemSpawnRefused = "item-spawn-refused";
    public const string ItemSpawnResultUnavailable = "item-spawn-result-unavailable";
    public const string ItemSpawned = "item-spawned";
    public const string ItemsNotReady = "items-not-ready";
    public const string LevelEventIssued = "level-event-issued";
    public const string LevelEventPresented = "level-event-presented";
    public const string LevelEventUnavailable = "level-event-unavailable";
    public const string LightBrightnessInvalid = "light-brightness-invalid";
    public const string LightCategoryUnsupported = "light-category-unsupported";
    public const string LightColorInvalid = "light-color-invalid";
    public const string LightColorLedgerFull = "light-color-ledger-full";
    public const string LightColorLedgerUnavailable = "light-color-ledger-unavailable";
    public const string LightColorNoLights = "light-color-no-lights";
    public const string LightColorRequired = "light-color-required";
    public const string LightColorScheduled = "light-color-scheduled";
    public const string LightTransitionInvalid = "light-transition-invalid";
    public const string LightingExpeditionArgumentUnsupported = "lighting-expedition-argument-unsupported";
    public const string LightingModeUnsupported = "lighting-mode-unsupported";
    public const string LightingNativePending = "lighting-native-pending";
    public const string LightingScopeUnsupported = "lighting-scope-unsupported";
    public const string LimbIdAmbiguous = "limb-id-ambiguous";
    public const string LimbIdOutOfRange = "limb-id-out-of-range";
    public const string LimbMultiplierInvalid = "limb-multiplier-invalid";
    public const string LimbTypeInvalid = "limb-type-invalid";
    public const string LimbUnavailable = "limb-unavailable";
    public const string LimbUnsupported = "limb-unsupported";
    public const string MapRuntimeHostMissing = "map-runtime-host-missing";
    public const string MapSessionUnavailable = "map-session-unavailable";
    public const string MapStateInteractionPart = "map-state-interaction-part";
    public const string MapStateReadbackPending = "map-state-readback-pending";
    public const string MapStateUnknownInteraction = "map-state-unknown-interaction";
    public const string MapStateUnknownOperation = "map-state-unknown-operation";
    public const string MapStateUnsupportedRecipient = "map-state-unsupported-recipient";
    public const string MarkerBackgroundInvalid = "marker-background-invalid";
    public const string MarkerBackgroundShaderUnavailable = "marker-background-shader-unavailable";
    public const string MarkerCameraUnavailable = "marker-camera-unavailable";
    public const string MarkerColorInvalid = "marker-color-invalid";
    public const string MarkerContentRequired = "marker-content-required";
    public const string MarkerDurationInvalid = "marker-duration-invalid";
    public const string MarkerEnabledRequired = "marker-enabled-required";
    public const string MarkerFacingInvalid = "marker-facing-invalid";
    public const string MarkerHidden = "marker-hidden";
    public const string MarkerIconShaderUnavailable = "marker-icon-shader-unavailable";
    public const string MarkerIconUnavailable = "marker-icon-unavailable";
    public const string MarkerInstanceFilterUnsupported = "marker-instance-filter-unsupported";
    public const string MarkerLayerUnavailable = "marker-layer-unavailable";
    public const string MarkerObjectUnavailable = "marker-object-unavailable";
    public const string MarkerPlaced = "marker-placed";
    public const string MarkerPlacementRefused = "marker-placement-refused";
    public const string MarkerPointScopeRequired = "marker-point-scope-required";
    public const string MarkerPositionInvalid = "marker-position-invalid";
    public const string MarkerQueryBudget = "marker-query-budget";
    public const string MarkerRotationInvalid = "marker-rotation-invalid";
    public const string MarkerShown = "marker-shown";
    public const string MarkerSizeInvalid = "marker-size-invalid";
    public const string MarkerStyleInvalid = "marker-style-invalid";
    public const string MarkerStyleStateUnavailable = "marker-style-state-unavailable";
    public const string MarkerTargetRequired = "marker-target-required";
    public const string MarkerTargetUnavailable = "marker-target-unavailable";
    public const string MarkerTextInvalid = "marker-text-invalid";
    public const string MarkerTextMustBeSingleLine = "marker-text-must-be-single-line";
    public const string MarkerTextUnavailable = "marker-text-unavailable";
    public const string MarkerUnplaced = "marker-unplaced";
    public const string MissingField = "missing-field";
    public const string MissingGlueReceiver = "missing-glue-receiver";
    public const string MissingHealthReceiver = "missing-health-receiver";
    public const string MissingInfectionReceiver = "missing-infection-receiver";
    public const string MissingLocomotion = "missing-locomotion";
    public const string MissingPhaseReceiver = "missing-phase-receiver";
    public const string ModelPositionUpdated = "model-position-updated";
    public const string ModelRotationUpdated = "model-rotation-updated";
    public const string ModelScaleUpdated = "model-scale-updated";
    public const string ModelTextLanguageInvalid = "model-text-language-invalid";
    public const string ModelTextMissing = "model-text-missing";
    public const string ModelTextModelKind = "model-text-model-kind";
    public const string ModelTextModelStale = "model-text-model-stale";
    public const string ModelTextReadbackMismatch = "model-text-readback-mismatch";
    public const string ModelTextReadbackUnavailable = "model-text-readback-unavailable";
    public const string ModelTransformAxisRequired = "model-transform-axis-required";
    public const string ModelTransformCommitFailed = "model-transform-commit-failed";
    public const string ModelTransformDurationInvalid = "model-transform-duration-invalid";
    public const string ModelTransformModeInvalid = "model-transform-mode-invalid";
    public const string ModelTransformTargetMissing = "model-transform-target-missing";
    public const string ModelTransformValueInvalid = "model-transform-value-invalid";
    public const string ModificationUnknown = "modification-unknown";
    public const string ModifierBudget = "modifier-budget";
    public const string ModifierIdExhausted = "modifier-id-exhausted";
    public const string ModifierNoEffect = "modifier-no-effect";
    public const string ModifierReadbackUnavailable = "modifier-readback-unavailable";
    public const string ModuleUnregistered = "module-unregistered";
    public const string NativeClearException = "native-clear-exception";
    public const string NativeCommitException = "native-commit-exception";
    public const string NavigationUnavailable = "navigation-unavailable";
    public const string NoHealthChange = "no-health-change";
    public const string NoHealthLeft = "no-health-left";
    public const string NoHitreactEntry = "no-hitreact-entry";
    public const string NoKnockdownState = "no-knockdown-state";
    public const string NoRecipients = "no-recipients";
    public const string NoTargets = "no-targets";
    public const string NoiseNodeUnavailable = "noise-node-unavailable";
    public const string NoiseRadiusEmpty = "noise-radius-empty";
    public const string NoiseTypeUnsupported = "noise-type-unsupported";
    public const string NotAPhaseReceiver = "not-a-phase-receiver";
    public const string NotAlive = "not-alive";
    public const string NotDowned = "not-downed";
    public const string NotIdle = "not-idle";
    public const string ObjectiveChainCompletionUnconfirmed = "objective-chain-completion-unconfirmed";
    public const string ObjectiveDiscoverIssued = "objective-discover-issued";
    public const string ObjectiveEntryInvalid = "objective-entry-invalid";
    public const string ObjectiveEventStepUnsupported = "objective-event-step-unsupported";
    public const string ObjectiveExitWaveIssued = "objective-exit-wave-issued";
    public const string ObjectiveExtraTimeIssued = "objective-extra-time-issued";
    public const string ObjectiveExtraTimeUnsupported = "objective-extra-time-unsupported";
    public const string ObjectiveItemIdUnsupported = "objective-item-id-unsupported";
    public const string ObjectiveItemSolvedIssued = "objective-item-solved-issued";
    public const string ObjectiveLayerScopeRequired = "objective-layer-scope-required";
    public const string ObjectiveLayerUnknown = "objective-layer-unknown";
    public const string ObjectiveLevelUnavailable = "objective-level-unavailable";
    public const string ObjectivePhaseIssued = "objective-phase-issued";
    public const string ObjectivePhaseUnknown = "objective-phase-unknown";
    public const string ObjectivePriorityInvalid = "objective-priority-invalid";
    public const string ObjectiveProgressIssued = "objective-progress-issued";
    public const string ObjectiveReactorNotWaiting = "objective-reactor-not-waiting";
    public const string ObjectiveReactorTargetAmbiguous = "objective-reactor-target-ambiguous";
    public const string ObjectiveReactorVerifyUnconfirmed = "objective-reactor-verify-unconfirmed";
    public const string ObjectiveReactorWaveOutOfRange = "objective-reactor-wave-out-of-range";
    public const string ObjectiveReactorWaveTableUnavailable = "objective-reactor-wave-table-unavailable";
    public const string ObjectiveReactorWaveUnconfirmed = "objective-reactor-wave-unconfirmed";
    public const string ObjectiveSolveOnDeathIssued = "objective-solve-on-death-issued";
    public const string ObjectiveStartIssued = "objective-start-issued";
    public const string ObjectiveStateUnknown = "objective-state-unknown";
    public const string ObjectiveStepsInvalid = "objective-steps-invalid";
    public const string ObjectiveSubObjectiveIssued = "objective-sub-objective-issued";
    public const string ObjectiveSubObjectiveUnknown = "objective-sub-objective-unknown";
    public const string ObjectiveSubObjectiveUnsupported = "objective-sub-objective-unsupported";
    public const string ObjectiveTargetShapeUnsupported = "objective-target-shape-unsupported";
    public const string ObjectiveTargetUnsupported = "objective-target-unsupported";
    public const string ObjectiveTextNativeUnavailable = "objective-text-native-unavailable";
    public const string ObjectiveTextPairInvalid = "objective-text-pair-invalid";
    public const string ObjectiveTextRequired = "objective-text-required";
    public const string ObjectiveTimedRoundNotRunning = "objective-timed-round-not-running";
    public const string ObjectiveTimerIssued = "objective-timer-issued";
    public const string ObjectiveTimerOperationUnknown = "objective-timer-operation-unknown";
    public const string ObjectiveTimerSecondsInvalid = "objective-timer-seconds-invalid";
    public const string ObjectiveUnavailable = "objective-unavailable";
    public const string ObjectiveUnknownTarget = "objective-unknown-target";
    public const string ObjectiveWaveState = "objective-wave-state";
    public const string ObjectiveWinConditionIssued = "objective-win-condition-issued";
    public const string ObjectiveWorldStale = "objective-world-stale";
    public const string OperationUnsupported = "operation-unsupported";
    public const string OrderRequested = "order-requested";
    public const string OrderUnsupported = "order-unsupported";
    public const string OriginUnsupported = "origin-unsupported";
    public const string OverhealPolicyUnsupported = "overheal-policy-unsupported";
    public const string OverrideApplied = "override-applied";
    public const string OverrideBlockMissing = "override-block-missing";
    public const string OverrideBudget = "override-budget";
    public const string OverrideFieldUnknown = "override-field-unknown";
    public const string OverrideRestoreUnconfirmed = "override-restore-unconfirmed";
    public const string OverrideWriteFailed = "override-write-failed";
    public const string OverrideWriteRolledBack = "override-write-rolled-back";
    public const string OverrideWriteUnconfirmed = "override-write-unconfirmed";
    public const string OwnerCancelFailed = "owner-cancel-failed";
    public const string OwnerCancelPending = "owner-cancel-pending";
    public const string OwnerNotAddressed = "owner-not-addressed";
    public const string OwnerUnsupportedReceiver = "owner-unsupported-receiver";
    public const string ParameterInvalid = "parameter-invalid";
    public const string Partial = "partial";
    public const string PhaseMismatch = "phase-mismatch";
    public const string PhaseOutOfRange = "phase-out-of-range";
    public const string PlayerDirectoryMissing = "player-directory-missing";
    public const string PlayerHealException = "player-heal-exception";
    public const string PlayerHealingMissing = "player-healing-missing";
    public const string PlayerSpeakerUnsupported = "player-speaker-unsupported";
    public const string PlayerTextLanguageMissing = "player-text-language-missing";
    public const string PlayerTextLanguageUnavailable = "player-text-language-unavailable";
    public const string PointLightInvalidInput = "point-light-invalid-input";
    public const string PointLightPlayed = "point-light-played";
    public const string PointLightPoolFull = "point-light-pool-full";
    public const string PolicyUnsupported = "policy-unsupported";
    public const string PowerCut = "power-cut";
    public const string PowerEnabledRequired = "power-enabled-required";
    public const string PowerEnvironmentUnavailable = "power-environment-unavailable";
    public const string PowerRestored = "power-restored";
    public const string PowerTargetUnsupported = "power-target-unsupported";
    public const string PowerZoneMissing = "power-zone-missing";
    public const string PrecisionMultiOutOfRange = "precision-multi-out-of-range";
    public const string PrecisionUnsupported = "precision-unsupported";
    public const string PreflightException = "preflight-exception";
    public const string ProfileApplied = "profile-applied";
    public const string ProfileDurationInvalid = "profile-duration-invalid";
    public const string ProfileResourceUnsupported = "profile-resource-unsupported";
    public const string ProfileUnknown = "profile-unknown";
    public const string ProfileWriteRefused = "profile-write-refused";
    public const string ProjectileCountOutOfRange = "projectile-count-out-of-range";
    public const string ProjectileProfileUnknown = "projectile-profile-unknown";
    public const string ProjectileSpawnUnavailable = "projectile-spawn-unavailable";
    public const string ProjectileSpawnUnconfirmed = "projectile-spawn-unconfirmed";
    public const string ProjectileSpreadOutOfRange = "projectile-spread-out-of-range";
    public const string PushSubmittedUnobserved = "push-submitted-unobserved";
    public const string QuantityOutOfRange = "quantity-out-of-range";
    public const string QuantizationFailed = "quantization-failed";
    public const string RadiusMinOutOfRange = "radius-min-out-of-range";
    public const string RadiusOutOfRange = "radius-out-of-range";
    public const string RangeOutOfRange = "range-out-of-range";
    public const string ReactionUnsupported = "reaction-unsupported";
    public const string ReadbackException = "readback-exception";
    public const string ReadbackUnconfirmed = "readback-unconfirmed";
    public const string RecallSentryNonePlaced = "recall-sentry-none-placed";
    public const string RecallSentrySourceUnavailable = "recall-sentry-source-unavailable";
    public const string RecallSentryUnconfirmed = "recall-sentry-unconfirmed";
    public const string RecallSentryUnresolved = "recall-sentry-unresolved";
    public const string ReceiverChangedDuringCommit = "receiver-changed-during-commit";
    public const string ReceiverIgnoresDamage = "receiver-ignores-damage";
    public const string ReceiverUnavailable = "receiver-unavailable";
    public const string RecipientNotLocal = "recipient-not-local";
    public const string ReloadRefused = "reload-refused";
    public const string RemovalUnseen = "removal-unseen";
    public const string ReplicatorUnavailable = "replicator-unavailable";
    public const string ResourceIdEmpty = "resource-id-empty";
    public const string ResourceUnavailable = "resource-unavailable";
    public const string ReviveNotObserved = "revive-not-observed";
    public const string RevivePolicyUnsupported = "revive-policy-unsupported";
    public const string RotationMissing = "rotation-missing";
    public const string RuntimeNotReady = "runtime-not-ready";
    public const string ScaleOutOfRange = "scale-out-of-range";
    public const string ScanCompleted = "scan-completed";
    public const string ScanOperationUnknown = "scan-operation-unknown";
    public const string ScanReset = "scan-reset";
    public const string ScanResourceMissing = "scan-resource-missing";
    public const string ScanStarted = "scan-started";
    public const string ScreenLiquidApplied = "screen-liquid-applied";
    public const string ScreenLiquidNotApplied = "screen-liquid-not-applied";
    public const string ScreenLiquidPresetRequired = "screen-liquid-preset-required";
    public const string ScreenLiquidPresetUnknown = "screen-liquid-preset-unknown";
    public const string ScreenLiquidViewerUnsupported = "screen-liquid-viewer-unsupported";
    public const string ShotRuleAimUnresolved = "shot-rule-aim-unresolved";
    public const string ShotRuleCapacity = "shot-rule-capacity";
    public const string ShotRuleDurationInvalid = "shot-rule-duration-invalid";
    public const string ShotRuleWeaponNotHitscan = "shot-rule-weapon-not-hitscan";
    public const string SleepPolicyUnsupported = "sleep-policy-unsupported";
    public const string SleepUnseen = "sleep-unseen";
    public const string SlotOccupied = "slot-occupied";
    public const string SoundClipPlayed = "sound-clip-played";
    public const string SoundFollowing = "sound-following";
    public const string SoundIdRequired = "sound-id-required";
    public const string SoundPlayedAtPoint = "sound-played-at-point";
    public const string SoundPositionFilterConflict = "sound-position-filter-conflict";
    public const string SoundPositionInvalid = "sound-position-invalid";
    public const string SoundSubtitleTooLong = "sound-subtitle-too-long";
    public const string SourceChangedDuringCommit = "source-changed-during-commit";
    public const string SourceContextUnavailable = "source-context-unavailable";
    public const string SourceFilterInvalid = "source-filter-invalid";
    public const string SourceFilterUnavailable = "source-filter-unavailable";
    public const string SourceInvalid = "source-invalid";
    public const string SourceMissing = "source-missing";
    public const string SourcePositionUnavailable = "source-position-unavailable";
    public const string SpeedOutOfRange = "speed-out-of-range";
    public const string StaggerImmune = "stagger-immune";
    public const string StaggerMultiOutOfRange = "stagger-multi-out-of-range";
    public const string StaggerUnsupported = "stagger-unsupported";
    public const string StaleEntity = "stale-entity";
    public const string StaleHandle = "stale-handle";
    public const string StaleOrUnsupportedInstigator = "stale-or-unsupported-instigator";
    public const string StaleOrUnsupportedSource = "stale-or-unsupported-source";
    public const string StaleSourceFilter = "stale-source-filter";
    public const string StaminaChanged = "stamina-changed";
    public const string StaminaCombatCostRequiresSpend = "stamina-combat-cost-requires-spend";
    public const string StateBaselineUnavailable = "state-baseline-unavailable";
    public const string StateChangedBeforeCommit = "state-changed-before-commit";
    public const string StationaryChanged = "stationary-changed";
    public const string StationaryEnabledRequired = "stationary-enabled-required";
    public const string StationaryEnemyDead = "stationary-enemy-dead";
    public const string StationaryStateUnavailable = "stationary-state-unavailable";
    public const string StrengthOutOfRange = "strength-out-of-range";
    public const string StrengthUnsupported = "strength-unsupported";
    public const string SuccessScreenEmpty = "success-screen-empty";
    public const string SuccessScreenMusicInvalid = "success-screen-music-invalid";
    public const string SuccessScreenUnavailable = "success-screen-unavailable";
    public const string SuccessScreenViewerRemote = "success-screen-viewer-remote";
    public const string SuccessScreenWritten = "success-screen-written";
    public const string SwitchUnsupported = "switch-unsupported";
    public const string TargetHasNoBackpack = "target-has-no-backpack";
    public const string TargetNotAPlayer = "target-not-a-player";
    public const string TargetUnavailable = "target-unavailable";
    public const string TeammateOverheadMissing = "teammate-overhead-missing";
    public const string TeammateOverheadUnavailable = "teammate-overhead-unavailable";
    public const string TerminalAwake = "terminal-awake";
    public const string TerminalCommandEmpty = "terminal-command-empty";
    public const string TerminalCommandNotAllowed = "terminal-command-not-allowed";
    public const string TerminalCommandSent = "terminal-command-sent";
    public const string TerminalCommandUnknown = "terminal-command-unknown";
    public const string TerminalContentCommandAbsent = "terminal-content-command-absent";
    public const string TerminalContentCommandAddedRecorded = "terminal-content-command-added-recorded";
    public const string TerminalContentCommandAlreadyHidden = "terminal-content-command-already-hidden";
    public const string TerminalContentCommandAlreadyShown = "terminal-content-command-already-shown";
    public const string TerminalContentCommandConflict = "terminal-content-command-conflict";
    public const string TerminalContentCommandHidden = "terminal-content-command-hidden";
    public const string TerminalContentCommandNameInvalid = "terminal-content-command-name-invalid";
    public const string TerminalContentCommandPresentRecorded = "terminal-content-command-present-recorded";
    public const string TerminalContentCommandRemoved = "terminal-content-command-removed";
    public const string TerminalContentCommandShown = "terminal-content-command-shown";
    public const string TerminalContentKindUnknown = "terminal-content-kind-unknown";
    public const string TerminalContentLogAbsentRecorded = "terminal-content-log-absent-recorded";
    public const string TerminalContentLogAddedRecorded = "terminal-content-log-added-recorded";
    public const string TerminalContentLogBodyRequired = "terminal-content-log-body-required";
    public const string TerminalContentLogConflict = "terminal-content-log-conflict";
    public const string TerminalContentLogHiddenRecorded = "terminal-content-log-hidden-recorded";
    public const string TerminalContentLogPresentRecorded = "terminal-content-log-present-recorded";
    public const string TerminalContentLogRemovedRecorded = "terminal-content-log-removed-recorded";
    public const string TerminalContentLogShownRecorded = "terminal-content-log-shown-recorded";
    public const string TerminalContentLogTableUnavailable = "terminal-content-log-table-unavailable";
    public const string TerminalContentNameRequired = "terminal-content-name-required";
    public const string TerminalContentNumberRequired = "terminal-content-number-required";
    public const string TerminalContentOperationUnknown = "terminal-content-operation-unknown";
    public const string TerminalContentRuleUnknown = "terminal-content-rule-unknown";
    public const string TerminalContentVisibilityUnconfirmed = "terminal-content-visibility-unconfirmed";
    public const string TerminalContentWriteUnconfirmed = "terminal-content-write-unconfirmed";
    public const string TerminalIdentityMismatch = "terminal-identity-mismatch";
    public const string TerminalInterpreterUnavailable = "terminal-interpreter-unavailable";
    public const string TerminalLedgerFull = "terminal-ledger-full";
    public const string TerminalLedgerUnavailable = "terminal-ledger-unavailable";
    public const string TerminalLinePrintedRecorded = "terminal-line-printed-recorded";
    public const string TerminalManagerUnavailable = "terminal-manager-unavailable";
    public const string TerminalSeverityUnknown = "terminal-severity-unknown";
    public const string TerminalSleeping = "terminal-sleeping";
    public const string TerminalTextEmpty = "terminal-text-empty";
    public const string TerminalUnavailable = "terminal-unavailable";
    public const string TextLanguageChanged = "text-language-changed";
    public const string TextLanguageInvalid = "text-language-invalid";
    public const string TextLanguageReadbackMismatch = "text-language-readback-mismatch";
    public const string TextLanguageUnavailable = "text-language-unavailable";
    public const string TextResourceMissing = "text-resource-missing";
    public const string TextStyleEmpty = "text-style-empty";
    public const string TextStyleInvalid = "text-style-invalid";
    public const string TextStyleNotShown = "text-style-not-shown";
    public const string TooManyTargets = "too-many-targets";
    public const string TransitionRestarted = "transition-restarted";
    public const string TransitionStarted = "transition-started";
    public const string TriggerZoneInput = "trigger-zone-input";
    public const string TriggerZoneMissing = "trigger-zone-missing";
    public const string TriggerZoneRouteMissing = "trigger-zone-route-missing";
    public const string UnexpectedArrivalToleranceReadback = "unexpected-arrival-tolerance-readback";
    public const string UnexpectedGlueReadback = "unexpected-glue-readback";
    public const string UnexpectedGoalReadback = "unexpected-goal-readback";
    public const string UnexpectedHealthReadback = "unexpected-health-readback";
    public const string UnexpectedHealthRise = "unexpected-health-rise";
    public const string UnexpectedInfectionReadback = "unexpected-infection-readback";
    public const string UnexpectedLimbReadback = "unexpected-limb-readback";
    public const string UnexpectedPhaseReadback = "unexpected-phase-readback";
    public const string UnexpectedReactionReadback = "unexpected-reaction-readback";
    public const string UnexpectedSpeedReadback = "unexpected-speed-readback";
    public const string UnexpectedStateReadback = "unexpected-state-readback";
    public const string UnsupportedRecipient = "unsupported-recipient";
    public const string VectorInvalid = "vector-invalid";
    public const string VisibilityUnsupported = "visibility-unsupported";
    public const string VoiceIdRequired = "voice-id-required";
    public const string VolumeOutOfRange = "volume-out-of-range";
    public const string VolumePlaced = "volume-placed";
    public const string VolumePlacedUndrawn = "volume-placed-undrawn";
    public const string WakeDirectionInvalid = "wake-direction-invalid";
    public const string WakeDirectionUnavailable = "wake-direction-unavailable";
    public const string WakeLockChanged = "wake-lock-changed";
    public const string WakeLockEnabledRequired = "wake-lock-enabled-required";
    public const string WakeLockEnemyDead = "wake-lock-enemy-dead";
    public const string WakeLockStateUnavailable = "wake-lock-state-unavailable";
    public const string WakeLocked = "wake-locked";
    public const string WakeReceiverMissing = "wake-receiver-missing";
    public const string WakeUnseen = "wake-unseen";
    public const string WarpNotObserved = "warp-not-observed";
    public const string WarpStateRefused = "warp-state-refused";
    public const string WaveCourseNodeUnavailable = "wave-course-node-unavailable";
    public const string WaveHandleMissing = "wave-handle-missing";
    public const string WaveHostAmbiguous = "wave-host-ambiguous";
    public const string WaveHostCompleted = "wave-host-completed";
    public const string WaveHostReferenceUnavailable = "wave-host-reference-unavailable";
    public const string WaveMastermindUnavailable = "wave-mastermind-unavailable";
    public const string WaveMemberRefused = "wave-member-refused";
    public const string WaveRejectedByMastermind = "wave-rejected-by-mastermind";
    public const string WaveRequestUnavailable = "wave-request-unavailable";
    public const string WaveResourceMissing = "wave-resource-missing";
    public const string WaveResourceNotWave = "wave-resource-not-wave";
    public const string WaveStartAlreadyStarted = "wave-start-already-started";
    public const string WaveStartNotObserved = "wave-start-not-observed";
    public const string WaveStarted = "wave-started";
    public const string WaveStopNotObserved = "wave-stop-not-observed";
    public const string WaveStopped = "wave-stopped";
    public const string WeaponDebugSourceUnavailable = "weapon-debug-source-unavailable";
    public const string WeaponModeUnsupported = "weapon-mode-unsupported";
    public const string WeaponProfileSourceUnavailable = "weapon-profile-source-unavailable";
    public const string WeaponRateBaseUndefined = "weapon-rate-base-undefined";
    public const string WeaponRateUnrepresentable = "weapon-rate-unrepresentable";
    public const string WorldEventConditionInvalid = "world-event-condition-invalid";
    public const string WorldEventConditionTargetInvalid = "world-event-condition-target-invalid";
    public const string WorldEventConditionUnavailable = "world-event-condition-unavailable";
    public const string WorldEventConditionUnconfirmed = "world-event-condition-unconfirmed";
    public const string WorldEventObjectFilterRequired = "world-event-object-filter-required";
    public const string WorldEventObjectFilterTooLong = "world-event-object-filter-too-long";
    public const string WorldEventSolvedInvalid = "world-event-solved-invalid";
    public const string WorldLabelNotAddressed = "world-label-not-addressed";
    public const string WouldOverheal = "would-overheal";
}
