using System;
using System.Collections.Generic;
using System.IO;
using TMPro;
using UnityEngine;
using UnityEngine.TextCore.LowLevel;
using Object = UnityEngine.Object;

namespace ForgeUI;

/// <summary>
/// The kit's own fonts. Unity fonts are read from <c>fonts/ForgeUI-fonts.bundle</c> in the kit's folder (built by
/// <c>tools/fonts/build_fonts.ps1</c>); the TextMesh Pro font assets are made from them here by the game's own TextMesh Pro, with
/// dynamic atlases filled as characters are first drawn, and a material copied from the game's HUD text so they draw the same way.
/// Each face (<see cref="UIKitFont"/>) falls back to the next: its Latin font, then ForgeUI Symbols (the kit's own ∞), then its Chinese
/// font, then the game's font (and its own fallbacks). Without the bundle the game's font is used and one line is logged.
/// </summary>
internal static class UIKitFonts
{
    internal sealed class Set
    {
        internal TMP_FontAsset Regular = null!, Bold = null!;
    }

    private const int Sampling = 48, Atlas = 1024;
    /// <summary>The SDF margin of the HUD and chat faces (about a tenth of the sampling size).</summary>
    internal const int Padding = 5;
    /// <summary>The SDF margin of text standing in the world: a wider distance field keeps small glyphs on screen (a far label, a low
    /// game resolution) from collapsing into solid blocks. The same faces as the HUD; only the atlas margin differs.</summary>
    internal const int WorldPadding = 10;
    private const string GlowRegular = "GlowSansSC-Condensed-Medium-common.ttf", GlowBold = "GlowSansSC-Condensed-Bold-common.ttf";
    /// <summary>Every font file the bundle carries.</summary>
    private static readonly string[] Bundled =
    {
        "Rajdhani-Medium.ttf", "Rajdhani-SemiBold.ttf", "ForgeUISymbols-Medium.ttf", "ForgeUISymbols-SemiBold.ttf", GlowRegular, GlowBold,
        "Barlow-Light.ttf", "Barlow-Medium.ttf", "NotoSerifRegular.ttf", "NotoSerifSemiBold.ttf", "NotoSerifSCRegularcommon.ttf",
        "NotoSerifSCSemiBoldcommon.ttf", "SairaSemiCondensed-Medium.ttf", "SairaSemiCondensed-SemiBold.ttf", "SairaStencilOne-Regular.ttf",
    };
    /// <summary>By the game font, its material, the margin and the face; the entry keeps the font and material so an address a destroyed
    /// object left behind is not taken for it.</summary>
    private static readonly Dictionary<(IntPtr Font, IntPtr Material, int Padding, UIKitFont Face), (TMP_FontAsset Game, Material Material, Set? Set)> ByGameFont = new();
    private static readonly Dictionary<string, Font> Files = new(StringComparer.Ordinal);
    private static bool _loaded, _missing;

    /// <summary>A face's Latin regular and bold files, then its Chinese regular and bold files.</summary>
    private static (string Latin, string LatinBold, string Chinese, string ChineseBold) FilesOf(UIKitFont face) => face switch
    {
        UIKitFont.Barlow => ("Barlow-Light.ttf", "Barlow-Medium.ttf", GlowRegular, GlowBold),
        UIKitFont.Serif => ("NotoSerifRegular.ttf", "NotoSerifSemiBold.ttf", "NotoSerifSCRegularcommon.ttf", "NotoSerifSCSemiBoldcommon.ttf"),
        UIKitFont.Condensed => ("SairaSemiCondensed-Medium.ttf", "SairaSemiCondensed-SemiBold.ttf", GlowRegular, GlowBold),
        UIKitFont.Stencil => ("SairaStencilOne-Regular.ttf", "SairaStencilOne-Regular.ttf", GlowBold, GlowBold),
        _ => ("Rajdhani-Medium.ttf", "Rajdhani-SemiBold.ttf", GlowRegular, GlowBold),
    };

