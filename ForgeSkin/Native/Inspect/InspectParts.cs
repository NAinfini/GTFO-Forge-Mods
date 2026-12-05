using ForgeSkin.Format;
using ForgeVisual;
using Gear;
using UnityEngine;
using NQuaternion = System.Numerics.Quaternion;
using NVector3 = System.Numerics.Vector3;

namespace ForgeSkin.Plugin;

// The parts of the gun in hand a weapon inspect motion moves (PLAN §4.14, InspectClip.Parts): nodes found by name under the gun (every
// node of the first name the gun has), the magazine's mount ("@mag", the part holder's m_aMag), the sight part ("@sight", the part
// holder's SightPart) and a copy of the magazine's top round at the shell-eject point ("@round"). Which motions a gun can play is
// decided on the press (Missing: a gun without a part's node, or whose node draws nothing because a skin hid it or a mounted model
// replaced the gun, does not play that motion); the nodes, their poses at rest and each part's pivot are measured then (Bind), in
// the gun's own space. Each frame Pose writes every node's local pose from the motion's move of its part (InspectFrame) and those
// rest measures, reading nothing of the game; Restore puts every node back and removes the copy.
sealed class InspectParts
{
    // One node a part moves: its pose at rest in the gun's space and its parent's (the frame its local pose is written in).
    sealed class Node
    {
        public Transform T = null!;
        public GameObject Object = null!;
        public int Part;
        public bool Round, Shown;
        public NVector3 GunAt;
        public NQuaternion GunTurn;
        public int Depth;
        public Vector3 RestAt;
        public Quaternion RestTurn;
        // A carrier's children that are no part of the motion (InspectPart.Carrier): held where they are in the gun as it turns.
        public List<Kept>? Kept;
    }

    sealed class Kept
    {
        public Transform T = null!;
        public NVector3 GunAt;
        public NQuaternion GunTurn;
        public Vector3 RestAt;
        public Quaternion RestTurn;
    }

    const string Eject = "Front_SE"; // the shell-eject align, where the game spawns casings: the chamber's place
    // A magazine's rounds (ammo_bullet nodes): "Cartridge_308", and the 9 mm's "Catridge_9mm" as the game spells it.
    static bool IsRound(string name) => name.StartsWith("Cartridge", StringComparison.Ordinal) || name.StartsWith("Catridge", StringComparison.Ordinal);

    readonly Transform _gun;
    readonly Node[] _nodes;
    readonly Renderer? _cartridge;
    GameObject? _copy;

    InspectParts(Transform gun, Node[] nodes, Renderer? cartridge) => (_gun, _nodes, _cartridge) = (gun, nodes, cartridge);

    // The mesh a renderer draws (null: none).
    public static Mesh? MeshOf(Renderer r) => r.TryCast<SkinnedMeshRenderer>() is { } skinned ? skinned.sharedMesh
        : r.GetComponent<MeshFilter>() is { } filter ? filter.sharedMesh : null;

    // Every transform under the gun by name (read once per press).
    public static Dictionary<string, List<Transform>> Names(Transform gun)
    {
        var names = new Dictionary<string, List<Transform>>(StringComparer.Ordinal);
        foreach (var t in gun.GetComponentsInChildren<Transform>(true))
        {
            if (!names.TryGetValue(t.name, out var list)) names[t.name] = list = new List<Transform>();
            list.Add(t);
        }
        return names;
    }

    // What of `motion` this gun lacks (null: it can play it): a part's node that is not there or draws nothing.
    public static string? Missing(InspectClip motion, GearPartHolder? holder, Dictionary<string, List<Transform>> names)
    {
        foreach (var part in motion.Parts)
        {
            if (part.Optional) continue;
            if (part.IsRound)
            {
                if (Cartridge(holder) == null) return "no shown round in its magazine to put in the chamber";
                if (!names.ContainsKey(Eject)) return $"no shell-eject point ({Eject})";
                continue;
            }
            var found = Find(part, holder, names);
            if (found.Count == 0) return $"no node {string.Join(" or ", part.Nodes)}";
            if (!found.Any(Drawn)) return $"its {string.Join(" or ", part.Nodes)} draws nothing";
        }
        return null;
    }

