using ForgeSkin.Format;
using Xunit;

namespace ForgeSkin.Tests;

// Core MotionTable, the one player of attachment motions and colour changes (the plugin's and the editor preview's): the built-in
// motions' values, an event interrupting a state and handing back, the uppermost held state winning, a fade, and the colour mix.
public class MotionTests
{
    static void Run(MotionTable table, float from, float to)
    {
        for (float t = from; t < to - 1e-6f; t += 1f / 240) table.Update(t);
        table.Update(to);
    }

    [Fact]
    public void TableFollowsTheConflictRules()
    {
        var spin = new Motion { Action = MotionAction.Spin, Rate = 90, FadeIn = 0, FadeOut = 0 };
        var table = new MotionTable([spin], 0);
        Run(table, 0, 1);
        Assert.Equal(MathF.Sin(MathF.PI / 4), table.Turn[1], 4); // 90 degrees about the attachment's own Y
        Assert.Equal(MathF.Cos(MathF.PI / 4), table.Turn[3], 4);

        var bob = new Motion { Action = MotionAction.Bob, Amplitude = 0.01f, Frequency = 1, FadeIn = 0, FadeOut = 0 };
        var push = new Motion { Trigger = Trigger.Fire, Action = MotionAction.Push, Axis = [0, 0, 2], Distance = 0.02f, Out = 0.1f, In = 0.1f, Play = MotionPlay.Once, FadeIn = 0, FadeOut = 0 };
        var aim = new Motion { Trigger = Trigger.Aim, Hold = true, Action = MotionAction.Pulse, Amplitude = 1, Frequency = 1, FadeIn = 0, FadeOut = 0 };
        var sprint = new Motion { Trigger = Trigger.Sprint, Hold = true, Action = MotionAction.Bob, Axis = [1, 0, 0], Amplitude = 0.03f, Frequency = 1, FadeIn = 0, FadeOut = 0 };
        table = new MotionTable([aim, sprint, bob, push], 0);
        Run(table, 0, 1.25f);
        Assert.Equal(0.01f, table.Offset[1], 4); // the always row: a quarter cycle up
        table.Hear(Trigger.Fire, 1.25f);
        Run(table, 1.25f, 1.35f);
        Assert.Equal(0.02f, table.Offset[2], 4); // the shot's push out at its peak, along the normalised axis, on top of the always row
        Assert.Equal(0.01f * MathF.Sin(MathF.PI * 2 * 1.35f), table.Offset[1], 4);
        Run(table, 1.35f, 1.5f);
        Assert.Equal(MathF.Sin(MathF.PI * 3), table.Offset[1] / 0.01f, 3); // done: back to the always row on its own clock
        table.Hear(Trigger.Sprint, 1.5f);
        table.Hear(Trigger.Aim, 1.5f);
        Run(table, 1.5f, 2);
        Assert.Equal(2, table.Scale[0], 4); // aim is above sprint in the table: a pulse at its height, no sideways bob
        Assert.Equal(0, table.Offset[0], 4);
        Assert.Equal(0.01f * MathF.Sin(MathF.PI * 2 * 1.5f), table.Offset[1], 4); // the always row keeps running under the held state
        table.Hear(Trigger.AimEnd, 2);
        Run(table, 2, 2.25f);
        Assert.Equal(-0.03f, table.Offset[0], 4); // sprint still holds, three quarters of a cycle on its own clock from 1.5
        table.Hear(Trigger.Unequip, 2.25f);
        Run(table, 2.25f, 2.5f);
        Assert.Equal(0, table.Offset[0], 4);
        Assert.True(table.Active);

        // Several always rows run together: an orbit and a bob along another axis both show, a spin composes, and an event on top cancels none.
        var orbit = new Motion { Action = MotionAction.Orbit, Radius = 0.1f, Rate = 360, Axis = [0, 1, 0], FadeIn = 0, FadeOut = 0 };
        var drift = new Motion { Action = MotionAction.Bob, Amplitude = 0.02f, Frequency = 1, Axis = [0, 0, 1], FadeIn = 0, FadeOut = 0 };
        var turn = new Motion { Action = MotionAction.Spin, Rate = 90, FadeIn = 0, FadeOut = 0 };
        var kick = new Motion { Trigger = Trigger.Fire, Action = MotionAction.Push, Axis = [1, 0, 0], Distance = 0.05f, Out = 0.1f, In = 0.1f, Play = MotionPlay.Once, FadeIn = 0, FadeOut = 0 };
        table = new MotionTable([orbit, drift, turn, kick], 0);
        Run(table, 0, 0.25f);
        Assert.Equal([0.1f, 0, 0.02f], table.Offset.Select(x => MathF.Round(x, 4))); // the orbit's quarter turn in the plane across Y, plus the bob along Z
        Assert.Equal(MathF.Sin(MathF.PI / 16), table.Turn[1], 4); // the spin's 22.5 degrees
        table.Hear(Trigger.Fire, 0.25f);
        Run(table, 0.25f, 0.35f);
        float o = MathF.PI * 2 * 0.35f;
        Assert.Equal(0.1f * MathF.Sin(o) + 0.05f, table.Offset[0], 4); // the orbit and the push at its peak
        Assert.Equal(0.1f * MathF.Cos(o) + 0.02f * MathF.Sin(o), table.Offset[2], 4);
        Assert.Equal(MathF.Sin(MathF.PI * 90 / 180 * 0.35f / 2), table.Turn[1], 4);

        // A colour row on an event, faded in over 0.2 s: base x Keep + Add, red to blue over its second.
        var colour = new Motion
        {
            Trigger = Trigger.Kill,
            Action = MotionAction.Colour,
            Play = MotionPlay.Once,
            Length = 1,
            FadeIn = 0.2f,
            FadeOut = 0,
            Keys = [new ColourKey { At = 0, Color = [1, 0, 0] }, new ColourKey { At = 1, Color = [0, 0, 1] }],
        };
        table = new MotionTable([colour], 0);
        Assert.False(table.Active);
        table.Hear(Trigger.Kill, 0);
        Run(table, 0, 0.1f);
        Assert.Equal(0.5f, table.Keep, 3);
        Run(table, 0.1f, 0.5f);
        Assert.Equal(0, table.Keep, 4);
        Assert.Equal([0.5f, 0, 0.5f], table.Add.Select(x => MathF.Round(x, 4)));
        Run(table, 0.5f, 1.1f);
        Assert.False(table.Active);
        Assert.Equal(1, table.Keep);
    }
}
