using System.Numerics;
using System.Text.Json;

namespace ForgeSkin.Format;

// A weapon inspect motion (PLAN §4.14; the format for authors: Mods/ForgeSkin/DEVELOPERS.md, "Weapon inspect motions"): one JSON file,
// Core/inspect/<id>.json, traced frame by frame from a reference video. Its keys say what the picture shows and nothing else: where
// the gun is in the camera, where each wrist is and how it is turned, how far every finger joint is bent, where each moving part of
// the gun is. Playing it is reading between the keys (At): no pose is solved, corrected, fitted or replaced.
//
// Spaces. The view: the item camera's, metres, x right, y up, z ahead of the eye. The gun's own: its transform's (a gun's bore along
// z, its top y). A turn is a quaternion [x, y, z, w] or three angles in degrees [x, y, z] as Unity's Euler has them (y turns the
// muzzle to the right, x tips it down, z rolls the top to the left). A hand's pose is its wrist's place and the palm's frame
// (InspectHand: -x from the wrist to the middle knuckle, +z toward the thumb, the palm facing -y on the left hand and +y on the right).
//
// What a key's pose is written in (InspectIn):
//   the gun      "view" (the default): the grip point (where the game's grip hand holds it) and the gun's turn in the view;
//                "hold": that point's move and the gun's turn from the hold the game has it in, about the view's axes;
//                a key with only "t" is the game's hold itself.
//   a hand       "view" (the default); "hold": relative to the live hand target in its palm frame;
//               "gun": from the grip point, in the gun's axes; a part's name: from that part's pivot, in the
//                gun's axes turned with the part, so the hand lies on that part of whichever gun plays the motion; a key with only
//                "t" is where the game holds that hand on the gun.
//   a part       "gun" (the default): its pivot's move from rest in the gun's axes and its turn about the pivot (a part whose node
//                hangs under another part's node goes with that part first); "off" or "grip": its pivot and turn in that hand's
//                palm frame, so a part a hand holds goes with the hand; "view": its pivot and turn in the view, free of the
//                gun and of both hands (a round thrown out of the port); a key with only "t" is the part at rest.
// Between two keys written in one frame the pose runs on a monotone cubic through the keys (Steffen: it passes through every key and
// never beyond what the keys say); between two keys written in different frames both are taken to the view as their frames stand
// now and blended on a smooth step. Every track starts and ends on a key of the game's own (only "t"), so a look leaves the game's
// hold and comes back to it without a jump.
public enum InspectIn : byte { Hold, View, Gun, Part, Off, Grip, Air }

// One key of a track. `Part`: the part a hand key is written on (In == Part). `Fingers`: the hand's 15 joints (thumb to little
// finger, knuckle first) as shares 0..1 of each joint's range, then the thumb's spread and oppose and the four fingers' sideways turns -1..1 (ForgeCore FingerBend.ByJoints);
// then how much of that shape shows over the game's own grip (1 unless the key says) and, per finger, whether the key writes it (a finger it does not write is the game's); null: the fingers are the game's own grip at this key. `Elbow`: where the arm's elbow bends toward, in the view; null: out of the
// picture (InspectClip.ElbowOut), and on a key of the game's hold the game's own elbow.
public readonly record struct InspectKey(float Time, InspectIn In, int Part, Vector3 Pos, Quaternion Rot, bool Show = true, float[]? Fingers = null, Vector3? Elbow = null, bool RelativeHand = false, InspectFingerSample? FingerSample = null);

// Canonical joint turns and the share of each finger over the game's grip, from thumb to little finger.
public sealed record InspectFingerSample(Quaternion[] Turns, float[] Weights);

// A moving part of the gun: its name in the motion, the node names it is found by on a gun (the first the gun has; "@mag" the
// magazine's mount, "@sight" the sight, "@round" a copy of the magazine's top round at the shell-eject point, hidden until a key
// shows it), and where its pivot is: the middle of its meshes' box, or (`NodePivot`) its node's origin (a hinge, a cylinder's axis).
// `Optional`: a gun without it still plays the motion. `Carrier`: of its node's children only those that are or hold another part
// of the motion move with it (the game's revolver: the crane's node also holds the barrel and the frame).
public sealed record InspectClipPart(string Name, string[] Nodes, bool Optional, bool NodePivot, bool Carrier)
{
    public const string Magazine = "@mag", Sight = "@sight", Round = "@round";
    public bool IsRound => Nodes.Length == 1 && Nodes[0] == Round;
    public int Follow { get; init; } = -1;
}

// What a motion needs of the gun that plays it, measured at rest in the gun's own space: the grip point, each part's pivot and the
// part whose node it hangs under (-1: none).
public sealed class InspectBind
{
    public Vector3 GripIn;
    public Vector3[] Pivot = [];
    public int[] Under = [];
}

// What the game has this frame, in the view: the gun as the look has posed it, both hands' IK targets as the game put them on that
// gun (palm frames), both shoulders, and both elbows as the game bent them when the look started.
public struct InspectLive
{
    public Vector3 GunAt, GripAt, OffAt, GripShoulder, OffShoulder, GripElbow, OffElbow;
    public Quaternion Gun, Grip, Off;
    public Quaternion HoldTurn;
    public Vector2 GripLengths, OffLengths;
}

// One frame of a look: both hands' IK targets (palm frames) and elbow goals in the view, and every part's move from rest in the
// gun's space (a point p of it at rest lies at R p + T) with whether a part the look adds is drawn.
public sealed class InspectFrame
{
    public Vector3 GripAt, OffAt, GripElbow, OffElbow;
    public Quaternion Grip, Off;
    public Quaternion[] PartTurn = [];
    public Vector3[] PartMove = [];
    public bool[] PartShown = [];
    public float GripBeyond, OffBeyond;
    internal int[] PartDriver = [];
    internal byte[] State = [];
    internal InspectLive Live, Native;
    internal InspectBind Bind = null!;
    internal float Time, Weight;
}

public sealed class InspectClip
{
    public const int FingerValues = 21;
    // An interruption puts the gun back this fast.
    public const float FadeOut = 0.15f;
    public float InterruptSeconds => Repeat.HasValue ? 0.90f : FadeOut;

    // A loop stops spinning at the interruption sample, then eases to the native hold.
    internal float InterruptWeight(float elapsed)
    {
        var u = Math.Clamp(elapsed / InterruptSeconds, 0f, 1f);
        return 1f - (Repeat.HasValue ? Smooth(u) : u);
    }
    // The tangent of half the item camera's vertical view a motion is traced in when its file gives no "fov".
    public const float ViewTanHalf = 0.5625f;

    public string Id { get; }
    // How a motion is named between players and in a recording: FNV-1a 32 of its id.
    public uint Number { get; }
    public string[] Kinds { get; }
    public uint[] Gears { get; }
    // The tangent of half the vertical view the motion was traced in (the reference video's): the plugin widens the item camera to it
    // while the look plays, and the trace tool renders with it.
    public float TanHalf { get; }
    public float Seconds { get; }
    public InspectClipPart[] Parts { get; }
    public InspectKey[] Gun { get; }
    public InspectKey[] Grip { get; }
    public InspectKey[] Off { get; }
    readonly bool _relativeGun, _holdGunOnly, _holdHandsOnly;
    // The stretch that plays round and round ("loop": [from, to], seconds) until another action interrupts the motion.
    // null: the motion plays through once.
    public (float From, float To)? Repeat { get; private init; }
    bool Linear { get; init; }
    readonly bool _sampledGrip, _sampledOff;
    InspectKey[] ItemFov { get; init; } = [];
    InspectKey[] Placement { get; init; } = [];
    public bool HasItemFov => ItemFov.Length != 0;
    public bool HasPlacement => Placement.Length != 0;
    public bool FollowHold { get; private init; }
    // The authored gun and hands can share the live hold's rigid motion. Legacy clips keep their original view-space playback.
    public bool CarriesLiveHold => (_relativeGun || FollowHold && _holdGunOnly) && _holdHandsOnly && HasItemFov && Head.Length == 0;

    // The motion's time at `elapsed` seconds of play, already at the gun kind's pace.
    public float TimeAt(float elapsed) =>
        Repeat is var (from, to) && elapsed >= to ? from + (elapsed - to) % (to - from) : MathF.Min(elapsed, Seconds);
    // The head: where the eye is and how it is turned against the view the motion started in (empty: the head does not move).
    // Every other track is written in that starting view; what the eye then sees of them is GunAt's and Pose's answer.
    public InspectKey[] Head { get; }
    public InspectKey[][] Moves { get; }
    public (float Time, string Cue)[] Cues { get; }

    InspectClip(string id, string[] kinds, uint[] gears, float tanHalf, InspectClipPart[] parts, InspectKey[] gun, InspectKey[] grip, InspectKey[] off, InspectKey[] head, InspectKey[][] moves, (float, string)[] cues)
    {
        (Id, Number, Kinds, Gears, TanHalf, Seconds, Parts, Gun, Grip, Off, Head, Moves, Cues) = (id, ForgeCore.Fnv.Hash32(id), kinds, gears, tanHalf, gun[^1].Time, parts, gun, grip, off, head, moves, cues);
        _holdGunOnly = gun.All(k => k.In == InspectIn.Hold);
        _relativeGun = _holdGunOnly && (grip.Any(k => k.RelativeHand) || off.Any(k => k.RelativeHand));
        _holdHandsOnly = grip.All(k => k.In == InspectIn.Hold) && off.All(k => k.In == InspectIn.Hold);
        (_sampledGrip, _sampledOff) = (grip.Any(k => k.FingerSample != null), off.Any(k => k.FingerSample != null));
    }

    // The motion as that gun plays it: the file's "per" entry of its gear (the gun's keys moved and turned in the frame they are
    // written in, a hand's keys of one frame moved and turned in that frame with some fingers replaced, another view), else the
    // motion itself. Same id, number, length, parts and cues.
    public InspectClip For(uint gear) => _per.GetValueOrDefault(gear, this);
    public IEnumerable<uint> Per => _per.Keys;
    readonly Dictionary<uint, InspectClip> _per = new();

    // Whether the motion poses that hand (false: the hand stays where the game holds it on the gun) and its fingers.
    public bool Drives(bool right) => (right ? Grip : Off).Length > 0;
    public bool Shapes(bool right) => HasFingerSamples(right) || (right ? Grip : Off).Any(k => k.Fingers != null);
    bool HasFingerSamples(bool right) => right ? _sampledGrip : _sampledOff;

    // ---- Reading ----

    static readonly string[] FingerNames = ["thumb", "index", "middle", "ring", "little"];

