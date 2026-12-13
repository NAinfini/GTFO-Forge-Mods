using System;
using System.Collections.Generic;
using ForgeUI;
using UnityEngine;

namespace ForgeDevelopment.Native;

// Both input leases end on release or world change. Neither sends operating system input.
internal static class GameInputDrive
{
    private static readonly Dictionary<string, KeyAction> Keys = new();
    private static long _world = -1, _keyWorld = -1;

    private static InputAction Parse(string action)
    {
        if (!Enum.TryParse<InputAction>(action, false, out var parsed) || parsed == InputAction.None)
            throw new ArgumentException("input.unknown-action:" + action);
        return parsed;
    }

    private static void Arm()
    {
        _world = RecTime.WorldEpoch;
        HeldInputLease.ArmGuard(() => GameStateManager.CurrentStateName == eGameStateName.InLevel && RecTime.WorldEpoch == _world
            ? (true, "") : (false, "input-drive-world-ended"), reason => ReleaseKeys(), error => { });
    }

    /// <summary>Holds a game input action (a fresh press edge, then held) until <see cref="Let"/> or <see cref="LetAll"/>.</summary>
    internal static string Hold(string action)
    {
        var parsed = Parse(action);
        if (!HeldInputLease.Installed) Arm();
        HeldInputLease.Press(parsed);
        return "held " + parsed + " at frame " + Time.frameCount + "; lease " + HeldInputLease.Describe();
    }

    /// <summary>Drives one movement axis (<c>MoveVertical</c> forward is +1, <c>MoveHorizontal</c> right is +1) until <see cref="LetAll"/>.</summary>
    internal static string Axis(string action, float value)
    {
        var parsed = Parse(action);
        if (!HeldInputLease.Installed) Arm();
        HeldInputLease.SetAxis(parsed, value);
        return "axis " + parsed + " = " + value + " at frame " + Time.frameCount;
    }

    internal static string Let(string action)
    {
        var parsed = Parse(action);
        var before = HeldInputLease.Describe();
        HeldInputLease.Release(parsed, false);
        return "released " + parsed + " at frame " + Time.frameCount + "; lease before release " + before;
    }

    /// <summary>Gives every game input action and every forced mod key back.</summary>
    internal static string LetAll()
    {
        var released = ReleaseKeys();
        var state = HeldInputLease.Installed ? HeldInputLease.Restore().ToString() : "no-lease";
        HeldInputLease.DisarmGuard();
        return "restored; keys released: " + released + "; " + state;
    }

    private static int ReleaseKeys()
    {
        var count = Keys.Count;
        foreach (var action in Keys.Values) action.ReleaseDriven();
        Keys.Clear();
        return count;
    }

    /// <summary>Called at every command boundary: a key held in a world that has ended is given back.</summary>
    internal static void ReleaseKeysOfEndedWorld()
    {
        if (Keys.Count > 0 && _keyWorld != RecTime.WorldEpoch) ReleaseKeys();
    }

    /// <summary>Holds a ForgeUI key action by its full id (<c>modId/name</c>) until <see cref="LetKey"/>.</summary>
    internal static string HoldKey(string id)
    {
        var action = KeyAction.Find(id) ?? throw new ArgumentException("input.unknown-key-action:" + id);
        action.HoldDriven();
        if (Keys.Count == 0) _keyWorld = RecTime.WorldEpoch;
        Keys[id] = action;
        return "holding key action " + id + " from frame " + (Time.frameCount + 1);
    }

    internal static string LetKey(string id)
    {
        if (!Keys.Remove(id, out var action)) return "key action " + id + " was not held";
        action.ReleaseDriven();
        return "releasing key action " + id;
    }

    /// <summary>Points the local player's camera at a world point.</summary>
    internal static string Look(float x, float y, float z)
    {
        var agent = ForgeCore.Players.Local ?? throw new InvalidOperationException("input.local-player-unavailable");
        var camera = agent.FPSCamera ?? throw new InvalidOperationException("input.camera-unavailable");
        var direction = (new Vector3(x, y, z) - camera.Position).normalized;
        camera.SetLookDirection(direction);
        return "looking " + direction.x.ToString("0.###") + "," + direction.y.ToString("0.###") + "," + direction.z.ToString("0.###");
    }
}
