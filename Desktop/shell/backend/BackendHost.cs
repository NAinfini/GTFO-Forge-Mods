using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization;

[assembly: System.Runtime.Versioning.SupportedOSPlatform("windows")]

namespace ForgeDesktop.Backend;

public sealed class BackendException(string code, string message, string? detail = null) : Exception(message)
{
    public string Code { get; } = code;
    // What the refusal is about, for a page that words it itself (a folder).
    public string? Detail { get; } = detail;
}

// Portable data directory: DesktopData next to the exe, or --data-dir.
public static class Paths
{
    public static string Data { get; set; } = Path.Combine(AppContext.BaseDirectory, "DesktopData");
    public static List<string> FormerData { get; } = new();
    public static string Cache => Path.Combine(Data, "cache");
    public static string GameCache { get; set; } = Environment.GetEnvironmentVariable("FORGE_GAME_CACHE") is { Length: > 0 } dir ? Path.GetFullPath(dir) :
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "ForgeDesktopCache", "game");
    public static string Logs => Path.Combine(Data, "logs");
    public static string Projects => Path.Combine(Data, "projects");
    public static string Settings => Path.Combine(Data, "settings.json");
}

public static class Log
{
    static readonly Lock Gate = new();
    public static void Write(string text, bool echo = true)
    {
        var line = $"{DateTime.Now:yyyy-MM-dd HH:mm:ss} {text}";
        lock (Gate)
        {
            if (echo) Console.Error.WriteLine(line);
            Directory.CreateDirectory(Paths.Logs);
            var file = Path.Combine(Paths.Logs, "backend.log");
            if (File.Exists(file) && new FileInfo(file).Length > 2 << 20)
                for (int i = 3; i >= 1; i--)
                {
                    var from = i == 1 ? file : Path.Combine(Paths.Logs, $"backend.{i - 1}.log");
                    if (File.Exists(from)) File.Move(from, Path.Combine(Paths.Logs, $"backend.{i}.log"), true);
                }
            File.AppendAllText(file, line + Environment.NewLine);
        }
    }
}

// Newline-delimited JSON protocol on stdio: {id, method, params} in, {id, result|error} or {event, data} out.
public static class BackendHost
{
    static readonly Lock Out = new();
    static readonly TextWriter Stdout = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)) { AutoFlush = true };

    public static readonly JsonSerializerOptions Json = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        DictionaryKeyPolicy = null,
        WriteIndented = true,
        DefaultIgnoreCondition = JsonIgnoreCondition.Never,
        Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
        Converters = { new JsonStringEnumConverter(JsonNamingPolicy.CamelCase) },
    };
    static readonly JsonSerializerOptions Line = new(Json) { WriteIndented = false };

    public static void Send(object message)
    {
        var line = JsonSerializer.Serialize(message, Line);
        lock (Out) Stdout.WriteLine(line);
    }

    // Negative ids are background work and report no progress.
    public static void Progress(long id, int done, int total, string text)
    {
        if (id >= 0) Send(new { @event = "progress", data = new { id, done, total, text } });
    }

    public static void ParseArgs(string[] args)
    {
        for (int i = 0; i < args.Length - 1; i++)
            if (args[i] == "--data-dir") Paths.Data = Path.GetFullPath(args[i + 1]);
            else if (args[i] == "--former-data-dir") Paths.FormerData.Add(Path.GetFullPath(args[i + 1]));
            else if (args[i] == "--manifest") ProgramManifest.Current = ProgramManifest.Load(Path.GetFullPath(args[i + 1]));
        // `--methods a,b,x.*` runs after `--manifest` so it overrides the manifest's list.
        for (int i = 0; i < args.Length - 1; i++)
            if (args[i] == "--methods") ProgramManifest.Current = ProgramManifest.Current with { Methods = args[i + 1].Split([',', ' '], StringSplitOptions.RemoveEmptyEntries) };
    }

    public static async Task Run(
        string[] args,
        Func<string, JsonObject, long, object?>? call = null,
        Func<Exception, (string Code, string Message)?>? mapError = null,
        Action? onStart = null,
        string? version = null)
    {
        ParseArgs(args);
        Directory.CreateDirectory(Paths.Data);
        onStart?.Invoke();
        Log.Write($"backend {version ?? DesktopMethods.Version} data {Paths.Data}");

        var dispatch = call ?? ((m, p, id) => DesktopMethods.Call(m, p, id));
        var stdin = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false));
        var running = new List<Task>();
        while (await stdin.ReadLineAsync() is { } line)
        {
            if (string.IsNullOrWhiteSpace(line)) continue;
            running.RemoveAll(t => t.IsCompleted);
            running.Add(Task.Run(() => Handle(line, dispatch, mapError)));
        }
        await Task.WhenAll(running);
    }

    static void Handle(string line, Func<string, JsonObject, long, object?> dispatch, Func<Exception, (string Code, string Message)?>? mapError)
    {
        JsonNode? id = null;
        try
        {
            JsonObject request;
            string method;
            long number;
            try
            {
                request = JsonNode.Parse(line)!.AsObject();
                id = request["id"]?.DeepClone();
                number = id is null ? 0 : (long)id;
                method = (string?)request["method"] ?? throw new BackendException("bad-request", "method missing");
            }
            catch (Exception e) when (e is JsonException or InvalidOperationException or FormatException or NullReferenceException)
            {
                throw new BackendException("bad-request", $"Not a request: {e.Message}");
            }
            var result = dispatch(method, request["params"] as JsonObject ?? new JsonObject(), number);
            Send(new { id, result });
        }
        catch (Exception e)
        {
            var (code, message) = mapError?.Invoke(e) ?? (e switch
            {
                BackendException b => (b.Code, b.Message),
                FileNotFoundException or DirectoryNotFoundException => ("not-found", e.Message),
                IOException when (e.HResult & 0xFFFF) is 32 or 33 => ("file-in-use", e.Message),
                _ => ("internal", e.Message),
            });
            if (code == "internal") Log.Write($"error {e}");
            else Log.Write($"{code}: {message}", echo: false);
            Send(new { id, error = new { code, message, detail = (e as BackendException)?.Detail } });
        }
    }
}

static class Entry
{
    static Task Main(string[] args) => BackendHost.Run(args);
}
