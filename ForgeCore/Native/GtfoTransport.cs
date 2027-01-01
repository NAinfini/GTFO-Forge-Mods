using System;
using GTFO.API;
using SNetwork;

namespace ForgeCore;

/// <summary>ForgeCore's network over GTFO-API's NetworkAPI: every message is a free-sized event sent to one player,
/// <see cref="NetDelivery.Reliable"/> on the reliable ordered channel the game uses for orders, <see cref="NetDelivery.Lossy"/> on its
/// non-critical (unreliable) channel. A message for several players is sent to each in turn: GTFO-API's player-list overload builds
/// the packet once and hands the list to the game's own <c>SNet_Core.SendBytes</c> list overload, whose body is native code that
/// could not be read, so what it does with a list is not known.
/// <para>The game reads its session channels at any time and its game channels only while a player's replication mode allows it
/// (<c>SNet_SyncManager.OnMasterCommand</c> sets how many channels are read): for a player who joins a level under way everything on
/// a game channel waits, unread, from joining until they start playing. The handshake therefore travels on the session's reliable
/// ordered channel (<see cref="SendSession"/>).</para></summary>
internal sealed class GtfoTransport : INetTransport
{
    public void Register(string name, Action<ulong, byte[]> receive) => NetworkAPI.RegisterFreeSizedEvent(name, receive);

    public void Send(string name, byte[] data, ulong to, NetDelivery delivery)
    {
        if (SNet.TryGetPlayer(to, out var player) && player != null)
            NetworkAPI.InvokeFreeSizedEvent(name, data, player, delivery == NetDelivery.Lossy ? SNet_ChannelType.GameNonCritical : SNet_ChannelType.GameOrderCritical);
    }

    public void SendSession(string name, byte[] data, ulong to)
    {
        if (SNet.TryGetPlayer(to, out var player) && player != null)
            NetworkAPI.InvokeFreeSizedEvent(name, data, player, SNet_ChannelType.SessionOrderCritical);
    }

    public bool Receiving => SNet.Core is { } core && core.m_channelsInUse > SNet.SessionChannelCount;

    public ulong Local => SNet.LocalPlayer?.Lookup ?? 0;

    public ulong Host => SNet.Master?.Lookup ?? 0;

    /// <summary>The session's members, not the Steam lobby's: the lobby also holds players the session hub has not accepted (a
    /// different game revision, still joining), who are not part of the game and would be greeted for nothing.</summary>
    public int Others(ulong[] into)
    {
        var players = SNet.SessionHub?.PlayersInSession;
        if (players == null) return 0;
        var local = Local;
        var count = 0;
        for (var i = 0; i < players.Count && count < into.Length; i++)
        {
            var player = players[i];
            if (player == null || player.IsBot || player.Lookup == local) continue;
            into[count++] = player.Lookup;
        }
        return count;
    }

    public bool IsHuman(ulong lookup) => SNet.TryGetPlayer(lookup, out var player) && player != null && !player.IsBot;
}