    // Reads one motion file; throws FormatException naming the first fault.
    public static InspectClip Parse(string id, string json)
    {
        FormatException Bad(string what) => new($"inspect motion {id}: {what}");
        if (id.Length == 0 || id.Any(c => c is not (>= 'a' and <= 'z' or >= 'A' and <= 'Z' or >= '0' and <= '9' or '-'))) throw Bad("an id is letters, digits and '-'");
        JsonDocument doc;
        try { doc = JsonDocument.Parse(json); }
        catch (JsonException e) { throw Bad("not JSON: " + e.Message); }
        using (doc)
        {
            var root = doc.RootElement;
            if (root.ValueKind != JsonValueKind.Object) throw Bad("the file is an object");
            Only(root, "the file", "kinds", "gear", "fov", "ref", "parts", "gun", "grip", "off", "head", "move", "cues", "loop", "per", "interpolation", "itemFovScale", "placementXY", "followHold");
            var linear = root.TryGetProperty("interpolation", out var interpolation) && (interpolation.ValueKind == JsonValueKind.String
                && interpolation.GetString() == "linear" ? true : throw Bad("interpolation is linear"));

            void Only(JsonElement e, string where, params string[] names)
            {
                foreach (var p in e.EnumerateObject())
                    if (Array.IndexOf(names, p.Name) < 0) throw Bad($"{where} has no \"{p.Name}\" (it has {string.Join(", ", names)})");
            }
            float Number(JsonElement e, string where) => e.ValueKind == JsonValueKind.Number && e.TryGetSingle(out var v) && float.IsFinite(v) ? v : throw Bad($"{where} is a number");
            float[] Numbers(JsonElement e, string where, params int[] counts)
            {
                if (e.ValueKind != JsonValueKind.Array || Array.IndexOf(counts, e.GetArrayLength()) < 0) throw Bad($"{where} is {string.Join(" or ", counts)} numbers");
                return [.. e.EnumerateArray().Select(v => Number(v, where))];
            }
            string[] Strings(JsonElement e, string where) => e.ValueKind == JsonValueKind.Array && e.EnumerateArray().All(v => v.ValueKind == JsonValueKind.String && v.GetString()!.Length > 0)
                ? [.. e.EnumerateArray().Select(v => v.GetString()!)] : throw Bad($"{where} is a list of names");

            var kinds = root.TryGetProperty("kinds", out var ks) ? Strings(ks, "kinds") : [];
            uint[] gears = [];
            if (root.TryGetProperty("gear", out var gs))
            {
                if (gs.ValueKind != JsonValueKind.Array) throw Bad("gear is a list of offline gear ids");
                gears = [.. gs.EnumerateArray().Select(g => g.ValueKind == JsonValueKind.Number && g.TryGetDecimal(out var gear)
                    && gear is >= 1 and <= uint.MaxValue && gear == decimal.Truncate(gear)
                    ? (uint)gear : throw Bad("gear is a list of positive unsigned 32-bit offline gear ids"))];
            }
            if (kinds.Length == 0 && gears.Length == 0) throw Bad("it names no kind of gun (\"kinds\") and no gun (\"gear\"), so nothing would play it");
            var fov = root.TryGetProperty("fov", out var fv) ? Number(fv, "fov") : float.NaN;
            if (fov is <= 0f or >= 180f) throw Bad("fov must be between 0 and 180 degrees for perspective projection");
            if (root.TryGetProperty("ref", out var rf))
            {
                // Authoring provenance used by the offline trace and FBX tools.
                if (rf.ValueKind != JsonValueKind.Object) throw Bad("ref is an object");
                if (rf.TryGetProperty("fbx", out var source))
                {
                    Only(rf, "ref", "fbx", "weapon", "camera", "from", "to", "gear", "license");
                    var start = rf.TryGetProperty("from", out var from) ? Number(from, "ref.from") : 0f;
                    if (start < 0f) throw Bad("ref.from is seconds into the source");
                    if (rf.TryGetProperty("license", out var license) && (license.ValueKind != JsonValueKind.String ||
                        license.GetString() is not ("purchased" or "local-only")))
                        throw Bad("ref.license is purchased or local-only");
                    void FbxName(JsonElement value, string name)
                    {
                        if (value.ValueKind != JsonValueKind.String || value.GetString() is not string file ||
                            file.IndexOfAny(['/', '\\', ':']) >= 0 || !file.EndsWith(".fbx", StringComparison.OrdinalIgnoreCase) ||
                            file.Length <= 4) throw Bad($"ref.{name} is an FBX filename");
                    }
                    FbxName(source, "fbx");
                    if (rf.TryGetProperty("weapon", out var weapon)) FbxName(weapon, "weapon");
                    if (rf.TryGetProperty("camera", out var camera)) FbxName(camera, "camera");
                    if (!rf.TryGetProperty("to", out var end) || Number(end, "ref.to") <= start)
                        throw Bad("ref.to ends the FBX segment after ref.from");
                }
                else
                {
                    Only(rf, "ref", "video", "from", "gear", "mirror");
                    if (!rf.TryGetProperty("video", out var video) || video.ValueKind != JsonValueKind.String)
                        throw Bad("ref.video is the reference clip's path");
                    if (rf.TryGetProperty("mirror", out var mirror) && mirror.ValueKind is not (JsonValueKind.True or JsonValueKind.False))
                        throw Bad("ref.mirror is true or false");
                }
                if (rf.TryGetProperty("gear", out var on)) Number(on, "ref.gear");
            }

            var parts = new List<InspectClipPart>();
            var follows = new List<string?>();
            if (root.TryGetProperty("parts", out var ps))
            {
                if (ps.ValueKind != JsonValueKind.Object) throw Bad("parts is an object of part names");
                foreach (var p in ps.EnumerateObject())
                {
                    var where = "part " + p.Name;
                    if (p.Name is "view" or "gun" or "hold" or "off" or "grip" || p.Name.Length == 0) throw Bad($"{where}: that name is a frame's");
                    if (p.Value.ValueKind != JsonValueKind.Object) throw Bad($"{where} is an object");
                    Only(p.Value, where, "nodes", "optional", "pivot", "carrier", "follow");
                    var nodes = p.Value.TryGetProperty("nodes", out var ns) ? Strings(ns, where + ".nodes") : [];
                    if (nodes.Length == 0) throw Bad($"{where} names no node");
                    if (nodes.Length > 1 && nodes.Any(n => n.StartsWith('@'))) throw Bad($"{where}: {string.Join(", ", nodes.Where(n => n.StartsWith('@')))} stands alone");
                    if (nodes[0].StartsWith('@') && nodes[0] is not (InspectClipPart.Magazine or InspectClipPart.Sight or InspectClipPart.Round)) throw Bad($"{where}: {nodes[0]} is not @mag, @sight or @round");
                    bool Flag(string name) => p.Value.TryGetProperty(name, out var f) && (f.ValueKind is JsonValueKind.True or JsonValueKind.False ? f.GetBoolean() : throw Bad($"{where}.{name} is true or false"));
                    var pivot = !p.Value.TryGetProperty("pivot", out var pv) ? "centre" : pv.ValueKind == JsonValueKind.String ? pv.GetString()! : "";
                    if (pivot is not ("centre" or "node")) throw Bad($"{where}.pivot is centre or node");
                    parts.Add(new InspectClipPart(p.Name, nodes, Flag("optional"), pivot == "node", Flag("carrier")));
                    follows.Add(!p.Value.TryGetProperty("follow", out var follow) ? null :
                        follow.ValueKind == JsonValueKind.String ? follow.GetString()! : throw Bad($"{where}.follow names a part of the motion"));
                }
                for (var i = 0; i < parts.Count; i++)
                {
                    if (follows[i] is not { } follow) continue;
                    var target = parts.FindIndex(p => p.Name == follow);
                    if (target < 0 || target == i) throw Bad($"part {parts[i].Name}.follow names another part of the motion");
                    parts[i] = parts[i] with { Follow = target };
                }
            }

            // One track's keys. `track`: 0 the gun, 1 a hand, 2 a part.
            InspectKey[] Keys(JsonElement list, string where, int track, bool shown = true)
            {
                if (list.ValueKind != JsonValueKind.Array) throw Bad($"{where} is a list of keys");
                var keys = new List<InspectKey>();
                foreach (var k in list.EnumerateArray())
                {
                    var at = $"{where} key {keys.Count}";
                    if (k.ValueKind != JsonValueKind.Object) throw Bad($"{at} is an object");
                    Only(k, at, track switch { 0 => ["t", "in", "pos", "rot"], 1 => ["t", "in", "pos", "rot", "fingers", "elbow"], 3 => ["t", "pos", "rot"], _ => ["t", "in", "pos", "rot", "show"] });
                    var time = k.TryGetProperty("t", out var t) ? Number(t, at + ".t") : throw Bad($"{at} has no t");
                    at = $"{where} key at {time:0.###}";
                    if (time < 0f || (keys.Count > 0 && time <= keys[^1].Time) || (keys.Count == 0 && time != 0f)) throw Bad($"{at}: a track's keys start at 0 and go up");
                    bool posed = k.TryGetProperty("pos", out var pe) | k.TryGetProperty("rot", out var re);
                    var name = k.TryGetProperty("in", out var ie) ? ie.ValueKind == JsonValueKind.String ? ie.GetString()! : throw Bad($"{at}.in is a frame's name") : null;
                    var (frame, part) = (track == 2 ? InspectIn.Gun : track == 3 ? InspectIn.View : InspectIn.Hold, -1);
                    if (track != 3 && (posed || name != null))
                    {
                        (frame, part) = (track, name) switch
                        {
                            (0, null or "view") or (1, null or "view") => (InspectIn.View, -1),
                            (0 or 1, "hold") => (InspectIn.Hold, -1),
                            (1, "gun") or (2, null or "gun") => (InspectIn.Gun, -1),
                            (2, "view") => (InspectIn.View, -1),
                            (2, "air") => (InspectIn.Air, -1),
                            (2, "off") => (InspectIn.Off, -1),
                            (2, "grip") => (InspectIn.Grip, -1),
                            (1, _) when parts.FindIndex(p => p.Name == name) is var i and >= 0 => (InspectIn.Part, i),
                            _ => throw Bad($"{at}: {(track == 0 ? "the gun" : track == 1 ? "a hand" : "a part")} is not written in \"{name}\" ({(track == 0 ? "view, hold" : track == 1 ? "view, hold, gun or a part of the motion" : "gun, off, grip, air, view")})"),
                        };
                        if (track == 1 && !posed) throw Bad($"{at}: a hand key written in a frame gives pos and rot (only \"t\" is where the game holds the hand)");
                    }
                    var pos = pe.ValueKind != JsonValueKind.Undefined ? Numbers(pe, at + ".pos", 3) : null;
                    var rot = re.ValueKind != JsonValueKind.Undefined ? Numbers(re, at + ".rot", 3, 4) : null;
                    if (track < 2 && frame != InspectIn.Hold && (pos == null || rot == null)) throw Bad($"{at} gives both pos and rot");
                    var turn = Turn(rot, at);
                    var hasFingers = k.TryGetProperty("fingers", out var fe);
                    var sample = hasFingers && fe.ValueKind == JsonValueKind.Object && fe.TryGetProperty("turns", out var turns)
                        ? SampleFingers(fe, turns, at + ".fingers") : null;
                    var fingers = hasFingers && sample == null ? Shape(fe, at) : null;
                    Vector3? elbow = k.TryGetProperty("elbow", out var ee) && Numbers(ee, at + ".elbow", 3) is var el ? new Vector3(el[0], el[1], el[2]) : null;
                    var show = k.TryGetProperty("show", out var se) ? se.ValueKind is JsonValueKind.True or JsonValueKind.False ? se.GetBoolean() : throw Bad($"{at}.show is true or false") : keys.Count > 0 ? keys[^1].Show : shown;
                    keys.Add(new InspectKey(time, frame, part, pos != null ? new Vector3(pos[0], pos[1], pos[2]) : Vector3.Zero, turn, show, fingers, elbow, track == 1 && name == "hold", sample));
                }
                if (keys.Any(k => k.FingerSample != null) && keys.Any(k => k.Fingers != null))
                    throw Bad($"{where} mixes sampled and shaped fingers");
                return [.. keys];
            }
            InspectFingerSample SampleFingers(JsonElement fe, JsonElement turns, string at)
            {
                Only(fe, at, "turns", "weights");
                if (turns.ValueKind != JsonValueKind.Array || turns.GetArrayLength() != 15)
                    throw Bad($"{at}.turns is 15 canonical joint quaternions");
                var values = turns.EnumerateArray().Select(q => Turn(Numbers(q, at + ".turns", 4), at + ".turns")).ToArray();
                var weights = fe.TryGetProperty("weights", out var w) ? Numbers(w, at + ".weights", 5) : throw Bad($"{at} has no weights");
                if (weights.Any(w => w is < 0f or > 1f)) throw Bad($"{at}.weights are from 0 to 1");
                return new InspectFingerSample(values, weights);
            }
            Quaternion Turn(float[]? rot, string at) => rot switch
            {
                null => Quaternion.Identity,
                { Length: 3 } => Quaternion.CreateFromYawPitchRoll(rot[1] * MathF.PI / 180f, rot[0] * MathF.PI / 180f, rot[2] * MathF.PI / 180f),
                _ => new Quaternion(rot[0], rot[1], rot[2], rot[3]) is var q && q.LengthSquared() > 1e-6f ? Quaternion.Normalize(q) : throw Bad($"{at}.rot is no turn"),
            };
            // A key's "fingers" (InspectKey.Fingers).
            float[] Shape(JsonElement fe, string at)
            {
                float[] fingers;
                {
                    if (fe.ValueKind != JsonValueKind.Object) throw Bad($"{at}.fingers is an object");
                    Only(fe, at + ".fingers", [.. FingerNames, "spread", "oppose", "splay", "weight"]);
                    fingers = new float[FingerValues + 1 + 5];
                    for (var f = 0; f < 5; f++)
                    {
                        if (!fe.TryGetProperty(FingerNames[f], out var j)) continue;
                        Numbers(j, $"{at}.fingers.{FingerNames[f]}", 3).CopyTo(fingers, f * 3);
                        fingers[FingerValues + 1 + f] = 1f;
                    }
                    if (fingers.Skip(FingerValues + 1).All(v => v == 0f)) throw Bad($"{at}.fingers names no finger ({string.Join(", ", FingerNames)})");
                    fingers[15] = fe.TryGetProperty("spread", out var sp) ? Number(sp, at + ".fingers.spread") : 0f;
                    fingers[16] = fe.TryGetProperty("oppose", out var op) ? Number(op, at + ".fingers.oppose") : 0f;
                    if (fe.TryGetProperty("splay", out var sl)) Numbers(sl, at + ".fingers.splay", 4).CopyTo(fingers, 17);
                    fingers[FingerValues] = fe.TryGetProperty("weight", out var we) ? Number(we, at + ".fingers.weight") : 1f;
                    if (fingers[FingerValues + 1] == 0f && (fingers[15] != 0f || fingers[16] != 0f)) throw Bad($"{at}.fingers: spread and oppose are the thumb's, which the key does not write");
                    for (var f = 1; f < 5; f++)
                        if (fingers[FingerValues + 1 + f] == 0f && fingers[16 + f] != 0f) throw Bad($"{at}.fingers.splay turns the {FingerNames[f]} finger, which the key does not write");
                    if (fingers.Where((v, j) => v > 1f || v < (j is >= 17 and < FingerValues ? -1f : 0f)).Any())
                        throw Bad($"{at}.fingers: each joint is 0 (as at rest) to 1 (as far as it bends), and so are spread, oppose and weight; splay is -1 (toward the little finger) to 1 (toward the thumb)");
                }
                return fingers;
            }
            static bool Own(in InspectKey k) => k.In == InspectIn.Hold && k.Pos == Vector3.Zero && k.Rot == Quaternion.Identity;
            static bool Rest(in InspectKey k) => k.In == InspectIn.Gun && k.Pos == Vector3.Zero && k.Rot == Quaternion.Identity;

            var gun = Keys(root.TryGetProperty("gun", out var ge) ? ge : throw Bad("it has no gun track"), "gun", 0);
            if (gun.Length < 2 || !Own(gun[0]) || !Own(gun[^1]))
                throw Bad("the gun track starts and ends on a key of the game's hold (only \"t\")");
            var seconds = gun[^1].Time;
            InspectKey[] Hand(string name)
            {
                if (!root.TryGetProperty(name, out var e)) return [];
                var keys = Keys(e, name, 1);
                if (keys.Length < 2 || !Own(keys[0]) || !Own(keys[^1]) || (keys[0].Fingers != null || keys[0].FingerSample != null) || (keys[^1].Fingers != null || keys[^1].FingerSample != null))
                    throw Bad($"the {name} track starts and ends on a key of the game's hold (only \"t\")");
                if (keys[^1].Time > seconds) throw Bad($"the {name} track runs past the gun track's last key ({seconds:0.###} s)");
                return linear ? Steady(keys) : keys;
            }
            // A baked track's elbow goals, sampled one per frame, carry the recording's jitter (a centimetre from one key to the next
            // while the hand stands still), which the arm shows as shaking. Each goal inside a run of keys of one frame is averaged
            // with its neighbours (Gaussian, ElbowBlur seconds; the window narrowed to the run's nearer end, so a run's first and
            // last goals, where it meets another frame, stay as written).
            static InspectKey[] Steady(InspectKey[] keys)
            {
                var goals = keys.Select(k => k.Elbow).ToArray();
                for (int a = 0, b; a < keys.Length; a = b)
                {
                    for (b = a + 1; b < keys.Length && keys[a].Elbow != null && keys[b].Elbow != null && Same(keys[a], keys[b]); b++) { }
                    for (var i = a + 1; i < b - 1; i++)
                    {
                        var reach = MathF.Min(ElbowBlur * 3f, MathF.Min(keys[i].Time - keys[a].Time, keys[b - 1].Time - keys[i].Time));
                        var (sum, weight) = (Vector3.Zero, 0f);
                        for (var j = a; j < b; j++)
                        {
                            var d = keys[j].Time - keys[i].Time;
                            if (MathF.Abs(d) > reach) continue;
                            var w = MathF.Exp(-0.5f * d * d / (ElbowBlur * ElbowBlur));
                            (sum, weight) = (sum + keys[j].Elbow!.Value * w, weight + w);
                        }
                        goals[i] = sum / weight;
                    }
                }
                return [.. keys.Select((k, i) => k with { Elbow = goals[i] })];
            }
            var (grip, off) = (Hand("grip"), Hand("off"));
            InspectKey[] head = [];
            if (root.TryGetProperty("head", out var he))
            {
                head = Keys(he, "head", 3);
                static bool Level(in InspectKey k) => k.Pos == Vector3.Zero && k.Rot == Quaternion.Identity;
                if (head.Length < 2 || !Level(head[0]) || !Level(head[^1])) throw Bad("the head track starts and ends on a key of the game's own view (only \"t\")");
                if (head[^1].Time > seconds) throw Bad($"the head track runs past the gun track's last key ({seconds:0.###} s)");
            }
            var moves = new InspectKey[parts.Count][];
            Array.Fill(moves, []);
            if (root.TryGetProperty("move", out var ms))
            {
                if (ms.ValueKind != JsonValueKind.Object) throw Bad("move is an object of part names");
                foreach (var p in ms.EnumerateObject())
                {
                    var i = parts.FindIndex(q => q.Name == p.Name);
                    if (i < 0) throw Bad($"move.{p.Name}: no such part in parts");
                    var keys = moves[i] = Keys(p.Value, "move." + p.Name, 2, !parts[i].IsRound);
                    if (parts[i].Follow >= 0 && (!parts[i].IsRound || keys.Any(k => !Rest(k))))
                        throw Bad($"move.{p.Name}: a following part takes its pose from its source; only @round visibility can be keyed");
                    if (keys.Length < 2 || !Rest(keys[0]) || !Rest(keys[^1]))
                        throw Bad($"move.{p.Name} starts and ends on a key of the part at rest (only \"t\")");
                    if (keys[^1].Time > seconds) throw Bad($"move.{p.Name} runs past the gun track's last key ({seconds:0.###} s)");
                    if (keys.Any(k => k.In is InspectIn.Off && off.Length == 0 || k.In is InspectIn.Grip && grip.Length == 0)) throw Bad($"move.{p.Name} is held by a hand the motion has no track for");
                    if (!parts[i].IsRound && keys.Any(k => !k.Show) && keys.Any(k => k.Show)) throw Bad($"move.{p.Name}: only a part the look adds (@round) is shown and hidden");
                }
            }
            if (parts.FindIndex(p => p.IsRound) is var round and >= 0 && moves[round].Length > 0 && (moves[round][0].Show || moves[round][^1].Show))
                throw Bad($"move.{parts[round].Name}: the round the look adds is hidden at its first and its last key");
            var cues = new List<(float, string)>();
            if (root.TryGetProperty("cues", out var cs))
            {
                if (cs.ValueKind != JsonValueKind.Array) throw Bad("cues is a list");
                foreach (var c in cs.EnumerateArray())
                {
                    if (c.ValueKind != JsonValueKind.Object) throw Bad("a cue is an object");
                    Only(c, "a cue", "t", "cue");
                    var time = c.TryGetProperty("t", out var t) ? Number(t, "a cue's t") : throw Bad("a cue has no t");
                    var name = c.TryGetProperty("cue", out var n) && n.ValueKind == JsonValueKind.String ? n.GetString()! : throw Bad($"the cue at {time:0.###} names no cue");
                    if (time < 0f || time > seconds) throw Bad($"cue {name} at {time:0.###} lies outside the motion (0 to {seconds:0.###} s)");
                    cues.Add((time, name));
                }
            }
            (float, float)? repeat = null;
            if (root.TryGetProperty("loop", out var le))
            {
                var span = Numbers(le, "loop", 2);
                if (span[0] < 0f || span[0] >= span[1] || span[1] > seconds) throw Bad($"loop is [from, to] in seconds, from before to, inside the motion (0 to {seconds:0.###} s)");
                repeat = (span[0], span[1]);
            }
            InspectKey[] ViewKeys(JsonElement list, string name, bool fovTrack)
            {
                if (list.ValueKind != JsonValueKind.Array) throw Bad($"{name} is a track");
                var keys = new List<InspectKey>();
                var value = fovTrack ? "scale" : "xy";
                foreach (var key in list.EnumerateArray())
                {
                    if (key.ValueKind != JsonValueKind.Object) throw Bad($"{name}: a key is an object");
                    Only(key, name, "t", value);
                    if (!key.TryGetProperty("t", out var t) || !key.TryGetProperty(value, out var entry)) throw Bad($"{name}: a key needs t and {value}");
                    var time = Number(t, name + ".t");
                    if (time < 0f || time > seconds || (keys.Count == 0 ? time != 0f : time <= keys[^1].Time))
                        throw Bad($"{name}: times start at 0, go up and stay inside the motion");
                    var scale = fovTrack ? Number(entry, name + ".scale") : 0f;
                    if (fovTrack && scale <= 0f) throw Bad($"{name}: scale must be positive");
                    var pos = fovTrack ? new Vector3(scale, 0f, 0f) : Pair(Numbers(entry, name + ".xy", 2));
                    keys.Add(new InspectKey(time, InspectIn.View, -1, pos, Quaternion.Identity));
                }
                var rest = fovTrack ? Vector3.UnitX : Vector3.Zero;
                if (keys.Count < 2 || keys[^1].Time != seconds || keys[0].Pos != rest || keys[^1].Pos != rest)
                    throw Bad($"{name}: first and last keys cover the motion and equal {(fovTrack ? "1" : "[0, 0]")}");
                return [.. keys];
                static Vector3 Pair(float[] xy) => new(xy[0], xy[1], 0f);
            }
            var clip = new InspectClip(id, kinds, gears, float.IsNaN(fov) ? ViewTanHalf : MathF.Tan(fov * 0.5f * MathF.PI / 180f), [.. parts], gun, grip, off, head, moves, [.. cues.OrderBy(c => c.Item1)])
            {
                Repeat = repeat,
                Linear = linear,
                FollowHold = root.TryGetProperty("followHold", out var followHold)
                    ? followHold.ValueKind is JsonValueKind.True or JsonValueKind.False ? followHold.GetBoolean() : throw Bad("followHold is true or false")
                    : false,
                ItemFov = root.TryGetProperty("itemFovScale", out var itemFov) ? ViewKeys(itemFov, "itemFovScale", true) : [],
                Placement = root.TryGetProperty("placementXY", out var placement) ? ViewKeys(placement, "placementXY", false) : [],
            };
            if (clip.FollowHold && !clip.CarriesLiveHold)
                throw Bad("followHold needs hold-relative gun and hand keys, an item view scale track, and no head track");
            // What stands on what must not go round (a hand written on a part that same hand holds): played once on a gun of no size.
            if (clip.Loop(new InspectBind { Pivot = new Vector3[parts.Count], Under = [.. Enumerable.Repeat(-1, parts.Count)] }) is { } loop) throw Bad(loop);

            // "per": the same motion with its keys shifted for one gun (For). Nothing is fitted: every shift is the author's.
            if (root.TryGetProperty("per", out var pr))
            {
                if (pr.ValueKind != JsonValueKind.Object) throw Bad("per is an object of gear ids");
                foreach (var g in pr.EnumerateObject())
                {
                    var where = "per." + g.Name;
                    if (!uint.TryParse(g.Name, out var gear) || gear == 0 || g.Value.ValueKind != JsonValueKind.Object) throw Bad($"{where}: per names guns by their offline gear id, each an object");
                    Only(g.Value, where, "fov", "gun", "grip", "off", "itemFovScale");
                    var view = g.Value.TryGetProperty("fov", out var pf) ? Number(pf, where + ".fov") : fov;
                    if (view is <= 0f or >= 180f) throw Bad($"{where}.fov must be between 0 and 180 degrees for perspective projection");
                    (Vector3 Pos, Quaternion Rot, float[]? Fingers) Shift(JsonElement e, string at, bool hand)
                    {
                        if (e.ValueKind != JsonValueKind.Object) throw Bad($"{at} is an object");
                        Only(e, at, hand ? ["pos", "rot", "fingers"] : ["pos", "rot"]);
                        var p = e.TryGetProperty("pos", out var pe) ? Numbers(pe, at + ".pos", 3) : [0f, 0f, 0f];
                        return (new Vector3(p[0], p[1], p[2]), Turn(e.TryGetProperty("rot", out var re) ? Numbers(re, at + ".rot", 3, 4) : null, at), e.TryGetProperty("fingers", out var fe) ? Shape(fe, at) : null);
                    }
                    var gunFor = gun;
                    if (g.Value.TryGetProperty("gun", out var pg))
                    {
                        var by = Shift(pg, where + ".gun", false);
                        gunFor = [.. gun.Select(k => Own(k) ? k : k with { Pos = k.Pos + by.Pos, Rot = Quaternion.Normalize(by.Rot * k.Rot) })];
                    }
                    InspectKey[] HandFor(string name, InspectKey[] keys)
                    {
                        if (!g.Value.TryGetProperty(name, out var frames)) return keys;
                        if (frames.ValueKind != JsonValueKind.Object) throw Bad($"{where}.{name} is an object of the frames that hand's keys are written in (view, gun, a part)");
                        keys = [.. keys];
                        foreach (var f in frames.EnumerateObject())
                        {
                            var (frame, part) = f.Name switch { "view" => (InspectIn.View, -1), "gun" => (InspectIn.Gun, -1), _ => (InspectIn.Part, parts.FindIndex(p => p.Name == f.Name)) };
                            var by = Shift(f.Value, $"{where}.{name}.{f.Name}", true);
                            var any = false;
                            for (var i = 0; i < keys.Length; i++)
                            {
                                if (keys[i].In != frame || keys[i].Part != part) continue;
                                any = true;
                                var shape = keys[i].Fingers;
                                if (by.Fingers != null)
                                {
                                    if (keys.Any(k => k.FingerSample != null))
                                        throw Bad($"{where}.{name}: a finger shape cannot replace a sampled finger track");
                                    // (The fingers the shift writes replace the key's; the others stay the key's, or the game's.)
                                    shape = shape != null ? [.. shape] : new float[FingerValues + 1 + 5];
                                    if (keys[i].Fingers == null) shape[FingerValues] = by.Fingers[FingerValues];
                                    for (var n = 0; n < 5; n++)
                                    {
                                        if (by.Fingers[FingerValues + 1 + n] == 0f) continue;
                                        foreach (var j in FingerSlots[n]) shape[j] = by.Fingers[j];
                                        shape[FingerValues + 1 + n] = 1f;
                                    }
                                }
                                keys[i] = keys[i] with { Pos = keys[i].Pos + by.Pos, Rot = Quaternion.Normalize(by.Rot * keys[i].Rot), Fingers = shape };
                            }
                            if (!any) throw Bad($"{where}.{name}.{f.Name}: no key of the {name} track is written in \"{f.Name}\"");
                        }
                        return keys;
                    }
                    clip._per[gear] = new InspectClip(id, kinds, gears, float.IsNaN(view) ? ViewTanHalf : MathF.Tan(view * 0.5f * MathF.PI / 180f), [.. parts], gunFor, HandFor("grip", grip), HandFor("off", off), head, moves, clip.Cues)
                    {
                        Repeat = repeat,
                        Linear = linear,
                        Placement = clip.Placement,
                        ItemFov = g.Value.TryGetProperty("itemFovScale", out var track) ? ViewKeys(track, where + ".itemFovScale", true) : clip.ItemFov,
                        FollowHold = clip.FollowHold,
                    };
                }
            }
            return clip;
        }
    }

