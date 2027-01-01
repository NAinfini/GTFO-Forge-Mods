using System;
using System.Collections.Generic;
using System.Globalization;
using ForgeCore;
using ForgeVisual;
using UnityEngine;

namespace ForgeDevelopment.Native;

/// <summary>The game's own screenshot of its rendered frame, so it works with the window behind others or minimised, and what a picture needs to
/// show its subject: a white light around the player, and the held gun turned to the camera or the hands left out. Called by name by <c>drive_cli.py screenshot</c>
/// (<c>call static:ForgeDevelopment.Native.Screenshot Capture &lt;file&gt;</c>); the file lands at the end of the frame. The console gives all
/// of it back (<see cref="Restore"/>) before and after every script.</summary>
internal static class Screenshot
{
    private const string Owner = "ForgeDevelopment";
    private const float LightRange = 60f;

    private static AmbientLease? _light;
    private static bool _torch;
    private static GunPose? _gun;
    private static List<Renderer>? _hidden;

    internal static string Capture(string file)
    {
        ScreenCapture.CaptureScreenshot(file);
        return "capture asked: " + file;
    }

    /// <summary>The size of the rendered frame, full screen; it holds from the next frame.</summary>
    internal static string Resolution(int width, int height)
    {
        Screen.SetResolution(width, height, true);
        return "resolution asked: " + width + "x" + height;
    }

    /// <summary>White light from the player at <paramref name="brightness"/> (the game's light intensity; an author's level light is 0.25), with
    /// the flashlight on.</summary>
    internal static string Light(float brightness)
    {
        var player = PlayerActions.Local;
        _light?.Release();
        _light = Ambient.Lease(Owner, brightness, LightRange, Color.white);
        if (!_light.Active) throw new InvalidOperationException("the local player has no ambient light to raise");
        if (!player.Inventory.FlashlightEnabled) { player.Sync.WantsToSetFlashlightEnabled(true); _torch = true; }
        return "brightness=" + brightness.ToString("0.###", CultureInfo.InvariantCulture) + "; flashlight=" + player.Inventory.FlashlightEnabled;
    }

    /// <summary>Holds the gun in the hands in front of the camera without the arms, turned by <paramref name="yaw"/> and <paramref name="pitch"/>
    /// degrees (yaw 90 shows its side, 180 its muzzle) and filling <paramref name="fill"/> of the picture.</summary>
    internal static string Gun(float yaw, float pitch, float fill)
    {
        var holder = PlayerActions.Local.FPItemHolder;
        if (holder == null || holder.WieldedItem is not { } item || holder.m_ItemLayerCamera is not { } camera) throw new InvalidOperationException("nothing in the hands");
        if (!(fill > 0f)) throw new ArgumentException("fill must be above zero");
        _gun?.Dispose();
        _gun = null;
        _gun = new GunPose(item.transform, camera, holder.FPSArms == null ? null : holder.FPSArms.gameObject, Quaternion.Euler(pitch, yaw, 0f), fill);
        return "item=" + item.name + "; length=" + _gun.Length.ToString("0.###", CultureInfo.InvariantCulture);
    }

    /// <summary>Draws nothing of the hands and what they hold, so a picture shows what is behind them.</summary>
    internal static string HideHands()
    {
        var holder = PlayerActions.Local.FPItemHolder;
        if (holder == null) throw new InvalidOperationException("the local player has no hands to hide");
        ShowHands();
        _hidden = new();
        foreach (var root in new[] { holder.FPSArms == null ? null : holder.FPSArms.gameObject, holder.WieldedItem == null ? null : holder.WieldedItem.gameObject })
            if (root != null)
                foreach (var renderer in root.GetComponentsInChildren<Renderer>())
                    if (renderer.enabled) { renderer.enabled = false; _hidden.Add(renderer); }
        return "hidden=" + _hidden.Count;
    }

    private static void ShowHands()
    {
        if (_hidden == null) return;
        foreach (var renderer in _hidden) if (renderer != null && !renderer.WasCollected) renderer.enabled = true;
        _hidden = null;
    }

