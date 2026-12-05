using System;
using System.Collections.Generic;

namespace ForgeVisual;

/// <summary>What an author sets for a chain (a charm's rope, a hair strand, a skirt, a tail or ribbon), plus the solver's sub-step and
/// passes. The few author values stay in plain ranges; the presets are starting points the editor offers.</summary>
public sealed class ChainSpec
{
    /// <summary>0: limp; 1: a stiff wire that keeps going the way the piece above it points.</summary>
    public double Stiffness { get; set; } = 0.25;
    /// <summary>0: none; 1: springs straight back to the shape it was bound in (hair keeps its style). A hanging rope has none.</summary>
    public double Restore { get; set; }
    /// <summary>0: swings long; 1: settles at once.</summary>
    public double Damping { get; set; } = 0.3;
    /// <summary>The chain's mass, 0.1 to 3: heavier swings longer, lighter settles sooner.</summary>
    public double Weight { get; set; } = 1;
    /// <summary>Times real gravity.</summary>
    public double Gravity { get; set; } = 1;
    /// <summary>0 to 1: the share of the body's own move the chain does not ride along with, so it feels that much of the body's
    /// speeding up and slowing down. The anchor's move against the body (a turn, a flick, a step's bob) always reaches it whole.</summary>
    public double Inertia { get; set; } = 0.15;
    /// <summary>Metres: how far a node is kept out of the colliders.</summary>
    public double Radius { get; set; } = 0.001;
    /// <summary>Degrees a joint may bend away from its bound bend; 0: no limit.</summary>
    public double AngleLimit { get; set; }
    /// <summary>The bound shape stays upright: the restore, the first pieces' bend and the angle limit follow the anchor's turn only about
    /// the world's vertical since the shape was bound, so cloth bound hanging (a skirt, a sleeve, a ribbon) keeps hanging when the hips or
    /// the limb it hangs from pitch or roll, instead of standing out at the angle the bind pose gave it. Off: the whole turn (hair keeps
    /// its style on the head). Takes the anchor's turn at binding from <see cref="ChainShape.Bound"/>.</summary>
    public bool Upright { get; set; }
    /// <summary>Kept out of the colliders (boxes and capsules).</summary>
    public bool Collide { get; set; } = true;
    /// <summary>World units per metre of the chain (above 0): a chain on a model shown at another size (a lobby figure, drawn in the
    /// menu's units) moves as the same chain at its own size. Gravity and the radii, given in the chain's own
    /// metres, and the solver's metre limits (<see cref="ChainState.Jump"/>, <see cref="ChainState.MaxSpeed"/>,
    /// <see cref="ChainState.BodyLimit"/>) are taken this much larger.</summary>
    public double Scale { get; set; } = 1;
    /// <summary>The fixed sub-step in seconds; every frame runs as many as fit, whatever the frame rate.</summary>
    public double Step { get; set; } = 1.0 / 240;
    /// <summary>Per sub-step: iterations of (length passes, side links, colliders).</summary>
    public int Iterations { get; set; } = 6;
    public int LengthPasses { get; set; } = 4;
    /// <summary>Degrees a second of the anchor's turn the chain swings against; a faster turn's excess carries the whole chain round
    /// rigidly (a flick of the head or a spin on the spot does not fling it). 0: no limit. Set by the presets.</summary>
    public double TurnLimit { get; set; }
    /// <summary>0 to 1: the share of the anchor's turn the nodes next to the roots ride along with rigidly, falling to none at the tips
    /// with the square of the depth along the chain, so the roots follow and the ends swing. Set by the presets.</summary>
    public double RootFollow { get; set; }
    /// <summary>How much further out from the anchor's vertical and up a node may swing than where the bound shape carried by the
    /// anchor puts it, as a share of its distance from the root along the chain (none at the root, growing down the chain); a node
    /// further is pulled back (a skirt does not billow, hair is not flung out by a spin). Only out and up, so cloth bound sticking out still falls
    /// to hanging. 0: no bound. Set by the presets.</summary>
    public double Tether { get; set; }

    /// <summary>A short charm chain: ForgeSkin's charm defaults (fine sub-step, many passes: a few nodes, cheap). A charm swings freely
    /// with every flick of the gun: no turn limit, root follow or tether.</summary>
    public static ChainSpec Charm() => new();
    /// <summary>Long hair or a ponytail: holds its style, swings and settles, bends at most 30 degrees a joint.</summary>
    public static ChainSpec LongHair() => new() { Stiffness = 0.5, Restore = 0.5, Damping = 0.6, Inertia = 0.2, Radius = 0.015, AngleLimit = 30, Step = 1.0 / 120, Iterations = 2, LengthPasses = 1, TurnLimit = 360, RootFollow = 0.5, Tether = 0.9 };
    /// <summary>Short hair: springs back fast and bends little.</summary>
    public static ChainSpec ShortHair() => new() { Stiffness = 0.75, Restore = 0.85, Damping = 0.75, Inertia = 0.15, Radius = 0.012, AngleLimit = 18, Step = 1.0 / 120, Iterations = 2, LengthPasses = 1, TurnLimit = 360, RootFollow = 0.6, Tether = 0.5 };
    /// <summary>A skirt: strands linked side by side (<see cref="ChainShape.LinkSide"/>), back toward its shape held upright, kept off the legs.</summary>
    public static ChainSpec Skirt() => new() { Stiffness = 0.3, Restore = 0.4, Damping = 0.6, Inertia = 0.2, Radius = 0.02, AngleLimit = 45, Upright = true, Step = 1.0 / 120, Iterations = 2, LengthPasses = 1, TurnLimit = 200, RootFollow = 0.5, Tether = 0.45 };
    /// <summary>A tail, ribbon or sleeve: swings and settles, held upright, bends at most 45 degrees a joint.</summary>
    public static ChainSpec Tail() => new() { Stiffness = 0.3, Restore = 0.2, Damping = 0.8, Inertia = 0.25, Radius = 0.01, AngleLimit = 45, Upright = true, Step = 1.0 / 120, Iterations = 2, LengthPasses = 1, TurnLimit = 360, RootFollow = 0.4, Tether = 0.5 };
}

/// <summary>The kinds of a joint's own limit, as VRMC_springBone_limit has them.</summary>
public enum ChainLimitKind { Cone, Hinge, Spherical }

/// <summary>A joint's own limit on its piece (a source model's joint range), as VRMC_springBone_limit has it: around a centre direction
/// (the limit's +Y), a cone (the piece leans at most <see cref="Angle"/> from it), a hinge (it turns only about the axis, the limit's +X,
/// at most Angle either way) or spherical (at most Angle about the axis and <see cref="Yaw"/> about the third axis, +Z). Degrees; a
/// cone of 0 keeps the piece on its centre, one of 180 or more is none. The centre and axis turn with the piece above, as the piece's own
/// bound direction does; a centre of zero is the piece's own bound direction (a cone around where it was bound), an axis is needed by a
/// hinge or a spherical limit. <see cref="ChainShape.Add"/> takes them in the anchor's frame at rest, ForgeCore's Chains.Bind in the
/// bone's own space.</summary>
public readonly struct ChainLimit
{
    public ChainLimitKind Kind { get; }
    public double Angle { get; }
    public double Yaw { get; }
    public double CentreX { get; }
    public double CentreY { get; }
    public double CentreZ { get; }
    public double AxisX { get; }
    public double AxisY { get; }
    public double AxisZ { get; }

    ChainLimit(ChainLimitKind kind, double angle, double yaw, double cx, double cy, double cz, double ax, double ay, double az)
    {
        if (!(angle >= 0) || !(yaw >= 0) || double.IsInfinity(angle) || double.IsInfinity(yaw)) throw new ArgumentException("a joint limit's angles are degrees from 0 up");
        if (!double.IsFinite(cx + cy + cz + ax + ay + az)) throw new ArgumentException("a joint limit's centre and axis are finite");
        if (kind != ChainLimitKind.Cone && ax * ax + ay * ay + az * az < 1e-12) throw new ArgumentException("a hinge or spherical limit needs an axis");
        Kind = kind; Angle = angle; Yaw = yaw; CentreX = cx; CentreY = cy; CentreZ = cz; AxisX = ax; AxisY = ay; AxisZ = az;
    }

    /// <summary>A cone of `degrees` around the piece's own bound direction (0 keeps its bound bend).</summary>
    public static ChainLimit Cone(double degrees) => new(ChainLimitKind.Cone, degrees, 0, 0, 0, 0, 0, 0, 0);
    /// <summary>A cone of `degrees` around the centre (cx, cy, cz).</summary>
    public static ChainLimit Cone(double degrees, double cx, double cy, double cz) => new(ChainLimitKind.Cone, degrees, 0, cx, cy, cz, 0, 0, 0);
    /// <summary>Turns only about the axis (ax, ay, az), at most `degrees` either way from the centre (cx, cy, cz).</summary>
    public static ChainLimit Hinge(double degrees, double cx, double cy, double cz, double ax, double ay, double az) => new(ChainLimitKind.Hinge, degrees, 0, cx, cy, cz, ax, ay, az);
    /// <summary>At most `pitch` degrees about the axis (ax, ay, az) and `yaw` about the third axis, from the centre (cx, cy, cz).</summary>
    public static ChainLimit Spherical(double pitch, double yaw, double cx, double cy, double cz, double ax, double ay, double az) => new(ChainLimitKind.Spherical, pitch, yaw, cx, cy, cz, ax, ay, az);

    /// <summary>The same limit with its centre and axis turned by the unit quaternion (x, y, z, w): from a bone's own space into another.</summary>
    public ChainLimit Turned(double x, double y, double z, double w)
    {
        var t = new double[6];
        ChainState.Rotate(x, y, z, w, CentreX, CentreY, CentreZ, t, 0);
        ChainState.Rotate(x, y, z, w, AxisX, AxisY, AxisZ, t, 3);
        return new(Kind, Angle, Yaw, t[0], t[1], t[2], t[3], t[4], t[5]);
    }

    internal bool OwnCentre => CentreX * CentreX + CentreY * CentreY + CentreZ * CentreZ < 1e-12;
}

/// <summary>The nodes of one chain set in the anchor's frame, built once: roots pinned to the anchor, every other node hanging from a
/// parent added before it, and side links between strands (a skirt's hem). Setup only.</summary>
public sealed class ChainShape
{
    internal readonly List<int> Parent = new();
    internal readonly List<double> Length = new(), Mass = new(), Bend = new(), Radius = new();
    internal readonly List<ChainLimit?> Limit = new(); // per node: its own limit (null: the spec's)
    internal readonly List<double> Dir = new(); // per node: a root's offset from the anchor, else the unit direction from its parent at rest
    internal readonly List<bool> Rigid = new();
    internal readonly List<int> Side = new(); // node pairs
    internal readonly double[] BoundTurn = { 0, 0, 0, 1 }; // the anchor's world turn when the shape was taken

    /// <summary>The anchor's world rotation (unit quaternion xyzw) when the shape was taken in its frame, which an upright chain
    /// (<see cref="ChainSpec.Upright"/>) keeps its bound shape against; identity until set.</summary>
    public void Bound(double x, double y, double z, double w)
    {
        double l = Math.Sqrt(x * x + y * y + z * z + w * w);
        if (!(l > 0)) throw new ArgumentException("a rotation needs a length");
        BoundTurn[0] = x / l; BoundTurn[1] = y / l; BoundTurn[2] = z / l; BoundTurn[3] = w / l;
    }

