using System.Globalization;
using System.Numerics;
using System.Text;
using System.Text.Json;
using ForgeSkin.Format;

namespace ForgeSkin.Backend;

// The offline player and package audit for an inspect motion. Mods/ForgeSkin/tools/inspect_trace.py draws
// its frames. It uses Core's playback on a gun as it
// was read back in game (gun-<gear>-*.json, Inspect.DevGun: its nodes and meshes; rig-<gear>.json: the hold the game has it in and
// both arms) and writes, per time, every gun mesh and every arm bone in the item camera's space. The arms are posed as the game's
// two-bone IK poses them (InspectArm.Elbow and Bone toward the motion's elbow goal), the hands turned to the motion's targets, each
// roll bone by the game's TargetTransform on it and the fingers by ForgeCore's finger turns over the bases its joint player uses,
// all read off one frame the game drew of the arms (arms-pose.json, Inspect.DevMask). Where the motion leaves a hand's fingers to
// the game's grip, that drawn frame's fingers stand in for it.
//   ForgeSkin.Backend --trace-inspect <motion.json> <gun-*.json> <rig-*.json> <arms-pose.json> <out.jsonl> --times 0,0.1,0.2
//   ForgeSkin.Backend --inspect-hold <gun-*.json> <rig-*.json> [<motion.json>]   the numbers a trace starts from
public static class InspectTrace
{
    sealed class Bone
    {
        public required string Name, Parent;
        public Vector3 At, Scale;          // against the parent (the drawn frame's)
        public Quaternion Turn;
        public Vector3 ViewAt, ViewScale;  // in the item camera's space, this frame
        public Quaternion ViewTurn;
        public bool Root;                  // its parent is not among the arms' bones: it stays where the game drew it
    }

    // The game's TargetTransform on a roll bone: it looks from itself between two bones' places, its up between two bones' axes
    // (UpAxis: X, Y, Z, -X, -Y, -Z); a bone not named takes the other's.
    sealed record Target(string Bone, string UpA, int UpAxisA, string UpB, int UpAxisB, float UpBlend, string LookA, string LookB, float LookBlend);

    static Vector3 V(JsonElement e) => new(e[0].GetSingle(), e[1].GetSingle(), e[2].GetSingle());
    static Quaternion Q(JsonElement e) => Quaternion.Normalize(new(e[0].GetSingle(), e[1].GetSingle(), e[2].GetSingle(), e[3].GetSingle()));
    static float[] Rows(JsonElement e) => [.. e.EnumerateArray().Select(x => x.GetSingle())];

    // A matrix of the game's (row by row, acting on columns) into the item camera's space: the camera's view matrix looks down -z.
    static (Vector3 At, Quaternion Turn, Vector3 Scale) ToView(float[] view, float[] world)
    {
        var m = new float[16];
        for (var r = 0; r < 4; r++)
            for (var c = 0; c < 4; c++)
            {
                var s = 0f;
                for (var k = 0; k < 4; k++) s += view[r * 4 + k] * world[k * 4 + c];
                m[r * 4 + c] = r == 2 ? -s : s;
            }
        Vector3 Col(int c) => new(m[c], m[4 + c], m[8 + c]);
        var scale = new Vector3(Col(0).Length(), Col(1).Length(), Col(2).Length());
        var (x, y, z) = (Col(0) / scale.X, Col(1) / scale.Y, Col(2) / scale.Z);
        var turn = Quaternion.Normalize(Quaternion.CreateFromRotationMatrix(new Matrix4x4(x.X, x.Y, x.Z, 0f, y.X, y.Y, y.Z, 0f, z.X, z.Y, z.Z, 0f, 0f, 0f, 0f, 1f)));
        return (Col(3), turn, scale);
    }

    static string Matrix(Vector3 at, Quaternion turn, Vector3 scale)
    {
        Vector3 x = Vector3.Transform(Vector3.UnitX, turn) * scale.X, y = Vector3.Transform(Vector3.UnitY, turn) * scale.Y, z = Vector3.Transform(Vector3.UnitZ, turn) * scale.Z;
        float[] m = [x.X, y.X, z.X, at.X, x.Y, y.Y, z.Y, at.Y, x.Z, y.Z, z.Z, at.Z, 0f, 0f, 0f, 1f];
        return "[" + string.Join(",", m.Select(v => v.ToString("R", CultureInfo.InvariantCulture))) + "]";
    }

    // The hold the game has a gun in (rig-<gear>.json), in the view.
    public sealed record Hold(Vector3 GunAt, Quaternion Gun, Vector3 GripAt, Quaternion Grip, Vector3 OffAt, Quaternion Off, Vector3 GripShoulder, Vector3 OffShoulder, Vector3 GripElbow, Vector3 OffElbow)
    {
        public static Hold Read(string rigFile)
        {
            using var doc = JsonDocument.Parse(File.ReadAllText(rigFile));
            var rig = doc.RootElement.GetProperty("rig");
            JsonElement Arm(string name) => rig.GetProperty(name);
            // (Each arm has its hand's IK target with the wrist bone's turn: a motion's hand turns are the palm's, InspectHand.Bone.)
            return new Hold(V(rig.GetProperty("gunAt")), Q(rig.GetProperty("gun")), V(Arm("gripArm").GetProperty("target")), Quaternion.Normalize(Q(Arm("gripArm").GetProperty("hand")) * InspectHand.Bone(true)),
                V(Arm("offArm").GetProperty("target")), Quaternion.Normalize(Q(Arm("offArm").GetProperty("hand")) * InspectHand.Bone(false)),
                V(Arm("gripArm").GetProperty("shoulder")), V(Arm("offArm").GetProperty("shoulder")), V(Arm("gripArm").GetProperty("elbow")), V(Arm("offArm").GetProperty("elbow")));
        }

        public Vector3 GripIn => Vector3.Transform(GripAt - GunAt, Quaternion.Inverse(Gun));

        // What the game has with the gun posed at `at`, `turn`: both hands go with the gun as the game keeps them on its grips.
        public InspectLive Live(Vector3 at, Quaternion turn)
        {
            var carry = Quaternion.Normalize(turn * Quaternion.Inverse(Gun));
            return new InspectLive
            {
                GunAt = at,
                Gun = turn,
                GripAt = at + Vector3.Transform(GripAt - GunAt, carry),
                Grip = Quaternion.Normalize(carry * Grip),
                OffAt = at + Vector3.Transform(OffAt - GunAt, carry),
                Off = Quaternion.Normalize(carry * Off),
                GripShoulder = GripShoulder,
                OffShoulder = OffShoulder,
                GripElbow = GripElbow,
                OffElbow = OffElbow,
            };
        }
    }

    // A motion's parts bound on a gun read back in game, as the plugin binds them (InspectParts): the pivots and what hangs under
    // what (InspectBind), the part that moves each mesh (-1: none), and per part that is a round the look adds the mesh it copies
    // (-1: the gun shows none) with the shift from that mesh's place to the pivot. `missing`: what the gun lacks of the motion.
    // `Own`: the mesh is the part's own body, not something mounted on it (a sight, a flashlight, a skin's attachment): what a hand
    // holding the part is measured against.
    // `Surface`: what the fingers of a hand that holds each part are measured against, in the gun's space at rest: the mesh of the
    // largest renderer it draws (a round: the magazine round's, at the pivot), from the vertices the readback wrote; null for one that
    // draws nothing or whose mesh the game keeps unreadable.
    public sealed record Bound(InspectBind Bind, int[] MeshPart, bool[] Own, (int Part, int Mesh, Vector3 Shift)[] Copies, string? Missing, InspectSurface?[] Surface);

