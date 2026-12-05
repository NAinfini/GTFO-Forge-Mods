using System;
using System.Collections.Generic;
using System.Threading;
using System.Diagnostics;
using System.Reflection;

namespace ForgeDevelopment.Native;

/// <summary>
/// The one generic prefix/postfix pair every trace patch uses. Harmony binds them per target: <c>__instance</c>,
/// <c>__args</c>, <c>__originalMethod</c> and <c>__result</c> are resolved against the patched method, so a single
/// pair covers every signature the profiles match. Every decision — whether the call is over its rate, whether it is
/// a change, what is written — belongs to <see cref="RecPatch"/>; this file only carries the call into it.
/// </summary>
internal static class RecTracerPatches
{
    internal static MethodInfo ObservationPrefixMethod { get; } = Shared(nameof(ObservationPrefix));
    internal static MethodInfo ObservationReturnedMethod { get; } = Shared(nameof(ObservationReturned));
    internal static MethodInfo ObservationFinalizerMethod { get; } = Shared(nameof(ObservationFinalizer));
    internal static MethodInfo ObservationManagedPrefixMethod { get; } = Shared(nameof(ObservationManagedPrefix));
    internal static MethodInfo ObservationManagedReturnedMethod { get; } = Shared(nameof(ObservationManagedReturned));

    internal static void ObservationPrefix(MethodBase __originalMethod, out RecTraceInvocation? __state)
        => __state = RecTracerRuntime.BeginObservation(__originalMethod);

    // This native-return bridge binds no receiver, arguments, result, native context or legacy trace frame.
    internal static void ObservationReturned(RecTraceInvocation? __state, bool __runOriginal)
    {
        if (__runOriginal && __state != null) RecTracerRuntime.ReturnObservation(__state);
    }

    internal sealed class ObservationCall
    {
        internal ObservationCall(RecTraceInvocation invocation) { Invocation = invocation; }
        internal RecTraceInvocation Invocation { get; }
        internal bool Returned;
    }

    internal static void ObservationManagedPrefix(MethodBase __originalMethod, out ObservationCall? __state)
    {
        var invocation = RecTracerRuntime.BeginObservation(__originalMethod);
        __state = invocation == null ? null : new ObservationCall(invocation);
    }

    internal static void ObservationManagedReturned(ObservationCall? __state, bool __runOriginal)
    {
        if (__state != null) __state.Returned = __runOriginal;
    }

    // Shipped HarmonyX cannot bind __runOriginal in finalizers. Postfix marks a normal managed return first.
    internal static void ObservationFinalizer(ObservationCall? __state, Exception? __exception)
    {
        if (__exception == null && __state is { Returned: true })
            RecTracerRuntime.ReturnObservation(__state.Invocation);
    }

    /// <summary>The method the tracer installs. It is resolved once here, so a HarmonyX that cannot bind the pair is
    /// a startup failure the tracer reports rather than a patch that silently does nothing.</summary>
    internal static MethodInfo PrefixMethod { get; } = typeof(RecTracerPatches).GetMethod(nameof(Prefix), BindingFlags.Static | BindingFlags.NonPublic)!;
    internal static MethodInfo PostfixMethod { get; } = typeof(RecTracerPatches).GetMethod(nameof(Postfix), BindingFlags.Static | BindingFlags.NonPublic)!;
    internal static MethodInfo PostfixVoidMethod { get; } = typeof(RecTracerPatches).GetMethod(nameof(PostfixVoid), BindingFlags.Static | BindingFlags.NonPublic)!;

    internal static MethodInfo FinalizerMethod { get; } = typeof(RecTracerPatches).GetMethod(nameof(Finalizer), BindingFlags.Static | BindingFlags.NonPublic)!;
    internal static MethodInfo PrefixCountMethod { get; } = typeof(RecTracerPatches).GetMethod(nameof(PrefixCount), BindingFlags.Static | BindingFlags.NonPublic)!;
    internal static MethodInfo PostfixCountMethod { get; } = typeof(RecTracerPatches).GetMethod(nameof(PostfixCount), BindingFlags.Static | BindingFlags.NonPublic)!;

