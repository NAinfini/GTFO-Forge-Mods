using System;
using System.Collections.Generic;
using UnityEngine;

namespace ForgeVisual;

/// <summary>Decoded PNG images, or DDS files uploaded as they are (<see cref="Dds"/>: compressed ahead of time for the way the caller reads
/// them, so nothing decodes or compresses), one texture per key (the content hash the caller names it by), kept until <see cref="Dispose"/>.
/// A key whose bytes failed to decode stays failed, so a broken image is refused the same way every time instead of being
/// decoded again.</summary>
public sealed class ImageTextures : IDisposable
{
    private readonly Dictionary<string, Texture2D> _textures = new(StringComparer.Ordinal);
    private readonly Dictionary<string, string> _failures = new(StringComparer.Ordinal);
    private readonly bool _surface, _keep;

    /// <param name="surface">Textures for a 3D surface (a model's): a mip chain, trilinear filtering and repeating UVs. Off, they are flat boards: no mips, bilinear, clamped.</param>
    /// <param name="keep">Mark every texture with <see cref="ForgeCore.Assets.Keep"/>, for a cache that outlives a level's unused-asset sweep.</param>
    public ImageTextures(bool surface = false, bool keep = false)
    {
        _surface = surface;
        _keep = keep;
    }

    /// <summary>The texture of <paramref name="png"/>, a PNG or a DDS (expected <paramref name="width"/> x <paramref name="height"/>, checked against its
    /// header before anything decodes; a DDS also against <paramref name="linear"/> and <paramref name="normalMap"/>); on failure <paramref name="code"/> names why (<c>image-decode-failed</c>) and <paramref name="error"/> is the exception the decoder threw, if it threw.
    /// <paramref name="linear"/> keeps the pixels as they are (a metal map's numbers are not colours); the default reads them as sRGB colour.
    /// <paramref name="normalMap"/> reads a normal map (OpenGL +Y) into the game's DXT5nm layout (<see cref="Decode"/>). One picture read two ways is two textures.</summary>
    public bool TryGet(string key, byte[] png, int width, int height, out Texture2D? texture, out string code, out Exception? error, bool linear = false, bool normalMap = false)
    {
        code = ""; error = null;
        var slot = normalMap ? key + "|normal" : linear ? key + "|linear" : key;
        if (_failures.TryGetValue(slot, out var prior)) { texture = null; code = prior; return false; }
        if (_textures.TryGetValue(slot, out texture)) return true;
        string failure;
        if (Dds.IsDds(png))
            texture = Packed(png, width, height, linear, normalMap, out failure) is { } dds
                ? ForgeCore.Images.UploadRaw(png, Dds.HeaderSize, width, height, Format(dds), true, !dds.Srgb, out failure)
                : null;
        // ForgeCore reads the header first, so a PNG of another size is refused before it decodes, and destroys a texture the game could not decode.
        else texture = ForgeCore.Images.Decode(png, out failure, linear, readable: _surface, mipChain: _surface, maxSide: Math.Max(width, height), width: width, height: height, normalMap: normalMap);
        texture = Adopt(slot, texture, failure, width, height, out code, out error);
        return texture != null;
    }

    /// <summary><see cref="TryGet"/>'s decode spread over later frames (<see cref="ForgeCore.Images.Queue(byte[], System.Action{UnityEngine.Texture2D, string}, bool, bool, int, bool, bool)"/>, within its frame budget):
    /// true when the texture is already decoded or failed (<see cref="TryGet"/> then answers at once), false while it is still queued.
    /// The first call for a slot queues it.</summary>
    public bool Prepare(string key, byte[] png, int width, int height, bool linear = false, bool normalMap = false)
    {
        var slot = normalMap ? key + "|normal" : linear ? key + "|linear" : key;
        if (_textures.ContainsKey(slot) || _failures.ContainsKey(slot)) return true;
        if (_queued.ContainsKey(slot)) return false;
        void Done(Texture2D? texture, string failure)
        {
            _queued.Remove(slot);
            Adopt(slot, texture, failure, width, height, out _, out _);
        }
        if (!Dds.IsDds(png))
            _queued[slot] = ForgeCore.Images.Queue(png, Done, linear, _surface, Math.Max(width, height), normalMap);
        else if (Packed(png, width, height, linear, normalMap, out var refused) is { } dds)
            _queued[slot] = ForgeCore.Images.QueueRaw(png, Dds.HeaderSize, width, height, Format(dds), true, !dds.Srgb, Done);
        else
        {
            Adopt(slot, null, refused, width, height, out _, out _);
            return true;
        }
        return false;
    }