    // Whether the motion can be read on a gun bound so (null), else what goes round: a hand written on a part while that part is
    // written in that hand, directly or through the part its node hangs under.
    public string? Loop(InspectBind bind)
    {
        var pose = new InspectFrame();
        var live = new InspectLive { Gun = Quaternion.Identity, Grip = Quaternion.Identity, Off = Quaternion.Identity };
        var times = new SortedSet<float>(Gun.Concat(Grip).Concat(Off).Concat(Moves.SelectMany(m => m)).Select(k => k.Time));
        var last = 0f;
        foreach (var time in times)
        {
            foreach (var t in new[] { (last + time) / 2f, time })
                try { Pose(t, bind, live, pose); }
                catch (InvalidOperationException e) { return $"at {t:0.###} s {e.Message}"; }
            last = time;
        }
        return null;
    }

    // ---- Playing ----

    // Where the arm's elbow bends toward when a key gives none: out of the picture, to the hand's own side and down.
    public static Vector3 ElbowOut(Vector3 shoulder, Vector3 hand, bool right) => (shoulder + hand) / 2f + Vector3.Normalize(new Vector3(right ? 1f : -1f, -0.7f, -0.2f)) * 0.4f;

    static float Smooth(float u) => u * u * (3f - 2f * u);

    const float Handover = 0.15f, OutFrom = 0.15f;   // s: the elbow goal's turn to and from the game's at a motion's ends (Hand)