    // A part's nodes on this gun: the magazine's mount, or every node of the first of its names the gun has that draws something (else of
    // the first it has at all).
    static List<Transform> Find(InspectClipPart part, GearPartHolder? holder, Dictionary<string, List<Transform>> names)
    {
        if (part.Nodes[0] == InspectClipPart.Magazine) return holder != null && holder.m_aMag != null ? new List<Transform> { holder.m_aMag } : new List<Transform>();
        if (part.Nodes[0] == InspectClipPart.Sight) return holder != null && holder.SightPart != null ? new List<Transform> { holder.SightPart.transform } : new List<Transform>();
        List<Transform>? any = null;
        foreach (var name in part.Nodes)
            if (names.TryGetValue(name, out var list))
            {
                if (list.Any(Drawn)) return list;
                any ??= list;
            }
        return any ?? new List<Transform>();
    }

    static bool Drawn(Transform t)
    {
        foreach (var r in t.GetComponentsInChildren<Renderer>())
            if (Models.IsMesh(r) && Models.Drawn(r)) return true;
        return false;
    }

    // The magazine's first shown round, which the chamber's round copies.
    static Renderer? Cartridge(GearPartHolder? holder)
    {
        if (holder == null || holder.m_aMag == null) return null;
        foreach (var r in holder.m_aMag.GetComponentsInChildren<Renderer>())
            if (IsRound(r.name) && Models.IsMesh(r) && Models.Drawn(r)) return r;
        return null;
    }

    // Measures the parts of `motion` on this gun (it has them: Missing returned null) into `bind`: each part's pivot (the middle of
    // the boxes of the drawn meshes it moves, `meshes` being the gun's drawn meshes and their boxes in its space; a magazine with
    // none of its own, of the gun's shown rounds; with "pivot": "node" or no mesh, its node's origin; the round the motion adds,
    // the shell-eject point) and the part its node hangs under.
    public static InspectParts Bind(InspectClip motion, Transform gun, GearPartHolder? holder, Dictionary<string, List<Transform>> names, List<(Renderer Mesh, NVector3 Lo, NVector3 Hi)> meshes, InspectBind bind)
    {
        var parts = Bind(motion, gun, holder, names, bind, out var found);
        var kept = new HashSet<IntPtr>(parts._nodes.Where(n => n.Kept != null).SelectMany(n => n.Kept!).Select(k => k.T.Pointer));
        for (var i = 0; i < motion.Parts.Length; i++)
        {
            if (motion.Parts[i].IsRound || found[i].Count == 0) continue;
            NVector3 lo = new(float.MaxValue), hi = new(float.MinValue);
            foreach (var (mesh, l, h) in meshes)
            {
                // (A mesh is moved by the part whose node is its nearest ancestor; one under a carrier's kept child stays with the gun.)
                var part = -1;
                for (var up = mesh.transform; up != null && up.Pointer != gun.Pointer && part < 0 && !kept.Contains(up.Pointer); up = up.parent)
                    part = Array.FindIndex(found, f => f.Any(t => t.Pointer == up.Pointer));
                if (part != i) continue;
                (lo, hi) = (NVector3.Min(lo, l), NVector3.Max(hi, h));
            }
            if (lo.X > hi.X && motion.Parts[i].Nodes[0] == InspectClipPart.Magazine)
                foreach (var (mesh, l, h) in meshes)
                    if (IsRound(mesh.name)) (lo, hi) = (NVector3.Min(lo, l), NVector3.Max(hi, h));
            if (lo.X > hi.X) continue;
            if (!motion.Parts[i].NodePivot) bind.Pivot[i] = (lo + hi) / 2f;
        }
        return parts;
    }

