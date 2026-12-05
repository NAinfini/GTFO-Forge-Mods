using System;
using System.Collections.Generic;
using System.Linq;
using ForgeCore;
using ForgeEngine.GameBindings;

namespace ForgeEngine.Network.Tests;

/// <summary>The cross-package contract of a domain command: a client's request is adjudicated by the host, exactly once, and
/// the result comes back to the sender. It runs the public entry (<see cref="DomainCommands"/>) over the engine's network on
/// ForgeCore's real node.</summary>
internal static class DomainCommandChecks
{
    private const string Endpoint = "forge.map.interaction_point";
    private const string Resource = "作者交互点-α";
    private const string Request = NetworkProtocol.ChannelId + "/command";

    internal static void Run(Suite suite)
    {
        suite.Case("command: a client's request is adjudicated by the host exactly once and answered to the sender");
        Body(suite);
    }

    private static void Body(Suite suite)
    {
        const long lifeEpoch = 31;
        var payload = new byte[] { 3, 42, 0, 0, 0, 0, 0, 0, 0, 0, 0, 128, 63 };
        var session = new Session();
        var host = session.Join(1);
        var client = session.Join(2);
        session.Join(3);
        session.Hub.Settle();

        var executed = new List<DomainCommandRequest>();
        var responses = new List<DomainCommandResponse>();
        using var registration = DomainCommands.Register(Endpoint, request =>
        {
            executed.Add(request);
            if (request.Payload[0] == 0) return new DomainCommandResult("succeeded", "none", "identity", "31", 0);
            if (request.Payload[0] == 9) throw new InvalidOperationException("after-effect");
            return new DomainCommandResult("succeeded", "confirmed", "interaction-complete", "", 4);
        });
        using var results = DomainCommands.RegisterResults(Endpoint, responses.Add);
        using var unserved = DomainCommands.RegisterResults("forge.map.unserved", responses.Add);
        // Every game process has one network; the public entry sends through the one that is current.
        bool Send(Machine from, string resource, long life, byte[] body, string endpoint = Endpoint)
        {
            EngineNet.Current = from.Net;
            return DomainCommands.Send(endpoint, resource, life, body);
        }
        DomainCommandResult Answer(byte[] body, string endpoint = Endpoint)
        {
            var before = responses.Count;
            Send(client, Resource, lifeEpoch, body, endpoint);
            session.Hub.Flush();
            return responses.Count == before + 1 ? responses[^1].Result : default;
        }

        suite.True(Send(client, Resource, lifeEpoch, payload), "a client's submission is sent");
        suite.True(executed.Count == 0 && session.Hub.Wire.Count == 1 && session.Hub.Wire[0].Name == Request && session.Hub.Wire[0].To == host.Player,
            "the client runs nothing itself: one request travels, to the host");
        session.Hub.Flush();
        suite.True(executed.Count == 1, "the client's request executes exactly once");
        var observed = executed[0];
        suite.True(observed.SenderSession == client.Player, "the executor receives the sender the transport named");
        suite.True(observed.WorldEpoch == host.Kernel.WorldEpoch, "the executor receives the host's world epoch");
        suite.True(observed.LifeEpoch == lifeEpoch, "the executor receives the authored life epoch");
        suite.True(observed.ResourceId == Resource, "the executor receives the Unicode interaction id");
        suite.True(observed.Payload.AsSpan().SequenceEqual(payload), "the executor receives the callback payload unchanged");
        suite.True(session.Sent("command/answer", client.Player) == 1 && session.Sent("command/answer", 3) == 0
            && session.Hub.Delivered.Last(packet => packet.Name == Request + "/answer").From == host.Player,
            "the host answers once, and only the sender");
        suite.True(responses.Count == 1 && responses[0].ResourceId == Resource && responses[0].WorldEpoch == client.Kernel.WorldEpoch,
            "the sender's observer receives the answer for its interaction point");
        var result = responses[0].Result;
        suite.True(result.Status == "succeeded" && result.Commit == "confirmed" && result.Code == "interaction-complete" && result.FactCount == 4,
            "the result keeps the executor's status, commit state, code and fact count");

        session.Hub.Deliver(session.Hub.Delivered.Last(packet => packet.Name == Request));
        session.Hub.Flush();
        suite.True(executed.Count == 1 && responses.Count == 1, "the same request arriving again is not run again and answers nobody twice");

        suite.True(Send(host, Resource, lifeEpoch + 1, payload) && session.Hub.Wire.Count == 0 && executed.Count == 2
            && executed[1].SenderSession == host.Player && responses.Count == 2 && responses[1].Result.Code == "interaction-complete",
            "the host's own submission reaches the same executor at once");

        var identity = Answer(new byte[13]);
        suite.True(identity.Status == "succeeded" && identity.Commit == "none" && identity.FactCount == 0,
            "a read-only result succeeds without a commit or a fact");

        var longestResource = new string('界', 128);
        var largestPayload = new byte[DomainCommandRouting.MaximumPayloadBytes];
        largestPayload[0] = 3;
        suite.True(Send(client, longestResource, lifeEpoch, largestPayload), "the longest Unicode id is sent with the largest payload");
        session.Hub.Flush();
        suite.True(executed[^1].ResourceId == longestResource && executed[^1].Payload.AsSpan().SequenceEqual(largestPayload),
            "and both cross the wire intact");
        var overflowRefused = false;
        try { Send(client, Resource, lifeEpoch, new byte[largestPayload.Length + 1]); }
        catch (ArgumentOutOfRangeException) { overflowRefused = true; }
        suite.True(overflowRefused, "the public entry refuses a payload above the limit");

        // What the sender is told when the host could not adjudicate, or cannot know what it committed.
        var runs = executed.Count;
        var missing = Answer(payload, "forge.map.unserved");
        suite.True(missing.Status == "rejected" && missing.Code == NetworkCodes.NoConsumer && executed.Count == runs, "an endpoint nobody serves is rejected by name");
        var thrown = Answer(new byte[] { 9 });
        suite.True(thrown.Status == "failed" && thrown.Commit == "unknown" && thrown.Code == "domain-handler-exception",
            "an executor that throws leaves the commit unknown rather than claimed");
        runs = executed.Count;
        Send(client, Resource, lifeEpoch, payload);
        host.Endpoint.Node.NoteWorld(NetWorldReason.Build);
        session.Hub.Flush();
        suite.True(executed.Count == runs && responses[^1].Result.Code == NetworkCodes.StaleWorld && responses[^1].Result.Commit == "unknown",
            "a request the host's world left behind is not run, and its sender is told so");

        // A client the host's handshake refused has no host to submit to.
        var apart = new Session();
        apart.Join(1);
        var refused = apart.Join(2);
        refused.Channel.Content = "another pack";
        apart.Hub.Settle();
        runs = executed.Count;
        suite.True(refused.Channel.State(1) == PeerState.Refused && !Send(refused, Resource, lifeEpoch, payload) && apart.Hub.Wire.Count == 0 && executed.Count == runs,
            "a client whose host does not run the same content submits nothing");
        EngineNet.Current = null;
    }
}