    public int Count => Parent.Count;

    /// <summary>A root, pinned at (x, y, z) in the anchor's frame.</summary>
    public int AddRoot(double x, double y, double z) => Push(-1, 0, x, y, z, 0, 0, 0, false, null);

    /// <summary>A node `length` from `parent` along (dx, dy, dz) in the anchor's frame at rest. `mass` against an ordinary node, `bend` scales
    /// the bend spring on it, `radius` below 0 takes the spec's. A rigid node is held at exactly its length (a pendant's arm); any
    /// other is held at most its length. `limit` is this joint's own limit on the piece, its centre and axis in the anchor's frame at
    /// rest (<see cref="ChainLimit.Cone(double)"/> of 0 keeps its bound bend); null takes the spec's <see cref="ChainSpec.AngleLimit"/>.</summary>
    public int Add(int parent, double length, double dx, double dy, double dz, double mass = 1, double bend = 1, double radius = -1, bool rigid = false, ChainLimit? limit = null)
    {
        if (parent < 0 || parent >= Count) throw new ArgumentOutOfRangeException(nameof(parent));
        double l = Math.Sqrt(dx * dx + dy * dy + dz * dz);
        if (!(l > 0) || !(length > 0) || !(mass > 0)) throw new ArgumentException("a node needs a length, a direction and a mass");
        return Push(parent, length, dx / l, dy / l, dz / l, mass, bend, radius, rigid, limit);
    }

    /// <summary>Links two nodes side by side at their rest distance (half as stiff as a strand's own pieces).</summary>
    public void Link(int a, int b)
    {
        if (a == b || a < 0 || b < 0 || a >= Count || b >= Count) throw new ArgumentOutOfRangeException(nameof(b));
        Side.Add(a); Side.Add(b);
    }

    /// <summary>Links strands side by side, node to node at the same depth below their roots (a skirt's hem), each to the next, and
    /// the last to the first when `loop`. A strand is its node indices from the root down.</summary>
    public void LinkSide(IReadOnlyList<int[]> strands, bool loop)
    {
        for (int k = 0; k + 1 < strands.Count || (loop && strands.Count > 2 && k < strands.Count); k++)
        {
            int[] a = strands[k], b = strands[(k + 1) % strands.Count];
            for (int j = 1; j < Math.Min(a.Length, b.Length); j++) Link(a[j], b[j]);
        }
    }

    int Push(int parent, double length, double x, double y, double z, double mass, double bend, double radius, bool rigid, ChainLimit? limit)
    {
        Parent.Add(parent); Length.Add(length); Mass.Add(mass); Bend.Add(bend); Radius.Add(radius); Rigid.Add(rigid); Limit.Add(limit);
        Dir.Add(x); Dir.Add(y); Dir.Add(z);
        return Count - 1;
    }
}

/// <summary>
/// One chain set moving: the one chain physics for charm ropes and spring bones (hair, skirts, tails), with no game reference so the
/// game, the skin editor's backend and the tests run the same code.
/// <para>Verlet integration in world space at a fixed sub-step under real gravity; each sub-step takes the anchor where it was at that
/// sub-step's own time in the frame (pose interpolated), so the motion does not depend on the frame rate; a frame of more than
/// <see cref="MaxSteps"/> sub-steps only follows the rest rigidly. The chain rides along with (1 - Inertia) of the body's move, so it
/// feels only the rest of the body's speeding up and slowing down; a body faster than <see cref="BodyLimit"/> takes its excess whole
/// (a fall or a knock-back does not fling it). Drag acts on the nodes' move against the anchor, growing with that speed; weight lessens
/// drag and springs. Per sub-step: the bend once (a damped spring toward the straight continuation of the piece above, the first piece
/// toward its bound direction; the restore spring toward the bound shape carried by the anchor; both pulls equal and opposite between a
/// node and the one above, shared by their weights, so a chain held still against a collider settles), then per iteration the angle
/// limits, the length passes, the side links, the angle limits again and the colliders (boxes in the anchor's frame, capsules in the
/// world interpolated per sub-step); an angle limit's push is equal and opposite too, shared by the piece's two nodes; last
/// a sweep down every strand so no piece is longer than its length. A frame after a gap, or whose anchor or body jumps or turns too far,
/// puts the chain at rest in its bound shape.</para>
/// <para>Data is flat arrays indexed by node (positions, previous positions, weights, lengths), parents before children, so a sweep is
/// one loop; nothing allocates after construction.</para>
/// Matrices are 16 numbers, column-major (element [col * 4 + row]); a pose is position xyz and quaternion xyzw.
/// </summary>
public sealed class ChainState
{
    public const int MaxSteps = 24; // per update; the chain only follows the rest of a longer frame rigidly
    public const double Gap = 0.25; // s between updates after which the chain is put at rest
    public const double Jump = 0.5; // m the anchor or the body moved in one update after which the chain is put at rest
    public const double TurnJump = 0.70710678118654757; // |cos(half the anchor's turn)| below which (over 90 degrees in one update) it is put at rest
    public const double G = 9.81;
    public const double BodyLimit = 10; // m/s of the body's move beyond which the excess is carried whole
    public const double SwingDrag = 0.5; // drag per (m/s against the anchor / reach), at Weight 1
    public const double MinPiece = 0.005; // m: callers make no piece shorter than this
    public const double MaxSpeed = 5; // m/s, a node's speed relative to the anchor
    // Bend spring: BendRate x Stiffness² rad/s at Weight 1; per sub-step pull and damping capped for stability. Restore likewise.
    public const double BendRate = 120, BendMax = 0.25, BendDampMax = 0.5, RestoreRate = 90, RestoreMax = 0.5;
    public const double DampSlow = 0.04, DampFast = 1; // drag as a share of critical damping at Damping 0 and 1, Weight 1
    public const double SideStiffness = 0.5; // side links against a strand's own pieces
    public const double Smooth = 0.025; // s: the pace at which the anchor's and the body's velocities are followed; faster wobble is carried rigidly
    // The share of each kind of correction kept out of the speed: the node's previous position moves with that share of it, so a
    // constraint stops a node instead of throwing it back (lengths and side links, the bend spring, the restore spring, the angle limit,
    // the colliders, the tether).
    // The restore spring is left out: kept out of the speed, it fought the colliders and the limit on short strands pressed on a leg
    // and never let them rest.
    public const double CalmLength = 0.25, CalmBend = 0.4, CalmLimit = 0.85, CalmCollide = 0.6, CalmTether = 0.6;
    public const double LimitPull = 0.8; // share of the way back onto its limit a joint past it is pulled each sub-step
    public const double LimitGive = 0.03; // rad a joint is let past its limit at most (the hard bound under a violent fling; it adds up along a long strand)
    public const double LimitSnap = 0.002; // m (of the chain) past its limit within which a joint is put back on it whole
    public const double TetherPull = 0.4; // share of the way back a node strayed past its tether is pulled each sub-step
    public const double Settle = 0.1; // s after being put at rest over which the chain's own speed is let in (until then it rides along)
    // Sleep: for SleepTime the anchor stays within SleepRange and SleepTurn of where it was (in place: a chain carried at a walk or
    // swung round still has its drag to shed) and every node within SleepBand, plus the most the anchor moved and the sweep of the
    // chain's turn at that node, of where it was in the chain's frame (the anchor's place and the turn its bound shape is carried by:
    // an upright chain's only about Y, so a skirt or a sleeve hanging from a tilting hip or elbow is still). It rides an idle sway no
    // more than the sway itself, and is then held in that frame. It wakes when the anchor's followed acceleration passes WakeMargin
    // times the most it had meanwhile (at least SleepAccel), its turn rate likewise (at least SleepSpin), it leaves the place where the
    // chain fell asleep (further than SleepRange, or turned WakeMargin times SleepTurn), or a capsule moves SleepMove in the chain's
    // frame. The idle sway it fell asleep in keeps it asleep; a step, a jolt or a turn wakes it. Metres and m/s of the chain (Scale).
    public const double SleepTime = 0.3, SleepBand = 0.002, SleepRange = 0.05, SleepAccel = 0.5, SleepSpin = 0.25, SleepMove = 0.01, SleepTurn = 0.07, WakeMargin = 1.5;

    readonly int _n, _iterations, _passes;
    readonly double _step, _gravity, _keep, _swingDrag, _bend, _bendDamp, _restore, _carry, _margin, _jump, _maxSpeed, _bodyLimit;
    readonly double _turnLimit, _limitSnap, _sleepBand, _sleepRange, _sleepAccel, _sleepMove;
    readonly bool _collide, _tethered;
    readonly double[] _rootShare, _tether; // per node: the share of the anchor's turn it rides along with; how far it may stray (0: root)
    readonly double[] _o, _b; // per node: where it was at the sub-step's start; where the bound shape puts it this sub-step
    readonly bool[] _touch; // per node: a collider pushed it this sub-step
    readonly double[] _sleepAt = new double[7], _calmAt = new double[7]; // the anchor's pose when the chain fell asleep; when its still count began
    readonly double[] _calmRel, _sleepRel; // per node: where it was in the chain's frame when the still count began; when it fell asleep
    readonly double[] _calmRq = new double[4]; // the chain's turn when the still count began
    readonly double[] _velLast = new double[3]; // the anchor's followed velocity the sub-step before
    double _accel, _calmAccel, _calmSpin, _calmTurn, _calmMove, _wakeAccel, _wakeSpin; // the anchor's followed acceleration; its most while still; the wake bounds
    readonly double[] _m = new double[3]; // the anchor's move this sub-step in the riding frame
    double[] _capSleep = Array.Empty<double>(); // the capsules then
    bool[] _capNear = Array.Empty<bool>(); // per capsule: within SleepBand of a node then
    double _settle, _calm;
    bool _asleep;
    readonly int[] _parent, _side, _rootOf; // _rootOf: per node the root of its strand
    readonly bool[] _rigid, _straight, _held; // _held: a joint whose own limit is 0 (welded to the piece above as modelled)
    readonly double[] _len, _dir, _w, _bendK, _bendD, _radius, _sideLen, _cosLimit, _sinLimit; // per node: its angle limit (cos -2: none)
    readonly int[] _limitKind; // per node: -1 none, OwnCone, else a ChainLimitKind
    readonly double[] _yawLimit, _limitFrame; // radians; centre and axis (unit, at right angles) in the anchor's frame, 6 per node
    readonly bool _limited; // a node has an angle limit
    const int OwnCone = 3; // a cone round the piece's own bound direction: the bend's target is its centre
    readonly double[] _p, _q, _rm, _shown;
    double[] _box = Array.Empty<double>(); // per box: centre 3, axes 3x3, half sizes 3, in the anchor's frame; grown by AddBox
    double[] _world = Array.Empty<double>(); // the same in world space, per sub-step
    int _boxes, _capsules;
    double[] _cap = Array.Empty<double>(), _capFrom = Array.Empty<double>(), _capSub = Array.Empty<double>(); // a, b, radius; grown by Capsules
    double[] _fit = Array.Empty<double>(); // per capsule, the radius it may have at most (NaN until the chain first comes to rest)
    readonly double[] _cur = new double[7], _from = new double[7], _sub = new double[7], _last = new double[7], _t = new double[16];
    readonly double[] _body = new double[12]; // the body: at the frame's start, now, this sub-step, the last one
    readonly double[] _rq = new double[4], _fq = new double[4], _bound = new double[4]; // the turn the bound shape is carried by this sub-step, the anchor's whole turn; the anchor's when it was bound
    readonly bool _upright;
    readonly double[] _vel = new double[12]; // the anchor's and the body's followed velocities (and the first follower's)
    readonly double _follow;
    double _time, _acc, _f;
    bool _started, _seeded;

