using System.Threading;

namespace ForgeReplay;

/// <summary>The game thread cannot report its own hangs. A replay's worker reports the last step and frame it reached.</summary>
internal static class StallWatch
{
    // Long enough that no legitimate hitch of a replay (a far jump, a level object waking) reaches it; a player calls a hang far later.
    private const int StallSeconds = 10;

    private static volatile string _step = "";
    private static volatile int _beats;
    private static volatile int _frame;
    private static volatile bool _paused;
    private static readonly object Gate = new();
    private static Thread? _thread;

    /// <summary>The main thread enters a step of the replay's frame (a constant string: nothing is built per frame).</summary>
    internal static void Step(string step, bool paused)
    {
        if (_thread == null) return;
        _step = step; _frame = ForgeCore.Frame.Count; _paused = paused;
        _beats++;
    }

    internal static void Begin()
    {
        if (!ForgeCore.Log.Developer) return;
        lock (Gate)
        {
            if (_thread != null) return;
            _thread = new Thread(Watch) { IsBackground = true, Name = "ForgeReplay stall watch" };
            Step("opening", false);
            _thread.Start();
        }
    }

    internal static void End()
    {
        lock (Gate)
        {
            _thread = null;
            Monitor.PulseAll(Gate);
        }
    }

    private static void Watch()
    {
        var seen = -1;
        var stalledFor = 0;
        var reported = false;
        while (true)
        {
            lock (Gate)
                if (_thread != Thread.CurrentThread || Monitor.Wait(Gate, 1000)) return;
            var beats = _beats;
            if (beats != seen)
            {
                if (reported) Plugin.Logger.Error("replay-main-thread-stalled", "the main thread moved on after " + stalledFor + " s.");
                seen = beats; stalledFor = 0; reported = false;
                continue;
            }
            if (++stalledFor < StallSeconds || reported) continue;
            reported = true;
            Plugin.Logger.Error("replay-main-thread-stalled", "the game's main thread has not reached the replay's next step for " + stalledFor + " s; last step '" + _step + "' at frame " + _frame
                + (_paused ? ", paused." : ", playing."));
        }
    }
}
