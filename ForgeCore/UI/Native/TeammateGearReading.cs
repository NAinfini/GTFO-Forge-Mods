using System;
using System.Collections.Generic;
using Gear;
using Player;
using SNetwork;
using UnityEngine;

namespace ForgeUI;

/// <summary>
/// Reads another player's <see cref="TeammateGear"/> from what the game syncs to every machine: the backpack's items (the game's
/// inventory sync) and its ammo storage (the game's ammo sync: what is left in the backpack for each slot; the magazine in the gun is
/// not synced, so it is not counted). Gear pictures are the game's own gear icons, found by the gear's checksum and kept per checksum;
/// the consumable's picture is made from its model (<see cref="ItemModelIcons"/>). What does not change while the player holds the same
/// item (its picture, whether it needs ammunition, a pack's kind) is kept per item and read again only when the item changes; the
/// ammunition shares and counts are read every call. Called twice a second per teammate.
/// </summary>
internal static class TeammateGearReading
{
    private const float IconRetry = 3f;
    private static readonly Dictionary<uint, (Sprite? Icon, float Next)> Icons = new();
    private static readonly Dictionary<IntPtr, (Item Instance, Sprite? Icon, bool Infinite)> Guns = new();
    private static readonly Dictionary<IntPtr, (Item Instance, ResourcePackKind Kind)> Packs = new();
    private static readonly HashSet<uint> MissingLogged = new();
    private static bool _packKindLogged;

    internal static TeammateGear Of(SNet_Player? owner)
    {
        if (owner == null) return default;
        try
        {
            if (!PlayerBackpackManager.TryGetBackpack(owner, out var pack) || pack == null) return default;
            var storage = pack.AmmoStorage;
            var pk = PackOf(pack, storage, out var uses);
            var consumable = Loaded(pack, InventorySlot.Consumable);
            var count = consumable != null && storage?.ConsumableAmmo != null ? storage.ConsumableAmmo.BulletsInPack : 0;
            return new TeammateGear(Gun(pack, storage, InventorySlot.GearStandard), Gun(pack, storage, InventorySlot.GearSpecial),
                Gun(pack, storage, InventorySlot.GearClass), pk, uses, consumable != null ? ItemModelIcons.Of(consumable.Instance) : null, Math.Max(0, count));
        }
        catch (Exception error)
        {
            Plugin.Error("ui-teammate-gear-could-not-be-read", "A teammate's gear could not be read; the cards show none for now: " + error);
            return default;
        }
    }

    private static BackpackItem? Loaded(PlayerBackpack pack, InventorySlot slot) =>
        pack.TryGetBackpackItem(slot, out var item) && item != null && item.IsLoaded && item.Instance != null ? item : null;

    /// <summary>A kept entry still belongs to this live item (the same native object, not destroyed and its address reused).</summary>
    private static bool Same(Item kept, Item now) => kept != null && !kept.WasCollected && kept.Pointer == now.Pointer;

    private static TeammateItem Gun(PlayerBackpack pack, PlayerAmmoStorage? storage, InventorySlot slot)
    {
        var item = Loaded(pack, slot);
        if (item == null) return default;
        var instance = item.Instance;
        if (!Guns.TryGetValue(instance.Pointer, out var known) || !Same(known.Instance, instance) || known.Icon == null)
        {
            var equippable = instance.TryCast<ItemEquippable>();
            known = (instance, IconOf(item.GearIDRange), equippable != null && equippable.AmmoType == AmmoType.None);
            if (Guns.Count >= 256) Guns.Clear(); // items of levels long left
            Guns[instance.Pointer] = known;
        }
        var infinite = known.Infinite;
        var ammo = -1f;
        if (!infinite && storage != null)
        {
            var slotAmmo = storage.GetInventorySlotAmmo(slot);
            if (slotAmmo != null && slotAmmo.AmmoMaxCap > 0f) ammo = Ease.Clamp01(slotAmmo.BulletsRelInPack); // the figure the game's own map shows for a teammate
        }
        return new TeammateItem(known.Icon, ammo, infinite);
    }

    private static ResourcePackKind PackOf(PlayerBackpack pack, PlayerAmmoStorage? storage, out int uses)
    {
        uses = 0;
        var item = Loaded(pack, InventorySlot.ResourcePack);
        if (item == null) return ResourcePackKind.None;
        uses = storage?.ResourcePackAmmo != null ? Math.Max(0, storage.ResourcePackAmmo.BulletsInPack) : 0;
        if (Packs.TryGetValue(item.Instance.Pointer, out var known) && Same(known.Instance, item.Instance)) return known.Kind;
        var kind = ReadPackKind(item);
        if (Packs.Count >= 256) Packs.Clear(); // items of levels long left
        Packs[item.Instance.Pointer] = (item.Instance, kind);
        return kind;
    }

    private static ResourcePackKind ReadPackKind(BackpackItem item)
    {
        var first = item.Instance.TryCast<ResourcePackFirstPerson>();
        if (first == null)
        {
            if (!_packKindLogged)
            {
                _packKindLogged = true;
                Plugin.Error("ui-teammate-pack-kind-unknown", "A teammate's resource pack is not the game's pack item (" + item.Instance.GetType().Name + "); its kind is not shown.");
            }
            return ResourcePackKind.None;
        }
        return KindOf(first.m_packType);
    }

    /// <summary>The pack kind of the game's pack type (any other type is none).</summary>
    internal static ResourcePackKind KindOf(eResourceContainerSpawnType type) => type switch
    {
        eResourceContainerSpawnType.Health => ResourcePackKind.Medi,
        eResourceContainerSpawnType.AmmoWeapon => ResourcePackKind.Ammo,
        eResourceContainerSpawnType.AmmoTool => ResourcePackKind.Tool,
        eResourceContainerSpawnType.Disinfection => ResourcePackKind.Disinfection,
        _ => ResourcePackKind.None,
    };

    /// <summary>The game's icon of the gear, kept per checksum; one the game has not drawn yet is asked for again every few seconds,
    /// and logged once.</summary>
    private static Sprite? IconOf(GearIDRange? range)
    {
        if (range == null) return null;
        var checksum = range.GetChecksum();
        var now = Time.unscaledTime;
        if (Icons.TryGetValue(checksum, out var known) && (known.Icon != null ? known.Icon.texture != null : now < known.Next)) return known.Icon;
        Sprite? icon = GearIcons.TryGetDrawn(checksum, out var sprite) ? sprite : null;
        Icons[checksum] = (icon, now + IconRetry);
        if (icon == null && MissingLogged.Add(checksum))
            Plugin.Error("ui-teammate-gear-icon-missing", "The game has no icon for a teammate's gear " + checksum + "; its cell shows no picture until the game draws one.");
        return icon;
    }
}
