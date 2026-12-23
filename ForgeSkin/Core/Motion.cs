using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization;

namespace ForgeSkin.Format;

// Attachment motions and colour changes (PLAN §4.16): a table of rows, each a trigger and what it plays. An attachment's own table
// (Attachment.Motions) moves it relative to its rest pose under its part (built-in motions, keyframe clips, or GLB model clips);
// the document's table (SkinDocument.Motions) changes colours. The plugin plays a table with MotionTable and the editor's preview
// gets the same frames from the backend (motion.sample), so both take every value from this one file.

public enum MotionAction { Spin, Orbit, Bob, Pulse, Push, Colour, Keyframes, ModelClip, ColourRamp, HueSpin }

// Once: one cycle (a state row then holds its last pose while the state holds); Loop: cycle after cycle; PingPong: forth and back.
public enum MotionPlay { Once, Loop, PingPong }

public enum MotionEase { Linear, In, Out, InOut }

// What a colour row changes: Player, every slot of that player colour (PlayerColor.Id) with a per-frame path (Emissive and Tint);
// Emissive, the glow of that game material override; Attachment, the glow of that attachment's model and screen; AllMaterials,
// every non-lens material of the gear; Tint, the albedo tint overlay of that game material override.
public enum MotionColourOf { Player, Emissive, Attachment, AllMaterials, Tint }

public sealed class Motion
{
    public int Version { get; set; } = Motions.CurrentVersion;
    public Trigger Trigger { get; set; } = Trigger.Always;
    // Set: the row runs while the state its trigger opens holds; unset: the trigger is an event that starts the row. Always always holds.
    public bool Hold { get; set; }
    public MotionAction Action { get; set; } = MotionAction.Spin;
    public float Speed { get; set; } = 1; // times the row's own time
    public MotionPlay Play { get; set; } = MotionPlay.Loop;
    public float FadeIn { get; set; } = 0.15f;
    public float FadeOut { get; set; } = 0.15f;
    public float LowAmmoFraction { get; set; } = 0.2f;

    // Built-in motions: Axis in the attachment's own frame (Unity, its rest rotation), any length but zero.
    public float[] Axis { get; set; } = { 0, 1, 0 };
    public float Rate { get; set; } = 180; // Spin, Orbit, HueSpin: degrees a second, negative the other way
    public float Radius { get; set; } = 0.01f; // Orbit: metres
    public float StartAngle { get; set; } // Orbit: degrees
    public float Amplitude { get; set; } = 0.005f; // Bob: metres; Pulse: a fraction of the scale
    public float Frequency { get; set; } = 1; // Bob, Pulse: cycles a second
    public float Distance { get; set; } = 0.01f; // Push: metres
    public float Out { get; set; } = 0.15f; // Push: seconds out
    public float In { get; set; } = 0.25f; // Push: seconds back

    // Colour and keyframe clips.
    public MotionColourOf Of { get; set; }
    public string Target { get; set; } = "";
    public float Length { get; set; } = 1; // seconds (Colour, Keyframes)
    public List<ColourKey> Keys { get; set; } = new();

    // Keyframes clip: pose keys relative to rest pose; cumulative rotation degrees allow multi-turn spins without shortest-path flip.
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public List<PoseKey>? PoseKeys { get; set; }

    // Time remapping points along a clip's timeline (Keyframes, ModelClip); null: constant 1x.
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public List<SpeedKey>? SpeedKeys { get; set; }

    // ModelClip: name of a clip in Attachment.ModelClips.
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? Clip { get; set; }

    // ColourRamp: ordered colour stops with hold and transition durations.
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public List<ColourStop>? Stops { get; set; }

    // Tint overlay opacity (0..1) for Tint, AllMaterials and Player tint slots; null uses Motions.DefaultTintOpacity.
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public float? Opacity { get; set; }
}

public sealed class ColourKey
{
    public float At { get; set; }
    public float[] Color { get; set; } = { 1, 1, 1 };
    public MotionEase Ease { get; set; }
}

// Pose keyframe relative to attachment rest pose (Unity space: metres, cumulative Euler degrees, scale multiplier).
public sealed class PoseKey
{
    public float At { get; set; }
    public float[] Position { get; set; } = { 0, 0, 0 };
    public float[] Rotation { get; set; } = { 0, 0, 0 };
    public float[] Scale { get; set; } = { 1, 1, 1 };
    public MotionEase Ease { get; set; }
}

// Speed multiplier point on a clip timeline (At in 0..Length, Speed > 0), eased to the next point.
public sealed class SpeedKey
{
    public float At { get; set; }
    public float Speed { get; set; } = 1;
    public MotionEase Ease { get; set; } = MotionEase.InOut;
}

// One stop of a cycling colour palette (ColourRamp): holds Color for Hold seconds, then eases to the next stop over Transition seconds.
public sealed class ColourStop
{
    public float[] Color { get; set; } = { 1, 1, 1 };
    public float Hold { get; set; } = 0.5f;
    public float Transition { get; set; } = 0.3f;
    public MotionEase Ease { get; set; } = MotionEase.InOut;
}

// One rigid node of an animated GLB attachment model (parents first, Unity local space).
public sealed class ModelNode
{
    public string Name { get; set; } = "";
    public int Parent { get; set; } = -1;
    public float[] Position { get; set; } = { 0, 0, 0 };
    public float[] Rotation { get; set; } = { 0, 0, 0, 1 }; // quaternion x y z w
    public float[] Scale { get; set; } = { 1, 1, 1 };
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? Mesh { get; set; }
}

public enum ModelInterp { Linear, Step }

public sealed class Vec3Key
{
    public float At { get; set; }
    public float[] Value { get; set; } = { 0, 0, 0 };
    public ModelInterp Interp { get; set; }
}

public sealed class QuatKey
{
    public float At { get; set; }
    public float[] Value { get; set; } = { 0, 0, 0, 1 };
    public ModelInterp Interp { get; set; }
}

