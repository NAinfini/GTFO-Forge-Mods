using System;
using System.Globalization;
using ForgeEngine.Framework;
using GameData;
using LevelGeneration;

namespace ForgeMap.Native;

/// <summary>Enemies spawned by a native event at a position (event 16). The native event never reads <c>Position</c>: it spawns at the node
/// closest to a world event object its <c>WorldEventObjectFilter</c> names, and without a name it only logs a failure. An event that authors a
/// position and names no object therefore gets an object of its own there, registered just before the native body reads the filter; the pick, the
/// count and the spawn stay native. A named object wins over the position. Every machine runs the event and makes the same object by the same
/// name, so nothing is sent. The name is written into the event's data, which outlives the level, and is made again from the position in the
/// next one.</summary>
internal static class SpawnPointObjects
{
    private const string Prefix = "forge-spawn-point:";
    /// <summary>How far from the authored position its navigation node may be, in metres.</summary>
    private const float NodeSampleDistance = 2f;

    private static readonly LG_WorldEventObject[] Found = new LG_WorldEventObject[1];

    internal static void Ensure(WardenObjectiveEventData? data)
    {
        if (data == null || data.Type != eWardenObjectiveEventType.SpawnEnemyOnPoint) return;
        var filter = data.WorldEventObjectFilter;
        if (!string.IsNullOrWhiteSpace(filter) && !filter.StartsWith(Prefix, StringComparison.Ordinal)) return;
        var position = data.Position;
        if (position.x == 0f && position.y == 0f && position.z == 0f) return;
        var name = Prefix + position.x.ToString("R", CultureInfo.InvariantCulture) + "/" + position.y.ToString("R", CultureInfo.InvariantCulture)
            + "/" + position.z.ToString("R", CultureInfo.InvariantCulture) + ";";
        try
        {
            if (WorldEventManager.GetWorldEventObjectsNonAlloc(name, Found) == 0)
            {
                if (!ForgeCore.Level.CourseNodeAt(position, NodeSampleDistance, out var node, out _, (int)data.DimensionIndex)
                    || node!.m_area is not { WasCollected: false } area) { Refuse(name, "no-course-node"); return; }
                ZoneLandingObjects.Register(name, area, position);
                MapLog.Record(RuntimeLogLevel.Info, MapLogCodes.SpawnPoint, "Spawn point object registered for a native enemy spawn event.",
                    RuntimeLogValue.Quote("filter", name));
            }
            data.WorldEventObjectFilter = name;
        }
        catch (Exception error) { Refuse(name, "exception:" + error.GetType().Name); }
    }

    private static void Refuse(string name, string reason) =>
        MapLog.Record(RuntimeLogLevel.Error, MapLogCodes.SpawnPointRefused, "The spawn point object was not made; the native event spawns nothing.",
            RuntimeLogValue.Quote("filter", name), RuntimeLogValue.Of("reason", reason));
}
