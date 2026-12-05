using UnityEngine;

namespace ForgeVisual;

/// <summary>Plain black and white textures ForgeCore owns, for every material slot, sprite or stored reference that needs "no texture"
/// in a Forge package. Unity's built-ins (<c>Texture2D.blackTexture</c>, <c>whiteTexture</c>) must never be handed to a shared object:
/// a mod that retains and releases what it finds on materials can strip the built-in's unload protection, and the game's unused-asset
/// sweep then destroys UnityBlack, which its fog compute reads as <c>_Clouds_Shadowmap</c>, and the level goes dark. Each is 4 x 4 like
/// the built-in it replaces, made on first use, and made again if it was ever unloaded.</summary>
public static class SolidTextures
{
    private static Texture2D? _black, _white;

    /// <summary>"ForgeCore black": RGBA 0,0,0,0, as <c>Texture2D.blackTexture</c>.</summary>
    public static Texture2D Black => _black != null && !_black.WasCollected ? _black : _black = Make("ForgeCore black", new Color(0f, 0f, 0f, 0f));

    /// <summary>"ForgeCore white": RGBA 1,1,1,1, as <c>Texture2D.whiteTexture</c>.</summary>
    public static Texture2D White => _white != null && !_white.WasCollected ? _white : _white = Make("ForgeCore white", Color.white);

    private static Texture2D Make(string name, Color colour)
    {
        const int size = 4;
        // HideAndDontSave includes DontUnloadUnusedAsset, the flag ForgeCore.Assets.Keep sets.
        var texture = new Texture2D(size, size, TextureFormat.RGBA32, false) { name = name, hideFlags = HideFlags.HideAndDontSave };
        for (var y = 0; y < size; y++)
            for (var x = 0; x < size; x++) texture.SetPixel(x, y, colour);
        texture.Apply(false, true);
        return texture;
    }
}
