namespace ForgeWeapon.Native;

/// <summary>Where a loadout policy's pinned source bytes come from in a real install: bounded streaming hashes of
/// files under the BepInEx root.</summary>
internal static class LoadoutPolicyWiring
{
    /// <summary>The production pin source.</summary>
    internal static LoadoutPinSource PinSource() => new(LoadoutPolicyData.HashBounded);
}