    public static Bound BindGun(InspectClip clip, JsonElement gun, Vector3 gripIn)
    {
        var nodes = gun.GetProperty("nodes").EnumerateArray().Select(n => (Name: n.GetProperty("name").GetString()!, Parent: n.GetProperty("parent").GetString()!, At: V(n.GetProperty("at")))).ToArray();
        // (The nodes are listed parents first, depth first: a node's parent is the last node of that name still open above it.)
        var parent = new int[nodes.Length];
        var open = new List<int>();
        for (var i = 0; i < nodes.Length; i++)
        {
            while (open.Count > 0 && nodes[open[^1]].Name != nodes[i].Parent) open.RemoveAt(open.Count - 1);
            parent[i] = open.Count > 0 ? open[^1] : -1;
            open.Add(i);
        }
        var meshes = gun.GetProperty("meshes").EnumerateArray().Select(m => (Renderer: m.GetProperty("renderer").GetString()!, Under: m.GetProperty("under").GetString()!, Lo: V(m.GetProperty("lo")), Hi: V(m.GetProperty("hi")), Json: m)).ToArray();
        // (A mesh's triangles in the gun's space at rest, as the readback wrote them, shifted; said once where the game kept them unreadable.)
        InspectSurface? Surface(int m, Vector3 shift)
        {
            if (!meshes[m].Json.TryGetProperty("vertices", out var v) || !meshes[m].Json.TryGetProperty("triangles", out var tri))
            {
                Console.Error.WriteLine($"inspect trace: {meshes[m].Renderer} is the largest mesh of a part a hand may hold, and the game kept it unreadable; that hand's contact is not measured");
                return null;
            }
            var flat = v.EnumerateArray().Select(x => x.GetSingle()).ToArray();
            var points = new Vector3[flat.Length / 3];
            for (var i = 0; i < points.Length; i++) points[i] = new(flat[i * 3], flat[i * 3 + 1], flat[i * 3 + 2]);
            return new InspectSurface(new InspectMesh(points, [.. tri.EnumerateArray().Select(x => x.GetInt32())]), shift, Quaternion.Identity);
        }
        static float Size((string, string, Vector3 Lo, Vector3 Hi, JsonElement) m) => (m.Hi.X - m.Lo.X) * (m.Hi.Y - m.Lo.Y) * (m.Hi.Z - m.Lo.Z);
        var meshNode = new int[meshes.Length];
        var taken = new HashSet<int>();
        for (var m = 0; m < meshes.Length; m++)
        {
            meshNode[m] = Enumerable.Range(0, nodes.Length).FirstOrDefault(i => !taken.Contains(i) && nodes[i].Name == meshes[m].Renderer && nodes[i].Parent == meshes[m].Under, -1);
            taken.Add(meshNode[m]);
        }
        bool Holds(int above, int node) { for (var up = node; up >= 0; up = parent[up]) if (up == above) return true; return false; }
        bool Draws(int node) => meshNode.Any(m => m >= 0 && Holds(node, m));
        static bool IsRound(string name) => name.StartsWith("Cartridge", StringComparison.Ordinal) || name.StartsWith("Catridge", StringComparison.Ordinal);
        int Special(string name) => gun.TryGetProperty("special", out var s) && s.TryGetProperty(name, out var n) ? n.GetInt32() : -1;

        var found = new List<int>[clip.Parts.Length];
        var bind = new InspectBind { GripIn = gripIn, Pivot = new Vector3[clip.Parts.Length], Under = [.. Enumerable.Repeat(-1, clip.Parts.Length)] };
        var copies = new List<(int, int, Vector3)>();
        string? missing = null;
        var box = new InspectSurface?[clip.Parts.Length];
        var cartridge = Array.FindIndex(meshes, m => IsRound(m.Renderer));
        var eject = Array.FindIndex(nodes, n => n.Name == "Front_SE");
        for (var p = 0; p < clip.Parts.Length; p++)
        {
            var part = clip.Parts[p];
            found[p] = [];
            if (part.IsRound)
            {
                if (cartridge < 0 || eject < 0) { if (!part.Optional) missing ??= cartridge < 0 ? "no shown round in its magazine to put in the chamber" : "no shell-eject point (Front_SE)"; continue; }
                bind.Pivot[p] = nodes[eject].At;
                var shift = nodes[eject].At - (meshes[cartridge].Lo + meshes[cartridge].Hi) / 2f;
                copies.Add((p, cartridge, shift));
                box[p] = Surface(cartridge, shift);
                continue;
            }
            if (part.Nodes[0].StartsWith('@')) { if (Special(part.Nodes[0]) is var s and >= 0) found[p].Add(s); }
            else
            {
                List<int>? any = null;
                foreach (var name in part.Nodes)
                {
                    var list = Enumerable.Range(0, nodes.Length).Where(i => nodes[i].Name == name).ToList();
                    if (list.Count == 0) continue;
                    if (list.Any(Draws)) { any = list; break; }
                    any ??= list;
                }
                found[p] = any ?? [];
            }
            if (found[p].Count == 0) { if (!part.Optional) missing ??= $"no node {string.Join(" or ", part.Nodes)}"; continue; }
            if (!found[p].Any(Draws) && !part.Optional) missing ??= $"its {string.Join(" or ", part.Nodes)} draws nothing";
        }
        // A carrier's children that neither are nor hold another part of the motion stay with the gun.
        var partNodes = found.SelectMany(f => f).ToList();
        var kept = new HashSet<int>();
        for (var p = 0; p < clip.Parts.Length; p++)
            if (clip.Parts[p].Carrier)
                foreach (var node in found[p])
                    for (var c = 0; c < nodes.Length; c++)
                        if (parent[c] == node && !partNodes.Any(q => Holds(c, q))) kept.Add(c);
        // (What the game and a skin mount on a part: the sight, the game's sight and flashlight mounts, a skin's attachments.)
        var sight = Special(InspectClipPart.Sight);
        bool Mount(int node) => node == sight || nodes[node].Name is "Sight_Align" or "Receiver_Sight" or "Front_Flash" || nodes[node].Name.StartsWith("ForgeSkin ", StringComparison.Ordinal);
        var meshPart = new int[meshes.Length];
        var own = new bool[meshes.Length];
        for (var m = 0; m < meshes.Length; m++)
        {
            (meshPart[m], own[m]) = (-1, true);
            for (var up = meshNode[m]; up >= 0 && !kept.Contains(up); up = parent[up])
            {
                if ((meshPart[m] = Array.FindIndex(found, f => f.Contains(up))) >= 0) break;
                own[m] &= !Mount(up);
            }
        }
        for (var p = 0; p < clip.Parts.Length; p++)
        {
            if (found[p].Count == 0) continue;
            for (var up = parent[found[p][0]]; up >= 0 && bind.Under[p] < 0; up = parent[up])
                bind.Under[p] = Array.FindIndex(found, f => f.Contains(up)) is var q && q != p ? q : -1;
            Vector3 lo = new(float.MaxValue), hi = new(float.MinValue);
            var largest = -1;
            for (var m = 0; m < meshes.Length; m++)
                if (meshPart[m] == p) (lo, hi, largest) = (Vector3.Min(lo, meshes[m].Lo), Vector3.Max(hi, meshes[m].Hi), largest < 0 || Size(meshes[m]) > Size(meshes[largest]) ? m : largest);
            if (lo.X > hi.X && clip.Parts[p].Nodes[0] == InspectClipPart.Magazine)
                for (var m = 0; m < meshes.Length; m++)
                    if (IsRound(meshes[m].Renderer)) (lo, hi, largest) = (Vector3.Min(lo, meshes[m].Lo), Vector3.Max(hi, meshes[m].Hi), largest < 0 || Size(meshes[m]) > Size(meshes[largest]) ? m : largest);
            if (largest >= 0) box[p] = Surface(largest, Vector3.Zero);
            bind.Pivot[p] = clip.Parts[p].NodePivot || lo.X > hi.X ? nodes[found[p][0]].At : (lo + hi) / 2f;
        }
        return new Bound(bind, meshPart, own, [.. copies], missing, box);
    }

    // The parts a hand has hold of at `time`: a part written in that hand, and a part that hand's keys are written on, by the two
    // keys either side.
    static IEnumerable<(bool Right, int Part)> Held(InspectClip clip, float time)
    {
        InspectKey[] Around(InspectKey[] keys)
        {
            if (keys.Length < 2 || time < keys[0].Time || time > keys[^1].Time) return [];
            var i = 0;
            while (i < keys.Length - 2 && time >= keys[i + 1].Time) i++;
            return [keys[i], keys[i + 1]];
        }
        var found = new List<(bool, int)>();
        for (var p = 0; p < clip.Parts.Length; p++)
            foreach (var k in Around(clip.Moves[p]))
                if (k.In is InspectIn.Off or InspectIn.Grip) found.Add((k.In == InspectIn.Grip, p));
        foreach (var right in new[] { true, false })
            foreach (var k in Around(right ? clip.Grip : clip.Off))
                if (k.In == InspectIn.Part) found.Add((right, k.Part));
        return found.Distinct();
    }

    // The motion as the gun of `gunFile` plays it (its "per" entry for that gear).
    static InspectClip ReadClip(string motionFile, string gunFile)
    {
        using var gun = JsonDocument.Parse(File.ReadAllText(gunFile));
        return ReadClip(motionFile).For(gun.RootElement.GetProperty("gear").GetUInt32());
    }

    static string Json(Vector3 v) => FormattableString.Invariant($"[{v.X:R},{v.Y:R},{v.Z:R}]");
    static string Json(Quaternion q) => FormattableString.Invariant($"[{q.X:R},{q.Y:R},{q.Z:R},{q.W:R}]");

    static InspectClip ReadClip(string motionFile)
    {
        try { return InspectClip.Parse(Path.GetFileNameWithoutExtension(motionFile), File.ReadAllText(motionFile)); }
        catch (FormatException e) { throw new BackendException("bad-inspect", e.Message); }
    }