    public ChainState(ChainShape shape, ChainSpec spec)
    {
        _n = shape.Count;
        if (_n < 2 || shape.Parent[0] != -1) throw new ArgumentException("a chain needs a root first and a node below it");
        _step = spec.Step;
        _iterations = Math.Max(spec.Iterations, 1);
        _passes = Math.Max(spec.LengthPasses, 1);
        double mass = spec.Weight, damping = spec.Damping, stiffness = spec.Stiffness;
        _parent = shape.Parent.ToArray();
        _len = shape.Length.ToArray();
        _dir = shape.Dir.ToArray();
        _rigid = shape.Rigid.ToArray();
        _side = shape.Side.ToArray();
        _w = new double[_n];
        _bendK = new double[_n];
        _bendD = new double[_n];
        _radius = new double[_n];
        _cosLimit = new double[_n];
        _sinLimit = new double[_n];
        _limitKind = new int[_n];
        _yawLimit = new double[_n];
        _limitFrame = new double[_n * 6];
        _straight = new bool[_n];
        _held = new bool[_n];
        _p = new double[_n * 3];
        _shown = new double[_n * 3];
        _q = new double[_n * 3];
        _rm = new double[_n * 3];
        _o = new double[_n * 3];
        _b = new double[_n * 3];
        _touch = new bool[_n];
        _rootShare = new double[_n];
        _tether = new double[_n];
        _rootOf = new int[_n];
        // Reach: the longest way from a root down, for the swing's own pace.
        var reachTo = new double[_n];
        double reach = 0;
        for (int i = 0; i < _n; i++)
        {
            int a = _parent[i];
            if (a >= i) throw new ArgumentException("a parent comes before its node");
            _rootOf[i] = a < 0 ? i : _rootOf[a];
            if (a < 0) continue;
            reachTo[i] = reachTo[a] + _len[i];
            reach = Math.Max(reach, reachTo[i]);
            // The bend's target is the piece above's direction itself when the node was bound straight on from it.
            _straight[i] = _parent[a] >= 0 && _dir[i * 3] == _dir[a * 3] && _dir[i * 3 + 1] == _dir[a * 3 + 1] && _dir[i * 3 + 2] == _dir[a * 3 + 2];
        }
        double scale = spec.Scale;
        if (!(scale > 0)) throw new ArgumentException("a chain's scale must be above 0");
        _gravity = G * scale * spec.Gravity * _step * _step;
        _jump = Jump * scale;
        _maxSpeed = MaxSpeed * scale;
        _bodyLimit = BodyLimit * scale;
        // Drag on a node's move against the anchor: a share of critical damping for the chain's own swing (sqrt(g / reach)), plus a
        // part growing with that speed (SwingDrag per reach), so a large swing loses more; both less on a heavier chain.
        _swingDrag = SwingDrag / (reach * mass);
        double zeta = Math.Min(DampSlow * Math.Pow(DampFast / DampSlow, damping) / mass, 1);
        _keep = Math.Exp(-2 * zeta * Math.Sqrt(G * scale / reach) * _step);
        // Bending: a spring of BendRate x stiffness² rad/s, damped toward critical as the stiffness nears 1.
        double bend = BendRate * stiffness * stiffness * _step;
        _bend = Math.Min(bend * bend / mass, BendMax);
        _bendDamp = Math.Min(2 * bend * stiffness * stiffness / mass, BendDampMax);
        double restore = RestoreRate * spec.Restore * _step;
        _restore = Math.Min(restore * restore / mass, RestoreMax);
        _carry = 1 - spec.Inertia;
        _follow = 1 - Math.Exp(-_step / Smooth);
        _upright = spec.Upright;
        Array.Copy(shape.BoundTurn, _bound, 4);
        _collide = spec.Collide;
        _margin = spec.Radius * scale * 2;
        _turnLimit = Math.Max(spec.TurnLimit, 0) * Math.PI / 180;
        _tethered = spec.Tether > 0;
        _limitSnap = LimitSnap * scale;
        _sleepBand = SleepBand * scale;
        _sleepRange = SleepRange * scale;
        _sleepAccel = SleepAccel * scale;
        _sleepMove = SleepMove * scale;
        _calmRel = new double[_n * 3];
        _sleepRel = new double[_n * 3];
        double follow = Math.Clamp(spec.RootFollow, 0, 1);
        for (int i = 0; i < _n; i++)
        {
            if (_parent[i] < 0) continue;
            double depth = reachTo[i] / reach;
            _rootShare[i] = follow * (1 - depth * depth);
            _tether[i] = Math.Max(spec.Tether, 0) * reachTo[i];
            _w[i] = 1 / shape.Mass[i];
            _bendK[i] = _bend * shape.Bend[i];
            _bendD[i] = _bendDamp * shape.Bend[i];
            _radius[i] = (shape.Radius[i] < 0 ? spec.Radius : shape.Radius[i]) * scale;
            // The node's own limit (a cone of 0 keeps the bound bend), else the spec's as a cone round the bound bend (0: none); a cone
            // of 180 degrees or more is none, as is a spherical one of 180 and 90.
            var own = shape.Limit[i] ?? ChainLimit.Cone(spec.AngleLimit > 0 ? spec.AngleLimit : 180);
            double degrees = Math.Min(own.Angle, 180);
            _cosLimit[i] = -2;
            _limitKind[i] = -1;
            if (own.Kind == ChainLimitKind.Cone ? degrees >= 180 : own.Kind == ChainLimitKind.Spherical && degrees >= 180 && own.Yaw >= 90) continue;
            _limited = true;
            _held[i] = degrees == 0 && (own.Kind != ChainLimitKind.Spherical || own.Yaw == 0);
            _cosLimit[i] = Math.Cos(degrees * Math.PI / 180);
            _sinLimit[i] = Math.Sin(degrees * Math.PI / 180);
            _yawLimit[i] = Math.Min(own.Yaw, 90) * Math.PI / 180;
            if (own.Kind == ChainLimitKind.Cone && own.OwnCentre) { _limitKind[i] = OwnCone; continue; }
            _limitKind[i] = (int)own.Kind;
            // The centre (the piece's own bound direction when none is given) and the axis made square to it.
            double cx = own.OwnCentre ? _dir[i * 3] : own.CentreX, cy = own.OwnCentre ? _dir[i * 3 + 1] : own.CentreY, cz = own.OwnCentre ? _dir[i * 3 + 2] : own.CentreZ;
            double cl = Math.Sqrt(cx * cx + cy * cy + cz * cz);
            cx /= cl; cy /= cl; cz /= cl;
            double ax = own.AxisX, ay = own.AxisY, az = own.AxisZ, along = ax * cx + ay * cy + az * cz;
            ax -= cx * along; ay -= cy * along; az -= cz * along;
            double al = Math.Sqrt(ax * ax + ay * ay + az * az);
            if (al < 1e-9)
            {
                if (own.Kind != ChainLimitKind.Cone) throw new ArgumentException("a hinge or spherical limit's axis lies along its centre");
                // A cone needs no axis: any square to the centre.
                ax = Math.Abs(cx) < 0.9 ? 1 : 0; ay = 1 - ax; az = 0;
                along = ax * cx + ay * cy;
                ax -= cx * along; ay -= cy * along; az -= cz * along;
                al = Math.Sqrt(ax * ax + ay * ay + az * az);
            }
            int f = i * 6;
            _limitFrame[f] = cx; _limitFrame[f + 1] = cy; _limitFrame[f + 2] = cz;
            _limitFrame[f + 3] = ax / al; _limitFrame[f + 4] = ay / al; _limitFrame[f + 5] = az / al;
        }
        // Side links at their rest distance.
        _sideLen = new double[_side.Length / 2];
        var rest = new double[_n * 3];
        for (int i = 0; i < _n; i++)
        {
            int o = i * 3, a = _parent[i] * 3;
            for (int c = 0; c < 3; c++) rest[o + c] = a < 0 ? _dir[o + c] : rest[a + c] + _dir[o + c] * _len[i];
        }
        for (int k = 0; k < _sideLen.Length; k++)
        {
            int a = _side[k * 2] * 3, b = _side[k * 2 + 1] * 3;
            double x = rest[b] - rest[a], y = rest[b + 1] - rest[a + 1], z = rest[b + 2] - rest[a + 2];
            _sideLen[k] = Math.Sqrt(x * x + y * y + z * z);
        }
    }

    /// <summary>World positions of the nodes, three per node, in the shape's order.</summary>
    /// <summary>The nodes' world positions (three per node) at the last update's time: the last sub-step's carried rigidly with the anchor
    /// through what is left of the frame after it (the sub-steps run up to one sub-step behind the frame). The same array every time.</summary>
    public double[] Nodes => _shown;
    public int Count => _n;
    public int Boxes => _boxes;
    /// <summary>The anchor's pose (position xyz, quaternion xyzw) at the last update.</summary>
    public double[] Anchor => _cur;

    // ---- colliders ----

    /// <summary>A box of a rigid body that moves with the anchor: min and max in the body's frame `body`, taken into the anchor's frame
    /// (`anchor`, both at the same moment). A box that holds the anchor is cut back to it on its nearest face, so the chain starts
    /// outside; one cut to nothing is left out.</summary>
    public void AddBox(double[] anchor, double[] body, double[] min, double[] max)
    {
        int o = _boxes * 15;
        if (_box.Length < o + 15) { Array.Resize(ref _box, o + 15); Array.Resize(ref _world, o + 15); }
        Pose(anchor, _sub);
        double cx = (min[0] + max[0]) / 2, cy = (min[1] + max[1]) / 2, cz = (min[2] + max[2]) / 2;
        // Centre: body -> world -> anchor's frame (rotation inverse, no scale).
        double wx = body[0] * cx + body[4] * cy + body[8] * cz + body[12] - _sub[0];
        double wy = body[1] * cx + body[5] * cy + body[9] * cz + body[13] - _sub[1];
        double wz = body[2] * cx + body[6] * cy + body[10] * cz + body[14] - _sub[2];
        Rotate(-_sub[3], -_sub[4], -_sub[5], _sub[6], wx, wy, wz, _box, o);
        for (int j = 0; j < 3; j++)
        {
            double ax = body[j * 4], ay = body[j * 4 + 1], az = body[j * 4 + 2];
            double len = Math.Sqrt(ax * ax + ay * ay + az * az);
            _box[o + 12 + j] = (max[j] - min[j]) / 2 * len;
            if (len > 0) { ax /= len; ay /= len; az /= len; }
            Rotate(-_sub[3], -_sub[4], -_sub[5], _sub[6], ax, ay, az, _box, o + 3 + j * 3);
        }
        // The anchor (the frame's origin) in box coordinates.
        int nearest = -1;
        double nearestGap = double.MaxValue;
        for (int j = 0; j < 3; j++)
        {
            double l = -(_box[o] * _box[o + 3 + j * 3] + _box[o + 1] * _box[o + 4 + j * 3] + _box[o + 2] * _box[o + 5 + j * 3]);
            double gap = _box[o + 12 + j] - Math.Abs(l);
            if (gap <= 0) { _boxes++; return; } // outside
            if (gap < nearestGap) { nearestGap = gap; nearest = j; }
        }
        {
            int j = nearest;
            double l = -(_box[o] * _box[o + 3 + j * 3] + _box[o + 1] * _box[o + 4 + j * 3] + _box[o + 2] * _box[o + 5 + j * 3]);
            double h = _box[o + 12 + j];
            // Keep the side away from the anchor: [-h, l - margin] when it is on the + side, [l + margin, h] else.
            double lo = l >= 0 ? -h : l + _margin, hi = l >= 0 ? l - _margin : h;
            if (hi <= lo) return;
            double shift = (lo + hi) / 2;
            _box[o] += _box[o + 3 + j * 3] * shift;
            _box[o + 1] += _box[o + 4 + j * 3] * shift;
            _box[o + 2] += _box[o + 5 + j * 3] * shift;
            _box[o + 12 + j] = (hi - lo) / 2;
        }
        _boxes++;
    }