    /// <summary>Gives back the light, the flashlight, the hands and the gun; nothing to do when none was taken.</summary>
    internal static string Restore()
    {
        ShowHands();
        _gun?.Dispose();
        _gun = null;
        _light?.Release();
        _light = null;
        if (_torch && Players.Local is { } player) player.Sync.WantsToSetFlashlightEnabled(false);
        _torch = false;
        return "picture-restored";
    }

    /// <summary>One gun held before the camera. The holder writes the gun's place every frame, so the pose goes on after it, just before the
    /// cameras cull.</summary>
    private sealed class GunPose : IDisposable
    {
        private readonly Transform _item;
        private readonly Camera _camera;
        private readonly Quaternion _turn;
        private readonly float _fill;
        private readonly Bounds _bounds;
        private readonly Vector3 _place;
        private readonly Quaternion _rotation;
        private readonly List<Renderer> _arms = new();
        private readonly IDisposable _subscription;

        /// <summary>Metres from the stock to the muzzle.</summary>
        internal float Length => _bounds.size.z;

        internal GunPose(Transform item, Camera camera, GameObject? arms, Quaternion turn, float fill)
        {
            (_item, _camera, _turn, _fill, _place, _rotation) = (item, camera, turn, fill, item.localPosition, item.localRotation);
            _bounds = Measure(item);
            if (arms != null)
                foreach (var renderer in arms.GetComponentsInChildren<Renderer>())
                    if (renderer.enabled && !renderer.transform.IsChildOf(item)) { renderer.enabled = false; _arms.Add(renderer); }
            _subscription = Frame.OnPreCull(Owner, Pose);
        }

        /// <summary>The drawn meshes in the item's own space.</summary>
        private static Bounds Measure(Transform item)
        {
            Bounds? all = null;
            foreach (var filter in item.GetComponentsInChildren<MeshFilter>())
            {
                if (filter.sharedMesh is not { } mesh || filter.GetComponent<MeshRenderer>() is not { enabled: true }) continue;
                var (centre, extents) = (mesh.bounds.center, mesh.bounds.extents);
                for (var corner = 0; corner < 8; corner++)
                {
                    var at = item.InverseTransformPoint(filter.transform.TransformPoint(centre + new Vector3((corner & 1) == 0 ? extents.x : -extents.x,
                        (corner & 2) == 0 ? extents.y : -extents.y, (corner & 4) == 0 ? extents.z : -extents.z)));
                    if (all is { } known) { known.Encapsulate(at); all = known; }
                    else all = new Bounds(at, Vector3.zero);
                }
            }
            return all ?? throw new InvalidOperationException("the item in the hands draws no mesh");
        }

        private void Pose(Camera _)
        {
            if (_item == null || _item.WasCollected || _camera == null || _camera.WasCollected) return;
            var (reach, view) = (Vector3.zero, _camera.transform);
            for (var corner = 0; corner < 4; corner++)
            {
                var at = _turn * Vector3.Scale(_bounds.extents, new Vector3((corner & 1) == 0 ? 1f : -1f, (corner & 2) == 0 ? 1f : -1f, 1f));
                reach = Vector3.Max(reach, new Vector3(Mathf.Abs(at.x), Mathf.Abs(at.y), Mathf.Abs(at.z)));
            }
            var half = Mathf.Tan(_camera.fieldOfView * 0.5f * Mathf.Deg2Rad) * _fill;
            var away = Mathf.Max(reach.y / half, reach.x / (half * _camera.aspect)) + reach.z;
            var rotation = view.rotation * _turn;
            _item.SetPositionAndRotation(view.position + view.forward * away - rotation * Vector3.Scale(_bounds.center, _item.lossyScale), rotation);
        }

        public void Dispose()
        {
            _subscription.Dispose();
            foreach (var renderer in _arms) if (renderer != null && !renderer.WasCollected) renderer.enabled = true;
            if (_item != null && !_item.WasCollected) { _item.localPosition = _place; _item.localRotation = _rotation; }
        }
    }
}