    // Shared-native observers are read-only callbacks. Their returned snapshots
    // run in the backend's normal-return finalizer lane, after native postfixes.
    internal static MethodInfo SharedReturnedMethod { get; } = Shared(nameof(SharedReturned));
    internal static MethodInfo SharedStaticPrefixMethod { get; } = Shared(nameof(SharedStaticPrefix));
    internal static MethodInfo SharedStaticCountPrefixMethod { get; } = Shared(nameof(SharedStaticCountPrefix));
    internal static MethodInfo SharedStaticReturnedMethod { get; } = Shared(nameof(SharedStaticReturned));
    internal static MethodInfo SharedStaticVoidMethod { get; } = Shared(nameof(SharedStaticVoid));
    internal static MethodInfo SharedStaticCountReturnedMethod { get; } = Shared(nameof(SharedStaticCountReturned));
    internal static MethodInfo SharedNoisePrefixMethod { get; } = Shared(nameof(SharedNoisePrefix));
    internal static MethodInfo SharedNoiseReturnedMethod { get; } = Shared(nameof(SharedNoiseReturned));
    internal static MethodInfo SharedMakeNoisePrefixMethod { get; } = Shared(nameof(SharedMakeNoisePrefix));
    internal static MethodInfo SharedMakeNoiseReturnedMethod { get; } = Shared(nameof(SharedMakeNoiseReturned));
    internal static MethodInfo SharedProcessNodePrefixMethod { get; } = Shared(nameof(SharedProcessNodePrefix));
    internal static MethodInfo SharedProcessNodeReturnedMethod { get; } = Shared(nameof(SharedProcessNodeReturned));
    private static MethodInfo Shared(string name) => typeof(RecTracerPatches).GetMethod(name, BindingFlags.Static | BindingFlags.NonPublic)!;
    private static void SharedReturned(object __instance, object?[] __args, MethodBase __originalMethod,
        object? __result, Frame __state, bool __runOriginal)
    { var result = __result; Complete(__instance, __args, __originalMethod, ref result, __state, __runOriginal, null); }
    private static void SharedStaticPrefix(object?[] __args, MethodBase __originalMethod, out Frame __state)
        => Begin(null!, __args, __originalMethod, out __state, null);
    private static void SharedStaticCountPrefix(MethodBase __originalMethod, out Frame __state)
        => Begin(null!, Array.Empty<object?>(), __originalMethod, out __state, null);
    private static void SharedStaticReturned(object?[] __args, MethodBase __originalMethod,
        object? __result, Frame __state, bool __runOriginal)
    { var result = __result; Complete(null!, __args, __originalMethod, ref result, __state, __runOriginal, null); }
    private static void SharedStaticVoid(object?[] __args, MethodBase __originalMethod, Frame __state, bool __runOriginal)
    { object? result = null; Complete(null!, __args, __originalMethod, ref result, __state, __runOriginal, null); }
    private static void SharedStaticCountReturned(MethodBase __originalMethod, Frame __state, bool __runOriginal)
    { object? result = null; Complete(null!, Array.Empty<object?>(), __originalMethod, ref result, __state, __runOriginal, null); }
    private static void SharedNoisePrefix(object __instance, NM_NoiseData __0, float __1,
        MethodBase __originalMethod, out Frame __state)
        => Begin(__instance, Array.Empty<object?>(), __originalMethod, out __state, NoiseArguments.Noise(__0, __1, __originalMethod));
    private static void SharedNoiseReturned(object __instance, NM_NoiseData __0, float __1,
        MethodBase __originalMethod, Frame __state, bool __runOriginal)
        => EndVoid(__instance, __originalMethod, __state, __runOriginal, NoiseArguments.Noise(__0, __1, __originalMethod));
    private static void SharedMakeNoisePrefix(NM_NoiseData __0, MethodBase __originalMethod, out Frame __state)
        => Begin(null!, Array.Empty<object?>(), __originalMethod, out __state, NoiseArguments.MakeNoise(__0, __originalMethod));
    private static void SharedMakeNoiseReturned(NM_NoiseData __0, MethodBase __originalMethod, Frame __state, bool __runOriginal)
        => EndVoid(null!, __originalMethod, __state, __runOriginal, NoiseArguments.MakeNoise(__0, __originalMethod));

    // The physical bridge supplies fresh ref values by value to read-only consumers.
    private static void SharedProcessNodePrefix(AIGraph.AIG_CourseNode __0, NM_NoiseData __1, bool __2, int __3,
        MethodBase __originalMethod, out Frame __state)
        => Begin(null!, Array.Empty<object?>(), __originalMethod, out __state,
            NoiseArguments.ProcessNode(__0, __1, __2, __3, __originalMethod));
    private static void SharedProcessNodeReturned(AIGraph.AIG_CourseNode __0, NM_NoiseData __1, bool __2, int __3,
        MethodBase __originalMethod, Frame __state, bool __runOriginal)
        => EndVoid(null!, __originalMethod, __state, __runOriginal,
            NoiseArguments.ProcessNode(__0, __1, __2, __3, __originalMethod));