    /// <summary>How many capsules the chain is kept out of; set each with <see cref="SetCapsule"/> before every update. Setting a larger
    /// number than before grows the arrays once. A capsule never pushes the chain out of the shape it was bound in: the first time the
    /// chain comes to rest with a capsule set, that capsule's radius is cut to the room the bound shape leaves it there (a skirt
    /// modelled over a hip collider hangs as modelled, it is not blown out by it); slight clipping is preferred to cloth or hair held off
    /// the body.</summary>
    public int Capsules
    {
        get => _capsules;
        set
        {
            _capsules = Math.Max(value, 0);
            if (_cap.Length >= _capsules * 7) return;
            Array.Resize(ref _cap, _capsules * 7);
            Array.Resize(ref _capFrom, _capsules * 7);
            Array.Resize(ref _capSub, _capsules * 7);
            Array.Resize(ref _capSleep, _capsules * 7);
            Array.Resize(ref _capNear, _capsules);
            int had = _fit.Length;
            Array.Resize(ref _fit, _capsules);
            Array.Fill(_fit, double.NaN, had, _capsules - had);
        }
    }

    /// <summary>Capsule `i` now, in the world: the segment from a to b and its radius (a sphere when a is b). Each sub-step takes it
    /// where it was at that sub-step's time, from the last update's place to this one.</summary>
    public void SetCapsule(int i, double ax, double ay, double az, double bx, double by, double bz, double radius)
    {
        int o = i * 7;
        _cap[o] = ax; _cap[o + 1] = ay; _cap[o + 2] = az; _cap[o + 3] = bx; _cap[o + 4] = by; _cap[o + 5] = bz; _cap[o + 6] = double.IsNaN(_fit[i]) ? radius : Math.Min(radius, _fit[i]);
    }

    // ---- simulation ----

    /// <summary>At rest: the bound shape carried by the anchor.</summary>
    public void Rest(double[] anchor)
    {
        Pose(anchor, _cur);
        RestTurn(_cur);
        for (int i = 0; i < _n; i++)
        {
            int o = i * 3, a = _parent[i] * 3;
            if (a < 0)
            {
                Rotate(_cur[3], _cur[4], _cur[5], _cur[6], _dir[o], _dir[o + 1], _dir[o + 2], _t, 0);
                _p[o] = _q[o] = _cur[0] + _t[0];
                _p[o + 1] = _q[o + 1] = _cur[1] + _t[1];
                _p[o + 2] = _q[o + 2] = _cur[2] + _t[2];
                continue;
            }
            var q = TurnOf(i);
            Rotate(q[0], q[1], q[2], q[3], _dir[o], _dir[o + 1], _dir[o + 2], _t, 0);
            _p[o] = _q[o] = _p[a] + _t[0] * _len[i];
            _p[o + 1] = _q[o + 1] = _p[a + 1] + _t[1] * _len[i];
            _p[o + 2] = _q[o + 2] = _p[a + 2] + _t[2] * _len[i];
        }
        Array.Copy(_cur, _from, 7);
        Array.Copy(_cur, _last, 7);
        Fit();
        Array.Copy(_cap, _capFrom, _capsules * 7);
        Array.Fill(_body, double.NaN); // not known until the next update
        _seeded = false;
        _acc = 0;
        _started = true;
        _settle = 0;
        _calm = 0;
        _asleep = false;
        Array.Copy(_p, _shown, _p.Length);
    }

    /// <summary>The next <see cref="Update"/> puts the chain at rest (as after a gap) instead of stepping on from where it was.</summary>
    public void Restart() => _started = false;

    /// <summary>Held rigidly in the anchor's frame until the anchor or a capsule moves (see <see cref="SleepTime"/>).</summary>
    public bool Asleep => _asleep;

    /// <summary>For a diagnostic dump (allocates): how far (m) the node farthest from where the bound shape, carried by the anchor of the
    /// last update, would hang is from there.</summary>
    public double Strayed()
    {
        RestTurn(_cur);
        var rest = new double[_n * 3];
        double most = 0;
        for (int i = 0; i < _n; i++)
        {
            int o = i * 3, a = _parent[i] * 3;
            if (a < 0)
            {
                Rotate(_cur[3], _cur[4], _cur[5], _cur[6], _dir[o], _dir[o + 1], _dir[o + 2], _t, 0);
                rest[o] = _cur[0] + _t[0]; rest[o + 1] = _cur[1] + _t[1]; rest[o + 2] = _cur[2] + _t[2];
                continue;
            }
            var q = TurnOf(i);
            Rotate(q[0], q[1], q[2], q[3], _dir[o], _dir[o + 1], _dir[o + 2], _t, 0);
            rest[o] = rest[a] + _t[0] * _len[i]; rest[o + 1] = rest[a + 1] + _t[1] * _len[i]; rest[o + 2] = rest[a + 2] + _t[2] * _len[i];
            double dx = _shown[o] - rest[o], dy = _shown[o + 1] - rest[o + 1], dz = _shown[o + 2] - rest[o + 2];
            most = Math.Max(most, Math.Sqrt(dx * dx + dy * dy + dz * dz));
        }
        return most;
    }

    /// <summary>For a diagnostic dump: capsule <paramref name="c"/>'s radius at the last update (after its fit) and the most its fit
    /// allows (NaN: not fitted yet, the chain has not come to rest).</summary>
    public (double Radius, double Fit) CapsuleState(int c) => (_cap[c * 7 + 6], _fit[c]);

    /// <summary>Advances to `time` (seconds) with the anchor at `anchor` and the body (a charm's player camera, a character's root) at
    /// `body` (xyz). Allocates nothing.</summary>
    public void Update(double time, double[] anchor, double[] body)
    {
        double[] b = _body;
        Pose(anchor, _cur);
        double dt = time - _time;
        double jx = _cur[0] - _from[0], jy = _cur[1] - _from[1], jz = _cur[2] - _from[2];
        double bx = body[0] - b[0], by = body[1] - b[1], bz = body[2] - b[2];
        double turn = Math.Abs(_cur[3] * _from[3] + _cur[4] * _from[4] + _cur[5] * _from[5] + _cur[6] * _from[6]);
        if (!_started || dt > Gap || dt < 0 || !(jx * jx + jy * jy + jz * jz <= _jump * _jump) || !(bx * bx + by * by + bz * bz <= _jump * _jump) || turn < TurnJump)
        {
            _time = time;
            Rest(anchor);
            for (int i = 0; i < 12; i++) b[i] = body[i % 3];
            return;
        }
        b[3] = body[0]; b[4] = body[1]; b[5] = body[2];
        _time = time;
        _acc += dt;
        int steps = (int)Math.Floor(_acc / _step);
        _acc -= steps * _step;
        // Each sub-step takes the anchor where it was at that sub-step's own time in this frame (the clock runs _acc behind), so it
        // moves at its real speed whatever the frame times. Past MaxSteps, the frame's start is only followed.
        int skip = Math.Max(0, steps - MaxSteps);
        for (int k = Math.Max(skip, 1); k <= steps; k++)
        {
            double f = 1 - (_acc + (steps - k) * _step) / dt;
            _f = f;
            _sub[0] = _from[0] + (_cur[0] - _from[0]) * f;
            _sub[1] = _from[1] + (_cur[1] - _from[1]) * f;
            _sub[2] = _from[2] + (_cur[2] - _from[2]) * f;
            Slerp(_from, _cur, f, _sub);
            for (int i = 0; i < 3; i++) b[6 + i] = b[i] + (b[3 + i] - b[i]) * f;
            if (k == skip) { if (_asleep) Sleeping(); else Follow(); }
            else
            {
                Track();
                if (_asleep && !Woken()) Sleeping();
                else Substep();
            }
            Array.Copy(_sub, _last, 7);
            b[9] = b[6]; b[10] = b[7]; b[11] = b[8];
        }
        Array.Copy(_cur, _from, 7);
        Array.Copy(_cap, _capFrom, _capsules * 7);
        b[0] = b[3]; b[1] = b[4]; b[2] = b[5];
        Show();
    }

    // The nodes as shown at the frame's time: the last sub-step ran at the frame's time less what is left in the clock (_acc, up to one
    // sub-step), the anchor then at _last. Drawn there, a chain on a moving anchor would lag it by the anchor's speed times that leftover,
    // which changes every frame (at a run, centimetres from one frame to the next); so each node is carried rigidly with the anchor's move
    // from _last to _cur (_cur * inverse(_last) about the anchor, then its move), as the chain rides with it.
    void Show()
    {
        double ax = _last[3], ay = _last[4], az = _last[5], aw = _last[6];
        double bx = _cur[3], by = _cur[4], bz = _cur[5], bw = _cur[6];
        double dx = bw * -ax + bx * aw + by * -az - bz * -ay;
        double dy = bw * -ay - bx * -az + by * aw + bz * -ax;
        double dz = bw * -az + bx * -ay - by * -ax + bz * aw;
        double dw = bw * aw - bx * -ax - by * -ay - bz * -az;
        for (int o = 0; o < _n * 3; o += 3)
        {
            Rotate(dx, dy, dz, dw, _p[o] - _last[0], _p[o + 1] - _last[1], _p[o + 2] - _last[2], _t, 0);
            _shown[o] = _cur[0] + _t[0];
            _shown[o + 1] = _cur[1] + _t[1];
            _shown[o + 2] = _cur[2] + _t[2];
        }
    }

    // A sleeping chain wakes (false: it sleeps on) when the anchor's followed acceleration or turn rate passes the wake bounds, the
    // anchor leaves the place where the chain fell asleep, or a capsule has moved SleepMove in the chain's frame; it goes on from where
    // it was held, its velocities followed all along.
    bool Woken()
    {
        RestTurn(_sub);
        bool moved = _accel > _wakeAccel || Turn(_last, _sub) > _wakeSpin * _step || Turn(_sleepAt, _sub) > WakeMargin * SleepTurn || Away(_sleepAt) > _sleepRange;
        for (int c = 0; c < _capsules * 7 && !moved; c += 7)
        {
            // A capsule the chain rested against wakes it once it moves SleepBand, the rest SleepMove: held on, a hem pressed on a leg
            // stays where the leg had it and drops back the whole way at once when it wakes (a centimetre in one frame in an idle sway).
            double limit = _capNear[c / 7] ? _sleepBand : _sleepMove;
            for (int e = 0; e < 6 && !moved; e += 3)
            {
                InChain(_cap, c + e);
                double x = _t[0] - _capSleep[c + e], y = _t[1] - _capSleep[c + e + 1], z = _t[2] - _capSleep[c + e + 2];
                moved = x * x + y * y + z * z > limit * limit;
            }
        }
        // A capsule that has come SleepBand into a held node wakes it too: held on, the node would sink in up to SleepMove and be thrown
        // out in one sub-step on waking.
        if (_collide && !moved)
        {
            for (int c = 0; c < _capsules * 7; c++) _capSub[c] = _capFrom[c] + (_cap[c] - _capFrom[c]) * _f;
            for (int c = 0; c < _capsules && !moved; c++) moved = Inside(c * 7, _sleepBand);
        }
        if (!moved) return false;
        _asleep = false;
        _calm = 0;
        return true;
    }