    // The numbers a trace starts from: the game's hold of this gun as a key would write it, and each part's pivot.
    // The fingers of both hands as the game holds a gun (the finger bones read back with it), in a key's own numbers: each joint's
    // share of its range, the sideways turns, the thumb's spread and oppose (ForgeCore ClipFingers.Read over the finger bases of
    // the arm pose file, the inverse of what a key's fingers turn into).
    static void PrintFingers(JsonElement gun, string armsFile)
    {
        if (!gun.TryGetProperty("fingers", out var held) || !held.EnumerateObject().Any()) { Console.WriteLine("fingers  not read back with this gun (Inspect.DevGun of a newer plugin writes them)"); return; }
        using var maskDoc = JsonDocument.Parse(File.ReadAllText(armsFile));
        if (!maskDoc.RootElement.TryGetProperty("fingers", out var fj) || fj.ValueKind != JsonValueKind.Object) { Console.WriteLine("fingers  the arm pose file has no finger bases"); return; }
        var bases = fj.GetProperty("joints").EnumerateArray().ToDictionary(j => j.GetProperty("joint").GetString()!, j => (Bone: j.GetProperty("bone").GetString()!, Base: Q(j.GetProperty("base"))));
        static string N(float v) => v.ToString("0.##", CultureInfo.InvariantCulture);
        foreach (var right in new[] { true, false })
        {
            var first = ForgeVisual.ClipRig.BodyCount + (right ? 15 : 0);
            var turns = new Quaternion[15];
            var missing = false;
            for (var j = 0; j < 15 && !missing; j++)
            {
                var parent = ForgeVisual.ClipRig.Parent[first + j];
                if (!bases.TryGetValue(ForgeVisual.ClipRig.Names[first + j], out var me) || !bases.TryGetValue(ForgeVisual.ClipRig.Names[parent], out var above) || !held.TryGetProperty(me.Bone, out var local)) { missing = true; break; }
                var over = parent >= ForgeVisual.ClipRig.BodyCount ? turns[parent - first] : Quaternion.Identity;
                turns[j] = Quaternion.Normalize(over * above.Base * Q(local) * Quaternion.Inverse(me.Base));
            }
            if (missing) { Console.WriteLine($"fingers  {(right ? "grip" : "off")}: a finger bone or its base is missing"); continue; }
            float[] joints = new float[15], splay = new float[4];
            var outside = ForgeVisual.ClipFingers.Read(right, turns, joints, splay, out var spread, out var oppose);
            string Three(int f) => $"[{N(joints[f * 3])}, {N(joints[f * 3 + 1])}, {N(joints[f * 3 + 2])}]";
            Console.WriteLine($"fingers  {(right ? "grip" : "off ")} \"fingers\": {{ \"thumb\": {Three(0)}, \"index\": {Three(1)}, \"middle\": {Three(2)}, \"ring\": {Three(3)}, \"little\": {Three(4)}, \"spread\": {N(spread)}, \"oppose\": {N(oppose)}, \"splay\": [{string.Join(", ", splay.Select(N))}] }}"
                + (outside > 2f ? FormattableString.Invariant($"   (the game's grip lies up to {outside:0.#} degrees outside what a key can say)") : ""));
        }
    }

    // The same reading as JSON, of any arms' finger bones (`fingersFile`: { "fingers": { "<bone>": [x, y, z, w] against its
    // parent } }, the editing scene's way to take a pose of the game's own clips as a key's fingers): per hand the key's
    // "fingers" object and how far the pose lies outside what a key can say, in degrees.
    public static void PrintFingersJson(string armsFile, string fingersFile)
    {
        using var doc = JsonDocument.Parse(File.ReadAllText(fingersFile));
        using var maskDoc = JsonDocument.Parse(File.ReadAllText(armsFile));
        var held = doc.RootElement.GetProperty("fingers");
        var bases = maskDoc.RootElement.GetProperty("fingers").GetProperty("joints").EnumerateArray().ToDictionary(j => j.GetProperty("joint").GetString()!, j => (Bone: j.GetProperty("bone").GetString()!, Base: Q(j.GetProperty("base"))));
        static string N(float v) => MathF.Round(v, 4).ToString("0.####", CultureInfo.InvariantCulture);
        var hands = new List<string>();
        foreach (var right in new[] { true, false })
        {
            var first = ForgeVisual.ClipRig.BodyCount + (right ? 15 : 0);
            var turns = new Quaternion[15];
            for (var j = 0; j < 15; j++)
            {
                var parent = ForgeVisual.ClipRig.Parent[first + j];
                if (!bases.TryGetValue(ForgeVisual.ClipRig.Names[first + j], out var me) || !bases.TryGetValue(ForgeVisual.ClipRig.Names[parent], out var above) || !held.TryGetProperty(me.Bone, out var local))
                    throw new BackendException("bad-inspect", $"the {(right ? "grip" : "off")} hand: a finger bone or its base is missing ({ForgeVisual.ClipRig.Names[first + j]})");
                var over = parent >= ForgeVisual.ClipRig.BodyCount ? turns[parent - first] : Quaternion.Identity;
                turns[j] = Quaternion.Normalize(over * above.Base * Q(local) * Quaternion.Inverse(me.Base));
            }
            float[] joints = new float[15], splay = new float[4];
            var outside = ForgeVisual.ClipFingers.Read(right, turns, joints, splay, out var spread, out var oppose);
            string Three(int f) => $"[{N(joints[f * 3])},{N(joints[f * 3 + 1])},{N(joints[f * 3 + 2])}]";
            hands.Add($"\"{(right ? "grip" : "off")}\":{{\"fingers\":{{\"thumb\":{Three(0)},\"index\":{Three(1)},\"middle\":{Three(2)},\"ring\":{Three(3)},\"little\":{Three(4)},\"spread\":{N(spread)},\"oppose\":{N(oppose)},\"splay\":[{string.Join(",", splay.Select(N))}]}},\"outside\":{N(outside)}}}");
        }
        Console.WriteLine("{" + string.Join(",", hands) + "}");
    }

    public static void PrintHold(string gunFile, string rigFile, string? motionFile, string? armsFile = null)
    {
        var hold = Hold.Read(rigFile);
        static string N(float v) => v.ToString("0.####", CultureInfo.InvariantCulture);
        static string P(Vector3 v) => $"[{N(v.X)}, {N(v.Y)}, {N(v.Z)}]";
        static string R(Quaternion q) => $"[{N(q.X)}, {N(q.Y)}, {N(q.Z)}, {N(q.W)}]";
        var toGun = Quaternion.Inverse(hold.Gun);
        Console.WriteLine($"gun   {{ \"pos\": {P(hold.GripAt)}, \"rot\": {R(hold.Gun)} }}");
        Console.WriteLine($"grip  {{ \"pos\": {P(hold.GripAt)}, \"rot\": {R(hold.Grip)} }}   in gun: {{ \"in\": \"gun\", \"pos\": [0, 0, 0], \"rot\": {R(Quaternion.Normalize(toGun * hold.Grip))} }}");
        Console.WriteLine($"off   {{ \"pos\": {P(hold.OffAt)}, \"rot\": {R(hold.Off)} }}   in gun: {{ \"in\": \"gun\", \"pos\": {P(Vector3.Transform(hold.OffAt - hold.GripAt, toGun))}, \"rot\": {R(Quaternion.Normalize(toGun * hold.Off))} }}");
        Console.WriteLine($"shoulders  grip {P(hold.GripShoulder)}  off {P(hold.OffShoulder)}");
        using var gunDoc = JsonDocument.Parse(File.ReadAllText(gunFile));
        if (armsFile != null) PrintFingers(gunDoc.RootElement, armsFile);
        if (motionFile == null) return;
        var clip = ReadClip(motionFile, gunFile);
        var bound = BindGun(clip, gunDoc.RootElement, hold.GripIn);
        if (bound.Missing != null) Console.WriteLine($"this gun does not play {clip.Id}: {bound.Missing}");
        for (var p = 0; p < clip.Parts.Length; p++)
        {
            var inView = hold.GunAt + Vector3.Transform(bound.Bind.Pivot[p], hold.Gun);
            Console.WriteLine($"part {clip.Parts[p].Name}: pivot in the gun {P(bound.Bind.Pivot[p])}, in the view {P(inView)}, under {(bound.Bind.Under[p] >= 0 ? clip.Parts[bound.Bind.Under[p]].Name : "the gun")}; the off hand on it now: {{ \"in\": \"{clip.Parts[p].Name}\", \"pos\": {P(Vector3.Transform(hold.OffAt - inView, toGun))}, \"rot\": {R(Quaternion.Normalize(toGun * hold.Off))} }}");
        }
    }