    // The elbow goal `s` of the way from a to b, turned round the shoulder-to-hand line (the side the arm bends to) rather than moved
    // straight: a straight blend between goals on opposite sides of the arm crosses that line, where the bend side is undefined
    // and the arm flips over in one frame.
    static Vector3 BendToward(Vector3 shoulder, Vector3 hand, Vector3 a, Vector3 b, float s)
    {
        if (s <= 0f) return a;
        if (s >= 1f) return b;
        var axis = hand - shoulder;
        if (axis.LengthSquared() < 1e-8f) return Vector3.Lerp(a, b, s);
        axis = Vector3.Normalize(axis);
        Vector3 Across(Vector3 p) => p - shoulder - axis * Vector3.Dot(p - shoulder, axis);
        var (ua, ub) = (Across(a), Across(b));
        var (la, lb) = (ua.Length(), ub.Length());
        if (la < 1e-5f || lb < 1e-5f) return Vector3.Lerp(a, b, s);
        var (da, db) = (ua / la, ub / lb);
        var angle = MathF.Atan2(Vector3.Dot(Vector3.Cross(da, db), axis), Vector3.Dot(da, db));
        var side = Vector3.Transform(da, Quaternion.CreateFromAxisAngle(axis, angle * s));
        var along = Vector3.Dot(a - shoulder, axis) + (Vector3.Dot(b - shoulder, axis) - Vector3.Dot(a - shoulder, axis)) * s;
        return shoulder + axis * along + side * (la + (lb - la) * s);
    }

    // The keys either side of `time` and how far between them it is.
    static void Span(InspectKey[] keys, float time, out int i, out float u)
    {
        i = 0;
        while (i < keys.Length - 2 && time >= keys[i + 1].Time) i++;
        u = Math.Clamp((time - keys[i].Time) / (keys[i + 1].Time - keys[i].Time), 0f, 1f);
    }

    static bool Same(in InspectKey a, in InspectKey b) => a.In == b.In && a.Part == b.Part;

    // Steffen's slope at b between a and c (seconds apart ha, hb): through every key, never past one.
    static float Slope(float a, float b, float c, float ha, float hb)
    {
        float da = (b - a) / ha, db = (c - b) / hb, p = (da * hb + db * ha) / (ha + hb);
        return (MathF.Sign(da) + MathF.Sign(db)) * MathF.Min(MathF.Min(MathF.Abs(da), MathF.Abs(db)), 0.5f * MathF.Abs(p));
    }

    static float Cubic(float a, float b, float ma, float mb, float h, float u)
    {
        float u2 = u * u, u3 = u2 * u;
        return (2f * u3 - 3f * u2 + 1f) * a + (u3 - 2f * u2 + u) * h * ma + (-2f * u3 + 3f * u2) * b + (u3 - u2) * h * mb;
    }

    // The value at `u` of the span from keys[i] to keys[i + 1], both written in one frame, of the number `read` takes from a key: the
    // cubic through the keys of that frame's run (no slope at the run's two ends).
    static float Run(InspectKey[] keys, int i, float u, Quaternion sign, Func<InspectKey, Quaternion, float> read)
    {
        float h = keys[i + 1].Time - keys[i].Time, a = read(keys[i], sign), b = read(keys[i + 1], sign);
        var ma = i > 0 && Same(keys[i - 1], keys[i]) ? Slope(read(keys[i - 1], sign), a, b, keys[i].Time - keys[i - 1].Time, h) : 0f;
        var mb = i + 2 < keys.Length && Same(keys[i + 2], keys[i]) ? Slope(a, b, read(keys[i + 2], sign), h, keys[i + 2].Time - keys[i + 1].Time) : 0f;
        return Cubic(a, b, ma, mb, h, u);
    }

    static readonly Func<InspectKey, Quaternion, float>[] Read =
    [
        static (k, _) => k.Pos.X, static (k, _) => k.Pos.Y, static (k, _) => k.Pos.Z,
        // (A turn's four numbers, each key's on the side of the span's first: q and -q are one turn.)
        static (k, s) => Quaternion.Dot(k.Rot, s) < 0f ? -k.Rot.X : k.Rot.X, static (k, s) => Quaternion.Dot(k.Rot, s) < 0f ? -k.Rot.Y : k.Rot.Y,
        static (k, s) => Quaternion.Dot(k.Rot, s) < 0f ? -k.Rot.Z : k.Rot.Z, static (k, s) => Quaternion.Dot(k.Rot, s) < 0f ? -k.Rot.W : k.Rot.W,
    ];

    // View tracks use the same span and shape-preserving curve as the existing pose tracks.
    public float ItemFovScaleAt(float time)
    {
        if (!HasItemFov) return 1f;
        Span(ItemFov, time, out var i, out var u);
        return ViewValue(ItemFov, i, u, 0);
    }

    public Vector3 PlacementAt(float time)
    {
        if (!HasPlacement) return default;
        Span(Placement, time, out var i, out var u);
        return new(ViewValue(Placement, i, u, 0), ViewValue(Placement, i, u, 1), 0f);
    }

    static float ViewValue(InspectKey[] keys, int i, float u, int axis)
    {
        var read = Read[axis];
        var a = read(keys[i], Quaternion.Identity);
        var b = read(keys[i + 1], Quaternion.Identity);
        if (u == 0f || u == 1f) return u == 0f ? a : b;
        var value = Run(keys, i, u, Quaternion.Identity, read);
        return float.IsFinite(value) ? Math.Clamp(value, Math.Min(a, b), Math.Max(a, b)) : (1f - u) * a + u * b;
    }

    void LocalPose(InspectKey[] keys, int i, float u, out Vector3 at, out Quaternion turn)
    {
        if (Linear)
        {
            at = Vector3.Lerp(keys[i].Pos, keys[i + 1].Pos, u);
            turn = Quaternion.Slerp(keys[i].Rot, keys[i + 1].Rot, u);
            return;
        }
        var sign = keys[i].Rot;
        at = new Vector3(Run(keys, i, u, sign, Read[0]), Run(keys, i, u, sign, Read[1]), Run(keys, i, u, sign, Read[2]));
        var q = new Quaternion(Run(keys, i, u, sign, Read[3]), Run(keys, i, u, sign, Read[4]), Run(keys, i, u, sign, Read[5]), Run(keys, i, u, sign, Read[6]));
        turn = q.LengthSquared() > 1e-12f ? Quaternion.Normalize(q) : sign;
    }