    /// <summary>The kit's <paramref name="face"/> falling back to <paramref name="game"/>, drawn like <paramref name="material"/>; null
    /// for <see cref="UIKitFont.Game"/> or when the fonts are not there (logged once). The faces have <paramref name="padding"/> as their
    /// SDF margin; <paramref name="material"/> decides the shader (the HUD's material for UI text, the default text material for text in
    /// the world).</summary>
    internal static Set? For(TMP_FontAsset game, Material material, int padding = Padding, UIKitFont face = UIKitFont.Tech)
    {
        if (face == UIKitFont.Game) return null;
        var key = (game.Pointer, material.Pointer, padding, face);
        if (ByGameFont.TryGetValue(key, out var known) && known.Game != null && known.Material != null
            && (known.Set == null || known.Set.Regular != null && known.Set.Bold != null)) return known.Set;
        Set? set = null;
        try
        {
            if (Load())
            {
                var files = FilesOf(face);
                var name = face.ToString();
                var chinese = Make(Get(files.Chinese), material, game, name + ".Chinese", padding);
                var chineseBold = Make(Get(files.ChineseBold), material, game, name + ".ChineseBold", padding);
                var symbols = Make(Get("ForgeUISymbols-Medium.ttf"), material, chinese, name + ".Symbols", padding);
                var symbolsBold = Make(Get("ForgeUISymbols-SemiBold.ttf"), material, chineseBold, name + ".SymbolsBold", padding);
                set = new Set
                {
                    Regular = Make(Get(files.Latin), material, symbols, name + ".Latin", padding),
                    Bold = Make(Get(files.LatinBold), material, symbolsBold, name + ".LatinBold", padding),
                };
            }
        }
        catch (Exception error)
        {
            set = null;
            Plugin.Error("ui-kit-fonts-could-not-be-made", "Kit face " + face + " could not be made; the game's font is used for it: " + error);
        }
        ByGameFont[key] = (game, material, set);
        return set;
    }

    private static bool Load()
    {
        if (_loaded) return !_missing;
        _loaded = true;
        var path = Path.Combine(Path.GetDirectoryName(typeof(Plugin).Assembly.Location) ?? ".", "fonts", "ForgeUI-fonts.bundle");
        if (!File.Exists(path))
        {
            _missing = true;
            Plugin.Error("ui-no-text-that-asks-kits-font", "No " + path + "; text that asks for the kit's font uses the game's font.");
            return false;
        }
        var bundle = ForgeCore.Assets.Load(Plugin.Id, path) ?? throw new InvalidOperationException("the font bundle cannot be opened");
        foreach (var file in Bundled)
        {
            var font = ForgeCore.Assets.Get<Font>(Plugin.Id, bundle, "Assets/Fonts/" + file);
            // An older bundle without a face's files: that face is refused when asked for (Get throws, logged once per face).
            if (font == null) continue;
            font.hideFlags = HideFlags.HideAndDontSave;
            Files[file] = font;
        }
        return true;
    }

    private static Font Get(string file) =>
        Files.TryGetValue(file, out var font) ? font : throw new InvalidOperationException("the font bundle has no " + file);

    /// <summary>A dynamic font asset of <paramref name="font"/> whose material copies the game's HUD text material, falling back to
    /// <paramref name="fallback"/>.</summary>
    private static TMP_FontAsset Make(Font font, Material material, TMP_FontAsset fallback, string name, int padding)
    {
        var asset = TMP_FontAsset.CreateFontAsset(font, Sampling, padding, GlyphRenderMode.SDFAA, Atlas, Atlas, AtlasPopulationMode.Dynamic, true)
                    ?? throw new InvalidOperationException("TextMesh Pro could not make a font asset of " + font.name);
        asset.name = "ForgeUI." + name + (padding == Padding ? "" : "." + padding);
        asset.hideFlags = HideFlags.HideAndDontSave;
        var atlas = asset.atlasTexture;
        var copy = new Material(material) { name = "ForgeUI." + name + ".Material", hideFlags = HideFlags.HideAndDontSave };
        copy.SetTexture("_MainTex", atlas);
        copy.SetFloat("_TextureWidth", atlas.width);
        copy.SetFloat("_TextureHeight", atlas.height);
        copy.SetFloat("_GradientScale", padding + 1);
        var generated = asset.material;
        asset.material = copy;
        if (generated != null && !generated.WasCollected) Object.Destroy(generated);
        var fallbacks = new Il2CppSystem.Collections.Generic.List<TMP_FontAsset>();
        fallbacks.Add(fallback);
        asset.fallbackFontAssetTable = fallbacks;
        return asset;
    }
}
