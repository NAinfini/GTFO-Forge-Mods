using ForgeVisual;

namespace ForgeCore.Tests;

/// <summary>
/// The one chain physics (Visual/Core/ChainPhysics.cs), core algorithm. A charm's rope (the shape ForgeSkin builds: a pinned hanging point,
/// six pieces, a heavier pendant on a rigid arm, gear boxes one of which holds the hanging point) on a moving and turning anchor and a body on
/// part of its path, at uneven frame times with a stall that puts it at rest (it starts again without a jump), then held still, gives the locked node trajectory (checkpoints
/// within 1e-9 m: the same numbers on every platform's maths library). It stays stable: no node faster than the speed cap allows relative to
/// the anchor, a damped rope held still hangs straight again, and carried at a steady walk it hangs straight (drag is the chain's own).
/// Spring bones: a strand bound bent holds its shape under gravity with restore and sags without; a strand held at its bound bend
/// (every joint's limit 0) follows its anchor's whole turn, a capsule pushes it aside and it returns to its bound shape; held still at any facing it comes to rest
/// in the same shape, and strands pressed on body capsules come to rest; the angle limit holds; nodes stay out of a capsule; skirt strands linked side by side stay near their rest spacing; standing idle, skirt and hair go still within a second and fall asleep, and a move wakes them; in an idle sway that never stops they and a long tail held out by small limits still fall asleep, the tail's tip all but still, and a step wakes them; turned 180 degrees in 0.3 s, hair and skirt stay within their tether; a teleport puts the chain at rest instead of flinging it, and a
/// knock-back faster than the body limit does not fling it either.
/// </summary>
internal static class ChainChecks
{
    internal static void Run(Action<bool, string> check)
    {
        const double arm = 0.012;
        var spec = ChainSpec.Charm();
        spec.Radius = 0.001;
        var rope = Charm(spec, 0.05, 6, arm);
        double[] gear = { 0, 0, -1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0.3, 1.1, -0.2, 1 }; // turned a quarter about Y
        var frames = Frames();
        rope.AddBox(frames[0].M, gear, new[] { -0.15, -0.02, -0.02 }, new[] { 0.15, 0.03, 0.02 });
        rope.AddBox(frames[0].M, gear, new[] { 0.02, -0.12, -0.015 }, new[] { 0.06, -0.03, 0.015 });
        var nodes = new List<double[]>();
        foreach (var f in frames) { rope.Update(f.Time, f.M, f.Body); nodes.Add((double[])rope.Nodes.Clone()); }
        check(rope.Boxes == 2, "chain: both gear boxes taken");
        // Checkpoints: the pendant's centre (last node) at frames 60, 119, 200, 239 and the last.
        double[][] locked =
        {
            new[] { 0.4725129291098995, 0.9665206968788738, -0.3170586104071132 },
            new[] { 0.04868907507350648, 1.1081586853645018, -0.42601030448752975 },
            new[] { 0.5018767325156562, 1.0798971721603958, 0.023969421527088995 },
            new[] { 0.1575942974629764, 0.9718551612918703, -0.3257325155214262 },
            new[] { 0.15806574305478738, 0.9718501247406084, -0.3254368388532069 },
        };
        int[] at = { 60, 119, 200, 239, frames.Count - 1 };
        for (int k = 0; k < at.Length; k++)
        {
            var p = nodes[at[k]];
            double d = Math.Max(Math.Abs(p[^3] - locked[k][0]), Math.Max(Math.Abs(p[^2] - locked[k][1]), Math.Abs(p[^1] - locked[k][2])));
            check(d < 1e-9, $"chain: charm trajectory at frame {at[k]} (pendant {p[^3]:R}, {p[^2]:R}, {p[^1]:R})");
        }
        check(nodes.Take(240).Max(x => Math.Abs(x[^3] - x[0])) > 1e-2, "chain: the pendant swings off the straight hang while moving");
        double fastest = 0;
        for (int f = 1; f < frames.Count; f++)
        {
            double dt = frames[f].Time - frames[f - 1].Time;
            if (dt > ChainState.Gap) continue;
            for (int i = 3; i < nodes[f].Length; i += 3)
                fastest = Math.Max(fastest, Math.Sqrt(Enumerable.Range(0, 3).Sum(j => Math.Pow(nodes[f][i + j] - nodes[f][j] - nodes[f - 1][i + j] + nodes[f - 1][j], 2))) / dt);
        }
        check(fastest <= 3 * ChainState.MaxSpeed, $"chain: no node faster than the cap allows relative to the anchor ({fastest:F2} m/s)");
        // The stall put it at rest on a moving, turning anchor: it starts again without a jump (the speed is let in over Settle).
        double restart = 0;
        for (int f = 121; f <= 125; f++)
            for (int i = 3; i < nodes[f].Length; i += 3)
                restart = Math.Max(restart, Math.Sqrt(Enumerable.Range(0, 3).Sum(j => Math.Pow(nodes[f][i + j] - nodes[f][j] - nodes[f - 1][i + j] + nodes[f - 1][j], 2))) / (frames[f].Time - frames[f - 1].Time));
        check(restart < 0.15, $"chain: no jump once put at rest ({restart:F3} m/s against the anchor in the first frames)");

        // Held still without the boxes, damped: back to hanging straight down within a millimetre.
        var free = Charm(new ChainSpec { Damping = 0.9, Weight = 2.5, Stiffness = 0, Radius = 0.001, Collide = false }, 0.05, 12, arm);
        foreach (var f in frames) free.Update(f.Time, f.M, f.Body);
        var n = free.Nodes;
        check(Math.Abs(n[^3] - n[0]) < 1e-3 && Math.Abs(n[^1] - n[2]) < 1e-3 && Math.Abs(n[1] - n[^2] - 0.05 - arm) < 1e-3, "chain: a damped rope held still hangs straight again");

        // Walking (3.5 m/s reached over a second, then two seconds at it), anchor and body together: hangs straight again.
        var walker = Charm(new ChainSpec { Collide = false }, 0.05, 6, arm);
        for (int i = 0; i <= 180; i++)
        {
            double t = i / 60.0, z = t < 1 ? 3.5 * (t * t * t - t * t * t * t / 2) : 3.5 * (t - 0.5);
            walker.Update(t, Moved(0, 1.1, z), new[] { 0, 1.6, z - 0.4 });
        }
        var w = walker.Nodes;
        check(Math.Abs(w[^1] - w[2]) < 2e-3 && Math.Abs(w[^3] - w[0]) < 2e-3, $"chain: walking does not drag the charm ({w[^1] - w[2]:F4} m behind)");

        // Walking at 2.5 m/s with frame times between 6 and 20 ms, the gun and the body read a frame late (stamped with the frame's own
        // time): the charm does not flicker front and back against the gun it hangs on (as drawn: the sub-steps run up to one behind the
        // frame, so a chain shown where the last one left it lags the anchor by its speed times what is left of the frame).
        {
            var stale = Charm(new ChainSpec { Collide = false }, 0.05, 6, arm);
            var rng = new Random(7);
            double t = 0, z = 0, last = double.NaN, moved = 0;
            int count = 0;
            while (t < 6)
            {
                double dt = 0.006 + rng.NextDouble() * 0.014;
                double gun = z + 0.5;
                stale.Update(t + dt, Moved(0.25, 1.3, gun), new[] { 0, 1.6, z }); // the places of the frame before
                t += dt;
                z = 2.5 * t;
                double f = stale.Nodes[^1] - gun;
                if (t > 2 && !double.IsNaN(last)) { moved += Math.Abs(f - last); count++; }
                last = f;
            }
            check(moved / count < 4e-4, $"chain: a charm read a frame late at uneven frame times trails smoothly ({moved / count * 1000:F2} mm a frame)");
        }

        // A strand bound sticking out sideways and bending down (a lock of hair): with restore it holds near that shape held still for
        // two seconds; without, it sags.
        double Sag(double restore)
        {
            var hair = ChainSpec.LongHair();
            hair.Restore = restore;
            hair.Collide = false;
            var shape = new ChainShape();
            int node = shape.AddRoot(0, 0, 0);
            for (int i = 0; i < 5; i++) node = shape.Add(node, 0.04, 1, -0.2 * i, 0);
            var chain = new ChainState(shape, hair);
            for (int i = 0; i <= 120; i++) chain.Update(i / 60.0, Moved(0, 1.6, 0), new[] { 0, 1, 0.0 });
            return 1.6 - chain.Nodes[^2];
        }
        double held = Sag(1), limp = Sag(0);
        check(held < 0.12 && limp > held + 0.05, $"chain: restore holds a bound shape ({held:F3} m drop) that sags without it ({limp:F3} m)");

        // A strand bound bent every which way, held still with the anchor turned to any facing: it comes to rest, in the same shape
        // (turned with it) as facing straight on.
        {
            double[] Settle(double yaw, out double moved)
            {
                var hair = ChainSpec.LongHair();
                hair.Collide = false;
                var shape = new ChainShape();
                int node = shape.AddRoot(0.05, 0, -0.1);
                for (int i = 0; i < 6; i++) node = shape.Add(node, 0.06, 0.4 - 0.15 * i, -1, -0.3 + 0.1 * i);
                var chain = new ChainState(shape, hair);
                double[] before = Array.Empty<double>();
                for (int i = 0; i <= 480; i++)
                {
                    chain.Update(i / 60.0, Turned(yaw, 0, 1.6, 0), new[] { 0, 1, 0.0 });
                    if (i == 420) before = (double[])chain.Nodes.Clone();
                }
                var p = chain.Nodes;
                moved = Largest(p, before);
                double c = Math.Cos(yaw), s = Math.Sin(yaw);
                var back = new double[p.Length]; // turned back to facing straight on
                for (int k = 0; k < p.Length; k += 3) { back[k] = c * p[k] - s * p[k + 2]; back[k + 1] = p[k + 1]; back[k + 2] = s * p[k] + c * p[k + 2]; }
                return back;
            }
            var straight = Settle(0, out double still);
            double off = 0;
            foreach (double yaw in new[] { Math.PI / 2, Math.PI, -Math.PI / 2, 0.7 })
            {
                off = Math.Max(off, Largest(Settle(yaw, out double moved), straight));
                still = Math.Max(still, moved);
            }
            check(still < 1e-5 && off < 1e-5, $"chain: held still at any facing it rests ({still * 1000:F3} mm in the last second) in the same shape ({off * 1000:F3} mm off)");
        }

        // Strands pressed on a shoulder and the head (light, holding their style), held still: they come to rest.
        {
            var hair = ChainSpec.LongHair();
            hair.Gravity = 0.05;
            var shape = new ChainShape();
            for (int k = 0; k < 3; k++)
            {
                int node = shape.AddRoot(-0.06 + 0.06 * k, 0, -0.1);
                for (int i = 0; i < 6; i++) node = shape.Add(node, 0.07, 0, -1, 0.1);
            }
            var chain = new ChainState(shape, hair) { Capsules = 2 };
            double[] before = Array.Empty<double>();
            for (int i = 0; i <= 480; i++)
            {
                chain.SetCapsule(0, -0.2, 1.3, -0.12, 0.2, 1.3, -0.12, 0.09);
                chain.SetCapsule(1, 0, 1.6, 0, 0, 1.6, 0, 0.1);
                chain.Update(i / 60.0, Moved(0, 1.6, 0), new[] { 0, 1, 0.0 });
                if (i == 420) before = (double[])chain.Nodes.Clone();
            }
            double moved = Largest(chain.Nodes, before);
            check(moved < 1e-3, $"chain: strands pressed on the body come to rest ({moved * 1000:F2} mm in the last second)");
        }

        // Angle limit: a stiff-free strand bound straight out sideways may bend at most 30 degrees a joint; a joint's own limit (a source
        // model's joint range) holds in place of the spec's, a cone of 0 keeping its bound bend; a hinge turns only about its axis, and a
        // range off centre (a source joint free one way only) holds on that side: a hinge about the vertical keeps the strand level, and
        // one about the forward axis whose 30 degrees all lie above the bound line lets the first piece drop not at all.
        {
            double[] Bends(params ChainLimit?[] limits)
            {
                var s = ChainSpec.ShortHair();
                s.Restore = 0; s.Stiffness = 0; s.AngleLimit = 30; s.Collide = false;
                var shape = new ChainShape();
                int node = shape.AddRoot(0, 0, 0);
                for (int i = 0; i < 4; i++) node = shape.Add(node, 0.05, 1, 0, 0, limit: limits.Length > 0 ? limits[i] : null);
                var chain = new ChainState(shape, s);
                for (int i = 0; i <= 120; i++) chain.Update(i / 60.0, Moved(0, 1.6, 0), new[] { 0, 1, 0.0 });
                var p = chain.Nodes;
                var bends = new double[5];
                for (int i = 1; i < 5; i++)
                {
                    double ax = i == 1 ? 1 : p[(i - 1) * 3] - p[(i - 2) * 3], ay = i == 1 ? 0 : p[(i - 1) * 3 + 1] - p[(i - 2) * 3 + 1];
                    double bx = p[i * 3] - p[(i - 1) * 3], by = p[i * 3 + 1] - p[(i - 1) * 3 + 1];
                    bends[i] = Math.Acos(Math.Clamp((ax * bx + ay * by) / Math.Sqrt((ax * ax + ay * ay) * (bx * bx + by * by)), -1, 1)) * 180 / Math.PI;
                }
                bends[0] = p[^2];
                return bends;
            }
            var preset = Bends();
            double worst = preset.Skip(1).Max();
            check(worst < 31 && preset[0] < 1.6 - 0.05, $"chain: the angle limit holds ({worst:F1} degrees at most) while it still bends");
            var own = Bends(ChainLimit.Cone(0), ChainLimit.Cone(10), null, ChainLimit.Cone(60));
            check(own[1] < 1 && own[2] < 11 && own[3] < 31 && own[4] < 61 && own[4] > 31 && own[0] < 1.6 - 0.05,
                $"chain: each joint keeps its own limit ({own[1]:F1}, {own[2]:F1}, {own[3]:F1}, {own[4]:F1} degrees for 0, 10, the spec's 30, 60)");
            var flat = ChainLimit.Hinge(30, 0, 0, 0, 0, 1, 0);
            var level = Bends(flat, flat, flat, flat);
            check(level[0] > 1.6 - 1e-3, $"chain: a hinge about the vertical holds a level strand level ({(1.6 - level[0]) * 1000:F2} mm drop)");
            double up = 15 * Math.PI / 180;
            var above = ChainLimit.Hinge(15, Math.Cos(up), Math.Sin(up), 0, 0, 0, 1);
            var oneSide = Bends(above, null, null, null);
            check(oneSide[1] < 1 && oneSide[2] > 20,
                $"chain: a joint free one way only does not bend the other way ({oneSide[1]:F1} degrees down at the first joint, {oneSide[2]:F1} at the next)");
            var ball = Bends(ChainLimit.Spherical(10, 40, 0, 0, 0, 0, 0, 1), null, null, null);
            check(ball[1] > 9 && ball[1] < 11, $"chain: a spherical limit holds its pitch ({ball[1]:F1} degrees for 10)");
        }

        // Upright: a strand bound hanging from an anchor that then pitches 90 degrees (a thigh lifted, the hips bent) keeps hanging;
        // without it the strand's rest follows the whole turn and stands out level, propped up as if by air. A strand held at its bound
        // bend (every joint's own limit 0: a model's locked joint, welded to the bone above) rides the anchor's whole turn, upright or not.
        {
            double Drop(bool upright, bool held = false)
            {
                var s = ChainSpec.Skirt();
                s.Upright = upright; s.Gravity = 0; s.Collide = false;
                var shape = new ChainShape();
                int node = shape.AddRoot(0, 0, 0);
                for (int i = 0; i < 5; i++) node = shape.Add(node, 0.06, 0, -1, 0, limit: held ? ChainLimit.Cone(0) : null);
                var chain = new ChainState(shape, s);
                for (int i = 0; i <= 240; i++) chain.Update(i / 60.0, i < 30 ? Moved(0, 1, 0) : Pitched(Math.PI / 2, 0, 1, 0), new[] { 0, 1, 0.0 });
                return 1 - chain.Nodes[^2]; // how far the tip hangs below the root
            }
            double up = Drop(true), whole = Drop(false), welded = Drop(true, held: true);
            check(up > 0.27 && whole < 0.1, $"chain: an upright strand keeps hanging when its anchor pitches ({up * 100:F1} cm down; the whole turn leaves {whole * 100:F1} cm)");
            check(Math.Abs(welded) < 0.005, $"chain: a strand held at its bound bend turns with its anchor's whole pitch ({welded * 100:F2} cm below level)");
        }

        // A sleeve as the character packs bind it (from the elbow, swept back 37 degrees below level in the model's A-pose), walked
        // and then stood still: it falls toward hanging. The same sleeve on a model shown 400 times larger (a lobby figure, drawn in the
        // menu's units) with ChainSpec.Scale moves as the first one scaled, instead of being put back at rest by the metre limits.
        {
            double[] Sleeve(double scale, out double drop)
            {
                var s = ChainSpec.Tail();
                s.Scale = scale;
                var shape = new ChainShape();
                int node = shape.AddRoot(0.03 * scale, -0.02 * scale, 0);
                for (int i = 0; i < 6; i++) node = shape.Add(node, 0.08 * scale, 0, -0.6, -0.8);
                var chain = new ChainState(shape, s) { Capsules = 1 };
                for (int i = 0; i <= 300; i++)
                {
                    double t = i / 60.0, z = 1.4 * Math.Min(t, 2), sway = 0.01 * Math.Sin(t * 5);
                    var m = Turned(0.1 * Math.Sin(t * 3), (0.25 + sway) * scale, 1.05 * scale, z * scale);
                    for (int k = 0; k < 12; k++) m[k] *= scale;
                    chain.SetCapsule(0, 0.12 * scale, 1.0 * scale, z * scale, 0.12 * scale, 0.8 * scale, z * scale, 0.1 * scale); // the hip
                    chain.Update(t, m, new[] { 0, 1.0 * scale, z * scale });
                }
                var p = chain.Nodes;
                drop = (p[1] - p[^2]) / (0.48 * scale);
                var local = new double[p.Length];
                for (int k = 0; k < p.Length; k++) local[k] = p[k] / scale;
                return local;
            }
            var small = Sleeve(1, out double fell);
            double off = Largest(Sleeve(400, out _), small);
            check(fell > 0.85 && off < 1e-6, $"chain: a sleeve bound swept back falls toward hanging ({Math.Asin(Math.Min(fell, 1)) * 180 / Math.PI:F0} degrees below level) and moves the same on a model 400 times larger ({off * 1000:F4} mm off)");
        }

        // A capsule (a thigh) swung in under a hanging strand: no node ends inside it. One that already held the strand where it was
        // bound (a hip collider under a skirt modelled over it) is cut to the room the bound shape leaves and pushes nothing.
        foreach (bool boundInside in new[] { false, true })
        {
            var s = ChainSpec.Skirt();
            s.Restore = 0;
            var shape = new ChainShape();
            int node = shape.AddRoot(0, 0, 0);
            for (int i = 0; i < 5; i++) node = shape.Add(node, 0.06, 0, -1, 0);
            var chain = new ChainState(shape, s) { Capsules = 1 };
            double inside = 0, side = 0;
            for (int i = 0; i <= 120; i++)
            {
                double x = boundInside || i > 10 ? 0.01 : 0.5; // bound clear of the leg, then the leg swings in (there by the end of update 11)
                chain.SetCapsule(0, x, 1.4, -0.1, x, 1.4, 0.1, 0.05);
                chain.Update(i / 60.0, Moved(0, 1.6, 0), new[] { 0, 1, 0.0 });
                var p = chain.Nodes;
                for (int k = 1; k < 6; k++)
                {
                    double dx = p[k * 3] - 0.01, dy = p[k * 3 + 1] - 1.4;
                    if (i > 11 && Math.Abs(p[k * 3 + 2]) <= 0.1) inside = Math.Max(inside, 0.05 + s.Radius - Math.Sqrt(dx * dx + dy * dy));
                    side = Math.Max(side, Math.Abs(p[k * 3]));
                }
            }
            if (!boundInside) check(inside < 0.005, $"chain: nodes stay out of a capsule ({inside * 1000:F1} mm in at most)");
            else check(side < 0.01, $"chain: a capsule over the bound shape does not push it out ({side * 1000:F1} mm aside)");
        }

        // A tail held at its bound bend (every joint's own limit 0), bound swept back 60 degrees from hanging, under gravity: a capsule (a
        // thigh) swung up into it pushes it aside, no node inside, and once the capsule is gone it is back on its bound shape.
        {
            var s = ChainSpec.Tail();
            var shape = new ChainShape();
            int node = shape.AddRoot(0, 0, 0);
            double dy = -0.5, dz = -Math.Sqrt(0.75);
            for (int i = 0; i < 5; i++) node = shape.Add(node, 0.06, 0, dy, dz, limit: ChainLimit.Cone(0));
            var chain = new ChainState(shape, s) { Capsules = 1 };
            double inside = 0, aside = 0, back = 0;
            for (int i = 0; i <= 360; i++)
            {
                double y = i > 10 && i <= 180 ? 1.5 : 1.2; // clear below, swung up into the strand for three seconds, then down again
                chain.SetCapsule(0, -0.1, y, -0.17, 0.1, y, -0.17, 0.04);
                chain.Update(i / 60.0, Moved(0, 1.6, 0), new[] { 0, 1, 0.0 });
                var p = chain.Nodes;
                for (int k = 1; k < 6; k++)
                {
                    double ex = p[k * 3 + 1] - y, ez = p[k * 3 + 2] + 0.17;
                    double off = Math.Sqrt(Math.Pow(p[k * 3], 2) + Math.Pow(p[k * 3 + 1] - 1.6 - dy * 0.06 * k, 2) + Math.Pow(p[k * 3 + 2] - dz * 0.06 * k, 2));
                    if (i > 30 && i <= 180) { inside = Math.Max(inside, 0.04 + s.Radius - Math.Sqrt(ex * ex + ez * ez)); aside = Math.Max(aside, off); }
                    if (i == 360) back = Math.Max(back, off);
                }
            }
            check(inside < 0.005 && aside > 0.02 && back < 0.002,
                $"chain: a strand held at its bound bend is pushed aside by a capsule ({aside * 1000:F0} mm, {inside * 1000:F1} mm in at most) and returns to its bound shape ({back * 1000:F2} mm off)");
        }

        // A skirt: eight strands round a hip, linked side by side in a loop, swung by a turn of the hips; neighbours stay near their spacing.
        {
            var shape = new ChainShape();
            var strands = new List<int[]>();
            for (int k = 0; k < 8; k++)
            {
                double a = k * Math.PI / 4, cx = Math.Cos(a), cz = Math.Sin(a);
                var strand = new int[5];
                strand[0] = shape.AddRoot(cx * 0.15, 0, cz * 0.15);
                for (int j = 1; j < 5; j++) strand[j] = shape.Add(strand[j - 1], 0.08, cx * 0.3, -1, cz * 0.3);
                strands.Add(strand);
            }
            shape.LinkSide(strands, loop: true);
            var chain = new ChainState(shape, ChainSpec.Skirt());
            double worst = 0;
            for (int i = 0; i <= 120; i++)
            {
                double yaw = Math.Sin(i / 60.0 * 6) * 1.2;
                chain.Update(i / 60.0, Turned(yaw, 0, 1.0, 0), new[] { 0, 1, 0.0 });
                var p = chain.Nodes;
                for (int k = 0; k < 8; k++)
                {
                    int a = strands[k][4] * 3, b = strands[(k + 1) % 8][4] * 3;
                    double rest = 2 * Math.Sin(Math.PI / 8) * (0.15 + 4 * 0.08 * 0.3 / Math.Sqrt(1.09));
                    double d = Math.Sqrt(Math.Pow(p[b] - p[a], 2) + Math.Pow(p[b + 1] - p[a + 1], 2) + Math.Pow(p[b + 2] - p[a + 2], 2));
                    worst = Math.Max(worst, Math.Abs(d / rest - 1));
                }
            }
            check(worst < 0.35, $"chain: skirt neighbours stay near their spacing ({worst * 100:F0}% off at most)");
        }

        // Standing idle: a skirt and long hair on an anchor that sways a few millimetres and turns a degree or two (breathing, a shifted
        // stance) at frame times between 6 and 20 ms, then held: within a second every node is within a millimetre of where it rests.
        // Within half a second no node moves faster than 1 mm/s against the anchor, and the chain has fallen asleep.
        foreach (var (label, idleShape, idleSpec) in new[] { ("skirt", Ring(12, 0.13, 4, 0.08), ChainSpec.Skirt()), ("long hair", Locks(6, 8, 0.05), ChainSpec.LongHair()) })
        {
            var chain = new ChainState(idleShape, idleSpec) { Capsules = 2 };
            var rng = new Random(11);
            var after = new List<(double Time, double[] Local)>();
            double t = 0, quiet = 0;
            while (t < 9)
            {
                t += 0.006 + rng.NextDouble() * 0.014;
                double s = Math.Min(t, 5), sway = 0.003 * Math.Sin(s * 1.9);
                var m = Turned(0.035 * Math.Sin(s * 0.7), sway, 1 + 0.002 * Math.Sin(s * 3.1), 0.5 * sway);
                double tilt = 0.026 * Math.Sin(s * 1.4 + 1), c = Math.Cos(tilt), sn = Math.Sin(tilt); // a pitch on top of the turn
                for (int k = 0; k < 3; k++) { double y = m[4 + k], z = m[8 + k]; m[4 + k] = c * y + sn * z; m[8 + k] = -sn * y + c * z; }
                chain.SetCapsule(0, m[12] + 0.09, m[13] - 0.05, m[14], m[12] + 0.09, m[13] - 0.5, m[14] + 0.02, 0.075); // the thighs
                chain.SetCapsule(1, m[12] - 0.09, m[13] - 0.05, m[14], m[12] - 0.09, m[13] - 0.5, m[14] + 0.02, 0.075);
                chain.Update(t, m, new[] { sway * 0.5, 0, 0.0 });
                if (t < 5) continue;
                var p = chain.Nodes;
                var local = new double[p.Length]; // in the anchor's frame
                for (int k = 0; k < p.Length; k += 3)
                {
                    double dx = p[k] - m[12], dy = p[k + 1] - m[13], dz = p[k + 2] - m[14];
                    for (int j = 0; j < 3; j++) local[k + j] = m[j * 4] * dx + m[j * 4 + 1] * dy + m[j * 4 + 2] * dz;
                }
                if (after.Count > 0 && Largest(local, after[^1].Local) / (t - 5 - after[^1].Time) > 1e-3) quiet = t - 5;
                after.Add((t - 5, local));
            }
            double settled = after.LastOrDefault(x => Largest(x.Local, after[^1].Local) > 1e-3).Time;
            check(settled < 1, $"chain: {label} still after standing idle within a second ({settled:F2} s to 1 mm)");
            check(quiet < 0.5 && chain.Asleep, $"chain: {label} below 1 mm/s within half a second of standing idle ({quiet:F2} s) and asleep ({chain.Asleep})");
        }

        // Standing idle in a sway that never stops (the hips 12 mm across, 6 mm up and down, 10 mm back and forth and 1.5 degrees round,
        // the game's idle): skirt, long hair and a long tail held out straight back by small limits (25 pieces of 5.5 cm, every joint a
        // 2.5 degree cone: a model's locked joints) still fall asleep and sleep through most of it, the tail's tip moving well under a
        // millimetre a frame against the hips meanwhile, and a step of 5 cm wakes them.
        foreach (var (label, idleShape, idleSpec) in new[] { ("skirt", Ring(12, 0.13, 4, 0.08), ChainSpec.Skirt()), ("long hair", Locks(6, 8, 0.05), ChainSpec.LongHair()), ("tail held to small limits", Held(25, 0.055, 2.5), ChainSpec.Tail()) })
        {
            var chain = new ChainState(idleShape, idleSpec);
            var rng = new Random(5);
            double t = 0, step = 0, moved = 0, lx = 0, lz = 0, ly = 0;
            int seen = 0, asleep = 0;
            bool woken = false;
            while (t < 9)
            {
                t += 0.006 + rng.NextDouble() * 0.014;
                step = t < 8 ? 0 : 0.05 * Math.Min((t - 8) / 0.1, 1);
                double x = 0.012 * Math.Sin(2 * Math.PI * 0.6 * t) + step, y = 1 + 0.006 * Math.Sin(2 * Math.PI * 1.1 * t + 2), z = 0.01 * Math.Sin(2 * Math.PI * 0.35 * t + 0.5);
                double yaw = 0.026 * Math.Sin(2 * Math.PI * 0.45 * t);
                chain.Update(t, Turned(yaw, x, y, z), new[] { x, 0, z });
                // The tip in the hips' frame.
                var p = chain.Nodes;
                double dx = p[^3] - x, dy = p[^2] - y, dz = p[^1] - z, c = Math.Cos(yaw), s = Math.Sin(yaw);
                double tx = c * dx - s * dz, tz = s * dx + c * dz;
                if (t >= 4 && t < 8)
                {
                    seen++;
                    if (chain.Asleep) asleep++;
                    moved += Math.Sqrt((tx - lx) * (tx - lx) + (dy - ly) * (dy - ly) + (tz - lz) * (tz - lz));
                }
                lx = tx; ly = dy; lz = tz;
                if (t >= 8 && !chain.Asleep) woken = true;
            }
            moved /= seen;
            check(asleep > seen / 2 && moved < 0.001 && woken,
                $"chain: {label} asleep through an idle sway ({asleep}/{seen} frames, the tip {moved * 1000:F2} mm a frame against the hips), woken by a step ({woken})");
        }

        // Turning 180 degrees in 0.3 s (a spin on the spot), and a dash of 2 m in 0.3 s that stops dead: no node of long hair or a
        // skirt flares out from the anchor's vertical further than where the bound shape puts it by more than its tether (the preset's
        // share of its distance from the root along the strand) and a tenth. On the turn the turn limit and root follow carry the strands
        // round with the body: long hair flares under a fifth of its tether.
        foreach (var (label, dash, most) in new[] { ("turned 180 degrees in 0.3 s", false, 0.2), ("dashing 2 m in 0.3 s", true, 1.1) })
            foreach (var (part, turnShape, turnSpec, pieces, length) in new[] { ("long hair", Locks(6, 8, 0.05), ChainSpec.LongHair(), 8, 0.05), ("skirt", Ring(12, 0.13, 4, 0.08), ChainSpec.Skirt(), 4, 0.08) })
            {
                var chain = new ChainState(turnShape, turnSpec);
                double[]? bound = null;
                double worst = 0;
                for (int i = 0; i <= 240; i++)
                {
                    double t = i / 60.0, u = Math.Clamp((t - 1) / 0.3, 0, 1), step = u * u * (3 - 2 * u);
                    var m = dash ? Turned(0, 2 * step, 1.6, 0) : Turned(Math.PI * step, 0, 1.6, 0);
                    chain.Update(t, m, new[] { m[12], 1, 0.0 });
                    var p = chain.Nodes;
                    // In the anchor's frame where the chain's own clock has it (up to a sub-step behind the frame): from the roots, which
                    // ride it rigidly. The first update puts it at rest in its bound shape with the anchor at (0, 1.6, 0) facing ahead.
                    int first = 0, last = (p.Length / 3 / (pieces + 1) - 1) * (pieces + 1);
                    if (bound == null)
                    {
                        bound = (double[])p.Clone();
                        for (int k = 1; k < p.Length; k += 3) bound[k] -= 1.6;
                    }
                    double cx = 0, cz = 0, bx = 0, bz = 0;
                    for (int k = 0; k < p.Length / 3; k += pieces + 1) { cx += p[k * 3]; cz += p[k * 3 + 2]; bx += bound[k * 3]; bz += bound[k * 3 + 2]; }
                    int roots = p.Length / 3 / (pieces + 1);
                    cx /= roots; cz /= roots; bx /= roots; bz /= roots;
                    double vx = bound[last * 3] - bound[first * 3], vz = bound[last * 3 + 2] - bound[first * 3 + 2];
                    double ux = p[last * 3] - p[first * 3], uz = p[last * 3 + 2] - p[first * 3 + 2];
                    double turned = Math.Atan2(vx * uz - vz * ux, vx * ux + vz * uz), tc = Math.Cos(turned), ts = Math.Sin(turned);
                    var local = new double[p.Length];
                    for (int k = 0; k < p.Length; k += 3)
                    {
                        double dx = p[k] - cx, dz = p[k + 2] - cz;
                        local[k] = tc * dx + ts * dz + bx;
                        local[k + 1] = p[k + 1] - 1.6;
                        local[k + 2] = -ts * dx + tc * dz + bz;
                    }
                    for (int k = 0; k < p.Length / 3; k++)
                    {
                        int depth = k % (pieces + 1);
                        if (depth == 0) continue;
                        double off = Math.Sqrt(local[k * 3] * local[k * 3] + local[k * 3 + 2] * local[k * 3 + 2]) - Math.Sqrt(bound[k * 3] * bound[k * 3] + bound[k * 3 + 2] * bound[k * 3 + 2]);
                        worst = Math.Max(worst, off / (turnSpec.Tether * depth * length));
                    }
                }
                check(worst < (part == "skirt" && !dash ? 1.1 : most), $"chain: {part} {label} stays within its tether ({worst * 100:F0}% of it at most)");
            }

        // Asleep after standing still, it wakes when the anchor moves and swings again.
        {
            var chain = new ChainState(Locks(3, 6, 0.05), ChainSpec.LongHair());
            for (int i = 0; i <= 180; i++) chain.Update(i / 60.0, Moved(0, 1.6, 0), new[] { 0, 1, 0.0 });
            bool slept = chain.Asleep;
            var before = (double[])chain.Nodes.Clone();
            double swing = 0;
            for (int i = 181; i <= 240; i++)
            {
                double x = 0.05 * Math.Min((i - 180) / 6.0, 1); // 5 cm aside in a tenth of a second
                chain.Update(i / 60.0, Moved(x, 1.6, 0), new[] { x, 1, 0.0 });
                var p = chain.Nodes;
                for (int k = 3; k < p.Length; k += 3) swing = Math.Max(swing, Math.Abs(p[k] - p[0] - before[k] + before[0]));
            }
            check(slept && swing > 2e-3, $"chain: asleep when still ({slept}), woken by a move it swings ({swing * 1000:F1} mm against the root)");
        }

        // A teleport (3 m in one frame) puts the chain at rest; a knock-back at 30 m/s does not fling it past the speed cap.
        {
            var chain = Charm(new ChainSpec { Collide = false }, 0.05, 6, arm);
            for (int i = 0; i <= 30; i++) chain.Update(i / 60.0, Moved(0, 1.1, i / 60.0), new[] { 0, 1.6, i / 60.0 - 0.4 });
            chain.Update(31 / 60.0, Moved(3, 1.1, 0.5), new[] { 3, 1.6, 0.1 });
            var p = chain.Nodes;
            check(Math.Abs(p[^3] - 3) < 1e-9 && Math.Abs(p[^1] - 0.5) < 1e-9, "chain: a teleport puts it at rest where it landed");
            double fast = 0;
            double[] before = (double[])p.Clone();
            for (int i = 32; i <= 50; i++)
            {
                double x = 3 + (i - 31) * 0.5; // 30 m/s
                chain.Update(i / 60.0, Moved(x, 1.1, 0.5), new[] { x, 1.6, 0.1 });
                for (int k = 3; k < p.Length; k += 3)
                    fast = Math.Max(fast, Math.Abs(p[k] - p[0] - before[k] + before[0]) * 60);
                Array.Copy(p, before, p.Length);
            }
            check(fast <= 3 * ChainState.MaxSpeed, $"chain: a knock-back does not fling it ({fast:F2} m/s against the anchor)");
        }
    }

