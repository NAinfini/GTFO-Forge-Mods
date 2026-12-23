using ForgeCore;

namespace ForgeSkin.Format;

public readonly record struct HitAction(IntPtr Item, float DamageDelta, int KillDelta, Trigger? Show, uint? EnemyType, bool AddWear = false)
{
    public bool ForItem => Item != IntPtr.Zero;
}

/// <summary>Routes ForgeCore own-hit predictions, corrections and settlements to the player total and, only when attributed to an
/// original request, to that item's counters, hit/kill presentation and persistent wear.</summary>
public static class HitAttribution
{
    public static float ApplyTotal(float total, float delta) => Math.Max(0f, total + delta);

    public static void ApplyItem(ref float damage, ref int kills, in HitAction action)
    {
        if (!action.ForItem) return;
        damage = Math.Max(0f, damage + action.DamageDelta);
        kills = Math.Max(0, kills + action.KillDelta);
    }

    public static HitAction Predicted(float damage, bool kill, uint enemyType, bool confirmable, IntPtr item, ref float totalDamage)
    {
        float counted = confirmable ? damage : 0f;
        totalDamage = ApplyTotal(totalDamage, counted);
        if (item == IntPtr.Zero) return default;
        return new HitAction(item, counted, confirmable && kill ? 1 : 0, kill ? Trigger.Kill : Trigger.Hit, kill && enemyType != 0 ? enemyType : null);
    }

    public static HitAction Corrected(float damageDelta, int killDelta, bool showKill, bool showHit, uint enemyType, IntPtr item, OwnHitAttribution attribution, ref float totalDamage)
    {
        totalDamage = ApplyTotal(totalDamage, damageDelta);
        if (attribution != OwnHitAttribution.Request || item == IntPtr.Zero) return default;
        Trigger? show = showKill ? Trigger.Kill : showHit ? Trigger.Hit : null;
        return new HitAction(item, damageDelta, killDelta, show, showKill && enemyType != 0 ? enemyType : null);
    }

    public static HitAction Settled(bool killed, IntPtr item, OwnHitAttribution attribution)
    {
        if (!killed || attribution != OwnHitAttribution.Request || item == IntPtr.Zero) return default;
        return new HitAction(item, 0f, 0, null, null, AddWear: true);
    }
}