    // Everything of the motion at one time, each as a key of every frame it can be written in would give it: what to write when a
    // hand or a part changes the frame it is written in without moving.
    public static void PrintAt(string motionFile, string gunFile, string rigFile, float time)
    {
        var clip = ReadClip(motionFile, gunFile);
        var hold = Hold.Read(rigFile);
        using var gunDoc = JsonDocument.Parse(File.ReadAllText(gunFile));
        var bound = BindGun(clip, gunDoc.RootElement, hold.GripIn);
        if (bound.Missing != null) throw new BackendException("missing-part", $"this gun does not play {clip.Id}: {bound.Missing}");
        static string N(float v) => v.ToString("0.####", CultureInfo.InvariantCulture);
        static string Key(string? frame, Vector3 at, Quaternion turn) => $"{{ {(frame != null ? $"\"in\": \"{frame}\", " : "")}\"pos\": [{N(at.X)}, {N(at.Y)}, {N(at.Z)}], \"rot\": [{N(turn.X)}, {N(turn.Y)}, {N(turn.Z)}, {N(turn.W)}] }}";
        static string In(string? frame, Vector3 at, Quaternion turn, Vector3 origin, Quaternion axes) => Key(frame, Vector3.Transform(at - origin, Quaternion.Inverse(axes)), Quaternion.Normalize(Quaternion.Inverse(axes) * turn));
        clip.GunAt(time, bound.Bind, hold.GunAt, hold.Gun, out var at, out var turn);
        var pose = new InspectFrame();
        clip.Pose(time, bound.Bind, hold.Live(at, turn), pose);
        var grip = at + Vector3.Transform(bound.Bind.GripIn, turn);
        Console.WriteLine($"{clip.Id} at {N(time)} s on gear {gunDoc.RootElement.GetProperty("gear").GetUInt32()}");
        Console.WriteLine($"gun   {Key(null, grip, turn)}");
        (Vector3 At, Quaternion Turn) Pivot(int p) => (at + Vector3.Transform(Vector3.Transform(bound.Bind.Pivot[p], pose.PartTurn[p]) + pose.PartMove[p], turn), Quaternion.Normalize(turn * pose.PartTurn[p]));
        foreach (var (name, handAt, hand) in new[] { ("grip", pose.GripAt, pose.Grip), ("off", pose.OffAt, pose.Off) })
        {
            Console.WriteLine($"{name,-5} {Key(null, handAt, hand)}");
            Console.WriteLine($"      {In("gun", handAt, hand, grip, turn)}");
            for (var p = 0; p < clip.Parts.Length; p++) Console.WriteLine($"      {In(clip.Parts[p].Name, handAt, hand, Pivot(p).At, Pivot(p).Turn)}");
        }
        for (var p = 0; p < clip.Parts.Length; p++)
        {
            var (pivotAt, pivotTurn) = Pivot(p);
            var (restAt, restTurn) = bound.Bind.Under[p] is var u and >= 0
                ? (at + Vector3.Transform(Vector3.Transform(bound.Bind.Pivot[p], pose.PartTurn[u]) + pose.PartMove[u], turn), Quaternion.Normalize(turn * pose.PartTurn[u])) : (at + Vector3.Transform(bound.Bind.Pivot[p], turn), turn);
            Console.WriteLine($"move.{clip.Parts[p].Name}{(pose.PartShown[p] ? "" : " (hidden)")}  {In(null, pivotAt, pivotTurn, restAt, restTurn)}");
            Console.WriteLine($"      {In("grip", pivotAt, pivotTurn, pose.GripAt, pose.Grip)}");
            Console.WriteLine($"      {In("off", pivotAt, pivotTurn, pose.OffAt, pose.Off)}");
            Console.WriteLine($"      {Key("view", pivotAt, pivotTurn)}");
        }
    }

    // A part a hand plainly carries but whose keys are all written on the gun, marked as held: every key of `part`'s track from the
    // first that moves it off its seat to the last (the span it is out of the gun, from the clip's own keys) is rewritten in that
    // hand's palm frame ("off" or "grip"), at the same place and turn on this gun, so InspectClip.Holds sees the hand holding it.
    // Writes `outFile` and returns how far the rewritten part strays from the written one, at the keys and between them.
    public static string HoldPart(string motionFile, string gunFile, string rigFile, string part, string hand, string outFile)
    {
        if (hand is not ("off" or "grip")) throw new BackendException("bad-inspect", $"a part is held by the \"off\" or the \"grip\" hand, not \"{hand}\"");
        var clip = ReadClip(motionFile, gunFile);
        var hold = Hold.Read(rigFile);
        using var gunDoc = JsonDocument.Parse(File.ReadAllText(gunFile));
        var bound = BindGun(clip, gunDoc.RootElement, hold.GripIn);
        if (bound.Missing != null) throw new BackendException("missing-part", $"this gun does not play {clip.Id}: {bound.Missing}");
        var p = Array.FindIndex(clip.Parts, x => x.Name == part);
        if (p < 0) throw new BackendException("bad-inspect", $"{clip.Id} has no part {part}");
        var root = System.Text.Json.Nodes.JsonNode.Parse(File.ReadAllText(motionFile))!;
        if (root["move"]?[part] is not System.Text.Json.Nodes.JsonArray keys) throw new BackendException("bad-inspect", $"{clip.Id} has no track for {part}");
        static float[]? Floats(System.Text.Json.Nodes.JsonNode? n) => n?.AsArray().Select(x => x!.GetValue<float>()).ToArray();
        static bool Seated(System.Text.Json.Nodes.JsonNode key)
        {
            var (pos, rot) = (Floats(key["pos"]) ?? [0, 0, 0], Floats(key["rot"]) ?? [0, 0, 0, 1]);
            return pos.All(v => MathF.Abs(v) < 1e-4f) && (rot.Length == 4 ? MathF.Abs(MathF.Abs(rot[3]) - 1f) < 1e-6f : rot.All(v => MathF.Abs(v) < 0.01f));
        }
        if (keys.Any(k => (k!["in"]?.GetValue<string>() ?? "gun") != "gun")) throw new BackendException("bad-inspect", $"{part} in {clip.Id} already has keys written off the gun");
        var first = Enumerable.Range(0, keys.Count).FirstOrDefault(i => !Seated(keys[i]!), -1);
        var last = Enumerable.Range(0, keys.Count).LastOrDefault(i => !Seated(keys[i]!), -1);
        if (first < 0) throw new BackendException("bad-inspect", $"{part} in {clip.Id} never leaves its seat");

        // Where the part stands in the gun at `time`, as `motion` plays on this gun, and the hand's palm frame there.
        (Vector3 At, Quaternion Turn, Vector3 Origin, Quaternion Axes) Stand(InspectClip motion, float time)
        {
            motion.GunAt(time, bound.Bind, hold.GunAt, hold.Gun, out var at, out var turn);
            var pose = new InspectFrame();
            motion.Pose(time, bound.Bind, hold.Live(at, turn), pose);
            var toGun = Quaternion.Inverse(turn);
            var (handAt, handTurn) = hand == "off" ? (pose.OffAt, pose.Off) : (pose.GripAt, pose.Grip);
            return (Vector3.Transform(bound.Bind.Pivot[p], pose.PartTurn[p]) + pose.PartMove[p], pose.PartTurn[p],
                Vector3.Transform(handAt - at, toGun), Quaternion.Normalize(toGun * handTurn));
        }
        static System.Text.Json.Nodes.JsonArray Array3(params float[] v) => [.. v.Select(x => (System.Text.Json.Nodes.JsonNode)x)];
        var times = new List<float>();
        for (var i = first; i <= last; i++)
        {
            var key = keys[i]!.AsObject();
            var time = key["t"]!.GetValue<float>();
            var (at, turn, origin, axes) = Stand(clip, time);
            var inHand = Quaternion.Inverse(axes);
            var pos = Vector3.Transform(at - origin, inHand);
            var rot = Quaternion.Normalize(inHand * turn);
            key["in"] = hand;
            key["pos"] = Array3(pos.X, pos.Y, pos.Z);
            key["rot"] = Array3(rot.X, rot.Y, rot.Z, rot.W);
            times.Add(time);
        }
        var text = root.ToJsonString(new JsonSerializerOptions { WriteIndented = true }) + "\n";
        InspectClip held;
        try { held = InspectClip.Parse(clip.Id, text).For(gunDoc.RootElement.GetProperty("gear").GetUInt32()); }
        catch (FormatException e) { throw new BackendException("bad-inspect", $"the rewritten {clip.Id}: {e.Message}"); }
        // (How far the rewritten part strays from the written one: at its keys, and half way between them.)
        var (atKeys, between) = (0f, 0f);
        var fromTurn = 0f;
        for (var i = 0; i < times.Count; i++)
            foreach (var (time, mid) in new[] { (times[i], false), (i + 1 < times.Count ? (times[i] + times[i + 1]) / 2f : times[i], true) })
            {
                var (a, ta, _, _) = Stand(clip, time);
                var (b, tb, _, _) = Stand(held, time);
                var d = Vector3.Distance(a, b);
                if (mid) between = MathF.Max(between, d); else atKeys = MathF.Max(atKeys, d);
                fromTurn = MathF.Max(fromTurn, 2f * MathF.Acos(MathF.Min(1f, MathF.Abs(Quaternion.Dot(ta, tb)))) * 180f / MathF.PI);
            }
        AtomicFile.WriteText(Path.GetFullPath(outFile), text);
        return FormattableString.Invariant($"{clip.Id}: {part} held by the {hand} hand over keys {first}..{last} ({keys[first]!["t"]} s to {keys[last]!["t"]} s, {times.Count} keys); strays {atKeys * 1000f:0.###} mm at the keys, {between * 1000f:0.###} mm between them, {fromTurn:0.###} degrees; written to {outFile}");
    }

    // `asWritten`: the file's own keys, without the gun's "per" entry (the editing scene reads and writes those keys).
    // A measured fingertip outside 0 to 1 mm of the part its hand holds (negative: inside it), or the hand inside it anywhere ("hand"),
    // over consecutive rows of one hand.
    public sealed record ContactSpan(string Hand, string Finger, int FirstRow, int LastRow, float From, float To, float NearestMm, float FarthestMm);

    // The clip's summary of `fit` (each measured hand by row: its five fingertips' distances, then the whole hand's deepest): per hand
    // and finger, every run of rows whose tip lies outside 0 to 1 mm, and every run the hand lies inside the part, in row order.
    public static List<ContactSpan> ContactSpans(IReadOnlyList<(int Row, float Time, bool Right, float[] Tip)> fit)
    {
        string[] fingers = ["thumb", "index", "middle", "ring", "little", "hand"];
        var spans = new List<ContactSpan>();
        foreach (var right in new[] { true, false })
            for (var f = 0; f < fingers.Length; f++)
            {
                ContactSpan? open = null;
                foreach (var (row, time, hand, tip) in fit)
                {
                    if (hand != right) continue;
                    var d = tip[f] * 1000f;
                    if (float.IsNaN(d) || (f < 5 ? d is >= 0f and <= 1f : d >= 0f)) { if (open != null) spans.Add(open); open = null; continue; }
                    open = open != null && open.LastRow == row - 1
                        ? open with { LastRow = row, To = time, NearestMm = MathF.Min(open.NearestMm, d), FarthestMm = MathF.Max(open.FarthestMm, d) }
                        : Flush(open, new ContactSpan(right ? "grip" : "off", fingers[f], row, row, time, time, d, d));
                }
                if (open != null) spans.Add(open);
                ContactSpan Flush(ContactSpan? done, ContactSpan next) { if (done != null) spans.Add(done); return next; }
            }
        return spans;
    }

    // The game's own hands as the offline render skins them (arms-mesh.json beside the arms pose file, read off the game's files): per
    // side, each vertex of the meshes bound to that hand's finger ends that lies half or more on the hand and finger bones, as its bones
    // with their weights and the vertex in each bone's space (its bindpose, the drawn frame's where the pose file has one); and of those,
    // the palm's (half or more on the hand bone) and each finger's last segment's (on its bones 3 and 4).
    sealed record HandMesh((Bone Bone, float Weight, Vector3 Local)[][] Vertices, int[] Palm, int[][] Fingers);

    static Dictionary<bool, HandMesh> ReadHands(string armsFile, JsonElement mask, Dictionary<string, Bone> bones, List<string> skipped)
    {
        var hands = new Dictionary<bool, HandMesh>();
        var file = Path.Combine(Path.GetDirectoryName(Path.GetFullPath(armsFile))!, "arms-mesh.json");
        if (!File.Exists(file)) { skipped.Add($"no {file} beside the arm pose file: no hand's contact is measured"); return hands; }
        using var doc = JsonDocument.Parse(File.ReadAllText(file));
        var meshes = doc.RootElement.GetProperty("meshes").EnumerateArray().ToDictionary(m => m.GetProperty("mesh").GetString()!);
        string[] fingers = ["Thumb", "Index", "Middle", "Ring", "Pinky"];
        foreach (var (side, right) in new[] { ("Right", true), ("Left", false) })
        {
            var (vertices, palm, ends) = (new List<(Bone, float, Vector3)[]>(), new List<int>(), fingers.Select(_ => new List<int>()).ToArray());
            var unbound = 0;
            foreach (var arm in mask.GetProperty("arms").EnumerateArray())
            {
                var named = arm.GetProperty("bones").EnumerateArray().ToArray();
                string? Name(int i) => named[i].ValueKind == JsonValueKind.Null ? null : named[i].GetProperty("name").GetString();
                if (!Enumerable.Range(0, named.Length).Any(i => Name(i) == side + "Index4") || !meshes.TryGetValue(arm.GetProperty("mesh").GetString()!, out var mesh)) continue;
                var binds = mesh.GetProperty("bindposes").EnumerateArray().Select((b, i) => Rows(named[i].ValueKind != JsonValueKind.Null && named[i].TryGetProperty("bindpose", out var own) ? own : b)).ToArray();
                var (at, index, weight) = (mesh.GetProperty("vertices").EnumerateArray().ToArray(), mesh.GetProperty("boneIndices").EnumerateArray().ToArray(), mesh.GetProperty("boneWeights").EnumerateArray().ToArray());
                for (var v = 0; v < at.Length; v++)
                {
                    var p = V(at[v]);
                    var on = index[v].EnumerateArray().Zip(weight[v].EnumerateArray(), (i, w) => (Bone: i.GetInt32(), Weight: w.GetSingle())).Where(x => x.Weight > 0f).ToArray();
                    float Share(Func<string, bool> test) => on.Where(x => Name(x.Bone) is { } n && test(n)).Sum(x => x.Weight);
                    if (Share(n => n.StartsWith(side, StringComparison.Ordinal) && !n.Contains("Attachment") && (n == side + "Hand" || fingers.Any(f => n.Contains(f)))) < 0.5f) continue;
                    if (on.Any(x => Name(x.Bone) is not { } n || !bones.ContainsKey(n))) { unbound++; continue; }
                    if (Share(n => n == side + "Hand") >= 0.5f) palm.Add(vertices.Count);
                    for (var f = 0; f < fingers.Length; f++)
                        if (Share(n => n == side + fingers[f] + "3" || n == side + fingers[f] + "4") >= 0.5f) ends[f].Add(vertices.Count);
                    vertices.Add([.. on.Select(x =>
                    {
                        var m = binds[x.Bone];
                        return (bones[Name(x.Bone)!], x.Weight, new Vector3(m[0] * p.X + m[1] * p.Y + m[2] * p.Z + m[3], m[4] * p.X + m[5] * p.Y + m[6] * p.Z + m[7], m[8] * p.X + m[9] * p.Y + m[10] * p.Z + m[11]));
                    })]);
                }
            }
            if (unbound > 0) skipped.Add($"{unbound} vertices of the {side.ToLowerInvariant()} hand are bound to a bone the arm pose file does not have; they are not measured");
            if (vertices.Count > 0) hands[right] = new HandMesh([.. vertices], [.. palm], [.. ends.Select(e => e.ToArray())]);
            else skipped.Add($"{file} has no mesh of the {side.ToLowerInvariant()} hand: its contact is not measured");
        }
        return hands;
    }

    public static void Run(string motionFile, string gunFile, string rigFile, string armsFile, string outFile, float[] times, bool asWritten = false)
        => Run(motionFile, gunFile, rigFile, armsFile, outFile, times, asWritten, null);

    // An offline walk/turn replay can supply the holder's final gun and grips before the same hand and arm sampling.
    public static void Run(string motionFile, string gunFile, string rigFile, string armsFile, string outFile, float[] times, bool asWritten,
        Func<float, Hold, InspectBind, InspectLive>? holderSample, InspectReplaySample[]? samples = null, string? auditFile = null, bool frames = false)
    {
        var clip = asWritten ? ReadClip(motionFile) : ReadClip(motionFile, gunFile);
        using var gunDoc = JsonDocument.Parse(File.ReadAllText(gunFile));
        using var maskDoc = JsonDocument.Parse(File.ReadAllText(armsFile));
        var (gun, mask) = (gunDoc.RootElement, maskDoc.RootElement);
        var hold = Hold.Read(rigFile);
        var itemTanHalf = clip.TanHalf;
        using var rig = JsonDocument.Parse(File.ReadAllText(rigFile));
        if (rig.RootElement.GetProperty("rig").TryGetProperty("tanHalf", out var viewTanHalf) && viewTanHalf.GetSingle() > 0f)
            itemTanHalf = viewTanHalf.GetSingle();
        else if (auditFile != null)
            throw new BackendException("bad-inspect", "inspect audit requires a measured native item-camera view");
        if (samples != null && samples.Length != times.Length) throw new BackendException("bad-inspect", "holder samples and times differ in length");
        var bound = BindGun(clip, gun, hold.GripIn);
        if (samples is { Length: > 0 } && samples[0].Binding is { } binding)
        {
            if (binding.Pivot.Length != clip.Parts.Length || binding.Under.Length != clip.Parts.Length)
                throw new BackendException("bad-inspect", "recorded part binding does not match the clip");
            bound = bound with { Bind = binding };
        }
        if (bound.Missing != null) throw new BackendException("missing-part", $"gear {gun.GetProperty("gear").GetUInt32()} does not play {clip.Id}: {bound.Missing}");
        if (clip.Loop(bound.Bind) is { } loop) throw new BackendException("bad-inspect", $"inspect motion {clip.Id}: {loop}");
        var audit = auditFile != null ? new InspectAudit(clip, bound.Bind) : null;

        var skipped = new List<string>();
        // The bones as the game drew them, each against its parent, and in the view.
        var view = Rows(mask.GetProperty("view"));
        var bones = new Dictionary<string, Bone>();
        foreach (var arm in mask.GetProperty("arms").EnumerateArray())
            foreach (var b in arm.GetProperty("bones").EnumerateArray())
            {
                if (b.ValueKind == JsonValueKind.Null || bones.ContainsKey(b.GetProperty("name").GetString()!)) continue;
                var (at, turn, scale) = ToView(view, Rows(b.GetProperty("toWorld")));
                bones[b.GetProperty("name").GetString()!] = new Bone { Name = b.GetProperty("name").GetString()!, Parent = b.GetProperty("parent").GetString()!, At = V(b.GetProperty("at")), Turn = Q(b.GetProperty("turn")), Scale = V(b.GetProperty("scale")), ViewAt = at, ViewTurn = turn, ViewScale = scale };
            }
        // The fingers as the game holds this gun (read back with it); a read back without them keeps the drawn frame's, another gun's grip.
        if (gun.TryGetProperty("fingers", out var held) && held.EnumerateObject().Any())
        {
            foreach (var f in held.EnumerateObject()) if (bones.TryGetValue(f.Name, out var bone)) bone.Turn = Q(f.Value);
        }
        else skipped.Add("this gun was read back without its finger bones: where the motion leaves the fingers alone they are the arm pose file's (another gun's grip)");
        foreach (var b in bones.Values) b.Root = !bones.ContainsKey(b.Parent);
        var hands = ReadHands(armsFile, mask, bones, skipped);
        // Parents before children.
        var order = new List<Bone>();
        void Visit(Bone b) { if (order.Contains(b)) return; if (!b.Root) Visit(bones[b.Parent]); order.Add(b); }
        foreach (var b in bones.Values) Visit(b);
        var drawn = bones.ToDictionary(p => p.Key, p => (p.Value.ViewAt, p.Value.ViewTurn, p.Value.ViewScale));
        var driven = new Dictionary<string, (Vector3 At, Quaternion Turn)>();
        // (Each upper arm starts at this gun's shoulder: the game holds every kind of gun with the shoulders elsewhere.)
        var shoulders = new Dictionary<string, Vector3> { ["RightUpperArm"] = hold.GripShoulder, ["LeftUpperArm"] = hold.OffShoulder };
        // The arms' root (Spine3, the shoulders under it) goes with the shoulders: the drawn frame's, turned the shortest way that lays
        // the line between its upper-arm heads on this row's and moved onto their middle (measured against captures: the game holds
        // a gun with the body 10 cm and 10 degrees from the drawn frame, and this carry leaves 0.3 degrees; the upper-arm roll bones
        // read the shoulders' axes).
        (Vector3 Right, Vector3 Left)? heads = bones.ContainsKey("RightUpperArm") && bones.ContainsKey("LeftUpperArm") ? (drawn["RightUpperArm"].ViewAt, drawn["LeftUpperArm"].ViewAt) : null;
        var (body, bodyFrom, bodyTo) = (Quaternion.Identity, Vector3.Zero, Vector3.Zero);
        void Place(Bone b)
        {
            if (b.Root)
            {
                (b.ViewAt, b.ViewTurn, b.ViewScale) = drawn[b.Name];
                (b.ViewAt, b.ViewTurn) = (bodyTo + Vector3.Transform(b.ViewAt - bodyFrom, body), Quaternion.Normalize(body * b.ViewTurn));
                return;
            }
            var p = bones[b.Parent];
            b.ViewAt = shoulders.TryGetValue(b.Name, out var shoulder) ? shoulder : p.ViewAt + Vector3.Transform(p.ViewScale * b.At, p.ViewTurn);
            b.ViewScale = p.ViewScale * b.Scale;
            if (driven.TryGetValue(b.Name, out var posed)) (b.ViewAt, b.ViewTurn) = posed;
        }
        void Under(Bone b) { if (!b.Root && !driven.ContainsKey(b.Name)) b.ViewTurn = Quaternion.Normalize(bones[b.Parent].ViewTurn * b.Turn); }
        void SetTurn(Bone b, Quaternion world) { b.ViewTurn = world; b.Turn = Quaternion.Normalize(Quaternion.Inverse(bones[b.Parent].ViewTurn) * world); }

        // Each arm: its IK bones' own turns against their looks, off the drawn frame (its elbow lies where the game bent the arm).
        var arms = new[] { (Side: "Right", Right: true), (Side: "Left", Right: false) }
            .Where(a => bones.ContainsKey(a.Side + "UpperArm") && bones.ContainsKey(a.Side + "LowerArm") && bones.ContainsKey(a.Side + "Hand"))
            .Select(a =>
            {
                var (upper, fore, hand) = (bones[a.Side + "UpperArm"], bones[a.Side + "LowerArm"], bones[a.Side + "Hand"]);
                return (a.Side, a.Right, Upper: upper, Fore: fore, Hand: hand,
                    Rig: InspectArm.Bind(upper.ViewAt, fore.ViewAt, hand.ViewAt, upper.ViewTurn, fore.ViewTurn));
            }).ToList();
        var targets = new List<Target>();
        if (mask.TryGetProperty("rolls", out var rolls))
            foreach (var r in rolls.EnumerateArray())
            {
                if (!r.TryGetProperty("target", out var t) || !t.GetProperty("enabled").GetBoolean()) continue;
                string S(string name) => t.GetProperty(name).GetString()!;
                // (The game keeps each blend as a byte: TargetTransformSettings.)
                float Blend(string name) => (byte)(t.GetProperty(name).GetSingle() * 255f) / 255f;
                var target = new Target(r.GetProperty("bone").GetString()!, S("upA"), t.GetProperty("upAxisA").GetInt32(), S("upB"), t.GetProperty("upAxisB").GetInt32(), Blend("upBlend"), S("lookA"), S("lookB"), Blend("lookBlend"));
                if (new[] { target.Bone, target.UpA, target.LookA }.All(bones.ContainsKey) && (target.UpB == "" || bones.ContainsKey(target.UpB)) && (target.LookB == "" || bones.ContainsKey(target.LookB))) targets.Add(target);
                else skipped.Add($"{target.Bone}'s TargetTransform names a bone the arms do not have; it keeps the drawn frame's turn");
            }
        // The finger turns' bone bases by canonical joint, and the drawn fingers (the game's own grip where the motion shows less).
        var bases = new Dictionary<string, (string Bone, Quaternion Base)>();
        if (mask.TryGetProperty("fingers", out var fj) && fj.ValueKind == JsonValueKind.Object)
            foreach (var j in fj.GetProperty("joints").EnumerateArray()) bases[j.GetProperty("joint").GetString()!] = (j.GetProperty("bone").GetString()!, Q(j.GetProperty("base")));
        // Each arm's FinalIK bone bases (Inspect.DevMask's "ik", constant for the arms) and the forearm's bend normal in the upper arm's
        // axes, which FinalIK reads off the forearm as the gun's own hold animation leaves it: it differs per gun (a hammer's off arm
        // 56 degrees from the sniper's the arm pose file was drawn with), so this gun's read back gives its own (rig.gripArm/offArm
        // .foreNormalInUpper, inspect_compare.py --store-gun-ik) and the arm pose file's is only the fallback. A capture's samples carry
        // it per frame. Without the bases the arm is calibrated off the drawn frame, which turns the forearm and its roll bones by tens
        // of degrees; with another gun's normal the forearm and its roll bones are turned by as much.
        var ik = new Dictionary<bool, (InspectArm.Rig Rig, Vector3 ForeNormal)>();
        var gunRig = gun.TryGetProperty("rig", out var gr) ? gr : default;
        foreach (var arm in arms)
            if (mask.TryGetProperty("ik", out var ikJson) && ikJson.TryGetProperty(arm.Right ? "grip" : "off", out var limb) && limb.ValueKind == JsonValueKind.Object)
            {
                var foreNormal = V(limb.GetProperty("foreNormalInUpper"));
                if (gunRig.ValueKind == JsonValueKind.Object && gunRig.TryGetProperty(arm.Right ? "gripArm" : "offArm", out var ownArm)
                    && ownArm.TryGetProperty("foreNormalInUpper", out var ownNormal))
                    foreNormal = V(ownNormal);
                else if (samples == null)
                    skipped.Add($"this gun's read back has no forearm bend normal of the {(arm.Right ? "grip" : "off")} arm (inspect_compare.py --store-gun-ik stores it from a take): the arm pose file's is used, and the forearm twist may be another gun's");
                ik[arm.Right] = (arm.Rig with { UpperBasis = Q(limb.GetProperty("upperBasis")), ForeBasis = Q(limb.GetProperty("foreBasis")) }, foreNormal);
            }
            else if (samples == null)
                skipped.Add($"the arm pose file has no FinalIK bases of the {(arm.Right ? "grip" : "off")} arm (Inspect.DevMask writes them, inspect_compare.py --store-arm-ik copies them from a capture): that arm is calibrated off the drawn frame and its forearm twist is not the game's");
        // The game aims each roll bone on the frame before's pose (its TargetTransforms run before the arms' IK; up to 22 degrees on a
        // forearm at 60 fps). Where the rows are consecutive frames (a capture's, or `frames`: a sequence played at a fixed rate), a
        // roll bone keeps the turn against its parent aimed on the row before; other rows are aimed on their own pose.
        var aimed = samples != null || frames ? new Dictionary<string, Quaternion>() : null;
        var own = bones.ToDictionary(p => p.Key, p => p.Value.Turn);
        if (targets.Count == 0) skipped.Add("no roll bone's TargetTransform read back: the roll bones keep the drawn frame's turn");
        if (bases.Count == 0) skipped.Add("no finger bases read back: the fingers keep the drawn frame's turns");

        var meshes = gun.GetProperty("meshes").GetArrayLength();
        var pose = new InspectFrame();
        var output = new StringBuilder();
        Span<float> shares = stackalloc float[5], shape = stackalloc float[InspectClip.FingerValues];
        var turns = new Quaternion[ForgeVisual.ClipRig.Count];
        var fingerClips = new[] { clip.Shapes(false) ? InspectPlayback.FingerClip(clip, false) : null,
            clip.Shapes(true) ? InspectPlayback.FingerClip(clip, true) : null };
        var baseline = samples is { Length: > 0 } ? samples[0].Stock ?? samples[0].Before : hold.Live(hold.GunAt, hold.Gun);
        var steady = samples is { Length: > 0 } ? samples[0].Before : baseline;
        var idleAtStart = new InspectIdleHand(baseline.OffAt - baseline.OffShoulder, baseline.Off, baseline.OffElbow - baseline.OffShoulder);
        static bool MeleeKind(string? kind) => kind is "melee" or "knife" or "bat" or "hammer" or "spear";
        var melee = (samples is { Length: > 0 } && samples[0].FrozenMelee) ||
            (gun.TryGetProperty("kind", out var kind) && MeleeKind(kind.GetString())) || clip.Kinds.Any(MeleeKind);
        // (Each measured hand's fingertips by row, for the clip's summary of where they lie outside 0 to 1 mm.)
        var fit = new List<(int Row, float Time, bool Right, float[] Tip)>();
        for (var rowIndex = 0; rowIndex < times.Length; rowIndex++)
        {
            var rowTime = times[rowIndex];
            var sample = samples?[rowIndex];
            var time = sample?.ClipTime ?? rowTime;
            var weight = sample?.Weight ?? (sample?.InterruptedFor is { } elapsed ? clip.InterruptWeight(elapsed) : 1f);
            var before = sample?.Before ?? baseline;
            var nativeTanHalf = sample?.NativeTanHalf ?? itemTanHalf;
            var placementView = InspectPlayback.View(clip, time, weight, nativeTanHalf);
            var live = sample?.After ?? holderSample?.Invoke(time, hold, bound.Bind) ?? Natural();
            InspectLive Natural()
            {
                var native = (before.GunAt, before.Gun);
                var drawnGun = sample?.Switch is { } sw ? InspectPlayback.SwitchReturn(native, sw.Offset, sw.Turn, weight)
                    : InspectPlayback.Gun(clip, time, bound.Bind, (steady.GunAt, steady.Gun), native, sample?.Movement ?? 0f, weight);
                var next = before;
                (next.GunAt, next.Gun) = drawnGun;
                // (The game puts both hands' IK targets on the grips of the gun as posed, driven or not: recorded takes keep
                // them on the gun to 0.1 mm while it moves half a metre.)
                InspectClip.CarryHands(before, ref next, 1f);
                return next;
            }
            foreach (var arm in arms)
            {
                if (arm.Right && live.GripLengths == Vector2.Zero) live.GripLengths = arm.Rig.Lengths;
                if (!arm.Right && live.OffLengths == Vector2.Zero) live.OffLengths = arm.Rig.Lengths;
            }
            var captured = sample?.RecordedBones;
            var previousNative = sample?.ReplayNativeTargets == true;
            Vector3 CapturedAt(string name, Vector3 fallback) => captured != null && captured.TryGetValue(name, out var joint) ? joint.At : fallback;
            shoulders["RightUpperArm"] = CapturedAt("RightUpperArm", live.GripShoulder);
            shoulders["LeftUpperArm"] = CapturedAt("LeftUpperArm", live.OffShoulder);
            if (heads is { } head)
            {
                var (right, left) = (shoulders["RightUpperArm"], shoulders["LeftUpperArm"]);
                (body, bodyFrom, bodyTo) = (ForgeVisual.BodyMath.FromTo(head.Left - head.Right, left - right), (head.Left + head.Right) / 2f, (left + right) / 2f);
            }
            if (!previousNative && sample?.Applied is { } applied)
                (live.GripShoulder, live.OffShoulder) = (applied.GripShoulder, applied.OffShoulder);
            var (at, turn) = (live.GunAt, live.Gun);
            var authored = InspectPlayback.AuthoredHands(clip, time, weight, baseline, live, before.Gun, sample?.FrozenMelee ?? false);
            if (sample?.Switch != null) (time, weight, placementView) = (0f, 0f, (nativeTanHalf, Vector3.Zero));
            var native = live;
            var idleOff = !previousNative && !clip.Drives(false) && melee
                ? sample?.IdleOff ?? idleAtStart : (InspectIdleHand?)null;
            if (idleOff is { } idle)
            {
                idle.Apply(ref native);
                (authored.OffAt, authored.Off, authored.OffElbow) = (native.OffAt, native.Off, native.OffElbow);
            }
            clip.Pose(time, bound.Bind, authored, pose, weight, native);
            audit?.Sample(time, before, pose, nativeTanHalf);
            var placement = placementView.Placement;
            Vector3 Rendered(Vector3 v) => placement == Vector3.Zero ? v : v + placement;
            var items = new string[meshes];
            for (var i = 0; i < meshes; i++)
            {
                var (r, t) = bound.MeshPart[i] is var p and >= 0 ? (pose.PartTurn[p], pose.PartMove[p]) : (Quaternion.Identity, Vector3.Zero);
                // item into the view, then the part's move in the item's space: at + turn * (r * x + t)
                items[i] = Matrix(Rendered(at + Vector3.Transform(t, turn)), Quaternion.Normalize(turn * r), Vector3.One);
            }
            // The arms: everything at the drawn frame's turns against its parent, then the IK, the hands, the roll bones and the fingers.
            driven.Clear();
            foreach (var b in order) { b.Turn = own[b.Name]; Place(b); Under(b); }
            foreach (var arm in arms)
            {
                if (!clip.Drives(arm.Right) && (arm.Right || idleOff == null) && captured != null && captured.ContainsKey(arm.Hand.Name))
                {
                    foreach (var b in order)
                        if (b.Name.StartsWith(arm.Side, StringComparison.Ordinal) && captured.TryGetValue(b.Name, out var read))
                            driven[b.Name] = (read.At, Quaternion.Normalize(read.Rot));
                    continue;
                }
                var (target, palm, goal) = arm.Right ? (pose.GripAt, pose.Grip, pose.GripElbow) : (pose.OffAt, pose.Off, pose.OffElbow);
                var shoulder = arm.Upper.ViewAt;
                var beyond = arm.Right ? pose.GripBeyond : pose.OffBeyond;
                var lengths = arm.Right ? live.GripLengths : live.OffLengths;
                if (previousNative)
                {
                    (target, palm, goal) = arm.Right ? (live.GripAt, live.Grip, live.GripElbow) : (live.OffAt, live.Off, live.OffElbow);
                    // Old captures have no native bend modifier input; use the observed elbow as the plane guide.
                    goal = CapturedAt(arm.Fore.Name, goal);
                }
                target = InspectArm.Reach(shoulder, target, goal, lengths, out _);
                if (beyond > 0.0001f)
                    skipped.Add(FormattableString.Invariant($"at {rowTime:0.###} s the {(arm.Right ? "grip" : "off")} hand's wrist is written {beyond * 100f:0.###} cm beyond the arm's reach"));
                var known = ik.TryGetValue(arm.Right, out var game);
                var calibration = (arm.Right ? sample?.GripRig : sample?.OffRig) ?? (known ? game.Rig : arm.Rig);
                var foreNormal = (arm.Right ? sample?.GripForeNormalInUpper : sample?.OffForeNormalInUpper) ?? (known ? game.ForeNormal
                    : Vector3.Transform(Vector3.UnitY, Quaternion.Inverse(arm.Upper.ViewTurn) * arm.Fore.ViewTurn * Quaternion.Inverse(calibration.ForeBasis)));
                var result = InspectArm.Solve(calibration with { Lengths = lengths }, shoulder, target, palm, goal, arm.Right, foreNormal);
                // The legacy take lacks the per-frame native bend/roll inputs while its twist is already observed.
                Quaternion BoneTurn(string name, Quaternion prediction) =>
                    previousNative && captured != null && captured.TryGetValue(name, out var read) ? Quaternion.Normalize(read.Rot) : prediction;
                driven[arm.Upper.Name] = (shoulder, BoneTurn(arm.Upper.Name, result.Upper));
                driven[arm.Fore.Name] = (result.Elbow, BoneTurn(arm.Fore.Name, result.Fore));
                driven[arm.Hand.Name] = (target, result.Wrist);
            }
            foreach (var b in order) { Place(b); Under(b); }
            // The roll bones, each by its TargetTransform on the arms as now posed.
            foreach (var target in targets)
                if (aimed != null && aimed.TryGetValue(target.Bone, out var local)) bones[target.Bone].Turn = local;
                else Aim(target);
            foreach (var b in order) { Place(b); Under(b); }
            // The fingers: each joint's turn against its parent (ForgeCore JointPlayer: the parent's clip turn undone, this joint's laid
            // on), as far as the motion shows that hand's fingers.
            if (bases.Count > 0)
                foreach (var right in new[] { false, true })
                {
                    if ((right ? sample?.GripFingersApplied : sample?.OffFingersApplied) == false) continue;
                    if (!clip.Drives(right) && captured != null) continue;
                    if (fingerClips[right ? 1 : 0] is not { } fingerClip) continue;
                    clip.Fingers(right, time, shape, shares);
                    fingerClip.Evaluate(time, false, turns, out _);
                    for (var j = 0; j < 15; j++)
                    {
                        var joint = ForgeVisual.ClipRig.BodyCount + (right ? 15 : 0) + j;
                        var parent = ForgeVisual.ClipRig.Parent[joint];
                        if (!bases.TryGetValue(ForgeVisual.ClipRig.Names[joint], out var me) || !bases.TryGetValue(ForgeVisual.ClipRig.Names[parent], out var above) || !bones.TryGetValue(me.Bone, out var bone)) continue;
                        bone.Turn = InspectPlayback.Finger(own[bone.Name], turns[joint], turns[parent], me.Base, above.Base, shares[j / 3] * weight);
                    }
                }
            foreach (var b in order) { Place(b); Under(b); }
            // How far the skin of a hand that wholly holds a shown part lies off its mesh (an authoring and review measure; nothing is moved):
            // the game's own hand mesh skinned by the bones as posed, per finger the nearest vertex of its last segment, then the palm's
            // nearest and the whole hand's deepest.
            var contact = new List<string>();
            foreach (var right in new[] { true, false })
                if (Contact(right) is { } measured) contact.Add(measured);
            string? Contact(bool right)
            {
                var (part, share) = (-1, 0f);
                for (var p = 0; p < clip.Parts.Length; p++)
                    if (clip.Holds(p, pose, right) is var s && s > share && bound.Surface[p] != null) (part, share) = (p, s);
                if (part < 0 || share < 1f || !pose.PartShown[part] || !hands.TryGetValue(right, out var hand)) return null; // (only a part shown and wholly in this hand)
                var surface = bound.Surface[part]!.Value.Moved(pose.PartTurn[part], pose.PartMove[part], at, turn);
                var off = new float[hand.Vertices.Length];
                for (var v = 0; v < off.Length; v++)
                {
                    var skinned = Vector3.Zero;
                    foreach (var (bone, w, local) in hand.Vertices[v]) skinned += w * (bone.ViewAt + Vector3.Transform(bone.ViewScale * local, bone.ViewTurn));
                    off[v] = surface.Distance(skinned);
                }
                float Min(int[] group) => group.Length == 0 ? float.NaN : group.Min(v => off[v]);
                // (A round is pinched by the thumb and index finger; anything else lies in the whole hand.)
                var fingers = hand.Fingers.Select((group, f) => f < (clip.Parts[part].IsRound ? 2 : 5) ? Min(group) : float.NaN).ToArray();
                var (palm, whole) = (Min(hand.Palm), off.Min());
                fit.Add((rowIndex, rowTime, right, [.. fingers, whole]));
                string D(float v) => float.IsNaN(v) ? "null" : v.ToString("R", CultureInfo.InvariantCulture);
                return $"{{\"hand\":\"{(right ? "grip" : "off")}\",\"part\":\"{clip.Parts[part].Name}\",\"share\":{D(share)},"
                    + $"\"fingers\":[{string.Join(",", fingers.Select(D))}],\"palm\":{D(palm)},\"deepest\":{D(whole)}}}";
            }
            var copied = bound.Copies.Select(c =>
                // item into the view, then the part's move of the copy at rest (the mesh shifted to the pivot): at + turn * (r * (x + shift) + t)
                FormattableString.Invariant($"{{\"mesh\":{c.Mesh},\"shown\":{(pose.PartShown[c.Part] ? "true" : "false")},\"matrix\":{Matrix(Rendered(at + Vector3.Transform(Vector3.Transform(c.Shift, pose.PartTurn[c.Part]) + pose.PartMove[c.Part], turn)), Quaternion.Normalize(turn * pose.PartTurn[c.Part]), Vector3.One)}}}"));
            // What each hand holds now (for the contact report), and how each wrist is bent (degrees: the hand against the forearm,
            // and that bend's parts toward the palm and toward the thumb).
            var holds = Held(clip, time).Select(h => FormattableString.Invariant($"{{\"hand\":\"{(h.Right ? "grip" : "off")}\",\"part\":\"{clip.Parts[h.Part].Name}\",\"meshes\":[{string.Join(",", Enumerable.Range(0, meshes).Where(i => bound.MeshPart[i] == h.Part && bound.Own[i]))}],\"copies\":[{string.Join(",", Enumerable.Range(0, bound.Copies.Length).Where(i => bound.Copies[i].Part == h.Part))}]}}"));
            var wrists = arms.Where(arm => new[] { "Middle1", "Index1", "Pinky1" }.All(n => bones.ContainsKey(arm.Side + n))).Select(arm =>
            {
                // (The hand's axes off its own bones: ahead to the middle knuckle, across from the little finger's knuckle to the
                // index finger's, the palm's face square to both.)
                var along = Vector3.Normalize(arm.Hand.ViewAt - arm.Fore.ViewAt);
                var ahead = Vector3.Normalize(bones[arm.Side + "Middle1"].ViewAt - arm.Hand.ViewAt);
                var across = bones[arm.Side + "Index1"].ViewAt - bones[arm.Side + "Pinky1"].ViewAt;
                var thumb = Vector3.Normalize(across - ahead * Vector3.Dot(across, ahead));
                var face = Vector3.Cross(ahead, thumb) * (arm.Right ? 1f : -1f);
                float Deg(float part) => MathF.Asin(Math.Clamp(part, -1f, 1f)) * 180f / MathF.PI;
                var bent = MathF.Acos(Math.Clamp(Vector3.Dot(along, ahead), -1f, 1f)) * 180f / MathF.PI;
                return FormattableString.Invariant($"\"{(arm.Right ? "grip" : "off")}\":[{bent:0.#},{Deg(-Vector3.Dot(along, face)):0.#},{Deg(-Vector3.Dot(along, thumb)):0.#}]");
            });
            // Where everything a key writes stands, in the view the motion started in (the editing scene's controls): the gun's
            // grip point and turn, both hands' wrists and palm frames with their elbow goals, each part's pivot and turn, the
            // head; and what does not change: the hold's hands on the gun (from the grip point, in the gun's axes) and the pivots.
            clip.HeadAt(time, weight, out var eye, out var look);
            string At(Vector3 v) => Json(eye + Vector3.Transform(Rendered(v), look));
            string Rot(Quaternion q) => Json(Quaternion.Normalize(look * q));
            string Limb(Vector3 hand, Quaternion palm, Vector3 elbow) => $"{{\"at\":{At(hand)},\"rot\":{Rot(palm)},\"elbow\":{At(elbow)}}}";
            var stand = hold.Live(hold.GunAt, hold.Gun);
            string OnGun(Vector3 hand, Quaternion palm) => $"{{\"at\":{Json(Vector3.Transform(hand - hold.GripAt, Quaternion.Inverse(hold.Gun)))},\"rot\":{Json(Quaternion.Normalize(Quaternion.Inverse(hold.Gun) * palm))}}}";
            var ctl = $"{{\"gun\":{{\"at\":{At(at + Vector3.Transform(bound.Bind.GripIn, turn))},\"rot\":{Rot(turn)}}},\"grip\":{Limb(pose.GripAt, pose.Grip, pose.GripElbow)},\"off\":{Limb(pose.OffAt, pose.Off, pose.OffElbow)},"
                + $"\"head\":{{\"at\":{Json(eye)},\"rot\":{Json(look)}}},\"parts\":[{string.Join(",", clip.Parts.Select((_, p) => $"{{\"at\":{At(at + Vector3.Transform(Vector3.Transform(bound.Bind.Pivot[p], pose.PartTurn[p]) + pose.PartMove[p], turn))},\"rot\":{Rot(Quaternion.Normalize(turn * pose.PartTurn[p]))}}}"))}],"
                + $"\"rig\":{{\"gun\":{{\"at\":{Json(hold.GripAt)},\"rot\":{Json(hold.Gun)}}},\"grip\":{OnGun(stand.GripAt, stand.Grip)},\"off\":{OnGun(stand.OffAt, stand.Off)},\"gripIn\":{Json(bound.Bind.GripIn)},\"pivots\":[{string.Join(",", bound.Bind.Pivot.Select(Json))}],\"under\":[{string.Join(",", bound.Bind.Under)}]}}}}";
            var sampledParts = Enumerable.Range(0, clip.Parts.Length).Select(p =>
                $"{{\"at\":{Json(at + Vector3.Transform(Vector3.Transform(bound.Bind.Pivot[p], pose.PartTurn[p]) + pose.PartMove[p], turn))},\"rot\":{Json(Quaternion.Normalize(turn * pose.PartTurn[p]))},\"shown\":{(pose.PartShown[p] ? "true" : "false")}}}");
            output.Append(FormattableString.Invariant($"{{\"time\":{rowTime:R},\"clipTime\":{time:R},\"weight\":{weight:R},\"viewTanHalf\":{placementView.TanHalf:R},\"placement\":{Json(placement)},\"gun\":{{\"at\":{Json(at)},\"rot\":{Json(turn)}}},\"parts\":[{string.Join(",", sampledParts)}],\"reach\":[{pose.GripBeyond:R},{pose.OffBeyond:R}],\"ctl\":")).Append(ctl).Append(FormattableString.Invariant($",\"contact\":[{string.Join(",", contact)}],\"held\":[{string.Join(",", holds)}],\"wrist\":{{{string.Join(",", wrists)}}},\"items\":[{string.Join(",", items)}],\"copies\":[{string.Join(",", copied)}],\"bones\":{{"))
                .Append(string.Join(",", order.Select(b => $"\"{b.Name}\":{Matrix(Rendered(b.ViewAt), b.ViewTurn, b.ViewScale)}"))).Append("}}\n");
            if (aimed != null)
                foreach (var target in targets) { Aim(target); aimed[target.Bone] = bones[target.Bone].Turn; }
        }
        File.WriteAllText(outFile, output.ToString());
        var spans = ContactSpans(fit);
        File.WriteAllText(Path.ChangeExtension(outFile, ".contact.json"), JsonSerializer.Serialize(spans, SkinJson.Options));
        if (auditFile != null && audit != null)
        {
            File.WriteAllText(auditFile, JsonSerializer.Serialize(new { Clip = clip.Id, Gear = gun.GetProperty("gear").GetUInt32(), audit.Passed, audit.Failures }, SkinJson.Options));
            if (!audit.Passed) Environment.ExitCode = 2;
        }
        Console.WriteLine($"inspect trace: {clip.Id} on gear {gun.GetProperty("gear").GetUInt32()}, {times.Length} frames, {clip.Seconds:0.###} s long -> {outFile}" + (skipped.Count > 0 ? "\n" + string.Join("\n", skipped.Distinct()) : ""));
        foreach (var s in spans)
            Console.WriteLine(FormattableString.Invariant($"inspect contact: {s.Hand} {s.Finger} rows {s.FirstRow}-{s.LastRow} ({s.From:0.###}-{s.To:0.###} s) {(s.Finger == "hand" ? "deepest" : "tip")} {s.NearestMm:0.#}..{s.FarthestMm:0.#} mm off the part"));

        // The game's TargetTransformManager.ProcessTransformTargets (read in its code): LookRotation(Slerp(lookA - self, lookB - self
        // as directions, lookBlend), Slerp(upA's axis, upB's axis, upBlend)).
        void Aim(Target t)
        {
            var bone = bones[t.Bone];
            Vector3 Axis(string name, int axis) => InspectPlayback.Axis(bones[name].ViewTurn, axis);
            var turn = InspectPlayback.Roll(bone.ViewAt, bones[t.LookA].ViewAt, t.LookB == "" ? null : bones[t.LookB].ViewAt, t.LookBlend,
                Axis(t.UpA, t.UpAxisA), t.UpB == "" ? null : Axis(t.UpB, t.UpAxisB), t.UpBlend);
            if (float.IsFinite(turn.W)) SetTurn(bone, turn);
        }
    }
}