// One animated node's delta tracks from its rest pose: Node == -1 targets the attachment root, >= 0 targets Attachment.ModelNodes[Node].
public sealed class ModelTrack
{
    public int Node { get; set; } = -1;
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public List<Vec3Key>? Position { get; set; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public List<QuatKey>? Rotation { get; set; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public List<Vec3Key>? Scale { get; set; }
}

public sealed class ModelClip
{
    public string Name { get; set; } = "";
    public float Length { get; set; } = 1;
    public List<ModelTrack> Tracks { get; set; } = new();
}

// Versioned sidecar holding all clips extracted from an attachment's GLB (.forgeskinclips JSON).
public sealed class ModelClipSet
{
    public const int CurrentVersion = 1;
    public int Version { get; set; } = CurrentVersion;
    public List<ModelClip> Clips { get; set; } = new();

    public ModelClip? Find(string? name) => string.IsNullOrEmpty(name) ? null : Clips.Find(c => c.Name == name);

    public string Write() => JsonSerializer.Serialize(this, SkinJson.Options);

    public static ModelClipSet Parse(byte[] bytes) => Parse(System.Text.Encoding.UTF8.GetString(bytes));

    public static ModelClipSet Parse(string json)
    {
        JsonObject root;
        try { root = JsonNode.Parse(json)?.AsObject() ?? throw new SkinFormatException("bad-motion", "model clips file is empty"); }
        catch (JsonException e) { throw new SkinFormatException("bad-motion", $"model clips JSON: {e.Message}"); }
        Upgrade(root);
        ModelClipSet set;
        try { set = root.Deserialize<ModelClipSet>(SkinJson.Options) ?? throw new SkinFormatException("bad-motion", "model clips file is empty"); }
        catch (JsonException e) { throw new SkinFormatException("bad-motion", $"model clips: {e.Message}"); }
        set.Validate(-1);
        return set;
    }

    static void Upgrade(JsonObject root)
    {
        int version = 0;
        if (root["version"] is JsonValue v && v.TryGetValue<int>(out var n)) version = n;
        else if (root["version"] != null) throw new SkinFormatException("bad-motion", "model clips version must be an integer");
        if (version < 0 || version > CurrentVersion)
            throw new SkinFormatException("bad-motion", $"unsupported model clips version {version}");
        while (version < CurrentVersion)
        {
            if (version == 0) { root["version"] = 1; version = 1; }
        }
    }

    // nodeCount >= 0 checks every track node index lies in [-1, nodeCount); < 0 checks only >= -1.
    public void Validate(int nodeCount)
    {
        static bool F(float v) => float.IsFinite(v);
        if (Version != CurrentVersion) throw new SkinFormatException("bad-motion", $"unsupported model clips version {Version}");
        var names = new HashSet<string>(StringComparer.Ordinal);
        foreach (var c in Clips ?? [])
        {
            if (c == null || string.IsNullOrWhiteSpace(c.Name) || !names.Add(c.Name))
                throw new SkinFormatException("bad-motion", $"model clip '{c?.Name}': empty or duplicate name");
            if (!(F(c.Length) && c.Length > 0))
                throw new SkinFormatException("bad-motion", $"model clip '{c.Name}': length above 0 seconds");
            foreach (var tr in c.Tracks ?? [])
            {
                if (tr == null || tr.Node < -1 || (nodeCount >= 0 && tr.Node >= nodeCount))
                    throw new SkinFormatException("bad-motion", $"model clip '{c.Name}': track node {tr?.Node} out of range");
                void CheckVec(List<Vec3Key>? list, string kind)
                {
                    if (list == null) return;
                    foreach (var k in list)
                        if (k == null || !(F(k.At) && k.At >= 0 && k.At <= c.Length + 1e-4f) || k.Value is not { Length: 3 } || !k.Value.All(F) || !Enum.IsDefined(k.Interp))
                            throw new SkinFormatException("bad-motion", $"model clip '{c.Name}': invalid {kind} key");
                }
                CheckVec(tr.Position, "position");
                CheckVec(tr.Scale, "scale");
                if (tr.Rotation != null)
                    foreach (var k in tr.Rotation)
                        if (k == null || !(F(k.At) && k.At >= 0 && k.At <= c.Length + 1e-4f) || k.Value is not { Length: 4 } || !k.Value.All(F)
                            || k.Value[0] * k.Value[0] + k.Value[1] * k.Value[1] + k.Value[2] * k.Value[2] + k.Value[3] * k.Value[3] < 1e-8f || !Enum.IsDefined(k.Interp))
                            throw new SkinFormatException("bad-motion", $"model clip '{c.Name}': invalid rotation key");
            }
        }
    }
}

public static class Motions
{
    public const int CurrentVersion = 1;
    public const float DefaultTintOpacity = 0.5f;
    internal const int SpeedSamples = 64;

    public static bool IsColour(MotionAction a) => a is MotionAction.Colour or MotionAction.ColourRamp or MotionAction.HueSpin;
    public static bool IsAttachment(MotionAction a) => !IsColour(a);

    // Step-by-step upgrade of a single raw motion JSON object while keeping unknown fields intact.
    public static void Upgrade(JsonObject obj)
    {
        int version = 0;
        if (obj["version"] is JsonValue v && v.TryGetValue<int>(out var n)) version = n;
        else if (obj["version"] != null) throw new SkinFormatException("bad-motion", "motion version must be an integer");
        if (version < 0 || version > CurrentVersion)
            throw new SkinFormatException("bad-motion", $"unsupported motion version {version}");
        while (version < CurrentVersion)
        {
            if (version == 0) { obj["version"] = 1; version = 1; }
        }
    }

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

    // Base clip duration in clip-time seconds before speed-key remapping.
    public static float BaseLength(Motion m, ModelClipSet? clips = null) => m.Action switch
    {
        MotionAction.ModelClip => clips?.Find(m.Clip)?.Length ?? m.Length,
        _ => m.Length,
    };

    // One cycle of `m` in seconds of its own time (before row Speed, after speed-key remapping).
    public static float Cycle(Motion m, ModelClipSet? clips = null) => m.Action switch
    {
        MotionAction.Spin or MotionAction.Orbit or MotionAction.HueSpin => 360 / Math.Abs(m.Rate),
        MotionAction.Bob or MotionAction.Pulse => 1 / m.Frequency,
        MotionAction.Push => m.Out + m.In,
        MotionAction.ColourRamp => RampLength(m.Stops),
        MotionAction.Keyframes or MotionAction.ModelClip => RemappedDuration(BaseLength(m, clips), m.SpeedKeys),
        _ => m.Length,
    };

    public static float RampLength(List<ColourStop>? stops)
    {
        if (stops is not { Count: > 0 }) return 0;
        float total = 0;
        for (int i = 0; i < stops.Count; i++) total += stops[i].Hold + stops[i].Transition;
        return total;
    }

    static float RemappedDuration(float length, List<SpeedKey>? keys)
    {
        if (keys is not { Count: > 0 }) return length;
        var sorted = SortSpeedKeys(keys);
        var lut = BuildSpeedLut(length, sorted);
        return lut[SpeedSamples];
    }

    internal static SpeedKey[] SortSpeedKeys(List<SpeedKey> keys)
    {
        var arr = keys.ToArray();
        Array.Sort(arr, static (a, b) => a.At.CompareTo(b.At));
        return arr;
    }

    internal static float EvalSpeed(SpeedKey[] keys, float x)
    {
        if (keys.Length == 1 || x <= keys[0].At) return keys[0].Speed;
        int last = keys.Length - 1;
        if (x >= keys[last].At) return keys[last].Speed;
        int a = 0;
        for (int i = 1; i < keys.Length; i++)
            if (keys[i].At <= x) a = i;
            else break;
        int next = a + 1;
        while (next < keys.Length && keys[next].At <= keys[a].At) next++;
        if (next >= keys.Length) return keys[a].Speed;
        float s = Ease(keys[a].Ease, (x - keys[a].At) / (keys[next].At - keys[a].At));
        return keys[a].Speed + (keys[next].Speed - keys[a].Speed) * s;
    }

    // Precomputes elapsed row time tau(x) = integral_0^x (1 / v(xi)) dxi across [0, length] using Simpson's rule.
    internal static float[] BuildSpeedLut(float length, SpeedKey[] sorted)
    {
        var lut = new float[SpeedSamples + 1];
        float dx = length / SpeedSamples;
        for (int i = 1; i <= SpeedSamples; i++)
        {
            float x0 = (i - 1) * dx, xm = (i - 0.5f) * dx, x1 = i * dx;
            float inv0 = 1f / EvalSpeed(sorted, x0);
            float invm = 1f / EvalSpeed(sorted, xm);
            float inv1 = 1f / EvalSpeed(sorted, x1);
            lut[i] = lut[i - 1] + dx * (inv0 + 4f * invm + inv1) / 6f;
        }
        return lut;
    }

    // Inverts tau(x) = u * tau(length) -> clip time x in [0, length].
    internal static float RemapTime(float[] lut, float length, float u)
    {
        if (u <= 0) return 0;
        if (u >= 1) return length;
        float target = u * lut[SpeedSamples];
        int lo = 0, hi = SpeedSamples;
        while (lo + 1 < hi)
        {
            int mid = (lo + hi) >> 1;
            if (lut[mid] <= target) lo = mid;
            else hi = mid;
        }
        float span = lut[hi] - lut[lo];
        float frac = span > 1e-12f ? (target - lut[lo]) / span : 0f;
        return ((lo + frac) / SpeedSamples) * length;
    }

    // The colour tables of a document's rows: one per thing changed, in the order first named; each keeps its rows' order.
    public static List<(MotionColourOf Of, string Target, List<Motion> Rows)> ByTarget(IEnumerable<Motion>? rows)
    {
        var tables = new List<(MotionColourOf Of, string Target, List<Motion> Rows)>();
        foreach (var m in rows ?? [])
        {
            var target = m.Of == MotionColourOf.AllMaterials ? "" : m.Target;
            var i = tables.FindIndex(x => x.Of == m.Of && x.Target == target);
            if (i < 0) tables.Add((m.Of, target, new List<Motion> { m }));
            else tables[i].Rows.Add(m);
        }
        return tables;
    }

    public static void Validate(SkinDocument doc, Func<string, byte[]?>? read = null)
    {
        foreach (var a in doc.Attachments)
        {
            ModelClipSet? clips = null;
            if (a.ModelClips != null && read != null)
            {
                var bytes = read(a.ModelClips);
                if (bytes != null)
                {
                    clips = ModelClipSet.Parse(bytes);
                    clips.Validate(a.ModelNodes?.Count ?? 0);
                }
            }
            foreach (var m in a.Motions ?? [])
            {
                if (m.Action == MotionAction.ModelClip && a.ModelClips == null)
                    throw new SkinFormatException("bad-motion", $"attachment {a.Id}: motion on {m.Trigger}: attachment has no model clips");
                Row(doc, m, $"attachment {a.Id}", false, clips);
            }
        }
        foreach (var m in doc.Motions ?? []) Row(doc, m, "skin", true, null);
    }

    static void Row(SkinDocument doc, Motion m, string where, bool colour, ModelClipSet? clips)
    {
        if (!Enum.IsDefined(m.Trigger)) throw new SkinFormatException("bad-trigger", $"{where}: motion trigger {m.Trigger}");
        var why = Problem(m, clips);
        if (why == null && colour != IsColour(m.Action))
            why = colour ? "the skin's own motions change colours only" : "an attachment's motion cannot change colours; colours are the skin's";
        if (why == null && IsColour(m.Action) && !(m.Of switch
        {
            MotionColourOf.AllMaterials => true,
            MotionColourOf.Player => doc.PlayerColors?.Exists(c => c.Id == m.Target) == true,
            MotionColourOf.Emissive or MotionColourOf.Tint => doc.Materials.Exists(x => x.Material == m.Target && x.Attached() == null),
            MotionColourOf.Attachment => doc.Attachments.Exists(x => x.Id == m.Target),
            _ => false,
        }))
            why = $"{m.Of} {m.Target} is not in this skin";
        if (why != null) throw new SkinFormatException("bad-motion", $"{where}: motion on {m.Trigger}: {why}");
    }

    // Why the table cannot play row `m` (its own values, not what it names in the skin), or null.
    public static string? Problem(Motion m, ModelClipSet? clips = null)
    {
        static bool F(float v) => float.IsFinite(v);
        if (m.Version < 0 || m.Version > CurrentVersion) return $"unsupported motion version {m.Version}";
        if (!Enum.IsDefined(m.Trigger) || !Enum.IsDefined(m.Action) || !Enum.IsDefined(m.Play) || !Enum.IsDefined(m.Of)) return "unknown trigger, action, play or colour target";
        if (m.Hold && !Opens(m.Trigger)) return "a held row needs a state: always, aim, reloadStart, sprint or lowAmmo";
        if (!(F(m.Speed) && m.Speed > 0) || !(F(m.FadeIn) && m.FadeIn >= 0) || !(F(m.FadeOut) && m.FadeOut >= 0) || !(m.LowAmmoFraction is >= 0 and <= 1))
            return "speed above 0, fades of 0 or more seconds, lowAmmoFraction 0 to 1";
        if (m.Opacity is { } op && !(F(op) && op is >= 0 and <= 1)) return "opacity 0 to 1";

        static string? CheckSpeedKeys(List<SpeedKey>? list, float length)
        {
            if (list == null) return null;
            foreach (var sk in list)
                if (sk == null || !(F(sk.At) && sk.At >= 0 && sk.At <= length) || !(F(sk.Speed) && sk.Speed > 0) || !Enum.IsDefined(sk.Ease))
                    return $"a speed key is at 0 to {length} s with speed above 0";
            return null;
        }

        if (m.Action == MotionAction.Colour)
        {
            if (!(F(m.Length) && m.Length > 0)) return "length above 0 seconds";
            if (m.Keys is not { Count: > 0 }) return "no colour keys";
            foreach (var k in m.Keys)
                if (k == null || !(F(k.At) && k.At >= 0 && k.At <= m.Length) || k.Color is not { Length: 3 } || !k.Color.All(F) || !Enum.IsDefined(k.Ease))
                    return $"a key is at 0 to {m.Length} s with three finite numbers";
            return null;
        }
        if (m.Action == MotionAction.ColourRamp)
        {
            if (m.Stops is not { Count: > 0 }) return "no colour stops";
            float total = 0;
            foreach (var s in m.Stops)
            {
                if (s == null || s.Color is not { Length: 3 } || !s.Color.All(F) || !(F(s.Hold) && s.Hold >= 0) || !(F(s.Transition) && s.Transition >= 0) || !Enum.IsDefined(s.Ease))
                    return "a stop needs three finite numbers and hold/transition of 0 or more seconds";
                total += s.Hold + s.Transition;
            }
            return F(total) && total > 0 ? null : "stops total time above 0 seconds";
        }
        if (m.Action == MotionAction.HueSpin)
        {
            if (!(F(m.Rate) && m.Rate != 0)) return "hue rotation needs a non-zero rate";
            return F(Cycle(m)) ? null : "its cycle is not a finite time";
        }
        if (m.Action == MotionAction.Keyframes)
        {
            if (!(F(m.Length) && m.Length > 0)) return "length above 0 seconds";
            if (m.PoseKeys is not { Count: > 0 }) return "no pose keys";
            foreach (var k in m.PoseKeys)
                if (k == null || !(F(k.At) && k.At >= 0 && k.At <= m.Length)
                    || k.Position is not { Length: 3 } || !k.Position.All(F)
                    || k.Rotation is not { Length: 3 } || !k.Rotation.All(F)
                    || k.Scale is not { Length: 3 } || !k.Scale.All(F)
                    || !Enum.IsDefined(k.Ease))
                    return $"a pose key is at 0 to {m.Length} s with finite position, rotation and scale";
            if (CheckSpeedKeys(m.SpeedKeys, m.Length) is { } badSpeed) return badSpeed;
            float cycle = Cycle(m);
            return F(cycle) && cycle > 0 ? null : "its cycle is not a finite positive time";
        }
        if (m.Action == MotionAction.ModelClip)
        {
            if (string.IsNullOrWhiteSpace(m.Clip)) return "no model clip selected";
            float length = m.Length;
            if (clips != null)
            {
                var found = clips.Find(m.Clip);
                if (found == null) return $"model clip '{m.Clip}' is not in this model";
                length = found.Length;
            }
            else if (!(F(length) && length > 0)) return "length above 0 seconds";
            if (CheckSpeedKeys(m.SpeedKeys, length) is { } badSpeed) return badSpeed;
            float cycle = Cycle(m, clips);
            return F(cycle) && cycle > 0 ? null : "its cycle is not a finite positive time";
        }

        var nums = new[] { m.Rate, m.Radius, m.StartAngle, m.Amplitude, m.Frequency, m.Distance, m.Out, m.In };
        if (!nums.All(F) || m.Axis is not { Length: 3 } || !m.Axis.All(F)) return "numbers must be finite, the axis three of them";
        if (m.Action is not MotionAction.Pulse && m.Axis.Sum(x => x * x) < 1e-12f) return "the axis has no length";
        if (m.Action is MotionAction.Spin or MotionAction.Orbit && m.Rate == 0) return "a turn needs a rate";
        if (m.Action is MotionAction.Bob or MotionAction.Pulse && !(m.Frequency > 0)) return "frequency above 0";
        if (m.Action is MotionAction.Push && !(m.Out >= 0 && m.In >= 0 && m.Out + m.In > 0)) return "out and in of 0 or more seconds, together above 0";
        return F(Cycle(m)) ? null : "its cycle is not a finite time";
    }
}

// One table played: which rows run and how far each has faded, by the conflict rules of PLAN §4.16. Always rows are the base layer:
// every one runs all the time and their effects combine. On top of it one more row runs: a running event row interrupts the held
// states and, once done, hands back to the uppermost state that holds; the same event again restarts it. Built-in motions stack on
// top of the pose given by Keyframes/ModelClip rows. Allocates nothing after it is built. Rows must have passed Motions.Validate.
public sealed class MotionTable
{
    public readonly Motion[] Rows;
    readonly float[] _start, _weight, _axis, _e1, _e2, _cycles, _baseLen;
    readonly bool[] _held;
    readonly PoseKey[]?[] _poseKeys;
    readonly ColourKey[]?[] _colourKeys;
    readonly float[]?[] _speedLuts;
    readonly ModelClip?[] _clips;
    int _event = -1;
    float _last = float.NaN;

    public readonly float[] Offset = new float[3], Turn = new float[4], Scale = new float[3], Add = new float[3];
    public float Keep = 1;
    public float BaseHue, BaseHueWeight, TopHue, TopHueWeight;
    public float TintStrength;
    public float LastClipTime { get; private set; }

    public readonly int NodeCount;
    public readonly float[] NodeOffsets, NodeTurns, NodeScales;
    public readonly bool[] NodeActive;

    // Some row shows (a weight above 0): the caller writes the result; when it turns false the rest pose or base goes back once.
    public bool Active { get; private set; }

    public MotionTable(IReadOnlyList<Motion> rows, float time, ModelClipSet? clips = null, int nodeCount = 0)
    {
        Rows = rows.ToArray();
        int n = Rows.Length;
        _start = new float[n];
        _weight = new float[n];
        _held = new bool[n];
        _axis = new float[n * 3];
        _e1 = new float[n * 3];
        _e2 = new float[n * 3];
        _cycles = new float[n];
        _baseLen = new float[n];
        _poseKeys = new PoseKey[]?[n];
        _colourKeys = new ColourKey[]?[n];
        _speedLuts = new float[]?[n];
        _clips = new ModelClip?[n];

        int maxNodes = Math.Max(0, nodeCount);
        for (int i = 0; i < n; i++)
        {
            var m = Rows[i];
            if (m.Trigger == Trigger.Always) { _held[i] = true; _start[i] = time; }
            var a = m.Axis is { Length: 3 } ax ? ax : new float[] { 0, 1, 0 };
            float len = MathF.Sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]);
            if (!(len > 0)) { a = new float[] { 0, 1, 0 }; len = 1; }
            float x = a[0] / len, y = a[1] / len, z = a[2] / len;
            _axis[i * 3] = x; _axis[i * 3 + 1] = y; _axis[i * 3 + 2] = z;
            float rx = MathF.Abs(y) < 0.9f ? 0 : 1, ry = MathF.Abs(y) < 0.9f ? 1 : 0;
            float cx = ry * z, cy = -rx * z, cz = rx * y - ry * x;
            float cl = MathF.Sqrt(cx * cx + cy * cy + cz * cz);
            _e1[i * 3] = cx / cl; _e1[i * 3 + 1] = cy / cl; _e1[i * 3 + 2] = cz / cl;
            _e2[i * 3] = y * _e1[i * 3 + 2] - z * _e1[i * 3 + 1];
            _e2[i * 3 + 1] = z * _e1[i * 3] - x * _e1[i * 3 + 2];
            _e2[i * 3 + 2] = x * _e1[i * 3 + 1] - y * _e1[i * 3];

            if (m.Action == MotionAction.Keyframes && m.PoseKeys is { Count: > 0 })
            {
                var pk = m.PoseKeys.ToArray();
                Array.Sort(pk, static (u, v) => u.At.CompareTo(v.At));
                _poseKeys[i] = pk;
            }
            if (m.Action == MotionAction.Colour && m.Keys is { Count: > 0 })
            {
                var ck = m.Keys.ToArray();
                Array.Sort(ck, static (u, v) => u.At.CompareTo(v.At));
                _colourKeys[i] = ck;
            }
            if (m.Action == MotionAction.ModelClip && clips != null)
            {
                var clip = clips.Find(m.Clip);
                _clips[i] = clip;
                if (clip != null)
                    foreach (var tr in clip.Tracks)
                        if (tr.Node + 1 > maxNodes) maxNodes = tr.Node + 1;
            }
            _baseLen[i] = Motions.BaseLength(m, clips);
            if (m.Action is MotionAction.Keyframes or MotionAction.ModelClip && m.SpeedKeys is { Count: > 0 })
            {
                var sorted = Motions.SortSpeedKeys(m.SpeedKeys);
                _speedLuts[i] = Motions.BuildSpeedLut(_baseLen[i], sorted);
                _cycles[i] = _speedLuts[i]![Motions.SpeedSamples];
            }
            else _cycles[i] = Motions.Cycle(m, clips);
        }

        NodeCount = maxNodes;
        NodeOffsets = maxNodes > 0 ? new float[maxNodes * 3] : Array.Empty<float>();
        NodeTurns = maxNodes > 0 ? new float[maxNodes * 4] : Array.Empty<float>();
        NodeScales = maxNodes > 0 ? new float[maxNodes * 3] : Array.Empty<float>();
        NodeActive = maxNodes > 0 ? new bool[maxNodes] : Array.Empty<bool>();
        Update(time);
    }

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