    /// <summary>How a hook reads its arguments once the rate gate admits the call. The noise hooks pass their raw
    /// parameters in a struct so a call the gate refuses allocates nothing (a capturing lambda allocated a closure and a
    /// delegate before the gate decided).</summary>
    internal interface IArgumentReader { bool Present { get; } object?[] Read(); }
    private readonly struct NoReader : IArgumentReader
    {
        public bool Present => false;
        public object?[] Read() => Array.Empty<object?>();
    }
    private readonly struct FuncReader : IArgumentReader
    {
        private readonly Func<object?[]>? _read;
        internal FuncReader(Func<object?[]>? read) { _read = read; }
        public bool Present => _read != null;
        public object?[] Read() => _read!();
    }
    private readonly struct NoiseArguments : IArgumentReader
    {
        private readonly byte _kind;
        private readonly NM_NoiseData? _noise;
        private readonly AIGraph.AIG_CourseNode? _node;
        private readonly float _amount;
        private readonly bool _flag;
        private readonly int _number;
        private readonly MethodBase _method;
        private NoiseArguments(byte kind, NM_NoiseData? noise, AIGraph.AIG_CourseNode? node, float amount, bool flag, int number, MethodBase method)
        { _kind = kind; _noise = noise; _node = node; _amount = amount; _flag = flag; _number = number; _method = method; }
        internal static NoiseArguments Noise(NM_NoiseData noise, float amount, MethodBase method) => new(0, noise, null, amount, false, 0, method);
        internal static NoiseArguments MakeNoise(NM_NoiseData noise, MethodBase method) => new(1, noise, null, 0f, false, 0, method);
        internal static NoiseArguments ProcessNode(AIGraph.AIG_CourseNode node, NM_NoiseData noise, bool flag, int number, MethodBase method)
            => new(2, noise, node, 0f, flag, number, method);
        public bool Present => true;
        public object?[] Read() => _kind switch
        {
            0 => RecNoiseTrace.Arguments(_noise!, _amount, _method),
            1 => RecNoiseTrace.MakeNoiseArguments(_noise!, _method),
            _ => RecNoiseTrace.ProcessNodeArguments(_node!, _noise!, _flag, _number, _method),
        };
    }

    // Count observations retain receiver identity, but never ask Harmony to box
    // native arguments or return values that the profile does not read.
    private static void PrefixCount(object __instance, MethodBase __originalMethod, out Frame __state)
        => Begin(__instance, Array.Empty<object?>(), __originalMethod, out __state, null);
    private static void PostfixCount(object __instance, MethodBase __originalMethod, Frame __state, bool __runOriginal)
    {
        object? result = null;
        Complete(__instance, Array.Empty<object?>(), __originalMethod, ref result, __state, __runOriginal, null);
    }

    // Harmony owns one state value per invocation. Observer callbacks cannot pop a game's
    // outer frame, and legitimate game nesting has no fixed 32-frame limit.
    internal struct Frame
    {
        internal RecPatch Patch;
        internal object? Instance;
        internal object?[]? Arguments;
        internal bool Admitted;
        internal bool FirstCall;
        internal long Stamp;
        internal long CallId;
        internal long Installation;
        internal RecAcousticObservation.Scope? Acoustic;
    }

    internal static void Prefix(object __instance, object?[] __args, MethodBase __originalMethod, out Frame __state)
        => Begin(__instance, __args, __originalMethod, out __state, null);

    internal static void Begin(object __instance, object?[] __args, MethodBase __originalMethod, out Frame __state,
        Func<object?[]>? readArguments)
        => Begin(__instance, __args, __originalMethod, out __state, new FuncReader(readArguments));