    // A sleeping chain: every node where it fell asleep in the chain's frame (_sleepRel) against its strand's root, moved there from
    // where it was (its speed that move); roots at the anchor. Held against the root rather than the anchor's place, a strand carried by
    // the anchor's pitch or roll (which moves its root, not the upright chain's frame) keeps its pieces' lengths and bends, so waking
    // finds no stretch to take out in one sub-step.
    void Sleeping()
    {
        RestTurn(_sub);
        for (int i = 0; i < _n; i++)
        {
            int o = i * 3;
            if (_parent[i] < 0)
            {
                RootAt(o);
                _p[o] = _q[o] = _t[0]; _p[o + 1] = _q[o + 1] = _t[1]; _p[o + 2] = _q[o + 2] = _t[2];
                continue;
            }
            int r = _rootOf[i] * 3;
            var q = TurnOf(_rootOf[i]);
            Rotate(q[0], q[1], q[2], q[3], _sleepRel[r], _sleepRel[r + 1], _sleepRel[r + 2], _t, 0);
            double x = _p[r] - _t[0], y = _p[r + 1] - _t[1], z = _p[r + 2] - _t[2];
            q = TurnOf(i);
            Rotate(q[0], q[1], q[2], q[3], _sleepRel[o], _sleepRel[o + 1], _sleepRel[o + 2], _t, 0);
            _q[o] = _p[o]; _q[o + 1] = _p[o + 1]; _q[o + 2] = _p[o + 2];
            _p[o] = x + _t[0]; _p[o + 1] = y + _t[1]; _p[o + 2] = z + _t[2];
        }
    }

    // Node i (o = 3i) in the chain's frame (the anchor's place, the turn TurnOf(i); RestTurn done for _sub) into _t[0..2].
    void InChain(int i, int o)
    {
        var q = TurnOf(i);
        Rotate(-q[0], -q[1], -q[2], q[3], _p[o] - _sub[0], _p[o + 1] - _sub[1], _p[o + 2] - _sub[2], _t, 0);
    }

    // How far (m) the anchor is from where it was in pose a.
    double Away(double[] a) => Math.Sqrt((_sub[0] - a[0]) * (_sub[0] - a[0]) + (_sub[1] - a[1]) * (_sub[1] - a[1]) + (_sub[2] - a[2]) * (_sub[2] - a[2]));

    // The angle (rad) of the turn from pose a to pose b.
    static double Turn(double[] a, double[] b) => Turn(a, 3, b, 3);
    static double Turn(double[] a, int i, double[] b, int j) => 2 * Math.Acos(Math.Min(Math.Abs(a[i] * b[j] + a[i + 1] * b[j + 1] + a[i + 2] * b[j + 2] + a[i + 3] * b[j + 3]), 1));

    // The point x[o..o+2] in the chain's frame (the anchor's place, the turn _rq; RestTurn done for _sub) into _t[0..2].
    void InChain(double[] x, int o) => Rotate(-_rq[0], -_rq[1], -_rq[2], _rq[3], x[o] - _sub[0], x[o + 1] - _sub[1], x[o + 2] - _sub[2], _t, 0);

    // The anchor's and the body's velocities followed at the pace Smooth: what they do faster than that (frame times between 6 and 20
    // ms, a body moved in physics steps, an anchor read a frame apart from the body) is no motion a chain swings with, so the whole chain
    // is carried rigidly with it. Seeded with the first move after the chain was put at rest. _accel: the followed acceleration.
    void Track()
    {
        double[] bd = _body, v = _vel;
        double ax = _sub[0] - _last[0], ay = _sub[1] - _last[1], az = _sub[2] - _last[2];
        double ex0 = bd[6] - bd[9], ey0 = bd[7] - bd[10], ez0 = bd[8] - bd[11];
        double k0 = _seeded ? _follow : 1;
        _velLast[0] = v[0]; _velLast[1] = v[1]; _velLast[2] = v[2];
        // Two first-order followers in a row (v[6..11] then v[0..5]): frame-rate wobble falls off with the square of its rate.
        v[6] += (ax / _step - v[6]) * k0; v[7] += (ay / _step - v[7]) * k0; v[8] += (az / _step - v[8]) * k0;
        v[9] += (ex0 / _step - v[9]) * k0; v[10] += (ey0 / _step - v[10]) * k0; v[11] += (ez0 / _step - v[11]) * k0;
        for (int c = 0; c < 6; c++) v[c] += (v[c + 6] - v[c]) * k0;
        double gx = v[0] - _velLast[0], gy = v[1] - _velLast[1], gz = v[2] - _velLast[2];
        _accel = _seeded ? Math.Sqrt(gx * gx + gy * gy + gz * gz) / _step : 0;
        _seeded = true;
    }

    // A root's place at the sub-step's anchor pose into _t[0..2].
    void RootAt(int o)
    {
        Rotate(_sub[3], _sub[4], _sub[5], _sub[6], _dir[o], _dir[o + 1], _dir[o + 2], _t, 0);
        _t[0] += _sub[0]; _t[1] += _sub[1]; _t[2] += _sub[2];
    }

    // Moves every node rigidly with the anchor's move from _last to _sub: rotation _sub * inverse(_last) about the anchor, then its move.
    void Follow()
    {
        double ax = _last[3], ay = _last[4], az = _last[5], aw = _last[6];
        double bx = _sub[3], by = _sub[4], bz = _sub[5], bw = _sub[6];
        double dx = bw * -ax + bx * aw + by * -az - bz * -ay;
        double dy = bw * -ay - bx * -az + by * aw + bz * -ax;
        double dz = bw * -az + bx * -ay - by * -ax + bz * aw;
        double dw = bw * aw - bx * -ax - by * -ay - bz * -az;
        for (int i = 0; i < _n; i++)
        {
            int o = i * 3;
            if (_parent[i] < 0)
            {
                RootAt(o);
                _p[o] = _q[o] = _t[0]; _p[o + 1] = _q[o + 1] = _t[1]; _p[o + 2] = _q[o + 2] = _t[2];
                continue;
            }
            Carried(_p, o, dx, dy, dz, dw);
            Carried(_q, o, dx, dy, dz, dw);
        }
    }

    // One sub-step from the anchor's pose _last to _sub.
    void Substep()
    {
        double[] v = _vel;
        double ax = _sub[0] - _last[0], ay = _sub[1] - _last[1], az = _sub[2] - _last[2];
        // The chain rides along with (1 - Inertia) of the body's move, the excess over BodyLimit whole, plus the anchor's fast wobble.
        double carry = _carry, speed = Math.Sqrt(v[3] * v[3] + v[4] * v[4] + v[5] * v[5]);
        if (speed > _bodyLimit) carry += (1 - carry) * (1 - _bodyLimit / speed);
        double cx = (v[3] * carry - v[0]) * _step + ax, cy = (v[4] * carry - v[1]) * _step + ay, cz = (v[5] * carry - v[2]) * _step + az;
        // Settling after being put at rest: the chain's own speed is let in over Settle, and until then it rides along with that much
        // more of the anchor's move and turn.
        double settle = _settle;
        _settle = Math.Min(_settle + _step / Settle, 1);
        cx = ax + (cx - ax) * settle; cy = ay + (cy - ay) * settle; cz = az + (cz - az) * settle;
        // The anchor's move this sub-step in that riding frame (its followed move against the riding one). Verlet there: a node's move
        // against the anchor's loses drag (the chain's own friction, so walking at a steady speed drags nothing) and is capped at MaxSpeed.
        double mx = ax - cx, my = ay - cy, mz = az - cz;
        _m[0] = mx; _m[1] = my; _m[2] = mz;
        double cap = _maxSpeed * _step;
        // The anchor's turn this sub-step (_sub * inverse(_last)): the share beyond TurnLimit carries every node round the anchor rigidly,
        // speed and all, and the nodes near the roots ride along with RootFollow of the rest.
        double qx = _last[3], qy = _last[4], qz = _last[5], qw = _last[6], sx = _sub[3], sy = _sub[4], sz = _sub[5], sw = _sub[6];
        double dx = sw * -qx + sx * qw + sy * -qz - sz * -qy, dy = sw * -qy - sx * -qz + sy * qw + sz * -qx;
        double dz = sw * -qz + sx * -qy - sy * -qx + sz * qw, dw = sw * qw - sx * -qx - sy * -qy - sz * -qz;
        if (dw < 0) { dx = -dx; dy = -dy; dz = -dz; dw = -dw; }
        double turn = 2 * Math.Acos(Math.Min(dw, 1));
        double beyond = _turnLimit > 0 && turn > _turnLimit * _step ? 1 - _turnLimit * _step / turn : 0;
        beyond = 1 - (1 - beyond) * settle;
        for (int i = 0; i < _n; i++)
        {
            int o = i * 3;
            if (_parent[i] < 0)
            {
                // Pinned: its own move this sub-step (in the riding frame) is what the first pieces below it bend against.
                RootAt(o);
                _rm[o] = _t[0] - _p[o] - cx; _rm[o + 1] = _t[1] - _p[o + 1] - cy; _rm[o + 2] = _t[2] - _p[o + 2] - cz;
                _p[o] = _q[o] = _t[0]; _p[o + 1] = _q[o + 1] = _t[1]; _p[o + 2] = _q[o + 2] = _t[2];
                continue;
            }
            _o[o] = _p[o]; _o[o + 1] = _p[o + 1]; _o[o + 2] = _p[o + 2];
            double share = beyond + (1 - beyond) * _rootShare[i];
            if (share > 0 && turn > 1e-12)
            {
                // That share of the turn (normalised lerp from no turn: the turn of a sub-step is small) about the anchor's place.
                double hx = dx * share, hy = dy * share, hz = dz * share, hw = 1 - share + dw * share;
                double hl = Math.Sqrt(hx * hx + hy * hy + hz * hz + hw * hw);
                hx /= hl; hy /= hl; hz /= hl; hw /= hl;
                TurnAbout(_p, o, hx, hy, hz, hw);
                TurnAbout(_q, o, hx, hy, hz, hw);
            }
            double rx = _p[o] - _q[o] - mx, ry = _p[o + 1] - _q[o + 1] - my, rz = _p[o + 2] - _q[o + 2] - mz;
            double r = Math.Sqrt(rx * rx + ry * ry + rz * rz);
            // The share carried whole keeps none of its swing against the anchor either (a sleeve on an elbow swept round by a fast
            // turn of the body goes round with it); while settling, none at first.
            double keep = _keep * Math.Exp(-_swingDrag * r) * (1 - beyond);
            rx *= keep; ry *= keep; rz *= keep; r *= keep;
            if (r > cap)
            {
                double k = cap / r;
                rx *= k; ry *= k; rz *= k;
            }
            _p[o] += cx; _p[o + 1] += cy; _p[o + 2] += cz;
            _q[o] = _p[o]; _q[o + 1] = _p[o + 1]; _q[o + 2] = _p[o + 2];
            _p[o] += mx + rx;
            _p[o + 1] += my + ry - _gravity;
            _p[o + 2] += mz + rz;
        }
        Array.Clear(_touch, 0, _n);
        for (int b = 0; b < _boxes; b++)
        {
            int o = b * 15;
            Rotate(_sub[3], _sub[4], _sub[5], _sub[6], _box[o], _box[o + 1], _box[o + 2], _world, o);
            _world[o] += _sub[0]; _world[o + 1] += _sub[1]; _world[o + 2] += _sub[2];
            for (int j = 0; j < 3; j++)
                Rotate(_sub[3], _sub[4], _sub[5], _sub[6], _box[o + 3 + j * 3], _box[o + 4 + j * 3], _box[o + 5 + j * 3], _world, o + 3 + j * 3);
            _world[o + 12] = _box[o + 12]; _world[o + 13] = _box[o + 13]; _world[o + 14] = _box[o + 14];
        }
        for (int c = 0; c < _capsules * 7; c++) _capSub[c] = _capFrom[c] + (_cap[c] - _capFrom[c]) * _f;
        if (_bend > 0 || _restore > 0 || _limited || _tethered) RestTurn(_sub);
        if (_bend > 0 || _restore > 0) Bend(mx, my, mz);
        // The lengths, the angle limits and the colliders together, a few times over: a limit moves the piece above too, so it is
        // solved with the rest rather than once before them, on both sides of the lengths, so a strand loaded onto its limits (a
        // tail held out level) stays on them instead of sagging past them by what one pass leaves.
        for (int it = 0; it < _iterations; it++)
        {
            if (_limited) Limits();
            for (int pass = 0; pass < _passes; pass++)
                for (int i = 0; i < _n; i++)
                {
                    if (_parent[i] < 0) continue;
                    Hold(_parent[i] * 3, i * 3, _len[i], _w[_parent[i]], _w[i], 1);
                }
            for (int k = 0; k < _sideLen.Length; k++)
                Hold(_side[k * 2] * 3, _side[k * 2 + 1] * 3, _sideLen[k], _w[_side[k * 2]], _w[_side[k * 2 + 1]], SideStiffness);
            if (_limited) Limits();
            if (_collide)
            {
                for (int b = 0; b < _boxes; b++) PushOutOfBox(b * 15);
                for (int c = 0; c < _capsules; c++) PushOutOfCapsule(c * 7);
            }
        }
        if (_tethered) Tether();
        // Last, down from the roots: no piece longer than its length and a rigid one exactly its length (the chain's pull; the length
        // passes leave little to take out).
        for (int i = 0; i < _n; i++)
        {
            if (_parent[i] < 0) continue;
            int o = i * 3, a = _parent[i] * 3;
            double rest = _len[i];
            double ex = _p[o] - _p[a], ey = _p[o + 1] - _p[a + 1], ez = _p[o + 2] - _p[a + 2];
            double len = Math.Sqrt(ex * ex + ey * ey + ez * ez);
            if (len < 1e-9 || (len <= rest && !_rigid[i])) continue;
            double k = rest / len;
            Move(o, _p[a] + ex * k - _p[o], _p[a + 1] + ey * k - _p[o + 1], _p[a + 2] + ez * k - _p[o + 2], CalmLength);
        }
        // The body's capsules have the last word: a strand may stretch a little round a leg for a sub-step, never sink into it.
        if (_collide)
            for (int c = 0; c < _capsules; c++) PushOutOfCapsule(c * 7);
        Rested(turn);
    }