    // ForgeSkin's charm shape: the hanging point, `segments` pieces straight down, the pendant heavier on a rigid arm.
    static ChainState Charm(ChainSpec spec, double length, int segments, double arm)
    {
        var shape = new ChainShape();
        int node = shape.AddRoot(0, 0, 0);
        for (int i = 0; i < segments; i++) node = shape.Add(node, length / segments, 0, -1, 0);
        shape.Add(node, arm, 0, -1, 0, 4, 0.5, arm * 0.8, rigid: true);
        return new ChainState(shape, spec);
    }

    // A skirt: `strands` strands of `pieces` pieces round the hips, linked side by side in a loop.
    static ChainShape Ring(int strands, double radius, int pieces, double length)
    {
        var shape = new ChainShape();
        var all = new List<int[]>();
        for (int k = 0; k < strands; k++)
        {
            double a = k * 2 * Math.PI / strands, cx = Math.Cos(a), cz = Math.Sin(a);
            var strand = new int[pieces + 1];
            strand[0] = shape.AddRoot(cx * radius, -0.05, cz * radius);
            for (int j = 1; j <= pieces; j++) strand[j] = shape.Add(strand[j - 1], length, cx * 0.35, -1, cz * 0.35);
            all.Add(strand);
        }
        shape.LinkSide(all, loop: true);
        return shape;
    }

