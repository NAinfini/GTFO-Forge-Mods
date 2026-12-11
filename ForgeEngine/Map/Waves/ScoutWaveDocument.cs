using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using System.Text.RegularExpressions;
using ForgeCore;

namespace ForgeMap;

internal sealed record ScoutFixedWaveRow(MapLevelReference Level, string FixedEnemyId, string WaveAddress);
internal sealed record ScoutZoneWaveRow(MapLevelReference Level, int Dimension, int Layer, int LocalIndex, string WaveAddress);
internal sealed record ScoutEnemyTypeWaveRow(MapLevelReference Level, uint EnemyTypeId, string WaveAddress);

internal sealed record ScoutWaveDocument(
    IReadOnlyList<ScoutFixedWaveRow> Fixed,
    IReadOnlyList<ScoutZoneWaveRow> Zones,
    IReadOnlyList<ScoutEnemyTypeWaveRow> EnemyTypes)
{
    internal const string FileNameOnly = "scout-waves.forge";
    internal static ScoutWaveDocument Empty { get; } = new(
        Array.Empty<ScoutFixedWaveRow>(),
        Array.Empty<ScoutZoneWaveRow>(),
        Array.Empty<ScoutEnemyTypeWaveRow>());
}

internal readonly record struct ScoutWaveLookupMatch(int Priority, string WaveAddress);

internal sealed class ScoutWaveTable
{
    private readonly Dictionary<(MapLevelReference Level, string FixedId), string> _fixed = new();
    private readonly Dictionary<(MapLevelReference Level, int Dimension, int Layer, int LocalIndex), string> _zones = new();
    private readonly Dictionary<(MapLevelReference Level, uint EnemyTypeId), string> _enemyTypes = new();
    private readonly HashSet<MapLevelReference> _levels = new();

    private ScoutWaveTable() { }

    internal static ScoutWaveTable Combine(IEnumerable<ScoutWaveDocument> documents)
    {
        var table = new ScoutWaveTable();
        foreach (var doc in documents)
        {
            foreach (var row in doc.Fixed)
            {
                table._fixed[(row.Level, row.FixedEnemyId)] = row.WaveAddress;
                table._levels.Add(row.Level);
            }
            foreach (var row in doc.Zones)
            {
                table._zones[(row.Level, row.Dimension, row.Layer, row.LocalIndex)] = row.WaveAddress;
                table._levels.Add(row.Level);
            }
            foreach (var row in doc.EnemyTypes)
            {
                table._enemyTypes[(row.Level, row.EnemyTypeId)] = row.WaveAddress;
                table._levels.Add(row.Level);
            }
        }
        return table;
    }

    internal bool HasLevel(MapLevelReference level) => _levels.Contains(level);

    /// <summary>4 级优先级解析：1 单只固定触手 > 2 所在区域 > 3 触手敌种 > 4 关卡默认（返回 null）。</summary>
    internal ScoutWaveLookupMatch? Resolve(
        MapLevelReference level,
        string? fixedEnemyId,
        (int Dimension, int Layer, int LocalIndex)? zone,
        uint enemyTypeId)
    {
        if (!string.IsNullOrEmpty(fixedEnemyId) && _fixed.TryGetValue((level, fixedEnemyId), out var fixedWave))
            return new ScoutWaveLookupMatch(1, fixedWave);
        if (zone is { } z && _zones.TryGetValue((level, z.Dimension, z.Layer, z.LocalIndex), out var zoneWave))
            return new ScoutWaveLookupMatch(2, zoneWave);
        if (enemyTypeId > 0 && _enemyTypes.TryGetValue((level, enemyTypeId), out var typeWave))
            return new ScoutWaveLookupMatch(3, typeWave);
        return null;
    }
}