    static InspectParts Bind(InspectClip motion, Transform gun, GearPartHolder? holder, Dictionary<string, List<Transform>> names, InspectBind bind, out List<Transform>[] found)
    {
        (bind.Pivot, bind.Under) = (new NVector3[motion.Parts.Length], [.. Enumerable.Repeat(-1, motion.Parts.Length)]);
        var toGun = NQuaternion.Inverse(Q(gun.rotation));
        var nodes = new List<Node>();
        found = new List<Transform>[motion.Parts.Length];
        Renderer? cartridge = null;
        for (var i = 0; i < motion.Parts.Length; i++)
        {
            if (motion.Parts[i].IsRound)
            {
                found[i] = new List<Transform>();
                cartridge = Cartridge(holder);
                if (cartridge == null || !names.TryGetValue(Eject, out var eject)) continue; // optional and missing: nothing to show
                // The copy hangs under the gun: its local pose is in the gun's space. It lies as the magazine's round does, at the
                // shell-eject point.
                var at = N(gun.InverseTransformPoint(eject[0].position));
                bind.Pivot[i] = at;
                // (The copy's middle at the shell-eject point, not its origin: a round's origin is at its base.)
                at -= N(gun.InverseTransformPoint(cartridge.bounds.center)) - N(gun.InverseTransformPoint(cartridge.transform.position));
                nodes.Add(new Node { Part = i, Round = true, GunAt = at, GunTurn = toGun * Q(cartridge.transform.rotation) });
                continue;
            }
            found[i] = Find(motion.Parts[i], holder, names);
            if (found[i].Count == 0) continue; // an optional part this gun lacks
            bind.Pivot[i] = N(gun.InverseTransformPoint(found[i][0].position));
            foreach (var t in found[i])
            {
                var depth = 1;
                for (var up = t.parent; up != null && up.Pointer != gun.Pointer; up = up.parent) depth++;
                nodes.Add(new Node
                {
                    T = t,
                    Object = t.gameObject,
                    Part = i,
                    GunAt = N(gun.InverseTransformPoint(t.position)),
                    GunTurn = toGun * Q(t.rotation),
                    Depth = depth,
                    RestAt = t.localPosition,
                    RestTurn = t.localRotation,
                });
            }
        }
        // A part whose node hangs under another part's node goes with that part.
        for (var i = 0; i < found.Length; i++)
        {
            if (found[i].Count == 0) continue;
            for (var up = found[i][0].parent; up != null && up.Pointer != gun.Pointer && bind.Under[i] < 0; up = up.parent)
                for (var j = 0; j < found.Length; j++)
                    if (j != i && found[j].Any(t => t.Pointer == up.Pointer)) { bind.Under[i] = j; break; }
        }
        // A carrier's children that neither are nor hold another part of the motion stay with the gun (in the game's revolver model the
        // crane's node holds the barrel and frame too: only the cylinder swings out).
        var partNodes = found.Where(f => f != null).SelectMany(f => f).ToList();
        foreach (var node in nodes)
        {
            if (node.Round || !motion.Parts[node.Part].Carrier) continue;
            for (var k = 0; k < node.T.childCount; k++)
            {
                var child = node.T.GetChild(k);
                if (partNodes.Any(p => Holds(child, p))) continue;
                (node.Kept ??= new List<Kept>()).Add(new Kept
                {
                    T = child,
                    GunAt = N(gun.InverseTransformPoint(child.position)),
                    GunTurn = toGun * Q(child.rotation),
                    RestAt = child.localPosition,
                    RestTurn = child.localRotation,
                });
            }
        }
        return new InspectParts(gun, [.. nodes.OrderBy(n => n.Depth)], cartridge);

        // Whether `t` is `p` or one of its ancestors.
        static bool Holds(Transform t, Transform p)
        {
            for (var up = p; up != null; up = up.parent) if (up.Pointer == t.Pointer) return true;
            return false;
        }
    }

    // The look starts: the chamber's round is copied from the magazine's (hidden until a key shows it).
    public void Start(Transform gun)
    {
        if (_cartridge == null || _cartridge.WasCollected) return;
        foreach (var node in _nodes)
        {
            if (!node.Round) continue;
            _copy ??= UnityEngine.Object.Instantiate(_cartridge.gameObject, gun);
            _copy.name = "ForgeSkin inspect round";
            _copy.transform.localScale = U(N(_cartridge.transform.lossyScale) / N(gun.lossyScale));
            _copy.SetActive(false);
            node.T = _copy.transform;
            node.Object = _copy;
            node.Shown = false;
        }
    }

