namespace ForgeSkin.Format;

// Attachment motions and colour changes (PLAN §4.16): a table of rows, each a trigger and what it plays. An attachment's own table
// (Attachment.Motions) moves it with the built-in motions, relative to its rest pose under its part; the document's table
// (SkinDocument.Motions) changes colours. The plugin plays a table with MotionTable and the editor's preview gets the same frames
// from the backend (motion.sample), so both take every value from this one file.

// Spin: turns about Axis at Rate degrees a second. Orbit: circles its rest position in the plane across Axis, Radius away, at Rate,
// from StartAngle. Bob: moves Amplitude metres along Axis and back, Frequency times a second. Pulse: scales by up to 1 + Amplitude and
// back, Frequency times a second. Push: goes Distance metres along Axis in Out seconds and back in In. Colour: the colour keys over
// Length seconds (SkinDocument.Motions only).
public enum MotionAction { Spin, Orbit, Bob, Pulse, Push, Colour }

// Once: one cycle (a state row then holds its last pose while the state holds); Loop: cycle after cycle; PingPong: forth and back.
public enum MotionPlay { Once, Loop, PingPong }

public enum MotionEase { Linear, In, Out, InOut }

// What a colour row changes: Player, every slot of that player colour (PlayerColor.Id) that has a per-frame path (an Emissive slot);
// Emissive, the glow of the game material that override names (MaterialOverride.Material); Attachment, the glow of that attachment's
// model and screen (Attachment.Id).
public enum MotionColourOf { Player, Emissive, Attachment }

public sealed class Motion
{
    public Trigger Trigger { get; set; } = Trigger.Always;
    // Set: the row runs while the state its trigger opens holds (aiming: Aim to AimEnd, reloading: ReloadStart to ReloadEnd, sprinting:
    // Sprint to SprintEnd, low ammo: while the clip is below LowAmmoFraction); unset: the trigger is an event that starts the row. Always
    // always holds.
    public bool Hold { get; set; }
    public MotionAction Action { get; set; } = MotionAction.Spin;
    public float Speed { get; set; } = 1; // times the row's own time
    public MotionPlay Play { get; set; } = MotionPlay.Loop;
    public float FadeIn { get; set; } = 0.15f; // seconds from nothing to the row's whole motion when it takes over
    public float FadeOut { get; set; } = 0.15f; // and back when it hands over
    public float LowAmmoFraction { get; set; } = 0.2f;

    // Built-in motions: Axis in the attachment's own frame (Unity, its rest rotation), any length but zero.
    public float[] Axis { get; set; } = { 0, 1, 0 };
    public float Rate { get; set; } = 180; // Spin, Orbit: degrees a second, negative the other way
    public float Radius { get; set; } = 0.01f; // Orbit: metres
    public float StartAngle { get; set; } // Orbit: degrees
    public float Amplitude { get; set; } = 0.005f; // Bob: metres; Pulse: a fraction of the scale
    public float Frequency { get; set; } = 1; // Bob, Pulse: cycles a second
    public float Distance { get; set; } = 0.01f; // Push: metres
    public float Out { get; set; } = 0.15f; // Push: seconds out
    public float In { get; set; } = 0.25f; // Push: seconds back

    // Colour.
    public MotionColourOf Of { get; set; }
    public string Target { get; set; } = "";
    public float Length { get; set; } = 1; // seconds
    public List<ColourKey> Keys { get; set; } = new();
}

// A colour at a time of the row (0 to Length), sRGB (a glow may exceed 1), and the ease of the way to the next key.
public sealed class ColourKey
{
    public float At { get; set; }
    public float[] Color { get; set; } = { 1, 1, 1 };
    public MotionEase Ease { get; set; }
}

public static class Motions
{
    // The state a hold row's trigger opens and the triggers that close it (Unequip closes every state but low ammo).
    public static bool Opens(Trigger t) => t is Trigger.Always or Trigger.Aim or Trigger.ReloadStart or Trigger.Sprint or Trigger.LowAmmo;
    public static Trigger? Closes(Trigger t) => t switch
    {
        Trigger.Aim => Trigger.AimEnd,
        Trigger.ReloadStart => Trigger.ReloadEnd,
        Trigger.Sprint => Trigger.SprintEnd,
        _ => null,
    };

    public static float Ease(MotionEase ease, float u) => ease switch
    {
        MotionEase.In => u * u,
        MotionEase.Out => u * (2 - u),
        MotionEase.InOut => u * u * (3 - 2 * u),
        _ => u,
    };

