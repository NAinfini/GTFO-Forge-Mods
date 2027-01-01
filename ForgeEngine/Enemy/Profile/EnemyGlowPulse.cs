using System;
using System.Collections.Generic;

namespace ForgeEnemy.Profile;

/// <summary>
/// One readable `GlowRawPattern`. A round is cut into equal beats, one per character: `0`-`9` and `f` move the glow to a new
/// brightness, `-` and `+` leave it where it is for one more beat. What is kept is only the moments the glow moves, as
/// fractions of a round, so a player needs one search to know what the round shows at any time. The website checks the same
/// rules (`glowPatternProblem`), and both sides are tested on `Tests/Forge/fixtures/enemy-glow-patterns.json`.
/// </summary>
internal sealed class EnemyGlowPattern
{
    private EnemyGlowPattern(double[] starts, float[] levels, double beat) { Starts = starts; Levels = levels; Beat = beat; }

    /// <summary>When each move starts, ascending, in rounds (0 to 1); empty for a pattern of pauses only.</summary>
    internal double[] Starts { get; }
    /// <summary>The brightness each move goes to: 0 is the resting glow, 1 the pulse colour.</summary>
    internal float[] Levels { get; }
    /// <summary>The length of one beat in rounds, which is also how long a move takes.</summary>
    internal double Beat { get; }

    /// <summary><paramref name="problem"/> is the website's code for the same fault, <paramref name="error"/> its text.</summary>
    internal static bool TryParse(string? text, out EnemyGlowPattern pattern, out string problem, out string error)
    {
        pattern = null!;
        problem = error = "";
        if (string.IsNullOrEmpty(text)) { problem = "empty"; error = "it is empty"; return false; }
        if (text[0] == '+') { problem = "leading-hold"; error = "it starts with `+`, which has no step to hold"; return false; }
        var starts = new List<double>();
        var levels = new List<float>();
        int steps = 0;
        for (int index = 0; index < text.Length; index++)
        {
            char mark = text[index];
            if (mark != '+') steps++;
            if (mark is '-' or '+') continue;
            if (mark is not (>= '0' and <= '9' or 'f'))
            {
                problem = "character";
                error = "`" + text.Substring(index, char.IsSurrogatePair(text, index) ? 2 : 1) + "` at position " + (index + 1)
                    + " is none of 0-9, f, - and +";
                return false;
            }
            starts.Add((double)index / text.Length);
            levels.Add(mark == 'f' ? 1f : (mark - '0') / 10f);
        }
        if (steps < 2) { problem = "one-step"; error = "it has one step, and a pulse needs at least two"; return false; }
        pattern = new EnemyGlowPattern(starts.ToArray(), levels.ToArray(), 1d / text.Length);
        return true;
    }

    /// <summary>The number of the move showing at <paramref name="rounds"/>, counted from round 0. Before a round's first move the
    /// last one of the round before still shows. Only for a pattern with a move.</summary>
    internal long MoveAt(double rounds)
    {
        double round = Math.Floor(rounds);
        int index = Array.BinarySearch(Starts, rounds - round);
        return (long)round * Starts.Length + (index < 0 ? ~index - 1 : index);
    }
}

/// <summary>The agent modes a pulse plays in (`Target`): the game's own mode names joined by commas, or `All`.</summary>
internal sealed class EnemyPulseModes
{
    /// <summary>`Agents.AgentMode` (dump.cs 680838) in its own order and spelling: a name's index is the mode's value.</summary>
    private static readonly string[] Names = { "Off", "Agressive", "Patrolling", "Scout", "Hibernate" };
    private readonly int _mask;

    private EnemyPulseModes(int mask) { _mask = mask; }

    /// <summary>`Off`, which authors pick as "after death".</summary>
    internal bool AfterDeath => Includes(0);

    internal bool Includes(int mode) => (_mask >> mode & 1) != 0;

    internal static bool TryParse(string? text, out EnemyPulseModes modes, out string error)
    {
        modes = null!;
        error = "";
        if (text == null) { error = "it is not text, and modes are given by name"; return false; }
        int mask = 0;
        foreach (string part in text.Split(','))
        {
            string name = part.Trim();
            int mode = Array.IndexOf(Names, name);
            if (mode < 0 && name != "All")
            {
                error = "`" + name + "` is none of " + string.Join(", ", Names) + " and All";
                return false;
            }
            mask |= mode < 0 ? (1 << Names.Length) - 1 : 1 << mode;
        }
        modes = new EnemyPulseModes(mask);
        return true;
    }
}

/// <summary>One `PulseEffects` entry, checked: the pattern, the length of one round of it in seconds, the pulse colour, the modes
/// it plays in and three switches, which default to off.</summary>
internal sealed class EnemyPulseProfile
{
    internal EnemyPulseProfile(EnemyGlowPattern pattern, float duration, float[] color, EnemyPulseModes modes)
    { Pattern = pattern; Duration = duration; Color = color; Modes = modes; }

    internal EnemyGlowPattern Pattern { get; }
    internal float Duration { get; }
    internal float[] Color { get; }
    internal EnemyPulseModes Modes { get; }
    internal bool AlwaysPulse { get; set; }
    internal bool KeepOnDead { get; set; }
    internal bool RandomizeTime { get; set; }
}