    // How much the grip (`right`) or off hand has hold of a part now: its keys written in that hand, eased as the frames change,
    // times the motion's weight.
    public float Holds(int part, InspectFrame pose, bool right)
    {
        var keys = Moves[pose.PartDriver[part]];
        if (keys.Length == 0) return 0f;
        var hand = right ? InspectIn.Grip : InspectIn.Off;
        return ContactShare(keys, pose.Time, hand, hand) * pose.Weight;
    }

    float ContactShare(InspectKey[] keys, float time, InspectIn first, InspectIn second)
    {
        if (keys.Length == 0) return 1f;
        Span(keys, time, out var i, out var u);
        var a = keys[i].In == first || keys[i].In == second ? 1f : 0f;
        var b = keys[i + 1].In == first || keys[i + 1].In == second ? 1f : 0f;
        return a + (b - a) * (Linear ? u : Smooth(u));
    }

    // A track's pose at `time` in the space `frame` takes a key's frame to (the view, or for a part the gun's): `frame` gives where
    // the frame a key is written in stands now.
    void At(InspectKey[] keys, float time, InspectFrame pose, int track, out Vector3 at, out Quaternion turn)
    {
        Span(keys, time, out var i, out var u);
        if (Same(keys[i], keys[i + 1]))
        {
            LocalPose(keys, i, u, out var local, out var q);
            Frame(keys[i], pose, track, out var origin, out var axes);
            (at, turn) = (origin + Vector3.Transform(local, axes), Quaternion.Normalize(axes * q));
            return;
        }
        Frame(keys[i], pose, track, out var o1, out var a1);
        Frame(keys[i + 1], pose, track, out var o2, out var a2);
        Across(keys, i, u, o1 + Vector3.Transform(keys[i].Pos, a1), Quaternion.Normalize(a1 * keys[i].Rot),
            o2 + Vector3.Transform(keys[i + 1].Pos, a2), Quaternion.Normalize(a2 * keys[i + 1].Rot), a1, a2, out at, out turn);
    }

    // Between keys[i] and keys[i + 1] written in different frames, both already taken to the view (a, qa and b, qb): a smooth
    // step that leaves keys[i] and reaches keys[i + 1] with the speed and spin of the run of keys on each side (`axesA`, `axesB`:
    // the axes those runs are written in). A cubic run stops at its ends, so for it this is the plain smooth step; a linear
    // (baked) run still moves at its last key, and a plain step there stops the hand dead or sets it off from rest in one frame.
    void Across(InspectKey[] keys, int i, float u, Vector3 a, Quaternion qa, Vector3 b, Quaternion qb, Quaternion axesA, Quaternion axesB,
        out Vector3 at, out Quaternion turn)
    {
        var s = Smooth(u);
        (at, turn) = (Vector3.Lerp(a, b, s), Quaternion.Slerp(qa, qb, s));
        if (!Linear) return;
        var h = keys[i + 1].Time - keys[i].Time;
        if (i > 0 && Same(keys[i - 1], keys[i]))
            Lead(keys[i - 1], keys[i], axesA, u * (1f - u) * (1f - u) * h, ref at, ref turn);
        if (i + 2 < keys.Length && Same(keys[i + 2], keys[i + 1]))
            Lead(keys[i + 1], keys[i + 2], axesB, u * u * (u - 1f) * h, ref at, ref turn);
    }

    // Adds `share` seconds of the move and turn from key `from` to key `to` (written in one frame, of axes `axes`) to a pose in the view.
    static void Lead(in InspectKey from, in InspectKey to, Quaternion axes, float share, ref Vector3 at, ref Quaternion turn)
    {
        var dt = to.Time - from.Time;
        if (dt <= 0f || share == 0f) return;
        at += Vector3.Transform((to.Pos - from.Pos) / dt, axes) * share;
        var d = Quaternion.Normalize(to.Rot * Quaternion.Inverse(from.Rot));
        if (d.W < 0f) d = -d;
        var sine = MathF.Sqrt(d.X * d.X + d.Y * d.Y + d.Z * d.Z);
        if (sine < 1e-7f) return;
        var spin = Vector3.Transform(new Vector3(d.X, d.Y, d.Z) / sine, axes);
        turn = Quaternion.Normalize(Quaternion.CreateFromAxisAngle(spin, 2f * MathF.Atan2(sine, d.W) / dt * share) * turn);
    }

    const float ElbowBlur = 0.04f;   // s: how widely a baked hand track's elbow goals are averaged when read (Read, Steady)
    const int GripTrack = -1, OffTrack = -2;   // (a part's track is its number)

    // Where the frame `key` is written in stands now: for a hand's key in the view, for a part's in the gun's own space.
    void Frame(in InspectKey key, InspectFrame pose, int track, out Vector3 origin, out Quaternion axes)
    {
        ref readonly var live = ref pose.Live;
        (origin, axes) = (Vector3.Zero, Quaternion.Identity);
        if (track < 0)
        {
            switch (key.In)
            {
                case InspectIn.Hold: (origin, axes) = track == GripTrack ? (live.GripAt, live.Grip) : (live.OffAt, live.Off); break;
                case InspectIn.Gun: (origin, axes) = (live.GunAt + Vector3.Transform(pose.Bind.GripIn, live.Gun), live.Gun); break;
                case InspectIn.Part:
                    Part(key.Part, pose);
                    origin = live.GunAt + Vector3.Transform(Vector3.Transform(pose.Bind.Pivot[key.Part], pose.PartTurn[key.Part]) + pose.PartMove[key.Part], live.Gun);
                    axes = Quaternion.Normalize(live.Gun * pose.PartTurn[key.Part]);
                    break;
            }
            return;
        }
        var pivot = pose.Bind.Pivot[track];
        if (key.In == InspectIn.Gun)
        {
            // (Its pivot at rest, carried by the part its node hangs under.)
            origin = pivot;
            if (pose.Bind.Under[track] is var under and >= 0)
            {
                Part(under, pose);
                (origin, axes) = (Vector3.Transform(pivot, pose.PartTurn[under]) + pose.PartMove[under], pose.PartTurn[under]);
            }
            return;
        }
        var toGun = Quaternion.Inverse(live.Gun);
        if (key.In is InspectIn.View or InspectIn.Air)
        {
            // (Free of the gun and of both hands: its pivot and turn in the view itself.)
            (origin, axes) = (Vector3.Transform(-live.GunAt, toGun), toGun);
            return;
        }
        Hand(key.In == InspectIn.Grip, pose);
        origin = Vector3.Transform((key.In == InspectIn.Grip ? pose.GripAt : pose.OffAt) - live.GunAt, toGun);
        axes = Quaternion.Normalize(toGun * (key.In == InspectIn.Grip ? pose.Grip : pose.Off));
    }

    const byte Doing = 1, Done = 2;

    void Hand(bool right, InspectFrame pose)
    {
        var slot = right ? 0 : 1;
        if (pose.State[slot] == Done) return;
        if (pose.State[slot] == Doing) throw new InvalidOperationException($"the {(right ? "grip" : "off")} hand is written on a part that is written in that hand");
        pose.State[slot] = Doing;
        ref readonly var live = ref pose.Live;
        var keys = right ? Grip : Off;
        var (at, turn, elbow) = right ? (live.GripAt, live.Grip, live.GripElbow) : (live.OffAt, live.Off, live.OffElbow);
        var gameElbow = elbow;
        if (keys.Length > 0)
        {
            At(keys, pose.Time, pose, right ? GripTrack : OffTrack, out at, out turn);
            Span(keys, pose.Time, out var i, out var u);
            var shoulder = right ? live.GripShoulder : live.OffShoulder;
            var holdTurn = live.HoldTurn == default ? Quaternion.Identity : live.HoldTurn;
            // (A key without an elbow: the arm out of the picture, turned in from the game's own elbow as the hand leaves its hold
            // (fully out OutFrom metres away), so the arm does not swing across where a motion leaves or rejoins the hold.)
            var holdAt = right ? live.GripAt : live.OffAt;
            var outward = BendToward(shoulder, at, elbow, ElbowOut(shoulder, at, right), MathF.Min(1f, Vector3.Distance(at, holdAt) / OutFrom));
            Vector3 Goal(in InspectKey k) => k.Elbow is { } goal ? (k.RelativeHand ? elbow + Vector3.Transform(goal, holdTurn) : goal) : k.In == InspectIn.Hold ? elbow : outward;
            var (from, to) = (Goal(keys[i]), Goal(keys[i + 1]));
            if (Same(keys[i], keys[i + 1])) elbow = Vector3.Lerp(from, to, u);
            else
            {
                // (Across frames the elbow goal goes on the hand's step, leaving and reaching a baked run at its speed: see Across.)
                var bend = Vector3.Lerp(from, to, Smooth(u));
                var h = keys[i + 1].Time - keys[i].Time;
                if (Linear && i > 0 && Same(keys[i - 1], keys[i]) && keys[i].Time > keys[i - 1].Time)
                    bend += (from - Goal(keys[i - 1])) / (keys[i].Time - keys[i - 1].Time) * (u * (1f - u) * (1f - u) * h);
                if (Linear && i + 2 < keys.Length && Same(keys[i + 2], keys[i + 1]) && keys[i + 2].Time > keys[i + 1].Time)
                    bend += (Goal(keys[i + 2]) - to) / (keys[i + 2].Time - keys[i + 1].Time) * (u * u * (u - 1f) * h);
                elbow = bend;
            }
            // Handing over: within Handover seconds of the motion's start and end the elbow goal turns to the game's own (where the
            // game's IK bends the arm when the motion lets go), round the shoulder-to-hand line, so the arm leaves and rejoins the
            // game's hold without a jump (a goal written far from it, or a key next to the bare end, swung the arm across in a frame).
            var edge = MathF.Min(pose.Time, Seconds - pose.Time);
            if (Repeat == null && edge < Handover)
                elbow = BendToward(right ? live.GripShoulder : live.OffShoulder, at, gameElbow, elbow, Smooth(MathF.Max(edge, 0f) / Handover));
        }
        ref readonly var native = ref pose.Native;
        var (baseAt, baseTurn, baseElbow) = right ? (native.GripAt, native.Grip, native.GripElbow) : (native.OffAt, native.Off, native.OffElbow);
        if (keys.Length == 0) (at, turn, elbow) = (baseAt, baseTurn, baseElbow);
        else if (pose.Weight < 1f)
        {
            var hand = Vector3.Lerp(baseAt, at, pose.Weight);
            (at, turn, elbow) = (hand, Quaternion.Slerp(baseTurn, turn, pose.Weight),
                BendToward(right ? live.GripShoulder : live.OffShoulder, hand, baseElbow, elbow, pose.Weight));
        }
        var beyond = 0f;
        if (keys.Length > 0)
            at = InspectArm.Reach(right ? live.GripShoulder : live.OffShoulder, at, elbow,
                right ? live.GripLengths : live.OffLengths, out beyond);
        else
            // a hand the motion does not write rides the gun at the game's hold: measured (InspectAudit arm-reach), not moved
            InspectArm.Reach(right ? live.GripShoulder : live.OffShoulder, at, elbow, right ? live.GripLengths : live.OffLengths, out beyond);
        if (right) (pose.GripAt, pose.Grip, pose.GripElbow, pose.GripBeyond) = (at, turn, elbow, beyond);
        else (pose.OffAt, pose.Off, pose.OffElbow, pose.OffBeyond) = (at, turn, elbow, beyond);
        pose.State[slot] = Done;
    }