    // A tail: `pieces` pieces bound straight back from the hips, every joint held within a cone of `degrees`.
    static ChainShape Held(int pieces, double length, double degrees)
    {
        var shape = new ChainShape();
        int node = shape.AddRoot(0, -0.05, -0.1);
        for (int j = 0; j < pieces; j++) node = shape.Add(node, length, 0, 0, -1, limit: ChainLimit.Cone(degrees));
        return shape;
    }

    // Hair: `locks` strands of `pieces` pieces down the back of the head.
    static ChainShape Locks(int locks, int pieces, double length)
    {
        var shape = new ChainShape();
        for (int k = 0; k < locks; k++)
        {
            int node = shape.AddRoot(-0.06 + 0.024 * k, 0.02, -0.09);
            for (int j = 0; j < pieces; j++) node = shape.Add(node, length, 0, -1, -0.15);
        }
        return shape;
    }

    // The largest distance between the same node in two node arrays.
    static double Largest(double[] a, double[] b)
    {
        double worst = 0;
        for (int k = 0; k < a.Length; k += 3)
            worst = Math.Max(worst, Math.Sqrt(Math.Pow(a[k] - b[k], 2) + Math.Pow(a[k + 1] - b[k + 1], 2) + Math.Pow(a[k + 2] - b[k + 2], 2)));
        return worst;
    }

