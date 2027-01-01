using Enemies;

namespace ForgeMap.Native;

/// <summary>What the game itself knows one spawned enemy by on every machine: its replicated id, its type and the seed
/// it was spawned with. A recall respawns an enemy as a new agent with the same three.</summary>
internal readonly record struct EnemyMark(ushort Native, uint Type, int Seed)
{
    internal static EnemyMark Of(EnemyAgent agent) => new(agent.GlobalID, agent.EnemyDataID, agent.Seed);

    /// <summary>The one live enemy that carries this mark, other than <paramref name="except"/>; null when none or more
    /// than one does.</summary>
    internal EnemyAgent? Find(EnemyAgent? except = null)
    {
        EnemyAgent? found = null;
        foreach (var agent in ForgeCore.Enemies.Live)
        {
            if (agent == null || agent.WasCollected || !agent.Alive || agent.GlobalID != Native) continue;
            if (except is not null && ForgeCore.NativeObjects.Same(agent, except)) continue;
            if (Of(agent) != this) continue;
            if (found != null) return null;
            found = agent;
        }
        return found;
    }
}