    void Part(int part, InspectFrame pose)
    {
        var slot = 2 + part;
        if (pose.State[slot] == Done) return;
        if (pose.State[slot] == Doing) throw new InvalidOperationException($"part {Parts[part].Name} is written in a hand that is written on it");
        pose.State[slot] = Doing;
        var (turn, move, shown) = (Quaternion.Identity, Vector3.Zero, !Parts[part].IsRound);
        var driver = part;
        var keys = Moves[part];
        if (Parts[part].Follow is var follow and >= 0)
        {
            Part(follow, pose);
            (turn, move) = (pose.PartTurn[follow], pose.PartMove[follow]);
            driver = pose.PartDriver[follow];
            if (keys.Length > 0)
            {
                Span(keys, pose.Time, out var i, out _);
                shown = keys[i].Show;
            }
        }
        else if (keys.Length > 0)
        {
            At(keys, pose.Time, pose, part, out var at, out turn);
            move = at - Vector3.Transform(pose.Bind.Pivot[part], turn);
            Span(keys, pose.Time, out var i, out _);
            shown = keys[i].Show;
        }
        else if (pose.Bind.Under[part] is var under and >= 0)
        {
            Part(under, pose);
            (turn, move) = (pose.PartTurn[under], pose.PartMove[under]);
            driver = pose.PartDriver[under];
        }
        pose.PartDriver[part] = driver;
        (pose.PartTurn[part], pose.PartMove[part], pose.PartShown[part], pose.State[slot]) = (turn, move, shown, Done);
    }

    // The gun at `time` in the view: its origin and turn, from the hold the game has it in now (`holdAt`, `hold`: its origin and turn).
    public void GunAt(float time, InspectBind bind, Vector3 holdAt, Quaternion hold, out Vector3 at, out Quaternion turn)
        => GunAt(time, bind, holdAt, hold, 1f, out at, out turn);

    internal void GunAt(float time, InspectBind bind, Vector3 holdAt, Quaternion hold, float headWeight, out Vector3 at, out Quaternion turn)
    {
        GunStill(time, bind, holdAt, hold, out at, out turn);
        if (Head.Length == 0) return;
        HeadAt(time, headWeight, out var eye, out var look);
        (at, turn) = (Vector3.Transform(at - eye, Quaternion.Inverse(look)), Quaternion.Normalize(Quaternion.Inverse(look) * turn));
    }

    // Sample against the steady hold, then carry the whole authored pose by the live hold's rigid motion.
    public void CarriedGunAt(float time, InspectBind bind, (Vector3 At, Quaternion Turn) steady,
        (Vector3 At, Quaternion Turn) live, float sway, float weight, out Vector3 at, out Quaternion turn)
    {
        if (time <= 0f || time >= Seconds || weight <= 0f)
        {
            (at, turn) = live;
            return;
        }
        GunAt(time, bind, steady.At, steady.Turn, out at, out turn);
        if (sway > 0f && live != steady)
        {
            var carry = Quaternion.Normalize(Quaternion.Slerp(steady.Turn, live.Turn, sway) * Quaternion.Inverse(steady.Turn));
            at = Vector3.Lerp(steady.At, live.At, sway) + Vector3.Transform(at - steady.At, carry);
            turn = Quaternion.Normalize(carry * turn);
        }
        if (weight < 1f)
            (at, turn) = (Vector3.Lerp(live.At, at, weight), Quaternion.Slerp(live.Turn, turn, weight));
    }

    // Keep the stock grips on the same final gun transform even if the live target was posed independently.
    public static void CarryHands(in InspectLive stock, ref InspectLive live, float weight)
    {
        if (weight <= 0f) return;
        var carry = Quaternion.Normalize(live.Gun * Quaternion.Inverse(stock.Gun));
        var grip = live.GunAt + Vector3.Transform(stock.GripAt - stock.GunAt, carry);
        var off = live.GunAt + Vector3.Transform(stock.OffAt - stock.GunAt, carry);
        (live.GripAt, live.OffAt) = (Vector3.Lerp(live.GripAt, grip, weight), Vector3.Lerp(live.OffAt, off, weight));
        (live.Grip, live.Off) = (Quaternion.Slerp(live.Grip, carry * stock.Grip, weight), Quaternion.Slerp(live.Off, carry * stock.Off, weight));
    }

    public float LiveSwayAt(float time, float motionWeight, float movement)
    {
        // Restore the game's own hold at either end and while cancelling. Full movement carries all the native sway.
        static float Ease(float t)
        {
            t = Math.Clamp(t / 0.15f, 0f, 1f);
            return t * t * (3f - 2f * t);
        }
        return 1f - (1f - movement) * motionWeight * Ease(time) * Ease(Seconds - time);
    }

    // The head at `time` against the view the motion started in.
    public void HeadAt(float time, out Vector3 at, out Quaternion turn)
    {
        (at, turn) = (Vector3.Zero, Quaternion.Identity);
        if (Head.Length == 0) return;
        Span(Head, time, out var i, out var u);
        LocalPose(Head, i, u, out at, out turn);
    }

    internal void HeadAt(float time, float weight, out Vector3 at, out Quaternion turn)
    {
        HeadAt(time, out at, out turn);
        at *= weight;
        turn = Quaternion.Slerp(Quaternion.Identity, turn, weight);
    }

    // The gun in the view the motion started in (the head's move left out).
    void GunStill(float time, InspectBind bind, Vector3 holdAt, Quaternion hold, out Vector3 at, out Quaternion turn)
    {
        var grip = holdAt + Vector3.Transform(bind.GripIn, hold);
        Vector3 Place(in InspectKey k) => k.In == InspectIn.Hold ? grip + k.Pos : k.Pos;
        Quaternion Turn(in InspectKey k) => k.In == InspectIn.Hold ? Quaternion.Normalize(k.Rot * hold) : k.Rot;
        Span(Gun, time, out var i, out var u);
        if (Same(Gun[i], Gun[i + 1]))
        {
            LocalPose(Gun, i, u, out var local, out var q);
            if ((_relativeGun || FollowHold) && local == Vector3.Zero && q == Quaternion.Identity)
            {
                (at, turn) = (holdAt, hold);
                return;
            }
            (at, turn) = Gun[i].In == InspectIn.Hold ? (grip + local, Quaternion.Normalize(q * hold)) : (local, q);
        }
        else
            // (A hold key moves and turns about the view's axes, as a view key does.)
            Across(Gun, i, u, Place(Gun[i]), Turn(Gun[i]), Place(Gun[i + 1]), Turn(Gun[i + 1]), Quaternion.Identity, Quaternion.Identity, out at, out turn);
        at -= Vector3.Transform(bind.GripIn, turn); // (the keys place the grip point; the gun's origin lies there less that point turned)
    }

    // Both hands and every part at `time`, with the gun posed as `live` has it.
    public void Pose(float time, InspectBind bind, in InspectLive live, InspectFrame pose, float weight = 1f, InspectLive? native = null)
    {
        if (pose.State.Length != 2 + Parts.Length)
            (pose.State, pose.PartTurn, pose.PartMove, pose.PartShown, pose.PartDriver) = (new byte[2 + Parts.Length], new Quaternion[Parts.Length], new Vector3[Parts.Length], new bool[Parts.Length], new int[Parts.Length]);
        Array.Clear(pose.State);
        // (With a head track what the game has is given as the eye sees it now: taken into the starting view, posed there, and back.)
        HeadAt(time, weight, out var eye, out var look);
        var back = Quaternion.Inverse(look);
        var seen = live;
        var seenNative = native ?? live;
        if (Head.Length > 0)
        {
            Vector3 Out(Vector3 v) => eye + Vector3.Transform(v, look);
            void Convert(ref InspectLive sample)
            {
                (sample.GunAt, sample.GripAt, sample.OffAt, sample.GripShoulder, sample.OffShoulder, sample.GripElbow, sample.OffElbow) =
                    (Out(sample.GunAt), Out(sample.GripAt), Out(sample.OffAt), Out(sample.GripShoulder), Out(sample.OffShoulder), Out(sample.GripElbow), Out(sample.OffElbow));
                (sample.Gun, sample.Grip, sample.Off) = (Quaternion.Normalize(look * sample.Gun), Quaternion.Normalize(look * sample.Grip), Quaternion.Normalize(look * sample.Off));
            }
            Convert(ref seen);
            Convert(ref seenNative);
        }
        (pose.Live, pose.Native, pose.Bind, pose.Time, pose.Weight) = (seen, seenNative, bind, time, weight);
        Hand(true, pose);
        Hand(false, pose);
        for (var p = 0; p < Parts.Length; p++) Part(p, pose);
        if (weight < 1f)
            for (var p = 0; p < Parts.Length; p++)
                (pose.PartTurn[p], pose.PartMove[p]) = InspectPlayback.FadePart(bind.Pivot[pose.PartDriver[p]], pose.PartTurn[p], pose.PartMove[p], weight);
        if (Head.Length == 0) return;
        Vector3 In(Vector3 v) => Vector3.Transform(v - eye, back);
        (pose.GripAt, pose.OffAt, pose.GripElbow, pose.OffElbow) = (In(pose.GripAt), In(pose.OffAt), In(pose.GripElbow), In(pose.OffElbow));
        (pose.Grip, pose.Off) = (Quaternion.Normalize(back * pose.Grip), Quaternion.Normalize(back * pose.Off));
    }

    // A hand's finger joints at `time` (FingerValues numbers, InspectKey.Fingers) and how much of them shows over the game's own grip:
    // between two keys with fingers each key's share, between one with and one without from that key's share to none on a smooth step.
    // `shares`: per finger (thumb to little finger) how much of it shows; a finger a key does not write is the game's at that key.
    public void Fingers(bool right, float time, Span<float> into, Span<float> shares)
    {
        var keys = right ? Grip : Off;
        into.Clear();
        shares.Clear();
        if (keys.Length == 0) return;
        Span(keys, time, out var i, out var u);
        if (HasFingerSamples(right))
        {
            var (aSample, bSample) = (keys[i].FingerSample, keys[i + 1].FingerSample);
            var t = aSample != null && bSample != null || Linear ? u : Smooth(u);
            for (var f = 0; f < 5; f++)
                shares[f] = (aSample?.Weights[f] ?? 0f) * (1f - t) + (bSample?.Weights[f] ?? 0f) * t;
            return;
        }
        float[]? a = keys[i].Fingers, b = keys[i + 1].Fingers;
        float h = keys[i + 1].Time - keys[i].Time;
        float[]? before = i > 0 ? keys[i - 1].Fingers : null, after = i + 2 < keys.Length ? keys[i + 2].Fingers : null;
        static float Share(float[]? key, int finger) => key == null ? 0f : key[FingerValues] * key[FingerValues + 1 + finger];
        for (var f = 0; f < 5; f++)
        {
            float wa = Share(a, f), wb = Share(b, f);
            if (wa <= 0f && wb <= 0f) continue;
            foreach (var j in FingerSlots[f])
            {
                if (wa <= 0f || wb <= 0f) { into[j] = (wa > 0f ? a : b)![j]; continue; }
                if (Linear) { into[j] = a![j] + (b![j] - a[j]) * u; continue; }
                var ma = Share(before, f) > 0f ? Slope(before![j], a![j], b![j], keys[i].Time - keys[i - 1].Time, h) : 0f;
                var mb = Share(after, f) > 0f ? Slope(a![j], b![j], after![j], h, keys[i + 2].Time - keys[i + 1].Time) : 0f;
                into[j] = Math.Clamp(Cubic(a![j], b![j], ma, mb, h, u), j >= 17 ? -1f : 0f, 1f);
            }
            var s = Linear ? u : Smooth(u);
            shares[f] = wa > 0f && wb > 0f ? wa + (wb - wa) * u : wa > 0f ? wa * (1f - s) : wb * s;
        }
    }

    // The canonical turns the joint player will apply. Authored shapes keep their existing sampler.
    public void FingerPose(bool right, float time, Span<Quaternion> turns, Span<float> shares)
    {
        Span<float> shape = stackalloc float[FingerValues];
        Fingers(right, time, shape, shares);
        if (!HasFingerSamples(right))
        {
            FingerTurns(right, shape, turns);
            return;
        }
        var keys = right ? Grip : Off;
        Span(keys, time, out var i, out var u);
        var (a, b) = (keys[i].FingerSample?.Turns, keys[i + 1].FingerSample?.Turns);
        for (var j = 0; j < 15; j++)
            turns[j] = a == null || b == null ? (a ?? b)?[j] ?? Quaternion.Identity : Quaternion.Slerp(a[j], b[j], u);
    }