    internal static void Begin<TReader>(object __instance, object?[] __args, MethodBase __originalMethod, out Frame __state,
        TReader readArguments, RecPatch? bound = null) where TReader : struct, IArgumentReader
    {
#if FORGE_DEVELOPMENT_TIMING
        using var frameCost = ForgeCore.HookCounters.Measure(ForgeCore.HookSection.DevelopmentTraceBegin);
        using var slow = DevelopmentSlowOperation.Measure("trace.begin", __originalMethod);
#endif
        __state = default;
        if (!RecObservation.TryEnter()) return;
        var cost = default(RecTraceBudget.Scope);
        try
        {
            var patch = bound == null ? RecTracerRuntime.Get(__originalMethod) : RecTracerRuntime.IsActive(bound) ? bound : null;
            if (patch == null) return;
            ref var frame = ref __state;
            frame.Patch = patch;
            frame.Installation = patch.Installation;
            frame.Instance = __instance;
            frame.Stamp = Environment.TickCount64;
            frame.FirstCall = patch.Entry.FirstStack && patch.Calls == 0;
            var admitted = patch.Gate.Admit(frame.Stamp);
            if (admitted && !RecTraceBudget.TryAdmit())
            { System.Threading.Interlocked.Increment(ref patch.BudgetDropped); admitted = false; }
            if (admitted) cost = RecTraceBudget.Measure();
            if (patch.Entry.RecordsPair && admitted) frame.CallId = patch.BeginPair();
            if (!admitted) return;
            frame.Admitted = true;
            // Arguments are kept only once the call is admitted: a rate-limited call does not make the boxed
            // array reachable from the postfix it will never write.
            frame.Arguments = __args;
            if (readArguments.Present) frame.Arguments = readArguments.Read();
            if (patch.Entry.RecordsPair)
            {
                if (patch.Entry.Acoustic != null)
                    frame.Acoustic = BeginAcoustic(patch, __instance, frame.Arguments, frame.Installation, frame.CallId);
                patch.RecordPhase(__instance, frame.Arguments, null, false, frame.CallId, "before", "entered", acousticScope: frame.Acoustic);
            }
        }
        catch (Exception error)
        {
            // The prefix runs inside the game's own call: it may record its own failure, and nothing else.
            RecAcousticObservation.Exit(__state.Acoustic);
            __state.Patch?.Fail(error);
            __state = default;
            Safe(error);
        }
        finally { cost.Dispose(); RecObservation.Exit(); }
    }

    // Keep the lease callback's closure out of Begin: C# otherwise allocates it even on a refused/count-only call.
    private static RecAcousticObservation.Scope BeginAcoustic(RecPatch patch, object? instance, object?[]? arguments,
        long installation, long callId)
        => RecAcousticObservation.Enter(patch.Entry.Acoustic!, instance, arguments, patch.Id, installation, callId,
            () => patch.Installation == installation && RecTracerRuntime.IsActive(patch));

    internal static void PostfixVoid(object __instance, object?[] __args, MethodBase __originalMethod, Frame __state, bool __runOriginal)
    {
        object? result = null;
        Postfix(__instance, __args, __originalMethod, ref result, __state, __runOriginal);
    }
    private static void Postfix(object __instance, object?[] __args, MethodBase __originalMethod, ref object? __result, Frame __state, bool __runOriginal)
        => Complete(__instance, __args, __originalMethod, ref __result, __state, __runOriginal, null);

    internal static void EndVoid(object instance, MethodBase method, Frame state, bool runOriginal, Func<object?[]> readArguments)
        => EndVoid(instance, method, state, runOriginal, new FuncReader(readArguments));

    private static void EndVoid<TReader>(object instance, MethodBase method, Frame state, bool runOriginal, TReader readArguments)
        where TReader : struct, IArgumentReader
    {
        object? result = null;
        Complete(instance, Array.Empty<object?>(), method, ref result, state, runOriginal, readArguments);
    }

    private static void Complete(object __instance, object?[] __args, MethodBase __originalMethod, ref object? __result,
        Frame __state, bool __runOriginal, Func<object?[]>? readArguments)
        => Complete(__instance, __args, __originalMethod, ref __result, __state, __runOriginal, new FuncReader(readArguments));

    private static void Complete<TReader>(object __instance, object?[] __args, MethodBase __originalMethod, ref object? __result,
        Frame __state, bool __runOriginal, TReader readArguments) where TReader : struct, IArgumentReader
    {
#if FORGE_DEVELOPMENT_TIMING
        using var frameCost = ForgeCore.HookCounters.Measure(ForgeCore.HookSection.DevelopmentTraceComplete);
        using var slow = DevelopmentSlowOperation.Measure("trace.complete", __originalMethod);
#endif
        try { CompleteCore(__instance, __args, __originalMethod, ref __result, __state, __runOriginal, readArguments); }
        finally { RecAcousticObservation.Exit(__state.Acoustic); }
    }

