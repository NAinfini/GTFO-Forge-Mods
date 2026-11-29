using ForgeSkin.Format;

namespace ForgeSkin.Backend;

// motion.sample: the 3D view's attachment motions and colour changes, played by the plugin's own table (Core MotionTable) at 60 frames a
// second. Without a preview the frames are the idle loop: from the table's start until it repeats (Settle), the view looping its last
// Period seconds (Idle). With one (a trigger, as a held state or an event) they run from `from` seconds after the table's start, taken
// to the same moment of the idle loop, while the trigger happens 0.05 s in; a held state lets go after HoldSeconds. Each table's frame: offset (3), turn (x y z w), scale (3), keep, add (3).
public static class MotionPreview
{
    public sealed record Preview(Trigger Trigger, bool Hold);

    public const int Fps = 60;
    public const float HoldSeconds = 2.5f, Lead = 0.05f, Tail = 0.6f, MaxSeconds = 20;

    // What the pack would refuse in the document's and its attachments' motions (Motions.Validate, bad-motion), else null.
    public static object Check(SkinDocument doc)
    {
        try { Motions.Validate(doc); return new { problem = (string?)null }; }
        catch (SkinFormatException e) when (e.Code == "bad-motion" || e.Code == "bad-trigger") { return new { problem = e.Message }; }
    }

    public static object Sample(List<Motion> motions, float from, Preview? preview)
    {
        foreach (var m in motions)
            if (Motions.Problem(m) is { } why) throw new BackendException("bad-motion", $"motion on {m.Trigger}: {why}");
        var tables = motions.All(m => m.Action == MotionAction.Colour)
            ? Motions.ByTarget(motions).Select(t => (Of: (MotionColourOf?)t.Of, t.Target, t.Rows)).ToList()
            : new() { (Of: null, Target: "", Rows: motions) };
        return new
        {
            tables = tables.Select(t =>
            {
                var table = new MotionTable(t.Rows, 0);
                table.Settle(out var warm, out var period);
                float start = preview == null ? 0 : Idle(Math.Max(0, from), warm, period), seconds = preview == null ? warm + period : Seconds(t.Rows, preview);
                seconds = Math.Clamp(seconds, 1f / Fps, MaxSeconds);
                // Up to the asked time without frames (what faded in or is running then), then the frames.
                for (float time = 0; time < start; time += 1f / Fps) table.Update(time);
                var frames = new List<float[]>();
                bool heard = false, ended = false;
                for (int i = 0; i * (1f / Fps) <= seconds; i++)
                {
                    float time = start + i * (1f / Fps);
                    if (preview != null && !heard && time >= start + Lead) { heard = true; Hear(table, preview, time, false); }
                    if (preview is { Hold: true } && !ended && time >= start + Lead + HoldSeconds) { ended = true; Hear(table, preview, time, true); }
                    table.Update(time);
                    var o = table.Offset;
                    var q = table.Turn;
                    var s = table.Scale;
                    var a = table.Add;
                    frames.Add(new[] { o[0], o[1], o[2], q[0], q[1], q[2], q[3], s[0], s[1], s[2], table.Keep, a[0], a[1], a[2] });
                }
                return new { of = t.Of, target = t.Target, warm, period, from = start, frames };
            }).ToList(),
        };
    }

    // How long a preview shows: the held time or one cycle of the trigger's rows, their fades, and a little after.
    static float Seconds(List<Motion> rows, Preview p)
    {
        float s = Lead + (p.Hold ? HoldSeconds : 0);
        float run = 0;
        foreach (var m in rows.Where(m => m.Trigger == p.Trigger && m.Hold == p.Hold))
            run = Math.Max(run, m.FadeIn + (p.Hold ? 0 : m.Play == MotionPlay.Once ? Motions.Cycle(m) / m.Speed : 2 * Motions.Cycle(m) / m.Speed) + m.FadeOut);
        return s + run + Tail;
    }

    // The moment of the idle loop that `t` seconds after the start shows: itself until the loop's end, then the same place of its last period.
    public static float Idle(float t, float warm, float period) => t <= warm + period ? t : period > 0 ? warm + (t - warm) % period : warm;

    static void Hear(MotionTable table, Preview p, float time, bool end)
    {
        if (!end) table.Hear(p.Trigger, time, LowAmmo(table, p.Trigger));
        else if (p.Trigger == Trigger.LowAmmo) table.LowAmmoEnded(LowAmmo(table, p.Trigger));
        else if (Motions.Closes(p.Trigger) is { } close) table.Hear(close, time);
    }

    static float LowAmmo(MotionTable table, Trigger t) => t == Trigger.LowAmmo ? table.Rows.FirstOrDefault(m => m.Trigger == t)?.LowAmmoFraction ?? 0 : 0;
}
