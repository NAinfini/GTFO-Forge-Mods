using System;
using System.Collections.Generic;

namespace ForgeEngine.Framework;

/// <summary>
/// A world number can come back. A client that leaves a level and rejoins its host, or plays with another host, starts its count over at
/// that host's number, which its tables may still carry from a level that is gone. A table that only compares its stamp with the current
/// number would then answer from the old level. So a table that remembers a world number registers here, and its stamp is taken away
/// before the kernel enters a world of that number. A small record that is only asked "is this still the world you were made in" keeps
/// <see cref="Begun"/> beside the number instead of registering.
/// </summary>
internal static class WorldNumbers
{
    /// <summary>The stamp of a table that belongs to no world.</summary>
    internal const long None = long.MinValue;

    private static readonly List<Action<long>> Tables = new();

    /// <summary>How many worlds the kernel entered in this process: two worlds of one number differ in it.</summary>
    internal static long Begun { get; private set; }

    /// <summary><paramref name="retire"/> gets the number about to begin: a table stamped with it forgets that stamp.</summary>
    internal static IDisposable Register(Action<long> retire)
    {
        Tables.Add(retire);
        return new Registration(retire);
    }

    internal static void Retire(long world)
    {
        Begun++;
        foreach (var retire in Tables.ToArray())
            try { retire(world); }
            catch (Exception error) { NativeFault.Note("world-number-retire", error); }
    }

    private sealed class Registration : IDisposable
    {
        private readonly Action<long> _retire;
        internal Registration(Action<long> retire) => _retire = retire;
        public void Dispose() => Tables.Remove(_retire);
    }
}