    // Counts how long the chain has stayed in place riding its anchor (settled, the anchor within SleepRange and every node within its
    // band of where they were when the count began) and puts it to sleep after SleepTime: velocities zero, the wake bounds taken from
    // the most the anchor accelerated and turned meanwhile, the nodes and capsules noted in the chain's frame. Speed against the anchor
    // is not asked: a chain on an anchor in an idle sway swings with it a little for ever and never fell asleep.
    void Rested(double turn)
    {
        if (_settle < 1) { _calm = 0; return; }
        RestTurn(_sub);
        if (_calm == 0)
        {
            for (int i = 0; i < _n; i++)
            {
                if (_parent[i] < 0) continue;
                InChain(i, i * 3);
                _calmRel[i * 3] = _t[0]; _calmRel[i * 3 + 1] = _t[1]; _calmRel[i * 3 + 2] = _t[2];
            }
            _calm = _step;
            _calmAccel = _accel; _calmSpin = turn / _step; _calmTurn = _calmMove = 0;
            Array.Copy(_sub, _calmAt, 7);
            Array.Copy(_rq, _calmRq, 4);
            return;
        }
        double away = Away(_calmAt);
        if (away > _sleepRange || Turn(_calmAt, _sub) > SleepTurn) { _calm = 0; return; }
        _calmMove = Math.Max(_calmMove, away);
        _calmTurn = Math.Max(_calmTurn, Turn(_calmRq, 0, _rq, 0));
        for (int i = 0; i < _n; i++)
        {
            if (_parent[i] < 0) continue;
            int o = i * 3;
            InChain(i, o);
            double x = _t[0] - _calmRel[o], y = _t[1] - _calmRel[o + 1], z = _t[2] - _calmRel[o + 2];
            double r = Math.Sqrt(_calmRel[o] * _calmRel[o] + _calmRel[o + 1] * _calmRel[o + 1] + _calmRel[o + 2] * _calmRel[o + 2]);
            double band = _sleepBand + _calmMove + _calmTurn * r;
            if (x * x + y * y + z * z > band * band) { _calm = 0; return; }
        }
        _calm += _step;
        _calmAccel = Math.Max(_calmAccel, _accel);
        _calmSpin = Math.Max(_calmSpin, turn / _step);
        if (_calm < SleepTime) return;
        _asleep = true;
        _wakeAccel = Math.Max(_sleepAccel, WakeMargin * _calmAccel);
        _wakeSpin = Math.Max(SleepSpin, WakeMargin * _calmSpin);
        Array.Copy(_p, _q, _n * 3);
        Array.Copy(_sub, _sleepAt, 7);
        for (int i = 0; i < _n; i++)
        {
            InChain(i, i * 3);
            _sleepRel[i * 3] = _t[0]; _sleepRel[i * 3 + 1] = _t[1]; _sleepRel[i * 3 + 2] = _t[2];
        }
        for (int c = 0; c < _capsules * 7; c += 7)
        {
            for (int e = 0; e < 6; e += 3)
            {
                InChain(_cap, c + e);
                _capSleep[c + e] = _t[0]; _capSleep[c + e + 1] = _t[1]; _capSleep[c + e + 2] = _t[2];
            }
            _capNear[c / 7] = _collide && Inside(c, -_sleepBand);
        }
    }

    // No node strays further than its tether out from the anchor's vertical and up beyond where the bound shape carried by the anchor
    // puts it (_b, built down from the roots): one further is pulled TetherPull of the way back. Only out and up: cloth bound sticking
    // out (a sleeve in the bind pose's A) still falls in and down to hanging. A node a collider pushed this sub-step is left to it (a
    // hem held out over a raised knee is not pulled into the leg).
    void Tether()
    {
        for (int i = 0; i < _n; i++)
        {
            int o = i * 3, a = _parent[i] * 3;
            if (a < 0) { _b[o] = _p[o]; _b[o + 1] = _p[o + 1]; _b[o + 2] = _p[o + 2]; continue; }
            var q = TurnOf(i);
            Rotate(q[0], q[1], q[2], q[3], _dir[o], _dir[o + 1], _dir[o + 2], _t, 0);
            _b[o] = _b[a] + _t[0] * _len[i]; _b[o + 1] = _b[a + 1] + _t[1] * _len[i]; _b[o + 2] = _b[a + 2] + _t[2] * _len[i];
            if (_touch[i]) continue;
            double x = _p[o] - _sub[0], z = _p[o + 2] - _sub[2], bx = _b[o] - _sub[0], bz = _b[o + 2] - _sub[2];
            double r = Math.Sqrt(x * x + z * z), side = Math.Max(r - Math.Sqrt(bx * bx + bz * bz), 0), up = Math.Max(_p[o + 1] - _b[o + 1], 0);
            double far = Math.Sqrt(side * side + up * up), over = far - _tether[i];
            if (over <= 0) continue;
            double k = over * TetherPull / far, s = r > 1e-9 ? -side * k / r : 0;
            Move(o, x * s, -up * k, z * s, CalmTether);
        }
    }

    // Moves node o by (x, y, z). The part of it that only undoes the node's own move this sub-step against the anchor's (a constraint
    // stopping it) takes that move away whole; of the part that pushes it further, `calm` is kept out of the speed (its previous
    // position moves with it), so a correction stops a node without throwing it on, and a load held by a constraint leaves no speed.
    void Move(int o, double x, double y, double z, double calm)
    {
        double d2 = x * x + y * y + z * z;
        if (calm > 0 && d2 > 1e-24)
        {
            double d = Math.Sqrt(d2);
            double back = -((_p[o] - _q[o] - _m[0]) * x + (_p[o + 1] - _q[o + 1] - _m[1]) * y + (_p[o + 2] - _q[o + 2] - _m[2]) * z) / d;
            double k = calm * (d - Math.Clamp(back, 0, d)) / d;
            _q[o] += x * k; _q[o + 1] += y * k; _q[o + 2] += z * k;
        }
        _p[o] += x; _p[o + 1] += y; _p[o + 2] += z;
    }

    // x = the anchor's place before + h * (x - that place), for the node at `o` of `x`.
    void TurnAbout(double[] x, int o, double hx, double hy, double hz, double hw)
    {
        Rotate(hx, hy, hz, hw, x[o] - _last[0], x[o + 1] - _last[1], x[o + 2] - _last[2], _t, 0);
        x[o] = _last[0] + _t[0];
        x[o + 1] = _last[1] + _t[1];
        x[o + 2] = _last[2] + _t[2];
    }

    // The bend's target of node i's piece (a, o its top and own offsets, g the top of the piece above or below 0 under a root), unit,
    // into (tx, ty, tz): the first piece's bound direction carried by the anchor, a piece below another the straight continuation of the
    // piece above, a piece bound at an angle that angle turned with the piece above. False when the piece above has no length.
    bool Aim(int i, int a, int o, int g, out double tx, out double ty, out double tz)
    {
        if (g < 0)
        {
            var q = TurnOf(i);
            Rotate(q[0], q[1], q[2], q[3], _dir[o], _dir[o + 1], _dir[o + 2], _t, 0);
            tx = _t[0]; ty = _t[1]; tz = _t[2];
            return true;
        }
        tx = _p[a] - _p[g]; ty = _p[a + 1] - _p[g + 1]; tz = _p[a + 2] - _p[g + 2];
        double len = Math.Sqrt(tx * tx + ty * ty + tz * tz);
        if (len < 1e-9) return false;
        tx /= len; ty /= len; tz /= len;
        if (!_straight[i]) TurnedLike(a, o, ref tx, ref ty, ref tz);
        return true;
    }