    static double[] Moved(double x, double y, double z) => new double[] { 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1 };

    static double[] Pitched(double pitch, double x, double y, double z)
    {
        double c = Math.Cos(pitch), s = Math.Sin(pitch);
        return new double[] { 1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, x, y, z, 1 };
    }

    static double[] Turned(double yaw, double x, double y, double z)
    {
        double c = Math.Cos(yaw), s = Math.Sin(yaw);
        return new double[] { c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, x, y, z, 1 };
    }

    // The moving anchor: a Lissajous path turning (yaw and pitch, scaled 1.2) at uneven frame times with a 0.3 s stall at frame 120, the
    // body on part of its path; then held still and upright for 2.1 s.
    static List<(double Time, double[] M, double[] Body)> Frames()
    {
        var frames = new List<(double Time, double[] M, double[] Body)>();
        double time = 0;
        double[] dts = { 1 / 60.0, 1 / 144.0, 1 / 30.0, 0.011 };
        for (int i = 0; i < 240; i++)
        {
            time += i == 120 ? 0.3 : dts[i % dts.Length];
            double yaw = Math.Sin(time * 3.1) * 1.4, pitch = Math.Sin(time * 1.7) * 0.5, s = 1.2;
            double cy = Math.Cos(yaw), sy = Math.Sin(yaw), cp = Math.Cos(pitch), sp = Math.Sin(pitch);
            frames.Add((time, new[] { cy * s, 0, -sy * s, 0, sy * sp * s, cp * s, cy * sp * s, 0, sy * cp * s, -sp * s, cy * cp * s, 0,
                0.3 + Math.Sin(time * 2.3) * 0.25, 1.1 + Math.Sin(time * 4.1) * 0.08, -0.2 + Math.Cos(time * 1.9) * 0.3, 1 },
                new[] { 0.3 + Math.Sin(time * 2.3) * 0.25, 1.6, -0.5 + Math.Cos(time * 1.9) * 0.2 }));
        }
        var m = frames[^1].M;
        double[] still = { 1.2, 0, 0, 0, 0, 1.2, 0, 0, 0, 0, 1.2, 0, m[12], m[13], m[14], 1 };
        var body = frames[^1].Body;
        for (int i = 0; i < 120; i++) frames.Add((time += dts[i % dts.Length] * 1.2, still, body));
        return frames;
    }
}
