using System;
using System.Collections.Generic;
using System.Globalization;
using GameData;
using Gear;

namespace ForgeWeapon.Native;

/// <summary>Which offline gear block a gear without a catalogue record is. The game replicates a gear as its parts and its
/// public name (<c>GearIDRange.pGearIDRange</c>), never the record, so the gun another player holds is known only by its
/// parts: their checksum is the same number on every machine. The table is read from the gear blocks on the first such gear
/// and again after the gear content changed (<see cref="Forget"/>). Simulation thread only.</summary>
internal static class GearPartsIndex
{
    private static Dictionary<uint, List<(string Block, string Name)>>? _blocks;
    private static readonly ForgeCore.OnceReporter Shared = new(line => ForgeEngine.Plugin.PluginLog.LogWarning(line));

    internal static void Forget() => _blocks = null;

    /// <summary>The block made of exactly these parts, or null. Blocks that share all their parts are told apart by the public
    /// name; when that names no single one the gear is not guessed, and the blocks are written once.</summary>
    internal static string? BlockOf(GearIDRange gear)
    {
        var parts = gear.GetChecksum();
        if (!(_blocks ??= Read()).TryGetValue(parts, out var blocks)) return null;
        if (blocks.Count == 1) return blocks[0].Block;
        var name = gear.PublicGearName;
        var named = blocks.FindAll(block => block.Name == name);
        if (named.Count == 1) return named[0].Block;
        Shared.Report(parts.ToString(CultureInfo.InvariantCulture), "Another player's gear '" + name + "' fits several gear blocks ("
            + string.Join(", ", blocks.ConvertAll(block => block.Block)) + ") and is treated as none of them. Give these blocks different public names or parts.");
        return null;
    }

    private static Dictionary<uint, List<(string Block, string Name)>> Read()
    {
        var blocks = new Dictionary<uint, List<(string Block, string Name)>>();
        foreach (var block in GameDataBlockBase<PlayerOfflineGearDataBlock>.GetAllBlocks())
        {
            if (block == null || string.IsNullOrEmpty(block.GearJSON)) continue;
            try
            {
                var gear = new GearIDRange(block.GearJSON);
                var parts = gear.GetChecksum();
                if (!blocks.TryGetValue(parts, out var same)) blocks.Add(parts, same = new());
                same.Add((block.persistentID.ToString(CultureInfo.InvariantCulture), gear.PublicGearName));
            }
            catch (Exception failure) { NativeCallFailure.Note("GearPartsIndex.Read", failure); }
        }
        return blocks;
    }
}
