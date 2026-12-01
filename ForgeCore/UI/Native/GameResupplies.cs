using System;
using HarmonyLib;
using Player;
using SNetwork;

namespace ForgeUI;

public static partial class UIKit
{
    /// <summary>The resource packs (ammunition, health, tool refill) applied to the local player, newest last.</summary>
    public static GameResupplies Resupplies { get { GameResupplies.Install(); return ResuppliesReading; } }
    internal static readonly GameResupplies ResuppliesReading = new();
}

/// <summary>What a resupply gave (<see cref="Resupply.Kind"/>).</summary>
public enum ResupplyKind : byte { Ammo, Medi, Tool }

/// <summary>One resource pack applied to the local player.</summary>
public readonly struct Resupply
{
    internal Resupply(ResupplyKind kind, float amount, SNet_Player? giver, float at)
    {
        Kind = kind;
        Amount = amount;
        Giver = giver;
        At = at;
        // Read once when the entry is made, not by the feed every frame.
        GiverIsLocal = giver != null && giver.IsLocal;
        GiverName = giver != null ? giver.NickName ?? "" : "";
        GiverColour = giver != null ? UIKit.PlayerColour(giver.PlayerSlotIndex()) : default;
    }

    internal bool GiverIsLocal { get; }
    internal string GiverName { get; }
    internal UnityEngine.Color GiverColour { get; }

    public ResupplyKind Kind { get; }
    /// <summary>The share the pack gave, as the game passes it (0.2 for a normal pack's use).</summary>
    public float Amount { get; }
    /// <summary>Who applied it; null when the game does not say (see <see cref="GameResupplies"/>).</summary>
    public SNet_Player? Giver { get; }
    /// <summary>When it arrived (<see cref="ForgeCore.Frame.UnscaledTime"/>).</summary>
    public float At { get; }
}

/// <summary>
/// The resource packs applied to the local player, from what reaches this machine. Ammunition and tool refills arrive as the game's
/// ammunition gift, which reaches every machine but carries no giver: the giver is known only when this machine gave it (the player's own
/// pack, or on the host a bot's), otherwise <see cref="Resupply.Giver"/> is null. A health pack reaches the receiving machine only as a
/// new health value with no source, so it is listed only when this machine gave it (the player's own pack, or on the host a bot's);
/// a teammate's health pack on this player is not listed. Disinfection is not listed. Entries are kept for <see cref="Keep"/> seconds.
/// </summary>
public sealed class GameResupplies
{
    private const int Max = 6;
    /// <summary>How long an entry stays in the list.</summary>
    public const float Keep = 6f;
    // An ammunition gift this machine made for the local player waits this long for the game's gift packet to come back.
    private const float GiftWindow = 3f;
    private readonly Resupply[] _entries = new Resupply[Max];
    private int _count;
    private SNet_Player? _ammoGiver;
    private float _ammoGiverAt = -10f;
    private static bool _installed;

    internal GameResupplies() { }

    /// <summary>Bumped whenever an entry is added.</summary>
    public int Version { get; private set; }

    /// <summary>The entries younger than <see cref="Keep"/>, oldest first.</summary>
    public int Count { get { Expire(); return _count; } }

    public Resupply Get(int index)
    {
        Expire();
        if ((uint)index >= (uint)_count) throw new ArgumentOutOfRangeException(nameof(index));
        return _entries[index];
    }

    internal static void Install()
    {
        if (_installed) return;
        _installed = true;
        PatchGroups.Ensure(PatchGroup.Resupplies);
        ForgeCore.GameHooks.SupplyGiven.After(static (gift, ran) => { if (ran) UIKit.ResuppliesReading.Given(gift); });
    }

    private void Expire()
    {
        var now = ForgeCore.Frame.UnscaledTime;
        var drop = 0;
        while (drop < _count && now - _entries[drop].At > Keep) drop++;
        if (drop == 0) return;
        Array.Copy(_entries, drop, _entries, 0, _count - drop);
        _count -= drop;
    }

    private void Add(ResupplyKind kind, float amount, SNet_Player? giver)
    {
        Expire();
        if (_count == Max) { Array.Copy(_entries, 1, _entries, 0, Max - 1); _count--; }
        _entries[_count++] = new Resupply(kind, amount, giver, ForgeCore.Frame.UnscaledTime);
        Version++;
    }

    private void Given(ForgeCore.SupplyGift gift)
    {
        try
        {
            var local = ForgeCore.Players.Local;
            if (local == null || gift.Receiver == null || gift.Receiver.Pointer != local.Pointer) return;
            var giver = gift.Giver != null ? gift.Giver.Owner : null;
            if (gift.Kind == ForgeCore.SupplyKind.Health) Add(ResupplyKind.Medi, gift.Standard, giver);
            else if (gift.Kind == ForgeCore.SupplyKind.Ammunition)
            {
                _ammoGiver = giver;
                _ammoGiverAt = ForgeCore.Frame.UnscaledTime;
            }
        }
        catch (Exception error) { Plugin.Error("ui-resupply-gift-could-not-be-read", "A resource pack gift could not be read; it is not listed: " + error); }
    }

    private void AmmoArrived(pAmmoGive data)
    {
        try
        {
            if (!data.targetPlayer.TryGetPlayer(out var target) || target == null || !target.IsLocal) return;
            var now = ForgeCore.Frame.UnscaledTime;
            var giver = now - _ammoGiverAt <= GiftWindow ? _ammoGiver : null;
            _ammoGiver = null;
            _ammoGiverAt = -10f;
            var weapons = Math.Max(data.ammoStandardRel, data.ammoSpecialRel);
            if (weapons > 0f) Add(ResupplyKind.Ammo, weapons, giver);
            if (data.ammoClassRel > 0f) Add(ResupplyKind.Tool, data.ammoClassRel, giver);
        }
        catch (Exception error) { Plugin.Error("ui-resupply-ammo-could-not-be-read", "An ammunition gift could not be read; it is not listed: " + error); }
    }

    [PatchGroup(PatchGroup.Resupplies)]
    [HarmonyPatch(typeof(PlayerBackpackManager), nameof(PlayerBackpackManager.ReceiveAmmoGive))]
    private static class AmmoGiven
    {
        private static void Postfix(pAmmoGive data) => UIKit.ResuppliesReading.AmmoArrived(data);
    }
}