    // One cycle of `m` in seconds of its own time (before Speed).
    public static float Cycle(Motion m) => m.Action switch
    {
        MotionAction.Spin or MotionAction.Orbit => 360 / Math.Abs(m.Rate),
        MotionAction.Bob or MotionAction.Pulse => 1 / m.Frequency,
        MotionAction.Push => m.Out + m.In,
        _ => m.Length,
    };

    // The colour tables of a document's rows: one per thing changed, in the order first named; each keeps its rows' order.
    public static List<(MotionColourOf Of, string Target, List<Motion> Rows)> ByTarget(IEnumerable<Motion>? rows)
    {
        var tables = new List<(MotionColourOf Of, string Target, List<Motion> Rows)>();
        foreach (var m in rows ?? [])
        {
            var i = tables.FindIndex(x => x.Of == m.Of && x.Target == m.Target);
            if (i < 0) tables.Add((m.Of, m.Target, new List<Motion> { m }));
            else tables[i].Rows.Add(m);
        }
        return tables;
    }

    // Rejects rows the plugin cannot play (bad-motion; an unknown trigger stays bad-trigger): numbers that are not finite, a cycle that is
    // not a positive time, a zero axis, a hold row whose trigger opens no state, a colour row on an attachment or a built-in one on the
    // document, keys outside the row or a colour target the skin does not have.
    public static void Validate(SkinDocument doc)
    {
        foreach (var a in doc.Attachments)
            foreach (var m in a.Motions ?? []) Row(doc, m, $"attachment {a.Id}", false);
        foreach (var m in doc.Motions ?? []) Row(doc, m, "skin", true);
    }

    static void Row(SkinDocument doc, Motion m, string where, bool colour)
    {
        if (!Enum.IsDefined(m.Trigger)) throw new SkinFormatException("bad-trigger", $"{where}: motion trigger {m.Trigger}");
        var why = Problem(m);
        if (why == null && colour != (m.Action == MotionAction.Colour))
            why = colour ? "the skin's own motions change colours only" : "an attachment's motion is a built-in one; colours are the skin's";
        if (why == null && m.Action == MotionAction.Colour && !(m.Of switch
        {
            MotionColourOf.Player => doc.PlayerColors?.Exists(c => c.Id == m.Target) == true,
            MotionColourOf.Emissive => doc.Materials.Exists(x => x.Material == m.Target),
            MotionColourOf.Attachment => doc.Attachments.Exists(x => x.Id == m.Target),
            _ => false,
        }))
            why = $"{m.Of} {m.Target} is not in this skin";
        if (why != null) throw new SkinFormatException("bad-motion", $"{where}: motion on {m.Trigger}: {why}");
    }

    // Why the table cannot play row `m` (its own values, not what it names), or null.
    public static string? Problem(Motion m)
    {
        static bool F(float v) => float.IsFinite(v);
        if (!Enum.IsDefined(m.Trigger) || !Enum.IsDefined(m.Action) || !Enum.IsDefined(m.Play) || !Enum.IsDefined(m.Of)) return "unknown trigger, action, play or colour target";
        if (m.Hold && !Opens(m.Trigger)) return "a held row needs a state: always, aim, reloadStart, sprint or lowAmmo";
        if (!(F(m.Speed) && m.Speed > 0) || !(F(m.FadeIn) && m.FadeIn >= 0) || !(F(m.FadeOut) && m.FadeOut >= 0) || !(m.LowAmmoFraction is >= 0 and <= 1))
            return "speed above 0, fades of 0 or more seconds, lowAmmoFraction 0 to 1";
        if (m.Action == MotionAction.Colour)
        {
            if (!(F(m.Length) && m.Length > 0)) return "length above 0 seconds";
            if (m.Keys is not { Count: > 0 }) return "no colour keys";
            foreach (var k in m.Keys)
                if (k == null || !(F(k.At) && k.At >= 0 && k.At <= m.Length) || k.Color is not { Length: 3 } || !k.Color.All(F) || !Enum.IsDefined(k.Ease))
                    return $"a key is at 0 to {m.Length} s with three finite numbers";
            return null;
        }
        var nums = new[] { m.Rate, m.Radius, m.StartAngle, m.Amplitude, m.Frequency, m.Distance, m.Out, m.In };
        if (!nums.All(F) || m.Axis is not { Length: 3 } || !m.Axis.All(F)) return "numbers must be finite, the axis three of them";
        if (m.Action is not MotionAction.Pulse && m.Axis.Sum(x => x * x) < 1e-12f) return "the axis has no length";
        if (m.Action is MotionAction.Spin or MotionAction.Orbit && m.Rate == 0) return "a turn needs a rate";
        if (m.Action is MotionAction.Bob or MotionAction.Pulse && !(m.Frequency > 0)) return "frequency above 0";
        if (m.Action is MotionAction.Push && !(m.Out >= 0 && m.In >= 0 && m.Out + m.In > 0)) return "out and in of 0 or more seconds, together above 0";
        return float.IsFinite(Cycle(m)) ? null : "its cycle is not a finite time";
    }
}

