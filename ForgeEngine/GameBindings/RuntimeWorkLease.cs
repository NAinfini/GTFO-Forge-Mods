using System;
using System.Threading;
namespace ForgeEngine.GameBindings;

public sealed class RuntimeWorkLease : IDisposable
{
    private readonly CancellationTokenSource _source = new();
    private readonly Action<string, Exception> _fault;
    internal readonly long? Epoch;
    internal Action? Release;
    public string Consumer { get; }
    public string Status { get; private set; } = "active";
    public CancellationToken Cancellation => _source.Token;
    internal RuntimeWorkLease(string consumer, long? epoch, Action<string, Exception> fault)
    { Consumer = consumer; Epoch = epoch; _fault = fault; }
    internal bool Active(long epoch)
    {
        if (Status == "active" && Epoch.HasValue && Epoch.Value != epoch) End("world-epoch-ended");
        return Status == "active";
    }
    internal void End(string status)
    {
        if (Status != "active") return;
        Status = status;
        var release = Release;
        Release = null;
        release?.Invoke();
        try { _source.Cancel(); }
        catch (AggregateException error) { _fault(Consumer, error); }
    }
    public void Dispose() => End("cancelled");
}