    // Which of the FingerValues are each finger's: its three joints, and the thumb's spread and oppose or the finger's sideways turn.
    static readonly int[][] FingerSlots = [[0, 1, 2, 15, 16], [3, 4, 5, 17], [6, 7, 8, 18], [9, 10, 11, 19], [12, 13, 14, 20]];

    // Those joints as the clip turns ForgeCore's joint player lays on a hand (ClipFingers.Turns: 15 joints, thumb to little finger).
    public static void FingerTurns(bool right, ReadOnlySpan<float> fingers, Span<Quaternion> into) =>
        ForgeVisual.ClipFingers.Turns(right, Quaternion.Identity, ForgeVisual.FingerBend.ByJoints(fingers[..15], fingers[15], fingers[16], fingers.Slice(17, 4)), into);

    // What a teammate's body shows of the motion at `time`: how far the gun is turned to the right and rolled (degrees), read off the
    // gun's track as a gun held level and ahead would play it.
    public void Intent(float time, out float turn, out float roll)
    {
        GunStill(time, Still, Vector3.Zero, Quaternion.Identity, out _, out var q);
        Vector3 ahead = Vector3.Transform(Vector3.UnitZ, q), up = Vector3.Transform(Vector3.UnitY, q);
        (turn, roll) = (MathF.Atan2(ahead.X, ahead.Z) * 180f / MathF.PI, MathF.Atan2(up.X, up.Y) * 180f / MathF.PI);
    }

    static readonly InspectBind Still = new();
}

// The motions the plugin plays and what they share (Core/inspect-table.json): which kind each gun of the game is, and the sounds (a
// cue of a motion plays roles; a role is one of the gun's own sound events, InspectSounds).
public sealed class InspectSet
{
    // What anything in the hands that is neither a gun nor a melee weapon is (a tool, a pack).
    public const string Item = "item";

    // A motion: its place in the pools (kinds and gear, which lead its file) and the clip once read. An embedded motion is read off
    // the main thread when a gun that plays it is taken in the hands (Equip), or at once when asked for sooner (For, Find), and stays
    // read: a gun's clips are small (about 1 MB) next to what reading them again costs. A pack's (Add) is read at once.
    sealed class Entry(string id, string[] kinds, uint[] gears, Func<string>? source)
    {
        public readonly string Id = id;
        public readonly uint Number = ForgeCore.Fnv.Hash32(id);
        public readonly string[] Kinds = kinds;
        public readonly uint[] Gears = gears;
        public readonly Func<string>? Source = source;
        public InspectClip? Clip;
        public Task<InspectClip>? Parsing;
        public bool Failed;
    }

    readonly Dictionary<string, Entry> _clips = new(StringComparer.Ordinal);
    readonly Dictionary<uint, Entry> _numbers = new();
    readonly Dictionary<uint, string> _kinds = new();
    readonly Dictionary<string, InspectSoundRole> _roles = new(StringComparer.Ordinal);
    readonly Dictionary<string, InspectCueRole[]> _cues = new(StringComparer.Ordinal);

    // Told once per motion file that does not read (the plugin logs it as skin-inspect-failed).
    public Action<string>? Failed { get; set; }

    // The motions read now.
    public IEnumerable<InspectClip> Clips => _clips.Values.Where(e => e.Clip != null).Select(e => e.Clip!);
    public bool Has(string id) => _clips.ContainsKey(id);
    public IReadOnlyDictionary<string, InspectSoundRole> Roles => _roles;
    public IReadOnlyDictionary<string, InspectCueRole[]> CueRoles => _cues;

    // The table's named look by kind. Gear-specific takes use the same stem with their gear id.
    readonly Dictionary<string, string> _looks = new(StringComparer.Ordinal);

    public InspectClip? Look(uint gear, string? kind) => LookEntry(gear, kind) is { } e ? Read(e) : null;

    Entry? LookEntry(uint gear, string? kind)
    {
        if (!_looks.TryGetValue(kind ?? "default", out var stem)) return null;
        var id = gear != 0 && _clips.ContainsKey(stem + "-" + gear) ? stem + "-" + gear : stem;
        return _disabled.Contains(id) ? null : _clips.GetValueOrDefault(id);
    }
    readonly Dictionary<string, float> _pace = new(StringComparer.Ordinal);
    readonly HashSet<string> _disabled = new(StringComparer.Ordinal);

    // How fast a kind of gun plays its motions: 1 is the motion as traced.
    public float Pace(string kind) => _pace.GetValueOrDefault(kind, 1f);

    // This machine's overrides (BepInEx/config/ForgeSkin.inspect.json): { "disabled": ["<motion id>"], "pace": { "<kind>": 1.2 } }.
    // A disabled motion leaves every pool (a teammate playing it is still shown); a pace replaces the table's for that kind.
    // Returns what it changed, for the log; throws FormatException naming a fault.
    public string Override(string json)
    {
        JsonDocument doc;
        try { doc = JsonDocument.Parse(json, new JsonDocumentOptions { CommentHandling = JsonCommentHandling.Skip, AllowTrailingCommas = true }); }
        catch (JsonException e) { throw new FormatException("not JSON: " + e.Message); }
        using (doc)
        {
            var root = doc.RootElement;
            if (root.ValueKind != JsonValueKind.Object || root.EnumerateObject().Any(p => p.Name is not ("disabled" or "pace"))) throw new FormatException("it is an object of \"disabled\" and \"pace\"");
            var said = new List<string>();
            if (root.TryGetProperty("disabled", out var off))
                foreach (var id in off.ValueKind == JsonValueKind.Array ? off.EnumerateArray() : throw new FormatException("disabled is a list of motion ids"))
                {
                    _disabled.Add(id.GetString() ?? throw new FormatException("disabled is a list of motion ids"));
                    said.Add("disabled " + id.GetString());
                }
            if (root.TryGetProperty("pace", out var pace)) said.AddRange(ReadPace(pace));
            return string.Join(", ", said);
        }
    }

    List<string> ReadPace(JsonElement pace)
    {
        var said = new List<string>();
        foreach (var p in pace.ValueKind == JsonValueKind.Object ? pace.EnumerateObject() : throw new FormatException("pace is an object of kinds"))
        {
            if (p.Name != Item && !_kinds.ContainsValue(p.Name)) throw new FormatException($"pace: no gun is of kind {p.Name}");
            if (p.Value.ValueKind != JsonValueKind.Number || !p.Value.TryGetSingle(out var rate) || !(rate > 0f) || !float.IsFinite(rate) || !float.IsFinite(1f / rate))
                throw new FormatException($"pace.{p.Name} must be a positive speed with a representable playback clock");
            _pace[p.Name] = p.Value.GetSingle();
            said.Add(FormattableString.Invariant($"pace {p.Name} {p.Value.GetSingle():0.##}"));
        }
        return said;
    }

    // A motion by id or number, read now if it is not (a teammate's motion this machine's gun does not play).
    public InspectClip? Find(string id) => _clips.TryGetValue(id, out var e) ? Read(e) : null;
    public InspectClip? Find(uint number) => _numbers.TryGetValue(number, out var e) ? Read(e) : null;

    InspectClip? Read(Entry e)
    {
        if (e.Clip != null || e.Source == null || e.Failed) return e.Clip;
        try { e.Clip = Check(e.Id, e.Parsing != null ? e.Parsing.GetAwaiter().GetResult() : InspectClip.Parse(e.Id, e.Source())); }
        catch (FormatException x) { e.Failed = true; Failed?.Invoke(x.Message + "; that motion is not played"); }
        e.Parsing = null;
        return e.Clip;
    }

    // The local player has this gun in the hands: its motions (and the default look's) start being parsed on a worker thread, so
    // the first press finds them ready. `kind` null: the table does not name the gun.
    public void Equip(uint gear, string? kind)
    {
        if (kind != null) foreach (var e in Pool(gear, kind)) Prepare(e);
        if (LookEntry(0, null) is { } fallback) Prepare(fallback);
    }

    // Only the parse leaves the main thread; Check and Failed (Read) stay on it.
    static void Prepare(Entry e)
    {
        if (e.Clip == null && e.Source != null && !e.Failed) e.Parsing ??= Task.Run(() => InspectClip.Parse(e.Id, e.Source()));
    }

    // The kind of the gun or melee weapon `gear` (offline gear id) in the table; null: the table does not name it, and it plays
    // nothing (the plugin says so once). What is neither a gun nor a melee weapon is of kind Item, whatever its gear.
    public string? Kind(uint gear) => _kinds.GetValueOrDefault(gear);

    // The motions of that gun: those that name it, and those that name its kind.
    public List<InspectClip> For(uint gear, string kind) =>
        [.. Pool(gear, kind).OrderBy(e => e.Id, StringComparer.Ordinal).Select(Read).OfType<InspectClip>()];

    IEnumerable<Entry> Pool(uint gear, string kind)
    {
        var look = LookEntry(gear, kind);
        var generic = _looks.GetValueOrDefault(kind);
        return _clips.Values.Where(e => !_disabled.Contains(e.Id) &&
            (e == look || (e.Id != generic && (Array.IndexOf(e.Gears, gear) >= 0 || Array.IndexOf(e.Kinds, kind) >= 0))));
    }

    internal float ForearmRadiansPerSecond { get; private set; }

    internal void ReadBuiltInTable()
    {
        using var table = new StreamReader(typeof(InspectSet).Assembly.GetManifestResourceStream("ForgeSkin.inspect-table.json")!);
        ReadTable(table.ReadToEnd());
    }

    public void ReadTable(string json)
    {
        using var doc = JsonDocument.Parse(json);
        var root = doc.RootElement;
        ForearmRadiansPerSecond = root.TryGetProperty("forearmTwistDegreesPerSecond", out var rate)
            ? rate.GetSingle() * (MathF.PI / 180f) : float.PositiveInfinity;
        foreach (var p in root.GetProperty("kinds").EnumerateObject())
            foreach (var g in p.Value.EnumerateArray())
                if (!_kinds.TryAdd(g.GetUInt32(), p.Name)) throw new FormatException($"inspect table: gear {g.GetUInt32()} is of two kinds");
        if (root.TryGetProperty("looks", out var looks))
            foreach (var p in looks.EnumerateObject())
            {
                if (p.Name is not (Item or "default") && !_kinds.ContainsValue(p.Name))
                    throw new FormatException($"inspect looks: no item is of kind {p.Name}");
                _looks.Add(p.Name, p.Value.GetString() is { Length: > 0 } id ? id : throw new FormatException($"inspect looks: {p.Name} names a clip"));
            }
        if (root.TryGetProperty("pace", out var pace)) ReadPace(pace);
        var sounds = root.GetProperty("sounds");
        foreach (var p in sounds.GetProperty("roles").EnumerateObject())
        {
            var match = p.Value.TryGetProperty("match", out var ma) ? ma.EnumerateArray().Select(e => e.GetString() ?? "").ToArray() : [];
            if (match.Any(m => m.Trim('*').Length == 0 || m != m.ToLowerInvariant() || m.Trim('*').Contains('*'))) throw new FormatException($"inspect sound role {p.Name}: a match is a lower-case event name with * at its start or end");
            var defaults = new Dictionary<string, string>(StringComparer.Ordinal);
            if (p.Value.TryGetProperty("default", out var de))
            {
                if (de.ValueKind == JsonValueKind.String) defaults["*"] = de.GetString()!;
                else foreach (var d in de.EnumerateObject()) defaults[d.Name] = d.Value.GetString() ?? throw new FormatException($"inspect sound role {p.Name}: a default is an event name");
            }
            var zoom = !p.Value.TryGetProperty("zoom", out var zo) ? 0 : zo.GetString() switch { "in" => 1, "out" => -1, _ => throw new FormatException($"inspect sound role {p.Name}: zoom is in or out") };
            _roles[p.Name] = new InspectSoundRole(match, defaults, zoom);
        }
        foreach (var p in sounds.GetProperty("cues").EnumerateObject())
        {
            var list = _cues[p.Name] = [.. p.Value.EnumerateArray().Select(e => e.ValueKind == JsonValueKind.String ? new InspectCueRole(e.GetString()!, 0f)
                : new InspectCueRole(e.GetProperty("role").GetString()!, e.TryGetProperty("after", out var af) ? af.GetSingle() : 0f))];
            if (list.Length == 0 || list.Any(r => !_roles.ContainsKey(r.Role) || r.After < 0f || !float.IsFinite(r.After)))
                throw new FormatException($"inspect cue {p.Name}: each role needs a finite, nonnegative delay");
        }
    }

