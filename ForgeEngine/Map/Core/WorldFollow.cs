using System;
using System.Collections.Generic;
using ForgeEngine.Framework;

namespace ForgeMap;

/// <summary>What a host migration does to the Map tables. The level and everything built in it stay, and only the world
/// number moves; a table that stamps its rows with that number registers here, beside the stamp, how the stamp moves.
/// The session calls every registered table once per migration. A registered table also gives up a number that is about to begin
/// again (<see cref="WorldNumbers"/>). The native layout check reads the compiled engine and
/// fails on a world stamp that neither a `Follow` method moves nor a <see cref="WorldBoundAttribute"/> explains.</summary>
internal static class WorldFollow
{
    private static readonly List<Action<long, long>> Tables = new();
    private static readonly IDisposable Reused = WorldNumbers.Register(static world => Move(world, WorldNumbers.None));

    /// <summary>Registers one table's move from the first world number to the second, until the answer is disposed.</summary>
    internal static IDisposable Register(Action<long, long> follow)
    {
        Tables.Add(follow);
        return new Registration(follow);
    }

    internal static void Move(long from, long to)
    {
        // A table that fails keeps its old number and reads as empty; the tables after it still move.
        foreach (var follow in Tables.ToArray())
            try { follow(from, to); }
            catch (Exception error) { NativeFault.Note("world-follow", error); }
    }

    private sealed class Registration : IDisposable
    {
        private readonly Action<long, long> _follow;
        internal Registration(Action<long, long> follow) => _follow = follow;
        public void Dispose() => Tables.Remove(_follow);
    }
}

/// <summary>A world number that a host migration deliberately leaves behind, with the reason.</summary>
[AttributeUsage(AttributeTargets.Field | AttributeTargets.Property)]
internal sealed class WorldBoundAttribute : Attribute
{
    internal WorldBoundAttribute(string reason) => Reason = reason;
    internal string Reason { get; }
}