    // This frame's pose of every node (setters only: nothing of the game is read here).
    public void Pose(InspectFrame frame)
    {
        foreach (var node in _nodes)
        {
            if (node.T is null || node.T.WasCollected) continue; // optional or already removed by the holder
            var (r, t, show) = (frame.PartTurn[node.Part], frame.PartMove[node.Part], frame.PartShown[node.Part]);
            if (node.Round && show != node.Shown) node.Object.SetActive(node.Shown = show);
            var at = NVector3.Transform(node.GunAt, r) + t;
            var turn = r * node.GunTurn;
            // The frame already includes each moving ancestor. Write in gun space, after the ancestor,
            // so a nested transform cannot inherit the same motion a second time.
            node.T.SetPositionAndRotation(_gun.TransformPoint(U(at)), _gun.rotation * U(NQuaternion.Normalize(turn)));
            if (node.Kept == null) continue;
            foreach (var kept in node.Kept)
            {
                if (kept.T.WasCollected) continue;
                kept.T.SetPositionAndRotation(_gun.TransformPoint(U(kept.GunAt)), _gun.rotation * U(kept.GunTurn));
            }
        }
    }

    public object?[] Readback(Camera camera, InspectBind bind)
    {
        var parts = new object?[bind.Pivot.Length];
        var inverseGun = NQuaternion.Inverse(Q(_gun.rotation));
        var inverseView = NQuaternion.Inverse(Q(camera.transform.rotation));
        foreach (var node in _nodes)
        {
            if (node.T == null || node.T.WasCollected || parts[node.Part] != null) continue;
            var turn = NQuaternion.Normalize(inverseGun * Q(node.T.rotation) * NQuaternion.Inverse(node.GunTurn));
            var pivot = N(_gun.InverseTransformPoint(node.T.position)) + NVector3.Transform(bind.Pivot[node.Part] - node.GunAt, turn);
            parts[node.Part] = new
            {
                at = N(camera.transform.InverseTransformPoint(_gun.TransformPoint(U(pivot)))),
                rot = NQuaternion.Normalize(inverseView * Q(_gun.rotation) * turn),
                shown = !node.Round || node.Shown,
            };
        }
        return parts;
    }

    public object Restoration()
    {
        object Part(Transform t, Vector3 at, Quaternion turn) => new
        {
            name = t.name,
            at = N(t.localPosition),
            rot = Q(t.localRotation),
            restAt = N(at),
            restRot = Q(turn),
            errorMm = 1000f * Vector3.Distance(t.localPosition, at),
            errorDegrees = Quaternion.Angle(t.localRotation, turn),
        };
        return new
        {
            roundVisible = _nodes.Any(n => n.Round && n.Object != null && !n.Object.WasCollected && n.Object.activeInHierarchy),
            nodes = _nodes.Where(n => !n.Round && n.T != null && !n.T.WasCollected).SelectMany(n =>
                new[] { Part(n.T, n.RestAt, n.RestTurn) }.Concat((n.Kept ?? []).Where(k => k.T != null && !k.T.WasCollected)
                    .Select(k => Part(k.T, k.RestAt, k.RestTurn)))).ToArray(),
        };
    }

    // Every node back to its pose at rest; the chamber's round is removed.
    public void Restore()
    {
        foreach (var node in _nodes)
        {
            if (node.Round || node.T is null || node.T.WasCollected) continue;
            node.T.localPosition = node.RestAt;
            node.T.localRotation = node.RestTurn;
            foreach (var kept in node.Kept ?? [])
                if (!kept.T.WasCollected) (kept.T.localPosition, kept.T.localRotation) = (kept.RestAt, kept.RestTurn);
        }
        if (_copy != null && !_copy.WasCollected) UnityEngine.Object.Destroy(_copy);
        _copy = null;
    }

    static NVector3 N(Vector3 v) => new(v.x, v.y, v.z);

    static NQuaternion Q(Quaternion q) => new(q.x, q.y, q.z, q.w);

    static Vector3 U(NVector3 v) => new(v.X, v.Y, v.Z);

    static Quaternion U(NQuaternion q) => new(q.X, q.Y, q.Z, q.W);
}