    // Adds one motion file (after the table): its kinds and cues are the table's.
    public InspectClip Add(string id, string json)
    {
        var clip = Check(id, InspectClip.Parse(id, json));
        return (_numbers[clip.Number] = _clips[id] = new Entry(id, clip.Kinds, clip.Gears, null) { Clip = clip }).Clip!;
    }

    // Adds an embedded motion without reading it: `head` is the start of its file (its "kinds" and "gear" lead it, then any other
    // key), `source` gives the whole file when a gun that plays it is in the hands.
    public void AddLazy(string id, string head, Func<string> source)
    {
        var (kinds, gears) = ReadHead(id, head);
        if (kinds.FirstOrDefault(k => k != Item && !_kinds.ContainsValue(k)) is { } kind) throw new FormatException($"inspect motion {id}: no gun is of kind {kind} (Core/inspect-table.json)");
        var entry = new Entry(id, kinds, gears, source);
        if (_numbers.TryGetValue(entry.Number, out var other) && other.Id != id) throw new FormatException($"inspect motion {id}: its number is {other.Id}'s; rename one");
        _numbers[entry.Number] = _clips[id] = entry;
    }

    static (string[] Kinds, uint[] Gears) ReadHead(string id, string head)
    {
        List<string> kinds = [];
        List<uint> gears = [];
        var reader = new Utf8JsonReader(System.Text.Encoding.UTF8.GetBytes(head), isFinalBlock: false, default);
        try
        {
            if (!reader.Read() || reader.TokenType != JsonTokenType.StartObject) throw new FormatException("the file is an object");
            while (reader.Read())
            {
                if (reader.TokenType != JsonTokenType.PropertyName) throw new FormatException("a key is expected");
                var name = reader.GetString();
                if (name is not ("kinds" or "gear")) return (kinds.ToArray(), gears.ToArray());
                if (!reader.Read() || reader.TokenType != JsonTokenType.StartArray) throw new FormatException($"{name} is a list");
                while (reader.Read() && reader.TokenType != JsonTokenType.EndArray)
                    if (name == "kinds") kinds.Add(reader.GetString()!); else gears.Add(reader.GetUInt32());
            }
        }
        catch (Exception e) when (e is JsonException or InvalidOperationException or FormatException)
        {
            throw new FormatException($"inspect motion {id}: {e.Message}");
        }
        throw new FormatException($"inspect motion {id}: \"kinds\" and \"gear\" lead the file, before every other key");
    }

    InspectClip Check(string id, InspectClip clip)
    {
        if (clip.Kinds.FirstOrDefault(k => k != Item && !_kinds.ContainsValue(k)) is { } kind) throw new FormatException($"inspect motion {id}: no gun is of kind {kind} (Core/inspect-table.json)");
        if (clip.Cues.FirstOrDefault(c => !_cues.ContainsKey(c.Cue)) is { Cue: { } cue }) throw new FormatException($"inspect motion {id}: cue {cue} is not in the table's sounds.cues");
        if (_numbers.TryGetValue(clip.Number, out var other) && other.Id != id) throw new FormatException($"inspect motion {id}: its number is {other.Id}'s; rename one");
        return clip;
    }

    // One motion of `pool` at random, never `last` (a motion's Number) while the pool has another.
    public static InspectClip Pick(IReadOnlyList<InspectClip> pool, uint last, Random random)
    {
        var others = pool.Where(c => c.Number != last).ToList();
        return others.Count == 0 ? pool[0] : others[random.Next(others.Count)];
    }
}

// A sound role of the table: the gun's own sound events it matches (lower case, * at an end), the event a gun with none plays (by
// kind, "*" any), and whether it is the gun's own aim sound (1 in, -1 out).
public sealed record InspectSoundRole(string[] Match, IReadOnlyDictionary<string, string> Default, int Zoom);

// A role a cue plays, and how long after the cue.
public readonly record struct InspectCueRole(string Role, float After);

// A hand's frame. A motion's hand turns are the palm's: from the wrist, -x to the middle knuckle, +z across the knuckles from the
// little finger to the index (square to -x), y square to both (the left palm faces -y). The game's hand turns are the wrist bone's,
// whose own -x and +z miss those lines by 10.8 degrees: the game's hand bone is turned `palm turn * Inverse(Bone)`, and a hand
// bone's turn read from the game is the palm's `turn * Bone`.
public static class InspectHand
{
    // The rotation that turns z to `forward` and y toward `up` (Unity's LookRotation).
    public static Quaternion Look(Vector3 forward, Vector3 up)
    {
        var z = Vector3.Normalize(forward);
        var x = Vector3.Normalize(Vector3.Cross(up, z));
        var y = Vector3.Cross(z, x);
        return Quaternion.Normalize(Quaternion.CreateFromRotationMatrix(new Matrix4x4(x.X, x.Y, x.Z, 0f, y.X, y.Y, y.Z, 0f, z.X, z.Y, z.Z, 0f, 0f, 0f, 0f, 1f)));
    }

    // The index, middle and little knuckles from the wrist in the left wrist bone's space (the game's first-person arms, read back
    // in game): along its -x, toward the palm, toward the thumb.
    static readonly Vector3 Index = new(-0.11f, -0.01f, 0.047f), Middle = new(-0.124f, 0f, 0.017f), Little = new(-0.11f, 0f, -0.033f);

    static readonly Quaternion BoneLeft = BuildBone();

    static Quaternion BuildBone()
    {
        var along = Vector3.Normalize(Middle);
        var across = Index - Little;
        across = Vector3.Normalize(across - along * Vector3.Dot(across, along));
        var back = Vector3.Cross(along, across);
        return Quaternion.Normalize(Quaternion.CreateFromRotationMatrix(new Matrix4x4(-along.X, -along.Y, -along.Z, 0f, back.X, back.Y, back.Z, 0f, across.X, across.Y, across.Z, 0f, 0f, 0f, 0f, 1f)));
    }

    // The turn from the palm's frame to the wrist bone's, of the left hand or (`right`) of its mirror.
    public static Quaternion Bone(bool right) => right ? new Quaternion(-BoneLeft.X, BoneLeft.Y, -BoneLeft.Z, BoneLeft.W) : BoneLeft;
}

// The same first-person arm geometry drives the game and the trace tool.
public static class InspectArm
{
    public readonly record struct Rig(Vector2 Lengths, Quaternion UpperBasis, Quaternion ForeBasis, Vector3 RestBend);
    public readonly record struct Solution(Vector3 Elbow, Quaternion Upper, Quaternion Fore, Quaternion Wrist);

    public static Vector3 Reach(Vector3 shoulder, Vector3 hand, Vector3 elbow, Vector2 lengths, out float beyond)
    {
        beyond = 0f;
        if (lengths.X <= 0f || lengths.Y <= 0f) return hand;
        var separation = hand - shoulder;
        var distance = separation.Length();
        var min = MathF.Abs(lengths.X - lengths.Y);
        var max = lengths.X + lengths.Y;
        beyond = MathF.Max(0f, distance - lengths.X - lengths.Y);
        if (distance >= min && distance <= max) return hand;
        if (distance < 1e-6f) separation = elbow - shoulder;
        var direction = separation.LengthSquared() > 1e-12f ? Vector3.Normalize(separation) : Vector3.UnitZ;
        return shoulder + direction * Math.Clamp(distance, min, max);
    }

    public static Rig Bind(Vector3 shoulder, Vector3 elbow, Vector3 hand, Quaternion upper, Quaternion fore)
    {
        var bend = Bend(shoulder, hand, elbow, Vector3.UnitY);
        return new(new(Vector3.Distance(shoulder, elbow), Vector3.Distance(elbow, hand)),
            Against(shoulder, elbow, bend, upper), Against(elbow, hand, bend, fore), bend);
    }

    public static Solution Solve(Rig rig, Vector3 shoulder, Vector3 target, Quaternion palm, Vector3 goal, bool right, Vector3? foreNormalInUpper = null)
    {
        var bend = Bend(shoulder, target, goal, rig.RestBend);
        var elbow = Elbow(shoulder, rig.Lengths.X, rig.Lengths.Y, target, bend);
        var upper = Bone(shoulder, elbow, bend, rig.UpperBasis);
        // FinalIK reads bone2's default bend normal in its current rotation after writing bone1.
        var foreNormal = foreNormalInUpper is { } local ? Vector3.Transform(local, upper) : bend;
        return new(elbow, upper, Bone(elbow, target, foreNormal, rig.ForeBasis), Wrist(palm, right));
    }

    public static Quaternion Wrist(Quaternion palm, bool right) => Quaternion.Normalize(palm * Quaternion.Inverse(InspectHand.Bone(right)));

    static Vector3 Bend(Vector3 shoulder, Vector3 hand, Vector3 goal, Vector3 fallback)
    {
        var bend = GoalBend(shoulder, hand, goal);
        if (bend.LengthSquared() > 1e-10f) return Vector3.Normalize(bend);
        var d = hand - shoulder;
        var axis = d.LengthSquared() > 1e-12f ? Vector3.Normalize(d) : Vector3.UnitZ;
        bend = fallback - axis * Vector3.Dot(fallback, axis);
        if (bend.LengthSquared() <= 1e-10f)
            bend = Vector3.Cross(axis, MathF.Abs(axis.Y) > 0.9f ? Vector3.UnitX : Vector3.UnitY);
        return Vector3.Normalize(bend);
    }

    // The elbow in the plane through the shoulder and the hand whose normal is `bend`, on the side Cross(shoulder-to-hand, bend),
    // where the upper arm and the forearm meet; the hand's distance is held within the arm's two lengths.
    public static Vector3 Elbow(Vector3 shoulder, float upper, float fore, Vector3 hand, Vector3 bend)
    {
        var d = hand - shoulder;
        var distance = d.Length();
        var l = Math.Clamp(distance, Math.Abs(upper - fore), upper + fore);
        var dn = distance > 1e-6f ? d / distance : Vector3.UnitZ;
        if (l < 1e-6f) return shoulder + Vector3.Normalize(Vector3.Cross(dn, bend)) * upper;
        var x = (upper * upper - fore * fore + l * l) / (2f * l);
        var h = MathF.Sqrt(MathF.Max(0f, upper * upper - x * x));
        var side = Vector3.Cross(dn, bend);
        return shoulder + dn * x + (side.LengthSquared() > 1e-10f ? Vector3.Normalize(side) : Vector3.Zero) * h;
    }

    // The bend plane's normal of an arm bent toward a goal (IKSolverLimb's Goal modifier, as a motion sets it).
    public static Vector3 GoalBend(Vector3 shoulder, Vector3 hand, Vector3 goal) => Vector3.Cross(goal - shoulder, hand - shoulder);

    // A bone's turn as the IK leaves it: it looks from its joint to the next, its up along the bend plane's normal, and keeps its
    // own turn against that look (`against`: read once off a pose the game drew, Against).
    public static Quaternion Bone(Vector3 from, Vector3 to, Vector3 bend, Quaternion against) => Quaternion.Normalize(InspectHand.Look(to - from, bend) * against);

    public static Quaternion Against(Vector3 from, Vector3 to, Vector3 bend, Quaternion drawn) => Quaternion.Normalize(Quaternion.Inverse(InspectHand.Look(to - from, bend)) * drawn);
}
