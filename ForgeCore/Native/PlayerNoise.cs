using System;
using Agents;
using Enemies;
using Player;

namespace ForgeCore;

/// <summary>A hold on a player's movement-noise multiplier taken with <see cref="PlayerNoise.Scale"/>: dispose it to end it.</summary>
public sealed class PlayerNoiseLease : IDisposable
{
    internal PlayerNoiseLease(int player, int id, float multiplier, string owner) { Player = player; Id = id; Multiplier = multiplier; Owner = owner; }
    internal int Player { get; }
    internal int Id { get; }
    public float Multiplier { get; }
    public string Owner { get; }
    /// <summary>True until the lease is disposed or the level is left.</summary>
    public bool Active => PlayerNoise.Held(this);
    public void Dispose() => PlayerNoise.End(this);
}

/// <summary>
/// How far sleeping enemies hear a player move. The game gives that no number of its own: an enemy hears a player's walk, run, jump
/// or landing inside its own <c>movementDetectionDistance</c> (<c>EnemyDetectionDataBlock</c>) and a crouched player inside a fixed
/// 1.9 m, each as the player's <c>Agent.NoiseType</c> says. <see cref="Scale"/> makes the enemies hear one player as if that distance
/// were <c>multiplier</c> times longer, for every one of those noises (<c>Sneak</c>, <c>Walk</c>, <c>Run</c>, <c>Jump</c>,
/// <c>LoudLanding</c>), by the game's own detection: the enemy still runs its whole native check, only the measured distance to that
/// player is divided for the length of the noise check (<see cref="GameHooks.HibernationNoiseCheck"/>), so what else reads the distance
/// (light and flashlight detection) sees the real one. A shot, a melee hit and a decoy are not movement noise and are not scaled. Call it
/// on the host, where enemies detect. Main thread only; leases end with the level.
/// </summary>
public static class PlayerNoise
{
    private static readonly NoiseScaleBook Book = new();
    private static IDisposable? _patched;

    /// <summary>Multiplies <paramref name="player"/>'s movement-noise detection distance by <paramref name="multiplier"/> (above 0)
    /// until the lease is disposed. Several leases on one player never compound: the largest wins.</summary>
    public static PlayerNoiseLease Scale(PlayerAgent player, float multiplier, string owner)
    {
        if (player == null) throw new ArgumentNullException(nameof(player));
        // Holds the noise check's patch on; the division itself is in the patch, outside every subscriber.
        _patched ??= GameHooks.HibernationNoiseCheck.Around(static _ => true, static (_, _, _) => { });
        Book.Add(player.GlobalID, multiplier, out var id);
        return new PlayerNoiseLease(player.GlobalID, id, multiplier, owner);
    }

    internal static bool Held(PlayerNoiseLease lease) => Book.Has(lease.Player, lease.Id);
    internal static void End(PlayerNoiseLease lease) => Book.Remove(lease.Player, lease.Id);
    internal static void Clear() => Book.Clear();
    internal static bool Active => Book.Count != 0;
    /// <summary>A noise check starts: for a leased player's movement noise the target's distance reads divided until
    /// <see cref="Restore"/>. Returns the measured distance to put back, or NaN when nothing was touched.</summary>
    internal static float Divide(EnemyDetection detection, AgentTarget? target, float walking)
    {
        if (!Active) return float.NaN;
        try
        {
            var agent = target?.m_agent;
            if (agent == null) return float.NaN;
            var noise = agent.Noise;
            var factor = Book.Factor(agent.GlobalID, noise is Agent.NoiseType.Sneak or Agent.NoiseType.Walk or Agent.NoiseType.Run
                or Agent.NoiseType.Jump or Agent.NoiseType.LoudLanding);
            var measured = target!.m_distance;
            if (NoiseScaleBook.Plan(measured, walking, factor) is not { } plan) return float.NaN;
            // Heard from farther than the walking distance: the game skipped the wall test for this target and its flag is an earlier one's.
            if (plan.NeedsSight) detection.UpdateLineOfSightAndOcclusion_NoFOV(target);
            target.m_distance = plan.Heard;
            return measured;
        }
        catch (Exception error)
        {
            Plugin.Logger.ErrorOnce("core-scaling-players-noise-distance-failed", "Scaling a player's noise distance failed: " + error);
            return float.NaN;
        }
    }

    internal static void Restore(AgentTarget? target, float measured)
    {
        if (float.IsNaN(measured)) return;
        try { target!.m_distance = measured; }
        catch (Exception error) { Plugin.Logger.ErrorOnce("core-scaling-players-noise-distance-failed", "Scaling a player's noise distance failed: " + error); }
    }
}