internal static class ScoutWaveDocuments
{
    public static ScoutWaveDocument Read(string json)
    {
        try
        {
            using var document = JsonDocument.Parse(json);
            var root = document.RootElement;
            Fields(root, "$", "schemaVersion", "fixed", "zones", "enemyTypes");
            if (!FormatVersion.Matches(root)) Fail("scout-wave-schema", "$.schemaVersion");

            var fixedRows = new List<ScoutFixedWaveRow>();
            if (root.TryGetProperty("fixed", out var fixedArray))
            {
                if (fixedArray.ValueKind != JsonValueKind.Array) Fail("scout-wave-fixed", "$.fixed");
                foreach (var row in fixedArray.EnumerateArray())
                {
                    Fields(row, "fixed[]", "level", "fixedEnemyId", "wave");
                    var level = Level(row, "fixed[]");
                    var fixedEnemyId = Text(row, "fixedEnemyId", "fixed[]");
                    var wave = Wave(row, "fixed[]");
                    fixedRows.Add(new ScoutFixedWaveRow(level, fixedEnemyId, wave));
                }
            }

            var zoneRows = new List<ScoutZoneWaveRow>();
            if (root.TryGetProperty("zones", out var zoneArray))
            {
                if (zoneArray.ValueKind != JsonValueKind.Array) Fail("scout-wave-zones", "$.zones");
                foreach (var row in zoneArray.EnumerateArray())
                {
                    Fields(row, "zones[]", "level", "dimension", "layer", "localIndex", "wave");
                    var level = Level(row, "zones[]");
                    var dimension = Int(row, "dimension", "zones[]", 0, 64);
                    var layer = Int(row, "layer", "zones[]", 0, 2);
                    var localIndex = Int(row, "localIndex", "zones[]", 0, 1024);
                    var wave = Wave(row, "zones[]");
                    zoneRows.Add(new ScoutZoneWaveRow(level, dimension, layer, localIndex, wave));
                }
            }

            var typeRows = new List<ScoutEnemyTypeWaveRow>();
            if (root.TryGetProperty("enemyTypes", out var typeArray))
            {
                if (typeArray.ValueKind != JsonValueKind.Array) Fail("scout-wave-types", "$.enemyTypes");
                foreach (var row in typeArray.EnumerateArray())
                {
                    Fields(row, "enemyTypes[]", "level", "enemyTypeId", "wave");
                    var level = Level(row, "enemyTypes[]");
                    var enemyTypeId = UInt(row, "enemyTypeId", "enemyTypes[]", 1u, uint.MaxValue);
                    var wave = Wave(row, "enemyTypes[]");
                    typeRows.Add(new ScoutEnemyTypeWaveRow(level, enemyTypeId, wave));
                }
            }

            return new ScoutWaveDocument(fixedRows.AsReadOnly(), zoneRows.AsReadOnly(), typeRows.AsReadOnly());
        }
        catch (Exception error) when (error is JsonException or InvalidOperationException or KeyNotFoundException or OverflowException)
        {
            throw new FormatException("scout-wave-invalid: " + error.GetType().Name, error);
        }
    }

    private static void Fields(JsonElement element, string where, params string[] allowed)
    {
        if (element.ValueKind != JsonValueKind.Object) Fail("scout-wave-object", where);
        foreach (var property in element.EnumerateObject())
            if (!allowed.Contains(property.Name, StringComparer.Ordinal))
                Fail("scout-wave-field", where + "." + property.Name);
    }

    private static string Text(JsonElement element, string name, string where)
    {
        if (!element.TryGetProperty(name, out var value) || value.ValueKind != JsonValueKind.String) Fail("scout-wave-text", where + "." + name);
        var text = value.GetString();
        if (string.IsNullOrWhiteSpace(text)) Fail("scout-wave-text", where + "." + name);
        return text!;
    }

    private static string Wave(JsonElement element, string where)
    {
        var wave = Text(element, "wave", where);
        if (wave.Length > 256 || wave.Trim() != wave || !Regex.IsMatch(wave, @"^forge\.wave/[^/]+/[^/]+/[0-9]+$", RegexOptions.CultureInvariant))
            Fail("scout-wave-address", wave);
        return wave;
    }

    private static MapLevelReference Level(JsonElement element, string where)
        => MapLevelReference.TryParse(Text(element, "level", where)) ?? throw new FormatException("scout-wave-level: " + where);

    private static int Int(JsonElement element, string name, string where, int min, int max)
    {
        int n = 0;
        if (!element.TryGetProperty(name, out var value) || value.ValueKind != JsonValueKind.Number || !value.TryGetInt32(out n) || n < min || n > max)
            Fail("scout-wave-number", where + "." + name);
        return n;
    }

    private static uint UInt(JsonElement element, string name, string where, uint min, uint max)
    {
        uint n = 0;
        if (!element.TryGetProperty(name, out var value) || value.ValueKind != JsonValueKind.Number || !value.TryGetUInt32(out n) || n < min || n > max)
            Fail("scout-wave-number", where + "." + name);
        return n;
    }

    [System.Diagnostics.CodeAnalysis.DoesNotReturn]
    private static void Fail(string code, string detail) => throw new FormatException(code + ": " + detail);
}