    // The bend once per sub-step, top down: a damped spring toward the bend's target and the restore spring toward the bound shape
    // carried by the anchor, both shared between the node and the one above.
    void Bend(double mx, double my, double mz)
    {
        for (int i = 0; i < _n; i++)
        {
            int a = _parent[i];
            if (a < 0) continue;
            int o = i * 3, g = _parent[a];
            a *= 3;
            if (g >= 0) g *= 3;
            if (!Aim(i, a, o, g, out double tx, out double ty, out double tz)) continue;
            var q = TurnOf(i);
            double rest = _len[i];
            double k = _bendK[i], d = _bendD[i];
            if (k > 0 || d > 0)
            {
                // The node's move this sub-step against the node above's (below a root, the root's move with gravity's).
                double ux = g < 0 ? _rm[a] : _p[a] - _q[a], uy = g < 0 ? _rm[a + 1] - _gravity : _p[a + 1] - _q[a + 1], uz = g < 0 ? _rm[a + 2] : _p[a + 2] - _q[a + 2];
                Share(a, o, (_p[a] + tx * rest - _p[o]) * k - (_p[o] - _q[o] - ux) * d,
                    (_p[a + 1] + ty * rest - _p[o + 1]) * k - (_p[o + 1] - _q[o + 1] - uy) * d,
                    (_p[a + 2] + tz * rest - _p[o + 2]) * k - (_p[o + 2] - _q[o + 2] - uz) * d, CalmBend);
            }
            if (_restore > 0 && g >= 0)
            {
                Rotate(q[0], q[1], q[2], q[3], _dir[o], _dir[o + 1], _dir[o + 2], _t, 0);
                Share(a, o, (_p[a] + _t[0] * rest - _p[o]) * _restore, (_p[a + 1] + _t[1] * rest - _p[o + 1]) * _restore, (_p[a + 2] + _t[2] * rest - _p[o + 2]) * _restore, 0);
            }
        }
    }

    // The angle limits, top down, before and after the lengths in each iteration: each piece kept within its limit round the
    // bend's target taken from where the piece above is now.
    void Limits()
    {
        for (int i = 0; i < _n; i++)
        {
            int a = _parent[i];
            if (a < 0 || _limitKind[i] < 0) continue;
            int o = i * 3, g = _parent[a];
            a *= 3;
            if (g >= 0) g *= 3;
            if (_limitKind[i] == OwnCone) { if (Aim(i, a, o, g, out double tx, out double ty, out double tz)) Limit(a, o, _cosLimit[i], _sinLimit[i], tx, ty, tz); }
            else Shaped(i, a, o, g);
        }
    }

    // The turn the bound shape is carried by (into _rq): the anchor's whole turn in `pose`, or for an upright chain only its turn about
    // the world's vertical since the shape was bound (the twist about Y of the anchor's turn since then), so cloth bound hanging keeps
    // hanging when the limb or the hips it hangs from pitch or roll.
    void RestTurn(double[] pose)
    {
        double x = pose[3], y = pose[4], z = pose[5], w = pose[6];
        _fq[0] = x; _fq[1] = y; _fq[2] = z; _fq[3] = w;
        if (_upright)
        {
            // d = pose * inverse(bound); its twist about Y is (0, d.y, 0, d.w) normalised; _rq = twist * bound.
            double bx = -_bound[0], by = -_bound[1], bz = -_bound[2], bw = _bound[3];
            double dy = w * by + y * bw + z * bx - x * bz, dw = w * bw - x * bx - y * by - z * bz;
            double l = Math.Sqrt(dy * dy + dw * dw);
            if (l < 1e-9) { dy = 0; dw = 1; } else { dy /= l; dw /= l; }
            double qx = _bound[0], qy = _bound[1], qz = _bound[2], qw = _bound[3];
            x = dw * qx + dy * qz; y = dw * qy + dy * qw; z = dw * qz - dy * qx; w = dw * qw - dy * qy;
        }
        _rq[0] = x; _rq[1] = y; _rq[2] = z; _rq[3] = w;
    }

    // The turn node i's bound shape is carried by: for a held joint (a limit of 0: a model's joint welded to the bone above, which a
    // collider may still push aside) the anchor's whole turn, so it rides along as modelled when the anchor pitches; else _rq.
    double[] TurnOf(int i) => _held[i] ? _fq : _rq;

    // Moves node o by (x, y, z) against node a, shared by their weights: o its share, a the rest the other way (a root none). The pull
    // between them is equal and opposite, as a joint's spring is; pulling the child alone kept feeding a swing against the colliders.
    void Share(int a, int o, double x, double y, double z, double calm)
    {
        double wo = _w[o / 3], wa = _w[a / 3], so = wo / (wo + wa), sa = wa / (wo + wa);
        Move(o, x * so, y * so, z * so, calm);
        if (sa > 0) Move(a, -x * sa, -y * sa, -z * sa, calm);
    }

    // The bound direction of node o turned by the shortest turn that takes its parent's bound direction onto the parent's current
    // one (t, unit, world) into t. Both bound directions are in the anchor's frame: taken into the world first.
    void TurnedLike(int a, int o, ref double tx, ref double ty, ref double tz)
    {
        var q = TurnOf(o / 3);
        Rotate(q[0], q[1], q[2], q[3], _dir[a], _dir[a + 1], _dir[a + 2], _t, 3);
        Rotate(q[0], q[1], q[2], q[3], _dir[o], _dir[o + 1], _dir[o + 2], _t, 6);
        double vx = _t[6], vy = _t[7], vz = _t[8];
        if (!Arc(_t[3], _t[4], _t[5], tx, ty, tz, ref vx, ref vy, ref vz)) return; // folded back: aim along the parent
        tx = vx; ty = vy; tz = vz;
    }

    // Turns v by the shortest turn that takes the unit r onto the unit t; false (v untouched) when they point opposite ways.
    static bool Arc(double rx, double ry, double rz, double tx, double ty, double tz, ref double vx, ref double vy, ref double vz)
    {
        double c = rx * tx + ry * ty + rz * tz;
        if (c < -0.999999) return false;
        double kx = ry * tz - rz * ty, ky = rz * tx - rx * tz, kz = rx * ty - ry * tx;
        double kv = (kx * vx + ky * vy + kz * vz) / (1 + c);
        double x = vx * c + (ky * vz - kz * vy) + kx * kv;
        double y = vy * c + (kz * vx - kx * vz) + ky * kv;
        double z = vz * c + (kx * vy - ky * vx) + kz * kv;
        vx = x; vy = y; vz = z;
        return true;
    }

    // Keeps the piece a -> o (offsets) of node i within its own shaped limit (ChainLimit, VRMC_springBone_limit's rules): the limit's
    // frame bound in the anchor's frame, carried as the piece's bound direction is (by the bound shape's turn, then for a piece below
    // another by the shortest turn that takes the piece above's bound direction onto where it points now; g is that piece's top, or
    // below 0 under a root). In the frame (X the axis, Y the centre, Z = X x Y) the piece's direction is clamped as a cone, a hinge (put
    // into the Y-Z plane first) or spherical (pitch atan2(z, y), yaw asin(x)), at its current length.
    void Shaped(int i, int a, int o, int g)
    {
        double ex = _p[o] - _p[a], ey = _p[o + 1] - _p[a + 1], ez = _p[o + 2] - _p[a + 2];
        double len = Math.Sqrt(ex * ex + ey * ey + ez * ez);
        if (len < 1e-9) return;
        ex /= len; ey /= len; ez /= len;
        int f = i * 6;
        var q = TurnOf(i);
        Rotate(q[0], q[1], q[2], q[3], _limitFrame[f], _limitFrame[f + 1], _limitFrame[f + 2], _t, 9);
        Rotate(q[0], q[1], q[2], q[3], _limitFrame[f + 3], _limitFrame[f + 4], _limitFrame[f + 5], _t, 12);
        double cx = _t[9], cy = _t[10], cz = _t[11], xx = _t[12], xy = _t[13], xz = _t[14];
        if (g >= 0)
        {
            double px = _p[a] - _p[g], py = _p[a + 1] - _p[g + 1], pz = _p[a + 2] - _p[g + 2];
            double pl = Math.Sqrt(px * px + py * py + pz * pz);
            if (pl > 1e-9)
            {
                Rotate(q[0], q[1], q[2], q[3], _dir[a], _dir[a + 1], _dir[a + 2], _t, 3);
                if (Arc(_t[3], _t[4], _t[5], px / pl, py / pl, pz / pl, ref cx, ref cy, ref cz))
                    Arc(_t[3], _t[4], _t[5], px / pl, py / pl, pz / pl, ref xx, ref xy, ref xz);
            }
        }
        double zx = xy * cz - xz * cy, zy = xz * cx - xx * cz, zz = xx * cy - xy * cx;
        double lx = ex * xx + ey * xy + ez * xz, ly = ex * cx + ey * cy + ez * cz, lz = ex * zx + ey * zy + ez * zz;
        double cos = _cosLimit[i], sin = _sinLimit[i];
        switch ((ChainLimitKind)_limitKind[i])
        {
            case ChainLimitKind.Cone:
                {
                    if (ly >= cos) return;
                    double h = Math.Sqrt(lx * lx + lz * lz);
                    if (h < 1e-9) { lx = 0; lz = 1; h = 1; } // straight back: its +Z side
                    lx = lx / h * sin; lz = lz / h * sin; ly = cos;
                    break;
                }
            case ChainLimitKind.Hinge:
                {
                    double h = Math.Sqrt(ly * ly + lz * lz);
                    if (h < 1e-9) { ly = 1; lz = 0; } // along the axis: the centre
                    else { ly /= h; lz /= h; }
                    lx = 0;
                    if (ly < cos) { ly = cos; lz = lz < 0 ? -sin : sin; }
                    break;
                }
            default:
                {
                    double pitch = ly * ly + lz * lz < 1e-18 ? 0 : Math.Atan2(lz, ly), yaw = Math.Asin(Math.Clamp(lx, -1, 1));
                    double most = Math.Acos(cos);
                    if (Math.Abs(pitch) <= most && Math.Abs(yaw) <= _yawLimit[i]) return;
                    pitch = Math.Clamp(pitch, -most, most);
                    yaw = Math.Clamp(yaw, -_yawLimit[i], _yawLimit[i]);
                    lx = Math.Sin(yaw); ly = Math.Cos(yaw) * Math.Cos(pitch); lz = Math.Cos(yaw) * Math.Sin(pitch);
                    break;
                }
        }
        Pull(a, o, len, ex, ey, ez, xx * lx + cx * ly + zx * lz, xy * lx + cy * ly + zy * lz, xz * lx + cz * ly + zz * lz);
    }

    // Keeps the piece a -> o within the angle limit around the unit direction t, at its current length.
    void Limit(int a, int o, double cos, double sin, double tx, double ty, double tz)
    {
        double ex = _p[o] - _p[a], ey = _p[o + 1] - _p[a + 1], ez = _p[o + 2] - _p[a + 2];
        double len = Math.Sqrt(ex * ex + ey * ey + ez * ez);
        if (len < 1e-9) return;
        double c = (ex * tx + ey * ty + ez * tz) / len;
        if (c >= cos) return;
        // Perpendicular part of the piece, unit; on the cone's edge in that plane.
        double px = ex / len - tx * c, py = ey / len - ty * c, pz = ez / len - tz * c;
        double pl = Math.Sqrt(px * px + py * py + pz * pz);
        if (pl < 1e-9) { px = ty; py = -tx; pz = 0; pl = Math.Sqrt(px * px + py * py); if (pl < 1e-9) { px = 1; pl = 1; } }
        px /= pl; py /= pl; pz /= pl;
        Pull(a, o, len, ex / len, ey / len, ez / len, tx * cos + px * sin, ty * cos + py * sin, tz * cos + pz * sin);
    }