    public void LowAmmoEnded(float fraction)
    {
        for (int i = 0; i < Rows.Length; i++)
            if (Rows[i].Hold && Rows[i].Trigger == Trigger.LowAmmo && Rows[i].LowAmmoFraction == fraction) _held[i] = false;
    }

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

    float Local(int i, float time) => Math.Max(0, time - _start[i]) * Rows[i].Speed;

    float Phase(int i, float time, out bool done)
    {
        var m = Rows[i];
        float cycle = _cycles[i];
        float u = cycle > 0 ? Local(i, time) / cycle : 0;
        done = m.Play == MotionPlay.Once && u >= 1;
        if (m.Play == MotionPlay.Once) return Math.Min(u, 1);
        if (m.Play == MotionPlay.Loop) return u % 1;
        float p = u % 2;
        return p > 1 ? 2 - p : p;
    }

    float ClipTime(int i, float u) => _speedLuts[i] is { } lut ? Motions.RemapTime(lut, _baseLen[i], u) : u * _baseLen[i];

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
            _weight[i] = w;
            any |= w > 0;
        }

        Offset[0] = Offset[1] = Offset[2] = 0;
        Turn[0] = Turn[1] = Turn[2] = 0; Turn[3] = 1;
        Scale[0] = Scale[1] = Scale[2] = 1;
        Add[0] = Add[1] = Add[2] = 0;
        Keep = 1;
        BaseHue = BaseHueWeight = TopHue = TopHueWeight = TintStrength = 0;
        for (int j = 0; j < NodeCount; j++)
        {
            NodeActive[j] = false;
            NodeOffsets[j * 3] = NodeOffsets[j * 3 + 1] = NodeOffsets[j * 3 + 2] = 0;
            NodeTurns[j * 4] = NodeTurns[j * 4 + 1] = NodeTurns[j * 4 + 2] = 0; NodeTurns[j * 4 + 3] = 1;
            NodeScales[j * 3] = NodeScales[j * 3 + 1] = NodeScales[j * 3 + 2] = 1;
        }
        Active = any;
        if (!any) return;

        // Pass 1: base pose from Keyframes and ModelClip rows (Always first, then active event/state).
        float bp0 = 0, bp1 = 0, bp2 = 0;
        float bqx = 0, bqy = 0, bqz = 0, bqw = 1;
        float bs0 = 1, bs1 = 1, bs2 = 1;
        bool hasBasePose = false;

        // Pass 2: built-in motions stacked on top of the base pose.
        float mo0 = 0, mo1 = 0, mo2 = 0;
        float mqx = 0, mqy = 0, mqz = 0, mqw = 1;
        float ms0 = 1, ms1 = 1, ms2 = 1;
        float tintOpSum = 0, tintOpW = 0;

        for (int layer = 0; layer < 2; layer++)
        {
            bool wantAlways = layer == 0;
            for (int i = 0; i < Rows.Length; i++)
            {
                var m = Rows[i];
                if ((m.Trigger == Trigger.Always) != wantAlways) continue;
                float w = _weight[i];
                if (w <= 0) continue;
                float u = Phase(i, time, out _);
                int k = i * 3;
                const float Tau = MathF.PI * 2;
                switch (m.Action)
                {
                    case MotionAction.Keyframes:
                        {
                            var keys = _poseKeys[i];
                            if (keys == null || keys.Length == 0) break;
                            float ct = ClipTime(i, u);
                            LastClipTime = ct;
                            EvalPose(keys, ct, out float px, out float py, out float pz, out float rx, out float ry, out float rz, out float sx, out float sy, out float sz);
                            bp0 += px * w; bp1 += py * w; bp2 += pz * w;
                            EulerToQuat(rx * w, ry * w, rz * w, out float qx, out float qy, out float qz, out float qw);
                            QuatMul(bqx, bqy, bqz, bqw, qx, qy, qz, qw, out bqx, out bqy, out bqz, out bqw);
                            bs0 *= 1 + (sx - 1) * w; bs1 *= 1 + (sy - 1) * w; bs2 *= 1 + (sz - 1) * w;
                            hasBasePose = true;
                            break;
                        }
                    case MotionAction.ModelClip:
                        {
                            var clip = _clips[i];
                            if (clip == null) break;
                            float ct = ClipTime(i, u);
                            LastClipTime = ct;
                            for (int ti = 0; ti < clip.Tracks.Count; ti++)
                            {
                                var tr = clip.Tracks[ti];
                                EvalModelTrack(tr, ct, out float px, out float py, out float pz, out float qx, out float qy, out float qz, out float qw, out float sx, out float sy, out float sz);
                                QuatSlerpIdentity(qx, qy, qz, qw, w, out qx, out qy, out qz, out qw);
                                if (tr.Node < 0)
                                {
                                    bp0 += px * w; bp1 += py * w; bp2 += pz * w;
                                    QuatMul(bqx, bqy, bqz, bqw, qx, qy, qz, qw, out bqx, out bqy, out bqz, out bqw);
                                    bs0 *= 1 + (sx - 1) * w; bs1 *= 1 + (sy - 1) * w; bs2 *= 1 + (sz - 1) * w;
                                    hasBasePose = true;
                                }
                                else if (tr.Node < NodeCount)
                                {
                                    int ni = tr.Node;
                                    NodeActive[ni] = true;
                                    NodeOffsets[ni * 3] += px * w; NodeOffsets[ni * 3 + 1] += py * w; NodeOffsets[ni * 3 + 2] += pz * w;
                                    QuatMul(NodeTurns[ni * 4], NodeTurns[ni * 4 + 1], NodeTurns[ni * 4 + 2], NodeTurns[ni * 4 + 3], qx, qy, qz, qw,
                                        out NodeTurns[ni * 4], out NodeTurns[ni * 4 + 1], out NodeTurns[ni * 4 + 2], out NodeTurns[ni * 4 + 3]);
                                    NodeScales[ni * 3] *= 1 + (sx - 1) * w; NodeScales[ni * 3 + 1] *= 1 + (sy - 1) * w; NodeScales[ni * 3 + 2] *= 1 + (sz - 1) * w;
                                }
                            }
                            break;
                        }
                    case MotionAction.Spin:
                        {
                            float half = MathF.Sign(m.Rate) * Tau * u * w / 2, s = MathF.Sin(half), c = MathF.Cos(half);
                            QuatMul(mqx, mqy, mqz, mqw, _axis[k] * s, _axis[k + 1] * s, _axis[k + 2] * s, c, out mqx, out mqy, out mqz, out mqw);
                            break;
                        }
                    case MotionAction.Orbit:
                        {
                            float a = m.StartAngle * MathF.PI / 180 + MathF.Sign(m.Rate) * Tau * u, r = m.Radius * w, ca = MathF.Cos(a), sa = MathF.Sin(a);
                            mo0 += r * (ca * _e1[k] + sa * _e2[k]);
                            mo1 += r * (ca * _e1[k + 1] + sa * _e2[k + 1]);
                            mo2 += r * (ca * _e1[k + 2] + sa * _e2[k + 2]);
                            break;
                        }
                    case MotionAction.Bob:
                        {
                            float d = m.Amplitude * MathF.Sin(Tau * u) * w;
                            mo0 += d * _axis[k]; mo1 += d * _axis[k + 1]; mo2 += d * _axis[k + 2];
                            break;
                        }
                    case MotionAction.Pulse:
                        {
                            float f = 1 + m.Amplitude * (1 - MathF.Cos(Tau * u)) / 2 * w;
                            ms0 *= f; ms1 *= f; ms2 *= f;
                            break;
                        }
                    case MotionAction.Push:
                        {
                            float t = u * (m.Out + m.In);
                            float e = t < m.Out ? Motions.Ease(MotionEase.InOut, m.Out > 0 ? t / m.Out : 1) : 1 - Motions.Ease(MotionEase.InOut, m.In > 0 ? (t - m.Out) / m.In : 1);
                            float d = m.Distance * e * w;
                            mo0 += d * _axis[k]; mo1 += d * _axis[k + 1]; mo2 += d * _axis[k + 2];
                            break;
                        }
                    case MotionAction.Colour:
                        {
                            EvalColour(_colourKeys[i]!, u * m.Length, out float r, out float g, out float b);
                            Keep *= 1 - w;
                            Add[0] = Add[0] * (1 - w) + r * w;
                            Add[1] = Add[1] * (1 - w) + g * w;
                            Add[2] = Add[2] * (1 - w) + b * w;
                            tintOpSum += (m.Opacity ?? Motions.DefaultTintOpacity) * w;
                            tintOpW += w;
                            break;
                        }
                    case MotionAction.ColourRamp:
                        {
                            EvalRamp(m.Stops!, u * _cycles[i], out float r, out float g, out float b);
                            Keep *= 1 - w;
                            Add[0] = Add[0] * (1 - w) + r * w;
                            Add[1] = Add[1] * (1 - w) + g * w;
                            Add[2] = Add[2] * (1 - w) + b * w;
                            tintOpSum += (m.Opacity ?? Motions.DefaultTintOpacity) * w;
                            tintOpW += w;
                            break;
                        }
                    case MotionAction.HueSpin:
                        {
                            float deg = MathF.Sign(m.Rate) * 360f * u;
                            if (wantAlways)
                            {
                                BaseHue += deg;
                                BaseHueWeight = 1 - (1 - BaseHueWeight) * (1 - w);
                            }
                            else
                            {
                                TopHue += deg;
                                TopHueWeight = 1 - (1 - TopHueWeight) * (1 - w);
                            }
                            tintOpSum += (m.Opacity ?? Motions.DefaultTintOpacity) * w;
                            tintOpW += w;
                            break;
                        }
                }
            }
        }

        if (hasBasePose)
        {
            // Built-in motion stacks in the orientation of the keyframe/clip base pose.
            RotateVec(bqx, bqy, bqz, bqw, mo0, mo1, mo2, out float ro0, out float ro1, out float ro2);
            Offset[0] = bp0 + ro0; Offset[1] = bp1 + ro1; Offset[2] = bp2 + ro2;
            QuatMul(bqx, bqy, bqz, bqw, mqx, mqy, mqz, mqw, out Turn[0], out Turn[1], out Turn[2], out Turn[3]);
            Scale[0] = bs0 * ms0; Scale[1] = bs1 * ms1; Scale[2] = bs2 * ms2;
        }
        else
        {
            Offset[0] = mo0; Offset[1] = mo1; Offset[2] = mo2;
            Turn[0] = mqx; Turn[1] = mqy; Turn[2] = mqz; Turn[3] = mqw;
            Scale[0] = ms0; Scale[1] = ms1; Scale[2] = ms2;
        }

        if (tintOpW > 0)
        {
            float coverage = 1 - Keep * (1 - BaseHueWeight) * (1 - TopHueWeight);
            TintStrength = Math.Clamp(coverage * (tintOpSum / tintOpW), 0f, 1f);
        }
    }

    // Evaluates this table's colour effect on a material's base sRGB colour (br, bg, bb). Zero allocations.
    public void ApplyColour(float br, float bg, float bb, out float r, out float g, out float b)
    {
        r = br; g = bg; b = bb;
        if (BaseHueWeight > 0)
        {
            RotateHue(r, g, b, BaseHue, out float hr, out float hg, out float hb);
            r += (hr - r) * BaseHueWeight;
            g += (hg - g) * BaseHueWeight;
            b += (hb - b) * BaseHueWeight;
        }
        r = r * Keep + Add[0];
        g = g * Keep + Add[1];
        b = b * Keep + Add[2];
        if (TopHueWeight > 0)
        {
            RotateHue(r, g, b, TopHue, out float hr, out float hg, out float hb);
            r += (hr - r) * TopHueWeight;
            g += (hg - g) * TopHueWeight;
            b += (hb - b) * TopHueWeight;
        }
    }

    // Rotates hue in HSV while preserving saturation and value (including HDR glow values > 1).
    public static void RotateHue(float r, float g, float b, float degrees, out float hr, out float hg, out float hb)
    {
        float max = MathF.Max(r, MathF.Max(g, b));
        float min = MathF.Min(r, MathF.Min(g, b));
        float d = max - min;
        if (d <= 1e-6f || max <= 1e-6f) { hr = r; hg = g; hb = b; return; }
        float h;
        if (max == r) h = 60f * (((g - b) / d) % 6f);
        else if (max == g) h = 60f * ((b - r) / d + 2f);
        else h = 60f * ((r - g) / d + 4f);
        h = ((h + degrees) % 360f + 360f) % 360f;
        float s = d / max;
        float c = max * s;
        float x = c * (1f - MathF.Abs((h / 60f) % 2f - 1f));
        float m = max - c;
        if (h < 60f) { hr = c + m; hg = x + m; hb = m; }
        else if (h < 120f) { hr = x + m; hg = c + m; hb = m; }
        else if (h < 180f) { hr = m; hg = c + m; hb = x + m; }
        else if (h < 240f) { hr = m; hg = x + m; hb = c + m; }
        else if (h < 300f) { hr = x + m; hg = m; hb = c + m; }
        else { hr = c + m; hg = m; hb = x + m; }
    }

    // Unity Quaternion.Euler(x, y, z) = qy * qx * qz (Z, then X, then Y).
    public static void EulerToQuat(float xDeg, float yDeg, float zDeg, out float qx, out float qy, out float qz, out float qw)
    {
        const float HalfDeg = MathF.PI / 360f;
        float hx = xDeg * HalfDeg, hy = yDeg * HalfDeg, hz = zDeg * HalfDeg;
        float sx = MathF.Sin(hx), cx = MathF.Cos(hx);
        float sy = MathF.Sin(hy), cy = MathF.Cos(hy);
        float sz = MathF.Sin(hz), cz = MathF.Cos(hz);
        qx = cy * sx * cz + sy * cx * sz;
        qy = sy * cx * cz - cy * sx * sz;
        qz = cy * cx * sz - sy * sx * cz;
        qw = cy * cx * cz + sy * sx * sz;
    }

    static void QuatMul(float ax, float ay, float az, float aw, float bx, float by, float bz, float bw, out float x, out float y, out float z, out float w)
    {
        x = aw * bx + ax * bw + ay * bz - az * by;
        y = aw * by - ax * bz + ay * bw + az * bx;
        z = aw * bz + ax * by - ay * bx + az * bw;
        w = aw * bw - ax * bx - ay * by - az * bz;
    }

    static void RotateVec(float qx, float qy, float qz, float qw, float vx, float vy, float vz, out float rx, out float ry, out float rz)
    {
        float tx = 2f * (qy * vz - qz * vy);
        float ty = 2f * (qz * vx - qx * vz);
        float tz = 2f * (qx * vy - qy * vx);
        rx = vx + qw * tx + (qy * tz - qz * ty);
        ry = vy + qw * ty + (qz * tx - qx * tz);
        rz = vz + qw * tz + (qx * ty - qy * tx);
    }

    static void QuatSlerp(float ax, float ay, float az, float aw, float bx, float by, float bz, float bw, float t, out float x, out float y, out float z, out float w)
    {
        float dot = ax * bx + ay * by + az * bz + aw * bw;
        if (dot < 0f) { dot = -dot; bx = -bx; by = -by; bz = -bz; bw = -bw; }
        if (dot > 0.9995f)
        {
            x = ax + (bx - ax) * t; y = ay + (by - ay) * t; z = az + (bz - az) * t; w = aw + (bw - aw) * t;
        }
        else
        {
            float theta = MathF.Acos(Math.Clamp(dot, -1f, 1f));
            float sinT = MathF.Sin(theta);
            float w0 = MathF.Sin((1f - t) * theta) / sinT, w1 = MathF.Sin(t * theta) / sinT;
            x = ax * w0 + bx * w1; y = ay * w0 + by * w1; z = az * w0 + bz * w1; w = aw * w0 + bw * w1;
        }
        float inv = 1f / MathF.Sqrt(x * x + y * y + z * z + w * w);
        x *= inv; y *= inv; z *= inv; w *= inv;
    }

    static void QuatSlerpIdentity(float qx, float qy, float qz, float qw, float t, out float x, out float y, out float z, out float w)
    {
        if (t >= 1f) { x = qx; y = qy; z = qz; w = qw; return; }
        if (t <= 0f) { x = 0; y = 0; z = 0; w = 1; return; }
        QuatSlerp(0, 0, 0, 1, qx, qy, qz, qw, t, out x, out y, out z, out w);
    }

    static void EvalColour(ColourKey[] keys, float t, out float r, out float g, out float b)
    {
        int a = 0;
        for (int i = 1; i < keys.Length; i++)
            if (keys[i].At <= t) a = i;
            else break;
        int next = a + 1;
        while (next < keys.Length && keys[next].At <= keys[a].At) next++;
        var ca = keys[a].Color;
        if (t <= keys[a].At || next >= keys.Length) { r = ca[0]; g = ca[1]; b = ca[2]; return; }
        float s = Motions.Ease(keys[a].Ease, (t - keys[a].At) / (keys[next].At - keys[a].At));
        var cb = keys[next].Color;
        r = ca[0] + (cb[0] - ca[0]) * s;
        g = ca[1] + (cb[1] - ca[1]) * s;
        b = ca[2] + (cb[2] - ca[2]) * s;
    }

    static void EvalRamp(List<ColourStop> stops, float t, out float r, out float g, out float b)
    {
        float acc = 0;
        for (int i = 0; i < stops.Count; i++)
        {
            var cur = stops[i];
            float span = cur.Hold + cur.Transition;
            if (t <= acc + span || i == stops.Count - 1)
            {
                float local = t - acc;
                var ca = cur.Color;
                if (local <= cur.Hold || cur.Transition <= 0) { r = ca[0]; g = ca[1]; b = ca[2]; return; }
                float frac = Math.Clamp((local - cur.Hold) / cur.Transition, 0f, 1f);
                float s = Motions.Ease(cur.Ease, frac);
                var cb = stops[(i + 1) % stops.Count].Color;
                r = ca[0] + (cb[0] - ca[0]) * s;
                g = ca[1] + (cb[1] - ca[1]) * s;
                b = ca[2] + (cb[2] - ca[2]) * s;
                return;
            }
            acc += span;
        }
        var last = stops[^1].Color;
        r = last[0]; g = last[1]; b = last[2];
    }

    static void EvalPose(PoseKey[] keys, float t, out float px, out float py, out float pz, out float rx, out float ry, out float rz, out float sx, out float sy, out float sz)
    {
        int a = 0;
        for (int i = 1; i < keys.Length; i++)
            if (keys[i].At <= t) a = i;
            else break;
        int next = a + 1;
        while (next < keys.Length && keys[next].At <= keys[a].At) next++;
        var ka = keys[a];
        if (t <= ka.At || next >= keys.Length)
        {
            px = ka.Position[0]; py = ka.Position[1]; pz = ka.Position[2];
            rx = ka.Rotation[0]; ry = ka.Rotation[1]; rz = ka.Rotation[2];
            sx = ka.Scale[0]; sy = ka.Scale[1]; sz = ka.Scale[2];
            return;
        }
        var kb = keys[next];
        float s = Motions.Ease(ka.Ease, (t - ka.At) / (kb.At - ka.At));
        px = ka.Position[0] + (kb.Position[0] - ka.Position[0]) * s;
        py = ka.Position[1] + (kb.Position[1] - ka.Position[1]) * s;
        pz = ka.Position[2] + (kb.Position[2] - ka.Position[2]) * s;
        rx = ka.Rotation[0] + (kb.Rotation[0] - ka.Rotation[0]) * s;
        ry = ka.Rotation[1] + (kb.Rotation[1] - ka.Rotation[1]) * s;
        rz = ka.Rotation[2] + (kb.Rotation[2] - ka.Rotation[2]) * s;
        sx = ka.Scale[0] + (kb.Scale[0] - ka.Scale[0]) * s;
        sy = ka.Scale[1] + (kb.Scale[1] - ka.Scale[1]) * s;
        sz = ka.Scale[2] + (kb.Scale[2] - ka.Scale[2]) * s;
    }

    static void EvalVec3(List<Vec3Key>? list, float t, float dx, float dy, float dz, out float x, out float y, out float z)
    {
        if (list == null || list.Count == 0) { x = dx; y = dy; z = dz; return; }
        int a = 0;
        for (int i = 1; i < list.Count; i++)
            if (list[i].At <= t) a = i;
            else break;
        int next = a + 1;
        while (next < list.Count && list[next].At <= list[a].At) next++;
        var ka = list[a];
        if (t <= ka.At || next >= list.Count || ka.Interp == ModelInterp.Step)
        {
            x = ka.Value[0]; y = ka.Value[1]; z = ka.Value[2];
            return;
        }
        var kb = list[next];
        float s = (t - ka.At) / (kb.At - ka.At);
        x = ka.Value[0] + (kb.Value[0] - ka.Value[0]) * s;
        y = ka.Value[1] + (kb.Value[1] - ka.Value[1]) * s;
        z = ka.Value[2] + (kb.Value[2] - ka.Value[2]) * s;
    }

    static void EvalModelTrack(ModelTrack tr, float t, out float px, out float py, out float pz, out float qx, out float qy, out float qz, out float qw, out float sx, out float sy, out float sz)
    {
        EvalVec3(tr.Position, t, 0, 0, 0, out px, out py, out pz);
        EvalVec3(tr.Scale, t, 1, 1, 1, out sx, out sy, out sz);
        var list = tr.Rotation;
        if (list == null || list.Count == 0) { qx = 0; qy = 0; qz = 0; qw = 1; return; }
        int a = 0;
        for (int i = 1; i < list.Count; i++)
            if (list[i].At <= t) a = i;
            else break;
        int next = a + 1;
        while (next < list.Count && list[next].At <= list[a].At) next++;
        var ka = list[a];
        if (t <= ka.At || next >= list.Count || ka.Interp == ModelInterp.Step)
        {
            qx = ka.Value[0]; qy = ka.Value[1]; qz = ka.Value[2]; qw = ka.Value[3];
            return;
        }
        var kb = list[next];
        float s = (t - ka.At) / (kb.At - ka.At);
        QuatSlerp(ka.Value[0], ka.Value[1], ka.Value[2], ka.Value[3], kb.Value[0], kb.Value[1], kb.Value[2], kb.Value[3], s, out qx, out qy, out qz, out qw);
    }

    // When the table has settled into a repeat: after Warm seconds from its start it repeats every Period seconds (0: holds still).
    public void Settle(out float warm, out float period)
    {
        warm = 0;
        period = 0;
        for (int i = 0; i < Rows.Length; i++)
            if (Rows[i].Trigger == Trigger.Always)
                warm = Math.Max(warm, Rows[i].FadeIn + (Rows[i].Play == MotionPlay.Once ? _cycles[i] / Rows[i].Speed : 0));
        var periods = new List<float>();
        for (int i = 0; i < Rows.Length; i++)
            if (Rows[i].Trigger == Trigger.Always && Rows[i].Play != MotionPlay.Once)
                periods.Add(_cycles[i] / Rows[i].Speed * (Rows[i].Play == MotionPlay.PingPong ? 2 : 1));
        if (periods.Count == 0) return;
        float longest = periods.Max();
        period = longest;
        for (int k = 1; k <= 64; k++)
            if (periods.All(p => MathF.Abs(k * longest / p - MathF.Round(k * longest / p)) < 1e-3f)) { period = k * longest; return; }
    }
}
