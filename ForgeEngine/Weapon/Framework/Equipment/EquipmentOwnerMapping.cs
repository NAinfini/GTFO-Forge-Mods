using System;
using ForgeEngine.Framework;

namespace ForgeWeapon;

/// <summary>What a host sends with an owner step so that the holder's machine can name the same equipment life. Gear has no
/// network identity of its own (every machine assembles it from the synced gear ids), so the item is named by whose backpack
/// and which slot it sits in and checked by what it is. The host's reference is the generation: it mints a new one whenever
/// the item in that slot changes.</summary>
internal readonly record struct EquipmentOwnerMapping(EntityReference Reference, EntityReference Owner, int Slot,
    string Resource, ushort Replica)
{
    /// <summary>Whether the item a machine holds in that slot is the one this row names. <see cref="Replica"/> is the game's
    /// replication key: zero on every machine for assembled gear, and the same key on all of them for a replicated item.</summary>
    internal bool Names(string resource, ushort replica)
        => replica == Replica && string.Equals(resource, Resource, StringComparison.Ordinal);

    /// <summary>Whether a life this machine imported earlier is over once this row is accepted: the host now names another life
    /// for the same slot of the same player, or for the same item object.</summary>
    internal bool Replaces(EntityReference held, EntityReference owner, int slot, bool sameItem)
        => held != Reference && (sameItem || (slot == Slot && owner == Owner));
}
