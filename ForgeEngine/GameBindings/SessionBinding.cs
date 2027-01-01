using System;
using SNetwork;

namespace ForgeEngine.GameBindings;

/// <summary>
/// The native half of <see cref="SessionFacts"/>: one subscription to the game's own player event
/// (<see cref="ForgeCore.GameHooks.SessionPlayerEvent"/>). The two members that end a
/// player's membership are the departure (`PlayerLeftSessionHub`) and the removal (`PlayerKickedFromSession`);
/// every other member — an agent despawn, a drop-in, a recall — is not a departure and is dropped before anything
/// is read. The reason code is not read: the port carries only which of the two members the game raised.
/// </summary>
internal static class SessionBinding
{
    private static SessionFacts? _facts;
    private static IDisposable? _events;

    internal static void Start(SessionFacts facts)
    {
        if (_facts != null) throw new InvalidOperationException("The Forge session binding is already started.");
        _facts = facts ?? throw new ArgumentNullException(nameof(facts));
        _events = global::ForgeCore.GameHooks.SessionPlayerEvent.Before(static call => PlayerEvent(call.Player, call.Event));
    }

    /// <summary>Idempotent, like the network binding's stop: startup cleanup runs it whether or not it started.</summary>
    internal static void Stop()
    {
        _events?.Dispose();
        _events = null;
        _facts?.Dispose();
        _facts = null;
    }

    private static void PlayerEvent(SNet_Player player, SNet_PlayerEvent playerEvent)
    {
        var facts = _facts;
        // Gate first: a session no plan listens to pays this field read and nothing else.
        if (facts == null || !facts.LeftObserved || player == null) return;
        bool kicked = playerEvent == SNet_PlayerEvent.PlayerKickedFromSession;
        if (!kicked && playerEvent != SNet_PlayerEvent.PlayerLeftSessionHub) return;
        // This player's own leaving ends its session; the game tells it while the machine still hosts and the level stands.
        if (player.IsLocal) return;
        GameRuntimeBridge.Guard(() => facts.Left(player, kicked));
    }
}
