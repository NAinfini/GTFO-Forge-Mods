using System;
using System.Collections.Generic;
using AIGraph;
using Enemies;
using ForgeCore;
using ForgeEngine.Framework;
using GameData;
using UnityEngine;

namespace ForgeMap.Native;

/// <summary>
/// 触手（Scout）四级优先级波次覆盖会话：
/// 1. 单只固定触手（fixedEnemyId）
/// 2. 触手所在区域（dimension, layer, localIndex）
/// 3. 触手敌种（EnemyDataID）
/// 4. 关卡全局默认（不拦截，走原版 Expedition.ScoutWaveSettings / ScoutWavePopulation）
/// </summary>
internal sealed class ScoutWaveSession : IDisposable
{
    internal static ScoutWaveSession? Current { get; private set; }

    internal sealed class ActiveScreamContext
    {
        internal ActiveScreamContext(WaveResource resource, int priority, string source)
        {
            Resource = resource;
            Priority = priority;
            Source = source;
        }
        internal WaveResource Resource { get; }
        internal int Priority { get; }
        internal string Source { get; }
        internal bool Consumed { get; set; }
    }

    [ThreadStatic]
    private static ActiveScreamContext? _active;

    internal readonly struct ScreamScope : IDisposable
    {
        private readonly bool _entered;
        private readonly ActiveScreamContext? _previous;
        private readonly ExpeditionData? _expedition;
        private readonly uint _savedSettings;
        private readonly uint _savedPopulation;
        private readonly bool _restoreExpedition;

        internal ScreamScope(
            ActiveScreamContext? previous,
            ExpeditionData? expedition,
            uint savedSettings,
            uint savedPopulation,
            bool restoreExpedition)
        {
            _entered = true;
            _previous = previous;
            _expedition = expedition;
            _savedSettings = savedSettings;
            _savedPopulation = savedPopulation;
            _restoreExpedition = restoreExpedition;
        }

        public void Dispose()
        {
            if (!_entered) return;
            if (_restoreExpedition && _expedition != null)
                RestoreExpedition(_expedition, _savedSettings, _savedPopulation);
            _active = _previous;
        }
    }

    private static void RestoreExpedition(ExpeditionData expedition, uint savedSettings, uint savedPopulation)
    {
        try
        {
            expedition.ScoutWaveSettings = savedSettings;
            expedition.ScoutWavePopulation = savedPopulation;
        }
        catch (Exception error)
        {
            MapLog.Contained("scout-wave.restore-expedition", error);
        }
    }

    private readonly Func<MapLevelReference?> _level;
    private readonly Func<FixedPlacementSession?> _placements;
    private readonly Func<WaveResourceSession?> _waves;
    private ScoutWaveTable _table = ScoutWaveTable.Combine(Array.Empty<ScoutWaveDocument>());
    private bool _disposed;

    private ScoutWaveSession(
        Func<MapLevelReference?> level,
        Func<FixedPlacementSession?> placements,
        Func<WaveResourceSession?> waves,
        IEnumerable<ScoutWaveDocument> documents)
    {
        _level = level;
        _placements = placements;
        _waves = waves;
        Admit(documents);
    }

    internal static ScoutWaveSession Start(
        Func<MapLevelReference?> level,
        Func<FixedPlacementSession?> placements,
        Func<WaveResourceSession?> waves,
        IEnumerable<ScoutWaveDocument> documents)
    {
        var session = new ScoutWaveSession(level, placements, waves, documents);
        Current = session;
        return session;
    }

    internal void Admit(IEnumerable<ScoutWaveDocument> documents)
        => _table = ScoutWaveTable.Combine(documents ?? Array.Empty<ScoutWaveDocument>());

    internal static ScreamScope EnterScream(EnemyAgent? enemy)
    {
        var self = Current;
        if (self == null || self._disposed || !Session.IsHost || enemy == null || enemy.WasCollected)
            return default;
        if (self._level() is not { } level || !self._table.HasLevel(level))
            return default;
        if (self._waves() is not { } waveSession)
            return default;

        string? fixedId = self._placements()?.TryFindFixedEnemyId(enemy);
        (int Dimension, int Layer, int LocalIndex)? zoneCoords = null;
        try
        {
            var zone = enemy.CourseNode?.m_zone;
            if (zone != null && !zone.WasCollected && zone.m_layer != null)
                zoneCoords = ((int)zone.m_dimensionIndex, (int)zone.m_layer.m_type, (int)zone.LocalIndex);
        }
        catch
        {
            zoneCoords = null;
        }

        if (self._table.Resolve(level, fixedId, zoneCoords, enemy.EnemyDataID) is not { } match)
            return default;

        var resource = waveSession.Registry.Resolve(match.WaveAddress, level.ToString());
        if (resource == null || resource.NativeMembers.Count == 0)
            return default;

        var previous = _active;
        _active = new ActiveScreamContext(resource, match.Priority, fixedId ?? enemy.EnemyDataID.ToString());

        ExpeditionData? expedition = null;
        uint savedSettings = 0, savedPopulation = 0;
        bool patched = false;
        try
        {
            expedition = RundownManager.ActiveExpedition?.Expedition;
            if (expedition != null && (expedition.ScoutWaveSettings == 0 || expedition.ScoutWavePopulation == 0))
            {
                savedSettings = expedition.ScoutWaveSettings;
                savedPopulation = expedition.ScoutWavePopulation;
                expedition.ScoutWaveSettings = resource.NativeMembers[0].SettingsId;
                expedition.ScoutWavePopulation = resource.NativeMembers[0].PopulationId;
                patched = true;
            }
        }
        catch (Exception error)
        {
            MapLog.Contained("scout-wave.patch-expedition", error);
        }

        return new ScreamScope(previous, expedition, savedSettings, savedPopulation, patched);
    }

    internal static bool TryIntercept(ForgeCore.SurvivalWaveStart call)
    {
        if (_active is not { Consumed: false } active) return false;
        var self = Current;
        if (self == null || self._disposed || self._waves() is not { } waveSession) return false;

        active.Consumed = true;
        call.Refuse();
        var refusal = AlarmWaveActions.StartScoutOverride(
            waveSession,
            active.Resource,
            call.RefNode,
            call.SpawnType,
            call.SpawnDelay,
            call.AreaDistance,
            call.Position,
            call.CustomSpawnDirection,
            call.SpawnDirection,
            call.WorldEventFilter ?? "");

        if (MapLog.Logs(refusal == null ? RuntimeLogLevel.Info : RuntimeLogLevel.Error))
        {
            MapLog.Record(
                refusal == null ? RuntimeLogLevel.Info : RuntimeLogLevel.Error,
                MapLogCodes.NativeReport,
                refusal == null ? "Scout wave override triggered." : "Scout wave override refused: " + refusal,
                RuntimeLogValue.Of("source", "scout-wave"),
                RuntimeLogValue.Of("priority", (long)active.Priority),
                RuntimeLogValue.Quote("scout", active.Source),
                RuntimeLogValue.Quote("wave", active.Resource.Address),
                RuntimeLogValue.Quote("refusal", refusal ?? ""));
        }
        return true;
    }

    public void Dispose()
    {
        if (_disposed) return;
        _disposed = true;
        if (ReferenceEquals(Current, this)) Current = null;
    }
}