    private static void CompleteCore<TReader>(object __instance, object?[] __args, MethodBase __originalMethod, ref object? __result,
        Frame __state, bool __runOriginal, TReader readArguments) where TReader : struct, IArgumentReader
    {
        if (__state.Patch == null || !RecObservation.TryEnter()) return;
        var frame = __state;
        var cost = default(RecTraceBudget.Scope);
        try
        {
            var patch = frame.Patch;
            // An invocation belongs to the installation that admitted it. Re-enable must not let an older return
            // read state or satisfy a wait in the new run, including after-only profiles.
            if (!RecTracerRuntime.IsActive(patch) || frame.Installation != patch.Installation) return;
            if (!frame.Admitted)
            {
                patch.ReportOverflow(false);
                return;
            }
            cost = RecTraceBudget.Measure();
            if (!__runOriginal && !patch.Entry.RecordsPair)
            {
                RecSession.Write("tracer", "original_skipped", json =>
                {
                    json.WriteString("profile", patch.Entry.Profile);
                    json.WriteString("type", patch.Entry.Type);
                    json.WriteString("method", __originalMethod.Name);
                    json.WriteString("signature", __originalMethod.ToString());
                    json.WriteNumber("patch", patch.Id);
                    json.WriteString("completion", "original-skipped");
                    json.WriteString("observationScope", patch.ObservationScope);
                    json.WriteString("observationMoment", patch.ObservationMoment);
                    json.WriteBoolean("observationComplete", false);
                });
                patch.ReportOverflow(false);
                return;
            }
            if (readArguments.Present) __args = readArguments.Read();
            if (patch.Entry.RecordsChanges)
            {
                var key = patch.ChangeKey(__instance, __args);
                if (key == null || !patch.Changes.Changed(key)) { patch.ReportOverflow(false); return; }
            }
            // The experiments module waits on "this method was hit"; one branch on a volatile flag costs
            // nothing outside a run and keeps the observation inside the patch that already fired.
            if (__runOriginal && ExperimentTrace.Capturing && __originalMethod is MethodInfo traced)
                ExperimentTrace.Observe(patch.Entry.Type, traced.Name);
            var hasResult = patch.Entry.RecordsResult && __originalMethod is MethodInfo typed && typed.ReturnType != typeof(void);
            if (patch.Entry.RecordsPair)
            {
                patch.RecordPhase(__instance, __args, __result, hasResult && __runOriginal, frame.CallId,
                    "after", __runOriginal ? "returned" : "original-skipped", acousticScope: frame.Acoustic);
            }
            else patch.Record(__instance, frame.Arguments, __result, hasResult);
            if (frame.FirstCall) WriteStack(patch, __instance);
            patch.ReportOverflow(false);
        }
        catch (Exception error)
        {
            if (frame.Patch != null) frame.Patch.Fail(error);
            Safe(error);
        }
        finally { cost.Dispose(); RecObservation.Exit(); }
    }

    // A void finalizer observes but cannot replace, suppress or rethrow the game's exception.
    // Crashes or missing hooks leave only the before record, which remains incomplete evidence.
    internal static void Finalizer(Exception? __exception, Frame __state)
    {
        try { FinalizeCore(__exception, __state); }
        finally { RecAcousticObservation.Exit(__state.Acoustic); }
    }

    private static void FinalizeCore(Exception? __exception, Frame __state)
    {
        if (__exception == null || __state.Patch == null || !__state.Admitted || __state.CallId == 0
            || !RecObservation.TryEnter()) return;
        using var cost = RecTraceBudget.Measure();
        try
        {
            if (!RecTracerRuntime.IsActive(__state.Patch)
                || __state.Installation != __state.Patch.Installation) return;
            __state.Patch.RecordPhase(__state.Instance, __state.Arguments, null, false,
                __state.CallId, "exception", "threw", __exception, __state.Acoustic);
        }
        catch (Exception error) { Safe(error); }
        finally { RecObservation.Exit(); }
    }

    /// <summary>The managed stack of the first call of a method, which is what a profile asks for when it cannot tell
    /// from the arguments who called it.</summary>
    private static void WriteStack(RecPatch patch, object? instance)
    {
        var stack = new StackTrace(3, false).ToString();
        RecSession.Write("tracer", "first_stack", json =>
        {
            json.WriteString("profile", patch.Entry.Profile);
            json.WriteString("type", patch.Entry.Type);
            json.WriteString("method", patch.Method.Name);
            json.WriteNumber("patch", patch.Id);
            json.WriteString("stack", RecReflect.Truncate(stack, 8192));
        });
    }

    private static void Safe(Exception error)
    {
        try { RecSession.Write("tracer", "patch_error", json => json.WriteString("error", error.GetType().Name + ": " + RecReflect.Truncate(error.Message, 200))); }
        catch (Exception) { /* A recorder that cannot record its own failure must not replace the game's call. */ }
    }
}
