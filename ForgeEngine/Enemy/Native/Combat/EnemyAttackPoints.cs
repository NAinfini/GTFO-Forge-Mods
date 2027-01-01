using Enemies;
using ForgeVisual;
using UnityEngine;

namespace ForgeEnemy.Native;

/// <summary>What a body cannot do for the attacks its author gave it.</summary>
[System.Flags]
internal enum AttackGap
{
    None = 0,
    /// <summary>The Kraken's shots fire without their charge-up effect: no Kraken head.</summary>
    KrakenHead = 1,
    /// <summary>The pounce does nothing: not a snatcher.</summary>
    PounceBody = 2,
    /// <summary>The attacks besides the pounce are never used: a snatcher.</summary>
    SnatcherOnlyPounces = 4
}

/// <summary>
/// The points of a body its attacks start from. Every attack reads them from the body's <c>EnemyModelRefs</c> without a
/// null check (build 20403457: the tentacles' LateSetup and head/chest loss, the projectile shooters' Setup and
/// FireEnd, the scout feelers, the hand strike), and a body only carries those its own vanilla attacks use: the shooters,
/// the birther and the pouncer have no tentacle point, all but the tanks no second and third one, the pouncer no point at
/// all. An attack moved onto such a body threw on every blow, so the missing points are added to the generated prefab.
/// A point the body has is never touched, and none of these is read by an attack that worked before.
///
/// Two attacks need more than those points, and both sit on the generated prefab already:
/// - the Kraken's shots (<c>EAB_ProjectileShooterSquidBoss.TriggerRoutine</c>) play their charge-up on the Kraken's own head
///   (<c>SquidBossHeadController</c>), which no other body has;
/// - the striker's door break (<c>EAB_Tentacle.Setup</c>) starts from a bone named <c>Head</c>, which the flyers and the Kraken lack.
///
/// The snatcher's pounce cannot be moved: <c>EAB_PouncerDashAttack.Trigger</c> is empty and the leap is the snatcher's own behaviour
/// (<c>PouncerBehaviour</c>), which in turn never uses an attack slot. Both ways round are named (<see cref="AttackGap"/>).
/// </summary>
internal static class EnemyAttackPoints
{
    /// <summary>The direction, in the body's own space, of the tentacle point on the head of every vanilla striker; a
    /// shooter's fire point looks sideways, and a tentacle leaves along its point's forward axis.</summary>
    private static readonly Vector3 TentacleForward = new(0f, 0.59f, 0.81f);

    /// <summary>Neither of the game's two head effects (0 artillery, 1 mouth): the charge waits its time and fires without one.</summary>
    private const EAB_ProjectileShooterSquidBoss.Visuals NoHeadEffect = (EAB_ProjectileShooterSquidBoss.Visuals)(-1);

    /// <summary>Fills in what the prefab's attacks need, and says what this body cannot do for them.</summary>
    internal static AttackGap Fill(GameObject? prefab)
    {
        var refs = prefab != null ? prefab.GetComponentInChildren<EnemyModelRefs>(true) : null;
        if (refs == null) return AttackGap.None;
        var body = refs.transform;
        var mouth = First(refs.m_shooterFireAlign, refs.m_tentacleAlign, refs.m_headBone) ?? Models.Find(body, "Head") ?? body;

        if (refs.m_tentacleAlign == null) refs.m_tentacleAlign = Tentacle(body, mouth);
        // The tanks carry these two on the right and the left shoulder.
        if (refs.m_tentacleAlign2 == null) refs.m_tentacleAlign2 = Tentacle(body, mouth, refs.m_rightArmBone);
        if (refs.m_tentacleAlign3 == null) refs.m_tentacleAlign3 = Tentacle(body, mouth, refs.m_leftArmBone);
        if (refs.m_shooterFireAlign == null) refs.m_shooterFireAlign = refs.m_tentacleAlign;
        if (refs.m_tentacleAlignNoHead == null) refs.m_tentacleAlignNoHead = refs.m_tentacleAlign;
        if (refs.m_tentacleAlignNoChest == null) refs.m_tentacleAlignNoChest = refs.m_tentacleAlignNoHead;
        if (refs.m_detectAbilityAlign == null) refs.m_detectAbilityAlign = mouth;
        if (refs.m_leftHandBone == null) refs.m_leftHandBone = First(refs.m_leftArmBone) ?? mouth;
        if (refs.m_rightHandBone == null) refs.m_rightHandBone = First(refs.m_rightArmBone) ?? mouth;

        foreach (var strike in prefab!.GetComponentsInChildren<EAB_Tentacle>(true))
            if (strike.m_activeAlign == null) strike.m_activeAlign = refs.m_tentacleAlign;
        return FitKrakenShots(prefab) | PounceGap(prefab);
    }

    private static AttackGap PounceGap(GameObject prefab)
    {
        if (prefab.GetComponentInChildren<PouncerBehaviour>(true) == null)
            return prefab.GetComponentInChildren<EAB_PouncerDashAttack>(true) != null ? AttackGap.PounceBody : AttackGap.None;
        foreach (var attack in prefab.GetComponentsInChildren<EnemyAbility>(true))
            if (attack.TryCast<EAB_PouncerDashAttack>() == null && attack.TryCast<EAB_DoorBreakerStriker>() == null
                && attack.TryCast<EAB_DoorBreakerShooter>() == null) return AttackGap.SnatcherOnlyPounces;
        return AttackGap.None;
    }

    private static AttackGap FitKrakenShots(GameObject prefab)
    {
        var shots = prefab.GetComponentsInChildren<EAB_ProjectileShooterSquidBoss>(true);
        if (shots.Length == 0) return AttackGap.None;
        var headless = prefab.GetComponentInChildren<SquidBossHeadController>(true) == null;
        foreach (var shot in shots)
        {
            if (headless) shot.m_bossHeadVisuals = NoHeadEffect;
            // The body's shooter state fires only an EAB_ProjectileShooter and throws on this class. The game's own Kraken attacks
            // all skip that state; four unused prefabs (the light attacks) do not, and could never fire on any body.
            shot.m_ignoreLocomotion = true;
        }
        return headless ? AttackGap.KrakenHead : AttackGap.None;
    }

    private static Transform? First(params Transform?[] points)
    {
        foreach (var point in points)
            if (point != null) return point;
        return null;
    }

    /// <summary>A tentacle point at the mouth, or where the upper arm starts but held by the shoulder, so a swinging arm
    /// does not turn it.</summary>
    private static Transform Tentacle(Transform body, Transform mouth, Transform? arm = null)
    {
        var point = new GameObject("ForgeTentacleAlign").transform;
        point.SetParent(arm != null && arm.parent != null ? arm.parent : mouth, false);
        if (arm != null) point.position = arm.position;
        point.rotation = body.rotation * Quaternion.LookRotation(TentacleForward);
        return point;
    }
}