    // The piece a -> o (unit direction u, length len) past its limit, whose edge in that direction is the unit l: within LimitSnap of the
    // edge (a load resting on the limit) put on it; further (a fling) pulled LimitPull of the rest of the angle back toward l, never left
    // more than LimitGive past it; what pushes the node back is mostly kept out of the speed (CalmLimit), so a joint flung onto its
    // limit stops there instead of bouncing off it. The turn is shared between the piece's two nodes by their weights, the node above
    // moved the other way, as a joint's push is equal and opposite: moving the lower node alone fed a strand resting on its limits
    // (every joint of a long strand held to a few degrees) with a push no piece above answered, and it whipped and never came to rest.
    void Pull(int a, int o, double len, double ux, double uy, double uz, double lx, double ly, double lz)
    {
        double c = Math.Clamp(ux * lx + uy * ly + uz * lz, -1, 1);
        double px = ux - lx * c, py = uy - ly * c, pz = uz - lz * c, pl = Math.Sqrt(px * px + py * py + pz * pz);
        double left = pl < 1e-9 ? 0 : Math.Min(Math.Max(Math.Acos(c) - _limitSnap / len, 0) * (1 - LimitPull), LimitGive);
        double ks = pl < 1e-9 ? 0 : Math.Sin(left) / pl, kc = Math.Cos(left);
        Share(a, o, _p[a] + (lx * kc + px * ks) * len - _p[o], _p[a + 1] + (ly * kc + py * ks) * len - _p[o + 1], _p[a + 2] + (lz * kc + pz * ks) * len - _p[o + 2], CalmLimit);
    }

    // Moves nodes a and b (offsets) toward `rest` apart by their weights, `stiffness` of the way.
    void Hold(int a, int b, double rest, double wa, double wb, double stiffness)
    {
        double ex = _p[b] - _p[a], ey = _p[b + 1] - _p[a + 1], ez = _p[b + 2] - _p[a + 2];
        double len = Math.Sqrt(ex * ex + ey * ey + ez * ez);
        double sum = wa + wb;
        if (len < 1e-9 || sum <= 0) return;
        double diff = (len - rest) / (len * sum);
        if (stiffness != 1) diff *= stiffness;
        if (wa > 0) Move(a, ex * diff * wa, ey * diff * wa, ez * diff * wa, CalmLength);
        Move(b, -ex * diff * wb, -ey * diff * wb, -ez * diff * wb, CalmLength);
    }

    void PushOutOfBox(int o)
    {
        for (int i = 0; i < _n; i++)
        {
            if (_parent[i] < 0) continue;
            int v = i * 3;
            double r = _radius[i];
            double rx = _p[v] - _world[o], ry = _p[v + 1] - _world[o + 1], rz = _p[v + 2] - _world[o + 2];
            int axis = -1;
            double best = double.MaxValue, push = 0;
            for (int j = 0; j < 3; j++)
            {
                double l = rx * _world[o + 3 + j * 3] + ry * _world[o + 4 + j * 3] + rz * _world[o + 5 + j * 3];
                double e = _world[o + 12 + j] + r;
                double gap = e - Math.Abs(l);
                if (gap <= 0) { axis = -1; break; }
                if (gap < best) { best = gap; axis = j; push = (l >= 0 ? e : -e) - l; }
            }
            if (axis < 0) continue;
            _touch[i] = true;
            Move(v, _world[o + 3 + axis * 3] * push, _world[o + 4 + axis * 3] * push, _world[o + 5 + axis * 3] * push, CalmCollide);
        }
    }

    // Each capsule not yet fitted gets at most the room the chain at rest leaves it: the nearest node's distance from its axis, less
    // that node's radius (zero or less: it pushes no node at all).
    void Fit()
    {
        for (int c = 0; c < _capsules; c++)
        {
            if (!double.IsNaN(_fit[c])) continue;
            int o = c * 7;
            double ax = _cap[o], ay = _cap[o + 1], az = _cap[o + 2];
            double sx = _cap[o + 3] - ax, sy = _cap[o + 4] - ay, sz = _cap[o + 5] - az;
            double ss = sx * sx + sy * sy + sz * sz, room = double.MaxValue;
            for (int i = 0; i < _n; i++)
            {
                if (_parent[i] < 0) continue;
                int v = i * 3;
                double px = _p[v] - ax, py = _p[v + 1] - ay, pz = _p[v + 2] - az;
                double t = ss > 1e-18 ? Math.Clamp((px * sx + py * sy + pz * sz) / ss, 0, 1) : 0;
                double dx = px - sx * t, dy = py - sy * t, dz = pz - sz * t;
                room = Math.Min(room, Math.Sqrt(dx * dx + dy * dy + dz * dz) - _radius[i]);
            }
            _fit[c] = room;
            _cap[o + 6] = Math.Min(_cap[o + 6], room);
        }
    }

    // Whether a node is more than `depth` inside the capsule at this sub-step.
    bool Inside(int o, double depth)
    {
        double ax = _capSub[o], ay = _capSub[o + 1], az = _capSub[o + 2];
        double sx = _capSub[o + 3] - ax, sy = _capSub[o + 4] - ay, sz = _capSub[o + 5] - az;
        double ss = sx * sx + sy * sy + sz * sz;
        for (int i = 0; i < _n; i++)
        {
            if (_parent[i] < 0) continue;
            int v = i * 3;
            double px = _p[v] - ax, py = _p[v + 1] - ay, pz = _p[v + 2] - az;
            double t = ss > 1e-18 ? Math.Clamp((px * sx + py * sy + pz * sz) / ss, 0, 1) : 0;
            double dx = px - sx * t, dy = py - sy * t, dz = pz - sz * t;
            double r = _capSub[o + 6] + _radius[i] - depth;
            if (r > 0 && dx * dx + dy * dy + dz * dz < r * r) return true;
        }
        return false;
    }

    // Out of the capsule at this sub-step: along the line from the nearest point on its axis.
    void PushOutOfCapsule(int o)
    {
        double ax = _capSub[o], ay = _capSub[o + 1], az = _capSub[o + 2];
        double sx = _capSub[o + 3] - ax, sy = _capSub[o + 4] - ay, sz = _capSub[o + 5] - az;
        double ss = sx * sx + sy * sy + sz * sz;
        for (int i = 0; i < _n; i++)
        {
            if (_parent[i] < 0) continue;
            int v = i * 3;
            double px = _p[v] - ax, py = _p[v + 1] - ay, pz = _p[v + 2] - az;
            double t = ss > 1e-18 ? Math.Clamp((px * sx + py * sy + pz * sz) / ss, 0, 1) : 0;
            double dx = px - sx * t, dy = py - sy * t, dz = pz - sz * t;
            double d2 = dx * dx + dy * dy + dz * dz, r = _capSub[o + 6] + _radius[i];
            if (r <= 0 || d2 >= r * r || d2 < 1e-18) continue;
            double d = Math.Sqrt(d2), k = (r - d) / d;
            _touch[i] = true;
            Move(v, dx * k, dy * k, dz * k, CalmCollide);
        }
    }

    // x = anchor now + d * (x - anchor before), for the node at `o` of `x`.
    void Carried(double[] x, int o, double dx, double dy, double dz, double dw)
    {
        Rotate(dx, dy, dz, dw, x[o] - _last[0], x[o + 1] - _last[1], x[o + 2] - _last[2], _t, 0);
        x[o] = _sub[0] + _t[0];
        x[o + 1] = _sub[1] + _t[1];
        x[o + 2] = _sub[2] + _t[2];
    }

    // ---- math ----

    /// <summary>Position and rotation (unit quaternion) of a matrix whose columns may carry scale.</summary>
    public static void Pose(double[] m, double[] pose)
    {
        pose[0] = m[12]; pose[1] = m[13]; pose[2] = m[14];
        double sx = Math.Sqrt(m[0] * m[0] + m[1] * m[1] + m[2] * m[2]);
        double sy = Math.Sqrt(m[4] * m[4] + m[5] * m[5] + m[6] * m[6]);
        double sz = Math.Sqrt(m[8] * m[8] + m[9] * m[9] + m[10] * m[10]);
        double m00 = m[0] / sx, m10 = m[1] / sx, m20 = m[2] / sx;
        double m01 = m[4] / sy, m11 = m[5] / sy, m21 = m[6] / sy;
        double m02 = m[8] / sz, m12 = m[9] / sz, m22 = m[10] / sz;
        double tr = m00 + m11 + m22, x, y, z, w;
        if (tr > 0)
        {
            double s = 0.5 / Math.Sqrt(tr + 1);
            w = 0.25 / s; x = (m21 - m12) * s; y = (m02 - m20) * s; z = (m10 - m01) * s;
        }
        else if (m00 > m11 && m00 > m22)
        {
            double s = 2 * Math.Sqrt(1 + m00 - m11 - m22);
            w = (m21 - m12) / s; x = 0.25 * s; y = (m01 + m10) / s; z = (m02 + m20) / s;
        }
        else if (m11 > m22)
        {
            double s = 2 * Math.Sqrt(1 + m11 - m00 - m22);
            w = (m02 - m20) / s; x = (m01 + m10) / s; y = 0.25 * s; z = (m12 + m21) / s;
        }
        else
        {
            double s = 2 * Math.Sqrt(1 + m22 - m00 - m11);
            w = (m10 - m01) / s; x = (m02 + m20) / s; y = (m12 + m21) / s; z = 0.25 * s;
        }
        double l = Math.Sqrt(x * x + y * y + z * z + w * w);
        pose[3] = x / l; pose[4] = y / l; pose[5] = z / l; pose[6] = w / l;
    }

    /// <summary>Rotates (vx, vy, vz) by the unit quaternion (x, y, z, w) into o[at..at+2].</summary>
    public static void Rotate(double x, double y, double z, double w, double vx, double vy, double vz, double[] o, int at)
    {
        double cx = y * vz - z * vy, cy = z * vx - x * vz, cz = x * vy - y * vx;
        double ex = y * cz - z * cy, ey = z * cx - x * cz, ez = x * cy - y * cx;
        o[at] = vx + 2 * (w * cx + ex);
        o[at + 1] = vy + 2 * (w * cy + ey);
        o[at + 2] = vz + 2 * (w * cz + ez);
    }

    // The rotation f of the way from a's to b's (poses, quaternion at 3..6) into o[3..6].
    static void Slerp(double[] a, double[] b, double f, double[] o)
    {
        double bx = b[3], by = b[4], bz = b[5], bw = b[6];
        double d = a[3] * bx + a[4] * by + a[5] * bz + a[6] * bw;
        if (d < 0) { d = -d; bx = -bx; by = -by; bz = -bz; bw = -bw; }
        double ka, kb;
        if (d > 0.9995) { ka = 1 - f; kb = f; }
        else
        {
            double th = Math.Acos(d), sn = Math.Sin(th);
            ka = Math.Sin((1 - f) * th) / sn; kb = Math.Sin(f * th) / sn;
        }
        double x = a[3] * ka + bx * kb, y = a[4] * ka + by * kb, z = a[5] * ka + bz * kb, w = a[6] * ka + bw * kb;
        double l = Math.Sqrt(x * x + y * y + z * z + w * w);
        o[3] = x / l; o[4] = y / l; o[5] = z / l; o[6] = w / l;
    }
}
