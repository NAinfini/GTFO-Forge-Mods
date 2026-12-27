using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using ForgeEngine.Framework;

// A public SDK example. It receives the existing host runtime; it owns no clock.
public static class ExampleModule
{
    public const string TriggerBinding = "yourname.hello.binding.signal";

    /// <summary>The one entity this example ever resolves. A real module tracks native instances
    /// (see ForgeEngine's EnemyModule); this one only shows where resolving belongs.</summary>
    private static readonly EntityReference Subject = new("yourname.hello:1", 1, 1);

    /// <summary>The sink the host handed over at registration. Static because a command handler is
    /// registered as a delegate; a real module keeps its own instance alive the same way.</summary>
    private static Action<string> writeMessage = _ => { };

    /// <summary>A reference the kernel accepts is one this module still owns and can answer for:
    /// the resolver is consulted for every entity a plan reads, not only at publish time.</summary>
    private static bool IsCurrent(EntityReference reference) => reference == Subject;

    private static readonly HandlerShape WritePorts = new HandlerShape()
        .Inputs("subject").Outputs("result").Parameters("message");
    private static readonly HandlerSlot SubjectPort = WritePorts.InputSlot("subject");
    private static readonly HandlerSlot MessageParameter = WritePorts.ParameterSlot("message");

    private static CommandResult Write(CommandContext context)
    {
        // Reading the recipient through the typed accessor is what makes a stale reference a
        // refusal: the kernel has already checked it against this module's resolver.
        if (!context.TryEntity(SubjectPort, out var subject))
            return CommandResult.Rejected("recipient-missing", "The subject input is missing.");
        // The typed parameter slot reads a compiled constant or a promoted value.
        var message = context.Text(MessageParameter) ?? "";
        // One row per recipient, in the recipient set's order, with the four shared columns first.
        // ResultRows.Of writes under the declared result port.
        var row = new
        {
            target = subject, status = CommandStatuses.Succeeded, committed = CommitStates.Confirmed,
            code = "committed", message = message + "@" + subject.Id
        };
        writeMessage(row.message);
        return CommandResult.Succeeded(ResultRows.Of(new[] { row }));
    }

    public static RuntimeModule Create(Action<string> sink)
    {
        if (sink == null) throw new ArgumentNullException(nameof(sink));
        writeMessage = sink;
        using var capabilities = JsonDocument.Parse(CapabilityRowsJson);
        var declaration = new ProviderDeclaration("yourname.hello", "1.0.0") { Kind = "extension" }
            .Declare(capabilities.RootElement.EnumerateArray().Select(row => (object)row))
            .Bind(
                new ProviderBinding(TriggerBinding, "yourname.hello.signal", "yourname.hello.signal",
                    "observe", Array.Empty<string>()),
                new ProviderBinding("yourname.hello.binding.write_message", "yourname.hello.write_message",
                    "yourname.hello.write", "execute", new[] { "yourname.hello.write" }, WritePorts));
        // The compiler embeds the fingerprint of the SDK this module actually builds against.
        // ForgeEngine owns level attachments. This extension consumes that existing entry point;
        // it registers only its own capabilities, handlers and entity namespace.
        return declaration.Module(RuntimeApi.Fingerprint,
            handlers: new Dictionary<string, CommandHandler> { ["yourname.hello.write"] = Write },
            entityResolvers: new Dictionary<string, Func<EntityReference, bool>> { ["yourname.hello"] = IsCurrent });
    }

    private const string CapabilityRowsJson = """
    [
        {
          "id":"yourname.hello.signal","owner":"yourname.hello","kind":"trigger",
          "label":"Example signal","version":"1.0.0","parameters":{},
          "graph":{"domains":["logic"],"execution":"host","inputs":[],
            "outputs":[{"id":"next","type":"execution"},{"id":"subject","type":"entity"}],
            "parameters":[]}
        },
        {
          "id":"yourname.hello.write_message","owner":"yourname.hello","kind":"action",
          "label":"Write a message","version":"1.0.0","parameters":{},
          "graph":{"domains":["logic"],"execution":"host",
            "inputs":[{"id":"in","type":"execution"},{"id":"subject","type":"entity"}],
            "outputs":[{"id":"result","type":"result","schema":"yourname.hello.result.write_message",
              "fields":[{"id":"target","type":"entity"},
                {"id":"status","type":"enum","schema":"execution_outcome"},
                {"id":"committed","type":"enum","schema":"commit_state"},
                {"id":"code","type":"string"},
                {"id":"message","type":"string"}]}],
            "parameters":[{"id":"message","type":"string","role":"value","required":true}],
            "recipients":{"input":"subject","target":"entity","cardinality":"one",
              "requires":["yourname.hello.write"],"result":"result"}}
        }
    ]
    """;
}

// In your plugin, obtain the existing IForgeEngine after its Forge Engine dependency loads.
// Keep the returned handle until the plugin is removed; do not dispose it after registration.
public static class ExampleRegistration
{
    public static RuntimeModuleHandle Register(IForgeEngine runtime, Action<string> log)
        => runtime.RegisterModule(ExampleModule.Create(log), RuntimeLogLevel.Error);

    // Call from an authorized host gameplay callback with a current recipient and unique event ID.
    // Values are written by the trigger row's output position: `subject` is its second output.
    public static DispatchResult Publish(RuntimeModuleHandle registration, EntityReference subject,
        string eventId, long tick, string scopeId)
    {
        var raised = registration.BeginEvent(registration.SubscriptionGate(ExampleModule.TriggerBinding));
        raised.Values.Entity(1, subject);
        return raised.Raise(eventId, subject.WorldEpoch, tick, scopeId);
    }

    // Cancel this module's queued work when its scope ends; dispose only when the module is removed.
    public static void Unregister(RuntimeModuleHandle registration, string scopeId)
    {
        registration.CancelScope(scopeId);
        registration.Dispose();
    }
}