    // A DDS (compressed ahead of time, Dds) checked for this use and size: uploaded as it is, with its own full mip chain, never decoded.
    private static Dds? Packed(byte[] file, int width, int height, bool linear, bool normalMap, out string failure)
    {
        var dds = Dds.TryRead(file, linear || normalMap, normalMap, out failure);
        if (dds != null && (dds.Width != width || dds.Height != height)) { failure = "the DDS is " + dds.Width + " x " + dds.Height + ", not " + width + " x " + height; return null; }
        return dds;
    }

    private static TextureFormat Format(Dds dds) => dds.Alpha ? TextureFormat.DXT5 : TextureFormat.DXT1;

    private readonly Dictionary<string, ForgeCore.ImageJob> _queued = new(StringComparer.Ordinal);

    // A decoded texture checked against the size the caller expects and kept in its slot, or the slot remembered as failed.
    private Texture2D? Adopt(string slot, Texture2D? texture, string failure, int width, int height, out string code, out Exception? error)
    {
        code = ""; error = null;
        if (texture == null || texture.width != width || texture.height != height)
        {
            if (texture != null) UnityEngine.Object.Destroy(texture);
            _failures[slot] = code = "image-decode-failed";
            if (failure.Length != 0) error = new InvalidOperationException(failure);
            return null;
        }
        texture.name = "Forge image " + slot;
        texture.filterMode = _surface ? FilterMode.Trilinear : FilterMode.Bilinear;
        texture.wrapMode = _surface ? TextureWrapMode.Repeat : TextureWrapMode.Clamp;
        // TryGet's decode keeps the CPU copy to build the mips here; the queue's arrives with them, already on the GPU.
        if (_surface && texture.isReadable) texture.Apply(true, true);
        if (_keep) ForgeCore.Assets.Keep(texture);
        _textures.Add(slot, texture);
        return texture;
    }

    /// <summary>One PNG or JPEG of unknown size (at most <paramref name="maxSide"/> on a side, read from its header first) as a texture the
    /// caller owns, with no CPU copy left, or null with <paramref name="failure"/> naming why. <paramref name="linear"/> for numbers (a metal
    /// map); <paramref name="normalMap"/> for a tangent-space normal map (OpenGL +Y, x in red), stored the way the game's own are on its gear
    /// shader (DXT5nm: x in alpha, y in green), which both of Unity's normal unpackings read alike; <paramref name="compress"/> to DXT when both
    /// sides are a multiple of 4 (check <c>texture.format</c>), else it stays raw RGBA.</summary>
    public static Texture2D? Decode(byte[] image, out string failure, bool linear = false, bool normalMap = false, bool mipChain = false, bool compress = false, int maxSide = 8192)
        => ForgeCore.Images.Decode(image, out failure, linear, mipChain: mipChain, maxSide: maxSide, normalMap: normalMap, compress: compress);

    /// <summary>Destroys every texture and forgets the failures.</summary>
    public void Dispose()
    {
        foreach (var job in _queued.Values) job.Cancel();
        _queued.Clear();
        foreach (var texture in _textures.Values) if (texture != null) UnityEngine.Object.Destroy(texture);
        _textures.Clear();
        _failures.Clear();
    }
}
