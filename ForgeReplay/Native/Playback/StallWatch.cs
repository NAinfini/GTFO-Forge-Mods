using System.Threading;

namespace ForgeReplay;

/// <summary>Says in the log where the game hangs during a replay. The replay's frame work marks each step it enters (<see cref="Step"/>);
/// a background thread watches the marks, and when the game's main thread has passed none for <see cref="StallSeconds"/> it writes one
/// error: the last step, the frame and whether the replay was paused, and one more line if the thread moves on. The main thread is only
/// watched, never held or inspected: a diagnostic must not be able to cause the hang it reports. A hung game writes nothing else: its own
/// error reports run on the thread that hangs. Runs only while a replay is open.</summary>
internal static class StallWatch
{
    // Long enough that no legitimate hitch of a replay (a far jump, a level object waking) reaches it; a player calls a hang far later.
    private const int StallSeconds = 10;

    private static volatile string _step = "";
    private static volatile int _beats;
    private static volatile int _frame;
    private static volatile bool _paused, _watching;
    private static Thread? _thread;

    /// <summary>The main thread enters a step of the replay's frame (a constant string: nothing is built per frame).</summary>
    internal static void Step(string step, int frame, bool paused)
    {
        _step = step; _frame = frame; _paused = paused;
        _beats++;
    }

    /// <summary>Starts watching for the replay that opens now. Main thread.</summary>
    internal static void Begin()
    {
        _watching = true;
        if (_thread != null) return;
        _thread = new Thread(Watch) { IsBackground = true, Name = "ForgeReplay stall watch" };
        _thread.Start();
    }

    internal static void End() => _watching = false;

    private static void Watch()
    {
        var seen = -1;
        var stalledFor = 0;
        var reported = false;
        while (true)
        {
            Thread.Sleep(1000);
            var beats = _beats;
            if (!_watching || beats != seen)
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
