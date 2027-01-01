using System;
using HarmonyLib;
using Player;

namespace ForgeCore;

/// <summary>The one special ammunition redirect for every lent gun (<see cref="SpecialSlot"/>): while the local player's own special
/// weapon is away, the game's own special pickup runs against its kept pool (the slot's pool is swapped for it around the call and
/// put back after), so the own weapon is refilled by the game's own amounts and cap and a lent gun never is. Other players' storage,
/// primary and tool pickups are the game's own. Put on by <see cref="Gear.SpecialSlot"/> the first time it is used, or when another
/// player says their kept weapon takes rounds.</summary>
internal static class SpecialSlotHooks
{
    /// <summary>What the game does not sync about a player's ammunition: whether rounds are still taken by a weapon kept out of the
    /// slot. Each player tells the others when that changes (ForgeCore's per-player state: a player who joins later is sent it too), so
    /// their ammunition packs can be used on that player. A player whose ForgeCore has no such channel keeps the game's own answer.</summary>
    private struct AmmoNeed { public byte Special; }

    private const string Channel = "NAinfini.ForgeCore.Gear";
    private static PlayerStateSlot<AmmoNeed>? _needs;

    internal static void Open()
    {
        try
        {
            _needs = Net.Open(Channel).PlayerState<AmmoNeed>("ammo-need");
            // The one giving may run no mod that uses the slot: the ask is patched once somebody says it needs rounds.
            _needs.Changed += static (_, present) => { if (present) Patches.Ensure(Modules.SpecialSlot, typeof(SpecialSlotHooks)); };
            // A new level or a recalled checkpoint drops every player's state, this player's own included.
            Net.WorldChanged += static _ => Tell();
            SpecialSlot.Local.Changed += Tell;
        }
        catch (Exception error)
        {
            _needs = null;
            Plugin.Logger.Error("core-telling-own-special-weapons-need-failed", "Teammates cannot be told that a kept special weapon needs ammunition: " + error);
        }
    }

    /// <summary>Sends the local player's answer when it differs from the last one sent; the same answer sends nothing.</summary>
    private static void Tell()
    {
        try
        {
            var own = SpecialSlot.Local.RedirectsRefill ? SpecialSlot.Local.Own : null;
            var storage = own == null ? null : PlayerBackpackManager.LocalBackpack?.AmmoStorage;
            if (storage != null && own!.Pool < storage.SpecialAmmo.AmmoMaxCap) _needs?.Publish(new AmmoNeed { Special = 1 }, 0f);
            else _needs?.Clear();
        }
        catch (Exception error) { Plugin.Logger.ErrorOnce("core-telling-own-special-weapons-need-failed", "Telling teammates what a kept special weapon needs failed: " + error); }
    }

    [HarmonyPatch(typeof(PlayerAmmoStorage), nameof(PlayerAmmoStorage.PickupAmmo))]
    [HarmonyPrefix]
    private static void PickupPrefix(PlayerAmmoStorage __instance, AmmoType ammoType, out float __state)
    {
        __state = float.NaN;
        try
        {
            if (ammoType != AmmoType.Special || !Redirects(__instance)) return;
            var pool = __instance.SpecialAmmo;
            __state = pool.AmmoInPack;
            pool.AmmoInPack = SpecialSlot.Local.Own!.Pool;
        }
        catch (Exception error) { Plugin.Logger.ErrorOnce("core-redirecting-special-ammunition-pickup-failed", "Redirecting a special ammunition pickup failed: " + error); }
    }

    [HarmonyPatch(typeof(PlayerAmmoStorage), nameof(PlayerAmmoStorage.PickupAmmo))]
    [HarmonyPostfix]
    private static void PickupPostfix(PlayerAmmoStorage __instance, float __state)
    {
        if (float.IsNaN(__state)) return;
        try
        {
            var slot = SpecialSlot.Local;
            var pool = __instance.SpecialAmmo;
            slot.Refilled(pool.AmmoInPack);
            pool.AmmoInPack = __state;
            __instance.UpdateSlotAmmoUI(InventorySlot.GearSpecial);
            PlayerBackpackManager.ForceLocalAmmoStorageUpdate();
        }
        catch (Exception error) { Plugin.Logger.ErrorOnce("core-restoring-slots-ammunition-after-redirected-pickup", "Restoring the slot's ammunition after a redirected pickup failed: " + error); }
    }

    /// <summary>An ammunition pack counts the own special weapon as needing rounds while it is away and its kept pool is not full (the
    /// game would only look at the lent gun's pool in the slot), for the local player by the pool itself and for another player by
    /// what they told. Patched on <c>PlayerBackpackManager.NeedWeaponAmmo</c>, the body every
    /// ask reaches (<c>PlayerAgent.NeedWeaponAmmo</c> jumps to it): it inlines <c>PlayerAmmoStorage.NeedWeaponAmmo</c>, which has no
    /// caller of its own in this build, so a patch there never ran.</summary>
    [HarmonyPatch(typeof(PlayerBackpackManager), nameof(PlayerBackpackManager.NeedWeaponAmmo))]
    [HarmonyPostfix]
    private static void NeedPostfix(SNetwork.SNet_Player player, ref bool __result)
    {
        try
        {
            if (__result || player == null) return;
            if (!player.IsLocal)
            {
                if (_needs != null && _needs.TryGet(player.Lookup, out var need, out _) && need.Special != 0) __result = true;
                return;
            }
            var storage = PlayerBackpackManager.LocalBackpack?.AmmoStorage;
            if (storage == null || !Redirects(storage)) return;
            if (SpecialSlot.Local.Own!.Pool < storage.SpecialAmmo.AmmoMaxCap) __result = true;
        }
        catch (Exception error) { Plugin.Logger.ErrorOnce("core-reading-own-special-weapons-need-ammunition", "Reading the own special weapon's need for ammunition failed: " + error); }
    }

    /// <summary>Whether a pickup into <paramref name="storage"/> goes to the own weapon's kept pool: only the local player's storage.</summary>
    private static bool Redirects(PlayerAmmoStorage storage)
    {
        if (!SpecialSlot.Local.RedirectsRefill) return false;
        var local = PlayerBackpackManager.LocalBackpack;
        return local != null && local.AmmoStorage != null && local.AmmoStorage.Pointer == storage.Pointer;
    }

    /// <summary>Subscribed when ForgeCore loads, before any mod that depends on it, so their own checkpoint handlers read the
    /// recalled slot.</summary>
    internal static void CheckpointReached() => SpecialSlot.Local.CaptureCheckpoint();

    internal static void CheckpointReloaded()
    {
        SpecialSlot.Local.RecallCheckpoint();
    }
}
