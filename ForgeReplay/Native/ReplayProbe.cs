using System.Collections.Generic;
using System.Reflection;
using System.Text;
using Gear;

namespace ForgeReplay;

/// <summary>Playback observations. Main thread only.</summary>
public static class ReplayProbe
{
    /// <summary>One JSON object per recorded slot: the recorded wield state now, what the body was asked to show, what its stand-in holds (the weapon shown in its hands) and whether each agrees; <c>itemOk</c> compares the held item's data block with the one the gear line names.</summary>
    public static string Held()
    {
        var state = Replayer.Track?.State;
        if (state == null) return "no replay";
        var rows = new List<string>();
        for (var slot = 0; slot < 4; slot++)
        {
            if (!state.Poses[slot].Present) { rows.Add("{\"slot\":" + slot + ",\"present\":false}"); continue; }
            var recorded = -1;
            if (state.PlayerStatus[slot] is { } status) { var read = new PayloadReader(status); read.U(); read.U(); recorded = (int)read.U(); }
            var asked = Puppeteer.WieldedOf(slot);
            var gearLine = Recorded.GearLineOf(Recorded.LoadoutOf(slot), asked);
            var expected = gearLine.Length > 0 ? new GearIDRange(gearLine).GetCompID(eGearComponent.BaseItem) : 0u;
            var standIn = Puppeteer.StandInOf(slot);
            string body, item = "";
            int heldSlot = -1;
            uint heldId = 0;
            if (standIn != null) { body = standIn.Visible ? "stand-in" : "stand-in hidden"; heldSlot = standIn.HeldSlot; item = standIn.HeldName; heldId = standIn.HeldId; }
            else body = "none";
            var agrees = recorded < 0 || asked == recorded || recorded is not (1 or 2 or 3 or 10);
            rows.Add("{\"slot\":" + slot + ",\"body\":\"" + body + "\",\"recordedWield\":" + recorded + ",\"asked\":" + asked + ",\"heldSlot\":" + heldSlot
                + ",\"slotOk\":" + (heldSlot == asked ? "true" : "false") + ",\"askedMatchesRecording\":" + (agrees ? "true" : "false") + ",\"expectedItemId\":" + expected
                + ",\"heldItemId\":" + heldId + ",\"itemOk\":" + (expected == 0 || expected == heldId ? "true" : "false") + ",\"item\":\"" + item.Replace("\"", "'") + "\"}");
        }
        return "[" + string.Join(",", rows) + "]";
    }

    /// <summary>Compatibility entry for <see cref="ReplayControl.Watch"/>.</summary>
    public static string Watch(int slot) => ReplayControl.Watch(slot & 3);

    private static List<(float Time, uint Id, bool Own)>? _lastTrace;

    // A driver may collect the result after leaving the replay, up to the next playback.
    internal static void BeginPlayback() => _lastTrace = null;

    internal static void EndPlayback()
    {
        _lastTrace = ReplaySounds.Trace;
        ReplaySounds.Trace = null;
    }

    /// <summary>Collects game and replay sound events until TraceStop or the end of this replay.</summary>
    public static string TraceStart()
    {
        if (!Replayer.Active) return "no replay";
        _lastTrace = null;
        ReplaySounds.Trace = new();
        return "tracing";
    }

    /// <summary>Stops collecting; one line per post: seconds since the first, the event name, "replay" or "game".</summary>
    public static string TraceStop()
    {
        var trace = ReplaySounds.Trace ?? _lastTrace;
        ReplaySounds.Trace = _lastTrace = null;
        if (trace == null) return "not tracing";
        var names = new Dictionary<uint, string>();
        foreach (var field in typeof(AK.EVENTS).GetFields(BindingFlags.Public | BindingFlags.Static))
            if (field.FieldType == typeof(uint) && field.GetValue(null) is uint id) names.TryAdd(id, field.Name);
        var text = new StringBuilder();
        var first = trace.Count > 0 ? trace[0].Time : 0f;
        foreach (var (time, id, own) in trace) text.Append((time - first).ToString("0.000")).Append(' ').Append(names.TryGetValue(id, out var name) ? name : "#" + id).Append(' ').Append(own ? "replay" : "game").Append('\n');
        return text.ToString();
    }
}
