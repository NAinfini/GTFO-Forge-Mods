using System;
using System.Collections.Generic;
using System.Text.Json;
using ForgeEngine.GameBindings;
using ForgeEngine.Framework;

namespace ForgePlayer.Native;

internal sealed partial class AgentModifierAdapter
{
    // A row whose player or enemy this machine does not have yet is asked again after this many ticks.
    private const int MirrorRetryTicks = 15;

    /// <summary>One of the host's modifications as this machine wrote it: the host's row and the id of this machine's own copy.</summary>
    private readonly record struct Mirrored(string Target, AgentModifier Modifier, double Amount, uint LocalId);

    // The game's modifier table is each machine's own, and the machine that plays a character reads its own: walking speed,
    // melee and gun damage, revive and resource bonuses of a client's player are all computed on that client. So a client
    // writes the host's ledger into its own table too. Keyed by the host's id.
    private readonly Dictionary<uint, Mirrored> _mirror = new();
    private readonly List<(uint HostId, EntityReference Target, AgentModifier Modifier, double Amount)> _awaited = new();
    private int _awaitedIn;

    /// <summary>The ledger changed: the session's next change carries it to every client. The enemy half of the ledger
    /// (<c>EnemyModule</c>) reports its releases here too.</summary>
    internal void LedgerChanged() => _carried?.Changed();

    /// <summary>One tick of a client: what the host's ledger no longer holds leaves this machine's table, what it newly holds is
    /// written once its player or enemy exists here.</summary>
    private void FollowHost(PlayerIdentityModule players)
    {
        if (_carried!.TryFollow(out var rows))
        {
            _awaited.Clear();
            _awaitedIn = 0;
            var gone = new HashSet<uint>(_mirror.Keys);
            foreach (var row in rows.EnumerateArray())
            {
                var (id, target, modifier, amount) = ReadRow(row);
                if (_mirror.TryGetValue(id, out var held) && held.Target == target.Id && held.Modifier == modifier && held.Amount == amount) gone.Remove(id);
                else _awaited.Add((id, target, modifier, amount));
            }
            foreach (var id in gone) DropMirrored(id);
        }
        if (_awaited.Count == 0 || _awaitedIn-- > 0) return;
        _awaitedIn = MirrorRetryTicks;
        for (var index = _awaited.Count - 1; index >= 0; index--)
        {
            var (id, target, modifier, amount) = _awaited[index];
            try
            {
                Agents.Agent? agent = EntityKinds.Is(target, EntityKinds.Enemy)
                    ? ForgeEnemy.Native.EnemyHost.Session?.Module?.ReplicatedEnemy(target) : players.CurrentAgent(target);
                if (agent == null) continue;
                var local = ForgeCore.AgentModifiers.Add(agent, modifier, (float)amount);
                if (local == 0) _report("player.attribute-modifier-not-followed: " + modifier);
                else _mirror.Add(id, new Mirrored(target.Id, modifier, amount, local));
            }
            catch (Exception error) { _report("player.attribute-modifier-not-followed: " + modifier + " " + error.GetType().Name); }
            _awaited.RemoveAt(index);
        }
    }

    private static (uint Id, EntityReference Target, AgentModifier Modifier, double Amount) ReadRow(JsonElement row)
        => (row.GetProperty("id").GetUInt32(), RuntimeJson.Entity(row.GetProperty("target")),
            (AgentModifier)row.GetProperty("modifier").GetInt32(), row.GetProperty("amount").GetDouble());

    /// <summary>The id of this machine's own copy of a row, handed over to the ledger; 0 when it has none.</summary>
    private uint TakeMirrored(uint hostId) => _mirror.Remove(hostId, out var held) ? held.LocalId : 0;

    private void DropMirrored(uint hostId)
    {
        var local = TakeMirrored(hostId);
        try { ForgeCore.AgentModifiers.Clear(local); }
        catch (Exception error) { _report("player.attribute-modifier-clear-failed mirrored: " + error.GetType().Name); }
    }

    private void DropMirror()
    {
        _awaited.Clear();
        foreach (var id in new List<uint>(_mirror.Keys)) DropMirrored(id);
    }
}