// One table played: which rows run and how far each has faded, by the conflict rules of PLAN §4.16. Always rows are the base layer:
// every one runs all the time and their effects combine. On top of it one more row runs: a running event row interrupts the held
// states and, once done, hands back to the uppermost state that holds; the same event again restarts it. Each frame
// Update gives a built-in table its offset from the rest pose (Offset in the attachment's own frame, Turn a quaternion x y z w after its
// rest rotation, Scale times its rest scale) and a colour table its mix (the colour is base x Keep + Add, base the colour without the
// motion). Allocates nothing after it is built. Rows must have passed Motions.Validate.
public sealed class MotionTable
{
    public readonly Motion[] Rows;
    readonly float[] _start, _weight, _axis, _e1, _e2;
    readonly bool[] _held;
    int _event = -1;
    float _last = float.NaN;
    public readonly float[] Offset = new float[3], Turn = new float[4], Scale = new float[3], Add = new float[3];
    public float Keep = 1;
    // Some row shows (a weight above 0): the caller writes the result; when it turns false the rest pose or base goes back once.
    public bool Active { get; private set; }

    public MotionTable(IReadOnlyList<Motion> rows, float time)
    {
        Rows = rows.ToArray();
        int n = Rows.Length;
        _start = new float[n];
        _weight = new float[n];
        _held = new bool[n];
        _axis = new float[n * 3];
        _e1 = new float[n * 3];
        _e2 = new float[n * 3];
        for (int i = 0; i < n; i++)
        {
            var m = Rows[i];
            if (m.Trigger == Trigger.Always) { _held[i] = true; _start[i] = time; }
            var a = m.Axis is { Length: 3 } ax ? ax : new float[] { 0, 1, 0 };
            float len = MathF.Sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]);
            if (!(len > 0)) { a = new float[] { 0, 1, 0 }; len = 1; }
            float x = a[0] / len, y = a[1] / len, z = a[2] / len;
            _axis[i * 3] = x; _axis[i * 3 + 1] = y; _axis[i * 3 + 2] = z;
            // e1, e2: the orbit's plane across the axis (e1 x e2 = axis).
            float rx = MathF.Abs(y) < 0.9f ? 0 : 1, ry = MathF.Abs(y) < 0.9f ? 1 : 0;
            float cx = ry * z, cy = -rx * z, cz = rx * y - ry * x;
            float cl = MathF.Sqrt(cx * cx + cy * cy + cz * cz);
            _e1[i * 3] = cx / cl; _e1[i * 3 + 1] = cy / cl; _e1[i * 3 + 2] = cz / cl;
            _e2[i * 3] = y * _e1[i * 3 + 2] - z * _e1[i * 3 + 1];
            _e2[i * 3 + 1] = z * _e1[i * 3] - x * _e1[i * 3 + 2];
            _e2[i * 3 + 2] = x * _e1[i * 3 + 1] - y * _e1[i * 3];
        }
        Update(time);
    }

    // What the game raising `trigger` does to this table (SkinnedGear passes every trigger a row listens to, Cues). A LowAmmo comes with
    // the fraction the clip fell below and reaches the rows of that fraction only.
    public void Hear(Trigger trigger, float time, float fraction = 0)
    {
        bool Mine(Motion m) => m.Trigger == trigger && (trigger != Trigger.LowAmmo || m.LowAmmoFraction == fraction);
        for (int i = 0; i < Rows.Length; i++)
        {
            var m = Rows[i];
            if (!m.Hold || m.Trigger == Trigger.Always) continue;
            if (Mine(m) && !_held[i]) { _held[i] = true; _start[i] = time; }
            else if (_held[i] && (Motions.Closes(m.Trigger) == trigger || trigger == Trigger.Unequip && m.Trigger != Trigger.LowAmmo)) _held[i] = false;
        }
        for (int i = 0; i < Rows.Length; i++)
            if (!Rows[i].Hold && Mine(Rows[i]) && trigger != Trigger.Always)
            {
                _event = i;
                _start[i] = time;
                break;
            }
    }

    // The clip rose back to `fraction` or above: the low-ammo states of that fraction end.
    public void LowAmmoEnded(float fraction)
    {
        for (int i = 0; i < Rows.Length; i++)
            if (Rows[i].Hold && Rows[i].Trigger == Trigger.LowAmmo && Rows[i].LowAmmoFraction == fraction) _held[i] = false;
    }

    // Every trigger some row listens to, with the low-ammo fraction for LowAmmo rows (one entry per distinct fraction).
    public IEnumerable<(Trigger Trigger, float Fraction)> Cues()
    {
        var seen = new HashSet<(Trigger, float)>();
        foreach (var m in Rows)
        {
            if (m.Trigger == Trigger.Always) continue;
            var f = m.Trigger == Trigger.LowAmmo ? m.LowAmmoFraction : 0;
            if (seen.Add((m.Trigger, f))) yield return (m.Trigger, f);
            if (!m.Hold) continue;
            if (Motions.Closes(m.Trigger) is { } close && seen.Add((close, 0))) yield return (close, 0);
            if (m.Trigger != Trigger.LowAmmo && seen.Add((Trigger.Unequip, 0))) yield return (Trigger.Unequip, 0);
        }
    }

    // The time a row has run, in its own time, and whether a once row (an event's) is done.
    float Local(int i, float time) => Math.Max(0, time - _start[i]) * Rows[i].Speed;

    float Phase(int i, float time, out bool done)
    {
        var m = Rows[i];
        float u = Local(i, time) / Motions.Cycle(m);
        done = m.Play == MotionPlay.Once && u >= 1;
        if (m.Play == MotionPlay.Once) return Math.Min(u, 1);
        if (m.Play == MotionPlay.Loop) return u % 1;
        float p = u % 2;
        return p > 1 ? 2 - p : p;
    }

    // The one row that runs on top of the Always rows: a running event's, else the uppermost held state's; -1 none.
    int Running(float time)
    {
        if (_event >= 0)
        {
            Phase(_event, time, out var done);
            if (!done) return _event;
            _event = -1;
        }
        for (int i = 0; i < Rows.Length; i++)
            if (_held[i] && Rows[i].Trigger != Trigger.Always) return i;
        return -1;
    }

    public void Update(float time)
    {
        float dt = float.IsNaN(_last) ? 0 : Math.Max(0, time - _last);
        _last = time;
        int run = Running(time);
        bool any = false;
        for (int i = 0; i < Rows.Length; i++)
        {
            var m = Rows[i];
            float w = _weight[i];
            if (i == run || m.Trigger == Trigger.Always) w = m.FadeIn > 0 ? Math.Min(1, w + dt / m.FadeIn) : 1;
            else w = m.FadeOut > 0 ? Math.Max(0, w - dt / m.FadeOut) : 0;
            // A row that takes over from nothing starts at once when it has no fade (the first frame of a table, or of an Always row).
            _weight[i] = w;
            any |= w > 0;
        }
        Offset[0] = Offset[1] = Offset[2] = 0;
        Turn[0] = Turn[1] = Turn[2] = 0; Turn[3] = 1;
        Scale[0] = Scale[1] = Scale[2] = 1;
        Add[0] = Add[1] = Add[2] = 0;
        Keep = 1;
        Active = any;
        if (!any) return;
        for (int i = 0; i < Rows.Length; i++)
        {
            float w = _weight[i];
            if (w <= 0) continue;
            var m = Rows[i];
            float u = Phase(i, time, out _);
            int k = i * 3;
            const float Tau = MathF.PI * 2;
            switch (m.Action)
            {
                case MotionAction.Spin:
                    {
                        float half = MathF.Sign(m.Rate) * Tau * u * w / 2, s = MathF.Sin(half), c = MathF.Cos(half);
                        float qx = _axis[k] * s, qy = _axis[k + 1] * s, qz = _axis[k + 2] * s;
                        // Turn = Turn * q
                        float x = Turn[3] * qx + Turn[0] * c + Turn[1] * qz - Turn[2] * qy;
                        float y = Turn[3] * qy - Turn[0] * qz + Turn[1] * c + Turn[2] * qx;
                        float z = Turn[3] * qz + Turn[0] * qy - Turn[1] * qx + Turn[2] * c;
                        float ww = Turn[3] * c - Turn[0] * qx - Turn[1] * qy - Turn[2] * qz;
                        Turn[0] = x; Turn[1] = y; Turn[2] = z; Turn[3] = ww;
                        break;
                    }
                case MotionAction.Orbit:
                    {
                        float a = m.StartAngle * MathF.PI / 180 + MathF.Sign(m.Rate) * Tau * u, r = m.Radius * w, ca = MathF.Cos(a), sa = MathF.Sin(a);
                        for (int j = 0; j < 3; j++) Offset[j] += r * (ca * _e1[k + j] + sa * _e2[k + j]);
                        break;
                    }
                case MotionAction.Bob:
                    {
                        float d = m.Amplitude * MathF.Sin(Tau * u) * w;
                        for (int j = 0; j < 3; j++) Offset[j] += d * _axis[k + j];
                        break;
                    }
                case MotionAction.Pulse:
                    {
                        float f = 1 + m.Amplitude * (1 - MathF.Cos(Tau * u)) / 2 * w;
                        for (int j = 0; j < 3; j++) Scale[j] *= f;
                        break;
                    }
                case MotionAction.Push:
                    {
                        float t = u * (m.Out + m.In);
                        float e = t < m.Out ? Motions.Ease(MotionEase.InOut, m.Out > 0 ? t / m.Out : 1) : 1 - Motions.Ease(MotionEase.InOut, m.In > 0 ? (t - m.Out) / m.In : 1);
                        float d = m.Distance * e * w;
                        for (int j = 0; j < 3; j++) Offset[j] += d * _axis[k + j];
                        break;
                    }
                case MotionAction.Colour:
                    {
                        // c = lerp(c, key colour, w), kept as c = base x Keep + Add.
                        Colour(m, u * m.Length, out float r, out float g, out float b);
                        Keep *= 1 - w;
                        Add[0] = Add[0] * (1 - w) + r * w;
                        Add[1] = Add[1] * (1 - w) + g * w;
                        Add[2] = Add[2] * (1 - w) + b * w;
                        break;
                    }
            }
        }
    }

    // A colour row's colour at `t` seconds of its own: the first key's before it, the last's after it, eased between.
    static void Colour(Motion m, float t, out float r, out float g, out float b)
    {
        var keys = m.Keys;
        int a = 0;
        for (int i = 1; i < keys.Count; i++)
            if (keys[i].At <= t && keys[i].At >= keys[a].At) a = i;
        int next = -1;
        for (int i = 0; i < keys.Count; i++)
            if (keys[i].At > keys[a].At && (next < 0 || keys[i].At < keys[next].At)) next = i;
        var ca = keys[a].Color;
        if (t <= keys[a].At || next < 0) { r = ca[0]; g = ca[1]; b = ca[2]; return; }
        float s = Motions.Ease(keys[a].Ease, (t - keys[a].At) / (keys[next].At - keys[a].At));
        var cb = keys[next].Color;
        r = ca[0] + (cb[0] - ca[0]) * s;
        g = ca[1] + (cb[1] - ca[1]) * s;
        b = ca[2] + (cb[2] - ca[2]) * s;
    }

    // When the table has settled into a repeat: after Warm seconds from its start it repeats every Period seconds (0: holds still).
    // What the editor's idle preview loops.
    public void Settle(out float warm, out float period)
    {
        warm = 0;
        period = 0;
        foreach (var m in Rows)
            if (m.Trigger == Trigger.Always) warm = Math.Max(warm, m.FadeIn + (m.Play == MotionPlay.Once ? Motions.Cycle(m) / m.Speed : 0));
        // The Always rows repeat together: the shortest time, up to 64 times the longest row's own, that every repeating row fits whole
        // (else the longest row's alone).
        var periods = Rows.Where(m => m.Trigger == Trigger.Always && m.Play != MotionPlay.Once)
            .Select(m => Motions.Cycle(m) / m.Speed * (m.Play == MotionPlay.PingPong ? 2 : 1)).ToList();
        if (periods.Count == 0) return;
        float longest = periods.Max();
        period = longest;
        for (int k = 1; k <= 64; k++)
            if (periods.All(p => MathF.Abs(k * longest / p - MathF.Round(k * longest / p)) < 1e-3f)) { period = k * longest; return; }
    }
}
