using System;
using System.Text.Json;
using ForgeEngine.Framework;
using ForgeEngine.Logging;

namespace ForgeEngine.GameBindings;

/// <summary>One attribute bonus as the clients and the next host read it: the id the host's own table knows it by,
/// whom it is on, what it is worth and the effect that ends it.</summary>
internal sealed record CarriedModifier(uint Id, EntityReference Target, int Modifier, double Amount, JsonElement? Handle);

/// <summary>A ledger only the host keeps, carried in the session's state document so that the next host can go on with
/// it. Every other machine holds the last rows it was given; the machine a migration makes the
/// host takes them once (<see cref="TryTake"/>) and binds them to its own native objects. The migration mirror reads the
/// ledger whole each time, so a change needs no announcement; only a ledger the clients act on while the host stands
/// announces its changes (<see cref="Changed"/>, <see cref="TryFollow"/>). A checkpoint does not put a
/// host's own ledger back: what such a ledger names lives on through the reload, or is bound again by its owner.</summary>
internal sealed class HostCarriedRows : IDisposable
{
    private readonly RuntimeKernel _kernel;
    private readonly string _key;
    private readonly Func<JsonElement> _capture;
    private readonly DomainStateChannel.NativeStateSource _source;
    private readonly RuntimeLifecycleSubscription _lifecycle;
    private JsonElement? _held;
    private bool _host, _migrated, _fresh;

    internal HostCarriedRows(IForgeEngine kernel, RuntimeModuleHandle registration, string key, Func<JsonElement> capture)
    {
        _kernel = (RuntimeKernel)kernel;
        _key = key;
        _capture = capture;
        _source = DomainStateChannel.RegisterNativeState(kernel, key, () => _held ?? _capture(), Restore);
        _lifecycle = registration.ObserveLifecycle(value =>
        {
            _host = value.Current.IsHost == true;
            // The state a migration restores follows this notification.
            if (value.Kind == RuntimeLifecycleKind.WorldChanged) { _held = null; _fresh = false; _migrated = value.IsMigration; }
        });
    }

    private void Restore(JsonElement rows)
    {
        if (_host && !_migrated) return;
        _held = rows.Clone();
        _fresh = true;
        _migrated = false;
    }

    /// <summary>The host's ledger changed and the clients follow it: the session's next change carries it.</summary>
    internal void Changed() { if (_host) _source.Changed(); }

    /// <summary>The host's rows on a machine that is not the host, once after each time they arrived.</summary>
    internal bool TryFollow(out JsonElement rows)
    {
        rows = default;
        if (_host || !_fresh || _held is not { } held) return false;
        _fresh = false;
        rows = held;
        return true;
    }

    /// <summary>The rows the previous host left, once, on the machine that is the host now. The caller reads them on a
    /// tick, when the native objects of the world they name are tracked again.</summary>
    internal bool TryTake(out JsonElement rows)
    {
        rows = default;
        if (!_host || _held is not { } held) return false;
        _held = null;
        rows = held;
        if (_kernel.RuntimeLogs(RuntimeLogLevel.Info))
            _kernel.LogRuntime(RuntimeLogLevel.Info, RuntimeHostLogCodes.HostLedger, new RuntimeLogFacts
            { Values = new[] { RuntimeLogValue.Of("key", _key), RuntimeLogValue.Quote("rows", held.GetRawText()) } });
        return true;
    }

    public void Dispose() { _lifecycle.Dispose(); _source.Dispose(); }
}
