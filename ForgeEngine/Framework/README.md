# Forge Engine Framework SDK

`ForgeEngine.Framework` provides the engine-agnostic execution kernel, plan validator, module registry, scheduler, and variable/handle tables used by `ForgeEngine.dll`. Because it has zero references to Unity or GTFO interop assemblies, you can build and unit-test custom providers offline.

## Building Offline

```powershell
dotnet build ForgeEngine/Framework/ForgeEngine.Framework.csproj -c Release --artifacts-path artifacts/dotnet
```

## Core Concepts

### Kernel Architecture

The execution kernel (`RuntimeKernel`) separates concerns into internal subsystems under `Framework/Execution/`:
- **Registry & Plans**: Validates module declarations, bindings, capability graphs, and compiled flat plans (`.plan.forge`).
- **Scheduler & Flow**: Runs single-threaded simulation ticks, bounded queues, timed delays, ramps, repeats, and `for_each` loops.
- **Variables & Gates**: Stores scoped variables (up to `RuntimeVariableContract.MaximumEntries = 4096`), `once` latches, and wait subscriptions.
- **Entities & Outcomes**: Resolves entity IDs via provider-owned `EntityResolvers` and aggregates per-target `CommandResult` / `ResultRows` outputs.

### Registering a Module

In-game, fetch `IForgeEngine? runtime = ForgeEngine.Plugin.Runtime` during `BasePlugin.Load()` and call `runtime.RegisterModule(module, logLevel)` before the first `FixedUpdate` freezes registration.

- Pass `RuntimeApi.Fingerprint` when constructing `RuntimeModule` so incompatible SDK builds fail loudly with `api-fingerprint` at registration time.
- Set `RuntimeModule.Package` (`Owner-Name`) and list any provider `dependencies` (`Owner-Name-x.y.z`); dependencies are verified atomically on registration.
- Attachment kinds (such as `level`, `player`, `map-object`, `enemy-type`, `gear-block`) are matched exclusively by the provider that owns each kind via `AttachmentMatchers` (`AttachmentMatcherRegistration.ByScope` or `BySubject`).

## Minimal Provider Example

The snippet below declares one trigger (`ping`), one action (`say`), a level attachment matcher, registers a read-only trigger observer, and raises an event:

```csharp
using System;
using System.Collections.Generic;
using ForgeEngine.Framework;

const string Id = "example.hello";
var said = 0;

object Graph(string kind) => new
{
    domains = new[] { "logic" },
    execution = "host",
    inputs = kind == "action" ? new object[] { new { id = "in", type = "execution" } } : Array.Empty<object>(),
    outputs = new object[] { new { id = "next", type = "execution" } },
    parameters = Array.Empty<object>()
};

var declaration = new ProviderDeclaration(Id, "1.0.0") { Kind = "extension" }
    .Declare(
        new { id = Id + ".trigger.ping", owner = Id, kind = "trigger", label = "Ping", version = "1.0.0", parameters = new { }, graph = Graph("trigger") },
        new { id = Id + ".action.say", owner = Id, kind = "action", label = "Say", version = "1.0.0", parameters = new { }, graph = Graph("action") })
    .Bind(
        new ProviderBinding(Id + ".binding.ping", Id + ".trigger.ping", Id + ".handler.ping", "observe", Array.Empty<string>()),
        new ProviderBinding(Id + ".binding.say", Id + ".action.say", Id + ".handler.say", "execute", Array.Empty<string>(), new HandlerShape()));

var module = new RuntimeModule(
    RuntimeKernel.ApiVersion,
    RuntimeApi.Fingerprint,
    declaration,
    new Dictionary<string, CommandHandler>
    {
        [Id + ".handler.say"] = _ => { said++; return CommandResult.Succeeded(RuntimeJson.EmptyObject); }
    })
{
    AttachmentMatchers = new Dictionary<string, AttachmentMatcherRegistration>
    {
        ["level"] = AttachmentMatcherRegistration.ByScope((_, reference) => reference == "example.level")
    }
};

var handle = runtime.RegisterModule(module, RuntimeLogLevel.Error);

// Optional: observe accepted trigger events without modifying dispatch
var seen = new List<string>();
using var subscription = handle.ObserveTrigger(Id + ".binding.ping", view => seen.Add(view.EventId));

// Fire the trigger event
var result = handle.BeginEvent(handle.SubscriptionGate(Id + ".binding.ping"))
    .Raise("ping-1", 1, 1, "example");
```

Minimal compiled `.plan.forge` targeting that provider:

```json
{
  "schemaVersion": "1.0.0",
  "kind": "forge-engine-plan",
  "planId": "example.hello.plan",
  "domain": "logic",
  "runtime": { "id": "forge.runtime", "major": 1, "minMinor": 0 },
  "resource": { "id": "example.hello", "revision": "1" },
  "attachments": [{ "kind": "level", "reference": "example.level" }],
  "dependencies": [],
  "permissions": [],
  "layoutHash": "c71ca8b6fbf820a87ef7a7147ec6628bde145477463bd817e4f0195e77ef76a0",
  "limits": { "maxCausalDepth": 16, "maxCommandsPerTick": 512, "maxEventsPerTick": 128, "maxQueuedEvents": 1024 },
  "bindings": ["example.hello.binding.ping", "example.hello.binding.say"],
  "entrypoints": [
    {
      "nodeId": "Ping",
      "binding": 0,
      "constants": [],
      "promoted": [],
      "start": 0,
      "steps": [
        { "nodeId": "Say", "nodeKind": "action", "binding": 1, "constants": [], "promoted": [], "inputs": [], "successors": [null] }
      ]
    }
  ]
}
```

## Action Handlers & Target Resolution

- **Empty target set**: Return `CommandResult.NoTargets()`. The kernel treats this as a confirmed no-op and continues the graph flow.
- **Per-target outcomes**: Populate `ResultRows` on the `result` output port (`ResultRows.Of`) using `RowWriter`. Each row carries an explicit recipient reference, status, commit state, and `ResultCode`.
- **Stopping execution (`stop-entrypoint`)**: When an action is refused, fails, expires, or is cancelled, the kernel stops that execution path cleanly without advancing subsequent sequence branches or loop iterations.
- **Waitable triggers**: Any `observe` trigger binding marked with `Waitable = true` can resume a plan's wait node (`wait-event`) when matching events arrive.

## Entity Queries, Leases & Diagnostics

- **Allocation-free frame queries**: `IForgeEngine` provides pooled/list-reusing methods (`TryEnumerateEntityCandidates`, `TryInspectEntitySnapshots`, `TryInspectEntityPoses`) alongside allocation-backed helpers (`InspectEntities`, `InspectChildren`, `ZoneOfEntity`, `AreaOfEntity`).
- **Schedules & Numeric Leases**: Modules can schedule delayed/periodic callbacks on `handle.Schedule(...)` and contribute stacked numeric modifiers on entities via `handle.AcquireNumericLease(...)`, both automatically cleaned up when the world resets or the module disposes.
- **Execution Budgets**: Per-tick limits prevent runaway feedback loops (`maxCausalDepth`, `maxCommandsPerTick`, `maxEventsPerTick`, `maxQueuedEvents`). Exceeding a budget aborts the active event with `budget.exceeded`.
- **Logging**: Structured runtime events (`plan.loaded`, `plan.rejected`, `trigger.fired`, `step.finished`, `observer.failed`, etc.) flow to attached `IRuntimeLogSink` instances respecting the configured `RuntimeLogLevel`.
